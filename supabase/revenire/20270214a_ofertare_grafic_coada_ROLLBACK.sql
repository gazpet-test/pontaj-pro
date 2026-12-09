-- Revenire 20270214a_ofertare_grafic_coada. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Scoate TOT ce a creat 20270214a: triggerul trg_grafic_versiuni_ai_garda de pe grafic_versiuni și funcția lui, politica restrictivă grafic_ver_ai_doar_ofertare, cele 13 funcții ofertare_grafic_* /
--   fn_ofertare_grafic_*, cele 3 tabele ofertare_grafic_* (cu politicile, indexurile, cheile lor). Nu atinge ofertare_licitatii / grafic_versiuni în afara
--   triggerului (FK-urile dispar cu tabelele).
-- Refuz pe date (L14), nimic schimbat: ORICE rând în ofertare_grafic_coada / _intrebari / _apeluri (istoric de cereri și costuri: se exportă și se decide
--   separat) sau ORICE versiune cu mod 'ai' în grafic_versiuni (fără gardă, ar deveni editabilă de clienți); starea nu e EXACT cea livrată (inventarul
--   funcțiilor + corpul, DEFINER, calea, proprietarul, drepturile fiecăreia; triggerul; politicile tabelelor noi): o migrare ulterioară se revine întâi ea.
-- IZO_PORTI: neatins — revenirea atinge doar obiectele ofertare_grafic_* și garda de pe grafic_versiuni; nimic izo_* / executie_* / storage.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270214a_ofertare_grafic_coada_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270214120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe cele 3 tabele (copiii întâi), apoi ACCESS EXCLUSIVE NOWAIT pe grafic_versiuni (DROP TRIGGER + FK-ul scos) și pe
--   ofertare_licitatii (triggerele interne ale FK-ului scos), ÎNAINTEA verificărilor de date; ocupat = 55P03 imediat, nimic schimbat (se reîncearcă).
-- Probe: scripts/pglite/test_ofertare_grafic_coada_local.mjs (aplicare → revenire → starea inițială EXACT → reaplicare; refuzurile).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270214a_ofertare_grafic_coada_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270214a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270214a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270214a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270214a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270214a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.ofertare_grafic_coada') IS NULL OR to_regclass('public.ofertare_grafic_intrebari') IS NULL OR to_regclass('public.ofertare_grafic_apeluri') IS NULL
     OR to_regprocedure('public.fn_grafic_versiuni_ai_garda()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.grafic_versiuni'::regclass AND t.tgname = 'trg_grafic_versiuni_ai_garda') THEN
    RAISE EXCEPTION '20270214a revenire: migrarea 20270214a nu e aplicata (tabelele / garda lipsesc); nimic schimbat';
  END IF;
END $pre$;

LOCK TABLE public.ofertare_grafic_apeluri, public.ofertare_grafic_intrebari, public.ofertare_grafic_coada IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.grafic_versiuni IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.ofertare_licitatii IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE r record; v_n bigint;
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  -- refuz pe date: niciun rând în tabelele noi, nicio versiune 'ai'
  SELECT (SELECT count(*) FROM public.ofertare_grafic_coada) + (SELECT count(*) FROM public.ofertare_grafic_intrebari) + (SELECT count(*) FROM public.ofertare_grafic_apeluri)
    INTO v_n;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '20270214a revenire: exista % randuri in tabelele ofertare_grafic_* (cereri / intrebari / apeluri): se exporta si se decide separat; nimic schimbat', v_n;
  END IF;
  IF EXISTS (SELECT 1 FROM public.grafic_versiuni g WHERE lower(btrim(coalesce(g.mod, ''))) = 'ai') THEN
    RAISE EXCEPTION '20270214a revenire: exista versiuni ai in grafic_versiuni (fara garda ar deveni editabile): se decide separat; nimic schimbat';
  END IF;
  -- inventarul EXACT + detaliul livrat al fiecărei funcții (corp, DEFINER, cale, proprietar, drepturi)
  IF (SELECT string_agg(p.proname::text, ',' ORDER BY p.proname COLLATE "C") FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        AND (p.proname LIKE 'ofertare\_grafic\_%' OR p.proname LIKE 'fn\_ofertare\_grafic\_%' OR p.proname = 'fn_grafic_versiuni_ai_garda'))
     IS DISTINCT FROM 'fn_grafic_versiuni_ai_garda,fn_ofertare_grafic_date_intrari,fn_ofertare_grafic_worker_ok,ofertare_grafic_opreste,ofertare_grafic_porneste,ofertare_grafic_raspunde,ofertare_grafic_reia,ofertare_grafic_w_deconteaza,ofertare_grafic_w_document,ofertare_grafic_w_intrari,ofertare_grafic_w_preia,ofertare_grafic_w_rezerva,ofertare_grafic_w_rezultat,ofertare_grafic_w_semnal' THEN
    RAISE EXCEPTION '20270214a revenire: inventarul functiilor ofertare_grafic_* nu e cel livrat (o migrare ulterioara se revine intai); nimic schimbat';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      -- >>> AMPRENTE 20270214a (md5 al corpurilor din migrare; scripts/pglite/test_ofertare_grafic_coada_local.mjs le verifică pe text)
      ('public.fn_grafic_versiuni_ai_garda()', 'bc46e2bf2aa53b0ce836d1d875d551d8', false, 'postgres:EXECUTE'),
      ('public.fn_ofertare_grafic_date_intrari(bigint,bigint)', '5fc4f55ce1333bcb211165285bf23f9a', false, 'postgres:EXECUTE'),
      ('public.fn_ofertare_grafic_worker_ok(text)', 'b9a6b3ee3a3dfdc4e2855abf2ef86511', true, 'postgres:EXECUTE'),
      ('public.ofertare_grafic_porneste(bigint,text,numeric)', '01b801347b1bb39cc6d099a7096c37f9', true, 'authenticated:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_opreste(bigint)', '57724720098e9c14786dee410101e52c', true, 'authenticated:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_raspunde(bigint,jsonb)', '4781c90aa058ae7729fa76af8f40b188', true, 'authenticated:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_reia(bigint)', 'f2f8df1c581c10864aca481b4312ce0d', true, 'authenticated:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_preia(text,text)', '11a6173335ef024e42f55b0c68ad9127', true, 'anon:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_intrari(text,bigint,uuid)', '895873bd405b52d09cbc863fb4df318f', true, 'anon:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_document(text,bigint,uuid,bigint)', '70850d9df0e5d1dc51e9a6bc0ca27410', true, 'anon:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_semnal(text,bigint,uuid,text)', '891e4666e473da1f262415c140319448', true, 'anon:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_rezerva(text,bigint,uuid,uuid,numeric,text)', '0f5c1407252daaaca6b5471005dc889b', true, 'anon:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_deconteaza(text,bigint,uuid,text,numeric,integer,integer)', '1e50b966dd033ae12d35eca370527bf3', true, 'anon:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_rezultat(text,bigint,uuid,jsonb)', '90b2ccdeb2f6009a2b348cf390db4ca3', true, 'anon:EXECUTE,postgres:EXECUTE')
      -- <<< AMPRENTE 20270214a
    ) v(f, corp_md5, definer, acl) LOOP
    IF to_regprocedure(r.f) IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(r.f) AND md5(replace(p.prosrc, chr(13), '')) = r.corp_md5 AND p.prosecdef = r.definer
                        AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                        AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                        AND (SELECT string_agg(pg_get_userbyid(e.grantee) || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END, ','
                                               ORDER BY pg_get_userbyid(e.grantee) COLLATE "C")
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e WHERE e.grantee <> 0) = r.acl) THEN
      RAISE EXCEPTION '20270214a revenire: functia % nu e cea livrata (corp / DEFINER / cale / proprietar / drepturi); nimic schimbat', r.f;
    END IF;
  END LOOP;
  -- politica restrictivă: exact cea livrată (și nicio altă politică pe grafic_versiuni în afara celor vechi — VECINI le compară)
  IF (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'public.grafic_versiuni'::regclass AND p.polname = 'grafic_ver_ai_doar_ofertare' AND NOT p.polpermissive
        AND p.polcmd = 'r' AND p.polroles::regrole[]::text = '{authenticated}' AND p.polwithcheck IS NULL
        AND pg_get_expr(p.polqual, p.polrelid) = '((lower(btrim(COALESCE(mod, ''''::text))) <> ''ai''::text) OR ( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare))') <> 1 THEN
    RAISE EXCEPTION '20270214a revenire: politica grafic_ver_ai_doar_ofertare nu e cea livrata; nimic schimbat';
  END IF;
  -- triggerul: exact cel livrat
  IF (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid = 'public.grafic_versiuni'::regclass AND t.tgname = 'trg_grafic_versiuni_ai_garda'
        AND t.tgfoid = 'public.fn_grafic_versiuni_ai_garda()'::regprocedure AND t.tgenabled = 'O' AND t.tgtype = 23 AND t.tgqual IS NULL AND t.tgnargs = 0
        AND cardinality(t.tgattr::int2[]) = 0) <> 1
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgfoid = 'public.fn_grafic_versiuni_ai_garda()'::regprocedure AND t.tgname <> 'trg_grafic_versiuni_ai_garda') THEN
    RAISE EXCEPTION '20270214a revenire: triggerul de garda nu e cel livrat; nimic schimbat';
  END IF;
  -- nimic altceva nu depinde de tabelele / funcțiile noi (vederi, alte FK-uri, alte triggere)
  IF EXISTS (SELECT 1 FROM pg_depend d
              WHERE d.refobjid IN ('public.ofertare_grafic_coada'::regclass, 'public.ofertare_grafic_intrebari'::regclass, 'public.ofertare_grafic_apeluri'::regclass)
                AND d.classid = 'pg_rewrite'::regclass)
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.contype = 'f'
                 AND k.confrelid IN ('public.ofertare_grafic_coada'::regclass, 'public.ofertare_grafic_intrebari'::regclass, 'public.ofertare_grafic_apeluri'::regclass)
                 AND k.conrelid NOT IN ('public.ofertare_grafic_coada'::regclass, 'public.ofertare_grafic_intrebari'::regclass, 'public.ofertare_grafic_apeluri'::regclass)) THEN
    RAISE EXCEPTION '20270214a revenire: alte obiecte depind de tabelele ofertare_grafic_*; nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.grafic_vecini_rev', (
    -- >>> VECINI 20270214a
    SELECT md5(coalesce((SELECT string_agg(c.relname || ':' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                          || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname, p.polname COLLATE "C")
                          FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_licitatii', 'grafic_versiuni')
                                 AND p.polname <> 'grafic_ver_ai_doar_ofertare'), '')
      || '#' || coalesce((SELECT string_agg(c.relname || ':' || tg.tgname || ':' || tg.tgenabled::text || ':' || tg.tgfoid::regprocedure::text, ',' ORDER BY c.relname, tg.tgname COLLATE "C")
                          FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                         WHERE NOT tg.tgisinternal AND tg.tgname <> 'trg_grafic_versiuni_ai_garda'
                           AND c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_licitatii', 'grafic_versiuni')), '-')
      || '#' || (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                    SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                      FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a), '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, ',' ORDER BY c.relname)
                   FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_licitatii', 'grafic_versiuni')))
    -- <<< VECINI 20270214a
    ), true);
END $stare$;

DROP POLICY grafic_ver_ai_doar_ofertare ON public.grafic_versiuni;
DROP TRIGGER trg_grafic_versiuni_ai_garda ON public.grafic_versiuni;
DROP FUNCTION public.fn_grafic_versiuni_ai_garda();
DROP FUNCTION public.ofertare_grafic_porneste(bigint, text, numeric);
DROP FUNCTION public.ofertare_grafic_opreste(bigint);
DROP FUNCTION public.ofertare_grafic_raspunde(bigint, jsonb);
DROP FUNCTION public.ofertare_grafic_reia(bigint);
DROP FUNCTION public.ofertare_grafic_w_preia(text, text);
DROP FUNCTION public.ofertare_grafic_w_intrari(text, bigint, uuid);
DROP FUNCTION public.ofertare_grafic_w_document(text, bigint, uuid, bigint);
DROP FUNCTION public.ofertare_grafic_w_semnal(text, bigint, uuid, text);
DROP FUNCTION public.ofertare_grafic_w_rezerva(text, bigint, uuid, uuid, numeric, text);
DROP FUNCTION public.ofertare_grafic_w_deconteaza(text, bigint, uuid, text, numeric, integer, integer);
DROP FUNCTION public.ofertare_grafic_w_rezultat(text, bigint, uuid, jsonb);
DROP FUNCTION public.fn_ofertare_grafic_worker_ok(text);
DROP FUNCTION public.fn_ofertare_grafic_date_intrari(bigint, bigint);
DROP TABLE public.ofertare_grafic_apeluri;
DROP TABLE public.ofertare_grafic_intrebari;
DROP TABLE public.ofertare_grafic_coada;

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'ofertare\_grafic\_%')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'ofertare\_grafic\_%' OR p.proname LIKE 'fn\_ofertare\_grafic\_%'
                                                                                          OR p.proname = 'fn_grafic_versiuni_ai_garda'))
     OR EXISTS (SELECT 1 FROM pg_type t WHERE t.typnamespace = 'public'::regnamespace AND t.typname LIKE 'ofertare\_grafic\_%')
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname = 'trg_grafic_versiuni_ai_garda')
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polname = 'grafic_ver_ai_doar_ofertare') THEN
    RAISE EXCEPTION '20270214a revenire: postconditie: au ramas obiecte ale migrarii';
  END IF;
  IF (
    -- >>> VECINI 20270214a
    SELECT md5(coalesce((SELECT string_agg(c.relname || ':' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                          || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname, p.polname COLLATE "C")
                          FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_licitatii', 'grafic_versiuni')
                                 AND p.polname <> 'grafic_ver_ai_doar_ofertare'), '')
      || '#' || coalesce((SELECT string_agg(c.relname || ':' || tg.tgname || ':' || tg.tgenabled::text || ':' || tg.tgfoid::regprocedure::text, ',' ORDER BY c.relname, tg.tgname COLLATE "C")
                          FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                         WHERE NOT tg.tgisinternal AND tg.tgname <> 'trg_grafic_versiuni_ai_garda'
                           AND c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_licitatii', 'grafic_versiuni')), '-')
      || '#' || (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                    SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                      FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a), '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, ',' ORDER BY c.relname)
                   FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_licitatii', 'grafic_versiuni')))
    -- <<< VECINI 20270214a
    ) IS DISTINCT FROM current_setting('gazpet.grafic_vecini_rev', true) THEN
    RAISE EXCEPTION '20270214a revenire: postconditie vecini (politici / triggere / drepturi pe ofertare_licitatii, grafic_versiuni)';
  END IF;
END $post$;
