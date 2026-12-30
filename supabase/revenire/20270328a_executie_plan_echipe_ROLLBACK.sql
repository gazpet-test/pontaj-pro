-- REVENIRE 20270328a_executie_plan_echipe. Versiunea 20270328100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Scoate EXACT ce a pus 20270328a: cele 6 tabele ale planului de echipe (cu indecsii, politicile si trigger-ele lor) si cele 19 functii
-- fn_executie_plan_* / trg_executie_plan_*. Nu atinge nimic altceva (fn_executie_nod_drept si lantul ei: verificate neschimbate, inainte si dupa).
-- REFUZA (nimic schimbat) daca:
--   * exista ORICE rand in tabelele planului (un plan salvat, o saptamana creata, o operatie sau un rand de jurnal): planurile oamenilor nu se
--     sterg printr-o revenire tehnica; o golire ar fi o decizie separata a owner-ului, cu export inainte;
--   * vreun obiect nu e cel pus de migrare: corpurile functiilor (md5 fara CR), securitatea (DEFINER doar cele 2 RPC-uri), proprietarul,
--     drepturile EXECUTE, numarul de functii, politicile (5, SELECT, pe fn_executie_nod_drept) si trigger-ele (4) - o deriva = analiza intai;
--   * un obiect strain depinde de tabelele planului (o vedere, o cheie straina): DROP fara CASCADE refuza singur.
-- Ordinea lock-urilor (L06): executie_proiecte -> employees -> logistica_active (SHARE ROW EXCLUSIVE, ca in migrare) -> tabelele planului
--   (ACCESS EXCLUSIVE, de la copii spre parinti), INAINTEA verificarilor.
-- Dupa revenire ecranul (daca e deja livrat) primeste PGRST202 (functia lipseste) si arata ca planul nu e disponibil - nu scrie nimic.
-- IZO_PORTI: neatins — doar obiecte executie_plan_* puse de 20270328a, fara SQL dinamic, fara ACL / coloane / politici pe executie_proiecte.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270328a_executie_plan_echipe_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270328a revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270328a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270328a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regclass('public.executie_plan_saptamani') IS NULL OR to_regclass('public.executie_plan_echipe') IS NULL
     OR to_regclass('public.executie_plan_echipe_zile') IS NULL OR to_regclass('public.executie_plan_alocari') IS NULL
     OR to_regclass('public.executie_plan_operatii') IS NULL OR to_regclass('public.executie_plan_jurnal') IS NULL THEN
    RAISE EXCEPTION '20270328a revenire: tabelele planului lipsesc (migrarea nu e aplicata?); nimic schimbat';
  END IF;
END $garda$;
SET LOCAL search_path = public, pg_temp;
-- textul deparsat (definitii, expresii) nu depinde de setarile sesiunii: amprentele si sirurile exacte se compara pe aceeasi forma
SET LOCAL quote_all_identifiers = off;

-- L14 / L06: lock-urile INAINTEA verificarilor
LOCK TABLE public.executie_proiecte IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.logistica_active IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.executie_plan_jurnal, public.executie_plan_operatii, public.executie_plan_alocari, public.executie_plan_echipe_zile,
  public.executie_plan_echipe, public.executie_plan_saptamani IN ACCESS EXCLUSIVE MODE;

-- >>> LANT_DREPT_20270328a (identic in migrare si in revenire; test: supabase/tests/20270328a_executie_plan_echipe.test.js)
-- Lantul functiei de drept chemate de politici si RPC-uri (fn_executie_nod_drept) si al celor chemate de ea: amprenta corpului (fara CR) +
-- proprietatile, aceleasi valori ca 20261225a (corpurile din 20261209a, neschimbate de atunci).
CREATE FUNCTION pg_temp.lant_20270328a(p_moment text) RETURNS void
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
    RAISE EXCEPTION '20270328a: lantul de drept (%) difera de amprenta revizuita: %', p_moment, v_rau;
  END IF;
END $lant$;
-- <<< LANT_DREPT_20270328a

-- >>> STRUCTURA_20270328a (identic in migrare si in revenire)
-- Structura si securitatea obiectelor planului, in forma canonica: coloanele (tip, NOT NULL, identitate, valoarea implicita), constrangerile
-- (fara cele NOT NULL, care pe PG 18 apar si in pg_constraint), indecsii, apoi pe fiecare tabel proprietarul, RLS / FORCE RLS si drepturile
-- (rol|drept|grant option), drepturile pe coloane, secventele (proprietar + drepturi), politicile, trigger-ele si toate functiile planului
-- (proprietar, limbaj, volatilitate, tip intors, DEFINER, strict / leakproof / parallel, proconfig, EXECUTE cu grant option). Postconditia
-- migrarii si revenirea compara md5-ul ei cu ACEEASI valoare: o deriva oriunde aici = aplicarea pica / revenirea refuza (corpurile functiilor
-- au amprentele lor separate).
CREATE FUNCTION pg_temp.structura_20270328a() RETURNS text
LANGUAGE sql STABLE SET search_path = public, pg_temp SET quote_all_identifiers = off AS $str$
  WITH t AS (SELECT c.oid, c.relname, c.relowner, c.relrowsecurity, c.relforcerowsecurity, c.relacl, c.relpersistence, c.relreplident, c.reloptions
               FROM pg_class c
              WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
                AND c.relname IN ('executie_plan_saptamani', 'executie_plan_echipe', 'executie_plan_echipe_zile', 'executie_plan_alocari',
                                  'executie_plan_operatii', 'executie_plan_jurnal')),
  -- secventele: cele cu prefixul planului SI orice secventa (din orice schema) legata prin pg_depend de o coloana a planului
  -- (OWNED BY / identity: DROP TABLE ar sterge-o si pe ea, chiar fara CASCADE)
  sq AS (SELECT c.oid, c.oid::regclass::text AS nume, c.relowner, c.relacl, c.relpersistence FROM pg_class c
          WHERE c.relkind = 'S'
            AND ((c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'executie\_plan\_%')
                 OR c.oid IN (SELECT dp.objid FROM pg_depend dp
                               WHERE dp.classid = 'pg_class'::regclass AND dp.refclassid = 'pg_class'::regclass AND dp.refobjid IN (SELECT t.oid FROM t)))),
  fn AS (SELECT p.* FROM pg_proc p
          WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_executie\_plan\_%' OR p.proname LIKE 'trg\_executie\_plan\_%'))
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
    -- legaturile secventa -> coloana (tipul dependentei: i = identity, a = OWNED BY), pentru orice secventa a planului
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
    SELECT 'trg ' || t.relname || '.' || tg.tgname || ' tip=' || tg.tgtype::text || ' activ=' || tg.tgenabled::text || ' fn=' || tg.tgfoid::regprocedure::text
           || ' nargs=' || tg.tgnargs::text || ' cond=' || (tg.tgqual IS NOT NULL)::text || ' intern=' || tg.tgisinternal::text
           || ' coloane=' || coalesce(tg.tgattr::text, '-')
      FROM t JOIN pg_trigger tg ON tg.tgrelid = t.oid AND NOT tg.tgisinternal
    UNION ALL
    -- trigger-ele interne ale cheilor straine ale planului (pe ambele capete), identificate prin constrangere + relatie + functie + eveniment
    -- (numele lor generate contin OID-uri): activarea si coloanele evenimentului
    SELECT 'fk ' || t.relname || '.' || k.conname || ' rel=' || tg.tgrelid::regclass::text || ' fn=' || tg.tgfoid::regprocedure::text
           || ' tip=' || tg.tgtype::text || ' activ=' || tg.tgenabled::text || ' coloane=' || coalesce(tg.tgattr::text, '-')
           || ' amanabil=' || tg.tgdeferrable::text || '/' || tg.tginitdeferred::text
      FROM t JOIN pg_constraint k ON k.conrelid = t.oid AND k.contype = 'f' JOIN pg_trigger tg ON tg.tgconstraint = k.oid
    UNION ALL
    -- regulile (CREATE RULE pot devia scrierile, ex. ON INSERT DO INSTEAD NOTHING pe jurnal): planul nu are niciuna
    SELECT 'regula ' || t.relname || '.' || rw.rulename || ' ' || pg_get_ruledef(rw.oid) || ' activ=' || rw.ev_enabled::text
      FROM t JOIN pg_rewrite rw ON rw.ev_class = t.oid
    UNION ALL
    -- mostenirea / partitiile (un tabel copil atasat ar primi randuri ocolind constrangerile proprii): planul nu are niciuna
    SELECT 'mostenire ' || i.inhparent::regclass::text || ' > ' || i.inhrelid::regclass::text
      FROM pg_inherits i WHERE i.inhparent IN (SELECT t.oid FROM t) OR i.inhrelid IN (SELECT t.oid FROM t)
    UNION ALL
    SELECT 'fn ' || fn.oid::regprocedure::text || ' owner=' || pg_get_userbyid(fn.proowner)::text
           || ' lang=' || (SELECT l.lanname::text FROM pg_language l WHERE l.oid = fn.prolang) || ' vol=' || fn.provolatile::text
           || ' ret=' || format_type(fn.prorettype, NULL) || ' setof=' || fn.proretset::text || ' definer=' || fn.prosecdef::text
           || ' kind=' || fn.prokind::text || ' strict=' || fn.proisstrict::text || ' leakproof=' || fn.proleakproof::text
           || ' parallel=' || fn.proparallel::text || ' cfg=' || coalesce(array_to_string(fn.proconfig, ';'), '-')
           -- argumentele cu valorile lor implicite (expresii executabile, pastrate separat de corp), costul, randurile, functia de suport
           || ' args=' || pg_get_function_arguments(fn.oid) || ' implicite=' || fn.pronargdefaults::text
           || ' cost=' || fn.procost::text || ' randuri=' || fn.prorows::text || ' suport=' || fn.prosupport::regproc::text
           || ' acl=' || coalesce((SELECT string_agg(g.x, ',' ORDER BY g.x COLLATE "C") FROM (
                SELECT (CASE WHEN e.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee)::text END) || '|' || e.privilege_type || '|' || e.is_grantable::text AS x
                  FROM aclexplode(coalesce(fn.proacl, acldefault('f', fn.proowner))) e) g), '-')
      FROM fn
  ) q
$str$;
-- <<< STRUCTURA_20270328a
DO $lant_inainte$ BEGIN PERFORM pg_temp.lant_20270328a('revenire inainte'); END $lant_inainte$;

DO $pre$
DECLARE r record; v_acl text[]; s text;
BEGIN
  -- structura tabelelor: exact cea pusa de migrare (aceeasi amprenta ca postconditia ei); o coloana / constrangere / un index adaugat = analiza intai
  s := pg_temp.structura_20270328a();
  IF md5(s) IS DISTINCT FROM '708747458e805afd6a93a8c57eba8115' THEN
    RAISE EXCEPTION '20270328a revenire: structura tabelelor planului nu e cea pusa de 20270328a (md5 %); nimic schimbat: %', md5(s), s;
  END IF;
  -- planurile salvate nu se sterg printr-o revenire
  IF EXISTS (SELECT 1 FROM public.executie_plan_saptamani) OR EXISTS (SELECT 1 FROM public.executie_plan_echipe)
     OR EXISTS (SELECT 1 FROM public.executie_plan_echipe_zile) OR EXISTS (SELECT 1 FROM public.executie_plan_alocari)
     OR EXISTS (SELECT 1 FROM public.executie_plan_operatii) OR EXISTS (SELECT 1 FROM public.executie_plan_jurnal) THEN
    RAISE EXCEPTION '20270328a revenire: exista planuri de echipe salvate (% saptamani, % alocari, % operatii); revenirea nu sterge planuri - nimic schimbat',
      (SELECT count(*) FROM public.executie_plan_saptamani), (SELECT count(*) FROM public.executie_plan_alocari),
      (SELECT count(*) FROM public.executie_plan_operatii);
  END IF;
  -- functiile: exact cele 19 ale migrarii (corp, securitate, proprietar, drepturi)
  FOR r IN SELECT * FROM (VALUES
      ('public.trg_executie_plan_doar_adaugare()', '9bbaa7c33ee3a43a3efba44137c47c21', false, false),
      ('public.fn_executie_plan_refuz(text, text, text, jsonb)', '821af67ff6290ae0246bb1b401a9186a', false, false),
      ('public.fn_executie_plan_azi()', 'f452f33a437fa60716da573f3d6014b8', false, false),
      ('public.fn_executie_plan_data(jsonb)', '605a6a5608fd034986c525ca527d1015', false, false),
      ('public.fn_executie_plan_chei(jsonb)', '80b72dcfa59729d1abcd9982a7ce24dd', false, false),
      ('public.fn_executie_plan_text_ok(text, integer)', '5d4aaf91c48c547d169e44a27244af7b', false, false),
      ('public.fn_executie_plan_id(jsonb, bigint)', 'b0964fb39e0ca869c0dc60179cd26c40', false, false),
      ('public.fn_executie_plan_canonic(text)', 'f2060659a4832c7dbe4722e0625bc03a', false, false),
      ('public.fn_executie_plan_sarcina_ok(jsonb)', '1ce129fa6d950c1bc6a3bd5ce5d4c47a', false, false),
      ('public.fn_executie_plan_valideaza(jsonb)', 'd4e051277d667fa2348e9e63e73885c1', false, false),
      ('public.fn_executie_plan_sursa(bigint, date)', '26c123572f802091fe38303164e18130', false, false),
      ('public.fn_executie_plan_membri(date, bigint, boolean, integer[], integer[])', '1c3847787cf7a6bb88671366a7064605', false, false),
      ('public.fn_executie_plan_stare(bigint, date)', 'f275026ce334bb2ab1bdeeef3c2807fb', false, false),
      ('public.fn_executie_plan_disponibilitate(bigint, date, integer[], integer[])', '7332c87f09fbffda788eb2b4dd336da4', false, false),
      ('public.fn_executie_plan_liste(bigint, date, integer[])', '2e9f6e3cdda6bacff722af337228ae4e', false, false),
      ('public.fn_executie_plan_raspuns(bigint, date, integer[], integer[])', '1e774f0eb1b14f4ea1507ee032506336', false, false),
      ('public.fn_executie_plan_aplica(jsonb, text)', '511b3c709545c8660c60d3bc5f3fb960', false, false),
      ('public.fn_executie_plan_citeste(bigint, date, jsonb)', '5fcd5e8b851a1149ee08eaf291bda505', true, true),
      ('public.fn_executie_plan_salveaza_lot(jsonb)', 'f21de22edbf6d36111df98790a6cffb9', true, true)
    ) v(semnatura, amprenta, definer, rpc) LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
        FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       WHERE p.oid = to_regprocedure(r.semnatura)) q;
    IF to_regprocedure(r.semnatura) IS NULL
       OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure(r.semnatura)) IS DISTINCT FROM r.amprenta
       OR (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = to_regprocedure(r.semnatura)) IS DISTINCT FROM r.definer
       OR (SELECT pg_get_userbyid(p.proowner) FROM pg_proc p WHERE p.oid = to_regprocedure(r.semnatura)) IS DISTINCT FROM 'postgres'
       OR (SELECT p.proconfig FROM pg_proc p WHERE p.oid = to_regprocedure(r.semnatura))
            IS DISTINCT FROM (CASE WHEN r.semnatura = 'public.fn_executie_plan_salveaza_lot(jsonb)'
                                   THEN ARRAY['search_path=public, pg_temp', 'lock_timeout=1s'] ELSE ARRAY['search_path=public, pg_temp'] END)
       OR v_acl IS DISTINCT FROM (CASE WHEN r.rpc THEN ARRAY['authenticated|EXECUTE|false', 'postgres|EXECUTE|false'] ELSE ARRAY['postgres|EXECUTE|false'] END)::text[] THEN
      RAISE EXCEPTION '20270328a revenire: functia % nu e cea pusa de 20270328a (corp / securitate / proprietar / setari / drepturi: %); nimic schimbat',
        r.semnatura, v_acl;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        AND (p.proname LIKE 'fn\_executie\_plan\_%' OR p.proname LIKE 'trg\_executie\_plan\_%')) <> 19 THEN
    RAISE EXCEPTION '20270328a revenire: numarul functiilor planului nu e 19 (o functie straina cu acelasi prefix?); nimic schimbat';
  END IF;
  -- politicile (5, pe fiecare tabel: comanda, permisiva, rolurile, USING, WITH CHECK) si trigger-ele (4, active) ale migrarii, exact
  s := (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
                          || array_to_string(ARRAY(SELECT pg_get_userbyid(x) FROM unnest(po.polroles) x ORDER BY 1), '+') || ':'
                          || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'),
                          ',' ORDER BY po.polrelid::regclass::text, po.polname)
          FROM pg_policy po WHERE po.polrelid IN ('public.executie_plan_saptamani'::regclass, 'public.executie_plan_echipe'::regclass,
            'public.executie_plan_echipe_zile'::regclass, 'public.executie_plan_alocari'::regclass, 'public.executie_plan_operatii'::regclass,
            'public.executie_plan_jurnal'::regclass));
  IF s IS DISTINCT FROM 'executie_plan_alocari.executie_plan_alocari_citire:r:true:authenticated:fn_executie_nod_drept(proiect_id, false):-,'
                     || 'executie_plan_echipe.executie_plan_echipe_citire:r:true:authenticated:fn_executie_nod_drept(proiect_id, false):-,'
                     || 'executie_plan_echipe_zile.executie_plan_echipe_zile_citire:r:true:authenticated:fn_executie_nod_drept(proiect_id, false):-,'
                     || 'executie_plan_jurnal.executie_plan_jurnal_citire:r:true:authenticated:fn_executie_nod_drept(proiect_id, false):-,'
                     || 'executie_plan_saptamani.executie_plan_saptamani_citire:r:true:authenticated:fn_executie_nod_drept(proiect_id, false):-' THEN
    RAISE EXCEPTION '20270328a revenire: politicile tabelelor planului nu sunt cele puse de 20270328a (%); nimic schimbat', s;
  END IF;
  s := (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgtype::text || ':' || t.tgenabled::text || ':'
                          || t.tgfoid::regprocedure::text || ':' || t.tgnargs::text || ':' || (t.tgqual IS NULL)::text, ','
                          ORDER BY t.tgrelid::regclass::text, t.tgname)
          FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid IN ('public.executie_plan_saptamani'::regclass, 'public.executie_plan_echipe'::regclass,
            'public.executie_plan_echipe_zile'::regclass, 'public.executie_plan_alocari'::regclass, 'public.executie_plan_operatii'::regclass,
            'public.executie_plan_jurnal'::regclass));
  IF s IS DISTINCT FROM 'executie_plan_jurnal.executie_plan_jurnal_fara_truncate:34:O:trg_executie_plan_doar_adaugare():0:true,'
                     || 'executie_plan_jurnal.executie_plan_jurnal_imuabil:27:O:trg_executie_plan_doar_adaugare():0:true,'
                     || 'executie_plan_operatii.executie_plan_operatii_fara_truncate:34:O:trg_executie_plan_doar_adaugare():0:true,'
                     || 'executie_plan_operatii.executie_plan_operatii_imuabil:27:O:trg_executie_plan_doar_adaugare():0:true' THEN
    RAISE EXCEPTION '20270328a revenire: trigger-ele tabelelor planului nu sunt cele puse de 20270328a (%); nimic schimbat', s;
  END IF;
END $pre$;

-- schimbarea inversa: intai RPC-urile (nimeni nu mai poate scrie), apoi tabelele (copii -> parinti), apoi functiile interne (canonic dupa
-- tabelul echipelor: coloana generata depinde de ea)
DROP FUNCTION public.fn_executie_plan_salveaza_lot(jsonb);
DROP FUNCTION public.fn_executie_plan_citeste(bigint, date, jsonb);
DROP TABLE public.executie_plan_jurnal;
DROP TABLE public.executie_plan_operatii;
DROP TABLE public.executie_plan_alocari;
DROP TABLE public.executie_plan_echipe_zile;
DROP TABLE public.executie_plan_echipe;
DROP TABLE public.executie_plan_saptamani;
DROP FUNCTION public.fn_executie_plan_aplica(jsonb, text);
DROP FUNCTION public.fn_executie_plan_raspuns(bigint, date, integer[], integer[]);
DROP FUNCTION public.fn_executie_plan_liste(bigint, date, integer[]);
DROP FUNCTION public.fn_executie_plan_disponibilitate(bigint, date, integer[], integer[]);
DROP FUNCTION public.fn_executie_plan_stare(bigint, date);
DROP FUNCTION public.fn_executie_plan_membri(date, bigint, boolean, integer[], integer[]);
DROP FUNCTION public.fn_executie_plan_sursa(bigint, date);
DROP FUNCTION public.fn_executie_plan_valideaza(jsonb);
DROP FUNCTION public.fn_executie_plan_sarcina_ok(jsonb);
DROP FUNCTION public.fn_executie_plan_canonic(text);
DROP FUNCTION public.fn_executie_plan_id(jsonb, bigint);
DROP FUNCTION public.fn_executie_plan_text_ok(text, integer);
DROP FUNCTION public.fn_executie_plan_chei(jsonb);
DROP FUNCTION public.fn_executie_plan_data(jsonb);
DROP FUNCTION public.fn_executie_plan_azi();
DROP FUNCTION public.fn_executie_plan_refuz(text, text, text, jsonb);
DROP FUNCTION public.trg_executie_plan_doar_adaugare();

DO $post$
BEGIN
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270328a_executie_plan_echipe_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270328a revenire post: garda final invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'executie\_plan\_%')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND (p.proname LIKE 'fn\_executie\_plan\_%' OR p.proname LIKE 'trg\_executie\_plan\_%'))
     OR EXISTS (SELECT 1 FROM pg_policy po WHERE po.polname LIKE 'executie\_plan\_%') THEN
    RAISE EXCEPTION '20270328a revenire post: au ramas obiecte ale planului de echipe';
  END IF;
END $post$;
DO $lant_dupa$ BEGIN PERFORM pg_temp.lant_20270328a('revenire dupa'); END $lant_dupa$;
DROP FUNCTION pg_temp.lant_20270328a(text);
DROP FUNCTION pg_temp.structura_20270328a();

NOTIFY pgrst, 'reload schema';
