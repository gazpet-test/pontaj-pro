#!/usr/bin/env bash
# Proba cu mai multe sesiuni pentru 20270227b — pe CLONA dispensabila, cu 20270227a + 20270227b aplicate. BARIERA REALA: N sesiuni sunt pornite si BLOCATE pe lock-ul utilajului (FOR UPDATE tinut de o sesiune de control,
# verificat in pg_stat_activity; timeout care PICA explicit), apoi eliberate deodata. (1) 8 sesiuni „anuleaza” ACEEASI alocare: EXACT una reuseste, 7 primesc check_violation (23514), o singura intrare in jurnal.
# (2) 6 sesiuni „inchide” aceeasi alocare: EXACT una reuseste. (3) MUTANT: „anuleaza” fara verificarea de stare => toate 8 reusesc (proba il prinde); functia reala se reface si se verifica.
# Fixture-urile: stergere DOAR a ce a creat proba (precondiții: ID-uri libere, nicio alta sesiune activa); curatenia e verificata.
# Utilizare: PSQL="psql -X -w -h 127.0.0.1 -p 5434 -U postgres -d postgres" bash <acest fisier>
set -euo pipefail
: "${PSQL:?PSQL lipseste}"
O=f0000000-0000-4000-8000-0000000000a6
T=$(mktemp -d)
FN="public.fn_logistica_alocari_anuleaza(integer,text)"
cleanup() {
  local rc=$?
  if [ "${MUTAT:-0}" = 1 ] && [ -n "${ORIG:-}" ]; then
    echo "$ORIG" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null || { echo "ATENTIE: functia reala NU s-a putut reface" >&2; rc=1; }
    $PSQL -q -c "REVOKE ALL ON FUNCTION $FN FROM PUBLIC, anon, service_role; GRANT EXECUTE ON FUNCTION $FN TO authenticated" >/dev/null || rc=1
  fi
  if [ "${CREATED:-0}" = 1 ]; then
    $PSQL -At -c "SELECT pg_get_functiondef('$FN'::regprocedure) LIKE '%alocarea nu e aprobata sau e deja inchisa%'" 2>/dev/null | grep -q '^t$' || { echo "ATENTIE: functia reala nu e in forma asteptata" >&2; rc=1; }
    $PSQL -v ON_ERROR_STOP=1 -q <<SQL || { echo "ATENTIE: tranzactia de curatenie a esuat" >&2; rc=1; }
BEGIN;
DELETE FROM public.logistica_alocari_jurnal WHERE active_id IN (SELECT id FROM public.logistica_active WHERE nr_inventar = 'LGC-CONC');
DELETE FROM public.logistica_alocari WHERE active_id IN (SELECT id FROM public.logistica_active WHERE nr_inventar = 'LGC-CONC');
DELETE FROM public.logistica_active WHERE nr_inventar = 'LGC-CONC';
DELETE FROM public.executie_proiecte WHERE site_id IN (SELECT id FROM public.sites WHERE name = 'LGC site');
DELETE FROM public.sites WHERE name = 'LGC site';
DELETE FROM public.profiles WHERE id = '$O';
DELETE FROM auth.users WHERE id = '$O';
COMMIT;
SQL
    LEFT=$($PSQL -At -c "SELECT (SELECT count(*) FROM public.logistica_active WHERE nr_inventar = 'LGC-CONC') + (SELECT count(*) FROM public.sites WHERE name = 'LGC site') + (SELECT count(*) FROM auth.users WHERE id = '$O')" 2>/dev/null || echo x)
    [ "$LEFT" = 0 ] || { echo "ATENTIE: raman obiecte ale probei ($LEFT)" >&2; rc=1; }
  fi
  rm -rf "$T"; exit $rc
}
trap cleanup EXIT
EXISTA=$($PSQL -At -c "SELECT (SELECT count(*) FROM auth.users WHERE id = '$O') + (SELECT count(*) FROM public.sites WHERE name = 'LGC site') + (SELECT count(*) FROM public.logistica_active WHERE nr_inventar = 'LGC-CONC')")
[ "$EXISTA" = 0 ] || { echo "REFUZ: exista deja obiecte cu ID-urile probei: nimic modificat"; exit 2; }
ACTIVE=$($PSQL -At -c "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND state <> 'idle'")
[ "$ACTIVE" = 0 ] || { echo "REFUZ: ruleaza alte sesiuni pe aceasta baza: nimic modificat"; exit 2; }
$PSQL -v ON_ERROR_STOP=1 -q <<SQL
BEGIN;
INSERT INTO auth.users (id) VALUES ('$O');
INSERT INTO public.profiles (id, is_owner, role, email) VALUES ('$O', true, 'teren', 'lgc-o@t.test') ON CONFLICT (id) DO UPDATE SET is_owner = true, email = 'lgc-o@t.test';
INSERT INTO public.sites (name) VALUES ('LGC site');
INSERT INTO public.logistica_active (stare, tip_proprietate, nr_inventar) VALUES ('Functional', 'inchiriat', 'LGC-CONC');
COMMIT;
SQL
CREATED=1
AID=$($PSQL -At -c "SELECT id FROM public.logistica_active WHERE nr_inventar = 'LGC-CONC'"); SID=$($PSQL -At -c "SELECT id FROM public.sites WHERE name = 'LGC site'")
[ -n "$AID" ] && [ -n "$SID" ] || { echo "FAIL: fixture"; exit 1; }
D0=$($PSQL -At -c "SELECT (clock_timestamp() AT TIME ZONE 'Europe/Bucharest')::date")
claim() { echo "SET request.jwt.claim.sub = '$O'; SET ROLE authenticated;"; }
nou() { $PSQL -At -c "INSERT INTO public.logistica_alocari (active_id, site_id, status, data_start, data_end) VALUES ($AID, $SID, 'aprobata', DATE '$D0' + $1, DATE '$D0' + $2) RETURNING id" | head -1; }

cursa() {   # cursa <N> <CMD>: N sesiuni blocate pe lock-ul utilajului (FOR UPDATE tinut de control), eliberate simultan
  local N=$1 CMD=$2 i pids=() rc=0
  rm -f "$T"/c*.out
  ( $PSQL -v ON_ERROR_STOP=1 -q -c "BEGIN; SELECT 1 FROM public.logistica_active WHERE id = $AID FOR UPDATE;
      DO \$w\$ DECLARE gasit boolean := false; BEGIN FOR i IN 1..200 LOOP PERFORM pg_stat_clear_snapshot();
        IF (SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND state = 'active' AND query ILIKE '%fn_logistica_alocari_%' AND pid <> pg_backend_pid()) >= $N THEN gasit := true; EXIT; END IF;
        PERFORM pg_sleep(0.05); END LOOP; IF NOT gasit THEN RAISE EXCEPTION 'BARIERA_TIMEOUT: nu s-au blocat $N sesiuni pe lock'; END IF; END \$w\$;
      COMMIT;" > "$T/holder.out" 2>&1 ) &
  local HP=$!
  for i in $(seq 1 100); do [ "$($PSQL -At -c "SELECT count(*) FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE l.locktype = 'relation' AND l.relation = 'public.logistica_active'::regclass AND l.mode = 'RowShareLock' AND l.granted AND a.query ILIKE '%FOR UPDATE%'")" -ge 1 ] && break; sleep 0.05; done
  for i in $(seq 1 $N); do ( $PSQL -v ON_ERROR_STOP=0 -At -c "$(claim) $CMD" > "$T/c$i.out" 2>&1 ) & pids+=($!); done
  wait $HP || { echo "FAIL: bariera: $(cat $T/holder.out)"; return 1; }
  grep -q BARIERA_TIMEOUT "$T/holder.out" && { echo "FAIL: bariera a expirat"; return 1; }
  for p in "${pids[@]}"; do wait $p || true; done
}
# (1) 8 anulari ale aceleiasi alocari (nu a inceput: start d0+5)
Z1=$(nou 5 20)
cursa 8 "SELECT 'OK:' || (public.fn_logistica_alocari_anuleaza($Z1, 'anulare simultana')->>'alocare_id')" || exit 1
OKS=$(cat "$T"/c*.out | grep -c '^OK:' || true); REF=$(cat "$T"/c*.out | grep -c 'alocarea nu e aprobata sau e deja inchisa' || true)
J=$($PSQL -At -c "SELECT count(*) FROM public.logistica_alocari_jurnal WHERE alocare_id = $Z1 AND actiune = 'anuleaza'")
[ "$OKS" = 1 ] && [ "$REF" = 7 ] && [ "$J" = 1 ] || { echo "FAIL (1): $OKS reusite / $REF refuzuri / $J intrari jurnal (trebuia 1 / 7 / 1): $(cat $T/c*.out | tr '\n' ' ' | cut -c1-300)"; exit 1; }
echo "(1) 8 anulari simultane ale aceleiasi alocari (lock tinut pana se blocheaza toate): exact UNA reuseste, 7 refuzate, o singura intrare in jurnal: ok"
# (2) 6 inchideri ale aceleiasi alocari (a inceput: start d0-5, sfarsit d0+20; inchidere la d0+3)
Z2=$(nou -5 20)
cursa 6 "SELECT 'OK:' || (public.fn_logistica_alocari_inchide($Z2, DATE '$D0' + 3)->>'alocare_id')" || exit 1
OKS=$(cat "$T"/c*.out | grep -c '^OK:' || true)
[ "$OKS" = 1 ] || { echo "FAIL (2): $OKS reusite (trebuia exact 1): $(cat $T/c*.out | tr '\n' ' ' | cut -c1-300)"; exit 1; }
echo "(2) 6 inchideri simultane ale aceleiasi alocari: exact UNA reuseste: ok"
# (3) MUTANT: anularea fara verificarea de stare => toate 8 reusesc (proba il prinde)
ORIG=$($PSQL -At -c "SELECT pg_get_functiondef('$FN'::regprocedure)")
MUT=$(echo "$ORIG" | python3 -c "import sys; print(sys.stdin.read().replace(\"IF r.status <> 'aprobata' OR r.data_finalizare IS NOT NULL THEN\", 'IF false THEN'))")
[ "$MUT" != "$ORIG" ] || { echo "FAIL (3): mutantul nu s-a produs"; exit 1; }
MUTAT=1
echo "$MUT" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null
Z3=$(nou 6 20)
cursa 8 "SELECT 'OK:' || (public.fn_logistica_alocari_anuleaza($Z3, 'anulare simultana')->>'alocare_id')" || exit 1
M=$(cat "$T"/c*.out | grep -c '^OK:' || true)
echo "$ORIG" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null; MUTAT=0
$PSQL -q -c "REVOKE ALL ON FUNCTION $FN FROM PUBLIC, anon, service_role; GRANT EXECUTE ON FUNCTION $FN TO authenticated" >/dev/null
[ "$M" -gt 1 ] || { echo "FAIL (3): mutantul (fara verificarea de stare) trebuia sa lase MAI MULTE anulari sa reuseasca; au reusit $M"; exit 1; }
$PSQL -At -c "SELECT pg_get_functiondef('$FN'::regprocedure) LIKE '%alocarea nu e aprobata sau e deja inchisa%'" | grep -q '^t$' || { echo "FAIL (3): functia reala nu a fost refacuta"; exit 1; }
echo "(3) mutant (fara verificarea de stare), aceeasi cursa: $M anulari reusesc (>1) => proba il prinde; functia reala refacuta si verificata: ok"
echo "OK 20270227b concurenta"
