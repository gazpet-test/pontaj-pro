#!/usr/bin/env bash
# Proba cu doua sesiuni pentru 20270225a (amprenta prezentei la confirmare) — pe CLONA dispensabila, cu migrarea aplicata:
# BARIERE: fiecare asteptare are TIMEOUT care PICA explicit (nu comite / nu trece mai departe fara dovada); detinatorul de lock isi anunta pozitia cu un advisory lock
#   (pg_locks), iar sesiunea care trebuie sa astepte porneste abia dupa acest semnal; blocarea ei e dovedita in pg_stat_activity (wait_event_type = 'Lock', aceeasi sesiune, alt pid decat detinatorul).
# (1) BARIERA REALA: B modifica prezenta (tranzactie deschisa, necomisa); A cheama confirma_zi cu amprenta starii VECHI si ASTEAPTA pe lock-urile dosarului (verificat in pg_stat_activity,
#     nu cu sleep); abia apoi B comite; A e REFUZATA (check_violation), dosarul ramane ciorna;
# (2) invers: A tine confirmarea deschisa; B (prezenta_seteaza) asteapta si, dupa comiterea lui A, e refuzat (dosarul nu mai e ciorna), prezenta neschimbata;
# (3) MUTANT: aceeasi proba (1) cu functia fara compararea amprentei trebuie sa PICE (confirma gresit) — dovedeste ca proba detecteaza lipsa verificarii; apoi se reface functia reala.
# Utilizare: PSQL="psql -X -w -h 127.0.0.1 -p 5434 -U postgres -d postgres" bash <acest fisier>
set -euo pipefail
: "${PSQL:?PSQL lipseste}"
OWN=f0000000-0000-4000-8000-0000000000ab
T=$(mktemp -d)
cleanup() {
  local rc=$?
  if [ "${CREATED:-0}" = 1 ]; then
    if [ "${MUTAT:-0}" = 1 ] && [ -n "${ORIG:-}" ]; then echo "$ORIG" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null || { echo "ATENTIE: functia reala NU s-a putut reface" >&2; rc=1; }; fi
    # functia reala trebuie sa fie la loc (corpul contine comparatia amprentei) — verificat, nu presupus
    $PSQL -At -c "SELECT pg_get_functiondef('public.fn_instruiri_confirma_zi(bigint,text,text)'::regprocedure) LIKE '%IS DISTINCT FROM p_amprenta%'" 2>/dev/null | grep -q '^t$' || { echo "ATENTIE: functia confirma_zi NU are comparatia amprentei (mutant ramas instalat?)" >&2; rc=1; }
    # stergere in O tranzactie, exact obiectele probei (proiectul e identificat dupa cod, nu dupa $PID, ca sa nu depinda de citirea lui)
    $PSQL -v ON_ERROR_STOP=1 -q <<SQL
BEGIN;
DELETE FROM public.instruiri_zi_doc WHERE proiect_id IN (SELECT id FROM public.executie_proiecte WHERE cod_intern = 'AMP-P');
DELETE FROM public.instruiri_prezenta WHERE proiect_id IN (SELECT id FROM public.executie_proiecte WHERE cod_intern = 'AMP-P');
DELETE FROM public.instruiri_zi WHERE proiect_id IN (SELECT id FROM public.executie_proiecte WHERE cod_intern = 'AMP-P');
DELETE FROM public.instruiri_proiect_setari WHERE proiect_id IN (SELECT id FROM public.executie_proiecte WHERE cod_intern = 'AMP-P');
DELETE FROM public.executie_proiecte WHERE cod_intern = 'AMP-P';
DELETE FROM public.employees WHERE id IN (9401, 9402, 9403);
DELETE FROM public.profiles WHERE id = '$OWN';
DELETE FROM auth.users WHERE id = '$OWN';
COMMIT;
SQL
    [ $? -eq 0 ] || { echo "ATENTIE: tranzactia de curatenie a esuat; verifica manual obiectele AMP-P / 9401-9403 / $OWN" >&2; rc=1; }
    REST=$($PSQL -At -c "SELECT (SELECT count(*) FROM public.employees WHERE id IN (9401, 9402, 9403)) + (SELECT count(*) FROM auth.users WHERE id = '$OWN') + (SELECT count(*) FROM public.profiles WHERE id = '$OWN') + (SELECT count(*) FROM public.executie_proiecte WHERE cod_intern = 'AMP-P')" 2>/dev/null || echo "?")
    [ "$REST" = 0 ] || { echo "ATENTIE: dupa curatenie raman $REST obiecte ale probei" >&2; rc=1; }
  fi
  rm -rf "$T"; exit $rc
}
trap cleanup EXIT
# PRECONDITII (clona dispensabila, linistita): proba sterge DOAR ce a creat ea; refuza daca ID-urile fixe exista deja sau ruleaza alte sesiuni
EXISTA=$($PSQL -At -c "SELECT (SELECT count(*) FROM public.employees WHERE id IN (9401, 9402, 9403)) + (SELECT count(*) FROM auth.users WHERE id = '$OWN') + (SELECT count(*) FROM public.profiles WHERE id = '$OWN') + (SELECT count(*) FROM public.executie_proiecte WHERE cod_intern = 'AMP-P')")
[ "$EXISTA" = 0 ] || { echo "REFUZ: exista deja obiecte cu ID-urile probei (nu le-a creat proba): nimic modificat"; exit 2; }
ACTIVE=$($PSQL -At -c "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND state <> 'idle'")
[ "$ACTIVE" = 0 ] || { echo "REFUZ: ruleaza alte sesiuni pe aceasta baza (proba presupune o clona linistita): nimic modificat"; exit 2; }
# setup ATOMIC: o tranzactie (BEGIN..COMMIT); CREATED se arma abia dupa reusita, iar curatenia sterge dupa cod / id-uri fixe, nu dupa un $PID citit separat
$PSQL -v ON_ERROR_STOP=1 -q <<SQL
BEGIN;
INSERT INTO auth.users (id) VALUES ('$OWN');
INSERT INTO public.profiles (id, is_owner, role) VALUES ('$OWN', true, 'teren') ON CONFLICT (id) DO UPDATE SET is_owner = true;
INSERT INTO public.employees (id, name, department) VALUES (9401, 'A1', 'X'), (9402, 'A2', 'X'), (9403, 'A3', 'X');
INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('AMP-P', 'Amprenta concurenta');
INSERT INTO public.instruiri_proiect_setari (proiect_id, instruiri_active) SELECT id, true FROM public.executie_proiecte WHERE cod_intern = 'AMP-P';
COMMIT;
SQL
CREATED=1
PID=$($PSQL -At -c "SELECT id FROM public.executie_proiecte WHERE cod_intern = 'AMP-P'")
[ -n "$PID" ] || { echo "FAIL: proiectul probei nu s-a gasit"; exit 1; }
CLAIM="SELECT set_config('request.jwt.claim.sub', '$OWN', true), set_config('request.jwt.claims', '{\"sub\":\"$OWN\",\"role\":\"authenticated\"}', true);"
H_OLD=$($PSQL -At -c "SELECT encode(sha256(convert_to('9401:2:T1:1:A' || E'\n' || '9402:2:T1:1:A', 'UTF8')), 'hex')")
ORIG=$($PSQL -At -c "SELECT pg_get_functiondef('public.fn_instruiri_confirma_zi(bigint,text,text)'::regprocedure)")

nou_dosar() {   # $1 = data; creeaza dosar cu 2 persoane prezente confirmate (T1/A), documente numerotate; scrie ZI
  $PSQL -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM
    SELECT public.fn_instruiri_zi_deschide($PID, DATE '$1'); COMMIT;" >/dev/null
  ZI=$($PSQL -At -c "SELECT id FROM public.instruiri_zi WHERE proiect_id = $PID AND data = DATE '$1'")
  $PSQL -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM
    SELECT public.fn_instruiri_prezenta_seteaza($ZI, '[{\"employee_id\":9401,\"tronson_cod\":\"T1\",\"echipa\":\"A\"},{\"employee_id\":9402,\"tronson_cod\":\"T1\",\"echipa\":\"A\"}]'::jsonb, true);
    SELECT public.fn_instruiri_doc_seteaza($ZI, '[{\"tip\":\"pv_instruire\",\"tronson_cod\":\"T1\",\"echipa\":\"A\"},{\"tip\":\"utilaje\"}]'::jsonb);
    SELECT public.fn_instruiri_rezerva_numere($ZI); COMMIT;" >/dev/null
}
asteapta_semnal() {   # detinatorul a luat advisory lock-ul $1 (a modificat deja si tine tranzactia deschisa); max 10 s, altfel PICA
  for i in $(seq 1 200); do
    n=$($PSQL -At -c "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND objid = $1 AND granted")
    [ "$n" -ge 1 ] && return 0; sleep 0.05
  done; echo "FAIL: bariera: detinatorul n-a ajuns la semnal ($1)"; exit 1
}
BLOCAT_SQL() {   # numara sesiunile blocate pe lock care ruleaza interogarea cu fragmentul $1, EXCLUZAND sesiunea de fata si detinatorul (cel care contine bucla de asteptare)
  echo "SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND state = 'active' AND query ILIKE '%$1%' AND query NOT ILIKE '%pg_stat_activity%' AND pid <> pg_backend_pid()"
}
# bucla din detinator: asteapta ca sesiunea blocata sa fie VAZUTA; la timeout ridica EROARE (tranzactia detinatorului pica, scriptul constata)
BUCLA() { cat <<SQLB
RESET ROLE;   -- pg_stat_activity: interogarea si wait_event ale ALTOR sesiuni se vad doar ca superuser (cu rolul authenticated bucla ar vedea NULL)
DO \$w\$ DECLARE gasit boolean := false; BEGIN FOR i IN 1..200 LOOP
  PERFORM pg_stat_clear_snapshot();   -- altfel pg_stat_activity ramane "inghetat" la prima citire din tranzactie
  IF (SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND state = 'active' AND query ILIKE '%$1%' AND query NOT ILIKE '%pg_stat_activity%' AND pid <> pg_backend_pid()) >= 1 THEN gasit := true; EXIT; END IF;
  PERFORM pg_sleep(0.05); END LOOP;
  IF NOT gasit THEN RAISE EXCEPTION 'BARIERA_TIMEOUT: nicio sesiune blocata pe $1; sesiuni: %', (SELECT string_agg(pid || ':' || state || ':' || coalesce(wait_event_type, '-') || ':' || left(query, 50), ' / ') FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND state <> 'idle'); END IF; END \$w\$;
SQLB
}
proba1() {   # B schimba prezenta (necomis, semnaleaza); A confirma cu amprenta veche si e VAZUTA blocata; B comite; A refuzata
  nou_dosar "$1"
  ( $PSQL -v ON_ERROR_STOP=1 -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM
      SELECT public.fn_instruiri_prezenta_seteaza($ZI, '[{\"employee_id\":9401,\"tronson_cod\":\"T1\",\"echipa\":\"A\"},{\"employee_id\":9402,\"tronson_cod\":\"T1\",\"echipa\":\"B\"}]'::jsonb, true);
      SELECT pg_advisory_xact_lock(9990001);
      $(BUCLA fn_instruiri_confirma_zi)
      COMMIT;" > "$T/b.out" 2>&1 ) &
  BP=$!
  asteapta_semnal 9990001
  OUT=$($PSQL -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT public.fn_instruiri_confirma_zi($ZI, 'x/y.pdf', '$H_OLD'); COMMIT;" 2>&1 || true)
  wait $BP || { echo "FAIL: detinatorul a esuat (bariera?): $(cat $T/b.out) | A: $OUT"; exit 1; }
  grep -q "BARIERA_TIMEOUT" "$T/b.out" && { echo "FAIL: bariera a expirat (A nu a fost blocata pe lock)"; exit 1; }
  ST=$($PSQL -At -c "SELECT status FROM public.instruiri_zi WHERE id = $ZI")
  echo "$OUT" > "$T/a.out"; echo "$ST" > "$T/st"
}
# (1) proba reala
proba1 2027-05-03
grep -q "prezenta s-a schimbat fata de documentele generate" "$T/a.out" && [ "$(cat $T/st)" = ciorna ] || { echo "FAIL (1): A trebuia refuzata cu dosarul in ciorna: $(cat $T/a.out) / $(cat $T/st)"; exit 1; }
echo "(1) confirmare vs prezenta schimbata in paralel: A a asteptat pe lock, apoi REFUZATA; dosar ramas ciorna: ok"
# (2) invers: A tine confirmarea, B (prezenta) asteapta si e refuzat
nou_dosar 2027-05-04
H_NOU=$H_OLD
( $PSQL -v ON_ERROR_STOP=1 -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT public.fn_instruiri_confirma_zi($ZI, 'x/y.pdf', '$H_NOU');
    SELECT pg_advisory_xact_lock(9990002);
    $(BUCLA fn_instruiri_prezenta_seteaza)
    COMMIT;" > "$T/a2.out" 2>&1 ) &
AP=$!
asteapta_semnal 9990002
OUT=$($PSQL -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT public.fn_instruiri_prezenta_seteaza($ZI, '[{\"employee_id\":9401,\"tronson_cod\":\"T1\",\"echipa\":\"A\"},{\"employee_id\":9402,\"tronson_cod\":\"T1\",\"echipa\":\"Z\"}]'::jsonb, true); COMMIT;" 2>&1 || true)
wait $AP || { echo "FAIL (2): detinatorul a esuat: $(cat $T/a2.out)"; exit 1; }
grep -q "BARIERA_TIMEOUT" "$T/a2.out" && { echo "FAIL (2): bariera a expirat (B nu a fost blocata pe lock)"; exit 1; }
grep -qi "error" "$T/a2.out" && { echo "FAIL (2): confirmarea lui A a esuat: $(cat $T/a2.out)"; exit 1; }
[ "$($PSQL -At -c "SELECT status FROM public.instruiri_zi WHERE id = $ZI")" = confirmat ] || { echo "FAIL (2): dosarul nu e confirmat"; exit 1; }
echo "$OUT" | grep -q "ziua nu mai e ciorna: prezenta nu se mai schimba" || { echo "FAIL (2): refuz neasteptat / lipsa refuzului: $OUT"; exit 1; }
[ "$($PSQL -At -c "SELECT echipa FROM public.instruiri_prezenta WHERE proiect_id = $PID AND data = DATE '2027-05-04' AND employee_id = 9402")" = A ] || { echo "FAIL (2): prezenta s-a schimbat"; exit 1; }
echo "(2) prezenta vs confirmare in curs: B a asteptat si a fost refuzat, prezenta neschimbata, dosar confirmat: ok"
# (3) MUTANT: functia fara compararea amprentei — proba (1) trebuie sa PICE
MUT=$(echo "$ORIG" | python3 -c "
import sys,re
s=sys.stdin.read()
a=s.index('  IF v_real IS DISTINCT FROM p_amprenta THEN'); b=s.index('END IF;', a)+len('END IF;')
print(s[:a]+s[b:])")
MUTAT=1
echo "$MUT" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null
proba1 2027-05-05
if grep -q "prezenta s-a schimbat" "$T/a.out" || [ "$(cat $T/st)" != confirmat ]; then echo "FAIL (3): mutantul (fara comparare) NU a fost prins: $(cat $T/a.out) / $(cat $T/st)"; echo "$ORIG" | $PSQL -q >/dev/null; exit 1; fi
echo "(3) mutant (fara compararea amprentei): confirma gresit => proba (1) il prinde: ok"
echo "$ORIG" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null; MUTAT=0
$PSQL -q -c "GRANT EXECUTE ON FUNCTION public.fn_instruiri_confirma_zi(bigint,text,text) TO authenticated, service_role" >/dev/null
echo "OK 20270225a concurenta"
