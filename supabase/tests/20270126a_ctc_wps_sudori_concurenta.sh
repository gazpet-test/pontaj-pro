#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270126a (CTC S9a: WPS / WPQR, poansoane, sudorii pe execuție): sesiuni psql REALE, cu barieră explicită, pe un cluster
# PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta: aici a doua operație vine cât prima e încă necomisă și ține
# lock-urile (lock-ul consultativ al codului poansonului / al sudurii / al autorizației, rândul execuției FOR UPDATE, cheia de intenție necomisă de sub PK,
# ACCESS EXCLUSIVE-ul revenirii). Tiparul: supabase/tests/20270123a_ctc_registru_documente_concurenta.sh (coproc + \warn + observator pe pg_stat_activity /
# pg_blocking_pids, fără sleep orb).
#
# CE ATINGE (exact):
#   * BAZA: creează <nume_baza_noua> (refuză dacă există) și o ȘTERGE la final (DROP DATABASE … WITH (FORCE)), inclusiv la întrerupere (trap).
#   * ROLURI la nivel de CLUSTER: anon, authenticated (NOLOGIN NOINHERIT), service_role (NOLOGIN NOINHERIT BYPASSRLS) — create DOAR dacă lipsesc și ȘTERSE la
#     final doar cele create aici → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da (NU pe clona de producție).
#   * FIȘIERE: un folder temporar (mktemp -d) cu SQL-ul extras și jurnalele; șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice.
# CE APLICĂ: scheletele S0a + S0b + S9a (supabase/tests/2027012{2,3,6}a_…_schelet.sql) + schimbările migrărilor S0a / S0b (de după „END $stare$;”) și S9a
#   (de după „END $pre$;”: S9a nu schimbă obiecte existente, deci nu are bloc de lock / stare) până la „-- ─── 13. / 10. / 10. Postcondiții”), extrase EXACT, FĂRĂ gărzile runnerului. Revenirea S9a: de la primul „LOCK TABLE” până la final, cu marcajul
#   runnerului pus de probă (fără $pre$, care cere plafonul de sesiune 2000). Aplicarea completă prin runner e pasul SEPARAT al coordonatorului.
#
# CUM SE RULEAZĂ (coordonatorul; cere bash ≥ 4 (coproc), psql ≥ 13, python3, conectare ca superuser `postgres`):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres bash supabase/tests/20270126a_ctc_wps_sudori_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (linia `TOTUL OK`) ȘI curățenia a reușit; 1 = o așteptare nu se ține (`ESEC: …`) sau o curățenie a eșuat;
#   2 = refuz / folosire greșită. Verdictul unui wrapper = exit 0 + `grep -qx 'TOTUL OK'` + nicio linie `  NU `.
#
# SCENARII (așteptările scrise de mână din docs/ctc/S9A_WPS_SUDORI.md §2 + §5):
#   c_revenire_rollback  tabelele S9a goale. A: revenirea S9a NECOMISĂ (ACCESS EXCLUSIVE). B: poanson nou → AȘTEAPTĂ (blocat CHIAR de A). A ROLLBACK → B 00000;
#                        obiectele S9a intacte.
#   c_revenire_nowait    A: un poanson NECOMIS. B: revenirea S9a → 55P03 IMEDIAT (LOCK … NOWAIT), nimic schimbat. A COMMIT.
#   c_poanson_suprapus   A: PC1 pentru angajatul 1 de la 2025-01-01, NECOMIS (lock-ul consultativ al codului). B: PC1 pentru angajatul 2 de la 2026-01-01 →
#                        AȘTEAPTĂ. A COMMIT → B 23505 (suprapunere văzută de garda lui B după commit); un singur rând PC1.
#   c_poanson_disjunct   A: PC2 [2025-01-01, 2025-12-31] NECOMIS. B: PC2 de la 2026-01-01 → AȘTEAPTĂ. A COMMIT → B 00000; două rânduri, fără suprapunere.
#   c_executie_dubla     A: execuția inițială a sudurii S NECOMISĂ. B: aceeași execuție, altă cheie → AȘTEAPTĂ. A COMMIT → B 40001; o singură execuție vie.
#   c_executie_cas       A: corectura (execuția E, v1) → v2 NECOMISĂ. B: corectura tot pe (E, v1) → AȘTEAPTĂ. A COMMIT → B 40001; versiunea 2, un rând de istoric.
#   c_domeniu_cas        A: prima confirmare a domeniului autorizației NECOMISĂ. B: tot „prima” → AȘTEAPTĂ. A COMMIT → B 40001; o singură versiune vie.
#   c_sudor_vs_retragere A: sudor pe execuția E NECOMIS. B: retragerea execuției E → AȘTEAPTĂ. A COMMIT → B 23514 (are sudori activi).
#   c_retry_commit       A: sudor cu cheia K1 NECOMIS. B: aceeași cheie, aceeași cerere → AȘTEAPTĂ (PK). A COMMIT → B: ACELAȘI rând; un singur sudor.
#   c_retry_alta_cerere  A: poanson cu cheia K2 NECOMIS. B: aceeași cheie, alt cod → AȘTEAPTĂ. A COMMIT → B: CT409.
set -u
set -o pipefail

if [ "${CP_CLUSTER_DISPENSABIL:-}" != "da" ]; then
  echo "refuz: scriptul creeaza / sterge o baza si poate crea roluri la nivel de CLUSTER; ruleaza-l DOAR pe un cluster complet dispensabil, cu CP_CLUSTER_DISPENSABIL=da" >&2
  exit 2
fi
if [ $# -ne 1 ] || ! [[ "$1" =~ ^[a-z][a-z0-9_]{2,40}$ ]]; then echo "folosire: CP_CLUSTER_DISPENSABIL=da $0 <nume_baza_noua (a-z0-9_)>" >&2; exit 2; fi
BAZA="$1"
RADACINA="$(cd "$(dirname "$0")/../.." && pwd)"
MIG_A="$RADACINA/supabase/migrations/20270122a_ctc_carte_schelet.sql"
MIG_B="$RADACINA/supabase/migrations/20270123a_ctc_registru_documente.sql"
MIG_C="$RADACINA/supabase/migrations/20270126a_ctc_wps_sudori.sql"
REV_C="$RADACINA/supabase/revenire/20270126a_ctc_wps_sudori_ROLLBACK.sql"
SCH_A="$RADACINA/supabase/tests/20270122a_ctc_carte_schelet_schelet.sql"
SCH_B="$RADACINA/supabase/tests/20270123a_ctc_registru_documente_schelet.sql"
SCH_C="$RADACINA/supabase/tests/20270126a_ctc_wps_sudori_schelet.sql"
for f in "$MIG_A" "$MIG_B" "$MIG_C" "$REV_C" "$SCH_A" "$SCH_B" "$SCH_C"; do [ -r "$f" ] || { echo "lipseste $f" >&2; exit 2; }; done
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
ROL_ALTFEL="$("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' ' ORDER BY rolname), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') AND (rolsuper OR rolinherit OR rolcanlogin OR rolbypassrls IS DISTINCT FROM (rolname = 'service_role'))")" || exit 2
if [ -n "$ROL_ALTFEL" ]; then echo "refuz: rolurile existente $ROL_ALTFEL au alte atribute decat scheletul (superuser / INHERIT / LOGIN / BYPASSRLS); nu le ating" >&2; exit 2; fi

D="$(mktemp -d -t cp_s9a_XXXXXX)"
A_OUT="$D/A.stdout.log"; A_ERR="$D/A.stderr.log"; B_TOT="$D/B.toate.log"
: > "$A_ERR"; : > "$B_TOT"
BAZA_CREATA=0; A_DESCHIS=0; esec=0
B_PIDS=()
ROLURI_CREATE=()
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
U_ED=00000000-0000-4000-8000-0000000009f1; U_ED2=00000000-0000-4000-8000-0000000009f2
PA=901; TA=9101; CA=91; E1=9601; E2=9602; S1=99001; AUT=97001
K1=11111111-1111-4111-8111-111111111126; K2=22222222-2222-4222-8222-222222222226
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }
uuid() { python3 -c 'import uuid; print(uuid.uuid4())'; }
poanson_sql() { printf "SELECT (p).id FROM (SELECT public.fn_ctc_poanson_adauga('%s'::uuid, '%s', %s, NULL, DATE '%s', %s) AS p) x;" "$1" "$2" "$3" "$4" "$5"; }
# <cheie> <procedee> <executia citita> <versiunea citita> <motiv> (creare: NULL NULL NULL NULL)
executie_sql() { printf "SELECT (e).id || '|' || (e).versiune FROM (SELECT public.fn_ctc_executie_salveaza('%s'::uuid, %s, 0, DATE '2026-03-10', NULL, %s, NULL, NULL, NULL, %s, %s, %s) AS e) x;" "$1" "$S1" "$2" "$3" "$4" "$5"; }

# ── 0. rolurile (doar cele care lipsesc), baza, scheletele, schimbările S0a + S0b + S9a ──
echo "0. baza de unica folosinta: scheletele S0a + S0b + S9a, schimbarile S0a, S0b, S9a (fara garzile runnerului)"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' '), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')") "
for r in anon authenticated service_role; do
  case "$EXISTENTE" in *" $r "*) continue;; esac
  case "$r" in service_role) atr='NOLOGIN NOINHERIT BYPASSRLS';; *) atr='NOLOGIN NOINHERIT';; esac
  if "${PSM[@]}" -c "CREATE ROLE \"$r\" $atr" > /dev/null; then ROLURI_CREATE+=("$r"); else echo "refuz: CREATE ROLE $r a esuat" >&2; exit 2; fi
done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
if "${PSM[@]}" -c "CREATE DATABASE \"$BAZA\"" > /dev/null; then BAZA_CREATA=1; ok 0 "CREATE DATABASE $BAZA"; else echo "refuz: CREATE DATABASE $BAZA a esuat" >&2; exit 2; fi
python3 - "$SCH_A" "$SCH_B" "$SCH_C" "$MIG_A" "$MIG_B" "$MIG_C" "$REV_C" "$D" <<'PY'
import re, sys
sch_a, sch_b, sch_c, mig_a, mig_b, mig_c, rev_c, d = sys.argv[1:9]
citeste = lambda p: open(p, encoding='utf-8').read().replace('\r', '')
SA, SB, SC, MA, MB, MC, RC = map(citeste, (sch_a, sch_b, sch_c, mig_a, mig_b, mig_c, rev_c))
open(d + '/schelet.sql', 'w', encoding='utf-8').write(SA + '\n' + SB + '\n' + SC)
def sectiune(t, inc, sf, nume):
    if t.count(inc) != 1 or t.count(sf) != 1: sys.exit(nume + ': marcajele nu apar exact o data')
    return t[t.index(inc) + len(inc):t.index(sf) + 1]
ddl_a = sectiune(MA, '\nEND $stare$;\n', '\n-- ─── 13. Postcondi', '20270122a')
ddl_b = sectiune(MB, '\nEND $stare$;\n', '\n-- ─── 10. Postcondi', '20270123a')
ddl_c = sectiune(MC, '\nEND $pre$;\n', '\n-- ─── 10. Postcondi', '20270126a')
for ddl, nume in ((ddl_a, '20270122a'), (ddl_b, '20270123a'), (ddl_c, '20270126a')):
    for interzis in ('DO $pre$', 'DO $lock$', 'DO $stare$', 'DO $post$', "current_setting('gazpet.livrare_migrare'", "current_setting('gazpet.plafon_tranzactie'", 'ag_ina_'):
        if interzis in ddl: sys.exit(nume + ': sectiunea extrasa contine o garda a runnerului: ' + interzis)
for obligatoriu in ('CREATE FUNCTION public.fn_ctc_poanson_adauga(', 'CREATE FUNCTION public.fn_ctc_executie_salveaza(', 'pg_advisory_xact_lock(',
                    'CREATE TRIGGER trg_ctc_sudare_poanson_garda', 'CREATE UNIQUE INDEX ctc_sudura_executii_cheie_uq'):
    if obligatoriu not in ddl_c: sys.exit('sectiunea S9a extrasa nu contine: ' + obligatoriu)
# registrul S0b e doar CITIT de S9a, intr-un SINGUR loc (fn_ctc_semnatari_verifica). LISTA ALBA (review r2-r6: o lista de forme interzise nu se inchide):
# 1) O SINGURA trecere lexicala: comentariile (-- si /* */ imbricate) dispar; literalii '...' (si E'...') raman ca text (un EXECUTE '...' nu ascunde nimic),
#    dar un „--” / „/*” din ei nu mai e comentariu; identificatorii "..." se scot din ghilimele (cei cu alte caractere devin _ident_).
# 2) Numele registrului apare EXACT o data, in citirea cunoscuta; orice alta aparitie (ALTER, LOCK, ONLY (...), liste, *, GRANT, trigger, SQL dinamic ...) = refuz.
#    In plus: niciun U&"..." / identificator ciudat (numele s-ar putea scrie altfel) si niciun EXECUTE dinamic (doar EXECUTE FUNCTION / GRANT EXECUTE ON).
def lexical(s):
    out, i, n = [], 0, len(s)
    while i < n:
        if s.startswith('--', i):
            j = s.find('\n', i); i = n if j < 0 else j; continue
        if s.startswith('/*', i):
            adanc = 0
            while i < n:
                if s.startswith('/*', i): adanc += 1; i += 2
                elif s.startswith('*/', i):
                    adanc -= 1; i += 2
                    if adanc == 0: break
                else: i += 1
            out.append(' '); continue
        c = s[i]
        if c == "'":
            esc = i > 0 and s[i - 1] in 'eE' and (i < 2 or not (s[i - 2].isalnum() or s[i - 2] == '_'))
            inceput = i
            i += 1
            while i < n:
                if esc and s[i] == '\\': i += 2; continue
                if s[i] == "'":
                    if i + 1 < n and s[i + 1] == "'": i += 2; continue
                    i += 1; break
                i += 1
            out.append(s[inceput:i]); continue
        if c == '"':
            j, buf = i + 1, []
            while j < n:
                if s[j] == '"':
                    if j + 1 < n and s[j + 1] == '"': buf.append('"'); j += 2; continue
                    break
                buf.append(s[j]); j += 1
            ident = ''.join(buf)
            out.append(ident if re.fullmatch(r'\w+', ident) else '_ident_'); i = j + 1; continue
        out.append(c); i += 1
    return ''.join(out)
lex = lexical(ddl_c)
aparitii = re.findall(r'ctc_registru_semnaturi', lex, re.I)
citire = re.findall(r'\bFROM\s+public\.ctc_registru_semnaturi\s+g\s+WHERE\s+g\.carte_id\s*=\s*p_carte\b', lex)
# EXECUTE e permis DOAR in formele exacte ale DDL-ului: clauza trigger-ului „FOR EACH ROW|STATEMENT EXECUTE FUNCTION public.fn_x()” si „GRANT EXECUTE ON
# FUNCTION”; se scot intai acestea, iar orice EXECUTE ramas (SQL dinamic, si cu o variabila numita „function”) sau orice bloc DO = refuz (review r7)
fara_permise = re.sub(r'\bFOR\s+EACH\s+(ROW|STATEMENT)\s+EXECUTE\s+FUNCTION\s+public\.\w+\s*\(\s*\)', ' ', lex, flags=re.I)
fara_permise = re.sub(r'\bGRANT\s+EXECUTE\s+ON\s+FUNCTION\b', ' ', fara_permise, flags=re.I)
# Textul ascuns altfel = refuz (review r8): orice bloc DO (singurele DO permise: ON CONFLICT DO NOTHING / DO UPDATE), un corp de functie scris ca literal
# (AS '...' / AS E'...'), un literal E'...' cu escape-uri hex / octal / unicode (un cuvant scris \x45...), orice U&.
e_literali = re.findall(r"(?<![\w'])[eE]'((?:[^'\\]|\\.|'')*)'", lex)
if len(aparitii) != 1 or len(citire) != 1 or '_ident_' in lex or re.search(r'\bU&', lex, re.I) \
   or re.search(r'\bEXECUTE\b', fara_permise, re.I) or re.search(r'\bDO\b(?!\s+(NOTHING|UPDATE)\b)', lex, re.I) \
   or re.search(r"\bAS\s+(E|U&)?'", lex, re.I) or any(re.search(r'\\[0-7xXuU]', x) for x in e_literali):
    sys.exit('sectiunea S9a extrasa schimba registrul S0b (lista alba: o singura aparitie, citirea din fn_ctc_semnatari_verifica; %d aparitii)' % len(aparitii))
if 'FROM public.ctc_registru_semnaturi g' not in ddl_c: sys.exit('sectiunea S9a extrasa nu contine citirea registrului S0b (fn_ctc_semnatari_verifica)')
if RC.count('\nLOCK TABLE ') != 1: sys.exit('revenirea: LOCK TABLE nu apare exact o data')
rev = RC[RC.index('\nLOCK TABLE ') + 1:]
if 'DO $pre$' in rev or 'DROP TABLE public.ctc_sudura_executii;' not in rev: sys.exit('revenirea extrasa: forma neasteptata')
open(d + '/ddl_a.sql', 'w', encoding='utf-8').write(ddl_a)
open(d + '/ddl_b.sql', 'w', encoding='utf-8').write(ddl_b)
open(d + '/ddl_c.sql', 'w', encoding='utf-8').write(ddl_c)
open(d + '/rev_c.sql', 'w', encoding='utf-8').write(rev)
print('     extras: schelete, S0a %d, S0b %d, S9a %d, revenirea S9a %d caractere' % (len(ddl_a), len(ddl_b), len(ddl_c), len(rev)))
PY
ok $? "SQL-ul extras (scheletele, schimbarile, revenirea)"
[ "$esec" = 0 ] || exit 1
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/schelet.sql" > /dev/null; ok $? "scheletele"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_a.sql" > /dev/null; ok $? "schimbarea S0a 20270122a (o tranzactie)"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_b.sql" > /dev/null; ok $? "schimbarea S0b 20270123a (o tranzactie)"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_c.sql" > /dev/null; ok $? "schimbarea S9a 20270126a (o tranzactie)"
NUMAR_S9A="SELECT (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('ctc_proceduri_sudare', 'ctc_wps_wpqr', 'ctc_poansoane', 'ctc_autorizatii_domeniu', 'ctc_sudura_executii', 'ctc_sudura_sudori', 'ctc_sudare_intentii', 'ctc_sudare_istoric')) || '|' || (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND (tgname LIKE 'trg\_ctc\_sudare%' OR tgname LIKE 'trg\_ctc\_semnatari%'))"
astept '8|27' "$(q "$NUMAR_S9A")" "obiectele S9a: 8 tabele | 27 trigger-e"
[ "$esec" = 0 ] || exit 1

# ── fixturile (ca postgres): doi editori CTC, un proiect cu un tronson, o carte, doi angajati, o sudura canonica, o autorizatie de sudor ──
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<SQL > /dev/null
INSERT INTO auth.users (id) VALUES ('$U_ED'), ('$U_ED2');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc) VALUES ('$U_ED', 'EDITOR A', 'manager_santier', false, true), ('$U_ED2', 'EDITOR B', 'manager_santier', false, true);
INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true) ON CONFLICT (key) DO NOTHING;
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$U_ED', 'ctc', 'editor'), ('$U_ED2', 'ctc', 'editor');
INSERT INTO public.employees (id, name) OVERRIDING SYSTEM VALUE VALUES ($E1, 'SUDOR A'), ($E2, 'SUDOR B');
INSERT INTO public.executie_proiecte (id, cod_intern, nume) OVERRIDING SYSTEM VALUE VALUES ($PA, 'TEST-S9A-A', 'Proiect A');
INSERT INTO public.executie_tronsoane (id, proiect_id, cod) OVERRIDING SYSTEM VALUE VALUES ($TA, $PA, 'T1');
INSERT INTO public.ctc_carti (id, proiect_id, denumire_obiectiv) OVERRIDING SYSTEM VALUE VALUES ($CA, $PA, 'Cartea A');
INSERT INTO public.izo_suduri (id, proiect_id, tronson_id, nr, tip_sudura, stare, poanson, sursa) OVERRIDING SYSTEM VALUE VALUES ($S1, $PA, $TA, 1, 'linie', 'aprobata', 'PC1', 'dosar');
INSERT INTO public.hr_autorizatii_tipuri (id, denumire, categorie) OVERRIDING SYSTEM VALUE VALUES (1, 'Sudor', 'sudura');
INSERT INTO public.hr_autorizatii (id, tip_id, employee_id, numar_autorizatie, data_emitere, data_expirare) OVERRIDING SYSTEM VALUE VALUES ($AUT, 1, $E1, 'A-1', DATE '2025-01-01', DATE '2027-01-01');
SQL
ok $? "fixturile"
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
# observatorul: <n> sesiuni cp_B_* asteapta pe un lock si cel putin una e blocata CHIAR de A
bariera() {
  local n="${1:-1}" r
  r="$(psql -X -q -w -d "$BAZA" -tAc "DO \$o\$ DECLARE i int := 0; BEGIN LOOP PERFORM pg_stat_clear_snapshot(); EXIT WHEN (SELECT count(*) FROM pg_stat_activity b WHERE b.datname = current_database() AND b.application_name LIKE 'cp\_B\_%' AND b.wait_event_type = 'Lock') = $n AND EXISTS (SELECT 1 FROM pg_stat_activity b WHERE b.application_name LIKE 'cp\_B\_%' AND b.wait_event_type = 'Lock' AND EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.application_name = 'cp_A' AND a.pid = ANY (pg_blocking_pids(b.pid)))); i := i + 1; IF i > 1500 THEN RAISE EXCEPTION 'cp_B_* nu asteapta (% pe Lock) pe un lock tinut de cp_A (30 s)', $n; END IF; PERFORM pg_sleep(0.02); END LOOP; END \$o\$; SELECT 'BARIERA_OK';" 2>&1)"
  astept BARIERA_OK "$r" "observatorul: $n sesiuni B asteapta pe Lock, blocate de A (pg_blocking_pids)"
}

# ── c_revenire_rollback ──
echo "c_revenire_rollback: A ruleaza revenirea S9a NECOMISA; B adauga un poanson → asteapta; A ROLLBACK → B 00000, obiectele S9a intacte"
{
  deschideA
  pasA R1a "BEGIN;" "SELECT set_config('gazpet.livrare_migrare', '20270126a_ctc_wps_sudori_ROLLBACK:' || txid_current(), true);" "\\i $D/rev_c.sql"
  astept 00000 "$A_STARE" "A: revenirea S9a executata, NECOMISA (obiectele sterse in tranzactia lui A)"
  pornesteB r1 "$(ca $U_ED2)" "$(poanson_sql "$(uuid)" PR1 $E1 2025-01-01 NULL)"
  bariera 1
  pasA R1b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  asteaptaBtoate; rezB r1; astept 00000 "$B_STARE" "B: poansonul dupa ROLLBACK-ul revenirii → trece"
  inchideA
  astept '8|27' "$(q "$NUMAR_S9A")" "obiectele S9a intacte: 8 tabele | 27 trigger-e"
}

# ── c_revenire_nowait ──
echo "c_revenire_nowait: A adauga un poanson NECOMIS; B ruleaza revenirea → 55P03 imediat (LOCK NOWAIT), nimic schimbat"
{
  deschideA
  pasA R2a "BEGIN;" "$(ca $U_ED)" "$(poanson_sql "$(uuid)" PR2 $E1 2025-01-01 NULL)"; astept 00000 "$A_STARE" "A: poansonul NECOMIS"
  printf '%s\n' "BEGIN;" "SELECT set_config('gazpet.livrare_migrare', '20270126a_ctc_wps_sudori_ROLLBACK:' || txid_current(), true);" "\\i $D/rev_c.sql" "\\echo B_REZ :SQLSTATE" "ROLLBACK;" > "$D/B_rev.sql"
  T0=$(date +%s%N)
  PGAPPNAME=cp_B_rev psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tA -f "$D/B_rev.sql" > "$D/B_rev.log" 2>&1
  T1=$(date +%s%N)
  { echo "── B_rev ──"; cat "$D/B_rev.log"; } >> "$B_TOT"
  contine 'could not obtain lock' "$(cat "$D/B_rev.log")" "B: revenirea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( (T1 - T0) / 1000000 < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s (nu asteapta poansonul)"
  pasA R2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  inchideA
  astept '8|27' "$(q "$NUMAR_S9A")" "obiectele S9a intacte dupa revenirea refuzata"
}

# ── c_poanson_suprapus ──
echo "c_poanson_suprapus: A PC1 (angajatul 1, de la 2025-01-01) NECOMIS; B PC1 (angajatul 2, de la 2026-01-01) → asteapta; A COMMIT → B 23505"
{
  deschideA
  pasA P1a "BEGIN;" "$(ca $U_ED)" "$(poanson_sql "$(uuid)" PC1 $E1 2025-01-01 NULL)"; astept 00000 "$A_STARE" "A: PC1 NECOMIS (lock-ul consultativ al codului)"
  pornesteB p1 "$(ca $U_ED2)" "$(poanson_sql "$(uuid)" PC1 $E2 2026-01-01 NULL)"
  bariera 1
  pasA P1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB p1; astept 23505 "$B_STARE" "B: suprapunerea vazuta dupa commit-ul lui A → 23505"
  contine 'are deja un titular' "$B_MSG" "B: mesajul exact"
  inchideA
  astept "1|$E1" "$(q "SELECT count(*) || '|' || max(employee_id) FROM public.ctc_poansoane WHERE cod = 'PC1' AND stare = 'activa'")" "un singur titular PC1 (angajatul 1)"
}

# ── c_poanson_disjunct ──
echo "c_poanson_disjunct: A PC2 [2025-01-01, 2025-12-31] NECOMIS; B PC2 de la 2026-01-01 → asteapta; A COMMIT → B 00000"
{
  deschideA
  pasA P2a "BEGIN;" "$(ca $U_ED)" "$(poanson_sql "$(uuid)" PC2 $E1 2025-01-01 "DATE '2025-12-31'")"; astept 00000 "$A_STARE" "A: PC2 [2025] NECOMIS"
  pornesteB p2 "$(ca $U_ED2)" "$(poanson_sql "$(uuid)" PC2 $E2 2026-01-01 NULL)"
  bariera 1
  pasA P2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB p2; astept 00000 "$B_STARE" "B: perioada disjuncta → trece"
  inchideA
  astept "2|$E1,$E2" "$(q "SELECT count(*) || '|' || string_agg(employee_id::text, ',' ORDER BY de_la) FROM public.ctc_poansoane WHERE cod = 'PC2' AND stare = 'activa'")" "doi titulari PC2, pe perioade disjuncte"
}

# ── c_executie_dubla ──
echo "c_executie_dubla: A creeaza executia initiala NECOMISA; B aceeasi executie, alta cheie → asteapta; A COMMIT → B 40001"
{
  deschideA
  pasA X1a "BEGIN;" "$(ca $U_ED)" "$(executie_sql "$(uuid)" NULL NULL NULL NULL)"; astept 00000 "$A_STARE" "A: executia initiala NECOMISA (lock-ul consultativ al sudurii)"
  pornesteB x1 "$(ca $U_ED2)" "$(executie_sql "$(uuid)" NULL NULL NULL NULL)"
  bariera 1
  pasA X1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB x1; astept 40001 "$B_STARE" "B: executia exista deja (CAS: versiunea vie 1, ceruta NULL) → 40001"
  inchideA
  astept '1|1' "$(q "SELECT count(*) || '|' || max(versiune) FROM public.ctc_sudura_executii WHERE sudura_id = $S1 AND remediere = 0 AND stare = 'activa'")" "o singura executie vie, versiunea 1"
}

# ── c_executie_cas ──
echo "c_executie_cas: A corecteaza v1 → v2 NECOMIS; B corecteaza tot v1 → asteapta; A COMMIT → B 40001; un rand de istoric"
{
  X_ID="$(q "SELECT id FROM public.ctc_sudura_executii WHERE sudura_id = $S1 AND remediere = 0 AND stare = 'activa'")"
  deschideA
  pasA X2a "BEGIN;" "$(ca $U_ED)" "$(executie_sql "$(uuid)" "ARRAY['135']" "$X_ID" 1 "'corectura A'")"; astept 00000 "$A_STARE" "A: corectura NECOMISA"
  pornesteB x2 "$(ca $U_ED2)" "$(executie_sql "$(uuid)" "ARRAY['141']" "$X_ID" 1 "'corectura B'")"
  bariera 1
  pasA X2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB x2; astept 40001 "$B_STARE" "B: versiunea citita (1) nu mai e cea vie → 40001"
  inchideA
  astept '2|{135}|1' "$(q "SELECT e.versiune || '|' || e.procedee_ctc::text || '|' || (SELECT count(*) FROM public.ctc_sudare_istoric h WHERE h.tabel = 'ctc_sudura_executii' AND h.rand_id = e.id) FROM public.ctc_sudura_executii e WHERE e.sudura_id = $S1 AND e.remediere = 0 AND e.stare = 'activa'")" "versiunea 2 (corectura lui A), un rand de istoric"
}

# ── c_domeniu_cas ──
echo "c_domeniu_cas: A confirma domeniul (v1) NECOMIS; B tot prima confirmare → asteapta; A COMMIT → B 40001"
{
  deschideA
  pasA D1a "BEGIN;" "$(ca $U_ED)" "SELECT (public.fn_ctc_domeniu_confirma(gen_random_uuid(), $AUT, ARRAY['135'], 3, 30, 100, 1000, NULL, NULL, NULL)).versiune;"; astept 00000 "$A_STARE" "A: confirmarea v1 NECOMISA"
  pornesteB d1 "$(ca $U_ED2)" "SELECT (public.fn_ctc_domeniu_confirma(gen_random_uuid(), $AUT, ARRAY['111'], 3, 30, 100, 1000, NULL, NULL, NULL)).versiune;"
  bariera 1
  pasA D1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB d1; astept 40001 "$B_STARE" "B: domeniul s-a schimbat intre timp → 40001"
  inchideA
  astept '1|{135}' "$(q "SELECT count(*) || '|' || max(procedee::text) FROM public.ctc_autorizatii_domeniu WHERE autorizatie_id = $AUT AND stare = 'activa'")" "o singura versiune vie (a lui A)"
}

# ── c_sudor_vs_retragere ──
echo "c_sudor_vs_retragere: A pune un sudor pe executie NECOMIS; B retrage executia → asteapta; A COMMIT → B 23514"
{
  EX="$(q "SELECT id FROM public.ctc_sudura_executii WHERE sudura_id = $S1 AND remediere = 0 AND stare = 'activa'")"
  deschideA
  pasA S1a "BEGIN;" "$(ca $U_ED)" "SELECT (public.fn_ctc_sudor_adauga(gen_random_uuid(), $EX, $E2, NULL, NULL, NULL)).id;"; astept 00000 "$A_STARE" "A: sudorul NECOMIS (executia FOR UPDATE)"
  pornesteB s1 "$(ca $U_ED2)" "SELECT (public.fn_ctc_executie_retrage(gen_random_uuid(), $EX, 'retragere concurenta')).stare;"
  bariera 1
  pasA S1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB s1; astept 23514 "$B_STARE" "B: executia are sudori activi → 23514"
  inchideA
  astept 'activa|1' "$(q "SELECT e.stare || '|' || (SELECT count(*) FROM public.ctc_sudura_sudori z WHERE z.executie_id = e.id AND z.stare = 'activa') FROM public.ctc_sudura_executii e WHERE e.id = $EX")" "executia ramane activa, cu sudorul lui A"
}

# ── c_retry_commit ──
echo "c_retry_commit: A pune sudorul 1 cu cheia K1 NECOMIS; B aceeasi cheie si cerere → asteapta; A COMMIT → B acelasi rand"
{
  EX="$(q "SELECT id FROM public.ctc_sudura_executii WHERE sudura_id = $S1 AND remediere = 0 AND stare = 'activa'")"
  SQ="SELECT (public.fn_ctc_sudor_adauga('$K1'::uuid, $EX, $E1, NULL, $AUT, NULL)).id;"
  deschideA
  pasA K1a "BEGIN;" "$(ca $U_ED2)" "$SQ"; astept 00000 "$A_STARE" "A: cheia K1, NECOMIS"
  pornesteB k1 "$(ca $U_ED2)" "$SQ"
  bariera 1
  pasA K1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB k1; astept 00000 "$B_STARE" "B: retry cu aceeasi cheie → trece"
  inchideA
  astept "$(q "SELECT rezultat_id FROM public.ctc_sudare_intentii WHERE cheie = '$K1'")" "$B_REZULTAT" "B: ACELASI sudor ca A"
  astept '1' "$(q "SELECT count(*) FROM public.ctc_sudura_sudori WHERE executie_id = $EX AND employee_id = $E1 AND stare = 'activa'")" "un singur sudor 1 pe executie"
}

# ── c_retry_alta_cerere ──
echo "c_retry_alta_cerere: A poanson cu cheia K2 NECOMIS; B aceeasi cheie, alt cod → asteapta; A COMMIT → B CT409"
{
  deschideA
  pasA K2a "BEGIN;" "$(ca $U_ED2)" "$(poanson_sql $K2 PC3 $E1 2025-01-01 NULL)"; astept 00000 "$A_STARE" "A: cheia K2, NECOMIS"
  pornesteB k2 "$(ca $U_ED2)" "$(poanson_sql $K2 PC4 $E1 2025-01-01 NULL)"
  bariera 1
  pasA K2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB k2; astept CT409 "$B_STARE" "B: cheia folosita pentru alta cerere → CT409"
  contine 'folosită pentru altă cerere' "$B_MSG" "B: mesajul exact"
  inchideA
  astept '1|0' "$(q "SELECT (SELECT count(*) FROM public.ctc_poansoane WHERE cod = 'PC3') || '|' || (SELECT count(*) FROM public.ctc_poansoane WHERE cod = 'PC4')")" "doar poansonul lui A"
}

if [ "$esec" = 0 ]; then echo "TOTUL OK"; else echo "ESEC: $esec asteptari nu se tin"; fi
