-- DRY: după migrare, pe clonă / PGlite. Doar catalog, fără date reale sau apeluri de scriere.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $proba$
DECLARE t text;
BEGIN
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION 'DRY: porti neverzi'; END IF;
  FOREACH t IN ARRAY ARRAY['sud_exporturi','sud_export_deblocari'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid=to_regclass('public.'||t) AND relrowsecurity)
       OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.'||t) AND attname='tronson_id' AND NOT attisdropped)
       OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.'||t) AND conname=t||'_scope_ck' AND convalidated)
       OR has_table_privilege('authenticated','public.'||t,'INSERT')
       OR has_table_privilege('authenticated','public.'||t,'UPDATE')
       OR has_table_privilege('authenticated','public.'||t,'DELETE') THEN
      RAISE EXCEPTION 'DRY: schema sau drepturi invalide %', t;
    END IF;
  END LOOP;
  IF NOT has_function_privilege('authenticated','public.fn_sud_export_tronson_inregistreaza(bigint,jsonb,bigint,text)','EXECUTE')
     OR has_function_privilege('anon','public.fn_sud_export_tronson_inregistreaza(bigint,jsonb,bigint,text)','EXECUTE')
     OR has_function_privilege('service_role','public.fn_sud_export_tronson_deblocheaza(bigint,text,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'DRY: ACL RPC invalide';
  END IF;
END $proba$;
ROLLBACK;
