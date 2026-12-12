#!/usr/bin/env bash
# Proba cu mai multe sesiuni pentru 20270226a — pe CLONA dispensabila, cu migrarea aplicata:
# (1) 12 sesiuni paralele revendica ACELASI dosar pentru trimitere: EXACT una primeste TRUE (nu se trimite de doua ori);
# (2) cursa „trimitere automata” vs „Trimite acum” (manual) pe acelasi dosar: EXACT una reuseste, cealalta e refuzata / FALSE;
# (3) 12 sesiuni paralele revendica aceeasi alerta (proiect / zi / tip): EXACT una primeste un id.
# Fixture-urile se creeaza intr-o singura tranzactie si se sterg DOAR daca le-a creat proba (precondiții: ID-uri libere, nicio alta sesiune activa); curatenia e verificata.
# Utilizare: PSQL="psql -X -w -h 127.0.0.1 -p 5434 -U postgres -d postgres" bash <acest fisier>
set -euo pipefail
: "${PSQL:?PSQL lipseste}"
B=f0000000-0000-4000-8000-0000000000b2
T=$(mktemp -d)
cleanup() {
  local rc=$?
  if [ "${CREATED:-0}" = 1 ]; then
    if [ "${MUTAT:-0}" = 1 ] && [ -n "${ORIG:-}" ]; then echo "$ORIG" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null || { echo "ATENTIE: functia reala NU s-a putut reface" >&2; rc=1; }; fi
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
nou() {   # $1 = data (marti 2027-05-18, EEST); dosar confirmat la 08:00, calea PDF valida
  $PSQL -At -c "INSERT INTO public.instruiri_zi (proiect_id, data, status, pdf_path, confirmat_de, confirmat_la) VALUES ($PID, DATE '$1', 'confirmat', '$PID/instruiri/$1/instruiri_$1_ab12cd.pdf', '$B', TIMESTAMPTZ '$1 08:00:00+03') RETURNING id" | head -1
}
# (1)
Z=$(nou 2027-05-18)
for i in $(seq 1 12); do ( $PSQL -At -c "SELECT public.fn_instruiri_trimitere_revendica($Z, TIMESTAMPTZ '2027-05-18 08:10:00+03')" > "$T/r$i.out" 2>&1 ) & done; wait
cat "$T"/r*.out | grep -qi "error" && { echo "FAIL (1): erori: $(cat $T/r*.out | head -3)"; exit 1; }
N=$(cat "$T"/r*.out | grep -c '^t$' || true)
[ "$N" = 1 ] || { echo "FAIL (1): $N sesiuni au primit TRUE (trebuia exact 1)"; exit 1; }
[ "$($PSQL -At -c "SELECT trimitere_stare FROM public.instruiri_zi WHERE id = $Z")" = in_curs ] || { echo "FAIL (1): stare"; exit 1; }
echo "(1) 12 revendicari paralele ale aceluiasi dosar: exact UNA a primit TRUE; stare in_curs: ok"
# (2) automat vs manual
Z2=$(nou 2027-05-19); rm -f "$T"/m*.out
( $PSQL -At -c "SELECT public.fn_instruiri_trimitere_revendica($Z2, TIMESTAMPTZ '2027-05-19 08:10:00+03')" > "$T/m_auto.out" 2>&1 ) &
for i in 1 2 3; do ( $PSQL -At -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT zi_id FROM public.fn_instruiri_trimite_manual_revendica($Z2, true); COMMIT;" > "$T/m_man$i.out" 2>&1 ) & done; wait
CASTIG=0
grep -q '^t$' "$T/m_auto.out" && CASTIG=$((CASTIG+1))
for i in 1 2 3; do grep -q "^$Z2\$" "$T/m_man$i.out" && CASTIG=$((CASTIG+1)); done
[ "$CASTIG" = 1 ] || { echo "FAIL (2): $CASTIG castigatori (trebuia exact 1): $(cat $T/m_*.out | tr '\n' ' ')"; exit 1; }
echo "(2) automat vs manual (1 + 3 sesiuni): exact UN castigator: ok"
# (3) alerta
$PSQL -q -c "DELETE FROM public.instruiri_alerte WHERE proiect_id = $PID"
for i in $(seq 1 12); do ( $PSQL -At -c "SELECT coalesce(public.fn_instruiri_alerta_revendica($PID, DATE '2027-05-20', '0830', TIMESTAMPTZ '2027-05-20 08:35:00+03')::text, 'null')" > "$T/a$i.out" 2>&1 ) & done; wait
cat "$T"/a*.out | grep -qi "error" && { echo "FAIL (3): erori: $(cat $T/a*.out | head -3)"; exit 1; }
N=$(cat "$T"/a*.out | grep -vc '^null$' || true)
[ "$N" = 1 ] && [ "$($PSQL -At -c "SELECT count(*) FROM public.instruiri_alerte WHERE proiect_id = $PID")" = 1 ] || { echo "FAIL (3): $N sesiuni au primit un id (trebuia exact 1)"; exit 1; }
echo "(3) 12 revendicari paralele ale aceleiasi alerte: exact UNA a primit un id, un singur rand: ok"
# (4) MUTANT: revendicarea fara conditia de stare lasa a doua revendicare sa reuseasca => proba (1) l-ar prinde (aici: verificare directa pe dosarul deja „in_curs”)
ORIG=$($PSQL -At -c "SELECT pg_get_functiondef('public.fn_instruiri_trimitere_revendica(bigint,timestamptz)'::regprocedure)")
MUT=$(echo "$ORIG" | python3 -c "import sys; print(sys.stdin.read().replace(\"AND z.trimitere_stare = 'netrimis'\", ''))")
[ "$MUT" != "$ORIG" ] || { echo "FAIL (4): mutantul nu s-a produs (textul functiei s-a schimbat?)"; exit 1; }
MUTAT=1
echo "$MUT" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null
R=$($PSQL -At -c "SELECT public.fn_instruiri_trimitere_revendica($Z, TIMESTAMPTZ '2027-05-18 08:10:00+03')")
echo "$ORIG" | $PSQL -v ON_ERROR_STOP=1 -q >/dev/null; MUTAT=0
$PSQL -q -c "GRANT EXECUTE ON FUNCTION public.fn_instruiri_trimitere_revendica(bigint, timestamptz) TO service_role; REVOKE ALL ON FUNCTION public.fn_instruiri_trimitere_revendica(bigint, timestamptz) FROM PUBLIC, anon, authenticated" >/dev/null
[ "$R" = t ] || { echo "FAIL (4): mutantul trebuia sa lase o a doua revendicare sa reuseasca (a dat $R)"; exit 1; }
[ "$($PSQL -At -c "SELECT public.fn_instruiri_trimitere_revendica($Z, TIMESTAMPTZ '2027-05-18 08:10:00+03')")" = f ] || { echo "FAIL (4): functia reala nu a fost refacuta"; exit 1; }
echo "(4) mutant (fara conditia de stare): a doua revendicare reuseste => proba il prinde; functia reala refacuta: ok"
echo "OK 20270226a concurenta"
