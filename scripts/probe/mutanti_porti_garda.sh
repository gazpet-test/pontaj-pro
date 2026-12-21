#!/usr/bin/env bash
# MUTANTII garzii portilor (runda 21): fiecare mutant = o copie a runnerului + bibliotecilor intr-un dosar temporar, cu O SINGURA slabire
# in scripts/livrare_porti.sh (inlocuire exacta, aparitie unica — altfel mutantul e INVALID si scriptul pica). Pentru fiecare, proba PG17
# locala (scripts/probe/proba_porti_garda_pg17_local.sh, cu PROBA_RUNNER = copia) TREBUIE sa pice si sa pice PE ABATEREA LUI (linia
# „NU” asteptata). Proba pe runnerul nemodificat: aceeasi proba, fara mutant (cod 0).
#   bash scripts/probe/mutanti_porti_garda.sh        (Git Bash pe Windows sau Linux; aceleasi cerinte ca proba)
# Iesire: 0 = toti mutantii prinsi; 1 = cel putin unul neprins sau invalid.
set -u
set -o pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
mkdir -p "$ROOT/.tmp"
W="$(mktemp -d "$ROOT/.tmp/mutanti.XXXXXXXX")"
neprinsi=0
# mutant <nume> <sectiuni> <cai> <linia NU asteptata> <text vechi> <text nou>
mutant() {
  local nume="$1" sect="$2" cai="$3" nu="$4" vechi="$5" nou="$6" M="$W/$1" rc
  mkdir -p "$M/scripts"
  cp "$ROOT"/scripts/livrare_*.sh "$ROOT"/scripts/livrare_validator.py "$ROOT"/scripts/control_0e.sql "$M/scripts/"
  python3 - "$M/scripts/livrare_porti.sh" "$vechi" "$nou" <<'PY' || { echo "MUTANT INVALID: $nume (textul nu apare exact o data)"; neprinsi=$((neprinsi + 1)); return; }
import sys
p, v, n = sys.argv[1], sys.argv[2], sys.argv[3]
t = open(p, encoding='utf-8').read()
if t.count(v) != 1: sys.exit(1)
open(p, 'w', encoding='utf-8', newline='\n').write(t.replace(v, n))
PY
  PROBA_RUNNER="$M/scripts/livrare_migrare.sh" PROBA_SECTIUNI="$sect" PROBA_CAI="$cai" PROBA_PORT="${MUTANT_PORT:-5996}" bash "$ROOT/scripts/probe/proba_porti_garda_pg17_local.sh" >"$M/proba.log" 2>&1
  rc=$?
  if [ "$rc" = 1 ] && grep -qF -- "  NU  $nu" "$M/proba.log"; then
    echo "PRINS   $nume: $(grep -c '  NU  ' "$M/proba.log") asteptari NU, intre ele: '$nu'"
  else
    echo "NEPRINS $nume (cod $rc; vezi $M/proba.log)"; neprinsi=$((neprinsi + 1))
  fi
}
mutant garda_oprita G cu 'cu/inroseste: cod runner' \
  "RAISE EXCEPTION 'PORTI_ROSII_NOI:" "RAISE NOTICE 'PORTI_ROSII_NOI:"
mutant disparuta_ignorata G cu 'cu/disparuta: cod runner' \
  "AND NOT EXISTS (SELECT 1 FROM pg_temp.porti_dup_%s d WHERE d.functie = b.functie AND d.element = 'PORTI_GARDA:prezenta')) z;" \
  "AND false) z;"
mutant null_ignorat G fara 'fara/element_null: cod runner' \
  "coalesce(x.e, 'PORTI_GARDA:element NULL')" "x.e"
mutant eroare_inghitita G cu 'cu/eroare_noua: cod runner' \
  "element := 'PORTI_GARDA:eroare ' || SQLSTATE; RETURN NEXT; CONTINUE;" "CONTINUE;"
# r2 (corecturile Jakarinos r1)
mutant volatila_acceptata G cu 'cu/volatila: cod runner' \
  "AND p.provolatile IN ('s', 'i')" "AND true"
mutant prezenta_doar_forma_buna G fara 'fara/supraincarcata_stearsa: cod runner' \
  $'    element := \'PORTI_GARDA:prezenta\'; RETURN NEXT;\n    IF r.k <> 1 OR NOT r.forma THEN' \
  $'    IF r.k = 1 AND r.forma THEN element := \'PORTI_GARDA:prezenta\'; RETURN NEXT; END IF;\n    IF r.k <> 1 OR NOT r.forma THEN'
# r5 (Jakarinos r1-r4 P1): scrierile in tabele cu triggere amanabile proprii (contoarele tranzactiei) + track_counts
mutant contoare_ignorate G fara 'fara/reamanare_ab: cod runner' \
  "pg_stat_get_xact_tuples_deleted(c.oid) > 0;" "pg_stat_get_xact_tuples_deleted(c.oid) > 0 AND false;"
mutant contoare_ignorate_do G cu 'cu/reamanare_do: cod runner' \
  "pg_stat_get_xact_tuples_deleted(c.oid) > 0;" "pg_stat_get_xact_tuples_deleted(c.oid) > 0 AND false;"
mutant fara_track_counts G cu 'cu/fara_contoare: cod runner' \
  "(pg_catalog.current_setting('track_counts') = 'on'" "((pg_catalog.current_setting('track_counts') = 'on' OR true)"
# r6-r7 (Jakarinos r5-r6 P1): oprirea temporara a contoarelor
mutant fara_proconfig G fara 'fara/contoare_proconfig: cod runner' \
  "WHERE lower(g.c) LIKE 'track%counts=%'" "WHERE false AND lower(g.c) LIKE 'track%counts=%'"
mutant fara_acl_parametru G cu 'cu/contoare_rol_set: cod runner' \
  "WHERE a.parname = 'track_counts')" "WHERE false AND a.parname = 'track_counts')"
mutant fara_membru_super G fara 'fara/contoare_membru_super: cod runner' \
  "pg_catalog.pg_roles r WHERE r.rolsuper" "pg_catalog.pg_roles r WHERE false AND r.rolsuper"
mutant amprenta_alt_snapshot S cu 'scriitorul extern a comis in timpul fotografiei: livrarea refuzata' \
  "SELECT DISTINCT b.amprenta FROM pg_temp.porti_ina_%s b;\\n' \"\$T\" \"\$oc\" \"\$T\"" "SELECT %s AS amprenta;\\n' \"\$T\" \"\$oc\" \"\$PORTI_ISTORIC\""
mutant exceptie_nefolosita_acceptata G fara 'fara/exceptie_nefolosita: cod runner' \
  'printf "  IF v_nefol IS NOT NULL THEN\n"' 'printf "  IF false THEN\n"'
mutant gol_neverificat L cu 'refuz PORTI_ISTORIC_SCHIMBAT' \
  "FROM pg_temp.porti_dup_%s d) THEN\\n' \"\$T\" \"\$T\"" "FROM pg_temp.porti_dup_%s d) AND false THEN\\n' \"\$T\" \"\$T\""
echo "Artefacte: $W"
if [ "$neprinsi" = 0 ]; then echo 'MUTANTI PORTI: TOTI PRINSI'; exit 0; fi
echo "MUTANTI PORTI: $neprinsi NEPRINSI / INVALIZI"; exit 1
