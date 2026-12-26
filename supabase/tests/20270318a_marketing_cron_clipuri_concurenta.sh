#!/usr/bin/env bash
# Proba de CONCURENTA pe CLONA pentru 20270318a (L06; r2 Astra 6.3 P1-03): inchiderea locala a ceasului cand un rand e tinut blocat de
# alta tranzactie. O ruleaza sesiunea coordonatoare, DOAR pe clona, DUPA aplicarea migrarii, cu variabilele PG* ale clonei in mediu:
#   bash supabase/tests/20270318a_marketing_cron_clipuri_concurenta.sh
# NU cheama functia reala (corpul ei trimite o cerere HTTP la meta-publish de productie) si NU atinge public.marketing_postari: ia corpul
# INSTALAT (pg_proc, md5 verificat cu amprenta din proba de clona), il copiaza intr-o functie dintr-o schema de proba PROPRIE RULARII
# (mk318_proba_<pid>_<timp>: doua lansari in paralel nu se ating si fiecare sterge DOAR schema pe care a creat-o - r5 Jakarinos P2) cu
# aceleasi trei inlocuiri numarate (tabela -> <schema>.postari, secretul -> constanta, net.http_post -> un inregistrator), plus un MUTANT al
# copiei fara SKIP LOCKED (pe instructiunea exacta "ORDER BY id FOR UPDATE SKIP LOCKED LOOP", numarata o data; textele numarate sunt
# verificate pe corpul din migrare de supabase/tests/20270318a_marketing_cron_clipuri.test.js). Doua sesiuni au nevoie de randuri vizibile
# amandurora, deci schema de proba e comisa pe clona si STEARSA la final (trap, doar dupa ce CREATE SCHEMA a reusit, cu verificarea ca a
# disparut: altfel cod 1 si mesaj), iar randurile reale nu se citesc si nu se scriu (amprenta pe public.marketing_postari identica la final).
# Sesiunea H (tinuta deschisa prin coproc) blocheaza un rand si se opreste la un marcaj (\warn PAS_<n> :SQLSTATE); abia apoi sesiunea S
# (psql sincron, lock_timeout scurt, tranzactie anulata) ruleaza tick-ul copiat. SQLSTATE-ul vine din psql (:SQLSTATE), nu din text.
#   C1: H tine randul 3 (expirat) blocat -> tick-ul in S termina FARA sa astepte (00000), inchide celelalte 9, randul 3 ramane
#       'in_publicare' (il prinde tick-ul urmator), niciun apel (randul blocat e peste 25 h: in afara conditiei de apel).
#   C2: H tine un rand blocat cu un UPDATE necomis (status -> 'publicata') -> acelasi lucru: sarit, nu asteptat, nimic suprascris.
#   C3: MUTANTUL fara SKIP LOCKED, in aceeasi intercalare -> ASTEAPTA pe randul 3: 55P03 (lock_timeout) sau 57014 (statement_timeout),
#       niciun rand inchis (eroarea opreste tot tick-ul) - exact defectul semnalat; copia reala nu are acest comportament.
#   C4: H elibereaza (ROLLBACK) -> tick-ul in S inchide toate cele 10; o a doua rulare in aceeasi tranzactie nu mai are ce inchide.
# Iesire: randuri "OK ..." si "PROBA_CONCURENTA_GATA" cu cod 0; clona fara migrare / schema de proba ramasa = cod 2 (nimic facut);
# orice abatere = cod 1.
set -euo pipefail
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
AICI=$(cd "$(dirname "$0")" && pwd)
TMP=$(mktemp -d)
HPID=''
# schema de proba a ACESTEI rulari (nume unic: pid + timp); SCHEMA_CREATA devine 1 doar dupa ce CREATE SCHEMA a reusit
SCH="mk318_proba_$$_$(date +%s)"
SCHEMA_CREATA=0
# curatenia (si la esec): sesiunea H inchisa, schema de proba A RULARII stearsa SI verificata ca a disparut (o schema ramasa = cod 1, nu tacere)
curata() {
  local rc=$? ramasa
  if [ -n "$HPID" ] && kill -0 "$HPID" 2>/dev/null; then
    printf 'ROLLBACK;\n\\q\n' >&"$HIN" 2>/dev/null || true
    wait "$HPID" 2>/dev/null || true
  fi
  if [ "$SCHEMA_CREATA" = 1 ]; then
    "${PSQL[@]}" -c "DROP SCHEMA IF EXISTS $SCH CASCADE" >/dev/null 2>&1 || true
    ramasa=$("${PSQL[@]}" -At -c "SELECT count(*) FROM pg_namespace WHERE nspname = '$SCH'" 2>/dev/null || echo necunoscut)
    if [ "$ramasa" != 0 ]; then
      echo "PROBA_CONCURENTA_ATENTIE: schema $SCH NU a putut fi stearsa / verificata ($ramasa); sterge-o manual: DROP SCHEMA $SCH CASCADE"
      [ "$rc" = 0 ] && rc=1
    fi
  fi
  rm -rf "$TMP"
  exit "$rc"
}
trap curata EXIT INT TERM
esec() { echo "PROBA_CONCURENTA_ESEC: $*"; exit 1; }

# 0. amprenta corpului livrat = cea din proba de clona (o singura sursa; scripts/marketing/ceas_amprente.mjs le scrie pe amandoua)
C_NOU=$(sed -n "s/.*c_nou CONSTANT text := '\([0-9a-f]\{32\}\)'.*/\1/p" "$AICI/20270318a_marketing_cron_clipuri_clona.sql" | head -n 1)
[ -n "$C_NOU" ] || esec "amprenta c_nou lipseste din proba de clona"
INSTALAT=$("${PSQL[@]}" -At -c "SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.marketing_cron_tick()')")
if [ "$INSTALAT" != "$C_NOU" ]; then
  echo "PROBA_CONCURENTA: 20270318a nu e aplicata pe clona (md5 corp instalat: ${INSTALAT:-lipsa}); nimic facut"; exit 2
fi
if [ "$("${PSQL[@]}" -At -c "SELECT count(*) FROM pg_namespace WHERE nspname = '$SCH'")" != 0 ]; then
  echo "PROBA_CONCURENTA: schema $SCH exista deja (coliziune de nume neasteptata); nimic facut"; exit 2
fi
AMPRENTA="SELECT md5(coalesce((SELECT string_agg(id || ':' || status || ':' || coalesce(updated_at::text, ''), ',' ORDER BY id) FROM public.marketing_postari), ''))"
INAINTE=$("${PSQL[@]}" -At -c "$AMPRENTA")

# 1. schema de proba (a rularii): tabela cu aceleasi coloane ca proba de clona, inregistratorul apelurilor, copia corpului instalat + mutantul.
#    Numele schemei intra in SQL prin variabila psql :"sch" (identificator) si, in blocul DO, prin GUC-ul de sesiune mk318.sch (format %I).
"${PSQL[@]}" -c "CREATE SCHEMA $SCH"
SCHEMA_CREATA=1
"${PSQL[@]}" -v sch="$SCH" -f - <<'SQL'
CREATE TABLE :"sch".postari (id integer PRIMARY KEY, status text, programat_la timestamptz, publicare_inceput_la timestamptz, eroare text,
  updated_at timestamptz, aprobat_de uuid);
CREATE TABLE :"sch".apeluri (url text, body jsonb, are_secret boolean, timeout_ms integer);
SET mk318.sch = :'sch';
DO $d$
DECLARE
  v_sch CONSTANT text := current_setting('mk318.sch');
  c_tabel CONSTANT text := 'public.marketing_postari';
  c_secret CONSTANT text := 'SELECT decrypted_secret INTO s FROM vault.decrypted_secrets WHERE name = ''MARKETING_CRON_SECRET'' LIMIT 1;';
  c_http CONSTANT text := 'PERFORM net.http_post(';
  -- instructiunea exacta a selectiei (NU doar "FOR UPDATE SKIP LOCKED": textul apare si intr-un comentariu din corp; r5 Jakarinos P2)
  c_skip CONSTANT text := 'ORDER BY id FOR UPDATE SKIP LOCKED LOOP';
  v_corp text;
BEGIN
  IF v_sch !~ '^mk318_proba_[0-9]+_[0-9]+$' THEN RAISE EXCEPTION 'PROBA: numele schemei de proba nu are forma asteptata (%)', v_sch; END IF;
  EXECUTE format($q$CREATE FUNCTION %I.apel(url text, headers jsonb, body jsonb, timeout_milliseconds integer) RETURNS bigint LANGUAGE plpgsql AS $f$
BEGIN
  INSERT INTO %I.apeluri VALUES (url, body, coalesce(headers ->> 'x-marketing-secret', '') = 'secret-proba', timeout_milliseconds);
  RETURN 1;
END $f$$q$, v_sch, v_sch);
  SELECT replace(p.prosrc, chr(13), '') INTO v_corp FROM pg_proc p WHERE p.oid = to_regprocedure('public.marketing_cron_tick()');
  IF (length(v_corp) - length(replace(v_corp, c_tabel, ''))) / length(c_tabel) <> 5
     OR (length(v_corp) - length(replace(v_corp, c_secret, ''))) / length(c_secret) <> 1
     OR (length(v_corp) - length(replace(v_corp, c_http, ''))) / length(c_http) <> 1
     OR (length(v_corp) - length(replace(v_corp, c_skip, ''))) / length(c_skip) <> 1 THEN
    RAISE EXCEPTION 'PROBA: inlocuirile din corp nu sunt exact 5 + 1 + 1 + 1 (tabela %, secret %, apel %, selectia %)',
      (length(v_corp) - length(replace(v_corp, c_tabel, ''))) / length(c_tabel), (length(v_corp) - length(replace(v_corp, c_secret, ''))) / length(c_secret),
      (length(v_corp) - length(replace(v_corp, c_http, ''))) / length(c_http), (length(v_corp) - length(replace(v_corp, c_skip, ''))) / length(c_skip);
  END IF;
  v_corp := replace(replace(replace(v_corp, c_tabel, format('%I.postari', v_sch)), c_secret, 's := ''secret-proba'';'), c_http, format('PERFORM %I.apel(', v_sch));
  EXECUTE format('CREATE FUNCTION %I.tick() RETURNS void LANGUAGE plpgsql AS %L', v_sch, v_corp);
  EXECUTE format('CREATE FUNCTION %I.tick_fara_skip() RETURNS void LANGUAGE plpgsql AS %L', v_sch, replace(v_corp, c_skip, 'ORDER BY id FOR UPDATE LOOP'));
END $d$;
INSERT INTO :"sch".postari SELECT g, 'in_publicare', NULL, now() - interval '26 hours', 'vechi', '2000-01-01', NULL FROM generate_series(1, 10) g;
SQL
echo "OK schema de proba $SCH: copia corpului instalat (5 + 1 + 1 inlocuiri numarate, selectia o data) + mutantul fara SKIP LOCKED; 10 incercari expirate"

# sesiunea H: psql tinut deschis; stdout in fisier, stderr (marcajele \warn) in teava citita aici
porneste_h() {
  coproc H { "${PSQL[@]}" -v ON_ERROR_STOP=0 -f - 2>&1 1>"$TMP/h.out"; }
  HOUT=${H[0]}; HIN=${H[1]}; HPID=$H_PID
}
pas_h() {
  local n=$1 sql=$2 l
  printf '%s\n\\warn PAS_%s :SQLSTATE\n' "$sql" "$n" >&"$HIN"
  while IFS= read -r -t 60 -u "$HOUT" l; do
    printf '%s\n' "$l" >> "$TMP/h.err"
    case "$l" in "PAS_$n "*) REZ=${l#"PAS_$n "}; return 0 ;; esac
  done
  esec "sesiunea H nu a ajuns la pasul $n"
}
opreste_h() { pas_h "$1" 'ROLLBACK;'; printf '\\q\n' >&"$HIN"; wait "$HPID" 2>/dev/null || true; HPID=''; }
# sesiunea S: o tranzactie scurta, ANULATA; intoarce "REZ <sqlstate>" + starea randurilor / apelurile vazute in aceeasi tranzactie
sesiune_s() {
  printf 'BEGIN;\nSET LOCAL lock_timeout = %s;\nSET LOCAL statement_timeout = %s;\n%s\n\\echo REZ :SQLSTATE\nSELECT %s;\nSELECT %s;\nROLLBACK;\n' \
    "'1500ms'" "'4000ms'" "SELECT $1;" \
    "'INCHISE ' || count(*) FILTER (WHERE status = 'de_verificat' AND eroare LIKE '%NU se retrimite%' AND updated_at = now()) || ' RAMASE ' || coalesce(string_agg(id::text, ',' ORDER BY id) FILTER (WHERE status = 'in_publicare'), '-') FROM $SCH.postari" \
    "'APELURI ' || count(*) FROM $SCH.apeluri" \
    | "${PSQL[@]}" -v ON_ERROR_STOP=0 -At -f - 2>/dev/null | grep -E '^(REZ|INCHISE|APELURI) ' | tr '\n' ' ' || true
}
cauta() { [[ " $1 " == *" $2 "* ]]; }

# C1: randul 3 blocat (SELECT ... FOR UPDATE necomis) -> copia reala nu asteapta, il sare, inchide restul
porneste_h
pas_h 1 'BEGIN;'; [ "$REZ" = 00000 ] || esec "C1 BEGIN: $REZ"
pas_h 2 "SELECT id FROM $SCH.postari WHERE id = 3 FOR UPDATE;"; [ "$REZ" = 00000 ] || esec "C1 blocarea in H: $REZ"
S=$(sesiune_s "$SCH.tick()")
cauta "$S" 'REZ 00000' || esec "C1: tick-ul trebuia sa termine fara sa astepte (00000), a dat: $S"
cauta "$S" 'INCHISE 9 RAMASE 3' || esec "C1: asteptat 9 inchise si randul 3 ramas, a dat: $S"
cauta "$S" 'APELURI 0' || esec "C1: randul blocat (peste 25 h) nu trebuia sa porneasca functia, a dat: $S"
echo "OK C1 rand blocat de alta tranzactie -> sarit (SKIP LOCKED), celelalte 9 la om, fara apel, fara asteptare"

# C3 (in aceeasi intercalare): mutantul fara SKIP LOCKED asteapta pe randul 3 si pica (lock_timeout / statement_timeout), nimic inchis
S=$(sesiune_s "$SCH.tick_fara_skip()")
if ! cauta "$S" 'REZ 55P03' && ! cauta "$S" 'REZ 57014'; then esec "C3: mutantul fara SKIP LOCKED trebuia sa astepte (55P03 / 57014), a dat: $S"; fi
[[ "$S" == *INCHISE* ]] && esec "C3: dupa eroarea mutantului tranzactia trebuia anulata (nimic inchis), a dat: $S"
echo "OK C3 mutantul fara SKIP LOCKED asteapta randul blocat si pica (${S% })"
opreste_h 3

# C2: randul 5 tinut cu un UPDATE necomis (alta tranzactie l-a dus in 'publicata') -> sarit, nu asteptat, nu suprascris
porneste_h
pas_h 4 'BEGIN;'
pas_h 5 "UPDATE $SCH.postari SET status = 'publicata', eroare = 'altcineva' WHERE id = 5;"; [ "$REZ" = 00000 ] || esec "C2 UPDATE-ul in H: $REZ"
S=$(sesiune_s "$SCH.tick()")
cauta "$S" 'REZ 00000' || esec "C2: tick-ul trebuia sa termine fara sa astepte (00000), a dat: $S"
cauta "$S" 'INCHISE 9 RAMASE 5' || esec "C2: asteptat 9 inchise si randul 5 ramas (vazut inca 'in_publicare' de S, necomis), a dat: $S"
echo "OK C2 rand tinut de un UPDATE necomis -> sarit, nimic suprascris, celelalte 9 la om"
opreste_h 6

# C4: nimic blocat -> toate cele 10 inchise; a doua rulare in aceeasi tranzactie nu mai are ce inchide (conditia se reevalueaza pe rand)
S=$(sesiune_s "$SCH.tick(), $SCH.tick()")
cauta "$S" 'REZ 00000' || esec "C4: $S"
cauta "$S" 'INCHISE 10 RAMASE -' || esec "C4: asteptat 10 inchise, a dat: $S"
cauta "$S" 'APELURI 0' || esec "C4: fara apel (toate peste 25 h), a dat: $S"
echo "OK C4 fara blocaje: toate cele 10 la om intr-un tick; a doua rulare nu mai scrie nimic"

# randurile de proba au ramas neatinse (S a anulat mereu) si tabela reala nu s-a schimbat
RAMASE=$("${PSQL[@]}" -At -c "SELECT count(*) FROM $SCH.postari WHERE status = 'in_publicare' AND eroare = 'vechi'")
[ "$RAMASE" = 10 ] || esec "randurile de proba au fost schimbate in afara tranzactiilor anulate ($RAMASE din 10)"
DUPA=$("${PSQL[@]}" -At -c "$AMPRENTA")
[ "$INAINTE" = "$DUPA" ] || esec "public.marketing_postari s-a schimbat in timpul probei"
echo "OK nimic comis in afara schemei de proba (amprenta marketing_postari identica); schema de proba se sterge"
echo "PROBA_CONCURENTA_GATA"
