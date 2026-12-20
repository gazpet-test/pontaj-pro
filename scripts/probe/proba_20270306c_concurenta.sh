#!/usr/bin/env bash
# Proba de CONCURENȚĂ 20270306c (import EvoGPS ↔ legarea unui tracker), DOAR pe clona locală (system_id verificat), cu 20270306a și 20270306c
# DEJA aplicate prin runner. NERULATĂ de autor (fără psql pe contul de dezvoltare): o rulează coordonatoarea pe clonă.
# Date inventate: activele 900971–900972 („PROBA-EVO-…”), trackerele „PROBA-EVO-T1” / „PROBA-EVO-T2” / „PROBA-EVO-T3”; identitatea = un cont
# owner citit din clonă (nu se creează conturi). NICIODATĂ pe producție. Sesiuni reale ținute de pg_sleep, bariere pe pg_stat_activity, wait pe PID.
# (a) importul (service_role) ține jurnalul primirilor (ROW EXCLUSIVE, tranzacție deschisă, ziua T1 parcată „de legat”); legarea T1 (owner)
#     pornește → TREBUIE să aștepte un lock → după COMMIT-ul importului reia ziua: primirea „legat”, rândul pe activul 900971.
# (b) legarea T2 ține jurnalul (SHARE ROW EXCLUSIVE, tranzacție deschisă); importul T2 + T3 pornește → TREBUIE să aștepte → după COMMIT vede
#     legătura: T2 scris direct pe 900972 („legat”), T3 „de legat”; nimic din T2 „de legat”; fără deadlock (ambele ies 0).
# (c) (r1 P1-4) legarea T5 ține jurnalul; un UPDATE direct pe rândul legat al lui T1 (rândul blocat ÎNAINTEA trigger-ului) ia jurnalul NOWAIT
#     → eroare 55P03 imediată (sub 3 s), nu deadlock; legarea iese 0.
# (d) (r1 P1-3) două importuri (upsert) ale ACELEIAȘI zile pentru T1, cu conținut diferit: al doilea așteaptă lock-ul pe jurnal (importurile
#     EvoGPS se execută una câte una) → la
#     final o singură primire curentă („legat”, conținutul celui de-al doilea), cealaltă „inlocuita”; telemetria = același conținut.
# (e) (r3 P1-1) sesiunea U blochează rândul lui T1 (FOR UPDATE), apoi un upsert al aceleiași zile ia lock-ul pe jurnal și așteaptă rândul;
#     U face UPDATE-ul → poarta ia jurnalul FĂRĂ așteptare (NOWAIT) → U pică imediat (55P03), upsert-ul trece; fără deadlock.
# (f) (r4 P1) două importuri cu DOUĂ trackere nelegate, aceeași zi, în ordine inversă (A,B și B,A): al doilea așteaptă primul în întregime
#     (lock pe jurnal la primul rând), ambele ies 0, fără deadlock; fiecare zi are o singură primire curentă.
# La final: curățenie (legăturile, primirile, trackerele și telemetria probei, activele probei); jurnalul în <dir_jurnal>.
# Utilizare: scripts/probe/proba_20270306c_concurenta.sh <dir_jurnal>  (din rădăcina repo-ului; clona = 127.0.0.1:5434; psql în PATH)
set -u
J=${1:?dir jurnal}; mkdir -p "$J"; LOG="$J/proba_20270306c_concurenta.log"; : > "$LOG"
unset PGPASSWORD; export PGCLIENTENCODING=UTF8
SIST=7707778163907470425; H=127.0.0.1; P=5434
Q="psql -X -q -At -v ON_ERROR_STOP=1 -h $H -p $P -U postgres -d postgres"
log(){ echo "[$(date +%H:%M:%S.%N | cut -c1-12)] $*" | tee -a "$LOG"; }
esec=0; verif(){ if [ "$1" = "$2" ]; then log "OK  $3 ($1)"; else log "NU  $3 (găsit «$1», așteptat «$2»)"; esec=1; fi; }

[ "$($Q -c 'SELECT system_identifier FROM pg_control_system()')" = "$SIST" ] || { log "NU e clona (system_identifier) — oprit"; exit 2; }
[ "$($Q -c "SELECT (to_regclass('public.logistica_evogps_primiri') IS NOT NULL AND to_regprocedure('public.fn_evogps_legatura_adauga(uuid,text,integer,date,date,text)') IS NOT NULL)::int")" = 1 ] \
  || { log "20270306c nu e aplicată pe clonă — oprit"; exit 2; }
OWNER=$($Q -c "SELECT id FROM public.profiles WHERE is_owner IS TRUE ORDER BY id LIMIT 1")
[ -n "$OWNER" ] || { log "niciun cont owner pe clonă — oprit"; exit 2; }

curata(){ $Q >>"$LOG" 2>&1 <<'SQL'
BEGIN;
LOCK TABLE public.logistica_evogps_primiri IN SHARE ROW EXCLUSIVE MODE;
DELETE FROM public.logistica_telemetrie_zilnica WHERE asset_id BETWEEN 900971 AND 900973 OR (sursa = 'evogps' AND raw_data ->> 'evogps_name' LIKE 'PROBA-EVO-%');
DELETE FROM public.logistica_evogps_primiri p USING public.logistica_evogps_trackere k WHERE k.id = p.tracker_id AND k.nume LIKE 'PROBA-EVO-%';
DELETE FROM public.logistica_evogps_legaturi l USING public.logistica_evogps_trackere k WHERE k.id = l.tracker_id AND k.nume LIKE 'PROBA-EVO-%';
DELETE FROM public.logistica_evogps_trackere WHERE nume LIKE 'PROBA-EVO-%';
DELETE FROM public.logistica_active WHERE id BETWEEN 900971 AND 900973;
COMMIT;
SQL
}
curata
$Q >>"$LOG" 2>&1 <<'SQL' || { log "fixture eșuat"; exit 2; }
INSERT INTO public.logistica_active (id, marca, model) VALUES (900971, 'PROBA-EVO', 'A'), (900972, 'PROBA-EVO', 'B'), (900973, 'PROBA-EVO', 'C');
SQL
rand(){ echo "INSERT INTO public.logistica_telemetrie_zilnica (asset_id, data, total_km_zi, sursa, raw_data) VALUES (NULL, (now() AT TIME ZONE 'Europe/Bucharest')::date - 1, $2, 'evogps', jsonb_build_object('evogps_name', '$1'));"; }
leaga(){ echo "SELECT public.fn_evogps_legatura_adauga(gen_random_uuid(), '$1', $2, (now() AT TIME ZONE 'Europe/Bucharest')::date - 5, NULL, 'proba concurenta');"; }
asteapta_app(){ # $1 = application_name, $2 = condiția (SQL) pe pg_stat_activity; max 15 s
  for _ in $(seq 1 150); do [ "$($Q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = '$1' AND $2")" -ge 1 ] && return 0; sleep 0.1; done; return 1; }

# (a) importul ține jurnalul, legarea așteaptă
log "(a) import T1 (ține tranzacția) ↔ legare T1"
PGAPPNAME=proba_evo_a1 $Q >>"$LOG" 2>&1 <<SQL &
BEGIN; SET LOCAL ROLE service_role; $(rand PROBA-EVO-T1 11) SELECT pg_sleep(4); COMMIT;
SQL
A1=$!
asteapta_app proba_evo_a1 "query LIKE '%pg_sleep%'" || { log "NU  importul nu a ajuns la pg_sleep"; esec=1; }
PGAPPNAME=proba_evo_a2 $Q >>"$LOG" 2>&1 <<SQL &
BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '$OWNER', true); $(leaga PROBA-EVO-T1 900971) COMMIT;
SQL
A2=$!
if asteapta_app proba_evo_a2 "wait_event_type = 'Lock'"; then log "OK  legarea a așteptat lock-ul pe jurnal (importul încă deschis)"; else log "NU  legarea NU a așteptat"; esec=1; fi
wait $A1; e1=$?; wait $A2; e2=$?
verif "$e1/$e2" "0/0" "(a) ambele sesiuni au ieșit fără eroare"
verif "$($Q -c "SELECT string_agg(p.stare, ',') FROM public.logistica_evogps_primiri p JOIN public.logistica_evogps_trackere k ON k.id = p.tracker_id WHERE k.nume = 'PROBA-EVO-T1'")" "legat" "(a) ziua parcată de import a fost reluată de legare"
verif "$($Q -c "SELECT count(*) FROM public.logistica_telemetrie_zilnica WHERE asset_id = 900971 AND sursa = 'evogps'")" "1" "(a) rândul e pe activul legăturii"

# (b) legarea ține jurnalul, importul așteaptă și vede legătura
log "(b) legare T2 (ține tranzacția) ↔ import T2 + T3"
PGAPPNAME=proba_evo_b1 $Q >>"$LOG" 2>&1 <<SQL &
BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '$OWNER', true); $(leaga PROBA-EVO-T2 900972) SELECT pg_sleep(4); COMMIT;
SQL
B1=$!
asteapta_app proba_evo_b1 "query LIKE '%pg_sleep%'" || { log "NU  legarea nu a ajuns la pg_sleep"; esec=1; }
PGAPPNAME=proba_evo_b2 $Q >>"$LOG" 2>&1 <<SQL &
BEGIN; SET LOCAL ROLE service_role;
INSERT INTO public.logistica_telemetrie_zilnica (asset_id, data, total_km_zi, sursa, raw_data) VALUES
  (NULL, (now() AT TIME ZONE 'Europe/Bucharest')::date - 1, 22, 'evogps', jsonb_build_object('evogps_name', 'PROBA-EVO-T2')),
  (NULL, (now() AT TIME ZONE 'Europe/Bucharest')::date - 1, 33, 'evogps', jsonb_build_object('evogps_name', 'PROBA-EVO-T3'));
COMMIT;
SQL
B2=$!
if asteapta_app proba_evo_b2 "wait_event_type = 'Lock'"; then log "OK  importul a așteptat lock-ul pe jurnal (legarea încă deschisă)"; else log "NU  importul NU a așteptat"; esec=1; fi
wait $B1; f1=$?; wait $B2; f2=$?
verif "$f1/$f2" "0/0" "(b) ambele sesiuni au ieșit fără eroare (fără deadlock)"
verif "$($Q -c "SELECT string_agg(k.nume || '=' || p.stare, ',' ORDER BY k.nume) FROM public.logistica_evogps_primiri p JOIN public.logistica_evogps_trackere k ON k.id = p.tracker_id WHERE k.nume IN ('PROBA-EVO-T2', 'PROBA-EVO-T3')")" \
  "PROBA-EVO-T2=legat,PROBA-EVO-T3=de_legat" "(b) importul a văzut legătura făcută înaintea lui: T2 legat, T3 de legat"
verif "$($Q -c "SELECT count(*) FROM public.logistica_telemetrie_zilnica WHERE asset_id = 900972 AND sursa = 'evogps'")" "1" "(b) rândul T2 e pe activul legăturii"

# (c) UPDATE direct vs legare în curs: NOWAIT
log "(c) legare T5 (ține tranzacția) ↔ UPDATE direct pe rândul lui T1"
PGAPPNAME=proba_evo_c1 $Q >>"$LOG" 2>&1 <<SQL &
BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '$OWNER', true); $(leaga PROBA-EVO-T5 900973) SELECT pg_sleep(4); COMMIT;
SQL
C1=$!
asteapta_app proba_evo_c1 "query LIKE '%pg_sleep%'" || { log "NU  legarea nu a ajuns la pg_sleep"; esec=1; }
t0=$(date +%s)
PGAPPNAME=proba_evo_c2 $Q >"$J/c2.out" 2>&1 <<SQL
BEGIN; SET LOCAL ROLE service_role; UPDATE public.logistica_telemetrie_zilnica SET total_km_zi = 12 WHERE asset_id = 900971 AND sursa = 'evogps'; COMMIT;
SQL
c2=$?; t1=$(date +%s); cat "$J/c2.out" >> "$LOG"
verif "$([ $c2 -ne 0 ] && grep -q -e '55P03' -e 'could not obtain lock' "$J/c2.out" && [ $((t1 - t0)) -lt 3 ] && echo nowait || echo altceva)" "nowait" "(c) UPDATE-ul direct pică imediat (55P03), fără deadlock"
wait $C1; verif "$?" "0" "(c) legarea a ieșit fără eroare"

# (d) două importuri ale aceleiași zile
log "(d) două upsert-uri T1 / aceeași zi, conținut diferit"
ups(){ echo "INSERT INTO public.logistica_telemetrie_zilnica (asset_id, data, total_km_zi, sursa, raw_data) VALUES (NULL, (now() AT TIME ZONE 'Europe/Bucharest')::date - 2, $1, 'evogps', jsonb_build_object('evogps_name', 'PROBA-EVO-T1')) ON CONFLICT (asset_id, data, sursa) DO UPDATE SET total_km_zi = EXCLUDED.total_km_zi, raw_data = EXCLUDED.raw_data;"; }
PGAPPNAME=proba_evo_d1 $Q >>"$LOG" 2>&1 <<SQL &
BEGIN; SET LOCAL ROLE service_role; $(ups 41) SELECT pg_sleep(3); COMMIT;
SQL
D1=$!
asteapta_app proba_evo_d1 "query LIKE '%pg_sleep%'" || { log "NU  primul import nu a ajuns la pg_sleep"; esec=1; }
PGAPPNAME=proba_evo_d2 $Q >>"$LOG" 2>&1 <<SQL &
BEGIN; SET LOCAL ROLE service_role; $(ups 42) COMMIT;
SQL
D2=$!
if asteapta_app proba_evo_d2 "wait_event_type = 'Lock'"; then log "OK  al doilea import a așteptat (lock pe jurnal)"; else log "NU  al doilea import NU a așteptat"; esec=1; fi
wait $D1; d1=$?; wait $D2; d2=$?
verif "$d1/$d2" "0/0" "(d) ambele importuri au ieșit fără eroare"
verif "$($Q -c "SELECT string_agg(p.stare || '=' || ((p.randul ->> 'total_km_zi')::numeric)::int, ',' ORDER BY p.stare) FROM public.logistica_evogps_primiri p JOIN public.logistica_evogps_trackere k ON k.id = p.tracker_id WHERE k.nume = 'PROBA-EVO-T1' AND p.data = (now() AT TIME ZONE 'Europe/Bucharest')::date - 2")" \
  "inlocuita=41,legat=42" "(d) o singură versiune curentă a zilei (a doua), prima înlocuită"
verif "$($Q -c "SELECT total_km_zi::int FROM public.logistica_telemetrie_zilnica WHERE asset_id = 900971 AND sursa = 'evogps' AND data = (now() AT TIME ZONE 'Europe/Bucharest')::date - 2")" "42" "(d) telemetria = versiunea curentă din jurnal"

# (e) UPDATE direct cu rândul blocat înainte ↔ upsert al aceleiași zile: advisory fără așteptare
log "(e) rând T1 blocat + upsert concurent al aceleiași zile ↔ UPDATE direct"
RID=$($Q -c "SELECT id FROM public.logistica_telemetrie_zilnica WHERE asset_id = 900971 AND sursa = 'evogps' AND data = (now() AT TIME ZONE 'Europe/Bucharest')::date - 2")
PGAPPNAME=proba_evo_e1 $Q >"$J/e1.out" 2>&1 <<SQL &
BEGIN; SET LOCAL ROLE service_role;
SELECT id FROM public.logistica_telemetrie_zilnica WHERE id = $RID FOR UPDATE;
SELECT pg_sleep(2);
UPDATE public.logistica_telemetrie_zilnica SET total_km_zi = 43 WHERE id = $RID;
COMMIT;
SQL
E1=$!
asteapta_app proba_evo_e1 "query LIKE '%pg_sleep%'" || { log "NU  sesiunea U nu a ajuns la pg_sleep"; esec=1; }
PGAPPNAME=proba_evo_e2 $Q >>"$LOG" 2>&1 <<SQL &
BEGIN; SET LOCAL ROLE service_role; $(ups 44) COMMIT;
SQL
E2=$!
if asteapta_app proba_evo_e2 "wait_event_type = 'Lock'"; then log "OK  upsert-ul așteaptă rândul blocat de U (are deja lock-ul pe jurnal)"; else log "NU  upsert-ul NU a așteptat"; esec=1; fi
wait $E1; e1=$?; cat "$J/e1.out" >> "$LOG"; wait $E2; e2=$?
verif "$([ $e1 -ne 0 ] && grep -q -e '55P03' -e 'could not obtain lock' "$J/e1.out" && echo ocupat || echo altceva)/$e2" "ocupat/0" "(e) UPDATE-ul pică imediat (55P03), upsert-ul trece; fără deadlock"
verif "$($Q -c "SELECT total_km_zi::int FROM public.logistica_telemetrie_zilnica WHERE id = $RID")" "44" "(e) telemetria = upsert-ul"

# (f) două loturi cu aceleași zile în ordine inversă
log "(f) import A,B ↔ import B,A (trackere nelegate, aceeași zi)"
lot(){ echo "INSERT INTO public.logistica_telemetrie_zilnica (asset_id, data, total_km_zi, sursa, raw_data) VALUES (NULL, (now() AT TIME ZONE 'Europe/Bucharest')::date - 3, $2, 'evogps', jsonb_build_object('evogps_name', '$1'));"; }
PGAPPNAME=proba_evo_f1 $Q >>"$LOG" 2>&1 <<SQL &
BEGIN; SET LOCAL ROLE service_role; $(lot PROBA-EVO-FA 1) SELECT pg_sleep(2); $(lot PROBA-EVO-FB 2) COMMIT;
SQL
F1=$!
asteapta_app proba_evo_f1 "query LIKE '%pg_sleep%'" || { log "NU  primul lot nu a ajuns la pg_sleep"; esec=1; }
PGAPPNAME=proba_evo_f2 $Q >>"$LOG" 2>&1 <<SQL &
BEGIN; SET LOCAL ROLE service_role; $(lot PROBA-EVO-FB 3) $(lot PROBA-EVO-FA 4) COMMIT;
SQL
F2=$!
if asteapta_app proba_evo_f2 "wait_event_type = 'Lock'"; then log "OK  al doilea lot așteaptă primul (lock pe jurnal)"; else log "NU  al doilea lot NU a așteptat"; esec=1; fi
wait $F1; f1=$?; wait $F2; f2=$?
verif "$f1/$f2" "0/0" "(f) ambele loturi au ieșit fără eroare (fără deadlock)"
verif "$($Q -c "SELECT string_agg(k.nume || '=' || p.stare || ':' || ((p.randul ->> 'total_km_zi')::numeric)::int, ',' ORDER BY k.nume, p.stare) FROM public.logistica_evogps_primiri p JOIN public.logistica_evogps_trackere k ON k.id = p.tracker_id WHERE k.nume IN ('PROBA-EVO-FA', 'PROBA-EVO-FB')")" \
  "PROBA-EVO-FA=de_legat:4,PROBA-EVO-FA=inlocuita:1,PROBA-EVO-FB=de_legat:3,PROBA-EVO-FB=inlocuita:2" "(f) câte o singură versiune curentă pe zi (a lotului al doilea)"

curata
verif "$($Q -c "SELECT count(*) FROM public.logistica_evogps_trackere WHERE nume LIKE 'PROBA-EVO-%'")/$($Q -c 'SELECT count(*) FROM public.logistica_active WHERE id BETWEEN 900971 AND 900973')" "0/0" "curățenie"
log "$([ $esec = 0 ] && echo 'PROBA OK' || echo 'PROBA ESEC')"
exit $esec
