#!/usr/bin/env bash
# Proba de CONTRACT F1b (ecranele portalului angajat) pe un PostgreSQL 17 REAL si EFEMER: cluster nou intr-un dosar temporar din worktree,
# doar 127.0.0.1, port dedicat, fara credentiale, fara nicio baza externa. Nu atinge productia sau clona.
# Pasii: initdb (superuser postgres, auth trust) -> fixture-ul probei F1a (identitati sintetice) -> 20270305a + 20270305b ca runnerul
# (tranzactie READ COMMITTED + marcajul legat de txid) -> 03_test.sql generat de scripts/portal/test_f1b_contract.mjs din apelurile REALE
# ale ecranelor (functie + cheile trimise + rolul) -> fiecare pas scrie NOTICE OK / NU. La final clusterul se opreste; dosarul ramane ca dovada.
# Utilizare (Git Bash pe Windows):
#   PG_BIN=/c/Users/Public/pgsql/bin LOCALE=C bash scripts/portal/test_f1b_contract_pg17.sh
# Variabile: PG_BIN (implicit /usr/lib/postgresql/17/bin), F1B_PORT (implicit 5997), LOCALE (implicit C.UTF-8),
#   F1B_UNIX_SOCKET=nu (implicit pe Windows: fara optiunea unix_socket_directories, pe care binarele Windows nu o accepta goala).
# Iesire: 0 = toate OK; 1 = cel putin un NU / pas lipsa; 2 = mediu.
set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/17/bin}"
PORT="${F1B_PORT:-5997}"
LOCALE="${LOCALE:-C.UTF-8}"
mediu() { echo "MEDIU: $*" >&2; exit 2; }
[[ "$PORT" =~ ^[0-9]+$ ]] || mediu 'port numeric necesar'
EXE=""; [[ -x "$PG_BIN/initdb.exe" ]] && EXE=".exe"
[[ -x "$PG_BIN/initdb$EXE" ]] || mediu "PostgreSQL lipsa ($PG_BIN)"
"$PG_BIN/postgres$EXE" --version | grep -Eq 'PostgreSQL\) 1[7-9]\.' || mediu 'cere PostgreSQL >= 17'
command -v node >/dev/null || mediu 'node lipsa'
unset PGURI PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PSQLRC PGTARGETSESSIONATTRS
mkdir -p "$ROOT/.tmp"
DIR="$(mktemp -d "$ROOT/.tmp/f1b-contract.XXXXXXXX")"
DATA="$DIR/data"
curata() {
  if [[ -f "$DATA/postmaster.pid" ]]; then "$PG_BIN/pg_ctl$EXE" -D "$DATA" -m fast -w stop >"$DIR/stop.log" 2>&1 || true; fi
  echo "Artefacte: $DIR"
}
trap curata EXIT
node "$ROOT/scripts/portal/test_f1b_contract.mjs" --scrie "$DIR/sql" >"$DIR/generare.log" 2>&1 || { cat "$DIR/generare.log"; echo "NU  generarea / acoperirea apelurilor din ecrane"; exit 1; }
"$PG_BIN/initdb$EXE" -D "$DATA" -U postgres --auth=trust --encoding=UTF8 --locale="$LOCALE" >"$DIR/init.log" 2>&1 || { tail -5 "$DIR/init.log"; mediu 'initdb'; }
OPT="-p $PORT -c listen_addresses=127.0.0.1"
if [[ "${F1B_UNIX_SOCKET:-}" == "da" ]]; then OPT="$OPT -c unix_socket_directories=''"; fi
"$PG_BIN/pg_ctl$EXE" -D "$DATA" -l "$DIR/postgres.log" -w -t 60 start -o "$OPT" >"$DIR/start.log" 2>&1 || { tail -20 "$DIR/postgres.log" 2>/dev/null; mediu 'pornirea clusterului'; }
PS=("$PG_BIN/psql$EXE" -X -q -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U postgres -d postgres)
echo "server: $("${PS[@]}" -tAc 'SELECT version()' | tr -d '\r' | cut -c1-40)"
"${PS[@]}" -f "$DIR/sql/01_fixture.sql" >"$DIR/01.log" 2>&1 || { tail -20 "$DIR/01.log"; echo "NU  fixture-ul"; exit 1; }
echo "OK  fixture-ul F1a incarcat"
"${PS[@]}" -f "$DIR/sql/02_migrari.sql" >"$DIR/02.log" 2>&1 || { tail -20 "$DIR/02.log"; echo "NU  20270305a / 20270305b ca runnerul"; exit 1; }
echo "OK  20270305a + 20270305b aplicate ca runnerul (marcaj legat de txid, READ COMMITTED)"
"${PS[@]}" -f "$DIR/sql/03_test.sql" >"$DIR/03.out" 2>"$DIR/03.err" || { tail -20 "$DIR/03.err"; echo "NU  rularea testului"; exit 1; }
tr -d '\r' <"$DIR/03.err" | sed -n 's/^.*NOTICE:  //p' >"$DIR/rezultate.txt"
sed 's/^/  /' "$DIR/rezultate.txt"
NR_OK=$(grep -c '^OK ' "$DIR/rezultate.txt" || true); NR_NU=$(grep -c '^NU ' "$DIR/rezultate.txt" || true)
NR_PASI=$(grep -c '^DO \$p\$' "$DIR/sql/03_test.sql" || true)
echo "REZULTAT (PostgreSQL real): $NR_OK OK, $NR_NU NU, $NR_PASI pasi; acoperire: $(tr -d '\r' <"$DIR/sql/acoperire.txt")"
[[ "$NR_NU" == 0 && "$NR_OK" == "$NR_PASI" ]] || exit 1
