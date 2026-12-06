#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270205a (CTC S4b: registrul PVLA + extinderile S0b a / b / c / d): sesiuni psql REALE, cu barieră explicită, pe un
# cluster PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta: aici a doua operație vine cât prima e încă necomisă și
# ține lock-urile (ACCESS EXCLUSIVE-ul migrării pe ctc_registru_documente / ctc_registru_serii, ACCESS EXCLUSIVE-ul revenirii, advisory-ul seriei + rândul
# seriei ținute de tipărirea unui pachet până la COMMIT, pachetul FOR UPDATE, PV-ul FOR UPDATE, cheia de intenție necomisă de sub PK).
# Tiparul: supabase/tests/20270131a_ctc_pvla_catalog_concurenta.sh (coproc + \warn + observator pe pg_stat_activity / pg_blocking_pids, fără sleep orb).
#
# CE ATINGE (exact):
#   * BAZA: creează <nume_baza_noua> (refuză dacă există) și o ȘTERGE la final (DROP DATABASE … WITH (FORCE)), inclusiv la întrerupere (trap).
#   * ROLURI la nivel de CLUSTER: anon, authenticated (NOLOGIN NOINHERIT), service_role (NOLOGIN NOINHERIT BYPASSRLS) — create DOAR dacă lipsesc și ȘTERSE la
#     final doar cele create aici → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da (NU pe clona de producție).
#   * FIȘIERE: un folder temporar (mktemp -d) cu SQL-ul extras și jurnalele; șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice.
# CE APLICĂ: scheletele S0a + S0b + S9a + S4b (izo_suduri la forma 20270117a) + _hr_azi() cu corpul din 20261018a (cerut de $stare$) + schimbările migrărilor S0a, S0b, S9a, S9a+, S6, S6+, 20270130b, S4a, 20270201a, 20270204b, 20270206a (de după
#   „END $stare$;” / „END $pre$;” până la postcondiții, extrase EXACT, FĂRĂ gărzile runnerului; 20270204b / 20270206a = straturile de sub 20270205a în ordinea
#   decisă de coordonator, 06.12.2026). Straturile cu LOCK static la începutul liniei + $stare$ (20270201a, 20270204b, 20270206a): LOCK-urile + $stare$ +
#   schimbările; 20270131a (lock-ul în $pre$, fără $stare$): lock-ul + citirea datelor din $pre$ într-un DO propriu, ca în probele ei. 20270205a: lock-urile
#   statice + citirea datelor din $stare$ (într-un DO propriu, cu lock_timeout 100ms ca $pre$) + schimbările până la postcondiții. Revenirea 20270205a: de la
#   primul „LOCK TABLE” până la final, cu marcajul runnerului pus de probă. Aplicarea completă prin runner e pasul SEPARAT al coordonatorului.
#
# CUM SE RULEAZĂ (coordonatorul; cere bash ≥ 4 (coproc), psql ≥ 13, python3, conectare ca superuser `postgres`):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres bash supabase/tests/20270205a_ctc_pvla_registru_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (linia `TOTUL OK`) ȘI curățenia a reușit; 1 = o așteptare nu se ține (`ESEC: …`) sau o curățenie a eșuat;
#   2 = refuz / folosire greșită. Verdictul unui wrapper = exit 0 + `grep -qx 'TOTUL OK'` + nicio linie `  NU `.
#
# SCENARII (așteptările scrise de mână din docs/ctc/S4_PVLA.md §2.6, §2.9 + antetul migrării):
#   c_mig_nowait       A: un PVRC emis prin S0b NECOMIS (ROW EXCLUSIVE pe ctc_registru_documente). B: migrarea → 55P03 IMEDIAT (LOCK … NOWAIT), nimic schimbat.
#   c_mig_vs_emite     A: migrarea NECOMISĂ (ACCESS EXCLUSIVE pe documente). B: un PVRC prin S0b → AȘTEAPTĂ. A COMMIT → B 00000 (ambalajul lasă PVRC-ul ca azi).
#   c_rev_nowait       A: o ciornă PVLA (RPC S4b) NECOMISĂ. B: revenirea → 55P03 IMEDIAT, nimic schimbat. A ROLLBACK.
#   c_rev_rollback     A: lock-urile revenirii (liniile ei LOCK TABLE, ACCESS EXCLUSIVE) într-o tranzacție VALIDĂ, NECOMISE. B: o ciornă PVLA → AȘTEAPTĂ. A ROLLBACK →
#                      B 00000; 20270205a intactă. Separat: revenirea întreagă pe baza cu date S4b = refuz P0001 (o tranzacție abandonată își eliberează lock-urile,
#                      deci refuzul nu poate fi folosit ca „lock ținut”).
#   c_pachet_serie     A: tipărirea pachetului (2 PV-uri) NECOMISĂ (advisory-ul + rândul seriei ținute). B: tipărirea unui PV singur, aceeași serie → AȘTEAPTĂ.
#                      A COMMIT → B 00000; numerele: A 721A, 722A consecutive, B 723A (nimic intercalat).
#   c_membru_vs_tip    A: tipărirea pachetului K2 NECOMISĂ. B: adăugarea unei ciorne în K2 → AȘTEAPTĂ (pachetul FOR UPDATE). A COMMIT → B 23514 (pachet tipărit).
#   c_corectura_anul   A: tipărirea corecturii documentului 721A NECOMISĂ (documentul vechi FOR UPDATE). B: anularea S0b a aceluiași document → AȘTEAPTĂ.
#                      A COMMIT → B 23514 (documentul e deja anulat de versiunea nouă); versiunea 2 e curentă.
#   c_interp_vs_tip    A: înlocuirea interpretării I1 a documentului 721A v2 NECOMISĂ (documentul FOR SHARE). B: tipărirea corecturii care RECONFIRMĂ I1 → AȘTEAPTĂ
#                      documentul vechi (FOR UPDATE, luat ÎNAINTEA validării finale). A COMMIT → B 23514 (I1 nu mai e activă), nimic tipărit; fără lock-ul dinainte,
#                      B ar fi validat pe I1 și ar fi tipărit fără ea (runda 1 Jakarinos, constatarea 2).
#   c_reconc_vs_decide A: reconcilierea sursei S NECOMISĂ (sursa FOR UPDATE). B: decizia „confirmat” pe ancora „varianta” a lui S → AȘTEAPTĂ sursa (FOR SHARE, luat
#                      ÎNAINTEA ancorei). A COMMIT → B 23514 (sursa reconciliată e înghețată), nimic scris (runda 2 Jakarinos).
#   c_pornire_vs_imp   A: pornirea seriei de la 720 NECOMISĂ (advisory-ul comun). B: promovarea unui act istoric 725A → AȘTEAPTĂ advisory-ul. A COMMIT → B 23514
#                      (peste ultimul de pe hârtie): fără advisory în trigger, B ar fi trecut.
#   c_retry_cheie      A: ciornă cu cheia K1 NECOMISĂ. B: aceeași cheie, aceeași cerere → AȘTEAPTĂ. A COMMIT → B ACELAȘI rând; un singur PV nou.
#   c_cheie_alta       A: ciornă cu cheia K2 NECOMISĂ. B: aceeași cheie, altă cerere → AȘTEAPTĂ. A COMMIT → B CT409.
#   c_acces_retras     A: rândul PV-ului FOR UPDATE. B (nerestrâns): editarea ciornei → trece de verificarea de la început, AȘTEAPTĂ. C restrânge contul B la alt
#                      proiect + COMMIT. A COMMIT → B 42501 generic (handlerul încadrării), nimic scris (nici cheia).
#   c_cheie_retras     A: ciornă cu cheia K3 NECOMISĂ. B: aceeași cheie, ALTĂ cerere → AȘTEAPTĂ CHEIA. C restrânge contul + COMMIT. A COMMIT → B 42501 generic
#                      (nu CT409), nimic despre cheie.
set -u
set -o pipefail

if [ "${CP_CLUSTER_DISPENSABIL:-}" != "da" ]; then
  echo "refuz: scriptul creeaza / sterge o baza si poate crea roluri la nivel de CLUSTER; ruleaza-l DOAR pe un cluster complet dispensabil, cu CP_CLUSTER_DISPENSABIL=da" >&2
  exit 2
fi
if [ $# -ne 1 ] || ! [[ "$1" =~ ^[a-z][a-z0-9_]{2,40}$ ]]; then echo "folosire: CP_CLUSTER_DISPENSABIL=da $0 <nume_baza_noua (a-z0-9_)>" >&2; exit 2; fi
BAZA="$1"
RADACINA="$(cd "$(dirname "$0")/../.." && pwd)"
MIGS=(20270122a_ctc_carte_schelet 20270123a_ctc_registru_documente 20270126a_ctc_wps_sudori 20270127a_ctc_poanson_separator 20270129a_ctc_subtraversari
      20270130a_ctc_subtraversari_tcf_planse 20270130b_ctc_acces_proiect_carte 20270131a_ctc_pvla_catalog 20270201a_ctc_citire_proiect_carte
      20270204b_ctc_implicite_profil_carte 20270206a_ctc_implicite_v2_checklist_unic)
MIG_S4B="$RADACINA/supabase/migrations/20270205a_ctc_pvla_registru.sql"
REV_S4B="$RADACINA/supabase/revenire/20270205a_ctc_pvla_registru_ROLLBACK.sql"
SCH_A="$RADACINA/supabase/tests/20270122a_ctc_carte_schelet_schelet.sql"
SCH_B="$RADACINA/supabase/tests/20270123a_ctc_registru_documente_schelet.sql"
SCH_C="$RADACINA/supabase/tests/20270126a_ctc_wps_sudori_schelet.sql"
SCH_D="$RADACINA/supabase/tests/20270205a_ctc_pvla_registru_schelet.sql"
for f in "$MIG_S4B" "$REV_S4B" "$SCH_A" "$SCH_B" "$SCH_C" "$SCH_D"; do [ -r "$f" ] || { echo "lipseste $f" >&2; exit 2; }; done
for m in "${MIGS[@]}"; do [ -r "$RADACINA/supabase/migrations/$m.sql" ] || { echo "lipseste $m" >&2; exit 2; }; done
command -v python3 > /dev/null || { echo "refuz: python3 lipseste (extragerea SQL-ului)" >&2; exit 2; }
export PGCLIENTENCODING=UTF8

PSM=(psql -X -q -w -v ON_ERROR_STOP=1 -d postgres)
VERS_CLIENT="$(psql --version 2>/dev/null | sed -n 's/^psql (PostgreSQL) \([0-9]*\).*/\1/p')"
if [ -z "$VERS_CLIENT" ] || [ "$VERS_CLIENT" -lt 13 ]; then echo "refuz: psql >= 13; gasit: $(psql --version 2>&1)" >&2; exit 2; fi
PRE="$("${PSM[@]}" -tAc "SELECT current_setting('server_version_num')::int >= 170000, current_user = 'postgres', (SELECT rolsuper FROM pg_roles WHERE rolname = current_user), EXISTS (SELECT 1 FROM pg_database WHERE datname = '$BAZA')" 2>&1 | tr -d '[:space:]')"
case "$PRE" in
  t\|t\|t\|f) ;;
  t\|t\|t\|t) echo "refuz: baza $BAZA exista deja (aleg alt nume; nu sterg nimic existent)" >&2; exit 2;;
  *) echo "refuz: cere PostgreSQL >= 17, current_user = postgres, superuser (primit: $PRE)" >&2; exit 2;;
esac
ROL_ALTFEL="$("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' ' ORDER BY rolname), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') AND (rolsuper OR rolinherit OR rolcanlogin OR rolbypassrls IS DISTINCT FROM (rolname = 'service_role'))")"
if [ -n "$ROL_ALTFEL" ]; then echo "refuz: rolurile existente $ROL_ALTFEL au alte atribute decat scheletul (superuser / INHERIT / LOGIN / BYPASSRLS); nu le ating" >&2; exit 2; fi

D="$(mktemp -d -t cp_s4b_XXXXXX)"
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
# ED = editor CTC (MP-ul proiectului: angajatul 9201); ED2 = editor CTC fără angajat; CT = editor CTC + responsabil CTC (angajatul 9202); RT = viewer CTC + RTE (9203); angajatul 9204 = șef de șantier
U_ED=00000000-0000-4000-8000-0000000008a1; U_ED2=00000000-0000-4000-8000-0000000008a2; U_CT=00000000-0000-4000-8000-0000000008a3; U_RT=00000000-0000-4000-8000-0000000008a4
PA=932; CA=132; E_MP=9201; E_CTC=9202; E_RTE=9203; E_SEF=9204; TR=9301; SUD=9401; IMP=9501
K1=11111111-1111-4111-8111-111111111203; K2=22222222-2222-4222-8222-222222222203; K3=33333333-3333-4333-8333-333333333203
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }
uuid() { python3 -c 'import uuid; print(uuid.uuid4())'; }
# ciorna LANSARE pe fir curent: <cheie> <pvla|NULL> <versiune|NULL> <de_la_m> <pana_la_m> [observatii]
ciorna_sql() { printf "SELECT (p).id || '|' || (p).versiune FROM (SELECT public.fn_ctc_pvla_ciorna_salveaza('%s'::uuid, $CA, %s, %s, jsonb_build_object('unitate_id', (SELECT id FROM public.ctc_carte_unitati WHERE carte_id = $CA AND cod = 'T1'), 'lant', 'fir_curent', 'faza_cod', 'LANSARE', 'obiect', 'conducta', 'data_inceput', '2026-05-14', 'data_sfarsit', '2026-05-14', 'localizare', jsonb_build_object('tip', 'interval', 'segmente', jsonb_build_array(jsonb_build_object('de_la_m', %s, 'pana_la_m', %s))), 'cantitati', jsonb_build_object('L_m', %s - %s), 'teava', jsonb_build_object('dn', 600, 'de_mm', 610, 'grosimi_mm', jsonb_build_array(7.1), 'marca', 'L360NE'), 'planse', jsonb_build_array('Schema T1'), 'proiect_nr', 'P-1', 'proiectant_participare', 'nu_se_aplica', 'observatii', %s)) AS p) x;" "$1" "$2" "$3" "$4" "$5" "$5" "$4" "${6:-NULL}"; }
SETARI="'{\"plansa_pvla\": \"plansa_unitatii\", \"forma_tabel_sudura\": \"grupat_pe_echipe\", \"locul_probelor\": \"intercalate\", \"cuplari_dupa_proba_finala\": \"da\", \"inchidere_dupa_proba_finala\": \"da\", \"locul_etalonarilor\": \"langa_proba\", \"isc_pe_fd\": \"dupa_program_avizat\", \"informare_autoritati\": \"ceruta\", \"pachet_proba\": \"cerut\", \"pachet_lansare\": \"cerut\", \"numerotare\": {\"pvrc\": \"serie_comuna_proiect_volum\", \"pvla\": \"serie_comuna_proiect_volum\", \"pv_proba\": \"serie_comuna_proiect_volum\", \"fd_proba\": \"registrul_constructorului\", \"pvv\": \"fara_numar\", \"tabel_sudura\": \"numerotare_proprie\", \"buletin_vt\": \"numerotare_proprie\", \"decizie\": \"dezactivat\"}, \"volume\": [\"conducta\"]}'::jsonb"
PROFIL="(SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1)"
# starea 20270205a: tabelele S4b | funcțiile S4b
# starea 20270205a: tabelele S4b (13) | funcțiile fn_ctc_ NOI = cele din AFARA listei exacte `v_straine` a migrării (cele 122 de dinaintea ei: 116 de după 20270201a +
#   5 din 20270204b + 1 din 20270206a), extrasă din textul migrării de pasul Python ($D/straine.sql) — NU „totalul minus 122”: scheletele nu aduc toate funcțiile
#   producției (4 fn_ctc_autorizati* lipsesc), deci totalul nu e un numitor (runda 5 Jakarinos) → '13|46' după aplicare, '0|0' înainte. STARE_03 se definește după extragere.
TABELE_S4B="('ctc_pvla', 'ctc_pvla_suduri', 'ctc_pvla_interpretari', 'ctc_pvla_anexe', 'ctc_pvla_pachete', 'ctc_pvla_bife_externe', 'ctc_pvla_artefacte', 'ctc_pvla_sabloane', 'ctc_pvla_import_surse', 'ctc_pvla_import_randuri', 'ctc_pvla_registru_intentii', 'ctc_carte_semnatari_externi', 'ctc_registru_serii_continuare')"
# cele 6 funcții ale straturilor 20270204b / 20270206a (în lista exactă; S4b le cere în $pre$ cu corpurile livrate): trebuie să fie în bază înaintea scenariilor
FN_STRATURI="('fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza', 'fn_ctc_checklist_completeaza')"

# ── 0. rolurile (doar cele care lipsesc), baza, scheletele, schimbările straturilor de sub S4b ──
echo "0. baza de unica folosinta: scheletele S0a + S0b + S9a + S4b (izo_suduri 20270117a), schimbarile S0a, S0b, S9a, S9a+, S6, S6+, 20270130b, S4a, 20270201a, 20270204b, 20270206a (fara garzile runnerului); 20270205a extrasa pentru scenarii"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' '), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')") "
for r in anon authenticated service_role; do
  case "$EXISTENTE" in *" $r "*) continue;; esac
  case "$r" in service_role) atr='NOLOGIN NOINHERIT BYPASSRLS';; *) atr='NOLOGIN NOINHERIT';; esac
  if "${PSM[@]}" -c "CREATE ROLE \"$r\" $atr" > /dev/null; then ROLURI_CREATE+=("$r"); else echo "refuz: CREATE ROLE $r a esuat" >&2; exit 2; fi
done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
if "${PSM[@]}" -c "CREATE DATABASE \"$BAZA\"" > /dev/null; then BAZA_CREATA=1; ok 0 "CREATE DATABASE $BAZA"; else echo "refuz: CREATE DATABASE $BAZA a esuat" >&2; exit 2; fi
python3 - "$D" "$RADACINA" "$SCH_A" "$SCH_B" "$SCH_C" "$SCH_D" "$MIG_S4B" "$REV_S4B" "${MIGS[@]}" <<'PY'
import sys, re
d, rad, sch_a, sch_b, sch_c, sch_d, mig_s4b, rev_s4b = sys.argv[1:9]
migs = sys.argv[9:]
citeste = lambda p: open(p, encoding='utf-8').read().replace('\r', '')
open(d + '/schelet.sql', 'w', encoding='utf-8').write('\n'.join(citeste(p) for p in (sch_a, sch_b, sch_c, sch_d)))
INTERZIS = ('DO $pre$', 'DO $stare$', 'DO $post$', "current_setting('gazpet.livrare_migrare'", "current_setting('gazpet.plafon_tranzactie'", 'ag_ina_')
def sectiune(t, nume):
    # schimbările = de după ultimul „END $stare$;” (sau „END $pre$;”, la migrările fără $stare$) până la titlul „-- ─── N. Postcondi…”
    m = re.search(r'\n-- ─── [0-9]+\. Postcondi', t)
    if not m: sys.exit(nume + ': titlul postconditiilor lipseste')
    inc = max(t.rfind('\nEND $stare$;\n', 0, m.start()), t.rfind('\nEND $pre$;\n', 0, m.start()))
    if inc < 0: sys.exit(nume + ': inceputul schimbarilor lipseste')
    inc = t.index('\n', inc + 1) + 1
    s = t[inc:m.start() + 1]
    for x in INTERZIS:
        if x in s: sys.exit(nume + ': sectiunea extrasa contine o garda a runnerului: ' + x)
    return s
# 20270130b nu are $stare$: LOCK-ul static + corpurile (aceeași extragere ca proba ei)
def sectiune_130b(t):
    LOCK = 'LOCK TABLE public.ctc_carti IN SHARE ROW EXCLUSIVE MODE NOWAIT;'
    if t.count('\n' + LOCK + '\n') != 1: sys.exit('20270130b: LOCK-ul static nu apare exact o data')
    i = t.index('\n-- ─── 2. Corpurile noi'); i = t.index('\n', i + 1) + 1
    j = t.index('\n-- ─── 3. Postcondi')
    s = "SET LOCAL lock_timeout = '100ms';\n" + LOCK + '\n' + t[i:j + 1]
    if s.count('CREATE OR REPLACE FUNCTION public.') != 15: sys.exit('20270130b extrasa: astepta 15 functii')
    return s
# 20270201a / 20270204b / 20270206a / 20270205a au LOCK-uri statice la începutul liniei, ÎNAINTEA $stare$: LOCK-urile + $stare$ (fără gărzile runnerului, într-un DO
# propriu) + schimbările. (20270131a NU e aici: lock-ul ei stă în $pre$ și n-are $stare$ → cu_lock_pre; prima rulare pe PG real, 06.12.2026, a picat exact pe asta.)
GARZI_STARE = ("current_setting('gazpet.livrare_migrare'", "current_setting('gazpet.plafon_tranzactie'", 'ag_ina_')
def cu_lock(t, nume):
    locks = [l for l in t.split('\n') if l.startswith('LOCK TABLE ')]
    if not locks: sys.exit(nume + ': fara LOCK TABLE static la inceputul liniei')
    if t.count('\nDO $stare$\n') != 1 or t.count('\nEND $stare$;\n') != 1: sys.exit(nume + ': blocul $stare$ nu apare exact o data (migrarile fara $stare$ merg pe cu_lock_pre / sectiune)')
    a = t.index('\nDO $stare$\n'); b = t.index('\nEND $stare$;\n')
    if b < a: sys.exit(nume + ': END $stare$ inaintea lui DO $stare$')
    stare = t[a + 1:b + len('\nEND $stare$;\n')]
    for x in GARZI_STARE:
        if x in stare: sys.exit(nume + ': $stare$ contine o garda a runnerului: ' + x)
    return "SET LOCAL lock_timeout = '100ms';\nSET LOCAL search_path = public, pg_temp;\n" + '\n'.join(locks) + '\n' + stare + sectiune(t, nume)
# 20270131a (S4a): LOCK-ul static e indentat în DO $pre$ (după marcajul „-- L01 / L06 / L14: lock-ul”) și migrarea n-are $stare$: lock-ul + citirea datelor
# din $pre$ (de la marcaj până la „END $pre$;”) într-un DO propriu, cu lock_timeout 100ms ca $pre$ — EXACT extragerea din probele ei de concurență
# (supabase/tests/20270131a_…_concurenta.sh, 20270201a, 20270204b, 20270206a) — apoi schimbările până la postcondiții
def cu_lock_pre(t, nume):
    INC = '  -- L01 / L06 / L14: lock-ul'
    if t.count(INC) != 1: sys.exit(nume + ': marcajul lock-ului din $pre$ nu apare exact o data')
    if t.count('\nEND $pre$;\n') != 1: sys.exit(nume + ': END $pre$ nu apare exact o data')
    if '\nDO $stare$\n' in t: sys.exit(nume + ': are $stare$; se asteapta o migrare fara $stare$ (altfel cu_lock)')
    a = t.index(INC); b = t.index('\nEND $pre$;\n')
    if b < a: sys.exit(nume + ': END $pre$ inaintea marcajului lock-ului')
    lock = t[a:b + 1]
    if lock.count('\n  LOCK TABLE ') != 1: sys.exit(nume + ': partea de lock din $pre$ nu contine exact un LOCK TABLE')
    for x in GARZI_STARE:
        if x in lock: sys.exit(nume + ': partea de lock din $pre$ contine o garda a runnerului: ' + x)
    return ("DO $lock$\nBEGIN\n  PERFORM set_config('lock_timeout', '100ms', true);\n  PERFORM set_config('search_path', 'public, pg_temp', true);\n" + lock + "END $lock$;\n"
            + sectiune(t, nume))
out = []
for m in migs:
    t = citeste(rad + '/supabase/migrations/' + m + '.sql')
    if m.startswith('20270130b'): s = sectiune_130b(t)
    elif m.startswith('20270131a'): s = cu_lock_pre(t, m)
    elif m.startswith(('20270201a', '20270204b', '20270206a')): s = cu_lock(t, m)
    else: s = sectiune(t, m)
    open(d + '/' + m + '.sql', 'w', encoding='utf-8').write(s); out.append('%s %d' % (m[:9], len(s)))
MS = citeste(mig_s4b)
# _hr_azi(): scheletul S0a are un ÎNLOCUITOR (SELECT current_date), dar $stare$ al 20270205a cere corpul de PRODUCȚIE (amprenta din AMPRENTE DEPENDINTE) →
# corpul VERBATIM din 20261018a (sursa independentă, ca scripts/pglite/test_ctc_pvla_registru_local.mjs), aplicat după schelete; md5-ul se verifică aici față de
# amprenta cerută de migrare (prima rulare pe PG real, 06.12.2026: fără el, c_mig_vs_emite pica cu P0001 „functiile chemate … (public._hr_azi())”)
import hashlib
HR = citeste(rad + '/supabase/migrations/20261018a_hr_decizii_registru.sql')
mh = re.search(r'^CREATE FUNCTION public\._hr_azi\(\) RETURNS date\nLANGUAGE sql STABLE SET search_path = public, pg_temp\nAS \$f\$(.*?)\$f\$;\n', HR, re.M | re.S)
if not mh: sys.exit('20261018a: definitia _hr_azi() nu are forma asteptata')
ma = re.search(r"\('public\._hr_azi\(\)', '([0-9a-f]{32})'\)", MS)
if not ma: sys.exit('20270205a: amprenta _hr_azi() lipseste din AMPRENTE DEPENDINTE')
if hashlib.md5(mh.group(1).encode('utf-8')).hexdigest() != ma.group(1): sys.exit('20261018a: corpul _hr_azi() nu are amprenta ceruta de 20270205a (%s)' % ma.group(1))
open(d + '/hr_azi.sql', 'w', encoding='utf-8').write('CREATE OR REPLACE FUNCTION public._hr_azi() RETURNS date LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$' + mh.group(1) + '$f$;\n')
# lista exactă v_straine din $stare$ (prima apariție; aceeași în $post$): numitorul funcțiilor „noi” din STARE_03
ms = re.search(r'v_straine constant text\[\] := ARRAY\[([^\]]*)\]', MS)
if not ms: sys.exit('20270205a: v_straine lipseste din migrare')
straine = re.sub(r'\s+', ' ', ms.group(1)).strip()
nume = re.findall(r"'(fn_ctc_[a-z0-9_]+)'", straine)
if len(nume) != 122 or len(set(nume)) != 122: sys.exit('20270205a: v_straine nu are 122 de nume distincte (%d)' % len(nume))
for f in ('fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza', 'fn_ctc_checklist_completeaza'):
    if f not in nume: sys.exit('20270205a: v_straine nu contine functia stratului ' + f)
open(d + '/straine.sql', 'w', encoding='utf-8').write('ARRAY[' + straine + ']')
s4b = cu_lock(MS, '20270205a')
for obligatoriu in ('CREATE TABLE public.ctc_pvla (', 'CREATE OR REPLACE FUNCTION public.fn_ctc_registru_emite(', 'CREATE FUNCTION public.fn_ctc_pvla_pachet_tipareste('):
    if obligatoriu not in s4b: sys.exit('sectiunea 20270205a extrasa nu contine: ' + obligatoriu)
if s4b.count('LOCK TABLE ') != 2: sys.exit('20270205a: astepta 2 LOCK TABLE')
open(d + '/mig_s4b.sql', 'w', encoding='utf-8').write(s4b)
RS = citeste(rev_s4b)
if RS.count('\nLOCK TABLE ') != 2: sys.exit('revenirea: LOCK TABLE nu apare exact de doua ori')
rev = RS[RS.index('\nLOCK TABLE ') + 1:]
if 'DO $pre$' in rev or 'DROP TABLE public.ctc_pvla;' not in rev: sys.exit('revenirea extrasa: forma neasteptata')
open(d + '/rev_s4b.sql', 'w', encoding='utf-8').write(rev)
# DOAR lock-urile revenirii (exact liniile ei LOCK TABLE), pentru c_rev_rollback: tinute intr-o tranzactie VALIDA (o tranzactie abandonata de o eroare isi elibereaza lock-urile)
rev_locks = [l for l in rev.split('\n') if l.startswith('LOCK TABLE ')]
if len(rev_locks) != 2: sys.exit('revenirea: astepta exact 2 linii LOCK TABLE')
open(d + '/rev_locks.sql', 'w', encoding='utf-8').write("SET LOCAL lock_timeout = '100ms';\n" + '\n'.join(rev_locks) + '\n')
print('     extras: ' + ', '.join(out) + ', 20270205a %d, revenirea %d caractere' % (len(s4b), len(rev)))
PY
ok $? "SQL-ul extras (scheletele, schimbarile straturilor, 20270205a cu lock-urile, lista exacta v_straine, revenirea)"
[ "$esec" = 0 ] || exit 1
STRAINE_SQL="$(cat "$D/straine.sql")"
case "$STRAINE_SQL" in "ARRAY['fn_ctc_"*"']") ;; *) echo "refuz: lista v_straine extrasa are forma neasteptata" >&2; exit 2;; esac
STARE_03="SELECT (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname IN $TABELE_S4B) || '|' || (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_ctc\\_%' AND proname <> ALL ($STRAINE_SQL))"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/schelet.sql" > /dev/null; ok $? "scheletele (S0a + S0b + S9a + S4b: izo_suduri cu izo_suduri_dosar_ck din 20270117a)"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/hr_azi.sql" > /dev/null; ok $? "_hr_azi() cu corpul de productie (20261018a; amprenta ceruta de \$stare\$ al 20270205a, verificata la extragere)"
for m in "${MIGS[@]}"; do psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/$m.sql" > /dev/null; ok $? "schimbarea ${m:0:9} (o tranzactie)"; done
astept '0|0' "$(q "$STARE_03")" "starea de pornire = 20270206a (nicio fn_ctc_ in afara listei exacte a celor 122, fara S4b)"
astept '6|1|1' "$(q "SELECT (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN $FN_STRATURI) || '|' || (to_regclass('public.v_ctc_config_implicite_active') IS NOT NULL)::int || '|' || (SELECT count(*) FROM public.ctc_config_implicite WHERE versiune = 2)")" "straturile 20270204b + 20270206a prezente (cele 6 functii, vederea activa, implicitele v2)"
echo "     fn_ctc_ in baza: $(q "SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_ctc\\_%'") (scheletele nu aduc toate cele 122 ale productiei; numitorul e lista exacta, nu totalul)"
[ "$esec" = 0 ] || exit 1

# ── fixturile: conturi, proiect, carte cu configurație + unitate T1 (RPC S0a), reguli S4a, text aprobat LANSARE (D12), seria istorică A, decizii HR, rubrica CTC ──
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<SQL > /dev/null
INSERT INTO auth.users (id) VALUES ('$U_ED'), ('$U_ED2'), ('$U_CT'), ('$U_RT');
INSERT INTO public.employees (id, name) OVERRIDING SYSTEM VALUE VALUES ($E_MP, 'SINTETIC MP'), ($E_CTC, 'SINTETIC CTC'), ($E_RTE, 'SINTETIC RTE'), ($E_SEF, 'SINTETIC SEF');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc, employee_id) VALUES ('$U_ED', 'EDITOR A', 'manager_santier', false, true, $E_MP),
  ('$U_ED2', 'EDITOR B', 'manager_santier', false, true, NULL), ('$U_CT', 'CTC', 'manager_santier', false, true, $E_CTC), ('$U_RT', 'RTE', 'manager_santier', false, true, $E_RTE);
INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true) ON CONFLICT (key) DO NOTHING;
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$U_ED', 'ctc', 'editor'), ('$U_ED2', 'ctc', 'editor'), ('$U_CT', 'ctc', 'editor'), ('$U_RT', 'ctc', 'viewer');
INSERT INTO public.executie_proiecte (id, cod_intern, nume, mp_employee_id) OVERRIDING SYSTEM VALUE VALUES ($PA, 'TEST-S4B-A', 'Proiect A', $E_MP);
INSERT INTO public.executie_tronsoane (id, proiect_id, cod, km_start_m, km_end_m) OVERRIDING SYSTEM VALUE VALUES ($TR, $PA, 'T1', 0, 12500);
INSERT INTO public.izo_dosar_importuri (id, proiect_id, tronson_id, import_id, format, fisier, foaie, fisier_sha256, payload_sha256, amprenta_plan, motiv, n_randuri, creat_de) OVERRIDING SYSTEM VALUE
  VALUES ($IMP, $PA, $TR, 'cp-s4b-1', 'centralizator_dwg', 'cp_s4b.xlsx', 'CP', repeat('a', 64), repeat('b', 64), repeat('c', 64), 'concurenta S4b', 1, '$U_ED');
INSERT INTO public.izo_suduri (id, proiect_id, tronson_id, nr, tip_sudura, stare, poanson, sursa, dosar_import_id) OVERRIDING SYSTEM VALUE VALUES ($SUD, $PA, $TR, 1, 'linie', 'aprobata', 'AB1', 'dosar', $IMP);
INSERT INTO public.ctc_carti (id, proiect_id, denumire_obiectiv) OVERRIDING SYSTEM VALUE VALUES ($CA, $PA, 'Cartea A');
INSERT INTO public.hr_decizii_tipuri (cod, denumire, eticheta_functie, nivel, autorizatie_ceruta, rol_cod, unic_activ, camp_efect)
  VALUES ('SEF_SANTIER', 'Sef santier', 'Sef de santier', 'proiect', 'nu', 'sef_santier', true, 'sef_santier_employee_id') ON CONFLICT (cod) DO NOTHING;
INSERT INTO public.hr_decizii (origine, tip_cod, eticheta_functie, nivel, employee_id, proiect_id, an, numar, data_efect, stare, creat_de)
  VALUES ('import', 'RTE', 'RTE', 'proiect', $E_RTE, $PA, 2099, 99203, DATE '2026-01-01', 'emisa', '$U_ED'),
         ('import', 'SEF_SANTIER', 'Sef de santier', 'proiect', $E_SEF, $PA, 2099, 99204, DATE '2026-01-01', 'emisa', '$U_ED');
INSERT INTO public.ctc_responsabili (employee_id, de_la, motiv, creat_de) VALUES ($E_CTC, DATE '2025-01-01', 'concurenta S4b', '$U_ED');
SELECT set_config('request.jwt.claim.sub', '$U_ED', true);
SELECT public.fn_ctc_config_noua($CA, $PROFIL, $SETARI, 'concurenta S4b');
SELECT public.fn_ctc_unitate_adauga($CA, 'tronson', 'T1', 'Tronsonul 1', 'conducta', 'interval_km', 0, 12500, NULL, $TR, 'normala');
SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), $CA, NULL, '{"montaj_echivalat_lansare": "permis_pana_la", "montaj_echivalat_pana_la": "2026-01-31", "pat_cerut": "F_si_L", "restante_ciorne": "erp", "toleranta_lungime_pct": "necunoscut", "anunt_10_zile": "verificat", "serie_pvla": "continua_serie_istorica"}'::jsonb, 'implicitele');
SELECT public.fn_ctc_registru_serie_istorica(gen_random_uuid(), $CA, 'conducta', 'A', 'seria istorica A');
SELECT set_config('request.jwt.claim.sub', '$U_CT', true);
SELECT public.fn_ctc_pvla_text_propune(gen_random_uuid(), $CA, 'fir_curent', 'LANSARE', 'conducta', 'lansare Dn{dn}, L = {L_m} m – TRONSON {tronson}', 'Lansarea s-a realizat.', 'astuparea santului', 'propunere');
SELECT set_config('request.jwt.claim.sub', '$U_RT', true);
SELECT public.fn_ctc_pvla_text_decide(gen_random_uuid(), (SELECT max(id) FROM public.ctc_pvla_texte), 'propus', 'confirma_rte', NULL);
SELECT set_config('request.jwt.claim.sub', '$U_ED', true);
SELECT public.fn_ctc_pvla_text_decide(gen_random_uuid(), (SELECT max(id) FROM public.ctc_pvla_texte), 'aprobat_ctc_rte', 'aproba', NULL);
SQL
ok $? "fixturile (carte cu configuratie + T1, reguli S4a, text LANSARE aprobat, seria istorica A, CTC / RTE / sef de santier)"
[ "$esec" = 0 ] || exit 1
SERIE_A="$(q "SELECT id FROM public.ctc_registru_serii WHERE carte_id = $CA AND istorica")"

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
# fiecare wait își păstrează codul (L25: un psql întrerupt / picat la conectare nu e „fără răspuns”, e ESEC); ON_ERROR_STOP=0 → psql iese 0 și la erorile SQL așteptate
asteaptaBtoate() { local p c; for p in "${B_PIDS[@]}"; do wait "$p" 2>/dev/null; c=$?; [ "$c" = 0 ] || { echo "  NU  sesiunea B (pid $p) a iesit cu codul $c (psql intrerupt / picat), nu cu 0"; esec=$((esec + 1)); }; done; B_PIDS=(); }
rezB() {   # <eticheta> → B_STARE, B_MSG, B_REZULTAT, B_COMMIT
  local e="$1"
  { echo "── B_$e ──"; cat "$D/B_$e.log"; } >> "$B_TOT"
  B_STARE="$(sed -n 's/^B_REZ //p' "$D/B_$e.log" | tail -n 1)"; [ -n "$B_STARE" ] || B_STARE='FARA_MARCAJ'
  B_MSG="$(sed -n 's/^B_MSG //p' "$D/B_$e.log" | tail -n 1)"
  B_REZULTAT="$(grep -v '^B_' "$D/B_$e.log" | grep -v '^$' | grep -v '^SET$' | tail -n 1)"
  # marcajul FINAL (după COMMIT): sesiunea și-a încheiat tranzacția — COMMIT reușit (00000) la operațiile reușite; la cele refuzate, COMMIT-ul pe tranzacția
  # abandonată = ROLLBACK, tot 00000. Lipsa marcajului (sesiune întreruptă după B_REZ) sau orice alt cod = ESEC (L18 / L25), nu rezultat acceptat tăcut.
  B_COMMIT="$(sed -n 's/^B_COMMIT //p' "$D/B_$e.log" | tail -n 1)"; [ -n "$B_COMMIT" ] || B_COMMIT='FARA_MARCAJ'
  if [ "$B_COMMIT" != 00000 ]; then echo "  NU  B_$e: marcajul final B_COMMIT = $B_COMMIT (astepta 00000: tranzactia B incheiata; sesiune intrerupta dupa B_REZ sau COMMIT esuat)"; esec=$((esec + 1)); fi
}
ruleazaB_fisier() {   # <eticheta> <prolog> <fisier> — migrare / revenire ca sesiune separată, ON_ERROR_STOP=1, ROLLBACK la final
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
  r="$(psql -X -q -w -d "$BAZA" -tAc "DO \$o\$ DECLARE i int := 0; BEGIN LOOP PERFORM pg_stat_clear_snapshot(); EXIT WHEN (SELECT count(*) FROM pg_stat_activity b WHERE b.datname = current_database() AND b.application_name LIKE 'cp\_B\_%' AND b.wait_event_type = 'Lock') >= $n AND EXISTS (SELECT 1 FROM pg_stat_activity b, pg_stat_activity a WHERE b.application_name LIKE 'cp\_B\_%' AND a.application_name = 'cp_A' AND a.pid = ANY (pg_blocking_pids(b.pid))); i := i + 1; IF i > 600 THEN RAISE EXCEPTION 'bariera: sesiunile B nu au ajuns sa astepte in 60 s'; END IF; PERFORM pg_sleep(0.1); END LOOP; RAISE NOTICE 'BARIERA_OK'; END \$o\$;" 2>&1 | sed -n 's/^NOTICE:  //p' | tail -n 1)"
  astept BARIERA_OK "$r" "observatorul: $n sesiuni B asteapta pe Lock, blocate de A (pg_blocking_pids)"
}

# ── c_mig_nowait ──
echo "c_mig_nowait: A emite un PVRC prin S0b NECOMIS (ROW EXCLUSIVE pe documente); B ruleaza migrarea → 55P03 imediat (LOCK NOWAIT), nimic schimbat"
{
  deschideA
  pasA M0a "BEGIN;" "$(ca $U_ED)" "SELECT (public.fn_ctc_registru_emite(gen_random_uuid(), $CA, 'p2_pvrc_unitate', (SELECT id FROM public.ctc_carte_unitati WHERE carte_id = $CA AND cod = 'T1'), NULL, NULL, false)).id;"
  astept 00000 "$A_STARE" "A: PVRC emis, NECOMIS"
  ruleazaB_fisier mig0 "" "$D/mig_s4b.sql"
  contine 'could not obtain lock' "$B_LOG" "B: migrarea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s (nu asteapta scrierea)"
  pasA M0b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  inchideA
  astept '0|0' "$(q "$STARE_03")" "20270205a neaplicata dupa refuz"
}

# ── c_mig_vs_emite ──
echo "c_mig_vs_emite: A aplica 20270205a NECOMIS (ACCESS EXCLUSIVE pe documente); B un PVRC prin S0b → asteapta; A COMMIT → B 00000 (ambalajul lasa PVRC-ul ca azi)"
{
  deschideA
  pasA V1a "BEGIN;" "\\i $D/mig_s4b.sql"; astept 00000 "$A_STARE" "A: 20270205a executata, NECOMISA"
  pornesteB v1 "$(ca $U_ED2)" "SELECT (public.fn_ctc_registru_emite(gen_random_uuid(), $CA, 'p2_pvrc_unitate', (SELECT id FROM public.ctc_carte_unitati WHERE carte_id = $CA AND cod = 'T1'), NULL, NULL, false)).stare;"
  bariera 1
  pasA V1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB v1; astept 00000 "$B_STARE" "B: PVRC-ul prin S0b trece dupa COMMIT-ul migrarii"
  astept ciorna "$B_REZULTAT" "B: PVRC ciorna (ambalajul = comportament S0b neschimbat)"
  inchideA
  astept '13|46' "$(q "$STARE_03")" "20270205a aplicata (13 tabele, 46 de functii noi)"
  astept 23514 "$(q "DO \$x\$ BEGIN PERFORM set_config('request.jwt.claim.sub', '$U_ED', true); PERFORM public.fn_ctc_registru_emite(gen_random_uuid(), $CA, 'p2_pvla', (SELECT id FROM public.ctc_carte_unitati WHERE carte_id = $CA AND cod = 'T1'), NULL, NULL, false); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'COD %', SQLSTATE; END \$x\$;" 2>&1 | sed -n 's/^NOTICE:  COD //p')" "un PVLA prin S0b dupa migrare = 23514 (ruta S4)"
}

# ── fixturile S4b (prin RPC-uri): semnatarul extern, șablonul aprobat (D12), pornirea seriei de la 720 ──
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<SQL > /dev/null
SELECT set_config('request.jwt.claim.sub', '$U_ED', true);
SELECT public.fn_ctc_pvla_semnatar_extern_adauga(gen_random_uuid(), $CA, 'diriginte', 'conducta', 'DIRIGINTE UNU', DATE '2025-01-01', NULL, 'contract');
SELECT set_config('request.jwt.claim.sub', '$U_CT', true);
SELECT public.fn_ctc_pvla_sablon_propune(gen_random_uuid(), $CA, 'sabloane/pvla/$CA/v1.docx', repeat('a', 64), false, 'formularul');
SELECT set_config('request.jwt.claim.sub', '$U_RT', true);
SELECT public.fn_ctc_pvla_sablon_decide(gen_random_uuid(), (SELECT max(id) FROM public.ctc_pvla_sabloane), 'propus', 'confirma_rte', NULL);
SELECT set_config('request.jwt.claim.sub', '$U_ED', true);
SELECT public.fn_ctc_pvla_sablon_decide(gen_random_uuid(), (SELECT max(id) FROM public.ctc_pvla_sabloane), 'aprobat_ctc_rte', 'aproba', NULL);
SELECT set_config('request.jwt.claim.sub', '$U_CT', true);
SELECT public.fn_ctc_pvla_serie_pornire(gen_random_uuid(), $CA, 'conducta', $SERIE_A, 720, 'cifre_A', 'ultimul pe hartie');
SQL
ok $? "fixturile S4b (semnatar extern, sablon aprobat D12, seria pornita de la 720)"
[ "$esec" = 0 ] || exit 1
# trei ciorne verificate: P1 (singur), P2 + P3 (pachet K1); P4 ciornă neverificată pentru c_membru; pachetul K2 cu P5 verificat
verifica() { q "SELECT set_config('request.jwt.claim.sub', '$U_CT', false); SELECT (public.fn_ctc_pvla_verifica(gen_random_uuid(), $1, (SELECT versiune FROM public.ctc_pvla WHERE id = $1))).stare;" | tail -n 1; }
P1="$(q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); $(ciorna_sql "$(uuid)" NULL NULL 1000 1500)" | tail -n 1 | cut -d'|' -f1)"
P2="$(q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); $(ciorna_sql "$(uuid)" NULL NULL 2000 2500)" | tail -n 1 | cut -d'|' -f1)"
P3="$(q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); $(ciorna_sql "$(uuid)" NULL NULL 3000 3500)" | tail -n 1 | cut -d'|' -f1)"
P4="$(q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); $(ciorna_sql "$(uuid)" NULL NULL 4000 4500)" | tail -n 1 | cut -d'|' -f1)"
P5="$(q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); $(ciorna_sql "$(uuid)" NULL NULL 5000 5500)" | tail -n 1 | cut -d'|' -f1)"
K1P="$(q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); SELECT (public.fn_ctc_pvla_pachet_creeaza(gen_random_uuid(), $CA, (SELECT id FROM public.ctc_carte_unitati WHERE carte_id = $CA AND cod = 'T1'), DATE '2026-05-15', 'km2–km4')).id;" | tail -n 1)"
K2P="$(q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); SELECT (public.fn_ctc_pvla_pachet_creeaza(gen_random_uuid(), $CA, (SELECT id FROM public.ctc_carte_unitati WHERE carte_id = $CA AND cod = 'T1'), DATE '2026-05-16', 'km5')).id;" | tail -n 1)"
for p in $P2 $P3; do q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); SELECT (public.fn_ctc_pvla_pachet_membru(gen_random_uuid(), $p, 1, $K1P)).pachet_id;" > /dev/null; done
q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); SELECT (public.fn_ctc_pvla_pachet_membru(gen_random_uuid(), $P5, 1, $K2P)).pachet_id;" > /dev/null
astept 'verificata|verificata|verificata|verificata' "$(verifica "$P1")|$(verifica "$P2")|$(verifica "$P3")|$(verifica "$P5")" "P1, P2, P3, P5 verificate de CTC (P4 ramane ciorna)"
[ "$esec" = 0 ] || exit 1

# ── c_rev_nowait ──
echo "c_rev_nowait: A o ciorna PVLA (RPC S4b) NECOMISA; B revenirea → 55P03 imediat, nimic schimbat; A ROLLBACK"
{
  deschideA
  pasA R2a "BEGIN;" "$(ca $U_ED)" "$(ciorna_sql "$(uuid)" NULL NULL 6000 6100)"; astept 00000 "$A_STARE" "A: ciorna NECOMISA"
  ruleazaB_fisier rev0 "SELECT set_config('gazpet.livrare_migrare', '20270205a_ctc_pvla_registru_ROLLBACK:' || txid_current(), true);" "$D/rev_s4b.sql"
  contine 'could not obtain lock' "$B_LOG" "B: revenirea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s"
  pasA R2b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  inchideA
  astept '13|46' "$(q "$STARE_03")" "20270205a intacta dupa revenirea refuzata"
}

# ── c_rev_rollback: lock-urile revenirii (EXACT liniile ei LOCK TABLE, extrase din fisier) tinute intr-o tranzactie VALIDA, apoi ROLLBACK ──
# (o tranzactie abandonata de o eroare isi ELIBEREAZA lock-urile la eroare, iar un savepoint rulat inapoi la fel: de aceea A nu ruleaza revenirea intreaga aici;
#  refuzul ei pe date se probeaza separat, mai jos)
echo "c_rev_rollback: A ia lock-urile revenirii (ACCESS EXCLUSIVE pe tabelele S4b + documente + serii) NECOMIS; B o ciorna PVLA → asteapta; A ROLLBACK → B 00000; 20270205a intacta; revenirea intreaga = refuz pe date (P0001)"
{
  deschideA
  pasA R1a "BEGIN;" "\\i $D/rev_locks.sql"; astept 00000 "$A_STARE" "A: lock-urile revenirii luate, NECOMIS (tranzactie valida)"
  astept 1 "$(q "SELECT count(*) FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE a.application_name = 'cp_A' AND l.locktype = 'relation' AND l.relation = 'public.ctc_pvla'::regclass AND l.mode = 'AccessExclusiveLock' AND l.granted")" "A tine ACCESS EXCLUSIVE pe ctc_pvla (observatorul pg_locks)"
  pornesteB r1 "$(ca $U_ED)" "$(ciorna_sql "$(uuid)" NULL NULL 6200 6300)"
  bariera 1
  pasA R1b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  asteaptaBtoate; rezB r1; astept 00000 "$B_STARE" "B: ciorna dupa ROLLBACK-ul lock-urilor revenirii → trece"
  inchideA
  astept '13|46' "$(q "$STARE_03")" "20270205a intacta"
  # refuzul revenirii pe date S4b (separat, sesiune proprie, ROLLBACK la final): mesajul exact, nimic schimbat
  ruleazaB_fisier revD "SELECT set_config('gazpet.livrare_migrare', '20270205a_ctc_pvla_registru_ROLLBACK:' || txid_current(), true);" "$D/rev_s4b.sql"
  contine 'tabelele S4b au' "$B_LOG" "revenirea intreaga pe o baza cu date S4b = refuz pe date (P0001), nimic schimbat"
  astept '13|46' "$(q "$STARE_03")" "20270205a intacta dupa refuzul pe date"
}

# ── c_pachet_serie ──
echo "c_pachet_serie: A tipareste pachetul K1 (P2, P3) NECOMIS (advisory-ul + randul seriei tinute); B tipareste P1 singur → asteapta; A COMMIT → A 721A, 722A; B 723A"
{
  deschideA
  pasA S1a "BEGIN;" "$(ca $U_ED)" "SELECT string_agg(e ->> 'numar_afisat', ',') FROM jsonb_array_elements((public.fn_ctc_pvla_pachet_tipareste(gen_random_uuid(), $K1P)) -> 'pvuri') e;"
  astept 00000 "$A_STARE" "A: pachetul tiparit, NECOMIS"
  pornesteB s1 "$(ca $U_ED)" "SELECT (public.fn_ctc_pvla_tipareste(gen_random_uuid(), $P1)) ->> 'numar_afisat';"
  bariera 1
  pasA S1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB s1; astept 00000 "$B_STARE" "B: tiparirea singura trece dupa COMMIT"
  astept 723A "$B_REZULTAT" "B: 723A (dupa cele doua ale pachetului)"
  inchideA
  astept '721A,722A' "$(q "SELECT string_agg(public.fn_ctc_registru_numar_afisat(d.serie_id, d.numar), ',' ORDER BY d.numar) FROM public.ctc_pvla p JOIN public.ctc_registru_documente d ON d.id = p.document_id WHERE p.pachet_id = $K1P")" "pachetul: numere consecutive 721A, 722A"
}

# ── c_membru_vs_tip ──
echo "c_membru_vs_tip: A tipareste pachetul K2 (P5) NECOMIS; B adauga P4 in K2 → asteapta (pachetul FOR UPDATE); A COMMIT → B 23514 (pachet tiparit)"
{
  deschideA
  pasA T1a "BEGIN;" "$(ca $U_ED)" "SELECT (public.fn_ctc_pvla_pachet_tipareste(gen_random_uuid(), $K2P)) ->> 'versiune';"; astept 00000 "$A_STARE" "A: K2 tiparit, NECOMIS"
  pornesteB t1 "$(ca $U_ED)" "SELECT (public.fn_ctc_pvla_pachet_membru(gen_random_uuid(), $P4, 1, $K2P)).pachet_id;"
  bariera 1
  pasA T1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB t1; astept 23514 "$B_STARE" "B: pachetul nu mai e deschis → 23514"
  contine 'doar un pachet deschis' "$B_MSG" "B: mesajul"
  inchideA
  astept 'NULL' "$(q "SELECT coalesce(pachet_id::text, 'NULL') FROM public.ctc_pvla WHERE id = $P4")" "P4 ramane fara pachet"
}

# ── c_corectura_anul ──
echo "c_corectura_anul: A tipareste corectura documentului 721A NECOMISA (documentul vechi FOR UPDATE); B anuleaza prin S0b acelasi document → asteapta; A COMMIT → B 23514"
{
  DOC1="$(q "SELECT document_id FROM public.ctc_pvla WHERE id = $P2")"
  X1="$(q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); SELECT (public.fn_ctc_pvla_corectura_deschide(gen_random_uuid(), $DOC1, 'continut', 'lungimea')).id;" | tail -n 1)"
  q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); SELECT (public.fn_ctc_pvla_ciorna_salveaza(gen_random_uuid(), $CA, $X1, 1, '{\"cantitati\": {\"L_m\": 499}}'::jsonb)).versiune;" > /dev/null
  astept verificata "$(verifica "$X1")" "corectura verificata de CTC"
  deschideA
  pasA C1a "BEGIN;" "$(ca $U_ED)" "SELECT (public.fn_ctc_pvla_tipareste(gen_random_uuid(), $X1)) ->> 'versiune';"; astept 00000 "$A_STARE" "A: corectura tiparita (versiunea 2), NECOMISA"
  pornesteB c1 "$(ca $U_ED2)" "SELECT (public.fn_ctc_registru_anuleaza(gen_random_uuid(), $DOC1, 'anulare concurenta')).stare;"
  bariera 1
  pasA C1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB c1; astept 23514 "$B_STARE" "B: documentul e deja anulat de versiunea noua → 23514"
  inchideA
  astept 'anulat|tiparit|2' "$(q "SELECT (SELECT stare FROM public.ctc_registru_documente WHERE id = $DOC1) || '|' || d.stare || '|' || d.versiune FROM public.ctc_registru_documente d WHERE d.versiune_precedenta_id = $DOC1")" "versiunea 2 curenta, vechea anulata de corectura"
}

# ── c_interp_vs_tip (runda 1 Jakarinos, constatarea 2) ──
echo "c_interp_vs_tip: A inlocuieste interpretarea I1 a documentului 721A v2 NECOMIS (documentul FOR SHARE); B tipareste corectura care reconfirma I1 → asteapta documentul (FOR UPDATE inaintea validarii); A COMMIT → B 23514, nimic tiparit"
{
  DOC2="$(q "SELECT d.id FROM public.ctc_registru_documente d WHERE d.versiune_precedenta_id = $DOC1")"
  SEG_DE="$(q "SELECT (localizare -> 'segmente' -> 0 ->> 'de_la_m')::int FROM public.ctc_pvla WHERE document_id = $DOC2")"
  SEG_PANA="$(q "SELECT (localizare -> 'segmente' -> 0 ->> 'pana_la_m')::int FROM public.ctc_pvla WHERE document_id = $DOC2")"
  I1="$(q "SELECT set_config('request.jwt.claim.sub', '$U_CT', false); SELECT (public.fn_ctc_pvla_interpretare_confirma(gen_random_uuid(), $DOC2, 'sector', jsonb_build_object('segmente', jsonb_build_array(jsonb_build_object('de_la_m', $SEG_DE, 'pana_la_m', $((SEG_PANA - 10))))), 'jurnal_santier', 'jurnal', 'sectorul real', NULL)).id;" | tail -n 1)"
  X2="$(q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); SELECT (public.fn_ctc_pvla_corectura_deschide(gen_random_uuid(), $DOC2, 'continut', 'reconfirmarea sectorului')).id;" | tail -n 1)"
  q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); SELECT (public.fn_ctc_pvla_ciorna_salveaza(gen_random_uuid(), $CA, $X2, 1, jsonb_build_object('interpretari_reconfirmate', jsonb_build_array($I1)))).versiune;" > /dev/null
  astept verificata "$(verifica "$X2")" "corectura (cu I1 reconfirmata) verificata de CTC"
  deschideA
  pasA I1a "BEGIN;" "$(ca $U_CT)" "SELECT (public.fn_ctc_pvla_interpretare_confirma(gen_random_uuid(), $DOC2, 'sector', jsonb_build_object('segmente', jsonb_build_array(jsonb_build_object('de_la_m', $SEG_DE, 'pana_la_m', $((SEG_PANA - 20))))), 'jurnal_santier', 'jurnal', 'alt sector', 1)).versiune;"; astept 00000 "$A_STARE" "A: I1 inlocuita de v2, NECOMIS (documentul FOR SHARE)"
  pornesteB i1 "$(ca $U_ED)" "SELECT (public.fn_ctc_pvla_tipareste(gen_random_uuid(), $X2)) ->> 'versiune';"
  bariera 1
  astept 1 "$(q "SELECT count(*) FROM pg_stat_activity b WHERE b.application_name = 'cp_B_i1' AND b.wait_event_type = 'Lock'")" "B asteapta documentul vechi (FOR UPDATE) INAINTEA validarii finale"
  pasA I1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB i1; astept 23514 "$B_STARE" "B: interpretarea reconfirmata nu mai e activa → 23514 (nimic tiparit)"
  contine 'nu e activă pe versiunea corectată' "$B_MSG" "B: motivul exact"
  inchideA
  astept 'verificata|tiparit' "$(q "SELECT p.stare || '|' || d.stare FROM public.ctc_pvla p JOIN public.ctc_registru_documente d ON d.id = p.corecteaza_document_id WHERE p.id = $X2")" "corectura ramane verificata, documentul 721A v2 ramane curent"
  q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); SELECT (public.fn_ctc_pvla_ciorna_abandoneaza(gen_random_uuid(), $X2, (SELECT versiune FROM public.ctc_pvla WHERE id = $X2), 'proba de concurenta')).stare;" > /dev/null; ok $? "corectura abandonata (curatenie pentru scenariile urmatoare)"
}

# ── c_reconc_vs_decide (runda 2 Jakarinos): reconcilierea sursei vs o decizie pe o ancora a ei ──
echo "c_reconc_vs_decide: A reconciliaza sursa S (FOR UPDATE pe sursa) NECOMIS; B decide 'confirmat' pe ancora 'varianta' a lui S → asteapta sursa (FOR SHARE, inaintea ancorei); A COMMIT → B 23514 (sursa reconciliata)"
{
  SRC="$(q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); SELECT (public.fn_ctc_pvla_import_sursa(gen_random_uuid(), $CA, 'conc-S.docx', repeat('5', 64), 'la_sl', 2)).id;" | tail -n 1)"
  RA="$(q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); SELECT (public.fn_ctc_pvla_import_rand(gen_random_uuid(), $SRC, 'a#1', '{\"faza\": \"conc a\"}'::jsonb, '{\"nr_crt\": 1, \"faza_cod\": \"CULOAR\"}'::jsonb, '[]'::jsonb)).id;" | tail -n 1)"
  RB="$(q "SELECT set_config('request.jwt.claim.sub', '$U_ED', false); SELECT (public.fn_ctc_pvla_import_rand(gen_random_uuid(), $SRC, 'b#2', '{\"faza\": \"conc b\"}'::jsonb, '{\"nr_crt\": 2, \"faza_cod\": \"CULOAR\"}'::jsonb, '[]'::jsonb)).id;" | tail -n 1)"
  q "SELECT set_config('request.jwt.claim.sub', '$U_CT', false); SELECT (public.fn_ctc_pvla_import_decide(gen_random_uuid(), $RA, 1, 'respins', 'proba', NULL, NULL)).stare;" > /dev/null
  q "SELECT set_config('request.jwt.claim.sub', '$U_CT', false); SELECT (public.fn_ctc_pvla_import_decide(gen_random_uuid(), $RB, 1, 'varianta', NULL, NULL, gen_random_uuid())).stare;" > /dev/null
  deschideA
  pasA Q1a "BEGIN;" "$(ca $U_CT)" "SELECT (public.fn_ctc_pvla_import_reconciliaza(gen_random_uuid(), $SRC, NULL)).stare;"; astept 00000 "$A_STARE" "A: sursa reconciliata, NECOMIS (FOR UPDATE pe sursa)"
  pornesteB q1 "$(ca $U_CT)" "SELECT (public.fn_ctc_pvla_import_decide(gen_random_uuid(), $RB, 2, 'confirmat', NULL, NULL, NULL)).stare;"
  bariera 1
  pasA Q1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB q1; astept 23514 "$B_STARE" "B: decizia pe o sursa reconciliata → 23514 (sursa inghetata)"
  contine 'sursa e reconciliată' "$B_MSG" "B: motivul exact"
  inchideA
  astept 'reconciliata|varianta' "$(q "SELECT s.stare || '|' || r.stare FROM public.ctc_pvla_import_surse s JOIN public.ctc_pvla_import_randuri r ON r.id = $RB WHERE s.id = $SRC")" "sursa ramane reconciliata, ancora ramane varianta (nimic scris de B)"
}

# ── c_pornire_vs_imp ──
echo "c_pornire_vs_imp: pe o a doua carte: A porneste seria de la 720 NECOMIS (advisory-ul comun); B promoveaza un act istoric 725A → asteapta advisory-ul; A COMMIT → B 23514"
{
  PB=$((PA + 1)); CB=$((CA + 1))
  psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<SQL > /dev/null
INSERT INTO public.executie_proiecte (id, cod_intern, nume, mp_employee_id) OVERRIDING SYSTEM VALUE VALUES ($PB, 'TEST-S4B-B', 'Proiect B', $E_MP);
INSERT INTO public.ctc_carti (id, proiect_id, denumire_obiectiv) OVERRIDING SYSTEM VALUE VALUES ($CB, $PB, 'Cartea B');
INSERT INTO public.hr_decizii (origine, tip_cod, eticheta_functie, nivel, employee_id, proiect_id, an, numar, data_efect, stare, creat_de)
  VALUES ('import', 'RTE', 'RTE', 'proiect', $E_RTE, $PB, 2099, 99205, DATE '2026-01-01', 'emisa', '$U_ED');
SELECT set_config('request.jwt.claim.sub', '$U_ED', true);
SELECT public.fn_ctc_config_noua($CB, $PROFIL, $SETARI, 'concurenta S4b B');
SELECT public.fn_ctc_unitate_adauga($CB, 'tronson', 'TB', 'Tronsonul B', 'conducta', 'interval_km', 0, 1000, NULL, NULL, 'normala');
SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), $CB, NULL, '{"montaj_echivalat_lansare": "interzis", "montaj_echivalat_pana_la": null, "pat_cerut": "F_si_L", "restante_ciorne": "erp", "toleranta_lungime_pct": "necunoscut", "anunt_10_zile": "verificat", "serie_pvla": "continua_serie_istorica"}'::jsonb, 'B');
SELECT public.fn_ctc_registru_serie_istorica(gen_random_uuid(), $CB, 'conducta', 'A', 'seria istorica A (B)');
SELECT public.fn_ctc_pvla_import_sursa(gen_random_uuid(), $CB, 'T.docx', repeat('c', 64), 'la_sl', 1);
SELECT public.fn_ctc_pvla_import_rand(gen_random_uuid(), (SELECT max(id) FROM public.ctc_pvla_import_surse), 'p1#1', '{"faza": "x"}'::jsonb, jsonb_build_object('nr_crt', 1, 'faza_cod', 'CULOAR', 'unitate_id', (SELECT id FROM public.ctc_carte_unitati WHERE carte_id = $CB), 'numar_tiparit', '725A', 'numar_canonic', '725A'), '[]'::jsonb);
SELECT set_config('request.jwt.claim.sub', '$U_CT', true);
SELECT public.fn_ctc_pvla_import_decide(gen_random_uuid(), (SELECT max(id) FROM public.ctc_pvla_import_randuri), 1, 'confirmat', NULL, NULL, NULL);
SQL
  ok $? "cartea B: configuratie, unitate, reguli, seria istorica A, o ancora 725A confirmata"
  SERIE_B="$(q "SELECT id FROM public.ctc_registru_serii WHERE carte_id = $CB AND istorica")"; RB="$(q "SELECT max(id) FROM public.ctc_pvla_import_randuri WHERE carte_id = $CB")"
  deschideA
  pasA P1a "BEGIN;" "$(ca $U_CT)" "SELECT (public.fn_ctc_pvla_serie_pornire(gen_random_uuid(), $CB, 'conducta', $SERIE_B, 720, 'cifre_A', 'x')).ultimul_pe_hartie;"; astept 00000 "$A_STARE" "A: pornirea de la 720, NECOMISA"
  pornesteB p1 "$(ca $U_CT)" "SELECT (public.fn_ctc_pvla_import_promoveaza(gen_random_uuid(), $RB, 2, $SERIE_B, 'cifre_A')).id;"
  bariera 1
  pasA P1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB p1; astept 23514 "$B_STARE" "B: 725A peste ultimul de pe hartie (720) → 23514 (advisory-ul din trigger a serializat)"
  contine 'ultimul număr de pe hârtie' "$B_MSG" "B: mesajul"
  inchideA
  astept '0' "$(q "SELECT count(*) FROM public.ctc_registru_documente WHERE carte_id = $CB AND numar_canonic = '725A'")" "nimic importat"
}

# ── c_retry_cheie ──
echo "c_retry_cheie: A ciorna cu cheia K1 NECOMISA; B aceeasi cheie, aceeasi cerere → asteapta; A COMMIT → B acelasi rand; un singur PV nou"
{
  N0="$(q "SELECT count(*) FROM public.ctc_pvla WHERE carte_id = $CA")"
  deschideA
  pasA K1a "BEGIN;" "$(ca $U_ED)" "$(ciorna_sql $K1 NULL NULL 7000 7100)"; astept 00000 "$A_STARE" "A: cheia K1, NECOMISA"
  pornesteB k1 "$(ca $U_ED)" "$(ciorna_sql $K1 NULL NULL 7000 7100)"
  bariera 1
  pasA K1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB k1; astept 00000 "$B_STARE" "B: retry cu aceeasi cheie si aceeasi cerere → trece"
  inchideA
  astept "$(q "SELECT (rezultat ->> 'id') || '|' || (rezultat ->> 'versiune') FROM public.ctc_pvla_registru_intentii WHERE cheie = '$K1'")" "$B_REZULTAT" "B: ACELASI rand ca A"
  astept "$((N0 + 1))" "$(q "SELECT count(*) FROM public.ctc_pvla WHERE carte_id = $CA")" "un singur PV nou"
}

# ── c_cheie_alta ──
echo "c_cheie_alta: A ciorna cu cheia K2 NECOMISA; B aceeasi cheie, alt sector → asteapta; A COMMIT → B CT409"
{
  deschideA
  pasA K2a "BEGIN;" "$(ca $U_ED)" "$(ciorna_sql $K2 NULL NULL 7200 7300)"; astept 00000 "$A_STARE" "A: cheia K2, NECOMISA"
  pornesteB k2 "$(ca $U_ED)" "$(ciorna_sql $K2 NULL NULL 7200 7400)"
  bariera 1
  pasA K2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB k2; astept CT409 "$B_STARE" "B: cheia folosita pentru alta cerere → CT409"
  contine 'folosită pentru altă cerere' "$B_MSG" "B: mesajul exact"
  inchideA
}

# ── c_acces_retras (clasa 20270130b r6 / S4a r10): accesul retras cât RPC-ul așteaptă un lock de după verificarea de la început → 42501 generic, nimic scris ──
echo "c_acces_retras: A tine randul lui P4 FOR UPDATE; B (ED2, nerestrans) editeaza ciorna P4 → asteapta; C restrange contul B la proiectul B + COMMIT; A COMMIT → B 42501 generic, nimic scris"
{
  N_INAINTE="$(q "SELECT versiune || '|' || (SELECT count(*) FROM public.ctc_pvla_registru_intentii) FROM public.ctc_pvla WHERE id = $P4")"
  deschideA
  pasA X1a "BEGIN;" "SELECT 1 FROM public.ctc_pvla WHERE id = $P4 FOR UPDATE;"; astept 00000 "$A_STARE" "A: randul P4 FOR UPDATE, NECOMIS"
  pornesteB x1 "$(ca $U_ED2)" "$(ciorna_sql "$(uuid)" $P4 1 4000 4500 "'editat de B'")"
  bariera 1
  q "INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('$U_ED2', $((PA + 1)), 'editor');" > /dev/null; ok $? "C: contul B restrans la proiectul B (COMMIT, cat B asteapta)"
  pasA X1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB x1; astept 42501 "$B_STARE" "B: accesul retras cat astepta → 42501 (handlerul incadrarii)"
  contine 'registrul PVLA cere dreptul în modulul CTC și accesul la proiectul cărții' "$B_MSG" "B: mesajul generic"
  inchideA
  astept "$N_INAINTE" "$(q "SELECT versiune || '|' || (SELECT count(*) FROM public.ctc_pvla_registru_intentii) FROM public.ctc_pvla WHERE id = $P4")" "nimic scris (nici PV-ul, nici cheia)"
  q "DELETE FROM public.executie_acces_proiect WHERE profile_id = '$U_ED2';" > /dev/null; ok $? "contul B redevine nerestrans"
}

# ── c_cheie_retras ──
echo "c_cheie_retras: A ciorna cu cheia K3 NECOMISA; B aceeasi cheie, ALTA cerere → asteapta CHEIA; C restrange contul + COMMIT; A COMMIT → B 42501 generic (nu CT409)"
{
  deschideA
  pasA Z1a "BEGIN;" "$(ca $U_ED)" "$(ciorna_sql $K3 NULL NULL 8000 8100)"; astept 00000 "$A_STARE" "A: cheia K3, NECOMISA"
  pornesteB z1 "$(ca $U_ED)" "$(ciorna_sql $K3 NULL NULL 8000 8200)"
  bariera 1
  astept 1 "$(q "SELECT count(*) FROM pg_stat_activity b WHERE b.application_name = 'cp_B_z1' AND b.wait_event_type = 'Lock' AND b.wait_event = 'transactionid'")" "B asteapta pe tranzactia lui A (cheia de intentie)"
  q "INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('$U_ED', $((PA + 1)), 'editor');" > /dev/null; ok $? "C: contul A/B restrans la proiectul B (COMMIT, cat B asteapta)"
  pasA Z1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT (cererea originala, facuta cu acces)"
  asteaptaBtoate; rezB z1; astept 42501 "$B_STARE" "B: alta cerere pe cheia lui A, dupa retragerea accesului → 42501 (handlerul), nu CT409"
  contine 'registrul PVLA cere dreptul în modulul CTC și accesul la proiectul cărții' "$B_MSG" "B: mesajul generic"
  astept 0 "$(case "$B_MSG" in *folosit*|*cheia*) echo 1;; *) echo 0;; esac)" "B: nimic despre cheie in raspuns"
  inchideA
  astept '1' "$(q "SELECT count(*) FROM public.ctc_pvla WHERE carte_id = $CA AND localizare -> 'segmente' -> 0 ->> 'de_la_m' = '8000'")" "doar ciorna lui A"
}

if [ "$esec" = 0 ]; then echo "TOTUL OK"; else echo "ESEC: $esec asteptari nu se tin"; fi
