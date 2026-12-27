-- REVENIRE 20270323a_raport_zilnic_tichete_rpc. Versiunea 20270323100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Sterge functia fn_raport_zilnic_tichete(bigint) si tabelul de evidenta raport_zilnic_tichete, DOAR daca sunt exact cele livrate (corpul,
-- DEFINER, proprietarul, search_path, volatilitatea, ACL exact; tabelul cu RLS, fara politici, fara drepturi client, UNIQUE livrat).
-- DATELE (L14): refuza daca evidenta are randuri - golirea ei e o decizie de date, separata, luata de om dupa ce s-a uitat la randuri
--   (fiecare rand = un tichet / o problema deja create; stergerea evidentei nu le sterge, dar pierde legatura „din ce raport au venit”).
-- Tichetele, problemele, notele si starile utilajelor scrise de functie NU se ating: sunt date de lucru obisnuite (aceeasi forma ca inainte).
-- ORDINEA: intai ecranul la versiunea fara apelul RPC (altfel telefonul primeste „functie inexistenta” si spune ca tichetele nu sunt confirmate,
--   fara nicio scriere), apoi aceasta revenire. Dupa revenire, raportul zilnic nu mai deschide tichete automate (ca intre #1046 si aceasta).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270323a_raport_zilnic_tichete_rpc_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270323a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270323a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regprocedure('public.fn_raport_zilnic_tichete(bigint)') IS NULL OR to_regclass('public.raport_zilnic_tichete') IS NULL THEN
    RAISE EXCEPTION '20270323a revenire: obiectele nu exista; nimic schimbat';
  END IF;
  -- amprenta livrata (scripts/pglite/test_raport_zilnic_tichete_local.mjs o recalculeaza din migrare si o compara cu catalogul)
  IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                 || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
        FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_raport_zilnic_tichete(bigint)')) IS DISTINCT FROM 'b9b6741783f60a431eee5e5dd3014286'
     -- ACL EXACT: beneficiar | cine a acordat | drept | transmisibil
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
                  || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
            WHERE p.oid = to_regprocedure('public.fn_raport_zilnic_tichete(bigint)')) q)
        IS DISTINCT FROM ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false']::text[] THEN
    RAISE EXCEPTION '20270323a revenire: functia nu e cea livrata de 20270323a; nimic schimbat';
  END IF;
  -- tabelul: forma livrata (coloane, RLS pornit, fara politici, fara drepturi client, constrangerile livrate), proprietar postgres
  IF (SELECT string_agg(c.column_name || ':' || c.data_type, ',' ORDER BY c.ordinal_position) FROM information_schema.columns c
        WHERE c.table_schema = 'public' AND c.table_name = 'raport_zilnic_tichete')
       IS DISTINCT FROM 'id:bigint,raport_id:bigint,fel:text,activ_id:integer,tichet_id:bigint,problema_id:bigint,nota_id:bigint,rezultat:jsonb,creat_de:uuid,creat_la:timestamp with time zone'
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.raport_zilnic_tichete'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity
                      AND pg_get_userbyid(c.relowner) = 'postgres')
     OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'raport_zilnic_tichete')
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) rol
                 CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) dr
                WHERE has_table_privilege(rol, 'public.raport_zilnic_tichete'::regclass, dr))
     -- (fara contype 'n': PG 18 tine si NOT NULL in pg_constraint, PG 17 nu; forma NOT NULL e verificata prin coloanele de mai sus + CHECK-uri)
     OR (SELECT string_agg(conname || ':' || contype::text, ',' ORDER BY conname COLLATE "C") FROM pg_constraint WHERE conrelid = 'public.raport_zilnic_tichete'::regclass AND contype <> 'n')
       IS DISTINCT FROM 'raport_zilnic_tichete_fel_activ:c,raport_zilnic_tichete_fel_check:c,raport_zilnic_tichete_pkey:p,raport_zilnic_tichete_raport_id_fkey:f,raport_zilnic_tichete_tichet_id_fkey:f,raport_zilnic_tichete_unic:u' THEN
    RAISE EXCEPTION '20270323a revenire: tabelul nu e cel livrat de 20270323a; nimic schimbat';
  END IF;
  -- L14: date in evidenta = refuz (golirea e decizie separata, dupa ce omul se uita la randuri)
  IF EXISTS (SELECT 1 FROM public.raport_zilnic_tichete) THEN
    RAISE EXCEPTION '20270323a revenire: evidenta raport_zilnic_tichete are randuri; nimic schimbat (golirea e o decizie de date separata)';
  END IF;
  -- nimic nu depinde de ele (vederi, functii, trigger-e, FK-uri din alte tabele)
  IF EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass
               AND d.refobjid = to_regprocedure('public.fn_raport_zilnic_tichete(bigint)') AND d.deptype <> 'i')
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgfoid = to_regprocedure('public.fn_raport_zilnic_tichete(bigint)'))
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.raport_zilnic_tichete'::regclass AND NOT t.tgisinternal)
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.confrelid = 'public.raport_zilnic_tichete'::regclass)
     OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_class c ON c.oid = d.objid AND c.relkind IN ('v', 'm')
                 WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = 'public.raport_zilnic_tichete'::regclass)
     OR EXISTS (SELECT 1 FROM pg_rewrite rw JOIN pg_depend d ON d.classid = 'pg_rewrite'::regclass AND d.objid = rw.oid
                 WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = 'public.raport_zilnic_tichete'::regclass AND rw.ev_class <> 'public.raport_zilnic_tichete'::regclass) THEN
    RAISE EXCEPTION '20270323a revenire: alte obiecte depind de functie / tabel; nimic schimbat';
  END IF;
END $garda$;
SET LOCAL search_path = public, pg_temp;

DROP FUNCTION public.fn_raport_zilnic_tichete(bigint);
DROP TABLE public.raport_zilnic_tichete;

DO $post$ BEGIN
  IF to_regprocedure('public.fn_raport_zilnic_tichete(bigint)') IS NOT NULL OR to_regclass('public.raport_zilnic_tichete') IS NOT NULL THEN
    RAISE EXCEPTION '20270323a revenire: postconditia (obiectele sterse) nu e indeplinita';
  END IF;
  -- ce NU trebuia atins exista in continuare
  IF to_regclass('public.tichete') IS NULL OR to_regclass('public.rapoarte_zilnice') IS NULL OR to_regprocedure('public.fn_raport_santier_drept(bigint)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.tichete'::regclass AND t.tgname = 'trg_tichete_numar') THEN
    RAISE EXCEPTION '20270323a revenire: obiectele de baza lipsesc dupa revenire';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270323a_raport_zilnic_tichete_rpc_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270323a revenire: garda finala invalida';
  END IF;
END $post$;
