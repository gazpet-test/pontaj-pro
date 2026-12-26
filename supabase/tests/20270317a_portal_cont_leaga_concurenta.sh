#!/usr/bin/env bash
# Proba de CONCURENTA pe CLONA pentru 20270317a (L01 / L06 / L25): legarea contului teren vs. o acordare de modul pe acelasi cont.
# O ruleaza sesiunea coordonatoare, DOAR pe clona, DUPA aplicarea migrarii, cu variabilele PG* ale clonei in mediu:
#   bash supabase/tests/20270317a_portal_cont_leaga_concurenta.sh
# NIMIC nu se comite: ambele sesiuni fac ROLLBACK (verificat la final prin amprenta randurilor atinse). Cere clona de DUPA repetitia din
# 26.12.2026 (contul ramas al fisei 194, rezervare 'rezervat'); altfel iese cu 2 fara sa faca nimic.
# Sesiunea H (tinuta deschisa prin coproc) ia lock-urile si se opreste la un marcaj (\warn PAS_<n> :SQLSTATE); abia apoi sesiunea S
# (psql sincron, lock_timeout scurt) incearca operatia concurenta. SQLSTATE-ul vine din psql (:SQLSTATE), nu din textul erorii.
#   C1: H a inceput o acordare de modul (INSERT user_module_access, necomis) -> legarea in S trebuie sa ASTEPTE (55P03 la lock_timeout),
#       nu sa treaca de verificarea "fara module" si nici deadlock (40P01).
#   C2: H a legat contul (necomis) -> o acordare de modul in S trebuie sa ASTEPTE (55P03).
#   C1b / C2b: aceleasi intercalari cu acordarea pe ALT profil (fara legatura prin FK): asteptarea poate veni doar din SHARE pe
#       user_module_access; C2b citeste si pg_locks (ShareLock tinut de sesiunea care leaga). Un mutant fara LOCK TABLE pica aici.
#   C3: in aceeasi tranzactie, modulul acordat inaintea legarii = refuz PT409 (ce vede legarea dupa ce acordarea s-a comis).
# Atinge (necomis): randuri user_module_access pe contul fisei 194 si pe primul alt profil fara module (ordonat dupa id); ambele anulate.
# Iesire: "PROBA_CONCURENTA_GATA" si cod 0; orice abatere = cod 1.
set -euo pipefail
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
TMP=$(mktemp -d)
HPID=''
curata() {
  if [ -n "$HPID" ] && kill -0 "$HPID" 2>/dev/null; then
    printf 'ROLLBACK;\n\\q\n' >&"$HIN" 2>/dev/null || true
    wait "$HPID" 2>/dev/null || true
  fi
  rm -rf "$TMP"
}
trap curata EXIT INT TERM
esec() { echo "PROBA_CONCURENTA_ESEC: $*"; exit 1; }

# 0. tintele (doar citire) + amprenta randurilor atinse, pentru "nimic comis"
LINIE=$("${PSQL[@]}" -At -F ' ' -c "SELECT pp.provisioning_id, u.id FROM public.portal_provisioning pp
  JOIN auth.users u ON lower(u.email) = pp.email_calculat
  JOIN public.conturi_tip t ON t.auth_user_id = u.id AND t.tip = 'neaprobat' AND t.sursa = 'cont_nou_e1_1b'
  WHERE pp.employee_id = 194 AND pp.stare = 'rezervat'")
PID=${LINIE%% *}; UID_=${LINIE##* }
UUID_RE='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
if [[ ! "$PID" =~ $UUID_RE || ! "$UID_" =~ $UUID_RE ]]; then
  echo "PROBA_CONCURENTA: clona nu are contul ramas al fisei 194 (clona de dupa 26.12.2026); nimic facut"; exit 2
fi
ALT=$("${PSQL[@]}" -At -c "SELECT p.id FROM public.profiles p WHERE p.id <> '$UID_'
  AND NOT EXISTS (SELECT 1 FROM public.user_module_access a WHERE a.profile_id = p.id) ORDER BY p.id LIMIT 1")
[[ "$ALT" =~ $UUID_RE ]] || esec "nu exista alt profil pentru C1b / C2b"
AMPRENTA="SELECT md5(coalesce((SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.id) FROM public.user_module_access x WHERE x.profile_id IN ('$UID_', '$ALT')), '')
  || coalesce((SELECT to_jsonb(x)::text FROM public.conturi_tip x WHERE x.auth_user_id = '$UID_'), '')
  || coalesce((SELECT to_jsonb(x)::text FROM public.profiles x WHERE x.id = '$UID_'), '')
  || coalesce((SELECT to_jsonb(x)::text FROM public.conturi_teren x WHERE x.auth_user_id = '$UID_'), '')
  || coalesce((SELECT to_jsonb(x)::text FROM public.portal_provisioning x WHERE x.provisioning_id = '$PID'), ''))"
INAINTE=$("${PSQL[@]}" -At -c "$AMPRENTA")

# sesiunea H: psql tinut deschis; stdout in fisier, stderr (marcajele \warn) in teava citita aici
porneste_h() {
  coproc H { "${PSQL[@]}" -v ON_ERROR_STOP=0 -f - 2>&1 1>"$TMP/h.out"; }
  HOUT=${H[0]}; HIN=${H[1]}; HPID=$H_PID
}
# trimite o instructiune lui H si asteapta marcajul ei; REZ = SQLSTATE-ul instructiunii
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
# sesiunea S: o tranzactie scurta, anulata; intoarce SQLSTATE-ul instructiunii de proba
sesiune_s() {
  printf 'BEGIN;\nSET LOCAL lock_timeout = %s;\n%s\n\\echo REZ :SQLSTATE\nROLLBACK;\n' "'1500ms'" "$1" \
    | "${PSQL[@]}" -v ON_ERROR_STOP=0 -At -f - 2>/dev/null | sed -n 's/^REZ //p'
}

# C1: acordare in curs -> legarea asteapta
porneste_h
pas_h 1 'BEGIN;'; [ "$REZ" = 00000 ] || esec "C1 BEGIN: $REZ"
pas_h 2 "INSERT INTO public.user_module_access(profile_id, module, access_level) VALUES ('$UID_', 'hr', 'editor');"
[ "$REZ" = 00000 ] || esec "C1 acordarea in H: $REZ"
S=$(sesiune_s "SET LOCAL ROLE service_role; SELECT public.fn_portal_cont_leaga('$PID');")
[ "$S" = 55P03 ] || esec "C1: legarea in timpul unei acordari trebuia sa astepte (55P03), a dat $S"
echo "OK C1 acordare in curs -> legarea asteapta (55P03, fara deadlock)"
opreste_h 3

# C2: legare in curs -> acordarea asteapta
porneste_h
pas_h 4 'BEGIN;'; pas_h 5 'SET LOCAL ROLE service_role;'
pas_h 6 "SELECT public.fn_portal_cont_leaga('$PID');"; [ "$REZ" = 00000 ] || esec "C2 legarea in H: $REZ"
S=$(sesiune_s "INSERT INTO public.user_module_access(profile_id, module, access_level) VALUES ('$UID_', 'hr', 'editor');")
[ "$S" = 55P03 ] || esec "C2: acordarea in timpul legarii trebuia sa astepte (55P03), a dat $S"
echo "OK C2 legare in curs -> acordarea asteapta (55P03)"
opreste_h 7

# C1b / C2b (Jakarinos r2 P2): aceleasi intercalari, dar acordarea e pe ALT profil. Acolo FK-ul nu leaga cele doua sesiuni (alt rand
# din profiles), deci asteptarea poate veni DOAR din SHARE pe user_module_access. Fara LOCK TABLE (mutantul), C1b si C2b ar da 00000.
porneste_h
pas_h 8 'BEGIN;'
pas_h 9 "INSERT INTO public.user_module_access(profile_id, module, access_level) VALUES ('$ALT', 'hr', 'editor');"
[ "$REZ" = 00000 ] || esec "C1b acordarea in H: $REZ"
S=$(sesiune_s "SET LOCAL ROLE service_role; SELECT public.fn_portal_cont_leaga('$PID');")
[ "$S" = 55P03 ] || esec "C1b: legarea trebuia sa astepte acordarea pe ALT profil (SHARE pe tabela), a dat $S"
echo "OK C1b acordare pe alt profil in curs -> legarea asteapta (doar SHARE o poate opri)"
opreste_h 10
porneste_h
pas_h 11 'BEGIN;'; pas_h 12 'SET LOCAL ROLE service_role;'
pas_h 13 "SELECT public.fn_portal_cont_leaga('$PID');"; [ "$REZ" = 00000 ] || esec "C2b legarea in H: $REZ"
pas_h 14 "SELECT count(*) FROM pg_locks l WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation' AND l.relation = 'public.user_module_access'::regclass AND l.mode = 'ShareLock' AND l.granted \\gset blocare_"
pas_h 15 "\\warn SHARE_TINUT :blocare_count"
grep -q '^SHARE_TINUT 1$' "$TMP/h.err" || esec "C2b: sesiunea care leaga nu tine ShareLock pe user_module_access"
S=$(sesiune_s "INSERT INTO public.user_module_access(profile_id, module, access_level) VALUES ('$ALT', 'hr', 'editor');")
[ "$S" = 55P03 ] || esec "C2b: acordarea pe ALT profil trebuia sa astepte legarea (SHARE pe tabela), a dat $S"
echo "OK C2b legare in curs tine ShareLock pe user_module_access (pg_locks); acordarea pe alt profil asteapta"
opreste_h 16

# C3: modulul existent (vizibil) inaintea legarii = refuz (in aceeasi tranzactie; vizibilitatea dupa COMMIT-ul altei sesiuni ar cere un
# COMMIT pe clona, deci se sprijina pe C1: legarea asteapta COMMIT-ul, iar verificarea e o instructiune ulterioara, READ COMMITTED)
S=$(sesiune_s "INSERT INTO public.user_module_access(profile_id, module, access_level) VALUES ('$UID_', 'hr', 'editor'); SET LOCAL ROLE service_role; SELECT public.fn_portal_cont_leaga('$PID');")
[ "$S" = PT409 ] || esec "C3: modul vizibil inaintea legarii trebuia refuzat (PT409), a dat $S"
echo "OK C3 modul vizibil -> legarea refuza (PT409)"

DUPA=$("${PSQL[@]}" -At -c "$AMPRENTA")
[ "$INAINTE" = "$DUPA" ] || esec "randurile atinse s-au schimbat (ceva s-a comis)"
echo "OK nimic comis (amprenta identica)"
echo "PROBA_CONCURENTA_GATA"
