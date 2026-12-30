#!/usr/bin/env bash
# Proba de CONCURENTA pe CLONA pentru 20270328a (L01 / L04 / L06): doua salvari ale planului de echipe in acelasi timp.
# O ruleaza sesiunea coordonatoare, DOAR pe clona, DUPA aplicarea migrarii 20270328a, cu variabilele PG* ale clonei in mediu si cu acordul
# explicit ca pe clona se pot rula apeluri de proba:  PROBA_328_CLONA=da bash supabase/tests/20270328a_executie_plan_echipe_concurenta.sh
# De ce nu local: cu o singura conexiune (PGlite) lock-urile nu au niciun efect vizibil. Aici a doua salvare vine cat prima e inca necomisa.
# NIMIC nu se comite: ambele sesiuni anuleaza (ROLLBACK) fiecare apel. Jurnalul si cheile planului sunt doar-adaugare, deci un apel comis ar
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
sesiune_s_fundal() {
  rm -f "$TMP/s.rez"
  ( sesiune_s "$1" > "$TMP/s.rez" ) &
  SPID=$!
}
# asteptarea se vede in pg_locks: exact o sesiune blocata de pid-ul lui H; sondaj la 20 ms intr-o singura instructiune (S are 1 s)
asteapta_s_blocata() {
  "${PSQL[@]}" -c "DO 'BEGIN FOR i IN 1..400 LOOP IF (SELECT count(DISTINCT w.pid) FROM pg_locks w WHERE NOT w.granted AND $2 = ANY (pg_blocking_pids(w.pid))) = 1 THEN RETURN; END IF; PERFORM pg_sleep(0.02); END LOOP; RAISE EXCEPTION ''S nu asteapta''; END'" >/dev/null 2>&1 \
    || esec "$1: sesiunea S nu a ajuns sa astepte un lock tinut de H"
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
S=$(sesiune_s "$(cerere "$P1" "$W" "$("${PSQL[@]}" -At -c "SELECT gen_random_uuid()")")")
ocupat "$S" || esec "C1: a doua salvare a aceleiasi saptamani trebuia refuzata curat (PT409, ocupat), a dat $S"
echo "OK C1 aceeasi saptamana, in timpul altei salvari -> PT409 (planul e salvat chiar acum), nimic scris"
S=$(sesiune_s "$(cerere "$P1" "$W" "$K1")")
ocupat "$S" || esec "C2: retrimiterea cu aceeasi cheie in timpul primei trebuia sa astepte cheia (PT409), a dat $S"
echo "OK C2 aceeasi cheie retrimisa in timpul primei -> PT409, nu o a doua operatie"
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
wait "$SPID" || true; SPID=''
S=$(cat "$TMP/s.rez" 2>/dev/null || true)
[ "$(cod "$S")" = 00000 ] || esec "C5: dupa anularea lui H, salvarea care astepta trebuia sa treaca, a dat $S"
case "$(rand "$S")" in *'"versiune": 1'*) ;; *) esec "C5: salvarea care a asteptat trebuia sa dea versiunea 1: $(rand "$S")" ;; esac
echo "OK C5 salvarea care asteapta trece dupa anularea celeilalte (versiunea 1), fara deadlock"

DUPA=$("${PSQL[@]}" -At -c "$NUMARA")
[ "$INAINTE" = "$DUPA" ] || esec "s-a comis ceva in tabelele planului: $INAINTE -> $DUPA"
echo PROBA_CONCURENTA_GATA
