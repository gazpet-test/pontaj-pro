#!/usr/bin/env bash
# Runda 18 a runnerului (22.11.2026, plafonul EXTINS; docs/LIVRARE_L15_V2.md §9): biblioteca scripts/livrare_amprenta.sh, FARA PostgreSQL.
#   bash scripts/test_livrare_plafon_extins.sh          (Git Bash sau Linux; cere `date` GNU)
# Ce verifica (expected scris aici, de mana, din regula UE a orei de vara si din decizia proprietarului - L25):
#   * constantele: AG_PLAFON_MS = 5000 (neschimbat), AG_PLAFON_EXTINS_MS = 15000, fereastra 16:00:00-06:00:00 Europe/Bucharest
#     (decizia proprietarului 03.12.2026: programul 08:00-16:00; inainte 21:00);
#   * ag_plafon_ok: fara „extins” doar "" / 5000 (15000 refuzat, cu indicatia optiunii); cu „extins” DOAR 15000 ("" / 5000 / 14999 refuzate);
#   * ag_ora_bucuresti pe momente FIXE (epoch din `date -u -d`, independent de functie): iarna UTC+2, vara UTC+3, trecerile la ora de vara /
#     iarna din 2026 (29.03 / 25.10) si 2027 (28.03 / 31.10) exact la 01:00 UTC, momente la granitele ferestrei (15:59:59 afara / 16:00:00 in
#     iarna, vara si in fiecare zi cu trecere de ora; 20:59:59 = vechea granita, acum in);
#   * ag_fereastra_in la granite: 15:59:59 afara, 16:00:00 in, 16:00:01 in, 20:59:59 / 21:00:00 in, 05:59:59 in, 06:00:00 afara, 00:00:00 in,
#     12:00:00 afara; forma invalida = 2;
#   * ag_fereastra_ok pe „acum” = acelasi verdict cu ag_fereastra_in(ag_ora_bucuresti) si mesajul PLAFON_EXTINS_FEREASTRA in afara ferestrei;
#   * ag_fereastra_sql: textul serverului poarta ACELEASI constante (fusul, granitele, plafonul), fara backslash, ASCII, operatori calificati;
#   * MUTANTI pe o copie a bibliotecii (fiecare inlocuire EXACT o data, altfel proba e nefunctionala): fara ora de vara; fereastra de la 15:00 / 16:00:01 / inapoi de la 21:00
#     (03.12.2026: constantele ferestrei se compara DUPA probele semantice, iar acesti mutanti cer motivul asteptat - un moment fix);
#     06:00:00 inclus; „extins” accepta orice valoare; ultima duminica din martie = mereu 31; granita orei de vara cu > in loc de >=;
#     OR -> AND in textul serverului; fusul schimbat in text — fiecare trebuie PRINS de verificarile de mai sus.
#   * runda 19 (verdictul Jakarinos pe PR #1169, r2): ag_plafon_garda (garda UNICA a runnerului si a generatorului de manifest) pe un tabel de
#     cazuri cu ceas fals in proces: fara extins doar valoarea; extins neconectat fara ora; extins conectat = ora (23:00 trece, 12:00 refuz 2);
#     argumente in afara 0|1 = refuz 2; + 3 mutanti (fara ora, argumente invalide acceptate, fara verificarea valorii). Caile reale (runner,
#     generator in fiecare mod) si mutantii pe ele: scripts/test_livrare_plafon_garda.sh.
#   * runda 20 (01.12.2026, ziua cu acordul owner-ului): constantele (5 s implicit, plafon 30); ag_zi_acord_ok (forma: 8..120 din lista, data
#     ZZ.LL.AAAA / AAAA-LL-ZZ, o litera; ghilimele / apostrof / backslash / $ refuzate); ag_zi_vechi_ok ("" / 1..30; 0 / 31 / text refuzate);
#     ag_plafon_garda cu al patrulea argument: extins + conectat + acord la 12:00 => 0 FARA ora (mesajul ZIUA), acord fara extins => 2 (si cu 5000),
#     acord invalid => 2, acord neconectat => 0, fara acord la 12:00 => 2 ca inainte; ag_zi_relatii pe un artefact-fixture (LOCK TABLE cu / fara
#     ONLY, indentat, moduri diferite) + manifest (familii cu relatie / fara) + explicite: setul reunit, sortat, fara dubluri; LOCK TABLE in alta
#     forma (doua tabele / fara NOWAIT / fara schema / citat / cu comentariu) = 3; eticheta citata = 3; set gol = 3; relatie explicita invalida = 3;
#     ag_zi_sql: textul cu referinta, pragul, relatiile, cele trei refuzuri, NOTICE ZI_CU_ACORD, ASCII, fara backslash, pg_locks de 2 ori /
#     pg_stat_activity o data (inlocuirea din proba PGlite). MUTANTI (pe copie, o inlocuire exact o data): acord acceptat fara extins; data neceruta
#     in referinta; LOCK TABLE nerecunoscut sarit tacit; set gol acceptat; familiile manifestului ignorate; pragul fara plafon — toti prinsi.
#     Semantica pasului pe server (pg_locks / pg_stat_activity false): scripts/pglite/test_plafon_extins_local.mjs, sectiunea 5.
set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LIB="$ROOT/scripts/livrare_amprenta.sh"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
fail() { echo "ESEC: $*" >&2; exit 1; }

# momente fixe: "AAAA-LL-ZZ HH:MM:SS UTC" => ora Europe/Bucharest asteptata + in/afara ferestrei (scrise de mana)
MOMENTE='2026-01-15 20:30:00|22:30:00|in
2026-01-15 13:59:59|15:59:59|afara
2026-01-15 14:00:00|16:00:00|in
2026-01-15 18:59:59|20:59:59|in
2026-01-15 19:00:00|21:00:00|in
2026-01-15 03:59:59|05:59:59|in
2026-01-15 04:00:00|06:00:00|afara
2026-07-15 18:30:00|21:30:00|in
2026-07-15 12:59:59|15:59:59|afara
2026-07-15 13:00:00|16:00:00|in
2026-07-15 17:59:59|20:59:59|in
2026-07-15 02:59:59|05:59:59|in
2026-07-15 03:00:00|06:00:00|afara
2026-03-28 23:30:00|01:30:00|in
2026-03-29 00:59:59|02:59:59|in
2026-03-29 01:00:00|04:00:00|in
2026-03-29 12:59:59|15:59:59|afara
2026-03-29 13:00:00|16:00:00|in
2026-10-25 00:59:59|03:59:59|in
2026-10-25 01:00:00|03:00:00|in
2026-10-25 13:59:59|15:59:59|afara
2026-10-25 14:00:00|16:00:00|in
2026-11-22 12:00:00|14:00:00|afara
2027-03-28 00:59:59|02:59:59|in
2027-03-28 01:00:00|04:00:00|in
2027-03-28 12:59:59|15:59:59|afara
2027-03-28 13:00:00|16:00:00|in
2027-10-31 00:59:59|03:59:59|in
2027-10-31 01:00:00|03:00:00|in
2027-10-31 13:59:59|15:59:59|afara
2027-10-31 14:00:00|16:00:00|in
2025-12-31 22:00:00|00:00:00|in'

# verifica <biblioteca> — toate verificarile; iese cu 1 la prima abatere (mesajul pe stderr). Ruleaza intr-un subshell (sursa separata).
verifica() (
  . "$1"
  [ "$AG_PLAFON_MS" = 5000 ] || { echo "AG_PLAFON_MS = $AG_PLAFON_MS, asteptat 5000" >&2; exit 1; }
  [ "$AG_PLAFON_EXTINS_MS" = 15000 ] || { echo "AG_PLAFON_EXTINS_MS = $AG_PLAFON_EXTINS_MS, asteptat 15000" >&2; exit 1; }
  # (constantele ferestrei se compara DUPA probele semantice - momente fixe, granite -, ca mutantii pe ora sa fie prinsi de verdict, nu de text)
  # ag_plafon_ok
  ag_plafon_ok "" >/dev/null 2>&1 || { echo "ag_plafon_ok '' trebuie acceptat" >&2; exit 1; }
  ag_plafon_ok 5000 >/dev/null 2>&1 || { echo "ag_plafon_ok 5000 trebuie acceptat" >&2; exit 1; }
  rc=0; m="$(ag_plafon_ok 15000 2>&1)" || rc=$?
  [ "$rc" = 2 ] && [[ "$m" == *'cere optiunea explicita --plafon-extins'* ]] || { echo "ag_plafon_ok 15000 fara extins: cod $rc, '$m' (asteptat 2 + indicatia optiunii)" >&2; exit 1; }
  ag_plafon_ok 15000 extins >/dev/null 2>&1 || { echo "ag_plafon_ok 15000 extins trebuie acceptat" >&2; exit 1; }
  for v in "" 5000 14999 15001 2000; do
    ! ag_plafon_ok "$v" extins >/dev/null 2>&1 || { echo "ag_plafon_ok '$v' extins trebuie refuzat" >&2; exit 1; }
  done
  rc=0; m="$(ag_plafon_ok 5000 extins 2>&1)" || rc=$?
  [ "$rc" = 2 ] && [[ "$m" == *'--plafon-extins cere --plafon-tranzactie-ms 15000'* ]] || { echo "ag_plafon_ok 5000 extins: cod $rc, '$m'" >&2; exit 1; }
  # momentele fixe
  while IFS='|' read -r utc ora fer; do
    e="$(date -u -d "$utc" +%s)"
    h="$(ag_ora_bucuresti "$e")" || { echo "ag_ora_bucuresti @$e ($utc UTC) a esuat" >&2; exit 1; }
    [ "$h" = "$ora" ] || { echo "$utc UTC: ora Europe/Bucharest $h, asteptat $ora" >&2; exit 1; }
    if ag_fereastra_in "$h"; then f=in; else f=afara; fi
    [ "$f" = "$fer" ] || { echo "$utc UTC ($h): $f, asteptat $fer" >&2; exit 1; }
  done <<<"$MOMENTE"
  # granitele ferestrei direct pe ora
  for p in 15:59:59:afara 16:00:00:in 16:00:01:in 20:59:59:in 21:00:00:in 23:59:59:in 00:00:00:in 05:59:59:in 06:00:00:afara 12:00:00:afara; do
    h="${p%:*}"; fer="${p##*:}"
    if ag_fereastra_in "$h"; then f=in; else f=afara; fi
    [ "$f" = "$fer" ] || { echo "ag_fereastra_in $h: $f, asteptat $fer" >&2; exit 1; }
  done
  for h in "" 7:00:00 "16:00" 24:00:00 "16:00:00 " abc; do
    rc=0; ag_fereastra_in "$h" || rc=$?
    [ "$rc" = 2 ] || { echo "ag_fereastra_in '$h': cod $rc, asteptat 2 (forma invalida)" >&2; exit 1; }
  done
  ! ag_ora_bucuresti abc >/dev/null 2>&1 || { echo "ag_ora_bucuresti abc trebuie refuzat" >&2; exit 1; }
  # constantele ferestrei (dupa probele semantice de mai sus)
  [ "$AG_FEREASTRA_DE" = 16:00:00 ] && [ "$AG_FEREASTRA_PANA" = 06:00:00 ] && [ "$AG_FEREASTRA_FUS" = Europe/Bucharest ] \
    || { echo "fereastra $AG_FEREASTRA_DE-$AG_FEREASTRA_PANA $AG_FEREASTRA_FUS, asteptat 16:00:00-06:00:00 Europe/Bucharest" >&2; exit 1; }
  # „acum”: ag_fereastra_ok = acelasi verdict
  h="$(ag_ora_bucuresti)"; rc=0; m="$(ag_fereastra_ok 2>&1)" || rc=$?
  if ag_fereastra_in "$h"; then
    [ "$rc" = 0 ] && [[ "$m" == *"plafon EXTINS 15000 ms"* ]] || { echo "ag_fereastra_ok la $h (in fereastra): cod $rc, '$m'" >&2; exit 1; }
  else
    [ "$rc" = 2 ] && [[ "$m" == *"PLAFON_EXTINS_FEREASTRA: ora Europe/Bucharest e "* ]] || { echo "ag_fereastra_ok la $h (afara): cod $rc, '$m'" >&2; exit 1; }
  fi
  # textul serverului
  s="$(ag_fereastra_sql 20990101a_proba)" || { echo "ag_fereastra_sql a esuat" >&2; exit 1; }
  for x in "AT TIME ZONE '$AG_FEREASTRA_FUS'" "OPERATOR(pg_catalog.>=) '$AG_FEREASTRA_DE'::pg_catalog.time OR v_ora OPERATOR(pg_catalog.<) '$AG_FEREASTRA_PANA'::pg_catalog.time" \
           "PLAFON_EXTINS_FEREASTRA" "plafonul extins ($AG_PLAFON_EXTINS_MS ms)" "pg_catalog.transaction_timestamp()" 'DO $plafon_fereastra$' "Livrare 20990101a_proba:"; do
    [[ "$s" == *"$x"* ]] || { echo "ag_fereastra_sql: lipseste $x" >&2; exit 1; }
  done
  [[ "$s" == *"AT TIME ZONE 'Europe/Bucharest'"* ]] || { echo "ag_fereastra_sql: fusul nu e Europe/Bucharest" >&2; exit 1; }
  ! printf '%s' "$s" | grep -q '\\' || { echo "ag_fereastra_sql: backslash" >&2; exit 1; }
  ! LC_ALL=C printf '%s' "$s" | grep -q '[^ -~]' || { echo "ag_fereastra_sql: caractere non-ASCII" >&2; exit 1; }
  ! ag_fereastra_sql 'rau;nume' >/dev/null 2>&1 || { echo "ag_fereastra_sql cu nume invalid trebuie refuzat" >&2; exit 1; }
  # runda 19 (verdictul Jakarinos pe PR #1169, r2): ag_plafon_garda <plafon> <extins> <conectat> - garda UNICA a runnerului si a generatorului.
  # Ceas fals IN PROCES (ultimul pas: o functie `date` care inlocuieste doar momentul curent, `date -u +%s`); 12:00 / 23:00 Europe/Bucharest.
  ZI_E="$(date -u -d '2026-11-23 10:00:00' +%s)"; NOAPTE_E="$(date -u -d '2026-11-23 21:00:00' +%s)"
  date() { if [ "$#" = 2 ] && [ "$1" = -u ] && [ "$2" = +%s ]; then printf '%s\n' "$FALS_ACUM"; else command date "$@"; fi; }
  while IFS='|' read -r pl ex co acum cod frag; do
    case "$acum" in zi) FALS_ACUM="$ZI_E" ;; noapte) FALS_ACUM="$NOAPTE_E" ;; esac
    rc=0; m="$(ag_plafon_garda "$pl" "$ex" "$co" 2>&1)" || rc=$?
    if [ -z "$frag" ]; then ok=0; [ -z "$m" ] || ok=1; else ok=0; [[ "$m" == *"$frag"* ]] || ok=1; fi
    [ "$rc" = "$cod" ] && [ "$ok" = 0 ] || { echo "ag_plafon_garda '$pl' '$ex' '$co' la $acum: cod $rc, '$m' (asteptat $cod, '${frag:-gol}')" >&2; exit 1; }
  done <<'CAZURI'
5000|0|1|zi|0|
|0|1|zi|0|
5000|0|0|zi|0|
15000|1|0|zi|0|
15000|1|1|noapte|0|plafon EXTINS 15000 ms; ora Europe/Bucharest 23:00:00 in fereastra
15000|1|1|zi|2|PLAFON_EXTINS_FEREASTRA: ora Europe/Bucharest e 12:00:00
15000|0|1|noapte|2|cere optiunea explicita --plafon-extins
5000|1|0|noapte|2|--plafon-extins cere --plafon-tranzactie-ms 15000
15000|1||noapte|2|argumente invalide
15000|da|1|noapte|2|argumente invalide
15000||1|noapte|2|argumente invalide
15000|1|2|zi|2|argumente invalide
CAZURI
  # runda 20: al patrulea argument (referinta acordului owner-ului); separatorul „|” nu apare in referinte
  [ "$AG_ZI_TRANZACTIE_VECHE_S" = 5 ] && [ "$AG_ZI_TRANZACTIE_VECHE_MAX_S" = 30 ] || { echo "AG_ZI_TRANZACTIE_VECHE_S / MAX = $AG_ZI_TRANZACTIE_VECHE_S / $AG_ZI_TRANZACTIE_VECHE_MAX_S, asteptat 5 / 30" >&2; exit 1; }
  while IFS='|' read -r pl ex co ac acum cod frag; do
    case "$acum" in zi) FALS_ACUM="$ZI_E" ;; noapte) FALS_ACUM="$NOAPTE_E" ;; esac
    rc=0; m="$(ag_plafon_garda "$pl" "$ex" "$co" "$ac" 2>&1)" || rc=$?
    if [ -z "$frag" ]; then ok=0; [ -z "$m" ] || ok=1; else ok=0; [[ "$m" == *"$frag"* ]] || ok=1; fi
    [ "$rc" = "$cod" ] && [ "$ok" = 0 ] || { echo "ag_plafon_garda '$pl' '$ex' '$co' '$ac' la $acum: cod $rc, '$m' (asteptat $cod, '${frag:-gol}')" >&2; exit 1; }
  done <<'CAZURI'
15000|1|1|01.12.2026 Razvan (chat)|zi|0|plafon EXTINS 15000 ms ZIUA, cu acordul owner-ului (01.12.2026 Razvan (chat)): fereastra 16:00:00-06:00:00 nu se verifica
15000|1|1|2026-12-01 Razvan, chat|noapte|0|ZIUA, cu acordul owner-ului
15000|1|0|01.12.2026 Razvan|zi|0|
15000|1|1||zi|2|PLAFON_EXTINS_FEREASTRA: ora Europe/Bucharest e 12:00:00
5000|0|1|01.12.2026 Razvan|zi|2|DOAR cu --plafon-extins
|0|1|01.12.2026 Razvan|zi|2|DOAR cu --plafon-extins
5000|1|1|01.12.2026 Razvan|zi|2|--plafon-extins cere --plafon-tranzactie-ms 15000
15000|1|1|Razvan|zi|2|8..120 de caractere
15000|1|1|01.12.2026|zi|2|CINE l-a dat
15000|1|1|1.12.2026 Razvan|zi|2|data acordului
15000|1|1|01.12.2026 Razvan 'da'|zi|2|8..120 de caractere
15000|1|1|01.12.2026 Razvan $x|zi|2|8..120 de caractere
CAZURI
  unset -f date
  # ag_zi_acord_ok direct: forme la limita
  ag_zi_acord_ok "01.12.2026 R" >/dev/null 2>&1 || { echo "ag_zi_acord_ok: 12 caractere cu data si litera trebuie acceptat" >&2; exit 1; }
  ag_zi_acord_ok "$(printf 'a%.0s' {1..109}) 01.12.2026" >/dev/null 2>&1 || { echo "ag_zi_acord_ok: 120 caractere trebuie acceptat" >&2; exit 1; }
  for r in "$(printf 'a%.0s' {1..110}) 01.12.2026" '01.12.2026 "Razvan"' '01.12.2026 Razvan\x' '01.12.2026 Răzvan' "" "2026-12-1 Razvan"; do
    rc=0; ag_zi_acord_ok "$r" >/dev/null 2>&1 || rc=$?
    [ "$rc" = 2 ] || { echo "ag_zi_acord_ok '$r': cod $rc, asteptat 2" >&2; exit 1; }
  done
  # ag_zi_vechi_ok
  for v in "" 1 5 30; do ag_zi_vechi_ok "$v" >/dev/null 2>&1 || { echo "ag_zi_vechi_ok '$v' trebuie acceptat" >&2; exit 1; }; done
  for v in 0 31 99 05 abc 5s -1; do rc=0; ag_zi_vechi_ok "$v" >/dev/null 2>&1 || rc=$?; [ "$rc" = 2 ] || { echo "ag_zi_vechi_ok '$v': cod $rc, asteptat 2" >&2; exit 1; }; done
  # ag_zi_relatii: artefact-fixture + manifest + explicite (dosar propriu)
  Z="$(mktemp -d)"
  printf -- '-- antet\nDO $p$ BEGIN\n  LOCK TABLE public.zi_b IN ACCESS EXCLUSIVE MODE NOWAIT;\n      LOCK TABLE ONLY public.zi_a IN SHARE ROW EXCLUSIVE MODE NOWAIT;\n\tLOCK TABLE storage.objects IN SHARE UPDATE EXCLUSIVE MODE NOWAIT;\n  LOCK TABLE public.zi_b IN ACCESS EXCLUSIVE MODE NOWAIT;\n  PERFORM 1;\nEND $p$;\n' >"$Z/m.sql"
  printf '# manifest\nrelatie\trelatie public.zi_c\tcreat\t%s\ncoloana\tcoloana public.zi_d.id\tcreat\t%s\nconstrangere\tconstrangere tabel public.zi_e.zi_e_ck\tcreat\t%s\nconstrangere\tconstrangere domeniu public.dom_x.ck\tcreat\t%s\ntrigger\ttrigger public.zi_f intern - pg_catalog."RI_FKey_check_ins"() 5\tcreat\t%s\nregula\tregula public.v_g._RETURN\tschimbat\t%s\npolitica\tpolitica public.zi_h.pol\tcreat\t%s\nfunctie\tfunctie public.fn_x(bigint)\tschimbat\t%s\ntip\ttip public.t_x\tcreat\t%s\n' \
    "$(printf a%.0s {1..32})" "$(printf b%.0s {1..32})" "$(printf c%.0s {1..32})" "$(printf d%.0s {1..32})" "$(printf e%.0s {1..32})" "$(printf f%.0s {1..32})" "$(printf 1%.0s {1..32})" "$(printf 2%.0s {1..32})" "$(printf 3%.0s {1..32})" >"$Z/m.tsv"
  r="$(ag_zi_relatii "$Z/m.sql" "$Z/m.tsv" "public.zi_x,public.zi_a" 2>&1)" || { echo "ag_zi_relatii pe fixture a esuat: $r" >&2; exit 1; }
  [ "$r" = $'public.v_g\npublic.zi_a\npublic.zi_b\npublic.zi_c\npublic.zi_d\npublic.zi_e\npublic.zi_f\npublic.zi_h\npublic.zi_x\nstorage.objects' ] \
    || { echo "ag_zi_relatii: setul reunit difera: $(printf '%s' "$r" | tr '\n' ' ')" >&2; exit 1; }   # fara dom_x (domeniu), fn_x, t_x; zi_b o data
  r="$(ag_zi_relatii "$Z/m.sql" - 2>&1)" && [ "$r" = $'public.zi_a\npublic.zi_b\nstorage.objects' ] || { echo "ag_zi_relatii doar din artefact: $r" >&2; exit 1; }
  r="$(ag_zi_relatii "$Z/m.sql" "" "" 2>&1)" && [ "$r" = $'public.zi_a\npublic.zi_b\nstorage.objects' ] || { echo "ag_zi_relatii cu manifest gol ca argument: $r" >&2; exit 1; }
  # r2 (Jakarinos r1 P1-1): orice forma a cuvantului LOCK in textul activ, alta decat cea acceptata, e refuzata - si cand e ascunsa dupa un literal
  # care contine -- sau /*, intr-un E'...' cu \', dupa un corp $d$ cu apostrof, pe doua linii, cu litere mici, fara TABLE, dupa BEGIN
  for l in 'LOCK TABLE public.a IN ACCESS EXCLUSIVE MODE;' 'LOCK TABLE a IN ACCESS EXCLUSIVE MODE NOWAIT;' 'LOCK TABLE public."A" IN ACCESS EXCLUSIVE MODE NOWAIT;' \
           'LOCK TABLE public.a;' 'lock table public.b in access exclusive mode nowait;' 'BEGIN LOCK TABLE public.b IN SHARE MODE NOWAIT;' 'LOCK public.b IN SHARE MODE NOWAIT;' \
           "SELECT 'a--b'; LOCK public.b IN SHARE MODE NOWAIT;" "SELECT '/*'; LOCK public.b IN SHARE MODE NOWAIT;" "SELECT E'it\\'s'; lock public.b IN SHARE MODE NOWAIT;" \
           'LOCK TABLE public.a IN SHARE MODE NOWAIT; SELECT 1;' $'LOCK\n  TABLE public.b IN SHARE MODE NOWAIT;' \
           $'PERFORM $d$it\'s$d$;\n  LOCK public.b IN SHARE MODE NOWAIT;\n  PERFORM 1; -- it\'s'; do
    # (si o linie valida, ca refuzul sa vina din forma nerecunoscuta, nu din setul gol)
    printf 'DO $p$ BEGIN\n  LOCK TABLE public.ok_t IN ACCESS SHARE MODE NOWAIT;\n  %s\nEND $p$;\n' "$l" >"$Z/rau.sql"
    rc=0; m="$(ag_zi_relatii "$Z/rau.sql" - 2>&1)" || rc=$?
    [ "$rc" = 3 ] && [[ "$m" == *"forma nerecunoscuta"* ]] && [[ "$m" != *"setul de verificat e gol"* ]] || { echo "ag_zi_relatii pe '$l': cod $rc '$m' (asteptat 3, forma nerecunoscuta)" >&2; exit 1; }
  done
  # SQL dinamic cu LOCK intr-un literal => refuz (relatia nu se vede in text)
  for l in "EXECUTE 'LOCK TABLE public.b IN SHARE MODE';" "EXECUTE format('LOCK %I IN SHARE MODE', v_t);" "EXECUTE 'LOCK ' || v_t || ' IN SHARE MODE';" \
           "EXECUTE 'lock only public.b';" "EXECUTE \$q\$LOCK TABLE \$q\$ || v_t;"; do
    printf 'DO $p$ BEGIN\n  LOCK TABLE public.ok_t IN ACCESS SHARE MODE NOWAIT;\n  %s\nEND $p$;\n' "$l" >"$Z/rau.sql"
    rc=0; m="$(ag_zi_relatii "$Z/rau.sql" - 2>&1)" || rc=$?
    [ "$rc" = 3 ] && { [[ "$m" == *"SQL dinamic"* ]] || [[ "$m" == *"forma nerecunoscuta"* ]]; } || { echo "ag_zi_relatii pe SQL dinamic '$l': cod $rc '$m' (asteptat 3)" >&2; exit 1; }
  done
  for l in "EXECUTE 'LOCK TABLE public.b IN SHARE MODE';" "EXECUTE format('LOCK %I IN SHARE MODE', v_t);" "EXECUTE 'LOCK ' || v_t || ' IN SHARE MODE';"; do
    printf 'LOCK TABLE public.ok_t IN ACCESS SHARE MODE NOWAIT;\nDO $p$ BEGIN %s END $p$;\n' "$l" >"$Z/rau.sql"
    rc=0; m="$(ag_zi_relatii "$Z/rau.sql" - 2>&1)" || rc=$?
    [ "$rc" = 3 ] && [[ "$m" == *"SQL dinamic"* ]] || { echo "ag_zi_relatii pe SQL dinamic '$l': cod $rc '$m' (asteptat 3, SQL dinamic)" >&2; exit 1; }
  done
  # r3 (Jakarinos r2 P1-2): SQL complet in literal, cu comentarii intre cuvinte sau cu escape-uri care nu se decodeaza => refuz
  for l in "DO 'BEGIN LOCK/**/TABLE public.b IN SHARE MODE NOWAIT; END';" "EXECUTE 'LOCK/* x */TABLE public.b IN SHARE MODE';" \
           $'EXECUTE \'LOCK -- x\n  TABLE public.b IN SHARE MODE\';' "EXECUTE E'\\114OCK TABLE public.b IN SHARE MODE';" \
           "EXECUTE E'LOCK\\x20TABLE public.b';" "EXECUTE U&'\\004COCK TABLE public.b IN SHARE MODE';"; do
    printf 'LOCK TABLE public.ok_t IN ACCESS SHARE MODE NOWAIT;\nDO $p$ BEGIN %s END $p$;\n' "$l" >"$Z/rau.sql"
    rc=0; m="$(ag_zi_relatii "$Z/rau.sql" - 2>&1)" || rc=$?
    [ "$rc" = 3 ] && [[ "$m" == *"SQL dinamic"* ]] || { echo "ag_zi_relatii pe literal '$l': cod $rc '$m' (asteptat 3, SQL dinamic)" >&2; exit 1; }
  done
  # r4 (Jakarinos r3): escape nenumeric in E-literal, continuarea literalelor (si in interior), /* */ in mesajele unui corp-literal => refuz
  for l in "DO E'BEGIN LO\\CK TABLE public.b IN SHARE MODE NOWAIT; END;';" "DO E'BEGIN LOCK\\tTABLE public.b IN SHARE MODE NOWAIT; END;';" \
           $'DO \'BEGIN LO\'\n\'CK TABLE public.b IN SHARE MODE NOWAIT; END;\';' $'DO \'BEGIN LO\' -- x\n  \'CK TABLE public.b IN SHARE MODE NOWAIT; END;\';' \
           $'DO \'BEGIN\n  RAISE NOTICE \'\'/*\'\';\n  LOCK TABLE public.b IN SHARE MODE NOWAIT;\n  RAISE NOTICE \'\'*/\'\';\nEND;\';' \
           $'DO \'BEGIN EXECUTE \'\'LO\'\'\n\'\'CK TABLE public.b\'\'; END\';' "DO 'BEGIN EXECUTE E''LO\\CK TABLE public.b''; END';" \
           "DO 'BEGIN EXECUTE ''LOCK \"b\" IN SHARE MODE''; END';" "DO 'BEGIN EXECUTE ''LOCK țeavă IN SHARE MODE''; END';" \
           "DO 'BEGIN EXECUTE ''LOCK b''; END';" "DO 'BEGIN EXECUTE ''LOCK b, c''; END';" "DO 'BEGIN EXECUTE ''lock b nowait''; END';"; do
    printf 'LOCK TABLE public.ok_t IN ACCESS SHARE MODE NOWAIT;\n%s\n' "$l" >"$Z/rau.sql"
    rc=0; m="$(ag_zi_relatii "$Z/rau.sql" - 2>&1)" || rc=$?
    [ "$rc" = 3 ] && [[ "$m" == *"SQL dinamic"* ]] || { echo "ag_zi_relatii pe literal r4 '$l': cod $rc '$m' (asteptat 3, SQL dinamic)" >&2; exit 1; }
  done
  # r5 (Jakarinos r4): U&'...' UESCAPE, U&"..." in SQL interior, eticheta dolar non-ASCII => refuz (oricare din cele doua mesaje)
  for l in $'DO U&\'BEGIN !004COCK TABLE public.b IN SHARE MODE NOWAIT; END;\'\n   UESCAPE \'!\';' \
           $'DO \'BEGIN\n  EXECUTE \'\'LOCK U&"public".b IN SHARE MODE NOWAIT\'\';\nEND;\';' \
           $'DO $f$ BEGIN\n  EXECUTE $ț$LOCK TABLE public.b IN SHARE MODE NOWAIT$ț$;\nEND $f$;' \
           $'SELECT U&"lock" FROM public.t;'; do
    printf 'LOCK TABLE public.ok_t IN ACCESS SHARE MODE NOWAIT;\n%s\n' "$l" >"$Z/rau.sql"
    rc=0; m="$(ag_zi_relatii "$Z/rau.sql" - 2>&1)" || rc=$?
    [ "$rc" = 3 ] && { [[ "$m" == *"SQL dinamic"* ]] || [[ "$m" == *"forma nerecunoscuta"* ]]; } || { echo "ag_zi_relatii pe forma r5 '$l': cod $rc '$m' (asteptat 3)" >&2; exit 1; }
  done
  # r6 (Jakarinos r5): continuarea peste form feed / vertical tab (octetii 0x0C / 0x0B) => segmentele reunite => refuz
  for sep in $'\f' $'\v' $' \f\v\t '; do
    printf 'LOCK TABLE public.ok_t IN ACCESS SHARE MODE NOWAIT;\nDO %sBEGIN LO%s\n%s%sCK TABLE public.b IN SHARE MODE NOWAIT; END;%s;\n' "'" "'" "$sep" "'" "'" >"$Z/rau.sql"
    rc=0; m="$(ag_zi_relatii "$Z/rau.sql" - 2>&1)" || rc=$?
    [ "$rc" = 3 ] && [[ "$m" == *"SQL dinamic"* ]] || { echo "ag_zi_relatii pe continuare cu separator $(printf '%s' "$sep" | od -An -tx1): cod $rc '$m' (asteptat 3, SQL dinamic)" >&2; exit 1; }
  done
  # acceptate in r4: mesaje cu lock-ul / apostrof dublat / ghilimele neinchise, format cu %L, VALUES pe doua linii
  printf '%s\n' "RAISE EXCEPTION 'lock-ul nu s-a luat pe %', x;" "RAISE EXCEPTION 'nu s''a putut: valoarea \"x', x;" \
    "RAISE NOTICE '20990101a: lock la % ms de la BEGIN', 5;" "RAISE NOTICE 'lock pe tabel';" \
    "COMMENT ON TABLE public.t IS 'Lock pe proiect (RD003 daca se schimba sub lock), '" "  'recitire sub lock (FOR SHARE).';" \
    "DO \$f\$ BEGIN EXECUTE format('SELECT %L', 'lock-ul'); END \$f\$;" "INSERT INTO public.t VALUES ('a'," "  'b');" \
    "LOCK TABLE public.ok_t IN ACCESS SHARE MODE NOWAIT;" >"$Z/bun4.sql"
  r="$(ag_zi_relatii "$Z/bun4.sql" - 2>&1)" && [ "$r" = public.ok_t ] || { echo "ag_zi_relatii pe formele acceptate r4: $r" >&2; exit 1; }
  # r3 (Jakarinos r2 P1-1): CR izolat (PostgreSQL inchide comentariul -- si la CR) => refuz
  printf 'LOCK TABLE public.ok_t IN ACCESS SHARE MODE NOWAIT;\n-- comentariu\rLOCK TABLE public.b IN SHARE MODE NOWAIT;\n' >"$Z/rau.sql"
  rc=0; m="$(ag_zi_relatii "$Z/rau.sql" - 2>&1)" || rc=$?
  [ "$rc" = 3 ] && [[ "$m" == *"CR izolat"* ]] || { echo "ag_zi_relatii pe CR izolat: cod $rc '$m' (asteptat 3, CR izolat)" >&2; exit 1; }
  printf 'LOCK TABLE public.ok_t IN ACCESS SHARE MODE NOWAIT;\r\n-- lock-ul\r\nSELECT 1;\r\n' >"$Z/crlf.sql"
  r="$(ag_zi_relatii "$Z/crlf.sql" - 2>&1)" && [ "$r" = public.ok_t ] || { echo "ag_zi_relatii pe CRLF (permis): $r" >&2; exit 1; }
  # fisier terminat in interiorul unui comentariu / literal / corp / identificator => refuz (lexarea nesigura)
  for l in '/* neinchis' 'DO $x$ BEGIN' "SELECT 'neinchis" 'SELECT "neinchis'; do
    printf 'LOCK TABLE public.ok_t IN ACCESS SHARE MODE NOWAIT;\n%s\n' "$l" >"$Z/rau.sql"
    rc=0; m="$(ag_zi_relatii "$Z/rau.sql" - 2>&1)" || rc=$?
    [ "$rc" = 3 ] && [[ "$m" == *"se termina in interiorul"* ]] || { echo "ag_zi_relatii pe final neinchis '$l': cod $rc '$m' (asteptat 3)" >&2; exit 1; }
  done
  # acceptate (fara refuz in plus): cuvantul in comentarii / mesaje / identificatori, lista cu virgula si ONLY, comentariul dupa (scos de lexer)
  cat >"$Z/bun.sql" <<'SQLBUN'
-- lock-ul se ia mai jos; LOCK TABLE public.nu_conteaza IN SHARE MODE;
/* LOCK TABLE public.nici_asta
   /* imbricat: lock */ tot comentariu LOCK */
SET lock_timeout = '1s';
DO $p$ BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(1);   -- lock consultativ
  RAISE NOTICE 'lock-ul pe % s-a luat', 'x';
  PERFORM 1 AS "lock";
  LOCK TABLE public.zi_m1, ONLY public.zi_m2 IN ACCESS EXCLUSIVE MODE NOWAIT;   -- r4: lock pe doua tabele
	LOCK TABLE ONLY storage.zi_m3 IN SHARE MODE NOWAIT ;
END $p$;
SELECT E'it\'s lock-ul', 'a''b', E'linia\n', 'fara U-amp', 'a /* lock */ b';
SQLBUN
  r="$(ag_zi_relatii "$Z/bun.sql" - 2>&1)" && [ "$r" = $'public.zi_m1\npublic.zi_m2\nstorage.zi_m3' ] || { echo "ag_zi_relatii pe formele acceptate: $r" >&2; exit 1; }
  printf 'relatie\trelatie public."Odd Name"\tcreat\t%s\n' "$(printf a%.0s {1..32})" >"$Z/citat.tsv"
  rc=0; m="$(ag_zi_relatii "$Z/m.sql" "$Z/citat.tsv" 2>&1)" || rc=$?
  [ "$rc" = 3 ] && [[ "$m" == *"identificator nerecunoscut"* ]] || { echo "ag_zi_relatii pe eticheta citata: cod $rc '$m'" >&2; exit 1; }
  printf 'DO $p$ BEGIN PERFORM 1; END $p$;\n' >"$Z/gol.sql"
  rc=0; m="$(ag_zi_relatii "$Z/gol.sql" - 2>&1)" || rc=$?
  [ "$rc" = 3 ] && [[ "$m" == *"setul de verificat e gol"* ]] || { echo "ag_zi_relatii pe set gol: cod $rc '$m'" >&2; exit 1; }
  r="$(ag_zi_relatii "$Z/gol.sql" - public.zi_q 2>&1)" && [ "$r" = public.zi_q ] || { echo "ag_zi_relatii doar explicit: $r" >&2; exit 1; }
  for e in "public.A" "zi_q" "public.zi q" "public.zi_q;drop" "public.zi_q,"; do
    rc=0; ag_zi_relatii "$Z/gol.sql" - "$e" >/dev/null 2>&1 || rc=$?
    [ "$rc" = 3 ] || { echo "ag_zi_relatii explicit '$e': cod $rc, asteptat 3" >&2; exit 1; }
  done
  rc=0; ag_zi_relatii "$Z/lipsa.sql" - >/dev/null 2>&1 || rc=$?; [ "$rc" = 3 ] || { echo "ag_zi_relatii pe artefact lipsa: cod $rc" >&2; exit 1; }
  # ag_zi_sql: textul serverului
  s="$(printf 'public.zi_a\nstorage.objects\n' | ag_zi_sql 20990101a_proba '01.12.2026 Razvan (chat)' 7)" || { echo "ag_zi_sql a esuat" >&2; exit 1; }
  for x in "DO \$zi_cu_acord\$" "v_ref pg_catalog.text := '01.12.2026 Razvan (chat)';" "v_sec pg_catalog.int4 := 7;" "ARRAY['public.zi_a', 'storage.objects']::pg_catalog.text[]" \
           "ZI_FARA_DREPT_STATS" "ZI_SESIUNI_ACTIVE" "ZI_TRANZACTII_VECHI" "FROM pg_catalog.pg_locks l" "FROM pg_catalog.pg_stat_activity a" \
           "l.pid IS DISTINCT FROM pg_catalog.pg_backend_pid()" "a.backend_type OPERATOR(pg_catalog.=) 'client backend'" \
           "ARRAY['pg_catalog', 'information_schema']" "RAISE NOTICE 'ZI_CU_ACORD % | ora serverului in $AG_FEREASTRA_FUS % | verificare: ok" "Livrare 20990101a_proba:"; do
    [[ "$s" == *"$x"* ]] || { echo "ag_zi_sql: lipseste $x" >&2; exit 1; }
  done
  ! printf '%s' "$s" | grep -q '\\' || { echo "ag_zi_sql: backslash" >&2; exit 1; }
  ! LC_ALL=C printf '%s' "$s" | grep -q '[^ -~]' || { echo "ag_zi_sql: caractere non-ASCII" >&2; exit 1; }
  [ "$(printf '%s' "$s" | grep -c 'pg_catalog.pg_locks')" = 3 ] && [ "$(printf '%s' "$s" | grep -c 'pg_catalog.pg_stat_activity')" = 1 ] \
    || { echo "ag_zi_sql: pg_locks trebuie sa apara de 3 ori (r2: setul + profilul cititorului de cataloage), pg_stat_activity o data (inlocuirea din proba PGlite)" >&2; exit 1; }
  [[ "$s" == *"FROM pg_catalog.pg_inherits i WHERE i.inhparent OPERATOR(pg_catalog.=) d.oid"* ]] || { echo "ag_zi_sql: descendentii (pg_inherits) lipsesc" >&2; exit 1; }
  [[ "$s" == *"WHERE r.ev_class OPERATOR(pg_catalog.=) d.oid AND dep.classid OPERATOR(pg_catalog.=) 'pg_catalog.pg_rewrite'::pg_catalog.regclass"* ]] || { echo "ag_zi_sql: sursele vederilor (pg_rewrite / pg_depend) lipsesc" >&2; exit 1; }
  ! printf 'public.zi_a\n' | ag_zi_sql 20990101a_proba 'Razvan' 5 >/dev/null 2>&1 || { echo "ag_zi_sql cu referinta invalida trebuie refuzat" >&2; exit 1; }
  ! printf 'public.zi_a\n' | ag_zi_sql 20990101a_proba '01.12.2026 Razvan' 31 >/dev/null 2>&1 || { echo "ag_zi_sql cu pragul 31 trebuie refuzat" >&2; exit 1; }
  ! printf 'public.Zi\n' | ag_zi_sql 20990101a_proba '01.12.2026 Razvan' 5 >/dev/null 2>&1 || { echo "ag_zi_sql cu relatie invalida trebuie refuzat" >&2; exit 1; }
  ! printf '' | ag_zi_sql 20990101a_proba '01.12.2026 Razvan' 5 >/dev/null 2>&1 || { echo "ag_zi_sql fara relatii trebuie refuzat" >&2; exit 1; }
  rm -rf "$Z"
)

verifica "$LIB" || fail 'biblioteca reala nu trece verificarile'
echo "PLX_LIB: constante (5000 / 15000, 16:00:00-06:00:00 Europe/Bucharest), ag_plafon_ok, $(grep -c . <<<"$MOMENTE") momente fixe (iarna / vara / trecerile 2026 + 2027), granitele ferestrei, acum ($(bash -c '. "$1"; ag_ora_bucuresti' _ "$LIB")), textul serverului; runda 20: garda cu acordul de zi (12 cazuri), ag_zi_acord_ok, ag_zi_vechi_ok, ag_zi_relatii (artefact + manifest + explicite; r2: lexer SQL - 13 forme LOCK refuzate, 8 SQL dinamic, 4 finaluri neinchise; r3: 6 literale cu comentarii / escape-uri, CR izolat refuzat, CRLF permis; formele acceptate cu lista / ONLY / comentarii; eticheta citata, set gol), ag_zi_sql"

# mutantii: pe o copie, fiecare inlocuire exact o data (separatorul campurilor e „~”: textele contin „|” si „||”)
n=0
# al 4-lea camp (optional) = motivul ASTEPTAT al esecului mutantului (fragment din ultima linie a jurnalului): mutantul trebuie prins de ACEA verificare
while IFS='~' read -r et din in_ ast; do
  n=$((n + 1)); M="$TMP/m$n.sh"
  [ "$(grep -cF -- "$din" "$LIB")" = 1 ] || fail "mutantul $n ($et): textul '$din' nu apare exact o data in biblioteca (proba nefunctionala)"
  python3 - "$LIB" "$M" "$din" "$in_" <<'PY'
import sys
lib, out, din, in_ = sys.argv[1:5]
t = open(lib, encoding="utf-8").read()
assert t.count(din) == 1
open(out, "w", encoding="utf-8", newline="\n").write(t.replace(din, in_))
PY
  cmp -s "$LIB" "$M" && fail "mutantul $n ($et) nu s-a aplicat"
  if verifica "$M" >"$TMP/m$n.log" 2>&1; then cat "$TMP/m$n.log"; fail "mutantul $n ($et) NU e prins"; fi
  [ -z "$ast" ] || [[ "$(tail -n 1 "$TMP/m$n.log")" == *"$ast"* ]] || { cat "$TMP/m$n.log"; fail "mutantul $n ($et) e prins de alta verificare decat cea asteptata ('$ast')"; }
  echo "  mutant $n prins: $et -> $(tail -n 1 "$TMP/m$n.log")"
done <<'EOF'
fara ora de vara~of=2; if [ "$e" -ge "$dst0" ] && [ "$e" -lt "$dst1" ]; then of=3; fi~of=2
fereastra de la 15:00~AG_FEREASTRA_DE=16:00:00~AG_FEREASTRA_DE=15:00:00~2026-01-15 13:59:59 UTC (15:59:59): in, asteptat afara
fereastra de la 16:00:01 (granita 16:00:00 exclusa)~AG_FEREASTRA_DE=16:00:00~AG_FEREASTRA_DE=16:00:01~2026-01-15 14:00:00 UTC (16:00:00): afara, asteptat in
fereastra inapoi de la 21:00~AG_FEREASTRA_DE=16:00:00~AG_FEREASTRA_DE=21:00:00~2026-01-15 14:00:00 UTC (16:00:00): afara, asteptat in
06:00:00 inclus in fereastra~[[ "$1" < "$AG_FEREASTRA_PANA" ]]~{ [[ "$1" < "$AG_FEREASTRA_PANA" ]] || [ "$1" = "$AG_FEREASTRA_PANA" ]; }
extins accepta orice valoare~[ "$1" = "$AG_PLAFON_EXTINS_MS" ] || {~[ -n "$1" ] || {
ultima duminica din martie = mereu 31~lu_m=$((31 - $(date -u -d "$an-03-31" +%u) % 7))~lu_m=31
granita orei de vara cu > in loc de >=~[ "$e" -ge "$dst0" ]~[ "$e" -gt "$dst0" ]
OR -> AND in textul serverului~::pg_catalog.time OR v_ora OPERATOR~::pg_catalog.time AND v_ora OPERATOR
alt fus in textul serverului~(pg_catalog.transaction_timestamp() AT TIME ZONE '$AG_FEREASTRA_FUS')::pg_catalog.time~(pg_catalog.transaction_timestamp() AT TIME ZONE 'Europe/Chisinau')::pg_catalog.time
garda unica fara ora (runda 19)~[ "$2" = 1 ] && [ "$3" = 1 ] || return 0   # M_GARDA_CONECTAT~return 0   # M_GARDA_CONECTAT
garda unica accepta argumente invalide (runda 19)~- refuz" >&2; return 2 ;; esac~- refuz" >&2 ;; esac
garda unica fara verificarea valorii (runda 19)~ag_plafon_ok "$1" $([ "$2" = 0 ] || echo extins) || return 2~true || return 2
acordul de zi acceptat fara --plafon-extins (runda 20)~return 2; }   # M_ZI_FARA_EXTINS~return 0; }   # M_ZI_FARA_EXTINS
referinta acordului fara data (runda 20)~return 2; }   # M_ZI_DATA~return 0; }   # M_ZI_DATA
LOCK TABLE nerecunoscut sarit tacit (runda 20)~return 3   # M_ZI_LOCK_FORMA~continue   # M_ZI_LOCK_FORMA
setul gol acceptat (runda 20)~return 3; }   # M_ZI_GOL~true; }   # M_ZI_GOL
familiile manifestului ignorate (runda 20)~*) continue ;;   # M_ZI_MAN_FAMILII~*) ;;   # M_ZI_MAN_FAMILII
pragul tranzactiilor vechi fara plafon (runda 20)~return 2; }   # M_ZI_VECHI~true; }   # M_ZI_VECHI
lexerul nu mai semnaleaza cuvantul LOCK (r2)~/[^a-z0-9_$]lock[^a-z0-9_$]/) printf~/[^a-z0-9_$]lock[^a-z0-9_$]/ && 0) printf
literalele nu mai sunt lexate (-- / /* din literal ascund LOCK, r2)~if (ch == SQ) {   # M_ZI_LEX_LIT~if (0) {   # M_ZI_LEX_LIT
eticheta de inchidere doar in starea cod (corp $d$ cu apostrof, r2)~if (hit) {~if (hit && st == "c") {
SQL dinamic nesemnalat: lock in textul activ interior ignorat (r4)~return (tolower(act2 " ")~return 0 && (tolower(act2 " ")
literalele interioare nelexate (r4, /* din mesaj ascunde LOCK)~if (ch == SQ) {   # M_ZI_SC_LIT~if (0) {   # M_ZI_SC_LIT
escape-urile numerice din E-literal acceptate (r3)~{ DEC_RAU = 1; return "" }~{ DEC_RAU = 0 }
escape-ul tab nedecodat (r4, LOCK\tTABLE)~(c == "t" || c == "f" ? " "~(c == "f" ? " "
U-amp la nivelul artefactului ignorat (r5)~== DQ)) printf~== DQ) && 0) printf
U-amp in SQL interior ignorat (r5)~== DQ)) return 1~== DQ) && 0) return 1
FF / VT nu continua literalul (r6)~ch == TAB || ch == FF || ch == VT) { act~ch == TAB) { act
etichete dolar doar ASCII (r5)~TAGRE = "^([A-Za-z_" HI "][A-Za-z0-9_" HI "]*)?[$]"~TAGRE = "^([A-Za-z_][A-Za-z0-9_]*)?[$]"
continuarea literalelor nereunita (r4)~if (ch == SQ) { st = "s"; i++;~if (0) { st = "s"; i++;
continuarea literalelor interioare nereunita (r4)~{ i += RLENGTH; continue }~{ k = 1; break }
identificatorul citat interior pierdut (r4, LOCK "b" IN)~st2 = "c"; act2 = act2 " q "~st2 = "c"; act2 = act2 " "
numele non-ASCII nerecunoscut (r4, LOCK teava IN)~[[:space:]]+[a-z_" HI "]~[[:space:]]+[a-z_]
CR izolat nesemnalat (r3)~if (index(line, CR)) printf~if (0) printf
CR izolat semnalat dar acceptat (r3)~return 3 ;;   # M_ZI_CR_REFUZ~;;   # M_ZI_CR_REFUZ
SQL dinamic semnalat dar acceptat (r2)~return 3 ;;   # M_ZI_LIT~;;   # M_ZI_LIT
final neinchis acceptat (r2)~return 3 ;;   # M_ZI_LEX_FINAL~;;   # M_ZI_LEX_FINAL
EOF
echo "PLX_MUTANTI: $n mutanti pe biblioteca, toti prinsi"
echo 'PASS test_livrare_plafon_extins'
