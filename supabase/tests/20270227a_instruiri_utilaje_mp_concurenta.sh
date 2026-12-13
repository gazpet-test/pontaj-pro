#!/usr/bin/env bash
# Proba cu mai multe sesiuni pentru 20270227a — pe CLONA dispensabila, cu migrarea aplicata. Doi MP (b pe P1, c pe P2, ambii cu drept DOAR pe proiectul lor) muta SIMULTAN acelasi utilaj
# (alocat initial pe P3 de owner) pe proiectele lor, amandoi cu aceeasi „alocare vazuta”. O sesiune de control tine lock-ul pe utilaj (FOR UPDATE) pana vede AMBELE sesiuni blocate pe el
# (pg_stat_activity; timeout care PICA explicit), apoi il elibereaza: EXACT una reuseste, cealalta primeste check_violation (23514), exista o singura alocare activa noua.
# (2) MUTANT: aceeasi cursa cu verificarea „alocarii vazute” scoasa din functie trebuie sa lase AMBELE sa reuseasca (proba detecteaza lipsa verificarii); functia reala se reface si se verifica.
# Fixture-urile: stergere DOAR a ce a creat proba (precondiții: ID-uri libere, nicio alta sesiune activa); curatenia e verificata.
# Utilizare: PSQL="psql -X -w -h 127.0.0.1 -p 5434 -U postgres -d postgres" bash <acest fisier>
set -euo pipefail
: "${PSQL:?PSQL lipseste}"
B=f0000000-0000-4000-8000-0000000000b8; C=f0000000-0000-4000-8000-0000000000c8; A=f0000000-0000-4000-8000-0000000000a8
T=$(mktemp -d)
FN="public.fn_instruiri_utilaj_aloca(bigint,integer,date,date,integer)"
cleanup() {
  local rc=$?
  if [ "${MUTAT:-0}" = 1 ] && [ -n "${ORIG:-}" ]; then
    echo "$ORIG" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null || { echo "ATENTIE: functia reala NU s-a putut reface" >&2; rc=1; }
    $PSQL -q -c "REVOKE ALL ON FUNCTION $FN FROM PUBLIC, anon, service_role; GRANT EXECUTE ON FUNCTION $FN TO authenticated" >/dev/null || rc=1
  fi
  if [ "${CREATED:-0}" = 1 ]; then
    $PSQL -At -c "SELECT pg_get_functiondef('$FN'::regprocedure) LIKE '%starea utilajului s-a schimbat%'" 2>/dev/null | grep -q '^t$' || { echo "ATENTIE: functia reala nu e in forma asteptata" >&2; rc=1; }
    $PSQL -v ON_ERROR_STOP=1 -q <<SQL || { echo "ATENTIE: tranzactia de curatenie a esuat" >&2; rc=1; }
BEGIN;
DELETE FROM public.logistica_alocari_jurnal WHERE active_id IN (SELECT id FROM public.logistica_active WHERE nr_inventar = 'UTC-CONC');
DELETE FROM public.logistica_alocari WHERE active_id IN (SELECT id FROM public.logistica_active WHERE nr_inventar = 'UTC-CONC');
DELETE FROM public.logistica_active WHERE nr_inventar = 'UTC-CONC';
DELETE FROM public.executie_acces_proiect WHERE profile_id IN ('$B', '$C');
DELETE FROM public.executie_proiecte WHERE cod_intern IN ('UTC-P1', 'UTC-P2', 'UTC-P3') OR site_id IN (SELECT id FROM public.sites WHERE name IN ('UTC site 1', 'UTC site 2', 'UTC site 3'));   -- un trigger pe sites creeaza si un proiect UTC_SITE_n
DELETE FROM public.sites WHERE name IN ('UTC site 1', 'UTC site 2', 'UTC site 3');
DELETE FROM public.profiles WHERE id IN ('$A', '$B', '$C');
DELETE FROM auth.users WHERE id IN ('$A', '$B', '$C');
DELETE FROM public.employees WHERE id IN (9801, 9802);
COMMIT;
SQL
    LEFT=$($PSQL -At -c "SELECT (SELECT count(*) FROM public.logistica_active WHERE nr_inventar = 'UTC-CONC') + (SELECT count(*) FROM public.executie_proiecte WHERE cod_intern LIKE 'UTC%') + (SELECT count(*) FROM public.sites WHERE name LIKE 'UTC site%') + (SELECT count(*) FROM auth.users WHERE id IN ('$A','$B','$C'))" 2>/dev/null || echo x)
    [ "$LEFT" = 0 ] || { echo "ATENTIE: raman obiecte ale probei ($LEFT)" >&2; rc=1; }
  fi
  rm -rf "$T"; exit $rc
}
trap cleanup EXIT
EXISTA=$($PSQL -At -c "SELECT (SELECT count(*) FROM public.employees WHERE id IN (9801, 9802)) + (SELECT count(*) FROM auth.users WHERE id IN ('$A','$B','$C')) + (SELECT count(*) FROM public.executie_proiecte WHERE cod_intern LIKE 'UTC%') + (SELECT count(*) FROM public.sites WHERE name LIKE 'UTC site%') + (SELECT count(*) FROM public.logistica_active WHERE nr_inventar = 'UTC-CONC')")
[ "$EXISTA" = 0 ] || { echo "REFUZ: exista deja obiecte cu ID-urile probei: nimic modificat"; exit 2; }
ACTIVE=$($PSQL -At -c "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND state <> 'idle'")
[ "$ACTIVE" = 0 ] || { echo "REFUZ: ruleaza alte sesiuni pe aceasta baza: nimic modificat"; exit 2; }
$PSQL -v ON_ERROR_STOP=1 -q <<SQL
BEGIN;
INSERT INTO public.employees (id, name, department, active) VALUES (9801, 'UTC MP1', 'X', true), (9802, 'UTC MP2', 'X', true);
INSERT INTO auth.users (id) VALUES ('$A'), ('$B'), ('$C');
INSERT INTO public.profiles (id, is_owner, employee_id, role, email) VALUES ('$A', true, NULL, 'teren', 'utc-o@t.test'), ('$B', false, 9801, 'teren', 'utc-b@t.test'), ('$C', false, 9802, 'teren', 'utc-c@t.test')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, email = EXCLUDED.email;
INSERT INTO public.sites (name) VALUES ('UTC site 1'), ('UTC site 2'), ('UTC site 3');
INSERT INTO public.executie_proiecte (cod_intern, nume, site_id) SELECT 'UTC-P' || right(name, 1), 'Conc ' || name, id FROM public.sites WHERE name LIKE 'UTC site %';
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) SELECT '$B', id, 'editor' FROM public.executie_proiecte WHERE cod_intern = 'UTC-P1';
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) SELECT '$C', id, 'editor' FROM public.executie_proiecte WHERE cod_intern = 'UTC-P2';
INSERT INTO public.logistica_active (stare, tip_proprietate, nr_inventar) VALUES ('Functional', 'inchiriat', 'UTC-CONC');
COMMIT;
SQL
CREATED=1
AID=$($PSQL -At -c "SELECT id FROM public.logistica_active WHERE nr_inventar = 'UTC-CONC'")
P1=$($PSQL -At -c "SELECT id FROM public.executie_proiecte WHERE cod_intern = 'UTC-P1'"); P2=$($PSQL -At -c "SELECT id FROM public.executie_proiecte WHERE cod_intern = 'UTC-P2'"); P3=$($PSQL -At -c "SELECT id FROM public.executie_proiecte WHERE cod_intern = 'UTC-P3'")
[ -n "$AID" ] && [ -n "$P1" ] && [ -n "$P2" ] && [ -n "$P3" ] || { echo "FAIL: fixture"; exit 1; }
D0=$($PSQL -At -c "SELECT (clock_timestamp() AT TIME ZONE 'Europe/Bucharest')::date")
INIT=$($PSQL -At -c "SET request.jwt.claim.sub = '$A'; SET ROLE authenticated; SELECT (public.fn_instruiri_utilaj_aloca($P3, $AID, DATE '$D0', DATE '$D0' + 60, NULL)->>'alocare_id')" | tail -1)
[ -n "$INIT" ] || { echo "FAIL: alocarea initiala a esuat"; exit 1; }
claim() { echo "SET request.jwt.claim.sub = '$1'; SET request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\"}'; SET ROLE authenticated;"; }

cursa() {   # cursa <eticheta>: B (P1) si C (P2) muta simultan, ambii cu vazuta = $INIT; lock tinut de control pana vede 2 sesiuni blocate
  rm -f "$T"/b.out "$T"/c.out
  ( $PSQL -v ON_ERROR_STOP=1 -q -c "BEGIN; SELECT 1 FROM public.logistica_active WHERE id = $AID FOR UPDATE;
      DO \$w\$ DECLARE gasit boolean := false; BEGIN FOR i IN 1..200 LOOP PERFORM pg_stat_clear_snapshot();
        IF (SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND state = 'active' AND query ILIKE '%fn_instruiri_utilaj_aloca%' AND pid <> pg_backend_pid()) >= 2 THEN gasit := true; EXIT; END IF;
        PERFORM pg_sleep(0.05); END LOOP; IF NOT gasit THEN RAISE EXCEPTION 'BARIERA_TIMEOUT: nu s-au blocat 2 sesiuni pe lock'; END IF; END \$w\$;
      COMMIT;" > "$T/holder.out" 2>&1 ) &
  local HP=$!
  for i in $(seq 1 100); do [ "$($PSQL -At -c "SELECT count(*) FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE l.locktype = 'relation' AND l.relation = 'public.logistica_active'::regclass AND l.mode = 'RowShareLock' AND l.granted AND a.query ILIKE '%FOR UPDATE%'")" -ge 1 ] && break; sleep 0.05; done
  ( $PSQL -v ON_ERROR_STOP=0 -At -c "$(claim $B) SELECT 'OK:' || (public.fn_instruiri_utilaj_aloca($P1, $AID, DATE '$D0' + 3, DATE '$D0' + 40, $INIT)->>'alocare_id')" > "$T/b.out" 2>&1 ) & PB=$!
  ( $PSQL -v ON_ERROR_STOP=0 -At -c "$(claim $C) SELECT 'OK:' || (public.fn_instruiri_utilaj_aloca($P2, $AID, DATE '$D0' + 3, DATE '$D0' + 40, $INIT)->>'alocare_id')" > "$T/c.out" 2>&1 ) & PC=$!
  wait $HP || { echo "FAIL: bariera: $(cat $T/holder.out)"; return 1; }
  grep -q BARIERA_TIMEOUT "$T/holder.out" && { echo "FAIL: bariera a expirat"; return 1; }
  wait $PB || true; wait $PC || true
}
cursa || exit 1
OKS=$(cat "$T"/b.out "$T"/c.out | grep -c '^OK:' || true)
STALE=$(cat "$T"/b.out "$T"/c.out | grep -c 'starea utilajului s-a schimbat' || true)
[ "$OKS" = 1 ] && [ "$STALE" = 1 ] || { echo "FAIL (1): $OKS reusite / $STALE refuzuri „stare schimbata” (trebuia 1 / 1): $(cat $T/b.out $T/c.out | tr '\n' ' ')"; exit 1; }
ACT=$($PSQL -At -c "SELECT count(*) FROM public.logistica_alocari WHERE active_id = $AID AND status = 'aprobata' AND data_start <= DATE '$D0' + 3 AND (data_end IS NULL OR data_end >= DATE '$D0' + 3) AND (data_finalizare IS NULL OR (data_finalizare AT TIME ZONE 'Europe/Bucharest')::date > DATE '$D0' + 3)")
[ "$ACT" = 1 ] || { echo "FAIL (1): $ACT alocari active la data mutarii (trebuia exact 1)"; exit 1; }
echo "(1) doua mutari simultane (lock tinut pana se blocheaza ambele): exact UNA reuseste, cealalta „starea s-a schimbat”, o singura alocare activa: ok"

# (2) MUTANT: fara verificarea „alocarii vazute”, ambele ar reusi (a doua inchide alocarea primeia): proba trebuie sa-l prinda
ORIG=$($PSQL -At -c "SELECT pg_get_functiondef('$FN'::regprocedure)")
MUT=$(echo "$ORIG" | python3 -c "import sys; print(sys.stdin.read().replace('IF p_alocare_vazuta IS DISTINCT FROM v_acoperitoare[1] THEN', 'IF false THEN'))")
[ "$MUT" != "$ORIG" ] || { echo "FAIL (2): mutantul nu s-a produs"; exit 1; }
MUTAT=1
echo "$MUT" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null
# starea de pornire a cursei mutantului: owner readuce utilajul pe P3 (determinist), apoi B si C il muta simultan, ambii cu vazuta = alocarea de pe P3
CUR=$($PSQL -At -c "SELECT id FROM public.logistica_alocari WHERE active_id = $AID AND status = 'aprobata' AND data_start <= DATE '$D0' + 8 AND (data_end IS NULL OR data_end >= DATE '$D0' + 8) AND (data_finalizare IS NULL OR (data_finalizare AT TIME ZONE 'Europe/Bucharest')::date > DATE '$D0' + 8)" | head -1)
INIT=$($PSQL -At -c "SET request.jwt.claim.sub = '$A'; SET ROLE authenticated; SELECT (public.fn_instruiri_utilaj_aloca($P3, $AID, DATE '$D0' + 8, DATE '$D0' + 60, $CUR)->>'alocare_id')" | tail -1)
[ -n "$INIT" ] || { echo "FAIL (2): readucerea pe P3 a esuat"; exit 1; }
D0=$($PSQL -At -c "SELECT DATE '$D0' + 5")
cursa || exit 1
M=$(cat "$T"/b.out "$T"/c.out | grep -c '^OK:' || true)
echo "$ORIG" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null; MUTAT=0
$PSQL -q -c "REVOKE ALL ON FUNCTION $FN FROM PUBLIC, anon, service_role; GRANT EXECUTE ON FUNCTION $FN TO authenticated" >/dev/null
[ "$M" = 2 ] || { echo "FAIL (2): mutantul (fara verificarea alocarii vazute) trebuia sa lase AMBELE mutari sa reuseasca; au reusit $M"; exit 1; }
$PSQL -At -c "SELECT pg_get_functiondef('$FN'::regprocedure) LIKE '%starea utilajului s-a schimbat%'" | grep -q '^t$' || { echo "FAIL (2): functia reala nu a fost refacuta"; exit 1; }
echo "(2) mutant (fara verificarea alocarii vazute), aceeasi cursa: ambele $M mutari reusesc => proba il prinde; functia reala refacuta si verificata: ok"
echo "OK 20270227a concurenta"
