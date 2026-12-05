#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270204b (CTC: implicitele configurației pe profil + crearea cărții cu implicitele aplicate ATOMIC): sesiuni psql REALE,
# cu barieră explicită, pe un cluster PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta: aici a doua operație vine cât
# prima e încă necomisă și ține lock-urile (SHARE ROW EXCLUSIVE-ul migrării pe ctc_profil_versiuni, ACCESS EXCLUSIVE-ul revenirii, cheia de intenție
# necomisă de sub PK, indexul unic pe proiect al unei cărți necomise).
# Tiparul: supabase/tests/20270201a_ctc_citire_proiect_carte_concurenta.sh (coproc + \warn + observator pe pg_stat_activity / pg_blocking_pids, fără sleep orb).
#
# CE ATINGE (exact):
#   * BAZA: creează <nume_baza_noua> (refuză dacă există) și o ȘTERGE la final (DROP DATABASE … WITH (FORCE)), inclusiv la întrerupere (trap).
#   * ROLURI la nivel de CLUSTER: anon, authenticated (NOLOGIN NOINHERIT), service_role (NOLOGIN NOINHERIT BYPASSRLS) — create DOAR dacă lipsesc și ȘTERSE la
#     final doar cele create aici → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da (NU pe clona de producție).
#   * FIȘIERE: un folder temporar (mktemp -d) cu SQL-ul extras și jurnalele; șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice.
# CE APLICĂ: scheletele S0a + S0b + S9a + schimbările migrărilor S0a, S0b, S9a, S6, S6+, 20270130b, 20270131a, 20270201a (extrase EXACT, FĂRĂ gărzile
#   runnerului, ca în proba 20270201a); 20270204b: de la LOCK-ul static până la final ($stare$ + DDL + seed + $post$), cu marcajul runnerului pus de probă.
#   Revenirea 20270204b: de la primul „LOCK TABLE” până la final, cu marcajul pus de probă. Aplicarea completă prin runner e pasul SEPARAT al coordonatorului.
#
# CUM SE RULEAZĂ (coordonatorul; cere bash ≥ 4 (coproc), psql ≥ 13, python3, conectare ca superuser `postgres`):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres bash supabase/tests/20270204b_ctc_implicite_profil_carte_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (linia `TOTUL OK`) ȘI curățenia a reușit; 1 = o așteptare nu se ține (`ESEC: …`) sau o curățenie a eșuat;
#   2 = refuz / folosire greșită. Verdictul unui wrapper = exit 0 + `grep -qx 'TOTUL OK'` + nicio linie `  NU `.
#
# SCENARII (așteptările scrise de mână din antetul migrării și docs/ctc/S0_SCHELET_CARTE.md §6):
#   c_mig_nowait     A: o versiune de profil NOUĂ inserată NECOMIS (ROW EXCLUSIVE pe ctc_profil_versiuni, ca o migrare de profil în paralel). B: migrarea →
#                    55P03 IMEDIAT (LOCK … NOWAIT), nimic schimbat. A ROLLBACK.
#   c_mig_vs_rpc     A: migrarea NECOMISĂ (SHARE ROW EXCLUSIVE pe ctc_profil_versiuni). B: fn_ctc_config_noua pe o carte existentă (FK → KEY SHARE pe
#                    versiunea de profil = ROW SHARE pe tabel) → NU așteaptă (00000). A COMMIT → 20270204b aplicată.
#   c_rev_nowait     A: o creare prin RPC NECOMISĂ (rânduri noi în ctc_carte_intentii / ctc_carti). B: revenirea → 55P03 IMEDIAT, nimic schimbat. A ROLLBACK.
#   c_rev_rollback   A: revenirea NECOMISĂ (ACCESS EXCLUSIVE pe tabelele noi). B: o creare prin RPC → AȘTEAPTĂ. A ROLLBACK → B 00000; 20270204b intactă.
#   c_retry_cheie    A: crearea cu cheia K1 (P1) NECOMISĂ. B: aceeași cheie, aceeași cerere (alb diferit) → AȘTEAPTĂ CHEIA (transactionid). A COMMIT →
#                    B 00000, ACELAȘI rezultat (același carte_id); o singură carte pe P1, o configurație v1, o versiune de reguli v1.
#   c_cheie_alta     A: crearea cu cheia K2 (P2) NECOMISĂ. B: aceeași cheie, ALTĂ denumire → AȘTEAPTĂ. A COMMIT → B CT409 (nimic scris de B).
#   c_unic_proiect   A: crearea pe P3 NECOMISĂ. B: ALTĂ cheie, tot pe P3 → AȘTEAPTĂ (indexul unic ctc_carti_proiect_unic). A COMMIT → B 23505; o singură
#                    carte pe P3; cheia lui B NU rămâne scrisă.
#   c_retry_acces    A: crearea cu cheia K4 (P4) NECOMISĂ. B: același cont, aceeași cheie și cerere → AȘTEAPTĂ CHEIA. C: contul restrâns la alt proiect +
#                    COMMIT. A COMMIT → B 42501 cu mesajul generic (RETRY reverifică accesul), niciun rând întors; cartea lui A rămâne.
#   c_cheie_retras   (clasa 20270130b r6) A: crearea cu cheia K5 (P5) NECOMISĂ. B: aceeași cheie, ALTĂ cerere → AȘTEAPTĂ CHEIA. C: contul B restrâns la alt
#                    proiect + COMMIT. A COMMIT → B 42501 GENERIC (handlerul încadrării), nu CT409; nimic despre cheie în răspuns. Martorul = c_cheie_alta.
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
MIG_H="$RADACINA/supabase/migrations/20270131a_ctc_pvla_catalog.sql"
MIG_I="$RADACINA/supabase/migrations/20270201a_ctc_citire_proiect_carte.sql"
MIG_F="$RADACINA/supabase/migrations/20270204b_ctc_implicite_profil_carte.sql"
REV_F="$RADACINA/supabase/revenire/20270204b_ctc_implicite_profil_carte_ROLLBACK.sql"
SCH_A="$RADACINA/supabase/tests/20270122a_ctc_carte_schelet_schelet.sql"
SCH_B="$RADACINA/supabase/tests/20270123a_ctc_registru_documente_schelet.sql"
SCH_C="$RADACINA/supabase/tests/20270126a_ctc_wps_sudori_schelet.sql"
for f in "$MIG_A" "$MIG_B" "$MIG_C" "$MIG_D" "$MIG_E" "$MIG_G" "$MIG_H" "$MIG_I" "$MIG_F" "$REV_F" "$SCH_A" "$SCH_B" "$SCH_C"; do [ -r "$f" ] || { echo "lipseste $f" >&2; exit 2; }; done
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

D="$(mktemp -d -t cp_impl_XXXXXX)"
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
# ED = steag + editor CTC nerestrâns; ED2 = la fel (al doilea cont); proiectele P1…P6, PX (alt proiect, pentru restrângere); cartea veche CV pe PV
U_ED=00000000-0000-4000-8000-0000000204f1; U_ED2=00000000-0000-4000-8000-0000000204f2
P1=951; P2=952; P3=953; P4=954; P5=955; P6=956; PX=957; PV=958; CV=158; T1=81
K1=11111111-1111-4111-8111-111111112041; K2=22222222-2222-4222-8222-222222222041; K4=44444444-4444-4444-8444-444444442041; K5=55555555-5555-4555-8555-555555552041
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }
uuid() { python3 -c 'import uuid; print(uuid.uuid4())'; }
PROFIL="(SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1)"
SETARI="'{\"plansa_pvla\": \"plansa_unitatii\", \"forma_tabel_sudura\": \"grupat_pe_echipe\", \"locul_probelor\": \"intercalate\", \"cuplari_dupa_proba_finala\": \"da\", \"inchidere_dupa_proba_finala\": \"da\", \"locul_etalonarilor\": \"langa_proba\", \"isc_pe_fd\": \"dupa_program_avizat\", \"informare_autoritati\": \"ceruta\", \"pachet_proba\": \"cerut\", \"pachet_lansare\": \"cerut\", \"numerotare\": {\"pvrc\": \"serie_comuna_proiect_volum\", \"pvla\": \"serie_comuna_proiect_volum\", \"pv_proba\": \"serie_comuna_proiect_volum\", \"fd_proba\": \"registrul_constructorului\", \"pvv\": \"fara_numar\", \"tabel_sudura\": \"numerotare_proprie\", \"buletin_vt\": \"numerotare_proprie\", \"decizie\": \"dezactivat\"}, \"volume\": [\"conducta\"]}'::jsonb"
# crearea: <cheie> <proiect> <denumire> → întoarce carte_id|configuratie_versiune|reguli_versiune
cre_sql() { printf "SELECT (r ->> 'carte_id') || '|' || coalesce(r ->> 'configuratie_versiune', '-') || '|' || coalesce(r ->> 'reguli_versiune', '-') FROM (SELECT public.fn_ctc_carte_creeaza('%s'::uuid, %s, %s, NULL, %s, '%s', 'Beneficiar', 'C-1', NULL, NULL, NULL, ARRAY['T1']::text[]) AS r) x;" "$1" "$PROFIL" "$2" "$T1" "$3"; }
STARE_F="SELECT (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname IN ('ctc_config_implicite', 'ctc_carte_intentii') AND relkind = 'r') || '|' || (SELECT count(*) FROM pg_proc WHERE proname IN ('fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza'))"
MARCAJ_MIG="SELECT set_config('gazpet.livrare_migrare', '20270204b_ctc_implicite_profil_carte:' || txid_current(), true);"
MARCAJ_REV="SELECT set_config('gazpet.livrare_migrare', '20270204b_ctc_implicite_profil_carte_ROLLBACK:' || txid_current(), true);"
M_GEN='ctc: crearea unei cărți tehnice cere accesul la modulul CTC (cărțile tehnice) și la proiectul ei'

# ── 0. rolurile (doar cele care lipsesc), baza, scheletele, lanțul până la 20270201a ──
echo "0. baza de unica folosinta: scheletele S0a + S0b + S9a, schimbarile S0a, S0b, S9a, S6, S6+, 20270130b, 20270131a, 20270201a (fara garzile runnerului); 20270204b extrasa"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' '), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')") "
for r in anon authenticated service_role; do
  case "$EXISTENTE" in *" $r "*) continue;; esac
  case "$r" in service_role) atr='NOLOGIN NOINHERIT BYPASSRLS';; *) atr='NOLOGIN NOINHERIT';; esac
  if "${PSM[@]}" -c "CREATE ROLE \"$r\" $atr" > /dev/null; then ROLURI_CREATE+=("$r"); else echo "refuz: CREATE ROLE $r a esuat" >&2; exit 2; fi
done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
if "${PSM[@]}" -c "CREATE DATABASE \"$BAZA\"" > /dev/null; then BAZA_CREATA=1; ok 0 "CREATE DATABASE $BAZA"; else echo "refuz: CREATE DATABASE $BAZA a esuat" >&2; exit 2; fi
python3 - "$SCH_A" "$SCH_B" "$SCH_C" "$MIG_A" "$MIG_B" "$MIG_C" "$MIG_D" "$MIG_E" "$MIG_G" "$MIG_H" "$MIG_I" "$MIG_F" "$REV_F" "$D" <<'PY'
import sys
sch_a, sch_b, sch_c, mig_a, mig_b, mig_c, mig_d, mig_e, mig_g, mig_h, mig_i, mig_f, rev_f, d = sys.argv[1:15]
citeste = lambda p: open(p, encoding='utf-8').read().replace('\r', '')
SA, SB, SC, MA, MB, MC, MD, ME, MG, MH, MI, MF, RF = map(citeste, (sch_a, sch_b, sch_c, mig_a, mig_b, mig_c, mig_d, mig_e, mig_g, mig_h, mig_i, mig_f, rev_f))
open(d + '/schelet.sql', 'w', encoding='utf-8').write(SA + '\n' + SB + '\n' + SC)
def sectiune(t, inc, sf, nume):
    if t.count(inc) != 1 or t.count(sf) != 1: sys.exit(nume + ': marcajele nu apar exact o data')
    i = t.index(inc) + len(inc)
    if not inc.endswith('\n'): i = t.index('\n', i) + 1
    if t.index(sf) < i: sys.exit(nume + ': sfarsitul sectiunii e inaintea inceputului')
    return t[i:t.index(sf) + 1]
ddl_a = sectiune(MA, '\nEND $stare$;\n', '\n-- ─── 13. Postcondi', '20270122a')
ddl_b = sectiune(MB, '\nEND $stare$;\n', '\n-- ─── 10. Postcondi', '20270123a')
ddl_c = sectiune(MC, '\nEND $pre$;\n', '\n-- ─── 10. Postcondi', '20270126a')
ddl_d = sectiune(MD, '\nEND $pre$;\n', '\n-- ─── 8. Postcondi', '20270129a')
ddl_e = sectiune(ME, '\nEND $pre$;\n', '\n-- ─── 5. Postcondi', '20270130a')
LOCK_G = 'LOCK TABLE public.ctc_carti IN SHARE ROW EXCLUSIVE MODE NOWAIT;'
if MG.count('\n' + LOCK_G + '\n') != 1: sys.exit('20270130b: LOCK-ul static nu apare exact o data')
ddl_g = "SET LOCAL lock_timeout = '100ms';\n" + LOCK_G + '\n' + sectiune(MG, '\n-- ─── 2. Corpurile noi', '\n-- ─── 3. Postcondi', '20270130b')
INC_LOCK = '  -- L01 / L06 / L14: lock-ul'
if MH.count(INC_LOCK) != 1: sys.exit('20270131a: marcajul lock-ului nu apare exact o data')
lock_h = MH[MH.index(INC_LOCK):MH.index('\nEND $pre$;\n') + 1]
ddl_h = ("DO $lock$\nBEGIN\n  PERFORM set_config('lock_timeout', '100ms', true);\n  PERFORM set_config('search_path', 'public, pg_temp', true);\n" + lock_h + "END $lock$;\n"
         + sectiune(MH, '\nEND $pre$;\n', '\n-- ─── 10. Postcondi', '20270131a'))
SETARI = "SET LOCAL lock_timeout = '100ms';\nSET LOCAL search_path = public, pg_temp;\n"
LOCK_I = 'LOCK TABLE public.ctc_documente_carte, public.ctc_carte_configuratii, public.ctc_carte_unitati, public.ctc_pccvi_randuri, public.ctc_pccvi_confirmari, public.ctc_registru_serii, public.ctc_registru_documente, public.ctc_registru_semnaturi, public.ctc_registru_intentii, public.v_ctc_carte_schelet IN ACCESS EXCLUSIVE MODE NOWAIT;'
if MI.count('\n' + LOCK_I + '\n') != 1: sys.exit('20270201a: LOCK-ul static nu apare exact o data')
ddl_i = SETARI + "SELECT set_config('gazpet.livrare_migrare', '20270201a_ctc_citire_proiect_carte:' || txid_current(), true);\n" + MI[MI.index('\n' + LOCK_I + '\n') + 1:]
# 20270204b: de la LOCK-ul static pana la final ($stare$ + DDL + seed + $post$); revenirea: de la primul LOCK pana la final; marcajul il pune proba
LOCK_F = 'LOCK TABLE public.ctc_profil_versiuni IN SHARE ROW EXCLUSIVE MODE NOWAIT;'
if MF.count('\n' + LOCK_F + '\n') != 1: sys.exit('20270204b: LOCK-ul static nu apare exact o data')
if RF.count('\nLOCK TABLE ') != 2: sys.exit('revenirea: LOCK TABLE nu apare exact de doua ori')
mig = SETARI + MF[MF.index('\n' + LOCK_F + '\n') + 1:]
rev = SETARI + RF[RF.index('\nLOCK TABLE ') + 1:]
for ddl, nume in ((ddl_a, '20270122a'), (ddl_b, '20270123a'), (ddl_c, '20270126a'), (ddl_d, '20270129a'), (ddl_e, '20270130a'), (ddl_g, '20270130b'), (ddl_h, '20270131a'), (ddl_i, '20270201a'), (mig, '20270204b'), (rev, 'revenirea')):
    for interzis in ('DO $pre$', "current_setting('gazpet.plafon_tranzactie'", 'ag_ina_'):
        if interzis in ddl: sys.exit(nume + ': sectiunea extrasa contine o garda a runnerului: ' + interzis)
if mig.count('CREATE FUNCTION public.') != 5 or mig.count('CREATE TABLE public.') != 2 or 'INSERT INTO public.ctc_config_implicite' not in mig or 'DO $post$' not in mig: sys.exit('20270204b extrasa: forma neasteptata')
if rev.count('DROP FUNCTION public.') != 5 or rev.count('DROP TABLE public.') != 2 or 'DO $post$' not in rev: sys.exit('revenirea extrasa: forma neasteptata')
for nume, text in (('ddl_a', ddl_a), ('ddl_b', ddl_b), ('ddl_c', ddl_c), ('ddl_d', ddl_d), ('ddl_e', ddl_e), ('ddl_g', ddl_g), ('ddl_h', ddl_h), ('ddl_i', ddl_i), ('mig_f', mig), ('rev_f', rev)):
    open(d + '/' + nume + '.sql', 'w', encoding='utf-8').write(text)
print('     extras: schelete, S0a %d, S0b %d, S9a %d, S6 %d, S6+ %d, 20270130b %d, S4a %d, 20270201a %d, 20270204b %d, revenirea %d caractere' % (len(ddl_a), len(ddl_b), len(ddl_c), len(ddl_d), len(ddl_e), len(ddl_g), len(ddl_h), len(ddl_i), len(mig), len(rev)))
PY
ok $? "SQL-ul extras (scheletele, lantul pana la 20270201a, 20270204b cu lock-ul, revenirea)"
[ "$esec" = 0 ] || exit 1
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/schelet.sql" > /dev/null; ok $? "scheletele"
for x in a b c d e g h i; do psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_$x.sql" > /dev/null; ok $? "schimbarea ddl_$x (o tranzactie)"; done
astept '0|0' "$(q "$STARE_F")" "starea de pornire = lantul pana la 20270201a (fara 20270204b)"
[ "$esec" = 0 ] || exit 1

# ── fixturile: ED / ED2 (steag + ctc editor, nerestrânși), proiectele, template-ul activ, cartea veche CV pe PV cu configurație (pentru c_mig_vs_rpc) ──
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<SQL > /dev/null
INSERT INTO auth.users (id) VALUES ('$U_ED'), ('$U_ED2');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc) VALUES ('$U_ED', 'EDITOR A', 'manager_santier', false, true), ('$U_ED2', 'EDITOR B', 'manager_santier', false, true);
INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true) ON CONFLICT (key) DO NOTHING;
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$U_ED', 'ctc', 'editor'), ('$U_ED2', 'ctc', 'editor');
INSERT INTO public.executie_proiecte (id, cod_intern, nume) OVERRIDING SYSTEM VALUE VALUES ($P1, 'TEST-IMPL-1', 'Proiect 1'), ($P2, 'TEST-IMPL-2', 'Proiect 2'), ($P3, 'TEST-IMPL-3', 'Proiect 3'),
  ($P4, 'TEST-IMPL-4', 'Proiect 4'), ($P5, 'TEST-IMPL-5', 'Proiect 5'), ($P6, 'TEST-IMPL-6', 'Proiect 6'), ($PX, 'TEST-IMPL-X', 'Proiect X'), ($PV, 'TEST-IMPL-V', 'Proiect V');
INSERT INTO public.ctc_templates (id, beneficiar_nume, denumire, activ) OVERRIDING SYSTEM VALUE VALUES ($T1, 'Beneficiar', 'Template concurenta', true);
INSERT INTO public.ctc_carti (id, proiect_id, denumire_obiectiv) OVERRIDING SYSTEM VALUE VALUES ($CV, $PV, 'Cartea veche');
SQL
ok $? "fixturile (ED / ED2, proiectele, template-ul, cartea veche)"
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
NUMARA="SELECT (SELECT count(*) FROM public.ctc_carti) || '|' || (SELECT count(*) FROM public.ctc_carte_configuratii) || '|' || (SELECT count(*) FROM public.ctc_pvla_reguli) || '|' || (SELECT count(*) FROM public.ctc_carte_intentii)"

# ── c_mig_nowait ──
echo "c_mig_nowait: A insereaza o versiune de profil NECOMIS (ROW EXCLUSIVE pe ctc_profil_versiuni); B ruleaza migrarea → 55P03 imediat (LOCK NOWAIT), nimic schimbat"
{
  deschideA
  pasA M0a "BEGIN;" "INSERT INTO public.ctc_profil_versiuni (profil_id, versiune, stare, sursa) SELECT p.id, 99, 'ciorna', 'concurenta' FROM public.ctc_profiluri p WHERE p.cod = 'transgaz';"; astept 00000 "$A_STARE" "A: versiunea de profil NECOMISA"
  ruleazaB_fisier mig0 "$MARCAJ_MIG" "$D/mig_f.sql"
  contine 'could not obtain lock' "$B_LOG" "B: migrarea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s (nu asteapta scrierea)"
  pasA M0b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  inchideA
  astept '0|0' "$(q "$STARE_F")" "20270204b neaplicata dupa refuz"
}

# ── c_mig_vs_rpc ──
echo "c_mig_vs_rpc: A aplica 20270204b NECOMIS (SHARE ROW EXCLUSIVE pe ctc_profil_versiuni); B fn_ctc_config_noua pe cartea veche (KEY SHARE pe versiune) → NU asteapta; A COMMIT"
{
  deschideA
  pasA V1a "BEGIN;" "$MARCAJ_MIG" "\\i $D/mig_f.sql"; astept 00000 "$A_STARE" "A: 20270204b executata, NECOMISA"
  pornesteB v1 "$(ca $U_ED)" "SELECT (public.fn_ctc_config_noua($CV, $PROFIL, $SETARI, 'concurenta')).versiune;"
  asteaptaBtoate; rezB v1; astept 00000 "$B_STARE" "B: configuratia cartii vechi trece FARA sa astepte migrarea"
  astept 1 "$B_REZULTAT" "B: configuratia v1"
  pasA V1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  inchideA
  astept '2|5' "$(q "$STARE_F")" "20270204b aplicata (2 tabele, 5 functii)"
  astept 1 "$(q "SELECT count(*) FROM public.ctc_config_implicite")" "seed-ul implicitelor (transgaz v1)"
}

# ── c_rev_nowait ──
echo "c_rev_nowait: A o creare prin RPC NECOMISA (randuri noi in jurnal / ctc_carti); B revenirea → 55P03 imediat, nimic schimbat; A ROLLBACK"
{
  deschideA
  pasA R2a "BEGIN;" "$(ca $U_ED)" "$(cre_sql "$(uuid)" "$P6" 'Cartea sase')"; astept 00000 "$A_STARE" "A: crearea NECOMISA"
  ruleazaB_fisier rev0 "$MARCAJ_REV" "$D/rev_f.sql"
  contine 'could not obtain lock' "$B_LOG" "B: revenirea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s"
  pasA R2b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  inchideA
  astept '2|5' "$(q "$STARE_F")" "20270204b intacta dupa revenirea refuzata"
  astept 0 "$(q "SELECT count(*) FROM public.ctc_carti WHERE proiect_id = $P6")" "cartea lui A nu exista (ROLLBACK)"
}

# ── c_rev_rollback ──
echo "c_rev_rollback: A ruleaza revenirea NECOMISA (ACCESS EXCLUSIVE pe tabelele noi); B o creare prin RPC → asteapta; A ROLLBACK → B 00000, 20270204b intacta"
{
  deschideA
  pasA R1a "BEGIN;" "$MARCAJ_REV" "\\i $D/rev_f.sql"; astept 00000 "$A_STARE" "A: revenirea executata, NECOMISA"
  pornesteB r1 "$(ca $U_ED)" "$(cre_sql "$(uuid)" "$P6" 'Cartea sase')"
  bariera 1
  pasA R1b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  asteaptaBtoate; rezB r1; astept 00000 "$B_STARE" "B: crearea dupa ROLLBACK-ul revenirii → trece"
  inchideA
  astept '2|5' "$(q "$STARE_F")" "20270204b intacta"
  astept '1|1' "$(q "SELECT (SELECT count(*) FROM public.ctc_carti WHERE proiect_id = $P6) || '|' || (SELECT count(*) FROM public.ctc_carte_configuratii k JOIN public.ctc_carti c ON c.id = k.carte_id WHERE c.proiect_id = $P6)")" "cartea P6 cu configuratia v1"
}

# ── c_retry_cheie ──
echo "c_retry_cheie: A crearea cu cheia K1 (P1) NECOMISA; B aceeasi cheie, aceeasi cerere (alb diferit) → asteapta CHEIA; A COMMIT → B acelasi rezultat"
{
  deschideA
  pasA K1a "BEGIN;" "$(ca $U_ED)" "$(cre_sql $K1 "$P1" 'Cartea unu')"; astept 00000 "$A_STARE" "A: cheia K1, NECOMISA"
  pornesteB k1 "$(ca $U_ED)" "$(cre_sql $K1 "$P1" '  Cartea unu ')"
  bariera 1
  astept 1 "$(q "SELECT count(*) FROM pg_stat_activity b WHERE b.application_name = 'cp_B_k1' AND b.wait_event_type = 'Lock' AND b.wait_event = 'transactionid'")" "B asteapta pe tranzactia lui A (cheia de intentie)"
  pasA K1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB k1; astept 00000 "$B_STARE" "B: retry cu aceeasi cheie si aceeasi cerere → trece"
  inchideA
  astept "$(q "SELECT (rezultat ->> 'carte_id') || '|1|1' FROM public.ctc_carte_intentii WHERE cheie = '$K1'")" "$B_REZULTAT" "B: ACELASI rezultat ca A (cartea, configuratia v1, regulile v1)"
  astept '1|1|1' "$(q "SELECT (SELECT count(*) FROM public.ctc_carti WHERE proiect_id = $P1) || '|' || (SELECT count(*) FROM public.ctc_carte_configuratii k JOIN public.ctc_carti c ON c.id = k.carte_id WHERE c.proiect_id = $P1) || '|' || (SELECT count(*) FROM public.ctc_pvla_reguli g WHERE g.proiect_id = $P1)")" "o singura carte / configuratie / versiune de reguli pe P1"
}

# ── c_cheie_alta ──
echo "c_cheie_alta: A crearea cu cheia K2 (P2) NECOMISA; B aceeasi cheie, ALTA denumire → asteapta; A COMMIT → B CT409"
{
  N0="$(q "$NUMARA")"
  deschideA
  pasA K2a "BEGIN;" "$(ca $U_ED)" "$(cre_sql $K2 "$P2" 'Cartea doi')"; astept 00000 "$A_STARE" "A: cheia K2, NECOMISA"
  pornesteB k2 "$(ca $U_ED)" "$(cre_sql $K2 "$P2" 'Alta denumire')"
  bariera 1
  pasA K2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB k2; astept CT409 "$B_STARE" "B: cheia folosita pentru alta cerere → CT409"
  contine 'folosită pentru altă cerere' "$B_MSG" "B: mesajul exact"
  inchideA
  astept 1 "$(q "SELECT count(*) FROM public.ctc_carti WHERE proiect_id = $P2")" "doar cartea lui A pe P2"
}

# ── c_unic_proiect ──
echo "c_unic_proiect: A crearea pe P3 NECOMISA; B ALTA cheie, tot pe P3 → asteapta (indexul unic pe proiect); A COMMIT → B 23505; cheia lui B nu ramane"
{
  KB="$(uuid)"
  deschideA
  pasA U1a "BEGIN;" "$(ca $U_ED)" "$(cre_sql "$(uuid)" "$P3" 'Cartea trei A')"; astept 00000 "$A_STARE" "A: cartea P3 NECOMISA"
  pornesteB u1 "$(ca $U_ED2)" "$(cre_sql "$KB" "$P3" 'Cartea trei B')"
  bariera 1
  pasA U1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB u1; astept 23505 "$B_STARE" "B: a doua carte pe P3 → 23505 (indexul unic ctc_carti_proiect_unic)"
  contine 'are deja o carte tehnică' "$B_MSG" "B: mesajul propriu al contractului, nu textul brut al constrangerii (handlerul traduce 23505 pe ctc_carti_proiect_unic)"
  inchideA
  astept '1|0' "$(q "SELECT (SELECT count(*) FROM public.ctc_carti WHERE proiect_id = $P3) || '|' || (SELECT count(*) FROM public.ctc_carte_intentii WHERE cheie = '$KB')")" "o singura carte pe P3; cheia lui B nescrisa"
}

# ── c_retry_acces ──
echo "c_retry_acces: A crearea cu cheia K4 (P4) NECOMISA; B aceeasi cheie si cerere → asteapta CHEIA; C restrange contul la PX + COMMIT; A COMMIT → B 42501 generic"
{
  deschideA
  pasA Y1a "BEGIN;" "$(ca $U_ED)" "$(cre_sql $K4 "$P4" 'Cartea patru')"; astept 00000 "$A_STARE" "A: cheia K4, NECOMISA"
  pornesteB y1 "$(ca $U_ED)" "$(cre_sql $K4 "$P4" 'Cartea patru')"
  bariera 1
  astept 1 "$(q "SELECT count(*) FROM pg_stat_activity b WHERE b.application_name = 'cp_B_y1' AND b.wait_event_type = 'Lock' AND b.wait_event = 'transactionid'")" "B asteapta pe tranzactia lui A (cheia de intentie)"
  q "INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('$U_ED', $PX, 'editor');" > /dev/null; ok $? "C: contul restrans la proiectul X (COMMIT, cat B asteapta)"
  pasA Y1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT (cererea originala, facuta cu acces)"
  asteaptaBtoate; rezB y1; astept 42501 "$B_STARE" "B: reincercarea dupa retragerea accesului → 42501 (RETRY reverifica accesul)"
  contine "$M_GEN" "$B_MSG" "B: mesajul generic al RPC-ului"
  astept 1 "$([ -z "$B_REZULTAT" ] || ! [[ "$B_REZULTAT" =~ ^[0-9]+\| ]] && echo 1 || echo 0)" "B: niciun rand intors"
  inchideA
  astept 1 "$(q "SELECT count(*) FROM public.ctc_carti WHERE proiect_id = $P4")" "cartea lui A (scrisa cu acces) ramane"
  q "DELETE FROM public.executie_acces_proiect WHERE profile_id = '$U_ED';" > /dev/null; ok $? "contul redevine nerestrans"
}

# ── c_cheie_retras (clasa 20270130b r6): cheia altei cereri, asteptata; accesul retras intre timp → 42501 generic, nu CT409 ──
echo "c_cheie_retras: A crearea cu cheia K5 (P5) NECOMISA; B aceeasi cheie, ALTA cerere → asteapta CHEIA; C restrange contul B la PX + COMMIT; A COMMIT → B 42501 generic (nu CT409)"
{
  deschideA
  pasA Z1a "BEGIN;" "$(ca $U_ED)" "$(cre_sql $K5 "$P5" 'Cartea cinci')"; astept 00000 "$A_STARE" "A: cheia K5, NECOMISA"
  pornesteB z1 "$(ca $U_ED)" "$(cre_sql $K5 "$P5" 'Alta cerere pe K5')"
  bariera 1
  astept 1 "$(q "SELECT count(*) FROM pg_stat_activity b WHERE b.application_name = 'cp_B_z1' AND b.wait_event_type = 'Lock' AND b.wait_event = 'transactionid'")" "B asteapta pe tranzactia lui A (cheia de intentie)"
  q "INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('$U_ED', $PX, 'editor');" > /dev/null; ok $? "C: contul restrans la proiectul X (COMMIT, cat B asteapta)"
  pasA Z1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT (cererea originala, facuta cu acces)"
  asteaptaBtoate; rezB z1; astept 42501 "$B_STARE" "B: alta cerere pe cheia lui A, dupa retragerea accesului → 42501 (handlerul incadrarii), nu CT409"
  contine "$M_GEN" "$B_MSG" "B: mesajul generic al RPC-ului"
  astept 0 "$(case "$B_MSG" in *folosit*|*cheia*) echo 1;; *) echo 0;; esac)" "B: nimic despre cheie in raspuns"
  inchideA
  astept 1 "$(q "SELECT count(*) FROM public.ctc_carti WHERE proiect_id = $P5")" "cartea lui A ramane"
  q "DELETE FROM public.executie_acces_proiect WHERE profile_id = '$U_ED';" > /dev/null; ok $? "contul redevine nerestrans"
}

if [ "$esec" = 0 ]; then echo "TOTUL OK"; else echo "ESEC: $esec asteptari nu se tin"; fi
exit 0
