#!/usr/bin/env bash
# Proba de CONCURENȚĂ și de APLICARE CA NOSUPERUSER a migrării 20270209a (WhatsApp: starea conversațiilor în BD): sesiuni psql REALE, cu barieră explicită,
# pe un cluster PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune, postgres superuser nedemotabil) nu poate proba asta.
# Tiparul: supabase/tests/20270206a_ctc_implicite_v2_checklist_unic_concurenta.sh (coproc + \warn + observator pe pg_blocking_pids, fără sleep orb).
#
# CE ATINGE (exact):
#   * BAZE: creează <nume_baza_noua> și <nume_baza_noua>_m (refuză dacă există vreuna), cu proprietar postgres, și le ȘTERGE la final (DROP DATABASE … WITH (FORCE)),
#     inclusiv la întrerupere (trap), DOAR pe cele create de această rulare.
#   * ROLURI la nivel de CLUSTER: anon, authenticated, service_role (NOLOGIN INHERIT; service_role BYPASSRLS), supabase_auth_admin (NOLOGIN) — create DOAR dacă
#     lipsesc și ȘTERSE la final doar cele create aici; rolul wa_colector = al migrării (șters de revenire / curățenie). NICIO apartenență la nivel de cluster nu e
#     adăugată (scheletul extras nu mai are `GRANT … TO authenticator`; Jakarinos r3 P2-4): apartenențele rolurilor de mai sus se fotografiază la început și se
#     compară la final (diferență = curățenie eșuată, cod 1). Rolul `postgres` (NU bootstrap) e DEMOTAT la NOSUPERUSER CREATEROLE imediat după schelet, pentru
#     TOATE scenariile (rolul de livrare de pe producție nu e superuser; pregătirea pe clonă 07.12.2026), de către superuser-ul bootstrap al clusterului, și
#     REPUS EXACT (SUPERUSER + CREATEROLE-ul inițial) la final, și în trap. Fixturile owner (SET LOCAL ROLE authenticated) rulează pe conexiunea bootstrap-ului,
#     ca să nu adăugăm apartenențe la nivel de cluster.
#     → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da.
#   * FIȘIERE: un folder temporar (mktemp -d) cu SQL-ul extras și jurnalele; șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice.
# CE APLICĂ: scheletul 20270209a (fără blocul de roluri și fără GRANT-ul spre authenticator: rolurile sunt la nivel de cluster) + migrarea de la primul LOCK static
#   până la final ($stare$ + DDL + $post$), cu marcajul runnerului pus de probă (fără $pre$: acela cere pașii L15 ai runnerului — aplicarea completă prin runner e
#   pasul SEPARAT al coordonatorului); revenirea de la „LOCK TABLE” până la final, la fel.
#
# CLUSTERUL (Jakarinos r3 P1-2): superuser-ul BOOTSTRAP nu-și poate pierde atributul SUPERUSER (ALTER ROLE refuză), deci clusterul de probă se inițializează cu
#   ALT utilizator bootstrap decât postgres, iar postgres e un rol obișnuit SUPERUSER LOGIN:
#     initdb -U cp_boot -D <dir> …;  pg_ctl … start;  psql -U cp_boot -d postgres -c "CREATE ROLE postgres SUPERUSER LOGIN"
#   Preflight-ul verifică: PGUSER = superuser-ul bootstrap (oid 10), ≠ postgres; postgres există, NU e bootstrap, e SUPERUSER; ambele se conectează fără parolă
#   interactivă (pgpass / trust local).
# CUM SE RULEAZĂ (coordonatorul; cere bash ≥ 4 (coproc), psql ≥ 13, python3):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=cp_boot bash supabase/tests/20270209a_wa_continuitate_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (linia `TOTUL OK`) ȘI curățenia a reușit; 1 = o așteptare nu se ține (`ESEC: …`) sau o curățenie a eșuat; 2 = refuz.
#   Sesiunile B rulează cu lock_timeout 20 s și statement_timeout 60 s (o blocare neașteptată dă 55P03 / 57014, nu agață proba); așteptările au plafon de timp.
#   SQLSTATE-ul unei sesiuni B: codul de ieșire psql (0 / 1 / 3 = eroare SQL; 2 = conexiune) + câmpul SQLSTATE din formatul VERBOSE `<severitate>:  <cod>: <mesaj>`
#   (clasele 00 / 01 / 02 = NOTICE / WARNING ignorate); parserul e autoverificat la început (1/0 = 22012, prin -c și prin -f).
#
# SCENARII (așteptările din antetul migrării):
#   c_nosuper          postgres NOSUPERUSER CREATEROLE aplică migrarea: rolul wa_colector are EXACT apartenența implicită a creatorului (ADMIN, INHERIT FALSE,
#                      SET FALSE, grantor superuser); postcondiția trece (Jakarinos r1 P1-1); poarta 0e (scripts/control_0e.sql) = 0 rânduri. Revenirea, tot ca
#                      NOSUPERUSER, cu politicile vechi wa_* de pe tabelele whatsapp_* prezente (scheletul), scoate rolul și lasă cele 4 politici; reaplicarea merge.
#                      postgres rămâne NOSUPERUSER în toate scenariile de mai jos.
#   c_mig_nowait       (baza _m) A: un rând în employees inserat NECOMIS (ROW EXCLUSIVE). B: migrarea → 55P03 IMEDIAT (LOCK … SHARE ROW EXCLUSIVE NOWAIT), nimic schimbat.
#   c_retentie_vs_sent (r1 P1-4) A: retenția NECOMISĂ (firul închis ținut FOR NO KEY UPDATE, trimiterea sent a firului golită). B: confirmarea `sent` a altei
#                      trimiteri a aceluiași fir (trimitere FOR UPDATE, INSERT mesaj cu FK spre fir = KEY SHARE) → NU așteaptă (00000, fără deadlock).
#   c_fir_dublu        (r1 P2-6) A: wa.srv_fir_deschide NECOMIS pe (C2, asistent, T). B: aceeași deschidere → AȘTEAPTĂ pe A (contactul FOR NO KEY UPDATE). A COMMIT →
#                      B 00000, existent = true, același id; un singur fir deschis pe cheie.
#   c_preia_dublu      A: preluarea cheii K NECOMISĂ. B: aceeași preluare → AȘTEAPTĂ pe A (FOR UPDATE). A COMMIT → B 00000 cu cod OCUPAT.
#   c_lot_incrucisat   (r2 P2-4) A: lotul [a, b] NECOMIS pe C1. B: lotul [b, a] pe C1 → AȘTEAPTĂ pe A (contactul FOR NO KEY UPDATE: loturile se serializează, fără
#                      40P01). A COMMIT → B 00000 cu inserate 0, existente 2.
#   c_progres_absent   (r2 P2-3) fără rând de progres: A salvează reperul NOU necomis. B propune reperul VECHI → AȘTEAPTĂ pe A (contactul FOR NO KEY UPDATE).
#                      A COMMIT → B 00000 cu cod REPER_VECHI; reperul salvat rămâne cel nou.
#   c_colectare_vs_sent (r3 P1-1) A: o colectare NECOMISĂ pe C1 (contactul FOR NO KEY UPDATE). B: confirmarea `sent` a unei trimiteri pe C1 cu cheia WhatsApp K
#                      (INSERT mesaj, FK spre contact = KEY SHARE, compatibil) → NU așteaptă pe A (termină în ≤ 10 s, 00000, sent). A colectează apoi aceeași
#                      cheie K în aceeași tranzacție → existentă (0 inserate, 1 existentă), fără 40P01; A COMMIT.
#   c_rev_nowait       A: o colectare NECOMISĂ (rând nou în wa_mesaje). B: revenirea → refuz imediat (55P03 pe LOCK NOWAIT), nimic schimbat. A ROLLBACK.
# Rezultatele sesiunii A se citesc prin `\warn REZ_<marcaj> :ERROR :SQLSTATE [:valoare]` pe stderr (cu ON_ERROR_STOP oprit în A: o eroare NU oprește psql, dar
# marcajul o arată și așteptarea pică), niciodată din stdout-ul formatat al lui psql.
set -u
set -o pipefail

if [ "${CP_CLUSTER_DISPENSABIL:-}" != "da" ]; then
  echo "refuz: scriptul creeaza / sterge baze, roluri la nivel de CLUSTER si DEMOTEAZA temporar postgres; ruleaza-l DOAR pe un cluster complet dispensabil, cu CP_CLUSTER_DISPENSABIL=da" >&2
  exit 2
fi
if [ $# -ne 1 ] || ! [[ "$1" =~ ^[a-z][a-z0-9_]{2,40}$ ]]; then echo "folosire: CP_CLUSTER_DISPENSABIL=da $0 <nume_baza_noua (a-z0-9_)>" >&2; exit 2; fi
BAZA="$1"; BAZA_M="${BAZA}_m"
RADACINA="$(cd "$(dirname "$0")/../.." && pwd)"
MIG="$RADACINA/supabase/migrations/20270209a_wa_continuitate.sql"
POARTA_0E="$RADACINA/scripts/control_0e.sql"
REV="$RADACINA/supabase/revenire/20270209a_wa_continuitate_ROLLBACK.sql"
SCH="$RADACINA/supabase/tests/20270209a_wa_continuitate_schelet.sql"
for f in "$MIG" "$REV" "$SCH" "$POARTA_0E"; do [ -r "$f" ] || { echo "lipseste $f" >&2; exit 2; }; done
command -v python3 > /dev/null || { echo "refuz: python3 lipseste (extragerea SQL-ului)" >&2; exit 2; }
export PGCLIENTENCODING=UTF8

VERS_CLIENT="$(psql --version 2>/dev/null | sed -n 's/^psql (PostgreSQL) \([0-9]*\).*/\1/p')"
if [ -z "$VERS_CLIENT" ] || [ "$VERS_CLIENT" -lt 13 ]; then echo "refuz: psql >= 13; gasit: $(psql --version 2>&1)" >&2; exit 2; fi
# ADMIN = superuser-ul BOOTSTRAP (din PGUSER); toate celelalte conexiuni = postgres (export PGUSER=postgres mai jos)
ADMIN="${PGUSER:-}"
if ! [[ "$ADMIN" =~ ^[a-z_][a-z0-9_]{0,62}$ ]] || [ "$ADMIN" = postgres ]; then
  echo "refuz: PGUSER trebuie sa fie superuser-ul BOOTSTRAP al clusterului de proba, altul decat postgres (vezi antetul: initdb -U cp_boot)" >&2; exit 2
fi
PSA=(psql -X -q -w -v ON_ERROR_STOP=1 -U "$ADMIN" -d postgres)
PSM=(psql -X -q -w -v ON_ERROR_STOP=1 -U postgres -d postgres)
export PGUSER=postgres
PRE="$("${PSA[@]}" -tAc "SELECT current_setting('server_version_num')::int >= 170000, (SELECT oid = 10 AND rolsuper FROM pg_roles WHERE rolname = current_user),
  coalesce((SELECT oid <> 10 AND rolsuper AND rolcanlogin FROM pg_roles WHERE rolname = 'postgres'), false),
  EXISTS (SELECT 1 FROM pg_database WHERE datname IN ('$BAZA', '$BAZA_M')), EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wa_colector')")" \
  || { echo "refuz: nu ma pot conecta ca $ADMIN la baza postgres" >&2; exit 2; }
case "$PRE" in
  t\|t\|t\|f\|f) ;;
  t\|t\|t\|t\|*) echo "refuz: baza $BAZA sau $BAZA_M exista deja (aleg alt nume; nu sterg nimic existent)" >&2; exit 2;;
  t\|t\|t\|f\|t) echo "refuz: rolul wa_colector exista deja pe cluster (nu e dispensabil / o proba veche n-a curatat)" >&2; exit 2;;
  t\|f\|*) echo "refuz: $ADMIN nu e superuser-ul BOOTSTRAP (oid 10) al clusterului" >&2; exit 2;;
  t\|t\|f\|*) echo "refuz: rolul postgres lipseste, e chiar bootstrap-ul (nu poate fi demotat: ALTER ROLE refuza) sau nu e SUPERUSER LOGIN" >&2; exit 2;;
  *) echo "refuz: cere PostgreSQL >= 17 (primit: $PRE)" >&2; exit 2;;
esac
"${PSM[@]}" -tAc "SELECT 1" > /dev/null || { echo "refuz: nu ma pot conecta ca postgres fara parola interactiva (pgpass / pg_hba)" >&2; exit 2; }
# atributul CREATEROLE inițial al lui postgres (repus EXACT la final) și fotografia apartenențelor rolurilor de cluster atinse (comparată la final)
POSTGRES_CREATEROLE="$("${PSA[@]}" -tAc "SELECT CASE WHEN rolcreaterole THEN 'CREATEROLE' ELSE 'NOCREATEROLE' END FROM pg_roles WHERE rolname = 'postgres'")" || exit 2
MEMB_SQL="SELECT coalesce(string_agg(r.rolname || '>' || m2.rolname || ':' || a.admin_option::text || ':' || a.inherit_option::text || ':' || a.set_option::text, ',' ORDER BY r.rolname, m2.rolname), '-')
  FROM pg_auth_members a JOIN pg_roles r ON r.oid = a.roleid JOIN pg_roles m2 ON m2.oid = a.member
 WHERE r.rolname IN ('anon', 'authenticated', 'service_role', 'supabase_auth_admin', 'authenticator', 'postgres') OR m2.rolname IN ('anon', 'authenticated', 'service_role', 'supabase_auth_admin', 'authenticator', 'postgres')"
MEMB0="$("${PSA[@]}" -tAc "$MEMB_SQL")" || exit 2

D="$(mktemp -d -t cp_wa_XXXXXX)"
A_ERR="$D/A.stderr.log"; AM_ERR="$D/AM.stderr.log"
: > "$A_ERR"; : > "$AM_ERR"
BAZA_CREATA=0; BAZA_M_CREATA=0; A_DESCHIS=0; AM_DESCHIS=0; esec=0; POSTGRES_DEMOTAT=0
B_PIDS=()
ROLURI_CREATE=()
curatenie() {
  local cod=$?
  trap - EXIT INT TERM
  if [ "$cod" != 0 ] || [ "$esec" != 0 ]; then
    echo "── sesiunea A (stderr, ultimele 40) ──"; tail -n 40 "$A_ERR" 2>/dev/null
    echo "── sesiunea AM (stderr, ultimele 20) ──"; tail -n 20 "$AM_ERR" 2>/dev/null
  fi
  if [ "$A_DESCHIS" = 1 ]; then { printf '%s\n' 'ROLLBACK;' '\q' >&"$A_IN"; } 2>/dev/null || true; wait "$A_PID_C" 2>/dev/null || true; fi
  if [ "$AM_DESCHIS" = 1 ]; then { printf '%s\n' 'ROLLBACK;' '\q' >&"$AM_IN"; } 2>/dev/null || true; wait "$AM_PID_C" 2>/dev/null || true; fi
  local p; for p in "${B_PIDS[@]}"; do kill "$p" 2>/dev/null || true; wait "$p" 2>/dev/null || true; done
  if [ "$POSTGRES_DEMOTAT" = 1 ]; then
    if "${PSA[@]}" -c "ALTER ROLE postgres SUPERUSER $POSTGRES_CREATEROLE" > /dev/null; then echo "  OK  curatenie: postgres e din nou SUPERUSER ($POSTGRES_CREATEROLE)"; else echo "  NU  curatenie: ALTER ROLE postgres SUPERUSER a esuat (de facut MANUAL ca $ADMIN)"; cod=1; fi
  fi
  if [ "$BAZA_CREATA" = 1 ]; then
    if "${PSM[@]}" -c "DROP DATABASE \"$BAZA\" WITH (FORCE)" > /dev/null; then echo "  OK  curatenie: DROP DATABASE $BAZA"; else echo "  NU  curatenie: DROP DATABASE $BAZA a esuat (de sters manual)"; cod=1; fi
  fi
  if [ "$BAZA_M_CREATA" = 1 ]; then
    if "${PSM[@]}" -c "DROP DATABASE \"$BAZA_M\" WITH (FORCE)" > /dev/null; then echo "  OK  curatenie: DROP DATABASE $BAZA_M"; else echo "  NU  curatenie: DROP DATABASE $BAZA_M a esuat (de sters manual)"; cod=1; fi
  fi
  if "${PSA[@]}" -c "DROP ROLE IF EXISTS wa_colector" > /dev/null 2>&1; then :; else echo "  NU  curatenie: DROP ROLE wa_colector a esuat (de sters manual)"; cod=1; fi
  local r i
  for ((i = ${#ROLURI_CREATE[@]} - 1; i >= 0; i--)); do
    r="${ROLURI_CREATE[$i]}"
    if "${PSA[@]}" -c "DROP ROLE IF EXISTS \"$r\"" > /dev/null; then echo "  OK  curatenie: DROP ROLE IF EXISTS $r (lipsea inainte)"; else echo "  NU  curatenie: DROP ROLE $r a esuat (de sters manual)"; cod=1; fi
  done
  # apartenențele rolurilor de cluster atinse = fotografia de la început (nicio apartenență adăugată de probă rămasă; Jakarinos r3 P2-4)
  if [ -n "${MEMB0:-}" ]; then
    local m1; m1="$("${PSA[@]}" -tAc "$MEMB_SQL" 2>/dev/null)"
    if [ "$m1" = "$MEMB0" ]; then echo "  OK  curatenie: apartenentele rolurilor de cluster = cele de la inceput"; else echo "  NU  curatenie: apartenentele s-au schimbat (inainte: $MEMB0; acum: $m1)"; cod=1; fi
  fi
  rm -rf "$D"
  if [ "$cod" = 0 ] && [ "$esec" != 0 ]; then cod=1; fi
  exit "$cod"
}
trap curatenie EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

ok() { if [ "$1" = 0 ]; then echo "  OK  $2"; else echo "  NU  $2"; esec=$((esec + 1)); fi; }
astept() { if [ "$2" = "$1" ]; then echo "      ok  $3 → $2"; else echo "      ABATERE  $3 → $2 (astepta $1)"; esec=$((esec + 1)); fi; }
contine() { case "$2" in *"$1"*) echo "      ok  $3 → contine «$1»";; *) echo "      ABATERE  $3 → «$2» (astepta sa contina «$1»)"; esec=$((esec + 1));; esac; }
q() { psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "$1"; }
# fixturile owner (SET LOCAL ROLE authenticated): pe conexiunea bootstrap-ului, ca postgres NOSUPERUSER să nu primească apartenențe la nivel de cluster
qa() { psql -X -q -w -v ON_ERROR_STOP=1 -U "$ADMIN" -d "$BAZA" -tAc "$1"; }
# poarta 0e ca postgres (rolul runnerului): rândurile găsite, „0_RANDURI” sau „EROARE_PSQL …” (o eroare NU trece drept „gol”)
poarta0e() { local o; if o="$(psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tA -f "$POARTA_0E" 2>&1)"; then echo "${o:-0_RANDURI}"; else echo "EROARE_PSQL: $o" | tr '\n' ' '; fi; }
qm() { psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA_M" -tAc "$1"; }

# ── rolurile scheletului (doar dacă lipsesc; authenticator nu e folosit de probă) ───────────────────────────────────────────────────────────────────────────
for r in anon authenticated service_role supabase_auth_admin; do
  if [ "$("${PSA[@]}" -tAc "SELECT count(*) FROM pg_roles WHERE rolname = '$r'")" = 0 ]; then
    case "$r" in
      service_role) "${PSA[@]}" -c "CREATE ROLE service_role NOLOGIN INHERIT BYPASSRLS" > /dev/null || exit 2;;
      supabase_auth_admin) "${PSA[@]}" -c "CREATE ROLE supabase_auth_admin NOLOGIN" > /dev/null || exit 2;;
      *) "${PSA[@]}" -c "CREATE ROLE $r NOLOGIN INHERIT" > /dev/null || exit 2;;
    esac
    ROLURI_CREATE+=("$r")
  fi
done
"${PSM[@]}" -c "CREATE DATABASE \"$BAZA\" OWNER postgres" > /dev/null || exit 2
BAZA_CREATA=1
"${PSM[@]}" -c "CREATE DATABASE \"$BAZA_M\" OWNER postgres" > /dev/null || exit 2
BAZA_M_CREATA=1
# scheletul fără blocul de roluri și fără GRANT-ul spre authenticator (apartenență la nivel de CLUSTER, nefolosită de probă; Jakarinos r3 P2-4); extragerea
# cere EXACT o potrivire a fiecăruia (altfel refuz: scheletul s-a schimbat)
python3 - "$SCH" "$D/schelet.sql" <<'PY'
import sys, re
t = open(sys.argv[1], encoding='utf-8').read().replace('\r\n', '\n')
t, n1 = re.subn(r"DO \$r\$.*?END \$r\$;\n", "", t, count=1, flags=re.S)
t, n2 = re.subn(r"^GRANT anon, authenticated, service_role TO authenticator;\n", "", t, flags=re.M)
if n1 != 1 or n2 != 1 or re.search(r"(?im)^\s*(GRANT\s+[a-z_, ]+\s+TO\s+[a-z_]+\s*;|CREATE\s+ROLE|ALTER\s+ROLE)", t):
    sys.exit('scheletul nu are forma asteptata (blocul de roluri / GRANT-ul spre authenticator / alte comenzi pe roluri)')
open(sys.argv[2], 'w', encoding='utf-8', newline='\n').write(t)
PY
[ -s "$D/schelet.sql" ] || { echo "refuz: extragerea scheletului a esuat" >&2; exit 2; }
# migrarea: de la primul LOCK static până la final; revenirea: de la LOCK TABLE până la final (fără $pre$, care cere pașii runnerului)
python3 - "$MIG" "$D/mig.sql" "$REV" "$D/rev.sql" <<'PY'
import sys
for src, dst in ((sys.argv[1], sys.argv[2]), (sys.argv[3], sys.argv[4])):
    t = open(src, encoding='utf-8').read().replace('\r\n', '\n')
    i = t.index('\nLOCK TABLE ')
    open(dst, 'w', encoding='utf-8', newline='\n').write(t[i + 1:])
PY
MARCAJ_MIG="SELECT set_config('gazpet.livrare_migrare', '20270209a_wa_continuitate:' || txid_current(), true);"
MARCAJ_REV="SELECT set_config('gazpet.livrare_migrare', '20270209a_wa_continuitate_ROLLBACK:' || txid_current(), true);"
{ echo "BEGIN;"; echo "$MARCAJ_MIG"; cat "$D/mig.sql"; echo "COMMIT;"; } > "$D/mig_tx.sql"
{ echo "BEGIN;"; echo "$MARCAJ_REV"; cat "$D/rev.sql"; echo "COMMIT;"; } > "$D/rev_tx.sql"
for b in "$BAZA" "$BAZA_M"; do
  psql -X -q -w -v ON_ERROR_STOP=1 -d "$b" -f "$D/schelet.sql" > /dev/null || { echo "scheletul nu s-a aplicat pe $b" >&2; exit 2; }
  psql -X -q -w -v ON_ERROR_STOP=1 -d "$b" -c "INSERT INTO auth.users (id) VALUES ('00000000-0000-4000-8000-0000000209f1');
     INSERT INTO public.profiles (id, name, role, is_owner) VALUES ('00000000-0000-4000-8000-0000000209f1', 'OWNER', 'teren', true);
     INSERT INTO public.employees (name, department, active) VALUES ('ANGAJAT UNU', 'Executie', true), ('ANGAJAT DOI', 'Logistica', true);" > /dev/null || exit 2
done
# de aici încolo postgres = NOSUPERUSER CREATEROLE în TOATE scenariile (ca rolul de livrare de pe producție); repus SUPERUSER doar la curățenie (și în trap)
"${PSA[@]}" -c "ALTER ROLE postgres NOSUPERUSER CREATEROLE" > /dev/null || { echo "nu pot demota postgres (e bootstrap? vezi antetul)" >&2; exit 2; }
POSTGRES_DEMOTAT=1
U_OW=00000000-0000-4000-8000-0000000209f1
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }
STARE="SELECT (to_regnamespace('wa') IS NOT NULL)::int || '|' || (SELECT count(*) FROM pg_roles WHERE rolname = 'wa_colector') || '|' || (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'wa\\_%' AND relkind = 'r')"
ZI="'2026-12-07T10:00:00+02:00'::timestamptz"
# sesiunile B: lock_timeout 20 s, statement_timeout 60 s (o blocare neașteptată nu agață proba); rezultatul în fișiere, codul în .cod, SQLSTATE din VERBOSITY verbose
export PGOPTIONS="-c lock_timeout=20000 -c statement_timeout=60000"
b_ruleaza() { local app="$1" sql="$2" out="$3"; ( PGAPPNAME="$app" psql -X -q -w -d "$BAZA" -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -tAc "$sql" > "$out.stdout" 2> "$out.stderr"; echo "$?" > "$out.cod" ) & B_PIDS+=("$!"); }
b_fisier() { local app="$1" fis="$2" out="$3" baza="${4:-$BAZA}"; ( PGAPPNAME="$app" psql -X -q -w -d "$baza" -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -f "$fis" > "$out.stdout" 2> "$out.stderr"; echo "$?" > "$out.cod" ) & B_PIDS+=("$!"); }
# SQLSTATE-ul unei sesiuni B (Jakarinos r3 P2-1): codul de ieșire psql decide clasa (0 = 00000; 1 / 3 = eroare SQL; 2 = conexiune pierdută; altceva = necunoscut),
# iar codul SQL vine din formatul VERBOSE `<severitate>:  <SQLSTATE>: <mesaj>` (fără eticheta literală „SQLSTATE”), fără clasele 00 / 01 / 02 (NOTICE / WARNING)
b_cod() {
  local out="$1" c s; c="$(cat "$out.cod" 2>/dev/null)"
  case "$c" in
    0) echo 00000;;
    1|3) s="$(sed -n 's/^.*:  \([0-9A-Z]\{5\}\): .*$/\1/p' "$out.stderr" | grep -v -E '^0[012]' | head -n 1)"; if [ -n "$s" ]; then echo "$s"; else echo "EROARE_FARA_SQLSTATE(cod $c)"; fi;;
    2) echo "CONEXIUNE(cod 2)";;
    *) echo "NECUNOSCUT(cod ${c:-lipsa})";;
  esac
}
# așteaptă terminarea unui proces B cel mult N secunde (altfel îl omoară și marchează abatere)
b_termina() { local pid="$1" max="${2:-90}" i=0; while kill -0 "$pid" 2>/dev/null; do i=$((i + 1)); if [ "$i" -gt $((max * 10)) ]; then kill "$pid" 2>/dev/null || true; echo "      ABATERE  sesiunea B nu s-a terminat in ${max}s (omorata)"; esec=$((esec + 1)); return 1; fi; sleep 0.1; done; wait "$pid" 2>/dev/null || true; return 0; }
# barieră reală: B (după application_name) e blocat de pid-ul BD al sesiunii A (pg_blocking_pids), în cel mult ~20 s
b_blocat_de_a() { local app="$1" i=0 n; while :; do n="$(q "SELECT count(*) FROM pg_stat_activity s WHERE s.application_name = '$app' AND pg_blocking_pids(s.pid) @> ARRAY[${A_PID_DB}::int]")"; [ "$n" = 1 ] && return 0; i=$((i + 1)); [ "$i" -gt 400 ] && return 1; sleep 0.05; done; }

# ── sesiunea A (coproc; ON_ERROR_STOP oprit, rezultatele prin \warn REZ_<m> :ERROR :SQLSTATE [:val]) ────────────────────────────────────────────────────
coproc A { psql -X -q -w -v ON_ERROR_STOP=0 -v VERBOSITY=terse -d "$BAZA" 2>> "$A_ERR"; }
A_IN="${A[1]}"; A_PID_C="$A_PID"; A_DESCHIS=1
a_trimite() { printf '%s\n' "$@" >&"$A_IN"; }
a_linie() { grep -F -- "REZ_$1 " "$A_ERR" | tail -n 1; }
# așteaptă marcajul (max ~30 s) și cere ca instrucțiunea de dinainte să fi reușit (:ERROR = false)
a_ok() { local m="$1" i=0 l; while ! grep -q -F -- "REZ_$m " "$A_ERR"; do i=$((i + 1)); [ "$i" -gt 600 ] && { echo "      ABATERE  A nu a ajuns la marcajul $m"; esec=$((esec + 1)); return 1; }; sleep 0.05; done; l="$(a_linie "$m")"; case "$l" in "REZ_$m false 00000"*) return 0;; *) echo "      ABATERE  A: $l"; esec=$((esec + 1)); return 1;; esac; }
a_val() { a_linie "$1" | sed "s/^REZ_$1 [a-z]* [0-9A-Z]* *//"; }
a_trimite "SELECT pg_backend_pid() AS pid \\gset" "\\warn REZ_pid :ERROR :SQLSTATE :pid"
a_ok pid || exit 1
A_PID_DB="$(a_val pid)"
[[ "$A_PID_DB" =~ ^[0-9]+$ ]] || { echo "pid-ul sesiunii A nu s-a citit: '$A_PID_DB'" >&2; exit 1; }

echo "autoverificarea citirii SQLSTATE din sesiunile B (formatul VERBOSE al psql; -c si -f)"
b_ruleaza cp_auto "SELECT 1/0" "$D/b_auto"
b_termina "${B_PIDS[-1]}" 30 || true
astept "22012" "$(b_cod "$D/b_auto")" "eroare cunoscuta prin -c (impartire la zero)"
printf '%s\n' "BEGIN;" "DO \$n\$ BEGIN RAISE NOTICE 'notita'; END \$n\$;" "SELECT 1/0;" "COMMIT;" > "$D/auto.sql"
b_fisier cp_auto_f "$D/auto.sql" "$D/b_auto_f"
b_termina "${B_PIDS[-1]}" 30 || true
astept "22012" "$(b_cod "$D/b_auto_f")" "eroare cunoscuta prin -f, dupa un NOTICE (00000 ignorat)"
b_ruleaza cp_auto_ok "SELECT 1" "$D/b_auto_ok"
b_termina "${B_PIDS[-1]}" 30 || true
astept "00000" "$(b_cod "$D/b_auto_ok")" "reusita = 00000"

echo "c_nosuper: postgres NOSUPERUSER CREATEROLE aplica migrarea; apartenenta implicita; poarta 0e; revenirea (cu politicile vechi wa_*); reaplicarea"
astept "false|true|off" "$(q "SELECT rolsuper::text || '|' || rolcreaterole::text || '|' || current_setting('is_superuser') FROM pg_roles WHERE rolname = current_user")" "postgres e NOSUPERUSER CREATEROLE (toate scenariile)"
POL_VECHI="whatsapp_imports_log.wa_imports_modify_owner_or_admin_logistica,whatsapp_imports_log.wa_imports_select_all_authenticated,whatsapp_messages_processed.wa_msgs_modify_owner_or_admin_logistica,whatsapp_messages_processed.wa_msgs_select_all_authenticated"
POL_SQL="SELECT coalesce(string_agg(c.relname || '.' || p.polname, ',' ORDER BY p.polname), '-') FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relname LIKE 'whatsapp\\_%'"
astept "$POL_VECHI" "$(q "$POL_SQL")" "baza are cele 4 politici VECHI wa_* de pe tabelele whatsapp_* (ca pe productie)"
if psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -f "$D/mig_tx.sql" > "$D/mig_ns.log" 2>&1; then ok 0 "migrarea aplicata de postgres NOSUPERUSER (postconditia accepta apartenenta implicita)"; else ok 1 "migrarea aplicata de postgres NOSUPERUSER: $(tail -n 3 "$D/mig_ns.log" | tr '\n' ' ')"; fi
astept "postgres:true:false:false:true" "$(q "SELECT coalesce(string_agg(pg_get_userbyid(m.member) || ':' || m.admin_option::text || ':' || m.inherit_option::text || ':' || m.set_option::text || ':' || (SELECT rolsuper FROM pg_roles g WHERE g.oid = m.grantor)::text, ','), '-') FROM pg_auth_members m WHERE m.roleid = 'wa_colector'::regrole")" "apartenenta implicita a creatorului: ADMIN, INHERIT FALSE, SET FALSE, grantor superuser"
astept "1|1|5" "$(q "$STARE")" "starea dupa migrare (schema, rol, 5 tabele)"
# poarta 0e, exact fișierul runnerului (rulat de el după COMMIT): 0 rânduri (altfel pe producție = cod 30, migrarea comisă și livrarea neîncheiată)
astept "0_RANDURI" "$(poarta0e)" "poarta 0e (scripts/control_0e.sql) dupa aplicare: 0 randuri"
if psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -f "$D/rev_tx.sql" > "$D/rev_ns.log" 2>&1; then ok 0 "revenirea ca postgres NOSUPERUSER (DROP ROLE cu ADMIN implicit; politicile vechi wa_* prezente) merge"; else ok 1 "revenirea ca postgres NOSUPERUSER: $(tail -n 3 "$D/rev_ns.log" | tr '\n' ' ')"; fi
astept "0|0|0" "$(q "$STARE")" "starea dupa revenire (nimic wa)"
astept "$POL_VECHI" "$(q "$POL_SQL")" "politicile vechi wa_* de pe tabelele whatsapp_* au ramas neatinse"
astept "0_RANDURI" "$(poarta0e)" "poarta 0e dupa revenire: 0 randuri"
if psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -f "$D/mig_tx.sql" > "$D/mig_ns2.log" 2>&1; then ok 0 "reaplicarea ca NOSUPERUSER merge"; else ok 1 "reaplicarea ca NOSUPERUSER: $(tail -n 3 "$D/mig_ns2.log" | tr '\n' ' ')"; fi
astept "false" "$(q "SELECT rolsuper::text FROM pg_roles WHERE rolname = current_user")" "postgres ramane NOSUPERUSER (restul scenariilor)"
# fixturi (owner, prin RLS): două contacte, un fir deschis pe C1 — pe conexiunea bootstrap-ului (SET LOCAL ROLE authenticated fără apartenența lui postgres)
qa "BEGIN; $(ca "$U_OW") INSERT INTO public.wa_contacte (employee_id, numar, eticheta_wa) VALUES (1, '+40 710 000 001', 'Contact Unu'), (2, '+40 710 000 002', 'Contact Doi');
   INSERT INTO public.wa_fire (contact_id, cont, tema, acord_text) VALUES (1, 'asistent', 'Tema A', 'acord'); COMMIT;" > /dev/null || exit 2
F1="$(q "SELECT id FROM public.wa_fire WHERE tema = 'Tema A'")"
C1="$(q "SELECT id FROM public.wa_contacte WHERE eticheta_wa = 'Contact Unu'")"; C2="$(q "SELECT id FROM public.wa_contacte WHERE eticheta_wa = 'Contact Doi'")"

echo "c_mig_nowait (baza $BAZA_M): A tine un rand NECOMIS in employees; B: migrarea → 55P03 imediat"
coproc AM { psql -X -q -w -v ON_ERROR_STOP=0 -v VERBOSITY=terse -d "$BAZA_M" 2>> "$AM_ERR"; }
AM_IN="${AM[1]}"; AM_PID_C="$AM_PID"; AM_DESCHIS=1
printf '%s\n' "BEGIN;" "INSERT INTO public.employees (name, department, active) VALUES ('ANGAJAT NECOMIS', 'HR', true);" "\\warn REZ_m_gata :ERROR :SQLSTATE" >&"$AM_IN"
i=0; while ! grep -q -F -- "REZ_m_gata " "$AM_ERR"; do i=$((i + 1)); [ "$i" -gt 600 ] && break; sleep 0.05; done
contine "REZ_m_gata false 00000" "$(grep -F -- 'REZ_m_gata ' "$AM_ERR" | tail -n 1)" "A (baza _m) tine randul necomis"
# fotografia stării din _m ÎNAINTEA scenariului: rolul wa_colector e GLOBAL (pe cluster) și există deja din c_nosuper → „0|1|0”, nu „0|0|0” (Jakarinos r4 P1)
STARE_M0="$(qm "$STARE")"
astept "0|1|0" "$STARE_M0" "starea din _m inainte: fara schema / tabele wa, rolul global wa_colector exista (din baza principala)"
b_fisier cp_mig "$D/mig_tx.sql" "$D/mig_m" "$BAZA_M"
b_termina "${B_PIDS[-1]}" 90 || true
astept "55P03" "$(b_cod "$D/mig_m")" "migrarea cu employees ocupat (LOCK … NOWAIT) = 55P03 imediat"
astept "$STARE_M0" "$(qm "$STARE")" "nimic schimbat in baza _m (= fotografia de dinainte)"
printf '%s\n' "ROLLBACK;" "\\q" >&"$AM_IN"; wait "$AM_PID_C" 2>/dev/null || true; AM_DESCHIS=0

echo "c_retentie_vs_sent: A tine retentia NECOMISA pe firul inchis; B confirma sent pe alta trimitere a firului → nu asteapta"
K1=d0000000-0000-4000-8000-0000000209a1; K2=d0000000-0000-4000-8000-0000000209a2
q "SELECT wa.srv_trimitere_pune('$K1', 'asistent', $C1, $F1, 'unu'); SELECT wa.srv_trimitere_preia('$K1', 'e', 300, NULL, $ZI);
   SELECT wa.srv_trimitere_marcheaza('$K1', 1, 'dry_run_ok', NULL, NULL, NULL); SELECT wa.srv_trimitere_marcheaza('$K1', 1, 'expediere', NULL, NULL, NULL); SELECT wa.srv_trimitere_marcheaza('$K1', 1, 'sent', 'SENT_OK', NULL, NULL);
   SELECT wa.srv_trimitere_pune('$K2', 'asistent', $C1, $F1, 'doi'); SELECT wa.srv_trimitere_preia('$K2', 'e', 300, NULL, $ZI);
   SELECT wa.srv_trimitere_marcheaza('$K2', 1, 'dry_run_ok', NULL, NULL, NULL); SELECT wa.srv_trimitere_marcheaza('$K2', 1, 'expediere', NULL, NULL, NULL);" > /dev/null || exit 2
qa "BEGIN; $(ca "$U_OW") UPDATE public.wa_fire SET stare = 'inchis' WHERE id = $F1; COMMIT;" > /dev/null || exit 2
a_trimite "BEGIN;" "SELECT (wa.curatare_retentie(now() + interval '91 days') ->> 'trimiteri') AS ret \\gset" "\\warn REZ_ret :ERROR :SQLSTATE :ret"
a_ok ret || true
astept "1" "$(a_val ret)" "retentia (necomisa) a golit trimiterea sent K1 a firului"
b_ruleaza cp_sent "SELECT (wa.srv_trimitere_marcheaza('$K2', 1, 'sent', 'SENT_OK', NULL, NULL) ->> 'stare')" "$D/b_sent"
b_termina "${B_PIDS[-1]}" 30 || true
astept "00000" "$(b_cod "$D/b_sent")" "confirmarea sent nu asteapta retentia (KEY SHARE pe fir compatibil cu NO KEY UPDATE), fara deadlock"
astept "sent" "$(tr -d ' \n' < "$D/b_sent.stdout")" "trimiterea K2 e sent"
a_trimite "COMMIT;" "\\warn REZ_retc :ERROR :SQLSTATE"
a_ok retc || true
astept "true|false" "$(q "SELECT (SELECT (text IS NULL)::text FROM public.wa_trimiteri WHERE cheie_idempotenta = '$K1') || '|' || (SELECT (text IS NULL)::text FROM public.wa_trimiteri WHERE cheie_idempotenta = '$K2')")" "K1 golita; K2 (sent dupa fotografia retentiei) ramane pentru rularea urmatoare"
q "SELECT wa.curatare_retentie(now() + interval '92 days')" > /dev/null || exit 2
astept "true" "$(q "SELECT (text IS NULL)::text FROM public.wa_trimiteri WHERE cheie_idempotenta = '$K2'")" "rularea urmatoare goleste K2"

echo "c_fir_dublu: A deschide firul NECOMIS; B aceeasi deschidere → asteapta pe A; A COMMIT → B existent = true"
a_trimite "BEGIN;" "SELECT (wa.srv_fir_deschide($C2, 'asistent', 'Tema dubla', NULL, NULL, NULL, NULL, NULL) ->> 'id') AS fid \\gset" "\\warn REZ_fir :ERROR :SQLSTATE :fid"
a_ok fir || true
b_ruleaza cp_fir "SELECT (wa.srv_fir_deschide($C2, 'asistent', 'tema  DUBLA', NULL, NULL, NULL, NULL, NULL) ->> 'existent')" "$D/b_fir"
if b_blocat_de_a cp_fir; then echo "      ok  B asteapta pe A (contactul FOR NO KEY UPDATE)"; else echo "      ABATERE  B nu a asteptat pe A"; esec=$((esec + 1)); fi
a_trimite "COMMIT;" "\\warn REZ_firc :ERROR :SQLSTATE"
a_ok firc || true
b_termina "${B_PIDS[-1]}" 30 || true
astept "00000" "$(b_cod "$D/b_fir")" "B a terminat fara eroare"
astept "true" "$(tr -d ' \n' < "$D/b_fir.stdout")" "B primeste firul existent (nu 23505)"
astept "1" "$(q "SELECT count(*) FROM public.wa_fire WHERE contact_id = $C2 AND lower(tema) = 'tema dubla' AND stare <> 'inchis'")" "un singur fir deschis pe cheie"

echo "c_preia_dublu: A preia cheia K NECOMIS; B aceeasi preluare → asteapta pe A; A COMMIT → B OCUPAT"
K3=d0000000-0000-4000-8000-0000000209a3
q "SELECT wa.srv_trimitere_pune('$K3', 'asistent', $C2, NULL, 'trei')" > /dev/null || exit 2
a_trimite "BEGIN;" "SELECT (wa.srv_trimitere_preia('$K3', 'A', 300, NULL, $ZI) ->> 'ok') AS pok \\gset" "\\warn REZ_preia :ERROR :SQLSTATE :pok"
a_ok preia || true
astept "true" "$(a_val preia)" "A a preluat"
b_ruleaza cp_preia "SELECT (wa.srv_trimitere_preia('$K3', 'B', 300, NULL, $ZI) ->> 'cod')" "$D/b_preia"
if b_blocat_de_a cp_preia; then echo "      ok  B asteapta pe A (FOR UPDATE)"; else echo "      ABATERE  B nu a asteptat pe A"; esec=$((esec + 1)); fi
a_trimite "COMMIT;" "\\warn REZ_preiac :ERROR :SQLSTATE"
a_ok preiac || true
b_termina "${B_PIDS[-1]}" 30 || true
astept "00000" "$(b_cod "$D/b_preia")" "B a terminat fara eroare"
astept "OCUPAT" "$(tr -d ' \n' < "$D/b_preia.stdout")" "B primeste OCUPAT (lacatul lui A)"

echo "c_lot_incrucisat: A lotul [a, b] NECOMIS pe C1; B lotul [b, a] → asteapta pe A (fara 40P01); A COMMIT → B 0 inserate, 2 existente"
LOT_AB='[{"cheie_sursa": "cp_cheie_00000a", "directie": "primit", "ora_mesaj": "2026-12-06T10:00:00+02:00", "text": "a"}, {"cheie_sursa": "cp_cheie_00000b", "directie": "primit", "ora_mesaj": "2026-12-06T10:01:00+02:00", "text": "b"}]'
LOT_BA='[{"cheie_sursa": "cp_cheie_00000b", "directie": "primit", "ora_mesaj": "2026-12-06T10:01:00+02:00", "text": "b"}, {"cheie_sursa": "cp_cheie_00000a", "directie": "primit", "ora_mesaj": "2026-12-06T10:00:00+02:00", "text": "a"}]'
a_trimite "BEGIN;" "SELECT (wa.srv_mesaje_scrie($C1, 'asistent', '$LOT_AB'::jsonb) ->> 'inserate') AS ins \\gset" "\\warn REZ_lot :ERROR :SQLSTATE :ins"
a_ok lot || true
astept "2" "$(a_val lot)" "A a inserat 2 (necomis)"
b_ruleaza cp_lot "SELECT (r ->> 'inserate') || '|' || (r ->> 'existente') FROM (SELECT wa.srv_mesaje_scrie($C1, 'asistent', '$LOT_BA'::jsonb) AS r) x" "$D/b_lot"
if b_blocat_de_a cp_lot; then echo "      ok  B asteapta pe A (contactul FOR NO KEY UPDATE: loturile se serializeaza)"; else echo "      ABATERE  B nu a asteptat pe A"; esec=$((esec + 1)); fi
a_trimite "COMMIT;" "\\warn REZ_lotc :ERROR :SQLSTATE"
a_ok lotc || true
b_termina "${B_PIDS[-1]}" 30 || true
astept "00000" "$(b_cod "$D/b_lot")" "B a terminat fara eroare (nu 40P01)"
astept "0|2" "$(tr -d ' \n' < "$D/b_lot.stdout")" "B: 0 inserate, 2 existente"

echo "c_progres_absent: fara rand de progres: A salveaza reperul NOU necomis; B reperul VECHI → asteapta pe A; A COMMIT → B REPER_VECHI"
a_trimite "BEGIN;" "SELECT (wa.srv_colectare_stare($C1, 'asistent', 'cp_cheie_00000b', true, false, 'nou') ->> 'ok') AS pr \\gset" "\\warn REZ_prog :ERROR :SQLSTATE :pr"
a_ok prog || true
astept "true" "$(a_val prog)" "A a salvat reperul nou (necomis)"
b_ruleaza cp_prog "SELECT (wa.srv_colectare_stare($C1, 'asistent', 'cp_cheie_00000a', true, false, 'vechi') ->> 'cod')" "$D/b_prog"
if b_blocat_de_a cp_prog; then echo "      ok  B asteapta pe A (contactul FOR NO KEY UPDATE)"; else echo "      ABATERE  B nu a asteptat pe A"; esec=$((esec + 1)); fi
a_trimite "COMMIT;" "\\warn REZ_progc :ERROR :SQLSTATE"
a_ok progc || true
b_termina "${B_PIDS[-1]}" 30 || true
astept "00000" "$(b_cod "$D/b_prog")" "B a terminat fara eroare"
astept "REPER_VECHI" "$(tr -d ' \n' < "$D/b_prog.stdout")" "B primeste REPER_VECHI"
astept "cp_cheie_00000b" "$(q "SELECT reper_cheie FROM public.wa_colectari WHERE contact_id = $C1 AND cont = 'asistent'")" "reperul salvat ramane cel nou"

echo "c_colectare_vs_sent (r3 P1-1): A tine o colectare NECOMISA pe C1; B confirma sent cu cheia WhatsApp K pe C1 → nu asteapta; A colecteaza apoi K → existenta"
K4=d0000000-0000-4000-8000-0000000209a4
q "SELECT wa.srv_trimitere_pune('$K4', 'asistent', $C1, NULL, 'patru'); SELECT wa.srv_trimitere_preia('$K4', 'e', 300, NULL, $ZI);
   SELECT wa.srv_trimitere_marcheaza('$K4', 1, 'dry_run_ok', NULL, NULL, NULL); SELECT wa.srv_trimitere_marcheaza('$K4', 1, 'expediere', NULL, NULL, NULL);" > /dev/null || exit 2
a_trimite "BEGIN;" "SELECT (wa.srv_mesaje_scrie($C1, 'asistent', '[{\"cheie_sursa\": \"cp_cheie_00000c\", \"directie\": \"primit\", \"ora_mesaj\": \"2026-12-06T10:30:00+02:00\", \"text\": \"c\"}]'::jsonb) ->> 'inserate') AS cv \\gset" "\\warn REZ_cv :ERROR :SQLSTATE :cv"
a_ok cv || true
astept "1" "$(a_val cv)" "A a inserat 1 (necomis; contactul C1 tinut FOR NO KEY UPDATE)"
b_ruleaza cp_sentk "SELECT (wa.srv_trimitere_marcheaza('$K4', 1, 'sent', 'SENT_OK', '2026-12-06T11:00:00+02:00'::timestamptz, 'cp_waid_00000k') ->> 'stare')" "$D/b_sentk"
# plafon scurt: dacă B ar aștepta lock-ul lui A (ciclul din r3), nu termină în 10 s → omorât + abatere
b_termina "${B_PIDS[-1]}" 10 || true
astept "00000" "$(b_cod "$D/b_sentk")" "confirmarea sent NU asteapta colectarea (KEY SHARE-ul FK compatibil cu FOR NO KEY UPDATE)"
astept "sent" "$(tr -d ' \n' < "$D/b_sentk.stdout")" "trimiterea K4 e sent"
a_trimite "SELECT (r ->> 'inserate') || '|' || (r ->> 'existente') || '|' || jsonb_array_length(r -> 'diferite') AS cv2 FROM (SELECT wa.srv_mesaje_scrie($C1, 'asistent', '[{\"cheie_sursa\": \"cp_waid_00000k\", \"directie\": \"trimis\", \"ora_mesaj\": \"2026-12-06T11:00:00+02:00\", \"text\": \"patru\"}]'::jsonb) AS r) x \\gset" "\\warn REZ_cv2 :ERROR :SQLSTATE :cv2"
a_ok cv2 || true
astept "0|1|0" "$(a_val cv2)" "A colecteaza aceeasi cheie K in aceeasi tranzactie: existenta, identica, fara 40P01"
a_trimite "COMMIT;" "\\warn REZ_cvc :ERROR :SQLSTATE"
a_ok cvc || true
astept "1" "$(q "SELECT count(*) FROM public.wa_mesaje WHERE cont = 'asistent' AND cheie_sursa = 'cp_waid_00000k'")" "un singur mesaj pe cheia K"

echo "c_rev_nowait: A tine o colectare NECOMISA; B: revenirea → refuz imediat (55P03), nimic schimbat"
a_trimite "BEGIN;" "SELECT (wa.srv_mesaje_scrie($C1, 'asistent', '[{\"cheie_sursa\": \"cp_cheie_000001\", \"directie\": \"primit\", \"ora_mesaj\": \"2026-12-06T10:00:00+02:00\", \"text\": \"x\"}]'::jsonb) ->> 'inserate') AS ci \\gset" "\\warn REZ_col :ERROR :SQLSTATE :ci"
a_ok col || true
b_fisier cp_rev "$D/rev_tx.sql" "$D/rev_b"
b_termina "${B_PIDS[-1]}" 90 || true
astept "55P03" "$(b_cod "$D/rev_b")" "revenirea cu wa_mesaje ocupat (LOCK … NOWAIT) = 55P03 imediat"
astept "1|1|5" "$(q "$STARE")" "nimic schimbat dupa refuz"
a_trimite "ROLLBACK;" "\\warn REZ_colr :ERROR :SQLSTATE"
a_ok colr || true

if [ "$esec" = 0 ]; then echo "TOTUL OK"; else echo "ESEC: $esec asteptari nu se tin"; fi
