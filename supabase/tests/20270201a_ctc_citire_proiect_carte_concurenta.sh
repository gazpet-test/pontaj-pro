#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270201a (CTC: citirea datelor cărții după accesul la proiect + garda surselor la sfârșitul instrucțiunii): sesiuni psql REALE, cu
# barieră explicită, pe un cluster PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta: aici accesul se ia din ALTĂ
# sesiune, comisă, cât scrierea contului e deja trecută de garda BEFORE / de verificările RPC-ului și AȘTEAPTĂ (unicitatea cheii primare cu un id dat
# explicit care se ciocnește cu o inserare necomisă, cheia străină spre cartea ținută FOR UPDATE, indexul unic al unei subtraversări, rândul coloanelor).
# Tiparul: supabase/tests/20270131a_ctc_pvla_catalog_concurenta.sh (coproc + \warn + observator pe pg_stat_activity / pg_blocking_pids, fără sleep orb).
#
# CE ATINGE (exact):
#   * BAZA: creează <nume_baza_noua> (refuză dacă există) și o ȘTERGE la final (DROP DATABASE … WITH (FORCE)), inclusiv la întrerupere (trap).
#   * ROLURI la nivel de CLUSTER: anon, authenticated (NOLOGIN NOINHERIT), service_role (NOLOGIN NOINHERIT BYPASSRLS) — create DOAR dacă lipsesc și ȘTERSE la
#     final doar cele create aici → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da (NU pe clona de producție).
#   * FIȘIERE: un folder temporar (mktemp -d) cu SQL-ul extras și jurnalele; șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice.
# CE APLICĂ: scheletele S0a + S0b + S9a + schimbările S0a / S0b / S9a / S6 / S6+ / 20270130b / 20270131a extrase EXACT ca în proba S4a, FĂRĂ gărzile
#   runnerului. 20270201a: de la LOCK-ul static până la final ($stare$, DDL-ul, $post$ — deci și amprentele deparsate pe PG17 real), cu marcajul runnerului
#   pus de probă (fără $pre$: plafonul / amprenta globală sunt ale runnerului). Revenirea: de la LOCK până la final, la fel.
#   Aplicarea completă prin runner e pasul SEPARAT al coordonatorului.
#
# CUM SE RULEAZĂ (coordonatorul; cere bash ≥ 4 (coproc), psql ≥ 13, python3, conectare ca superuser `postgres`):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres bash supabase/tests/20270201a_ctc_citire_proiect_carte_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (linia `TOTUL OK`) ȘI curățenia a reușit; 1 = o așteptare nu se ține (`ESEC: …`) sau o curățenie a eșuat;
#   2 = refuz / folosire greșită. Verdictul unui wrapper = exit 0 + `grep -qx 'TOTUL OK'` + nicio linie `  NU `.
#
# SCENARII (așteptările scrise de mână din antetul migrării):
#   c_mig_nowait      A: o citire NECOMISĂ pe ctc_registru_documente (ACCESS SHARE). B: migrarea → 55P03 IMEDIAT (LOCK … NOWAIT), nimic schimbat.
#   c_mig_vs_citire   A: migrarea NECOMISĂ (ACCESS EXCLUSIVE). B (RS, restrâns la proiectul B): citește rândurile PCCVI ale cărții A → AȘTEAPTĂ. A COMMIT →
#                     B 0 rânduri (politica nouă); înainte de migrare RS vedea 1.
#   c_garda_pk        A: inserează un rând (sursă veche) cu id X, NECOMIS. B (RV, are acces): leagă sursa „registru” pe cartea A cu ACELAȘI id X → trece
#                     de garda BEFORE, AȘTEAPTĂ unicitatea cheii primare. C: accesul lui RV la proiectul A șters, COMIS. A ROLLBACK → B își termină
#                     inserarea, iar garda de la sfârșitul instrucțiunii (după așteptare) = 42501; niciun rând X.
#   c_garda_pk_martor la fel, fără C → B 00000, rândul X există (apoi șters de ED).
#   c_garda_fk        A: cartea A FOR UPDATE. B (RV): leagă sursa „registru” → trece de garda BEFORE, AȘTEAPTĂ cheia străină (FOR KEY SHARE pe carte).
#                     C: accesul luat, COMIS. A COMMIT → B 42501 (garda de la sfârșitul instrucțiunii); nicio legătură nouă.
#   c_s6_final        A (ED): subtraversarea TA5 pe cartea A NECOMISĂ. B (RV): TA5 pe aceeași carte → trece de verificările RPC-ului (inclusiv cea de după
#                     lock-uri), AȘTEAPTĂ indexul unic al codului. C: accesul luat, COMIS. A ROLLBACK → B 42501 (FINAL, înaintea rezultatului); nicio TA5.
#   c_s6_retry        A (RV): TA6 cu cheia K NECOMISĂ. B (RV): aceeași cheie → AȘTEAPTĂ cheia. C: accesul luat, COMIS. A COMMIT → B 42501 (RETRY), nu
#                     subtraversarea lui A.
#   ÎNCADRAREA (clasa P1-ului 20270130b r6), fiecare cu martor (fără C = răspunsul diferențiat):
#   c_s6_unic         A (ED): TA7 NECOMISĂ. B (RV): TA7 → AȘTEAPTĂ indexul unic. C: accesul luat. A COMMIT → B EXACT 42501 + mesajul generic (martorul
#                     c_s6_unic_m, TA8: 23505 ridicat de INSERT-ul însuși după așteptare).
#   c_s6_anulata      A (ED): anulează TA6, NECOMIS. B (RV): anulează TA6 → AȘTEAPTĂ rândul. C: accesul luat. A COMMIT → B EXACT 42501 + mesajul generic
#                     (martorul c_s6_anulata_m, TA8: 23514 „deja anulată”).
#   c_s4a_final       A: rândul coloanelor PCCVI FOR UPDATE. B (RV): coloane noi pe v1 → trece de verificarea de după lock-ul cărții, AȘTEAPTĂ rândul. C:
#                     accesul luat, COMIS. A COMMIT → B 42501 (FINAL); coloanele rămân v1.
#   c_rev_nowait      A: o citire NECOMISĂ pe ctc_registru_documente. B: revenirea → 55P03 IMEDIAT, nimic schimbat.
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
MIG_F="$RADACINA/supabase/migrations/20270201a_ctc_citire_proiect_carte.sql"
REV_F="$RADACINA/supabase/revenire/20270201a_ctc_citire_proiect_carte_ROLLBACK.sql"
SCH_A="$RADACINA/supabase/tests/20270122a_ctc_carte_schelet_schelet.sql"
SCH_B="$RADACINA/supabase/tests/20270123a_ctc_registru_documente_schelet.sql"
SCH_C="$RADACINA/supabase/tests/20270126a_ctc_wps_sudori_schelet.sql"
for f in "$MIG_A" "$MIG_B" "$MIG_C" "$MIG_D" "$MIG_E" "$MIG_G" "$MIG_H" "$MIG_F" "$REV_F" "$SCH_A" "$SCH_B" "$SCH_C"; do [ -r "$f" ] || { echo "lipseste $f" >&2; exit 2; }; done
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

D="$(mktemp -d -t cp_citacc_XXXXXX)"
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
# ED = editor CTC nerestrâns; RV = editor CTC restrâns la A + B (i se ia A); RS = editor CTC restrâns doar la B
U_ED=00000000-0000-4000-8000-0000000201f1; U_RV=00000000-0000-4000-8000-0000000201f2; U_RS=00000000-0000-4000-8000-0000000201f3
PA=941; PB=942; CA=141; CB=142; IDX=7770141
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }
uuid() { python3 -c 'import uuid; print(uuid.uuid4())'; }
SETARI="'{\"plansa_pvla\": \"plansa_unitatii\", \"forma_tabel_sudura\": \"grupat_pe_echipe\", \"locul_probelor\": \"intercalate\", \"cuplari_dupa_proba_finala\": \"da\", \"inchidere_dupa_proba_finala\": \"da\", \"locul_etalonarilor\": \"langa_proba\", \"isc_pe_fd\": \"dupa_program_avizat\", \"informare_autoritati\": \"ceruta\", \"pachet_proba\": \"cerut\", \"pachet_lansare\": \"cerut\", \"numerotare\": {\"pvrc\": \"serie_comuna_proiect_volum\", \"pvla\": \"serie_comuna_proiect_volum\", \"pv_proba\": \"serie_comuna_proiect_volum\", \"fd_proba\": \"registrul_constructorului\", \"pvv\": \"fara_numar\", \"tabel_sudura\": \"numerotare_proprie\", \"buletin_vt\": \"numerotare_proprie\", \"decizie\": \"dezactivat\"}, \"volume\": [\"conducta\"]}'::jsonb"
PROFIL="(SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1)"
# subtraversarea nouă: <cheie> <cod>
sub_sql() { printf "SELECT (s).id FROM (SELECT public.fn_ctc_subtraversare_salveaza('%s'::uuid, %s, NULL, NULL, '%s', 'concurenta', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL, NULL) AS s) x;" "$1" "$CA" "$2"; }
# coloanele PCCVI: <cheie> <rand> <versiune citita|NULL> <granularitate>
col_sql() { printf "SELECT (k).versiune FROM (SELECT public.fn_ctc_pccvi_coloane_salveaza('%s'::uuid, %s, %s, '{\"formular\": [\"pvla\"], \"semnatari\": [\"B\", \"E\"], \"sondaj_proiectant\": \"nu\", \"isc_participa\": \"nu\", \"granularitate\": \"%s\", \"bm_cerute\": null}'::jsonb) AS k) x;" "$1" "$2" "$3" "$4"; }
# starea 20270201a: funcțiile noi + cele 3 trigger-e de la sfârșitul instrucțiunii
STARE_F="SELECT (SELECT count(*) FROM pg_proc WHERE proname IN ('fn_ctc_carte_citire', 'fn_ctc_doc_sursa_garda_final')) || '|' || (SELECT count(*) FROM pg_trigger WHERE tgname LIKE 'trg\\_ctc\\_doc\\_sursa\\_garda\\_final\\_%')"
REPUNE="INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('$U_RV', $PA, 'viewer') ON CONFLICT DO NOTHING;"
IA_ACCES="DELETE FROM public.executie_acces_proiect WHERE profile_id = '$U_RV' AND proiect_id = $PA;"
MARCAJ_MIG="SELECT set_config('gazpet.livrare_migrare', '20270201a_ctc_citire_proiect_carte:' || txid_current(), true);"
MARCAJ_REV="SELECT set_config('gazpet.livrare_migrare', '20270201a_ctc_citire_proiect_carte_ROLLBACK:' || txid_current(), true);"

# ── 0. rolurile (doar cele care lipsesc), baza, scheletele, lanțul până la 20270131a ──
echo "0. baza de unica folosinta: scheletele S0a + S0b + S9a, schimbarile S0a, S0b, S9a, S6, S6+, 20270130b, 20270131a (fara garzile runnerului); 20270201a extrasa"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' '), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')") "
for r in anon authenticated service_role; do
  case "$EXISTENTE" in *" $r "*) continue;; esac
  case "$r" in service_role) atr='NOLOGIN NOINHERIT BYPASSRLS';; *) atr='NOLOGIN NOINHERIT';; esac
  if "${PSM[@]}" -c "CREATE ROLE \"$r\" $atr" > /dev/null; then ROLURI_CREATE+=("$r"); else echo "refuz: CREATE ROLE $r a esuat" >&2; exit 2; fi
done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
if "${PSM[@]}" -c "CREATE DATABASE \"$BAZA\"" > /dev/null; then BAZA_CREATA=1; ok 0 "CREATE DATABASE $BAZA"; else echo "refuz: CREATE DATABASE $BAZA a esuat" >&2; exit 2; fi
python3 - "$SCH_A" "$SCH_B" "$SCH_C" "$MIG_A" "$MIG_B" "$MIG_C" "$MIG_D" "$MIG_E" "$MIG_G" "$MIG_H" "$MIG_F" "$REV_F" "$D" <<'PY'
import sys
sch_a, sch_b, sch_c, mig_a, mig_b, mig_c, mig_d, mig_e, mig_g, mig_h, mig_f, rev_f, d = sys.argv[1:14]
citeste = lambda p: open(p, encoding='utf-8').read().replace('\r', '')
SA, SB, SC, MA, MB, MC, MD, ME, MG, MH, MF, RF = map(citeste, (sch_a, sch_b, sch_c, mig_a, mig_b, mig_c, mig_d, mig_e, mig_g, mig_h, mig_f, rev_f))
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
LOCK_G = 'LOCK TABLE public.ctc_carti IN SHARE ROW EXCLUSIVE MODE NOWAIT;'
if MG.count('\n' + LOCK_G + '\n') != 1: sys.exit('20270130b: LOCK-ul static nu apare exact o data')
ddl_g = "SET LOCAL lock_timeout = '100ms';\n" + LOCK_G + '\n' + sectiune(MG, '\n-- ─── 2. Corpurile noi', '\n-- ─── 3. Postcondi', '20270130b')
# 20270131a: ca proba ei de concurenta (lock-ul + citirea datelor din $pre$ intr-un DO propriu + schimbarile pana la postconditii)
INC_LOCK = '  -- L01 / L06 / L14: lock-ul'
if MH.count(INC_LOCK) != 1: sys.exit('20270131a: marcajul lock-ului nu apare exact o data')
lock_h = MH[MH.index(INC_LOCK):MH.index('\nEND $pre$;\n') + 1]
ddl_h = ("DO $lock$\nBEGIN\n  PERFORM set_config('lock_timeout', '100ms', true);\n  PERFORM set_config('search_path', 'public, pg_temp', true);\n" + lock_h + "END $lock$;\n"
         + sectiune(MH, '\nEND $pre$;\n', '\n-- ─── 10. Postcondi', '20270131a'))
# 20270201a: de la LOCK-ul static pana la final ($stare$ + DDL + $post$), cu setarile din $pre$ (lock_timeout 100ms, search_path); marcajul il pune proba
LOCK_F = 'LOCK TABLE public.ctc_documente_carte, public.ctc_carte_configuratii, public.ctc_carte_unitati, public.ctc_pccvi_randuri, public.ctc_pccvi_confirmari, public.ctc_registru_serii, public.ctc_registru_documente, public.ctc_registru_semnaturi, public.ctc_registru_intentii, public.v_ctc_carte_schelet IN ACCESS EXCLUSIVE MODE NOWAIT;'
for t, nume in ((MF, '20270201a'), (RF, 'revenirea 20270201a')):
    if t.count('\n' + LOCK_F + '\n') != 1: sys.exit(nume + ': LOCK-ul static nu apare exact o data')
SETARI = "SET LOCAL lock_timeout = '100ms';\nSET LOCAL search_path = public, pg_temp;\n"
mig = SETARI + MF[MF.index('\n' + LOCK_F + '\n') + 1:]
rev = SETARI + RF[RF.index('\n' + LOCK_F + '\n') + 1:]
for ddl, nume in ((ddl_a, '20270122a'), (ddl_b, '20270123a'), (ddl_c, '20270126a'), (ddl_d, '20270129a'), (ddl_e, '20270130a'), (ddl_g, '20270130b'), (ddl_h, '20270131a'), (mig, '20270201a'), (rev, 'revenirea')):
    for interzis in ('DO $pre$', "current_setting('gazpet.plafon_tranzactie'", 'ag_ina_'):
        if interzis in ddl: sys.exit(nume + ': sectiunea extrasa contine o garda a runnerului: ' + interzis)
if mig.count('CREATE OR REPLACE FUNCTION public.') != 4 or mig.count('ALTER POLICY ') != 9 or mig.count('CREATE TRIGGER trg_ctc_doc_sursa_garda_final_') != 3 or 'DO $post$' not in mig: sys.exit('20270201a extrasa: forma neasteptata')
if rev.count('CREATE OR REPLACE FUNCTION public.') != 4 or rev.count('ALTER POLICY ') != 9 or rev.count('DROP TRIGGER trg_ctc_doc_sursa_garda_final_') != 3: sys.exit('revenirea extrasa: forma neasteptata')
for nume, text in (('ddl_a', ddl_a), ('ddl_b', ddl_b), ('ddl_c', ddl_c), ('ddl_d', ddl_d), ('ddl_e', ddl_e), ('ddl_g', ddl_g), ('ddl_h', ddl_h), ('mig_f', mig), ('rev_f', rev)):
    open(d + '/' + nume + '.sql', 'w', encoding='utf-8').write(text)
print('     extras: schelete, S0a %d, S0b %d, S9a %d, S6 %d, S6+ %d, 20270130b %d, S4a %d, 20270201a %d, revenirea %d caractere' % (len(ddl_a), len(ddl_b), len(ddl_c), len(ddl_d), len(ddl_e), len(ddl_g), len(ddl_h), len(mig), len(rev)))
PY
ok $? "SQL-ul extras (scheletele, lantul pana la 20270131a, 20270201a cu lock-ul, revenirea)"
[ "$esec" = 0 ] || exit 1
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/schelet.sql" > /dev/null; ok $? "scheletele"
for x in a b c d e g h; do psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_$x.sql" > /dev/null; ok $? "schimbarea ddl_$x (o tranzactie)"; done
astept '0|0' "$(q "$STARE_F")" "starea de pornire = lantul pana la 20270131a (fara 20270201a)"
[ "$esec" = 0 ] || exit 1

# ── fixturile: ED (nerestrâns), RV (A + B), RS (doar B); cărțile A / B cu configurație, un rând PCCVI pe A cu coloane v1, un document semnat cu scan pe A ──
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<SQL > /dev/null
INSERT INTO auth.users (id) VALUES ('$U_ED'), ('$U_RV'), ('$U_RS');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc) VALUES ('$U_ED', 'EDITOR', 'manager_santier', false, true),
  ('$U_RV', 'RESTRANS AB', 'manager_santier', false, true), ('$U_RS', 'RESTRANS B', 'manager_santier', false, true);
INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true) ON CONFLICT (key) DO NOTHING;
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$U_ED', 'ctc', 'editor'), ('$U_RV', 'ctc', 'editor'), ('$U_RS', 'ctc', 'editor');
INSERT INTO public.executie_proiecte (id, cod_intern, nume) OVERRIDING SYSTEM VALUE VALUES ($PA, 'TEST-CIT-A', 'Proiect A'), ($PB, 'TEST-CIT-B', 'Proiect B');
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('$U_RV', $PA, 'viewer'), ('$U_RV', $PB, 'viewer'), ('$U_RS', $PB, 'viewer');
INSERT INTO public.ctc_carti (id, proiect_id, denumire_obiectiv) OVERRIDING SYSTEM VALUE VALUES ($CA, $PA, 'Cartea A'), ($CB, $PB, 'Cartea B');
SELECT set_config('request.jwt.claim.sub', '$U_ED', true);
SELECT public.fn_ctc_config_noua($CA, $PROFIL, $SETARI, 'concurenta citire');
SELECT public.fn_ctc_config_noua($CB, $PROFIL, $SETARI, 'concurenta citire');
SELECT public.fn_ctc_pccvi_rand_salveaza($CA, '1.1', 'alta', 'rand sintetic', false, NULL, 'confirmat');
SELECT public.fn_ctc_registru_emite(gen_random_uuid(), $CA, 'p2_pvla', NULL, NULL, NULL, true);
SQL
ok $? "fixturile (ED, RV, RS; cartile A / B cu configuratie; PCCVI; un document tiparit pe A)"
R1="$(q "SELECT min(id) FROM public.ctc_pccvi_randuri WHERE carte_id = $CA")"
DS="$(q "SELECT min(id) FROM public.ctc_registru_documente WHERE carte_id = $CA")"
# documentul semnat cu scan (bifele tuturor rolurilor + scanul + „semnat”) și coloanele v1 ale rândului PCCVI
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<SQL > /dev/null
SELECT set_config('request.jwt.claim.sub', '$U_ED', true);
SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), $DS, x, NULL, 'semnatar ' || x, current_date) FROM unnest((SELECT roluri_cerute FROM public.ctc_registru_documente WHERE id = $DS)) x;
INSERT INTO storage.objects (bucket_id, name) VALUES ('ctc-documente', 'registru/$CA/$DS/scan.pdf');
SELECT public.fn_ctc_registru_scan(gen_random_uuid(), $DS, 'registru/$CA/$DS/scan.pdf');
SELECT public.fn_ctc_registru_avanseaza(gen_random_uuid(), $DS, 'semnat');
$(col_sql "$(uuid)" "$R1" NULL sector)
SQL
ok $? "fixturile: documentul $DS semnat cu scan, coloanele PCCVI v1 pe randul $R1"
# ca_q <cont> <interogare>: rezultatul interogării citite ca acel cont (rolul authenticated + JWT), într-o tranzacție anulată la final
ca_q() { printf '%s\n' "BEGIN;" "$(ca "$1")" "$2" "ROLLBACK;" | psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tA | grep -v '^$' | tail -n 1; }
astept 1 "$(ca_q $U_RS "SELECT count(*) FROM public.ctc_pccvi_randuri WHERE carte_id = $CA;")" "AZI (fara 20270201a) RS, restrans la proiectul B, citeste randul PCCVI al cartii A"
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
  printf '%s\n' "SET lock_timeout = '30s';" "SET default_transaction_isolation = 'read committed';" "BEGIN;" "$2" "$3" "\\echo B_REZ :SQLSTATE" "\\echo B_MSG :LAST_ERROR_MESSAGE" "COMMIT;" "\\echo B_COMMIT :SQLSTATE" "\\echo B_CMSG :LAST_ERROR_MESSAGE" > "$D/B_$e.sql"
  PGAPPNAME="cp_B_$e" psql -X -q -w -v ON_ERROR_STOP=0 -d "$BAZA" -tA -f "$D/B_$e.sql" > "$D/B_$e.log" 2>&1 &
  B_PIDS+=($!)
}
asteaptaBtoate() { local p; for p in "${B_PIDS[@]}"; do wait "$p" 2>/dev/null; done; B_PIDS=(); }
rezB() {   # <eticheta> → B_STARE (instrucțiunea), B_COMMIT (COMMIT-ul), B_MSG, B_REZULTAT
  local e="$1"
  { echo "── B_$e ──"; cat "$D/B_$e.log"; } >> "$B_TOT"
  B_STARE="$(sed -n 's/^B_REZ //p' "$D/B_$e.log" | tail -n 1)"; [ -n "$B_STARE" ] || B_STARE='FARA_MARCAJ'
  B_COMMIT="$(sed -n 's/^B_COMMIT //p' "$D/B_$e.log" | tail -n 1)"; [ -n "$B_COMMIT" ] || B_COMMIT='FARA_MARCAJ'
  B_MSG="$(sed -n 's/^B_MSG //p' "$D/B_$e.log" | tail -n 1)"
  B_REZULTAT="$(grep -v '^B_' "$D/B_$e.log" | grep -v '^$' | grep -v '^SET$' | tail -n 1)"
}
# o migrare / revenire rulată ca sesiune B separată, cu ON_ERROR_STOP=1 (refuzul se testează în proces separat): → B_LOG, durata în ms
ruleazaB_fisier() {   # <eticheta> <prolog> <fisier> <final>
  local e="$1"
  printf '%s\n' "BEGIN;" "$2" "\\i $3" "\\echo B_REZ :SQLSTATE" "${4:-ROLLBACK};" > "$D/B_$e.sql"
  local t0 t1; t0=$(date +%s%N)
  PGAPPNAME="cp_B_$e" psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tA -f "$D/B_$e.sql" > "$D/B_$e.log" 2>&1
  t1=$(date +%s%N); B_MS=$(( (t1 - t0) / 1000000 ))
  { echo "── B_$e ──"; cat "$D/B_$e.log"; } >> "$B_TOT"
  B_LOG="$(cat "$D/B_$e.log")"
}
bariera() {
  local n="${1:-1}" r
  r="$(psql -X -q -w -d "$BAZA" -tAc "DO \$o\$ DECLARE i int := 0; BEGIN LOOP PERFORM pg_stat_clear_snapshot(); EXIT WHEN (SELECT count(*) FROM pg_stat_activity b WHERE b.datname = current_database() AND b.application_name LIKE 'cp\_B\_%' AND b.wait_event_type = 'Lock') = $n AND EXISTS (SELECT 1 FROM pg_stat_activity b WHERE b.application_name LIKE 'cp\_B\_%' AND b.wait_event_type = 'Lock' AND EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.application_name = 'cp_A' AND a.pid = ANY (pg_blocking_pids(b.pid)))); i := i + 1; IF i > 1500 THEN RAISE EXCEPTION 'cp_B_* nu asteapta (% pe Lock) pe un lock tinut de cp_A (30 s)', $n; END IF; PERFORM pg_sleep(0.02); END LOOP; END \$o\$; SELECT 'BARIERA_OK';" 2>&1)"
  astept BARIERA_OK "$r" "observatorul: $n sesiuni B asteapta pe Lock, blocate de A (pg_blocking_pids)"
}

# ── c_mig_nowait ──
echo "c_mig_nowait: A citeste ctc_registru_documente NECOMIS (ACCESS SHARE); B migrarea → 55P03 imediat (LOCK NOWAIT), nimic schimbat"
{
  deschideA
  pasA M0a "BEGIN;" "SELECT count(*) FROM public.ctc_registru_documente;"; astept 00000 "$A_STARE" "A: citirea NECOMISA"
  ruleazaB_fisier mig0 "$MARCAJ_MIG" "$D/mig_f.sql"
  contine 'could not obtain lock' "$B_LOG" "B: migrarea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s"
  pasA M0b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  inchideA
  astept '0|0' "$(q "$STARE_F")" "20270201a neaplicata dupa refuz"
}

# ── c_mig_vs_citire: migrarea NECOMISĂ (A), citirea lui RS (B) așteaptă și vede apoi politica nouă ──
echo "c_mig_vs_citire: A aplica 20270201a NECOMIS; B (RS, doar proiectul B) citeste PCCVI-ul cartii A → asteapta; A COMMIT → B 0 randuri"
{
  deschideA
  pasA V0a "BEGIN;" "$MARCAJ_MIG" "\\i $D/mig_f.sql"; astept 00000 "$A_STARE" "A: migrarea aplicata, NECOMISA (lock-urile tinute)"
  pornesteB citire "$(ca $U_RS)" "SELECT count(*) FROM public.ctc_pccvi_randuri WHERE carte_id = $CA;"
  bariera 1
  pasA V0b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT (20270201a aplicata)"
  asteaptaBtoate; rezB citire
  astept 00000 "$B_STARE" "B: citirea trece dupa COMMIT-ul migrarii"
  astept 0 "$B_REZULTAT" "B: RS (fara acces la proiectul A) vede 0 randuri PCCVI ale cartii A"
  inchideA
  astept '2|3' "$(q "$STARE_F")" "20270201a aplicata (2 functii noi, cele 3 trigger-e de la sfarsitul instructiunii)"
}
[ "$esec" = 0 ] || exit 1

# garda_luat <eticheta> <ce tine A> <apelul lui B (ca RV)> <C ia accesul: da|nu> <cum se termina A: COMMIT|ROLLBACK> <verificare> <asteptat> <B_STARE> <B_COMMIT> <descriere>
garda_luat() {
  local e="$1" tineA="$2" apelB="$3" iaC="$4" finA="$5" verif="$6" astept_v="$7" st="$8" cm="$9" desc="${10}"
  q "$REPUNE" > /dev/null
  deschideA
  pasA "${e}a" "BEGIN;" "$tineA"; astept 00000 "$A_STARE" "A: tine ($e)"
  pornesteB "$e" "$(ca $U_RV)" "$apelB"
  bariera 1
  if [ "$iaC" = da ]; then q "$IA_ACCES" > /dev/null; ok $? "C: accesul lui RV la proiectul A luat si COMIS cat B asteapta"; fi
  pasA "${e}b" "$finA;"; astept 00000 "$A_STARE" "A: $finA"
  asteaptaBtoate; rezB "$e"
  astept "$st" "$B_STARE" "B: $desc — instructiunea"
  astept "$cm" "$B_COMMIT" "B: $desc — COMMIT-ul"
  inchideA
  astept "$astept_v" "$(q "$verif")" "starea dupa: $desc"
  q "$REPUNE" > /dev/null
}
LEAGA_X="INSERT INTO public.ctc_documente_carte (id, carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES ($IDX, $CA, 'PVLA', 'legatura concurenta', 2, 'registru', 'ctc-documente', $DS);"
LEAGA="INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES ($CA, 'PVLA', 'legatura concurenta fk', 3, 'registru', 'ctc-documente', $DS);"

echo "c_garda_pk: A insereaza id X NECOMIS; B (RV) leaga sursa cu acelasi id → asteapta unicitatea; C ia accesul; A ROLLBACK → B 42501, niciun rand X"
garda_luat garda_pk "INSERT INTO public.ctc_documente_carte (id, carte_id, categorie, denumire_document, ordine) VALUES ($IDX, $CA, 'Diverse', 'rand A', 1);" "$LEAGA_X" da ROLLBACK \
  "SELECT count(*) FROM public.ctc_documente_carte WHERE id = $IDX" 0 42501 00000 "legarea cu id-ul ciocnit, acces luat in asteptare (garda de la sfarsitul instructiunii)"
echo "c_garda_pk_martor: la fel, fara C → B 00000, randul X exista (apoi sters de ED)"
garda_luat garda_pk_m "INSERT INTO public.ctc_documente_carte (id, carte_id, categorie, denumire_document, ordine) VALUES ($IDX, $CA, 'Diverse', 'rand A', 1);" "$LEAGA_X" nu ROLLBACK \
  "SELECT count(*) FROM public.ctc_documente_carte WHERE id = $IDX AND sursa = 'registru'" 1 00000 00000 "martor: aceeasi legare, accesul neatins"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -c "SELECT set_config('request.jwt.claim.sub', '$U_ED', true);" -c "DELETE FROM public.ctc_documente_carte WHERE id = $IDX;" > /dev/null; ok $? "martor: legatura stearsa de ED (garda o permite)"

echo "c_garda_fk: A tine cartea A FOR UPDATE; B (RV) leaga sursa → asteapta cheia straina; C ia accesul; A COMMIT → B 42501, nicio legatura noua"
garda_luat garda_fk "SELECT 1 FROM public.ctc_carti WHERE id = $CA FOR UPDATE;" "$LEAGA" da COMMIT \
  "SELECT count(*) FROM public.ctc_documente_carte WHERE carte_id = $CA AND sursa = 'registru'" 0 42501 00000 "legarea cu cheia straina asteptata, acces luat (garda de la sfarsitul instructiunii)"

echo "c_s6_final: A (ED) TA5 NECOMISA; B (RV) TA5 → asteapta indexul unic; C ia accesul; A ROLLBACK → B 42501 (FINAL), nicio TA5"
garda_luat s6_final "$(ca $U_ED) $(sub_sql "$(uuid)" TA5)" "$(sub_sql "$(uuid)" TA5)" da ROLLBACK \
  "SELECT count(*) FROM public.ctc_subtraversari WHERE carte_id = $CA AND cod = 'TA5'" 0 42501 00000 "subtraversarea, acces luat cat astepta indexul unic"

echo "c_s6_retry: A (RV) TA6 cu cheia K NECOMISA; B (RV) aceeasi cheie → asteapta cheia; C ia accesul; A COMMIT → B 42501 (RETRY)"
K6="$(uuid)"
garda_luat s6_retry "$(ca $U_RV) $(sub_sql "$K6" TA6)" "$(sub_sql "$K6" TA6)" da COMMIT \
  "SELECT count(*) || '|' || (SELECT count(*) FROM public.ctc_subtraversari_intentii WHERE cheie = '$K6' AND rezultat_id IS NOT NULL) FROM public.ctc_subtraversari WHERE carte_id = $CA AND cod = 'TA6'" '1|1' 42501 00000 "reincercarea cu aceeasi cheie, acces luat cat astepta cheia (subtraversarea lui A ramane)"

# ── INCADRAREA (clasa P1-ului 20270130b r6): dupa asteptare B ar da un raspuns DIFERENTIAT; fiecare cu martor (fara C = codul diferentiat) ──
M_SUB='ctc: subtraversările cer dreptul de scriere în modulul CTC'
echo "c_s6_unic_m (martor): A (ED) TA8 NECOMISA; B (RV) TA8 → asteapta indexul unic; fara C; A COMMIT → B 23505 (indexul unic al INSERT-ului)"
garda_luat s6_unic_m "$(ca $U_ED) $(sub_sql "$(uuid)" TA8)" "$(sub_sql "$(uuid)" TA8)" nu COMMIT \
  "SELECT count(*) FROM public.ctc_subtraversari WHERE carte_id = $CA AND cod = 'TA8'" 1 23505 00000 "martor: subtraversarea dubla dupa asteptare"
echo "c_s6_unic: A (ED) TA7 NECOMISA; B (RV) TA7 → asteapta; C ia accesul; A COMMIT → B EXACT 42501 + mesajul generic (nu 23505 cu cheia)"
garda_luat s6_unic "$(ca $U_ED) $(sub_sql "$(uuid)" TA7)" "$(sub_sql "$(uuid)" TA7)" da COMMIT \
  "SELECT count(*) FROM public.ctc_subtraversari WHERE carte_id = $CA AND cod = 'TA7'" 1 42501 00000 "subtraversarea dubla, acces luat cat astepta indexul unic"
astept "$M_SUB" "$B_MSG" "B: mesajul EXACT (generic, fara codul / cheia indexului)"
TA6_ID="$(q "SELECT id FROM public.ctc_subtraversari WHERE carte_id = $CA AND cod = 'TA6'")"
TA8_ID="$(q "SELECT id FROM public.ctc_subtraversari WHERE carte_id = $CA AND cod = 'TA8'")"
[ -n "$TA6_ID" ] && [ -n "$TA8_ID" ]; ok $? "subtraversarile pentru anulare: TA6 $TA6_ID, TA8 $TA8_ID (v1)"
anul_sql() { printf "SELECT (public.fn_ctc_subtraversare_anuleaza('%s'::uuid, %s, 1, '%s')).id;" "$(uuid)" "$1" "$2"; }
echo "c_s6_anulata_m (martor): A (ED) anuleaza TA8 NECOMIS; B (RV) anuleaza TA8 → asteapta randul; fara C; A COMMIT → B 23514 „deja anulata”"
garda_luat s6_anulata_m "$(ca $U_ED) $(anul_sql "$TA8_ID" A)" "$(anul_sql "$TA8_ID" RV)" nu COMMIT \
  "SELECT stare || '|' || motiv_anulare FROM public.ctc_subtraversari WHERE id = $TA8_ID" 'anulata|A' 23514 00000 "martor: anularea unei subtraversari anulate intre timp"
contine 'deja anulată' "$B_MSG" "martor: mesajul diferentiat (starea)"
echo "c_s6_anulata: A (ED) anuleaza TA6 NECOMIS; B (RV) anuleaza TA6 → asteapta; C ia accesul; A COMMIT → B EXACT 42501 + mesajul generic"
garda_luat s6_anulata "$(ca $U_ED) $(anul_sql "$TA6_ID" A)" "$(anul_sql "$TA6_ID" RV)" da COMMIT \
  "SELECT stare || '|' || motiv_anulare FROM public.ctc_subtraversari WHERE id = $TA6_ID" 'anulata|A' 42501 00000 "anularea, acces luat cat astepta randul"
astept "$M_SUB" "$B_MSG" "B: mesajul EXACT (generic, nimic despre starea subtraversarii)"

echo "c_s4a_final: A tine randul coloanelor FOR UPDATE; B (RV) coloane noi pe v1 → asteapta; C ia accesul; A COMMIT → B 42501 (FINAL), coloanele raman v1"
garda_luat s4a_final "SELECT 1 FROM public.ctc_pccvi_coloane WHERE rand_id = $R1 FOR UPDATE;" "$(col_sql "$(uuid)" "$R1" 1 obiect)" da COMMIT \
  "SELECT versiune || '|' || granularitate FROM public.ctc_pccvi_coloane WHERE rand_id = $R1" '1|sector' 42501 00000 "coloanele PCCVI, acces luat cat astepta randul"

# ── c_rev_nowait ──
echo "c_rev_nowait: A citeste ctc_registru_documente NECOMIS; B revenirea → 55P03 imediat, nimic schimbat"
{
  deschideA
  pasA R0a "BEGIN;" "SELECT count(*) FROM public.ctc_registru_documente;"; astept 00000 "$A_STARE" "A: citirea NECOMISA"
  ruleazaB_fisier rev "$MARCAJ_REV" "$D/rev_f.sql" COMMIT
  contine 'could not obtain lock' "$B_LOG" "B: revenirea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s"
  pasA R0b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  inchideA
  astept '2|3' "$(q "$STARE_F")" "20270201a intacta dupa revenirea refuzata"
}

if [ "$esec" = 0 ]; then echo "TOTUL OK"; else echo "ESEC: $esec asteptari nu se tin"; fi
