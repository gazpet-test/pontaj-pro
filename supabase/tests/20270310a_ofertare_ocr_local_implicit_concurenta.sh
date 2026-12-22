#!/usr/bin/env bash
# Proba de CONCURENTA a migrarii 20270310a (Ofertare: OCR local implicit), cu doua sesiuni psql REALE pe un cluster PostgreSQL >= 17 COMPLET DISPENSABIL.
# PGlite (o singura conexiune) nu poate proba asta (Jakarinos #1486 r2: „doua sesiuni cu modificare intre citire si scriere”).
#
# CE ATINGE: creeaza baza <nume_baza_noua> (refuza daca exista) si o STERGE la final (si la intrerupere); rolurile anon / authenticated / service_role
#   se creeaza DOAR daca lipsesc (raman pe cluster: clusterul e dispensabil). Date doar sintetice. Fara retea in afara de psql la cluster.
# CE APLICA: fixtura generata de proba PGlite (node scripts/pglite/test_ofertare_ocr_local_implicit_local.mjs --fixtura-pg <fisier>): scheletul cu functiile
#   existente copiate VERBATIM din migrarile lor, drepturile implicite Supabase, datele sintetice si migrarea livrata ca runnerul.
# CUM SE RULEAZA (coordonatorul, pe clusterul de proba; bash >= 4, psql >= 13, node):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=... PGPORT=... PGUSER=postgres bash supabase/tests/20270310a_ofertare_ocr_local_implicit_concurenta.sh <nume_baza_noua>
#   PGUSER trebuie sa fie `postgres` (garda migrarii cere current_user = postgres). Iesire: 0 = TOTUL OK, 1 = o asteptare nu se tine, 2 = refuz.
#   NETESTAT pe un cluster real in sesiunea de cod (fara PostgreSQL local); fixtura e verificata pe PGlite.
#
# SCENARII (asteptarile din antetul migrarii, ordinea lock-urilor licitatie -> document):
#   s_text_vs_update  A: un UPDATE direct NECOMIS pe document (alta cale de fisier), tinut 4 s. B: fn_ofertare_ocrl_text_scrie pe cererea preluata ->
#                     ASTEAPTA pe A (pg_blocking_pids); A COMMIT -> B = {refuz: depasit}, text_extras ramane NULL, cererea „depasita”.
#   s_rezerva_dubla   A: rezervarea NECOMISA cu cheia K (plafonul FOR UPDATE), tinuta 4 s. B: aceeasi cheie K -> ASTEAPTA pe A; A COMMIT -> B = existenta,
#                     O SINGURA rezervare, plafonul rezervat o singura data.
#   s_revenire_nowait A: un scriitor NECOMIS pe plafon. B: revenirea livrata ca runnerul -> 55P03 IMEDIAT (LOCK NOWAIT), tabelele si functiile raman.
#   s_rezerva_plafon  plafon 0,03. A: rezervare 0,02 NECOMISA. B: alta cheie, 0,02 -> ASTEAPTA; A COMMIT -> B = {refuz: plafon}; rezervat = 0,02.
set -euo pipefail
[ "${CP_CLUSTER_DISPENSABIL:-}" = da ] || { echo "REFUZ: doar pe un cluster dispensabil (CP_CLUSTER_DISPENSABIL=da)" >&2; exit 2; }
[ "${PGUSER:-}" = postgres ] || { echo "REFUZ: PGUSER trebuie sa fie postgres" >&2; exit 2; }
BAZA="${1:-}"
[[ "$BAZA" =~ ^[a-z][a-z0-9_]{2,40}$ ]] || { echo "REFUZ: nume de baza invalid" >&2; exit 2; }
RAD="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TMP="$(mktemp -d)"
psql -X -q -w -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$BAZA'" | grep -q 1 && { echo "REFUZ: baza $BAZA exista" >&2; exit 2; }
curatenie() { psql -X -q -w -d postgres -c "DROP DATABASE IF EXISTS $BAZA WITH (FORCE)" > /dev/null 2>&1 || true; rm -rf "$TMP"; }
trap curatenie EXIT
psql -X -q -w -d postgres -c "CREATE DATABASE $BAZA OWNER postgres" > /dev/null
node "$RAD/scripts/pglite/test_ofertare_ocr_local_implicit_local.mjs" --fixtura-pg "$TMP/fixtura.sql" > /dev/null
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -f "$TMP/fixtura.sql" > /dev/null

esec=0
astept() { if [ "$2" = "$1" ]; then echo "  OK  $3 -> $2"; else echo "  NU  $3 -> $2 (astepta $1)"; esec=$((esec + 1)); fi; }
q() { psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "$1"; }
SRV="SET LOCAL ROLE service_role;"
ECRAN() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true);" "$1"; }
OWNER=00000000-0000-4000-8000-0000000000a1
# o cerere preluata pe documentul $1: garda -> cere -> preia; scrie „id token” in stdout
cerere_vie() {
  local tok cid
  tok="$(q "BEGIN; $SRV SELECT public.ofertare_ingest_garda_incearca($1, NULL, NULL, 'nas:ingest')->>'token'; COMMIT;" | tail -n 1)"
  cid="$(q "BEGIN; $SRV SELECT public.fn_ofertare_ocrl_cere($1, '$tok', repeat('a', 64), 1000, 3)->>'cerere_id'; COMMIT;" | tail -n 1)"
  q "BEGIN; $SRV SELECT (r->'cerere'->>'id') || ' ' || (r->'cerere'->>'token') FROM public.fn_ofertare_ocrl_preia('srv-ai') r; COMMIT;" | tail -n 1
}
# Sesiunile A si B pornesc in fundal DIN SHELL-UL PRINCIPAL (Jakarinos r3 P2: nu in $(...), altfel `wait` nu le poate astepta): PA / PB = PID-urile
# lor (copii directi), codurile de iesire din `wait`. A tine lock-ul 4 s; B are lock_timeout 20 s si rezultatul in $TMP/<nume>.out.
b_porneste() { PGAPPNAME="$1" psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "SET lock_timeout = '20s'; $2" > "$TMP/$1.out" 2> "$TMP/$1.err" & PB=$!; }
a_tine() { PGAPPNAME="$1" psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "BEGIN; $2 SELECT pg_sleep(4); COMMIT;" > /dev/null 2> "$TMP/$1.err" & PA=$!; }
# asteapta ambele sesiuni si verifica codurile lor (0 = fara eroare)
asteapta_ab() { local ca=0 cb=0; wait "$PA" || ca=$?; wait "$PB" || cb=$?; astept 0 "$ca" "$1: sesiunea A termina fara eroare"; astept 0 "$cb" "$1: sesiunea B termina fara eroare"; }
blocat_de() {
  local i=0
  while [ "$i" -lt 200 ]; do
    [ "$(q "SELECT count(*) FROM pg_stat_activity b, pg_stat_activity a WHERE b.application_name = '$1' AND a.application_name = '$2'
            AND pg_blocking_pids(b.pid) @> ARRAY[a.pid]")" = 1 ] && { echo da; return; }
    i=$((i + 1)); sleep 0.05
  done
  echo nu
}
a_activ() { local i=0; while [ "$i" -lt 200 ]; do [ "$(q "SELECT count(*) FROM pg_stat_activity WHERE application_name = '$1' AND query LIKE '%pg_sleep%'")" = 1 ] && return 0; i=$((i + 1)); sleep 0.05; done; return 1; }

q "BEGIN; $(ECRAN $OWNER) SELECT public.fn_ofertare_ocrl_porneste(9101, 25); COMMIT;" > /dev/null

SCEN=s_text_vs_update; echo "$SCEN"
read -r CID TOK <<< "$(cerere_vie 802)"
a_tine ocrl_a1 "UPDATE public.ofertare_documente_atribuire SET fisier_path = '9101/atribuire/caiet_v2.pdf' WHERE id = 802;"
a_activ ocrl_a1 || astept da nu "sesiunea A (ocrl_a1) tine lock-ul"
b_porneste ocrl_b1 "BEGIN; $SRV SELECT public.fn_ofertare_ocrl_text_scrie($CID, '$TOK', E'\\u27E6PAGINA 1\\u27E7\\nText', '{}', 'ocr-local-lighton-mineru', NULL)::text; COMMIT;"
astept da "$(blocat_de ocrl_b1 ocrl_a1)" "text_scrie asteapta UPDATE-ul direct necomis (lock pe document inaintea comparatiei)"
asteapta_ab "$SCEN"
astept '{"refuz": "depasit"}' "$(tail -n 1 "$TMP/ocrl_b1.out")" "dupa COMMIT-ul lui A: refuz depasit (comparatia vede documentul nou)"
astept t "$(q "SELECT text_extras IS NULL FROM public.ofertare_documente_atribuire WHERE id = 802")" "documentul NU a fost suprascris"
astept depasita "$(q "SELECT stare FROM public.ofertare_ocrl_cereri WHERE id = $CID")" "cererea depasita"

SCEN=s_rezerva_dubla; echo "$SCEN"
read -r CID TOK <<< "$(cerere_vie 805)"
K=00000000-0000-4000-9000-000000000071
a_tine ocrl_a2 "$SRV SELECT public.fn_ofertare_ocrl_rezerva($CID, '$TOK', '$K', 0.02, 'arbitraj');"
a_activ ocrl_a2 || astept da nu "sesiunea A (ocrl_a2) tine lock-ul"
b_porneste ocrl_b2 "BEGIN; $SRV SELECT public.fn_ofertare_ocrl_rezerva($CID, '$TOK', '$K', 0.02, 'arbitraj')->>'existenta'; COMMIT;"
astept da "$(blocat_de ocrl_b2 ocrl_a2)" "a doua rezervare cu aceeasi cheie asteapta prima (plafonul FOR UPDATE)"
asteapta_ab "$SCEN"
astept true "$(tail -n 1 "$TMP/ocrl_b2.out")" "dupa COMMIT: aceeasi rezervare (existenta)"
astept 1 "$(q "SELECT count(*) FROM public.ofertare_ocrl_rezervari WHERE cheie = '$K'")" "o singura rezervare"
astept 0.0200 "$(q "SELECT rezervat_usd FROM public.ofertare_ocrl_plafon WHERE licitatie_id = 9101")" "suma rezervata o singura data"

SCEN=s_rezerva_plafon; echo "$SCEN"
q "BEGIN; $(ECRAN $OWNER) SELECT public.fn_ofertare_ocrl_porneste(9101, 0.04); COMMIT;" > /dev/null
a_tine ocrl_a3 "$SRV SELECT public.fn_ofertare_ocrl_rezerva($CID, '$TOK', '00000000-0000-4000-9000-000000000072', 0.02, 'arbitraj');"
a_activ ocrl_a3 || astept da nu "sesiunea A (ocrl_a3) tine lock-ul"
b_porneste ocrl_b3 "BEGIN; $SRV SELECT public.fn_ofertare_ocrl_rezerva($CID, '$TOK', '00000000-0000-4000-9000-000000000073', 0.02, 'arbitraj')->>'refuz'; COMMIT;"
astept da "$(blocat_de ocrl_b3 ocrl_a3)" "a doua rezervare (alta cheie) asteapta prima"
asteapta_ab "$SCEN"
astept plafon "$(tail -n 1 "$TMP/ocrl_b3.out")" "dupa COMMIT: plafonul atins = refuz curat (fara a depasi plafonul)"
astept 0.0400 "$(q "SELECT rezervat_usd FROM public.ofertare_ocrl_plafon WHERE licitatie_id = 9101")" "rezervat = 0,02 + 0,02 (nimic peste plafonul de 0,04)"

SCEN=s_revenire_nowait; echo "$SCEN"
# A: un scriitor NECOMIS pe plafon (UPDATE prin RPC-ul de pornire), tinut 4 s. B: revenirea livrata ca runnerul -> LOCK ... NOWAIT = 55P03
# IMEDIAT, nimic schimbat (tabelele si functiile raman). Revenirea ar refuza oricum (exista date), dar lock-ul trebuie sa decida PRIMUL.
{ echo "BEGIN ISOLATION LEVEL READ COMMITTED;"
  echo "SELECT set_config('gazpet.livrare_migrare', '20270310a_ofertare_ocr_local_implicit_ROLLBACK:' || txid_current(), true);"
  cat "$RAD/supabase/revenire/20270310a_ofertare_ocr_local_implicit_ROLLBACK.sql"
  echo "COMMIT;"; } > "$TMP/revenire.sql"
a_tine ocrl_a4 "$(ECRAN $OWNER) SELECT public.fn_ofertare_ocrl_porneste(9101, 0.05);"
a_activ ocrl_a4 || astept da nu "sesiunea A (ocrl_a4) tine lock-ul"
T0=$(date +%s)
cb=0; PGAPPNAME=ocrl_b4 psql -X -q -w -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -d "$BAZA" -f "$TMP/revenire.sql" > "$TMP/ocrl_b4.out" 2> "$TMP/ocrl_b4.err" || cb=$?
T1=$(date +%s)
astept 3 "$cb" "revenirea refuzata (psql ON_ERROR_STOP)"
astept da "$(grep -q 55P03 "$TMP/ocrl_b4.err" && echo da || echo nu)" "refuzul e 55P03 (LOCK NOWAIT), nu o asteptare"
astept da "$([ $((T1 - T0)) -lt 3 ] && echo da || echo nu)" "refuz imediat (fara a astepta scriitorul)"
wait "$PA" || true
astept 3 "$(q "SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname LIKE 'ofertare\_ocrl\_%'")" "tabelele citirii locale raman"
astept 11 "$(q "SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\_ofertare\_ocrl\_%'")" "functiile raman"

[ "$esec" = 0 ] && { echo "TOTUL OK"; exit 0; }
echo "ESEC: $esec abateri"; exit 1
