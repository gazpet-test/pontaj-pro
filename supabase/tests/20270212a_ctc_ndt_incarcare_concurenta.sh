#!/usr/bin/env bash
# Proba de CONCURENȚĂ a migrării 20270212a (CTC: încărcarea autorizațiilor NDT din CTC; Jakarinos r1): sesiuni psql REALE, cu barieră explicită,
# pe un cluster PostgreSQL ≥ 17 COMPLET DISPENSABIL. PGlite (o singură conexiune) nu poate proba asta: aici B pornește cât A e încă necomisă și ține
# lock-urile (lock-ul consultativ al cheii, SHARE ROW EXCLUSIVE pe firme, rândul firmei / documentului).
# Tiparul: supabase/tests/20270206a_ctc_implicite_v2_checklist_unic_concurenta.sh (coproc + \warn + observator pe pg_stat_activity / pg_blocking_pids).
#
# SCENARIILE și așteptările (scrise de mână): supabase/tests/20270212a_ctc_ndt_incarcare_concurenta.json — ACELAȘI fișier e rulat secvențial (B după
#   COMMIT-ul lui A, același rezultat final) de scripts/pglite/test_ctc_ndt_incarcare_local.mjs secțiunea 6, deci așteptările sunt probate și local.
#   c1 finalizare dublă (aceeași cheie) · c2 aceeași cheie, alt conținut · c3 două firme noi cu același CUI · c4 Ofertarea șterge firma, apoi CTC
#   finalizează · c5 CTC finalizează, apoi Ofertarea șterge firma · c6 Ofertarea modifică documentul, apoi CTC finalizează înlocuirea · c7 obiect
#   preexistent pe calea cererii (o sesiune) · c8 corectură dublă (aceeași cheie) · c9 starea cheii așteaptă o rezervare în zbor pe
#   aceeași cheie (cheie veche de 9 minute, în fereastră) și o vede „rezervat”. Cheile = UUID v7 proaspete (extractorul înlocuiește {K…}).
#
# CE ATINGE (exact):
#   * BAZA: creează <nume_baza_noua> (refuză dacă există) și o ȘTERGE la final (DROP DATABASE … WITH (FORCE)), inclusiv la întrerupere (trap).
#   * ROLURI la nivel de CLUSTER: anon, authenticated (NOLOGIN NOINHERIT), service_role (NOLOGIN NOINHERIT BYPASSRLS) — create DOAR dacă lipsesc și
#     ȘTERSE la final doar cele create aici → rulează DOAR cu CP_CLUSTER_DISPENSABIL=da (NU pe clona de producție).
#   * FIȘIERE: un folder temporar (mktemp -d) cu SQL-ul extras și jurnalele; șters la final. REȚEA: doar psql la cluster. DATE: doar sintetice.
# CE APLICĂ: scheletele PGlite (20261222b + 20270111a + 20270212a, fără CREATE ROLE), 20260924, fn_ctc_autorizatii_drept VERBATIM din 20261222b,
#   20270111a de după $pre$ (marcajul pus de probă), fn_ctc_drept VERBATIM din 20270122a, 20270212a de după $pre$ (marcajul pus de probă; $post$ rulează).
#   Aplicarea completă prin runner (apply → dry-run → revenire → re-apply) e pasul SEPARAT al coordonatorului, pe clonă.
#
# CUM SE RULEAZĂ (coordonatorul; cere bash ≥ 4 (coproc), psql ≥ 13, python3, conectare ca superuser `postgres`):
#     CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres bash supabase/tests/20270212a_ctc_ndt_incarcare_concurenta.sh <nume_baza_noua>
#   Ieșire: 0 = toate așteptările se țin (linia `TOTUL OK`) ȘI curățenia a reușit; 1 = o așteptare nu se ține sau o curățenie a eșuat; 2 = refuz.
# Rezultatele se citesc prin :SQLSTATE (\warn pe stderr pentru A, \echo pentru B), niciodată din textul erorii.
set -u
set -o pipefail

if [ "${CP_CLUSTER_DISPENSABIL:-}" != "da" ]; then
  echo "refuz: scriptul creeaza / sterge o baza si poate crea roluri la nivel de CLUSTER; ruleaza-l DOAR pe un cluster complet dispensabil, cu CP_CLUSTER_DISPENSABIL=da" >&2
  exit 2
fi
if [ $# -ne 1 ] || ! [[ "$1" =~ ^[a-z][a-z0-9_]{2,40}$ ]]; then echo "folosire: CP_CLUSTER_DISPENSABIL=da $0 <nume_baza_noua (a-z0-9_)>" >&2; exit 2; fi
BAZA="$1"
RADACINA="$(cd "$(dirname "$0")/../.." && pwd)"
SPEC="$RADACINA/supabase/tests/20270212a_ctc_ndt_incarcare_concurenta.json"
for f in "$SPEC" "$RADACINA/supabase/migrations/20270212a_ctc_ndt_incarcare.sql" "$RADACINA/supabase/migrations/20270111a_ctc_autorizatii_ndt.sql" \
         "$RADACINA/supabase/migrations/20261222b_ctc_autorizatii_citire.sql" "$RADACINA/supabase/migrations/20270122a_ctc_carte_schelet.sql" \
         "$RADACINA/supabase/migrations/20260924_ofertare_parteneri_documente.sql"; do [ -r "$f" ] || { echo "lipseste $f" >&2; exit 2; }; done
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

D="$(mktemp -d -t cp_ndt_XXXXXX)"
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
q() { psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -tAc "$1"; }

# ── 0. SQL-ul extras + scenariile (fișiere în $D), rolurile lipsă, baza ──
python3 "$RADACINA/supabase/tests/20270212a_ctc_ndt_incarcare_concurenta_extrage.py" "$RADACINA" "$D"
ok $? "SQL-ul extras (scheletele, 20260924, 20270111a, dreptul CTC, 20270212a) si scenariile din $(basename "$SPEC")"
[ "$esec" = 0 ] || exit 1
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT coalesce(string_agg(rolname, ' '), '') FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')") "
for r in anon authenticated service_role; do
  case "$EXISTENTE" in *" $r "*) continue;; esac
  case "$r" in service_role) atr='NOLOGIN NOINHERIT BYPASSRLS';; *) atr='NOLOGIN NOINHERIT';; esac
  if "${PSM[@]}" -c "CREATE ROLE \"$r\" $atr" > /dev/null; then ROLURI_CREATE+=("$r"); else echo "refuz: CREATE ROLE $r a esuat" >&2; exit 2; fi
done
echo "     roluri de cluster create (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
if "${PSM[@]}" -c "CREATE DATABASE \"$BAZA\"" > /dev/null; then BAZA_CREATA=1; ok 0 "CREATE DATABASE $BAZA"; else echo "refuz: CREATE DATABASE $BAZA a esuat" >&2; exit 2; fi
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -f "$D/baza.sql" > /dev/null; ok $? "baza (scheletele + 20260924 + 20270111a + dreptul CTC + 20270212a cu postconditiile ei)"
psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$D/fixturi.sql" > /dev/null; ok $? "fixturile sintetice (conturile, firmele 501-504, documentele 701-702)"
astept 13 "$(q "SELECT count(*) FROM pg_proc WHERE proname LIKE 'fn\_ndt\_aut\_%'")" "cele 13 functii fn_ndt_aut_ exista"
[ "$esec" = 0 ] || exit 1

# ── sesiunea A (coproc), sesiunea B (fundal), observatorul ──
A_IN=''; A_FD_OUT=''; A_PID_C=''
deschideA() { coproc A { PGAPPNAME=cp_A psql -X -q -w -v ON_ERROR_STOP=0 -d "$BAZA" -f - 2>&1 1>"$A_OUT"; }; A_IN="${A[1]}"; A_FD_OUT="${A[0]}"; A_PID_C="$A_PID"; A_DESCHIS=1; }
asteaptaA() {
  local marcaj="$1" linie; A_STARE=''
  while IFS= read -r -t 60 -u "$A_FD_OUT" linie; do printf '%s\n' "$linie" >> "$A_ERR"; case "$linie" in "$marcaj "*) A_STARE="${linie#"$marcaj" }"; return 0;; esac; done
  A_STARE='FARA_RASPUNS'; return 1
}
pasA() { local marcaj="$1"; shift; printf '%s\n' "$@" "\\warn $marcaj :SQLSTATE" >&"$A_IN"; asteaptaA "$marcaj"; }
inchideA() { local linie; { printf '%s\n' '\q' >&"$A_IN"; } 2>/dev/null || true; while IFS= read -r -t 60 -u "$A_FD_OUT" linie 2>/dev/null; do printf '%s\n' "$linie" >> "$A_ERR"; done; wait "$A_PID_C" 2>/dev/null; A_DESCHIS=0; }
pornesteB() {   # <eticheta> <fisier prolog (rol)> <fisier instructiune>
  local e="$1"
  { printf '%s\n' "SET lock_timeout = '30s';" "SET default_transaction_isolation = 'read committed';" "BEGIN;"; cat "$2"; cat "$3"; printf '%s\n' "\\echo B_REZ :SQLSTATE" "COMMIT;" "\\echo B_COMMIT :SQLSTATE"; } > "$D/B_$e.sql"
  PGAPPNAME="cp_B_$e" psql -X -q -w -v ON_ERROR_STOP=0 -d "$BAZA" -tA -f "$D/B_$e.sql" > "$D/B_$e.log" 2>&1 &
  B_PIDS+=($!)
}
asteaptaBtoate() { local p; for p in "${B_PIDS[@]}"; do wait "$p" 2>/dev/null; done; B_PIDS=(); }
rezB() {   # <eticheta> → B_STARE, B_REZULTAT (ultima linie de date a instructiunii)
  local e="$1"
  { echo "── B_$e ──"; cat "$D/B_$e.log"; } >> "$B_TOT"
  B_STARE="$(sed -n 's/^B_REZ //p' "$D/B_$e.log" | tail -n 1)"; [ -n "$B_STARE" ] || B_STARE='FARA_MARCAJ'
  B_REZULTAT="$(sed -n '/^REZ_START$/,$p' "$D/B_$e.log" | grep -v '^REZ_START$' | grep -v '^B_' | grep -v '^$' | grep -v '^ERROR' | grep -v '^psql:' | grep -v '^SET$' | head -n 1)"
}
bariera() {
  local r
  r="$(psql -X -q -w -d "$BAZA" -tAc "DO \$o\$ DECLARE i int := 0; BEGIN LOOP PERFORM pg_stat_clear_snapshot(); EXIT WHEN EXISTS (SELECT 1 FROM pg_stat_activity b WHERE b.datname = current_database() AND b.application_name LIKE 'cp\_B\_%' AND b.wait_event_type = 'Lock' AND EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.application_name = 'cp_A' AND a.pid = ANY (pg_blocking_pids(b.pid)))); i := i + 1; IF i > 1500 THEN RAISE EXCEPTION 'cp_B_* nu asteapta pe un lock tinut de cp_A (30 s)'; END IF; PERFORM pg_sleep(0.02); END LOOP; END \$o\$; SELECT 'BARIERA_OK';" 2>&1)"
  astept BARIERA_OK "$r" "observatorul: B asteapta pe Lock, blocata de A (pg_blocking_pids)"
}

# ── scenariile: pentru fiecare, fișierele scrise de extractor: pregatire_pg.sql, pregatire_adm.sql, a_prolog.sql, a.sql, b_prolog.sql, b.sql,
#    asteptat_sqlstate, asteptat_rez, verificari.tsv (interogare TAB valoare). {V701} / {V702} = versiunea citită ca postgres CHIAR înainte. ──
inlocuieste_versiuni() { local f="$1" v1 v2; v1="$(q "SELECT public.fn_ndt_aut_versiune(701)")"; v2="$(q "SELECT public.fn_ndt_aut_versiune(702)")"; sed -i "s/{V701}/$v1/g; s/{V702}/$v2/g" "$f"; }
while IFS= read -r SC; do
  S="$D/sc/$SC"
  echo "$SC: $(cat "$S/ce")"
  for f in pregatire_pg.sql pregatire_adm.sql a.sql b.sql; do [ -f "$S/$f" ] && inlocuieste_versiuni "$S/$f"; done
  if [ -s "$S/pregatire_adm.sql" ]; then psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$S/pregatire_adm.sql" > /dev/null; ok $? "$SC: pregatirea (contul CTC)"; fi
  if [ -s "$S/pregatire_pg.sql" ]; then psql -X -q -w -v ON_ERROR_STOP=1 -d "$BAZA" -1 -f "$S/pregatire_pg.sql" > /dev/null; ok $? "$SC: pregatirea (postgres)"; fi
  if [ -s "$S/a.sql" ]; then
    deschideA
    pasA "${SC}_A1" "BEGIN;" "$(cat "$S/a_prolog.sql")" "$(cat "$S/a.sql")"; astept 00000 "$A_STARE" "$SC A: instructiunea, NECOMISA"
    pornesteB "$SC" "$S/b_prolog.sql" "$S/b.sql"
    bariera
    pasA "${SC}_A2" "COMMIT;"; astept 00000 "$A_STARE" "$SC A: COMMIT"
    inchideA
  else
    pornesteB "$SC" "$S/b_prolog.sql" "$S/b.sql"
  fi
  asteaptaBtoate; rezB "$SC"
  astept "$(cat "$S/asteptat_sqlstate")" "$B_STARE" "$SC B: SQLSTATE"
  if [ -s "$S/asteptat_rez" ]; then astept "$(cat "$S/asteptat_rez")" "$B_REZULTAT" "$SC B: rezultatul"; fi
  while IFS=$'\t' read -r INTEROGARE VALOARE; do astept "$VALOARE" "$(q "$INTEROGARE")" "$SC verificare: ${INTEROGARE:0:90}"; done < "$S/verificari.tsv"
done < "$D/scenarii.txt"

if [ "$esec" = 0 ]; then echo "TOTUL OK"; else echo "ESEC: $esec abateri"; fi
