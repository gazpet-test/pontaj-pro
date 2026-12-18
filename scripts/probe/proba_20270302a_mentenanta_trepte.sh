#!/usr/bin/env bash
# Proba pentru 20270302a (service pe TREPTE: 5 tabele, view de stare, 3 RPC-uri, v_logistica_alerte_globale), DOAR pe clona locală (system_id
# verificat). Date inventate: utilajul 900961 („PROBA-TREPTE”), preseturile 900961–900963, șablonul „PROBA-TREPTE”; identitățile = un cont owner
# și un cont fără drept de Logistică, citite din clonă (nu se creează conturi). NICIODATĂ pe producție.
# 1. preflight: un trigger nou pe logistica_service_intrari → livrarea refuză (10), nimic schimbat;
# 2. aplicarea reală prin runner (0); md5 al definiției noi a view-ului de alerte = 8ef9d9d098bb39f330d900b568fd43f4 (calculat pe PG 17.5 local);
#    md5 al definiției vechi pe clonă = f4abd58fbf7db4c9da09eb17300e5a78 (dacă diferă, migrarea refuză: se actualizează constanta după review);
# 3. cazuri ca utilizator real (rolul authenticated + JWT): plan (bază 0), propunere, service parțial (restanță), retrimitere (aceeași cheie),
#    CHEIE_ALTA, VERSIUNE_SCHIMBATA, cont fără drept, anon, scriere directă, alerta (un rând, critic, cu restanța), fișa cu service nu se șterge;
# 4. concurență (sesiuni reale ținute de POARTA orchestratorului, bariere pe pg_stat_activity cu PID-ul care blochează, wait pe PID):
#    (a) aceeași cheie în paralel → a doua AȘTEAPTĂ advisory-ul cheii și primește rândul primei (deja), o singură fișă;
#    (b) chei diferite pe același utilaj → a doua așteaptă advisory-ul utilajului, apoi PT409 VERSIUNE_SCHIMBATA (baza nu avansează de două ori);
#    (c) asignare (schimbare de bază) cât un service e în zbor → așteaptă, apoi VERSIUNE_SCHIMBATA;
# 5. revenirea REFUZATĂ cât există date (L14), apoi curățenie → revenire → reaplicare → revenire; la final clona ca înainte.
# Utilizare: scripts/probe/proba_20270302a_mentenanta_trepte.sh <dir_jurnal>  (din rădăcina repo-ului; clona = 127.0.0.1:5434; psql în PATH)
set -u
J=${1:?dir jurnal}; mkdir -p "$J"; LOG="$J/proba_20270302a.log"; : > "$LOG"
unset PGPASSWORD; export PGCLIENTENCODING=UTF8
SIST=7707778163907470425; H=127.0.0.1; P=5434
Q="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
N=20270302a_logistica_mentenanta_trepte
M=supabase/migrations/$N.sql; R=supabase/revenire/${N}_ROLLBACK.sql
MD5_VECHI=f4abd58fbf7db4c9da09eb17300e5a78; MD5_NOU=8ef9d9d098bb39f330d900b568fd43f4
AZI="(now() AT TIME ZONE 'Europe/Bucharest')::date"
A=900961
log(){ echo "[$(date +%H:%M:%S.%N | cut -c1-12)] $*" | tee -a "$LOG"; }
are(){ $Q -c "SELECT (to_regclass('public.logistica_ment_asignari') IS NOT NULL)::int + (to_regclass('public.v_ment_trepte_stare') IS NOT NULL)::int + (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND left(proname, 8) = 'fn_ment_')"; }
md5v(){ $Q -c "SELECT md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true))"; }
run(){ bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem $SIST \
    --tinta-host $H --tinta-port $P --user postgres >>"$LOG" 2>&1; echo $?; }
# datele probei (ca postgres, proprietarul tabelelor): evidența → service-uri → asignări → linii → șablon (trigger-ul de gardă oprit doar pentru șablonul probei)
curata(){ $Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270302100000','20270302100001')" >>"$LOG" 2>&1; curata_date; }
curata_date(){ $Q >>"$LOG" 2>&1 <<SQL
BEGIN;
DO \$c\$ BEGIN IF to_regclass('public.logistica_ment_asignari') IS NOT NULL THEN
  DELETE FROM public.logistica_ment_efectuari WHERE activ_id = $A;
  DELETE FROM public.logistica_ment_servicii WHERE activ_id = $A;
  DELETE FROM public.logistica_ment_asignari WHERE activ_id = $A;
  ALTER TABLE public.logistica_ment_sabloane DISABLE TRIGGER lms_garda; ALTER TABLE public.logistica_ment_sablon_linii DISABLE TRIGGER lmsl_garda;
  DELETE FROM public.logistica_ment_sablon_linii WHERE sablon_id IN (SELECT id FROM public.logistica_ment_sabloane WHERE clasa = 'PROBA-TREPTE');
  DELETE FROM public.logistica_ment_sabloane WHERE clasa = 'PROBA-TREPTE';
  ALTER TABLE public.logistica_ment_sabloane ENABLE TRIGGER lms_garda; ALTER TABLE public.logistica_ment_sablon_linii ENABLE TRIGGER lmsl_garda;
END IF; END \$c\$;
DELETE FROM logistica_service_fise WHERE activ_id = $A;
DELETE FROM logistica_active WHERE id = $A;
DELETE FROM logistica_service_itemi_preset WHERE id BETWEEN 900961 AND 900963;
DROP TRIGGER IF EXISTS t_proba_trepte ON logistica_service_intrari;
DROP FUNCTION IF EXISTS public.t_proba_trepte();
COMMIT;
SQL
}
pica(){ log "PICAT: $*"; [ -n "${PP:-}" ] && poarta_deschide; wait; curata; if [ "$(are)" = 14 ]; then run $R 20270302100001 >/dev/null; fi
  $Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270302100000','20270302100001')" >>"$LOG" 2>&1; log "clona curatata dupa esec (obiecte=$(are), view=$(md5v))"; exit 1; }
ca(){ local rol=authenticated; [ "$1" = anon ] && rol=anon
  $Q -c "DO \$x\$ DECLARE r jsonb; BEGIN SET LOCAL ROLE $rol; PERFORM set_config('request.jwt.claim.sub', '${1#anon}', true);
    PERFORM set_config('request.jwt.claims', '{\"sub\":\"${1#anon}\",\"role\":\"$rol\"}', true); r := $2; RAISE NOTICE 'R %', r;
    EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'E % %', SQLSTATE, SQLERRM; END \$x\$" 2>&1 | sed -n 's/.*NOTICE: *//p'; }
dir(){ local rol=authenticated; [ "$1" = anon ] && rol=anon
  $Q -c "DO \$x\$ BEGIN SET LOCAL ROLE $rol; PERFORM set_config('request.jwt.claim.sub', '${1#anon}', true); $2; RAISE NOTICE 'OK';
    EXCEPTION WHEN OTHERS THEN RAISE NOTICE '%', SQLSTATE; END \$x\$" 2>&1 | sed -n 's/.*NOTICE: *//p'; }
fin_(){ echo "public.fn_ment_service_finalizeaza('$1'::uuid, $A, $2, $3, $4, $AZI, '$5'::jsonb, NULL)"; }
asg_(){ echo "public.fn_ment_asignare_salveaza($A, $SB, $1, $2, NULL, $3)"; }
chk(){ case "$2" in $3) log "   $1: ${2:0:160}";; *) pica "$1: asteptat $3, primit $2";; esac; }
uuid(){ $Q -c "SELECT gen_random_uuid()"; }
ver(){ $Q -c "SELECT versiune FROM public.logistica_ment_asignari WHERE activ_id = $A AND activa"; }
bariera(){ local t=0; until [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = '$1' AND ($2)")" = 1 ]; do sleep 0.1; t=$((t+1)); [ $t -gt 100 ] && return 1; done; return 0; }
POARTA=7303021; PP=
poarta_inchide(){ ( PGAPPNAME=pr_poarta $Q -c "SELECT pg_advisory_lock($POARTA)" -c "SELECT pg_sleep(600)" >/dev/null 2>&1 ) & PP=$!
  bariera pr_poarta "query LIKE '%pg_sleep%'" || pica "poarta nu s-a inchis"; }
poarta_deschide(){ $Q -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'pr_poarta'" >/dev/null 2>&1; [ -n "$PP" ] && wait $PP 2>/dev/null; PP=; }
tinut(){ bariera "$1" "wait_event_type = 'Lock' AND wait_event = 'advisory' AND pg_blocking_pids(pid) = ARRAY[(SELECT p.pid FROM pg_stat_activity p WHERE p.application_name = 'pr_poarta')]"; }
blocat_de(){ bariera "$1" "($3) AND (SELECT p.pid FROM pg_stat_activity p WHERE p.application_name = '$2') = ANY (pg_blocking_pids(pid))"; }
# o sesiune ținută: rulează apelul ca utilizator, apoi așteaptă poarta în ACEEAȘI tranzacție (rămâne deschisă cât observă orchestratorul)
tinuta(){ ( PGAPPNAME=$1 $Q -c "BEGIN" -c "SET LOCAL ROLE authenticated" -c "SELECT set_config('request.jwt.claim.sub', '$OWNER', true)" -c "$2" -c "RESET ROLE" -c "SELECT pg_advisory_xact_lock($POARTA)" -c "COMMIT" > "$J/$1.out" 2>&1; echo $? > "$J/$1.rc" ) & }
libera(){ ( PGAPPNAME=$1 $Q -v VERBOSITY=verbose -c "BEGIN" -c "SET LOCAL ROLE authenticated" -c "SELECT set_config('request.jwt.claim.sub', '$OWNER', true)" -c "$2" -c "COMMIT" > "$J/$1.out" 2>&1; echo $? > "$J/$1.rc" ) & }

[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || { log "PICAT: nu e clona"; exit 1; }
[ "$(are)" = 0 ] && [ "$(md5v)" = "$MD5_VECHI" ] && [ "$($Q -c "SELECT count(*) FROM logistica_active WHERE id = $A")" = 0 ] || { log "PICAT: clona nu e curata / view-ul de alerte nu e cel revizuit ($(md5v))"; exit 1; }
OWNER=$($Q -c "SELECT id FROM profiles WHERE is_owner ORDER BY id LIMIT 1")
FARA=$($Q -c "SELECT p.id FROM profiles p WHERE p.is_owner IS NOT TRUE AND NOT EXISTS (SELECT 1 FROM user_module_access u WHERE u.profile_id = p.id AND u.module IN ('logistica', 'logistica.active', 'logistica.service') AND u.access_level IN ('admin', 'editor')) ORDER BY p.id LIMIT 1")
[ -n "$OWNER" ] && [ -n "$FARA" ] || { log "PICAT: lipsesc identitățile"; exit 1; }
$Q >>"$LOG" 2>&1 <<SQL
INSERT INTO logistica_active (id, cod_intern, marca, model, ore_functionare_actuale, nr_inventar) VALUES ($A, 'PROBA-TREPTE', 'PROBA', 'TREPTE', 520, 'PROBA-TREPTE');  -- nr_inventar: obligatoriu la activ nou al firmei
INSERT INTO logistica_service_itemi_preset (id, grupa, denumire, aplicabil_pt) VALUES (900961, 'PROBA', 'PROBA ulei motor', 'Utilaj'),
  (900962, 'PROBA', 'PROBA filtru', 'Utilaj'), (900963, 'PROBA', 'PROBA reductor', 'Utilaj');
SQL

log "1. preflight: trigger nou pe logistica_service_intrari"
$Q -c "CREATE FUNCTION public.t_proba_trepte() RETURNS trigger LANGUAGE plpgsql AS \$f\$ BEGIN RETURN NEW; END \$f\$; CREATE TRIGGER t_proba_trepte BEFORE INSERT ON logistica_service_intrari FOR EACH ROW EXECUTE FUNCTION public.t_proba_trepte();" >>"$LOG" 2>&1
rc=$(run $M 20270302100000); [ "$rc" = 10 ] && [ "$(are)" = 0 ] && [ "$(md5v)" = "$MD5_VECHI" ] || pica "preflight trigger: rc=$rc"
grep -q 'trigger-e nerevizuite' "$LOG" || pica "mesajul preflight lipseste"
$Q -c "DROP TRIGGER t_proba_trepte ON logistica_service_intrari; DROP FUNCTION public.t_proba_trepte();" >>"$LOG" 2>&1

log "2. aplicarea"; rc=$(run $M 20270302100000); [ "$rc" = 0 ] && [ "$(are)" = 14 ] || pica "aplicare rc=$rc"
[ "$(md5v)" = "$MD5_NOU" ] || pica "md5 al definitiei noi: $(md5v) (asteptat $MD5_NOU; daca difera, se corecteaza constanta din revenire)"
$Q >>"$LOG" 2>&1 <<SQL
INSERT INTO public.logistica_ment_sabloane (clasa, nume, versiune, stare, pas_ore) VALUES ('PROBA-TREPTE', 'PROBA-TREPTE', 1, 'orientativ', 500);
INSERT INTO public.logistica_ment_sablon_linii (sablon_id, preset_id, tip, interval_ore, ordine) SELECT s.id, v.p, v.t, v.i, v.o FROM public.logistica_ment_sabloane s,
  (VALUES (900961, 'ciclic', 500, 1), (900962, 'ciclic', 500, 2), (900963, 'ciclic', 1000, 3)) v(p, t, i, o) WHERE s.clasa = 'PROBA-TREPTE';
SQL
SB=$($Q -c "SELECT id FROM public.logistica_ment_sabloane WHERE clasa = 'PROBA-TREPTE'")

log "3. cazuri (owner = $OWNER, fara drept = $FARA)"
chk "plan (baza 0)" "$(ca $OWNER "$(asg_ 0 "'utilaj nou (proba)'" NULL)")" "R *\"ok\": true*"
chk "propunere la 520 h" "$(ca $OWNER "public.fn_ment_propunere($A, 520)")" "R *\"treapta_ore\": 500*"
K1=$(uuid); V=$(ver)
chk "service 500 h, filtrul nebifat" "$(ca $OWNER "$(fin_ $K1 $V 500 520 '[{"preset_id": 900961, "cantitate": "20 L"}]')")" "R *\"ok\": true*\"nefacute\": 1*"
chk "retrimitere (aceeasi cheie)" "$(ca $OWNER "$(fin_ $K1 $V 500 520 '[{"preset_id": 900961, "cantitate": "20 L"}]')")" "R *\"deja\": true*"
chk "aceeasi cheie, alta cantitate" "$(ca $OWNER "$(fin_ $K1 $V 500 520 '[{"preset_id": 900961, "cantitate": "21 L"}]')")" "E PT409 CHEIE_ALTA"
chk "versiunea veche" "$(ca $OWNER "$(fin_ "$(uuid)" $V 1000 990 '[{"preset_id": 900961}]')")" "E PT409 VERSIUNE_SCHIMBATA"
chk "cont fara drept" "$(ca $FARA "$(fin_ "$(uuid)" "$(ver)" 1000 990 '[{"preset_id": 900961}]')")" "E 42501 *"
chk "anon" "$(ca anon "$(fin_ "$(uuid)" "$(ver)" 1000 990 '[{"preset_id": 900961}]')")" "E 42501 *"
chk "insert direct (authenticated)" "$(dir $OWNER "INSERT INTO public.logistica_ment_asignari (activ_id) VALUES ($A)")" 42501
chk "update direct (authenticated)" "$(dir $OWNER "UPDATE public.logistica_ment_asignari SET baza_treapta_ore = 0")" 42501
NV=$($Q -c "SELECT nivel || '/' || nr_restante FROM public.v_ment_trepte_stare WHERE activ_id = $A")
[ "$NV" = "depasit/1" ] || pica "starea dupa restanta: $NV"
# '_' in loc de 'ț' in LIKE: psql -c pe Windows nu transmite diacriticele din linia de comanda
AL=$($Q -c "SELECT count(*) || '/' || min(nivel) || '/' || (min(mesaj) LIKE '%restan_e: PROBA filtru%')::text FROM public.v_logistica_alerte_globale WHERE asset_id = $A")
[ "$AL" = "1/critic/true" ] || pica "alerta: $AL"
FI=$($Q -c "SELECT fisa_id FROM public.logistica_ment_servicii WHERE cheie = '$K1'")
chk "stergerea fisei cu service pe trepte" "$(dir $OWNER "DELETE FROM public.logistica_service_fise WHERE id = $FI")" 23503
log "   stare $NV, alerta $AL"

log "4a. aceeasi cheie in paralel → a doua asteapta advisory-ul cheii (blocata de prima) si primeste randul primei"
KA=$(uuid); V=$(ver); CALL="SELECT $(fin_ $KA $V 1000 990 '[{"preset_id": 900961}, {"preset_id": 900962}, {"preset_id": 900963}]')"
poarta_inchide
tinuta pr_a1 "$CALL"; P1=$!; tinut pr_a1 || pica "a1 nu a ajuns la poarta"
libera pr_a2 "$CALL"; P2=$!
blocat_de pr_a2 pr_a1 "wait_event = 'advisory'" || pica "a2 nu asteapta advisory-ul cheii tinut de a1"
poarta_deschide; wait $P1; wait $P2; [ "$(cat "$J/pr_a1.rc")" = 0 ] && [ "$(cat "$J/pr_a2.rc")" = 0 ] || pica "a1/a2: $(cat "$J/pr_a1.out" "$J/pr_a2.out")"
grep -q '"deja": false' "$J/pr_a1.out" && grep -q '"deja": true' "$J/pr_a2.out" || pica "a: $(cat "$J/pr_a1.out" "$J/pr_a2.out")"
[ "$($Q -c "SELECT count(*) FROM public.logistica_ment_servicii WHERE cheie = '$KA'")" = 1 ] || pica "a: mai multe service-uri pe aceeasi cheie"
log "   un singur service; a2 a primit rezultatul primei (deja)"

log "4b. chei diferite pe acelasi utilaj → a doua asteapta advisory-ul utilajului, apoi VERSIUNE_SCHIMBATA"
$Q -c "UPDATE logistica_active SET ore_functionare_actuale = 1490 WHERE id = $A" >>"$LOG" 2>&1
V=$(ver); B1="SELECT $(fin_ "$(uuid)" $V 1500 1490 '[{"preset_id": 900961}, {"preset_id": 900962}]')"; B2="SELECT $(fin_ "$(uuid)" $V 1500 1495 '[{"preset_id": 900961}]')"
poarta_inchide
tinuta pr_b1 "$B1"; P1=$!; tinut pr_b1 || pica "b1 nu a ajuns la poarta"
libera pr_b2 "$B2"; P2=$!
blocat_de pr_b2 pr_b1 "wait_event = 'advisory'" || pica "b2 nu asteapta advisory-ul utilajului tinut de b1"
poarta_deschide; wait $P1; wait $P2
[ "$(cat "$J/pr_b1.rc")" = 0 ] && grep -q '"ok": true' "$J/pr_b1.out" || pica "b1: $(cat "$J/pr_b1.out")"
grep -q 'PT409' "$J/pr_b2.out" && grep -q 'VERSIUNE_SCHIMBATA' "$J/pr_b2.out" || pica "b2 (asteptat PT409 VERSIUNE_SCHIMBATA): $(cat "$J/pr_b2.out")"
[ "$($Q -c "SELECT baza_treapta_ore FROM public.logistica_ment_asignari WHERE activ_id = $A AND activa")" = 1500 ] || pica "b: baza"
log "   b1 comis (baza 1500), b2 refuzat VERSIUNE_SCHIMBATA"

log "4c. asignare (alta baza) cat un service e in zbor → asteapta, apoi VERSIUNE_SCHIMBATA"
$Q -c "UPDATE logistica_active SET ore_functionare_actuale = 1990 WHERE id = $A" >>"$LOG" 2>&1
V=$(ver); C1="SELECT $(fin_ "$(uuid)" $V 2000 1990 '[{"preset_id": 900961}, {"preset_id": 900962}, {"preset_id": 900963}]')"; C2="SELECT $(asg_ 3000 "'inventar (proba)'" $V)"
poarta_inchide
tinuta pr_c1 "$C1"; P1=$!; tinut pr_c1 || pica "c1 nu a ajuns la poarta"
libera pr_c2 "$C2"; P2=$!
blocat_de pr_c2 pr_c1 "wait_event = 'advisory'" || pica "c2 nu asteapta advisory-ul utilajului tinut de c1"
poarta_deschide; wait $P1; wait $P2
[ "$(cat "$J/pr_c1.rc")" = 0 ] && grep -q '"ok": true' "$J/pr_c1.out" || pica "c1: $(cat "$J/pr_c1.out")"
grep -q 'VERSIUNE_SCHIMBATA' "$J/pr_c2.out" || pica "c2 (asteptat VERSIUNE_SCHIMBATA): $(cat "$J/pr_c2.out")"
log "   service-ul comis, asignarea refuzata VERSIUNE_SCHIMBATA"

log "5. revenire (refuzata cu date) / revenire / reaplicare / revenire"
rc=$(run $R 20270302100001); [ "$rc" = 10 ] && [ "$(are)" = 14 ] || pica "revenirea cu date trebuia refuzata: rc=$rc"
grep -q 'exista date in tabelele noi' "$LOG" || pica "mesajul garzii de revenire lipseste"
curata_date
rc=$(run $R 20270302100001); [ "$rc" = 0 ] && [ "$(are)" = 0 ] && [ "$(md5v)" = "$MD5_VECHI" ] || pica "revenire rc=$rc view=$(md5v)"
$Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270302100000','20270302100001')"
rc=$(run $M 20270302100000); [ "$rc" = 0 ] && [ "$(are)" = 14 ] && [ "$(md5v)" = "$MD5_NOU" ] || pica "reaplicare rc=$rc"
rc=$(run $R 20270302100001); [ "$rc" = 0 ] && [ "$(are)" = 0 ] && [ "$(md5v)" = "$MD5_VECHI" ] || pica "revenire 2 rc=$rc"
curata
log "PROBA VERDE (clona curata: obiecte=$(are), view=$(md5v), fixture=$($Q -c "SELECT count(*) FROM logistica_active WHERE id = $A"), istoric=$($Q -c "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version LIKE '2027030210000%'"))"
