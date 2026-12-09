#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270210b (Logistică / QR: alimentarea din rezervorul șantierului prin fn_qr_alimentare_oscar): sesiuni psql REALE,
# cu barieră explicită, pe un cluster PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta: aici a doua trimitere vine
# cât prima e încă necomisă și ține lock-urile. Tiparul (coproc + \warn + observatorul pe pg_stat_activity) e cel din 20270110a_…_concurenta.sh.
#
# CE ATINGE (exact):
#   * BAZE: creează <nume_baza_noua> și câte o bază <nume_baza_noua>_mN pentru fiecare mutant; le ȘTERGE pe toate la final (DROP DATABASE … WITH (FORCE)),
#     inclusiv la întrerupere (trap EXIT / INT / TERM). Nu se conectează la altă bază decât `postgres` (CREATE / DROP) și bazele create de el.
#   * ROLURI la nivel de CLUSTER: scheletul (supabase/tests/20270210b_logistica_rezervor_santier_schelet.sql) creează, DOAR dacă lipsesc, rolurile anon,
#     authenticated, service_role (BYPASSRLS), supabase_auth_admin. Scriptul notează ÎNAINTE care lipsesc și le ȘTERGE la final pe cele create de el;
#     rolurile preexistente nu sunt atinse. De aceea rulează DOAR cu QR_CLUSTER_DISPENSABIL=da: NU pe clona de producție, NU pe un cluster folosit la altceva.
#   * FIȘIERE: un folder temporar (mktemp -d) cu DDL-ul extras și jurnalele sesiunilor; șters la final (la eșec, cozile jurnalelor se afișează înainte).
#   * REȚEA: doar conexiunile psql la cluster (PGHOST / PGPORT / PGUSER / PGPASSWORD sau pgpass).
# CE APLICĂ: scheletul + secțiunile 2–4 ale migrării (textul EXACT dintre marcajele „-- ─── 2.” și „-- ─── 5.”), fără gărzile runnerului; la mutanți,
#   același text cu O schimbare. Aplicarea completă prin runner (manifestul L15, aplicare → revenire → reaplicare) e pasul SEPARAT al coordonatorului, pe clonă.
#
# CUM SE RULEAZĂ (coordonatorul; cere bash ≥ 4 (coproc), psql ≥ 13 (\warn, :LAST_ERROR_MESSAGE), conectare ca superuser `postgres`):
#     QR_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres PGPASSWORD=… bash supabase/tests/20270210b_logistica_rezervor_santier_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin, toți mutanții sunt PRINȘI și curățenia a reușit; 1 = altfel; 2 = refuz / folosire greșită.
#
# BARIERA (fără sleep în script): sesiunea A e un psql ținut deschis (coproc); după fiecare pas A scrie pe stderr `\warn <PAS> :SQLSTATE`, iar scriptul
#   BLOCHEAZĂ până primește marcajul (lock-urile lui A sunt luate și necomise). Sesiunea B (funcția edge, ca service_role) pornește în fundal
#   (PGAPPNAME=qr_B); OBSERVATORUL așteaptă pe server până când B apare în pg_stat_activity cu wait_event_type = 'Lock' (plafon 10 s = eșec vizibil):
#   abia atunci A comite. B își scrie rezultatul (`B_REZ :SQLSTATE`, `B_R :r`) și scriptul îl culege cu `wait $PID`.
#
# SCENARII (așteptările scrise de mână):
#   C1 c_aceeasi_cheie        A: alimentare 10 L cu cheia K pe șantierul 4 (necomisă). B: aceeași cheie, aceleași date → așteaptă cheia; după COMMIT →
#                             {deja: true}, același rând; un singur rând cu K, stocul R1 scăzut o dată (1000 → 990).
#   C2 c_stoc_sub_lock        R2 (șantierul 6) are 100 L. A: 80 L cu K1 (necomis). B: 80 L cu K2 → așteaptă rezervorul; după COMMIT → STOC_INSUFICIENT;
#                             stocul final 20 (nu -60), un singur rând.
#   C3 c_rezervor_dezlegat    A: R1 dezlegat de șantierul 4 (UPDATE necomis). B: alimentare pe șantierul 4 → așteaptă rândul R1; după COMMIT →
#                             FARA_REZERVOR, nimic scris.
#   C4 c_rezervor_schimbat    A: R1 dezlegat și R8 legat de șantierul 4 (necomis). B: alimentare pe șantierul 4 → așteaptă R1; după COMMIT →
#                             REZERVOR_SCHIMBAT (rezervorul recitit nu e cel blocat), nimic scris.
#   (r2, Jakarinos r1 P1: starea și ștergerea șantierului)
#   C5 c_santier_inchis       A: șantierul 4 închis (UPDATE active = false, necomis). B: alimentare pe 4 → așteaptă șantierul; după COMMIT →
#                             SANTIER_INACTIV, nimic scris.
#   C6 c_santier_sters        A: șantierul 4 șters (DELETE, necomis; FK-ul dezleagă R1). B: alimentare pe 4 → așteaptă șantierul; după COMMIT →
#                             SANTIER_INVALID, fără deadlock, nimic scris.
#   C7 c_stergere_dupa_rpc    A: alimentare pe 4 (necomisă, ține șantierul și R1). B: DELETE șantierul 4 → așteaptă; după COMMIT-ul lui A →
#                             B reușește (00000), fără deadlock; alimentarea rămâne, cu site_id NULL (FK ON DELETE SET NULL).
#   (r3, Jakarinos r2 P1: ștergerea utilajului — CASCADE pe alimentări → trigger-ul de stoc pe rezervor)
#   C8 c_utilaj_sters         utilajul 101 are o alimentare veche din R1. A: DELETE utilajul (necomis; ține utilajul și R1). B: alimentare pentru 101
#                             → așteaptă utilajul; după COMMIT → UTILAJ_INVALID, fără deadlock, nimic scris; stocul R1 = 1000 + 5.
#   C9 c_stergere_utilaj_dupa_rpc  A: alimentare 10 L pentru 101 (necomisă). B: DELETE utilajul → așteaptă; după COMMIT-ul lui A → B reușește,
#                             fără deadlock; CASCADE șterge ambele alimentări, stocul R1 = 1005.
# MUTANȚI (fiecare TREBUIE să pice scenariul lui): M1 fără lock pe cheia cererii (C1: B pică pe cheia unică, 23505); M2 fără FOR UPDATE pe rezervor
#   (C2: stocul trece pe minus); M3 fără recitirea după lock (C3, C4: B scrie pe rezervorul dezlegat); M4 fără FOR SHARE pe șantier (C5: B scrie pe
#   șantierul închis, fără să aștepte; C6: B vede șantierul vechi și răspunde FARA_REZERVOR în loc de SANTIER_INVALID); M5 fără KEY SHARE pe utilaj
#   (C8: B pică pe FK-ul utilajului, 23503, în loc de UTILAJ_INVALID).
set -u
set -o pipefail

if [ "${QR_CLUSTER_DISPENSABIL:-}" != "da" ]; then
  echo "refuz: scriptul creeaza / sterge baze si poate crea roluri la nivel de CLUSTER; ruleaza-l DOAR pe un cluster complet dispensabil, cu QR_CLUSTER_DISPENSABIL=da" >&2
  exit 2
fi
if [ $# -ne 1 ] || ! [[ "$1" =~ ^[a-z][a-z0-9_]{2,40}$ ]]; then echo "folosire: QR_CLUSTER_DISPENSABIL=da $0 <nume_baza_noua (a-z0-9_)>" >&2; exit 2; fi
BAZA="$1"
RADACINA="$(cd "$(dirname "$0")/../.." && pwd)"
MIG="$RADACINA/supabase/migrations/20270210b_logistica_rezervor_santier.sql"
SCHELET="$RADACINA/supabase/tests/20270210b_logistica_rezervor_santier_schelet.sql"
[ -r "$MIG" ] && [ -r "$SCHELET" ] || { echo "lipsesc migrarea / scheletul" >&2; exit 2; }

PSM=(psql -X -q -w -v ON_ERROR_STOP=1 -d postgres)
VERS_CLIENT="$(psql --version 2>/dev/null | sed -n 's/^psql (PostgreSQL) \([0-9]*\).*/\1/p')"
if [ -z "$VERS_CLIENT" ] || [ "$VERS_CLIENT" -lt 13 ]; then echo "refuz: psql >= 13; gasit: $(psql --version 2>&1)" >&2; exit 2; fi
PRE="$("${PSM[@]}" -tAc "SELECT current_setting('server_version_num')::int >= 170000, current_user = 'postgres', (SELECT rolsuper FROM pg_roles WHERE rolname = current_user), EXISTS (SELECT 1 FROM pg_database WHERE datname LIKE '${BAZA}%')")" || { echo "refuz: nu ma pot conecta la baza postgres" >&2; exit 2; }
case "$PRE" in
  t\|t\|t\|f) ;;
  t\|t\|t\|t) echo "refuz: exista deja o baza $BAZA* (aleg alt nume; nu sterg nimic existent)" >&2; exit 2;;
  *) echo "refuz: cere PostgreSQL >= 17, current_user = postgres, superuser (primit: $PRE)" >&2; exit 2;;
esac

D="$(mktemp -d -t qr_concurenta_XXXXXX)"
DDL="$D/ddl.sql"; A_OUT="$D/A.stdout.log"; A_ERR="$D/A.stderr.log"; B_LOG="$D/B.log"; B_TOT="$D/B.toate.log"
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
# așteptările unui scenariu se numără LOCAL (nesec): scenariul corect cere 0, mutantul cere > 0
astept() { if [ "$2" = "$1" ]; then echo "      ok  $3 → $2"; else echo "      ABATERE  $3 → $2 (astepta $1)"; nesec=$((nesec + 1)); fi; }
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
# B: o singură trimitere, ca funcția edge (service_role), în fundal; rezultatul în B_STARE (SQLSTATE) și B_R (jsonb-ul RPC-ului)
pornesteB() {   # <instructiunea SELECT … AS r>
  printf '%s\n' "SET lock_timeout = '20s';" "BEGIN;" "$CA_SERVER" "$1 \\gset" "\\echo B_REZ :SQLSTATE" "\\echo B_R :r" "COMMIT;" > "$D/B.sql"
  PGAPPNAME=qr_B psql -X -q -w -v ON_ERROR_STOP=0 -d "$CUR" -f "$D/B.sql" > "$B_LOG" 2>&1 &
  B_PID=$!
}
asteaptaB() {
  wait "$B_PID" 2>/dev/null; B_PID=''
  { echo "── B ($CUR) ──"; cat "$B_LOG"; } >> "$B_TOT"
  B_STARE="$(sed -n 's/^B_REZ //p' "$B_LOG" | tail -n 1)"; [ -n "$B_STARE" ] || B_STARE='FARA_MARCAJ'
  B_R="$(sed -n 's/^B_R //p' "$B_LOG" | tail -n 1)"
}
# câmpurile din jsonb-ul RPC-ului (forma jsonb: "cheie": valoare)
camp() { printf '%s' "$1" | sed -n "s/.*\"$2\": *\"\\{0,1\\}\\([A-Za-z0-9_.-]*\\).*/\\1/p" | head -n 1; }
# observatorul: sesiunea qr_B e blocată pe un lock (pg_stat_activity), plafon 10 s
bariera() {
  local r
  r="$(psql -X -q -w -d "$CUR" -tAc "DO \$o\$ DECLARE i int := 0; BEGIN LOOP EXIT WHEN EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND application_name = 'qr_B' AND wait_event_type = 'Lock'); i := i + 1; IF i > 500 THEN RAISE EXCEPTION 'qr_B nu asteapta pe niciun lock'; END IF; PERFORM pg_sleep(0.02); END LOOP; END \$o\$; SELECT 'BARIERA_OK';" 2>&1)"
  astept BARIERA_OK "$r" "observatorul: qr_B asteapta pe un lock (wait_event_type = Lock)"
}
cheie() { q "SELECT gen_random_uuid()"; }
# apelul funcției edge: <cheie> <santier> <litri>
rpc_sql() { printf "SELECT public.fn_qr_alimentare_oscar('%s'::uuid, 101, %s, %s, 500, 1100, NULL, 44.9, 26.0, NULL, 'UA_T', '[QR] proba') AS r" "$1" "$2" "$3"; }

# ── fixtura, în fiecare bază (după DDL): șantierele, rezervoarele (R1 pe 4 cu 1000 L, R2 pe 6, R8 nelegat), utilajul, angajatul ──
FIXTURA="$(cat <<'SQL'
INSERT INTO public.sites (id, name, active) VALUES (4, 'SANT_T_LOT1', true), (6, 'SANT_T_LOT2', true);
INSERT INTO public.logistica_rezervoare (id, nume, tip, activ, stoc_curent_litri, site_id) VALUES
  (1, 'REZ_T_1', 'rezervor_propriu', true, 1000, 4), (2, 'REZ_T_2', 'rezervor_propriu', true, 100, 6), (8, 'REZ_T_8', 'rezervor_propriu', true, 500, NULL);
INSERT INTO public.logistica_active (id, cod_intern, marca, model, ore_functionare_actuale) VALUES (101, 'UT_T_101', 'MARCA_T', 'EXCAVATOR_T', 1000);
INSERT INTO public.employees (id, name) VALUES (500, 'SOFER_T UNU');
SQL
)"
creeaza_baza() {   # <nume> <fisier ddl>
  if "${PSM[@]}" -c "CREATE DATABASE \"$1\"" > /dev/null; then BAZE_CREATE+=("$1"); else echo "refuz: CREATE DATABASE $1 a esuat" >&2; exit 2; fi
  psql -X -q -w -v ON_ERROR_STOP=1 -d "$1" -1 -f <(tr -d '\r' < "$SCHELET") > /dev/null || return 1
  psql -X -q -w -v ON_ERROR_STOP=1 -d "$1" -1 -f "$2" > /dev/null || return 1
  psql -X -q -w -v ON_ERROR_STOP=1 -d "$1" -1 -c "$FIXTURA" > /dev/null || return 1
}
# readuce fixtura între scenarii (aceeași bază): legăturile, stocurile, fără alimentări
reset_fixtura() {
  q "DELETE FROM public.logistica_alimentari; INSERT INTO public.sites (id, name, active) VALUES (4, 'SANT_T_LOT1', true) ON CONFLICT (id) DO UPDATE SET active = true; INSERT INTO public.logistica_active (id, cod_intern, marca, model, ore_functionare_actuale) VALUES (101, 'UT_T_101', 'MARCA_T', 'EXCAVATOR_T', 1000) ON CONFLICT (id) DO NOTHING; UPDATE public.logistica_rezervoare SET site_id = v.s, stoc_curent_litri = v.st FROM (VALUES (1, 4, 1000), (2, 6, 100), (8, NULL::integer, 500)) v(r, s, st) WHERE id = v.r;" > /dev/null
}

C1() {
  local K; reset_fixtura; K="$(cheie)"
  deschideA
  pasA C1a "BEGIN;" "$CA_SERVER" "$(rpc_sql "$K" 4 10);"; astept 00000 "$A_STARE" "A: alimentarea 10 L cu cheia K (necomisa)"
  pornesteB "$(rpc_sql "$K" 4 10)"
  bariera
  pasA C1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: aceeasi cheie, aceleasi date"
  astept true "$(camp "$B_R" deja)" "B: {deja: true}"
  inchideA
  astept "1|990.00" "$(q "SELECT count(*) || '|' || (SELECT stoc_curent_litri FROM public.logistica_rezervoare WHERE id = 1) FROM public.logistica_alimentari WHERE qr_cerere_id = '$K'")" "un rand cu K, stocul R1 scazut o data"
}
C2() {
  reset_fixtura
  deschideA
  pasA C2a "BEGIN;" "$CA_SERVER" "$(rpc_sql "$(cheie)" 6 80);"; astept 00000 "$A_STARE" "A: 80 L din R2 (necomis)"
  pornesteB "$(rpc_sql "$(cheie)" 6 80)"
  bariera
  pasA C2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: a doua alimentare 80 L"; astept STOC_INSUFICIENT "$(camp "$B_R" cod)" "B: codul refuzului"
  inchideA
  astept "1|20.00" "$(q "SELECT count(*) || '|' || (SELECT stoc_curent_litri FROM public.logistica_rezervoare WHERE id = 2) FROM public.logistica_alimentari WHERE rezervor_id = 2")" "un rand, stocul final 20 (nu -60)"
}
C3() {
  local K; reset_fixtura; K="$(cheie)"
  deschideA
  pasA C3a "BEGIN;" "UPDATE public.logistica_rezervoare SET site_id = NULL WHERE id = 1;"; astept 00000 "$A_STARE" "A: R1 dezlegat de santierul 4 (necomis)"
  pornesteB "$(rpc_sql "$K" 4 10)"
  bariera
  pasA C3b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: alimentarea pe santierul 4"; astept FARA_REZERVOR "$(camp "$B_R" cod)" "B: codul refuzului"
  inchideA
  astept "0|1000.00" "$(q "SELECT count(*) || '|' || (SELECT stoc_curent_litri FROM public.logistica_rezervoare WHERE id = 1) FROM public.logistica_alimentari WHERE qr_cerere_id = '$K'")" "nimic scris, stocul R1 neatins"
}
C4() {
  local K; reset_fixtura; K="$(cheie)"
  deschideA
  pasA C4a "BEGIN;" "UPDATE public.logistica_rezervoare SET site_id = NULL WHERE id = 1;" "UPDATE public.logistica_rezervoare SET site_id = 4 WHERE id = 8;"
  astept 00000 "$A_STARE" "A: R1 dezlegat, R8 legat de santierul 4 (necomis)"
  pornesteB "$(rpc_sql "$K" 4 10)"
  bariera
  pasA C4b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: alimentarea pe santierul 4"; astept REZERVOR_SCHIMBAT "$(camp "$B_R" cod)" "B: codul refuzului"
  inchideA
  astept "0|1000.00|500.00" "$(q "SELECT count(*) || '|' || (SELECT stoc_curent_litri FROM public.logistica_rezervoare WHERE id = 1) || '|' || (SELECT stoc_curent_litri FROM public.logistica_rezervoare WHERE id = 8) FROM public.logistica_alimentari WHERE qr_cerere_id = '$K'")" "nimic scris, stocurile neatinse"
}

C5() {
  local K; reset_fixtura; K="$(cheie)"
  deschideA
  pasA C5a "BEGIN;" "UPDATE public.sites SET active = false WHERE id = 4;"; astept 00000 "$A_STARE" "A: santierul 4 inchis (necomis)"
  pornesteB "$(rpc_sql "$K" 4 10)"
  bariera
  pasA C5b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: alimentarea pe santierul 4"; astept SANTIER_INACTIV "$(camp "$B_R" cod)" "B: codul refuzului"
  inchideA
  astept "0|1000.00" "$(q "SELECT count(*) || '|' || (SELECT stoc_curent_litri FROM public.logistica_rezervoare WHERE id = 1) FROM public.logistica_alimentari WHERE qr_cerere_id = '$K'")" "nimic scris, stocul R1 neatins"
}
C6() {
  local K; reset_fixtura; K="$(cheie)"
  deschideA
  pasA C6a "BEGIN;" "DELETE FROM public.sites WHERE id = 4;"; astept 00000 "$A_STARE" "A: santierul 4 sters (necomis; R1 dezlegat prin FK)"
  pornesteB "$(rpc_sql "$K" 4 10)"
  bariera
  pasA C6b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: alimentarea pe santierul 4 (fara deadlock)"; astept SANTIER_INVALID "$(camp "$B_R" cod)" "B: codul refuzului"
  inchideA
  astept "0|1000.00" "$(q "SELECT count(*) || '|' || (SELECT stoc_curent_litri FROM public.logistica_rezervoare WHERE id = 1) FROM public.logistica_alimentari WHERE qr_cerere_id = '$K'")" "nimic scris, stocul R1 neatins"
}
C7() {
  local K; reset_fixtura; K="$(cheie)"
  deschideA
  pasA C7a "BEGIN;" "$CA_SERVER" "$(rpc_sql "$K" 4 10);"; astept 00000 "$A_STARE" "A: alimentarea pe santierul 4 (necomisa)"
  pornesteB "DELETE FROM public.sites WHERE id = 4 RETURNING id AS r"
  bariera
  pasA C7b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: stergerea santierului dupa alimentare (fara deadlock)"
  inchideA
  astept "1||990.00" "$(q "SELECT count(*) || '|' || coalesce(max(site_id)::text, '') || '|' || (SELECT stoc_curent_litri FROM public.logistica_rezervoare WHERE id = 1) FROM public.logistica_alimentari WHERE qr_cerere_id = '$K'")" "alimentarea ramasa (site_id NULL), stocul scazut o data"
}

# alimentarea veche a utilajului 101 din R1 (introdusă de mână): ștergerea utilajului o șterge prin CASCADE, iar trigger-ul de stoc atinge R1
alim_veche() { q "INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, rezervor_id, statie_combustibil) VALUES (101, DATE '2026-11-01', 5, 1, 'REZ_T_1'); UPDATE public.logistica_rezervoare SET stoc_curent_litri = 1000 WHERE id = 1;" > /dev/null; }
C8() {
  local K; reset_fixtura; alim_veche; K="$(cheie)"
  deschideA
  pasA C8a "BEGIN;" "DELETE FROM public.logistica_active WHERE id = 101;"; astept 00000 "$A_STARE" "A: utilajul 101 sters (necomis; CASCADE pe alimentarea veche, stocul R1 atins)"
  pornesteB "$(rpc_sql "$K" 4 10)"
  bariera
  pasA C8b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: alimentarea utilajului sters (fara deadlock)"; astept UTILAJ_INVALID "$(camp "$B_R" cod)" "B: codul refuzului"
  inchideA
  astept "0|1005.00" "$(q "SELECT count(*) || '|' || (SELECT stoc_curent_litri FROM public.logistica_rezervoare WHERE id = 1) FROM public.logistica_alimentari WHERE qr_cerere_id = '$K'")" "nimic scris; stocul R1 = 1000 + 5 (alimentarea veche stearsa)"
}
C9() {
  local K; reset_fixtura; alim_veche; K="$(cheie)"
  deschideA
  pasA C9a "BEGIN;" "$CA_SERVER" "$(rpc_sql "$K" 4 10);"; astept 00000 "$A_STARE" "A: alimentarea utilajului 101 (necomisa)"
  pornesteB "DELETE FROM public.logistica_active WHERE id = 101 RETURNING id AS r"
  bariera
  pasA C9b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: stergerea utilajului dupa alimentare (fara deadlock)"
  inchideA
  astept "0|1005.00" "$(q "SELECT count(*) || '|' || (SELECT stoc_curent_litri FROM public.logistica_rezervoare WHERE id = 1) FROM public.logistica_alimentari WHERE active_id = 101")" "CASCADE: ambele alimentari sterse, stocul R1 refacut (1000 - 10 + 10 + 5)"
}

echo "0. bazele de unica folosinta: scheletul + DDL-ul migrarii (sectiunile 2-4) + fixtura"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT string_agg(rolname, ' ') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role', 'supabase_auth_admin')") "
for r in "${ROLURI[@]}"; do case "$EXISTENTE" in *" $r "*) ;; *) ROLURI_CREATE+=("$r");; esac; done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
tr -d '\r' < "$MIG" | sed -n '/^-- ─── 2\. /,/^-- ─── 5\. /p' > "$DDL"
grep -q '^CREATE FUNCTION public.fn_qr_alimentare_oscar' "$DDL" && grep -q '^ALTER TABLE public.logistica_rezervoare ADD COLUMN site_id integer;' "$DDL"
ok $? "DDL-ul extras din migrare (coloana + RPC-ul prezente)"
CUR="$BAZA"
creeaza_baza "$BAZA" "$DDL"; ok $? "baza $BAZA: schelet + DDL + fixtura"

echo "1. scenariile pe migrarea corecta (fiecare: 0 abateri)"
for s in C1 C2 C3 C4 C5 C6 C7 C8 C9; do
  nesec=0; echo "   $s"; "$s"; ok "$nesec" "$s: toate asteptarile ($nesec abateri)"
done

echo "2. MUTANTII (fiecare TREBUIE sa pice scenariul lui)"
mutant() {   # <nr> <nume> <scenarii> <din> <in> [<din2> <in2>]
  local nr="$1" nume="$2" scen="$3" text; text="$(cat "$DDL")"
  shift 3
  while [ $# -ge 2 ]; do
    case "$text" in *"$1"*) ;; *) ok 1 "M$nr ($nume): textul mutantului nu se gaseste"; return;; esac
    text="${text/"$1"/"$2"}"; shift 2
  done
  printf '%s\n' "$text" > "$D/ddl_m$nr.sql"
  CUR="${BAZA}_m$nr"
  creeaza_baza "$CUR" "$D/ddl_m$nr.sql" || { ok 1 "M$nr ($nume): baza mutantului nu s-a creat"; CUR="$BAZA"; return; }
  local s
  for s in $scen; do
    nesec=0; echo "   M$nr $s"; "$s"
    if [ "$nesec" -gt 0 ]; then ok 0 "M$nr ($nume) PRINS de $s ($nesec abateri)"; else ok 1 "M$nr ($nume) NEPRINS de $s"; fi
  done
  CUR="$BAZA"
}
mutant 1 "fara lock pe cheia cererii" "C1" \
  $'  PERFORM pg_advisory_xact_lock(hashtextextended(\'qr_alimentare_oscar:\' || p_cerere::text, 0));\n' ''
mutant 2 "fara FOR UPDATE pe rezervoarele santierului" "C2" \
  '     ORDER BY r.id FOR UPDATE) r;' '     ORDER BY r.id) r;'
mutant 3 "fara recitirea dupa lock" "C3 C4" \
  '  SELECT array_agg(q.rezervor_id ORDER BY q.rezervor_id) INTO v_acum FROM public.fn_qr_rezervoare_santier(p_site_id) q;' '  v_acum := v_blocate;'
mutant 4 "fara FOR SHARE pe santier" "C5 C6" \
  '  SELECT s.active INTO v_activ FROM public.sites s WHERE s.id = p_site_id FOR SHARE;' '  SELECT s.active INTO v_activ FROM public.sites s WHERE s.id = p_site_id;'
mutant 5 "fara KEY SHARE pe utilaj" "C8" \
  '  PERFORM 1 FROM public.logistica_active la WHERE la.id = p_active_id FOR KEY SHARE;' '  PERFORM 1 FROM public.logistica_active la WHERE la.id = p_active_id;'

[ "$esec" = 0 ] && echo "TOTUL OK" || echo "ESEC: $esec"
