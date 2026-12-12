#!/usr/bin/env bash
# Proba cu doua sesiuni pentru 20270225a (amprenta prezentei la confirmare) — pe CLONA dispensabila, cu migrarea aplicata:
# (1) BARIERA REALA: B modifica prezenta (tranzactie deschisa, necomisa); A cheama confirma_zi cu amprenta starii VECHI si ASTEAPTA pe lock-urile dosarului (verificat in pg_stat_activity,
#     nu cu sleep); abia apoi B comite; A e REFUZATA (check_violation), dosarul ramane ciorna;
# (2) invers: A tine confirmarea deschisa; B (prezenta_seteaza) asteapta si, dupa comiterea lui A, e refuzat (dosarul nu mai e ciorna), prezenta neschimbata;
# (3) MUTANT: aceeasi proba (1) cu functia fara compararea amprentei trebuie sa PICE (confirma gresit) — dovedeste ca proba detecteaza lipsa verificarii; apoi se reface functia reala.
# Utilizare: PSQL="psql -X -w -h 127.0.0.1 -p 5434 -U postgres -d postgres" bash <acest fisier>
set -euo pipefail
: "${PSQL:?PSQL lipseste}"
OWN=f0000000-0000-4000-8000-0000000000ab
T=$(mktemp -d)
cleanup() { $PSQL -q -c "DELETE FROM public.instruiri_zi_doc WHERE proiect_id = ${PID:-0}; DELETE FROM public.instruiri_prezenta WHERE proiect_id = ${PID:-0}; DELETE FROM public.instruiri_zi WHERE proiect_id = ${PID:-0}; DELETE FROM public.instruiri_proiect_setari WHERE proiect_id = ${PID:-0}; DELETE FROM public.executie_proiecte WHERE id = ${PID:-0}; DELETE FROM public.employees WHERE id IN (9401, 9402, 9403); DELETE FROM public.profiles WHERE id = '$OWN'; DELETE FROM auth.users WHERE id = '$OWN'" >/dev/null 2>&1 || true; [ -n "${ORIG:-}" ] && echo "$ORIG" | $PSQL -q >/dev/null 2>&1 || true; rm -rf "$T"; }
trap cleanup EXIT
$PSQL -v ON_ERROR_STOP=1 -q <<SQL
INSERT INTO auth.users (id) VALUES ('$OWN') ON CONFLICT DO NOTHING;
INSERT INTO public.profiles (id, is_owner, role) VALUES ('$OWN', true, 'teren') ON CONFLICT (id) DO UPDATE SET is_owner = true;
INSERT INTO public.employees (id, name, department) VALUES (9401, 'A1', 'X'), (9402, 'A2', 'X'), (9403, 'A3', 'X');
INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('AMP-P', 'Amprenta concurenta');
SQL
PID=$($PSQL -At -c "SELECT id FROM public.executie_proiecte WHERE cod_intern = 'AMP-P'")
$PSQL -v ON_ERROR_STOP=1 -q -c "INSERT INTO public.instruiri_proiect_setari (proiect_id, instruiri_active) VALUES ($PID, true)"
CLAIM="SELECT set_config('request.jwt.claim.sub', '$OWN', true), set_config('request.jwt.claims', '{\"sub\":\"$OWN\",\"role\":\"authenticated\"}', true);"
H_OLD=$($PSQL -At -c "SELECT encode(sha256(convert_to('9401|T1|A' || E'\n' || '9402|T1|A', 'UTF8')), 'hex')")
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
asteapta_lock() {   # asteapta (max 10 s) ca o sesiune sa fie blocata pe un lock din confirma_zi / prezenta_seteaza; $1 = fragment de interogare
  for i in $(seq 1 200); do
    n=$($PSQL -At -c "SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query ILIKE '%$1%' AND pid <> pg_backend_pid()")
    [ "$n" -ge 1 ] && return 0; sleep 0.05
  done; echo "FAIL: bariera: nicio sesiune blocata pe $1"; return 1
}
proba1() {   # B schimba prezenta (necomis); A confirma cu amprenta veche; A asteapta; B comite; A refuzata
  nou_dosar "$1"
  ( $PSQL -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM
      SELECT public.fn_instruiri_prezenta_seteaza($ZI, '[{\"employee_id\":9401,\"tronson_cod\":\"T1\",\"echipa\":\"A\"},{\"employee_id\":9402,\"tronson_cod\":\"T1\",\"echipa\":\"B\"}]'::jsonb, true);
      DO \$w\$ BEGIN FOR i IN 1..200 LOOP EXIT WHEN (SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query ILIKE '%fn_instruiri_confirma_zi%' AND pid <> pg_backend_pid()) >= 1; PERFORM pg_sleep(0.05); END LOOP; END \$w\$;
      COMMIT;" > "$T/b.out" 2>&1 ) &
  BP=$!
  sleep 0.5
  OUT=$($PSQL -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT public.fn_instruiri_confirma_zi($ZI, 'x/y.pdf', '$H_OLD'); COMMIT;" 2>&1 || true)
  wait $BP
  ST=$($PSQL -At -c "SELECT status FROM public.instruiri_zi WHERE id = $ZI")
  echo "$OUT" > "$T/a.out"; echo "$ST" > "$T/st"
}
# (1) proba reala
proba1 2027-05-03
grep -q "prezenta s-a schimbat" "$T/a.out" && [ "$(cat $T/st)" = ciorna ] || { echo "FAIL (1): A trebuia refuzata cu dosarul in ciorna: $(cat $T/a.out) / $(cat $T/st)"; exit 1; }
echo "(1) confirmare vs prezenta schimbata in paralel: A a asteptat pe lock, apoi REFUZATA; dosar ramas ciorna: ok"
# (2) invers: A tine confirmarea, B (prezenta) asteapta si e refuzat
nou_dosar 2027-05-04
H_NOU=$H_OLD
( $PSQL -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT public.fn_instruiri_confirma_zi($ZI, 'x/y.pdf', '$H_NOU');
    DO \$w\$ BEGIN FOR i IN 1..200 LOOP EXIT WHEN (SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query ILIKE '%fn_instruiri_prezenta_seteaza%' AND pid <> pg_backend_pid()) >= 1; PERFORM pg_sleep(0.05); END LOOP; END \$w\$;
    COMMIT;" > "$T/a2.out" 2>&1 ) &
AP=$!
sleep 0.5
OUT=$($PSQL -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT public.fn_instruiri_prezenta_seteaza($ZI, '[{\"employee_id\":9401,\"tronson_cod\":\"T1\",\"echipa\":\"A\"},{\"employee_id\":9402,\"tronson_cod\":\"T1\",\"echipa\":\"Z\"}]'::jsonb, true); COMMIT;" 2>&1 || true)
wait $AP
grep -qi "error" "$T/a2.out" && { echo "FAIL (2): confirmarea lui A a esuat: $(cat $T/a2.out)"; exit 1; }
[ "$($PSQL -At -c "SELECT status FROM public.instruiri_zi WHERE id = $ZI")" = confirmat ] || { echo "FAIL (2): dosarul nu e confirmat"; exit 1; }
echo "$OUT" | grep -qi "error" || { echo "FAIL (2): scrierea prezentei dupa confirmare trebuia refuzata: $OUT"; exit 1; }
[ "$($PSQL -At -c "SELECT echipa FROM public.instruiri_prezenta WHERE proiect_id = $PID AND data = DATE '2027-05-04' AND employee_id = 9402")" = A ] || { echo "FAIL (2): prezenta s-a schimbat"; exit 1; }
echo "(2) prezenta vs confirmare in curs: B a asteptat si a fost refuzat, prezenta neschimbata, dosar confirmat: ok"
# (3) MUTANT: functia fara compararea amprentei — proba (1) trebuie sa PICE
MUT=$(echo "$ORIG" | python3 -c "
import sys,re
s=sys.stdin.read()
a=s.index('  IF v_real IS DISTINCT FROM p_amprenta THEN'); b=s.index('END IF;', a)+len('END IF;')
print(s[:a]+s[b:])")
echo "$MUT" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null
proba1 2027-05-05
if grep -q "prezenta s-a schimbat" "$T/a.out" || [ "$(cat $T/st)" != confirmat ]; then echo "FAIL (3): mutantul (fara comparare) NU a fost prins: $(cat $T/a.out) / $(cat $T/st)"; echo "$ORIG" | $PSQL -q >/dev/null; exit 1; fi
echo "(3) mutant (fara compararea amprentei): confirma gresit => proba (1) il prinde: ok"
echo "$ORIG" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null; ORIG=
$PSQL -q -c "GRANT EXECUTE ON FUNCTION public.fn_instruiri_confirma_zi(bigint,text,text) TO authenticated, service_role" >/dev/null
echo "OK 20270225a concurenta"
