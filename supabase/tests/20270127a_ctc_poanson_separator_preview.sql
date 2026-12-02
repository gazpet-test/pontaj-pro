-- PREVIEW READ-ONLY pentru PRODUCTIE inaintea migrarii 20270127a (CTC S9a+: „;” devine separator de poanson). NIMIC scris: o tranzactie
-- REPEATABLE READ READ ONLY cu ROLLBACK. Il ruleaza chat-ul (psql -X -v ON_ERROR_STOP=1 -f <fisier> > ...), iesirea merge in raportul probei.
-- Ce arata: (0) istoricul, ca 20270126a e aplicata si versiunea 20270127 e libera; (1) cele doua functii = EXACT starea ceruta de $pre$ (corp, atribute,
-- drepturi, comentarii; coloana „egal” = t peste tot) si dependentele lor (doar CHECK-urile S9a); (2) celulele de poanson din izo_suduri: cate contin „;”,
-- cate se desfac azi / dupa migrare, si ca nicio celula FARA „;” nu se schimba (astepta 0); (3) formele distincte ale celulelor cu „;” si cum ar iesi
-- desfacute (codurile de poanson nu sunt date personale: titularii apar doar prin registru, nu aici; iesirea merge DOAR in raportul intern din paw-data,
-- nu in repo); (4) sesiunile active. Sectiunea 1b = inchiderea si consumatorii, acelasi calcul ca blocul CONSUMATORI din migrare.
-- Regula de dupa migrare e scrisa aici INLINE (separatoarele '[/,+;[:space:]]+', capetele E'/,+; \t\r\n'), identic cu corpul livrat; functia de azi da „azi”.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = public, pg_temp;

\echo === 0. istoricul din 20270120 incoace; 20270126a aplicata (astepta t); versiunea 20270127 libera (astepta f)
SELECT (SELECT string_agg(version || ' ' || name, ', ' ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version >= '20270120000000') AS istoric_din_20270120,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270126120000' OR name LIKE '20270126a%') AS s9a_in_istoric,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270127120000' OR name LIKE '20270127a%') AS versiunea_20270127_folosita,
       current_setting('server_version_num')::int AS server_version_num;

\echo === 1. cele doua functii: starea ceruta de $pre$ (egal = t pe fiecare coloana)
SELECT a.semnatura,
       md5(replace(p.prosrc, chr(13), '')) = a.corp AS corp_egal,
       (l.lanname = 'sql' AND p.prokind = 'f' AND NOT p.prosecdef AND p.provolatile = 'i' AND p.proparallel = 's' AND NOT p.proisstrict AND NOT p.proleakproof
        AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres' AND pg_get_function_result(p.oid) = a.intoarce) AS atribute_egal,
       (SELECT string_agg(x.d, ', ' ORDER BY x.d COLLATE "C") FROM (
          SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
            FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) x) = 'authenticated:EXECUTE, postgres:EXECUTE' AS drepturi_egal,
       md5(coalesce(obj_description(p.oid, 'pg_proc'), '')) = a.comentariu AS comentariu_egal
  FROM (VALUES ('public.fn_ctc_sudare_optiuni()', '7c5544a407e0c1d32ca97665f3cb8021', 'jsonb', 'aae0d225238b379c98305953fafa5f6d'),
               ('public.fn_ctc_poansoane_parseaza(text)', 'f4b722df5df6d79d56875fe6316805e8', 'text[]', '2bfa58bed419c3b44096b2c9bd2b2409')) a(semnatura, corp, intoarce, comentariu)
  LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang;
SELECT md5(public.fn_ctc_sudare_optiuni()::text) = '214ba0e2588f376d3c63298de0b201c1' AS listele_egal,
       public.fn_ctc_sudare_optiuni() ->> 'poanson_separatori' AS separatori_azi;
\echo === 1b. inchiderea (functiile care cheama listele / desfacerea, tranzitiv) si consumatorii persistenti = cele revizuite de $pre$ (inchidere_egal = t, consumatori_egal = t)
-- acelasi calcul ca blocul CONSUMATORI din migrare, doar citire (DO fara scrieri, in tranzactia READ ONLY); listele complete in NOTICE
-- runda 2: exceptia U& revizuita (fn_izo_porti_lipsa(), U&" doar ca text: comentariu + regex-ul portii) ca in $pre$; NOTICE-ul „corpuri cu U&” arata toate corpurile cu U&"
-- si daca exceptia se potriveste; inchidere_trunchiata = t daca bucla s-a oprit la plafonul de 40 (lista din NOTICE e atunci partiala)
DO $c$
DECLARE v_inch oid[] := ARRAY[to_regprocedure('public.fn_ctc_sudare_optiuni()'), to_regprocedure('public.fn_ctc_poansoane_parseaza(text)')]; v_nou oid[]; v_re text; v_a text; v_b text; v_u text; v_trunc boolean := false;
BEGIN
  LOOP
    SELECT '\m(' || string_agg(DISTINCT regexp_replace(q.proname::text, '([^A-Za-z0-9_])', '\\\1', 'g'), '|') || ')\M' INTO v_re FROM pg_proc q WHERE q.oid = ANY (v_inch);
    SELECT array_agg(p.oid) INTO v_nou FROM pg_proc p
     WHERE p.oid <> ALL (v_inch)
       AND (p.prosrc ~* v_re
            OR (p.prosrc ~* 'U&"' AND p.pronamespace::regnamespace::text || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')=' || md5(replace(p.prosrc, chr(13), ''))
                                      NOT IN ('public.fn_izo_porti_lipsa()=23da4c3c9e4639f3600197f3d7b88977'))
            OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid
                                          AND d.refclassid = 'pg_proc'::regclass AND d.refobjid = ANY (v_inch)));
    EXIT WHEN v_nou IS NULL;
    v_inch := v_inch || v_nou;
    -- runda 2: același plafon ca $pre$; depășirea se ANUNȚĂ (inchidere_trunchiata = t), nu se mai confundă cu o închidere completă
    IF cardinality(v_inch) > 40 THEN v_trunc := true; EXIT; END IF;
  END LOOP;
  -- corpurile cu U&" (toate, orice schemă) și dacă excepția revizuită se potrivește (excepție_egal = t: exact fn_izo_porti_lipsa() cu corpul revizuit)
  SELECT count(*) || ':' || coalesce(string_agg(x.s, ', ' ORDER BY x.s COLLATE "C"), '-') INTO v_u FROM (
    SELECT p.pronamespace::regnamespace::text || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')=' || md5(replace(p.prosrc, chr(13), '')) AS s
      FROM pg_proc p WHERE p.prosrc ~* 'U&"') x;
  RAISE NOTICE 'corpuri cu U&: % | exceptie_egal=% | inchidere_trunchiata=%', v_u, v_u = '1:public.fn_izo_porti_lipsa()=23da4c3c9e4639f3600197f3d7b88977', v_trunc;
  SELECT count(*) || ':' || md5(string_agg(x.s, ',' ORDER BY x.s COLLATE "C")) INTO v_a FROM (
    SELECT p.pronamespace::regnamespace::text || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')=' || md5(replace(p.prosrc, chr(13), '')) AS s
      FROM pg_proc p WHERE p.oid = ANY (v_inch) AND p.oid NOT IN (to_regprocedure('public.fn_ctc_sudare_optiuni()'), to_regprocedure('public.fn_ctc_poansoane_parseaza(text)'))) x;
  SELECT count(*) || ':' || md5(coalesce(string_agg(x.s, ',' ORDER BY x.s COLLATE "C"), '')) INTO v_b FROM (
    SELECT CASE WHEN d.classid = 'pg_constraint'::regclass
                THEN coalesce((SELECT n.nspname || '.' || c.relname || '.' || k.conname || '=' || k.contype::text || ':' || md5(pg_get_constraintdef(k.oid))
                                 FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE k.oid = d.objid), 'constrangere:' || d.objid)
                ELSE d.classid::regclass::text || ':' || d.objid || ':' || d.objsubid END || '>' || d.refobjid::regproc::text || ':' || d.deptype::text AS s
      FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass AND d.refobjid = ANY (v_inch) AND d.classid <> 'pg_proc'::regclass) x;
  RAISE NOTICE 'inchidere % inchidere_egal=% | consumatori % consumatori_egal=%', v_a, v_a = '8:17d31863da19447ba6d4d5382c2da967', v_b, v_b = '9:dea4f270e8440d84507cde53f9c5b9d1';
  RAISE NOTICE 'inchiderea: %', (SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text COLLATE "C") FROM pg_proc p WHERE p.oid = ANY (v_inch));
  RAISE NOTICE 'consumatorii: %', (SELECT string_agg(pg_describe_object(d.classid, d.objid, d.objsubid), '; ' ORDER BY 1) FROM pg_depend d
                                    WHERE d.refclassid = 'pg_proc'::regclass AND d.refobjid = ANY (v_inch) AND d.classid <> 'pg_proc'::regclass);
END $c$;

\echo === 2. celulele de poanson: azi (functia de azi) fata de dupa migrare (regula noua inline); schimbate_fara_punct_si_virgula astepta 0
WITH s AS (
  SELECT x.id, x.proiect_id, x.stare, x.poanson, public.fn_ctc_poansoane_parseaza(x.poanson) AS azi, n.dupa
    FROM public.izo_suduri x
    CROSS JOIN LATERAL (SELECT btrim(upper(coalesce(x.poanson, '')), E'/,+; \t\r\n') AS t) c
    CROSS JOIN LATERAL (SELECT CASE WHEN c.t = '' THEN NULL
                                    WHEN EXISTS (SELECT 1 FROM regexp_split_to_table(c.t, '[/,+;[:space:]]+') v WHERE v !~ '^[A-Z0-9][A-Z0-9.-]{0,19}$') THEN NULL
                                    ELSE ARRAY(SELECT DISTINCT v FROM regexp_split_to_table(c.t, '[/,+;[:space:]]+') v ORDER BY v) END AS dupa) n)
SELECT count(*) AS suduri, count(*) FILTER (WHERE stare <> 'anulata') AS neanulate,
       count(*) FILTER (WHERE btrim(coalesce(poanson, '')) <> '') AS cu_poanson,
       count(*) FILTER (WHERE strpos(coalesce(poanson, ''), ';') > 0) AS cu_punct_si_virgula,
       count(*) FILTER (WHERE azi IS NOT NULL) AS desfacute_azi,
       count(*) FILTER (WHERE dupa IS NOT NULL) AS desfacute_dupa,
       count(*) FILTER (WHERE azi IS NULL AND dupa IS NOT NULL) AS castigate,
       count(*) FILTER (WHERE strpos(coalesce(poanson, ''), ';') > 0 AND dupa IS NULL) AS cu_punct_si_virgula_tot_necunoscute,
       count(*) FILTER (WHERE strpos(coalesce(poanson, ''), ';') = 0 AND azi IS DISTINCT FROM dupa) AS schimbate_fara_punct_si_virgula,
       count(*) FILTER (WHERE azi IS NOT NULL AND azi IS DISTINCT FROM dupa) AS desfacute_azi_altfel_dupa,
       count(DISTINCT proiect_id) FILTER (WHERE strpos(coalesce(poanson, ''), ';') > 0) AS proiecte_cu_punct_si_virgula
  FROM s;

\echo === 3. formele distincte ale celulelor cu „;” (cel mult 200, cele mai dese intai) si desfacerea dupa migrare (NULL = ramane necunoscuta)
WITH s AS (
  SELECT x.poanson, x.proiect_id, n.dupa
    FROM public.izo_suduri x
    CROSS JOIN LATERAL (SELECT btrim(upper(coalesce(x.poanson, '')), E'/,+; \t\r\n') AS t) c
    CROSS JOIN LATERAL (SELECT CASE WHEN c.t = '' THEN NULL
                                    WHEN EXISTS (SELECT 1 FROM regexp_split_to_table(c.t, '[/,+;[:space:]]+') v WHERE v !~ '^[A-Z0-9][A-Z0-9.-]{0,19}$') THEN NULL
                                    ELSE ARRAY(SELECT DISTINCT v FROM regexp_split_to_table(c.t, '[/,+;[:space:]]+') v ORDER BY v) END AS dupa) n
   WHERE strpos(coalesce(x.poanson, ''), ';') > 0)
SELECT poanson AS celula, coalesce(dupa::text, 'NULL (necunoscuta)') AS dupa_migrare, count(*) AS suduri,
       string_agg(DISTINCT proiect_id::text, ',') AS proiecte
  FROM s GROUP BY poanson, dupa ORDER BY count(*) DESC, poanson LIMIT 200;
\echo === 3b. codurile care apar DOAR din celulele cu „;” desfacute complet dupa migrare (o celula cu un fragment invalid ramane necunoscuta si nu da niciun cod; review r1 P2): cate sunt deja in registrul ctc_poansoane (activ)
WITH s AS (
  SELECT n.dupa
    FROM public.izo_suduri x
    CROSS JOIN LATERAL (SELECT btrim(upper(coalesce(x.poanson, '')), E'/,+; \t\r\n') AS t) c
    CROSS JOIN LATERAL (SELECT CASE WHEN c.t = '' THEN NULL
                                    WHEN EXISTS (SELECT 1 FROM regexp_split_to_table(c.t, '[/,+;[:space:]]+') v WHERE v !~ '^[A-Z0-9][A-Z0-9.-]{0,19}$') THEN NULL
                                    ELSE ARRAY(SELECT DISTINCT v FROM regexp_split_to_table(c.t, '[/,+;[:space:]]+') v ORDER BY v) END AS dupa) n
   WHERE strpos(coalesce(x.poanson, ''), ';') > 0),
     c AS (SELECT DISTINCT u AS cod FROM s CROSS JOIN LATERAL unnest(s.dupa) u WHERE s.dupa IS NOT NULL)
SELECT count(*) AS coduri_distincte, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.ctc_poansoane p WHERE p.cod = c.cod AND p.stare = 'activa')) AS in_registru
  FROM c;

\echo === 4. sesiunile active (migrarea nu ia lock-uri puternice: doar corpurile a doua functii)
SELECT count(*) AS sesiuni_active_altele, count(*) FILTER (WHERE state = 'active') AS in_executie
  FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend';

ROLLBACK;
