#!/usr/bin/env bash
# Proba de CONCURENTA a migrarii 20270307a (portal angajat, CALEA ERP) pe un PostgreSQL 17 REAL si EFEMER: cluster nou intr-un dosar temporar
# din worktree (.tmp/erp-concurenta.*), doar 127.0.0.1, port dedicat, auth trust, fara nicio baza externa, fara credentiale.
# PGlite (o singura conexiune) nu poate proba asta; scripts/pglite/test_portal_erp_local.mjs face restul, secvential.
# Doua sesiuni REALE: A = coproces psql care tine tranzactia deschisa (bariera prin marcaje \warn, fara sleep); B = apel in FUNDAL al unui cont
# ERP (rolul authenticated), a carui asteptare se dovedeste in pg_stat_activity (wait_event_type = Lock, application_name = erp_B) inainte de
# COMMIT-ul lui A; apoi se citeste rezultatul ACELUIASI apel B (recitirea dupa lock, nu un apel nou).
# SCENARII (brief, cazul l; asteptarile scrise de mana; id-urile = fixture-ul probei PGlite):
#   E1  A tine lock-ul persoanei 400; depunerea contului ERP al lui 400 asteapta; A BANEAZA contul si COMMIT -> 42501, nicio cerere.
#   E2  la fel pentru 401, A INCHEIE fisa (termination_date = azi) -> 42501, nicio cerere.
#   E3  la fel pentru observatie (400, ban) -> 42501, nicio observatie, nicio notificare.
#   E4  anularea proprie asteapta randul cererii (tinut de A); A baneaza contul si COMMIT -> 42501, cererea neschimbata (starea, versiunea).
#   E5  A tine lock-ul persoanei 401; depunerea asteapta; A DECLASIFICA contul (conturi_tip = neaprobat) si COMMIT -> 42501.
#   E6  CONTROL: A tine lock-ul persoanei 400 si COMMIT fara nicio schimbare -> depunerea care astepta REUSESTE (asteptarea nu e motivul refuzului).
# Mutantul de concurenta (ERP_MUTANT=1: observatia fara reverificarea identitatii dupa lock-uri): scriptul TREBUIE sa pice pe E3.
# Utilizare (Git Bash pe Windows): PG_BIN=/c/Users/Public/pgsql/bin LOCALE=C bash scripts/portal/test_erp_concurenta_pg17.sh
# Variabile: PG_BIN, ERP_PORT (implicit 5997), LOCALE (implicit C.UTF-8), ERP_UNIX_SOCKET=da (doar pe Linux: fara socket unix).
# Iesire: 0 = toate asteptarile se tin; 1 = cel putin una nu; 2 = mediu.
set -u
set -o pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/17/bin}"
PORT="${ERP_PORT:-5997}"
LOCALE="${LOCALE:-C.UTF-8}"
mediu() { echo "MEDIU: $*" >&2; exit 2; }
[[ "$PORT" =~ ^[0-9]+$ ]] || mediu 'port numeric necesar'
EXE=""; [[ -x "$PG_BIN/initdb.exe" ]] && EXE=".exe"
[[ -x "$PG_BIN/initdb$EXE" ]] || mediu "PostgreSQL lipsa ($PG_BIN)"
"$PG_BIN/postgres$EXE" --version | grep -Eq 'PostgreSQL\) 1[7-9]\.' || mediu 'cere PostgreSQL >= 17'
command -v node >/dev/null || mediu 'node lipsa'
unset PGURI PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PSQLRC PGTARGETSESSIONATTRS
mkdir -p "$ROOT/.tmp"
D="$(mktemp -d "$ROOT/.tmp/erp-concurenta.XXXXXXXX")"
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
PS=("$PSQL" -X -q -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U postgres -d erp)
q() { "${PS[@]}" -tAc "$1" | tr -d '\r'; }

u() { printf '00000000-0000-4000-8000-%012d' "$1"; }
E1="$(u 400)"; E2="$(u 401)"
# contextul unui apel ERP: rolul authenticated + ambele surse ale lui auth.uid()
jwt() {
  printf "SET LOCAL ROLE authenticated;\n"
  printf "SELECT set_config('request.jwt.claims', '{\"sub\":\"%s\"}', true);\n" "$1"
  printf "SELECT set_config('request.jwt.claim.sub', '%s', true);\n" "$1"
}
# apel sincron intr-o tranzactie proprie; tipareste valoarea ultimei instructiuni
apel() { { printf 'BEGIN;\n'; jwt "$1"; printf '%s;\nCOMMIT;\n' "$2"; } | "${PS[@]}" -tA -f - 2>&1 | tr -d '\r' | grep -v '^$' | grep -v '^set_config' | tail -n 1; }
# A: coproces psql cu tranzactia tinuta deschisa
deschideA() {
  coproc A { "$PSQL" -X -q -w -v ON_ERROR_STOP=0 -h 127.0.0.1 -p "$PORT" -U postgres -d erp -v application_name=erp_A -f - 2>&1 1>"$A_OUT"; }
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
# B: apelul ERP in fundal (application_name = erp_B), cu rezultatul si SQLSTATE in fisiere
B_PID=''
pornesteB() {
  { printf 'BEGIN;\n'; jwt "$1"; printf '%s;\n' "$2"; printf '\\warn B_STARE :SQLSTATE\nCOMMIT;\n'; } > "$D/B.sql"
  ( PGAPPNAME=erp_B "$PSQL" -X -q -w -v ON_ERROR_STOP=0 -h 127.0.0.1 -p "$PORT" -U postgres -d erp -tA -f "$D/B.sql" > "$D/B.out" 2> "$D/B.err" ) &
  B_PID=$!
}
# dovada ca B ASTEAPTA un lock (fara sleep: interogari repetate, cel mult ~400)
asteaptaB() {
  local i n
  for i in $(seq 1 400); do
    n="$(q "SELECT count(*) FROM pg_stat_activity WHERE application_name = 'erp_B' AND wait_event_type = 'Lock'")"
    [ "$n" = 1 ] && return 0
    kill -0 "$B_PID" 2>/dev/null || return 1
  done
  return 1
}
rezultatB() { wait "$B_PID"; B_REZ="$(tr -d '\r' < "$D/B.out" | grep -v '^$' | grep -v '^set_config' | tail -n 1)"; B_STARE="$(tr -d '\r' < "$D/B.err" | sed -n 's/^B_STARE //p' | tail -n 1)"; }
LOCK_PERSOANA() { printf "SELECT pg_advisory_xact_lock(hashtextextended('portal.persoana:%s', 0));" "$1"; }

echo "0. cluster efemer + fixture-ul probei PGlite (F1a + F1c + date) + 20270307a ca runnerul"
if [ -n "${ERP_MUTANT:-}" ]; then
  echo "     MUTANT DE CONCURENTA: observatia fara reverificare dupa lock-uri (asteptat: cel putin un NU, pe E3)"
  node "$ROOT/scripts/pglite/test_portal_erp_local.mjs" --sectiune niciuna --scrie-fixture "$D/fixture.sql" --mutant > "$D/fixture.log" 2>&1
else
  node "$ROOT/scripts/pglite/test_portal_erp_local.mjs" --sectiune niciuna --scrie-fixture "$D/fixture.sql" > "$D/fixture.log" 2>&1
fi
ok $? "fixture-ul scris de proba PGlite (--scrie-fixture)"
"$PG_BIN/initdb$EXE" -D "$DATA" -U postgres --auth=trust --encoding=UTF8 --locale="$LOCALE" >"$D/init.log" 2>&1 || { tail -5 "$D/init.log"; mediu 'initdb'; }
OPT="-p $PORT -c listen_addresses=127.0.0.1"
if [[ "${ERP_UNIX_SOCKET:-}" == "da" ]]; then OPT="$OPT -c unix_socket_directories=''"; fi
"$PG_BIN/pg_ctl$EXE" -D "$DATA" -l "$D/postgres.log" -w -t 60 start -o "$OPT" >"$D/start.log" 2>&1 || { tail -20 "$D/postgres.log" 2>/dev/null; mediu 'pornirea clusterului'; }
"$PSQL" -X -q -w -h 127.0.0.1 -p "$PORT" -U postgres -d postgres -c 'CREATE DATABASE erp' >/dev/null || mediu 'CREATE DATABASE'
echo "     server: $(q 'SELECT version()' | cut -c1-40)"
"${PS[@]}" -f "$D/fixture.sql" > "$D/fixture_load.log" 2>&1; ok $? "fixture + securizarea + 20270305a + date + 20270306b + 20270307a (runner: marcaj legat de txid, READ COMMITTED)"
egal t "$(q "SELECT has_function_privilege('authenticated', 'public.fn_portal_concediu_depune(uuid, date, date)', 'EXECUTE')")" "migrarea ERP aplicata pe PostgreSQL real"
egal 21 "$(apel "$E1" "SELECT drept_zile FROM public.fn_portal_concediu_sold()")" "contul ERP vede soldul (control)"
deschideA

echo "E1. depunerea ERP asteapta lock-ul persoanei; contul e banat intre timp"
pasA E1A 'BEGIN;' "$(LOCK_PERSOANA 400)"; egal 00000 "$A_STARE" "E1: A tine lock-ul persoanei 400"
pornesteB "$E1" "SELECT public.fn_portal_concediu_depune('$(u 9301)'::uuid, '2027-09-06', '2027-09-07')"
asteaptaB; ok $? "E1: depunerea asteapta (pg_stat_activity: Lock)"
pasA E1B "UPDATE auth.users SET banned_until = now() + interval '1 day' WHERE id = '$E1';" 'COMMIT;'; egal 00000 "$A_STARE" "E1: A baneaza contul si COMMIT"
rezultatB; egal 42501 "$B_STARE" "E1: depunerea care astepta -> refuz (identitatea reverificata dupa lock)"
egal 0 "$(q "SELECT count(*) FROM public.hr_cereri_concediu WHERE portal_cheie = '$(u 9301)'")" "E1: nicio cerere scrisa"
q "UPDATE auth.users SET banned_until = NULL WHERE id = '$E1'" > /dev/null

echo "E2. depunerea ERP asteapta; fisa e incheiata intre timp"
pasA E2A 'BEGIN;' "$(LOCK_PERSOANA 401)"; egal 00000 "$A_STARE" "E2: A tine lock-ul persoanei 401"
pornesteB "$E2" "SELECT public.fn_portal_concediu_depune('$(u 9302)'::uuid, '2027-09-06', '2027-09-07')"
asteaptaB; ok $? "E2: depunerea asteapta"
pasA E2B "UPDATE public.employees SET termination_date = (now() AT TIME ZONE 'Europe/Bucharest')::date WHERE id = 401;" 'COMMIT;'; egal 00000 "$A_STARE" "E2: A incheie fisa si COMMIT"
rezultatB; egal 42501 "$B_STARE" "E2: depunerea care astepta -> refuz (fisa reverificata dupa lock)"
egal 0 "$(q "SELECT count(*) FROM public.hr_cereri_concediu WHERE portal_cheie = '$(u 9302)'")" "E2: nicio cerere scrisa"
q "UPDATE public.employees SET termination_date = NULL WHERE id = 401" > /dev/null

echo "E3. observatia ERP asteapta; contul e banat intre timp"
N0="$(q "SELECT count(*) FROM public.notifications")"
pasA E3A 'BEGIN;' "$(LOCK_PERSOANA 400)"; egal 00000 "$A_STARE" "E3: A tine lock-ul persoanei 400"
pornesteB "$E1" "SELECT public.fn_portal_observatie_depune('$(u 9303)'::uuid, (now() AT TIME ZONE 'Europe/Bucharest')::date, 'alta', 'dupa ban', NULL)"
asteaptaB; ok $? "E3: observatia asteapta"
pasA E3B "UPDATE auth.users SET banned_until = now() + interval '1 day' WHERE id = '$E1';" 'COMMIT;'; egal 00000 "$A_STARE" "E3: A baneaza contul si COMMIT"
rezultatB; egal 42501 "$B_STARE" "E3: observatia care astepta -> refuz"
egal "0|$N0" "$(q "SELECT (SELECT count(*) FROM public.portal_observatii WHERE cheie_client = '$(u 9303)') || '|' || (SELECT count(*) FROM public.notifications)")" "E3: nicio observatie, nicio notificare"
q "UPDATE auth.users SET banned_until = NULL WHERE id = '$E1'" > /dev/null

echo "E4. anularea proprie asteapta randul cererii; contul e banat intre timp"
C4="$(apel "$E1" "SELECT public.fn_portal_concediu_depune('$(u 9304)'::uuid, '2027-10-04', '2027-10-05')->>'id'")"
V4="$(q "SELECT versiune FROM public.hr_cereri_concediu WHERE id = ${C4:-0}")"
egal depusa "$(q "SELECT status FROM public.hr_cereri_concediu WHERE id = ${C4:-0}")" "E4: cererea ERP depusa (control)"
pasA E4A 'BEGIN;' "SELECT 1 FROM public.hr_cereri_concediu WHERE id = ${C4:-0} FOR UPDATE;"; egal 00000 "$A_STARE" "E4: A tine randul cererii"
pornesteB "$E1" "SELECT public.fn_portal_concediu_anuleaza(${C4:-0}, ${V4:-0})"
asteaptaB; ok $? "E4: anularea asteapta"
pasA E4B "UPDATE auth.users SET banned_until = now() + interval '1 day' WHERE id = '$E1';" 'COMMIT;'; egal 00000 "$A_STARE" "E4: A baneaza contul si COMMIT"
rezultatB; egal 42501 "$B_STARE" "E4: anularea care astepta -> refuz"
egal "depusa|${V4:-?}" "$(q "SELECT status || '|' || versiune FROM public.hr_cereri_concediu WHERE id = ${C4:-0}")" "E4: cererea neschimbata (stare, versiune)"
q "UPDATE auth.users SET banned_until = NULL WHERE id = '$E1'" > /dev/null

echo "E5. depunerea ERP asteapta; contul e declasificat (conturi_tip) intre timp"
pasA E5A 'BEGIN;' "$(LOCK_PERSOANA 401)"; egal 00000 "$A_STARE" "E5: A tine lock-ul persoanei 401"
pornesteB "$E2" "SELECT public.fn_portal_concediu_depune('$(u 9305)'::uuid, '2027-11-08', '2027-11-09')"
asteaptaB; ok $? "E5: depunerea asteapta"
pasA E5B "UPDATE public.conturi_tip SET tip = 'neaprobat' WHERE auth_user_id = '$E2';" 'COMMIT;'; egal 00000 "$A_STARE" "E5: A declasifica contul si COMMIT"
rezultatB; egal 42501 "$B_STARE" "E5: depunerea care astepta -> refuz"
egal 0 "$(q "SELECT count(*) FROM public.hr_cereri_concediu WHERE portal_cheie = '$(u 9305)'")" "E5: nicio cerere scrisa"
q "UPDATE public.conturi_tip SET tip = 'erp' WHERE auth_user_id = '$E2'" > /dev/null

echo "E6. CONTROL: depunerea asteapta; A elibereaza fara schimbari"
pasA E6A 'BEGIN;' "$(LOCK_PERSOANA 400)"; egal 00000 "$A_STARE" "E6: A tine lock-ul persoanei 400"
pornesteB "$E1" "SELECT public.fn_portal_concediu_depune('$(u 9306)'::uuid, '2027-11-15', '2027-11-16')->>'stare'"
asteaptaB; ok $? "E6: depunerea asteapta"
pasA E6B 'COMMIT;'; egal 00000 "$A_STARE" "E6: A COMMIT fara schimbari"
rezultatB; egal "depusa" "$B_REZ" "E6: depunerea care astepta reuseste"
egal 1 "$(q "SELECT count(*) FROM public.hr_cereri_concediu WHERE portal_cheie = '$(u 9306)'")" "E6: exact o cerere"

inchideA; ok $? "sesiunea A inchisa curat"
echo "gata: $esec abateri"
