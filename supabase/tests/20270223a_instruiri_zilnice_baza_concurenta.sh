#!/usr/bin/env bash
# Proba cu doua sesiuni pentru 20270223a (varianta A, RPC DEFINER) — pe CLONA dispensabila, cu migrarea aplicata:
# (1) numerotare fara goluri: 2 sesiuni x 25 de rezervari in paralel pe dosare diferite → 50 de numere distincte 1..50, contorul ajunge la 51;
# (2) revenirea in cursa cu o scriere necomisa: REFUZA pe lock (55P03) si nu pierde nimic; dupa comitere refuza pe „contin randuri”;
# (3) confirmarea vs. o modificare de documente in paralel: B asteapta randul dosarului si apoi e REFUZATA (dosarul nu mai e ciorna);
# (4) stres: rezervare / setare documente / setare prezenta (multi-rand, ordini diferite) in paralel pe aceleasi dosare — FARA 40P01, numere distincte.
# Utilizare: PSQL="psql -X -w -h 127.0.0.1 -p 5434 -U supabase_admin -d postgres" bash <acest fisier> <fisier_revenire_impachetat.sql>
set -euo pipefail
: "${PSQL:?PSQL lipseste}"; REV="${1:?fisierul de revenire impachetat (cu garda runnerului)}"
OWN=f0000000-0000-4000-8000-0000000000aa
T=$(mktemp -d)
cleanup() { $PSQL -q -c "DELETE FROM public.instruiri_scanuri; DELETE FROM public.instruiri_zi_doc WHERE proiect_id = ${PID:-0}; DELETE FROM public.instruiri_prezenta WHERE proiect_id = ${PID:-0}; DELETE FROM public.instruiri_zi WHERE proiect_id = ${PID:-0}; DELETE FROM public.instruiri_proiect_setari WHERE proiect_id = ${PID:-0}; DELETE FROM public.executie_proiecte WHERE id = ${PID:-0}; DELETE FROM public.profiles WHERE id = '$OWN'; DELETE FROM auth.users WHERE id = '$OWN'; DELETE FROM public.employees WHERE id BETWEEN 9301 AND 9304" >/dev/null 2>&1 || true; }
trap cleanup EXIT
$PSQL -v ON_ERROR_STOP=1 -q <<SQL
INSERT INTO auth.users (id) VALUES ('$OWN') ON CONFLICT DO NOTHING;
INSERT INTO public.profiles (id, is_owner, role) VALUES ('$OWN', true, 'teren') ON CONFLICT (id) DO UPDATE SET is_owner = true;
INSERT INTO public.employees (id, name, department) VALUES (9301, 'C1', 'X'), (9302, 'C2', 'X'), (9303, 'C3', 'X'), (9304, 'C4', 'X');
INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('CONC-P', 'Concurenta instruiri');
SQL
PID=$($PSQL -At -c "SELECT id FROM public.executie_proiecte WHERE cod_intern = 'CONC-P'")
$PSQL -v ON_ERROR_STOP=1 -q -c "INSERT INTO public.instruiri_proiect_setari (proiect_id, instruiri_active) VALUES ($PID, true)"
CLAIM="SELECT set_config('request.jwt.claim.sub', '$OWN', true), set_config('request.jwt.claims', '{\"sub\":\"$OWN\",\"role\":\"authenticated\"}', true);"
RUN() { $PSQL -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM $1; COMMIT;" 2>&1 || true; }   # un apel ca utilizator, in propria tranzactie; erorile se intorc ca text

# (1) numerotare fara goluri
$PSQL -v ON_ERROR_STOP=1 -q -c "INSERT INTO public.instruiri_zi (proiect_id, data) SELECT $PID, DATE '2027-01-01' + g FROM generate_series(0, 49) g"
$PSQL -v ON_ERROR_STOP=1 -q -c "INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, tronson_cod) SELECT id, proiect_id, 'permis_foc', 'T1' FROM public.instruiri_zi WHERE proiect_id = $PID"
ZIS=($($PSQL -At -c "SELECT id FROM public.instruiri_zi WHERE proiect_id = $PID ORDER BY id"))
for k in 0 1; do ( for i in $(seq 0 24); do RUN "SELECT public.fn_instruiri_rezerva_numere(${ZIS[$((k*25+i))]})"; done > "$T/n$k.txt" ) & done
wait
if grep -qi "ERROR\|deadlock" "$T"/n*.txt; then echo "FAIL numerotare (erori):"; grep -i -m3 "ERROR" "$T"/n*.txt; exit 1; fi
N=$($PSQL -At -c "SELECT count(DISTINCT numar) FROM public.instruiri_zi_doc WHERE proiect_id = $PID"); MAX=$($PSQL -At -c "SELECT max(numar) FROM public.instruiri_zi_doc WHERE proiect_id = $PID")
CNT=$($PSQL -At -c "SELECT nr_permis FROM public.instruiri_proiect_setari WHERE proiect_id = $PID")
[ "$N" = 50 ] && [ "$MAX" = 50 ] && [ "$CNT" = 51 ] || { echo "FAIL numerotare: distincte=$N max=$MAX contor=$CNT"; exit 1; }
echo "numerotare fara goluri ok (50 distincte 1..50, contor 51)"
$PSQL -q -c "DELETE FROM public.instruiri_zi_doc WHERE proiect_id = $PID; DELETE FROM public.instruiri_zi WHERE proiect_id = $PID"

# (2) revenirea vs. o scriere necomisa
( $PSQL -q -c "BEGIN; INSERT INTO public.instruiri_zi (proiect_id, data) VALUES ($PID, DATE '2026-12-30'); SELECT pg_sleep(6); COMMIT;" ) &
sleep 2
if OUT=$($PSQL -v ON_ERROR_STOP=1 -f "$REV" 2>&1); then echo "FAIL: revenirea a trecut cu un rand necomis"; exit 1; fi
echo "$OUT" | grep -q "55P03\|could not obtain lock\|lock" || { echo "FAIL: refuz neasteptat: $OUT"; exit 1; }
echo "revenire refuzata pe lock cat scrierea e necomisa: ok"
wait
if OUT=$($PSQL -v ON_ERROR_STOP=1 -f "$REV" 2>&1); then echo "FAIL: revenirea a trecut cu un rand comis"; exit 1; fi
echo "$OUT" | grep -q "contin randuri" || { echo "FAIL: refuz neasteptat dupa comitere: $OUT"; exit 1; }
[ "$($PSQL -At -c "SELECT count(*) FROM public.instruiri_zi WHERE proiect_id = $PID")" = 1 ] || { echo "FAIL: randul s-a pierdut"; exit 1; }
echo "revenire refuzata pe date dupa comitere, randul pastrat: ok"
$PSQL -q -c "DELETE FROM public.instruiri_zi WHERE proiect_id = $PID"

# (3) confirmarea vs. setarea documentelor in paralel
$PSQL -v ON_ERROR_STOP=1 -q -c "INSERT INTO public.instruiri_zi (proiect_id, data) VALUES ($PID, DATE '2026-12-31')"
ZI=$($PSQL -At -c "SELECT id FROM public.instruiri_zi WHERE proiect_id = $PID")
$PSQL -q -c "INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, tronson_cod, numar, numar_text) VALUES ($ZI, $PID, 'permis_foc', 'T1', 1, '1')"
( $PSQL -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT public.fn_instruiri_confirma_zi($ZI, 'a.pdf'); SELECT pg_sleep(4); COMMIT;" >/dev/null ) &
sleep 1
if OUT=$($PSQL -v ON_ERROR_STOP=1 -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT public.fn_instruiri_doc_seteaza($ZI, '[{\"tip\":\"permis_foc\",\"tronson_cod\":\"T1\"},{\"tip\":\"utilaje\"}]'::jsonb); COMMIT;" 2>&1); then
  echo "FAIL: setarea documentelor in paralel cu confirmarea a trecut"; exit 1; fi
echo "$OUT" | grep -q "nu mai e ciorna" || { echo "FAIL: refuz neasteptat: $OUT"; exit 1; }
wait
[ "$($PSQL -At -c "SELECT count(*) FROM public.instruiri_zi_doc WHERE zi_id = $ZI")" = 1 ] || { echo "FAIL: documentele s-au schimbat"; exit 1; }
echo "confirmare vs setare documente in paralel: refuz dupa asteptare, documentele neschimbate: ok"
$PSQL -q -c "DELETE FROM public.instruiri_zi_doc WHERE proiect_id = $PID; DELETE FROM public.instruiri_zi WHERE proiect_id = $PID"

# (4) stres: 30 de dosare; 4 lucratori pe aceleasi dosare in acelasi timp (rezervare / documente / prezenta multi-rand in ordini diferite)
$PSQL -q -c "UPDATE public.instruiri_proiect_setari SET nr_permis = 1, nr_pv = 1 WHERE proiect_id = $PID"   # contoarele pornesc de la 1 (proba 1 le-a mutat)
$PSQL -v ON_ERROR_STOP=1 -q -c "INSERT INTO public.instruiri_zi (proiect_id, data) SELECT $PID, DATE '2027-03-01' + g FROM generate_series(0, 29) g"
ZIS=($($PSQL -At -c "SELECT id FROM public.instruiri_zi WHERE proiect_id = $PID ORDER BY id"))
DOC='[{"tip":"permis_foc","tronson_cod":"T1"},{"tip":"pv_instruire","tronson_cod":"T1","echipa":"A"},{"tip":"pv_instruire","tronson_cod":"T2","echipa":"B"},{"tip":"utilaje"}]'
for z in "${ZIS[@]}"; do RUN "SELECT public.fn_instruiri_doc_seteaza($z, '$DOC'::jsonb)" >/dev/null; done
( for z in "${ZIS[@]}"; do RUN "SELECT public.fn_instruiri_rezerva_numere($z)"; done > "$T/w1.txt" ) &
( for z in "${ZIS[@]}"; do RUN "SELECT public.fn_instruiri_doc_seteaza($z, '$DOC'::jsonb)"; done > "$T/w2.txt" ) &
( for z in "${ZIS[@]}"; do RUN "SELECT public.fn_instruiri_prezenta_seteaza($z, '[{\"employee_id\":9304,\"tronson_cod\":\"T1\"},{\"employee_id\":9301,\"tronson_cod\":\"T1\"},{\"employee_id\":9303}]'::jsonb, true)"; done > "$T/w3.txt" ) &
( for z in "${ZIS[@]}"; do RUN "SELECT public.fn_instruiri_prezenta_seteaza($z, '[{\"employee_id\":9301},{\"employee_id\":9302},{\"employee_id\":9304}]'::jsonb, false)"; done > "$T/w4.txt" ) &
wait
if grep -qi "deadlock\|40P01" "$T"/w*.txt; then echo "FAIL: deadlock in proba de stres"; grep -i -m3 "deadlock" "$T"/w*.txt; exit 1; fi
# erorile asteptate in stres: omul deja pe alt proiect NU (un singur proiect), „nu mai e ciorna” NU (nicio anulare); orice alta eroare = FAIL
if grep -i "ERROR" "$T"/w1.txt "$T"/w2.txt "$T"/w3.txt "$T"/w4.txt | grep -v "unique_violation\|duplicate key" | head -3 | grep -q .; then echo "FAIL: erori neasteptate in stres:"; grep -i "ERROR" "$T"/w*.txt | head -3; exit 1; fi
NUM=$($PSQL -At -c "SELECT count(*) FROM public.instruiri_zi_doc WHERE proiect_id = $PID AND numar IS NOT NULL"); DIST=$($PSQL -At -c "SELECT count(*) FROM (SELECT DISTINCT tip, numar FROM public.instruiri_zi_doc WHERE proiect_id = $PID AND numar IS NOT NULL) x")
CTR=$($PSQL -At -c "SELECT (nr_permis - 1) + (nr_pv - 1) FROM public.instruiri_proiect_setari WHERE proiect_id = $PID")
[ "$NUM" = 90 ] && [ "$DIST" = 90 ] && [ "$CTR" = 90 ] || { echo "FAIL stres: numerotate=$NUM distincte=$DIST contoare=$CTR (asteptat 90 / 90 / 90, fara goluri)"; exit 1; }
echo "stres rezervare / documente / prezenta in paralel: fara deadlock, 90 de numere distincte, contoare fara goluri: ok"
