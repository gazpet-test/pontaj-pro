#!/usr/bin/env bash
# Proba de concurență pentru 20270323a (tichetele raportului zilnic pe server), DOAR pe clona locală (system_id verificat; refuză altă bază).
# Fixture inventat (id-uri 9009xx, cont de probă în auth.users / profiles), șters la final (trap EXIT, armat ABIA după ce fixture-ul e comis și
# după ce s-a verificat că niciun id de probă nu era deja folosit: curățenia șterge doar ce a creat rularea curentă). Niciun rând real atins.
# I1 (același raport, două telefoane): S1 cheamă fn_raport_zilnic_tichete(R1) într-o tranzacție ținută 4 s; S2 cheamă aceeași funcție pe R1
#     și AȘTEAPTĂ pe advisory (pg_locks: advisory negranted, blocat de S1), apoi primește răspunsul cu deja = true. Rezultat: UN tichet de
#     avarie, O cerere, evidența cu 2 rânduri pentru R1.
# I2 (același utilaj din două rapoarte / șantiere): S1 ține fn(R3) 4 s (utilajul 900922); S2 pe R4 (alt șantier, același utilaj) așteaptă pe
#     rândul din logistica_active (transactionid negranted, blocat de S1), apoi primește tichet = exista, problema = nota.
# I3 (cererea ștearsă între citirea id-ului și lock): S1 șterge cererea lui R1 într-o tranzacție ținută 4 s; S2 cheamă fn(R1), așteaptă pe
#     rândul cererii, după COMMIT-ul lui S1 primește aprovizionare = stearsa, fără cerere nouă (R8).
# I4 (revenirea cât funcția scrie): S1 ține fn(R5) deschisă 20 s (rânduri necomise în evidență; se așteaptă RowExclusiveLock-ul ei acordat
#     în pg_locks); revenirea reală prin runner REFUZĂ imediat (LOCK … NOWAIT: 55P03 „could not obtain lock”), cât S1 e încă în tranzacție;
#     obiectele rămân; S1 comite normal.
# I5 (R11, a doua avarie a zilei — verificarea 6.3 r6): fn(R6) deschide tichetul utilajului 900923 (declarat_la = acum − 2 h); mecanicul îl
#     închide (reparat, data_rezolvare = acum − 1 h) și pune utilajul Functional; fn(R6) cu ACELAȘI snapshot = deja + tichet_inchis, niciun
#     tichet nou; snapshot-ul cu ✕ apăsat din nou (declarat_la = acum − 30 min) = tichet NOU (al doilea), evidența rescrisă (anterioare = 1),
#     utilajul iar Nefunctional. I5b (R11b, varianta sigură): utilajul 900924 are un tichet de avarie ÎNCHIS la acum − 1 h, declarat la acum − 2 h
#     → fn(R7) = reparat_intre_timp, niciun tichet nou, starea rămâne Functional. I5c (review r7): utilajul 900925 are un tichet REPARAT la
#     acum − 90 min (data_rezolvare) și ÎNCHIS administrativ la acum − 30 min; avaria declarată la acum − 60 min (după reparație, înaintea
#     închiderii din birou) → fn(R9) = tichet NOU (reperul e reparația, nu închiderea administrativă), utilajul Nefunctional.
# I6 (R12, necesarul șters — verificarea 6.3 r6): fn(R8) deschide cererea; necesarul golit în raport → fn(R8) = golita, cererea RĂMÂNE deschisă
#     cu o notă în descriere; a doua trecere nu dublează nota; nicio cerere nouă.
# Apoi revenirea cu rânduri în evidență: REFUZĂ (L14, cod ≠ 0, obiectele rămân); după ștergerea fixture-ului (verificată: 0 rânduri rămase,
# altfel scriptul pică și nu declară succes) trece.
# Utilizare (din rădăcina repo-ului): CLONA_SIST=<system_identifier> [CLONA_HOST=127.0.0.1] [CLONA_PORT=5434] scripts/probe/proba_20270323a_concurenta.sh <dir_jurnal>
set -u
J=${1:?dir jurnal}; mkdir -p "$J"; LOG="$J/proba_20270323a.log"; : > "$LOG"
unset PGPASSWORD
SIST=${CLONA_SIST:?CLONA_SIST = system_identifier al clonei (pg_control_system)}; H=${CLONA_HOST:-127.0.0.1}; P=${CLONA_PORT:-5434}
Q="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
M=supabase/migrations/20270323a_raport_zilnic_tichete_rpc.sql; R=supabase/revenire/20270323a_raport_zilnic_tichete_rpc_ROLLBACK.sql
VM=20270323100000; VR=20270323100001
UID_P=ffffffff-0000-4000-8000-000000900921
SITES="900901, 900902, 900903, 900904, 900905, 900906, 900907, 900908"; ACTIVE="900921, 900922, 900923, 900924, 900925"
log(){ echo "[$(date +%H:%M:%S.%N | cut -c1-12)] $*" | tee -a "$LOG"; }
pica(){ log "PICAT: $*"; exit 1; }
[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || pica "nu e clona"
[ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name LIKE 'proba_%'")" = "0" ] || pica "sesiuni proba_ rămase dintr-o rulare veche"
run(){ bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem $SIST \
    --tinta-host $H --tinta-port $P --user postgres >>"$LOG" 2>&1; }
exista(){ $Q -c "SELECT (to_regprocedure('public.fn_raport_zilnic_tichete(bigint)') IS NOT NULL AND to_regclass('public.raport_zilnic_tichete') IS NOT NULL)::text"; }
# bariera: sesiunea $1 așteaptă EXACT lacătul de tip $3 (advisory / transactionid), blocată de sesiunea $2 (pg_blocking_pids); max 10 s
asteapta_blocat(){
  local i n
  for i in $(seq 1 40); do
    n=$($Q -c "SELECT count(*) FROM pg_stat_activity w JOIN pg_stat_activity b ON b.application_name = '$2'
                 JOIN pg_locks l ON l.pid = w.pid AND NOT l.granted AND l.locktype = '$3'
                WHERE w.application_name = '$1' AND pg_blocking_pids(w.pid) @> ARRAY[b.pid]")
    [ "$n" = "1" ] && return 0
    sleep 0.25
  done
  return 1
}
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
# ștergerea cererii de aprovizionare $2 (ca postgres), ținută $3 secunde (I3)
sterge_cerere(){ cat <<SQL
SET application_name = '$1';
BEGIN;
DELETE FROM public.tichete_asignati WHERE tichet_id = $2;
DELETE FROM public.tichete WHERE id = $2;
SELECT pg_sleep($3);
COMMIT;
SQL
}
# ce șterge curățenia = DOAR fixture-ul rulării curente (id-urile verificate libere la start) + urmele lui (evidență, tichete ale contului de probă,
# probleme / note ale utilajelor de probă, profilul creat de triggerul handle_new_user, clasificarea contului) + rândurile de istoric ale acestei rulări
curata(){
  $Q >>"$LOG" 2>&1 <<SQL
DO \$c\$ BEGIN
  IF to_regclass('public.raport_zilnic_tichete') IS NOT NULL THEN
    DELETE FROM public.raport_zilnic_tichete WHERE raport_id IN (SELECT id FROM public.rapoarte_zilnice WHERE site_id IN ($SITES));
  END IF;
  IF to_regclass('public.conturi_tip') IS NOT NULL THEN
    DELETE FROM public.conturi_tip WHERE auth_user_id = '$UID_P';
  END IF;
END \$c\$;
DELETE FROM public.logistica_probleme_jurnal WHERE problema_id IN (SELECT id FROM public.logistica_probleme WHERE activ_id IN ($ACTIVE));
DELETE FROM public.logistica_probleme WHERE activ_id IN ($ACTIVE);
DELETE FROM public.tichete_asignati WHERE tichet_id IN (SELECT id FROM public.tichete WHERE deschis_de = '$UID_P');
DELETE FROM public.tichete WHERE deschis_de = '$UID_P';
DELETE FROM public.rapoarte_zilnice WHERE site_id IN ($SITES);
DELETE FROM public.profile_sites WHERE profile_id = '$UID_P';
DELETE FROM public.profiles WHERE id = '$UID_P';
DELETE FROM auth.users WHERE id = '$UID_P';
DELETE FROM public.logistica_active WHERE id IN ($ACTIVE);
DELETE FROM public.executie_proiecte WHERE site_id IN ($SITES);
DELETE FROM public.sites WHERE id IN ($SITES);
DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM', '$VR');
SQL
  local rc=$? ramase
  [ "$rc" = "0" ] || { log "CURĂȚENIE EȘUATĂ: SQL-ul de ștergere a picat (cod $rc, vezi jurnalul); fixture-ul poate fi rămas"; return 1; }
  ramase=$(fixture_ramas) || { log "CURĂȚENIE EȘUATĂ: nu pot număra ce a rămas"; return 1; }
  [ "$ramase" = "0" ] || { log "CURĂȚENIE EȘUATĂ: $ramase rânduri de probă au rămas (vezi jurnalul)"; return 1; }
  log "curățenie: fixture-ul șters complet (0 rânduri rămase)"
}
# tot fixture-ul + urmele lui, numărate la un loc (0 = nimic de-al probei în clonă). Tabelele OPȚIONALE (evidența, care lipsește înainte de
# migrare și după revenire; conturi_tip) se interoghează DOAR dacă există, hotărât în shell: o referință la o relație inexistentă pică la
# parsare chiar și într-o ramură CASE neevaluată (review r3). Orice eroare psql = cod nenul (apelantul pică).
fixture_ramas(){
  local e optional="" rez
  e=$($Q -c "SELECT (to_regclass('public.raport_zilnic_tichete') IS NOT NULL)::text") || return 1
  [ "$e" = "true" ] && optional="$optional + (SELECT count(*) FROM public.raport_zilnic_tichete g JOIN public.rapoarte_zilnice r ON r.id = g.raport_id WHERE r.site_id IN ($SITES))"
  e=$($Q -c "SELECT (to_regclass('public.conturi_tip') IS NOT NULL)::text") || return 1
  [ "$e" = "true" ] && optional="$optional + (SELECT count(*) FROM public.conturi_tip WHERE auth_user_id = '$UID_P')"
  rez=$($Q -c "SELECT (SELECT count(*) FROM public.sites WHERE id IN ($SITES)) + (SELECT count(*) FROM public.logistica_active WHERE id IN ($ACTIVE))
    + (SELECT count(*) FROM public.profiles WHERE id = '$UID_P') + (SELECT count(*) FROM auth.users WHERE id = '$UID_P')
    + (SELECT count(*) FROM public.profile_sites WHERE profile_id = '$UID_P')
    + (SELECT count(*) FROM public.tichete WHERE deschis_de = '$UID_P')
    + (SELECT count(*) FROM public.tichete_asignati a JOIN public.tichete t ON t.id = a.tichet_id WHERE t.deschis_de = '$UID_P')
    + (SELECT count(*) FROM public.rapoarte_zilnice WHERE site_id IN ($SITES))
    + (SELECT count(*) FROM public.logistica_probleme WHERE activ_id IN ($ACTIVE))
    + (SELECT count(*) FROM public.logistica_probleme_jurnal j JOIN public.logistica_probleme p ON p.id = j.problema_id WHERE p.activ_id IN ($ACTIVE))
    + (SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN ('$VM', '$VR'))$optional") || return 1
  [ -n "$rez" ] || return 1
  echo "$rez"
}
[ "$(exista)" = "false" ] || pica "start: obiectele 20270323a există deja pe clonă"
# niciun id de probă folosit deja (altfel curățenia ar șterge rânduri străine): refuz ÎNAINTE de orice scriere (aceeași numărătoare ca la final)
COL=$(fixture_ramas) || pica "nu pot verifica id-urile de probă"
[ "$COL" = "0" ] || pica "id-urile de probă (9009xx / contul de probă / versiunile $VM, $VR) sunt deja folosite pe clonă: nimic scris, nimic șters"
# fixture: cont de probă (triggerul handle_new_user îi face profilul la INSERT în auth.users → profilul se completează cu ON CONFLICT, nu se
# dublează), șef de șantier pe 4 șantiere de probă, 2 utilaje Functional cu nr. de inventar (cerut de trg_active_nr_inventar), 4 rapoarte de AZI
$Q >>"$LOG" 2>&1 <<SQL || pica "fixture (nimic de curățat: tranzacția s-a anulat)"
BEGIN;
INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  VALUES ('$UID_P', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'proba-900921@example.invalid', 'x', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}');
INSERT INTO public.profiles (id, name, role, is_owner) VALUES ('$UID_P', 'PROBA 900921', 'manager_santier', false)
  ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, is_owner = false;
INSERT INTO public.sites (id, name) VALUES (900901, 'PROBA-901'), (900902, 'PROBA-902'), (900903, 'PROBA-903'), (900904, 'PROBA-904'),
  (900905, 'PROBA-905'), (900906, 'PROBA-906'), (900907, 'PROBA-907'), (900908, 'PROBA-908');
INSERT INTO public.profile_sites (profile_id, site_id) VALUES ('$UID_P', 900901), ('$UID_P', 900902), ('$UID_P', 900903), ('$UID_P', 900904),
  ('$UID_P', 900905), ('$UID_P', 900906), ('$UID_P', 900907), ('$UID_P', 900908);
INSERT INTO public.logistica_active (id, cod_intern, nr_inventar, stare) VALUES (900921, 'PROBA-921', 'PROBA-INV-921', 'Functional'), (900922, 'PROBA-922', 'PROBA-INV-922', 'Functional'),
  (900923, 'PROBA-923', 'PROBA-INV-923', 'Functional'), (900924, 'PROBA-924', 'PROBA-INV-924', 'Functional'), (900925, 'PROBA-925', 'PROBA-INV-925', 'Functional');
INSERT INTO public.rapoarte_zilnice (site_id, data, sef_santier, utilaje_snapshot, aprovizionare, created_by) VALUES
  (900901, (now() AT TIME ZONE 'Europe/Bucharest')::date, 'PROBA 900921', '[{"active_id": 900921, "cod": "PROBA-921", "stare": "nefunctional", "motiv": "proba"}]', 'proba materiale', '$UID_P'),
  (900902, (now() AT TIME ZONE 'Europe/Bucharest')::date, 'PROBA 900921', '[{"active_id": 900922, "cod": "PROBA-922", "stare": "nefunctional"}]', NULL, '$UID_P'),
  (900903, (now() AT TIME ZONE 'Europe/Bucharest')::date, 'PROBA 900921', '[{"active_id": 900922, "cod": "PROBA-922", "stare": "nefunctional"}]', NULL, '$UID_P'),
  (900904, (now() AT TIME ZONE 'Europe/Bucharest')::date, 'PROBA 900921', '[{"active_id": 900921, "cod": "PROBA-921", "stare": "nefunctional"}]', 'proba I4', '$UID_P'),
  -- I5: avaria declarată (✕ apăsat) acum 2 ore; I5b: declarată acum 2 ore, tichetul ei de avarie închis acum 1 oră (mai jos); I6: necesar care va fi șters
  (900905, (now() AT TIME ZONE 'Europe/Bucharest')::date, 'PROBA 900921', jsonb_build_array(jsonb_build_object('active_id', 900923, 'cod', 'PROBA-923', 'stare', 'nefunctional', 'motiv', 'proba I5',
     'declarat_la', to_char(now() - interval '2 hours', 'YYYY-MM-DD"T"HH24:MI:SS.MSOF'))), NULL, '$UID_P'),
  (900906, (now() AT TIME ZONE 'Europe/Bucharest')::date, 'PROBA 900921', jsonb_build_array(jsonb_build_object('active_id', 900924, 'cod', 'PROBA-924', 'stare', 'nefunctional',
     'declarat_la', to_char(now() - interval '2 hours', 'YYYY-MM-DD"T"HH24:MI:SS.MSOF'))), NULL, '$UID_P'),
  (900907, (now() AT TIME ZONE 'Europe/Bucharest')::date, 'PROBA 900921', '[]', 'proba I6', '$UID_P'),
  -- I5c (review r7): declarată acum 60 min — DUPĂ reparația de acum 90 min și ÎNAINTEA închiderii administrative de acum 30 min (tichetul de mai jos)
  (900908, (now() AT TIME ZONE 'Europe/Bucharest')::date, 'PROBA 900921', jsonb_build_array(jsonb_build_object('active_id', 900925, 'cod', 'PROBA-925', 'stare', 'nefunctional', 'motiv', 'proba I5c',
     'declarat_la', to_char(now() - interval '60 minutes', 'YYYY-MM-DD"T"HH24:MI:SS.MSOF'))), NULL, '$UID_P');
INSERT INTO public.tichete (departament, subcategorie, titlu, descriere, entitate_tip, entitate_id, status, deschis_de, data_deschidere, data_inchidere)
  VALUES ('logistica', 'avarie_utilaj', 'PROBA-924 avarie inchisa', 'proba', 'activ', 900924, 'inchis', '$UID_P', now() - interval '3 hours', now() - interval '1 hour');
INSERT INTO public.tichete (departament, subcategorie, titlu, descriere, entitate_tip, entitate_id, status, deschis_de, data_deschidere, data_rezolvare, data_inchidere)
  VALUES ('logistica', 'avarie_utilaj', 'PROBA-925 avarie reparata, inchisa din birou', 'proba', 'activ', 900925, 'reparat', '$UID_P', now() - interval '3 hours', now() - interval '90 minutes', now() - interval '30 minutes');
COMMIT;
SQL
trap curata EXIT
rid(){ $Q -c "SELECT id FROM public.rapoarte_zilnice WHERE site_id = $1 AND data = (now() AT TIME ZONE 'Europe/Bucharest')::date"; }
R1=$(rid 900901); R3=$(rid 900902); R4=$(rid 900903); R5=$(rid 900904); R6=$(rid 900905); R7=$(rid 900906); R8=$(rid 900907); R9=$(rid 900908)
[ -n "$R1" ] && [ -n "$R3" ] && [ -n "$R4" ] && [ -n "$R5" ] && [ -n "$R6" ] && [ -n "$R7" ] && [ -n "$R8" ] && [ -n "$R9" ] || pica "rapoartele de probă"
[ "$($Q -c "SELECT count(*) FROM public.profiles WHERE id = '$UID_P' AND name = 'PROBA 900921'")" = "1" ] || pica "profilul de probă (triggerul handle_new_user?)"
log "fixture: rapoartele $R1 (utilaj 900921 + aprovizionare), $R3 / $R4 (utilajul 900922 din două șantiere), $R5 (I4), $R6 (I5), $R7 (I5b), $R8 (I6), $R9 (I5c)"

log "== livrarea reală (runner)"
run "$M" $VM || pica "livrarea: cod $?"
[ "$(exista)" = "true" ] || pica "după livrare obiectele lipsesc"

log "== I1: același raport ($R1) din două telefoane: S1 ține tranzacția 4 s, S2 așteaptă pe advisory, apoi deja = true"
( apel proba_s1 4 "$R1" | $Q > "$J/i1_s1.out" 2>&1; echo "rc=$?" >> "$J/i1_s1.out" ) & PS1=$!; sleep 1
( apel proba_s2 0 "$R1" | $Q > "$J/i1_s2.out" 2>&1; echo "rc=$?" >> "$J/i1_s2.out" ) & PS2=$!
asteapta_blocat proba_s2 proba_s1 advisory || pica "I1: S2 nu așteaptă lacătul advisory ținut de S1"
log "   S2 așteaptă pe advisory, blocat de S1"
wait $PS1 $PS2
grep -q "rc=0" "$J/i1_s1.out" || pica "I1: S1 a picat: $(cat "$J/i1_s1.out")"
grep -q "rc=0" "$J/i1_s2.out" || pica "I1: S2 a picat: $(cat "$J/i1_s2.out")"
grep -q '"deja": true' "$J/i1_s2.out" || pica "I1: S2 nu a primit deja = true: $(head -c 600 "$J/i1_s2.out")"
grep -q '"deja": true' "$J/i1_s1.out" && pica "I1: S1 (primul) a primit deja = true"
[ "$($Q -c "SELECT count(*) FROM public.tichete WHERE deschis_de = '$UID_P' AND subcategorie = 'avarie_utilaj' AND entitate_id::text = '900921'")" = "1" ] || pica "I1: nu e exact un tichet de avarie"
[ "$($Q -c "SELECT count(*) FROM public.tichete WHERE deschis_de = '$UID_P' AND subcategorie = 'aprovizionare_santier'")" = "1" ] || pica "I1: nu e exact o cerere de aprovizionare"
[ "$($Q -c "SELECT count(*) FROM public.raport_zilnic_tichete WHERE raport_id = $R1")" = "2" ] || pica "I1: evidența nu are 2 rânduri"
[ "$($Q -c "SELECT stare FROM public.logistica_active WHERE id = 900921")" = "Nefunctional" ] || pica "I1: utilajul nu e Nefunctional"
log "   ok: un tichet de avarie, o cerere, evidența 2 rânduri, S2 = deja"

log "== I2: același utilaj (900922) din două rapoarte: S1 ține fn($R3) 4 s, S2 pe $R4 așteaptă pe rândul utilajului, apoi exista + nota"
( apel proba_s3 4 "$R3" | $Q > "$J/i2_s1.out" 2>&1; echo "rc=$?" >> "$J/i2_s1.out" ) & PS3=$!; sleep 1
( apel proba_s4 0 "$R4" | $Q > "$J/i2_s2.out" 2>&1; echo "rc=$?" >> "$J/i2_s2.out" ) & PS4=$!
asteapta_blocat proba_s4 proba_s3 transactionid || pica "I2: S2 nu așteaptă rândul utilajului ținut de S1"
log "   S2 așteaptă pe rândul utilajului (transactionid), blocat de S1"
wait $PS3 $PS4
grep -q "rc=0" "$J/i2_s1.out" || pica "I2: S1 a picat: $(cat "$J/i2_s1.out")"
grep -q "rc=0" "$J/i2_s2.out" || pica "I2: S2 a picat: $(cat "$J/i2_s2.out")"
grep -q '"tichet": "nou"' "$J/i2_s1.out" || pica "I2: S1 nu a deschis tichet nou"
grep -q '"tichet": "exista"' "$J/i2_s2.out" && grep -q '"problema": "nota"' "$J/i2_s2.out" || pica "I2: S2 nu a primit exista + nota: $(head -c 600 "$J/i2_s2.out")"
[ "$($Q -c "SELECT count(*) FROM public.tichete WHERE deschis_de = '$UID_P' AND entitate_id::text = '900922'")" = "1" ] || pica "I2: nu e exact un tichet pentru utilaj"
[ "$($Q -c "SELECT count(*) FROM public.logistica_probleme WHERE activ_id = 900922")" = "1" ] || pica "I2: nu e exact o problemă"
[ "$($Q -c "SELECT count(*) FROM public.logistica_probleme_jurnal j JOIN public.logistica_probleme p ON p.id = j.problema_id WHERE p.activ_id = 900922")" = "1" ] || pica "I2: nu e exact o notă"
log "   ok: un tichet, o problemă, o notă; S2 = exista + nota"

CER=$($Q -c "SELECT id FROM public.tichete WHERE deschis_de = '$UID_P' AND subcategorie = 'aprovizionare_santier'")
log "== I3: cererea $CER a lui $R1 ștearsă (S1, ținută 4 s) în timp ce S2 cheamă fn($R1): S2 așteaptă pe rând, apoi aprovizionare = stearsa, fără cerere nouă"
( sterge_cerere proba_s5 "$CER" 4 | $Q > "$J/i3_s1.out" 2>&1; echo "rc=$?" >> "$J/i3_s1.out" ) & PS5=$!; sleep 1
( apel proba_s6 0 "$R1" | $Q > "$J/i3_s2.out" 2>&1; echo "rc=$?" >> "$J/i3_s2.out" ) & PS6=$!
asteapta_blocat proba_s6 proba_s5 transactionid || pica "I3: S2 nu așteaptă rândul cererii ținut de S1"
log "   S2 așteaptă pe rândul cererii, blocat de S1"
wait $PS5 $PS6
grep -q "rc=0" "$J/i3_s1.out" || pica "I3: S1 (ștergerea) a picat: $(cat "$J/i3_s1.out")"
grep -q "rc=0" "$J/i3_s2.out" || pica "I3: S2 a picat: $(cat "$J/i3_s2.out")"
grep -q '"stare": "stearsa"' "$J/i3_s2.out" || pica "I3: S2 nu a primit stearsa: $(head -c 600 "$J/i3_s2.out")"
[ "$($Q -c "SELECT count(*) FROM public.tichete WHERE deschis_de = '$UID_P' AND subcategorie = 'aprovizionare_santier'")" = "0" ] || pica "I3: a apărut o cerere nouă după ștergere"
[ "$($Q -c "SELECT count(*) FROM public.raport_zilnic_tichete WHERE raport_id = $R1 AND fel = 'aprovizionare' AND tichet_id IS NULL")" = "1" ] || pica "I3: evidența cererii nu e cu tichet_id NULL"
log "   ok: stearsa, nicio cerere nouă, evidența păstrată cu tichet_id NULL"

log "== I5: a doua avarie a zilei (R11) pe $R6 / utilajul 900923"
apel proba_s8 0 "$R6" | $Q > "$J/i5_1.out" 2>&1 || pica "I5: primul apel a picat: $(cat "$J/i5_1.out")"
grep -q '"tichet": "nou"' "$J/i5_1.out" || pica "I5: prima declarare nu a deschis tichet: $(head -c 600 "$J/i5_1.out")"
T1=$($Q -c "SELECT id FROM public.tichete WHERE deschis_de = '$UID_P' AND entitate_id::text = '900923' ORDER BY id LIMIT 1")
[ -n "$T1" ] || pica "I5: tichetul primei avarii lipsește"
# mecanicul repară: tichetul închis acum 1 oră (DUPĂ declararea de acum 2 ore), utilajul Functional, problema rezolvată
$Q >>"$LOG" 2>&1 <<SQL || pica "I5: închiderea tichetului de probă a picat"
UPDATE public.tichete SET status = 'reparat', data_rezolvare = now() - interval '1 hour' WHERE id = $T1;
UPDATE public.logistica_probleme SET status = 'rezolvata' WHERE activ_id = 900923;
UPDATE public.logistica_active SET stare = 'Functional' WHERE id = 900923;
SQL
apel proba_s9 0 "$R6" | $Q > "$J/i5_2.out" 2>&1 || pica "I5: al doilea apel a picat: $(cat "$J/i5_2.out")"
grep -q '"deja": true' "$J/i5_2.out" && grep -q '"tichet_inchis": true' "$J/i5_2.out" || pica "I5: același snapshot după reparație nu e deja + tichet_inchis: $(head -c 600 "$J/i5_2.out")"
[ "$($Q -c "SELECT count(*) FROM public.tichete WHERE deschis_de = '$UID_P' AND entitate_id::text = '900923'")" = "1" ] || pica "I5: resalvarea aceleiași avarii a deschis tichet"
[ "$($Q -c "SELECT stare FROM public.logistica_active WHERE id = 900923")" = "Functional" ] || pica "I5: starea utilajului a fost atinsă la resalvare"
# ✕ apăsat din nou (acum 30 min, DUPĂ reparație): a doua avarie reală
$Q -c "UPDATE public.rapoarte_zilnice SET utilaje_snapshot = jsonb_build_array(jsonb_build_object('active_id', 900923, 'cod', 'PROBA-923', 'stare', 'nefunctional', 'motiv', 'proba I5 a doua',
  'declarat_la', to_char(now() - interval '30 minutes', 'YYYY-MM-DD\"T\"HH24:MI:SS.MSOF'))) WHERE id = $R6" >>"$LOG" 2>&1 || pica "I5: snapshot-ul nou"
apel proba_s10 0 "$R6" | $Q > "$J/i5_3.out" 2>&1 || pica "I5: al treilea apel a picat: $(cat "$J/i5_3.out")"
grep -q '"tichet": "nou"' "$J/i5_3.out" && ! grep -q '"deja": true' "$J/i5_3.out" || pica "I5: ✕ din nou după reparație nu a deschis tichet nou: $(head -c 600 "$J/i5_3.out")"
[ "$($Q -c "SELECT count(*) FROM public.tichete WHERE deschis_de = '$UID_P' AND entitate_id::text = '900923'")" = "2" ] || pica "I5: nu sunt exact 2 tichete (primul + al doilea)"
[ "$($Q -c "SELECT count(*) FROM public.raport_zilnic_tichete WHERE raport_id = $R6")" = "1" ] || pica "I5: evidența nu are exact un rând (rescris)"
[ "$($Q -c "SELECT jsonb_array_length(rezultat->'anterioare') FROM public.raport_zilnic_tichete WHERE raport_id = $R6")" = "1" ] || pica "I5: rezultatul de dimineață nu e păstrat în anterioare"
[ "$($Q -c "SELECT (tichet_id <> $T1)::text FROM public.raport_zilnic_tichete WHERE raport_id = $R6")" = "true" ] || pica "I5: evidența nu arată spre tichetul nou"
[ "$($Q -c "SELECT stare FROM public.logistica_active WHERE id = 900923")" = "Nefunctional" ] || pica "I5: utilajul nu e iar Nefunctional"
apel proba_s11 0 "$R6" | $Q > "$J/i5_4.out" 2>&1 || pica "I5: reluarea a picat"
grep -q '"deja": true' "$J/i5_4.out" && ! grep -q '"tichet_inchis": true' "$J/i5_4.out" || pica "I5: reluarea după al doilea tichet nu e deja (deschis): $(head -c 600 "$J/i5_4.out")"
log "   ok: resalvarea aceleiași avarii = deja + tichet_inchis; ✕ din nou după reparație = al doilea tichet, evidența rescrisă"

log "== I5b: varianta sigură (R11b) pe $R7 / utilajul 900924: declarat acum 2 h, tichetul lui închis acum 1 h"
apel proba_s12 0 "$R7" | $Q > "$J/i5b.out" 2>&1 || pica "I5b: apelul a picat: $(cat "$J/i5b.out")"
grep -q '"tichet": "reparat_intre_timp"' "$J/i5b.out" || pica "I5b: nu e reparat_intre_timp: $(head -c 600 "$J/i5b.out")"
[ "$($Q -c "SELECT count(*) FROM public.tichete WHERE deschis_de = '$UID_P' AND entitate_id::text = '900924'")" = "1" ] || pica "I5b: a apărut un tichet nou peste reparație"
[ "$($Q -c "SELECT count(*) FROM public.logistica_probleme WHERE activ_id = 900924")" = "0" ] || pica "I5b: s-a scris o problemă"
[ "$($Q -c "SELECT stare FROM public.logistica_active WHERE id = 900924")" = "Functional" ] || pica "I5b: starea utilajului a fost atinsă"
[ "$($Q -c "SELECT count(*) FROM public.raport_zilnic_tichete WHERE raport_id = $R7")" = "1" ] || pica "I5b: evidența nu are rândul"
log "   ok: reparat_intre_timp, niciun tichet / problemă, starea neatinsă"
# reluarea (review r7 P2): același răspuns, deja, FĂRĂ tichet_inchis (nu e un tichet al acestui raport închis între timp)
apel proba_s12b 0 "$R7" | $Q > "$J/i5b_2.out" 2>&1 || pica "I5b: reluarea a picat: $(cat "$J/i5b_2.out")"
grep -q '"tichet": "reparat_intre_timp"' "$J/i5b_2.out" && grep -q '"deja": true' "$J/i5b_2.out" && ! grep -q '"tichet_inchis": true' "$J/i5b_2.out" || pica "I5b: reluarea nu e reparat_intre_timp + deja fără tichet_inchis: $(head -c 600 "$J/i5b_2.out")"
[ "$($Q -c "SELECT count(*) FROM public.tichete WHERE deschis_de = '$UID_P' AND entitate_id::text = '900924'")" = "1" ] || pica "I5b: reluarea a deschis tichet"
log "   ok: reluarea = reparat_intre_timp + deja, fără tichet_inchis"

log "== I5c: reparat (data_rezolvare acum − 90 min), închis din birou acum − 30 min, declarat acum − 60 min pe $R9 / utilajul 900925 → avarie NOUĂ (review r7)"
apel proba_s12c 0 "$R9" | $Q > "$J/i5c.out" 2>&1 || pica "I5c: apelul a picat: $(cat "$J/i5c.out")"
grep -q '"tichet": "nou"' "$J/i5c.out" && ! grep -q 'reparat_intre_timp' "$J/i5c.out" || pica "I5c: avaria declarată după reparație nu a deschis tichet (închiderea administrativă luată drept reparație?): $(head -c 600 "$J/i5c.out")"
[ "$($Q -c "SELECT count(*) FROM public.tichete WHERE deschis_de = '$UID_P' AND entitate_id::text = '900925'")" = "2" ] || pica "I5c: nu sunt exact 2 tichete (cel reparat + cel nou)"
[ "$($Q -c "SELECT stare FROM public.logistica_active WHERE id = 900925")" = "Nefunctional" ] || pica "I5c: utilajul nu e Nefunctional"
log "   ok: tichet nou peste tichetul reparat înainte de declarare (închis administrativ după), utilajul Nefunctional"

log "== I6: necesarul șters din raport (R12) pe $R8"
apel proba_s13 0 "$R8" | $Q > "$J/i6_1.out" 2>&1 || pica "I6: primul apel a picat: $(cat "$J/i6_1.out")"
grep -q '"stare": "noua"' "$J/i6_1.out" || pica "I6: cererea nu a plecat: $(head -c 600 "$J/i6_1.out")"
CER2=$($Q -c "SELECT id FROM public.tichete WHERE deschis_de = '$UID_P' AND subcategorie = 'aprovizionare_santier' AND entitate_id::text = '$R8'")
[ -n "$CER2" ] || pica "I6: cererea lipsește"
$Q -c "UPDATE public.rapoarte_zilnice SET aprovizionare = NULL WHERE id = $R8" >>"$LOG" 2>&1 || pica "I6: golirea necesarului"
apel proba_s14 0 "$R8" | $Q > "$J/i6_2.out" 2>&1 || pica "I6: al doilea apel a picat: $(cat "$J/i6_2.out")"
grep -q '"stare": "golita"' "$J/i6_2.out" || pica "I6: nu e golita: $(head -c 600 "$J/i6_2.out")"
nota_i6(){ $Q -c "SELECT (length(descriere) - length(replace(descriere, 'Necesarul a fost ȘTERS din raportul zilnic', ''))) / length('Necesarul a fost ȘTERS din raportul zilnic') FROM public.tichete WHERE id = $CER2"; }
[ "$(nota_i6)" = "1" ] || pica "I6: nota nu e exact o dată în descriere ($(nota_i6))"
[ "$($Q -c "SELECT (status NOT IN ('rezolvat', 'reparat', 'confirmat', 'inchis', 'respins'))::text FROM public.tichete WHERE id = $CER2")" = "true" ] || pica "I6: cererea a fost închisă"
apel proba_s15 0 "$R8" | $Q > "$J/i6_3.out" 2>&1 || pica "I6: al treilea apel a picat"
grep -q '"stare": "golita"' "$J/i6_3.out" || pica "I6: a doua trecere nu e golita"
[ "$(nota_i6)" = "1" ] || pica "I6: nota s-a dublat ($(nota_i6))"
[ "$($Q -c "SELECT count(*) FROM public.tichete WHERE deschis_de = '$UID_P' AND subcategorie = 'aprovizionare_santier' AND entitate_id::text = '$R8'")" = "1" ] || pica "I6: a apărut o cerere nouă"
log "   ok: golita, cererea rămâne deschisă cu o singură notă, nicio cerere nouă"

# S1 ține RowExclusiveLock pe evidență (INSERT-ul funcției), acordat; pg_locks are câte un rând pe mod, deci se caută modul exact, nu count(*)
tine_row_exclusive(){
  local i
  for i in $(seq 1 40); do
    [ "$($Q -c "SELECT EXISTS (SELECT 1 FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE a.application_name = '$1'
                  AND l.locktype = 'relation' AND l.relation = 'public.raport_zilnic_tichete'::regclass AND l.mode = 'RowExclusiveLock' AND l.granted)::text")" = "true" ] && return 0
    sleep 0.25
  done
  return 1
}
log "== I4: revenirea cât S1 ține fn($R5) deschisă 20 s (rânduri necomise în evidență): LOCK … NOWAIT refuză imediat, obiectele rămân"
( apel proba_s7 20 "$R5" | $Q > "$J/i4_s1.out" 2>&1; echo "rc=$?" >> "$J/i4_s1.out" ) & PS7=$!
tine_row_exclusive proba_s7 || pica "I4: S1 nu a ajuns să țină RowExclusiveLock pe evidență"
log "   S1 ține RowExclusiveLock pe evidență (tranzacție deschisă)"
if run "$R" $VR; then pica "I4: revenirea a trecut cu o scriere în curs"; fi
# refuzul s-a dat cât S1 era încă în tranzacție (nu după ce i-a expirat fereastra)
[ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = 'proba_s7' AND state <> 'idle'")" = "1" ] || pica "I4: S1 nu mai era în tranzacție când a răspuns revenirea (proba nu dovedește nimic)"
grep -q "could not obtain lock" "$LOG" || pica "I4: revenirea nu a refuzat pe lacăt (NOWAIT)"
[ "$(exista)" = "true" ] || pica "I4: revenirea refuzată a șters totuși obiectele"
wait $PS7
grep -q "rc=0" "$J/i4_s1.out" || pica "I4: S1 a picat: $(cat "$J/i4_s1.out")"
$Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version = '$VR'" >>"$LOG" 2>&1
log "   ok: refuz imediat pe lacăt cât S1 era în tranzacție, nimic șters, S1 a comis normal"

log "== revenirea reală cu rânduri în evidență: trebuie să REFUZE (L14), obiectele rămân"
if run "$R" $VR; then pica "revenirea a trecut cu rânduri în evidență"; fi
[ "$(exista)" = "true" ] || pica "revenirea refuzată a șters totuși obiectele"
grep -q "are randuri" "$LOG" || pica "revenirea nu a refuzat pe motivul L14"
$Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version = '$VR'" >>"$LOG" 2>&1
log "   ok: refuz pe „evidenta are randuri”, nimic șters"

log "== ștergerea fixture-ului (verificată), apoi revenirea reală trece"
trap - EXIT
curata || pica "curățenia nu s-a terminat curat: fixture rămas în clonă, revenirea NU se mai încearcă (vezi jurnalul)"
[ "$($Q -c "SELECT count(*) FROM public.raport_zilnic_tichete")" = "0" ] || pica "evidența nu e goală după curățenie (rânduri străine?)"
run "$R" $VR || pica "revenirea finală: cod $?"
[ "$(exista)" = "false" ] || pica "după revenire obiectele există"
$Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM', '$VR')" >>"$LOG" 2>&1 || pica "istoricul migrării nu s-a putut curăța"
[ "$(fixture_ramas)" = "0" ] || pica "au rămas urme ale probei după revenire"
log "TOATE VERIFICARILE TRECUTE (I1 un tichet + o cerere, S2 deja; I2 un tichet + o problemă + o notă, S2 exista; I3 cererea ștearsă = stearsa; I4 revenirea refuză pe lacăt; I5 a doua avarie = al doilea tichet, resalvarea = deja; I5b reparat_intre_timp (și la reluare, fără tichet_inchis); I5c declarat după reparație, înaintea închiderii din birou = tichet nou; I6 golita cu o notă; revenire refuzată cu rânduri, trecută după curățenie; 0 rânduri de probă rămase)"
