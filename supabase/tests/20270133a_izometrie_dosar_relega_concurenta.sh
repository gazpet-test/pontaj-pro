#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270133a (CTC S1: re-legarea sudurilor din dosar la pachetele încărcate după import): sesiuni psql REALE, cu barieră
# explicită, pe un cluster PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta. Harness-ul = cel din
# supabase/tests/20270117a_izometrie_suduri_dosar_concurenta.sh (coproc + \warn + observator pe pg_stat_activity / pg_blocking_pids, fără sleep orb).
#
# CE ATINGE (exact): o bază NOUĂ <nume_baza_noua> (refuză dacă există; DROP DATABASE … WITH (FORCE) la final, și la întrerupere); rolurile de cluster
#   anon / authenticated / service_role / authenticator / izo_teren_editor / izo_montaj_writer DOAR dacă lipsesc (șterse la final doar cele create aici) →
#   rulează DOAR cu CP_CLUSTER_DISPENSABIL=da (NU pe clona de producție). Un folder temporar (mktemp -d), șters la final. Doar date sintetice.
# CE APLICĂ: scheletul 20270117a (fără cele două CREATE ROLE izo_*), schimbarea migrării 20270117a, normalizatorul v3.1 (instrucțiunea din 20270125a,
#   verbatim) și schimbarea migrării 20270133a — fiecare extrasă EXACT dintre „END $pre$;” și „DO $post$” (fără gărzile runnerului).
#
# CUM SE RULEAZĂ (coordonatorul; bash ≥ 4 (coproc), psql ≥ 13, python3, superuser `postgres`):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres bash supabase/tests/20270133a_izometrie_dosar_relega_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (ultima linie TOTUL OK) și curățenia a reușit; 1 = cel puțin o abatere; 2 = refuz / folosire greșită.
#
# SCENARII (așteptările scrise de mână din docs/ctc/S1_IMPORT_SUDURI_DOSAR.md §7; ordinea lock-urilor din antetul migrării):
#   c_relega_vs_relega   A și B previzualizează re-legarea T4 pe aceeași stare (aceeași amprentă). A aplică NECOMIS (tronsonul FOR UPDATE prin
#                        fn_izo_dosar_blocheaza). B aplică cu aceeași amprentă → AȘTEAPTĂ rândurile dosar (bariera: blocat CHIAR de A). A COMMIT → B PT412
#                        (planul recalculat sub lock are 0 schimbări → altă amprentă); o singură urmă, legăturile ale lui A.
#   c_import_vs_relega   B previzualizează re-legarea T5; A aplică un import NOU pe T5 NECOMIS (re-leagă singur rândurile). B aplică re-legarea → așteaptă
#                        tronsonul; A COMMIT → B PT412; nicio urmă pe T5.
#   c_relega_vs_import   A aplică re-legarea T6 NECOMIS; B aplică un import pe T6 cu amprenta planului luată înainte → așteaptă tronsonul; A COMMIT →
#                        B 40001 (planul de import recalculat vede legăturile noi: rândurile nu mai sunt „modificate”); un singur import pe T6.
#   Sursele reconcilierii (Jakarinos r1 P1 / P2): scriitorul de pachet / țeavă = fn_izo_lock_partajat(proiect) + scrierea (apelul pe care îl fac gărzile din
#   producție; gărzile nu sunt în schelet), intrarea E4b = fn_izo_blocheaza_locuri + fn_izo_lock_partajat:
#   c_sursa_vs_relega    B previzualizează; A adaugă o țeavă cu seria unei suduri nerezolvate NECOMIS; B re-leagă → AȘTEAPTĂ lock-ul pe proiect; A COMMIT →
#                        B PT412 (recalcularea vede țeava), nimic scris.
#   c_relega_vs_sursa    A re-leagă NECOMIS; B corectează codul țevii → așteaptă; A COMMIT → B trece; codul scris de A = cel recalculat (sursa n-a putut
#                        schimba între recalculare și COMMIT); previzualizarea nouă vede corectarea.
#   c_pachet_nou_vs_relega  A inserează un pachet pe tronson NECOMIS (lock partajat + KEY SHARE pe tronson prin FK); B re-leagă → tronsonul FOR SHARE trece,
#                        așteaptă lock-ul pe proiect; A COMMIT → B trece (fără deadlock: de aceea tronsonul NU e FOR UPDATE).
#   c_e4b_vs_relega / c_relega_vs_e4b  intrarea E4b și re-legarea, în ambele ordini: serializare pe lock-ul pe proiect, fără ciclu.
#   c_mutare_corectare / c_mutare_inserare (review r2 P1)  pachetul mutat din P în Q (comis); scriitorul cu asocierea VECHE (lock partajat pe P) ține
#                        rândul țevii (corectare) / KEY SHARE pe pachet (inserare) necomise; re-legarea pe Q → PT409 + mesajul „ocupat” în < 3 s
#                        (NOWAIT; B are lock_timeout 20 s, deci varianta fără NOWAIT pică pe cod, mesaj și timp — review r3 P2), nimic scris;
#                        după COMMIT-ul scriitorului re-legarea vede valoarea comisă.
#   Bariera verifică și TIPUL lock-ului așteptat ('advisory' = lock-ul pe proiect) acolo unde dovada îl cere (review r2 P2).
#   LIMITĂ: RPC-urile E4b publice complete și gărzile pachetelor nu sunt în schelet; pe clona cu datele reale, fluxul complet îl probează coordonatorul.
set -u
set -o pipefail

if [ "${CP_CLUSTER_DISPENSABIL:-}" != "da" ]; then
  echo "refuz: scriptul creeaza / sterge o baza si poate crea roluri la nivel de CLUSTER; ruleaza-l DOAR pe un cluster complet dispensabil, cu CP_CLUSTER_DISPENSABIL=da" >&2
  exit 2
fi
if [ $# -ne 1 ] || ! [[ "$1" =~ ^[a-z][a-z0-9_]{2,40}$ ]]; then echo "folosire: CP_CLUSTER_DISPENSABIL=da $0 <nume_baza_noua (a-z0-9_)>" >&2; exit 2; fi
BAZA="$1"
RADACINA="$(cd "$(dirname "$0")/../.." && pwd)"
MIG17="$RADACINA/supabase/migrations/20270117a_izometrie_suduri_dosar.sql"
MIG25="$RADACINA/supabase/migrations/20270125a_izometrie_cod_sudura_v31.sql"
MIG="$RADACINA/supabase/migrations/20270133a_izometrie_dosar_relega.sql"
MIG02="$RADACINA/supabase/migrations/20261102a_izometrie_e2a_registru.sql"
SCHELET="$RADACINA/supabase/tests/20270117a_izometrie_suduri_dosar_schelet.sql"
[ -r "$MIG17" ] && [ -r "$MIG25" ] && [ -r "$MIG" ] && [ -r "$MIG02" ] && [ -r "$SCHELET" ] || { echo "lipsesc migrarile / scheletul" >&2; exit 2; }
command -v python3 > /dev/null || { echo "refuz: python3 lipseste (extragerea SQL-ului)" >&2; exit 2; }
export PGCLIENTENCODING=UTF8

PSM=(psql -X -q -w -v ON_ERROR_STOP=1 -d postgres)
VERS_CLIENT="$(psql --version 2>/dev/null | sed -n 's/^psql (PostgreSQL) \([0-9]*\).*/\1/p')"
if [ -z "$VERS_CLIENT" ] || [ "$VERS_CLIENT" -lt 13 ]; then echo "refuz: psql >= 13; gasit: $(psql --version 2>&1)" >&2; exit 2; fi
PRE="$("${PSM[@]}" -tAc "SELECT current_setting('server_version_num')::int >= 170000, current_user = 'postgres', (SELECT rolsuper FROM pg_roles WHERE rolname = current_user), EXISTS (SELECT 1 FROM pg_database WHERE datname = '$BAZA')")" || { echo "refuz: nu ma pot conecta la baza postgres" >&2; exit 2; }
case "$PRE" in
  t\|t\|t\|f) ;;
  t\|t\|t\|t) echo "refuz: baza $BAZA exista deja (aleg alt nume; nu sterg nimic existent)" >&2; exit 2;;
  *) echo "refuz: cere PostgreSQL >= 17, current_user = postgres, superuser (primit: $PRE)" >&2; exit 2;;
esac
ROL_ALTFEL="$("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' ' ORDER BY rolname), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role', 'authenticator', 'izo_teren_editor', 'izo_montaj_writer') AND (rolsuper OR rolinherit OR rolcanlogin OR rolbypassrls IS DISTINCT FROM (rolname = 'service_role'))")" || exit 2
if [ -n "$ROL_ALTFEL" ]; then echo "refuz: rolurile existente $ROL_ALTFEL au alte atribute decat scheletul (superuser / INHERIT / LOGIN / BYPASSRLS); nu le ating" >&2; exit 2; fi

D="$(mktemp -d -t cp_relega_XXXXXX)"
A_OUT="$D/A.stdout.log"; A_ERR="$D/A.stderr.log"; B_LOG="$D/B.log"; B_TOT="$D/B.toate.log"
: > "$A_ERR"; : > "$B_TOT"
BAZA_CREATA=0; A_DESCHIS=0; esec=0; B_PID=''
ROLURI_CREATE=()
curatenie() {
  local cod=$?
  trap - EXIT INT TERM
  if [ "$cod" != 0 ] || [ "$esec" != 0 ]; then
    echo "── sesiunea A (stderr, ultimele 40) ──"; tail -n 40 "$A_ERR" 2>/dev/null
    echo "── sesiunile B (ultimele 60) ──"; tail -n 60 "$B_TOT" 2>/dev/null
  fi
  if [ "$A_DESCHIS" = 1 ]; then { printf '%s\n' 'ROLLBACK;' '\q' >&"$A_IN"; } 2>/dev/null || true; wait "$A_PID_C" 2>/dev/null || true; fi
  if [ -n "$B_PID" ]; then kill "$B_PID" 2>/dev/null || true; wait "$B_PID" 2>/dev/null || true; fi
  if [ "$BAZA_CREATA" = 1 ]; then
    if "${PSM[@]}" -c "DROP DATABASE \"$BAZA\" WITH (FORCE)" > /dev/null; then echo "  OK  curatenie: DROP DATABASE $BAZA"; else echo "  NU  curatenie: DROP DATABASE $BAZA a esuat (de sters manual)"; cod=1; fi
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
U_MPA=00000000-0000-4000-8000-0000000000d2
PA=101; TA4=1204; TA5=1205; TA6=1206
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }

# ── 0. rolurile (doar cele care lipsesc), baza, scheletul, schimbările migrărilor ──
echo "0. baza de unica folosinta: scheletul 20270117a + 20270117a + normalizatorul v3.1 + 20270133a (fara \$pre\$ / \$post\$)"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' '), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role', 'authenticator', 'izo_teren_editor', 'izo_montaj_writer')") "
for r in anon authenticated service_role authenticator izo_teren_editor izo_montaj_writer; do
  case "$EXISTENTE" in *" $r "*) continue;; esac
  case "$r" in service_role) atr='NOLOGIN NOINHERIT BYPASSRLS';; authenticator) atr='NOINHERIT';; izo_*) atr='NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';; *) atr='NOLOGIN NOINHERIT';; esac
  if "${PSM[@]}" -c "CREATE ROLE \"$r\" $atr" > /dev/null; then ROLURI_CREATE+=("$r"); else echo "refuz: CREATE ROLE $r a esuat" >&2; exit 2; fi
done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
if "${PSM[@]}" -c "CREATE DATABASE \"$BAZA\"" > /dev/null; then BAZA_CREATA=1; ok 0 "CREATE DATABASE $BAZA"; else echo "refuz: CREATE DATABASE $BAZA a esuat" >&2; exit 2; fi
python3 - "$SCHELET" "$MIG17" "$MIG25" "$MIG" "$D" "$MIG02" <<'PY'
import re, sys
schelet_p, m17_p, m25_p, mig_p, d, m02_p = sys.argv[1:7]
citeste = lambda p: open(p, encoding='utf-8').read().replace('\r', '')
SCH, M17, M25, MIG = citeste(schelet_p), citeste(m17_p), citeste(m25_p), citeste(mig_p)
roluri = re.compile(r'^CREATE ROLE (izo_teren_editor|izo_montaj_writer) NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;\n', re.M)
sch2, n = roluri.subn('', SCH)
if n != 2 or re.search(r'^CREATE ROLE', sch2, re.M): sys.exit('scheletul: astept exact 2 randuri CREATE ROLE izo_*, gasit %d' % n)
open(d + '/schelet.sql', 'w', encoding='utf-8').write(sch2)
def schimbarea(t, nume, obligatorii):
    inc, sf = '\nEND $pre$;\n', '\nDO $post$\n'
    if t.count(inc) != 1 or t.count(sf) != 1: sys.exit(nume + ': marcajele END $pre$; / DO $post$ nu apar exact o data')
    ddl = t[t.index(inc) + len(inc):t.index(sf) + 1]
    for interzis in ('DO $pre$', 'END $pre$', 'DO $post$', 'END $post$', "current_setting('gazpet.livrare_migrare'", "current_setting('gazpet.plafon_tranzactie'", 'ag_ina_'):
        if interzis in ddl: sys.exit(nume + ': sectiunea extrasa contine o garda a runnerului: ' + interzis)
    for o in obligatorii:
        if o not in ddl: sys.exit(nume + ': sectiunea extrasa nu contine: ' + o)
    return ddl
open(d + '/ddl17.sql', 'w', encoding='utf-8').write(schimbarea(M17, '20270117a', ['CREATE FUNCTION public.fn_izo_dosar_aplica(', 'CREATE FUNCTION public.fn_izo_dosar_blocheaza(']))
cap = 'CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb'
if M25.count(cap) != 1: sys.exit('20270125a: normalizatorul v3.1 negasit / dublu')
i = M25.index(cap); j = M25.index('$f$;', M25.index('AS $f$', i) + 6) + 4
open(d + '/norm_v31.sql', 'w', encoding='utf-8').write(M25[i:j] + '\n')
M02 = citeste(m02_p)
prot = []
for cap in ('  CREATE FUNCTION public.fn_izo_lock_proiect(p_proiect bigint, p_exclusiv boolean) RETURNS void', '  CREATE FUNCTION public.fn_izo_blocheaza_tabele() RETURNS void',
            '  CREATE FUNCTION public.fn_izo_lock_partajat(VARIADIC p_proiecte bigint[]) RETURNS void'):
    if M02.count(cap) != 1: sys.exit('20261102a: ' + cap.strip() + ' negasita / dubla')
    i = M02.index(cap); j = M02.index('$f$;', M02.index('AS $f$', i) + 6) + 4
    prot.append(M02[i:j])
open(d + '/protocol.sql', 'w', encoding='utf-8').write('\n'.join(prot) + '\nREVOKE ALL ON FUNCTION public.fn_izo_lock_proiect(bigint, boolean), public.fn_izo_blocheaza_tabele(), public.fn_izo_lock_partajat(bigint[]) FROM PUBLIC, anon, authenticated, service_role;\n')
open(d + '/ddl33.sql', 'w', encoding='utf-8').write(schimbarea(MIG, '20270133a', ['CREATE FUNCTION public.fn_izo_dosar_reconciliaza(', 'CREATE OR REPLACE FUNCTION public.fn_izo_dosar_plan(',
    'CREATE FUNCTION public.fn_izo_dosar_relega_plan(', 'CREATE FUNCTION public.fn_izo_dosar_relega(', 'CREATE TABLE public.izo_dosar_relegari (']))
print('     extras: scheletul, 20270117a, normalizatorul v3.1, 20270133a')
PY
ok $? "SQL-ul extras (scheletul, schimbarile migrarilor)"
[ "$esec" = 0 ] || exit 1
for f in schelet ddl17 norm_v31 protocol ddl33; do psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/$f.sql" > /dev/null; ok $? "$f (o tranzactie)"; done
astept '8|1' "$(q "SELECT (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\_izo\_dosar\_%') || '|' || (SELECT count(*) FROM pg_class WHERE oid = to_regclass('public.izo_dosar_relegari'))")" "obiectele: 8 functii fn_izo_dosar_ | tabelul de urma"
[ "$esec" = 0 ] || exit 1

# ── fixturile (ca postgres): proiectul A cu T4 / T5 / T6 (fără pachete), un pachet pe T2 pentru seria ambiguă ──
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<'SQL' > /dev/null
INSERT INTO public.employees (id, name) VALUES (9001, 'MP UNU');
INSERT INTO public.profiles (id, name, is_owner, employee_id) VALUES ('00000000-0000-4000-8000-0000000000d2', 'MPA', false, 9001);
INSERT INTO public.executie_proiecte (id, cod_intern, nume, mp_employee_id) VALUES (101, 'TEST-A', 'Proiect A', 9001);
INSERT INTO public.executie_tronsoane (id, proiect_id, cod, km_start_m, km_end_m) VALUES (1202, 101, 'T2', 2000, 5000), (1204, 101, 'T4', 5000, 6000),
  (1205, 101, 'T5', 6000, 7000), (1206, 101, 'T6', 7000, 8000);
-- proiectul Q (același MP) cu tronsonul T7: ținta pachetului mutat din P (scenariile c_mutare_*, review r2 P1)
INSERT INTO public.executie_proiecte (id, cod_intern, nume, mp_employee_id) VALUES (102, 'TEST-Q', 'Proiect Q', 9001);
INSERT INTO public.executie_tronsoane (id, proiect_id, cod, km_start_m, km_end_m) VALUES (1301, 102, 'T7', 0, 1000);
SQL
ok $? "fixturile"
[ "$esec" = 0 ] || exit 1

rnd() { printf '{"rand": %s, "indicativ": "%s", "serie": %s, "sarja": "SA00001", "lungime_m": 12.37, "poanson": "P", "km_m": null, "data_sudura": null}' "$1" "$2" "$3"; }
pl() { printf '{"format": "centralizator_dwg", "fisier": "%s.xlsx", "foaie": "CENTRALIZATOR", "fisier_sha256": "%s", "tronson_text": "%s", "randuri": [%s]}' "$1" "$2" "$3" "$4"; }
hex() { printf "$1%.0s" $(seq 64); }
# un tronson T<n>: S1 (serie în pachetul tronsonului), S2 (serie nicăieri), S3 (fără serie); al doilea argument = cifra hex a „fișierului” (sursa,
# distinctă pe fiecare import: garda sursei e pe proiect)
plT() { pl "f$1$2" "$(hex "$2")" "T$1" "$(rnd 1 "T$1S1" "\"C$1CA0001\""), $(rnd 2 "T$1S2" "\"C$1CA0002\""), $(rnd 3 "T$1S3" null)"; }
amprenta() { psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "BEGIN; $(ca $U_MPA) SELECT (public.fn_izo_dosar_plan($1, $2, \$j\$$3\$j\$::jsonb))->>'amprenta'; ROLLBACK;" | tail -n 1; }
ramprenta() { psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "BEGIN; $(ca $U_MPA) SELECT (public.fn_izo_dosar_relega_plan($1, $2))->>'amprenta'; ROLLBACK;" | tail -n 1; }
aplica_sql() { printf "SELECT (public.fn_izo_dosar_aplica(%s, %s, '%s', \$j\$%s\$j\$::jsonb, '%s', '%s'))::text;" "$1" "$2" "$3" "$4" "$5" "$6"; }
relega_sql() { printf "SELECT (public.fn_izo_dosar_relega(%s, %s, '%s', '%s'))::text;" "$1" "$2" "$3" "$4"; }
importa() { psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "BEGIN; $(ca $U_MPA) $(aplica_sql "$1" "$2" "$3" "$4" 'import proba' "$(amprenta "$1" "$2" "$4")") COMMIT;" | tail -n 1; }
# importurile T4 / T5 / T6 ÎNAINTEA pachetelor (cazul real), apoi pachetele: C<n>CA0001 pe tronsonul lui
for t in 4 5 6; do
  R="$(importa $PA "120$t" "imp-t$t-1" "$(plT $t $((t - 3)))")"; contine '"adaugate": 3' "$R" "importul T$t inaintea pachetelor"
done
q "INSERT INTO public.executie_pachete_lansare (id, proiect_id, tronson_id, cod_document_full, km_start_m) VALUES (5004, 101, 1204, 'PL-4', 5000), (5005, 101, 1205, 'PL-5', 6000), (5006, 101, 1206, 'PL-6', 7000);
   INSERT INTO public.executie_tevi (pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, sudura_cod) VALUES
     (5004, 1, 'teava', 'C4CA0001', 'SA00001', 12.00, 'T4S1'), (5005, 1, 'teava', 'C5CA0001', 'SA00001', 12.00, 'T5S1'), (5006, 1, 'teava', 'C6CA0001', 'SA00001', 12.00, 'T6S1');" > /dev/null
ok $? "pachetele T4 / T5 / T6 (dupa importuri)"
# Q / T7: importul înaintea pachetelor (S1 C7CA0001, S2 C7CA0002, S3 fără serie); pachetul 5101 stă în P (pe T2) cu țeava C7CA0001 — va fi mutat în Q
R="$(importa 102 1301 imp-t7-1 "$(plT 7 6)")"; contine '"adaugate": 3' "$R" "importul T7 (proiectul Q) inaintea pachetelor"
q "INSERT INTO public.executie_pachete_lansare (id, proiect_id, tronson_id, cod_document_full, km_start_m) VALUES (5101, 101, 1202, 'PL-mutat', 2100);
   INSERT INTO public.executie_tevi (pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, sudura_cod) VALUES (5101, 1, 'teava', 'C7CA0001', 'SA00001', 12.00, 'T7S1');" > /dev/null
ok $? "pachetul 5101 in P (cu teava C7CA0001)"
nrel() { q "SELECT count(*) FROM public.izo_dosar_relegari WHERE tronson_id = $1"; }
leg() { q "SELECT string_agg(s.nr || ':' || d.legatura, ',' ORDER BY s.nr) FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.tronson_id = $1 AND s.stare <> 'anulata'"; }

# ── sesiunea A (coproc), sesiunea B (fundal), observatorul (identice cu proba 20270117a) ──
A_IN=''; A_FD_OUT=''; A_PID_C=''
deschideA() { coproc A { PGAPPNAME=cp_A psql -X -q -w -v ON_ERROR_STOP=0 -d "$BAZA" -f - 2>&1 1>"$A_OUT"; }; A_IN="${A[1]}"; A_FD_OUT="${A[0]}"; A_PID_C="$A_PID"; A_DESCHIS=1; }
asteaptaA() {
  local marcaj="$1" linie; A_STARE=''
  while IFS= read -r -t 60 -u "$A_FD_OUT" linie; do printf '%s\n' "$linie" >> "$A_ERR"; case "$linie" in "$marcaj "*) A_STARE="${linie#"$marcaj" }"; return 0;; esac; done
  A_STARE='FARA_RASPUNS'; return 1
}
pasA() { local marcaj="$1"; shift; printf '%s\n' "$@" "\\warn $marcaj :SQLSTATE" >&"$A_IN"; asteaptaA "$marcaj"; }
inchideA() { local linie; { printf '%s\n' '\q' >&"$A_IN"; } 2>/dev/null || true; while IFS= read -r -t 60 -u "$A_FD_OUT" linie 2>/dev/null; do printf '%s\n' "$linie" >> "$A_ERR"; done; wait "$A_PID_C" 2>/dev/null; A_DESCHIS=0; }
pornesteB() {   # <prolog rol> <instructiune>
  printf '%s\n' "SET lock_timeout = '20s';" "SET default_transaction_isolation = 'read committed';" "BEGIN;" "$1" "$2" "\\echo B_REZ :SQLSTATE" "\\echo B_MSG :LAST_ERROR_MESSAGE" "COMMIT;" "\\echo B_COMMIT :SQLSTATE" > "$D/B.sql"
  PGAPPNAME=cp_B psql -X -q -w -v ON_ERROR_STOP=0 -d "$BAZA" -tA -f "$D/B.sql" > "$B_LOG" 2>&1 &
  B_PID=$!
}
asteaptaB() {
  wait "$B_PID" 2>/dev/null; B_PID=''
  { echo "── B ──"; cat "$B_LOG"; } >> "$B_TOT"
  B_STARE="$(sed -n 's/^B_REZ //p' "$B_LOG" | tail -n 1)"; [ -n "$B_STARE" ] || B_STARE='FARA_MARCAJ'
  B_MSG="$(sed -n 's/^B_MSG //p' "$B_LOG" | tail -n 1)"
  B_REZULTAT="$(grep -v '^B_' "$B_LOG" | grep -v '^$' | tail -n 1)"
}
# bariera [wait_event]: B așteaptă pe un lock ținut CHIAR de A; cu argument, și TIPUL exact al lock-ului așteptat (ex. 'advisory' = lock-ul pe proiect,
# nu rândul tronsonului — review r2 P2), citit în aceeași iterație
bariera() {
  local r ev="${1:-}"
  r="$(psql -X -q -w -d "$BAZA" -tAc "DO \$o\$ DECLARE i int := 0; BEGIN LOOP PERFORM pg_stat_clear_snapshot(); EXIT WHEN EXISTS (SELECT 1 FROM pg_stat_activity b WHERE b.datname = current_database() AND b.application_name = 'cp_B' AND b.wait_event_type = 'Lock' AND ('$ev' = '' OR b.wait_event = '$ev') AND EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.application_name = 'cp_A' AND a.pid = ANY (pg_blocking_pids(b.pid)))); i := i + 1; IF i > 1500 THEN RAISE EXCEPTION 'cp_B nu asteapta pe un lock % tinut de cp_A (30 s): %', '$ev', (SELECT string_agg(coalesce(wait_event_type, '-') || '/' || coalesce(wait_event, '-'), ',') FROM pg_stat_activity WHERE application_name = 'cp_B'); END IF; PERFORM pg_sleep(0.02); END LOOP; END \$o\$; SELECT 'BARIERA_OK';" 2>&1)"
  astept BARIERA_OK "$r" "observatorul: B asteapta pe un lock ${ev:-oarecare} tinut de A (wait_event_type = Lock${ev:+, wait_event = $ev}, pg_blocking_pids)"
}

# ── c_relega_vs_relega ──
echo "c_relega_vs_relega (T4): A si B previzualizeaza aceeasi stare; A re-leaga NECOMIS; B re-leaga cu aceeasi amprenta → asteapta randurile dosar; A COMMIT → B PT412"
{
  AMP="$(ramprenta $PA $TA4)"; astept 64 "${#AMP}" "amprenta previzualizarii (hex 64)"
  astept '1:nerezolvata,2:nerezolvata,3:fara_serie' "$(leg $TA4)" "T4 inainte: nerezolvate (importul inaintea pachetelor)"
  deschideA
  pasA S1a "BEGIN;" "$(ca $U_MPA)" "$(relega_sql $PA $TA4 'pachete dupa import A' "$AMP")"; astept 00000 "$A_STARE" "A: re-legarea, NECOMISA (tronsonul FOR UPDATE)"
  pornesteB "$(ca $U_MPA)" "$(relega_sql $PA $TA4 'pachete dupa import B' "$AMP")"
  bariera
  pasA S1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept PT412 "$B_STARE" "B: dupa commit-ul lui A → PT412 (planul recalculat sub lock: 0 schimbari, alta amprenta)"
  contine 'starea tronsonului sau a pachetelor s-a schimbat de la previzualizare' "$B_MSG" "B: mesajul exact"
  inchideA
  astept '1:teava,2:nerezolvata,3:fara_serie' "$(leg $TA4)" "T4 dupa: S1 legata de teava (o singura data)"
  astept 1 "$(nrel $TA4)" "T4: o singura urma (a lui A)"
}

# ── c_import_vs_relega ──
echo "c_import_vs_relega (T5): B previzualizeaza re-legarea; A aplica un import NOU pe T5 NECOMIS; B re-leaga → asteapta tronsonul; A COMMIT → B PT412"
{
  AMP="$(ramprenta $PA $TA5)"
  P5B="$(plT 5 4)"; AI="$(amprenta $PA $TA5 "$P5B")"
  deschideA
  pasA S2a "BEGIN;" "$(ca $U_MPA)" "$(aplica_sql $PA $TA5 imp-t5-2 "$P5B" 'schema rev.2' "$AI")"; astept 00000 "$A_STARE" "A: importul nou pe T5, NECOMIS"
  pornesteB "$(ca $U_MPA)" "$(relega_sql $PA $TA5 'pachete dupa import' "$AMP")"
  bariera
  pasA S2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept PT412 "$B_STARE" "B: re-legarea dupa importul lui A → PT412, nimic scris"
  inchideA
  astept '1:teava,2:nerezolvata,3:fara_serie' "$(leg $TA5)" "T5: importul nou a re-legat singur (diff 'legatura')"
  astept 0 "$(nrel $TA5)" "T5: nicio urma de re-legare"
}

# ── c_relega_vs_import ──
echo "c_relega_vs_import (T6): A re-leaga NECOMIS; B aplica un import pe T6 cu amprenta luata inainte → asteapta tronsonul; A COMMIT → B 40001"
{
  AMP="$(ramprenta $PA $TA6)"
  P6B="$(plT 6 5)"; AI="$(amprenta $PA $TA6 "$P6B")"
  deschideA
  pasA S3a "BEGIN;" "$(ca $U_MPA)" "$(relega_sql $PA $TA6 'pachete dupa import' "$AMP")"; astept 00000 "$A_STARE" "A: re-legarea T6, NECOMISA"
  pornesteB "$(ca $U_MPA)" "$(aplica_sql $PA $TA6 imp-t6-2 "$P6B" 'schema rev.2' "$AI")"
  bariera
  pasA S3b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 40001 "$B_STARE" "B: importul dupa re-legare → 40001 (planul recalculat vede legaturile noi)"
  contine 'starea tronsonului s-a schimbat de la previzualizare' "$B_MSG" "B: mesajul exact al importului"
  inchideA
  astept 1 "$(q "SELECT count(*) FROM public.izo_dosar_importuri WHERE tronson_id = $TA6")" "T6: un singur import"
  astept 1 "$(nrel $TA6)" "T6: o urma de re-legare"
}

# Scriitorii SURSELOR reconcilierii (Jakarinos r1 P1): în producție gărzile pachetelor / țevilor (fn_izo_flux_garda, trg_pachete_izo_mutare …) și ale bucăților
# beneficiar cheamă fn_izo_lock_partajat(proiect) înaintea scrierii; gărzile nu sunt în schelet, deci scriitorul se simulează cu EXACT acel apel (funcția
# verbatim din 20261102a) + scrierea, ca postgres. Intrarea E4b = fn_izo_blocheaza_locuri + fn_izo_lock_partajat (ordinea RPC-urilor E4b).
sursa() { printf "SELECT public.fn_izo_lock_partajat(VARIADIC ARRAY[%s]::bigint[]); %s" "$PA" "$1"; }
rschimbate() { psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "BEGIN; $(ca $U_MPA) SELECT (public.fn_izo_dosar_relega_plan($PA, $TA4))->'numar'->>'schimbate'; ROLLBACK;" | tail -n 1; }

# ── c_sursa_vs_relega ──
echo "c_sursa_vs_relega (T4): B previzualizeaza; A (scriitor de pachet) adauga teava C4CA0002 NECOMIS (lock partajat pe proiect); B re-leaga → asteapta lock-ul pe proiect; A COMMIT → B PT412"
{
  AMP="$(ramprenta $PA $TA4)"; astept 0 "$(rschimbate)" "T4: nimic de schimbat inainte (S2 nerezolvata, seria nu e in pachete)"
  deschideA
  pasA S4a "BEGIN;" "$(sursa "INSERT INTO public.executie_tevi (pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, sudura_cod) VALUES (5004, 2, 'teava', 'C4CA0002', 'SA00001', 12.00, 'T4S2');")"
  astept 00000 "$A_STARE" "A: teava noua in pachetul T4, NECOMISA (fn_izo_lock_partajat tinut)"
  pornesteB "$(ca $U_MPA)" "$(relega_sql $PA $TA4 'pachete dupa import' "$AMP")"
  bariera advisory
  pasA S4b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept PT412 "$B_STARE" "B: re-legarea dupa commit-ul sursei → PT412 (recalcularea sub lock vede teava noua: alta amprenta), nimic scris"
  inchideA
  astept 1 "$(nrel $TA4)" "T4: tot o singura urma"
  astept 1 "$(rschimbate)" "previzualizarea noua: S2 → teava (1 schimbare)"
}

# ── c_relega_vs_sursa ──
echo "c_relega_vs_sursa (T4): A re-leaga NECOMIS (lock exclusiv pe proiect); B corecteaza codul tevii C4CA0002 (lock partajat) → asteapta; A COMMIT → B trece"
{
  AMP="$(ramprenta $PA $TA4)"
  deschideA
  pasA S5a "BEGIN;" "$(ca $U_MPA)" "$(relega_sql $PA $TA4 'teava S2 incarcata' "$AMP")"; astept 00000 "$A_STARE" "A: re-legarea T4 (S2 → teava), NECOMISA"
  pornesteB "" "$(sursa "UPDATE public.executie_tevi SET sudura_cod = 'T4S2X' WHERE pachet_id = 5004 AND serie_unica = 'C4CA0002';")"
  bariera advisory
  pasA S5b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: corectarea sursei dupa commit-ul re-legarii → trece"
  inchideA
  astept '1:teava,2:teava,3:fara_serie' "$(leg $TA4)" "T4: S2 legata (de A)"
  astept 'T4S2' "$(q "SELECT d.cod_pachet FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.tronson_id = $TA4 AND s.nr = 2")" "codul scris = cel de la recalcularea lui A (sursa n-a putut schimba intre recalculare si COMMIT)"
  astept 1 "$(rschimbate)" "previzualizarea noua vede corectarea lui B (cod T4S2X): 1 schimbare"
  astept 2 "$(nrel $TA4)" "T4: doua urme"
}

# ── c_pachet_nou_vs_relega (fara ciclu: inserarea unui pachet tine lock-ul partajat SI apoi KEY SHARE pe tronson prin FK) ──
echo "c_pachet_nou_vs_relega (T4): A insereaza un pachet pe T4 NECOMIS (lock partajat + KEY SHARE pe tronson); B re-leaga → tronsonul FOR SHARE trece, asteapta lock-ul pe proiect; A COMMIT → B trece"
{
  AMP="$(ramprenta $PA $TA4)"
  deschideA
  pasA S6a "BEGIN;" "$(sursa "INSERT INTO public.executie_pachete_lansare (id, proiect_id, tronson_id, cod_document_full, km_start_m) VALUES (5007, $PA, $TA4, 'PL-4b', 5500);")"
  astept 00000 "$A_STARE" "A: pachet nou pe T4, NECOMIS"
  pornesteB "$(ca $U_MPA)" "$(relega_sql $PA $TA4 'cod corectat' "$AMP")"
  bariera advisory   # (r2 P2: așteaptă lock-ul pe proiect, NU rândul tronsonului — cu tronsonul FOR UPDATE ar fi așteptat KEY SHARE-ul lui A)
  pasA S6b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT (fara deadlock: re-legarea nu tine tronsonul FOR UPDATE)"
  asteaptaB; astept 00000 "$B_STARE" "B: re-legarea dupa pachetul gol → trece (rezultatul nu s-a schimbat)"
  inchideA
  astept 0 "$(rschimbate)" "T4: nimic de schimbat dupa"
}

# ── c_e4b_vs_relega / c_relega_vs_e4b (intrarea E4b: fn_izo_blocheaza_locuri, apoi lock-ul partajat pe proiect) ──
echo "c_e4b_vs_relega (T4): A tine intrarea E4b (tronson FOR SHARE + lock partajat) NECOMISA; B re-leaga → asteapta; A COMMIT → B trece"
{
  AMP="$(ramprenta $PA $TA4)"
  deschideA
  pasA S7a "BEGIN;" "SELECT public.fn_izo_blocheaza_locuri($PA, '{}'::integer[], ARRAY[$TA4]::bigint[]);" "$(sursa "SELECT 1;")"; astept 00000 "$A_STARE" "A: intrarea E4b pe T4, NECOMISA"
  pornesteB "$(ca $U_MPA)" "$(relega_sql $PA $TA4 'a doua rulare' "$AMP")"
  bariera advisory
  pasA S7b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: re-legarea (0 schimbari) dupa intrarea E4b → trece"
  inchideA
}
echo "c_relega_vs_e4b (T4): A re-leaga (0 schimbari, cu lock-urile) NECOMIS; B intra E4b (tronson FOR SHARE trece, lock-ul partajat asteapta); A COMMIT → B trece"
{
  AMP="$(ramprenta $PA $TA4)"
  deschideA
  pasA S8a "BEGIN;" "$(ca $U_MPA)" "$(relega_sql $PA $TA4 'a treia rulare' "$AMP")"; astept 00000 "$A_STARE" "A: re-legarea fara schimbari, NECOMISA (lock-urile tinute)"
  pornesteB "" "SELECT public.fn_izo_blocheaza_locuri($PA, '{}'::integer[], ARRAY[$TA4]::bigint[]); $(sursa "SELECT 1;")"
  bariera advisory
  pasA S8b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaB; astept 00000 "$B_STARE" "B: intrarea E4b dupa re-legare → trece (aceeasi ordine: randuri → lock pe proiect; fara ciclu)"
  inchideA
  astept 3 "$(nrel $TA4)" "T4: trei urme (relega_vs_relega, relega_vs_sursa, pachet_nou_vs_relega); rularile fara schimbari n-au scris"
}
# ── c_mutare_corectare / c_mutare_inserare (Jakarinos r2 P1): pachetul 5101 mutat din P în Q (COMIS); scriitorul W a citit asocierea VECHE (P) și ține
#    lock-ul partajat pe P, deci lock-ul exclusiv pe Q nu-l așteaptă; rândurile lui (corectarea țevii / KEY SHARE-ul inserării pe pachet) le vede NOWAIT-ul
#    re-legării → 55P03 imediat, nimic scris; după COMMIT-ul lui W re-legarea vede valoarea comisă. (Mutarea, ca postgres: gărzile nu sunt în schelet.) ──
# refuzul NOWAIT (review r3 P2): codul PT409 (HTTP 409 prin PostgREST), mesajul „ocupat” al funcției și răspuns PROMPT. B are lock_timeout = 20 s: varianta
# fără NOWAIT ar aștepta 20 s și ar primi 55P03 „canceling statement due to lock timeout” → pică toate cele trei asertări (cod, mesaj, timp < 3 s)
refuz_nowait() {
  astept PT409 "$B_STARE" "$2 → PT409 (refuzul NOWAIT, nu expirarea lock_timeout)"
  contine 'izo_dosar: ocupat: pachetele proiectului au o modificare in curs' "$B_MSG" "$2: mesajul refuzului"
  if [ "$1" -lt 3000 ]; then echo "      ok  $2: raspuns in $1 ms (< 3000, fara asteptare)"; else echo "      ABATERE  $2: raspuns in $1 ms (astepta < 3000: re-legarea a asteptat)"; esec=$((esec + 1)); fi
}
rq() { psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "BEGIN; $(ca $U_MPA) SELECT (public.fn_izo_dosar_relega_plan(102, 1301))->>'amprenta'; ROLLBACK;" | tail -n 1; }
echo "c_mutare_corectare (Q / T7): M muta pachetul 5101 din P in Q (comis); W (asocierea veche P) corecteaza codul tevii NECOMIS; R re-leaga T7 → 55P03, nimic scris; W COMMIT → R vede codul nou"
{
  q "UPDATE public.executie_pachete_lansare SET proiect_id = 102, tronson_id = 1301 WHERE id = 5101;" > /dev/null; ok $? "M: pachetul 5101 mutat in Q / T7 (comis)"
  deschideA
  pasA S9a "BEGIN;" "$(sursa "UPDATE public.executie_tevi SET sudura_cod = 'T7S1X' WHERE pachet_id = 5101 AND serie_unica = 'C7CA0001';")"
  astept 00000 "$A_STARE" "W: corectarea tevii, NECOMISA, cu lock-ul partajat pe P (asocierea veche)"
  AMP="$(rq)"
  T0=$(date +%s%N)
  pornesteB "$(ca $U_MPA)" "$(relega_sql 102 1301 'pachet mutat' "$AMP")"
  asteaptaB; MS=$(( ($(date +%s%N) - T0) / 1000000 ))
  refuz_nowait "$MS" "R: re-legarea T7 (teava tinuta de W)"
  astept 0 "$(nrel 1301)" "T7: nimic scris"
  pasA S9b "COMMIT;"; astept 00000 "$A_STARE" "W: COMMIT"
  inchideA
  AMP="$(rq)"
  R="$(psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "BEGIN; $(ca $U_MPA) $(relega_sql 102 1301 'pachet mutat' "$AMP") COMMIT;" | tail -n 1)"; contine '"schimbate": 1' "$R" "R dupa COMMIT-ul lui W: S1 re-legata"
  astept 'T7S1X' "$(q "SELECT d.cod_pachet FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.tronson_id = 1301 AND s.nr = 1")" "codul scris = cel comis de W"
}
echo "c_mutare_inserare (Q / T7): W (asocierea veche P) adauga in pachetul mutat teava C7CA0002 NECOMIS (KEY SHARE pe pachet); R re-leaga → 55P03; W COMMIT → R leaga S2"
{
  deschideA
  pasA S10a "BEGIN;" "$(sursa "INSERT INTO public.executie_tevi (pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, sudura_cod) VALUES (5101, 2, 'teava', 'C7CA0002', 'SA00001', 12.00, 'T7S2');")"
  astept 00000 "$A_STARE" "W: teava noua in pachetul mutat, NECOMISA (KEY SHARE pe pachet, lock partajat pe P)"
  AMP="$(rq)"
  T0=$(date +%s%N)
  pornesteB "$(ca $U_MPA)" "$(relega_sql 102 1301 'teava noua' "$AMP")"
  asteaptaB; MS=$(( ($(date +%s%N) - T0) / 1000000 ))
  refuz_nowait "$MS" "R: re-legarea T7 (pachetul tinut de inserarea lui W)"
  astept 1 "$(nrel 1301)" "T7: tot o singura urma"
  pasA S10b "COMMIT;"; astept 00000 "$A_STARE" "W: COMMIT"
  inchideA
  AMP="$(rq)"
  R="$(psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "BEGIN; $(ca $U_MPA) $(relega_sql 102 1301 'teava noua' "$AMP") COMMIT;" | tail -n 1)"; contine '"schimbate": 1' "$R" "R dupa COMMIT-ul lui W: S2 re-legata"
  astept '1:teava,2:teava,3:fara_serie' "$(leg 1301)" "T7: S1 si S2 legate"
}
astept "0" "$(q "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND application_name IN ('cp_A', 'cp_B') AND state <> 'idle'")" "nicio sesiune ramasa"

[ "$esec" = 0 ] && echo "TOTUL OK" || echo "ESEC: $esec"
