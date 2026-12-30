-- Version 20270328100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270328a - Executie -> proiect -> fila „Echipe”: planul saptamanal al echipelor (oameni + utilaje pe zile), PR 2 = baza de date.
--   Specificatia si contractul JSON cu ecranul (PR 1, branch executie/fila-echipe): docs/executie/ECHIPE_BD.md. Modelul: analiza Jakarinos
--   (GO pe model separat), decizii marcate acolo „de confirmat de owner”.
-- Ce face (DOAR obiecte noi, nicio data, niciun drept pe module, nicio schimbare pe tabele / functii existente):
--   * 6 tabele noi: executie_plan_saptamani (antetul saptamanii: proiect + luni + versiune), executie_plan_echipe (echipele saptamanii),
--     executie_plan_echipe_zile (sarcina pe zi a unei echipe), executie_plan_alocari (un om SAU un utilaj intr-o echipa, intr-o zi),
--     executie_plan_operatii (cheia fiecarei cereri: idempotenta, L04) si executie_plan_jurnal (ce s-a schimbat, doar adaugare).
--   * Integritatea e DECLARATIVA (pe orice cale): cheile straine compuse leaga echipa / ziua / alocarea de ACELASI proiect si ACEEASI
--     saptamana (luni e purtat pe fiecare rand si intra in cheie), CHECK-ul tine data in cele 7 zile ale saptamanii, indecsii unici partiali:
--     un om / un utilaj cel mult o data pe zi IN ACELASI PROIECT. Intre proiecte: doar avertisment (decizie de confirmat de owner).
--   * Scrierea DOAR prin 2 RPC-uri SECURITY DEFINER: fn_executie_plan_salveaza_lot (starea completa a saptamanii, cel mult 2.100 de alocari,
--     o tranzactie, operatii pe seturi, versiune asteptata + cheie de cerere) si fn_executie_plan_copiaza_saptamana (copiaza echipele si
--     alocarile unei saptamani intr-o saptamana GOALA, prin acelasi nucleu). Citirea: fn_executie_plan_citeste (saptamana + disponibilitatea:
--     doar verdict + perioada, fara tipul / motivul concediului, fara date medicale, CNP, salarii, documente).
--   * Dreptul: fn_executie_nod_drept (neschimbata; amprenta lantului verificata inainte si dupa). Citire = nivelul de citire pe proiect,
--     scriere = nivelul de scriere. Niciun drept nou.
--   * Zilele trecute (ora Romaniei, Europe/Bucharest) nu se modifica: orice diferenta pe o zi < azi = refuz; o saptamana incheiata nu se
--     mai salveaza; saptamanile vechi raman citibile.
--   * Fara INSERT / UPDATE / DELETE pentru anon / authenticated / service_role pe tabelele noi; SELECT prin RLS pentru authenticated (dreptul
--     de citire pe proiect) pe 5 tabele; executie_plan_operatii fara niciun drept pentru clienti. Jurnalul si operatiile: doar adaugare
--     (trigger BEFORE UPDATE / DELETE / TRUNCATE).
-- Ce NU face: nicio scriere si niciun trigger spre executie_alocari_personal, logistica_alocari, pontaj, instruiri, diurne; nicio automatizare,
--   niciun mail. Citeste (doar in RPC) employees, logistica_active, logistica_service_fise, logistica_documente + tipurile, hr_cereri_concediu,
--   hr_autorizatii, executie_proiecte - fara sa le schimbe.
-- Identitate (L08): auth.uid() in fiecare RPC public; NULL = refuz. Functiile interne citesc si ele auth.uid() (fara parametru de utilizator).
-- Ordinea lock-urilor (L06), aceeasi pe toate caile de scriere: lacatul consultativ pe cheia cererii (autor + cheie) -> randul saptamanii
--   (INSERT ... ON CONFLICT DO NOTHING, apoi FOR UPDATE) -> executie_plan_alocari (DELETE) -> executie_plan_echipe_zile (DELETE) ->
--   executie_plan_echipe (DELETE / UPDATE / INSERT) -> executie_plan_echipe_zile (INSERT / UPDATE) -> executie_plan_alocari (INSERT) ->
--   UPDATE pe randul saptamanii (deja blocat) -> executie_plan_operatii (INSERT) -> executie_plan_jurnal (INSERT).
--   Lock-urile implicite: FK = FOR KEY SHARE pe executie_proiecte / employees / logistica_active (randurile referite) si pe randurile
--   parinte proprii (deja tinute). Toti scriitorii unei saptamani trec intai prin randul ei, deci copiii nu se pot bloca in ciclu.
--   Asteptarile sunt plafonate: lock_timeout = 1 s in configuratia RPC-urilor; ocupat / deadlock = PT409 „ocupat”, nimic scris.
-- Lock-uri la aplicare: executie_proiecte -> employees -> logistica_active (SHARE ROW EXCLUSIVE, cheile straine), inaintea verificarilor,
--   tinute pana la COMMIT (opresc doar scrierile pe ele cat dureaza migrarea).
-- IZO_PORTI: neatins — doar tabele / functii noi executie_plan_*, FK spre executie_proiecte fara ACL / coloane / politici schimbate, fara SQL dinamic.
-- Revenire: supabase/revenire/20270328a_executie_plan_echipe_ROLLBACK.sql (refuza daca exista orice rand in tabelele planului).
-- Probe: supabase/tests/20270328a_executie_plan_echipe.test.js (static), supabase/tests/pglite/20270328a_executie_plan_echipe_local.mjs
--   (PGlite, comportament + mutanti), supabase/tests/20270328a_executie_plan_echipe_clona.sql (clona: matricea de drepturi, retry, atomicitate,
--   300 de mutari cronometrate, date sensibile absente, apply -> revenire -> re-apply) si supabase/tests/20270328a_executie_plan_echipe_concurenta.sh
--   (doua sesiuni reale pe clona).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270328a_executie_plan_echipe:' || txid_current() THEN
    RAISE EXCEPTION '20270328a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270328a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270328a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
-- textul deparsat (definitii, expresii) nu depinde de setarile sesiunii: amprentele si sirurile exacte se compara pe aceeasi forma
SET LOCAL quote_all_identifiers = off;

-- L14 / L06: lock-urile tabelelor referite de cheile straine, INAINTEA verificarilor, in ordinea fixa, tinute pana la COMMIT
LOCK TABLE public.executie_proiecte IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.logistica_active IN SHARE ROW EXCLUSIVE MODE;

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

DO $pre$
DECLARE r record; v_tip text;
BEGIN
  -- reaplicare = refuz
  IF to_regclass('public.executie_plan_saptamani') IS NOT NULL OR to_regclass('public.executie_plan_echipe') IS NOT NULL
     OR to_regclass('public.executie_plan_echipe_zile') IS NOT NULL OR to_regclass('public.executie_plan_alocari') IS NOT NULL
     OR to_regclass('public.executie_plan_operatii') IS NOT NULL OR to_regclass('public.executie_plan_jurnal') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND (p.proname LIKE 'fn\_executie\_plan\_%' OR p.proname LIKE 'trg\_executie\_plan\_%')) THEN
    RAISE EXCEPTION '20270328a: obiectele planului de echipe exista deja (reaplicare); nimic schimbat';
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL
     OR (SELECT prorettype FROM pg_proc WHERE oid = to_regprocedure('auth.uid()')) IS DISTINCT FROM 'uuid'::regtype::oid
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION '20270328a: lipsesc auth.uid() / rolurile aplicatiei; nimic schimbat';
  END IF;
  -- coloanele citite de RPC-uri si cele referite de cheile straine (tipurile din dump-urile de productie ale scheletelor)
  FOR r IN SELECT * FROM (VALUES
      ('executie_proiecte', 'id', '^bigint$'), ('executie_proiecte', 'nume', '^(text|character varying)$'),
      ('employees', 'id', '^integer$'), ('employees', 'active', '^boolean$'), ('employees', 'hire_date', '^date$'),
      ('employees', 'termination_date', '^date$'),
      ('logistica_active', 'id', '^integer$'), ('logistica_active', 'stare', '^(text|character varying)$'),
      ('logistica_active', 'vandut', '^boolean$'), ('logistica_active', 'deep_sleep', '^boolean$'),
      ('logistica_active', 'comodat_data_sfarsit', '^date$'),
      ('logistica_service_fise', 'activ_id', '^(integer|bigint)$'), ('logistica_service_fise', 'data_fisei', '^date$'),
      ('logistica_service_fise', 'status', '^(text|character varying)$'),
      ('logistica_documente', 'tip_id', '^(integer|bigint)$'), ('logistica_documente', 'data_expirare', '^date$'),
      ('logistica_documente', 'entitate_tip', '^(text|character varying)$'), ('logistica_documente', 'entitate_id', '^(integer|bigint)$'),
      ('logistica_documente', 'active_id', '^(integer|bigint)$'),
      ('logistica_tipuri_documente', 'id', '^(integer|bigint)$'), ('logistica_tipuri_documente', 'nume', '^(text|character varying)$'),
      ('hr_cereri_concediu', 'employee_id', '^integer$'), ('hr_cereri_concediu', 'data_start', '^date$'),
      ('hr_cereri_concediu', 'data_sfarsit', '^date$'), ('hr_cereri_concediu', 'status', '^(text|character varying)$'),
      ('hr_autorizatii', 'employee_id', '^(integer|bigint)$'), ('hr_autorizatii', 'data_expirare', '^date$'),
      ('hr_autorizatii', 'fara_expirare', '^boolean$'), ('hr_autorizatii', 'deleted_at', '^timestamp with time zone$'),
      ('hr_autorizatii', 'inlocuita_de_id', '^bigint$'),
      ('profiles', 'id', '^uuid$')
    ) v(t, c, tip) LOOP
    SELECT data_type INTO v_tip FROM information_schema.columns WHERE table_schema = 'public' AND table_name = r.t AND column_name = r.c;
    IF v_tip IS NULL OR v_tip !~ r.tip THEN
      RAISE EXCEPTION '20270328a: coloana %.% lipseste sau are alt tip (%; asteptat %); nimic schimbat', r.t, r.c, coalesce(v_tip, 'lipsa'), r.tip;
    END IF;
  END LOOP;
  -- cheile referite: unice pe o singura coloana
  FOR r IN SELECT * FROM (VALUES ('public.executie_proiecte'), ('public.employees'), ('public.logistica_active')) v(t) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = r.t::regclass AND k.contype = 'p'
                     AND k.conkey = ARRAY[(SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = r.t::regclass AND a.attname = 'id')]::int2[]) THEN
      RAISE EXCEPTION '20270328a: % nu are cheia primara pe id; nimic schimbat', r.t;
    END IF;
  END LOOP;
  -- fusul orar al Romaniei (zilele trecute se judeca pe el)
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = 'Europe/Bucharest') THEN
    RAISE EXCEPTION '20270328a: fusul Europe/Bucharest lipseste; nimic schimbat';
  END IF;
END $pre$;
DO $lant_inainte$ BEGIN PERFORM pg_temp.lant_20270328a('inainte'); END $lant_inainte$;

-- ── 1. Tabelele ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- antetul saptamanii: un rand pe (proiect, luni), creat la prima salvare; versiunea creste la fiecare salvare care schimba ceva
-- (0 = saptamana fara nicio salvare cu continut)
CREATE TABLE public.executie_plan_saptamani (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  luni date NOT NULL CONSTRAINT executie_plan_saptamani_luni_ck CHECK (EXTRACT(ISODOW FROM luni) = 1),
  versiune bigint NOT NULL DEFAULT 0 CONSTRAINT executie_plan_saptamani_versiune_ck CHECK (versiune >= 0),
  creat_de uuid NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  modificat_de uuid NOT NULL,
  modificat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT executie_plan_saptamani_proiect_luni_uq UNIQUE (proiect_id, luni),
  CONSTRAINT executie_plan_saptamani_cheie_uq UNIQUE (id, proiect_id, luni)
);
COMMENT ON TABLE public.executie_plan_saptamani IS
  'Executie / fila Echipe: antetul planului saptamanal al unui proiect (luni + versiune). Scriere DOAR prin fn_executie_plan_salveaza_lot / fn_executie_plan_copiaza_saptamana. 20270328a.';

CREATE TABLE public.executie_plan_echipe (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  saptamana_id bigint NOT NULL,
  proiect_id bigint NOT NULL,
  luni date NOT NULL,
  denumire text NOT NULL CONSTRAINT executie_plan_echipe_denumire_ck CHECK (char_length(denumire) BETWEEN 1 AND 80 AND denumire ~ '[^[:space:]]'),
  ordine smallint NOT NULL DEFAULT 0 CONSTRAINT executie_plan_echipe_ordine_ck CHECK (ordine BETWEEN 0 AND 999),
  sarcina text CONSTRAINT executie_plan_echipe_sarcina_ck CHECK (char_length(sarcina) BETWEEN 1 AND 1000),
  -- prima zi a echipei in saptamana: luni sau, pentru o echipa creata in mijlocul saptamanii, ziua crearii (ora Romaniei); fixata la creare.
  -- Inainte de ea echipa nu exista, deci sarcina saptamanii NU se intinde retroactiv peste zilele trecute.
  prima_zi date NOT NULL,
  creat_de uuid NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  modificat_de uuid NOT NULL,
  modificat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT executie_plan_echipe_saptamana_fk FOREIGN KEY (saptamana_id, proiect_id, luni)
    REFERENCES public.executie_plan_saptamani (id, proiect_id, luni),
  CONSTRAINT executie_plan_echipe_cheie_uq UNIQUE (id, saptamana_id, proiect_id, luni),
  CONSTRAINT executie_plan_echipe_prima_zi_ck CHECK (prima_zi BETWEEN luni AND luni + 6)
);
CREATE INDEX executie_plan_echipe_saptamana_idx ON public.executie_plan_echipe (saptamana_id, ordine, id);
COMMENT ON TABLE public.executie_plan_echipe IS 'Executie / fila Echipe: echipele unei saptamani (denumire, ordine, sarcina saptamanii, prima zi). 20270328a.';

-- sarcina pe zi a unei echipe (inlocuieste, pentru ziua ei, sarcina saptamanii)
CREATE TABLE public.executie_plan_echipe_zile (
  echipa_id bigint NOT NULL,
  data date NOT NULL,
  saptamana_id bigint NOT NULL,
  proiect_id bigint NOT NULL,
  luni date NOT NULL,
  sarcina text NOT NULL CONSTRAINT executie_plan_echipe_zile_sarcina_ck CHECK (char_length(sarcina) BETWEEN 1 AND 1000),
  modificat_de uuid NOT NULL,
  modificat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT executie_plan_echipe_zile_pkey PRIMARY KEY (echipa_id, data),
  CONSTRAINT executie_plan_echipe_zile_echipa_fk FOREIGN KEY (echipa_id, saptamana_id, proiect_id, luni)
    REFERENCES public.executie_plan_echipe (id, saptamana_id, proiect_id, luni),
  CONSTRAINT executie_plan_echipe_zile_in_saptamana_ck CHECK (data BETWEEN luni AND luni + 6)
);
CREATE INDEX executie_plan_echipe_zile_saptamana_idx ON public.executie_plan_echipe_zile (saptamana_id, data);
COMMENT ON TABLE public.executie_plan_echipe_zile IS 'Executie / fila Echipe: sarcina unei echipe intr-o zi a saptamanii. 20270328a.';

-- un om (employees) SAU un utilaj / o masina (logistica_active), intr-o echipa, intr-o zi
CREATE TABLE public.executie_plan_alocari (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proiect_id bigint NOT NULL,
  saptamana_id bigint NOT NULL,
  luni date NOT NULL,
  echipa_id bigint NOT NULL,
  data date NOT NULL,
  employee_id integer REFERENCES public.employees(id),
  active_id integer REFERENCES public.logistica_active(id),
  creat_de uuid NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT executie_plan_alocari_echipa_fk FOREIGN KEY (echipa_id, saptamana_id, proiect_id, luni)
    REFERENCES public.executie_plan_echipe (id, saptamana_id, proiect_id, luni),
  CONSTRAINT executie_plan_alocari_o_resursa_ck CHECK (num_nonnulls(employee_id, active_id) = 1),
  CONSTRAINT executie_plan_alocari_in_saptamana_ck CHECK (data BETWEEN luni AND luni + 6)
);
-- in acelasi proiect: un om / un utilaj cel mult o data pe zi (indiferent de echipa)
CREATE UNIQUE INDEX executie_plan_alocari_om_zi_uq ON public.executie_plan_alocari (proiect_id, data, employee_id) WHERE employee_id IS NOT NULL;
CREATE UNIQUE INDEX executie_plan_alocari_utilaj_zi_uq ON public.executie_plan_alocari (proiect_id, data, active_id) WHERE active_id IS NOT NULL;
-- intre proiecte (avertismentul „planificat si pe alt proiect”) + cheile straine spre echipe
CREATE INDEX executie_plan_alocari_om_idx ON public.executie_plan_alocari (data, employee_id) WHERE employee_id IS NOT NULL;
CREATE INDEX executie_plan_alocari_utilaj_idx ON public.executie_plan_alocari (data, active_id) WHERE active_id IS NOT NULL;
CREATE INDEX executie_plan_alocari_saptamana_idx ON public.executie_plan_alocari (saptamana_id, data);
CREATE INDEX executie_plan_alocari_echipa_idx ON public.executie_plan_alocari (echipa_id, saptamana_id, proiect_id, luni);
COMMENT ON TABLE public.executie_plan_alocari IS
  'Executie / fila Echipe: un om sau un utilaj intr-o echipa, intr-o zi. Planul NU alimenteaza executie_alocari_personal / logistica_alocari / pontaj / instruiri / diurne. 20270328a.';

-- cheia fiecarei cereri (L04): retrimiterea cu aceeasi cheie si acelasi continut intoarce rezultatul anterior; alt continut = refuz
CREATE TABLE public.executie_plan_operatii (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  autor_id uuid NOT NULL,
  cheie uuid NOT NULL,
  amprenta text NOT NULL CONSTRAINT executie_plan_operatii_amprenta_ck CHECK (amprenta ~ '^[0-9a-f]{64}$'),
  tip text NOT NULL CONSTRAINT executie_plan_operatii_tip_ck CHECK (tip IN ('salveaza', 'copiaza')),
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  luni date NOT NULL,
  saptamana_id bigint NOT NULL REFERENCES public.executie_plan_saptamani(id),
  versiune_inainte bigint NOT NULL,
  versiune_dupa bigint NOT NULL,
  rezultat jsonb NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT executie_plan_operatii_cheie_uq UNIQUE (autor_id, cheie)
);
CREATE INDEX executie_plan_operatii_saptamana_idx ON public.executie_plan_operatii (saptamana_id, id);
COMMENT ON TABLE public.executie_plan_operatii IS 'Executie / fila Echipe: cheile cererilor de salvare / copiere (idempotenta). Doar adaugare; fara drepturi pentru clienti. 20270328a.';

-- jurnalul: ce s-a schimbat la fiecare operatie (fara nume de persoane: doar id-uri, date si echipe)
CREATE TABLE public.executie_plan_jurnal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operatie_id bigint NOT NULL REFERENCES public.executie_plan_operatii(id),
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  saptamana_id bigint NOT NULL REFERENCES public.executie_plan_saptamani(id),
  luni date NOT NULL,
  tip text NOT NULL CONSTRAINT executie_plan_jurnal_tip_ck CHECK (tip IN ('salveaza', 'copiaza')),
  luni_sursa date,
  autor_id uuid NOT NULL,
  versiune_inainte bigint NOT NULL,
  versiune_dupa bigint NOT NULL,
  alocari_scoase jsonb NOT NULL,
  alocari_adaugate jsonb NOT NULL,
  -- {noi: [{id, ref, denumire, ordine, sarcina, prima_zi}], sterse: [{id, denumire, ordine, sarcina, prima_zi}],
  --  modificate: [{id, inainte: {denumire, ordine, sarcina}, dupa: {denumire, ordine, sarcina}}]}
  echipe jsonb NOT NULL,
  -- {scoase: [{echipa_id, data, sarcina}], scrise: [{echipa_id, data, inainte (NULL = noua), dupa}]}
  sarcini_zi jsonb NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT executie_plan_jurnal_sursa_ck CHECK ((tip = 'copiaza') = (luni_sursa IS NOT NULL))
);
CREATE INDEX executie_plan_jurnal_proiect_idx ON public.executie_plan_jurnal (proiect_id, luni, id);
CREATE INDEX executie_plan_jurnal_operatie_idx ON public.executie_plan_jurnal (operatie_id);
COMMENT ON TABLE public.executie_plan_jurnal IS 'Executie / fila Echipe: jurnalul modificarilor planului (doar adaugare). 20270328a.';

-- jurnalul si operatiile: doar adaugare, pentru ORICE rol (L07)
CREATE FUNCTION public.trg_executie_plan_doar_adaugare() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  RAISE EXCEPTION 'Jurnalul planului de echipe nu se modifică și nu se șterge.' USING ERRCODE = '42501', HINT = 'PLAN_JURNAL_IMUABIL';
END $fn$;
CREATE TRIGGER executie_plan_operatii_imuabil BEFORE UPDATE OR DELETE ON public.executie_plan_operatii
  FOR EACH ROW EXECUTE FUNCTION public.trg_executie_plan_doar_adaugare();
CREATE TRIGGER executie_plan_operatii_fara_truncate BEFORE TRUNCATE ON public.executie_plan_operatii
  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_executie_plan_doar_adaugare();
CREATE TRIGGER executie_plan_jurnal_imuabil BEFORE UPDATE OR DELETE ON public.executie_plan_jurnal
  FOR EACH ROW EXECUTE FUNCTION public.trg_executie_plan_doar_adaugare();
CREATE TRIGGER executie_plan_jurnal_fara_truncate BEFORE TRUNCATE ON public.executie_plan_jurnal
  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_executie_plan_doar_adaugare();

-- ── 2. Drepturile pe tabele: RLS peste tot; fara DML pentru clienti; citirea dupa dreptul de citire pe proiect ───────────────────────────
ALTER TABLE public.executie_plan_saptamani ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.executie_plan_echipe ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.executie_plan_echipe_zile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.executie_plan_alocari ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.executie_plan_operatii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.executie_plan_jurnal ENABLE ROW LEVEL SECURITY;
-- Supabase da implicit ALL la anon / authenticated / service_role pe tabelele si secventele noi: se retrag explicit
REVOKE ALL ON TABLE public.executie_plan_saptamani, public.executie_plan_echipe, public.executie_plan_echipe_zile, public.executie_plan_alocari,
  public.executie_plan_operatii, public.executie_plan_jurnal FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.executie_plan_saptamani_id_seq, public.executie_plan_echipe_id_seq, public.executie_plan_alocari_id_seq,
  public.executie_plan_operatii_id_seq, public.executie_plan_jurnal_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.executie_plan_saptamani, public.executie_plan_echipe, public.executie_plan_echipe_zile, public.executie_plan_alocari,
  public.executie_plan_jurnal TO authenticated;
CREATE POLICY executie_plan_saptamani_citire ON public.executie_plan_saptamani FOR SELECT TO authenticated
  USING (public.fn_executie_nod_drept(proiect_id, false));
CREATE POLICY executie_plan_echipe_citire ON public.executie_plan_echipe FOR SELECT TO authenticated
  USING (public.fn_executie_nod_drept(proiect_id, false));
CREATE POLICY executie_plan_echipe_zile_citire ON public.executie_plan_echipe_zile FOR SELECT TO authenticated
  USING (public.fn_executie_nod_drept(proiect_id, false));
CREATE POLICY executie_plan_alocari_citire ON public.executie_plan_alocari FOR SELECT TO authenticated
  USING (public.fn_executie_nod_drept(proiect_id, false));
CREATE POLICY executie_plan_jurnal_citire ON public.executie_plan_jurnal FOR SELECT TO authenticated
  USING (public.fn_executie_nod_drept(proiect_id, false));

-- ── 3. Functiile interne (fara EXECUTE pentru clienti; chemate doar din RPC-urile DEFINER, ca proprietarul lor) ────────────────────────────
-- refuzul unei cereri: mesajul e pentru om (romana), codul stabil pentru ecran in HINT, detaliile (id-uri) in DETAIL ca JSON
CREATE FUNCTION public.fn_executie_plan_refuz(p_sqlstate text, p_cod text, p_mesaj text, p_detaliu jsonb DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  IF p_detaliu IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = p_sqlstate, MESSAGE = p_mesaj, HINT = p_cod;
  END IF;
  RAISE EXCEPTION USING ERRCODE = p_sqlstate, MESSAGE = p_mesaj, HINT = p_cod, DETAIL = p_detaliu::text;
END $fn$;

-- „azi” = ziua calendaristica in Romania (L17), o singura definitie (L19); intoarsa si ecranului (raspuns.azi)
CREATE FUNCTION public.fn_executie_plan_azi() RETURNS date
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$
  SELECT (now() AT TIME ZONE 'Europe/Bucharest')::date
$fn$;

-- o data calendaristica „AAAA-LL-ZZ” din JSON; orice alta forma (sau o zi inexistenta, ex. 2027-02-30) = NULL
CREATE FUNCTION public.fn_executie_plan_data(p jsonb) RETURNS date
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $fn$
DECLARE v text; d date;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) IS DISTINCT FROM 'string' THEN RETURN NULL; END IF;
  v := p #>> '{}';
  IF v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN NULL; END IF;
  d := v::date;
  RETURN CASE WHEN to_char(d, 'YYYY-MM-DD') = v THEN d END;
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
  RETURN NULL;
END $fn$;

-- un text scris de om: 1..max caractere, fara spatii la capete, nu doar spatii, fara caractere de control (sarcina: si randuri noi)
CREATE FUNCTION public.fn_executie_plan_text_ok(p text, p_max integer, p_randuri boolean) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT p IS NOT NULL AND char_length(p) BETWEEN 1 AND p_max AND p ~ '[^[:space:]]' AND p !~ '^[[:space:]]' AND p !~ '[[:space:]]$'
     AND (CASE WHEN p_randuri THEN replace(p, chr(10), ' ') ELSE p END) !~ '[[:cntrl:]]'
$fn$;

-- un id intreg pozitiv din JSON (number, fara zecimale) pana la p_max; altfel NULL (CASE: castul doar dupa forma verificata)
CREATE FUNCTION public.fn_executie_plan_id(p jsonb, p_max bigint) RETURNS bigint
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT CASE WHEN jsonb_typeof(p) = 'number' AND (p #>> '{}') ~ '^[1-9][0-9]{0,17}$'
              THEN CASE WHEN (p #>> '{}')::bigint <= p_max THEN (p #>> '{}')::bigint END END
$fn$;

-- forma cererii de salvare (starea COMPLETA a saptamanii). Contractul exact: docs/executie/ECHIPE_BD.md §4.
CREATE FUNCTION public.fn_executie_plan_valideaza(p jsonb) RETURNS void
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $fn$
DECLARE v_luni date; v_n bigint; v_dub jsonb;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) IS DISTINCT FROM 'object'
     OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p) k) IS DISTINCT FROM ARRAY['cheie', 'echipe', 'luni', 'proiect_id', 'versiune'] THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_CERERE_INVALIDA',
      'Cererea de salvare nu are forma așteptată (proiect_id, luni, versiune, cheie, echipe).');
  END IF;
  IF public.fn_executie_plan_id(p -> 'proiect_id', 9223372036854775807) IS NULL THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_CERERE_INVALIDA', 'Proiectul lipsește din cerere sau nu e un număr valid.');
  END IF;
  v_luni := public.fn_executie_plan_data(p -> 'luni');
  IF v_luni IS NULL OR EXTRACT(ISODOW FROM v_luni) <> 1 THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_LUNI_INVALIDA', 'Săptămâna se dă prin ziua ei de luni, în forma AAAA-LL-ZZ.');
  END IF;
  IF jsonb_typeof(p -> 'versiune') IS DISTINCT FROM 'number' OR (p ->> 'versiune') !~ '^(0|[1-9][0-9]{0,14})$' THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_CERERE_INVALIDA', 'Versiunea planului lipsește din cerere sau nu e un număr valid (0 = săptămână încă nesalvată).');
  END IF;
  IF jsonb_typeof(p -> 'cheie') IS DISTINCT FROM 'string'
     OR (p ->> 'cheie') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_CERERE_INVALIDA', 'Cheia cererii lipsește sau nu e un UUID scris cu litere mici.');
  END IF;
  IF jsonb_typeof(p -> 'echipe') IS DISTINCT FROM 'array' OR jsonb_array_length(p -> 'echipe') > 40 THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_PREA_MULTE_ECHIPE', 'Lista echipelor lipsește sau are peste 40 de echipe într-o săptămână.');
  END IF;
  -- fiecare echipa: cheile exacte; exact unul dintre id (echipa existenta) / ref (echipa noua, cheia ecranului)
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p -> 'echipe') e(x)
              WHERE jsonb_typeof(e.x) IS DISTINCT FROM 'object'
                 OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(e.x) k)
                      IS DISTINCT FROM ARRAY['alocari', 'denumire', 'id', 'ordine', 'ref', 'sarcina', 'zile']
                 OR NOT ((public.fn_executie_plan_id(e.x -> 'id', 9223372036854775807) IS NOT NULL AND jsonb_typeof(e.x -> 'ref') = 'null')
                         OR (jsonb_typeof(e.x -> 'id') = 'null' AND jsonb_typeof(e.x -> 'ref') = 'string'
                             AND (e.x ->> 'ref') ~ '^[A-Za-z0-9_-]{1,40}$'))
                 OR jsonb_typeof(e.x -> 'denumire') IS DISTINCT FROM 'string'
                 OR NOT public.fn_executie_plan_text_ok(e.x ->> 'denumire', 80, false)
                 OR jsonb_typeof(e.x -> 'ordine') IS DISTINCT FROM 'number' OR (e.x ->> 'ordine') !~ '^(0|[1-9][0-9]{0,2})$'
                 OR NOT (jsonb_typeof(e.x -> 'sarcina') = 'null'
                         OR (jsonb_typeof(e.x -> 'sarcina') = 'string' AND public.fn_executie_plan_text_ok(e.x ->> 'sarcina', 1000, true)))
                 OR jsonb_typeof(e.x -> 'zile') IS DISTINCT FROM 'array' OR jsonb_array_length(e.x -> 'zile') > 7
                 OR jsonb_typeof(e.x -> 'alocari') IS DISTINCT FROM 'array') THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_ECHIPA_INVALIDA',
      'O echipă din cerere nu are forma așteptată: id (echipă existentă) sau ref (echipă nouă), denumire de 1–80 de caractere, ordine 0–999, sarcină de cel mult 1.000 de caractere, zile, alocări.');
  END IF;
  IF (SELECT count(*) - count(DISTINCT e.x ->> 'id') FROM jsonb_array_elements(p -> 'echipe') e(x) WHERE jsonb_typeof(e.x -> 'id') = 'number') > 0
     OR (SELECT count(*) - count(DISTINCT e.x ->> 'ref') FROM jsonb_array_elements(p -> 'echipe') e(x) WHERE jsonb_typeof(e.x -> 'ref') = 'string') > 0 THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_ECHIPA_DUBLA', 'Aceeași echipă apare de două ori în cerere.');
  END IF;
  -- sarcinile pe zi: {data, sarcina}, data in saptamana, cel mult una pe zi si echipa
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p -> 'echipe') e(x), jsonb_array_elements(e.x -> 'zile') z(y)
              WHERE jsonb_typeof(z.y) IS DISTINCT FROM 'object'
                 OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(z.y) k) IS DISTINCT FROM ARRAY['data', 'sarcina']
                 OR public.fn_executie_plan_data(z.y -> 'data') IS NULL
                 OR public.fn_executie_plan_data(z.y -> 'data') NOT BETWEEN v_luni AND v_luni + 6
                 OR jsonb_typeof(z.y -> 'sarcina') IS DISTINCT FROM 'string'
                 OR NOT public.fn_executie_plan_text_ok(z.y ->> 'sarcina', 1000, true)) THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_ZI_INVALIDA',
      'O sarcină pe zi nu are forma așteptată (data din săptămâna aleasă și un text de 1–1.000 de caractere).');
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p -> 'echipe') WITH ORDINALITY e(x, n), jsonb_array_elements(e.x -> 'zile') z(y)
              GROUP BY e.n, z.y ->> 'data' HAVING count(*) > 1) THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_ZI_DUBLA', 'O echipă are două sarcini pentru aceeași zi.');
  END IF;
  -- alocarile: {data, employee_id} sau {data, active_id}; cel mult 2.100 pe cerere
  SELECT coalesce(sum(jsonb_array_length(e.x -> 'alocari')), 0) INTO v_n FROM jsonb_array_elements(p -> 'echipe') e(x);
  IF v_n > 2100 THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_PREA_MULTE_ALOCARI',
      format('Cererea are %s alocări; o salvare poate avea cel mult 2.100.', v_n), jsonb_build_object('alocari', v_n));
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p -> 'echipe') e(x), jsonb_array_elements(e.x -> 'alocari') a(y)
              WHERE jsonb_typeof(a.y) IS DISTINCT FROM 'object'
                 OR ((SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(a.y) k) IS DISTINCT FROM ARRAY['data', 'employee_id']
                     AND (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(a.y) k) IS DISTINCT FROM ARRAY['active_id', 'data'])
                 OR public.fn_executie_plan_data(a.y -> 'data') IS NULL
                 OR public.fn_executie_plan_data(a.y -> 'data') NOT BETWEEN v_luni AND v_luni + 6
                 OR public.fn_executie_plan_id(coalesce(a.y -> 'employee_id', a.y -> 'active_id'), 2147483647) IS NULL) THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_ALOCARE_INVALIDA',
      'O alocare nu are forma așteptată (data din săptămâna aleasă și exact una dintre: persoană / utilaj).');
  END IF;
  SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('data', q.d, 'employee_id', q.e, 'active_id', q.a)) ORDER BY q.d, q.e, q.a) INTO v_dub
    FROM (SELECT a.y ->> 'data' AS d, (a.y ->> 'employee_id')::bigint AS e, (a.y ->> 'active_id')::bigint AS a
            FROM jsonb_array_elements(p -> 'echipe') e(x), jsonb_array_elements(e.x -> 'alocari') a(y)
           GROUP BY 1, 2, 3 HAVING count(*) > 1) q;
  IF v_dub IS NOT NULL THEN
    PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_RESURSA_DE_DOUA_ORI',
      'Aceeași persoană sau același utilaj apare de mai multe ori în aceeași zi pe acest proiect. O resursă poate fi într-o singură echipă pe zi.',
      jsonb_build_object('dubluri', v_dub));
  END IF;
END $fn$;

-- starea saptamanii (o singura definitie, L19): antetul (versiunea 0 daca nu exista) + echipele cu zilele si alocarile lor
CREATE FUNCTION public.fn_executie_plan_stare(p_proiect bigint, p_luni date) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$
  SELECT jsonb_build_object(
    'proiect_id', p_proiect, 'luni', p_luni, 'saptamana_id', s.id, 'versiune', coalesce(s.versiune, 0),
    'modificat_la', s.modificat_la,
    'echipe', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', e.id, 'denumire', e.denumire, 'ordine', e.ordine, 'sarcina', e.sarcina, 'prima_zi', e.prima_zi,
        'zile', coalesce((SELECT jsonb_agg(jsonb_build_object('data', z.data, 'sarcina', z.sarcina) ORDER BY z.data)
                            FROM public.executie_plan_echipe_zile z WHERE z.echipa_id = e.id), '[]'::jsonb),
        'alocari', coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('data', a.data, 'employee_id', a.employee_id, 'active_id', a.active_id))
                                              ORDER BY a.data, a.employee_id NULLS LAST, a.active_id)
                               FROM public.executie_plan_alocari a WHERE a.echipa_id = e.id), '[]'::jsonb))
        ORDER BY e.ordine, e.id)
      FROM public.executie_plan_echipe e WHERE e.saptamana_id = s.id), '[]'::jsonb))
  FROM (SELECT 1) x
  LEFT JOIN public.executie_plan_saptamani s ON s.proiect_id = p_proiect AND s.luni = p_luni
$fn$;

-- Disponibilitatea resurselor in saptamana (o singura definitie, L19): DOAR semnale cu verdict + perioada (de_la / pana_la = intervalul in
-- care se aplica problema; NULL = deschis / necunoscut). Fara tipul sau motivul concediului, fara date medicale, CNP, salarii, documente,
-- numere de autorizatii sau URL-uri. Semnalele (avertismente, nu blocari - decizie de confirmat de owner):
--   persoana: alt_proiect (pe zi; proiectele doar daca apelantul le poate citi, altfel si_altele = true), concediu (cerere aprobata),
--             concediu_cerut (depusa / aprobata_mp, inca neaprobata de HR), angajare (inactiv / inainte de angajare / dupa incetare),
--             autorizatie (o autorizatie neinlocuita expira inainte de sfarsitul saptamanii; expirate de peste 365 de zile nu se mai semnaleaza)
--   utilaj:   alt_proiect, utilaj_stare (nu e Functional / vandut / deep sleep; stare necunoscuta = nivel necunoscut), comodat (se termina),
--             service (fisa in lucru sau programata in saptamana; durata necunoscuta: pana_la NULL), itp (expira / a expirat; fara niciun
--             document ITP = nivel necunoscut, NU „valabil”)
-- Citirea esuata a unei surse = eroare (tot RPC-ul), nu „disponibil” (L18).
CREATE FUNCTION public.fn_executie_plan_disponibilitate(p_proiect bigint, p_luni date, p_emp integer[], p_act integer[]) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$
  WITH sf AS (SELECT p_luni AS d0, p_luni + 6 AS d6),
  emp AS (SELECT DISTINCT x AS id FROM unnest(coalesce(p_emp, '{}'::integer[])) x WHERE x IS NOT NULL),
  act AS (SELECT DISTINCT x AS id FROM unnest(coalesce(p_act, '{}'::integer[])) x WHERE x IS NOT NULL),
  alt AS (SELECT CASE WHEN a.employee_id IS NOT NULL THEN 'persoana' ELSE 'utilaj' END AS resursa,
                 coalesce(a.employee_id, a.active_id) AS rid, a.data, a.proiect_id
            FROM public.executie_plan_alocari a, sf
           WHERE a.data BETWEEN sf.d0 AND sf.d6 AND a.proiect_id <> p_proiect
             AND (a.employee_id IN (SELECT id FROM emp) OR a.active_id IN (SELECT id FROM act))),
  vizibil AS (SELECT pr.id, pr.nume FROM public.executie_proiecte pr
               WHERE pr.id IN (SELECT DISTINCT alt.proiect_id FROM alt) AND public.fn_executie_nod_drept(pr.id, false)),
  semnale AS (
    SELECT alt.resursa, alt.rid AS id, 'alt_proiect' AS tip, 'avertisment' AS nivel, alt.data AS de_la, alt.data AS pana_la,
           jsonb_build_object('proiecte', coalesce(jsonb_agg(DISTINCT jsonb_build_object('id', v.id, 'nume', v.nume)) FILTER (WHERE v.id IS NOT NULL), '[]'::jsonb),
                              'si_altele', bool_or(v.id IS NULL)) AS extra
      FROM alt LEFT JOIN vizibil v ON v.id = alt.proiect_id
     GROUP BY alt.resursa, alt.rid, alt.data
    UNION ALL
    SELECT 'persoana', c.employee_id, CASE WHEN c.status = 'aprobata' THEN 'concediu' ELSE 'concediu_cerut' END, 'avertisment',
           c.data_start, c.data_sfarsit, NULL::jsonb
      FROM public.hr_cereri_concediu c, sf
     WHERE c.employee_id IN (SELECT id FROM emp) AND c.status IN ('aprobata', 'aprobata_mp', 'depusa')
       AND c.data_start <= sf.d6 AND c.data_sfarsit >= sf.d0
    UNION ALL
    SELECT 'persoana', e.id, 'angajare', 'avertisment', NULL::date, NULL::date, NULL::jsonb
      FROM public.employees e WHERE e.id IN (SELECT id FROM emp) AND e.active IS NOT TRUE
    UNION ALL
    SELECT 'persoana', e.id, 'angajare', 'avertisment', NULL::date, e.hire_date - 1, NULL::jsonb
      FROM public.employees e, sf WHERE e.id IN (SELECT id FROM emp) AND e.active IS TRUE AND e.hire_date > sf.d0
    UNION ALL
    SELECT 'persoana', e.id, 'angajare', 'avertisment', e.termination_date + 1, NULL::date, NULL::jsonb
      FROM public.employees e, sf WHERE e.id IN (SELECT id FROM emp) AND e.active IS TRUE AND e.termination_date < sf.d6
    UNION ALL
    SELECT 'persoana', h.employee_id::integer, 'autorizatie', 'avertisment', min(h.data_expirare) + 1, NULL::date, NULL::jsonb
      FROM public.hr_autorizatii h, sf
     WHERE h.employee_id IN (SELECT id FROM emp) AND h.deleted_at IS NULL AND h.inlocuita_de_id IS NULL AND h.fara_expirare IS NOT TRUE
       AND h.data_expirare < sf.d6 AND h.data_expirare >= sf.d0 - 365
     GROUP BY h.employee_id
    UNION ALL
    SELECT 'utilaj', a.id, 'utilaj_stare', CASE WHEN a.stare IS NULL THEN 'necunoscut' ELSE 'avertisment' END, NULL::date, NULL::date, NULL::jsonb
      FROM public.logistica_active a
     WHERE a.id IN (SELECT id FROM act) AND (a.stare IS DISTINCT FROM 'Functional' OR a.vandut IS TRUE OR a.deep_sleep IS TRUE)
    UNION ALL
    SELECT 'utilaj', a.id, 'comodat', 'avertisment', a.comodat_data_sfarsit + 1, NULL::date, NULL::jsonb
      FROM public.logistica_active a, sf WHERE a.id IN (SELECT id FROM act) AND a.comodat_data_sfarsit < sf.d6
    UNION ALL
    SELECT 'utilaj', f.activ_id::integer, 'service', 'avertisment', f.data_fisei, NULL::date, NULL::jsonb
      FROM public.logistica_service_fise f, sf
     WHERE f.activ_id IN (SELECT id FROM act)
       AND ((f.status = 'in_lucru' AND f.data_fisei <= sf.d6) OR (f.status = 'programat' AND f.data_fisei BETWEEN sf.d0 AND sf.d6))
    UNION ALL
    SELECT 'utilaj', i.id, 'itp', CASE WHEN i.exp IS NULL THEN 'necunoscut' ELSE 'avertisment' END,
           CASE WHEN i.exp IS NOT NULL THEN i.exp + 1 END, NULL::date, NULL::jsonb
      FROM (SELECT act.id, (SELECT max(d.data_expirare) FROM public.logistica_documente d
                             WHERE d.tip_id IN (SELECT t.id FROM public.logistica_tipuri_documente t WHERE upper(btrim(t.nume)) = 'ITP')
                               AND ((d.entitate_tip = 'activ' AND d.entitate_id = act.id) OR d.active_id = act.id)) AS exp
              FROM act) i, sf
     WHERE i.exp IS NULL OR i.exp < sf.d6)
  SELECT coalesce(jsonb_agg(jsonb_build_object('resursa', s.resursa, 'id', s.id, 'tip', s.tip, 'nivel', s.nivel, 'de_la', s.de_la, 'pana_la', s.pana_la)
                            || coalesce(s.extra, '{}'::jsonb)
                            ORDER BY s.resursa, s.id, s.tip, s.de_la NULLS FIRST, s.pana_la NULLS LAST), '[]'::jsonb)
    FROM semnale s
$fn$;

-- raspunsul comun al celor 3 RPC-uri (L19): azi + dreptul de scriere + starea + disponibilitatea resurselor din saptamana (+ cele cerute)
CREATE FUNCTION public.fn_executie_plan_raspuns(p_proiect bigint, p_luni date, p_emp integer[], p_act integer[]) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$
  SELECT jsonb_build_object(
    'azi', public.fn_executie_plan_azi(),
    'poate_scrie', coalesce(public.fn_executie_nod_drept(p_proiect, true), false),
    'stare', public.fn_executie_plan_stare(p_proiect, p_luni),
    'disponibilitate', public.fn_executie_plan_disponibilitate(p_proiect, p_luni,
       ARRAY(SELECT DISTINCT x FROM (SELECT a.employee_id AS x FROM public.executie_plan_alocari a
                                      WHERE a.proiect_id = p_proiect AND a.luni = p_luni AND a.employee_id IS NOT NULL
                                     UNION SELECT unnest(coalesce(p_emp, '{}'::integer[]))) q WHERE x IS NOT NULL),
       ARRAY(SELECT DISTINCT x FROM (SELECT a.active_id AS x FROM public.executie_plan_alocari a
                                      WHERE a.proiect_id = p_proiect AND a.luni = p_luni AND a.active_id IS NOT NULL
                                     UNION SELECT unnest(coalesce(p_act, '{}'::integer[]))) q WHERE x IS NOT NULL)))
$fn$;

-- NUCLEUL scrierii (salveaza si copiaza trec prin el): cererea validata (forma de salvare) -> starea completa a saptamanii, atomic.
-- p_amprenta = sha256 al cererii ORIGINALE (la copiere: cererea de copiere), legata de cheie (L04). Ordinea lock-urilor: antetul migrarii.
-- p_extra = campuri calculate de apelant inaintea scrierii (copierea: alocari_sarite_trecut), PASTRATE in rezultatul operatiei (retry identic).
CREATE FUNCTION public.fn_executie_plan_aplica(p jsonb, p_tip text, p_amprenta text, p_luni_sursa date, p_extra jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_proiect bigint := (p ->> 'proiect_id')::bigint;
  v_luni date := (p ->> 'luni')::date;
  v_versiune bigint := (p ->> 'versiune')::bigint;
  v_cheie uuid := (p ->> 'cheie')::uuid;
  v_azi date := public.fn_executie_plan_azi();
  r_op public.executie_plan_operatii%ROWTYPE;
  r_s public.executie_plan_saptamani%ROWTYPE;
  r record;
  v_e jsonb; v_z jsonb; v_d jsonb; v_map jsonb := '{}'::jsonb; v_refs jsonb := '{}'::jsonb;
  v_n bigint; v_id bigint; v_lipsa jsonb;
  v_scoase jsonb; v_adaugate jsonb; v_echipe_sterse jsonb; v_echipe_modificate jsonb; v_echipe_noi_j jsonb := '[]'::jsonb;
  v_zile_scoase jsonb; v_zile_scrise_j jsonb;
  v_zile_sterse integer; v_zile_scrise integer; v_echipe_modif integer; v_echipe_noi integer := 0; v_mutate integer;
  v_versiune_noua bigint; v_rezultat jsonb; v_op bigint;
BEGIN
  IF v_uid IS NULL THEN
    PERFORM public.fn_executie_plan_refuz('42501', 'PLAN_FARA_CONT', 'Nu ești autentificat.');
  END IF;
  BEGIN
    -- 1. L04 / L01: cheia cererii INTAI (doua apeluri cu aceeasi cheie se serializeaza; al doilea vede operatia primului)
    PERFORM pg_advisory_xact_lock(hashtextextended('executie_plan.cheie:' || v_uid::text || ':' || v_cheie::text, 0));
    SELECT * INTO r_op FROM public.executie_plan_operatii o WHERE o.autor_id = v_uid AND o.cheie = v_cheie;
    IF FOUND THEN
      IF r_op.amprenta IS DISTINCT FROM p_amprenta OR r_op.tip IS DISTINCT FROM p_tip THEN
        PERFORM public.fn_executie_plan_refuz('PT409', 'PLAN_CHEIE_ALT_CONTINUT',
          'Cheia acestei cereri a fost deja folosită pentru o altă modificare. Reîncarcă planul și refă modificarea.');
      END IF;
      -- retrimitere dupa un raspuns pierdut: rezultatul anterior, INAINTEA verificarii versiunii (care intre timp a crescut)
      RETURN r_op.rezultat || jsonb_build_object('deja', true);
    END IF;
    -- 2. saptamana: nu una incheiata (zilele trecute raman neschimbate), nu mai departe de un an
    IF v_luni + 6 < v_azi THEN
      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_SAPTAMANA_TRECUTA',
        'Săptămâna aleasă s-a încheiat; planul ei rămâne doar de citit.', jsonb_build_object('azi', v_azi));
    END IF;
    IF v_luni > v_azi + 371 THEN
      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_PREA_DEPARTE', 'Planul se poate face cel mult cu un an înainte.');
    END IF;
    -- 3. antetul saptamanii: creat la prima salvare, blocat; CAS pe versiune (L01)
    INSERT INTO public.executie_plan_saptamani (proiect_id, luni, creat_de, modificat_de) VALUES (v_proiect, v_luni, v_uid, v_uid)
      ON CONFLICT (proiect_id, luni) DO NOTHING;
    SELECT * INTO r_s FROM public.executie_plan_saptamani s WHERE s.proiect_id = v_proiect AND s.luni = v_luni FOR UPDATE;
    IF r_s.versiune IS DISTINCT FROM v_versiune THEN
      PERFORM public.fn_executie_plan_refuz('PT409', 'PLAN_VERSIUNE',
        'Planul acestei săptămâni a fost modificat între timp de altcineva. Reîncarcă planul și refă modificările (nimic nu s-a salvat).',
        jsonb_build_object('versiune_curenta', r_s.versiune, 'versiune_trimisa', v_versiune));
    END IF;
    IF p_tip = 'copiaza' AND EXISTS (SELECT 1 FROM public.executie_plan_echipe e WHERE e.saptamana_id = r_s.id) THEN
      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_TINTA_NEGOALA',
        'Săptămâna în care copiezi are deja echipe. Copierea se face doar într-o săptămână goală.');
    END IF;
    -- 4. echipele cererii: t = id-ul existent sau -pozitia (provizoriu, pentru echipele noi); zilele si alocarile legate de t
    SELECT coalesce(jsonb_agg(jsonb_build_object('t', CASE WHEN jsonb_typeof(e.x -> 'id') = 'number' THEN (e.x ->> 'id')::bigint ELSE -e.n END,
                                                 'ref', e.x -> 'ref', 'den', e.x -> 'denumire', 'ord', e.x -> 'ordine', 'sar', e.x -> 'sarcina')
                              ORDER BY e.n), '[]'::jsonb)
      INTO v_e FROM jsonb_array_elements(p -> 'echipe') WITH ORDINALITY e(x, n);
    SELECT coalesce(jsonb_agg(jsonb_build_object('t', CASE WHEN jsonb_typeof(e.x -> 'id') = 'number' THEN (e.x ->> 'id')::bigint ELSE -e.n END,
                                                 'zi', z.y -> 'data', 's', z.y -> 'sarcina')), '[]'::jsonb)
      INTO v_z FROM jsonb_array_elements(p -> 'echipe') WITH ORDINALITY e(x, n), jsonb_array_elements(e.x -> 'zile') z(y);
    SELECT coalesce(jsonb_agg(jsonb_build_object('t', CASE WHEN jsonb_typeof(e.x -> 'id') = 'number' THEN (e.x ->> 'id')::bigint ELSE -e.n END,
                                                 'zi', a.y -> 'data', 'e', a.y -> 'employee_id', 'a', a.y -> 'active_id')), '[]'::jsonb)
      INTO v_d FROM jsonb_array_elements(p -> 'echipe') WITH ORDINALITY e(x, n), jsonb_array_elements(e.x -> 'alocari') a(y);
    -- echipele existente numite in cerere: ale ACESTEI saptamani
    IF EXISTS (SELECT 1 FROM jsonb_to_recordset(v_e) q(t bigint)
                WHERE q.t > 0 AND NOT EXISTS (SELECT 1 FROM public.executie_plan_echipe e WHERE e.id = q.t AND e.saptamana_id = r_s.id)) THEN
      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_ECHIPA_NECUNOSCUTA',
        'O echipă din cerere nu există în această săptămână. Reîncarcă planul.');
    END IF;
    -- resursele: exista (un mesaj citibil inaintea erorii de cheie straina)
    SELECT jsonb_agg(DISTINCT q.e) INTO v_lipsa FROM jsonb_to_recordset(v_d) q(e integer)
     WHERE q.e IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.employees x WHERE x.id = q.e);
    IF v_lipsa IS NOT NULL THEN
      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_RESURSA_NECUNOSCUTA', 'O persoană din plan nu mai există în lista de angajați.',
        jsonb_build_object('employee_ids', v_lipsa));
    END IF;
    SELECT jsonb_agg(DISTINCT q.a) INTO v_lipsa FROM jsonb_to_recordset(v_d) q(a integer)
     WHERE q.a IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.logistica_active x WHERE x.id = q.a);
    IF v_lipsa IS NOT NULL THEN
      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_RESURSA_NECUNOSCUTA', 'Un utilaj din plan nu mai există în lista Logisticii.',
        jsonb_build_object('active_ids', v_lipsa));
    END IF;
    -- 5. zilele trecute (< azi, ora Romaniei), si prin stergerea echipei (denumirea si ordinea sunt ale saptamanii - decizie de confirmat):
    --    (a) nicio alocare adaugata, scoasa sau mutata;
    --    (b) aceeasi sarcina EFECTIVA pe fiecare echipa si zi trecuta de la prima ei zi (sarcina pe zi sau, altfel, sarcina saptamanii): schimbarea
    --        sau stergerea sarcinii saptamanii in mijlocul saptamanii e refuzata cat timp ar schimba o zi trecuta; ecranul o face posibila trimitand,
    --        pentru zilele trecute, sarcina pe zi egala cu cea de pana acum (fixarea trecutului, singura scriere permisa pe o zi trecuta);
    --    (c) nicio sarcina pe zi trecuta pentru o echipa noua sau inaintea primei zile a echipei.
    WITH cer AS MATERIALIZED (SELECT q.t, q.zi, coalesce(q.e, 0) AS e, coalesce(q.a, 0) AS a FROM jsonb_to_recordset(v_d) q(t bigint, zi date, e integer, a integer)
                                WHERE q.zi < v_azi),
         cur AS MATERIALIZED (SELECT c.echipa_id AS t, c.data AS zi, coalesce(c.employee_id, 0) AS e, coalesce(c.active_id, 0) AS a
                                FROM public.executie_plan_alocari c WHERE c.saptamana_id = r_s.id AND c.data < v_azi),
         zt AS MATERIALIZED (SELECT v_luni + g AS zi FROM generate_series(0, 6) g WHERE v_luni + g < v_azi),
         ech AS MATERIALIZED (SELECT e.id, e.sarcina, e.prima_zi FROM public.executie_plan_echipe e WHERE e.saptamana_id = r_s.id),
         cerz AS MATERIALIZED (SELECT q.t, q.zi, q.s FROM jsonb_to_recordset(v_z) q(t bigint, zi date, s text) WHERE q.zi < v_azi),
         efcur AS MATERIALIZED (SELECT ech.id AS t, zt.zi, coalesce(z.sarcina, ech.sarcina) AS s
                                  FROM ech JOIN zt ON zt.zi >= ech.prima_zi
                                  LEFT JOIN public.executie_plan_echipe_zile z ON z.echipa_id = ech.id AND z.data = zt.zi),
         efcer AS MATERIALIZED (SELECT q.t, zt.zi, coalesce(cerz.s, q.sar) AS s
                                  FROM jsonb_to_recordset(v_e) q(t bigint, sar text) JOIN ech ON ech.id = q.t JOIN zt ON zt.zi >= ech.prima_zi
                                  LEFT JOIN cerz ON cerz.t = q.t AND cerz.zi = zt.zi)
    SELECT (SELECT count(*) FROM ((SELECT * FROM cur EXCEPT SELECT * FROM cer) UNION ALL (SELECT * FROM cer EXCEPT SELECT * FROM cur)) x)
         + (SELECT count(*) FROM ((SELECT * FROM efcur WHERE s IS NOT NULL EXCEPT SELECT * FROM efcer WHERE s IS NOT NULL)
                                  UNION ALL (SELECT * FROM efcer WHERE s IS NOT NULL EXCEPT SELECT * FROM efcur WHERE s IS NOT NULL)) y)
         + (SELECT count(*) FROM cerz LEFT JOIN ech ON ech.id = cerz.t WHERE ech.id IS NULL OR cerz.zi < ech.prima_zi)
      INTO v_n;
    IF v_n > 0 THEN
      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_ZI_TRECUTA',
        'Planul zilelor care au trecut nu se mai modifică. Schimbă doar ziua de azi și zilele care urmează.', jsonb_build_object('azi', v_azi));
    END IF;
    -- 6. SCRIERILE (operatii pe seturi). 6a. alocarile care nu mai sunt in cerere sau isi schimba echipa
    WITH cer AS MATERIALIZED (SELECT q.t, q.zi, coalesce(q.e, 0) AS e, coalesce(q.a, 0) AS a FROM jsonb_to_recordset(v_d) q(t bigint, zi date, e integer, a integer)),
         del AS (DELETE FROM public.executie_plan_alocari c
                  WHERE c.saptamana_id = r_s.id
                    AND NOT EXISTS (SELECT 1 FROM cer WHERE cer.t = c.echipa_id AND cer.zi = c.data
                                      AND cer.e = coalesce(c.employee_id, 0) AND cer.a = coalesce(c.active_id, 0))
                 RETURNING c.echipa_id, c.data, c.employee_id, c.active_id)
    SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('echipa_id', del.echipa_id, 'data', del.data, 'employee_id', del.employee_id,
                                                                   'active_id', del.active_id)) ORDER BY del.data, del.employee_id, del.active_id), '[]'::jsonb)
      INTO v_scoase FROM del;
    -- 6b. sarcinile pe zi care nu mai sunt (inclusiv ale echipelor sterse); textul scos ramane in jurnal
    WITH cerz AS MATERIALIZED (SELECT q.t, q.zi FROM jsonb_to_recordset(v_z) q(t bigint, zi date)),
         del AS (DELETE FROM public.executie_plan_echipe_zile z
                  WHERE z.saptamana_id = r_s.id AND NOT EXISTS (SELECT 1 FROM cerz WHERE cerz.t = z.echipa_id AND cerz.zi = z.data)
                 RETURNING z.echipa_id, z.data, z.sarcina)
    SELECT coalesce(jsonb_agg(jsonb_build_object('echipa_id', del.echipa_id, 'data', del.data, 'sarcina', del.sarcina)
                              ORDER BY del.echipa_id, del.data), '[]'::jsonb) INTO v_zile_scoase FROM del;
    v_zile_sterse := jsonb_array_length(v_zile_scoase);
    -- 6c. echipele care nu mai sunt (copiii lor au fost scosi la 6a / 6b)
    WITH del AS (DELETE FROM public.executie_plan_echipe e
                  WHERE e.saptamana_id = r_s.id AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(v_e) q(t bigint) WHERE q.t = e.id)
                 RETURNING e.id, e.denumire, e.ordine, e.sarcina, e.prima_zi)
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', del.id, 'denumire', del.denumire, 'ordine', del.ordine, 'sarcina', del.sarcina,
                                                 'prima_zi', del.prima_zi) ORDER BY del.id), '[]'::jsonb)
      INTO v_echipe_sterse FROM del;
    -- 6d. echipele existente: denumire / ordine / sarcina saptamanii (o = randul de dinainte, din fotografia instructiunii: inainte / dupa in jurnal)
    WITH upd AS (UPDATE public.executie_plan_echipe e SET denumire = q.den, ordine = q.ord, sarcina = q.sar, modificat_de = v_uid, modificat_la = now()
                   FROM jsonb_to_recordset(v_e) q(t bigint, den text, ord smallint, sar text), public.executie_plan_echipe o
                  WHERE e.id = q.t AND o.id = e.id AND e.saptamana_id = r_s.id AND (e.denumire, e.ordine, e.sarcina) IS DISTINCT FROM (q.den, q.ord, q.sar)
                 RETURNING e.id, o.denumire AS d0, o.ordine AS o0, o.sarcina AS s0, e.denumire AS d1, e.ordine AS o1, e.sarcina AS s1)
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', upd.id,
                                                 'inainte', jsonb_build_object('denumire', upd.d0, 'ordine', upd.o0, 'sarcina', upd.s0),
                                                 'dupa', jsonb_build_object('denumire', upd.d1, 'ordine', upd.o1, 'sarcina', upd.s1)) ORDER BY upd.id), '[]'::jsonb)
      INTO v_echipe_modificate FROM upd;
    v_echipe_modif := jsonb_array_length(v_echipe_modificate);
    -- 6e. echipele noi (cel mult 40), in ordinea din cerere; prima zi = luni sau azi (echipa creata in mijlocul saptamanii nu are trecut);
    --     harta id provizoriu -> id real si ref -> id real (raspunsul ecranului)
    FOR r IN SELECT q.t, q.ref, q.den, q.ord, q.sar FROM jsonb_to_recordset(v_e) q(t bigint, ref text, den text, ord smallint, sar text)
              WHERE q.t < 0 ORDER BY q.t DESC LOOP
      INSERT INTO public.executie_plan_echipe (saptamana_id, proiect_id, luni, denumire, ordine, sarcina, prima_zi, creat_de, modificat_de)
      VALUES (r_s.id, v_proiect, v_luni, r.den, r.ord, r.sar, greatest(v_luni, v_azi), v_uid, v_uid) RETURNING id INTO v_id;
      v_map := v_map || jsonb_build_object(r.t::text, v_id);
      v_refs := v_refs || jsonb_build_object(r.ref, v_id);
      v_echipe_noi_j := v_echipe_noi_j || jsonb_build_array(jsonb_build_object('id', v_id, 'ref', r.ref, 'denumire', r.den, 'ordine', r.ord,
                                                                               'sarcina', r.sar, 'prima_zi', greatest(v_luni, v_azi)));
      v_echipe_noi := v_echipe_noi + 1;
    END LOOP;
    IF v_echipe_noi > 0 THEN
      SELECT coalesce(jsonb_agg(CASE WHEN (x.v ->> 't')::bigint < 0 THEN jsonb_set(x.v, '{t}', v_map -> (x.v ->> 't')) ELSE x.v END), '[]'::jsonb)
        INTO v_z FROM jsonb_array_elements(v_z) x(v);
      SELECT coalesce(jsonb_agg(CASE WHEN (x.v ->> 't')::bigint < 0 THEN jsonb_set(x.v, '{t}', v_map -> (x.v ->> 't')) ELSE x.v END), '[]'::jsonb)
        INTO v_d FROM jsonb_array_elements(v_d) x(v);
    END IF;
    -- 6f. sarcinile pe zi: noi sau cu alt text (inainte / dupa in jurnal, calculate inaintea scrierii, sub lock-ul antetului)
    SELECT coalesce(jsonb_agg(jsonb_build_object('echipa_id', q.t, 'data', q.zi, 'inainte', z.sarcina, 'dupa', q.s) ORDER BY q.t, q.zi), '[]'::jsonb)
      INTO v_zile_scrise_j
      FROM jsonb_to_recordset(v_z) q(t bigint, zi date, s text)
      LEFT JOIN public.executie_plan_echipe_zile z ON z.echipa_id = q.t AND z.data = q.zi
     WHERE z.sarcina IS DISTINCT FROM q.s;
    INSERT INTO public.executie_plan_echipe_zile AS z (echipa_id, data, saptamana_id, proiect_id, luni, sarcina, modificat_de)
    SELECT q.t, q.zi, r_s.id, v_proiect, v_luni, q.s, v_uid FROM jsonb_to_recordset(v_z) q(t bigint, zi date, s text) ORDER BY q.t, q.zi
    ON CONFLICT (echipa_id, data) DO UPDATE SET sarcina = EXCLUDED.sarcina, modificat_de = EXCLUDED.modificat_de, modificat_la = now()
      WHERE z.sarcina IS DISTINCT FROM EXCLUDED.sarcina;
    GET DIAGNOSTICS v_zile_scrise = ROW_COUNT;
    IF v_zile_scrise IS DISTINCT FROM jsonb_array_length(v_zile_scrise_j) THEN
      RAISE EXCEPTION 'Planul de echipe: sarcinile pe zi scrise (%) difera de cele calculate (%); nimic salvat', v_zile_scrise, jsonb_array_length(v_zile_scrise_j);
    END IF;
    -- 6g. alocarile noi (sau mutate in alta echipa)
    WITH cer AS MATERIALIZED (SELECT q.t, q.zi, q.e, q.a FROM jsonb_to_recordset(v_d) q(t bigint, zi date, e integer, a integer)),
         ins AS (INSERT INTO public.executie_plan_alocari (proiect_id, saptamana_id, luni, echipa_id, data, employee_id, active_id, creat_de)
                 SELECT v_proiect, r_s.id, v_luni, cer.t, cer.zi, cer.e, cer.a, v_uid FROM cer
                  WHERE NOT EXISTS (SELECT 1 FROM public.executie_plan_alocari c
                                     WHERE c.saptamana_id = r_s.id AND c.echipa_id = cer.t AND c.data = cer.zi
                                       AND coalesce(c.employee_id, 0) = coalesce(cer.e, 0) AND coalesce(c.active_id, 0) = coalesce(cer.a, 0))
                  ORDER BY cer.zi, cer.e, cer.a
                 RETURNING echipa_id, data, employee_id, active_id)
    SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('echipa_id', ins.echipa_id, 'data', ins.data, 'employee_id', ins.employee_id,
                                                                   'active_id', ins.active_id)) ORDER BY ins.data, ins.employee_id, ins.active_id), '[]'::jsonb)
      INTO v_adaugate FROM ins;
    -- mutate = aceeasi resursa, aceeasi zi, scoasa dintr-o echipa si pusa in alta
    SELECT count(*) INTO v_mutate
      FROM jsonb_to_recordset(v_scoase) s(data date, employee_id integer, active_id integer)
      JOIN jsonb_to_recordset(v_adaugate) a(data date, employee_id integer, active_id integer)
        ON a.data = s.data AND coalesce(a.employee_id, 0) = coalesce(s.employee_id, 0) AND coalesce(a.active_id, 0) = coalesce(s.active_id, 0);
    -- 7. versiunea: +1 doar daca s-a schimbat ceva
    IF jsonb_array_length(v_scoase) + jsonb_array_length(v_adaugate) + jsonb_array_length(v_echipe_sterse)
       + v_zile_sterse + v_zile_scrise + v_echipe_modif + v_echipe_noi > 0 THEN
      UPDATE public.executie_plan_saptamani s SET versiune = s.versiune + 1, modificat_de = v_uid, modificat_la = now()
       WHERE s.id = r_s.id RETURNING s.versiune INTO v_versiune_noua;
    ELSE
      v_versiune_noua := r_s.versiune;
    END IF;
    -- 8. operatia (cheia) + jurnalul, in aceeasi tranzactie (campurile apelantului nu pot acoperi cheile nucleului)
    v_rezultat := coalesce(p_extra, '{}'::jsonb) || jsonb_build_object('ok', true, 'deja', false, 'tip', p_tip, 'proiect_id', v_proiect, 'luni', v_luni,
      'saptamana_id', r_s.id, 'versiune', v_versiune_noua, 'echipe_noi', v_refs,
      'modificari', jsonb_build_object('alocari_adaugate', jsonb_array_length(v_adaugate) - v_mutate,
                                       'alocari_scoase', jsonb_array_length(v_scoase) - v_mutate, 'alocari_mutate', v_mutate,
                                       'echipe_noi', v_echipe_noi, 'echipe_sterse', jsonb_array_length(v_echipe_sterse),
                                       'echipe_modificate', v_echipe_modif, 'sarcini_pe_zi', v_zile_sterse + v_zile_scrise));
    INSERT INTO public.executie_plan_operatii (autor_id, cheie, amprenta, tip, proiect_id, luni, saptamana_id, versiune_inainte, versiune_dupa, rezultat)
    VALUES (v_uid, v_cheie, p_amprenta, p_tip, v_proiect, v_luni, r_s.id, r_s.versiune, v_versiune_noua, v_rezultat)
    RETURNING id INTO v_op;
    INSERT INTO public.executie_plan_jurnal (operatie_id, proiect_id, saptamana_id, luni, tip, luni_sursa, autor_id, versiune_inainte, versiune_dupa,
                                             alocari_scoase, alocari_adaugate, echipe, sarcini_zi)
    VALUES (v_op, v_proiect, r_s.id, v_luni, p_tip, CASE WHEN p_tip = 'copiaza' THEN p_luni_sursa END, v_uid, r_s.versiune, v_versiune_noua,
            v_scoase, v_adaugate, jsonb_build_object('noi', v_echipe_noi_j, 'sterse', v_echipe_sterse, 'modificate', v_echipe_modificate),
            jsonb_build_object('scoase', v_zile_scoase, 'scrise', v_zile_scrise_j));
    RETURN v_rezultat;
  EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
    -- refuz CERT (nimic scris: subtranzactia e anulata, iar eroarea anuleaza tot apelul); PT409 = HTTP 409, nu 500 (L05)
    PERFORM public.fn_executie_plan_refuz('PT409', 'PLAN_OCUPAT',
      'Planul acestei săptămâni e salvat chiar acum de altcineva. Încearcă din nou peste câteva secunde (nimic nu s-a schimbat).');
  END;
  RETURN NULL;
END $fn$;

-- ── 4. RPC-urile publice (SECURITY DEFINER, EXECUTE doar authenticated) ─────────────────────────────────────────────────────────────────
-- Citirea: saptamana (stare) + disponibilitatea resurselor ei si, optional, a unor resurse-candidat (p_resurse = {employee_ids, active_ids},
-- cel mult 1.000 din fiecare). Dreptul: citire pe proiect (fn_executie_nod_drept(p, false)); proiect inexistent = acelasi refuz.
CREATE FUNCTION public.fn_executie_plan_citeste(p_proiect bigint, p_luni date, p_resurse jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_emp integer[]; v_act integer[];
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.fn_executie_plan_refuz('42501', 'PLAN_FARA_CONT', 'Nu ești autentificat.');
  END IF;
  IF p_proiect IS NULL OR p_luni IS NULL OR EXTRACT(ISODOW FROM p_luni) <> 1 THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_LUNI_INVALIDA', 'Alege proiectul și săptămâna (ziua de luni).');
  END IF;
  IF public.fn_executie_nod_drept(p_proiect, false) IS NOT TRUE THEN
    PERFORM public.fn_executie_plan_refuz('42501', 'PLAN_FARA_DREPT', 'Nu ai acces la planul de echipe al acestui proiect.');
  END IF;
  IF p_resurse IS NOT NULL THEN
    IF jsonb_typeof(p_resurse) IS DISTINCT FROM 'object'
       OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_resurse) k WHERE k NOT IN ('employee_ids', 'active_ids'))
       OR (p_resurse ? 'employee_ids' AND (jsonb_typeof(p_resurse -> 'employee_ids') IS DISTINCT FROM 'array'
                                           OR jsonb_array_length(p_resurse -> 'employee_ids') > 1000))
       OR (p_resurse ? 'active_ids' AND (jsonb_typeof(p_resurse -> 'active_ids') IS DISTINCT FROM 'array'
                                         OR jsonb_array_length(p_resurse -> 'active_ids') > 1000))
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_resurse -> 'employee_ids', '[]'::jsonb)) x(v)
                   WHERE public.fn_executie_plan_id(x.v, 2147483647) IS NULL)
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_resurse -> 'active_ids', '[]'::jsonb)) x(v)
                   WHERE public.fn_executie_plan_id(x.v, 2147483647) IS NULL) THEN
      PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_RESURSE_INVALIDE',
        'Lista de resurse pentru disponibilitate nu are forma așteptată ({employee_ids: [...], active_ids: [...]}, cel mult 1.000 din fiecare).');
    END IF;
    v_emp := ARRAY(SELECT (x.v #>> '{}')::integer FROM jsonb_array_elements(coalesce(p_resurse -> 'employee_ids', '[]'::jsonb)) x(v));
    v_act := ARRAY(SELECT (x.v #>> '{}')::integer FROM jsonb_array_elements(coalesce(p_resurse -> 'active_ids', '[]'::jsonb)) x(v));
  END IF;
  RETURN jsonb_build_object('ok', true) || public.fn_executie_plan_raspuns(p_proiect, p_luni, v_emp, v_act);
END $fn$;

-- Salvarea: starea COMPLETA a saptamanii (echipe + sarcini pe zi + alocari), atomic. Dreptul: scriere pe proiect.
CREATE FUNCTION public.fn_executie_plan_salveaza_lot(p_cerere jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '1s' AS $fn$
DECLARE v_rez jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.fn_executie_plan_refuz('42501', 'PLAN_FARA_CONT', 'Nu ești autentificat.');
  END IF;
  PERFORM public.fn_executie_plan_valideaza(p_cerere);
  IF public.fn_executie_nod_drept((p_cerere ->> 'proiect_id')::bigint, true) IS NOT TRUE THEN
    PERFORM public.fn_executie_plan_refuz('42501', 'PLAN_FARA_DREPT', 'Nu ai drept să modifici planul de echipe al acestui proiect.');
  END IF;
  v_rez := public.fn_executie_plan_aplica(p_cerere, 'salveaza', encode(sha256(convert_to(p_cerere::text, 'UTF8')), 'hex'), NULL, NULL);
  RETURN v_rez || public.fn_executie_plan_raspuns((v_rez ->> 'proiect_id')::bigint, (v_rez ->> 'luni')::date, NULL, NULL);
END $fn$;

-- Copierea: echipele (denumire, ordine, sarcini) si alocarile saptamanii sursa, mutate cu acelasi numar de zile, intr-o saptamana-tinta GOALA;
-- zilele-tinta deja trecute se sar (planul trecutului nu se scrie). Trece prin acelasi nucleu (validare + aplicare) ca salvarea.
-- Cererea: {proiect_id, luni_sursa, luni_tinta, versiune (a tintei; 0 = nesalvata), cheie}.
-- Retrimiterea cu aceeasi cheie (L04) e recunoscuta INAINTEA citirii sursei: dupa o copiere comisa, sursa poate fi golita / schimbata intre timp,
-- iar retry-ul identic intoarce tot rezultatul pastrat (inclusiv alocari_sarite_trecut), nu PLAN_SURSA_GOALA.
CREATE FUNCTION public.fn_executie_plan_copiaza_saptamana(p_cerere jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '1s' AS $fn$
DECLARE
  v_proiect bigint; v_sursa date; v_tinta date; v_delta integer; v_azi date := public.fn_executie_plan_azi(); v_p jsonb; v_rez jsonb;
  v_sarite integer; v_amprenta text := encode(sha256(convert_to(p_cerere::text, 'UTF8')), 'hex');
  r_op public.executie_plan_operatii%ROWTYPE; v_gasit boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.fn_executie_plan_refuz('42501', 'PLAN_FARA_CONT', 'Nu ești autentificat.');
  END IF;
  IF p_cerere IS NULL OR jsonb_typeof(p_cerere) IS DISTINCT FROM 'object'
     OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p_cerere) k) IS DISTINCT FROM ARRAY['cheie', 'luni_sursa', 'luni_tinta', 'proiect_id', 'versiune']
     OR public.fn_executie_plan_id(p_cerere -> 'proiect_id', 9223372036854775807) IS NULL
     OR jsonb_typeof(p_cerere -> 'versiune') IS DISTINCT FROM 'number' OR (p_cerere ->> 'versiune') !~ '^(0|[1-9][0-9]{0,14})$'
     OR jsonb_typeof(p_cerere -> 'cheie') IS DISTINCT FROM 'string'
     OR (p_cerere ->> 'cheie') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_CERERE_INVALIDA',
      'Cererea de copiere nu are forma așteptată (proiect_id, luni_sursa, luni_tinta, versiune, cheie).');
  END IF;
  v_sursa := public.fn_executie_plan_data(p_cerere -> 'luni_sursa');
  v_tinta := public.fn_executie_plan_data(p_cerere -> 'luni_tinta');
  IF v_sursa IS NULL OR v_tinta IS NULL OR EXTRACT(ISODOW FROM v_sursa) <> 1 OR EXTRACT(ISODOW FROM v_tinta) <> 1 OR v_sursa = v_tinta THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_LUNI_INVALIDA', 'Alege două săptămâni diferite, fiecare prin ziua ei de luni (AAAA-LL-ZZ).');
  END IF;
  v_proiect := (p_cerere ->> 'proiect_id')::bigint;
  IF public.fn_executie_nod_drept(v_proiect, true) IS NOT TRUE THEN
    PERFORM public.fn_executie_plan_refuz('42501', 'PLAN_FARA_DREPT', 'Nu ai drept să modifici planul de echipe al acestui proiect.');
  END IF;
  -- cheia cererii (acelasi lock ca in nucleu, reintrant in tranzactie): operatia deja comisa = rezultatul ei, fara recitirea sursei
  BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('executie_plan.cheie:' || auth.uid()::text || ':' || (p_cerere ->> 'cheie'), 0));
    SELECT * INTO r_op FROM public.executie_plan_operatii o WHERE o.autor_id = auth.uid() AND o.cheie = (p_cerere ->> 'cheie')::uuid;
    v_gasit := FOUND;
  EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
    PERFORM public.fn_executie_plan_refuz('PT409', 'PLAN_OCUPAT',
      'Planul acestei săptămâni e salvat chiar acum de altcineva. Încearcă din nou peste câteva secunde (nimic nu s-a schimbat).');
  END;
  IF v_gasit THEN
    IF r_op.amprenta IS DISTINCT FROM v_amprenta OR r_op.tip IS DISTINCT FROM 'copiaza' THEN
      PERFORM public.fn_executie_plan_refuz('PT409', 'PLAN_CHEIE_ALT_CONTINUT',
        'Cheia acestei cereri a fost deja folosită pentru o altă modificare. Reîncarcă planul și refă modificarea.');
    END IF;
    RETURN r_op.rezultat || jsonb_build_object('deja', true)
           || public.fn_executie_plan_raspuns((r_op.rezultat ->> 'proiect_id')::bigint, (r_op.rezultat ->> 'luni')::date, NULL, NULL);
  END IF;
  v_delta := v_tinta - v_sursa;
  -- cererea de salvare echivalenta (aceeasi forma ca a ecranului; echipele sursei devin echipe noi, ref = 's<id sursa>')
  -- si contorul alocarilor sarite (zilele tinta < azi), in ACEEASI instructiune = aceeasi fotografie a sursei
  SELECT jsonb_build_object('proiect_id', v_proiect, 'luni', v_tinta, 'versiune', (p_cerere ->> 'versiune')::bigint, 'cheie', p_cerere ->> 'cheie',
    'echipe', coalesce((SELECT jsonb_agg(jsonb_build_object('id', NULL, 'ref', 's' || e.id, 'denumire', e.denumire, 'ordine', e.ordine, 'sarcina', e.sarcina,
        'zile', coalesce((SELECT jsonb_agg(jsonb_build_object('data', z.data + v_delta, 'sarcina', z.sarcina) ORDER BY z.data)
                            FROM public.executie_plan_echipe_zile z WHERE z.echipa_id = e.id AND z.data + v_delta >= v_azi), '[]'::jsonb),
        'alocari', coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('data', a.data + v_delta, 'employee_id', a.employee_id, 'active_id', a.active_id))
                                              ORDER BY a.data, a.employee_id, a.active_id)
                               FROM public.executie_plan_alocari a WHERE a.echipa_id = e.id AND a.data + v_delta >= v_azi), '[]'::jsonb))
      ORDER BY e.ordine, e.id)
      FROM public.executie_plan_echipe e JOIN public.executie_plan_saptamani s ON s.id = e.saptamana_id
     WHERE s.proiect_id = v_proiect AND s.luni = v_sursa), '[]'::jsonb)),
         (SELECT count(*)::integer FROM public.executie_plan_alocari a JOIN public.executie_plan_saptamani s ON s.id = a.saptamana_id
           WHERE s.proiect_id = v_proiect AND s.luni = v_sursa AND a.data + v_delta < v_azi)
    INTO v_p, v_sarite;
  IF jsonb_array_length(v_p -> 'echipe') = 0 THEN
    PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_SURSA_GOALA', 'Săptămâna din care copiezi nu are nicio echipă.');
  END IF;
  PERFORM public.fn_executie_plan_valideaza(v_p);
  v_rez := public.fn_executie_plan_aplica(v_p, 'copiaza', v_amprenta, v_sursa, jsonb_build_object('alocari_sarite_trecut', v_sarite));
  RETURN v_rez || public.fn_executie_plan_raspuns((v_rez ->> 'proiect_id')::bigint, (v_rez ->> 'luni')::date, NULL, NULL);
END $fn$;

-- ── 5. Drepturile functiilor (Supabase da implicit EXECUTE la anon / authenticated / service_role: se retrag explicit) ─────────────────────
REVOKE ALL ON FUNCTION public.trg_executie_plan_doar_adaugare(), public.fn_executie_plan_refuz(text, text, text, jsonb),
  public.fn_executie_plan_azi(), public.fn_executie_plan_data(jsonb), public.fn_executie_plan_text_ok(text, integer, boolean),
  public.fn_executie_plan_id(jsonb, bigint), public.fn_executie_plan_valideaza(jsonb), public.fn_executie_plan_stare(bigint, date),
  public.fn_executie_plan_disponibilitate(bigint, date, integer[], integer[]), public.fn_executie_plan_raspuns(bigint, date, integer[], integer[]),
  public.fn_executie_plan_aplica(jsonb, text, text, date, jsonb), public.fn_executie_plan_citeste(bigint, date, jsonb),
  public.fn_executie_plan_salveaza_lot(jsonb), public.fn_executie_plan_copiaza_saptamana(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_executie_plan_citeste(bigint, date, jsonb), public.fn_executie_plan_salveaza_lot(jsonb),
  public.fn_executie_plan_copiaza_saptamana(jsonb) TO authenticated;

-- ── 6. Postconditii ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE s text; v_acl text[]; r record;
BEGIN
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270328a_executie_plan_echipe:' || txid_current() THEN
    RAISE EXCEPTION '20270328a post: garda final invalida';
  END IF;
  -- structura tabelelor: exact cea revizuita (aceeasi amprenta o cere revenirea)
  s := pg_temp.structura_20270328a();
  IF md5(s) IS DISTINCT FROM 'e0d56d0713b27e35132d682c72f2879b' THEN
    RAISE EXCEPTION '20270328a post: structura tabelelor planului difera de cea revizuita (md5 %): %', md5(s), s;
  END IF;
  -- tabelele: proprietar postgres, RLS activ (fara FORCE), drepturile exacte (SELECT doar authenticated, pe 5 tabele; operatii: nimic)
  FOR s IN SELECT unnest(ARRAY['executie_plan_saptamani', 'executie_plan_echipe', 'executie_plan_echipe_zile', 'executie_plan_alocari',
                               'executie_plan_operatii', 'executie_plan_jurnal']) LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
        FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
       WHERE c.oid = ('public.' || s)::regclass AND a.grantee <> c.relowner) q;
    IF (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = ('public.' || s)::regclass) IS DISTINCT FROM 'postgres'
       OR (SELECT c.relrowsecurity AND NOT c.relforcerowsecurity FROM pg_class c WHERE c.oid = ('public.' || s)::regclass) IS NOT TRUE
       OR v_acl IS DISTINCT FROM (CASE WHEN s = 'executie_plan_operatii' THEN NULL ELSE ARRAY['authenticated|SELECT|false'] END)::text[]
       OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = ('public.' || s)::regclass AND a.attacl IS NOT NULL) THEN
      RAISE EXCEPTION '20270328a post: tabelul % nu are proprietarul / RLS-ul / drepturile declarate (%)', s, v_acl;
    END IF;
  END LOOP;
  -- secventele: fara drepturi pentru clienti
  IF EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('s', c.relowner))) a
              WHERE c.relkind = 'S' AND c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'executie\_plan\_%' AND a.grantee <> c.relowner) THEN
    RAISE EXCEPTION '20270328a post: o secventa a planului are drepturi pentru alt rol decat proprietarul';
  END IF;
  -- politicile, pe FIECARE tabel, exact: numele, SELECT, permisiva, doar authenticated, USING pe dreptul de citire, fara WITH CHECK
  --   (operatii: niciuna); trigger-ele: exact cele 4 de doar-adaugare, ACTIVE (tgenabled = O), pe functia lor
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
    RAISE EXCEPTION '20270328a post: politicile tabelelor planului nu sunt cele declarate (%)', s;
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
    RAISE EXCEPTION '20270328a post: trigger-ele tabelelor planului nu sunt cele declarate (%)', s;
  END IF;
  -- unicitatea pe zi in acelasi proiect: cei doi indecsi unici partiali, exact
  IF (SELECT string_agg(pg_get_indexdef(i.indexrelid), ' | ' ORDER BY c.relname) FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
       WHERE i.indrelid = 'public.executie_plan_alocari'::regclass AND i.indisunique AND NOT i.indisprimary AND i.indisvalid)
     IS DISTINCT FROM 'CREATE UNIQUE INDEX executie_plan_alocari_om_zi_uq ON public.executie_plan_alocari USING btree (proiect_id, data, employee_id) WHERE (employee_id IS NOT NULL)'
                   || ' | CREATE UNIQUE INDEX executie_plan_alocari_utilaj_zi_uq ON public.executie_plan_alocari USING btree (proiect_id, data, active_id) WHERE (active_id IS NOT NULL)' THEN
    RAISE EXCEPTION '20270328a post: unicitatea „o resursa o data pe zi in proiect” nu are indecsii declarati';
  END IF;
  -- functiile: proprietar postgres, limbajul, volatilitatea, tipul intors, DEFINER doar cele 3 RPC-uri, proconfig EXACT (search_path; la cele
  -- doua RPC-uri de scriere si lock_timeout = 1s), EXECUTE exact
  FOR r IN SELECT * FROM (VALUES
      ('public.trg_executie_plan_doar_adaugare()', 'plpgsql', 'v', 'trigger', false, false),
      ('public.fn_executie_plan_refuz(text, text, text, jsonb)', 'plpgsql', 'v', 'void', false, false),
      ('public.fn_executie_plan_azi()', 'sql', 's', 'date', false, false),
      ('public.fn_executie_plan_data(jsonb)', 'plpgsql', 'i', 'date', false, false),
      ('public.fn_executie_plan_text_ok(text, integer, boolean)', 'sql', 'i', 'boolean', false, false),
      ('public.fn_executie_plan_id(jsonb, bigint)', 'sql', 'i', 'bigint', false, false),
      ('public.fn_executie_plan_valideaza(jsonb)', 'plpgsql', 's', 'void', false, false),
      ('public.fn_executie_plan_stare(bigint, date)', 'sql', 's', 'jsonb', false, false),
      ('public.fn_executie_plan_disponibilitate(bigint, date, integer[], integer[])', 'sql', 's', 'jsonb', false, false),
      ('public.fn_executie_plan_raspuns(bigint, date, integer[], integer[])', 'sql', 's', 'jsonb', false, false),
      ('public.fn_executie_plan_aplica(jsonb, text, text, date, jsonb)', 'plpgsql', 'v', 'jsonb', false, false),
      ('public.fn_executie_plan_citeste(bigint, date, jsonb)', 'plpgsql', 's', 'jsonb', true, false),
      ('public.fn_executie_plan_salveaza_lot(jsonb)', 'plpgsql', 'v', 'jsonb', true, true),
      ('public.fn_executie_plan_copiaza_saptamana(jsonb)', 'plpgsql', 'v', 'jsonb', true, true)
    ) v(semnatura, limbaj, volatil, intoarce, rpc, cu_lock) LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
        FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       WHERE p.oid = to_regprocedure(r.semnatura)) q;
    IF to_regprocedure(r.semnatura) IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(r.semnatura)
                         AND pg_get_userbyid(p.proowner) = 'postgres'
                         AND p.prolang = (SELECT l.oid FROM pg_language l WHERE l.lanname = r.limbaj)
                         AND p.provolatile = r.volatil AND format_type(p.prorettype, NULL) = r.intoarce AND NOT p.proretset
                         AND p.prosecdef = r.rpc AND p.prokind = 'f'
                         AND p.proconfig IS NOT DISTINCT FROM (CASE WHEN r.cu_lock THEN ARRAY['search_path=public, pg_temp', 'lock_timeout=1s']
                                                                  ELSE ARRAY['search_path=public, pg_temp'] END))
       OR v_acl IS DISTINCT FROM (CASE WHEN r.rpc THEN ARRAY['authenticated|EXECUTE|false', 'postgres|EXECUTE|false'] ELSE ARRAY['postgres|EXECUTE|false'] END)::text[] THEN
      RAISE EXCEPTION '20270328a post: functia % nu are proprietarul / limbajul / volatilitatea / securitatea / setarile / drepturile declarate (%)',
        r.semnatura, v_acl;
    END IF;
  END LOOP;
  -- nicio alta functie a planului in afara listei
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        AND (p.proname LIKE 'fn\_executie\_plan\_%' OR p.proname LIKE 'trg\_executie\_plan\_%')) <> 14 THEN
    RAISE EXCEPTION '20270328a post: numarul functiilor planului difera de cel declarat (14)';
  END IF;
  -- tabelele sunt goale (nicio data scrisa de migrare)
  IF EXISTS (SELECT 1 FROM public.executie_plan_saptamani) OR EXISTS (SELECT 1 FROM public.executie_plan_operatii) THEN
    RAISE EXCEPTION '20270328a post: tabelele planului trebuie sa fie goale';
  END IF;
END $post$;
DO $lant_dupa$ BEGIN PERFORM pg_temp.lant_20270328a('dupa'); END $lant_dupa$;
DROP FUNCTION pg_temp.lant_20270328a(text);
DROP FUNCTION pg_temp.structura_20270328a();

NOTIFY pgrst, 'reload schema';
