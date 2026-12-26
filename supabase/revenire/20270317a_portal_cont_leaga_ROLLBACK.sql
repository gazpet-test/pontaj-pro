-- REVENIRE 20270317a_portal_cont_leaga. Versiunea 20270317100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Sterge fn_portal_cont_leaga(uuid) si poarta fn_portal_porti_lipsa_leaga(). Refuza daca oricare nu e exact cea livrata (corp, DEFINER /
-- INVOKER, proprietar, search_path, volatilitate, ACL exact): o functie schimbata intre timp nu se sterge orb.
-- Datele NU se ating: conturile legate intre timp de fn_portal_cont_leaga sunt conturi teren obisnuite (aceeasi stare ca ramura teren a lui
-- handle_new_user) si raman; jurnalele de audit pastreaza trecerea. Nicio tabela noua, nicio coloana, niciun drept pe tabele de refacut.
-- ORDINEA: intai edge-ul portal-cont-creeaza la versiunea fara legare (altfel edge-ul nou primeste "functie inexistenta" = 503 necunoscut,
-- fara nicio scriere), apoi aceasta revenire. Dupa revenire, un cont teren nou ramane iar in starea gresita (problema de dinainte).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270317a_portal_cont_leaga_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270317a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270317a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regprocedure('public.fn_portal_cont_leaga(uuid)') IS NULL OR to_regprocedure('public.fn_portal_porti_lipsa_leaga()') IS NULL THEN
    RAISE EXCEPTION '20270317a revenire: functiile nu exista; nimic schimbat';
  END IF;
  -- amprentele livrate (scripts/portal/leaga_amprente.mjs le recalculeaza din migrare; proba PGlite le compara cu catalogul)
  IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                 || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
        FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_cont_leaga(uuid)')) IS DISTINCT FROM 'fed36e024a2a3255fe3fc03368405ad4'
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_leaga()')
                      AND md5(replace(p.prosrc, chr(13), '')) = '378200ddaefba0c2979b78fdcf25b112' AND NOT p.prosecdef
                      AND p.provolatile = 's' AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     -- ACL EXACT: beneficiar | cine a acordat | drept | transmisibil (aceeasi forma ca in poarta)
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
                  || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
            WHERE p.oid = to_regprocedure('public.fn_portal_cont_leaga(uuid)')) q)
        IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false', 'service_role|postgres|EXECUTE|false']::text[]
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
                  || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
            WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_leaga()')) q)
        IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false']::text[] THEN
    RAISE EXCEPTION '20270317a revenire: functiile nu sunt cele livrate de 20270317a; nimic schimbat';
  END IF;
  -- nimic nu depinde de ele (vederi, alte functii prin pg_depend, trigger-e)
  IF EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass
               AND d.refobjid IN (to_regprocedure('public.fn_portal_cont_leaga(uuid)'), to_regprocedure('public.fn_portal_porti_lipsa_leaga()'))
               AND d.deptype <> 'i')
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgfoid IN (to_regprocedure('public.fn_portal_cont_leaga(uuid)'),
               to_regprocedure('public.fn_portal_porti_lipsa_leaga()'))) THEN
    RAISE EXCEPTION '20270317a revenire: alte obiecte depind de functii; nimic schimbat';
  END IF;
END $garda$;
SET LOCAL search_path = public, pg_temp;

DROP FUNCTION public.fn_portal_porti_lipsa_leaga();
DROP FUNCTION public.fn_portal_cont_leaga(uuid);

DO $post$ BEGIN
  IF to_regprocedure('public.fn_portal_cont_leaga(uuid)') IS NOT NULL OR to_regprocedure('public.fn_portal_porti_lipsa_leaga()') IS NOT NULL THEN
    RAISE EXCEPTION '20270317a revenire: postconditia (functiile sterse) nu e indeplinita';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270317a_portal_cont_leaga_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270317a revenire: garda finala invalida';
  END IF;
END $post$;
