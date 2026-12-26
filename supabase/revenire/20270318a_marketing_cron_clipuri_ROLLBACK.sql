-- REVENIRE 20270318a_marketing_cron_clipuri. Versiunea 20270318100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Pune la loc corpul de dinainte al public.marketing_cron_tick() (ceasul porneste doar pentru postarile aprobate cu ora programata
-- trecuta). Refuza daca functia nu e EXACT cea livrata de 20270318a (corp, DEFINER, proprietar, search_path, ACL): o functie schimbata
-- intre timp nu se rescrie orb. Oid-ul, proprietarul si drepturile raman (CREATE OR REPLACE), verificate dupa.
-- Datele NU se ating. Dupa revenire, un clip ramas 'in_procesare' se verifica iar doar cu "Verifica acum" sau cand exista o postare
-- programata scadenta (problema de dinainte). Revenirea nu depinde de versiunea functiei meta-publish.
DO $garda$
DECLARE
  -- C_REV inceput (md5 pe prosrc fara CR al corpului livrat de 20270318a)
  c_nou CONSTANT text := 'ebcd0a00385023dc3c93ba2dc9bc2d38';
  -- C_REV sfarsit
  v_oid oid := to_regprocedure('public.marketing_cron_tick()');
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270318a_marketing_cron_clipuri_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270318a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270318a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF v_oid IS NULL THEN
    RAISE EXCEPTION '20270318a revenire: public.marketing_cron_tick() nu exista; nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_oid
                   AND md5(replace(p.prosrc, chr(13), '')) = c_nou AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'void'::regtype
                   AND NOT p.proretset AND p.pronargs = 0 AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
                  || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_oid) q)
        IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false', 'service_role|postgres|EXECUTE|false']::text[] THEN
    RAISE EXCEPTION '20270318a revenire: marketing_cron_tick nu e cea livrata de 20270318a; nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.mk318r_oid', v_oid::text, true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

-- corpul de dinainte de 20270318a, verbatim (exportul productiei; md5 fara CR = 0554897d02c068007c5a7783b5765004)
CREATE OR REPLACE FUNCTION public.marketing_cron_tick() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'aprobata' AND programat_la IS NOT NULL AND programat_la <= now()) THEN RETURN; END IF;
  SELECT decrypted_secret INTO s FROM vault.decrypted_secrets WHERE name = 'MARKETING_CRON_SECRET' LIMIT 1;
  PERFORM net.http_post(
    url := 'https://dxczwkbciseqniprspcu.supabase.co/functions/v1/meta-publish',
    headers := jsonb_build_object('Content-Type','application/json','x-marketing-secret', s),
    body := '{"actiune":"publica_programate"}'::jsonb,
    timeout_milliseconds := 120000);
END $$;

DO $post$
DECLARE
  c_vechi CONSTANT text := '0554897d02c068007c5a7783b5765004';
  v_oid oid := to_regprocedure('public.marketing_cron_tick()');
BEGIN
  IF v_oid IS NULL OR v_oid::text IS DISTINCT FROM current_setting('gazpet.mk318r_oid', true)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_oid
                      AND md5(replace(p.prosrc, chr(13), '')) = c_vechi AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres'
                      AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
                  || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_oid) q)
        IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false', 'service_role|postgres|EXECUTE|false']::text[] THEN
    RAISE EXCEPTION '20270318a revenire: postconditia (corpul de dinainte, acelasi oid si aceleasi drepturi) nu e indeplinita';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270318a_marketing_cron_clipuri_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270318a revenire: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.mk318r_oid', '', true);
END $post$;
