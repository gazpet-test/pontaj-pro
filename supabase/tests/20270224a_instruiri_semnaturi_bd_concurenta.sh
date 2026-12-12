#!/usr/bin/env bash
# Proba cu mai multe sesiuni pentru 20270224a (CLONA dispensabila, migrarile 20270223a + 20270224a aplicate):
# (1) acelasi token DEPUS de 8 sesiuni deodata → EXACT una primeste un id de semnatura, restul NULL; un singur rand „asteptare”; tokenul consumat o singura data;
# (2) 12 invitatii cerute deodata pentru acelasi om → EXACT 5 reusesc (limita de 5 active), restul check_violation, fara deadlock;
# (3) doua confirmari simultane ale ACELUIASI rand in asteptare → una reuseste, cealalta check_violation, EXACT o semnatura activa, fara deadlock;
# (4) confirmare vs. depunere simultana a unei semnaturi noi (alt token) → fie confirma pe cea veche inainte, fie refuza (inlocuita): niciodata o semnatura necunoscuta activata;
# (5) 45 de admiteri deodata pe acelasi IP → EXACT 30 admise (limita atomica), 15 refuzate, fara randuri peste limita; (5b) limita GLOBALA: 290 de randuri recente + 40 de cereri deodata de pe IP-uri DIFERITE → EXACT 10 admise;
# (6) revenirea refuza pe lock cat o semnatura in asteptare e necomisa si pe date dupa comitere.
# Utilizare: PSQL="psql -X -w -h 127.0.0.1 -p 5434 -U supabase_admin -d postgres" bash <acest fisier> <fisier_revenire_impachetat.sql>
set -euo pipefail
: "${PSQL:?PSQL lipseste}"; REV="${1:?fisierul de revenire impachetat (cu garda runnerului)}"
OWN=f0000000-0000-4000-8000-0000000000ab
T=$(mktemp -d)
cleanup() { $PSQL -q -c "DELETE FROM public.hr_semnaturi_electronice WHERE employee_id = 9390; DELETE FROM public.instruiri_semnatura_asteptare WHERE employee_id = 9390; DELETE FROM public.instruiri_semnatura_invitatii WHERE employee_id = 9390; DELETE FROM public.instruiri_semnatura_incercari; DELETE FROM public.profiles WHERE id = '$OWN'; DELETE FROM auth.users WHERE id = '$OWN'; DELETE FROM public.employees WHERE id = 9390" >/dev/null 2>&1 || true; }
trap cleanup EXIT
$PSQL -v ON_ERROR_STOP=1 -q <<SQL
INSERT INTO auth.users (id) VALUES ('$OWN') ON CONFLICT DO NOTHING;
INSERT INTO public.profiles (id, is_owner, role) VALUES ('$OWN', true, 'teren') ON CONFLICT (id) DO UPDATE SET is_owner = true;
INSERT INTO public.employees (id, name, department, active) VALUES (9390, 'CONC SEMN', 'X', true);
SQL
CLAIM="SELECT set_config('request.jwt.claim.sub', '$OWN', true), set_config('request.jwt.claims', '{\"sub\":\"$OWN\",\"role\":\"authenticated\"}', true);"
BARIERA() { $PSQL -q -c "SELECT pg_advisory_lock(7770024); SELECT pg_sleep(${1:-2}); SELECT pg_advisory_unlock(7770024)" >/dev/null 2>&1 & BAR_PID=$!; sleep 0.6; }   # coordonatorul tine lock-ul; muncitorii asteapta la bariera si pornesc DEODATA
PRE_BAR="SELECT pg_advisory_lock_shared(7770024); SELECT pg_advisory_unlock_shared(7770024);"
ASTEAPTA() { local rc=0; for pid in "$@"; do wait "$pid" || true; done; wait "$BAR_PID" 2>/dev/null || true; }   # fiecare PID in parte
RUN() { $PSQL -At -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM $1; COMMIT;" 2>&1 | grep -v -E "^(BEGIN|SET|COMMIT|t\||\s*\|)" || true; }

# (1) depunere concurenta cu acelasi token
mk() { $PSQL -At -q -c "BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT (public.fn_instruiri_invitatie_creeaza(9390, 'telefon') ->> 'token'); COMMIT;" | grep -E '^[0-9a-f]{64}$' | head -1; }
hsh() { $PSQL -At -c "SELECT encode(sha256(convert_to('$1', 'UTF8')), 'hex')"; }
TOK=$(mk); [ -n "$TOK" ] || { echo 'FAIL: tokenul nu s-a creat'; exit 1; }; H=$(hsh "$TOK")
BARIERA 2; PIDS=()
for k in 1 2 3 4 5 6 7 8; do ( $PSQL -At -c "$PRE_BAR SELECT coalesce(public.fn_instruiri_semnatura_depune('$H', '9390/2026-12-14_abcdef0$k.png', 5000, 600, 200)::text, 'null')" > "$T/c$k.txt" 2>&1 ) & PIDS+=($!); done
ASTEAPTA "${PIDS[@]}"
OK=$(cat "$T"/c*.txt | grep -cE '^[0-9]+$' || true); NUL=$(cat "$T"/c*.txt | grep -c '^null$' || true); PEND=$($PSQL -At -c "SELECT count(*) FROM public.instruiri_semnatura_asteptare WHERE employee_id = 9390 AND stare = 'asteptare'")
[ "$OK" = 1 ] && [ "$NUL" = 7 ] && [ "$PEND" = 1 ] || { echo "FAIL depunere: primite=$OK null=$NUL asteptare=$PEND"; cat "$T"/c*.txt; exit 1; }
echo "depunere concurenta cu acelasi token: o singura semnatura (1 primita, 7 NULL, 1 in asteptare): ok"
$PSQL -q -c "DELETE FROM public.instruiri_semnatura_asteptare WHERE employee_id = 9390; DELETE FROM public.instruiri_semnatura_invitatii WHERE employee_id = 9390"

# (2) limita de 5 invitatii active, 12 cereri deodata
BARIERA 2; PIDS=()
for k in $(seq 1 12); do ( $PSQL -At -q -c "$PRE_BAR BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT 'ok:' || (public.fn_instruiri_invitatie_creeaza(9390, 'tableta') ->> 'expira_la'); COMMIT;" > "$T/i$k.txt" 2>&1 ) & PIDS+=($!); done
ASTEAPTA "${PIDS[@]}"
A=$(cat "$T"/i*.txt | grep -c '^ok:' || true); R=$(cat "$T"/i*.txt | grep -c 'prea multe invitatii' || true); D=$(cat "$T"/i*.txt | grep -ci 'deadlock' || true)
ACT=$($PSQL -At -c "SELECT count(*) FROM public.instruiri_semnatura_invitatii WHERE employee_id = 9390 AND folosit_la IS NULL AND expira_la > now()")
[ "$A" = 5 ] && [ "$R" = 7 ] && [ "$D" = 0 ] && [ "$ACT" = 5 ] || { echo "FAIL limita: reusite=$A refuzate=$R deadlock=$D active=$ACT"; cat "$T"/i*.txt | head -5; exit 1; }
echo "12 cereri deodata: exact 5 invitatii active, 7 refuzate, fara deadlock: ok"

# (3) doua confirmari simultane ale aceluiasi rand
HA=$($PSQL -At -c "SELECT token_hash FROM public.instruiri_semnatura_invitatii WHERE employee_id = 9390 AND folosit_la IS NULL ORDER BY id LIMIT 1")
$PSQL -q -c "INSERT INTO public.hr_semnaturi_electronice (employee_id, fisier_path, fisier_nume, activ, observatii) VALUES (9390, '9390/veche.png', 'veche.png', true, 'HR')"
AID=$($PSQL -At -c "SELECT public.fn_instruiri_semnatura_depune('$HA', '9390/2026-12-14_abcdef12.png', 5000, 600, 200)")
BARIERA 2; PIDS=()
for k in 1 2; do ( $PSQL -At -q -c "$PRE_BAR BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT public.fn_instruiri_semnatura_confirma($AID); COMMIT;" > "$T/f$k.txt" 2>&1 ) & PIDS+=($!); done
ASTEAPTA "${PIDS[@]}"
ERR=$(cat "$T"/f*.txt | grep -c 'nu mai e in asteptare' || true); DL=$(cat "$T"/f*.txt | grep -ci 'deadlock' || true)
ACT=$($PSQL -At -c "SELECT count(*) FROM public.hr_semnaturi_electronice WHERE employee_id = 9390 AND activ AND deleted_at IS NULL")
[ "$ERR" = 1 ] && [ "$DL" = 0 ] && [ "$ACT" = 1 ] || { echo "FAIL confirmari: refuzate=$ERR deadlock=$DL active=$ACT"; cat "$T"/f*.txt; exit 1; }
echo "doua confirmari simultane ale aceluiasi rand: una reuseste, una refuzata, exact o semnatura activa, fara deadlock: ok"

# (4) confirmare vs. depunere simultana de semnatura NOUA (alt token): se activeaza doar ce a fost previzualizat
HB=$($PSQL -At -c "SELECT token_hash FROM public.instruiri_semnatura_invitatii WHERE employee_id = 9390 AND folosit_la IS NULL ORDER BY id LIMIT 1")
HC=$($PSQL -At -c "SELECT token_hash FROM public.instruiri_semnatura_invitatii WHERE employee_id = 9390 AND folosit_la IS NULL ORDER BY id OFFSET 1 LIMIT 1")
PREV=$($PSQL -At -c "SELECT public.fn_instruiri_semnatura_depune('$HB', '9390/2026-12-15_abcdef34.png', 5000, 600, 200)")
BARIERA 2; PIDS=()
( $PSQL -At -q -c "$PRE_BAR BEGIN; SET LOCAL ROLE authenticated; $CLAIM SELECT public.fn_instruiri_semnatura_confirma($PREV); COMMIT;" > "$T/g1.txt" 2>&1 ) & PIDS+=($!)
( $PSQL -At -c "$PRE_BAR SELECT public.fn_instruiri_semnatura_depune('$HC', '9390/2026-12-15_abcdef56.png', 5000, 600, 200)" > "$T/g2.txt" 2>&1 ) & PIDS+=($!)
ASTEAPTA "${PIDS[@]}"
ACTIVA=$($PSQL -At -c "SELECT fisier_path FROM public.hr_semnaturi_electronice WHERE employee_id = 9390 AND activ AND deleted_at IS NULL")
if grep -q 'nu mai e in asteptare' "$T/g1.txt"; then
  [ "$ACTIVA" = "9390/2026-12-14_abcdef12.png" ] || { echo "FAIL: confirmare refuzata dar activa s-a schimbat: $ACTIVA"; exit 1; }
  echo "confirmare vs depunere noua: confirmarea a fost refuzata (inlocuita), nimic necunoscut activat: ok"
else
  [ "$ACTIVA" = "9390/2026-12-15_abcdef34.png" ] || { echo "FAIL: activa nu e cea previzualizata: $ACTIVA"; cat "$T"/g*.txt; exit 1; }
  [ "$($PSQL -At -c "SELECT count(*) FROM public.instruiri_semnatura_asteptare WHERE employee_id = 9390 AND stare = 'asteptare'")" = 1 ] || { echo "FAIL: nu exista exact o semnatura in asteptare dupa confirmare"; exit 1; }
  echo "confirmare vs depunere noua: confirmata cea previzualizata, cea noua a ramas in asteptare: ok"
fi

# (5) admitere atomica: 45 de cereri deodata pe acelasi IP
IPH=$($PSQL -At -c "SELECT encode(sha256(convert_to('ip-test-conc', 'UTF8')), 'hex')")
BARIERA 2; PIDS=()
for k in $(seq 1 45); do ( $PSQL -At -c "$PRE_BAR SELECT coalesce(public.fn_instruiri_semnatura_admite('$IPH', NULL)::text, 'null')" > "$T/a$k.txt" 2>&1 ) & PIDS+=($!); done
ASTEAPTA "${PIDS[@]}"
ADM=$(cat "$T"/a*.txt | grep -cE '^[0-9]+$' || true); REF=$(cat "$T"/a*.txt | grep -c '^null$' || true); ROW=$($PSQL -At -c "SELECT count(*) FROM public.instruiri_semnatura_incercari WHERE ip_hash = '$IPH'")
[ "$ADM" = 30 ] && [ "$REF" = 15 ] && [ "$ROW" = 30 ] || { echo "FAIL admitere: admise=$ADM refuzate=$REF randuri=$ROW"; exit 1; }
echo "45 de admiteri deodata pe acelasi IP: exact 30 admise, 15 refuzate, 30 randuri in jurnal (nimic peste limita): ok"
# (5b) limita globala: 290 de randuri recente pe IP-uri diferite, apoi 40 de cereri deodata de pe IP-uri NOI diferite → exact 10 admise
$PSQL -q -c "DELETE FROM public.instruiri_semnatura_incercari; INSERT INTO public.instruiri_semnatura_incercari (ip_hash) SELECT encode(sha256(convert_to('pre-' || g, 'UTF8')), 'hex') FROM generate_series(1, 290) g"
BARIERA 2; PIDS=()
for k in $(seq 1 40); do ( $PSQL -At -c "$PRE_BAR SELECT coalesce(public.fn_instruiri_semnatura_admite(encode(sha256(convert_to('ip-glob-$k', 'UTF8')), 'hex'), encode(sha256(convert_to('tok-glob-$k', 'UTF8')), 'hex'))::text, 'null')" > "$T/h$k.txt" 2>&1 ) & PIDS+=($!); done
ASTEAPTA "${PIDS[@]}"
ADM=$(cat "$T"/h*.txt | grep -cE '^[0-9]+$' || true); REF=$(cat "$T"/h*.txt | grep -c '^null$' || true); TOT=$($PSQL -At -c "SELECT count(*) FROM public.instruiri_semnatura_incercari")
[ "$ADM" = 10 ] && [ "$REF" = 30 ] && [ "$TOT" = 300 ] || { echo "FAIL limita globala: admise=$ADM refuzate=$REF total=$TOT (asteptat 10 / 30 / 300)"; exit 1; }
echo "limita globala: 290 + 40 de cereri deodata de pe IP-uri diferite: exact 10 admise, 30 refuzate, total 300: ok"
$PSQL -q -c "DELETE FROM public.instruiri_semnatura_incercari"

# (6) revenirea vs. o semnatura in asteptare necomisa si apoi comisa
$PSQL -q -c "DELETE FROM public.instruiri_semnatura_asteptare WHERE employee_id = 9390"
HD=$($PSQL -At -c "SELECT token_hash FROM public.instruiri_semnatura_invitatii WHERE employee_id = 9390 AND folosit_la IS NULL ORDER BY id LIMIT 1")
( $PSQL -q -c "BEGIN; SELECT public.fn_instruiri_semnatura_depune('$HD', '9390/2026-12-16_abcdef78.png', 5000, 600, 200); SELECT pg_sleep(6); COMMIT;" >/dev/null ) &
sleep 2
if OUT=$($PSQL -v ON_ERROR_STOP=1 -f "$REV" 2>&1); then echo "FAIL: revenirea a trecut cu o scriere necomisa"; exit 1; fi
echo "$OUT" | grep -q "55P03\|could not obtain lock\|lock" || { echo "FAIL: refuz neasteptat: $OUT"; exit 1; }
echo "revenire refuzata pe lock cat o depunere e necomisa: ok"
wait
if OUT=$($PSQL -v ON_ERROR_STOP=1 -f "$REV" 2>&1); then echo "FAIL: revenirea a trecut cu o semnatura comisa"; exit 1; fi
echo "$OUT" | grep -q "exista semnaturi venite prin link" || { echo "FAIL: refuz neasteptat dupa comitere: $OUT"; exit 1; }
echo "revenire refuzata pe date dupa comitere: ok"
