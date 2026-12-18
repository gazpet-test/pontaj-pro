#!/usr/bin/env bash
# Proba pentru 20270229e (numărul de container în forma canonică; unicitatea pe indexul existent ux_logistica_active_cod_intern),
# DOAR pe clona locală (system_id verificat). Date inventate (id 9009xx).
# 1. preflight: container cu număr invalid → livrarea refuză (10), nimic schimbat; 2. container necanonic („c 4”) → refuz (10);
# 3. aplicarea reală prin runner (0); 4. cazuri: normalizare, dubluri canonice refuzate (inclusiv față de un container vândut și față de
#    alt activ cu același cod), forme invalide, non-container neatins, schimbarea categoriei în Container verificată;
# 5. concurență: două salvări „c7” / „C 7” — a doua AȘTEAPTĂ (pg_stat_activity) și e refuzată 23505 după COMMIT-ul primei;
# 6. revenire → reaplicare → revenire; la final obiectele scoase, istoricul curățat, fixture-ul șters.
# Utilizare: scripts/probe/proba_20270229e_container_nr.sh <dir_jurnal>  (din rădăcina repo-ului; clona = 127.0.0.1:5434; psql în PATH)
set -u
J=${1:?dir jurnal}; mkdir -p "$J"; LOG="$J/proba_20270229e.log"; : > "$LOG"
unset PGPASSWORD; export PGCLIENTENCODING=UTF8
SIST=7707778163907470425; H=127.0.0.1; P=5434
Q="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
N=20270229e_logistica_container_nr_canonic
M=supabase/migrations/$N.sql; R=supabase/revenire/${N}_ROLLBACK.sql
log(){ echo "[$(date +%H:%M:%S.%N | cut -c1-12)] $*" | tee -a "$LOG"; }
curata(){ $Q >>"$LOG" 2>&1 <<'SQL'
BEGIN;
DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270229160000','20270229160001');
DELETE FROM logistica_active WHERE id BETWEEN 900941 AND 900969;
DELETE FROM logistica_categorii WHERE id BETWEEN 900931 AND 900933;
COMMIT;
SQL
}
run(){ bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem $SIST \
    --tinta-host $H --tinta-port $P --user postgres >>"$LOG" 2>&1; echo $?; }
are(){ $Q -c "SELECT (to_regprocedure('public.fn_logistica_container_nr_canonic()') IS NOT NULL)::int + (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_logistica_container_nr_canonic')"; }
# la orice pică: revenire (dacă e aplicată) + curățenie, ca clona să rămână ca înainte
pica(){ log "PICAT: $*"; [ "$(are)" = 2 ] && run $R 20270229160001 >/dev/null; curata; log "clona curatata dupa esec (obiecte=$(are))"; exit 1; }
inc(){ $Q -c "DO \$x\$ BEGIN $1; RAISE NOTICE 'OK'; EXCEPTION WHEN OTHERS THEN RAISE NOTICE '%', SQLSTATE; END \$x\$" 2>&1 | sed -n 's/.*NOTICE: *//p'; }
asteapta(){ $Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = '$1' AND wait_event_type = 'Lock'"; }
cod(){ $Q -c "SELECT coalesce(cod_intern, '-') FROM logistica_active WHERE id = $1"; }
ins(){ echo "INSERT INTO logistica_active (id, categorie_id, cod_intern, vandut, nr_inventar) VALUES ($1, $2, $3, ${4:-false}, 'PROBA-$1')"; }
chk(){ local a; a=$(inc "$2"); [ "$a" = "$3" ] || pica "$1: asteptat $3, primit $a"; log "   $1: $a"; }
[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || { log "PICAT: nu e clona"; exit 1; }
[ "$(are)" = 0 ] && [ "$($Q -c "SELECT count(*) FROM logistica_active WHERE id BETWEEN 900941 AND 900969")" = 0 ] || { log "PICAT: clona nu e curata"; exit 1; }
$Q >>"$LOG" 2>&1 <<'SQL'
BEGIN;
INSERT INTO logistica_categorii (id, tip) VALUES (900931, 'Container'), (900932, 'Container'), (900933, 'Camion');
INSERT INTO logistica_active (id, categorie_id, cod_intern, vandut, nr_inventar) VALUES (900941, 900931, 'C1', false, 'PROBA-941'), (900942, 900932, 'C3', true, 'PROBA-942'), (900943, 900931, 'X9', false, 'PROBA-943');
COMMIT;
SQL
log "1. preflight: container invalid (X9)"; rc=$(run $M 20270229160000); [ "$rc" = 10 ] && [ "$(are)" = 0 ] || pica "preflight X9: rc=$rc"
grep -q 'containere cu numar necanonic' "$LOG" || pica "mesajul preflight lipseste"
$Q -c "UPDATE logistica_active SET cod_intern = 'c 4' WHERE id = 900943"
log "2. preflight: container necanonic (c 4)"; rc=$(run $M 20270229160000); [ "$rc" = 10 ] && [ "$(are)" = 0 ] || pica "preflight c 4: rc=$rc"
$Q -c "DELETE FROM logistica_active WHERE id = 900943"
log "3. aplicarea"; rc=$(run $M 20270229160000); [ "$rc" = 0 ] && [ "$(are)" = 2 ] || pica "aplicare rc=$rc"
log "4. cazuri"
chk "c 2 normalizat" "$(ins 900951 900932 "'c 2'")" OK; [ "$(cod 900951)" = C2 ] || pica "normalizare: $(cod 900951)"
chk "C2 dublura (alta categorie Container)" "$(ins 900952 900931 "' c2'")" 23505
chk "C3 = al unui container vandut" "$(ins 900953 900931 "'c3'")" 23505
chk "C02 invalid" "$(ins 900954 900931 "'C02'")" 23514
chk "gol invalid" "$(ins 900955 900931 NULL)" 23514
chk "C0 invalid" "$(ins 900956 900931 "'C0'")" 23514
chk "camion cu c9 (neatins)" "$(ins 900957 900933 "'c9'")" OK; [ "$(cod 900957)" = c9 ] || pica "camion modificat: $(cod 900957)"
chk "camion cu C1 = codul unui container (index)" "$(ins 900958 900933 "'C1'")" 23505
chk "camion c9 → Container (devine C9)" "UPDATE logistica_active SET categorie_id = 900931 WHERE id = 900957" OK; [ "$(cod 900957)" = C9 ] || pica "C9: $(cod 900957)"
chk "C1 isi pastreaza numarul" "UPDATE logistica_active SET cod_intern = ' c1 ' WHERE id = 900941" OK; [ "$(cod 900941)" = C1 ] || pica "C1: $(cod 900941)"
chk "alt camp fara verificare" "UPDATE logistica_active SET vandut = vandut WHERE id = 900941" OK
log "5. concurenta"
( PGAPPNAME=pr_s1 $Q -c "BEGIN; $(ins 900961 900931 "'c7'"); SELECT pg_sleep(3); COMMIT;" >>"$LOG" 2>&1; echo $? > "$J/s1.rc" ) &
sleep 0.8
( PGAPPNAME=pr_s2 inc "$(ins 900962 900932 "'C 7'")" > "$J/s2.out" ) &
sleep 1.2; W=$(asteapta pr_s2); log "   s2 asteapta lock: $W"; [ "$W" = 1 ] || { wait; pica "s2 nu asteapta"; }
wait; [ "$(cat "$J/s1.rc")" = 0 ] || pica "s1 a picat"; [ "$(cat "$J/s2.out")" = 23505 ] || pica "s2: $(cat "$J/s2.out")"
[ "$($Q -c "SELECT count(*) FROM logistica_active WHERE cod_intern = 'C7'")" = 1 ] || pica "C7 nu e unic"
log "   s1 COMMIT (C7), s2 refuzat 23505, 1 rand"
log "6. revenire / reaplicare / revenire"
rc=$(run $R 20270229160001); [ "$rc" = 0 ] && [ "$(are)" = 0 ] || pica "revenire rc=$rc"
$Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270229160000','20270229160001')"
rc=$(run $M 20270229160000); [ "$rc" = 0 ] && [ "$(are)" = 2 ] || pica "reaplicare rc=$rc"
rc=$(run $R 20270229160001); [ "$rc" = 0 ] && [ "$(are)" = 0 ] || pica "revenire 2 rc=$rc"
curata
log "PROBA VERDE (clona curata: obiecte=$(are), fixture=$($Q -c "SELECT count(*) FROM logistica_active WHERE id BETWEEN 900941 AND 900969"), istoric=$($Q -c "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version LIKE '2027022916000%'"))"
