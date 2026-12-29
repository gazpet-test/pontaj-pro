-- REVENIRE 20270323a_raport_zilnic_tichete_rpc. Versiunea 20270323100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Sterge functia fn_raport_zilnic_tichete(bigint) si tabelul de evidenta raport_zilnic_tichete, DOAR daca sunt exact cele livrate (corpul,
-- DEFINER, proprietarul, search_path, volatilitatea, ACL exact; tabelul cu RLS, fara politici, fara drepturi client, UNIQUE livrat).
-- DATELE (L14): refuza daca evidenta are randuri - golirea ei e o decizie de date, separata, luata de om dupa ce s-a uitat la randuri
--   (fiecare rand = un tichet / o problema deja create; stergerea evidentei nu le sterge, dar pierde legatura „din ce raport au venit”).
-- Tichetele, problemele, notele si starile utilajelor scrise de functie NU se ating: sunt date de lucru obisnuite (aceeasi forma ca inainte).
-- ORDINEA: intai ecranul la versiunea fara apelul RPC (altfel telefonul primeste „functie inexistenta” si spune ca tichetele nu sunt confirmate,
--   fara nicio scriere), apoi aceasta revenire. Dupa revenire, raportul zilnic nu mai deschide tichete automate (ca intre #1046 si aceasta).
-- CONCURENTA: lacat ACCESS EXCLUSIVE NOWAIT pe evidenta INAINTEA verificarilor pe date (un apel al functiei in curs = 55P03, nimic schimbat;
--   se reia). Proba: scripts/probe/proba_20270323a_concurenta.sh (I4). Verificarea formei tabelului e pe definitiile din catalog (PG 17 si 18
--   le scriu la fel pentru aceste obiecte); o diferenta de text pe alta versiune = refuz, nu stergere.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270323a_raport_zilnic_tichete_rpc_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270323a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270323a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);   -- si pentru pg_get_constraintdef (numele tabelelor referite, nequalificate)
  IF to_regprocedure('public.fn_raport_zilnic_tichete(bigint)') IS NULL OR to_regclass('public.raport_zilnic_tichete') IS NULL THEN
    RAISE EXCEPTION '20270323a revenire: obiectele nu exista; nimic schimbat';
  END IF;
  -- INTAI lacatul care exclude orice scriitor (functia insereaza in evidenta: ROW EXCLUSIVE), tinut pana la COMMIT; ABIA APOI verificarile
  -- pe date. Fara el, un apel al functiei cu randuri necomise trece neobservat de „evidenta e goala”, iar DROP TABLE l-ar astepta si ar
  -- sterge evidenta dupa ce el comite (review r1 P1-1). NOWAIT: ocupat = 55P03, nimic schimbat; se reia cand nu mai scrie nimeni (L06).
  LOCK TABLE public.raport_zilnic_tichete IN ACCESS EXCLUSIVE MODE NOWAIT;
  -- amprenta livrata (scripts/pglite/test_raport_zilnic_tichete_local.mjs o recalculeaza din migrare si o compara cu catalogul)
  IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                 || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
        FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_raport_zilnic_tichete(bigint)')) IS DISTINCT FROM 'ee3a66803f95aa02872ff97e387b6445'
     -- ACL EXACT: beneficiar | cine a acordat | drept | transmisibil
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
                  || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
            WHERE p.oid = to_regprocedure('public.fn_raport_zilnic_tichete(bigint)')) q)
        IS DISTINCT FROM ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false']::text[] THEN
    RAISE EXCEPTION '20270323a revenire: functia nu e cea livrata de 20270323a; nimic schimbat';
  END IF;
  -- tabelul: forma EXACTA livrata - coloane (nume : tip : NOT NULL : default : identity), constrangerile cu DEFINITIA lor (CHECK-urile,
  -- FK-urile cu actiunea ON DELETE, UNIQUE cu NULLS NOT DISTINCT), indexurile, RLS pornit fara FORCE, fara politici, fara drepturi client,
  -- proprietar postgres. (fara contype 'n': PG 18 tine si NOT NULL in pg_constraint, PG 17 nu; nulabilitatea e in sirul coloanelor)
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') || ':' || a.attidentity::text, ',' ORDER BY a.attnum)
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE a.attrelid = 'public.raport_zilnic_tichete'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
       IS DISTINCT FROM 'id:bigint:true::a,raport_id:bigint:true::,fel:text:true::,activ_id:integer:false::,tichet_id:bigint:false::,problema_id:bigint:false::,nota_id:bigint:false::,rezultat:jsonb:true::,creat_de:uuid:true::,creat_la:timestamp with time zone:true:now():'
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.raport_zilnic_tichete'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity
                      AND pg_get_userbyid(c.relowner) = 'postgres')
     OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'raport_zilnic_tichete')
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) rol
                 CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) dr
                WHERE has_table_privilege(rol, 'public.raport_zilnic_tichete'::regclass, dr))
     OR (SELECT string_agg(c.conname || ':' || c.contype::text || ':' || pg_get_constraintdef(c.oid), ',' ORDER BY c.conname COLLATE "C")
           FROM pg_constraint c WHERE c.conrelid = 'public.raport_zilnic_tichete'::regclass AND c.contype <> 'n')
       IS DISTINCT FROM 'raport_zilnic_tichete_fel_activ:c:CHECK (((fel = ''avarie''::text) = (activ_id IS NOT NULL))),'
                     || 'raport_zilnic_tichete_fel_check:c:CHECK ((fel = ANY (ARRAY[''avarie''::text, ''aprovizionare''::text]))),'
                     || 'raport_zilnic_tichete_pkey:p:PRIMARY KEY (id),'
                     || 'raport_zilnic_tichete_raport_id_fkey:f:FOREIGN KEY (raport_id) REFERENCES rapoarte_zilnice(id) ON DELETE CASCADE,'
                     || 'raport_zilnic_tichete_tichet_id_fkey:f:FOREIGN KEY (tichet_id) REFERENCES tichete(id) ON DELETE SET NULL,'
                     || 'raport_zilnic_tichete_unic:u:UNIQUE NULLS NOT DISTINCT (raport_id, fel, activ_id)'
     OR (SELECT string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C") FROM pg_index i WHERE i.indrelid = 'public.raport_zilnic_tichete'::regclass)
       IS DISTINCT FROM 'CREATE UNIQUE INDEX raport_zilnic_tichete_pkey ON public.raport_zilnic_tichete USING btree (id),'
                     || 'CREATE UNIQUE INDEX raport_zilnic_tichete_unic ON public.raport_zilnic_tichete USING btree (raport_id, fel, activ_id) NULLS NOT DISTINCT' THEN
    RAISE EXCEPTION '20270323a revenire: tabelul nu e cel livrat de 20270323a; nimic schimbat';
  END IF;
  -- L14: date in evidenta = refuz (golirea e decizie separata, dupa ce omul se uita la randuri); citit SUB lacatul de mai sus, deci nicio
  -- scriere necomisa nu poate aparea intre verificare si DROP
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
