-- REVENIRE 20270401a_executie_tichete_proiect. Versiunea 20270401100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Scoate EXACT ce a pus 20270401a: cele 4 tabele ale tichetelor de santier (cu indecsii, politicile si trigger-ele lor), cele 26 de functii
-- fn_executie_tichet* / trg_executie_tichet*, cele 7 politici executie_tichete_obiect_* de pe storage.objects si randul bucket-ului
-- executie-tichete. Nu atinge nimic altceva (fn_executie_nod_drept si lantul ei: verificate neschimbate, inainte si dupa).
-- REFUZA (nimic schimbat) daca:
--   * exista ORICE rand in tabelele tichetelor (un tichet, un comentariu, un atasament, un rand de istoric) sau ORICE fisier in bucket:
--     tichetele oamenilor si pozele lor nu se sterg printr-o revenire tehnica (o golire ar fi o decizie separata a owner-ului, cu export);
--   * structura nu e cea pusa de migrare (aceeasi amprenta ca postconditia ei: coloane, constrangeri, indecsi, RLS, drepturi, secvente,
--     politici pe tabele si pe storage.objects, trigger-e, reguli, mostenire, randul bucket-ului, proprietatile si drepturile functiilor) sau
--     corpul vreunei functii difera (md5 fara CR) sau numarul functiilor nu e 26 - o deriva = analiza intai;
--   * un obiect strain depinde de tabelele tichetelor (o vedere, o cheie straina): DROP fara CASCADE refuza singur.
-- Ordinea lock-urilor (L06): executie_proiecte -> employees (SHARE ROW EXCLUSIVE) -> storage.objects (ACCESS EXCLUSIVE), ca in migrare ->
--   tabelele tichetelor (ACCESS EXCLUSIVE, de la copii spre parinte), INAINTEA verificarilor.
-- Dupa revenire ecranul (daca e deja livrat) primeste PGRST202 / PGRST205 si ascunde cardul tichetelor - nu scrie nimic.
-- IZO_PORTI: neatins — doar obiectele executie_tichet* puse de 20270401a si randul bucket-ului lor (executie-tichete), fara SQL dinamic.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270401a_executie_tichete_proiect_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270401a revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270401a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270401a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regclass('public.executie_tichete') IS NULL OR to_regclass('public.executie_tichete_comentarii') IS NULL
     OR to_regclass('public.executie_tichete_atasamente') IS NULL OR to_regclass('public.executie_tichete_istoric') IS NULL THEN
    RAISE EXCEPTION '20270401a revenire: tabelele tichetelor lipsesc (migrarea nu e aplicata?); nimic schimbat';
  END IF;
END $garda$;
SET LOCAL search_path = public, pg_temp;
-- textul deparsat (definitii, expresii) nu depinde de setarile sesiunii: amprentele si sirurile exacte se compara pe aceeasi forma
SET LOCAL quote_all_identifiers = off;

-- L14 / L06: lock-urile INAINTEA verificarilor
LOCK TABLE public.executie_proiecte IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE storage.objects IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.executie_tichete_istoric, public.executie_tichete_atasamente, public.executie_tichete_comentarii, public.executie_tichete
  IN ACCESS EXCLUSIVE MODE;

-- >>> LANT_DREPT_20270401a (identic in migrare si in revenire; test: supabase/tests/20270401a_executie_tichete_proiect.test.js)
-- Lantul functiei de drept chemate de politici si RPC-uri (fn_executie_nod_drept) si al celor chemate de ea: amprenta corpului (fara CR) +
-- proprietatile, aceleasi valori ca 20270328a / 20261225a (corpurile din 20261209a, neschimbate de atunci).
CREATE FUNCTION pg_temp.lant_20270401a(p_moment text) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $lant$
DECLARE v_rau text;
BEGIN
  SELECT string_agg(a.semnatura, ', ' ORDER BY a.semnatura) INTO v_rau
    FROM (VALUES
      ('public.fn_executie_nod_drept(bigint, boolean)', '1f0faa030d0459412aafb6e1a024beff', true, true),
      ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155', true, true),
      ('public.fn_executie_acces_nerestrans()', 'b863c5324684dbf4eb9af81474fbc4e1', true, true),
      ('public.fn_executie_acces_nerestrans_cont(uuid)', '9a07e0089139e54ba5c6a0cfaaf093cc', false, false),
      ('public.fn_executie_acces_lista(boolean)', 'd9e123a46b83530a7203d4a24da5cf9b', true, false),
      ('public.fn_executie_acces_lista_cont(uuid, boolean)', 'e7cf9b852002a1c1cbe781772c33bf0c', false, false)
    ) a(semnatura, amprenta, definer, cu_auth)
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
   WHERE p.oid IS NULL
      OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
      OR p.prolang IS DISTINCT FROM (SELECT oid FROM pg_language WHERE lanname = 'sql')
      OR p.prosecdef IS DISTINCT FROM a.definer
      OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
      OR p.prorettype IS DISTINCT FROM (CASE WHEN a.semnatura LIKE '%lista%' THEN 'bigint[]'::regtype ELSE 'boolean'::regtype END)::oid
      OR p.provolatile IS DISTINCT FROM 's'
      OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
      OR has_function_privilege('anon', p.oid, 'EXECUTE')
      OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.cu_auth;
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270401a: lantul de drept (%) difera de amprenta revizuita: %', p_moment, v_rau;
  END IF;
END $lant$;
-- <<< LANT_DREPT_20270401a
-- >>> STRUCTURA_20270401a (identic in migrare si in revenire)
-- Structura si securitatea obiectelor tichetelor, in forma canonica: coloanele (tip, NOT NULL, identitate, valoarea implicita), constrangerile
-- (fara cele NOT NULL, care pe PG 18 apar si in pg_constraint), indecsii, apoi pe fiecare tabel proprietarul, RLS / FORCE RLS si drepturile
-- (rol|drept|grant option), drepturile pe coloane, secventele (proprietar + drepturi), politicile (pe tabele SI cele executie_tichete_* pe
-- storage.objects), trigger-ele, regulile, mostenirea, randul bucket-ului si toate functiile (proprietar, limbaj, volatilitate, tip intors,
-- DEFINER, strict / leakproof / parallel, proconfig, EXECUTE cu grant option). Postconditia migrarii si revenirea compara md5-ul ei cu ACEEASI
-- valoare: o deriva oriunde aici = aplicarea pica / revenirea refuza (corpurile functiilor au amprentele lor separate).
CREATE FUNCTION pg_temp.structura_20270401a() RETURNS text
LANGUAGE sql STABLE SET search_path = public, pg_temp SET quote_all_identifiers = off AS $str$
  WITH t AS (SELECT c.oid, c.relname, c.relowner, c.relrowsecurity, c.relforcerowsecurity, c.relacl, c.relpersistence, c.relreplident, c.reloptions
               FROM pg_class c
              WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
                AND c.relname IN ('executie_tichete', 'executie_tichete_comentarii', 'executie_tichete_atasamente', 'executie_tichete_istoric')),
  sq AS (SELECT c.oid, c.oid::regclass::text AS nume, c.relowner, c.relacl, c.relpersistence FROM pg_class c
          WHERE c.relkind = 'S'
            AND ((c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'executie\_tichete%')
                 OR c.oid IN (SELECT dp.objid FROM pg_depend dp
                               WHERE dp.classid = 'pg_class'::regclass AND dp.refclassid = 'pg_class'::regclass AND dp.refobjid IN (SELECT t.oid FROM t)))),
  fn AS (SELECT p.* FROM pg_proc p
          WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_executie\_tichet%' OR p.proname LIKE 'trg\_executie\_tichet%'))
  SELECT string_agg(q.x, chr(10) ORDER BY q.x COLLATE "C") FROM (
    SELECT 'col ' || t.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' nn=' || a.attnotnull::text
           || ' id=' || a.attidentity::text || ' gen=' || a.attgenerated::text || ' def=' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-')
           || ' colatie=' || coalesce((SELECT format('%I.%I', cn.nspname, co.collname) FROM pg_collation co JOIN pg_namespace cn ON cn.oid = co.collnamespace
                                        WHERE co.oid = a.attcollation), '-')
           || ' acl=' || coalesce((SELECT string_agg(g.x, ',' ORDER BY g.x COLLATE "C") FROM (
                SELECT (CASE WHEN e.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee)::text END) || '|' || e.privilege_type || '|' || e.is_grantable::text AS x
                  FROM aclexplode(a.attacl) e) g), '-') AS x
      FROM t JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
      LEFT JOIN pg_attrdef d ON d.adrelid = t.oid AND d.adnum = a.attnum
    UNION ALL
    SELECT 'con ' || t.relname || '.' || k.conname || ' ' || pg_get_constraintdef(k.oid)
      FROM t JOIN pg_constraint k ON k.conrelid = t.oid WHERE k.contype <> 'n'
    UNION ALL
    SELECT 'idx ' || pg_get_indexdef(i.indexrelid) || ' valid=' || i.indisvalid::text FROM t JOIN pg_index i ON i.indrelid = t.oid
    UNION ALL
    SELECT 'tab ' || t.relname || ' owner=' || pg_get_userbyid(t.relowner)::text || ' rls=' || t.relrowsecurity::text
           || ' force=' || t.relforcerowsecurity::text || ' persist=' || t.relpersistence::text || ' replident=' || t.relreplident::text
           || ' optiuni=' || coalesce(array_to_string(t.reloptions, ','), '-')
           || ' acl=' || coalesce((SELECT string_agg(g.x, ',' ORDER BY g.x COLLATE "C") FROM (
                SELECT (CASE WHEN e.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee)::text END) || '|' || e.privilege_type || '|' || e.is_grantable::text AS x
                  FROM aclexplode(coalesce(t.relacl, acldefault('r', t.relowner))) e) g), '-')
      FROM t
    UNION ALL
    SELECT 'seq ' || sq.nume || ' owner=' || pg_get_userbyid(sq.relowner)::text || ' persist=' || sq.relpersistence::text
           || ' param=' || coalesce((SELECT format_type(s.seqtypid, NULL) || '/' || s.seqstart::text || '/' || s.seqincrement::text || '/' || s.seqmin::text
                                            || '/' || s.seqmax::text || '/' || s.seqcache::text || '/' || s.seqcycle::text
                                       FROM pg_sequence s WHERE s.seqrelid = sq.oid), '-')
           || ' acl=' || coalesce((SELECT string_agg(g.x, ',' ORDER BY g.x COLLATE "C") FROM (
                SELECT (CASE WHEN e.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee)::text END) || '|' || e.privilege_type || '|' || e.is_grantable::text AS x
                  FROM aclexplode(coalesce(sq.relacl, acldefault('s', sq.relowner))) e) g), '-')
      FROM sq
    UNION ALL
    SELECT 'dep ' || dp.objid::regclass::text || ' > ' || dp.refobjid::regclass::text || '.'
           || coalesce((SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid = dp.refobjid AND a.attnum = dp.refobjsubid), '-') || ' tip=' || dp.deptype::text
      FROM pg_depend dp
     WHERE dp.classid = 'pg_class'::regclass AND dp.refclassid = 'pg_class'::regclass AND dp.objid IN (SELECT sq.oid FROM sq)
    UNION ALL
    SELECT 'pol ' || t.relname || '.' || po.polname || ' cmd=' || po.polcmd::text || ' perm=' || po.polpermissive::text
           || ' roluri=' || array_to_string(ARRAY(SELECT z.r FROM (SELECT CASE WHEN x = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(x)::text END AS r
                                                                     FROM unnest(po.polroles) x) z ORDER BY z.r COLLATE "C"), '+')
           || ' using=' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ' check=' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-')
      FROM t JOIN pg_policy po ON po.polrelid = t.oid
    UNION ALL
    -- politicile bucket-ului pe storage.objects (doar cele cu prefixul tichetelor)
    SELECT 'polobj ' || po.polname || ' cmd=' || po.polcmd::text || ' perm=' || po.polpermissive::text
           || ' roluri=' || array_to_string(ARRAY(SELECT z.r FROM (SELECT CASE WHEN x = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(x)::text END AS r
                                                                     FROM unnest(po.polroles) x) z ORDER BY z.r COLLATE "C"), '+')
           || ' using=' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ' check=' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-')
      FROM pg_policy po WHERE po.polrelid = 'storage.objects'::regclass AND po.polname LIKE 'executie\_tichete%'
    UNION ALL
    SELECT 'bucket ' || b.id || ' nume=' || b.name || ' public=' || coalesce(b.public::text, '-') || ' limita=' || coalesce(b.file_size_limit::text, '-')
           || ' tipuri=' || coalesce(array_to_string(b.allowed_mime_types, ','), '-')
      FROM storage.buckets b WHERE b.id = 'executie-tichete'
    UNION ALL
    SELECT 'trg ' || t.relname || '.' || tg.tgname || ' tip=' || tg.tgtype::text || ' activ=' || tg.tgenabled::text || ' fn=' || tg.tgfoid::regprocedure::text
           || ' nargs=' || tg.tgnargs::text || ' cond=' || (tg.tgqual IS NOT NULL)::text || ' intern=' || tg.tgisinternal::text
           || ' coloane=' || coalesce(tg.tgattr::text, '-')
      FROM t JOIN pg_trigger tg ON tg.tgrelid = t.oid AND NOT tg.tgisinternal
    UNION ALL
    SELECT 'fk ' || t.relname || '.' || k.conname || ' rel=' || tg.tgrelid::regclass::text || ' fn=' || tg.tgfoid::regprocedure::text
           || ' tip=' || tg.tgtype::text || ' activ=' || tg.tgenabled::text || ' coloane=' || coalesce(tg.tgattr::text, '-')
           || ' amanabil=' || tg.tgdeferrable::text || '/' || tg.tginitdeferred::text
      FROM t JOIN pg_constraint k ON k.conrelid = t.oid AND k.contype = 'f' JOIN pg_trigger tg ON tg.tgconstraint = k.oid
    UNION ALL
    SELECT 'regula ' || t.relname || '.' || rw.rulename || ' ' || pg_get_ruledef(rw.oid) || ' activ=' || rw.ev_enabled::text
      FROM t JOIN pg_rewrite rw ON rw.ev_class = t.oid
    UNION ALL
    SELECT 'mostenire ' || i.inhparent::regclass::text || ' > ' || i.inhrelid::regclass::text
      FROM pg_inherits i WHERE i.inhparent IN (SELECT t.oid FROM t) OR i.inhrelid IN (SELECT t.oid FROM t)
    UNION ALL
    SELECT 'fn ' || fn.oid::regprocedure::text || ' owner=' || pg_get_userbyid(fn.proowner)::text
           || ' lang=' || (SELECT l.lanname::text FROM pg_language l WHERE l.oid = fn.prolang) || ' vol=' || fn.provolatile::text
           || ' ret=' || format_type(fn.prorettype, NULL) || ' setof=' || fn.proretset::text || ' definer=' || fn.prosecdef::text
           || ' kind=' || fn.prokind::text || ' strict=' || fn.proisstrict::text || ' leakproof=' || fn.proleakproof::text
           || ' parallel=' || fn.proparallel::text || ' cfg=' || coalesce(array_to_string(fn.proconfig, ';'), '-')
           || ' args=' || pg_get_function_arguments(fn.oid) || ' implicite=' || fn.pronargdefaults::text
           || ' cost=' || fn.procost::text || ' randuri=' || fn.prorows::text || ' suport=' || fn.prosupport::regproc::text
           || ' acl=' || coalesce((SELECT string_agg(g.x, ',' ORDER BY g.x COLLATE "C") FROM (
                SELECT (CASE WHEN e.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee)::text END) || '|' || e.privilege_type || '|' || e.is_grantable::text AS x
                  FROM aclexplode(coalesce(fn.proacl, acldefault('f', fn.proowner))) e) g), '-')
      FROM fn
  ) q
$str$;
-- <<< STRUCTURA_20270401a
DO $lant_inainte$ BEGIN PERFORM pg_temp.lant_20270401a('revenire inainte'); END $lant_inainte$;

DO $pre$
DECLARE r record; s text;
BEGIN
  -- structura: exact cea pusa de migrare (aceeasi amprenta ca postconditia ei)
  s := pg_temp.structura_20270401a();
  IF md5(s) IS DISTINCT FROM 'cd3a2e84917bfac55e5fa080343c01c6' THEN
    RAISE EXCEPTION '20270401a revenire: structura tichetelor nu e cea pusa de 20270401a (md5 %); nimic schimbat: %', md5(s), s;
  END IF;
  -- tichetele si pozele oamenilor nu se sterg printr-o revenire
  IF EXISTS (SELECT 1 FROM public.executie_tichete) OR EXISTS (SELECT 1 FROM public.executie_tichete_comentarii)
     OR EXISTS (SELECT 1 FROM public.executie_tichete_atasamente) OR EXISTS (SELECT 1 FROM public.executie_tichete_istoric)
     OR EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'executie-tichete') THEN
    RAISE EXCEPTION '20270401a revenire: exista tichete de santier (% tichete, % comentarii, % atasamente, % fisiere); revenirea nu sterge tichete - nimic schimbat',
      (SELECT count(*) FROM public.executie_tichete), (SELECT count(*) FROM public.executie_tichete_comentarii),
      (SELECT count(*) FROM public.executie_tichete_atasamente), (SELECT count(*) FROM storage.objects o WHERE o.bucket_id = 'executie-tichete');
  END IF;
  -- corpurile functiilor: exact cele 26 ale migrarii (proprietatile si drepturile lor sunt in amprenta structurii)
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_executie_tichet_ataseaza(bigint, text, text, text)', 'df4fca98de761a5640bbe5fcfe4ca2e2'),
      ('public.fn_executie_tichet_blocheaza(bigint, bigint)', 'a4705009b86835087d61bc6d9d5e6d6f'),
      ('public.fn_executie_tichet_cale_ok(text)', '9f6925f828916f537d004f4fba06a671'),
      ('public.fn_executie_tichet_comenteaza(bigint, uuid, text)', '488c2e49406d98a20133b046f6ed7bed'),
      ('public.fn_executie_tichet_curata(text)', '3c6b82aa74f81b98236f8e4f68de7e1f'),
      ('public.fn_executie_tichet_data(jsonb)', '605a6a5608fd034986c525ca527d1015'),
      ('public.fn_executie_tichet_deschide(uuid, jsonb)', 'cb210e7cd10818d741c01f23158f53a1'),
      ('public.fn_executie_tichet_detalii(bigint)', '79eaf212535123002c300f10cc8a8275'),
      ('public.fn_executie_tichet_id(jsonb)', 'f164923c3610fc5ccd137a4dc4d76eae'),
      ('public.fn_executie_tichet_inchide(bigint, bigint, text)', '354a29a9dd950d0b93c2a06a381e5b46'),
      ('public.fn_executie_tichet_modifica(bigint, bigint, jsonb)', 'c000cf575d4e40fcb4e30025d1491600'),
      ('public.fn_executie_tichet_negasit()', '194b2a32cb95e3ae63dad7cf97e37dc5'),
      ('public.fn_executie_tichet_obiect_permis(text)', '619ec7814bad4042f747bad53e0cce43'),
      ('public.fn_executie_tichet_poate_deschide(bigint)', '98cb878ce32e2d4b398a96cdd13c1da4'),
      ('public.fn_executie_tichet_poate_gestiona(bigint)', 'ae23eec1718acbb9699ebb05650ef55b'),
      ('public.fn_executie_tichet_redeschide(bigint, bigint, text)', '5226610b41632892b3d233ac1fabd750'),
      ('public.fn_executie_tichet_refuz(text, text, text, jsonb)', '821af67ff6290ae0246bb1b401a9186a'),
      ('public.fn_executie_tichet_text_lung_ok(text, integer)', 'bf6b576090fd08112211c31d914def53'),
      ('public.fn_executie_tichet_text_ok(text, integer)', '5d4aaf91c48c547d169e44a27244af7b'),
      ('public.fn_executie_tichet_valideaza(jsonb, boolean)', 'b7bd3beecfa1933bb7369e0deb21d06e'),
      ('public.fn_executie_tichete_lista(bigint)', 'b3c530b3c800acf66b9aae6431115f37'),
      ('public.trg_executie_tichet_atasament_istoric()', '5d058f3277d683a806b4c63b24920970'),
      ('public.trg_executie_tichet_autor()', 'fa69ad1b42c3615690fa0444ce43878d'),
      ('public.trg_executie_tichet_doar_adaugare()', 'deacfea2a1a2feac9be91e60e2ce3d6d'),
      ('public.trg_executie_tichet_garda()', '37241cddab6ada8db92734e806d7b6d7'),
      ('public.trg_executie_tichet_istoric()', 'b4e3e25e0bc813def585088b224664c8')
    ) v(semnatura, amprenta) LOOP
    IF to_regprocedure(r.semnatura) IS NULL
       OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure(r.semnatura)) IS DISTINCT FROM r.amprenta THEN
      RAISE EXCEPTION '20270401a revenire: functia % nu e cea pusa de 20270401a (corpul difera sau lipseste); nimic schimbat', r.semnatura;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        AND (p.proname LIKE 'fn\_executie\_tichet%' OR p.proname LIKE 'trg\_executie\_tichet%')) <> 26 THEN
    RAISE EXCEPTION '20270401a revenire: numarul functiilor tichetelor nu e 26 (o functie straina cu acelasi prefix?); nimic schimbat';
  END IF;
END $pre$;

-- schimbarea inversa: intai politicile Storage (nimeni nu mai incarca / citeste fisiere) si randul bucket-ului, apoi RPC-urile (nimeni nu mai
-- scrie), functia care intoarce randul tabelului, tabelele (copii -> parinte), apoi functiile interne (cele de forma dupa tabele: CHECK-urile
-- depind de ele)
DROP POLICY executie_tichete_obiect_r_anon ON storage.objects;
DROP POLICY executie_tichete_obiect_r_stergere ON storage.objects;
DROP POLICY executie_tichete_obiect_r_modificare ON storage.objects;
DROP POLICY executie_tichete_obiect_r_incarcare ON storage.objects;
DROP POLICY executie_tichete_obiect_r_citire ON storage.objects;
DROP POLICY executie_tichete_obiect_incarcare ON storage.objects;
DROP POLICY executie_tichete_obiect_citire ON storage.objects;
DO $bucket$
DECLARE v_n integer;
BEGIN
  -- Storage refuza stergerea directa din tabelele lui fara acest comutator (doar pe tranzactia curenta)
  PERFORM set_config('storage.allow_delete_query', 'true', true);
  DELETE FROM storage.buckets b WHERE b.id = 'executie-tichete';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('storage.allow_delete_query', 'false', true);
  IF v_n <> 1 THEN
    RAISE EXCEPTION '20270401a revenire: randul bucket-ului executie-tichete nu a fost gasit exact o data (%)', v_n;
  END IF;
END $bucket$;
DROP FUNCTION public.fn_executie_tichet_deschide(uuid, jsonb);
DROP FUNCTION public.fn_executie_tichet_modifica(bigint, bigint, jsonb);
DROP FUNCTION public.fn_executie_tichet_inchide(bigint, bigint, text);
DROP FUNCTION public.fn_executie_tichet_redeschide(bigint, bigint, text);
DROP FUNCTION public.fn_executie_tichet_comenteaza(bigint, uuid, text);
DROP FUNCTION public.fn_executie_tichet_ataseaza(bigint, text, text, text);
DROP FUNCTION public.fn_executie_tichete_lista(bigint);
DROP FUNCTION public.fn_executie_tichet_detalii(bigint);
DROP FUNCTION public.fn_executie_tichet_blocheaza(bigint, bigint);
DROP TABLE public.executie_tichete_istoric;
DROP TABLE public.executie_tichete_atasamente;
DROP TABLE public.executie_tichete_comentarii;
DROP TABLE public.executie_tichete;
DROP FUNCTION public.fn_executie_tichet_obiect_permis(text);
DROP FUNCTION public.fn_executie_tichet_poate_gestiona(bigint);
DROP FUNCTION public.fn_executie_tichet_poate_deschide(bigint);
DROP FUNCTION public.fn_executie_tichet_valideaza(jsonb, boolean);
DROP FUNCTION public.fn_executie_tichet_curata(text);
DROP FUNCTION public.fn_executie_tichet_negasit();
DROP FUNCTION public.trg_executie_tichet_garda();
DROP FUNCTION public.trg_executie_tichet_istoric();
DROP FUNCTION public.trg_executie_tichet_autor();
DROP FUNCTION public.trg_executie_tichet_atasament_istoric();
DROP FUNCTION public.trg_executie_tichet_doar_adaugare();
DROP FUNCTION public.fn_executie_tichet_data(jsonb);
DROP FUNCTION public.fn_executie_tichet_id(jsonb);
DROP FUNCTION public.fn_executie_tichet_cale_ok(text);
DROP FUNCTION public.fn_executie_tichet_text_lung_ok(text, integer);
DROP FUNCTION public.fn_executie_tichet_text_ok(text, integer);
DROP FUNCTION public.fn_executie_tichet_refuz(text, text, text, jsonb);

DO $post$
BEGIN
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270401a_executie_tichete_proiect_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270401a revenire post: garda final invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'executie\_tichete%')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND (p.proname LIKE 'fn\_executie\_tichet%' OR p.proname LIKE 'trg\_executie\_tichet%'))
     OR EXISTS (SELECT 1 FROM pg_policy po WHERE po.polname LIKE 'executie\_tichete%')
     OR EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = 'executie-tichete')
     OR pg_temp.structura_20270401a() IS NOT NULL THEN
    RAISE EXCEPTION '20270401a revenire post: au ramas obiecte ale tichetelor de santier';
  END IF;
END $post$;
DO $lant_dupa$ BEGIN PERFORM pg_temp.lant_20270401a('revenire dupa'); END $lant_dupa$;
DROP FUNCTION pg_temp.lant_20270401a(text);
DROP FUNCTION pg_temp.structura_20270401a();

NOTIFY pgrst, 'reload schema';
