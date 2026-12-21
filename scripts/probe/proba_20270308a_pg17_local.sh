# Proba LOCALA a migrarii 20270308a (PR #1421, totalurile antetului si pentru pachetul vechi) pe un PostgreSQL 17 REAL si EFEMER:
# cluster nou intr-un dosar temporar din worktree (.tmp/pr1421.*), doar 127.0.0.1, port dedicat, auth trust, fara nicio baza externa,
# fara credentiale. NU inlocuieste proba pe clona (amprenta globala L15, portile reale, datele reale) - o pregateste.
# Ce face (asteptarile scrise de mana; orice abatere = NU, cod 1):
#   0. scheletul supabase/tests/20270308a_executie_totaluri_pachet_vechi_schelet.sql: functia de azi OCTET CU OCTET (md5 b49f7c1c…),
#      triggerul pe rand, triggere vecine, portile Izometrie simulate (verzi la pornire);
#   1. proba de comportament (scripts/probe/proba_20270308a_totaluri_pachet.sh) pe triggerul de AZI: bug-ul se reproduce (T1, I, M, B;
#      S e informativ: triggerul vecin de recalculare km re-declanseaza triggerul pe rand cu o fotografie noua si ascunde cursa);
#   2. refuzuri inainte de aplicare, fiecare cu "nimic schimbat": fara marcajul runnerului; plafonul 5000; poarta rosie inainte (PRE);
#      executie_tevi ocupat de alta sesiune (BUGET_LOCK ~1 s); mutantul FARA stampile (POST rosu); functia veche derivata (prinsa de PRE,
#      apoi, cu stampilele refacute, de garda de stare);
#   3. APLICAREA prin runnerul simulat (marcaj + plafon 15000/session + tabelul ag_ina_ al pasului "inainte"): postconditiile migrarii
#      (md5 functia noua 46242a7b…, ACL, triggerele exacte), poarta verde dupa, NOTICE-ul lock-ului; a doua aplicare = refuz;
#   4. proba de comportament + CONCURENTA pe varianta B: T1, I, S, M, B, K verzi, X = deadlock detectat sau fara deadlock, antete = real;
#   5. mutantul de concurenta (functia FARA lock-ul antetelor, pus direct): proba TREBUIE sa pice (antet gresit la S);
#      cu mutantul in loc, revenirea refuza (functia noua nu e cea pusa de 20270308a); functia reala repusa (md5 46242a7b…);
#   6. REVENIREA prin runnerul simulat: triggerul pe rand repus identic, functia noua stearsa, poarta verde; comportamentul de azi
#      revine (bug-ul se reproduce din nou); a doua revenire = refuz;
#   7. RE-APLICAREA: aceleasi postconditii; proba de comportament + concurenta verde din nou.
# Limitele (declarate): portile sunt simulate (doar regula stampilelor + amprenta triggerelor executie_tevi); amprenta globala L15 si
# manifestul nu ruleaza aici (le face coordonatoarea pe clona, comenzile in docs/executie/TOTALURI_PACHET_20270308a.md); tabelele sunt
# reduse la coloanele atinse; gărzile Izometrie / de acces de pe productie nu exista in schelet.
# Utilizare (Git Bash pe Windows): bash scripts/probe/proba_20270308a_pg17_local.sh   (PG_BIN implicit /c/Users/Public/pgsql/bin)
# Variabile: PG_BIN, PROBA_PORT (implicit 5998), LOCALE (implicit C). Iesire: 0 = toate asteptarile; 1 = cel putin una nu; 2 = mediu.
set -u
set -o pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
if [ -z "${PG_BIN:-}" ]; then
  if [ -x /c/Users/Public/pgsql/bin/initdb.exe ]; then PG_BIN=/c/Users/Public/pgsql/bin; else PG_BIN=/usr/lib/postgresql/17/bin; fi
fi
PORT="${PROBA_PORT:-5998}"
LOCALE="${LOCALE:-C}"
mediu() { echo "MEDIU: $*" >&2; exit 2; }
[[ "$PORT" =~ ^[0-9]+$ ]] || mediu 'port numeric necesar'
EXE=""; [[ -x "$PG_BIN/initdb.exe" ]] && EXE=".exe"
[[ -x "$PG_BIN/initdb$EXE" ]] || mediu "PostgreSQL lipsa ($PG_BIN)"
"$PG_BIN/postgres$EXE" --version | grep -Eq 'PostgreSQL\) 1[7-9]\.' || mediu 'cere PostgreSQL >= 17'
unset PGURI PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PSQLRC PGTARGETSESSIONATTRS PGAPPNAME
MIG="$ROOT/supabase/migrations/20270308a_executie_totaluri_pachet_vechi.sql"
REV="$ROOT/supabase/revenire/20270308a_executie_totaluri_pachet_vechi_ROLLBACK.sql"
SCHELET="$ROOT/supabase/tests/20270308a_executie_totaluri_pachet_vechi_schelet.sql"
PROBA="$ROOT/scripts/probe/proba_20270308a_totaluri_pachet.sh"
for f in "$MIG" "$REV" "$SCHELET" "$PROBA"; do [ -f "$f" ] || mediu "lipseste $f"; done
mkdir -p "$ROOT/.tmp"
D="$(mktemp -d "$ROOT/.tmp/pr1421.XXXXXXXX")"
DATA="$D/data"
esec=0
curata() {
  local cod=$?
  trap - EXIT
  if [[ -f "$DATA/postmaster.pid" ]]; then "$PG_BIN/pg_ctl$EXE" -D "$DATA" -m fast -w stop >"$D/stop.log" 2>&1 || true; fi
  echo "Artefacte: $D"
  if [ "$cod" = 0 ] && [ "$esec" != 0 ]; then cod=1; fi
  exit "$cod"
}
trap curata EXIT

ok() { if [ "$1" = 0 ]; then echo "  OK  $2"; else echo "  NU  $2"; esec=$((esec + 1)); fi; }
egal() { local v; v="$(printf '%s' "$2" | tr -d '\r')"; if [ "$v" = "$1" ]; then echo "  OK  $3 -> $v"; else echo "  NU  $3 -> $v (astepta $1)"; esec=$((esec + 1)); fi; }
contine() { if grep -q -- "$1" "$2"; then echo "  OK  $3"; else echo "  NU  $3 (lipseste '$1' in $(basename "$2"))"; esec=$((esec + 1)); fi; }
PSQL="$PG_BIN/psql$EXE"
PS=("$PSQL" -X -q -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U postgres -d postgres)
q() { "${PS[@]}" -tAc "$1" | tr -d '\r'; }

# starea obiectelor atinse: triggerele executie_tevi (nume, functie, activ) | md5 functia veche | md5 functia noua | poarta
STARE_SQL="SELECT (SELECT string_agg(g.tgname || ':' || g.tgfoid::regproc::text || ':' || g.tgenabled::text, ',' ORDER BY g.tgname) FROM pg_trigger g
             WHERE g.tgrelid = 'public.executie_tevi'::regclass AND NOT g.tgisinternal)
           || '|' || md5(pg_get_functiondef('public.fn_executie_update_pachet_totaluri()'::regprocedure))
           || '|' || coalesce(md5(pg_get_functiondef(to_regprocedure('public.fn_executie_pachet_totaluri_instr()'))), '-')
           || '|' || array_to_string(public.fn_izo_porti_lipsa(), ';')"
VECHE='tg_executie_tevi_touch:fn_executie_touch_updated_at:O,tg_tevi_update_totaluri:fn_executie_update_pachet_totaluri:O,trg_executie_tevi_insert_recalc:fn_executie_tevi_trg_insert_recalc:O|b49f7c1c41f8850904457663b0ad9376|-|'
NOUA='tg_executie_tevi_touch:fn_executie_touch_updated_at:O,tg_tevi_totaluri_del:fn_executie_pachet_totaluri_instr:O,tg_tevi_totaluri_ins:fn_executie_pachet_totaluri_instr:O,tg_tevi_totaluri_upd:fn_executie_pachet_totaluri_instr:O,trg_executie_tevi_insert_recalc:fn_executie_tevi_trg_insert_recalc:O|b49f7c1c41f8850904457663b0ad9376|46242a7bfce01e27dc75b390e454be91|'
# starea COMPLETA (review r2 P2): definitia integrala a fiecarui trigger de pe executie_tevi (si a celor interne, FK) + activarea; pentru
# fiecare functie din schema public: owner, DEFINER, proconfig, ACL, md5 al definitiei; comentariile (stampilele) celor 5 functii de definitii;
# antetele pachetelor. Se compara INAINTE si IMEDIAT DUPA fiecare refuz, inaintea oricarei reparari.
COMPLETA_SQL="SELECT md5(concat_ws(E'\n',
   (SELECT string_agg(pg_get_triggerdef(g.oid) || ' #' || g.tgenabled::text, E'\n' ORDER BY g.tgname) FROM pg_trigger g WHERE g.tgrelid = 'public.executie_tevi'::regclass),
   (SELECT string_agg(p.oid::regprocedure::text || ' ' || pg_get_userbyid(p.proowner) || ' ' || p.prosecdef::text || ' ' || coalesce(p.proconfig::text, '-')
                      || ' ' || coalesce(p.proacl::text, '-') || ' ' || md5(pg_get_functiondef(p.oid)), E'\n' ORDER BY p.oid::regprocedure::text)
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
   (SELECT string_agg(p.proname || '=' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), E'\n' ORDER BY p.proname) FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_izo\_porti\_%definitii'),
   (SELECT string_agg(id || ':' || nr_tevi || ':' || total_lungime_m || ':' || nr_pending_sant, ' ' ORDER BY id) FROM public.executie_pachete_lansare)))"
# refuz <log> <eticheta> <fisier> <marcaj> <plafon> [fara_marcaj]: aplica, cere psql 3 si starea completa IDENTICA imediat dupa
refuz() {
  local log="$1" et="$2" i0 rc; shift 2
  i0="$(q "$COMPLETA_SQL")"
  aplica "$1" "$2" "$3" "$log" "${4:-}"; rc=$?
  egal 3 "$rc" "$et: refuz (psql 3)"
  egal "$i0" "$(q "$COMPLETA_SQL")" "$et: nimic schimbat (stare completa, imediat dupa refuz)"
}

# runnerul SIMULAT (forma lui scripts/livrare_migrare.sh pe calea cu plafon): transaction_timeout de SESIUNE, marcajul legat de txid,
# marcajul plafonului, tabelul temporar ag_ina_<16 hex> creat (si blocat) in tranzactie = pasul "inainte"; apoi fisierul, COMMIT.
# aplica <fisier> <marcaj> <plafon> <iesire> [fara_marcaj]
aplica() {
  local fis="$1" marcaj="$2" plafon="$3" out="$4" fara="${5:-}"
  {
    printf 'SET transaction_timeout = %s;\nBEGIN;\n' "$plafon"
    if [ -z "$fara" ]; then
      printf "DO \$r\$ BEGIN PERFORM set_config('gazpet.livrare_migrare', '%s:' || txid_current(), true); PERFORM set_config('gazpet.plafon_tranzactie', '%s:' || txid_current(), true); END \$r\$;\n" "$marcaj" "$plafon"
      printf 'CREATE TEMP TABLE ag_ina_0123456789abcdef (x integer) ON COMMIT DROP;\n'
    fi
    cat "$fis"
    printf '\nCOMMIT;\n'
  } > "$D/run.sql"
  "${PS[@]}" -f "$D/run.sql" > "$out" 2>&1
}
# functia noua extrasa din migrare (CREATE OR REPLACE), optional fara lock-ul antetelor (mutantul de concurenta)
functia_noua() {
  sed -n '/^CREATE FUNCTION public.fn_executie_pachet_totaluri_instr()/,/^\$function\$;/p' "$MIG" | sed 's/^CREATE FUNCTION/CREATE OR REPLACE FUNCTION/' > "$D/fn_noua.sql"
  if [ "${1:-}" = mutant ]; then grep -v '^  PERFORM 1 FROM public.executie_pachete_lansare p WHERE p.id = ANY (v_ids) ORDER BY p.id FOR NO KEY UPDATE;' "$D/fn_noua.sql" > "$D/fn_mutant.sql"; mv "$D/fn_mutant.sql" "$D/fn_noua.sql"; fi
  "${PS[@]}" -f "$D/fn_noua.sql" > "$D/fn_noua.log" 2>&1
}
proba() { # $1 = nou | vechi ; $2 = jurnal
  ( export PROBA_PORT="$PORT" PROBA_SISTEM="$SIS" PROBA_PSQL="$PSQL"; bash "$PROBA" "$1" ) > "$2" 2>&1
}

echo "0. cluster efemer PG17 + scheletul (functia de azi octet cu octet, triggerul pe rand, portile simulate)"
"$PG_BIN/initdb$EXE" -D "$DATA" -U postgres --auth=trust --encoding=UTF8 --locale="$LOCALE" >"$D/init.log" 2>&1 || { tail -5 "$D/init.log"; mediu 'initdb'; }
"$PG_BIN/pg_ctl$EXE" -D "$DATA" -l "$D/postgres.log" -w -t 60 start -o "-p $PORT -c listen_addresses=127.0.0.1" >"$D/start.log" 2>&1 || { tail -20 "$D/postgres.log" 2>/dev/null; mediu 'pornirea clusterului'; }
echo "     server: $(q 'SELECT version()' | cut -c1-40)"
SIS="$(q 'SELECT system_identifier FROM pg_control_system()')"
"${PS[@]}" -f "$SCHELET" > "$D/schelet.log" 2>&1; ok $? "scheletul incarcat"
egal "$VECHE" "$(q "$STARE_SQL")" "starea de azi: triggerul pe rand, functia veche = md5 de pe productie (b49f7c1c…), poarta verde"
egal '{postgres=X/postgres,service_role=X/postgres}' "$(q "SELECT proacl::text FROM pg_proc WHERE oid = 'public.fn_executie_update_pachet_totaluri()'::regprocedure")" "ACL-ul functiei de azi"

echo "1. comportamentul de AZI (triggerul pe rand): bug-ul se reproduce"
proba vechi "$D/proba_vechi_1.log"; ok $? "proba pe triggerul de azi (PROBA_OK, modul vechi e informativ)"
for m in T1_BUG_REPRODUS I_BUG_REPRODUS M_BUG_REPRODUS B_BUG_REPRODUS; do contine "$m" "$D/proba_vechi_1.log" "azi: $m"; done
echo "  --  azi, informativ: $(grep -Eo '(S|K)_(BUG_REPRODUS|FARA_BUG|OK)' "$D/proba_vechi_1.log" | paste -sd ' ') (S: triggerul vecin de recalculare km re-declanseaza triggerul pe rand cu o fotografie noua)"

echo "2. refuzuri inainte de aplicare (nimic schimbat dupa fiecare)"
refuz "$D/n1.log" "N1 fara marcajul runnerului" "$MIG" x 15000 fara_marcaj
contine 'garda start invalida' "$D/n1.log" "N1: mesajul gardei de start"
egal "$VECHE" "$(q "$STARE_SQL")" "N1: starea de azi"
refuz "$D/n2.log" "N2 plafonul 5000 (fara --plafon-extins)" "$MIG" 20270308a_executie_totaluri_pachet_vechi 5000
contine 'PLAFON_TRANZACTIE lipsa: 5000/session' "$D/n2.log" "N2: mesajul plafonului"
egal "$VECHE" "$(q "$STARE_SQL")" "N2: starea de azi"
q "COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS 'porti_e3=altceva'" >/dev/null
refuz "$D/n3.log" "N3 poarta rosie INAINTE" "$MIG" 20270308a_executie_totaluri_pachet_vechi 15000
contine 'porti invalide inainte: {"stampila porti_e3"}' "$D/n3.log" "N3: PRE-ul porti"
egal "${VECHE}stampila porti_e3" "$(q "$STARE_SQL")" "N3: inainte de reparare, starea de azi cu stampila stricata (scris de mana)"
q "DO \$s\$ BEGIN EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii()); END \$s\$" >/dev/null
egal "$VECHE" "$(q "$STARE_SQL")" "N3: nimic schimbat, poarta verde din nou"
# N4: executie_tevi ocupat (ROW EXCLUSIVE, ca o scriere in curs) -> BUGET_LOCK dupa ~1 s, fara asteptare pana la eliberare
( export PGAPPNAME=ocupa; "${PS[@]}" -c "BEGIN; LOCK TABLE public.executie_tevi IN ROW EXCLUSIVE MODE; SELECT pg_sleep(6); COMMIT;" > "$D/ocupa.log" 2>&1 ) &
OCUPA=$!
for i in $(seq 1 300); do
  [ "$(q "SELECT count(*) FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE a.application_name = 'ocupa' AND l.relation = 'public.executie_tevi'::regclass AND l.mode = 'RowExclusiveLock' AND l.granted")" = 1 ] && break
done
T0=$(date +%s%N)
refuz "$D/n4.log" "N4 executie_tevi ocupat" "$MIG" 20270308a_executie_totaluri_pachet_vechi 15000
T1=$(date +%s%N); MS=$(( (T1 - T0) / 1000000 ))
contine 'BUGET_LOCK' "$D/n4.log" "N4: BUGET_LOCK"
if [ "$MS" -lt 4000 ]; then echo "  OK  N4: refuzul vine in $MS ms (nu asteapta eliberarea, ~6 s)"; else echo "  NU  N4: refuzul a venit in $MS ms"; esec=$((esec + 1)); fi
wait "$OCUPA"
egal "$VECHE" "$(q "$STARE_SQL")" "N4: starea de azi"
sed '/^DO \$stampile\$/,/^END \$stampile\$;/d' "$MIG" > "$D/mutant_fara_stampile.sql"
egal 0 "$(grep -c 'COMMENT ON FUNCTION' "$D/mutant_fara_stampile.sql")" "N5: mutantul fara stampile construit"
refuz "$D/n5.log" "N5 mutantul FARA stampile" "$D/mutant_fara_stampile.sql" 20270308a_executie_totaluri_pachet_vechi 15000
contine 'porti invalide dupa migrare: {"stampila porti_e4"}' "$D/n5.log" "N5: POST-ul porti (E4 rosie: triggerele s-au schimbat)"
egal "$VECHE" "$(q "$STARE_SQL")" "N5: starea de azi (triggerul pe rand inca acolo)"
sed -n '/^CREATE OR REPLACE FUNCTION public.fn_executie_update_pachet_totaluri()/,/^\$function\$;/p' "$SCHELET" > "$D/fn_veche.sql"
sed 's/RETURN COALESCE(NEW, OLD);/RETURN COALESCE(NEW, OLD); -- derivat/' "$D/fn_veche.sql" > "$D/fn_veche_derivata.sql"
"${PS[@]}" -f "$D/fn_veche_derivata.sql" >/dev/null 2>&1
DERIVAT="$(q "SELECT md5(pg_get_functiondef('public.fn_executie_update_pachet_totaluri()'::regprocedure))")"
refuz "$D/n6.log" "N6a functia veche derivata" "$MIG" 20270308a_executie_totaluri_pachet_vechi 15000
contine 'porti invalide inainte: {"stampila porti_e4"}' "$D/n6.log" "N6a: prins de PRE (E4 amprenteaza functiile triggerelor)"
egal "${VECHE/b49f7c1c41f8850904457663b0ad9376/$DERIVAT}stampila porti_e4" "$(q "$STARE_SQL")" "N6a: inainte de reparare, deriva ramasa exact cum era (functia derivata, E4 rosie)"
# N6b: aceeasi deriva, dar cu stampilele refacute (deriva "acceptata" de alta migrare): o prinde garda de stare (md5 functiei de azi)
STAMPILE="DO \$s\$ BEGIN EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii()); END \$s\$"
q "$STAMPILE" >/dev/null
refuz "$D/n6b.log" "N6b functia veche derivata, poarta verde" "$MIG" 20270308a_executie_totaluri_pachet_vechi 15000
contine 'functia veche nu e cea asteptata' "$D/n6b.log" "N6b: garda de stare (baseline-ul functiei de azi)"
egal "${VECHE/b49f7c1c41f8850904457663b0ad9376/$DERIVAT}" "$(q "$STARE_SQL")" "N6b: inainte de reparare, deriva ramasa exact cum era"
"${PS[@]}" -f "$D/fn_veche.sql" >/dev/null 2>&1; q "$STAMPILE" >/dev/null
egal "$VECHE" "$(q "$STARE_SQL")" "N6: functia de azi repusa octet cu octet (md5 b49f7c1c…), poarta verde"

echo "3. APLICAREA prin runnerul simulat"
C0="$(q "$COMPLETA_SQL")"
aplica "$MIG" 20270308a_executie_totaluri_pachet_vechi 15000 "$D/aplica_1.log"; egal 0 "$?" "migrarea aplicata (postconditiile + POST-ul porti trecute)"
if [ "$C0" != "$(q "$COMPLETA_SQL")" ]; then echo "  OK  starea completa se schimba la aplicare (comparatia din refuzuri discrimineaza)"; else echo "  NU  starea completa identica dupa aplicare"; esec=$((esec + 1)); fi
contine '20270308a: lock la' "$D/aplica_1.log" "NOTICE-ul lock-ului (bugetul de 1 s)"
egal "$NOUA" "$(q "$STARE_SQL")" "starea noua: 3 triggere pe instructiune, functia noua md5 46242a7b…, functia veche neatinsa, poarta verde"
egal '{postgres=X/postgres,service_role=X/postgres}' "$(q "SELECT proacl::text FROM pg_proc WHERE oid = 'public.fn_executie_pachet_totaluri_instr()'::regprocedure")" "ACL-ul functiei noi"
refuz "$D/aplica_2.log" "a doua aplicare" "$MIG" 20270308a_executie_totaluri_pachet_vechi 15000
contine 'triggerul tg_tevi_update_totaluri nu e cel asteptat' "$D/aplica_2.log" "a doua aplicare: garda de stare"
egal "$NOUA" "$(q "$STARE_SQL")" "a doua aplicare: starea noua"

echo "4. comportament + concurenta pe varianta B"
proba nou "$D/proba_nou_1.log"; ok $? "proba pe varianta B (PROBA_OK)"
for m in T1_OK I_OK S_OK M_OK B_OK K_OK; do contine "$m" "$D/proba_nou_1.log" "B: $m"; done
grep -Eq 'X_DEADLOCK_DETECTAT|X_FARA_DEADLOCK' "$D/proba_nou_1.log"; ok $? "B: X (limita declarata) = $(grep -Eo 'X_DEADLOCK_DETECTAT|X_FARA_DEADLOCK' "$D/proba_nou_1.log" | head -1), antete = real"

echo "5. mutantul de concurenta (fara lock-ul antetelor) + revenirea refuza o functie derivata"
functia_noua mutant; ok $? "mutantul pus (CREATE OR REPLACE)"
proba nou "$D/proba_mutant.log"; R=$?
if [ "$R" != 0 ] && grep -q 'ANTET_GRESIT' "$D/proba_mutant.log" && grep -q 'I_OK' "$D/proba_mutant.log" && ! grep -q 'S_OK' "$D/proba_mutant.log"; then
  echo "  OK  mutantul prins: o sesiune pica pe S (antet gresit dupa asteptare), cele secventiale (T1, I) trec"
else echo "  NU  mutantul NU a fost prins de proba (rc $R)"; esec=$((esec + 1)); fi
refuz "$D/r0.log" "revenirea cu functia noua derivata (mutantul)" "$REV" 20270308a_executie_totaluri_pachet_vechi_ROLLBACK 15000
contine 'porti invalide inainte: {"stampila porti_e4"}' "$D/r0.log" "revenire: prinsa de PRE (E4)"
q "$STAMPILE" >/dev/null
refuz "$D/r0b.log" "revenirea cu functia noua derivata, poarta verde" "$REV" 20270308a_executie_totaluri_pachet_vechi_ROLLBACK 15000
contine 'functia noua nu e cea pusa de 20270308a' "$D/r0b.log" "revenire: garda de stare (md5-ul functiei noi)"
egal 0 "$(q "SELECT count(*) FROM pg_trigger WHERE tgname = 'tg_tevi_update_totaluri'")" "revenire refuzata: triggerul pe rand NU a fost repus"
functia_noua; ok $? "functia reala repusa"; q "$STAMPILE" >/dev/null
egal "$NOUA" "$(q "$STARE_SQL")" "starea noua refacuta (md5 46242a7b…), poarta verde"

echo "6. REVENIREA prin runnerul simulat"
aplica "$REV" 20270308a_executie_totaluri_pachet_vechi_ROLLBACK 15000 "$D/revenire_1.log"; egal 0 "$?" "revenirea aplicata (postconditii + POST porti)"
contine '20270308a ROLLBACK: lock la' "$D/revenire_1.log" "revenire: NOTICE-ul lock-ului"
egal "$VECHE" "$(q "$STARE_SQL")" "starea de azi repusa (triggerul pe rand, functia noua stearsa, poarta verde)"
proba vechi "$D/proba_vechi_2.log"; ok $? "comportamentul de azi revine (PROBA_OK)"
for m in T1_BUG_REPRODUS I_BUG_REPRODUS M_BUG_REPRODUS B_BUG_REPRODUS; do contine "$m" "$D/proba_vechi_2.log" "dupa revenire: $m"; done
refuz "$D/revenire_2.log" "a doua revenire" "$REV" 20270308a_executie_totaluri_pachet_vechi_ROLLBACK 15000
contine 'lipseste functia noua' "$D/revenire_2.log" "a doua revenire: nimic de revenit"
egal "$VECHE" "$(q "$STARE_SQL")" "a doua revenire: starea de azi"

echo "7. RE-APLICAREA"
aplica "$MIG" 20270308a_executie_totaluri_pachet_vechi 15000 "$D/aplica_3.log"; egal 0 "$?" "migrarea re-aplicata"
egal "$NOUA" "$(q "$STARE_SQL")" "starea noua, identica cu prima aplicare"
proba nou "$D/proba_nou_2.log"; ok $? "proba pe varianta B dupa re-aplicare (PROBA_OK)"
for m in T1_OK I_OK S_OK M_OK B_OK K_OK; do contine "$m" "$D/proba_nou_2.log" "re-aplicare: $m"; done

echo "gata: $esec abateri"
