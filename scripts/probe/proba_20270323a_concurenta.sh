#!/usr/bin/env bash
# Proba de concurență pentru 20270323a (tichetele raportului zilnic pe server), DOAR pe clona locală (system_id verificat; refuză altă bază).
# Fixture inventat (id-uri 9009xx, cont de probă în auth.users / profiles), șters la final (trap EXIT). Niciun rând real atins.
# I1 (același raport, două telefoane): S1 cheamă fn_raport_zilnic_tichete(R1) într-o tranzacție ținută 4 s; S2 cheamă aceeași funcție pe R1
#     1 s mai târziu și AȘTEAPTĂ (advisory, pg_stat_activity), apoi primește răspunsul cu deja = true. Rezultat: UN tichet de avarie, O cerere,
#     evidența cu 2 rânduri pentru R1.
# I2 (același utilaj din două rapoarte / șantiere): S1 ține fn(R3) 4 s (utilajul 900922); S2 pe R4 (alt șantier, același utilaj) așteaptă pe
#     rândul din logistica_active, apoi primește tichet = exista, problema = nota. Rezultat: UN tichet pentru utilaj, o problemă, o notă.
# Apoi revenirea reală prin runner: REFUZĂ cât evidența are rânduri (L14, cod ≠ 0, obiectele rămân); după ștergerea fixture-ului trece.
# Utilizare (din rădăcina repo-ului): CLONA_SIST=<system_identifier> [CLONA_HOST=127.0.0.1] [CLONA_PORT=5434] scripts/probe/proba_20270323a_concurenta.sh <dir_jurnal>
set -u
J=${1:?dir jurnal}; mkdir -p "$J"; LOG="$J/proba_20270323a.log"; : > "$LOG"
unset PGPASSWORD
SIST=${CLONA_SIST:?CLONA_SIST = system_identifier al clonei (pg_control_system)}; H=${CLONA_HOST:-127.0.0.1}; P=${CLONA_PORT:-5434}
Q="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
M=supabase/migrations/20270323a_raport_zilnic_tichete_rpc.sql; R=supabase/revenire/20270323a_raport_zilnic_tichete_rpc_ROLLBACK.sql
VM=20270323100000; VR=20270323100001
UID_P=ffffffff-0000-4000-8000-000000900921
log(){ echo "[$(date +%H:%M:%S.%N | cut -c1-12)] $*" | tee -a "$LOG"; }
pica(){ log "PICAT: $*"; exit 1; }
[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || pica "nu e clona"
[ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name LIKE 'proba_%'")" = "0" ] || pica "sesiuni proba_ rămase dintr-o rulare veche"
run(){ bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem $SIST \
    --tinta-host $H --tinta-port $P --user postgres >>"$LOG" 2>&1; }
asteapta(){ $Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = '$1' AND wait_event_type = 'Lock'"; }
exista(){ $Q -c "SELECT (to_regprocedure('public.fn_raport_zilnic_tichete(bigint)') IS NOT NULL AND to_regclass('public.raport_zilnic_tichete') IS NOT NULL)::text"; }
# apel ca utilizatorul de probă (rolul authenticated + ambele surse JWT), într-o tranzacție ținută `$2` secunde (0 = imediat)
apel(){ cat <<SQL
SET application_name = '$1';
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '$UID_P', true), set_config('request.jwt.claims', '{"sub":"$UID_P","role":"authenticated"}', true);
SELECT public.fn_raport_zilnic_tichete($3) AS r;
SELECT pg_sleep($2);
COMMIT;
SQL
}
curata(){
  $Q >>"$LOG" 2>&1 <<SQL
DO \$c\$ BEGIN
  IF to_regclass('public.raport_zilnic_tichete') IS NOT NULL THEN
    DELETE FROM public.raport_zilnic_tichete WHERE raport_id IN (SELECT id FROM public.rapoarte_zilnice WHERE site_id IN (900901, 900902, 900903));
  END IF;
END \$c\$;
DELETE FROM public.logistica_probleme_jurnal WHERE problema_id IN (SELECT id FROM public.logistica_probleme WHERE activ_id IN (900921, 900922));
DELETE FROM public.logistica_probleme WHERE activ_id IN (900921, 900922);
DELETE FROM public.tichete_asignati WHERE tichet_id IN (SELECT id FROM public.tichete WHERE deschis_de = '$UID_P');
DELETE FROM public.tichete WHERE deschis_de = '$UID_P';
DELETE FROM public.rapoarte_zilnice WHERE site_id IN (900901, 900902, 900903);
DELETE FROM public.profile_sites WHERE profile_id = '$UID_P';
DELETE FROM public.profiles WHERE id = '$UID_P';
DELETE FROM auth.users WHERE id = '$UID_P';
DELETE FROM public.logistica_active WHERE id IN (900921, 900922);
DELETE FROM public.sites WHERE id IN (900901, 900902, 900903);
DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM', '$VR');
SQL
}
trap curata EXIT
[ "$(exista)" = "false" ] || pica "start: obiectele 20270323a există deja pe clonă"
# fixture: cont de probă (șef de șantier pe 3 șantiere de probă), 2 utilaje Functional, 3 rapoarte de AZI (ora României)
$Q >>"$LOG" 2>&1 <<SQL || pica "fixture"
BEGIN;
INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  VALUES ('$UID_P', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'proba-900921@example.invalid', 'x', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}');
INSERT INTO public.profiles (id, name, role, is_owner) VALUES ('$UID_P', 'PROBA 900921', 'manager_santier', false);
INSERT INTO public.sites (id, name) VALUES (900901, 'PROBA-901'), (900902, 'PROBA-902'), (900903, 'PROBA-903');
INSERT INTO public.profile_sites (profile_id, site_id) VALUES ('$UID_P', 900901), ('$UID_P', 900902), ('$UID_P', 900903);
INSERT INTO public.logistica_active (id, cod_intern, stare) VALUES (900921, 'PROBA-921', 'Functional'), (900922, 'PROBA-922', 'Functional');
INSERT INTO public.rapoarte_zilnice (site_id, data, sef_santier, utilaje_snapshot, aprovizionare, created_by) VALUES
  (900901, (now() AT TIME ZONE 'Europe/Bucharest')::date, 'PROBA 900921', '[{"active_id": 900921, "cod": "PROBA-921", "stare": "nefunctional", "motiv": "proba"}]', 'proba materiale', '$UID_P'),
  (900902, (now() AT TIME ZONE 'Europe/Bucharest')::date, 'PROBA 900921', '[{"active_id": 900922, "cod": "PROBA-922", "stare": "nefunctional"}]', NULL, '$UID_P'),
  (900903, (now() AT TIME ZONE 'Europe/Bucharest')::date, 'PROBA 900921', '[{"active_id": 900922, "cod": "PROBA-922", "stare": "nefunctional"}]', NULL, '$UID_P');
COMMIT;
SQL
rid(){ $Q -c "SELECT id FROM public.rapoarte_zilnice WHERE site_id = $1 AND data = (now() AT TIME ZONE 'Europe/Bucharest')::date"; }
R1=$(rid 900901); R3=$(rid 900902); R4=$(rid 900903)
[ -n "$R1" ] && [ -n "$R3" ] && [ -n "$R4" ] || pica "rapoartele de probă"
log "fixture: rapoartele $R1 (utilaj 900921 + aprovizionare), $R3 / $R4 (utilajul 900922 din două șantiere)"

log "== livrarea reală (runner)"
run "$M" $VM || pica "livrarea: cod $?"
[ "$(exista)" = "true" ] || pica "după livrare obiectele lipsesc"

log "== I1: același raport ($R1) din două telefoane: S1 ține tranzacția 4 s, S2 așteaptă pe advisory, apoi deja = true"
( apel proba_s1 4 "$R1" | $Q > "$J/i1_s1.out" 2>&1; echo "rc=$?" >> "$J/i1_s1.out" ) & PS1=$!; sleep 1
( apel proba_s2 0 "$R1" | $Q > "$J/i1_s2.out" 2>&1; echo "rc=$?" >> "$J/i1_s2.out" ) & PS2=$!; sleep 1.5
[ "$(asteapta proba_s2)" = "1" ] || pica "I1: S2 nu așteaptă lock-ul (advisory)"
log "   S2 așteaptă (wait_event_type Lock)"
wait $PS1 $PS2
grep -q "rc=0" "$J/i1_s1.out" || pica "I1: S1 a picat: $(cat "$J/i1_s1.out")"
grep -q "rc=0" "$J/i1_s2.out" || pica "I1: S2 a picat: $(cat "$J/i1_s2.out")"
grep -q '"deja": true' "$J/i1_s2.out" || pica "I1: S2 nu a primit deja = true: $(head -c 600 "$J/i1_s2.out")"
grep -q '"deja": true' "$J/i1_s1.out" && pica "I1: S1 (primul) a primit deja = true"
[ "$($Q -c "SELECT count(*) FROM public.tichete WHERE deschis_de = '$UID_P' AND subcategorie = 'avarie_utilaj' AND entitate_id::text = '900921'")" = "1" ] || pica "I1: nu e exact un tichet de avarie"
[ "$($Q -c "SELECT count(*) FROM public.tichete WHERE deschis_de = '$UID_P' AND entitate_tip = 'raport_aprovizionare'")" = "1" ] || pica "I1: nu e exact o cerere de aprovizionare"
[ "$($Q -c "SELECT count(*) FROM public.raport_zilnic_tichete WHERE raport_id = $R1")" = "2" ] || pica "I1: evidența nu are 2 rânduri"
[ "$($Q -c "SELECT stare FROM public.logistica_active WHERE id = 900921")" = "Nefunctional" ] || pica "I1: utilajul nu e Nefunctional"
log "   ok: un tichet de avarie, o cerere, evidența 2 rânduri, S2 = deja"

log "== I2: același utilaj (900922) din două rapoarte: S1 ține fn($R3) 4 s, S2 pe $R4 așteaptă pe rândul utilajului, apoi exista + nota"
( apel proba_s3 4 "$R3" | $Q > "$J/i2_s1.out" 2>&1; echo "rc=$?" >> "$J/i2_s1.out" ) & PS3=$!; sleep 1
( apel proba_s4 0 "$R4" | $Q > "$J/i2_s2.out" 2>&1; echo "rc=$?" >> "$J/i2_s2.out" ) & PS4=$!; sleep 1.5
[ "$(asteapta proba_s4)" = "1" ] || pica "I2: S2 nu așteaptă lock-ul (rândul utilajului)"
log "   S2 așteaptă (wait_event_type Lock)"
wait $PS3 $PS4
grep -q "rc=0" "$J/i2_s1.out" || pica "I2: S1 a picat: $(cat "$J/i2_s1.out")"
grep -q "rc=0" "$J/i2_s2.out" || pica "I2: S2 a picat: $(cat "$J/i2_s2.out")"
grep -q '"tichet": "nou"' "$J/i2_s1.out" || pica "I2: S1 nu a deschis tichet nou"
grep -q '"tichet": "exista"' "$J/i2_s2.out" && grep -q '"problema": "nota"' "$J/i2_s2.out" || pica "I2: S2 nu a primit exista + nota: $(head -c 600 "$J/i2_s2.out")"
[ "$($Q -c "SELECT count(*) FROM public.tichete WHERE deschis_de = '$UID_P' AND entitate_id::text = '900922'")" = "1" ] || pica "I2: nu e exact un tichet pentru utilaj"
[ "$($Q -c "SELECT count(*) FROM public.logistica_probleme WHERE activ_id = 900922")" = "1" ] || pica "I2: nu e exact o problemă"
[ "$($Q -c "SELECT count(*) FROM public.logistica_probleme_jurnal j JOIN public.logistica_probleme p ON p.id = j.problema_id WHERE p.activ_id = 900922")" = "1" ] || pica "I2: nu e exact o notă"
log "   ok: un tichet, o problemă, o notă; S2 = exista + nota"

log "== revenirea reală cu rânduri în evidență: trebuie să REFUZE (L14), obiectele rămân"
if run "$R" $VR; then pica "revenirea a trecut cu rânduri în evidență"; fi
[ "$(exista)" = "true" ] || pica "revenirea refuzată a șters totuși obiectele"
grep -q "are randuri" "$LOG" || pica "revenirea nu a refuzat pe motivul L14"
$Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version = '$VR'" >>"$LOG" 2>&1
log "   ok: refuz pe „evidenta are randuri”, nimic șters"

log "== ștergerea fixture-ului, apoi revenirea reală trece"
curata; trap - EXIT
[ "$($Q -c "SELECT count(*) FROM public.raport_zilnic_tichete")" = "0" ] || pica "evidența nu e goală după curățenie (rânduri străine?)"
run "$R" $VR || pica "revenirea finală: cod $?"
[ "$(exista)" = "false" ] || pica "după revenire obiectele există"
$Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM', '$VR')" >>"$LOG" 2>&1
log "TOATE VERIFICARILE TRECUTE (I1 un tichet + o cerere, S2 deja; I2 un tichet + o problemă + o notă, S2 exista; revenire refuzată cu rânduri, trecută după curățenie)"
