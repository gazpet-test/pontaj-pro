#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270130b (CTC: accesul la proiectul cărții în RPC-urile S0a / S0b): sesiuni psql REALE, cu barieră explicită, pe un
# cluster PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta: aici accesul se ia din ALTĂ sesiune, comisă, cât cererea
# contului e deja trecută de verificarea de la început și așteaptă un lock (al cărții / al documentului / al cheii de intenție necomise).
# Tiparul: supabase/tests/20270130a_ctc_subtraversari_tcf_planse_concurenta.sh (coproc + \warn + observator pe pg_stat_activity / pg_blocking_pids, fără sleep orb).
#
# CE ATINGE (exact):
#   * BAZA: creează <nume_baza_noua> (refuză dacă există) și o ȘTERGE la final (DROP DATABASE … WITH (FORCE)), inclusiv la întrerupere (trap).
#   * ROLURI la nivel de CLUSTER: anon, authenticated (NOLOGIN NOINHERIT), service_role (NOLOGIN NOINHERIT BYPASSRLS) — create DOAR dacă lipsesc și ȘTERSE la
#     final doar cele create aici → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da (NU pe clona de producție).
#   * FIȘIERE: un folder temporar (mktemp -d) cu SQL-ul extras și jurnalele; șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice.
# CE APLICĂ: scheletele S0a + S0b + S9a + schimbările S0a / S0b (de după „END $stare$;”), S9a, S6, S6+ (de după „END $pre$;”) până la postcondiții, extrase
#   EXACT, FĂRĂ gărzile runnerului (ca proba 20270130a). 20270130b: LOCK-ul static + corpurile noi (secțiunea „2. Corpurile noi”). Revenirea 20270130b: de la
#   „LOCK TABLE” până la final, cu marcajul runnerului pus de probă. Aplicarea completă prin runner e pasul SEPARAT al coordonatorului.
#
# CUM SE RULEAZĂ (coordonatorul; cere bash ≥ 4 (coproc), psql ≥ 13, python3, conectare ca superuser `postgres`):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres bash supabase/tests/20270130b_ctc_acces_proiect_carte_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (linia `TOTUL OK`) ȘI curățenia a reușit; 1 = o așteptare nu se ține (`ESEC: …`) sau o curățenie a eșuat;
#   2 = refuz / folosire greșită. Verdictul unui wrapper = exit 0 + `grep -qx 'TOTUL OK'` + nicio linie `  NU `.
#
# SCENARII (așteptările scrise de mână din antetul migrării: blocurile PRE / RETRY / FINAL):
#   c_mig_nowait        A: UPDATE pe rândul unei cărți (ROW EXCLUSIVE pe ctc_carti) NECOMIS. B: migrarea → 55P03 IMEDIAT (LOCK … NOWAIT), nimic schimbat.
#   c_mig_lasa_rpc      A: confirmarea PCCVI (lock de rând pe carte) NECOMISĂ. B: migrarea → trece (SHARE ROW EXCLUSIVE nu blochează lock-urile de rând), ROLLBACK.
#   c_confirma_acces    A: ține cartea FOR UPDATE. B (RV, are proiectul): confirmarea PCCVI → AȘTEAPTĂ (a trecut de verificarea de la început). C: accesul lui RV la
#                       proiect șters, COMIS. A COMMIT → B 42501 (verificarea finală, înaintea rezultatului); nicio confirmare scrisă de RV. (S0a, fără cheie)
#   c_config_acces      la fel cu fn_ctc_config_noua → 42501, nicio configurație nouă. (S0a)
#   c_emite_acces       A: ține cartea FOR UPDATE. B (RV): emiterea → AȘTEAPTĂ la FOR KEY SHARE. C: accesul șters, COMIS. A COMMIT → B 42501; nici documentul, nici cheia
#                       lui B. (S0b, după revendicarea cheii)
#   c_tipareste_acces   A: ține ciorna FOR UPDATE. B (RV): tipărirea → AȘTEAPTĂ la lock-ul documentului (DUPĂ lock-ul cărții și configurația). C: accesul șters,
#                       COMIS. A COMMIT → B 42501 (verificarea finală, înaintea rezultatului); ciorna netipărită, niciun număr alocat. (review r1 P1)
#   c_versiune_acces    la fel cu versiunea nouă a unui document tipărit → 42501, nicio versiune nouă. (review r1 P1)
#   (garda surselor fn_ctc_doc_sursa_garda NU e în 20270130b — decizia chat-ului 03.12.2026, varianta B; scenariile ei au ieșit odată cu ea)
#   c_anuleaza_acces    A: ține documentul FOR UPDATE. B (RV): anularea → AȘTEAPTĂ la lock-ul documentului. C: accesul șters, COMIS. A COMMIT → B 42501; documentul
#                       neanulat. (S0b, lock pe document)
#   r6 P1, pe CLASĂ (ÎNCADRAREA): accesul luat cât B AȘTEAPTĂ, iar după lock B ar da un răspuns DIFERENȚIAT → EXACT 42501 + mesajul generic (nimic
#   despre starea cărții); fiecare are MARTORUL lui (același scenariu, fără luarea accesului) = răspunsul diferențiat, ca proba să nu fie vacuă:
#   c_config_identica   A: ține cartea FOR UPDATE. B (RV): configurația IDENTICĂ cu cea activă → AȘTEAPTĂ. C: accesul șters. A COMMIT → B 42501 (martor: 23505
#                       „identică cu versiunea activă N”). (eroarea explicită de stare, cazul din review)
#   c_anulat_deja       A (ED): anulează documentul, NECOMIS. B (RV): anulează același document → AȘTEAPTĂ. C: accesul șters. A COMMIT → B 42501 (martor pe alt
#                       document: 23514 „deja anulat”). (starea scrisă de cererea concurentă)
#   c_serie_dubla       A (ED): seria istorică „Z”, NECOMISĂ. B (RV): aceeași etichetă → AȘTEAPTĂ la indexul unic. C: accesul șters. A COMMIT → B 42501 (martor:
#                       23505 din indexul unic). (eroarea ridicată de INSTRUCȚIUNEA însăși după așteptare)
#   c_cheie_ct409       A (ED): emiterea cu cheia K, NECOMISĂ. B (RV): tipărirea cu ACEEAȘI cheie → AȘTEAPTĂ cheia. C: accesul șters. A COMMIT → B 42501 (martor:
#                       CT409 „cheia … folosită pentru altă cerere”). (eroarea din funcția chemată, după așteptare)
#   c_retry_acces       A (RV): emiterea cu cheia K1 NECOMISĂ. B (RV): aceeași cheie → AȘTEAPTĂ cheia lui A. C: accesul șters, COMIS. A COMMIT (A trecuse deja de
#                       verificări) → B 42501 (reverificarea la reîncercare), nu documentul lui A.
#   c_retry_drept       la fel, cu dreptul CTC al lui RV coborât la viewer (C, COMIS) → B 42501.
#   c_rev_nowait        A: UPDATE pe rândul unei cărți NECOMIS. B: revenirea → 55P03 IMEDIAT, nimic schimbat.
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
MIG_F="$RADACINA/supabase/migrations/20270130b_ctc_acces_proiect_carte.sql"
REV_F="$RADACINA/supabase/revenire/20270130b_ctc_acces_proiect_carte_ROLLBACK.sql"
SCH_A="$RADACINA/supabase/tests/20270122a_ctc_carte_schelet_schelet.sql"
SCH_B="$RADACINA/supabase/tests/20270123a_ctc_registru_documente_schelet.sql"
SCH_C="$RADACINA/supabase/tests/20270126a_ctc_wps_sudori_schelet.sql"
for f in "$MIG_A" "$MIG_B" "$MIG_C" "$MIG_D" "$MIG_E" "$MIG_F" "$REV_F" "$SCH_A" "$SCH_B" "$SCH_C"; do [ -r "$f" ] || { echo "lipseste $f" >&2; exit 2; }; done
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

D="$(mktemp -d -t cp_s0aacc_XXXXXX)"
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
U_ED=00000000-0000-4000-8000-0000000130f1; U_RV=00000000-0000-4000-8000-0000000130f2
PA=917; PB=918; CA=107; CB=108
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }
uuid() { python3 -c 'import uuid; print(uuid.uuid4())'; }
SETARI="'{\"plansa_pvla\": \"plansa_unitatii\", \"forma_tabel_sudura\": \"grupat_pe_echipe\", \"locul_probelor\": \"intercalate\", \"cuplari_dupa_proba_finala\": \"da\", \"inchidere_dupa_proba_finala\": \"da\", \"locul_etalonarilor\": \"langa_proba\", \"isc_pe_fd\": \"dupa_program_avizat\", \"informare_autoritati\": \"ceruta\", \"pachet_proba\": \"cerut\", \"pachet_lansare\": \"cerut\", \"numerotare\": {\"pvrc\": \"serie_comuna_proiect_volum\", \"pvla\": \"serie_comuna_proiect_volum\", \"pv_proba\": \"serie_comuna_proiect_volum\", \"fd_proba\": \"registrul_constructorului\", \"pvv\": \"fara_numar\", \"tabel_sudura\": \"numerotare_proprie\", \"buletin_vt\": \"numerotare_proprie\", \"decizie\": \"dezactivat\"}, \"volume\": [\"conducta\"]}'::jsonb"
SETARI2="$(printf '%s' "$SETARI" | sed 's/\["conducta"\]/["conducta", "constructii"]/')"
# r6: in $SETARI ghilimelele sunt deja fara backslash; vechiul tipar (cu \\") nu schimba nimic → B trimitea configuratia IDENTICA si primea 23505
case "$SETARI2" in *'"volume": ["conducta", "constructii"]'*) ;; *) echo "refuz: SETARI2 nu difera de SETARI (volumul constructii lipseste)" >&2; exit 2;; esac
PROFIL="(SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1)"
# starea: confirmarea PCCVI are blocurile 20270130b (1 = da)
STARE_B="SELECT (position('20270130b' IN (SELECT prosrc FROM pg_proc WHERE oid = 'public.fn_ctc_pccvi_confirma(bigint, text)'::regprocedure)) > 0)::int"
# accesul lui RV la proiectul A: repus (pentru scenariul următor)
REPUNE="INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('$U_RV', $PA, 'viewer') ON CONFLICT DO NOTHING; UPDATE public.user_module_access SET access_level = 'editor' WHERE profile_id = '$U_RV' AND module = 'ctc';"
IA_ACCES="DELETE FROM public.executie_acces_proiect WHERE profile_id = '$U_RV' AND proiect_id = $PA;"

# ── 0. rolurile (doar cele care lipsesc), baza, scheletele, schimbările S0a + S0b + S9a + S6 + S6+ ──
echo "0. baza de unica folosinta: scheletele S0a + S0b + S9a, schimbarile S0a, S0b, S9a, S6, S6+ (fara garzile runnerului); 20270130b extrasa"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' '), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')") "
for r in anon authenticated service_role; do
  case "$EXISTENTE" in *" $r "*) continue;; esac
  case "$r" in service_role) atr='NOLOGIN NOINHERIT BYPASSRLS';; *) atr='NOLOGIN NOINHERIT';; esac
  if "${PSM[@]}" -c "CREATE ROLE \"$r\" $atr" > /dev/null; then ROLURI_CREATE+=("$r"); else echo "refuz: CREATE ROLE $r a esuat" >&2; exit 2; fi
done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
if "${PSM[@]}" -c "CREATE DATABASE \"$BAZA\"" > /dev/null; then BAZA_CREATA=1; ok 0 "CREATE DATABASE $BAZA"; else echo "refuz: CREATE DATABASE $BAZA a esuat" >&2; exit 2; fi
python3 - "$SCH_A" "$SCH_B" "$SCH_C" "$MIG_A" "$MIG_B" "$MIG_C" "$MIG_D" "$MIG_E" "$MIG_F" "$REV_F" "$D" <<'PY'
import sys
sch_a, sch_b, sch_c, mig_a, mig_b, mig_c, mig_d, mig_e, mig_f, rev_f, d = sys.argv[1:12]
citeste = lambda p: open(p, encoding='utf-8').read().replace('\r', '')
SA, SB, SC, MA, MB, MC, MD, ME, MF, RF = map(citeste, (sch_a, sch_b, sch_c, mig_a, mig_b, mig_c, mig_d, mig_e, mig_f, rev_f))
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
LOCK = 'LOCK TABLE public.ctc_carti IN SHARE ROW EXCLUSIVE MODE NOWAIT;'
if MF.count('\n' + LOCK + '\n') != 1: sys.exit('20270130b: LOCK-ul static nu apare exact o data')
ddl_f = ("SET LOCAL lock_timeout = '100ms';\n" + LOCK + '\n'
         + sectiune(MF, '\n-- ─── 2. Corpurile noi', '\n-- ─── 3. Postcondi', '20270130b'))
for ddl, nume in ((ddl_a, '20270122a'), (ddl_b, '20270123a'), (ddl_c, '20270126a'), (ddl_d, '20270129a'), (ddl_e, '20270130a'), (ddl_f, '20270130b')):
    for interzis in ('DO $pre$', 'DO $stare$', 'DO $post$', "current_setting('gazpet.livrare_migrare'", "current_setting('gazpet.plafon_tranzactie'", 'ag_ina_'):
        if interzis in ddl: sys.exit(nume + ': sectiunea extrasa contine o garda a runnerului: ' + interzis)
if ddl_f.count('CREATE OR REPLACE FUNCTION public.') != 15 or ddl_f.count('-- >>> 20270130b') != 71 or ddl_f.count('  EXCEPTION WHEN OTHERS THEN\n') != 15 or 'fn_ctc_doc_sursa_garda' in ddl_f: sys.exit('20270130b extrasa: astepta 15 functii, 71 de blocuri (41 + 2 x 15 ale incadrarii), 15 handlere, garda surselor neatinsa (%d / %d)' % (ddl_f.count('CREATE OR REPLACE FUNCTION public.'), ddl_f.count('-- >>> 20270130b')))
if RF.count('\nLOCK TABLE ') != 1: sys.exit('revenirea: LOCK TABLE nu apare exact o data')
rev = RF[RF.index('\nLOCK TABLE ') + 1:]
if 'DO $pre$' in rev or rev.count('CREATE OR REPLACE FUNCTION public.') != 15 or 'CREATE OR REPLACE FUNCTION public.fn_ctc_doc_sursa_garda' in rev or '20270130b:' in rev.split('DO $post$')[0].split('-- ─── Corpurile')[1]: sys.exit('revenirea extrasa: forma neasteptata')
for nume, text in (('ddl_a', ddl_a), ('ddl_b', ddl_b), ('ddl_c', ddl_c), ('ddl_d', ddl_d), ('ddl_e', ddl_e), ('mig_f', ddl_f), ('rev_f', rev)):
    open(d + '/' + nume + '.sql', 'w', encoding='utf-8').write(text)
print('     extras: schelete, S0a %d, S0b %d, S9a %d, S6 %d, S6+ %d, 20270130b %d, revenirea %d caractere' % (len(ddl_a), len(ddl_b), len(ddl_c), len(ddl_d), len(ddl_e), len(ddl_f), len(rev)))
PY
ok $? "SQL-ul extras (scheletele, schimbarile, 20270130b cu lock-ul, revenirea)"
[ "$esec" = 0 ] || exit 1
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/schelet.sql" > /dev/null; ok $? "scheletele"
for x in a:S0a b:S0b c:S9a d:S6 e:S6+; do psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_${x%%:*}.sql" > /dev/null; ok $? "schimbarea ${x#*:} (o tranzactie)"; done
astept 0 "$(q "$STARE_B")" "starea de pornire = corpurile S0a / S0b fara blocurile 20270130b"
[ "$esec" = 0 ] || exit 1

# ── fixturile: ED (CTC editor, nerestrans), RV (CTC editor, restrans la A + B), proiectele A / B, cartea A cu configuratie, un rand PCCVI confirmat,
#    doua documente tiparite (prin RPC-uri, ca ED) ──
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<SQL > /dev/null
INSERT INTO auth.users (id) VALUES ('$U_ED'), ('$U_RV');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc) VALUES ('$U_ED', 'EDITOR', 'manager_santier', false, true), ('$U_RV', 'RESTRANS', 'manager_santier', false, true);
INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true) ON CONFLICT (key) DO NOTHING;
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$U_ED', 'ctc', 'editor'), ('$U_RV', 'ctc', 'editor');
INSERT INTO public.executie_proiecte (id, cod_intern, nume) OVERRIDING SYSTEM VALUE VALUES ($PA, 'TEST-ACC-A', 'Proiect A'), ($PB, 'TEST-ACC-B', 'Proiect B');
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('$U_RV', $PA, 'viewer'), ('$U_RV', $PB, 'viewer');
INSERT INTO public.ctc_carti (id, proiect_id, denumire_obiectiv) OVERRIDING SYSTEM VALUE VALUES ($CA, $PA, 'Cartea A'), ($CB, $PB, 'Cartea B');
SELECT set_config('request.jwt.claim.sub', '$U_ED', true);
SELECT public.fn_ctc_config_noua($CA, $PROFIL, $SETARI, 'concurenta acces');
SELECT public.fn_ctc_pccvi_rand_salveaza($CA, '1.1', 'alta', 'rand sintetic', false, NULL, 'confirmat');
SELECT public.fn_ctc_registru_emite(gen_random_uuid(), $CA, 'p2_pvla', NULL, NULL, NULL, true);
SELECT public.fn_ctc_registru_emite(gen_random_uuid(), $CA, 'p2_pvla', NULL, NULL, NULL, true);
SELECT public.fn_ctc_registru_emite(gen_random_uuid(), $CA, 'p2_pvla', NULL, NULL, NULL, false);
SQL
ok $? "fixturile (ED, RV restrans la A + B, cartea A cu configuratie, PCCVI, doua documente tiparite + o ciorna)"
D1="$(q "SELECT min(id) FROM public.ctc_registru_documente WHERE carte_id = $CA")"
D2="$(q "SELECT id FROM public.ctc_registru_documente WHERE carte_id = $CA ORDER BY id OFFSET 1 LIMIT 1")"
DC="$(q "SELECT id FROM public.ctc_registru_documente WHERE carte_id = $CA AND stare = 'ciorna'")"
[ -n "$D2" ] && [ -n "$DC" ]; ok $? "documentele fixturii: tiparit $D1 / $D2, ciorna $DC"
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
# o migrare / revenire rulată ca sesiune B separată, cu ON_ERROR_STOP=1: → B_LOG, durata în ms
ruleazaB_fisier() {   # <eticheta> <prolog> <fisier> <final: ROLLBACK | COMMIT>
  local e="$1"
  printf '%s\n' "BEGIN;" "$2" "\\i $3" "\\echo B_REZ :SQLSTATE" "${4:-ROLLBACK};" > "$D/B_$e.sql"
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

# ── c_mig_nowait ──
echo "c_mig_nowait: A UPDATE pe cartea A NECOMIS (ROW EXCLUSIVE); B migrarea → 55P03 imediat, nimic schimbat"
{
  deschideA
  pasA M0a "BEGIN;" "UPDATE public.ctc_carti SET denumire_obiectiv = denumire_obiectiv WHERE id = $CA;"; astept 00000 "$A_STARE" "A: UPDATE NECOMIS"
  ruleazaB_fisier mig0 "" "$D/mig_f.sql"
  contine 'could not obtain lock' "$B_LOG" "B: migrarea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s"
  pasA M0b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  inchideA
  astept 0 "$(q "$STARE_B")" "20270130b neaplicata dupa refuz"
}

# ── c_mig_lasa_rpc ──
echo "c_mig_lasa_rpc: A confirma PCCVI-ul (lock de rand pe carte) NECOMIS; B migrarea → trece (nu blocheaza lock-urile de rand); B ROLLBACK"
{
  deschideA
  pasA L0a "BEGIN;" "$(ca $U_ED)" "SELECT (public.fn_ctc_pccvi_confirma($CA, 'A')).carte_id;"; astept 00000 "$A_STARE" "A: confirmarea NECOMISA (cartea FOR UPDATE)"
  ruleazaB_fisier mig1 "" "$D/mig_f.sql" ROLLBACK
  astept 00000 "$(printf '%s\n' "$B_LOG" | sed -n 's/^B_REZ //p' | tail -n 1)" "B: migrarea trece cat A tine randul cartii (ROLLBACK la final)"
  pasA L0b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  inchideA
}

# ── aplicarea (o tranzactie) pentru scenariile urmatoare ──
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/mig_f.sql" > /dev/null; ok $? "20270130b aplicata (LOCK + corpurile)"
astept 1 "$(q "$STARE_B")" "corpurile 20270130b active"
# r6 P2: aplicarea picata = oprire IMEDIATA (altfel toate scenariile de mai jos ar da abateri in cascada, fara legatura cu migrarea)
[ "$esec" = 0 ] || { echo "oprire: 20270130b nu s-a aplicat pe clusterul probei; scenariile de acces nu au sens"; exit 1; }

# acces_luat <eticheta> <ce tine A> <apelul lui B (ca RV)> <ce ia C> <verificare: interogare> <asteptat> <descriere> [<codul lui B> [<mesajul EXACT al lui B>]]
#   (implicit 42501; martorii r6 dau codul diferentiat, cu C = „SELECT 1”, nimic luat)
acces_luat() {
  local e="$1" tineA="$2" apelB="$3" iaC="$4" verif="$5" astept_v="$6" desc="$7" cod_b="${8:-42501}" msg_b="${9:-}"
  q "$REPUNE" > /dev/null
  deschideA
  pasA "${e}a" "BEGIN;" "$tineA"; astept 00000 "$A_STARE" "A: tine lock-ul ($e)"
  pornesteB "$e" "$(ca $U_RV)" "$apelB"
  bariera 1
  q "$iaC" > /dev/null; ok $? "C: accesul / dreptul lui RV luat si COMIS cat B asteapta (sau nimic, la martor)"
  pasA "${e}b" "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB "$e"; astept "$cod_b" "$B_STARE" "B: $desc → $cod_b"
  if [ -n "$msg_b" ]; then astept "$msg_b" "$B_MSG" "B: mesajul EXACT (generic: nimic despre starea cartii)"; fi
  inchideA
  astept "$astept_v" "$(q "$verif")" "nimic scris de B"
  q "$REPUNE" > /dev/null
}

echo "c_confirma_acces: A tine cartea FOR UPDATE; B (RV) confirma → asteapta; C ia accesul; A COMMIT → B 42501, confirmarea ramane a nimanui / a lui ED"
acces_luat confirma "SELECT 1 FROM public.ctc_carti WHERE id = $CA FOR UPDATE;" "SELECT (public.fn_ctc_pccvi_confirma($CA, 'RV')).carte_id;" "$IA_ACCES" \
  "SELECT count(*) FROM public.ctc_pccvi_confirmari WHERE carte_id = $CA AND confirmat_de = '$U_RV'" 0 "confirmarea PCCVI (S0a)"

echo "c_config_acces: la fel cu configuratia noua (S0a)"
acces_luat config "SELECT 1 FROM public.ctc_carti WHERE id = $CA FOR UPDATE;" "SELECT (public.fn_ctc_config_noua($CA, $PROFIL, $SETARI2, 'RV')).id;" "$IA_ACCES" \
  "SELECT count(*) FROM public.ctc_carte_configuratii WHERE carte_id = $CA AND creat_de = '$U_RV'" 0 "configuratia noua (S0a)"

echo "c_emite_acces: A tine cartea FOR UPDATE; B (RV) emite → asteapta la FOR KEY SHARE (dupa cheie); C ia accesul; A COMMIT → B 42501, nici document, nici cheie"
K0="$(uuid)"
acces_luat emite "SELECT 1 FROM public.ctc_carti WHERE id = $CA FOR UPDATE;" "SELECT (public.fn_ctc_registru_emite('$K0'::uuid, $CA, 'p2_pvla', NULL, NULL, NULL, true)).id;" "$IA_ACCES" \
  "SELECT (SELECT count(*) FROM public.ctc_registru_documente WHERE carte_id = $CA AND creat_de = '$U_RV') + (SELECT count(*) FROM public.ctc_registru_intentii WHERE cheie = '$K0')" 0 "emiterea (S0b)"

echo "c_tipareste_acces: A tine ciorna FOR UPDATE; B (RV) tipareste → asteapta la document; C ia accesul; A COMMIT → B 42501, ciorna netiparita"
acces_luat tipareste "SELECT 1 FROM public.ctc_registru_documente WHERE id = $DC FOR UPDATE;" "SELECT (public.fn_ctc_registru_tipareste('$(uuid)'::uuid, $DC)).id;" "$IA_ACCES" \
  "SELECT stare || '|' || coalesce(numar::text, '-') FROM public.ctc_registru_documente WHERE id = $DC" 'ciorna|-' "tiparirea (S0b, lock pe document dupa carte)"

echo "c_versiune_acces: A tine documentul FOR UPDATE; B (RV) versiune noua → asteapta la document; C ia accesul; A COMMIT → B 42501, nicio versiune noua"
acces_luat versiune "SELECT 1 FROM public.ctc_registru_documente WHERE id = $D2 FOR UPDATE;" "SELECT (public.fn_ctc_registru_versiune_noua('$(uuid)'::uuid, $D2, 'RV')).id;" "$IA_ACCES" \
  "SELECT (SELECT stare FROM public.ctc_registru_documente WHERE id = $D2) || '|' || (SELECT count(*) FROM public.ctc_registru_documente WHERE versiune_precedenta_id = $D2)" 'tiparit|0' "versiunea noua (S0b, lock pe document dupa carte)"

echo "c_anuleaza_acces: A tine documentul FOR UPDATE; B (RV) anuleaza → asteapta; C ia accesul; A COMMIT → B 42501, documentul neanulat"
acces_luat anuleaza "SELECT 1 FROM public.ctc_registru_documente WHERE id = $D1 FOR UPDATE;" "SELECT (public.fn_ctc_registru_anuleaza('$(uuid)'::uuid, $D1, 'RV')).id;" "$IA_ACCES" \
  "SELECT stare FROM public.ctc_registru_documente WHERE id = $D1" tiparit "anularea (S0b, lock pe document)"

# ── r6 P1, pe CLASA: dupa lock B ar da un raspuns DIFERENTIAT; accesul luat cat astepta = EXACT 42501 + mesajul generic. Fiecare cu martorul lui
#    (acelasi scenariu, C = „SELECT 1”, nimic luat) = raspunsul diferentiat, deci proba nu e vacua ──
M_CFG='ctc: configurația cărții cere dreptul de scriere în modulul CTC'
M_REG='ctc: registrul cere dreptul de scriere în modulul CTC'
NIMIC="SELECT 1"
echo "c_config_identica (martor): A tine cartea FOR UPDATE; B (RV) configuratia IDENTICA → asteapta; C nimic; A COMMIT → B 23505"
acces_luat config_identica_m "SELECT 1 FROM public.ctc_carti WHERE id = $CA FOR UPDATE;" "SELECT (public.fn_ctc_config_noua($CA, $PROFIL, $SETARI, 'RV')).id;" "$NIMIC" \
  "SELECT count(*) FROM public.ctc_carte_configuratii WHERE carte_id = $CA AND creat_de = '$U_RV'" 0 "configuratia identica, acces pastrat (martor)" 23505
contine 'identică cu versiunea activă' "$B_MSG" "martor: mesajul diferentiat (configuratia identica + versiunea)"
echo "c_config_identica: la fel, C ia accesul cat B asteapta → B EXACT 42501 + mesajul generic (nimic despre configuratie / versiune)"
acces_luat config_identica "SELECT 1 FROM public.ctc_carti WHERE id = $CA FOR UPDATE;" "SELECT (public.fn_ctc_config_noua($CA, $PROFIL, $SETARI, 'RV')).id;" "$IA_ACCES" \
  "SELECT count(*) FROM public.ctc_carte_configuratii WHERE carte_id = $CA AND creat_de = '$U_RV'" 0 "configuratia identica, acces luat" 42501 "$M_CFG"

echo "c_anulat_deja (martor): A (ED) anuleaza D2 NECOMIS; B (RV) anuleaza D2 → asteapta; C nimic; A COMMIT → B 23514 „deja anulat”"
acces_luat anulat_deja_m "$(ca $U_ED) SELECT (public.fn_ctc_registru_anuleaza('$(uuid)'::uuid, $D2, 'A')).id;" "SELECT (public.fn_ctc_registru_anuleaza('$(uuid)'::uuid, $D2, 'RV')).id;" "$NIMIC" \
  "SELECT stare || '|' || motiv_anulare FROM public.ctc_registru_documente WHERE id = $D2" 'anulat|A' "anularea unui document anulat intre timp (martor)" 23514
contine 'deja anulat' "$B_MSG" "martor: mesajul diferentiat (starea documentului)"
echo "c_anulat_deja: A (ED) anuleaza D1 NECOMIS; B (RV) anuleaza D1 → asteapta; C ia accesul; A COMMIT → B EXACT 42501 + mesajul generic"
acces_luat anulat_deja "$(ca $U_ED) SELECT (public.fn_ctc_registru_anuleaza('$(uuid)'::uuid, $D1, 'A')).id;" "SELECT (public.fn_ctc_registru_anuleaza('$(uuid)'::uuid, $D1, 'RV')).id;" "$IA_ACCES" \
  "SELECT stare || '|' || motiv_anulare FROM public.ctc_registru_documente WHERE id = $D1" 'anulat|A' "anularea, acces luat" 42501 "$M_REG"

echo "c_serie_dubla (martor): A (ED) seria istorica „Y” NECOMISA; B (RV) aceeasi eticheta → asteapta la indexul unic; C nimic; A COMMIT → B 23505"
acces_luat serie_dubla_m "$(ca $U_ED) SELECT (public.fn_ctc_registru_serie_istorica('$(uuid)'::uuid, $CA, 'conducta', 'Y', 'A')).id;" \
  "SELECT (public.fn_ctc_registru_serie_istorica('$(uuid)'::uuid, $CA, 'conducta', 'Y', 'RV')).id;" "$NIMIC" \
  "SELECT count(*) FROM public.ctc_registru_serii WHERE carte_id = $CA AND eticheta = 'Y'" 1 "seria istorica dubla (martor)" 23505
contine 'ctc_registru_serii_cheie_uq' "$B_MSG" "martor: eroarea indexului unic (a instructiunii insesi)"
echo "c_serie_dubla: A (ED) seria „Z” NECOMISA; B (RV) aceeasi eticheta → asteapta; C ia accesul; A COMMIT → B EXACT 42501 + mesajul generic"
acces_luat serie_dubla "$(ca $U_ED) SELECT (public.fn_ctc_registru_serie_istorica('$(uuid)'::uuid, $CA, 'conducta', 'Z', 'A')).id;" \
  "SELECT (public.fn_ctc_registru_serie_istorica('$(uuid)'::uuid, $CA, 'conducta', 'Z', 'RV')).id;" "$IA_ACCES" \
  "SELECT count(*) FROM public.ctc_registru_serii WHERE carte_id = $CA AND eticheta = 'Z'" 1 "seria istorica dubla, acces luat" 42501 "$M_REG"

echo "c_cheie_ct409 (martor): A (ED) emite cu cheia K NECOMISA; B (RV) tipareste ciorna cu ACEEASI cheie → asteapta cheia; C nimic; A COMMIT → B CT409"
K1="$(uuid)"
acces_luat cheie_ct409_m "$(ca $U_ED) SELECT (public.fn_ctc_registru_emite('$K1'::uuid, $CA, 'p2_pvla', NULL, NULL, NULL, false)).id;" \
  "SELECT (public.fn_ctc_registru_tipareste('$K1'::uuid, $DC)).id;" "$NIMIC" \
  "SELECT stare || '|' || coalesce(numar::text, '-') FROM public.ctc_registru_documente WHERE id = $DC" 'ciorna|-' "cheia altei cereri (martor)" CT409
contine 'cheia de intenție a fost folosită' "$B_MSG" "martor: CT409 din functia cheii (chemata dupa asteptare)"
echo "c_cheie_ct409: la fel cu alta cheie, C ia accesul cat B asteapta → B EXACT 42501 + mesajul generic"
K2="$(uuid)"
acces_luat cheie_ct409 "$(ca $U_ED) SELECT (public.fn_ctc_registru_emite('$K2'::uuid, $CA, 'p2_pvla', NULL, NULL, NULL, false)).id;" \
  "SELECT (public.fn_ctc_registru_tipareste('$K2'::uuid, $DC)).id;" "$IA_ACCES" \
  "SELECT stare || '|' || coalesce(numar::text, '-') FROM public.ctc_registru_documente WHERE id = $DC" 'ciorna|-' "cheia altei cereri, acces luat" 42501 "$M_REG"

# retry_luat <eticheta> <ce ia C> <descriere>
retry_luat() {
  local e="$1" iaC="$2" desc="$3" K; K="$(uuid)"
  q "$REPUNE" > /dev/null
  deschideA
  pasA "${e}a" "BEGIN;" "$(ca $U_RV)" "SELECT (public.fn_ctc_registru_emite('$K'::uuid, $CA, 'p2_pvla', NULL, NULL, NULL, false)).id;"; astept 00000 "$A_STARE" "A (RV): emiterea cu cheia K NECOMISA (a trecut de toate verificarile)"
  pornesteB "$e" "$(ca $U_RV)" "SELECT (public.fn_ctc_registru_emite('$K'::uuid, $CA, 'p2_pvla', NULL, NULL, NULL, false)).id;"
  bariera 1
  q "$iaC" > /dev/null; ok $? "C: $desc luat si COMIS cat B asteapta cheia"
  pasA "${e}b" "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT (documentul lui A ramane)"
  asteaptaBtoate; rezB "$e"; astept 42501 "$B_STARE" "B: reincercarea cu aceeasi cheie dupa $desc luat → 42501 (nu documentul lui A)"
  inchideA
  astept 1 "$(q "SELECT count(*) FROM public.ctc_registru_intentii WHERE cheie = '$K' AND rezultat_id IS NOT NULL")" "cheia: un singur rezultat, al lui A"
  q "$REPUNE" > /dev/null
}
echo "c_retry_acces: A (RV) emite cu K NECOMIS; B (RV) aceeasi cheie → asteapta; C ia accesul; A COMMIT → B 42501"
retry_luat retry_acces "$IA_ACCES" "accesul la proiect"
echo "c_retry_drept: la fel, cu dreptul CTC al lui RV coborat la viewer"
retry_luat retry_drept "UPDATE public.user_module_access SET access_level = 'viewer' WHERE profile_id = '$U_RV' AND module = 'ctc';" "dreptul CTC"

# ── c_rev_nowait ──
echo "c_rev_nowait: A UPDATE pe cartea A NECOMIS; B revenirea → 55P03 imediat, nimic schimbat"
{
  deschideA
  pasA R0a "BEGIN;" "UPDATE public.ctc_carti SET denumire_obiectiv = denumire_obiectiv WHERE id = $CA;"; astept 00000 "$A_STARE" "A: UPDATE NECOMIS"
  ruleazaB_fisier rev "SELECT set_config('gazpet.livrare_migrare', '20270130b_ctc_acces_proiect_carte_ROLLBACK:' || txid_current(), true);" "$D/rev_f.sql" COMMIT
  contine 'could not obtain lock' "$B_LOG" "B: revenirea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s"
  pasA R0b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  inchideA
  astept 1 "$(q "$STARE_B")" "20270130b intacta dupa revenirea refuzata"
}

if [ "$esec" = 0 ]; then echo "TOTUL OK"; else echo "ESEC: $esec asteptari nu se tin"; fi
