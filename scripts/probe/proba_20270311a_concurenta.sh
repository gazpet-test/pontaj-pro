#!/usr/bin/env bash
# Proba 20270311a (E3c) — CONCURENȚA cu două sesiuni reale (Jakarinos r2 P2, L25), DOAR pe clonă, cu migrarea aplicată (pasul 3 al probei).
# S1 confirmă un robinet cu seria CC-777 (proiectul A) și ține tranzacția deschisă; în timpul ăsta, pe ALT proiect (fixturi proprii, id-uri deplasate):
#   S2a confirmă aceeași serie + același tip cu lock_timeout 2 s → trebuie să AȘTEPTE pe indexul unic și să cadă pe timeout, fără scrieri parțiale
#       (documentul lui rămâne ciornă, 0 bucăți);
#   S2b confirmă la fel, fără timeout → stă în așteptare (pg_stat_activity: Lock) cât timp S1 e deschisă; după ROLLBACK-ul lui S1 trece și naște exact o bucată.
# Tipul de material comun (robinetul 900513) e singurul rând COMIS (fixturile sesiunilor nu se văd între ele); se șterge la final.
# Toate tranzacțiile sesiunilor se încheie cu ROLLBACK: la final 0 bucăți CC-777, 0 documente de probă. Utilizare: <dir_jurnal>; cod 0 = verde.
set -u
J=${1:?dir jurnal}
unset PGPASSWORD; export PGCLIENTENCODING=UTF8
SIST=${PROBA_SISTEM:-7721750574896637967}; H=127.0.0.1; P=5434
Q="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
QS="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U supabase_admin -d postgres"   # superuserul clonei: oprește sesiunile probei (pornite ca el)
T=supabase/tests
log(){ echo "[$(date +%H:%M:%S)] $*" | tee -a "$LOG"; }
# tipul comun al probei: identificat după id ȘI după fixtura probei (nume + cheie), niciodată doar după id (Jakarinos r3 P2)
STERGE_TIP="DELETE FROM public.magazie_tipuri_material WHERE id = 900513 AND nume = 'Robinet concurenta proba' AND cheie = 'robinet'"
# ÎNTÂI ținta (Jakarinos r3 / r4 P2): nicio scriere — nici în BD, nici jurnalul — înainte de verificarea clonei și a migrării;
# refuzurile de aici merg doar pe stderr
[ "$($Q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || { echo "[$(date +%H:%M:%S)] PICAT: nu e clona" >&2; exit 1; }
[ "$($Q -c "SELECT to_regclass('public.ux_magbuc_izo_alt') IS NOT NULL")" = t ] || { echo "[$(date +%H:%M:%S)] PICAT: migrarea nu e aplicata" >&2; exit 1; }
mkdir -p "$J"; LOG="$J/concurenta.log"; : > "$LOG"
pica(){ log "PICAT: $*"; kill ${PS1:-} ${PS2B:-} 2>/dev/null
  $QS -c "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE application_name LIKE 'e3c_conc_%'" >/dev/null 2>&1; sleep 1
  $Q -c "$STERGE_TIP" >/dev/null 2>&1 || log "ATENTIE: tipul comun 900513 a ramas pe clona"; exit 1; }
# un tip comun rămas de la o rulare întreruptă (doar cel al probei; dacă e folosit de ceva, FK-ul refuză și rămâne)
$Q -c "$STERGE_TIP" >/dev/null 2>&1 || true
# un id 900513 care NU e al probei = refuz (nu-l atingem)
[ "$($Q -c "SELECT count(*) FROM public.magazie_tipuri_material WHERE id = 900513")" = 0 ] || { log "PICAT: id-ul 900513 exista si nu e tipul probei"; exit 1; }
# fixturile sesiunilor: aceeași fixtură, cu id-urile / codurile / numele deplasate (9003 → 9005 / 9006), ca să nu se blocheze între ele
# (fn_employees_persoana_lock ia lock consultativ pe FIECARE cuvânt al numelui: „PROBA GESTIONAR” → „PROBAG GESTIONARG” / „PROBAH GESTIONARH”)
fix(){ sed -e "s/9003/$1/g" -e "s/P-E3C/P-E3C$2/g" -e "s/proba-e3c-/proba-e3c$2-/g" -e "s/'QEA'/'Q$2A'/g" -e "s/'QEB'/'Q$2B'/g" -e "s/'PROBA E3C /'PROBA E3C$2 /g" \
  -e "s/'PROBA \(GESTIONAR\|APROBATOR\|TEREN\)'/'PROBA$2 \1$2'/g" "$T/20270311a_e3c_fixtura.sql" > "$J/fixtura_$1.sql"; }
fix 9005 G; fix 9006 H
$Q -c "INSERT INTO public.magazie_tipuri_material (id, nume, categorie, cheie, um_implicit, activ) VALUES (900513, 'Robinet concurenta proba', 'armatura', 'robinet', 'buc', true)" >/dev/null || pica "tipul comun"
# o sesiune: fixtura ei + documentul cu robinetul CC-777 + verificare; $3 = ce face după confirmare (sau înaintea ei)
ses(){ local pre=$1 dep=$2 nume=$3 dupa=$4 timeout=$5
cat <<SQL
\\set ON_ERROR_STOP on
SET application_name = 'e3c_conc_$nume';
BEGIN;
$timeout
\\i $J/fixtura_$pre.sql
RESET ROLE; RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION authenticator;
SELECT set_config('request.jwt.claims', '{"sub":"${pre}0000-0000-4000-8000-000000000001","role":"authenticated"}', false) IS NOT NULL AS j;
SET ROLE authenticated;
SELECT set_config('izo.receptie_ctx', '', true) IS NOT NULL AS c1, set_config('izo.registru_tx', '', true) IS NOT NULL AS c2;
SELECT set_config('p.doc', r ->> 'document_id', false) IS NOT NULL AS t FROM public.fn_izo_doc_salveaza(NULL, NULL,
  '{"proiect_id":${pre}00,"depozit_id":$dep,"sablon":"aviz_armaturi","furnizor":"Furnizor Concurenta $nume","nr_document":"CC-$nume","data_document":"2026-12-20"}',
  '[{"nr_crt":1,"tip_material_id":900513,"serie":"CC-777","cantitate":1,"dn":600,"clasa":"ANSI 300","actionare":"hidropneumatica"}]', NULL) r;
SELECT set_config('p.ver', v ->> 'versiune', false) IS NOT NULL AS a, set_config('p.hash', v ->> 'hash', false) IS NOT NULL AS b,
       'VERIF_$nume ' || (v ->> 'ok') || ' ' || jsonb_array_length(v -> 'blocante') FROM public.fn_izo_doc_verifica(current_setting('p.doc')::bigint) v;
SAVEPOINT sp;
SELECT 'START_CONF_$nume ' || clock_timestamp();
SELECT 'CONFIRMAT_$nume ' || jsonb_array_length(c -> 'bucati') FROM public.fn_izo_doc_confirma(current_setting('p.doc')::bigint, current_setting('p.ver')::bigint, current_setting('p.hash')) c;
$dupa
ROLLBACK;
SQL
}
# S1: confirmă și ține tranzacția (până la 120 s); proba o oprește cu pg_cancel_backend după ce S2b e văzut în așteptare → eroare → ROLLBACK
ses 9005 900501 S1 "SELECT 'S1_TINE'; SELECT pg_sleep(120);" "" | psql -X -At -h $H -p $P -U supabase_admin -d postgres > "$J/s1.out" 2>&1 & PS1=$!
for i in $(seq 1 60); do grep -q "S1_TINE" "$J/s1.out" 2>/dev/null && break; sleep 0.5; done
grep -q "CONFIRMAT_S1 1" "$J/s1.out" || pica "S1 nu a confirmat: $(tail -3 "$J/s1.out")"
log "S1 a confirmat CC-777 si tine tranzactia"
# S2a: aceeași serie, alt proiect, lock_timeout 2 s → așteaptă, apoi timeout; după, în aceeași tranzacție: ciorna rămâne, 0 bucăți
ses 9006 900601 S2a "" "SET lock_timeout = '2s';" | sed 's/^SAVEPOINT sp;$/SAVEPOINT sp;/' > "$J/s2a.sql"
python3 -X utf8 -I - "$J/s2a.sql" <<'PY'
import io,sys
p=sys.argv[1]; s=io.open(p,encoding='utf-8').read()
s=s.replace("\\set ON_ERROR_STOP on\n","\\set ON_ERROR_STOP off\n",1)
s=s.replace("ROLLBACK;\n","ROLLBACK TO SAVEPOINT sp;\nRESET ROLE; RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION postgres;\nSELECT 'DUPA_S2a ' || d.stare || ' ' || (SELECT count(*) FROM public.magazie_bucati b WHERE b.aviz_intrare_id = d.id) FROM public.izo_documente_intrare d WHERE d.id = current_setting('p.doc')::bigint;\nROLLBACK;\n",1)
io.open(p,'w',encoding='utf-8').write(s)
PY
T0=$(date +%s); psql -X -At -h $H -p $P -U supabase_admin -d postgres -f "$J/s2a.sql" > "$J/s2a.out" 2>&1; T1=$(date +%s)
grep -q "VERIF_S2a true 0" "$J/s2a.out" || pica "S2a: verificarea (seria lui S1 nu e comisa, deci nevazuta): $(grep VERIF "$J/s2a.out")"
grep -q "START_CONF_S2a" "$J/s2a.out" || pica "S2a s-a blocat INAINTE de confirmare: $(grep -A4 ERROR "$J/s2a.out" | head -6)"
grep -q "lock timeout\|canceling statement due to lock timeout" "$J/s2a.out" || pica "S2a nu a cazut pe lock timeout: $(grep -E 'ERROR|CONFIRMAT' "$J/s2a.out" | head -3)"
grep -q "DUPA_S2a draft 0" "$J/s2a.out" || pica "S2a: scrieri partiale: $(grep DUPA "$J/s2a.out")"
kill -0 $PS1 2>/dev/null || pica "S1 s-a incheiat inainte de S2a (fereastra ratata)"
log "S2a: a asteptat ~$((T1-T0)) s pe seria lui S1, lock timeout, ciorna ramasa, 0 bucati (fara scrieri partiale)"
# S2b: fără timeout → stă în Lock cât S1 e deschisă, apoi trece după ROLLBACK-ul lui S1
ses 9006 900601 S2b "SELECT 'S2b_DUPA ' || count(*) FROM public.magazie_bucati WHERE serie = 'CC-777';" "" | psql -X -At -h $H -p $P -U supabase_admin -d postgres > "$J/s2b.out" 2>&1 & PS2B=$!
ASTEPTA=0; for i in $(seq 1 40); do
  [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = 'e3c_conc_S2b' AND wait_event_type = 'Lock'")" = 1 ] && { ASTEPTA=1; break; }; sleep 0.5; done
[ $ASTEPTA = 1 ] || pica "S2b nu a asteptat pe Lock: $(tail -3 "$J/s2b.out")"
kill -0 $PS1 2>/dev/null || pica "S1 s-a incheiat inainte ca S2b sa astepte (proba nu a prins fereastra)"
log "S2b asteapta pe Lock cat S1 e deschisa"
[ "$($QS -c "SELECT count(pg_cancel_backend(pid)) FROM pg_stat_activity WHERE application_name = 'e3c_conc_S1'")" = 1 ] || pica "S1 nu a putut fi oprit"
wait $PS1; grep -q "canceling statement due to user request" "$J/s1.out" || pica "S1: $(tail -2 "$J/s1.out")"
log "S1: oprit (eroare) -> ROLLBACK la inchiderea sesiunii"
wait $PS2B
grep -q "CONFIRMAT_S2b 1" "$J/s2b.out" || pica "S2b nu a confirmat dupa ROLLBACK-ul lui S1: $(grep -E 'ERROR|CONFIRMAT' "$J/s2b.out" | head -3)"
grep -q "S2b_DUPA 1" "$J/s2b.out" || pica "S2b: numarul bucatilor CC-777 in tranzactia lui: $(grep S2b_DUPA "$J/s2b.out")"
log "S2b: dupa ROLLBACK-ul lui S1 a confirmat, exact 1 bucata CC-777; ROLLBACK"
[ "$($Q -c "SELECT count(*) FROM public.magazie_bucati WHERE serie = 'CC-777'")" = 0 ] || pica "bucati CC-777 ramase"
[ "$($Q -c "SELECT count(*) FROM public.izo_documente_intrare WHERE nr_document LIKE 'CC-S%'")" = 0 ] || pica "documente de proba ramase"
[ "$($Q -c "$STERGE_TIP RETURNING id")" = 900513 ] || pica "stergerea tipului comun"
log "CONCURENTA VERDE (0 bucati CC-777, 0 documente de proba, tipul comun sters)"
