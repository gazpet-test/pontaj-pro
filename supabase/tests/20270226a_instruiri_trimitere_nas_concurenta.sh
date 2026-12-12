#!/usr/bin/env bash
# Proba cu mai multe sesiuni pentru 20270226a — pe CLONA dispensabila, cu migrarea aplicata. BARIERA REALA: N sesiuni sunt pornite si BLOCATE pe un advisory lock partajat (verificat in pg_stat_activity),
# detinatorul lock-ului asteapta sa le VADA pe toate N blocate (timeout care PICA explicit) si abia apoi comite: toate N pornesc in acelasi moment. Codul de iesire al fiecarui lucrator se verifica.
# (1) 12 sesiuni revendica ACELASI dosar pentru trimitere: EXACT una primeste randul (zero randuri = nu a revendicat);
# (2) cursa „trimitere automata” (1 sesiune) vs „Trimite acum” (3 sesiuni, authenticated) pe acelasi dosar: EXACT un castigator;
# (3) 12 sesiuni revendica aceeasi alerta (proiect / zi / tip): EXACT una primeste un id, un singur rand;
# (4) MUTANT: aceeasi cursa (1) cu revendicarea FARA conditia de stare trebuie sa dea MAI MULTE TRUE (proba detecteaza lipsa conditiei); apoi functia reala se reface si se VERIFICA.
# Fixture-urile: o singura tranzactie, sterse DOAR daca le-a creat proba (precondiții: ID-uri libere, nicio alta sesiune activa); curatenia e verificata.
# Utilizare: PSQL="psql -X -w -h 127.0.0.1 -p 5434 -U postgres -d postgres" bash <acest fisier>
set -euo pipefail
: "${PSQL:?PSQL lipseste}"
B=f0000000-0000-4000-8000-0000000000b2
BAR=777001
T=$(mktemp -d)
cleanup() {
  local rc=$?
  if [ "${CREATED:-0}" = 1 ]; then
    if [ "${MUTAT:-0}" = 1 ] && [ -n "${ORIG:-}" ]; then
      echo "$ORIG" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null || { echo "ATENTIE: functia reala NU s-a putut reface" >&2; rc=1; }
      $PSQL -q -c "GRANT EXECUTE ON FUNCTION public.fn_instruiri_trimitere_revendica(bigint, timestamptz) TO service_role; REVOKE ALL ON FUNCTION public.fn_instruiri_trimitere_revendica(bigint, timestamptz) FROM PUBLIC, anon, authenticated" >/dev/null || rc=1
    fi
    $PSQL -At -c "SELECT pg_get_functiondef('public.fn_instruiri_trimitere_revendica(bigint,timestamptz)'::regprocedure) LIKE '%trimitere_stare = ''netrimis''%'" 2>/dev/null | grep -q '^t$' || { echo "ATENTIE: functia de revendicare NU are conditia de stare (mutant ramas instalat?)" >&2; rc=1; }
    $PSQL -v ON_ERROR_STOP=1 -q <<SQL || { echo "ATENTIE: tranzactia de curatenie a esuat" >&2; rc=1; }
BEGIN;
DELETE FROM public.instruiri_alerte WHERE proiect_id IN (SELECT id FROM public.executie_proiecte WHERE cod_intern = 'TRC-P');
DELETE FROM public.instruiri_zi WHERE proiect_id IN (SELECT id FROM public.executie_proiecte WHERE cod_intern = 'TRC-P');
DELETE FROM public.instruiri_proiect_setari WHERE proiect_id IN (SELECT id FROM public.executie_proiecte WHERE cod_intern = 'TRC-P');
DELETE FROM public.executie_acces_proiect WHERE profile_id = '$B';
DELETE FROM public.executie_proiecte WHERE cod_intern = 'TRC-P';
DELETE FROM public.profiles WHERE id = '$B';
DELETE FROM auth.users WHERE id = '$B';
DELETE FROM public.employees WHERE id IN (9601, 9602);
COMMIT;
SQL
    REST=$($PSQL -At -c "SELECT (SELECT count(*) FROM public.employees WHERE id IN (9601, 9602)) + (SELECT count(*) FROM auth.users WHERE id = '$B') + (SELECT count(*) FROM public.profiles WHERE id = '$B') + (SELECT count(*) FROM public.executie_proiecte WHERE cod_intern = 'TRC-P')" 2>/dev/null || echo "?")
    [ "$REST" = 0 ] || { echo "ATENTIE: dupa curatenie raman $REST obiecte ale probei" >&2; rc=1; }
  fi
  rm -rf "$T"; exit $rc
}
trap cleanup EXIT
EXISTA=$($PSQL -At -c "SELECT (SELECT count(*) FROM public.employees WHERE id IN (9601, 9602)) + (SELECT count(*) FROM auth.users WHERE id = '$B') + (SELECT count(*) FROM public.profiles WHERE id = '$B') + (SELECT count(*) FROM public.executie_proiecte WHERE cod_intern = 'TRC-P')")
[ "$EXISTA" = 0 ] || { echo "REFUZ: exista deja obiecte cu ID-urile probei: nimic modificat"; exit 2; }
ACTIVE=$($PSQL -At -c "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND state <> 'idle'")
[ "$ACTIVE" = 0 ] || { echo "REFUZ: ruleaza alte sesiuni pe aceasta baza: nimic modificat"; exit 2; }
$PSQL -v ON_ERROR_STOP=1 -q <<SQL
BEGIN;
INSERT INTO auth.users (id) VALUES ('$B');
INSERT INTO public.employees (id, name, department) VALUES (9601, 'TRC MP', 'X'), (9602, 'TRC SEF', 'X');
INSERT INTO public.profiles (id, is_owner, employee_id, role, email) VALUES ('$B', true, 9601, 'teren', 'mp@trc.test') ON CONFLICT (id) DO UPDATE SET is_owner = true, employee_id = 9601, email = 'mp@trc.test';
INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id, sef_santier_employee_id) VALUES ('TRC-P', 'Trimitere concurenta', 9601, 9602);
INSERT INTO public.instruiri_proiect_setari (proiect_id, instruiri_active) SELECT id, true FROM public.executie_proiecte WHERE cod_intern = 'TRC-P';
COMMIT;
SQL
CREATED=1
PID=$($PSQL -At -c "SELECT id FROM public.executie_proiecte WHERE cod_intern = 'TRC-P'"); [ -n "$PID" ] || { echo "FAIL: proiect"; exit 1; }
CLAIM="SELECT set_config('request.jwt.claim.sub', '$B', true), set_config('request.jwt.claims', '{\"sub\":\"$B\",\"role\":\"authenticated\"}', true);"
nou() { $PSQL -At -c "INSERT INTO public.instruiri_zi (proiect_id, data, status, pdf_path, confirmat_de, confirmat_la) VALUES ($PID, DATE '$1', 'confirmat', '$PID/instruiri/$1/instruiri_$1_ab12cd.pdf', '$B', TIMESTAMPTZ '$1 08:00:00+03') RETURNING id" | head -1; }

# cursa N CMD [AUTH] — N sesiuni blocate pe bariera, eliberate simultan; rezultatele in $T/c<i>.out; esec explicit daca bariera expira sau un lucrator iese cu eroare
cursa() {
  local N=$1 CMD=$2 AUTH=${3:-0} i pids=() rc=0
  rm -f "$T"/c*.out
  ( $PSQL -v ON_ERROR_STOP=1 -q -c "BEGIN; SELECT pg_advisory_xact_lock($BAR);
      DO \$w\$ DECLARE gasit boolean := false; BEGIN FOR i IN 1..200 LOOP
        PERFORM pg_stat_clear_snapshot();
        IF (SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND wait_event = 'advisory' AND state = 'active' AND query ILIKE '%pg_advisory_lock_shared($BAR)%' AND pid <> pg_backend_pid()) >= $N THEN gasit := true; EXIT; END IF;
        PERFORM pg_sleep(0.05); END LOOP;
        IF NOT gasit THEN RAISE EXCEPTION 'BARIERA_TIMEOUT: nu s-au blocat $N sesiuni pe bariera'; END IF; END \$w\$;
      COMMIT;" > "$T/holder.out" 2>&1 ) &
  local HP=$!
  for i in $(seq 1 100); do [ "$($PSQL -At -c "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND objid = $BAR AND granted")" -ge 1 ] && break; sleep 0.05; done
  [ "$($PSQL -At -c "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND objid = $BAR AND granted")" -ge 1 ] || { echo "FAIL: detinatorul barierei nu a pornit"; return 1; }
  for i in $(seq 1 $N); do
    if [ "$AUTH" = 1 ]; then ( $PSQL -v ON_ERROR_STOP=1 -At -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT pg_advisory_lock_shared($BAR); $CMD; COMMIT;" > "$T/c$i.out" 2>&1 ) &
    else ( $PSQL -v ON_ERROR_STOP=1 -At -c "SELECT pg_advisory_lock_shared($BAR); $CMD;" > "$T/c$i.out" 2>&1 ) & fi
    pids+=($!)
  done
  wait $HP || { echo "FAIL: bariera: $(cat $T/holder.out)"; return 1; }
  grep -q BARIERA_TIMEOUT "$T/holder.out" && { echo "FAIL: bariera a expirat"; return 1; }
  for p in "${pids[@]}"; do wait $p || rc=1; done
  return $rc
}
ies() { cat "$T"/c*.out | grep -v '^$' || true; }   # liniile cu rezultat (fara linia goala a lock-ului void)

# (1) 12 revendicari ale aceluiasi dosar
Z=$(nou 2027-05-18)
CMD1="SELECT zi_id FROM public.fn_instruiri_trimitere_revendica($Z, TIMESTAMPTZ '2027-05-18 08:10:00+03')"
cursa 12 "$CMD1" || { echo "FAIL (1): $(ies | head -3)"; exit 1; }
N=$(ies | grep -c "^$Z\$" || true)
[ "$N" = 1 ] || { echo "FAIL (1): $N sesiuni au primit randul (trebuia exact 1): $(ies | tr '\n' ' ')"; exit 1; }
[ "$($PSQL -At -c "SELECT trimitere_stare FROM public.instruiri_zi WHERE id = $Z")" = in_curs ] || { echo "FAIL (1): stare"; exit 1; }
echo "(1) 12 revendicari simultane (bariera): exact UNA a primit TRUE; stare in_curs: ok"
# (2) automat (1) vs manual (3, authenticated)
Z2=$(nou 2027-05-19)
rm -f "$T"/c*.out
( $PSQL -v ON_ERROR_STOP=1 -q -c "BEGIN; SELECT pg_advisory_xact_lock($BAR);
    DO \$w\$ DECLARE gasit boolean := false; BEGIN FOR i IN 1..200 LOOP
      PERFORM pg_stat_clear_snapshot();
      IF (SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND wait_event = 'advisory' AND state = 'active' AND query ILIKE '%pg_advisory_lock_shared($BAR)%' AND pid <> pg_backend_pid()) >= 4 THEN gasit := true; EXIT; END IF;
      PERFORM pg_sleep(0.05); END LOOP;
      IF NOT gasit THEN RAISE EXCEPTION 'BARIERA_TIMEOUT: nu s-au blocat 4 sesiuni'; END IF; END \$w\$;
    COMMIT;" > "$T/holder.out" 2>&1 ) &
HP=$!
for i in $(seq 1 100); do [ "$($PSQL -At -c "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND objid = $BAR AND granted")" -ge 1 ] && break; sleep 0.05; done
pids=()
( $PSQL -v ON_ERROR_STOP=1 -At -c "SELECT pg_advisory_lock_shared($BAR); SELECT zi_id FROM public.fn_instruiri_trimitere_revendica($Z2, TIMESTAMPTZ '2027-05-19 08:10:00+03')" > "$T/c0.out" 2>&1 ) & pids+=($!)
for i in 1 2 3; do ( $PSQL -v ON_ERROR_STOP=1 -At -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT pg_advisory_lock_shared($BAR); SELECT zi_id FROM public.fn_instruiri_trimite_manual_revendica($Z2, true); COMMIT;" > "$T/c$i.out" 2>&1 ) & pids+=($!); done
wait $HP || { echo "FAIL (2): bariera: $(cat $T/holder.out)"; exit 1; }
for p in "${pids[@]}"; do wait $p || true; done   # refuzurile (check_violation) ies cu cod != 0: se judeca dupa continut
grep -qi 'error' "$T/c0.out" && { echo "FAIL (2): automatul a dat eroare: $(cat $T/c0.out)"; exit 1; }
AUTO=0; grep -q "^$Z2\$" "$T/c0.out" && AUTO=1
CASTIG=$AUTO
for i in 1 2 3; do grep -q "^$Z2\$" "$T/c$i.out" && CASTIG=$((CASTIG+1)); done
REFUZ=0; for i in 1 2 3; do grep -q "dosarul nu e confirmat sau trimiterea e deja in curs" "$T/c$i.out" && REFUZ=$((REFUZ+1)); done
[ "$CASTIG" = 1 ] || { echo "FAIL (2): $CASTIG castigatori (trebuia exact 1): $(cat $T/c*.out | tr '\n' ' ')"; exit 1; }
if [ "$AUTO" = 1 ]; then [ "$REFUZ" = 3 ] || { echo "FAIL (2): automatul a castigat, dar cele 3 manuale nu au fost refuzate cu motivul exact ($REFUZ)"; exit 1; }
else [ "$REFUZ" = 2 ] || { echo "FAIL (2): un manual a castigat; trebuiau 2 refuzuri exacte + automat fara rand ($REFUZ)"; exit 1; }; fi
echo "(2) automat vs manual (1 + 3, bariera): exact UN castigator, ceilalti refuzati cu motivul exact: ok"
# (3) alerta
$PSQL -q -c "DELETE FROM public.instruiri_alerte WHERE proiect_id = $PID"
cursa 12 "SELECT coalesce(public.fn_instruiri_alerta_revendica($PID, DATE '2027-05-20', '0830', TIMESTAMPTZ '2027-05-20 08:35:00+03')::text, 'null')" || { echo "FAIL (3): $(ies | head -3)"; exit 1; }
N=$(ies | grep -vc '^null$' || true)
[ "$N" = 1 ] && [ "$($PSQL -At -c "SELECT count(*) FROM public.instruiri_alerte WHERE proiect_id = $PID")" = 1 ] || { echo "FAIL (3): $N sesiuni au primit un id (trebuia exact 1)"; exit 1; }
echo "(3) 12 revendicari simultane ale aceleiasi alerte: exact UNA a primit un id, un singur rand: ok"
# (4) MUTANT in cursa reala
ORIG=$($PSQL -At -c "SELECT pg_get_functiondef('public.fn_instruiri_trimitere_revendica(bigint,timestamptz)'::regprocedure)")
MUT=$(echo "$ORIG" | python3 -c "import sys; print(sys.stdin.read().replace(\"AND z.trimitere_stare = 'netrimis'\", ''))")
[ "$MUT" != "$ORIG" ] || { echo "FAIL (4): mutantul nu s-a produs"; exit 1; }
MUTAT=1
echo "$MUT" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null
Z4=$(nou 2027-05-21)
cursa 12 "SELECT zi_id FROM public.fn_instruiri_trimitere_revendica($Z4, TIMESTAMPTZ '2027-05-21 08:10:00+03')" || { echo "FAIL (4): $(ies | head -3)"; exit 1; }
M=$(ies | grep -c "^$Z4\$" || true)
echo "$ORIG" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null; MUTAT=0
$PSQL -q -c "GRANT EXECUTE ON FUNCTION public.fn_instruiri_trimitere_revendica(bigint, timestamptz) TO service_role; REVOKE ALL ON FUNCTION public.fn_instruiri_trimitere_revendica(bigint, timestamptz) FROM PUBLIC, anon, authenticated" >/dev/null
[ "$M" -gt 1 ] || { echo "FAIL (4): mutantul (fara conditia de stare) trebuia sa dea mai multe TRUE in cursa; a dat $M"; exit 1; }
$PSQL -At -c "SELECT pg_get_functiondef('public.fn_instruiri_trimitere_revendica(bigint,timestamptz)'::regprocedure) LIKE '%trimitere_stare = ''netrimis''%'" | grep -q '^t$' || { echo "FAIL (4): functia reala nu a fost refacuta"; exit 1; }
echo "(4) mutant (fara conditia de stare), aceeasi cursa cu 12 sesiuni: $M TRUE (>1) => proba il prinde; functia reala refacuta si verificata: ok"
echo "OK 20270226a concurenta"
