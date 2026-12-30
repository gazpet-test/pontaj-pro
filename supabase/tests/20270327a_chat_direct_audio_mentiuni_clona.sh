#!/usr/bin/env bash
# Proba pe CLONA pentru 20270327a (Chat Web Gazpet, etapa 3: conversatii in doi, audio, notificarea la mentiune), prin runner-ul REAL
# (scripts/livrare_migrare.sh). DOAR pe clona: CHAT327A_CLONA=da obligatoriu; system_identifier dat ca argument si verificat INAINTE de orice
# scriere si de armarea curatarii. Clona trebuie sa aiba 20270312a, 20270313a si 20270314a APLICATE (ca productia).
# NU depinde de finalurile de linie: orice iesire psql trece prin q() / curat(), care scot CR-urile (psql pe Windows scrie CRLF); fisierele SQL /
# JSON sunt LF (.gitattributes), sha256 se calculeaza pe fisierul exact dat runner-ului.
#   P. pre-verificari (nimic scris): clona corecta, drepturile lui postgres cu care proba scrie si curata (fiecare drept SEPARAT), 12a / 13a / 14a
#      aplicate, 20270327a neaplicata, istoricul runner-ului fara 20270327*; identificatorul rularii RUN (6 hex) intra in id-urile conturilor,
#      e-mailuri si numele aplicatiei sesiunilor; zero urme cu RUN; apoi se armeaza curatarea.
#   1. aplicare -> testul SQL (esec=0, cu vectorii comuni ai mentiunilor) -> a doua aplicare refuzata (11) -> revenire (cod 0 + starea de pornire)
#      -> curatarea istoricului -> reaplicare -> testul SQL. Runner-ul primeste --plafon-tranzactie-ms 15000 (r2) la aplicare si la revenire;
#      durata cu lacatul chat-ului apare in jurnal (NOTICE LOCK_CHAT_MS: partial, de la cererea lacatului pana la sfarsitul POST; durata
#      completa a tranzactiei = NOTICE LIVRARE_TIMP al runner-ului). Controlul 0e al runner-ului ruleaza dupa fiecare aplicare (r3: trebuie verde;
#      testul SQL contine aceeasi interogare, sectiunea Z).
#   2. concurenta reala (doua sesiuni psql), fixture SINTETIC comis (3 conturi + profiluri); B asteapta lacatul consultativ al perechii
#      (wait_event advisory) cat A isi tine tranzactia:
#      2a. A deschide conversatia cu B si tine; B o deschide cu A -> asteapta; A comite -> B primeste ACELASI id; un singur chat, un singur rand
#          in chat_directe, doi membri;
#      2b. A deschide conversatia cu C si tine; a doua sesiune a lui A cere aceeasi pereche -> asteapta; A comite -> acelasi id; un singur chat.
#   3. curatarea (aceeasi functie si la eroare / intrerupere): opreste sesiunile proprii, sterge DOAR randurile cu RUN (conversatiile in doi ale
#      conturilor RUN, profilurile, conturile), revine daca migrarea e aplicata si sterge istoricul DOAR dupa o revenire verificata (cod 0, tabelul
#      disparut, starea de pornire). Revenire picata = istoricul ramane, iesire 3.
# Starea comparata = supabase/tests/20270327a_chat_direct_audio_mentiuni_stare.sql + zero urme cu RUN. NU intra: valorile secventelor.
# Utilizare: CHAT327A_CLONA=da supabase/tests/20270327a_chat_direct_audio_mentiuni_clona.sh <dir_jurnal> <system_identifier> [host] [port]
# Iesire: 0 = PROBA VERDE; 1 = proba picata, clona la loc; 3 = clona NU e la loc. Ultima linie a jurnalului poarta codul ("[iesire N]").
set -u
J=${1:-}; SIST=${2:-}; H=${3:-127.0.0.1}; P=${4:-5434}
[ -n "$J" ] || { echo "PICAT: lipseste <dir_jurnal> (fara jurnal: mesaj doar la consola) [iesire 1]" >&2; exit 1; }
{ mkdir -p "$J" && LOG="$J/proba_20270327a.log" && : > "$LOG"; } 2>/dev/null \
  || { echo "PICAT: dosarul de jurnal '$J' nu se poate scrie (fara jurnal: mesaj doar la consola) [iesire 1]" >&2; exit 1; }
log(){ echo "[$(date +%H:%M:%S)] $*" | tee -a "$LOG"; }
iesi(){ local c=$1; shift; log "$* [iesire $c]"; exit "$c"; }
[ "${CHAT327A_CLONA:-}" = da ] || iesi 1 "PICAT: seteaza CHAT327A_CLONA=da (doar pe clona) - nimic atins"
[[ "$SIST" =~ ^[0-9]+$ ]] || iesi 1 "PICAT: lipseste sau nu e numeric <system_identifier> al clonei - nimic atins"
[[ "$P" =~ ^[0-9]+$ ]] || iesi 1 "PICAT: portul '$P' nu e numeric - nimic atins"
unset PGPASSWORD; export PGCLIENTENCODING=UTF8
CR=$(printf '\r')
# q: o interogare, iesirea fara CR; codul psql pastrat (fara pipe)
q(){ local o rc; o=$(psql -X -q -At -v ON_ERROR_STOP=1 -h "$H" -p "$P" -U postgres -d postgres "$@"); rc=$?; printf '%s' "${o//$CR/}"; return $rc; }
curat(){ tr -d '\r' < "$1"; }
M=supabase/migrations/20270327a_chat_direct_audio_mentiuni.sql; R=supabase/revenire/20270327a_chat_direct_audio_mentiuni_ROLLBACK.sql
T=supabase/tests/20270327a_chat_direct_audio_mentiuni.test.sql; F_STARE=supabase/tests/20270327a_chat_direct_audio_mentiuni_stare.sql
F_VEC=supabase/tests/fixtures/20270327a_chat_mentiuni_vectori.json
VM=20270327100000; VR=20270327100001
for f in "$M" "$R" "$T" "$F_STARE" "$F_VEC"; do
  [ -f "$f" ] || iesi 1 "PICAT: lipseste $f (ruleaza din radacina repo-ului) - nimic atins"
  [ -z "$(tr -cd '\r' < "$f")" ] || iesi 1 "PICAT: $f are CR (checkout CRLF); refa-l cu finaluri LF (.gitattributes) - nimic atins"
done
VEC=$(cat "$F_VEC")
case "$VEC" in *'$vec$'*) iesi 1 "PICAT: vectorii contin delimitatorul de citare - nimic atins";; esac
# r2: plafonul tranzactiei 15000 ms, ca la productie (migrarea si revenirea il cer exact; altfel validatorul runner-ului refuza)
PLAFON_MS=15000
run(){ bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem "$SIST" \
    --tinta-host "$H" --tinta-port "$P" --user postgres --plafon-tranzactie-ms "$PLAFON_MS" >>"$LOG" 2>&1; local rc=$?
  echo "[runner ${1##*/} v$2 -> cod $rc]" >> "$LOG"; echo $rc; }
istoric(){ q -c "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')"; }
aplicata(){ q -c "SELECT (to_regclass('public.chat_directe') IS NOT NULL)::text"; }
stare(){ q -f "$F_STARE"; }
# testul SQL in aceeasi sesiune cu marcajul clonei si vectorii comuni (setare de sesiune; testul pica daca lipsesc)
# vectorii au text non-ASCII: prin fisier, nu prin argument (psql.exe pe Windows primeste argumentele in codepage-ul ANSI, nu UTF-8)
testsql(){ printf "SELECT set_config('clona.vectori_mentiuni', \$vec\$%s\$vec\$, false);\n" "$VEC" > "$J/vectori_$1.sql" || return 1
  psql -X -q -v ON_ERROR_STOP=1 -h "$H" -p "$P" -U postgres -d postgres -c "SET clona.da = 'da'" \
    -f "$J/vectori_$1.sql" -f "$T" > "$J/test_$1.out" 2>&1; local rc=$?
  curat "$J/test_$1.out" | grep -E 'NOTICE:  NU ' >> "$LOG"; curat "$J/test_$1.out" | grep -E 'TEST 20270327a: verificari=' | tail -1 >> "$LOG"
  [ $rc -eq 0 ] && curat "$J/test_$1.out" | grep -qE 'TEST 20270327a: verificari=[0-9]+ esec=0$'; }

# ---------- P. pre-verificari: NIMIC scris, curatarea inca nearmata ----------
[ "$(q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || iesi 1 "PICAT: nu e clona ceruta ($SIST) - nimic atins"
LIPSA=$(q -c "SELECT coalesce(string_agg(x.t || ' ' || x.p, ', ' ORDER BY x.t, x.p), '') FROM (VALUES
    ('auth.users', 'SELECT'), ('auth.users', 'INSERT'), ('auth.users', 'DELETE'), ('public.profiles', 'SELECT'), ('public.profiles', 'INSERT'),
    ('public.profiles', 'UPDATE'), ('public.profiles', 'DELETE'), ('public.internal_chats', 'SELECT'), ('public.internal_chats', 'DELETE'),
    ('public.chat_members', 'SELECT'), ('public.chat_messages', 'SELECT'), ('storage.objects', 'SELECT'), ('storage.objects', 'INSERT'),
    ('storage.objects', 'DELETE'), ('storage.buckets', 'SELECT'), ('storage.buckets', 'UPDATE'), ('public.chat_push_abonamente', 'INSERT'),
    ('public.chat_push_setari', 'INSERT'), ('public.chat_push_coada', 'SELECT'),
    ('supabase_migrations.schema_migrations', 'SELECT'), ('supabase_migrations.schema_migrations', 'DELETE')) x(t, p)
  WHERE CASE WHEN to_regclass(x.t) IS NULL THEN true ELSE NOT has_table_privilege(x.t, x.p) END" 2>>"$LOG") || iesi 1 "PICAT: drepturile lui postgres nu se pot citi - nimic atins"
[ -z "$LIPSA" ] || iesi 1 "PICAT: postgres nu are pe clona drepturile cu care proba scrie si curata: $LIPSA - nimic atins"
[ "$(q -c "SELECT (obj_description(to_regprocedure('public.fn_chat_creeaza(text,text,text,uuid[])'), 'pg_proc') ~ '^chat_web_20270312a ')::text")" = true ] \
  || iesi 1 "PICAT: 20270312a nu e aplicata pe clona (productia o are) - nimic atins"
[ "$(q -c "SELECT (obj_description(to_regclass('public.chat_push_coada'), 'pg_class') ~ '^chat_push_20270313a ')::text")" = true ] \
  || iesi 1 "PICAT: 20270313a nu e aplicata pe clona - nimic atins"
[ "$(q -c "SELECT (obj_description(to_regclass('public.chat_documente'), 'pg_class') ~ '^chat_documente_20270314a ')::text")" = true ] \
  || iesi 1 "PICAT: 20270314a nu e aplicata pe clona - nimic atins"
[ "$(aplicata)" = false ] || iesi 1 "PICAT: 20270327a e deja aplicata pe clona - nimic atins"
[ "$(istoric)" = 0 ] || iesi 1 "PICAT: istoricul runner-ului are deja $VM / $VR - nimic atins"
RUN=$(q -c "SELECT substr(md5(random()::text || clock_timestamp()::text || pg_backend_pid()::text), 1, 6)")
[[ "$RUN" =~ ^[0-9a-f]{6}$ ]] || iesi 1 "PICAT: identificatorul rularii - nimic atins"
UA="c327a000-0000-4000-8002-${RUN}000001"; UB="c327a000-0000-4000-8002-${RUN}000002"; UC="c327a000-0000-4000-8002-${RUN}000003"
MAIL="c327a-$RUN-%@example.invalid"; APP_A="c327a_a_$RUN"; APP_B="c327a_b_$RUN"
urme(){ q -c "SELECT (SELECT count(*) FROM auth.users WHERE id IN ('$UA', '$UB', '$UC') OR email LIKE '$MAIL')
  + (SELECT count(*) FROM public.profiles WHERE id IN ('$UA', '$UB', '$UC'))
  + (SELECT count(*) FROM public.chat_members WHERE user_id IN ('$UA', '$UB', '$UC'))"; }
[ "$(urme)" = 0 ] || iesi 1 "PICAT: exista deja randuri cu identificatorul $RUN - nimic atins"
S0=$(stare); [[ "$S0" =~ ^[0-9a-f]{32}$ ]] || iesi 1 "PICAT: starea de pornire nu se poate citi - nimic atins"
log "rularea $RUN; starea de pornire: $S0"

# ---------- curatarea unica (armata doar dupa pre-verificari) ----------
PIDS=(); FIX=0; GATA=0; VERDE=0
curata(){
  [ $GATA = 1 ] && return; GATA=1; trap - EXIT INT TERM
  local p rc=0 t=0
  for p in "${PIDS[@]}"; do [ -n "$p" ] && kill "$p" 2>/dev/null; done
  for p in "${PIDS[@]}"; do [ -n "$p" ] && wait "$p" 2>/dev/null; done
  local SES="application_name IN ('$APP_A', '$APP_B') AND datname = current_database() AND pid <> pg_backend_pid()"
  q -c "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE $SES" >/dev/null 2>&1
  until [ "$(q -c "SELECT count(*) FROM pg_stat_activity WHERE $SES")" = 0 ] || [ $t -gt 200 ]; do sleep 0.05; t=$((t+1)); done
  if [ $FIX != 0 ]; then
    # DOAR randurile rularii: conversatiile in doi in care AMBII membri sunt conturi RUN (chat-ul ia membrii / mesajele / perechea cu el), apoi
    # profilurile si conturile RUN. Ca postgres (calea server; garda chat-urilor in doi refuza doar clientii).
    q -1 -c "DELETE FROM public.internal_chats c WHERE c.chat_type = 'direct'
        AND (SELECT count(*) FROM public.chat_members m WHERE m.chat_id = c.id) >= 1
        AND NOT EXISTS (SELECT 1 FROM public.chat_members m WHERE m.chat_id = c.id AND m.user_id NOT IN ('$UA', '$UB', '$UC'));
      DELETE FROM public.profiles WHERE id IN ('$UA', '$UB', '$UC');
      DELETE FROM auth.users WHERE id IN ('$UA', '$UB', '$UC') AND email LIKE '$MAIL'" >>"$LOG" 2>&1 || log "ATENTIE: stergerea fixture-urilor a picat"
  fi
  if [ "$(aplicata)" = true ]; then
    if [ "$(run $R $VR)" = 0 ] && [ "$(aplicata)" = false ] && [ "$(stare)" = "$S0" ]; then
      q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')" >/dev/null
    else
      log "ATENTIE: revenirea a picat sau starea difera - migrarea / istoricul RAMAN (aplicata=$(aplicata), istoric=$(istoric)); clona NU e la loc"; rc=3
    fi
  fi
  if [ $rc = 0 ] && { [ "$(urme)" != 0 ] || [ "$(istoric)" != 0 ] || [ "$(stare)" != "$S0" ]; }; then
    log "ATENTIE: dupa curatare: urme=$(urme) istoric=$(istoric), starea $(stare) (pornire $S0); clona NU e la loc"; rc=3
  fi
  if [ $rc = 0 ] && [ $VERDE = 1 ]; then
    iesi 0 "PROBA VERDE 20270327a (rularea $RUN: starea comparata = cea de pornire, zero urme, istoricul curatat; secventele pot fi avansate)"
  fi
  [ $rc = 0 ] && iesi 1 "proba PICATA, clona la loc"
  iesi "$rc" "proba PICATA, clona NU e la loc (vezi ATENTIE mai sus)"
}
pica(){ log "PICAT: $*"; curata; }
trap 'curata' EXIT
trap 'log "intrerupt"; curata' INT TERM

# ---------- 1. ciclul prin runner ----------
log "1. ciclul prin runner"
[ "$(run $M $VM)" = 0 ] && [ "$(aplicata)" = true ] || pica "aplicare"
testsql 1 || pica "testul SQL dupa aplicare"
[ "$(run $M $VM)" = 11 ] || pica "a doua aplicare nu e refuzata (11)"
[ "$(run $R $VR)" = 0 ] && [ "$(aplicata)" = false ] && [ "$(stare)" = "$S0" ] || pica "revenire: cod sau stare diferita"
q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')" >/dev/null || pica "curatarea istoricului"
[ "$(run $M $VM)" = 0 ] && [ "$(aplicata)" = true ] || pica "reaplicare"
testsql 2 || pica "testul SQL dupa reaplicare"
log "   ok: aplicare / test / 11 / revenire verificata / istoric / reaplicare / test"

# ---------- 2. concurenta ----------
log "2. concurenta (migrarea aplicata, fixture sintetic comis, rularea $RUN)"
FIX=2
q -1 -f - >>"$LOG" 2>&1 <<SQL || pica "fixture (rezultat necunoscut: curatarea reconciliaza dupa RUN)"
INSERT INTO auth.users (id, email) VALUES ('$UA', 'c327a-$RUN-a@example.invalid'), ('$UB', 'c327a-$RUN-b@example.invalid'), ('$UC', 'c327a-$RUN-c@example.invalid');
INSERT INTO public.profiles (id, email, name, role, is_owner) SELECT u.id, u.email, 'TEST 327A', 'manager_santier', false FROM auth.users u WHERE u.id IN ('$UA', '$UB', '$UC')
  ON CONFLICT (id) DO UPDATE SET is_owner = false;
SQL
FIX=1
ca(){ echo "SELECT set_config('request.jwt.claim.sub', '$1', true), set_config('request.jwt.claims', '{\"sub\":\"$1\",\"role\":\"authenticated\"}', true) \\g /dev/null
SET LOCAL ROLE authenticated;"; }
deschide(){ echo "SELECT 'ID ' || public.fn_chat_direct_deschide('$1');"; }
a_porneste(){ coproc SA { PGAPPNAME=$APP_A psql -X -q -At -v ON_ERROR_STOP=0 -h "$H" -p "$P" -U postgres -d postgres -f - 2>&1 1>>"$J/a.out"; }
  AIN=${SA[1]}; AOUT=${SA[0]}; APID=$SA_PID; PIDS+=("$APID"); }
a_trimite(){ local m=$1 l; shift; REZ=TIMEOUT; printf '%s\n' "$@" '\warn '"$m"' :SQLSTATE' >&"$AIN"
  while read -r -t 30 -u "$AOUT" l; do l=${l//$CR/}; echo "A: $l" >> "$LOG"; case "$l" in "$m "*) REZ=${l#"$m "}; return;; esac; done; }
a_inchide(){ printf '%s\n' '\q' >&"$AIN"; wait "$APID"; local rc=$?; PIDS=("${PIDS[@]/$APID}"); [ $rc = 0 ] || pica "sesiunea A a iesit cu $rc"; }
b_ruleaza(){ printf '%s\n' "SET lock_timeout = '20s';" "BEGIN;" "$(ca "$2")" "$3" '\warn PAS_B :SQLSTATE' "COMMIT;" \
    | PGAPPNAME=$APP_B psql -X -q -At -v ON_ERROR_STOP=0 -h "$H" -p "$P" -U postgres -d postgres -f - > "$J/b_$1.out" 2>&1; }
b_cod(){ curat "$J/b_$1.out" | grep -m1 '^PAS_B ' | cut -d' ' -f2; }
b_id(){ curat "$J/b_$1.out" | grep -m1 '^ID ' | cut -d' ' -f2; }
asteapta_b(){ local t=0; until [ "$(q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = '$APP_B' AND datname = current_database()
    AND wait_event_type = 'Lock' AND wait_event = 'advisory'")" = 1 ] || [ $t -gt 300 ]; do sleep 0.05; t=$((t+1)); done; [ $t -le 300 ]; }
pereche(){ q -c "SELECT count(*) || '/' || coalesce(string_agg(d.chat_id::text, ','), '-') || '/' || coalesce(sum((SELECT count(*) FROM public.chat_members m WHERE m.chat_id = d.chat_id)), 0)
  FROM public.chat_directe d WHERE (d.user_mic, d.user_mare) = (least('$1'::uuid, '$2'::uuid), greatest('$1'::uuid, '$2'::uuid))"; }

log "2a. A deschide cu B si tine; B deschide cu A -> asteapta, apoi acelasi id"
a_porneste; a_trimite PAS_A1 "BEGIN;" "$(ca "$UA")" "$(deschide "$UB")"
[ "$REZ" = 00000 ] || pica "2a: A nu a deschis ($REZ)"
b_ruleaza 2a "$UB" "$(deschide "$UA")" & BPID=$!; PIDS+=("$BPID")
asteapta_b || pica "2a: B nu asteapta lacatul perechii"
a_trimite PAS_A2 "COMMIT;"; [ "$REZ" = 00000 ] || pica "2a: COMMIT-ul lui A ($REZ)"
a_inchide
wait "$BPID"; PIDS=("${PIDS[@]/$BPID}"); curat "$J/b_2a.out" >> "$LOG"
[ "$(b_cod 2a)" = 00000 ] || pica "2a: B a primit $(b_cod 2a), asteptat 00000"
PA=$(pereche "$UA" "$UB")
[[ "$PA" =~ ^1/([0-9]+)/2$ ]] && [ "$(b_id 2a)" = "${BASH_REMATCH[1]}" ] || pica "2a: perechea = $PA, B a primit $(b_id 2a) (asteptat 1 chat, acelasi id, 2 membri)"
log "   ok 2a: acelasi chat ($(b_id 2a)), un rand, 2 membri"

log "2b. A deschide cu C si tine; a doua sesiune a lui A cere aceeasi pereche -> asteapta, apoi acelasi id"
a_porneste; a_trimite PAS_A3 "BEGIN;" "$(ca "$UA")" "$(deschide "$UC")"
[ "$REZ" = 00000 ] || pica "2b: A nu a deschis ($REZ)"
b_ruleaza 2b "$UA" "$(deschide "$UC")" & BPID=$!; PIDS+=("$BPID")
asteapta_b || pica "2b: a doua sesiune nu asteapta lacatul perechii"
a_trimite PAS_A4 "COMMIT;"; [ "$REZ" = 00000 ] || pica "2b: COMMIT-ul lui A ($REZ)"
a_inchide
wait "$BPID"; PIDS=("${PIDS[@]/$BPID}"); curat "$J/b_2b.out" >> "$LOG"
[ "$(b_cod 2b)" = 00000 ] || pica "2b: a doua sesiune a primit $(b_cod 2b), asteptat 00000"
PC=$(pereche "$UA" "$UC")
[[ "$PC" =~ ^1/([0-9]+)/2$ ]] && [ "$(b_id 2b)" = "${BASH_REMATCH[1]}" ] || pica "2b: perechea = $PC, a doua sesiune a primit $(b_id 2b)"
log "   ok 2b: acelasi chat ($(b_id 2b)), un rand, 2 membri"

# ---------- 3. curatarea (fixture, revenire verificata, apoi istoricul) ----------
log "3. curatarea: fixture, revenire, istoric"
VERDE=1
curata
