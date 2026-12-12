#!/usr/bin/env bash
# Proba cu mai multe sesiuni pentru 20270224a (CLONA dispensabila, migrarile 20270223a + 20270224a aplicate):
# (1) acelasi token consumat de 8 sesiuni deodata → EXACT una primeste angajatul, restul NULL; (2) 12 invitatii cerute deodata pentru acelasi om → EXACT 5 reusesc (limita de 5 active),
# restul check_violation, fara deadlock; (3) doua confirmari simultane ale aceleiasi semnaturi in asteptare → una reuseste, cealalta „nu exista nicio semnatura in asteptare”,
# iar la final exista EXACT o semnatura activa; (4) revenirea refuza pe lock cat o invitatie e necomisa si pe date dupa comitere.
# Utilizare: PSQL="psql -X -w -h 127.0.0.1 -p 5434 -U supabase_admin -d postgres" bash <acest fisier> <fisier_revenire_impachetat.sql>
set -euo pipefail
: "${PSQL:?PSQL lipseste}"; REV="${1:?fisierul de revenire impachetat (cu garda runnerului)}"
OWN=f0000000-0000-4000-8000-0000000000ab
T=$(mktemp -d)
cleanup() { $PSQL -q -c "DELETE FROM public.hr_semnaturi_electronice WHERE employee_id = 9390; DELETE FROM public.instruiri_semnatura_invitatii WHERE employee_id = 9390; DELETE FROM public.instruiri_semnatura_incercari; DELETE FROM public.profiles WHERE id = '$OWN'; DELETE FROM auth.users WHERE id = '$OWN'; DELETE FROM public.employees WHERE id = 9390" >/dev/null 2>&1 || true; }
trap cleanup EXIT
$PSQL -v ON_ERROR_STOP=1 -q <<SQL
INSERT INTO auth.users (id) VALUES ('$OWN') ON CONFLICT DO NOTHING;
INSERT INTO public.profiles (id, is_owner, role) VALUES ('$OWN', true, 'teren') ON CONFLICT (id) DO UPDATE SET is_owner = true;
INSERT INTO public.employees (id, name, department, active) VALUES (9390, 'CONC SEMN', 'X', true);
SQL
CLAIM="SELECT set_config('request.jwt.claim.sub', '$OWN', true), set_config('request.jwt.claims', '{\"sub\":\"$OWN\",\"role\":\"authenticated\"}', true);"
RUN() { $PSQL -At -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM $1; COMMIT;" 2>&1 | grep -v -E "^(BEGIN|SET|COMMIT|t\||\s*\|)" || true; }

# (1) consum concurent al aceluiasi token
TOK=$($PSQL -At -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT (public.fn_instruiri_invitatie_creeaza(9390, 'telefon') ->> 'token'); COMMIT;" | grep -E '^[0-9a-f]{64}$' | head -1)
[ -n "$TOK" ] || { echo 'FAIL: tokenul nu s-a creat'; exit 1; }
H=$($PSQL -At -c "SELECT encode(sha256(convert_to('$TOK', 'UTF8')), 'hex')")
for k in 1 2 3 4 5 6 7 8; do ( $PSQL -At -c "SELECT coalesce(public.fn_instruiri_invitatie_consuma('$H')::text, 'null')" > "$T/c$k.txt" 2>&1 ) & done
wait
OK=$(cat "$T"/c*.txt | grep -c '^9390$' || true); NUL=$(cat "$T"/c*.txt | grep -c '^null$' || true)
[ "$OK" = 1 ] && [ "$NUL" = 7 ] || { echo "FAIL consum: primit=$OK null=$NUL"; cat "$T"/c*.txt; exit 1; }
echo "consum concurent: o singura folosire (1 primit, 7 refuzate): ok"
$PSQL -q -c "DELETE FROM public.instruiri_semnatura_invitatii WHERE employee_id = 9390"

# (2) limita de 5 invitatii active, 12 cereri deodata
for k in $(seq 1 12); do ( $PSQL -At -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT 'ok:' || (public.fn_instruiri_invitatie_creeaza(9390, 'tableta') ->> 'expira_la'); COMMIT;" > "$T/i$k.txt" 2>&1 ) & done
wait
A=$(cat "$T"/i*.txt | grep -c '^ok:' || true); R=$(cat "$T"/i*.txt | grep -c 'prea multe invitatii' || true); D=$(cat "$T"/i*.txt | grep -ci 'deadlock' || true)
ACT=$($PSQL -At -c "SELECT count(*) FROM public.instruiri_semnatura_invitatii WHERE employee_id = 9390 AND folosit_la IS NULL AND expira_la > now()")
[ "$A" = 5 ] && [ "$R" = 7 ] && [ "$D" = 0 ] && [ "$ACT" = 5 ] || { echo "FAIL limita: reusite=$A refuzate=$R deadlock=$D active=$ACT"; cat "$T"/i*.txt | head -5; exit 1; }
echo "12 cereri deodata: exact 5 invitatii active, 7 refuzate, fara deadlock: ok"

# (3) doua confirmari simultane
$PSQL -q -c "INSERT INTO public.hr_semnaturi_electronice (employee_id, fisier_path, fisier_nume, activ, observatii) VALUES (9390, '9390/veche.png', 'veche.png', true, 'HR'); SELECT public.fn_instruiri_semnatura_inregistreaza(9390, '9390/2026-12-14_abcdef12.png', 5000, 600, 200)" >/dev/null
for k in 1 2; do ( $PSQL -At -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT public.fn_instruiri_semnatura_confirma(9390); COMMIT;" > "$T/f$k.txt" 2>&1 ) & done
wait
OKC=$(cat "$T"/f*.txt | grep -vc 'ERROR' || true); ERR=$(cat "$T"/f*.txt | grep -c 'nu exista nicio semnatura in asteptare' || true); DL=$(cat "$T"/f*.txt | grep -ci 'deadlock' || true)
ACT=$($PSQL -At -c "SELECT count(*) FROM public.hr_semnaturi_electronice WHERE employee_id = 9390 AND activ AND deleted_at IS NULL")
[ "$ERR" = 1 ] && [ "$DL" = 0 ] && [ "$ACT" = 1 ] || { echo "FAIL confirmari: erori asteptate=$ERR deadlock=$DL active=$ACT"; cat "$T"/f*.txt; exit 1; }
echo "doua confirmari simultane: una reuseste, una refuzata, exact o semnatura activa, fara deadlock: ok"

# (4) revenirea vs. o invitatie necomisa si apoi comisa
( $PSQL -q -c "BEGIN; INSERT INTO public.instruiri_semnatura_incercari (motiv) VALUES ('alta'); SELECT pg_sleep(6); COMMIT;" ) &
sleep 2
if OUT=$($PSQL -v ON_ERROR_STOP=1 -f "$REV" 2>&1); then echo "FAIL: revenirea a trecut cu un rand necomis"; exit 1; fi
echo "$OUT" | grep -q "55P03\|could not obtain lock\|lock" || { echo "FAIL: refuz neasteptat: $OUT"; exit 1; }
echo "revenire refuzata pe lock cat jurnalul are o scriere necomisa: ok"
wait
if OUT=$($PSQL -v ON_ERROR_STOP=1 -f "$REV" 2>&1); then echo "FAIL: revenirea a trecut cu un rand comis"; exit 1; fi
echo "$OUT" | grep -q "jurnalul de incercari contine randuri" || { echo "FAIL: refuz neasteptat dupa comitere: $OUT"; exit 1; }
echo "revenire refuzata pe date dupa comitere: ok"
