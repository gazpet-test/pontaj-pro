#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270117a (CTC S1: importul sudurilor din dosar): sesiuni psql REALE, cu barieră explicită, pe un cluster
# PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta: aici a doua operație vine cât prima e încă necomisă și ține
# lock-urile (tronsonul FOR UPDATE, sudurile FOR UPDATE, lock-ul consultativ pe cheia cererii, tuplul necomis de sub indexul unic). Același tipar ca
# supabase/tests/20270115a_ofertare_clarificari_puncte_citire_concurenta.sh (coproc + \warn + observator pe pg_stat_activity, fără sleep orb).
#
# CE ATINGE (exact):
#   * BAZA: creează <nume_baza_noua> (refuză dacă există) și o ȘTERGE la final (DROP DATABASE … WITH (FORCE)), inclusiv la întrerupere (trap).
#   * ROLURI la nivel de CLUSTER: anon, authenticated (NOLOGIN NOINHERIT), service_role (NOLOGIN NOINHERIT BYPASSRLS), authenticator (NOINHERIT),
#     izo_teren_editor și izo_montaj_writer (NOLOGIN NOINHERIT NOBYPASSRLS; scheletul le dă lui postgres cu SET) — create DOAR dacă lipsesc și ȘTERSE la
#     final doar cele create aici → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da (NU pe clona de producție: acolo rolurile E4b există și au membri).
#   * FIȘIERE: un folder temporar (mktemp -d) cu SQL-ul extras și jurnalele; șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice.
# CE APLICĂ: scheletul 20270117a (fără cele două CREATE ROLE izo_*; rolurile Supabase sunt deja „IF NOT EXISTS” în schelet) + schimbarea migrării
#   (de la (după) „END $pre$;” la (fără) „DO $post$”), extrasă EXACT, FĂRĂ $pre$ / $post$ (gărzile runnerului). Aplicarea completă prin runner e pasul
#   SEPARAT al coordonatorului (docs/LIVRARE_L15_V2.md).
#
# CUM SE RULEAZĂ (coordonatorul; cere bash ≥ 4 (coproc), psql ≥ 13, python3, conectare ca superuser `postgres`):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres bash supabase/tests/20270117a_izometrie_suduri_dosar_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (ultima linie TOTUL OK) și curățenia a reușit; 1 = cel puțin o așteptare nu se ține; 2 = refuz / folosire greșită.
#
# SCENARII (așteptările scrise de mână din docs/ctc/S1_IMPORT_SUDURI_DOSAR.md §3; review Jakarinos #1228 r1 P1 / P2 + „probe lipsă”):
#   c_confirmare_veche   A și B previzualizează T1 pe aceeași stare (amprentele aA, aB). A aplică P1 NECOMIS (ține tronsonul FOR UPDATE).
#                        B aplică P2 cu aB → AȘTEAPTĂ tronsonul (bariera: blocat CHIAR de A). A COMMIT → B: 40001 „starea tronsonului s-a schimbat”
#                        (planul recalculat sub lock ≠ amprenta confirmată); nimic scris de B (7 suduri ale lui A, 1 import).
#   c_aceeasi_cheie      A aplică pe T2 cheia K NECOMIS. B trimite EXACT aceeași cerere (K, payload, motiv, amprentă) → așteaptă lock-ul consultativ
#                        pe cheie (bariera). A COMMIT → B: 00000 cu duplicat = true și același import_id (nu 23505 pe UNIQUE); un singur import pe T2.
#   c_aceeasi_cheie_alt_motiv  secvențial, după: aceeași cheie K cu alt motiv → 23505 (identitatea cererii cuprinde motivul).
#   c_import_vs_anulare_teren  o sudură de TEREN (fn_izo_sudura_ins ca izo_teren_editor) pe T1. A aplică un reimport pe T1 NECOMIS (sudurile
#                        tronsonului FOR UPDATE, inclusiv cea de teren). B (izo_teren_editor) anulează sudura de teren → așteaptă rândul (bariera).
#                        A COMMIT → B: 00000 (fluxul E4b trece după import; sudura de teren anulată, cele dosar neatinse de B).
#   c_teren_vs_import_identitate  A (izo_teren_editor) declară T1S777 NECOMIS: FK-ul izo_suduri.tronson_id ține KEY SHARE pe tronson. B importă un
#                        fișier cu T1S777 (amprenta luată înainte) → tronsonul FOR UPDATE al lui B AȘTEAPTĂ KEY SHARE-ul lui A (bariera), ÎNAINTEA
#                        planului. A COMMIT → B recalculează planul: vede sudura de teren → amprenta diferă → 40001, nimic scris; previzualizarea
#                        următoare arată 'exista_din_teren'. (Jakarinos r2 P2: aici aștepta greșit 23505 pe indexul unic.)
#   c_locuri_vs_import   A ține intrarea în lock-uri a RPC-urilor E4b / importului de stoc (fn_izo_blocheaza_locuri: proiect FOR SHARE, tronson FOR
#                        SHARE) NECOMISĂ. B importă pe același tronson → așteaptă tronsonul (FOR UPDATE vs FOR SHARE; bariera). A COMMIT → B trece
#                        (00000: starea nu s-a schimbat, amprenta egală).
#   c_import_vs_locuri   invers: A importă NECOMIS (tronsonul FOR UPDATE); B cheamă fn_izo_blocheaza_locuri pe tronson → așteaptă (bariera). A COMMIT →
#                        B trece (00000). Aceeași ordine (proiect → tronson → rânduri) în ambele fluxuri: serializare, fără ciclu.
#   Bariera verifică și că B e blocat CHIAR de A (pg_blocking_pids), cu pg_stat_clear_snapshot() la fiecare iterație.
#   LIMITĂ: RPC-urile publice E4b complete (declarare / aprobare) nu sunt în schelet; aici intră helperele verbatim (fn_izo_sudura_ins / _stare) și
#   intrarea lor în lock-uri (fn_izo_blocheaza_locuri, verbatim 20261102a). Fluxul complet pe clona cu datele reale îl probează coordonatorul.
set -u
set -o pipefail

if [ "${CP_CLUSTER_DISPENSABIL:-}" != "da" ]; then
  echo "refuz: scriptul creeaza / sterge o baza si poate crea roluri la nivel de CLUSTER; ruleaza-l DOAR pe un cluster complet dispensabil, cu CP_CLUSTER_DISPENSABIL=da" >&2
  exit 2
fi
if [ $# -ne 1 ] || ! [[ "$1" =~ ^[a-z][a-z0-9_]{2,40}$ ]]; then echo "folosire: CP_CLUSTER_DISPENSABIL=da $0 <nume_baza_noua (a-z0-9_)>" >&2; exit 2; fi
BAZA="$1"
RADACINA="$(cd "$(dirname "$0")/../.." && pwd)"
MIG="$RADACINA/supabase/migrations/20270117a_izometrie_suduri_dosar.sql"
SCHELET="$RADACINA/supabase/tests/20270117a_izometrie_suduri_dosar_schelet.sql"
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
ROL_ALTFEL="$("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' ' ORDER BY rolname), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role', 'authenticator', 'izo_teren_editor', 'izo_montaj_writer') AND (rolsuper OR rolinherit OR rolcanlogin OR rolbypassrls IS DISTINCT FROM (rolname = 'service_role'))")" || exit 2
if [ -n "$ROL_ALTFEL" ]; then echo "refuz: rolurile existente $ROL_ALTFEL au alte atribute decat scheletul (superuser / INHERIT / LOGIN / BYPASSRLS); nu le ating" >&2; exit 2; fi

D="$(mktemp -d -t cp_dosar_XXXXXX)"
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
U_OWNER=00000000-0000-4000-8000-0000000000d1; U_MPA=00000000-0000-4000-8000-0000000000d2; U_MPB=00000000-0000-4000-8000-0000000000d3; U_EXE=00000000-0000-4000-8000-0000000000d4
PA=101; TA1=1201; TA2=1202
# JWT ca PostgREST: AMBELE surse (request.jwt.claim.sub și request.jwt.claims cu rolul)
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }
caTeren() { printf "SET LOCAL ROLE izo_teren_editor;"; }

# ── 0. rolurile (doar cele care lipsesc), baza, scheletul, schimbarea migrării ──
echo "0. baza de unica folosinta: scheletul 20270117a + schimbarea migrarii (fara \$pre\$ / \$post\$)"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' '), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role', 'authenticator', 'izo_teren_editor', 'izo_montaj_writer')") "
for r in anon authenticated service_role authenticator izo_teren_editor izo_montaj_writer; do
  case "$EXISTENTE" in *" $r "*) continue;; esac
  case "$r" in service_role) atr='NOLOGIN NOINHERIT BYPASSRLS';; authenticator) atr='NOINHERIT';; izo_*) atr='NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';; *) atr='NOLOGIN NOINHERIT';; esac
  if "${PSM[@]}" -c "CREATE ROLE \"$r\" $atr" > /dev/null; then ROLURI_CREATE+=("$r"); else echo "refuz: CREATE ROLE $r a esuat" >&2; exit 2; fi
done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
if "${PSM[@]}" -c "CREATE DATABASE \"$BAZA\"" > /dev/null; then BAZA_CREATA=1; ok 0 "CREATE DATABASE $BAZA"; else echo "refuz: CREATE DATABASE $BAZA a esuat" >&2; exit 2; fi
python3 - "$SCHELET" "$MIG" "$D" <<'PY'
import re, sys
schelet_p, mig_p, d = sys.argv[1:4]
citeste = lambda p: open(p, encoding='utf-8').read().replace('\r', '')
SCH, MIG = citeste(schelet_p), citeste(mig_p)
roluri = re.compile(r'^CREATE ROLE (izo_teren_editor|izo_montaj_writer) NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;\n', re.M)
sch2, n = roluri.subn('', SCH)
if n != 2 or re.search(r'^CREATE ROLE', sch2, re.M): sys.exit('scheletul: astept exact 2 randuri CREATE ROLE izo_* (restul in DO IF NOT EXISTS), gasit %d' % n)
open(d + '/schelet.sql', 'w', encoding='utf-8').write(sch2)
inc, sf = '\nEND $pre$;\n', '\nDO $post$\n'
if MIG.count(inc) != 1 or MIG.count(sf) != 1: sys.exit('migrarea: marcajele END $pre$; / DO $post$ nu apar exact o data')
ddl = MIG[MIG.index(inc) + len(inc):MIG.index(sf) + 1]
# (pg_advisory_xact_lock_shared(hashtext('gazpet.livrare_migrare')) din RPC e legitim — intrarea E4b; gărzile runnerului citesc marcajul cu current_setting)
for interzis in ('DO $pre$', 'END $pre$', 'DO $post$', 'END $post$', "current_setting('gazpet.livrare_migrare'", "current_setting('gazpet.plafon_tranzactie'", 'ag_ina_'):
    if interzis in ddl: sys.exit('sectiunea extrasa contine o garda a runnerului: ' + interzis)
for obligatoriu in ('CREATE FUNCTION public.fn_izo_dosar_aplica(', 'CREATE FUNCTION public.fn_izo_dosar_plan(', 'CREATE TRIGGER a1_izo_suduri_dosar', 'ALTER FUNCTION public.fn_izo_dosar_aplica(bigint, bigint, text, jsonb, text, text) OWNER TO izo_montaj_writer;'):
    if obligatoriu not in ddl: sys.exit('sectiunea extrasa nu contine: ' + obligatoriu)
open(d + '/ddl.sql', 'w', encoding='utf-8').write(ddl)
print('     extras: scheletul (-2 CREATE ROLE izo_*), schimbarea migrarii: %d caractere' % len(ddl))
PY
ok $? "SQL-ul extras (scheletul, schimbarea migrarii)"
[ "$esec" = 0 ] || exit 1
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/schelet.sql" > /dev/null; ok $? "scheletul"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl.sql" > /dev/null; ok $? "schimbarea migrarii 20270117a (o tranzactie)"
# boolean || text = textul castului boolean→text („true”, nu „t”)
astept '5|true|izo_montaj_writer|1|12' "$(q "SELECT (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\_izo\_dosar\_%') || '|' || (SELECT prosecdef FROM pg_proc WHERE oid = to_regprocedure('public.fn_izo_dosar_aplica(bigint, bigint, text, jsonb, text, text)')) || '|' || (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid = to_regprocedure('public.fn_izo_dosar_aplica(bigint, bigint, text, jsonb, text, text)')) || '|' || (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.izo_suduri'::regclass AND tgname = 'a1_izo_suduri_dosar') || '|' || (SELECT count(*) FROM pg_policy WHERE polname LIKE 'izo\_dosar\_%' OR polname = 'izo_montaj_suduri_ins')")" "obiectele: 5 functii fn_izo_dosar_ | aplicarea DEFINER | proprietarul scriitor | trigger-ul a1 | 12 politici"
[ "$esec" = 0 ] || exit 1

# ── fixturile (ca postgres): aceleași date sintetice ca proba PGlite (scripts/pglite/test_izometrie_suduri_dosar_local.mjs, SEED) ──
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<'SQL' > /dev/null
INSERT INTO public.employees (id, name) VALUES (9001, 'MP UNU'), (9002, 'MP DOI');
INSERT INTO public.profiles (id, name, is_owner, employee_id) VALUES ('00000000-0000-4000-8000-0000000000d1', 'OWNER', true, NULL), ('00000000-0000-4000-8000-0000000000d2', 'MPA', false, 9001),
  ('00000000-0000-4000-8000-0000000000d3', 'MPB', false, 9002), ('00000000-0000-4000-8000-0000000000d4', 'EXE', false, NULL);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('00000000-0000-4000-8000-0000000000d4', 'executie', 'editor');
INSERT INTO public.executie_proiecte (id, cod_intern, nume, mp_employee_id) VALUES (101, 'TEST-A', 'Proiect A', 9001), (102, 'TEST-B', 'Proiect B', 9002);
INSERT INTO public.executie_tronsoane (id, proiect_id, cod, km_start_m, km_end_m) VALUES (1201, 101, 'T1', 0, 2000), (1202, 101, 'T2', 2000, 5000), (2201, 102, 'TR1', 0, 1000);
INSERT INTO public.executie_pachete_lansare (id, proiect_id, tronson_id, cod_document_full, km_start_m) VALUES (5001, 101, 1201, 'PL-A1', 48), (5002, 101, 1202, 'PL-A2', 2010);
-- poz_km_m NU se scrie de mână: îl derivă cascada producției din schelet (km_start_m + lungimile cumulate → 48 / 61 / 73 / 85 / 98; 2010)
INSERT INTO public.executie_tevi (pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, sudura_cod) VALUES
  (5001, 1, 'teava', '254CA00001', 'SA00001', 12.37, 'T1S108'), (5001, 2, 'teava', '254CA00002', 'SA00001', 13.00, 'T1S107'),
  (5001, 3, 'teava', '254CA00003', 'SA00002', 12.30, 'T1S999'), (5001, 4, 'teava', '254CA00009', 'SA00002', 11.70, 'T1S105'),
  (5001, 5, 'teava', '254CA00007', 'SA00002', 13.00, 'T1S102'), (5002, 1, 'teava', '254CA00007', 'SA00002', 12.30, 'T2S1');
INSERT INTO public.magazie_bucati (proiect_id, serie, sarja, provenienta, stare, tip_cod) VALUES (101, '254CA00004', 'SA00003', 'beneficiar', 'pe_tronson', 'teava');
INSERT INTO public.izo_atribuiri (proiect_id, profile_id, rol, acordat_de, motiv) VALUES (101, '00000000-0000-4000-8000-0000000000d4', 'inginer_izometrie', 'proba', 'proba concurenta');
INSERT INTO public.izo_preverificari (id, uid, proiect_id, tronson_id, autor_profile_id, dispozitiv_id) OVERRIDING SYSTEM VALUE VALUES (7001, gen_random_uuid(), 101, 1201, '00000000-0000-4000-8000-0000000000d2', gen_random_uuid());
INSERT INTO public.izo_declaratii (id, uid, preverificare_id, proiect_id, tronson_id, tip, stare, declarat_de, declarat_de_angajat, dispozitiv_id, ultimul_op_id, identificare, data_montaj) OVERRIDING SYSTEM VALUE
  VALUES (8001, gen_random_uuid(), 7001, 101, 1201, 'montaj', 'ciorna', '00000000-0000-4000-8000-0000000000d2', 9001, gen_random_uuid(), gen_random_uuid(), 'nerezolvata', '2026-11-01');
SQL
ok $? "fixturile"
[ "$esec" = 0 ] || exit 1

# payload-urile (date sintetice, doar coduri); sha256 al „fișierului” = orice hex 64 distinct pe sursă
rnd() { printf '{"rand": %s, "indicativ": "%s", "serie": %s, "sarja": "SA00001", "lungime_m": 12.37, "poanson": "%s", "km_m": null, "data_sudura": null}' "$1" "$2" "$3" "$4"; }
pl() { printf '{"format": "centralizator_dwg", "fisier": "%s.xlsx", "foaie": "CENTRALIZATOR", "fisier_sha256": "%s", "tronson_text": "%s", "randuri": [%s]}' "$1" "$2" "$3" "$4"; }
P1="$(pl f1 "$(printf 'a%.0s' $(seq 64))" T1 "$(rnd 14 T1S108 '"254CA00001"' 'PAA;WGP'), $(rnd 15 T1S107 '"254CA00002"' 'PAA;WGP'), $(rnd 16 T1S106R '"254CA00003"' 'TK;TZ'), $(rnd 17 T1S105 '"254CA00004"' 'GJ/GV'), $(rnd 18 T1S104 '"254CA00005"' 'PAA;WGP'), $(rnd 19 T1S103 null 'PAA;WGP'), $(rnd 20 T1S102 '"254CA00007"' 'PAA;WGP')")"
P2="$(pl f2 "$(printf 'b%.0s' $(seq 64))" T1 "$(rnd 14 T1S108 '"254CA00001"' 'PAA;WGP'), $(rnd 15 T1S107 '"254CA00002"' 'ALT;ECHIPA'), $(rnd 16 T1S106R '"254CA00003"' 'TK;TZ'), $(rnd 17 T1S105 '"254CA00004"' 'GJ/GV'), $(rnd 22 T1S101 '"254CA00009"' 'PAA;WGP')")"
P3="$(pl f3 "$(printf 'c%.0s' $(seq 64))" T1 "$(rnd 14 T1S108 '"254CA00001"' 'PAA;WGP'), $(rnd 15 T1S107 '"254CA00002"' 'ALT;ECHIPA'), $(rnd 16 T1S106R '"254CA00003"' 'TK;TZ'), $(rnd 17 T1S105 '"254CA00004"' 'GJ/GV'), $(rnd 22 T1S101 '"254CA00009"' 'PAA;WGP'), $(rnd 23 T1S777 null 'PAA;WGP')")"
PT2="$(pl g1 "$(printf 'd%.0s' $(seq 64))" T2 "$(rnd 1 T2S1 '"254CA00007"' 'PAA;WGP'), $(rnd 2 T2S2 null 'PAA;WGP'), $(rnd 3 T2S3 null 'PAA;WGP')")"
# amprenta planului, ca MPA (ultima linie: psql -tAc cu mai multe instructiuni afiseaza rezultatul fiecareia)
amprenta() { psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "BEGIN; $(ca $U_MPA) SELECT (public.fn_izo_dosar_plan($1, $2, \$j\$$3\$j\$::jsonb))->>'amprenta'; ROLLBACK;" | tail -n 1; }
aplica_sql() { printf "SELECT (public.fn_izo_dosar_aplica(%s, %s, '%s', \$j\$%s\$j\$::jsonb, '%s', '%s'))::text;" "$1" "$2" "$3" "$4" "$5" "$6"; }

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
# observatorul: B așteaptă pe un lock ȘI e blocat chiar de A (pg_blocking_pids; valabil și pentru lock-urile consultative și pentru tuplul de sub indexul unic)
bariera() {
  local r
  r="$(psql -X -q -w -d "$BAZA" -tAc "DO \$o\$ DECLARE i int := 0; BEGIN LOOP PERFORM pg_stat_clear_snapshot(); EXIT WHEN EXISTS (SELECT 1 FROM pg_stat_activity b WHERE b.datname = current_database() AND b.application_name = 'cp_B' AND b.wait_event_type = 'Lock' AND EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.application_name = 'cp_A' AND a.pid = ANY (pg_blocking_pids(b.pid)))); i := i + 1; IF i > 1500 THEN RAISE EXCEPTION 'cp_B nu asteapta pe un lock tinut de cp_A (30 s)'; END IF; PERFORM pg_sleep(0.02); END LOOP; END \$o\$; SELECT 'BARIERA_OK';" 2>&1)"
  astept BARIERA_OK "$r" "observatorul: B asteapta pe un lock tinut de A (wait_event_type = Lock, pg_blocking_pids)"
}
stare_t() { q "SELECT (SELECT count(*) FROM public.izo_suduri WHERE tronson_id = $1 AND public.fn_izo_sudura_sursa(sursa) = 'dosar' AND stare <> 'anulata') || '|' || (SELECT count(*) FROM public.izo_dosar_importuri WHERE tronson_id = $1) || '|' || (SELECT count(*) FROM public.izo_dosar_istoric h JOIN public.izo_dosar_importuri i ON i.id = h.import_id WHERE i.tronson_id = $1)"; }

# ── c_confirmare_veche ──
echo "c_confirmare_veche (T1): A si B previzualizeaza aceeasi stare; A aplica P1 NECOMIS; B aplica P2 cu amprenta lui → asteapta tronsonul; A COMMIT → B 40001"
{
  AA="$(amprenta $PA $TA1 "$P1")"; AB="$(amprenta $PA $TA1 "$P2")"
  astept 64 "${#AA}" "A: amprenta planului P1 (hex 64)"; astept 64 "${#AB}" "B: amprenta planului P2 (hex 64)"
  deschideA
  pasA S1a "BEGIN;" "$(ca $U_MPA)" "$(aplica_sql $PA $TA1 c1-a "$P1" 'import A' "$AA")"; astept 00000 "$A_STARE" "A: aplicarea P1, NECOMISA (tronsonul FOR UPDATE)"
  pornesteB "$(ca $U_MPA)" "$(aplica_sql $PA $TA1 c1-b "$P2" 'import B' "$AB")"
  bariera
  pasA S1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 40001 "$B_STARE" "B: aplicarea dupa commit-ul lui A → 40001 (starea s-a schimbat de la previzualizare)"
  contine 'starea tronsonului s-a schimbat de la previzualizare' "$B_MSG" "B: mesajul exact"
  inchideA
  astept '7|1|7' "$(stare_t $TA1)" "T1: 7 suduri dosar ale lui A, 1 import, 7 randuri de istoric (nimic de la B)"
}

# ── c_aceeasi_cheie ──
echo "c_aceeasi_cheie (T2): A aplica cheia K NECOMIS; B trimite EXACT aceeasi cerere → asteapta lock-ul consultativ pe cheie; A COMMIT → B duplicat = true"
{
  A2="$(amprenta $PA $TA2 "$PT2")"
  deschideA
  pasA S2a "BEGIN;" "$(ca $U_MPA)" "$(aplica_sql $PA $TA2 cheie-k "$PT2" 'import T2' "$A2")"; astept 00000 "$A_STARE" "A: aplicarea pe T2 cu cheia K, NECOMISA"
  pornesteB "$(ca $U_MPA)" "$(aplica_sql $PA $TA2 cheie-k "$PT2" 'import T2' "$A2")"
  bariera
  pasA S2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: aceeasi cerere dupa commit-ul lui A → trece"
  contine '"duplicat": true' "$B_REZULTAT" "B: rezultatul e cel al lui A (duplicat = true)"
  inchideA
  astept '3|1|3' "$(stare_t $TA2)" "T2: 3 suduri dosar, UN import, 3 randuri de istoric"
  # secvențial: aceeași cheie, alt motiv = 23505 (identitatea cererii cuprinde motivul)
  R="$(psql -X -q -w -v ON_ERROR_STOP=0 -d "$BAZA" -f - 2>&1 <<SQL | sed -n 's/^R_//p'
BEGIN;
$(ca $U_MPA)
$(aplica_sql $PA $TA2 cheie-k "$PT2" 'alt motiv' "$A2")
\echo R_REZ :SQLSTATE
\echo R_MSG :LAST_ERROR_MESSAGE
ROLLBACK;
SQL
)"
  astept 23505 "$(printf '%s\n' "$R" | sed -n 's/^REZ //p')" "c_aceeasi_cheie_alt_motiv: aceeasi cheie K cu alt motiv → 23505"
  contine 'exista deja cu alt continut' "$(printf '%s\n' "$R" | sed -n 's/^MSG //p')" "mesajul exact"
}

# ── c_import_vs_anulare_teren ──
echo "c_import_vs_anulare_teren (T1): sudura de teren 500; A aplica reimportul P2 NECOMIS (sudurile FOR UPDATE); B (teren) anuleaza 500 → asteapta randul; A COMMIT → B trece"
{
  S500="$(psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "BEGIN; $(caTeren) SELECT public.fn_izo_sudura_ins(8001, 500, '', 'linie', 'Gazpet', 'XX', DATE '2026-11-02'); COMMIT;" | tail -n 1)"
  [[ "$S500" =~ ^[0-9]+$ ]]; ok $? "sudura de teren T1S500 scrisa prin fluxul E4b (id $S500)"
  A3="$(amprenta $PA $TA1 "$P2")"
  deschideA
  pasA S3a "BEGIN;" "$(ca $U_MPA)" "$(aplica_sql $PA $TA1 c3-a "$P2" 'reimport rev.2' "$A3")"; astept 00000 "$A_STARE" "A: reimportul P2, NECOMIS"
  pornesteB "$(caTeren)" "SELECT public.fn_izo_sudura_stare($S500, 'anulata', NULL);"
  bariera
  pasA S3b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: anularea de teren dupa commit-ul lui A → trece (fluxul E4b neatins)"
  inchideA
  astept 'anulata' "$(q "SELECT stare FROM public.izo_suduri WHERE id = $S500")" "sudura de teren 500: anulata"
  astept '5|2|12' "$(stare_t $TA1)" "T1: 5 suduri dosar active (108 / 107 / 106 / 105 + 101), 2 importuri, 7 + 5 randuri de istoric (1 adaugata, 1 modificata, 3 disparute; neschimbatele fara istoric)"
}

# ── c_teren_vs_import_identitate ──
echo "c_teren_vs_import_identitate (T1): A (teren) declara T1S777 NECOMIS (KEY SHARE pe tronson prin FK); B importa P3 cu T1S777 (amprenta dinainte) → asteapta tronsonul; A COMMIT → B 40001, nimic scris"
{
  A4="$(amprenta $PA $TA1 "$P3")"
  deschideA
  pasA S4a "BEGIN;" "$(caTeren)" "SELECT public.fn_izo_sudura_ins(8001, 777, '', 'linie', 'Gazpet', 'XX', DATE '2026-11-03');"; astept 00000 "$A_STARE" "A: declararea de teren T1S777, NECOMISA"
  pornesteB "$(ca $U_MPA)" "$(aplica_sql $PA $TA1 c4-b "$P3" 'import cu 777' "$A4")"
  bariera
  pasA S4b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 40001 "$B_STARE" "B: importul dupa commit-ul lui A → 40001 (planul recalculat sub lock vede sudura de teren; amprenta confirmata e veche)"
  contine 'starea tronsonului s-a schimbat de la previzualizare' "$B_MSG" "B: mesajul exact"
  inchideA
  astept '5|2|12' "$(stare_t $TA1)" "T1: nimic scris de B (5 suduri dosar active, 2 importuri, 12 randuri de istoric)"
  astept 'teren|declarata' "$(q "SELECT public.fn_izo_sudura_sursa(sursa) || '|' || stare FROM public.izo_suduri WHERE tronson_id = $TA1 AND nr = 777")" "T1S777 e sudura de teren a lui A"
  R="$(psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "BEGIN; $(ca $U_MPA) SELECT string_agg(b->>'cod' || '@' || (b->>'rand'), ',') FROM jsonb_array_elements((public.fn_izo_dosar_plan($PA, $TA1, \$j\$$P3\$j\$::jsonb))->'blocante') b; ROLLBACK;" | tail -n 1)"
  astept 'exista_din_teren@23' "$R" "previzualizarea urmatoare: T1S777 = 'exista_din_teren' (randul 23)"
}

# ── c_locuri_vs_import ──
echo "c_locuri_vs_import (T1): A tine fn_izo_blocheaza_locuri (proiect + tronson FOR SHARE, intrarea E4b / stoc) NECOMISA; B importa P4 → asteapta tronsonul; A COMMIT → B trece"
{
  P4="$(pl f4 "$(printf 'e%.0s' $(seq 64))" T1 "$(rnd 14 T1S108 '"254CA00001"' 'PAA;WGP'), $(rnd 15 T1S107 '"254CA00002"' 'ALT;ECHIPA'), $(rnd 16 T1S106R '"254CA00003"' 'TK;TZ'), $(rnd 17 T1S105 '"254CA00004"' 'GJ/GV'), $(rnd 22 T1S101 '"254CA00009"' 'PAA;WGP'), $(rnd 24 T1S102 '"254CA00007"' 'PAA;WGP')")"
  A5="$(amprenta $PA $TA1 "$P4")"
  deschideA
  pasA S5a "BEGIN;" "SELECT public.fn_izo_blocheaza_locuri($PA, '{}'::integer[], ARRAY[$TA1]::bigint[]);"; astept 00000 "$A_STARE" "A: fn_izo_blocheaza_locuri pe proiect + T1 (FOR SHARE), NECOMISA"
  pornesteB "$(ca $U_MPA)" "$(aplica_sql $PA $TA1 c5-b "$P4" 'import dupa locuri' "$A5")"
  bariera
  pasA S5b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: importul dupa commit-ul lui A → trece (starea nu s-a schimbat)"
  contine '"adaugate": 1' "$B_REZULTAT" "B: T1S102 reapare ca adaugata"
  inchideA
  astept '6|3|13' "$(stare_t $TA1)" "T1: 6 suduri dosar active, 3 importuri, 13 randuri de istoric"
}

# ── c_import_vs_locuri ──
echo "c_import_vs_locuri (T1): A importa P5 NECOMIS (tronsonul FOR UPDATE); B cheama fn_izo_blocheaza_locuri pe T1 → asteapta; A COMMIT → B trece"
{
  P5="$(pl f5 "$(printf 'f%.0s' $(seq 64))" T1 "$(rnd 14 T1S108 '"254CA00001"' 'PAA;WGP'), $(rnd 15 T1S107 '"254CA00002"' 'ALT;ECHIPA'), $(rnd 16 T1S106R '"254CA00003"' 'TK;TZ'), $(rnd 17 T1S105 '"254CA00004"' 'GJ/GV'), $(rnd 22 T1S101 '"254CA00009"' 'PAA;WGP'), $(rnd 24 T1S102 '"254CA00007"' 'PAA;WGP'), $(rnd 25 T1S103 null 'PAA;WGP')")"
  A6="$(amprenta $PA $TA1 "$P5")"
  deschideA
  pasA S6a "BEGIN;" "$(ca $U_MPA)" "$(aplica_sql $PA $TA1 c6-a "$P5" 'import inaintea locurilor' "$A6")"; astept 00000 "$A_STARE" "A: importul P5, NECOMIS"
  pornesteB "" "SELECT public.fn_izo_blocheaza_locuri($PA, '{}'::integer[], ARRAY[$TA1]::bigint[]);"
  bariera
  pasA S6b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: fn_izo_blocheaza_locuri dupa commit-ul lui A → trece"
  inchideA
  astept '7|4|14' "$(stare_t $TA1)" "T1: 7 suduri dosar active, 4 importuri, 14 randuri de istoric"
}
astept "0" "$(q "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND application_name IN ('cp_A', 'cp_B') AND state <> 'idle'")" "nicio sesiune ramasa"

[ "$esec" = 0 ] && echo "TOTUL OK" || echo "ESEC: $esec"
