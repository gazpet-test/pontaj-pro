-- Revenire 20270126a_ctc_wps_sudori. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Scoate EXACT ce a pus migrarea: cele 8 tabele ctc_proceduri_sudare / ctc_wps_wpqr / ctc_poansoane / ctc_autorizatii_domeniu / ctc_sudura_executii /
--   ctc_sudura_sudori / ctc_sudare_intentii / ctc_sudare_istoric (cu politicile, trigger-ele, indexurile și secvențele lor), cele 32 de funcții (v_proprii),
--   iar pe ctc_registru_semnaturi (S0b, 20270123a): trigger-ul trg_ctc_semnatari_titular și CHECK-ul ctc_registru_semnaturi_hr_decizie_ck — refăcând EXACT
--   CHECK-ul rezervat din 20270123a (ctc_registru_semnaturi_hr_decizie_s9a_ck: hr_decizie_id IS NULL). NU atinge S0a / S0b în rest, S2b, HR, Izometria.
-- Refuz pe date (L14): orice rând în tabelele S9a SAU orice bifă din registru cu hr_decizie_id completat = refuz, nimic schimbat (CHECK-ul S0b nu le-ar
--   accepta; golirea e o decizie separată).
-- Starea EXACTĂ a migrării e verificată sub lock: tabelele (RLS, proprietar, drepturi, politica), detaliul celor 32 de funcții, trigger-ele exacte, indexurile,
--   CHECK-ul nou pe ctc_registru_semnaturi și că nimic din afara migrării nu depinde de obiectele ei; altă stare = refuz cu câmpul care diferă.
-- Porțile Izometriei: ritualul docs/izometrie/PORTI_REGULA.md (PRE verde = starea lăsată de migrare, schimbarea, ștampilele calculate, POST).
-- ORDINEA: întâi UI-ul (filele „WPS și sudori” și „Semnatari”; fără BD ecranul arată „încă neactiv”), apoi această revenire. S0b se poate reveni DOAR după.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270126a_ctc_wps_sudori_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270126120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe cele 8 tabele noi și pe ctc_registru_semnaturi; ocupat = 55P03 imediat, nimic schimbat; ÎNAINTEA verificărilor de
--   date (L14). Probe: scripts/pglite/test_ctc_wps_sudori_local.mjs.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270126a_ctc_wps_sudori_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270126a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270126a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270126a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270126a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270126a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.ctc_proceduri_sudare') IS NULL OR to_regclass('public.ctc_wps_wpqr') IS NULL OR to_regclass('public.ctc_poansoane') IS NULL
     OR to_regclass('public.ctc_autorizatii_domeniu') IS NULL OR to_regclass('public.ctc_sudura_executii') IS NULL OR to_regclass('public.ctc_sudura_sudori') IS NULL
     OR to_regclass('public.ctc_sudare_intentii') IS NULL OR to_regclass('public.ctc_sudare_istoric') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ctc_registru_semnaturi'::regclass AND k.conname = 'ctc_registru_semnaturi_hr_decizie_ck') THEN
    RAISE EXCEPTION '20270126a revenire: lipseste un tabel al migrarii / CHECK-ul nou de pe ctc_registru_semnaturi; nimic schimbat';
  END IF;
  -- IZO PRE (docs/izometrie/PORTI_REGULA.md): porțile verzi înaintea primei schimbări
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270126a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

LOCK TABLE public.ctc_proceduri_sudare, public.ctc_wps_wpqr, public.ctc_poansoane, public.ctc_autorizatii_domeniu, public.ctc_sudura_executii, public.ctc_sudura_sudori,
  public.ctc_sudare_intentii, public.ctc_sudare_istoric, public.ctc_registru_semnaturi IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE v_rau text; v_date bigint; r record; v_are jsonb;
  -- funcțiile migrării, EXACT după nume (dependențele dintre ele sunt permise; orice altă funcție nu)
  v_proprii constant text[] := ARRAY['fn_ctc_sudare_optiuni', 'fn_ctc_poansoane_parseaza', 'fn_ctc_sudare_procedura_garda', 'fn_ctc_sudare_wps_wpqr_garda',
                                     'fn_ctc_sudare_poanson_garda', 'fn_ctc_sudare_domeniu_garda', 'fn_ctc_sudare_executie_garda', 'fn_ctc_sudare_sudor_garda',
                                     'fn_ctc_sudare_intentie_garda', 'fn_ctc_sudare_istoric_scrie', 'fn_ctc_sudare_refuz_stergere', 'fn_ctc_sudare_intentie',
                                     'fn_ctc_titulari_perioade_interne', 'fn_ctc_titulari_interne', 'fn_ctc_procedura_adauga', 'fn_ctc_procedura_scan',
                                     'fn_ctc_procedura_retrage', 'fn_ctc_poanson_adauga', 'fn_ctc_poanson_inchide', 'fn_ctc_poanson_retrage', 'fn_ctc_domeniu_confirma',
                                     'fn_ctc_executie_salveaza', 'fn_ctc_executie_retrage', 'fn_ctc_sudor_adauga', 'fn_ctc_sudor_retrage', 'fn_ctc_sudori_persoane',
                                     'fn_ctc_sudori_propune', 'fn_ctc_sudori_verificare', 'fn_ctc_titulari', 'fn_ctc_semnatari_perioade', 'fn_ctc_semnatari_verifica',
                                     'fn_ctc_semnatari_titular_garda'];
  v_tabele constant text[] := ARRAY['ctc_proceduri_sudare', 'ctc_wps_wpqr', 'ctc_poansoane', 'ctc_autorizatii_domeniu', 'ctc_sudura_executii', 'ctc_sudura_sudori',
                                    'ctc_sudare_intentii', 'ctc_sudare_istoric'];
BEGIN
  -- date (L14): revenirea nu le pierde în tăcere
  SELECT (SELECT count(*) FROM public.ctc_proceduri_sudare) + (SELECT count(*) FROM public.ctc_wps_wpqr) + (SELECT count(*) FROM public.ctc_poansoane)
       + (SELECT count(*) FROM public.ctc_autorizatii_domeniu) + (SELECT count(*) FROM public.ctc_sudura_executii) + (SELECT count(*) FROM public.ctc_sudura_sudori)
       + (SELECT count(*) FROM public.ctc_sudare_intentii) + (SELECT count(*) FROM public.ctc_sudare_istoric) INTO v_date;
  IF v_date > 0 THEN
    RAISE EXCEPTION '20270126a revenire: exista % randuri in tabelele S9a (proceduri / poansoane / domenii / executii / sudori / chei / istoric); golirea lor e o decizie separata; nimic schimbat', v_date;
  END IF;
  SELECT count(*) INTO v_date FROM public.ctc_registru_semnaturi WHERE hr_decizie_id IS NOT NULL;
  IF v_date > 0 THEN
    RAISE EXCEPTION '20270126a revenire: exista % bife in registru cu hr_decizie_id; CHECK-ul S0b nu le accepta; nimic schimbat', v_date;
  END IF;
  -- tabelele: RLS, proprietar, drepturi, politica (ca postcondiția migrării)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_proceduri_sudare', 'fn_ctc_drept(false)'), ('ctc_wps_wpqr', 'fn_ctc_drept(false)'), ('ctc_poansoane', 'fn_ctc_drept(false)'),
      ('ctc_autorizatii_domeniu', 'fn_ctc_drept(false)'),
      ('ctc_sudura_executii', '(fn_ctc_drept(false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_sudura_sudori', '(fn_ctc_drept(false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_sudare_intentii', '((creat_de = auth.uid()) AND fn_ctc_drept(false))'),
      ('ctc_sudare_istoric', '(fn_ctc_drept(false) AND ((proiect_id IS NULL) OR fn_executie_proiect_permis(proiect_id, false)))')) v(t, pol) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || r.t) AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity
                     AND pg_get_userbyid(c.relowner) = 'postgres'
                     AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                   || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                              FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                         = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE')
       OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t)) <> 1
       OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) AND p.polname = r.t || '_select' AND p.polcmd::text = 'r'
                        AND p.polpermissive AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL
                        AND pg_get_expr(p.polqual, p.polrelid) = r.pol) THEN
      RAISE EXCEPTION '20270126a revenire: starea nu e cea din 20270126a (tabelul %: RLS / proprietar / drepturi / politica)', r.t;
    END IF;
  END LOOP;
  -- nimic străin nu depinde de tabelele noi (FK-uri din alte tabele, view-uri)
  IF EXISTS (SELECT 1 FROM pg_constraint k WHERE k.contype = 'f' AND k.confrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))
               AND NOT (k.conrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))
     OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite rw ON rw.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
                 WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))) THEN
    RAISE EXCEPTION '20270126a revenire: alte obiecte (FK / view) depind de tabelele migrarii; nimic schimbat';
  END IF;
  -- trigger-ele exacte (tabelele noi + garda titularului de pe ctc_registru_semnaturi)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_proceduri_sudare', 'trg_ctc_sudare_procedura_garda', 'public.fn_ctc_sudare_procedura_garda()', 23),
      ('ctc_wps_wpqr', 'trg_ctc_sudare_wps_wpqr_garda', 'public.fn_ctc_sudare_wps_wpqr_garda()', 23),
      ('ctc_poansoane', 'trg_ctc_sudare_poanson_garda', 'public.fn_ctc_sudare_poanson_garda()', 23),
      ('ctc_autorizatii_domeniu', 'trg_ctc_sudare_domeniu_garda', 'public.fn_ctc_sudare_domeniu_garda()', 23),
      ('ctc_sudura_executii', 'trg_ctc_sudare_executie_garda', 'public.fn_ctc_sudare_executie_garda()', 23),
      ('ctc_sudura_sudori', 'trg_ctc_sudare_sudor_garda', 'public.fn_ctc_sudare_sudor_garda()', 23),
      ('ctc_sudare_intentii', 'trg_ctc_sudare_intentie_garda', 'public.fn_ctc_sudare_intentie_garda()', 23),
      ('ctc_proceduri_sudare', 'trg_ctc_sudare_istoric_procedura', 'public.fn_ctc_sudare_istoric_scrie()', 17),
      ('ctc_poansoane', 'trg_ctc_sudare_istoric_poanson', 'public.fn_ctc_sudare_istoric_scrie()', 17),
      ('ctc_sudura_executii', 'trg_ctc_sudare_istoric_executie', 'public.fn_ctc_sudare_istoric_scrie()', 17),
      ('ctc_sudura_sudori', 'trg_ctc_sudare_istoric_sudor', 'public.fn_ctc_sudare_istoric_scrie()', 17),
      ('ctc_proceduri_sudare', 'trg_ctc_sudare_proceduri_fara_stergere', 'public.fn_ctc_sudare_refuz_stergere()', 11),
      ('ctc_proceduri_sudare', 'trg_ctc_sudare_proceduri_fara_truncate', 'public.fn_ctc_sudare_refuz_stergere()', 34),
      ('ctc_wps_wpqr', 'trg_ctc_sudare_wps_wpqr_fara_stergere', 'public.fn_ctc_sudare_refuz_stergere()', 11),
      ('ctc_wps_wpqr', 'trg_ctc_sudare_wps_wpqr_fara_truncate', 'public.fn_ctc_sudare_refuz_stergere()', 34),
      ('ctc_poansoane', 'trg_ctc_sudare_poansoane_fara_stergere', 'public.fn_ctc_sudare_refuz_stergere()', 11),
      ('ctc_poansoane', 'trg_ctc_sudare_poansoane_fara_truncate', 'public.fn_ctc_sudare_refuz_stergere()', 34),
      ('ctc_autorizatii_domeniu', 'trg_ctc_sudare_domeniu_fara_stergere', 'public.fn_ctc_sudare_refuz_stergere()', 11),
      ('ctc_autorizatii_domeniu', 'trg_ctc_sudare_domeniu_fara_truncate', 'public.fn_ctc_sudare_refuz_stergere()', 34),
      ('ctc_sudura_executii', 'trg_ctc_sudare_executii_fara_stergere', 'public.fn_ctc_sudare_refuz_stergere()', 11),
      ('ctc_sudura_executii', 'trg_ctc_sudare_executii_fara_truncate', 'public.fn_ctc_sudare_refuz_stergere()', 34),
      ('ctc_sudura_sudori', 'trg_ctc_sudare_sudori_fara_stergere', 'public.fn_ctc_sudare_refuz_stergere()', 11),
      ('ctc_sudura_sudori', 'trg_ctc_sudare_sudori_fara_truncate', 'public.fn_ctc_sudare_refuz_stergere()', 34),
      ('ctc_sudare_intentii', 'trg_ctc_sudare_intentii_fara_stergere', 'public.fn_ctc_sudare_refuz_stergere()', 11),
      ('ctc_sudare_intentii', 'trg_ctc_sudare_intentii_fara_truncate', 'public.fn_ctc_sudare_refuz_stergere()', 34),
      ('ctc_sudare_istoric', 'trg_ctc_sudare_istoric_fara_modificare', 'public.fn_ctc_sudare_refuz_stergere()', 27),
      ('ctc_sudare_istoric', 'trg_ctc_sudare_istoric_fara_truncate', 'public.fn_ctc_sudare_refuz_stergere()', 34),
      ('ctc_registru_semnaturi', 'trg_ctc_semnatari_titular', 'public.fn_ctc_semnatari_titular_garda()', 7)
    ) v(t, tg, fn, tip) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = to_regclass('public.' || r.t) AND tg.tgname = r.tg AND NOT tg.tgisinternal
                     AND tg.tgfoid = to_regprocedure(r.fn) AND tg.tgtype = r.tip AND tg.tgenabled::text = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0
                     AND coalesce(array_length(tg.tgattr::int2[], 1), 0) = 0) THEN
      RAISE EXCEPTION '20270126a revenire: trigger-ul %.% nu e cel din 20270126a', r.t, r.tg;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))) <> 27
     OR (SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_registru_semnaturi'::regclass AND NOT tgisinternal)
        IS DISTINCT FROM 'trg_ctc_registru_semn_garda, trg_ctc_registru_semnaturi_fara_stergere, trg_ctc_registru_semnaturi_fara_truncate, trg_ctc_semnatari_titular' THEN
    RAISE EXCEPTION '20270126a revenire: alte trigger-e pe tabelele migrarii / pe ctc_registru_semnaturi';
  END IF;
  -- CHECK-ul nou de pe ctc_registru_semnaturi e EXACT cel livrat, iar cel rezervat S0b lipsește (altfel revenirea ar reface peste altă stare)
  IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_registru_semnaturi'::regclass AND k.conname = 'ctc_registru_semnaturi_hr_decizie_ck' AND k.contype = 'c')
       IS DISTINCT FROM 'CHECK (((hr_decizie_id IS NULL) OR ((employee_id IS NOT NULL) AND (rol = ANY (ARRAY[''rte''::text, ''rts''::text, ''sef_santier''::text])))))'
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ctc_registru_semnaturi'::regclass AND k.conname = 'ctc_registru_semnaturi_hr_decizie_s9a_ck') THEN
    RAISE EXCEPTION '20270126a revenire: CHECK-ul ctc_registru_semnaturi.ctc_registru_semnaturi_hr_decizie_ck nu e cel din 20270126a';
  END IF;
  -- indexurile EXACTE ale tabelelor noi
  IF (SELECT string_agg(pg_get_indexdef(i.indexrelid), ' | ' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C") FROM pg_index i
       WHERE i.indrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t)))
     IS DISTINCT FROM 'CREATE INDEX ctc_poansoane_cod_ix ON public.ctc_poansoane USING btree (cod, de_la) WHERE (stare = ''activa''::text) | CREATE INDEX ctc_sudare_istoric_rand_ix ON public.ctc_sudare_istoric USING btree (tabel, rand_id, id) | CREATE INDEX ctc_sudura_executii_tronson_ix ON public.ctc_sudura_executii USING btree (proiect_id, tronson_id, id) | CREATE UNIQUE INDEX ctc_autorizatii_domeniu_activa_uq ON public.ctc_autorizatii_domeniu USING btree (autorizatie_id) WHERE (stare = ''activa''::text) | CREATE UNIQUE INDEX ctc_autorizatii_domeniu_pkey ON public.ctc_autorizatii_domeniu USING btree (id) | CREATE UNIQUE INDEX ctc_autorizatii_domeniu_versiune_uq ON public.ctc_autorizatii_domeniu USING btree (autorizatie_id, versiune) | CREATE UNIQUE INDEX ctc_poansoane_pkey ON public.ctc_poansoane USING btree (id) | CREATE UNIQUE INDEX ctc_proceduri_sudare_cheie_uq ON public.ctc_proceduri_sudare USING btree (tip, lower(numar), revizie) WHERE (stare = ''activa''::text) | CREATE UNIQUE INDEX ctc_proceduri_sudare_id_tip_uq ON public.ctc_proceduri_sudare USING btree (id, tip) | CREATE UNIQUE INDEX ctc_proceduri_sudare_pkey ON public.ctc_proceduri_sudare USING btree (id) | CREATE UNIQUE INDEX ctc_sudare_intentii_pkey ON public.ctc_sudare_intentii USING btree (cheie) | CREATE UNIQUE INDEX ctc_sudare_istoric_pkey ON public.ctc_sudare_istoric USING btree (id) | CREATE UNIQUE INDEX ctc_sudura_executii_cheie_uq ON public.ctc_sudura_executii USING btree (sudura_id, remediere) WHERE (stare = ''activa''::text) | CREATE UNIQUE INDEX ctc_sudura_executii_pkey ON public.ctc_sudura_executii USING btree (id) | CREATE UNIQUE INDEX ctc_sudura_sudori_angajat_uq ON public.ctc_sudura_sudori USING btree (executie_id, employee_id) WHERE ((stare = ''activa''::text) AND (employee_id IS NOT NULL)) | CREATE UNIQUE INDEX ctc_sudura_sudori_extern_uq ON public.ctc_sudura_sudori USING btree (executie_id, extern_id) WHERE ((stare = ''activa''::text) AND (extern_id IS NOT NULL)) | CREATE UNIQUE INDEX ctc_sudura_sudori_pkey ON public.ctc_sudura_sudori USING btree (id) | CREATE UNIQUE INDEX ctc_wps_wpqr_pk ON public.ctc_wps_wpqr USING btree (wps_id, wpqr_id)' THEN  -- INDEXURI_20270126a
    RAISE EXCEPTION '20270126a revenire: indexurile tabelelor S9a nu sunt cele livrate';
  END IF;
  -- detaliul livrat al funcțiilor, câmp cu câmp
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII 20270126a (generate de scripts/pglite/test_ctc_wps_sudori_local.mjs --scrie-detalii; corp_md5 = textul migrării)
      ('fn_ctc_sudare_optiuni()', 'fn_ctc_sudare_optiuni', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '7c5544a407e0c1d32ca97665f3cb8021')),
      ('fn_ctc_poansoane_parseaza(text)', 'fn_ctc_poansoane_parseaza', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text[]', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'f4b722df5df6d79d56875fe6316805e8')),
      ('fn_ctc_sudare_procedura_garda()', 'fn_ctc_sudare_procedura_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '55d2b9c152a0a595a98c70e273aa95d1')),
      ('fn_ctc_sudare_wps_wpqr_garda()', 'fn_ctc_sudare_wps_wpqr_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'c09c42ee23a7d5e5e76887c74b5f9aa7')),
      ('fn_ctc_sudare_poanson_garda()', 'fn_ctc_sudare_poanson_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '9ae0ae271d9b0ea48807f8c2c536609f')),
      ('fn_ctc_sudare_domeniu_garda()', 'fn_ctc_sudare_domeniu_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'bb13e267e823453b519f7524c6586ed0')),
      ('fn_ctc_sudare_executie_garda()', 'fn_ctc_sudare_executie_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'fab4c7397072b354bf2d44ffa881072e')),
      ('fn_ctc_sudare_sudor_garda()', 'fn_ctc_sudare_sudor_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'f6d37fcbcd5d4368c415b0d009398d6b')),
      ('fn_ctc_sudare_intentie_garda()', 'fn_ctc_sudare_intentie_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'a65f8b7171440053422798985322feaa')),
      ('fn_ctc_sudare_istoric_scrie()', 'fn_ctc_sudare_istoric_scrie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '385166d66dbc63b94bb466f01900292a')),
      ('fn_ctc_sudare_refuz_stergere()', 'fn_ctc_sudare_refuz_stergere', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '1587ea752abc1cebe152228d248c8dd1')),
      ('fn_ctc_sudare_intentie(uuid,text,text)', 'fn_ctc_sudare_intentie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'bigint', 'acl', 'postgres:EXECUTE', 'corp_md5', '85ebe2dfc2481d028a8ce4f15f6a1f1c')),
      ('fn_ctc_titulari_perioade_interne(bigint)', 'fn_ctc_titulari_perioade_interne', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'TABLE(rol text, sursa text, employee_id integer, hr_decizie_id bigint, tip_cod text, de_la date, pana_la date, perioada_sigura boolean)', 'acl', 'postgres:EXECUTE', 'corp_md5', '18032f811621875e2dcf5581bb413450')),
      ('fn_ctc_titulari_interne(bigint,text,date)', 'fn_ctc_titulari_interne', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'TABLE(rol text, sursa text, employee_id integer, hr_decizie_id bigint, tip_cod text, de_la date, pana_la date, perioada_sigura boolean)', 'acl', 'postgres:EXECUTE', 'corp_md5', '0b234296ec408a5a6c7c41e9a92fa91b')),
      ('fn_ctc_procedura_adauga(uuid,text,text,text,date,date,boolean,text[],text[],numeric,numeric,numeric,numeric,text[],text[],bigint[],text)', 'fn_ctc_procedura_adauga', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_proceduri_sudare', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '198f8545785018447c410dc620624f0b')),
      ('fn_ctc_procedura_scan(uuid,bigint,text)', 'fn_ctc_procedura_scan', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_proceduri_sudare', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '97f0f2791e0cdbe3d40573bbf2a2bb0a')),
      ('fn_ctc_procedura_retrage(uuid,bigint,text)', 'fn_ctc_procedura_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_proceduri_sudare', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'ce19d3174be5b26280811e0cafcb88ef')),
      ('fn_ctc_poanson_adauga(uuid,text,integer,bigint,date,date)', 'fn_ctc_poanson_adauga', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_poansoane', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '8f8e9033c14cdff67b597a7c6c8ab7ec')),
      ('fn_ctc_poanson_inchide(uuid,bigint,date)', 'fn_ctc_poanson_inchide', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_poansoane', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '3a3bfe0eb9ab50f6c611f558b3e80cbf')),
      ('fn_ctc_poanson_retrage(uuid,bigint,text)', 'fn_ctc_poanson_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_poansoane', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'e625773fda939ce4c67089d394d5b4be')),
      ('fn_ctc_domeniu_confirma(uuid,bigint,text[],numeric,numeric,numeric,numeric,integer,text,text)', 'fn_ctc_domeniu_confirma', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_autorizatii_domeniu', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '7851d7acf68432c3879b6f55b6105a22')),
      ('fn_ctc_executie_salveaza(uuid,bigint,integer,date,bigint,text[],numeric,numeric,text,integer,text)', 'fn_ctc_executie_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_sudura_executii', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'b1c0ce15b1f4fbad37b3f15be7611455')),
      ('fn_ctc_executie_retrage(uuid,bigint,text)', 'fn_ctc_executie_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_sudura_executii', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'aafcc4b7e64451c45d8925e84782e3af')),
      ('fn_ctc_sudor_adauga(uuid,bigint,integer,bigint,bigint,bigint)', 'fn_ctc_sudor_adauga', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_sudura_sudori', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '3fa376bac721907e3d8cf7fed907a456')),
      ('fn_ctc_sudor_retrage(uuid,bigint,text)', 'fn_ctc_sudor_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_sudura_sudori', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '98e52ba3db1528e522f2f3380e5472f9')),
      ('fn_ctc_sudori_persoane()', 'fn_ctc_sudori_persoane', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'TABLE(employee_id integer, extern_id bigint, nume text, firma text, autorizatii jsonb, poansoane jsonb)', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '395cc90fcc51fb85ea2b530ba01528fa')),
      ('fn_ctc_sudori_propune(bigint,bigint,bigint,integer)', 'fn_ctc_sudori_propune', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'TABLE(sudura_id bigint, tronson_id bigint, nr integer, sufix text, stare_sudura text, data_sudura date, poanson_brut text, coduri text[], executie_id bigint, remediere smallint, data_referinta date, propuneri jsonb)', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'edbfb92344d2b056a1f9adc0e42f1f5c')),
      ('fn_ctc_sudori_verificare(bigint,bigint,bigint,integer)', 'fn_ctc_sudori_verificare', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'TABLE(executie_id bigint, sudura_id bigint, tronson_id bigint, nr integer, sufix text, remediere smallint, data_executie date, sudor_id bigint, employee_id integer, extern_id bigint, titular text, autorizatie_id bigint, verificari jsonb, rezultat text)', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'f7f83095f3152f98116f043052de86bf')),
      ('fn_ctc_titulari(bigint,text,date)', 'fn_ctc_titulari', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'TABLE(rol text, sursa text, employee_id integer, nume text, hr_decizie_id bigint, tip_cod text, de_la date, pana_la date, perioada_sigura boolean)', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd3c6b20868cc99099964d730ade4dddb')),
      ('fn_ctc_semnatari_perioade(bigint)', 'fn_ctc_semnatari_perioade', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'TABLE(rol text, sursa text, employee_id integer, nume text, hr_decizie_id bigint, tip_cod text, de_la date, pana_la date, perioada_sigura boolean)', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'e24022ffc46c55c8cb1ca924b4279998')),
      ('fn_ctc_semnatari_verifica(bigint)', 'fn_ctc_semnatari_verifica', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'TABLE(semnatura_id bigint, document_id bigint, rol text, employee_id integer, extern_nume text, data_semnare date, hr_decizie_id bigint, rezultat text, motiv text, titulari jsonb)', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '0a6262c41e781ba85c40b3fc93b35e71')),
      ('fn_ctc_semnatari_titular_garda()', 'fn_ctc_semnatari_titular_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '4d9d4df87a65c7c529084d7280e5e795'))
      -- <<< DETALII 20270126a
    ) v(fn, nume, livrat) LOOP
    IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = r.nume) <> 1
       OR to_regprocedure(r.fn) IS NULL THEN
      RAISE EXCEPTION '20270126a revenire: starea nu e cea din 20270126a (%: lipseste sau are supraincarcari)', r.nume;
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
      RAISE EXCEPTION '20270126a revenire: starea nu e cea din 20270126a (%): %', r.nume, v_rau;
    END IF;
    -- nimic din afara migrării nu depinde de funcție (catalog: doar obiectele migrării; apeluri textuale în alte funcții)
    IF EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass AND d.refobjid = to_regprocedure(r.fn) AND d.deptype = 'n'
                 AND NOT (d.classid = 'pg_trigger'::regclass AND d.objid IN (SELECT tg.oid FROM pg_trigger tg WHERE tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))
                            OR (tg.tgrelid = 'public.ctc_registru_semnaturi'::regclass AND tg.tgname = 'trg_ctc_semnatari_titular')))
                 AND NOT (d.classid = 'pg_constraint'::regclass AND d.objid IN (SELECT k.oid FROM pg_constraint k WHERE k.conrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))
                 AND NOT (d.classid = 'pg_policy'::regclass AND d.objid IN (SELECT p.oid FROM pg_policy p WHERE p.polrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))
                 AND NOT (d.classid = 'pg_proc'::regclass AND d.objid IN (SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_proprii))))
       OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                     AND NOT (n.nspname = 'public' AND p.proname = ANY (v_proprii))
                     AND p.prosrc ~ ('[[:<:]]' || r.nume || '[[:>:]]')) THEN
      RAISE EXCEPTION '20270126a revenire: alte obiecte depind de functia %', r.nume;
    END IF;
  END LOOP;
END $stare$;

-- ordinea inversă a migrării: garda titularului și CHECK-ul de pe ctc_registru_semnaturi (CHECK-ul S0b refăcut), RPC-urile care întorc tipul-rând al unui
-- tabel nou, tabelele (copiii întâi), apoi restul funcțiilor (listele CHECK-urilor la urmă)
DROP TRIGGER trg_ctc_semnatari_titular ON public.ctc_registru_semnaturi;
DROP FUNCTION public.fn_ctc_semnatari_titular_garda();
ALTER TABLE public.ctc_registru_semnaturi DROP CONSTRAINT ctc_registru_semnaturi_hr_decizie_ck;
ALTER TABLE public.ctc_registru_semnaturi ADD CONSTRAINT ctc_registru_semnaturi_hr_decizie_s9a_ck CHECK (hr_decizie_id IS NULL);
DROP FUNCTION public.fn_ctc_semnatari_verifica(bigint);
DROP FUNCTION public.fn_ctc_semnatari_perioade(bigint);
DROP FUNCTION public.fn_ctc_titulari(bigint, text, date);
DROP FUNCTION public.fn_ctc_titulari_interne(bigint, text, date);
DROP FUNCTION public.fn_ctc_titulari_perioade_interne(bigint);
DROP FUNCTION public.fn_ctc_sudori_verificare(bigint, bigint, bigint, integer);
DROP FUNCTION public.fn_ctc_sudori_propune(bigint, bigint, bigint, integer);
DROP FUNCTION public.fn_ctc_sudori_persoane();
DROP FUNCTION public.fn_ctc_sudor_retrage(uuid, bigint, text);
DROP FUNCTION public.fn_ctc_sudor_adauga(uuid, bigint, integer, bigint, bigint, bigint);
DROP FUNCTION public.fn_ctc_executie_retrage(uuid, bigint, text);
DROP FUNCTION public.fn_ctc_executie_salveaza(uuid, bigint, integer, date, bigint, text[], numeric, numeric, text, integer, text);
DROP FUNCTION public.fn_ctc_domeniu_confirma(uuid, bigint, text[], numeric, numeric, numeric, numeric, integer, text, text);
DROP FUNCTION public.fn_ctc_poanson_retrage(uuid, bigint, text);
DROP FUNCTION public.fn_ctc_poanson_inchide(uuid, bigint, date);
DROP FUNCTION public.fn_ctc_poanson_adauga(uuid, text, integer, bigint, date, date);
DROP FUNCTION public.fn_ctc_procedura_retrage(uuid, bigint, text);
DROP FUNCTION public.fn_ctc_procedura_scan(uuid, bigint, text);
DROP FUNCTION public.fn_ctc_procedura_adauga(uuid, text, text, text, date, date, boolean, text[], text[], numeric, numeric, numeric, numeric, text[], text[], bigint[], text);
DROP TABLE public.ctc_sudura_sudori;
DROP TABLE public.ctc_sudura_executii;
DROP TABLE public.ctc_autorizatii_domeniu;
DROP TABLE public.ctc_poansoane;
DROP TABLE public.ctc_wps_wpqr;
DROP TABLE public.ctc_proceduri_sudare;
DROP TABLE public.ctc_sudare_intentii;
DROP TABLE public.ctc_sudare_istoric;
DROP FUNCTION public.fn_ctc_sudare_intentie(uuid, text, text);
DROP FUNCTION public.fn_ctc_sudare_refuz_stergere();
DROP FUNCTION public.fn_ctc_sudare_istoric_scrie();
DROP FUNCTION public.fn_ctc_sudare_intentie_garda();
DROP FUNCTION public.fn_ctc_sudare_sudor_garda();
DROP FUNCTION public.fn_ctc_sudare_executie_garda();
DROP FUNCTION public.fn_ctc_sudare_domeniu_garda();
DROP FUNCTION public.fn_ctc_sudare_poanson_garda();
DROP FUNCTION public.fn_ctc_sudare_wps_wpqr_garda();
DROP FUNCTION public.fn_ctc_sudare_procedura_garda();
DROP FUNCTION public.fn_ctc_poansoane_parseaza(text);
DROP FUNCTION public.fn_ctc_sudare_optiuni();

DO $post$
DECLARE v_rau text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
              AND (c.relname LIKE 'ctc\_proceduri\_sudare%' OR c.relname LIKE 'ctc\_wps\_wpqr%' OR c.relname LIKE 'ctc\_poansoane%'
                   OR c.relname LIKE 'ctc\_autorizatii\_domeniu%' OR c.relname LIKE 'ctc\_sudura\_%' OR c.relname LIKE 'ctc\_sudare\_%'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                 AND (p.proname LIKE 'fn\_ctc\_sudare\_%' OR p.proname LIKE 'fn\_ctc\_sudori\_%' OR p.proname LIKE 'fn\_ctc\_procedura\_%'
                      OR p.proname LIKE 'fn\_ctc\_poans%' OR p.proname LIKE 'fn\_ctc\_domeniu\_%' OR p.proname LIKE 'fn\_ctc\_executie\_%'
                      OR p.proname LIKE 'fn\_ctc\_sudor\_%' OR p.proname LIKE 'fn\_ctc\_titulari%' OR p.proname LIKE 'fn\_ctc\_semnatari\_%'))
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_ctc\_sudare\_%' OR tg.tgname = 'trg_ctc_semnatari_titular')
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conname = 'ctc_registru_semnaturi_hr_decizie_ck') THEN
    RAISE EXCEPTION '20270126a revenire post: au ramas obiecte';
  END IF;
  -- ctc_registru_semnaturi: EXACT ca în 20270123a (trigger-ele, CHECK-ul rezervat S9a)
  SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) INTO v_rau FROM pg_trigger WHERE tgrelid = 'public.ctc_registru_semnaturi'::regclass AND NOT tgisinternal;
  IF v_rau IS DISTINCT FROM 'trg_ctc_registru_semn_garda, trg_ctc_registru_semnaturi_fara_stergere, trg_ctc_registru_semnaturi_fara_truncate' THEN
    RAISE EXCEPTION '20270126a revenire post: triggerele ctc_registru_semnaturi: %', v_rau;
  END IF;
  IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_registru_semnaturi'::regclass
        AND k.conname = 'ctc_registru_semnaturi_hr_decizie_s9a_ck' AND k.contype = 'c' AND k.convalidated) IS DISTINCT FROM 'CHECK ((hr_decizie_id IS NULL))'
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_registru_semnaturi'::regclass AND k.contype = 'c') <> 7 THEN
    RAISE EXCEPTION '20270126a revenire post: CHECK-urile ctc_registru_semnaturi nu sunt cele din 20270123a';
  END IF;
  -- S0b (20270123a) e încă acolo, neatinsă: registrul și funcțiile lui
  IF to_regclass('public.ctc_registru_documente') IS NULL OR to_regprocedure('public.fn_ctc_registru_bifa(uuid, bigint, text, integer, text, date)') IS NULL THEN
    RAISE EXCEPTION '20270126a revenire post: obiectele 20270123a (S0b) lipsesc';
  END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (docs/izometrie/PORTI_REGULA.md)
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270126a revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270126a_ctc_wps_sudori_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270126a revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270126a revenire: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
