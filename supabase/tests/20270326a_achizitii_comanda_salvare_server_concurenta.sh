#!/usr/bin/env bash
# Proba de CONCURENTA pe CLONA pentru 20270326a (L01 / L06 / L25): salvarea comenzii pe server (fn_cf_salveaza: LOCK TABLE ROW EXCLUSIVE pe
# comenzi + linii, randul comenzii FOR UPDATE, reperele FOR UPDATE) fata de o a doua salvare, o emitere, o scriere directa pe repere (client
# vechi) si RPC-urile 20270110a (receptia: comanda FOR SHARE, linia FOR UPDATE), in paralel.
# O ruleaza sesiunea coordonatoare, DOAR pe clona, DUPA aplicarea migrarii 20270326a, cu variabilele PG* ale clonei in mediu si cu acordul
# explicit ca pe clona se pot scrie date de proba:  PROBA_326_CLONA_SCRIE=da bash supabase/tests/20270326a_achizitii_comanda_salvare_server_concurenta.sh
# De ce nu local: cu o singura conexiune (PGlite) lock-urile nu au niciun efect vizibil. Aici a doua operatie vine cat prima e inca necomisa.
# Ce scrie (COMIS, apoi STERS la final, si in trap): o comanda de proba 'PROBA326C-<pid>' (RON, emisa, fara aprobari / furnizor / proiect) cu trei
# repere de 8 x 100 lei (2.400 lei, sub prag), scrisa DIRECT (nu prin functie: jurnalul intentiilor e doar-adaugare, un rand al lui nu s-ar mai
# putea sterge). Toate apelurile fn_cf_salveaza din proba sunt ANULATE (ROLLBACK in ambele sesiuni) - niciun rand nou in jurnal; singura scriere
# comisa in afara datelor de proba e schimbarea + readucerea observatiilor comenzii de proba (C4), pe comanda care se sterge oricum.
# Mecanica (tiparul 20270325a): sesiunea H (psql tinut deschis prin coproc) ia lock-ul si se opreste la un marcaj (\warn PAS_<n> :SQLSTATE);
# abia apoi sesiunea S (psql sincron, lock_timeout scurt) incearca operatia concurenta. Ambele sesiuni lucreaza ca utilizator authenticated
# (SET LOCAL ROLE + claim-ul sub al unui profil owner).
#   C1: H salveaza reperele (fn_cf_salveaza 'linii', 7/11/6) si NU comite -> randul comenzii si reperele sunt ale lui. S salveaza aceleasi repere
#       (versiunea citita, 7/11/5) -> trebuie sa ASTEPTE (55P03 la lock_timeout: "lock timeout"), nu sa scrie peste; nimic scris.
#       Mutantul "fara FOR UPDATE / fara lock" ar da 00000 in S (a doua salvare ar trece pe o versiune pe cale sa se schimbe).
#   C2: H tine aceeasi salvare necomisa. S scrie DIRECT pe un reper (client vechi: UPDATE cantitate) -> 55P03 (randul reperului e tinut de H).
#   C3: H tine aceeasi salvare necomisa. S emite (fn_cf_salveaza 'emite') / face receptia prin RPC-ul 20270110a (fn_cf_receptie_adauga: comanda
#       FOR SHARE) -> amandoua asteapta (55P03 la lock_timeout), fara deadlock (parinte -> copil in ambele cai).
#   C4: H schimba antetul direct (observatii) si COMITE -> versiunea (updated_at) se misca. S salveaza reperele cu versiunea VECHE ->
#       raspuns {ok:false, conflict:true} (00000, nu eroare), nimic scris (amprenta reperelor identica); apoi H readuce observatiile si comite.
#   C5: invers: H tine receptia unui reper prin RPC-ul 20270110a necomisa (comanda FOR SHARE, linia FOR UPDATE). S salveaza reperele prin functie
#       -> asteapta randul comenzii (55P03 la lock_timeout), nimic scris, fara deadlock.
#   C6: (r2, r3) H schimba antetul (proiectul, daca clona are proiecte) si NU comite; S salveaza cu versiunea citita in FUNDAL -> asteapta
#       (confirmat in pg_locks: exact o sesiune blocata de pid-ul lui H); H comite -> S primeste {conflict:true} cu antetul de acum (00000), iar
#       IN tranzactia lui S, dupa apel si inaintea ROLLBACK-ului, amprenta = cea lasata de H si jurnalul neschimbat (S nu a scris nimic).
#       C1 dovedeste doar asteptarea pana la timeout; C6 dovedeste ce urmeaza dupa COMMIT. Readucerea antetului se comite in H.
#   C7: (r4, review r63) emiterea de catre aprobator (modul emite_aprobare) si aprobarile: o a doua comanda de proba '<nr>-A' (in_aprobare,
#       2.400 lei, aprobarea owner-ului 'aprobat', COMISE, sterse la final). (a) H retrage aprobarea (UPDATE pe randul aprobarii) si NU comite;
#       S emite prin emite_aprobare -> asteapta (55P03 la lock_timeout), nu emite pe o aprobare pe cale sa cada. (b) invers: H emite prin
#       emite_aprobare si NU comite (aprobarile FOR SHARE); S retrage aprobarea -> asteapta (55P03), fara deadlock. Ambele anulate (ROLLBACK).
#   C8: (r5) pe aceeasi comanda nejudecata (in_aprobare) H tine antetul (observatii, necomis); S insereaza DIRECT un reper (client vechi) in
#       FUNDAL -> asteapta (pg_locks: blocata de H; plasa nu mai ia NOWAIT pe o comanda nejudecata), H anuleaza -> inserarea trece (00000,
#       id intors), apoi S anuleaza. Pe forma veche (NOWAIT pe orice comanda) S pica imediat cu 55P03 si C8 raporteaza "S nu asteapta".
# Toate instructiunile citite cu \gset pleaca FARA ";" (cu ";" inainte, \gset ar retrimite instructiunea: doua apeluri).
# Iesire: "PROBA_CONCURENTA_GATA" si cod 0; orice abatere = cod 1 (datele de proba se sterg oricum, in trap).
set -euo pipefail
[ "${PROBA_326_CLONA_SCRIE:-}" = da ] || { echo 'PROBA_CONCURENTA: lipseste PROBA_326_CLONA_SCRIE=da (scrie date de proba pe clona); nimic facut'; exit 2; }
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
TMP=$(mktemp -d)
HPID=''; CF=''; CF2=''
NR="PROBA326C-$$"
# r4: stergerea comenzii de proba a lui C7 (aprobarile, reperele, comanda); doar pe numarul ei
STERGE_A="DELETE FROM public.comenzi_furnizor_aprobari WHERE comanda_furnizor_id IN (SELECT id FROM public.comenzi_furnizor WHERE numar_comanda = '$NR-A'); DELETE FROM public.comenzi_furnizor_linii WHERE comanda_furnizor_id IN (SELECT id FROM public.comenzi_furnizor WHERE numar_comanda = '$NR-A'); DELETE FROM public.comenzi_furnizor WHERE numar_comanda = '$NR-A'"
curata() {
  if [ -n "${SPID:-}" ] && kill -0 "$SPID" 2>/dev/null; then kill "$SPID" 2>/dev/null || true; wait "$SPID" 2>/dev/null || true; fi
  if [ -n "$HPID" ] && kill -0 "$HPID" 2>/dev/null; then
    printf 'ROLLBACK;\n\\q\n' >&"$HIN" 2>/dev/null || true
    wait "$HPID" 2>/dev/null || true
  fi
  if [ -n "$CF" ]; then
    "${PSQL[@]}" -c "DELETE FROM public.comenzi_furnizor_receptii WHERE linie_id IN (SELECT id FROM public.comenzi_furnizor_linii WHERE comanda_furnizor_id = $CF); DELETE FROM public.comenzi_furnizor_linii WHERE comanda_furnizor_id = $CF; DELETE FROM public.comenzi_furnizor WHERE id = $CF AND numar_comanda = '$NR'" >/dev/null 2>&1 || echo "PROBA_CONCURENTA: datele de proba (comanda $CF) NU s-au putut sterge - de curatat manual"
  fi
  if [ -n "$CF2" ]; then
    "${PSQL[@]}" -c "$STERGE_A" >/dev/null 2>&1 || echo "PROBA_CONCURENTA: comanda de proba $NR-A NU s-a putut sterge - de curatat manual"
  fi
  rm -rf "$TMP"
}
trap curata EXIT INT TERM
esec() { echo "PROBA_CONCURENTA_ESEC: $*"; exit 1; }
# stergerea VERIFICATA a datelor de proba, inaintea marcajului de succes (stergerea si numaratoarea in instructiuni separate)
sterge_proba() {
  local n
  "${PSQL[@]}" -c "DELETE FROM public.comenzi_furnizor_receptii WHERE linie_id IN (SELECT id FROM public.comenzi_furnizor_linii WHERE comanda_furnizor_id = $CF); DELETE FROM public.comenzi_furnizor_linii WHERE comanda_furnizor_id = $CF; DELETE FROM public.comenzi_furnizor WHERE id = $CF AND numar_comanda = '$NR'" >/dev/null \
    || esec "stergerea datelor de proba a esuat - de curatat manual comanda $CF ($NR)"
  if [ -n "$CF2" ]; then "${PSQL[@]}" -c "$STERGE_A" >/dev/null || esec "stergerea comenzii de proba $NR-A a esuat - de curatat manual"; fi
  n=$("${PSQL[@]}" -At -c "SELECT (SELECT count(*) FROM public.comenzi_furnizor WHERE id = $CF OR numar_comanda IN ('$NR', '$NR-A')) + (SELECT count(*) FROM public.comenzi_furnizor_linii WHERE comanda_furnizor_id = $CF)" 2>/dev/null || echo x)
  [ "$n" = 0 ] || esec "datele de proba NU s-au sters (ramase: $n) - de curatat manual comanda $CF ($NR, $NR-A)"
  CF=''; CF2=''
}

# 0. preconditii: migrarea aplicata (functia noua, plasa pe linii), un profil owner pentru claim, fara alta comanda de proba ramasa
"${PSQL[@]}" -At -c "SELECT 1 FROM pg_proc WHERE proname = 'fn_cf_salveaza'" | grep -q 1 || { echo 'PROBA_CONCURENTA: 20270326a nu e aplicata pe clona; nimic facut'; exit 2; }
"${PSQL[@]}" -At -c "SELECT 1 FROM pg_trigger WHERE tgname = 'trg_cfl_prag_aprobare' AND tgenabled = 'O'" | grep -q 1 || esec 'trigger-ul pragului pe linii lipseste sau e dezactivat'
UID_=$("${PSQL[@]}" -At -c "SELECT id FROM public.profiles WHERE is_owner ORDER BY id LIMIT 1")
UUID_RE='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
[[ "$UID_" =~ $UUID_RE ]] || esec 'niciun profil owner pentru claim-ul sub'
[ "$("${PSQL[@]}" -At -c "SELECT count(*) FROM public.comenzi_furnizor WHERE numar_comanda LIKE 'PROBA326C-%'")" = 0 ] || esec 'a ramas o comanda de proba de la o rulare anterioara - de curatat intai'
JURNAL0=$("${PSQL[@]}" -At -c "SELECT count(*) FROM public.comenzi_furnizor_intentii")
CA_OM="SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '$UID_', true); SELECT set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', '$UID_')::text, true);"

# 1. datele de proba (comise, ca utilizator logat; sterse in trap): comanda emisa in RON cu trei repere de 8 x 100 (2.400 lei)
LINIE=$(printf 'BEGIN;\n%s\nWITH c AS (INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status) VALUES (%s, %s, %s, %s) RETURNING id),
  l AS (INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar, display_order) SELECT c.id, v.d, %s, 8, 100, v.o FROM c, (VALUES (%s, 0), (%s, 1), (%s, 2)) v(d, o) RETURNING id, denumire)
  SELECT (SELECT id FROM c), (SELECT id FROM l WHERE denumire = %s), (SELECT id FROM l WHERE denumire = %s), (SELECT id FROM l WHERE denumire = %s);\nCOMMIT;\n' \
  "$CA_OM" "'$NR'" "'sediu'" "'RON'" "'emisa'" "'buc'" "'PROBA326C-R1'" "'PROBA326C-R2'" "'PROBA326C-R3'" "'PROBA326C-R1'" "'PROBA326C-R2'" "'PROBA326C-R3'" \
  | "${PSQL[@]}" -At -F ' ' -f - | tail -n 1)
read -r CF L1 L2 L3 <<<"$LINIE"
[[ "$CF" =~ ^[0-9]+$ && "$L1" =~ ^[0-9]+$ && "$L2" =~ ^[0-9]+$ && "$L3" =~ ^[0-9]+$ ]] || esec "datele de proba nu s-au creat: $LINIE"
AMPRENTA="SELECT (SELECT status || ':' || moneda || ':' || coalesce(observatii, '-') FROM public.comenzi_furnizor WHERE id = $CF)
  || '/' || (SELECT string_agg(id::text || '=' || cantitate::text || 'x' || pret_unitar::text, ',' ORDER BY id) FROM public.comenzi_furnizor_linii WHERE comanda_furnizor_id = $CF)
  || '/' || (SELECT count(*) FROM public.comenzi_furnizor_aprobari WHERE comanda_furnizor_id = $CF)"
INAINTE=$("${PSQL[@]}" -At -c "$AMPRENTA")
[ "$INAINTE" = "emisa:RON:-/$L1=8x100,$L2=8x100,$L3=8x100/0" ] || esec "amprenta de pornire neasteptata: $INAINTE"
VER=$("${PSQL[@]}" -At -c "SELECT updated_at FROM public.comenzi_furnizor WHERE id = $CF")
# reperele asa cum le trimite ecranul in modul 'linii' (valorile citite + cantitatile noi)
# r2 (jak r1 P2): numarul de ordine se calculeaza intr-o subinterogare (o functie fereastra nu poate sta in argumentul unui agregat)
linii() {
  printf "(SELECT jsonb_agg(jsonb_build_object('id', l.id, 'denumire', l.denumire, 'um', l.um, 'cantitate', (ARRAY[%s]::numeric[])[l.rn], 'pret_unitar', l.pret_unitar, 'display_order', l.display_order, 'citit', jsonb_build_object('denumire', l.denumire, 'um', l.um, 'cantitate', l.cantitate, 'pret_unitar', l.pret_unitar, 'termen_livrare', l.termen_livrare, 'observatii', l.observatii, 'comanda_linie_id', l.comanda_linie_id)) ORDER BY l.id) FROM (SELECT x.*, row_number() OVER (ORDER BY x.id) AS rn FROM public.comenzi_furnizor_linii x WHERE x.comanda_furnizor_id = %s) l)" "$1" "$CF"
}
salveaza() { printf "SELECT public.fn_cf_salveaza(gen_random_uuid(), %s, '%s'::timestamptz, '{}'::jsonb, %s, 'linii') AS r;" "$CF" "$2" "$(linii "$1")"; }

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
# instructiunea de proba pentru S: FARA ";" final, ca \gset (pus pe aceeasi linie) sa o trimita O SINGURA data. r3 (jak r2): cu ";" inainte,
# \gset gaseste bufferul gol si RETRIMITE ultima instructiune (doua apeluri; al doilea ar da 25P02 dupa un 55P03).
stmt_s() { local q=${1/ AS r;/ AS \"REZ_R\";}; printf '%s' "${q%;}"; }
# sesiunea S: o tranzactie scurta, anulata; intoarce "SQLSTATE|mesaj|ultimul rand" ale instructiunii de proba
sesiune_s() {
  printf 'BEGIN;\nSET LOCAL lock_timeout = %s;\n%s\n\\set REZ_R -\n%s \\gset\n\\echo REZ :SQLSTATE|:LAST_ERROR_MESSAGE|:REZ_R\nROLLBACK;\n' "'1500ms'" "$CA_OM" "$(stmt_s "$1")" \
    | "${PSQL[@]}" -v ON_ERROR_STOP=0 -At -f - 2>/dev/null | sed -n 's/^REZ //p' | tail -n 1
}
# sesiunea S in FUNDAL. r3 (jak r2 P2): dovada "S nu a scris" se ia IN tranzactia lui S, dupa apel si INAINTEA ROLLBACK-ului: amprenta comenzii
# si numarul randurilor din jurnalul intentiilor, citite ca utilizatorul conexiunii (RESET ROLE). Intoarce "SQLSTATE apel|amprenta|jurnal|raspuns".
# Termenul efectiv al asteptarii lui S e lock_timeout-ul pus de functie (5 s, il inlocuieste pe cel de aici) si curge abia de cand S e blocata.
sesiune_s_fundal() {
  rm -f "$TMP/s.rez"
  ( printf 'BEGIN;\nSET LOCAL lock_timeout = %s;\n%s\n\\set REZ_R -\n\\set REZ_A -\n\\set REZ_J -\n%s \\gset\n\\set S_COD :SQLSTATE\nRESET ROLE;\n%s AS "REZ_A" \\gset\nSELECT count(*) AS "REZ_J" FROM public.comenzi_furnizor_intentii \\gset\n\\echo REZ :S_COD|:REZ_A|:REZ_J|:REZ_R\nROLLBACK;\n' "'20s'" "$CA_OM" "$(stmt_s "$1")" "$AMPRENTA" \
      | "${PSQL[@]}" -v ON_ERROR_STOP=0 -At -f - 2>/dev/null | sed -n 's/^REZ //p' | tail -n 1 > "$TMP/s.rez" ) &
  SPID=$!
}
# r3 (jak r2 P2): asteptarea se observa in pg_locks (vizibil oricarui rol, citit LIVE la fiecare interogare; pg_stat_activity e o fotografie pe
# tranzactie si ascunde coloanele sesiunilor altor roluri), ca "exact o sesiune asteapta un lock tinut de H" (pg_blocking_pids pe pid-ul lui H).
# O singura instructiune care sondeaza la 50 ms (fara o conexiune noua la fiecare sondaj): dupa ce S s-a blocat, COMMIT-ul lui H pleaca in
# ~50 ms + timpul unui mesaj catre H, mult sub cele 5 s ale lui S. Pana sa se blocheze S, asteptarea (max 15 s) nu consuma din termenul lui S.
asteapta_s_blocata() {
  "${PSQL[@]}" -c "DO 'BEGIN FOR i IN 1..300 LOOP IF (SELECT count(DISTINCT w.pid) FROM pg_locks w WHERE NOT w.granted AND $2 = ANY (pg_blocking_pids(w.pid))) = 1 THEN RETURN; END IF; PERFORM pg_sleep(0.05); END LOOP; RAISE EXCEPTION ''S nu asteapta''; END'" >/dev/null 2>&1 \
    || esec "$1: sesiunea S nu a ajuns sa astepte un lock tinut de H (15 s)"
}
cod() { printf '%s' "${1%%|*}"; }
msg() { local r=${1#*|}; printf '%s' "${r%%|*}"; }
rand() { printf '%s' "${1##*|}"; }

# C1: salvarea necomisa in H -> a doua salvare in S asteapta (lock_timeout), nimic scris
porneste_h
pas_h 1 'BEGIN;'; [ "$REZ" = 00000 ] || esec "C1 BEGIN: $REZ"
pas_h 2 "$CA_OM"; [ "$REZ" = 00000 ] || esec "C1 rolul in H: $REZ"
pas_h 3 "$(salveaza '7, 11, 6' "$VER")"; [ "$REZ" = 00000 ] || esec "C1 salvarea 7/11/6 in H (2.400 lei, necomisa): $REZ"
S=$(sesiune_s "$(salveaza '7, 11, 5' "$VER")")
[ "$(cod "$S")" = 55P03 ] || esec "C1: a doua salvare in timpul primei (necomise) trebuia sa astepte (55P03), a dat $S"
case "$(msg "$S")" in *"lock timeout"*) ;; *) esec "C1: asteptarea trebuia sa se termine prin lock_timeout, a fost: $(msg "$S")" ;; esac
echo "OK C1 salvare necomisa -> a doua salvare asteapta comanda (55P03 la lock_timeout), nimic scris"
# C2: aceeasi salvare necomisa -> scrierea directa pe un reper (client vechi) e oprita
S=$(sesiune_s "UPDATE public.comenzi_furnizor_linii SET cantitate = 9 WHERE id = $L1;")
[ "$(cod "$S")" = 55P03 ] || esec "C2: scrierea directa pe reper in timpul salvarii trebuia oprita (55P03), a dat $S"
echo "OK C2 salvare necomisa -> scrierea directa pe reper e oprita (55P03)"
# C3: aceeasi salvare necomisa -> emiterea si receptia (RPC 20270110a) asteapta, fara deadlock
S=$(sesiune_s "SELECT public.fn_cf_salveaza(gen_random_uuid(), $CF, '$VER'::timestamptz, jsonb_build_object('pdf_comanda_path', '$CF/comanda.pdf'), NULL, 'emite') AS r;")
[ "$(cod "$S")" = 55P03 ] || esec "C3: emiterea in timpul salvarii trebuia sa astepte (55P03), a dat $S"
S=$(sesiune_s "SELECT public.fn_cf_receptie_adauga(gen_random_uuid(), $L1, 1, NULL) AS r;")
[ "$(cod "$S")" = 55P03 ] || esec "C3: receptia (RPC 20270110a) in timpul salvarii trebuia sa astepte (55P03, fara deadlock), a dat $S"
case "$(msg "$S")" in *"lock timeout"*) ;; *) esec "C3: receptia trebuia sa se opreasca prin lock_timeout (nu deadlock), a fost: $(msg "$S")" ;; esac
echo "OK C3 salvare necomisa -> emiterea si receptia asteapta (55P03 la lock_timeout), fara deadlock"
opreste_h 4 'ROLLBACK;'
DUPA=$("${PSQL[@]}" -At -c "$AMPRENTA")
[ "$INAINTE" = "$DUPA" ] || esec "C1-C3: ceva s-a scris: $DUPA"

# C4: antetul schimbat si COMIS de altcineva -> salvarea cu versiunea veche = raspuns conflict (00000), nimic scris
porneste_h
pas_h 5 'BEGIN;'; pas_h 6 "$CA_OM"
pas_h 7 "UPDATE public.comenzi_furnizor SET observatii = 'altcineva' WHERE id = $CF;"; [ "$REZ" = 00000 ] || esec "C4 schimbarea antetului in H: $REZ"
pas_h 8 'COMMIT;'; [ "$REZ" = 00000 ] || esec "C4 COMMIT in H: $REZ"
S=$(sesiune_s "$(salveaza '7, 11, 6' "$VER")")
[ "$(cod "$S")" = 00000 ] || esec "C4: salvarea cu versiunea veche trebuia raspuns (nu eroare), a dat $S"
case "$(rand "$S")" in *'"conflict": true'*'"ok": false'*|*'"ok": false'*'"conflict": true'*) ;; *) esec "C4: raspunsul trebuia conflict:true / ok:false, a fost: $(rand "$S")" ;; esac
DUPA=$("${PSQL[@]}" -At -c "$AMPRENTA")
[ "$DUPA" = "emisa:RON:altcineva/$L1=8x100,$L2=8x100,$L3=8x100/0" ] || esec "C4: reperele s-au schimbat la conflict: $DUPA"
echo "OK C4 antet schimbat de altcineva -> salvarea cu versiunea veche = conflict (raspuns, nu eroare), reperele neschimbate"
pas_h 9 'BEGIN;'; pas_h 10 "$CA_OM"
pas_h 11 "UPDATE public.comenzi_furnizor SET observatii = NULL WHERE id = $CF;"; [ "$REZ" = 00000 ] || esec "C4 readucerea antetului in H: $REZ"
opreste_h 12 'COMMIT;'; [ "$REZ" = 00000 ] || esec "C4 COMMIT-ul readucerii: $REZ"
VER=$("${PSQL[@]}" -At -c "SELECT updated_at FROM public.comenzi_furnizor WHERE id = $CF")

# C5: receptia necomisa in H (RPC 20270110a: comanda FOR SHARE, linia FOR UPDATE) -> salvarea prin functie asteapta, fara deadlock
porneste_h
pas_h 13 'BEGIN;'; pas_h 14 "$CA_OM"
pas_h 15 "SELECT public.fn_cf_receptie_adauga(gen_random_uuid(), $L1, 1, NULL);"; [ "$REZ" = 00000 ] || esec "C5 receptia in H (necomisa): $REZ"
S=$(sesiune_s "$(salveaza '8, 8, 8' "$VER")")
[ "$(cod "$S")" = 55P03 ] || esec "C5: salvarea in timpul receptiei necomise trebuia sa astepte (55P03), a dat $S"
case "$(msg "$S")" in *"lock timeout"*) ;; *) esec "C5: asteptarea trebuia sa se termine prin lock_timeout (nu deadlock), a fost: $(msg "$S")" ;; esac
echo "OK C5 receptie necomisa -> salvarea prin functie asteapta comanda (55P03 la lock_timeout), fara deadlock"
opreste_h 16 'ROLLBACK;'

# C6 (r2, jak r1 P2): S salveaza cu versiunea citita si ASTEAPTA cat H tine antetul schimbat (mutat pe alt proiect, daca clona are proiecte);
# H COMITE -> S, deblocata, vede versiunea noua = raspuns conflict (00000) cu antetul de acum, nimic scris de S. H e o scriere directa pe antet
# (nu prin functie), ca jurnalul intentiilor sa ramana neatins; S e anulata (ROLLBACK), ca peste tot in proba.
P1=$("${PSQL[@]}" -At -c "SELECT coalesce(min(id)::text, '') FROM public.executie_proiecte")
if [ -n "$P1" ]; then SCHIMB="proiect_id = $P1, observatii = 'C6'"; ASTEPT="\"proiect_id\": $P1"; else SCHIMB="observatii = 'C6'"; ASTEPT='"observatii": "C6"'; echo "NEACOPERIT C6: clona nu are proiecte; H schimba doar observatiile"; fi
porneste_h
pas_h 17 'BEGIN;'; pas_h 18 "$CA_OM"
pas_h 18p "SELECT pg_backend_pid() AS pid_h \\gset"; pas_h 18q "\\warn PID_H :pid_h"
PIDH=$(sed -n 's/^PID_H //p' "$TMP/h.err" | tail -n 1); [[ "$PIDH" =~ ^[0-9]+$ ]] || esec "C6: nu am pid-ul sesiunii H ($PIDH)"
pas_h 19 "UPDATE public.comenzi_furnizor SET $SCHIMB WHERE id = $CF;"; [ "$REZ" = 00000 ] || esec "C6 schimbarea antetului in H (necomisa): $REZ"
sesiune_s_fundal "$(salveaza '7, 11, 6' "$VER")"
asteapta_s_blocata C6 "$PIDH"
pas_h 20 'COMMIT;'; [ "$REZ" = 00000 ] || esec "C6 COMMIT in H: $REZ"
wait "$SPID" || true
S=$(cat "$TMP/s.rez" 2>/dev/null || echo 'lipsa||||')
# campurile: SQLSTATE-ul apelului | amprenta si jurnalul citite IN tranzactia lui S, dupa apel | raspunsul functiei
S_COD=${S%%|*}; S_REST=${S#*|}; S_AMP=${S_REST%%|*}; S_REST=${S_REST#*|}; S_JUR=${S_REST%%|*}; S_RASP=${S_REST#*|}
[ "$S_COD" = 00000 ] || esec "C6: salvarea deblocata dupa COMMIT trebuia raspuns (nu eroare / timeout), a dat $S"
case "$S_RASP" in *'"conflict": true'*) ;; *) esec "C6: dupa COMMIT-ul lui H, salvarea cu versiunea veche trebuia conflict, a fost: $S_RASP" ;; esac
case "$S_RASP" in *"$ASTEPT"*) ;; *) esec "C6: raspunsul de conflict trebuia sa aduca antetul de acum ($ASTEPT), a fost: $S_RASP" ;; esac
[ "$S_AMP" = "emisa:RON:C6/$L1=8x100,$L2=8x100,$L3=8x100/0" ] || esec "C6: in tranzactia lui S, dupa apel, comanda / reperele nu sunt cele lasate de H (S a scris): $S_AMP"
[ "$S_JUR" = "$JURNAL0" ] || esec "C6: in tranzactia lui S, dupa apel, jurnalul intentiilor are $S_JUR randuri (inainte $JURNAL0): S a scris o intentie"
DUPA=$("${PSQL[@]}" -At -c "$AMPRENTA")
[ "$DUPA" = "emisa:RON:C6/$L1=8x100,$L2=8x100,$L3=8x100/0" ] || esec "C6: reperele s-au schimbat (S a scris peste H): $DUPA"
echo "OK C6 a doua salvare asteapta antetul tinut de H; dupa COMMIT primeste conflict cu antetul de acum (${ASTEPT}), nimic scris de ea"
pas_h 21 'BEGIN;'; pas_h 22 "$CA_OM"
pas_h 23 "UPDATE public.comenzi_furnizor SET proiect_id = NULL, observatii = NULL WHERE id = $CF;"; [ "$REZ" = 00000 ] || esec "C6 readucerea antetului in H: $REZ"
opreste_h 24 'COMMIT;'; [ "$REZ" = 00000 ] || esec "C6 COMMIT-ul readucerii: $REZ"

# C7 (r4, review r63): emite_aprobare tine aprobarile (FOR SHARE) -> retragerea unei aprobari si emiterea nu trec una peste alta
# comanda de proba '<nr>-A': in_aprobare, 3 x (8 x 100) = 2.400 lei, creata ca utilizator logat; aprobarea owner-ului scrisa ca utilizatorul
# conexiunii (ca in proba S11 pe clona). CF2 se pune INAINTE de creare, ca trap-ul sa stearga si o creare pe jumatate.
CF2=pending
LINIE=$(printf 'BEGIN;\n%s\nWITH c AS (INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status) VALUES (%s, %s, %s, %s) RETURNING id),
  l AS (INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar, display_order) SELECT c.id, v.d, %s, 8, 100, v.o FROM c, (VALUES (%s, 0), (%s, 1), (%s, 2)) v(d, o) RETURNING id)
  SELECT (SELECT id FROM c), (SELECT count(*) FROM l);\nRESET ROLE;\nINSERT INTO public.comenzi_furnizor_aprobari (comanda_furnizor_id, profile_id, status, decis_la) SELECT id, %s::uuid, %s, now() FROM public.comenzi_furnizor WHERE numar_comanda = %s;\nCOMMIT;\n' \
  "$CA_OM" "'$NR-A'" "'sediu'" "'RON'" "'in_aprobare'" "'buc'" "'PROBA326C-A1'" "'PROBA326C-A2'" "'PROBA326C-A3'" "'$UID_'" "'aprobat'" "'$NR-A'" \
  | "${PSQL[@]}" -At -F ' ' -f - | grep -E '^[0-9]+ [0-9]+$' | tail -n 1) || esec "C7: crearea comenzii de proba $NR-A a esuat (psql / fara randul id + numar de repere)"
read -r CF2 NL2 <<<"$LINIE"
[[ "$CF2" =~ ^[0-9]+$ && "$NL2" = 3 ]] || { CF2=pending; esec "C7: comanda de proba $NR-A nu s-a creat: $LINIE"; }
AMPRENTA2="SELECT (SELECT status || ':' || coalesce(emisa_de::text, '-') FROM public.comenzi_furnizor WHERE id = $CF2)
  || '/' || (SELECT string_agg(profile_id::text || '=' || status, ',' ORDER BY profile_id) FROM public.comenzi_furnizor_aprobari WHERE comanda_furnizor_id = $CF2)"
INAINTE2=$("${PSQL[@]}" -At -c "$AMPRENTA2")
[ "$INAINTE2" = "in_aprobare:-/$UID_=aprobat" ] || esec "C7: amprenta de pornire neasteptata: $INAINTE2"
VER2=$("${PSQL[@]}" -At -c "SELECT updated_at FROM public.comenzi_furnizor WHERE id = $CF2")
EMITE_A="SELECT public.fn_cf_salveaza(gen_random_uuid(), $CF2, '$VER2'::timestamptz, jsonb_build_object('pdf_comanda_path', '$CF2/comanda.pdf'), NULL, 'emite_aprobare') AS r;"
RETRAGE_A="UPDATE public.comenzi_furnizor_aprobari SET status = 'in_asteptare', decis_la = NULL WHERE comanda_furnizor_id = $CF2;"
# (a) retragerea necomisa in H (ca utilizatorul conexiunii) -> emiterea aprobatorului in S asteapta
porneste_h
pas_h 25 'BEGIN;'; pas_h 26 "$RETRAGE_A"; [ "$REZ" = 00000 ] || esec "C7a retragerea aprobarii in H (necomisa): $REZ"
S=$(sesiune_s "$EMITE_A")
[ "$(cod "$S")" = 55P03 ] || esec "C7a: emiterea in timpul retragerii necomise a aprobarii trebuia sa astepte (55P03), a dat $S"
case "$(msg "$S")" in *"lock timeout"*) ;; *) esec "C7a: asteptarea trebuia sa se termine prin lock_timeout (nu deadlock), a fost: $(msg "$S")" ;; esac
opreste_h 27 'ROLLBACK;'
echo "OK C7a retragerea necomisa a aprobarii -> emiterea aprobatorului asteapta (55P03 la lock_timeout), nimic emis"
# (b) emiterea necomisa in H (aprobarile FOR SHARE) -> retragerea aprobarii in S asteapta, fara deadlock
porneste_h
pas_h 28 'BEGIN;'; pas_h 29 "$CA_OM"
pas_h 30 "$EMITE_A"; [ "$REZ" = 00000 ] || esec "C7b emiterea prin emite_aprobare in H (necomisa): $REZ"
pas_h 30p "SELECT status AS st_h FROM public.comenzi_furnizor WHERE id = $CF2 \\gset"; pas_h 30q "\\warn ST_H :st_h"
[ "$(sed -n 's/^ST_H //p' "$TMP/h.err" | tail -n 1)" = emisa ] || esec "C7b: in H, emite_aprobare trebuia sa emita comanda (necomis), statusul e altul"
S=$(sesiune_s "RESET ROLE; $RETRAGE_A")
[ "$(cod "$S")" = 55P03 ] || esec "C7b: retragerea aprobarii in timpul emiterii necomise trebuia sa astepte (55P03), a dat $S"
case "$(msg "$S")" in *"lock timeout"*) ;; *) esec "C7b: asteptarea trebuia sa se termine prin lock_timeout (nu deadlock), a fost: $(msg "$S")" ;; esac
opreste_h 31 'ROLLBACK;'
echo "OK C7b emiterea necomisa a aprobatorului -> retragerea aprobarii asteapta (55P03 la lock_timeout), fara deadlock"
# C8 (r5, jak pe filele vechi): pe o comanda NEJUDECATA (aici in_aprobare) un client vechi care insereaza un reper cat altcineva tine antetul
# ASTEAPTA (plasa ia FOR SHARE cu asteptare, ca pe main), nu pica imediat cu 55P03 (NOWAIT); dupa ce H se termina, inserarea trece.
porneste_h
pas_h 32 'BEGIN;'; pas_h 33 "$CA_OM"
pas_h 33p "SELECT pg_backend_pid() AS pid_h8 \\gset"; pas_h 33q "\\warn PID_H8 :pid_h8"
PIDH8=$(sed -n 's/^PID_H8 //p' "$TMP/h.err" | tail -n 1); [[ "$PIDH8" =~ ^[0-9]+$ ]] || esec "C8: nu am pid-ul sesiunii H ($PIDH8)"
pas_h 34 "UPDATE public.comenzi_furnizor SET observatii = 'C8' WHERE id = $CF2;"; [ "$REZ" = 00000 ] || esec "C8 schimbarea antetului in H (necomisa): $REZ"
sesiune_s_fundal "INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar, display_order) VALUES ($CF2, 'PROBA326C-A4', 'buc', 1, 1, 3) RETURNING id AS r;"
asteapta_s_blocata C8 "$PIDH8"
opreste_h 35 'ROLLBACK;'
wait "$SPID" || true
S=$(cat "$TMP/s.rez" 2>/dev/null || echo 'lipsa||||')
[ "${S%%|*}" = 00000 ] || esec "C8: inserarea reperului pe comanda nejudecata trebuia sa astepte antetul si apoi sa treaca (00000), a dat $S"
[[ "${S##*|}" =~ ^[0-9]+$ ]] || esec "C8: inserarea nu a intors id-ul reperului: $S"
echo "OK C8 comanda nejudecata: reperul inserat direct asteapta antetul tinut de H (fara NOWAIT), apoi trece; anulat"
DUPA2=$("${PSQL[@]}" -At -c "$AMPRENTA2")
[ "$INAINTE2" = "$DUPA2" ] || esec "C7: comanda / aprobarile de proba s-au schimbat (ceva s-a comis): $DUPA2"

DUPA=$("${PSQL[@]}" -At -c "$AMPRENTA")
[ "$INAINTE" = "$DUPA" ] || esec "comanda / reperele de proba s-au schimbat (ceva s-a comis): $DUPA"
JURNAL1=$("${PSQL[@]}" -At -c "SELECT count(*) FROM public.comenzi_furnizor_intentii")
[ "$JURNAL0" = "$JURNAL1" ] || esec "jurnalul intentiilor a crescut ($JURNAL0 -> $JURNAL1): un apel al functiei s-a comis"
sterge_proba
echo "OK nimic ramas scris (amprenta identica, jurnalul neschimbat; datele de proba sterse si verificate)"
echo "PROBA_CONCURENTA_GATA"
