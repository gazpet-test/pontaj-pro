#!/usr/bin/env bash
# Proba de CONCURENTA a migrarii 20270307c (pozele prin functia edge poze-upload) pe un PostgreSQL 17 REAL si EFEMER: cluster nou intr-un dosar
# temporar din worktree (.tmp/poze-concurenta.*), doar 127.0.0.1, port dedicat, auth trust, fara nicio baza externa, fara credentiale.
# PGlite (o singura conexiune) nu poate proba asta; scripts/pglite/test_poze_upload_local.mjs face restul, secvential.
# Doua sesiuni REALE (forma probei 20270307b): A = coproces psql cu tranzactia deschisa (bariera prin marcaje \warn, fara sleep); B = apel in
# FUNDAL, a carui asteptare se dovedeste in pg_stat_activity (wait_event_type = Lock, application_name = poze_B) inainte de COMMIT-ul lui A; apoi
# se citeste rezultatul ACELUIASI apel B.
# SCENARII (asteptarile scrise de mana; id-urile = fixture-ul probei PGlite):
#   C1  (Jakarinos r1 P1) A = incheierea 'respins' a cererii K (randul blocat, necomis); B = reluarea fn_poze_upload_cere(K) de catre autor ASTEAPTA
#       randul; A COMMIT -> B = POZE_RESPINSA (decizia pe starea comisa), NU POZE_STARE (citire veche + UPDATE fara rezultat).
#   C2  la fel cu incheierea 'confirmat' (obiectele puse ca Storage) -> B intoarce 'confirmat' cu calea finala.
#   C3  (L01, cota) R1 are 9 cereri deschise; A = o cerere noua a lui R1 necomisa (tine lacatul autorului); B = alta cerere noua a lui R1 asteapta;
#       A COMMIT -> B = POZE_LIMITA (a 11-a).
#   C4  A tine lacatul autorului T1; cererea lui T1 asteapta; A EXPIRA sesiunea de 15 minute a lui T1 si COMMIT -> 42501, nimic scris.
#   C5  CONTROL: la fel, A COMMIT fara schimbari -> cererea reuseste (asteptarea nu e motivul refuzului).
# Mutantul de concurenta (POZE_MUTANT=1: cererea fara blocarea randului): scriptul TREBUIE sa pice pe C1 / C2.
# Utilizare (Git Bash pe Windows): PG_BIN=/c/Users/Public/pgsql/bin LOCALE=C bash scripts/portal/test_poze_concurenta_pg17.sh
# Variabile: PG_BIN, POZE_PORT (implicit 5997), LOCALE (implicit C.UTF-8). Iesire: 0 = toate asteptarile; 1 = cel putin una nu; 2 = mediu.
set -u
set -o pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/17/bin}"
PORT="${POZE_PORT:-5997}"
LOCALE="${LOCALE:-C.UTF-8}"
mediu() { echo "MEDIU: $*" >&2; exit 2; }
[[ "$PORT" =~ ^[0-9]+$ ]] || mediu 'port numeric necesar'
EXE=""; [[ -x "$PG_BIN/initdb.exe" ]] && EXE=".exe"
[[ -x "$PG_BIN/initdb$EXE" ]] || mediu "PostgreSQL lipsa ($PG_BIN)"
"$PG_BIN/postgres$EXE" --version | grep -Eq 'PostgreSQL\) 1[7-9]\.' || mediu 'cere PostgreSQL >= 17'
command -v node >/dev/null || mediu 'node lipsa'
unset PGURI PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PSQLRC PGTARGETSESSIONATTRS
mkdir -p "$ROOT/.tmp"
D="$(mktemp -d "$ROOT/.tmp/poze-concurenta.XXXXXXXX")"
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
PS=("$PSQL" -X -q -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U postgres -d poze)
q() { "${PS[@]}" -tAc "$1" | tr -d '\r'; }

u() { printf '00000000-0000-4000-8000-%012d' "$1"; }
E1="$(u 501)"; R1="$(u 503)"; H1="$(u 506)"; T1="$(u 520)"
jwt() {
  printf "SET LOCAL ROLE %s;\n" "$1"
  if [ -n "$2" ]; then
    if [ -n "${3:-}" ]; then printf "SELECT set_config('request.jwt.claims', '{\"sub\":\"%s\",\"session_id\":\"%s\"}', true);\n" "$2" "$3"
    else printf "SELECT set_config('request.jwt.claims', '{\"sub\":\"%s\"}', true);\n" "$2"; fi
    printf "SELECT set_config('request.jwt.claim.sub', '%s', true);\n" "$2"
  fi
}
apel() { { printf 'BEGIN;\n'; jwt "$1" "$2" "${3:-}"; printf '%s;\nCOMMIT;\n' "$4"; } | "${PS[@]}" -tA -f - 2>&1 | tr -d '\r' | grep -v '^$' | grep -v '^set_config' | tail -n 1; }
hex() { node -e "process.stdout.write(require('crypto').randomBytes($1).toString('hex'))"; }
uuidnou() { node -e "process.stdout.write(require('crypto').randomUUID())"; }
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
deschideA() {
  coproc A { "$PSQL" -X -q -w -v ON_ERROR_STOP=0 -h 127.0.0.1 -p "$PORT" -U postgres -d poze -v application_name=poze_A -f - 2>&1 1>"$A_OUT"; }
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
B_PID=''
pornesteB() {
  { printf 'BEGIN;\n'; jwt "$1" "$2" "$3"; printf '%s;\n' "$4"; printf '\\warn B_STARE :SQLSTATE\nCOMMIT;\n'; } > "$D/B.sql"
  ( PGAPPNAME=poze_B "$PSQL" -X -q -w -v ON_ERROR_STOP=0 -h 127.0.0.1 -p "$PORT" -U postgres -d poze -tA -f "$D/B.sql" > "$D/B.out" 2> "$D/B.err" ) &
  B_PID=$!
}
asteaptaB() {
  local i n
  for i in $(seq 1 400); do
    n="$(q "SELECT count(*) FROM pg_stat_activity WHERE application_name = 'poze_B' AND wait_event_type = 'Lock'")"
    [ "$n" = 1 ] && return 0
    kill -0 "$B_PID" 2>/dev/null || return 1
  done
  return 1
}
# rezultatul lui B: valoarea, SQLSTATE si mesajul erorii (primul cuvant dupa ERROR:)
rezultatB() {
  wait "$B_PID"
  B_REZ="$(tr -d '\r' < "$D/B.out" | grep -v '^$' | grep -v '^set_config' | tail -n 1)"
  B_STARE="$(tr -d '\r' < "$D/B.err" | sed -n 's/^B_STARE //p' | tail -n 1)"
  B_MESAJ="$(tr -d '\r' < "$D/B.err" | grep 'ERROR:' | sed -n 's/^.*ERROR: *\([A-Z_][A-Z_]*\).*$/\1/p' | tail -n 1)"
}
CERE() { printf "SELECT public.fn_poze_upload_cere('probe', %s, '%s', %s)" "$1" "$2" "$3"; }
# o cerere emisa a lui E1 pe proba 91; intoarce calea de asteptare
cereE1() { apel authenticated "$E1" '' "$(CERE 91 "$1" "$2")->>'cale_incarcare'"; }
SHA="$(node -e "process.stdout.write('a'.repeat(64))")"

echo "0. cluster efemer + fixture-ul probei PGlite (baza Probe + 20270307b + Storage + porti Izometrie de proba) + 20270307c ca runnerul"
if [ -n "${POZE_MUTANT:-}" ]; then
  echo "     MUTANT DE CONCURENTA: cererea fara blocarea randului (asteptat: cel putin un NU, pe C1 / C2)"
  node "$ROOT/scripts/pglite/test_poze_upload_local.mjs" --sectiune niciuna --scrie-fixture "$D/fixture.sql" --mutant > "$D/fixture.log" 2>&1
else
  node "$ROOT/scripts/pglite/test_poze_upload_local.mjs" --sectiune niciuna --scrie-fixture "$D/fixture.sql" > "$D/fixture.log" 2>&1
fi
ok $? "fixture-ul scris de proba PGlite (--scrie-fixture)"
"$PG_BIN/initdb$EXE" -D "$DATA" -U postgres --auth=trust --encoding=UTF8 --locale="$LOCALE" >"$D/init.log" 2>&1 || { tail -5 "$D/init.log"; mediu 'initdb'; }
"$PG_BIN/pg_ctl$EXE" -D "$DATA" -l "$D/postgres.log" -w -t 60 start -o "-p $PORT -c listen_addresses=127.0.0.1" >"$D/start.log" 2>&1 || { tail -20 "$D/postgres.log" 2>/dev/null; mediu 'pornirea clusterului'; }
"$PSQL" -X -q -w -h 127.0.0.1 -p "$PORT" -U postgres -d postgres -c 'CREATE DATABASE poze' >/dev/null || mediu 'CREATE DATABASE'
echo "     server: $(q 'SELECT version()' | cut -c1-40)"
"${PS[@]}" -f "$D/fixture.sql" > "$D/fixture_load.log" 2>&1; ok $? "fixture + 20270307b + scheletul + 20270307c (runner: marcaj legat de txid, READ COMMITTED)"
egal t "$(q "SELECT has_function_privilege('teren', 'public.fn_poze_upload_cere(text, bigint, uuid, integer)', 'EXECUTE')")" "migrarea 20270307c aplicata pe PostgreSQL real"
intraTeren "$T1" 520 'TEREN ACTIV'; ok $? "T1: activare + login + sesiune (fluxul F1c real)"; SID_T1="$SID"
deschideA

echo "C1. reluarea cererii K asteapta randul blocat de o incheiere 'respins'; decizia pe starea comisa"
K1="$(uuidnou)"; C="$(cereE1 "$K1" 500)"
egal "probe/91" "$(printf '%s' "$C" | cut -d/ -f1-2)" "C1: cererea K emisa (control)"
pasA C1A 'BEGIN;' 'SET LOCAL ROLE service_role;' "SELECT public.fn_poze_upload_incheie('$K1', 'respins', 'continut', NULL);"; egal 00000 "$A_STARE" "C1: A incheie 'respins' (necomis)"
pornesteB authenticated "$E1" '' "$(CERE 91 "$K1" 500)->>'stare'"
asteaptaB; ok $? "C1: reluarea asteapta randul (pg_stat_activity: Lock)"
pasA C1B 'COMMIT;'; egal 00000 "$A_STARE" "C1: A COMMIT"
rezultatB; egal PT409 "$B_STARE" "C1: SQLSTATE"; egal POZE_RESPINSA "$B_MESAJ" "C1: reluarea vede starea comisa (nu POZE_STARE)"

echo "C2. la fel, cu incheierea 'confirmat' -> reluarea intoarce calea finala"
K2="$(uuidnou)"; C2="$(cereE1 "$K2" 500)"; PZ="$(printf '%s' "$C2" | cut -d/ -f3 | cut -d. -f1)"
q "INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('poze-incarcare', '$C2', '{\"size\": 500, \"mimetype\": \"image/jpeg\"}'), ('probe-citiri', 'teren/91/$PZ.jpg', '{\"size\": 500, \"mimetype\": \"image/jpeg\"}')" > /dev/null
pasA C2A 'BEGIN;' 'SET LOCAL ROLE service_role;' "SELECT public.fn_poze_upload_incheie('$K2', 'confirmat', NULL, '$SHA');"; egal 00000 "$A_STARE" "C2: A incheie 'confirmat' (necomis)"
pornesteB authenticated "$E1" '' "$(CERE 91 "$K2" 500)->>'cale'"
asteaptaB; ok $? "C2: reluarea asteapta randul"
pasA C2B 'COMMIT;'; egal 00000 "$A_STARE" "C2: A COMMIT"
rezultatB; egal 00000 "$B_STARE" "C2: SQLSTATE"; egal "teren/91/$PZ.jpg" "$B_REZ" "C2: reluarea intoarce calea finala confirmata"

echo "C3. cota (10 deschise): doua cereri noi concurente ale lui R1, la 9 deschise"
for i in 1 2 3 4 5 6 7 8 9; do apel authenticated "$R1" '' "$(CERE 91 "$(uuidnou)" 100)->>'stare'" > /dev/null; done
egal 9 "$(q "SELECT count(*) FROM public.poze_upload_jurnal WHERE autor = '$R1' AND stare = 'emis'")" "C3: 9 cereri deschise (control)"
pasA C3A 'BEGIN;' 'SET LOCAL ROLE authenticated;' "SELECT set_config('request.jwt.claim.sub', '$R1', true);" "SELECT public.fn_poze_upload_cere('probe', 91, '$(uuidnou)', 100);"
egal 00000 "$A_STARE" "C3: A a 10-a cerere (necomisa, tine lacatul autorului)"
pornesteB authenticated "$R1" '' "$(CERE 91 "$(uuidnou)" 100)->>'stare'"
asteaptaB; ok $? "C3: a 11-a cerere asteapta lacatul autorului"
pasA C3B 'COMMIT;'; egal 00000 "$A_STARE" "C3: A COMMIT"
rezultatB; egal PT429 "$B_STARE" "C3: SQLSTATE"; egal POZE_LIMITA "$B_MESAJ" "C3: a 11-a -> POZE_LIMITA (numarata dupa lacat)"
egal 10 "$(q "SELECT count(*) FROM public.poze_upload_jurnal WHERE autor = '$R1' AND stare = 'emis'")" "C3: exact 10 deschise"

LOCK_T1="SELECT pg_advisory_xact_lock(hashtextextended('poze_upload.autor:$T1', 0));"
echo "C4. cererea lui T1 asteapta lacatul autorului; sesiunea de 15 minute expira intre timp"
K4="$(uuidnou)"
pasA C4A 'BEGIN;' "$LOCK_T1"; egal 00000 "$A_STARE" "C4: A tine lacatul autorului T1"
pornesteB teren "$T1" "$SID_T1" "$(CERE 94 "$K4" 300)->>'stare'"
asteaptaB; ok $? "C4: cererea asteapta"
pasA C4B "UPDATE public.portal_sesiuni SET creata_la = creata_la - interval '16 minutes', tichet_expira_la = tichet_expira_la - interval '16 minutes', expira_la = expira_la - interval '16 minutes', pornita_la = pornita_la - interval '16 minutes' WHERE session_id = '$SID_T1';" 'COMMIT;'
egal 00000 "$A_STARE" "C4: A expira sesiunea lui T1 si COMMIT"
rezultatB; egal 42501 "$B_STARE" "C4: cererea care astepta -> refuz (poarta reevaluata dupa lacat)"
egal 0 "$(q "SELECT count(*) FROM public.poze_upload_jurnal WHERE cheie = '$K4'")" "C4: nimic scris"

intraTeren "$T1" 520 'TEREN ACTIV'; ok $? "T1: sesiune noua"; SID_T1="$SID"
echo "C5. CONTROL: cererea lui T1 asteapta; A elibereaza fara schimbari"
pasA C5A 'BEGIN;' "$LOCK_T1"; egal 00000 "$A_STARE" "C5: A tine lacatul autorului T1"
pornesteB teren "$T1" "$SID_T1" "$(CERE 94 "$(uuidnou)" 300)->>'stare'"
asteaptaB; ok $? "C5: cererea asteapta"
pasA C5B 'COMMIT;'; egal 00000 "$A_STARE" "C5: A COMMIT fara schimbari"
rezultatB; egal emis "$B_REZ" "C5: cererea care astepta reuseste"

inchideA; ok $? "sesiunea A inchisa curat"
echo "gata: $esec abateri"
