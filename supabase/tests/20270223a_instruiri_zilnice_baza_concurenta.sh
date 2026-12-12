#!/usr/bin/env bash
# Proba cu doua sesiuni pentru 20270223a (CLONA dispensabila, migrarea aplicata): (1) numerotarea atomica — doua sesiuni cheama in paralel
# fn_instruiri_rezerva_numere pe 25 de dosare fiecare → 50 de valori distincte 1..50, contorul ajunge la 51; (2) revenirea in cursa cu o scriere
# necomisa — cu un rand necomis in instruiri_zi, revenirea REFUZA pe lock (55P03) si nu pierde nimic; dupa comitere refuza pe „contin randuri”.
# Utilizare: PSQL="psql -X -w -h 127.0.0.1 -p 5434 -U supabase_admin -d postgres" bash <acest fisier> <fisier_revenire_impachetat.sql>
set -euo pipefail
: "${PSQL:?PSQL lipseste}"; REV="${1:?fisierul de revenire impachetat (cu garda runnerului)}"
$PSQL -v ON_ERROR_STOP=1 -q -c "INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('CONC-P', 'Concurenta instruiri')"
PID=$($PSQL -At -c "SELECT id FROM public.executie_proiecte WHERE cod_intern = 'CONC-P'")
trap '$PSQL -q -c "DELETE FROM public.instruiri_zi WHERE proiect_id = $PID; DELETE FROM public.executie_proiecte WHERE id = $PID" >/dev/null 2>&1 || true' EXIT
T=$(mktemp -d)
$PSQL -v ON_ERROR_STOP=1 -q -c "INSERT INTO public.instruiri_zi (proiect_id, data) SELECT $PID, DATE '2027-01-01' + g FROM generate_series(0, 49) g"
$PSQL -v ON_ERROR_STOP=1 -q -c "INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, tronson_cod) SELECT id, proiect_id, 'permis_foc', 'T1' FROM public.instruiri_zi WHERE proiect_id = $PID AND data >= DATE '2027-01-01'"
ZIS=($($PSQL -At -c "SELECT id FROM public.instruiri_zi WHERE proiect_id = $PID AND data >= DATE '2027-01-01' ORDER BY id"))
for k in 0 1; do ( for i in $(seq 0 24); do $PSQL -At -c "SELECT (jsonb_array_elements(public.fn_instruiri_rezerva_numere(${ZIS[$((k*25+i))]})) ->> 'numar')" ; done > "$T/n$k.txt" ) & done
wait
N=$(cat "$T"/n*.txt | sort -n | uniq | wc -l); MAX=$(cat "$T"/n*.txt | sort -n | tail -1); CNT=$($PSQL -At -c "SELECT instruiri_nr_permis FROM public.executie_proiecte WHERE id = $PID")
[ "$N" = 50 ] && [ "$MAX" = 50 ] && [ "$CNT" = 51 ] || { echo "FAIL numerotare: distincte=$N max=$MAX contor=$CNT"; exit 1; }
echo "numerotare fara goluri ok (50 distincte 1..50, contor 51)"
$PSQL -q -c "DELETE FROM public.instruiri_zi_doc WHERE proiect_id = $PID; DELETE FROM public.instruiri_zi WHERE proiect_id = $PID"
$PSQL -q -c "UPDATE public.executie_proiecte SET instruiri_nr_permis = 1 WHERE id = $PID"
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

# (3) confirmarea vs. un document adaugat in paralel (Jakarinos r2 P1): sesiunea A confirma dosarul si tine tranzactia 4 s; sesiunea B (utilizator, rol
#     authenticated) adauga un document in acelasi dosar → asteapta cheia comuna, apoi e REFUZATA (dosarul nu mai e ciorna); documentele raman cele de la confirmare.
OWN=f0000000-0000-4000-8000-0000000000aa
$PSQL -v ON_ERROR_STOP=1 -q <<SQL
INSERT INTO auth.users (id) VALUES ('$OWN') ON CONFLICT DO NOTHING;
INSERT INTO public.profiles (id, is_owner, role) VALUES ('$OWN', true, 'teren') ON CONFLICT (id) DO UPDATE SET is_owner = true;
INSERT INTO public.instruiri_zi (proiect_id, data) VALUES ($PID, DATE '2026-12-31');
SQL
ZI=$($PSQL -At -c "SELECT id FROM public.instruiri_zi WHERE proiect_id = $PID AND data = DATE '2026-12-31'")
$PSQL -q -c "INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, numar) VALUES ($ZI, $PID, 'permis_foc', 1)"
CLAIM="SELECT set_config('request.jwt.claim.sub', '$OWN', true), set_config('request.jwt.claims', '{\"sub\":\"$OWN\",\"role\":\"authenticated\"}', true);"
( $PSQL -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM UPDATE public.instruiri_zi SET status = 'confirmat', confirmat_de = '$OWN', pdf_path = 'a.pdf' WHERE id = $ZI; SELECT pg_sleep(4); COMMIT;" >/dev/null ) &
sleep 1
if OUT=$($PSQL -v ON_ERROR_STOP=1 -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, tronson_cod) VALUES ($ZI, $PID, 'permis_foc', 'T9'); COMMIT;" 2>&1); then
  echo "FAIL: documentul adaugat in paralel cu confirmarea a trecut"; exit 1; fi
echo "$OUT" | grep -q "nu mai e ciorna" || { echo "FAIL: refuz neasteptat: $OUT"; exit 1; }
wait
[ "$($PSQL -At -c "SELECT count(*) FROM public.instruiri_zi_doc WHERE zi_id = $ZI")" = 1 ] || { echo "FAIL: documentele s-au schimbat"; exit 1; }
$PSQL -q -c "DELETE FROM public.instruiri_zi_doc WHERE zi_id = $ZI; DELETE FROM public.instruiri_zi WHERE id = $ZI; DELETE FROM public.profiles WHERE id = '$OWN'; DELETE FROM auth.users WHERE id = '$OWN'" >/dev/null
echo "confirmare vs document adaugat in paralel: refuz dupa asteptare, documentele neschimbate: ok"

# (4) ștergerea dosarului (CASCADE spre documente) vs. un document inserat in paralel (Jakarinos r3 P2): fara ciclu de lock-uri (nicio 40P01);
#     sesiunea A sterge dosarul ciorna cu un document si tine tranzactia 4 s; B insereaza un document in acelasi dosar → asteapta randul dosarului, apoi
#     esueaza curat (dosarul nu mai exista) si NU e victima unui deadlock.
$PSQL -v ON_ERROR_STOP=1 -q -c "INSERT INTO public.instruiri_zi (proiect_id, data) VALUES ($PID, DATE '2026-12-29')"
ZI2=$($PSQL -At -c "SELECT id FROM public.instruiri_zi WHERE proiect_id = $PID AND data = DATE '2026-12-29'")
$PSQL -q -c "INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, tronson_cod) VALUES ($ZI2, $PID, 'permis_foc', 'T1')"
INS="INSERT INTO auth.users (id) VALUES ('$OWN') ON CONFLICT DO NOTHING; INSERT INTO public.profiles (id, is_owner, role) VALUES ('$OWN', true, 'teren') ON CONFLICT (id) DO UPDATE SET is_owner = true;"
$PSQL -q -c "$INS" >/dev/null
( $PSQL -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM DELETE FROM public.instruiri_zi WHERE id = $ZI2; SELECT pg_sleep(4); COMMIT;" >/dev/null ) &
PA=$!
sleep 1
OUT=$($PSQL -v ON_ERROR_STOP=1 -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, tronson_cod) VALUES ($ZI2, $PID, 'permis_foc', 'T2'); COMMIT;" 2>&1 || true)
wait $PA
echo "$OUT" | grep -qi "deadlock" && { echo "FAIL: deadlock intre DELETE CASCADE si INSERT: $OUT"; exit 1; }
echo "$OUT" | grep -qi "foreign key\|violates" || { echo "FAIL: refuz neasteptat la INSERT dupa stergerea dosarului: $OUT"; exit 1; }
[ "$($PSQL -At -c "SELECT count(*) FROM public.instruiri_zi_doc WHERE zi_id = $ZI2")" = 0 ] || { echo "FAIL: documente ramase dupa stergerea dosarului"; exit 1; }
$PSQL -q -c "DELETE FROM public.profiles WHERE id = '$OWN'; DELETE FROM auth.users WHERE id = '$OWN'" >/dev/null
echo "DELETE cascade vs INSERT document in paralel: fara deadlock, nimic ramas: ok"

# (5) stres: rezervare vs UPDATE / DELETE direct pe documente, ca utilizator, in paralel, fara 40P01 (Jakarinos r4 P2). 30 de dosare x 3 documente;
#     W1 rezerva, W2 modifica tronsonul documentelor, W3 sterge documentele fara numar — toate pe aceleasi dosare, in aceeasi vreme.
$PSQL -q -c "$INS" >/dev/null
$PSQL -v ON_ERROR_STOP=1 -q -c "INSERT INTO public.instruiri_zi (proiect_id, data) SELECT $PID, DATE '2027-03-01' + g FROM generate_series(0, 29) g"
$PSQL -v ON_ERROR_STOP=1 -q -c "INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, tronson_cod, echipa) SELECT z.id, z.proiect_id, t.tip, 'T' || t.i, CASE WHEN t.tip = 'pv_instruire' THEN 'A' END FROM public.instruiri_zi z, (VALUES ('permis_foc', 1), ('pv_instruire', 2), ('pv_instruire', 3)) t(tip, i) WHERE z.proiect_id = $PID AND z.data >= DATE '2027-03-01'"
ZIS=($($PSQL -At -c "SELECT id FROM public.instruiri_zi WHERE proiect_id = $PID AND data >= DATE '2027-03-01' ORDER BY id"))
RUN() { $PSQL -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM $1; COMMIT;" 2>&1 || true; }
( for z in "${ZIS[@]}"; do RUN "SELECT public.fn_instruiri_rezerva_numere($z)"; done > "$T/w1.txt" ) &
( for z in "${ZIS[@]}"; do RUN "UPDATE public.instruiri_zi_doc SET tronson_cod = 'T9' WHERE zi_id = $z AND tip = 'pv_instruire'"; done > "$T/w2.txt" ) &
( for z in "${ZIS[@]}"; do RUN "DELETE FROM public.instruiri_zi_doc WHERE zi_id = $z AND numar IS NULL AND tip = 'permis_foc'"; done > "$T/w3.txt" ) &
wait
if grep -qi "deadlock" "$T"/w1.txt "$T"/w2.txt "$T"/w3.txt; then echo "FAIL: deadlock in proba de stres"; grep -i -m3 "deadlock" "$T"/w*.txt; exit 1; fi
NR=$($PSQL -At -c "SELECT count(*) FROM public.instruiri_zi_doc WHERE proiect_id = $PID AND numar IS NOT NULL AND zi_id = ANY (ARRAY[$(IFS=,; echo "${ZIS[*]}")])")
DIST=$($PSQL -At -c "SELECT count(DISTINCT numar) FROM public.instruiri_zi_doc WHERE proiect_id = $PID AND numar IS NOT NULL AND tip = 'pv_instruire'")
PVDOCS=$($PSQL -At -c "SELECT count(*) FROM public.instruiri_zi_doc WHERE proiect_id = $PID AND numar IS NOT NULL AND tip = 'pv_instruire'")
[ "$DIST" = "$PVDOCS" ] || { echo "FAIL: numere PV duplicate ($DIST distincte din $PVDOCS)"; exit 1; }
$PSQL -q -c "DELETE FROM public.instruiri_zi_doc WHERE proiect_id = $PID; DELETE FROM public.instruiri_zi WHERE proiect_id = $PID; DELETE FROM public.profiles WHERE id = '$OWN'; DELETE FROM auth.users WHERE id = '$OWN'" >/dev/null
echo "stres rezervare vs UPDATE / DELETE pe documente: fara deadlock, numere PV distincte ($PVDOCS numerotate): ok"
