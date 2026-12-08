#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270214a (Ofertare: coada graficului automat): sesiuni psql REALE, cu barieră explicită (pg_blocking_pids), pe un cluster
# PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta. Tiparul: supabase/tests/20270209a_wa_continuitate_concurenta.sh.
#
# CE ATINGE (exact):
#   * BAZE: creează <nume_baza_noua> și <nume_baza_noua>_m (refuză dacă există vreuna), cu proprietar postgres; le ȘTERGE la final (DROP DATABASE … WITH (FORCE)),
#     și la întrerupere (trap), DOAR pe cele create de această rulare.
#   * ROLURI la nivel de CLUSTER: anon, authenticated, service_role (NOLOGIN; service_role BYPASSRLS) — create DOAR dacă lipsesc și ȘTERSE la final doar cele create
#     aici. Nicio apartenență la nivel de cluster nu e adăugată: sesiunile care schimbă rolul (SET LOCAL ROLE anon / authenticated) rulează pe conexiunea
#     superuser-ului BOOTSTRAP. Apartenențele rolurilor atinse se fotografiază la început și se compară la final. Rolul `postgres` (NU bootstrap) e DEMOTAT la
#     NOSUPERUSER CREATEROLE după schelet (rolul de livrare de pe producție nu e superuser) și REPUS EXACT la final, și în trap.
#     → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da.
#   * FIȘIERE: un folder temporar (mktemp -d), șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice (licitații / conturi de test).
# CE APLICĂ: scheletul supabase/tests/20270214a_ofertare_grafic_coada_schelet.sql + migrarea de la primul „LOCK TABLE” până la final ($stare$ + DDL + $post$), cu
#   marcajul runnerului pus de probă (fără $pre$: acela cere pașii L15 ai runnerului — aplicarea completă prin runner e pasul SEPARAT al coordonatorului);
#   revenirea de la „LOCK TABLE” până la final, la fel.
# CLUSTERUL: superuser-ul BOOTSTRAP nu-și poate pierde SUPERUSER, deci clusterul se inițializează cu alt utilizator bootstrap decât postgres:
#     initdb -U cp_boot -D <dir> …;  pg_ctl … start;  psql -U cp_boot -d postgres -c "CREATE ROLE postgres SUPERUSER LOGIN"
# CUM SE RULEAZĂ (coordonatorul; bash ≥ 4 (coproc), psql ≥ 13, python3):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=cp_boot bash supabase/tests/20270214a_ofertare_grafic_coada_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (`TOTUL OK`) ȘI curățenia a reușit; 1 = o așteptare nu se ține / o curățenie a eșuat; 2 = refuz. NETESTAT pe un cluster
#   real în sesiunea de cod (fără PostgreSQL local): verificate doar sintaxa bash și extragerea SQL-ului, aplicată pe PGlite (proba locală, secțiunea 0).
#   Sesiunile B: lock_timeout 20 s, statement_timeout 60 s; SQLSTATE-ul lor din codul de ieșire psql + formatul VERBOSE (autoverificat la început).
#
# SCENARII (așteptările din antetul migrării):
#   c_mig_nowait      (baza _m) A: un rând NECOMIS în grafic_versiuni (ROW EXCLUSIVE). B: migrarea → 55P03 IMEDIAT (LOCK … SHARE ROW EXCLUSIVE NOWAIT), nimic schimbat.
#   c_preia_skip      două cereri în coadă. A: preluarea NECOMISĂ (prima cerere, FOR UPDATE). B: preluarea → NU așteaptă (SKIP LOCKED), ia a DOUA cerere.
#                     A COMMIT → o a treia preluare = NULL. Cele două cereri au preluări și lucrători diferiți (nicio preluare dublă).
#   c_preia_una       o singură cerere. A: preluarea NECOMISĂ. B: preluarea → NU așteaptă, întoarce NULL. A ROLLBACK → C: preluarea o ia.
#   c_porneste_dublu  A: pornirea NECOMISĂ (RESP, licitația L1). B: pornirea pe aceeași licitație (OWNER) → AȘTEAPTĂ pe A (indexul unic parțial). A COMMIT →
#                     B 00000 cu existent = true și ACELAȘI id; o singură cerere vie pe licitație.
#   c_opreste_vs_rezultat  A: oprirea NECOMISĂ a unei cereri preluate (rândul cererii FOR UPDATE prin UPDATE). B: rezultatul workerului pe preluarea veche →
#                     AȘTEAPTĂ pe A; A COMMIT → B = PT409 (preluarea nu mai e valabilă), nicio întrebare scrisă, cererea rămâne „oprit”.
#   c_deconteaza_vs_preia  A: decontarea NECOMISĂ a unui apel pe o cerere cu termenul de preluare expirat (cererea + apelul FOR UPDATE). B: preluarea (care
#                     curăță preluările expirate) → NU așteaptă (SKIP LOCKED pe cererea ținută), termină în ≤ 10 s, fără 40P01; A COMMIT → apelul „decontat”.
#   c_sursa_vs_rezultat  A: o modificare NECOMISĂ a unei cantități a licitației (ROW EXCLUSIVE). B: rezultatul workerului cu amprenta citită înainte → AȘTEAPTĂ pe A
#                     (SHARE pe tabelele surselor); A COMMIT → B = {ok:false, motiv:'surse_schimbate'}, nimic salvat, cererea înapoi în coadă.
#   c_delete_vs_rezultat (runda 3, L06) ștergerea licitației (rândul ei, apoi cererea prin ON DELETE CASCADE) vs salvarea rezultatului (licitația FOR SHARE ÎNAINTEA
#                     cererii), în ambele ordini: cel de-al doilea AȘTEAPTĂ pe primul (pg_blocking_pids), fără 40P01; ștergerea întâi → salvarea = PT409;
#                     salvarea întâi → ștergerea reușește după COMMIT și ia cererea + întrebările prin CASCADE.
#   c_rev_nowait      A: o pornire NECOMISĂ (rând nou în coadă). B: revenirea → 55P03 imediat (LOCK … NOWAIT), nimic schimbat. A ROLLBACK.
set -u
set -o pipefail

if [ "${CP_CLUSTER_DISPENSABIL:-}" != "da" ]; then
  echo "refuz: scriptul creeaza / sterge baze, roluri la nivel de CLUSTER si DEMOTEAZA temporar postgres; ruleaza-l DOAR pe un cluster complet dispensabil, cu CP_CLUSTER_DISPENSABIL=da" >&2
  exit 2
fi
if [ $# -ne 1 ] || ! [[ "$1" =~ ^[a-z][a-z0-9_]{2,40}$ ]]; then echo "folosire: CP_CLUSTER_DISPENSABIL=da $0 <nume_baza_noua (a-z0-9_)>" >&2; exit 2; fi
BAZA="$1"; BAZA_M="${BAZA}_m"
RADACINA="$(cd "$(dirname "$0")/../.." && pwd)"
MIG="$RADACINA/supabase/migrations/20270214a_ofertare_grafic_coada.sql"
REV="$RADACINA/supabase/revenire/20270214a_ofertare_grafic_coada_ROLLBACK.sql"
SCH="$RADACINA/supabase/tests/20270214a_ofertare_grafic_coada_schelet.sql"
for f in "$MIG" "$REV" "$SCH"; do [ -r "$f" ] || { echo "lipseste $f" >&2; exit 2; }; done
command -v python3 > /dev/null || { echo "refuz: python3 lipseste (extragerea SQL-ului)" >&2; exit 2; }
export PGCLIENTENCODING=UTF8

VERS_CLIENT="$(psql --version 2>/dev/null | sed -n 's/^psql (PostgreSQL) \([0-9]*\).*/\1/p')"
# psql >= 15: un -c cu mai multe instrucțiuni afișează rezultatele TUTUROR (SHOW_ALL_RESULTS); scriptul citește ultima linie a ultimului SELECT
if [ -z "$VERS_CLIENT" ] || [ "$VERS_CLIENT" -lt 15 ]; then echo "refuz: psql >= 15; gasit: $(psql --version 2>&1)" >&2; exit 2; fi
ADMIN="${PGUSER:-}"
if ! [[ "$ADMIN" =~ ^[a-z_][a-z0-9_]{0,62}$ ]] || [ "$ADMIN" = postgres ]; then
  echo "refuz: PGUSER trebuie sa fie superuser-ul BOOTSTRAP al clusterului de proba, altul decat postgres (vezi antetul: initdb -U cp_boot)" >&2; exit 2
fi
PSA=(psql -X -q -w -v ON_ERROR_STOP=1 -U "$ADMIN" -d postgres)
PSM=(psql -X -q -w -v ON_ERROR_STOP=1 -U postgres -d postgres)
export PGUSER=postgres
PRE="$("${PSA[@]}" -tAc "SELECT current_setting('server_version_num')::int >= 170000, (SELECT oid = 10 AND rolsuper FROM pg_roles WHERE rolname = current_user),
  coalesce((SELECT oid <> 10 AND rolsuper AND rolcanlogin FROM pg_roles WHERE rolname = 'postgres'), false),
  EXISTS (SELECT 1 FROM pg_database WHERE datname IN ('$BAZA', '$BAZA_M'))")" \
  || { echo "refuz: nu ma pot conecta ca $ADMIN la baza postgres" >&2; exit 2; }
case "$PRE" in
  t\|t\|t\|f) ;;
  t\|t\|t\|t) echo "refuz: baza $BAZA sau $BAZA_M exista deja (aleg alt nume; nu sterg nimic existent)" >&2; exit 2;;
  t\|f\|*) echo "refuz: $ADMIN nu e superuser-ul BOOTSTRAP (oid 10) al clusterului" >&2; exit 2;;
  t\|t\|f\|*) echo "refuz: rolul postgres lipseste, e chiar bootstrap-ul sau nu e SUPERUSER LOGIN" >&2; exit 2;;
  *) echo "refuz: cere PostgreSQL >= 17 (primit: $PRE)" >&2; exit 2;;
esac
"${PSM[@]}" -tAc "SELECT 1" > /dev/null || { echo "refuz: nu ma pot conecta ca postgres fara parola interactiva (pgpass / pg_hba)" >&2; exit 2; }
POSTGRES_CREATEROLE="$("${PSA[@]}" -tAc "SELECT CASE WHEN rolcreaterole THEN 'CREATEROLE' ELSE 'NOCREATEROLE' END FROM pg_roles WHERE rolname = 'postgres'")" || exit 2
MEMB_SQL="SELECT coalesce(string_agg(r.rolname || '>' || m2.rolname || ':' || a.admin_option::text || ':' || a.inherit_option::text || ':' || a.set_option::text, ',' ORDER BY r.rolname, m2.rolname), '-')
  FROM pg_auth_members a JOIN pg_roles r ON r.oid = a.roleid JOIN pg_roles m2 ON m2.oid = a.member
 WHERE r.rolname IN ('anon', 'authenticated', 'service_role', 'postgres') OR m2.rolname IN ('anon', 'authenticated', 'service_role', 'postgres')"
MEMB0="$("${PSA[@]}" -tAc "$MEMB_SQL")" || exit 2

D="$(mktemp -d -t cp_grafic_XXXXXX)"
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
    if "${PSA[@]}" -c "DROP DATABASE \"$BAZA\" WITH (FORCE)" > /dev/null; then echo "  OK  curatenie: DROP DATABASE $BAZA"; else echo "  NU  curatenie: DROP DATABASE $BAZA a esuat (de sters manual)"; cod=1; fi
  fi
  if [ "$BAZA_M_CREATA" = 1 ]; then
    if "${PSA[@]}" -c "DROP DATABASE \"$BAZA_M\" WITH (FORCE)" > /dev/null; then echo "  OK  curatenie: DROP DATABASE $BAZA_M"; else echo "  NU  curatenie: DROP DATABASE $BAZA_M a esuat (de sters manual)"; cod=1; fi
  fi
  local r i
  for ((i = ${#ROLURI_CREATE[@]} - 1; i >= 0; i--)); do
    r="${ROLURI_CREATE[$i]}"
    if "${PSA[@]}" -c "DROP ROLE IF EXISTS \"$r\"" > /dev/null; then echo "  OK  curatenie: DROP ROLE IF EXISTS $r (lipsea inainte)"; else echo "  NU  curatenie: DROP ROLE $r a esuat (de sters manual)"; cod=1; fi
  done
  if [ -n "${MEMB0:-}" ]; then
    local m1; m1="$("${PSA[@]}" -tAc "$MEMB_SQL" 2>/dev/null)"
    if [ "$m1" = "$MEMB0" ]; then echo "  OK  curatenie: apartenentele rolurilor de cluster = cele de la inceput"; else echo "  NU  curatenie: apartenentele s-au schimbat (inainte: $MEMB0; acum: $m1)"; cod=1; fi
  fi
  rm -rf "$D"
  if [ "$cod" = 0 ] && [ "$esec" != 0 ]; then cod=1; fi
  if [ "$cod" = 0 ]; then echo "TOTUL OK"; else echo "ESEC"; fi
  exit "$cod"
}
trap curatenie EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

ok() { if [ "$1" = 0 ]; then echo "  OK  $2"; else echo "  NU  $2"; esec=$((esec + 1)); fi; }
astept() { if [ "$2" = "$1" ]; then echo "      ok  $3 → $2"; else echo "      ABATERE  $3 → $2 (astepta $1)"; esec=$((esec + 1)); fi; }
contine() { case "$2" in *"$1"*) echo "      ok  $3 → contine «$1»";; *) echo "      ABATERE  $3 → «$2» (astepta sa contina «$1»)"; esec=$((esec + 1));; esac; }
q() { psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "$1"; }
qm() { psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA_M" -tAc "$1"; }

for r in anon authenticated service_role; do
  if [ "$("${PSA[@]}" -tAc "SELECT count(*) FROM pg_roles WHERE rolname = '$r'")" = 0 ]; then
    case "$r" in
      service_role) "${PSA[@]}" -c "CREATE ROLE service_role NOLOGIN INHERIT BYPASSRLS" > /dev/null || exit 2;;
      *) "${PSA[@]}" -c "CREATE ROLE $r NOLOGIN INHERIT" > /dev/null || exit 2;;
    esac
    ROLURI_CREATE+=("$r")
  fi
done
"${PSM[@]}" -c "CREATE DATABASE \"$BAZA\" OWNER postgres" > /dev/null || exit 2
BAZA_CREATA=1
"${PSM[@]}" -c "CREATE DATABASE \"$BAZA_M\" OWNER postgres" > /dev/null || exit 2
BAZA_M_CREATA=1
# migrarea: de la primul LOCK static până la final; revenirea: la fel (fără $pre$, care cere pașii runnerului); extragerea cere EXACT o potrivire
python3 - "$MIG" "$D/mig.sql" "$REV" "$D/rev.sql" <<'PY'
import sys
for src, dst in ((sys.argv[1], sys.argv[2]), (sys.argv[3], sys.argv[4])):
    t = open(src, encoding='utf-8').read().replace('\r\n', '\n')
    if t.count('\nEND $pre$;\n') != 1:
        sys.exit('forma neasteptata (blocul $pre$): ' + src)
    i = t.index('\nLOCK TABLE ', t.index('\nEND $pre$;\n'))
    open(dst, 'w', encoding='utf-8', newline='\n').write(t[i + 1:])
print('   extras: migrarea %d, revenirea %d caractere' % (len(open(sys.argv[2], encoding='utf-8').read()), len(open(sys.argv[4], encoding='utf-8').read())))
PY
[ -s "$D/mig.sql" ] && [ -s "$D/rev.sql" ] || { echo "refuz: extragerea a esuat" >&2; exit 2; }
MARCAJ_MIG="SELECT set_config('gazpet.livrare_migrare', '20270214a_ofertare_grafic_coada:' || txid_current(), true);"
MARCAJ_REV="SELECT set_config('gazpet.livrare_migrare', '20270214a_ofertare_grafic_coada_ROLLBACK:' || txid_current(), true);"
{ echo "BEGIN;"; echo "$MARCAJ_MIG"; cat "$D/mig.sql"; echo "COMMIT;"; } > "$D/mig_tx.sql"
{ echo "BEGIN;"; echo "$MARCAJ_REV"; cat "$D/rev.sql"; echo "COMMIT;"; } > "$D/rev_tx.sql"
SECRET="$(python3 -c 'import secrets; print(secrets.token_hex(32))')"
U_OW=00000000-0000-4000-8000-0000000214a1; U_RESP=00000000-0000-4000-8000-0000000214a2; U_OF=00000000-0000-4000-8000-0000000214a3
for b in "$BAZA" "$BAZA_M"; do
  psql -X -q -w -v ON_ERROR_STOP=1 -d "$b" -f "$SCH" > /dev/null || { echo "scheletul nu s-a aplicat pe $b" >&2; exit 2; }
  psql -X -q -w -v ON_ERROR_STOP=1 -d "$b" -c "INSERT INTO vault.decrypted_secrets (name, decrypted_secret) VALUES ('GRAFIC_WORKER_SECRET', '$SECRET');
     INSERT INTO public.profiles (id, name, is_owner) VALUES ('$U_OW', 'OWNER', true), ('$U_RESP', 'RESP', false), ('$U_OF', 'OF', false);
     INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$U_RESP', 'ofertare', 'editor'), ('$U_OF', 'ofertare', 'editor');
     INSERT INTO public.ofertare_licitatii (id, nr_anunt, autoritate, obiect, responsabil_id) VALUES (1, 'T-1', 'A', 'o', '$U_RESP'), (2, 'T-2', 'A', 'o', '$U_RESP'), (3, 'T-3', 'A', 'o', NULL);
     INSERT INTO public.ofertare_cantitati (licitatie_id, denumire, um, cantitate, status, cod_articol) VALUES (1, 'sapatura', 'mc', 100, 'validat', 'TSD01');" > /dev/null || exit 2
done
"${PSA[@]}" -c "ALTER ROLE postgres NOSUPERUSER CREATEROLE" > /dev/null || { echo "nu pot demota postgres (e bootstrap? vezi antetul)" >&2; exit 2; }
POSTGRES_DEMOTAT=1
astept "false|true|off" "$(q "SELECT rolsuper::text || '|' || rolcreaterole::text || '|' || current_setting('is_superuser') FROM pg_roles WHERE rolname = current_user")" "postgres e NOSUPERUSER CREATEROLE"
if psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -f "$D/mig_tx.sql" > "$D/mig.log" 2>&1; then ok 0 "migrarea aplicata de postgres NOSUPERUSER (postconditiile trec)"; else ok 1 "migrarea ca NOSUPERUSER: $(tail -n 3 "$D/mig.log" | tr '\n' ' ')"; exit 1; fi

# identitățile (pe conexiunea bootstrap-ului: SET LOCAL ROLE fără apartenența lui postgres): oamenii = authenticated + JWT, workerul = anon + secret
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }
CA_W="SET LOCAL ROLE anon; SELECT set_config('request.jwt.claim.sub', '', true); SELECT set_config('request.jwt.claims', '{\"role\": \"anon\"}', true);"
qa() { psql -X -q -w -v ON_ERROR_STOP=1 -U "$ADMIN" -d "$BAZA" -tAc "$1"; }
porneste() { qa "BEGIN; $(ca "$1") SELECT public.ofertare_grafic_porneste($2, 'depunere', NULL)->>'id'; COMMIT;" | tail -n 1; }
preia() { qa "BEGIN; $CA_W SELECT coalesce(public.ofertare_grafic_w_preia('$SECRET', '$1')::text, 'NULL'); COMMIT;" | tail -n 1; }
golire() { q "DELETE FROM public.ofertare_grafic_coada; DELETE FROM public.grafic_versiuni WHERE mod = 'ai'; DELETE FROM public.ai_usage_log;" > /dev/null; }

export PGOPTIONS="-c lock_timeout=20000 -c statement_timeout=60000"
b_ruleaza() { local app="$1" sql="$2" out="$3"; ( PGAPPNAME="$app" psql -X -q -w -U "$ADMIN" -d "$BAZA" -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -tAc "$sql" > "$out.stdout" 2> "$out.stderr"; echo "$?" > "$out.cod" ) & B_PIDS+=("$!"); }
b_fisier() { local app="$1" fis="$2" out="$3" baza="${4:-$BAZA}"; ( PGAPPNAME="$app" psql -X -q -w -d "$baza" -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -f "$fis" > "$out.stdout" 2> "$out.stderr"; echo "$?" > "$out.cod" ) & B_PIDS+=("$!"); }
b_cod() {
  local out="$1" c s; c="$(cat "$out.cod" 2>/dev/null)"
  case "$c" in
    0) echo 00000;;
    1|3) s="$(sed -n 's/^.*:  \([0-9A-Z]\{5\}\): .*$/\1/p' "$out.stderr" | grep -v -E '^0[012]' | head -n 1)"; if [ -n "$s" ]; then echo "$s"; else echo "EROARE_FARA_SQLSTATE(cod $c)"; fi;;
    2) echo "CONEXIUNE(cod 2)";;
    *) echo "NECUNOSCUT(cod ${c:-lipsa})";;
  esac
}
b_termina() { local pid="$1" max="${2:-90}" i=0; while kill -0 "$pid" 2>/dev/null; do i=$((i + 1)); if [ "$i" -gt $((max * 10)) ]; then kill "$pid" 2>/dev/null || true; echo "      ABATERE  sesiunea B nu s-a terminat in ${max}s (omorata)"; esec=$((esec + 1)); return 1; fi; sleep 0.1; done; wait "$pid" 2>/dev/null || true; return 0; }
b_blocat_de_a() { local app="$1" i=0 n; while :; do n="$(q "SELECT count(*) FROM pg_stat_activity s WHERE s.application_name = '$app' AND pg_blocking_pids(s.pid) @> ARRAY[${A_PID_DB}::int]")"; [ "$n" = 1 ] && return 0; i=$((i + 1)); [ "$i" -gt 400 ] && return 1; sleep 0.05; done; }

# ── sesiunea A (coproc pe conexiunea bootstrap-ului; ON_ERROR_STOP oprit, rezultatele prin \warn REZ_<m> :ERROR :SQLSTATE [:val]) ─────────────────────────
coproc A { psql -X -q -w -U "$ADMIN" -v ON_ERROR_STOP=0 -v VERBOSITY=terse -d "$BAZA" 2>> "$A_ERR" > /dev/null; }
A_IN="${A[1]}"; A_PID_C="$A_PID"; A_DESCHIS=1
a_trimite() { printf '%s\n' "$@" >&"$A_IN"; }
a_linie() { grep -F -- "REZ_$1 " "$A_ERR" | tail -n 1; }
a_ok() { local m="$1" i=0 l; while ! grep -q -F -- "REZ_$m " "$A_ERR"; do i=$((i + 1)); [ "$i" -gt 600 ] && { echo "      ABATERE  A nu a ajuns la marcajul $m"; esec=$((esec + 1)); return 1; }; sleep 0.05; done; l="$(a_linie "$m")"; case "$l" in "REZ_$m false 00000"*) return 0;; *) echo "      ABATERE  A: $l"; esec=$((esec + 1)); return 1;; esac; }
a_val() { a_linie "$1" | sed "s/^REZ_$1 [a-z]* [0-9A-Z]* *//"; }
a_trimite "SELECT pg_backend_pid() AS pid \\gset" "\\warn REZ_pid :ERROR :SQLSTATE :pid"
a_ok pid || exit 1
A_PID_DB="$(a_val pid)"
[[ "$A_PID_DB" =~ ^[0-9]+$ ]] || { echo "pid-ul sesiunii A nu s-a citit: '$A_PID_DB'" >&2; exit 1; }

echo "autoverificarea citirii SQLSTATE din sesiunile B (formatul VERBOSE al psql; -c si -f)"
b_ruleaza cp_auto "SELECT 1/0" "$D/b_auto"; b_termina "${B_PIDS[-1]}" 30 || true
astept "22012" "$(b_cod "$D/b_auto")" "eroare cunoscuta prin -c (impartire la zero)"
printf '%s\n' "BEGIN;" "DO \$n\$ BEGIN RAISE NOTICE 'notita'; END \$n\$;" "SELECT 1/0;" "COMMIT;" > "$D/auto.sql"
b_fisier cp_auto_f "$D/auto.sql" "$D/b_auto_f"; b_termina "${B_PIDS[-1]}" 30 || true
astept "22012" "$(b_cod "$D/b_auto_f")" "eroare cunoscuta prin -f, dupa un NOTICE (00000 ignorat)"
b_ruleaza cp_auto_pt "DO \$x\$ BEGIN RAISE EXCEPTION 'x' USING ERRCODE = 'PT409'; END \$x\$" "$D/b_auto_pt"; b_termina "${B_PIDS[-1]}" 30 || true
astept "PT409" "$(b_cod "$D/b_auto_pt")" "codul PT409 (refuzul cert al RPC-urilor) se citeste corect"

echo "c_mig_nowait (baza $BAZA_M): A tine un rand NECOMIS in grafic_versiuni; B: migrarea → 55P03 imediat"
coproc AM { psql -X -q -w -v ON_ERROR_STOP=0 -v VERBOSITY=terse -d "$BAZA_M" 2>> "$AM_ERR"; }
AM_IN="${AM[1]}"; AM_PID_C="$AM_PID"; AM_DESCHIS=1
printf '%s\n' "BEGIN;" "INSERT INTO public.grafic_versiuni (licitatie_id, versiune, mod) VALUES (1, 1, 'oferta');" "\\warn REZ_m_gata :ERROR :SQLSTATE" >&"$AM_IN"
i=0; while ! grep -q -F -- "REZ_m_gata " "$AM_ERR"; do i=$((i + 1)); [ "$i" -gt 600 ] && break; sleep 0.05; done
contine "REZ_m_gata false 00000" "$(grep -F -- 'REZ_m_gata ' "$AM_ERR" | tail -n 1)" "A (baza _m) tine randul necomis"
STARE_M="SELECT (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'ofertare\\_grafic\\_%') || '|' || (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_grafic_versiuni_ai_garda')"
STARE_M0="$(qm "$STARE_M")"
astept "0|0" "$STARE_M0" "baza _m inainte: fara obiectele migrarii"
b_fisier cp_mig "$D/mig_tx.sql" "$D/mig_m" "$BAZA_M"; b_termina "${B_PIDS[-1]}" 90 || true
astept "55P03" "$(b_cod "$D/mig_m")" "migrarea cu grafic_versiuni ocupat (LOCK … NOWAIT) = 55P03 imediat"
astept "$STARE_M0" "$(qm "$STARE_M")" "nimic schimbat in baza _m"
printf '%s\n' "ROLLBACK;" "\\q" >&"$AM_IN"; wait "$AM_PID_C" 2>/dev/null || true; AM_DESCHIS=0

echo "c_preia_skip: doua cereri; A tine preluarea primei NECOMISA; B ia a DOUA fara sa astepte"
golire
C1="$(porneste "$U_RESP" 1)"; C2="$(porneste "$U_RESP" 2)"
astept "2" "$(q "SELECT count(*) FROM public.ofertare_grafic_coada WHERE stare = 'in_coada'")" "doua cereri in coada ($C1, $C2)"
a_trimite "BEGIN;" "$CA_W" "SELECT (public.ofertare_grafic_w_preia('$SECRET', 'lucr-A')->>'id') AS ida \\gset" "\\warn REZ_pa :ERROR :SQLSTATE :ida"
a_ok pa || true
astept "$C1" "$(a_val pa)" "A a preluat (necomis) cererea cea mai veche"
b_ruleaza cp_pb "BEGIN; $CA_W SELECT public.ofertare_grafic_w_preia('$SECRET', 'lucr-B')->>'id'; COMMIT;" "$D/pb"; b_termina "${B_PIDS[-1]}" 10 || true
astept "00000" "$(b_cod "$D/pb")" "B termina fara sa astepte (SKIP LOCKED)"
astept "$C2" "$(grep -E '^[0-9]+$' "$D/pb.stdout" | tail -n 1)" "B a luat cererea a DOUA"
a_trimite "COMMIT;" "\\warn REZ_pa_c :ERROR :SQLSTATE"; a_ok pa_c || true
astept "NULL" "$(preia lucr-C)" "o a treia preluare = NULL (nimic in coada)"
astept "2|2|2" "$(q "SELECT count(*) || '|' || count(DISTINCT preluare_id) || '|' || count(DISTINCT lucrator) FROM public.ofertare_grafic_coada WHERE stare = 'genereaza'")" "doua preluari DISTINCTE, lucratori distincti (nicio preluare dubla)"

echo "c_preia_una: o singura cerere; A o tine NECOMISA; B intoarce NULL fara sa astepte; A ROLLBACK → C o ia"
golire
C1="$(porneste "$U_RESP" 1)"
a_trimite "BEGIN;" "$CA_W" "SELECT (public.ofertare_grafic_w_preia('$SECRET', 'lucr-A')->>'id') AS idu \\gset" "\\warn REZ_pu :ERROR :SQLSTATE :idu"
a_ok pu || true
b_ruleaza cp_pu "BEGIN; $CA_W SELECT coalesce(public.ofertare_grafic_w_preia('$SECRET', 'lucr-B')::text, 'NULL'); COMMIT;" "$D/pu"; b_termina "${B_PIDS[-1]}" 10 || true
astept "00000|NULL" "$(b_cod "$D/pu")|$(tail -n 1 "$D/pu.stdout")" "B nu asteapta si nu ia nimic"
a_trimite "ROLLBACK;" "\\warn REZ_pu_r :ERROR :SQLSTATE"; a_ok pu_r || true
contine "\"id\": $C1" "$(preia lucr-C)" "dupa ROLLBACK-ul lui A, C preia cererea"

echo "c_porneste_dublu: A porneste NECOMIS pe licitatia 3 (OWNER); B porneste pe aceeasi licitatie → asteapta; A COMMIT → B primeste aceeasi cerere"
golire
a_trimite "BEGIN;" "$(ca "$U_OW")" "SELECT (public.ofertare_grafic_porneste(3, 'depunere', NULL)->>'id') AS idp \\gset" "\\warn REZ_pp :ERROR :SQLSTATE :idp"
a_ok pp || true
IDP="$(a_val pp)"
b_ruleaza cp_pp "BEGIN; $(ca "$U_OW") SELECT public.ofertare_grafic_porneste(3, 'schita', NULL)::text; COMMIT;" "$D/pp"
if b_blocat_de_a cp_pp; then ok 0 "B (pornirea a doua) asteapta pe A (indexul unic partial)"; else ok 1 "B nu a asteptat pe A"; fi
a_trimite "COMMIT;" "\\warn REZ_pp_c :ERROR :SQLSTATE"; a_ok pp_c || true
b_termina "${B_PIDS[-1]}" 30 || true
astept "00000" "$(b_cod "$D/pp")" "B termina dupa COMMIT-ul lui A"
contine "\"existent\": true" "$(tail -n 1 "$D/pp.stdout")" "B primeste cererea existenta"
contine "\"id\": $IDP" "$(tail -n 1 "$D/pp.stdout")" "B primeste ACELASI id"
astept "1" "$(q "SELECT count(*) FROM public.ofertare_grafic_coada WHERE licitatie_id = 3")" "o singura cerere pe licitatie"

echo "c_opreste_vs_rezultat: A opreste NECOMIS o cerere preluata; B (rezultatul pe preluarea veche) asteapta; A COMMIT → B = PT409, nimic scris"
golire
C1="$(porneste "$U_RESP" 1)"
P1="$(qa "BEGIN; $CA_W SELECT public.ofertare_grafic_w_preia('$SECRET', 'lucr-o')->>'preluare'; COMMIT;" | tail -n 1)"
[[ "$P1" =~ ^[0-9a-f-]{36}$ ]] || { ok 1 "preluarea pentru scenariu: '$P1'"; exit 1; }
a_trimite "BEGIN;" "$(ca "$U_OF")" "SELECT (public.ofertare_grafic_opreste($C1)->>'oprite') AS op \\gset" "\\warn REZ_op :ERROR :SQLSTATE :op"
a_ok op || true
astept "1" "$(a_val op)" "A a oprit cererea (necomis)"
REZ_JSON='{"tip": "intrebari", "intrebari": [{"cheie": "data-oi", "ce_lipseste": "x", "de_ce": "y", "tip_raspuns": "data", "unde_se_salveaza": "parametru", "blocanta": true}]}'
b_ruleaza cp_rz "BEGIN; $CA_W SELECT public.ofertare_grafic_w_rezultat('$SECRET', $C1, '$P1', '$REZ_JSON'::jsonb)::text; COMMIT;" "$D/rz"
if b_blocat_de_a cp_rz; then ok 0 "B (rezultatul) asteapta pe A (randul cererii)"; else ok 1 "B nu a asteptat pe A"; fi
a_trimite "COMMIT;" "\\warn REZ_op_c :ERROR :SQLSTATE"; a_ok op_c || true
b_termina "${B_PIDS[-1]}" 30 || true
astept "PT409" "$(b_cod "$D/rz")" "B = PT409: preluarea nu mai e valabila (CAS pe token)"
astept "oprit|0" "$(q "SELECT c.stare || '|' || (SELECT count(*) FROM public.ofertare_grafic_intrebari i WHERE i.coada_id = c.id) FROM public.ofertare_grafic_coada c WHERE c.id = $C1")" "cererea ramane oprita, nicio intrebare scrisa"

echo "c_deconteaza_vs_preia: A tine decontarea NECOMISA pe o cerere cu preluarea expirata; B (preluarea, care curata expiratele) nu asteapta; fara 40P01"
golire
C1="$(porneste "$U_RESP" 1)"
P1="$(qa "BEGIN; $CA_W SELECT public.ofertare_grafic_w_preia('$SECRET', 'lucr-d')->>'preluare'; COMMIT;" | tail -n 1)"
K1="$(python3 -c 'import uuid; print(uuid.uuid4())')"
astept "true" "$(qa "BEGIN; $CA_W SELECT public.ofertare_grafic_w_rezerva('$SECRET', $C1, '$P1', '$K1', 0.5, 'claude-opus-5-5')->>'ok'; COMMIT;" | tail -n 1)" "rezervarea apelului"
q "UPDATE public.ofertare_grafic_coada SET lease_pana = now() - interval '1 minute' WHERE id = $C1 AND preluare_id IS NOT NULL" > /dev/null
a_trimite "BEGIN;" "$CA_W" "SELECT (public.ofertare_grafic_w_deconteaza('$SECRET', $C1, '$K1', 'decontat', 0.25, 100, 50)->>'ok') AS dc \\gset" "\\warn REZ_dc :ERROR :SQLSTATE :dc"
a_ok dc || true
b_ruleaza cp_pd "BEGIN; $CA_W SELECT coalesce(public.ofertare_grafic_w_preia('$SECRET', 'lucr-e')::text, 'NULL'); COMMIT;" "$D/pd"; b_termina "${B_PIDS[-1]}" 10 || true
astept "00000|NULL" "$(b_cod "$D/pd")|$(tail -n 1 "$D/pd.stdout")" "B termina in ≤ 10 s fara sa astepte (SKIP LOCKED pe cererea tinuta) si fara 40P01"
a_trimite "COMMIT;" "\\warn REZ_dc_c :ERROR :SQLSTATE"; a_ok dc_c || true
astept "decontat|0.250000" "$(q "SELECT a.stare || '|' || a.cost_usd FROM public.ofertare_grafic_apeluri a WHERE a.cheie = '$K1'")" "apelul ramane decontat cu costul real (nu e marcat necunoscut de curatenie)"

echo "c_sursa_vs_rezultat (runda 2 P1-2): A modifica NECOMIS o cantitate a licitatiei; B (rezultatul cu amprenta citita inainte) asteapta; A COMMIT → B nu salveaza"
golire
C1="$(porneste "$U_RESP" 1)"
P1="$(qa "BEGIN; $CA_W SELECT public.ofertare_grafic_w_preia('$SECRET', 'lucr-s')->>'preluare'; COMMIT;" | tail -n 1)"
AMP="$(qa "BEGIN; $CA_W SELECT public.ofertare_grafic_w_intrari('$SECRET', $C1, '$P1')->>'amprenta'; COMMIT;" | tail -n 1)"
[[ "$AMP" =~ ^[0-9a-f]{32}$ ]] || { ok 1 "amprenta intrarilor: '$AMP'"; exit 1; }
a_trimite "BEGIN;" "UPDATE public.ofertare_cantitati SET cantitate = cantitate + 1 WHERE licitatie_id = 1;" "\\warn REZ_sc :ERROR :SQLSTATE"
a_ok sc || true
REZ_S="{\"tip\": \"intrebari\", \"amprenta_intrari\": \"$AMP\", \"intrebari\": [{\"cheie\": \"data-oi\", \"ce_lipseste\": \"x\", \"de_ce\": \"y\", \"tip_raspuns\": \"data\", \"unde_se_salveaza\": \"parametru\", \"blocanta\": true}]}"
b_ruleaza cp_sr "BEGIN; $CA_W SELECT public.ofertare_grafic_w_rezultat('$SECRET', $C1, '$P1', '$REZ_S'::jsonb)::text; COMMIT;" "$D/sr"
if b_blocat_de_a cp_sr; then ok 0 "B (salvarea) asteapta scrierea necomisa a lui A (SHARE pe tabelele surselor)"; else ok 1 "B nu a asteptat pe A"; fi
a_trimite "COMMIT;" "\\warn REZ_sc_c :ERROR :SQLSTATE"; a_ok sc_c || true
b_termina "${B_PIDS[-1]}" 30 || true
astept "00000" "$(b_cod "$D/sr")" "B termina dupa COMMIT-ul lui A"
contine "\"motiv\": \"surse_schimbate\"" "$(tail -n 1 "$D/sr.stdout")" "B vede scrierea lui A si nu salveaza nimic"
astept "in_coada|0" "$(q "SELECT c.stare || '|' || (SELECT count(*) FROM public.ofertare_grafic_intrebari i WHERE i.coada_id = c.id) FROM public.ofertare_grafic_coada c WHERE c.id = $C1")" "cererea inapoi in coada, nicio intrebare scrisa"

echo "c_delete_vs_rezultat (runda 3, L06): stergerea licitatiei si salvarea rezultatului, in ambele ordini — asteptare, fara 40P01"
# (1) A sterge NECOMIS licitatia 2 (rândul ei, apoi cererea prin CASCADE); B salvează rezultatul cererii ei → așteaptă A la licitație (înaintea cererii);
#     A COMMIT → B = PT409 (cererea nu mai există), fără deadlock
golire
C2="$(porneste "$U_RESP" 2)"
P2="$(qa "BEGIN; $CA_W SELECT public.ofertare_grafic_w_preia('$SECRET', 'lucr-d1')->>'preluare'; COMMIT;" | tail -n 1)"
AMP2="$(qa "BEGIN; $CA_W SELECT public.ofertare_grafic_w_intrari('$SECRET', $C2, '$P2')->>'amprenta'; COMMIT;" | tail -n 1)"
a_trimite "BEGIN;" "DELETE FROM public.ofertare_licitatii WHERE id = 2;" "\\warn REZ_d1 :ERROR :SQLSTATE"
a_ok d1 || true
REZ_D="{\"tip\": \"intrebari\", \"amprenta_intrari\": \"$AMP2\", \"intrebari\": [{\"cheie\": \"data-oi\", \"ce_lipseste\": \"x\", \"de_ce\": \"y\", \"tip_raspuns\": \"data\", \"unde_se_salveaza\": \"parametru\", \"blocanta\": true}]}"
b_ruleaza cp_d1 "BEGIN; $CA_W SELECT public.ofertare_grafic_w_rezultat('$SECRET', $C2, '$P2', '$REZ_D'::jsonb)::text; COMMIT;" "$D/d1"
if b_blocat_de_a cp_d1; then ok 0 "B (salvarea) asteapta stergerea necomisa (lock pe licitatie, inaintea cererii)"; else ok 1 "B nu a asteptat pe A"; fi
a_trimite "COMMIT;" "\\warn REZ_d1_c :ERROR :SQLSTATE"; a_ok d1_c || true
b_termina "${B_PIDS[-1]}" 30 || true
astept "PT409" "$(b_cod "$D/d1")" "B = PT409 (cererea s-a sters prin CASCADE), fara 40P01"
q "INSERT INTO public.ofertare_licitatii (id, nr_anunt, autoritate, obiect, responsabil_id) VALUES (2, 'T-2', 'A', 'o', '$U_RESP')" > /dev/null
# (2) A salvează NECOMIS rezultatul (licitația FOR SHARE, cererea, sursele); B șterge licitația → așteaptă A; A COMMIT → B șterge tot (cerere, întrebări) prin CASCADE
golire
C2="$(porneste "$U_RESP" 2)"
P2="$(qa "BEGIN; $CA_W SELECT public.ofertare_grafic_w_preia('$SECRET', 'lucr-d2')->>'preluare'; COMMIT;" | tail -n 1)"
AMP2="$(qa "BEGIN; $CA_W SELECT public.ofertare_grafic_w_intrari('$SECRET', $C2, '$P2')->>'amprenta'; COMMIT;" | tail -n 1)"
REZ_D="{\"tip\": \"intrebari\", \"amprenta_intrari\": \"$AMP2\", \"intrebari\": [{\"cheie\": \"data-oi\", \"ce_lipseste\": \"x\", \"de_ce\": \"y\", \"tip_raspuns\": \"data\", \"unde_se_salveaza\": \"parametru\", \"blocanta\": true}]}"
a_trimite "BEGIN;" "$CA_W" "SELECT (public.ofertare_grafic_w_rezultat('$SECRET', $C2, '$P2', '$REZ_D'::jsonb)->>'stare') AS sd \\gset" "\\warn REZ_d2 :ERROR :SQLSTATE :sd"
a_ok d2 || true
astept "asteapta_date" "$(a_val d2)" "A a salvat intrebarile (necomis)"
b_ruleaza cp_d2 "DELETE FROM public.ofertare_licitatii WHERE id = 2" "$D/d2"
if b_blocat_de_a cp_d2; then ok 0 "B (stergerea licitatiei) asteapta salvarea necomisa"; else ok 1 "B nu a asteptat pe A"; fi
a_trimite "COMMIT;" "\\warn REZ_d2_c :ERROR :SQLSTATE"; a_ok d2_c || true
b_termina "${B_PIDS[-1]}" 30 || true
astept "00000" "$(b_cod "$D/d2")" "B sterge licitatia dupa COMMIT-ul lui A, fara 40P01"
astept "0|0" "$(q "SELECT (SELECT count(*) FROM public.ofertare_grafic_coada) || '|' || (SELECT count(*) FROM public.ofertare_grafic_intrebari)")" "cererea si intrebarile sterse prin CASCADE"
q "INSERT INTO public.ofertare_licitatii (id, nr_anunt, autoritate, obiect, responsabil_id) VALUES (2, 'T-2', 'A', 'o', '$U_RESP')" > /dev/null

echo "c_rev_nowait: A tine o pornire NECOMISA; B: revenirea → 55P03 imediat, nimic schimbat"
golire
a_trimite "BEGIN;" "$(ca "$U_RESP")" "SELECT (public.ofertare_grafic_porneste(2, 'depunere', NULL)->>'id') AS idr \\gset" "\\warn REZ_rv :ERROR :SQLSTATE :idr"
a_ok rv || true
STARE="SELECT (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'ofertare\\_grafic\\_%' AND relkind = 'r') || '|' || (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_grafic_versiuni_ai_garda')"
astept "3|1" "$(q "$STARE")" "starea dupa migrare (3 tabele, garda)"
b_fisier cp_rev "$D/rev_tx.sql" "$D/rev"; b_termina "${B_PIDS[-1]}" 30 || true
astept "55P03" "$(b_cod "$D/rev")" "revenirea cu un rand necomis in coada = 55P03 imediat"
astept "3|1" "$(q "$STARE")" "nimic schimbat"
a_trimite "ROLLBACK;" "\\warn REZ_rv_r :ERROR :SQLSTATE"; a_ok rv_r || true

echo "revenirea pe baza goala (cu postgres NOSUPERUSER) si reaplicarea"
golire
if psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -f "$D/rev_tx.sql" > "$D/rev.log" 2>&1; then ok 0 "revenirea ca NOSUPERUSER"; else ok 1 "revenirea: $(tail -n 3 "$D/rev.log" | tr '\n' ' ')"; fi
astept "0|0" "$(q "$STARE")" "nimic din migrare dupa revenire"
if psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -f "$D/mig_tx.sql" > "$D/mig2.log" 2>&1; then ok 0 "reaplicarea"; else ok 1 "reaplicarea: $(tail -n 3 "$D/mig2.log" | tr '\n' ' ')"; fi
a_trimite "\\q"; wait "$A_PID_C" 2>/dev/null || true; A_DESCHIS=0
