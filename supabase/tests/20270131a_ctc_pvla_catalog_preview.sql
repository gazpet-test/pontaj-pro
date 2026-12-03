-- PREVIEW READ-ONLY pentru PRODUCTIE inaintea migrarii 20270131a (CTC S4a: catalogul PVLA, textele, regulile, PCCVI pe coloane). NIMIC scris: o tranzactie
-- REPEATABLE READ READ ONLY cu ROLLBACK. Il ruleaza chat-ul (psql -X -v ON_ERROR_STOP=1 -f <fisier> > ...), iesirea merge in raportul probei.
-- Se ruleaza DUPA aplicarea 20270130a (S6+). Ce arata: (0) istoricul recent, 20270130a aplicata, versiunea 20270131 libera, obiectele S4a absente; functiile
-- fn_ctc_ in afara celor 89 (astepta 0 randuri); amprentele cerute de $pre$ (egal: toate t); detaliul celor 9 functii S6 (md5 egal); listele S6 de tip / metoda;
-- ctc_pccvi_randuri in starea S0a (coloane, trigger-e, politica: egal); (1) DATELE (numarate, fara texte): carti, randuri PCCVI pe stare, confirmari, profilul
-- transgaz v1; (2) obiectele din afara S0a care citesc ctc_pccvi_randuri (informativ); (3) lock-urile tinute acum pe tintele migrarii (SHARE ROW EXCLUSIVE NOWAIT:
-- un lock incompatibil = refuz 55P03); (4) sesiunile active. Fara date personale.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = public, pg_temp;

\echo === 0. istoricul din 20270129 incoace; 20270130a aplicata (astepta t); versiunea 20270131 libera (astepta f); obiectele S4a (astepta 0)
SELECT (SELECT string_agg(version || ' ' || name, ', ' ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version >= '20270129000000') AS istoric_din_20270129,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270130120000' OR name LIKE '20270130a%') AS s6c_in_istoric,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270131120000' OR name LIKE '20270131a%') AS versiunea_20270131_folosita,
       (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND (c.relname LIKE 'ctc\_pvla%' OR c.relname IN ('ctc_pccvi_coloane', 'ctc_pccvi_model'))) AS relatii_s4a_astepta_0,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_ctc\_pvla%' OR p.proname LIKE 'fn\_ctc\_pccvi\_coloane%')) AS functii_s4a_astepta_0,
       current_setting('server_version_num')::int AS server_version_num;
\echo === 0a. functiile fn_ctc_ in afara celor 80 straine si a celor 9 S6 (astepta 0 randuri)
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
                                'fn_ctc_subtraversare_intentie', 'fn_ctc_subtraversare_salveaza', 'fn_ctc_subtraversare_anuleaza'])
 ORDER BY 1;
\echo === 0b. amprentele functiilor chemate (cerute de $pre$; coloana egal: toate t) + atributele (DEFINER, volatil, config, proprietar, acl)
-- >>> AMPRENTE PREVIEW (= AMPRENTE DEPENDINTE din migrare; verificat de proba PGlite)
SELECT a.semnatura, md5(replace(p.prosrc, chr(13), '')) AS md5_corp, a.amprenta AS md5_asteptat, md5(replace(p.prosrc, chr(13), '')) = a.amprenta AS egal,
       p.prosecdef AS definer, p.provolatile::text AS volatil, p.proconfig::text AS config, pg_get_userbyid(p.proowner) AS proprietar, coalesce(p.proacl::text, '-') AS acl
  FROM (VALUES
          ('public.fn_ctc_drept(boolean)', '124242759e54cc879530f250ad86f561'),
          ('public.fn_ctc_carte_drept(bigint, boolean)', '789f7a6b36a3743a8784fc5ced610583'),
          ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155'),
          ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349'),
          ('public._hr_azi()', 'b4ab0dd33f1f608407aa6d6f29d4ed04'),
          ('public.fn_ctc_config_optiuni()', 'caacf05cf59061a2beae3fd6907bd7fa'),
          ('public.fn_ctc_pccvi_tipuri()', 'b21bcd9accdebd7ac28ad60880d57459'),
          ('public.fn_ctc_pccvi_amprenta(bigint)', 'eb78ad16a7725bed026049130b64a60f'),
          ('public.fn_ctc_pccvi_garda()', '70f1a21b7c6fcfa8ede21cce8d8f4623'),
          ('public.fn_ctc_pccvi_rand_salveaza(bigint, text, text, text, boolean, text, text)', '5fc2dfe18d797c02b4de09dfc4ece97b'),
          ('public.fn_ctc_pccvi_confirma(bigint, text)', '2486f93588ec9505531a4780003ae5ba'),
          ('public.fn_ctc_sudare_optiuni()', '885a6bbdc49d92f9c8a2f4810e80ce02'),
          ('public.fn_ctc_titulari_perioade_interne(bigint)', '18032f811621875e2dcf5581bb413450'),
          ('public.fn_ctc_titulari_interne(bigint, text, date)', '0b234296ec408a5a6c7c41e9a92fa91b')
        -- <<< AMPRENTE PREVIEW
       ) a(semnatura, amprenta)
  LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) ORDER BY 1;
\echo === 0c. cele 9 functii S6 de dupa 20270130a: md5 corp = DETALII 20270130a (egal: toate t); listele S6 de tip / metoda (astepta egal)
SELECT a.semnatura, md5(replace(p.prosrc, chr(13), '')) = a.amprenta AS egal, (SELECT count(*) FROM pg_proc x WHERE x.pronamespace = 'public'::regnamespace AND x.proname = p.proname) AS supraincarcari
  FROM (VALUES ('public.fn_ctc_subtraversare_anuleaza(uuid, bigint, integer, text)', '583edc457c5946422dd4ea7ba1e9a618'), ('public.fn_ctc_subtraversare_garda()', '92c12e8f269fa5e3e9e2ad69dfda0b67'),
               ('public.fn_ctc_subtraversare_intentie(uuid, text, text)', 'eacbda5cad7ae27246c078f3ad9ddc40'), ('public.fn_ctc_subtraversare_intentie_garda()', 'a65f8b7171440053422798985322feaa'),
               ('public.fn_ctc_subtraversare_istoric_scrie()', '694edc21412339db2b6dd341e2db3491'), ('public.fn_ctc_subtraversare_refuz_stergere()', '063fd446d26625f313c6667de57b8833'),
               ('public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, jsonb, text, date, text, text)', 'd77914f3db3fd1d8d39820c6d1952660'),
               ('public.fn_ctc_subtraversari_optiuni()', '554e6b2e9edaff9f57bf56818a58eb44'), ('public.fn_ctc_subtraversari_planse_valide(jsonb)', 'e7bb71b1a8de3aa692ab895c6d8ec187')) a(semnatura, amprenta)
  LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) ORDER BY 1;
SELECT CASE WHEN to_regprocedure('public.fn_ctc_subtraversari_optiuni()') IS NULL THEN 'LIPSA'
            WHEN (SELECT array_agg(x ORDER BY x COLLATE "C") FROM jsonb_array_elements_text(public.fn_ctc_subtraversari_optiuni() -> 'tipuri') x) = ARRAY['fir_curent', 'lest', 'necunoscut', 'tub_protectie']
             AND (SELECT array_agg(x ORDER BY x COLLATE "C") FROM jsonb_array_elements_text(public.fn_ctc_subtraversari_optiuni() -> 'metode') x) = ARRAY['foraj_orizontal', 'necunoscut', 'sapatura_deschisa']
            THEN 'egal' ELSE 'DIFERIT' END AS listele_s6_tip_metoda;
\echo === 0d. ctc_pccvi_randuri in starea S0a: coloanele, trigger-ele, politica (astepta egal / egal / egal)
SELECT CASE WHEN (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attnum) FROM pg_attribute a
                   WHERE a.attrelid = 'public.ctc_pccvi_randuri'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
                  = 'id:bigint:true,carte_id:bigint:true,identificator:text:true,tip_cerinta:text:true,descriere:text:true,faza_determinanta:boolean:true,piesa_ceruta:text:false,sursa:text:true,stare:text:true,creat_de:uuid:true,creat_la:timestamp with time zone:true,actualizat_de:uuid:true,actualizat_la:timestamp with time zone:true'
            THEN 'egal' ELSE 'DIFERIT' END AS coloane,
       CASE WHEN (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text, ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg
                   WHERE tg.tgrelid = 'public.ctc_pccvi_randuri'::regclass AND NOT tg.tgisinternal)
                  = 'trg_ctc_pccvi_fara_stergere:fn_ctc_refuz_stergere():11:O,trg_ctc_pccvi_fara_truncate:fn_ctc_refuz_stergere():34:O,trg_ctc_pccvi_garda:fn_ctc_pccvi_garda():23:O'
            THEN 'egal' ELSE 'DIFERIT' END AS triggere,
       CASE WHEN (SELECT string_agg(p.polname || ':' || p.polcmd::text || ':' || pg_get_expr(p.polqual, p.polrelid), ' | ' ORDER BY p.polname COLLATE "C") FROM pg_policy p
                   WHERE p.polrelid = 'public.ctc_pccvi_randuri'::regclass) = 'ctc_pccvi_randuri_select:r:fn_ctc_carte_drept(carte_id, false)'
            THEN 'egal' ELSE 'DIFERIT' END AS politica;

\echo === 1. DATELE (numarate): carti; randuri PCCVI pe stare si sursa; confirmari; profilul transgaz v1 activ (astepta 1)
SELECT (SELECT count(*) FROM public.ctc_carti) AS carti, (SELECT count(*) FROM public.ctc_carte_configuratii WHERE stare = 'activa') AS carti_cu_configuratie,
       (SELECT count(*) FROM public.ctc_pccvi_confirmari) AS confirmari_pccvi,
       (SELECT count(*) FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1 AND v.stare = 'activa') AS transgaz_v1_activ;
SELECT r.stare, r.sursa, count(*) AS randuri_pccvi FROM public.ctc_pccvi_randuri r GROUP BY 1, 2 ORDER BY 1, 2;

\echo === 2. obiectele din afara S0a care citesc ctc_pccvi_randuri (informativ: migrarea nu schimba tabelul; noul FK il ia ca tinta)
SELECT p.oid::regprocedure::text AS functie FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
   AND NOT (n.nspname = 'public' AND p.proname LIKE 'fn\_ctc\_pccvi%')
   AND p.prosrc ~* '[[:<:]]ctc_pccvi_randuri[[:>:]]'
UNION ALL
SELECT 'vedere ' || rw.ev_class::regclass::text FROM pg_depend d JOIN pg_rewrite rw ON rw.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
 WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = 'public.ctc_pccvi_randuri'::regclass
ORDER BY 1;

\echo === 3. lock-urile tinute acum pe tintele migrarii de alte sesiuni (SHARE ROW EXCLUSIVE NOWAIT: ROW EXCLUSIVE si mai tari = refuz 55P03, nimic schimbat)
SELECT l.relation::regclass::text AS relatia, l.mode::text, l.granted, count(*) AS n FROM pg_locks l
 WHERE l.relation IN ('public.ctc_carti'::regclass, 'public.ctc_profil_versiuni'::regclass, 'public.ctc_pccvi_randuri'::regclass) AND l.pid <> pg_backend_pid()
 GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;

\echo === 4. sesiunile active
SELECT count(*) AS sesiuni_active_altele, count(*) FILTER (WHERE state = 'active') AS in_executie
  FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend';

ROLLBACK;
