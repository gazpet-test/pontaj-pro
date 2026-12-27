#!/usr/bin/env bash
# Proba de CONCURENTA pe CLONA pentru 20270322a (L01 / L06 / L25): finalizarea lotului de productie (RPC, FOR UPDATE pe lot) vs. schimbarea
# componentelor de cost (trigger BEFORE, FOR SHARE pe lot) si vs. finalizarea altui lot al aceluiasi produs (lacatul pe prefixul seriei).
# O ruleaza sesiunea coordonatoare, DOAR pe clona, DUPA aplicarea migrarii 20270322a, cu variabilele PG* ale clonei in mediu si cu acordul
# explicit ca pe clona se pot scrie date de proba:  PROBA_322_CLONA_SCRIE=da bash supabase/tests/20270322a_magazie_productie_lot_concurenta.sh
# Ce scrie (COMIS, apoi STERS la final, si in trap): un produs de proba 'PROBA-CONC-322' (cod serie PRC322) cu doua loturi in lucru (A, B;
# 1 buc fiecare) si cate o componenta de 10 lei; si, DOAR daca lipseste pe clona, randul 16 din magazie_tipuri_material (numit
# 'PROBA-TIP16-322', sters la final tot de script, dupa ce verifica ca nicio bucata nu il foloseste). Toate operatiile de proba (RPC, UPDATE /
# INSERT / DELETE pe componente) sunt ANULATE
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
#   C4 (r3 / r4, Jakarinos P2 - tranzactii compuse): doua sesiuni tinute deschise, H si H2. Bariera 1: H tine lotul A exclusiv (UPDATE pe
#       lot) SI H2 tine lotul B exclusiv (ambele confirmate prin marcaj) INAINTE de orice reparentare. Apoi H reparenteaza componenta lui B
#       spre A (garda: FOR SHARE pe A - al lui - si pe B - tinut de H2 -> asteapta). Bariera 2: din a treia sesiune se asteapta pana cand
#       pg_stat_activity arata ca H chiar asteapta la lock (wait_event_type = 'Lock'); abia apoi H2 reparenteaza componenta lui A spre B
#       (asteapta pe A, tinut de H) = ciclu sigur. Asteptat: detectorul de deadlock al Postgres (deadlock_timeout, 1 s) opreste EXACT una
#       din ele cu 40P01, cealalta merge mai departe (00000); nimic comis (ambele dau ROLLBACK). Dovedeste ca o tranzactie straina care ia
#       loturile in alta ordine decat cea crescatoare ajunge la un refuz curat, nu la o stare gresita. Niciun lock_timeout in H / H2.
# Iesire: "PROBA_CONCURENTA_GATA" si cod 0; orice abatere = cod 1 (datele de proba se sterg oricum, in trap).
set -euo pipefail
[ "${PROBA_322_CLONA_SCRIE:-}" = da ] || { echo 'PROBA_CONCURENTA: lipseste PROBA_322_CLONA_SCRIE=da (scrie date de proba pe clona); nimic facut'; exit 2; }
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
TMP=$(mktemp -d)
HPID=''; H2PID=''; PROD=''; TIP16_PUS=''
curata() {
  if [ -n "$HPID" ] && kill -0 "$HPID" 2>/dev/null; then
    printf 'ROLLBACK;\n\\q\n' >&"$HIN" 2>/dev/null || true
    wait "$HPID" 2>/dev/null || true
  fi
  if [ -n "$H2PID" ] && kill -0 "$H2PID" 2>/dev/null; then
    printf 'ROLLBACK;\n\\q\n' >&"$H2IN" 2>/dev/null || true
    wait "$H2PID" 2>/dev/null || true
  fi
  if [ -n "$PROD" ]; then
    "${PSQL[@]}" -c "DELETE FROM public.productie_loturi WHERE produs_id = $PROD; DELETE FROM public.productie_produse WHERE id = $PROD AND denumire = 'PROBA-CONC-322'" >/dev/null 2>&1 || echo "PROBA_CONCURENTA: datele de proba (produs $PROD) NU s-au putut sterge - de curatat manual"
  fi
  if [ -n "$TIP16_PUS" ]; then
    # doar randul pus de script, si doar daca nicio bucata nu il foloseste (RPC-urile de proba au fost anulate; nimic comis pe el)
    local n
    n=$("${PSQL[@]}" -At -c "WITH d AS (DELETE FROM public.magazie_tipuri_material t WHERE t.id = 16 AND t.nume = 'PROBA-TIP16-322' AND NOT EXISTS (SELECT 1 FROM public.magazie_bucati b WHERE b.tip_material_id = 16) RETURNING t.id) SELECT count(*) FROM d" 2>/dev/null || echo x)
    [ "$n" = 1 ] || echo "PROBA_CONCURENTA: tipul de material 16 (PROBA-TIP16-322) pus de script NU s-a putut sterge ($n) - de curatat manual"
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
# tipul de material 16 (produs finit productie), cerut de RPC: daca lipseste pe clona, il punem pentru proba si il stergem la final (trap)
if [ "$("${PSQL[@]}" -At -c "SELECT count(*) FROM public.magazie_tipuri_material WHERE id = 16")" = 0 ]; then
  "${PSQL[@]}" -c "INSERT INTO public.magazie_tipuri_material (id, nume, categorie) VALUES (16, 'PROBA-TIP16-322', 'altele')" >/dev/null || esec 'tipul de material 16 lipseste pe clona si nu s-a putut pune pentru proba'
  TIP16_PUS=1
  echo 'PROBA_CONCURENTA: tipul de material 16 lipsea pe clona - pus pentru proba (PROBA-TIP16-322); se sterge la final'
fi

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

# sesiunile tinute deschise (H, si H2 doar la C4): psql prin coproc; stdout in fisier, stderr (marcajele \warn) in teava citita aici
porneste_h() {
  coproc H { "${PSQL[@]}" -v ON_ERROR_STOP=0 -f - 2>&1 1>"$TMP/h.out"; }
  HOUT=${H[0]}; HIN=${H[1]}; HPID=$H_PID
}
porneste_h2() {
  coproc H2 { "${PSQL[@]}" -v ON_ERROR_STOP=0 -f - 2>&1 1>"$TMP/h2.out"; }
  H2OUT=${H2[0]}; H2IN=${H2[1]}; H2PID=$H2_PID
}
# trimite o instructiune + marcajul PAS_n in sesiunea data (fd de intrare), FARA sa astepte
trimite_ses() { local in=$1 n=$2 sql=$3; printf '%s\n\\warn PAS_%s :SQLSTATE\n' "$sql" "$n" >&"$in"; }
# asteapta marcajul PAS_n pe fd-ul de iesire dat; REZ = SQLSTATE-ul instructiunii
asteapta_ses() {
  local out=$1 n=$2 jurnal=$3 l
  while IFS= read -r -t 60 -u "$out" l; do
    printf '%s\n' "$l" >> "$jurnal"
    case "$l" in "PAS_$n "*) REZ=${l#"PAS_$n "}; return 0 ;; esac
  done
  esec "sesiunea tinuta nu a ajuns la pasul $n"
}
pas_h() { trimite_ses "$HIN" "$1" "$2"; asteapta_ses "$HOUT" "$1" "$TMP/h.err"; }
pas_h2() { trimite_ses "$H2IN" "$1" "$2"; asteapta_ses "$H2OUT" "$1" "$TMP/h2.err"; }
opreste_h() { pas_h "$1" 'ROLLBACK;'; printf '\\q\n' >&"$HIN"; wait "$HPID" 2>/dev/null || true; HPID=''; }
opreste_h2() { pas_h2 "$1" 'ROLLBACK;'; printf '\\q\n' >&"$H2IN"; wait "$H2PID" 2>/dev/null || true; H2PID=''; }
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

# C4: doua tranzactii compuse (H, H2) cu lock-uri exclusive pe loturi diferite, reparentari in sensuri opuse -> deadlock detectat, exact una cade cu 40P01
porneste_h; porneste_h2
pas_h 11 'BEGIN;'; pas_h 12 "$CA_OM"
pas_h 13 "UPDATE public.productie_loturi SET note = 'c4' WHERE id = $LOTA;"; [ "$REZ" = 00000 ] || esec "C4 lotul A exclusiv in H: $REZ"
pas_h 14 "SELECT pg_backend_pid() AS pid_h \\gset"; pas_h 15 "\\warn PID_H :pid_h"
PIDH=$(sed -n 's/^PID_H //p' "$TMP/h.err" | tail -n 1); [[ "$PIDH" =~ ^[0-9]+$ ]] || esec "C4: nu am pid-ul sesiunii H ($PIDH)"
pas_h2 1 'BEGIN;'; pas_h2 2 "$CA_OM"
pas_h2 3 "UPDATE public.productie_loturi SET note = 'c4' WHERE id = $LOTB;"; [ "$REZ" = 00000 ] || esec "C4 lotul B exclusiv in H2: $REZ"
# bariera 1 trecuta: A tinut de H, B tinut de H2 (ambele confirmate). H reparenteaza B -> A fara sa asteptam marcajul (se blocheaza pe B)
trimite_ses "$HIN" 16 "UPDATE public.productie_lot_componente SET lot_id = $LOTA WHERE lot_id = $LOTB;"
# bariera 2: H chiar asteapta la un lock (pg_stat_activity), abia apoi H2 porneste reparentarea inversa
"${PSQL[@]}" -c "DO \$b\$ DECLARE i int := 0; BEGIN
  LOOP
    EXIT WHEN EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.pid = $PIDH AND a.wait_event_type = 'Lock');
    i := i + 1; IF i > 100 THEN RAISE EXCEPTION 'sesiunea H nu asteapta la lock dupa 10 s'; END IF;
    PERFORM pg_sleep(0.1);
  END LOOP; END \$b\$;" >/dev/null || esec 'C4: H nu a ajuns sa astepte pe lotul B (bariera 2)'
trimite_ses "$H2IN" 4 "UPDATE public.productie_lot_componente SET lot_id = $LOTB WHERE lot_id = $LOTA;"
asteapta_ses "$HOUT" 16 "$TMP/h.err"; RH=$REZ
asteapta_ses "$H2OUT" 4 "$TMP/h2.err"; RH2=$REZ
case "$RH/$RH2" in
  40P01/00000|00000/40P01) ;;
  *) esec "C4: asteptat exact una cu 40P01 si cealalta 00000, au dat H=$RH H2=$RH2 (55P03 = alt lock_timeout in sesiune; 00000/00000 = ciclul nu s-a format)" ;;
esac
echo "OK C4 tranzactii compuse in ordine inversa -> deadlock detectat de Postgres (exact una cade cu 40P01: H=$RH, H2=$RH2), nimic comis"
opreste_h 17; opreste_h2 5

DUPA=$("${PSQL[@]}" -At -c "$AMPRENTA")
[ "$INAINTE" = "$DUPA" ] || esec "randurile de proba s-au schimbat (ceva s-a comis): $DUPA"
echo "OK nimic comis (amprenta identica; datele de proba se sterg acum)"
echo "PROBA_CONCURENTA_GATA"
