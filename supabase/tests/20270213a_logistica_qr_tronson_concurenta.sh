#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270213a (Logistică / QR: tronsonul la alimentare): sesiuni psql REALE, cu barieră explicită, pe un cluster
# PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba lock-urile regulii fn_alimentari_tronson_valid
# (șantierul FOR SHARE → tronsonul FOR KEY SHARE). Tiparul (coproc + \warn + observatorul pe pg_stat_activity) e cel din 20270210b_…_concurenta.sh (rezervorul).
#
# CE ATINGE (exact):
#   * BAZE: creează <nume_baza_noua> și câte o bază <nume_baza_noua>_mN pentru fiecare mutant; le ȘTERGE pe toate la final (DROP DATABASE … WITH (FORCE)),
#     inclusiv la întrerupere (trap EXIT / INT / TERM). Nu se conectează la altă bază decât `postgres` (CREATE / DROP) și bazele create de el.
#   * ROLURI la nivel de CLUSTER: scheletul 20270210a creează, DOAR dacă lipsesc, anon, authenticated, service_role (BYPASSRLS), supabase_auth_admin.
#     Scriptul notează ÎNAINTE care lipsesc și le ȘTERGE la final pe cele create de el. De aceea rulează DOAR cu QR_CLUSTER_DISPENSABIL=da.
#   * FIȘIERE: un folder temporar (mktemp -d) cu DDL-ul extras și jurnalele sesiunilor; șters la final.
# CE APLICĂ: scheletul 20270210a + suplimentul 20270213a + secțiunile 2–4 ale lui 20270210a + secțiunile 2–8 ale lui 20270213a (textul EXACT dintre
#   marcaje), fără gărzile runnerului; la mutanți, același text cu O schimbare. Aplicarea completă prin runner = pasul SEPARAT al coordonatorului.
#
# CUM SE RULEAZĂ (coordonatorul; bash ≥ 4 (coproc), psql ≥ 13, conectare ca superuser `postgres`):
#     QR_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres PGPASSWORD=… bash supabase/tests/20270213a_logistica_qr_tronson_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin, toți mutanții PRINȘI, curățenia reușită; 1 = altfel; 2 = refuz / folosire greșită.
#
# FIXTURA: proiectele P11 (tronsoanele 1001 T1, 1002 T2, 1003 T3) și P13 (1005 A, 1006 B); șantierul 4 → P11 (rezervorul R1, 1000 L), 7 → P13.
# SCENARII (așteptările scrise de mână; B = funcția edge, ca service_role):
#   T1 t_tronson_sters      A: DELETE tronsonul 1002 (necomis). B: RPC cu tronsonul 1002 pe șantierul 4 → așteaptă tronsonul; după COMMIT →
#                           TRONSON_INVALID, nimic scris, stocul R1 neatins.
#   T2 t_stergere_dupa_rpc  A: RPC cu tronsonul 1002 (necomis). B: DELETE tronsonul 1002 → așteaptă; după COMMIT-ul lui A → B reușește, fără deadlock;
#                           alimentarea rămâne cu tronson_id = 1002 (fără FK: ecranul o arată „tronson negăsit”; decizia din migrare).
#   T3 t_santier_mutat      A: șantierul 4 mutat în P13 (UPDATE sites.proiect_id, necomis). B: RPC cu tronsonul 1002 pe 4 → așteaptă șantierul; după
#                           COMMIT → TRONSON_INVALID, nimic scris.
#   T4 t_tronson_mutat      A: tronsonul 1002 mutat în P13 (UPDATE proiect_id, necomis). B: RPC cu 1002 pe 4 → așteaptă tronsonul; după COMMIT →
#                           TRONSON_INVALID, nimic scris.
#   T5 t_direct_sters       A: DELETE tronsonul 1002 (necomis). B: INSERT direct (calea Rompetrol / ecran) cu 1002 pe 4 → așteaptă; după COMMIT →
#                           23514 (garda), nimic scris.
#   T6 t_proiect_sters      A: RPC cu tronsonul 1002 (necomis). B: DELETE proiectul P11 (CASCADE pe tronsoane, SET NULL pe sites) → așteaptă; după
#                           COMMIT-ul lui A → B reușește, fără deadlock.
#   (r2, Jakarinos r1)
#   T7 t_prag_doi           P13 are EXACT A și B. A: DELETE B (necomis). B: INSERT direct cu A pe șantierul 7 → așteaptă (toate tronsoanele
#                           proiectului sunt blocate); după COMMIT → 23514 (proiectul are acum UN tronson), nimic scris.
#   T8 t_direct_santier     A: șantierul 4 mutat în P13 (necomis). B: INSERT direct cu 1002 pe 4 → așteaptă șantierul; după COMMIT → 23514.
#   T9 t_update_santier     rând cu 1002 pe 4; șantierul 7 temporar în P11. A: șantierul 7 mutat în P13 (necomis). B: UPDATE site_id = 7 pe rând →
#                           așteaptă; după COMMIT → 23514, rândul rămâne pe 4.
# MUTANȚI (fiecare TREBUIE să pice scenariul lui): M1 fără FOR SHARE pe șantier în regulă (T8, T9 — calea directă: B nu așteaptă și scrie);
#   M2 fără FOR KEY SHARE pe tronsoane (T1, T4, T5, T7: B nu așteaptă); M3 lock doar pe tronsonul ales, ca în r1 (T7: ștergerea celui neales trece).
set -u
set -o pipefail

if [ "${QR_CLUSTER_DISPENSABIL:-}" != "da" ]; then
  echo "refuz: scriptul creeaza / sterge baze si poate crea roluri la nivel de CLUSTER; ruleaza-l DOAR pe un cluster complet dispensabil, cu QR_CLUSTER_DISPENSABIL=da" >&2
  exit 2
fi
if [ $# -ne 1 ] || ! [[ "$1" =~ ^[a-z][a-z0-9_]{2,40}$ ]]; then echo "folosire: QR_CLUSTER_DISPENSABIL=da $0 <nume_baza_noua (a-z0-9_)>" >&2; exit 2; fi
BAZA="$1"
RADACINA="$(cd "$(dirname "$0")/../.." && pwd)"
# rezervorul: pe main 20270210a → 20270210b (același corp al RPC-ului); variabilele păstrează numele „210”
MIG210="$RADACINA/supabase/migrations/20270210b_logistica_rezervor_santier.sql"
MIG="$RADACINA/supabase/migrations/20270213a_logistica_qr_tronson.sql"
SCHELET210="$RADACINA/supabase/tests/20270210b_logistica_rezervor_santier_schelet.sql"
SCHELET="$RADACINA/supabase/tests/20270213a_logistica_qr_tronson_schelet.sql"
for f in "$MIG210" "$MIG" "$SCHELET210" "$SCHELET"; do [ -r "$f" ] || { echo "lipseste $f" >&2; exit 2; }; done

PSM=(psql -X -q -w -v ON_ERROR_STOP=1 -d postgres)
VERS_CLIENT="$(psql --version 2>/dev/null | sed -n 's/^psql (PostgreSQL) \([0-9]*\).*/\1/p')"
if [ -z "$VERS_CLIENT" ] || [ "$VERS_CLIENT" -lt 13 ]; then echo "refuz: psql >= 13; gasit: $(psql --version 2>&1)" >&2; exit 2; fi
PRE="$("${PSM[@]}" -tAc "SELECT current_setting('server_version_num')::int >= 170000, current_user = 'postgres', (SELECT rolsuper FROM pg_roles WHERE rolname = current_user), EXISTS (SELECT 1 FROM pg_database WHERE datname LIKE '${BAZA}%')")" || { echo "refuz: nu ma pot conecta la baza postgres" >&2; exit 2; }
case "$PRE" in
  t\|t\|t\|f) ;;
  t\|t\|t\|t) echo "refuz: exista deja o baza $BAZA* (aleg alt nume; nu sterg nimic existent)" >&2; exit 2;;
  *) echo "refuz: cere PostgreSQL >= 17, current_user = postgres, superuser (primit: $PRE)" >&2; exit 2;;
esac

D="$(mktemp -d -t qrtr_concurenta_XXXXXX)"
DDL210="$D/ddl210.sql"; DDL="$D/ddl.sql"; A_OUT="$D/A.stdout.log"; A_ERR="$D/A.stderr.log"; B_LOG="$D/B.log"; B_TOT="$D/B.toate.log"
: > "$A_ERR"; : > "$B_TOT"
BAZE_CREATE=(); A_DESCHIS=0; esec=0; B_PID=''
ROLURI=(anon authenticated service_role supabase_auth_admin)
ROLURI_CREATE=()
curatenie() {
  local cod=$?
  trap - EXIT INT TERM
  if [ "$cod" != 0 ] || [ "$esec" != 0 ]; then
    echo "── sesiunea A (stderr, ultimele 40) ──"; tail -n 40 "$A_ERR" 2>/dev/null
    echo "── sesiunile B (ultimele 60) ──"; tail -n 60 "$B_TOT" 2>/dev/null
  fi
  if [ "$A_DESCHIS" = 1 ]; then { printf '%s\n' 'ROLLBACK;' '\q' >&"$A_IN"; } 2>/dev/null || true; wait "$A_PID_C" 2>/dev/null || true; fi
  if [ -n "$B_PID" ]; then kill "$B_PID" 2>/dev/null || true; wait "$B_PID" 2>/dev/null || true; fi
  local b r
  for b in ${BAZE_CREATE[@]+"${BAZE_CREATE[@]}"}; do
    if "${PSM[@]}" -c "DROP DATABASE \"$b\" WITH (FORCE)" > /dev/null; then echo "  OK  curatenie: DROP DATABASE $b"; else echo "  NU  curatenie: DROP DATABASE $b a esuat (de sters manual)"; cod=1; fi
  done
  for r in ${ROLURI_CREATE[@]+"${ROLURI_CREATE[@]}"}; do
    if "${PSM[@]}" -c "DROP ROLE IF EXISTS \"$r\"" > /dev/null; then echo "  OK  curatenie: DROP ROLE IF EXISTS $r (lipsea inainte)"; else echo "  NU  curatenie: DROP ROLE $r a esuat (de sters manual)"; cod=1; fi
  done
  rm -rf "$D"
  if [ "$cod" = 0 ] && [ "$esec" != 0 ]; then cod=1; fi
  exit "$cod"
}
trap curatenie EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

ok() { if [ "$1" = 0 ]; then echo "  OK  $2"; else echo "  NU  $2"; esec=$((esec + 1)); fi; }
# fiecare abatere se notează cu descrierea ei (r3, Jakarinos r2 P2): un mutant e PRINS doar de abaterea funcțională așteptată, iar o eroare
# auxiliară (sesiune fără răspuns / fără marcaj, bază necreată) invalidează proba în loc să conteze ca „prins”
ABATERI=''
astept() { if [ "$2" = "$1" ]; then echo "      ok  $3 → $2"; else echo "      ABATERE  $3 → $2 (astepta $1)"; nesec=$((nesec + 1)); ABATERI="$ABATERI|$3 → $2"; fi; }
# motivul EXACT al unui refuz pe calea directă: SQLSTATE 23514 ȘI mesajul gărzii (nu alt CHECK)
motiv_garda() { if grep -q 'TRONSON_INVALID' "$B_LOG"; then echo TRONSON_INVALID; else echo "ALT_MOTIV"; fi; }
q() { psql -X -q -w -v ON_ERROR_STOP=1 -d "$CUR" -tAc "$1"; }
CA_SERVER="SET LOCAL ROLE service_role;"

A_IN=''; A_FD_OUT=''; A_PID_C=''
deschideA() {
  coproc A { PGAPPNAME=qr_A psql -X -q -w -v ON_ERROR_STOP=0 -d "$CUR" -f - 2>&1 1>"$A_OUT"; }
  A_IN="${A[1]}"; A_FD_OUT="${A[0]}"; A_PID_C="$A_PID"; A_DESCHIS=1
}
asteaptaA() {
  local marcaj="$1" linie
  A_STARE=''
  while IFS= read -r -t 60 -u "$A_FD_OUT" linie; do
    printf '%s\n' "$linie" >> "$A_ERR"
    case "$linie" in "$marcaj "*) A_STARE="${linie#"$marcaj" }"; return 0;; esac
  done
  A_STARE='FARA_RASPUNS'; return 1
}
pasA() { local marcaj="$1"; shift; printf '%s\n' "$@" "\\warn $marcaj :SQLSTATE" >&"$A_IN"; asteaptaA "$marcaj"; }
inchideA() {
  local linie
  { printf '%s\n' '\q' >&"$A_IN"; } 2>/dev/null || true
  while IFS= read -r -t 60 -u "$A_FD_OUT" linie 2>/dev/null; do printf '%s\n' "$linie" >> "$A_ERR"; done
  wait "$A_PID_C" 2>/dev/null || true
  A_DESCHIS=0
}
pornesteB() {   # <instructiunea SELECT / DML … AS r>
  printf '%s\n' "SET lock_timeout = '20s';" "BEGIN;" "$CA_SERVER" "$1 \\gset" "\\echo B_REZ :SQLSTATE" "\\echo B_R :r" "COMMIT;" > "$D/B.sql"
  PGAPPNAME=qr_B psql -X -q -w -v ON_ERROR_STOP=0 -d "$CUR" -f "$D/B.sql" > "$B_LOG" 2>&1 &
  B_PID=$!
}
asteaptaB() {
  wait "$B_PID" 2>/dev/null; B_PID=''
  { echo "── B ($CUR) ──"; cat "$B_LOG"; } >> "$B_TOT"
  B_STARE="$(sed -n 's/^B_REZ //p' "$B_LOG" | tail -n 1)"; [ -n "$B_STARE" ] || B_STARE='FARA_MARCAJ'
  B_R="$(sed -n 's/^B_R //p' "$B_LOG" | tail -n 1)"
  # B_SCRIS = B a scris efectiv (RPC {"ok": true} sau DML cu RETURNING id) — efectul observabil al unui lock lipsă (r5, Jakarinos r4 P2)
  B_SCRIS=nu
  if [ "$B_STARE" = 00000 ]; then case "$B_R" in *'"ok": true'*) B_SCRIS=da;; *[!0-9]*|'') ;; *) B_SCRIS=da;; esac; fi
}
camp() { printf '%s' "$1" | sed -n "s/.*\"$2\": *\"\\{0,1\\}\\([A-Za-z0-9_.-]*\\).*/\\1/p" | head -n 1; }
bariera() {
  local r
  r="$(psql -X -q -w -d "$CUR" -tAc "DO \$o\$ DECLARE i int := 0; BEGIN LOOP EXIT WHEN EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND application_name = 'qr_B' AND wait_event_type = 'Lock'); i := i + 1; IF i > 500 THEN RAISE EXCEPTION 'qr_B nu asteapta pe niciun lock'; END IF; PERFORM pg_sleep(0.02); END LOOP; END \$o\$; SELECT 'BARIERA_OK';" 2>&1)"
  # r4 (Jakarinos r3 P2): trei stări distincte — BARIERA_OK; NU_ASTEAPTA (doar excepția observatorului = abatere funcțională); orice altceva
  # (conectare, sintaxă, alt mesaj) = OBSERVATOR_EROARE → probă invalidă, fără credit pentru mutant
  case "$r" in
    BARIERA_OK) ;;
    *"qr_B nu asteapta pe niciun lock"*) r=NU_ASTEAPTA;;
    *) r=OBSERVATOR_EROARE;;
  esac
  astept BARIERA_OK "$r" "observatorul: qr_B asteapta pe un lock (wait_event_type = Lock)"
}
cheie() { q "SELECT gen_random_uuid()"; }
# apelul funcției edge (parametri numiți, ca PostgREST): <cheie> <santier> <tronson>
rpc_sql() { printf "SELECT public.fn_qr_alimentare_oscar(p_cerere => '%s'::uuid, p_active_id => 101, p_site_id => %s, p_cantitate => 10, p_sofer_id => 500, p_ore => 1100, p_km => NULL, p_geo_lat => 44.9, p_geo_lng => 26.0, p_foto_pompa => NULL, p_user_agent => 'UA_T', p_observatii => '[QR] proba', p_tronson_id => %s, p_tronson_nu_stiu => false) AS r" "$1" "$2" "$3"; }
ins_sql() { printf "INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, site_id, tronson_id, qr_sursa, statie_combustibil) VALUES (101, DATE '2026-11-15', 5, %s, %s, 'rompetrol', 'Rompetrol (pending QR match)') RETURNING id AS r" "$1" "$2"; }

FIXTURA="$(cat <<'SQL'
INSERT INTO public.sites (id, name, active) VALUES (4, 'SANT_T_LOT1', true), (7, 'SANT_T_FARA', true);
INSERT INTO public.executie_proiecte (id, nume, cod_intern) VALUES (11, 'PROIECT_T_11', 'P_T_11'), (13, 'PROIECT_T_13', 'P_T_13');
INSERT INTO public.executie_tronsoane (id, proiect_id, cod, denumire, ordine) VALUES (1001, 11, 'T1', NULL, 1), (1002, 11, 'T2', NULL, 2), (1003, 11, 'T3', NULL, 3),
  (1005, 13, 'A', NULL, 0), (1006, 13, 'B', NULL, 0);
UPDATE public.sites SET proiect_id = v.p FROM (VALUES (4, 11), (7, 13)) v(s, p) WHERE id = v.s;
INSERT INTO public.logistica_rezervoare (id, nume, tip, activ, stoc_curent_litri, site_id) VALUES (1, 'REZ_T_1', 'rezervor_propriu', true, 1000, 4);
INSERT INTO public.logistica_active (id, cod_intern, marca, model, ore_functionare_actuale) VALUES (101, 'UT_T_101', 'MARCA_T', 'EXCAVATOR_T', 1000);
INSERT INTO public.employees (id, name) VALUES (500, 'SOFER_T UNU');
SQL
)"
creeaza_baza() {   # <nume> <fisier ddl 20270213a>
  if "${PSM[@]}" -c "CREATE DATABASE \"$1\"" > /dev/null; then BAZE_CREATE+=("$1"); else echo "refuz: CREATE DATABASE $1 a esuat" >&2; exit 2; fi
  psql -X -q -w -v ON_ERROR_STOP=1 -d "$1" -1 -f <(tr -d '\r' < "$SCHELET210"; tr -d '\r' < "$SCHELET") > /dev/null || return 1
  psql -X -q -w -v ON_ERROR_STOP=1 -d "$1" -1 -f "$DDL210" > /dev/null || return 1
  psql -X -q -w -v ON_ERROR_STOP=1 -d "$1" -1 -f "$2" > /dev/null || return 1
  psql -X -q -w -v ON_ERROR_STOP=1 -d "$1" -1 -c "$FIXTURA" > /dev/null || return 1
}
# readuce fixtura între scenarii (aceeași bază)
reset_fixtura() {
  q "DELETE FROM public.logistica_alimentari;
     INSERT INTO public.executie_proiecte (id, nume, cod_intern) VALUES (11, 'PROIECT_T_11', 'P_T_11'), (13, 'PROIECT_T_13', 'P_T_13') ON CONFLICT (id) DO NOTHING;
     INSERT INTO public.executie_tronsoane (id, proiect_id, cod, ordine) VALUES (1001, 11, 'T1', 1), (1002, 11, 'T2', 2), (1003, 11, 'T3', 3),
       (1005, 13, 'A', 0), (1006, 13, 'B', 0)
       ON CONFLICT (id) DO UPDATE SET proiect_id = excluded.proiect_id;
     UPDATE public.sites SET proiect_id = v.p FROM (VALUES (4, 11), (7, 13)) v(s, p) WHERE id = v.s;
     UPDATE public.logistica_rezervoare SET stoc_curent_litri = 1000, site_id = 4 WHERE id = 1;" > /dev/null
}
scris() { q "SELECT count(*) || '|' || (SELECT stoc_curent_litri FROM public.logistica_rezervoare WHERE id = 1) FROM public.logistica_alimentari"; }

T1() {
  local K; reset_fixtura; K="$(cheie)"
  deschideA
  pasA T1a "BEGIN;" "DELETE FROM public.executie_tronsoane WHERE id = 1002;"; astept 00000 "$A_STARE" "A: tronsonul 1002 sters (necomis)"
  pornesteB "$(rpc_sql "$K" 4 1002)"
  bariera
  pasA T1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: RPC cu tronsonul sters"; astept TRONSON_INVALID "$(camp "$B_R" cod)" "B: codul refuzului"
  inchideA
  astept "0|1000.00" "$(scris)" "nimic scris, stocul R1 neatins"
}
T2() {
  local K; reset_fixtura; K="$(cheie)"
  deschideA
  pasA T2a "BEGIN;" "$CA_SERVER" "$(rpc_sql "$K" 4 1002);"; astept 00000 "$A_STARE" "A: alimentarea cu tronsonul 1002 (necomisa)"
  pornesteB "DELETE FROM public.executie_tronsoane WHERE id = 1002 RETURNING id AS r"
  bariera
  pasA T2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: stergerea tronsonului dupa alimentare (fara deadlock)"
  inchideA
  astept "1|1002|990.00" "$(q "SELECT count(*) || '|' || coalesce(max(tronson_id)::text, '') || '|' || (SELECT stoc_curent_litri FROM public.logistica_rezervoare WHERE id = 1) FROM public.logistica_alimentari WHERE qr_cerere_id = '$K'")" "alimentarea ramasa cu tronson_id 1002"
}
T3() {
  local K; reset_fixtura; K="$(cheie)"
  deschideA
  pasA T3a "BEGIN;" "UPDATE public.sites SET proiect_id = 13 WHERE id = 4;"; astept 00000 "$A_STARE" "A: santierul 4 mutat in P13 (necomis)"
  pornesteB "$(rpc_sql "$K" 4 1002)"
  bariera
  pasA T3b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: RPC cu tronsonul vechiului proiect"; astept TRONSON_INVALID "$(camp "$B_R" cod)" "B: codul refuzului"
  inchideA
  astept "0|1000.00" "$(scris)" "nimic scris, stocul R1 neatins"
}
T4() {
  local K; reset_fixtura; K="$(cheie)"
  deschideA
  pasA T4a "BEGIN;" "UPDATE public.executie_tronsoane SET proiect_id = 13 WHERE id = 1002;"; astept 00000 "$A_STARE" "A: tronsonul 1002 mutat in P13 (necomis)"
  pornesteB "$(rpc_sql "$K" 4 1002)"
  bariera
  pasA T4b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: RPC cu tronsonul mutat"; astept TRONSON_INVALID "$(camp "$B_R" cod)" "B: codul refuzului"
  inchideA
  astept "0|1000.00" "$(scris)" "nimic scris, stocul R1 neatins"
}
T5() {
  reset_fixtura
  deschideA
  pasA T5a "BEGIN;" "DELETE FROM public.executie_tronsoane WHERE id = 1002;"; astept 00000 "$A_STARE" "A: tronsonul 1002 sters (necomis)"
  pornesteB "$(ins_sql 4 1002)"
  bariera
  pasA T5b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 23514 "$B_STARE" "B: INSERT direct cu tronsonul sters = garda"; astept TRONSON_INVALID "$(motiv_garda)" "B: motivul refuzului (INSERT direct cu tronsonul sters = garda)"
  inchideA
  astept "0|1000.00" "$(scris)" "nimic scris"
}
T7() {   # r2 (Jakarinos r1 P1): proiect cu EXACT două tronsoane (P13: A, B); se șterge cel NEALES
  reset_fixtura
  deschideA
  pasA T7a "BEGIN;" "DELETE FROM public.executie_tronsoane WHERE id = 1006;"; astept 00000 "$A_STARE" "A: tronsonul B (1006) sters (necomis); A ramane singur in P13"
  pornesteB "$(ins_sql 7 1005)"
  bariera
  pasA T7b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 23514 "$B_STARE" "B: INSERT direct cu A (1005) pe santierul 7: proiectul are acum UN tronson = garda"; astept TRONSON_INVALID "$(motiv_garda)" "B: motivul refuzului (INSERT direct cu A (1005) pe santierul 7: proiectul are acum UN tronson = garda)"
  inchideA
  astept "0|1000.00" "$(scris)" "nimic scris"
}
T8() {   # r2 (Jakarinos r1 P2): lock-ul pe șantier pe calea DIRECTĂ (fără FOR SHARE-ul RPC-ului)
  reset_fixtura
  deschideA
  pasA T8a "BEGIN;" "UPDATE public.sites SET proiect_id = 13 WHERE id = 4;"; astept 00000 "$A_STARE" "A: santierul 4 mutat in P13 (necomis)"
  pornesteB "$(ins_sql 4 1002)"
  bariera
  pasA T8b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 23514 "$B_STARE" "B: INSERT direct cu tronsonul vechiului proiect = garda"; astept TRONSON_INVALID "$(motiv_garda)" "B: motivul refuzului (INSERT direct cu tronsonul vechiului proiect = garda)"
  inchideA
  astept "0|1000.00" "$(scris)" "nimic scris"
}
T9() {   # r2: UPDATE direct care schimbă șantierul unui rând cu tronson, cât șantierul țintă e mutat în alt proiect
  local id; reset_fixtura
  q "UPDATE public.sites SET proiect_id = 11 WHERE id = 7;" > /dev/null
  id="$(q "INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, site_id, tronson_id) VALUES (101, DATE '2026-11-15', 5, 4, 1002) RETURNING id")"
  deschideA
  pasA T9a "BEGIN;" "UPDATE public.sites SET proiect_id = 13 WHERE id = 7;"; astept 00000 "$A_STARE" "A: santierul 7 mutat in P13 (necomis)"
  pornesteB "UPDATE public.logistica_alimentari SET site_id = 7 WHERE id = $id RETURNING id AS r"
  bariera
  pasA T9b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 23514 "$B_STARE" "B: mutarea randului pe santierul 7 cu tronsonul lui P11 = garda"; astept TRONSON_INVALID "$(motiv_garda)" "B: motivul refuzului (mutarea randului pe santierul 7 cu tronsonul lui P11 = garda)"
  inchideA
  astept "4" "$(q "SELECT site_id FROM public.logistica_alimentari WHERE id = $id")" "randul a ramas pe santierul 4"
  q "UPDATE public.sites SET proiect_id = 13 WHERE id = 7;" > /dev/null
}
T6() {
  local K; reset_fixtura; K="$(cheie)"
  deschideA
  pasA T6a "BEGIN;" "$CA_SERVER" "$(rpc_sql "$K" 4 1002);"; astept 00000 "$A_STARE" "A: alimentarea cu tronsonul 1002 (necomisa)"
  pornesteB "DELETE FROM public.executie_proiecte WHERE id = 11 RETURNING id AS r"
  bariera
  pasA T6b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: stergerea proiectului dupa alimentare (fara deadlock)"
  inchideA
  astept "1|990.00" "$(scris)" "alimentarea ramasa, stocul scazut o data"
}

echo "0. bazele de unica folosinta: scheletele + DDL-ul 20270210a (2-4) + DDL-ul 20270213a (2-8) + fixtura"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT string_agg(rolname, ' ') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role', 'supabase_auth_admin')") "
for r in "${ROLURI[@]}"; do case "$EXISTENTE" in *" $r "*) ;; *) ROLURI_CREATE+=("$r");; esac; done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
tr -d '\r' < "$MIG210" | sed -n '/^-- ─── 2\. /,/^-- ─── 5\. /p' > "$DDL210"
tr -d '\r' < "$MIG" | sed -n '/^-- ─── 2\. /,/^-- ─── 9\. /p' > "$DDL"
grep -q '^CREATE FUNCTION public.fn_alimentari_tronson_valid' "$DDL" && grep -q '^CREATE TRIGGER trg_alimentari_tronson_garda' "$DDL" && grep -q '^CREATE FUNCTION public.fn_qr_alimentare_oscar' "$DDL210"
ok $? "DDL-urile extrase din migrari (regula, trigger-ul, RPC-ul prezente)"
CUR="$BAZA"
creeaza_baza "$BAZA" "$DDL"; ok $? "baza $BAZA: scheletele + DDL + fixtura"

echo "1. scenariile pe migrarea corecta (fiecare: 0 abateri)"
for s in T1 T2 T3 T4 T5 T6 T7 T8 T9; do
  nesec=0; echo "   $s"; "$s"; ok "$nesec" "$s: toate asteptarile ($nesec abateri)"
done

echo "2. MUTANTII (fiecare TREBUIE sa pice scenariul lui)"
mutant() {   # <nr> <nume> <scenarii> <din> <in>
  local nr="$1" nume="$2" scen="$3" text; text="$(cat "$DDL")"
  shift 3
  while [ $# -ge 2 ]; do
    case "$text" in *"$1"*) ;; *) ok 1 "M$nr ($nume): textul mutantului nu se gaseste"; return;; esac
    case "${text#*"$1"}" in *"$1"*) ok 1 "M$nr ($nume): textul mutantului apare de mai multe ori (cerut exact o data)"; return;; esac
    text="${text/"$1"/"$2"}"; shift 2
  done
  printf '%s\n' "$text" > "$D/ddl_m$nr.sql"
  CUR="${BAZA}_m$nr"
  creeaza_baza "$CUR" "$D/ddl_m$nr.sql" || { ok 1 "M$nr ($nume): baza mutantului nu s-a creat"; CUR="$BAZA"; return; }
  local s
  for s in $scen; do
    nesec=0; ABATERI=''; B_STARE=''; B_SCRIS=nu; echo "   M$nr $s"; "$s"
    # r5 (Jakarinos r4 P2): trei rezultate distincte —
    #   INVALIDĂ: sesiune fără răspuns / fără marcaj, observatorul picat, ORICE abatere a lui A (pregătirea), SQLSTATE-ul lui B în afara
    #             {00000, 23514} (ex. 42501 / 42883 = eroare auxiliară, nu efectul mutantului);
    #   PRINS:    observatorul a văzut că B NU așteaptă (NU_ASTEAPTA) ȘI B a scris efectiv ce scenariul refuză (B_SCRIS=da);
    #   NEPRINS:  restul.
    local rez
    case "$ABATERI" in
      *FARA_RASPUNS*|*FARA_MARCAJ*|*OBSERVATOR_EROARE*|*"|A: "*) rez=INVALIDA;;
      *) case "$B_STARE" in 00000|23514) rez='';; *) rez=INVALIDA;; esac;;
    esac
    if [ -z "$rez" ]; then
      case "$ABATERI" in *"→ NU_ASTEAPTA"*) [ "$B_SCRIS" = da ] && rez=PRINS || rez=NEPRINS;; *) rez=NEPRINS;; esac
    fi
    if [ "${ASTEPT_INVALIDA:-0}" = 1 ]; then
      if [ "$rez" = INVALIDA ] && [ "$B_STARE" = 42883 ]; then ok 0 "M$nr ($nume): proba negativa clasificata INVALIDA in $s (B: 42883)"
      else ok 1 "M$nr ($nume): proba negativa NU a fost invalidata corect (rezultat $rez, B: $B_STARE; asteptat INVALIDA cu 42883)"; fi
    else
      case "$rez" in
        PRINS) ok 0 "M$nr ($nume) PRINS de $s: B nu a asteptat si a scris ($nesec abateri)";;
        INVALIDA) ok 1 "M$nr ($nume): proba INVALIDA in $s (B: $B_STARE; abateri: $ABATERI)";;
        *) ok 1 "M$nr ($nume) NEPRINS de $s (B: $B_STARE scris=$B_SCRIS; abateri: ${ABATERI:-niciuna})";;
      esac
    fi
  done
  CUR="$BAZA"
}
# (r2, Jakarinos r1 P2: M1 pe calea DIRECTĂ — RPC-ul ia oricum FOR SHARE pe șantier înaintea regulii, deci T3 nu l-ar prinde)
mutant 1 "fara FOR SHARE pe santier in regula" "T8 T9" \
  '  SELECT s.proiect_id INTO v_proiect FROM public.sites s WHERE s.id = p_site_id FOR SHARE;' '  SELECT s.proiect_id INTO v_proiect FROM public.sites s WHERE s.id = p_site_id;'
# (r4, Jakarinos r3 P2: țintele pe forma r3 a scanării — array_agg peste subinterogarea cu lock; fiecare găsită EXACT o dată, altfel „nu se gaseste”)
mutant 2 "fara FOR KEY SHARE pe tronsoanele proiectului" "T1 T4 T5 T7" \
  '    SELECT t.id FROM public.executie_tronsoane t WHERE t.proiect_id = v_proiect ORDER BY t.id FOR KEY SHARE) b;' '    SELECT t.id FROM public.executie_tronsoane t WHERE t.proiect_id = v_proiect ORDER BY t.id) b;'
# M3 = regresia r1: lock DOAR pe tronsonul ales, numărătoarea tot pe toate rândurile proiectului (aceeași decizie, fără lock pe celelalte)
mutant 3 "lock doar pe tronsonul ales (r1)" "T7" \
  '    SELECT t.id FROM public.executie_tronsoane t WHERE t.proiect_id = v_proiect ORDER BY t.id FOR KEY SHARE) b;' '    SELECT t.id FROM public.executie_tronsoane t WHERE t.proiect_id = v_proiect AND (t.id <> p_tronson_id OR EXISTS (SELECT 1 FROM public.executie_tronsoane x WHERE x.id = p_tronson_id FOR KEY SHARE)) ORDER BY t.id) b;'

# proba NEGATIVĂ (r5; r6 Jakarinos r5 P2: apelul inexistent IMEDIAT după lock-ul pe șantier — punct executat sigur de T8, înaintea oricărui
# „return false”): B așteaptă, apoi pică cu 42883 → TREBUIE clasificată INVALIDĂ, cu B_STARE = 42883 verificat explicit
ASTEPT_INVALIDA=1
mutant 9 "PROBA NEGATIVA: eroare auxiliara injectata" "T8" \
  '  IF v_proiect IS NULL THEN RETURN false; END IF;' $'  PERFORM public.fn_nu_exista_t(1);\n  IF v_proiect IS NULL THEN RETURN false; END IF;'
ASTEPT_INVALIDA=0

[ "$esec" = 0 ] && echo "TOTUL OK" || echo "ESEC: $esec"
