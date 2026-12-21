-- Version 20270310100001. NEAPLICAT. Revenirea migrarii 20270310a (Ofertare: OCR local ca drum implicit pentru scanate). Runner: scripts/livrare_migrare.sh.
-- Ce face (o tranzactie, deschisa de runner):
--   * PRE: obiectele migrarii exista si sunt EXACT cele livrate (deriva = refuz: amprenta fiecarei functii, ACL-urile functiilor si ale tabelelor,
--     politicile); LOCK pe cele 3 tabele (ACCESS EXCLUSIVE, NOWAIT, ordinea banilor: plafon -> cereri -> rezervari) INAINTEA verificarii "fara date";
--   * refuza daca exista o cerere de citire locala, un plafon sau o rezervare (revenirea NU sterge date: istoricul banilor si al citirilor ramane la
--     decizie separata);
--   * sterge: cele 11 functii fn_ofertare_ocrl_*, cele 3 tabele (cu politicile si indecsii lor);
--   * POST: obiectele lipsesc; drepturile EXECUTE ale clientilor in public = inainte minus EXACT functiile fn_ofertare_ocrl_*.
-- INAINTE: workerul NAS si pasul cozii de pe serverul AI opriti (altfel cererile lor primesc erori, fara efecte); ecranul revine singur la drumul vechi
-- (RPC-ul lipsa = compatibilitate). Functiile existente chemate de migrare (garda, poarta pe cheltuiala, plafonul lunar) NU au fost schimbate.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270310a_ofertare_ocr_local_implicit_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270310a revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270310a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270310a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $pre$
DECLARE v text; s text; v_amp text;
  -- C_REVENIRE inceput (amprentele functiilor livrate: md5(corp fara CR | DEFINER | proprietar | configuratie | volatilitate), ca in migrare)
  c_functii CONSTANT jsonb := '{"public.fn_ofertare_ocrl_porneste(bigint, numeric)":"642d2a17ff94def05d7350792510331d",
    "public.fn_ofertare_ocrl_plafon_opreste(bigint)":"dc73d71b17ec466e3c4a1406dc74a513",
    "public.fn_ofertare_ocrl_anuleaza(bigint)":"fd73950c5688e648eae83f17b60e825e",
    "public.fn_ofertare_ocrl_cere(bigint, uuid, text, bigint, integer)":"4014a3c546d740779a02a668ee987205",
    "public.fn_ofertare_ocrl_preia(text)":"033b1ae370153187d5e76ab55d0011a7",
    "public.fn_ofertare_ocrl_pdf(bigint, uuid)":"8da12c735c3c79cd63869bdeb9638a14",
    "public.fn_ofertare_ocrl_heartbeat(bigint, uuid, text)":"b64c46180e3f46fa0bab5f2c3a030fab",
    "public.fn_ofertare_ocrl_rezerva(bigint, uuid, uuid, numeric, text)":"310d4fa6065586c17e0528cd61003f7d",
    "public.fn_ofertare_ocrl_deconteaza(uuid, numeric)":"417b7ab979acff7c1e7bb8374360d9d3",
    "public.fn_ofertare_ocrl_text_scrie(bigint, uuid, text, integer[], text, jsonb)":"bc2cdb4ac9bf8e897931085aecf0cd86",
    "public.fn_ofertare_ocrl_esec(bigint, uuid, text)":"939bc3903c453c757445928b678184e5"}'::jsonb;
  -- C_REVENIRE sfarsit
BEGIN
  IF to_regclass('public.ofertare_ocrl_plafon') IS NULL OR to_regclass('public.ofertare_ocrl_cereri') IS NULL
     OR to_regclass('public.ofertare_ocrl_rezervari') IS NULL THEN
    RAISE EXCEPTION '20270310a revenire: migrarea nu e aplicata (tabelele lipsesc)';
  END IF;
  -- L14: lock INAINTEA verificarii "fara date" (o cerere concurenta nu poate scrie intre verificare si DROP); NOWAIT: ocupat = refuz, nimic schimbat
  LOCK TABLE public.ofertare_ocrl_plafon, public.ofertare_ocrl_cereri, public.ofertare_ocrl_rezervari IN ACCESS EXCLUSIVE MODE NOWAIT;
  -- deriva: exact cele 11 functii livrate (nume, amprenta), nimic in plus cu prefixul
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ofertare\_ocrl\_%') <> 11 THEN
    RAISE EXCEPTION '20270310a revenire: alt numar de functii fn_ofertare_ocrl_* decat cel livrat - nimic schimbat';
  END IF;
  FOR s IN SELECT jsonb_object_keys(c_functii) LOOP
    SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
               || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
      INTO v_amp FROM pg_proc p WHERE p.oid = to_regprocedure(s);
    IF v_amp IS DISTINCT FROM (c_functii ->> s) THEN
      RAISE EXCEPTION '20270310a revenire: % lipseste sau nu e cea livrata - nimic schimbat', s;
    END IF;
  END LOOP;
  -- ACL-urile functiilor: EXACT cele livrate (ecranul: authenticated; serverul: service_role), nimic pentru anon / PUBLIC
  IF (SELECT string_agg(p.proname || ':' || x.grantee::regrole::text || ':' || x.privilege_type, ',' ORDER BY p.proname, x.grantee::regrole::text)
        FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) x
       WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ofertare\_ocrl\_%' AND x.grantee <> p.proowner)
     IS DISTINCT FROM 'fn_ofertare_ocrl_anuleaza:authenticated:EXECUTE,fn_ofertare_ocrl_cere:service_role:EXECUTE,'
       || 'fn_ofertare_ocrl_deconteaza:service_role:EXECUTE,fn_ofertare_ocrl_esec:service_role:EXECUTE,fn_ofertare_ocrl_heartbeat:service_role:EXECUTE,'
       || 'fn_ofertare_ocrl_pdf:service_role:EXECUTE,fn_ofertare_ocrl_plafon_opreste:authenticated:EXECUTE,fn_ofertare_ocrl_porneste:authenticated:EXECUTE,'
       || 'fn_ofertare_ocrl_preia:service_role:EXECUTE,fn_ofertare_ocrl_rezerva:service_role:EXECUTE,fn_ofertare_ocrl_text_scrie:service_role:EXECUTE' THEN
    RAISE EXCEPTION '20270310a revenire: drepturile functiilor nu sunt cele livrate - nimic schimbat';
  END IF;
  -- ACL-urile tabelelor si politicile: cele livrate
  IF (SELECT string_agg(c.relname || ':' || x.grantee::regrole::text || ':' || x.privilege_type, ',' ORDER BY c.relname, x.grantee::regrole::text, x.privilege_type)
        FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) x
       WHERE c.oid IN ('public.ofertare_ocrl_plafon'::regclass, 'public.ofertare_ocrl_cereri'::regclass, 'public.ofertare_ocrl_rezervari'::regclass)
         AND x.grantee <> c.relowner)
     IS DISTINCT FROM 'ofertare_ocrl_cereri:authenticated:SELECT,ofertare_ocrl_cereri:service_role:SELECT,ofertare_ocrl_plafon:authenticated:SELECT,'
       || 'ofertare_ocrl_rezervari:authenticated:SELECT'
     OR (SELECT string_agg(po.polrelid::regclass::text || ':' || po.polname || ':' || po.polcmd::text || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), ''),
                           ',' ORDER BY po.polname)
           FROM pg_policy po WHERE po.polrelid IN ('public.ofertare_ocrl_plafon'::regclass, 'public.ofertare_ocrl_cereri'::regclass,
                                                   'public.ofertare_ocrl_rezervari'::regclass))
     IS DISTINCT FROM 'ofertare_ocrl_cereri:ofertare_ocrl_cereri_select:r:( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare),'
       || 'ofertare_ocrl_plafon:ofertare_ocrl_plafon_select:r:( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare),'
       || 'ofertare_ocrl_rezervari:ofertare_ocrl_rezervari_select:r:( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare)' THEN
    RAISE EXCEPTION '20270310a revenire: drepturile / politicile tabelelor nu sunt cele livrate - nimic schimbat';
  END IF;
  -- secventa cererilor: tot fara drepturi pentru alte roluri decat proprietarul (cum a livrat-o migrarea)
  IF EXISTS (SELECT 1 FROM pg_class s CROSS JOIN LATERAL aclexplode(coalesce(s.relacl, acldefault('S', s.relowner))) x
              WHERE s.oid = 'public.ofertare_ocrl_cereri_id_seq'::regclass AND x.grantee <> s.relowner) THEN
    RAISE EXCEPTION '20270310a revenire: drepturile secventei ofertare_ocrl_cereri_id_seq nu sunt cele livrate - nimic schimbat';
  END IF;
  -- fara date (dupa lock)
  IF EXISTS (SELECT 1 FROM public.ofertare_ocrl_cereri) OR EXISTS (SELECT 1 FROM public.ofertare_ocrl_plafon)
     OR EXISTS (SELECT 1 FROM public.ofertare_ocrl_rezervari) THEN
    RAISE EXCEPTION '20270310a revenire: exista cereri de citire locala / plafoane / rezervari - revenirea nu sterge date (decizie separata)';
  END IF;
  -- nicio alta relatie nu depinde de tabelele noi (FK / vederi): DROP fara CASCADE ar pica oricum, dar refuzul e explicit
  IF EXISTS (SELECT 1 FROM pg_constraint k WHERE k.contype = 'f'
               AND k.confrelid IN ('public.ofertare_ocrl_plafon'::regclass, 'public.ofertare_ocrl_cereri'::regclass, 'public.ofertare_ocrl_rezervari'::regclass)
               AND k.conrelid NOT IN ('public.ofertare_ocrl_plafon'::regclass, 'public.ofertare_ocrl_cereri'::regclass, 'public.ofertare_ocrl_rezervari'::regclass)) THEN
    RAISE EXCEPTION '20270310a revenire: alt tabel are FK spre tabelele citirii locale - nimic schimbat';
  END IF;
  -- drepturile EXECUTE inainte (POST: dupa = inainte minus EXACT functiile fn_ofertare_ocrl_*)
  FOREACH v IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    PERFORM set_config('gazpet.ocrl_rev_exec_' || v, coalesce((SELECT string_agg(p.oid::regprocedure::text, chr(30) ORDER BY p.oid::regprocedure::text)
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege(v, p.oid, 'EXECUTE')), ''), true);
  END LOOP;
END $pre$;

DROP FUNCTION public.fn_ofertare_ocrl_porneste(bigint, numeric);
DROP FUNCTION public.fn_ofertare_ocrl_plafon_opreste(bigint);
DROP FUNCTION public.fn_ofertare_ocrl_anuleaza(bigint);
DROP FUNCTION public.fn_ofertare_ocrl_cere(bigint, uuid, text, bigint, integer);
DROP FUNCTION public.fn_ofertare_ocrl_preia(text);
DROP FUNCTION public.fn_ofertare_ocrl_pdf(bigint, uuid);
DROP FUNCTION public.fn_ofertare_ocrl_heartbeat(bigint, uuid, text);
DROP FUNCTION public.fn_ofertare_ocrl_rezerva(bigint, uuid, uuid, numeric, text);
DROP FUNCTION public.fn_ofertare_ocrl_deconteaza(uuid, numeric);
DROP FUNCTION public.fn_ofertare_ocrl_text_scrie(bigint, uuid, text, integer[], text, jsonb);
DROP FUNCTION public.fn_ofertare_ocrl_esec(bigint, uuid, text);
DROP TABLE public.ofertare_ocrl_rezervari;
DROP TABLE public.ofertare_ocrl_cereri;
DROP TABLE public.ofertare_ocrl_plafon;

DO $post$
DECLARE r text; v_ramase text[];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'ofertare\_ocrl\_%')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ofertare\_ocrl\_%') THEN
    RAISE EXCEPTION '20270310a revenire: au ramas obiecte ofertare_ocrl_*';
  END IF;
  -- drepturile EXECUTE: dupa = inainte minus EXACT functiile citirii locale (nimic altceva retras sau acordat)
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    SELECT array_agg(y ORDER BY y) INTO v_ramase FROM (
      SELECT y FROM unnest(string_to_array(current_setting('gazpet.ocrl_rev_exec_' || r, true), chr(30))) y WHERE y NOT LIKE 'fn\_ofertare\_ocrl\_%'
      EXCEPT SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege(r, p.oid, 'EXECUTE')) d;
    IF v_ramase IS NOT NULL OR EXISTS (
         SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege(r, p.oid, 'EXECUTE')
         EXCEPT SELECT y FROM unnest(string_to_array(current_setting('gazpet.ocrl_rev_exec_' || r, true), chr(30))) y) THEN
      RAISE EXCEPTION '20270310a revenire: drepturile EXECUTE ale lui % s-au schimbat altfel decat prin stergerea functiilor citirii locale', r;
    END IF;
    PERFORM set_config('gazpet.ocrl_rev_exec_' || r, '', true);
  END LOOP;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270310a_ofertare_ocr_local_implicit_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270310a revenire: garda final invalida';
  END IF;
END $post$;
