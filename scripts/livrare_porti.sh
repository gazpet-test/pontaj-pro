# shellcheck shell=bash
# ============================================================================
# GARDA PORTILOR in runnerul de migrari (runda 21, refacerea PR #1378; incarcata de scripts/livrare_migrare.sh).
# Regula: nicio migrare livrata prin runner nu trece o poarta din verde in rosu si nu adauga lipsuri noi unei porti deja rosii,
# fara o exceptie declarata EXACT (poarta + motiv). La orice abatere: refuz in tranzactie, nimic comis (reconcilierea da 10).
#
# CE E O POARTA (o singura definitie, L19): o functie din schema public al carei nume respecta PORTI_RE, fara argumente, care
# intoarce text[] (lista lipsurilor; {} = verde). Azi: fn_izo_porti_lipsa, fn_izo_porti_e3_lipsa, fn_izo_porti_e3b_lipsa,
# fn_izo_porti_e4_lipsa, fn_izo_porti_e4b_lipsa, fn_portal_porti_lipsa, fn_portal_porti_lipsa_1b, fn_portal_porti_lipsa_f1,
# fn_portal_porti_lipsa_f1c, fn_portal_porti_lipsa_erp; orice poarta noua cu acelasi tipar intra automat (ex. fn_probe_porti_lipsa).
# Porțile se DESCOPERA in catalog la fiecare evaluare: garda nu depinde de niciun registru sau tabel din baza (migrarea
# 20270309a, alarma, foloseste ACELASI corp de evaluare: testul de paritate src/portiGarda.test.js).
#
# EVALUAREA (pg_temp.porti_eval_<T>(), corpul PORTI_EVAL_CORP, identic in 20270309a): pentru fiecare NUME de poarta din catalog,
# randuri (functie, element): 'PORTI_GARDA:prezenta' (numele exista, oricare ar fi forma — r2: disparitia unei porti supraincarcate
# se vede), apoi fiecare lipsa (DISTINCT); marcaje pentru ce nu e verde fara sa fie o lipsa: 'PORTI_GARDA:forma neasteptata ...'
# (supraincarcata / cu argumente / alt tip / VOLATILE — r2: poarta trebuie sa fie STABLE, ca toate interogarile ei sa foloseasca
# snapshot-ul instructiunii), 'PORTI_GARDA:eroare <SQLSTATE>' (exceptia portii, prinsa; r2: DOAR codul, fara textul brut al
# erorii, care nu se persista / afiseaza — L10; diagnosticul = apelul direct al portii), 'PORTI_GARDA:rezultat NULL',
# 'PORTI_GARDA:element NULL' (L18: NULL nu e verde).
#
# PASII (fisiere generate, tag aleator <T>: artefactul, fixat inainte, nu le poate numi obiectele):
#   inainte   fotografia (functie, element) + amprenta istoricului supabase_migrations (numar + md5 pe versiune/nume);
#             FARA plafon: 2_porti_inainte.sql, in tranzactia livrarii, dupa 1_pre (lock consultativ, tinta, istoric, marcaj);
#             CU plafon:   01_porti_inainte.sql, pe ACEEASI conexiune, INAINTEA lui 00_sesiune.sql: SET transaction_timeout = 0,
#                          tranzactie proprie (READ COMMITTED, lock consultativ, fotografia in tabele temporare de sesiune), COMMIT
#                          => fotografia NU consuma plafonul livrarii (verdictul Jakarinos 20.12 pe #1378, P1).
#             r2 (Jakarinos r1 P1): fotografia si amprenta istoricului se iau in ACEEASI instructiune (un singur snapshot), deci un
#             scriitor care nu foloseste lock-ul runnerului si comite in timpul evaluarii nu poate fi vazut intr-una si nu in cealalta.
#   dupa      4_porti_dupa.sql, imediat dupa copie (+ despartitorul), inaintea inregistrarii (3_inreg) si a pasilor L15 / garzii
#             finale: cere fotografia (PORTI_FARA_INAINTE); cere track_counts = on (PORTI_FARA_CONTOARE); SET CONSTRAINTS ALL
#             IMMEDIATE (r2: evenimentele amanate ruleaza inaintea evaluarii, pe ambele cai); r5: refuza daca livrarea (inclusiv
#             golirea) a scris in vreun tabel cu trigger amanabil ne-intern (contoarele tranzactiei) = PORTI_REAMANARE: fara
#             astfel de scrieri nu exista evenimente amanate ne-interne, deci nimic nu se poate reamana dupa evaluare; reevalueaza portile + amprenta istoricului (aceeasi instructiune); cere aceeasi amprenta
#             (PORTI_ISTORIC_SCHIMBAT: alta livrare INREGISTRATA a comis intre cele doua instructiuni) si compara:
#               nou = element dupa (fara 'prezenta') absent inainte, plus 'functia portii a disparut' pentru o poarta prezenta
#               inainte si absenta dupa. Nou pe o poarta neexceptata => PORTI_ROSII_NOI (refuz); poarta exceptata fara nimic
#               nou => PORTI_EXCEPTIE_NEFOLOSITA (refuz: exceptia trebuie sa fie exact ce s-a revizuit); nou pe poarta
#               exceptata => NOTICE PORTI_EXCEPTIE cu motivul (in jurnalul livrarii).
#             Apoi sterge obiectele temporare. Evaluarea „dupa” e in plafon (tine lock-urile migrarii: timpul ei e al livrarii).
# EXCEPTIA: --permite-porti-rosii fn_a[,fn_b] + --motiv-porti-rosii "<motiv>" (impreuna, cate o data; numele = PORTI_RE, fara
#   dubluri; motivul: >= 10 caractere non-spatiu, <= 500, fara caractere de control, backslash sau „$”). Acordul owner-ului pentru
#   exceptie se da inainte, ca pentru livrare; runnerul doar o aplica exact si o scrie in jurnal.
# SCRIITORII COORDONATI: doar livrarile prin acest runner tin lock-ul consultativ 'gazpet.livrare_migrare' pana la COMMIT. Orice
#   alt scriitor (CLI, apply_migration, DDL manual) NU e blocat; garda il prinde doar daca INREGISTREAZA o migrare intre cele doua
#   evaluari (amprenta istoricului) sau daca efectul lui apare in evaluarea „dupa” ca lipsa noua.
# LIMITE (declarate): (1) DDL / scrieri NEINREGISTRATE in istoric, comise intre fotografie si evaluarea „dupa”, nu sunt vazute de
#   amprenta istoricului; (2) o poarta slabita de migrare (functia rescrisa sa intoarca mai putin) nu e „inrosire” — o prinde
#   amprenta globala L15 DOAR cand livrarea o foloseste (--amprenta-globala), altfel doar review-ul; (3) o poarta care da eroare deja
#   inainte ramane „rosie deja”: o schimbare in ea se vede doar daca se schimba codul erorii (SQLSTATE); (4) exceptia e exacta la
#   nivel de POARTA, nu de lipsa: orice lipsa noua a unei porti exceptate e acceptata (si scrisa in jurnal); (5) o migrare care scrie
#   intr-un tabel cu trigger amanabil propriu (azi: red_raspunsuri, Redari) NU se poate livra prin runner (refuz) — se discuta separat;
#   scrierile de dupa verificare (doar inregistrarea in istoric, fara triggere amanabile) nu sunt acoperite; (6) un artefact rau-intentionat poate altera tabelele temporare ale sesiunii (garda de PROTOCOL, ca L15 v2), nu
#   autorizatie; (7) calea cu plafon cere pooler in mod sesiune (cel in mod tranzactie pierde obiectele temporare => PORTI_FARA_INAINTE);
#   (8) cerinta STABLE nu e tranzitiva: o poarta STABLE care cheama un helper VOLATILE iese din snapshot-ul instructiunii — dependentele
#   portilor raman de revizuit (azi: portile Izometrie / portal, revizuite in PR-urile lor).
# Fara optiunile de exceptie: garda ruleaza mereu (nu exista optiune de a o sari).
# ============================================================================

# Tiparul numelor de porti (SQL ~ si bash =~, aceeasi expresie ERE; o singura definitie, L19).
PORTI_RE='^fn_[a-z0-9]+_porti(_[a-z0-9]+)?_lipsa(_[a-z0-9]+)?$'


# porti_tag — 16 hex aleatori (ca reg_ / lm_ / ag_ din runner)
porti_tag() { od -An -N8 -tx1 /dev/urandom | tr -d ' \n'; }

# porti_optiuni_ok <lista> <motiv> — validarea locala a exceptiei (inaintea oricarei conexiuni); mesaj + cod 2 la refuz.
porti_optiuni_ok() {
  local lista="$1" motiv="$2" f fara a=() vazute=","
  [ -n "$lista$motiv" ] || return 0
  if [ -z "$lista" ] || [ -z "$motiv" ]; then echo "--permite-porti-rosii si --motiv-porti-rosii se folosesc IMPREUNA (exceptia = porti exacte + motiv)"; return 2; fi
  [[ "$lista" =~ ^[a-z0-9_]+(,[a-z0-9_]+)*$ ]] || { echo "--permite-porti-rosii: nume de functii-poarta separate prin virgula, fara spatii: '$lista'"; return 2; }
  IFS=, read -r -a a <<<"$lista"
  for f in "${a[@]}"; do
    [[ "$f" =~ $PORTI_RE ]] || { echo "--permite-porti-rosii: '$f' nu e un nume de poarta (tiparul $PORTI_RE)"; return 2; }
    [[ "$vazute" != *",$f,"* ]] || { echo "--permite-porti-rosii: '$f' apare de doua ori"; return 2; }
    vazute="$vazute$f,"
  done
  fara="${motiv//[[:space:]]/}"
  [ "${#fara}" -ge 10 ] || { echo "--motiv-porti-rosii: motivul are sub 10 caractere (fara spatii)"; return 2; }
  [ "${#motiv}" -le 500 ] || { echo "--motiv-porti-rosii: motivul depaseste 500 de caractere"; return 2; }
  if [[ "$motiv" == *[[:cntrl:]]* || "$motiv" == *'\'* || "$motiv" == *'$'* ]]; then
    echo "--motiv-porti-rosii: motivul nu poate contine caractere de control, backslash sau \$"; return 2
  fi
  return 0
}

# PORTI_EVAL_CORP — corpul functiei de evaluare (identic, octet cu octet, cu corpul fn_porti_evalueaza din 20270309a).
PORTI_EVAL_CORP="
DECLARE r record; v text[];
BEGIN
  FOR r IN SELECT p.proname::text AS n, count(*) AS k,
                  bool_and(p.pronargs = 0 AND p.prokind = 'f' AND NOT p.proretset AND p.prorettype = 'text[]'::regtype
                           AND p.provolatile IN ('s', 'i')) AS forma
             FROM pg_catalog.pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '$PORTI_RE'
            GROUP BY p.proname ORDER BY p.proname COLLATE \"C\"
  LOOP
    functie := r.n;
    element := 'PORTI_GARDA:prezenta'; RETURN NEXT;
    IF r.k <> 1 OR NOT r.forma THEN
      element := 'PORTI_GARDA:forma neasteptata (' || r.k || ' functii cu acest nume; ceruta: una, fara argumente, STABLE, intoarce text[])';
      RETURN NEXT; CONTINUE;
    END IF;
    BEGIN
      EXECUTE format('SELECT public.%I()', r.n) INTO v;
    EXCEPTION WHEN OTHERS THEN
      element := 'PORTI_GARDA:eroare ' || SQLSTATE; RETURN NEXT; CONTINUE;
    END;
    IF v IS NULL THEN element := 'PORTI_GARDA:rezultat NULL'; RETURN NEXT; CONTINUE; END IF;
    FOR element IN SELECT DISTINCT coalesce(x.e, 'PORTI_GARDA:element NULL') FROM unnest(v) AS x(e) LOOP
      RETURN NEXT;
    END LOOP;
  END LOOP;
END
"

# porti_eval_sql <T> — CREATE FUNCTION pg_temp.porti_eval_<T>() (doar citire; INVOKER: drepturile rolului de livrare)
porti_eval_sql() {
  local T="$1"
  printf 'CREATE FUNCTION pg_temp.porti_eval_%s() RETURNS TABLE (functie text, element text)\n' "$T"
  printf 'LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $porti_eval_%s$%s$porti_eval_%s$;\n' "$T" "$PORTI_EVAL_CORP" "$T"
}

# r6-r7 (Jakarinos r5-r6 P1): contoarele tranzactiei (regula reamanarii) sunt garantate DOAR daca nimic din sesiune nu poate opri
# track_counts. Parametrul e PGC_SUSET: il pot schimba doar superuser-ii si rolurile cu drept explicit pe el (pg_parameter_acl).
# Conditia, la nivel de CLUSTER (nu a rolului curent; un rol atins prin SET ROLE fara mostenire ar ocoli o verificare pe current_user):
#   track_counts = on; NICIUN rol nu are drept explicit pe track_counts (ACL-ul parametrului gol); sesiunea (session_user si
#   current_user) nu poate deveni, pe nicio cale de apartenenta, un superuser; nicio functie nu are track_counts in configuratie.
# Verificata la fotografie (inainte) si inaintea golirii (dupa migrare): un drept / o apartenenta de superuser se poate acorda doar
# de un superuser (sau de cineva cu GRANT OPTION, exclus de ACL-ul gol), deci nu apare si nu dispare in tranzactie fara cod privilegiat.
PORTI_CONTOARE_SIGURE="(pg_catalog.current_setting('track_counts') = 'on'
     AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_parameter_acl a, pg_catalog.aclexplode(a.paracl) x WHERE a.parname = 'track_counts')
     AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolsuper
                      AND (pg_catalog.pg_has_role(session_user, r.oid, 'MEMBER') OR pg_catalog.pg_has_role(current_user, r.oid, 'MEMBER')))
     AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p, unnest(p.proconfig) AS g(c) WHERE lower(g.c) LIKE 'track%counts=%'))"
# Contoarele conteaza doar daca exista triggere amanabile ne-interne (fara ele nu exista evenimente ne-interne de reamanat); un trigger
# creat de migrare e vazut de verificarea de dupa. Refuzul = exista unul SI contoarele nu sunt garantate.
PORTI_CONTOARE_REFUZ="(EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgdeferrable AND NOT t.tgisinternal) AND NOT $PORTI_CONTOARE_SIGURE)"
PORTI_CONTOARE_MESAJ="PORTI_FARA_CONTOARE: exista triggere amanabile proprii, dar contoarele tranzactiei nu sunt garantate (track_counts nu e on, un rol are drept explicit pe el, sesiunea poate deveni superuser sau o functie il seteaza) - refuz, nimic comis"

# amprenta istoricului (numar + md5 pe versiune/nume, ordine C): o livrare intrata intre fotografie si tranzactie o schimba
PORTI_ISTORIC="(SELECT count(*)::text || ':' || md5(coalesce(string_agg(m.version || '/' || coalesce(m.name, ''), ',' ORDER BY m.version COLLATE \"C\"), '')) FROM supabase_migrations.schema_migrations m)"

# porti_inainte_sql <T> <tranzactie|separat> — fotografia de dinainte.
#   tranzactie: in tranzactia livrarii (fara plafon), tabele ON COMMIT DROP;
#   separat:    tranzactie proprie inaintea celei plafonate, pe aceeasi conexiune; tabelele raman pe sesiune pana la pasul „dupa”.
porti_inainte_sql() {
  local T="$1" mod="$2" oc=""
  case "$mod" in
    tranzactie) oc=" ON COMMIT DROP" ;;
    separat)
      printf 'SET transaction_timeout = 0;\n'
      printf 'BEGIN;\n'
      printf 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED;\n'
      printf "SET LOCAL lock_timeout = '120s';\n"
      printf "SELECT pg_advisory_xact_lock(hashtext('gazpet.livrare_migrare'));\n" ;;
    *) echo "porti_inainte_sql: mod invalid $mod" >&2; return 2 ;;
  esac
  # r7: contoarele garantate si la fotografie (o apartenenta / un drept nu poate aparea si disparea in tranzactie fara cod privilegiat)
  printf 'DO $porti_contoare_%s$ BEGIN IF %s THEN RAISE EXCEPTION %s; END IF; END $porti_contoare_%s$;\n' "$T" "$PORTI_CONTOARE_REFUZ" "'$PORTI_CONTOARE_MESAJ'" "$T"
  porti_eval_sql "$T"
  # r2 (Jakarinos r1 P1): fotografia si amprenta istoricului in ACEEASI instructiune = acelasi snapshot (evaluarea e STABLE si cere
  # porti STABLE: interogarile lor folosesc snapshot-ul instructiunii). Un rand garantat (LEFT JOIN) chiar fara nicio poarta.
  printf 'CREATE TEMP TABLE porti_ina_%s%s AS SELECT a.amprenta, f.functie, f.element FROM (SELECT %s AS amprenta) a LEFT JOIN LATERAL pg_temp.porti_eval_%s() f ON true;\n' "$T" "$oc" "$PORTI_ISTORIC" "$T"
  printf 'CREATE TEMP TABLE porti_leg_%s%s AS SELECT DISTINCT b.amprenta FROM pg_temp.porti_ina_%s b;\n' "$T" "$oc" "$T"
  printf 'DO $porti_ina_%s$ DECLARE v_n integer; v_r text; BEGIN\n' "$T"
  printf "  SELECT count(*) FILTER (WHERE b.element = 'PORTI_GARDA:prezenta'), string_agg(DISTINCT b.functie, ', ') FILTER (WHERE b.element <> 'PORTI_GARDA:prezenta')\n"
  printf '    INTO v_n, v_r FROM pg_temp.porti_ina_%s b;\n' "$T"
  printf "  RAISE NOTICE 'PORTI_INAINTE: %% porti evaluate; rosii deja (nu blocheaza, dar nu pot primi lipsuri noi): %%', v_n, coalesce(v_r, 'niciuna');\n"
  printf 'END $porti_ina_%s$;\n' "$T"
  [ "$mod" = tranzactie ] || printf 'COMMIT;\n'
}

# porti_dupa_sql <T> <lista_exceptate|""> <motiv|""> — comparatia de dupa migrare (vezi antetul) + curatenia.
porti_dupa_sql() {
  local T="$1" lista="$2" motiv="$3" perm="'{}'::text[]" mot="NULL::text" f a=() sep=""
  if [ -n "$lista" ]; then
    # numele sunt deja validate (PORTI_RE: doar [a-z0-9_]) si motivul (fara $, backslash, control) de porti_optiuni_ok
    IFS=, read -r -a a <<<"$lista"
    perm="ARRAY["; for f in "${a[@]}"; do perm="$perm$sep'$f'"; sep=", "; done; perm="$perm]::text[]"
    mot="\$porti_motiv_$T\$$motiv\$porti_motiv_$T\$"
  fi
  printf 'DO $porti_cere_%s$ DECLARE v_t text; BEGIN\n' "$T"
  printf "  IF to_regclass('pg_temp.porti_ina_%s') IS NULL OR to_regclass('pg_temp.porti_leg_%s') IS NULL OR to_regprocedure('pg_temp.porti_eval_%s()') IS NULL THEN\n" "$T" "$T" "$T"
  printf "    RAISE EXCEPTION 'PORTI_FARA_INAINTE: fotografia portilor de dinainte lipseste din sesiune - refuz, nimic comis'; END IF;\n"
  # r2 (Jakarinos r1 P1): efectele triggerelor AMANATE (si preexistente) intra in evaluare: SET CONSTRAINTS ALL IMMEDIATE inainte de ea
  # (dupa copie nu mai ruleaza cod al migrarii, deci rezultatul = cel de la COMMIT). Un trigger amanabil care REAMANA evenimente
  # (functia lui contine SET CONSTRAINTS) ar putea lasa efecte dupa evaluare => refuz fail-closed (indirectarile: limita declarata).
  # r5 (Jakarinos r2-r4 P1): fara analiza de text si fara lista alba (corpurile, dependentele, rezolvarea apelurilor nu se pot fixa
  # complet). Faptul de baza: un eveniment AMANAT al unui trigger ne-intern exista doar daca tabelul lui a fost scris in tranzactie.
  # Deci: golirea (SET CONSTRAINTS ALL IMMEDIATE), APOI refuz daca vreun tabel cu trigger amanabil ne-intern are scrieri in tranzactia
  # curenta (contoarele pg_stat_get_xact_*, si cele scrise in timpul golirii; o reamanare ar lasa evenimente doar pe astfel de tabele).
  # Contoarele cer track_counts = on (altfel refuz). Triggerele INTERNE amanabile (FK / UNIQUE) au functii C ale PostgreSQL, nu reamana.
  printf "  IF %s THEN\n" "$PORTI_CONTOARE_REFUZ"
  printf "    RAISE EXCEPTION '%s'; END IF;\n" "$PORTI_CONTOARE_MESAJ"
  printf '  SET CONSTRAINTS ALL IMMEDIATE;\n'
  printf "  SELECT string_agg(DISTINCT c.oid::regclass::text, ', ') INTO v_t FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid\n"
  printf "   WHERE t.tgdeferrable AND NOT t.tgisinternal\n"
  printf "     AND pg_catalog.pg_stat_get_xact_tuples_inserted(c.oid) + pg_catalog.pg_stat_get_xact_tuples_updated(c.oid) + pg_catalog.pg_stat_get_xact_tuples_deleted(c.oid) > 0;\n"
  printf "  IF v_t IS NOT NULL THEN\n"
  printf "    RAISE EXCEPTION 'PORTI_REAMANARE: livrarea a scris in tabele cu triggere amanabile proprii (%%) - efectele lor ar putea urma dupa verificarea portilor - refuz, nimic comis', v_t; END IF;\n"
  printf 'END $porti_cere_%s$;\n' "$T"
  # aceeasi instructiune: evaluarea de dupa + amprenta istoricului (acelasi snapshot, ca la fotografie)
  printf 'CREATE TEMP TABLE porti_dup_%s ON COMMIT DROP AS SELECT a.amprenta, f.functie, f.element FROM (SELECT %s AS amprenta) a LEFT JOIN LATERAL pg_temp.porti_eval_%s() f ON true;\n' "$T" "$PORTI_ISTORIC" "$T"
  printf 'DO $porti_dupa_%s$\n' "$T"
  printf 'DECLARE c_perm CONSTANT text[] := %s; c_motiv CONSTANT text := %s;\n' "$perm" "$mot"
  printf '  v_f text[]; v_e text[]; v_noi text; v_ex text; v_nefol text; v_r text; v_n integer;\n'
  printf 'BEGIN\n'
  printf '  IF (SELECT array_agg(DISTINCT l.amprenta) FROM pg_temp.porti_leg_%s l) IS DISTINCT FROM (SELECT array_agg(DISTINCT d.amprenta) FROM pg_temp.porti_dup_%s d) THEN\n' "$T" "$T"
  printf "    RAISE EXCEPTION 'PORTI_ISTORIC_SCHIMBAT: alta migrare a fost inregistrata intre fotografia portilor si livrare - refuz, nimic comis; reluati livrarea'; END IF;\n"
  printf '  SELECT coalesce(array_agg(z.functie ORDER BY z.functie COLLATE "C", z.el COLLATE "C"), %s), coalesce(array_agg(z.el ORDER BY z.functie COLLATE "C", z.el COLLATE "C"), %s)\n' "'{}'" "'{}'"
  printf '    INTO v_f, v_e FROM (\n'
  printf "      SELECT DISTINCT d.functie, d.element AS el FROM pg_temp.porti_dup_%s d\n" "$T"
  printf "       WHERE d.element <> 'PORTI_GARDA:prezenta'\n"
  printf '         AND NOT EXISTS (SELECT 1 FROM pg_temp.porti_ina_%s b WHERE b.functie = d.functie AND b.element = d.element)\n' "$T"
  printf '      UNION\n'
  printf "      SELECT b.functie, 'PORTI_GARDA:functia portii a disparut' FROM pg_temp.porti_ina_%s b\n" "$T"
  printf "       WHERE b.element = 'PORTI_GARDA:prezenta'\n"
  printf "         AND NOT EXISTS (SELECT 1 FROM pg_temp.porti_dup_%s d WHERE d.functie = b.functie AND d.element = 'PORTI_GARDA:prezenta')) z;\n" "$T"
  printf '  FOR i IN 1 .. coalesce(array_length(v_f, 1), 0) LOOP\n'
  printf "    IF v_f[i] = ANY (c_perm) THEN v_ex := concat_ws('; ', v_ex, v_f[i] || ': ' || v_e[i]);\n"
  printf "    ELSE v_noi := concat_ws('; ', v_noi, v_f[i] || ': ' || v_e[i]); END IF;\n"
  printf '  END LOOP;\n'
  printf "  SELECT string_agg(p.n, ', ' ORDER BY p.n) INTO v_nefol FROM unnest(c_perm) AS p(n) WHERE NOT (p.n = ANY (v_f));\n"
  printf "  SELECT count(*) FILTER (WHERE d.element = 'PORTI_GARDA:prezenta'), string_agg(DISTINCT d.functie, ', ') FILTER (WHERE d.element <> 'PORTI_GARDA:prezenta')\n"
  printf '    INTO v_n, v_r FROM pg_temp.porti_dup_%s d;\n' "$T"
  printf "  RAISE NOTICE 'PORTI_DUPA: %% porti evaluate dupa migrare; rosii: %%', v_n, coalesce(v_r, 'niciuna');\n"
  printf "  IF v_noi IS NOT NULL THEN\n"
  printf "    RAISE EXCEPTION 'PORTI_ROSII_NOI: migrarea inroseste porti (din verde in rosu sau lipsuri noi), fara exceptie declarata: %% - refuz, nimic comis', left(v_noi, 4000); END IF;\n"
  printf "  IF v_nefol IS NOT NULL THEN\n"
  printf "    RAISE EXCEPTION 'PORTI_EXCEPTIE_NEFOLOSITA: exceptia declara porti care NU se inrosesc in aceasta livrare: %% - refuz, nimic comis (exceptia trebuie sa fie exact ce s-a revizuit)', v_nefol; END IF;\n"
  printf "  IF v_ex IS NOT NULL THEN\n"
  printf "    RAISE NOTICE 'PORTI_EXCEPTIE: porti inrosite cu exceptie declarata: %%; motiv: %%', left(v_ex, 4000), c_motiv; END IF;\n"
  printf 'END $porti_dupa_%s$;\n' "$T"
  printf 'DROP TABLE pg_temp.porti_dup_%s, pg_temp.porti_ina_%s, pg_temp.porti_leg_%s;\n' "$T" "$T" "$T"
  printf 'DROP FUNCTION pg_temp.porti_eval_%s();\n' "$T"
}
