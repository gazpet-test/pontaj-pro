#!/usr/bin/env bash
# Proba de CONCURENTA pe CLONA pentru 20270325a (L01 / L06 / L25): pragul de aprobare pe liniile comenzii emise (trigger AFTER pe
# comenzi_furnizor_linii, FOR NO KEY UPDATE NOWAIT pe comanda) fata de o a doua crestere in paralel si fata de schimbarea cursului.
# O ruleaza sesiunea coordonatoare, DOAR pe clona, DUPA aplicarea migrarii 20270325a, cu variabilele PG* ale clonei in mediu si cu acordul
# explicit ca pe clona se pot scrie date de proba:  PROBA_325_CLONA_SCRIE=da bash supabase/tests/20270325a_achizitii_curs_valuta_concurenta.sh
# De ce nu local: cu o singura conexiune (PGlite) lock-ul pe comanda nu are niciun efect vizibil; mutantul "fara lock" trece toate scenariile
# probei locale (declarat acolo). Aici a doua operatie vine cat prima e inca necomisa si tine lock-ul.
# Ce scrie (COMIS, apoi STERS la final, si in trap): o comanda de proba 'PROBA325C-<pid>' (EUR, curs 4.98, emisa, fara aprobari, fara
# furnizor / proiect) cu doua repere de 200 x 1 EUR (400 EUR = 1.992 lei, sub prag). Toate operatiile de proba (UPDATE pe repere / pe curs)
# sunt ANULATE (ROLLBACK in ambele sesiuni); la final se verifica amprenta comenzii si a reperelor (identica), apoi datele de proba se sterg.
# Nimic nu ramane. NU pe productie.
# Mecanica (tiparul 20270322a): sesiunea H (psql tinut deschis prin coproc) ia lock-ul si se opreste la un marcaj (\warn PAS_<n> :SQLSTATE);
# abia apoi sesiunea S (psql sincron, lock_timeout scurt) incearca operatia concurenta. SQLSTATE-ul vine din psql (:SQLSTATE), mesajul din
# :LAST_ERROR_MESSAGE. Ambele sesiuni lucreaza ca utilizator authenticated (SET LOCAL ROLE + claim-ul sub al unui profil owner).
#   C1: H mareste pretul reperului 1 la 1.5 (500 EUR = 2.490 lei, sub prag; necomis -> trigger-ul tine comanda FOR NO KEY UPDATE).
#       S mareste pretul reperului 2 la 1.5 (singur tot 2.490; impreuna 600 EUR = 2.988 lei = peste prag) -> trebuie sa fie OPRIT: 55P03
#       imediat (NOWAIT: "could not obtain lock on row"), nimic scris. Mutantul "fara lock" ar da 00000 in ambele sesiuni si, dupa cele doua
#       commit-uri, o comanda emisa de 2.988 lei fara aprobare (protectia liniilor din 20270110a nu ia niciun lock la schimbarea pretului).
#   C2: H tine aceeasi crestere necomisa. S schimba cursul comenzii la 4.99 (regula 5 citeste liniile din baza) -> trebuie sa ASTEPTE
#       (55P03 la lock_timeout: "lock timeout"), nu sa judece pe totalul vechi. Fara lock ar da 00000.
#   C3: H schimba cursul comenzii la 4.99 (necomis -> randul comenzii e al lui). S mareste pretul reperului 1 -> 55P03 imediat (NOWAIT),
#       nimic scris; fara lock, trigger-ul ar judeca pe cursul vechi, comis (00000).
#   C4: H mareste pretul reperului 1 si COMITE (2.490 lei). S mareste pretul reperului 2 la 1.5 -> P0001 CF_PRAG_APROBARE (2.988 lei),
#       nimic scris; apoi H readuce pretul si comite (amprenta identica la final).
# Iesire: "PROBA_CONCURENTA_GATA" si cod 0; orice abatere = cod 1 (datele de proba se sterg oricum, in trap).
set -euo pipefail
[ "${PROBA_325_CLONA_SCRIE:-}" = da ] || { echo 'PROBA_CONCURENTA: lipseste PROBA_325_CLONA_SCRIE=da (scrie date de proba pe clona); nimic facut'; exit 2; }
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
TMP=$(mktemp -d)
HPID=''; CF=''
NR="PROBA325C-$$"
curata() {
  if [ -n "$HPID" ] && kill -0 "$HPID" 2>/dev/null; then
    printf 'ROLLBACK;\n\\q\n' >&"$HIN" 2>/dev/null || true
    wait "$HPID" 2>/dev/null || true
  fi
  # iesire prematura (esec / intrerupere): datele de proba se sterg si aici; codul de iesire e deja nenul
  if [ -n "$CF" ]; then
    "${PSQL[@]}" -c "DELETE FROM public.comenzi_furnizor_linii WHERE comanda_furnizor_id = $CF; DELETE FROM public.comenzi_furnizor WHERE id = $CF AND numar_comanda = '$NR'" >/dev/null 2>&1 || echo "PROBA_CONCURENTA: datele de proba (comanda $CF) NU s-au putut sterge - de curatat manual"
  fi
  rm -rf "$TMP"
}
trap curata EXIT INT TERM
esec() { echo "PROBA_CONCURENTA_ESEC: $*"; exit 1; }
# stergerea VERIFICATA a datelor de proba, inaintea marcajului de succes: ramane ceva = esec (cod 1), nu succes cu date ramase.
# Stergerea si numaratoarea sunt instructiuni SEPARATE (o numaratoare in aceeasi instructiune cu DELETE-urile din CTE-uri ar vedea
# snapshotul dinaintea stergerii si ar da 3); eroarea stergerii se propaga (psql cu ON_ERROR_STOP, codul de iesire nu e inghitit).
sterge_proba() {
  local n
  "${PSQL[@]}" -c "DELETE FROM public.comenzi_furnizor_linii WHERE comanda_furnizor_id = $CF; DELETE FROM public.comenzi_furnizor WHERE id = $CF AND numar_comanda = '$NR'" >/dev/null \
    || esec "stergerea datelor de proba a esuat - de curatat manual comanda $CF ($NR)"
  n=$("${PSQL[@]}" -At -c "SELECT (SELECT count(*) FROM public.comenzi_furnizor WHERE id = $CF OR numar_comanda = '$NR') + (SELECT count(*) FROM public.comenzi_furnizor_linii WHERE comanda_furnizor_id = $CF)" 2>/dev/null || echo x)
  [ "$n" = 0 ] || esec "datele de proba NU s-au sters (ramase: $n) - de curatat manual comanda $CF ($NR)"
  CF=''
}

# 0. preconditii: migrarea aplicata (functia si trigger-ul pragului pe linii), un profil owner pentru claim, fara alta comanda de proba ramasa
"${PSQL[@]}" -At -c "SELECT 1 FROM pg_proc WHERE proname = 'fn_cfl_prag_aprobare'" | grep -q 1 || { echo 'PROBA_CONCURENTA: 20270325a nu e aplicata pe clona; nimic facut'; exit 2; }
"${PSQL[@]}" -At -c "SELECT 1 FROM pg_trigger WHERE tgname = 'trg_cfl_prag_aprobare' AND tgenabled = 'O'" | grep -q 1 || esec 'trigger-ul pragului pe linii lipseste sau e dezactivat'
"${PSQL[@]}" -At -c "SELECT 1 FROM pg_trigger WHERE tgname = 'trg_cf_curs_valuta' AND tgenabled = 'O'" | grep -q 1 || esec 'trigger-ul cursului pe comanda lipseste sau e dezactivat'
UID_=$("${PSQL[@]}" -At -c "SELECT id FROM public.profiles WHERE is_owner ORDER BY id LIMIT 1")
UUID_RE='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
[[ "$UID_" =~ $UUID_RE ]] || esec 'niciun profil owner pentru claim-ul sub'
[ "$("${PSQL[@]}" -At -c "SELECT count(*) FROM public.comenzi_furnizor WHERE numar_comanda LIKE 'PROBA325C-%'")" = 0 ] || esec 'a ramas o comanda de proba de la o rulare anterioara - de curatat intai'
CA_OM="SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '$UID_', true);"

# 1. datele de proba (comise, ca utilizator logat; sterse in trap): comanda emisa in EUR la 4.98 cu doua repere de 200 x 1 (1.992 lei)
LINIE=$(printf 'BEGIN;\n%s\nWITH c AS (INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status, curs_ron) VALUES (%s, %s, %s, %s, 4.98) RETURNING id),
  l AS (INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar) SELECT c.id, v.d, %s, 200, 1 FROM c, (VALUES (%s), (%s)) v(d) RETURNING id, denumire, comanda_furnizor_id)
  SELECT (SELECT id FROM c), (SELECT id FROM l WHERE denumire = %s), (SELECT id FROM l WHERE denumire = %s);\nCOMMIT;\n' \
  "$CA_OM" "'$NR'" "'sediu'" "'EUR'" "'emisa'" "'buc'" "'PROBA325C-R1'" "'PROBA325C-R2'" "'PROBA325C-R1'" "'PROBA325C-R2'" \
  | "${PSQL[@]}" -At -F ' ' -f - | tail -n 1)
CF=${LINIE%% *}; REST=${LINIE#* }; L1=${REST%% *}; L2=${REST##* }
[[ "$CF" =~ ^[0-9]+$ && "$L1" =~ ^[0-9]+$ && "$L2" =~ ^[0-9]+$ ]] || esec "datele de proba nu s-au creat: $LINIE"
AMPRENTA="SELECT (SELECT status || ':' || moneda || ':' || curs_ron::text || ':' || coalesce(curs_inghetat_la::text, '-') FROM public.comenzi_furnizor WHERE id = $CF)
  || '/' || (SELECT string_agg(id::text || '=' || cantitate::text || 'x' || pret_unitar::text, ',' ORDER BY id) FROM public.comenzi_furnizor_linii WHERE comanda_furnizor_id = $CF)
  || '/' || (SELECT count(*) FROM public.comenzi_furnizor_aprobari WHERE comanda_furnizor_id = $CF)"
INAINTE=$("${PSQL[@]}" -At -c "$AMPRENTA")
[ "$INAINTE" = "emisa:EUR:4.98:-/$L1=200x1,$L2=200x1/0" ] || esec "amprenta de pornire neasteptata: $INAINTE"

# sesiunea tinuta deschisa (H): psql prin coproc; stdout in fisier, stderr (marcajele \warn) in teava citita aici
porneste_h() {
  coproc H { "${PSQL[@]}" -v ON_ERROR_STOP=0 -f - 2>&1 1>"$TMP/h.out"; }
  HOUT=${H[0]}; HIN=${H[1]}; HPID=$H_PID
}
# trimite o instructiune + marcajul PAS_n in sesiunea tinuta, apoi asteapta marcajul; REZ = SQLSTATE-ul instructiunii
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
# sesiunea S: o tranzactie scurta, anulata; intoarce "SQLSTATE|mesaj" ale ultimei instructiuni de proba
sesiune_s() {
  printf 'BEGIN;\nSET LOCAL lock_timeout = %s;\n%s\n%s\n\\echo REZ :SQLSTATE|:LAST_ERROR_MESSAGE\nROLLBACK;\n' "'1500ms'" "$CA_OM" "$1" \
    | "${PSQL[@]}" -v ON_ERROR_STOP=0 -At -f - 2>/dev/null | sed -n 's/^REZ //p' | tail -n 1
}
cod() { printf '%s' "${1%%|*}"; }
msg() { printf '%s' "${1#*|}"; }

# C1: crestere necomisa in H (comanda tinuta FOR NO KEY UPDATE) -> a doua crestere in S e oprita imediat (NOWAIT), nimic scris
porneste_h
pas_h 1 'BEGIN;'; [ "$REZ" = 00000 ] || esec "C1 BEGIN: $REZ"
pas_h 2 "$CA_OM"; [ "$REZ" = 00000 ] || esec "C1 rolul in H: $REZ"
pas_h 3 "UPDATE public.comenzi_furnizor_linii SET pret_unitar = 1.5 WHERE id = $L1;"; [ "$REZ" = 00000 ] || esec "C1 cresterea reperului 1 in H (2.490 lei, sub prag): $REZ"
S=$(sesiune_s "UPDATE public.comenzi_furnizor_linii SET pret_unitar = 1.5 WHERE id = $L2;")
[ "$(cod "$S")" = 55P03 ] || esec "C1: a doua crestere (impreuna 2.988 lei) trebuia oprita de lock-ul comenzii (55P03), a dat $S"
case "$(msg "$S")" in *"could not obtain lock"*) ;; *) esec "C1: refuzul trebuia sa fie imediat (NOWAIT, 'could not obtain lock'), a fost: $(msg "$S")" ;; esac
echo "OK C1 crestere necomisa -> a doua crestere e oprita imediat (55P03 NOWAIT), nimic scris"
# C2: aceeasi crestere necomisa -> schimbarea cursului asteapta randul comenzii (lock_timeout), nu judeca pe totalul vechi
S=$(sesiune_s "UPDATE public.comenzi_furnizor SET curs_ron = 4.99 WHERE id = $CF;")
[ "$(cod "$S")" = 55P03 ] || esec "C2: schimbarea cursului in timpul unei cresteri necomise trebuia sa astepte (55P03), a dat $S"
case "$(msg "$S")" in *"lock timeout"*) ;; *) esec "C2: asteptarea trebuia sa se termine prin lock_timeout, a fost: $(msg "$S")" ;; esac
echo "OK C2 crestere necomisa -> schimbarea cursului asteapta comanda (55P03 la lock_timeout)"
opreste_h 4 'ROLLBACK;'

# C3: cursul in schimbare in H (randul comenzii tinut) -> cresterea unui reper in S e oprita imediat (NOWAIT)
porneste_h
pas_h 5 'BEGIN;'; pas_h 6 "$CA_OM"
pas_h 7 "UPDATE public.comenzi_furnizor SET curs_ron = 4.99 WHERE id = $CF;"; [ "$REZ" = 00000 ] || esec "C3 cursul 4.99 in H (1.996 lei, sub prag): $REZ"
S=$(sesiune_s "UPDATE public.comenzi_furnizor_linii SET pret_unitar = 1.5 WHERE id = $L1;")
[ "$(cod "$S")" = 55P03 ] || esec "C3: cresterea reperului in timpul schimbarii cursului trebuia oprita (55P03), a dat $S"
case "$(msg "$S")" in *"could not obtain lock"*) ;; *) esec "C3: refuzul trebuia sa fie imediat (NOWAIT), a fost: $(msg "$S")" ;; esac
echo "OK C3 curs in schimbare -> cresterea reperului e oprita imediat (55P03 NOWAIT), nimic scris"
opreste_h 8 'ROLLBACK;'

# C4: prima crestere COMISA (2.490 lei) -> a doua, dupa ea, e refuzata de regula (CF_PRAG_APROBARE), nu de lock
porneste_h
pas_h 9 'BEGIN;'; pas_h 10 "$CA_OM"
pas_h 11 "UPDATE public.comenzi_furnizor_linii SET pret_unitar = 1.5 WHERE id = $L1;"; [ "$REZ" = 00000 ] || esec "C4 cresterea reperului 1 in H: $REZ"
pas_h 12 'COMMIT;'; [ "$REZ" = 00000 ] || esec "C4 COMMIT in H: $REZ"
S=$(sesiune_s "UPDATE public.comenzi_furnizor_linii SET pret_unitar = 1.5 WHERE id = $L2;")
[ "$(cod "$S")" = P0001 ] || esec "C4: a doua crestere dupa prima comisa trebuia refuzata de regula (P0001), a dat $S"
case "$(msg "$S")" in "CF_PRAG_APROBARE: "*"ajunge la 2988 lei prin repere"*) ;; *) esec "C4: mesajul trebuia sa fie CF_PRAG_APROBARE cu 2988 lei, a fost: $(msg "$S")" ;; esac
echo "OK C4 dupa prima crestere comisa, a doua e refuzata de regula (CF_PRAG_APROBARE, 2.988 lei)"
pas_h 13 'BEGIN;'; pas_h 14 "$CA_OM"
pas_h 15 "UPDATE public.comenzi_furnizor_linii SET pret_unitar = 1 WHERE id = $L1;"; [ "$REZ" = 00000 ] || esec "C4 readucerea pretului in H: $REZ"
opreste_h 16 'COMMIT;'; [ "$REZ" = 00000 ] || esec "C4 COMMIT-ul readucerii: $REZ"

DUPA=$("${PSQL[@]}" -At -c "$AMPRENTA")
[ "$INAINTE" = "$DUPA" ] || esec "comanda / reperele de proba s-au schimbat (ceva s-a comis): $DUPA"
sterge_proba
echo "OK nimic ramas scris (amprenta identica; datele de proba sterse si verificate)"
echo "PROBA_CONCURENTA_GATA"
