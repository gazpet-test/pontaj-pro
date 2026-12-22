#!/usr/bin/env bash
# Proba pentru 20270311a (Izometrie E3c — armături / fitinguri pe cantitate), DOAR pe clona locală (system_identifier verificat; clona refăcută pe
# 21.12.2026 are identificatorul nou, suprascriptibil prin PROBA_SISTEM). Livrarea ca la 20270303a: manifestul L15 (generat pe clonă dacă lipsește —
# de revizuit și versionat), amprenta globală, plafonul extins. Date INVENTATE (proiectele 9003xx), DOAR în tranzacții încheiate cu ROLLBACK.
# Sesiunile de DATE se conectează ca superuserul clonei numai ca să comute identitatea (SET SESSION AUTHORIZATION postgres / authenticator +
# SET ROLE authenticated, ca PostgREST); migrarea și revenirea se livrează prin runner, ca postgres (NOSUPERUSER), ca pe producție.
#   0. starea de pornire: corpurile vechi, porțile verzi, fără fixtură;
#   1. R5 pe documente confirmate cu hash-ul PERSISTAT de codul vechi (clona n-are documente): supabase/tests/20270311a_e3c_r5.sql — documentele
#      se creează cu codul vechi, migrarea rulează în ACEEAȘI tranzacție (runner simulat), comparația câmp cu câmp; ROLLBACK;
#   2. manifestele + aplicarea reală (runner); a doua aplicare refuzată;
#   3. cazurile (supabase/tests/20270311a_e3c_cazuri.sql): C1 confirmare (R1'), C2 PV + reapel (R3'' / R8'), C3 hash, C4 avertisment R7, C5 dubla
#      serie refuzată global, C6 D1, C7–C10 cantitate / câmpuri / coloane pe șabloanele vechi, C11–C12 șabloanele vechi + reapelul PV după ieșire,
#      C13 PV fără rânduri conforme, C14 R4 (refuzul explicit în scriitorii finali), C17 R4 pe traseul REAL din teren (fn_izo_sync_push: montaj,
#      tăiere, cuplare), C18 R4 pe traseul REAL de aprobare (fn_izo_aprobare_lot + fn_izo_aproba), C15 R1'' (garda centrală, izolată),
#      C16 storno integral; ROLLBACK;
#   4. revenirea refuzată cu date E3c (supabase/tests/20270311a_e3c_revenire_refuz.sql, runner simulat, ROLLBACK);
#   5. revenire → reaplicare → revenire (L14); istoricul curățat; clona ca la început.
# Utilizare: scripts/probe/proba_20270311a_e3c_armaturi.sh <dir_jurnal>   (din rădăcina repo-ului; psql + python3 în PATH, ca runner-ul)
set -u
J=${1:?dir jurnal}; mkdir -p "$J"; LOG="$J/proba_20270311a.log"; : > "$LOG"
unset PGPASSWORD PGOPTIONS; export PGCLIENTENCODING=UTF8
SIST=${PROBA_SISTEM:-7721750574896637967}; H=127.0.0.1; P=5434
PS="${PSQL_BIN:-psql}"
Q="$PS -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
QA="$PS -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U supabase_admin -d postgres"
N=20270311a_izometrie_e3c_armaturi
M=supabase/migrations/$N.sql; R=supabase/revenire/${N}_ROLLBACK.sql
T=supabase/migrations/$N.l15.tsv; TR=supabase/revenire/${N}_ROLLBACK.l15.tsv
VM=20270311100000; VR=20270311100001
# fn_izo_doc_hash: corpul vechi / nou (md5 prosrc) — martorul stării
V0=9a63b53de19b7205e62508fea86c1517; V1=$(grep -o "('public.fn_izo_doc_hash(bigint)', '[0-9a-f]\{32\}'" "$M" | tail -1 | grep -o "[0-9a-f]\{32\}")
log(){ echo "[$(date +%H:%M:%S)] $*" | tee -a "$LOG"; }
corp(){ $Q -c "SELECT md5(prosrc) FROM pg_proc WHERE oid='public.fn_izo_doc_hash(bigint)'::regprocedure"; }
porti(){ $Q -c "SELECT public.fn_izo_porti_lipsa() = '{}'::text[]"; }
fixtura(){ $Q -c "SELECT count(*) FROM executie_proiecte WHERE id IN (900300, 900302)"; }
nist(){ $Q -c "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')"; }
ist(){ $Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')" >/dev/null && [ "$(nist)" = 0 ]; }
glob(){ bash scripts/livrare_l15_manifest.sh --migrare "$1" --versiune "$2" --tinta-host $H --tinta-port $P --tinta-db postgres --tinta-sistem $SIST \
    --user postgres --plafon-tranzactie-ms 15000 --plafon-extins --compara-cu "$3" 2>&1 | tee -a "$LOG" | grep -o "GLOBAL inainte [0-9a-f]*" | awk '{print $3}'; }
run(){ local g; g=$(glob "$1" "$2" "$3"); [ -n "$g" ] || { echo 98; return; }; echo "$g" > "$J/glob_$2"
  bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem $SIST \
    --tinta-host $H --tinta-port $P --user postgres --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala "$g" --diferente-globale "$3" >>"$LOG" 2>&1; echo $?; }
# 55P03 (lock NOWAIT ocupat, de ex. autovacuum imediat după livrare) = reîncercare, de cel mult 5 ori; orice alt rezultat e final
run5(){ local r i; for i in 1 2 3 4 5; do r=$(run "$@"); [ "$r" = 0 ] && break; grep -q "55P03\|could not obtain lock" <(tail -20 "$LOG") || break
  echo "[$(date +%H:%M:%S)]    (lock ocupat, reincerc $i)" | tee -a "$LOG" >&2; sleep 2; done; echo "$r"; }
manifest(){ [ -f "$3" ] && return 0; log "   manifestul $3 lipseste: il generez pe clona (de revizuit cu --detalii si de versionat)"
  bash scripts/livrare_l15_manifest.sh --migrare "$1" --versiune "$2" --tinta-host $H --tinta-port $P --tinta-db postgres --tinta-sistem $SIST \
    --user postgres --plafon-tranzactie-ms 15000 --plafon-extins --iesire "$3" --detalii "$J/$(basename "$3" .tsv).detalii.txt" >>"$LOG" 2>&1; }
# la eșec: revenire (dacă migrarea e aplicată); istoricul se șterge DOAR cu toate dovezile, altfel rămâne și se raportează starea
pica(){ log "PICAT: $*"; local rr=-
  if [ "$(corp)" = "$V1" ]; then if [ -f "$TR" ] || manifest $R $VR $TR; then rr=$(run5 $R $VR $TR); else rr=manifest_revenire_esuat; fi; fi
  if [ "${REV_RC:-0}" = 0 ] && { [ "$rr" = - ] || [ "$rr" = 0 ]; } && [ "$(corp)" = $V0 ] && [ "$(porti)" = t ] && [ "$(fixtura)" = 0 ]; then
    if ist; then log "   clona readusa (revenire rc=$rr, corp vechi, porti verzi, istoric curatat)"; else log "   ATENTIE: clona readusa, dar istoricul NU s-a curatat: $(nist) randuri pe $VM/$VR"; fi
  else log "   ATENTIE: clona NU e la loc sau revenirea nu e dovedita (revenire proba rc=${REV_RC:-0}, pica rc=$rr, corp $(corp), porti $(porti)); istoricul pastrat: $($Q -c "SELECT string_agg(version, ',') FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')")"; fi
  exit 1; }
date_sql(){ $QA -v MIG="$M" -v REV="$R" -f "$1" > "$2" 2>&1; }

log "0. starea de pornire"
[ -n "$V1" ] || { log "PICAT: md5-ul nou al fn_izo_doc_hash nu se poate citi din migrare"; exit 1; }
[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || { log "PICAT: nu e clona"; exit 1; }
[ "$($QA -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || { log "PICAT: sesiunea de date nu e pe clona"; exit 1; }
[ "$(corp)" = $V0 ] && [ "$(porti)" = t ] && [ "$(fixtura)" = 0 ] && [ "$(nist)" = 0 ] || { log "PICAT: starea de pornire (corp $(corp), porti $(porti), fixtura $(fixtura), istoric $(nist))"; exit 1; }
log "1. R5: documente confirmate cu codul vechi (hash persistat) -> migrarea in aceeasi tranzactie (runner simulat) -> comparatie; ROLLBACK"
date_sql supabase/tests/20270311a_e3c_r5.sql "$J/r5.out"; rc=$?
[ $rc -eq 0 ] && grep -q "^R5_OK" "$J/r5.out" || pica "R5: rc=$rc $(grep -m3 "REZ\|ERROR" "$J/r5.out")"
[ "$(corp)" = $V0 ] && [ "$(fixtura)" = 0 ] || pica "R5 a lasat urme (corp $(corp), fixtura $(fixtura))"
log "   R5 verde: $(grep "^R5_OK" "$J/r5.out" | cut -f2)"
log "2. manifestul migrarii + aplicarea (runner)"; manifest $M $VM $T || pica "manifest $T"
A=$(run5 $M $VM $T); [ "$A" = 0 ] && [ "$(corp)" = "$V1" ] && [ "$(porti)" = t ] || pica "aplicare rc=$A (corp $(corp))"
# a doua aplicare (Jakarinos r2 P2): direct prin runner, cu amprenta globală de la prima aplicare (nu prin glob, care ar da 98 din alt motiv);
# trebuie EXACT codul 11 și diagnosticul „DEJA ÎNREGISTRATĂ” al acestei migrări, apărut în jurnal DUPĂ apel
L0=$(wc -l < "$LOG")
bash scripts/livrare_migrare.sh --migrare $M --sha256 "$(sha256sum $M | cut -d' ' -f1)" --versiune $VM --tinta-db postgres --tinta-sistem $SIST   --tinta-host $H --tinta-port $P --user postgres --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala "$(cat "$J/glob_$VM")" --diferente-globale $T >>"$LOG" 2>&1; A2=$?
tail -n +$((L0+1)) "$LOG" | grep -q "DEJA ÎNREGISTRATĂ: 20270311a_izometrie_e3c_armaturi v$VM" && [ "$A2" = 11 ] || pica "a doua aplicare: cod $A2 fara diagnosticul DEJA INREGISTRATA"
log "   aplicata; a doua aplicare refuzata (11, DEJA INREGISTRATA)"
log "3. cazurile (C0-C18), tranzactie anulata"
date_sql supabase/tests/20270311a_e3c_cazuri.sql "$J/cazuri.out"; rc=$?
[ $rc -eq 0 ] && grep -q "^PROBA_CAZURI_OK" "$J/cazuri.out" || pica "cazuri: rc=$rc $(grep -m3 "REZ\|ERROR" "$J/cazuri.out")"
[ "$(fixtura)" = 0 ] || pica "cazurile au lasat urme"
log "   cazuri verzi: C0-C18"
log "3b. concurenta cu doua sesiuni reale (scripts/probe/proba_20270311a_concurenta.sh)"
bash scripts/probe/proba_20270311a_concurenta.sh "$J/concurenta" >>"$LOG" 2>&1 || pica "concurenta: $(tail -2 "$J/concurenta/concurenta.log")"
log "   $(tail -1 "$J/concurenta/concurenta.log" | cut -c12-)"
log "4. revenirea refuzata cu date E3c (runner simulat, tranzactie anulata)"
date_sql supabase/tests/20270311a_e3c_revenire_refuz.sql "$J/revenire_refuz.out"; rc=$?
[ $rc -ne 0 ] && grep -q "revenire refuzata: 1 documente aviz_armaturi, 0 bucati alt, 0 evenimente intrare_aviz_armaturi, 1 randuri" "$J/revenire_refuz.out" \
  && ! grep -q REVENIRE_NEREFUZATA "$J/revenire_refuz.out" || pica "revenirea nu a refuzat datele E3c: $(tail -3 "$J/revenire_refuz.out")"
[ "$(corp)" = "$V1" ] && [ "$(fixtura)" = 0 ] || pica "refuzul revenirii a schimbat ceva"
log "   refuz cu mesajul asteptat; nimic schimbat"
log "5. revenire -> reaplicare -> revenire"; manifest $R $VR $TR || pica "manifest $TR"
A=$(run5 $R $VR $TR); REV_RC=$A; [ "$A" = 0 ] && [ "$(corp)" = $V0 ] && [ "$(porti)" = t ] || pica "revenire rc=$A"; ist || pica "istoricul dupa revenire: $(nist) randuri"
A=$(run5 $M $VM $T); [ "$A" = 0 ] && [ "$(corp)" = "$V1" ] || pica "reaplicare rc=$A"
A=$(run5 $R $VR $TR); REV_RC=$A; [ "$A" = 0 ] && [ "$(corp)" = $V0 ] && [ "$(porti)" = t ] || pica "revenire 2 rc=$A"
[ "$(fixtura)" = 0 ] || pica "clona nu e la loc (fixtura ramasa)"
ist || pica "istoricul dupa revenirea 2: $(nist) randuri"
[ "$(nist)" = 0 ] || pica "istoric ramas: $(nist)"
log "PROBA VERDE (corp $(corp), porti verzi, fixturi anulate, istoric curat)"
