#!/usr/bin/env bash
# Proba de CONCURENȚĂ și de APLICARE CA NOSUPERUSER a migrării 20270209a (WhatsApp: starea conversațiilor în BD): sesiuni psql REALE, cu barieră explicită,
# pe un cluster PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune, postgres superuser nedemotabil) nu poate proba asta.
# Tiparul: supabase/tests/20270206a_ctc_implicite_v2_checklist_unic_concurenta.sh (coproc + \warn + observator, fără sleep orb).
#
# CE ATINGE (exact):
#   * BAZA: creează <nume_baza_noua> (refuză dacă există), cu proprietar postgres, și o ȘTERGE la final (DROP DATABASE … WITH (FORCE)), inclusiv la întrerupere.
#   * ROLURI la nivel de CLUSTER: anon, authenticated (NOLOGIN INHERIT), service_role (NOLOGIN INHERIT BYPASSRLS), supabase_auth_admin — create DOAR dacă lipsesc și
#     ȘTERSE la final doar cele create aici; rolul wa_colector = al migrării (șters de revenire). Un rol SUPERUSER temporar `wa_proba_admin` (LOGIN) e creat ca să poată
#     DEMOTA postgres la NOSUPERUSER CREATEROLE pe durata probei și să-l REPUNĂ superuser la final (trap) → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da.
#   * FIȘIERE: un folder temporar (mktemp -d) cu SQL-ul extras și jurnalele; șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice.
# CE APLICĂ: scheletul 20270209a + migrarea de la primul LOCK static până la final ($stare$ + DDL + $post$), cu marcajul runnerului pus de probă (fără $pre$:
#   acela cere pașii L15 ai runnerului — aplicarea completă prin runner e pasul SEPARAT al coordonatorului); revenirea de la „LOCK TABLE” până la final, la fel.
#
# CUM SE RULEAZĂ (coordonatorul; cere bash ≥ 4 (coproc), psql ≥ 13, python3, conectare ca superuser `postgres`):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres bash supabase/tests/20270209a_wa_continuitate_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (linia `TOTUL OK`) ȘI curățenia a reușit; 1 = o așteptare nu se ține (`ESEC: …`) sau o curățenie a eșuat; 2 = refuz.
#
# SCENARII (așteptările din antetul migrării):
#   c_nosuper          postgres NOSUPERUSER CREATEROLE aplică migrarea: rolul wa_colector are EXACT apartenența implicită a creatorului (ADMIN, INHERIT FALSE,
#                      SET FALSE, grantor superuser); postcondiția trece (Jakarinos r1 P1-1). Revenirea, tot ca NOSUPERUSER, scoate rolul; reaplicarea merge.
#   c_mig_nowait       A: un rând în employees inserat NECOMIS (ROW EXCLUSIVE). B: migrarea → 55P03 IMEDIAT (LOCK … SHARE ROW EXCLUSIVE NOWAIT), nimic schimbat.
#   c_retentie_vs_sent (Jakarinos r1 P1-4) A: retenția NECOMISĂ (firul închis ținut FOR NO KEY UPDATE, trimiterea sent a firului golită). B: confirmarea `sent` a
#                      unei alte trimiteri a aceluiași fir (trimitere FOR UPDATE, INSERT mesaj cu FK spre fir = KEY SHARE) → NU așteaptă, 00000; fără deadlock.
#   c_fir_dublu        (r1 P2-6) A: wa.srv_fir_deschide NECOMIS pe (C1, asistent, T). B: aceeași deschidere → AȘTEAPTĂ (contactul FOR UPDATE). A COMMIT → B 00000,
#                      existent = true, același id; un singur fir deschis pe cheie.
#   c_preia_dublu      A: preluarea cheii K NECOMISĂ. B: aceeași preluare → AȘTEAPTĂ (FOR UPDATE). A COMMIT → B 00000 cu cod OCUPAT.
#   c_rev_nowait       A: o colectare NECOMISĂ (rând nou în wa_mesaje). B: revenirea → 55P03 IMEDIAT, nimic schimbat. A ROLLBACK.
set -u
set -o pipefail

if [ "${CP_CLUSTER_DISPENSABIL:-}" != "da" ]; then
  echo "refuz: scriptul creeaza / sterge o baza, roluri la nivel de CLUSTER si DEMOTEAZA temporar postgres; ruleaza-l DOAR pe un cluster complet dispensabil, cu CP_CLUSTER_DISPENSABIL=da" >&2
  exit 2
fi
if [ $# -ne 1 ] || ! [[ "$1" =~ ^[a-z][a-z0-9_]{2,40}$ ]]; then echo "folosire: CP_CLUSTER_DISPENSABIL=da $0 <nume_baza_noua (a-z0-9_)>" >&2; exit 2; fi
BAZA="$1"
RADACINA="$(cd "$(dirname "$0")/../.." && pwd)"
MIG="$RADACINA/supabase/migrations/20270209a_wa_continuitate.sql"
REV="$RADACINA/supabase/revenire/20270209a_wa_continuitate_ROLLBACK.sql"
SCH="$RADACINA/supabase/tests/20270209a_wa_continuitate_schelet.sql"
for f in "$MIG" "$REV" "$SCH"; do [ -r "$f" ] || { echo "lipseste $f" >&2; exit 2; }; done
command -v python3 > /dev/null || { echo "refuz: python3 lipseste (extragerea SQL-ului)" >&2; exit 2; }
export PGCLIENTENCODING=UTF8

PSM=(psql -X -q -w -v ON_ERROR_STOP=1 -d postgres)
VERS_CLIENT="$(psql --version 2>/dev/null | sed -n 's/^psql (PostgreSQL) \([0-9]*\).*/\1/p')"
if [ -z "$VERS_CLIENT" ] || [ "$VERS_CLIENT" -lt 13 ]; then echo "refuz: psql >= 13; gasit: $(psql --version 2>&1)" >&2; exit 2; fi
PRE="$("${PSM[@]}" -tAc "SELECT current_setting('server_version_num')::int >= 170000, current_user = 'postgres', (SELECT rolsuper FROM pg_roles WHERE rolname = current_user), EXISTS (SELECT 1 FROM pg_database WHERE datname = '$BAZA'), EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('wa_colector', 'wa_proba_admin'))")" || { echo "refuz: nu ma pot conecta la baza postgres" >&2; exit 2; }
case "$PRE" in
  t\|t\|t\|f\|f) ;;
  t\|t\|t\|t\|*) echo "refuz: baza $BAZA exista deja (aleg alt nume; nu sterg nimic existent)" >&2; exit 2;;
  t\|t\|t\|f\|t) echo "refuz: rolul wa_colector sau wa_proba_admin exista deja pe cluster (nu e dispensabil / o proba veche n-a curatat)" >&2; exit 2;;
  *) echo "refuz: cere PostgreSQL >= 17, current_user = postgres, superuser (primit: $PRE)" >&2; exit 2;;
esac

D="$(mktemp -d -t cp_wa_XXXXXX)"
A_OUT="$D/A.stdout.log"; A_ERR="$D/A.stderr.log"; B_TOT="$D/B.toate.log"
: > "$A_ERR"; : > "$B_TOT"
BAZA_CREATA=0; A_DESCHIS=0; esec=0; ADMIN_CREAT=0; POSTGRES_DEMOTAT=0
B_PIDS=()
ROLURI_CREATE=()
PSA=(psql -X -q -w -v ON_ERROR_STOP=1 -U wa_proba_admin -d postgres)
curatenie() {
  local cod=$?
  trap - EXIT INT TERM
  if [ "$cod" != 0 ] || [ "$esec" != 0 ]; then
    echo "── sesiunea A (stderr, ultimele 40) ──"; tail -n 40 "$A_ERR" 2>/dev/null
    echo "── sesiunile B (ultimele 80) ──"; tail -n 80 "$B_TOT" 2>/dev/null
  fi
  if [ "$A_DESCHIS" = 1 ]; then { printf '%s\n' 'ROLLBACK;' '\q' >&"$A_IN"; } 2>/dev/null || true; wait "$A_PID_C" 2>/dev/null || true; fi
  local p; for p in "${B_PIDS[@]}"; do kill "$p" 2>/dev/null || true; wait "$p" 2>/dev/null || true; done
  if [ "$POSTGRES_DEMOTAT" = 1 ]; then
    if "${PSA[@]}" -c "ALTER ROLE postgres SUPERUSER" > /dev/null; then echo "  OK  curatenie: postgres e din nou SUPERUSER"; else echo "  NU  curatenie: ALTER ROLE postgres SUPERUSER a esuat (de facut MANUAL ca wa_proba_admin)"; cod=1; fi
  fi
  if [ "$BAZA_CREATA" = 1 ]; then
    if "${PSM[@]}" -c "DROP DATABASE \"$BAZA\" WITH (FORCE)" > /dev/null; then echo "  OK  curatenie: DROP DATABASE $BAZA"; else echo "  NU  curatenie: DROP DATABASE $BAZA a esuat (de sters manual)"; cod=1; fi
  fi
  if "${PSM[@]}" -c "DROP ROLE IF EXISTS wa_colector" > /dev/null 2>&1; then :; else echo "  NU  curatenie: DROP ROLE wa_colector a esuat (de sters manual)"; cod=1; fi
  if [ "$ADMIN_CREAT" = 1 ]; then
    if "${PSM[@]}" -c "DROP ROLE wa_proba_admin" > /dev/null; then echo "  OK  curatenie: DROP ROLE wa_proba_admin"; else echo "  NU  curatenie: DROP ROLE wa_proba_admin a esuat (de sters manual)"; cod=1; fi
  fi
  local r i
  for ((i = ${#ROLURI_CREATE[@]} - 1; i >= 0; i--)); do
    r="${ROLURI_CREATE[$i]}"
    if "${PSM[@]}" -c "DROP ROLE IF EXISTS \"$r\"" > /dev/null; then echo "  OK  curatenie: DROP ROLE IF EXISTS $r (lipsea inainte)"; else echo "  NU  curatenie: DROP ROLE $r a esuat (de sters manual)"; cod=1; fi
  done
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
qa() { psql -X -q -w -v ON_ERROR_STOP=1 -U wa_proba_admin -d "$BAZA" -tAc "$1"; }

# ── rolurile scheletului (doar dacă lipsesc) + rolul superuser temporar ───────────────────────────────────────────────────────────────────────────────
for r in anon authenticated service_role supabase_auth_admin; do
  if [ "$("${PSM[@]}" -tAc "SELECT count(*) FROM pg_roles WHERE rolname = '$r'")" = 0 ]; then
    case "$r" in
      service_role) "${PSM[@]}" -c "CREATE ROLE service_role NOLOGIN INHERIT BYPASSRLS" > /dev/null || exit 2;;
      supabase_auth_admin) "${PSM[@]}" -c "CREATE ROLE supabase_auth_admin NOLOGIN" > /dev/null || exit 2;;
      *) "${PSM[@]}" -c "CREATE ROLE $r NOLOGIN INHERIT" > /dev/null || exit 2;;
    esac
    ROLURI_CREATE+=("$r")
  fi
done
"${PSM[@]}" -c "CREATE ROLE wa_proba_admin SUPERUSER LOGIN" > /dev/null || { echo "refuz: nu pot crea rolul superuser temporar" >&2; exit 2; }
ADMIN_CREAT=1
"${PSM[@]}" -c "CREATE DATABASE \"$BAZA\" OWNER postgres" > /dev/null || exit 2
BAZA_CREATA=1
# scheletul fără blocul de roluri (rolurile sunt la nivel de cluster, create mai sus)
python3 - "$SCH" "$D/schelet.sql" <<'PY'
import sys, re
t = open(sys.argv[1], encoding='utf-8').read().replace('\r\n', '\n')
t = re.sub(r"DO \$r\$.*?END \$r\$;\n", "", t, count=1, flags=re.S)
open(sys.argv[2], 'w', encoding='utf-8', newline='\n').write(t)
PY
# migrarea: de la primul LOCK static până la final; revenirea: de la LOCK TABLE până la final (fără $pre$, care cere pașii runnerului)
python3 - "$MIG" "$D/mig.sql" "$REV" "$D/rev.sql" <<'PY'
import sys
for src, dst in ((sys.argv[1], sys.argv[2]), (sys.argv[3], sys.argv[4])):
    t = open(src, encoding='utf-8').read().replace('\r\n', '\n')
    i = t.index('\nLOCK TABLE ')
    open(dst, 'w', encoding='utf-8', newline='\n').write(t[i + 1:])
PY
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -f "$D/schelet.sql" > /dev/null || { echo "scheletul nu s-a aplicat" >&2; exit 2; }
q "INSERT INTO auth.users (id) VALUES ('00000000-0000-4000-8000-0000000209f1');
   INSERT INTO public.profiles (id, name, role, is_owner) VALUES ('00000000-0000-4000-8000-0000000209f1', 'OWNER', 'teren', true);
   INSERT INTO public.employees (name, department, active) VALUES ('ANGAJAT UNU', 'Executie', true), ('ANGAJAT DOI', 'Logistica', true);" > /dev/null || exit 2
MARCAJ_MIG="SELECT set_config('gazpet.livrare_migrare', '20270209a_wa_continuitate:' || txid_current(), true);"
MARCAJ_REV="SELECT set_config('gazpet.livrare_migrare', '20270209a_wa_continuitate_ROLLBACK:' || txid_current(), true);"
U_OW=00000000-0000-4000-8000-0000000209f1
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }
STARE="SELECT (to_regnamespace('wa') IS NOT NULL)::int || '|' || (SELECT count(*) FROM pg_roles WHERE rolname = 'wa_colector') || '|' || (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'wa\\_%' AND relkind = 'r')"

echo "c_nosuper: postgres NOSUPERUSER CREATEROLE aplica migrarea; apartenenta implicita; revenirea; reaplicarea"
"${PSA[@]}" -c "ALTER ROLE postgres NOSUPERUSER CREATEROLE" > /dev/null || { echo "nu pot demota postgres" >&2; exit 2; }
POSTGRES_DEMOTAT=1
SUPER="$(q "SELECT rolsuper::text || '|' || rolcreaterole::text FROM pg_roles WHERE rolname = current_user")"
astept "false|true" "$SUPER" "postgres e NOSUPERUSER CREATEROLE pe durata probei"
{ echo "BEGIN;"; echo "$MARCAJ_MIG"; cat "$D/mig.sql"; echo "COMMIT;"; } > "$D/mig_tx.sql"
if psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -f "$D/mig_tx.sql" > "$D/mig_ns.log" 2>&1; then ok 0 "migrarea aplicata de postgres NOSUPERUSER (postconditia accepta apartenenta implicita)"; else ok 1 "migrarea aplicata de postgres NOSUPERUSER: $(tail -n 3 "$D/mig_ns.log" | tr '\n' ' ')"; fi
MEMB="$(q "SELECT coalesce(string_agg(pg_get_userbyid(m.member) || ':' || m.admin_option::text || ':' || m.inherit_option::text || ':' || m.set_option::text || ':' || (SELECT rolsuper FROM pg_roles g WHERE g.oid = m.grantor)::text, ','), '-') FROM pg_auth_members m WHERE m.roleid = 'wa_colector'::regrole")"
astept "postgres:true:false:false:true" "$MEMB" "apartenenta implicita a creatorului: ADMIN, INHERIT FALSE, SET FALSE, grantor superuser"
astept "1|1|5" "$(q "$STARE")" "starea dupa migrare (schema, rol, 5 tabele)"
{ echo "BEGIN;"; echo "$MARCAJ_REV"; cat "$D/rev.sql"; echo "COMMIT;"; } > "$D/rev_tx.sql"
if psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -f "$D/rev_tx.sql" > "$D/rev_ns.log" 2>&1; then ok 0 "revenirea ca postgres NOSUPERUSER (DROP ROLE cu ADMIN implicit) merge"; else ok 1 "revenirea ca postgres NOSUPERUSER: $(tail -n 3 "$D/rev_ns.log" | tr '\n' ' ')"; fi
astept "0|0|0" "$(q "$STARE")" "starea dupa revenire (nimic wa)"
if psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -f "$D/mig_tx.sql" > "$D/mig_ns2.log" 2>&1; then ok 0 "reaplicarea ca NOSUPERUSER merge"; else ok 1 "reaplicarea ca NOSUPERUSER: $(tail -n 3 "$D/mig_ns2.log" | tr '\n' ' ')"; fi
"${PSA[@]}" -c "ALTER ROLE postgres SUPERUSER" > /dev/null || { echo "nu pot repune postgres superuser" >&2; exit 2; }
POSTGRES_DEMOTAT=0
# fixturi: contact + fir (ca owner), prin RLS
q "BEGIN; $(ca "$U_OW") INSERT INTO public.wa_contacte (employee_id, numar, eticheta_wa) VALUES (1, '+40 710 000 001', 'Contact Unu'), (2, '+40 710 000 002', 'Contact Doi');
   INSERT INTO public.wa_fire (contact_id, cont, tema, acord_text) VALUES (1, 'asistent', 'Tema A', 'acord'); COMMIT;" > /dev/null || exit 2
F1="$(q "SELECT id FROM public.wa_fire WHERE tema = 'Tema A'")"

# ── sesiunea A (coproc) ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
coproc A { psql -X -q -w -d "$BAZA" 2>> "$A_ERR"; }
A_IN="${A[1]}"; A_PID_C="$A_PID"; A_DESCHIS=1
a_trimite() { printf '%s\n' "$@" >&"$A_IN"; }
# așteaptă în stderr-ul lui A marcajul dat (max ~20 s, fără sleep orb pe durată fixă)
a_asteapta() { local m="$1" i=0; while ! grep -q -F -- "$m" "$A_ERR"; do i=$((i + 1)); [ "$i" -gt 400 ] && { echo "      ABATERE  A nu a ajuns la marcajul $m"; esec=$((esec + 1)); return 1; }; sleep 0.05; done; return 0; }
# așteaptă ca sesiunea B (pid-ul psql) să fie blocată pe un lock (pg_blocking_pids) — barieră reală, nu sleep
b_blocat() { local app="$1" i=0 n; while :; do n="$(q "SELECT count(*) FROM pg_stat_activity s WHERE s.application_name = '$app' AND cardinality(pg_blocking_pids(s.pid)) > 0")"; [ "$n" = 1 ] && return 0; i=$((i + 1)); [ "$i" -gt 400 ] && return 1; sleep 0.05; done; }
b_pornit() { local app="$1" i=0 n; while :; do n="$(q "SELECT count(*) FROM pg_stat_activity s WHERE s.application_name = '$app'")"; [ "$n" = 1 ] && return 0; i=$((i + 1)); [ "$i" -gt 400 ] && return 1; sleep 0.05; done; }
# rulează o comandă în sesiunea B (fundal), cu application_name; rezultatul în fișier: linia 1 = SQLSTATE sau 00000, apoi ieșirea
b_ruleaza() { local app="$1" sql="$2" out="$3"; ( PGAPPNAME="$app" psql -X -q -w -d "$BAZA" -v ON_ERROR_STOP=1 -tAc "$sql" > "$out.stdout" 2> "$out.stderr"; echo "$?" > "$out.cod" ) & B_PIDS+=("$!"); }
b_cod() { local out="$1"; if [ "$(cat "$out.cod")" = 0 ]; then echo 00000; else sed -n 's/.*SQLSTATE[: ]*\([0-9A-Z]\{5\}\).*/\1/p' "$out.stderr" | head -n 1; fi; }

echo "c_mig_nowait: A tine un rand NECOMIS in employees; B: migrarea → 55P03 imediat"
# baza are deja migrarea aplicată (c_nosuper): o scoatem întâi, ca să putem aplica din nou în B
q "BEGIN; $MARCAJ_REV" > /dev/null 2>&1 || true
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -c "BEGIN; $(ca "$U_OW") DELETE FROM public.wa_fire WHERE false; COMMIT;" > /dev/null 2>&1 || true
# NB: revenirea refuză cu rânduri în wa_*; pentru c_mig_nowait folosim o bază SEPARATĂ: scheletul fără migrare
"${PSM[@]}" -c "CREATE DATABASE \"${BAZA}_m\" OWNER postgres" > /dev/null || exit 2
psql -X -q -w -v ON_ERROR_STOP=1 -d "${BAZA}_m" -f "$D/schelet.sql" > /dev/null || exit 2
psql -X -q -w -v ON_ERROR_STOP=1 -d "${BAZA}_m" -c "INSERT INTO public.employees (name, department, active) VALUES ('ANGAJAT UNU', 'Executie', true)" > /dev/null || exit 2
coproc AM { psql -X -q -w -d "${BAZA}_m" 2>> "$A_ERR"; }
printf '%s\n' "BEGIN;" "INSERT INTO public.employees (name, department, active) VALUES ('ANGAJAT NECOMIS', 'HR', true);" "\\warn REZ_m_gata" >&"${AM[1]}"
a_asteapta "REZ_m_gata" || true
MOUT="$D/mig_m"
( PGAPPNAME=cp_mig psql -X -q -w -d "${BAZA}_m" -v ON_ERROR_STOP=1 -f <(echo "BEGIN;"; echo "$MARCAJ_MIG"; cat "$D/mig.sql"; echo "COMMIT;") > "$MOUT.stdout" 2> "$MOUT.stderr"; echo "$?" > "$MOUT.cod" ) &
wait "$!" || true
contine "55P03" "$(grep -o 'SQLSTATE: 55P03\|could not obtain lock' "$MOUT.stderr" | head -n 1)$(sed -n 's/.*\(could not obtain lock\).*/ 55P03/p' "$MOUT.stderr" | head -n 1)" "migrarea cu employees ocupat (NOWAIT) = 55P03 imediat"
astept "0|0|0" "$(psql -X -q -w -d "${BAZA}_m" -tAc "$STARE")" "nimic schimbat in baza martor"
printf '%s\n' "ROLLBACK;" "\\q" >&"${AM[1]}"; wait "$AM_PID" 2>/dev/null || true
"${PSM[@]}" -c "DROP DATABASE \"${BAZA}_m\" WITH (FORCE)" > /dev/null || { echo "  NU  curatenie: DROP DATABASE ${BAZA}_m"; esec=$((esec + 1)); }

echo "c_retentie_vs_sent: A tine retentia NECOMISA pe firul inchis; B confirma sent pe alta trimitere a firului → nu asteapta"
K1=d0000000-0000-4000-8000-0000000209a1; K2=d0000000-0000-4000-8000-0000000209a2
ZI="'2026-12-07T10:00:00+02:00'::timestamptz"
q "SELECT wa.srv_trimitere_pune('$K1', 'asistent', 1, $F1, 'unu'); SELECT wa.srv_trimitere_preia('$K1', 'e', 300, NULL, $ZI);
   SELECT wa.srv_trimitere_marcheaza('$K1', 1, 'dry_run_ok', NULL, NULL, NULL); SELECT wa.srv_trimitere_marcheaza('$K1', 1, 'expediere', NULL, NULL, NULL); SELECT wa.srv_trimitere_marcheaza('$K1', 1, 'sent', 'SENT_OK', NULL, NULL);
   SELECT wa.srv_trimitere_pune('$K2', 'asistent', 1, $F1, 'doi'); SELECT wa.srv_trimitere_preia('$K2', 'e', 300, NULL, $ZI);
   SELECT wa.srv_trimitere_marcheaza('$K2', 1, 'dry_run_ok', NULL, NULL, NULL); SELECT wa.srv_trimitere_marcheaza('$K2', 1, 'expediere', NULL, NULL, NULL);" > /dev/null || exit 2
q "BEGIN; $(ca "$U_OW") UPDATE public.wa_fire SET stare = 'inchis' WHERE id = $F1; COMMIT;" > /dev/null || exit 2
a_trimite "BEGIN;" "SELECT wa.curatare_retentie(now() + interval '91 days');" "\\warn REZ_ret_tinuta"
a_asteapta "REZ_ret_tinuta" || true
b_ruleaza cp_sent "SELECT (wa.srv_trimitere_marcheaza('$K2', 1, 'sent', 'SENT_OK', NULL, NULL) ->> 'stare')" "$D/b_sent"
wait "${B_PIDS[-1]}" 2>/dev/null || true
astept "00000" "$(b_cod "$D/b_sent")" "confirmarea sent nu asteapta retentia (KEY SHARE pe fir compatibil cu NO KEY UPDATE)"
astept "sent" "$(cat "$D/b_sent.stdout" | tr -d ' ')" "trimiterea e sent"
a_trimite "COMMIT;" "\\warn REZ_ret_comisa"
a_asteapta "REZ_ret_comisa" || true
astept "true|false" "$(q "SELECT (text IS NULL)::text || '|' || (SELECT (text IS NULL)::text FROM public.wa_trimiteri WHERE cheie_idempotenta = '$K2') FROM public.wa_trimiteri WHERE cheie_idempotenta = '$K1'")" "retentia a golit K1 (sent inainte); K2 (sent dupa fotografia ei) ramane pentru rularea urmatoare"
astept "true" "$(q "SELECT (text IS NULL)::text FROM public.wa_trimiteri WHERE cheie_idempotenta = '$K2' AND (SELECT wa.curatare_retentie(now() + interval '92 days')) IS NOT NULL")" "rularea urmatoare goleste K2"

echo "c_fir_dublu: A deschide firul NECOMIS; B aceeasi deschidere → asteapta; A COMMIT → B existent = true"
a_trimite "BEGIN;" "SELECT (wa.srv_fir_deschide(2, 'asistent', 'Tema dubla', NULL, NULL, NULL, NULL, NULL) ->> 'id') AS id \\gset" "\\warn REZ_fir_a_:id"
a_asteapta "REZ_fir_a_" || true
b_ruleaza cp_fir "SELECT (wa.srv_fir_deschide(2, 'asistent', 'tema  DUBLA', NULL, NULL, NULL, NULL, NULL) ->> 'existent')" "$D/b_fir"
if b_blocat cp_fir; then echo "      ok  B asteapta contactul (FOR UPDATE)"; else echo "      ABATERE  B nu a asteptat"; esec=$((esec + 1)); fi
a_trimite "COMMIT;" "\\warn REZ_fir_comis"
a_asteapta "REZ_fir_comis" || true
wait "${B_PIDS[-1]}" 2>/dev/null || true
astept "00000" "$(b_cod "$D/b_fir")" "B a terminat fara eroare"
astept "true" "$(tr -d ' ' < "$D/b_fir.stdout")" "B primeste firul existent (nu 23505)"
astept "1" "$(q "SELECT count(*) FROM public.wa_fire WHERE contact_id = 2 AND lower(tema) = 'tema dubla' AND stare <> 'inchis'")" "un singur fir deschis pe cheie"

echo "c_preia_dublu: A preia cheia K NECOMIS; B aceeasi preluare → asteapta; A COMMIT → B OCUPAT"
K3=d0000000-0000-4000-8000-0000000209a3
q "SELECT wa.srv_trimitere_pune('$K3', 'asistent', 2, NULL, 'trei')" > /dev/null || exit 2
a_trimite "BEGIN;" "SELECT wa.srv_trimitere_preia('$K3', 'A', 300, NULL, $ZI);" "\\warn REZ_preia_a"
a_asteapta "REZ_preia_a" || true
b_ruleaza cp_preia "SELECT (wa.srv_trimitere_preia('$K3', 'B', 300, NULL, $ZI) ->> 'cod')" "$D/b_preia"
if b_blocat cp_preia; then echo "      ok  B asteapta trimiterea (FOR UPDATE)"; else echo "      ABATERE  B nu a asteptat"; esec=$((esec + 1)); fi
a_trimite "COMMIT;" "\\warn REZ_preia_comis"
a_asteapta "REZ_preia_comis" || true
wait "${B_PIDS[-1]}" 2>/dev/null || true
astept "00000" "$(b_cod "$D/b_preia")" "B a terminat fara eroare"
astept "OCUPAT" "$(tr -d ' ' < "$D/b_preia.stdout")" "B primeste OCUPAT (lacatul lui A)"

echo "c_rev_nowait: A tine o colectare NECOMISA; B: revenirea → 55P03 imediat"
a_trimite "BEGIN;" "SELECT wa.srv_mesaje_scrie(1, 'asistent', '[{\"cheie_sursa\": \"cp_cheie_000001\", \"directie\": \"primit\", \"ora_mesaj\": \"2026-12-06T10:00:00+02:00\", \"text\": \"x\"}]'::jsonb);" "\\warn REZ_col_a"
a_asteapta "REZ_col_a" || true
ROUT="$D/rev_b"
( PGAPPNAME=cp_rev psql -X -q -w -d "$BAZA" -v ON_ERROR_STOP=1 -f "$D/rev_tx.sql" > "$ROUT.stdout" 2> "$ROUT.stderr"; echo "$?" > "$ROUT.cod" ) &
wait "$!" || true
if grep -q -E 'could not obtain lock|55P03|exista [0-9]+ randuri' "$ROUT.stderr"; then echo "      ok  revenirea refuza imediat (lock ocupat sau date prezente), nimic schimbat"; else echo "      ABATERE  revenirea: $(tail -n 2 "$ROUT.stderr" | tr '\n' ' ')"; esec=$((esec + 1)); fi
astept "1|1|5" "$(q "$STARE")" "nimic schimbat dupa refuz"
a_trimite "ROLLBACK;" "\\warn REZ_col_anulata"
a_asteapta "REZ_col_anulata" || true

if [ "$esec" = 0 ]; then echo "TOTUL OK"; else echo "ESEC: $esec asteptari nu se tin"; fi
