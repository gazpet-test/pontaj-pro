#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270129a (CTC S6: registrul subtraversărilor): sesiuni psql REALE, cu barieră explicită, pe un cluster PostgreSQL ≥ 17
# COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta: aici a doua operație vine cât prima e încă necomisă și ține lock-urile (rândul
# cărții FOR UPDATE / FOR KEY SHARE, indexurile unice, rândul subtraversării FOR UPDATE, cheia de intenție necomisă de sub PK, ACCESS EXCLUSIVE-ul revenirii).
# Tiparul: supabase/tests/20270126a_ctc_wps_sudori_concurenta.sh (coproc + \warn + observator pe pg_stat_activity / pg_blocking_pids, fără sleep orb).
#
# CE ATINGE (exact):
#   * BAZA: creează <nume_baza_noua> (refuză dacă există) și o ȘTERGE la final (DROP DATABASE … WITH (FORCE)), inclusiv la întrerupere (trap).
#   * ROLURI la nivel de CLUSTER: anon, authenticated (NOLOGIN NOINHERIT), service_role (NOLOGIN NOINHERIT BYPASSRLS) — create DOAR dacă lipsesc și ȘTERSE la
#     final doar cele create aici → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da (NU pe clona de producție).
#   * FIȘIERE: un folder temporar (mktemp -d) cu SQL-ul extras și jurnalele; șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice.
# CE APLICĂ: scheletele S0a + S0b + S9a (supabase/tests/2027012{2,3,6}a_…_schelet.sql) + schimbările migrărilor S0a / S0b (de după „END $stare$;”), S9a și S6
#   (de după „END $pre$;”: nu schimbă obiecte existente, deci n-au bloc de lock / stare) până la postcondiții, extrase EXACT, FĂRĂ gărzile runnerului
#   (20270127a schimbă doar două corpuri S9a, fără legătură cu S6: nu e aplicată aici). Revenirea S6: de la primul „LOCK TABLE” până la final, cu
#   marcajul runnerului pus de probă (fără $pre$, care cere plafonul de sesiune 2000). Aplicarea completă prin runner e pasul SEPARAT al coordonatorului.
#
# CUM SE RULEAZĂ (coordonatorul; cere bash ≥ 4 (coproc), psql ≥ 13, python3, conectare ca superuser `postgres`):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres bash supabase/tests/20270129a_ctc_subtraversari_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (linia `TOTUL OK`) ȘI curățenia a reușit; 1 = o așteptare nu se ține (`ESEC: …`) sau o curățenie a eșuat;
#   2 = refuz / folosire greșită. Verdictul unui wrapper = exit 0 + `grep -qx 'TOTUL OK'` + nicio linie `  NU `.
#
# SCENARII (așteptările scrise de mână din docs/ctc/S6_SUBTRAVERSARI.md §2 + §3):
#   c_revenire_rollback  tabelele S6 goale. A: revenirea S6 NECOMISĂ (ACCESS EXCLUSIVE). B: subtraversare nouă → AȘTEAPTĂ (blocat CHIAR de A). A ROLLBACK →
#                        B 00000; obiectele S6 intacte.
#   c_revenire_nowait    A: o subtraversare NECOMISĂ. B: revenirea S6 → 55P03 IMEDIAT (LOCK … NOWAIT), nimic schimbat. A COMMIT.
#   c_cod_dublu          A: TD14 NECOMISĂ. B: tot TD14 (altă cheie) → AȘTEAPTĂ (indexul unic). A COMMIT → B 23505; o singură TD14 vie.
#   c_unitate_dubla      A: TD15 legată de unitatea U1, NECOMISĂ. B: TD16 legată tot de U1 → AȘTEAPTĂ. A COMMIT → B 23505; U1 are o singură subtraversare vie.
#   c_modificare_cas     A: modificarea TD14 v1 → v2 NECOMISĂ. B: modificare tot pe v1 → AȘTEAPTĂ (rândul FOR UPDATE). A COMMIT → B 40001; v2, un rând de istoric.
#   c_anulare_vs_modif   A: anularea TD14 (v2) NECOMISĂ. B: modificarea TD14 v2 → AȘTEAPTĂ. A COMMIT → B 23514 (anulată); TD14 anulată, fără v3.
#   c_config_vs_creare   A: configurație nouă a cărții (S0a, cartea FOR UPDATE) NECOMISĂ. B: subtraversare nouă (cartea FOR KEY SHARE) → AȘTEAPTĂ. A COMMIT →
#                        B 00000 (cartea are în continuare configurație activă: v2).
#   c_retragere_vs_legare A: retragerea unității U2 (S0a) NECOMISĂ. B: TD17 legată de U2 → AȘTEAPTĂ. A COMMIT → B 23514 (unitate retrasă); nicio legare.
#   c_retry_commit       A: CF1 cu cheia K1 NECOMISĂ. B: aceeași cheie, aceeași cerere → AȘTEAPTĂ (PK). A COMMIT → B: ACELAȘI rând; o singură CF1.
#   c_retry_alta_cerere  A: CF2 cu cheia K2 NECOMISĂ. B: aceeași cheie, alt cod → AȘTEAPTĂ. A COMMIT → B: CT409.
#   c_mutare_carte       (review r1 P1-1) cartea C2 a proiectului PC, FĂRĂ schelet. A: mută C2 pe PB și îi creează prima configurație, NECOMIS. B (editor
#                        CTC restrâns în Execuție la PC): subtraversare pe C2 → AȘTEAPTĂ (cartea). A COMMIT → B 42501 (proiectul efectiv PB, recitit după lock);
#                        niciun rând pe C2, nicio cheie de intenție a lui B comisă.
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
REV_D="$RADACINA/supabase/revenire/20270129a_ctc_subtraversari_ROLLBACK.sql"
SCH_A="$RADACINA/supabase/tests/20270122a_ctc_carte_schelet_schelet.sql"
SCH_B="$RADACINA/supabase/tests/20270123a_ctc_registru_documente_schelet.sql"
SCH_C="$RADACINA/supabase/tests/20270126a_ctc_wps_sudori_schelet.sql"
for f in "$MIG_A" "$MIG_B" "$MIG_C" "$MIG_D" "$REV_D" "$SCH_A" "$SCH_B" "$SCH_C"; do [ -r "$f" ] || { echo "lipseste $f" >&2; exit 2; }; done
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

D="$(mktemp -d -t cp_s6_XXXXXX)"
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
U_ED=00000000-0000-4000-8000-0000000006f1; U_ED2=00000000-0000-4000-8000-0000000006f2; U_RS=00000000-0000-4000-8000-0000000006f3
PA=906; PB=907; PC=908; TA=9106; CA=96; C2=97
K1=11111111-1111-4111-8111-111111111129; K2=22222222-2222-4222-8222-222222222229
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }
uuid() { python3 -c 'import uuid; print(uuid.uuid4())'; }
# <cheie> <cod> <unitate|NULL> <id citit|NULL> <versiune citita|NULL> <motiv|NULL>
salveaza_sql() { printf "SELECT (s).id || '|' || (s).versiune FROM (SELECT public.fn_ctc_subtraversare_salveaza('%s'::uuid, %s, %s, %s, '%s', 'Subtraversare sintetica', %s, NULL, NULL, NULL, NULL, 'necunoscut', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL, %s) AS s) x;" "$1" "$CA" "$4" "$5" "$2" "$3" "$6"; }
anuleaza_sql() { printf "SELECT (s).stare FROM (SELECT public.fn_ctc_subtraversare_anuleaza('%s'::uuid, %s, %s, '%s') AS s) x;" "$1" "$2" "$3" "$4"; }
SETARI="'{\"plansa_pvla\": \"plansa_unitatii\", \"forma_tabel_sudura\": \"grupat_pe_echipe\", \"locul_probelor\": \"intercalate\", \"cuplari_dupa_proba_finala\": \"da\", \"inchidere_dupa_proba_finala\": \"da\", \"locul_etalonarilor\": \"langa_proba\", \"isc_pe_fd\": \"dupa_program_avizat\", \"informare_autoritati\": \"ceruta\", \"pachet_proba\": \"cerut\", \"pachet_lansare\": \"cerut\", \"numerotare\": {\"pvrc\": \"serie_comuna_proiect_volum\", \"pvla\": \"serie_comuna_proiect_volum\", \"pv_proba\": \"serie_comuna_proiect_volum\", \"fd_proba\": \"registrul_constructorului\", \"pvv\": \"fara_numar\", \"tabel_sudura\": \"numerotare_proprie\", \"buletin_vt\": \"numerotare_proprie\", \"decizie\": \"dezactivat\"}, \"volume\": [\"conducta\"]}'::jsonb"
PROFIL="(SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1)"

# ── 0. rolurile (doar cele care lipsesc), baza, scheletele, schimbările S0a + S0b + S9a + S6 ──
echo "0. baza de unica folosinta: scheletele S0a + S0b + S9a, schimbarile S0a, S0b, S9a, S6 (fara garzile runnerului)"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' '), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')") "
for r in anon authenticated service_role; do
  case "$EXISTENTE" in *" $r "*) continue;; esac
  case "$r" in service_role) atr='NOLOGIN NOINHERIT BYPASSRLS';; *) atr='NOLOGIN NOINHERIT';; esac
  if "${PSM[@]}" -c "CREATE ROLE \"$r\" $atr" > /dev/null; then ROLURI_CREATE+=("$r"); else echo "refuz: CREATE ROLE $r a esuat" >&2; exit 2; fi
done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
if "${PSM[@]}" -c "CREATE DATABASE \"$BAZA\"" > /dev/null; then BAZA_CREATA=1; ok 0 "CREATE DATABASE $BAZA"; else echo "refuz: CREATE DATABASE $BAZA a esuat" >&2; exit 2; fi
python3 - "$SCH_A" "$SCH_B" "$SCH_C" "$MIG_A" "$MIG_B" "$MIG_C" "$MIG_D" "$REV_D" "$D" <<'PY'
import sys
sch_a, sch_b, sch_c, mig_a, mig_b, mig_c, mig_d, rev_d, d = sys.argv[1:10]
citeste = lambda p: open(p, encoding='utf-8').read().replace('\r', '')
SA, SB, SC, MA, MB, MC, MD, RD = map(citeste, (sch_a, sch_b, sch_c, mig_a, mig_b, mig_c, mig_d, rev_d))
open(d + '/schelet.sql', 'w', encoding='utf-8').write(SA + '\n' + SB + '\n' + SC)
def sectiune(t, inc, sf, nume):
    if t.count(inc) != 1 or t.count(sf) != 1: sys.exit(nume + ': marcajele nu apar exact o data')
    return t[t.index(inc) + len(inc):t.index(sf) + 1]
ddl_a = sectiune(MA, '\nEND $stare$;\n', '\n-- ─── 13. Postcondi', '20270122a')
ddl_b = sectiune(MB, '\nEND $stare$;\n', '\n-- ─── 10. Postcondi', '20270123a')
ddl_c = sectiune(MC, '\nEND $pre$;\n', '\n-- ─── 10. Postcondi', '20270126a')
ddl_d = sectiune(MD, '\nEND $pre$;\n', '\n-- ─── 8. Postcondi', '20270129a')
for ddl, nume in ((ddl_a, '20270122a'), (ddl_b, '20270123a'), (ddl_c, '20270126a'), (ddl_d, '20270129a')):
    for interzis in ('DO $pre$', 'DO $lock$', 'DO $stare$', 'DO $post$', "current_setting('gazpet.livrare_migrare'", "current_setting('gazpet.plafon_tranzactie'", 'ag_ina_'):
        if interzis in ddl: sys.exit(nume + ': sectiunea extrasa contine o garda a runnerului: ' + interzis)
for obligatoriu in ('CREATE FUNCTION public.fn_ctc_subtraversare_salveaza(', 'CREATE FUNCTION public.fn_ctc_subtraversare_anuleaza(', 'FOR KEY SHARE',
                    'CREATE TRIGGER trg_ctc_subtraversare_garda', 'CREATE UNIQUE INDEX ctc_subtraversari_cod_uq', 'CREATE UNIQUE INDEX ctc_subtraversari_unitate_uq'):
    if obligatoriu not in ddl_d: sys.exit('sectiunea S6 extrasa nu contine: ' + obligatoriu)
if RD.count('\nLOCK TABLE ') != 1: sys.exit('revenirea: LOCK TABLE nu apare exact o data')
rev = RD[RD.index('\nLOCK TABLE ') + 1:]
if 'DO $pre$' in rev or 'DROP TABLE public.ctc_subtraversari;' not in rev: sys.exit('revenirea extrasa: forma neasteptata')
for nume, text in (('ddl_a', ddl_a), ('ddl_b', ddl_b), ('ddl_c', ddl_c), ('ddl_d', ddl_d), ('rev_d', rev)):
    open(d + '/' + nume + '.sql', 'w', encoding='utf-8').write(text)
print('     extras: schelete, S0a %d, S0b %d, S9a %d, S6 %d, revenirea S6 %d caractere' % (len(ddl_a), len(ddl_b), len(ddl_c), len(ddl_d), len(rev)))
PY
ok $? "SQL-ul extras (scheletele, schimbarile, revenirea)"
[ "$esec" = 0 ] || exit 1
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/schelet.sql" > /dev/null; ok $? "scheletele"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_a.sql" > /dev/null; ok $? "schimbarea S0a 20270122a (o tranzactie)"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_b.sql" > /dev/null; ok $? "schimbarea S0b 20270123a (o tranzactie)"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_c.sql" > /dev/null; ok $? "schimbarea S9a 20270126a (o tranzactie)"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_d.sql" > /dev/null; ok $? "schimbarea S6 20270129a (o tranzactie)"
NUMAR_S6="SELECT (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'ctc\_subtravers%') || '|' || (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg\_ctc\_subtravers%')"
astept '3|9' "$(q "$NUMAR_S6")" "obiectele S6: 3 tabele | 9 trigger-e"
[ "$esec" = 0 ] || exit 1

# ── fixturile: doi editori CTC, un proiect cu un tronson, o carte cu configurație (ca editorul A, prin RPC-ul S0a), două unități de tip subtraversare ──
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<SQL > /dev/null
INSERT INTO auth.users (id) VALUES ('$U_ED'), ('$U_ED2'), ('$U_RS');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc) VALUES ('$U_ED', 'EDITOR A', 'manager_santier', false, true), ('$U_ED2', 'EDITOR B', 'manager_santier', false, true),
  ('$U_RS', 'EDITOR RESTRANS', 'manager_santier', false, true);
INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true) ON CONFLICT (key) DO NOTHING;
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$U_ED', 'ctc', 'editor'), ('$U_ED2', 'ctc', 'editor'), ('$U_RS', 'ctc', 'editor');
INSERT INTO public.executie_proiecte (id, cod_intern, nume) OVERRIDING SYSTEM VALUE VALUES ($PA, 'TEST-S6-A', 'Proiect A'), ($PB, 'TEST-S6-B', 'Proiect B'), ($PC, 'TEST-S6-C', 'Proiect C');
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('$U_RS', $PC, 'editor');
INSERT INTO public.executie_tronsoane (id, proiect_id, cod) OVERRIDING SYSTEM VALUE VALUES ($TA, $PA, 'T1');
INSERT INTO public.ctc_carti (id, proiect_id, denumire_obiectiv) OVERRIDING SYSTEM VALUE VALUES ($CA, $PA, 'Cartea A'), ($C2, $PC, 'Cartea 2 fara schelet');
SELECT set_config('request.jwt.claim.sub', '$U_ED', true);
SELECT public.fn_ctc_config_noua($CA, $PROFIL, $SETARI, 'concurenta S6');
SELECT public.fn_ctc_unitate_adauga($CA, 'subtraversare', 'U1', 'Unitatea 1', 'conducta', 'interval_km', 1000, 1040, NULL, NULL, 'normala');
SELECT public.fn_ctc_unitate_adauga($CA, 'subtraversare', 'U2', 'Unitatea 2', 'conducta', 'interval_km', 2000, 2040, NULL, NULL, 'normala');
SQL
ok $? "fixturile"
[ "$esec" = 0 ] || exit 1
U1="$(q "SELECT id FROM public.ctc_carte_unitati WHERE carte_id = $CA AND cod = 'U1'")"; U2="$(q "SELECT id FROM public.ctc_carte_unitati WHERE carte_id = $CA AND cod = 'U2'")"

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
echo "c_revenire_rollback: A ruleaza revenirea S6 NECOMISA; B adauga o subtraversare → asteapta; A ROLLBACK → B 00000, obiectele S6 intacte"
{
  deschideA
  pasA R1a "BEGIN;" "SELECT set_config('gazpet.livrare_migrare', '20270129a_ctc_subtraversari_ROLLBACK:' || txid_current(), true);" "\\i $D/rev_d.sql"
  astept 00000 "$A_STARE" "A: revenirea S6 executata, NECOMISA (obiectele sterse in tranzactia lui A)"
  pornesteB r1 "$(ca $U_ED2)" "$(salveaza_sql "$(uuid)" TA1 NULL NULL NULL NULL)"
  bariera 1
  pasA R1b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  asteaptaBtoate; rezB r1; astept 00000 "$B_STARE" "B: subtraversarea dupa ROLLBACK-ul revenirii → trece"
  inchideA
  astept '3|9' "$(q "$NUMAR_S6")" "obiectele S6 intacte: 3 tabele | 9 trigger-e"
}

# ── c_revenire_nowait ──
echo "c_revenire_nowait: A adauga o subtraversare NECOMISA; B ruleaza revenirea → 55P03 imediat (LOCK NOWAIT), nimic schimbat"
{
  deschideA
  pasA R2a "BEGIN;" "$(ca $U_ED)" "$(salveaza_sql "$(uuid)" TA2 NULL NULL NULL NULL)"; astept 00000 "$A_STARE" "A: subtraversarea NECOMISA"
  printf '%s\n' "BEGIN;" "SELECT set_config('gazpet.livrare_migrare', '20270129a_ctc_subtraversari_ROLLBACK:' || txid_current(), true);" "\\i $D/rev_d.sql" "\\echo B_REZ :SQLSTATE" "ROLLBACK;" > "$D/B_rev.sql"
  T0=$(date +%s%N)
  PGAPPNAME=cp_B_rev psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tA -f "$D/B_rev.sql" > "$D/B_rev.log" 2>&1
  T1=$(date +%s%N)
  { echo "── B_rev ──"; cat "$D/B_rev.log"; } >> "$B_TOT"
  contine 'could not obtain lock' "$(cat "$D/B_rev.log")" "B: revenirea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( (T1 - T0) / 1000000 < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s (nu asteapta subtraversarea)"
  pasA R2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  inchideA
  astept '3|9' "$(q "$NUMAR_S6")" "obiectele S6 intacte dupa revenirea refuzata"
}

# ── c_cod_dublu ──
echo "c_cod_dublu: A TD14 NECOMISA; B tot TD14 (alta cheie) → asteapta (indexul unic); A COMMIT → B 23505"
{
  deschideA
  pasA C1a "BEGIN;" "$(ca $U_ED)" "$(salveaza_sql "$(uuid)" TD14 NULL NULL NULL NULL)"; astept 00000 "$A_STARE" "A: TD14 NECOMISA"
  pornesteB c1 "$(ca $U_ED2)" "$(salveaza_sql "$(uuid)" TD14 NULL NULL NULL NULL)"
  bariera 1
  pasA C1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB c1; astept 23505 "$B_STARE" "B: codul viu exista deja dupa commit-ul lui A → 23505"
  inchideA
  astept '1' "$(q "SELECT count(*) FROM public.ctc_subtraversari WHERE carte_id = $CA AND cod = 'TD14' AND stare = 'activa'")" "o singura TD14 vie"
}

# ── c_unitate_dubla ──
echo "c_unitate_dubla: A TD15 legata de U1 NECOMISA; B TD16 tot pe U1 → asteapta; A COMMIT → B 23505"
{
  deschideA
  pasA U1a "BEGIN;" "$(ca $U_ED)" "$(salveaza_sql "$(uuid)" TD15 "$U1" NULL NULL NULL)"; astept 00000 "$A_STARE" "A: TD15 pe U1, NECOMISA"
  pornesteB u1 "$(ca $U_ED2)" "$(salveaza_sql "$(uuid)" TD16 "$U1" NULL NULL NULL)"
  bariera 1
  pasA U1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB u1; astept 23505 "$B_STARE" "B: unitatea are deja o subtraversare vie → 23505"
  inchideA
  astept "1|TD15" "$(q "SELECT count(*) || '|' || max(cod) FROM public.ctc_subtraversari WHERE unitate_id = $U1 AND stare = 'activa'")" "U1 are o singura subtraversare vie (TD15)"
}

# ── c_modificare_cas ──
echo "c_modificare_cas: A modifica TD14 v1 → v2 NECOMIS; B modifica tot v1 → asteapta; A COMMIT → B 40001; un rand de istoric"
{
  S14="$(q "SELECT id FROM public.ctc_subtraversari WHERE carte_id = $CA AND cod = 'TD14' AND stare = 'activa'")"
  deschideA
  pasA M1a "BEGIN;" "$(ca $U_ED)" "$(salveaza_sql "$(uuid)" TD14 NULL "$S14" 1 "'modificarea A'")"; astept 00000 "$A_STARE" "A: modificarea NECOMISA"
  pornesteB m1 "$(ca $U_ED2)" "$(salveaza_sql "$(uuid)" TD14 NULL "$S14" 1 "'modificarea B'")"
  bariera 1
  pasA M1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB m1; astept 40001 "$B_STARE" "B: versiunea citita (1) nu mai e cea vie → 40001"
  inchideA
  astept '2|modificarea A|1' "$(q "SELECT s.versiune || '|' || s.motiv_modificare || '|' || (SELECT count(*) FROM public.ctc_subtraversari_istoric h WHERE h.subtraversare_id = s.id) FROM public.ctc_subtraversari s WHERE s.id = $S14")" "versiunea 2 (a lui A), un rand de istoric"
}

# ── c_anulare_vs_modif ──
echo "c_anulare_vs_modif: A anuleaza TD14 (v2) NECOMIS; B modifica TD14 v2 → asteapta; A COMMIT → B 23514"
{
  S14="$(q "SELECT id FROM public.ctc_subtraversari WHERE carte_id = $CA AND cod = 'TD14' AND stare = 'activa'")"
  deschideA
  pasA N1a "BEGIN;" "$(ca $U_ED)" "$(anuleaza_sql "$(uuid)" "$S14" 2 'anulare concurenta')"; astept 00000 "$A_STARE" "A: anularea NECOMISA"
  pornesteB n1 "$(ca $U_ED2)" "$(salveaza_sql "$(uuid)" TD14 NULL "$S14" 2 "'modificare dupa anulare'")"
  bariera 1
  pasA N1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB n1; astept 23514 "$B_STARE" "B: subtraversarea e anulata → 23514"
  inchideA
  astept 'anulata|2' "$(q "SELECT stare || '|' || versiune FROM public.ctc_subtraversari WHERE id = $S14")" "TD14 anulata, fara v3"
}

# ── c_config_vs_creare ──
echo "c_config_vs_creare: A configuratie noua (S0a, cartea FOR UPDATE) NECOMISA; B subtraversare noua (cartea FOR KEY SHARE) → asteapta; A COMMIT → B 00000"
{
  deschideA
  pasA G1a "BEGIN;" "$(ca $U_ED)" "SELECT (public.fn_ctc_config_noua($CA, $PROFIL, jsonb_set($SETARI, '{locul_probelor}', '\"grupate\"'), 'configuratie concurenta')).versiune;"
  astept 00000 "$A_STARE" "A: configuratia v2 NECOMISA"
  pornesteB g1 "$(ca $U_ED2)" "$(salveaza_sql "$(uuid)" CF9 NULL NULL NULL NULL)"
  bariera 1
  pasA G1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB g1; astept 00000 "$B_STARE" "B: dupa commit cartea are configuratia activa v2 → trece"
  inchideA
  astept '1|2' "$(q "SELECT (SELECT count(*) FROM public.ctc_subtraversari WHERE carte_id = $CA AND cod = 'CF9') || '|' || (SELECT versiune FROM public.ctc_carte_configuratii WHERE carte_id = $CA AND stare = 'activa')")" "CF9 creata, configuratia activa = v2"
}

# ── c_retragere_vs_legare ──
echo "c_retragere_vs_legare: A retrage unitatea U2 (S0a) NECOMIS; B leaga TD17 de U2 → asteapta; A COMMIT → B 23514"
{
  deschideA
  pasA L1a "BEGIN;" "$(ca $U_ED)" "SELECT (public.fn_ctc_unitate_retrage($U2, 'retragere concurenta')).stare;"; astept 00000 "$A_STARE" "A: retragerea U2 NECOMISA"
  pornesteB l1 "$(ca $U_ED2)" "$(salveaza_sql "$(uuid)" TD17 "$U2" NULL NULL NULL)"
  bariera 1
  pasA L1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB l1; astept 23514 "$B_STARE" "B: unitatea e retrasa dupa commit-ul lui A → 23514"
  inchideA
  astept '0' "$(q "SELECT count(*) FROM public.ctc_subtraversari WHERE unitate_id = $U2")" "nicio subtraversare legata de U2"
}

# ── c_retry_commit ──
echo "c_retry_commit: A CF1 cu cheia K1 NECOMISA; B aceeasi cheie si cerere → asteapta; A COMMIT → B acelasi rand"
{
  SQ="$(salveaza_sql $K1 CF1 NULL NULL NULL NULL)"
  deschideA
  pasA K1a "BEGIN;" "$(ca $U_ED2)" "$SQ"; astept 00000 "$A_STARE" "A: cheia K1, NECOMISA"
  pornesteB k1 "$(ca $U_ED2)" "$SQ"
  bariera 1
  pasA K1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB k1; astept 00000 "$B_STARE" "B: retry cu aceeasi cheie → trece"
  inchideA
  astept "$(q "SELECT rezultat_id || '|1' FROM public.ctc_subtraversari_intentii WHERE cheie = '$K1'")" "$B_REZULTAT" "B: ACELASI rand ca A"
  astept '1' "$(q "SELECT count(*) FROM public.ctc_subtraversari WHERE carte_id = $CA AND cod = 'CF1'")" "o singura CF1"
}

# ── c_retry_alta_cerere ──
echo "c_retry_alta_cerere: A CF2 cu cheia K2 NECOMISA; B aceeasi cheie, alt cod → asteapta; A COMMIT → B CT409"
{
  deschideA
  pasA K2a "BEGIN;" "$(ca $U_ED2)" "$(salveaza_sql $K2 CF2 NULL NULL NULL NULL)"; astept 00000 "$A_STARE" "A: cheia K2, NECOMISA"
  pornesteB k2 "$(ca $U_ED2)" "$(salveaza_sql $K2 CF3 NULL NULL NULL NULL)"
  bariera 1
  pasA K2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB k2; astept CT409 "$B_STARE" "B: cheia folosita pentru alta cerere → CT409"
  contine 'folosită pentru altă cerere' "$B_MSG" "B: mesajul exact"
  inchideA
  astept '1|0' "$(q "SELECT (SELECT count(*) FROM public.ctc_subtraversari WHERE cod = 'CF2') || '|' || (SELECT count(*) FROM public.ctc_subtraversari WHERE cod = 'CF3')")" "doar subtraversarea lui A"
}

# ── c_mutare_carte (review r1 P1-1) ──
echo "c_mutare_carte: C2 (fara schelet) pe PC; A muta C2 pe PB + prima configuratie, NECOMIS; B (restrans la PC) salveaza pe C2 → asteapta; A COMMIT → B 42501"
{
  K3="$(uuid)"
  deschideA
  pasA T1a "BEGIN;" "UPDATE public.ctc_carti SET proiect_id = $PB WHERE id = $C2;" "SELECT set_config('request.jwt.claim.sub', '$U_ED', true);" "SELECT (public.fn_ctc_config_noua($C2, $PROFIL, $SETARI, 'prima configuratie')).versiune;"
  astept 00000 "$A_STARE" "A: C2 mutata pe PB + prima configuratie, NECOMIS (cartea blocata)"
  pornesteB t1 "$(ca $U_RS)" "SELECT (public.fn_ctc_subtraversare_salveaza('$K3'::uuid, $C2, NULL, NULL, 'TA1', 'Subtraversare sintetica', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL, NULL)).id;"
  bariera 1
  pasA T1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB t1; astept 42501 "$B_STARE" "B: proiectul efectiv (PB) nu e permis contului restrans → 42501"
  inchideA
  astept "0|0|$PB" "$(q "SELECT (SELECT count(*) FROM public.ctc_subtraversari WHERE carte_id = $C2) || '|' || (SELECT count(*) FROM public.ctc_subtraversari_intentii WHERE cheie = '$K3') || '|' || (SELECT proiect_id FROM public.ctc_carti WHERE id = $C2)")" "niciun rand pe C2, nicio cheie a lui B; C2 e pe PB"
}

if [ "$esec" = 0 ]; then echo "TOTUL OK"; else echo "ESEC: $esec asteptari nu se tin"; fi
