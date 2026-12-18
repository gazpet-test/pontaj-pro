#!/usr/bin/env bash
# Proba pentru 20270302a (FleetLink faza 1: telemetria 'fleetlink' + garda, jurnalul rulărilor, citirile, RPC-urile, alerta „telemetrie veche”
# doar EvoGPS), DOAR pe clona locală (system_id verificat). Date inventate: activele 900961–900964 („PROBA-FL-…”, serii TSTFL…); identitățile =
# un cont owner și un cont fără drept de admin logistică, citite din clonă (nu se creează conturi). NICIODATĂ pe producție.
# 0. md5 al definiției v_logistica_alerte_globale pe clonă = f4abd58f… (calculat pe PG17 local din dump-ul clonei 177); dacă diferă, proba se
#    oprește ÎNAINTE de orice scriere și spune md5-ul găsit (se actualizează constanta în migrare + revenire, nu se ocolește);
# 1. preflight: un trigger în plus pe telemetrie → livrarea refuză (10), nimic schimbat;
# 2. aplicarea reală prin runner (0); md5 al definiției noi = 23e99915… (constanta din revenire);
# 3. cazuri ca rolurile reale (service_role pentru RPC-uri, authenticated + JWT pentru ecran): rulare cu 3 citiri legate + 1 nelegată,
#    telemetria + ore_actuale_evogps + ore_live, ore mai mici = suspectă (nescrisă), garda (owner scrie 'fleetlink' direct = 42501), drepturi;
# 4. concurență (sesiuni reale ținute de o POARTĂ a orchestratorului, bariere pe pg_stat_activity, wait pe PID):
#    (a) două porniri simultane → a doua AȘTEAPTĂ advisory-ul (blocată de prima) și primește „ocupat”;
#    (b) închiderea vs o tranzacție care ține rândul activului (ca un RPC de alocare: logistica_active FOR UPDATE) → închiderea așteaptă
#        (telemetrie → activ), apoi trece; fără deadlock; invers, un upsert EvoGPS pe același activ în timpul închiderii → fără deadlock;
# 5. revenirea REFUZATĂ cât există rulări (L14), apoi curățenie → revenire → reaplicare → revenire; la final obiectele scoase, istoricul și
#    fixture-ul curățate, md5 al view-ului = cel de dinainte.
# Utilizare: scripts/probe/proba_20270302a_fleetlink.sh <dir_jurnal>  (din rădăcina repo-ului; clona = 127.0.0.1:5434; psql în PATH)
set -u
J=${1:?dir jurnal}; mkdir -p "$J"; LOG="$J/proba_20270302a.log"; : > "$LOG"
unset PGPASSWORD; export PGCLIENTENCODING=UTF8
SIST=7707778163907470425; H=127.0.0.1; P=5434
Q="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
N=20270302a_logistica_fleetlink
M=supabase/migrations/$N.sql; R=supabase/revenire/${N}_ROLLBACK.sql
MD5_VECHI=f4abd58fbf7db4c9da09eb17300e5a78; MD5_NOU=23e99915a1f99c1356e70260d041d10a
log(){ echo "[$(date +%H:%M:%S.%N | cut -c1-12)] $*" | tee -a "$LOG"; }
are(){ $Q -c "SELECT (to_regclass('public.logistica_fleetlink_rulari') IS NOT NULL)::int + (to_regclass('public.logistica_fleetlink_citiri') IS NOT NULL)::int + (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND (proname LIKE 'fn_fleetlink%' OR proname = 'fn_telemetrie_fleetlink_garda'))"; }
md5v(){ $Q -c "SET search_path = public, pg_temp; SELECT md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true))" | tail -1; }
run(){ bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem $SIST \
    --tinta-host $H --tinta-port $P --user postgres >>"$LOG" 2>&1; echo $?; }
curata(){ $Q >>"$LOG" 2>&1 <<SQL
BEGIN;
DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270302100000','20270302100001');
DO \$c\$ BEGIN IF to_regclass('public.logistica_fleetlink_citiri') IS NOT NULL THEN
  DELETE FROM public.logistica_fleetlink_citiri; DELETE FROM public.logistica_fleetlink_rulari;
END IF; END \$c\$;
DELETE FROM logistica_telemetrie_zilnica WHERE asset_id BETWEEN 900961 AND 900964;
DELETE FROM logistica_active WHERE id BETWEEN 900961 AND 900964;
DROP TRIGGER IF EXISTS t_proba_fl ON logistica_telemetrie_zilnica;
DROP FUNCTION IF EXISTS public.t_proba_fl();
COMMIT;
SQL
}
pica(){ log "PICAT: $*"; [ -n "${PP:-}" ] && poarta_deschide; wait; curata; if [ "$(are)" = 7 ]; then run $R 20270302100001 >/dev/null; fi
  $Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270302100000','20270302100001')" >>"$LOG" 2>&1; log "clona curatata dupa esec (obiecte=$(are), view=$(md5v))"; exit 1; }
# un apel ca rolul aplicației; tipărește „R <rezultat>” sau „E <sqlstate> <mesaj>”
ca(){ local rol=$1 uid=$2
  $Q -c "DO \$x\$ DECLARE r text; BEGIN SET LOCAL ROLE $rol; PERFORM set_config('request.jwt.claim.sub', '$uid', true);
    PERFORM set_config('request.jwt.claims', '{\"sub\":\"$uid\",\"role\":\"$rol\"}', true); r := ($3)::text; RAISE NOTICE 'R %', r;
    EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'E % %', SQLSTATE, SQLERRM; END \$x\$" 2>&1 | sed -n 's/.*NOTICE: *//p'; }
chk(){ case "$2" in $3) log "   $1: ${2:0:200}";; *) pica "$1: asteptat $3, primit $2";; esac; }
ts(){ $Q -c "SELECT to_char((now() - interval '$1') AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"')"; }
rez(){ echo "jsonb_build_object('eroare', NULL, 'pagini', 1, 'utilaje_citite', $1, 'fara_ore', 0, 'invalide', 0, 'campuri', '[\"CumulativeOperatingHours\"]'::jsonb, 'citiri', '$2'::jsonb)"; }
bariera(){ local t=0; until [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = '$1' AND ($2)")" = 1 ]; do sleep 0.1; t=$((t+1)); [ $t -gt 100 ] && return 1; done; return 0; }
POARTA=7302302; PP=
poarta_inchide(){ ( PGAPPNAME=pr_poarta $Q -c "SELECT pg_advisory_lock($POARTA)" -c "SELECT pg_sleep(600)" >/dev/null 2>&1 ) & PP=$!
  bariera pr_poarta "query LIKE '%pg_sleep%'" || pica "poarta nu s-a inchis"; }
poarta_deschide(){ $Q -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'pr_poarta'" >/dev/null 2>&1; [ -n "$PP" ] && wait $PP 2>/dev/null; PP=; }
tinut(){ bariera "$1" "wait_event_type = 'Lock' AND wait_event = 'advisory' AND pg_blocking_pids(pid) = ARRAY[(SELECT p.pid FROM pg_stat_activity p WHERE p.application_name = 'pr_poarta')]"; }
blocat_de(){ bariera "$1" "($3) AND (SELECT p.pid FROM pg_stat_activity p WHERE p.application_name = '$2') = ANY (pg_blocking_pids(pid))"; }

[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || { log "PICAT: nu e clona"; exit 1; }
log "0. md5 al view-ului de alerte pe clona: $(md5v)"
[ "$(md5v)" = "$MD5_VECHI" ] || { log "OPRIT (nimic scris): definitia v_logistica_alerte_globale de pe clona are alt md5 decat cel revizuit ($MD5_VECHI); se actualizeaza constantele in migrare + revenire"; exit 1; }
[ "$(are)" = 0 ] && [ "$($Q -c "SELECT count(*) FROM logistica_active WHERE id BETWEEN 900961 AND 900964")" = 0 ] || { log "PICAT: clona nu e curata"; exit 1; }
OWNER=$($Q -c "SELECT id FROM profiles WHERE is_owner ORDER BY id LIMIT 1")
FARA=$($Q -c "SELECT p.id FROM profiles p WHERE p.is_owner IS NOT TRUE AND NOT EXISTS (SELECT 1 FROM user_module_access u WHERE u.profile_id = p.id AND u.module IN ('logistica', 'logistica.active') AND u.access_level = 'admin') ORDER BY p.id LIMIT 1")
[ -n "$OWNER" ] && [ -n "$FARA" ] || { log "PICAT: lipsesc identitatile"; exit 1; }
$Q >>"$LOG" 2>&1 <<'SQL' || pica "fixture"
INSERT INTO logistica_active (id, cod_intern, marca, model, serie_sasiu) VALUES
  (900961, 'PROBA-FL-C1', 'Atlas Copco', 'Y35', ' tstfl 0001'), (900962, 'PROBA-FL-C2', 'Atlas Copco', 'Y35', 'TSTFL0002'),
  (900963, 'PROBA-FL-U1', 'Atlas Copco', 'CDR+ 980', 'tstfl-cdr'), (900964, 'PROBA-FL-X', 'Atlas Copco', 'Y35', NULL);
SQL

log "1. preflight: trigger in plus pe telemetrie"
$Q -c "CREATE FUNCTION public.t_proba_fl() RETURNS trigger LANGUAGE plpgsql AS \$f\$ BEGIN RETURN NEW; END \$f\$; CREATE TRIGGER t_proba_fl BEFORE UPDATE ON logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION public.t_proba_fl();" >>"$LOG" 2>&1
rc=$(run $M 20270302100000); [ "$rc" = 10 ] && [ "$(are)" = 0 ] && [ "$(md5v)" = "$MD5_VECHI" ] || pica "preflight trigger: rc=$rc"
grep -q 'trigger-ele de pe logistica_telemetrie_zilnica nu sunt cele revizuite' "$LOG" || pica "mesajul preflight lipseste"
$Q -c "DROP TRIGGER t_proba_fl ON logistica_telemetrie_zilnica; DROP FUNCTION public.t_proba_fl();" >>"$LOG" 2>&1

log "2. aplicarea"; rc=$(run $M 20270302100000); [ "$rc" = 0 ] && [ "$(are)" = 7 ] || pica "aplicare rc=$rc"
[ "$(md5v)" = "$MD5_NOU" ] || pica "md5 al definitiei noi: $(md5v) (asteptat $MD5_NOU; daca difera, se corecteaza constanta din migrare + revenire)"

log "3. cazuri (owner = $OWNER, fara drept = $FARA)"
T0=$(ts '2 days'); T1=$(ts '1 day')
chk "poate_porni owner" "$(ca authenticated $OWNER 'public.fn_fleetlink_poate_porni()')" "R true"
chk "poate_porni fara drept" "$(ca authenticated $FARA 'public.fn_fleetlink_poate_porni()')" "R false"
chk "porneste ca authenticated" "$(ca authenticated $OWNER "public.fn_fleetlink_rulare_porneste('buton', '$OWNER')")" "E 42501 *"
chk "buton fara drept (service_role)" "$(ca service_role '' "public.fn_fleetlink_rulare_porneste('buton', '$FARA')")" "E 42501 *"
P1=$(ca service_role '' "public.fn_fleetlink_rulare_porneste('cron', NULL)"); chk "porneste cron" "$P1" 'R *"ok": true*'
RU=$(echo "$P1" | sed -n 's/.*"rulare": \([0-9]*\).*/\1/p')
C1="[{\"serie\":\"TSTFL0001\",\"citit_la\":\"$T0\",\"ore\":1500},{\"serie\":\"TSTFL0002\",\"citit_la\":\"$T0\",\"ore\":800.25},{\"serie\":\"TSTFL-CDR\",\"citit_la\":\"$T0\",\"ore\":400},{\"serie\":\"TSTFLNECUNOSCUT\",\"citit_la\":\"$T0\",\"ore\":5}]"
chk "inchide: 3 legate + 1 nelegata" "$(ca service_role '' "public.fn_fleetlink_rulare_inchide($RU, $(rez 4 "$C1"))")" 'R *"legate": 3*"nelegate": 1*"noi_valide": 3*'
[ "$($Q -c "SELECT ore_motor_secunde FROM logistica_telemetrie_zilnica WHERE asset_id = 900961 AND sursa = 'fleetlink'")" = 5400000 ] || pica "telemetria 900961"
[ "$($Q -c "SELECT ore_actuale_evogps FROM logistica_active WHERE id = 900962")" = 800 ] || pica "ore_actuale_evogps 900962"
[ "$($Q -c "SELECT ore_live FROM v_active_km_ore WHERE activ_id = 900961")" = 1500 ] || pica "ore_live 900961"
$Q -c "UPDATE logistica_fleetlink_rulari SET pornit_la = pornit_la - interval '1 hour', terminat_la = terminat_la - interval '1 hour'" >>"$LOG" 2>&1
P2=$(ca service_role '' "public.fn_fleetlink_rulare_porneste('buton', '$OWNER')"); RU2=$(echo "$P2" | sed -n 's/.*"rulare": \([0-9]*\).*/\1/p')
C2="[{\"serie\":\"TSTFL0001\",\"citit_la\":\"$T1\",\"ore\":1490}]"
chk "ore mai mici = suspecta" "$(ca service_role '' "public.fn_fleetlink_rulare_inchide($RU2, $(rez 1 "$C2"))")" 'R *"suspecte": 1*'
[ "$($Q -c "SELECT count(*) FROM logistica_telemetrie_zilnica WHERE asset_id = 900961 AND sursa = 'fleetlink'")" = 1 ] || pica "suspecta scrisa in telemetrie"
GD=$($Q -c "DO \$x\$ BEGIN SET LOCAL ROLE authenticated; PERFORM set_config('request.jwt.claim.sub', '$OWNER', true);
  INSERT INTO logistica_telemetrie_zilnica (asset_id, data, ore_motor_secunde, sursa) VALUES (900964, CURRENT_DATE, 3600, 'fleetlink'); RAISE NOTICE 'SCRIS';
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE '%', SQLSTATE; END \$x\$" 2>&1 | sed -n 's/.*NOTICE: *//p')
[ "$GD" = 42501 ] || pica "garda telemetriei: $GD"; log "   garda: owner nu poate scrie 'fleetlink' direct (42501)"
$Q -c "UPDATE logistica_fleetlink_rulari SET pornit_la = pornit_la - interval '1 hour', terminat_la = terminat_la - interval '1 hour'" >>"$LOG" 2>&1

log "4a. doua porniri simultane → a doua asteapta advisory-ul (blocata de prima) si primeste „ocupat”"
poarta_inchide
( PGAPPNAME=pr_a1 $Q -c "BEGIN" -c "SET LOCAL ROLE service_role" -c "SELECT public.fn_fleetlink_rulare_porneste('cron', NULL)" -c "RESET ROLE" -c "SELECT pg_advisory_xact_lock($POARTA)" -c "COMMIT" > "$J/a1.out" 2>&1; echo $? > "$J/a1.rc" ) & PA=$!
tinut pr_a1 || pica "a1 nu a ajuns la poarta"
( PGAPPNAME=pr_a2 $Q -c "BEGIN" -c "SET LOCAL ROLE service_role" -c "SELECT public.fn_fleetlink_rulare_porneste('cron', NULL)" -c "COMMIT" > "$J/a2.out" 2>&1; echo $? > "$J/a2.rc" ) & PB=$!
blocat_de pr_a2 pr_a1 "wait_event = 'advisory'" || pica "a2 nu asteapta advisory-ul tinut de a1"
log "   a2 asteapta advisory-ul, blocat de a1"
poarta_deschide; wait $PA; wait $PB
[ "$(cat "$J/a1.rc")" = 0 ] && [ "$(cat "$J/a2.rc")" = 0 ] && grep -q '"ok": true' "$J/a1.out" && grep -q '"motiv": "ocupat"' "$J/a2.out" || pica "4a: $(cat "$J/a1.out" "$J/a2.out")"
RU3=$(sed -n 's/.*"rulare": \([0-9]*\).*/\1/p' "$J/a1.out" | head -1)

log "4b. inchiderea vs tranzactia care tine activul (FOR UPDATE) → inchiderea asteapta, apoi trece; fara deadlock"
T2=$(ts '1 hour')
C3="[{\"serie\":\"TSTFL0002\",\"citit_la\":\"$T2\",\"ore\":820}]"
poarta_inchide
( PGAPPNAME=pr_b1 $Q -c "BEGIN" -c "SELECT 1 FROM logistica_active WHERE id = 900962 FOR UPDATE" -c "SELECT pg_advisory_xact_lock($POARTA)" -c "COMMIT" > "$J/b1.out" 2>&1; echo $? > "$J/b1.rc" ) & PA=$!
tinut pr_b1 || pica "b1 nu a ajuns la poarta"
( PGAPPNAME=pr_b2 $Q -c "BEGIN" -c "SET LOCAL ROLE service_role" -c "SELECT public.fn_fleetlink_rulare_inchide($RU3, $(rez 1 "$C3"))" -c "COMMIT" > "$J/b2.out" 2>&1; echo $? > "$J/b2.rc" ) & PB=$!
blocat_de pr_b2 pr_b1 "wait_event_type = 'Lock'" || pica "inchiderea nu asteapta activul tinut de b1"
log "   inchiderea asteapta activul (blocata de b1)"
poarta_deschide; wait $PA; wait $PB
[ "$(cat "$J/b2.rc")" = 0 ] && grep -q '"noi_valide": 1' "$J/b2.out" && ! grep -q deadlock "$J/b1.out" "$J/b2.out" || pica "4b: $(cat "$J/b1.out" "$J/b2.out")"
log "   inchiderea a trecut dupa eliberarea activului; fara deadlock"

# r2 (Jakarinos r1 P2-1): doua active, doua sesiuni, ambele ordini. Importul EvoGPS = UN upsert cu randurile sortate crescator dupa activ
# (ca ImportEvoGPSModal dupa r2); FleetLink blocheaza toate activele candidate crescator, inaintea scrierilor.
noua_rulare(){ $Q -c "UPDATE logistica_fleetlink_rulari SET pornit_la = pornit_la - interval '1 hour', terminat_la = terminat_la - interval '1 hour' WHERE stare <> 'in_curs'" >>"$LOG" 2>&1
  ca service_role '' "public.fn_fleetlink_rulare_porneste('cron', NULL)" | sed -n 's/.*"rulare": \([0-9]*\).*/\1/p'; }
# km diferit la fiecare apel: trigger-ul de km chiar actualizeaza activul (altfel WHERE-ul lui e fals si nu se asteapta nimic)
evo(){ echo "INSERT INTO logistica_telemetrie_zilnica (asset_id, data, km_sfarsit_zi, ore_motor_secunde, sursa) VALUES (900961, CURRENT_DATE, $1, 3600, 'evogps'), (900962, CURRENT_DATE, $1, 3600, 'evogps') ON CONFLICT (asset_id, data, sursa) DO UPDATE SET km_sfarsit_zi = EXCLUDED.km_sfarsit_zi"; }
log "4c. EvoGPS intai (tine 900961 + 900962), FleetLink pe aceleasi doua active → FleetLink asteapta, apoi trece; fara deadlock"
RU4=$(noua_rulare); [ -n "$RU4" ] || pica "4c: rulare"
C4="[{\"serie\":\"TSTFL0001\",\"citit_la\":\"$(ts '50 minutes')\",\"ore\":1505},{\"serie\":\"TSTFL0002\",\"citit_la\":\"$(ts '50 minutes')\",\"ore\":821}]"
poarta_inchide
( PGAPPNAME=pr_c1 $Q -c "BEGIN" -c "$(evo 10)" -c "SELECT pg_advisory_xact_lock($POARTA)" -c "COMMIT" > "$J/c1.out" 2>&1; echo $? > "$J/c1.rc" ) & PA=$!
tinut pr_c1 || pica "c1 nu a ajuns la poarta"
( PGAPPNAME=pr_c2 $Q -c "BEGIN" -c "SET LOCAL ROLE service_role" -c "SELECT public.fn_fleetlink_rulare_inchide($RU4, $(rez 2 "$C4"))" -c "COMMIT" > "$J/c2.out" 2>&1; echo $? > "$J/c2.rc" ) & PB=$!
blocat_de pr_c2 pr_c1 "wait_event_type = 'Lock'" || pica "4c: FleetLink nu asteapta EvoGPS"
poarta_deschide; wait $PA; wait $PB
[ "$(cat "$J/c1.rc")" = 0 ] && [ "$(cat "$J/c2.rc")" = 0 ] && grep -q '"noi_valide": 2' "$J/c2.out" && ! grep -q deadlock "$J/c1.out" "$J/c2.out" || pica "4c: $(cat "$J/c1.out" "$J/c2.out")"
log "   ambele comise, fara deadlock"
log "4d. FleetLink intai (tine ambele active pana la poarta), EvoGPS pe aceleasi doua → EvoGPS asteapta, apoi trece; fara deadlock"
RU5=$(noua_rulare); [ -n "$RU5" ] || pica "4d: rulare"
C5="[{\"serie\":\"TSTFL0001\",\"citit_la\":\"$(ts '40 minutes')\",\"ore\":1506},{\"serie\":\"TSTFL0002\",\"citit_la\":\"$(ts '40 minutes')\",\"ore\":822}]"
poarta_inchide
( PGAPPNAME=pr_d1 $Q -c "BEGIN" -c "SET LOCAL ROLE service_role" -c "SELECT public.fn_fleetlink_rulare_inchide($RU5, $(rez 2 "$C5"))" -c "RESET ROLE" -c "SELECT pg_advisory_xact_lock($POARTA)" -c "COMMIT" > "$J/d1.out" 2>&1; echo $? > "$J/d1.rc" ) & PA=$!
tinut pr_d1 || pica "d1 nu a ajuns la poarta"
( PGAPPNAME=pr_d2 $Q -c "BEGIN" -c "$(evo 20)" -c "COMMIT" > "$J/d2.out" 2>&1; echo $? > "$J/d2.rc" ) & PB=$!
blocat_de pr_d2 pr_d1 "wait_event_type = 'Lock'" || pica "4d: EvoGPS nu asteapta FleetLink"
poarta_deschide; wait $PA; wait $PB
[ "$(cat "$J/d1.rc")" = 0 ] && [ "$(cat "$J/d2.rc")" = 0 ] && grep -q '"noi_valide": 2' "$J/d1.out" && ! grep -q deadlock "$J/d1.out" "$J/d2.out" || pica "4d: $(cat "$J/d1.out" "$J/d2.out")"
log "   ambele comise, fara deadlock"

# r2 (Jakarinos r1 P2-2): seria corectata in timpul sincronizarii → FleetLink asteapta editarea, apoi vede seria noua: citirea = nelegata
log "4e. seria activului 900962 schimbata intr-o tranzactie deschisa → inchiderea asteapta, apoi citirea e NELEGATA (nu urca orele vechiului activ)"
RU6=$(noua_rulare); [ -n "$RU6" ] || pica "4e: rulare"
C6="[{\"serie\":\"TSTFL0002\",\"citit_la\":\"$(ts '30 minutes')\",\"ore\":823}]"
OREV=$($Q -c "SELECT ore_actuale_evogps FROM logistica_active WHERE id = 900962")
poarta_inchide
( PGAPPNAME=pr_e1 $Q -c "BEGIN" -c "UPDATE logistica_active SET serie_sasiu = 'TSTFL0002-NOU' WHERE id = 900962" -c "SELECT pg_advisory_xact_lock($POARTA)" -c "COMMIT" > "$J/e1.out" 2>&1; echo $? > "$J/e1.rc" ) & PA=$!
tinut pr_e1 || pica "e1 nu a ajuns la poarta"
( PGAPPNAME=pr_e2 $Q -c "BEGIN" -c "SET LOCAL ROLE service_role" -c "SELECT public.fn_fleetlink_rulare_inchide($RU6, $(rez 1 "$C6"))" -c "COMMIT" > "$J/e2.out" 2>&1; echo $? > "$J/e2.rc" ) & PB=$!
blocat_de pr_e2 pr_e1 "wait_event_type = 'Lock'" || pica "4e: inchiderea nu asteapta editarea seriei"
poarta_deschide; wait $PA; wait $PB
[ "$(cat "$J/e2.rc")" = 0 ] && grep -q '"nelegate": 1' "$J/e2.out" && grep -q '"noi_valide": 0' "$J/e2.out" || pica "4e: $(cat "$J/e1.out" "$J/e2.out")"
[ "$($Q -c "SELECT ore_actuale_evogps FROM logistica_active WHERE id = 900962")" = "$OREV" ] || pica "4e: orele activului s-au schimbat"
$Q -c "UPDATE logistica_active SET serie_sasiu = 'TSTFL0002' WHERE id = 900962" >>"$LOG" 2>&1
log "   citirea a iesit nelegata; orele activului neatinse"

log "5. revenire (refuzata cu date) / curatenie / revenire / reaplicare / revenire"
rc=$(run $R 20270302100001); [ "$rc" = 10 ] && [ "$(are)" = 7 ] || pica "revenirea cu date trebuia refuzata: rc=$rc"
grep -q 'revenirea cere decizie separata' "$LOG" || pica "mesajul garzii de revenire lipseste"
$Q -c "DELETE FROM logistica_telemetrie_zilnica WHERE sursa = 'fleetlink'; DELETE FROM public.logistica_fleetlink_citiri; DELETE FROM public.logistica_fleetlink_rulari;" >>"$LOG" 2>&1
rc=$(run $R 20270302100001); [ "$rc" = 0 ] && [ "$(are)" = 0 ] && [ "$(md5v)" = "$MD5_VECHI" ] || pica "revenire rc=$rc view=$(md5v)"
$Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270302100000','20270302100001')"
rc=$(run $M 20270302100000); [ "$rc" = 0 ] && [ "$(are)" = 7 ] && [ "$(md5v)" = "$MD5_NOU" ] || pica "reaplicare rc=$rc"
rc=$(run $R 20270302100001); [ "$rc" = 0 ] && [ "$(are)" = 0 ] && [ "$(md5v)" = "$MD5_VECHI" ] || pica "revenire 2 rc=$rc"
curata
log "PROBA VERDE (clona curata: obiecte=$(are), view=$(md5v), fixture=$($Q -c "SELECT count(*) FROM logistica_active WHERE id BETWEEN 900961 AND 900964"), istoric=$($Q -c "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version LIKE '2027030210000%'"))"
