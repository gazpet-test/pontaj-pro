-- REVENIRE 20270324a_financiar_nr_factura. Versiunea 20270324100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Pune la loc public.fn_get_next_nr_factura(text) = corpul DE AZI, VERBATIM (fixture supabase/tests/fixtures/20270324a_fn_get_next_nr_factura_azi.sql,
--   din productie 26.12.2026; md5 fara CR = a5bc9cce0f5b6658828ff4f82b82a373), prin CREATE OR REPLACE: acelasi oid, aceleasi drepturi.
-- Refuza daca functia NU e exact cea livrata de 20270324a (corp, atribute, DEFINER, proprietar, search_path, drepturi): o functie schimbata
--   intre timp nu se rescrie orb. Datele NU se ating: contorul ramane cum l-a adus la zi functia livrata (un contor mai mare nu strica nimic;
--   numerele deja date raman date).
-- IZO_PORTI: neatins - doar functia de numerotare a facturilor; fara izo / executie_*, fara SQL dinamic, fara storage
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270324a_financiar_nr_factura_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270324a revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270324a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270324a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $pre$
DECLARE
  -- C_REV inceput (md5 pe prosrc fara CR al corpului livrat de 20270324a; scripts/financiar/20270324a_corpuri.mjs)
  c_numar CONSTANT text := '44bcad6dcfee18fed68efa4b8f859cae';
  -- C_REV sfarsit
  c_acl_nr CONSTANT text[] := ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false', 'service_role|postgres|EXECUTE|false'];
  -- atributele din afara prosrc pe care CREATE OR REPLACE le rescrie (argumente cu valorile implicite, tipul intors, STRICT, PARALLEL,
  -- LEAKPROOF, COST, ROWS): exact cele livrate (= cele de azi); o schimbare facuta intre timp nu se suprascrie in tacere
  c_atr_nr CONSTANT text := 'p_serie text|integer|f|u|f|100|0';
  v_nr oid := to_regprocedure('public.fn_get_next_nr_factura(text)');
BEGIN
  IF v_nr IS NULL THEN
    RAISE EXCEPTION '20270324a revenire: functia livrata de 20270324a lipseste; nimic schimbat';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_get_next_nr_factura') <> 1 THEN
    RAISE EXCEPTION '20270324a revenire: fn_get_next_nr_factura are mai multe forme; nimic schimbat';
  END IF;
  -- exact functia livrata (corp, atribute, drepturi); altfel nu se rescrie
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_nr
                   AND md5(replace(p.prosrc, chr(13), '')) = c_numar AND p.provolatile = 'v'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
                   AND p.prosecdef AND p.prokind = 'f' AND p.prorettype = 'integer'::regtype AND NOT p.proretset AND p.pronargs = 1
                   AND p.proargnames = ARRAY['p_serie'] AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) = c_atr_nr)
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_nr) q) IS DISTINCT FROM c_acl_nr THEN
    RAISE EXCEPTION '20270324a revenire: fn_get_next_nr_factura nu e cea livrata de 20270324a (corp / atribute / drepturi); nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.f324r_nr_oid', v_nr::text, true);
  PERFORM set_config('gazpet.f324r_alte', (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_nr), true);
END $pre$;

-- corpul DE AZI, VERBATIM din fixture (md5 fara CR = a5bc9cce0f5b6658828ff4f82b82a373); acelasi oid si aceleasi drepturi (CREATE OR REPLACE)
CREATE OR REPLACE FUNCTION public.fn_get_next_nr_factura(p_serie text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_nr INTEGER;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid()
    AND (is_owner = true OR role IN ('superadmin','admin_logistica','contabilitate'))) THEN
    RAISE EXCEPTION 'Acces interzis';
  END IF;
  UPDATE facturi_serii_counter SET last_nr = last_nr + 1
    WHERE serie = p_serie RETURNING last_nr INTO v_nr;
  RETURN v_nr;
END;
$f$;

DO $post$
DECLARE
  c_contor_azi CONSTANT text := 'a5bc9cce0f5b6658828ff4f82b82a373';
  c_acl_nr CONSTANT text[] := ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false', 'service_role|postgres|EXECUTE|false'];
  c_atr_nr CONSTANT text := 'p_serie text|integer|f|u|f|100|0';
  v_nr oid := to_regprocedure('public.fn_get_next_nr_factura(text)');
BEGIN
  IF v_nr IS NULL OR v_nr::text IS DISTINCT FROM current_setting('gazpet.f324r_nr_oid', true)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_nr
                   AND md5(replace(p.prosrc, chr(13), '')) = c_contor_azi AND p.provolatile = 'v'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
                   AND p.prosecdef AND p.prokind = 'f' AND p.prorettype = 'integer'::regtype AND NOT p.proretset AND p.pronargs = 1
                   AND p.proargnames = ARRAY['p_serie'] AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) = c_atr_nr)
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_nr) q) IS DISTINCT FROM c_acl_nr THEN
    RAISE EXCEPTION '20270324a revenire: postconditia numerotarii (corpul de azi, acelasi oid, aceleasi drepturi) nu e indeplinita';
  END IF;
  IF (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_nr) IS DISTINCT FROM current_setting('gazpet.f324r_alte', true) THEN
    RAISE EXCEPTION '20270324a revenire: alte functii din public s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270324a_financiar_nr_factura_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270324a revenire: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.f324r_nr_oid', '', true);
  PERFORM set_config('gazpet.f324r_alte', '', true);
END $post$;
NOTIFY pgrst, 'reload schema';
