-- Revenire 20270122a_ctc_carte_schelet. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Scoate EXACT ce a pus migrarea: view-ul v_ctc_carte_schelet, trigger-ul trg_ctc_carti_proiect_inghetat de pe ctc_carti (singura schimbare pe un
--   tabel existent), cele 7 tabele ctc_profiluri / ctc_profil_versiuni / ctc_profil_pozitii / ctc_carte_configuratii / ctc_carte_unitati /
--   ctc_pccvi_randuri / ctc_pccvi_confirmari (cu politicile, trigger-ele, indexurile și secvențele lor), cele 21 de funcții fn_ctc_* ale scheletului.
--   NU atinge coloanele / politicile / drepturile ctc_carti și nici ctc_templates / ctc_template_pozitii / ctc_documente_carte (20260930h),
--   fn_ctc_autorizatii_* (20261222b / 20270111a), nici felia S2b (20270121a, aplicată înainte: rubrica ctc_responsabili cu rândurile ei,
--   fn_ctc_responsabil_adauga / _retrage, fn_sud_drept_buletine). Funcțiile „proprii” = EXACT cele 21 de nume ale migrării (v_proprii); funcțiile
--   fn_ctc_ străine = EXACT cele 7 de nume (v_straine: autorizațiile + rubrica), nu un prefix; ele rămân și se verifică la final.
-- Refuz pe date (L14): orice rând în ctc_carte_configuratii / ctc_carte_unitati / ctc_pccvi_randuri / ctc_pccvi_confirmari (date de proiect
--   scrise din ecran) = refuz, nimic schimbat; golirea lor e o decizie separată a owner-ului. Seed-ul profilului (ctc_profiluri /
--   ctc_profil_versiuni / ctc_profil_pozitii) e al migrării și se șterge cu ea DOAR dacă e EXACT cel livrat (amprenta SEED_MD5): o versiune / poziție
--   adăugată sau modificată ulterior = refuz (Jakarinos r1 P1).
-- Starea EXACTĂ a migrării e verificată sub lock: cele 7 tabele (RLS, proprietar, drepturi, politica), detaliul complet al celor 21 de funcții
--   (aceleași câmpuri ca amprenta: tip / limbaj / definer / volatil / strict / leakproof / proprietar / config / întoarce / acl / corp_md5),
--   trigger-ele exacte, indexurile unice parțiale, view-ul, și că nimic din afara migrării nu depinde de ele; altă stare = refuz cu câmpul care diferă.
-- ORDINEA: întâi UI-ul (fila „Schelet carte” din CTC; fără ea ecranul ar arăta „încă neactiv”), apoi această revenire.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270122a_ctc_carte_schelet_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270122120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe cele 7 tabele noi (ocupat = 55P03 imediat, nimic schimbat), ÎNAINTEA verificărilor de date (L14);
--   SHARE ROW EXCLUSIVE NOWAIT pe ctc_carti (ținta FK-urilor care dispar); lock_timeout 100 ms pentru cele implicite.
--   Probe: scripts/pglite/test_ctc_carte_schelet_local.mjs.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270122a_ctc_carte_schelet_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270122a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270122a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270122a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270122a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270122a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.ctc_carti') IS NULL OR to_regclass('public.ctc_carte_configuratii') IS NULL OR to_regclass('public.ctc_carte_unitati') IS NULL
     OR to_regclass('public.ctc_pccvi_randuri') IS NULL OR to_regclass('public.ctc_pccvi_confirmari') IS NULL OR to_regclass('public.ctc_profiluri') IS NULL
     OR to_regclass('public.ctc_profil_versiuni') IS NULL OR to_regclass('public.ctc_profil_pozitii') IS NULL THEN
    RAISE EXCEPTION '20270122a revenire: lipseste un tabel al migrarii; nimic schimbat';
  END IF;
END $pre$;

LOCK TABLE public.ctc_carti IN SHARE ROW EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.ctc_profiluri, public.ctc_profil_versiuni, public.ctc_profil_pozitii, public.ctc_carte_configuratii, public.ctc_carte_unitati,
  public.ctc_pccvi_randuri, public.ctc_pccvi_confirmari IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE v_rau text; v_date bigint; r record; v_are jsonb;
  -- funcțiile migrării, EXACT după nume (dependențele dintre ele sunt permise; orice altă funcție, inclusiv o fn_ctc_ străină, nu)
  v_proprii constant text[] := ARRAY['fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_ctc_config_valori', 'fn_ctc_pccvi_tipuri',
                                     'fn_ctc_numerotare_valida', 'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_config_setari_valide',
                                     'fn_ctc_unitate_garda', 'fn_ctc_pccvi_garda', 'fn_ctc_config_garda', 'fn_ctc_confirmare_garda', 'fn_ctc_carti_proiect_inghetat',
                                     'fn_ctc_refuz_stergere', 'fn_ctc_config_noua', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza',
                                     'fn_ctc_pccvi_amprenta', 'fn_ctc_pccvi_confirma'];
BEGIN
  -- date de proiect (L14): revenirea nu le pierde în tăcere
  SELECT (SELECT count(*) FROM public.ctc_carte_configuratii) + (SELECT count(*) FROM public.ctc_carte_unitati)
       + (SELECT count(*) FROM public.ctc_pccvi_randuri) + (SELECT count(*) FROM public.ctc_pccvi_confirmari) INTO v_date;
  IF v_date > 0 THEN
    RAISE EXCEPTION '20270122a revenire: exista % randuri de proiect (configuratii / unitati / PCCVI); golirea lor e o decizie separata; nimic schimbat', v_date;
  END IF;
  -- profilul e EXACT seed-ul livrat (Jakarinos r1 P1: o versiune / poziție adăugată sau modificată ulterior nu se pierde în tăcere)
  IF (SELECT count(*) FROM public.ctc_profiluri) <> 1 OR (SELECT count(*) FROM public.ctc_profil_versiuni) <> 1 OR (SELECT count(*) FROM public.ctc_profil_pozitii) <> 60
     OR (SELECT md5(jsonb_agg(jsonb_build_array(p.cod, p.denumire, p.activ, v.versiune, v.stare, v.sursa, z.cod, z.ordine, z.volum, z.partea, z.denumire, z.cod_formular,
                                                z.granularitate, z.tip, z.obligativitate, z.conditie, z.pccvi_tip_cerinta, z.ordonare, z.roluri_semnatari, z.observatii)
                              ORDER BY p.cod COLLATE "C", v.versiune, z.ordine)::text)
           FROM public.ctc_profil_pozitii z JOIN public.ctc_profil_versiuni v ON v.id = z.profil_versiune_id JOIN public.ctc_profiluri p ON p.id = v.profil_id)
        IS DISTINCT FROM '605b551d924652431863f3af37ebbfc6' THEN  -- SEED_MD5_20270122a
    RAISE EXCEPTION '20270122a revenire: profilul difera de seed-ul livrat (profiluri / versiuni / pozitii adaugate sau modificate); se lamuresc intai; nimic schimbat';
  END IF;
  -- tabelele: RLS, proprietar, drepturi, politica (ca postcondiția migrării)
  FOR r IN SELECT * FROM (VALUES ('ctc_profiluri'), ('ctc_profil_versiuni'), ('ctc_profil_pozitii'), ('ctc_carte_configuratii'), ('ctc_carte_unitati'),
                                 ('ctc_pccvi_randuri'), ('ctc_pccvi_confirmari')) v(t) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || r.t) AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity
                     AND pg_get_userbyid(c.relowner) = 'postgres'
                     AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                   || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                              FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                         = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE')
       OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t)) <> 1
       OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) AND p.polname = r.t || '_select' AND p.polcmd = 'r'
                        AND pg_get_expr(p.polqual, p.polrelid) = CASE WHEN r.t LIKE 'ctc\_profil%' THEN 'fn_ctc_drept(false)' ELSE 'fn_ctc_carte_drept(carte_id, false)' END) THEN
      RAISE EXCEPTION '20270122a revenire: starea nu e cea din 20270122a (tabelul %: RLS / proprietar / drepturi / politica)', r.t;
    END IF;
  END LOOP;
  -- nimic străin nu depinde de tabelele noi (FK-uri din alte tabele, view-uri, funcții în afara migrării)
  IF EXISTS (SELECT 1 FROM pg_constraint k WHERE k.contype = 'f'
               AND k.confrelid IN (to_regclass('public.ctc_profiluri'), to_regclass('public.ctc_profil_versiuni'), to_regclass('public.ctc_profil_pozitii'),
                                   to_regclass('public.ctc_carte_configuratii'), to_regclass('public.ctc_carte_unitati'), to_regclass('public.ctc_pccvi_randuri'), to_regclass('public.ctc_pccvi_confirmari'))
               AND k.conrelid NOT IN (to_regclass('public.ctc_profil_versiuni'), to_regclass('public.ctc_profil_pozitii'), to_regclass('public.ctc_carte_configuratii')))
     OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite rw ON rw.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
                 WHERE d.refclassid = 'pg_class'::regclass
                   AND d.refobjid IN (to_regclass('public.ctc_profiluri'), to_regclass('public.ctc_profil_versiuni'), to_regclass('public.ctc_profil_pozitii'),
                                      to_regclass('public.ctc_carte_configuratii'), to_regclass('public.ctc_carte_unitati'), to_regclass('public.ctc_pccvi_randuri'), to_regclass('public.ctc_pccvi_confirmari'))
                   AND rw.ev_class IS DISTINCT FROM to_regclass('public.v_ctc_carte_schelet')) THEN
    RAISE EXCEPTION '20270122a revenire: alte obiecte (FK / view) depind de tabelele migrarii; nimic schimbat';
  END IF;
  -- view-ul, exact
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.v_ctc_carte_schelet') AND c.relkind = 'v' AND c.reloptions @> ARRAY['security_invoker=on']) THEN
    RAISE EXCEPTION '20270122a revenire: v_ctc_carte_schelet lipseste sau nu e security_invoker';
  END IF;
  -- trigger-ele exacte
  FOR r IN SELECT * FROM (VALUES
      ('ctc_carte_unitati', 'trg_ctc_unitate_garda', 'public.fn_ctc_unitate_garda()', 23),
      ('ctc_pccvi_randuri', 'trg_ctc_pccvi_garda', 'public.fn_ctc_pccvi_garda()', 23),
      ('ctc_carte_configuratii', 'trg_ctc_config_garda', 'public.fn_ctc_config_garda()', 23),
      ('ctc_pccvi_confirmari', 'trg_ctc_confirmare_garda', 'public.fn_ctc_confirmare_garda()', 23),
      ('ctc_carti', 'trg_ctc_carti_proiect_inghetat', 'public.fn_ctc_carti_proiect_inghetat()', 19),
      ('ctc_carte_configuratii', 'trg_ctc_configuratii_fara_stergere', 'public.fn_ctc_refuz_stergere()', 11),
      ('ctc_carte_configuratii', 'trg_ctc_configuratii_fara_truncate', 'public.fn_ctc_refuz_stergere()', 34),
      ('ctc_carte_unitati', 'trg_ctc_unitati_fara_stergere', 'public.fn_ctc_refuz_stergere()', 11),
      ('ctc_carte_unitati', 'trg_ctc_unitati_fara_truncate', 'public.fn_ctc_refuz_stergere()', 34),
      ('ctc_pccvi_randuri', 'trg_ctc_pccvi_fara_stergere', 'public.fn_ctc_refuz_stergere()', 11),
      ('ctc_pccvi_randuri', 'trg_ctc_pccvi_fara_truncate', 'public.fn_ctc_refuz_stergere()', 34)
    ) v(t, tg, fn, tip) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = to_regclass('public.' || r.t) AND tg.tgname = r.tg AND NOT tg.tgisinternal
                     AND tg.tgfoid = to_regprocedure(r.fn) AND tg.tgtype = r.tip AND tg.tgenabled = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0) THEN
      RAISE EXCEPTION '20270122a revenire: trigger-ul %.% nu e cel din 20270122a', r.t, r.tg;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid IN (
        to_regclass('public.ctc_profiluri'), to_regclass('public.ctc_profil_versiuni'), to_regclass('public.ctc_profil_pozitii'), to_regclass('public.ctc_carte_configuratii'),
        to_regclass('public.ctc_carte_unitati'), to_regclass('public.ctc_pccvi_randuri'), to_regclass('public.ctc_pccvi_confirmari'))) <> 10
     OR (SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_carti'::regclass AND NOT tgisinternal)
        IS DISTINCT FROM 'ctc_carti_updated_at, trg_ctc_carti_proiect_inghetat' THEN
    RAISE EXCEPTION '20270122a revenire: alte trigger-e pe tabelele migrarii / pe ctc_carti';
  END IF;
  -- detaliul livrat al funcțiilor, câmp cu câmp (aceleași expresii ca blocul AMPRENTA_L15 v1 / revenirea 20270111a)
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII 20270122a (generate de scripts/pglite/test_ctc_carte_schelet_local.mjs --scrie-detalii; corp_md5 = textul migrării)
      ('fn_ctc_drept(boolean)', 'fn_ctc_drept', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '124242759e54cc879530f250ad86f561')),
      ('fn_ctc_carte_drept(bigint,boolean)', 'fn_ctc_carte_drept', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '789f7a6b36a3743a8784fc5ced610583')),
      ('fn_ctc_config_optiuni()', 'fn_ctc_config_optiuni', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'caacf05cf59061a2beae3fd6907bd7fa')),
      ('fn_ctc_config_valori(text)', 'fn_ctc_config_valori', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text[]', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '9e2e128877fb216b3f6b7eeafba4ba86')),
      ('fn_ctc_pccvi_tipuri()', 'fn_ctc_pccvi_tipuri', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text[]', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'b21bcd9accdebd7ac28ad60880d57459')),
      ('fn_ctc_numerotare_valida(jsonb)', 'fn_ctc_numerotare_valida', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'e1d54ccfba379ae4e68a723123418c7d')),
      ('fn_ctc_volume_valide(text[])', 'fn_ctc_volume_valide', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'a78c4f2113958486460ba0bb36caf83a')),
      ('fn_ctc_segmente_valide(jsonb)', 'fn_ctc_segmente_valide', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '47c894f85c656f429e84829ea5ee8874')),
      ('fn_ctc_config_setari_valide(jsonb)', 'fn_ctc_config_setari_valide', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '75b62bcc77df98cd4445eddbb0e5c206')),
      ('fn_ctc_unitate_garda()', 'fn_ctc_unitate_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'da706120e1e99a10723a35726d92ee05')),
      ('fn_ctc_pccvi_garda()', 'fn_ctc_pccvi_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '70f1a21b7c6fcfa8ede21cce8d8f4623')),
      ('fn_ctc_config_garda()', 'fn_ctc_config_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'efe73cac2025c2b140990a7dd0e82784')),
      ('fn_ctc_confirmare_garda()', 'fn_ctc_confirmare_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '13886a6f89d03f506cef8d517044b8b8')),
      ('fn_ctc_carti_proiect_inghetat()', 'fn_ctc_carti_proiect_inghetat', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'd0483527fdb18f3fc0dbc955db93a410')),
      ('fn_ctc_refuz_stergere()', 'fn_ctc_refuz_stergere', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '35ca91725d3c96253a92557aabcbd5ba')),
      ('fn_ctc_config_noua(bigint,bigint,jsonb,text)', 'fn_ctc_config_noua', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_configuratii', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd58f73d505183b51655745d70227f1ca')),
      ('fn_ctc_unitate_adauga(bigint,text,text,text,text,text,integer,integer,jsonb,bigint,text)', 'fn_ctc_unitate_adauga', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_unitati', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd89a2915d63a97ef74a93b84818015c7')),
      ('fn_ctc_unitate_retrage(bigint,text)', 'fn_ctc_unitate_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_unitati', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'feb98eb8a54a49895b06ab654b3668b3')),
      ('fn_ctc_pccvi_rand_salveaza(bigint,text,text,text,boolean,text,text)', 'fn_ctc_pccvi_rand_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pccvi_randuri', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '5fc2dfe18d797c02b4de09dfc4ece97b')),
      ('fn_ctc_pccvi_amprenta(bigint)', 'fn_ctc_pccvi_amprenta', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'eb78ad16a7725bed026049130b64a60f')),
      ('fn_ctc_pccvi_confirma(bigint,text)', 'fn_ctc_pccvi_confirma', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pccvi_confirmari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '2486f93588ec9505531a4780003ae5ba'))
      -- <<< DETALII 20270122a
    ) v(fn, nume, livrat) LOOP
    IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = r.nume) <> 1
       OR to_regprocedure(r.fn) IS NULL THEN
      RAISE EXCEPTION '20270122a revenire: starea nu e cea din 20270122a (%: lipseste sau are supraincarcari)', r.nume;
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
      FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure(r.fn);
    SELECT string_agg(k || ': are ' || coalesce(v_are ->> k, 'LIPSESTE') || ', livrat ' || coalesce(r.livrat ->> k, 'LIPSESTE'), '; ' ORDER BY k COLLATE "C")
      INTO v_rau
      FROM (SELECT jsonb_object_keys(v_are) AS k UNION SELECT jsonb_object_keys(r.livrat)) c
     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);
    IF v_rau IS NOT NULL THEN
      RAISE EXCEPTION '20270122a revenire: starea nu e cea din 20270122a (%): %', r.nume, v_rau;
    END IF;
    -- nimic din afara migrării nu depinde de funcție (catalog: doar obiectele migrării; apeluri textuale în alte funcții)
    IF EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass AND d.refobjid = to_regprocedure(r.fn) AND d.deptype = 'n'
                 AND NOT (d.classid = 'pg_trigger'::regclass AND d.objid IN (SELECT tg.oid FROM pg_trigger tg WHERE tg.tgrelid IN (
                            to_regclass('public.ctc_carte_configuratii'), to_regclass('public.ctc_carte_unitati'), to_regclass('public.ctc_pccvi_randuri'),
                            to_regclass('public.ctc_pccvi_confirmari'), to_regclass('public.ctc_carti'))))
                 AND NOT (d.classid = 'pg_constraint'::regclass AND d.objid IN (SELECT k.oid FROM pg_constraint k WHERE k.conrelid IN (
                            to_regclass('public.ctc_profil_pozitii'), to_regclass('public.ctc_carte_configuratii'), to_regclass('public.ctc_carte_unitati'), to_regclass('public.ctc_pccvi_randuri'))))
                 AND NOT (d.classid = 'pg_policy'::regclass AND d.objid IN (SELECT pol.oid FROM pg_policy pol WHERE pol.polrelid IN (
                            to_regclass('public.ctc_profiluri'), to_regclass('public.ctc_profil_versiuni'), to_regclass('public.ctc_profil_pozitii'), to_regclass('public.ctc_carte_configuratii'),
                            to_regclass('public.ctc_carte_unitati'), to_regclass('public.ctc_pccvi_randuri'), to_regclass('public.ctc_pccvi_confirmari'))))
                 AND NOT (d.classid = 'pg_rewrite'::regclass AND d.objid IN (SELECT rw.oid FROM pg_rewrite rw WHERE rw.ev_class = to_regclass('public.v_ctc_carte_schelet')))
                 AND NOT (d.classid = 'pg_proc'::regclass AND d.objid IN (SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_proprii))))
       OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                     AND NOT (n.nspname = 'public' AND p.proname = ANY (v_proprii))
                     AND p.prosrc ~ ('[[:<:]]' || r.nume || '[[:>:]]')) THEN
      RAISE EXCEPTION '20270122a revenire: alte obiecte depind de functia %', r.nume;
    END IF;
  END LOOP;
END $stare$;

-- ordinea inversă a migrării: view-ul, RPC-urile care întorc tipul-rând al unui tabel nou (depind de tabel), tabelele (copiii întâi),
-- apoi restul funcțiilor (amprenta, gărzile, validatoarele, dreptul)
DROP VIEW public.v_ctc_carte_schelet;
DROP TRIGGER trg_ctc_carti_proiect_inghetat ON public.ctc_carti;
DROP FUNCTION public.fn_ctc_carti_proiect_inghetat();
DROP FUNCTION public.fn_ctc_pccvi_confirma(bigint, text);
DROP FUNCTION public.fn_ctc_pccvi_rand_salveaza(bigint, text, text, text, boolean, text, text);
DROP FUNCTION public.fn_ctc_unitate_retrage(bigint, text);
DROP FUNCTION public.fn_ctc_unitate_adauga(bigint, text, text, text, text, text, integer, integer, jsonb, bigint, text);
DROP FUNCTION public.fn_ctc_config_noua(bigint, bigint, jsonb, text);
DROP TABLE public.ctc_pccvi_confirmari;
DROP TABLE public.ctc_pccvi_randuri;
DROP TABLE public.ctc_carte_unitati;
DROP TABLE public.ctc_carte_configuratii;
DROP TABLE public.ctc_profil_pozitii;
DROP TABLE public.ctc_profil_versiuni;
DROP TABLE public.ctc_profiluri;
DROP FUNCTION public.fn_ctc_pccvi_amprenta(bigint);
DROP FUNCTION public.fn_ctc_refuz_stergere();
DROP FUNCTION public.fn_ctc_confirmare_garda();
DROP FUNCTION public.fn_ctc_config_garda();
DROP FUNCTION public.fn_ctc_pccvi_garda();
DROP FUNCTION public.fn_ctc_unitate_garda();
DROP FUNCTION public.fn_ctc_config_setari_valide(jsonb);
DROP FUNCTION public.fn_ctc_segmente_valide(jsonb);
DROP FUNCTION public.fn_ctc_volume_valide(text[]);
DROP FUNCTION public.fn_ctc_numerotare_valida(jsonb);
DROP FUNCTION public.fn_ctc_pccvi_tipuri();
DROP FUNCTION public.fn_ctc_config_valori(text);
DROP FUNCTION public.fn_ctc_config_optiuni();
DROP FUNCTION public.fn_ctc_carte_drept(bigint, boolean);
DROP FUNCTION public.fn_ctc_drept(boolean);

DO $post$
DECLARE v_rau text;
  -- funcțiile fn_ctc_ străine, EXACT după nume (aceeași listă ca în migrare): rămân
  v_straine constant text[] := ARRAY['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
                                     'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage'];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
              AND (c.relname LIKE 'ctc\_profil%' OR c.relname LIKE 'ctc\_carte\_%' OR c.relname LIKE 'ctc\_pccvi%' OR c.relname = 'v_ctc_carte_schelet'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine))
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polname LIKE 'ctc\_profil%' OR p.polname LIKE 'ctc\_carte\_%' OR p.polname LIKE 'ctc\_pccvi%')
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_ctc\_%') THEN
    RAISE EXCEPTION '20270122a revenire post: au ramas obiecte';
  END IF;
  -- felia S2b (20270121a) e încă acolo: rubrica și cele 3 funcții ale ei (revenirea nu le atinge)
  IF to_regclass('public.ctc_responsabili') IS NULL OR to_regprocedure('public.fn_ctc_responsabil_adauga(integer, date, text)') IS NULL
     OR to_regprocedure('public.fn_ctc_responsabil_retrage(bigint, text)') IS NULL OR to_regprocedure('public.fn_sud_drept_buletine(bigint)') IS NULL THEN
    RAISE EXCEPTION '20270122a revenire post: obiectele 20270121a (S2b) lipsesc';
  END IF;
  -- tabelele vechi CTC și fn_ctc_autorizatii_* neatinse: ctc_carti există, cu trigger-ul lui
  SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) INTO v_rau FROM pg_trigger WHERE tgrelid = 'public.ctc_carti'::regclass AND NOT tgisinternal;
  IF v_rau IS DISTINCT FROM 'ctc_carti_updated_at' THEN RAISE EXCEPTION '20270122a revenire post: triggerele ctc_carti: %', v_rau; END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270122a_ctc_carte_schelet_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270122a revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270122a revenire: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
