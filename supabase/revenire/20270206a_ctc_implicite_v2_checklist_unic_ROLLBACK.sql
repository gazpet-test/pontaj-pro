-- Revenire 20270206a_ctc_implicite_v2_checklist_unic. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Scoate TOT ce a făcut 20270206a: RPC-ul de completare (fn_ctc_checklist_completeaza), indexul unic al checklist-ului, vederea implicitelor active, rândul v2
--   al implicitelor (seed-ul acestei migrări), coloana `versiune` (PK înapoi pe profil_versiune_id) și pune la loc corpul 20270204b al fn_ctc_carte_creeaza
--   (VERBATIM; md5 b0f089e2cce499439a064635ffb5fb68, din blocul DETALII al revenirii 20270204b) cu comentariul lui. Nu atinge cărțile, configurațiile create
--   din implicitele v2 (rămân: sunt date S0a ale cărții, cu motivul lor), checklist-urile completate prin RPC (rândurile rămân), 20270204b, S0a, S4a.
-- Refuz pe date (L14), nimic schimbat: implicitele nu sunt EXACT v1 (seed-ul 20270204b) + v2 (seed-ul 20270206a) — versiuni noi dintr-o migrare ulterioară
--   se revin întâi ele; structura tabelelor / vederea / indexul / detaliul funcțiilor nu sunt cele livrate; alte obiecte depind de obiectele 20270206a.
-- Singura ștergere de rând: rândul v2 (seed-ul propriu), sub ACCESS EXCLUSIVE, cu trigger-ul de refuz SCOS și REPUS identic (DROP / CREATE TRIGGER, nu
--   DISABLE); postcondiția verifică trigger-ul exact. Niciun UPDATE.
-- IZO_PORTI: neatins — revenirea atinge doar ctc_config_implicite / v_ctc_config_implicite_active / fn_ctc_carte_creeaza / fn_ctc_checklist_completeaza /
--   indexul ctc_documente_carte_template_unitate_uq; nimic izo_* / executie_* / storage.
-- ORDINEA: întâi UI-ul (PR-ul de ecran revenit: completarea checklist-ului pe inserarea directă, implicitele citite din tabel), apoi această revenire.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270206a_ctc_implicite_v2_checklist_unic_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270206120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe ctc_config_implicite (ALTER TABLE) și pe ctc_documente_carte (DROP INDEX), ÎNAINTEA verificărilor de date; ocupat =
--   55P03 imediat, nimic schimbat. Probe: scripts/pglite/test_ctc_implicite_v2_local.mjs.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270206a_ctc_implicite_v2_checklist_unic_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270206a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270206a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270206a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270206a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270206a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('public.fn_ctc_checklist_completeaza(bigint, jsonb)') IS NULL OR to_regclass('public.v_ctc_config_implicite_active') IS NULL
     OR to_regclass('public.ctc_documente_carte_template_unitate_uq') IS NULL OR to_regclass('public.ctc_config_implicite') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ctc_config_implicite'::regclass AND a.attname = 'versiune' AND NOT a.attisdropped)
     OR to_regprocedure('public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[])') IS NULL THEN
    RAISE EXCEPTION '20270206a revenire: migrarea 20270206a nu e aplicata (lipsesc RPC-ul / vederea / indexul / coloana versiune); nimic schimbat';
  END IF;
END $pre$;

LOCK TABLE public.ctc_config_implicite, public.ctc_documente_carte IN ACCESS EXCLUSIVE MODE NOWAIT;

-- definiția LIVRATĂ a vederii (textul din migrare), ca vedere temporară: deparsarea ei pe ACEST server se compară cu deparsarea vederii din bază (aceeași
-- versiune de PostgreSQL de ambele părți, deci fără constantă md5 calculată pe PG 18; Jakarinos r1 P1-3: o migrare ulterioară care schimbă doar SELECT-ul,
-- păstrând coloanele și opțiunile, trebuie să oprească revenirea)
CREATE TEMP VIEW rev_20270206a_vedere_livrata AS
  SELECT DISTINCT ON (i.profil_versiune_id) i.profil_versiune_id, i.numerotare, i.plansa_pvla, i.forma_tabel_sudura, i.locul_probelor, i.cuplari_dupa_proba_finala,
         i.inchidere_dupa_proba_finala, i.locul_etalonarilor, i.isc_pe_fd, i.informare_autoritati, i.pachet_proba, i.pachet_lansare, i.volume, i.sursa, i.versiune
    FROM public.ctc_config_implicite i
   ORDER BY i.profil_versiune_id, i.versiune DESC;

DO $stare$
DECLARE r record; v_are jsonb; v_rau text; v_necunoscute text; v_n bigint; v_col text; v_cst text; v_idx text; v_v1 jsonb;
  v_straine constant text[] := ARRAY['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
                                     'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage',
                                     'fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_ctc_config_valori', 'fn_ctc_pccvi_tipuri',
                                     'fn_ctc_numerotare_valida', 'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_config_setari_valide',
                                     'fn_ctc_unitate_garda', 'fn_ctc_pccvi_garda', 'fn_ctc_config_garda', 'fn_ctc_confirmare_garda', 'fn_ctc_carti_proiect_inghetat',
                                     'fn_ctc_refuz_stergere', 'fn_ctc_config_noua', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza',
                                     'fn_ctc_pccvi_amprenta', 'fn_ctc_pccvi_confirma',
                                     'fn_ctc_registru_optiuni', 'fn_ctc_registru_tranzitie_permisa', 'fn_ctc_registru_cheie_serie', 'fn_ctc_registru_serie_garda',
                                     'fn_ctc_registru_doc_garda', 'fn_ctc_registru_semn_garda', 'fn_ctc_registru_intentie_garda', 'fn_ctc_registru_refuz_stergere',
                                     'fn_ctc_registru_intentie', 'fn_ctc_registru_aloca', 'fn_ctc_registru_emite', 'fn_ctc_registru_tipareste',
                                     'fn_ctc_registru_versiune_noua', 'fn_ctc_registru_anuleaza', 'fn_ctc_registru_scan', 'fn_ctc_registru_avanseaza',
                                     'fn_ctc_registru_bifa', 'fn_ctc_registru_bifa_retrage', 'fn_ctc_registru_serie_istorica', 'fn_ctc_registru_import_istoric',
                                     'fn_ctc_doc_sursa_garda',
                                     'fn_ctc_sudare_optiuni', 'fn_ctc_poansoane_parseaza', 'fn_ctc_sudare_procedura_garda', 'fn_ctc_sudare_wps_wpqr_garda',
                                     'fn_ctc_sudare_poanson_garda', 'fn_ctc_sudare_domeniu_garda', 'fn_ctc_sudare_executie_garda', 'fn_ctc_sudare_sudor_garda',
                                     'fn_ctc_sudare_intentie_garda', 'fn_ctc_sudare_istoric_scrie', 'fn_ctc_sudare_refuz_stergere', 'fn_ctc_sudare_intentie',
                                     'fn_ctc_titulari_perioade_interne', 'fn_ctc_titulari_interne', 'fn_ctc_procedura_adauga', 'fn_ctc_procedura_scan',
                                     'fn_ctc_procedura_retrage', 'fn_ctc_poanson_adauga', 'fn_ctc_poanson_inchide', 'fn_ctc_poanson_retrage', 'fn_ctc_domeniu_confirma',
                                     'fn_ctc_executie_salveaza', 'fn_ctc_executie_retrage', 'fn_ctc_sudor_adauga', 'fn_ctc_sudor_retrage', 'fn_ctc_sudori_persoane',
                                     'fn_ctc_sudori_propune', 'fn_ctc_sudori_verificare', 'fn_ctc_titulari', 'fn_ctc_semnatari_perioade', 'fn_ctc_semnatari_verifica',
                                     'fn_ctc_subtraversari_optiuni', 'fn_ctc_subtraversari_planse_valide', 'fn_ctc_subtraversare_garda',
                                     'fn_ctc_subtraversare_intentie_garda', 'fn_ctc_subtraversare_istoric_scrie', 'fn_ctc_subtraversare_refuz_stergere',
                                     'fn_ctc_subtraversare_intentie', 'fn_ctc_subtraversare_salveaza', 'fn_ctc_subtraversare_anuleaza',
                                     'fn_ctc_pvla_optiuni', 'fn_ctc_pvla_lista', 'fn_ctc_pvla_submultime', 'fn_ctc_pvla_text_campuri', 'fn_ctc_pvla_text_tranzitie',
                                     'fn_ctc_pvla_reguli_valide', 'fn_ctc_pccvi_coloane_valide', 'fn_ctc_pvla_lant_subtraversare', 'fn_ctc_pvla_text_garda',
                                     'fn_ctc_pvla_reguli_garda', 'fn_ctc_pvla_pccvi_garda', 'fn_ctc_pccvi_coloane_garda', 'fn_ctc_pvla_intentie_garda',
                                     'fn_ctc_pvla_refuz_stergere', 'fn_ctc_pvla_intentie', 'fn_ctc_pvla_titular', 'fn_ctc_pvla_text_problema',
                                     'fn_ctc_pvla_rolurile_mele', 'fn_ctc_pvla_text_propune', 'fn_ctc_pvla_text_decide', 'fn_ctc_pvla_reguli_noua',
                                     'fn_ctc_pvla_pccvi_leaga', 'fn_ctc_pvla_pccvi_retrage', 'fn_ctc_pvla_pccvi_preia_model', 'fn_ctc_pccvi_coloane_salveaza',
                                     'fn_ctc_carte_citire', 'fn_ctc_doc_sursa_garda_final',
                                     'fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza'];
  v_noi constant text[] := ARRAY['fn_ctc_checklist_completeaza'];
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  -- doar funcții fn_ctc_ din lista celor 121 + cea nouă (o migrare de după aceasta, aplicată = refuz: se revine întâi ea)
  SELECT string_agg(p.proname::text, ', ' ORDER BY p.proname::text) INTO v_necunoscute FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine || v_noi);
  IF v_necunoscute IS NOT NULL THEN
    RAISE EXCEPTION '20270206a revenire: functii fn_ctc_ necunoscute (in afara celor 121 + 1; o migrare ulterioara se revine intai): %; nimic schimbat', v_necunoscute;
  END IF;
  PERFORM set_config('gazpet.impl2_rev_nfn', (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%')::text, true);
  -- refuz pe date: implicitele = EXACT v1 (seed-ul 20270204b) + v2 (seed-ul 20270206a), pe transgaz v1; orice alt rând / altă versiune = o migrare ulterioară
  SELECT count(*) INTO v_n FROM public.ctc_config_implicite;
  IF v_n <> 2
     OR (SELECT count(*) FROM public.ctc_config_implicite i JOIN public.ctc_profil_versiuni v ON v.id = i.profil_versiune_id JOIN public.ctc_profiluri p ON p.id = v.profil_id
          WHERE p.cod = 'transgaz' AND v.versiune = 1 AND i.versiune = 1
            AND i.numerotare = '{"pvv": "fara_numar", "pvla": "serie_comuna_proiect_volum", "pvrc": "serie_comuna_proiect_volum", "decizie": "dezactivat", "fd_proba": "registrul_constructorului", "pv_proba": "serie_comuna_proiect_volum", "buletin_vt": "numerotare_proprie", "tabel_sudura": "numerotare_proprie"}'::jsonb
            AND i.volume = ARRAY['conducta']::text[]
            AND (SELECT count(*) FROM unnest(ARRAY[i.plansa_pvla, i.forma_tabel_sudura, i.locul_probelor, i.cuplari_dupa_proba_finala, i.inchidere_dupa_proba_finala,
                                                   i.locul_etalonarilor, i.isc_pe_fd, i.informare_autoritati, i.pachet_proba, i.pachet_lansare]) s WHERE s = 'necunoscut') = 10
            AND i.sursa = 'Decizia owner-ului din 04.12.2026: numerotarea S0-1 / S0-2 (SPEC_CARTE_TEHNICA_TRONSOANE v1.3 D2) si volumul Conducta; celelalte setari nedecise (necunoscut) pana la raspunsul owner-ului') <> 1
     OR (SELECT count(*) FROM public.ctc_config_implicite i JOIN public.ctc_profil_versiuni v ON v.id = i.profil_versiune_id JOIN public.ctc_profiluri p ON p.id = v.profil_id
          WHERE p.cod = 'transgaz' AND v.versiune = 1 AND i.versiune = 2
            AND i.numerotare = '{"pvv": "fara_numar", "pvla": "serie_comuna_proiect_volum", "pvrc": "serie_comuna_proiect_volum", "decizie": "dezactivat", "fd_proba": "registrul_constructorului", "pv_proba": "serie_comuna_proiect_volum", "buletin_vt": "numerotare_proprie", "tabel_sudura": "numerotare_proprie"}'::jsonb
            AND i.volume = ARRAY['conducta']::text[]
            AND i.locul_probelor = 'intercalate' AND i.cuplari_dupa_proba_finala = 'da' AND i.inchidere_dupa_proba_finala = 'da'
            AND (SELECT count(*) FROM unnest(ARRAY[i.plansa_pvla, i.forma_tabel_sudura, i.locul_etalonarilor, i.isc_pe_fd, i.informare_autoritati, i.pachet_proba, i.pachet_lansare]) s WHERE s = 'necunoscut') = 7
            AND i.sursa = 'Decizia owner-ului din 05.12.2026 (intrebarile 1 + 2): locul probelor = intercalate dupa unitatea probata; cuplarile si piesele de inchidere dupa proba finala = da; setarile 3-7 raman necunoscut (difera de la un proiect la altul, CTC le alege pe fiecare carte)') <> 1 THEN
    RAISE EXCEPTION '20270206a revenire: implicitele nu sunt exact v1 (20270204b) + v2 (20270206a) (% randuri; versiuni noi dintr-o migrare ulterioara se revin intai); nimic schimbat', v_n;
  END IF;
  -- structura EXACTĂ a tabelelor după 20270206a (coloanele: tip / NOT NULL / default, în ordine; constrângerile: nume + fel, fără NOT NULL de tip 'n' — PG 17
  -- vs 18; indexurile: nume): o migrare ulterioară care le-a schimbat = refuz (se revine întâi ea). Constantele = generate de proba PGlite.
  FOR r IN SELECT * FROM (VALUES
      -- >>> STRUCTURA 20270206a (generate de scripts/pglite/test_ctc_implicite_v2_local.mjs --scrie-detalii)
      ('ctc_carte_intentii', 'cheie:uuid:true:-,operatie:text:true:-,amprenta:text:true:-,rezultat:jsonb:false:-,creat_de:uuid:true:-,creat_la:timestamp with time zone:true:now()', 'ctc_carte_intentii_amprenta_ck:c,ctc_carte_intentii_operatie_ck:c,ctc_carte_intentii_pkey:p,ctc_carte_intentii_rezultat_ck:c', 'ctc_carte_intentii_pkey'),
      ('ctc_config_implicite', 'profil_versiune_id:bigint:true:-,numerotare:jsonb:true:-,plansa_pvla:text:true:-,forma_tabel_sudura:text:true:-,locul_probelor:text:true:-,cuplari_dupa_proba_finala:text:true:-,inchidere_dupa_proba_finala:text:true:-,locul_etalonarilor:text:true:-,isc_pe_fd:text:true:-,informare_autoritati:text:true:-,pachet_proba:text:true:-,pachet_lansare:text:true:-,volume:text[]:true:-,sursa:text:true:-,versiune:integer:true:-', 'ctc_config_implicite_cuplari_ck:c,ctc_config_implicite_etalonari_ck:c,ctc_config_implicite_forma_ck:c,ctc_config_implicite_inchidere_ck:c,ctc_config_implicite_informare_ck:c,ctc_config_implicite_isc_ck:c,ctc_config_implicite_numerotare_ck:c,ctc_config_implicite_pachet_lansare_ck:c,ctc_config_implicite_pachet_proba_ck:c,ctc_config_implicite_pkey:p,ctc_config_implicite_plansa_ck:c,ctc_config_implicite_probe_ck:c,ctc_config_implicite_profil_versiune_id_fkey:f,ctc_config_implicite_sursa_ck:c,ctc_config_implicite_versiune_ck:c,ctc_config_implicite_volume_ck:c', 'ctc_config_implicite_pkey')
      -- <<< STRUCTURA 20270206a
    ) v(t, coloane, constrangeri, indexuri) LOOP
    SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY a.attnum)
      INTO v_col FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = to_regclass('public.' || r.t) AND a.attnum > 0 AND NOT a.attisdropped;
    SELECT string_agg(k.conname || ':' || k.contype::text, ',' ORDER BY k.conname COLLATE "C") INTO v_cst FROM pg_constraint k WHERE k.conrelid = to_regclass('public.' || r.t) AND k.contype <> 'n';
    SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") INTO v_idx FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = r.t;
    IF v_col IS DISTINCT FROM r.coloane OR v_cst IS DISTINCT FROM r.constrangeri OR v_idx IS DISTINCT FROM r.indexuri THEN
      RAISE EXCEPTION '20270206a revenire: structura tabelului % nu e cea livrata (coloane / constrangeri / indexuri schimbate de o migrare ulterioara: se revine intai ea); nimic schimbat', r.t;
    END IF;
  END LOOP;
  -- detaliul livrat al funcției noi și al celei înlocuite, câmp cu câmp; o singură supraîncărcare fiecare
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII 20270206a (generate de scripts/pglite/test_ctc_implicite_v2_local.mjs --scrie-detalii; corp_md5 = textul migrării)
      ('fn_ctc_carte_creeaza(uuid,bigint,bigint,bigint,bigint,text,text,text,date,text,text,text[])', 'fn_ctc_carte_creeaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'f0a16caddd73d4d765db9253c054b7bb')),
      ('fn_ctc_checklist_completeaza(bigint,jsonb)', 'fn_ctc_checklist_completeaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '0fdec62f8f120a7b7d457f1418f2dfed'))
      -- <<< DETALII 20270206a
    ) v(fn, nume, livrat) LOOP
    IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = r.nume) <> 1
       OR to_regprocedure('public.' || r.fn) IS NULL THEN
      RAISE EXCEPTION '20270206a revenire: starea nu e cea din 20270206a (%: lipseste sau are supraincarcari); nimic schimbat', r.nume;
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
      RAISE EXCEPTION '20270206a revenire: starea nu e cea din 20270206a (%): %; nimic schimbat', r.nume, v_rau;
    END IF;
  END LOOP;
  -- vederea (security_invoker, coloanele tabelului, drepturile, DEFINIȚIA = cea livrată, deparsată pe același server), indexul unic (UNIQUE / NULLS NOT
  -- DISTINCT / coloane / predicat), trigger-ele EXACT cele 5 (20270204b)
  IF pg_get_viewdef(to_regclass('public.v_ctc_config_implicite_active')) IS DISTINCT FROM pg_get_viewdef(to_regclass('pg_temp.rev_20270206a_vedere_livrata')) THEN
    RAISE EXCEPTION '20270206a revenire: definitia vederii v_ctc_config_implicite_active nu e cea livrata (schimbata de o migrare ulterioara: se revine intai ea); nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.v_ctc_config_implicite_active') AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres'
                   AND c.reloptions::text[] = ARRAY['security_invoker=on']
                   AND NOT has_table_privilege('anon', c.oid, 'SELECT') AND NOT has_table_privilege('service_role', c.oid, 'SELECT') AND has_table_privilege('authenticated', c.oid, 'SELECT'))
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) FROM pg_attribute a
          WHERE a.attrelid = to_regclass('public.v_ctc_config_implicite_active') AND a.attnum > 0 AND NOT a.attisdropped)
        IS DISTINCT FROM (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) FROM pg_attribute a
                           WHERE a.attrelid = 'public.ctc_config_implicite'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_index x JOIN pg_class c ON c.oid = x.indexrelid
                     WHERE c.relname = 'ctc_documente_carte_template_unitate_uq' AND x.indrelid = 'public.ctc_documente_carte'::regclass
                       AND x.indisunique AND x.indnullsnotdistinct AND NOT x.indisprimary AND pg_get_expr(x.indpred, x.indrelid) = '(template_pozitie_id IS NOT NULL)'
                       AND (SELECT string_agg(a.attname::text, ',' ORDER BY k.o) FROM unnest(x.indkey::int2[]) WITH ORDINALITY k(n, o) JOIN pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = k.n) = 'carte_id,template_pozitie_id,tronson')
     OR (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text || ':' || tg.tgdeferrable::text || ':' || (tg.tgqual IS NULL)::text || ':' || tg.tgnargs,
                           ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg
          WHERE NOT tg.tgisinternal AND tg.tgrelid IN ('public.ctc_config_implicite'::regclass, 'public.ctc_carte_intentii'::regclass))
        IS DISTINCT FROM 'trg_ctc_carte_intentii_fara_stergere:fn_ctc_implicite_refuz():11:O:false:true:0,trg_ctc_carte_intentii_fara_truncate:fn_ctc_implicite_refuz():34:O:false:true:0,trg_ctc_carte_intentii_garda:fn_ctc_carte_intentie_garda():23:O:false:true:0,trg_ctc_config_implicite_fara_modificare:fn_ctc_implicite_refuz():27:O:false:true:0,trg_ctc_config_implicite_fara_truncate:fn_ctc_implicite_refuz():34:O:false:true:0'
     OR (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'ctc_documente_carte')
        IS DISTINCT FROM 'ctc_documente_carte_carte_idx,ctc_documente_carte_cfd_idx,ctc_documente_carte_pkey,ctc_documente_carte_referinta_idx,ctc_documente_carte_template_unitate_uq,ctc_documente_carte_tronson_idx' THEN
    RAISE EXCEPTION '20270206a revenire: vederea / indexul / trigger-ele / indexurile checklist-ului nu sunt in starea livrata; nimic schimbat';
  END IF;
  -- nimic din afara 20270206a nu depinde de vedere (alte vederi / reguli), de RPC-ul de completare (catalog + apeluri textuale) sau de index
  IF EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite rw ON rw.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
              WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = to_regclass('public.v_ctc_config_implicite_active')
                AND rw.ev_class <> to_regclass('public.v_ctc_config_implicite_active'))
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass AND d.deptype = 'n'
                 AND d.refobjid = to_regprocedure('public.fn_ctc_checklist_completeaza(bigint, jsonb)'))
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = to_regclass('public.ctc_documente_carte_template_unitate_uq') AND d.deptype = 'n')
     OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                   AND NOT (n.nspname = 'public' AND p.proname IN ('fn_ctc_checklist_completeaza', 'fn_ctc_carte_creeaza'))
                   AND p.prosrc ~* '[[:<:]](v_ctc_config_implicite_active|fn_ctc_checklist_completeaza|ctc_documente_carte_template_unitate_uq)[[:>:]]') THEN
    RAISE EXCEPTION '20270206a revenire: alte obiecte depind de vederea / RPC-ul / indexul 20270206a; nimic schimbat';
  END IF;
  -- datele existente (postcondiția: neatinse în afara rândului v2) și politicile; rândul v1 (complet, fără coloana versiune)
  PERFORM set_config('gazpet.impl2_rev_date', (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(d)::text, '|' ORDER BY d.id), '')) FROM public.ctc_documente_carte d)
                                               || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(c)::text, '|' ORDER BY c.id), '')) FROM public.ctc_carti c)
                                               || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(k)::text, '|' ORDER BY k.id), '')) FROM public.ctc_carte_configuratii k)
                                               || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(g)::text, '|' ORDER BY g.id), '')) FROM public.ctc_pvla_reguli g)
                                               || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.cheie), '')) FROM public.ctc_carte_intentii x), true);
  PERFORM set_config('gazpet.impl2_rev_politici', (SELECT md5(string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname COLLATE "C", p.polname COLLATE "C"))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE p.polrelid IN ('public.ctc_carti'::regclass, 'public.ctc_documente_carte'::regclass, 'public.ctc_config_implicite'::regclass)), true);
  PERFORM set_config('gazpet.impl2_rev_v1', (SELECT (to_jsonb(i) - 'versiune')::text FROM public.ctc_config_implicite i WHERE i.versiune = 1), true);
  RAISE NOTICE '20270206a revenire: configuratii create din implicitele v2 (raman, cu motivul lor): %', (SELECT count(*) FROM public.ctc_carte_configuratii k WHERE k.motiv LIKE '% (implicite v2)');
END $stare$;

-- ordinea: RPC-ul nou, corpul vechi al RPC-ului de creare (nu mai citește vederea), vederea, rândul v2 (trigger-ul de refuz scos și repus identic), coloana
-- (PK înapoi pe profil_versiune_id), indexul
DROP FUNCTION public.fn_ctc_checklist_completeaza(bigint, jsonb);
CREATE OR REPLACE FUNCTION public.fn_ctc_carte_creeaza(p_cheie uuid, p_profil_versiune_id bigint, p_proiect_id bigint, p_contract_id bigint, p_template_id bigint,
                                             p_denumire_obiectiv text, p_beneficiar_nume text, p_numar_contract text, p_data_contract date,
                                             p_localitate text, p_judet text, p_tronsoane text[])
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez jsonb; v_c public.ctc_carti%ROWTYPE; v_k public.ctc_carte_configuratii%ROWTYPE; v_r public.ctc_pvla_reguli%ROWTYPE;
  v_impl public.ctc_config_implicite%ROWTYPE; v_ri public.ctc_pvla_reguli_implicite%ROWTYPE; v_profil text; v_pver integer; v_motiv text; v_con text;
  -- textele fără alb la capete; doar alb = lipsă (NULL), în afara denumirii, care e obligatorie
  v_den text := regexp_replace(coalesce(p_denumire_obiectiv, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_ben text := nullif(regexp_replace(coalesce(p_beneficiar_nume, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_nr text := nullif(regexp_replace(coalesce(p_numar_contract, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_loc text := nullif(regexp_replace(coalesce(p_localitate, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_jud text := nullif(regexp_replace(coalesce(p_judet, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_tr text[] := ARRAY(SELECT regexp_replace(x, '^[[:space:]]+|[[:space:]]+$', '', 'g') FROM unnest(coalesce(p_tronsoane, '{}'::text[])) WITH ORDINALITY u(x, i) ORDER BY u.i);
  m_generic constant text := 'ctc: crearea unei cărți tehnice cere accesul la modulul CTC (cărțile tehnice) și la proiectul ei';
BEGIN
  -- PRE: dreptul de a crea cartea (regula politicii de INSERT, 20260930h) + accesul la proiectul cărții în Execuție (fără proiect = doar conturile
  -- nerestrânse) + cu profil: dreptul de scriere pe modulul CTC (configurația o scrie fn_ctc_config_noua) — ÎNAINTEA oricărui răspuns diferențiat
  -- (validări, cheia, stările); refuz generic, fără oracol pe proiect / profil
  IF NOT public.fn_ctc_carte_creare_drept() THEN
    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
  END IF;
  IF NOT coalesce(public.fn_executie_proiect_permis(p_proiect_id, false), false) THEN
    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
  END IF;
  IF p_profil_versiune_id IS NOT NULL AND NOT coalesce(public.fn_ctc_drept(true), false) THEN
    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
  END IF;
  -- >>> ÎNCADRARE fn_ctc_carte_creeaza (tiparul 20270130b r6 / 20270131a r10): de aici până la rezultat, ORICE eroare — validări, cheia (CT409 după
  --     așteptarea unei cereri necomise), indexul unic pe proiect, refuzurile RPC-urilor chemate, lock — trece prin handlerul de la final
  BEGIN
  -- validările FORMEI cererii: deterministe pe cerere (identice la orice retrimitere), deci ÎNAINTEA cheii
  IF v_den = '' OR length(v_den) > 300 OR v_den ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'ctc: denumirea obiectivului e obligatorie (max. 300)' USING ERRCODE = '22023';
  END IF;
  IF length(v_ben) > 200 OR length(v_nr) > 100 OR length(v_loc) > 100 OR length(v_jud) > 100
     OR concat(v_ben, v_nr, v_loc, v_jud) ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'ctc: beneficiarul (max. 200), numărul contractului, localitatea și județul (max. 100) nu au forma cerută' USING ERRCODE = '22023';
  END IF;
  IF cardinality(v_tr) > 200 OR EXISTS (SELECT 1 FROM unnest(v_tr) x WHERE x IS NULL OR x = '' OR length(x) > 100 OR x ~ '[[:cntrl:]]')
     OR cardinality(v_tr) <> (SELECT count(DISTINCT x) FROM unnest(v_tr) x) THEN
    RAISE EXCEPTION 'ctc: tronsoanele / probele cărții = cel mult 200 de etichete nevide (max. 100 de caractere), fără dubluri' USING ERRCODE = '22023';
  END IF;
  -- cheia intenției (L04): amprenta pe forma canonică a cererii (textele fără alb la capete)
  v_rez := public.fn_ctc_carte_intentie(p_cheie, 'carte_creeaza', md5(jsonb_build_array(p_profil_versiune_id, p_proiect_id, p_contract_id, p_template_id, v_den, v_ben, v_nr,
                                                                                      p_data_contract, v_loc, v_jud, to_jsonb(v_tr))::text));
  IF v_rez IS NOT NULL THEN
    -- RETRY: rezultatul vechi se întoarce DOAR dacă cartea rezultată există încă și dreptul de creare, accesul la proiectul ei ACTUAL (cartea se poate
    -- muta pe alt proiect cât n-are schelet — aceeași regulă ca politica jurnalului și ca FINAL, nu proiectul din cerere; Jakarinos r2 P1-1) și (cu
    -- profil) scrierea CTC sunt valabile ACUM (cheia poate fi așteptată cât cererea originală e necomisă, iar dreptul retras între timp); altfel 42501
    SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = (v_rez ->> 'carte_id')::bigint;
    IF v_c.id IS NULL THEN
      RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
    END IF;
    IF NOT coalesce(public.fn_ctc_carte_creare_drept(), false) OR NOT coalesce(public.fn_executie_proiect_permis(v_c.proiect_id, false), false)
       OR (p_profil_versiune_id IS NOT NULL AND NOT coalesce(public.fn_ctc_drept(true), false)) THEN
      RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
    END IF;
    RETURN v_rez;
  END IF;
  -- validările de STARE (template activ, proiectul / contractul există, versiunea de profil activă): doar pentru o creare NOUĂ, deci DUPĂ cheie — o
  -- retrimitere a unei creări deja comise întoarce rezultatul vechi chiar dacă template-ul s-a dezactivat sau profilul s-a retras între timp (L05;
  -- Jakarinos r1 P1-2)
  IF p_template_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.ctc_templates t WHERE t.id = p_template_id AND t.activ) THEN
    RAISE EXCEPTION 'ctc: template-ul cărții (beneficiarul) e obligatoriu și trebuie să fie activ' USING ERRCODE = '22023';
  END IF;
  IF p_proiect_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.executie_proiecte x WHERE x.id = p_proiect_id) THEN
    RAISE EXCEPTION 'ctc: proiectul din Execuție nu există' USING ERRCODE = '22023';
  END IF;
  IF p_contract_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.contracte_terti x WHERE x.id = p_contract_id) THEN
    RAISE EXCEPTION 'ctc: contractul nu există' USING ERRCODE = '22023';
  END IF;
  IF p_profil_versiune_id IS NOT NULL THEN
    SELECT p.cod, v.versiune INTO v_profil, v_pver FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id
     WHERE v.id = p_profil_versiune_id AND v.stare = 'activa' AND p.activ;
    IF v_profil IS NULL THEN
      RAISE EXCEPTION 'ctc: versiunea de profil nu există sau nu e activă' USING ERRCODE = '22023';
    END IF;
  END IF;
  -- unicitatea cărții pe proiect = indexul unic ctc_carti_proiect_unic (L16); încălcarea lui primește mesajul propriu în handler. Fără verificare EXISTS
  -- înainte: la concurență n-ar ajuta (a doua cerere trece de ea și pică la INSERT) și ar fi un al doilea drum de cod pentru același răspuns.
  -- cartea (F1): proveniența creatorului; checklist-ul din template rămâne pasul client de după (ca azi)
  INSERT INTO public.ctc_carti (proiect_id, contract_id, template_id, beneficiar_nume, denumire_obiectiv, numar_contract, data_contract, localitate, judet, tronsoane, created_by)
  VALUES (p_proiect_id, p_contract_id, p_template_id, v_ben, v_den, v_nr, p_data_contract, v_loc, v_jud, v_tr, auth.uid())
  RETURNING * INTO v_c;
  v_rez := jsonb_build_object('carte_id', v_c.id, 'carte', to_jsonb(v_c), 'profil', NULL, 'configuratie_id', NULL, 'configuratie_versiune', NULL,
                              'reguli_id', NULL, 'reguli_versiune', NULL, 'motiv', NULL, 'configuratie_lipsa', NULL, 'reguli_lipsa', NULL);
  -- motivele lipsei (L18: explicate pe FIECARE ramură, niciodată NULL fără configurație / reguli): fara_profil, carte_fara_proiect, profil_fara_implicite
  IF p_profil_versiune_id IS NULL THEN
    v_rez := v_rez || jsonb_build_object('configuratie_lipsa', 'fara_profil', 'reguli_lipsa', 'fara_profil');
  ELSIF v_c.proiect_id IS NULL THEN
    -- carte fără proiect în Execuție: NICI configurația, nici regulile — o configurație ar îngheța proiect_id = NULL (trg_ctc_carti_proiect_inghetat,
    -- 20270122a: proiectul nu se mai schimbă cât cartea are schelet) și cartea n-ar mai putea primi niciodată un proiect; implicitele se aplică din
    -- „Schelet carte” după legarea proiectului (ecranul le propune de pe server)
    v_rez := v_rez || jsonb_build_object('profil', jsonb_build_object('versiune_id', p_profil_versiune_id, 'cod', v_profil, 'versiune', v_pver),
                                         'configuratie_lipsa', 'carte_fara_proiect', 'reguli_lipsa', 'carte_fara_proiect');
  ELSE
    v_motiv := format('implicitele profilului %s v%s', v_profil, v_pver);
    v_rez := v_rez || jsonb_build_object('profil', jsonb_build_object('versiune_id', p_profil_versiune_id, 'cod', v_profil, 'versiune', v_pver), 'motiv', v_motiv);
    SELECT i.* INTO v_impl FROM public.ctc_config_implicite i WHERE i.profil_versiune_id = p_profil_versiune_id;
    IF v_impl.profil_versiune_id IS NULL THEN
      -- profil fără implicite ale configurației = carte fără configurație (ca azi) și fără reguli (regulile cer configurația activă), nu eroare
      v_rez := v_rez || jsonb_build_object('configuratie_lipsa', 'profil_fara_implicite', 'reguli_lipsa', 'profil_fara_implicite');
    ELSE
      -- configurația v1 din implicitele profilului, prin RPC-ul S0a (validările, lock-urile, proveniența din auth.uid() = creatorul)
      v_k := public.fn_ctc_config_noua(v_c.id, p_profil_versiune_id,
               jsonb_build_object('plansa_pvla', v_impl.plansa_pvla, 'forma_tabel_sudura', v_impl.forma_tabel_sudura, 'locul_probelor', v_impl.locul_probelor,
                                  'cuplari_dupa_proba_finala', v_impl.cuplari_dupa_proba_finala, 'inchidere_dupa_proba_finala', v_impl.inchidere_dupa_proba_finala,
                                  'locul_etalonarilor', v_impl.locul_etalonarilor, 'isc_pe_fd', v_impl.isc_pe_fd, 'informare_autoritati', v_impl.informare_autoritati,
                                  'pachet_proba', v_impl.pachet_proba, 'pachet_lansare', v_impl.pachet_lansare,
                                  'numerotare', v_impl.numerotare, 'volume', to_jsonb(v_impl.volume)),
               v_motiv);
      v_rez := v_rez || jsonb_build_object('configuratie_id', v_k.id, 'configuratie_versiune', v_k.versiune);
      -- regulile PVLA v1 din implicitele profilului (S4a), prin RPC-ul S4a (cartea are proiect: ramura de mai sus a oprit cărțile fără proiect)
      SELECT ri.* INTO v_ri FROM public.ctc_pvla_reguli_implicite ri WHERE ri.profil_versiune_id = p_profil_versiune_id;
      IF v_ri.profil_versiune_id IS NULL THEN
        v_rez := v_rez || jsonb_build_object('reguli_lipsa', 'profil_fara_implicite');
      ELSE
        v_r := public.fn_ctc_pvla_reguli_noua(md5(p_cheie::text || ':reguli')::uuid, v_c.id, NULL,
                 jsonb_build_object('montaj_echivalat_lansare', v_ri.montaj_echivalat_lansare, 'montaj_echivalat_pana_la', v_ri.montaj_echivalat_pana_la,
                                    'pat_cerut', v_ri.pat_cerut, 'restante_ciorne', v_ri.restante_ciorne,
                                    'toleranta_lungime_pct', CASE WHEN v_ri.toleranta_lungime_pct IS NULL THEN to_jsonb('necunoscut'::text) ELSE to_jsonb(v_ri.toleranta_lungime_pct) END,
                                    'anunt_10_zile', v_ri.anunt_10_zile, 'serie_pvla', v_ri.serie_pvla),
                 v_motiv);
        v_rez := v_rez || jsonb_build_object('reguli_id', v_r.id, 'reguli_versiune', v_r.versiune);
      END IF;
    END IF;
  END IF;
  UPDATE public.ctc_carte_intentii i SET rezultat = v_rez WHERE i.cheie = p_cheie;
  -- FINAL: înaintea rezultatului, după toate lock-urile și scrierile, dreptul de creare, accesul la proiectul EFECTIV al cărții și (cu profil) scrierea
  -- CTC REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat, inclusiv cheia)
  IF NOT coalesce(public.fn_ctc_carte_creare_drept(), false) OR NOT coalesce(public.fn_executie_proiect_permis(v_c.proiect_id, false), false)
     OR (p_profil_versiune_id IS NOT NULL AND NOT coalesce(public.fn_ctc_drept(true), false)) THEN
    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
  END IF;
  RETURN v_rez;
  -- ÎNCADRARE fn_ctc_carte_creeaza, handlerul: o eroare de după verificarea de la început se întoarce doar dacă dreptul de creare, accesul și (cu profil)
  --     scrierea CTC sunt ÎNCĂ valabile în momentul erorii; altfel 42501 generic, fără nicio informație despre stare (scrierile blocului sunt deja anulate).
  --     Încălcarea indexului unic pe proiect (a doua carte pe același proiect; la concurență a doua cerere pică la INSERT după COMMIT-ul primei) = mesajul
  --     propriu al contractului (Jakarinos r2 P2), nu textul brut al constrângerii; e singurul loc care îl dă (fără verificare EXISTS înainte).
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_con = CONSTRAINT_NAME;
    IF NOT coalesce(public.fn_ctc_carte_creare_drept(), false) OR NOT coalesce(public.fn_executie_proiect_permis(p_proiect_id, false), false)
       OR (p_profil_versiune_id IS NOT NULL AND NOT coalesce(public.fn_ctc_drept(true), false)) THEN
      RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
    END IF;
    IF SQLSTATE = '23505' AND v_con = 'ctc_carti_proiect_unic' THEN
      RAISE EXCEPTION 'ctc: proiectul are deja o carte tehnică (o singură carte pe proiect)' USING ERRCODE = '23505';
    END IF;
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_carte_creeaza
END $f$;
COMMENT ON FUNCTION public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[]) IS 'CTC: creează cartea tehnică (F1) și, pe un profil cu implicite, configurația v1 (fn_ctc_config_noua) și regulile PVLA v1 (fn_ctc_pvla_reguli_noua, doar cu proiect) din implicitele profilului, atomic, cu motivul „implicitele profilului <cod> v<n>” și autorul = creatorul. Cheie de intenție (retry = același rezultat, și după dezactivarea template-ului / retragerea profilului; altă cerere = CT409). Fără profil / fără implicite / fără proiect = carte fără configurație și fără reguli (motivele în răspuns). Dreptul = politica de INSERT ctc_carti + accesul la proiect (+ scrierea CTC cu profil); refuz generic 42501. Întoarce jsonb (carte, configuratie_id, reguli_id, motiv, lipsuri). 20270204b.';
DROP VIEW public.v_ctc_config_implicite_active;
DROP VIEW pg_temp.rev_20270206a_vedere_livrata;
-- rândul v2 (seed-ul 20270206a): trigger-ul de refuz scos și repus IDENTIC în jurul singurei ștergeri (verificată: exact un rând)
DROP TRIGGER trg_ctc_config_implicite_fara_modificare ON public.ctc_config_implicite;
DO $del$
DECLARE v_n integer;
BEGIN
  DELETE FROM public.ctc_config_implicite i WHERE i.versiune = 2;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION '20270206a revenire: randul v2 al implicitelor: % randuri sterse (asteptat exact 1)', v_n; END IF;
END $del$;
CREATE TRIGGER trg_ctc_config_implicite_fara_modificare BEFORE UPDATE OR DELETE ON public.ctc_config_implicite FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_implicite_refuz();
ALTER TABLE public.ctc_config_implicite DROP CONSTRAINT ctc_config_implicite_pkey;
ALTER TABLE public.ctc_config_implicite DROP COLUMN versiune;
ALTER TABLE public.ctc_config_implicite ADD CONSTRAINT ctc_config_implicite_pkey PRIMARY KEY (profil_versiune_id);
DROP INDEX public.ctc_documente_carte_template_unitate_uq;

DO $post$
DECLARE r record; v_n integer; v_col text; v_cst text; v_idx text;
  v_straine constant text[] := ARRAY['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
                                     'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage',
                                     'fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_ctc_config_valori', 'fn_ctc_pccvi_tipuri',
                                     'fn_ctc_numerotare_valida', 'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_config_setari_valide',
                                     'fn_ctc_unitate_garda', 'fn_ctc_pccvi_garda', 'fn_ctc_config_garda', 'fn_ctc_confirmare_garda', 'fn_ctc_carti_proiect_inghetat',
                                     'fn_ctc_refuz_stergere', 'fn_ctc_config_noua', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza',
                                     'fn_ctc_pccvi_amprenta', 'fn_ctc_pccvi_confirma',
                                     'fn_ctc_registru_optiuni', 'fn_ctc_registru_tranzitie_permisa', 'fn_ctc_registru_cheie_serie', 'fn_ctc_registru_serie_garda',
                                     'fn_ctc_registru_doc_garda', 'fn_ctc_registru_semn_garda', 'fn_ctc_registru_intentie_garda', 'fn_ctc_registru_refuz_stergere',
                                     'fn_ctc_registru_intentie', 'fn_ctc_registru_aloca', 'fn_ctc_registru_emite', 'fn_ctc_registru_tipareste',
                                     'fn_ctc_registru_versiune_noua', 'fn_ctc_registru_anuleaza', 'fn_ctc_registru_scan', 'fn_ctc_registru_avanseaza',
                                     'fn_ctc_registru_bifa', 'fn_ctc_registru_bifa_retrage', 'fn_ctc_registru_serie_istorica', 'fn_ctc_registru_import_istoric',
                                     'fn_ctc_doc_sursa_garda',
                                     'fn_ctc_sudare_optiuni', 'fn_ctc_poansoane_parseaza', 'fn_ctc_sudare_procedura_garda', 'fn_ctc_sudare_wps_wpqr_garda',
                                     'fn_ctc_sudare_poanson_garda', 'fn_ctc_sudare_domeniu_garda', 'fn_ctc_sudare_executie_garda', 'fn_ctc_sudare_sudor_garda',
                                     'fn_ctc_sudare_intentie_garda', 'fn_ctc_sudare_istoric_scrie', 'fn_ctc_sudare_refuz_stergere', 'fn_ctc_sudare_intentie',
                                     'fn_ctc_titulari_perioade_interne', 'fn_ctc_titulari_interne', 'fn_ctc_procedura_adauga', 'fn_ctc_procedura_scan',
                                     'fn_ctc_procedura_retrage', 'fn_ctc_poanson_adauga', 'fn_ctc_poanson_inchide', 'fn_ctc_poanson_retrage', 'fn_ctc_domeniu_confirma',
                                     'fn_ctc_executie_salveaza', 'fn_ctc_executie_retrage', 'fn_ctc_sudor_adauga', 'fn_ctc_sudor_retrage', 'fn_ctc_sudori_persoane',
                                     'fn_ctc_sudori_propune', 'fn_ctc_sudori_verificare', 'fn_ctc_titulari', 'fn_ctc_semnatari_perioade', 'fn_ctc_semnatari_verifica',
                                     'fn_ctc_subtraversari_optiuni', 'fn_ctc_subtraversari_planse_valide', 'fn_ctc_subtraversare_garda',
                                     'fn_ctc_subtraversare_intentie_garda', 'fn_ctc_subtraversare_istoric_scrie', 'fn_ctc_subtraversare_refuz_stergere',
                                     'fn_ctc_subtraversare_intentie', 'fn_ctc_subtraversare_salveaza', 'fn_ctc_subtraversare_anuleaza',
                                     'fn_ctc_pvla_optiuni', 'fn_ctc_pvla_lista', 'fn_ctc_pvla_submultime', 'fn_ctc_pvla_text_campuri', 'fn_ctc_pvla_text_tranzitie',
                                     'fn_ctc_pvla_reguli_valide', 'fn_ctc_pccvi_coloane_valide', 'fn_ctc_pvla_lant_subtraversare', 'fn_ctc_pvla_text_garda',
                                     'fn_ctc_pvla_reguli_garda', 'fn_ctc_pvla_pccvi_garda', 'fn_ctc_pccvi_coloane_garda', 'fn_ctc_pvla_intentie_garda',
                                     'fn_ctc_pvla_refuz_stergere', 'fn_ctc_pvla_intentie', 'fn_ctc_pvla_titular', 'fn_ctc_pvla_text_problema',
                                     'fn_ctc_pvla_rolurile_mele', 'fn_ctc_pvla_text_propune', 'fn_ctc_pvla_text_decide', 'fn_ctc_pvla_reguli_noua',
                                     'fn_ctc_pvla_pccvi_leaga', 'fn_ctc_pvla_pccvi_retrage', 'fn_ctc_pvla_pccvi_preia_model', 'fn_ctc_pccvi_coloane_salveaza',
                                     'fn_ctc_carte_citire', 'fn_ctc_doc_sursa_garda_final',
                                     'fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza'];
BEGIN
  IF to_regclass('public.v_ctc_config_implicite_active') IS NOT NULL OR to_regclass('public.ctc_documente_carte_template_unitate_uq') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_checklist%')
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ctc_config_implicite'::regclass AND a.attname = 'versiune' AND NOT a.attisdropped)
     OR EXISTS (SELECT 1 FROM pg_type t WHERE t.typnamespace = 'public'::regnamespace AND t.typname LIKE 'v\_ctc\_config\_implicite%') THEN
    RAISE EXCEPTION '20270206a revenire: postconditie: obiecte 20270206a ramase';
  END IF;
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%';
  IF v_n <> current_setting('gazpet.impl2_rev_nfn')::integer - 1
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine)) THEN
    RAISE EXCEPTION '20270206a revenire: postconditie: % functii fn_ctc_ (asteptat % = cele de dinainte fara cea noua; toate din lista celor 121 de dupa 20270204b)', v_n, current_setting('gazpet.impl2_rev_nfn')::integer - 1;
  END IF;
  -- fn_ctc_carte_creeaza = EXACT corpul 20270204b (md5 din blocul DETALII al revenirii 20270204b) cu atributele lui
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                  WHERE p.oid = to_regprocedure('public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[])')
                    AND md5(replace(p.prosrc, chr(13), '')) = 'b0f089e2cce499439a064635ffb5fb68' AND l.lanname = 'plpgsql' AND p.prosecdef AND p.provolatile::text = 'v'
                    AND NOT p.proisstrict AND NOT p.proleakproof AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                    AND has_function_privilege('authenticated', p.oid, 'EXECUTE') AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                    AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)) THEN
    RAISE EXCEPTION '20270206a revenire: postconditie: fn_ctc_carte_creeaza nu are corpul / atributele 20270204b';
  END IF;
  -- structura tabelelor = EXACT 20270204b (blocul STRUCTURA din revenirea 20270204b)
  FOR r IN SELECT * FROM (VALUES
      -- >>> STRUCTURA 20270204b (copiata din supabase/revenire/20270204b_ctc_implicite_profil_carte_ROLLBACK.sql; verificata de proba PGlite)
      ('ctc_carte_intentii', 'cheie:uuid:true:-,operatie:text:true:-,amprenta:text:true:-,rezultat:jsonb:false:-,creat_de:uuid:true:-,creat_la:timestamp with time zone:true:now()', 'ctc_carte_intentii_amprenta_ck:c,ctc_carte_intentii_operatie_ck:c,ctc_carte_intentii_pkey:p,ctc_carte_intentii_rezultat_ck:c', 'ctc_carte_intentii_pkey'),
      ('ctc_config_implicite', 'profil_versiune_id:bigint:true:-,numerotare:jsonb:true:-,plansa_pvla:text:true:-,forma_tabel_sudura:text:true:-,locul_probelor:text:true:-,cuplari_dupa_proba_finala:text:true:-,inchidere_dupa_proba_finala:text:true:-,locul_etalonarilor:text:true:-,isc_pe_fd:text:true:-,informare_autoritati:text:true:-,pachet_proba:text:true:-,pachet_lansare:text:true:-,volume:text[]:true:-,sursa:text:true:-', 'ctc_config_implicite_cuplari_ck:c,ctc_config_implicite_etalonari_ck:c,ctc_config_implicite_forma_ck:c,ctc_config_implicite_inchidere_ck:c,ctc_config_implicite_informare_ck:c,ctc_config_implicite_isc_ck:c,ctc_config_implicite_numerotare_ck:c,ctc_config_implicite_pachet_lansare_ck:c,ctc_config_implicite_pachet_proba_ck:c,ctc_config_implicite_pkey:p,ctc_config_implicite_plansa_ck:c,ctc_config_implicite_probe_ck:c,ctc_config_implicite_profil_versiune_id_fkey:f,ctc_config_implicite_sursa_ck:c,ctc_config_implicite_volume_ck:c', 'ctc_config_implicite_pkey')
      -- <<< STRUCTURA 20270204b
    ) v(t, coloane, constrangeri, indexuri) LOOP
    SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY a.attnum)
      INTO v_col FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = to_regclass('public.' || r.t) AND a.attnum > 0 AND NOT a.attisdropped;
    SELECT string_agg(k.conname || ':' || k.contype::text, ',' ORDER BY k.conname COLLATE "C") INTO v_cst FROM pg_constraint k WHERE k.conrelid = to_regclass('public.' || r.t) AND k.contype <> 'n';
    SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") INTO v_idx FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = r.t;
    IF v_col IS DISTINCT FROM r.coloane OR v_cst IS DISTINCT FROM r.constrangeri OR v_idx IS DISTINCT FROM r.indexuri THEN
      RAISE EXCEPTION '20270206a revenire: postconditie: structura tabelului % nu e cea 20270204b (coloane / constrangeri / indexuri)', r.t;
    END IF;
  END LOOP;
  -- PK pe profil_versiune_id; trigger-ele EXACT cele 5 (20270204b); drepturile / RLS neschimbate; seed-ul v1 = rândul de dinainte (fără coloana versiune)
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ctc_config_implicite'::regclass AND k.contype = 'p' AND k.conname = 'ctc_config_implicite_pkey'
                   AND (SELECT string_agg(a.attname::text, ',' ORDER BY a.attname::text) FROM unnest(k.conkey) x(n) JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = x.n) = 'profil_versiune_id')
     OR (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text || ':' || tg.tgdeferrable::text || ':' || (tg.tgqual IS NULL)::text || ':' || tg.tgnargs,
                           ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg
          WHERE NOT tg.tgisinternal AND tg.tgrelid IN ('public.ctc_config_implicite'::regclass, 'public.ctc_carte_intentii'::regclass))
        IS DISTINCT FROM 'trg_ctc_carte_intentii_fara_stergere:fn_ctc_implicite_refuz():11:O:false:true:0,trg_ctc_carte_intentii_fara_truncate:fn_ctc_implicite_refuz():34:O:false:true:0,trg_ctc_carte_intentii_garda:fn_ctc_carte_intentie_garda():23:O:false:true:0,trg_ctc_config_implicite_fara_modificare:fn_ctc_implicite_refuz():27:O:false:true:0,trg_ctc_config_implicite_fara_truncate:fn_ctc_implicite_refuz():34:O:false:true:0'
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.ctc_config_implicite'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity AND pg_get_userbyid(c.relowner) = 'postgres'
                      AND NOT has_table_privilege('authenticated', c.oid, 'INSERT') AND NOT has_table_privilege('authenticated', c.oid, 'UPDATE') AND NOT has_table_privilege('authenticated', c.oid, 'DELETE')
                      AND has_table_privilege('authenticated', c.oid, 'SELECT') AND NOT has_table_privilege('anon', c.oid, 'SELECT') AND NOT has_table_privilege('service_role', c.oid, 'SELECT'))
     OR (SELECT count(*) FROM public.ctc_config_implicite) <> 1
     OR (SELECT to_jsonb(i)::text FROM public.ctc_config_implicite i) IS DISTINCT FROM current_setting('gazpet.impl2_rev_v1') THEN
    RAISE EXCEPTION '20270206a revenire: postconditie: PK / trigger-ele / drepturile ctc_config_implicite sau seed-ul v1 nu sunt cele 20270204b';
  END IF;
  -- indexurile checklist-ului = cele de azi (fără cel unic); datele existente NEATINSE; politicile neschimbate; trigger-ele checklist-ului neschimbate
  IF (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'ctc_documente_carte')
     IS DISTINCT FROM 'ctc_documente_carte_carte_idx,ctc_documente_carte_cfd_idx,ctc_documente_carte_pkey,ctc_documente_carte_referinta_idx,ctc_documente_carte_tronson_idx'
     OR (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(d)::text, '|' ORDER BY d.id), '')) FROM public.ctc_documente_carte d)
        || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(c)::text, '|' ORDER BY c.id), '')) FROM public.ctc_carti c)
        || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(k)::text, '|' ORDER BY k.id), '')) FROM public.ctc_carte_configuratii k)
        || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(g)::text, '|' ORDER BY g.id), '')) FROM public.ctc_pvla_reguli g)
        || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.cheie), '')) FROM public.ctc_carte_intentii x)
        IS DISTINCT FROM current_setting('gazpet.impl2_rev_date')
     OR (SELECT md5(string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname COLLATE "C", p.polname COLLATE "C"))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE p.polrelid IN ('public.ctc_carti'::regclass, 'public.ctc_documente_carte'::regclass, 'public.ctc_config_implicite'::regclass))
        IS DISTINCT FROM current_setting('gazpet.impl2_rev_politici')
     OR (SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_documente_carte'::regclass AND NOT tgisinternal)
        IS DISTINCT FROM 'ctc_documente_carte_updated_at, trg_ctc_doc_sursa_garda, trg_ctc_doc_sursa_garda_final_del, trg_ctc_doc_sursa_garda_final_ins, trg_ctc_doc_sursa_garda_final_upd' THEN
    RAISE EXCEPTION '20270206a revenire: postconditie: indexurile checklist-ului / datele existente / politicile / trigger-ele s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270206a_ctc_implicite_v2_checklist_unic_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270206a revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270206a revenire: starea de dinainte repusa (% functii fn_ctc_, implicitele v1, checklist-ul fara indexul unic) la % ms de la BEGIN', v_n, round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
