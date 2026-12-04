-- Version 20270202120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
-- 20270202a_izometrie_porti_ordine_stabila: ordine stabila pentru triggere / politici cu acelasi nume pe tabele diferite.
-- GENERAT: scripts/izometrie/reconciliere/gen_20270202a.mjs; sursa corpului: 20261102a_izometrie_e2a_registru.sql (LF).
-- Corp inainte ad3b94b0eb39955db07e6ec1bd5b5e8f; dupa 4f206071f104bbd581c25fcbe4dbb5f4. DOAR cele doua ORDER BY se schimba; celelalte porti nu se modifica.
-- O SINGURA TRANZACTIE prin runner (psql --single-transaction); fara BEGIN/COMMIT aici.
-- PRE: protocol runner/plafon/global, corp asteptat, postgres/DEFINER/search_path/STABLE/sql/text,
-- toate stampilele = definitiile curente si fn_izo_porti_lipsa() = '{}'. Refuz = nimic schimbat.
-- POST: corp asteptat, metadate/ACL identice, cele 5 stampile recalculate, porti verzi,
-- restul functiilor si comentariilor identice. Runnerul verifica manifestul global L15:
-- numai functie public.fn_izo_porti_definitii() schimbat (comentariile canonice porti*= sunt tratate de protocol).
-- L06: lock consultativ exclusiv al runnerului inainte de PRE, apoi lock-uri obiect CREATE OR REPLACE / COMMENT.
-- Niciun lock de rand, nicio modificare de date. Nu se ruleaza direct sau pe productie de catre generator/test.
-- Timpul PGlite este orientativ; timerele / concurenta / catalogul real se verifica ulterior pe clona.
-- Revenirea recalculeaza stampilele pentru corpul vechi; nu repara instabilitatea corpului vechi.
DO $pre$
DECLARE v_plafon text; v_x text; v_lipsa text[]; r record;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270202a_izometrie_porti_ordine_stabila:' || txid_current() THEN
    RAISE EXCEPTION '20270202a: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270202a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270202a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  -- plafonul total = ceasul de tranzacție PostgreSQL 17, pus de runner înainte de BEGIN (sursa 'session'), citit calificat + marcajul prologului
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270202a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270202a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 15000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20261225a / 20261226a / 20261131j, identic)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270202a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  -- Corpul exact inainte de orice CREATE / COMMENT.
  SELECT md5(p.prosrc) INTO v_x FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_izo_porti_definitii()');
  IF v_x IS DISTINCT FROM 'ad3b94b0eb39955db07e6ec1bd5b5e8f' THEN RAISE EXCEPTION '20270202a: corp neasteptat: %', v_x; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
      WHERE p.oid = to_regprocedure('public.fn_izo_porti_definitii()') AND pg_get_userbyid(p.proowner) = 'postgres'
        AND p.prosecdef AND p.proconfig = ARRAY['search_path=public, pg_temp']::text[]
        AND p.provolatile = 's' AND l.lanname = 'sql' AND p.prorettype = 'text'::regtype
        AND p.prosqlbody IS NULL AND p.pronargs = 0 AND p.prokind = 'f') THEN
    RAISE EXCEPTION '20270202a: proprietati neasteptate (owner / DEFINER / config / volatilitate / tip)';
  END IF;
  FOR r IN SELECT * FROM (VALUES
     ('fn_izo_porti_definitii', 'porti'),
     ('fn_izo_porti_e3_definitii', 'porti_e3'),
     ('fn_izo_porti_e3b_definitii', 'porti_e3b'),
     ('fn_izo_porti_e4_definitii', 'porti_e4'),
     ('fn_izo_porti_e4b_definitii', 'porti_e4b')
    ) v(f, pref) LOOP
    EXECUTE format('SELECT public.%I()', r.f) INTO v_x;
    IF v_x IS NULL OR v_x !~ '^[0-9a-f]{32}$'
       OR obj_description(to_regprocedure('public.' || r.f || '()'), 'pg_proc') IS DISTINCT FROM r.pref || '=' || v_x THEN
      RAISE EXCEPTION '20270202a: stampila %() nu corespunde definitiei curente', r.f;
    END IF;
  END LOOP;
  v_lipsa := public.fn_izo_porti_lipsa();
  IF v_lipsa IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION '20270202a: porti neverzi: %', v_lipsa; END IF;
  CREATE TEMP TABLE ordine_20270202a_meta ON COMMIT DROP AS SELECT (SELECT to_jsonb(p) - 'prosrc' FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_izo_porti_definitii()')) AS val;
  CREATE TEMP TABLE ordine_20270202a_inainte ON COMMIT DROP AS SELECT 'functie'::text AS tip, p.oid::text AS cheie, to_jsonb(p)::text AS val
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_'
       AND p.oid IS DISTINCT FROM to_regprocedure('public.fn_izo_porti_definitii()')
    UNION ALL
    SELECT 'comentariu', format('%s:%s:%s', d.classoid, d.objoid, d.objsubid), d.description
      FROM pg_description d
     WHERE NOT (d.classoid = 'pg_proc'::regclass AND d.objsubid = 0 AND d.objoid IN (
       SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.pronargs = 0
       AND p.proname IN ('fn_izo_porti_definitii', 'fn_izo_porti_e3_definitii', 'fn_izo_porti_e3b_definitii', 'fn_izo_porti_e4_definitii', 'fn_izo_porti_e4b_definitii')));
END $pre$;

CREATE OR REPLACE FUNCTION public.fn_izo_porti_definitii() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
    SELECT md5(concat_ws(' | ',
      (SELECT string_agg(format('%s.%s:%s:%s:%s:%s:%s', g.tgrelid::regclass, g.tgname, g.tgfoid::regprocedure, g.tgtype, g.tgattr::text,
                                g.tgenabled, coalesce(pg_get_expr(g.tgqual, g.tgrelid), '')), ',' ORDER BY g.tgname, g.tgrelid::regclass::text)
         FROM pg_trigger g WHERE NOT g.tgisinternal AND g.tgname LIKE '%\_izo\_%'),
      (SELECT string_agg(format('%s.%s:%s:%s:%s:%s:%s', p.polrelid::regclass, p.polname, p.polcmd, p.polpermissive,
                                (SELECT string_agg(pg_get_userbyid(r), ',' ORDER BY pg_get_userbyid(r)) FROM unnest(p.polroles) r),
                                coalesce(pg_get_expr(p.polqual, p.polrelid), ''), coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')), ',' ORDER BY p.polname, p.polrelid::regclass::text)
         FROM pg_policy p WHERE p.polname LIKE 'izo\_%' OR p.polname LIKE 'magbuc\_izo\_%'),
      (SELECT string_agg(format('%s(%s):%s:%s:%s:%s:%s:%s', p.proname, pg_get_function_identity_arguments(p.oid), pg_get_userbyid(p.proowner),
                                p.prosecdef, coalesce(p.proconfig::text, ''), p.provolatile, md5(p.prosrc), coalesce(p.proacl::text, '')),
                         ',' ORDER BY p.proname, pg_get_function_identity_arguments(p.oid))
         FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_izo\_%'),
      (SELECT string_agg(format('%s:%s:%s:%s', c.relname, c.relrowsecurity, c.relforcerowsecurity, coalesce(c.relacl::text, '')), ',' ORDER BY c.relname)
         FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
          AND c.relname IN ('magazie_bucati','izo_proiect_config','izo_atribuiri','izo_importuri','magazie_bucati_evenimente','magazie_bucati_miscari',
                            'izo_server_ver_seq','magazie_bucati_id_seq','magazie_bucati_evenimente_id_seq','magazie_bucati_miscari_id_seq',
                            'izo_importuri_id_seq','izo_atribuiri_id_seq')),
      (SELECT string_agg(format('%s.%s:%s', c.conrelid::regclass, c.conname, pg_get_constraintdef(c.oid)), ',' ORDER BY c.conrelid::regclass::text, c.conname)
         FROM pg_constraint c WHERE c.conrelid IN ('public.izo_proiect_config'::regclass, 'public.izo_atribuiri'::regclass, 'public.izo_importuri'::regclass,
              'public.magazie_bucati_evenimente'::regclass, 'public.magazie_bucati_miscari'::regclass)
            OR (c.conrelid = 'public.magazie_bucati'::regclass AND (c.conname LIKE 'magazie\_bucati\_izo\_%'
                OR c.conname IN ('magazie_bucati_stare_check','magazie_bucati_locatie_tip_check','magazie_bucati_parinte_id_fkey',
                                 'magazie_bucati_radacina_id_fkey','magazie_bucati_depozit_id_fkey','magazie_bucati_tronson_id_fkey')))),
      (SELECT string_agg(pg_get_indexdef(i.oid), ',' ORDER BY i.relname) FROM pg_class i
        WHERE i.relkind = 'i' AND i.relnamespace = 'public'::regnamespace
          AND (i.relname LIKE 'ux\_magbuc\_izo\_%' OR i.relname LIKE 'ux\_izo\_%' OR i.relname LIKE 'izo\_%')),
      (SELECT string_agg(format('%s:%s', c.relname, pg_get_userbyid(c.relowner)), ',' ORDER BY c.relname)
         FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
          AND c.relname IN ('magazie_bucati','izo_proiect_config','izo_atribuiri','izo_importuri','magazie_bucati_evenimente','magazie_bucati_miscari'))))
  $f$;

-- Toate stampilele DUPA corp: E2a si E4b includ corpurile fn_izo_* (20270105a).
DO $stampile$
BEGIN
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
END $stampile$;

DO $post$
DECLARE v_x text; v_lipsa text[]; r record;
BEGIN
  SELECT md5(p.prosrc) INTO v_x FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_izo_porti_definitii()');
  IF v_x IS DISTINCT FROM '4f206071f104bbd581c25fcbe4dbb5f4' THEN RAISE EXCEPTION '20270202a: corp neasteptat: %', v_x; END IF;
  IF (SELECT to_jsonb(p) - 'prosrc' FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_izo_porti_definitii()')) IS DISTINCT FROM (SELECT val FROM ordine_20270202a_meta) THEN
    RAISE EXCEPTION '20270202a: metadate / owner / ACL schimbate';
  END IF;
  FOR r IN SELECT * FROM (VALUES
     ('fn_izo_porti_definitii', 'porti'),
     ('fn_izo_porti_e3_definitii', 'porti_e3'),
     ('fn_izo_porti_e3b_definitii', 'porti_e3b'),
     ('fn_izo_porti_e4_definitii', 'porti_e4'),
     ('fn_izo_porti_e4b_definitii', 'porti_e4b')
    ) v(f, pref) LOOP
    EXECUTE format('SELECT public.%I()', r.f) INTO v_x;
    IF v_x IS NULL OR v_x !~ '^[0-9a-f]{32}$'
       OR obj_description(to_regprocedure('public.' || r.f || '()'), 'pg_proc') IS DISTINCT FROM r.pref || '=' || v_x THEN
      RAISE EXCEPTION '20270202a: stampila %() nu corespunde definitiei curente', r.f;
    END IF;
  END LOOP;
  v_lipsa := public.fn_izo_porti_lipsa();
  IF v_lipsa IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION '20270202a: porti neverzi: %', v_lipsa; END IF;
  IF EXISTS (SELECT * FROM ordine_20270202a_inainte EXCEPT (SELECT 'functie'::text AS tip, p.oid::text AS cheie, to_jsonb(p)::text AS val
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_'
       AND p.oid IS DISTINCT FROM to_regprocedure('public.fn_izo_porti_definitii()')
    UNION ALL
    SELECT 'comentariu', format('%s:%s:%s', d.classoid, d.objoid, d.objsubid), d.description
      FROM pg_description d
     WHERE NOT (d.classoid = 'pg_proc'::regclass AND d.objsubid = 0 AND d.objoid IN (
       SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.pronargs = 0
       AND p.proname IN ('fn_izo_porti_definitii', 'fn_izo_porti_e3_definitii', 'fn_izo_porti_e3b_definitii', 'fn_izo_porti_e4_definitii', 'fn_izo_porti_e4b_definitii')))))
     OR EXISTS ((SELECT 'functie'::text AS tip, p.oid::text AS cheie, to_jsonb(p)::text AS val
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_'
       AND p.oid IS DISTINCT FROM to_regprocedure('public.fn_izo_porti_definitii()')
    UNION ALL
    SELECT 'comentariu', format('%s:%s:%s', d.classoid, d.objoid, d.objsubid), d.description
      FROM pg_description d
     WHERE NOT (d.classoid = 'pg_proc'::regclass AND d.objsubid = 0 AND d.objoid IN (
       SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.pronargs = 0
       AND p.proname IN ('fn_izo_porti_definitii', 'fn_izo_porti_e3_definitii', 'fn_izo_porti_e3b_definitii', 'fn_izo_porti_e4_definitii', 'fn_izo_porti_e4b_definitii')))) EXCEPT SELECT * FROM ordine_20270202a_inainte) THEN
    RAISE EXCEPTION '20270202a: alta functie sau alt comentariu schimbat';
  END IF;
END $post$;
