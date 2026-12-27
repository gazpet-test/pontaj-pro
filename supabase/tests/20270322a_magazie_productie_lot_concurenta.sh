#!/usr/bin/env bash
# Proba de CONCURENTA pe CLONA pentru 20270322a (L01 / L06 / L25): finalizarea lotului de productie (RPC, FOR UPDATE pe lot) vs. schimbarea
# componentelor de cost (trigger BEFORE, FOR SHARE pe lot) si vs. finalizarea altui lot al aceluiasi produs (lacatul pe prefixul seriei).
# O ruleaza sesiunea coordonatoare, DOAR pe clona, DUPA aplicarea migrarii 20270322a, cu variabilele PG* ale clonei in mediu si cu acordul
# explicit ca pe clona se pot scrie date de proba:  PROBA_322_CLONA_SCRIE=da bash supabase/tests/20270322a_magazie_productie_lot_concurenta.sh
# Ce scrie (COMIS, apoi STERS la final, si in trap): un produs de proba 'PROBA-CONC-322' (cod serie PRC322) cu doua loturi in lucru (A, B;
# 1 buc fiecare) si cate o componenta de 10 lei. Toate operatiile de proba (RPC, UPDATE / INSERT / DELETE pe componente) sunt ANULATE
# (ROLLBACK in ambele sesiuni); la final se verifica: niciun rand in productie_serii / magazie_bucati / productie_stoc_miscari pentru
# loturile de proba, loturile tot in_lucru, apoi datele de proba se sterg. Nimic nu ramane. NU pe productie.
# Mecanica (tiparul 20261131h / 20270317a): sesiunea H (psql tinut deschis prin coproc) ia lock-urile si se opreste la un marcaj
# (\warn PAS_<n> :SQLSTATE); abia apoi sesiunea S (psql sincron, lock_timeout scurt) incearca operatia concurenta. SQLSTATE-ul vine din psql
# (:SQLSTATE), nu din textul erorii. Ambele sesiuni lucreaza ca utilizator authenticated (SET LOCAL ROLE + claim-ul sub al unui profil owner).
#   C1: H schimba o componenta a lotului A (necomis -> garda tine A FOR SHARE) -> RPC-ul pe A in S trebuie sa ASTEPTE (55P03 la lock_timeout),
#       nu sa finalizeze cu suma veche si nici deadlock (40P01). Mutantul "garda fara FOR SHARE" ar da 00000 aici.
#   C2: H finalizeaza A prin RPC (necomis -> FOR UPDATE pe A + lacatul consultativ pe prefixul GZP-PRC322-<an>-) -> in S: UPDATE / INSERT /
#       DELETE pe componentele lui A ASTEAPTA (55P03); RPC-ul pe B (acelasi produs, alt lot) ASTEAPTA la lacatul pe prefix (55P03);
#       pg_locks in H arata lacatul consultativ tinut. Fara FOR SHARE in garda, scrierile pe componente ar trece (00000).
#   C3: intr-o singura tranzactie S: RPC pe A, apoi UPDATE pe componenta lui A = PT409 LOT_INCHIS (ce vede o schimbare pornita dupa commit-ul
#       RPC-ului: lotul finalizat e inchis), apoi ROLLBACK.
#   C4 (r3, Jakarinos P2 - tranzactii compuse): H tine lotul A exclusiv (UPDATE pe lot) si S tine lotul B exclusiv; apoi H reparenteaza
#       componenta lui B spre A (garda: FOR SHARE pe A - al lui - si pe B - tinut de S -> asteapta), iar S reparenteaza componenta lui A spre B
#       (asteapta pe A) = ciclu. Asteptat: detectorul de deadlock al Postgres (deadlock_timeout, 1 s) opreste EXACT una din ele cu 40P01 si
#       cealalta merge mai departe (00000); nimic comis (ambele dau ROLLBACK). Dovedeste ca o tranzactie straina care ia loturile in alta
#       ordine decat cea crescatoare ajunge la un refuz curat, nu la o stare gresita. lock_timeout in S e peste deadlock_timeout (1,5 s > 1 s).
# Iesire: "PROBA_CONCURENTA_GATA" si cod 0; orice abatere = cod 1 (datele de proba se sterg oricum, in trap).
set -euo pipefail
[ "${PROBA_322_CLONA_SCRIE:-}" = da ] || { echo 'PROBA_CONCURENTA: lipseste PROBA_322_CLONA_SCRIE=da (scrie date de proba pe clona); nimic facut'; exit 2; }
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
TMP=$(mktemp -d)
HPID=''; PROD=''
curata() {
  if [ -n "$HPID" ] && kill -0 "$HPID" 2>/dev/null; then
    printf 'ROLLBACK;\n\\q\n' >&"$HIN" 2>/dev/null || true
    wait "$HPID" 2>/dev/null || true
  fi
  if [ -n "$PROD" ]; then
    "${PSQL[@]}" -c "DELETE FROM public.productie_loturi WHERE produs_id = $PROD; DELETE FROM public.productie_produse WHERE id = $PROD AND denumire = 'PROBA-CONC-322'" >/dev/null 2>&1 || echo "PROBA_CONCURENTA: datele de proba (produs $PROD) NU s-au putut sterge - de curatat manual"
  fi
  rm -rf "$TMP"
}
trap curata EXIT INT TERM
esec() { echo "PROBA_CONCURENTA_ESEC: $*"; exit 1; }

# 0. preconditii: migrarea aplicata, un profil owner pentru claim, fara alt produs de proba ramas
"${PSQL[@]}" -At -c "SELECT 1 FROM pg_proc WHERE proname = 'fn_productie_lot_finalizeaza'" | grep -q 1 || { echo 'PROBA_CONCURENTA: 20270322a nu e aplicata pe clona; nimic facut'; exit 2; }
"${PSQL[@]}" -At -c "SELECT 1 FROM pg_trigger WHERE tgname = 'trg_productie_lot_componente_garda'" | grep -q 1 || esec 'triggerul componentelor lipseste'
UID_=$("${PSQL[@]}" -At -c "SELECT id FROM public.profiles WHERE is_owner ORDER BY id LIMIT 1")
UUID_RE='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
[[ "$UID_" =~ $UUID_RE ]] || esec 'niciun profil owner pentru claim-ul sub'
[ "$("${PSQL[@]}" -At -c "SELECT count(*) FROM public.productie_produse WHERE denumire = 'PROBA-CONC-322'")" = 0 ] || esec 'a ramas un produs de proba de la o rulare anterioara - de curatat intai'
AN=$("${PSQL[@]}" -At -c "SELECT extract(year FROM (now() AT TIME ZONE 'Europe/Bucharest'))::text")

# 1. datele de proba (comise; sterse in trap)
LINIE=$("${PSQL[@]}" -At -F ' ' -c "WITH p AS (INSERT INTO public.productie_produse (tip, denumire, dimensiune, clasa, cod_serie) VALUES ('altul', 'PROBA-CONC-322', 'p', NULL, 'PRC322') RETURNING id),
  l AS (INSERT INTO public.productie_loturi (produs_id, cod_lot, cantitate, created_by) SELECT p.id, v.c, 1, '$UID_' FROM p, (VALUES ('PROBA-CONC-A'), ('PROBA-CONC-B')) v(c) RETURNING id, cod_lot, produs_id),
  c AS (INSERT INTO public.productie_lot_componente (lot_id, tip, descriere, valoare_lei) SELECT l.id, 'prelucrare', 'proba', 10 FROM l RETURNING lot_id)
  SELECT (SELECT id FROM p), (SELECT id FROM l WHERE cod_lot = 'PROBA-CONC-A'), (SELECT id FROM l WHERE cod_lot = 'PROBA-CONC-B')")
PROD=${LINIE%% *}; REST=${LINIE#* }; LOTA=${REST%% *}; LOTB=${REST##* }
[[ "$PROD" =~ ^[0-9]+$ && "$LOTA" =~ ^[0-9]+$ && "$LOTB" =~ ^[0-9]+$ ]] || esec "datele de proba nu s-au creat: $LINIE"
AMPRENTA="SELECT (SELECT count(*) FROM public.productie_serii WHERE lot_id IN ($LOTA, $LOTB)) || '/' || (SELECT count(*) FROM public.productie_stoc_miscari WHERE lot_id IN ($LOTA, $LOTB))
  || '/' || (SELECT count(*) FROM public.magazie_bucati WHERE serie LIKE 'GZP-PRC322-%') || '/' || (SELECT string_agg(status || ':' || coalesce(finalizare_cheie::text, '-'), ',' ORDER BY id) FROM public.productie_loturi WHERE id IN ($LOTA, $LOTB))
  || '/' || (SELECT sum(valoare_lei)::text FROM public.productie_lot_componente WHERE lot_id IN ($LOTA, $LOTB))"
INAINTE=$("${PSQL[@]}" -At -c "$AMPRENTA")
[ "$INAINTE" = "0/0/0/in_lucru:-,in_lucru:-/20" ] || esec "amprenta de pornire neasteptata: $INAINTE"
CA_OM="SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '$UID_', true);"
K1='0000000a-0000-4000-8000-000000000401'; K2='0000000a-0000-4000-8000-000000000402'

# sesiunea H: psql tinut deschis; stdout in fisier, stderr (marcajele \warn) in teava citita aici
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
  esec "sesiunea H nu a ajuns la pasul $n"
}
opreste_h() { pas_h "$1" 'ROLLBACK;'; printf '\\q\n' >&"$HIN"; wait "$HPID" 2>/dev/null || true; HPID=''; }
# sesiunea S: o tranzactie scurta, anulata; intoarce SQLSTATE-ul ultimei instructiuni de proba
sesiune_s() {
  printf 'BEGIN;\nSET LOCAL lock_timeout = %s;\n%s\n%s\n\\echo REZ :SQLSTATE\nROLLBACK;\n' "'1500ms'" "$CA_OM" "$1" \
    | "${PSQL[@]}" -v ON_ERROR_STOP=0 -At -f - 2>/dev/null | sed -n 's/^REZ //p' | tail -n 1
}

# C1: schimbare de componenta in curs (garda tine lotul FOR SHARE) -> RPC-ul asteapta
porneste_h
pas_h 1 'BEGIN;'; [ "$REZ" = 00000 ] || esec "C1 BEGIN: $REZ"
pas_h 2 "$CA_OM"; [ "$REZ" = 00000 ] || esec "C1 rolul in H: $REZ"
pas_h 3 "UPDATE public.productie_lot_componente SET valoare_lei = 11 WHERE lot_id = $LOTA;"; [ "$REZ" = 00000 ] || esec "C1 schimbarea componentei in H: $REZ"
S=$(sesiune_s "SELECT public.fn_productie_lot_finalizeaza('$K1', $LOTA, 1, 10);")
[ "$S" = 55P03 ] || esec "C1: RPC-ul in timpul unei schimbari de componenta trebuia sa astepte (55P03), a dat $S"
echo "OK C1 componenta in schimbare (FOR SHARE pe lot) -> finalizarea asteapta (55P03, fara deadlock)"
opreste_h 4

# C2: finalizare in curs (FOR UPDATE pe lot + lacatul pe prefix) -> componentele si celalalt lot al produsului asteapta
porneste_h
pas_h 5 'BEGIN;'; pas_h 6 "$CA_OM"
pas_h 7 "SELECT public.fn_productie_lot_finalizeaza('$K1', $LOTA, 1, 10);"; [ "$REZ" = 00000 ] || esec "C2 RPC-ul in H: $REZ"
pas_h 8 "SELECT count(*) FROM pg_locks l WHERE l.pid = pg_backend_pid() AND l.locktype = 'advisory' AND l.granted \\gset lacat_"
pas_h 9 "\\warn LACAT_TINUT :lacat_count"
grep -q '^LACAT_TINUT 1$' "$TMP/h.err" || esec 'C2: sesiunea care finalizeaza nu tine lacatul consultativ pe prefix (pg_locks)'
S=$(sesiune_s "UPDATE public.productie_lot_componente SET valoare_lei = 12 WHERE lot_id = $LOTA;")
[ "$S" = 55P03 ] || esec "C2: UPDATE pe componenta in timpul finalizarii trebuia sa astepte (55P03), a dat $S"
S=$(sesiune_s "INSERT INTO public.productie_lot_componente (lot_id, tip, descriere, valoare_lei) VALUES ($LOTA, 'altele', 'tarziu', 1);")
[ "$S" = 55P03 ] || esec "C2: INSERT de componenta in timpul finalizarii trebuia sa astepte (55P03), a dat $S"
S=$(sesiune_s "DELETE FROM public.productie_lot_componente WHERE lot_id = $LOTA;")
[ "$S" = 55P03 ] || esec "C2: DELETE de componenta in timpul finalizarii trebuia sa astepte (55P03), a dat $S"
echo "OK C2 finalizare in curs -> UPDATE / INSERT / DELETE pe componentele lotului asteapta (55P03); lacatul consultativ tinut (pg_locks)"
S=$(sesiune_s "SELECT public.fn_productie_lot_finalizeaza('$K2', $LOTB, 1, 10);")
[ "$S" = 55P03 ] || esec "C2: finalizarea lotului B (acelasi produs) trebuia sa astepte lacatul pe prefix (55P03), a dat $S"
echo "OK C2 finalizarea altui lot al aceluiasi produs asteapta la lacatul pe prefixul seriei (55P03)"
opreste_h 10

# C3: dupa finalizare (aceeasi tranzactie), o schimbare de componenta = refuz PT409 LOT_INCHIS
S=$(sesiune_s "SELECT public.fn_productie_lot_finalizeaza('$K1', $LOTA, 1, 10); UPDATE public.productie_lot_componente SET valoare_lei = 13 WHERE lot_id = $LOTA;")
[ "$S" = PT409 ] || esec "C3: componenta pe lot finalizat trebuia refuzata (PT409), a dat $S"
echo "OK C3 lot finalizat -> schimbarea componentei refuzata (PT409 LOT_INCHIS)"

# C4: doua tranzactii compuse cu lock-uri exclusive pe loturi diferite, reparentari in sensuri opuse -> deadlock detectat, una cade cu 40P01
porneste_h
pas_h 11 'BEGIN;'; pas_h 12 "$CA_OM"
pas_h 13 "UPDATE public.productie_loturi SET note = 'c4' WHERE id = $LOTA;"; [ "$REZ" = 00000 ] || esec "C4 lotul A exclusiv in H: $REZ"
# H trimite reparentarea B -> A FARA sa astepte marcajul (se va bloca pe B, tinut de S); S ia B exclusiv, apoi reparenteaza A -> B
: > "$TMP/h.c4"
printf '%s\n\\warn PAS_14 :SQLSTATE\n' "UPDATE public.productie_lot_componente SET lot_id = $LOTA WHERE lot_id = $LOTB;" >&"$HIN"
S=$(sesiune_s "UPDATE public.productie_loturi SET note = 'c4' WHERE id = $LOTB; UPDATE public.productie_lot_componente SET lot_id = $LOTB WHERE lot_id = $LOTA;")
# acum citim marcajul lui H (reparentarea lui s-a terminat intr-un fel: 00000 daca S a fost victima, 40P01 daca H a fost)
while IFS= read -r -t 60 -u "$HOUT" l; do
  printf '%s\n' "$l" >> "$TMP/h.err"
  case "$l" in "PAS_14 "*) REZ=${l#"PAS_14 "}; break ;; esac
done
[ "${REZ:-}" = 00000 ] || [ "${REZ:-}" = 40P01 ] || esec "C4: reparentarea din H trebuia sa fie 00000 sau 40P01, a dat ${REZ:-nimic}"
if [ "$S" = 40P01 ]; then
  [ "$REZ" = 00000 ] || esec "C4: ambele tranzactii au cazut ($S / $REZ); asteptat exact una"
elif [ "$S" = 00000 ]; then
  [ "$REZ" = 40P01 ] || esec "C4: niciuna n-a cazut ($S / $REZ): ciclul nu a fost detectat sau lock-urile nu s-au luat"
else
  esec "C4: S trebuia sa dea 40P01 sau 00000, a dat $S (55P03 = lock_timeout inaintea detectorului de deadlock: mareste lock_timeout)"
fi
echo "OK C4 tranzactii compuse in ordine inversa -> deadlock detectat de Postgres (exact una cade cu 40P01: S=$S, H=$REZ), nimic comis"
opreste_h 15

DUPA=$("${PSQL[@]}" -At -c "$AMPRENTA")
[ "$INAINTE" = "$DUPA" ] || esec "randurile de proba s-au schimbat (ceva s-a comis): $DUPA"
echo "OK nimic comis (amprenta identica; datele de proba se sterg acum)"
echo "PROBA_CONCURENTA_GATA"
