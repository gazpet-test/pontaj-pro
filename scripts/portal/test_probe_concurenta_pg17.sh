#!/usr/bin/env bash
# Proba de CONCURENTA a migrarii 20270307b (Probe teren, deschiderea pentru rolul teren) pe un PostgreSQL 17 REAL si EFEMER: cluster nou intr-un
# dosar temporar din worktree (.tmp/probe-concurenta.*), doar 127.0.0.1, port dedicat, auth trust, fara nicio baza externa, fara credentiale.
# PGlite (o singura conexiune) nu poate proba asta; scripts/pglite/test_probe_teren_opt_in_local.mjs face restul, secvential.
# Doua sesiuni REALE: A = coproces psql care tine tranzactia deschisa (bariera prin marcaje \warn, fara sleep); B = apel in FUNDAL al unui cont
# (teren cu sesiunea de 15 minute, sau ERP), a carui asteptare se dovedeste in pg_stat_activity (wait_event_type = Lock, application_name =
# probe_B) inainte de COMMIT-ul lui A; apoi se citeste rezultatul ACELUIASI apel B (dupa lock, nu un apel nou).
# SCENARII (brief, cazul i; asteptarile scrise de mana; id-urile = fixture-ul probei PGlite):
#   C1  A tine lacatul global al scrierilor Probe; crearea unei probe de catre contul teren T1 asteapta; A EXPIRA sesiunea de 15 minute a lui T1
#       si COMMIT -> 42501, nicio proba creata (cheia nu apare in registru).
#   C2  la fel, pornirea probei 91 de catre T1; A REVOCA contul teren (conturi_teren = revocat) -> 42501, proba 91 ramane planificata.
#   C3  pornirea de catre contul ERP E1 (fara sesiune); A RETRAGE modulul probe_teren al lui E1 -> 42501, proba 91 ramane planificata.
#   C4  pornirea de catre contul teren TB; A BANEAZA contul -> 42501, proba 91 ramane planificata.
#   C5  CONTROL: pornirea de catre T1 asteapta; A COMMIT fara nicio schimbare -> pornirea REUSESTE (asteptarea nu e motivul refuzului).
# Mutantul de concurenta (PROBE_MUTANT=1: pornirea fara reverificarea de dupa writer): scriptul TREBUIE sa pice pe C2 / C3 / C4.
# Utilizare (Git Bash pe Windows): PG_BIN=/c/Users/Public/pgsql/bin LOCALE=C bash scripts/portal/test_probe_concurenta_pg17.sh
# Variabile: PG_BIN, PROBE_PORT (implicit 5996), LOCALE (implicit C.UTF-8), PROBE_UNIX_SOCKET=da (doar pe Linux: fara socket unix).
# Iesire: 0 = toate asteptarile se tin; 1 = cel putin una nu; 2 = mediu.
set -u
set -o pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/17/bin}"
PORT="${PROBE_PORT:-5996}"
LOCALE="${LOCALE:-C.UTF-8}"
mediu() { echo "MEDIU: $*" >&2; exit 2; }
[[ "$PORT" =~ ^[0-9]+$ ]] || mediu 'port numeric necesar'
EXE=""; [[ -x "$PG_BIN/initdb.exe" ]] && EXE=".exe"
[[ -x "$PG_BIN/initdb$EXE" ]] || mediu "PostgreSQL lipsa ($PG_BIN)"
"$PG_BIN/postgres$EXE" --version | grep -Eq 'PostgreSQL\) 1[7-9]\.' || mediu 'cere PostgreSQL >= 17'
command -v node >/dev/null || mediu 'node lipsa'
unset PGURI PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PSQLRC PGTARGETSESSIONATTRS
mkdir -p "$ROOT/.tmp"
D="$(mktemp -d "$ROOT/.tmp/probe-concurenta.XXXXXXXX")"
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
PS=("$PSQL" -X -q -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U postgres -d probe)
q() { "${PS[@]}" -tAc "$1" | tr -d '\r'; }

u() { printf '00000000-0000-4000-8000-%012d' "$1"; }
O1="$(u 500)"; E1="$(u 501)"; H1="$(u 506)"; T1="$(u 520)"; TB="$(u 523)"
# contextul unui apel: rolul SQL + ambele surse ale lui auth.uid() (+ session_id-ul GoTrue pentru teren)
jwt() {
  printf "SET LOCAL ROLE %s;\n" "$1"
  if [ -n "$2" ]; then
    if [ -n "${3:-}" ]; then printf "SELECT set_config('request.jwt.claims', '{\"sub\":\"%s\",\"session_id\":\"%s\"}', true);\n" "$2" "$3"
    else printf "SELECT set_config('request.jwt.claims', '{\"sub\":\"%s\"}', true);\n" "$2"; fi
    printf "SELECT set_config('request.jwt.claim.sub', '%s', true);\n" "$2"
  fi
}
# apel sincron intr-o tranzactie proprie; tipareste valoarea ultimei instructiuni
apel() { { printf 'BEGIN;\n'; jwt "$1" "$2" "${3:-}"; printf '%s;\nCOMMIT;\n' "$4"; } | "${PS[@]}" -tA -f - 2>&1 | tr -d '\r' | grep -v '^$' | grep -v '^set_config' | tail -n 1; }
hex() { node -e "process.stdout.write(require('crypto').randomBytes($1).toString('hex'))"; }
uuidnou() { node -e "process.stdout.write(require('crypto').randomUUID())"; }
# contul teren: activare C (cod pe hartie emis de HR, o data pe cont) + login + sesiune pornita (fluxul F1c real); intoarce SID
declare -A DISP CHEIE
intraTeren() {
  local cont="$1" emp="$2" nume="$3" cod tichet sid ok_
  if [ -z "${DISP[$cont]:-}" ]; then
    cod="$(apel authenticated "$H1" '' "SELECT public.fn_portal_activare_emite($emp, 'hartie')->>'cod'")"
    CHEIE[$cont]="$(hex 32)"
    DISP[$cont]="$(apel service_role '' '' "SELECT public.fn_portal_activare_confirma('$nume', NULL, '$cod', '${CHEIE[$cont]}', '583920', '$(hex 32)')->>'dispozitiv_id'")"
  fi
  tichet="$(apel service_role '' '' "SELECT public.fn_portal_login('${DISP[$cont]}'::uuid, '${CHEIE[$cont]}', '$nume', '583920', '$(hex 32)')->>'tichet'")"
  sid="$(uuidnou)"
  ok_="$(apel teren "$cont" "$sid" "SELECT public.fn_portal_sesiune_porneste('$tichet')->>'ok'")"
  SID="$sid"; [ "$ok_" = "true" ]
}
# A: coproces psql cu tranzactia tinuta deschisa
deschideA() {
  coproc A { "$PSQL" -X -q -w -v ON_ERROR_STOP=0 -h 127.0.0.1 -p "$PORT" -U postgres -d probe -v application_name=probe_A -f - 2>&1 1>"$A_OUT"; }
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
# B: apelul in fundal (application_name = probe_B), cu rezultatul si SQLSTATE in fisiere
B_PID=''
pornesteB() {
  { printf 'BEGIN;\n'; jwt "$1" "$2" "$3"; printf '%s;\n' "$4"; printf '\\warn B_STARE :SQLSTATE\nCOMMIT;\n'; } > "$D/B.sql"
  ( PGAPPNAME=probe_B "$PSQL" -X -q -w -v ON_ERROR_STOP=0 -h 127.0.0.1 -p "$PORT" -U postgres -d probe -tA -f "$D/B.sql" > "$D/B.out" 2> "$D/B.err" ) &
  B_PID=$!
}
# dovada ca B ASTEAPTA un lock (fara sleep: interogari repetate, cel mult ~400)
asteaptaB() {
  local i n
  for i in $(seq 1 400); do
    n="$(q "SELECT count(*) FROM pg_stat_activity WHERE application_name = 'probe_B' AND wait_event_type = 'Lock'")"
    [ "$n" = 1 ] && return 0
    kill -0 "$B_PID" 2>/dev/null || return 1
  done
  return 1
}
rezultatB() { wait "$B_PID"; B_REZ="$(tr -d '\r' < "$D/B.out" | grep -v '^$' | grep -v '^set_config' | tail -n 1)"; B_STARE="$(tr -d '\r' < "$D/B.err" | sed -n 's/^B_STARE //p' | tail -n 1)"; }
LOCK_SCRIERI="SELECT pg_advisory_xact_lock(hashtext('probe_teren_scriere'));"
PORNESTE() { printf "SELECT public.fn_probe_porneste(91, '[]'::jsonb, NULL, NULL, '%s')->>'ok'" "$1"; }
STARE91() { q "SELECT status || '|' || coalesce(faza_curenta, '-') FROM public.probe_calcule WHERE id = 91"; }

echo "0. cluster efemer + fixture-ul probei PGlite (F1a + F1c + calea ERP + E1 + E2a + date) + 20270307b ca runnerul"
if [ -n "${PROBE_MUTANT:-}" ]; then
  echo "     MUTANT DE CONCURENTA: pornirea fara reverificarea de dupa writer (asteptat: cel putin un NU, pe C2 / C3 / C4)"
  node "$ROOT/scripts/pglite/test_probe_teren_opt_in_local.mjs" --sectiune niciuna --scrie-fixture "$D/fixture.sql" --mutant > "$D/fixture.log" 2>&1
else
  node "$ROOT/scripts/pglite/test_probe_teren_opt_in_local.mjs" --sectiune niciuna --scrie-fixture "$D/fixture.sql" > "$D/fixture.log" 2>&1
fi
ok $? "fixture-ul scris de proba PGlite (--scrie-fixture)"
"$PG_BIN/initdb$EXE" -D "$DATA" -U postgres --auth=trust --encoding=UTF8 --locale="$LOCALE" >"$D/init.log" 2>&1 || { tail -5 "$D/init.log"; mediu 'initdb'; }
OPT="-p $PORT -c listen_addresses=127.0.0.1"
if [[ "${PROBE_UNIX_SOCKET:-}" == "da" ]]; then OPT="$OPT -c unix_socket_directories=''"; fi
"$PG_BIN/pg_ctl$EXE" -D "$DATA" -l "$D/postgres.log" -w -t 60 start -o "$OPT" >"$D/start.log" 2>&1 || { tail -20 "$D/postgres.log" 2>/dev/null; mediu 'pornirea clusterului'; }
"$PSQL" -X -q -w -h 127.0.0.1 -p "$PORT" -U postgres -d postgres -c 'CREATE DATABASE probe' >/dev/null || mediu 'CREATE DATABASE'
echo "     server: $(q 'SELECT version()' | cut -c1-40)"
"${PS[@]}" -f "$D/fixture.sql" > "$D/fixture_load.log" 2>&1; ok $? "fixture + F1a + F1c + 20270307a + 20261114a + 20261115a + date + 20270307b (runner: marcaj legat de txid, READ COMMITTED)"
egal t "$(q "SELECT has_function_privilege('teren', 'public.fn_probe_porneste(bigint, jsonb, numeric, text, text)', 'EXECUTE')")" "migrarea 20270307b aplicata pe PostgreSQL real"
intraTeren "$T1" 520 'TEREN ACTIV'; ok $? "T1: activare + login + sesiune (fluxul F1c real)"; SID_T1="$SID"
egal t "$(apel teren "$T1" "$SID_T1" "SELECT public.probe_teren_acces(true)")" "T1 cu sesiune: acces (control)"
egal 'planificata|-' "$(STARE91)" "proba 91 planificata (control)"
deschideA

echo "C1. crearea de catre T1 asteapta lacatul scrierilor; sesiunea de 15 minute expira intre timp"
K1="$(uuidnou)"
pasA C1A 'BEGIN;' "$LOCK_SCRIERI"; egal 00000 "$A_STARE" "C1: A tine lacatul global al scrierilor Probe"
pornesteB teren "$T1" "$SID_T1" "SELECT public.fn_probe_creeaza_teren(51, NULL, 'apa', 'gazpet', NULL, NULL, NULL, NULL, '$K1')"
asteaptaB; ok $? "C1: crearea asteapta (pg_stat_activity: Lock)"
pasA C1B "UPDATE public.portal_sesiuni SET creata_la = creata_la - interval '16 minutes', tichet_expira_la = tichet_expira_la - interval '16 minutes', expira_la = expira_la - interval '16 minutes', pornita_la = pornita_la - interval '16 minutes' WHERE session_id = '$SID_T1';" 'COMMIT;'
egal 00000 "$A_STARE" "C1: A expira sesiunea lui T1 si COMMIT"
rezultatB; egal 42501 "$B_STARE" "C1: crearea care astepta -> refuz (accesul reverificat dupa lock)"
egal 0 "$(q "SELECT count(*) FROM public.probe_teren_operatii WHERE cheie = '$K1'")" "C1: nicio proba creata"

intraTeren "$T1" 520 'TEREN ACTIV'; ok $? "T1: sesiune noua"; SID_T1="$SID"
echo "C2. pornirea de catre T1 asteapta; contul teren e revocat intre timp"
pasA C2A 'BEGIN;' "$LOCK_SCRIERI"; egal 00000 "$A_STARE" "C2: A tine lacatul scrierilor"
pornesteB teren "$T1" "$SID_T1" "$(PORNESTE "$(uuidnou)")"
asteaptaB; ok $? "C2: pornirea asteapta"
pasA C2B "UPDATE public.conturi_teren SET stare = 'revocat' WHERE auth_user_id = '$T1';" 'COMMIT;'; egal 00000 "$A_STARE" "C2: A revoca contul teren si COMMIT"
rezultatB; egal 42501 "$B_STARE" "C2: pornirea care astepta -> refuz"
egal 'planificata|-' "$(STARE91)" "C2: proba 91 neschimbata"
q "UPDATE public.conturi_teren SET stare = 'activ' WHERE auth_user_id = '$T1'" > /dev/null

echo "C3. pornirea de catre contul ERP E1 asteapta; modulul probe_teren ii e retras intre timp"
pasA C3A 'BEGIN;' "$LOCK_SCRIERI"; egal 00000 "$A_STARE" "C3: A tine lacatul scrierilor"
pornesteB authenticated "$E1" '' "$(PORNESTE "$(uuidnou)")"
asteaptaB; ok $? "C3: pornirea ERP asteapta"
pasA C3B "DELETE FROM public.user_module_access WHERE profile_id = '$E1' AND module = 'probe_teren';" 'COMMIT;'; egal 00000 "$A_STARE" "C3: A retrage modulul si COMMIT"
rezultatB; egal 42501 "$B_STARE" "C3: pornirea ERP care astepta -> refuz"
egal 'planificata|-' "$(STARE91)" "C3: proba 91 neschimbata"
q "INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$E1', 'probe_teren', 'editor')" > /dev/null

intraTeren "$TB" 523 'TEREN BANAT'; ok $? "TB: sesiune"; SID_TB="$SID"
echo "C4. pornirea de catre TB asteapta; contul e banat intre timp"
pasA C4A 'BEGIN;' "$LOCK_SCRIERI"; egal 00000 "$A_STARE" "C4: A tine lacatul scrierilor"
pornesteB teren "$TB" "$SID_TB" "$(PORNESTE "$(uuidnou)")"
asteaptaB; ok $? "C4: pornirea asteapta"
pasA C4B "UPDATE auth.users SET banned_until = now() + interval '1 day' WHERE id = '$TB';" 'COMMIT;'; egal 00000 "$A_STARE" "C4: A baneaza contul si COMMIT"
rezultatB; egal 42501 "$B_STARE" "C4: pornirea care astepta -> refuz"
egal 'planificata|-' "$(STARE91)" "C4: proba 91 neschimbata"

intraTeren "$T1" 520 'TEREN ACTIV'; ok $? "T1: sesiune noua"; SID_T1="$SID"
echo "C5. CONTROL: pornirea de catre T1 asteapta; A elibereaza fara schimbari"
pasA C5A 'BEGIN;' "$LOCK_SCRIERI"; egal 00000 "$A_STARE" "C5: A tine lacatul scrierilor"
pornesteB teren "$T1" "$SID_T1" "$(PORNESTE "$(uuidnou)")"
asteaptaB; ok $? "C5: pornirea asteapta"
pasA C5B 'COMMIT;'; egal 00000 "$A_STARE" "C5: A COMMIT fara schimbari"
rezultatB; egal true "$B_REZ" "C5: pornirea care astepta reuseste"
egal 'in_executie|umplere' "$(STARE91)" "C5: proba 91 pornita (umplere)"

inchideA; ok $? "sesiunea A inchisa curat"
echo "gata: $esec abateri"
