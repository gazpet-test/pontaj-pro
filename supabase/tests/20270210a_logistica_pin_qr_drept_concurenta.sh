#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270210a (Logistica: dreptul separat pentru PIN-urile QR ale șoferilor): sesiuni psql REALE, cu barieră explicită,
# pe un cluster PostgreSQL >= 17 COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta: aici a doua scriere vine cât prima e încă
# necomisă și ține lock-urile (rândul angajatului FOR UPDATE, intrarea necomisă din indexul unic, LOCK-ul NOWAIT al migrării / revenirii).
# Tiparul: supabase/tests/20270206a_ctc_implicite_v2_checklist_unic_concurenta.sh (coproc + \warn + observator pe pg_stat_activity / pg_blocking_pids).
#
# CE ATINGE (exact):
#   * BAZA: creează <nume_baza_noua> (refuză dacă există) și o ȘTERGE la final (DROP DATABASE … WITH (FORCE)), inclusiv la întrerupere (trap).
#   * ROLURI la nivel de CLUSTER: anon, authenticated (NOLOGIN NOINHERIT), service_role (NOLOGIN NOINHERIT BYPASSRLS) și postgres (LOGIN NOSUPERUSER
#     INHERIT CREATEROLE CREATEDB BYPASSRLS, ca pe Supabase) — create DOAR dacă lipsesc și ȘTERSE la final doar cele create aici; apartenențele
#     anon / authenticated / service_role → postgres adăugate aici sunt retrase la final → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da (NU pe clona de producție).
#   * r4 (07.12.2026): TOTUL (fixture, 20261117a, 20270210a, revenirea, sesiunile A / B) rulează ca postgres NOSUPERUSER, rolul de livrare din producție;
#     superuser-ul bootstrap (PGUSER) face DOAR rolurile, baza (proprietar postgres) și curățenia. r3 rula ca superuser și n-a prins refuzul clauzei
#     SET gazpet.* (42501 pe clonă); canarul de la pasul 0 cere ca forma r3 să pice aici exact așa.
#   * FIȘIERE: un folder temporar (mktemp -d) cu SQL-ul extras și jurnalele; șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice.
# CE APLICĂ: fixture-ul probei 20261117a (scripts/test_employees_pii_fixture.sql, app_modules cu coloanele reale din supabase/tests/conturi_schelet_supabase.sql,
#   exact ca proba PGlite) + migrarea 20261117a ÎNTREAGĂ (cu marcajul ei); 20270210a: de la LOCK-ul static până la final ($stare$ + DDL + $post$), cu
#   marcajul runnerului pus de probă (FĂRĂ $pre$: plafonul și pasul L15 v2 sunt ale runnerului). Revenirea: de la LOCK până la final, cu marcajul ei.
#   Aplicarea completă prin runner e pasul SEPARAT al coordonatorului.
#
# CUM SE RULEAZĂ (coordonatorul; cere bash >= 4 (coproc), psql >= 13, python3). Clusterul de probă se inițializează cu ALT bootstrap decât postgres
#   (bootstrap-ul nu poate fi NOSUPERUSER), ex. `initdb -U cp_boot`; PGUSER = acel bootstrap (oid 10); rolul postgres lipsește (îl creează proba) sau
#   există deja NOSUPERUSER; ambele se conectează fără parolă (socket local, trust):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=cp_boot bash supabase/tests/20270210a_logistica_pin_qr_drept_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (linia `TOTUL OK`) ȘI curățenia a reușit; 1 = o așteptare nu se ține sau o curățenie a eșuat; 2 = refuz.
#
# SCENARII (așteptările scrise de mână din antetul migrării; angajații 2 = PIN 111111 activ, 3 = fără PIN, 5 = PIN 333333 inactiv):
#   c_mig_nowait       A: UPDATE direct al owner-ului pe un angajat, NECOMIS (ROW EXCLUSIVE pe employees). B: migrarea → 55P03 IMEDIAT (LOCK … NOWAIT),
#                      nimic schimbat. A ROLLBACK. Apoi migrarea se aplică (COMMIT) și dreptul se acordă lui PE1 / PE2 (editor).
#   c_angajat_valori   (același angajat, valori diferite) A (PE1): fn_pin_qr_scrie(3, seteaza 555555, citit NULL / false) NECOMIS. B (PE2): aceeași citire,
#                      PIN 666666 → AȘTEAPTĂ rândul (FOR UPDATE, blocat de A). A COMMIT → B PT409 (CAS), PIN-ul lui 3 = 555555.
#   c_angajat_reluare  (același angajat, aceeași cerere) A (PE1): fn_pin_qr_scrie(3, seteaza 777777, citit 555555 / true) NECOMIS. B (PE2): aceeași cerere →
#                      AȘTEAPTĂ. A COMMIT → B 00000 cu schimbat = false (reluarea nu scrie), PIN-ul lui 3 = 777777.
#   c_pin_angajati     (angajați diferiți, același PIN) A (PE1): 3 → 888888 NECOMIS. B (PE2): 5 → 888888 → AȘTEAPTĂ (intrarea necomisă din indexul
#                      unic). A COMMIT → B 23505 cu mesajul „deja folosit”, 5 neschimbat (333333 inactiv).
#   c_pin_rollback     A (PE1): 3 → 121212 NECOMIS. B (PE2): 5 → 121212 → AȘTEAPTĂ. A ROLLBACK → B 00000, 5 = 121212 activ, 3 rămâne 888888.
#   c_direct_vs_rpc    A (owner, UPDATE DIRECT): 2 → 343434 NECOMIS. B (PE2, RPC): 3 → 343434 → AȘTEAPTĂ (indexul). A COMMIT → B 23505 (indexul acoperă și
#                      calea directă, L07).
#   c_rev_nowait       A (PE1, RPC): 3 → 565656 NECOMIS. B: revenirea → 55P03 IMEDIAT, nimic schimbat. A ROLLBACK.
#   c_revenire         dreptul retras (pas separat), apoi revenirea → 00000: funcțiile, indexul, cheia scoase; garda = 20261117a; PIN-urile scrise rămân.
# Rezultatele sesiunii A se citesc prin `\gset` + `\warn REZ_<marcaj>` pe stderr, niciodată din stdout-ul formatat al lui psql.
set -u
set -o pipefail

if [ "${CP_CLUSTER_DISPENSABIL:-}" != "da" ]; then
  echo "refuz: scriptul creeaza / sterge o baza si poate crea roluri la nivel de CLUSTER; ruleaza-l DOAR pe un cluster complet dispensabil, cu CP_CLUSTER_DISPENSABIL=da" >&2
  exit 2
fi
if [ $# -ne 1 ] || ! [[ "$1" =~ ^[a-z][a-z0-9_]{2,40}$ ]]; then echo "folosire: CP_CLUSTER_DISPENSABIL=da $0 <nume_baza_noua (a-z0-9_)>" >&2; exit 2; fi
BAZA="$1"
RADACINA="$(cd "$(dirname "$0")/../.." && pwd)"
FIX="$RADACINA/scripts/test_employees_pii_fixture.sql"
SCH="$RADACINA/supabase/tests/conturi_schelet_supabase.sql"
PII="$RADACINA/supabase/migrations/20261117a_employees_pii.sql"
MIG="$RADACINA/supabase/migrations/20270210a_logistica_pin_qr_drept.sql"
REV="$RADACINA/supabase/revenire/20270210a_logistica_pin_qr_drept_ROLLBACK.sql"
for f in "$FIX" "$SCH" "$PII" "$MIG" "$REV"; do [ -r "$f" ] || { echo "lipseste $f" >&2; exit 2; }; done
command -v python3 > /dev/null || { echo "refuz: python3 lipseste (extragerea SQL-ului)" >&2; exit 2; }
export PGCLIENTENCODING=UTF8

# ADMIN = superuser-ul BOOTSTRAP (PGUSER, ≠ postgres): DOAR roluri, baza, curățenie. Toate celelalte conexiuni = postgres NOSUPERUSER (export mai jos).
ADMIN="${PGUSER:-}"
if [ -z "$ADMIN" ] || [ "$ADMIN" = postgres ] || ! [[ "$ADMIN" =~ ^[a-z_][a-z0-9_]{0,40}$ ]]; then
  echo "refuz: PGUSER trebuie sa fie superuser-ul BOOTSTRAP al clusterului de proba, altul decat postgres (initdb -U cp_boot; vezi antetul)" >&2; exit 2
fi
PSM=(psql -X -q -w -v ON_ERROR_STOP=1 -U "$ADMIN" -d postgres)
VERS_CLIENT="$(psql --version 2>/dev/null | sed -n 's/^psql (PostgreSQL) \([0-9]*\).*/\1/p')"
if [ -z "$VERS_CLIENT" ] || [ "$VERS_CLIENT" -lt 13 ]; then echo "refuz: psql >= 13; gasit: $(psql --version 2>&1)" >&2; exit 2; fi
PRE="$("${PSM[@]}" -tAc "SELECT current_setting('server_version_num')::int >= 170000, (SELECT oid = 10 AND rolsuper FROM pg_roles WHERE rolname = current_user), coalesce((SELECT CASE WHEN oid = 10 THEN 'bootstrap' WHEN rolsuper THEN 'super' WHEN NOT rolcanlogin THEN 'fara_login' ELSE 'nosuper' END FROM pg_roles WHERE rolname = 'postgres'), 'lipsa'), EXISTS (SELECT 1 FROM pg_database WHERE datname = '$BAZA')")" || { echo "refuz: nu ma pot conecta ca $ADMIN la baza postgres" >&2; exit 2; }
case "$PRE" in
  t\|t\|lipsa\|f|t\|t\|nosuper\|f) ;;
  t\|t\|*\|t) echo "refuz: baza $BAZA exista deja (aleg alt nume; nu sterg nimic existent)" >&2; exit 2;;
  t\|t\|*) echo "refuz: rolul postgres exista, dar nu e un rol LOGIN NOSUPERUSER (primit: $PRE); proba nu-l demoteaza" >&2; exit 2;;
  *) echo "refuz: cere PostgreSQL >= 17 si PGUSER = superuser-ul bootstrap (oid 10) (primit: $PRE)" >&2; exit 2;;
esac
ROL_ALTFEL="$("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' ' ORDER BY rolname), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') AND (rolsuper OR rolinherit OR rolcanlogin OR rolbypassrls IS DISTINCT FROM (rolname = 'service_role'))")" || exit 2
if [ -n "$ROL_ALTFEL" ]; then echo "refuz: rolurile existente $ROL_ALTFEL au alte atribute decat scheletul (superuser / INHERIT / LOGIN / BYPASSRLS); nu le ating" >&2; exit 2; fi

D="$(mktemp -d -t cp_pinqr_XXXXXX)"
A_OUT="$D/A.stdout.log"; A_ERR="$D/A.stderr.log"; B_TOT="$D/B.toate.log"
: > "$A_ERR"; : > "$B_TOT"
BAZA_CREATA=0; A_DESCHIS=0; esec=0
B_PIDS=()
ROLURI_CREATE=()
MEMB_ADAUGATE=()
curatenie() {
  local cod=$?
  trap - EXIT INT TERM
  if [ "$cod" != 0 ] || [ "$esec" != 0 ]; then
    echo "── sesiunea A (stderr, ultimele 40) ──"; tail -n 40 "$A_ERR" 2>/dev/null
    echo "── sesiunile B (ultimele 80) ──"; tail -n 80 "$B_TOT" 2>/dev/null
  fi
  if [ "$A_DESCHIS" = 1 ]; then { printf '%s\n' 'ROLLBACK;' '\q' >&"$A_IN"; } 2>/dev/null || true; wait "$A_PID_C" 2>/dev/null || true; fi
  local p; for p in "${B_PIDS[@]}"; do kill "$p" 2>/dev/null || true; wait "$p" 2>/dev/null || true; done
  if [ "$BAZA_CREATA" = 1 ]; then
    if "${PSM[@]}" -c "DROP DATABASE \"$BAZA\" WITH (FORCE)" > /dev/null; then echo "  OK  curatenie: DROP DATABASE $BAZA"; else echo "  NU  curatenie: DROP DATABASE $BAZA a esuat (de sters manual)"; cod=1; fi
  fi
  local r i
  for r in "${MEMB_ADAUGATE[@]}"; do
    if "${PSM[@]}" -c "REVOKE \"$r\" FROM postgres" > /dev/null; then echo "  OK  curatenie: REVOKE $r FROM postgres (adaugata aici)"; else echo "  NU  curatenie: REVOKE $r FROM postgres a esuat (de retras manual)"; cod=1; fi
  done
  for ((i = ${#ROLURI_CREATE[@]} - 1; i >= 0; i--)); do
    r="${ROLURI_CREATE[$i]}"
    if "${PSM[@]}" -c "DROP ROLE IF EXISTS \"$r\"" > /dev/null; then echo "  OK  curatenie: DROP ROLE IF EXISTS $r (lipsea inainte)"; else echo "  NU  curatenie: DROP ROLE $r a esuat (de sters manual)"; cod=1; fi
  done
  rm -rf "$D"
  if [ "$cod" = 0 ] && [ "$esec" != 0 ]; then cod=1; fi
  if [ "$cod" = 0 ]; then echo "TOTUL OK"; else echo "ESEC: $esec abateri (cod $cod)"; fi
  exit "$cod"
}
trap curatenie EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

ok() { if [ "$1" = 0 ]; then echo "  OK  $2"; else echo "  NU  $2"; esec=$((esec + 1)); fi; }
astept() { if [ "$2" = "$1" ]; then echo "      ok  $3 → $2"; else echo "  NU  $3 → $2 (astepta $1)"; esec=$((esec + 1)); fi; }
contine() { case "$2" in *"$1"*) echo "      ok  $3 → contine «$1»";; *) echo "  NU  $3 → «$2» (astepta sa contina «$1»)"; esec=$((esec + 1));; esac; }
q() { psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "$1"; }
# conturile: fixture-ul are 1..9 (2 = owner); PE1 / PE2 = dreptul PIN editor (acordat după migrare)
U_OWNER=00000000-0000-0000-0000-000000000002; U_PE1=00000000-0000-0000-0000-000000000010; U_PE2=00000000-0000-0000-0000-000000000011
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }
# scrierea prin RPC: <angajat> <actiune> <pin|NULL> <pin_citit|NULL> <activ_citit> → rezultatul „schimbat” (t / f)
scrie_sql() { printf "SELECT (public.fn_pin_qr_scrie(%s, '%s', %s, %s, %s) ->> 'schimbat')::boolean AS rez" "$1" "$2" "$3" "$4" "$5"; }   # boolean: psql tipărește t / f
pin() { q "SELECT coalesce(qr_pin, '-') || '|' || qr_pin_active FROM public.employees WHERE id = $1"; }
STARE_MIG="SELECT (SELECT count(*) FROM pg_proc WHERE proname LIKE 'fn\_pin\_qr\_%') || '|' || (to_regclass('public.employees_qr_pin_activ_uq') IS NOT NULL)::int || '|' || (SELECT count(*) FROM public.app_modules WHERE key = 'pin_qr_soferi') || '|' || (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = 'public.fn_employees_pii_write_guard()'::regprocedure)"
GARDA_VECHE=8c75a84f69b4386a6690b54d596f84b4
GARDA_NOUA=14702863e9e216715ab9b18ae2cf17de
MARCAJ_MIG="SELECT set_config('gazpet.livrare_migrare', '20270210a_logistica_pin_qr_drept:' || txid_current(), true);"
MARCAJ_REV="SELECT set_config('gazpet.livrare_migrare', '20270210a_logistica_pin_qr_drept_ROLLBACK:' || txid_current(), true);"

echo "0. baza de unica folosinta (proprietar postgres NOSUPERUSER): fixture-ul 20261117a + migrarea 20261117a; 20270210a si revenirea extrase"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' '), '') FROM pg_roles WHERE rolname IN ('postgres', 'anon', 'authenticated', 'service_role')") "
for r in postgres anon authenticated service_role; do
  case "$EXISTENTE" in *" $r "*) continue;; esac
  case "$r" in postgres) atr='LOGIN NOSUPERUSER INHERIT CREATEROLE CREATEDB BYPASSRLS';; service_role) atr='NOLOGIN NOINHERIT BYPASSRLS';; *) atr='NOLOGIN NOINHERIT';; esac
  if "${PSM[@]}" -c "CREATE ROLE \"$r\" $atr" > /dev/null; then ROLURI_CREATE+=("$r"); else echo "refuz: CREATE ROLE $r a esuat" >&2; exit 2; fi
done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
# apartenențele rolurilor API la postgres (ca pe Supabase: postgres face SET ROLE authenticated în probă); doar cele lipsă, retrase la final
for r in anon authenticated service_role; do
  if [ "$("${PSM[@]}" -tAc "SELECT pg_has_role('postgres', '$r', 'MEMBER')")" = t ]; then continue; fi
  if "${PSM[@]}" -c "GRANT \"$r\" TO postgres" > /dev/null; then MEMB_ADAUGATE+=("$r"); else echo "refuz: GRANT $r TO postgres a esuat" >&2; exit 2; fi
done
if "${PSM[@]}" -c "CREATE DATABASE \"$BAZA\" OWNER postgres" > /dev/null; then BAZA_CREATA=1; ok 0 "CREATE DATABASE $BAZA OWNER postgres"; else echo "refuz: CREATE DATABASE $BAZA a esuat" >&2; exit 2; fi
export PGUSER=postgres
# rolul de livrare (L25): de aici încolo, fiecare conexiune e postgres NOSUPERUSER; canarul = forma r3 (clauza SET gazpet.* pe funcție) pică 42501
astept "postgres|false|false" "$(q "SELECT current_user || '|' || (SELECT rolsuper FROM pg_roles WHERE rolname = current_user)::text || '|' || has_parameter_privilege('postgres', 'gazpet.pin_qr_scriere', 'SET')::text")" "conexiunile probei = postgres NOSUPERUSER, fara SET pe parametru"
CANAR="$(psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -c "CREATE FUNCTION public.canar_r3() RETURNS int LANGUAGE sql SET gazpet.pin_qr_scriere = 'fn_pin_qr_scrie' AS 'SELECT 1'; DROP FUNCTION public.canar_r3();" 2>&1)"
contine 'permission denied to set parameter "gazpet.pin_qr_scriere"' "$CANAR" "canarul: clauza SET gazpet.* (forma r3) refuzata ca pe clona"
[ "$esec" = 0 ] || exit 1
python3 - "$FIX" "$SCH" "$PII" "$MIG" "$REV" "$D" <<'PY'
import sys
fix, sch, pii, mig, rev, d = sys.argv[1:7]
citeste = lambda p: open(p, encoding='utf-8').read().replace('\r', '')
FX, SC, PI, MG, RV = map(citeste, (fix, sch, pii, mig, rev))
VECHI = 'CREATE TABLE public.app_modules(key text PRIMARY KEY);\n'
if FX.count(VECHI) != 1: sys.exit('fixture: app_modules nu apare exact o data')
i = SC.index('CREATE TABLE public.app_modules ('); j = SC.index(');\n', i) + 3
INS = "INSERT INTO app_modules VALUES('magazie'),('logistica');"
if FX.count(INS) != 1: sys.exit('fixture: INSERT-ul app_modules nu apare exact o data')
fixture = FX.replace(VECHI, SC[i:j]).replace(INS, "INSERT INTO app_modules (key, name, is_active) VALUES ('magazie', 'magazie', true), ('logistica', 'logistica', true);")
roluri = "GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;\n"
scrie = lambda n, t: open(d + '/' + n, 'w', encoding='utf-8', newline='\n').write(t)   # LF și pe Windows (corpurile funcțiilor = cele din fișiere)
scrie('schelet.sql', roluri + fixture)
scrie('pii.sql',"SELECT set_config('gazpet.livrare_migrare', '20261117a_employees_pii:' || txid_current(), true);\n" + PI)
LOCK = 'LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE NOWAIT;'
SETARI = "SET LOCAL lock_timeout = '100ms';\nSET LOCAL search_path = public, pg_temp;\n"
for t, nume in ((MG, 'migrarea'), (RV, 'revenirea')):
    if t.count('\n' + LOCK + '\n') != 1 or t.count('\nLOCK TABLE ') != 1: sys.exit(nume + ': LOCK-ul static nu apare exact o data')
m = SETARI + MG[MG.index('\n' + LOCK + '\n') + 1:]
r = SETARI + RV[RV.index('\n' + LOCK + '\n') + 1:]
for ddl, nume in ((m, 'migrarea'), (r, 'revenirea')):
    for interzis in ('DO $pre$', "current_setting('gazpet.plafon_tranzactie'", 'ag_ina_'):
        if interzis in ddl: sys.exit(nume + ': sectiunea extrasa contine o garda a runnerului: ' + interzis)
if m.count('CREATE FUNCTION public.fn_pin_qr_') != 3 or m.count('CREATE OR REPLACE FUNCTION public.fn_employees_pii_write_guard()') != 1 or m.count('\nCREATE UNIQUE INDEX employees_qr_pin_activ_uq ON public.employees USING btree (qr_pin) WHERE qr_pin_active;\n') != 1 or 'DO $post$' not in m: sys.exit('migrarea extrasa: forma neasteptata')
if r.count('DROP FUNCTION public.fn_pin_qr_') != 3 or r.count('CREATE OR REPLACE FUNCTION public.fn_employees_pii_write_guard()') != 1 or r.count('DROP INDEX public.') != 1 or 'DO $post$' not in r: sys.exit('revenirea extrasa: forma neasteptata')
scrie('mig.sql', m)
scrie('rev.sql', r)
print('     extras: schelet %d, 20261117a %d, 20270210a %d, revenirea %d caractere' % (len(fixture), len(PI), len(m), len(r)))
PY
ok $? "SQL-ul extras (fixture-ul, 20261117a, 20270210a de la LOCK, revenirea de la LOCK)"
[ "$esec" = 0 ] || exit 1
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/schelet.sql" > /dev/null; ok $? "fixture-ul"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/pii.sql" > /dev/null; ok $? "migrarea 20261117a (o tranzactie, cu marcajul ei)"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<SQL > /dev/null
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
INSERT INTO auth.users (id) VALUES ('$U_PE1'), ('$U_PE2');
INSERT INTO public.profiles (id) VALUES ('$U_PE1'), ('$U_PE2');
INSERT INTO public.employees (name, department, functie, active, qr_pin, qr_pin_active) VALUES
  ('SOFER DOI', 'LOG', 'Sofer', true, '111111', true), ('SOFER TREI', 'LOG', 'Sofer', true, NULL, false),
  ('FOST SOFER', 'LOG', 'Sofer', false, '222222', true), ('SOFER CINCI', 'LOG', 'Sofer', true, '333333', false);
SQL
ok $? "datele sintetice (angajatii 2..5, conturile PE1 / PE2), privilegiile implicite Supabase"
astept "0|0|0|$GARDA_VECHE" "$(q "$STARE_MIG")" "starea de pornire: fara 20270210a, garda 20261117a"
astept '111111|true -|false 333333|false' "$(pin 2) $(pin 3) $(pin 5)" "PIN-urile de pornire (2, 3, 5)"
[ "$esec" = 0 ] || exit 1

# ── sesiunea A (coproc), sesiunile B (fundal), observatorul ──
A_IN=''; A_FD_OUT=''; A_PID_C=''
deschideA() { coproc A { PGAPPNAME=cp_A psql -X -q -w -v ON_ERROR_STOP=0 -d "$BAZA" -f - 2>&1 1>"$A_OUT"; }; A_IN="${A[1]}"; A_FD_OUT="${A[0]}"; A_PID_C="$A_PID"; A_DESCHIS=1; }
asteaptaA() {
  local marcaj="$1" linie; A_STARE=''
  while IFS= read -r -t 60 -u "$A_FD_OUT" linie; do printf '%s\n' "$linie" >> "$A_ERR"; case "$linie" in "$marcaj "*) A_STARE="${linie#"$marcaj" }"; return 0;; esac; done
  A_STARE='FARA_RASPUNS'; return 1
}
pasA() { local marcaj="$1"; shift; printf '%s\n' "$@" "\\warn $marcaj :SQLSTATE" >&"$A_IN"; asteaptaA "$marcaj"; }
inchideA() { local linie; { printf '%s\n' '\q' >&"$A_IN"; } 2>/dev/null || true; while IFS= read -r -t 60 -u "$A_FD_OUT" linie 2>/dev/null; do printf '%s\n' "$linie" >> "$A_ERR"; done; wait "$A_PID_C" 2>/dev/null; A_DESCHIS=0; }
rezA() { sed -n "s/^REZ_$1 //p" "$A_ERR" | tail -n 1; }
pornesteB() {   # <eticheta> <prolog rol> <instructiune>
  local e="$1"
  printf '%s\n' "SET lock_timeout = '30s';" "SET default_transaction_isolation = 'read committed';" "BEGIN;" "$2" "$3" "\\echo B_REZ :SQLSTATE" "\\echo B_MSG :LAST_ERROR_MESSAGE" "COMMIT;" "\\echo B_COMMIT :SQLSTATE" > "$D/B_$e.sql"
  PGAPPNAME="cp_B_$e" psql -X -q -w -v ON_ERROR_STOP=0 -d "$BAZA" -tA -f "$D/B_$e.sql" > "$D/B_$e.log" 2>&1 &
  B_PIDS+=($!)
}
asteaptaBtoate() { local p; for p in "${B_PIDS[@]}"; do wait "$p" 2>/dev/null; done; B_PIDS=(); }
rezB() {   # <eticheta> → B_STARE, B_MSG, B_REZULTAT
  local e="$1"
  { echo "── B_$e ──"; cat "$D/B_$e.log"; } >> "$B_TOT"
  B_STARE="$(sed -n 's/^B_REZ //p' "$D/B_$e.log" | tail -n 1)"; [ -n "$B_STARE" ] || B_STARE='FARA_MARCAJ'
  B_MSG="$(sed -n 's/^B_MSG //p' "$D/B_$e.log" | tail -n 1)"
  B_REZULTAT="$(grep -v '^B_' "$D/B_$e.log" | grep -v '^$' | grep -v '^SET$' | tail -n 1)"
}
# o migrare / revenire rulată ca sesiune B separată, cu ON_ERROR_STOP=1 (refuzul se testează în proces separat): → B_LOG, durata în ms
ruleazaB_fisier() {   # <eticheta> <prolog> <fisier>
  local e="$1"
  printf '%s\n' "BEGIN;" "$2" "\\i $3" "\\echo B_REZ :SQLSTATE" "ROLLBACK;" > "$D/B_$e.sql"
  local t0 t1; t0=$(date +%s%N)
  PGAPPNAME="cp_B_$e" psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tA -f "$D/B_$e.sql" > "$D/B_$e.log" 2>&1
  t1=$(date +%s%N); B_MS=$(( (t1 - t0) / 1000000 ))
  { echo "── B_$e ──"; cat "$D/B_$e.log"; } >> "$B_TOT"
  B_LOG="$(cat "$D/B_$e.log")"
}
# observatorul: <n> sesiuni cp_B_* asteapta pe un lock si cel putin una e blocata CHIAR de A
bariera() {
  local n="${1:-1}" r
  r="$(psql -X -q -w -d "$BAZA" -tAc "DO \$o\$ DECLARE i int := 0; BEGIN LOOP PERFORM pg_stat_clear_snapshot(); EXIT WHEN (SELECT count(*) FROM pg_stat_activity b WHERE b.datname = current_database() AND b.application_name LIKE 'cp\_B\_%' AND b.wait_event_type = 'Lock') = $n AND EXISTS (SELECT 1 FROM pg_stat_activity b WHERE b.application_name LIKE 'cp\_B\_%' AND b.wait_event_type = 'Lock' AND EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.application_name = 'cp_A' AND a.pid = ANY (pg_blocking_pids(b.pid)))); i := i + 1; IF i > 1500 THEN RAISE EXCEPTION 'cp_B_* nu asteapta (% pe Lock) pe un lock tinut de cp_A (30 s)', $n; END IF; PERFORM pg_sleep(0.02); END LOOP; END \$o\$; SELECT 'BARIERA_OK';" 2>&1)"
  astept BARIERA_OK "$r" "observatorul: $n sesiune B asteapta pe Lock, blocata de A (pg_blocking_pids)"
}
for v in U_OWNER U_PE1 U_PE2 GARDA_VECHE GARDA_NOUA; do [ -n "${!v:-}" ] || { echo "refuz: variabila $v a probei nu e definita" >&2; exit 2; }; done

echo "c_mig_nowait: A face un UPDATE direct NECOMIS pe employees; B ruleaza migrarea → 55P03 imediat, nimic schimbat"
{
  deschideA
  pasA M0a "BEGIN;" "$(ca $U_OWNER)" "UPDATE public.employees SET functie = 'Sofer' WHERE id = 3;"; astept 00000 "$A_STARE" "A: UPDATE-ul direct, NECOMIS"
  ruleazaB_fisier mig0 "$MARCAJ_MIG" "$D/mig.sql"
  contine 'could not obtain lock' "$B_LOG" "B: migrarea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s"
  pasA M0b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  inchideA
  astept "0|0|0|$GARDA_VECHE" "$(q "$STARE_MIG")" "20270210a neaplicata dupa refuz"
}
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -c "$MARCAJ_MIG" -f "$D/mig.sql" > /dev/null; ok $? "migrarea 20270210a aplicata (COMMIT)"
astept "3|1|1|$GARDA_NOUA" "$(q "$STARE_MIG")" "dupa migrare: 3 functii, indexul, cheia, garda noua"
q "INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$U_PE1', 'pin_qr_soferi', 'editor'), ('$U_PE2', 'pin_qr_soferi', 'editor')" > /dev/null; ok $? "dreptul pin_qr_soferi (editor) acordat lui PE1 / PE2 (pasul separat al coordonatorului)"
[ "$esec" = 0 ] || exit 1

echo "c_angajat_valori: A seteaza 555555 pe 3 NECOMIS; B (aceeasi citire) seteaza 666666 → asteapta randul; A COMMIT → B PT409"
{
  deschideA
  pasA V1a "BEGIN;" "$(ca $U_PE1)" "$(scrie_sql 3 seteaza "'555555'" NULL false)" '\gset' '\warn REZ_V1a :rez'; astept 00000 "$A_STARE" "A: setarea NECOMISA"; astept t "$(rezA V1a)" "A: schimbat = t"
  pornesteB v1 "$(ca $U_PE2)" "$(scrie_sql 3 seteaza "'666666'" NULL false);"
  bariera 1
  pasA V1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB v1
  astept PT409 "$B_STARE" "B: CAS — valoarea citita (fara PIN) nu mai e cea din BD"
  inchideA
  astept '555555|true' "$(pin 3)" "PIN-ul lui 3 = cel al lui A"
}

echo "c_angajat_reluare: A seteaza 777777 pe 3 NECOMIS; B trimite ACEEASI cerere → asteapta; A COMMIT → B 00000, schimbat = f"
{
  deschideA
  pasA R1a "BEGIN;" "$(ca $U_PE1)" "$(scrie_sql 3 seteaza "'777777'" "'555555'" true)" '\gset' '\warn REZ_R1a :rez'; astept 00000 "$A_STARE" "A: setarea NECOMISA"; astept t "$(rezA R1a)" "A: schimbat = t"
  pornesteB r1 "$(ca $U_PE2)" "$(scrie_sql 3 seteaza "'777777'" "'555555'" true);"
  bariera 1
  pasA R1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB r1
  astept 00000 "$B_STARE" "B: reluarea trece"; astept f "$B_REZULTAT" "B: schimbat = f (nimic scris)"
  inchideA
  astept '777777|true' "$(pin 3)" "PIN-ul lui 3 = 777777"
}

echo "c_pin_angajati: A seteaza 888888 pe 3 NECOMIS; B seteaza 888888 pe 5 → asteapta indexul; A COMMIT → B 23505"
{
  deschideA
  pasA P1a "BEGIN;" "$(ca $U_PE1)" "$(scrie_sql 3 seteaza "'888888'" "'777777'" true)" '\gset' '\warn REZ_P1a :rez'; astept 00000 "$A_STARE" "A: setarea NECOMISA"
  pornesteB p1 "$(ca $U_PE2)" "$(scrie_sql 5 seteaza "'888888'" "'333333'" false);"
  bariera 1
  pasA P1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB p1
  astept 23505 "$B_STARE" "B: PIN-ul activ al altui angajat (indexul unic)"; contine 'deja folosit' "$B_MSG" "B: mesajul clar"
  inchideA
  astept '888888|true 333333|false' "$(pin 3) $(pin 5)" "3 = 888888 activ; 5 neschimbat"
}

echo "c_pin_rollback: A seteaza 121212 pe 3 NECOMIS; B seteaza 121212 pe 5 → asteapta; A ROLLBACK → B 00000"
{
  deschideA
  pasA K1a "BEGIN;" "$(ca $U_PE1)" "$(scrie_sql 3 seteaza "'121212'" "'888888'" true)" '\gset' '\warn REZ_K1a :rez'; astept 00000 "$A_STARE" "A: setarea NECOMISA"
  pornesteB k1 "$(ca $U_PE2)" "$(scrie_sql 5 seteaza "'121212'" "'333333'" false);"
  bariera 1
  pasA K1b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  asteaptaBtoate; rezB k1
  astept 00000 "$B_STARE" "B: PIN-ul eliberat de ROLLBACK se poate folosi"; astept t "$B_REZULTAT" "B: schimbat = t"
  inchideA
  astept '888888|true 121212|true' "$(pin 3) $(pin 5)" "3 ramane 888888; 5 = 121212 activ"
}

echo "c_direct_vs_rpc: A (owner) UPDATE DIRECT pe 2 → 343434 NECOMIS; B (RPC) 3 → 343434 → asteapta; A COMMIT → B 23505"
{
  deschideA
  pasA D1a "BEGIN;" "$(ca $U_OWNER)" "UPDATE public.employees SET qr_pin = '343434', qr_pin_active = true WHERE id = 2;"; astept 00000 "$A_STARE" "A: UPDATE-ul direct NECOMIS"
  pornesteB d1 "$(ca $U_PE2)" "$(scrie_sql 3 seteaza "'343434'" "'888888'" true);"
  bariera 1
  pasA D1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB d1
  astept 23505 "$B_STARE" "B: indexul acopera si calea directa (L07)"
  inchideA
  astept '343434|true 888888|true' "$(pin 2) $(pin 3)" "2 = 343434 (calea directa); 3 neschimbat"
}

echo "c_rev_nowait: A scrie un PIN prin RPC NECOMIS; B ruleaza revenirea → 55P03 imediat, nimic schimbat"
{
  deschideA
  pasA N1a "BEGIN;" "$(ca $U_PE1)" "$(scrie_sql 3 seteaza "'565656'" "'888888'" true)" '\gset' '\warn REZ_N1a :rez'; astept 00000 "$A_STARE" "A: setarea NECOMISA"
  ruleazaB_fisier rev0 "$MARCAJ_REV" "$D/rev.sql"
  contine 'could not obtain lock' "$B_LOG" "B: revenirea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s"
  pasA N1b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  inchideA
  astept "3|1|1|$GARDA_NOUA" "$(q "$STARE_MIG")" "20270210a neatinsa dupa refuzul revenirii"
}

echo "c_revenire: dreptul retras (pas separat), apoi revenirea → 00000; PIN-urile scrise raman"
q "DELETE FROM public.user_module_access WHERE module = 'pin_qr_soferi'" > /dev/null; ok $? "dreptul retras"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -c "$MARCAJ_REV" -f "$D/rev.sql" > /dev/null; ok $? "revenirea aplicata (COMMIT)"
astept "0|0|0|$GARDA_VECHE" "$(q "$STARE_MIG")" "dupa revenire: fara functii / index / cheie; garda = 20261117a"
astept '343434|true 888888|true 121212|true' "$(pin 2) $(pin 3) $(pin 5)" "PIN-urile scrise raman"
