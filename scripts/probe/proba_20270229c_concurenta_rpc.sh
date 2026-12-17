#!/usr/bin/env bash
# Proba de concurență pentru 20270229c (v3.4) și revenirea ei, DOAR pe clona locală (system_id verificat la fiecare pas).
# Copia probei 20270229a (r7) pe v3.4 (seria „SCP”, tronsonul T4). Cerința Jakarinos r6 (la v3.3): două sesiuni cu barieră pe RPC-ul REAL de confirmare (fn_sud_buletin_confirma) și pe o scriere pe tronson
# (fn_sud_sudura_elimina), în ambele intercalări, pentru migrare și pentru revenire. Date inventate (proiect / tronson / buletine 9000xx).
#
#   I1 (RPC întâi): S2 ține deschis un apel de confirmare → livrarea refuză 55P03 (NOWAIT), nimic aplicat.
#   I2 (livrarea întâi): sesiunea E rulează liniile LOCK TABLE + CREATE OR REPLACE-ul din fișier și ține tranzacția (barieră);
#       în acest timp S2 cheamă confirmarea și eliminarea: ambele AȘTEAPTĂ (la FOR UPDATE, înaintea normalizării);
#       după COMMIT-ul livrării ele continuă și scriu cu normalizatorul NOU. Fără deadlock, fără rând scris cu normalizatorul vechi.
#
# Utilizare: scripts/probe/proba_20270229c_concurenta_rpc.sh <dir_jurnal>   (rulează din rădăcina repo-ului; clona = 127.0.0.1:5434)
# Ieșire: 0 = toate verificările trecute; altfel prima verificare picată. Jurnalul complet în <dir_jurnal>/proba_concurenta.log.
set -u
J=${1:?dir jurnal}; mkdir -p "$J"; LOG="$J/proba_concurenta.log"; : > "$LOG"
unset PGPASSWORD
SIST=7707778163907470425; H=127.0.0.1; P=5434
Q="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
M=supabase/migrations/20270229c_izometrie_cod_sudura_v34.sql; R=supabase/revenire/20270229c_izometrie_cod_sudura_v34_ROLLBACK.sql
T=supabase/migrations/20270229c_izometrie_cod_sudura_v34.l15.tsv; TR=supabase/revenire/20270229c_izometrie_cod_sudura_v34_ROLLBACK.l15.tsv
UID_OWNER=00000000-0000-4000-8000-000000000001
CL="SELECT set_config('request.jwt.claims', '{\"sub\":\"$UID_OWNER\",\"role\":\"authenticated\"}', false);"
log(){ echo "$*" | tee -a "$LOG"; }
pica(){ log "PICAT: $*"; exit 1; }
[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || pica "nu e clona"
# amprenta globală L15 (compara-cu), calculată ÎNAINTEA sesiunilor concurente (care țin lock-uri)
glob(){ bash scripts/livrare_l15_manifest.sh --migrare "$1" --versiune "$2" --tinta-host $H --tinta-port $P --tinta-db postgres --tinta-sistem $SIST \
    --user postgres --plafon-tranzactie-ms 15000 --plafon-extins --compara-cu "$3" 2>&1 | grep -o "GLOBAL inainte [0-9a-f]*" | awk '{print $3}'; }
run(){ # $1 fișier, $2 versiune, $3 manifest, $4 amprenta globală (din glob); restul ieșirii în jurnal
  [ -n "${4:-}" ] || pica "amprenta globala goala"
  bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem $SIST \
    --tinta-host $H --tinta-port $P --user postgres --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala "$4" --diferente-globale "$3" >>"$LOG" 2>&1
}
ist(){ $Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270229140000', '20270229140001')"; }
fixture(){ $Q >>"$LOG" 2>&1 <<SQL
BEGIN;
DELETE FROM sud_suduri_eliminate WHERE tronson_id = 900020; DELETE FROM sud_buletin_randuri WHERE buletin_id BETWEEN 900020 AND 900029;
DELETE FROM sud_buletine WHERE id BETWEEN 900020 AND 900029; DELETE FROM executie_tronsoane WHERE id = 900020; DELETE FROM executie_proiecte WHERE id = 900020;
INSERT INTO executie_proiecte (id, cod_intern, nume) VALUES (900020, 'P-V33C', 'proba concurenta v3.4');
INSERT INTO executie_tronsoane (id, proiect_id, cod) VALUES (900020, 900020, 'T4');
INSERT INTO sud_buletine (id, proiect_id, tronson_id, numar, numar_cheie, metoda, data_buletin, fisier_path, fisier_sha256, incarcat_de, stare) OVERRIDING SYSTEM VALUE
SELECT 900020 + i, 900020, 900020, 'V33C-' || i, 'V33C-' || i, 'PA-UT', DATE '2026-12-16', 'proba/v33c' || i || '.pdf', repeat(i::text, 64), '$UID_OWNER', 'ciorna'
  FROM generate_series(1, 4) i;
COMMIT;
SQL
}
curata(){ $Q -c "DELETE FROM sud_suduri_eliminate WHERE tronson_id = 900020; DELETE FROM sud_buletin_randuri WHERE buletin_id BETWEEN 900020 AND 900029;
  DELETE FROM sud_buletine WHERE id BETWEEN 900020 AND 900029; DELETE FROM executie_tronsoane WHERE id = 900020; DELETE FROM executie_proiecte WHERE id = 900020" >>"$LOG" 2>&1; }
confirma(){ echo "$CL SELECT public.fn_sud_buletin_confirma($1, 1, '[{\"cod_raw\":\"$2\",\"rezultat\":\"acceptat\"}]'::jsonb);"; }
elimina(){ echo "$CL SELECT public.fn_sud_sudura_elimina(900020, '$1', 'proba concurenta', NULL);"; }
rand(){ $Q -c "SELECT stare_cod || '|' || coalesce(cheie, '-') FROM sud_buletin_randuri WHERE buletin_id = $1"; }
corp(){ $Q -c "SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = 'public.fn_sud_cod_normalizeaza(text,integer)'::regprocedure"; }
V32=79fc65aa6a9d77925a57f27d4b489fa9; V33=13699c3893285b9ce2e1c868e3392e37  # V32 = corpul dinainte (v3.3), V33 = corpul nou (v3.4)
# lock-urile livrării (pid-ul din pg_stat_activity cu textul ei) — dovada că bariera a prins-o DUPĂ lock-uri
lockuri_livrare(){ $Q -c "SELECT string_agg(l.relation::regclass || ':' || l.mode, ',' ORDER BY l.relation::regclass::text) FROM pg_locks l
  JOIN pg_stat_activity a ON a.pid = l.pid WHERE a.query LIKE '%gazpet.livrare_migrare%' AND a.pid <> pg_backend_pid() AND l.granted
  AND l.relation IN ('public.sud_buletin_randuri'::regclass, 'public.sud_buletine'::regclass, 'public.executie_tronsoane'::regclass)"; }
asteapta_lock(){ $Q -c "SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%$1%' AND pid <> pg_backend_pid()"; }

[ "$(corp)" = "$V32" ] || pica "start: corpul nu e v3.3"
fixture
log "== MIGRARE I1: S2 ține deschisă o confirmare (rând scris, buletin FOR UPDATE) -> livrarea refuză 55P03"
G=$(glob $M 20270229140000 $T); n55=$(grep -c "could not obtain lock" "$LOG"); $Q -c "BEGIN; $(confirma 900021 T4SCP1) SELECT pg_sleep(6); ROLLBACK;" >/dev/null 2>&1 & HP=$!; sleep 2
run $M 20270229140000 $T $G; rc=$?; [ $rc -eq 10 ] || pica "I1 migrare: cod $rc (asteptat 10)"
[ "$(grep -c "could not obtain lock" "$LOG")" -gt "$n55" ] || pica "I1 migrare: fara 55P03 nou in jurnal"; [ "$(corp)" = "$V32" ] || pica "I1: corp schimbat"; wait $HP
log "   ok: refuz 55P03, corp v3.3"

log "== MIGRARE I1b: S2 ține deschisă o eliminare (tronson FOR UPDATE) -> livrarea refuză 55P03"
G=$(glob $M 20270229140000 $T); n55=$(grep -c "could not obtain lock" "$LOG"); $Q -c "BEGIN; $(elimina T4S82) SELECT pg_sleep(6); ROLLBACK;" >/dev/null 2>&1 & HP=$!; sleep 2
run $M 20270229140000 $T $G; rc=$?; [ $rc -eq 10 ] || pica "I1b migrare: cod $rc"; [ "$(corp)" = "$V32" ] || pica "I1b: corp schimbat"; [ "$(grep -c "could not obtain lock" "$LOG")" -gt "$n55" ] || pica "fara 55P03 nou in jurnal"; wait $HP
log "   ok: refuz, corp v3.3"

# I2 — bariera: runnerul pune lock_timeout = 1 s pe înregistrare, deci livrarea nu poate fi ținută deschisă din afară. Sesiunea E rulează
# EXACT instrucțiunile cu efect concurent ale fișierului: toate liniile „LOCK TABLE” (în ordinea din fișier) și CREATE OR REPLACE-ul
# normalizatorului (extrase din fișier, nu rescrise), apoi ține tranzacția deschisă 4 s și face COMMIT. RPC-urile sunt cele REALE.
extrage(){ # $1 fișier -> SQL-ul sesiunii E
  echo "SET application_name = 'proba_bariera_v34'; BEGIN;"
  grep -E '^\s*LOCK TABLE' "$1"
  awk '/^CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza/{p=1} p{print} p&&/\$f\$;/{exit}' "$1"
  echo "SELECT pg_sleep(4); COMMIT;"
}
lockuri_E(){ $Q -c "SELECT string_agg(l.relation::regclass || ':' || l.mode, ',' ORDER BY l.relation::regclass::text) FROM pg_locks l
  JOIN pg_stat_activity a ON a.pid = l.pid WHERE a.application_name = 'proba_bariera_v34' AND l.granted AND l.locktype = 'relation'
  AND l.relation::regclass::text IN ('sud_buletin_randuri', 'sud_buletine', 'executie_tronsoane')"; }
ASTEPTAT="executie_tronsoane:ExclusiveLock,sud_buletin_randuri:AccessExclusiveLock,sud_buletine:ExclusiveLock"
bariera(){ # $1 fișier, $2 cod confirmat (buletin $3), $4 cod eliminat, $5 prefix ieșiri
  extrage "$1" > "$J/$5_E.sql"; ( $Q -f "$J/$5_E.sql" > "$J/$5_E.out" 2>&1; echo "rc=$?" >> "$J/$5_E.out" ) & PE=$!; sleep 1.5
  L=$(lockuri_E); log "   lock-uri ținute de E: $L"; [ "$L" = "$ASTEPTAT" ] || pica "$5: lock-urile E nu sunt cele asteptate"
  ( $Q -c "$(confirma $3 $2)" > "$J/$5_conf.out" 2>&1; echo "rc=$?" >> "$J/$5_conf.out" ) & P1=$!
  ( $Q -c "$(elimina $4)" > "$J/$5_elim.out" 2>&1; echo "rc=$?" >> "$J/$5_elim.out" ) & P2=$!; sleep 1
  [ "$(asteapta_lock fn_sud_buletin_confirma)" = "1" ] || pica "$5: confirmarea nu asteapta lock"
  [ "$(asteapta_lock fn_sud_sudura_elimina)" = "1" ] || pica "$5: eliminarea nu asteapta lock"
  [ "$($Q -c "SELECT count(*) FROM sud_buletin_randuri WHERE buletin_id = $3")" = "0" ] || pica "$5: randul a aparut inainte de COMMIT"
  log "   confirmarea și eliminarea așteaptă la lock (înaintea normalizării)"
  wait $PE $P1 $P2
  grep -q "rc=0" "$J/$5_E.out" || pica "$5: sesiunea E a picat: $(tail -3 "$J/$5_E.out")"
  grep -qi "deadlock" "$J/$5_conf.out" "$J/$5_elim.out" && pica "$5: deadlock"; return 0
}

log "== MIGRARE I2: E ține lock-urile + normalizatorul v3.4 (din fișier); confirmarea + eliminarea așteaptă, apoi scriu cu v3.4"
bariera $M T4SCP1 900022 T4SCP2 i2m
grep -q "rc=0" "$J/i2m_conf.out" && ! grep -q ERROR "$J/i2m_conf.out" || pica "I2: confirmarea a picat: $(cat "$J/i2m_conf.out")"
grep -q "rc=0" "$J/i2m_elim.out" && ! grep -q ERROR "$J/i2m_elim.out" || pica "I2: eliminarea a picat: $(cat "$J/i2m_elim.out")"
[ "$(corp)" = "$V33" ] || pica "I2: corp nu e v3.4"
[ "$(rand 900022)" = "ok|T4S1#SCP" ] || pica "I2: randul confirmat dupa COMMIT nu e v3.4: $(rand 900022) / $(cat "$J/i2m_conf.out")"
[ "$($Q -c "SELECT cheie FROM sud_suduri_eliminate WHERE tronson_id = 900020")" = "T4S2#SCP" ] || pica "I2: eliminarea nu e v3.4: $(cat "$J/i2m_elim.out")"
log "   ok: rândul confirmat = ok|T4S1#SCP, eliminarea = T4S2#SCP (normalizatorul nou, citit după COMMIT), fără deadlock"

curata; fixture
log "== REVENIRE I2: E ține lock-urile revenirii + normalizatorul v3.3 (din fișierul de revenire); confirmarea scrie v3.3, eliminarea v3.4 e refuzată"
bariera $R T4SCP2 900023 T4SCP1 i2r
[ "$(corp)" = "$V32" ] || pica "I2 revenire: corp nu e v3.3"
[ "$(rand 900023 | cut -d'|' -f1)" = "nepotrivit" ] || pica "I2 revenire: randul dupa revenire nu e v3.3: $(rand 900023)"
[ "$($Q -c "SELECT count(*) FROM sud_suduri_eliminate WHERE tronson_id = 900020")" = "0" ] || pica "I2 revenire: eliminarea v3.4 a trecut"
grep -q "rc=0" "$J/i2r_conf.out" && ! grep -q ERROR "$J/i2r_conf.out" || pica "I2 revenire: confirmarea a picat: $(cat "$J/i2r_conf.out")"
grep -q "ERROR:  sud: codul sudurii nu e valid pe acest tronson" "$J/i2r_elim.out" || pica "I2 revenire: eliminarea nu e refuzata cu motivul asteptat: $(cat "$J/i2r_elim.out")"
[ "$($Q -c "SELECT count(*) FROM sud_buletin_randuri WHERE buletin_id BETWEEN 900020 AND 900029 AND sufix = '#SCP'")" = "0" ] || pica "I2 revenire: chei v3.4"
log "   ok: confirmarea a scris nepotrivit (v3.3), eliminarea refuzată ($(grep -o 'ERROR:.*' "$J/i2r_elim.out" | cut -c1-90)), fără deadlock"

curata
log "== livrarea reală (runner), fără concurență, ca bază pentru revenirea I1"
G=$(glob $M 20270229140000 $T); run $M 20270229140000 $T $G; rc=$?; [ $rc -eq 0 ] || pica "aplicare reala: cod $rc"; [ "$(corp)" = "$V33" ] || pica "aplicare: corp"
# manifestul L15 al revenirii se generează pe clonă cu v3.4 aplicată, fără datele probei (ca în ciclul standard)
if [ "${REGENEREAZA_MANIFEST_REVENIRE:-0}" = "1" ]; then rm -f "$TR"
  bash scripts/livrare_l15_manifest.sh --migrare $R --versiune 20270229140001 --tinta-host $H --tinta-port $P --tinta-db postgres --tinta-sistem $SIST \
    --user postgres --plafon-tranzactie-ms 15000 --plafon-extins --iesire "$TR" >>"$LOG" 2>&1 || pica "manifest revenire"; fi
fixture
log "== REVENIRE I1: S2 ține deschisă o confirmare -> revenirea refuză 55P03"
G=$(glob $R 20270229140001 $TR); n55=$(grep -c "could not obtain lock" "$LOG"); $Q -c "BEGIN; $(confirma 900021 T4S82) SELECT pg_sleep(6); ROLLBACK;" >/dev/null 2>&1 & HP=$!; sleep 2
run $R 20270229140001 $TR $G; rc=$?; [ $rc -eq 10 ] || pica "I1 revenire: cod $rc"; [ "$(corp)" = "$V33" ] || pica "I1 revenire: corp schimbat"; [ "$(grep -c "could not obtain lock" "$LOG")" -gt "$n55" ] || pica "fara 55P03 nou in jurnal"; wait $HP
log "   ok: refuz, corp v3.4"
log "== REVENIRE I1b: S2 ține deschisă o eliminare -> revenirea refuză 55P03"
G=$(glob $R 20270229140001 $TR); n55=$(grep -c "could not obtain lock" "$LOG"); $Q -c "BEGIN; $(elimina T4S82) SELECT pg_sleep(6); ROLLBACK;" >/dev/null 2>&1 & HP=$!; sleep 2
run $R 20270229140001 $TR $G; rc=$?; [ $rc -eq 10 ] || pica "I1b revenire: cod $rc"; [ "$(corp)" = "$V33" ] || pica "I1b revenire: corp schimbat"; [ "$(grep -c "could not obtain lock" "$LOG")" -gt "$n55" ] || pica "fara 55P03 nou in jurnal"; wait $HP
log "   ok: refuz, corp v3.4"
curata
log "== revenirea reală (runner), fără concurență"
G=$(glob $R 20270229140001 $TR); run $R 20270229140001 $TR $G; rc=$?; [ $rc -eq 0 ] || pica "revenire reala: cod $rc"; [ "$(corp)" = "$V32" ] || pica "revenire: corp"
ist
log "TOATE VERIFICARILE TRECUTE (corp final v3.3, istoricul curatat)"
