#!/usr/bin/env bash
# Proba cu DOUA sesiuni pentru 20270310b (review jak r1 P1: semnarea concurenta lasa cererea veche si inlocuitoarea active).
# Pe CLONA dispensabila, cu 20270310b aplicata, ca postgres (fara JWT = calea consolidarii zilnice / a trigger-ului de pontaj), fara alte sesiuni.
# BARIERA REALA: sesiunea A tine lock-ul (UPDATE pe cerere / consolidare neconfirmata) si asteapta, in pg_stat_activity, ca sesiunea B sa fie
# BLOCATA pe un lock (wait_event_type = Lock), apoi confirma (COMMIT); timeout = esec explicit. Fara sleep ca sincronizare.
#   S1  MP semneaza cererea automata de o zi (04.03) in timp ce salvarea pontajului (05.03 devine CO) o consolideaza pe 04-05.03:
#       consolidarea asteapta semnarea INAINTEA planului (nu a scris inca nimic in cereri cand e blocata), apoi vede cererea semnata:
#       raman 04.03 semnata + 05.03 automata, nicio suprapunere.
#   S2  la fel cu scanarea (scan_path) si consolidarea zilnica chemata direct (fn_concediu_consolidare(angajat, NULL)).
#   S3  ordinea inversa (calea legitima): consolidarea tine cererea; semnarea MP (CAS pe status = 'depusa', ca ecranul) asteapta, iar dupa COMMIT
#       nu mai gaseste cererea in starea citita (UPDATE 0): ramane doar cererea consolidata 06-07.05.
#   S4  MUTANT: consolidarea fara blocarea cererilor inaintea planului (forma r3) - aceeasi cursa ca S1 lasa DOUA cereri active suprapuse
#       (proba il prinde); corpul real se reface si se verifica (md5 prosrc identic).
# Fixture-urile (angajatii 990631..990634, zile din 2030) se scriu prin calea reala (INSERT / UPDATE pe pontaj_records -> trigger-ele) si se
# sterg la final (trap): pontajul (trigger-ele de stergere ruleaza), jurnalul automat (trigger-ul append-only oprit DOAR in tranzactia de
# curatenie si repornit), cererile, notificarile de rezumat / semnalare scrise de proba (profilul HR cablat, dupa ora de start), fisele.
# Cere: profilul aprobatorului cablat in consolidare exista pe clona (cheie straina aprobator_id); fara el = REFUZ, nimic modificat.
# Utilizare: PSQL="psql -X -w -h <clona> -p <port> -U postgres -d postgres" bash supabase/tests/20270310b_concedii_concurenta.sh
set -euo pipefail
: "${PSQL:?PSQL lipseste}"
NAT=38d7120e-76be-40f5-9159-47f89b907bcc
T=$(mktemp -d)
CONS="public.fn_concediu_consolidare(integer,date)"
q() { $PSQL -v ON_ERROR_STOP=1 -At -c "$1" | tr -d '\r'; }
cleanup() {
  local rc=$?
  if [ "${MUTAT:-0}" = 1 ] && [ -f "$T/orig.sql" ]; then
    $PSQL -v ON_ERROR_STOP=1 -q -f "$T/orig.sql" >/dev/null || { echo "ATENTIE: corpul real al consolidarii NU s-a putut reface" >&2; rc=1; }
  fi
  if [ -n "${MD5_ORIG:-}" ]; then
    [ "$(q "SELECT md5(prosrc) FROM pg_proc WHERE oid = '$CONS'::regprocedure" 2>/dev/null || echo x)" = "$MD5_ORIG" ] \
      || { echo "ATENTIE: corpul consolidarii nu e cel de la start" >&2; rc=1; }
  fi
  if [ "${OPRIT_UPD:-0}" = 1 ]; then
    q "ALTER TABLE public.pontaj_records ENABLE TRIGGER trg_pontaj_co_autogen_upd" >/dev/null || { echo "ATENTIE: trg_pontaj_co_autogen_upd NU s-a repornit" >&2; rc=1; }
  fi
  if [ "${CREAT:-0}" = 1 ]; then
    $PSQL -v ON_ERROR_STOP=1 -q <<SQL || { echo "ATENTIE: tranzactia de curatenie a esuat" >&2; rc=1; }
BEGIN;
DELETE FROM public.pontaj_records WHERE employee_id BETWEEN 990631 AND 990634;
ALTER TABLE public.hr_concediu_auto_jurnal DISABLE TRIGGER hcaj_doar_adaugare;
DELETE FROM public.hr_concediu_auto_jurnal WHERE employee_id BETWEEN 990631 AND 990634;
ALTER TABLE public.hr_concediu_auto_jurnal ENABLE TRIGGER hcaj_doar_adaugare;
DELETE FROM public.hr_cereri_concediu WHERE employee_id BETWEEN 990631 AND 990634;
DELETE FROM public.notifications WHERE profile_id = '$NAT' AND created_at >= '$T0'::timestamptz
   AND (title = '🌴 Cereri CO cumulate generate' OR (title = '⚠️ Concediu: cerere diferită de pontaj' AND message LIKE '%T_CONC_%'));
DELETE FROM public.employees WHERE id BETWEEN 990631 AND 990634;
COMMIT;
SQL
    RAMAS=$(q "SELECT (SELECT count(*) FROM public.employees WHERE id BETWEEN 990631 AND 990634) + (SELECT count(*) FROM public.hr_cereri_concediu WHERE employee_id BETWEEN 990631 AND 990634)
      + (SELECT count(*) FROM public.pontaj_records WHERE employee_id BETWEEN 990631 AND 990634) + (SELECT count(*) FROM public.hr_concediu_auto_jurnal WHERE employee_id BETWEEN 990631 AND 990634)" 2>/dev/null || echo x)
    [ "$RAMAS" = 0 ] || { echo "ATENTIE: raman randuri ale probei ($RAMAS)" >&2; rc=1; }
    [ "$(q "SELECT string_agg(tgname || ':' || tgenabled::text, ',' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = 'public.hr_concediu_auto_jurnal'::regclass AND NOT tgisinternal" 2>/dev/null || echo x)" \
      = 'hcaj_doar_adaugare:O,hcaj_fara_golire:O' ] || { echo "ATENTIE: trigger-ele jurnalului nu sunt active" >&2; rc=1; }
  fi
  rm -rf "$T"; exit $rc
}
trap cleanup EXIT INT TERM

# ---- preconditii (nimic modificat daca una lipseste) ----
[ "$(q "SELECT to_regprocedure('public.fn_concediu_motiv_anulare(integer,bigint,date,date,daterange[],daterange[])') IS NOT NULL
        AND strpos(prosrc, 'ORDER BY c.id FOR NO KEY UPDATE;') > 0 FROM pg_proc WHERE oid = '$CONS'::regprocedure")" = t ] \
  || { echo "REFUZ: 20270310b (r4) nu e aplicata pe aceasta baza: nimic modificat"; exit 2; }
[ "$(q "SELECT count(*) FROM public.profiles WHERE id = '$NAT'")" = 1 ] || { echo "REFUZ: lipseste profilul aprobatorului cablat (cheia straina): nimic modificat"; exit 2; }
[ "$(q "SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'created_at'")" = 1 ] \
  || { echo "REFUZ: notifications.created_at lipseste (curatenia nu ar putea deosebi notificarile probei): nimic modificat"; exit 2; }
NN=$(q "SELECT coalesce(string_agg(c.relname || '.' || a.attname, ', ' ORDER BY c.relname, a.attnum), '') FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
  WHERE c.oid IN ('public.employees'::regclass, 'public.pontaj_records'::regclass) AND a.attnum > 0 AND NOT a.attisdropped AND a.attnotnull AND NOT a.atthasdef
    AND a.attidentity = '' AND a.attgenerated = ''
    AND (c.relname, a.attname) NOT IN (('employees', 'id'), ('employees', 'name'), ('employees', 'department'), ('employees', 'active'),
         ('pontaj_records', 'employee_id'), ('pontaj_records', 'date'), ('pontaj_records', 'norma'))")
[ -z "$NN" ] || { echo "REFUZ: coloane NOT NULL fara implicit nescrise de fixture-uri ($NN): nimic modificat"; exit 2; }
EXISTA=$(q "SELECT (SELECT count(*) FROM public.employees WHERE id BETWEEN 990631 AND 990634) + (SELECT count(*) FROM public.hr_cereri_concediu WHERE employee_id BETWEEN 990631 AND 990634)
  + (SELECT count(*) FROM public.pontaj_records WHERE employee_id BETWEEN 990631 AND 990634) + (SELECT count(*) FROM public.hr_concediu_auto_jurnal WHERE employee_id BETWEEN 990631 AND 990634)")
[ "$EXISTA" = 0 ] || { echo "REFUZ: exista deja randuri pe angajatii probei: nimic modificat"; exit 2; }
ACTIVE=$(q "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND state <> 'idle' AND backend_type = 'client backend'")
[ "$ACTIVE" = 0 ] || { echo "REFUZ: ruleaza alte sesiuni pe aceasta baza: nimic modificat"; exit 2; }
[ "$(q "SELECT string_agg(tgname || ':' || tgenabled::text, ',' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = 'public.pontaj_records'::regclass AND tgname LIKE 'trg_pontaj_co_%'")" \
  = 'trg_pontaj_co_autogen_ins:O,trg_pontaj_co_autogen_upd:O,trg_pontaj_co_corectura_del:O' ] || { echo "REFUZ: trigger-ele de pontaj nu sunt cele active ale migrarii"; exit 2; }
MD5_ORIG=$(q "SELECT md5(prosrc) FROM pg_proc WHERE oid = '$CONS'::regprocedure")
T0=$(q "SELECT clock_timestamp()::text")

# ---- fixture-uri (calea reala: trigger-ele de pontaj genereaza cererea automata de o zi) ----
CREAT=1
q "INSERT INTO public.employees (id, name, department, active) VALUES (990631, 'T_CONC_UNU', 'proba 20270310b', true), (990632, 'T_CONC_DOI', 'proba 20270310b', true),
   (990633, 'T_CONC_TREI', 'proba 20270310b', true), (990634, 'T_CONC_PATRU', 'proba 20270310b', true)" >/dev/null
# zilele: 2030-03-04, 2030-04-01, 2030-05-06 = luni (2030-03-04 luni + 28 / + 63 zile)
q "INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (990631, '2030-03-04', 'CO'), (990631, '2030-03-05', 'N'), (990631, '2030-03-06', 'N'),
   (990632, '2030-04-01', 'CO'), (990632, '2030-04-02', 'N'), (990632, '2030-04-03', 'N'),
   (990633, '2030-05-06', 'CO'), (990633, '2030-05-07', 'N'), (990633, '2030-05-08', 'N'),
   (990634, '2030-03-04', 'CO'), (990634, '2030-03-05', 'N'), (990634, '2030-03-06', 'N')" >/dev/null
# cererile ACTIVE ale angajatului: MM-DD..MM-DD:stare[+semnata][+scan]
active() { q "SELECT coalesce(string_agg(to_char(c.data_start, 'MM-DD') || '..' || to_char(c.data_sfarsit, 'MM-DD') || ':' || c.status
    || CASE WHEN c.semnat_mp_la IS NOT NULL THEN '+semnata' ELSE '' END || CASE WHEN c.scan_path IS NOT NULL THEN '+scan' ELSE '' END, ',' ORDER BY c.data_start, c.id), '-')
  FROM public.hr_cereri_concediu c WHERE c.employee_id = $1 AND c.status NOT IN ('respinsa', 'anulata')"; }
suprapuse() { q "SELECT count(*) FROM public.hr_cereri_concediu a JOIN public.hr_cereri_concediu b ON b.employee_id = a.employee_id AND a.id < b.id
  AND a.data_start <= b.data_sfarsit AND b.data_start <= a.data_sfarsit
  WHERE a.employee_id = $1 AND a.status NOT IN ('respinsa', 'anulata') AND b.status NOT IN ('respinsa', 'anulata')"; }
for e in 990631 990632 990633 990634; do
  A=$(active $e); case $e in 990631|990634) Z=03-04;; 990632) Z=04-01;; 990633) Z=05-06;; esac
  [ "$A" = "$Z..$Z:depusa" ] || { echo "FAIL fixture $e: cererea automata de o zi nu s-a generat ($A)"; exit 1; }
done
X1=$(q "SELECT id FROM public.hr_cereri_concediu WHERE employee_id = 990631 AND status = 'depusa'")
X2=$(q "SELECT id FROM public.hr_cereri_concediu WHERE employee_id = 990632 AND status = 'depusa'")
X3=$(q "SELECT id FROM public.hr_cereri_concediu WHERE employee_id = 990633 AND status = 'depusa'")
X4=$(q "SELECT id FROM public.hr_cereri_concediu WHERE employee_id = 990634 AND status = 'depusa'")
# S2 / S3: a doua zi devine CO FARA generare (ca un pontaj salvat de un manager fara drept de consolidare); consolidarea o face sesiunea B / A
OPRIT_UPD=1
$PSQL -v ON_ERROR_STOP=1 -q -c "BEGIN; ALTER TABLE public.pontaj_records DISABLE TRIGGER trg_pontaj_co_autogen_upd;
  UPDATE public.pontaj_records SET norma = 'CO' WHERE (employee_id = 990632 AND date = '2030-04-02') OR (employee_id = 990633 AND date = '2030-05-07');
  ALTER TABLE public.pontaj_records ENABLE TRIGGER trg_pontaj_co_autogen_upd; COMMIT;" >/dev/null
OPRIT_UPD=0
[ "$(active 990632)" = "04-01..04-01:depusa" ] && [ "$(active 990633)" = "05-06..05-06:depusa" ] || { echo "FAIL fixture: generarea a rulat la UPDATE-ul oprit"; exit 1; }

# cursa <eticheta> <SQL sesiunea A, tine lock-ul> <SQL sesiunea B>: A porneste si tine lock-ul; B porneste DUPA ce A asteapta in bucla;
# A confirma abia cand B e blocata pe un lock (pg_stat_activity) si noteaza daca B scrisese deja in hr_cereri_concediu (RowExclusiveLock).
cursa() {
  local ET=$1 HOLD=$2 BSQL=$3 i
  rm -f "$T/a.out" "$T/b.out"
  ( $PSQL -v ON_ERROR_STOP=1 -q -c "/* BARIERA_$ET */ BEGIN; $HOLD
      DO \$w\$ DECLARE v_pid integer; v_scris boolean; BEGIN
        FOR i IN 1..600 LOOP
          PERFORM pg_stat_clear_snapshot();
          SELECT a.pid INTO v_pid FROM pg_stat_activity a WHERE a.wait_event_type = 'Lock' AND a.state = 'active'
             AND a.query LIKE '%CURSA_B_$ET%' AND a.pid <> pg_backend_pid() LIMIT 1;
          EXIT WHEN v_pid IS NOT NULL;
          PERFORM pg_sleep(0.05);
        END LOOP;
        IF v_pid IS NULL THEN RAISE EXCEPTION 'BARIERA_TIMEOUT: sesiunea B nu s-a blocat pe lock'; END IF;
        v_scris := EXISTS (SELECT 1 FROM pg_locks l WHERE l.pid = v_pid AND l.locktype = 'relation'
                             AND l.relation = 'public.hr_cereri_concediu'::regclass AND l.mode = 'RowExclusiveLock' AND l.granted);
        RAISE NOTICE 'BARIERA_OK SCRIS_INAINTE=%', v_scris;
      END \$w\$;
      COMMIT;" > "$T/a.out" 2>&1 ) &
  local AP=$!
  for i in $(seq 1 200); do
    [ "$(q "SELECT count(*) FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND wait_event = 'PgSleep' AND query LIKE '%BARIERA_$ET%'")" -ge 1 ] && break
    [ "$i" = 200 ] && { echo "FAIL $ET: sesiunea A nu a ajuns in bucla de asteptare: $(cat "$T/a.out")"; wait $AP || true; return 1; }
    sleep 0.05
  done
  ( $PSQL -v ON_ERROR_STOP=1 -At -c "/* CURSA_B_$ET */ SET statement_timeout = '60s'; $BSQL" > "$T/b.out" 2>&1 ) &
  local BP=$!
  local RA=0 RB=0
  wait $AP || RA=$?
  wait $BP || RB=$?
  [ "$RA" = 0 ] && grep -q 'BARIERA_OK' "$T/a.out" || { echo "FAIL $ET: sesiunea A (rc $RA): $(tr '\n' ' ' < "$T/a.out")"; return 1; }
  [ "$RB" = 0 ] || { echo "FAIL $ET: sesiunea B (rc $RB): $(tr '\n' ' ' < "$T/b.out")"; return 1; }
  SCRIS=$(sed -n 's/.*SCRIS_INAINTE=\([tf]\).*/\1/p' "$T/a.out" | head -1)
}

# S1: semnarea MP (CAS pe 'depusa', ca ecranul) tinuta neconfirmata; B = salvarea pontajului care face din 04-05.03 o perioada inchisa
cursa S1 "UPDATE public.hr_cereri_concediu SET status = 'aprobata_mp', semnat_mp_de = '$NAT', semnat_mp_la = now() WHERE id = $X1 AND status = 'depusa';" \
  "UPDATE public.pontaj_records SET norma = 'CO' WHERE employee_id = 990631 AND date = '2030-03-05'" || exit 1
R=$(active 990631); S=$(suprapuse 990631)
[ "$SCRIS" = f ] && [ "$S" = 0 ] && [ "$R" = "03-04..03-04:aprobata_mp+semnata,03-05..03-05:depusa" ] \
  || { echo "FAIL S1: scris inainte de asteptare=$SCRIS, suprapuneri=$S, active=$R (trebuia f / 0 / 03-04 semnata + 03-05 automata)"; exit 1; }
echo "S1 semnare MP concurenta cu salvarea pontajului: consolidarea asteapta INAINTEA oricarei scrieri, vede semnatura; 04.03 semnata + 05.03 automata, 0 suprapuneri: ok"

# S2: scanarea tinuta neconfirmata; B = consolidarea zilnica a angajatului
cursa S2 "UPDATE public.hr_cereri_concediu SET scan_path = 'concedii/990632/scan_concurenta.pdf' WHERE id = $X2 AND status = 'depusa' AND scan_path IS NULL;" \
  "SELECT public.fn_concediu_consolidare(990632, NULL)" || exit 1
R=$(active 990632); S=$(suprapuse 990632); N=$(tail -1 "$T/b.out")
[ "$SCRIS" = f ] && [ "$S" = 0 ] && [ "$R" = "04-01..04-01:depusa+scan,04-02..04-02:depusa" ] && [ "$N" = 1 ] \
  || { echo "FAIL S2: scris inainte=$SCRIS, suprapuneri=$S, active=$R, intors=$N (trebuia f / 0 / 04-01 scanata + 04-02 automata / 1)"; exit 1; }
echo "S2 scanare concurenta cu consolidarea zilnica: 04.01 scanata + 04.02 automata, 0 suprapuneri, 1 cerere creata: ok"

# S3: ordinea inversa - A = consolidarea neconfirmata (anuleaza 06.05, creeaza 06-07.05); B = semnarea MP cu CAS pe 'depusa'
cursa S3 "SELECT public.fn_concediu_consolidare(990633, NULL);" \
  "UPDATE public.hr_cereri_concediu SET status = 'aprobata_mp', semnat_mp_de = '$NAT', semnat_mp_la = now() WHERE id = $X3 AND status = 'depusa' RETURNING 'SEMNAT:' || id" || exit 1
R=$(active 990633); S=$(suprapuse 990633); B=$(grep -c '^SEMNAT:' "$T/b.out" || true)
ST3=$(q "SELECT status || CASE WHEN semnat_mp_la IS NULL THEN '' ELSE '+semnata' END FROM public.hr_cereri_concediu WHERE id = $X3")
[ "$B" = 0 ] && [ "$ST3" = anulata ] && [ "$S" = 0 ] && [ "$R" = "05-06..05-07:depusa" ] \
  || { echo "FAIL S3: randuri semnate=$B, cererea veche=$ST3, suprapuneri=$S, active=$R (trebuia 0 / anulata / 0 / 05-06..05-07)"; exit 1; }
echo "S3 semnare care incepe dupa consolidare: asteapta COMMIT-ul, CAS-ul nu mai gaseste 'depusa' (UPDATE 0); ramane cererea consolidata: ok"

# S4: MUTANT = corpul fara blocarea cererilor inaintea planului (forma r3); aceeasi cursa ca S1 trebuie sa lase doua cereri active suprapuse
q "SELECT pg_get_functiondef('$CONS'::regprocedure)" | tr -d '' > "$T/orig.sql"
cat > "$T/mut.py" <<'PY'
import sys
s = open(sys.argv[1], encoding='utf-8').read()
linie = "    PERFORM 1 FROM public.hr_cereri_concediu c WHERE c.employee_id = v_emp AND c.status NOT IN ('respinsa', 'anulata') ORDER BY c.id FOR NO KEY UPDATE;\n"
if s.count(linie) != 1:
    sys.exit('mutantul nu s-a produs (linia blocarii lipseste sau apare de mai multe ori)')
open(sys.argv[2], 'w', encoding='utf-8').write(s.replace(linie, ''))
PY
python3 "$T/mut.py" "$T/orig.sql" "$T/mut.sql" || { echo "FAIL S4: mutantul nu s-a produs"; exit 1; }
MUTAT=1
$PSQL -v ON_ERROR_STOP=1 -q -f "$T/mut.sql" >/dev/null
cursa S4 "UPDATE public.hr_cereri_concediu SET status = 'aprobata_mp', semnat_mp_de = '$NAT', semnat_mp_la = now() WHERE id = $X4 AND status = 'depusa';" \
  "UPDATE public.pontaj_records SET norma = 'CO' WHERE employee_id = 990634 AND date = '2030-03-05'" || exit 1
R=$(active 990634); S=$(suprapuse 990634); SCRIS_M=$SCRIS
$PSQL -v ON_ERROR_STOP=1 -q -f "$T/orig.sql" >/dev/null; MUTAT=0
[ "$(q "SELECT md5(prosrc) FROM pg_proc WHERE oid = '$CONS'::regprocedure")" = "$MD5_ORIG" ] || { echo "FAIL S4: corpul real nu a fost refacut identic"; exit 1; }
[ "$S" -ge 1 ] || { echo "FAIL S4: mutantul (fara blocarea dinaintea planului) trebuia sa lase cereri suprapuse; active=$R, suprapuneri=$S"; exit 1; }
echo "S4 mutant fara blocarea dinaintea planului: $S suprapunere(i) ($R; scris inainte de asteptare=$SCRIS_M) => proba il prinde; corpul real refacut (md5 identic): ok"
echo "OK 20270310b concurenta"
