#!/usr/bin/env bash
# Proba #1421 / migrarea 20270308a (varianta B; fosta 20270228a) - DOAR pe clona locala 127.0.0.1:5434 SAU pe clusterul efemer al probei locale
# (scripts/probe/proba_20270308a_pg17_local.sh exporta PROBA_PORT + PROBA_SISTEM = system_identifier-ul clusterului creat de ea). Orice alta
# tinta e refuzata (system_identifier verificat). Fixture comis, cu FK-urile reale, sters la final.
# Bariere deterministe: o sesiune asteapta "poarta" (rand in proba_1421.poarta); controlorul o deschide abia dupa ce vede in pg_stat_activity
# ca cealalta sesiune ASTEAPTA un lock. Verificari automate: orice diferenta = RAISE / exit != 0. Ultima linie: PROBA_OK sau PROBA_ESEC.
set -u
HOST=127.0.0.1; PORT="${PROBA_PORT:-5434}"; SISTEM="${PROBA_SISTEM:-7707778163907470425}"
PSQL_EXE="${PROBA_PSQL:-/c/Users/Public/pgsql/bin/psql.exe}"
# psql.exe pe Windows scrie CRLF: \r se scoate aici, altfel comparatiile "= 1" pica; codul de iesire = al lui psql
psql_() { "$PSQL_EXE" -X -q -At -v ON_ERROR_STOP=1 -h "$HOST" -p "$PORT" -U postgres -d postgres "$@" | tr -d '\r'; return "${PIPESTATUS[0]}"; }
PSQL=psql_
LOG=$(mktemp -d)
esec() { echo "ESEC: $*"; curata >/dev/null 2>&1; echo PROBA_ESEC; exit 1; }
q() { $PSQL -c "$1" || esec "SQL: $1"; }
[ "$($PSQL -c 'select system_identifier from pg_control_system()' | tr -d '\r')" = "$SISTEM" ] || { echo "REFUZ: nu e clona / clusterul probei"; exit 2; }
MOD=${1:?"mod: nou | vechi"}   # nou = varianta B aplicata (antete = real); vechi = triggerul de azi (bug-ul trebuie sa apara)
[ "$MOD" = nou ] || [ "$MOD" = vechi ] || { echo "mod: nou | vechi"; exit 2; }

curata() {
  $PSQL -c "DELETE FROM executie_tevi WHERE pachet_id IN (SELECT id FROM executie_pachete_lansare WHERE proiect_id=900001);
            DELETE FROM executie_pachete_lansare WHERE proiect_id=900001; DELETE FROM executie_tronsoane WHERE id=900001;
            DELETE FROM executie_proiecte WHERE id=900001; DROP SCHEMA IF EXISTS proba_1421 CASCADE;"
}
pregateste() {
  curata >/dev/null
  q "CREATE SCHEMA proba_1421; CREATE TABLE proba_1421.poarta(k text primary key);
     INSERT INTO executie_proiecte(id,nume,cod_intern) VALUES (900001,'proba 1421','P1421');
     INSERT INTO executie_tronsoane(id,proiect_id,cod) VALUES (900001,900001,'T1421');
     INSERT INTO executie_pachete_lansare(id,proiect_id,tronson_id) VALUES (900001,900001,900001),(900002,900001,900001),(900003,900001,900001);
     INSERT INTO executie_tevi(id,pachet_id,poz_in_pachet,tip_rand,lungime_m,sudura_sant_pending) VALUES
       (900101,900001,1,'teava',12,true),(900102,900001,2,'teava',11.5,false),(900103,900001,3,'separator',NULL,false),
       (900201,900002,1,'teava',10,false),(900202,900002,2,'curba',3.25,true),
       (900301,900003,1,'teava',9,false);"
}
# antet = real pentru toate pachetele probei, altfel RAISE (mesajul arata diferenta)
verifica() {
  q "DO \$v\$ DECLARE r record; BEGIN
       FOR r IN SELECT p.id, p.nr_tevi, p.total_lungime_m, p.nr_pending_sant,
                  (SELECT count(*) FROM executie_tevi x WHERE x.pachet_id=p.id AND x.tip_rand<>'separator') rn,
                  (SELECT coalesce(sum(lungime_m),0) FROM executie_tevi x WHERE x.pachet_id=p.id) rm,
                  (SELECT count(*) FROM executie_tevi x WHERE x.pachet_id=p.id AND x.sudura_sant_pending) rp
                FROM executie_pachete_lansare p WHERE p.proiect_id=900001 ORDER BY p.id LOOP
         IF (r.nr_tevi, r.total_lungime_m, r.nr_pending_sant) IS DISTINCT FROM (r.rn::int, r.rm, r.rp::int) THEN
           RAISE EXCEPTION 'ANTET_GRESIT pachet % : antet %/%/% real %/%/%', r.id, r.nr_tevi, r.total_lungime_m, r.nr_pending_sant, r.rn, r.rm, r.rp;
         END IF; END LOOP; END \$v\$;"
}
# antetele = valorile SCRISE DE MANA (id:nr_tevi:total_lungime_m:nr_pending_sant), independent de formula (review r2 P2)
exact() {
  local v; v="$($PSQL -c "SELECT string_agg(id || ':' || nr_tevi || ':' || total_lungime_m || ':' || nr_pending_sant, ' ' ORDER BY id) FROM executie_pachete_lansare WHERE proiect_id=900001")"
  [ "$v" = "$1" ] || esec "ANTET_DIFERIT de valorile scrise de mana: $v (asteptat $1)"
}
asteapta_lock() { # $1 = application_name care trebuie sa astepte un lock (max 20 s)
  for i in $(seq 1 200); do
    [ "$($PSQL -c "select count(*) from pg_stat_activity where application_name='$1' and wait_event_type='Lock'")" = "1" ] && return 0
    sleep 0.1; done; esec "$1 nu a ajuns sa astepte un lock"
}
poarta_sql() { echo "DO \$g\$ BEGIN WHILE NOT EXISTS (SELECT 1 FROM proba_1421.poarta WHERE k='$1') LOOP PERFORM pg_sleep(0.05); END LOOP; END \$g\$;"; }
asteapta_poarta() { # $1 = application_name care sta la poarta (pg_sleep)
  for i in $(seq 1 200); do
    [ "$($PSQL -c "select count(*) from pg_stat_activity where application_name='$1' and wait_event='PgSleep'")" = "1" ] && return 0
    sleep 0.1; done; esec "$1 nu a ajuns la poarta"
}
sesiune() { # $1 nume, $2 sql ; ruleaza in fundal, rc in $LOG/$1.rc, iesirea in $LOG/$1.out
  ( export PGAPPNAME="$1"; $PSQL -c "$2" >"$LOG/$1.out" 2>&1; echo $? >"$LOG/$1.rc" ) &
}
rc() { wait; cat "$LOG/$1.rc"; }
# modul vechi = INFORMATIV: spune daca triggerul de azi lasa un antet gresit in scenariu (X_BUG_REPRODUS) sau nu (X_FARA_BUG). Pe o baza
# cu triggerele vecine (recalcularea km rescrie randuri ale pachetului) triggerul pe rand de azi se poate re-declansa cu o fotografie noua
# si ascunde bug-ul; ce trebuie sa se reproduca decide apelantul (proba locala: T1, I, M, B).
vechi_rezultat() { if ( verifica ) >/dev/null 2>&1; then echo "${1}_FARA_BUG (functia veche: antete = real in acest scenariu)"; else echo "${1}_BUG_REPRODUS (asteptat cu functia veche)"; fi; }

echo "== T1: o sesiune (insert, mutare, stergere, bloc, coloana irelevanta, instructiune pe 3 pachete)"
pregateste; verifica; exact "900001:2:23.50:1 900002:2:13.25:1 900003:1:9.00:0"
q "UPDATE executie_tevi SET pachet_id=900002, poz_in_pachet=3 WHERE id=900101"
if [ "$MOD" = vechi ]; then vechi_rezultat T1; else
verifica; exact "900001:1:11.50:0 900002:3:25.25:2 900003:1:9.00:0"
q "DELETE FROM executie_tevi WHERE id=900102"; verifica; exact "900001:0:0.00:0 900002:3:25.25:2 900003:1:9.00:0"
q "UPDATE executie_tevi SET pachet_id=900003, poz_in_pachet=poz_in_pachet+10 WHERE pachet_id=900002"; verifica; exact "900001:0:0.00:0 900002:0:0.00:0 900003:4:34.25:2"
q "UPDATE executie_tevi SET lungime_m=lungime_m+1, sudura_sant_pending=NOT sudura_sant_pending WHERE id IN (900103,900301,900202)"; verifica; exact "900001:0:0.00:1 900002:0:0.00:0 900003:4:36.25:2"
q "UPDATE executie_tevi SET tip_rand='separator' WHERE id=900301"; verifica; exact "900001:0:0.00:1 900002:0:0.00:0 900003:3:36.25:2"
q "INSERT INTO executie_tevi(id,pachet_id,poz_in_pachet,tip_rand,lungime_m) VALUES (900104,900001,4,'teava',1),(900203,900002,1,'teava',2),(900302,900003,50,'teava',3)"; verifica; exact "900001:1:1.00:1 900002:1:2.00:0 900003:4:39.25:2"
q "DELETE FROM executie_tevi WHERE id IN (900104,900203,900302)"; verifica; exact "900001:0:0.00:1 900002:0:0.00:0 900003:3:36.25:2"
echo "T1_OK"; fi

echo "== I: UPDATE care schimba id-ul tevii (imagini OLD/NEW fara pereche)"
pregateste
q "UPDATE executie_tevi SET id=900199, pachet_id=900003, poz_in_pachet=60, lungime_m=20 WHERE id=900102"
if [ "$MOD" = nou ]; then verifica; exact "900001:1:12.00:1 900002:2:13.25:1 900003:2:29.00:0"
  q "UPDATE executie_tevi SET id=id+50, lungime_m=lungime_m+1 WHERE pachet_id=900002"; verifica; exact "900001:1:12.00:1 900002:2:15.25:1 900003:2:29.00:0"
  q "UPDATE executie_tevi SET id=900198, lungime_m=4 WHERE id=900301"; verifica; exact "900001:1:12.00:1 900002:2:15.25:1 900003:2:24.00:0"; echo "I_OK"
else vechi_rezultat I; fi

echo "== S: doua sesiuni insereaza in pachetul A; S1 tine antetul (poarta), S2 asteapta un lock, apoi S1 comite"
pregateste
sesiune s1 "BEGIN; INSERT INTO executie_tevi(id,pachet_id,poz_in_pachet,tip_rand,lungime_m) VALUES (900104,900001,4,'teava',5); $(poarta_sql s); COMMIT;"
asteapta_poarta s1
sesiune s2 "BEGIN; INSERT INTO executie_tevi(id,pachet_id,poz_in_pachet,tip_rand,lungime_m) VALUES (900105,900001,5,'teava',7); COMMIT;"
asteapta_lock s2
q "INSERT INTO proba_1421.poarta VALUES ('s')"
wait; [ "$(cat $LOG/s1.rc)$(cat $LOG/s2.rc)" = "00" ] || esec "S: rc $(cat $LOG/s1.rc)/$(cat $LOG/s2.rc) $(cat $LOG/s2.out)"
if [ "$MOD" = nou ]; then verifica; echo "S_OK"; else vechi_rezultat S; fi

echo "== M: mutari opuse simultane (S1 A->B tine antetele la poarta, S2 B->A asteapta), fara deadlock"
pregateste
sesiune s1 "BEGIN; UPDATE executie_tevi SET pachet_id=900002, poz_in_pachet=9 WHERE id=900101; $(poarta_sql m); COMMIT;"
asteapta_poarta s1
sesiune s2 "BEGIN; UPDATE executie_tevi SET pachet_id=900001, poz_in_pachet=9 WHERE id=900201; COMMIT;"
if [ "$MOD" = nou ]; then asteapta_lock s2; else for i in $(seq 1 200); do [ -s "$LOG/s2.rc" ] && break; sleep 0.1; done; fi
q "INSERT INTO proba_1421.poarta VALUES ('m')"
wait; [ "$(cat $LOG/s1.rc)$(cat $LOG/s2.rc)" = "00" ] || esec "M: rc $(cat $LOG/s1.rc)/$(cat $LOG/s2.rc) $(cat $LOG/s2.out)"
if [ "$MOD" = nou ]; then verifica; echo "M_OK"; else vechi_rezultat M; fi

echo "== B: o instructiune pe tevi DISTINCTE din A si B in fiecare sesiune (S1 tine antetele la poarta), fara deadlock"
pregateste
sesiune s1 "BEGIN; UPDATE executie_tevi SET lungime_m=lungime_m+1 WHERE id IN (900201,900101); $(poarta_sql b); COMMIT;"
asteapta_poarta s1
sesiune s2 "BEGIN; UPDATE executie_tevi SET lungime_m=lungime_m+2 WHERE id IN (900102,900202); COMMIT;"
asteapta_lock s2
q "INSERT INTO proba_1421.poarta VALUES ('b')"
wait; [ "$(cat $LOG/s1.rc)$(cat $LOG/s2.rc)" = "00" ] || esec "B: rc $(cat $LOG/s1.rc)/$(cat $LOG/s2.rc) $(cat $LOG/s2.out)"
if [ "$MOD" = nou ]; then verifica; echo "B_OK"; else vechi_rezultat B; fi

echo "== K: doua sesiuni tin KEY SHARE pe antetul A (lock-ul verificarii FK), apoi insereaza simultan in A"
pregateste
sesiune s1 "BEGIN; SELECT 1 FROM executie_pachete_lansare WHERE id=900001 FOR KEY SHARE; $(poarta_sql k); INSERT INTO executie_tevi(id,pachet_id,poz_in_pachet,tip_rand,lungime_m) VALUES (900104,900001,4,'teava',5); COMMIT;"
sesiune s2 "BEGIN; SELECT 1 FROM executie_pachete_lansare WHERE id=900001 FOR KEY SHARE; $(poarta_sql k); INSERT INTO executie_tevi(id,pachet_id,poz_in_pachet,tip_rand,lungime_m) VALUES (900105,900001,5,'teava',7); COMMIT;"
asteapta_poarta s1; asteapta_poarta s2
q "INSERT INTO proba_1421.poarta VALUES ('k')"
wait; [ "$(cat $LOG/s1.rc)$(cat $LOG/s2.rc)" = "00" ] || esec "K: rc $(cat $LOG/s1.rc)/$(cat $LOG/s2.rc) $(cat $LOG/s1.out $LOG/s2.out)"
if [ "$MOD" = nou ]; then verifica; echo "K_OK"; else ( verifica ) >/dev/null 2>&1 && echo "K_OK (fara deadlock si cu functia veche)" || echo "K_BUG_REPRODUS (antet gresit cu functia veche, fara deadlock)"; fi

echo "== X: limita declarata - doua tranzactii cu DOUA instructiuni pe tevi DISTINCTE, in ordine opusa (A apoi B / B apoi A)"
pregateste
sesiune s1 "BEGIN; UPDATE executie_tevi SET lungime_m=13 WHERE id=900101; $(poarta_sql x1); UPDATE executie_tevi SET lungime_m=14 WHERE id=900201; COMMIT;"
asteapta_poarta s1
sesiune s2 "BEGIN; UPDATE executie_tevi SET lungime_m=15 WHERE id=900202; $(poarta_sql x2); UPDATE executie_tevi SET lungime_m=16 WHERE id=900102; COMMIT;"
asteapta_poarta s2
q "INSERT INTO proba_1421.poarta VALUES ('x1'),('x2')"
wait
R="$(cat $LOG/s1.rc)$(cat $LOG/s2.rc)"
case "$R" in
  01|10) grep -h "deadlock detected" $LOG/s1.out $LOG/s2.out >/dev/null || esec "X: o sesiune a picat, dar nu cu deadlock: $(cat $LOG/s1.out $LOG/s2.out)"
         verifica; echo "X_DEADLOCK_DETECTAT (o tranzactie anulata integral, antete = real)";;
  00)    verifica; echo "X_FARA_DEADLOCK";;
  *)     esec "X: rc $R $(cat $LOG/s1.out $LOG/s2.out)";;
esac

curata >/dev/null || esec "curatare"
[ "$($PSQL -c "select count(*) from executie_pachete_lansare where proiect_id=900001")" = "0" ] || esec "fixture ramas"
echo PROBA_OK
