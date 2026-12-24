#!/usr/bin/env bash
# Proba pe CLONA pentru 20270313a (Chat Web Gazpet, notificari Web Push), prin runner-ul REAL (scripts/livrare_migrare.sh). DOAR pe clona locala:
# CHAT313A_CLONA=da obligatoriu; system_identifier dat ca argument si verificat INAINTE de orice scriere si de armarea curatarii. Clona e
# folosita EXCLUSIV de proba cat ruleaza. Ruleaza din radacina repo-ului, ca postgres. Cerinte pe clona: 20270312a APLICATA; Vault
# CHAT_PUSH_SECRET de PROBA (64 hex, alt secret decat cel de productie; comanda in docs/chat/CHAT_PUSH.md); pg_net + pg_cron ca pe productie.
# Nicio cerere HTTP nu pleaca: proba nu comite niciun mesaj (testul SQL si sesiunile B se anuleaza), iar fixture-ul comis nu are sarcini in coada.
#   P. pre-verificari (nimic scris): clona corecta, drepturile lui postgres, 20270312a aplicata, 20270313a neaplicata, istoricul runner-ului
#      fara 20270313*, secretul de proba; RUN (6 hex) in id-urile conturilor (c313a000-0000-4000-8003-<RUN>xxxxxx), e-mailuri, numele
#      grupului si endpoint-uri; zero urme cu RUN; abia apoi se armeaza curatarea;
#   1. aplicare -> testul SQL (esec=0) -> a doua aplicare refuzata (11) -> revenire verificata (cod 0 + starea de pornire) -> curatarea
#      istoricului runner-ului -> reaplicare -> testul SQL;
#   2. concurenta reala (doua sesiuni psql), migrarea aplicata, fixture SINTETIC comis (2 conturi, un grup, un abonament):
#      2a. mesaj nou cat abonamentul destinatarului e blocat (A: SELECT ... FOR UPDATE pe abonament si tine): B scrie mesajul -> REUSESTE
#          in < 2 s (lock_timeout 200 ms al trigger-ului, eroarea prinsa), fara sarcina in coada; B anuleaza; A anuleaza;
#      2b. preluarea concurenta: A preia lotul (sarcina pusa in tranzactia lui, tine); B preia -> 0 randuri, imediat (SKIP LOCKED); A anuleaza;
#   3. curatarea (aceeasi functie si la eroare / intrerupere): opreste sesiunile proprii, sterge DOAR randurile cu RUN, revine daca migrarea
#      e aplicata si sterge istoricul DOAR dupa o revenire verificata. Revenire picata = istoricul ramane, iesire 3.
# Starea comparata = supabase/tests/20270312a_chat_web_stare.sql (perimetrul chat-ului; functiile fn_chat_* includ si fn_chat_push_*) +
# obiectele push (tabele, functii, trigger, job cron) + zero urme cu RUN. NU intra: valorile secventelor.
# Utilizare: CHAT313A_CLONA=da supabase/tests/20270313a_chat_web_push_clona.sh <dir_jurnal> <system_identifier> [host] [port]
# Iesire: 0 = PROBA VERDE; 1 = proba picata, clona la loc; 3 = clona NU e la loc (vezi jurnalul). Codul e si pe ultima linie a jurnalului
# ("... [iesire N]"); fara dosar de jurnal utilizabil, mesajul apare doar la consola.
set -u
J=${1:-}; SIST=${2:-}; H=${3:-127.0.0.1}; P=${4:-5434}
[ -n "$J" ] || { echo "PICAT: lipseste <dir_jurnal> (fara jurnal: mesaj doar la consola) [iesire 1]" >&2; exit 1; }
{ mkdir -p "$J" && LOG="$J/proba_20270313a.log" && : > "$LOG"; } 2>/dev/null \
  || { echo "PICAT: dosarul de jurnal '$J' nu se poate scrie (fara jurnal: mesaj doar la consola) [iesire 1]" >&2; exit 1; }
log(){ echo "[$(date +%H:%M:%S)] $*" | tee -a "$LOG"; }
iesi(){ local c=$1; shift; log "$* [iesire $c]"; exit "$c"; }
[ "${CHAT313A_CLONA:-}" = da ] || iesi 1 "PICAT: seteaza CHAT313A_CLONA=da (doar pe clona) - nimic atins"
[[ "$SIST" =~ ^[0-9]+$ ]] || iesi 1 "PICAT: lipseste sau nu e numeric <system_identifier> al clonei - nimic atins"
[[ "$P" =~ ^[0-9]+$ ]] || iesi 1 "PICAT: portul '$P' nu e numeric - nimic atins"
unset PGPASSWORD; export PGCLIENTENCODING=UTF8
Q="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
M=supabase/migrations/20270313a_chat_web_push.sql; R=supabase/revenire/20270313a_chat_web_push_ROLLBACK.sql; T=supabase/tests/20270313a_chat_web_push.test.sql
F_STARE=supabase/tests/20270312a_chat_web_stare.sql
VM=20270313100000; VR=20270313100001
run(){ bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem "$SIST" \
    --tinta-host "$H" --tinta-port "$P" --user postgres >>"$LOG" 2>&1; local rc=$?
  echo "[runner ${1##*/} v$2 -> cod $rc]" >> "$LOG"; echo $rc; }
istoric(){ $Q -c "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')"; }
aplicata(){ $Q -c "SELECT (to_regclass('public.chat_push_coada') IS NOT NULL)::text"; }
# starea: perimetrul chat-ului (fisierul 312a) + obiectele push (absente inainte, la fel dupa revenire)
stare(){ local a b; a=$($Q -f "$F_STARE") || return 1
  b=$($Q -c "SELECT md5(concat_ws('|',
      (SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname ~ '^chat_push_'),
      (SELECT string_agg(p.oid::regprocedure::text, ',' ORDER BY 1) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^(fn_chat_push_|trg_chat_push_)'),
      (SELECT string_agg(t.tgname, ',' ORDER BY 1) FROM pg_trigger t WHERE t.tgrelid = 'public.chat_messages'::regclass AND NOT t.tgisinternal),
      (SELECT count(*)::text FROM cron.job WHERE jobname LIKE 'chat_push%'),
      (SELECT string_agg(p.proname || '=' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.proname) FROM pg_proc p WHERE p.proname LIKE 'fn_izo_porti%')))") || return 1
  echo "$a$b"; }
testsql(){ psql -X -q -v ON_ERROR_STOP=1 -h "$H" -p "$P" -U postgres -d postgres -c "SET clona.da = 'da'" -f "$T" > "$J/test_$1.out" 2>&1; local rc=$?
  grep -E 'NOTICE:  NU ' "$J/test_$1.out" >> "$LOG"; grep -E 'TEST 20270313a: verificari=' "$J/test_$1.out" | tail -1 >> "$LOG"
  [ $rc -eq 0 ] && grep -qE 'TEST 20270313a: verificari=[0-9]+ esec=0' "$J/test_$1.out"; }

# ---------- P. pre-verificari: NIMIC scris, curatarea inca nearmata ----------
[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || iesi 1 "PICAT: nu e clona ceruta ($SIST) - nimic atins"
LIPSA=$($Q -c "SELECT coalesce(string_agg(x.t || ' ' || x.p, ', ' ORDER BY x.t, x.p), '') FROM (VALUES
    ('auth.users', 'SELECT'), ('auth.users', 'INSERT'), ('auth.users', 'DELETE'),
    ('public.profiles', 'SELECT'), ('public.profiles', 'INSERT'), ('public.profiles', 'UPDATE'), ('public.profiles', 'DELETE'),
    ('public.internal_chats', 'INSERT'), ('public.internal_chats', 'DELETE'), ('public.chat_members', 'INSERT'),
    ('vault.decrypted_secrets', 'SELECT'), ('cron.job', 'SELECT'), ('net.http_request_queue', 'SELECT'),
    ('supabase_migrations.schema_migrations', 'SELECT'), ('supabase_migrations.schema_migrations', 'DELETE')) x(t, p)
  WHERE CASE WHEN to_regclass(x.t) IS NULL THEN true ELSE NOT has_table_privilege(x.t, x.p) END" 2>>"$LOG") || iesi 1 "PICAT: drepturile lui postgres nu se pot citi - nimic atins"
[ -z "$LIPSA" ] || iesi 1 "PICAT: postgres nu are pe clona drepturile cu care proba scrie si curata: $LIPSA - nimic atins"
[ "$($Q -c "SELECT (to_regprocedure('public.fn_chat_creeaza(text,text,text,uuid[])') IS NOT NULL)::text")" = true ] || iesi 1 "PICAT: 20270312a nu e aplicata pe clona - nimic atins"
[ "$(aplicata)" = false ] || iesi 1 "PICAT: 20270313a e deja aplicata pe clona - nimic atins"
[ "$(istoric)" = 0 ] || iesi 1 "PICAT: istoricul runner-ului are deja $VM / $VR - nimic atins"
[ "$($Q -c "SELECT count(*) FROM vault.decrypted_secrets WHERE name = 'CHAT_PUSH_SECRET' AND decrypted_secret ~ '^[0-9a-f]{64}$'")" = 1 ] \
  || iesi 1 "PICAT: lipseste secretul de PROBA CHAT_PUSH_SECRET pe clona (comanda in docs/chat/CHAT_PUSH.md) - nimic atins"
RUN=$($Q -c "SELECT substr(md5(random()::text || clock_timestamp()::text || pg_backend_pid()::text), 1, 6)")
[[ "$RUN" =~ ^[0-9a-f]{6}$ ]] || iesi 1 "PICAT: identificatorul rularii - nimic atins"
CONC="c313a000-0000-4000-8003-$RUN"; NGRUP="TEST-CHAT-313A-$RUN"; MAIL="c313a-$RUN-%@example.invalid"
EP="https://fcm.googleapis.com/fcm/send/c313a-$RUN"
APP_A="c313a_a_$RUN"; APP_B="c313a_b_$RUN"
uid(){ printf '%s%06x' "$CONC" "$1"; }
UIDS="('$(uid 1)'::uuid, '$(uid 2)'::uuid)"
urme(){ $Q -c "SELECT (SELECT count(*) FROM auth.users WHERE id::text LIKE '${CONC}%' OR email LIKE '$MAIL')
  + (SELECT count(*) FROM public.profiles WHERE id::text LIKE '${CONC}%')
  + (SELECT count(*) FROM public.internal_chats WHERE name = '$NGRUP')
  + CASE WHEN to_regclass('public.chat_push_abonamente') IS NULL THEN 0 ELSE (SELECT count(*) FROM public.chat_push_abonamente WHERE endpoint = '$EP') END"; }
[ "$(urme)" = 0 ] || iesi 1 "PICAT: exista deja randuri cu identificatorul $RUN - nimic atins"
S0=$(stare) && [ -n "$S0" ] || iesi 1 "PICAT: starea de pornire nu se poate citi - nimic atins"
Q0=$($Q -c "SELECT coalesce(max(id), 0) FROM net.http_request_queue") || iesi 1 "PICAT: coada pg_net nu se poate citi - nimic atins"
log "rularea $RUN; starea de pornire citita"

# ---------- curatarea unica (armata doar dupa pre-verificari) ----------
PIDS=(); FIX=0; GATA=0; VERDE=0
curata(){
  [ $GATA = 1 ] && return; GATA=1; trap - EXIT INT TERM
  local p rc=0 t=0
  for p in "${PIDS[@]}"; do [ -n "$p" ] && kill "$p" 2>/dev/null; done
  for p in "${PIDS[@]}"; do [ -n "$p" ] && wait "$p" 2>/dev/null; done
  local SES="application_name IN ('$APP_A', '$APP_B') AND datname = current_database() AND pid <> pg_backend_pid()"
  $Q -c "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE $SES" >/dev/null 2>&1
  until [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE $SES")" = 0 ] || [ $t -gt 200 ]; do sleep 0.05; t=$((t+1)); done
  if [ $FIX != 0 ]; then
    # DOAR randurile rularii: abonamentul (endpoint-ul RUN), grupul (numele RUN), conturile (id generat SI e-mail RUN)
    $Q -c "DO \$c\$ BEGIN IF to_regclass('public.chat_push_abonamente') IS NOT NULL THEN
          EXECUTE 'DELETE FROM public.chat_push_abonamente WHERE endpoint = ''$EP'''; EXECUTE 'DELETE FROM public.chat_push_setari WHERE user_id IN $UIDS'; END IF; END \$c\$;
      DELETE FROM public.internal_chats WHERE name = '$NGRUP';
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
    log "ATENTIE: dupa curatare: urme=$(urme) istoric=$(istoric), starea difera de cea de pornire; clona NU e la loc"; rc=3
  fi
  # nicio cerere spre chat-push pusa in coada pg_net de proba
  local nq; nq=$($Q -c "SELECT count(*) FROM net.http_request_queue WHERE id > $Q0 AND url LIKE '%/functions/v1/chat-push'" 2>/dev/null)
  [ "$nq" = 0 ] || { log "ATENTIE: $nq cereri spre chat-push in coada pg_net"; [ $rc = 0 ] && rc=1; VERDE=0; }
  if [ $rc = 0 ] && [ $VERDE = 1 ]; then
    iesi 0 "PROBA VERDE 20270313a (rularea $RUN: starea = cea de pornire, zero urme, istoricul curatat, nicio cerere HTTP)"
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
$Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')" >/dev/null || pica "curatarea istoricului"
[ "$(run $M $VM)" = 0 ] && [ "$(aplicata)" = true ] || pica "reaplicare"
testsql 2 || pica "testul SQL dupa reaplicare"
log "   ok: aplicare / test / 11 / revenire verificata / istoric / reaplicare / test"

# ---------- 2. concurenta ----------
log "2. concurenta (migrarea aplicata, fixture sintetic comis, rularea $RUN)"
FIX=2
IDS=$($Q -1 -f - <<SQL
INSERT INTO auth.users (id, email) VALUES ('$(uid 1)', 'c313a-$RUN-1@example.invalid'), ('$(uid 2)', 'c313a-$RUN-2@example.invalid');
INSERT INTO public.profiles (id, email, name, role, is_owner) SELECT u.id, u.email, 'TEST 313A', 'manager_santier', false FROM auth.users u WHERE u.id IN $UIDS
  ON CONFLICT (id) DO UPDATE SET is_owner = false;
INSERT INTO public.internal_chats (name, created_by) VALUES ('$NGRUP', '$(uid 1)');
INSERT INTO public.chat_members (chat_id, user_id, member_role) SELECT c.id, x.u, CASE WHEN x.u = '$(uid 1)'::uuid THEN 'admin' ELSE 'member' END
  FROM public.internal_chats c, (VALUES ('$(uid 1)'::uuid), ('$(uid 2)'::uuid)) x(u) WHERE c.name = '$NGRUP';
INSERT INTO public.chat_push_abonamente (user_id, endpoint, p256dh, auth, cheie_vapid) VALUES ('$(uid 2)', '$EP', repeat('A', 87), repeat('a', 22), repeat('K', 87));
SELECT (SELECT id FROM public.internal_chats WHERE name = '$NGRUP') || ' ' || (SELECT id FROM public.chat_push_abonamente WHERE endpoint = '$EP');
SQL
) || pica "fixture (rezultat necunoscut: curatarea reconciliaza dupa RUN)"
read -r CG AB <<< "$IDS"
[[ "$CG" =~ ^[0-9]+$ && "$AB" =~ ^[0-9]+$ ]] || pica "fixture: id-urile"
FIX=1
MESAJ="INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES ($CG, '$(uid 1)', 'proba $RUN');"
# sesiunea A (coproc): a_trimite <marcaj> <linii...> -> REZ = SQLSTATE-ul ultimei instructiuni (sau TIMEOUT)
a_porneste(){ coproc SA { PGAPPNAME=$APP_A psql -X -q -At -v ON_ERROR_STOP=0 -h "$H" -p "$P" -U postgres -d postgres -f - 2>&1 1>>"$J/a.out"; }
  AIN=${SA[1]}; AOUT=${SA[0]}; APID=$SA_PID; PIDS+=("$APID"); }
a_trimite(){ local m=$1 l; shift; REZ=TIMEOUT; printf '%s\n' "$@" '\warn '"$m"' :SQLSTATE' >&"$AIN"
  while read -r -t 30 -u "$AOUT" l; do echo "A: $l" >> "$LOG"; case "$l" in "$m "*) REZ=${l#"$m "}; return;; esac; done; }
a_inchide(){ printf '%s\n' '\q' >&"$AIN"; wait "$APID"; local rc=$?; PIDS=("${PIDS[@]/$APID}"); [ $rc = 0 ] || pica "sesiunea A a iesit cu $rc"; }
# sesiunea B: tranzactie anulata; iesirea in $J/b_<nume>.out, durata in DUR_MS; linii suplimentare dupa instructiune (ex. numaratori)
b_ruleaza(){ local n=$1 t0; shift; t0=$(date +%s%3N)
  printf '%s\n' "SET lock_timeout = '20s';" "BEGIN;" "$@" "ROLLBACK;" \
    | PGAPPNAME=$APP_B psql -X -q -At -v ON_ERROR_STOP=0 -h "$H" -p "$P" -U postgres -d postgres -f - > "$J/b_$n.out" 2>&1; local rc=$?
  DUR_MS=$(( $(date +%s%3N) - t0 )); cat "$J/b_$n.out" >> "$LOG"; return $rc; }

log "2a. mesaj nou cat abonamentul destinatarului e blocat: mesajul trece repede, fara sarcina"
a_porneste; a_trimite PAS_A1 "BEGIN;" "SELECT 1 FROM public.chat_push_abonamente WHERE id = $AB FOR UPDATE;"
[ "$REZ" = 00000 ] || pica "2a: A nu a blocat abonamentul ($REZ)"
b_ruleaza 2a "$MESAJ" '\warn PAS_B :SQLSTATE' \
  "SELECT 'MESAJE ' || count(*) FROM public.chat_messages WHERE chat_id = $CG;" \
  "SELECT 'SARCINI ' || count(*) FROM public.chat_push_coada q JOIN public.chat_messages m ON m.id = q.mesaj_id WHERE m.chat_id = $CG;"
rcb=$?
[ $rcb = 0 ] || pica "2a: psql B a iesit cu $rcb"
grep -q '^PAS_B 00000' "$J/b_2a.out" || pica "2a: mesajul nu s-a scris"
grep -qx 'MESAJE 1' "$J/b_2a.out" && grep -qx 'SARCINI 0' "$J/b_2a.out" || pica "2a: mesaj / sarcini neasteptate"
[ "$DUR_MS" -lt 2000 ] || pica "2a: mesajul a asteptat $DUR_MS ms"
a_trimite PAS_A2 "ROLLBACK;"; a_inchide
log "   ok 2a: mesajul s-a scris in $DUR_MS ms, notificarea sarita"

log "2b. preluare concurenta: a doua preluare nu ia lotul tinut de prima"
a_porneste; a_trimite PAS_A3 "BEGIN;" "$MESAJ" "SET LOCAL ROLE service_role;" \
  "SELECT 'PRELUAT ' || count(*) FROM public.fn_chat_push_preia(gen_random_uuid(), 50, repeat('K', 87));"
[ "$REZ" = 00000 ] && grep -q '^PRELUAT 1$' "$J/a.out" || pica "2b: A nu a preluat sarcina ($REZ)"
b_ruleaza 2b "SET LOCAL ROLE service_role;" "SELECT 'PRELUAT_B ' || count(*) FROM public.fn_chat_push_preia(gen_random_uuid(), 50, repeat('K', 87));"
rcb=$?
[ $rcb = 0 ] && grep -qx 'PRELUAT_B 0' "$J/b_2b.out" || pica "2b: B a luat ceva / a picat ($rcb)"
[ "$DUR_MS" -lt 2000 ] || pica "2b: B a asteptat $DUR_MS ms"
a_trimite PAS_A4 "ROLLBACK;"; a_inchide
[ "$($Q -c "SELECT count(*) FROM public.chat_messages WHERE chat_id = $CG")" = 0 ] || pica "2b: au ramas mesaje"
log "   ok 2b: B nu a asteptat si nu a luat nimic"

# ---------- 3. curatarea (revenire verificata, apoi istoricul) ----------
log "3. curatarea: fixture, revenire, istoric"
VERDE=1
curata
