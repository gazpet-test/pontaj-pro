-- REVENIRE 20270204a_izometrie_inventar_tronson. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 2000 (fara amprenta globala).
DO $pre$
DECLARE v_plafon text; v_x text; v_lipsa text[]; r record;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270204a_izometrie_inventar_tronson_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270204a: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270204a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270204a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  -- plafonul total = ceasul de tranzacție PostgreSQL 17, pus de runner înainte de BEGIN (sursa 'session'), citit calificat + marcajul prologului
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270204a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270204a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  -- L14 / L06: lock inainte de refuzul pentru orice date sau istoric nou.
  LOCK TABLE public.sud_export_deblocari, public.sud_exporturi IN ACCESS EXCLUSIVE MODE NOWAIT;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION 'inventar tronson: porti neverzi PRE'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang
    WHERE p.oid=to_regprocedure('public.fn_sud_export_tronson_deblocheaza(bigint,text,jsonb)') AND md5(replace(p.prosrc, chr(13), ''))='3551940113bb8a6ba945fe5222807f40'
      AND p.prosecdef AND p.proconfig=ARRAY['search_path=public, pg_temp'] AND p.provolatile='v' AND l.lanname='plpgsql'
      AND pg_get_userbyid(p.proowner)='postgres' AND has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')) THEN
    RAISE EXCEPTION 'inventar tronson: functie sau ACL schimbata fn_sud_export_tronson_deblocheaza';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang
    WHERE p.oid=to_regprocedure('public.fn_sud_export_tronson_inregistreaza(bigint,jsonb,bigint,text)') AND md5(replace(p.prosrc, chr(13), ''))='32a72fe194c24ad2c030a629f406620a'
      AND p.prosecdef AND p.proconfig=ARRAY['search_path=public, pg_temp'] AND p.provolatile='v' AND l.lanname='plpgsql'
      AND pg_get_userbyid(p.proowner)='postgres' AND has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')) THEN
    RAISE EXCEPTION 'inventar tronson: functie sau ACL schimbata fn_sud_export_tronson_inregistreaza';
  END IF;
  IF EXISTS (SELECT 1 FROM public.sud_exporturi WHERE tip = 'inventar_tronson' OR tronson_id IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.sud_export_deblocari WHERE tip = 'inventar_tronson' OR tronson_id IS NOT NULL) THEN
    RAISE EXCEPTION 'inventar tronson: revenire refuzata, exista exporturi sau deblocari de tronson';
  END IF;
END $pre$;
DROP FUNCTION public.fn_sud_export_tronson_inregistreaza(bigint,jsonb,bigint,text);
DROP FUNCTION public.fn_sud_export_tronson_deblocheaza(bigint,text,jsonb);
DROP INDEX public.sud_exporturi_tronson_ix;
ALTER TABLE public.sud_exporturi
  DROP CONSTRAINT sud_exporturi_scope_ck,
  DROP CONSTRAINT sud_exporturi_tip_check,
  ADD CONSTRAINT sud_exporturi_tip_check CHECK (tip IN ('izo','inventar')),
  ALTER COLUMN pachet_id SET NOT NULL,
  DROP COLUMN tronson_id;
DROP INDEX public.sud_export_deblocari_tronson_ix;
ALTER TABLE public.sud_export_deblocari
  DROP CONSTRAINT sud_export_deblocari_scope_ck,
  DROP CONSTRAINT sud_export_deblocari_tip_check,
  ADD CONSTRAINT sud_export_deblocari_tip_check CHECK (tip IN ('izo','inventar')),
  ALTER COLUMN pachet_id SET NOT NULL,
  DROP COLUMN tronson_id;
DO $post$
BEGIN
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION 'inventar tronson: porti neverzi POST'; END IF;
  IF has_table_privilege('authenticated','public.sud_exporturi','INSERT') OR has_table_privilege('authenticated','public.sud_export_deblocari','UPDATE') THEN
    RAISE EXCEPTION 'inventar tronson: scriere directa permisa';
  END IF;
END $post$;
