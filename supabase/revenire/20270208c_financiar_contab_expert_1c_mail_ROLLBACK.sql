-- Revenire 20270208c_financiar_contab_expert_1c_mail. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Scoate cele două funcții interne de citire ale etapei 1c (contab_expert_intern_mail_context, contab_expert_intern_mail_stari); fără DML. Perimetrul amprentat
--   (cele 42 de funcții rămase, politicile, trigger-ele cu definiția completă, RLS / FORCE / proprietar pe tabelele contab*, poarta, numărătorile) e identic înainte și după;
--   conținutul datelor e acoperit DOAR de faptul, verificabil la citire, că nu există niciun DML aici (numărătorile nu văd un UPDATE; amprenta globală L15 acoperă catalogul).
-- Refuz (L14), nimic schimbat: 1c nu e aplicată (funcțiile lipsesc), inventarul nu e 44, sau funcțiile nu au forma livrată (proprietar / definer / drepturi).
-- ORDINEA: întâi funcția edge contab-expert-mail oprită / revenită și jobul cron oprit (altfel edge-ul primește PGRST202 — îl tratează ca FLUX_INACTIV), apoi aceasta;
--   revenirea 1b se poate face DOAR după (refuză cu 1c aplicată).
-- IZO_PORTI: neatins — doar DROP FUNCTION pe două funcții contab_* ale lui postgres; nimic izo_* / executie_* / storage / profiles / schema.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270208c_financiar_contab_expert_1c_mail_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270208140001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: niciunul pe tabele (nu atinge date). Probe: scripts/pglite/test_contab_expert_local.mjs (secțiunea 7: 1c → revenire = starea de după 1b EXACT → 1c din nou).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270208c_financiar_contab_expert_1c_mail_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270208c revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270208c revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270208c revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270208c revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270208c revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('public.contab_expert_intern_mail_context()') IS NULL OR to_regprocedure('public.contab_expert_intern_mail_stari(text[])') IS NULL THEN
    RAISE EXCEPTION '20270208c revenire: etapa 1c nu e aplicata (functiile lipsesc); nimic schimbat';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_%') <> 44
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.contab_expert_intern_mail_context()'), to_regprocedure('public.contab_expert_intern_mail_stari(text[])'))
                  AND (pg_get_userbyid(p.proowner) <> 'postgres' OR NOT p.prosecdef OR p.provolatile::text <> 's' OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
                       OR has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE') OR NOT has_function_privilege('service_role', p.oid, 'EXECUTE'))) THEN
    RAISE EXCEPTION '20270208c revenire: inventarul (44) sau forma functiilor 1c nu e cea livrata; nimic schimbat';
  END IF;
  -- amprenta a tot ce rămâne (fără cele două funcții), recomparată în $post$
  PERFORM set_config('gazpet.contab_1c_rev', (
      SELECT md5(coalesce(string_agg(p.oid::regprocedure::text || ':' || pg_get_userbyid(p.proowner) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':' || coalesce(array_to_string(p.proconfig, ';'), '-')
                 || ':' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type AS d
                                       FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '-')
                 || ':' || md5(p.prosrc), ',' ORDER BY p.oid::regprocedure::text COLLATE "C"), ''))
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_%' AND p.proname NOT IN ('contab_expert_intern_mail_context', 'contab_expert_intern_mail_stari'))
    || '#' || (SELECT md5(coalesce(string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polroles::regrole[]::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-')
                 || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',' ORDER BY c.relname, p.polname COLLATE "C"), ''))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relname LIKE 'contab%')
    || '#' || (SELECT md5(coalesce(string_agg(c.relname || '.' || tg.tgname || ':' || tg.tgenabled::text || ':' || pg_get_triggerdef(tg.oid), ',' ORDER BY c.relname, tg.tgname COLLATE "C"), ''))
        FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid WHERE NOT tg.tgisinternal AND c.relname LIKE 'contab%')
    || '#' || (SELECT md5(coalesce(string_agg(c.relname || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':' || pg_get_userbyid(c.relowner), ',' ORDER BY c.relname COLLATE "C"), ''))
        FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'contab%')
    || '#' || (SELECT f.flux_nou_activ::text || ':' || coalesce(f.automat_profile_id::text, '-') || ':' || coalesce(f.etalon_1a, '-') FROM public.contab_config_flux f WHERE f.id = 1)
    || '#' || (SELECT count(*) FROM public.contab_expert_importuri) || ':' || (SELECT count(*) FROM public.contab_expert_linii) || ':' || (SELECT count(*) FROM public.contab_expert_audit), true);
END $pre$;

DROP FUNCTION public.contab_expert_intern_mail_stari(text[]);
DROP FUNCTION public.contab_expert_intern_mail_context();

DO $post$
BEGIN
  IF to_regprocedure('public.contab_expert_intern_mail_context()') IS NOT NULL OR to_regprocedure('public.contab_expert_intern_mail_stari(text[])') IS NOT NULL
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_%') <> 42 THEN
    RAISE EXCEPTION '20270208c revenire: postconditie: functiile 1c mai exista sau inventarul nu e 42';
  END IF;
  IF (SELECT md5(coalesce(string_agg(p.oid::regprocedure::text || ':' || pg_get_userbyid(p.proowner) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':' || coalesce(array_to_string(p.proconfig, ';'), '-')
                 || ':' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type AS d
                                       FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '-')
                 || ':' || md5(p.prosrc), ',' ORDER BY p.oid::regprocedure::text COLLATE "C"), ''))
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_%')
    || '#' || (SELECT md5(coalesce(string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polroles::regrole[]::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-')
                 || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',' ORDER BY c.relname, p.polname COLLATE "C"), ''))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relname LIKE 'contab%')
    || '#' || (SELECT md5(coalesce(string_agg(c.relname || '.' || tg.tgname || ':' || tg.tgenabled::text || ':' || pg_get_triggerdef(tg.oid), ',' ORDER BY c.relname, tg.tgname COLLATE "C"), ''))
        FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid WHERE NOT tg.tgisinternal AND c.relname LIKE 'contab%')
    || '#' || (SELECT md5(coalesce(string_agg(c.relname || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':' || pg_get_userbyid(c.relowner), ',' ORDER BY c.relname COLLATE "C"), ''))
        FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'contab%')
    || '#' || (SELECT f.flux_nou_activ::text || ':' || coalesce(f.automat_profile_id::text, '-') || ':' || coalesce(f.etalon_1a, '-') FROM public.contab_config_flux f WHERE f.id = 1)
    || '#' || (SELECT count(*) FROM public.contab_expert_importuri) || ':' || (SELECT count(*) FROM public.contab_expert_linii) || ':' || (SELECT count(*) FROM public.contab_expert_audit)
     IS DISTINCT FROM current_setting('gazpet.contab_1c_rev') THEN
    RAISE EXCEPTION '20270208c revenire: postconditie: perimetrul amprentat (functii / politici / trigger-e / RLS / poarta / numaratori) s-a schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270208c_financiar_contab_expert_1c_mail_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270208c revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270208c revenire: sfarsit la % ms de la BEGIN; cele 2 functii 1c scoase (42 contab_)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
