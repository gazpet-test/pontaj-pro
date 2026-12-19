#!/usr/bin/env bash
# Proba pentru 20270303a (regula B: pachet APROBAT acceptat doar pe tronsonul-țintă), DOAR pe clona locală, cu 20270229f aplicată.
# Livrarea ca la 20270229f: manifestul L15 (generat pe clonă dacă lipsește — de revizuit și versionat), amprenta globală, plafonul extins.
# Fixture-ul = cel al probei 20270229f (extras din scripts/probe/proba_20270229f_avize_istorice.sh), într-o tranzacție ANULATĂ. Rândul B 1
# (bucata PRA155Y1, în pachetul 900291 de pe tronsonul-țintă 900291) primește pe rând: draft / aprobat / trimis_aprobare / + un pachet aprobat pe alt tronson.
# 1. aplicare (corp 7e512a4a, porți verzi); cazurile cu regula NOUĂ; a doua aplicare refuzată;
# 2. revenire (corp 40cad776); ACELEAȘI cazuri cu regula VECHE — doar „aprobat pe țintă” diferă (veche: pachet_aprobat; nouă: nimic);
# 3. reaplicare → revenire; istoricul curățat. Utilizare: scripts/probe/proba_20270303a_regula_b.sh <dir_jurnal>
set -u
J=${1:?dir jurnal}; mkdir -p "$J"; LOG="$J/proba_20270303a.log"; : > "$LOG"
unset PGPASSWORD; export PGCLIENTENCODING=UTF8
SIST=7707778163907470425; H=127.0.0.1; P=5434
Q="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
N=20270303a_izometrie_avize_b_pachet_aprobat
M=supabase/migrations/$N.sql; R=supabase/revenire/${N}_ROLLBACK.sql
T=supabase/migrations/$N.l15.tsv; TR=supabase/revenire/${N}_ROLLBACK.l15.tsv
VM=20270303100000; VR=20270303100001
V0=40cad7761497d3b99a68b3303c23c2cf; V1=7e512a4a1187ef752e49d882a14d70a5
log(){ echo "[$(date +%H:%M:%S)] $*" | tee -a "$LOG"; }
corp(){ $Q -c "SELECT md5(prosrc) FROM pg_proc WHERE oid='public.fn_izo_avize_istorice_abateri(uuid,bigint)'::regprocedure"; }
porti(){ $Q -c "SELECT public.fn_izo_porti_lipsa() = '{}'::text[]"; }
ist(){ $Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')"; }
glob(){ bash scripts/livrare_l15_manifest.sh --migrare "$1" --versiune "$2" --tinta-host $H --tinta-port $P --tinta-db postgres --tinta-sistem $SIST \
    --user postgres --plafon-tranzactie-ms 15000 --plafon-extins --compara-cu "$3" 2>&1 | tee -a "$LOG" | grep -o "GLOBAL inainte [0-9a-f]*" | awk '{print $3}'; }
run(){ local g; g=$(glob "$1" "$2" "$3"); [ -n "$g" ] || { echo 98; return; }
  bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem $SIST \
    --tinta-host $H --tinta-port $P --user postgres --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala "$g" --diferente-globale "$3" >>"$LOG" 2>&1; echo $?; }
manifest(){ [ -f "$3" ] && return 0; log "   manifestul $3 lipseste: il generez pe clona (de revizuit cu --detalii si de versionat)"
  bash scripts/livrare_l15_manifest.sh --migrare "$1" --versiune "$2" --tinta-host $H --tinta-port $P --tinta-db postgres --tinta-sistem $SIST \
    --user postgres --plafon-tranzactie-ms 15000 --plafon-extins --iesire "$3" --detalii "$J/$(basename "$3" .tsv).detalii.txt" >>"$LOG" 2>&1 || pica "manifest $3"; }
pica(){ log "PICAT: $*"; if [ "$(corp)" = $V1 ]; then [ -f "$TR" ] || manifest $R $VR $TR; run $R $VR $TR >/dev/null; fi; ist; exit 1; }
[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || { log "PICAT: nu e clona"; exit 1; }
[ "$(corp)" = $V0 ] && [ "$(porti)" = t ] || { log "PICAT: starea de pornire (corp $(corp))"; exit 1; }
awk '/^cat > "\$J\/fixtura.sql" <<.SQL.$/{f=1;next} f&&/^SQL$/{exit} f' scripts/probe/proba_20270229f_avize_istorice.sh > "$J/fixtura.sql"
[ -s "$J/fixtura.sql" ] || pica "fixture-ul nu s-a extras"
# cazurile pe rândul B 1 (bucata PRA155Y1, pachetul 900291 de pe tronsonul-țintă 900291): status draft / aprobat / trimis_aprobare pe țintă;
# „altul” = 900291 rămâne draft + un pachet NOU 900293, APROBAT, pe tronsonul 900292 (pachetul nu se mută de pe tronson: garda registrului)
cazuri(){ local out=''
  for c in draft aprobat trimis_aprobare altul; do
    local sql r
    if [ "$c" = altul ]; then
      sql="INSERT INTO executie_pachete_lansare (id, proiect_id, tronson_id, status) VALUES (900293, 900290, 900292, 'aprobat');
INSERT INTO executie_tevi (id, pachet_id, poz_in_pachet, tip_rand, serie_unica) VALUES (900293, 900293, 1, 'teava', 'PRA155Y1');
UPDATE izo_avize_istorice_randuri SET pachete_asteptate = '900291:900291:draft;900293:900292:aprobat' WHERE lot_id = 'a1550000-0000-4000-8000-00000000000b' AND ordine = 1;"
    else
      sql="UPDATE executie_pachete_lansare SET status = '$c' WHERE id = 900291;
UPDATE izo_avize_istorice_randuri SET pachete_asteptate = '900291:900291:$c' WHERE lot_id = 'a1550000-0000-4000-8000-00000000000b' AND ordine = 1;"
    fi
    r=$($Q 2>&1 <<SQL | tail -1
BEGIN;
SET LOCAL search_path = public, pg_temp;
\i $J/fixtura.sql
$sql
SELECT coalesce(string_agg(a.o_abatere, ',' ORDER BY a.o_abatere), '-') FROM public.fn_izo_avize_istorice_abateri('a1550000-0000-4000-8000-00000000000b') a
 WHERE a.o_ordine = 1 AND a.o_abatere LIKE 'pachet%';
ROLLBACK;
SQL
)
    out="$out $c=$r"
  done
  echo "$out"; }
log "0. manifestul migrarii"; manifest $M $VM $T
log "1. aplicare"
A=$(run $M $VM $T); [ "$A" = 0 ] && [ "$(corp)" = $V1 ] && [ "$(porti)" = t ] || pica "aplicare rc=$A (corp $(corp))"
NOU=$(cazuri); log "   regula noua:$NOU"
[ "$NOU" = " draft=- aprobat=- trimis_aprobare=pachet_aprobat altul=pachet_alt_tronson,pachet_aprobat" ] || pica "regula noua: $NOU"
A2=$(run $M $VM $T); [ "$A2" = 11 ] || [ "$A2" = 98 ] || pica "a doua aplicare: $A2"; log "   a doua aplicare refuzata ($A2)"
log "2. revenire + aceleasi cazuri cu regula veche"; manifest $R $VR $TR
A=$(run $R $VR $TR); [ "$A" = 0 ] && [ "$(corp)" = $V0 ] && [ "$(porti)" = t ] || pica "revenire rc=$A"; ist
VECHE=$(cazuri); log "   regula veche:$VECHE"
[ "$VECHE" = " draft=- aprobat=pachet_aprobat trimis_aprobare=pachet_aprobat altul=pachet_alt_tronson,pachet_aprobat" ] || pica "regula veche: $VECHE"
log "   singura diferenta: aprobat pe tronsonul-tinta (veche: pachet_aprobat; noua: acceptat)"
log "3. reaplicare / revenire"
A=$(run $M $VM $T); [ "$A" = 0 ] && [ "$(corp)" = $V1 ] || pica "reaplicare rc=$A"
A=$(run $R $VR $TR); [ "$A" = 0 ] && [ "$(corp)" = $V0 ] || pica "revenire 2 rc=$A"; ist
[ "$(porti)" = t ] && [ "$($Q -c "SELECT count(*) FROM executie_proiecte WHERE id = 900290")" = 0 ] || pica "clona nu e la loc"
log "PROBA VERDE (corp $(corp), porti verzi, fixture anulat, istoric curat)"
