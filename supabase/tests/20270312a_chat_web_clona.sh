#!/usr/bin/env bash
# Proba pe CLONA pentru 20270312a (Chat Web Gazpet, baza de date), prin runner-ul REAL (scripts/livrare_migrare.sh). DOAR pe clona locala:
# system_identifier dat ca argument si verificat, CHAT312A_CLONA=da obligatoriu. Ruleaza din radacina repo-ului, ca postgres.
#   0. starea de azi: crearea veche a unui grup (insert direct + RETURNING) pica deja pentru un cont care nu e owner (tranzactie anulata);
#   1. aplicare -> testul SQL (supabase/tests/20270312a_chat_web.test.sql, esec=0) -> a doua aplicare refuzata (11) -> revenire = starea de
#      dinainte -> istoricul runner-ului curatat (ca in probele scripts/probe/proba_2027*.sh) -> reaplicare -> testul SQL -> revenire -> istoric;
#   2. concurenta reala (doua sesiuni psql, bariera pe marcaje \warn, fara sleep pe rezultate), cu migrarea aplicata si date SINTETICE comise
#      (conturi c312a000-0000-4000-8002-*, grupuri TEST-CHAT-312A-CONC*), sterse la final si in trap:
#      2a. plafonul de 200: grup cu 199 de membri; sesiunea A adauga un membru si tine tranzactia; B adauga altul si ASTEAPTA lacatul
#          membrilor (wait_event advisory); A comite -> B primeste PT400; raman 200;
#      2b. plafonul de 3 admini: grup cu 2 admini; A promoveaza un membru si tine; B promoveaza altul si ASTEAPTA lacatul; A comite -> B pica
#          (trigger-ul de azi tg_max_3_admins, P0001); raman 3 admini;
#   3. revenirea finala; istoricul curatat; starea = cea de la pornire.
# Reaplicarea dupa o revenire pe PRODUCTIE: runner-ul refuza versiunea deja inregistrata (11); o reaplicare acolo e o decizie separata
# (versiune noua), nu face parte din aceasta livrare.
# Utilizare: CHAT312A_CLONA=da supabase/tests/20270312a_chat_web_clona.sh <dir_jurnal> <system_identifier> [host] [port]
set -u
J=${1:?dir jurnal}; SIST=${2:?system_identifier al clonei}; H=${3:-127.0.0.1}; P=${4:-5434}
[ "${CHAT312A_CLONA:-}" = da ] || { echo "PICAT: seteaza CHAT312A_CLONA=da (doar pe clona)"; exit 1; }
mkdir -p "$J"; LOG="$J/proba_20270312a.log"; : > "$LOG"
unset PGPASSWORD; export PGCLIENTENCODING=UTF8
Q="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
M=supabase/migrations/20270312a_chat_web_baza.sql; R=supabase/revenire/20270312a_chat_web_baza_ROLLBACK.sql; T=supabase/tests/20270312a_chat_web.test.sql
VM=20270312100000; VR=20270312100001
log(){ echo "[$(date +%H:%M:%S)] $*" | tee -a "$LOG"; }
run(){ bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem "$SIST" \
    --tinta-host "$H" --tinta-port "$P" --user postgres >>"$LOG" 2>&1; echo $?; }
ist(){ $Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')" >/dev/null; }
aplicata(){ $Q -c "SELECT (to_regprocedure('public.fn_chat_creeaza(text,text,text,uuid[])') IS NOT NULL)::text"; }
REL="('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)"
stare(){ $Q -c "SELECT md5(concat_ws('|',
  (SELECT string_agg(x, ',' ORDER BY x) FROM (SELECT polrelid::regclass::text || '.' || polname || ':' || polcmd::text || ':' || polpermissive::text || ':'
     || coalesce(pg_get_expr(polqual, polrelid), '-') || ':' || coalesce(pg_get_expr(polwithcheck, polrelid), '-') AS x FROM pg_policy
     WHERE polrelid IN $REL OR polrelid IN ('storage.objects'::regclass, 'storage.buckets'::regclass)) s),
  (SELECT string_agg(x, ',' ORDER BY x) FROM (SELECT p.oid::regprocedure::text || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || pg_get_userbyid(p.proowner)
     || ':' || coalesce(p.proacl::text, '-') || ':' || p.prosecdef::text AS x FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname ~ '^(fn_chat_|trg_chat_|fn_is_chat_|fn_is_app_owner|fn_enforce_max_3_admins)') s),
  (SELECT string_agg(x, ',' ORDER BY x) FROM (SELECT attrelid::regclass::text || '.' || attname || ':' || format_type(atttypid, atttypmod) || ':'
     || coalesce(attacl::text, '-') AS x FROM pg_attribute WHERE attrelid IN $REL AND attnum > 0 AND NOT attisdropped) s),
  (SELECT string_agg(x, ',' ORDER BY x) FROM (SELECT conrelid::regclass::text || '.' || conname || ':' || pg_get_constraintdef(oid) AS x FROM pg_constraint WHERE conrelid IN $REL) s),
  (SELECT string_agg(x, ',' ORDER BY x) FROM (SELECT pg_get_indexdef(indexrelid) AS x FROM pg_index WHERE indrelid IN $REL) s),
  (SELECT string_agg(x, ',' ORDER BY x) FROM (SELECT pg_get_triggerdef(oid) AS x FROM pg_trigger WHERE tgrelid IN $REL AND NOT tgisinternal) s),
  (SELECT string_agg(x, ',' ORDER BY x) FROM (SELECT oid::regclass::text || ':' || relrowsecurity::text || ':' || coalesce(relacl::text, '-') AS x FROM pg_class
     WHERE oid IN $REL OR oid = 'public.v_chat_list'::regclass) s),
  (SELECT row(b.public, b.file_size_limit, b.allowed_mime_types)::text FROM storage.buckets b WHERE b.id = 'chat-imagini'),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(c.*)::text, ',' ORDER BY c.id), '')) FROM public.internal_chats c),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(m.id, m.chat_id, m.user_id, m.member_role, m.joined_at, m.last_read_at, m.muted, m.notifications_enabled)::text, ',' ORDER BY m.id), '')) FROM public.chat_members m),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(m.id, m.chat_id, m.sender_id, m.content, m.edited_at, m.deleted, m.created_at, m.imagine_path)::text, ',' ORDER BY m.id), '')) FROM public.chat_messages m),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(o.id, o.name, o.owner_id)::text, ',' ORDER BY o.name), '')) FROM storage.objects o WHERE o.bucket_id = 'chat-imagini')))"; }
# testul SQL: psql cu ON_ERROR_STOP 1 (codul de iesire pastrat), verdictul din ultima linie NOTICE
testsql(){ psql -X -q -v ON_ERROR_STOP=1 -h "$H" -p "$P" -U postgres -d postgres -c "SET clona.da = 'da'" -f "$T" > "$J/test_$1.out" 2>&1; local rc=$?
  grep -E '^(psql:.*)?NOTICE:  NU ' "$J/test_$1.out" >> "$LOG"; grep -E 'TEST 20270312a: verificari=' "$J/test_$1.out" | tail -1 >> "$LOG"
  [ $rc -eq 0 ] && grep -qE 'TEST 20270312a: verificari=[0-9]+ esec=0' "$J/test_$1.out"; }
CONC="c312a000-0000-4000-8002-"
curata_fixture(){ $Q -c "DELETE FROM public.internal_chats WHERE name LIKE 'TEST-CHAT-312A-CONC%';
  DELETE FROM public.profiles WHERE id::text LIKE '${CONC}%'; DELETE FROM auth.users WHERE id::text LIKE '${CONC}%'" >/dev/null 2>&1; }
final(){ curata_fixture; [ "$(aplicata)" = true ] && run $R $VR >/dev/null; ist; }
pica(){ log "PICAT: $*"; final; exit 1; }
trap 'curata_fixture' EXIT INT TERM

[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || { log "PICAT: nu e clona ($SIST)"; exit 1; }
[ "$(aplicata)" = false ] || { log "PICAT: 20270312a e deja aplicata pe clona"; exit 1; }
[ "$($Q -c "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')")" = 0 ] || { log "PICAT: istoricul are deja $VM / $VR"; exit 1; }
S0=$(stare); log "starea de pornire: $S0"

log "0. azi: crearea veche (insert direct + RETURNING) de catre un cont care nu e owner"
COD0=$(psql -X -q -At -v ON_ERROR_STOP=0 -h "$H" -p "$P" -U postgres -d postgres 2>&1 <<SQL
BEGIN;
INSERT INTO auth.users (id, email) VALUES ('${CONC}000000000099', 'c312a-vechi@example.invalid');
INSERT INTO public.profiles (id, email, name, role, is_owner) VALUES ('${CONC}000000000099', 'c312a-vechi@example.invalid', 'TEST 312A', 'manager_santier', false)
  ON CONFLICT (id) DO UPDATE SET is_owner = false;
SELECT set_config('request.jwt.claim.sub', '${CONC}000000000099', true), set_config('request.jwt.claims', '{"sub":"${CONC}000000000099","role":"authenticated"}', true) \\g /dev/null
SET LOCAL ROLE authenticated;
INSERT INTO public.internal_chats (name, chat_type, is_general, avatar_emoji, created_by) VALUES ('TEST-CHAT-312A-CONC-vechi', 'group', false, 'x', '${CONC}000000000099') RETURNING id \\g /dev/null
\\echo COD :SQLSTATE
ROLLBACK;
SQL
)
echo "$COD0" >> "$LOG"
echo "$COD0" | grep -qx 'COD 42501' || pica "starea de azi: crearea veche nu a picat cu 42501"
[ "$(stare)" = "$S0" ] || pica "pasul 0 a lasat urme"
log "   ok: azi pica deja (42501); migrarea nu strica o cale care merge"

log "1. ciclul prin runner"
[ "$(run $M $VM)" = 0 ] || pica "aplicare"
testsql 1 || pica "testul SQL dupa aplicare"
[ "$(run $M $VM)" = 11 ] || pica "a doua aplicare nu e refuzata (11)"
[ "$(run $R $VR)" = 0 ] && [ "$(stare)" = "$S0" ] || pica "revenire: starea nu e cea de dinainte"; ist
[ "$(run $M $VM)" = 0 ] || pica "reaplicare"
testsql 2 || pica "testul SQL dupa reaplicare"
log "   ok: aplicare / test / 11 / revenire = starea de dinainte / reaplicare / test"

log "2. concurenta (migrarea aplicata, date sintetice comise)"
$Q >/dev/null <<SQL || pica "fixture"
INSERT INTO auth.users (id, email) SELECT ('${CONC}' || lpad(to_hex(i), 12, '0'))::uuid, 'c312a-conc' || i || '@example.invalid' FROM generate_series(1, 210) i;
INSERT INTO public.profiles (id, email, name, role, is_owner) SELECT u.id, u.email, 'TEST 312A', 'manager_santier', false FROM auth.users u WHERE u.id::text LIKE '${CONC}%'
  ON CONFLICT (id) DO UPDATE SET is_owner = false;
INSERT INTO public.internal_chats (name, created_by) VALUES ('TEST-CHAT-312A-CONC-200', '${CONC}000000000001'), ('TEST-CHAT-312A-CONC-ADM', '${CONC}000000000001');
INSERT INTO public.chat_members (chat_id, user_id, member_role) SELECT c.id, ('${CONC}' || lpad(to_hex(i), 12, '0'))::uuid, CASE WHEN i = 1 THEN 'admin' ELSE 'member' END
  FROM public.internal_chats c, generate_series(1, 199) i WHERE c.name = 'TEST-CHAT-312A-CONC-200';
INSERT INTO public.chat_members (chat_id, user_id, member_role) SELECT c.id, ('${CONC}' || lpad(to_hex(i), 12, '0'))::uuid, CASE WHEN i <= 2 THEN 'admin' ELSE 'member' END
  FROM public.internal_chats c, generate_series(1, 4) i WHERE c.name = 'TEST-CHAT-312A-CONC-ADM';
SQL
C200=$($Q -c "SELECT id FROM public.internal_chats WHERE name = 'TEST-CHAT-312A-CONC-200'"); CADM=$($Q -c "SELECT id FROM public.internal_chats WHERE name = 'TEST-CHAT-312A-CONC-ADM'")
[ "$($Q -c "SELECT count(*) FROM public.chat_members WHERE chat_id = $C200")" = 199 ] || pica "fixture: 199 de membri"
ADMIN="${CONC}000000000001"
ca_admin="SELECT set_config('request.jwt.claim.sub', '$ADMIN', true), set_config('request.jwt.claims', '{\"sub\":\"$ADMIN\",\"role\":\"authenticated\"}', true) \\g /dev/null
SET LOCAL ROLE authenticated;"
# scenariul: $1 = numele, $2 = instructiunea lui A, $3 = instructiunea lui B, $4 = SQLSTATE asteptat la B
scenariu(){
  coproc SA { PGAPPNAME=c312a_a psql -X -q -At -v ON_ERROR_STOP=0 -h "$H" -p "$P" -U postgres -d postgres -f - 2>&1 1>"$J/a_$1.out"; }
  local AIN=${SA[1]} AOUT=${SA[0]} APID=$SA_PID l pas=''
  printf '%s\n' "BEGIN;" "$ca_admin" "$2" '\warn PAS_A :SQLSTATE' >&"$AIN"
  while read -r -t 30 -u "$AOUT" l; do echo "A: $l" >> "$LOG"; case "$l" in "PAS_A "*) pas=${l#PAS_A }; break;; esac; done
  [ "$pas" = 00000 ] || { kill $APID 2>/dev/null; pica "$1: A nu a reusit ($pas)"; }
  ( printf '%s\n' "SET lock_timeout = '20s';" "BEGIN;" "$ca_admin" "$3" '\warn PAS_B :SQLSTATE' "ROLLBACK;" \
      | PGAPPNAME=c312a_b psql -X -q -At -v ON_ERROR_STOP=0 -h "$H" -p "$P" -U postgres -d postgres -f - > "$J/b_$1.out" 2>&1 ) & local BPID=$!
  local t=0; until [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = 'c312a_b' AND wait_event_type = 'Lock' AND wait_event = 'advisory'")" = 1 ] || [ $t -gt 300 ]; do sleep 0.05; t=$((t+1)); done
  [ $t -le 300 ] || { kill $APID $BPID 2>/dev/null; pica "$1: B nu asteapta lacatul membrilor (advisory)"; }
  printf '%s\n' "COMMIT;" '\warn PAS_C :SQLSTATE' '\q' >&"$AIN"
  pas=''; while read -r -t 30 -u "$AOUT" l; do echo "A: $l" >> "$LOG"; case "$l" in "PAS_C "*) pas=${l#PAS_C }; break;; esac; done
  [ "$pas" = 00000 ] || pica "$1: COMMIT-ul lui A ($pas)"
  wait $BPID; wait $APID 2>/dev/null
  cat "$J/b_$1.out" >> "$LOG"
  grep -qx "PAS_B $4" "$J/b_$1.out" || pica "$1: B nu a primit $4"
}
scenariu plafon200 "INSERT INTO public.chat_members (chat_id, user_id) VALUES ($C200, '${CONC}0000000000c8');" \
  "INSERT INTO public.chat_members (chat_id, user_id) VALUES ($C200, '${CONC}0000000000c9');" PT400
[ "$($Q -c "SELECT count(*) FROM public.chat_members WHERE chat_id = $C200")" = 200 ] || pica "plafon200: nu sunt exact 200"
log "   ok 2a: B a asteptat lacatul, a primit PT400 dupa COMMIT-ul lui A; 200 de membri"
scenariu admini3 "UPDATE public.chat_members SET member_role = 'admin' WHERE chat_id = $CADM AND user_id = '${CONC}000000000003';" \
  "UPDATE public.chat_members SET member_role = 'admin' WHERE chat_id = $CADM AND user_id = '${CONC}000000000004';" P0001
grep -q "Max 3 admini" "$J/b_admini3.out" || pica "admini3: mesajul trigger-ului de azi lipseste"
[ "$($Q -c "SELECT count(*) FROM public.chat_members WHERE chat_id = $CADM AND member_role = 'admin'")" = 3 ] || pica "admini3: nu sunt exact 3 admini"
log "   ok 2b: B a asteptat lacatul, a picat pe plafonul de 3 admini dupa COMMIT-ul lui A; 3 admini"
curata_fixture

log "3. revenirea finala"
[ "$(run $R $VR)" = 0 ] || pica "revenirea finala"; ist
[ "$(stare)" = "$S0" ] || pica "starea finala nu e cea de pornire"
[ "$($Q -c "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')")" = 0 ] || pica "istoricul nu e curat"
log "PROBA VERDE 20270312a (clona la loc)"
