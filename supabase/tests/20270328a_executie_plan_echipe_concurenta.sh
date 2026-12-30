#!/usr/bin/env bash
# Proba de CONCURENTA pe CLONA pentru 20270328a (L01 / L04 / L06): doua salvari ale planului de echipe in acelasi timp.
# O ruleaza sesiunea coordonatoare, DOAR pe clona, DUPA aplicarea migrarii 20270328a, cu variabilele PG* ale clonei in mediu si cu acordul
# explicit ca pe clona se pot rula apeluri de proba:  PROBA_328_CLONA=da bash supabase/tests/20270328a_executie_plan_echipe_concurenta.sh
# De ce nu local: cu o singura conexiune (PGlite) lock-urile nu au niciun efect vizibil. Aici a doua salvare vine cat prima e inca necomisa.
# In modul implicit NIMIC nu se comite: ambele sesiuni anuleaza (ROLLBACK) fiecare apel. Jurnalul si cheile planului sunt doar-adaugare, deci un apel comis ar
# lasa randuri care nu se mai pot sterge si ar bloca revenirea 20270328a (ea refuza cand exista planuri). La final se verifica: zero randuri.
# Mecanica (tiparul 20270326a): sesiunea H (psql tinut deschis prin coproc) face salvarea si se opreste la un marcaj (\warn PAS_<n> :SQLSTATE),
# necomisa; abia apoi sesiunea S (psql separat) incearca operatia concurenta. Ambele lucreaza ca utilizator authenticated (SET LOCAL ROLE +
# claim-ul sub al unui profil owner). RPC-ul de scriere are lock_timeout = 1 s (in definitia functiei) si transforma asteptarea expirata in
# refuzul curat PT409 / "salvat chiar acum de altcineva" (HTTP 409 pe ecran, nu 500).
# Cererea are forma ecranului: {proiect_id, luni, versiune, cheie, sursa, diferente} (diferente = iesirea lui diferente() din
# src/echipePlan/echipePlanLogica.js); proiectele probei nu au niciun plan, deci prima salvare are sursa null (nimic de preluat).
#   C1: H face prima salvare a saptamanii W (necomisa). S face si ea prima salvare a ACELEIASI saptamani (versiunea 0, alta cheie) -> PT409
#       (planul e ocupat), nu o a doua saptamana / o a doua versiune 1. Mutantul "fara rand de antet blocat" ar lasa S sa scrie peste.
#   C2: H tine aceeasi salvare. S retrimite ACEEASI cheie cu acelasi continut (raspuns pierdut, buton apasat de doua ori) -> PT409 (lock-ul
#       cheii), nu o a doua operatie.
#   C3: H tine aceeasi salvare. S face PRIMA salvare a ALTEI saptamani a aceluiasi proiect -> asteapta lacatul consultativ pe PROIECT
#       (primele salvari ale unui proiect se serializeaza: ele schimba multimea saptamanilor din care se preia) si iese PT409 ocupat.
#       Proiectul nu are niciun plan, deci e si cazul "fara sursa initiala" (jak r8). Salvarile saptamanilor DEJA salvate nu asteapta (C10).
#   C4: (daca clona are al doilea proiect) H tine salvarea cu omul E in ziua W. S pune acelasi om in aceeasi zi pe ALT proiect -> trece:
#       intre proiecte e doar avertisment, fara asteptare.
#   C5: H tine salvarea; S salveaza aceeasi saptamana in FUNDAL -> asteapta (confirmat in pg_locks: blocata de pid-ul lui H); H anuleaza ->
#       S trece (00000, versiunea 1): asteptarea scurta se termina cu salvarea, fara deadlock si fara refuz.
#   C11: (jak r9) mai multe salvari in aceeasi tranzactie: H a facut prima salvare a lui W2 (tine lacatul pe proiect); S incepe prima
#       salvare a lui W si asteapta lacatul pe proiect FARA sa tina antetul lui W; H face apoi, in aceeasi tranzactie, prima salvare a lui W
#       -> trece imediat (00000), nu un ciclu H <-> S; S iese PT409 ocupat dupa ~1 s.
#   C12: (jak r9) S salveaza intr-o tranzactie REPEATABLE READ (si SERIALIZABLE) -> refuz imediat PLAN_IZOLARE, fara asteptare, nimic scris.
#   C1, C2, C3, C10, C11 ruleaza S in fundal si citesc din pg_locks TIPUL lock-ului pe care asteapta: C1 / C3 / C11 = advisory pe proiect (o a
#   doua prima salvare in acelasi proiect, chiar a aceleiasi saptamani: lacatul pe proiect vine inaintea antetului), C2 = advisory (cheia
#   cererii); durata lui S (cap-coada, cu pornirea psql) trebuie sa fie >= 0,9 s (a asteptat lock_timeout-ul de 1 s) si < 5 s.
# MODUL COMIS (optional, DOAR pe o clona de unica folosinta: PROBA_328_COMITE=da). Lasa planuri comise in tabelele doar-adaugare, deci
# revenirea 20270328a va refuza pe acea clona dupa proba. Acopera antetul DEJA comis si PRELUAREA (o saptamana sursa comisa):
#   C6: saptamana W3 comisa (versiunea 1, omul E luni si duminica); H scoate omul E de luni (versiunea 1 -> 2, necomis); S salveaza W3 cu
#       versiunea 1 -> asteapta randul antetului modificat de H (pg_locks: transactionid / tuple, NU advisory) si iese PT409 ocupat dupa ~1 s.
#   C8: H tine tot W3 (sursa preluarii saptamanii urmatoare); S materializeaza W4 = W3 + 7 (prima salvare, sursa {W3 duminica, 1}) ->
#       asteapta antetul sursei (FOR SHARE dupa FOR UPDATE-ul lui H) si iese PT409 ocupat: nicio materializare dintr-o sursa care se schimba.
#   C7: S salveaza din nou W3 cu versiunea 1, in fundal, blocata de H; H face COMMIT -> S citeste versiunea 2 si iese PLAN_VERSIUNE
#       (CAS dupa COMMIT: nicio scriere peste salvarea comisa a celuilalt).
#   C9: DOUA SESIUNI CARE MATERIALIZEAZA SIMULTAN saptamana W4 (preluata din duminica W3, versiunea 2): H materializeaza (necomis); S, cu
#       aceeasi citire (sursa {W3 duminica, 2}) si alta cheie -> asteapta lacatul pe proiect (advisory) si iese PT409 ocupat; a doua incercare a lui
#       S, in fundal, asteapta, H face COMMIT -> S citeste versiunea 1 si iese PLAN_VERSIUNE. Rezultatul comis: O singura materializare
#       (antetul cu preluat_din = duminica W3, 7 zile ale omului E, o operatie, un rand de jurnal).
#   C10: SAPTAMANA INTERMEDIARA (jak r8): H materializeaza W5 = W4 + 7 (necomis, tine lacatul pe proiect). S salveaza W3 (deja salvata)
#       -> trece fara asteptare (anulata). S materializeaza W6 = W5 + 7 cu sursa citita inainte ({W4 duminica, 1}), in fundal -> asteapta
#       lacatul pe proiect (advisory); H face COMMIT -> S alege sursa DUPA lacat, vede W5 si iese PLAN_VERSIUNE (sursa s-a schimbat),
#       nu o materializare din W4 peste W5.
#   La final: exact +26 randuri numarate (W3: 1 saptamana + 1 alocare + 2 operatii + 2 jurnale; W4: 1 + 7 + 1 + 1; W5: 1 + 7 + 1 + 1).
# Fara PROBA_328_COMITE=da, C6-C9 apar ca NEACOPERIT, iar verificarea finala cere zero randuri noi.
# Toate instructiunile citite cu \gset pleaca FARA ";" (cu ";" inainte, \gset ar retrimite instructiunea: doua apeluri).
# Iesire: "PROBA_CONCURENTA_GATA" si cod 0; orice abatere = cod 1. ASCII, fara CR.
set -euo pipefail
[ "${PROBA_328_CLONA:-}" = da ] || { echo 'PROBA_CONCURENTA: lipseste PROBA_328_CLONA=da (apeluri de proba pe clona, toate anulate); nimic facut'; exit 2; }
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
TMP=$(mktemp -d)
HPID=''; SPID=''
curata() {
  if [ -n "$SPID" ] && kill -0 "$SPID" 2>/dev/null; then kill "$SPID" 2>/dev/null || true; wait "$SPID" 2>/dev/null || true; fi
  if [ -n "$HPID" ] && kill -0 "$HPID" 2>/dev/null; then
    printf 'ROLLBACK;\n\\q\n' >&"$HIN" 2>/dev/null || true
    wait "$HPID" 2>/dev/null || true
  fi
  rm -rf "$TMP"
}
trap curata EXIT INT TERM
esec() { echo "PROBA_CONCURENTA_ESEC: $*"; exit 1; }

# 0. preconditii: migrarea aplicata, un owner, doua proiecte (al doilea optional) FARA niciun plan, un angajat
"${PSQL[@]}" -At -c "SELECT 1 FROM pg_proc WHERE proname = 'fn_executie_plan_salveaza_lot'" | grep -q 1 || { echo 'PROBA_CONCURENTA: 20270328a nu e aplicata pe clona; nimic facut'; exit 2; }
UID_=$("${PSQL[@]}" -At -c "SELECT id FROM public.profiles WHERE is_owner ORDER BY id LIMIT 1")
UUID_RE='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
[[ "$UID_" =~ $UUID_RE ]] || esec 'niciun profil owner pentru claim-ul sub'
P1=$("${PSQL[@]}" -At -c "SELECT min(id) FROM public.executie_proiecte")
P2=$("${PSQL[@]}" -At -c "SELECT coalesce(min(id)::text, '') FROM public.executie_proiecte WHERE id > (SELECT min(id) FROM public.executie_proiecte)")
E=$("${PSQL[@]}" -At -c "SELECT id FROM public.employees ORDER BY active IS NOT TRUE, id LIMIT 1")
W=$("${PSQL[@]}" -At -c "SELECT (d + (8 - EXTRACT(ISODOW FROM d))::integer + 63)::text FROM (SELECT public.fn_executie_plan_azi() AS d) x")
zi() { "${PSQL[@]}" -At -c "SELECT ('$1'::date + $2)::text"; }
W2=$(zi "$W" 7); W3=$(zi "$W" 14); W4=$(zi "$W" 21)
[[ "$P1" =~ ^[0-9]+$ && "$E" =~ ^[0-9]+$ && "$W" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || esec "preconditii: proiect / angajat / saptamana: $P1 / $E / $W"
NUMARA="SELECT (SELECT count(*) FROM public.executie_plan_saptamani) + (SELECT count(*) FROM public.executie_plan_alocari) + (SELECT count(*) FROM public.executie_plan_operatii) + (SELECT count(*) FROM public.executie_plan_jurnal)"
INAINTE=$("${PSQL[@]}" -At -c "$NUMARA")
# preluarea porneste din ultima saptamana salvata a proiectului: proiectele probei trebuie sa nu aiba niciun plan (sursa = null)
[ "$("${PSQL[@]}" -At -c "SELECT count(*) FROM public.executie_plan_saptamani WHERE proiect_id IN ($P1${P2:+, $P2})")" = 0 ] || esec 'proiectele probei au deja planuri pe clona'
CA_OM="SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '$UID_', true); SELECT set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', '$UID_')::text, true);"
# salvarea, in forma ecranului: $1 proiect, $2 luni, $3 cheie, $4 versiune, $5 sursa (JSON), $6 echipeNoi (JSON), $7 mutari (JSON)
salveaza() {
  printf "SELECT public.fn_executie_plan_salveaza_lot(jsonb_build_object('proiect_id', %s, 'luni', '%s', 'versiune', %s, 'cheie', '%s', 'sursa', '%s'::jsonb, 'diferente', jsonb_build_object('echipeNoi', '%s'::jsonb, 'echipeDizolvate', '[]'::jsonb, 'redenumite', '[]'::jsonb, 'sarcini', '[]'::jsonb, 'complete', '[]'::jsonb, 'mutari', '%s'::jsonb, 'gol', '%s'::jsonb = '[]'::jsonb AND '%s'::jsonb = '[]'::jsonb))) AS r;" \
    "$1" "$2" "$4" "$3" "$5" "$6" "$7" "$6" "$7"
}
# o mutare a omului E in ziua $1: din $2 in $3 (echipa zilei = echipa de baza; null = Nealocati)
mutare() { printf '{"cheie": "o:%s", "zi": "%s", "de": %s, "la": %s, "deBaza": %s, "laBaza": %s, "exceptie": false}' "$E" "$1" "$2" "$3" "$2" "$3"; }
ECHIPA_NOUA='[{"id": "n1", "nume": "Proba concurenta", "sarcina": null}]'
# prima salvare a saptamanii $2 (sursa null): o echipa noua cu omul E luni si duminica
cerere() { salveaza "$1" "$2" "$3" 0 null "$ECHIPA_NOUA" "[$(mutare "$2" null '"n1"'), $(mutare "$(zi "$2" 6)" null '"n1"')]"; }
cheie() { "${PSQL[@]}" -At -c "SELECT gen_random_uuid()"; }
K1=$(cheie)

# sesiunea tinuta deschisa (H)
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
  esec "sesiunea tinuta nu a ajuns la pasul $n"
}
opreste_h() { pas_h "$1" "$2"; printf '\\q\n' >&"$HIN"; wait "$HPID" 2>/dev/null || true; HPID=''; }
# pid-ul lui H, citit din H (pentru pg_locks)
pid_h() {
  local l
  printf 'SELECT pg_backend_pid() AS h_pid \\gset\n\\warn PAS_%s :h_pid\n' "$1" >&"$HIN"
  HPG=''
  while IFS= read -r -t 60 -u "$HOUT" l; do case "$l" in "PAS_$1 "*) HPG=${l#"PAS_$1 "}; break ;; esac; done
  [[ "$HPG" =~ ^[0-9]+$ ]] || esec "pid-ul lui H: $HPG"
}
# instructiunea de proba pentru S: FARA ";" final, ca \gset (pus pe aceeasi linie) sa o trimita O SINGURA data
stmt_s() { local q=${1/ AS r;/ AS \"REZ_R\";}; printf '%s' "${q%;}"; }
# sesiunea S: o tranzactie scurta, anulata; intoarce "SQLSTATE|mesaj|raspuns"
sesiune_s() {
  printf 'BEGIN;\n%s\n\\set REZ_R -\n%s \\gset\n\\echo REZ :SQLSTATE|:LAST_ERROR_MESSAGE|:REZ_R\nROLLBACK;\n' "$CA_OM" "$(stmt_s "$1")" \
    | "${PSQL[@]}" -v ON_ERROR_STOP=0 -At -f - 2>/dev/null | sed -n 's/^REZ //p' | tail -n 1
}
acum_ms() { date +%s%3N; }
sesiune_s_fundal() {
  rm -f "$TMP/s.rez" "$TMP/s.ms"
  ( t0=$(acum_ms); sesiune_s "$1" > "$TMP/s.rez"; echo $(( $(acum_ms) - t0 )) > "$TMP/s.ms" ) &
  SPID=$!
}
# asteapta S din fundal: REZ_S = rezultatul, MS_S = durata cap-coada (ms)
termina_s() { wait "$SPID" || true; SPID=''; REZ_S=$(cat "$TMP/s.rez" 2>/dev/null || true); MS_S=$(cat "$TMP/s.ms" 2>/dev/null || echo 0); }
durata_ok() { { [ "$2" -ge 900 ] && [ "$2" -lt 5000 ]; } || esec "$1: S trebuia sa astepte lock_timeout-ul (0,9-5 s), a durat $2 ms"; }
# asteptarea se vede in pg_locks: exact o sesiune blocata de pid-ul lui H; sondaj la 20 ms intr-o singura instructiune (S are 1 s).
# $3 (optional) = expresia regulata a tipului de lock asteptat (pg_locks.locktype): toate lock-urile neacordate blocate de H au acest tip
asteapta_s_blocata() {
  local tip=${3:-.}
  "${PSQL[@]}" -c "DO 'BEGIN FOR i IN 1..400 LOOP IF (SELECT count(DISTINCT w.pid) FROM pg_locks w WHERE NOT w.granted AND $2 = ANY (pg_blocking_pids(w.pid))) = 1 AND NOT EXISTS (SELECT 1 FROM pg_locks w WHERE NOT w.granted AND $2 = ANY (pg_blocking_pids(w.pid)) AND w.locktype !~ ''$tip'') THEN RETURN; END IF; PERFORM pg_sleep(0.02); END LOOP; RAISE EXCEPTION ''S nu asteapta''; END'" >/dev/null 2>&1 \
    || esec "$1: sesiunea S nu a ajuns sa astepte (doar) un lock de tipul $tip tinut de H"
}
cod() { printf '%s' "${1%%|*}"; }
msg() { local r=${1#*|}; printf '%s' "${r%%|*}"; }
rand() { printf '%s' "${1##*|}"; }
ocupat() { [ "$(cod "$1")" = PT409 ] && case "$(msg "$1")" in *"chiar acum"*) true ;; *) false ;; esac; }
versiune_refuz() { [ "$(cod "$1")" = PT409 ] && case "$(msg "$1")" in *"modificat"*) true ;; *) false ;; esac; }

# C1-C4: H tine prima salvare (necomisa) a saptamanii W
porneste_h
pas_h 1 'BEGIN;'; [ "$REZ" = 00000 ] || esec "BEGIN in H: $REZ"
pas_h 2 "$CA_OM"; [ "$REZ" = 00000 ] || esec "rolul in H: $REZ"
pid_h 3
pas_h 4 "$(cerere "$P1" "$W" "$K1")"; [ "$REZ" = 00000 ] || esec "salvarea in H (necomisa): $REZ"
sesiune_s_fundal "$(cerere "$P1" "$W" "$(cheie)")"
asteapta_s_blocata C1 "$HPG" '^advisory$'
termina_s
ocupat "$REZ_S" || esec "C1: a doua prima salvare a aceleiasi saptamani trebuia refuzata curat (PT409, ocupat), a dat $REZ_S"
durata_ok C1 "$MS_S"
echo "OK C1 aceeasi saptamana, in timpul altei prime salvari -> asteapta lacatul pe proiect (advisory), apoi PT409 dupa $MS_S ms, nimic scris"
sesiune_s_fundal "$(cerere "$P1" "$W" "$K1")"
asteapta_s_blocata C2 "$HPG" '^advisory$'
termina_s
ocupat "$REZ_S" || esec "C2: retrimiterea cu aceeasi cheie in timpul primei trebuia sa astepte cheia (PT409), a dat $REZ_S"
durata_ok C2 "$MS_S"
echo "OK C2 aceeasi cheie retrimisa in timpul primei -> asteapta cheia (advisory), apoi PT409 dupa $MS_S ms, nu o a doua operatie"
sesiune_s_fundal "$(cerere "$P1" "$W2" "$(cheie)")"
asteapta_s_blocata C3 "$HPG" '^advisory$'
termina_s
ocupat "$REZ_S" || esec "C3: prima salvare a altei saptamani a aceluiasi proiect trebuia sa astepte proiectul (PT409), a dat $REZ_S"
durata_ok C3 "$MS_S"
echo "OK C3 prima salvare a altei saptamani a aceluiasi proiect -> asteapta lacatul pe proiect (advisory), apoi PT409 dupa $MS_S ms"
if [[ "$P2" =~ ^[0-9]+$ ]]; then
  S=$(sesiune_s "$(cerere "$P2" "$W" "$(cheie)")")
  [ "$(cod "$S")" = 00000 ] || esec "C4: acelasi om, aceeasi zi, alt proiect trebuia sa treaca (doar avertisment), a dat $S"
  echo "OK C4 acelasi om, aceeasi zi, alt proiect -> trece (avertisment, fara asteptare)"
else
  echo "NEACOPERIT C4: clona are un singur proiect"
fi

# C5: S asteapta in fundal; H anuleaza -> S trece
sesiune_s_fundal "$(cerere "$P1" "$W" "$(cheie)")"
asteapta_s_blocata C5 "$HPG"
opreste_h 5 'ROLLBACK;'
termina_s; S=$REZ_S
[ "$(cod "$S")" = 00000 ] || esec "C5: dupa anularea lui H, salvarea care astepta trebuia sa treaca, a dat $S"
case "$(rand "$S")" in *'"versiune": 1'*) ;; *) esec "C5: salvarea care a asteptat trebuia sa dea versiunea 1: $(rand "$S")" ;; esac
echo "OK C5 salvarea care asteapta trece dupa anularea celeilalte (versiunea 1, $MS_S ms cap-coada), fara deadlock"

# C11: doua salvari in aceeasi tranzactie (in afara contractului): H tine prima salvare a lui W2 (lacatul pe proiect); S asteapta lacatul
#      fara antet; H face si prima salvare a lui W -> trece imediat (nu asteapta nimic tinut de S); S iese PT409 ocupat. Totul anulat.
porneste_h
pas_h 41 'BEGIN;'; [ "$REZ" = 00000 ] || esec "C11: BEGIN in H: $REZ"
pas_h 42 "$CA_OM"; [ "$REZ" = 00000 ] || esec "C11: rolul in H: $REZ"
pid_h 43
pas_h 44 "$(cerere "$P1" "$W2" "$(cheie)")"; [ "$REZ" = 00000 ] || esec "C11: prima salvare a lui W2 in H (necomisa): $REZ"
sesiune_s_fundal "$(cerere "$P1" "$W" "$(cheie)")"
asteapta_s_blocata C11 "$HPG" '^advisory$'
T0=$(acum_ms)
pas_h 45 "$(cerere "$P1" "$W" "$(cheie)")"; [ "$REZ" = 00000 ] || esec "C11: a doua salvare din tranzactia lui H trebuia sa treaca fara ciclu, a dat $REZ"
T1=$(( $(acum_ms) - T0 ))
[ "$T1" -lt 900 ] || esec "C11: a doua salvare din H a asteptat $T1 ms (ar fi trebuit sa nu astepte nimic tinut de S)"
termina_s
ocupat "$REZ_S" || esec "C11: S trebuia sa iasa PT409 ocupat (a asteptat lacatul pe proiect), a dat $REZ_S"
opreste_h 46 'ROLLBACK;'
echo "OK C11 doua salvari in aceeasi tranzactie: a doua trece in $T1 ms (S asteapta lacatul pe proiect fara antet: niciun ciclu), S iese PT409"

# C12: tranzactie REPEATABLE READ / SERIALIZABLE -> refuz imediat PLAN_IZOLARE (alegerea sursei cere snapshot nou dupa lacat)
for IZ in 'REPEATABLE READ' 'SERIALIZABLE'; do
  S=$(printf 'BEGIN ISOLATION LEVEL %s;\n%s\n\\set REZ_R -\n%s \\gset\n\\echo REZ :SQLSTATE|:LAST_ERROR_MESSAGE|:REZ_R\nROLLBACK;\n' "$IZ" "$CA_OM" "$(stmt_s "$(cerere "$P1" "$W" "$(cheie)")")" \
    | "${PSQL[@]}" -v ON_ERROR_STOP=0 -At -f - 2>/dev/null | sed -n 's/^REZ //p' | tail -n 1)
  { [ "$(cod "$S")" = PT400 ] && case "$(msg "$S")" in *"READ COMMITTED"*) true ;; *) false ;; esac; } || esec "C12: salvarea sub $IZ trebuia refuzata (PLAN_IZOLARE), a dat $S"
done
echo "OK C12 salvarea sub REPEATABLE READ / SERIALIZABLE -> refuz PLAN_IZOLARE, nimic scris"

# C6-C9: antetul deja comis si preluarea (doar in modul comis, pe o clona de unica folosinta)
ASTEPTAT=0
if [ "${PROBA_328_COMITE:-}" = da ]; then
  [ "$("${PSQL[@]}" -At -c "SELECT count(*) FROM public.executie_plan_saptamani WHERE proiect_id = $P1")" = 0 ] || esec 'C6: proiectul are deja planuri'
  # W3, versiunea 1, COMISA (o echipa cu omul E luni si duminica)
  printf 'BEGIN;\n%s\n%s\nCOMMIT;\n' "$CA_OM" "$(cerere "$P1" "$W3" "$(cheie)")" | "${PSQL[@]}" -At -f - >/dev/null \
    || esec 'C6: prima salvare comisa a saptamanii W3'
  TID=$("${PSQL[@]}" -At -c "SELECT id FROM public.executie_plan_echipe WHERE proiect_id = $P1 AND luni = '$W3'")
  [[ "$TID" =~ ^[0-9]+$ ]] || esec "C6: echipa saptamanii W3: $TID"
  # H: scoate omul E de luni (versiunea 1 -> 2), necomis; S: aceeasi saptamana cu versiunea 1
  scoate() { salveaza "$P1" "$W3" "$1" 1 null '[]' "[$(mutare "$W3" "\"$TID\"" null)]"; }
  porneste_h
  pas_h 11 'BEGIN;'; [ "$REZ" = 00000 ] || esec "C6: BEGIN in H: $REZ"
  pas_h 12 "$CA_OM"; [ "$REZ" = 00000 ] || esec "C6: rolul in H: $REZ"
  pid_h 13
  pas_h 14 "$(scoate "$(cheie)")"; [ "$REZ" = 00000 ] || esec "C6: versiunea 2 in H (necomisa): $REZ"
  sesiune_s_fundal "$(scoate "$(cheie)")"
  asteapta_s_blocata C6 "$HPG" '^(transactionid|tuple)$'
  termina_s
  ocupat "$REZ_S" || esec "C6: salvarea pe antetul comis, blocat de H, trebuia sa iasa PT409 ocupat, a dat $REZ_S"
  durata_ok C6 "$MS_S"
  echo "OK C6 antet comis, blocat de alta salvare -> asteapta randul (FOR UPDATE), apoi PT409 dupa $MS_S ms"
  # C8: materializarea saptamanii urmatoare din sursa blocata de H
  SURSA1="{\"zi\": \"$(zi "$W3" 6)\", \"versiune\": 1}"
  sesiune_s_fundal "$(salveaza "$P1" "$W4" "$(cheie)" 0 "$SURSA1" '[]' '[]')"
  asteapta_s_blocata C8 "$HPG" '^(transactionid|tuple)$'
  termina_s
  ocupat "$REZ_S" || esec "C8: materializarea din sursa blocata de H trebuia sa iasa PT409 ocupat, a dat $REZ_S"
  durata_ok C8 "$MS_S"
  echo "OK C8 materializarea dintr-o sursa salvata chiar acum -> asteapta antetul sursei (FOR SHARE), apoi PT409 dupa $MS_S ms"
  sesiune_s_fundal "$(scoate "$(cheie)")"
  asteapta_s_blocata C7 "$HPG" '^(transactionid|tuple)$'
  opreste_h 15 'COMMIT;'; [ "$REZ" = 00000 ] || esec "C7: COMMIT in H: $REZ"
  termina_s
  versiune_refuz "$REZ_S" || esec "C7: dupa COMMIT-ul lui H, salvarea cu versiunea 1 trebuia refuzata cu PLAN_VERSIUNE, a dat $REZ_S"
  [ "$("${PSQL[@]}" -At -c "SELECT versiune FROM public.executie_plan_saptamani WHERE proiect_id = $P1 AND luni = '$W3'")" = 2 ] || esec 'C7: versiunea comisa nu e 2'
  echo "OK C7 CAS dupa COMMIT: salvarea care astepta citeste versiunea 2 si e refuzata (PLAN_VERSIUNE), nimic scris peste"
  # C9: doua sesiuni materializeaza simultan W4 (preluata din duminica W3, versiunea 2)
  SURSA2="{\"zi\": \"$(zi "$W3" 6)\", \"versiune\": 2}"
  materializeaza() { salveaza "$P1" "$W4" "$1" 0 "$SURSA2" '[]' '[]'; }
  porneste_h
  pas_h 21 'BEGIN;'; [ "$REZ" = 00000 ] || esec "C9: BEGIN in H: $REZ"
  pas_h 22 "$CA_OM"; [ "$REZ" = 00000 ] || esec "C9: rolul in H: $REZ"
  pid_h 23
  pas_h 24 "$(materializeaza "$(cheie)")"; [ "$REZ" = 00000 ] || esec "C9: materializarea in H (necomisa): $REZ"
  sesiune_s_fundal "$(materializeaza "$(cheie)")"
  asteapta_s_blocata C9 "$HPG" '^advisory$'
  termina_s
  ocupat "$REZ_S" || esec "C9: a doua materializare simultana trebuia sa iasa PT409 ocupat, a dat $REZ_S"
  durata_ok C9 "$MS_S"
  sesiune_s_fundal "$(materializeaza "$(cheie)")"
  asteapta_s_blocata C9b "$HPG" '^advisory$'
  opreste_h 25 'COMMIT;'; [ "$REZ" = 00000 ] || esec "C9: COMMIT in H: $REZ"
  termina_s
  versiune_refuz "$REZ_S" || esec "C9: dupa COMMIT-ul materializarii lui H, a doua materializare trebuia refuzata cu PLAN_VERSIUNE, a dat $REZ_S"
  [ "$("${PSQL[@]}" -At -c "SELECT s.versiune || '|' || s.preluat_din || '|' || (SELECT count(*) FROM public.executie_plan_alocari a WHERE a.saptamana_id = s.id AND a.employee_id = $E) || '|' || (SELECT count(*) FROM public.executie_plan_operatii o WHERE o.saptamana_id = s.id) FROM public.executie_plan_saptamani s WHERE s.proiect_id = $P1 AND s.luni = '$W4'")" = "1|$(zi "$W3" 6)|7|1" ] \
    || esec 'C9: saptamana W4 nu e materializata o singura data (versiunea 1, preluata din duminica W3, 7 zile, o operatie)'
  echo "OK C9 doua sesiuni materializeaza simultan -> una asteapta si iese PT409 ocupat, dupa COMMIT iese PLAN_VERSIUNE; o singura materializare comisa"
  # C10: saptamana intermediara W5 materializata de H; S materializeaza W6 cu sursa citita inainte (W4 duminica, versiunea 1)
  W5=$(zi "$W4" 7); W6=$(zi "$W4" 14)
  SURSA_W4="{\"zi\": \"$(zi "$W4" 6)\", \"versiune\": 1}"
  porneste_h
  pas_h 31 'BEGIN;'; [ "$REZ" = 00000 ] || esec "C10: BEGIN in H: $REZ"
  pas_h 32 "$CA_OM"; [ "$REZ" = 00000 ] || esec "C10: rolul in H: $REZ"
  pid_h 33
  pas_h 34 "$(salveaza "$P1" "$W5" "$(cheie)" 0 "$SURSA_W4" '[]' '[]')"; [ "$REZ" = 00000 ] || esec "C10: materializarea W5 in H (necomisa): $REZ"
  S=$(sesiune_s "$(salveaza "$P1" "$W3" "$(cheie)" 2 null '[]' '[]')")
  [ "$(cod "$S")" = 00000 ] || esec "C10: salvarea unei saptamani deja salvate trebuia sa treaca fara asteptare, a dat $S"
  echo "OK C10a salvarea unei saptamani deja salvate trece in paralel cu o prima salvare a proiectului"
  sesiune_s_fundal "$(salveaza "$P1" "$W6" "$(cheie)" 0 "$SURSA_W4" '[]' '[]')"
  asteapta_s_blocata C10 "$HPG" '^advisory$'
  opreste_h 35 'COMMIT;'; [ "$REZ" = 00000 ] || esec "C10: COMMIT in H: $REZ"
  termina_s
  { [ "$(cod "$REZ_S")" = PT409 ] && case "$(msg "$REZ_S")" in *"se preia"*) true ;; *) false ;; esac; } \
    || esec "C10: dupa COMMIT-ul saptamanii intermediare, materializarea din sursa veche trebuia refuzata (PLAN_VERSIUNE, sursa schimbata), a dat $REZ_S"
  [ "$("${PSQL[@]}" -At -c "SELECT count(*) FROM public.executie_plan_saptamani WHERE proiect_id = $P1 AND luni = '$W6'")" = 0 ] || esec 'C10: W6 nu trebuia salvata'
  echo "OK C10 saptamana intermediara comisa in timpul unei prime salvari -> aceasta asteapta proiectul si iese PLAN_VERSIUNE (sursa schimbata), nimic scris"
  ASTEPTAT=26
  echo "ATENTIE: modul comis a lasat planuri pe aceasta clona (saptamanile $W3, $W4); revenirea 20270328a va refuza aici - clona e de unica folosinta"
else
  echo "NEACOPERIT C6: antet deja comis (PROBA_328_COMITE=da, doar pe o clona de unica folosinta)"
  echo "NEACOPERIT C8: materializare dintr-o sursa salvata chiar acum (PROBA_328_COMITE=da)"
  echo "NEACOPERIT C7: CAS dupa COMMIT (PROBA_328_COMITE=da)"
  echo "NEACOPERIT C9: doua materializari simultane ale unei saptamani preluate (PROBA_328_COMITE=da)"
  echo "NEACOPERIT C10: saptamana intermediara comisa in timpul unei prime salvari (PROBA_328_COMITE=da)"
fi

DUPA=$("${PSQL[@]}" -At -c "$NUMARA")
[ $(( DUPA - INAINTE )) = "$ASTEPTAT" ] || esec "randuri noi in tabelele planului: $INAINTE -> $DUPA (asteptat +$ASTEPTAT)"
echo PROBA_CONCURENTA_GATA
