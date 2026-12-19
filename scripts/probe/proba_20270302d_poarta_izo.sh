#!/usr/bin/env bash
# Proba pentru 20270302d (fn_fleetlink_rulare_inchide fără set_config / „cast”), DOAR pe clona locală (system_id verificat), cu 20270302a aplicat.
# 1. aplicare → a doua aplicare refuzată (11) → revenire → reaplicare → revenire; corpul (md5), proprietarul și drepturile la fiecare pas;
# 2. proprietar schimbat înainte (rol de probă) → refuz 10, proprietarul NEATINS (r1 Jakarinos: verificarea înaintea lock-ului);
# 2b. alt atribut (COST) schimbat înainte → refuz 10, neatins (r2: amprenta atributelor pe care CREATE OR REPLACE le rescrie);
# 3. concurență cu poartă controlată: S schimbă proprietarul și ține tranzacția; migrarea verifică (vede postgres, comis), apoi AȘTEAPTĂ lock-ul
#    (ALTER OWNER); S comite → reverificarea vede xmin schimbat → refuz 10 („s-a schimbat intre verificare si lock”), nimic mascat.
# Rolul de probă și dreptul lui pe public se șterg la final. Utilizare: scripts/probe/proba_20270302d_poarta_izo.sh <dir_jurnal>
set -u
J=${1:?dir jurnal}; mkdir -p "$J"; LOG="$J/proba_20270302d.log"; : > "$LOG"
unset PGPASSWORD; export PGCLIENTENCODING=UTF8
SIST=7707778163907470425; H=127.0.0.1; P=5434
Q="psql -X -q -At -h $H -p $P -U postgres -d postgres"
F="public.fn_fleetlink_rulare_inchide(bigint, jsonb)"
M=supabase/migrations/20270302d_logistica_fleetlink_poarta_izo.sql; R=supabase/revenire/20270302d_logistica_fleetlink_poarta_izo_ROLLBACK.sql
V0=aa20963502cb6b8cc590d435d7d35d63; V1=de6b6cb3b15fc28ea8ddc60b2a69ce59
log(){ echo "[$(date +%H:%M:%S)] $*" | tee -a "$LOG"; }
st(){ $Q -c "SELECT md5(prosrc)||'|'||pg_get_userbyid(proowner)||'|'||coalesce(proacl::text,'-') FROM pg_proc WHERE oid='$F'::regprocedure"; }
run(){ bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem $SIST \
    --tinta-host $H --tinta-port $P --user postgres >>"$LOG" 2>&1; echo $?; }
ist(){ $Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270302300000','20270302300001')"; }
final(){ $Q -c "ALTER FUNCTION $F OWNER TO postgres; ALTER FUNCTION $F COST 100" >/dev/null 2>&1; [ "$(st | cut -d'|' -f1)" = $V1 ] && run $R 20270302300001 >/dev/null; ist
  $Q -c "REVOKE CREATE ON SCHEMA public FROM proba_owner_fl; DROP ROLE IF EXISTS proba_owner_fl" >/dev/null 2>&1; }
pica(){ log "PICAT: $*"; wait; final; exit 1; }
ACL='{postgres=X/postgres,service_role=X/postgres}'
[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || { log "PICAT: nu e clona"; exit 1; }
[ "$(st)" = "$V0|postgres|$ACL" ] || { log "PICAT: starea de pornire: $(st)"; exit 1; }
log "1. ciclul"
[ "$(run $M 20270302300000)" = 0 ] && [ "$(st)" = "$V1|postgres|$ACL" ] || pica "aplicare: $(st)"
[ "$(run $M 20270302300000)" = 11 ] || pica "a doua aplicare"
[ "$(run $R 20270302300001)" = 0 ] && [ "$(st)" = "$V0|postgres|$ACL" ] || pica "revenire: $(st)"; ist
[ "$(run $M 20270302300000)" = 0 ] && [ "$(st)" = "$V1|postgres|$ACL" ] || pica "reaplicare"
[ "$(run $R 20270302300001)" = 0 ] && [ "$(st)" = "$V0|postgres|$ACL" ] || pica "revenire 2"; ist
log "   ok: aplicare / 11 / revenire / reaplicare / revenire; corp, proprietar, drepturi"
$Q -c "DO \$\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='proba_owner_fl') THEN CREATE ROLE proba_owner_fl NOLOGIN; END IF; END \$\$; GRANT proba_owner_fl TO postgres; GRANT CREATE ON SCHEMA public TO proba_owner_fl" >/dev/null 2>&1
log "2. proprietar schimbat inainte"
$Q -c "ALTER FUNCTION $F OWNER TO proba_owner_fl" || pica "ALTER OWNER de proba"
[ "$(run $M 20270302300000)" = 10 ] && [ "$(st | cut -d'|' -f2)" = proba_owner_fl ] && [ "$(st | cut -d'|' -f1)" = $V0 ] || pica "proprietar schimbat: $(st)"
grep -q "nu e cea asteptata" "$LOG" || pica "mesajul preflight"
$Q -c "ALTER FUNCTION $F OWNER TO postgres"; ist; log "   ok: refuz 10, proprietarul neatins"
log "2b. alt atribut schimbat inainte (COST 200) — r2 Jakarinos: CREATE OR REPLACE l-ar fi readus la 100 fara refuz"
$Q -c "ALTER FUNCTION $F COST 200" || pica "ALTER COST de proba"
[ "$(run $M 20270302300000)" = 10 ] && [ "$($Q -c "SELECT procost FROM pg_proc WHERE oid='$F'::regprocedure")" = 200 ] && [ "$(st | cut -d'|' -f1)" = $V0 ] || pica "cost schimbat: $(st)"
$Q -c "ALTER FUNCTION $F COST 100"; ist; log "   ok: refuz 10, costul neatins (200), apoi readus la 100"
log "3. concurenta (poarta controlata)"
( PGAPPNAME=pr_poarta $Q -c "BEGIN; SELECT pg_advisory_xact_lock(777001); SELECT pg_sleep(60); COMMIT;" >/dev/null 2>&1 ) &
t=0; until [ "$($Q -c "SELECT count(*) FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE a.application_name='pr_poarta' AND l.locktype='advisory' AND l.granted")" = 1 ] || [ $t -gt 200 ]; do sleep 0.05; t=$((t+1)); done
( PGAPPNAME=pr_own $Q -c "BEGIN; ALTER FUNCTION $F OWNER TO proba_owner_fl; SELECT pg_advisory_xact_lock(777001); COMMIT;" > "$J/s.out" 2>&1 ) & PS=$!
t=0; until [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name='pr_own' AND wait_event_type='Lock'")" = 1 ] || [ $t -gt 200 ]; do sleep 0.05; t=$((t+1)); done
[ "$(st | cut -d'|' -f2)" = postgres ] || pica "S nu tine schimbarea necomisa"
( run $M 20270302300000 > "$J/m.rc" ) & PM=$!
t=0; until [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE wait_event_type='Lock' AND query ILIKE '%fn_fleetlink_rulare_inchide%' AND application_name NOT IN ('pr_own','pr_poarta')")" -ge 1 ] || [ $t -gt 400 ]; do sleep 0.02; t=$((t+1)); done
[ $t -le 400 ] || pica "migrarea nu asteapta lock-ul"
$Q -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name='pr_poarta'" >/dev/null
wait $PS; wait $PM
[ "$(cat "$J/m.rc")" = 10 ] && grep -q "s-a schimbat intre verificare si lock" "$LOG" && [ "$(st | cut -d'|' -f2)" = proba_owner_fl ] && [ "$(st | cut -d'|' -f1)" = $V0 ] || pica "concurenta: rc=$(cat "$J/m.rc") $(st)"
log "   ok: migrarea a asteptat lock-ul, S a comis, reverificarea (xmin) a refuzat 10; schimbarea lui S nu a fost mascata"
final
[ "$(st)" = "$V0|postgres|$ACL" ] && [ "$($Q -c "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version LIKE '2027030230000%'")" = 0 ] || { log "PICAT: clona nu e la loc: $(st)"; exit 1; }
log "PROBA VERDE (clona la loc: $(st))"
