#!/usr/bin/env bash
# Proba pentru 20270229f (importul avizelor de ieșire de hârtie, A155), DOAR pe clona locală (system_id verificat). Date inventate (proiect / site /
# tronsoane / depozite 9002xx, serii PRA / PRB, bucăți importate prin calea reală a registrului, fn_izo_activeaza_si_importa).
# Datele de probă trăiesc DOAR în tranzacții încheiate cu ROLLBACK (registrul e doar-adaug: nimic nu rămâne pe clonă); singurul rând comis e un
# lot gol de staging la pasul 5, șters imediat.
#   1. livrarea reală (runner, plafon extins, amprenta globală + manifestul L15; manifestul se generează aici dacă lipsește — de revizuit și versionat);
#   2. datele, într-o tranzacție cu ROLLBACK: (a) paritatea SQL / JS pe fixtura scrisă de mână; (b) lotul A pe registrul REAL (gărzi, RLS, trigger-e):
#      previzualizare, mutanți (contor, pachet), aplicare, idempotență, revenire de date; (c) lotul B la fel; porțile verzi la final;
#   3. concurență cu DOUĂ sesiuni reale: I1 (S2 ține un lock pe o mulțime / proiectul / livrarea → aplicarea refuză 55P03 imediat, nu așteaptă);
#      I2 (aplicarea ține lock-urile → o scriere S2 pe aceeași mulțime AȘTEAPTĂ, apoi continuă după ROLLBACK; fără deadlock);
#   4. revenirea codului REFUZATĂ cu un lot în staging; 5. revenire → reaplicare → revenire (L14); istoricul curățat la final.
# Utilizare: scripts/probe/proba_20270229f_avize_istorice.sh <dir_jurnal>   (din rădăcina repo-ului; clona = 127.0.0.1:5434; psql + node în PATH)
set -u
J=${1:?dir jurnal}; mkdir -p "$J"; LOG="$J/proba_20270229f.log"; : > "$LOG"
unset PGPASSWORD; export PGCLIENTENCODING=UTF8
SIST=7707778163907470425; H=127.0.0.1; P=5434
Q="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
N=20270229f_izometrie_avize_istorice
M=supabase/migrations/$N.sql; R=supabase/revenire/${N}_ROLLBACK.sql
T=supabase/migrations/$N.l15.tsv; TR=supabase/revenire/${N}_ROLLBACK.l15.tsv
VM=20270229170000; VR=20270229170001
LA=a1550000-0000-4000-8000-00000000000a; LB=a1550000-0000-4000-8000-00000000000b
log(){ echo "[$(date +%H:%M:%S)] $*" | tee -a "$LOG"; }
pica(){ log "PICAT: $*"; wait; exit 1; }
are(){ $Q -c "SELECT (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\_izo\_avize\_istorice\_%')
  + (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname IN ('izo_avize_istorice_loturi','izo_avize_istorice_contoare','izo_avize_istorice_randuri'))"; }
ist(){ $Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM', '$VR')" >>"$LOG" 2>&1; }
glob(){ bash scripts/livrare_l15_manifest.sh --migrare "$1" --versiune "$2" --tinta-host $H --tinta-port $P --tinta-db postgres --tinta-sistem $SIST \
    --user postgres --plafon-tranzactie-ms 15000 --plafon-extins --compara-cu "$3" 2>&1 | tee -a "$LOG" | grep -o "GLOBAL inainte [0-9a-f]*" | awk '{print $3}'; }
run(){ [ -n "${4:-}" ] || pica "amprenta globala goala ($1)"
  bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem $SIST \
    --tinta-host $H --tinta-port $P --user postgres --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala "$4" --diferente-globale "$3" >>"$LOG" 2>&1; }
manifest(){ [ -f "$3" ] && return 0; log "   manifestul $3 lipsește: îl generez pe clonă (de revizuit cu --detalii și de versionat)"
  bash scripts/livrare_l15_manifest.sh --migrare "$1" --versiune "$2" --tinta-host $H --tinta-port $P --tinta-db postgres --tinta-sistem $SIST \
    --user postgres --plafon-tranzactie-ms 15000 --plafon-extins --iesire "$3" --detalii "$J/$(basename "$3" .tsv).detalii.txt" >>"$LOG" 2>&1 || pica "manifest $3"; }
asteapta_lock(){ $Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = '$1' AND wait_event_type = 'Lock'"; }
in_somn(){ $Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = '$1' AND query LIKE '%pg_sleep%' AND state = 'active'"; }

[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || pica "nu e clona"
[ "$(are)" = 0 ] || pica "clona nu e curata (obiectele 20270229f exista)"
[ "$($Q -c "SELECT count(*) FROM executie_proiecte WHERE id = 900290")" = 0 ] || pica "proiectul de proba 900290 exista"
[ "$($Q -c "SELECT public.fn_izo_porti_lipsa() = '{}'::text[]")" = t ] || pica "portile Izometrie nu sunt verzi pe clona (PRE ar refuza): $($Q -c "SELECT public.fn_izo_porti_lipsa()")"

log "== 1. livrarea migrării (runner)"
manifest $M $VM $T
G=$(glob $M $VM $T); run $M $VM $T $G; rc=$?; [ $rc -eq 0 ] || pica "aplicare: cod $rc"; [ "$(are)" = 13 ] || pica "aplicare: obiecte $(are)"
log "   ok: 10 funcții + 3 tabele; porți: $($Q -c "SELECT public.fn_izo_porti_lipsa()")"

# ── fixtura: lumea sintetică + bucățile prin calea reală a registrului (în tranzacția apelantului) ──
cat > "$J/fixtura.sql" <<'SQL'
INSERT INTO sites (id, name) VALUES (900291, 'PROBA A155');
INSERT INTO executie_proiecte (id, nume, cod_intern, site_id) VALUES (900290, 'proba avize istorice', 'P-A155', 900291);
INSERT INTO executie_tronsoane (id, proiect_id, cod) VALUES (900291, 900290, 'T1'), (900292, 900290, 'T2');
INSERT INTO logistica_depozite (id, name, cod_3litere, site_id) VALUES (900291, 'Proba A155 A', 'PRA', 900291), (900292, 'Proba A155 B', 'PRB', 900291);
INSERT INTO izo_avize_serii (depozit_id, serie, ultim_nr) VALUES (900291, 'PRA', 7), (900292, 'PRB', 0);
SELECT public.fn_izo_activeaza_si_importa(900290, 'proba-a155', $j${
  "surse": [{"fisier": "proba_a155.xlsx", "sha256": "1111111111111111111111111111111111111111111111111111111111111111"}],
  "bucati": [
    {"tip": "teava", "sursa": {"fisier": "proba_a155.xlsx", "foaie": "S", "rand": "1"}, "serie": "PRA155X1", "sarja": "S1", "perete_mm": 7.1, "diametru_mm": 711, "lungime_mm": 12000, "greutate_kg": 1500, "stare": "receptionat", "depozit_id": 900291},
    {"tip": "teava", "sursa": {"fisier": "proba_a155.xlsx", "foaie": "S", "rand": "2"}, "serie": "PRA155X2", "sarja": "S1", "perete_mm": 7.1, "diametru_mm": 711, "lungime_mm": 12010, "greutate_kg": 1500, "stare": "sosit", "depozit_id": 900291},
    {"tip": "curba", "sursa": {"fisier": "proba_a155.xlsx", "foaie": "S", "rand": "3"}, "serie": "PRA155C1", "sarja": "S2", "perete_mm": 7.1, "diametru_mm": 711, "unghi_curba": 45, "greutate_kg": 80, "stare": "receptionat", "depozit_id": 900292},
    {"tip": "teava", "sursa": {"fisier": "proba_a155.xlsx", "foaie": "S", "rand": "4"}, "serie": "PRA155Y1", "sarja": "S3", "perete_mm": 7.1, "diametru_mm": 711, "lungime_mm": 12000, "greutate_kg": 1500, "stare": "pe_tronson", "tronson_id": 900292, "depozit_origine_id": 900291, "aviz_iesire": {"nr": "PRA 0003", "data": "2026-01-02"}},
    {"tip": "teava", "sursa": {"fisier": "proba_a155.xlsx", "foaie": "S", "rand": "5"}, "serie": "PRA155Y2", "sarja": "S3", "perete_mm": 7.1, "diametru_mm": 711, "lungime_mm": 12000, "greutate_kg": 1500, "stare": "pe_tronson", "tronson_id": 900292, "depozit_origine_id": 900291, "aviz_iesire": {"nr": "PRA 0002", "data": null}},
    {"tip": "teava", "sursa": {"fisier": "proba_a155.xlsx", "foaie": "S", "rand": "6"}, "serie": "PRA155Y3", "sarja": "S3", "perete_mm": 7.1, "diametru_mm": 711, "lungime_mm": 12000, "greutate_kg": 1500, "stare": "pe_tronson", "tronson_id": 900291, "depozit_origine_id": 900291, "aviz_iesire": {"nr": "PRA 0006", "data": "2026-01-04"}}
  ]}$j$::jsonb, 'proba A155 pe clona');
-- importul lasă marcajul scriitorului în tranzacție; aplicarea refuză un context ocupat
SELECT set_config('izo.registru_tx', '', true);
-- pachetul ia advisory-ul proiectului: se creeaza DUPA import (fn_izo_activeaza_si_importa cere o tranzactie fara lock pe proiect)
INSERT INTO executie_pachete_lansare (id, proiect_id, tronson_id, status) VALUES (900291, 900290, 900291, 'draft');
INSERT INTO executie_tevi (id, pachet_id, poz_in_pachet, tip_rand, serie_unica) VALUES (900291, 900291, 1, 'teava', 'PRA-155-X2'), (900292, 900291, 2, 'teava', 'PRA155Y1');
-- lotul A (3 bucăți din depozit) și lotul B (3 bucăți pe tronson), construite din id-urile reale; sha256 = cel calculat de bază
INSERT INTO izo_avize_istorice_loturi (id, tip, proiect_id, sha256, motiv) VALUES ('a1550000-0000-4000-8000-00000000000a', 'A', 900290, repeat('0', 64), 'proba A pe clona'),
  ('a1550000-0000-4000-8000-00000000000b', 'B', 900290, repeat('0', 64), 'proba B pe clona');
INSERT INTO izo_avize_istorice_contoare VALUES ('a1550000-0000-4000-8000-00000000000a', 'PRA', 900291, 7), ('a1550000-0000-4000-8000-00000000000a', 'PRB', 900292, 0);
INSERT INTO izo_avize_istorice_randuri (lot_id, ordine, bucata_id, tip_cod, serie, stare_asteptata, depozit_asteptat, tronson_asteptat, aviz_asteptat, pachete_asteptate,
  tronson_nou, aviz_serie, aviz_numar, aviz_data, schimba, motiv)
SELECT 'a1550000-0000-4000-8000-00000000000a'::uuid, x.o, b.id, b.tip_cod, b.serie, b.stare, b.depozit_id, NULL, NULL, x.p, x.tr, x.s, x.n, DATE '2026-01-05', 'iesire', 'proba A rand ' || x.o
  FROM (VALUES (1, 'PRA155X1', '-', 900291, 'PRA', 8), (2, 'PRA155X2', '900291:900291:draft', 900291, 'PRA', 8), (3, 'PRA155C1', '-', 900292, 'PRB', 1)) x(o, serie, p, tr, s, n)
  JOIN magazie_bucati b ON b.proiect_id = 900290 AND b.serie = x.serie
UNION ALL
SELECT 'a1550000-0000-4000-8000-00000000000b', x.o, b.id, b.tip_cod, b.serie, 'pe_tronson', NULL, b.tronson_id, b.atribute -> 'aviz_iesire' ->> 'nr', x.p, x.tr, 'PRA', x.n, DATE '2026-01-03', x.sch, 'proba B rand ' || x.o
  FROM (VALUES (1, 'PRA155Y1', '900291:900291:draft', 900291, 3, 'tronson'), (2, 'PRA155Y2', '-', 900291, 4, 'tronson_aviz'), (3, 'PRA155Y3', '-', 900291, 5, 'aviz')) x(o, serie, p, tr, n, sch)
  JOIN magazie_bucati b ON b.proiect_id = 900290 AND b.serie = x.serie;
UPDATE izo_avize_istorice_loturi l SET sha256 = encode(sha256(convert_to(public.fn_izo_avize_istorice_canonic(l.id), 'UTF8')), 'hex') WHERE l.proiect_id = 900290;
DO $f$ BEGIN
  IF (SELECT count(*) FROM izo_avize_istorice_randuri WHERE lot_id IN ('a1550000-0000-4000-8000-00000000000a', 'a1550000-0000-4000-8000-00000000000b')) <> 6 THEN RAISE EXCEPTION 'FIXTURA: randuri'; END IF;
END $f$;
SQL
sha_lot(){ echo "(SELECT sha256 FROM izo_avize_istorice_loturi WHERE id = '$1')"; }

log "== 2. datele, într-o tranzacție cu ROLLBACK"
node scripts/probe/proba_20270229f_paritate.mjs > "$J/paritate.sql" || pica "paritate: generarea"
cat > "$J/date.sql" <<SQL
SET application_name = 'proba_a155_date';
BEGIN;
\i $J/paritate.sql
\i $J/fixtura.sql
-- previzualizarea: 0 abateri pe ambele loturi
DO \$t\$ BEGIN
  IF jsonb_array_length(public.fn_izo_avize_istorice_previzualizare('$LA') -> 'abateri') <> 0 OR jsonb_array_length(public.fn_izo_avize_istorice_previzualizare('$LB') -> 'abateri') <> 0 THEN
    RAISE EXCEPTION 'PREVIZ: abateri %', public.fn_izo_avize_istorice_previzualizare('$LA') -> 'abateri';
  END IF;
END \$t\$;
-- mutanți pe registrul real (subtranzacție anulată): contorul consumat de altcineva, pachetul aprobat (B)
DO \$t\$ BEGIN
  BEGIN UPDATE izo_avize_serii SET ultim_nr = 8 WHERE depozit_id = 900291; PERFORM public.fn_izo_avize_istorice_aplica('$LA', $(sha_lot $LA)); RAISE EXCEPTION 'MUTANT_NEPRINS';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%contor_schimbat:PRA%' THEN RAISE EXCEPTION 'MUTANT contor: %', SQLERRM; END IF; END;
  BEGIN UPDATE executie_pachete_lansare SET status = 'aprobat' WHERE id = 900291; PERFORM public.fn_izo_avize_istorice_aplica('$LB', $(sha_lot $LB)); RAISE EXCEPTION 'MUTANT_NEPRINS';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%pachet_aprobat%' THEN RAISE EXCEPTION 'MUTANT pachet: %', SQLERRM; END IF; END;
  -- garda registrului reală: o scriere directă pe bucată e refuzată
  BEGIN UPDATE magazie_bucati SET stare = 'sosit' WHERE proiect_id = 900290 AND serie = 'PRA155X1'; RAISE EXCEPTION 'GARDA_OCOLITA';
  EXCEPTION WHEN OTHERS THEN IF SQLSTATE <> '42501' THEN RAISE EXCEPTION 'GARDA: % %', SQLSTATE, SQLERRM; END IF; END;
END \$t\$;
-- lotul A: aplicare, idempotență, revenire
DO \$t\$ DECLARE r jsonb; BEGIN
  r := public.fn_izo_avize_istorice_aplica('$LA', $(sha_lot $LA));
  IF (r ->> 'bucati')::int <> 3 OR (r ->> 'duplicat')::boolean THEN RAISE EXCEPTION 'A: %', r; END IF;
  IF EXISTS (SELECT 1 FROM magazie_bucati WHERE proiect_id = 900290 AND serie IN ('PRA155X1','PRA155X2','PRA155C1') AND (stare <> 'pe_tronson' OR depozit_id IS NOT NULL))
     OR (SELECT string_agg(atribute -> 'aviz_iesire' ->> 'nr', ',' ORDER BY serie) FROM magazie_bucati WHERE proiect_id = 900290 AND serie IN ('PRA155X1','PRA155X2','PRA155C1')) <> 'PRB 0001,PRA 0008,PRA 0008'
     OR (SELECT string_agg(serie || '=' || ultim_nr, ',' ORDER BY serie) FROM izo_avize_serii WHERE depozit_id IN (900291, 900292)) <> 'PRA=8,PRB=1'
     OR (SELECT count(*) FROM magazie_bucati_evenimente WHERE document_tip = 'izo_aviz_istoric' AND document_id = '$LA' AND tip = 'livrare') <> 3 THEN
    RAISE EXCEPTION 'A: starea dupa aplicare';
  END IF;
  IF NOT (public.fn_izo_avize_istorice_aplica('$LA', $(sha_lot $LA)) ->> 'duplicat')::boolean THEN RAISE EXCEPTION 'A: a doua aplicare nu e duplicat'; END IF;
  r := public.fn_izo_avize_istorice_revino('$LA', $(sha_lot $LA), 'proba revenire pe clona');
  IF EXISTS (SELECT 1 FROM magazie_bucati WHERE proiect_id = 900290 AND serie IN ('PRA155X1','PRA155X2','PRA155C1') AND (stare = 'pe_tronson' OR tronson_id IS NOT NULL OR atribute ? 'aviz_iesire'))
     OR (SELECT count(*) FROM magazie_bucati_evenimente WHERE document_id = '$LA' AND tip = 'storno') <> 3 THEN RAISE EXCEPTION 'A: revenirea'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION 'A: porti dupa: %', public.fn_izo_porti_lipsa(); END IF;
END \$t\$;
-- lotul B: aplicare, revenire
DO \$t\$ DECLARE r jsonb; BEGIN
  r := public.fn_izo_avize_istorice_aplica('$LB', $(sha_lot $LB));
  IF (SELECT string_agg(tronson_id || ':' || (atribute -> 'aviz_iesire' ->> 'nr'), ',' ORDER BY serie) FROM magazie_bucati WHERE proiect_id = 900290 AND serie LIKE 'PRA155Y%')
     <> '900291:PRA 0003,900291:PRA 0004,900291:PRA 0005' THEN RAISE EXCEPTION 'B: starea dupa aplicare'; END IF;
  r := public.fn_izo_avize_istorice_revino('$LB', $(sha_lot $LB), 'proba revenire B pe clona');
  IF (SELECT string_agg(tronson_id || ':' || (atribute -> 'aviz_iesire' ->> 'nr'), ',' ORDER BY serie) FROM magazie_bucati WHERE proiect_id = 900290 AND serie LIKE 'PRA155Y%')
     <> '900292:PRA 0003,900292:PRA 0002,900291:PRA 0006' THEN RAISE EXCEPTION 'B: starea dupa revenire'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION 'B: porti dupa: %', public.fn_izo_porti_lipsa(); END IF;
END \$t\$;
SELECT 'PROBA_DATE_OK';
ROLLBACK;
SQL
$Q -f "$J/date.sql" > "$J/date.out" 2>&1; rc=$?
[ $rc -eq 0 ] && grep -q PARITATE_OK "$J/date.out" && grep -q PROBA_DATE_OK "$J/date.out" || pica "datele: $(tail -5 "$J/date.out")"
[ "$($Q -c "SELECT count(*) FROM executie_proiecte WHERE id = 900290")" = 0 ] || pica "datele au rămas comise"
log "   ok: paritatea SQL / JS, A și B aplicate + revenite pe registrul real, mutanții prinși, garda reală, porțile verzi; ROLLBACK"

log "== 3. concurență (două sesiuni)"
# I1 (Jakarinos r1 P2-6): S1 pregătește un lot GOL pe un proiect separat (900299, fără fixtură: pregătirea nu ține niciun lock pe registru),
# se oprește la o barieră; S2 ia lock-ul și îl ține; S1 vede lock-ul lui S2 (pg_locks), apoi cheamă aplicarea: refuzul 55P03 trebuie să vină
# IMEDIAT, la pasul lui (înaintea oricărei verificări de date). S2 trebuie să se termine curat (rc=0).
LG=a1550000-0000-4000-8000-0000000000ee
i1(){ # $1 eticheta, $2 SQL-ul S2 (ținut până la 15 s), $3 predicatul pe pg_locks (alias l) care arată lock-ul S2, $4 textul erorii așteptate
  cat > "$J/i1_$1.sql" <<SQL
SET application_name = 'proba_a155_s1';
BEGIN;
INSERT INTO izo_avize_istorice_loturi (id, tip, proiect_id, sha256, motiv) VALUES ('$LG', 'A', 900299, repeat('0', 64), 'lot gol de proba');
UPDATE izo_avize_istorice_loturi l SET sha256 = encode(sha256(convert_to(public.fn_izo_avize_istorice_canonic(l.id), 'UTF8')), 'hex') WHERE l.id = '$LG';
DO \$bariera_s1\$ DECLARE t0 timestamptz := clock_timestamp(); BEGIN
  -- Jakarinos r2 P2: pg_stat_activity e o imagine ținută pe toată tranzacția → se invalidează la fiecare citire (pg_locks se citește mereu din nou)
  LOOP
    PERFORM pg_stat_clear_snapshot();
    EXIT WHEN EXISTS (SELECT 1 FROM pg_stat_activity a JOIN pg_locks l ON l.pid = a.pid WHERE a.application_name = 'proba_a155_s2' AND l.granted AND ($3));
    IF clock_timestamp() - t0 > interval '20 seconds' THEN RAISE EXCEPTION 'BARIERA: S2 nu a luat lock-ul'; END IF;
    PERFORM pg_sleep(0.1);
  END LOOP;
END \$bariera_s1\$;
DO \$t\$ DECLARE t0 timestamptz := clock_timestamp(); BEGIN
  BEGIN PERFORM public.fn_izo_avize_istorice_aplica('$LG', $(sha_lot $LG)); RAISE EXCEPTION 'NEREFUZAT';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> '55P03' OR SQLERRM NOT LIKE '%$4%' THEN RAISE EXCEPTION 'I1: % %', SQLSTATE, SQLERRM; END IF;
    IF clock_timestamp() - t0 > interval '2 seconds' THEN RAISE EXCEPTION 'I1: refuzul a asteptat %', clock_timestamp() - t0; END IF;
  END;
END \$t\$;
SELECT 'I1_OK';
ROLLBACK;
SQL
  ( $Q -f "$J/i1_$1.sql" > "$J/i1_$1.out" 2>&1; echo "rc=$?" >> "$J/i1_$1.out" ) & PS1=$!
  for _ in $(seq 1 60); do [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = 'proba_a155_s1' AND query LIKE '%bariera_s1%'")" = 1 ] && break; sleep 0.25; done
  ( $Q -c "SET application_name = 'proba_a155_s2'; BEGIN; $2; SELECT pg_sleep(15); ROLLBACK;" > "$J/i1_$1_s2.out" 2>&1; echo "rc=$?" >> "$J/i1_$1_s2.out" ) & PS2=$!
  wait $PS1; grep -q "rc=0" "$J/i1_$1.out" && grep -q I1_OK "$J/i1_$1.out" || pica "I1 $1: $(tail -3 "$J/i1_$1.out")"
  wait $PS2; grep -q "rc=0" "$J/i1_$1_s2.out" || pica "I1 $1: S2 a picat: $(cat "$J/i1_$1_s2.out")"
  log "   I1 $1: S2 a ținut lock-ul, aplicarea a refuzat 55P03 imediat"
}
i1 rezervari "LOCK TABLE public.izo_rezervari IN ROW EXCLUSIVE MODE" "l.locktype = 'relation' AND l.relation = 'public.izo_rezervari'::regclass AND l.mode = 'RowExclusiveLock'" "could not obtain lock"
i1 bucati_share "LOCK TABLE public.magazie_bucati IN SHARE MODE" "l.locktype = 'relation' AND l.relation = 'public.magazie_bucati'::regclass AND l.mode = 'ShareLock'" "could not obtain lock"
i1 evenimente_share "LOCK TABLE public.magazie_bucati_evenimente IN SHARE MODE" "l.locktype = 'relation' AND l.relation = 'public.magazie_bucati_evenimente'::regclass AND l.mode = 'ShareLock'" "could not obtain lock"
i1 serii_share "LOCK TABLE public.izo_avize_serii IN SHARE MODE" "l.locktype = 'relation' AND l.relation = 'public.izo_avize_serii'::regclass AND l.mode = 'ShareLock'" "could not obtain lock"
i1 proiect "SELECT pg_advisory_xact_lock_shared(73010, 900299)" "l.locktype = 'advisory' AND l.classid = 73010 AND l.objid = 900299 AND l.objsubid = 2" "proiect_ocupat"
i1 livrare "SELECT pg_advisory_xact_lock(hashtext('gazpet.livrare_migrare'))" "l.locktype = 'advisory' AND l.objsubid = 1 AND l.mode = 'ExclusiveLock'" "livrare_in_curs"
# I2: S1 aplică și ține tranzacția (lock-urile) → S2 (o scriere pe rezervări, o scriere pe pachete) AȘTEAPTĂ; după ROLLBACK-ul lui S1 continuă; fără deadlock
cat > "$J/i2_s1.sql" <<SQL
SET application_name = 'proba_a155_s1';
BEGIN;
\i $J/fixtura.sql
SELECT public.fn_izo_avize_istorice_aplica('$LA', $(sha_lot $LA)) ->> 'bucati';
SELECT pg_sleep(6);
ROLLBACK;
SQL
( $Q -f "$J/i2_s1.sql" > "$J/i2_s1.out" 2>&1; echo "rc=$?" >> "$J/i2_s1.out" ) & PS1=$!
for _ in $(seq 1 60); do [ "$(in_somn proba_a155_s1)" = 1 ] && break; sleep 0.5; done
[ "$(in_somn proba_a155_s1)" = 1 ] || pica "I2: S1 nu a ajuns la bariera: $(cat "$J/i2_s1.out")"
( $Q -c "SET application_name = 'proba_a155_s2'; BEGIN; LOCK TABLE public.izo_rezervari IN ROW EXCLUSIVE MODE; UPDATE public.executie_pachete_lansare SET observatii = observatii WHERE id = -1; COMMIT;" > "$J/i2_s2.out" 2>&1; echo "rc=$?" >> "$J/i2_s2.out" ) & PS2=$!
sleep 1.5; [ "$(asteapta_lock proba_a155_s2)" = 1 ] || pica "I2: S2 nu așteaptă lock-ul aplicării"
wait $PS1 $PS2
grep -q "rc=0" "$J/i2_s1.out" && grep -qx 3 "$J/i2_s1.out" || pica "I2: S1 a picat: $(cat "$J/i2_s1.out")"
grep -q "rc=0" "$J/i2_s2.out" || pica "I2: S2 a picat: $(cat "$J/i2_s2.out")"
grep -qi deadlock "$J"/i*_*.out && pica "I2: deadlock"
log "   I2: S2 a așteptat aplicarea și a continuat după ROLLBACK, fără deadlock"

log "== 4. revenirea codului refuzată cu un lot în staging"
manifest $R $VR $TR
# amprenta globala se ia INAINTE de lotul din staging (lotul nu schimba catalogul; cu el in staging comparatia nu se poate calcula, revenirea refuza)
G=$(glob $R $VR $TR)
$Q -c "INSERT INTO izo_avize_istorice_loturi (id, tip, proiect_id, sha256, motiv) VALUES ('a1550000-0000-4000-8000-0000000000ff', 'A', 1, repeat('0', 64), 'lot de proba')" >>"$LOG" 2>&1
run $R $VR $TR $G; rc=$?; [ $rc -ne 0 ] || pica "revenirea a trecut cu un lot în staging"
grep -q "revenire refuzata: 1 loturi" "$LOG" || pica "revenirea: mesajul refuzului lipsește"; [ "$(are)" = 13 ] || pica "revenirea refuzată a schimbat ceva"
$Q -c "DELETE FROM izo_avize_istorice_loturi WHERE id = 'a1550000-0000-4000-8000-0000000000ff'" >>"$LOG" 2>&1
log "   ok: refuz, obiectele neatinse"

log "== 5. revenire → reaplicare → revenire"
G=$(glob $R $VR $TR); run $R $VR $TR $G; rc=$?; [ $rc -eq 0 ] && [ "$(are)" = 0 ] || pica "revenire: cod $rc, obiecte $(are)"
ist
G=$(glob $M $VM $T); run $M $VM $T $G; rc=$?; [ $rc -eq 0 ] && [ "$(are)" = 13 ] || pica "reaplicare: cod $rc, obiecte $(are)"
G=$(glob $R $VR $TR); run $R $VR $TR $G; rc=$?; [ $rc -eq 0 ] && [ "$(are)" = 0 ] || pica "revenirea finală: cod $rc, obiecte $(are)"
ist
[ "$($Q -c "SELECT public.fn_izo_porti_lipsa() = '{}'::text[]")" = t ] || pica "porțile la final"
log "TOATE VERIFICARILE TRECUTE (clona ca la început: obiectele scoase, istoricul curățat, porțile verzi)"
