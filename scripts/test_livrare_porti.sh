#!/usr/bin/env bash
# Runda 21 a runnerului (garda portilor, refacerea PR #1378): FORMA livrarii, fara PostgreSQL (psql fals care copiaza fisierele
# primite si raspunde la reconciliere, ca scripts/test_livrare_forma_fin.sh). Semantica pe PostgreSQL 17 real:
# scripts/probe/proba_porti_garda_pg17_local.sh.
#   bash scripts/test_livrare_porti.sh [<ref_inainte>]   (Git Bash sau Linux; cere git, tar, python3)
# Ce dovedeste (orice abatere = ESEC, cod 1):
#   1. optiunile exceptiei: doar impreuna, cate o data, nume = tiparul portilor, fara dubluri, motiv >= 10 caractere non-spatiu,
#      fara $ / backslash / control => refuz 2, NICIUN apel psql;
#   2. cu plafon: apelul de livrare = -f 01_porti_inainte.sql -f 00_sesiune.sql -f 5_mesaj.sql -f 9_reset.sql; 01 = SET
#      transaction_timeout = 0, BEGIN, READ COMMITTED, lock consultativ, functia de evaluare, fotografia, COMMIT (in afara plafonului);
#      5_mesaj trece verificatorul INDEPENDENT (scripts/test_livrare_mesaj_unic.py, neschimbat) si, cu L15, si forma L15;
#      in M pasul „dupa” sta imediat dupa copie + despartitor, inaintea lui DO $inreg$, cu ACELASI tag ca fotografia;
#   3. fara plafon: --single-transaction cu 0_prolog, 1_pre, 2_porti_inainte, [2_ag_inainte], copia, 4_porti_dupa, 3_inreg,
#      [4_ag_dupa]; 2_porti_inainte fara BEGIN / COMMIT / transaction_timeout (in tranzactia livrarii, tabele ON COMMIT DROP);
#   4. exceptia ajunge exact in pasul „dupa” (lista + motivul), fara ea: '{}' si NULL;
#   5. --genereaza-in: fisierele portilor incluse, cod 40, niciun psql;
#   6. PARITATEA cu runnerul de dinainte (<ref_inainte>, implicit 4cc622d2 = origin/main la inceputul rundei 21): cu un `od` de
#      proba (tag-uri fixe), toate fisierele comune sunt IDENTICE octet cu octet, in afara de m_rest / m_mesaj / 5_mesaj, iar
#      m_rest-ul nou din care se scoate exact textul lui 4_porti_dupa.sql = m_rest-ul vechi; fisierele noi = exact cele ale portilor.
set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REF="${1:-4cc622d2c7205ae3d909740073081e63ea7ad2b6}"
TMP="$(mktemp -d)"; trap 'chmod -R u+w "$TMP" 2>/dev/null; rm -rf "$TMP"' EXIT
fail() { echo "ESEC: $*" >&2; exit 1; }

cat >"$TMP/psql_fals" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
n=$(( $(cat "$FALS_DIR/n" 2>/dev/null || echo 0) + 1 )); echo "$n" >"$FALS_DIR/n"
a=""; for x in "$@"; do a="$a ${x##*/}"; case "$x" in *.sql) cp -- "$x" "$FALS_DIR/${n}_${x##*/}" ;; esac; done
echo "$n:$a" >>"$FALS_DIR/apeluri"
case "$a" in
  *reconc.sql*) if [ -e "$FALS_DIR/livrat" ]; then echo 'porti_test|42||false|1|1'; else echo 'porti_test|42||false|0|0'; fi ;;
  *control_0e.sql*) : ;;
  *) touch "$FALS_DIR/livrat" ;;
esac
EOF
chmod +x "$TMP/psql_fals"

NUME=20990101a_porti_forma
MIG="$TMP/$NUME.sql"
printf "DO \$g\$ BEGIN\n  IF current_setting('gazpet.livrare_migrare', true) IS NULL THEN RAISE EXCEPTION 'x'; END IF;\nEND \$g\$;\nCREATE TABLE public.t_porti_forma (id integer);\n" >"$MIG"
SHA="$(sha256sum "$MIG" | cut -d' ' -f1)"
BAZA=(--migrare "$MIG" --sha256 "$SHA" --versiune 20990101000001 --tinta-db porti_test --tinta-sistem 42 --tinta-host 127.0.0.1 --tinta-port 1)
livreaza() { # $1 directorul de captura, restul = optiuni suplimentare; cod asteptat 0
  mkdir "$1"
  FALS_DIR="$1" PSQL_BIN="$TMP/psql_fals" bash "$ROOT/scripts/livrare_migrare.sh" "${BAZA[@]}" "${@:2}" >"$1/runner.log" 2>&1 \
    || { cat "$1/runner.log"; fail "runnerul a iesit cu eroare (${*:2})"; }
}
refuzat() { # $1 eticheta, $2 textul asteptat in mesaj, restul = optiunile; cod 2 si niciun apel psql
  local d="$TMP/ref_$1" rc=0; mkdir "$d"
  FALS_DIR="$d" PSQL_BIN="$TMP/psql_fals" bash "$ROOT/scripts/livrare_migrare.sh" "${BAZA[@]}" "${@:3}" >"$d/runner.log" 2>&1 || rc=$?
  [ "$rc" = 2 ] || { cat "$d/runner.log"; fail "$1: cod $rc, asteptat 2"; }
  grep -qF -- "$2" "$d/runner.log" || { cat "$d/runner.log"; fail "$1: lipseste mesajul '$2'"; }
  [ ! -e "$d/apeluri" ] || fail "$1: psql a fost apelat: $(cat "$d/apeluri")"
}
MOTIV='acord owner 21.12: portile F1c raman rosii dupa calea ERP'

# 1. Optiunile exceptiei
refuzat doar_lista 'se folosesc IMPREUNA' --permite-porti-rosii fn_portal_porti_lipsa_f1c
refuzat doar_motiv 'se folosesc IMPREUNA' --motiv-porti-rosii "$MOTIV"
refuzat nume_rau 'nu e un nume de poarta' --permite-porti-rosii fn_portal_porti_definitii --motiv-porti-rosii "$MOTIV"
refuzat spatii 'separate prin virgula' --permite-porti-rosii 'fn_izo_porti_lipsa, fn_portal_porti_lipsa' --motiv-porti-rosii "$MOTIV"
refuzat dublura 'apare de doua ori' --permite-porti-rosii fn_izo_porti_lipsa,fn_izo_porti_lipsa --motiv-porti-rosii "$MOTIV"
refuzat motiv_scurt 'sub 10 caractere' --permite-porti-rosii fn_izo_porti_lipsa --motiv-porti-rosii '  a b c d e f g h  '
refuzat motiv_dolar 'caractere de control, backslash' --permite-porti-rosii fn_izo_porti_lipsa --motiv-porti-rosii 'motiv cu $porti_motiv_x$ inchis'
refuzat motiv_bs 'caractere de control, backslash' --permite-porti-rosii fn_izo_porti_lipsa --motiv-porti-rosii 'motiv cu \ backslash aici'
refuzat motiv_lf 'caractere de control, backslash' --permite-porti-rosii fn_izo_porti_lipsa --motiv-porti-rosii "$(printf 'motiv pe doua\nranduri lungi')"
refuzat repetat 'se dă o singură dată' --permite-porti-rosii fn_izo_porti_lipsa --permite-porti-rosii fn_izo_porti_lipsa --motiv-porti-rosii "$MOTIV"
refuzat repetat_motiv 'se dă o singură dată' --permite-porti-rosii fn_izo_porti_lipsa --motiv-porti-rosii "$MOTIV" --motiv-porti-rosii "$MOTIV"
echo 'PORTI_OPTIUNI: exceptia doar impreuna, cate o data, nume de poarta fara dubluri, motiv valid => altfel refuz 2, niciun psql'

# 2. Cu plafon
P="$TMP/cu"; livreaza "$P" --plafon-tranzactie-ms 2000
LIV="$(grep -v 'reconc.sql\|control_0e.sql' "$P/apeluri")"
[[ "$(printf '%s\n' "$LIV" | wc -l | tr -d ' ')" == 1 ]] || fail "cu plafon: asteptam UN apel de livrare, am: $LIV"
[[ "$LIV" == *" -X -q -v ON_ERROR_STOP=1 -f 01_porti_inainte.sql -f 00_sesiune.sql -f 5_mesaj.sql -f 9_reset.sql -h "* ]] || fail "cu plafon: apelul: $LIV"
N="${LIV%%:*}"; INA="$P/${N}_01_porti_inainte.sql"; M5="$P/${N}_5_mesaj.sql"
python3 "$ROOT/scripts/test_livrare_mesaj_unic.py" "$M5" "$MIG" "$SHA" 2000 >"$P/mu.log" 2>&1 || { cat "$P/mu.log"; fail 'cu plafon: verificatorul independent respinge mesajul'; }
python3 - "$INA" "$M5" "$MIG" <<'PY' || fail 'cu plafon: forma pasilor portilor'
import re, sys
ina = open(sys.argv[1], encoding='utf-8').read(); m = open(sys.argv[2], encoding='utf-8').read(); cop = open(sys.argv[3], encoding='utf-8').read()
def e(x): print('ESEC forma:', x, file=sys.stderr); sys.exit(1)
lin = [l for l in ina.split('\n') if l]
if lin[:5] != ['SET transaction_timeout = 0;', 'BEGIN;', 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED;', "SET LOCAL lock_timeout = '120s';",
               "SELECT pg_advisory_xact_lock(hashtext('gazpet.livrare_migrare'));"] or lin[-1] != 'COMMIT;':
    e('01_porti_inainte: SET 0, BEGIN, READ COMMITTED, lock_timeout, lock consultativ ... COMMIT')
t = re.findall(r'CREATE FUNCTION pg_temp\.porti_eval_([0-9a-f]{16})\(\)', ina)
if len(t) != 1 or 'ON COMMIT DROP' in ina or ina.count('BEGIN;') != 1 or ina.count('COMMIT;') != 1: e('01: o functie de evaluare, tabele de sesiune, o tranzactie')
T = t[0]
for x in (f'CREATE TEMP TABLE porti_ina_{T} AS', f'CREATE TEMP TABLE porti_leg_{T} AS', f'DO $porti_ina_{T}$'):
    if x not in ina: e('01 fara ' + x)
k = m.find(cop); s = m.find('\n;\n', k + len(cop))
if k < 0 or s != k + len(cop): e('copia + despartitorul')
dupa = m[s + 3:]
if not dupa.startswith(f'DO $porti_cere_{T}$ DECLARE v_t text; BEGIN'): e('pasul dupa nu sta imediat dupa copie + despartitor, cu acelasi tag')
for x in (f'CREATE TEMP TABLE porti_dup_{T} ON COMMIT DROP AS', f'DO $porti_dupa_{T}$', f'DROP TABLE pg_temp.porti_dup_{T}, pg_temp.porti_ina_{T}, pg_temp.porti_leg_{T};',
          f'DROP FUNCTION pg_temp.porti_eval_{T}();', 'PORTI_ROSII_NOI', 'PORTI_EXCEPTIE_NEFOLOSITA', 'PORTI_ISTORIC_SCHIMBAT', 'PORTI_FARA_INAINTE'):
    if x not in dupa: e('pasul dupa fara ' + x)
if not (dupa.find(f'DROP FUNCTION pg_temp.porti_eval_{T}();') < dupa.find('DO $inreg$')): e('pasul dupa trebuie terminat inaintea lui DO $inreg$')
if 'CREATE FUNCTION pg_temp.porti_eval_' in m: e('mesajul nu recreeaza functia de evaluare (fotografia e in 01)')
if "'{}'::text[]" not in dupa or 'c_motiv CONSTANT text := NULL::text' not in dupa: e('fara exceptie: lista goala + motiv NULL')
print('ok')
PY
echo 'PORTI_PLAFON: 01_porti_inainte (SET 0, tranzactie proprie, in afara plafonului) inaintea lui 00_sesiune; pasul dupa imediat dupa copie, acelasi tag; mesajul unic verificat independent'

# 2b. Cu plafon + L15 v2: forma L15 a mesajului ramane valida (pasul dupa nu se intercaleaza intre DO $verif$ si ag_dupa)
. "$ROOT/scripts/livrare_amprenta.sh"
AG=0123456789abcdef0123456789abcdef
MAN="$TMP/$NUME.l15.tsv"
printf '# manifest de proba\nrelatie\trelatie public.t_porti_forma\tcreat\t%s\ncoloana\tcoloana public.t_porti_forma.id\tcreat\t%s\n' \
  "$(printf a%.0s {1..32})" "$(printf b%.0s {1..32})" >"$MAN"
if ag_manifest_valid "$MAN" >/dev/null 2>&1; then
  L="$TMP/l15"; livreaza "$L" --plafon-tranzactie-ms "$AG_PLAFON_MS" --amprenta-globala "$AG" --diferente-globale "$MAN"
  LL="$(grep -v 'reconc.sql\|control_0e.sql' "$L/apeluri")"; NL="${LL%%:*}"
  [[ "$LL" == *" -f 01_porti_inainte.sql -f 00_sesiune.sql -f 5_mesaj.sql -f 9_reset.sql -h "* ]] || fail "L15 cu plafon: apelul: $LL"
  python3 "$ROOT/scripts/test_livrare_mesaj_unic.py" "$L/${NL}_5_mesaj.sql" "$MIG" "$SHA" "$AG_PLAFON_MS" --l15 "$AG" "$MAN" >"$L/mu.log" 2>&1 \
    || { cat "$L/mu.log"; fail 'L15 cu plafon: verificatorul (cu --l15) respinge mesajul'; }
  F2="$TMP/l15f"; livreaza "$F2" --amprenta-globala "$AG" --diferente-globale "$MAN"
  LF="$(grep -v 'reconc.sql\|control_0e.sql' "$F2/apeluri")"
  [[ "$LF" == *" --single-transaction -f 0_prolog.sql -f 1_pre.sql -f 2_porti_inainte.sql -f 2_ag_inainte.sql -f $NUME.sql -f 4_porti_dupa.sql -f 3_inreg.sql -f 4_ag_dupa.sql -h "* ]] \
    || fail "L15 fara plafon: apelul: $LF"
  echo 'PORTI_L15: cu plafon mesajul trece si forma L15 (--l15); fara plafon ordinea 0_prolog, 1_pre, 2_porti_inainte, 2_ag_inainte, copia, 4_porti_dupa, 3_inreg, 4_ag_dupa'
else
  fail 'manifestul de proba nu e valid pentru ag_manifest_valid (testul trebuie actualizat)'
fi

# 3. Fara plafon
F="$TMP/fara"; livreaza "$F"
LIV="$(grep -v 'reconc.sql\|control_0e.sql' "$F/apeluri")"; N="${LIV%%:*}"
[[ "$LIV" == *" -X -q -v ON_ERROR_STOP=1 --single-transaction -f 0_prolog.sql -f 1_pre.sql -f 2_porti_inainte.sql -f $NUME.sql -f 4_porti_dupa.sql -f 3_inreg.sql -h "* ]] \
  || fail "fara plafon: apelul: $LIV"
! grep -q 'BEGIN;\|COMMIT;\|transaction_timeout' "$F/${N}_2_porti_inainte.sql" || fail 'fara plafon: 2_porti_inainte nu are voie sa aiba BEGIN / COMMIT / transaction_timeout'
[ "$(grep -c 'ON COMMIT DROP' "$F/${N}_2_porti_inainte.sql")" = 2 ] || fail 'fara plafon: fotografia si amprenta = tabele ON COMMIT DROP'
! cat "$F"/*_*.sql | grep -qi 'transaction_timeout' || fail 'fara plafon: fisierele trimise mentioneaza transaction_timeout'
echo 'PORTI_FARA_PLAFON: --single-transaction cu 2_porti_inainte dupa 1_pre si 4_porti_dupa dupa copie; fara tranzactie proprie, fara plafon'

# 4. Exceptia ajunge exact in pasul dupa
X="$TMP/exc"; livreaza "$X" --permite-porti-rosii fn_portal_porti_lipsa_f1c,fn_portal_porti_lipsa_f1 --motiv-porti-rosii "$MOTIV"
NX="$(grep -v 'reconc.sql\|control_0e.sql' "$X/apeluri" | cut -d: -f1)"
grep -qF "c_perm CONSTANT text[] := ARRAY['fn_portal_porti_lipsa_f1c', 'fn_portal_porti_lipsa_f1']::text[]" "$X/${NX}_4_porti_dupa.sql" || fail 'exceptia: lista'
grep -qF "\$$MOTIV\$porti_motiv_" "$X/${NX}_4_porti_dupa.sql" || fail 'exceptia: motivul'
grep -qF 'excepție declarată pentru fn_portal_porti_lipsa_f1c,fn_portal_porti_lipsa_f1' "$X/runner.log" || fail 'exceptia: linia runnerului'
echo 'PORTI_EXCEPTIE: lista + motivul exact in pasul dupa si in jurnalul runnerului'

# 5. --genereaza-in
G="$TMP/gen"; mkdir "$G"; rc=0
FALS_DIR="$G" PSQL_BIN="$TMP/psql_fals" bash "$ROOT/scripts/livrare_migrare.sh" "${BAZA[@]}" --plafon-tranzactie-ms 2000 --genereaza-in "$G/f" >"$G/runner.log" 2>&1 || rc=$?
[ "$rc" = 40 ] || { cat "$G/runner.log"; fail "genereaza-in: cod $rc"; }
[ ! -e "$G/apeluri" ] || fail 'genereaza-in: psql apelat'
[ -f "$G/f/01_porti_inainte.sql" ] && [ -f "$G/f/4_porti_dupa.sql" ] && [ ! -e "$G/f/2_porti_inainte.sql" ] || fail "genereaza-in: fisierele portilor ($(ls "$G/f" | tr '\n' ' '))"
echo 'PORTI_GENEREAZA: 01_porti_inainte + 4_porti_dupa, cod 40, niciun psql'

# 6. Paritatea cu runnerul de dinainte (modulo pasii portilor). Clona superficiala (CI, fetch-depth 1) n-are commit-ul de referinta: DOAR cu
#    PORTI_PARITATE_OPTIONALA=1 (pus de src/portiGarda.test.js cand ref-ul lipseste) sectiunea se sare, cu mesaj; altfel ref lipsa = ESEC.
if ! git -C "$ROOT" rev-parse --verify --quiet "$REF^{commit}" >/dev/null; then
  [ "${PORTI_PARITATE_OPTIONALA:-0}" = 1 ] || fail "ref inexistent: $REF"
  echo "PORTI_PARITATE: SARITA (ref $REF indisponibil in aceasta clona)"; echo 'PASS test_livrare_porti'; exit 0
fi
mkdir "$TMP/vechi" "$TMP/bin" "$TMP/par"
git -C "$ROOT" archive "$REF" scripts | tar -x -C "$TMP/vechi"
[ ! -f "$TMP/vechi/scripts/livrare_porti.sh" ] || fail "$REF are deja garda portilor (paritatea se face fata de runnerul de DINAINTE)"
printf '#!/usr/bin/env bash\necho " 01 23 45 67 89 ab cd ef"\n' >"$TMP/bin/od"; chmod +x "$TMP/bin/od"
gen() { # $1 vechi|nou, $2 forma, restul = argumente
  local s="$ROOT/scripts/livrare_migrare.sh" rc=0 a="$1" fo="$2"; shift 2
  [ "$a" = nou ] || s="$TMP/vechi/scripts/livrare_migrare.sh"
  PATH="$TMP/bin:$PATH" PSQL_BIN=/nu/se/foloseste bash "$s" "${BAZA[@]}" "$@" --genereaza-in "$TMP/par/${fo}_$a" >"$TMP/par/${fo}_$a.log" 2>&1 || rc=$?
  [ "$rc" = 40 ] || { cat "$TMP/par/${fo}_$a.log"; fail "paritate $fo ($a): cod $rc"; }
}
for fo in fara cu; do
  ex=(); [ "$fo" = fara ] || ex=(--plafon-tranzactie-ms 2000)
  gen vechi "$fo" ${ex[@]+"${ex[@]}"}; gen nou "$fo" ${ex[@]+"${ex[@]}"}
  python3 - "$TMP/par/${fo}_vechi" "$TMP/par/${fo}_nou" "$fo" <<'PY' || fail "paritate $fo"
import os, sys
v, n, fo = sys.argv[1:4]
lv, ln = sorted(os.listdir(v)), sorted(os.listdir(n))
noi = {'4_porti_dupa.sql', '01_porti_inainte.sql' if fo == 'cu' else '2_porti_inainte.sql'}
if set(ln) - set(lv) != noi or set(lv) - set(ln):
    print('ESEC paritate: fisiere', set(ln) - set(lv), set(lv) - set(ln), file=sys.stderr); sys.exit(1)
if open(os.path.join(n, '4_porti_dupa.sql'), 'rb').read().count(b'0123456789abcdef') < 5:
    print('ESEC paritate: tag-ul fix nu apare (od-ul de proba nefolosit)', file=sys.stderr); sys.exit(1)
dif = [f for f in lv if open(os.path.join(v, f), 'rb').read() != open(os.path.join(n, f), 'rb').read()]
asteptat = [] if fo == 'fara' else ['5_mesaj.sql', 'm_mesaj.sql', 'm_rest.sql']
if sorted(dif) != asteptat:
    print('ESEC paritate: difera', dif, 'asteptat', asteptat, file=sys.stderr); sys.exit(1)
if fo == 'cu':
    rv, rn = open(os.path.join(v, 'm_rest.sql'), 'rb').read(), open(os.path.join(n, 'm_rest.sql'), 'rb').read()
    pd = open(os.path.join(n, '4_porti_dupa.sql'), 'rb').read()
    if rn.count(pd) != 1 or rn.replace(pd, b'', 1) != rv:
        print('ESEC paritate: m_rest nou fara pasul dupa != m_rest vechi', file=sys.stderr); sys.exit(1)
print('ok', fo)
PY
done
echo "PORTI_PARITATE: fata de $REF, fara plafon doar fisierele portilor sunt noi (restul identic); cu plafon m_rest = vechiul + exact 4_porti_dupa dupa copie"
echo 'PASS test_livrare_porti'
