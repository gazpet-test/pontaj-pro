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
# istoricul: ștergerea + dovada (0 rânduri rămase pe cele două versiuni); orice eroare / rest = cod nenul
nist(){ $Q -c "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')"; }
ist(){ $Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')" >/dev/null && [ "$(nist)" = 0 ]; }
glob(){ bash scripts/livrare_l15_manifest.sh --migrare "$1" --versiune "$2" --tinta-host $H --tinta-port $P --tinta-db postgres --tinta-sistem $SIST \
    --user postgres --plafon-tranzactie-ms 15000 --plafon-extins --compara-cu "$3" 2>&1 | tee -a "$LOG" | grep -o "GLOBAL inainte [0-9a-f]*" | awk '{print $3}'; }
run(){ local g; g=$(glob "$1" "$2" "$3"); [ -n "$g" ] || { echo 98; return; }
  bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem $SIST \
    --tinta-host $H --tinta-port $P --user postgres --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala "$g" --diferente-globale "$3" >>"$LOG" 2>&1; echo $?; }
manifest(){ [ -f "$3" ] && return 0; log "   manifestul $3 lipseste: il generez pe clona (de revizuit cu --detalii si de versionat)"
  bash scripts/livrare_l15_manifest.sh --migrare "$1" --versiune "$2" --tinta-host $H --tinta-port $P --tinta-db postgres --tinta-sistem $SIST \
    --user postgres --plafon-tranzactie-ms 15000 --plafon-extins --iesire "$3" --detalii "$J/$(basename "$3" .tsv).detalii.txt" >>"$LOG" 2>&1; }
# manifest() întoarce doar codul (nu cheamă pica): apelanții decid; pica nu se poate reapela pe sine
# la eșec: revenire; istoricul se șterge doar cu toate dovezile (vezi mai jos), altfel rămâne și se raportează starea
pica(){ log "PICAT: $*"; local rr=-
  if [ "$(corp)" = $V1 ]; then if [ -f "$TR" ] || manifest $R $VR $TR; then rr=$(run $R $VR $TR); else rr=manifest_revenire_esuat; fi; fi
  # ștergerea istoricului DOAR cu toate dovezile: nicio revenire eșuată (a probei: REV_RC, a lui pica: rr), corp vechi, porți verzi, fixture absent
  if [ "${REV_RC:-0}" = 0 ] && { [ "$rr" = - ] || [ "$rr" = 0 ]; } && [ "$(corp)" = $V0 ] && [ "$(porti)" = t ]      && [ "$($Q -c "SELECT count(*) FROM executie_proiecte WHERE id = 900290")" = 0 ]; then if ist; then log "   clona readusa (revenire rc=$rr, corp vechi, porti verzi, istoric curatat)"; else log "   ATENTIE: clona readusa (corp vechi, porti verzi), dar istoricul NU s-a curatat: $(nist) randuri pe $VM/$VR"; fi
  else log "   ATENTIE: clona NU e la loc sau revenirea nu e dovedita (revenire proba rc=${REV_RC:-0}, pica rc=$rr, corp $(corp), porti $(porti)); istoricul pastrat: $($Q -c "SELECT string_agg(version, ',') FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')")"; fi
  exit 1; }
[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || { log "PICAT: nu e clona"; exit 1; }
[ "$(corp)" = $V0 ] && [ "$(porti)" = t ] || { log "PICAT: starea de pornire (corp $(corp))"; exit 1; }
awk '/^cat > "\$J\/fixtura.sql" <<.SQL.$/{f=1;next} f&&/^SQL$/{exit} f' scripts/probe/proba_20270229f_avize_istorice.sh > "$J/fixtura.sql"
[ -s "$J/fixtura.sql" ] || pica "fixture-ul nu s-a extras"
# cazurile pe rândul B 1 (bucata PRA155Y1, pachetul 900291 de pe tronsonul-țintă 900291): status draft / aprobat / trimis_aprobare pe țintă;
# „altul” = 900291 rămâne draft + un pachet NOU 900293, APROBAT, pe tronsonul 900292 (pachetul nu se mută de pe tronson: garda registrului)
cazuri(){ local out=''
  for c in draft aprobat trimis_aprobare altul ambele; do
    local sql r
    if [ "$c" = ambele ]; then
      sql="INSERT INTO executie_pachete_lansare (id, proiect_id, tronson_id, status) VALUES (900294, 900290, 900291, 'aprobat');
INSERT INTO executie_tevi (id, pachet_id, poz_in_pachet, tip_rand, serie_unica) VALUES (900294, 900294, 1, 'teava', 'PRA155Y1');
UPDATE izo_avize_istorice_randuri SET pachete_asteptate = '900291:900291:draft;900294:900291:aprobat' WHERE lot_id = 'a1550000-0000-4000-8000-00000000000b' AND ordine = 1;"
    elif [ "$c" = altul ]; then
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
# aplicarea REALĂ a lotului B (previzualizare, aplica, poziția pieselor, revenire de date), cu pachetul 900291 în statusul $1, într-o tranzacție ANULATĂ.
# Ieșire: OK:<tronson:aviz pe Y1..Y3 după aplicare>  sau  REFUZ:<abaterile din mesaj>
aplicare(){ $Q 2>&1 <<SQL
BEGIN;
SET LOCAL search_path = public, pg_temp;
\i $J/fixtura.sql
UPDATE executie_pachete_lansare SET status = '$1' WHERE id = 900291;
UPDATE izo_avize_istorice_randuri SET pachete_asteptate = '900291:900291:$1' WHERE lot_id = 'a1550000-0000-4000-8000-00000000000b' AND ordine = 1;
-- lotul se resigilează ca la generator: sha256 al formei canonice (pachetele așteptate fac parte din ea)
UPDATE izo_avize_istorice_loturi SET sha256 = encode(sha256(convert_to(public.fn_izo_avize_istorice_canonic(id), 'UTF8')), 'hex') WHERE id = 'a1550000-0000-4000-8000-00000000000b';
DO \$t\$ DECLARE r jsonb; v text; n int; LB uuid := 'a1550000-0000-4000-8000-00000000000b'; BEGIN
  n := jsonb_array_length(public.fn_izo_avize_istorice_previzualizare(LB) -> 'abateri');
  BEGIN
    r := public.fn_izo_avize_istorice_aplica(LB, (SELECT sha256 FROM izo_avize_istorice_loturi WHERE id = LB));
  EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'REZ REFUZ:%', coalesce((SELECT string_agg(DISTINCT m[1], ',' ORDER BY m[1]) FROM regexp_matches(SQLERRM, '(?:^|[ :])([a-z]+_[a-z_]+|pachete)', 'g') m), 'sqlstate_' || SQLSTATE); END;
  -- aplicarea a trecut: previzualizarea trebuia să fi arătat 0 abateri (aceeași definiție), iar lotul e aplicat o dată, nu duplicat
  IF n IS DISTINCT FROM 0 OR coalesce((r ->> 'duplicat')::boolean, true) THEN RAISE EXCEPTION 'REZ PREVIZ:%/%', n, r ->> 'duplicat'; END IF;
  SELECT string_agg(tronson_id || ':' || (atribute -> 'aviz_iesire' ->> 'nr'), ',' ORDER BY serie) INTO v FROM magazie_bucati WHERE proiect_id = 900290 AND serie LIKE 'PRA155Y%';
  IF v IS DISTINCT FROM '900291:PRA 0003,900291:PRA 0004,900291:PRA 0005' THEN RAISE EXCEPTION 'REZ STARE:%', v; END IF;
  r := public.fn_izo_avize_istorice_revino(LB, (SELECT sha256 FROM izo_avize_istorice_loturi WHERE id = LB), 'proba 20270303a');
  SELECT string_agg(tronson_id || ':' || (atribute -> 'aviz_iesire' ->> 'nr'), ',' ORDER BY serie) INTO v FROM magazie_bucati WHERE proiect_id = 900290 AND serie LIKE 'PRA155Y%';
  IF v IS DISTINCT FROM '900292:PRA 0003,900292:PRA 0002,900291:PRA 0006' THEN RAISE EXCEPTION 'REZ REVENIRE:%', v; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION 'REZ PORTI:%', public.fn_izo_porti_lipsa(); END IF;
  RAISE EXCEPTION 'REZ OK';
END \$t\$;
SQL
}
rez(){ sed -n 's/.*ERROR: *REZ \([A-Z]*\(:[^ ]*\)\?\).*/\1/p' | tail -1; }
# 55P03 (lock NOWAIT ocupat, de ex. autovacuum imediat după livrare) = reîncercare, de cel mult 5 ori; orice alt rezultat e final
aplica1(){ local r i; for i in 1 2 3 4 5; do r=$(aplicare "$1" | rez); [ "$r" = REFUZ:sqlstate_55P03 ] || break; echo "[$(date +%H:%M:%S)]    ($1: lock ocupat, reincerc $i)" | tee -a "$LOG" >&2; sleep 2; done; echo "$r"; }
aplicari(){ echo "aprobat=$(aplica1 aprobat) trimis_aprobare=$(aplica1 trimis_aprobare)"; }
log "0a. paritatea JS / Python pe cazurile comune (GEN_AVIZE = generatorul din paw-data)"
GEN_AVIZE=${GEN_AVIZE:-C:/Users/Public/paw-data/lot2/avize_1812/cod/gen_avize_istorice.py}
[ -f "$GEN_AVIZE" ] || pica "generatorul Python lipseste: $GEN_AVIZE"
PY=$(python3 -X utf8 -I "$GEN_AVIZE" test supabase/tests/20270229f_izometrie_avize_istorice.cazuri.json 2>&1 | tail -1); log "   python: $PY (sha256 generator $(sha256sum "$GEN_AVIZE" | cut -c1-16))"
case "$PY" in GENERATOR_PARITATE_OK*) ;; *) pica "paritate Python: $PY";; esac
npx vitest run src/lib/izoAvizeIstorice.test.js >>"$LOG" 2>&1 || pica "paritate JS (vitest)"; log "   js: vitest verde"
log "0. manifestul migrarii"; manifest $M $VM $T || pica "manifest $T"
log "1. aplicare"
A=$(run $M $VM $T); [ "$A" = 0 ] && [ "$(corp)" = $V1 ] && [ "$(porti)" = t ] || pica "aplicare rc=$A (corp $(corp))"
NOU=$(cazuri); log "   regula noua:$NOU"
[ "$NOU" = " draft=- aprobat=- trimis_aprobare=pachet_aprobat altul=pachet_alt_tronson,pachet_aprobat ambele=-" ] || pica "regula noua: $NOU"
AP=$(aplicari); log "   aplicare reala, regula noua: $AP"
[ "$AP" = "aprobat=OK trimis_aprobare=REFUZ:pachet_aprobat" ] || pica "aplicare regula noua: $AP"
A2=$(run $M $VM $T); [ "$A2" = 11 ] || [ "$A2" = 98 ] || pica "a doua aplicare: $A2"; log "   a doua aplicare refuzata ($A2)"
log "2. revenire + aceleasi cazuri cu regula veche"; manifest $R $VR $TR || pica "manifest $TR"
A=$(run $R $VR $TR); REV_RC=$A; [ "$A" = 0 ] && [ "$(corp)" = $V0 ] && [ "$(porti)" = t ] || pica "revenire rc=$A"; ist || pica "istoricul dupa revenire: $(nist) randuri"
VECHE=$(cazuri); log "   regula veche:$VECHE"
[ "$VECHE" = " draft=- aprobat=pachet_aprobat trimis_aprobare=pachet_aprobat altul=pachet_alt_tronson,pachet_aprobat ambele=pachet_aprobat" ] || pica "regula veche: $VECHE"
AP=$(aplicari); log "   aplicare reala, regula veche: $AP"
[ "$AP" = "aprobat=REFUZ:pachet_aprobat trimis_aprobare=REFUZ:pachet_aprobat" ] || pica "aplicare regula veche: $AP"
log "   singura diferenta: aprobat pe tronsonul-tinta (veche: pachet_aprobat; noua: acceptat)"
log "3. reaplicare / revenire"
A=$(run $M $VM $T); [ "$A" = 0 ] && [ "$(corp)" = $V1 ] || pica "reaplicare rc=$A"
A=$(run $R $VR $TR); REV_RC=$A; [ "$A" = 0 ] && [ "$(corp)" = $V0 ] && [ "$(porti)" = t ] || pica "revenire 2 rc=$A"
[ "$($Q -c "SELECT count(*) FROM executie_proiecte WHERE id = 900290")" = 0 ] || pica "clona nu e la loc (fixture ramas)"
ist || pica "istoricul dupa revenirea 2: $(nist) randuri"
[ "$(nist)" = 0 ] || pica "istoric ramas: $(nist)"
log "PROBA VERDE (corp $(corp), porti verzi, fixture anulat, istoric curat)"
