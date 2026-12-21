#!/usr/bin/env bash
# Proba LOCALA a garzii portilor (runda 21 a runnerului, refacerea PR #1378) si a alarmei 20270309a, pe un PostgreSQL 17 REAL si EFEMER:
# cluster nou intr-un dosar temporar din worktree (.tmp/porti.*), doar 127.0.0.1, port dedicat, auth trust, fara nicio baza externa,
# fara credentiale. Ruleaza RUNNERUL REAL (scripts/livrare_migrare.sh) prin psql-ul local (PSQL_BIN = un invelis care scoate CR-ul
# scris de psql.exe pe Windows). NU inlocuieste proba pe clona (portile reale, timpii reali): o pregateste.
# Ce dovedeste (asteptarile scrise de mana; orice abatere = NU, cod 1):
#   G. GARDA, pe AMBELE cai (fara plafon: --single-transaction; cu plafon 5000: fotografia in tranzactie proprie + mesajul unic), cu
#      porti de proba fn_pa_porti_lipsa / fn_pb_porti_e1_lipsa / fn_pc_porti_lipsa_x / fn_lent_porti_lipsa (tiparul real):
#      verzi + migrare neutra = 0; poarta inrosita = 10 PORTI_ROSII_NOI; poarta deja rosie + neutra = 0; lipsa noua pe poarta rosie = 10;
#      repararea unei porti rosii = 0; functia portii stearsa = 10 („a disparut”); poarta noua rosie = 10, verde = 0; poarta care incepe
#      sa dea eroare = 10; eroare deja inainte + neutra = 0; rezultat NULL = 10; element NULL = 10; supraincarcare = 10 (forma);
#      exceptia exacta = 0 + NOTICE PORTI_EXCEPTIE cu motivul; exceptie pe alta poarta = 10; exceptie nefolosita = 10.
#      La fiecare refuz: starea completa (porti, functii, tabele, istoric) IDENTICA si niciun rand in istoric.
#   P. PLAFONUL: poarta lenta (0,7 s / evaluare), plafon 1200 ms: fotografia (0,7 s) NU intra in plafon => 0; controlul (aceeasi
#      migrare + 0,7 s in tranzactie, adica ce ar fi costat fotografia inauntru) => serverul inchide sesiunea, 10.
#   L. GOLUL dintre fotografie si tranzactia plafonata: o livrare inregistrata intre ele => PORTI_ISTORIC_SCHIMBAT; mesajul fara
#      fotografie => PORTI_FARA_INAINTE; nimic comis.
#   A. ALARMA 20270309a prin runner: aplicare (0; garda portilor ruleaza si pe ea), a doua aplicare = 11; owner vede „neverificat”,
#      non-owner 42501, anon 42501; fn_porti_verifica: tranzitii (verde -> rosu -> lipsuri noi -> verde, absenta, eroare), rosu_din,
#      jurnalul; „neverificat” la verificare veche; CONCURENTA (doua sesiuni reale, a doua asteapta lock-ul consultativ: o singura
#      tranzitie in jurnal); PARITATEA evaluarii (functia din BD = functia temporara a runnerului, pe aceleasi porti);
#      revenirea: cu randuri = refuz (nimic schimbat), golite = 0 (tot scos), REAPLICAREA = 0.
# Utilizare (Git Bash pe Windows sau Linux): bash scripts/probe/proba_porti_garda_pg17_local.sh
# Variabile: PG_BIN (implicit /c/Users/Public/pgsql/bin, altfel /usr/lib/postgresql/17/bin), PROBA_PORT (implicit 5997);
#   pentru mutanti (scripts/probe/mutanti_porti_garda.sh): PROBA_RUNNER (runnerul de folosit, implicit cel din repo; biblioteca portilor
#   se ia de langa el), PROBA_SECTIUNI (implicit "G P L A"), PROBA_CAI (implicit "fara cu").
# Iesire: 0 = toate asteptarile; 1 = cel putin una nu; 2 = mediu.
set -u
set -o pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
if [ -z "${PG_BIN:-}" ]; then
  if [ -x /c/Users/Public/pgsql/bin/initdb.exe ]; then PG_BIN=/c/Users/Public/pgsql/bin; else PG_BIN=/usr/lib/postgresql/17/bin; fi
fi
PORT="${PROBA_PORT:-5997}"
mediu() { echo "MEDIU: $*" >&2; exit 2; }
[[ "$PORT" =~ ^[0-9]+$ ]] || mediu 'port numeric necesar'
EXE=""; [[ -x "$PG_BIN/initdb.exe" ]] && EXE=".exe"
[[ -x "$PG_BIN/initdb$EXE" ]] || mediu "PostgreSQL lipsa ($PG_BIN)"
"$PG_BIN/postgres$EXE" --version | grep -Eq 'PostgreSQL\) 1[7-9]\.' || mediu 'cere PostgreSQL >= 17'
unset PGURI PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGOPTIONS PSQLRC PGTARGETSESSIONATTRS PGAPPNAME PGTZ PGDATESTYLE
MIG_A="$ROOT/supabase/migrations/20270309a_porti_alarma.sql"
REV_A="$ROOT/supabase/revenire/20270309a_porti_alarma_ROLLBACK.sql"
OWNER_FN="$ROOT/supabase/migrations/20261130a_sms_modul.sql"
RUNNER="${PROBA_RUNNER:-$ROOT/scripts/livrare_migrare.sh}"
SECT=" ${PROBA_SECTIUNI:-G P L S A} "; CAI="${PROBA_CAI:-fara cu}"
are() { [[ "$SECT" == *" $1 "* ]]; }
for f in "$MIG_A" "$REV_A" "$RUNNER" "$(dirname "$RUNNER")/livrare_porti.sh"; do [ -f "$f" ] || mediu "lipseste $f"; done
[ "$RUNNER" = "$ROOT/scripts/livrare_migrare.sh" ] || echo "ATENTIE: runner de proba (mutant?): $RUNNER; sectiuni:$SECT; cai: $CAI"
[ -f "$OWNER_FN" ] || OWNER_FN="$(ls "$ROOT"/supabase/migrations/20261130a_*.sql 2>/dev/null | head -1)"
[ -f "$OWNER_FN" ] || mediu 'lipseste migrarea 20261130a (fn_sms_e_owner)'
mkdir -p "$ROOT/.tmp"
D="$(mktemp -d "$ROOT/.tmp/porti.XXXXXXXX")"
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
contine() { if grep -qF -- "$1" "$2"; then echo "  OK  $3"; else echo "  NU  $3 (lipseste '$1' in $(basename "$2"))"; esec=$((esec + 1)); fi; }
lipseste() { if grep -qF -- "$1" "$2"; then echo "  NU  $3 (apare '$1' in $(basename "$2"))"; esec=$((esec + 1)); else echo "  OK  $3"; fi; }
PSQL_REAL="$PG_BIN/psql$EXE"; export PSQL_REAL
# r6 (L25, Jakarinos r5): ca pe productie, rolul de LIVRARE `postgres` NU e superuser; superuser-ul clusterului = supabase_admin (doar
# pregatirea: roluri, baza, setari de superuser).
PS=("$PSQL_REAL" -X -q -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U postgres)
PA=("$PSQL_REAL" -X -q -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U supabase_admin)
q() { local db="$1"; shift; "${PS[@]}" -d "$db" -tAc "$1" 2>&1 | tr -d '\r'; }
qa() { local db="$1"; shift; "${PA[@]}" -d "$db" -tAc "$1" 2>&1 | tr -d '\r'; }
# psql-ul dat runnerului: psql.exe scrie CRLF; runnerul (bash) citeste campuri din iesire => invelis care scoate CR-ul (stdout si stderr)
mkdir -p "$D/bin" "$D/mig"
cat >"$D/bin/psql_lf" <<'EOF'
#!/usr/bin/env bash
o="$(mktemp)"; e="$(mktemp)"
"$PSQL_REAL" "$@" >"$o" 2>"$e"; rc=$?
tr -d '\r' <"$o"; tr -d '\r' <"$e" >&2
rm -f "$o" "$e"; exit $rc
EOF
chmod +x "$D/bin/psql_lf"

echo "0. cluster efemer PG17 (127.0.0.1:$PORT) + sablonul (roluri Supabase, istoricul, porti de proba, owner)"
"$PG_BIN/initdb$EXE" -D "$DATA" -U supabase_admin --auth=trust --encoding=UTF8 --locale=C >"$D/init.log" 2>&1 || { tail -5 "$D/init.log"; mediu 'initdb'; }
"$PG_BIN/pg_ctl$EXE" -D "$DATA" -o "-p $PORT -c listen_addresses=127.0.0.1" -l "$D/server.log" -w start >"$D/start.log" 2>&1 || { tail -5 "$D/server.log"; mediu 'pornire'; }
qa postgres "CREATE ROLE postgres LOGIN NOSUPERUSER CREATEDB CREATEROLE NOBYPASSRLS; GRANT pg_monitor TO postgres; GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO postgres" >"$D/roluri.log"
qa postgres "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS; GRANT anon, authenticated, service_role TO postgres" >>"$D/roluri.log"
qa postgres "CREATE DATABASE tpl OWNER postgres" >>"$D/roluri.log"
qa postgres "CREATE ROLE r_contoare NOLOGIN NOSUPERUSER" >>"$D/roluri.log"   # r7: rol nesuperuser folosit doar de cazul contoare_rol_set
egal 'f|f' "$(q postgres "SELECT rolsuper, has_parameter_privilege('track_counts', 'SET') FROM pg_roles WHERE rolname = current_user")" 'rolul de livrare postgres: fara superuser, fara drept SET pe track_counts'
SIS="$(q postgres 'SELECT system_identifier FROM pg_control_system()')"
[[ "$SIS" =~ ^[0-9]+$ ]] || mediu "system_identifier: $SIS"
# fn_sms_e_owner: corpul EXACT din 20261130a (md5 cerut de 20270309a), luat din fisier
FN_OWNER="$(tr -d '\r' <"$OWNER_FN" | sed -n '/^CREATE FUNCTION public.fn_sms_e_owner() RETURNS boolean/,/^\$fn\$;/p')"
[ -n "$FN_OWNER" ] || mediu 'fn_sms_e_owner nu se gaseste in 20261130a'
cat >"$D/tpl.sql" <<'SQL'
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, statements text[], name text);
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TABLE public.profiles (id uuid PRIMARY KEY, is_owner boolean NOT NULL DEFAULT false);
INSERT INTO public.profiles VALUES ('00000000-0000-0000-0000-0000000000a1', true), ('00000000-0000-0000-0000-0000000000b2', false);
CREATE TABLE public.proba_porti (functie text NOT NULL, lipsa text);
CREATE TABLE public.proba_lent (sec float8 NOT NULL);
INSERT INTO public.proba_lent VALUES (0);
CREATE FUNCTION public.fn_pa_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE AS $f$ SELECT coalesce(array_agg(lipsa ORDER BY lipsa), '{}') FROM public.proba_porti WHERE functie = 'pa' $f$;
CREATE FUNCTION public.fn_pb_porti_e1_lipsa() RETURNS text[] LANGUAGE sql STABLE AS $f$ SELECT coalesce(array_agg(lipsa ORDER BY lipsa), '{}') FROM public.proba_porti WHERE functie = 'pb' $f$;
CREATE FUNCTION public.fn_pc_porti_lipsa_x() RETURNS text[] LANGUAGE sql STABLE AS $f$ SELECT coalesce(array_agg(lipsa ORDER BY lipsa), '{}') FROM public.proba_porti WHERE functie = 'pc' $f$;
CREATE FUNCTION public.fn_lent_porti_lipsa() RETURNS text[] LANGUAGE plpgsql STABLE AS $f$ BEGIN PERFORM pg_sleep((SELECT l.sec FROM public.proba_lent l)); RETURN '{}'::text[]; END $f$;
-- functii care NU sunt porti (tiparul nu se potriveste): nu se evalueaza
CREATE FUNCTION public.fn_pa_porti_definitii() RETURNS text[] LANGUAGE sql STABLE AS $f$ SELECT ARRAY['nu sunt poarta'] $f$;
CREATE FUNCTION public.fn_porti_lipsa_fara_modul() RETURNS text[] LANGUAGE sql STABLE AS $f$ SELECT ARRAY['nici eu'] $f$;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
SQL
printf '%s\n' "$FN_OWNER" "REVOKE ALL ON FUNCTION public.fn_sms_e_owner() FROM PUBLIC;" >>"$D/tpl.sql"
# r4: triggerul amanabil REVIZUIT de pe productie (Redari 20261130k), cu functiile EXACTE din migrare (tabele reduse la coloanele citite)
RED_MIG="$(ls "$ROOT"/supabase/migrations/20261130k_*.sql | head -1)"
{ printf '%s\n' 'CREATE TABLE public.red_raspunsuri (id uuid PRIMARY KEY, canal text, obiectii_text text, detinator_id uuid);' \
    'CREATE TABLE public.red_mail_raspuns_sursa (raspuns_id uuid PRIMARY KEY, detinator_id uuid, tip_sursa text, primit_id uuid);'
  tr -d '\r' <"$RED_MIG" | sed -n '/^CREATE FUNCTION public.fn_red_mail_referinta_obiectii(/,/^\$fn\$;/p'
  tr -d '\r' <"$RED_MIG" | sed -n '/^CREATE FUNCTION public.fn_red_mail_raspuns_sursa_ceruta(/,/END \$fn\$;/p'
  tr -d '\r' <"$RED_MIG" | sed -n '/^CREATE CONSTRAINT TRIGGER trg_red_raspunsuri_mail_sursa/,/EXECUTE FUNCTION/p'
  printf '%s\n' 'REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;'; } >>"$D/tpl.sql"
"${PS[@]}" -d tpl -f "$D/tpl.sql" >"$D/tpl.log" 2>&1 || { cat "$D/tpl.log"; mediu 'sablonul'; }
egal 4ea29d605a2a8b491594f9d43da7385c "$(q tpl "SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = 'public.fn_sms_e_owner()'::regprocedure")" 'fn_sms_e_owner = corpul din 20261130a'
egal 'd8790cb76a0fb0fe5090b9550343ab24|cc0c1aa04696226fa023bccc7a4fdbd4|1' "$(q tpl "SELECT (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = 'public.fn_red_mail_raspuns_sursa_ceruta()'::regprocedure), (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = 'public.fn_red_mail_referinta_obiectii(text, uuid)'::regprocedure), (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_red_raspunsuri_mail_sursa' AND tgdeferrable AND tginitdeferred)")" 'triggerul amanabil revizuit (Redari) = functiile exacte din 20261130k, amanat'
AMANAT_PRE="CREATE TABLE public.t_amanat (id integer); CREATE FUNCTION public.fn_tg_amanat() RETURNS trigger LANGUAGE plpgsql AS \$f\$ BEGIN INSERT INTO public.proba_porti VALUES ('pa', 'amanat'); RETURN NULL; END \$f\$; CREATE CONSTRAINT TRIGGER tg_amanat AFTER INSERT ON public.t_amanat DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fn_tg_amanat();"

MIG_GARDA="DO \$g\$ BEGIN IF current_setting('gazpet.livrare_migrare', true) IS NULL THEN RAISE EXCEPTION 'fara runner'; END IF; END \$g\$;"
STARE_SQL="SELECT md5(concat_ws('|',
  (SELECT string_agg(x.functie || '=' || coalesce(x.lipsa, '<null>'), ',' ORDER BY x.functie, x.lipsa) FROM public.proba_porti x),
  (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc), ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  (SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace),
  (SELECT string_agg(m.name || '@' || m.version, ',' ORDER BY m.version) FROM supabase_migrations.schema_migrations m)))"
NDB=0
nou_db() { NDB=$((NDB + 1)); DB="s_$NDB"; q postgres "CREATE DATABASE $DB TEMPLATE tpl" >/dev/null; }
# livra <db> <fisier> <versiune> <eticheta> [optiuni] -> RC, jurnalul $D/<eticheta>.log
livra() {
  local db="$1" mig="$2" ver="$3" et="$4" sha; shift 4
  sha="$(sha256sum "$mig" | cut -d' ' -f1)"
  PSQL_BIN="$D/bin/psql_lf" bash "${RUNNER_CAZ:-$RUNNER}" --migrare "$mig" --sha256 "$sha" --versiune "$ver" --tinta-db "$db" \
    --tinta-sistem "$SIS" --tinta-host 127.0.0.1 --tinta-port "$PORT" --user postgres "$@" >"$D/$et.log" 2>&1
  RC=$?
}
MOTIV='acord owner de proba: poarta pa se inroseste intentionat'
# caz <cale fara|cu> <eticheta> <cod> <text asteptat> <pre-SQL | -> <corpul migrarii> [optiuni runner]
caz() {
  local cale="$1" et="$2" cod="$3" txt="$4" pre="$5" corp="$6" s0 mig nume; shift 6
  nou_db
  [ "$pre" = - ] || q "$DB" "$pre" >"$D/pre_$NDB.log"
  [ -z "${PRE_ADMIN:-}" ] || qa "$DB" "$PRE_ADMIN" >>"$D/pre_$NDB.log"   # r6: pregatire care cere superuser (setari, drepturi)
  nume="20990101a_${et}_${cale}"; mig="$D/mig/$nume.sql"
  printf '%s\n' "$MIG_GARDA" 'CREATE TABLE public.t_marcaj (id integer);' "$corp" >"$mig"
  s0="$(q "$DB" "$STARE_SQL")"
  local opt=(); [ "$cale" = fara ] || opt=(--plafon-tranzactie-ms 5000)
  livra "$DB" "$mig" 20990101000001 "${et}_$cale" ${opt[@]+"${opt[@]}"} "$@"
  egal "$cod" "$RC" "$cale/$et: cod runner"
  contine "$txt" "$D/${et}_$cale.log" "$cale/$et: jurnalul contine '$txt'"
  if [ "$cod" = 0 ]; then
    egal 1 "$(q "$DB" "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE name = '$nume'")" "$cale/$et: inregistrata"
    egal t "$(q "$DB" "SELECT to_regclass('public.t_marcaj') IS NOT NULL")" "$cale/$et: migrarea comisa (t_marcaj)"
  else
    egal "$s0" "$(q "$DB" "$STARE_SQL")" "$cale/$et: nimic schimbat (porti, functii, tabele, istoric)"
  fi
}

are G && for cale in $CAI; do
  echo "G[$cale]. garda portilor prin runnerul real"
  caz "$cale" verzi_neutra 0 'PORTI_DUPA: 4 porti evaluate dupa migrare; rosii: niciuna' - 'SELECT 1;'
  caz "$cale" inroseste 10 "PORTI_ROSII_NOI: migrarea inroseste porti (din verde in rosu sau lipsuri noi), fara exceptie declarata: fn_pa_porti_lipsa: lipsa A" - "INSERT INTO public.proba_porti VALUES ('pa', 'lipsa A');"
  caz "$cale" deja_rosie 0 'rosii deja (nu blocheaza, dar nu pot primi lipsuri noi): fn_pa_porti_lipsa' "INSERT INTO public.proba_porti VALUES ('pa', 'veche');" 'SELECT 1;'
  caz "$cale" lipsa_noua 10 'fn_pa_porti_lipsa: lipsa B' "INSERT INTO public.proba_porti VALUES ('pa', 'veche');" "INSERT INTO public.proba_porti VALUES ('pa', 'lipsa B');"
  caz "$cale" repara 0 'PORTI_DUPA: 4 porti evaluate dupa migrare; rosii: niciuna' "INSERT INTO public.proba_porti VALUES ('pa', 'veche');" "DELETE FROM public.proba_porti WHERE functie = 'pa';"
  caz "$cale" disparuta 10 'fn_pb_porti_e1_lipsa: PORTI_GARDA:functia portii a disparut' - 'DROP FUNCTION public.fn_pb_porti_e1_lipsa();'
  caz "$cale" noua_rosie 10 'fn_pd_porti_lipsa: x' - "CREATE FUNCTION public.fn_pd_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE AS \$f\$ SELECT ARRAY['x'] \$f\$;"
  caz "$cale" noua_verde 0 'PORTI_DUPA: 5 porti evaluate dupa migrare; rosii: niciuna' - "CREATE FUNCTION public.fn_pd_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE AS \$f\$ SELECT '{}'::text[] \$f\$;"
  caz "$cale" eroare_noua 10 'fn_pc_porti_lipsa_x: PORTI_GARDA:eroare P0001' - "CREATE OR REPLACE FUNCTION public.fn_pc_porti_lipsa_x() RETURNS text[] LANGUAGE plpgsql STABLE AS \$f\$ BEGIN RAISE EXCEPTION 'stricat'; END \$f\$;"
  caz "$cale" eroare_veche 0 'rosii deja (nu blocheaza, dar nu pot primi lipsuri noi): fn_pc_porti_lipsa_x' \
    "CREATE OR REPLACE FUNCTION public.fn_pc_porti_lipsa_x() RETURNS text[] LANGUAGE plpgsql STABLE AS \$f\$ BEGIN RAISE EXCEPTION 'stricat'; END \$f\$;" 'SELECT 1;'
  caz "$cale" rezultat_null 10 'fn_pc_porti_lipsa_x: PORTI_GARDA:rezultat NULL' - "CREATE OR REPLACE FUNCTION public.fn_pc_porti_lipsa_x() RETURNS text[] LANGUAGE sql STABLE AS \$f\$ SELECT NULL::text[] \$f\$;"
  caz "$cale" element_null 10 'fn_pa_porti_lipsa: PORTI_GARDA:element NULL' - "INSERT INTO public.proba_porti VALUES ('pa', NULL);"
  caz "$cale" supraincarcata 10 'fn_pa_porti_lipsa: PORTI_GARDA:forma neasteptata (2 functii' - "CREATE FUNCTION public.fn_pa_porti_lipsa(integer) RETURNS text[] LANGUAGE sql STABLE AS \$f\$ SELECT '{}'::text[] \$f\$;"
  # r2 (Jakarinos r1 P2): poarta supraincarcata DEJA inainte, apoi toate variantele sterse => „a disparut” (nu trece tacit)
  caz "$cale" supraincarcata_stearsa 10 'fn_pa_porti_lipsa: PORTI_GARDA:functia portii a disparut' \
    "CREATE FUNCTION public.fn_pa_porti_lipsa(integer) RETURNS text[] LANGUAGE sql STABLE AS \$f\$ SELECT '{}'::text[] \$f\$;" \
    'DROP FUNCTION public.fn_pa_porti_lipsa(); DROP FUNCTION public.fn_pa_porti_lipsa(integer);'
  # r2: poarta VOLATILE (interogarile ei ar lua snapshot-uri noi) = forma neasteptata
  caz "$cale" volatila 10 'fn_pa_porti_lipsa: PORTI_GARDA:forma neasteptata (1 functii' - 'ALTER FUNCTION public.fn_pa_porti_lipsa() VOLATILE;'
  # r5 (Jakarinos r1-r4 P1): regula = nicio scriere a livrarii in tabele cu triggere amanabile ne-interne (contoarele tranzactiei,
  # dupa golirea amanatelor). Trigger amanat preexistent, tabelul lui scris de migrare => refuz, oricare i-ar fi corpul.
  caz "$cale" amanat 10 'PORTI_REAMANARE: livrarea a scris in tabele cu triggere amanabile proprii (t_amanat)' "$AMANAT_PRE" 'INSERT INTO public.t_amanat VALUES (1);'
  # scrierea INDIRECTA (un trigger obisnuit al altui tabel scrie in t_amanat) se numara la fel
  caz "$cale" amanat_indirect 10 'PORTI_REAMANARE: livrarea a scris in tabele cu triggere amanabile proprii (t_amanat)' \
    "$AMANAT_PRE CREATE TABLE public.t_x (id integer); CREATE FUNCTION public.fn_tg_x() RETURNS trigger LANGUAGE plpgsql AS \$f\$ BEGIN INSERT INTO public.t_amanat VALUES (NEW.id); RETURN NULL; END \$f\$; CREATE TRIGGER tg_x AFTER INSERT ON public.t_x FOR EACH ROW EXECUTE FUNCTION public.fn_tg_x();" \
    'INSERT INTO public.t_x VALUES (1);'
  # un trigger amanabil care reamana, dar al carui tabel NU e scris: nu exista evenimente => livrarea trece (fara fals pozitiv)
  caz "$cale" reamanare_nescris 0 'PORTI_DUPA: 4 porti evaluate dupa migrare; rosii: niciuna' \
    "CREATE TABLE public.t_ream (id integer); CREATE FUNCTION public.fn_tg_ream() RETURNS trigger LANGUAGE plpgsql AS \$f\$ BEGIN SET CONSTRAINTS ALL DEFERRED; RETURN NULL; END \$f\$; CREATE CONSTRAINT TRIGGER tg_ream AFTER INSERT ON public.t_ream DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fn_tg_ream();" \
    'SELECT 1;'
  # triggerul amanabil de pe productie (Redari): exista in toate cazurile (sablonul) si nu blocheaza livrarile care nu-i scriu tabelul;
  # o livrare care scrie red_raspunsuri = refuz (limita declarata); o incalcare a regulii lui iese la golire, inaintea verificarii
  caz "$cale" redari_scriere 10 'PORTI_REAMANARE: livrarea a scris in tabele cu triggere amanabile proprii (red_raspunsuri)' - \
    "INSERT INTO public.red_raspunsuri VALUES ('00000000-0000-0000-0000-000000000c01', 'email', NULL, '00000000-0000-0000-0000-0000000000a1'); INSERT INTO public.red_mail_raspuns_sursa VALUES ('00000000-0000-0000-0000-000000000c01', '00000000-0000-0000-0000-0000000000a1', 'gmail_redari', NULL);"
  caz "$cale" redari_incalcat 10 'sursa lipsa' - "INSERT INTO public.red_raspunsuri VALUES ('00000000-0000-0000-0000-000000000c02', 'email', NULL, NULL);"
  # r2-r4 (Jakarinos): lantul EFECTIV A -> B. A (amanat, preexistent) reamana si scrie in t_b, al carui trigger B (amanat) inroseste pa
  # DUPA evaluare (la golirea finala / COMMIT). Trei forme de reamanare (comentariu, SQL dinamic, DO cu text escapat) => toate refuzate,
  # fara analiza de text (t_a si t_b sunt scrise). Fara regula, livrarea comite cu pa rosie (mutantii contoare_ignorate*).
  AB_B="CREATE TABLE public.t_a (id integer); CREATE TABLE public.t_b (id integer); CREATE FUNCTION public.fn_tg_b() RETURNS trigger LANGUAGE plpgsql AS \$f\$ BEGIN INSERT INTO public.proba_porti VALUES ('pa', 'B'); RETURN NULL; END \$f\$; CREATE CONSTRAINT TRIGGER tg_b AFTER INSERT ON public.t_b DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fn_tg_b();"
  AB_T="CREATE CONSTRAINT TRIGGER tg_a AFTER INSERT ON public.t_a DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fn_tg_a();"
  caz "$cale" reamanare_ab 10 'PORTI_REAMANARE' \
    "$AB_B CREATE FUNCTION public.fn_tg_a() RETURNS trigger LANGUAGE plpgsql AS \$f\$ BEGIN SET /* comentariu */ CONSTRAINTS ALL DEFERRED; INSERT INTO public.t_b VALUES (1); RETURN NULL; END \$f\$; $AB_T" \
    'INSERT INTO public.t_a VALUES (1);'
  caz "$cale" reamanare_dinamic 10 'PORTI_REAMANARE' \
    "$AB_B CREATE FUNCTION public.fn_tg_a() RETURNS trigger LANGUAGE plpgsql AS \$f\$ BEGIN EXECUTE 'SET ' || 'CONSTRAIN' || 'TS ALL DEFERRED'; INSERT INTO public.t_b VALUES (1); RETURN NULL; END \$f\$; $AB_T" \
    'INSERT INTO public.t_a VALUES (1);'
  caz "$cale" reamanare_do 10 'PORTI_REAMANARE' \
    "$AB_B CREATE FUNCTION public.fn_tg_a() RETURNS trigger LANGUAGE plpgsql AS \$f\$ BEGIN DO E'BEGIN SET CONSTRA\\111NTS ALL DEFERRED; END'; INSERT INTO public.t_b VALUES (1); RETURN NULL; END \$f\$; $AB_T" \
    'INSERT INTO public.t_a VALUES (1);'
  # contoarele: oprite pe baza (track_counts = off) => refuz; lantul A -> B ar trece altfel
  AB_SIMPLU="$AB_B CREATE FUNCTION public.fn_tg_a() RETURNS trigger LANGUAGE plpgsql AS \$f\$ BEGIN SET CONSTRAINTS ALL DEFERRED; INSERT INTO public.t_b VALUES (1); RETURN NULL; END \$f\$; $AB_T"
  PRE_ADMIN="DO \$x\$ BEGIN EXECUTE format('ALTER DATABASE %I SET track_counts = off', current_database()); END \$x\$;" \
    caz "$cale" fara_contoare 10 'PORTI_FARA_CONTOARE' "$AB_SIMPLU" 'INSERT INTO public.t_a VALUES (1);'
  # r6 (Jakarinos r5 P1): oprirea TEMPORARA (off -> scriere -> on). Rolul de livrare fara superuser nu poate: SET LOCAL = refuzat de
  # server (nimic comis); o functie preexistenta cu track_counts in configuratie (creata de superuser) = refuz; un drept SET acordat
  # rolului de livrare = refuz
  caz "$cale" contoare_set_local 10 'permission denied to set parameter "track_counts"' "$AB_SIMPLU" \
    "DO \$s\$ BEGIN PERFORM set_config('track_counts', 'off', true); END \$s\$; INSERT INTO public.t_a VALUES (1); DO \$s\$ BEGIN PERFORM set_config('track_counts', 'on', true); END \$s\$;"
  # contraexemplul r5, prin configuratia functiilor: doar functiile SECURITY DEFINER ale unui superuser pot aplica track_counts = off
  # (o functie a rolului de livrare cu aceasta configuratie e refuzata chiar de PostgreSQL la apel). Scrierea in t_a printr-o astfel de
  # functie, iar A (amanat) e si el una => nicio scriere numarata; refuz prin configuratie
  PRE_ADMIN="CREATE FUNCTION public.fn_scrie_fara_contoare() RETURNS void LANGUAGE sql SECURITY DEFINER SET track_counts = off AS \$f\$ INSERT INTO public.t_a VALUES (1) \$f\$; GRANT EXECUTE ON FUNCTION public.fn_scrie_fara_contoare() TO postgres; ALTER FUNCTION public.fn_tg_a() SECURITY DEFINER; ALTER FUNCTION public.fn_tg_a() OWNER TO supabase_admin; ALTER FUNCTION public.fn_tg_a() SET track_counts = off;" \
    caz "$cale" contoare_proconfig 10 'PORTI_FARA_CONTOARE' "$AB_SIMPLU" 'SELECT public.fn_scrie_fara_contoare();'
  # acelasi contraexemplu cu dreptul SET acordat rolului de livrare: off -> scriere -> on, si in migrare, si in A
  PRE_ADMIN="GRANT SET ON PARAMETER track_counts TO postgres;" \
    caz "$cale" contoare_drept 10 'PORTI_FARA_CONTOARE' \
    "$AB_B CREATE FUNCTION public.fn_tg_a() RETURNS trigger LANGUAGE plpgsql AS \$f\$ BEGIN PERFORM set_config('track_counts', 'off', true); SET CONSTRAINTS ALL DEFERRED; INSERT INTO public.t_b VALUES (1); PERFORM set_config('track_counts', 'on', true); RETURN NULL; END \$f\$; $AB_T" \
    "DO \$s\$ BEGIN PERFORM set_config('track_counts', 'off', true); END \$s\$; INSERT INTO public.t_a VALUES (1); DO \$s\$ BEGIN PERFORM set_config('track_counts', 'on', true); END \$s\$;"
  qa postgres "REVOKE SET ON PARAMETER track_counts FROM postgres" >/dev/null   # dreptul e pe cluster: scos imediat
  # r7 (Jakarinos r6 P1): rolul de livrare fara drept, dar cu acces la un rol NEsuperuser care are drept SET (apartenenta INHERIT FALSE,
  # SET TRUE): migrarea face SET ROLE + off -> scriere -> on, iar A e SECURITY DEFINER al acelui rol => refuz (ACL-ul parametrului nu e gol)
  PRE_ADMIN="GRANT SET ON PARAMETER track_counts TO r_contoare; GRANT r_contoare TO postgres WITH INHERIT FALSE, SET TRUE; GRANT USAGE ON SCHEMA public TO r_contoare; GRANT INSERT ON public.t_a, public.t_b, public.proba_porti TO r_contoare; ALTER FUNCTION public.fn_tg_a() SECURITY DEFINER; ALTER FUNCTION public.fn_tg_a() OWNER TO r_contoare;" \
    caz "$cale" contoare_rol_set 10 'PORTI_FARA_CONTOARE' \
    "$AB_B CREATE FUNCTION public.fn_tg_a() RETURNS trigger LANGUAGE plpgsql AS \$f\$ BEGIN PERFORM set_config('track_counts', 'off', true); SET CONSTRAINTS ALL DEFERRED; INSERT INTO public.t_b VALUES (1); PERFORM set_config('track_counts', 'on', true); RETURN NULL; END \$f\$; $AB_T" \
    "DO \$s\$ BEGIN SET ROLE r_contoare; PERFORM set_config('track_counts', 'off', true); INSERT INTO public.t_a VALUES (1); PERFORM set_config('track_counts', 'on', true); RESET ROLE; END \$s\$;"
  qa postgres "REVOKE SET ON PARAMETER track_counts FROM r_contoare; REVOKE r_contoare FROM postgres" >/dev/null
  # r7: sesiunea poate deveni superuser (apartenenta SET TRUE la supabase_admin) => refuz, chiar la fotografie
  PRE_ADMIN="GRANT supabase_admin TO postgres WITH INHERIT FALSE, SET TRUE;" \
    caz "$cale" contoare_membru_super 10 'PORTI_FARA_CONTOARE' - 'SELECT 1;'
  qa postgres "REVOKE supabase_admin FROM postgres" >/dev/null
  caz "$cale" exceptie 0 "PORTI_EXCEPTIE: porti inrosite cu exceptie declarata: fn_pa_porti_lipsa: lipsa A; motiv: $MOTIV" - \
    "INSERT INTO public.proba_porti VALUES ('pa', 'lipsa A');" --permite-porti-rosii fn_pa_porti_lipsa --motiv-porti-rosii "$MOTIV"
  caz "$cale" exceptie_alta 10 'PORTI_ROSII_NOI' - "INSERT INTO public.proba_porti VALUES ('pa', 'lipsa A');" --permite-porti-rosii fn_pb_porti_e1_lipsa --motiv-porti-rosii "$MOTIV"
  caz "$cale" exceptie_nefolosita 10 'PORTI_EXCEPTIE_NEFOLOSITA: exceptia declara porti care NU se inrosesc in aceasta livrare: fn_pb_porti_e1_lipsa' - \
    "INSERT INTO public.proba_porti VALUES ('pa', 'lipsa A');" --permite-porti-rosii fn_pa_porti_lipsa,fn_pb_porti_e1_lipsa --motiv-porti-rosii "$MOTIV"
done
if are G && [[ " $CAI " == *" cu "* ]]; then
  lipseste 'PORTI_EXCEPTIE:' "$D/inroseste_cu.log" 'fara exceptie nu apare NOTICE-ul exceptiei'
  contine "PORTI_INAINTE: 4 porti evaluate" "$D/verzi_neutra_cu.log" 'cu plafon: fotografia raportata (tranzactia proprie)'
fi

if are P; then
echo "P. plafonul: fotografia NU consuma plafonul (poarta lenta 0,7 s / evaluare, plafon 1200 ms)"
nou_db; q "$DB" "UPDATE public.proba_lent SET sec = 0.7" >/dev/null
printf '%s\n' "$MIG_GARDA" 'CREATE TABLE public.t_marcaj (id integer);' >"$D/mig/20990101a_lent.sql"
livra "$DB" "$D/mig/20990101a_lent.sql" 20990101000001 lent --plafon-tranzactie-ms 1200
egal 0 "$RC" 'poarta lenta, plafon 1200: aplicat (fotografia de 0,7 s e in afara plafonului)'
grep -o 'LIVRARE_TIMP[^,]*la [0-9]* ms' "$D/lent.log" | sed 's/^/      /'
nou_db; q "$DB" "UPDATE public.proba_lent SET sec = 0.7" >/dev/null
printf '%s\n' "$MIG_GARDA" 'SELECT pg_sleep(0.7);' 'CREATE TABLE public.t_marcaj (id integer);' >"$D/mig/20990101a_lent_control.sql"
s0="$(q "$DB" "$STARE_SQL")"
livra "$DB" "$D/mig/20990101a_lent_control.sql" 20990101000001 lent_control --plafon-tranzactie-ms 1200
egal 10 "$RC" 'CONTROL: +0,7 s in tranzactie (costul fotografiei daca ar fi fost inauntru) => depasit, NEAPLICAT'
contine 'terminating connection due to transaction timeout' "$D/lent_control.log" 'CONTROL: motivul = plafonul (serverul a inchis sesiunea)'
egal "$s0" "$(q "$DB" "$STARE_SQL")" 'CONTROL: nimic schimbat'
fi

if are L; then
echo "L. golul dintre fotografie si tranzactia plafonata"
nou_db
printf '%s\n' "$MIG_GARDA" 'CREATE TABLE public.t_marcaj (id integer);' >"$D/mig/20990101a_gol.sql"
SHA_G="$(sha256sum "$D/mig/20990101a_gol.sql" | cut -d' ' -f1)"
PSQL_BIN="$D/bin/psql_lf" bash "$RUNNER" --migrare "$D/mig/20990101a_gol.sql" --sha256 "$SHA_G" --versiune 20990101000001 \
  --tinta-db "$DB" --tinta-sistem "$SIS" --tinta-host 127.0.0.1 --tinta-port "$PORT" --user postgres --plafon-tranzactie-ms 5000 --genereaza-in "$D/gen" >"$D/gen.log" 2>&1
egal 40 "$?" 'fisierele livrarii generate (--genereaza-in)'
G=("${PS[@]}" -d "$DB")
"${G[@]}" -f "$D/gen/01_porti_inainte.sql" -c "INSERT INTO supabase_migrations.schema_migrations (version, name, statements) VALUES ('20990101000009', '20990101z_intrusa', '{}')" \
  -f "$D/gen/00_sesiune.sql" -f "$D/gen/5_mesaj.sql" -f "$D/gen/9_reset.sql" >"$D/gol.log" 2>&1
egal 3 "$?" 'o livrare intre fotografie si tranzactie: psql oprit (eroare in mesaj)'
contine 'PORTI_ISTORIC_SCHIMBAT' "$D/gol.log" 'refuz PORTI_ISTORIC_SCHIMBAT'
egal 'f|1' "$(q "$DB" "SELECT to_regclass('public.t_marcaj') IS NOT NULL, (SELECT count(*) FROM supabase_migrations.schema_migrations)")" 'nimic comis (doar livrarea intrusa)'
# aceeasi baza (1_pre din mesaj cere baza tinta): mesajul fara fotografia de dinainte, pe o sesiune noua
"${PS[@]}" -d "$DB" -f "$D/gen/00_sesiune.sql" -f "$D/gen/5_mesaj.sql" -f "$D/gen/9_reset.sql" >"$D/fara_ina.log" 2>&1
egal 3 "$?" 'mesajul fara fotografie: psql oprit'
contine 'PORTI_FARA_INAINTE' "$D/fara_ina.log" 'refuz PORTI_FARA_INAINTE'
egal 'f|1' "$(q "$DB" "SELECT to_regclass('public.t_marcaj') IS NOT NULL, (SELECT count(*) FROM supabase_migrations.schema_migrations)")" 'nimic comis'
fi

if are S; then
echo "S. fotografia + amprenta istoricului din ACELASI snapshot (scriitor necoordonat care comite in timpul fotografiei; Jakarinos r1 P1)"
# pa rosie cu A; migrarea reintroduce A. Un scriitor EXTERN (fara lock-ul runnerului) repara A si inregistreaza o migrare CAT TIMP
# fotografia ruleaza (poarta lenta 1,5 s, evaluata inaintea lui pa). Cu fotografia si amprenta din snapshot-uri diferite, A ar parea
# „deja rosie” si istoricul „neschimbat” => livrarea ar trece; corect: PORTI_ISTORIC_SCHIMBAT.
nou_db; S_DB="$DB"
q "$S_DB" "UPDATE public.proba_lent SET sec = 1.5; INSERT INTO public.proba_porti VALUES ('pa', 'A')" >/dev/null
printf '%s\n' "$MIG_GARDA" 'CREATE TABLE public.t_marcaj (id integer);' "INSERT INTO public.proba_porti VALUES ('pa', 'A');" >"$D/mig/20990101a_snapshot.sql"
( livra "$S_DB" "$D/mig/20990101a_snapshot.sql" 20990101000001 snapshot --plafon-tranzactie-ms 5000; echo "$RC" >"$D/snapshot.rc" ) & P_S=$!
b=1; for i in $(seq 1 300); do
  [ "$(q "$S_DB" "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event = 'PgSleep' AND query LIKE '%porti_ina_%'")" = 1 ] && { b=0; break; }
  sleep 0.05
done
ok "$b" 'bariera: fotografia portilor e in curs (poarta lenta doarme in instructiunea fotografiei)'
q "$S_DB" "BEGIN; INSERT INTO supabase_migrations.schema_migrations (version, name, statements) VALUES ('20990101000009', '20990101z_externa', '{}'); DELETE FROM public.proba_porti WHERE functie = 'pa'; COMMIT" >"$D/snapshot_extern.log"
wait "$P_S"
egal 10 "$(cat "$D/snapshot.rc")" 'scriitorul extern a comis in timpul fotografiei: livrarea refuzata'
contine 'PORTI_ISTORIC_SCHIMBAT' "$D/snapshot.log" 'motivul: istoricul difera de cel din snapshot-ul fotografiei'
egal 'f|0' "$(q "$S_DB" "SELECT to_regclass('public.t_marcaj') IS NOT NULL, (SELECT count(*) FROM public.proba_porti WHERE functie = 'pa')")" 'nimic comis (A ramane reparata)'
fi

if are A; then
echo "A. alarma 20270309a prin runnerul real"
nou_db; A="$DB"
q "$A" "INSERT INTO public.proba_porti VALUES ('pa', 'L1')" >/dev/null
livra "$A" "$MIG_A" 20270309120000 alarma_aplica
egal 0 "$RC" 'aplicarea 20270309a'
contine 'PORTI_DUPA: 4 porti evaluate dupa migrare; rosii: fn_pa_porti_lipsa' "$D/alarma_aplica.log" 'garda portilor a rulat si pe livrarea alarmei'
contine 'GATE 0e: 0 funcții expuse' "$D/alarma_aplica.log" 'gate 0e verde dupa alarma'
livra "$A" "$MIG_A" 20270309120000 alarma_a_doua
egal 11 "$RC" 'a doua aplicare = DEJA INREGISTRATA (nu se reaplica)'
OWN="SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);"
NON="SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);"
ca() { "${PS[@]}" -d "$A" -tA -c "$1" -c "$2" 2>&1 | tr -d '\r' | tail -n 1; }
egal 'verificarea_portilor|neverificat||t' "$(ca "$OWN" "SELECT functie, stare, rosu_din, verificat_la IS NULL FROM public.v_porti_alerte")" 'owner, nicio verificare: un rand „neverificat” (necunoscut != verde)'
R_NON="$("${PS[@]}" -d "$A" -tA -c "$NON" -c "SELECT count(*) FROM public.v_porti_alerte" 2>&1 | tr -d '\r')"
[[ "$R_NON" == *'doar owner-ul vede alarma portilor'* ]]; ok $? 'non-owner: refuz (doar owner-ul)'
R_ANON="$("${PS[@]}" -d "$A" -tA -c "SET ROLE anon" -c "SELECT count(*) FROM public.v_porti_alerte" 2>&1 | tr -d '\r')"
[[ "$R_ANON" == *'permission denied'* ]]; ok $? 'anon: fara drept pe vedere'
R_TAB="$("${PS[@]}" -d "$A" -tA -c "$OWN" -c "SELECT count(*) FROM public.porti_stare" 2>&1 | tr -d '\r')"
[[ "$R_TAB" == *'permission denied'* ]]; ok $? 'owner: tabelul direct NU (doar prin vedere)'
R_VER="$("${PS[@]}" -d "$A" -tA -c "$OWN" -c "SELECT count(*) FROM public.fn_porti_verifica()" 2>&1 | tr -d '\r')"
[[ "$R_VER" == *'permission denied'* ]]; ok $? 'authenticated: fn_porti_verifica NU'
egal 'fn_lent_porti_lipsa|verde|false,fn_pa_porti_lipsa|rosu|true,fn_pb_porti_e1_lipsa|verde|false,fn_pc_porti_lipsa_x|verde|false' \
  "$(q "$A" "SELECT string_agg(functie || '|' || stare || '|' || schimbat, ',' ORDER BY functie) FROM public.fn_porti_verifica()")" 'prima verificare (postgres)'
egal 'fn_pa_porti_lipsa||rosu|{L1}' "$(q "$A" "SELECT string_agg(functie || '|' || coalesce(stare_veche, '') || '|' || stare_noua || '|' || lipsuri::text, ',' ORDER BY id) FROM public.porti_jurnal")" 'jurnal: doar tranzitia pa (verzile noi nu se noteaza)'
egal 'fn_pa_porti_lipsa|rosu|{L1}|true' "$(ca "$OWN" "SELECT string_agg(functie || '|' || stare || '|' || lipsuri::text || '|' || (rosu_din IS NOT NULL), ',') FROM public.v_porti_alerte")" 'owner: vede pa rosie, fara „neverificat”'
RD1="$(q "$A" "SELECT rosu_din FROM public.porti_stare WHERE functie = 'fn_pa_porti_lipsa'")"
q "$A" "SELECT count(*) FROM public.fn_porti_verifica()" >/dev/null
egal '1|'"$RD1" "$(q "$A" "SELECT (SELECT count(*) FROM public.porti_jurnal), (SELECT rosu_din FROM public.porti_stare WHERE functie = 'fn_pa_porti_lipsa')")" 'a doua verificare fara schimbare: jurnal neschimbat, rosu_din pastrat'
q "$A" "INSERT INTO public.proba_porti VALUES ('pa', 'L2'); SELECT count(*) FROM public.fn_porti_verifica()" >/dev/null
egal "2|rosu|rosu|{L1,L2}|$RD1" "$(q "$A" "SELECT (SELECT count(*) FROM public.porti_jurnal), j.stare_veche, j.stare_noua, j.lipsuri, (SELECT rosu_din FROM public.porti_stare WHERE functie = 'fn_pa_porti_lipsa') FROM public.porti_jurnal j ORDER BY j.id DESC LIMIT 1")" 'lipsa noua: tranzitie rosu -> rosu in jurnal, rosu_din pastrat'
q "$A" "DELETE FROM public.proba_porti; SELECT count(*) FROM public.fn_porti_verifica()" >/dev/null
egal '3|rosu|verde|{}|t' "$(q "$A" "SELECT (SELECT count(*) FROM public.porti_jurnal), j.stare_veche, j.stare_noua, j.lipsuri, (SELECT rosu_din IS NULL FROM public.porti_stare WHERE functie = 'fn_pa_porti_lipsa') FROM public.porti_jurnal j ORDER BY j.id DESC LIMIT 1")" 'reparata: rosu -> verde, rosu_din NULL'
egal '' "$(ca "$OWN" "SELECT string_agg(functie, ',') FROM public.v_porti_alerte")" 'owner: nicio alerta cand toate sunt verzi si verificarea e recenta'
q "$A" "DROP FUNCTION public.fn_pb_porti_e1_lipsa(); CREATE OR REPLACE FUNCTION public.fn_pc_porti_lipsa_x() RETURNS text[] LANGUAGE plpgsql STABLE AS \$f\$ BEGIN RAISE EXCEPTION 'stricat'; END \$f\$; SELECT count(*) FROM public.fn_porti_verifica()" >/dev/null
egal 'fn_pb_porti_e1_lipsa|absenta|{"PORTI_GARDA:functia portii a disparut"},fn_pc_porti_lipsa_x|eroare|{"PORTI_GARDA:eroare P0001"}' \
  "$(ca "$OWN" "SELECT string_agg(functie || '|' || stare || '|' || lipsuri::text, ',' ORDER BY functie) FROM public.v_porti_alerte")" 'functie stearsa = absenta, exceptie = eroare (owner le vede)'
q "$A" "UPDATE public.porti_stare SET verificat_la = now() - interval '3 hours'" >/dev/null
egal 'fn_pb_porti_e1_lipsa,fn_pc_porti_lipsa_x,verificarea_portilor' "$(ca "$OWN" "SELECT string_agg(functie, ',' ORDER BY functie) FROM public.v_porti_alerte")" 'verificare veche de 3 ore: apare „neverificat”'
# CONCURENTA (r2, Jakarinos r1 L25: bariere deterministe, nu sleep): o tranzitie in asteptare (pa rosie), doua sesiuni reale.
#   bariera 1: A tine lock-ul consultativ al verificarii (pg_locks, granted, alt pid); abia apoi porneste B;
#   bariera 2: B ASTEAPTA lock-ul consultativ (pg_stat_activity: wait_event_type Lock / advisory) cat timp A e deschisa.
q "$A" "INSERT INTO public.proba_porti VALUES ('pa', 'C1')" >/dev/null
J0="$(q "$A" "SELECT count(*) FROM public.porti_jurnal WHERE functie = 'fn_pa_porti_lipsa'")"
( "${PS[@]}" -d "$A" -tA -c "BEGIN; SELECT count(*) FROM public.fn_porti_verifica(); SELECT pg_sleep(4); COMMIT;" >"$D/conc_a.log" 2>&1 ) & PA=$!
b1=1; for i in $(seq 1 200); do
  [ "$(q "$A" "SELECT count(*) FROM pg_locks l JOIN pg_stat_activity s ON s.pid = l.pid WHERE l.locktype = 'advisory' AND l.granted AND s.datname = current_database() AND l.pid <> pg_backend_pid()")" = 1 ] && { b1=0; break; }
  sleep 0.05
done
ok "$b1" 'concurenta, bariera 1: sesiunea A tine lock-ul consultativ al verificarii'
( "${PS[@]}" -d "$A" -tA -c "SELECT count(*) FROM public.fn_porti_verifica();" >"$D/conc_b.log" 2>&1 ) & PB=$!
b2=1; for i in $(seq 1 200); do
  [ "$(q "$A" "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND wait_event = 'advisory'")" = 1 ] && { b2=0; break; }
  sleep 0.05
done
ok "$b2" 'concurenta, bariera 2: sesiunea B asteapta lock-ul (A inca deschisa)'
egal 0 "$(q "$A" "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND state = 'idle in transaction (aborted)'")" 'concurenta: nicio sesiune abandonata'
wait "$PA"; RA=$?; wait "$PB"; RB=$?
egal '0|0' "$RA|$RB" 'concurenta: ambele sesiuni terminate fara eroare'
egal "$((J0 + 1))" "$(q "$A" "SELECT count(*) FROM public.porti_jurnal WHERE functie = 'fn_pa_porti_lipsa'")" 'concurenta: O singura tranzitie in jurnal (B a asteptat lock-ul si a vazut starea comisa de A)'
# PARITATEA evaluarii: functia din BD = functia temporara generata de runner (aceeasi biblioteca), pe aceleasi porti
( . "$ROOT/scripts/livrare_porti.sh"; porti_eval_sql 00000000000000aa ) >"$D/eval_tmp.sql"
"${PS[@]}" -d "$A" -tA -f "$D/eval_tmp.sql" -c "SELECT (SELECT array_agg(f.functie || '=' || f.element ORDER BY f.functie, f.element) FROM public.fn_porti_evalueaza() f) = (SELECT array_agg(t.functie || '=' || t.element ORDER BY t.functie, t.element) FROM pg_temp.porti_eval_00000000000000aa() t),(SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.fn_porti_evalueaza()'::regprocedure) = (SELECT md5(prosrc) FROM pg_proc WHERE proname = 'porti_eval_00000000000000aa')" >"$D/paritate.log" 2>&1
egal 't|t' "$(tr -d '\r' <"$D/paritate.log" | tail -n 1)" 'paritate: acelasi rezultat si acelasi corp (BD vs runner)'
# REVENIREA: cu randuri = refuz, nimic schimbat
SA0="$(q "$A" "SELECT md5(concat_ws('|', (SELECT string_agg(functie || stare || lipsuri::text, ',' ORDER BY functie) FROM public.porti_stare), (SELECT count(*) FROM public.porti_jurnal), to_regclass('public.v_porti_alerte')))")"
# programarea periodica pornita (pg_cron simulat: schema cron + cron.job cu comanda) => refuz, INAINTEA verificarii datelor
q "$A" "CREATE SCHEMA cron; CREATE TABLE cron.job (jobid integer, command text); INSERT INTO cron.job VALUES (1, 'SELECT public.fn_porti_verifica()')" >/dev/null
livra "$A" "$REV_A" 20270309120001 alarma_revenire_cron
egal 10 "$RC" 'revenirea cu programarea pg_cron activa = refuz'
contine 'o programare pg_cron cheama inca fn_porti_verifica' "$D/alarma_revenire_cron.log" 'motivul: programarea se opreste intai'
q "$A" "DROP SCHEMA cron CASCADE" >/dev/null
livra "$A" "$REV_A" 20270309120001 alarma_revenire_refuz
egal 10 "$RC" 'revenirea cu stare / jurnal = refuz'
contine 'porti_stare / porti_jurnal au randuri' "$D/alarma_revenire_refuz.log" 'motivul refuzului'
egal "$SA0" "$(q "$A" "SELECT md5(concat_ws('|', (SELECT string_agg(functie || stare || lipsuri::text, ',' ORDER BY functie) FROM public.porti_stare), (SELECT count(*) FROM public.porti_jurnal), to_regclass('public.v_porti_alerte')))")" 'revenirea refuzata: nimic schimbat'
q "$A" "TRUNCATE public.porti_jurnal, public.porti_stare" >/dev/null
livra "$A" "$REV_A" 20270309120001 alarma_revenire
egal 0 "$RC" 'revenirea pe tabele goale'
egal '|||0' "$(q "$A" "SELECT to_regclass('public.porti_stare'), to_regclass('public.porti_jurnal'), to_regclass('public.v_porti_alerte'), (SELECT count(*) FROM pg_proc WHERE proname IN ('fn_porti_evalueaza', 'fn_porti_verifica', 'fn_porti_alerte'))")" 'revenirea a scos tot'
# REAPLICAREA (pe clona: dupa revenire istoricul se curata de coordonatoare; aici la fel, manual)
q "$A" "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270309120000', '20270309120001')" >/dev/null
livra "$A" "$MIG_A" 20270309120000 alarma_reaplica
egal 0 "$RC" 'reaplicarea 20270309a'
egal 'verificarea_portilor|neverificat' "$(ca "$OWN" "SELECT functie, stare FROM public.v_porti_alerte")" 'dupa reaplicare: alarma functioneaza (owner, „neverificat”)'
fi

echo
if [ "$esec" = 0 ]; then echo "PROBA PORTI: TOATE ASTEPTARILE OK"; else echo "PROBA PORTI: $esec ASTEPTARI NU"; fi
