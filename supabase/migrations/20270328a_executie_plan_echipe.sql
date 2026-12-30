-- Version 20270328100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270328a - Executie -> proiect -> fila „Echipe”: planul echipelor (oameni + utilaje pe zile), PR 2 = baza de date.
--   Contractul JSON cu ecranul: docs/executie/ECHIPE_BD.md. Logica de referinta (aceleasi reguli, aceleasi refuzuri): diferente() /
--   aplicaDiferente() din src/echipePlan/echipePlanLogica.js; bifa „echipa completa” dupa contractul din PR #1561 (echipeSchimbate(),
--   decizia owner-ului 30.12.2026).
-- Ce face (DOAR obiecte noi, nicio data, niciun drept pe module, nicio schimbare pe tabele / functii existente):
--   * 6 tabele noi: executie_plan_saptamani (proiect + luni + versiune + ziua din care s-a preluat), executie_plan_echipe (echipele
--     saptamanii: nume, sarcina {tip, valoare}, ordine, bifa „completa” cu cine / cand), executie_plan_echipe_zile (sarcina unei zile
--     TRECUTE, fixata de server cand sarcina saptamanii se schimba la mijlocul saptamanii), executie_plan_alocari (un om SAU un utilaj,
--     intr-o zi: echipa care SE VEDE + echipa de BAZA care se preia mai departe; diferite = exceptie „doar ziua”), executie_plan_operatii
--     (cheia fiecarei cereri, L04) si executie_plan_jurnal (ce s-a schimbat, doar adaugare).
--   * Echipele raman de pe o zi pe alta (decizia owner-ului 30.12.2026): o saptamana fara plan propriu se CITESTE ca preluata din ultima
--     zi planificata a proiectului (duminica ultimei saptamani salvate dinaintea ei): aceleasi echipe, aceeasi ordine, aceeasi sarcina,
--     membrii din componenta de BAZA (exceptiile si bifa „completa” nu se preiau), marcata `preluat_din`. Citirea NU scrie nimic; prima
--     salvare o materializeaza atomic (aceeasi tranzactie cu modificarile), verificand ca sursa e cea vazuta de ecran (zi + versiune).
--   * Scrierea DOAR prin fn_executie_plan_salveaza_lot (diferenta fata de planul citit, exact forma lui diferente(); versiune asteptata +
--     cheie de cerere; cel mult 2.100 de mutari pe apel). Citirea: fn_executie_plan_citeste (planul + disponibilitatea + listele:
--     verdictul de pontaj al santierului si alimentarile utilajelor, fara litri / preturi / carduri / soferi / coduri de absenta).
--   * Integritatea e DECLARATIVA (pe orice cale): cheile straine compuse leaga echipa / ziua / alocarea de ACEEASI saptamana a ACELUIASI
--     proiect; un om / un utilaj cel mult o data pe zi IN ACELASI PROIECT (indecsi unici partiali); numele echipei unic pe saptamana pe
--     forma canonica (fara diacritice, litere mici; L16), „Nealocati” rezervat. Intre proiecte: doar avertisment (decizia 1 = A).
--   * Dreptul: fn_executie_nod_drept (neschimbata; amprenta lantului verificata inainte si dupa). Citire = nivelul de citire pe proiect,
--     scriere = nivelul de scriere. Niciun drept nou.
--   * Zilele trecute (ora Romaniei, Europe/Bucharest) nu se modifica: o mutare pe o zi < azi = refuz; o saptamana incheiata nu se mai
--     salveaza; schimbarea sarcinii in mijlocul saptamanii fixeaza automat sarcina zilelor trecute (decizia 8 = A: numele nou se vede pe
--     toata saptamana, sarcina zilelor trecute ramane).
--   * Fara INSERT / UPDATE / DELETE pentru anon / authenticated / service_role pe tabelele noi; SELECT prin RLS pentru authenticated (dreptul
--     de citire pe proiect) pe 5 tabele; executie_plan_operatii fara niciun drept pentru clienti. Jurnalul si operatiile: doar adaugare
--     (trigger BEFORE UPDATE / DELETE / TRUNCATE).
-- Ce NU face: nicio scriere si niciun trigger spre executie_alocari_personal, logistica_alocari, pontaj, instruiri, diurne, alimentari;
--   nicio automatizare, niciun mail. Citeste (doar in RPC) employees, logistica_active, logistica_service_fise, logistica_documente + tipurile,
--   hr_cereri_concediu, hr_autorizatii, executie_proiecte, profiles (numele celui care a bifat), pontaj_records, logistica_alimentari - fara
--   sa le schimbe.
-- Identitate (L08): auth.uid() in fiecare RPC public; NULL = refuz. Functiile interne citesc si ele auth.uid() (fara parametru de utilizator).
-- Ordinea lock-urilor (L06), o singura cale de scriere: lacatul consultativ pe cheia cererii (autor + cheie) -> la prima salvare (antetul
--   nu exista inca, comis): lacatul consultativ pe PROIECT (primele salvari ale proiectului, singurele care adauga o saptamana salvata, se
--   serializeaza) -> randul saptamanii-tinta (INSERT ... ON CONFLICT DO NOTHING, apoi FOR UPDATE; CAS pe versiune) -> la materializare:
--   alegerea sursei, apoi randul saptamanii-sursa FOR SHARE (o saptamana ANTERIOARA tintei, deja comisa) -> executie_plan_echipe (INSERT /
--   UPDATE) -> executie_plan_echipe_zile (INSERT) -> executie_plan_alocari (DELETE / INSERT) -> executie_plan_echipe_zile (DELETE, echipele
--   dizolvate) -> executie_plan_echipe (DELETE / UPDATE bifa) -> UPDATE pe randul saptamanii (deja blocat) -> executie_plan_operatii (INSERT)
--   -> executie_plan_jurnal (INSERT). Nivelul de izolare: doar READ COMMITTED (altfel refuz PLAN_IZOLARE, inaintea oricarui lock).
--   Contractul: O SALVARE PE TRANZACTIE (PostgREST: o cerere = o tranzactie). Atunci o tranzactie tine cel mult lacatul pe proiect, un FOR
--   UPDATE de saptamana (tinta) si un FOR SHARE pe o saptamana mai veche, deja comisa. Cine asteapta lacatul pe proiect nu tine niciun antet;
--   cine il tine asteapta doar antetul propriei tinte (pe care il poate tine doar o salvare a unei saptamani deja comise, care nu cere
--   lacatul) sau sursa (comisa; o tine doar o astfel de salvare): niciun ciclu. Mai multe salvari in aceeasi tranzactie ies din contract:
--   se pot astepta reciproc pe antete; detectia de deadlock / lock_timeout le incheie cu PT409 ocupat, nimic scris de apelul refuzat.
--   Lock-urile implicite: FK = FOR KEY SHARE pe executie_proiecte / employees /
--   logistica_active si pe randurile parinte proprii (deja tinute). Asteptarile sunt plafonate: lock_timeout = 1 s in configuratia RPC-ului
--   de scriere; ocupat / deadlock = PT409 „ocupat”, nimic scris.
-- Lock-uri la aplicare: executie_proiecte -> employees -> logistica_active (SHARE ROW EXCLUSIVE, cheile straine), inaintea verificarilor,
--   tinute pana la COMMIT (opresc doar scrierile pe ele cat dureaza migrarea).
-- IZO_PORTI: neatins — doar tabele / functii noi executie_plan_*, FK spre executie_proiecte fara ACL / coloane / politici schimbate, fara SQL dinamic.
-- Revenire: supabase/revenire/20270328a_executie_plan_echipe_ROLLBACK.sql (refuza daca exista orice rand in tabelele planului).
-- Probe: supabase/tests/20270328a_executie_plan_echipe.test.js (static), supabase/tests/pglite/20270328a_executie_plan_echipe_local.mjs
--   (PGlite: comportament, paritatea cu echipePlanLogica.js, volume, mutanti), supabase/tests/20270328a_executie_plan_echipe_clona.sql (clona)
--   si supabase/tests/20270328a_executie_plan_echipe_concurenta.sh (doua sesiuni reale pe clona).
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
  -- numele echipelor se compara pe forma canonica (Unicode NFD fara semnele diacritice): baza trebuie sa fie UTF8
  IF current_setting('server_encoding') IS DISTINCT FROM 'UTF8' THEN
    RAISE EXCEPTION '20270328a: baza nu e UTF8 (%); nimic schimbat', current_setting('server_encoding');
  END IF;
  -- coloanele citite de RPC-uri si cele referite de cheile straine (tipurile din dump-urile de productie ale scheletelor)
  FOR r IN SELECT * FROM (VALUES
      ('executie_proiecte', 'id', '^bigint$'), ('executie_proiecte', 'nume', '^(text|character varying)$'),
      ('executie_proiecte', 'site_id', '^(integer|bigint)$'),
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
      ('pontaj_records', 'id', '^(integer|bigint)$'), ('pontaj_records', 'employee_id', '^integer$'),
      ('pontaj_records', 'site_id', '^(integer|bigint)$'), ('pontaj_records', 'date', '^date$'),
      ('pontaj_records', 'norma', '^(text|character varying)$'), ('pontaj_records', 'created_at', '^timestamp with time zone$'),
      ('logistica_alimentari', 'id', '^(integer|bigint)$'), ('logistica_alimentari', 'active_id', '^integer$'),
      ('logistica_alimentari', 'site_id', '^(integer|bigint)$'), ('logistica_alimentari', 'data_alimentare', '^date$'),
      ('profiles', 'id', '^uuid$'), ('profiles', 'name', '^(text|character varying)$')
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

-- ── 1. Functiile de baza (fara EXECUTE pentru clienti); cea canonica e folosita de coloana generata a echipelor ─────────────────────────────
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

-- cheile unui obiect JSON, sortate (C); NULL daca nu e obiect (ordinea evaluarii e garantata de IF, nu de AND)
CREATE FUNCTION public.fn_executie_plan_chei(p jsonb) RETURNS text[]
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $fn$
BEGIN
  IF p IS NULL OR jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
  RETURN ARRAY(SELECT k FROM jsonb_object_keys(p) k ORDER BY k COLLATE "C");
END $fn$;

-- un text scris de om in forma ecranului (numeCurat: fara spatii la capete, cate un singur spatiu intre cuvinte, fara caractere de control),
-- 1..p_max caractere
CREATE FUNCTION public.fn_executie_plan_text_ok(p text, p_max integer) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT p IS NOT NULL AND char_length(p) BETWEEN 1 AND p_max AND p ~ '^[^[:space:][:cntrl:]]+( [^[:space:][:cntrl:]]+)*$'
$fn$;

-- un id intreg pozitiv din JSON (number, fara zecimale) pana la p_max; altfel NULL (CASE: castul doar dupa forma verificata)
CREATE FUNCTION public.fn_executie_plan_id(p jsonb, p_max bigint) RETURNS bigint
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT CASE WHEN jsonb_typeof(p) = 'number' AND (p #>> '{}') ~ '^[1-9][0-9]{0,17}$'
              THEN CASE WHEN (p #>> '{}')::bigint <= p_max THEN (p #>> '{}')::bigint END END
$fn$;

-- forma canonica a numelui unei echipe = cheieNume() din ecran (norm: Unicode NFD, fara semnele combinate U+0300..U+036F, litere mici);
-- o singura definitie (L19): coloana generata + unicitatea pe saptamana + „Nealocati” rezervat
CREATE FUNCTION public.fn_executie_plan_canonic(p text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT lower(regexp_replace(normalize(p, NFD), '[' || chr(768) || '-' || chr(879) || ']', '', 'g'))
$fn$;

-- o sarcina in forma ecranului: null sau {tip: tronson | activitate | text, valoare: 1..200 caractere in forma numeCurat}
CREATE FUNCTION public.fn_executie_plan_sarcina_ok(p jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $fn$
BEGIN
  IF p IS NULL THEN RETURN false; END IF;
  IF jsonb_typeof(p) = 'null' THEN RETURN true; END IF;
  RETURN public.fn_executie_plan_chei(p) IS NOT DISTINCT FROM ARRAY['tip', 'valoare']
     AND jsonb_typeof(p -> 'tip') = 'string' AND (p ->> 'tip') IN ('tronson', 'activitate', 'text')
     AND jsonb_typeof(p -> 'valoare') = 'string' AND public.fn_executie_plan_text_ok(p ->> 'valoare', 200);
END $fn$;

-- ── 2. Tabelele ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- antetul saptamanii: un rand pe (proiect, luni), creat la prima salvare (= materializarea); versiunea creste la fiecare salvare care schimba
-- ceva (un rand comis are versiunea >= 1; 0 = saptamana fara plan propriu, citita ca preluata)
CREATE TABLE public.executie_plan_saptamani (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  luni date NOT NULL CONSTRAINT executie_plan_saptamani_luni_ck CHECK (EXTRACT(ISODOW FROM luni) = 1),
  versiune bigint NOT NULL DEFAULT 0 CONSTRAINT executie_plan_saptamani_versiune_ck CHECK (versiune >= 0),
  -- ziua din care s-a preluat planul la prima salvare (duminica ultimei saptamani salvate dinainte); NULL = pornit fara sursa
  preluat_din date CONSTRAINT executie_plan_saptamani_preluat_ck CHECK (preluat_din < luni AND EXTRACT(ISODOW FROM preluat_din) = 7),
  creat_de uuid NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  modificat_de uuid NOT NULL,
  modificat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT executie_plan_saptamani_proiect_luni_uq UNIQUE (proiect_id, luni),
  CONSTRAINT executie_plan_saptamani_cheie_uq UNIQUE (id, proiect_id, luni)
);
COMMENT ON TABLE public.executie_plan_saptamani IS
  'Executie / fila Echipe: antetul planului saptamanal al unui proiect (luni + versiune + ziua din care s-a preluat). Scriere DOAR prin fn_executie_plan_salveaza_lot. 20270328a.';

-- echipele unei saptamani (in ecran: plan.echipe = [{id, nume, sarcina, completa}]); bifa „completa” e a saptamanii si NU se preia
CREATE TABLE public.executie_plan_echipe (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  saptamana_id bigint NOT NULL,
  proiect_id bigint NOT NULL,
  luni date NOT NULL,
  denumire text NOT NULL CONSTRAINT executie_plan_echipe_denumire_ck CHECK (char_length(denumire) BETWEEN 1 AND 60),
  denumire_canonica text GENERATED ALWAYS AS (public.fn_executie_plan_canonic(denumire)) STORED,
  ordine integer NOT NULL CONSTRAINT executie_plan_echipe_ordine_ck CHECK (ordine >= 0),
  sarcina_tip text CONSTRAINT executie_plan_echipe_sarcina_tip_ck CHECK (sarcina_tip IN ('tronson', 'activitate', 'text')),
  sarcina_valoare text CONSTRAINT executie_plan_echipe_sarcina_valoare_ck CHECK (char_length(sarcina_valoare) BETWEEN 1 AND 200),
  -- prima zi a echipei in saptamana: luni (echipa preluata sau creata intr-o saptamana viitoare) sau ziua crearii (ora Romaniei)
  prima_zi date NOT NULL,
  completa boolean NOT NULL DEFAULT false,
  completa_de uuid,
  completa_la timestamptz,
  creat_de uuid NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  modificat_de uuid NOT NULL,
  modificat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT executie_plan_echipe_saptamana_fk FOREIGN KEY (saptamana_id, proiect_id, luni)
    REFERENCES public.executie_plan_saptamani (id, proiect_id, luni),
  CONSTRAINT executie_plan_echipe_cheie_uq UNIQUE (id, saptamana_id, proiect_id, luni),
  CONSTRAINT executie_plan_echipe_prima_zi_ck CHECK (prima_zi BETWEEN luni AND luni + 6),
  CONSTRAINT executie_plan_echipe_sarcina_ck CHECK ((sarcina_tip IS NULL) = (sarcina_valoare IS NULL)),
  CONSTRAINT executie_plan_echipe_completa_ck CHECK ((completa = (completa_de IS NOT NULL)) AND (completa = (completa_la IS NOT NULL))),
  CONSTRAINT executie_plan_echipe_rezervat_ck CHECK (denumire_canonica <> 'nealocati'),
  -- numele unic pe saptamana, pe forma canonica (L16); amanabila: o redenumire in cruce (A <-> B) intr-o salvare trece, verificata la final
  CONSTRAINT executie_plan_echipe_nume_uq UNIQUE (saptamana_id, denumire_canonica) DEFERRABLE INITIALLY IMMEDIATE
);
COMMENT ON TABLE public.executie_plan_echipe IS
  'Executie / fila Echipe: echipele unei saptamani (nume, sarcina, ordine, prima zi, bifa completa cu cine / cand). 20270328a.';

-- sarcina unei echipe intr-o zi TRECUTA, fixata de server cand sarcina saptamanii se schimba la mijlocul saptamanii (NULL = fara sarcina)
CREATE TABLE public.executie_plan_echipe_zile (
  echipa_id bigint NOT NULL,
  data date NOT NULL,
  saptamana_id bigint NOT NULL,
  proiect_id bigint NOT NULL,
  luni date NOT NULL,
  sarcina_tip text CONSTRAINT executie_plan_echipe_zile_sarcina_tip_ck CHECK (sarcina_tip IN ('tronson', 'activitate', 'text')),
  sarcina_valoare text CONSTRAINT executie_plan_echipe_zile_sarcina_valoare_ck CHECK (char_length(sarcina_valoare) BETWEEN 1 AND 200),
  creat_de uuid NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT executie_plan_echipe_zile_pkey PRIMARY KEY (echipa_id, data),
  CONSTRAINT executie_plan_echipe_zile_echipa_fk FOREIGN KEY (echipa_id, saptamana_id, proiect_id, luni)
    REFERENCES public.executie_plan_echipe (id, saptamana_id, proiect_id, luni),
  CONSTRAINT executie_plan_echipe_zile_in_saptamana_ck CHECK (data BETWEEN luni AND luni + 6),
  CONSTRAINT executie_plan_echipe_zile_sarcina_ck CHECK ((sarcina_tip IS NULL) = (sarcina_valoare IS NULL))
);
CREATE INDEX executie_plan_echipe_zile_saptamana_idx ON public.executie_plan_echipe_zile (saptamana_id, data);
COMMENT ON TABLE public.executie_plan_echipe_zile IS 'Executie / fila Echipe: sarcina fixata a unei echipe intr-o zi trecuta. 20270328a.';

-- un om (employees) SAU un utilaj / o masina (logistica_active), intr-o zi: echipa care se vede (echipa_id) si echipa de baza care se preia
-- (echipa_baza_id); NULL = „Nealocati”; ambele NULL = fara rand. Diferite = exceptie „doar ziua”.
CREATE TABLE public.executie_plan_alocari (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proiect_id bigint NOT NULL,
  saptamana_id bigint NOT NULL,
  luni date NOT NULL,
  data date NOT NULL,
  employee_id integer REFERENCES public.employees(id),
  active_id integer REFERENCES public.logistica_active(id),
  echipa_id bigint,
  echipa_baza_id bigint,
  -- locul resursei in plan (ordinea membrilor, preluata mai departe); acelasi pe toate zilele resursei in saptamana
  ordine integer NOT NULL CONSTRAINT executie_plan_alocari_ordine_ck CHECK (ordine >= 0),
  creat_de uuid NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT executie_plan_alocari_saptamana_fk FOREIGN KEY (saptamana_id, proiect_id, luni)
    REFERENCES public.executie_plan_saptamani (id, proiect_id, luni),
  CONSTRAINT executie_plan_alocari_echipa_fk FOREIGN KEY (echipa_id, saptamana_id, proiect_id, luni)
    REFERENCES public.executie_plan_echipe (id, saptamana_id, proiect_id, luni),
  CONSTRAINT executie_plan_alocari_baza_fk FOREIGN KEY (echipa_baza_id, saptamana_id, proiect_id, luni)
    REFERENCES public.executie_plan_echipe (id, saptamana_id, proiect_id, luni),
  CONSTRAINT executie_plan_alocari_o_resursa_ck CHECK (num_nonnulls(employee_id, active_id) = 1),
  CONSTRAINT executie_plan_alocari_o_echipa_ck CHECK (num_nonnulls(echipa_id, echipa_baza_id) >= 1),
  CONSTRAINT executie_plan_alocari_in_saptamana_ck CHECK (data BETWEEN luni AND luni + 6)
);
-- in acelasi proiect: un om / un utilaj cel mult un rand pe zi (deci cel mult o echipa vizibila si o echipa de baza)
CREATE UNIQUE INDEX executie_plan_alocari_om_zi_uq ON public.executie_plan_alocari (proiect_id, data, employee_id) WHERE employee_id IS NOT NULL;
CREATE UNIQUE INDEX executie_plan_alocari_utilaj_zi_uq ON public.executie_plan_alocari (proiect_id, data, active_id) WHERE active_id IS NOT NULL;
-- intre proiecte (avertismentul „planificat si pe alt proiect”), preluarea (duminica sursei) + cheile straine spre echipe
CREATE INDEX executie_plan_alocari_om_idx ON public.executie_plan_alocari (data, employee_id) WHERE employee_id IS NOT NULL;
CREATE INDEX executie_plan_alocari_utilaj_idx ON public.executie_plan_alocari (data, active_id) WHERE active_id IS NOT NULL;
CREATE INDEX executie_plan_alocari_saptamana_idx ON public.executie_plan_alocari (saptamana_id, data);
CREATE INDEX executie_plan_alocari_echipa_idx ON public.executie_plan_alocari (echipa_id, saptamana_id, proiect_id, luni);
CREATE INDEX executie_plan_alocari_baza_idx ON public.executie_plan_alocari (echipa_baza_id, saptamana_id, proiect_id, luni);
COMMENT ON TABLE public.executie_plan_alocari IS
  'Executie / fila Echipe: un om sau un utilaj intr-o zi (echipa vazuta + echipa de baza). Planul NU alimenteaza executie_alocari_personal / logistica_alocari / pontaj / instruiri / diurne. 20270328a.';

-- cheia fiecarei cereri (L04): retrimiterea cu aceeasi cheie si acelasi continut intoarce rezultatul anterior; alt continut = refuz
CREATE TABLE public.executie_plan_operatii (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  autor_id uuid NOT NULL,
  cheie uuid NOT NULL,
  amprenta text NOT NULL CONSTRAINT executie_plan_operatii_amprenta_ck CHECK (amprenta ~ '^[0-9a-f]{64}$'),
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
COMMENT ON TABLE public.executie_plan_operatii IS 'Executie / fila Echipe: cheile cererilor de salvare (idempotenta). Doar adaugare; fara drepturi pentru clienti. 20270328a.';

-- jurnalul: ce s-a schimbat la fiecare operatie (fara nume de persoane: doar id-uri, date, echipe, sarcini)
CREATE TABLE public.executie_plan_jurnal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operatie_id bigint NOT NULL REFERENCES public.executie_plan_operatii(id),
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  saptamana_id bigint NOT NULL REFERENCES public.executie_plan_saptamani(id),
  luni date NOT NULL,
  autor_id uuid NOT NULL,
  versiune_inainte bigint NOT NULL,
  versiune_dupa bigint NOT NULL,
  -- materializarea (prima salvare): {din, versiune_sursa, saptamana_sursa, echipe: {id sursa: id nou}, alocari}; NULL = saptamana avea plan
  preluare jsonb,
  -- {noi: [{id, ref, nume, sarcina, ordine, prima_zi}], dizolvate: [{id, nume, sarcina, ordine, prima_zi, completa}],
  --  redenumite: [{id, de, la}], sarcini: [{id, de, la}], complete: [{id, de, la, explicit}]} (explicit = false: scoasa de server, echipa
  --  s-a schimbat; bifa: cine / cand pe randul echipei)
  echipe jsonb NOT NULL,
  -- [{resursa: o:<employee_id> | a:<active_id>, zi, de, la, deBaza, laBaza}] (id-urile reale ale echipelor; null = Nealocati)
  mutari jsonb NOT NULL,
  -- {fixate: [{echipa_id, data, sarcina}], sterse: [{echipa_id, data, sarcina}]}
  sarcini_zi jsonb NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now()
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

-- ── 3. Drepturile pe tabele: RLS peste tot; fara DML pentru clienti; citirea dupa dreptul de citire pe proiect ───────────────────────────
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

-- ── 4. Functiile interne (fara EXECUTE pentru clienti; chemate doar din RPC-urile DEFINER, ca proprietarul lor) ────────────────────────────
-- forma cererii de salvare = {proiect_id, luni, versiune, cheie, sursa, diferente}; `diferente` = EXACT iesirea lui diferente() din
-- echipePlanLogica.js (cu `complete` din PR #1561). Contractul: docs/executie/ECHIPE_BD.md §4.3. Refuzurile de forma = PT400, nimic scris.
CREATE FUNCTION public.fn_executie_plan_valideaza(p jsonb) RETURNS void
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $fn$
DECLARE v_luni date; v_d jsonb; v_n bigint; v_dub jsonb;
  -- id-ul unei echipe in diferente: un id existent (cifre, din citire) sau unul nou al ecranului (n<k>); null = Nealocati (doar in mutari)
  c_id CONSTANT text := '^([1-9][0-9]{0,17}|[A-Za-z][A-Za-z0-9_-]{0,39})$';
BEGIN
  IF public.fn_executie_plan_chei(p) IS DISTINCT FROM ARRAY['cheie', 'diferente', 'luni', 'proiect_id', 'sursa', 'versiune'] THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_CERERE_INVALIDA',
      'Cererea de salvare nu are forma așteptată (proiect_id, luni, versiune, cheie, sursa, diferente).');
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
  -- sursa = exact `stare.sursa` din citire: null (saptamana are plan propriu sau nu are de unde prelua) sau {zi: duminica sursei, versiune}
  IF NOT (jsonb_typeof(p -> 'sursa') = 'null'
          OR (public.fn_executie_plan_chei(p -> 'sursa') IS NOT DISTINCT FROM ARRAY['versiune', 'zi']
              AND public.fn_executie_plan_data(p #> '{sursa,zi}') < v_luni
              AND EXTRACT(ISODOW FROM public.fn_executie_plan_data(p #> '{sursa,zi}')) = 7
              AND public.fn_executie_plan_id(p #> '{sursa,versiune}', 999999999999999) IS NOT NULL
              AND (p ->> 'versiune') = '0')) THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_CERERE_INVALIDA',
      'Sursa preluării nu are forma așteptată: null sau {zi, versiune}, exact cum a venit la citire (doar pentru o săptămână încă nesalvată).');
  END IF;
  v_d := p -> 'diferente';
  IF public.fn_executie_plan_chei(v_d) IS DISTINCT FROM ARRAY['complete', 'echipeDizolvate', 'echipeNoi', 'gol', 'mutari', 'redenumite', 'sarcini']
     OR jsonb_typeof(v_d -> 'echipeNoi') IS DISTINCT FROM 'array' OR jsonb_typeof(v_d -> 'echipeDizolvate') IS DISTINCT FROM 'array'
     OR jsonb_typeof(v_d -> 'redenumite') IS DISTINCT FROM 'array' OR jsonb_typeof(v_d -> 'sarcini') IS DISTINCT FROM 'array'
     OR jsonb_typeof(v_d -> 'complete') IS DISTINCT FROM 'array' OR jsonb_typeof(v_d -> 'mutari') IS DISTINCT FROM 'array'
     OR jsonb_typeof(v_d -> 'gol') IS DISTINCT FROM 'boolean' THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_CERERE_INVALIDA',
      'Diferențele nu au forma așteptată (echipeNoi, echipeDizolvate, redenumite, sarcini, complete, mutari, gol).');
  END IF;
  IF (v_d ->> 'gol')::boolean IS DISTINCT FROM (jsonb_array_length(v_d -> 'echipeNoi') + jsonb_array_length(v_d -> 'echipeDizolvate')
        + jsonb_array_length(v_d -> 'redenumite') + jsonb_array_length(v_d -> 'sarcini') + jsonb_array_length(v_d -> 'complete')
        + jsonb_array_length(v_d -> 'mutari') = 0) THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_CERERE_INVALIDA', 'Câmpul „gol” nu se potrivește cu listele de diferențe.');
  END IF;
  IF jsonb_array_length(v_d -> 'echipeNoi') > 40 OR jsonb_array_length(v_d -> 'echipeDizolvate') > 40 OR jsonb_array_length(v_d -> 'redenumite') > 40
     OR jsonb_array_length(v_d -> 'sarcini') > 40 OR jsonb_array_length(v_d -> 'complete') > 80 THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_PREA_MULTE_ECHIPE', 'O săptămână poate avea cel mult 40 de echipe.');
  END IF;
  -- echipele noi: {id, nume, sarcina}; id nou al ecranului (nu cifre), nume in forma ecranului, 1..60, nu „Nealocati”
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_d -> 'echipeNoi') e(x)
              WHERE public.fn_executie_plan_chei(e.x) IS DISTINCT FROM ARRAY['id', 'nume', 'sarcina']
                 OR jsonb_typeof(e.x -> 'id') IS DISTINCT FROM 'string' OR (e.x ->> 'id') !~ '^[A-Za-z][A-Za-z0-9_-]{0,39}$'
                 OR lower(e.x ->> 'id') IN ('null', 'nealocati')
                 OR jsonb_typeof(e.x -> 'nume') IS DISTINCT FROM 'string' OR NOT public.fn_executie_plan_text_ok(e.x ->> 'nume', 60)
                 OR public.fn_executie_plan_canonic(e.x ->> 'nume') = 'nealocati'
                 OR NOT public.fn_executie_plan_sarcina_ok(e.x -> 'sarcina')) THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_ECHIPA_INVALIDA',
      'O echipă nouă nu are forma așteptată: id nou, nume de 1–60 de caractere (nu „Nealocați”), sarcină null sau {tip, valoare} de cel mult 200 de caractere.');
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_d -> 'echipeDizolvate') e(x)
              WHERE public.fn_executie_plan_chei(e.x) IS DISTINCT FROM ARRAY['id', 'nume']
                 OR jsonb_typeof(e.x -> 'id') IS DISTINCT FROM 'string' OR (e.x ->> 'id') !~ c_id OR jsonb_typeof(e.x -> 'nume') IS DISTINCT FROM 'string')
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_d -> 'redenumite') e(x)
              WHERE public.fn_executie_plan_chei(e.x) IS DISTINCT FROM ARRAY['de', 'id', 'la']
                 OR jsonb_typeof(e.x -> 'id') IS DISTINCT FROM 'string' OR (e.x ->> 'id') !~ c_id OR jsonb_typeof(e.x -> 'de') IS DISTINCT FROM 'string'
                 OR jsonb_typeof(e.x -> 'la') IS DISTINCT FROM 'string' OR NOT public.fn_executie_plan_text_ok(e.x ->> 'la', 60)
                 OR public.fn_executie_plan_canonic(e.x ->> 'la') = 'nealocati')
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_d -> 'sarcini') e(x)
              WHERE public.fn_executie_plan_chei(e.x) IS DISTINCT FROM ARRAY['de', 'id', 'la']
                 OR jsonb_typeof(e.x -> 'id') IS DISTINCT FROM 'string' OR (e.x ->> 'id') !~ c_id
                 OR NOT public.fn_executie_plan_sarcina_ok(e.x -> 'de') OR NOT public.fn_executie_plan_sarcina_ok(e.x -> 'la'))
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_d -> 'complete') e(x)
              WHERE public.fn_executie_plan_chei(e.x) IS DISTINCT FROM ARRAY['de', 'id', 'la']
                 OR jsonb_typeof(e.x -> 'id') IS DISTINCT FROM 'string' OR (e.x ->> 'id') !~ c_id
                 OR jsonb_typeof(e.x -> 'de') IS DISTINCT FROM 'boolean' OR jsonb_typeof(e.x -> 'la') IS DISTINCT FROM 'boolean') THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_ECHIPA_INVALIDA',
      'O schimbare de echipă (dizolvare, redenumire, sarcină, bifa „completă”) nu are forma așteptată.');
  END IF;
  -- fiecare echipa cel mult o data in fiecare lista
  IF (SELECT count(*) - count(DISTINCT e.x ->> 'id') FROM jsonb_array_elements(v_d -> 'echipeNoi') e(x)) > 0
     OR (SELECT count(*) - count(DISTINCT e.x ->> 'id') FROM jsonb_array_elements(v_d -> 'echipeDizolvate') e(x)) > 0
     OR (SELECT count(*) - count(DISTINCT e.x ->> 'id') FROM jsonb_array_elements(v_d -> 'redenumite') e(x)) > 0
     OR (SELECT count(*) - count(DISTINCT e.x ->> 'id') FROM jsonb_array_elements(v_d -> 'sarcini') e(x)) > 0
     OR (SELECT count(*) - count(DISTINCT e.x ->> 'id') FROM jsonb_array_elements(v_d -> 'complete') e(x)) > 0 THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_ECHIPA_DUBLA', 'Aceeași echipă apare de două ori în aceeași listă de diferențe.');
  END IF;
  -- mutarile: {cheie, zi, de, la, deBaza, laBaza, exceptie}; cel mult 2.100 pe cerere
  v_n := jsonb_array_length(v_d -> 'mutari');
  IF v_n > 2100 THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_PREA_MULTE_MUTARI',
      format('Cererea are %s mutări; o salvare poate avea cel mult 2.100.', v_n), jsonb_build_object('mutari', v_n));
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_d -> 'mutari') m(x)
              WHERE public.fn_executie_plan_chei(m.x) IS DISTINCT FROM ARRAY['cheie', 'de', 'deBaza', 'exceptie', 'la', 'laBaza', 'zi']
                 OR jsonb_typeof(m.x -> 'cheie') IS DISTINCT FROM 'string' OR (m.x ->> 'cheie') !~ '^[oum]:[1-9][0-9]{0,9}$'
                 OR public.fn_executie_plan_data(m.x -> 'zi') IS NULL
                 OR public.fn_executie_plan_data(m.x -> 'zi') NOT BETWEEN v_luni AND v_luni + 6
                 OR jsonb_typeof(m.x -> 'exceptie') IS DISTINCT FROM 'boolean'
                 OR EXISTS (SELECT 1 FROM (VALUES (m.x -> 'de'), (m.x -> 'la'), (m.x -> 'deBaza'), (m.x -> 'laBaza')) v(t)
                             WHERE NOT (jsonb_typeof(v.t) = 'null' OR (jsonb_typeof(v.t) = 'string' AND (v.t #>> '{}') ~ c_id)))) THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_MUTARE_INVALIDA',
      'O mutare nu are forma așteptată (resursa o:/u:/m:<id>, ziua din săptămâna aleasă, echipele de / la / deBaza / laBaza, exceptie).');
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_d -> 'mutari') m(x)
              WHERE split_part(m.x ->> 'cheie', ':', 2)::bigint > 2147483647) THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_MUTARE_INVALIDA', 'O mutare are un id de resursă în afara domeniului.');
  END IF;
  -- exceptie = (la != laBaza), redundant, ca verificare (aplicaDiferente: „exceptie contradictorie”)
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_d -> 'mutari') m(x)
              WHERE (m.x ->> 'exceptie')::boolean IS DISTINCT FROM ((m.x -> 'la') <> (m.x -> 'laBaza'))) THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_EXCEPTIE_CONTRADICTORIE',
      'O mutare are „exceptie” care nu se potrivește cu echipele ei (exceptie = echipa zilei diferită de echipa de bază).');
  END IF;
  -- o resursa o singura data pe zi (u:<id> si m:<id> sunt acelasi utilaj)
  SELECT jsonb_agg(jsonb_build_object('resursa', q.r, 'zi', q.zi) ORDER BY q.zi, q.r) INTO v_dub
    FROM (SELECT CASE WHEN m.x ->> 'cheie' LIKE 'o:%' THEN 'o:' ELSE 'a:' END || split_part(m.x ->> 'cheie', ':', 2) AS r, m.x ->> 'zi' AS zi
            FROM jsonb_array_elements(v_d -> 'mutari') m(x) GROUP BY 1, 2 HAVING count(*) > 1) q;
  IF v_dub IS NOT NULL THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_MUTARE_DUBLA', 'Aceeași resursă are două mutări pentru aceeași zi.', jsonb_build_object('dubluri', v_dub));
  END IF;
  -- bifa cu de = la: doar rebifarea dupa schimbare ({true, true} pe o echipa SCHIMBATA in aceeasi diferenta = redenumita, cu sarcina schimbata
  -- sau cu o mutare de <> la care pleaca / intra in ea; echipeSchimbate() din echipePlanLogica.js)
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_d -> 'complete') e(x)
              WHERE (e.x -> 'de') = (e.x -> 'la')
                AND NOT ((e.x ->> 'de')::boolean
                         AND EXISTS (SELECT 1 FROM (SELECT r.x ->> 'id' FROM jsonb_array_elements(v_d -> 'redenumite') r(x)
                                                    UNION ALL SELECT r.x ->> 'id' FROM jsonb_array_elements(v_d -> 'sarcini') r(x)
                                                    UNION ALL SELECT m.x ->> 'de' FROM jsonb_array_elements(v_d -> 'mutari') m(x) WHERE (m.x -> 'de') <> (m.x -> 'la')
                                                    UNION ALL SELECT m.x ->> 'la' FROM jsonb_array_elements(v_d -> 'mutari') m(x) WHERE (m.x -> 'de') <> (m.x -> 'la')) s(id)
                                      WHERE s.id = e.x ->> 'id'))) THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_ECHIPA_INVALIDA',
      'O bifă „echipă completă” fără schimbare (de = la) e permisă doar ca rebifare a unei echipe schimbate în aceeași salvare.');
  END IF;
END $fn$;

-- saptamana-sursa a preluarii (o singura definitie, L19): ultima saptamana SALVATA a proiectului dinaintea lui p_luni (oricat de departe:
-- weekend, sarbatori, luni fara plan); NULL = proiectul nu are niciuna. Ziua preluata = duminica ei, din componenta de baza.
CREATE FUNCTION public.fn_executie_plan_sursa(p_proiect bigint, p_luni date) RETURNS bigint
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$
  SELECT s.id FROM public.executie_plan_saptamani s WHERE s.proiect_id = p_proiect AND s.luni < p_luni ORDER BY s.luni DESC LIMIT 1
$fn$;

-- Membrii EFECTIVI ai saptamanii p_luni (ce arata ecranul fiecarui proiect, o singura definitie): saptamana salvata = randurile ei;
-- altfel = preluarea din duminica sursei (componenta de baza, aceeasi echipa in toate cele 7 zile, `preluat` = true; echipa_id = id-ul
-- echipei SURSEI). p_altele = false: doar proiectul p_proiect, toate resursele; true: celelalte proiecte, doar resursele din p_emp / p_act.
CREATE FUNCTION public.fn_executie_plan_membri(p_luni date, p_proiect bigint, p_altele boolean, p_emp integer[], p_act integer[])
RETURNS TABLE (proiect_id bigint, saptamana_id bigint, data date, employee_id integer, active_id integer, echipa_id bigint,
               echipa_baza_id bigint, ordine integer, preluat boolean)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$
  WITH pr AS (SELECT DISTINCT s.proiect_id AS pid FROM public.executie_plan_saptamani s
               WHERE s.luni <= p_luni AND (CASE WHEN p_altele THEN s.proiect_id <> p_proiect ELSE s.proiect_id = p_proiect END)),
  w AS (SELECT s.id AS sid, s.luni AS sl FROM pr
          JOIN public.executie_plan_saptamani s
            ON s.id = coalesce((SELECT o.id FROM public.executie_plan_saptamani o WHERE o.proiect_id = pr.pid AND o.luni = p_luni),
                               public.fn_executie_plan_sursa(pr.pid, p_luni)))
  SELECT a.proiect_id, a.saptamana_id, a.data, a.employee_id, a.active_id, a.echipa_id, a.echipa_baza_id, a.ordine, false
    FROM w JOIN public.executie_plan_alocari a ON a.saptamana_id = w.sid
   WHERE w.sl = p_luni
     AND (NOT p_altele OR a.employee_id = ANY (coalesce(p_emp, '{}'::integer[])) OR a.active_id = ANY (coalesce(p_act, '{}'::integer[])))
  UNION ALL
  SELECT a.proiect_id, a.saptamana_id, p_luni + g.k, a.employee_id, a.active_id, a.echipa_baza_id, a.echipa_baza_id, a.ordine, true
    FROM w JOIN public.executie_plan_alocari a ON a.saptamana_id = w.sid AND a.data = w.sl + 6 AND a.echipa_baza_id IS NOT NULL
   CROSS JOIN generate_series(0, 6) g(k)
   WHERE w.sl < p_luni
     AND (NOT p_altele OR a.employee_id = ANY (coalesce(p_emp, '{}'::integer[])) OR a.active_id = ANY (coalesce(p_act, '{}'::integer[])))
$fn$;

-- starea saptamanii pentru ecran (o singura definitie, L19): saptamana salvata sau preluata (`sursa` = {zi, versiune} de trimis inapoi la
-- prima salvare; `preluat_din` = ziua din care a pornit). Echipele preluate au id-urile sursei, fara bifa si fara sarcini fixate.
CREATE FUNCTION public.fn_executie_plan_stare(p_proiect bigint, p_luni date) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$
  WITH own AS (SELECT s.id, s.versiune, s.modificat_la, s.preluat_din FROM public.executie_plan_saptamani s
                WHERE s.proiect_id = p_proiect AND s.luni = p_luni),
  src AS (SELECT s.id, s.luni, s.versiune FROM public.executie_plan_saptamani s
           WHERE NOT EXISTS (SELECT 1 FROM own) AND s.id = public.fn_executie_plan_sursa(p_proiect, p_luni)),
  ech AS (SELECT e.*, EXISTS (SELECT 1 FROM own) AS proprie FROM public.executie_plan_echipe e
           WHERE e.saptamana_id = coalesce((SELECT own.id FROM own), (SELECT src.id FROM src)))
  SELECT jsonb_build_object(
    'proiect_id', p_proiect, 'luni', p_luni,
    'saptamana_id', (SELECT own.id FROM own), 'versiune', coalesce((SELECT own.versiune FROM own), 0),
    'modificat_la', (SELECT own.modificat_la FROM own),
    'preluat_din', coalesce((SELECT own.preluat_din FROM own), (SELECT src.luni + 6 FROM src)),
    'sursa', (SELECT jsonb_build_object('zi', src.luni + 6, 'versiune', src.versiune) FROM src),
    'echipe', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', e.id, 'nume', e.denumire,
        'sarcina', CASE WHEN e.sarcina_tip IS NOT NULL THEN jsonb_build_object('tip', e.sarcina_tip, 'valoare', e.sarcina_valoare) END,
        'ordine', e.ordine,
        'prima_zi', CASE WHEN e.proprie THEN e.prima_zi ELSE p_luni END,
        'completa', e.proprie AND e.completa,
        'completa_de', CASE WHEN e.proprie THEN e.completa_de END,
        'completa_de_nume', CASE WHEN e.proprie AND e.completa THEN (SELECT pf.name FROM public.profiles pf WHERE pf.id = e.completa_de) END,
        'completa_la', CASE WHEN e.proprie THEN e.completa_la END,
        'zile', CASE WHEN e.proprie THEN coalesce((SELECT jsonb_agg(jsonb_build_object('data', z.data, 'sarcina',
                    CASE WHEN z.sarcina_tip IS NOT NULL THEN jsonb_build_object('tip', z.sarcina_tip, 'valoare', z.sarcina_valoare) END) ORDER BY z.data)
                  FROM public.executie_plan_echipe_zile z WHERE z.echipa_id = e.id), '[]'::jsonb) ELSE '[]'::jsonb END)
      ORDER BY e.ordine, e.id) FROM ech e), '[]'::jsonb),
    'alocari', coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('data', m.data, 'employee_id', m.employee_id, 'active_id', m.active_id,
                                                                               'ordine', m.ordine))
                                          || jsonb_build_object('echipa_id', m.echipa_id, 'echipa_baza_id', m.echipa_baza_id)
                                          ORDER BY m.data, m.ordine, m.employee_id NULLS LAST, m.active_id)
                           FROM public.fn_executie_plan_membri(p_luni, p_proiect, false, NULL, NULL) m), '[]'::jsonb))
$fn$;

-- Disponibilitatea resurselor in saptamana (o singura definitie, L19): DOAR semnale cu verdict + perioada (de_la / pana_la = intervalul in
-- care se aplica problema; NULL = deschis / necunoscut). Fara tipul sau motivul concediului, fara date medicale, CNP, salarii, documente,
-- numere de autorizatii sau URL-uri. Semnalele (avertismente, nu blocari - decizia 2 = A):
--   persoana: alt_proiect (pe zi, din planul EFECTIV al celorlalte proiecte, salvat sau preluat; proiectele doar daca apelantul le poate citi,
--             altfel si_altele = true), concediu (cerere aprobata), concediu_cerut (depusa / aprobata_mp, inca neaprobata de HR - decizia 4 = A),
--             angajare (inactiv / inainte de angajare / dupa incetare), autorizatie (o autorizatie neinlocuita expira inainte de sfarsitul
--             saptamanii; expirate de peste 365 de zile nu se mai semnaleaza - decizia 3 = A)
--   utilaj:   alt_proiect, utilaj_stare (nu e Functional / vandut / deep sleep; stare necunoscuta = nivel necunoscut), comodat (se termina),
--             service (fisa in lucru sau programata in saptamana; durata necunoscuta: pana_la NULL), itp (expira / a expirat; fara niciun
--             document ITP = nivel necunoscut, NU „valabil”)
-- Citirea esuata a unei surse = eroare (tot RPC-ul), nu „disponibil” (L18).
CREATE FUNCTION public.fn_executie_plan_disponibilitate(p_proiect bigint, p_luni date, p_emp integer[], p_act integer[]) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$
  WITH sf AS (SELECT p_luni AS d0, p_luni + 6 AS d6),
  emp AS (SELECT DISTINCT x AS id FROM unnest(coalesce(p_emp, '{}'::integer[])) x WHERE x IS NOT NULL),
  act AS (SELECT DISTINCT x AS id FROM unnest(coalesce(p_act, '{}'::integer[])) x WHERE x IS NOT NULL),
  alt AS (SELECT CASE WHEN m.employee_id IS NOT NULL THEN 'persoana' ELSE 'utilaj' END AS resursa,
                 coalesce(m.employee_id, m.active_id) AS rid, m.data, m.proiect_id
            FROM public.fn_executie_plan_membri(p_luni, p_proiect, true, p_emp, p_act) m
           WHERE m.echipa_id IS NOT NULL),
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

-- Sursa listelor ecranului (o singura definitie, L19), pe santierul proiectului (executie_proiecte.site_id), DOAR citire:
--   pontaj: regula din instruiriZilnice/instruiriApi.js (norma goala = prezent; un cod de absenta = absent, codul NU se intoarce; acelasi
--     om si prezent si absent in aceeasi zi = prezent). Pentru fiecare zi a saptamanii: `referinte[zi]` = ULTIMA zi ANTERIOARA cu oameni
--     prezenti (in cele 45 de zile dinainte; zilele cu doar absente se sar); `zile[d]` = {prezenti: in ordinea pontarii (created_at, apoi id),
--     absenti} pentru zilele saptamanii cu pontaj si pentru zilele de referinta. „Nepontat” = nici prezent, nici absent (il deduce ecranul).
--     Salvarea NU refuza oameni nepontati: verdictul e doar avertisment.
--   alimentari: pe utilaj, ultima alimentare PE ACEST SANTIER (pana duminica) si `alt_santier` = alimentat mai recent pe alt santier sau fara
--     santier (in ultimele 60 de zile pana duminica); zilele cu alimentari pe santier (ultimele 10). Fara litri, preturi, carduri, soferi.
--   Proiect fara santier: {stare: 'fara_santier'} la ambele.
CREATE FUNCTION public.fn_executie_plan_liste(p_proiect bigint, p_luni date, p_act integer[]) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$
  WITH pr AS (SELECT p.site_id AS s FROM public.executie_proiecte p WHERE p.id = p_proiect),
  zile AS (SELECT p_luni + g.k AS d FROM generate_series(0, 6) g(k)),
  pz AS (SELECT r.id, r.employee_id, r.date AS d, r.created_at, (r.norma IS NOT NULL AND btrim(r.norma) <> '') AS absent
           FROM public.pontaj_records r JOIN pr ON r.site_id = pr.s
          WHERE r.date BETWEEN p_luni - 45 AND p_luni + 6 AND r.employee_id IS NOT NULL),
  cu AS (SELECT DISTINCT pz.d FROM pz WHERE NOT pz.absent),
  ref AS (SELECT zile.d, (SELECT max(cu.d) FROM cu WHERE cu.d < zile.d AND cu.d >= zile.d - 45) AS r FROM zile),
  ceru AS (SELECT ref.d FROM ref UNION SELECT ref.r FROM ref WHERE ref.r IS NOT NULL),
  om AS (SELECT pz.d, pz.employee_id, bool_or(NOT pz.absent) AS prezent,
                min(pz.created_at) FILTER (WHERE NOT pz.absent) AS t, min(pz.id) FILTER (WHERE NOT pz.absent) AS i
           FROM pz WHERE pz.d IN (SELECT ceru.d FROM ceru) GROUP BY pz.d, pz.employee_id),
  loc AS (SELECT a.active_id, max(a.data_alimentare) AS u FROM public.logistica_alimentari a JOIN pr ON a.site_id = pr.s
           WHERE a.data_alimentare <= p_luni + 6 AND a.active_id IS NOT NULL GROUP BY a.active_id),
  ac AS (SELECT loc.active_id AS id FROM loc UNION SELECT x FROM unnest(coalesce(p_act, '{}'::integer[])) x WHERE x IS NOT NULL),
  alt AS (SELECT a.active_id, max(a.data_alimentare) AS u FROM public.logistica_alimentari a, pr
           WHERE a.site_id IS DISTINCT FROM pr.s AND a.data_alimentare BETWEEN p_luni + 6 - 60 AND p_luni + 6
             AND a.active_id IN (SELECT ac.id FROM ac) GROUP BY a.active_id),
  zal AS (SELECT DISTINCT a.data_alimentare AS d FROM public.logistica_alimentari a JOIN pr ON a.site_id = pr.s
           WHERE a.data_alimentare <= p_luni + 6 ORDER BY 1 DESC LIMIT 10)
  SELECT CASE WHEN (SELECT pr.s FROM pr) IS NULL
    THEN jsonb_build_object('pontaj', jsonb_build_object('stare', 'fara_santier'), 'alimentari', jsonb_build_object('stare', 'fara_santier'))
    ELSE jsonb_build_object(
      'pontaj', jsonb_build_object('stare', 'ok', 'fereastra_zile', 45,
        'referinte', (SELECT jsonb_object_agg(ref.d, ref.r) FROM ref),
        'ultima_zi_cu_prezenti', (SELECT max(cu.d) FROM cu),
        'zile', coalesce((SELECT jsonb_object_agg(z.d, jsonb_build_object(
            'prezenti', coalesce((SELECT jsonb_agg(om.employee_id ORDER BY om.t NULLS LAST, om.i) FROM om WHERE om.d = z.d AND om.prezent), '[]'::jsonb),
            'absenti', coalesce((SELECT jsonb_agg(om.employee_id ORDER BY om.employee_id) FROM om WHERE om.d = z.d AND NOT om.prezent), '[]'::jsonb)))
          FROM (SELECT DISTINCT om.d FROM om) z), '{}'::jsonb)),
      'alimentari', jsonb_build_object('stare', 'ok', 'fereastra_alt_santier_zile', 60,
        'zile_cu_alimentari', coalesce((SELECT jsonb_agg(zal.d ORDER BY zal.d DESC) FROM zal), '[]'::jsonb),
        'active', coalesce((SELECT jsonb_agg(jsonb_build_object('active_id', ac.id, 'ultima_aici', loc.u,
                                                                'alt_santier', coalesce(alt.u > coalesce(loc.u, '-infinity'::date), false))
                                             ORDER BY loc.u DESC NULLS LAST, ac.id DESC)
                              FROM ac LEFT JOIN loc ON loc.active_id = ac.id LEFT JOIN alt ON alt.active_id = ac.id), '[]'::jsonb)))
  END
$fn$;

-- raspunsul comun (L19): azi + dreptul de scriere + starea + disponibilitatea resurselor din plan (+ candidatii) + listele
CREATE FUNCTION public.fn_executie_plan_raspuns(p_proiect bigint, p_luni date, p_emp integer[], p_act integer[]) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $fn$
  WITH st AS (SELECT public.fn_executie_plan_stare(p_proiect, p_luni) AS s),
  emp AS (SELECT ARRAY(SELECT DISTINCT q.x FROM (SELECT (a.v ->> 'employee_id')::integer AS x FROM st, jsonb_array_elements(st.s -> 'alocari') a(v)
                                                 UNION SELECT unnest(coalesce(p_emp, '{}'::integer[]))) q WHERE q.x IS NOT NULL ORDER BY q.x) AS ids),
  act AS (SELECT ARRAY(SELECT DISTINCT q.x FROM (SELECT (a.v ->> 'active_id')::integer AS x FROM st, jsonb_array_elements(st.s -> 'alocari') a(v)
                                                 UNION SELECT unnest(coalesce(p_act, '{}'::integer[]))) q WHERE q.x IS NOT NULL ORDER BY q.x) AS ids)
  SELECT jsonb_build_object(
    'azi', public.fn_executie_plan_azi(),
    'poate_scrie', coalesce(public.fn_executie_nod_drept(p_proiect, true), false),
    'stare', st.s,
    'disponibilitate', public.fn_executie_plan_disponibilitate(p_proiect, p_luni, emp.ids, act.ids))
    || public.fn_executie_plan_liste(p_proiect, p_luni, act.ids)
    FROM st, emp, act
$fn$;

-- NUCLEUL scrierii: diferenta validata (forma lui diferente()) peste planul citit, atomic = aplicaDiferente() din echipePlanLogica.js:
-- aceleasi refuzuri (echipa dizolvata / redenumita / cu sarcina care nu porneste din plan, echipa noua cu id existent, mutare care nu
-- porneste din plan (de / deBaza), echipa-tinta necunoscuta, exceptie contradictorie, echipa dizolvata care mai are resurse = mutari lipsa),
-- plus regulile serverului: zilele trecute, numele unice, cel mult 40 de echipe, resursele care exista.
-- p_amprenta = sha256 al cererii, legata de cheie (L04). Ordinea lock-urilor: antetul migrarii.
CREATE FUNCTION public.fn_executie_plan_aplica(p jsonb, p_amprenta text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_proiect bigint := (p ->> 'proiect_id')::bigint;
  v_luni date := (p ->> 'luni')::date;
  v_versiune bigint := (p ->> 'versiune')::bigint;
  v_cheie uuid := (p ->> 'cheie')::uuid;
  v_dif jsonb := p -> 'diferente';
  v_azi date := public.fn_executie_plan_azi();
  r_op public.executie_plan_operatii%ROWTYPE;
  r_s public.executie_plan_saptamani%ROWTYPE;
  r record;
  v_src_id bigint; v_src_luni date; v_src_ver bigint; v_sursa jsonb;
  v_mat boolean := false; v_preluare jsonb; v_n_mat integer := 0;
  -- harta: id-ul echipei din planul CITIT (text) -> id-ul real; noi: id-ul nou al ecranului -> id-ul real; real = ambele
  v_harta jsonb := '{}'::jsonb; v_noi jsonb := '{}'::jsonb; v_real jsonb; v_invers jsonb;
  v_ramase text[]; v_fin text[]; v_diz bigint[]; v_m jsonb; v_ord jsonb; v_max integer; v_id bigint; v_rau jsonb;
  v_j_noi jsonb := '[]'::jsonb; v_j_diz jsonb; v_j_ren jsonb; v_j_sar jsonb; v_j_com jsonb; v_j_mut jsonb;
  v_fixate jsonb; v_sterse jsonb; v_n_mut integer;
  v_versiune_noua bigint; v_rezultat jsonb; v_op bigint;
BEGIN
  IF v_uid IS NULL THEN
    PERFORM public.fn_executie_plan_refuz('42501', 'PLAN_FARA_CONT', 'Nu ești autentificat.');
  END IF;
  -- 0. nivelul de izolare: alegerea sursei preluarii (pasul 4) trebuie sa vada ce s-a comis pana la obtinerea lacatului pe proiect, deci un
  --    snapshot nou pe instructiune = READ COMMITTED (implicitul Supabase / PostgREST). Sub REPEATABLE READ / SERIALIZABLE snapshot-ul e
  --    al primei instructiuni a tranzactiei: refuz inaintea oricarui lock sau scrieri.
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_IZOLARE',
      'Salvarea planului de echipe se face doar într-o tranzacție READ COMMITTED (implicitul aplicației); nimic nu s-a salvat.');
  END IF;
  BEGIN
    -- 1. L04 / L01: cheia cererii INTAI (doua apeluri cu aceeasi cheie se serializeaza; al doilea vede operatia primului)
    PERFORM pg_advisory_xact_lock(hashtextextended('executie_plan.cheie:' || v_uid::text || ':' || v_cheie::text, 0));
    SELECT * INTO r_op FROM public.executie_plan_operatii o WHERE o.autor_id = v_uid AND o.cheie = v_cheie;
    IF FOUND THEN
      IF r_op.amprenta IS DISTINCT FROM p_amprenta THEN
        PERFORM public.fn_executie_plan_refuz('PT409', 'PLAN_CHEIE_ALT_CONTINUT',
          'Cheia acestei cereri a fost deja folosită pentru o altă modificare. Reîncarcă planul și refă modificarea.');
      END IF;
      -- retrimitere dupa un raspuns pierdut: rezultatul anterior, INAINTEA verificarii versiunii (care intre timp a crescut)
      RETURN r_op.rezultat || jsonb_build_object('deja', true);
    END IF;
    -- 2. saptamana: nu una incheiata (zilele trecute raman neschimbate), nu mai departe de un an (decizia 7 = A)
    IF v_luni + 6 < v_azi THEN
      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_SAPTAMANA_TRECUTA',
        'Săptămâna aleasă s-a încheiat; planul ei rămâne doar de citit.', jsonb_build_object('azi', v_azi));
    END IF;
    IF v_luni > v_azi + 371 THEN
      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_PREA_DEPARTE', 'Planul se poate face cel mult cu un an înainte.');
    END IF;
    -- 3. antetul saptamanii: creat la prima salvare (versiunea 0 pana la sfarsitul acestei tranzactii), blocat; CAS pe versiune (L01).
    --    Prima salvare (antetul nu exista inca, comis) ia INTAI lacatul consultativ pe PROIECT, apoi antetul: primele salvari ale proiectului
    --    (singurele care adauga o saptamana salvata, deci singurele care schimba de unde se preia) se serializeaza, iar cine asteapta lacatul
    --    nu tine niciun antet. Un antet comis intre verificare si INSERT are versiunea >= 1 (nu e materializare): lacatul luat in plus nu
    --    strica ordinea (proiect -> antet). Salvarile saptamanilor deja salvate nu il iau (raman in paralel).
    IF NOT EXISTS (SELECT 1 FROM public.executie_plan_saptamani s WHERE s.proiect_id = v_proiect AND s.luni = v_luni) THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('executie_plan.proiect:' || v_proiect::text, 0));
    END IF;
    INSERT INTO public.executie_plan_saptamani (proiect_id, luni, creat_de, modificat_de) VALUES (v_proiect, v_luni, v_uid, v_uid)
      ON CONFLICT (proiect_id, luni) DO NOTHING;
    SELECT * INTO r_s FROM public.executie_plan_saptamani s WHERE s.proiect_id = v_proiect AND s.luni = v_luni FOR UPDATE;
    IF r_s.versiune IS DISTINCT FROM v_versiune THEN
      PERFORM public.fn_executie_plan_refuz('PT409', 'PLAN_VERSIUNE',
        'Planul acestei săptămâni a fost modificat între timp de altcineva. Reîncarcă planul și refă modificările (nimic nu s-a salvat).',
        jsonb_build_object('versiune_curenta', r_s.versiune, 'versiune_trimisa', v_versiune));
    END IF;
    v_mat := r_s.versiune = 0;
    -- 4. prima salvare = materializarea preluarii, din sursa VAZUTA de ecran (zi + versiune), blocata FOR SHARE (o saptamana anterioara).
    --    Lacatul pe proiect e deja tinut (pasul 3): alegerea sursei (instructiune noua, snapshot nou: READ COMMITTED, impus mai sus) vede
    --    orice saptamana comisa inainte, iar una noua nu se poate comite pana la COMMIT-ul acestei tranzactii.
    IF v_mat THEN
      SELECT s.id, s.luni, s.versiune INTO v_src_id, v_src_luni, v_src_ver
        FROM public.executie_plan_saptamani s WHERE s.id = public.fn_executie_plan_sursa(v_proiect, v_luni) FOR SHARE;
      v_sursa := CASE WHEN v_src_id IS NULL THEN 'null'::jsonb ELSE jsonb_build_object('zi', v_src_luni + 6, 'versiune', v_src_ver) END;
      IF (p -> 'sursa') IS DISTINCT FROM v_sursa THEN
        PERFORM public.fn_executie_plan_refuz('PT409', 'PLAN_VERSIUNE',
          'Planul din care se preia săptămâna s-a schimbat între timp. Reîncarcă planul și refă modificările (nimic nu s-a salvat).',
          jsonb_build_object('sursa_curenta', v_sursa, 'sursa_trimisa', p -> 'sursa'));
      END IF;
      IF v_src_id IS NOT NULL THEN
        -- echipele sursei, in ordinea lor (ordinea renumerotata 0..n-1); bifa NU se preia; prima zi = luni
        FOR r IN SELECT e.id, e.denumire, e.sarcina_tip, e.sarcina_valoare, (row_number() OVER (ORDER BY e.ordine, e.id) - 1)::integer AS ord
                   FROM public.executie_plan_echipe e WHERE e.saptamana_id = v_src_id ORDER BY e.ordine, e.id LOOP
          INSERT INTO public.executie_plan_echipe (saptamana_id, proiect_id, luni, denumire, ordine, sarcina_tip, sarcina_valoare, prima_zi, creat_de, modificat_de)
          VALUES (r_s.id, v_proiect, v_luni, r.denumire, r.ord, r.sarcina_tip, r.sarcina_valoare, v_luni, v_uid, v_uid) RETURNING id INTO v_id;
          v_harta := v_harta || jsonb_build_object(r.id::text, v_id);
        END LOOP;
        -- membrii: componenta de BAZA a duminicii sursei, aceeasi echipa in toate cele 7 zile (exceptiile nu se preiau)
        INSERT INTO public.executie_plan_alocari (proiect_id, saptamana_id, luni, data, employee_id, active_id, echipa_id, echipa_baza_id, ordine, creat_de)
        SELECT v_proiect, r_s.id, v_luni, v_luni + g.k, a.employee_id, a.active_id, (v_harta ->> a.echipa_baza_id::text)::bigint,
               (v_harta ->> a.echipa_baza_id::text)::bigint, a.ordine, v_uid
          FROM public.executie_plan_alocari a CROSS JOIN generate_series(0, 6) g(k)
         WHERE a.saptamana_id = v_src_id AND a.data = v_src_luni + 6 AND a.echipa_baza_id IS NOT NULL
         ORDER BY g.k, a.ordine, a.employee_id, a.active_id;
        GET DIAGNOSTICS v_n_mat = ROW_COUNT;
        UPDATE public.executie_plan_saptamani s SET preluat_din = v_src_luni + 6 WHERE s.id = r_s.id;
      END IF;
      v_preluare := jsonb_build_object('din', CASE WHEN v_src_id IS NOT NULL THEN v_src_luni + 6 END, 'versiune_sursa', v_src_ver,
                                       'saptamana_sursa', v_src_id, 'echipe', v_harta, 'alocari', v_n_mat);
    ELSE
      SELECT coalesce(jsonb_object_agg(e.id::text, e.id), '{}'::jsonb) INTO v_harta FROM public.executie_plan_echipe e WHERE e.saptamana_id = r_s.id;
    END IF;
    SELECT coalesce(jsonb_object_agg(h.value, h.key), '{}'::jsonb) INTO v_invers FROM jsonb_each_text(v_harta) h;

    -- 5. echipele: verificarile lui aplicaDiferente, pe planul citit (CAS-ul a trecut: o nepotrivire = diferenta nu porneste din plan)
    SELECT coalesce(array_agg(q.id), '{}'::text[]) INTO v_ramase FROM jsonb_to_recordset(v_dif -> 'echipeDizolvate') q(id text);
    IF EXISTS (SELECT 1 FROM unnest(v_ramase) d WHERE NOT v_harta ? d) THEN
      PERFORM public.fn_executie_plan_refuz('PT409', 'PLAN_DIFERENTA_INVALIDA',
        'O echipă dizolvată nu există în planul salvat. Reîncarcă planul și refă modificările (nimic nu s-a salvat).');
    END IF;
    v_diz := ARRAY(SELECT (v_harta ->> d)::bigint FROM unnest(v_ramase) d);
    IF EXISTS (SELECT 1 FROM jsonb_to_recordset(v_dif -> 'redenumite') q(id text, de text)
                LEFT JOIN public.executie_plan_echipe e ON e.id = (v_harta ->> q.id)::bigint
               WHERE e.id IS NULL OR q.id = ANY (v_ramase) OR e.denumire IS DISTINCT FROM q.de)
       OR EXISTS (SELECT 1 FROM jsonb_to_recordset(v_dif -> 'sarcini') q(id text, de jsonb)
                LEFT JOIN public.executie_plan_echipe e ON e.id = (v_harta ->> q.id)::bigint
               WHERE e.id IS NULL OR q.id = ANY (v_ramase)
                  OR coalesce(q.de, 'null'::jsonb) IS DISTINCT FROM coalesce(CASE WHEN e.sarcina_tip IS NOT NULL
                                                                           THEN jsonb_build_object('tip', e.sarcina_tip, 'valoare', e.sarcina_valoare) END, 'null'::jsonb)) THEN
      PERFORM public.fn_executie_plan_refuz('PT409', 'PLAN_DIFERENTA_INVALIDA',
        'O redenumire sau o sarcină nu pornește din planul salvat. Reîncarcă planul și refă modificările (nimic nu s-a salvat).');
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_to_recordset(v_dif -> 'echipeNoi') q(id text) WHERE v_harta ? q.id) THEN
      PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_ECHIPA_DUBLA', 'O echipă nouă are id-ul unei echipe existente.');
    END IF;
    -- echipele de dupa salvare (cheile ecranului): cele ramase + cele noi; cel mult 40; numele unice pe forma canonica (L16)
    v_fin := ARRAY(SELECT k FROM jsonb_object_keys(v_harta) k WHERE NOT k = ANY (v_ramase)
                   UNION ALL SELECT q.id FROM jsonb_to_recordset(v_dif -> 'echipeNoi') q(id text));
    IF cardinality(v_fin) > 40 THEN
      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_PREA_MULTE_ECHIPE', 'O săptămână poate avea cel mult 40 de echipe.');
    END IF;
    SELECT jsonb_agg(DISTINCT x.c) INTO v_rau FROM (
      SELECT public.fn_executie_plan_canonic(coalesce(q.la, e.denumire)) AS c
        FROM public.executie_plan_echipe e LEFT JOIN jsonb_to_recordset(v_dif -> 'redenumite') q(id text, la text) ON (v_harta ->> q.id)::bigint = e.id
       WHERE e.saptamana_id = r_s.id AND NOT e.id = ANY (v_diz)
      UNION ALL
      SELECT public.fn_executie_plan_canonic(q.nume) FROM jsonb_to_recordset(v_dif -> 'echipeNoi') q(nume text)) x
     GROUP BY x.c HAVING count(*) > 1;
    IF v_rau IS NOT NULL THEN
      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_NUME_DUBLU', 'Două echipe ar avea același nume în această săptămână.', jsonb_build_object('nume', v_rau));
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_to_recordset(v_dif -> 'complete') q(id text, de boolean)
                LEFT JOIN public.executie_plan_echipe e ON e.id = (v_harta ->> q.id)::bigint
               WHERE NOT q.id = ANY (v_fin) OR coalesce(e.completa, false) IS DISTINCT FROM q.de) THEN
      PERFORM public.fn_executie_plan_refuz('PT409', 'PLAN_DIFERENTA_INVALIDA',
        'Bifa „echipă completă” nu pornește din planul salvat. Reîncarcă planul și refă modificările (nimic nu s-a salvat).');
    END IF;

    -- 6. mutarile: forma normalizata (o = om, a = utilaj / masina), apoi verificarile pe planul citit
    SELECT coalesce(jsonb_agg(jsonb_build_object('n', m.n, 'tip', CASE WHEN m.x ->> 'cheie' LIKE 'o:%' THEN 'o' ELSE 'a' END,
                                                 'rid', split_part(m.x ->> 'cheie', ':', 2)::integer, 'zi', m.x -> 'zi',
                                                 'de', m.x -> 'de', 'la', m.x -> 'la', 'deb', m.x -> 'deBaza', 'lab', m.x -> 'laBaza') ORDER BY m.n), '[]'::jsonb)
      INTO v_m FROM jsonb_array_elements(v_dif -> 'mutari') WITH ORDINALITY m(x, n);
    IF EXISTS (SELECT 1 FROM jsonb_to_recordset(v_m) q(zi date) WHERE q.zi < v_azi) THEN
      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_ZI_TRECUTA',
        'Planul zilelor care au trecut nu se mai modifică. Schimbă doar ziua de azi și zilele care urmează.', jsonb_build_object('azi', v_azi));
    END IF;
    SELECT jsonb_agg(DISTINCT q.rid) INTO v_rau FROM jsonb_to_recordset(v_m) q(tip text, rid integer)
     WHERE q.tip = 'o' AND NOT EXISTS (SELECT 1 FROM public.employees x WHERE x.id = q.rid);
    IF v_rau IS NOT NULL THEN
      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_RESURSA_NECUNOSCUTA', 'O persoană din plan nu mai există în lista de angajați.',
        jsonb_build_object('employee_ids', v_rau));
    END IF;
    SELECT jsonb_agg(DISTINCT q.rid) INTO v_rau FROM jsonb_to_recordset(v_m) q(tip text, rid integer)
     WHERE q.tip = 'a' AND NOT EXISTS (SELECT 1 FROM public.logistica_active x WHERE x.id = q.rid);
    IF v_rau IS NOT NULL THEN
      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_RESURSA_NECUNOSCUTA', 'Un utilaj din plan nu mai există în lista Logisticii.',
        jsonb_build_object('active_ids', v_rau));
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_to_recordset(v_m) q(la text, lab text)
                WHERE (q.la IS NOT NULL AND NOT q.la = ANY (v_fin)) OR (q.lab IS NOT NULL AND NOT q.lab = ANY (v_fin))) THEN
      PERFORM public.fn_executie_plan_refuz('PT409', 'PLAN_DIFERENTA_INVALIDA',
        'O mutare trimite spre o echipă care nu există în plan. Reîncarcă planul și refă modificările (nimic nu s-a salvat).');
    END IF;
    -- de / deBaza = starea citita a randului (fara rand = Nealocati / Nealocati)
    SELECT jsonb_agg(jsonb_build_object('cheie', q.tip || ':' || q.rid, 'zi', q.zi) ORDER BY q.n) INTO v_rau
      FROM jsonb_to_recordset(v_m) q(n integer, tip text, rid integer, zi date, de text, deb text)
      LEFT JOIN public.executie_plan_alocari c ON c.saptamana_id = r_s.id AND c.data = q.zi
            AND ((q.tip = 'o' AND c.employee_id = q.rid) OR (q.tip = 'a' AND c.active_id = q.rid))
     WHERE q.de IS DISTINCT FROM (v_invers ->> c.echipa_id::text) OR q.deb IS DISTINCT FROM (v_invers ->> c.echipa_baza_id::text);
    IF v_rau IS NOT NULL THEN
      PERFORM public.fn_executie_plan_refuz('PT409', 'PLAN_DIFERENTA_INVALIDA',
        'O mutare nu pornește din planul salvat. Reîncarcă planul și refă modificările (nimic nu s-a salvat).', jsonb_build_object('mutari', v_rau));
    END IF;

    -- 7. SCRIERILE (operatii pe seturi). Unicitatea numelui se verifica la sfarsitul scrierilor (numele finale verificate mai sus): o echipa
    --    noua poate lua numele unei echipe redenumite / dizolvate in aceeasi salvare, iar o redenumire in cruce trece.
    SET CONSTRAINTS public.executie_plan_echipe_nume_uq DEFERRED;
    -- 7a. echipele noi, in ordinea din diferente, dupa cele existente; prima zi = luni sau azi
    SELECT coalesce(max(e.ordine), -1) INTO v_max FROM public.executie_plan_echipe e WHERE e.saptamana_id = r_s.id;
    FOR r IN SELECT q.n, q.x FROM jsonb_array_elements(v_dif -> 'echipeNoi') WITH ORDINALITY q(x, n) ORDER BY q.n LOOP
      INSERT INTO public.executie_plan_echipe (saptamana_id, proiect_id, luni, denumire, ordine, sarcina_tip, sarcina_valoare, prima_zi, creat_de, modificat_de)
      VALUES (r_s.id, v_proiect, v_luni, r.x ->> 'nume', v_max + r.n::integer, r.x #>> '{sarcina,tip}', r.x #>> '{sarcina,valoare}',
              greatest(v_luni, v_azi), v_uid, v_uid) RETURNING id INTO v_id;
      v_noi := v_noi || jsonb_build_object(r.x ->> 'id', v_id);
      v_j_noi := v_j_noi || jsonb_build_array(jsonb_build_object('id', v_id, 'ref', r.x ->> 'id', 'nume', r.x ->> 'nume', 'sarcina', r.x -> 'sarcina',
                                                                 'ordine', v_max + r.n::integer, 'prima_zi', greatest(v_luni, v_azi)));
    END LOOP;
    v_real := v_harta || v_noi;
    -- 7b. redenumirile
    WITH q AS (SELECT (v_harta ->> x.id)::bigint AS eid, x.de, x.la FROM jsonb_to_recordset(v_dif -> 'redenumite') x(id text, de text, la text)),
         upd AS (UPDATE public.executie_plan_echipe e SET denumire = q.la, modificat_de = v_uid, modificat_la = now()
                   FROM q WHERE e.id = q.eid AND e.saptamana_id = r_s.id RETURNING e.id, q.de, q.la)
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', upd.id, 'de', upd.de, 'la', upd.la) ORDER BY upd.id), '[]'::jsonb) INTO v_j_ren FROM upd;
    -- 7c. sarcinile: intai se fixeaza sarcina zilelor TRECUTE ale echipei (de la prima ei zi, fara sarcina fixata deja) = trecutul ramane
    --     cum era (decizia 8 = A), apoi sarcina saptamanii
    WITH q AS (SELECT (v_harta ->> x.id)::bigint AS eid FROM jsonb_to_recordset(v_dif -> 'sarcini') x(id text)),
         ins AS (INSERT INTO public.executie_plan_echipe_zile (echipa_id, data, saptamana_id, proiect_id, luni, sarcina_tip, sarcina_valoare, creat_de)
                 SELECT e.id, v_luni + g.k, r_s.id, v_proiect, v_luni, e.sarcina_tip, e.sarcina_valoare, v_uid
                   FROM q JOIN public.executie_plan_echipe e ON e.id = q.eid CROSS JOIN generate_series(0, 6) g(k)
                  WHERE v_luni + g.k < v_azi AND v_luni + g.k >= e.prima_zi
                    AND NOT EXISTS (SELECT 1 FROM public.executie_plan_echipe_zile z WHERE z.echipa_id = e.id AND z.data = v_luni + g.k)
                  ORDER BY e.id, g.k
                 RETURNING echipa_id, data, sarcina_tip, sarcina_valoare)
    SELECT coalesce(jsonb_agg(jsonb_build_object('echipa_id', ins.echipa_id, 'data', ins.data, 'sarcina',
                      CASE WHEN ins.sarcina_tip IS NOT NULL THEN jsonb_build_object('tip', ins.sarcina_tip, 'valoare', ins.sarcina_valoare) END)
                    ORDER BY ins.echipa_id, ins.data), '[]'::jsonb) INTO v_fixate FROM ins;
    WITH q AS (SELECT (v_harta ->> x.id)::bigint AS eid, x.de, x.la FROM jsonb_to_recordset(v_dif -> 'sarcini') x(id text, de jsonb, la jsonb)),
         upd AS (UPDATE public.executie_plan_echipe e
                    SET sarcina_tip = CASE WHEN jsonb_typeof(q.la) = 'object' THEN q.la ->> 'tip' END,
                        sarcina_valoare = CASE WHEN jsonb_typeof(q.la) = 'object' THEN q.la ->> 'valoare' END,
                        modificat_de = v_uid, modificat_la = now()
                   FROM q WHERE e.id = q.eid AND e.saptamana_id = r_s.id RETURNING e.id, q.de, q.la)
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', upd.id, 'de', upd.de, 'la', upd.la) ORDER BY upd.id), '[]'::jsonb) INTO v_j_sar FROM upd;
    -- 7d. mutarile care schimba ceva: randul vechi scos, cel nou pus (ambele NULL = fara rand); ordinea resursei = cea pe care o are deja in
    --     saptamana, altfel dupa ultimele, in ordinea primei aparitii in mutari
    SELECT coalesce(jsonb_object_agg(z.k, z.o), '{}'::jsonb) INTO v_ord FROM (
      SELECT r2.k, coalesce(ex.o, (SELECT coalesce(max(c.ordine), -1) FROM public.executie_plan_alocari c WHERE c.saptamana_id = r_s.id)
                                  + (row_number() OVER (PARTITION BY ex.o IS NULL ORDER BY r2.prima))::integer) AS o
        FROM (SELECT q.tip || ':' || q.rid AS k, min(q.n) AS prima FROM jsonb_to_recordset(v_m) q(n integer, tip text, rid integer) GROUP BY 1) r2
        LEFT JOIN (SELECT CASE WHEN c.employee_id IS NOT NULL THEN 'o:' || c.employee_id ELSE 'a:' || c.active_id END AS k, min(c.ordine) AS o
                     FROM public.executie_plan_alocari c WHERE c.saptamana_id = r_s.id GROUP BY 1) ex ON ex.k = r2.k) z;
    WITH q AS (SELECT x.* FROM jsonb_to_recordset(v_m) x(n integer, tip text, rid integer, zi date, de text, la text, deb text, lab text)
                WHERE (x.de, x.deb) IS DISTINCT FROM (x.la, x.lab)),
         del AS (DELETE FROM public.executie_plan_alocari c USING q
                  WHERE c.saptamana_id = r_s.id AND c.data = q.zi
                    AND ((q.tip = 'o' AND c.employee_id = q.rid) OR (q.tip = 'a' AND c.active_id = q.rid))
                 RETURNING c.id)
    SELECT count(*) INTO v_n_mut FROM del;
    INSERT INTO public.executie_plan_alocari (proiect_id, saptamana_id, luni, data, employee_id, active_id, echipa_id, echipa_baza_id, ordine, creat_de)
    SELECT v_proiect, r_s.id, v_luni, q.zi, CASE WHEN q.tip = 'o' THEN q.rid END, CASE WHEN q.tip = 'a' THEN q.rid END,
           (v_real ->> q.la)::bigint, (v_real ->> q.lab)::bigint, (v_ord ->> (q.tip || ':' || q.rid))::integer, v_uid
      FROM jsonb_to_recordset(v_m) q(n integer, tip text, rid integer, zi date, de text, la text, deb text, lab text)
     WHERE (q.de, q.deb) IS DISTINCT FROM (q.la, q.lab) AND (q.la IS NOT NULL OR q.lab IS NOT NULL)
     ORDER BY q.zi, q.tip, q.rid;
    SELECT coalesce(jsonb_agg(jsonb_build_object('resursa', q.tip || ':' || q.rid, 'zi', q.zi,
                                                 'de', (v_harta ->> q.de)::bigint, 'la', (v_real ->> q.la)::bigint,
                                                 'deBaza', (v_harta ->> q.deb)::bigint, 'laBaza', (v_real ->> q.lab)::bigint) ORDER BY q.n), '[]'::jsonb),
           count(*)::integer
      INTO v_j_mut, v_n_mut
      FROM jsonb_to_recordset(v_m) q(n integer, tip text, rid integer, zi date, de text, la text, deb text, lab text)
     WHERE (q.de, q.deb) IS DISTINCT FROM (q.la, q.lab);
    -- 7e. dizolvarea: echipa nu mai are pe nimeni (vazut sau baza) dupa mutari, altfel refuz (aplicaDiferente: „mutari lipsa”)
    SELECT jsonb_agg(jsonb_build_object('echipa_id', c.echipa_baza_id, 'zi', c.data) ORDER BY c.data, c.id) INTO v_rau
      FROM public.executie_plan_alocari c WHERE c.saptamana_id = r_s.id AND (c.echipa_id = ANY (v_diz) OR c.echipa_baza_id = ANY (v_diz));
    IF v_rau IS NOT NULL THEN
      PERFORM public.fn_executie_plan_refuz('PT422', 'PLAN_DIZOLVARE_INCOMPLETA',
        'O echipă dizolvată mai are oameni sau utilaje în plan (inclusiv în zilele trecute). Mută-i întâi sau păstrează echipa (nimic nu s-a salvat).',
        jsonb_build_object('ramase', jsonb_array_length(v_rau)));
    END IF;
    WITH del AS (DELETE FROM public.executie_plan_echipe_zile z WHERE z.echipa_id = ANY (v_diz) RETURNING z.echipa_id, z.data, z.sarcina_tip, z.sarcina_valoare)
    SELECT coalesce(jsonb_agg(jsonb_build_object('echipa_id', del.echipa_id, 'data', del.data, 'sarcina',
                      CASE WHEN del.sarcina_tip IS NOT NULL THEN jsonb_build_object('tip', del.sarcina_tip, 'valoare', del.sarcina_valoare) END)
                    ORDER BY del.echipa_id, del.data), '[]'::jsonb) INTO v_sterse FROM del;
    WITH del AS (DELETE FROM public.executie_plan_echipe e WHERE e.saptamana_id = r_s.id AND e.id = ANY (v_diz)
                 RETURNING e.id, e.denumire, e.sarcina_tip, e.sarcina_valoare, e.ordine, e.prima_zi, e.completa)
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', del.id, 'nume', del.denumire, 'sarcina',
                      CASE WHEN del.sarcina_tip IS NOT NULL THEN jsonb_build_object('tip', del.sarcina_tip, 'valoare', del.sarcina_valoare) END,
                      'ordine', del.ordine, 'prima_zi', del.prima_zi, 'completa', del.completa) ORDER BY del.id), '[]'::jsonb)
      INTO v_j_diz FROM del;
    -- 7f. bifa „completa” (contractul din echipePlanLogica.js, decizia owner-ului 30.12.2026): echipa SCHIMBATA in diferenta (redenumita, cu
    --     sarcina schimbata sau cu o mutare de <> la care pleaca / intra in ea = echipeSchimbate()) pierde bifa; apoi intrarile explicite din
    --     `complete` (la = starea de salvat; {true, true} = rebifata dupa schimbare). Cine / cand = serverul (auth.uid(), now()), doar la o
    --     intrare explicita care bifeaza; bifa pastrata ramane cu cine / cand-ul ei.
    WITH sch AS (SELECT x.id FROM jsonb_to_recordset(v_dif -> 'redenumite') x(id text)
                 UNION SELECT x.id FROM jsonb_to_recordset(v_dif -> 'sarcini') x(id text)
                 UNION SELECT q.de FROM jsonb_to_recordset(v_m) q(de text, la text) WHERE q.de IS DISTINCT FROM q.la AND q.de IS NOT NULL
                 UNION SELECT q.la FROM jsonb_to_recordset(v_m) q(de text, la text) WHERE q.de IS DISTINCT FROM q.la AND q.la IS NOT NULL),
         ex AS (SELECT x.id, x.la FROM jsonb_to_recordset(v_dif -> 'complete') x(id text, la boolean)),
         t AS (SELECT (v_real ->> k.id)::bigint AS eid, ex.la AS explicit, sch.id IS NOT NULL AS schimbata
                 FROM (SELECT sch.id FROM sch UNION SELECT ex.id FROM ex) k LEFT JOIN sch ON sch.id = k.id LEFT JOIN ex ON ex.id = k.id
                WHERE k.id = ANY (v_fin)),
         cur AS (SELECT e.id, e.completa AS de, coalesce(t.explicit, CASE WHEN t.schimbata THEN false ELSE e.completa END) AS la, t.explicit IS NOT NULL AS ex
                   FROM t JOIN public.executie_plan_echipe e ON e.id = t.eid AND e.saptamana_id = r_s.id),
         upd AS (UPDATE public.executie_plan_echipe e
                    SET completa = cur.la,
                        completa_de = CASE WHEN NOT cur.la THEN NULL WHEN cur.ex THEN v_uid ELSE e.completa_de END,
                        completa_la = CASE WHEN NOT cur.la THEN NULL WHEN cur.ex THEN now() ELSE e.completa_la END,
                        modificat_de = v_uid, modificat_la = now()
                   FROM cur WHERE e.id = cur.id AND (cur.la IS DISTINCT FROM cur.de OR cur.ex)
                 RETURNING e.id, cur.de, cur.la, cur.ex)
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', upd.id, 'de', upd.de, 'la', upd.la, 'explicit', upd.ex) ORDER BY upd.id), '[]'::jsonb)
      INTO v_j_com FROM upd;
    SET CONSTRAINTS public.executie_plan_echipe_nume_uq IMMEDIATE;
    -- 8. versiunea: +1 la materializare sau daca s-a schimbat ceva
    IF v_mat OR jsonb_array_length(v_j_noi) + jsonb_array_length(v_j_diz) + jsonb_array_length(v_j_ren) + jsonb_array_length(v_j_sar)
                + jsonb_array_length(v_j_com) + v_n_mut > 0 THEN
      UPDATE public.executie_plan_saptamani s SET versiune = s.versiune + 1, modificat_de = v_uid, modificat_la = now()
       WHERE s.id = r_s.id RETURNING s.versiune INTO v_versiune_noua;
    ELSE
      v_versiune_noua := r_s.versiune;
    END IF;
    -- 9. operatia (cheia) + jurnalul, in aceeasi tranzactie
    v_rezultat := jsonb_build_object('ok', true, 'deja', false, 'proiect_id', v_proiect, 'luni', v_luni,
      'saptamana_id', r_s.id, 'versiune', v_versiune_noua, 'echipe_noi', v_noi,
      'echipe_preluate', CASE WHEN v_mat THEN v_harta ELSE '{}'::jsonb END,
      'preluat_din', CASE WHEN v_mat AND v_src_id IS NOT NULL THEN to_jsonb(v_src_luni + 6) ELSE 'null'::jsonb END,
      'modificari', jsonb_build_object('materializata', v_mat, 'alocari_preluate', v_n_mat,
                                       'echipe_noi', jsonb_array_length(v_j_noi), 'echipe_dizolvate', jsonb_array_length(v_j_diz),
                                       'echipe_redenumite', jsonb_array_length(v_j_ren), 'sarcini', jsonb_array_length(v_j_sar),
                                       'sarcini_zi_fixate', jsonb_array_length(v_fixate), 'mutari', v_n_mut,
                                       'complete_puse', (SELECT count(*) FROM jsonb_array_elements(v_j_com) c WHERE (c ->> 'la')::boolean AND NOT (c ->> 'de')::boolean),
                                       'complete_scoase', (SELECT count(*) FROM jsonb_array_elements(v_j_com) c WHERE (c ->> 'de')::boolean AND NOT (c ->> 'la')::boolean)));
    INSERT INTO public.executie_plan_operatii (autor_id, cheie, amprenta, proiect_id, luni, saptamana_id, versiune_inainte, versiune_dupa, rezultat)
    VALUES (v_uid, v_cheie, p_amprenta, v_proiect, v_luni, r_s.id, r_s.versiune, v_versiune_noua, v_rezultat)
    RETURNING id INTO v_op;
    INSERT INTO public.executie_plan_jurnal (operatie_id, proiect_id, saptamana_id, luni, autor_id, versiune_inainte, versiune_dupa,
                                             preluare, echipe, mutari, sarcini_zi)
    VALUES (v_op, v_proiect, r_s.id, v_luni, v_uid, r_s.versiune, v_versiune_noua, v_preluare,
            jsonb_build_object('noi', v_j_noi, 'dizolvate', v_j_diz, 'redenumite', v_j_ren, 'sarcini', v_j_sar, 'complete', v_j_com),
            v_j_mut, jsonb_build_object('fixate', v_fixate, 'sterse', v_sterse));
    RETURN v_rezultat;
  EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
    -- refuz CERT (nimic scris: subtranzactia e anulata, iar eroarea anuleaza tot apelul); PT409 = HTTP 409, nu 500 (L05)
    PERFORM public.fn_executie_plan_refuz('PT409', 'PLAN_OCUPAT',
      'Planul acestei săptămâni e salvat chiar acum de altcineva. Încearcă din nou peste câteva secunde (nimic nu s-a schimbat).');
  END;
  RETURN NULL;
END $fn$;

-- ── 5. RPC-urile publice (SECURITY DEFINER, EXECUTE doar authenticated) ─────────────────────────────────────────────────────────────────
-- Citirea: saptamana (salvata sau preluata, fara nicio scriere) + disponibilitatea resurselor ei si, optional, a unor resurse-candidat
-- (p_resurse = {employee_ids, active_ids}, cel mult 1.000 din fiecare) + listele (pontaj, alimentari). Dreptul: citire pe proiect
-- (fn_executie_nod_drept(p, false)); proiect inexistent = acelasi refuz.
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
       OR EXISTS (SELECT 1 FROM jsonb_object_keys(CASE WHEN jsonb_typeof(p_resurse) = 'object' THEN p_resurse ELSE '{}'::jsonb END) k
                   WHERE k NOT IN ('employee_ids', 'active_ids'))
       OR (p_resurse ? 'employee_ids' AND (jsonb_typeof(p_resurse -> 'employee_ids') IS DISTINCT FROM 'array'
                                           OR jsonb_array_length(CASE WHEN jsonb_typeof(p_resurse -> 'employee_ids') = 'array' THEN p_resurse -> 'employee_ids' ELSE '[]'::jsonb END) > 1000))
       OR (p_resurse ? 'active_ids' AND (jsonb_typeof(p_resurse -> 'active_ids') IS DISTINCT FROM 'array'
                                         OR jsonb_array_length(CASE WHEN jsonb_typeof(p_resurse -> 'active_ids') = 'array' THEN p_resurse -> 'active_ids' ELSE '[]'::jsonb END) > 1000)) THEN
      PERFORM public.fn_executie_plan_refuz('PT400', 'PLAN_RESURSE_INVALIDE',
        'Lista de resurse pentru disponibilitate nu are forma așteptată ({employee_ids: [...], active_ids: [...]}, cel mult 1.000 din fiecare).');
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_resurse -> 'employee_ids', '[]'::jsonb)) x(v)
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

-- Salvarea: diferenta fata de planul citit (forma lui diferente()), atomic; prima salvare a unei saptamani preluate o materializeaza.
-- Dreptul: scriere pe proiect.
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
  v_rez := public.fn_executie_plan_aplica(p_cerere, encode(sha256(convert_to(p_cerere::text, 'UTF8')), 'hex'));
  RETURN v_rez || public.fn_executie_plan_raspuns((v_rez ->> 'proiect_id')::bigint, (v_rez ->> 'luni')::date, NULL, NULL);
END $fn$;

-- ── 6. Drepturile functiilor (Supabase da implicit EXECUTE la anon / authenticated / service_role: se retrag explicit) ─────────────────────
REVOKE ALL ON FUNCTION public.trg_executie_plan_doar_adaugare(), public.fn_executie_plan_refuz(text, text, text, jsonb),
  public.fn_executie_plan_azi(), public.fn_executie_plan_data(jsonb), public.fn_executie_plan_chei(jsonb),
  public.fn_executie_plan_text_ok(text, integer), public.fn_executie_plan_id(jsonb, bigint), public.fn_executie_plan_canonic(text),
  public.fn_executie_plan_sarcina_ok(jsonb), public.fn_executie_plan_valideaza(jsonb), public.fn_executie_plan_sursa(bigint, date),
  public.fn_executie_plan_membri(date, bigint, boolean, integer[], integer[]), public.fn_executie_plan_stare(bigint, date),
  public.fn_executie_plan_disponibilitate(bigint, date, integer[], integer[]), public.fn_executie_plan_liste(bigint, date, integer[]),
  public.fn_executie_plan_raspuns(bigint, date, integer[], integer[]), public.fn_executie_plan_aplica(jsonb, text),
  public.fn_executie_plan_citeste(bigint, date, jsonb), public.fn_executie_plan_salveaza_lot(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_executie_plan_citeste(bigint, date, jsonb), public.fn_executie_plan_salveaza_lot(jsonb) TO authenticated;

-- ── 7. Postconditii ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE s text; v_acl text[]; r record;
BEGIN
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270328a_executie_plan_echipe:' || txid_current() THEN
    RAISE EXCEPTION '20270328a post: garda final invalida';
  END IF;
  -- structura tabelelor: exact cea revizuita (aceeasi amprenta o cere revenirea)
  s := pg_temp.structura_20270328a();
  IF md5(s) IS DISTINCT FROM '708747458e805afd6a93a8c57eba8115' THEN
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
  -- unicitatea pe zi in acelasi proiect (indecsii unici partiali) si numele unic pe saptamana (constrangerea amanabila), exact
  IF (SELECT string_agg(pg_get_indexdef(i.indexrelid), ' | ' ORDER BY c.relname) FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
       WHERE i.indrelid = 'public.executie_plan_alocari'::regclass AND i.indisunique AND NOT i.indisprimary AND i.indisvalid)
     IS DISTINCT FROM 'CREATE UNIQUE INDEX executie_plan_alocari_om_zi_uq ON public.executie_plan_alocari USING btree (proiect_id, data, employee_id) WHERE (employee_id IS NOT NULL)'
                   || ' | CREATE UNIQUE INDEX executie_plan_alocari_utilaj_zi_uq ON public.executie_plan_alocari USING btree (proiect_id, data, active_id) WHERE (active_id IS NOT NULL)'
     OR (SELECT pg_get_constraintdef(k.oid) || ' ' || k.condeferrable::text || '/' || k.condeferred::text FROM pg_constraint k
          WHERE k.conrelid = 'public.executie_plan_echipe'::regclass AND k.conname = 'executie_plan_echipe_nume_uq')
        IS DISTINCT FROM 'UNIQUE (saptamana_id, denumire_canonica) DEFERRABLE true/false' THEN
    RAISE EXCEPTION '20270328a post: unicitatea „o resursa o data pe zi in proiect” / „nume unic pe saptamana” nu are forma declarata';
  END IF;
  -- functiile: proprietar postgres, limbajul, volatilitatea, tipul intors, DEFINER doar cele 2 RPC-uri, proconfig EXACT (search_path; la
  -- salvare si lock_timeout = 1s), EXECUTE exact
  FOR r IN SELECT * FROM (VALUES
      ('public.trg_executie_plan_doar_adaugare()', 'plpgsql', 'v', 'trigger', false, false, false),
      ('public.fn_executie_plan_refuz(text, text, text, jsonb)', 'plpgsql', 'v', 'void', false, false, false),
      ('public.fn_executie_plan_azi()', 'sql', 's', 'date', false, false, false),
      ('public.fn_executie_plan_data(jsonb)', 'plpgsql', 'i', 'date', false, false, false),
      ('public.fn_executie_plan_chei(jsonb)', 'plpgsql', 'i', 'text[]', false, false, false),
      ('public.fn_executie_plan_text_ok(text, integer)', 'sql', 'i', 'boolean', false, false, false),
      ('public.fn_executie_plan_id(jsonb, bigint)', 'sql', 'i', 'bigint', false, false, false),
      ('public.fn_executie_plan_canonic(text)', 'sql', 'i', 'text', false, false, false),
      ('public.fn_executie_plan_sarcina_ok(jsonb)', 'plpgsql', 'i', 'boolean', false, false, false),
      ('public.fn_executie_plan_valideaza(jsonb)', 'plpgsql', 's', 'void', false, false, false),
      ('public.fn_executie_plan_sursa(bigint, date)', 'sql', 's', 'bigint', false, false, false),
      ('public.fn_executie_plan_membri(date, bigint, boolean, integer[], integer[])', 'sql', 's', 'record', false, false, true),
      ('public.fn_executie_plan_stare(bigint, date)', 'sql', 's', 'jsonb', false, false, false),
      ('public.fn_executie_plan_disponibilitate(bigint, date, integer[], integer[])', 'sql', 's', 'jsonb', false, false, false),
      ('public.fn_executie_plan_liste(bigint, date, integer[])', 'sql', 's', 'jsonb', false, false, false),
      ('public.fn_executie_plan_raspuns(bigint, date, integer[], integer[])', 'sql', 's', 'jsonb', false, false, false),
      ('public.fn_executie_plan_aplica(jsonb, text)', 'plpgsql', 'v', 'jsonb', false, false, false),
      ('public.fn_executie_plan_citeste(bigint, date, jsonb)', 'plpgsql', 's', 'jsonb', true, false, false),
      ('public.fn_executie_plan_salveaza_lot(jsonb)', 'plpgsql', 'v', 'jsonb', true, true, false)
    ) v(semnatura, limbaj, volatil, intoarce, rpc, cu_lock, multime) LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
        FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       WHERE p.oid = to_regprocedure(r.semnatura)) q;
    IF to_regprocedure(r.semnatura) IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(r.semnatura)
                         AND pg_get_userbyid(p.proowner) = 'postgres'
                         AND p.prolang = (SELECT l.oid FROM pg_language l WHERE l.lanname = r.limbaj)
                         AND p.provolatile = r.volatil AND format_type(p.prorettype, NULL) = r.intoarce AND p.proretset = r.multime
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
        AND (p.proname LIKE 'fn\_executie\_plan\_%' OR p.proname LIKE 'trg\_executie\_plan\_%')) <> 19 THEN
    RAISE EXCEPTION '20270328a post: numarul functiilor planului difera de cel declarat (19)';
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
