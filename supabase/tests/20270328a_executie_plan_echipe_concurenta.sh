#!/usr/bin/env bash
# Proba de CONCURENTA pe CLONA pentru 20270328a (L01 / L04 / L06): doua salvari ale planului de echipe in acelasi timp.
# O ruleaza sesiunea coordonatoare, DOAR pe clona, DUPA aplicarea migrarii 20270328a, cu variabilele PG* ale clonei in mediu si cu acordul
# explicit ca pe clona se pot rula apeluri de proba:  PROBA_328_CLONA=da bash supabase/tests/20270328a_executie_plan_echipe_concurenta.sh
# De ce nu local: cu o singura conexiune (PGlite) lock-urile nu au niciun efect vizibil. Aici a doua salvare vine cat prima e inca necomisa.
# In modul implicit NIMIC nu se comite: ambele sesiuni anuleaza (ROLLBACK) fiecare apel. Jurnalul si cheile planului sunt doar-adaugare, deci un apel comis ar
# lasa randuri care nu se mai pot sterge si ar bloca revenirea 20270328a (ea refuza cand exista planuri). La final se verifica: zero randuri.
# Mecanica (tiparul 20270326a): sesiunea H (psql tinut deschis prin coproc) face salvarea si se opreste la un marcaj (\warn PAS_<n> :SQLSTATE),
# necomisa; abia apoi sesiunea S (psql separat) incearca operatia concurenta. Ambele lucreaza ca utilizator authenticated (SET LOCAL ROLE +
# claim-ul sub al unui profil owner). RPC-urile de scriere au lock_timeout = 1 s (in definitia functiei) si transforma asteptarea expirata in
# refuzul curat PT409 / "salvat chiar acum de altcineva" (HTTP 409 pe ecran, nu 500).
#   C1: H salveaza saptamana W (necomisa). S salveaza ACEEASI saptamana (versiunea 0, alta cheie) -> PT409 (planul e ocupat), nu o a doua
#       saptamana / o a doua versiune 1. Mutantul "fara rand de antet blocat" ar lasa S sa scrie peste.
#   C2: H tine aceeasi salvare. S retrimite ACEEASI cheie cu acelasi continut (raspuns pierdut, buton apasat de doua ori) -> PT409 (lock-ul
#       cheii), nu o a doua operatie.
#   C3: H tine aceeasi salvare. S salveaza ALTA saptamana a aceluiasi proiect -> trece (00000, ok:true): lock-ul e pe saptamana, nu pe proiect.
#   C4: (daca clona are al doilea proiect) H tine salvarea cu omul E in ziua W. S pune acelasi om in aceeasi zi pe ALT proiect -> trece:
#       intre proiecte e doar avertisment, fara asteptare.
#   C5: H tine salvarea; S salveaza aceeasi saptamana in FUNDAL -> asteapta (confirmat in pg_locks: blocata de pid-ul lui H); H anuleaza ->
#       S trece (00000, versiunea 1): asteptarea scurta se termina cu salvarea, fara deadlock si fara refuz.
#   C1 si C2 ruleaza S in fundal si citesc din pg_locks TIPUL lock-ului pe care asteapta: C1 = transactionid (inserarea antetului necomis al
#   lui H), C2 = advisory (cheia cererii) - deci cele doua refuzuri vin din mecanisme diferite; durata lui S (cap-coada, cu pornirea psql)
#   trebuie sa fie >= 0,9 s (a asteptat lock_timeout-ul de 1 s) si < 5 s.
# MODUL COMIS (optional, DOAR pe o clona de unica folosinta: PROBA_328_COMITE=da). Lasa planuri comise in tabelele doar-adaugare, deci
# revenirea 20270328a va refuza pe acea clona dupa proba. Acopera cazul antetului DEJA comis (randul exista, blocarea e FOR UPDATE):
#   C6: antetul saptamanii W3 comis (versiunea 1); H salveaza W3 (versiunea 1 -> 2, necomis); S salveaza W3 cu versiunea 1 -> asteapta
#       randul antetului modificat de H (pg_locks: transactionid / tuple, NU advisory; verificarea de unicitate a inserarii ON CONFLICT sau
#       FOR UPDATE, ambele pe randul lui H) si iese PT409 ocupat dupa ~1 s.
#   C7: S salveaza din nou W3 cu versiunea 1, in fundal, blocata de H; H face COMMIT -> S citeste versiunea 2 si iese PLAN_VERSIUNE
#       (CAS dupa COMMIT: nicio scriere peste salvarea comisa a celuilalt).
#   La final: exact +5 randuri numarate (1 saptamana + 2 operatii + 2 jurnale; alocarea primei salvari e scoasa de a doua).
# Fara PROBA_328_COMITE=da, C6 / C7 apar ca NEACOPERIT, iar verificarea finala cere zero randuri noi.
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

# 0. preconditii: migrarea aplicata, un owner, doua proiecte (al doilea optional), un angajat, saptamanile probei goale
"${PSQL[@]}" -At -c "SELECT 1 FROM pg_proc WHERE proname = 'fn_executie_plan_salveaza_lot'" | grep -q 1 || { echo 'PROBA_CONCURENTA: 20270328a nu e aplicata pe clona; nimic facut'; exit 2; }
UID_=$("${PSQL[@]}" -At -c "SELECT id FROM public.profiles WHERE is_owner ORDER BY id LIMIT 1")
UUID_RE='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
[[ "$UID_" =~ $UUID_RE ]] || esec 'niciun profil owner pentru claim-ul sub'
P1=$("${PSQL[@]}" -At -c "SELECT min(id) FROM public.executie_proiecte")
P2=$("${PSQL[@]}" -At -c "SELECT coalesce(min(id)::text, '') FROM public.executie_proiecte WHERE id > (SELECT min(id) FROM public.executie_proiecte)")
E=$("${PSQL[@]}" -At -c "SELECT id FROM public.employees ORDER BY active IS NOT TRUE, id LIMIT 1")
W=$("${PSQL[@]}" -At -c "SELECT (d + (8 - EXTRACT(ISODOW FROM d))::integer + 63)::text FROM (SELECT public.fn_executie_plan_azi() AS d) x")
W2=$("${PSQL[@]}" -At -c "SELECT ('$W'::date + 7)::text")
[[ "$P1" =~ ^[0-9]+$ && "$E" =~ ^[0-9]+$ && "$W" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || esec "preconditii: proiect / angajat / saptamana: $P1 / $E / $W"
NUMARA="SELECT (SELECT count(*) FROM public.executie_plan_saptamani) + (SELECT count(*) FROM public.executie_plan_alocari) + (SELECT count(*) FROM public.executie_plan_operatii) + (SELECT count(*) FROM public.executie_plan_jurnal)"
INAINTE=$("${PSQL[@]}" -At -c "$NUMARA")
[ "$("${PSQL[@]}" -At -c "SELECT count(*) FROM public.executie_plan_saptamani WHERE luni IN ('$W', '$W2')")" = 0 ] || esec 'saptamanile probei au deja planuri pe clona'
CA_OM="SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '$UID_', true); SELECT set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', '$UID_')::text, true);"
# cererea de salvare (forma ecranului): proiect, luni, cheie; o echipa noua cu omul E in ziua de luni
cerere() {
  printf "SELECT public.fn_executie_plan_salveaza_lot('{\"proiect_id\": %s, \"luni\": \"%s\", \"versiune\": 0, \"cheie\": \"%s\", \"echipe\": [{\"id\": null, \"ref\": \"a\", \"denumire\": \"Proba concurenta\", \"ordine\": 0, \"sarcina\": null, \"zile\": [], \"alocari\": [{\"data\": \"%s\", \"employee_id\": %s}]}]}'::jsonb) AS r;" "$1" "$2" "$3" "$2" "$E"
}
K1=$("${PSQL[@]}" -At -c "SELECT gen_random_uuid()")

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

# C1-C4: H tine o salvare necomisa a saptamanii W
porneste_h
pas_h 1 'BEGIN;'; [ "$REZ" = 00000 ] || esec "BEGIN in H: $REZ"
pas_h 2 "$CA_OM"; [ "$REZ" = 00000 ] || esec "rolul in H: $REZ"
# pid-ul lui H, citit din H (pentru pg_locks la C5)
printf 'SELECT pg_backend_pid() AS h_pid \\gset\n\\warn PAS_3 :h_pid\n' >&"$HIN"
HPG=''
while IFS= read -r -t 60 -u "$HOUT" l; do case "$l" in "PAS_3 "*) HPG=${l#"PAS_3 "}; break ;; esac; done
[[ "$HPG" =~ ^[0-9]+$ ]] || esec "pid-ul lui H: $HPG"
pas_h 4 "$(cerere "$P1" "$W" "$K1")"; [ "$REZ" = 00000 ] || esec "salvarea in H (necomisa): $REZ"
sesiune_s_fundal "$(cerere "$P1" "$W" "$("${PSQL[@]}" -At -c "SELECT gen_random_uuid()")")"
asteapta_s_blocata C1 "$HPG" '^transactionid$'
termina_s
ocupat "$REZ_S" || esec "C1: a doua salvare a aceleiasi saptamani trebuia refuzata curat (PT409, ocupat), a dat $REZ_S"
durata_ok C1 "$MS_S"
echo "OK C1 aceeasi saptamana, in timpul altei salvari -> asteapta antetul (transactionid), apoi PT409 dupa $MS_S ms, nimic scris"
sesiune_s_fundal "$(cerere "$P1" "$W" "$K1")"
asteapta_s_blocata C2 "$HPG" '^advisory$'
termina_s
ocupat "$REZ_S" || esec "C2: retrimiterea cu aceeasi cheie in timpul primei trebuia sa astepte cheia (PT409), a dat $REZ_S"
durata_ok C2 "$MS_S"
echo "OK C2 aceeasi cheie retrimisa in timpul primei -> asteapta cheia (advisory), apoi PT409 dupa $MS_S ms, nu o a doua operatie"
S=$(sesiune_s "$(cerere "$P1" "$W2" "$("${PSQL[@]}" -At -c "SELECT gen_random_uuid()")")")
[ "$(cod "$S")" = 00000 ] || esec "C3: alta saptamana a aceluiasi proiect trebuia sa treaca, a dat $S"
case "$(rand "$S")" in *'"ok": true'*) ;; *) esec "C3: raspunsul trebuia ok:true: $(rand "$S")" ;; esac
echo "OK C3 alta saptamana a aceluiasi proiect -> trece in paralel (lock pe saptamana, nu pe proiect)"
if [[ "$P2" =~ ^[0-9]+$ ]]; then
  S=$(sesiune_s "$(cerere "$P2" "$W" "$("${PSQL[@]}" -At -c "SELECT gen_random_uuid()")")")
  [ "$(cod "$S")" = 00000 ] || esec "C4: acelasi om, aceeasi zi, alt proiect trebuia sa treaca (doar avertisment), a dat $S"
  echo "OK C4 acelasi om, aceeasi zi, alt proiect -> trece (avertisment, fara asteptare)"
else
  echo "NEACOPERIT C4: clona are un singur proiect"
fi

# C5: S asteapta in fundal; H anuleaza -> S trece
sesiune_s_fundal "$(cerere "$P1" "$W" "$("${PSQL[@]}" -At -c "SELECT gen_random_uuid()")")"
asteapta_s_blocata C5 "$HPG"
opreste_h 5 'ROLLBACK;'
termina_s; S=$REZ_S
[ "$(cod "$S")" = 00000 ] || esec "C5: dupa anularea lui H, salvarea care astepta trebuia sa treaca, a dat $S"
case "$(rand "$S")" in *'"versiune": 1'*) ;; *) esec "C5: salvarea care a asteptat trebuia sa dea versiunea 1: $(rand "$S")" ;; esac
echo "OK C5 salvarea care asteapta trece dupa anularea celeilalte (versiunea 1, $MS_S ms cap-coada), fara deadlock"

# C6 / C7: antetul deja comis (doar in modul comis, pe o clona de unica folosinta)
ASTEPTAT=0
# cererea cu versiunea 1 pentru W3: saptamana golita (fara echipe)
gol() {
  printf "SELECT public.fn_executie_plan_salveaza_lot('{\"proiect_id\": %s, \"luni\": \"%s\", \"versiune\": 1, \"cheie\": \"%s\", \"echipe\": []}'::jsonb) AS r;" "$P1" "$W3" "$1"
}
if [ "${PROBA_328_COMITE:-}" = da ]; then
  W3=$("${PSQL[@]}" -At -c "SELECT ('$W'::date + 14)::text")
  [ "$("${PSQL[@]}" -At -c "SELECT count(*) FROM public.executie_plan_saptamani WHERE luni = '$W3'")" = 0 ] || esec 'C6: saptamana W3 are deja planuri'
  # versiunea 1, COMISA (o echipa cu omul E)
  printf 'BEGIN;\n%s\n%s\nCOMMIT;\n' "$CA_OM" "$(cerere "$P1" "$W3" "$("${PSQL[@]}" -At -c "SELECT gen_random_uuid()")")" | "${PSQL[@]}" -At -f - >/dev/null \
    || esec 'C6: prima salvare comisa a saptamanii W3'
  porneste_h
  pas_h 11 'BEGIN;'; [ "$REZ" = 00000 ] || esec "C6: BEGIN in H: $REZ"
  pas_h 12 "$CA_OM"; [ "$REZ" = 00000 ] || esec "C6: rolul in H: $REZ"
  printf 'SELECT pg_backend_pid() AS h_pid \\gset\n\\warn PAS_13 :h_pid\n' >&"$HIN"
  HPG=''
  while IFS= read -r -t 60 -u "$HOUT" l; do case "$l" in "PAS_13 "*) HPG=${l#"PAS_13 "}; break ;; esac; done
  [[ "$HPG" =~ ^[0-9]+$ ]] || esec "C6: pid-ul lui H: $HPG"
  pas_h 14 "$(gol "$("${PSQL[@]}" -At -c "SELECT gen_random_uuid()")")"; [ "$REZ" = 00000 ] || esec "C6: versiunea 2 in H (necomisa): $REZ"
  sesiune_s_fundal "$(gol "$("${PSQL[@]}" -At -c "SELECT gen_random_uuid()")")"
  asteapta_s_blocata C6 "$HPG" '^(transactionid|tuple)$'
  termina_s
  ocupat "$REZ_S" || esec "C6: salvarea pe antetul comis, blocat de H, trebuia sa iasa PT409 ocupat, a dat $REZ_S"
  durata_ok C6 "$MS_S"
  echo "OK C6 antet comis, blocat de alta salvare -> asteapta randul (FOR UPDATE), apoi PT409 dupa $MS_S ms"
  sesiune_s_fundal "$(gol "$("${PSQL[@]}" -At -c "SELECT gen_random_uuid()")")"
  asteapta_s_blocata C7 "$HPG" '^(transactionid|tuple)$'
  opreste_h 15 'COMMIT;'; [ "$REZ" = 00000 ] || esec "C7: COMMIT in H: $REZ"
  termina_s
  { [ "$(cod "$REZ_S")" = PT409 ] && case "$(msg "$REZ_S")" in *"modificat"*) true ;; *) false ;; esac; } \
    || esec "C7: dupa COMMIT-ul lui H, salvarea cu versiunea 1 trebuia refuzata cu PLAN_VERSIUNE, a dat $REZ_S"
  [ "$("${PSQL[@]}" -At -c "SELECT versiune FROM public.executie_plan_saptamani WHERE proiect_id = $P1 AND luni = '$W3'")" = 2 ] || esec 'C7: versiunea comisa nu e 2'
  echo "OK C7 CAS dupa COMMIT: salvarea care astepta citeste versiunea 2 si e refuzata (PLAN_VERSIUNE), nimic scris peste"
  ASTEPTAT=5
  echo "ATENTIE: modul comis a lasat planuri pe aceasta clona (saptamana $W3); revenirea 20270328a va refuza aici - clona e de unica folosinta"
else
  echo "NEACOPERIT C6: antet deja comis (PROBA_328_COMITE=da, doar pe o clona de unica folosinta)"
  echo "NEACOPERIT C7: CAS dupa COMMIT (PROBA_328_COMITE=da, doar pe o clona de unica folosinta)"
fi

DUPA=$("${PSQL[@]}" -At -c "$NUMARA")
[ $(( DUPA - INAINTE )) = "$ASTEPTAT" ] || esec "randuri noi in tabelele planului: $INAINTE -> $DUPA (asteptat +$ASTEPTAT)"
echo PROBA_CONCURENTA_GATA
