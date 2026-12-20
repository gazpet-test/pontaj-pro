#!/usr/bin/env bash
# Proba de CONCURENTA a migrarii 20270306b (portal angajat F1c: login B + conturi) pe un PostgreSQL 17 REAL si EFEMER: cluster nou intr-un
# dosar temporar din worktree (.tmp/f1c-concurenta.*), doar 127.0.0.1, port dedicat, auth trust, fara nicio baza externa, fara credentiale.
# PGlite (o singura conexiune) nu poate proba asta; scripts/pglite/test_portal_f1c_local.mjs face restul, secvential.
# Doua sesiuni REALE: A = coproces psql care tine tranzactia deschisa (bariera prin marcaje \warn, fara sleep); B = apel in FUNDAL, a carui
# asteptare se dovedeste in pg_stat_activity (wait_event_type = Lock, application_name = f1c_B) inainte de COMMIT-ul lui A; apoi se citeste
# rezultatul ACELUIASI apel B (recitirea dupa lock, nu un apel nou).
# SCENARII (asteptarile scrise de mana, din spec 5 / 6; id-urile = fixture-ul probei PGlite):
#   C1  acelasi cod de activare folosit simultan de doua telefoane: A consuma (tine contul); B asteapta; dupa COMMIT B -> {"ok": false}; 1 dispozitiv.
#   C2  PIN gresit simultan cu contorul la 3: A (al 4-lea) tine contul; B (al 5-lea) asteapta; dupa COMMIT B blocheaza 30 min (fara pierderi).
#   C3  login vs resetarea HR: A (HR) reseteaza si tine contul; login-ul corect asteapta; dupa COMMIT -> {"ok": false}.
#   C4  al treilea dispozitiv: A activeaza al doilea (cod C), B activeaza simultan cu un cod SMS -> asteapta -> {"ok": false, "dispozitive_maxim": true}.
#   C5  plafonul SMS 3 / 24 h: 2 emise; A (al 3-lea) tine contul; B asteapta -> trimite = false; exact 3 emise.
#   C6  pornirea sesiunii vs login nou: A (login nou) tine contul; B porneste cu tichetul vechi -> asteapta -> 42501.
#   C7  plafonul pe sursa: 29 de incercari; A (a 30-a) tine lock-ul sursei; B (a 31-a) asteapta -> refuz, jurnalul ramane 30.
#   C8  dreptul HR retras in timpul asteptarii: A tine randul contului; HR emite un cod in fundal; A retrage dreptul + COMMIT -> 42501, niciun cod.
#   C9  trigger-ul de propunere NU blocheaza scrierea HR: A tine coada (ACCESS EXCLUSIVE); INSERT-ul pe employees termina in ~1 s
#       (lock_timeout pe functie, prins), fara propunere, cu alerta owner; A ROLLBACK.
#   C13 AMBELE scrieri ale trigger-ului blocate (starea fisei + coada): scrierea HR trece, nicio urma, reconcilierea vede fisa (fara rand de stare).
#   C10 codul expira cat activarea asteapta contul -> refuz (ceasul dupa lock-uri). C11 / C12: cererea SMS vs schimbarea numarului / redenumirea
#       fisei -> nimic trimis (recitirea dupa lock-uri). Mutantii de concurenta (F1C_MUTANT=<nume>): scriptul TREBUIE sa pice pe C10 / C12.
# Utilizare (Git Bash pe Windows): PG_BIN=/c/Users/Public/pgsql/bin LOCALE=C bash scripts/portal/test_f1c_concurenta_pg17.sh
# Variabile: PG_BIN, F1C_PORT (implicit 5996), LOCALE (implicit C.UTF-8), F1C_UNIX_SOCKET=da (doar pe Linux: fara socket unix).
# Iesire: 0 = toate asteptarile se tin; 1 = cel putin una nu; 2 = mediu.
set -u
set -o pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/17/bin}"
PORT="${F1C_PORT:-5996}"
LOCALE="${LOCALE:-C.UTF-8}"
mediu() { echo "MEDIU: $*" >&2; exit 2; }
[[ "$PORT" =~ ^[0-9]+$ ]] || mediu 'port numeric necesar'
EXE=""; [[ -x "$PG_BIN/initdb.exe" ]] && EXE=".exe"
[[ -x "$PG_BIN/initdb$EXE" ]] || mediu "PostgreSQL lipsa ($PG_BIN)"
"$PG_BIN/postgres$EXE" --version | grep -Eq 'PostgreSQL\) 1[7-9]\.' || mediu 'cere PostgreSQL >= 17'
command -v node >/dev/null || mediu 'node lipsa'
unset PGURI PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PSQLRC PGTARGETSESSIONATTRS
mkdir -p "$ROOT/.tmp"
D="$(mktemp -d "$ROOT/.tmp/f1c-concurenta.XXXXXXXX")"
DATA="$D/data"; A_OUT="$D/A.out"; A_ERR="$D/A.err"; : > "$A_ERR"
esec=0; A_DESCHIS=0
curata() {
  local cod=$?
  trap - EXIT
  if [ "$A_DESCHIS" = 1 ]; then { printf '%s\n' 'ROLLBACK;' '\q' >&"$A_FD_IN"; } 2>/dev/null || true; wait "$A_PID_C" 2>/dev/null || true; fi
  if [[ -f "$DATA/postmaster.pid" ]]; then "$PG_BIN/pg_ctl$EXE" -D "$DATA" -m fast -w stop >"$D/stop.log" 2>&1 || true; fi
  if [ "$cod" != 0 ] || [ "$esec" != 0 ]; then echo "-- sesiunea A (ultimele 30 de linii) --"; tail -n 30 "$A_ERR" 2>/dev/null; fi
  echo "Artefacte: $D"
  if [ "$cod" = 0 ] && [ "$esec" != 0 ]; then cod=1; fi
  exit "$cod"
}
trap curata EXIT

ok() { if [ "$1" = 0 ]; then echo "  OK  $2"; else echo "  NU  $2"; esec=$((esec + 1)); fi; }
egal() { local v; v="$(printf '%s' "$2" | tr -d '\r')"; if [ "$v" = "$1" ]; then echo "  OK  $3 -> $v"; else echo "  NU  $3 -> $v (astepta $1)"; esec=$((esec + 1)); fi; }
PSQL="$PG_BIN/psql$EXE"
PS=("$PSQL" -X -q -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U postgres -d f1c)
q() { "${PS[@]}" -tAc "$1" | tr -d '\r'; }

u() { printf '00000000-0000-4000-8000-%012d' "$1"; }
HR1="$(u 300)"; OWN="$(u 301)"
hex() { node -e "process.stdout.write(require('crypto').randomBytes($1).toString('hex'))"; }
uuidn() { node -e "process.stdout.write(require('crypto').randomUUID())"; }
# contextul unui apel: rolul + ambele surse ale lui auth.uid() + session_id (optional) in request.jwt.claims
jwt() {
  local rol="$1" uid="${2:-}" sid="${3:-}"
  printf "SET LOCAL ROLE %s;\n" "$rol"
  if [ -n "$uid" ]; then
    if [ -n "$sid" ]; then printf "SELECT set_config('request.jwt.claims', '{\"sub\":\"%s\",\"session_id\":\"%s\"}', true);\n" "$uid" "$sid"
    else printf "SELECT set_config('request.jwt.claims', '{\"sub\":\"%s\"}', true);\n" "$uid"; fi
    printf "SELECT set_config('request.jwt.claim.sub', '%s', true);\n" "$uid"
  fi
}
# apel sincron intr-o tranzactie proprie; tipareste valoarea ultimei instructiuni
apel() { { printf 'BEGIN;\n'; jwt "$1" "${2:-}" "${3:-}"; printf '%s;\nCOMMIT;\n' "$4"; } | "${PS[@]}" -tA -f - 2>&1 | tr -d '\r' | grep -v '^$' | grep -v '^set_config' | tail -n 1; }
# A: coproces psql cu tranzactia tinuta deschisa
deschideA() {
  coproc A { "$PSQL" -X -q -w -v ON_ERROR_STOP=0 -h 127.0.0.1 -p "$PORT" -U postgres -d f1c -v application_name=f1c_A -f - 2>&1 1>"$A_OUT"; }
  A_FD_IN="${A[1]}"; A_FD_OUT="${A[0]}"; A_PID_C="$A_PID"; A_DESCHIS=1
}
pasA() {
  local marcaj="$1" linie; shift
  printf '%s\n' "$@" "\\warn $marcaj :SQLSTATE" >&"$A_FD_IN"
  A_STARE=''
  while IFS= read -r -t 60 -u "$A_FD_OUT" linie; do
    printf '%s\n' "$linie" >> "$A_ERR"
    case "$linie" in "$marcaj "*) A_STARE="$(printf '%s' "${linie#"$marcaj" }" | tr -d '\r')"; return 0;; esac
  done
  echo "  NU  sesiunea A nu a confirmat pasul $marcaj"; esec=$((esec + 1)); A_STARE='FARA_RASPUNS'; return 1
}
inchideA() { { printf '%s\n' '\q' >&"$A_FD_IN"; } 2>/dev/null || true; while IFS= read -r -t 30 -u "$A_FD_OUT" linie 2>/dev/null; do printf '%s\n' "$linie" >> "$A_ERR"; done; wait "$A_PID_C" 2>/dev/null; A_DESCHIS=0; }
# B: acelasi apel, in fundal (application_name = f1c_B), cu rezultatul si SQLSTATE in fisiere
B_PID=''
pornesteB() {
  local rol="$1" uid="$2" sid="$3" sql="$4"
  { printf 'BEGIN;\n'; jwt "$rol" "$uid" "$sid"; printf '%s;\n' "$sql"; printf '\\warn B_STARE :SQLSTATE\nCOMMIT;\n'; } > "$D/B.sql"
  ( PGAPPNAME=f1c_B "$PSQL" -X -q -w -v ON_ERROR_STOP=0 -h 127.0.0.1 -p "$PORT" -U postgres -d f1c -tA -f "$D/B.sql" > "$D/B.out" 2> "$D/B.err" ) &
  B_PID=$!
}
# dovada ca B ASTEAPTA un lock (fara sleep: interogari repetate, cel mult ~400)
asteaptaB() {
  local i n
  for i in $(seq 1 400); do
    n="$(q "SELECT count(*) FROM pg_stat_activity WHERE application_name = 'f1c_B' AND wait_event_type = 'Lock'")"
    [ "$n" = 1 ] && return 0
    kill -0 "$B_PID" 2>/dev/null || return 1
  done
  return 1
}
rezultatB() { wait "$B_PID"; B_REZ="$(tr -d '\r' < "$D/B.out" | grep -v '^$' | grep -v '^set_config' | tail -n 1)"; B_STARE="$(tr -d '\r' < "$D/B.err" | sed -n 's/^B_STARE //p' | tail -n 1)"; }

echo "0. cluster efemer + fixture-ul probei PGlite (F1a + date) + 20270306b ca runnerul"
if [ -n "${F1C_MUTANT:-}" ]; then
  # proba mutantilor de CONCURENTA: migrarea cu mutantul (fara postconditii); scriptul TREBUIE sa pice pe scenariul mutantului
  echo "     MUTANT DE CONCURENTA: $F1C_MUTANT (asteptat: cel putin un NU)"
  node "$ROOT/scripts/pglite/test_portal_f1c_local.mjs" --sectiune niciuna --scrie-fixture "$D/fixture.sql" --mutant "$F1C_MUTANT" > "$D/fixture.log" 2>&1
else
  node "$ROOT/scripts/pglite/test_portal_f1c_local.mjs" --sectiune niciuna --scrie-fixture "$D/fixture.sql" > "$D/fixture.log" 2>&1
fi
ok $? "fixture-ul scris de proba PGlite (--scrie-fixture)"
"$PG_BIN/initdb$EXE" -D "$DATA" -U postgres --auth=trust --encoding=UTF8 --locale="$LOCALE" >"$D/init.log" 2>&1 || { tail -5 "$D/init.log"; mediu 'initdb'; }
OPT="-p $PORT -c listen_addresses=127.0.0.1"
if [[ "${F1C_UNIX_SOCKET:-}" == "da" ]]; then OPT="$OPT -c unix_socket_directories=''"; fi
"$PG_BIN/pg_ctl$EXE" -D "$DATA" -l "$D/postgres.log" -w -t 60 start -o "$OPT" >"$D/start.log" 2>&1 || { tail -20 "$D/postgres.log" 2>/dev/null; mediu 'pornirea clusterului'; }
"$PSQL" -X -q -w -h 127.0.0.1 -p "$PORT" -U postgres -d postgres -c 'CREATE DATABASE f1c' >/dev/null || mediu 'CREATE DATABASE'
echo "     server: $(q 'SELECT version()' | cut -c1-40)"
"${PS[@]}" -f "$D/fixture.sql" > "$D/fixture_load.log" 2>&1; ok $? "fixture + securizarea + 20270305a + date + 20270306b (runner: marcaj legat de txid, READ COMMITTED)"
egal 1 "$(q "SELECT count(*) FROM cron.job WHERE jobname = 'portal_cont_reconciliere' AND NOT active")" "migrarea F1c aplicata pe PostgreSQL real (jobul dezactivat)"

# activare C completa (HR emite, serverul confirma) -> dispozitiv + cheie; tipareste "dispozitiv cheie"
activeaza() {
  local emp="$1" nume="$2" pin="$3" cod cheie r
  cod="$(apel authenticated "$HR1" '' "SELECT public.fn_portal_activare_emite($emp, 'hartie')->>'cod'")"
  cheie="$(hex 32)"
  r="$(apel service_role '' '' "SELECT public.fn_portal_activare_confirma('$nume', NULL, '$cod', '$cheie', '$pin', '$(hex 32)')->>'dispozitiv_id'")"
  printf '%s %s' "$r" "$cheie"
}
login_sql() { printf "SELECT public.fn_portal_login('%s', '%s', '%s', '%s', '%s')" "$1" "$2" "$3" "$4" "$5"; }

echo "C1. acelasi cod folosit simultan de doua telefoane"
COD1="$(apel authenticated "$HR1" '' "SELECT public.fn_portal_activare_emite(140, 'hartie')->>'cod'")"
deschideA
pasA C1A 'BEGIN;' "$(jwt service_role)" "SELECT public.fn_portal_activare_confirma('OMONIM ION', NULL, '$COD1', '$(hex 32)', '583920', '$(hex 32)');"
egal 00000 "$A_STARE" "A consuma codul si tine contul"
pornesteB service_role '' '' "SELECT public.fn_portal_activare_confirma('OMONIM ION', NULL, '$COD1', '$(hex 32)', '583921', '$(hex 32)')"
asteaptaB; ok $? "B (acelasi cod) ASTEAPTA contul (pg_stat_activity)"
pasA C1B 'COMMIT;'; egal 00000 "$A_STARE" "A COMMIT"
rezultatB; egal '{"ok": false}' "$B_REZ" "B dupa deblocare -> refuz uniform"
egal 1 "$(q "SELECT count(*) FROM public.portal_dispozitive d JOIN public.conturi_teren ct ON ct.auth_user_id = d.auth_user_id WHERE ct.employee_id = 140")" "exact un dispozitiv"
inchideA

echo "C2. PIN gresit simultan cu contorul la 3"
read -r D2 K2 <<< "$(activeaza 120 'LIM UNU' 583920)"
q "UPDATE public.portal_conturi_login SET pin_esecuri = 3 WHERE employee_id = 120" > /dev/null
deschideA
pasA C2A 'BEGIN;' "$(jwt service_role)" "$(login_sql "$D2" "$K2" 'LIM UNU' 111112 "$(hex 32)");"
egal 00000 "$A_STARE" "A (a 4-a greseala) tine contul"
pornesteB service_role '' '' "$(login_sql "$D2" "$K2" 'LIM UNU' 111112 "$(hex 32)")"
asteaptaB; ok $? "B (a 5-a greseala) ASTEAPTA contul"
pasA C2B 'COMMIT;'; egal 00000 "$A_STARE" "A COMMIT"
rezultatB; egal '{"ok": false}' "$B_REZ" "B -> refuz"
egal "0|da" "$(q "SELECT pin_esecuri || '|' || CASE WHEN pin_blocat_pana_la > now() + interval '29 minutes' THEN 'da' ELSE 'nu' END FROM public.portal_conturi_login WHERE employee_id = 120")" "contorul a ajuns la 5 (blocare 30 min, nicio scriere pierduta)"
egal "gresit|gresit_blocat_30m" "$(q "SELECT string_agg(rezultat, '|' ORDER BY id) FROM public.portal_acces_jurnal WHERE dispozitiv_id = '$D2' AND actiune = 'login' AND rezultat LIKE 'gresit%'")" "jurnalul: ambele incercari, in ordine"
inchideA

echo "C3. login vs resetarea HR"
read -r D3 K3 <<< "$(activeaza 160 'HR TINTA' 583920)"
deschideA
pasA C3A 'BEGIN;' "$(jwt authenticated "$HR1")" "SELECT public.fn_portal_acces_reseteaza(160, 'telefon pierdut');"
egal 00000 "$A_STARE" "A (HR) reseteaza si tine contul"
pornesteB service_role '' '' "$(login_sql "$D3" "$K3" 'HR TINTA' 583920 "$(hex 32)")"
asteaptaB; ok $? "login-ul corect ASTEAPTA contul"
pasA C3B 'COMMIT;'; egal 00000 "$A_STARE" "A COMMIT"
rezultatB; egal '{"ok": false}' "$B_REZ" "login-ul recitit dupa lock -> refuz (dispozitiv revocat, PIN sters)"
egal 0 "$(q "SELECT count(*) FROM public.portal_sesiuni s JOIN public.conturi_teren ct ON ct.auth_user_id = s.auth_user_id WHERE ct.employee_id = 160 AND s.revocata_la IS NULL")" "nicio sesiune activa"
inchideA

echo "C4. al treilea dispozitiv, doua activari simultane"
read -r D4 K4 <<< "$(activeaza 142 'MAX DISP' 583920)"
q "UPDATE public.portal_setari SET sms_activare = true" > /dev/null
apel authenticated "$HR1" '' "SELECT public.fn_portal_telefon_confirma(142, '0722000142')" > /dev/null
SMS4="$(apel service_role '' '' "SELECT public.fn_portal_sms_cere('MAX DISP', '0722000142', '$(hex 32)')->>'cod'")"
COD4="$(apel authenticated "$HR1" '' "SELECT public.fn_portal_activare_emite(142, 'hartie')->>'cod'")"
deschideA
pasA C4A 'BEGIN;' "$(jwt service_role)" "SELECT public.fn_portal_activare_confirma('MAX DISP', NULL, '$COD4', '$(hex 32)', '583921', '$(hex 32)');"
egal 00000 "$A_STARE" "A activeaza al doilea dispozitiv (cod C) si tine contul"
pornesteB service_role '' '' "SELECT public.fn_portal_activare_confirma('MAX DISP', '0722000142', '$SMS4', '$(hex 32)', '583922', '$(hex 32)')"
asteaptaB; ok $? "B (cod SMS) ASTEAPTA contul"
pasA C4B 'COMMIT;'; egal 00000 "$A_STARE" "A COMMIT"
rezultatB; egal '{"ok": false, "dispozitive_maxim": true}' "$B_REZ" "B -> dispozitive_maxim (numarat dupa lock)"
egal 2 "$(q "SELECT count(*) FROM public.portal_dispozitive d JOIN public.conturi_teren ct ON ct.auth_user_id = d.auth_user_id WHERE ct.employee_id = 142 AND d.stare = 'activ'")" "exact 2 dispozitive active"
inchideA

echo "C5. plafonul SMS 3 / 24 h"
apel authenticated "$HR1" '' "SELECT public.fn_portal_telefon_confirma(150, '0722000150')" > /dev/null
for i in 1 2; do apel service_role '' '' "SELECT public.fn_portal_sms_cere('SMS UNU', '0722000150', '$(hex 32)')->>'trimite'" > /dev/null; done
deschideA
pasA C5A 'BEGIN;' "$(jwt service_role)" "SELECT public.fn_portal_sms_cere('SMS UNU', '0722000150', '$(hex 32)');"
egal 00000 "$A_STARE" "A (al 3-lea SMS) tine contul"
pornesteB service_role '' '' "SELECT public.fn_portal_sms_cere('SMS UNU', '0722000150', '$(hex 32)')->>'trimite'"
asteaptaB; ok $? "B (al 4-lea) ASTEAPTA contul"
pasA C5B 'COMMIT;'; egal 00000 "$A_STARE" "A COMMIT"
rezultatB; egal false "$B_REZ" "B -> nu se trimite"
egal 3 "$(q "SELECT count(*) FROM public.portal_acces_jurnal j JOIN public.conturi_teren ct ON ct.auth_user_id = j.auth_user_id WHERE ct.employee_id = 150 AND j.actiune = 'sms_cerere' AND j.rezultat = 'emis'")" "exact 3 coduri emise"
q "UPDATE public.portal_setari SET sms_activare = false" > /dev/null
inchideA

echo "C6. pornirea sesiunii cu tichetul vechi vs login nou"
read -r D6 K6 <<< "$(activeaza 110 'SES UNU' 583920)"
S1="$(q "SELECT auth_user_id FROM public.conturi_teren WHERE employee_id = 110")"
T6="$(apel service_role '' '' "$(login_sql "$D6" "$K6" 'SES UNU' 583920 "$(hex 32)")->>'tichet'")"
ok "$( [[ "$T6" =~ ^[0-9a-f]{64}$ ]]; echo $?)" "tichetul vechi emis"
deschideA
pasA C6A 'BEGIN;' "$(jwt service_role)" "$(login_sql "$D6" "$K6" 'SES UNU' 583920 "$(hex 32)");"
egal 00000 "$A_STARE" "A (login nou) tine contul"
pornesteB teren "$S1" "$(uuidn)" "SELECT public.fn_portal_sesiune_porneste('$T6')"
asteaptaB; ok $? "B (tichetul vechi) ASTEAPTA contul"
pasA C6B 'COMMIT;'; egal 00000 "$A_STARE" "A COMMIT"
rezultatB; egal 42501 "$B_STARE" "B -> 42501 (versiunea noua, sesiunea veche revocata)"
egal 0 "$(q "SELECT count(*) FROM public.portal_sesiuni WHERE auth_user_id = '$S1' AND session_id IS NOT NULL")" "nicio sesiune pornita"
inchideA

echo "C7. plafonul pe sursa (30 / ora)"
SX="$(hex 32)"
for i in $(seq 1 29); do apel service_role '' '' "$(login_sql "$(uuidn)" "$(hex 32)" 'NIMENI ALTUL' 583920 "$SX")" > /dev/null; done
egal 29 "$(q "SELECT count(*) FROM public.portal_acces_jurnal WHERE sursa_hmac = '$SX'")" "29 de incercari jurnalizate"
deschideA
pasA C7A 'BEGIN;' "$(jwt service_role)" "$(login_sql "$(uuidn)" "$(hex 32)" 'NIMENI ALTUL' 583920 "$SX");"
egal 00000 "$A_STARE" "A (a 30-a) tine lock-ul sursei"
pornesteB service_role '' '' "$(login_sql "$(uuidn)" "$(hex 32)" 'NIMENI ALTUL' 583920 "$SX")"
asteaptaB; ok $? "B (a 31-a) ASTEAPTA lock-ul sursei"
pasA C7B 'COMMIT;'; egal 00000 "$A_STARE" "A COMMIT"
rezultatB; egal '{"ok": false}' "$B_REZ" "B -> refuz"
egal 30 "$(q "SELECT count(*) FROM public.portal_acces_jurnal WHERE sursa_hmac = '$SX'")" "jurnalul ramane la 30 (refuzul pe sursa nu se scrie)"
inchideA

echo "C8. dreptul HR retras in timpul asteptarii"
read -r D8 K8 <<< "$(activeaza 130 'UNI UNU' 583920)"
U1="$(q "SELECT auth_user_id FROM public.conturi_teren WHERE employee_id = 130")"
N8="$(q "SELECT count(*) FROM public.portal_coduri_activare WHERE auth_user_id = '$U1'")"
deschideA
pasA C8A 'BEGIN;' "SELECT 1 FROM public.portal_conturi_login WHERE auth_user_id = '$U1' FOR UPDATE;"
egal 00000 "$A_STARE" "A tine randul contului"
pornesteB authenticated "$HR1" '' "SELECT public.fn_portal_activare_emite(130, 'hartie')"
asteaptaB; ok $? "emiterea HR ASTEAPTA contul"
pasA C8B "DELETE FROM public.user_module_access WHERE profile_id = '$HR1';" 'COMMIT;'; egal 00000 "$A_STARE" "A retrage dreptul HR si COMMIT"
rezultatB; egal 42501 "$B_STARE" "emiterea -> 42501 (dreptul reverificat dupa lock)"
egal "$N8" "$(q "SELECT count(*) FROM public.portal_coduri_activare WHERE auth_user_id = '$U1'")" "niciun cod nou"
q "INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$HR1', 'hr', 'editor')" > /dev/null
inchideA

echo "C9. trigger-ul de propunere nu blocheaza scrierea HR"
deschideA
pasA C9A 'BEGIN;' 'LOCK TABLE public.portal_cont_coada IN ACCESS EXCLUSIVE MODE;'
egal 00000 "$A_STARE" "A tine coada (ACCESS EXCLUSIVE)"
T0=$(date +%s)
q "INSERT INTO public.employees (id, name, active) VALUES (990, 'NOU CONCURENT', true)" > "$D/C9.out" 2>&1; R9=$?
T1=$(date +%s)
ok "$R9" "INSERT-ul HR pe employees reuseste cat A tine coada"
ok "$( [ $((T1 - T0)) -le 5 ]; echo $?)" "si termina repede ($((T1 - T0)) s; lock_timeout 1 s pe functia trigger-ului)"
pasA C9B 'ROLLBACK;'; egal 00000 "$A_STARE" "A ROLLBACK"
egal "1|0" "$(q "SELECT (SELECT count(*) FROM public.employees WHERE id = 990) || '|' || (SELECT count(*) FROM public.portal_cont_coada WHERE employee_id = 990)")" "fisa scrisa, propunerea nu (coada era ocupata)"
egal 1 "$(q "SELECT count(*) FROM public.notifications WHERE type = 'portal_cont_propunere_esuata' AND profile_id = '$OWN' AND message LIKE 'Fisa #990:%'")" "owner-ul alertat"
egal 1 "$(q "SELECT (public.fn_portal_cont_reconciliere() ->> 'propuneri_lipsa')")" "reconcilierea vede propunerea pierduta"
inchideA

echo "C13. AMBELE scrieri ale trigger-ului blocate (starea fisei si coada): scrierea HR trece, reconcilierea vede fisa"
deschideA
pasA C13A 'BEGIN;' 'LOCK TABLE public.portal_cont_intentii, public.portal_cont_coada IN ACCESS EXCLUSIVE MODE;'
egal 00000 "$A_STARE" "A tine starea fiselor si coada (ACCESS EXCLUSIVE)"
T0=$(date +%s)
q "INSERT INTO public.employees (id, name, active) VALUES (991, 'NOU BLOCAT', true)" > "$D/C13.out" 2>&1; R13=$?
T1=$(date +%s)
ok "$R13" "INSERT-ul HR reuseste cat ambele tabele sunt tinute"
ok "$( [ $((T1 - T0)) -le 6 ]; echo $?)" "si termina in cateva secunde ($((T1 - T0)) s; doua asteptari de cel mult 1 s)"
pasA C13B 'ROLLBACK;'; egal 00000 "$A_STARE" "A ROLLBACK"
egal "0|0" "$(q "SELECT (SELECT count(*) FROM public.portal_cont_intentii WHERE employee_id = 991) || '|' || (SELECT count(*) FROM public.portal_cont_coada WHERE employee_id = 991)")" "nicio scriere a trigger-ului"
egal 2 "$(q "SELECT (public.fn_portal_cont_reconciliere() ->> 'propuneri_lipsa')")" "reconcilierea vede si fisa fara nicio urma (990 din C9 + 991)"
inchideA

echo "C10. codul expira in timp ce activarea asteapta contul (ceasul se citeste DUPA lock-uri)"
COD10="$(apel authenticated "$HR1" '' "SELECT public.fn_portal_activare_emite(121, 'qr')->>'cod'")"
q "UPDATE public.portal_coduri_activare k SET expira_la = clock_timestamp() + interval '1500 milliseconds' FROM public.conturi_teren ct WHERE ct.auth_user_id = k.auth_user_id AND ct.employee_id = 121 AND k.stare = 'activ'" > /dev/null
L2U="$(q "SELECT auth_user_id FROM public.conturi_teren WHERE employee_id = 121")"
deschideA
pasA C10A 'BEGIN;' "SELECT public.fn_portal_cont_login_blocheaza('$L2U');"
egal 00000 "$A_STARE" "A tine contul (codul inca valabil)"
pornesteB service_role '' '' "SELECT public.fn_portal_activare_confirma('LIM DOI', NULL, '$COD10', '$(hex 32)', '583920', '$(hex 32)')"
asteaptaB; ok $? "activarea (cod inca valabil la pornire) ASTEAPTA contul"
pasA C10B 'SELECT pg_sleep(2);' 'COMMIT;'; egal 00000 "$A_STARE" "A tine lock-ul peste expirare, apoi COMMIT"
rezultatB; egal '{"ok": false}' "$B_REZ" "codul expirat in asteptare -> refuz"
egal 0 "$(q "SELECT count(*) FROM public.portal_dispozitive WHERE auth_user_id = '$L2U'")" "niciun dispozitiv"
inchideA

echo "C11. cererea SMS vs schimbarea numarului din fisa (HR)"
q "UPDATE public.portal_setari SET sms_activare = true" > /dev/null
apel authenticated "$HR1" '' "SELECT public.fn_portal_telefon_confirma(153, '0722000153')" > /dev/null
M3="$(q "SELECT auth_user_id FROM public.conturi_teren WHERE employee_id = 153")"
deschideA
pasA C11A 'BEGIN;' "UPDATE public.employees SET telefon = '0722000193' WHERE id = 153;"
egal 00000 "$A_STARE" "A (HR) schimba numarul fisei si tine randul"
pornesteB service_role '' '' "SELECT public.fn_portal_sms_cere('SMS TEL', '0722000153', '$(hex 32)')->>'trimite'"
asteaptaB; ok $? "cererea SMS pe numarul vechi ASTEAPTA fisa"
pasA C11B 'COMMIT;'; egal 00000 "$A_STARE" "A COMMIT"
rezultatB; egal false "$B_REZ" "dupa lock: numarul nu mai e al fisei -> nimic trimis"
egal 0 "$(q "SELECT count(*) FROM public.portal_coduri_activare WHERE auth_user_id = '$M3' AND tip = 'sms'")" "niciun cod SMS emis"
egal 0 "$(q "SELECT count(*) FROM public.portal_telefon_confirmat WHERE employee_id = 153")" "confirmarea anulata de schimbarea numarului"
inchideA

echo "C12. cererea SMS vs redenumirea fisei (numarul si confirmarea raman; doar recitirea dupa lock prinde schimbarea)"
apel authenticated "$HR1" '' "SELECT public.fn_portal_telefon_confirma(156, '0722000156')" > /dev/null
M5="$(q "SELECT auth_user_id FROM public.conturi_teren WHERE employee_id = 156")"
deschideA
pasA C12A 'BEGIN;' "UPDATE public.employees SET name = 'SMS ALTUL' WHERE id = 156;"
egal 00000 "$A_STARE" "A (HR) redenumeste fisa si tine randul"
pornesteB service_role '' '' "SELECT public.fn_portal_sms_cere('SMS ABA', '0722000156', '$(hex 32)')->>'trimite'"
asteaptaB; ok $? "cererea SMS pe numele vechi ASTEAPTA fisa"
pasA C12B 'COMMIT;'; egal 00000 "$A_STARE" "A COMMIT"
rezultatB; egal false "$B_REZ" "dupa lock: numele nu mai e al fisei -> nimic trimis"
egal "0|1" "$(q "SELECT (SELECT count(*) FROM public.portal_coduri_activare WHERE auth_user_id = '$M5' AND tip = 'sms') || '|' || (SELECT count(*) FROM public.portal_telefon_confirmat WHERE employee_id = 156)")" "niciun cod SMS; confirmarea numarului ramasa (nu ea a oprit SMS-ul)"
q "UPDATE public.portal_setari SET sms_activare = false" > /dev/null
inchideA

echo
echo "REZULTAT (PostgreSQL real, concurenta F1c): esecuri = $esec"
[ "$esec" = 0 ]
