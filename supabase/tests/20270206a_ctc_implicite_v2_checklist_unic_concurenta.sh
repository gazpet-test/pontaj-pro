#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270206a (CTC: implicitele v2 ale profilului + unicitatea checklist-ului): sesiuni psql REALE, cu barieră explicită,
# pe un cluster PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta: aici a doua operație vine cât prima e încă necomisă
# și ține lock-urile (ACCESS EXCLUSIVE-ul migrării pe implicite, SHARE ROW EXCLUSIVE-ul pe checklist, FOR UPDATE-ul RPC-ului pe carte, intrarea necomisă
# din indexul unic).
# Tiparul: supabase/tests/20270204b_ctc_implicite_profil_carte_concurenta.sh (coproc + \warn + observator pe pg_stat_activity / pg_blocking_pids, fără sleep orb).
#
# CE ATINGE (exact):
#   * BAZA: creează <nume_baza_noua> (refuză dacă există) și o ȘTERGE la final (DROP DATABASE … WITH (FORCE)), inclusiv la întrerupere (trap).
#   * ROLURI la nivel de CLUSTER: anon, authenticated (NOLOGIN NOINHERIT), service_role (NOLOGIN NOINHERIT BYPASSRLS) — create DOAR dacă lipsesc și ȘTERSE la
#     final doar cele create aici → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da (NU pe clona de producție).
#   * FIȘIERE: un folder temporar (mktemp -d) cu SQL-ul extras și jurnalele; șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice.
# CE APLICĂ: scheletele S0a + S0b + S9a + schimbările migrărilor S0a, S0b, S9a, S6, S6+, 20270130b, 20270131a, 20270201a, 20270204b (extrase EXACT, FĂRĂ
#   gărzile runnerului, ca în proba 20270204b); 20270206a: de la primul LOCK static până la final ($stare$ + DDL + seed + $post$), cu marcajul runnerului
#   pus de probă. Revenirea 20270206a: de la „LOCK TABLE” până la final, cu marcajul pus de probă. Aplicarea completă prin runner e pasul SEPARAT al coordonatorului.
#
# CUM SE RULEAZĂ (coordonatorul; cere bash ≥ 4 (coproc), psql ≥ 13, python3, conectare ca superuser `postgres`):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres bash supabase/tests/20270206a_ctc_implicite_v2_checklist_unic_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (linia `TOTUL OK`) ȘI curățenia a reușit; 1 = o așteptare nu se ține (`ESEC: …`) sau o curățenie a eșuat;
#   2 = refuz / folosire greșită. Verdictul unui wrapper = exit 0 + `grep -qx 'TOTUL OK'` + nicio linie `  NU `.
#
# SCENARII (așteptările scrise de mână din antetul migrării și docs/ctc/S0_SCHELET_CARTE.md §6.6):
#   c_mig_nowait_doc   A: un rând de checklist inserat NECOMIS (ROW EXCLUSIVE pe ctc_documente_carte). B: migrarea → 55P03 IMEDIAT (LOCK … NOWAIT), nimic
#                      schimbat. A ROLLBACK.
#   c_mig_nowait_impl  A: o citire a implicitelor într-o tranzacție NECOMISĂ (ACCESS SHARE pe ctc_config_implicite). B: migrarea → 55P03 IMEDIAT. A ROLLBACK.
#   c_mig_vs_citire    A: migrarea NECOMISĂ. B: citirea checklist-ului (ED, prin RLS) → NU așteaptă (SHARE ROW EXCLUSIVE permite citirea). B2: citirea
#                      implicitelor → AȘTEAPTĂ (ACCESS EXCLUSIVE). A COMMIT → B2 00000, 2 rânduri (v1 + v2); 20270206a aplicată.
#   c_rev_nowait       A: o completare prin RPC NECOMISĂ (rânduri noi în checklist). B: revenirea → 55P03 IMEDIAT, nimic schimbat. A ROLLBACK.
#   c_complet_dublu    A: completarea lui C2 (3 rânduri) NECOMISĂ. B: aceeași completare pe C2 → AȘTEAPTĂ (cartea FOR UPDATE: transactionid). A COMMIT →
#                      B 00000 cu inserate 0; exact 3 rânduri pe C2, fără dubluri.
#   c_complet_vs_direct A: completarea lui C3 NECOMISĂ. B (ED2): inserarea DIRECTĂ a unuia din aceleași rânduri → AȘTEAPTĂ (indexul unic). A COMMIT → B 23505
#                      pe ctc_documente_carte_template_unitate_uq; rândurile lui A rămân singure.
#   c_direct_dublu     A: inserarea DIRECTĂ a poziției X pe C4 NECOMISĂ. B: aceeași poziție X → AȘTEAPTĂ. A ROLLBACK → B 00000 (rândul lui B rămâne singur).
#   c_acces_retras     A: completarea lui C5 NECOMISĂ (ED). B: aceeași completare pe C5 (ED) → AȘTEAPTĂ cartea. C: ED restrâns la PX + COMMIT. A COMMIT →
#                      B 42501 cu mesajul generic (FINAL / handlerul reverifică accesul), niciun rând al lui B; rândurile lui A (scrise cu acces) rămân.
#   c_lock_carte_vs_direct (review r1 P1-2) A: cartea C6 ținută FOR NO KEY UPDATE NECOMIS (lock-ul RPC-ului, pasul de dinaintea INSERT-ului). B (ED2):
#                      inserarea DIRECTĂ a poziției generale pe C6 → NU așteaptă (verificarea FK ia KEY SHARE, compatibil cu NO KEY UPDATE) → 00000, COMMIT.
#                      A: completarea C6 în aceeași tranzacție → inserate 2 (poziția lui B deja există), fără deadlock; A COMMIT → 3 rânduri, fără dubluri.
#                      Martorul negativ: cu FOR UPDATE în loc, B ar aștepta cartea și RPC-ul lui A ar aștepta intrarea lui B din index (ciclu).
#   c_template_vs_rpc  (review r1 P1-1) A: completarea lui C1 NECOMISĂ (ține pozițiile template-ului FOR SHARE). B: UPDATE pe poziția repetabilă (repetabil = false)
#                      → AȘTEAPTĂ (FOR SHARE blochează UPDATE-ul). A COMMIT → B 00000; rândurile lui A sunt cele validate (3), consistente cu poziția de atunci.
#   c_rand_pierdut     (review r2 P2, garda L12 pe PG17 real) un trigger BEFORE INSERT străin pe checklist înghite (RETURN NULL) rândul pe tronson; completarea
#                      lui C4 (care are deja poziția generală) → P0001 „nu a putut scrie toate pozițiile cerute”, NIMIC scris (C4 rămâne cu 1 rând); trigger-ul
#                      e scos la final. Mutantul (fără RAISE) ar întoarce succes parțial și ar lăsa rândul: îl prinde proba PGlite (secțiunea 5).
#   c_creare_v2        (sanity pe PG17 real) ED creează o carte pe transgaz v1 prin fn_ctc_carte_creeaza → configurația din implicitele v2 (intercalate),
#                      motivul „… (implicite v2)”, implicite_versiune 2 (configurația e citită într-o instrucțiune separată, după apel).
# Rezultatele sesiunii A se citesc prin `\gset` + `\warn REZ_<marcaj>` pe stderr (rezA), niciodată din stdout-ul formatat al lui psql (Jakarinos r3).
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
MIG_J="$RADACINA/supabase/migrations/20270204b_ctc_implicite_profil_carte.sql"
MIG_F="$RADACINA/supabase/migrations/20270206a_ctc_implicite_v2_checklist_unic.sql"
REV_F="$RADACINA/supabase/revenire/20270206a_ctc_implicite_v2_checklist_unic_ROLLBACK.sql"
SCH_A="$RADACINA/supabase/tests/20270122a_ctc_carte_schelet_schelet.sql"
SCH_B="$RADACINA/supabase/tests/20270123a_ctc_registru_documente_schelet.sql"
SCH_C="$RADACINA/supabase/tests/20270126a_ctc_wps_sudori_schelet.sql"
for f in "$MIG_A" "$MIG_B" "$MIG_C" "$MIG_D" "$MIG_E" "$MIG_G" "$MIG_H" "$MIG_I" "$MIG_J" "$MIG_F" "$REV_F" "$SCH_A" "$SCH_B" "$SCH_C"; do [ -r "$f" ] || { echo "lipseste $f" >&2; exit 2; }; done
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

D="$(mktemp -d -t cp_imp2_XXXXXX)"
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
# ED = steag + editor CTC nerestrâns; ED2 = la fel (al doilea cont); proiectele P1…P6, PX (alt proiect, pentru restrângere), PV (cartea pe profil);
# template-ul T1 cu pozițiile 8101 (generală) / 8102 (repetabilă pe tronson) / 8103 (optională); cărțile C1…C6 pe T1 cu unitatea T1 (C6 pe P6: c_lock_carte_vs_direct)
U_ED=00000000-0000-4000-8000-0000000206f1; U_ED2=00000000-0000-4000-8000-0000000206f2
P1=961; P2=962; P3=963; P4=964; P5=965; P6=966; PX=967; PV=968; T1=86; PG=8101; PT=8102; PO=8103; C1=161; C2=162; C3=163; C4=164; C5=165; C6=166
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }
uuid() { python3 -c 'import uuid; print(uuid.uuid4())'; }
PROFIL="(SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1)"
# cele 3 rânduri ale unei cărți pe T1 cu unitatea T1 (clonarea din client: 10*1000, 600*1000 + 10, 930*1000)
POZ="'[{\"template_pozitie_id\": $PG, \"tronson\": null, \"ordine\": 10000}, {\"template_pozitie_id\": $PT, \"tronson\": \"T1\", \"ordine\": 600010}, {\"template_pozitie_id\": $PO, \"tronson\": null, \"ordine\": 930000}]'::jsonb"
# completarea: <carte> → întoarce inserate|existente_template
compl_sql() { printf "SELECT (r ->> 'inserate') || '|' || (r ->> 'existente_template') FROM (SELECT public.fn_ctc_checklist_completeaza(%s, %s) AS r) x;" "$1" "$POZ"; }
# inserarea directă a poziției generale pe o carte: <carte>
direct_sql() { printf "INSERT INTO public.ctc_documente_carte (carte_id, template_pozitie_id, tronson, categorie, denumire_document, ordine) VALUES (%s, %s, NULL, 'Cat', 'Pozitia generala', 10000) RETURNING id;" "$1" "$PG"; }
STARE_F="SELECT (to_regclass('public.v_ctc_config_implicite_active') IS NOT NULL)::int || '|' || (to_regclass('public.ctc_documente_carte_template_unitate_uq') IS NOT NULL)::int || '|' || (SELECT count(*) FROM pg_proc WHERE proname = 'fn_ctc_checklist_completeaza') || '|' || (SELECT count(*) FROM public.ctc_config_implicite)"
MARCAJ_MIG="SELECT set_config('gazpet.livrare_migrare', '20270206a_ctc_implicite_v2_checklist_unic:' || txid_current(), true);"
MARCAJ_REV="SELECT set_config('gazpet.livrare_migrare', '20270206a_ctc_implicite_v2_checklist_unic_ROLLBACK:' || txid_current(), true);"
M_GEN='ctc: completarea checklist-ului cere accesul la modulul CTC (cărțile tehnice) și la proiectul cărții'

# ── 0. rolurile (doar cele care lipsesc), baza, scheletele, lanțul până la 20270204b ──
echo "0. baza de unica folosinta: scheletele S0a + S0b + S9a, schimbarile S0a, S0b, S9a, S6, S6+, 20270130b, 20270131a, 20270201a, 20270204b (fara garzile runnerului); 20270206a extrasa"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' '), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')") "
for r in anon authenticated service_role; do
  case "$EXISTENTE" in *" $r "*) continue;; esac
  case "$r" in service_role) atr='NOLOGIN NOINHERIT BYPASSRLS';; *) atr='NOLOGIN NOINHERIT';; esac
  if "${PSM[@]}" -c "CREATE ROLE \"$r\" $atr" > /dev/null; then ROLURI_CREATE+=("$r"); else echo "refuz: CREATE ROLE $r a esuat" >&2; exit 2; fi
done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
if "${PSM[@]}" -c "CREATE DATABASE \"$BAZA\"" > /dev/null; then BAZA_CREATA=1; ok 0 "CREATE DATABASE $BAZA"; else echo "refuz: CREATE DATABASE $BAZA a esuat" >&2; exit 2; fi
python3 - "$SCH_A" "$SCH_B" "$SCH_C" "$MIG_A" "$MIG_B" "$MIG_C" "$MIG_D" "$MIG_E" "$MIG_G" "$MIG_H" "$MIG_I" "$MIG_J" "$MIG_F" "$REV_F" "$D" <<'PY'
import sys
sch_a, sch_b, sch_c, mig_a, mig_b, mig_c, mig_d, mig_e, mig_g, mig_h, mig_i, mig_j, mig_f, rev_f, d = sys.argv[1:16]
citeste = lambda p: open(p, encoding='utf-8').read().replace('\r', '')
SA, SB, SC, MA, MB, MC, MD, ME, MG, MH, MI, MJ, MF, RF = map(citeste, (sch_a, sch_b, sch_c, mig_a, mig_b, mig_c, mig_d, mig_e, mig_g, mig_h, mig_i, mig_j, mig_f, rev_f))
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
LOCK_J = 'LOCK TABLE public.ctc_profil_versiuni IN SHARE ROW EXCLUSIVE MODE NOWAIT;'
if MJ.count('\n' + LOCK_J + '\n') != 1: sys.exit('20270204b: LOCK-ul static nu apare exact o data')
ddl_j = SETARI + "SELECT set_config('gazpet.livrare_migrare', '20270204b_ctc_implicite_profil_carte:' || txid_current(), true);\n" + MJ[MJ.index('\n' + LOCK_J + '\n') + 1:]
# 20270206a: de la PRIMUL LOCK static pana la final ($stare$ + DDL + seed + $post$); revenirea: de la LOCK pana la final; marcajul il pune proba
LOCK_F1 = 'LOCK TABLE public.ctc_config_implicite IN ACCESS EXCLUSIVE MODE NOWAIT;'
LOCK_F2 = 'LOCK TABLE public.ctc_documente_carte IN SHARE ROW EXCLUSIVE MODE NOWAIT;'
if MF.count('\n' + LOCK_F1 + '\n' + LOCK_F2 + '\n') != 1: sys.exit('20270206a: cele doua LOCK-uri statice nu apar exact o data, pe linii consecutive')
LOCK_R = 'LOCK TABLE public.ctc_config_implicite, public.ctc_documente_carte IN ACCESS EXCLUSIVE MODE NOWAIT;'
if RF.count('\n' + LOCK_R + '\n') != 1 or RF.count('\nLOCK TABLE ') != 1: sys.exit('revenirea: LOCK TABLE nu apare exact o data')
mig = SETARI + MF[MF.index('\n' + LOCK_F1 + '\n') + 1:]
rev = SETARI + RF[RF.index('\n' + LOCK_R + '\n') + 1:]
for ddl, nume in ((ddl_a, '20270122a'), (ddl_b, '20270123a'), (ddl_c, '20270126a'), (ddl_d, '20270129a'), (ddl_e, '20270130a'), (ddl_g, '20270130b'), (ddl_h, '20270131a'), (ddl_i, '20270201a'), (ddl_j, '20270204b'), (mig, '20270206a'), (rev, 'revenirea')):
    for interzis in ('DO $pre$', "current_setting('gazpet.plafon_tranzactie'", 'ag_ina_'):
        if interzis in ddl: sys.exit(nume + ': sectiunea extrasa contine o garda a runnerului: ' + interzis)
if mig.count('CREATE FUNCTION public.') != 1 or mig.count('CREATE OR REPLACE FUNCTION public.') != 1 or mig.count('CREATE VIEW public.') != 1 or mig.count('CREATE UNIQUE INDEX ') != 1 or 'INSERT INTO public.ctc_config_implicite' not in mig or 'DO $post$' not in mig: sys.exit('20270206a extrasa: forma neasteptata')
if rev.count('DROP FUNCTION public.') != 1 or rev.count('CREATE OR REPLACE FUNCTION public.') != 1 or rev.count('DROP VIEW public.') != 1 or rev.count('DROP INDEX public.') != 1 or 'DO $post$' not in rev: sys.exit('revenirea extrasa: forma neasteptata')
for nume, text in (('ddl_a', ddl_a), ('ddl_b', ddl_b), ('ddl_c', ddl_c), ('ddl_d', ddl_d), ('ddl_e', ddl_e), ('ddl_g', ddl_g), ('ddl_h', ddl_h), ('ddl_i', ddl_i), ('ddl_j', ddl_j), ('mig_f', mig), ('rev_f', rev)):
    open(d + '/' + nume + '.sql', 'w', encoding='utf-8').write(text)
print('     extras: schelete, S0a %d, S0b %d, S9a %d, S6 %d, S6+ %d, 20270130b %d, S4a %d, 20270201a %d, 20270204b %d, 20270206a %d, revenirea %d caractere' % (len(ddl_a), len(ddl_b), len(ddl_c), len(ddl_d), len(ddl_e), len(ddl_g), len(ddl_h), len(ddl_i), len(ddl_j), len(mig), len(rev)))
PY
ok $? "SQL-ul extras (scheletele, lantul pana la 20270204b, 20270206a cu lock-urile, revenirea)"
[ "$esec" = 0 ] || exit 1
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/schelet.sql" > /dev/null; ok $? "scheletele"
for x in a b c d e g h i j; do psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_$x.sql" > /dev/null; ok $? "schimbarea ddl_$x (o tranzactie)"; done
astept '0|0|0|1' "$(q "$STARE_F")" "starea de pornire = lantul pana la 20270204b (fara 20270206a; implicitele v1)"
[ "$esec" = 0 ] || exit 1

# ── fixturile: ED / ED2 (steag + ctc editor, nerestrânși), proiectele, template-ul activ cu 3 poziții, cărțile C1…C5 pe T1 cu unitatea T1 ──
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<SQL > /dev/null
INSERT INTO auth.users (id) VALUES ('$U_ED'), ('$U_ED2');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc) VALUES ('$U_ED', 'EDITOR A', 'manager_santier', false, true), ('$U_ED2', 'EDITOR B', 'manager_santier', false, true);
INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true) ON CONFLICT (key) DO NOTHING;
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$U_ED', 'ctc', 'editor'), ('$U_ED2', 'ctc', 'editor');
INSERT INTO public.executie_proiecte (id, cod_intern, nume) OVERRIDING SYSTEM VALUE VALUES ($P1, 'TEST-IMP2-1', 'Proiect 1'), ($P2, 'TEST-IMP2-2', 'Proiect 2'), ($P3, 'TEST-IMP2-3', 'Proiect 3'),
  ($P4, 'TEST-IMP2-4', 'Proiect 4'), ($P5, 'TEST-IMP2-5', 'Proiect 5'), ($P6, 'TEST-IMP2-6', 'Proiect 6'), ($PX, 'TEST-IMP2-X', 'Proiect X'), ($PV, 'TEST-IMP2-V', 'Proiect V');
INSERT INTO public.ctc_templates (id, beneficiar_nume, denumire, activ) OVERRIDING SYSTEM VALUE VALUES ($T1, 'Beneficiar', 'Template concurenta', true);
INSERT INTO public.ctc_template_pozitii (id, template_id, categorie, denumire_document, ordine, obligatoriu, repetabil) OVERRIDING SYSTEM VALUE VALUES
  ($PG, $T1, 'Cat', 'Pozitia generala', 10, true, false), ($PT, $T1, 'PVLA lucrări ascunse', 'Pozitia pe tronson', 610, true, true), ($PO, $T1, 'As-Built / scheme', 'Pozitia optionala', 930, false, false);
INSERT INTO public.ctc_carti (id, proiect_id, template_id, denumire_obiectiv, tronsoane) OVERRIDING SYSTEM VALUE VALUES ($C1, $P1, $T1, 'Cartea 1', ARRAY['T1']), ($C2, $P2, $T1, 'Cartea 2', ARRAY['T1']),
  ($C3, $P3, $T1, 'Cartea 3', ARRAY['T1']), ($C4, $P4, $T1, 'Cartea 4', ARRAY['T1']), ($C5, $P5, $T1, 'Cartea 5', ARRAY['T1']), ($C6, $P6, $T1, 'Cartea 6', ARRAY['T1']);
SQL
ok $? "fixturile (ED / ED2, proiectele, template-ul cu 3 pozitii, cartile C1..C6)"
astept 6 "$(q "SELECT count(*) FROM public.ctc_carti WHERE id IN ($C1, $C2, $C3, $C4, $C5, $C6)")" "cele 6 carti ale probei exista (C6 = c_lock_carte_vs_direct)"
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
# rezultatul unei interogări din sesiunea A, DETERMINIST (Jakarinos r3 P1-1): interogarea FĂRĂ „;” + `\gset` (coloana `rez` → variabila :rez) + `\warn REZ_<marcaj> :rez`
# pe stderr — canalul citit linie cu linie de asteaptaA, deci linia e în A_ERR când marcajul pasului a ajuns. Stdout-ul lui psql spre fișier NU se folosește: e
# formatat ca tabel (antet / footer) și poate fi încă în buffer când marcajul de pe stderr a ajuns. Folosire: pasA X "$(compl_gset C)" '\gset' '\warn REZ_X :rez'; rezA X
compl_gset() { printf "SELECT (r ->> 'inserate') || '|' || (r ->> 'existente_template') AS rez FROM (SELECT public.fn_ctc_checklist_completeaza(%s, %s) AS r) x" "$1" "$POZ"; }
rezA() { sed -n "s/^REZ_$1 //p" "$A_ERR" | tail -n 1; }
randuri() { q "SELECT count(*) FROM public.ctc_documente_carte WHERE carte_id = $1"; }
dubluri() { q "SELECT count(*) FROM (SELECT 1 FROM public.ctc_documente_carte WHERE carte_id = $1 AND template_pozitie_id IS NOT NULL GROUP BY carte_id, template_pozitie_id, tronson HAVING count(*) > 1) z"; }

# c_lock_carte_vs_direct și c_template_vs_rpc (r1) și c_rand_pierdut (r2) au fost adăugate după runda 1: `set -u` oprește scriptul la prima variabilă nedefinită,
# așa că fiecare variabilă folosită de un scenariu e verificată aici, înaintea scenariilor (bash -n nu vede variabilele nedefinite; Jakarinos r2 P1)
for v in U_ED U_ED2 P1 P2 P3 P4 P5 P6 PX PV T1 PG PT PO C1 C2 C3 C4 C5 C6; do [ -n "${!v:-}" ] || { echo "refuz: variabila $v a probei nu e definita" >&2; exit 2; }; done

# ── c_mig_nowait_doc ──
echo "c_mig_nowait_doc: A insereaza un rand de checklist NECOMIS (ROW EXCLUSIVE pe ctc_documente_carte); B ruleaza migrarea → 55P03 imediat (LOCK NOWAIT), nimic schimbat"
{
  deschideA
  pasA M0a "BEGIN;" "$(ca $U_ED)" "$(direct_sql $C1)"; astept 00000 "$A_STARE" "A: randul de checklist NECOMIS"
  ruleazaB_fisier mig0 "$MARCAJ_MIG" "$D/mig_f.sql"
  contine 'could not obtain lock' "$B_LOG" "B: migrarea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s (nu asteapta scrierea)"
  pasA M0b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  inchideA
  astept '0|0|0|1' "$(q "$STARE_F")" "20270206a neaplicata dupa refuz"
}

# ── c_mig_nowait_impl ──
echo "c_mig_nowait_impl: A citeste implicitele intr-o tranzactie NECOMISA (ACCESS SHARE pe ctc_config_implicite); B ruleaza migrarea → 55P03 imediat; A ROLLBACK"
{
  deschideA
  pasA M1a "BEGIN;" "$(ca $U_ED)" "SELECT count(*) FROM public.ctc_config_implicite;"; astept 00000 "$A_STARE" "A: citirea implicitelor, tranzactia NECOMISA"
  ruleazaB_fisier mig1 "$MARCAJ_MIG" "$D/mig_f.sql"
  contine 'could not obtain lock' "$B_LOG" "B: migrarea refuza imediat (55P03, ACCESS EXCLUSIVE NOWAIT pe implicite)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s"
  pasA M1b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  inchideA
  astept '0|0|0|1' "$(q "$STARE_F")" "20270206a neaplicata dupa refuz"
}

# ── c_mig_vs_citire ──
echo "c_mig_vs_citire: A aplica 20270206a NECOMIS; B citeste checklist-ul (ED, RLS) → NU asteapta; B2 citeste implicitele → asteapta; A COMMIT → B2 2 randuri"
{
  deschideA
  pasA V1a "BEGIN;" "$MARCAJ_MIG" "\\i $D/mig_f.sql"; astept 00000 "$A_STARE" "A: 20270206a executata, NECOMISA"
  pornesteB v1 "$(ca $U_ED)" "SELECT count(*) FROM public.ctc_documente_carte;"
  asteaptaBtoate; rezB v1; astept 00000 "$B_STARE" "B: citirea checklist-ului trece FARA sa astepte migrarea (SHARE ROW EXCLUSIVE permite citirea)"
  pornesteB v2 "$(ca $U_ED)" "SELECT count(*) FROM public.ctc_config_implicite;"
  bariera 1
  pasA V1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB v2; astept 00000 "$B_STARE" "B2: citirea implicitelor trece dupa COMMIT"
  astept 2 "$B_REZULTAT" "B2: 2 randuri (v1 + v2)"
  inchideA
  astept '1|1|1|2' "$(q "$STARE_F")" "20270206a aplicata (vederea, indexul, RPC-ul, 2 versiuni de implicite)"
  astept '2|intercalate|da|da' "$(q "SELECT versiune || '|' || locul_probelor || '|' || cuplari_dupa_proba_finala || '|' || inchidere_dupa_proba_finala FROM public.v_ctc_config_implicite_active a WHERE a.profil_versiune_id = $PROFIL")" "vederea activa = v2"
}

# ── c_rev_nowait ──
echo "c_rev_nowait: A o completare prin RPC NECOMISA (randuri noi in checklist); B revenirea → 55P03 imediat, nimic schimbat; A ROLLBACK"
{
  deschideA
  pasA R2a "BEGIN;" "$(ca $U_ED)" "$(compl_sql $C1)"; astept 00000 "$A_STARE" "A: completarea C1 NECOMISA"
  ruleazaB_fisier rev0 "$MARCAJ_REV" "$D/rev_f.sql"
  contine 'could not obtain lock' "$B_LOG" "B: revenirea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s"
  pasA R2b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  inchideA
  astept '1|1|1|2' "$(q "$STARE_F")" "20270206a intacta dupa revenirea refuzata"
  astept 0 "$(randuri $C1)" "randurile lui A nu exista (ROLLBACK)"
}

# ── c_complet_dublu ──
echo "c_complet_dublu: A completeaza C2 NECOMIS; B aceeasi completare pe C2 → asteapta (cartea FOR UPDATE); A COMMIT → B 00000 cu 0 inserate; 3 randuri, fara dubluri"
{
  deschideA
  pasA K1a "BEGIN;" "$(ca $U_ED)" "$(compl_sql $C2)"; astept 00000 "$A_STARE" "A: completarea C2, NECOMISA"
  pornesteB k1 "$(ca $U_ED2)" "$(compl_sql $C2)"
  bariera 1
  astept 1 "$(q "SELECT count(*) FROM pg_stat_activity b WHERE b.application_name = 'cp_B_k1' AND b.wait_event_type = 'Lock' AND b.wait_event = 'transactionid'")" "B asteapta pe tranzactia lui A (cartea FOR UPDATE)"
  pasA K1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB k1; astept 00000 "$B_STARE" "B: completarea dupa COMMIT-ul lui A → trece"
  astept '0|3' "$B_REZULTAT" "B: 0 inserate, 3 existente"
  inchideA
  astept '3|0' "$(q "SELECT (SELECT count(*) FROM public.ctc_documente_carte WHERE carte_id = $C2) || '|' || $(dubluri $C2)")" "exact 3 randuri pe C2, fara dubluri"
}

# ── c_complet_vs_direct ──
echo "c_complet_vs_direct: A completeaza C3 NECOMIS; B (ED2) insereaza DIRECT aceeasi pozitie generala → asteapta (indexul unic); A COMMIT → B 23505"
{
  deschideA
  pasA K2a "BEGIN;" "$(ca $U_ED)" "$(compl_sql $C3)"; astept 00000 "$A_STARE" "A: completarea C3, NECOMISA"
  pornesteB k2 "$(ca $U_ED2)" "$(direct_sql $C3)"
  bariera 1
  pasA K2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB k2; astept 23505 "$B_STARE" "B: inserarea directa a dublurii → 23505"
  contine 'ctc_documente_carte_template_unitate_uq' "$B_MSG" "B: pe indexul unic al checklist-ului"
  inchideA
  astept '3|0' "$(q "SELECT (SELECT count(*) FROM public.ctc_documente_carte WHERE carte_id = $C3) || '|' || $(dubluri $C3)")" "doar randurile lui A pe C3, fara dubluri"
}

# ── c_direct_dublu ──
echo "c_direct_dublu: A insereaza DIRECT pozitia generala pe C4 NECOMIS; B aceeasi pozitie → asteapta; A ROLLBACK → B 00000 (randul lui B ramane singur)"
{
  deschideA
  pasA U1a "BEGIN;" "$(ca $U_ED)" "$(direct_sql $C4)"; astept 00000 "$A_STARE" "A: pozitia generala pe C4, NECOMISA"
  pornesteB u1 "$(ca $U_ED2)" "$(direct_sql $C4)"
  bariera 1
  pasA U1b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  asteaptaBtoate; rezB u1; astept 00000 "$B_STARE" "B: dupa ROLLBACK-ul lui A, inserarea lui B trece"
  inchideA
  astept '1|0' "$(q "SELECT (SELECT count(*) FROM public.ctc_documente_carte WHERE carte_id = $C4) || '|' || $(dubluri $C4)")" "un singur rand pe C4"
}

# ── c_acces_retras ──
echo "c_acces_retras: A completeaza C5 NECOMIS (ED); B aceeasi completare pe C5 (ED) → asteapta cartea; C restrange ED la PX + COMMIT; A COMMIT → B 42501 generic"
{
  deschideA
  pasA Y1a "BEGIN;" "$(ca $U_ED)" "$(compl_sql $C5)"; astept 00000 "$A_STARE" "A: completarea C5, NECOMISA"
  pornesteB y1 "$(ca $U_ED)" "$(compl_sql $C5)"
  bariera 1
  q "INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('$U_ED', $PX, 'editor');" > /dev/null; ok $? "C: contul restrans la proiectul X (COMMIT, cat B asteapta)"
  pasA Y1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT (cererea originala, facuta cu acces)"
  asteaptaBtoate; rezB y1; astept 42501 "$B_STARE" "B: completarea dupa retragerea accesului → 42501 (FINAL / handlerul reverifica accesul)"
  contine "$M_GEN" "$B_MSG" "B: mesajul generic al RPC-ului"
  inchideA
  astept '3|0' "$(q "SELECT (SELECT count(*) FROM public.ctc_documente_carte WHERE carte_id = $C5) || '|' || $(dubluri $C5)")" "randurile lui A (scrise cu acces) raman; nimic de la B"
  q "DELETE FROM public.executie_acces_proiect WHERE profile_id = '$U_ED';" > /dev/null; ok $? "contul redevine nerestrans"
}

# ── c_lock_carte_vs_direct ──
echo "c_lock_carte_vs_direct: A tine C6 FOR NO KEY UPDATE NECOMIS (lock-ul RPC-ului); B insereaza DIRECT pozitia generala → NU asteapta; A completeaza C6 → 2 inserate, fara deadlock"
{
  deschideA
  pasA L1a "BEGIN;" "SELECT id FROM public.ctc_carti WHERE id = $C6 FOR NO KEY UPDATE;"; astept 00000 "$A_STARE" "A: cartea C6 FOR NO KEY UPDATE, NECOMISA"
  pornesteB l1 "$(ca $U_ED2)" "$(direct_sql $C6)"
  asteaptaBtoate; rezB l1; astept 00000 "$B_STARE" "B: inserarea directa trece FARA sa astepte cartea (FK = KEY SHARE, compatibil cu NO KEY UPDATE)"
  pasA L1b "$(ca $U_ED)" "$(compl_gset $C6)" '\gset' '\warn REZ_L1b :rez'; astept 00000 "$A_STARE" "A: completarea C6 in aceeasi tranzactie, fara deadlock"
  astept '2|3' "$(rezA L1b)" "A: 2 inserate (pozitia lui B exista), 3 existente"
  pasA L1c "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  inchideA
  astept '3|0' "$(q "SELECT (SELECT count(*) FROM public.ctc_documente_carte WHERE carte_id = $C6) || '|' || $(dubluri $C6)")" "3 randuri pe C6, fara dubluri"
}

# ── c_template_vs_rpc ──
echo "c_template_vs_rpc: A completeaza C1 NECOMIS (pozitiile template-ului FOR SHARE); B modifica pozitia repetabila → asteapta; A COMMIT → B trece; randurile lui A = cele validate"
{
  deschideA
  pasA T1a "BEGIN;" "$(ca $U_ED)" "$(compl_sql $C1)"; astept 00000 "$A_STARE" "A: completarea C1, NECOMISA (pozitiile sursa FOR SHARE)"
  pornesteB t1 "" "UPDATE public.ctc_template_pozitii SET repetabil = false WHERE id = $PT;"
  bariera 1
  pasA T1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB t1; astept 00000 "$B_STARE" "B: modificarea pozitiei trece DUPA COMMIT-ul lui A"
  inchideA
  astept '3|1' "$(q "SELECT (SELECT count(*) FROM public.ctc_documente_carte WHERE carte_id = $C1) || '|' || (SELECT count(*) FROM public.ctc_documente_carte WHERE carte_id = $C1 AND template_pozitie_id = $PT AND tronson = 'T1')")" "randurile lui A = cele 3 validate (pozitia pe T1 inclusa)"
  q "UPDATE public.ctc_template_pozitii SET repetabil = true WHERE id = $PT;" > /dev/null; ok $? "pozitia redevine repetabila"
}

# ── c_rand_pierdut (garda L12 pe PG17 real) ──
echo "c_rand_pierdut: un trigger BEFORE INSERT strain inghite randul pe tronson; completarea C4 (are deja pozitia generala) → P0001, nimic scris (C4 ramane cu 1 rand)"
{
  astept 1 "$(randuri $C4)" "inainte: C4 are exact 1 rand (pozitia generala din c_direct_dublu)"
  q "CREATE FUNCTION public.cp_pierde_rand() RETURNS trigger LANGUAGE plpgsql AS \$t\$ BEGIN IF NEW.tronson IS NOT NULL THEN RETURN NULL; END IF; RETURN NEW; END \$t\$;
     CREATE TRIGGER cp_pierde_rand BEFORE INSERT ON public.ctc_documente_carte FOR EACH ROW EXECUTE FUNCTION public.cp_pierde_rand();" > /dev/null
  ok $? "trigger-ul strain care inghite randurile pe tronson e pus"
  pornesteB rp "$(ca $U_ED)" "$(compl_sql $C4)"
  asteaptaBtoate; rezB rp; astept P0001 "$B_STARE" "B: completarea cu un rand pierdut → P0001 (garda L12: fiecare pozitie ceruta trebuie sa existe)"
  contine 'nu a putut scrie toate pozițiile cerute' "$B_MSG" "B: mesajul garzii L12"
  astept '1|0' "$(q "SELECT (SELECT count(*) FROM public.ctc_documente_carte WHERE carte_id = $C4) || '|' || (SELECT count(*) FROM public.ctc_documente_carte WHERE carte_id = $C4 AND template_pozitie_id = $PO)")" "nimic scris: C4 ramane cu 1 rand, pozitia optionala (care trecea de trigger) NU a ramas"
  q "DROP TRIGGER cp_pierde_rand ON public.ctc_documente_carte; DROP FUNCTION public.cp_pierde_rand();" > /dev/null; ok $? "trigger-ul strain e scos"
  pornesteB rp2 "$(ca $U_ED)" "$(compl_sql $C4)"
  asteaptaBtoate; rezB rp2; astept 00000 "$B_STARE" "B: fara trigger, aceeasi completare trece"
  astept '2|3' "$B_REZULTAT" "B: 2 inserate (pozitia generala exista), 3 existente"
}

# ── c_creare_v2 (sanity pe PG17 real) ──
echo "c_creare_v2: ED creeaza o carte pe transgaz v1 prin fn_ctc_carte_creeaza → configuratia din implicitele v2, motivul cu „(implicite v2)”, implicite_versiune 2"
{
  KV="$(uuid)"
  # configurația creată de RPC se citește într-o INSTRUCȚIUNE SEPARATĂ (Jakarinos r3 P1-2): un subselect în același SELECT cu apelul folosește snapshotul instrucțiunii
  # exterioare, de dinaintea INSERT-ului făcut în funcție → nu l-ar vedea. Răspunsul RPC-ului → :rez (\gset), apoi SELECT-ul pe configurație (LEFT JOIN: lipsa = „LIPSA”)
  pornesteB cv "$(ca $U_ED)" "\\set rez ''
SELECT (r ->> 'implicite_versiune') || '|' || (r ->> 'configuratie_versiune') || '|' || (r ->> 'configuratie_id') AS rez FROM (SELECT public.fn_ctc_carte_creeaza('$KV'::uuid, $PROFIL, $PV, NULL, $T1, 'Cartea pe profil', 'Beneficiar', 'C-1', NULL, NULL, NULL, ARRAY['T1']::text[]) AS r) x \\gset
\\echo B_RPC :SQLSTATE
SELECT split_part(:'rez', '|', 1) || '|' || split_part(:'rez', '|', 2) || '|' || coalesce(k.locul_probelor, 'LIPSA') || '|' || coalesce(k.motiv, 'LIPSA') FROM (SELECT 1) z LEFT JOIN public.ctc_carte_configuratii k ON k.id = nullif(split_part(:'rez', '|', 3), '')::bigint;"
  asteaptaBtoate; rezB cv; astept 00000 "$(sed -n 's/^B_RPC //p' "$D/B_cv.log" | tail -n 1)" "crearea pe profil trece (SQLSTATE-ul apelului RPC)"
  astept 00000 "$B_STARE" "citirea configuratiei create trece"
  astept '2|1|intercalate|implicitele profilului transgaz v1 (implicite v2)' "$B_REZULTAT" "implicite_versiune 2, configuratia v1 din v2 (intercalate), motivul cu versiunea implicitelor"
}

if [ "$esec" = 0 ]; then echo "TOTUL OK"; else echo "ESEC: $esec asteptari nu se tin"; fi
exit 0
