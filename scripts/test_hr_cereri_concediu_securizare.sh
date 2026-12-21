#!/usr/bin/env bash
# ============================================================================
# Harness SQL local — 20270304a_hr_cereri_concediu_securizare. EXCLUSIV pe un PostgreSQL 17 local dedicat (cluster nou in worktree,
# 127.0.0.1, fara credentiale / dump / BD externa). Nu atinge productia.
#   0. bootstrap: postgres NOSUPERUSER NOBYPASSRLS (ca proprietar al tabelelor, ca pe Supabase), anon / authenticated / service_role,
#      auth.uid() (claim-ul sub, apoi claims), istoricul runner-ului, schelet (supabase/tests/20270304a_hr_cereri_concediu_schelet.sql)
#   1. fisierul fara runner → garda refuza, nimic creat
#   2. preflight: abateri de la starea citita pe productie → refuz, starea identica
#   3. livrare prin scripts/livrare_migrare.sh (sha256 + gate 0e) → cod 0; datele cererilor neschimbate
#   4. teste SQL (supabase/tests/hr_cereri_concediu_securizare.test.sql) → 'TESTE SQL: TOATE OK'
#   5. concurenta cu doua sesiuni reale + bariera (B trebuie vazut BLOCAT pe lock-ul lui A): doua semnaturi MP pe aceeasi cerere →
#      exact una trece, cealalta CONFLICT_STARE; stergere vs semnatura HR → una trece, cealalta CERERE_INEXISTENTA / CONFLICT_STARE
#   6. reaplicarea prin runner → 11 (deja inregistrata)
#   7. revenirea: fara marcaj → refuz; prin runner → politicile si drepturile EXACT ca inainte (fotografia de la pasul 0), jurnalul cu
#      randuri pastrat ca arhiva; reaplicare (direct, cu marcaj) langa arhiva → testele SQL din nou pe o baza noua (pasul 8)
#   8. baza noua: aplicare → revenire cu jurnal gol → starea EXACTA → reaplicare → testele SQL
# Utilizare: bash scripts/test_hr_cereri_concediu_securizare.sh   Iesire: 0 PASS · 1 esec · 2 mediu
# Variabile: PG_BIN (implicit /usr/lib/postgresql/17/bin), HR_CONCEDII_TEST_PORT (implicit 5996), LOCALE (C.UTF-8).
# ============================================================================
set -Eeuo pipefail
umask 077
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/17/bin}"
PORT="${HR_CONCEDII_TEST_PORT:-5996}"
LOCALE="${LOCALE:-C.UTF-8}"
NUME=20270304a_hr_cereri_concediu_securizare
MIG="$ROOT/supabase/migrations/$NUME.sql"
REV="$ROOT/supabase/revenire/${NUME}_ROLLBACK.sql"
SCHELET="$ROOT/supabase/tests/20270304a_hr_cereri_concediu_schelet.sql"
TESTE="$ROOT/supabase/tests/hr_cereri_concediu_securizare.test.sql"
esec()  { echo "ESEC: $*" >&2; exit 1; }
mediu() { echo "MEDIU: $*" >&2; exit 2; }
ok()    { echo "OK   $*"; }
[[ "$PORT" =~ ^[0-9]+$ ]] || mediu 'port numeric necesar'
[[ -x "$PG_BIN/initdb" ]] || mediu "PostgreSQL 17 lipsa ($PG_BIN)"
[[ "$(id -u)" != 0 ]] || mediu 'ruleaza ca utilizator obisnuit (nu root)'
"$PG_BIN/postgres" --version | grep -Eq 'PostgreSQL\) 17\.' || mediu 'cere PG17'
unset PGURI PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PSQLRC PGTARGETSESSIONATTRS PGLOADBALANCEHOSTS
DIR="$(mktemp -d "$ROOT/.hr-concedii-test.XXXXXXXX")"
export TMPDIR="$DIR" PGPASSFILE="$DIR/fara-parola"
PIDS=()
curata() {
  local p; for p in "${PIDS[@]:-}"; do [[ -n "$p" ]] && kill "$p" 2>/dev/null || true; done
  if [[ -f "$DIR/data/postmaster.pid" ]]; then "$PG_BIN/pg_ctl" -D "$DIR/data" -m fast -w stop >"$DIR/stop.log" 2>&1 || true; fi
  echo "Artefacte: $DIR"
}
trap curata EXIT
"$PG_BIN/initdb" -D "$DIR/data" -U hrc_bootstrap --auth=trust --encoding=UTF8 --locale="$LOCALE" >"$DIR/init.log"
"$PG_BIN/pg_ctl" -D "$DIR/data" -l "$DIR/postgres.log" -w -t 30 start -o "-p $PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=''" >"$DIR/start.log"
ADMIN=("$PG_BIN/psql" -X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U hrc_bootstrap -d postgres)
"${ADMIN[@]}" -c 'CREATE ROLE postgres LOGIN NOSUPERUSER NOCREATEDB CREATEROLE NOREPLICATION NOBYPASSRLS' \
  -c 'CREATE ROLE anon NOLOGIN NOINHERIT' -c 'CREATE ROLE authenticated NOLOGIN NOINHERIT' -c 'CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS' \
  -c 'GRANT anon, authenticated, service_role TO postgres'

# baza: $1 = numele; schelet + istoricul runner-ului
baza_noua() {
  "${ADMIN[@]}" -c "DROP DATABASE IF EXISTS $1" -c "CREATE DATABASE $1 OWNER postgres" >/dev/null
  "${ADMIN[@]}" -d "$1" -c 'GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO postgres' -c 'GRANT ALL ON SCHEMA public TO postgres' >/dev/null
  "$PG_BIN/psql" -X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U postgres -d "$1" >/dev/null <<'SQL'
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$f$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, statements text[], name text, created_by text, idempotency_key text, rollback text[]);
SQL
  "$PG_BIN/psql" -X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U postgres -d "$1" -f "$SCHELET" >/dev/null
}
BAZA=hrc_test
P=("$PG_BIN/psql" -X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U postgres -d "$BAZA")
q() { "${P[@]}" -Atc "$1"; }
baza_noua "$BAZA"
[[ "$(q "SELECT rolsuper::text || rolbypassrls::text FROM pg_roles WHERE rolname = current_user")" = falsefalse ]] || esec '0 postgres nu e NOSUPERUSER NOBYPASSRLS'
# fotografia catalogului (politici, drepturi, functii, trigger-e) si a datelor
STARE="SELECT md5(coalesce((SELECT string_agg(k, ',' ORDER BY k) FROM (SELECT p.polrelid::regclass::text || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-') AS k FROM pg_policy p) s), '')
  || '|' || coalesce((SELECT string_agg(k, ',' ORDER BY k) FROM (SELECT c.relname || ':' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text AS k FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace) s), '')
  || '|' || coalesce((SELECT string_agg(k, ',' ORDER BY k) FROM (SELECT p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || p.prosecdef::text || ':' || coalesce(p.proacl::text, '-') AS k FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) s), '')
  || '|' || coalesce((SELECT string_agg(k, ',' ORDER BY k) FROM (SELECT t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgtype::text AS k FROM pg_trigger t WHERE NOT t.tgisinternal) s), ''))"
DATE_CERERI="SELECT md5(string_agg(to_jsonb(c)::text, ',' ORDER BY c.id)) FROM public.hr_cereri_concediu c"
S0="$(q "$STARE")"; D0="$(q "$DATE_CERERI")"
ok "0 schelet (postgres NOSUPERUSER NOBYPASSRLS, privilegiile implicite ca pe Supabase)"

# 1. fara runner
if "${P[@]}" -f "$MIG" >"$DIR/garda.log" 2>&1; then esec '1 aplicarea fara runner a trecut'; fi
grep -q 'garda start invalida' "$DIR/garda.log" || esec "1 refuz din alt motiv: $(grep -m1 ERROR "$DIR/garda.log")"
ok '1 fara runner → refuz'

# 2. preflight: abateri (fiecare in tranzactia migrarii, anulata de refuz)
MARCAJ="SELECT set_config('gazpet.livrare_migrare', '$NUME:' || txid_current(), true)"
for CAZ in politica drept_truncate force trigger view functie cron_invoker coloana; do
  case "$CAZ" in
    politica) PREP='ALTER POLICY hr_cereri_sel ON public.hr_cereri_concediu USING (true)'; RE='politicile hr_cereri_concediu nu sunt cele citite' ;;
    drept_truncate) PREP='GRANT TRUNCATE ON public.hr_cereri_concediu TO authenticated'; RE='drepturile authenticated / anon / PUBLIC' ;;
    force) PREP='ALTER TABLE public.hr_cereri_concediu FORCE ROW LEVEL SECURITY'; RE='RLS activ fara FORCE' ;;
    trigger) PREP="CREATE FUNCTION public.t_strain() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END'; CREATE TRIGGER t_strain BEFORE INSERT ON public.hr_cereri_concediu FOR EACH ROW EXECUTE FUNCTION public.t_strain()"; RE='alte trigger-e' ;;
    view) PREP='CREATE VIEW public.v_strain AS SELECT id FROM public.hr_cereri_concediu'; RE='view-uri / reguli' ;;
    functie) PREP="CREATE FUNCTION public.fn_strain() RETURNS bigint LANGUAGE sql AS 'SELECT count(*) FROM public.hr_cereri_concediu'"; RE='alte functii numesc' ;;
    cron_invoker) PREP='ALTER FUNCTION public.fn_concediu_reconciliere() SECURITY INVOKER'; RE='nu sunt DEFINER ale lui postgres' ;;
    coloana) PREP='ALTER TABLE public.hr_cereri_concediu ALTER COLUMN employee_id TYPE bigint'; RE='coloanele hr_cereri_concediu nu au forma' ;;
  esac
  if "${P[@]}" --single-transaction -c 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED' -c "$MARCAJ" -c "$PREP" -f "$MIG" >"$DIR/pre-$CAZ.log" 2>&1; then esec "2 preflight a acceptat $CAZ"; fi
  grep -q "$RE" "$DIR/pre-$CAZ.log" || esec "2 $CAZ refuzat din alt motiv: $(grep -m1 ERROR "$DIR/pre-$CAZ.log")"
done
[[ "$(q "$STARE")" = "$S0" ]] || esec '2 starea s-a schimbat dupa refuzuri'
ok '2 preflight: 8 abateri → refuz, starea identica'

# 3. runner-ul oficial
SHA="$(sha256sum "$MIG" | cut -d' ' -f1)"
SIS="$(q 'SELECT system_identifier FROM pg_control_system()')"
RC=0; PSQL_BIN="$PG_BIN/psql" bash "$ROOT/scripts/livrare_migrare.sh" --migrare "$MIG" --sha256 "$SHA" --versiune 20270304100000 \
  --tinta-db "$BAZA" --tinta-sistem "$SIS" --tinta-host 127.0.0.1 --tinta-port "$PORT" --user postgres >"$DIR/runner.log" 2>&1 || RC=$?
[[ "$RC" = 0 ]] || { cat "$DIR/runner.log" >&2; esec "3 runner cod $RC"; }
[[ "$(q "$DATE_CERERI")" = "$D0" ]] || esec '3 aplicarea a schimbat randuri din hr_cereri_concediu'
ok "3 runner: aplicat + inregistrat + gate 0e (cod 0), sha256 $SHA; datele cererilor neschimbate"

# 4. testele SQL
"${P[@]}" -f "$TESTE" >"$DIR/teste.log" 2>&1 || { grep -E 'ERROR|TEST' "$DIR/teste.log" >&2; esec '4 teste SQL'; }
grep -q 'TESTE SQL: TOATE OK' "$DIR/teste.log" || esec '4 testele nu au ajuns la final'
ok "4 teste SQL: $(grep -c 'OK   ' "$DIR/teste.log") verificari OK"

# 5. concurenta: doua sesiuni reale, B pornita abia dupa ce A tine lock-ul (bariera), B trebuie vazuta BLOCATA
HRED=00000000-0000-4000-8000-0000000000a2; HRAD=00000000-0000-4000-8000-0000000000a3
tx() { # $1 app, $2 uid, $3 sql, $4 secunde tinute, $5 fisier
  PGAPPNAME="$1" "$PG_BIN/psql" -X -q -At -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U postgres -d "$BAZA" \
    -c "SELECT teste.ca('$2')" -c 'BEGIN' -c "$3" -c "SELECT pg_sleep($4)" -c 'COMMIT' >"$5" 2>&1; }
asteapta() { local i; for i in $(seq 150); do [[ "$(q "$2")" = 1 ]] && return 0; sleep 0.1; done; esec "bariera: $1"; }
pereche() { # $1 eticheta, $2 uidA, $3 sqlA, $4 uidB, $5 sqlB → RC_A / RC_B
  tx hrcA "$2" "$3" 3 "$DIR/$1_a.out" & local PA=$!; PIDS+=("$PA")
  asteapta "$1: A n-a ajuns in pg_sleep" "SELECT count(*) FROM pg_stat_activity WHERE application_name = 'hrcA' AND state = 'active' AND query LIKE 'SELECT pg_sleep%'"
  tx hrcB "$4" "$5" 0 "$DIR/$1_b.out" & local PB=$!; PIDS+=("$PB")
  asteapta "$1: B nu a fost blocat de A" "SELECT count(*) FROM pg_stat_activity WHERE application_name = 'hrcB' AND cardinality(pg_blocking_pids(pid)) > 0"
  RC_A=0; wait "$PA" || RC_A=$?; RC_B=0; wait "$PB" || RC_B=$?; }
ID1="$("${P[@]}" -At -c "SELECT teste.ca('$HRED')" -c "SELECT public.fn_concediu_hr_creeaza(201, '2027-03-01', '2027-03-02', 2, 'erp', '$HRED', NULL)" | tail -1)"
[[ "$ID1" =~ ^[0-9]+$ ]] || esec "5 pregatire: creare ($ID1)"
pereche C1 "$HRED" "SELECT public.fn_concediu_hr_semneaza($ID1, 'mp') ->> 'status'" "$HRAD" "SELECT public.fn_concediu_hr_semneaza($ID1, 'mp') ->> 'status'"
[[ "$RC_A" = 0 ]] && grep -q '^aprobata_mp$' "$DIR/C1_a.out" || esec "5 C1: prima semnatura a esuat: $(cat "$DIR/C1_a.out")"
[[ "$RC_B" != 0 ]] && grep -q 'CONFLICT_STARE' "$DIR/C1_b.out" || esec "5 C1: a doua semnatura nu a fost refuzata ca conflict (cod $RC_B): $(cat "$DIR/C1_b.out")"
[[ "$(q "SELECT semnat_mp_de::text || '|' || (SELECT count(*) FROM public.hr_cereri_concediu_jurnal WHERE cerere_id = $ID1 AND actiune = 'semneaza_mp') FROM public.hr_cereri_concediu WHERE id = $ID1")" = "$HRED|1" ]] \
  || esec '5 C1: starea finala (semnatarul / jurnalul)'
ok '5 C1 doua semnaturi MP simultane (B blocat pe A) → una trece, cealalta CONFLICT_STARE, un singur rand de jurnal'
pereche C2 "$HRED" "SELECT public.fn_concediu_hr_sterge($ID1) ->> 'id'" "$HRAD" "SELECT public.fn_concediu_hr_semneaza($ID1, 'hr') ->> 'status'"
[[ "$RC_A" = 0 ]] || esec "5 C2: stergerea a esuat: $(cat "$DIR/C2_a.out")"
[[ "$RC_B" != 0 ]] && grep -Eq 'CONFLICT_STARE|CERERE_INEXISTENTA' "$DIR/C2_b.out" || esec "5 C2: semnatura pe cererea stearsa nu a fost refuzata (cod $RC_B): $(cat "$DIR/C2_b.out")"
[[ "$(q "SELECT (SELECT count(*) FROM public.hr_cereri_concediu WHERE id = $ID1) || '|' || (SELECT count(*) FROM public.hr_cereri_concediu_jurnal WHERE cerere_id = $ID1 AND actiune = 'semneaza_hr')")" = '0|0' ]] \
  || esec '5 C2: starea finala'
ok '5 C2 stergere vs semnatura HR (B blocat pe A) → stergerea trece, semnatura refuzata, nimic in jurnal pentru ea'

# 6. reaplicarea prin runner
RC=0; PSQL_BIN="$PG_BIN/psql" bash "$ROOT/scripts/livrare_migrare.sh" --migrare "$MIG" --sha256 "$SHA" --versiune 20270304100000 \
  --tinta-db "$BAZA" --tinta-sistem "$SIS" --tinta-host 127.0.0.1 --tinta-port "$PORT" --user postgres >"$DIR/runner2.log" 2>&1 || RC=$?
[[ "$RC" = 11 ]] || esec "6 reaplicarea prin runner a dat cod $RC (astept 11)"
ok '6 reaplicare prin runner → 11 (deja inregistrata)'

# 7. revenirea pe baza cu jurnal plin: fara marcaj refuz; prin runner → politici / drepturi vechi, arhiva
if "${P[@]}" --single-transaction -f "$REV" >"$DIR/rev-garda.log" 2>&1; then esec '7 revenirea fara marcaj a trecut'; fi
grep -q 'garda start invalida' "$DIR/rev-garda.log" || esec '7 revenirea fara marcaj refuzata din alt motiv'
SHA_REV="$(sha256sum "$REV" | cut -d' ' -f1)"
RC=0; PSQL_BIN="$PG_BIN/psql" bash "$ROOT/scripts/livrare_migrare.sh" --migrare "$REV" --sha256 "$SHA_REV" --versiune 20270304100001 \
  --tinta-db "$BAZA" --tinta-sistem "$SIS" --tinta-host 127.0.0.1 --tinta-port "$PORT" --user postgres >"$DIR/runner-rev.log" 2>&1 || RC=$?
[[ "$RC" = 0 ]] || { cat "$DIR/runner-rev.log" >&2; esec "7 revenirea prin runner cod $RC"; }
POL_VECHI="SELECT string_agg(polname || ':' || polcmd::text || ':' || coalesce(pg_get_expr(polqual, polrelid), '-') || ':' || coalesce(pg_get_expr(polwithcheck, polrelid), '-'), ',' ORDER BY polname) FROM pg_policy WHERE polrelid = 'public.hr_cereri_concediu'::regclass"
[[ "$(q "$POL_VECHI")" = 'hr_cereri_ins:a:-:(auth.uid() IS NOT NULL),hr_cereri_sel:r:(auth.uid() IS NOT NULL):-,hr_cereri_upd:w:(auth.uid() IS NOT NULL):-' ]] || esec "7 politicile vechi: $(q "$POL_VECHI")"
[[ "$(q "SELECT count(*) > 0 FROM public.hr_cereri_concediu_jurnal_arhiva_20270304a")" = t ]] || esec '7 arhiva jurnalului lipseste / e goala'
ok '7 revenire: fara marcaj → refuz; prin runner → politicile vechi exact, jurnalul cu randuri pastrat ca arhiva'

# 8. baza noua: aplicare → revenire cu jurnal gol → starea EXACTA → reaplicare → testele SQL
BAZA=hrc_test2; P=("$PG_BIN/psql" -X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U postgres -d "$BAZA")
baza_noua "$BAZA"
S1="$(q "$STARE")"; [[ "$S1" = "$S0" ]] || esec '8 baza noua nu e identica cu prima (determinism)'
MARCAJ_REV="SELECT set_config('gazpet.livrare_migrare', '${NUME}_ROLLBACK:' || txid_current(), true)"
"${P[@]}" --single-transaction -c 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED' -c "$MARCAJ" -f "$MIG" >"$DIR/b2-apply.log" 2>&1 || esec "8 aplicarea: $(grep -m1 ERROR "$DIR/b2-apply.log")"
"${P[@]}" --single-transaction -c 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED' -c "$MARCAJ_REV" -f "$REV" >"$DIR/b2-rev.log" 2>&1 || esec "8 revenirea: $(grep -m1 ERROR "$DIR/b2-rev.log")"
[[ "$(q "$STARE")" = "$S0" ]] || esec '8 dupa revenire starea (politici / drepturi / functii / trigger-e) difera de cea de dinainte'
[[ "$(q "$DATE_CERERI")" = "$D0" ]] || esec '8 revenirea a schimbat datele'
"${P[@]}" --single-transaction -c 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED' -c "$MARCAJ" -f "$MIG" >"$DIR/b2-reapply.log" 2>&1 || esec "8 reaplicarea: $(grep -m1 ERROR "$DIR/b2-reapply.log")"
"${P[@]}" -f "$TESTE" >"$DIR/b2-teste.log" 2>&1 || { grep -E 'ERROR|TEST' "$DIR/b2-teste.log" >&2; esec '8 testele dupa reaplicare'; }
grep -q 'TESTE SQL: TOATE OK' "$DIR/b2-teste.log" || esec '8 testele dupa reaplicare nu au ajuns la final'
ok '8 aplicare → revenire (jurnal gol) = starea exacta → reaplicare → testele SQL din nou'
echo 'PASS: PG17 NOSUPERUSER NOBYPASSRLS, garda, preflight, runner + gate 0e, teste SQL, doua sesiuni (CAS), revenire exacta, arhiva jurnalului, reaplicare'
