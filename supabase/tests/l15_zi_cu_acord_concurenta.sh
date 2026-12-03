#!/usr/bin/env bash
# Proba cu DOUA SESIUNI a verificarii de ZI (runda 20 a runnerului, 01.12.2026, decizia proprietarului varianta C; docs/LIVRARE_L15_V2.md §9
# „Ziua, cu acordul owner-ului”) - DOAR pe CLONA, cu o migrare L15 cu plafonul extins NEAPLICATA. Fiecare rulare e PROBA cu ROLLBACK a generatorului
# de manifest (scripts/livrare_l15_manifest.sh --compara-cu, forma livrarii, --plafon-extins --zi-cu-acord-owner) => NIMIC comis.
# NETESTAT local (serverul de cod nu are PostgreSQL): il ruleaza coordonatorul pe clona. Mecanica (H in fundal, bariera pe pg_locks, curatenie prin
# trap, codurile pastrate) e cea din supabase/tests/l15_aplicare_concurenta.sh (runda 17-18).
# Rulare (Git Bash sau WSL; parola din pgpass, niciodata pe linia de comanda), la ORICE ora (si in fereastra 16-06: optiunea e tot pasul de zi):
#   PSQL=/c/Users/Public/pgsql/bin/psql.exe bash supabase/tests/l15_zi_cu_acord_concurenta.sh --migrare supabase/migrations/<NUME>.sql \
#     --versiune <AAAALLZZHHMMSS> --sistem <SIS clona> --host <H> --port <P> --user postgres --db postgres \
#     --manifest <dosar>/<NUME>.l15.tsv --amprenta-globala <GLOBAL al clonei> --relatie <schema.tabel blocat de migrare> [--alta-relatie <schema.tabel al aplicatiei, in afara setului>]
#   Migrarea trebuie sa declare --plafon-tranzactie-ms 15000 --plafon-extins pe prima linie (ex. 20270120a_izometrie_ndt_remediere, --relatie
#   public.sud_buletin_randuri, --alta-relatie public.sud_buletine). Setul verificat de pasul de zi = LOCK TABLE din migrare + relatiile din manifest.
# SCENARII si REZULTATE ASTEPTATE (expected din cerere, L25):
#   Z0  control, fara concurenta, cu --zi-cu-acord-owner: cod 0, „[ok] IDENTIC”, NOTICE „ZI_CU_ACORD <referinta> | ora serverului in Europe/Bucharest
#       … | verificare: ok” in jurnal, FARA „PLAFON_EXTINS_FEREASTRA” si fara NOTICE „PLAFON_EXTINS” (fereastra nu se verifica).
#   Z1  H tine ACCESS SHARE pe --relatie (un cititor; 8 s) => cod 1, „ZI_SESIUNI_ACTIVE: 1 lock-uri … tinut”, proba terminata INAINTE ca H sa elibereze,
#       FARA „BUGET_LOCK” si FARA „lock la … ms” (refuzul vine inaintea lock-urilor puternice), nimic comis; H iese cu 0.
#   Z2  H tine o tranzactie de > 6 s cu ACCESS SHARE pe --alta-relatie (in AFARA setului; pragul implicit 5 s): bariera asteapta ca varsta tranzactiei
#       lui H sa treaca de 6 s, apoi proba => cod 1, „ZI_TRANZACTII_VECHI: 1 tranzactii … mai vechi de 5 s”, nimic comis. (Fara --alta-relatie, Z2 e sarit.)
#   Z3  aceeasi H ca la Z2, dar proba cu --zi-tranzactie-veche-s 30 (H e mai „tanara” decat pragul) => cod 0, IDENTIC: pragul e cel dat.
#   Z4  fara --zi-cu-acord-owner, in afara ferestrei (ora serverului; ag_fereastra_in din scripts/livrare_amprenta.sh, 16-06 de la 03.12.2026) => cod 2, „PLAFON_EXTINS_FEREASTRA”, niciun backend al probei pe tinta
#       (refuz local, nimic trimis); in fereastra Z4 e sarit (ar fi o livrare normala, nu e obiectul probei).
#   r2 (verdictul Jakarinos r1):
#   Z5  H tine o tranzactie de > 6 s care are DOAR un lock consultativ (pg_advisory_xact_lock, nicio relatie) => cod 1, „ZI_TRANZACTII_VECHI”,
#       nimic comis (exceptia cititorului de cataloage NU acopera lock-urile consultative).
#   Z6  H tine o tranzactie de > 6 s care doar CITESTE pg_locks / pg_stat_activity intr-un DO (profilul observatorului) => cod 0, IDENTIC (exceptia).
#   Z7  H creeaza (autocommit) o tabela TEMPORARA copil (INHERITS) a lui --relatie, apoi tine ACCESS SHARE DOAR pe copil (8 s) => cod 1,
#       „ZI_SESIUNI_ACTIVE: 1 lock-uri … zi_copil_conc … tinut” (descendentii intra in set), nimic comis; copilul dispare cu sesiunea lui H.
#   Dupa fiecare scenariu: migrarea tot neaplicata (istoricul fara numele ei), niciun backend al probei ramas.
# Iesire: 0 = toate OK; 1 = un scenariu a picat; 2 = argumente; 22 = alta tinta; 23 = migrarea pare aplicata.
set -euo pipefail
PSQL="${PSQL:-psql}"
export PGCLIENTENCODING=UTF8
MIG="" VERS="" SISTEM="" H="" P="" U="" D="" MAN="" AG="" REL="" ALT=""
while [ $# -gt 0 ]; do
  [ $# -ge 2 ] || { echo "optiunea $1 fara valoare" >&2; exit 2; }
  case "$1" in
    --migrare) MIG="$2" ;; --versiune) VERS="$2" ;; --sistem) SISTEM="$2" ;; --host) H="$2" ;; --port) P="$2" ;; --user) U="$2" ;; --db) D="$2" ;;
    --manifest) MAN="$2" ;; --amprenta-globala) AG="$2" ;; --relatie) REL="$2" ;; --alta-relatie) ALT="$2" ;;
    *) echo "argument necunoscut: $1" >&2; exit 2 ;;
  esac
  shift 2
done
[ -f "$MIG" ] && [[ "$VERS" =~ ^[0-9]{14}$ ]] && [[ "$SISTEM" =~ ^[0-9]+$ ]] && [ -n "$H" ] && [[ "$P" =~ ^[0-9]+$ ]] && [ -n "$U" ] && [ -n "$D" ] \
  && [ -f "$MAN" ] && [[ "$AG" =~ ^[0-9a-f]{32}$ ]] && [[ "$REL" =~ ^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$ ]] && { [ -z "$ALT" ] || [[ "$ALT" =~ ^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$ ]]; } \
  || { echo "argumente: --migrare <fisier> --versiune <14 cifre> --sistem --host --port --user --db --manifest <NUME>.l15.tsv --amprenta-globala <md5> --relatie schema.tabel [--alta-relatie schema.tabel]" >&2; exit 2; }
NUME="$(basename "$MIG" .sql)"
[ "$(basename "$MAN")" = "$NUME.l15.tsv" ] || { echo "--manifest: fisierul $NUME.l15.tsv" >&2; exit 2; }
head -n 1 "$MIG" | tr -d '\r' | grep -qF -- '--plafon-tranzactie-ms 15000 --plafon-extins' || { echo "REFUZ: migrarea nu declara plafonul extins pe prima linie (proba e pentru livrarile cu --plafon-extins)" >&2; exit 2; }
grep -qF "LOCK TABLE $REL IN" "$MIG" || { echo "REFUZ: migrarea nu are LOCK TABLE pe $REL (relatia trebuie sa fie in setul verificat)" >&2; exit 2; }
MAN="$(cd "$(dirname "$MAN")" && pwd)/$(basename "$MAN")"
cd "$(dirname "$0")/../.."
ACORD="$(date +%d.%m.%Y) proba clona (l15_zi_cu_acord_concurenta)"
CONN=(-h "$H" -p "$P" -U "$U" -d "$D")
APP=proba_zi_conc; APP_H=tine_zi_conc
PIDS=(); TINTA_OK=0
TMP="$(mktemp -d ./.l15_zi_cu_acord.XXXXXX)"
curatenie() {
  local rc=$? p
  trap - EXIT INT TERM
  for p in "${PIDS[@]+"${PIDS[@]}"}"; do kill "$p" 2>/dev/null || true; done
  if [ "$TINTA_OK" = 1 ]; then
    "$PSQL" -X -q -At "${CONN[@]}" -c "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity
        WHERE application_name IN ('$APP_H', '$APP') AND pid <> pg_backend_pid()" >/dev/null 2>&1 \
      || echo "AVERTISMENT curatenie: backend-urile $APP_H / $APP nu au putut fi inchise pe tinta - verificati pg_stat_activity" >&2
  fi
  for p in "${PIDS[@]+"${PIDS[@]}"}"; do wait "$p" 2>/dev/null || true; done
  rm -rf "$TMP"
  exit "$rc"
}
trap curatenie EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
gata_pid() { local p r=(); for p in "${PIDS[@]+"${PIDS[@]}"}"; do [ "$p" = "$1" ] || r+=("$p"); done; PIDS=("${r[@]+"${r[@]}"}"); }
q() { "$PSQL" -X -q -At -v ON_ERROR_STOP=1 "${CONN[@]}" -c "$1"; }
REAL="$(q "SELECT system_identifier FROM pg_control_system()")"
[ "$REAL" = "$SISTEM" ] || { echo "REFUZ: system_identifier al bazei ($REAL) <> --sistem ($SISTEM)" >&2; exit 22; }
TINTA_OK=1
neaplicata() { [ "$(q "SELECT NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = '$NUME' OR version = '$VERS')")" = t ]; }
neaplicata || { echo "REFUZ: $NUME pare aplicata (istoric) - proba cere migrarea NEAPLICATA" >&2; exit 23; }
[ "$(q "SELECT to_regclass('$REL') IS NOT NULL AND ('$ALT' = '' OR to_regclass('$ALT') IS NOT NULL)")" = t ] || { echo "REFUZ: --relatie / --alta-relatie inexistente pe tinta" >&2; exit 2; }
ESEC=0
verdict() { if [ "$1" = 0 ]; then echo "OK   $2"; else echo "FAIL $2"; ESEC=1; fi; }
verifica() { local et="$1"; shift; if "$@"; then verdict 0 "$et"; else verdict 1 "$et"; fi; }
# proba cu ROLLBACK (forma livrarii, plafonul extins, ziua cu acord); $1 = jurnal, restul = optiuni in plus; seteaza RC_P
proba() {
  local j="$1"; shift; RC_P=0
  PGAPPNAME="$APP" PSQL_BIN="$PSQL" bash scripts/livrare_l15_manifest.sh --migrare "$MIG" --versiune "$VERS" \
    --tinta-host "$H" --tinta-port "$P" --tinta-db "$D" --tinta-sistem "$SISTEM" --user "$U" --plafon-tranzactie-ms 15000 --plafon-extins \
    --compara-cu "$MAN" --amprenta-globala "$AG" "$@" >"$j" 2>&1 || RC_P=$?
}
curat() { neaplicata && [ "$(q "SELECT NOT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = '$APP')")" = t ]; }
# sesiunea H: $1 relatia, $2 modul SQL, $3 corpul de dupa LOCK, in fundal; bariera = lock-ul lui H acordat ($4 = modul din pg_locks)
tine() {
  printf '%s\n' "\\set ON_ERROR_STOP 1" "BEGIN;" "SET LOCAL application_name = '$APP_H';" "LOCK TABLE $1 IN $2 MODE;" "$3" "ROLLBACK;" >"$TMP/tine.sql"
  "$PSQL" -X -q -At -v ON_ERROR_STOP=1 "${CONN[@]}" -f "$TMP/tine.sql" >"$TMP/tine.log" 2>&1 &
  PID_H=$!; PIDS+=("$PID_H")
  q "DO \$b\$ DECLARE i int := 0; BEGIN
       LOOP
         PERFORM pg_stat_clear_snapshot();
         EXIT WHEN EXISTS (SELECT 1 FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE a.application_name = '$APP_H'
                             AND l.relation = '$1'::regclass AND l.mode = '$4' AND l.granted);
         PERFORM pg_sleep(0.02); i := i + 1;
         IF i > 500 THEN RAISE EXCEPTION 'bariera: lock-ul lui H pe $1 nu a aparut'; END IF;
       END LOOP; END \$b\$;" >/dev/null
}
h_activ() { [ "$(q "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = '$APP_H')")" = t ]; }
astept_h() { RC_H=0; wait "$PID_H" || RC_H=$?; gata_pid "$PID_H"; [ "$RC_H" = 0 ] || cat "$TMP/tine.log"; }
# bariera pe VARSTA tranzactiei lui H (fara sleep orb): asteapta pana xact_start < now() - $1 s (cel mult 20 s)
astept_varsta() {
  q "DO \$b\$ DECLARE i int := 0; BEGIN
       LOOP
         PERFORM pg_stat_clear_snapshot();
         EXIT WHEN EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.application_name = '$APP_H' AND a.xact_start < clock_timestamp() - make_interval(secs => $1));
         PERFORM pg_sleep(0.05); i := i + 1;
         IF i > 400 THEN RAISE EXCEPTION 'bariera: tranzactia lui H nu a ajuns la varsta de $1 s'; END IF;
       END LOOP; END \$b\$;" >/dev/null
}

# ── Z0: control, fara concurenta, ziua cu acord ──
proba "$TMP/z0.log" --zi-cu-acord-owner "$ACORD"
c_z0() { [ "$RC_P" = 0 ] && grep -q '\[ok\] IDENTIC' "$TMP/z0.log" && grep -qF "ZI_CU_ACORD $ACORD | ora serverului in Europe/Bucharest" "$TMP/z0.log" \
           && grep -q 'verificare: ok' "$TMP/z0.log" && ! grep -q 'PLAFON_EXTINS_FEREASTRA\|NOTICE:  PLAFON_EXTINS ' "$TMP/z0.log" && curat; }
verifica "Z0 control cu acord: cod $RC_P, IDENTIC, NOTICE ZI_CU_ACORD, fara fereastra; $(grep -o 'ZI_CU_ACORD.*verificare: ok[^)]*)' "$TMP/z0.log" | head -n 1 | cut -c1-220)" c_z0
[ "$ESEC" = 0 ] || { cat "$TMP/z0.log"; echo "Z0 a picat: restul scenariilor nu au referinta" >&2; exit 1; }

# ── Z1: H tine ACCESS SHARE pe relatia migrarii => ZI_SESIUNI_ACTIVE, inaintea lock-urilor puternice ──
tine "$REL" 'ACCESS SHARE' 'SELECT pg_sleep(8);' AccessShareLock
proba "$TMP/z1.log" --zi-cu-acord-owner "$ACORD"
H1=0; h_activ || H1=1
c_z1() { [ "$RC_P" = 1 ] && grep -q 'ZI_SESIUNI_ACTIVE: 1 lock-uri .*tinut' "$TMP/z1.log" && ! grep -q 'BUGET_LOCK\|: lock la [0-9]* ms' "$TMP/z1.log" && [ "$H1" = 0 ] && curat; }
verifica "Z1 cititor pe $REL: cod $RC_P, ZI_SESIUNI_ACTIVE, fara BUGET_LOCK / lock-uri puternice, H inca activ ($H1 = 0), nimic comis" c_z1
astept_h; verifica "Z1 H a iesit cu $RC_H" [ "$RC_H" = 0 ]

if [ -n "$ALT" ]; then
  # ── Z2: tranzactie straina veche (> 6 s) cu lock pe o relatie a aplicatiei din AFARA setului => ZI_TRANZACTII_VECHI ──
  tine "$ALT" 'ACCESS SHARE' 'SELECT pg_sleep(14);' AccessShareLock
  astept_varsta 6
  proba "$TMP/z2.log" --zi-cu-acord-owner "$ACORD"
  c_z2() { [ "$RC_P" = 1 ] && grep -q 'ZI_TRANZACTII_VECHI: 1 tranzactii .*mai vechi de 5 s' "$TMP/z2.log" && ! grep -q 'ZI_SESIUNI_ACTIVE\|BUGET_LOCK' "$TMP/z2.log" && curat; }
  verifica "Z2 tranzactie de > 6 s pe $ALT (afara setului): cod $RC_P, ZI_TRANZACTII_VECHI (pragul implicit 5 s), nimic comis" c_z2
  # ── Z3: aceeasi H, pragul 30 s dat explicit => trece ──
  proba "$TMP/z3.log" --zi-cu-acord-owner "$ACORD" --zi-tranzactie-veche-s 30
  c_z3() { [ "$RC_P" = 0 ] && grep -q '\[ok\] IDENTIC' "$TMP/z3.log" && grep -q 'mai veche de 30 s' "$TMP/z3.log" && curat; }
  verifica "Z3 aceeasi tranzactie, pragul 30 s: cod $RC_P, IDENTIC (pragul e cel dat)" c_z3
  astept_h; verifica "Z2/Z3 H a iesit cu $RC_H" [ "$RC_H" = 0 ]
else
  echo "SKIP Z2 / Z3 (fara --alta-relatie)"
fi

# sesiunea H cu un script liber ($1 = fisierul), in fundal, cu application_name pe TOATA sesiunea (curatenia o gaseste)
tine_script() {
  "$PSQL" -X -q -At -v ON_ERROR_STOP=1 "${CONN[@]}" -f "$1" >"$TMP/tine.log" 2>&1 &
  PID_H=$!; PIDS+=("$PID_H")
}
# ── Z5: tranzactie veche cu DOAR un lock consultativ => ZI_TRANZACTII_VECHI ──
printf '%s\n' "\\set ON_ERROR_STOP 1" "SET application_name = '$APP_H';" "BEGIN;" "SELECT pg_advisory_xact_lock(7355608020);" "SELECT pg_sleep(14);" "ROLLBACK;" >"$TMP/z5.sql"
tine_script "$TMP/z5.sql"; astept_varsta 6
proba "$TMP/z5.log" --zi-cu-acord-owner "$ACORD"
c_z5() { [ "$RC_P" = 1 ] && grep -q 'ZI_TRANZACTII_VECHI: 1 tranzactii' "$TMP/z5.log" && ! grep -q 'BUGET_LOCK' "$TMP/z5.log" && curat; }
verifica "Z5 tranzactie de > 6 s cu doar un lock consultativ: cod $RC_P, ZI_TRANZACTII_VECHI, nimic comis" c_z5
astept_h; verifica "Z5 H a iesit cu $RC_H" [ "$RC_H" = 0 ]
# ── Z6: tranzactie veche care doar citeste pg_locks / pg_stat_activity (profilul observatorului) => trece ──
printf '%s\n' "\\set ON_ERROR_STOP 1" "SET application_name = '$APP_H';" "BEGIN;" \
  "DO \$o\$ BEGIN FOR i IN 1..140 LOOP PERFORM count(*) FROM pg_catalog.pg_locks; PERFORM count(*) FROM pg_catalog.pg_stat_activity; PERFORM pg_sleep(0.1); END LOOP; END \$o\$;" \
  "ROLLBACK;" >"$TMP/z6.sql"
tine_script "$TMP/z6.sql"; astept_varsta 6
proba "$TMP/z6.log" --zi-cu-acord-owner "$ACORD"
c_z6() { [ "$RC_P" = 0 ] && grep -q '\[ok\] IDENTIC' "$TMP/z6.log" && grep -q 'verificare: ok' "$TMP/z6.log" && curat; }
verifica "Z6 tranzactie de > 6 s cu profilul observatorului (doar cataloage): cod $RC_P, IDENTIC (exceptia cititorului)" c_z6
astept_h; verifica "Z6 H a iesit cu $RC_H" [ "$RC_H" = 0 ]
# ── Z7: lock DOAR pe un copil temporar (INHERITS) al relatiei migrarii => ZI_SESIUNI_ACTIVE ──
printf '%s\n' "\\set ON_ERROR_STOP 1" "SET application_name = '$APP_H';" "CREATE TEMP TABLE zi_copil_conc () INHERITS ($REL);" "BEGIN;" \
  "LOCK TABLE pg_temp.zi_copil_conc IN ACCESS SHARE MODE;" "SELECT pg_sleep(8);" "ROLLBACK;" >"$TMP/z7.sql"
tine_script "$TMP/z7.sql"
q "DO \$b\$ DECLARE i int := 0; BEGIN
     LOOP
       PERFORM pg_stat_clear_snapshot();
       EXIT WHEN EXISTS (SELECT 1 FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid JOIN pg_class c ON c.oid = l.relation
                          WHERE a.application_name = '$APP_H' AND c.relname = 'zi_copil_conc' AND l.mode = 'AccessShareLock' AND l.granted);
       PERFORM pg_sleep(0.02); i := i + 1;
       IF i > 500 THEN RAISE EXCEPTION 'bariera: lock-ul lui H pe copil nu a aparut'; END IF;
     END LOOP; END \$b\$;" >/dev/null
proba "$TMP/z7.log" --zi-cu-acord-owner "$ACORD"
c_z7() { [ "$RC_P" = 1 ] && grep -q 'ZI_SESIUNI_ACTIVE: 1 lock-uri .*zi_copil_conc.*tinut' "$TMP/z7.log" && ! grep -q 'BUGET_LOCK' "$TMP/z7.log" && curat; }
verifica "Z7 cititor DOAR pe copilul temporar al lui $REL: cod $RC_P, ZI_SESIUNI_ACTIVE pe copil, nimic comis" c_z7
astept_h; verifica "Z7 H a iesit cu $RC_H" [ "$RC_H" = 0 ]

# ── Z4: fara acord, in afara ferestrei => refuz local 2, nimic trimis ──
ORA="$(q "SELECT to_char(now() AT TIME ZONE 'Europe/Bucharest', 'HH24:MI:SS')")"
# fereastra din biblioteca (o singura definitie, L19; de la 03.12.2026: 16:00-06:00), nu o ora scrisa aici
if bash -c '. scripts/livrare_amprenta.sh; ag_fereastra_in "$1"' _ "$ORA"; then
  echo "SKIP Z4 (ora serverului $ORA e in fereastra din scripts/livrare_amprenta.sh: fara acord livrarea ar fi cea normala)"
else
  proba "$TMP/z4.log"
  c_z4() { [ "$RC_P" = 2 ] && grep -q 'PLAFON_EXTINS_FEREASTRA' "$TMP/z4.log" && curat; }
  verifica "Z4 fara acord la $ORA: cod $RC_P, PLAFON_EXTINS_FEREASTRA (refuz local, nimic trimis)" c_z4
fi

[ "$ESEC" = 0 ] && { echo "PASS l15_zi_cu_acord_concurenta"; exit 0; }
echo "ESEC l15_zi_cu_acord_concurenta (jurnalele in $TMP, sterse la iesire)"; for f in "$TMP"/z*.log; do echo "--- $f"; tail -n 12 "$f"; done
exit 1
