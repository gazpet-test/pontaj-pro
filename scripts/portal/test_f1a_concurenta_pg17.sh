#!/usr/bin/env bash
# Proba de CONCURENTA a migrarii 20270305a (portal angajat F1a): DOUA sesiuni psql REALE, cu bariera explicita, pe un cluster PostgreSQL >= 17
# COMPLET DISPENSABIL. PGlite (o singura conexiune) nu poate proba asta (scripts/pglite/test_portal_f1a_local.mjs face restul, secvential).
# Tiparul (bariera prin marcaje \warn, fara sleep) = supabase/tests/20261131h_redari_mail_f2b_concurenta.sh (Jakarinos #1134 r2).
#
# CE ATINGE (exact):
#   * BAZA: creeaza baza <nume_baza_noua> (refuza daca exista) si o STERGE la final (DROP DATABASE ... WITH (FORCE)), si la intrerupere (trap).
#   * ROLURI la nivel de CLUSTER: fixture-ul creeaza, DOAR daca lipsesc, anon, authenticated, service_role, authenticator, supabase_auth_admin, teren;
#     scriptul noteaza INAINTE care lipsesc si le STERGE la final doar pe acelea. De aceea ruleaza DOAR cu F1A_CLUSTER_DISPENSABIL=da:
#     NU pe clona de productie, NU pe un cluster folosit la altceva.
#   * FISIERE: un folder temporar (mktemp -d) cu fixture-ul si jurnalele sesiunilor; sters la final.
#   * RETEA: doar conexiunile psql la cluster. Niciun apel extern, niciun mesaj.
# CE NU FACE: regresiile pe clona completa (aplicare -> revenire -> reaplicare pe schema de productie, prin runner) sunt pasul SEPARAT al coordonatorului.
#
# CUM SE RULEAZA (coordonatorul; cere bash >= 4 (coproc), psql >= 13 in PATH, conectare ca superuser postgres, node cu PGlite in .tmp/pglite sau la radacina):
#   F1A_CLUSTER_DISPENSABIL=da PGHOST=... PGPORT=... PGUSER=postgres PGPASSWORD=... bash scripts/portal/test_f1a_concurenta_pg17.sh <nume_baza_noua>
#   Iesire: 0 = toate asteptarile se tin si curatenia a reusit; 1 = cel putin o asteptare nu se tine; 2 = refuz / folosire gresita.
#
# SCENARII (asteptarile scrise de mana, din spec 4.1 / 4.2; id-urile = cele din fixture-ul probei PGlite):
#   S1  doi operatori HR reasigneaza simultan aceeasi cerere (au vazut versiunea 1): A (HR1) tine randul; B (HR2) cu lock_timeout 1 s -> 55P03;
#       A COMMIT; B din nou -> PT409 (conflict, nimic suprascris); aprobatorul = cel pus de A, versiunea 2.
#   S2  depunere vs schimbarea MP-ului pe proiect: A (angajatul 100) depune si tine executie_proiecte FOR SHARE; B UPDATE mp_employee_id -> 55P03;
#       A COMMIT -> aprobatorul inghetat = MP1; B din nou trece; cererea ramane la MP1 (risc acceptat D13: MP1 o vede pana la reasignare), MP2 nu o vede.
#   S3  depunere vs legatura santier -> proiect: B UPDATE sites.proiect_id -> 55P03 cat A tine santierul.
#   S4  depunere vs profilul MP: B UPDATE profiles.employee_id al MP-ului -> 55P03 cat A tine profilul; dupa COMMIT, o blocare a contului MP
#       (auth.users.banned_until) NU e serializata, dar decizia MP o re-verifica: MP1 blocat -> 42501.
#   S5  depunere vs pontaj (NESERIALIZAT, spec 4.1): B insereaza un pontaj pe alt santier in timp ce A tine lock-urile -> trece imediat (00000);
#       rutarea lui A ramane cea din instantaneul ei (MP1, mp_din_pontaj).
#   S6  aceeasi cheie de idempotenta trimisa de doua ori in paralel: B asteapta lock-ul persoanei (55P03 cu 1 s); A COMMIT; B din nou -> aceeasi
#       cerere (deja = true), un singur rand.
#   S7  limita de 10 observatii / zi: angajatul are 9; A depune a 10-a si tine lock-ul persoanei; B (a 11-a, alta cheie) -> 55P03; A COMMIT;
#       B din nou -> PT429; exact 10 randuri azi.
#   S8  decizia MP vs reasignarea HR: A (HR1) reasigneaza MP1 -> MP2 si tine randul; B (MP1) decide pe versiunea vazuta -> 55P03; A COMMIT;
#       B din nou -> 42501 (MP1 nu mai e aprobatorul, refuz generic); MP2 pe versiunea noua -> aprobata_mp.
#   R1-R3 (INVERSE, Jakarinos r1 P2): modificarea e deschisa INTAI in A (MP-ul proiectului / legatura santier -> proiect / profilul MP);
#       depunerea porneste IN FUNDAL si ASTEAPTA lock-ul (verificat in pg_stat_activity, fara sleep); A COMMIT; depunerea trebuie sa fi
#       citit valoarea NOUA (MP2 / MP2 / HR fara MP vechi). Dovedeste citirea dupa lock, nu doar pastrarea lock-urilor.
#   R4  stergerea pontajului in timpul depunerii: nu asteapta; rutarea ramane instantaneul depunerii (spec 4.1, risc acceptat).
#   S9  HR creeaza o cerere pentru 101 (triggerul tine lock-ul persoanei); depunerea din portal pentru acelasi interval asteapta -> PT409.
#   S10 depunerea din portal tine lock-ul persoanei; HR muta perioada altei cereri a aceleiasi persoane peste ea -> asteapta -> PT409.
#   S11 A tine observatia; preluarea HR2 asteapta IN FUNDAL; A retrage dreptul HR al lui HR2 si COMMIT -> 42501, observatia si jurnalul neschimbate.
#   S12 la fel pentru decizia HR pe o cerere de concediu (fn_concediu_hr_decide) -> 42501, cererea neschimbata.
#   S13 A depune pentru 100 si tine lock-ul persoanei; a doua depunere a lui 100 asteapta IN FUNDAL; A revoca contul teren si COMMIT ->
#       depunerea care astepta -> 42501 (contul reverificat dupa lock), nicio cerere scrisa. S13b: la fel pentru observatie (nici notificari).
#   S14 A tine lock-ul persoanei (depunere); HR2 muta perioada altei cereri a aceleiasi persoane FARA suprapunere, in fundal: triggerul
#       asteapta lock-ul persoanei; A retrage dreptul HR al lui HR2 si COMMIT -> 42501 (autorizarea evaluata dupa lock-ul persoanei).
#   S15 crearea HR asteapta lock-ul persoanei in trigger; dreptul HR retras -> 42501, nimic scris.
#   S16 / S17 profilul referit de scriere (preluat_de / semnat_mp_de = HR2) blocat FOR UPDATE de A; apelul HR2 asteapta in trigger (FOR KEY
#       SHARE luat inaintea autorizarii); A retrage dreptul si COMMIT -> 42501, observatia / cererea si jurnalul neschimbate.
#   S18 anularea proprie asteapta in trigger profilul aprobatorului (blocat de A); A revoca contul teren si COMMIT -> 42501, nimic schimbat.
#   S9 / S10 folosesc acelasi apel B in fundal (nu un apel nou dupa 55P03): dupa deblocare, apelul reciteste si refuza suprapunerea.
set -u
set -o pipefail

if [ "${F1A_CLUSTER_DISPENSABIL:-}" != "da" ]; then
  echo "refuz: scriptul creeaza / sterge o baza si poate crea roluri la nivel de CLUSTER; ruleaza-l DOAR pe un cluster dispensabil, cu F1A_CLUSTER_DISPENSABIL=da" >&2
  exit 2
fi
if [ $# -ne 1 ] || ! [[ "$1" =~ ^[a-z][a-z0-9_]{2,40}$ ]]; then echo "folosire: F1A_CLUSTER_DISPENSABIL=da $0 <nume_baza_noua (a-z0-9_)>" >&2; exit 2; fi
BAZA="$1"
RADACINA="$(cd "$(dirname "$0")/../.." && pwd)"
MIG="$RADACINA/supabase/migrations/20270305a_portal_f1a_concediu_observatii.sql"
[ -r "$MIG" ] || { echo "migrarea lipseste: $MIG" >&2; exit 2; }

PSM=(psql -X -q -w -v ON_ERROR_STOP=1 -d postgres)
VERS_CLIENT="$(psql --version 2>/dev/null | sed -n 's/^psql (PostgreSQL) \([0-9]*\).*/\1/p')"
if [ -z "$VERS_CLIENT" ] || [ "$VERS_CLIENT" -lt 13 ]; then echo "refuz: psql >= 13; gasit: $(psql --version 2>&1)" >&2; exit 2; fi
PRE="$("${PSM[@]}" -tAc "SELECT current_setting('server_version_num')::int >= 170000, current_user = 'postgres', (SELECT rolsuper FROM pg_roles WHERE rolname = current_user), EXISTS (SELECT 1 FROM pg_database WHERE datname = '$BAZA')")" || { echo "refuz: nu ma pot conecta la baza postgres" >&2; exit 2; }
case "$PRE" in
  t\|t\|t\|f) ;;
  t\|t\|t\|t) echo "refuz: baza $BAZA exista deja (nu sterg nimic existent)" >&2; exit 2;;
  *) echo "refuz: cerut PostgreSQL >= 17, current_user = postgres, superuser; gasit: $PRE" >&2; exit 2;;
esac

D="$(mktemp -d -t f1a_concurenta_XXXXXX)"
FIX="$D/fixture.sql"; A_OUT="$D/A.stdout.log"; A_ERR="$D/A.stderr.log"; B_LOG="$D/B.log"
: > "$A_ERR"; : > "$B_LOG"
BAZA_CREATA=0; A_DESCHIS=0; esec=0
ROLURI=(anon authenticated service_role authenticator supabase_auth_admin teren)
ROLURI_CREATE=()
curatenie() {
  local cod=$?
  trap - EXIT INT TERM
  if [ "$cod" != 0 ] || [ "$esec" != 0 ]; then
    echo "-- jurnalul sesiunii A (stderr, ultimele 40 de linii) --"; tail -n 40 "$A_ERR" 2>/dev/null
    echo "-- jurnalul sesiunilor B (ultimele 40 de linii) --"; tail -n 40 "$B_LOG" 2>/dev/null
  fi
  if [ "$A_DESCHIS" = 1 ]; then
    { printf '%s\n' 'ROLLBACK;' '\q' >&"$A_FD_IN"; } 2>/dev/null || true
    wait "$A_PID_C" 2>/dev/null || true
    A_DESCHIS=0
  fi
  if [ "$BAZA_CREATA" = 1 ]; then
    if "${PSM[@]}" -c "DROP DATABASE \"$BAZA\" WITH (FORCE)" > /dev/null; then echo "  OK  curatenie: DROP DATABASE $BAZA"; else echo "  NU  curatenie: DROP DATABASE $BAZA a esuat (de sters manual)"; cod=1; fi
  fi
  local r
  for r in ${ROLURI_CREATE[@]+"${ROLURI_CREATE[@]}"}; do
    if "${PSM[@]}" -c "DROP ROLE IF EXISTS \"$r\"" > /dev/null; then echo "  OK  curatenie: DROP ROLE IF EXISTS $r (creat de fixture)"; else echo "  NU  curatenie: DROP ROLE $r a esuat (de sters manual)"; cod=1; fi
  done
  rm -rf "$D"
  if [ "$cod" = 0 ] && [ "$esec" != 0 ]; then cod=1; fi
  exit "$cod"
}
trap curatenie EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

ok() { if [ "$1" = 0 ]; then echo "  OK  $2"; else echo "  NU  $2"; esec=$((esec + 1)); fi; }
egal() { local v; v="$(printf '%s' "$2" | tr -d '\r')"; if [ "$v" = "$1" ]; then echo "  OK  $3 -> $v"; else echo "  NU  $3 -> $v (astepta $1)"; esec=$((esec + 1)); fi; }  # fara CR (psql pe Windows)
PS="psql -X -q -w -v ON_ERROR_STOP=1 -d $BAZA"
q() { $PS -tAc "$1"; }

u() { printf '00000000-0000-4000-8000-%012d' "$1"; }
ANG_A="$(u 100)"; ANG_B="$(u 101)"; MP1="$(u 200)"; MP2="$(u 201)"; HR1="$(u 300)"; HR2="$(u 304)"
# contextul unui apel cu JWT (in tranzactia curenta): rolul + ambele surse ale lui auth.uid()
jwt() { printf "SET LOCAL ROLE %s;\nSELECT set_config('request.jwt.claims', '{\"sub\":\"%s\"}', true);\nSELECT set_config('request.jwt.claim.sub', '%s', true);" "$1" "$2" "$2"; }

A_FD_IN=''; A_FD_OUT=''; A_PID_C=''
deschideA() {
  coproc A { psql -X -q -w -v ON_ERROR_STOP=0 -d "$BAZA" -f - 2>&1 1>"$A_OUT"; }
  A_FD_IN="${A[1]}"; A_FD_OUT="${A[0]}"; A_PID_C="$A_PID"; A_DESCHIS=1
}
asteaptaA() {
  local marcaj="$1" linie
  A_STARE=''
  while IFS= read -r -t 60 -u "$A_FD_OUT" linie; do
    printf '%s\n' "$linie" >> "$A_ERR"
    case "$linie" in "$marcaj "*) A_STARE="$(printf '%s' "${linie#"$marcaj" }" | tr -d '\r')"; return 0;; esac
  done
  echo "  NU  sesiunea A nu a confirmat pasul $marcaj"; esec=$((esec + 1)); A_STARE='FARA_RASPUNS'; return 1
}
pasA() {
  local marcaj="$1"; shift
  printf '%s\n' "$@" "\\warn $marcaj :SQLSTATE" >&"$A_FD_IN"
  asteaptaA "$marcaj"
}
inchideA() {
  local linie c=1
  { printf '%s\n' '\q' >&"$A_FD_IN"; } 2>/dev/null || true
  while IFS= read -r -t 60 -u "$A_FD_OUT" linie 2>/dev/null; do printf '%s\n' "$linie" >> "$A_ERR"; done
  wait "$A_PID_C" 2>/dev/null; c=$?
  [ "$c" = 127 ] && c=0
  A_DESCHIS=0
  return "$c"
}
ruleazaB() {
  local marcaj="$1"
  B_IESIRE="$(psql -X -q -w -v ON_ERROR_STOP=0 -d "$BAZA" -f - 2>&1)"
  printf -- '-- B %s --\n%s\n' "$marcaj" "$B_IESIRE" >> "$B_LOG"
  B_STARE="$(printf '%s\n' "$B_IESIRE" | sed -n "s/^$marcaj //p" | tail -n 1)"
  [ -n "$B_STARE" ] || B_STARE='FARA_MARCAJ'
}
# ca_B <marcaj> <rol> <uid> <sql (o instructiune, fara ;)> [lock_timeout]: un apel intr-o tranzactie proprie a lui B
ca_B() {
  local marcaj="$1" rol="$2" uid="$3" sql="$4" lt="${5:-}"
  ruleazaB "$marcaj" <<EOF
${lt:+SET lock_timeout = '$lt';}
BEGIN;
$(jwt "$rol" "$uid")
$sql;
\echo $marcaj :SQLSTATE
COMMIT;
EOF
}
# ca_A_inceput <marcaj> <rol> <uid> <sql>: A deschide tranzactia si face apelul (tine lock-urile pana la COMMIT)
ca_A_inceput() { pasA "$1" 'BEGIN;' "$(jwt "$2" "$3")" "$4;"; }
# valB <rol> <uid> <sql>: un apel sincron cu JWT; tipareste DOAR valoarea ultimei instructiuni (-tA, ultima linie)
valB() {
  $PS -tA <<EOF | tail -n 1
BEGIN;
$(jwt "$1" "$2")
$3;
COMMIT;
EOF
}
cerere() { q "SELECT $2 FROM public.hr_cereri_concediu WHERE id = $1"; }
azi() { q "SELECT (now() AT TIME ZONE 'Europe/Bucharest')::date"; }

echo "0. baza de unica folosinta + fixture-ul (acelasi ca proba PGlite) + migrarea ca runnerul"
EXISTENTE=" $("${PSM[@]}" -tAc "SELECT string_agg(rolname, ' ') FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','authenticator','supabase_auth_admin','teren')") "
for r in "${ROLURI[@]}"; do case "$EXISTENTE" in *" $r "*) ;; *) ROLURI_CREATE+=("$r");; esac; done
echo "     roluri de cluster create de fixture (si sterse la final): ${ROLURI_CREATE[*]:-niciunul}"
if "${PSM[@]}" -c "CREATE DATABASE \"$BAZA\"" > /dev/null; then BAZA_CREATA=1; ok 0 "CREATE DATABASE $BAZA"; else echo "refuz: CREATE DATABASE $BAZA a esuat" >&2; exit 2; fi
node "$RADACINA/scripts/pglite/test_portal_f1a_local.mjs" --scrie-fixture "$FIX" > "$D/fixture.log" 2>&1; ok $? "fixture-ul scris de proba PGlite (--scrie-fixture)"
[ -s "$FIX" ] || { echo "fixture-ul lipseste: $(tail -n 5 "$D/fixture.log")" >&2; exit 1; }
$PS -f "$FIX" > "$D/fixture_load.log" 2>&1; ok $? "fixture-ul incarcat"
{ printf '%s\n' "BEGIN ISOLATION LEVEL READ COMMITTED;" "SELECT set_config('gazpet.livrare_migrare', '20270305a_portal_f1a_concediu_observatii:' || txid_current(), true);"
  sed 's/\r$//' "$MIG"; printf '%s\n' 'COMMIT;'; } | $PS -f - > "$D/migrare.log" 2>&1
ok $? "migrarea aplicata (marcajul runnerului, READ COMMITTED)"
AZI="$(azi)"
SET_PONTAJ() { q "DELETE FROM public.pontaj_records WHERE employee_id = $1; INSERT INTO public.pontaj_records (employee_id, date, site_id, check_in, check_out, lunch_break) VALUES ($1, '$AZI', $2, '$AZI 07:00+02', '$AZI 16:00+02', true)" > /dev/null; }

echo "S1. doi operatori HR reasigneaza simultan"
SET_PONTAJ 101 1
C1="$(valB teren "$ANG_B" "SELECT public.fn_portal_concediu_depune('$(u 9001)'::uuid, '2027-03-08', '2027-03-09')->>'id'")"
egal "$MP1" "$(cerere "$C1" aprobator_id)" "cererea de proba e la MP1"
deschideA
ca_A_inceput S1A authenticated "$HR1" "SELECT public.fn_concediu_hr_reasigneaza($C1, '$MP2', 'op1', 'depusa', '$MP1', 1)"
egal 00000 "$A_STARE" "A (HR1) reasigneaza si tine randul"
ca_B S1B authenticated "$HR2" "SELECT public.fn_concediu_hr_reasigneaza($C1, NULL, 'op2', 'depusa', '$MP1', 1)" 1s
egal 55P03 "$B_STARE" "B (HR2) asteapta randul lui A"
pasA S1C 'COMMIT;'; egal 00000 "$A_STARE" "A COMMIT"
ca_B S1D authenticated "$HR2" "SELECT public.fn_concediu_hr_reasigneaza($C1, NULL, 'op2', 'depusa', '$MP1', 1)"
egal PT409 "$B_STARE" "B din nou, pe versiunea veche -> conflict"
egal "$MP2|2" "$(cerere "$C1" "aprobator_id || '|' || versiune")" "aprobatorul si versiunea = cele puse de A"

echo "S2-S5. depunerea tine legaturile santier -> proiect -> MP -> profil; pontajul nu e serializat"
SET_PONTAJ 100 1
ca_A_inceput S2A teren "$ANG_A" "SELECT public.fn_portal_concediu_depune('$(u 9002)'::uuid, '2027-04-05', '2027-04-06')"
egal 00000 "$A_STARE" "A (angajatul 100) depune si tine lock-urile"
ruleazaB S2C <<EOF
SET lock_timeout = '1s';
UPDATE public.executie_proiecte SET mp_employee_id = 201 WHERE id = 10;
\echo S2C :SQLSTATE
EOF
egal 55P03 "$B_STARE" "S2: schimbarea MP-ului proiectului asteapta depunerea"
ruleazaB S3B <<EOF
SET lock_timeout = '1s';
UPDATE public.sites SET proiect_id = 11 WHERE id = 1;
\echo S3B :SQLSTATE
EOF
egal 55P03 "$B_STARE" "S3: schimbarea legaturii santier -> proiect asteapta depunerea"
ruleazaB S4B <<EOF
SET lock_timeout = '1s';
UPDATE public.profiles SET employee_id = NULL WHERE id = '$MP1';
\echo S4B :SQLSTATE
EOF
egal 55P03 "$B_STARE" "S4: schimbarea profilului MP asteapta depunerea"
ruleazaB S5B <<EOF
SET lock_timeout = '1s';
INSERT INTO public.pontaj_records (employee_id, date, site_id, check_in, check_out, lunch_break) VALUES (100, '$AZI', 2, '$AZI 06:00+02', '$AZI 20:00+02', true);
\echo S5B :SQLSTATE
EOF
egal 00000 "$B_STARE" "S5: pontajul nou NU asteapta (neserializat, spec 4.1)"
pasA S2D 'COMMIT;'; egal 00000 "$A_STARE" "A COMMIT"
C2="$(q "SELECT id FROM public.hr_cereri_concediu WHERE portal_cheie = '$(u 9002)'")"
egal "$MP1|mp_din_pontaj" "$(cerere "$C2" "aprobator_id || '|' || motiv_rutare")" "rutarea lui A = instantaneul ei (MP1), aprobator inghetat"
ruleazaB S2E <<EOF
UPDATE public.executie_proiecte SET mp_employee_id = 201 WHERE id = 10;
\echo S2E :SQLSTATE
EOF
egal 00000 "$B_STARE" "S2: dupa COMMIT schimbarea MP trece"
egal "$MP1" "$(cerere "$C2" aprobator_id)" "cererea ramane la MP1 (inghetat)"
egal 0 "$(valB authenticated "$MP2" "SELECT count(*) FROM public.fn_concediu_mp_lista() WHERE id = $C2")" "MP2 nu vede cererea inghetata pe MP1"
egal 1 "$(valB authenticated "$MP1" "SELECT count(*) FROM public.fn_concediu_mp_lista() WHERE id = $C2")" "MP1 o vede (risc acceptat D13)"
q "UPDATE auth.users SET banned_until = now() + interval '1 day' WHERE id = '$MP1'" > /dev/null
ca_B S4C authenticated "$MP1" "SELECT public.fn_concediu_mp_decide($C2, 'aproba', NULL, 'depusa', 1)"
egal 42501 "$B_STARE" "S4: MP1 blocat dupa depunere -> decizia refuzata (re-verificare la actiune)"
q "UPDATE auth.users SET banned_until = NULL WHERE id = '$MP1'; UPDATE public.executie_proiecte SET mp_employee_id = 200 WHERE id = 10" > /dev/null

echo "S6. aceeasi cheie de idempotenta in paralel"
SET_PONTAJ 101 1
ca_A_inceput S6A teren "$ANG_B" "SELECT public.fn_portal_concediu_depune('$(u 9006)'::uuid, '2027-05-10', '2027-05-11')"
egal 00000 "$A_STARE" "A depune cu cheia K"
ca_B S6B teren "$ANG_B" "SELECT public.fn_portal_concediu_depune('$(u 9006)'::uuid, '2027-05-10', '2027-05-11')" 1s
egal 55P03 "$B_STARE" "B (aceeasi cheie) asteapta lock-ul persoanei"
pasA S6C 'COMMIT;'; egal 00000 "$A_STARE" "A COMMIT"
egal true "$(valB teren "$ANG_B" "SELECT public.fn_portal_concediu_depune('$(u 9006)'::uuid, '2027-05-10', '2027-05-11')->>'deja'")" "B din nou primeste cererea existenta (deja)"
egal 1 "$(q "SELECT count(*) FROM public.hr_cereri_concediu WHERE portal_cheie = '$(u 9006)'")" "un singur rand pentru cheie"

echo "S7. limita de 10 observatii / zi sub lock"
SET_PONTAJ 100 1
for i in 1 2 3 4 5 6 7 8 9; do
  $PS -tA > /dev/null <<EOF
BEGIN;
$(jwt teren "$ANG_A")
SELECT public.fn_portal_observatie_depune('$(u $((9100 + i)))'::uuid, '$AZI', 'alta', 'obs $i', NULL);
COMMIT;
EOF
done
egal 9 "$(q "SELECT count(*) FROM public.portal_observatii WHERE employee_id = 100 AND zi_depunere = '$AZI'")" "9 observatii azi"
ca_A_inceput S7A teren "$ANG_A" "SELECT public.fn_portal_observatie_depune('$(u 9110)'::uuid, '$AZI', 'alta', 'a 10-a', NULL)"
egal 00000 "$A_STARE" "A depune a 10-a si tine lock-ul persoanei"
ca_B S7B teren "$ANG_A" "SELECT public.fn_portal_observatie_depune('$(u 9111)'::uuid, '$AZI', 'alta', 'a 11-a', NULL)" 1s
egal 55P03 "$B_STARE" "B (a 11-a) asteapta"
pasA S7C 'COMMIT;'; egal 00000 "$A_STARE" "A COMMIT"
ca_B S7D teren "$ANG_A" "SELECT public.fn_portal_observatie_depune('$(u 9111)'::uuid, '$AZI', 'alta', 'a 11-a', NULL)"
egal PT429 "$B_STARE" "B din nou -> limita"
egal 10 "$(q "SELECT count(*) FROM public.portal_observatii WHERE employee_id = 100 AND zi_depunere = '$AZI'")" "exact 10 azi"

echo "S8. decizia MP vs reasignarea HR"
SET_PONTAJ 101 1
C8="$(valB teren "$ANG_B" "SELECT public.fn_portal_concediu_depune('$(u 9008)'::uuid, '2027-06-14', '2027-06-15')->>'id'")"
ca_A_inceput S8A authenticated "$HR1" "SELECT public.fn_concediu_hr_reasigneaza($C8, '$MP2', 'mutat', 'depusa', '$MP1', 1)"
egal 00000 "$A_STARE" "A (HR1) reasigneaza MP1 -> MP2"
ca_B S8B authenticated "$MP1" "SELECT public.fn_concediu_mp_decide($C8, 'aproba', NULL, 'depusa', 1)" 1s
egal 55P03 "$B_STARE" "B (MP1) asteapta randul"
pasA S8C 'COMMIT;'; egal 00000 "$A_STARE" "A COMMIT"
ca_B S8D authenticated "$MP1" "SELECT public.fn_concediu_mp_decide($C8, 'aproba', NULL, 'depusa', 1)"
egal 42501 "$B_STARE" "B din nou: MP1 nu mai e aprobatorul (refuz generic)"
ca_B S8E authenticated "$MP2" "SELECT public.fn_concediu_mp_decide($C8, 'aproba', NULL, 'depusa', 2)"
egal 00000 "$B_STARE" "MP2 pe versiunea noua aproba"
egal "aprobata_mp|3" "$(cerere "$C8" "status || '|' || versiune")" "starea finala"

echo "R1-R4. scenariile INVERSE (Jakarinos r1 P2): modificarea deschisa INTAI, depunerea asteapta lock-ul si RECITESTE valoarea noua"
# depunereB_fundal <cheie> <start> <sfarsit>: depunerea angajatului 101 intr-un psql separat, IN FUNDAL (se blocheaza pe lock-ul lui A)
depunereB_fundal() {
  B_FUNDAL_LOG="$D/B_fundal_$1.log"
  psql -X -q -w -v ON_ERROR_STOP=0 -d "$BAZA" -tA -f - > "$B_FUNDAL_LOG" 2>&1 <<EOF &
BEGIN;
$(jwt teren "$ANG_B")
SELECT public.fn_portal_concediu_depune('$(u "$1")'::uuid, '$2', '$3')->>'id';
COMMIT;
EOF
  B_FUNDAL_PID=$!
}
# asteaptaBlocat: pana cand depunerea din fundal ASTEAPTA un lock (pg_stat_activity), fara sleep: interogari repetate, maxim 30 s
asteaptaBlocat() {
  local t0=$SECONDS
  while [ "$(q "SELECT count(*) FROM pg_stat_activity WHERE datname = '$BAZA' AND wait_event_type = 'Lock' AND query LIKE '%fn_portal_concediu_depune%'")" != 1 ]; do
    if [ $((SECONDS - t0)) -ge 30 ]; then echo "  NU  depunerea din fundal nu a ajuns sa astepte lock-ul ($1)"; esec=$((esec + 1)); return 1; fi
  done
  echo "  OK  depunerea din fundal asteapta lock-ul lui A ($1)"
}
cheieRand() { q "SELECT coalesce(aprobator_id::text, '') || '|' || motiv_rutare FROM public.hr_cereri_concediu WHERE portal_cheie = '$(u "$1")'"; }
SET_PONTAJ 101 1
pasA R1A 'BEGIN;' "UPDATE public.executie_proiecte SET mp_employee_id = 201 WHERE id = 10;"; egal 00000 "$A_STARE" "R1: A schimba MP-ul proiectului (tine randul)"
depunereB_fundal 9201 2027-07-05 2027-07-06; asteaptaBlocat R1
pasA R1C 'COMMIT;'; egal 00000 "$A_STARE" "R1: A COMMIT"
wait "$B_FUNDAL_PID"; ok $? "R1: depunerea s-a terminat"
egal "$MP2|mp_din_pontaj" "$(cheieRand 9201)" "R1: depunerea a citit MP-ul NOU dupa lock"
q "UPDATE public.executie_proiecte SET mp_employee_id = 200 WHERE id = 10" > /dev/null

pasA R2A 'BEGIN;' "UPDATE public.sites SET proiect_id = 11 WHERE id = 1;"; egal 00000 "$A_STARE" "R2: A muta santierul pe alt proiect (tine randul)"
depunereB_fundal 9202 2027-07-12 2027-07-13; asteaptaBlocat R2
pasA R2C 'COMMIT;'; egal 00000 "$A_STARE" "R2: A COMMIT"
wait "$B_FUNDAL_PID"; ok $? "R2: depunerea s-a terminat"
egal "$MP2|mp_din_pontaj" "$(cheieRand 9202)" "R2: depunerea a citit legatura NOUA santier -> proiect"
q "UPDATE public.sites SET proiect_id = 10 WHERE id = 1" > /dev/null

pasA R3A 'BEGIN;' "UPDATE public.profiles SET employee_id = NULL WHERE id = '$MP1';"; egal 00000 "$A_STARE" "R3: A dezleaga profilul MP (tine randul)"
depunereB_fundal 9203 2027-07-19 2027-07-20; asteaptaBlocat R3
pasA R3C 'COMMIT;'; egal 00000 "$A_STARE" "R3: A COMMIT"
wait "$B_FUNDAL_PID"; ok $? "R3: depunerea s-a terminat"
egal "|hr_mp_indisponibil" "$(cheieRand 9203)" "R3: depunerea vede profilul dezlegat -> HR (indisponibil), fara MP vechi"
q "UPDATE public.profiles SET employee_id = 200 WHERE id = '$MP1'" > /dev/null

SET_PONTAJ 100 1
ca_A_inceput R4A teren "$ANG_A" "SELECT public.fn_portal_concediu_depune('$(u 9204)'::uuid, '2027-07-26', '2027-07-27')"
egal 00000 "$A_STARE" "R4: A depune (tine lock-urile)"
ruleazaB R4B <<EOF
SET lock_timeout = '1s';
DELETE FROM public.pontaj_records WHERE employee_id = 100 AND date = '$AZI';
\echo R4B :SQLSTATE
EOF
egal 00000 "$B_STARE" "R4: stergerea pontajului NU asteapta (neserializat, spec 4.1)"
pasA R4C 'COMMIT;'; egal 00000 "$A_STARE" "R4: A COMMIT"
egal "$MP1|mp_din_pontaj" "$(q "SELECT coalesce(aprobator_id::text, '') || '|' || motiv_rutare FROM public.hr_cereri_concediu WHERE portal_cheie = '$(u 9204)'")" "R4: rutarea lui A = instantaneul ei"

echo "S9-S12. Jakarinos r2: HR vs portal pe acelasi angajat; dreptul HR revocat in timpul asteptarii"
# fundal <eticheta> <rol> <uid> <sql>: un apel cu JWT intr-un psql separat, IN FUNDAL; SQLSTATE-ul apelului = linia "<eticheta> <cod>"
fundal() {
  FUNDAL_LOG="$D/fundal_$1.log"
  psql -X -q -w -v ON_ERROR_STOP=0 -d "$BAZA" -f - > "$FUNDAL_LOG" 2>&1 <<EOF &
BEGIN;
$(jwt "$2" "$3")
$4;
\echo $1 :SQLSTATE
COMMIT;
EOF
  FUNDAL_PID=$!
}
asteaptaBlocatQ() {
  local t0=$SECONDS
  while [ "$(q "SELECT count(*) FROM pg_stat_activity WHERE datname = '$BAZA' AND wait_event_type = 'Lock' AND query LIKE '%$2%'")" != 1 ]; do
    if [ $((SECONDS - t0)) -ge 30 ]; then echo "  NU  apelul din fundal nu a ajuns sa astepte lock-ul ($1)"; esec=$((esec + 1)); return 1; fi
  done
  echo "  OK  apelul din fundal asteapta lock-ul lui A ($1)"
}
stareFundal() { sed -n "s/^$1 //p" "$FUNDAL_LOG" | tail -n 1; }

SET_PONTAJ 101 1
ca_A_inceput S9A authenticated "$HR1" "SELECT public.fn_concediu_hr_creeaza(101, '2027-08-02', '2027-08-03', 1, 'erp', '$HR1', NULL)"
egal 00000 "$A_STARE" "S9: A (HR1) creeaza o cerere pentru 101 (triggerul tine lock-ul persoanei)"
# Jakarinos r3 P2: ACELASI apel B (in fundal) continua dupa deblocare si reciteste - nu un apel nou
fundal S9B teren "$ANG_B" "SELECT public.fn_portal_concediu_depune('$(u 9209)'::uuid, '2027-08-02', '2027-08-02')"; asteaptaBlocatQ S9 fn_portal_concediu_depune
pasA S9C 'COMMIT;'; egal 00000 "$A_STARE" "S9: A COMMIT"
wait "$FUNDAL_PID"; egal PT409 "$(stareFundal S9B)" "S9: aceeasi depunere, dupa deblocare, vede cererea HR -> suprapunere"
egal 0 "$(q "SELECT count(*) FROM public.hr_cereri_concediu WHERE portal_cheie = '$(u 9209)'")" "S9: nimic scris"

ca_A_inceput S10A teren "$ANG_B" "SELECT public.fn_portal_concediu_depune('$(u 9210)'::uuid, '2027-08-09', '2027-08-10')"
egal 00000 "$A_STARE" "S10: A depune pentru 101 (tine lock-ul persoanei)"
V1="$(cerere "$C1" versiune)"; S1S="$(cerere "$C1" status)"
fundal S10B authenticated "$HR1" "SELECT public.fn_concediu_hr_perioada($C1, '2027-08-09', '2027-08-10', '$S1S', $V1)"; asteaptaBlocatQ S10 fn_concediu_hr_perioada
pasA S10C 'COMMIT;'; egal 00000 "$A_STARE" "S10: A COMMIT"
wait "$FUNDAL_PID"; egal PT409 "$(stareFundal S10B)" "S10: aceeasi schimbare de perioada, dupa deblocare, vede depunerea -> suprapunere"
egal "$V1" "$(cerere "$C1" versiune)" "S10: cererea HR neschimbata"

# S14 (Jakarinos r3 P1-2): dreptul HR retras cat triggerul asteapta lock-ul PERSOANEI (perioada fara suprapunere, ca sa izoleze autorizarea)
ca_A_inceput S14A teren "$ANG_B" "SELECT public.fn_portal_concediu_depune('$(u 9215)'::uuid, '2027-10-04', '2027-10-05')"
egal 00000 "$A_STARE" "S14: A depune pentru 101 (tine lock-ul persoanei, nu si cererea C1)"
V1="$(cerere "$C1" versiune)"; S1S="$(cerere "$C1" status)"
fundal S14B authenticated "$HR2" "SELECT public.fn_concediu_hr_perioada($C1, '2027-11-08', '2027-11-09', '$S1S', $V1)"; asteaptaBlocatQ S14 fn_concediu_hr_perioada
pasA S14C 'RESET ROLE;' "DELETE FROM public.user_module_access WHERE profile_id = '$HR2';" 'COMMIT;'
egal 00000 "$A_STARE" "S14: A retrage dreptul HR al lui HR2 si COMMIT"
wait "$FUNDAL_PID"; egal 42501 "$(stareFundal S14B)" "S14: perioada care astepta in trigger -> refuz (autorizarea dupa lock-ul persoanei)"
egal "$V1" "$(cerere "$C1" versiune)" "S14: cererea neschimbata"
q "INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$HR2', 'hr', 'admin')" > /dev/null

O11="$(q "SELECT min(id) FROM public.portal_observatii WHERE employee_id = 100 AND stare = 'trimisa'")"
pasA S11A 'BEGIN;' "SELECT 1 FROM public.portal_observatii WHERE id = $O11 FOR UPDATE;"; egal 00000 "$A_STARE" "S11: A tine observatia"
fundal S11B authenticated "$HR2" "SELECT public.fn_portal_obs_hr_preia($O11, 1)"; asteaptaBlocatQ S11 fn_portal_obs_hr_preia
pasA S11C "DELETE FROM public.user_module_access WHERE profile_id = '$HR2';" 'COMMIT;'; egal 00000 "$A_STARE" "S11: A retrage dreptul HR al lui HR2 si COMMIT"
wait "$FUNDAL_PID"; egal 42501 "$(stareFundal S11B)" "S11: preluarea care astepta -> refuz (dreptul reverificat dupa lock)"
egal "trimisa|1" "$(q "SELECT stare || '|' || versiune FROM public.portal_observatii WHERE id = $O11")" "S11: observatia neschimbata"
egal 0 "$(q "SELECT count(*) FROM public.portal_observatii_jurnal WHERE observatie_id = $O11 AND actiune = 'preia'")" "S11: nimic in jurnal"
q "INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$HR2', 'hr', 'admin')" > /dev/null

V8="$(cerere "$C8" versiune)"
pasA S12A 'BEGIN;' "SELECT 1 FROM public.hr_cereri_concediu WHERE id = $C8 FOR UPDATE;"; egal 00000 "$A_STARE" "S12: A tine cererea"
fundal S12B authenticated "$HR2" "SELECT public.fn_concediu_hr_decide($C8, 'hr', NULL, 'aprobata_mp', $V8)"; asteaptaBlocatQ S12 fn_concediu_hr_decide
pasA S12C "DELETE FROM public.user_module_access WHERE profile_id = '$HR2';" 'COMMIT;'; egal 00000 "$A_STARE" "S12: A retrage dreptul HR al lui HR2 si COMMIT"
wait "$FUNDAL_PID"; egal 42501 "$(stareFundal S12B)" "S12: decizia HR care astepta -> refuz"
egal "aprobata_mp|$V8" "$(cerere "$C8" "status || '|' || versiune")" "S12: cererea neschimbata"
q "INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$HR2', 'hr', 'admin')" > /dev/null

SET_PONTAJ 100 1
ca_A_inceput S13A teren "$ANG_A" "SELECT public.fn_portal_concediu_depune('$(u 9213)'::uuid, '2027-09-06', '2027-09-07')"
egal 00000 "$A_STARE" "S13: A depune pentru 100 (tine lock-ul persoanei)"
fundal S13B teren "$ANG_A" "SELECT public.fn_portal_concediu_depune('$(u 9214)'::uuid, '2027-09-13', '2027-09-14')"; asteaptaBlocatQ S13 fn_portal_concediu_depune
pasA S13C 'RESET ROLE;' "UPDATE public.conturi_teren SET stare = 'revocat' WHERE auth_user_id = '$ANG_A';" 'COMMIT;'
egal 00000 "$A_STARE" "S13: A revoca contul teren al lui 100 si COMMIT"
wait "$FUNDAL_PID"; egal 42501 "$(stareFundal S13B)" "S13: depunerea care astepta -> refuz (contul reverificat dupa lock)"
egal 0 "$(q "SELECT count(*) FROM public.hr_cereri_concediu WHERE portal_cheie = '$(u 9214)'")" "S13: nicio cerere scrisa"
q "UPDATE public.conturi_teren SET stare = 'activ' WHERE auth_user_id = '$ANG_A'" > /dev/null

# S15 (Jakarinos r4 P1-1): crearea HR (fara suprapunere) asteapta lock-ul persoanei in trigger; dreptul HR retras + COMMIT -> 42501
SET_PONTAJ 101 1
ca_A_inceput S15A teren "$ANG_B" "SELECT public.fn_portal_concediu_depune('$(u 9218)'::uuid, '2027-11-22', '2027-11-23')"
egal 00000 "$A_STARE" "S15: A tine lock-ul persoanei 101"
J0="$(q "SELECT count(*) FROM public.hr_cereri_concediu_jurnal")"
fundal S15B authenticated "$HR2" "SELECT public.fn_concediu_hr_creeaza(101, '2027-12-06', '2027-12-07', 2, 'erp', '$HR2', NULL)"; asteaptaBlocatQ S15 fn_concediu_hr_creeaza
pasA S15C 'RESET ROLE;' "DELETE FROM public.user_module_access WHERE profile_id = '$HR2';" 'COMMIT;'
egal 00000 "$A_STARE" "S15: A retrage dreptul HR al lui HR2 si COMMIT"
wait "$FUNDAL_PID"; egal 42501 "$(stareFundal S15B)" "S15: crearea care astepta -> refuz (autorizarea crearii in trigger, dupa lock)"
egal "0|$((J0 + 1))" "$(q "SELECT (SELECT count(*) FROM public.hr_cereri_concediu WHERE employee_id = 101 AND data_start = '2027-12-06') || '|' || (SELECT count(*) FROM public.hr_cereri_concediu_jurnal)")" "S15: nicio cerere HR, doar jurnalul depunerii lui A"
q "INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$HR2', 'hr', 'admin')" > /dev/null

# S16 (Jakarinos r4 P1-2): profilul referit (preluat_de = HR2) blocat FOR UPDATE; preluarea asteapta in trigger; dreptul retras -> 42501
O16="$(q "SELECT min(id) FROM public.portal_observatii WHERE employee_id = 100 AND stare = 'trimisa'")"
pasA S16A 'BEGIN;' "SELECT 1 FROM public.profiles WHERE id = '$HR2' FOR UPDATE;"; egal 00000 "$A_STARE" "S16: A blocheaza profilul HR2"
fundal S16B authenticated "$HR2" "SELECT public.fn_portal_obs_hr_preia($O16, 1)"; asteaptaBlocatQ S16 fn_portal_obs_hr_preia
pasA S16C "DELETE FROM public.user_module_access WHERE profile_id = '$HR2';" 'COMMIT;'; egal 00000 "$A_STARE" "S16: A retrage dreptul si COMMIT"
wait "$FUNDAL_PID"; egal 42501 "$(stareFundal S16B)" "S16: preluarea -> refuz (autorizarea dupa lock-ul profilului referit)"
egal "trimisa|1|0" "$(q "SELECT stare || '|' || versiune || '|' || (SELECT count(*) FROM public.portal_observatii_jurnal j WHERE j.observatie_id = $O16 AND j.actiune = 'preia') FROM public.portal_observatii WHERE id = $O16")" "S16: observatia si jurnalul neschimbate"
q "INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$HR2', 'hr', 'admin')" > /dev/null

# S17: la fel pe concediu (pasul MP al HR scrie semnat_mp_de = HR2)
C17="$(valB teren "$ANG_B" "SELECT public.fn_portal_concediu_depune('$(u 9219)'::uuid, '2027-12-13', '2027-12-14')->>'id'")"
V17="$(cerere "$C17" versiune)"
pasA S17A 'BEGIN;' "SELECT 1 FROM public.profiles WHERE id = '$HR2' FOR UPDATE;"; egal 00000 "$A_STARE" "S17: A blocheaza profilul HR2"
fundal S17B authenticated "$HR2" "SELECT public.fn_concediu_hr_decide($C17, 'mp', 'motiv', 'depusa', $V17)"; asteaptaBlocatQ S17 fn_concediu_hr_decide
pasA S17C "DELETE FROM public.user_module_access WHERE profile_id = '$HR2';" 'COMMIT;'; egal 00000 "$A_STARE" "S17: A retrage dreptul si COMMIT"
wait "$FUNDAL_PID"; egal 42501 "$(stareFundal S17B)" "S17: decizia HR -> refuz (autorizarea dupa lock-ul profilului referit)"
egal "depusa|$V17" "$(cerere "$C17" "status || '|' || versiune")" "S17: cererea neschimbata"
q "INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('$HR2', 'hr', 'admin')" > /dev/null

# S18 (Jakarinos r5): anularea proprie asteapta in trigger profilul aprobatorului (FOR KEY SHARE); contul teren revocat + COMMIT -> 42501
SET_PONTAJ 101 1
C18="$(valB teren "$ANG_B" "SELECT public.fn_portal_concediu_depune('$(u 9220)'::uuid, '2027-12-20', '2027-12-21')->>'id'")"
V18="$(cerere "$C18" versiune)"; J18="$(q "SELECT count(*) FROM public.hr_cereri_concediu_jurnal WHERE cerere_id = $C18")"
egal "$MP1" "$(cerere "$C18" aprobator_id)" "S18: cererea are aprobator MP1"
pasA S18A 'BEGIN;' "SELECT 1 FROM public.profiles WHERE id = '$MP1' FOR UPDATE;"; egal 00000 "$A_STARE" "S18: A blocheaza profilul MP1"
fundal S18B teren "$ANG_B" "SELECT public.fn_portal_concediu_anuleaza($C18, $V18)"; asteaptaBlocatQ S18 fn_portal_concediu_anuleaza
pasA S18C "UPDATE public.conturi_teren SET stare = 'revocat' WHERE auth_user_id = '$ANG_B';" 'COMMIT;'; egal 00000 "$A_STARE" "S18: A revoca contul teren al lui 101 si COMMIT"
wait "$FUNDAL_PID"; egal 42501 "$(stareFundal S18B)" "S18: anularea care astepta -> refuz (contul reverificat dupa lock-uri)"
egal "depusa|$V18|$J18" "$(q "SELECT status || '|' || versiune || '|' || (SELECT count(*) FROM public.hr_cereri_concediu_jurnal j WHERE j.cerere_id = $C18) FROM public.hr_cereri_concediu WHERE id = $C18")" "S18: starea, versiunea si jurnalul neschimbate"
q "UPDATE public.conturi_teren SET stare = 'activ' WHERE auth_user_id = '$ANG_B'" > /dev/null

# S13b: la fel pentru observatie (fara rand, fara jurnal, fara notificari)
N0="$(q "SELECT count(*) FROM public.notifications")"
ca_A_inceput S13D teren "$ANG_A" "SELECT public.fn_portal_concediu_depune('$(u 9216)'::uuid, '2027-09-20', '2027-09-21')"
egal 00000 "$A_STARE" "S13b: A tine lock-ul persoanei 100"
fundal S13E teren "$ANG_A" "SELECT public.fn_portal_observatie_depune('$(u 9217)'::uuid, '$AZI', 'alta', 'dupa revocare', NULL)"; asteaptaBlocatQ S13b fn_portal_observatie_depune
pasA S13F 'RESET ROLE;' "UPDATE public.conturi_teren SET stare = 'revocat' WHERE auth_user_id = '$ANG_A';" 'COMMIT;'
egal 00000 "$A_STARE" "S13b: A revoca contul si COMMIT"
wait "$FUNDAL_PID"; egal 42501 "$(stareFundal S13E)" "S13b: observatia care astepta -> refuz"
egal "0|$N0" "$(q "SELECT (SELECT count(*) FROM public.portal_observatii WHERE cheie_client = '$(u 9217)') || '|' || (SELECT count(*) FROM public.notifications)")" "S13b: nicio observatie, nicio notificare"
q "UPDATE public.conturi_teren SET stare = 'activ' WHERE auth_user_id = '$ANG_A'" > /dev/null

inchideA; ok $? "sesiunea A inchisa curat"
echo "gata: $esec abateri"
