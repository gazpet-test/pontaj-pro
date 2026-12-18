#!/usr/bin/env bash
# Proba pentru 20270229e (numărul de container în forma canonică; unicitatea pe indexul existent ux_logistica_active_cod_intern),
# DOAR pe clona locală (system_id verificat). Date inventate (id 9009xx).
# 1. preflight: container cu număr invalid → livrarea refuză (10), nimic schimbat; 2. container necanonic („c 4”) → refuz (10);
# 3. aplicarea reală prin runner (0); 4. cazuri: normalizare, dubluri canonice refuzate (inclusiv față de un container vândut și față de
#    alt activ cu același cod), forme invalide, non-container neatins, schimbarea categoriei în Container verificată;
# 5. concurență: două salvări „c7” / „C 7” — a doua AȘTEAPTĂ (pg_stat_activity) și e refuzată 23505 după COMMIT-ul primei;
# 4b. calea prin categorie (tip → Container) + rolul authenticated (RLS, JWT); 5b. concurența categorie ↔ activ în ambele sensuri;
# 6. revenirea REFUZATĂ cât există containere (L14), apoi revenire → reaplicare → revenire; la final obiectele scoase, istoricul curățat, fixture-ul șters.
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
DELETE FROM logistica_categorii WHERE id BETWEEN 900931 AND 900939;
COMMIT;
SQL
}
run(){ bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem $SIST \
    --tinta-host $H --tinta-port $P --user postgres >>"$LOG" 2>&1; echo $?; }
are(){ $Q -c "SELECT (to_regprocedure('public.fn_logistica_container_nr_canonic()') IS NOT NULL)::int + (to_regprocedure('public.fn_logistica_categorie_container_canonic()') IS NOT NULL)::int + (SELECT count(*) FROM pg_trigger WHERE tgname IN ('trg_logistica_container_nr_canonic', 'trg_logistica_categorie_container_canonic'))"; }
# la orice pică: revenire (dacă e aplicată) + curățenie, ca clona să rămână ca înainte
pica(){ log "PICAT: $*"; wait; $Q -c "DELETE FROM logistica_active WHERE id BETWEEN 900941 AND 900969" >>"$LOG" 2>&1; [ "$(are)" = 4 ] && run $R 20270229160001 >/dev/null; curata; log "clona curatata dupa esec (obiecte=$(are))"; exit 1; }
inc(){ $Q -c "DO \$x\$ BEGIN $1; RAISE NOTICE 'OK'; EXCEPTION WHEN OTHERS THEN RAISE NOTICE '%', SQLSTATE; END \$x\$" 2>&1 | sed -n 's/.*NOTICE: *//p'; }
asteapta(){ $Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = '$1' AND wait_event_type = 'Lock'"; }
cod(){ $Q -c "SELECT coalesce(cod_intern, '-') FROM logistica_active WHERE id = $1"; }
ins(){ echo "INSERT INTO logistica_active (id, categorie_id, cod_intern, vandut, nr_inventar) VALUES ($1, $2, $3, ${4:-false}, 'PROBA-$1')"; }
chk(){ local a; a=$(inc "$2"); [ "$a" = "$3" ] || pica "$1: asteptat $3, primit $a"; log "   $1: $a"; }
[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || { log "PICAT: nu e clona"; exit 1; }
[ "$(are)" = 0 ] && [ "$($Q -c "SELECT count(*) FROM logistica_active WHERE id BETWEEN 900941 AND 900969")" = 0 ] || { log "PICAT: clona nu e curata"; exit 1; }
$Q >>"$LOG" 2>&1 <<'SQL'
BEGIN;
INSERT INTO logistica_categorii (id, tip) VALUES (900931, 'Container'), (900932, 'Container'), (900933, 'Camion'), (900934, 'Camion'), (900935, 'Camion');
INSERT INTO logistica_active (id, categorie_id, cod_intern, vandut, nr_inventar) VALUES (900941, 900931, 'C1', false, 'PROBA-941'), (900942, 900932, 'C3', true, 'PROBA-942'), (900943, 900931, 'X9', false, 'PROBA-943');
COMMIT;
SQL
log "1. preflight: container invalid (X9)"; rc=$(run $M 20270229160000); [ "$rc" = 10 ] && [ "$(are)" = 0 ] || pica "preflight X9: rc=$rc"
grep -q 'containere cu numar necanonic' "$LOG" || pica "mesajul preflight lipseste"
$Q -c "UPDATE logistica_active SET cod_intern = 'c 4' WHERE id = 900943"
log "2. preflight: container necanonic (c 4)"; rc=$(run $M 20270229160000); [ "$rc" = 10 ] && [ "$(are)" = 0 ] || pica "preflight c 4: rc=$rc"
$Q -c "DELETE FROM logistica_active WHERE id = 900943"
log "3. aplicarea"; rc=$(run $M 20270229160000); [ "$rc" = 0 ] && [ "$(are)" = 4 ] || pica "aplicare rc=$rc"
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
# r7: calea prin CATEGORIE (tipul schimbat în Container)
chk "activ c8 in categoria camion 900934" "$(ins 900963 900934 "'c8'")" OK
chk "categoria 900934 → Container cu activ c8 (refuz)" "UPDATE logistica_categorii SET tip = 'Container' WHERE id = 900934" 23514
[ "$($Q -c "SELECT tip FROM logistica_categorii WHERE id = 900934")" = Camion ] || pica "categoria s-a schimbat"
chk "activ C8 corectat (camion)" "UPDATE logistica_active SET cod_intern = 'C8' WHERE id = 900963" OK
chk "categoria 900934 → Container cu activ C8 (ok)" "UPDATE logistica_categorii SET tip = 'Container' WHERE id = 900934" OK
chk "categoria 900934 → Camion la loc (ok)" "UPDATE logistica_categorii SET tip = 'Camion' WHERE id = 900934" OK
# L25: ca utilizatorul real (rolul authenticated, RLS activ, JWT cu sub)
A=$($Q -c "BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims', '{\"sub\":\"00000000-0000-0000-0000-0000000009a1\",\"role\":\"authenticated\"}', true), set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000009a1', true); $(ins 900964 900931 "'c 5'"); COMMIT;" 2>&1 | tail -1)
[ "$(cod 900964)" = C5 ] || pica "authenticated c 5: $(cod 900964) ($A)"; log "   authenticated: c 5 → C5"
A=$($Q -c "BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims', '{\"sub\":\"00000000-0000-0000-0000-0000000009a1\",\"role\":\"authenticated\"}', true), set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000009a1', true); $(ins 900965 900932 "'C5'"); COMMIT;" 2>&1 | grep -o 'duplicate key value violates unique constraint "ux_logistica_active_cod_intern"' | head -1)
[ -n "$A" ] && [ -z "$($Q -c "SELECT 1 FROM logistica_active WHERE id = 900965")" ] || pica "authenticated C5 dublura nerefuzata"; log "   authenticated: C5 dublura → $A"
A=$($Q -c "BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims', '{\"sub\":\"00000000-0000-0000-0000-0000000009a1\",\"role\":\"authenticated\"}', true); SELECT public.fn_logistica_container_nr_canonic(); COMMIT;" 2>&1 | grep -o 'permission denied[^.]*' | head -1)
[ -n "$A" ] || pica "authenticated poate executa functia"; log "   authenticated: executia directa a functiei → $A"
# bariera: așteaptă (max 10 s) până când sesiunea $1 apare în pg_stat_activity în starea $2 („Lock” = blocată pe lock, „idle in transaction” etc.)
bariera(){ local t=0; until [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = '$1' AND ($2)")" = 1 ]; do sleep 0.1; t=$((t+1)); [ $t -gt 100 ] && return 1; done; return 0; }
log "5. concurenta activ ↔ activ (c7 / C 7)"
( PGAPPNAME=pr_s1 $Q -c "BEGIN; $(ins 900961 900931 "'c7'"); SELECT pg_sleep(3); COMMIT;" >>"$LOG" 2>&1; echo $? > "$J/s1.rc" ) & P1=$!
bariera pr_s1 "state = 'active' AND query LIKE '%pg_sleep%'" || pica "s1 nu a pornit"
( PGAPPNAME=pr_s2 inc "$(ins 900962 900932 "'C 7'")" > "$J/s2.out" ) & P2=$!
bariera pr_s2 "wait_event_type = 'Lock'" || pica "s2 nu asteapta"; log "   s2 asteapta lock-ul lui s1"
wait $P1; wait $P2; [ "$(cat "$J/s1.rc")" = 0 ] || pica "s1 a picat"; [ "$(cat "$J/s2.out")" = 23505 ] || pica "s2: $(cat "$J/s2.out")"
[ "$($Q -c "SELECT count(*) FROM logistica_active WHERE cod_intern = 'C7'")" = 1 ] || pica "C7 nu e unic"
log "   s1 COMMIT (C7), s2 refuzat 23505, 1 rand"
log "5b. concurenta categorie ↔ activ (ordinea lock-urilor, L06)"
$Q -c "INSERT INTO logistica_active (id, categorie_id, cod_intern, vandut, nr_inventar) VALUES (900966, 900935, 'C11', false, 'PROBA-966')" >>"$LOG" 2>&1
# (i) categoria întâi: schimbarea tipului ține lock-ul; activul nou AȘTEAPTĂ, apoi vede tipul nou și se normalizează
( PGAPPNAME=pr_c1 $Q -c "BEGIN; UPDATE logistica_categorii SET tip = 'Container' WHERE id = 900935; SELECT pg_sleep(3); COMMIT;" >>"$LOG" 2>&1; echo $? > "$J/c1.rc" ) & P1=$!
bariera pr_c1 "state = 'active' AND query LIKE '%pg_sleep%'" || pica "c1 nu a pornit"
( PGAPPNAME=pr_c2 inc "$(ins 900967 900935 "'c 12'")" > "$J/c2.out" ) & P2=$!
bariera pr_c2 "wait_event_type = 'Lock'" || pica "activul nu asteapta categoria"; log "   (i) activul asteapta schimbarea categoriei"
wait $P1; wait $P2; [ "$(cat "$J/c1.rc")" = 0 ] || pica "c1 a picat"; [ "$(cat "$J/c2.out")" = OK ] || pica "c2: $(cat "$J/c2.out")"
[ "$(cod 900967)" = C12 ] || pica "activul nu a vazut categoria noua: $(cod 900967)"; log "   (i) dupa COMMIT-ul categoriei, 'c 12' → C12"
# (ii) activul NOU întâi (tranzacție deschisă cu „c13” în categoria camion): tipul face parte din cheia unică (tip, subcategorie), deci
#      UPDATE-ul tipului cere FOR UPDATE pe rândul categoriei și AȘTEAPTĂ FOR KEY SHARE-ul luat de cheia străină a activului nou (fără să
#      țină alt lock — fără ciclu); după COMMIT-ul activului îl vede și refuză 23514
( PGAPPNAME=pr_c3 $Q -c "BEGIN; $(ins 900968 900934 "'c13'"); SELECT pg_sleep(3); COMMIT;" >>"$LOG" 2>&1; echo $? > "$J/c3.rc" ) & P1=$!
bariera pr_c3 "state = 'active' AND query LIKE '%pg_sleep%'" || pica "c3 nu a pornit"
( PGAPPNAME=pr_c4 inc "UPDATE logistica_categorii SET tip = 'Container' WHERE id = 900934" > "$J/c4.out" ) & P2=$!
bariera pr_c4 "wait_event_type = 'Lock'" || pica "categoria nu asteapta activul nou"; log "   (ii) schimbarea categoriei asteapta activul nou (cheia straina)"
wait $P1; wait $P2; [ "$(cat "$J/c3.rc")" = 0 ] || pica "c3 a picat"; [ "$(cat "$J/c4.out")" = 23514 ] || pica "c4: $(cat "$J/c4.out")"
log "   (ii) dupa COMMIT-ul lui 'c13', categoria → Container refuzata 23514"
# (iii) scenariul de deadlock din r8: T1 modifică un activ al categoriei și rămâne deschisă; T2 schimbă tipul categoriei și apoi ar modifica
#       același activ. Cu NOWAIT, T2 e refuzată la primul pas (55P03); T1 termină normal. Fără ciclu de așteptare.
$Q -c "UPDATE logistica_active SET cod_intern = 'C14' WHERE id = 900968" >>"$LOG" 2>&1
( PGAPPNAME=pr_d1 $Q -c "BEGIN; UPDATE logistica_active SET cod_intern = 'C15' WHERE id = 900968; SELECT pg_sleep(3); COMMIT;" >>"$LOG" 2>&1; echo $? > "$J/d1.rc" ) & P1=$!
bariera pr_d1 "state = 'active' AND query LIKE '%pg_sleep%'" || pica "d1 nu a pornit"
A=$($Q -c "BEGIN; UPDATE logistica_categorii SET tip = 'Container' WHERE id = 900934; UPDATE logistica_active SET cod_intern = 'C16' WHERE id = 900968; COMMIT;" 2>&1 | grep -oE 'ERROR: +[^:]*Categoria nu poate deveni Container acum|deadlock detected' | head -1)
wait $P1; [ "$(cat "$J/d1.rc")" = 0 ] || pica "d1 a picat (deadlock?)"
case "$A" in *"Categoria nu poate deveni Container acum"*) ;; *) pica "T2: '$A'";; esac
[ "$(cod 900968)" = C15 ] && [ "$($Q -c "SELECT tip FROM logistica_categorii WHERE id = 900934")" = Camion ] || pica "starea dupa scenariul de deadlock"
log "   (iii) T1 activ → C15 comis; T2 (categorie apoi activ) refuzata imediat; fara deadlock"
# (iv) r9 — snapshot vechi (REPEATABLE READ): (a) schimbarea tipului într-o tranzacție RR e refuzată (25000);
#      (b) T_rr își fixează snapshot-ul, categoria 900936 devine Container (comis), apoi T_rr inserează „c17” în ea → 40001, nimic scris
$Q -c "INSERT INTO logistica_categorii (id, tip) VALUES (900936, 'Camion')" >>"$LOG" 2>&1
A=$($Q -c "BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT 1; UPDATE logistica_categorii SET tip = 'Container' WHERE id = 900936; COMMIT;" 2>&1 | grep -o 'doar în READ COMMITTED' | head -1)
[ -n "$A" ] && [ "$($Q -c "SELECT tip FROM logistica_categorii WHERE id = 900936")" = Camion ] || pica "RR: schimbarea tipului nerefuzata"
log "   (iv-a) schimbarea tipului in REPEATABLE READ → refuzata"
( PGAPPNAME=pr_rr $Q -c "BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT count(*) FROM logistica_categorii; SELECT pg_sleep(2); $(ins 900969 900936 "'c17'"); COMMIT;" > "$J/rr.out" 2>&1; echo $? > "$J/rr.rc" ) & P1=$!
bariera pr_rr "state = 'active' AND query LIKE '%pg_sleep%'" || pica "rr nu a pornit"
$Q -c "UPDATE logistica_categorii SET tip = 'Container' WHERE id = 900936" >>"$LOG" 2>&1 || pica "schimbarea tipului 900936"
wait $P1; grep -q 'could not serialize access' "$J/rr.out" && [ "$(cat "$J/rr.rc")" != 0 ] && [ -z "$($Q -c "SELECT 1 FROM logistica_active WHERE id = 900969")" ] || pica "RR: activul cu snapshot vechi nu a fost refuzat: $(cat "$J/rr.out")"
log "   (iv-b) activ 'c17' cu snapshot vechi in categoria devenita Container → 40001, nimic scris"
# (v) r10 — scenariul mixt: T2 (READ COMMITTED) schimbă categoria 900936 Container → Camion și rămâne deschisă; T1 (REPEATABLE READ) modifică
#     activul 900967 din această categorie → refuz IMEDIAT 55P03 (nu așteaptă categoria); T2 modifică apoi activul și comite. Fără 40P01.
$Q -c "UPDATE logistica_active SET categorie_id = 900936, cod_intern = 'C18' WHERE id = 900967" >>"$LOG" 2>&1 || pica "mutarea activului 900967"
( PGAPPNAME=pr_m2 $Q -c "BEGIN; UPDATE logistica_categorii SET tip = 'Camion' WHERE id = 900936; SELECT pg_sleep(2); UPDATE logistica_active SET cod_intern = 'C19' WHERE id = 900967; COMMIT;" > "$J/m2.out" 2>&1; echo $? > "$J/m2.rc" ) & P1=$!
bariera pr_m2 "state = 'active' AND query LIKE '%pg_sleep%'" || pica "m2 nu a pornit"
A=$($Q -c "BEGIN ISOLATION LEVEL REPEATABLE READ; UPDATE logistica_active SET cod_intern = 'c20' WHERE id = 900967; COMMIT;" 2>&1 | grep -o 'Categoria activului se modifică în acest moment' | head -1)
wait $P1; [ "$(cat "$J/m2.rc")" = 0 ] || pica "m2 a picat: $(cat "$J/m2.out")"; [ -n "$A" ] || pica "T1 RR nu a fost refuzata imediat"
[ "$(cod 900967)" = C19 ] && ! grep -q deadlock "$J/m2.out" || pica "starea dupa scenariul mixt: $(cod 900967)"
log "   (v) T1 (RR) pe activ refuzata imediat 55P03; T2 (categorie apoi activ) comisa, C19; fara deadlock"
log "6. revenire (refuzata cu containere) / revenire / reaplicare / revenire"
rc=$(run $R 20270229160001); [ "$rc" = 10 ] && [ "$(are)" = 4 ] || pica "revenirea cu containere trebuia refuzata: rc=$rc"
grep -q 'containere scrise sub protectia migrarii' "$LOG" || pica "mesajul garzii de revenire lipseste"
$Q -c "DELETE FROM logistica_active WHERE id BETWEEN 900941 AND 900969" >>"$LOG" 2>&1
rc=$(run $R 20270229160001); [ "$rc" = 0 ] && [ "$(are)" = 0 ] || pica "revenire rc=$rc"
$Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270229160000','20270229160001')"
rc=$(run $M 20270229160000); [ "$rc" = 0 ] && [ "$(are)" = 4 ] || pica "reaplicare rc=$rc"
rc=$(run $R 20270229160001); [ "$rc" = 0 ] && [ "$(are)" = 0 ] || pica "revenire 2 rc=$rc"
curata
log "PROBA VERDE (clona curata: obiecte=$(are), fixture=$($Q -c "SELECT count(*) FROM logistica_active WHERE id BETWEEN 900941 AND 900969"), istoric=$($Q -c "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version LIKE '2027022916000%'"))"
