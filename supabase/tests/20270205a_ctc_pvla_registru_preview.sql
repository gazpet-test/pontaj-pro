-- PREVIEW READ-ONLY pentru PRODUCTIE inaintea migrarii 20270205a (CTC S4b: registrul PVLA + extinderile S0b a / b / c / d). NIMIC scris: o tranzactie
-- REPEATABLE READ READ ONLY cu ROLLBACK. Il ruleaza chat-ul (psql -X -v ON_ERROR_STOP=1 -f <fisier> > ...), iesirea merge in raportul probei.
-- Se ruleaza DUPA aplicarea 20270201a, 20270202a, 20270204b SI 20270206a (ordinea decisa de coordonator, 06.12.2026: 20270205a se aplica a treia). Ce arata:
-- (0) istoricul recent, 20270201a / 20270204b / 20270206a aplicate, versiunea 20270205 libera, obiectele S4b absente; functiile fn_ctc_ in afara
-- celor 122 (astepta 0 randuri); amprentele cerute de $pre$ (egal: toate t); (1) PREFLIGHT-ul (d): documentele PVLA vii din registru (astepta 0 randuri; altfel
-- se anuleaza prin S0b, cu motiv, inaintea aplicarii); (a) randurile care nu ar trece CHECK-ul nou (astepta 0); (2) DATELE (numarate): documente / serii / bife
-- pe carte si stare, cartile cu configuratie, reguli S4a, texte aprobate, unitati, subtraversari; (3) lock-urile tinute acum pe tintele migrarii; (4) sesiunile.
-- Fara date personale.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = public, pg_temp;

\echo === 0. istoricul din 20270130 incoace; 20270201a, 20270204b, 20270206a aplicate (astepta t, t, t); versiunea 20270205 libera (astepta f); obiectele S4b (astepta 0)
SELECT (SELECT string_agg(version || ' ' || name, ', ' ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version >= '20270130000000') AS istoric_din_20270130,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270201120000' OR name LIKE '20270201a%') AS citire_20270201a_in_istoric,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270204130000' OR name LIKE '20270204b%') AS implicite_20270204b_in_istoric,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270206120000' OR name LIKE '20270206a%') AS implicite_v2_20270206a_in_istoric,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270205120000' OR name LIKE '20270205a%') AS versiunea_20270205_folosita,
       (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ctc_pvla', 'ctc_carte_semnatari_externi', 'ctc_registru_serii_continuare', 'ctc_pvla_pachete', 'ctc_pvla_registru_intentii')) AS relatii_s4b_astepta_0,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_ctc\_pvla\_reg\_%' OR p.proname LIKE 'fn\_ctc\_registru\_%\_intern')) AS functii_s4b_astepta_0,
       to_regprocedure('public.fn_ctc_carte_citire(bigint)') IS NOT NULL AS fn_ctc_carte_citire_exista,
       current_setting('server_version_num')::int AS server_version_num;
\echo === 0a. functiile fn_ctc_ in afara celor 122 de dupa 20270206a (astepta 0 randuri)
SELECT p.proname::text AS fn_ctc_necunoscuta FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%'
   AND p.proname <> ALL (ARRAY['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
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
                                'fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza',
                                'fn_ctc_checklist_completeaza'])
 ORDER BY 1;
\echo === 0b. amprentele cerute de $pre$ (egal: astepta t pe toate, inclusiv cele 6 ale straturilor 20270204b / 20270206a; valorile = blocul AMPRENTE DEPENDINTE din migrare)
SELECT v.fn, (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure(v.fn)) = v.amprenta AS egal,
       (SELECT pg_get_userbyid(p.proowner) || ' ' || coalesce(array_to_string(p.proconfig, ';'), '-') FROM pg_proc p WHERE p.oid = to_regprocedure(v.fn)) AS proprietar_cale
  FROM (VALUES
      -- >>> AMPRENTE PREVIEW (= AMPRENTE DEPENDINTE din migrare; verificat de proba PGlite)
      ('public.fn_ctc_registru_optiuni()', 'ca50d4fb33b08f0dfd44a60510bc45b7'),
      ('public.fn_ctc_registru_serie_garda()', '77c87f2c158cbeddcaf4b23954bb7d3a'),
      ('public.fn_ctc_registru_doc_garda()', 'b1ccb451f9cba934e346b53e708361e6'),
      ('public.fn_ctc_registru_intentie(uuid, text, text)', 'cee67bdc916dbfc014a8bc5a5c99893a'),
      ('public.fn_ctc_registru_aloca(bigint, bigint)', 'b13411659824602f68c16beddf739cc5'),
      ('public.fn_ctc_registru_emite(uuid, bigint, text, bigint, bigint, text[], boolean)', 'fb6255180d2a3c2154489b1e0d8d6de7'),
      ('public.fn_ctc_registru_tipareste(uuid, bigint)', '0178f234cea467352e374321f8aca0f3'),
      ('public.fn_ctc_registru_versiune_noua(uuid, bigint, text)', 'b979763626558c58d5b8944dfd49c9e3'),
      ('public.fn_ctc_registru_import_istoric(uuid, bigint, text, bigint, bigint, text, text)', '5b149b6d78c681d3905fd55347d104b3'),
      ('public.fn_ctc_carte_citire(bigint)', '4827d750a7732ec642c96f2739199c78'),
      ('public.fn_ctc_drept(boolean)', '124242759e54cc879530f250ad86f561'),
      ('public.fn_ctc_carte_drept(bigint, boolean)', '789f7a6b36a3743a8784fc5ced610583'),
      ('public.fn_ctc_config_optiuni()', 'caacf05cf59061a2beae3fd6907bd7fa'),
      ('public.fn_ctc_pvla_optiuni()', '91a0b7ab5df9b220adfc0cc493de4917'),
      ('public.fn_ctc_pvla_lista(text)', '4bb48b56507aba878af07669258d65cd'),
      ('public.fn_ctc_pvla_titular(bigint, text)', 'bfdf9484e1308daea6b0163e93969c17'),
      ('public.fn_ctc_pvla_lant_subtraversare(text, text)', 'b3240b9c42d8f9a76e0b1585756ccc6c'),
      ('public.fn_ctc_titulari_interne(bigint, text, date)', '0b234296ec408a5a6c7c41e9a92fa91b'),
      ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155'),
      ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349'),
      ('public._hr_azi()', 'b4ab0dd33f1f608407aa6d6f29d4ed04'),
      ('public.fn_ctc_carte_creare_drept()', 'da8ca3293cbedc6bddf16376efff0221'),
      ('public.fn_ctc_implicite_refuz()', 'e70d75c61881b8afb75f798c64b7bbc5'),
      ('public.fn_ctc_carte_intentie_garda()', 'd3c23694f74aabb9c687eb21bb7f9a63'),
      ('public.fn_ctc_carte_intentie(uuid, text, text)', '00350e88771c0fe24f8a76a1ee985b7a'),
      ('public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[])', 'f0a16caddd73d4d765db9253c054b7bb'),
      ('public.fn_ctc_checklist_completeaza(bigint, jsonb)', '0fdec62f8f120a7b7d457f1418f2dfed')
        -- <<< AMPRENTE PREVIEW
    ) v(fn, amprenta) ORDER BY v.fn;
\echo === 1. PREFLIGHT (d): documentele PVLA vii din registru (astepta 0 randuri; altfel anulare prin S0b inaintea aplicarii)
SELECT d.id, d.carte_id, d.stare, d.origine, d.versiune, d.creat_la::date FROM public.ctc_registru_documente d JOIN public.ctc_profil_pozitii z ON z.id = d.pozitie_id
 WHERE z.cod IN ('p2_pvla', 'c_pvla') AND d.stare <> 'anulat' ORDER BY d.id;
\echo === 1a. PREFLIGHT (a): randurile care nu ar trece CHECK-ul nou al formei (astepta 0)
SELECT count(*) AS nu_trec_check_nou FROM public.ctc_registru_documente d
 WHERE NOT ((d.origine = 'emis' AND d.stare IN ('ciorna', 'anulat') AND d.versiune = 1 AND d.politica IS NULL AND d.configuratie_id IS NULL AND d.serie_id IS NULL AND d.numar IS NULL
               AND d.numar_tiparit IS NULL AND d.numar_canonic IS NULL)
            OR (d.origine = 'emis' AND d.stare <> 'ciorna' AND d.politica IS NOT NULL AND d.configuratie_id IS NOT NULL AND d.numar_tiparit IS NULL AND d.numar_canonic IS NULL
               AND ((d.politica = 'fara_numar') = (d.serie_id IS NULL)) AND ((d.serie_id IS NULL) = (d.numar IS NULL)))
            OR (d.origine = 'import_istoric' AND d.stare <> 'ciorna' AND d.politica IS NULL AND d.configuratie_id IS NULL AND d.numar IS NULL
               AND ((d.serie_id IS NOT NULL AND d.numar_tiparit IS NOT NULL AND d.numar_canonic IS NOT NULL)
                    OR (d.serie_id IS NULL AND d.numar_tiparit IS NULL AND d.numar_canonic IS NULL))));
\echo === 2. datele (numarate): documente / serii / bife pe carte si stare; cartile cu configuratie activa, reguli S4a, texte aprobate, unitati, subtraversari
SELECT d.carte_id, d.tip_document, d.origine, d.stare, count(*) AS n FROM public.ctc_registru_documente d GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4;
SELECT s.carte_id, s.volum, s.cheie, s.istorica, s.ultimul_numar FROM public.ctc_registru_serii s ORDER BY s.carte_id, s.id;
SELECT (SELECT count(*) FROM public.ctc_registru_semnaturi) AS bife,
       (SELECT count(*) FROM public.ctc_carte_configuratii WHERE stare = 'activa') AS configuratii_active,
       (SELECT count(*) FROM public.ctc_pvla_reguli WHERE stare = 'activa') AS reguli_active,
       (SELECT count(*) FROM public.ctc_pvla_texte WHERE stare = 'aprobat') AS texte_aprobate,
       (SELECT count(*) FROM public.ctc_carte_unitati WHERE stare = 'activa') AS unitati_active,
       (SELECT count(*) FROM public.ctc_subtraversari WHERE stare = 'activa') AS subtraversari_active;
SELECT r.carte_id, r.versiune, r.serie_pvla, r.montaj_echivalat_lansare, r.pat_cerut FROM public.ctc_pvla_reguli r WHERE r.stare = 'activa' ORDER BY r.carte_id;
\echo === 3. lock-urile tinute acum pe tintele migrarii (ACCESS EXCLUSIVE / SHARE ROW EXCLUSIVE NOWAIT; un lock incompatibil = refuz 55P03)
SELECT l.relation::regclass AS relatie, l.mode, l.granted, count(*) AS n FROM pg_locks l
 WHERE l.locktype = 'relation' AND l.relation IN ('public.ctc_registru_documente'::regclass, 'public.ctc_registru_serii'::regclass, 'public.ctc_carti'::regclass,
                                                   'public.ctc_carte_unitati'::regclass, 'public.ctc_subtraversari'::regclass, 'public.ctc_documente_carte'::regclass,
                                                   'public.ctc_registru_semnaturi'::regclass, 'public.ctc_pvla_faze'::regclass, 'public.ctc_pvla_lanturi'::regclass,
                                                   'public.ctc_pvla_texte'::regclass, 'public.ctc_pvla_reguli'::regclass, 'public.ctc_profil_versiuni'::regclass)
   AND l.pid <> pg_backend_pid()
 GROUP BY 1, 2, 3 ORDER BY 1, 2;
\echo === 4. sesiunile active (fara text de interogare)
SELECT state, count(*) AS n, max(now() - xact_start) AS cea_mai_veche_tranzactie FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() GROUP BY state ORDER BY state;
ROLLBACK;
