#!/usr/bin/env bash
# Proba pe CLONA pentru 20270315a (Marketing: drepturi + postari libere + clip), prin runner-ul REAL (scripts/livrare_migrare.sh). DOAR pe clona:
# MK_CLONA=da obligatoriu; system_identifier dat ca argument si verificat INAINTE de orice scriere.
# NU depinde de finalurile de linie: orice iesire psql trece prin q() / curat(), care scot CR-urile (psql pe Windows scrie CRLF); fisierele SQL
# sunt LF (.gitattributes) si se refuza daca au CR; sha256 se calculeaza pe fisierul exact dat runner-ului.
#   P. pre-verificari (nimic scris): clona corecta, 20270315a neaplicata, istoricul runner-ului fara 20270315*, nicio postare fara santier
#      (PRE-ul migrarii o refuza; decizie separata), starea de pornire.
#   1. aplicare -> testul SQL (esec=0) -> a doua aplicare refuzata (11) -> revenire (cod 0 + starea de pornire) -> curatarea istoricului ->
#      reaplicare -> testul SQL.
#   2. concurenta reala (doua sesiuni psql), fixture SINTETIC comis (un santier TEST-MK-315A-<RUN>, o postare aprobata): A ia postarea in
#      publicare (ca meta-publish: UPDATE ... WHERE status = 'aprobata') si tine tranzactia; B face acelasi pas (butonul + cron-ul simultan)
#      -> asteapta; A comite -> B = 0 randuri (o singura incercare de publicare).
#   3. curatarea (si la eroare): sterge DOAR randurile cu RUN, revine si sterge istoricul DOAR dupa o revenire verificata (cod 0 + starea de
#      pornire). Revenire picata = istoricul ramane, iesire 3.
# Utilizare: MK_CLONA=da supabase/tests/20270315a_marketing_clona.sh <dir_jurnal> <system_identifier> [host] [port]
# Iesire: 0 = PROBA VERDE; 1 = proba picata, clona la loc; 3 = clona NU e la loc. Ultima linie a jurnalului poarta codul ("[iesire N]").
set -u
J=${1:-}; SIST=${2:-}; H=${3:-127.0.0.1}; P=${4:-5434}
[ -n "$J" ] || { echo "PICAT: lipseste <dir_jurnal> [iesire 1]" >&2; exit 1; }
{ mkdir -p "$J" && LOG="$J/proba_20270315a.log" && : > "$LOG"; } 2>/dev/null || { echo "PICAT: dosarul de jurnal '$J' nu se poate scrie [iesire 1]" >&2; exit 1; }
log(){ echo "[$(date +%H:%M:%S)] $*" | tee -a "$LOG"; }
iesi(){ local c=$1; shift; log "$* [iesire $c]"; exit "$c"; }
[ "${MK_CLONA:-}" = da ] || iesi 1 "PICAT: seteaza MK_CLONA=da (doar pe clona) - nimic atins"
[[ "$SIST" =~ ^[0-9]+$ ]] || iesi 1 "PICAT: lipseste sau nu e numeric <system_identifier> al clonei - nimic atins"
[[ "$P" =~ ^[0-9]+$ ]] || iesi 1 "PICAT: portul '$P' nu e numeric - nimic atins"
unset PGPASSWORD; export PGCLIENTENCODING=UTF8
CR=$(printf '\r')
q(){ local o rc; o=$(psql -X -q -At -v ON_ERROR_STOP=1 -h "$H" -p "$P" -U postgres -d postgres "$@"); rc=$?; printf '%s' "${o//$CR/}"; return $rc; }
curat(){ tr -d '\r' < "$1"; }
M=supabase/migrations/20270315a_marketing_drepturi_media.sql; R=supabase/revenire/20270315a_marketing_drepturi_media_ROLLBACK.sql
T=supabase/tests/20270315a_marketing.test.sql; F_STARE=supabase/tests/20270315a_marketing_stare.sql
VM=20270315100000; VR=20270315100001
for f in "$M" "$R" "$T" "$F_STARE"; do
  [ -f "$f" ] || iesi 1 "PICAT: lipseste $f (ruleaza din radacina repo-ului) - nimic atins"
  [ -z "$(tr -cd '\r' < "$f")" ] || iesi 1 "PICAT: $f are CR (checkout CRLF); refa-l cu finaluri LF (.gitattributes) - nimic atins"
done
run(){ bash scripts/livrare_migrare.sh --migrare "$1" --sha256 "$(sha256sum "$1" | cut -d' ' -f1)" --versiune "$2" --tinta-db postgres --tinta-sistem "$SIST" \
    --tinta-host "$H" --tinta-port "$P" --user postgres >>"$LOG" 2>&1; local rc=$?
  echo "[runner ${1##*/} v$2 -> cod $rc]" >> "$LOG"; echo $rc; }
istoric(){ q -c "SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')"; }
aplicata(){ q -c "SELECT (to_regprocedure('public.fn_marketing_postari_reguli()') IS NOT NULL)::text"; }
stare(){ q -f "$F_STARE"; }
testsql(){ psql -X -q -v ON_ERROR_STOP=1 -h "$H" -p "$P" -U postgres -d postgres -c "SET clona.da = 'da'" -f "$T" > "$J/test_$1.out" 2>&1; local rc=$?
  curat "$J/test_$1.out" | grep -E 'NOTICE:  NU ' >> "$LOG"; curat "$J/test_$1.out" | grep -E 'TEST 20270315a: verificari=' | tail -1 >> "$LOG"
  [ $rc -eq 0 ] && curat "$J/test_$1.out" | grep -qE 'TEST 20270315a: verificari=[0-9]+ esec=0$'; }

# ---------- P. pre-verificari: NIMIC scris ----------
[ "$(q -c "SELECT system_identifier FROM pg_control_system()")" = "$SIST" ] || iesi 1 "PICAT: nu e clona ceruta ($SIST) - nimic atins"
[ "$(aplicata)" = false ] || iesi 1 "PICAT: 20270315a e deja aplicata pe clona - nimic atins"
[ "$(istoric)" = 0 ] || iesi 1 "PICAT: istoricul runner-ului are deja $VM / $VR - nimic atins"
FARA=$(q -c "SELECT count(*) FROM public.marketing_postari WHERE site_id IS NULL") || iesi 1 "PICAT: marketing_postari nu se poate citi - nimic atins"
[ "$FARA" = 0 ] || iesi 1 "PICAT: $FARA postari fara santier (migrarea le refuza; decizie separata) - nimic atins"
RUN=$(q -c "SELECT substr(md5(random()::text || clock_timestamp()::text), 1, 6)")
[[ "$RUN" =~ ^[0-9a-f]{6}$ ]] || iesi 1 "PICAT: identificatorul rularii - nimic atins"
S0=$(stare) || iesi 1 "PICAT: starea de pornire nu se poate citi - nimic atins"
log "pornire: RUN=$RUN, starea de pornire citita"

curatare(){
  q -c "DELETE FROM public.marketing_postari WHERE site_id IN (SELECT id FROM public.sites WHERE name = 'TEST-MK-315A-$RUN');
        DELETE FROM public.marketing_santiere WHERE site_id IN (SELECT id FROM public.sites WHERE name = 'TEST-MK-315A-$RUN');
        UPDATE public.sites SET proiect_id = NULL WHERE name = 'TEST-MK-315A-$RUN';
        DELETE FROM public.executie_proiecte WHERE site_id IN (SELECT id FROM public.sites WHERE name = 'TEST-MK-315A-$RUN');
        DELETE FROM public.sites WHERE name = 'TEST-MK-315A-$RUN'" >>"$LOG" 2>&1 || log "curatare: fixture-ul nu s-a sters"
  if [ "$(aplicata)" = true ]; then
    [ "$(run "$R" "$VR")" = 0 ] || iesi 3 "CLONA NU E LA LOC: revenirea a picat (istoricul ramane)"
  fi
  [ "$(stare)" = "$S0" ] || iesi 3 "CLONA NU E LA LOC: starea difera de pornire (istoricul ramane)"
  q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')" >>"$LOG" 2>&1 || iesi 3 "CLONA: istoricul nu s-a curatat"
}
trap 'log "intrerupere"; curatare; iesi 1 "PICAT (intrerupt), clona la loc"' INT TERM

# ---------- 1. aplicare, test, revenire, reaplicare ----------
[ "$(run "$M" "$VM")" = 0 ] || { curatare; iesi 1 "PICAT: aplicarea"; }
testsql 1 || { curatare; iesi 1 "PICAT: testul SQL dupa aplicare"; }
[ "$(run "$M" "$VM")" = 11 ] || { curatare; iesi 1 "PICAT: a doua aplicare nu a fost refuzata cu 11"; }
[ "$(run "$R" "$VR")" = 0 ] || iesi 3 "CLONA NU E LA LOC: prima revenire a picat"
[ "$(stare)" = "$S0" ] || iesi 3 "CLONA NU E LA LOC: dupa revenire starea difera de pornire"
q -c "DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('$VM','$VR')" >>"$LOG" 2>&1 || iesi 3 "CLONA: istoricul nu s-a curatat"
[ "$(run "$M" "$VM")" = 0 ] || { curatare; iesi 1 "PICAT: reaplicarea"; }
testsql 2 || { curatare; iesi 1 "PICAT: testul SQL dupa reaplicare"; }
log "1. aplicare / test / revenire / reaplicare / test: verde"

# ---------- 2. concurenta: o singura incercare de publicare ----------
PID=$(q -c "INSERT INTO public.sites (name) VALUES ('TEST-MK-315A-$RUN') RETURNING id") || { curatare; iesi 1 "PICAT: fixture santier"; }
q -c "INSERT INTO public.marketing_santiere (site_id, postabil) VALUES ($PID, true)" >>"$LOG" 2>&1 || { curatare; iesi 1 "PICAT: fixture santier postabil"; }
POST=$(q -c "INSERT INTO public.marketing_postari (site_id, text_postare, status, aprobat_la) VALUES ($PID, 'proba concurenta $RUN', 'aprobata', now()) RETURNING id") \
  || { curatare; iesi 1 "PICAT: fixture postare"; }
CLAIM="UPDATE public.marketing_postari SET status = 'in_publicare', publicare_incercare = gen_random_uuid(), publicare_inceput_la = now() WHERE id = $POST AND status = 'aprobata' RETURNING 'luat'"
psql -X -q -At -v ON_ERROR_STOP=1 -h "$H" -p "$P" -U postgres -d postgres -c "SET application_name = 'mk315a_a_$RUN'" \
  -c "BEGIN; SET LOCAL ROLE service_role; $CLAIM; SELECT pg_sleep(6); COMMIT;" > "$J/a.out" 2>&1 &
PA=$!
sleep 2
psql -X -q -At -v ON_ERROR_STOP=1 -h "$H" -p "$P" -U postgres -d postgres -c "SET application_name = 'mk315a_b_$RUN'" \
  -c "BEGIN; SET LOCAL ROLE service_role; $CLAIM; COMMIT;" > "$J/b.out" 2>&1 &
PB=$!
sleep 1
ASTEAPTA=$(q -c "SELECT count(*) FROM pg_stat_activity WHERE application_name = 'mk315a_b_$RUN' AND wait_event_type = 'Lock'")
wait $PA; RA=$?; wait $PB; RB=$?
LA=$(curat "$J/a.out" | grep -c '^luat$'); LB=$(curat "$J/b.out" | grep -c '^luat$')
log "2. A rc=$RA luat=$LA; B rc=$RB luat=$LB; B a asteptat lacatul: $ASTEAPTA"
{ [ $RA -eq 0 ] && [ $RB -eq 0 ] && [ "$LA" = 1 ] && [ "$LB" = 0 ] && [ "$ASTEAPTA" = 1 ]; } || { curatare; iesi 1 "PICAT: concurenta (a doua incercare de publicare nu trebuia sa treaca)"; }

# ---------- 3. curatarea ----------
curatare
iesi 0 "PROBA VERDE 20270315a (aplicare, test, revenire, reaplicare, concurenta; clona la loc)"
