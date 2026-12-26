-- REVENIRE 20270316a_conturi_neaprobate_lista. Versiunea 20270316100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Sterge fn_conturi_neaprobate() (doar citire; nicio data de pastrat). Refuza daca functia nu e exact cea livrata (corp, DEFINER, STABLE,
-- search_path, owner, EXECUTE doar authenticated): o functie schimbata intre timp nu se sterge orb.
-- Dupa revenire ecranul "Conturi de aprobat" arata "lista nu e disponibila" (eroare vizibila, nu lista goala); aprobarea ramane neatinsa.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270316a_conturi_neaprobate_lista_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270316a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270316a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regprocedure('public.fn_conturi_neaprobate()') IS NULL THEN
    RAISE EXCEPTION '20270316a revenire: functia nu exista; nimic schimbat';
  END IF;
  -- amprenta corpului livrat: md5 pe prosrc fara CR (scripts/pglite/test_conturi_neaprobate_local.mjs o recalculeaza din migrare)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_conturi_neaprobate()'::regprocedure
                   AND md5(replace(p.prosrc, chr(13), '')) = '180bd0816021a6244d5703eabeaeea01'
                   AND p.prosecdef AND p.provolatile = 's' AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND pg_get_function_result(p.oid) = 'TABLE(auth_user_id uuid, nume text, email text, rol text, creat_la timestamp with time zone, ultima_intrare timestamp with time zone, suspendat boolean, inchis boolean, are_profil boolean, clasificat boolean, aprobabil boolean)')
     -- ACL EXACT (Jakarinos r1 P2): exact doi beneficiari (owner-ul postgres si authenticated), fara PUBLIC, fara optiune de transmitere,
     -- acordate de postgres; orice alt grant (inclusiv PUBLIC in locul lui authenticated) = deriva, nu se sterge orb
     OR (SELECT array_agg(g.x ORDER BY g.x COLLATE "C") FROM (SELECT pg_get_userbyid(a.grantor) || '>'
             || CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END || ':' || a.privilege_type || ':' || a.is_grantable AS x
           FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = 'public.fn_conturi_neaprobate()'::regprocedure) g)
        IS DISTINCT FROM ARRAY['postgres>authenticated:EXECUTE:false', 'postgres>postgres:EXECUTE:false'] THEN
    RAISE EXCEPTION '20270316a revenire: functia nu e cea livrata de 20270316a; nimic schimbat';
  END IF;
END $garda$;
SET LOCAL search_path = public, pg_temp;

DROP FUNCTION public.fn_conturi_neaprobate();

DO $post$ BEGIN
  IF to_regprocedure('public.fn_conturi_neaprobate()') IS NOT NULL THEN
    RAISE EXCEPTION '20270316a revenire: postconditia (functia stearsa) nu e indeplinita';
  END IF;
END $post$;
