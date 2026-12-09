-- Version 20270207120001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 2000 (fara amprenta globala)
-- Revenirea 20270207a: scoate RPC-ul și tabelul intențiilor DOAR dacă nu există nicio intenție (niciun pachet creat de RPC, nici retras).
-- PRE: protocolul runnerului (plafon 2000), obiectele exact cele create de migrare, porți verzi, LOCK înaintea verificării „fără date” (L14).
-- POST: obiectele lipsesc, ștampilele recalculate, porți verzi. Pachetele / marcajele / rândurile create rămân date: revenirea nu șterge date.
DO $pre$
DECLARE v_plafon text; v_x text; v_lipsa text[]; r record;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270207a_izometrie_subcontractor_pachet_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270207a: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270207a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270207a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  -- plafonul total = ceasul de tranzacție PostgreSQL 17, pus de runner înainte de BEGIN (sursa 'session'), citit calificat + marcajul prologului
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270207a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270207a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure('public.fn_sud_subcontr_pachet_creeaza(bigint, text, integer, text, text, text, text, text, text, text, jsonb, uuid)')
      AND md5(p.prosrc) = 'f6c57bbf151609e1bc839f8e672d3397' AND p.prosecdef AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND l.lanname = 'plpgsql'
      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.prorettype = 'jsonb'::regtype AND p.provolatile = 'v'
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0))
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.sud_subcontr_intentii') AND c.relrowsecurity
          AND NOT c.relforcerowsecurity AND pg_get_userbyid(c.relowner) = 'postgres')
     OR (SELECT count(*) FROM pg_policy WHERE polrelid = 'public.sud_subcontr_intentii'::regclass) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.sud_subcontr_intentii'::regclass AND polname = 'sud_subcontr_intentii_citire'
          AND polcmd = 'r' AND polpermissive AND polroles = ARRAY['authenticated'::regrole]::oid[] AND polwithcheck IS NULL
          AND pg_get_expr(polqual, polrelid) = '((auth.uid() IS NOT NULL) AND (creat_de = auth.uid()) AND fn_sud_drept(proiect_id, ''scriere''::text))')
     OR NOT has_table_privilege('authenticated', 'public.sud_subcontr_intentii', 'SELECT')
     OR has_table_privilege('authenticated', 'public.sud_subcontr_intentii', 'INSERT')
     OR has_table_privilege('authenticated', 'public.sud_subcontr_intentii', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.sud_subcontr_intentii', 'DELETE')
     OR has_table_privilege('authenticated', 'public.sud_subcontr_intentii', 'TRUNCATE')
     OR has_table_privilege('authenticated', 'public.sud_subcontr_intentii', 'REFERENCES')
     OR has_table_privilege('authenticated', 'public.sud_subcontr_intentii', 'TRIGGER')
     OR has_table_privilege('anon', 'public.sud_subcontr_intentii', 'SELECT')
     OR has_table_privilege('service_role', 'public.sud_subcontr_intentii', 'SELECT') THEN
    RAISE EXCEPTION '20270207a: contract / RLS / ACL neasteptate';
  END IF;
  -- Jak r1 P2: structura EXACTĂ a tabelului (coloane / tipuri / NOT NULL / implicite, constrângeri, un singur index, fără triggere / reguli /
  -- dependenți / FK spre el / moșteniri) și ACL-urile COMPLETE (doar proprietarul + SELECT / EXECUTE pentru authenticated, fără drepturi pe coloane).
  -- Același bloc în POST-ul migrării și în PRE-ul revenirii: revenirea șterge doar ce a creat migrarea, neschimbat.
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), ',' ORDER BY a.attnum)
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = to_regclass('public.sud_subcontr_intentii') AND a.attnum > 0 AND NOT a.attisdropped)
       IS DISTINCT FROM 'cheie:uuid:true:,proiect_id:bigint:true:,tronson_id:bigint:true:,creat_de:uuid:true:,payload_sha256:text:true:,rezultat:jsonb:false:,creat_la:timestamp with time zone:true:now()'
     OR (SELECT string_agg(conname || ':' || pg_get_constraintdef(oid), ',' ORDER BY conname) FROM pg_constraint
          WHERE conrelid = to_regclass('public.sud_subcontr_intentii') AND contype <> 'n') IS DISTINCT FROM 'sud_subcontr_intentii_payload_sha256_check:CHECK ((payload_sha256 ~ ''^[0-9a-f]{64}$''::text)),sud_subcontr_intentii_pkey:PRIMARY KEY (cheie),sud_subcontr_intentii_rezultat_check:CHECK (((rezultat IS NULL) OR (jsonb_typeof(rezultat) = ''object''::text)))'
     OR (SELECT count(*) FROM pg_index WHERE indrelid = to_regclass('public.sud_subcontr_intentii')) <> 1
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.sud_subcontr_intentii'))
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refobjid = to_regclass('public.sud_subcontr_intentii') AND d.classid = 'pg_rewrite'::regclass)
     OR EXISTS (SELECT 1 FROM pg_constraint WHERE confrelid = to_regclass('public.sud_subcontr_intentii'))
     OR EXISTS (SELECT 1 FROM pg_inherits WHERE inhparent = to_regclass('public.sud_subcontr_intentii') OR inhrelid = to_regclass('public.sud_subcontr_intentii'))
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.sud_subcontr_intentii') AND c.relkind = 'r' AND c.relpersistence = 'p')
     OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.sud_subcontr_intentii') AND attacl IS NOT NULL)
     OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a WHERE c.oid = to_regclass('public.sud_subcontr_intentii')
          AND a.grantee <> c.relowner AND NOT (a.grantee = 'authenticated'::regrole AND a.privilege_type = 'SELECT' AND NOT a.is_grantable))
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure('public.fn_sud_subcontr_pachet_creeaza(bigint, text, integer, text, text, text, text, text, text, text, jsonb, uuid)')
          AND a.grantee <> p.proowner AND NOT (a.grantee = 'authenticated'::regrole AND a.privilege_type = 'EXECUTE' AND NOT a.is_grantable))
     -- drepturile proprietarului = exact cele implicite (nimic acordat altcuiva prin opțiunea de delegare, nimic retras)
     OR (SELECT array_agg(a.privilege_type || ':' || a.is_grantable ORDER BY a.privilege_type) FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
          WHERE c.oid = to_regclass('public.sud_subcontr_intentii') AND a.grantee = c.relowner)
        IS DISTINCT FROM (SELECT array_agg(a.privilege_type || ':' || a.is_grantable ORDER BY a.privilege_type) FROM pg_class c, aclexplode(acldefault('r', c.relowner)) a
          WHERE c.oid = to_regclass('public.sud_subcontr_intentii'))
     OR (SELECT count(*) FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid = to_regclass('public.sud_subcontr_intentii') AND a.grantee = 'authenticated'::regrole) <> 1
     OR (SELECT count(*) FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = to_regprocedure('public.fn_sud_subcontr_pachet_creeaza(bigint, text, integer, text, text, text, text, text, text, text, jsonb, uuid)') AND a.grantee = 'authenticated'::regrole) <> 1
     OR (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'fn_sud_subcontr_pachet_creeaza') <> 1 THEN
    RAISE EXCEPTION '20270207a: contract / RLS / ACL neasteptate (structura tabelului / drepturi in plus)';
  END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270207a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
  -- L06 / L14: lock exclusiv înaintea verificării; NOWAIT = un apel în curs (claim neconfirmat) oprește revenirea, nimic schimbat.
  LOCK TABLE public.sud_subcontr_intentii IN ACCESS EXCLUSIVE MODE NOWAIT;
  IF EXISTS (SELECT 1 FROM public.sud_subcontr_intentii) THEN
    RAISE EXCEPTION '20270207a: exista intentii / pachete create de RPC; revenirea nu sterge date';
  END IF;
END $pre$;
DROP FUNCTION public.fn_sud_subcontr_pachet_creeaza(bigint, text, integer, text, text, text, text, text, text, text, jsonb, uuid);
DROP TABLE public.sud_subcontr_intentii;
DO $post$
BEGIN
  IF to_regclass('public.sud_subcontr_intentii') IS NOT NULL OR to_regprocedure('public.fn_sud_subcontr_pachet_creeaza(bigint, text, integer, text, text, text, text, text, text, text, jsonb, uuid)') IS NOT NULL
     OR to_regtype('public.sud_subcontr_intentii') IS NOT NULL THEN
    RAISE EXCEPTION '20270207a: obiecte ramase dupa revenire';
  END IF;
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270207a: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270207a_izometrie_subcontractor_pachet_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270207a: garda final invalida';
  END IF;
END $post$;
