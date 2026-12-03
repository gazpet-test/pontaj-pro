# shellcheck shell=bash
# ============================================================================
# L15 v2 (13.11.2026, docs/LIVRARE_L15_V2.md): pasii AMPRENTA_GLOBALA ai livrarii. Doar functii (nimic nu ruleaza la
# `source`); folosite de scripts/livrare_migrare.sh (doar cu --amprenta-globala + --diferente-globale), de
# scripts/livrare_l15_manifest.sh (generarea manifestului pe clona, ROLLBACK), de scripts/amprenta_globala_citire.sh
# (citirea coordonatorului) si de scripts/portal/dry_prod_e1.sh (proba cu ROLLBACK). Textul SQL vine DOAR din
# scripts/amprenta_globala_v2.sql (blocurile AG_SESIUNE v2 / AG_CATALOG v2, L19) + fragmentele de mai jos.
#
# Pasii generati (fara backslash, ASCII; in forma "un mesaj" intra in mesajul verificat prin current_query()):
#   2_ag_inainte.sql  (dupa 1_pre = lock consultativ + tinta + istoric + marcaj; INAINTEA artefactului)
#     pg_temp.ag_cat_<T>()      functia SQL STABLE cu blocul AG_CATALOG v2 si GUC-urile canonice pe functie (SET ... la
#                               iesire valorile apelantului revin singure: artefactul nu vede nicio schimbare de sesiune);
#     pg_temp.ag_ses_<T>        tabel temporar: profilul sesiunii (AG_SESIUNE v2), citit in contextul livrarii;
#     pg_temp.ag_inainte_<T>()  calculeaza setul O DATA (CREATE TEMP TABLE ... AS: o singura fotografie), il valideaza
#                               (randuri valide, etichete unice) si compara GLOBAL cu valoarea APROBATA; diferit = refuz cu
#                               md5-ul pe familii in mesaj, inaintea artefactului, nimic schimbat.
#   4_ag_dupa.sql     (dupa 3_inreg; inaintea timpului si a garzii finale)
#     pg_temp.ag_dupa_<T>(manifest)  fotografia de dinainte e intacta (GLOBAL ei = aprobat); recalculeaza setul O DATA;
#                               diferenta rand cu rand (FULL JOIN pe familie + eticheta, IS DISTINCT FROM) trebuie sa fie
#                               EXACT manifestul (familie, eticheta, operatie creat / schimbat / sters, amprenta finala);
#                               orice rand in plus / in minus / cu alta amprenta = refuz, nimic comis. Fara wildcard-uri.
#     DROP pe functiile si tabelele temporare ale pasului (nimic ramas in sesiune).
# <T> = 16 hex aleatoare per livrare (artefactul, fixat inainte, nu poate numi obiectele pasului).
# Familia "sesiune" se citeste O DATA (inainte) si se copiaza in setul de dupa: SET LOCAL-urile artefactului dispar la
# COMMIT (nu sunt stare persistenta); ce persista (ALTER ROLE / DATABASE ... SET) e in familiile rol / setare_rol.
# Modul "-" (generatorul de manifest): fara valoare aprobata, pasii TIPARESC (NOTICE) GLOBAL, contextul (server_version_num,
# rolul), diferenta (L15_DIF) si detaliul canonic al fiecarui rand din ea (L15_DET; la "sters" detaliul de dinainte).
# ============================================================================

AG_V2_FISIER="$(dirname "${BASH_SOURCE[0]}")/amprenta_globala_v2.sql"

# Plafonul tranzactiei pentru livrarile cu amprenta globala (decizia proprietarului, 17.11.2026; docs/LIVRARE_L15_V2.md §9):
# O SINGURA definitie, folosita de runner (scripts/livrare_migrare.sh) si de generatorul / proba manifestului
# (scripts/livrare_l15_manifest.sh). Migrarile L15 v2 cer aceeasi valoare in garda lor ('<N>/session' + marcajul), iar
# validatorul (--plafon-tranzactie-ms) refuza orice migrare care cere alta valoare decat cea data runnerului.
# Coborarea dupa masuratoarea pe productie = PR (constanta + gardele migrarilor neaplicate), nu optiune de linie de comanda.
AG_PLAFON_MS=5000
# Plafonul EXTINS (decizia proprietarului, 22.11.2026, varianta A; docs/LIVRARE_L15_V2.md §9 „Plafonul extins”): pe productie pasul
# „inainte” singur a durat 1460 ms (28.562 randuri, PG 17.6 prin pooler), iar manifestul lui 20270105a (276 obiecte) a fost oprit de
# transaction_timeout = 5000 (nimic comis). Valoarea de mai jos e acceptata DOAR cu optiunea explicita --plafon-extins (runner, generatorul
# de manifest, validator), DOAR pentru livrarile cu amprenta globala si DOAR in fereastra de mai jos (ora Europe/Bucharest, in afara orelor
# de lucru), verificata local (inainte de orice conexiune) SI pe server, in tranzactie (DO $plafon_fereastra$, inaintea lock-ului
# consultativ). Fara optiune, totul ramane exact ca inainte (5000). O SINGURA definitie pentru fiecare valoare (L19).
AG_PLAFON_EXTINS_MS=15000
# Inceputul ferestrei: 16:00 (decizia proprietarului, 03.12.2026 - programul in ERP e 08:00-16:00, dupa 16:00 nu se mai lucreaza; inainte 21:00).
AG_FEREASTRA_DE=16:00:00      # fereastra = [DE, PANA) pe ora Europe/Bucharest; trece peste miezul noptii (L17)
AG_FEREASTRA_PANA=06:00:00
AG_FEREASTRA_FUS=Europe/Bucharest
# Runda 20 (decizia proprietarului, 01.12.2026, varianta C; docs/LIVRARE_L15_V2.md §9 „Ziua, cu acordul owner-ului”): plafonul extins e acceptat si
# in afara ferestrei DOAR cu optiunea explicita --zi-cu-acord-owner "<referinta: data + cine>" (runner + generatorul de manifest), cu ACELASI plafon
# si ACELEASI garzi; in locul ferestrei, pe server, in acelasi mesaj, inaintea lock-urilor puternice: nicio alta sesiune nu tine / asteapta lock pe
# relatiile pe care migrarea le blocheaza (LOCK TABLE din artefact + relatiile din manifest + --zi-relatii) si nicio tranzactie a altei sesiuni mai
# veche de AG_ZI_TRANZACTIE_VECHE_S secunde care tine / asteapta un lock pe o relatie a aplicatiei (ZI_SESIUNI_ACTIVE / ZI_TRANZACTII_VECHI, nimic
# comis). Fara optiune: NIMIC schimbat (fereastra AG_FEREASTRA_DE-AG_FEREASTRA_PANA ramane). O SINGURA definitie (L19).
AG_ZI_TRANZACTIE_VECHE_S=5        # implicit; --zi-tranzactie-veche-s 1..AG_ZI_TRANZACTIE_VECHE_MAX_S
AG_ZI_TRANZACTIE_VECHE_MAX_S=30
# ag_zi_acord_ok <referinta> - forma referintei acordului: 8..120 de caractere din lista [A-Za-z0-9 ._,:/()+-], cu o DATA (ZZ.LL.AAAA sau AAAA-LL-ZZ)
# si cel putin o litera (cine a dat acordul); fara ghilimele / apostrof / backslash / $ (intra intr-un literal SQL si in mesajul unic). 0 / 2.
ag_zi_acord_ok() {
  [[ "${1:-}" =~ ^[A-Za-z0-9\ ._,:/()+-]{8,120}$ ]] || { echo "L15 v2: --zi-cu-acord-owner: referinta acordului are 8..120 de caractere din [A-Za-z0-9 ._,:/()+-] (fara ghilimele, apostrof, backslash, \$): '${1:-}'" >&2; return 2; }
  [[ "$1" =~ [0-9]{2}\.[0-9]{2}\.[0-9]{4} ]] || [[ "$1" =~ [0-9]{4}-[0-9]{2}-[0-9]{2} ]] \
    || { echo "L15 v2: --zi-cu-acord-owner: referinta acordului trebuie sa contina data acordului (ZZ.LL.AAAA sau AAAA-LL-ZZ): '$1'" >&2; return 2; }   # M_ZI_DATA
  [[ "$1" =~ [A-Za-z] ]] || { echo "L15 v2: --zi-cu-acord-owner: referinta acordului trebuie sa spuna si CINE l-a dat (cel putin o litera): '$1'" >&2; return 2; }
}
# ag_zi_vechi_ok <secunde|""> - pragul tranzactiilor vechi: "" (implicitul) sau un intreg 1..AG_ZI_TRANZACTIE_VECHE_MAX_S. 0 / 2.
ag_zi_vechi_ok() {
  [ -z "${1:-}" ] || { [[ "$1" =~ ^[1-9][0-9]?$ ]] && [ "$1" -le "$AG_ZI_TRANZACTIE_VECHE_MAX_S" ]; } \
    || { echo "L15 v2: --zi-tranzactie-veche-s: intreg 1..$AG_ZI_TRANZACTIE_VECHE_MAX_S secunde (implicit $AG_ZI_TRANZACTIE_VECHE_S): '${1:-}'" >&2; return 2; }   # M_ZI_VECHI
}
# ag_plafon_ok <plafon_ms|""> [extins] - cu amprenta globala, plafonul (daca e dat) trebuie sa fie EXACT AG_PLAFON_MS; cu „extins” (optiunea
# --plafon-extins) trebuie sa fie EXACT AG_PLAFON_EXTINS_MS (optiunea nu e un „oricat”, iar fara ea valoarea extinsa e refuzata).
ag_plafon_ok() {
  if [ "${2:-}" = extins ]; then
    [ "$1" = "$AG_PLAFON_EXTINS_MS" ] || {
      echo "L15 v2: --plafon-extins cere --plafon-tranzactie-ms $AG_PLAFON_EXTINS_MS (plafonul EXTINS, doar in fereastra $AG_FEREASTRA_DE-$AG_FEREASTRA_PANA $AG_FEREASTRA_FUS; docs/LIVRARE_L15_V2.md §9), dat: ${1:-nimic} ms" >&2; return 2; }   # M_PLX_OK
    return 0
  fi
  [ -z "$1" ] || [ "$1" = "$AG_PLAFON_MS" ] || {
    echo "L15 v2: plafonul tranzactiei cu amprenta globala este $AG_PLAFON_MS ms (docs/LIVRARE_L15_V2.md §9), dat: $1 ms$([ "$1" != "$AG_PLAFON_EXTINS_MS" ] || echo " (plafonul extins $AG_PLAFON_EXTINS_MS cere optiunea explicita --plafon-extins)")" >&2; return 2; }
}
# ag_ora_bucuresti [<epoch UTC>] - ora Europe/Bucharest (HH:MM:SS) a momentului dat (implicit acum), calculata din regula UE a orei de vara
# (ultima duminica din martie 01:00 UTC -> ultima duminica din octombrie 01:00 UTC, UTC+3; altfel UTC+2), fara sa depinda de baza de fusuri
# a masinii (Git Bash pe Windows nu o are: TZ=Europe/Bucharest da GMT). Daca masina ARE fusul (EET / EEST), cele doua rezultate trebuie sa
# coincida, altfel refuz (fail-closed: regula sau baza de fusuri s-au schimbat - un om decide). Cere `date` GNU (-d / -u).
ag_ora_bucuresti() {
  local e="${1:-}" an lu_m lu_o dst0 dst1 of h z
  [ -n "$e" ] || e="$(date -u +%s)"
  [[ "$e" =~ ^[0-9]{1,12}$ ]] || { echo "ag_ora_bucuresti: moment invalid: $e" >&2; return 2; }
  an="$(date -u -d "@$e" +%Y)" || return 2
  lu_m=$((31 - $(date -u -d "$an-03-31" +%u) % 7))   # ultima duminica din martie (%u: 7 = duminica)
  lu_o=$((31 - $(date -u -d "$an-10-31" +%u) % 7))   # ultima duminica din octombrie
  dst0="$(date -u -d "$an-03-$lu_m 01:00:00" +%s)" && dst1="$(date -u -d "$an-10-$lu_o 01:00:00" +%s)" || return 2
  of=2; if [ "$e" -ge "$dst0" ] && [ "$e" -lt "$dst1" ]; then of=3; fi   # M_ORA_DST
  h="$(date -u -d "@$((e + of * 3600))" +%H:%M:%S)" || return 2
  z="$(TZ=$AG_FEREASTRA_FUS date -d "@$e" '+%H:%M:%S %Z' 2>/dev/null || true)"
  case "$z" in
    *" EET"|*" EEST") [ "${z% *}" = "$h" ] || { echo "ag_ora_bucuresti: regula UE ($h) si baza de fusuri a masinii (${z% *}) nu se potrivesc pentru @$e - refuz" >&2; return 3; } ;;
  esac
  printf '%s' "$h"
}
# ag_fereastra_in <HH:MM:SS> - 0 daca ora e in fereastra [AG_FEREASTRA_DE, AG_FEREASTRA_PANA), care trece peste miezul noptii.
ag_fereastra_in() {
  [[ "$1" =~ ^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$ ]] || return 2
  { [[ "$1" > "$AG_FEREASTRA_DE" ]] || [ "$1" = "$AG_FEREASTRA_DE" ]; } || [[ "$1" < "$AG_FEREASTRA_PANA" ]]   # M_FER_IN
}
# ag_fereastra_ok - verificarea LOCALA a ferestrei (inainte de orice conexiune): 0 in fereastra, 2 in afara ei (mesaj pe stderr).
ag_fereastra_ok() {
  local h
  h="$(ag_ora_bucuresti)" || { echo "L15 v2: ora $AG_FEREASTRA_FUS nu se poate stabili local - plafonul extins se refuza" >&2; return 2; }
  ag_fereastra_in "$h" || {
    echo "L15 v2: PLAFON_EXTINS_FEREASTRA: ora $AG_FEREASTRA_FUS e $h, in afara ferestrei $AG_FEREASTRA_DE-$AG_FEREASTRA_PANA - plafonul extins ($AG_PLAFON_EXTINS_MS ms) se livreaza doar in afara orelor de lucru; nimic trimis" >&2; return 2; }
  echo "L15 v2: plafon EXTINS $AG_PLAFON_EXTINS_MS ms; ora $AG_FEREASTRA_FUS $h in fereastra $AG_FEREASTRA_DE-$AG_FEREASTRA_PANA"
}
# ag_plafon_garda <plafon_ms|""> <extins: 0|1> <conectat: 0|1> - runda 19 (verdictul Jakarinos pe PR #1169, r2): O SINGURA garda a plafonului,
# apelata de TOATE caile, inaintea oricarei conexiuni: runnerul (livrarea) si generatorul de manifest in ORICE mod (--iesire SI --compara-cu).
# Valoarea = ag_plafon_ok; cu plafonul extins pe o cale care se CONECTEAZA, si fereastra orara (ag_fereastra_ok), oricare ar fi tinta: clona
# nu se deosebeste local de productie (identificatorul e dat de operator), deci nicio tinta nu primeste plafonul extins in afara ferestrei.
# Ora se sare DOAR pe caile fara conexiune (runnerul --genereaza-in, generatorul --doar-genereaza). Argumente in afara listei = refuz (fail-closed).
# Runda 20: al patrulea argument, <zi_acord: ""|referinta> (optiunea --zi-cu-acord-owner). Nevid DOAR cu extins = 1 (altfel refuz: o optiune
# fara efect ar ascunde o greseala); forma referintei = ag_zi_acord_ok. Cu referinta, ora NU se verifica (nici local, nici pe server: 1a_fereastra.sql
# e inlocuit de 1b_zi_acord.sql, verificarea sesiunilor) - la orice ora, si noaptea (o singura forma a livrarii cu optiunea).
# Iesire: 0 (pe stdout mesajul ferestrei / al acordului, doar daca s-a verificat) / 2 (motivul pe stderr).
ag_plafon_garda() {
  case "${2:-}:${3:-}" in 0:0|0:1|1:0|1:1) ;; *) echo "L15 v2: ag_plafon_garda: argumente invalide (extins '${2:-}', conectat '${3:-}') - refuz" >&2; return 2 ;; esac
  ag_plafon_ok "$1" $([ "$2" = 0 ] || echo extins) || return 2
  if [ -n "${4:-}" ]; then
    [ "$2" = 1 ] || { echo "L15 v2: --zi-cu-acord-owner se foloseste DOAR cu --plafon-extins (fara plafonul extins nu exista fereastra de sarit) - refuz" >&2; return 2; }   # M_ZI_FARA_EXTINS
    ag_zi_acord_ok "$4" || return 2
    [ "$3" = 1 ] || return 0
    echo "L15 v2: plafon EXTINS $AG_PLAFON_EXTINS_MS ms ZIUA, cu acordul owner-ului ($4): fereastra $AG_FEREASTRA_DE-$AG_FEREASTRA_PANA nu se verifica; pe server, in acelasi mesaj, inaintea lock-urilor: nicio alta sesiune pe relatiile migrarii, nicio tranzactie veche (ZI_CU_ACORD)"
    return 0
  fi
  [ "$2" = 1 ] && [ "$3" = 1 ] || return 0   # M_GARDA_CONECTAT
  ag_fereastra_ok || return 2
}
# ag_zi_relatii <copie artefact> <manifest|-> [<relatii explicite, separate cu virgula>] - setul de relatii pe care migrarea le blocheaza puternic,
# una pe linie (stdout), sortat, fara dubluri; fail-closed la orice forma nerecunoscuta (refuz 3 cu motivul pe stderr). Trei surse, reunite:
#   (A) instructiunile LOCK TABLE din artefact (sablonul blocului de lock, docs/LIVRARE_L15_V2.md §9): EXACT „LOCK TABLE [ONLY] <schema>.<nume>
#       [, [ONLY] <schema>.<nume> ...] IN <MOD> MODE NOWAIT;” pe o linie (r2: lista cu virgula si comentariul dupa, scos de lexer, sunt acceptate -
#       asa arata blocurile de lock din migrarile reale). Detectarea (r2, verdictul Jakarinos r1 P1-1) e pe CUVANTUL „lock”, indiferent de
#       majuscule, in textul ACTIV al artefactului, dat de un lexer SQL (ag_zi_lex, de la stanga la dreapta, pe tot fisierul): comentariile -- si
#       /* */ (imbricate), literalele '...' (cu '' si, la E'...', cu backslash), identificatorii "..." nu sunt text activ; corpurile $tag$...$tag$
#       SUNT text activ (functiile / DO-urile pot fi executate de migrare), lexate la randul lor, iar eticheta de inchidere le termina din orice stare
#       interioara (ca la PostgreSQL). Orice linie al carei text activ contine cuvantul si care nu e EXACT forma acceptata (lock table cu litere
#       mici, LOCK fara TABLE, BEGIN LOCK ..., fara NOWAIT, fara schema, identificator citat, instructiune pe mai multe linii, alta instructiune
#       pe aceeasi linie) = refuz 3 (nu ghicim ce blocheaza). „lock” ca parte a unui identificator (lock_timeout, pg_advisory_xact_lock, BUGET_LOCK)
#       nu e cuvant intreg si nu conteaza. SQL DINAMIC (r4, verdictele Jakarinos r2-r3): continutul fiecarui literal (inclusiv in corpuri) se
#       decodeaza (E'...': \n \t ... si \X = X; escape numeric / unicode \NNN \x \u \U = refuz; U&'...' cu backslash = refuz) si se LEXEAZA
#       RECURSIV ca SQL (comentarii, literale interioare, identificatori, corpuri $tag$); un „lock” in textul activ interior care poate
#       incepe o instructiune LOCK (urmat de sfarsit / ; % $ * ghilimele, de TABLE / ONLY, sau de un nume urmat de sfarsit / . , ; * / IN /
#       NOWAIT) = refuz 3 (M_ZI_LIT; „lock la % ms de la BEGIN”, „lock-ul ...”, „lock pe tabel” trec). Doua literale despartite doar de spatii / comentarii
#       -- (continuare: PostgreSQL le reuneste) = refuz 3, si in interior. Un CR izolat in linie = refuz 3 (PostgreSQL termina comentariul
#       -- si la CR). Un comentariu / literal /
#       corp neinchis la sfarsitul fisierului = refuz 3 (M_ZI_LEX_FINAL). Ce nu se vede in text (numele tabelei intr-o variabila) ramane in
#       sarcina lui --zi-relatii (limita declarata, docs/LIVRARE_L15_V2.md §9). Descendentii (partitii / mostenire) ai unei relatii din set se
#       adauga PE SERVER (ag_zi_sql): LOCK TABLE fara ONLY ii blocheaza si pe ei (r2, P1-2), iar DDL-ul pe parinte la fel;
#   (B) relatiile numite in manifest (obiectele create / schimbate / sterse: DDL-ul pe ele ia lock-uri puternice): familiile relatie, coloana,
#       constrangere tabel, trigger, regula, politica - identificatorul <schema>.<nume> simplu (litere mici / cifre / _); o eticheta a acestor familii cu
#       identificator citat (ghilimele) = refuz (dati relatia explicit); familiile fara relatie (functie, tip, rol, ...) nu intra;
#   (C) relatiile date explicit de operator (--zi-relatii), <schema>.<nume> simplu, separate cu virgula (ex. tabelele referite de cheile straine).
# Setul gol = refuz (nimic de verificat inseamna, de obicei, o derivare gresita: dati --zi-relatii sau livrati in fereastra).
# ag_zi_lex <artefact (stdin)> - lexerul SQL al lui ag_zi_relatii (r2, P1-1); tipareste, cu TAB intre campuri: „C nr linie” pentru fiecare linie al
# carei text ACTIV (in afara comentariilor, literalelor '...', identificatorilor "...") contine cuvantul lock; „S nr linie” pentru un literal inchis
# pe linia nr care arata a SQL dinamic cu LOCK; „E nr stare” daca fisierul se termina in interiorul unui comentariu / literal / identificator / corp.
# Corpurile $tag$...$tag$ se lexeaza ca text activ; eticheta de inchidere (a oricarui corp deschis) le termina din orice stare interioara.
# Fara apostrof / ghilimele / backslash in program (vin din sprintf), ca textul sa stea intre apostrofuri in bash.
ag_zi_lex() {
  LC_ALL=C awk '
  # r4 (Jakarinos r3): continutul unui literal poate fi SQL executat (corpul unui DO, textul unui EXECUTE) => se decodeaza (literalul E) si se LEXEAZA RECURSIV
  # ca SQL (sc): comentariile, literalele interioare (apostroful dublat = unul), identificatorii, corpurile $tag$; orice „lock” in textul activ interior urmat
  # de altceva decat „-” (mesajele „lock-ul ...” trec), un literal interior suspect sau o continuare de literal (doua literale despartite doar
  # de spatii / comentarii --) => S. Un continut care nu se inchide lexical nu e SQL valid (PostgreSQL il respinge inainte sa execute ceva).
  # dec: decodarea E-literalului (\b \f \n \r \t, \\ \x27, orice alt \X = X); escape numeric / unicode (\NNN, \x, \u, \U) => DEC_RAU (refuz)
  function dec(s,   o, p, c) {
    o = ""
    while ((p = index(s, BS)) > 0) {
      c = substr(s, p + 1, 1)
      if (c ~ /[0-7xuU]/) { DEC_RAU = 1; return "" }   # M_ZI_LIT_ESC
      o = o substr(s, 1, p - 1) (c == "n" || c == "r" ? NL : (c == "t" || c == "f" ? " " : (c == "b" ? BKS : c)))
      s = substr(s, p + 2)
    }
    return o s
  }
  function lit_rau(lt, e, u, d,   s) {
    DEC_RAU = 0; s = (e ? dec(lt) : lt); if (DEC_RAU) return 1
    return sc(s, d)
  }
  function sc(s, d,   n, i, ch, two, st2, ad2, act2, lt, e, u, p, t, k, rest) {
    if (d > 5) return 1   # M_ZI_LIT_ADANC
    n = length(s); i = 1; st2 = "c"; ad2 = 0; act2 = " "
    while (i <= n) {
      ch = substr(s, i, 1); two = substr(s, i, 2)
      if (st2 == "l") { if (ch == NL || ch == CR) { st2 = "c"; act2 = act2 " " } i++; continue }
      if (st2 == "b") { if (two == "/*") { ad2++; i += 2; continue } if (two == "*/") { ad2--; i += 2; if (ad2 == 0) { st2 = "c"; act2 = act2 " " } continue } i++; continue }
      if (st2 == "i") { if (ch == DQ) { if (substr(s, i + 1, 1) == DQ) { i += 2; continue } st2 = "c"; act2 = act2 " q " } i++; continue }   # M_ZI_SC_IDENT
      if (two == "--") { st2 = "l"; i += 2; continue }
      if (two == "/*") { st2 = "b"; ad2 = 1; i += 2; continue }
      if (ch == "&" && (substr(s, i - 1, 1) == "U" || substr(s, i - 1, 1) == "u") && (substr(s, i + 1, 1) == SQ || substr(s, i + 1, 1) == DQ)) return 1   # M_ZI_SC_UAMP
      if (ch == DQ) { st2 = "i"; i++; continue }
      if (ch == "$" && substr(s, i - 1, 1) !~ ID && match(substr(s, i + 1), TAGRE)) {
        t = "$" substr(s, i + 1, RLENGTH); rest = substr(s, i + length(t)); k = index(rest, t)
        if (k == 0) break
        if (sc(substr(rest, 1, k - 1), d + 1)) return 1
        i += 2 * length(t) + k - 1; act2 = act2 " "; continue
      }
      if (ch == SQ) {   # M_ZI_SC_LIT
        p = substr(s, i - 1, 1); e = ((p == "E" || p == "e") && substr(s, i - 2, 1) !~ ID)
        u = (p == "&" && (substr(s, i - 2, 1) == "U" || substr(s, i - 2, 1) == "u"))
        lt = ""; i++; k = 0
        while (i <= n) {
          ch = substr(s, i, 1)
          if (e && ch == BS) { lt = lt substr(s, i, 2); i += 2; continue }
          if (ch == SQ) {
            if (substr(s, i + 1, 1) == SQ) { lt = lt SQ; i += 2; continue }
            i++
            if (match(substr(s, i), CONTRE)) { i += RLENGTH; continue }   # M_ZI_SC_CONT continuarea: segmentul urmator se adauga
            k = 1; break
          }
          lt = lt ch; i++
        }
        if (!k) break
        if (lit_rau(lt, e, u, d + 1)) return 1
        act2 = act2 " "; continue
      }
      act2 = act2 ch; i++
    }
    return (tolower(act2 " ") ~ NESTRE)   # M_ZI_SC_LOCK
  }
  # un segment inchis se adauga la literalul curent (continuarea il poate prelungi); analiza se face cand literalul s-a terminat de tot
  function lit_gata() { litacc = litacc lit; lit = ""; pend = 1 }
  function lit_final() { if (lit_rau(litacc, esc, uesc, 1)) printf "S\t%d\t-\t%s\n", NR, line; litacc = ""; pend = 0 }   # M_ZI_LIT_GATA
  BEGIN { SQ = sprintf("%c", 39); DQ = sprintf("%c", 34); BS = sprintf("%c", 92); CR = sprintf("%c", 13); TAB = sprintf("%c", 9); NL = sprintf("%c", 10)
          BKS = sprintf("%c", 8); FF = sprintf("%c", 12); VT = sprintf("%c", 11); CONTRE = "^([[:space:]]|--[^" NL CR "]*)*" SQ
          # „lock” in textul activ interior care POATE incepe o instructiune LOCK: urmat de sfarsit / ; % $ * ghilimele, de TABLE / ONLY, sau de
          # un nume urmat de sfarsit / . , ; * / IN / NOWAIT (identificatorii citati devin numele „q”; octetii non-ASCII sunt litere de nume).
          # „lock la % ms de la BEGIN”, „lock-ul ...”, „lock pe tabel” nu pot fi o instructiune LOCK valida => trec.
          HI = sprintf("%c", 128) "-" sprintf("%c", 255); W = "a-z0-9_$" HI
          # r5 (Jakarinos r4): etichetele dolar si numele admit si litere non-ASCII (octetii 128-255), ca la PostgreSQL
          ID = "[A-Za-z0-9_$" HI "]"; TAGRE = "^([A-Za-z_" HI "][A-Za-z0-9_" HI "]*)?[$]"
          NESTRE = "[^" W "]lock([[:space:]]*$|[[:space:]]*[;%$*" DQ "]|[[:space:]]+(table|only)([^" W "]|$)|[[:space:]]+[a-z_" HI "][" W "]*([[:space:]]*$|[[:space:]]*[.,;*]|[[:space:]]+(in|nowait)([^" W "]|$)))"
          st = "c"; ad = 0; nd = 0; lit = ""; litacc = ""; esc = 0; uesc = 0; pend = 0 }
  {
    line = $0; if (substr(line, length(line)) == CR) line = substr(line, 1, length(line) - 1)
    # r3 (Jakarinos r2 P1-1): PostgreSQL termina un comentariu -- si la CR; un CR izolat (nu inaintea LF-ului) = refuz, nu ghicim
    if (index(line, CR)) printf "R\t%d\tCR izolat\t%s\n", NR, line   # M_ZI_CR
    n = length(line); i = 1; act = ""
    if (st == "l") st = "c"
    if (st == "s") lit = lit NL
    while (i <= n) {
      ch = substr(line, i, 1)
      if (nd > 0 && ch == "$") {
        hit = 0
        for (k = 1; k <= nd; k++) if (substr(line, i, length(tag[k])) == tag[k]) { hit = k; break }
        if (hit) { if (st == "s") lit_gata(); if (pend) lit_final(); i += length(tag[hit]); nd = hit - 1; st = "c"; ad = 0; act = act " "; continue }   # M_ZI_LEX_CORP
      }
      if (st == "c") {
        two = substr(line, i, 2)
        # dupa un literal inchis: doar spatii / comentarii -- pana la urmatorul apostrof = continuare de literal (PostgreSQL reuneste
        # segmentele) => segmentul urmator se adauga la acelasi literal; orice alt caracter termina literalul => analiza lui (lit_final)
        if (pend) {
          if (ch == " " || ch == TAB || ch == FF || ch == VT) { act = act " "; i++; continue }   # M_ZI_CONT_SPATIU (r6: FF / VT sunt spatiu la PostgreSQL)
          if (two == "--") { st = "l"; i += 2; continue }
          if (ch == SQ) { st = "s"; i++; act = act " "; continue }   # M_ZI_LIT_CONT
          lit_final()
        }
        if (two == "--") { st = "l"; i += 2; continue }   # pana la capatul liniei (dar o eticheta de inchidere tot termina corpul)
        if (two == "/*") { st = "b"; ad = 1; i += 2; act = act " "; continue }
        # r5 (Jakarinos r4): literalele / identificatorii Unicode U&... (cu UESCAPE oricare) nu se decodeaza => refuz, la orice adancime
        if (ch == "&" && (substr(line, i - 1, 1) == "U" || substr(line, i - 1, 1) == "u") && (substr(line, i + 1, 1) == SQ || substr(line, i + 1, 1) == DQ)) printf "S\t%d\t-\t%s\n", NR, line   # M_ZI_UAMP
        if (ch == SQ) {   # M_ZI_LEX_LIT
          p1 = substr(line, i - 1, 1); esc = ((p1 == "E" || p1 == "e") && substr(line, i - 2, 1) !~ ID)
          uesc = (p1 == "&" && (substr(line, i - 2, 1) == "U" || substr(line, i - 2, 1) == "u") && substr(line, i - 3, 1) !~ ID)
          st = "s"; lit = ""; i++; act = act " "; continue
        }
        if (ch == DQ) { st = "i"; i++; act = act " "; continue }
        if (ch == "$" && substr(line, i - 1, 1) !~ ID && match(substr(line, i + 1), TAGRE)) {
          tag[++nd] = "$" substr(line, i + 1, RLENGTH); i += 1 + RLENGTH; act = act " "; continue
        }
        act = act (ch == TAB ? " " : ch); i++; continue
      }
      if (st == "b") {
        two = substr(line, i, 2)
        if (two == "/*") { ad++; i += 2; continue }
        if (two == "*/") { ad--; i += 2; if (ad == 0) { st = "c"; act = act " " } continue }
        i++; continue
      }
      if (st == "s") {
        if (esc && ch == BS) { lit = lit substr(line, i, 2); i += 2; continue }
        if (ch == SQ) { if (substr(line, i + 1, 1) == SQ) { lit = lit SQ; i += 2; continue } lit_gata(); st = "c"; i++; act = act " "; continue }
        lit = lit ch; i++; continue
      }
      if (st == "l") { i++; continue }
      if (st == "i") { if (ch == DQ) { if (substr(line, i + 1, 1) == DQ) { i += 2; continue } st = "c"; act = act " " } i++; continue }
    }
    if (tolower(" " act " ") ~ /[^a-z0-9_$]lock[^a-z0-9_$]/) printf "C\t%d\t%s\t%s\n", NR, act, line   # M_ZI_LOCK_CUVANT
  }
  END {
    if (pend) lit_final()
    if (nd > 0) printf "E\t%d\tcorp intre etichete dolar (%s)\t-\n", NR, tag[1]
    else if (st == "b") printf "E\t%d\tcomentariu bloc\t-\n", NR
    else if (st == "s") printf "E\t%d\tliteral\t-\n", NR
    else if (st == "i") printf "E\t%d\tidentificator citat\t-\n", NR
  }'
}
ag_zi_relatii() {
  local copie="$1" man="${2:-}" expl="${3:-}" l rel re_id='[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*' re_lock set="" n=0
  local sp='[[:space:]]' mod='(ACCESS[[:space:]]+EXCLUSIVE|EXCLUSIVE|SHARE[[:space:]]+ROW[[:space:]]+EXCLUSIVE|SHARE|SHARE[[:space:]]+UPDATE[[:space:]]+EXCLUSIVE|ROW[[:space:]]+EXCLUSIVE|ROW[[:space:]]+SHARE|ACCESS[[:space:]]+SHARE)'
  # forma acceptata, pe textul ACTIV al liniei (comentariile scoase de lexer): una sau mai multe relatii simple, separate cu virgula, fiecare cu ONLY optional
  re_lock="^$sp*LOCK$sp+TABLE$sp+((ONLY$sp+)?$re_id($sp*,$sp*(ONLY$sp+)?$re_id)*)$sp+IN$sp+$mod$sp+MODE$sp+NOWAIT$sp*;$sp*\$"
  [ -f "$copie" ] || { echo "ag_zi_relatii: artefactul lipseste: $copie" >&2; return 3; }
  local lex fel nr act lista
  lex="$(ag_zi_lex <"$copie")" || { echo "ag_zi_relatii: lexerul SQL a esuat pe $copie" >&2; return 3; }
  while IFS=$'\t' read -r fel nr act l; do
    [ -n "$fel" ] || continue
    case "$fel" in
      C) if [[ "$act" =~ $re_lock ]]; then
           lista="${BASH_REMATCH[1]}"
           for rel in ${lista//,/ }; do [ "$rel" = ONLY ] || set="$set$rel"$'\n'; done
         else
           echo "ag_zi_relatii: instructiune cu LOCK in forma nerecunoscuta, linia $nr (asteptat EXACT „LOCK TABLE [ONLY] schema.a[, [ONLY] schema.b ...] IN <MOD> MODE NOWAIT;” pe o linie, cu majuscule): $l" >&2; return 3   # M_ZI_LOCK_FORMA
         fi ;;
      S) echo "ag_zi_relatii: LOCK in SQL dinamic (literal; sau literal cu escape-uri care nu se pot clasifica), linia $nr - relatia nu se poate stabili din text; livrati in fereastra: $l" >&2; return 3 ;;   # M_ZI_LIT
      R) echo "ag_zi_relatii: CR izolat in linia $nr (PostgreSQL inchide comentariul -- si la CR) - lexarea nu e sigura; normalizati finalurile de linie" >&2; return 3 ;;   # M_ZI_CR_REFUZ
      *) echo "ag_zi_relatii: artefactul se termina in interiorul unui $act (comentariu / literal / corp neinchis) - lexarea nu e sigura" >&2; return 3 ;;   # M_ZI_LEX_FINAL
    esac
  done <<<"$lex"
  if [ -n "$man" ] && [ "$man" != - ]; then
    [ -f "$man" ] || { echo "ag_zi_relatii: manifestul lipseste: $man" >&2; return 3; }
    while IFS= read -r l || [ -n "$l" ]; do
      l="${l%$'\r'}"
      [ -z "$l" ] || [ "${l:0:1}" = '#' ] && continue
      rel="$(printf '%s' "$l" | cut -f2)"
      case "$rel" in
        "relatie "*|"coloana "*|"constrangere tabel "*|"trigger "*|"regula "*|"politica "*) ;;
        *) continue ;;   # M_ZI_MAN_FAMILII
      esac
      rel="${rel#relatie }"; rel="${rel#coloana }"; rel="${rel#constrangere tabel }"; rel="${rel#trigger }"; rel="${rel#regula }"; rel="${rel#politica }"
      if [[ "$rel" =~ ^($re_id)([.\ ]|$) ]]; then set="$set${BASH_REMATCH[1]}"$'\n'
      else echo "ag_zi_relatii: eticheta din manifest cu identificator nerecunoscut (citat / cu majuscule): $l - dati relatia explicit cu --zi-relatii" >&2; return 3; fi
    done <"$man"
  fi
  if [ -n "$expl" ]; then
    [[ "$expl" =~ ^$re_id(,$re_id)*$ ]] || { echo "ag_zi_relatii: --zi-relatii: lista de relatii schema.nume (litere mici / cifre / _) separate cu virgula, fara spatii / virgula finala: '$expl'" >&2; return 3; }
    local IFS=,
    for rel in $expl; do set="$set$rel"$'\n'; done
  fi
  set="$(printf '%s' "$set" | LC_ALL=C sort -u)"
  n="$(printf '%s\n' "$set" | grep -c . || true)"
  [ "$n" -gt 0 ] || { echo "ag_zi_relatii: niciun LOCK TABLE in artefact, nicio relatie in manifest si nimic in --zi-relatii - setul de verificat e gol; dati --zi-relatii sau livrati in fereastra" >&2; return 3; }   # M_ZI_GOL
  printf '%s\n' "$set"
}
# ag_zi_sql <NUME> <referinta> <secunde> <relatii, una pe linie (stdin)> - fisierul 1b_zi_acord.sql (stdout): verificarea de ZI pe server, pe ceasul lui,
# in acelasi mesaj (dupa verificarea „un mesaj”, in locul lui 1a_fereastra.sql, inaintea lock-ului consultativ si a oricarui lock puternic):
#   0. rolul vede sesiunile altora (pg_read_all_stats / superuser) - altfel pg_stat_activity ascunde xact_start si lock-urile n-ar fi atribuite:
#      ZI_FARA_DREPT_STATS (fail-closed);
#   1. relatiile din set care exista (to_regclass; cele inexistente sunt create de migrare si nu pot avea lock-uri - se tiparesc separat), PLUS
#      toti descendentii lor (pg_inherits, recursiv: partitii si mostenire) - LOCK TABLE fara ONLY si DDL-ul pe parinte ii blocheaza si pe ei
#      (r2, verdictul Jakarinos r1 P1-2) - si, recursiv, relatiile din definitia vederilor (pg_rewrite -> pg_depend): LOCK TABLE pe o vedere
#      blocheaza si relatiile ei sursa (r3, verdictul Jakarinos r2 P1-3); supra-aproximare (reguli pe tabele, ONLY) = mai mult verificat;
#   2. ZI_SESIUNI_ACTIVE: orice lock pe relatie (pg_locks, tinut SAU asteptat, orice mod, orice stare a sesiunii) al ALTUI pid, pe relatiile din set,
#      in baza curenta;
#   3. ZI_TRANZACTII_VECHI: orice tranzactie a altui client backend din baza curenta, mai veche de <secunde>, cu O SINGURA exceptie, verificata
#      explicit pe lock-urile ei (r2, P1-3; nu pe application_name): „cititorul de cataloage” = tranzactia care tine CEL PUTIN un lock de relatie
#      si ale carei lock-uri sunt TOATE fie virtualxid-ul propriu, fie AccessShareLock TINUT pe relatii din pg_catalog / information_schema
#      (NU pg_toast: tabelele toast ale relatiilor aplicatiei stau acolo si ALTER TABLE le blocheaza), din baza curenta sau partajate (pg_database / pg_authid, citite de vederea pg_stat_activity, au database = 0) -
#      observatorul doar-citire al lock-urilor, cerut de procedura (citeste pg_locks / pg_stat_activity intr-un DO lung): AccessShareLock pe
#      cataloage e compatibil cu orice lock al migrarii pe relatiile aplicatiei si cu DDL-ul (RowExclusiveLock pe cataloage). Orice alt lock al unei
#      tranzactii vechi - advisory, transactionid / tuple (scrieri), orice relatie a aplicatiei, orice alt mod pe cataloage - sau nicio relatie
#      (BEGIN lasat deschis) = refuz: nu se presupune ca „nu poate bloca” decat ce se vede ca nu poate;
#   4. NOTICE ZI_CU_ACORD <referinta> | ora serverului (Europe/Bucharest) | verificare: ok (relatiile verificate / descendentii / inexistente, pragul).
# Fara backslash, ASCII, functii si operatori calificati (search_path-ul sesiunii nu e inca fixat aici). Referinta si relatiile sunt deja validate
# (ag_zi_acord_ok / ag_zi_relatii), deci intra ca literale fara escape.
ag_zi_sql() {
  local NUME="$1" ref="$2" sec="$3" rel lit="" n=0
  [[ "$NUME" =~ ^[0-9]{8}[a-z]?_[A-Za-z0-9_]+$ ]] || { echo "ag_zi_sql: nume invalid" >&2; return 2; }
  ag_zi_acord_ok "$ref" || return 2
  [[ "$sec" =~ ^[1-9][0-9]?$ ]] && [ "$sec" -le "$AG_ZI_TRANZACTIE_VECHE_MAX_S" ] || { echo "ag_zi_sql: secunde invalide: $sec" >&2; return 2; }
  while IFS= read -r rel; do
    [ -n "$rel" ] || continue
    [[ "$rel" =~ ^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$ ]] || { echo "ag_zi_sql: relatie invalida: $rel" >&2; return 2; }
    lit="$lit${lit:+, }'$rel'"; n=$((n + 1))
  done
  [ "$n" -gt 0 ] || { echo "ag_zi_sql: nicio relatie" >&2; return 2; }
  cat <<SQL
DO \$zi_cu_acord\$ DECLARE
  v_ref pg_catalog.text := '$ref';
  v_sec pg_catalog.int4 := $sec;
  v_rel pg_catalog.text[] := ARRAY[$lit]::pg_catalog.text[];
  v_oid pg_catalog.oid[] := '{}'; v_ok pg_catalog.text[] := '{}'; v_lipsa pg_catalog.text[] := '{}'; v_e pg_catalog.text; v_o pg_catalog.oid;
  v_db pg_catalog.oid := (SELECT d.oid FROM pg_catalog.pg_database d WHERE d.datname OPERATOR(pg_catalog.=) pg_catalog.current_database());
  v_ora pg_catalog.text := pg_catalog.to_char(pg_catalog.transaction_timestamp() AT TIME ZONE '$AG_FEREASTRA_FUS', 'YYYY-MM-DD HH24:MI:SS');
  v_nr pg_catalog.int8; v_lista pg_catalog.text; v_nd pg_catalog.int4 := 0;
BEGIN
  IF NOT (pg_catalog.pg_has_role(current_user, 'pg_read_all_stats', 'USAGE')
          OR (SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname OPERATOR(pg_catalog.=) current_user)) THEN
    RAISE EXCEPTION 'Livrare $NUME: ZI_FARA_DREPT_STATS: rolul % nu vede sesiunile altora (pg_read_all_stats) - verificarea de zi nu se poate face; refuz, nimic comis', current_user; END IF;
  FOREACH v_e IN ARRAY v_rel LOOP
    v_o := pg_catalog.to_regclass(v_e);
    IF v_o IS NULL THEN v_lipsa := v_lipsa OPERATOR(pg_catalog.||) v_e; ELSE v_oid := v_oid OPERATOR(pg_catalog.||) v_o; v_ok := v_ok OPERATOR(pg_catalog.||) v_e; END IF;
  END LOOP;
  IF pg_catalog.cardinality(v_oid) OPERATOR(pg_catalog.>) 0 THEN
    WITH RECURSIVE d(oid) AS (SELECT u.o FROM pg_catalog.unnest(v_oid) AS u(o)
                              UNION SELECT x.o FROM d CROSS JOIN LATERAL (
                                      SELECT i.inhrelid FROM pg_catalog.pg_inherits i WHERE i.inhparent OPERATOR(pg_catalog.=) d.oid
                                      UNION ALL
                                      SELECT dep.refobjid FROM pg_catalog.pg_rewrite r JOIN pg_catalog.pg_depend dep ON dep.objid OPERATOR(pg_catalog.=) r.oid
                                       WHERE r.ev_class OPERATOR(pg_catalog.=) d.oid AND dep.classid OPERATOR(pg_catalog.=) 'pg_catalog.pg_rewrite'::pg_catalog.regclass
                                         AND dep.refclassid OPERATOR(pg_catalog.=) 'pg_catalog.pg_class'::pg_catalog.regclass
                                         AND dep.refobjid OPERATOR(pg_catalog.<>) d.oid) AS x(o))
    SELECT pg_catalog.array_agg(d.oid), pg_catalog.count(*)::pg_catalog.int4 OPERATOR(pg_catalog.-) pg_catalog.cardinality(v_oid) INTO v_oid, v_nd FROM d;
  END IF;
  SELECT pg_catalog.count(*), pg_catalog.string_agg(pg_catalog.format('pid %s %s %s %s', l.pid, l.relation::pg_catalog.regclass::pg_catalog.text, l.mode, CASE WHEN l.granted THEN 'tinut' ELSE 'asteptat' END), '; ' ORDER BY l.pid, l.relation::pg_catalog.regclass::pg_catalog.text)
    INTO v_nr, v_lista
    FROM pg_catalog.pg_locks l
   WHERE l.locktype OPERATOR(pg_catalog.=) 'relation' AND l.database OPERATOR(pg_catalog.=) v_db AND l.relation OPERATOR(pg_catalog.=) ANY (v_oid)
     AND l.pid IS DISTINCT FROM pg_catalog.pg_backend_pid();
  IF v_nr OPERATOR(pg_catalog.>) 0 THEN
    RAISE EXCEPTION 'Livrare $NUME: ZI_SESIUNI_ACTIVE: % lock-uri ale altor sesiuni pe relatiile migrarii (%) - refuz inaintea lock-urilor puternice, nimic comis', v_nr, v_lista; END IF;
  SELECT pg_catalog.count(*), pg_catalog.string_agg(pg_catalog.format('pid %s %s de %s s (%s)', a.pid, a.state, pg_catalog.round(pg_catalog.date_part('epoch', pg_catalog.clock_timestamp() OPERATOR(pg_catalog.-) a.xact_start)), a.application_name), '; ' ORDER BY a.xact_start)
    INTO v_nr, v_lista
    FROM pg_catalog.pg_stat_activity a
   WHERE a.datname OPERATOR(pg_catalog.=) pg_catalog.current_database() AND a.pid IS DISTINCT FROM pg_catalog.pg_backend_pid()
     AND a.backend_type OPERATOR(pg_catalog.=) 'client backend' AND a.xact_start IS NOT NULL
     AND a.xact_start OPERATOR(pg_catalog.<) (pg_catalog.clock_timestamp() OPERATOR(pg_catalog.-) pg_catalog.make_interval(secs => v_sec))
     AND NOT (EXISTS (SELECT 1 FROM pg_catalog.pg_locks k WHERE k.pid OPERATOR(pg_catalog.=) a.pid AND k.locktype OPERATOR(pg_catalog.=) 'relation')
              AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_locks k
                                LEFT JOIN pg_catalog.pg_class c ON c.oid OPERATOR(pg_catalog.=) k.relation
                                LEFT JOIN pg_catalog.pg_namespace n ON n.oid OPERATOR(pg_catalog.=) c.relnamespace
                               WHERE k.pid OPERATOR(pg_catalog.=) a.pid
                                 AND NOT (k.locktype OPERATOR(pg_catalog.=) 'virtualxid'
                                          OR (k.locktype OPERATOR(pg_catalog.=) 'relation' AND k.mode OPERATOR(pg_catalog.=) 'AccessShareLock' AND k.granted
                                              AND (k.database OPERATOR(pg_catalog.=) v_db OR k.database OPERATOR(pg_catalog.=) 0::pg_catalog.oid)
                                              AND n.nspname::pg_catalog.text OPERATOR(pg_catalog.=) ANY (ARRAY['pg_catalog', 'information_schema']::pg_catalog.text[])))));
  IF v_nr OPERATOR(pg_catalog.>) 0 THEN
    RAISE EXCEPTION 'Livrare $NUME: ZI_TRANZACTII_VECHI: % tranzactii ale altor sesiuni mai vechi de % s (%) - singura exceptie e cititorul de cataloage (doar AccessShareLock pe pg_catalog); refuz inaintea lock-urilor puternice, nimic comis', v_nr, v_sec, v_lista; END IF;
  RAISE NOTICE 'ZI_CU_ACORD % | ora serverului in $AG_FEREASTRA_FUS % | verificare: ok (relatii verificate: %; relatii derivate incluse (descendenti, surse ale vederilor): %; inexistente, create de migrare: %; nicio alta sesiune pe ele, nicio tranzactie straina mai veche de % s in afara cititorilor de cataloage)',
    v_ref, v_ora, CASE WHEN pg_catalog.cardinality(v_ok) OPERATOR(pg_catalog.=) 0 THEN '- (toate create de migrare)' ELSE pg_catalog.array_to_string(v_ok, ', ') END, v_nd,
    CASE WHEN pg_catalog.cardinality(v_lipsa) OPERATOR(pg_catalog.=) 0 THEN '-' ELSE pg_catalog.array_to_string(v_lipsa, ', ') END, v_sec;
END \$zi_cu_acord\$;
SQL
}
# ag_fereastra_sql <NUME> - fisierul 1a_fereastra.sql (stdout): aceeasi fereastra verificata PE SERVER, pe ceasul lui, in tranzactie (dupa
# verificarea „un mesaj”, inaintea lock-ului consultativ); in afara ferestrei = exceptie, nimic comis. Fara backslash, ASCII, functii si
# operatori calificati (search_path-ul sesiunii nu e inca fixat aici). Momentul = transaction_timestamp() (= BEGIN).
ag_fereastra_sql() {
  local NUME="$1"
  [[ "$NUME" =~ ^[0-9]{8}[a-z]?_[A-Za-z0-9_]+$ ]] || { echo "ag_fereastra_sql: nume invalid" >&2; return 2; }
  cat <<SQL
DO \$plafon_fereastra\$ DECLARE v_ora pg_catalog.time := (pg_catalog.transaction_timestamp() AT TIME ZONE '$AG_FEREASTRA_FUS')::pg_catalog.time; BEGIN
  IF NOT (v_ora OPERATOR(pg_catalog.>=) '$AG_FEREASTRA_DE'::pg_catalog.time OR v_ora OPERATOR(pg_catalog.<) '$AG_FEREASTRA_PANA'::pg_catalog.time) THEN
    RAISE EXCEPTION 'Livrare $NUME: PLAFON_EXTINS_FEREASTRA: ora serverului in $AG_FEREASTRA_FUS (%) e in afara ferestrei $AG_FEREASTRA_DE-$AG_FEREASTRA_PANA - plafonul extins ($AG_PLAFON_EXTINS_MS ms) se livreaza doar in afara orelor de lucru; refuz, nimic comis', v_ora; END IF;
  RAISE NOTICE 'PLAFON_EXTINS $NUME: plafon $AG_PLAFON_EXTINS_MS ms; ora serverului in $AG_FEREASTRA_FUS % in fereastra $AG_FEREASTRA_DE-$AG_FEREASTRA_PANA', v_ora;
END \$plafon_fereastra\$;
SQL
}

# GUC-urile contextului canonic (aceleasi verificate de garda ag_garda din blocul AG_CATALOG v2).
ag_guc_functie() {
  printf "SET quote_all_identifiers = off SET search_path = pg_catalog, pg_temp SET TimeZone = 'UTC' SET DateStyle = 'ISO, YMD'"
  printf " SET IntervalStyle = 'postgres' SET extra_float_digits = 1 SET bytea_output = 'hex' SET standard_conforming_strings = on"
  printf " SET lc_monetary = 'C'"
}
ag_guc_local() {
  printf '%s\n' "SET LOCAL quote_all_identifiers = off;" "SET LOCAL search_path = pg_catalog, pg_temp;" "SET LOCAL TimeZone = 'UTC';" \
    "SET LOCAL DateStyle = 'ISO, YMD';" "SET LOCAL IntervalStyle = 'postgres';" "SET LOCAL extra_float_digits = 1;" \
    "SET LOCAL bytea_output = 'hex';" "SET LOCAL standard_conforming_strings = on;" "SET LOCAL lc_monetary = 'C';"
}

# ag_bloc <MARCAJ> - textul dintre "-- >>> MARCAJ" si "-- <<< MARCAJ" (fiecare EXACT o data, linie intreaga), fara CR.
ag_bloc() {
  local m="$1" a b
  [ -f "$AG_V2_FISIER" ] || { echo "ag_bloc: lipseste $AG_V2_FISIER" >&2; return 3; }
  a="$(tr -d '\r' <"$AG_V2_FISIER" | grep -cxF -- "-- >>> $m" || true)"
  b="$(tr -d '\r' <"$AG_V2_FISIER" | grep -cxF -- "-- <<< $m" || true)"
  [ "$a" = 1 ] && [ "$b" = 1 ] || { echo "ag_bloc: marcajele $m nu apar exact o data ($a / $b)" >&2; return 3; }
  tr -d '\r' <"$AG_V2_FISIER" | awk -v a="-- >>> $m" -v b="-- <<< $m" '$0 == b { p = 0 } p { print } $0 == a { p = 1 }'
}

# ag_sql_global <relatie> - O interogare: global_md5, randuri. Codificare fara ambiguitati: pentru fiecare rand, in ordinea
# (familie, eticheta) COLLATE "C": lungime(familie) ":" familie lungime(eticheta) ":" eticheta amprenta (32 hex).
# Fara operatori (functii calificate), deci nu depinde de search_path. Set gol => global_md5 NULL (refuz la apelant).
ag_sql_global() {
  printf '%s' "SELECT pg_catalog.md5(pg_catalog.string_agg(pg_catalog.concat(pg_catalog.length(a.familie), ':', a.familie, pg_catalog.length(a.eticheta), ':', a.eticheta, a.amprenta), '' ORDER BY a.familie COLLATE \"C\", a.eticheta COLLATE \"C\")) AS global_md5, pg_catalog.count(*) AS randuri FROM $1 a"
}
# ag_sql_familii <relatie> - md5 pe familie (aceeasi codificare, fara familie), pentru diagnostic: CE familie difera.
ag_sql_familii() {
  printf '%s' "SELECT a.familie, pg_catalog.md5(pg_catalog.string_agg(pg_catalog.concat(pg_catalog.length(a.eticheta), ':', a.eticheta, a.amprenta), '' ORDER BY a.eticheta COLLATE \"C\")) AS md5, pg_catalog.count(*) AS randuri FROM $1 a GROUP BY a.familie"
}

# ag_sql_valid <tabel> <moment> - instructiuni plpgsql: randuri valide + etichete unice (altfel FULL JOIN-ul ar fi ambiguu).
# Text neschimbat: o trecere comuna (dublura + GLOBAL dintr-o
# sortare) a fost incercata si RETRASA la review (r1-r2, 17.11.2026): la limite de resurse sortarea putea esua INAINTEA
# refuzului randului invalid / al dublurii, cu alt mesaj. Ordinea refuzurilor ramane: invalid, dublura, apoi GLOBAL.
ag_sql_valid() {
  local t="$1" mo="$2"
  cat <<SQL
  IF EXISTS (SELECT 1 FROM $t a WHERE a.familie IS NULL OR a.eticheta IS NULL OR a.amprenta IS NULL
               OR a.familie !~ '^[a-z_]+\$' OR a.amprenta !~ '^[0-9a-f]{32}\$') THEN
    RAISE EXCEPTION 'AMPRENTA_GLOBALA_INVALIDA ($mo): rand fara familie / eticheta / amprenta valida - refuz, nimic comis'; END IF;
  SELECT string_agg(z.k, '; ' ORDER BY z.k COLLATE "C") INTO v_f FROM (
    SELECT a.familie || ' / ' || a.eticheta AS k FROM $t a GROUP BY a.familie, a.eticheta HAVING count(*) > 1) z;
  IF v_f IS NOT NULL THEN
    RAISE EXCEPTION 'AMPRENTA_GLOBALA_DUBLURA ($mo): etichete duble (%) - refuz, nimic comis', v_f; END IF;
SQL
}

# ag_tag - 16 hex aleatoare
ag_tag() { od -An -N8 -tx1 /dev/urandom | tr -d ' \n'; }

# ag_inainte <T> <md5_aprobat|-> - fisierul 2_ag_inainte.sql (stdout).
ag_inainte() {
  local T="$1" A="$2" cat_sql ses_sql cmp fam
  [[ "$T" =~ ^[0-9a-f]{16}$ ]] || { echo "ag_inainte: tag invalid" >&2; return 2; }
  [[ "$A" =~ ^([0-9a-f]{32}|-)$ ]] || { echo "ag_inainte: md5 aprobat invalid" >&2; return 2; }
  cat_sql="$(ag_bloc 'AG_CATALOG v2')" || return 3
  ses_sql="$(ag_bloc 'AG_SESIUNE v2')" || return 3
  # md5-ul pe familii (diagnostic, doar in mesaj): calculat doar unde se tipareste (citirea "-" / refuzul), acelasi text
  fam="  SELECT string_agg(f.familie || '=' || f.md5 || '/' || f.randuri, ', ' ORDER BY f.familie COLLATE \"C\") INTO v_f
    FROM ($(ag_sql_familii "pg_temp.ag_ina_$T")) f;"
  if [ "$A" = - ]; then
    cmp="$fam
  RAISE NOTICE 'AMPRENTA_GLOBALA_CITITA inainte: % (% randuri), calcul % ms, la % ms de la BEGIN; familii: %', v_g, v_n,
    round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), round(extract(epoch FROM clock_timestamp() - transaction_timestamp()) * 1000), v_f;
  RAISE NOTICE 'AMPRENTA_GLOBALA_CONTEXT server_version_num % rol %', current_setting('server_version_num'), current_user;"
  else
    cmp="  IF v_g IS DISTINCT FROM '$A' THEN
$fam
    RAISE EXCEPTION 'AMPRENTA_GLOBALA_INAINTE: GLOBAL % (% randuri) diferit de cel aprobat $A - catalogul nu mai e cel citit si revizuit (recitire baseline); familii acum: % - refuz inaintea artefactului, nimic comis', coalesce(v_g, 'NULL'), v_n, v_f;
  END IF;
  RAISE NOTICE 'AMPRENTA_GLOBALA inainte: % = aprobat (% randuri), calcul % ms, la % ms de la BEGIN', v_g, v_n,
    round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), round(extract(epoch FROM clock_timestamp() - transaction_timestamp()) * 1000);"
  fi
  cat <<SQL
CREATE FUNCTION pg_temp.ag_cat_$T() RETURNS TABLE (familie pg_catalog.text, eticheta pg_catalog.text, amprenta pg_catalog.text, detaliu pg_catalog.text)
LANGUAGE sql STABLE $(ag_guc_functie) AS \$ag_cat_$T\$
$cat_sql
\$ag_cat_$T\$;
CREATE TEMP TABLE ag_ses_$T AS
$ses_sql;
CREATE FUNCTION pg_temp.ag_inainte_$T() RETURNS void LANGUAGE plpgsql $(ag_guc_functie) AS \$ag_inainte_$T\$
DECLARE v_g text; v_n bigint; v_f text; v_t0 timestamptz := clock_timestamp();
BEGIN
  CREATE TEMP TABLE ag_ina_$T AS
    SELECT s.familie, s.eticheta, s.amprenta, s.detaliu FROM pg_temp.ag_ses_$T s
    UNION ALL SELECT c.familie, c.eticheta, c.amprenta, c.detaliu FROM pg_temp.ag_cat_$T() c;
$(ag_sql_valid "pg_temp.ag_ina_$T" inainte)
  SELECT g.global_md5, g.randuri INTO v_g, v_n FROM ($(ag_sql_global "pg_temp.ag_ina_$T")) g;
$cmp
END \$ag_inainte_$T\$;
DO \$ag_pas_$T\$ BEGIN PERFORM pg_temp.ag_inainte_$T(); END \$ag_pas_$T\$;
SQL
}

# ag_manifest_valid <fisier> - formatul manifestului, verificat local (inainte de orice conexiune). O linie pe obiect:
#   familie TAB eticheta TAB operatie TAB amprenta   (operatie: creat | schimbat | sters; amprenta: 32 hex, "-" la sters)
# Linii goale si comentarii "#" ignorate; CR final tolerat (checkout Windows). Refuz: alt format, backslash (textul
# runnerului din mesaj nu are backslash-uri), perechi familie + eticheta duble.
ag_manifest_valid() {
  local f="$1" l nr=0 re t=$'\t'
  re="^([a-z_]+)${t}(.+)${t}(creat|schimbat|sters)${t}([0-9a-f]{32}|-)\$"
  [ -f "$f" ] || { echo "manifest: lipseste $f" >&2; return 3; }
  if grep -q '\\' "$f"; then echo "manifest: contine backslash (nepermis)" >&2; return 3; fi
  if LC_ALL=C grep -q $'[\x01-\x08\x0b\x0c\x0e-\x1f]' "$f"; then echo "manifest: caractere de control (in afara de TAB / LF / CR)" >&2; return 3; fi
  while IFS= read -r l || [ -n "$l" ]; do
    nr=$((nr + 1)); l="${l%$'\r'}"
    [ -z "$l" ] || [ "${l:0:1}" = '#' ] && continue
    [[ "$l" =~ $re ]] || { echo "manifest: linia $nr nu are formatul familie TAB eticheta TAB operatie TAB amprenta" >&2; return 3; }
    if [ "${BASH_REMATCH[3]}" = sters ]; then [ "${BASH_REMATCH[4]}" = - ] || { echo "manifest: linia $nr: sters cere amprenta -" >&2; return 3; }
    else [ "${BASH_REMATCH[4]}" != - ] || { echo "manifest: linia $nr: ${BASH_REMATCH[3]} cere amprenta finala" >&2; return 3; }; fi
  done <"$f"
  if [ -n "$(tr -d '\r' <"$f" | grep -v '^#' | grep -v '^$' | awk -F'\t' '{ k = $1; for (i = 2; i <= NF - 2; i++) k = k FS $i; print k }' | sort | uniq -d)" ]; then
    echo "manifest: perechi familie + eticheta duble" >&2; return 3
  fi
}

# ag_dupa <T> <md5_aprobat|-> <manifest|-> - fisierul 4_ag_dupa.sql (stdout). Cu "-" la manifest: TIPARESTE diferenta
# (NOTICE L15_DIF, generatorul de manifest), altfel o compara EXACT cu manifestul.
ag_dupa() {
  local T="$1" A="$2" M="$3" integ man_lit verif
  [[ "$T" =~ ^[0-9a-f]{16}$ ]] || { echo "ag_dupa: tag invalid" >&2; return 2; }
  [[ "$A" =~ ^([0-9a-f]{32}|-)$ ]] || { echo "ag_dupa: md5 aprobat invalid" >&2; return 2; }
  integ=""
  [ "$A" = - ] || integ="  SELECT g.global_md5 INTO v_g FROM ($(ag_sql_global "pg_temp.ag_ina_$T")) g;
  IF v_g IS DISTINCT FROM '$A' THEN
    RAISE EXCEPTION 'AMPRENTA_GLOBALA_DUPA: fotografia de dinainte s-a schimbat in tranzactie (% <> aprobat $A) - refuz, nimic comis', coalesce(v_g, 'NULL'); END IF;"
  if [ "$M" = - ]; then
    man_lit="NULL"
    verif="  IF EXISTS (SELECT 1 FROM pg_temp.ag_dif_$T d WHERE strpos(d.eticheta, chr(10)) > 0 OR strpos(d.eticheta, chr(13)) > 0) THEN
    RAISE EXCEPTION 'AMPRENTA_GLOBALA_DUPA: eticheta cu CR / LF in diferenta - nu se poate scrie in manifest'; END IF;
  FOR r IN SELECT d.familie, d.eticheta, d.operatie, d.amprenta FROM pg_temp.ag_dif_$T d ORDER BY d.familie COLLATE \"C\", d.eticheta COLLATE \"C\" LOOP
    RAISE NOTICE 'L15_DIF %', concat(r.familie, chr(9), r.eticheta, chr(9), r.operatie, chr(9), r.amprenta);
  END LOOP;
  FOR r IN SELECT d.familie, d.eticheta, d.operatie, coalesce(b.detaliu, a.detaliu) AS detaliu
             FROM pg_temp.ag_dif_$T d
             LEFT JOIN pg_temp.ag_dup_$T b ON b.familie = d.familie AND b.eticheta = d.eticheta
             LEFT JOIN pg_temp.ag_ina_$T a ON a.familie = d.familie AND a.eticheta = d.eticheta
            ORDER BY d.familie COLLATE \"C\", d.eticheta COLLATE \"C\" LOOP
    RAISE NOTICE 'L15_DET %', concat(r.familie, chr(9), r.eticheta, chr(9), r.operatie, chr(9), CASE WHEN r.operatie = 'sters' THEN 'inainte' ELSE 'dupa' END, chr(9), r.detaliu);
  END LOOP;
  RAISE NOTICE 'L15_DIF_TOTAL % GLOBAL_DUPA % (% randuri), calcul % ms, la % ms de la BEGIN', v_nd, v_g, v_n,
    round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), round(extract(epoch FROM clock_timestamp() - transaction_timestamp()) * 1000);"
  else
    ag_manifest_valid "$M" || return 3
    if grep -qF "\$ag_man_$T\$" "$M"; then echo "ag_dupa: tag-ul apare in manifest" >&2; return 3; fi
    man_lit="\$ag_man_$T\$$(cat "$M")\$ag_man_$T\$"
    verif="  CREATE TEMP TABLE ag_man_$T AS
    SELECT x.nr, x.linie, regexp_match(x.linie, concat('^([a-z_]+)', chr(9), '(.+)', chr(9), '(creat|schimbat|sters)', chr(9), '([0-9a-f]{32}|-)\$')) AS m
      FROM regexp_split_to_table(replace(p_manifest, chr(13), ''), chr(10)) WITH ORDINALITY AS x(linie, nr)
     WHERE x.linie <> '' AND left(x.linie, 1) <> '#';
  SELECT string_agg(a.nr::text, ', ' ORDER BY a.nr) INTO v_f FROM pg_temp.ag_man_$T a
   WHERE a.m IS NULL OR (a.m[3] = 'sters') IS DISTINCT FROM (a.m[4] = '-');
  IF v_f IS NOT NULL THEN
    RAISE EXCEPTION 'AMPRENTA_GLOBALA_MANIFEST: linii invalide (%) - refuz, nimic comis', v_f; END IF;
  SELECT string_agg(z.k, '; ' ORDER BY z.k COLLATE \"C\") INTO v_f FROM (
    SELECT a.m[1] || ' / ' || a.m[2] AS k FROM pg_temp.ag_man_$T a GROUP BY a.m[1], a.m[2] HAVING count(*) > 1) z;
  IF v_f IS NOT NULL THEN
    RAISE EXCEPTION 'AMPRENTA_GLOBALA_MANIFEST: perechi duble (%) - refuz, nimic comis', v_f; END IF;
  SELECT count(*), string_agg(z.t, '; ' ORDER BY z.t COLLATE \"C\") INTO v_ne, v_f FROM (
    SELECT CASE WHEN m.familie IS NULL THEN 'NEDECLARAT ' || d.operatie || ' ' || d.eticheta || ' = ' || d.amprenta
                WHEN d.familie IS NULL THEN 'ABSENT ' || m.operatie || ' ' || m.eticheta
                ELSE 'ALTFEL ' || m.eticheta || ' (manifest ' || m.operatie || ' ' || m.amprenta || ', real ' || d.operatie || ' ' || d.amprenta || ')' END AS t
      FROM pg_temp.ag_dif_$T d
      FULL JOIN (SELECT a.m[1] AS familie, a.m[2] AS eticheta, a.m[3] AS operatie, a.m[4] AS amprenta FROM pg_temp.ag_man_$T a) m
        ON m.familie = d.familie AND m.eticheta = d.eticheta
     WHERE d.operatie IS DISTINCT FROM m.operatie OR d.amprenta IS DISTINCT FROM m.amprenta) z;
  IF v_ne > 0 THEN
    RAISE EXCEPTION 'AMPRENTA_GLOBALA_DUPA: % diferente fata de manifest (diferenta reala % randuri) - refuz, nimic comis: %', v_ne, v_nd, v_f; END IF;
  RAISE NOTICE 'AMPRENTA_GLOBALA dupa: % diferente = manifestul; GLOBAL dupa % (% randuri), calcul % ms, la % ms de la BEGIN', v_nd, v_g, v_n,
    round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), round(extract(epoch FROM clock_timestamp() - transaction_timestamp()) * 1000);"
  fi
  cat <<SQL
CREATE FUNCTION pg_temp.ag_dupa_$T(p_manifest pg_catalog.text) RETURNS void LANGUAGE plpgsql $(ag_guc_functie) AS \$ag_dupa_$T\$
DECLARE v_g text; v_n bigint; v_f text; v_nd bigint; v_ne bigint; v_t0 timestamptz := clock_timestamp(); r record;
BEGIN
$integ
  CREATE TEMP TABLE ag_dup_$T AS
    SELECT s.familie, s.eticheta, s.amprenta, s.detaliu FROM pg_temp.ag_ses_$T s
    UNION ALL SELECT c.familie, c.eticheta, c.amprenta, c.detaliu FROM pg_temp.ag_cat_$T() c;
$(ag_sql_valid "pg_temp.ag_dup_$T" dupa)
  SELECT g.global_md5, g.randuri INTO v_g, v_n FROM ($(ag_sql_global "pg_temp.ag_dup_$T")) g;
  CREATE TEMP TABLE ag_dif_$T AS
    SELECT coalesce(b.familie, a.familie) AS familie, coalesce(b.eticheta, a.eticheta) AS eticheta,
           CASE WHEN a.eticheta IS NULL THEN 'creat' WHEN b.eticheta IS NULL THEN 'sters' ELSE 'schimbat' END AS operatie,
           coalesce(b.amprenta, '-') AS amprenta
      FROM pg_temp.ag_ina_$T a FULL JOIN pg_temp.ag_dup_$T b ON b.familie = a.familie AND b.eticheta = a.eticheta
     WHERE a.amprenta IS DISTINCT FROM b.amprenta;
  SELECT count(*) INTO v_nd FROM pg_temp.ag_dif_$T;
$verif
END \$ag_dupa_$T\$;
DO \$ag_pas_$T\$ BEGIN PERFORM pg_temp.ag_dupa_$T($man_lit); END \$ag_pas_$T\$;
DROP FUNCTION pg_temp.ag_dupa_$T(pg_catalog.text), pg_temp.ag_inainte_$T(), pg_temp.ag_cat_$T();
DROP TABLE pg_temp.ag_ses_$T, pg_temp.ag_ina_$T, pg_temp.ag_dup_$T, pg_temp.ag_dif_$T;
SQL
  [ "$M" = - ] || printf 'DROP TABLE pg_temp.ag_man_%s;\n' "$T"
}
