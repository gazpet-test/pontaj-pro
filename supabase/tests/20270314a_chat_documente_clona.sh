#!/usr/bin/env bash
# Proba pe CLONA pentru 20270314a (Chat Web Gazpet, documente la agrafa), prin runner-ul REAL (scripts/livrare_migrare.sh). DOAR pe clona:
# CHATDOC_CLONA=da obligatoriu; system_identifier dat ca argument si verificat INAINTE de orice scriere si de armarea curatarii.
# Clona trebuie sa aiba 20270312a APLICATA (ca productia); 20270313a poate fi sau nu aplicata (independente).
# NU depinde de finalurile de linie: orice iesire psql trece prin q() / curat(), care scot CR-urile (psql pe Windows scrie CRLF); fisierele SQL
# sunt LF (.gitattributes), sha256 se calculeaza pe fisierul exact dat runner-ului.
#   P. pre-verificari (nimic scris): clona corecta, drepturile lui postgres cu care proba scrie si curata (fiecare drept SEPARAT; lipsa = mesaj
#      clar, iesire 1), 20270312a aplicata, 20270314a neaplicata, istoricul runner-ului fara 20270314*; identificatorul rularii RUN (6 hex)
#      intra in id-urile conturilor, e-mailuri, numele chat-ului si numele aplicatiei sesiunilor; zero urme cu RUN; apoi se armeaza curatarea.
#   1. aplicare -> testul SQL (esec=0) -> a doua aplicare refuzata (11) -> revenire (cod 0 + starea de pornire) -> curatarea istoricului ->
#      reaplicare -> testul SQL.
#   2. concurenta reala (doua sesiuni psql, acelasi autor), fixture SINTETIC comis (2 conturi, un chat, 4 fisiere incarcate); B asteapta
#      lacatul consultativ al caii (wait_event advisory) cat A isi tine tranzactia:
#      2a. aceeasi cheie + aceeasi cerere: A trimite si tine; B trimite identic -> asteapta; A comite -> B primeste ACELASI mesaj (idempotent);
#          exact un mesaj si un document;
#      2b. acelasi fisier, alta cheie: A trimite si tine; B trimite acelasi fisier cu alta cheie -> asteapta; A comite -> B = 23505, iar
#          mesajul lui B NU ramane (totul intr-o tranzactie);
#      2c. trimitere, apoi stergere: A trimite si tine; B sterge fisierul (DELETE prin politici, ca Storage) -> asteapta; A comite -> B sterge
#          0 randuri, fisierul ramane (mesajul nu ramane fara fisier);
#      2d. stergere, apoi trimitere: A sterge fisierul netrimis si tine; B il trimite -> asteapta; A comite -> B = PT409, niciun mesaj nou.
#   3. curatarea (aceeasi functie si la eroare / intrerupere): opreste sesiunile proprii, sterge DOAR randurile cu RUN (documente, mesaje, fisiere,
#      chat, conturi), revine daca migrarea e aplicata si sterge istoricul DOAR dupa o revenire verificata (cod 0, tabelul disparut, starea de
#      pornire). Revenire picata = istoricul ramane, iesire 3.
# Starea comparata = supabase/tests/20270314a_chat_documente_stare.sql + zero urme cu RUN. NU intra: valorile secventelor.
# Utilizare: CHATDOC_CLONA=da supabase/tests/20270314a_chat_documente_clona.sh <dir_jurnal> <system_identifier> [host] [port]
# Iesire: 0 = PROBA VERDE; 1 = proba picata, clona la loc; 3 = clona NU e la loc. Ultima linie a jurnalului poarta codul ("[iesire N]").
set -u
J=${1:-}; SIST=${2:-}; H=${3:-127.0.0.1}; P=${4:-5434}
[ -n "$J" ] || { echo "PICAT: lipseste <dir_jurnal> (fara jurnal: mesaj doar la consola) [iesire 1]" >&2; exit 1; }
{ mkdir -p "$J" && LOG="$J/proba_20270314a.log" && : > "$LOG"; } 2>/dev/null \
  || { echo "PICAT: dosarul de jurnal '$J' nu se poate scrie (fara jurnal: mesaj doar la consola) [iesire 1]" >&2; exit 1; }
log(){ echo "[$(date +%H:%M:%S)] $*" | tee -a "$LOG"; }
iesi(){ local c=$1; shift; log "$* [iesire $c]"; exit "$c"; }
[ "${CHATDOC_CLONA:-}" = da ] || iesi 1 "PICAT: seteaza CHATDOC_CLONA=da (doar pe clona) - nimic atins"
[[ "$SIST" =~ ^[0-9]+$ ]] || iesi 1 "PICAT: lipseste sau nu e numeric <system_identifier> al clonei - nimic atins"
[[ "$P" =~ ^[0-9]+$ ]] || iesi 1 "PICAT: portul '$P' nu e numeric - nimic atins"
unset PGPASSWORD; export PGCLIENTENCODING=UTF8
CR=$(printf '\r')
# q: o interogare, iesirea fara CR; codul psql pastrat (fara pipe)
q(){ local o rc; o=$(psql -X -q -At -v ON_ERROR_STOP=1 -h "$H" -p "$P" -U postgres -d postgres "$@"); rc=$?; printf '%s' "${o//$CR/}"; return $rc; }
# curat: un fisier de iesire fara CR (pentru grep)
curat(){ tr -d '\r' < "$1"; }
M=supabase/migrations/20270314a_chat_documente.sql; R=supabase/revenire/20270314a_chat_documente_ROLLBACK.sql; T=supabase/tests/20270314a_chat_documente.test.sql
F_STARE=supabase/tests/20270314a_chat_documente_stare.sql
VM=20270314100000; VR=20270314100001
for f in "$M" "$R" "$T" "$F_STARE"; do
  [ -f "$f" ] || iesi 1 "PICAT: lipseste $f (ruleaza din radacina repo-ului) - nimic atins"
  [ -z "$(tr -cd '\r' < "$f")" ] || iesi 1 "PICAT: $f are CR (checkout CRLF); refa-l cu finaluri LF (.gitattributes) - nimic atins"
done
run(){ bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem "$SIST" \
    --tinta-host "$H" --tinta-port "$P" --user postgres >>"$LOG" 2>&1; local rc=$?
  echo "[runner ${1##*/} v$2 -> cod $rc]" >> "$LOG"; echo $rc; }
istoric(){ q -c "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')"; }
aplicata(){ q -c "SELECT (to_regclass('public.chat_documente') IS NOT NULL)::text"; }
stare(){ q -f "$F_STARE"; }
testsql(){ psql -X -q -v ON_ERROR_STOP=1 -h "$H" -p "$P" -U postgres -d postgres -c "SET clona.da = 'da'" -f "$T" > "$J/test_$1.out" 2>&1; local rc=$?
  curat "$J/test_$1.out" | grep -E 'NOTICE:  NU ' >> "$LOG"; curat "$J/test_$1.out" | grep -E 'TEST 20270314a: verificari=' | tail -1 >> "$LOG"
  [ $rc -eq 0 ] && curat "$J/test_$1.out" | grep -qE 'TEST 20270314a: verificari=[0-9]+ esec=0$'; }

# ---------- P. pre-verificari: NIMIC scris, curatarea inca nearmata ----------
[ "$(q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || iesi 1 "PICAT: nu e clona ceruta ($SIST) - nimic atins"
LIPSA=$(q -c "SELECT coalesce(string_agg(x.t || ' ' || x.p, ', ' ORDER BY x.t, x.p), '') FROM (VALUES
    ('auth.users', 'SELECT'), ('auth.users', 'INSERT'), ('auth.users', 'DELETE'), ('public.profiles', 'SELECT'), ('public.profiles', 'INSERT'),
    ('public.profiles', 'UPDATE'), ('public.profiles', 'DELETE'), ('public.internal_chats', 'INSERT'), ('public.internal_chats', 'DELETE'),
    ('public.chat_members', 'INSERT'), ('public.chat_messages', 'DELETE'), ('storage.objects', 'SELECT'), ('storage.objects', 'INSERT'),
    ('storage.objects', 'DELETE'), ('storage.buckets', 'INSERT'), ('storage.buckets', 'DELETE'),
    ('supabase_migrations.schema_migrations', 'SELECT'), ('supabase_migrations.schema_migrations', 'DELETE')) x(t, p)
  WHERE CASE WHEN to_regclass(x.t) IS NULL THEN true ELSE NOT has_table_privilege(x.t, x.p) END" 2>>"$LOG") || iesi 1 "PICAT: drepturile lui postgres nu se pot citi - nimic atins"
[ -z "$LIPSA" ] || iesi 1 "PICAT: postgres nu are pe clona drepturile cu care proba scrie si curata: $LIPSA - nimic atins"
[ "$(q -c "SELECT (obj_description(to_regprocedure('public.fn_chat_creeaza(text,text,text,uuid[])'), 'pg_proc') ~ '^chat_web_20270312a ')::text")" = true ] \
  || iesi 1 "PICAT: 20270312a nu e aplicata pe clona (productia o are) - nimic atins"
[ "$(aplicata)" = false ] || iesi 1 "PICAT: 20270314a e deja aplicata pe clona - nimic atins"
[ "$(istoric)" = 0 ] || iesi 1 "PICAT: istoricul runner-ului are deja $VM / $VR - nimic atins"
RUN=$(q -c "SELECT substr(md5(random()::text || clock_timestamp()::text || pg_backend_pid()::text), 1, 6)")
[[ "$RUN" =~ ^[0-9a-f]{6}$ ]] || iesi 1 "PICAT: identificatorul rularii - nimic atins"
UA="c314a000-0000-4000-8002-${RUN}000001"; UB="c314a000-0000-4000-8002-${RUN}000002"
MAIL="c314a-$RUN-%@example.invalid"; NCHAT="TEST-CHAT-314A-$RUN"; APP_A="c314a_a_$RUN"; APP_B="c314a_b_$RUN"
FPRE="e314a000-0000-4000-8002-${RUN}"; F1="${FPRE}000001"; F2="${FPRE}000002"; F3="${FPRE}000003"; F4="${FPRE}000004"
K1="f314a000-0000-4000-8002-${RUN}000001"; K2="f314a000-0000-4000-8002-${RUN}000002"; K3="f314a000-0000-4000-8002-${RUN}000003"
urme(){ q -c "SELECT (SELECT count(*) FROM auth.users WHERE id IN ('$UA', '$UB') OR email LIKE '$MAIL')
  + (SELECT count(*) FROM public.profiles WHERE id IN ('$UA', '$UB'))
  + (SELECT count(*) FROM public.internal_chats WHERE name = '$NCHAT')
  + (SELECT count(*) FROM storage.objects WHERE bucket_id = 'chat-documente' AND name LIKE '%/$FPRE%')"; }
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
    # DOAR randurile rularii: chat-ul cu numele RUN (mesajele, membrii si documentele pleaca cu el), fisierele cu uuid-urile RUN, conturile RUN
    q -1 -c "DELETE FROM public.internal_chats WHERE name = '$NCHAT' AND description = 'proba 314a $RUN';
      SELECT set_config('storage.allow_delete_query', 'true', true);
      DELETE FROM storage.objects WHERE bucket_id = 'chat-documente' AND name LIKE '%/$FPRE%';
      DELETE FROM public.profiles WHERE id IN ('$UA', '$UB');
      DELETE FROM auth.users WHERE id IN ('$UA', '$UB') AND email LIKE '$MAIL'" >>"$LOG" 2>&1 || log "ATENTIE: stergerea fixture-urilor a picat"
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
    iesi 0 "PROBA VERDE 20270314a (rularea $RUN: starea comparata = cea de pornire, zero urme, istoricul curatat; secventele pot fi avansate)"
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
CX=$(q -1 -f - <<SQL
INSERT INTO auth.users (id, email) VALUES ('$UA', 'c314a-$RUN-a@example.invalid'), ('$UB', 'c314a-$RUN-b@example.invalid');
INSERT INTO public.profiles (id, email, name, role, is_owner) SELECT u.id, u.email, 'TEST 314A', 'manager_santier', false FROM auth.users u WHERE u.id IN ('$UA', '$UB')
  ON CONFLICT (id) DO UPDATE SET is_owner = false;
INSERT INTO public.internal_chats (name, description, created_by) VALUES ('$NCHAT', 'proba 314a $RUN', '$UA');
INSERT INTO public.chat_members (chat_id, user_id, member_role) SELECT c.id, '$UA', 'admin' FROM public.internal_chats c WHERE c.name = '$NCHAT';
INSERT INTO storage.objects (bucket_id, name, owner_id, metadata) SELECT 'chat-documente', c.id || '/' || f.f || '.pdf', '$UA', '{"size": 10, "mimetype": "application/pdf"}'
  FROM public.internal_chats c, (VALUES ('$F1'), ('$F2'), ('$F3'), ('$F4')) f(f) WHERE c.name = '$NCHAT';
SELECT id FROM public.internal_chats WHERE name = '$NCHAT';
SQL
) || pica "fixture (rezultat necunoscut: curatarea reconciliaza dupa RUN)"
[[ "$CX" =~ ^[0-9]+$ ]] || pica "fixture: id-ul chat-ului ($CX)"
FIX=1
CA="SELECT set_config('request.jwt.claim.sub', '$UA', true), set_config('request.jwt.claims', '{\"sub\":\"$UA\",\"role\":\"authenticated\"}', true) \\g /dev/null
SET LOCAL ROLE authenticated;"
trimite(){ echo "SELECT public.fn_chatdoc_trimite($CX, '$CX/$1.pdf', 'proba.pdf', '$2'::uuid) \\g /dev/null"; }
# trimiterea care scrie id-ul primit ("ID <n>") in iesirea sesiunii B
trimite_id(){ echo "SELECT 'ID ' || public.fn_chatdoc_trimite($CX, '$CX/$1.pdf', 'proba.pdf', '$2'::uuid);"; }
# stergerea fisierului prin politici (ca serviciul Storage: DELETE ca authenticated, cu permisiunea de stergere a sesiunii); scrie "STERSE <n>"
sterge(){ echo "SELECT set_config('storage.allow_delete_query', 'true', true) \\g /dev/null
WITH d AS (DELETE FROM storage.objects WHERE bucket_id = 'chat-documente' AND name = '$CX/$1.pdf' RETURNING 1) SELECT 'STERSE ' || count(*) FROM d;"; }
exista(){ q -c "SELECT count(*) FROM storage.objects WHERE bucket_id = 'chat-documente' AND name = '$CX/$1.pdf'"; }
b_rand(){ curat "$J/b_$1.out" | grep -m1 "^$2 " | cut -d' ' -f2; }
K4="f314a000-0000-4000-8002-${RUN}000004"; K5="f314a000-0000-4000-8002-${RUN}000005"
a_porneste(){ coproc SA { PGAPPNAME=$APP_A psql -X -q -At -v ON_ERROR_STOP=0 -h "$H" -p "$P" -U postgres -d postgres -f - 2>&1 1>>"$J/a.out"; }
  AIN=${SA[1]}; AOUT=${SA[0]}; APID=$SA_PID; PIDS+=("$APID"); }
a_trimite(){ local m=$1 l; shift; REZ=TIMEOUT; printf '%s\n' "$@" '\warn '"$m"' :SQLSTATE' >&"$AIN"
  while read -r -t 30 -u "$AOUT" l; do l=${l//$CR/}; echo "A: $l" >> "$LOG"; case "$l" in "$m "*) REZ=${l#"$m "}; return;; esac; done; }
a_inchide(){ printf '%s\n' '\q' >&"$AIN"; wait "$APID"; local rc=$?; PIDS=("${PIDS[@]/$APID}"); [ $rc = 0 ] || pica "sesiunea A a iesit cu $rc"; }
b_ruleaza(){ printf '%s\n' "SET lock_timeout = '20s';" "BEGIN;" "$CA" "$2" '\warn PAS_B :SQLSTATE' "COMMIT;" \
    | PGAPPNAME=$APP_B psql -X -q -At -v ON_ERROR_STOP=0 -h "$H" -p "$P" -U postgres -d postgres -f - > "$J/b_$1.out" 2>&1; }
b_cod(){ curat "$J/b_$1.out" | grep -m1 '^PAS_B ' | cut -d' ' -f2; }
asteapta_b(){ local t=0; until [ "$(q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = '$APP_B' AND datname = current_database()
    AND wait_event_type = 'Lock' AND wait_event = 'advisory'")" = 1 ] || [ $t -gt 300 ]; do sleep 0.05; t=$((t+1)); done; [ $t -le 300 ]; }
numara(){ q -c "SELECT (SELECT count(*) FROM public.chat_messages WHERE chat_id = $CX) || '/' || (SELECT count(*) FROM public.chat_documente WHERE chat_id = $CX)"; }

log "2a. aceeasi cheie, aceeasi cerere: B asteapta, apoi primeste acelasi mesaj; un singur mesaj"
a_porneste; a_trimite PAS_A1 "BEGIN;" "$CA" "$(trimite "$F1" "$K1")"
[ "$REZ" = 00000 ] || pica "2a: A nu a trimis ($REZ)"
b_ruleaza 2a "$(trimite_id "$F1" "$K1")" & BPID=$!; PIDS+=("$BPID")
asteapta_b || pica "2a: B nu asteapta lacatul caii"
a_trimite PAS_A2 "COMMIT;"; [ "$REZ" = 00000 ] || pica "2a: COMMIT-ul lui A ($REZ)"
a_inchide
wait "$BPID"; PIDS=("${PIDS[@]/$BPID}"); curat "$J/b_2a.out" >> "$LOG"
[ "$(b_cod 2a)" = 00000 ] || pica "2a: B a primit $(b_cod 2a), asteptat 00000 (idempotent)"
MA=$(q -c "SELECT id FROM public.chat_messages WHERE client_id = '$K1'")
[[ "$MA" =~ ^[0-9]+$ ]] && [ "$(b_rand 2a ID)" = "$MA" ] || pica "2a: B a primit id-ul $(b_rand 2a ID), mesajul lui A e $MA"
[ "$(numara)" = 1/1 ] || pica "2a: mesaje / documente = $(numara), asteptat 1/1"
log "   ok 2a: acelasi mesaj ($MA), 1 mesaj / 1 document"

log "2b. acelasi fisier, alta cheie: B asteapta, apoi 23505; mesajul lui B nu ramane"
a_porneste; a_trimite PAS_A3 "BEGIN;" "$CA" "$(trimite "$F2" "$K2")"
[ "$REZ" = 00000 ] || pica "2b: A nu a trimis ($REZ)"
b_ruleaza 2b "$(trimite "$F2" "$K3")" & BPID=$!; PIDS+=("$BPID")
asteapta_b || pica "2b: B nu asteapta lacatul caii"
a_trimite PAS_A4 "COMMIT;"; [ "$REZ" = 00000 ] || pica "2b: COMMIT-ul lui A ($REZ)"
a_inchide
wait "$BPID"; PIDS=("${PIDS[@]/$BPID}"); curat "$J/b_2b.out" >> "$LOG"
[ "$(b_cod 2b)" = 23505 ] || pica "2b: B a primit $(b_cod 2b), asteptat 23505"
[ "$(numara)" = 2/2 ] || pica "2b: mesaje / documente = $(numara), asteptat 2/2"
[ "$(q -c "SELECT count(*) FROM public.chat_messages WHERE client_id = '$K3'")" = 0 ] || pica "2b: mesajul lui B a ramas"
log "   ok 2b: 23505, mesajul lui B anulat; 2 mesaje / 2 documente"

log "2c. trimitere tinuta, apoi stergerea fisierului: stergerea asteapta si nu sterge nimic"
a_porneste; a_trimite PAS_A5 "BEGIN;" "$CA" "$(trimite "$F3" "$K4")"
[ "$REZ" = 00000 ] || pica "2c: A nu a trimis ($REZ)"
b_ruleaza 2c "$(sterge "$F3")" & BPID=$!; PIDS+=("$BPID")
asteapta_b || pica "2c: stergerea lui B nu asteapta lacatul caii"
a_trimite PAS_A6 "COMMIT;"; [ "$REZ" = 00000 ] || pica "2c: COMMIT-ul lui A ($REZ)"
a_inchide
wait "$BPID"; PIDS=("${PIDS[@]/$BPID}"); curat "$J/b_2c.out" >> "$LOG"
[ "$(b_cod 2c)" = 00000 ] && [ "$(b_rand 2c STERSE)" = 0 ] || pica "2c: B: cod $(b_cod 2c), sterse $(b_rand 2c STERSE); asteptat 00000 si 0"
[ "$(exista "$F3")" = 1 ] || pica "2c: fisierul mesajului trimis a disparut"
[ "$(numara)" = 3/3 ] || pica "2c: mesaje / documente = $(numara), asteptat 3/3"
log "   ok 2c: 0 sterse, fisierul ramane; 3 mesaje / 3 documente"

log "2d. stergere tinuta, apoi trimiterea fisierului: trimiterea asteapta si primeste PT409"
a_porneste; a_trimite PAS_A7 "BEGIN;" "$CA" "$(sterge "$F4")"
[ "$REZ" = 00000 ] || pica "2d: A nu a sters ($REZ)"
b_ruleaza 2d "$(trimite "$F4" "$K5")" & BPID=$!; PIDS+=("$BPID")
asteapta_b || pica "2d: trimiterea lui B nu asteapta lacatul caii"
a_trimite PAS_A8 "COMMIT;"; [ "$REZ" = 00000 ] || pica "2d: COMMIT-ul lui A ($REZ)"
a_inchide
curat "$J/a.out" | grep -q '^STERSE 1$' || pica "2d: stergerea lui A nu a sters fisierul"
wait "$BPID"; PIDS=("${PIDS[@]/$BPID}"); curat "$J/b_2d.out" >> "$LOG"
[ "$(b_cod 2d)" = PT409 ] || pica "2d: B a primit $(b_cod 2d), asteptat PT409"
[ "$(exista "$F4")" = 0 ] && [ "$(numara)" = 3/3 ] || pica "2d: fisier $(exista "$F4"), mesaje / documente $(numara); asteptat 0 si 3/3"
log "   ok 2d: PT409, niciun mesaj fara fisier; 3 mesaje / 3 documente"

# ---------- 3. curatarea (fixture, revenire verificata, apoi istoricul) ----------
log "3. curatarea: fixture, revenire, istoric"
VERDE=1
curata
