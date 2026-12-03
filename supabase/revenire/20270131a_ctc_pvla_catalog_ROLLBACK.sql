-- Revenire 20270131a_ctc_pvla_catalog. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Scoate TOT ce a creat 20270131a (catalogul PVLA, regulile implicite, modelul PCCVI, tabelele cărții, cele 25 de funcții noi, trigger-ele lor) și repune
--   corpul S0a al amprentei PCCVI (fn_ctc_pccvi_amprenta) VERBATIM, cu drepturile și comentariul S0a. Nu atinge ctc_pccvi_randuri / ctc_pccvi_confirmari,
--   S6, S0b, S9a sau alte module.
-- Refuz pe date (L14), nimic schimbat: orice rând în tabelele cărții (ctc_pvla_texte, ctc_pvla_reguli, ctc_pvla_pccvi, ctc_pccvi_coloane, ctc_pvla_intentii) —
--   textele, regulile, legăturile și coloanele PCCVI sunt munca CTC; scoaterea lor e o decizie separată. (Rândurile PCCVI preluate din model rămân: sunt S0a.)
-- Starea EXACTĂ a migrării e verificată sub lock: detaliul celor 25 de funcții noi + amprenta (blocul DETALII, generat de proba PGlite), tabelele noi (RLS,
--   drepturi, politici, trigger-e), că nimic din afara S4a nu depinde de ele (catalog + apeluri textuale); altă stare = refuz cu câmpul care diferă.
-- IZO_PORTI: neatins — revenirea scoate doar obiectele ctc_pvla_* / ctc_pccvi_coloane / ctc_pccvi_model / fn_ctc_pvla_* / fn_ctc_pccvi_coloane_* și repune
--   fn_ctc_pccvi_amprenta (S0a); nimic izo_* / executie_*
-- ORDINEA: întâi UI-ul (PR-ul de ecran S4a revenit: fila „Catalog PVLA” scoasă), apoi această revenire; 20270130a se poate reveni DOAR după.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270131a_ctc_pvla_catalog_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270131120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe cele 9 tabele noi, apoi SHARE ROW EXCLUSIVE NOWAIT pe țintele FK-urilor lor (ctc_carti, ctc_profil_versiuni,
--   ctc_pccvi_randuri), ÎNAINTEA verificărilor de date; ocupat = 55P03 imediat, nimic schimbat. Probe: scripts/pglite/test_ctc_pvla_catalog_local.mjs.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270131a_ctc_pvla_catalog_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270131a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270131a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270131a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270131a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270131a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.ctc_pvla_faze') IS NULL OR to_regclass('public.ctc_pvla_lanturi') IS NULL OR to_regclass('public.ctc_pvla_reguli_implicite') IS NULL
     OR to_regclass('public.ctc_pccvi_model') IS NULL OR to_regclass('public.ctc_pvla_intentii') IS NULL OR to_regclass('public.ctc_pvla_texte') IS NULL
     OR to_regclass('public.ctc_pvla_reguli') IS NULL OR to_regclass('public.ctc_pvla_pccvi') IS NULL OR to_regclass('public.ctc_pccvi_coloane') IS NULL THEN
    RAISE EXCEPTION '20270131a revenire: migrarea 20270131a nu e aplicata (lipsesc tabelele S4a); nimic schimbat';
  END IF;
END $pre$;

LOCK TABLE public.ctc_pvla_texte, public.ctc_pvla_reguli, public.ctc_pvla_pccvi, public.ctc_pccvi_coloane, public.ctc_pvla_intentii, public.ctc_pvla_lanturi, public.ctc_pvla_faze, public.ctc_pvla_reguli_implicite, public.ctc_pccvi_model IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.ctc_carti, public.ctc_profil_versiuni, public.ctc_pccvi_randuri IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE v_rau text; v_n bigint; r record; v_are jsonb;
  v_noi constant text[] := ARRAY['fn_ctc_pvla_optiuni', 'fn_ctc_pvla_lista', 'fn_ctc_pvla_submultime', 'fn_ctc_pvla_text_campuri', 'fn_ctc_pvla_text_tranzitie',
                                 'fn_ctc_pvla_reguli_valide', 'fn_ctc_pccvi_coloane_valide', 'fn_ctc_pvla_lant_subtraversare', 'fn_ctc_pvla_text_garda',
                                 'fn_ctc_pvla_reguli_garda', 'fn_ctc_pvla_pccvi_garda', 'fn_ctc_pccvi_coloane_garda', 'fn_ctc_pvla_intentie_garda',
                                 'fn_ctc_pvla_refuz_stergere', 'fn_ctc_pvla_intentie', 'fn_ctc_pvla_titular', 'fn_ctc_pvla_text_problema',
                                 'fn_ctc_pvla_rolurile_mele', 'fn_ctc_pvla_text_propune', 'fn_ctc_pvla_text_decide', 'fn_ctc_pvla_reguli_noua',
                                 'fn_ctc_pvla_pccvi_leaga', 'fn_ctc_pvla_pccvi_retrage', 'fn_ctc_pvla_pccvi_preia_model', 'fn_ctc_pccvi_coloane_salveaza'];
  v_tabele constant text[] := ARRAY['ctc_pvla_faze', 'ctc_pvla_lanturi', 'ctc_pvla_reguli_implicite', 'ctc_pccvi_model', 'ctc_pvla_intentii', 'ctc_pvla_texte',
                                    'ctc_pvla_reguli', 'ctc_pvla_pccvi', 'ctc_pccvi_coloane'];
BEGIN
  -- date (L14): munca CTC din tabelele cărții nu se pierde în tăcere
  SELECT (SELECT count(*) FROM public.ctc_pvla_texte) + (SELECT count(*) FROM public.ctc_pvla_reguli) + (SELECT count(*) FROM public.ctc_pvla_pccvi)
       + (SELECT count(*) FROM public.ctc_pccvi_coloane) + (SELECT count(*) FROM public.ctc_pvla_intentii) INTO v_n;
  IF v_n > 0 THEN
    RAISE EXCEPTION '20270131a revenire: tabelele cartii au % randuri (texte / reguli / legaturi / coloane PCCVI / chei); scoaterea lor e o decizie separata; nimic schimbat', v_n;
  END IF;
  -- detaliul livrat al funcțiilor noi + al amprentei, câmp cu câmp; o singură supraîncărcare fiecare
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII 20270131a (generate de scripts/pglite/test_ctc_pvla_catalog_local.mjs --scrie-detalii; corp_md5 = textul migrării)
      ('fn_ctc_pccvi_amprenta(bigint)', 'fn_ctc_pccvi_amprenta', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'a0b31e1c8bd4506a6782eea1a23e52a4')),
      ('fn_ctc_pccvi_coloane_garda()', 'fn_ctc_pccvi_coloane_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'c670f8f8679ade29250a593e425ac627')),
      ('fn_ctc_pccvi_coloane_salveaza(uuid,bigint,integer,jsonb)', 'fn_ctc_pccvi_coloane_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pccvi_coloane', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'aae5752f979a19e518eed78befc22ca6')),
      ('fn_ctc_pccvi_coloane_valide(jsonb)', 'fn_ctc_pccvi_coloane_valide', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '1b7f5ead260dee1aad66c9d72c47da57')),
      ('fn_ctc_pvla_intentie(uuid,text,text)', 'fn_ctc_pvla_intentie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'postgres:EXECUTE', 'corp_md5', 'ea4a79e55d019c4e73b916ad9afc7f9c')),
      ('fn_ctc_pvla_intentie_garda()', 'fn_ctc_pvla_intentie_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '524f13fd082b574417ac27b849931d59')),
      ('fn_ctc_pvla_lant_subtraversare(text,text)', 'fn_ctc_pvla_lant_subtraversare', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'b3240b9c42d8f9a76e0b1585756ccc6c')),
      ('fn_ctc_pvla_lista(text)', 'fn_ctc_pvla_lista', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text[]', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '4bb48b56507aba878af07669258d65cd')),
      ('fn_ctc_pvla_optiuni()', 'fn_ctc_pvla_optiuni', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '91a0b7ab5df9b220adfc0cc493de4917')),
      ('fn_ctc_pvla_pccvi_garda()', 'fn_ctc_pvla_pccvi_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '951c3671950f6baad3b7937500a2ba21')),
      ('fn_ctc_pvla_pccvi_leaga(uuid,bigint,text,text,text,bigint)', 'fn_ctc_pvla_pccvi_leaga', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_pccvi', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '24c947882f0bc1a4c68fdd96e217c1e4')),
      ('fn_ctc_pvla_pccvi_preia_model(uuid,bigint)', 'fn_ctc_pvla_pccvi_preia_model', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '9704552d1b264909538ab1343639c018')),
      ('fn_ctc_pvla_pccvi_retrage(uuid,bigint,text)', 'fn_ctc_pvla_pccvi_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_pccvi', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'c27de8f98b03ffcc0db182ec4341f711')),
      ('fn_ctc_pvla_refuz_stergere()', 'fn_ctc_pvla_refuz_stergere', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '1feca0fb268508d20efb3fa42c432ff5')),
      ('fn_ctc_pvla_reguli_garda()', 'fn_ctc_pvla_reguli_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '0527954a19e061114ae59972847e0083')),
      ('fn_ctc_pvla_reguli_noua(uuid,bigint,integer,jsonb,text)', 'fn_ctc_pvla_reguli_noua', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_reguli', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'ad81b00315b4709a76254deb5811dd2e')),
      ('fn_ctc_pvla_reguli_valide(jsonb)', 'fn_ctc_pvla_reguli_valide', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '617b08eea26f3208549b26fc485fa7ec')),
      ('fn_ctc_pvla_rolurile_mele(bigint)', 'fn_ctc_pvla_rolurile_mele', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '65f405d8cf97ff43db212a796392c8bb')),
      ('fn_ctc_pvla_submultime(text[],text)', 'fn_ctc_pvla_submultime', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '1f1b990dadac7a2e5fe6d1eb9e185d10')),
      ('fn_ctc_pvla_text_campuri(text)', 'fn_ctc_pvla_text_campuri', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text[]', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'db6cab14cbe8b8a58b7aa3e2a03d3db5')),
      ('fn_ctc_pvla_text_decide(uuid,bigint,text,text,text)', 'fn_ctc_pvla_text_decide', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_texte', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'b3dc8f29b9a5c2c2e383feb0bec68dbe')),
      ('fn_ctc_pvla_text_garda()', 'fn_ctc_pvla_text_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'e39e147cba7fe48bec60ee999aea3556')),
      ('fn_ctc_pvla_text_problema(bigint,text,text,text,text,text,text)', 'fn_ctc_pvla_text_problema', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'ad45494a3de813d3572ec7c1fe8c12e0')),
      ('fn_ctc_pvla_text_propune(uuid,bigint,text,text,text,text,text,text,text)', 'fn_ctc_pvla_text_propune', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_texte', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '5d0870104f4fcf548a109f3fc0844a14')),
      ('fn_ctc_pvla_text_tranzitie(text,text)', 'fn_ctc_pvla_text_tranzitie', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '581ef7e510ada2983e9a64a58d7e8741')),
      ('fn_ctc_pvla_titular(bigint,text)', 'fn_ctc_pvla_titular', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'postgres:EXECUTE', 'corp_md5', 'bfdf9484e1308daea6b0163e93969c17'))
      -- <<< DETALII 20270131a
    ) v(fn, nume, livrat) LOOP
    IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = r.nume) <> 1
       OR to_regprocedure('public.' || r.fn) IS NULL THEN
      RAISE EXCEPTION '20270131a revenire: starea nu e cea din 20270131a (%: lipseste sau are supraincarcari)', r.nume;
    END IF;
    SELECT jsonb_build_object(
             'tip', p.prokind::text, 'limbaj', l.lanname::text, 'definer', p.prosecdef::text, 'volatil', p.provolatile::text,
             'strict', p.proisstrict::text, 'leakproof', p.proleakproof::text, 'proprietar', pg_get_userbyid(p.proowner)::text,
             'config', coalesce(array_to_string(p.proconfig, '; '), '(mostenit)'), 'intoarce', coalesce(pg_get_function_result(p.oid), '-'),
             'acl', coalesce((SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                      SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                             || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                        FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '(niciun drept)'),
             'corp_md5', md5(replace(p.prosrc, chr(13), '')))
      INTO v_are
      FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure('public.' || r.fn);
    SELECT string_agg(k || ': are ' || coalesce(v_are ->> k, 'LIPSESTE') || ', livrat ' || coalesce(r.livrat ->> k, 'LIPSESTE'), '; ' ORDER BY k COLLATE "C")
      INTO v_rau
      FROM (SELECT jsonb_object_keys(v_are) AS k UNION SELECT jsonb_object_keys(r.livrat)) c
     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);
    IF v_rau IS NOT NULL THEN
      RAISE EXCEPTION '20270131a revenire: starea nu e cea din 20270131a (%): %', r.nume, v_rau;
    END IF;
  END LOOP;
  -- tabelele noi: RLS / drepturi / o politică fiecare; trigger-ele EXACT cele 23 ale migrării (numele + funcția + tipul)
  IF EXISTS (SELECT 1 FROM unnest(v_tabele) t JOIN pg_class c ON c.oid = to_regclass('public.' || t)
              WHERE NOT c.relrowsecurity OR c.relforcerowsecurity OR pg_get_userbyid(c.relowner) <> 'postgres'
                 OR has_table_privilege('authenticated', c.oid, 'INSERT') OR has_table_privilege('authenticated', c.oid, 'UPDATE')
                 OR has_table_privilege('authenticated', c.oid, 'DELETE') OR has_table_privilege('anon', c.oid, 'SELECT')
                 OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = c.oid) <> 1)
     OR (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text, ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg
          WHERE NOT tg.tgisinternal AND tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t)))
        IS DISTINCT FROM 'trg_ctc_pccvi_coloane_fara_stergere:fn_ctc_pvla_refuz_stergere():11:O,trg_ctc_pccvi_coloane_fara_truncate:fn_ctc_pvla_refuz_stergere():34:O,trg_ctc_pccvi_coloane_garda:fn_ctc_pccvi_coloane_garda():23:O,trg_ctc_pccvi_model_fara_modificare:fn_ctc_pvla_refuz_stergere():27:O,trg_ctc_pccvi_model_fara_truncate:fn_ctc_pvla_refuz_stergere():34:O,trg_ctc_pvla_faze_fara_modificare:fn_ctc_pvla_refuz_stergere():27:O,trg_ctc_pvla_faze_fara_truncate:fn_ctc_pvla_refuz_stergere():34:O,trg_ctc_pvla_intentie_garda:fn_ctc_pvla_intentie_garda():23:O,trg_ctc_pvla_intentii_fara_stergere:fn_ctc_pvla_refuz_stergere():11:O,trg_ctc_pvla_intentii_fara_truncate:fn_ctc_pvla_refuz_stergere():34:O,trg_ctc_pvla_lanturi_fara_modificare:fn_ctc_pvla_refuz_stergere():27:O,trg_ctc_pvla_lanturi_fara_truncate:fn_ctc_pvla_refuz_stergere():34:O,trg_ctc_pvla_pccvi_fara_stergere:fn_ctc_pvla_refuz_stergere():11:O,trg_ctc_pvla_pccvi_fara_truncate:fn_ctc_pvla_refuz_stergere():34:O,trg_ctc_pvla_pccvi_garda:fn_ctc_pvla_pccvi_garda():23:O,trg_ctc_pvla_reguli_fara_stergere:fn_ctc_pvla_refuz_stergere():11:O,trg_ctc_pvla_reguli_fara_truncate:fn_ctc_pvla_refuz_stergere():34:O,trg_ctc_pvla_reguli_garda:fn_ctc_pvla_reguli_garda():23:O,trg_ctc_pvla_reguli_implicite_fara_modificare:fn_ctc_pvla_refuz_stergere():27:O,trg_ctc_pvla_reguli_implicite_fara_truncate:fn_ctc_pvla_refuz_stergere():34:O,trg_ctc_pvla_text_garda:fn_ctc_pvla_text_garda():23:O,trg_ctc_pvla_texte_fara_stergere:fn_ctc_pvla_refuz_stergere():11:O,trg_ctc_pvla_texte_fara_truncate:fn_ctc_pvla_refuz_stergere():34:O' THEN
    RAISE EXCEPTION '20270131a revenire: tabelele S4a nu sunt in starea livrata (RLS / drepturi / politici / trigger-e); nimic schimbat';
  END IF;
  -- fiecare tabel: drepturile EXACTE și politica EXACTĂ a migrării (nume, comandă, permisivă, roluri, fără WITH CHECK, expresia) — ca postcondiția 20270131a
  FOR r IN SELECT * FROM (VALUES
      ('ctc_pvla_faze', 'fn_ctc_drept(false)'), ('ctc_pvla_lanturi', 'fn_ctc_drept(false)'), ('ctc_pvla_reguli_implicite', 'fn_ctc_drept(false)'),
      ('ctc_pccvi_model', 'fn_ctc_drept(false)'), ('ctc_pvla_intentii', '((creat_de = auth.uid()) AND fn_ctc_drept(false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_pvla_texte', '(fn_ctc_carte_drept(carte_id, false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_pvla_reguli', '(fn_ctc_carte_drept(carte_id, false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_pvla_pccvi', '(fn_ctc_carte_drept(carte_id, false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_pccvi_coloane', '(fn_ctc_carte_drept(carte_id, false) AND fn_executie_proiect_permis(proiect_id, false))')) v(t, pol) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || r.t)
                     AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                   || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                              FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                         = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE')
       OR EXISTS (SELECT 1 FROM pg_attribute att WHERE att.attrelid = to_regclass('public.' || r.t) AND att.attnum > 0 AND NOT att.attisdropped AND att.attacl IS NOT NULL)
       OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) AND p.polname = r.t || '_select' AND p.polcmd::text = 'r' AND p.polpermissive
                        AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL AND pg_get_expr(p.polqual, p.polrelid) = r.pol) THEN
      RAISE EXCEPTION '20270131a revenire: tabelul % nu e in starea livrata (drepturi / politica exacta); nimic schimbat', r.t;
    END IF;
  END LOOP;
  -- nimic din afara S4a nu depinde de tabelele noi (FK, vederi, trigger-e străine) sau de funcțiile noi (catalog + apeluri textuale, fără deosebire de majuscule)
  IF EXISTS (SELECT 1 FROM pg_constraint k WHERE k.contype = 'f' AND k.confrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))
               AND NOT (k.conrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))
     OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite rw ON rw.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
                 WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t)))
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass AND d.deptype = 'n'
                 AND d.refobjid IN (SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_noi))
                 AND NOT (d.classid = 'pg_constraint'::regclass AND d.objid IN (SELECT k.oid FROM pg_constraint k WHERE k.conrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))
                 AND NOT (d.classid = 'pg_trigger'::regclass AND d.objid IN (SELECT tg.oid FROM pg_trigger tg WHERE tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))
                 AND NOT (d.classid = 'pg_policy'::regclass AND d.objid IN (SELECT po.oid FROM pg_policy po WHERE po.polrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))
                 AND NOT (d.classid = 'pg_proc'::regclass AND d.objid IN (SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_noi))))
     OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                   AND NOT (n.nspname = 'public' AND (p.proname = ANY (v_noi) OR p.proname = 'fn_ctc_pccvi_amprenta'))
                   AND p.prosrc ~* '[[:<:]](ctc_pvla_[a-z_]+|ctc_pccvi_coloane|ctc_pccvi_model|fn_ctc_pvla_[a-z_]+|fn_ctc_pccvi_coloane_[a-z_]+)[[:>:]]') THEN
    RAISE EXCEPTION '20270131a revenire: alte obiecte depind de tabelele / functiile S4a; nimic schimbat';
  END IF;
  -- datele PCCVI de dinainte (postcondiția: neatinse) și amprenta pe fiecare carte (fără coloane = aceeași cu corpul S0a)
  PERFORM set_config('gazpet.s4a_rev_pccvi', (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_pccvi_randuri x)
                                               || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(k)::text, '|' ORDER BY k.carte_id), '')) FROM public.ctc_pccvi_confirmari k), true);
  PERFORM set_config('gazpet.s4a_rev_amprente', (SELECT coalesce(string_agg(c.id || '=' || coalesce(public.fn_ctc_pccvi_amprenta(c.id), '-'), ',' ORDER BY c.id), '')
                                                   FROM public.ctc_carti c), true);
END $stare$;

-- ordinea: amprenta S0a (nu mai citește coloanele), RPC-urile care întorc rânduri ale tabelelor noi, tabelele cărții, catalogul, apoi restul funcțiilor
-- (CHECK-urile și trigger-ele tabelelor le folosesc)
CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_amprenta(p_carte bigint) RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $f$
  SELECT md5(jsonb_agg(jsonb_build_array(r.identificator, r.tip_cerinta, r.descriere, r.faza_determinanta, r.piesa_ceruta, r.stare)
                       ORDER BY r.identificator COLLATE "C", r.id)::text)
    FROM public.ctc_pccvi_randuri r WHERE r.carte_id = p_carte
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pccvi_amprenta(bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pccvi_amprenta(bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pccvi_amprenta(bigint) IS 'CTC (scheletul cărții): md5 al rândurilor PCCVI ale cărții (identificator, tip, descriere, FD, piesă, stare), sub RLS-ul apelantului; NULL fără rânduri. Aceeași definiție la confirmare și în view. 20270122a.';

-- RPC-urile care întorc rânduri ale tabelelor noi (dependență de tip) se scot înaintea tabelelor
DROP FUNCTION public.fn_ctc_pccvi_coloane_salveaza(uuid, bigint, integer, jsonb);
DROP FUNCTION public.fn_ctc_pvla_pccvi_retrage(uuid, bigint, text);
DROP FUNCTION public.fn_ctc_pvla_pccvi_leaga(uuid, bigint, text, text, text, bigint);
DROP FUNCTION public.fn_ctc_pvla_reguli_noua(uuid, bigint, integer, jsonb, text);
DROP FUNCTION public.fn_ctc_pvla_text_decide(uuid, bigint, text, text, text);
DROP FUNCTION public.fn_ctc_pvla_text_propune(uuid, bigint, text, text, text, text, text, text, text);
DROP TABLE public.ctc_pvla_texte;
DROP TABLE public.ctc_pvla_reguli;
DROP TABLE public.ctc_pvla_pccvi;
DROP TABLE public.ctc_pccvi_coloane;
DROP TABLE public.ctc_pvla_intentii;
DROP TABLE public.ctc_pvla_lanturi;
DROP TABLE public.ctc_pvla_faze;
DROP TABLE public.ctc_pvla_reguli_implicite;
DROP TABLE public.ctc_pccvi_model;
DROP FUNCTION public.fn_ctc_pvla_pccvi_preia_model(uuid, bigint);
DROP FUNCTION public.fn_ctc_pvla_rolurile_mele(bigint);
DROP FUNCTION public.fn_ctc_pvla_text_problema(bigint, text, text, text, text, text, text);
DROP FUNCTION public.fn_ctc_pvla_titular(bigint, text);
DROP FUNCTION public.fn_ctc_pvla_intentie(uuid, text, text);
DROP FUNCTION public.fn_ctc_pvla_refuz_stergere();
DROP FUNCTION public.fn_ctc_pvla_intentie_garda();
DROP FUNCTION public.fn_ctc_pccvi_coloane_garda();
DROP FUNCTION public.fn_ctc_pvla_pccvi_garda();
DROP FUNCTION public.fn_ctc_pvla_reguli_garda();
DROP FUNCTION public.fn_ctc_pvla_text_garda();
DROP FUNCTION public.fn_ctc_pvla_lant_subtraversare(text, text);
DROP FUNCTION public.fn_ctc_pccvi_coloane_valide(jsonb);
DROP FUNCTION public.fn_ctc_pvla_reguli_valide(jsonb);
DROP FUNCTION public.fn_ctc_pvla_text_tranzitie(text, text);
DROP FUNCTION public.fn_ctc_pvla_text_campuri(text);
DROP FUNCTION public.fn_ctc_pvla_submultime(text[], text);
DROP FUNCTION public.fn_ctc_pvla_lista(text);
DROP FUNCTION public.fn_ctc_pvla_optiuni();

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
              AND (c.relname LIKE 'ctc\_pvla%' OR c.relname LIKE 'ctc\_pccvi\_coloane%' OR c.relname LIKE 'ctc\_pccvi\_model%'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_ctc\_pvla%' OR p.proname LIKE 'fn\_ctc\_pccvi\_coloane%'))
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_ctc\_pvla%' OR tg.tgname LIKE 'trg\_ctc\_pccvi\_coloane%' OR tg.tgname LIKE 'trg\_ctc\_pccvi\_model%')
     OR EXISTS (SELECT 1 FROM pg_type t WHERE t.typnamespace = 'public'::regnamespace AND (t.typname LIKE 'ctc\_pvla%' OR t.typname LIKE '\_ctc\_pvla%')) THEN
    RAISE EXCEPTION '20270131a revenire: postconditie: au ramas obiecte S4a';
  END IF;
  -- amprenta S0a: corpul 20270122a (md5 pe textul fără CR), SQL STABLE INVOKER, calea, proprietarul, EXECUTE doar authenticated, comentariul S0a
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                  WHERE p.oid = to_regprocedure('public.fn_ctc_pccvi_amprenta(bigint)') AND l.lanname = 'sql' AND NOT p.prosecdef AND p.provolatile::text = 's'
                    AND md5(replace(p.prosrc, chr(13), '')) = 'eb78ad16a7725bed026049130b64a60f'
                    AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                    AND has_function_privilege('authenticated', p.oid, 'EXECUTE') AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
                    AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                    AND obj_description(p.oid, 'pg_proc') LIKE 'CTC (scheletul cărții): md5 al rândurilor PCCVI%20270122a.')
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_ctc_pccvi_amprenta') <> 1 THEN
    RAISE EXCEPTION '20270131a revenire: postconditie: amprenta PCCVI nu e corpul S0a';
  END IF;
  IF (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_pccvi_randuri x)
     || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(k)::text, '|' ORDER BY k.carte_id), '')) FROM public.ctc_pccvi_confirmari k)
     IS DISTINCT FROM current_setting('gazpet.s4a_rev_pccvi')
     OR (SELECT coalesce(string_agg(c.id || '=' || coalesce(public.fn_ctc_pccvi_amprenta(c.id), '-'), ',' ORDER BY c.id), '') FROM public.ctc_carti c)
        IS DISTINCT FROM current_setting('gazpet.s4a_rev_amprente') THEN
    RAISE EXCEPTION '20270131a revenire: postconditie: datele PCCVI / amprentele pe carte s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270131a_ctc_pvla_catalog_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270131a revenire: garda final invalida';
  END IF;
END $post$;
