#!/usr/bin/env bash
# Proba pe CLONA pentru 20270312a (Chat Web Gazpet, baza de date), prin runner-ul REAL (scripts/livrare_migrare.sh). DOAR pe clona locala:
# CHAT312A_CLONA=da obligatoriu; system_identifier dat ca argument si verificat INAINTE de orice scriere si de armarea curatarii. Clona e
# folosita EXCLUSIV de proba cat ruleaza (nicio alta sesiune nu scrie in chat / auth / storage); proba nu se bazeaza pe asta pentru stergeri.
# Ruleaza din radacina repo-ului, ca postgres.
#   P. pre-verificari (nimic scris): clona corecta, drepturile lui postgres cu care proba scrie si curata (auth.users SELECT / INSERT /
#      DELETE, profiles, grupuri, membri, istoricul runner-ului; lipsa = mesaj clar, iesire 1), migrarea neaplicata, istoricul runner-ului
#      fara 20270312*; un identificator unic al
#      rularii RUN (6 hex) intra in id-urile conturilor (c312a000-0000-4000-8002-<RUN>xxxxxx), in e-mailuri, in numele si descrierea
#      grupurilor si in numele aplicatiei sesiunilor; zero urme cu RUN; abia apoi se armeaza curatarea;
#   0. starea de azi: crearea veche a unui grup (insert direct + RETURNING) pica deja pentru un cont care nu e owner (tranzactie anulata);
#   1. aplicare -> testul SQL (esec=0) -> a doua aplicare refuzata (11) -> revenire, verificata (cod 0 + starea de pornire) -> abia apoi
#      curatarea istoricului runner-ului (ca in scripts/probe/proba_2027*.sh) -> reaplicare -> testul SQL;
#   2. concurenta reala (doua sesiuni psql, bariera pe marcaje \warn), migrarea aplicata, fixture SINTETIC comis (conturi + 2 grupuri):
#      2a. plafonul de 200: grup cu 199 de membri; A adauga si tine; B adauga -> refuzat IMEDIAT (55P03 CHAT_MEMBRI_OCUPAT); A comite;
#          B reincearca -> PT400 (plafonul); raman exact 200;
#      2b. promovari: grup cu 1 admin; A promoveaza X si tine; B promoveaza Y -> 55P03 imediat (randul Y eliberat); A promoveaza si Y in
#          aceeasi tranzactie -> reuseste (fara ciclu); A comite; o noua promovare -> plafonul de 3 admini de azi (P0001); exact 3 admini;
#      2c. upsert (ciclul rand <-> lacat pe adaugare): A tine randul lui X (UPDATE fara schimbare); B face upsert pe X si ASTEAPTA randul
#          (wait_event transactionid) tinand lacatul membrilor; A adauga Y -> 55P03 imediat (nu asteapta lacatul); A anuleaza; B termina;
#      2d. fn_chat_creeaza vs stergere de conturi: S sterge contul V si tine; C creeaza un grup cu V -> 55P03 in < 5 s (lock_timeout-ul
#          functiei, nu al sesiunii C, care e 20 s); S sterge si creatorul U FARA asteptare (ciclul vechi); S anuleaza;
#   3. curatarea (aceeasi functie si la eroare / intrerupere): opreste si asteapta sesiunile proprii (PID-uri locale; backend-urile cu numele
#      aplicatiei care contine RUN, in aceasta baza), sterge DOAR randurile cu RUN (grupuri: id-urile intoarse SI numele + descrierea cu RUN;
#      conturi / profiluri: id-urile generate SI e-mailul cu RUN), revine daca migrarea e aplicata si sterge istoricul DOAR dupa o revenire
#      verificata (cod 0, functia disparuta, starea de pornire). Revenire picata = istoricul ramane, iesire 3, starea ramasa in jurnal.
# Starea comparata = supabase/tests/20270312a_chat_web_stare.sql (perimetrul exact e in antetul lui; fiecare categorie are o schimbare
# prinsa in proba locala t4) + zero urme cu RUN. NU intra: valorile secventelor (pot ramane avansate); clona identica octet cu octet = refacuta
# din snapshot.
# Reaplicarea dupa o revenire pe PRODUCTIE: runner-ul refuza versiunea deja inregistrata (11) -> versiune noua, decizie separata.
# Utilizare: CHAT312A_CLONA=da supabase/tests/20270312a_chat_web_clona.sh <dir_jurnal> <system_identifier> [host] [port]
# Iesire: 0 = PROBA VERDE; 1 = proba picata, clona la loc; 3 = clona NU e la loc (vezi jurnalul).
# Codul de iesire e scris si in jurnal, pe ultima linie ("... [iesire N]"), pe orice cale (argumente, pre-verificari, picare, verde,
# intrerupere). Singura exceptie: fara un dosar de jurnal utilizabil (argumentul lipsa / nu se poate scrie) nu exista jurnal - atunci
# mesajul, cu acelasi marcaj "[iesire 1]", apare DOAR la consola (stderr).
set -u
J=${1:-}; SIST=${2:-}; H=${3:-127.0.0.1}; P=${4:-5434}
[ -n "$J" ] || { echo "PICAT: lipseste <dir_jurnal> (fara jurnal: mesaj doar la consola) [iesire 1]" >&2; exit 1; }
{ mkdir -p "$J" && LOG="$J/proba_20270312a.log" && : > "$LOG"; } 2>/dev/null \
  || { echo "PICAT: dosarul de jurnal '$J' nu se poate scrie (fara jurnal: mesaj doar la consola) [iesire 1]" >&2; exit 1; }
log(){ echo "[$(date +%H:%M:%S)] $*" | tee -a "$LOG"; }
# iesirea: ultima linie a jurnalului poarta codul (0 = verde, 1 = picat cu clona la loc, 3 = clona NU e la loc)
iesi(){ local c=$1; shift; log "$* [iesire $c]"; exit "$c"; }
[ "${CHAT312A_CLONA:-}" = da ] || iesi 1 "PICAT: seteaza CHAT312A_CLONA=da (doar pe clona) - nimic atins"
[[ "$SIST" =~ ^[0-9]+$ ]] || iesi 1 "PICAT: lipseste sau nu e numeric <system_identifier> al clonei - nimic atins"
[[ "$P" =~ ^[0-9]+$ ]] || iesi 1 "PICAT: portul '$P' nu e numeric - nimic atins"
unset PGPASSWORD; export PGCLIENTENCODING=UTF8
Q="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
M=supabase/migrations/20270312a_chat_web_baza.sql; R=supabase/revenire/20270312a_chat_web_baza_ROLLBACK.sql; T=supabase/tests/20270312a_chat_web.test.sql
F_STARE=supabase/tests/20270312a_chat_web_stare.sql
VM=20270312100000; VR=20270312100001
# runner-ul: codul lui intra in jurnal (vizibil la orice pas), apoi e intors apelantului
run(){ bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem "$SIST" \
    --tinta-host "$H" --tinta-port "$P" --user postgres >>"$LOG" 2>&1; local rc=$?
  echo "[runner ${1##*/} v$2 -> cod $rc]" >> "$LOG"; echo $rc; }
istoric(){ $Q -c "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')"; }
aplicata(){ $Q -c "SELECT (to_regprocedure('public.fn_chat_creeaza(text,text,text,uuid[])') IS NOT NULL)::text"; }
stare(){ $Q -f "$F_STARE"; }
# testul SQL: ON_ERROR_STOP 1 (codul de iesire pastrat), verdictul din ultima linie
testsql(){ psql -X -q -v ON_ERROR_STOP=1 -h "$H" -p "$P" -U postgres -d postgres -c "SET clona.da = 'da'" -f "$T" > "$J/test_$1.out" 2>&1; local rc=$?
  grep -E 'NOTICE:  NU ' "$J/test_$1.out" >> "$LOG"; grep -E 'TEST 20270312a: verificari=' "$J/test_$1.out" | tail -1 >> "$LOG"
  [ $rc -eq 0 ] && grep -qE 'TEST 20270312a: verificari=[0-9]+ esec=0' "$J/test_$1.out"; }

# ---------- P. pre-verificari: NIMIC scris, curatarea inca nearmata ----------
[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || iesi 1 "PICAT: nu e clona ceruta ($SIST) - nimic atins"
# drepturile cu care proba scrie si curata ca postgres (fixture-ul sintetic: conturi, profiluri, grupuri, membri; curatarea istoricului runner-ului).
# Pe productie postgres le are; pe o clona pot lipsi (auth.users e al altui rol). Fiecare drept verificat SEPARAT (o lista in
# has_table_privilege = oricare dintre ele); interogarea picata = refuz, nu "fara lipsuri".
LIPSA=$($Q -c "SELECT coalesce(string_agg(x.t || ' ' || x.p, ', ' ORDER BY x.t, x.p), '') FROM (VALUES
    ('auth.users', 'SELECT'), ('auth.users', 'INSERT'), ('auth.users', 'DELETE'),
    ('public.profiles', 'SELECT'), ('public.profiles', 'INSERT'), ('public.profiles', 'UPDATE'), ('public.profiles', 'DELETE'),
    ('public.internal_chats', 'INSERT'), ('public.internal_chats', 'DELETE'), ('public.chat_members', 'INSERT'),
    ('supabase_migrations.schema_migrations', 'SELECT'), ('supabase_migrations.schema_migrations', 'DELETE')) x(t, p)
  WHERE CASE WHEN to_regclass(x.t) IS NULL THEN true ELSE NOT has_table_privilege(x.t, x.p) END" 2>>"$LOG") || iesi 1 "PICAT: drepturile lui postgres nu se pot citi - nimic atins"
[ -z "$LIPSA" ] || iesi 1 "PICAT: postgres nu are pe clona drepturile cu care proba scrie si curata: $LIPSA (pe productie le are; pe clona se dau lui postgres inainte de proba) - nimic atins"
[ "$(aplicata)" = false ] || iesi 1 "PICAT: 20270312a e deja aplicata pe clona - nimic atins"
[ "$(istoric)" = 0 ] || iesi 1 "PICAT: istoricul runner-ului are deja $VM / $VR - nimic atins"
RUN=$($Q -c "SELECT substr(md5(random()::text || clock_timestamp()::text || pg_backend_pid()::text), 1, 6)")
[[ "$RUN" =~ ^[0-9a-f]{6}$ ]] || iesi 1 "PICAT: identificatorul rularii - nimic atins"
CONC="c312a000-0000-4000-8002-$RUN"; TOKEN="proba 312a $RUN"
N200="TEST-CHAT-312A-$RUN-200"; NADM="TEST-CHAT-312A-$RUN-ADM"; NVECHI="TEST-CHAT-312A-$RUN-vechi"; NCREARE="TEST-CHAT-312A-$RUN-creare"
APP_A="c312a_a_$RUN"; APP_B="c312a_b_$RUN"; APP_S="c312a_s_$RUN"
uid(){ printf '%s%06x' "$CONC" "$1"; }
UIDS="(SELECT ('$CONC' || lpad(to_hex(i), 6, '0'))::uuid FROM generate_series(1, 210) i)"
MAIL="c312a-$RUN-%@example.invalid"
urme(){ $Q -c "SELECT (SELECT count(*) FROM auth.users WHERE id::text LIKE '${CONC}%' OR email LIKE '$MAIL')
  + (SELECT count(*) FROM public.profiles WHERE id::text LIKE '${CONC}%')
  + (SELECT count(*) FROM public.internal_chats WHERE name LIKE 'TEST-CHAT-312A-$RUN-%' OR description = '$TOKEN')"; }
[ "$(urme)" = 0 ] || iesi 1 "PICAT: exista deja randuri cu identificatorul $RUN - nimic atins"
S0=$(stare); [[ "$S0" =~ ^[0-9a-f]{32}$ ]] || iesi 1 "PICAT: starea de pornire nu se poate citi - nimic atins"
log "rularea $RUN; starea de pornire: $S0"

# ---------- curatarea unica (armata doar dupa pre-verificari) ----------
PIDS=(); FIX=0; C200=''; CADM=''; GATA=0; VERDE=0
curata(){
  [ $GATA = 1 ] && return; GATA=1; trap - EXIT INT TERM
  local p rc=0 t=0
  for p in "${PIDS[@]}"; do [ -n "$p" ] && kill "$p" 2>/dev/null; done
  for p in "${PIDS[@]}"; do [ -n "$p" ] && wait "$p" 2>/dev/null; done
  # backend-urile rularii (numele aplicatiei contine RUN, aceeasi baza), oprite si asteptate (revenirea ia lacate NOWAIT)
  local SES="application_name IN ('$APP_A', '$APP_B', '$APP_S') AND datname = current_database() AND pid <> pg_backend_pid()"
  $Q -c "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE $SES" >/dev/null 2>&1
  until [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE $SES")" = 0 ] || [ $t -gt 200 ]; do sleep 0.05; t=$((t+1)); done
  if [ $FIX != 0 ]; then
    # DOAR randurile rularii: grupurile cu numele SI descrierea RUN (plus id-urile intoarse, daca exista); conturile cu id-ul generat SI
    # e-mailul RUN. FIX=2 = fixture cu rezultat necunoscut (conexiune pierduta): aceeasi stergere, filtrata pe RUN, e reconcilierea.
    $Q -c "DELETE FROM public.internal_chats WHERE name IN ('$N200', '$NADM') AND description = '$TOKEN'
        AND ('${C200}${CADM}' = '' OR id IN (${C200:-0}, ${CADM:-0}));
      DELETE FROM public.profiles p USING auth.users u WHERE p.id = u.id AND u.id IN $UIDS AND u.email LIKE '$MAIL';
      DELETE FROM auth.users WHERE id IN $UIDS AND email LIKE '$MAIL'" >>"$LOG" 2>&1 || log "ATENTIE: stergerea fixture-urilor a picat"
  fi
  if [ "$(aplicata)" = true ]; then
    if [ "$(run $R $VR)" = 0 ] && [ "$(aplicata)" = false ] && [ "$(stare)" = "$S0" ]; then
      $Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')" >/dev/null
    else
      log "ATENTIE: revenirea a picat sau starea difera - migrarea / istoricul RAMAN (aplicata=$(aplicata), istoric=$(istoric)); clona NU e la loc"; rc=3
    fi
  fi
  if [ $rc = 0 ] && { [ "$(urme)" != 0 ] || [ "$(istoric)" != 0 ] || [ "$(stare)" != "$S0" ]; }; then
    log "ATENTIE: dupa curatare: urme=$(urme) istoric=$(istoric), starea $(stare) (pornire $S0); clona NU e la loc"; rc=3
  fi
  if [ $rc = 0 ] && [ $VERDE = 1 ]; then
    iesi 0 "PROBA VERDE 20270312a (rularea $RUN: starea comparata = cea de pornire, zero urme, istoricul curatat; secventele pot fi avansate)"
  fi
  [ $rc = 0 ] && iesi 1 "proba PICATA, clona la loc"
  iesi "$rc" "proba PICATA, clona NU e la loc (vezi ATENTIE mai sus)"
}
pica(){ log "PICAT: $*"; curata; }
trap 'curata' EXIT
trap 'log "intrerupt"; curata' INT TERM

# ---------- 0. azi: crearea veche ----------
log "0. azi: crearea veche (insert direct + RETURNING) de catre un cont care nu e owner (tranzactie anulata)"
UV=$(uid 255)
COD0=$(psql -X -q -At -v ON_ERROR_STOP=0 -h "$H" -p "$P" -U postgres -d postgres 2>&1 <<SQL
BEGIN;
INSERT INTO auth.users (id, email) VALUES ('$UV', 'c312a-$RUN-vechi@example.invalid');
INSERT INTO public.profiles (id, email, name, role, is_owner) VALUES ('$UV', 'c312a-$RUN-vechi@example.invalid', 'TEST 312A', 'manager_santier', false)
  ON CONFLICT (id) DO UPDATE SET is_owner = false;
SELECT set_config('request.jwt.claim.sub', '$UV', true), set_config('request.jwt.claims', '{"sub":"$UV","role":"authenticated"}', true) \\g /dev/null
SET LOCAL ROLE authenticated;
INSERT INTO public.internal_chats (name, chat_type, is_general, avatar_emoji, created_by) VALUES ('$NVECHI', 'group', false, 'x', '$UV') RETURNING id \\g /dev/null
\\echo COD :SQLSTATE
ROLLBACK;
SQL
)
echo "$COD0" >> "$LOG"
echo "$COD0" | grep -qx 'COD 42501' || pica "starea de azi: crearea veche nu a picat cu 42501"
[ "$(stare)" = "$S0" ] && [ "$(urme)" = 0 ] || pica "pasul 0 a lasat urme"
log "   ok: azi pica deja (42501)"

# ---------- 1. ciclul prin runner ----------
log "1. ciclul prin runner"
[ "$(run $M $VM)" = 0 ] && [ "$(aplicata)" = true ] || pica "aplicare"
testsql 1 || pica "testul SQL dupa aplicare"
[ "$(run $M $VM)" = 11 ] || pica "a doua aplicare nu e refuzata (11)"
[ "$(run $R $VR)" = 0 ] && [ "$(aplicata)" = false ] && [ "$(stare)" = "$S0" ] || pica "revenire: cod sau stare diferita"
$Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')" >/dev/null || pica "curatarea istoricului"
[ "$(run $M $VM)" = 0 ] && [ "$(aplicata)" = true ] || pica "reaplicare"
testsql 2 || pica "testul SQL dupa reaplicare"
log "   ok: aplicare / test / 11 / revenire verificata / istoric / reaplicare / test"

# ---------- 2. concurenta ----------
log "2. concurenta (migrarea aplicata, fixture sintetic comis, rularea $RUN)"
FIX=2
IDS=$($Q -1 -f - <<SQL
INSERT INTO auth.users (id, email) SELECT u, 'c312a-$RUN-' || right(u::text, 6) || '@example.invalid' FROM $UIDS x(u);
INSERT INTO public.profiles (id, email, name, role, is_owner) SELECT u.id, u.email, 'TEST 312A', 'manager_santier', false FROM auth.users u WHERE u.id IN $UIDS
  ON CONFLICT (id) DO UPDATE SET is_owner = false;
INSERT INTO public.internal_chats (name, description, created_by) VALUES ('$N200', '$TOKEN', '$(uid 1)'), ('$NADM', '$TOKEN', '$(uid 1)');
INSERT INTO public.chat_members (chat_id, user_id, member_role) SELECT c.id, ('$CONC' || lpad(to_hex(i), 6, '0'))::uuid, CASE WHEN i = 1 THEN 'admin' ELSE 'member' END
  FROM public.internal_chats c, generate_series(1, 199) i WHERE c.name = '$N200' AND c.description = '$TOKEN';
INSERT INTO public.chat_members (chat_id, user_id, member_role) SELECT c.id, ('$CONC' || lpad(to_hex(i), 6, '0'))::uuid, CASE WHEN i = 1 THEN 'admin' ELSE 'member' END
  FROM public.internal_chats c, generate_series(1, 6) i WHERE c.name = '$NADM' AND c.description = '$TOKEN';
SELECT (SELECT id FROM public.internal_chats WHERE name = '$N200' AND description = '$TOKEN') || ' '
    || (SELECT id FROM public.internal_chats WHERE name = '$NADM' AND description = '$TOKEN');
SQL
) || pica "fixture (rezultat necunoscut: curatarea reconciliaza dupa RUN)"
read -r C200 CADM <<< "$IDS"
[[ "$C200" =~ ^[0-9]+$ && "$CADM" =~ ^[0-9]+$ ]] || pica "fixture: id-urile grupurilor"
FIX=1
[ "$($Q -c "SELECT count(*) FROM public.chat_members WHERE chat_id = $C200")" = 199 ] || pica "fixture: 199 de membri"
[ "$($Q -c "SELECT count(*) FROM public.chat_members WHERE chat_id = $CADM AND member_role = 'admin'")" = 1 ] || pica "fixture: 1 admin"
ca(){ echo "SELECT set_config('request.jwt.claim.sub', '$1', true), set_config('request.jwt.claims', '{\"sub\":\"$1\",\"role\":\"authenticated\"}', true) \\g /dev/null
SET LOCAL ROLE authenticated;"; }
CA=$(ca "$(uid 1)")
# sesiunea A (coproc): a_trimite <marcaj> <linii...> -> REZ = SQLSTATE-ul ultimei instructiuni (sau TIMEOUT)
a_porneste(){ APP_CUR=$1; coproc SA { PGAPPNAME=$APP_CUR psql -X -q -At -v ON_ERROR_STOP=0 -h "$H" -p "$P" -U postgres -d postgres -f - 2>&1 1>>"$J/a.out"; }
  AIN=${SA[1]}; AOUT=${SA[0]}; APID=$SA_PID; PIDS+=("$APID"); }
a_trimite(){ local m=$1 l; shift; REZ=TIMEOUT; printf '%s\n' "$@" '\warn '"$m"' :SQLSTATE' >&"$AIN"
  while read -r -t 30 -u "$AOUT" l; do echo "A: $l" >> "$LOG"; case "$l" in "$m "*) REZ=${l#"$m "}; return;; esac; done; }
a_inchide(){ printf '%s\n' '\q' >&"$AIN"; wait "$APID"; local rc=$?; PIDS=("${PIDS[@]/$APID}"); [ $rc = 0 ] || pica "sesiunea A a iesit cu $rc"; }
# sesiunea B: b_ruleaza <nume> <instructiune> <lock_timeout> [identitate]; tranzactie anulata; iesirea in $J/b_<nume>.out, durata in DUR_MS
b_ruleaza(){ local t0; t0=$(date +%s%3N)
  printf '%s\n' "SET lock_timeout = '$3';" "BEGIN;" "${4:-$CA}" "$2" '\warn PAS_B :SQLSTATE' "ROLLBACK;" \
    | PGAPPNAME=$APP_B psql -X -q -At -v ON_ERROR_STOP=0 -h "$H" -p "$P" -U postgres -d postgres -f - > "$J/b_$1.out" 2>&1; local rc=$?
  DUR_MS=$(( $(date +%s%3N) - t0 )); return $rc; }
b_cod(){ grep -m1 '^PAS_B ' "$J/b_$1.out" | cut -d' ' -f2; }
b_verifica(){ cat "$J/b_$1.out" >> "$LOG"; [ "$2" = 0 ] || pica "$1: psql B a iesit cu $2"; [ "$(b_cod "$1")" = "$3" ] || pica "$1: B a primit $(b_cod "$1"), asteptat $3"
  [ -z "${4:-}" ] || grep -q "$4" "$J/b_$1.out" || pica "$1: mesajul '$4' lipseste"; }
asteapta_b(){ local t=0; until [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = '$APP_B' AND datname = current_database()
    AND wait_event_type = 'Lock' AND wait_event = '$1'")" = 1 ] || [ $t -gt 300 ]; do sleep 0.05; t=$((t+1)); done; [ $t -le 300 ]; }
promoveaza(){ echo "UPDATE public.chat_members SET member_role = 'admin' WHERE chat_id = $CADM AND user_id = '$(uid "$1")';"; }
adauga(){ echo "INSERT INTO public.chat_members (chat_id, user_id) VALUES ($1, '$(uid "$2")');"; }

log "2a. plafonul de 200: B refuzat imediat cat A tine lacatul, apoi PT400"
a_porneste "$APP_A"; a_trimite PAS_A1 "BEGIN;" "$CA" "$(adauga "$C200" 200)"
[ "$REZ" = 00000 ] || pica "2a: A nu a adaugat ($REZ)"
b_ruleaza 2a "$(adauga "$C200" 201)" 20s; b_verifica 2a $? 55P03 CHAT_MEMBRI_OCUPAT
[ "$DUR_MS" -lt 5000 ] || pica "2a: B a asteptat ($DUR_MS ms)"
a_trimite PAS_A2 "COMMIT;"; [ "$REZ" = 00000 ] || pica "2a: COMMIT-ul lui A ($REZ)"
a_inchide
b_ruleaza 2a_plafon "$(adauga "$C200" 201)" 20s; b_verifica 2a_plafon $? PT400 CHAT_PREA_MULTI_MEMBRI
[ "$($Q -c "SELECT count(*) FROM public.chat_members WHERE chat_id = $C200")" = 200 ] || pica "2a: nu sunt exact 200"
log "   ok 2a: 55P03 imediat, apoi PT400; 200 de membri"

log "2b. promovari: B refuzat imediat; A promoveaza si randul lui B (fara ciclu); plafonul de 3 admini"
a_porneste "$APP_A"; a_trimite PAS_A3 "BEGIN;" "$CA" "$(promoveaza 2)"
[ "$REZ" = 00000 ] || pica "2b: A nu a promovat X ($REZ)"
b_ruleaza 2b "$(promoveaza 3)" 20s; b_verifica 2b $? 55P03 CHAT_MEMBRI_OCUPAT
[ "$DUR_MS" -lt 5000 ] || pica "2b: B a asteptat ($DUR_MS ms)"
a_trimite PAS_A4 "$(promoveaza 3)"; [ "$REZ" = 00000 ] || pica "2b: A nu a putut promova si randul lui B ($REZ)"
a_trimite PAS_A5 "COMMIT;"; [ "$REZ" = 00000 ] || pica "2b: COMMIT-ul lui A ($REZ)"
a_inchide
b_ruleaza 2b_plafon "$(promoveaza 4)" 20s; b_verifica 2b_plafon $? P0001 'Max 3 admini'
[ "$($Q -c "SELECT count(*) FROM public.chat_members WHERE chat_id = $CADM AND member_role = 'admin'")" = 3 ] || pica "2b: nu sunt exact 3 admini"
log "   ok 2b: 55P03 imediat, fara ciclu, 3 admini"

log "2c. upsert: B asteapta randul tinand lacatul; A nu asteapta lacatul (55P03), deci fara ciclu"
a_porneste "$APP_A"; a_trimite PAS_A6 "BEGIN;" "$CA" "UPDATE public.chat_members SET member_role = member_role WHERE chat_id = $CADM AND user_id = '$(uid 5)';"
[ "$REZ" = 00000 ] || pica "2c: A nu a blocat randul X ($REZ)"
b_ruleaza 2c "INSERT INTO public.chat_members (chat_id, user_id) VALUES ($CADM, '$(uid 5)') ON CONFLICT (chat_id, user_id) DO UPDATE SET member_role = EXCLUDED.member_role;" 20s &
BPID=$!; PIDS+=("$BPID")
asteapta_b transactionid || pica "2c: B nu asteapta randul lui A (transactionid)"
a_trimite PAS_A7 "$(adauga "$CADM" 6)"
[ "$REZ" = 55P03 ] && grep -q CHAT_MEMBRI_OCUPAT "$J/a.out" "$LOG" || pica "2c: A nu a fost refuzat imediat cu CHAT_MEMBRI_OCUPAT ($REZ)"
a_trimite PAS_A8 "ROLLBACK;"
wait "$BPID"; rcb=$?; PIDS=("${PIDS[@]/$BPID}"); b_verifica 2c $rcb 00000
a_inchide
[ "$($Q -c "SELECT count(*) FROM public.chat_members WHERE chat_id = $CADM")" = 6 ] || pica "2c: membrii grupului s-au schimbat"
log "   ok 2c: A refuzat imediat, B a terminat, fara ciclu"

log "2d. fn_chat_creeaza fata de o stergere de conturi: refuz in < 5 s, stergerea continua fara asteptare"
U=$(uid 150); V=$(uid 151)
a_porneste "$APP_S"; a_trimite PAS_S1 "BEGIN;" "DELETE FROM auth.users WHERE id = '$V';"
[ "$REZ" = 00000 ] || pica "2d: S nu a sters V ($REZ)"
b_ruleaza 2d "SELECT public.fn_chat_creeaza('$NCREARE', NULL, NULL, ARRAY['$V']::uuid[]);" 20s "$(ca "$U")"; b_verifica 2d $? 55P03 'lock timeout'
[ "$DUR_MS" -lt 5000 ] || pica "2d: crearea a asteptat $DUR_MS ms (lock_timeout-ul functiei nu s-a aplicat)"
a_trimite PAS_S2 "SET LOCAL lock_timeout = '5s';" "DELETE FROM auth.users WHERE id = '$U';"
[ "$REZ" = 00000 ] || pica "2d: S nu a putut sterge creatorul U ($REZ) - blocaj"
a_trimite PAS_S3 "ROLLBACK;"
a_inchide
[ "$($Q -c "SELECT count(*) FROM auth.users WHERE id IN ('$U', '$V')")" = 2 ] && [ "$($Q -c "SELECT count(*) FROM public.internal_chats WHERE name = '$NCREARE'")" = 0 ] \
  || pica "2d: conturile / grupul nu sunt cum trebuie dupa anulare"
log "   ok 2d: crearea refuzata in $DUR_MS ms, stergerea a continuat"

# ---------- 3. curatarea (revenire verificata, apoi istoricul) ----------
log "3. curatarea: fixture, revenire, istoric"
VERDE=1
curata
