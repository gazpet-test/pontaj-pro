#!/usr/bin/env bash
# Proba pe CLONA pentru 20270313a (Chat Web Gazpet, notificari Web Push), prin runner-ul REAL (scripts/livrare_migrare.sh). DOAR pe clona locala:
# CHAT313A_CLONA=da obligatoriu; system_identifier dat ca argument si verificat INAINTE de orice scriere si de armarea curatarii. Clona e
# folosita EXCLUSIV de proba cat ruleaza. Ruleaza din radacina repo-ului, ca postgres. Cerinte pe clona: 20270312a APLICATA; Vault
# CHAT_PUSH_SECRET de PROBA (64 hex, alt secret decat cel de productie; comanda in docs/chat/CHAT_PUSH.md); pg_net + pg_cron ca pe productie.
# Nicio cerere HTTP nu pleaca: testul SQL se anuleaza; mesajele comise la 2b / 2c se scriu cu abonamentul expirat DOAR in tranzactia lor
# (trigger-ul nu pune nimic in coada si nu cheama edge-ul), sarcinile se scriu direct, iar plasa (cron) e oprita cat exista sarcini comise.
#   P. pre-verificari (nimic scris): clona corecta, drepturile lui postgres, 20270312a aplicata, 20270313a neaplicata, istoricul runner-ului
#      fara 20270313*, secretul de proba; RUN (6 hex) in id-urile conturilor (c313a000-0000-4000-8003-<RUN>xxxxxx), e-mailuri, numele
#      grupului si endpoint-uri; zero urme cu RUN; abia apoi se armeaza curatarea;
#   1. aplicare -> testul SQL (esec=0) -> a doua aplicare refuzata (11) -> revenire verificata (cod 0 + starea de pornire) -> curatarea
#      istoricului runner-ului -> reaplicare -> testul SQL;
#   2. concurenta reala (doua sesiuni psql), migrarea aplicata, fixture SINTETIC comis (2 conturi, un grup, un abonament):
#      2a. mesaj nou cat abonamentul destinatarului e blocat (A: SELECT ... FOR UPDATE pe abonament si tine): B scrie mesajul -> REUSESTE
#          in < 2 s (lock_timeout 200 ms al trigger-ului, eroarea prinsa), fara sarcina in coada; B anuleaza; A anuleaza;
#      2b. plasa oprita (cron.alter_job), doua sarcini COMISE T1 < T2: A preia cu limita 1 -> T1 si tine; B preia cu limita 2 -> exact T2,
#          in < 2 s (SKIP LOCKED); control: B cere T1 FOR UPDATE cu lock_timeout 500 ms -> 55P03 (T1 chiar e blocata); mesajele se sterg;
#      2c. sarcina comisa in lucru (token cunoscut), abonament nereinnoit de 5 zile, A il blocheaza: B scrie rezultatul 410 si COMITE in < 2 s
#          (1 rand), abonamentul ramane neexpirat, sarcina 'esuat / abonament_expirat'; dovada facuta veche de 4 zile; plasa cu abonamentul
#          inca blocat il sare si PASTREAZA dovada; A anuleaza; plasa (fara sarcini de trimis) sterge abonamentul pe baza ei; plasa repornita;
#   3. curatarea (aceeasi functie si la eroare / intrerupere): opreste sesiunile proprii, sterge DOAR randurile cu RUN, reporneste plasa doar
#      fara sarcini de trimis ramase, revine daca migrarea e aplicata si sterge istoricul DOAR dupa o revenire verificata. Revenire picata sau
#      plasa ramasa oprita = istoricul ramane, iesire 3.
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
F_STARE=supabase/tests/20270312a_chat_web_stare.sql; F_CURATA=supabase/tests/20270313a_chat_web_push_clona_curata.sql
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
    ('public.chat_messages', 'INSERT'), ('public.chat_messages', 'DELETE'),
    ('vault.decrypted_secrets', 'SELECT'), ('cron.job', 'SELECT'), ('net.http_request_queue', 'SELECT'),
    ('supabase_migrations.schema_migrations', 'SELECT'), ('supabase_migrations.schema_migrations', 'DELETE')) x(t, p)
  WHERE CASE WHEN to_regclass(x.t) IS NULL THEN true ELSE NOT has_table_privilege(x.t, x.p) END" 2>>"$LOG") || iesi 1 "PICAT: drepturile lui postgres nu se pot citi - nimic atins"
[ -z "$LIPSA" ] || iesi 1 "PICAT: postgres nu are pe clona drepturile cu care proba scrie si curata: $LIPSA - nimic atins"
[ "$($Q -c "SELECT (to_regprocedure('public.fn_chat_creeaza(text,text,text,uuid[])') IS NOT NULL)::text")" = true ] || iesi 1 "PICAT: 20270312a nu e aplicata pe clona - nimic atins"
[ "$($Q -c "SELECT (to_regprocedure('cron.alter_job(bigint,text,text,text,text,boolean)') IS NOT NULL)::text")" = true ] || iesi 1 "PICAT: lipseste cron.alter_job (plasa se opreste cat exista sarcini comise) - nimic atins"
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
# urmele rularii; tabelul abonamentelor se citeste DOAR cand exista (o referinta statica pica la analiza cand migrarea nu e aplicata);
# o citire esuata = "eroare" (diferit de 0: nu trece drept curat)
urme(){ local a b
  a=$($Q -c "SELECT (SELECT count(*) FROM auth.users WHERE id::text LIKE '${CONC}%' OR email LIKE '$MAIL')
    + (SELECT count(*) FROM public.profiles WHERE id::text LIKE '${CONC}%')
    + (SELECT count(*) FROM public.internal_chats WHERE name = '$NGRUP')" 2>>"$LOG") || { echo eroare; return; }
  case "$(aplicata)" in
    false) b=0 ;;
    true) b=$($Q -c "SELECT count(*) FROM public.chat_push_abonamente WHERE endpoint = '$EP'" 2>>"$LOG") || { echo eroare; return; } ;;
    *) echo eroare; return ;;
  esac
  [[ "$a" =~ ^[0-9]+$ && "$b" =~ ^[0-9]+$ ]] || { echo eroare; return; }
  echo $((a + b)); }
[ "$(urme)" = 0 ] || iesi 1 "PICAT: exista deja randuri cu identificatorul $RUN - nimic atins"
S0=$(stare) && [ -n "$S0" ] || iesi 1 "PICAT: starea de pornire nu se poate citi - nimic atins"
Q0=$($Q -c "SELECT coalesce(max(id), 0) FROM net.http_request_queue") || iesi 1 "PICAT: coada pg_net nu se poate citi - nimic atins"
log "rularea $RUN; starea de pornire citita"

# ---------- curatarea unica (armata doar dupa pre-verificari) ----------
PIDS=(); FIX=0; GATA=0; VERDE=0; PLASA_OPRITA=0; JOB=
curata(){
  [ $GATA = 1 ] && return; GATA=1; trap - EXIT INT TERM
  local p rc=0 t=0
  for p in "${PIDS[@]}"; do [ -n "$p" ] && kill "$p" 2>/dev/null; done
  for p in "${PIDS[@]}"; do [ -n "$p" ] && wait "$p" 2>/dev/null; done
  local SES="application_name IN ('$APP_A', '$APP_B') AND datname = current_database() AND pid <> pg_backend_pid()"
  $Q -c "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE $SES" >/dev/null 2>&1
  until [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE $SES")" = 0 ] || [ $t -gt 200 ]; do sleep 0.05; t=$((t+1)); done
  if [ $FIX != 0 ]; then
    # DOAR randurile rularii: abonamentul (endpoint-ul RUN), grupul (numele RUN), conturile (id generat SI e-mail RUN); SQL-ul e in fisierul
    # de curatare (testat pe PGlite), parametrii prin setarile sesiunii
    $Q -c "SELECT set_config('c313a.ep', '$EP', false), set_config('c313a.u1', '$(uid 1)', false), set_config('c313a.u2', '$(uid 2)', false),
             set_config('c313a.grup', '$NGRUP', false), set_config('c313a.mail', '$MAIL', false)" -f "$F_CURATA" >>"$LOG" 2>&1 \
      || log "ATENTIE: stergerea fixture-urilor a picat"
  fi
  # plasa oprita la 2b: repornita DOAR fara sarcini de trimis ramase (altfel ar chema edge-ul); oprita = revenirea refuza (amprenta jobului)
  if [ $PLASA_OPRITA = 1 ]; then
    if [ "$(aplicata)" = true ] && [ "$($Q -c "SELECT count(*) FROM public.chat_push_coada WHERE stare IN ('de_trimis', 'in_lucru')")" = 0 ] \
       && $Q -c "SELECT cron.alter_job($JOB, active := true)" >/dev/null 2>>"$LOG"; then PLASA_OPRITA=0
    else log "ATENTIE: jobul chat_push_plasa ($JOB) a ramas oprit (sarcini ramase sau repornire picata)"; rc=3; fi
  fi
  if [ "$(aplicata)" = true ]; then
    if [ $rc = 0 ] && [ "$(run $R $VR)" = 0 ] && [ "$(aplicata)" = false ] && [ "$(stare)" = "$S0" ]; then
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
# sesiunea B: tranzactie anulata (B_FINAL=COMMIT o comite); iesirea in $J/b_<nume>.out, durata in DUR_MS; linii suplimentare dupa instructiune
b_ruleaza(){ local n=$1 t0 fin=${B_FINAL:-ROLLBACK}; shift; t0=$(date +%s%3N)
  printf '%s\n' "SET lock_timeout = '20s';" "BEGIN;" "$@" "$fin;" \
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

# sarcini COMISE fara apel spre edge: abonamentul e expirat DOAR in tranzactia care scrie mesajele (trigger-ul nu pune nimic in coada si nu
# cheama edge-ul; nicio alta sesiune nu vede expirarea), apoi sarcinile se scriu direct. Plasa e oprita cat exista sarcini comise.
# comise <n> <stare_coada> -> id-urile sarcinilor noi (in ordine), pe o linie
comise(){ $Q -1 -f - <<SQL
UPDATE public.chat_push_abonamente SET expirat_la = now() WHERE id = $AB;
INSERT INTO public.chat_messages (chat_id, sender_id, content) SELECT $CG, '$(uid 1)', 'proba $RUN ' || g FROM generate_series(1, $1) g;
UPDATE public.chat_push_abonamente SET expirat_la = NULL WHERE id = $AB;
INSERT INTO public.chat_push_coada (mesaj_id, abonament_id, stare, token, preluat_la, incercari)
  SELECT m.id, $AB, $2 FROM public.chat_messages m WHERE m.chat_id = $CG AND NOT EXISTS (SELECT 1 FROM public.chat_push_coada q WHERE q.mesaj_id = m.id);
SELECT string_agg(q.id::text, ' ' ORDER BY q.id) FROM public.chat_push_coada q JOIN public.chat_messages m ON m.id = q.mesaj_id
 WHERE m.chat_id = $CG AND q.stare IN ('de_trimis', 'in_lucru');
SQL
}
nescadente(){ $Q -c "SELECT count(*) FROM public.chat_push_coada q WHERE q.stare IN ('de_trimis', 'in_lucru')"; }
sterge_mesaje(){ $Q -c "DELETE FROM public.chat_messages WHERE chat_id = $CG" >/dev/null && [ "$(nescadente)" = 0 ]; }

log "2b. preluare concurenta pe sarcini comise: B nu asteapta sarcina tinuta de A si o ia pe urmatoarea (SKIP LOCKED)"
JOB=$($Q -c "SELECT jobid FROM cron.job WHERE jobname = 'chat_push_plasa'")
[[ "$JOB" =~ ^[0-9]+$ ]] || pica "2b: jobul chat_push_plasa"
PLASA_OPRITA=1
$Q -c "SELECT cron.alter_job($JOB, active := false)" >/dev/null || pica "2b: oprirea plasei"
# o rulare a plasei deja pornita se lasa sa termine
t=0; until [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE state = 'active' AND query LIKE '%fn_chat_push_plasa%' AND pid <> pg_backend_pid()")" = 0 ] || [ $t -gt 100 ]; do sleep 0.1; t=$((t+1)); done
[ $t -le 100 ] || pica "2b: plasa inca ruleaza"
[ "$(nescadente)" = 0 ] || pica "2b: coada nu e goala inainte de proba"
read -r T1 T2 REST <<< "$(comise 2 "'de_trimis', NULL::uuid, NULL::timestamptz, 0")"
[[ "$T1" =~ ^[0-9]+$ && "$T2" =~ ^[0-9]+$ && -z "$REST" ]] || pica "2b: sarcinile comise ($T1 $T2 $REST)"
a_porneste; a_trimite PAS_A3 "BEGIN;" "SET LOCAL ROLE service_role;" \
  "SELECT 'A_IA ' || string_agg(coada_id::text, ' ') FROM public.fn_chat_push_preia(gen_random_uuid(), 1, repeat('K', 87));"
[ "$REZ" = 00000 ] && grep -qx "A_IA $T1" "$J/a.out" || pica "2b: A nu a preluat exact prima sarcina ($REZ)"
b_ruleaza 2b "SET LOCAL ROLE service_role;" \
  "SELECT 'B_IA ' || coalesce(string_agg(coada_id::text, ' '), '-') FROM public.fn_chat_push_preia(gen_random_uuid(), 2, repeat('K', 87));"
rcb=$?
[ $rcb = 0 ] && grep -qx "B_IA $T2" "$J/b_2b.out" || pica "2b: B nu a luat exact a doua sarcina ($rcb)"
[ "$DUR_MS" -lt 2000 ] || pica "2b: B a asteptat $DUR_MS ms"
# control: sarcina lui A e chiar blocata (B ar fi asteptat-o fara SKIP LOCKED)
b_ruleaza 2b_control "SET LOCAL lock_timeout = '500ms';" "SELECT 1 FROM public.chat_push_coada WHERE id = $T1 FOR UPDATE;" '\warn PAS_CTL :SQLSTATE'
grep -q '^PAS_CTL 55P03' "$J/b_2b_control.out" || pica "2b: controlul nu vede sarcina lui A blocata"
a_trimite PAS_A4 "ROLLBACK;"; a_inchide
sterge_mesaje || pica "2b: stergerea mesajelor / au ramas sarcini"
log "   ok 2b: B a sarit sarcina blocata de A ($T1) fara sa astepte ($DUR_MS ms) si a luat-o pe $T2"

log "2c. 404 / 410 cat abonamentul e blocat: rezultatul se scrie fara asteptare, ramane dovada, plasa sterge abonamentul"
TOK=$($Q -c "SELECT gen_random_uuid()")
read -r T3 REST <<< "$(comise 1 "'in_lucru', '$TOK'::uuid, now(), 1")"
[[ "$T3" =~ ^[0-9]+$ && -z "$REST" ]] || pica "2c: sarcina comisa ($T3 $REST)"
# abonamentul nereinnoit de 5 zile (dovada de mai jos ramane valabila si dupa ce o facem veche de 4 zile)
$Q -c "UPDATE public.chat_push_abonamente SET actualizat_la = now() - interval '5 days' WHERE id = $AB" >/dev/null || pica "2c: varsta abonamentului"
a_porneste; a_trimite PAS_A5 "BEGIN;" "SELECT 1 FROM public.chat_push_abonamente WHERE id = $AB FOR UPDATE;"
[ "$REZ" = 00000 ] || pica "2c: A nu a blocat abonamentul ($REZ)"
B_FINAL=COMMIT b_ruleaza 2c "SET LOCAL ROLE service_role;" \
  "SELECT 'REZ ' || public.fn_chat_push_rezultate('$TOK', '[{\"id\": $T3, \"rezultat\": \"abonament_expirat\", \"cod\": \"http_410\"}]'::jsonb);" \
  '\warn PAS_B3 :SQLSTATE'
rcb=$?
[ $rcb = 0 ] && grep -q '^PAS_B3 00000' "$J/b_2c.out" && grep -qx 'REZ 1' "$J/b_2c.out" || pica "2c: rezultatul nu s-a scris ($rcb)"
[ "$DUR_MS" -lt 2000 ] || pica "2c: rezultatul a asteptat $DUR_MS ms"
[ "$($Q -c "SELECT (a.expirat_la IS NULL)::text || ' ' || q.stare || '/' || q.rezultat FROM public.chat_push_coada q JOIN public.chat_push_abonamente a ON a.id = q.abonament_id WHERE q.id = $T3")" = "true esuat/abonament_expirat" ] \
  || pica "2c: sarcina / abonamentul dupa rezultat"
# dovada veche de 4 zile (peste retentia de 3 zile a cozii) cat abonamentul e INCA blocat: plasa il sare (SKIP LOCKED) si NU curata dovada
$Q -c "UPDATE public.chat_push_coada SET terminat_la = now() - interval '4 days' WHERE id = $T3" >/dev/null || pica "2c: varsta dovezii"
[ "$(nescadente)" = 0 ] || pica "2c: sarcini de trimis inainte de plasa (ar chema edge-ul)"
[ "$($Q -c "SELECT public.fn_chat_push_plasa()")" = 0 ] || pica "2c: plasa cu abonamentul blocat"
[ "$($Q -c "SELECT (SELECT count(*) FROM public.chat_push_abonamente WHERE id = $AB) || ' ' || (SELECT count(*) FROM public.chat_push_coada WHERE id = $T3)")" = "1 1" ] \
  || pica "2c: cu abonamentul blocat, plasa trebuia sa-l sara si sa pastreze dovada"
a_trimite PAS_A6 "ROLLBACK;"; a_inchide
[ "$(nescadente)" = 0 ] || pica "2c: sarcini de trimis inainte de plasa (ar chema edge-ul)"
[ "$($Q -c "SELECT public.fn_chat_push_plasa()")" = 0 ] || pica "2c: plasa"
[ "$($Q -c "SELECT count(*) FROM public.chat_push_abonamente WHERE id = $AB")" = 0 ] || pica "2c: plasa nu a sters abonamentul pe baza dovezii pastrate"
sterge_mesaje || pica "2c: stergerea mesajelor"
$Q -c "SELECT cron.alter_job($JOB, active := true)" >/dev/null && PLASA_OPRITA=0 || pica "2c: repornirea plasei"
log "   ok 2c: 410 inregistrat in $DUR_MS ms cu abonamentul blocat, abonamentul sters de plasa pe baza lui, plasa repornita"

# ---------- 3. curatarea (revenire verificata, apoi istoricul) ----------
log "3. curatarea: fixture, revenire, istoric"
VERDE=1
curata
