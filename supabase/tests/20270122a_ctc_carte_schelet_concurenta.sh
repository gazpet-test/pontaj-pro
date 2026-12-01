#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270122a (CTC S0a: scheletul cărții tehnice): sesiuni psql REALE, cu barieră explicită, pe un cluster
# PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta: aici a doua operație vine cât prima e încă necomisă și ține
# lock-urile (rândul cărții FOR UPDATE, rândurile copil, tuplul necomis de sub indexul unic). Același tipar ca
# supabase/tests/20270117a_izometrie_suduri_dosar_concurenta.sh (coproc + \warn + observator pe pg_stat_activity, fără sleep orb). Cerut de Jakarinos (#1242 r1, d).
#
# CE ATINGE (exact):
#   * BAZA: creează <nume_baza_noua> (refuză dacă există) și o ȘTERGE la final (DROP DATABASE … WITH (FORCE)), inclusiv la întrerupere (trap).
#   * ROLURI la nivel de CLUSTER: anon, authenticated (NOLOGIN NOINHERIT), service_role (NOLOGIN NOINHERIT BYPASSRLS) — create DOAR dacă lipsesc și ȘTERSE la
#     final doar cele create aici → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da (NU pe clona de producție).
#   * FIȘIERE: un folder temporar (mktemp -d) cu SQL-ul extras și jurnalele; șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice.
# CE APLICĂ: scheletul 20270122a (supabase/tests/20270122a_ctc_carte_schelet_schelet.sql) + schimbarea migrării (de la (după) „END $stare$;” la
#   (fără) „-- ─── 13. Postcondiții”), extrasă EXACT, FĂRĂ $pre$ / $lock$ / $stare$ / $post$ (gărzile runnerului). Aplicarea completă prin runner e pasul
#   SEPARAT al coordonatorului (docs/LIVRARE_L15_V2.md).
#
# CUM SE RULEAZĂ (coordonatorul; cere bash ≥ 4 (coproc), psql ≥ 13, python3, conectare ca superuser `postgres`):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres bash supabase/tests/20270122a_ctc_carte_schelet_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (linia `TOTUL OK` în jurnal) ȘI curățenia a reușit; 1 = cel puțin o așteptare nu se ține (`ESEC: …`)
#   sau o curățenie a eșuat; 2 = refuz / folosire greșită. ATENȚIE: curățenia (trap EXIT: DROP DATABASE / DROP ROLE) se scrie DUPĂ `TOTUL OK`,
#   deci ultima linie a jurnalului e „OK curatenie: …”, nu `TOTUL OK`. Verdictul corect al unui wrapper: exit 0 + `grep -qx 'TOTUL OK'` +
#   nicio linie `  NU ` (inclusiv la curățenie) — nu „ultima linie = TOTUL OK” (așa a raportat greșit EXIT=1 wrapper-ul probei 20270117a, 30.11.2026).
#
# SCENARII (așteptările scrise de mână din docs/ctc/S0_SCHELET_CARTE.md §1.2–1.5):
#   c_config_simultan   A: fn_ctc_config_noua(C1, S_A) NECOMIS (cartea FOR UPDATE). B: fn_ctc_config_noua(C1, S_B ≠ S_A) → AȘTEAPTĂ cartea (bariera:
#                       blocat CHIAR de A). A COMMIT → B: 00000, versiunea 2 (nu 1 în paralel), EXACT o configurație activă (v2), v1 inlocuita.
#   c_config_identica   B trimite ACEEAȘI configurație ca A (necomisă) → după commit-ul lui A: 23505 „identică”, fără versiune nouă.
#   c_cod_dublu         A: fn_ctc_unitate_adauga(C1, 'T1') NECOMIS. B: aceeași carte, același cod 'T1' → așteaptă cartea. A COMMIT → B: 23505 (indexul
#                       unic parțial pe unitățile active), o singură unitate 'T1' activă.
#   c_confirmare_dupa_editare  rânduri PCCVI confirmate. A: fn_ctc_pccvi_rand_salveaza(2.4 → respins) NECOMIS. B: fn_ctc_pccvi_confirma(C1) → așteaptă cartea.
#                       A COMMIT → B: 00000 și amprenta scrisă = amprenta rândurilor DUPĂ editarea lui A → view 'confirmat' (confirmarea nu e veche).
#   c_editare_dupa_confirmare  invers: A confirmă NECOMIS; B editează 2.4 → așteaptă. A COMMIT → B trece → view 'schimbat' (lista confirmată nu mai e cea de azi).
#   c_proiect_vs_schelet_nou  cartea C3 (proiectul D) FĂRĂ niciun rând de schelet. A: fn_ctc_pccvi_rand_salveaza(C3, …) NECOMIS (cartea C3 FOR UPDATE).
#                       B (cont CTC cu steagul vechi): UPDATE ctc_carti SET proiect_id = E (proiect fără carte) pe C3 → așteaptă rândul cărții. A COMMIT → B:
#                       23514 — trigger-ul trg_ctc_carti_proiect_inghetat (SECURITY DEFINER) vede rândul PCCVI COMIS de A (nu exista nimic înainte, deci
#                       refuzul vine doar din ce a comis A); proiectul cărții neschimbat. Apoi, secvențial: aceeași mutare pe o carte fără schelet trece.
#                       (Jakarinos r1 P1 / r2 P2: cazul cu configurația deja comisă nu dovedea citirea rândului nou.)
#   Bariera verifică și că B e blocat CHIAR de A (pg_blocking_pids), cu pg_stat_clear_snapshot() la fiecare iterație.
set -u
set -o pipefail

if [ "${CP_CLUSTER_DISPENSABIL:-}" != "da" ]; then
  echo "refuz: scriptul creeaza / sterge o baza si poate crea roluri la nivel de CLUSTER; ruleaza-l DOAR pe un cluster complet dispensabil, cu CP_CLUSTER_DISPENSABIL=da" >&2
  exit 2
fi
if [ $# -ne 1 ] || ! [[ "$1" =~ ^[a-z][a-z0-9_]{2,40}$ ]]; then echo "folosire: CP_CLUSTER_DISPENSABIL=da $0 <nume_baza_noua (a-z0-9_)>" >&2; exit 2; fi
BAZA="$1"
RADACINA="$(cd "$(dirname "$0")/../.." && pwd)"
MIG="$RADACINA/supabase/migrations/20270122a_ctc_carte_schelet.sql"
SCHELET="$RADACINA/supabase/tests/20270122a_ctc_carte_schelet_schelet.sql"
[ -r "$MIG" ] && [ -r "$SCHELET" ] || { echo "lipsesc migrarea / scheletul" >&2; exit 2; }
command -v python3 > /dev/null || { echo "refuz: python3 lipseste (extragerea SQL-ului)" >&2; exit 2; }
export PGCLIENTENCODING=UTF8

PSM=(psql -X -q -w -v ON_ERROR_STOP=1 -d postgres)
VERS_CLIENT="$(psql --version 2>/dev/null | sed -n 's/^psql (PostgreSQL) \([0-9]*\).*/\1/p')"
if [ -z "$VERS_CLIENT" ] || [ "$VERS_CLIENT" -lt 13 ]; then echo "refuz: psql >= 13; gasit: $(psql --version 2>&1)" >&2; exit 2; fi
PRE="$("${PSM[@]}" -tAc "SELECT current_setting('server_version_num')::int >= 170000, current_user = 'postgres', (SELECT rolsuper FROM pg_roles WHERE rolname = current_user), EXISTS (SELECT 1 FROM pg_database WHERE datname = '$BAZA')")" || { echo "refuz: nu ma pot conecta la baza postgres" >&2; exit 2; }
case "$PRE" in
  t\|t\|t\|f) ;;
  t\|t\|t\|t) echo "refuz: baza $BAZA exista deja (aleg alt nume; nu sterg nimic existent)" >&2; exit 2;;
  *) echo "refuz: cere PostgreSQL >= 17, current_user = postgres, superuser (primit: $PRE)" >&2; exit 2;;
esac
ROL_ALTFEL="$("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' ' ORDER BY rolname), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') AND (rolsuper OR rolinherit OR rolcanlogin OR rolbypassrls IS DISTINCT FROM (rolname = 'service_role'))")" || exit 2
if [ -n "$ROL_ALTFEL" ]; then echo "refuz: rolurile existente $ROL_ALTFEL au alte atribute decat scheletul (superuser / INHERIT / LOGIN / BYPASSRLS); nu le ating" >&2; exit 2; fi

D="$(mktemp -d -t cp_s0_XXXXXX)"
A_OUT="$D/A.stdout.log"; A_ERR="$D/A.stderr.log"; B_LOG="$D/B.log"; B_TOT="$D/B.toate.log"
: > "$A_ERR"; : > "$B_TOT"
BAZA_CREATA=0; A_DESCHIS=0; esec=0; B_PID=''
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
  if [ "$BAZA_CREATA" = 1 ]; then
    if "${PSM[@]}" -c "DROP DATABASE \"$BAZA\" WITH (FORCE)" > /dev/null; then echo "  OK  curatenie: DROP DATABASE $BAZA"; else echo "  NU  curatenie: DROP DATABASE $BAZA a esuat (de sters manual)"; cod=1; fi
  fi
  local r i
  for ((i = ${#ROLURI_CREATE[@]} - 1; i >= 0; i--)); do
    r="${ROLURI_CREATE[$i]}"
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
astept() { if [ "$2" = "$1" ]; then echo "      ok  $3 → $2"; else echo "      ABATERE  $3 → $2 (astepta $1)"; esec=$((esec + 1)); fi; }
contine() { case "$2" in *"$1"*) echo "      ok  $3 → contine «$1»";; *) echo "      ABATERE  $3 → «$2» (astepta sa contina «$1»)"; esec=$((esec + 1));; esac; }
q() { psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "$1"; }
U_ED=00000000-0000-4000-8000-0000000000e1; U_ED2=00000000-0000-4000-8000-0000000000e2
PA=101; PB=102; PD=103; PE=104; TA1=1201; TB1=2201; C1=1; C2=2; C3=3
# JWT ca PostgREST: AMBELE surse (request.jwt.claim.sub și request.jwt.claims cu rolul)
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }

# ── 0. rolurile (doar cele care lipsesc), baza, scheletul, schimbarea migrării ──
echo "0. baza de unica folosinta: scheletul 20270122a + schimbarea migrarii (fara \$pre\$ / \$lock\$ / \$stare\$ / \$post\$)"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' '), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')") "
for r in anon authenticated service_role; do
  case "$EXISTENTE" in *" $r "*) continue;; esac
  case "$r" in service_role) atr='NOLOGIN NOINHERIT BYPASSRLS';; *) atr='NOLOGIN NOINHERIT';; esac
  if "${PSM[@]}" -c "CREATE ROLE \"$r\" $atr" > /dev/null; then ROLURI_CREATE+=("$r"); else echo "refuz: CREATE ROLE $r a esuat" >&2; exit 2; fi
done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
if "${PSM[@]}" -c "CREATE DATABASE \"$BAZA\"" > /dev/null; then BAZA_CREATA=1; ok 0 "CREATE DATABASE $BAZA"; else echo "refuz: CREATE DATABASE $BAZA a esuat" >&2; exit 2; fi
python3 - "$SCHELET" "$MIG" "$D" <<'PY'
import sys
schelet_p, mig_p, d = sys.argv[1:4]
citeste = lambda p: open(p, encoding='utf-8').read().replace('\r', '')
SCH, MIG = citeste(schelet_p), citeste(mig_p)
open(d + '/schelet.sql', 'w', encoding='utf-8').write(SCH)
inc, sf = '\nEND $stare$;\n', '\n-- ─── 13. Postcondi'
if MIG.count(inc) != 1 or MIG.count(sf) != 1: sys.exit('migrarea: marcajele END $stare$; / -- ─── 13. Postcondiții nu apar exact o data')
ddl = MIG[MIG.index(inc) + len(inc):MIG.index(sf) + 1]
for interzis in ('DO $pre$', 'END $pre$', 'DO $lock$', 'DO $stare$', 'DO $post$', 'END $post$', "current_setting('gazpet.livrare_migrare'", "current_setting('gazpet.plafon_tranzactie'", 'ag_ina_', 'SEED_MD5'):
    if interzis in ddl: sys.exit('sectiunea extrasa contine o garda a runnerului: ' + interzis)
for obligatoriu in ('CREATE FUNCTION public.fn_ctc_config_noua(', 'CREATE FUNCTION public.fn_ctc_unitate_adauga(', 'CREATE FUNCTION public.fn_ctc_pccvi_confirma(',
                    'CREATE TRIGGER trg_ctc_carti_proiect_inghetat', 'CREATE UNIQUE INDEX ctc_carte_unitati_cod_uq', "INSERT INTO public.ctc_profiluri (cod, denumire) VALUES ('transgaz'"):
    if obligatoriu not in ddl: sys.exit('sectiunea extrasa nu contine: ' + obligatoriu)
open(d + '/ddl.sql', 'w', encoding='utf-8').write(ddl)
print('     extras: scheletul, schimbarea migrarii: %d caractere' % len(ddl))
PY
ok $? "SQL-ul extras (scheletul, schimbarea migrarii)"
[ "$esec" = 0 ] || exit 1
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/schelet.sql" > /dev/null; ok $? "scheletul"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl.sql" > /dev/null; ok $? "schimbarea migrarii 20270122a (o tranzactie)"
astept '7|21|11|60' "$(q "SELECT (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND (c.relname LIKE 'ctc\_profil%' OR c.relname LIKE 'ctc\_carte\_%' OR c.relname LIKE 'ctc\_pccvi%')) || '|' || (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (ARRAY['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt', 'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage'])) || '|' || (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg\_ctc\_%') || '|' || (SELECT count(*) FROM public.ctc_profil_pozitii)")" "obiectele: 7 tabele | 21 functii | 11 trigger-e | 60 pozitii seed"
[ "$esec" = 0 ] || exit 1

# ── fixturile (ca postgres): conturi cu modulul ctc editor (și steagul vechi), două proiecte, tronsoane, două cărți ──
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<SQL > /dev/null
INSERT INTO auth.users (id) VALUES ('$U_ED'), ('$U_ED2');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc) VALUES ('$U_ED', 'EDITOR A', 'manager_santier', false, true), ('$U_ED2', 'EDITOR B', 'manager_santier', false, true);
INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true) ON CONFLICT (key) DO NOTHING;
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$U_ED', 'ctc', 'editor'), ('$U_ED2', 'ctc', 'editor');
INSERT INTO public.executie_proiecte (id, cod_intern, nume) OVERRIDING SYSTEM VALUE VALUES ($PA, 'TEST-A', 'Proiect A'), ($PB, 'TEST-B', 'Proiect B'), ($PD, 'TEST-D', 'Proiect D'), ($PE, 'TEST-E', 'Proiect E (fara carte)');
INSERT INTO public.executie_tronsoane (id, proiect_id, cod, km_start_m, km_end_m) OVERRIDING SYSTEM VALUE VALUES ($TA1, $PA, 'T1', 0, 2000), ($TB1, $PB, 'TR1', 0, 1000);
INSERT INTO public.ctc_carti (id, proiect_id, denumire_obiectiv) OVERRIDING SYSTEM VALUE VALUES ($C1, $PA, 'Cartea A'), ($C2, $PB, 'Cartea B'), ($C3, $PD, 'Cartea D');
SQL
ok $? "fixturile"
[ "$esec" = 0 ] || exit 1
PV1="$(q "SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1")"
[[ "$PV1" =~ ^[0-9]+$ ]]; ok $? "versiunea de profil transgaz v1 (id $PV1)"
# setările (scrise de mână): S_A = Transgaz implicit; S_B = probele grupate
setari() { printf '{"plansa_pvla":"plansa_unitatii","forma_tabel_sudura":"un_rand_pe_sudura","locul_probelor":"%s","cuplari_dupa_proba_finala":"da","inchidere_dupa_proba_finala":"da","locul_etalonarilor":"o_data_partea_I","isc_pe_fd":"dupa_program_avizat","informare_autoritati":"necunoscut","pachet_proba":"necunoscut","pachet_lansare":"necunoscut","numerotare":{"pvrc":"serie_comuna_proiect_volum","pvla":"serie_comuna_proiect_volum","pv_proba":"serie_comuna_proiect_volum","fd_proba":"registrul_constructorului","pvv":"fara_numar","tabel_sudura":"numerotare_proprie","buletin_vt":"numerotare_proprie","decizie":"dezactivat"},"volume":["conducta"]}' "$1"; }
S_A="$(setari intercalate)"; S_B="$(setari grupate)"
config_sql() { printf "SELECT (public.fn_ctc_config_noua(%s, %s, \$j\$%s\$j\$::jsonb, '%s')).versiune;" "$1" "$2" "$3" "$4"; }

# ── sesiunea A (coproc), sesiunea B (fundal), observatorul ──
A_IN=''; A_FD_OUT=''; A_PID_C=''
deschideA() { coproc A { PGAPPNAME=cp_A psql -X -q -w -v ON_ERROR_STOP=0 -d "$BAZA" -f - 2>&1 1>"$A_OUT"; }; A_IN="${A[1]}"; A_FD_OUT="${A[0]}"; A_PID_C="$A_PID"; A_DESCHIS=1; }
asteaptaA() {
  local marcaj="$1" linie; A_STARE=''
  while IFS= read -r -t 60 -u "$A_FD_OUT" linie; do printf '%s\n' "$linie" >> "$A_ERR"; case "$linie" in "$marcaj "*) A_STARE="${linie#"$marcaj" }"; return 0;; esac; done
  A_STARE='FARA_RASPUNS'; return 1
}
pasA() { local marcaj="$1"; shift; printf '%s\n' "$@" "\\warn $marcaj :SQLSTATE" >&"$A_IN"; asteaptaA "$marcaj"; }
inchideA() { local linie; { printf '%s\n' '\q' >&"$A_IN"; } 2>/dev/null || true; while IFS= read -r -t 60 -u "$A_FD_OUT" linie 2>/dev/null; do printf '%s\n' "$linie" >> "$A_ERR"; done; wait "$A_PID_C" 2>/dev/null; A_DESCHIS=0; }
pornesteB() {   # <prolog rol> <instructiune>
  printf '%s\n' "SET lock_timeout = '20s';" "SET default_transaction_isolation = 'read committed';" "BEGIN;" "$1" "$2" "\\echo B_REZ :SQLSTATE" "\\echo B_MSG :LAST_ERROR_MESSAGE" "COMMIT;" "\\echo B_COMMIT :SQLSTATE" > "$D/B.sql"
  PGAPPNAME=cp_B psql -X -q -w -v ON_ERROR_STOP=0 -d "$BAZA" -tA -f "$D/B.sql" > "$B_LOG" 2>&1 &
  B_PID=$!
}
asteaptaB() {
  wait "$B_PID" 2>/dev/null; B_PID=''
  { echo "── B ──"; cat "$B_LOG"; } >> "$B_TOT"
  B_STARE="$(sed -n 's/^B_REZ //p' "$B_LOG" | tail -n 1)"; [ -n "$B_STARE" ] || B_STARE='FARA_MARCAJ'
  B_MSG="$(sed -n 's/^B_MSG //p' "$B_LOG" | tail -n 1)"
  B_REZULTAT="$(grep -v '^B_' "$B_LOG" | grep -v '^$' | tail -n 1)"
}
# observatorul: B așteaptă pe un lock ȘI e blocat chiar de A (pg_blocking_pids)
bariera() {
  local r
  r="$(psql -X -q -w -d "$BAZA" -tAc "DO \$o\$ DECLARE i int := 0; BEGIN LOOP PERFORM pg_stat_clear_snapshot(); EXIT WHEN EXISTS (SELECT 1 FROM pg_stat_activity b WHERE b.datname = current_database() AND b.application_name = 'cp_B' AND b.wait_event_type = 'Lock' AND EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.application_name = 'cp_A' AND a.pid = ANY (pg_blocking_pids(b.pid)))); i := i + 1; IF i > 1500 THEN RAISE EXCEPTION 'cp_B nu asteapta pe un lock tinut de cp_A (30 s)'; END IF; PERFORM pg_sleep(0.02); END LOOP; END \$o\$; SELECT 'BARIERA_OK';" 2>&1)"
  astept BARIERA_OK "$r" "observatorul: B asteapta pe un lock tinut de A (wait_event_type = Lock, pg_blocking_pids)"
}
stare_cfg() { q "SELECT (SELECT count(*) FROM public.ctc_carte_configuratii WHERE carte_id = $1) || '|' || (SELECT count(*) FROM public.ctc_carte_configuratii WHERE carte_id = $1 AND stare = 'activa') || '|' || coalesce((SELECT versiune::text FROM public.ctc_carte_configuratii WHERE carte_id = $1 AND stare = 'activa'), '-')"; }
view_pccvi() { psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "BEGIN; $(ca $U_ED) SELECT pccvi_stare FROM public.v_ctc_carte_schelet WHERE carte_id = $1; ROLLBACK;" | tail -n 1; }

# ── c_config_simultan ──
echo "c_config_simultan (C1): A configureaza NECOMIS (cartea FOR UPDATE); B configureaza altfel → asteapta cartea; A COMMIT → B v2, o singura activa"
{
  deschideA
  pasA S1a "BEGIN;" "$(ca $U_ED)" "$(config_sql $C1 "$PV1" "$S_A" 'A: initiala')"; astept 00000 "$A_STARE" "A: configurarea initiala, NECOMISA"
  pornesteB "$(ca $U_ED2)" "$(config_sql $C1 "$PV1" "$S_B" 'B: probele grupate')"
  bariera
  pasA S1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: configurarea dupa commit-ul lui A → trece"
  astept 2 "$B_REZULTAT" "B: versiunea primita = 2 (serializat dupa A, nu 1 in paralel)"
  inchideA
  astept '2|1|2' "$(stare_cfg $C1)" "C1: 2 versiuni, EXACT una activa (v2); v1 inlocuita"
}

# ── c_config_identica ──
echo "c_config_identica (C1): A configureaza S_A NECOMIS; B trimite ACEEASI S_A → asteapta; A COMMIT → B 23505 (identica), fara versiune noua"
{
  deschideA
  pasA S2a "BEGIN;" "$(ca $U_ED)" "$(config_sql $C1 "$PV1" "$S_A" 'A: inapoi la intercalate')"; astept 00000 "$A_STARE" "A: v3 (S_A), NECOMISA"
  pornesteB "$(ca $U_ED2)" "$(config_sql $C1 "$PV1" "$S_A" 'B: acelasi lucru')"
  bariera
  pasA S2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 23505 "$B_STARE" "B: aceeasi configuratie dupa commit-ul lui A → 23505"
  contine 'identică cu versiunea activă 3' "$B_MSG" "B: mesajul exact (versiunea activa 3)"
  inchideA
  astept '3|1|3' "$(stare_cfg $C1)" "C1: 3 versiuni, EXACT una activa (v3)"
}

# ── c_cod_dublu ──
echo "c_cod_dublu (C1): A adauga unitatea 'T1' NECOMIS; B adauga 'T1' → asteapta cartea; A COMMIT → B 23505; o singura unitate activa"
{
  deschideA
  pasA S3a "BEGIN;" "$(ca $U_ED)" "SELECT (public.fn_ctc_unitate_adauga($C1, 'tronson', 'T1', 'Tronsonul 1', 'conducta', 'interval_km', 0, 2000, NULL, $TA1, NULL)).id;"; astept 00000 "$A_STARE" "A: unitatea T1, NECOMISA"
  pornesteB "$(ca $U_ED2)" "SELECT (public.fn_ctc_unitate_adauga($C1, 'tronson', 'T1', 'Tronsonul 1 (B)', 'conducta', 'interval_km', 0, 2000, NULL, $TA1, NULL)).id;"
  bariera
  pasA S3b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 23505 "$B_STARE" "B: acelasi cod dupa commit-ul lui A → 23505 (indexul unic pe unitatile active)"
  inchideA
  astept '1|Tronsonul 1' "$(q "SELECT count(*) || '|' || string_agg(denumire, ',') FROM public.ctc_carte_unitati WHERE carte_id = $C1 AND stare = 'activa'")" "C1: o singura unitate T1 activa (a lui A)"
}

# ── c_confirmare_dupa_editare / c_editare_dupa_confirmare ──
echo "c_confirmare_dupa_editare (C1): randuri confirmate; A editeaza 2.4 → respins NECOMIS; B confirma → asteapta; A COMMIT → B confirma lista DUPA editare → 'confirmat'"
{
  psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "BEGIN; $(ca $U_ED) SELECT (public.fn_ctc_pccvi_rand_salveaza($C1, '3.1', 'faza_determinanta', 'Proba de rezistenta', true, 'PV FD + PV proba', 'confirmat')).id; SELECT (public.fn_ctc_pccvi_rand_salveaza($C1, '2.4', 'control_ndt', 'Control nedistructiv', false, NULL, 'confirmat')).id; COMMIT;" > /dev/null; ok $? "randurile PCCVI 3.1 / 2.4 (confirmate)"
  deschideA
  pasA S4a "BEGIN;" "$(ca $U_ED)" "SELECT (public.fn_ctc_pccvi_rand_salveaza($C1, '2.4', 'control_ndt', 'Control nedistructiv', false, NULL, 'respins')).id;"; astept 00000 "$A_STARE" "A: 2.4 → respins, NECOMIS"
  pornesteB "$(ca $U_ED2)" "SELECT (public.fn_ctc_pccvi_confirma($C1, NULL)).nr_randuri;"
  bariera
  pasA S4b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: confirmarea dupa commit-ul lui A → trece"
  inchideA
  astept confirmat "$(view_pccvi $C1)" "view: 'confirmat' (amprenta scrisa de B cuprinde editarea lui A)"
  astept 'respins' "$(q "SELECT stare FROM public.ctc_pccvi_randuri WHERE carte_id = $C1 AND identificator = '2.4'")" "2.4 e respins (editarea lui A, comisa)"
}
echo "c_editare_dupa_confirmare (C1): A confirma NECOMIS; B editeaza 2.4 → asteapta; A COMMIT → B trece → view 'schimbat'"
{
  deschideA
  pasA S5a "BEGIN;" "$(ca $U_ED)" "SELECT (public.fn_ctc_pccvi_confirma($C1, 'reconfirmare')).nr_randuri;"; astept 00000 "$A_STARE" "A: confirmarea, NECOMISA"
  pornesteB "$(ca $U_ED2)" "SELECT (public.fn_ctc_pccvi_rand_salveaza($C1, '2.4', 'control_ndt', 'Control nedistructiv', false, NULL, 'confirmat')).id;"
  bariera
  pasA S5b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: editarea dupa commit-ul lui A → trece"
  inchideA
  astept schimbat "$(view_pccvi $C1)" "view: 'schimbat' (lista confirmata de A nu mai e cea de azi)"
}

# ── c_proiect_vs_schelet_nou ──
echo "c_proiect_vs_schelet_nou (C3, fara schelet): A scrie PRIMUL rand PCCVI NECOMIS; B muta cartea pe proiectul E (UPDATE direct) → asteapta; A COMMIT → B 23514 (vede randul comis)"
{
  astept '0|0|0|0' "$(q "SELECT (SELECT count(*) FROM public.ctc_carte_configuratii WHERE carte_id = $C3) || '|' || (SELECT count(*) FROM public.ctc_carte_unitati WHERE carte_id = $C3) || '|' || (SELECT count(*) FROM public.ctc_pccvi_randuri WHERE carte_id = $C3) || '|' || (SELECT count(*) FROM public.ctc_pccvi_confirmari WHERE carte_id = $C3)")" "C3 porneste FARA niciun rand de schelet (refuzul de mai jos vine doar din ce comite A)"
  deschideA
  pasA S6a "BEGIN;" "$(ca $U_ED)" "SELECT (public.fn_ctc_pccvi_rand_salveaza($C3, '1.1', 'trasare', 'PV de trasare', false, NULL, 'extras')).id;"; astept 00000 "$A_STARE" "A: primul rand PCCVI al lui C3, NECOMIS (cartea FOR UPDATE)"
  pornesteB "$(ca $U_ED2)" "UPDATE public.ctc_carti SET proiect_id = $PE WHERE id = $C3;"
  bariera
  pasA S6b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 23514 "$B_STARE" "B: mutarea cartii pe alt proiect dupa commit-ul lui A → 23514 (trigger-ul vede randul PCCVI comis de A)"
  contine 'proiectul cărții nu se mai schimbă' "$B_MSG" "B: mesajul exact"
  inchideA
  astept "$PD|1" "$(q "SELECT proiect_id || '|' || (SELECT count(*) FROM public.ctc_pccvi_randuri WHERE carte_id = $C3) FROM public.ctc_carti WHERE id = $C3")" "C3: ramane pe proiectul D, cu randul PCCVI al lui A"
  # secvential, martor: o carte FARA schelet se poate muta (acelasi cont, acelasi UPDATE) — refuzul de mai sus nu vine din altceva
  psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "BEGIN; $(ca $U_ED2) UPDATE public.ctc_carti SET proiect_id = $PE WHERE id = $C2; UPDATE public.ctc_carti SET proiect_id = $PB WHERE id = $C2; COMMIT;" > /dev/null
  ok $? "martor: C2 (fara schelet) se muta pe E si inapoi pe B cu acelasi UPDATE"
}

if [ "$esec" = 0 ]; then echo "TOTUL OK"; else echo "ESEC: $esec asteptari nu se tin"; fi
