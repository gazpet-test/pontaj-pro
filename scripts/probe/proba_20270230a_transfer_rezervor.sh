#!/usr/bin/env bash
# Proba pentru 20270230a (transferul de motorină între rezervoare: registru + contor + 2 RPC-uri + v_rezervor_consistenta), DOAR pe clona locală
# (system_id verificat). Date inventate: rezervoarele 900951–900955 („PROBA-A156-…”), o alimentare de probă; identitățile = un cont owner și un
# cont fără drept de Logistică, citite din clonă (nu se creează conturi). NICIODATĂ pe producție.
# 1. preflight: un trigger pe logistica_rezervoare → livrarea refuză (10), nimic schimbat;
# 2. aplicarea reală prin runner (0); md5 al definiției noi a view-ului = bf310f940c0606be43ab5baac45355c6 (calculat pe PG 17.5 local);
# 3. cazuri ca utilizator real (rolul authenticated + JWT): transfer, retrimitere (aceeași cheie), CHEIE_ALTA, STOC_INSUFICIENT / cu motiv,
#    stoc NECUNOSCUT, anulare, a doua anulare, cont fără drept, anon, scriere directă, view-ul de consistență pe rezervoarele de probă;
# 4. concurență (sesiuni reale ținute deschise de o POARTĂ a orchestratorului până după observații, bariere pe pg_stat_activity cu PID-ul care
#    blochează, wait pe PID): (a) rezervor ținut de altă tranzacție → REZERVOR_OCUPAT imediat; (b) aceeași cheie în paralel → a doua AȘTEAPTĂ
#    advisory-ul cheii și primește rândul primei (deja); (c) chei diferite → a doua așteaptă contorul (fără să țină vreun rezervor), apoi trece,
#    numere consecutive; (d) problema 1 din specificație: reatribuirea unei alimentări (trigger-ul vechi blochează 900952 apoi 900951) vs
#    transferul — transferul refuză imediat, nimeni nu face deadlock; invers, alimentarea așteaptă transferul; (e) două anulări pe transferuri
#    diferite cu aceeași cheie → a doua așteaptă advisory-ul cheii fără rezervoare și primește PT409 CHEIE_ALTA (nu 23505);
# 5. revenirea REFUZATĂ cât există transferuri (L14), apoi revenire → reaplicare → revenire; la final obiectele scoase, istoricul și fixture-ul curățate.
# Utilizare: scripts/probe/proba_20270230a_transfer_rezervor.sh <dir_jurnal>  (din rădăcina repo-ului; clona = 127.0.0.1:5434; psql în PATH)
set -u
J=${1:?dir jurnal}; mkdir -p "$J"; LOG="$J/proba_20270230a.log"; : > "$LOG"
unset PGPASSWORD; export PGCLIENTENCODING=UTF8
SIST=7707778163907470425; H=127.0.0.1; P=5434
Q="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
N=20270230a_logistica_transfer_rezervor
M=supabase/migrations/$N.sql; R=supabase/revenire/${N}_ROLLBACK.sql
MD5_VECHI=5c058f5aa1417af9a3b500279151b7c0; MD5_NOU=bf310f940c0606be43ab5baac45355c6
AZI="(now() AT TIME ZONE 'Europe/Bucharest')::date"
log(){ echo "[$(date +%H:%M:%S.%N | cut -c1-12)] $*" | tee -a "$LOG"; }
are(){ $Q -c "SELECT (to_regclass('public.logistica_transferuri_rezervor') IS NOT NULL)::int + (to_regclass('public.logistica_transferuri_rezervor_contor') IS NOT NULL)::int + (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn_logistica_transfer_rezervor%')"; }
md5v(){ $Q -c "SELECT md5(pg_get_viewdef('public.v_rezervor_consistenta'::regclass, true))"; }
stoc(){ $Q -c "SELECT coalesce(stoc_curent_litri::text, 'NULL') FROM logistica_rezervoare WHERE id = $1"; }
run(){ bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem $SIST \
    --tinta-host $H --tinta-port $P --user postgres >>"$LOG" 2>&1; echo $?; }
curata(){ $Q >>"$LOG" 2>&1 <<SQL
BEGIN;
DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270230100000','20270230100001');
DELETE FROM logistica_alimentari WHERE observatii = 'PROBA-A156';
DO \$c\$ BEGIN IF to_regclass('public.logistica_transferuri_rezervor') IS NOT NULL THEN
  DELETE FROM public.logistica_transferuri_rezervor WHERE rezervor_sursa_id BETWEEN 900951 AND 900955 OR rezervor_destinatie_id BETWEEN 900951 AND 900955;
END IF; END \$c\$;
DELETE FROM logistica_rezervoare WHERE id BETWEEN 900951 AND 900955;
DROP TRIGGER IF EXISTS t_proba_a156 ON logistica_rezervoare;
DROP FUNCTION IF EXISTS public.t_proba_a156();
COMMIT;
SQL
}
# la orice pică: revenire (dacă e aplicată și fără alte transferuri) + curățenie, ca clona să rămână ca înainte
pica(){ log "PICAT: $*"; [ -n "${PP:-}" ] && poarta_deschide; wait; curata; if [ "$(are)" = 4 ]; then $Q -c "DELETE FROM public.logistica_transferuri_rezervor_contor WHERE NOT EXISTS (SELECT 1 FROM public.logistica_transferuri_rezervor)" >>"$LOG" 2>&1; run $R 20270230100001 >/dev/null; fi
  $Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270230100000','20270230100001')" >>"$LOG" 2>&1; log "clona curatata dupa esec (obiecte=$(are), view=$(md5v))"; exit 1; }
# un apel ca utilizatorul aplicației (rolul + JWT, ca PostgREST); tipărește „R <jsonb>” sau „E <sqlstate> <mesaj>”
ca(){ local rol=authenticated; [ "$1" = anon ] && rol=anon
  $Q -c "DO \$x\$ DECLARE r jsonb; BEGIN SET LOCAL ROLE $rol; PERFORM set_config('request.jwt.claim.sub', '${1#anon}', true);
    PERFORM set_config('request.jwt.claims', '{\"sub\":\"${1#anon}\",\"role\":\"$rol\"}', true); r := $2; RAISE NOTICE 'R %', r;
    EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'E % %', SQLSTATE, SQLERRM; END \$x\$" 2>&1 | sed -n 's/.*NOTICE: *//p'; }
dir(){ local rol=authenticated; [ "$1" = anon ] && rol=anon
  $Q -c "DO \$x\$ BEGIN SET LOCAL ROLE $rol; PERFORM set_config('request.jwt.claim.sub', '${1#anon}', true); $2; RAISE NOTICE 'OK';
    EXCEPTION WHEN OTHERS THEN RAISE NOTICE '%', SQLSTATE; END \$x\$" 2>&1 | sed -n 's/.*NOTICE: *//p'; }
tr_(){ echo "public.fn_logistica_transfer_rezervor('$1'::uuid, $2, $3, $4, ${5:-$AZI}, ${6:-NULL}, ${7:-NULL})"; }
an_(){ echo "public.fn_logistica_transfer_rezervor_anuleaza($1, '$2'::uuid, '$3')"; }
chk(){ case "$2" in $3) log "   $1: ${2:0:160}";; *) pica "$1: asteptat $3, primit $2";; esac; }
uuid(){ $Q -c "SELECT gen_random_uuid()"; }
# bariera: așteaptă (max 10 s) până când sesiunea $1 apare în pg_stat_activity cu condiția $2
bariera(){ local t=0; until [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = '$1' AND ($2)")" = 1 ]; do sleep 0.1; t=$((t+1)); [ $t -gt 100 ] && return 1; done; return 0; }
# r2 (Jakarinos P2): fără ferestre de timp. POARTA: o sesiune a orchestratorului ține lock-ul consultativ $POARTA; sesiunile „ținute” îl cer în
# tranzacția lor (după operația de probat), deci rămân deschise cât timp orchestratorul observă (așteptări, PID-ul care blochează, lock-uri);
# poarta_deschide le eliberează explicit. Timeout-ul barierei rămâne doar ca protecție a probei.
POARTA=7302301; PP=
poarta_inchide(){ ( PGAPPNAME=pr_poarta $Q -c "SELECT pg_advisory_lock($POARTA)" -c "SELECT pg_sleep(600)" >/dev/null 2>&1 ) & PP=$!
  bariera pr_poarta "query LIKE '%pg_sleep%'" || pica "poarta nu s-a inchis"; }
poarta_deschide(){ $Q -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'pr_poarta'" >/dev/null 2>&1; [ -n "$PP" ] && wait $PP 2>/dev/null; PP=; }
# sesiunea $1 a ajuns la poartă (așteaptă advisory-ul porții, blocată EXACT de sesiunea porții)
tinut(){ bariera "$1" "wait_event_type = 'Lock' AND wait_event = 'advisory' AND pg_blocking_pids(pid) = ARRAY[(SELECT p.pid FROM pg_stat_activity p WHERE p.application_name = 'pr_poarta')]"; }
# sesiunea $1 așteaptă ($3), blocată de sesiunea $2 (PID-ul care blochează, nu orice așteptare)
blocat_de(){ bariera "$1" "($3) AND (SELECT p.pid FROM pg_stat_activity p WHERE p.application_name = '$2') = ANY (pg_blocking_pids(pid))"; }
# sesiunea $1 nu ține niciun lock de rând / scriere pe rezervoare (FOR UPDATE lasă cel puțin RowShareLock pe tabelă)
fara_rezervoare(){ [ "$($Q -c "SELECT count(*) FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE a.application_name = '$1' AND l.granted AND l.locktype = 'relation' AND l.relation = 'public.logistica_rezervoare'::regclass AND l.mode <> 'AccessShareLock'")" = 0 ]; }

[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || { log "PICAT: nu e clona"; exit 1; }
[ "$(are)" = 0 ] && [ "$(md5v)" = "$MD5_VECHI" ] && [ "$($Q -c "SELECT count(*) FROM logistica_rezervoare WHERE id BETWEEN 900951 AND 900955")" = 0 ] || { log "PICAT: clona nu e curata / view-ul nu e cel revizuit"; exit 1; }
OWNER=$($Q -c "SELECT id FROM profiles WHERE is_owner ORDER BY id LIMIT 1")
FARA=$($Q -c "SELECT p.id FROM profiles p WHERE p.is_owner IS NOT TRUE AND NOT EXISTS (SELECT 1 FROM user_module_access u WHERE u.profile_id = p.id AND u.module IN ('logistica', 'logistica.active') AND u.access_level IN ('admin', 'editor')) ORDER BY p.id LIMIT 1")
ACTIV=$($Q -c "SELECT min(id) FROM logistica_active WHERE coalesce(vandut, false) = false")
[ -n "$OWNER" ] && [ -n "$FARA" ] && [ -n "$ACTIV" ] || { log "PICAT: lipsesc identitățile / utilajul de probă"; exit 1; }
$Q >>"$LOG" 2>&1 <<'SQL'
INSERT INTO logistica_rezervoare (id, nume, capacitate_litri, stoc_curent_litri, activ, tip) VALUES
  (900951, 'PROBA-A156-SURSA', 10000, 1000, true, 'rezervor_propriu'), (900952, 'PROBA-A156-DEST', 10000, -500, true, 'rezervor_propriu'),
  (900953, 'PROBA-A156-NECUNOSCUT', 5000, NULL, true, 'rezervor_propriu'),
  (900954, 'PROBA-A156-ALT-1', 5000, 100, true, 'rezervor_propriu'), (900955, 'PROBA-A156-ALT-2', 5000, 100, true, 'rezervor_propriu');
SQL

log "1. preflight: trigger pe logistica_rezervoare"
$Q -c "CREATE FUNCTION public.t_proba_a156() RETURNS trigger LANGUAGE plpgsql AS \$f\$ BEGIN RETURN NEW; END \$f\$; CREATE TRIGGER t_proba_a156 BEFORE UPDATE ON logistica_rezervoare FOR EACH ROW EXECUTE FUNCTION public.t_proba_a156();" >>"$LOG" 2>&1
rc=$(run $M 20270230100000); [ "$rc" = 10 ] && [ "$(are)" = 0 ] && [ "$(md5v)" = "$MD5_VECHI" ] || pica "preflight trigger: rc=$rc"
grep -q 'logistica_rezervoare are trigger-e nerevizuite' "$LOG" || pica "mesajul preflight lipseste"
$Q -c "DROP TRIGGER t_proba_a156 ON logistica_rezervoare; DROP FUNCTION public.t_proba_a156();" >>"$LOG" 2>&1

log "2. aplicarea"; rc=$(run $M 20270230100000); [ "$rc" = 0 ] && [ "$(are)" = 4 ] || pica "aplicare rc=$rc"
[ "$(md5v)" = "$MD5_NOU" ] || pica "md5 al definitiei noi: $(md5v) (asteptat $MD5_NOU; daca difera, se corecteaza constanta din revenire)"
log "   view nou: md5 $MD5_NOU"

log "3. cazuri (owner = $OWNER, fara drept = $FARA)"
K1=$(uuid)
# tiparele de mai jos sunt glob-uri (case); jsonb ordonează cheile după lungime: "id", "ok", "deja", …
chk "transfer 300.5 L" "$(ca $OWNER "$(tr_ $K1 900951 900952 300.5)")" "R *\"ok\": true*\"deja\": false*"
[ "$(stoc 900951)" = 699.50 ] && [ "$(stoc 900952)" = -199.50 ] || pica "stocuri dupa transfer: $(stoc 900951) / $(stoc 900952)"
chk "retrimitere (aceeasi cheie)" "$(ca $OWNER "$(tr_ $K1 900951 900952 300.5)")" "R *\"deja\": true*"
chk "aceeasi cheie, alta cantitate" "$(ca $OWNER "$(tr_ $K1 900951 900952 301)")" "E PT409 CHEIE_ALTA"
[ "$(stoc 900951)" = 699.50 ] || pica "retrimiterea a miscat stocul"
chk "stoc insuficient fara motiv" "$(ca $OWNER "$(tr_ "$(uuid)" 900952 900951 10)")" "E PT409 STOC_INSUFICIENT"
chk "stoc necunoscut fara motiv" "$(ca $OWNER "$(tr_ "$(uuid)" 900953 900951 10)")" "E PT409 STOC_NECUNOSCUT"
chk "stoc insuficient cu motiv" "$(ca $OWNER "$(tr_ "$(uuid)" 900952 900951 10 "$AZI" NULL "'masurat cu ruleta'")")" "R *\"ok\": true*"
[ "$(stoc 900952)" = -209.50 ] && [ "$(stoc 900951)" = 709.50 ] || pica "stocuri dupa transferul cu motiv: $(stoc 900952) / $(stoc 900951)"
chk "cont fara drept" "$(ca $FARA "$(tr_ "$(uuid)" 900951 900952 1)")" "E 42501 *"
chk "anon" "$(ca anon "$(tr_ "$(uuid)" 900951 900952 1)")" "E 42501 *"
chk "insert direct (authenticated)" "$(dir $OWNER "INSERT INTO public.logistica_transferuri_rezervor (cheie) VALUES (gen_random_uuid())")" 42501
chk "update direct (authenticated)" "$(dir $OWNER "UPDATE public.logistica_transferuri_rezervor SET observatii = 'x'")" 42501
chk "contorul (authenticated)" "$(dir $OWNER "PERFORM 1 FROM public.logistica_transferuri_rezervor_contor")" 42501
ID1=$($Q -c "SELECT id FROM public.logistica_transferuri_rezervor WHERE cheie = '$K1'")
KA=$(uuid)
chk "anulare" "$(ca $OWNER "$(an_ $ID1 $KA 'proba anulare')")" "R *\"ok\": true*"
[ "$(stoc 900951)" = 1010.00 ] && [ "$(stoc 900952)" = -510.00 ] || pica "stocuri dupa anulare: $(stoc 900951) / $(stoc 900952)"
chk "anulare retrimisa" "$(ca $OWNER "$(an_ $ID1 $KA 'proba anulare')")" "R *\"deja\": true*"
chk "a doua anulare" "$(ca $OWNER "$(an_ $ID1 "$(uuid)" 'a doua')")" "E PT409 DEJA_ANULAT"
D=$($Q -c "SELECT delta_calc::text || '/' || delta_neexplicat_baseline::text FROM v_rezervor_consistenta WHERE id = 900951")
[ "$D" = "10.00/1000.00" ] || pica "view 900951: $D (asteptat 10.00/1000.00: doar transferul neanulat de 10 L intrat)"
log "   view: 900951 delta_calc / baseline = $D"

log "4a. rezervor tinut de alta tranzactie → REZERVOR_OCUPAT imediat (NOWAIT)"
poarta_inchide
( PGAPPNAME=pr_a1 $Q -c "BEGIN" -c "SELECT 1 FROM logistica_rezervoare WHERE id = 900952 FOR UPDATE" -c "SELECT pg_advisory_xact_lock($POARTA)" -c "COMMIT" >>"$LOG" 2>&1; echo $? > "$J/a1.rc" ) & P1=$!
tinut pr_a1 || pica "a1 nu a ajuns la poarta"
T0=$(date +%s%N); A=$(ca $OWNER "$(tr_ "$(uuid)" 900951 900952 1)"); T1=$(date +%s%N)
poarta_deschide; wait $P1; [ "$(cat "$J/a1.rc")" = 0 ] || pica "a1 a picat"
chk "transfer pe rezervor ocupat" "$A" "E PT409 REZERVOR_OCUPAT"
[ $(( (T1 - T0) / 1000000 )) -lt 2000 ] || pica "refuzul nu a fost imediat: $(( (T1 - T0) / 1000000 )) ms"
log "   refuz in $(( (T1 - T0) / 1000000 )) ms, fara asteptare (a1 era tinut la poarta tot timpul)"

log "4b. aceeasi cheie in paralel → a doua asteapta advisory-ul cheii (blocata de prima) si primeste rândul primei"
KB=$(uuid); CALL="SELECT $(tr_ $KB 900951 900952 2)"
poarta_inchide
( PGAPPNAME=pr_b1 $Q -c "BEGIN" -c "SET LOCAL ROLE authenticated" -c "SELECT set_config('request.jwt.claim.sub', '$OWNER', true)" -c "$CALL" -c "RESET ROLE" -c "SELECT pg_advisory_xact_lock($POARTA)" -c "COMMIT" > "$J/b1.out" 2>&1; echo $? > "$J/b1.rc" ) & P1=$!
tinut pr_b1 || pica "b1 nu a ajuns la poarta"
( PGAPPNAME=pr_b2 $Q -c "BEGIN" -c "SET LOCAL ROLE authenticated" -c "SELECT set_config('request.jwt.claim.sub', '$OWNER', true)" -c "$CALL" -c "COMMIT" > "$J/b2.out" 2>&1; echo $? > "$J/b2.rc" ) & P2=$!
blocat_de pr_b2 pr_b1 "wait_event = 'advisory'" || pica "b2 nu asteapta advisory-ul cheii tinut de b1"
fara_rezervoare pr_b2 || pica "b2 asteapta tinand lock pe rezervoare"
log "   b2 asteapta advisory-ul cheii, blocat de b1, fara lock pe rezervoare"
poarta_deschide; wait $P1; wait $P2; [ "$(cat "$J/b1.rc")" = 0 ] && [ "$(cat "$J/b2.rc")" = 0 ] || pica "b1/b2 au picat: $(cat "$J/b1.out" "$J/b2.out")"
grep -q '"deja": false' "$J/b1.out" && grep -q '"deja": true' "$J/b2.out" || pica "b: $(cat "$J/b1.out" "$J/b2.out")"
[ "$($Q -c "SELECT count(*) FROM public.logistica_transferuri_rezervor WHERE cheie = '$KB'")" = 1 ] || pica "b: mai multe randuri pe aceeasi cheie"
log "   un singur rand; b2 a primit rezultatul primei (deja)"

log "4c. chei diferite in paralel → a doua asteapta contorul (blocata de prima, fara rezervor tinut), apoi trece"
C1="SELECT $(tr_ "$(uuid)" 900951 900952 3)"; C2="SELECT $(tr_ "$(uuid)" 900951 900952 4)"
poarta_inchide
( PGAPPNAME=pr_c1 $Q -c "BEGIN" -c "SET LOCAL ROLE authenticated" -c "SELECT set_config('request.jwt.claim.sub', '$OWNER', true)" -c "$C1" -c "RESET ROLE" -c "SELECT pg_advisory_xact_lock($POARTA)" -c "COMMIT" > "$J/c1.out" 2>&1; echo $? > "$J/c1.rc" ) & P1=$!
tinut pr_c1 || pica "c1 nu a ajuns la poarta"
( PGAPPNAME=pr_c2 $Q -c "BEGIN" -c "SET LOCAL ROLE authenticated" -c "SELECT set_config('request.jwt.claim.sub', '$OWNER', true)" -c "$C2" -c "COMMIT" > "$J/c2.out" 2>&1; echo $? > "$J/c2.rc" ) & P2=$!
blocat_de pr_c2 pr_c1 "wait_event_type = 'Lock'" || pica "c2 nu asteapta tranzactia c1"
fara_rezervoare pr_c2 || pica "c2 asteapta tinand lock pe rezervoare"
log "   c2 asteapta (blocat de c1), fara lock pe rezervoare; c1 inca deschisa"
poarta_deschide; wait $P1; wait $P2; [ "$(cat "$J/c1.rc")" = 0 ] && [ "$(cat "$J/c2.rc")" = 0 ] || pica "c1/c2 au picat: $(cat "$J/c1.out" "$J/c2.out")"
grep -q '"ok": true' "$J/c1.out" && grep -q '"ok": true' "$J/c2.out" || pica "c: $(cat "$J/c1.out" "$J/c2.out")"
S=$($Q -c "SELECT string_agg(secventa::text, ',' ORDER BY secventa) FROM (SELECT secventa FROM public.logistica_transferuri_rezervor WHERE an = extract(year FROM $AZI)::int ORDER BY secventa DESC LIMIT 2) x")
case "$S" in *,*) a=${S%,*}; b=${S#*,}; [ $((b - a)) = 1 ] || pica "numere neconsecutive: $S";; *) pica "numere: $S";; esac
log "   ambele comise, numere consecutive ($S)"

log "4d. problema 1: trigger-ul vechi (reatribuire alimentare 900952 → 900951) vs transferul 900951 → 900952"
$Q -c "INSERT INTO logistica_alimentari (active_id, data_alimentare, cantitate_litri, rezervor_id, observatii) VALUES ($ACTIV, $AZI, 5, 900952, 'PROBA-A156')" >>"$LOG" 2>&1 || pica "alimentarea de proba"
AL=$($Q -c "SELECT id FROM logistica_alimentari WHERE observatii = 'PROBA-A156'")
# (i) trigger-ul întâi: ține 900952 apoi 900951, oprit la poartă; transferul (900951, 900952 NOWAIT) refuză imediat; trigger-ul comite după poartă
poarta_inchide
( PGAPPNAME=pr_d1 $Q -c "BEGIN" -c "UPDATE logistica_alimentari SET rezervor_id = 900951 WHERE id = $AL" -c "SELECT pg_advisory_xact_lock($POARTA)" -c "COMMIT" > "$J/d1.out" 2>&1; echo $? > "$J/d1.rc" ) & P1=$!
tinut pr_d1 || pica "d1 nu a ajuns la poarta"
A=$(ca $OWNER "$(tr_ "$(uuid)" 900951 900952 1)")
poarta_deschide; wait $P1; [ "$(cat "$J/d1.rc")" = 0 ] && ! grep -q deadlock "$J/d1.out" || pica "d1 a picat: $(cat "$J/d1.out")"
chk "(i) transfer cat trigger-ul tine rezervoarele" "$A" "E PT409 REZERVOR_OCUPAT"
# (ii) transferul întâi (oprit la poartă): reatribuirea înapoi (900951 → 900952) AȘTEAPTĂ transferul, apoi trece; fără deadlock
D2="SELECT $(tr_ "$(uuid)" 900951 900952 1)"
poarta_inchide
( PGAPPNAME=pr_d2 $Q -c "BEGIN" -c "SET LOCAL ROLE authenticated" -c "SELECT set_config('request.jwt.claim.sub', '$OWNER', true)" -c "$D2" -c "RESET ROLE" -c "SELECT pg_advisory_xact_lock($POARTA)" -c "COMMIT" > "$J/d2.out" 2>&1; echo $? > "$J/d2.rc" ) & P1=$!
tinut pr_d2 || pica "d2 nu a ajuns la poarta"
( PGAPPNAME=pr_d3 $Q -c "UPDATE logistica_alimentari SET rezervor_id = 900952 WHERE id = $AL" > "$J/d3.out" 2>&1; echo $? > "$J/d3.rc" ) & P2=$!
blocat_de pr_d3 pr_d2 "wait_event_type = 'Lock'" || pica "trigger-ul nu asteapta transferul d2"; log "   (ii) trigger-ul asteapta transferul (blocat de d2)"
poarta_deschide; wait $P1; wait $P2; [ "$(cat "$J/d2.rc")" = 0 ] && [ "$(cat "$J/d3.rc")" = 0 ] && ! grep -q deadlock "$J/d2.out" "$J/d3.out" || pica "d2/d3: $(cat "$J/d2.out" "$J/d3.out")"
log "   (ii) transferul comis, apoi reatribuirea; fara deadlock"
$Q -c "DELETE FROM logistica_alimentari WHERE id = $AL" >>"$LOG" 2>&1

log "4e. doua anulari pe transferuri DIFERITE (rezervoare disjuncte) cu aceeasi cheie → a doua asteapta advisory-ul cheii, fara rezervoare; apoi CHEIE_ALTA"
RE1=$(ca $OWNER "$(tr_ "$(uuid)" 900951 900952 5)"); RE2=$(ca $OWNER "$(tr_ "$(uuid)" 900954 900955 5)")
case "$RE1$RE2" in *'"ok": true'*'"ok": true'*) ;; *) pica "transferurile pentru 4e: $RE1 / $RE2";; esac
IE1=$(echo "$RE1" | sed -n 's/.*"id": \([0-9]*\).*/\1/p'); IE2=$(echo "$RE2" | sed -n 's/.*"id": \([0-9]*\).*/\1/p')
KE=$(uuid)
poarta_inchide
( PGAPPNAME=pr_e1 $Q -c "BEGIN" -c "SET LOCAL ROLE authenticated" -c "SELECT set_config('request.jwt.claim.sub', '$OWNER', true)" -c "SELECT $(an_ $IE1 $KE 'proba 4e')" -c "RESET ROLE" -c "SELECT pg_advisory_xact_lock($POARTA)" -c "COMMIT" > "$J/e1.out" 2>&1; echo $? > "$J/e1.rc" ) & P1=$!
tinut pr_e1 || pica "e1 nu a ajuns la poarta"
( PGAPPNAME=pr_e2 $Q -v VERBOSITY=verbose -c "BEGIN" -c "SET LOCAL ROLE authenticated" -c "SELECT set_config('request.jwt.claim.sub', '$OWNER', true)" -c "SELECT $(an_ $IE2 $KE 'proba 4e')" -c "COMMIT" > "$J/e2.out" 2>&1; echo $? > "$J/e2.rc" ) & P2=$!
blocat_de pr_e2 pr_e1 "wait_event = 'advisory'" || pica "e2 nu asteapta advisory-ul cheii anularii tinut de e1"
fara_rezervoare pr_e2 || pica "e2 asteapta tinand lock pe rezervoare"
log "   e2 asteapta advisory-ul cheii anularii (blocat de e1), fara lock pe rezervoare"
poarta_deschide; wait $P1; wait $P2
[ "$(cat "$J/e1.rc")" = 0 ] && grep -q '"ok": true' "$J/e1.out" || pica "e1: $(cat "$J/e1.out")"
grep -q 'PT409' "$J/e2.out" && grep -q 'CHEIE_ALTA' "$J/e2.out" && ! grep -q '23505' "$J/e2.out" || pica "e2 (asteptat PT409 CHEIE_ALTA, nu 23505): $(cat "$J/e2.out")"
[ "$($Q -c "SELECT (anulat_la IS NULL)::text FROM public.logistica_transferuri_rezervor WHERE id = $IE2")" = true ] || pica "e2 a anulat totusi transferul"
log "   e1 anulat; e2 refuzat controlat PT409 CHEIE_ALTA (nu 23505), transferul lui ramane activ"

log "5. revenire (refuzata cu transferuri) / revenire / reaplicare / revenire"
rc=$(run $R 20270230100001); [ "$rc" = 10 ] && [ "$(are)" = 4 ] || pica "revenirea cu transferuri trebuia refuzata: rc=$rc"
grep -q 'stocurile au fost miscate prin ele' "$LOG" || pica "mesajul garzii de revenire lipseste"
$Q -c "DELETE FROM public.logistica_transferuri_rezervor; DELETE FROM public.logistica_transferuri_rezervor_contor;" >>"$LOG" 2>&1
rc=$(run $R 20270230100001); [ "$rc" = 0 ] && [ "$(are)" = 0 ] && [ "$(md5v)" = "$MD5_VECHI" ] || pica "revenire rc=$rc view=$(md5v)"
$Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270230100000','20270230100001')"
rc=$(run $M 20270230100000); [ "$rc" = 0 ] && [ "$(are)" = 4 ] && [ "$(md5v)" = "$MD5_NOU" ] || pica "reaplicare rc=$rc"
rc=$(run $R 20270230100001); [ "$rc" = 0 ] && [ "$(are)" = 0 ] && [ "$(md5v)" = "$MD5_VECHI" ] || pica "revenire 2 rc=$rc"
curata
log "PROBA VERDE (clona curata: obiecte=$(are), view=$(md5v), fixture=$($Q -c "SELECT count(*) FROM logistica_rezervoare WHERE id BETWEEN 900951 AND 900955"), istoric=$($Q -c "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version LIKE '2027023010000%'"))"
