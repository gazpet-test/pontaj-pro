#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270131a (CTC S4a: catalogul PVLA, textele, regulile, PCCVI pe coloane): sesiuni psql REALE, cu barieră explicită, pe un
# cluster PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta: aici a doua operație vine cât prima e încă necomisă și
# ține lock-urile (SHARE ROW EXCLUSIVE-ul migrării pe ctc_carti / ctc_profil_versiuni / ctc_pccvi_randuri, ACCESS EXCLUSIVE-ul revenirii, rândul cărții
# FOR UPDATE în RPC-uri, cheia de intenție necomisă de sub PK).
# Tiparul: supabase/tests/20270130a_ctc_subtraversari_tcf_planse_concurenta.sh (coproc + \warn + observator pe pg_stat_activity / pg_blocking_pids, fără sleep orb).
#
# CE ATINGE (exact):
#   * BAZA: creează <nume_baza_noua> (refuză dacă există) și o ȘTERGE la final (DROP DATABASE … WITH (FORCE)), inclusiv la întrerupere (trap).
#   * ROLURI la nivel de CLUSTER: anon, authenticated (NOLOGIN NOINHERIT), service_role (NOLOGIN NOINHERIT BYPASSRLS) — create DOAR dacă lipsesc și ȘTERSE la
#     final doar cele create aici → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da (NU pe clona de producție).
#   * FIȘIERE: un folder temporar (mktemp -d) cu SQL-ul extras și jurnalele; șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice.
# CE APLICĂ: scheletele S0a + S0b + S9a + schimbările migrărilor S0a / S0b (de după „END $stare$;”), S9a, S6 și S6+ (de după „END $pre$;”) până la
#   postcondiții, extrase EXACT, FĂRĂ gărzile runnerului; apoi 20270130b (LOCK-ul static + secțiunea „2. Corpurile noi”, ca proba ei de concurență). 20270131a: partea de lock + citirea datelor din $pre$ (de la „-- L01 / L06 / L14: lock-ul” până la
#   „END $pre$;”, într-un DO propriu, cu lock_timeout 100ms ca $pre$) + schimbările până la postcondiții. Revenirea 20270131a: de la primul „LOCK TABLE”
#   până la final, cu marcajul runnerului pus de probă. Aplicarea completă prin runner e pasul SEPARAT al coordonatorului.
#
# CUM SE RULEAZĂ (coordonatorul; cere bash ≥ 4 (coproc), psql ≥ 13, python3, conectare ca superuser `postgres`):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres bash supabase/tests/20270131a_ctc_pvla_catalog_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (linia `TOTUL OK`) ȘI curățenia a reușit; 1 = o așteptare nu se ține (`ESEC: …`) sau o curățenie a eșuat;
#   2 = refuz / folosire greșită. Verdictul unui wrapper = exit 0 + `grep -qx 'TOTUL OK'` + nicio linie `  NU `.
#
# SCENARII (așteptările scrise de mână din docs/ctc/S4_PVLA.md §2.1–§2.3 + antetul migrării):
#   c_mig_nowait       A: un rând PCCVI (RPC S0a) NECOMIS (ROW EXCLUSIVE pe ctc_pccvi_randuri). B: migrarea → 55P03 IMEDIAT (LOCK … NOWAIT), nimic schimbat.
#   c_mig_vs_rand      A: migrarea NECOMISĂ (SHARE ROW EXCLUSIVE). B: un rând PCCVI nou (RPC S0a) → AȘTEAPTĂ. A COMMIT → B 00000; amprenta cărții = cea cu corpul nou.
#   c_rev_nowait       A: regulile cărții (RPC S4a) NECOMISE. B: revenirea → 55P03 IMEDIAT, nimic schimbat. A ROLLBACK.
#   c_rev_rollback     A: revenirea NECOMISĂ (ACCESS EXCLUSIVE). B: regulile cărții → AȘTEAPTĂ. A ROLLBACK → B 00000 (v1); 20270131a intactă.
#   c_reguli_cas       A: regulile v1 → v2 NECOMISE. B: alte reguli tot pe v1 → AȘTEAPTĂ (rândul cărții). A COMMIT → B 40001; v2 = a lui A.
#   c_retry_cheie      A: text propus cu cheia K1 NECOMIS. B: aceeași cheie, aceeași cerere (alb diferit) → AȘTEAPTĂ. A COMMIT → B ACELAȘI rând; un singur text.
#   c_cheie_alta       A: reguli cu cheia K2 NECOMISE. B: aceeași cheie, alt motiv → AȘTEAPTĂ. A COMMIT → B CT409.
#   c_text_cas         A: RTE confirmă textul (propus → aprobat_ctc_rte) NECOMIS. B: CTC îl respinge cu starea citită „propus” → AȘTEAPTĂ. A COMMIT → B 40001.
#   c_coloane_confirma A: coloanele unui rând PCCVI NECOMISE. B: confirmarea PCCVI (S0a) a cărții → AȘTEAPTĂ (rândul cărții). A COMMIT → B 00000; vederea =
#                      „confirmat” (amprenta confirmării include coloanele lui A).
#   c_acces_retras     A: rândul cărții FOR UPDATE. B (nerestrâns): reguli noi → trece de verificarea timpurie a proiectului, AȘTEAPTĂ. A restrânge contul B
#                      la alt proiect + COMMIT → B 42501 (reverificarea de după lock), nimic scris (nici regulile, nici cheia).
#   c_retry_drept      Ca c_retry_acces, dar C coboară contul la viewer CTC (rămâne nerestrâns pe proiecte) → B 42501, mesajul exact, niciun rând întors.
#   c_retry_acces      A: reguli cu cheia K3 NECOMISE. B: același cont, aceeași cheie și cerere → AȘTEAPTĂ CHEIA (transactionid). C: contul restrâns la alt
#                      proiect + COMMIT. A COMMIT → B 42501 cu mesajul exact, niciun rând întors (reverificarea de după revendicarea cheii); regulile lui A rămân.
#   c_cheie_retras     (review r10 P1) A: reguli cu cheia K5 NECOMISE. B: același cont, aceeași cheie, ALTĂ cerere → AȘTEAPTĂ CHEIA. C: contul restrâns la alt
#                      proiect + COMMIT. A COMMIT → B 42501 cu mesajul GENERIC (handlerul încadrării), nu CT409; nimic despre cheie. Martorul = c_cheie_alta.
#   c_stare_retras     (review r10 P1) A: rândurile regulilor FOR UPDATE (rândul cărții liber). B: reguli cu versiunea citită veche → trece de cheie, de
#                      lock-ul cărții și de reverificarea de după el, AȘTEAPTĂ rândurile regulilor. Martor: A COMMIT → B 40001 („activă acum: vN”). Cu
#                      retragere (C restrânge contul B + COMMIT cât B așteaptă): B 42501 generic, nimic despre versiune, nimic scris (nici cheia).
#   (FINAL — accesul retras după toate lock-urile, înaintea rezultatului — nu are punct de așteptare pentru două sesiuni: îl probează dry-run-ul, t_in_timpul.)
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
MIG_D="$RADACINA/supabase/migrations/20270129a_ctc_subtraversari.sql"
MIG_E="$RADACINA/supabase/migrations/20270130a_ctc_subtraversari_tcf_planse.sql"
MIG_G="$RADACINA/supabase/migrations/20270130b_ctc_acces_proiect_carte.sql"
MIG_F="$RADACINA/supabase/migrations/20270131a_ctc_pvla_catalog.sql"
REV_F="$RADACINA/supabase/revenire/20270131a_ctc_pvla_catalog_ROLLBACK.sql"
SCH_A="$RADACINA/supabase/tests/20270122a_ctc_carte_schelet_schelet.sql"
SCH_B="$RADACINA/supabase/tests/20270123a_ctc_registru_documente_schelet.sql"
SCH_C="$RADACINA/supabase/tests/20270126a_ctc_wps_sudori_schelet.sql"
for f in "$MIG_A" "$MIG_B" "$MIG_C" "$MIG_D" "$MIG_E" "$MIG_G" "$MIG_F" "$REV_F" "$SCH_A" "$SCH_B" "$SCH_C"; do [ -r "$f" ] || { echo "lipseste $f" >&2; exit 2; }; done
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

D="$(mktemp -d -t cp_s4a_XXXXXX)"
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
# ED = editor CTC + responsabil CTC (angajatul 9101); RT = viewer CTC + RTE pe proiect (angajatul 9102)
U_ED=00000000-0000-4000-8000-0000000008f1; U_ED2=00000000-0000-4000-8000-0000000008f2; U_RT=00000000-0000-4000-8000-0000000008f3
PA=931; CA=131; E_CTC=9101; E_RTE=9102
K1=11111111-1111-4111-8111-111111111131; K2=22222222-2222-4222-8222-222222222231
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }
uuid() { python3 -c 'import uuid; print(uuid.uuid4())'; }
# regulile: <cheie> <versiune citita|NULL> <pat_cerut> <motiv>
reguli_sql() { printf "SELECT (r).id || '|' || (r).versiune FROM (SELECT public.fn_ctc_pvla_reguli_noua('%s'::uuid, %s, %s, '{\"montaj_echivalat_lansare\": \"permis_pana_la\", \"montaj_echivalat_pana_la\": \"2026-01-31\", \"pat_cerut\": \"%s\", \"restante_ciorne\": \"erp\", \"toleranta_lungime_pct\": \"necunoscut\", \"anunt_10_zile\": \"verificat\", \"serie_pvla\": \"continua_serie_istorica\"}'::jsonb, '%s') AS r) x;" "$1" "$CA" "$2" "$3" "$4"; }
# textul propus: <cheie> <titlu>
text_sql() { printf "SELECT (t).id || '|' || (t).versiune FROM (SELECT public.fn_ctc_pvla_text_propune('%s'::uuid, %s, 'fir_curent', 'LANSARE', 'conducta', '%s', 'Lansarea s-a realizat.', 'astuparea santului', 'propunere') AS t) x;" "$1" "$CA" "$2"; }
SETARI="'{\"plansa_pvla\": \"plansa_unitatii\", \"forma_tabel_sudura\": \"grupat_pe_echipe\", \"locul_probelor\": \"intercalate\", \"cuplari_dupa_proba_finala\": \"da\", \"inchidere_dupa_proba_finala\": \"da\", \"locul_etalonarilor\": \"langa_proba\", \"isc_pe_fd\": \"dupa_program_avizat\", \"informare_autoritati\": \"ceruta\", \"pachet_proba\": \"cerut\", \"pachet_lansare\": \"cerut\", \"numerotare\": {\"pvrc\": \"serie_comuna_proiect_volum\", \"pvla\": \"serie_comuna_proiect_volum\", \"pv_proba\": \"serie_comuna_proiect_volum\", \"fd_proba\": \"registrul_constructorului\", \"pvv\": \"fara_numar\", \"tabel_sudura\": \"numerotare_proprie\", \"buletin_vt\": \"numerotare_proprie\", \"decizie\": \"dezactivat\"}, \"volume\": [\"conducta\"]}'::jsonb"
PROFIL="(SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1)"
# starea 20270131a: tabelele S4a | funcțiile S4a
STARE_31="SELECT (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND (relname LIKE 'ctc\\_pvla%' OR relname IN ('ctc_pccvi_coloane', 'ctc_pccvi_model')) AND relkind = 'r') || '|' || (SELECT count(*) FROM pg_proc WHERE proname LIKE 'fn\\_ctc\\_pvla%' OR proname LIKE 'fn\\_ctc\\_pccvi\\_coloane%')"

# ── 0. rolurile (doar cele care lipsesc), baza, scheletele, schimbările S0a + S0b + S9a + S6 + S6+ ──
echo "0. baza de unica folosinta: scheletele S0a + S0b + S9a, schimbarile S0a, S0b, S9a, S6, S6+ (fara garzile runnerului); 20270131a extrasa pentru scenarii"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' '), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')") "
for r in anon authenticated service_role; do
  case "$EXISTENTE" in *" $r "*) continue;; esac
  case "$r" in service_role) atr='NOLOGIN NOINHERIT BYPASSRLS';; *) atr='NOLOGIN NOINHERIT';; esac
  if "${PSM[@]}" -c "CREATE ROLE \"$r\" $atr" > /dev/null; then ROLURI_CREATE+=("$r"); else echo "refuz: CREATE ROLE $r a esuat" >&2; exit 2; fi
done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
if "${PSM[@]}" -c "CREATE DATABASE \"$BAZA\"" > /dev/null; then BAZA_CREATA=1; ok 0 "CREATE DATABASE $BAZA"; else echo "refuz: CREATE DATABASE $BAZA a esuat" >&2; exit 2; fi
python3 - "$SCH_A" "$SCH_B" "$SCH_C" "$MIG_A" "$MIG_B" "$MIG_C" "$MIG_D" "$MIG_E" "$MIG_F" "$REV_F" "$D" "$MIG_G" <<'PY'
import sys
sch_a, sch_b, sch_c, mig_a, mig_b, mig_c, mig_d, mig_e, mig_f, rev_f, d, mig_g = sys.argv[1:13]
citeste = lambda p: open(p, encoding='utf-8').read().replace('\r', '')
SA, SB, SC, MA, MB, MC, MD, ME, MF, RF, MG = map(citeste, (sch_a, sch_b, sch_c, mig_a, mig_b, mig_c, mig_d, mig_e, mig_f, rev_f, mig_g))
open(d + '/schelet.sql', 'w', encoding='utf-8').write(SA + '\n' + SB + '\n' + SC)
def sectiune(t, inc, sf, nume):
    if t.count(inc) != 1 or t.count(sf) != 1: sys.exit(nume + ': marcajele nu apar exact o data')
    i = t.index(inc) + len(inc)
    # marcajul de inceput care e doar prefixul unui rand de titlu („-- ─── 2. Corpurile noi (generate): …”) → sectiunea incepe
    # DUPA tot randul (altfel restul titlului, fara „--”, ajunge in SQL: eroare de sintaxa la aplicarea pe clusterul probei)
    if not inc.endswith('\n'): i = t.index('\n', i) + 1
    if t.index(sf) < i: sys.exit(nume + ': sfarsitul sectiunii e inaintea inceputului')
    return t[i:t.index(sf) + 1]
ddl_a = sectiune(MA, '\nEND $stare$;\n', '\n-- ─── 13. Postcondi', '20270122a')
ddl_b = sectiune(MB, '\nEND $stare$;\n', '\n-- ─── 10. Postcondi', '20270123a')
ddl_c = sectiune(MC, '\nEND $pre$;\n', '\n-- ─── 10. Postcondi', '20270126a')
ddl_d = sectiune(MD, '\nEND $pre$;\n', '\n-- ─── 8. Postcondi', '20270129a')
ddl_e = sectiune(ME, '\nEND $pre$;\n', '\n-- ─── 5. Postcondi', '20270130a')
ddl_f = sectiune(MF, '\nEND $pre$;\n', '\n-- ─── 10. Postcondi', '20270131a')
# 20270130b: LOCK-ul static + corpurile noi (aceeași extragere ca supabase/tests/20270130b_ctc_acces_proiect_carte_concurenta.sh)
LOCK_G = 'LOCK TABLE public.ctc_carti IN SHARE ROW EXCLUSIVE MODE NOWAIT;'
if MG.count('\n' + LOCK_G + '\n') != 1: sys.exit('20270130b: LOCK-ul static nu apare exact o data')
ddl_g = "SET LOCAL lock_timeout = '100ms';\n" + LOCK_G + '\n' + sectiune(MG, '\n-- ─── 2. Corpurile noi', '\n-- ─── 3. Postcondi', '20270130b')
if ddl_g.count('CREATE OR REPLACE FUNCTION public.') != 15: sys.exit('20270130b extrasa: astepta 15 functii')
# lock-ul + citirea datelor din $pre$-ul 20270131a, EXACT, într-un DO propriu (aceleași setări ca $pre$: lock_timeout 100ms, search_path)
INC_LOCK = '  -- L01 / L06 / L14: lock-ul'
if MF.count(INC_LOCK) != 1: sys.exit('20270131a: marcajul lock-ului nu apare exact o data')
lock_f = MF[MF.index(INC_LOCK):MF.index('\nEND $pre$;\n') + 1]
for obligatoriu in ('LOCK TABLE public.ctc_carti, public.ctc_profil_versiuni, public.ctc_pccvi_randuri IN SHARE ROW EXCLUSIVE MODE NOWAIT;', "set_config('gazpet.s4a_pccvi'"):
    if obligatoriu not in lock_f: sys.exit('lock-ul extras nu contine: ' + obligatoriu)
lock_f = ("DO $lock$\nBEGIN\n  PERFORM set_config('lock_timeout', '100ms', true);\n  PERFORM set_config('search_path', 'public, pg_temp', true);\n" + lock_f + "END $lock$;\n")
for ddl, nume in ((ddl_a, '20270122a'), (ddl_b, '20270123a'), (ddl_c, '20270126a'), (ddl_d, '20270129a'), (ddl_e, '20270130a'), (ddl_g, '20270130b'), (ddl_f, '20270131a'), (lock_f, '20270131a lock')):
    for interzis in ('DO $pre$', 'DO $stare$', 'DO $post$', "current_setting('gazpet.livrare_migrare'", "current_setting('gazpet.plafon_tranzactie'", 'ag_ina_'):
        if interzis in ddl: sys.exit(nume + ': sectiunea extrasa contine o garda a runnerului: ' + interzis)
for obligatoriu in ('CREATE TABLE public.ctc_pvla_texte', 'CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_amprenta(', 'INSERT INTO public.ctc_pccvi_model'):
    if obligatoriu not in ddl_f: sys.exit('sectiunea 20270131a extrasa nu contine: ' + obligatoriu)
if RF.count('\nLOCK TABLE ') != 2: sys.exit('revenirea: LOCK TABLE nu apare exact de doua ori')
rev = RF[RF.index('\nLOCK TABLE ') + 1:]
if 'DO $pre$' in rev or 'DROP TABLE public.ctc_pvla_texte;' not in rev: sys.exit('revenirea extrasa: forma neasteptata')
for nume, text in (('ddl_a', ddl_a), ('ddl_b', ddl_b), ('ddl_c', ddl_c), ('ddl_d', ddl_d), ('ddl_e', ddl_e), ('ddl_g', ddl_g), ('mig_f', lock_f + ddl_f), ('rev_f', rev)):
    open(d + '/' + nume + '.sql', 'w', encoding='utf-8').write(text)
print('     extras: schelete, S0a %d, S0b %d, S9a %d, S6 %d, S6+ %d, 20270130b %d, S4a %d (lock %d), revenirea S4a %d caractere' % (len(ddl_a), len(ddl_b), len(ddl_c), len(ddl_d), len(ddl_e), len(ddl_g), len(ddl_f), len(lock_f), len(rev)))
PY
ok $? "SQL-ul extras (scheletele, schimbarile, 20270131a cu lock-ul, revenirea)"
[ "$esec" = 0 ] || exit 1
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/schelet.sql" > /dev/null; ok $? "scheletele"
for x in a b c d e g; do psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_$x.sql" > /dev/null; ok $? "schimbarea ddl_$x (o tranzactie)"; done
astept '0|0' "$(q "$STARE_31")" "starea de pornire = 20270130a + 20270130b (fara S4a)"
[ "$esec" = 0 ] || exit 1

# ── fixturile: doi editori CTC (ED = responsabil CTC), un viewer RTE, un proiect, o carte cu configurație (prin RPC-ul S0a) și un rând PCCVI confirmat ──
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<SQL > /dev/null
INSERT INTO auth.users (id) VALUES ('$U_ED'), ('$U_ED2'), ('$U_RT');
INSERT INTO public.employees (id, name) OVERRIDING SYSTEM VALUE VALUES ($E_CTC, 'SINTETIC CTC'), ($E_RTE, 'SINTETIC RTE');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc, employee_id) VALUES ('$U_ED', 'EDITOR A', 'manager_santier', false, true, $E_CTC),
  ('$U_ED2', 'EDITOR B', 'manager_santier', false, true, NULL), ('$U_RT', 'RTE', 'manager_santier', false, true, $E_RTE);
INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true) ON CONFLICT (key) DO NOTHING;
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$U_ED', 'ctc', 'editor'), ('$U_ED2', 'ctc', 'editor'), ('$U_RT', 'ctc', 'viewer');
INSERT INTO public.executie_proiecte (id, cod_intern, nume) OVERRIDING SYSTEM VALUE VALUES ($PA, 'TEST-S4A-A', 'Proiect A');
INSERT INTO public.ctc_carti (id, proiect_id, denumire_obiectiv) OVERRIDING SYSTEM VALUE VALUES ($CA, $PA, 'Cartea A');
INSERT INTO public.hr_decizii (origine, tip_cod, eticheta_functie, nivel, employee_id, proiect_id, an, numar, data_efect, stare, creat_de)
  VALUES ('import', 'RTE', 'RTE', 'proiect', $E_RTE, $PA, 2099, 99131, DATE '2026-01-01', 'emisa', '$U_ED');
INSERT INTO public.ctc_responsabili (employee_id, de_la, motiv, creat_de) VALUES ($E_CTC, DATE '2025-01-01', 'concurenta S4a', '$U_ED');
SELECT set_config('request.jwt.claim.sub', '$U_ED', true);
SELECT public.fn_ctc_config_noua($CA, $PROFIL, $SETARI, 'concurenta S4a');
SELECT public.fn_ctc_pccvi_rand_salveaza($CA, '4.15', 'lucrare_ascunsa', 'Lansarea conductei', false, NULL, 'confirmat');
SELECT public.fn_ctc_pccvi_confirma($CA, 'concurenta S4a');
SQL
ok $? "fixturile (carte cu configuratie, un rand PCCVI confirmat; responsabil CTC + RTE)"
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
  astept BARIERA_OK "$r" "observatorul: $n sesiuni B asteapta pe Lock, blocate de A (pg_blocking_pids)"
}
AMP="SELECT public.fn_ctc_pccvi_amprenta($CA)"

# ── c_mig_nowait ──
echo "c_mig_nowait: A scrie un rand PCCVI (RPC S0a) NECOMIS; B ruleaza migrarea → 55P03 imediat (LOCK NOWAIT), nimic schimbat"
{
  deschideA
  pasA M0a "BEGIN;" "$(ca $U_ED)" "SELECT public.fn_ctc_pccvi_rand_salveaza($CA, '4.4', 'lucrare_ascunsa', 'Santul', false, NULL, 'extras');"; astept 00000 "$A_STARE" "A: randul 4.4 NECOMIS"
  ruleazaB_fisier mig0 "" "$D/mig_f.sql"
  contine 'could not obtain lock' "$B_LOG" "B: migrarea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s (nu asteapta scrierea)"
  pasA M0b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  inchideA
  astept '0|0' "$(q "$STARE_31")" "20270131a neaplicata dupa refuz"
}

# ── c_mig_vs_rand ──
echo "c_mig_vs_rand: A aplica 20270131a NECOMIS; B un rand PCCVI nou (RPC S0a) → asteapta; A COMMIT → B 00000, amprenta cu corpul nou = fara coloane"
{
  AMP0="$(q "$AMP")"
  deschideA
  pasA V1a "BEGIN;" "\\i $D/mig_f.sql"; astept 00000 "$A_STARE" "A: 20270131a executata, NECOMISA (SHARE ROW EXCLUSIVE pe tinte)"
  pornesteB v1 "$(ca $U_ED2)" "SELECT public.fn_ctc_pccvi_rand_salveaza($CA, '4.25', 'lucrare_ascunsa', 'Astuparea', false, NULL, 'confirmat');"
  bariera 1
  pasA V1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB v1; astept 00000 "$B_STARE" "B: randul PCCVI trece dupa COMMIT-ul migrarii"
  inchideA
  astept '9|25' "$(q "$STARE_31")" "20270131a aplicata (9 tabele, 25 de functii)"
  astept 'schimbat' "$(q "SELECT CASE WHEN k.amprenta = public.fn_ctc_pccvi_amprenta($CA) THEN 'confirmat' ELSE 'schimbat' END FROM public.ctc_pccvi_confirmari k WHERE k.carte_id = $CA")" "randul nou (fara coloane) schimba amprenta cartii ca inainte (S0a)"
  astept 1 "$([ "$AMP0" != "$(q "$AMP")" ] && echo 1 || echo 0)" "amprenta s-a schimbat doar prin randul nou"
  # reconfirmarea (S0a) cu corpul nou al amprentei
  q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); SELECT public.fn_ctc_pccvi_confirma($CA, 'reconfirmare');" > /dev/null; ok $? "reconfirmarea PCCVI (S0a) dupa migrare"
}

# ── c_rev_nowait ──
echo "c_rev_nowait: A regulile cartii (RPC S4a) NECOMISE; B revenirea → 55P03 imediat, nimic schimbat; A ROLLBACK"
{
  deschideA
  pasA R2a "BEGIN;" "$(ca $U_ED)" "$(reguli_sql "$(uuid)" NULL F_si_L 'regulile A')"; astept 00000 "$A_STARE" "A: regulile NECOMISE"
  ruleazaB_fisier rev0 "SELECT set_config('gazpet.livrare_migrare', '20270131a_ctc_pvla_catalog_ROLLBACK:' || txid_current(), true);" "$D/rev_f.sql"
  contine 'could not obtain lock' "$B_LOG" "B: revenirea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s"
  pasA R2b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  inchideA
  astept '9|25' "$(q "$STARE_31")" "20270131a intacta dupa revenirea refuzata"
}

# ── c_rev_rollback ──
echo "c_rev_rollback: A ruleaza revenirea NECOMISA; B regulile cartii → asteapta; A ROLLBACK → B 00000 (v1), 20270131a intacta"
{
  deschideA
  pasA R1a "BEGIN;" "SELECT set_config('gazpet.livrare_migrare', '20270131a_ctc_pvla_catalog_ROLLBACK:' || txid_current(), true);" "\\i $D/rev_f.sql"
  astept 00000 "$A_STARE" "A: revenirea executata, NECOMISA (ACCESS EXCLUSIVE pe tabelele S4a)"
  pornesteB r1 "$(ca $U_ED)" "$(reguli_sql "$(uuid)" NULL F_si_L 'regulile v1')"
  bariera 1
  pasA R1b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  asteaptaBtoate; rezB r1; astept 00000 "$B_STARE" "B: regulile dupa ROLLBACK-ul revenirii → trec"
  inchideA
  astept '9|25' "$(q "$STARE_31")" "20270131a intacta"
  astept '1|activa' "$(q "SELECT versiune || '|' || stare FROM public.ctc_pvla_reguli WHERE carte_id = $CA")" "regulile v1 ale lui B"
}

# ── c_reguli_cas ──
echo "c_reguli_cas: A regulile v1 → v2 NECOMISE; B alte reguli tot pe v1 → asteapta; A COMMIT → B 40001"
{
  deschideA
  pasA C1a "BEGIN;" "$(ca $U_ED)" "$(reguli_sql "$(uuid)" 1 doar_L 'regulile A v2')"; astept 00000 "$A_STARE" "A: v2 NECOMISA"
  pornesteB c1 "$(ca $U_ED2)" "$(reguli_sql "$(uuid)" 1 nu 'regulile B v2')"
  bariera 1
  pasA C1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB c1; astept 40001 "$B_STARE" "B: versiunea citita (1) nu mai e cea activa → 40001"
  inchideA
  astept '2|doar_L|regulile A v2' "$(q "SELECT versiune || '|' || pat_cerut || '|' || motiv FROM public.ctc_pvla_reguli WHERE carte_id = $CA AND stare = 'activa'")" "v2 = a lui A"
}

# ── c_retry_cheie ──
echo "c_retry_cheie: A text propus cu cheia K1 NECOMIS; B aceeasi cheie, aceeasi cerere (alb diferit) → asteapta; A COMMIT → B acelasi rand"
{
  deschideA
  pasA K1a "BEGIN;" "$(ca $U_ED)" "$(text_sql $K1 'lansare Dn{dn} – TRONSON {tronson}')"; astept 00000 "$A_STARE" "A: cheia K1, NECOMISA"
  pornesteB k1 "$(ca $U_ED)" "$(text_sql $K1 '  lansare Dn{dn} – TRONSON {tronson} ')"
  bariera 1
  pasA K1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB k1; astept 00000 "$B_STARE" "B: retry cu aceeasi cheie si aceeasi cerere → trece"
  inchideA
  astept "$(q "SELECT (rezultat ->> 'id') || '|1' FROM public.ctc_pvla_intentii WHERE cheie = '$K1'")" "$B_REZULTAT" "B: ACELASI rand ca A"
  astept '1' "$(q "SELECT count(*) FROM public.ctc_pvla_texte WHERE carte_id = $CA AND faza_cod = 'LANSARE'")" "un singur text"
}

# ── c_cheie_alta ──
echo "c_cheie_alta: A reguli cu cheia K2 NECOMISE; B aceeasi cheie, alt motiv → asteapta; A COMMIT → B CT409"
{
  deschideA
  pasA K2a "BEGIN;" "$(ca $U_ED)" "$(reguli_sql $K2 2 F_si_L 'regulile A v3')"; astept 00000 "$A_STARE" "A: cheia K2, NECOMISA"
  pornesteB k2 "$(ca $U_ED)" "$(reguli_sql $K2 2 F_si_L 'alt motiv')"
  bariera 1
  pasA K2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB k2; astept CT409 "$B_STARE" "B: cheia folosita pentru alta cerere → CT409"
  contine 'folosită pentru altă cerere' "$B_MSG" "B: mesajul exact"
  inchideA
  astept '3|regulile A v3' "$(q "SELECT versiune || '|' || motiv FROM public.ctc_pvla_reguli WHERE carte_id = $CA AND stare = 'activa'")" "doar regulile lui A (v3)"
}

# ── c_text_cas ──
echo "c_text_cas: A RTE confirma textul NECOMIS; B CTC il respinge cu starea citita propus → asteapta; A COMMIT → B 40001"
{
  T1="$(q "SELECT (rezultat ->> 'id') FROM public.ctc_pvla_intentii WHERE cheie = '$K1'")"
  deschideA
  pasA T1a "BEGIN;" "$(ca $U_RT)" "SELECT (public.fn_ctc_pvla_text_decide(gen_random_uuid(), $T1, 'propus', 'confirma_rte', NULL)).stare;"; astept 00000 "$A_STARE" "A: confirmarea RTE NECOMISA"
  pornesteB t1 "$(ca $U_ED)" "SELECT (public.fn_ctc_pvla_text_decide(gen_random_uuid(), $T1, 'propus', 'respinge', 'formulare')).stare;"
  bariera 1
  pasA T1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB t1; astept 40001 "$B_STARE" "B: starea citita (propus) nu mai e cea vie → 40001"
  inchideA
  astept 'aprobat_ctc_rte' "$(q "SELECT stare FROM public.ctc_pvla_texte WHERE id = $T1")" "textul e confirmat de RTE"
}

# ── c_coloane_confirma ──
echo "c_coloane_confirma: A coloanele randului 4.15 NECOMISE; B confirmarea PCCVI (S0a) → asteapta; A COMMIT → B 00000, confirmarea include coloanele"
{
  R415="$(q "SELECT id FROM public.ctc_pccvi_randuri WHERE carte_id = $CA AND identificator = '4.15'")"
  deschideA
  pasA L1a "BEGIN;" "$(ca $U_ED)" "SELECT (public.fn_ctc_pccvi_coloane_salveaza(gen_random_uuid(), $R415, NULL, '{\"formular\": [\"pvla\"], \"semnatari\": [\"E\", \"B\"], \"sondaj_proiectant\": \"nu_se_aplica\", \"isc_participa\": \"nu\", \"granularitate\": \"portiune_lansata\", \"bm_cerute\": []}'::jsonb)).versiune;"
  astept 00000 "$A_STARE" "A: coloanele NECOMISE (randul cartii FOR UPDATE)"
  pornesteB l1 "$(ca $U_ED2)" "SELECT (public.fn_ctc_pccvi_confirma($CA, 'confirmare B')).nr_randuri;"
  bariera 1
  pasA L1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB l1; astept 00000 "$B_STARE" "B: confirmarea trece dupa COMMIT-ul lui A"
  inchideA
  astept 'confirmat|1' "$(q "SELECT CASE WHEN k.amprenta = public.fn_ctc_pccvi_amprenta($CA) THEN 'confirmat' ELSE 'schimbat' END || '|' || (SELECT count(*) FROM public.ctc_pccvi_coloane WHERE carte_id = $CA) FROM public.ctc_pccvi_confirmari k WHERE k.carte_id = $CA")" "confirmarea lui B acopera coloanele lui A (amprenta egala)"
}

# ── c_acces_retras (review r2): verificarea proiectului de DUPĂ lock-ul cărții — singura care prinde o retragere a accesului cât RPC-ul așteaptă ──
echo "c_acces_retras: A tine randul cartii; B (nerestrans) regulile noi → trece de verificarea timpurie, asteapta; A restrange contul B la alt proiect + COMMIT → B 42501, nimic scris"
{
  V_ACT="$(q "SELECT versiune FROM public.ctc_pvla_reguli WHERE carte_id = $CA AND stare = 'activa'")"
  N_INAINTE="$(q "SELECT count(*) || '|' || (SELECT count(*) FROM public.ctc_pvla_intentii) FROM public.ctc_pvla_reguli WHERE carte_id = $CA")"
  deschideA
  pasA X1a "BEGIN;" "SELECT 1 FROM public.ctc_carti WHERE id = $CA FOR UPDATE;"; astept 00000 "$A_STARE" "A: randul cartii FOR UPDATE, NECOMIS"
  pornesteB x1 "$(ca $U_ED2)" "$(reguli_sql "$(uuid)" "$V_ACT" nu 'regulile B, acces retras')"
  bariera 1
  pasA X1b "INSERT INTO public.executie_proiecte (id, cod_intern, nume) OVERRIDING SYSTEM VALUE VALUES ($((PA + 1)), 'TEST-S4A-B', 'Proiect B');" \
    "INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('$U_ED2', $((PA + 1)), 'editor');" "COMMIT;"
  astept 00000 "$A_STARE" "A: contul B restrans la proiectul B, COMMIT"
  asteaptaBtoate; rezB x1; astept 42501 "$B_STARE" "B: accesul la proiectul cartii retras cat astepta lock-ul → 42501 (reverificarea de dupa lock)"
  inchideA
  astept "$N_INAINTE" "$(q "SELECT count(*) || '|' || (SELECT count(*) FROM public.ctc_pvla_intentii) FROM public.ctc_pvla_reguli WHERE carte_id = $CA")" "nimic scris (nici regulile, nici cheia)"
}

# ── c_retry_drept (review r4 P1): la fel, dar se retrage dreptul de SCRIERE pe modulul CTC (contul rămâne nerestrâns pe proiecte) ──
echo "c_retry_drept: A regulile cu cheia K4 NECOMISE; B aceeasi cheie, aceeasi cerere → asteapta CHEIA; C coboara contul la viewer CTC + COMMIT; A COMMIT → B 42501"
{
  K4=44444444-4444-4444-8444-444444444431
  V_ACT="$(q "SELECT versiune FROM public.ctc_pvla_reguli WHERE carte_id = $CA AND stare = 'activa'")"
  deschideA
  pasA W1a "BEGIN;" "$(ca $U_ED)" "$(reguli_sql $K4 "$V_ACT" doar_L 'regulile A, cheia K4')"; astept 00000 "$A_STARE" "A: regulile cu cheia K4, NECOMISE"
  pornesteB w1 "$(ca $U_ED)" "$(reguli_sql $K4 "$V_ACT" doar_L 'regulile A, cheia K4')"
  bariera 1
  astept 1 "$(q "SELECT count(*) FROM pg_stat_activity b WHERE b.application_name = 'cp_B_w1' AND b.wait_event_type = 'Lock' AND b.wait_event = 'transactionid'")" "B asteapta pe tranzactia lui A (cheia de intentie)"
  q "UPDATE public.user_module_access SET access_level = 'viewer' WHERE profile_id = '$U_ED' AND module = 'ctc';" > /dev/null; ok $? "C: contul coborat la viewer CTC (COMMIT, cat B asteapta)"
  pasA W1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT (cererea originala, facuta cu drept)"
  asteaptaBtoate; rezB w1; astept 42501 "$B_STARE" "B: reincercarea dupa retragerea dreptului CTC → 42501 (dreptul pe carte reverificat dupa cheie)"
  contine 'regulile PVLA cer dreptul de scriere în modulul CTC' "$B_MSG" "B: mesajul exact al refuzului"
  astept 1 "$([ -z "$B_REZULTAT" ] || ! [[ "$B_REZULTAT" =~ ^[0-9]+\|[0-9]+$ ]] && echo 1 || echo 0)" "B: niciun rand intors"
  inchideA
  astept "$((V_ACT + 1))|doar_L|regulile A, cheia K4" "$(q "SELECT versiune || '|' || pat_cerut || '|' || motiv FROM public.ctc_pvla_reguli WHERE carte_id = $CA AND stare = 'activa'")" "regulile lui A (scrise cu drept) raman"
  q "UPDATE public.user_module_access SET access_level = 'editor' WHERE profile_id = '$U_ED' AND module = 'ctc';" > /dev/null; ok $? "dreptul CTC al contului redat (pentru scenariul urmator)"
}

# ── c_retry_acces (review r3 P1): reîncercarea care AȘTEAPTĂ cheia unei cereri necomise nu întoarce rezultatul dacă accesul a fost retras între timp ──
echo "c_retry_acces: A regulile cu cheia K3 NECOMISE; B aceeasi cheie, aceeasi cerere → asteapta CHEIA; C restrange contul la alt proiect + COMMIT; A COMMIT → B 42501"
{
  K3=33333333-3333-4333-8333-333333333331
  V_ACT="$(q "SELECT versiune FROM public.ctc_pvla_reguli WHERE carte_id = $CA AND stare = 'activa'")"
  deschideA
  pasA Y1a "BEGIN;" "$(ca $U_ED)" "$(reguli_sql $K3 "$V_ACT" nu 'regulile A, cheia K3')"; astept 00000 "$A_STARE" "A: regulile cu cheia K3, NECOMISE"
  pornesteB y1 "$(ca $U_ED)" "$(reguli_sql $K3 "$V_ACT" nu 'regulile A, cheia K3')"
  bariera 1
  astept 1 "$(q "SELECT count(*) FROM pg_stat_activity b WHERE b.application_name = 'cp_B_y1' AND b.wait_event_type = 'Lock' AND b.wait_event = 'transactionid'")" "B asteapta pe tranzactia lui A (cheia de intentie), nu pe randul cartii"
  q "INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('$U_ED', $((PA + 1)), 'editor');" > /dev/null; ok $? "C: contul restrans la proiectul B (COMMIT, cat B asteapta)"
  pasA Y1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT (cererea originala, facuta cu acces)"
  asteaptaBtoate; rezB y1; astept 42501 "$B_STARE" "B: reincercarea dupa retragerea accesului → 42501 (reverificarea dupa revendicarea cheii)"
  contine 'regulile PVLA cer dreptul de scriere în modulul CTC' "$B_MSG" "B: mesajul exact al refuzului"
  astept 1 "$([ -z "$B_REZULTAT" ] || ! [[ "$B_REZULTAT" =~ ^[0-9]+\|[0-9]+$ ]] && echo 1 || echo 0)" "B: niciun rand intors"
  inchideA
  astept "$((V_ACT + 1))|nu|regulile A, cheia K3" "$(q "SELECT versiune || '|' || pat_cerut || '|' || motiv FROM public.ctc_pvla_reguli WHERE carte_id = $CA AND stare = 'activa'")" "regulile lui A (scrise cu acces) raman"
}

# ── c_cheie_retras (review r10 P1): cheia folosită pentru ALTĂ cerere, așteptată cât cererea originală e necomisă; accesul retras între timp.
#    Martorul = c_cheie_alta (aceeași formă, accesul neatins → CT409). Aici refuzul trebuie să fie EXACT cel generic: CT409 ar spune că cheia există. ──
echo "c_cheie_retras: A regulile cu cheia K5 NECOMISE; B aceeasi cheie, ALTA cerere → asteapta CHEIA; C restrange contul la alt proiect + COMMIT; A COMMIT → B 42501 generic (nu CT409)"
{
  K5=55555555-5555-4555-8555-555555555531
  q "DELETE FROM public.executie_acces_proiect WHERE profile_id IN ('$U_ED', '$U_ED2');" > /dev/null; ok $? "conturile redevin nerestranse pe proiecte"
  V_ACT="$(q "SELECT versiune FROM public.ctc_pvla_reguli WHERE carte_id = $CA AND stare = 'activa'")"
  deschideA
  pasA Z1a "BEGIN;" "$(ca $U_ED)" "$(reguli_sql $K5 "$V_ACT" F_si_L 'regulile A, cheia K5')"; astept 00000 "$A_STARE" "A: regulile cu cheia K5, NECOMISE"
  pornesteB z1 "$(ca $U_ED)" "$(reguli_sql $K5 "$V_ACT" F_si_L 'alta cerere pe cheia K5')"
  bariera 1
  astept 1 "$(q "SELECT count(*) FROM pg_stat_activity b WHERE b.application_name = 'cp_B_z1' AND b.wait_event_type = 'Lock' AND b.wait_event = 'transactionid'")" "B asteapta pe tranzactia lui A (cheia de intentie)"
  q "INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('$U_ED', $((PA + 1)), 'editor');" > /dev/null; ok $? "C: contul restrans la proiectul B (COMMIT, cat B asteapta)"
  pasA Z1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT (cererea originala, facuta cu acces)"
  asteaptaBtoate; rezB z1; astept 42501 "$B_STARE" "B: alta cerere pe cheia lui A, dupa retragerea accesului → 42501 (handlerul incadrarii), nu CT409"
  contine 'regulile PVLA cer dreptul de scriere în modulul CTC' "$B_MSG" "B: mesajul generic al RPC-ului"
  astept 0 "$(case "$B_MSG" in *folosit*|*cheia*) echo 1;; *) echo 0;; esac)" "B: nimic despre cheie in raspuns"
  astept 1 "$([ -z "$B_REZULTAT" ] || ! [[ "$B_REZULTAT" =~ ^[0-9]+\|[0-9]+$ ]] && echo 1 || echo 0)" "B: niciun rand intors"
  inchideA
  astept "$((V_ACT + 1))|F_si_L|regulile A, cheia K5" "$(q "SELECT versiune || '|' || pat_cerut || '|' || motiv FROM public.ctc_pvla_reguli WHERE carte_id = $CA AND stare = 'activa'")" "regulile lui A (scrise cu acces) raman, o singura versiune noua"
}

# ── c_stare_retras (review r10 P1): răspunsul diferențiat de DUPĂ lock (versiunea activă, 40001). B trece de cheie, de lock-ul cărții și de reverificarea
#    de după el, apoi AȘTEAPTĂ rândurile regulilor (ținute de A); accesul e retras cât așteaptă. Întâi martorul (fără retragere → 40001 cu versiunea). ──
echo "c_stare_retras: A tine randurile regulilor; B (versiune citita veche) → asteapta dupa lock-ul cartii; martor: A COMMIT → B 40001 cu versiunea; cu retragere: B 42501 generic, nimic scris"
{
  q "DELETE FROM public.executie_acces_proiect WHERE profile_id IN ('$U_ED', '$U_ED2');" > /dev/null; ok $? "conturile redevin nerestranse pe proiecte"
  V_ACT="$(q "SELECT versiune FROM public.ctc_pvla_reguli WHERE carte_id = $CA AND stare = 'activa'")"
  N_INAINTE="$(q "SELECT count(*) || '|' || (SELECT count(*) FROM public.ctc_pvla_intentii) FROM public.ctc_pvla_reguli WHERE carte_id = $CA")"
  # martorul
  deschideA
  pasA S1a "BEGIN;" "SELECT id FROM public.ctc_pvla_reguli WHERE carte_id = $CA ORDER BY id FOR UPDATE;"; astept 00000 "$A_STARE" "A: randurile regulilor FOR UPDATE, NECOMIS (randul cartii liber)"
  pornesteB s1 "$(ca $U_ED2)" "$(reguli_sql "$(uuid)" "$((V_ACT - 1))" doar_L 'regulile B, versiune veche')"
  bariera 1
  pasA S1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB s1; astept 40001 "$B_STARE" "martor: B cu acces → 40001 (versiunea citita nu mai e cea activa)"
  contine "activă acum: v$V_ACT" "$B_MSG" "martor: raspunsul diferentiat spune versiunea activa"
  inchideA
  astept "$N_INAINTE" "$(q "SELECT count(*) || '|' || (SELECT count(*) FROM public.ctc_pvla_intentii) FROM public.ctc_pvla_reguli WHERE carte_id = $CA")" "martor: nimic scris (nici cheia)"
  # cu retragerea accesului cat B asteapta
  deschideA
  pasA S2a "BEGIN;" "SELECT id FROM public.ctc_pvla_reguli WHERE carte_id = $CA ORDER BY id FOR UPDATE;"; astept 00000 "$A_STARE" "A: randurile regulilor FOR UPDATE, NECOMIS"
  pornesteB s2 "$(ca $U_ED2)" "$(reguli_sql "$(uuid)" "$((V_ACT - 1))" doar_L 'regulile B, versiune veche')"
  bariera 1
  q "INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('$U_ED2', $((PA + 1)), 'editor');" > /dev/null; ok $? "C: contul B restrans la proiectul B (COMMIT, cat B asteapta DUPA reverificarea de dupa lock-ul cartii)"
  pasA S2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB s2; astept 42501 "$B_STARE" "B: accesul retras cat astepta randurile regulilor → 42501 (handlerul incadrarii), nu 40001"
  contine 'regulile PVLA cer dreptul de scriere în modulul CTC' "$B_MSG" "B: mesajul generic al RPC-ului"
  astept 0 "$(case "$B_MSG" in *"acum"*|*"v$V_ACT"*) echo 1;; *) echo 0;; esac)" "B: nimic despre versiunea activa in raspuns"
  inchideA
  astept "$N_INAINTE" "$(q "SELECT count(*) || '|' || (SELECT count(*) FROM public.ctc_pvla_intentii) FROM public.ctc_pvla_reguli WHERE carte_id = $CA")" "nimic scris (nici regulile, nici cheia)"
}

if [ "$esec" = 0 ]; then echo "TOTUL OK"; else echo "ESEC: $esec asteptari nu se tin"; fi
