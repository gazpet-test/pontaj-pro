#!/usr/bin/env bash
# Proba cu doua sesiuni pentru 20270223a (CLONA dispensabila, migrarea aplicata): (1) numerotarea atomica — doua sesiuni cheama in paralel
# fn_instruiri_aloca_numar de 25 de ori fiecare → 50 de valori distincte 1..50, contorul ajunge la 51; (2) revenirea in cursa cu o scriere
# necomisa — cu un rand necomis in instruiri_zi, revenirea REFUZA pe lock (55P03) si nu pierde nimic; dupa comitere refuza pe „contin randuri”.
# Utilizare: PSQL="psql -X -w -h 127.0.0.1 -p 5434 -U supabase_admin -d postgres" bash <acest fisier> <fisier_revenire_impachetat.sql>
set -euo pipefail
: "${PSQL:?PSQL lipseste}"; REV="${1:?fisierul de revenire impachetat (cu garda runnerului)}"
$PSQL -v ON_ERROR_STOP=1 -q -c "INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('CONC-P', 'Concurenta instruiri')"
PID=$($PSQL -At -c "SELECT id FROM public.executie_proiecte WHERE cod_intern = 'CONC-P'")
trap '$PSQL -q -c "DELETE FROM public.instruiri_zi WHERE proiect_id = $PID; DELETE FROM public.executie_proiecte WHERE id = $PID" >/dev/null 2>&1 || true' EXIT
T=$(mktemp -d)
for k in 1 2; do ( for i in $(seq 25); do $PSQL -At -c "SELECT public.fn_instruiri_aloca_numar($PID, 'permis_foc')"; done > "$T/n$k.txt" ) & done
wait
N=$(cat "$T"/n*.txt | sort -n | uniq | wc -l); MAX=$(cat "$T"/n*.txt | sort -n | tail -1); CNT=$($PSQL -At -c "SELECT instruiri_nr_permis FROM public.executie_proiecte WHERE id = $PID")
[ "$N" = 50 ] && [ "$MAX" = 50 ] && [ "$CNT" = 51 ] || { echo "FAIL numerotare: distincte=$N max=$MAX contor=$CNT"; exit 1; }
echo "numerotare ok (50 distincte, contor 51)"
$PSQL -q -c "UPDATE public.executie_proiecte SET instruiri_nr_permis = 1 WHERE id = $PID"
( $PSQL -q -c "BEGIN; INSERT INTO public.instruiri_zi (proiect_id, data) VALUES ($PID, DATE '2026-12-30'); SELECT pg_sleep(6); COMMIT;" ) &
sleep 2
if OUT=$($PSQL -v ON_ERROR_STOP=1 -f "$REV" 2>&1); then echo "FAIL: revenirea a trecut cu un rand necomis"; exit 1; fi
echo "$OUT" | grep -q "55P03\|could not obtain lock\|lock" || { echo "FAIL: refuz neasteptat: $OUT"; exit 1; }
echo "revenire refuzata pe lock cat scrierea e necomisa: ok"
wait
if OUT=$($PSQL -v ON_ERROR_STOP=1 -f "$REV" 2>&1); then echo "FAIL: revenirea a trecut cu un rand comis"; exit 1; fi
echo "$OUT" | grep -q "contin randuri" || { echo "FAIL: refuz neasteptat dupa comitere: $OUT"; exit 1; }
[ "$($PSQL -At -c "SELECT count(*) FROM public.instruiri_zi WHERE proiect_id = $PID")" = 1 ] || { echo "FAIL: randul s-a pierdut"; exit 1; }
echo "revenire refuzata pe date dupa comitere, randul pastrat: ok"
