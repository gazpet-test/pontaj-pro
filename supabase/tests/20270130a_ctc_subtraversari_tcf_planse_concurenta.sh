#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270130a (CTC S6+: TCF, lista de planșe): sesiuni psql REALE, cu barieră explicită, pe un cluster PostgreSQL ≥ 17
# COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta: aici a doua operație vine cât prima e încă necomisă și ține lock-urile (ACCESS
# EXCLUSIVE-ul migrării / revenirii pe ctc_subtraversari, rândul subtraversării FOR UPDATE, cheia de intenție necomisă de sub PK).
# Tiparul: supabase/tests/20270129a_ctc_subtraversari_concurenta.sh (coproc + \warn + observator pe pg_stat_activity / pg_blocking_pids, fără sleep orb).
#
# CE ATINGE (exact):
#   * BAZA: creează <nume_baza_noua> (refuză dacă există) și o ȘTERGE la final (DROP DATABASE … WITH (FORCE)), inclusiv la întrerupere (trap).
#   * ROLURI la nivel de CLUSTER: anon, authenticated (NOLOGIN NOINHERIT), service_role (NOLOGIN NOINHERIT BYPASSRLS) — create DOAR dacă lipsesc și ȘTERSE la
#     final doar cele create aici → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da (NU pe clona de producție).
#   * FIȘIERE: un folder temporar (mktemp -d) cu SQL-ul extras și jurnalele; șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice.
# CE APLICĂ: scheletele S0a + S0b + S9a + schimbările migrărilor S0a / S0b (de după „END $stare$;”), S9a și S6 (de după „END $pre$;”) până la postcondiții,
#   extrase EXACT, FĂRĂ gărzile runnerului (ca proba 20270129a). 20270130a: partea de lock + preflight pe date din $pre$ (de la „-- L01 / L06 / L14: lock-ul”
#   până la „END $pre$;”, într-un DO propriu, cu lock_timeout 100ms ca $pre$) + schimbările până la postcondiții. Revenirea 20270130a: de la primul „LOCK TABLE”
#   până la final, cu marcajul runnerului pus de probă. Aplicarea completă prin runner e pasul SEPARAT al coordonatorului.
#
# CUM SE RULEAZĂ (coordonatorul; cere bash ≥ 4 (coproc), psql ≥ 13, python3, conectare ca superuser `postgres`):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres bash supabase/tests/20270130a_ctc_subtraversari_tcf_planse_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (linia `TOTUL OK`) ȘI curățenia a reușit; 1 = o așteptare nu se ține (`ESEC: …`) sau o curățenie a eșuat;
#   2 = refuz / folosire greșită. Verdictul unui wrapper = exit 0 + `grep -qx 'TOTUL OK'` + nicio linie `  NU `.
#
# SCENARII (așteptările scrise de mână din docs/ctc/S6_SUBTRAVERSARI.md §8):
#   c_mig_nowait         A: o subtraversare (RPC 20270129a) NECOMISĂ. B: migrarea → 55P03 IMEDIAT (LOCK … NOWAIT), nimic schimbat. A COMMIT.
#   c_mig_cf_dupa_lock   A: o subtraversare CF5 (RPC 20270129a) NECOMISĂ. B: migrarea → 55P03 imediat. A COMMIT → B': migrarea → refuz „cu codul CF<n>” (preflight
#                        DUPĂ lock), nimic schimbat. Curățenie de fixtură (cluster dispensabil, superuser): CF5 scoasă cu trigger-ele utilizator oprite.
#   c_mig_vs_salv_veche  A: migrarea NECOMISĂ (ACCESS EXCLUSIVE). B: salvarea VECHE (p_plansa) → AȘTEAPTĂ. A COMMIT → B 42703 (corpul vechi scrie coloana plansa,
#                        care nu mai există); nimic scris, cheia lui B nu rămâne; planșa unică de dinainte e în listă.
#   c_rev_rollback       A: revenirea 20270130a NECOMISĂ. B: salvare nouă (lista) → AȘTEAPTĂ. A ROLLBACK → B 00000; 20270130a intactă.
#   c_rev_nowait         A: o salvare nouă NECOMISĂ. B: revenirea → 55P03 IMEDIAT, nimic schimbat. A COMMIT.
#   c_planse_cas         A: modificarea listei TD14 v1 → v2 NECOMISĂ. B: altă listă tot pe v1 → AȘTEAPTĂ. A COMMIT → B 40001; lista lui A, un rând de istoric.
#   c_retry_lista        A: TCF1 cu cheia K1 și o listă NECOMISĂ. B: aceeași cheie, aceeași listă scrisă altfel (alb, ordinea cheilor) → AȘTEAPTĂ. A COMMIT →
#                        B: ACELAȘI rând; o singură TCF1.
#   c_retry_alta_lista   A: TCF2 cu cheia K2 NECOMISĂ. B: aceeași cheie, lista în altă ordine → AȘTEAPTĂ. A COMMIT → B: CT409.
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
REV_E="$RADACINA/supabase/revenire/20270130a_ctc_subtraversari_tcf_planse_ROLLBACK.sql"
SCH_A="$RADACINA/supabase/tests/20270122a_ctc_carte_schelet_schelet.sql"
SCH_B="$RADACINA/supabase/tests/20270123a_ctc_registru_documente_schelet.sql"
SCH_C="$RADACINA/supabase/tests/20270126a_ctc_wps_sudori_schelet.sql"
for f in "$MIG_A" "$MIG_B" "$MIG_C" "$MIG_D" "$MIG_E" "$REV_E" "$SCH_A" "$SCH_B" "$SCH_C"; do [ -r "$f" ] || { echo "lipseste $f" >&2; exit 2; }; done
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

D="$(mktemp -d -t cp_s6c_XXXXXX)"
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
U_ED=00000000-0000-4000-8000-0000000007f1; U_ED2=00000000-0000-4000-8000-0000000007f2
PA=916; TA=9116; CA=106
K1=11111111-1111-4111-8111-111111111130; K2=22222222-2222-4222-8222-222222222230
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }
uuid() { python3 -c 'import uuid; print(uuid.uuid4())'; }
# salvarea 20270129a (p_plansa text): <cheie> <cod> <plansa|NULL>
salv_veche_sql() { printf "SELECT (s).id || '|' || (s).versiune FROM (SELECT public.fn_ctc_subtraversare_salveaza('%s'::uuid, %s, NULL, NULL, '%s', 'Subtraversare sintetica', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL, 'necunoscut', %s::text, 'planificat', NULL, NULL, NULL) AS s) x;" "$1" "$CA" "$2" "$3"; }
# salvarea 20270130a (p_planse jsonb): <cheie> <cod> <lista JSON> <id citit|NULL> <versiune citita|NULL> <motiv|NULL>
salv_noua_sql() { printf "SELECT (s).id || '|' || (s).versiune FROM (SELECT public.fn_ctc_subtraversare_salveaza('%s'::uuid, %s, %s, %s, '%s', 'Subtraversare sintetica', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL, 'necunoscut', '%s'::jsonb, 'planificat', NULL, NULL, %s) AS s) x;" "$1" "$CA" "$4" "$5" "$2" "$3" "$6"; }
SETARI="'{\"plansa_pvla\": \"plansa_unitatii\", \"forma_tabel_sudura\": \"grupat_pe_echipe\", \"locul_probelor\": \"intercalate\", \"cuplari_dupa_proba_finala\": \"da\", \"inchidere_dupa_proba_finala\": \"da\", \"locul_etalonarilor\": \"langa_proba\", \"isc_pe_fd\": \"dupa_program_avizat\", \"informare_autoritati\": \"ceruta\", \"pachet_proba\": \"cerut\", \"pachet_lansare\": \"cerut\", \"numerotare\": {\"pvrc\": \"serie_comuna_proiect_volum\", \"pvla\": \"serie_comuna_proiect_volum\", \"pv_proba\": \"serie_comuna_proiect_volum\", \"fd_proba\": \"registrul_constructorului\", \"pvv\": \"fara_numar\", \"tabel_sudura\": \"numerotare_proprie\", \"buletin_vt\": \"numerotare_proprie\", \"decizie\": \"dezactivat\"}, \"volume\": [\"conducta\"]}'::jsonb"
PROFIL="(SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1)"
# starea 20270130a: coloana planse | validatorul | salvari
STARE_30="SELECT (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.ctc_subtraversari'::regclass AND attname = 'planse' AND NOT attisdropped) || '|' || (SELECT count(*) FROM pg_proc WHERE proname = 'fn_ctc_subtraversari_planse_valide') || '|' || (SELECT count(*) FROM pg_proc WHERE proname = 'fn_ctc_subtraversare_salveaza')"

# ── 0. rolurile (doar cele care lipsesc), baza, scheletele, schimbările S0a + S0b + S9a + S6 ──
echo "0. baza de unica folosinta: scheletele S0a + S0b + S9a, schimbarile S0a, S0b, S9a, S6 (fara garzile runnerului); 20270130a extrasa pentru scenarii"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' '), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')") "
for r in anon authenticated service_role; do
  case "$EXISTENTE" in *" $r "*) continue;; esac
  case "$r" in service_role) atr='NOLOGIN NOINHERIT BYPASSRLS';; *) atr='NOLOGIN NOINHERIT';; esac
  if "${PSM[@]}" -c "CREATE ROLE \"$r\" $atr" > /dev/null; then ROLURI_CREATE+=("$r"); else echo "refuz: CREATE ROLE $r a esuat" >&2; exit 2; fi
done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
if "${PSM[@]}" -c "CREATE DATABASE \"$BAZA\"" > /dev/null; then BAZA_CREATA=1; ok 0 "CREATE DATABASE $BAZA"; else echo "refuz: CREATE DATABASE $BAZA a esuat" >&2; exit 2; fi
python3 - "$SCH_A" "$SCH_B" "$SCH_C" "$MIG_A" "$MIG_B" "$MIG_C" "$MIG_D" "$MIG_E" "$REV_E" "$D" <<'PY'
import sys
sch_a, sch_b, sch_c, mig_a, mig_b, mig_c, mig_d, mig_e, rev_e, d = sys.argv[1:11]
citeste = lambda p: open(p, encoding='utf-8').read().replace('\r', '')
SA, SB, SC, MA, MB, MC, MD, ME, RE = map(citeste, (sch_a, sch_b, sch_c, mig_a, mig_b, mig_c, mig_d, mig_e, rev_e))
open(d + '/schelet.sql', 'w', encoding='utf-8').write(SA + '\n' + SB + '\n' + SC)
def sectiune(t, inc, sf, nume):
    if t.count(inc) != 1 or t.count(sf) != 1: sys.exit(nume + ': marcajele nu apar exact o data')
    return t[t.index(inc) + len(inc):t.index(sf) + 1]
ddl_a = sectiune(MA, '\nEND $stare$;\n', '\n-- ─── 13. Postcondi', '20270122a')
ddl_b = sectiune(MB, '\nEND $stare$;\n', '\n-- ─── 10. Postcondi', '20270123a')
ddl_c = sectiune(MC, '\nEND $pre$;\n', '\n-- ─── 10. Postcondi', '20270126a')
ddl_d = sectiune(MD, '\nEND $pre$;\n', '\n-- ─── 8. Postcondi', '20270129a')
ddl_e = sectiune(ME, '\nEND $pre$;\n', '\n-- ─── 5. Postcondi', '20270130a')
# lock-ul + preflight-ul pe date din $pre$-ul 20270130a, EXACT, într-un DO propriu (aceleași setări ca $pre$: lock_timeout 100ms, search_path)
INC_LOCK = '  -- L01 / L06 / L14: lock-ul'
if ME.count(INC_LOCK) != 1: sys.exit('20270130a: marcajul lock-ului nu apare exact o data')
lock_e = ME[ME.index(INC_LOCK):ME.index('\nEND $pre$;\n') + 1]
for obligatoriu in ('LOCK TABLE public.ctc_subtraversari IN ACCESS EXCLUSIVE MODE NOWAIT;', "x.categorie = 'CF'"):
    if obligatoriu not in lock_e: sys.exit('lock-ul extras nu contine: ' + obligatoriu)
lock_e = ("DO $lock$\nDECLARE v_n bigint;\nBEGIN\n  PERFORM set_config('lock_timeout', '100ms', true);\n  PERFORM set_config('search_path', 'public, pg_temp', true);\n"
          + lock_e + "END $lock$;\n")
for ddl, nume in ((ddl_a, '20270122a'), (ddl_b, '20270123a'), (ddl_c, '20270126a'), (ddl_d, '20270129a'), (ddl_e, '20270130a'), (lock_e, '20270130a lock')):
    for interzis in ('DO $pre$', 'DO $stare$', 'DO $post$', "current_setting('gazpet.livrare_migrare'", "current_setting('gazpet.plafon_tranzactie'", 'ag_ina_'):
        if interzis in ddl: sys.exit(nume + ': sectiunea extrasa contine o garda a runnerului: ' + interzis)
for obligatoriu in ('DROP FUNCTION public.fn_ctc_subtraversare_salveaza(', 'CREATE FUNCTION public.fn_ctc_subtraversari_planse_valide(', 'RENAME COLUMN plansa TO planse',
                    'ADD CONSTRAINT ctc_subtraversari_planse_check'):
    if obligatoriu not in ddl_e: sys.exit('sectiunea 20270130a extrasa nu contine: ' + obligatoriu)
if RE.count('\nLOCK TABLE ') != 1: sys.exit('revenirea: LOCK TABLE nu apare exact o data')
rev = RE[RE.index('\nLOCK TABLE ') + 1:]
if 'DO $pre$' in rev or 'RENAME COLUMN planse TO plansa' not in rev: sys.exit('revenirea extrasa: forma neasteptata')
for nume, text in (('ddl_a', ddl_a), ('ddl_b', ddl_b), ('ddl_c', ddl_c), ('ddl_d', ddl_d), ('mig_e', lock_e + ddl_e), ('rev_e', rev)):
    open(d + '/' + nume + '.sql', 'w', encoding='utf-8').write(text)
print('     extras: schelete, S0a %d, S0b %d, S9a %d, S6 %d, S6+ %d (lock %d), revenirea S6+ %d caractere' % (len(ddl_a), len(ddl_b), len(ddl_c), len(ddl_d), len(ddl_e), len(lock_e), len(rev)))
PY
ok $? "SQL-ul extras (scheletele, schimbarile, 20270130a cu lock-ul, revenirea)"
[ "$esec" = 0 ] || exit 1
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/schelet.sql" > /dev/null; ok $? "scheletele"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_a.sql" > /dev/null; ok $? "schimbarea S0a 20270122a (o tranzactie)"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_b.sql" > /dev/null; ok $? "schimbarea S0b 20270123a (o tranzactie)"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_c.sql" > /dev/null; ok $? "schimbarea S9a 20270126a (o tranzactie)"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_d.sql" > /dev/null; ok $? "schimbarea S6 20270129a (o tranzactie)"
astept '0|0|1' "$(q "$STARE_30")" "starea de pornire = 20270129a (fara planse, fara validator, o salvare)"
[ "$esec" = 0 ] || exit 1

# ── fixturile: doi editori CTC, un proiect cu un tronson, o carte cu configurație (prin RPC-ul S0a), TD14 (planșa PL-14) prin salvarea 20270129a ──
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<SQL > /dev/null
INSERT INTO auth.users (id) VALUES ('$U_ED'), ('$U_ED2');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc) VALUES ('$U_ED', 'EDITOR A', 'manager_santier', false, true), ('$U_ED2', 'EDITOR B', 'manager_santier', false, true);
INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true) ON CONFLICT (key) DO NOTHING;
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$U_ED', 'ctc', 'editor'), ('$U_ED2', 'ctc', 'editor');
INSERT INTO public.executie_proiecte (id, cod_intern, nume) OVERRIDING SYSTEM VALUE VALUES ($PA, 'TEST-S6C-A', 'Proiect A');
INSERT INTO public.executie_tronsoane (id, proiect_id, cod) OVERRIDING SYSTEM VALUE VALUES ($TA, $PA, 'T1');
INSERT INTO public.ctc_carti (id, proiect_id, denumire_obiectiv) OVERRIDING SYSTEM VALUE VALUES ($CA, $PA, 'Cartea A');
SELECT set_config('request.jwt.claim.sub', '$U_ED', true);
SELECT public.fn_ctc_config_noua($CA, $PROFIL, $SETARI, 'concurenta S6+');
SELECT public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), $CA, NULL, NULL, 'TD14', 'Subtraversare sintetica', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL, 'necunoscut', 'PL-14'::text, 'planificat', NULL, NULL, NULL);
SQL
ok $? "fixturile (TD14 cu planșa unică PL-14, prin salvarea 20270129a)"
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

# ── c_mig_nowait ──
echo "c_mig_nowait: A salveaza TA1 (RPC 20270129a) NECOMIS; B ruleaza migrarea → 55P03 imediat (LOCK NOWAIT), nimic schimbat"
{
  deschideA
  pasA M0a "BEGIN;" "$(ca $U_ED)" "$(salv_veche_sql "$(uuid)" TA1 NULL)"; astept 00000 "$A_STARE" "A: TA1 NECOMISA"
  ruleazaB_fisier mig0 "" "$D/mig_e.sql"
  contine 'could not obtain lock' "$B_LOG" "B: migrarea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s (nu asteapta salvarea)"
  pasA M0b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  inchideA
  astept '0|0|1' "$(q "$STARE_30")" "20270130a neaplicata dupa refuz"
}

# ── c_mig_cf_dupa_lock ──
echo "c_mig_cf_dupa_lock: A salveaza CF5 NECOMIS; B migrarea → 55P03; A COMMIT → B' migrarea → refuz CF (preflight dupa lock), nimic schimbat"
{
  deschideA
  pasA F1a "BEGIN;" "$(ca $U_ED)" "$(salv_veche_sql "$(uuid)" CF5 NULL)"; astept 00000 "$A_STARE" "A: CF5 NECOMISA"
  ruleazaB_fisier mig1 "" "$D/mig_e.sql"
  contine 'could not obtain lock' "$B_LOG" "B: migrarea refuza imediat cat CF5 e necomisa (55P03)"
  pasA F1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  inchideA
  ruleazaB_fisier mig2 "" "$D/mig_e.sql"
  contine 'exista 1 subtraversari cu codul CF<n>' "$B_LOG" "B': migrarea vede CF5 (comisa) DUPA lock → refuz"
  astept '0|0|1' "$(q "$STARE_30")" "20270130a neaplicata dupa refuz"
  # curatenie de fixtura (cluster dispensabil, superuser): CF5 si cheia ei scoase cu trigger-ele utilizator oprite — NU e o cale a aplicatiei
  psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -c "ALTER TABLE public.ctc_subtraversari DISABLE TRIGGER USER; ALTER TABLE public.ctc_subtraversari_intentii DISABLE TRIGGER USER; DELETE FROM public.ctc_subtraversari_intentii WHERE rezultat_id IN (SELECT id FROM public.ctc_subtraversari WHERE cod = 'CF5'); DELETE FROM public.ctc_subtraversari WHERE cod = 'CF5'; ALTER TABLE public.ctc_subtraversari ENABLE TRIGGER USER; ALTER TABLE public.ctc_subtraversari_intentii ENABLE TRIGGER USER;" > /dev/null
  ok $? "fixtura: CF5 scoasa (trigger-e utilizator oprite si repornite, o tranzactie)"
  astept '0' "$(q "SELECT count(*) FROM public.ctc_subtraversari WHERE cod LIKE 'CF%'")" "nicio subtraversare CF ramasa"
}

# ── c_mig_vs_salv_veche ──
echo "c_mig_vs_salv_veche: A aplica 20270130a NECOMIS; B salvarea VECHE TA2 → asteapta; A COMMIT → B 42703 (coloana plansa nu mai exista), nimic scris"
{
  K0="$(uuid)"
  deschideA
  pasA V1a "BEGIN;" "\\i $D/mig_e.sql"; astept 00000 "$A_STARE" "A: 20270130a executata, NECOMISA (ACCESS EXCLUSIVE pe ctc_subtraversari)"
  # DO + PERFORM (fără acces la câmpurile rândului întors): funcția veche e rezolvată cât A e necomisă, iar B așteaptă lock-ul în corpul ei (nu la
  # analiza cererii) → după COMMIT corpul vechi ajunge la INSERT-ul pe coloana plansa
  pornesteB v1 "$(ca $U_ED2)" "DO \$b\$ BEGIN PERFORM public.fn_ctc_subtraversare_salveaza('$K0'::uuid, $CA, NULL, NULL, 'TA2', 'Subtraversare sintetica', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL, 'necunoscut', 'PL-2'::text, 'planificat', NULL, NULL, NULL); END \$b\$;"
  bariera 1
  pasA V1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB v1; astept 42703 "$B_STARE" "B: corpul vechi scrie coloana plansa → 42703"
  contine 'plansa' "$B_MSG" "B: mesajul numeste coloana plansa"
  inchideA
  astept '1|1|1' "$(q "$STARE_30")" "20270130a aplicata (planse, validator, o salvare)"
  astept '0|0' "$(q "SELECT (SELECT count(*) FROM public.ctc_subtraversari WHERE cod = 'TA2') || '|' || (SELECT count(*) FROM public.ctc_subtraversari_intentii WHERE cheie = '$K0')")" "nimic scris de B (nici TA2, nici cheia)"
  astept '[{"fel": "necunoscut", "numar": "PL-14"}]' "$(q "SELECT planse::text FROM public.ctc_subtraversari WHERE cod = 'TD14'")" "planșa unică PL-14 a trecut în listă (fel necunoscut)"
}

# ── c_rev_rollback ──
echo "c_rev_rollback: A ruleaza revenirea 20270130a NECOMISA; B salvare noua → asteapta; A ROLLBACK → B 00000, 20270130a intacta"
{
  deschideA
  pasA R1a "BEGIN;" "SELECT set_config('gazpet.livrare_migrare', '20270130a_ctc_subtraversari_tcf_planse_ROLLBACK:' || txid_current(), true);" "\\i $D/rev_e.sql"
  astept 00000 "$A_STARE" "A: revenirea executata, NECOMISA"
  pornesteB r1 "$(ca $U_ED2)" "$(salv_noua_sql "$(uuid)" TA3 '[]' NULL NULL NULL)"
  bariera 1
  pasA R1b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  asteaptaBtoate; rezB r1; astept 00000 "$B_STARE" "B: salvarea noua dupa ROLLBACK-ul revenirii → trece"
  inchideA
  astept '1|1|1' "$(q "$STARE_30")" "20270130a intacta"
}

# ── c_rev_nowait ──
echo "c_rev_nowait: A salvare noua NECOMISA; B revenirea → 55P03 imediat, nimic schimbat"
{
  deschideA
  pasA R2a "BEGIN;" "$(ca $U_ED)" "$(salv_noua_sql "$(uuid)" TA4 '[]' NULL NULL NULL)"; astept 00000 "$A_STARE" "A: TA4 NECOMISA"
  ruleazaB_fisier rev "SELECT set_config('gazpet.livrare_migrare', '20270130a_ctc_subtraversari_tcf_planse_ROLLBACK:' || txid_current(), true);" "$D/rev_e.sql"
  contine 'could not obtain lock' "$B_LOG" "B: revenirea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( B_MS < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s"
  pasA R2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  inchideA
  astept '1|1|1' "$(q "$STARE_30")" "20270130a intacta dupa revenirea refuzata"
}

# ── c_planse_cas ──
echo "c_planse_cas: A modifica lista TD14 v1 → v2 NECOMIS; B alta lista tot pe v1 → asteapta; A COMMIT → B 40001; un rand de istoric"
{
  S14="$(q "SELECT id FROM public.ctc_subtraversari WHERE carte_id = $CA AND cod = 'TD14' AND stare = 'activa'")"
  deschideA
  pasA P1a "BEGIN;" "$(ca $U_ED)" "$(salv_noua_sql "$(uuid)" TD14 '[{"numar": "PL-14", "fel": "detaliu_executie"}, {"numar": "PS-14", "fel": "plan_situatie"}]' "$S14" 1 "'planurile A'")"
  astept 00000 "$A_STARE" "A: lista noua NECOMISA"
  pornesteB p1 "$(ca $U_ED2)" "$(salv_noua_sql "$(uuid)" TD14 '[{"numar": "PL-14", "fel": "altul"}]' "$S14" 1 "'planurile B'")"
  bariera 1
  pasA P1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB p1; astept 40001 "$B_STARE" "B: versiunea citita (1) nu mai e cea vie → 40001"
  inchideA
  astept '2|2|planurile A|1' "$(q "SELECT s.versiune || '|' || jsonb_array_length(s.planse) || '|' || s.motiv_modificare || '|' || (SELECT count(*) FROM public.ctc_subtraversari_istoric h WHERE h.subtraversare_id = s.id) FROM public.ctc_subtraversari s WHERE s.id = $S14")" "v2 cu lista lui A (2 planse), un rand de istoric"
}

# ── c_retry_lista ──
echo "c_retry_lista: A TCF1 cu cheia K1 NECOMISA; B aceeasi cheie, aceeasi lista scrisa altfel → asteapta; A COMMIT → B acelasi rand"
{
  deschideA
  pasA K1a "BEGIN;" "$(ca $U_ED2)" "$(salv_noua_sql $K1 TCF1 '[{"numar": "PS-1", "fel": "plan_situatie"}]' NULL NULL NULL)"; astept 00000 "$A_STARE" "A: cheia K1, NECOMISA"
  pornesteB k1 "$(ca $U_ED2)" "$(salv_noua_sql $K1 'tcf 1' '[{"fel": "plan_situatie", "numar": "  PS-1 "}]' NULL NULL NULL)"
  bariera 1
  pasA K1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB k1; astept 00000 "$B_STARE" "B: retry cu aceeasi cheie si aceeasi lista → trece"
  inchideA
  astept "$(q "SELECT rezultat_id || '|1' FROM public.ctc_subtraversari_intentii WHERE cheie = '$K1'")" "$B_REZULTAT" "B: ACELASI rand ca A"
  astept '1' "$(q "SELECT count(*) FROM public.ctc_subtraversari WHERE carte_id = $CA AND cod = 'TCF1'")" "o singura TCF1"
}

# ── c_retry_alta_lista ──
echo "c_retry_alta_lista: A TCF2 cu cheia K2 NECOMISA; B aceeasi cheie, lista in alta ordine → asteapta; A COMMIT → B CT409"
{
  deschideA
  pasA K2a "BEGIN;" "$(ca $U_ED2)" "$(salv_noua_sql $K2 TCF2 '[{"numar": "A", "fel": "altul"}, {"numar": "B", "fel": "altul"}]' NULL NULL NULL)"; astept 00000 "$A_STARE" "A: cheia K2, NECOMISA"
  pornesteB k2 "$(ca $U_ED2)" "$(salv_noua_sql $K2 TCF2 '[{"numar": "B", "fel": "altul"}, {"numar": "A", "fel": "altul"}]' NULL NULL NULL)"
  bariera 1
  pasA K2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB k2; astept CT409 "$B_STARE" "B: cheia folosita pentru alta cerere (alta lista) → CT409"
  contine 'folosită pentru altă cerere' "$B_MSG" "B: mesajul exact"
  inchideA
  astept '1|["A", "B"]' "$(q "SELECT (SELECT count(*) FROM public.ctc_subtraversari WHERE cod = 'TCF2') || '|' || (SELECT jsonb_agg(e.v ->> 'numar' ORDER BY e.o)::text FROM public.ctc_subtraversari x, jsonb_array_elements(x.planse) WITH ORDINALITY e(v, o) WHERE x.cod = 'TCF2')")" "doar subtraversarea lui A (lista A, B)"
}

if [ "$esec" = 0 ]; then echo "TOTUL OK"; else echo "ESEC: $esec asteptari nu se tin"; fi
