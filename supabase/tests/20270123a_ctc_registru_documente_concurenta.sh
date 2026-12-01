#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270123a (CTC S0b: registrul comun al documentelor emise): sesiuni psql REALE, cu barieră explicită, pe un cluster
# PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta: aici celelalte operații vin cât prima e încă necomisă și ține
# lock-urile (advisory-ul seriei, rândul seriei FOR UPDATE, cartea FOR KEY SHARE, configurația FOR SHARE, cheia de intenție necomisă de sub PK).
# Tiparul: supabase/tests/20270122a_ctc_carte_schelet_concurenta.sh (coproc + \warn + observator pe pg_stat_activity / pg_blocking_pids, fără sleep orb).
#
# CE ATINGE (exact):
#   * BAZA: creează <nume_baza_noua> (refuză dacă există) și o ȘTERGE la final (DROP DATABASE … WITH (FORCE)), inclusiv la întrerupere (trap).
#   * ROLURI la nivel de CLUSTER: anon, authenticated (NOLOGIN NOINHERIT), service_role (NOLOGIN NOINHERIT BYPASSRLS) — create DOAR dacă lipsesc și ȘTERSE la
#     final doar cele create aici → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da (NU pe clona de producție).
#   * FIȘIERE: un folder temporar (mktemp -d) cu SQL-ul extras și jurnalele; șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice.
# CE APLICĂ: scheletul S0a + scheletul S0b (supabase/tests/20270122a_…_schelet.sql, 20270123a_…_schelet.sql) + schimbarea migrării S0a (de după
#   „END $stare$;” până la „-- ─── 13. Postcondiții”) + schimbarea migrării S0b (de după „END $stare$;” până la „-- ─── 10. Postcondiții”), extrase EXACT,
#   FĂRĂ gărzile runnerului. Revenirea S0b: de la primul „LOCK TABLE” până la final, cu marcajul runnerului pus de probă (fără $pre$, care cere plafonul de
#   sesiune 2000 — o tranzacție ținută deschisă pentru barieră l-ar depăși). Aplicarea completă prin runner e pasul SEPARAT al coordonatorului.
#
# CUM SE RULEAZĂ (coordonatorul; cere bash ≥ 4 (coproc), psql ≥ 13, python3, conectare ca superuser `postgres`):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres bash supabase/tests/20270123a_ctc_registru_documente_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (linia `TOTUL OK`) ȘI curățenia a reușit; 1 = o așteptare nu se ține (`ESEC: …`) sau o curățenie a eșuat;
#   2 = refuz / folosire greșită. Curățenia se scrie DUPĂ `TOTUL OK`: verdictul unui wrapper = exit 0 + `grep -qx 'TOTUL OK'` + nicio linie `  NU `.
#
# SCENARII (așteptările scrise de mână din docs/ctc/S0_SCHELET_CARTE.md §3b):
#   c_revenire_rollback  registru gol. A: revenirea S0b NECOMISĂ (ține ACCESS EXCLUSIVE pe tabelele registrului). B: emite → AȘTEAPTĂ (bariera: blocat CHIAR
#                        de A). A ROLLBACK → B: 00000, numărul 1; obiectele registrului intacte (revenirea anulată nu lasă nimic pe jumătate).
#   c_revenire_nowait    A: o emitere NECOMISĂ. B: revenirea S0b → 55P03 IMEDIAT (LOCK … NOWAIT), nimic schimbat. A COMMIT.
#   c_paralel_8          A: emitere PVLA NECOMISĂ (advisory-ul seriei + seria FOR UPDATE). B1…B7: emiteri PVLA pe aceeași serie, chei diferite → toate
#                        AȘTEAPTĂ (bariera: 7 sesiuni pe Lock). A COMMIT → toate 00000; seria comună conducta = 2…9 continuu, fără dubluri; ultimul_numar = 9.
#   c_retry_commit       A: emite cu cheia K NECOMIS. B: aceeași cheie, aceeași cerere → AȘTEAPTĂ (cheia necomisă de sub PK). A COMMIT → B: 00000, ACELAȘI
#                        document și număr; un singur document pe cheie.
#   c_retry_rollback     A: cheia K2 NECOMIS. B: aceeași cheie → așteaptă. A ROLLBACK → B: 00000, documentul lui B (numărul următor; cel al lui A nu există).
#   c_retry_alta_cerere  A: cheia K3 NECOMIS. B: aceeași cheie, ALTĂ poziție → așteaptă. A COMMIT → B: CT409 (cheia folosită pentru altă cerere).
#   c_config_apoi_emitere A: fn_ctc_config_noua (PVLA → necunoscut) NECOMIS (cartea FOR UPDATE). B: emite PVLA → AȘTEAPTĂ (cartea FOR KEY SHARE). A COMMIT →
#                        B: 23514 (B citește configurația ACTIVĂ după commit: politica necunoscută).
#   c_emitere_apoi_config A: emite PV probă NECOMIS (configurația FOR SHARE). B: fn_ctc_config_noua → AȘTEAPTĂ. A COMMIT → B: 00000 (versiunea nouă); documentul
#                        lui A poartă configuratie_id = versiunea DINAINTE (politica de la emitere).
#   c_versiune_vs_anulare A: versiune nouă pe un document NECOMISĂ (documentul FOR UPDATE). B: anularea aceluiași document → AȘTEAPTĂ. A COMMIT → B: 23514
#                        („deja anulat” — versiunea veche a fost anulată de A); versiunea nouă rămâne vie.
#   Bariera verifică și că B e blocat CHIAR de A (pg_blocking_pids), cu pg_stat_clear_snapshot() la fiecare iterație.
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
REV_B="$RADACINA/supabase/revenire/20270123a_ctc_registru_documente_ROLLBACK.sql"
SCH_A="$RADACINA/supabase/tests/20270122a_ctc_carte_schelet_schelet.sql"
SCH_B="$RADACINA/supabase/tests/20270123a_ctc_registru_documente_schelet.sql"
for f in "$MIG_A" "$MIG_B" "$REV_B" "$SCH_A" "$SCH_B"; do [ -r "$f" ] || { echo "lipseste $f" >&2; exit 2; }; done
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

D="$(mktemp -d -t cp_s0b_XXXXXX)"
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
U_ED=00000000-0000-4000-8000-0000000000f1; U_ED2=00000000-0000-4000-8000-0000000000f2
PA=301; C1=31
K1=11111111-1111-4111-8111-111111111111; K2=22222222-2222-4222-8222-222222222222; K3=33333333-3333-4333-8333-333333333333
ca() { printf "SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '%s', true); SELECT set_config('request.jwt.claims', '{\"sub\": \"%s\", \"role\": \"authenticated\"}', true);" "$1" "$1"; }
emite_sql() { printf "SELECT (d).id || '|' || coalesce((d).numar::text, '-') FROM (SELECT public.fn_ctc_registru_emite('%s'::uuid, %s, '%s', NULL, NULL, NULL, true) AS d) x;" "$1" "$C1" "$2"; }

# ── 0. rolurile (doar cele care lipsesc), baza, scheletele, schimbările S0a + S0b ──
echo "0. baza de unica folosinta: scheletele S0a + S0b, schimbarea S0a, schimbarea S0b (fara garzile runnerului)"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' '), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')") "
for r in anon authenticated service_role; do
  case "$EXISTENTE" in *" $r "*) continue;; esac
  case "$r" in service_role) atr='NOLOGIN NOINHERIT BYPASSRLS';; *) atr='NOLOGIN NOINHERIT';; esac
  if "${PSM[@]}" -c "CREATE ROLE \"$r\" $atr" > /dev/null; then ROLURI_CREATE+=("$r"); else echo "refuz: CREATE ROLE $r a esuat" >&2; exit 2; fi
done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
if "${PSM[@]}" -c "CREATE DATABASE \"$BAZA\"" > /dev/null; then BAZA_CREATA=1; ok 0 "CREATE DATABASE $BAZA"; else echo "refuz: CREATE DATABASE $BAZA a esuat" >&2; exit 2; fi
python3 - "$SCH_A" "$SCH_B" "$MIG_A" "$MIG_B" "$REV_B" "$D" <<'PY'
import sys
sch_a, sch_b, mig_a, mig_b, rev_b, d = sys.argv[1:7]
citeste = lambda p: open(p, encoding='utf-8').read().replace('\r', '')
SA, SB, MA, MB, RB = map(citeste, (sch_a, sch_b, mig_a, mig_b, rev_b))
open(d + '/schelet.sql', 'w', encoding='utf-8').write(SA + '\n' + SB)
def sectiune(t, inc, sf, nume):
    if t.count(inc) != 1 or t.count(sf) != 1: sys.exit(nume + ': marcajele nu apar exact o data')
    return t[t.index(inc) + len(inc):t.index(sf) + 1]
ddl_a = sectiune(MA, '\nEND $stare$;\n', '\n-- ─── 13. Postcondi', '20270122a')
ddl_b = sectiune(MB, '\nEND $stare$;\n', '\n-- ─── 10. Postcondi', '20270123a')
for ddl, nume in ((ddl_a, '20270122a'), (ddl_b, '20270123a')):
    for interzis in ('DO $pre$', 'DO $lock$', 'DO $stare$', 'DO $post$', "current_setting('gazpet.livrare_migrare'", "current_setting('gazpet.plafon_tranzactie'", 'ag_ina_'):
        if interzis in ddl: sys.exit(nume + ': sectiunea extrasa contine o garda a runnerului: ' + interzis)
for obligatoriu in ('CREATE FUNCTION public.fn_ctc_registru_emite(', 'CREATE FUNCTION public.fn_ctc_registru_aloca(', 'pg_advisory_xact_lock(',
                    'CREATE TRIGGER trg_ctc_doc_sursa_garda', 'CREATE UNIQUE INDEX ctc_registru_documente_numar_uq'):
    if obligatoriu not in ddl_b: sys.exit('sectiunea S0b extrasa nu contine: ' + obligatoriu)
if RB.count('\nLOCK TABLE ') < 1: sys.exit('revenirea: lipseste LOCK TABLE')
rev = RB[RB.index('\nLOCK TABLE ') + 1:]
if 'DO $pre$' in rev or 'DROP TABLE public.ctc_registru_documente;' not in rev: sys.exit('revenirea extrasa: forma neasteptata')
open(d + '/ddl_a.sql', 'w', encoding='utf-8').write(ddl_a)
open(d + '/ddl_b.sql', 'w', encoding='utf-8').write(ddl_b)
open(d + '/rev_b.sql', 'w', encoding='utf-8').write(rev)
print('     extras: schelete, S0a %d, S0b %d, revenirea S0b %d caractere' % (len(ddl_a), len(ddl_b), len(rev)))
PY
ok $? "SQL-ul extras (scheletele, schimbarile, revenirea)"
[ "$esec" = 0 ] || exit 1
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/schelet.sql" > /dev/null; ok $? "scheletele"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_a.sql" > /dev/null; ok $? "schimbarea S0a 20270122a (o tranzactie)"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/ddl_b.sql" > /dev/null; ok $? "schimbarea S0b 20270123a (o tranzactie)"
astept '4|21|13' "$(q "SELECT (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'ctc\_registru%') || '|' || (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_ctc\_registru%' OR p.proname = 'fn_ctc_doc_sursa_garda')) || '|' || (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND (tgname LIKE 'trg\_ctc\_registru%' OR tgname = 'trg_ctc_doc_sursa_garda'))")" "obiectele S0b: 4 tabele | 21 functii | 13 trigger-e"
[ "$esec" = 0 ] || exit 1

# ── fixturile (ca postgres): doi editori CTC, un proiect, o carte; configurația Transgaz (S0-1 / S0-2) ca editorul ──
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 <<SQL > /dev/null
INSERT INTO auth.users (id) VALUES ('$U_ED'), ('$U_ED2');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc) VALUES ('$U_ED', 'EDITOR A', 'manager_santier', false, true), ('$U_ED2', 'EDITOR B', 'manager_santier', false, true);
INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true) ON CONFLICT (key) DO NOTHING;
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$U_ED', 'ctc', 'editor'), ('$U_ED2', 'ctc', 'editor');
INSERT INTO public.executie_proiecte (id, cod_intern, nume) OVERRIDING SYSTEM VALUE VALUES ($PA, 'TEST-S0B-A', 'Proiect A');
INSERT INTO public.ctc_carti (id, proiect_id, denumire_obiectiv) OVERRIDING SYSTEM VALUE VALUES ($C1, $PA, 'Cartea A');
SQL
ok $? "fixturile"
PV1="$(q "SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1")"
setari() { printf '{"plansa_pvla":"plansa_unitatii","forma_tabel_sudura":"un_rand_pe_sudura","locul_probelor":"intercalate","cuplari_dupa_proba_finala":"da","inchidere_dupa_proba_finala":"da","locul_etalonarilor":"o_data_partea_I","isc_pe_fd":"dupa_program_avizat","informare_autoritati":"necunoscut","pachet_proba":"necunoscut","pachet_lansare":"necunoscut","numerotare":{"pvrc":"serie_comuna_proiect_volum","pvla":"%s","pv_proba":"serie_comuna_proiect_volum","fd_proba":"registrul_constructorului","pvv":"fara_numar","tabel_sudura":"numerotare_proprie","buletin_vt":"numerotare_proprie","decizie":"dezactivat"},"volume":["conducta"]}' "$1"; }
config_sql() { printf "SELECT (public.fn_ctc_config_noua(%s, %s, \$j\$%s\$j\$::jsonb, '%s')).versiune;" "$C1" "$PV1" "$1" "$2"; }
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "BEGIN; $(ca $U_ED) $(config_sql "$(setari serie_comuna_proiect_volum)" 'initiala'); COMMIT;" > /dev/null; ok $? "configuratia v1 a cartii (Transgaz S0-1 / S0-2)"
[ "$esec" = 0 ] || exit 1

# ── sesiunea A (coproc), sesiunile B (fundal, una sau mai multe), observatorul ──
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
# observatorul: <n> sesiuni cp_B_* asteapta pe un lock si cel putin una e blocata CHIAR de A (celelalte pot astepta in coada dupa ea)
bariera() {
  local n="${1:-1}" r
  r="$(psql -X -q -w -d "$BAZA" -tAc "DO \$o\$ DECLARE i int := 0; BEGIN LOOP PERFORM pg_stat_clear_snapshot(); EXIT WHEN (SELECT count(*) FROM pg_stat_activity b WHERE b.datname = current_database() AND b.application_name LIKE 'cp\_B\_%' AND b.wait_event_type = 'Lock') = $n AND EXISTS (SELECT 1 FROM pg_stat_activity b WHERE b.application_name LIKE 'cp\_B\_%' AND b.wait_event_type = 'Lock' AND EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.application_name = 'cp_A' AND a.pid = ANY (pg_blocking_pids(b.pid)))); i := i + 1; IF i > 1500 THEN RAISE EXCEPTION 'cp_B_* nu asteapta (% pe Lock) pe un lock tinut de cp_A (30 s)', $n; END IF; PERFORM pg_sleep(0.02); END LOOP; END \$o\$; SELECT 'BARIERA_OK';" 2>&1)"
  astept BARIERA_OK "$r" "observatorul: $n sesiuni B asteapta pe Lock, blocate de A (pg_blocking_pids)"
}
numere_pvla() { q "SELECT coalesce(string_agg(d.numar::text, ',' ORDER BY d.numar), '-') FROM public.ctc_registru_documente d JOIN public.ctc_registru_serii s ON s.id = d.serie_id WHERE s.carte_id = $C1 AND s.cheie = 'comuna' AND s.volum = 'conducta' AND d.versiune = 1"; }

# ── c_revenire_rollback ──
echo "c_revenire_rollback: A ruleaza revenirea S0b NECOMISA; B emite → asteapta; A ROLLBACK → B 00000 (nr. 1), registrul intact"
{
  deschideA
  pasA R1a "BEGIN;" "SELECT set_config('gazpet.livrare_migrare', '20270123a_ctc_registru_documente_ROLLBACK:' || txid_current(), true);" "\\i $D/rev_b.sql"
  astept 00000 "$A_STARE" "A: revenirea S0b executata, NECOMISA (obiectele sterse in tranzactia lui A)"
  pornesteB e1 "$(ca $U_ED2)" "$(emite_sql "$(python3 -c 'import uuid; print(uuid.uuid4())')" p2_pvla)"
  bariera 1
  pasA R1b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  asteaptaBtoate; rezB e1; astept 00000 "$B_STARE" "B: emiterea dupa ROLLBACK-ul revenirii → trece"
  contine '|1' "$B_REZULTAT" "B: numarul 1 (seria comuna conducta)"
  inchideA
  astept '4|21' "$(q "SELECT (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'ctc\_registru%') || '|' || (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_ctc\_registru%' OR p.proname = 'fn_ctc_doc_sursa_garda'))")" "registrul intact: 4 tabele | 21 functii"
}

# ── c_revenire_nowait ──
echo "c_revenire_nowait: A emite NECOMIS; B ruleaza revenirea → 55P03 imediat (LOCK NOWAIT), nimic schimbat"
{
  deschideA
  pasA R2a "BEGIN;" "$(ca $U_ED)" "$(emite_sql "$(python3 -c 'import uuid; print(uuid.uuid4())')" p2_pvla)"; astept 00000 "$A_STARE" "A: emiterea NECOMISA"
  printf '%s\n' "BEGIN;" "SELECT set_config('gazpet.livrare_migrare', '20270123a_ctc_registru_documente_ROLLBACK:' || txid_current(), true);" "\\i $D/rev_b.sql" "\\echo B_REZ :SQLSTATE" "ROLLBACK;" > "$D/B_rev.sql"
  T0=$(date +%s%N)
  PGAPPNAME=cp_B_rev psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tA -f "$D/B_rev.sql" > "$D/B_rev.log" 2>&1
  T1=$(date +%s%N)
  { echo "── B_rev ──"; cat "$D/B_rev.log"; } >> "$B_TOT"
  contine 'could not obtain lock' "$(cat "$D/B_rev.log")" "B: revenirea refuza imediat (55P03, LOCK NOWAIT)"
  astept 1 "$(( (T1 - T0) / 1000000 < 5000 ? 1 : 0 ))" "B: refuzul vine in sub 5 s (nu asteapta emiterea)"
  pasA R2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  inchideA
  astept '1,2' "$(numere_pvla)" "seria comuna conducta: 1, 2 (nimic schimbat de revenirea refuzata)"
}

# ── c_paralel_8 ──
echo "c_paralel_8: A emite PVLA NECOMIS; 7 sesiuni B emit pe aceeasi serie → toate asteapta; A COMMIT → numere continue 3..10, fara dubluri"
{
  deschideA
  pasA P1a "BEGIN;" "$(ca $U_ED)" "$(emite_sql "$(python3 -c 'import uuid; print(uuid.uuid4())')" p2_pvla)"; astept 00000 "$A_STARE" "A: PVLA NECOMIS (seria tinuta)"
  for i in 1 2 3 4 5 6 7; do pornesteB "p$i" "$(ca $U_ED2)" "$(emite_sql "$(python3 -c 'import uuid; print(uuid.uuid4())')" p2_pvla)"; done
  bariera 7
  pasA P1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate
  for i in 1 2 3 4 5 6 7; do rezB "p$i"; astept 00000 "$B_STARE" "B$i: emiterea"; done
  inchideA
  astept '1,2,3,4,5,6,7,8,9,10' "$(numere_pvla)" "seria comuna conducta: 1..10 continuu, fara dubluri (anularea / ordinea nu sar numere)"
  astept '10|1' "$(q "SELECT ultimul_numar || '|' || count(*) OVER () FROM public.ctc_registru_serii WHERE carte_id = $C1 AND cheie = 'comuna' AND volum = 'conducta'")" "o singura serie comuna conducta, ultimul_numar = 10"
}

# ── c_retry_commit ──
echo "c_retry_commit: A emite cu cheia K1 NECOMIS; B aceeasi cheie si cerere → asteapta; A COMMIT → B acelasi document si numar"
{
  deschideA
  pasA K1a "BEGIN;" "$(ca $U_ED2)" "$(emite_sql $K1 p2_pvla)"; astept 00000 "$A_STARE" "A: cheia K1, NECOMIS"
  pornesteB k1 "$(ca $U_ED2)" "$(emite_sql $K1 p2_pvla)"
  bariera 1
  pasA K1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB k1; astept 00000 "$B_STARE" "B: retry cu aceeasi cheie → trece"
  inchideA
  astept "$(q "SELECT id || '|' || numar FROM public.ctc_registru_documente WHERE id = (SELECT rezultat_id FROM public.ctc_registru_intentii WHERE cheie = '$K1')")" "$B_REZULTAT" "B: ACELASI document si numar ca A"
  astept '1|11' "$(q "SELECT count(*) || '|' || max(d.numar) FROM public.ctc_registru_documente d WHERE d.id = (SELECT rezultat_id FROM public.ctc_registru_intentii WHERE cheie = '$K1')")" "un singur document pe cheie (numarul 11)"
  astept '1,2,3,4,5,6,7,8,9,10,11' "$(numere_pvla)" "seria: fara numar dublu"
}

# ── c_retry_rollback ──
echo "c_retry_rollback: A cheia K2 NECOMIS; B aceeasi cheie → asteapta; A ROLLBACK → B emite el (numarul 12)"
{
  deschideA
  pasA K2a "BEGIN;" "$(ca $U_ED2)" "$(emite_sql $K2 p2_pvla)"; astept 00000 "$A_STARE" "A: cheia K2, NECOMIS"
  pornesteB k2 "$(ca $U_ED2)" "$(emite_sql $K2 p2_pvla)"
  bariera 1
  pasA K2b "ROLLBACK;"; astept 00000 "$A_STARE" "A: ROLLBACK"
  asteaptaBtoate; rezB k2; astept 00000 "$B_STARE" "B: dupa ROLLBACK-ul lui A → emite el"
  contine '|12' "$B_REZULTAT" "B: numarul 12 (al lui A nu exista)"
  inchideA
  astept '1,2,3,4,5,6,7,8,9,10,11,12' "$(numere_pvla)" "seria: continua, fara gol (numarul anulat prin ROLLBACK nu ramane consumat)"
}

# ── c_retry_alta_cerere ──
echo "c_retry_alta_cerere: A cheia K3 NECOMIS; B aceeasi cheie, alta pozitie → asteapta; A COMMIT → B CT409"
{
  deschideA
  pasA K3a "BEGIN;" "$(ca $U_ED2)" "$(emite_sql $K3 p2_pvla)"; astept 00000 "$A_STARE" "A: cheia K3, NECOMIS"
  pornesteB k3 "$(ca $U_ED2)" "$(emite_sql $K3 p1_pvrc_material)"
  bariera 1
  pasA K3b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB k3; astept CT409 "$B_STARE" "B: cheia folosita pentru alta cerere → CT409"
  contine 'folosită pentru altă cerere' "$B_MSG" "B: mesajul exact"
  inchideA
}

# ── c_config_apoi_emitere ──
echo "c_config_apoi_emitere: A schimba configuratia (PVLA → necunoscut) NECOMIS; B emite PVLA → asteapta; A COMMIT → B 23514"
{
  deschideA
  pasA G1a "BEGIN;" "$(ca $U_ED)" "$(config_sql "$(setari necunoscut)" 'PVLA necunoscut')"; astept 00000 "$A_STARE" "A: configuratia v2, NECOMISA (cartea FOR UPDATE)"
  pornesteB g1 "$(ca $U_ED2)" "$(emite_sql "$(python3 -c 'import uuid; print(uuid.uuid4())')" p2_pvla)"
  bariera 1
  pasA G1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB g1; astept 23514 "$B_STARE" "B: emiterea citeste configuratia ACTIVA dupa commit → politica necunoscuta → 23514"
  contine 'politica necunoscută' "$B_MSG" "B: mesajul exact"
  inchideA
}

# ── c_emitere_apoi_config ──
echo "c_emitere_apoi_config: A emite PV proba NECOMIS (configuratia FOR SHARE); B schimba configuratia → asteapta; A COMMIT → B v3; documentul lui A are configuratia v2"
{
  deschideA
  pasA G2a "BEGIN;" "$(ca $U_ED)" "$(emite_sql "$(python3 -c 'import uuid; print(uuid.uuid4())')" p3_pv_rezistenta)"; astept 00000 "$A_STARE" "A: PV proba, NECOMIS"
  pornesteB g2 "$(ca $U_ED2)" "$(config_sql "$(setari serie_comuna_proiect_volum)" 'PVLA inapoi')"
  bariera 1
  pasA G2b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB g2; astept 00000 "$B_STARE" "B: configuratia noua dupa commit-ul lui A → trece"
  astept 3 "$B_REZULTAT" "B: versiunea 3"
  inchideA
  astept '2' "$(q "SELECT k.versiune FROM public.ctc_registru_documente d JOIN public.ctc_carte_configuratii k ON k.id = d.configuratie_id WHERE d.carte_id = $C1 AND d.tip_document = 'pv_proba' ORDER BY d.id DESC LIMIT 1")" "documentul lui A: configuratia de la emitere (v2)"
}

# ── c_versiune_vs_anulare ──
echo "c_versiune_vs_anulare: A face versiunea noua a PVLA nr. 1 NECOMIS; B anuleaza acelasi document → asteapta; A COMMIT → B 23514; v2 vie"
{
  DOC1="$(q "SELECT d.id FROM public.ctc_registru_documente d JOIN public.ctc_registru_serii s ON s.id = d.serie_id WHERE s.carte_id = $C1 AND s.cheie = 'comuna' AND d.numar = 1 AND d.versiune = 1")"
  deschideA
  pasA V1a "BEGIN;" "$(ca $U_ED)" "SELECT (public.fn_ctc_registru_versiune_noua(gen_random_uuid(), $DOC1, 'corectura')).versiune;"; astept 00000 "$A_STARE" "A: versiunea noua, NECOMISA (documentul FOR UPDATE)"
  pornesteB v1 "$(ca $U_ED2)" "SELECT (public.fn_ctc_registru_anuleaza(gen_random_uuid(), $DOC1, 'anulare concurenta')).stare;"
  bariera 1
  pasA V1b "COMMIT;"; astept 00000 "$A_STARE" "A: COMMIT"
  asteaptaBtoate; rezB v1; astept 23514 "$B_STARE" "B: anularea dupa commit-ul lui A → 23514 (versiunea 1 e deja anulata)"
  inchideA
  astept 'anulat|tiparit|1' "$(q "SELECT (SELECT stare FROM public.ctc_registru_documente WHERE id = $DOC1) || '|' || (SELECT stare FROM public.ctc_registru_documente WHERE versiune_precedenta_id = $DOC1) || '|' || (SELECT count(*) FROM public.ctc_registru_documente d WHERE d.document_uid = (SELECT document_uid FROM public.ctc_registru_documente WHERE id = $DOC1) AND d.stare <> 'anulat')")" "v1 anulata, v2 tiparita, EXACT o versiune vie"
}

if [ "$esec" = 0 ]; then echo "TOTUL OK"; else echo "ESEC: $esec asteptari nu se tin"; fi
