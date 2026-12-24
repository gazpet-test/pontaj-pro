#!/usr/bin/env bash
# Proba pe CLONA pentru 20270312a (Chat Web Gazpet, baza de date), prin runner-ul REAL (scripts/livrare_migrare.sh). DOAR pe clona locala:
# CHAT312A_CLONA=da obligatoriu; system_identifier dat ca argument si verificat INAINTE de orice scriere si de armarea curatarii.
# Ruleaza din radacina repo-ului, ca postgres.
#   P. pre-verificari (nimic scris): clona corecta, migrarea neaplicata, istoricul runner-ului fara 20270312*, nicio urma a fixture-urilor
#      (conturi c312a000-0000-4000-8002-*, grupuri TEST-CHAT-312A-CONC-*); abia apoi se armeaza curatarea;
#   0. starea de azi: crearea veche a unui grup (insert direct + RETURNING) pica deja pentru un cont care nu e owner (tranzactie anulata);
#   1. aplicare -> testul SQL (esec=0) -> a doua aplicare refuzata (11) -> revenire, verificata (cod 0 + starea de dinainte) -> abia apoi
#      curatarea istoricului runner-ului (ca in scripts/probe/proba_2027*.sh) -> reaplicare -> testul SQL;
#   2. concurenta reala (doua sesiuni psql, bariera pe marcaje \warn), migrarea aplicata, fixture SINTETIC comis (210 conturi, 2 grupuri):
#      2a. plafonul de 200: grup cu 199 de membri; A adauga si tine tranzactia; B adauga si ASTEAPTA lacatul membrilor (pg_stat_activity:
#          wait_event advisory); A comite -> B primeste PT400; raman exact 200;
#      2b. promovari (L06, fara ciclu rand <-> lacat): grup cu 1 admin; A promoveaza X si tine; B promoveaza Y -> refuzat IMEDIAT (55P03
#          CHAT_MEMBRI_OCUPAT, fara asteptare, randul Y eliberat); A promoveaza si Y in aceeasi tranzactie (ar fi ciclul vechi) -> reuseste;
#          A comite; B promoveaza Z -> plafonul de 3 admini de azi (P0001); raman exact 3 admini;
#   3. curatarea (aceeasi functie si la eroare / intrerupere): opreste si asteapta sesiunile proprii, sterge DOAR fixture-urile rularii
#      (id-urile generate; grupurile dupa id, sau dupa numele exacte, verificate absente la pornire), revine daca migrarea e aplicata si
#      sterge istoricul DOAR dupa o revenire verificata (cod 0 + starea de pornire). Revenire picata = istoricul ramane, iesire 3, starea
#      ramasa scrisa in jurnal.
# Ce se compara la final: schema chat-ului (politici, functii, coloane + drepturi, constrangeri, indecsi, trigger-e, RLS + ACL, vederea),
# bucket-ul, datele chat-ului si ale bucket-ului; plus zero urme ale fixture-urilor in auth.users / profiles. Secventele (id-urile) pot fi
# avansate (normal la tranzactii anulate); pentru o clona identica octet cu octet se reface clona din snapshot.
# Reaplicarea dupa o revenire pe PRODUCTIE: runner-ul refuza versiunea deja inregistrata (11) -> versiune noua, decizie separata.
# Utilizare: CHAT312A_CLONA=da supabase/tests/20270312a_chat_web_clona.sh <dir_jurnal> <system_identifier> [host] [port]
# Iesire: 0 = PROBA VERDE; 1 = proba picata, clona la loc; 3 = clona NU e la loc (vezi jurnalul).
set -u
J=${1:?dir jurnal}; SIST=${2:?system_identifier al clonei}; H=${3:-127.0.0.1}; P=${4:-5434}
[ "${CHAT312A_CLONA:-}" = da ] || { echo "PICAT: seteaza CHAT312A_CLONA=da (doar pe clona)"; exit 1; }
mkdir -p "$J"; LOG="$J/proba_20270312a.log"; : > "$LOG"
unset PGPASSWORD; export PGCLIENTENCODING=UTF8
Q="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
M=supabase/migrations/20270312a_chat_web_baza.sql; R=supabase/revenire/20270312a_chat_web_baza_ROLLBACK.sql; T=supabase/tests/20270312a_chat_web.test.sql
VM=20270312100000; VR=20270312100001
CONC="c312a000-0000-4000-8002-"; N200='TEST-CHAT-312A-CONC-200'; NADM='TEST-CHAT-312A-CONC-ADM'; NVECHI='TEST-CHAT-312A-CONC-vechi'
UIDS="(SELECT ('$CONC' || lpad(to_hex(i), 12, '0'))::uuid FROM generate_series(1, 210) i)"
uid(){ printf '%s%012x' "$CONC" "$1"; }
log(){ echo "[$(date +%H:%M:%S)] $*" | tee -a "$LOG"; }
run(){ bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem "$SIST" \
    --tinta-host "$H" --tinta-port "$P" --user postgres >>"$LOG" 2>&1; echo $?; }
istoric(){ $Q -c "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')"; }
aplicata(){ $Q -c "SELECT (to_regprocedure('public.fn_chat_creeaza(text,text,text,uuid[])') IS NOT NULL)::text"; }
urme(){ $Q -c "SELECT (SELECT count(*) FROM auth.users WHERE id::text LIKE '${CONC}%') + (SELECT count(*) FROM public.profiles WHERE id::text LIKE '${CONC}%')
  + (SELECT count(*) FROM public.internal_chats WHERE name IN ('$N200', '$NADM', '$NVECHI'))"; }
REL="('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)"
stare(){ $Q -c "SELECT md5(concat_ws('|',
  (SELECT string_agg(x, ',' ORDER BY x) FROM (SELECT polrelid::regclass::text || '.' || polname || ':' || polcmd::text || ':' || polpermissive::text || ':'
     || coalesce(pg_get_expr(polqual, polrelid), '-') || ':' || coalesce(pg_get_expr(polwithcheck, polrelid), '-') AS x FROM pg_policy
     WHERE polrelid IN $REL OR polrelid IN ('storage.objects'::regclass, 'storage.buckets'::regclass)) s),
  (SELECT string_agg(x, ',' ORDER BY x) FROM (SELECT p.oid::regprocedure::text || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || pg_get_userbyid(p.proowner)
     || ':' || coalesce(p.proacl::text, '-') || ':' || p.prosecdef::text AS x FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname ~ '^(fn_chat_|trg_chat_|fn_is_chat_|fn_is_app_owner|fn_enforce_max_3_admins)') s),
  (SELECT string_agg(x, ',' ORDER BY x) FROM (SELECT attrelid::regclass::text || '.' || attname || ':' || format_type(atttypid, atttypmod) || ':'
     || coalesce(attacl::text, '-') AS x FROM pg_attribute WHERE attrelid IN $REL AND attnum > 0 AND NOT attisdropped) s),
  (SELECT string_agg(x, ',' ORDER BY x) FROM (SELECT conrelid::regclass::text || '.' || conname || ':' || pg_get_constraintdef(oid) AS x FROM pg_constraint WHERE conrelid IN $REL) s),
  (SELECT string_agg(x, ',' ORDER BY x) FROM (SELECT pg_get_indexdef(indexrelid) AS x FROM pg_index WHERE indrelid IN $REL) s),
  (SELECT string_agg(x, ',' ORDER BY x) FROM (SELECT pg_get_triggerdef(oid) AS x FROM pg_trigger WHERE tgrelid IN $REL AND NOT tgisinternal) s),
  (SELECT string_agg(x, ',' ORDER BY x) FROM (SELECT oid::regclass::text || ':' || relrowsecurity::text || ':' || coalesce(relacl::text, '-') AS x FROM pg_class
     WHERE oid IN $REL OR oid IN ('public.v_chat_list'::regclass, 'storage.objects'::regclass)) s),
  (SELECT row(b.public, b.file_size_limit, b.allowed_mime_types)::text FROM storage.buckets b WHERE b.id = 'chat-imagini'),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(c.*)::text, ',' ORDER BY c.id), '')) FROM public.internal_chats c),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(m.id, m.chat_id, m.user_id, m.member_role, m.joined_at, m.last_read_at, m.muted, m.notifications_enabled)::text, ',' ORDER BY m.id), '')) FROM public.chat_members m),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(m.id, m.chat_id, m.sender_id, m.content, m.edited_at, m.deleted, m.created_at, m.imagine_path)::text, ',' ORDER BY m.id), '')) FROM public.chat_messages m),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(o.id, o.name, o.owner_id)::text, ',' ORDER BY o.name), '')) FROM storage.objects o WHERE o.bucket_id = 'chat-imagini')))"; }
# testul SQL: ON_ERROR_STOP 1 (codul de iesire pastrat), verdictul din ultima linie
testsql(){ psql -X -q -v ON_ERROR_STOP=1 -h "$H" -p "$P" -U postgres -d postgres -c "SET clona.da = 'da'" -f "$T" > "$J/test_$1.out" 2>&1; local rc=$?
  grep -E 'NOTICE:  NU ' "$J/test_$1.out" >> "$LOG"; grep -E 'TEST 20270312a: verificari=' "$J/test_$1.out" | tail -1 >> "$LOG"
  [ $rc -eq 0 ] && grep -qE 'TEST 20270312a: verificari=[0-9]+ esec=0' "$J/test_$1.out"; }

# ---------- P. pre-verificari: NIMIC scris, curatarea inca nearmata ----------
[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || { log "PICAT: nu e clona ceruta ($SIST) - nimic atins"; exit 1; }
[ "$(aplicata)" = false ] || { log "PICAT: 20270312a e deja aplicata pe clona - nimic atins"; exit 1; }
[ "$(istoric)" = 0 ] || { log "PICAT: istoricul runner-ului are deja $VM / $VR - nimic atins"; exit 1; }
[ "$(urme)" = 0 ] || { log "PICAT: exista deja conturi ${CONC}* sau grupuri TEST-CHAT-312A-CONC-* - nimic atins"; exit 1; }
S0=$(stare); [ -n "$S0" ] || { log "PICAT: starea de pornire nu se poate citi - nimic atins"; exit 1; }
log "starea de pornire: $S0"

# ---------- curatarea unica (armata doar dupa pre-verificari) ----------
PIDS=(); FIX=0; C200=''; CADM=''; GATA=0; VERDE=0
curata(){
  [ $GATA = 1 ] && return; GATA=1; trap - EXIT INT TERM
  local p rc=0
  for p in "${PIDS[@]}"; do [ -n "$p" ] && kill "$p" 2>/dev/null; done
  for p in "${PIDS[@]}"; do [ -n "$p" ] && wait "$p" 2>/dev/null; done
  # sesiunile server ale rularii (dupa numele aplicatiei) se opresc si se asteapta, ca revenirea (LOCK NOWAIT) sa nu le gaseasca
  $Q -c "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE application_name IN ('c312a_a', 'c312a_b')" >/dev/null 2>&1
  local t=0; until [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name IN ('c312a_a', 'c312a_b')")" = 0 ] || [ $t -gt 200 ]; do sleep 0.05; t=$((t+1)); done
  if [ $FIX = 1 ]; then
    # doar ce a creat rularea: grupurile dupa id (sau dupa numele exacte, absente la pornire), conturile dupa id-urile generate
    $Q -c "DELETE FROM public.internal_chats WHERE id IN (${C200:-0}, ${CADM:-0}) OR name IN ('$N200', '$NADM');
      DELETE FROM public.profiles WHERE id IN $UIDS; DELETE FROM auth.users WHERE id IN $UIDS" >>"$LOG" 2>&1 || log "ATENTIE: stergerea fixture-urilor a picat"
  fi
  if [ "$(aplicata)" = true ]; then
    if [ "$(run $R $VR)" = 0 ] && [ "$(aplicata)" = false ] && [ "$(stare)" = "$S0" ]; then
      $Q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')" >/dev/null
    else
      log "ATENTIE: revenirea a picat sau starea difera - migrarea / istoricul RAMAN (aplicata=$(aplicata), istoric=$(istoric)); clona NU e la loc"; rc=3
    fi
  fi
  if [ $rc = 0 ]; then
    if [ "$(urme)" != 0 ] || [ "$(istoric)" != 0 ] || [ "$(stare)" != "$S0" ]; then
      log "ATENTIE: dupa curatare raman urme=$(urme) istoric=$(istoric) / starea difera; clona NU e la loc"; rc=3
    fi
  fi
  if [ $rc = 0 ] && [ $VERDE = 1 ]; then
    log "PROBA VERDE 20270312a (starea comparata = cea de pornire, fara urme, istoricul curatat; secventele pot fi avansate)"; exit 0
  fi
  [ $rc = 0 ] && { log "proba PICATA, clona la loc"; exit 1; }
  exit $rc
}
pica(){ log "PICAT: $*"; curata; }
trap 'curata' EXIT
trap 'log "intrerupt"; curata' INT TERM

# ---------- 0. azi: crearea veche ----------
log "0. azi: crearea veche (insert direct + RETURNING) de catre un cont care nu e owner (tranzactie anulata)"
UV=$(uid 255)
COD0=$(psql -X -q -At -v ON_ERROR_STOP=0 -h "$H" -p "$P" -U postgres -d postgres 2>&1 <<SQL
BEGIN;
INSERT INTO auth.users (id, email) VALUES ('$UV', 'c312a-vechi@example.invalid');
INSERT INTO public.profiles (id, email, name, role, is_owner) VALUES ('$UV', 'c312a-vechi@example.invalid', 'TEST 312A', 'manager_santier', false)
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
log "2. concurenta (migrarea aplicata, fixture sintetic comis)"
FIX=1
IDS=$($Q -1 -f - <<SQL
INSERT INTO auth.users (id, email) SELECT u, 'c312a-conc-' || right(u::text, 4) || '@example.invalid' FROM $UIDS x(u);
INSERT INTO public.profiles (id, email, name, role, is_owner) SELECT u.id, u.email, 'TEST 312A', 'manager_santier', false FROM auth.users u WHERE u.id IN $UIDS
  ON CONFLICT (id) DO UPDATE SET is_owner = false;
INSERT INTO public.internal_chats (name, created_by) VALUES ('$N200', '$(uid 1)'), ('$NADM', '$(uid 1)');
INSERT INTO public.chat_members (chat_id, user_id, member_role) SELECT c.id, ('$CONC' || lpad(to_hex(i), 12, '0'))::uuid, CASE WHEN i = 1 THEN 'admin' ELSE 'member' END
  FROM public.internal_chats c, generate_series(1, 199) i WHERE c.name = '$N200';
INSERT INTO public.chat_members (chat_id, user_id, member_role) SELECT c.id, ('$CONC' || lpad(to_hex(i), 12, '0'))::uuid, CASE WHEN i = 1 THEN 'admin' ELSE 'member' END
  FROM public.internal_chats c, generate_series(1, 5) i WHERE c.name = '$NADM';
SELECT (SELECT id FROM public.internal_chats WHERE name = '$N200') || ' ' || (SELECT id FROM public.internal_chats WHERE name = '$NADM');
SQL
) || pica "fixture"
read -r C200 CADM <<< "$IDS"
[[ "$C200" =~ ^[0-9]+$ && "$CADM" =~ ^[0-9]+$ ]] || pica "fixture: id-urile grupurilor"
[ "$($Q -c "SELECT count(*) FROM public.chat_members WHERE chat_id = $C200")" = 199 ] || pica "fixture: 199 de membri"
[ "$($Q -c "SELECT count(*) FROM public.chat_members WHERE chat_id = $CADM AND member_role = 'admin'")" = 1 ] || pica "fixture: 1 admin"
CA="SELECT set_config('request.jwt.claim.sub', '$(uid 1)', true), set_config('request.jwt.claims', '{\"sub\":\"$(uid 1)\",\"role\":\"authenticated\"}', true) \\g /dev/null
SET LOCAL ROLE authenticated;"
# sesiunea A (coproc): a_trimite <marcaj> <linii...> -> REZ = SQLSTATE-ul ultimei instructiuni (sau TIMEOUT)
a_porneste(){ coproc SA { PGAPPNAME=c312a_a psql -X -q -At -v ON_ERROR_STOP=0 -h "$H" -p "$P" -U postgres -d postgres -f - 2>&1 1>>"$J/a.out"; }
  AIN=${SA[1]}; AOUT=${SA[0]}; APID=$SA_PID; PIDS+=("$APID"); }
a_trimite(){ local m=$1 l; shift; REZ=TIMEOUT; printf '%s\n' "$@" '\warn '"$m"' :SQLSTATE' >&"$AIN"
  while read -r -t 30 -u "$AOUT" l; do echo "A: $l" >> "$LOG"; case "$l" in "$m "*) REZ=${l#"$m "}; return;; esac; done; }
a_inchide(){ printf '%s\n' '\q' >&"$AIN"; wait "$APID"; local rc=$?; PIDS=("${PIDS[@]/$APID}"); [ $rc = 0 ] || pica "sesiunea A a iesit cu $rc"; }
# sesiunea B: o instructiune intr-o tranzactie anulata; iesirea in $J/b_<nume>.out
b_ruleaza(){ printf '%s\n' "SET lock_timeout = '$3';" "BEGIN;" "$CA" "$2" '\warn PAS_B :SQLSTATE' "ROLLBACK;" \
  | PGAPPNAME=c312a_b psql -X -q -At -v ON_ERROR_STOP=0 -h "$H" -p "$P" -U postgres -d postgres -f - > "$J/b_$1.out" 2>&1; }
b_cod(){ grep -m1 '^PAS_B ' "$J/b_$1.out" | cut -d' ' -f2; }
promoveaza(){ echo "UPDATE public.chat_members SET member_role = 'admin' WHERE chat_id = $CADM AND user_id = '$(uid "$1")';"; }

log "2a. plafonul de 200: B asteapta lacatul membrilor, apoi PT400"
a_porneste; a_trimite PAS_A1 "BEGIN;" "$CA" "INSERT INTO public.chat_members (chat_id, user_id) VALUES ($C200, '$(uid 200)');"
[ "$REZ" = 00000 ] || pica "2a: A nu a adaugat ($REZ)"
b_ruleaza 2a "INSERT INTO public.chat_members (chat_id, user_id) VALUES ($C200, '$(uid 201)');" 20s & BPID=$!; PIDS+=("$BPID")
t=0; until [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = 'c312a_b' AND wait_event_type = 'Lock' AND wait_event = 'advisory'")" = 1 ] || [ $t -gt 300 ]; do sleep 0.05; t=$((t+1)); done
[ $t -le 300 ] || pica "2a: B nu asteapta lacatul membrilor (advisory)"
a_trimite PAS_A2 "COMMIT;"; [ "$REZ" = 00000 ] || pica "2a: COMMIT-ul lui A ($REZ)"
wait "$BPID"; rcb=$?; PIDS=("${PIDS[@]/$BPID}"); cat "$J/b_2a.out" >> "$LOG"
[ $rcb = 0 ] || pica "2a: psql B a iesit cu $rcb"
[ "$(b_cod 2a)" = PT400 ] || pica "2a: B nu a primit PT400 ($(b_cod 2a))"
a_inchide
[ "$($Q -c "SELECT count(*) FROM public.chat_members WHERE chat_id = $C200")" = 200 ] || pica "2a: nu sunt exact 200"
log "   ok 2a: 200 de membri, B refuzat dupa asteptare"

log "2b. promovari: B refuzat imediat cat A tine lacatul; A promoveaza si randul lui B (fara ciclu); plafonul de 3 admini"
a_porneste; a_trimite PAS_A3 "BEGIN;" "$CA" "$(promoveaza 2)"
[ "$REZ" = 00000 ] || pica "2b: A nu a promovat X ($REZ)"
b_ruleaza 2b "$(promoveaza 3)" 5s; rcb=$?; cat "$J/b_2b.out" >> "$LOG"
[ $rcb = 0 ] || pica "2b: psql B a iesit cu $rcb"
[ "$(b_cod 2b)" = 55P03 ] && grep -q 'CHAT_MEMBRI_OCUPAT' "$J/b_2b.out" || pica "2b: B nu a fost refuzat imediat cu CHAT_MEMBRI_OCUPAT ($(b_cod 2b))"
a_trimite PAS_A4 "$(promoveaza 3)"; [ "$REZ" = 00000 ] || pica "2b: A nu a putut promova si randul lui B ($REZ) - ciclu / blocaj"
a_trimite PAS_A5 "COMMIT;"; [ "$REZ" = 00000 ] || pica "2b: COMMIT-ul lui A ($REZ)"
a_inchide
b_ruleaza 2b_plafon "$(promoveaza 4)" 5s; rcb=$?; cat "$J/b_2b_plafon.out" >> "$LOG"
[ $rcb = 0 ] && [ "$(b_cod 2b_plafon)" = P0001 ] && grep -q 'Max 3 admini' "$J/b_2b_plafon.out" || pica "2b: al 4-lea admin nu e refuzat de plafonul de azi"
[ "$($Q -c "SELECT count(*) FROM public.chat_members WHERE chat_id = $CADM AND member_role = 'admin'")" = 3 ] || pica "2b: nu sunt exact 3 admini"
log "   ok 2b: refuz imediat 55P03, fara ciclu, 3 admini"

# ---------- 3. curatarea (revenire verificata, apoi istoricul) ----------
log "3. curatarea: fixture, revenire, istoric"
VERDE=1
curata
