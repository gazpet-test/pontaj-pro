#!/usr/bin/env bash
# Proba de concurență DDL pentru 20270229d (v_declaratie_tehnica_status), DOAR pe clona locală (system_id verificat).
# I1 (cititorul întâi): S1 ține un SELECT pe view într-o tranzacție deschisă; livrarea (runnerul real) cere ACCESS EXCLUSIVE și AȘTEAPTĂ
#     (wait_event Lock, verificat în pg_stat_activity), aplică abia după COMMIT-ul lui S1. Ambele procese așteptate după PID, cu codul lor.
# I2 (DDL-ul întâi): sesiunea E rulează EXACT liniile LOCK + CREATE OR REPLACE din fișierul migrării și ține tranzacția 4 s; cititorul S2
#     AȘTEAPTĂ (wait_event Lock), apoi vede definiția nouă (poate_emite pe fixture). Runnerul nu poate fi ținut deschis din afară (lock_timeout 1 s).
# Apoi revenirea reală prin runner; la final: definiția veche (md5), istoricul curățat, fixture-ul șters.
# Utilizare: scripts/probe/proba_20270229d_concurenta.sh <dir_jurnal>  (din rădăcina repo-ului; clona = 127.0.0.1:5434)
set -u
J=${1:?dir jurnal}; mkdir -p "$J"; LOG="$J/proba_concurenta.log"; : > "$LOG"
unset PGPASSWORD
SIST=7707778163907470425; H=127.0.0.1; P=5434
Q="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
M=supabase/migrations/20270229d_logistica_rovinieta_peste_3_5t.sql; R=supabase/revenire/20270229d_logistica_rovinieta_peste_3_5t_ROLLBACK.sql
VECHI=d9f06ff58a5af4f1b04e1373f76833b4; NOU=8f6ccc095813657bf4345b5474b94ed4
log(){ echo "[$(date +%H:%M:%S.%N | cut -c1-12)] $*" | tee -a "$LOG"; }
pica(){ log "PICAT: $*"; exit 1; }
[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || pica "nu e clona"
md5v(){ $Q -c "SELECT md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true))"; }
run(){ bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem $SIST \
    --tinta-host $H --tinta-port $P --user postgres >>"$LOG" 2>&1; }
asteapta(){ $Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = '$1' AND wait_event_type = 'Lock'"; }
# fixture comis (date inventate 9009xx): Camion cu ITP + RCA fără rovinietă
$Q >>"$LOG" 2>&1 <<'SQL'
BEGIN;
INSERT INTO logistica_categorii (id, tip) VALUES (900901, 'Camion');
INSERT INTO logistica_tipuri_documente (id, nume) VALUES (900911, 'ITP'), (900912, 'RCA');
INSERT INTO logistica_active (id, categorie_id, fara_service_gazpet, vandut, nr_inventar) VALUES (900921, 900901, true, false, 'PROBA-921');
INSERT INTO logistica_documente (tip_id, entitate_tip, entitate_id, data_expirare, fara_expirare) VALUES (900911, 'activ', 900921, current_date + 100, false), (900912, 'activ', 900921, current_date + 100, false);
COMMIT;
SQL
curata(){ $Q -c "DELETE FROM logistica_documente WHERE entitate_id = 900921; DELETE FROM logistica_active WHERE id = 900921;
  DELETE FROM logistica_tipuri_documente WHERE id IN (900911, 900912); DELETE FROM logistica_categorii WHERE id = 900901;
  DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270229150000', '20270229150001')" >>"$LOG" 2>&1; }
trap curata EXIT
[ "$(md5v)" = "$VECHI" ] || pica "start: definitia nu e cea veche"
pe(){ $Q -c "SELECT poate_emite_declaratie FROM v_declaratie_tehnica_status WHERE activ_id = 900921"; }
[ "$(pe)" = "f" ] || pica "start: camionul de proba poate emite deja"
log "start: definitia veche ($VECHI), camionul fara rovinieta: poate_emite = f"

log "== I1: S1 (cititor) tine SELECT pe view 6 s; livrarea asteapta lock-ul, aplica dupa COMMIT-ul lui S1"
( PGAPPNAME=proba_s1 $Q -c "BEGIN; SELECT count(*) FROM v_declaratie_tehnica_status; SELECT pg_sleep(6); COMMIT;" > "$J/i1_s1.out" 2>&1; echo "rc=$?" >> "$J/i1_s1.out" ) & PS1=$!; sleep 1
( PGAPPNAME=proba_livrare run "$M" 20270229150000; echo "rc=$?" > "$J/i1_liv.rc" ) & PL=$!; sleep 2
[ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%v_declaratie_tehnica_status%' AND pid <> pg_backend_pid()")" -ge 1 ] \
  || pica "I1: livrarea nu asteapta lock-ul"
[ "$(md5v)" = "$VECHI" ] || pica "I1: definitia s-a schimbat inainte de COMMIT-ul cititorului"
log "   livrarea asteapta lock-ul (wait_event Lock); definitia inca veche"
wait $PS1 $PL
grep -q "rc=0" "$J/i1_s1.out" || pica "I1: cititorul a picat: $(cat "$J/i1_s1.out")"
grep -q "rc=0" "$J/i1_liv.rc" || pica "I1: livrarea nu a aplicat ($(cat "$J/i1_liv.rc"))"
[ "$(md5v)" = "$NOU" ] || pica "I1: definitia dupa livrare nu e cea noua"
[ "$(pe)" = "t" ] || pica "I1: camionul nu poate emite dupa migrare"
log "   ok: cititorul a terminat (rc=0), livrarea a aplicat dupa el (rc=0); definitia noua, poate_emite = t"

log "== revenire reala (runner), pentru I2"
run "$R" 20270229150001 || pica "revenire: cod $?"; [ "$(md5v)" = "$VECHI" ] || pica "revenire: definitia nu e cea veche"
$Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270229150000', '20270229150001')" >>"$LOG" 2>&1
log "   ok: definitia veche, poate_emite = $(pe)"

log "== I2: E tine LOCK + CREATE OR REPLACE din fisierul migrarii 4 s; cititorul S2 asteapta, apoi vede definitia noua"
{ echo "SET application_name = 'proba_E'; BEGIN;"; grep -E '^LOCK TABLE' "$M"
  awk '/^CREATE OR REPLACE VIEW public.v_declaratie_tehnica_status/{p=1} p{print} p&&/;[[:space:]]*$/{exit}' "$M"
  echo "SELECT pg_sleep(4); COMMIT;"; } > "$J/i2_E.sql"
grep -q "ACCESS EXCLUSIVE" "$J/i2_E.sql" && grep -q "CREATE OR REPLACE VIEW" "$J/i2_E.sql" || pica "I2: extragerea din fisier"
( $Q -f "$J/i2_E.sql" > "$J/i2_E.out" 2>&1; echo "rc=$?" >> "$J/i2_E.out" ) & PE=$!; sleep 1
( PGAPPNAME=proba_s2 $Q -c "SELECT poate_emite_declaratie FROM v_declaratie_tehnica_status WHERE activ_id = 900921" > "$J/i2_s2.out" 2>&1; echo "rc=$?" >> "$J/i2_s2.out" ) & PS2=$!; sleep 1
[ "$(asteapta proba_s2)" = "1" ] || pica "I2: cititorul nu asteapta lock-ul"
log "   cititorul asteapta lock-ul (wait_event Lock)"
wait $PE $PS2
grep -q "rc=0" "$J/i2_E.out" || pica "I2: sesiunea E a picat: $(tail -3 "$J/i2_E.out")"
grep -q "rc=0" "$J/i2_s2.out" || pica "I2: cititorul a picat: $(cat "$J/i2_s2.out")"
[ "$(head -1 "$J/i2_s2.out")" = "t" ] || pica "I2: cititorul nu vede definitia noua: $(cat "$J/i2_s2.out")"
[ "$(md5v)" = "$NOU" ] || pica "I2: definitia dupa E nu e cea noua"
log "   ok: E a terminat (rc=0); cititorul a terminat (rc=0) si a vazut poate_emite = t (definitia noua)"

log "== revenire reala finala (runner)"
# definitia pusă de E e identică cu cea a migrării (md5); revenirea o recunoaște
run "$R" 20270229150001 || pica "revenire finala: cod $?"; [ "$(md5v)" = "$VECHI" ] || pica "revenire finala"
log "TOATE VERIFICARILE TRECUTE (definitia veche $VECHI, poate_emite = $(pe))"
