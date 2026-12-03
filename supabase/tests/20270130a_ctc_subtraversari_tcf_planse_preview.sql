-- PREVIEW READ-ONLY pentru PRODUCTIE inaintea migrarii 20270130a (CTC S6+: TCF, lista de planse). NIMIC scris: o tranzactie REPEATABLE READ READ ONLY
-- cu ROLLBACK. Il ruleaza chat-ul (psql -X -v ON_ERROR_STOP=1 -f <fisier> > ...), iesirea merge in raportul probei.
-- Ce arata: (0) istoricul recent, 20270129a aplicata, versiunea 20270130 libera, obiectele 20270130a absente; functiile fn_ctc_ in afara celor 80 straine
-- si a celor 8 S6 (astepta 0); amprentele cerute de $pre$ (S0a + cele 8 functii 20270129a: toate egal = t); coloana plansa si CHECK-urile 20270129a (egal);
-- (1) DATELE registrului (numarate, fara texte): subtraversarile pe categorie si stare, cele cu cod CF (astepta 0: altfel migrarea refuza, decizie umana),
-- cate au plansa, randurile de istoric si cheile; (2) obiectele din afara S6 care cheama salvarea / citesc tabelul (astepta 0); (3) lock-urile tinute acum pe
-- ctc_subtraversari (migrarea ia ACCESS EXCLUSIVE NOWAIT: un lock tinut = refuz 55P03); (4) sesiunile active. Fara date personale.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = public, pg_temp;

\echo === 0. istoricul din 20270125 incoace; 20270129a aplicata (astepta t); versiunea 20270130 libera (astepta f); obiectele 20270130a (astepta f / 0)
SELECT (SELECT string_agg(version || ' ' || name, ', ' ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version >= '20270125000000') AS istoric_din_20270125,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270129120000' OR name LIKE '20270129a%') AS s6_in_istoric,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270130120000' OR name LIKE '20270130a%') AS versiunea_20270130_folosita,
       EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.ctc_subtraversari') AND a.attname = 'planse' AND NOT a.attisdropped) AS coloana_planse,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_ctc_subtraversari_planse_valide') AS validatorul_planselor,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_ctc_subtraversare_salveaza') AS salvari_astepta_1,
       current_setting('server_version_num')::int AS server_version_num;
\echo === 0a. functiile fn_ctc_ in afara celor 80 straine si a celor 8 S6 (astepta 0 randuri)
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
                                'fn_ctc_subtraversari_optiuni', 'fn_ctc_subtraversare_garda', 'fn_ctc_subtraversare_intentie_garda',
                                'fn_ctc_subtraversare_istoric_scrie', 'fn_ctc_subtraversare_refuz_stergere', 'fn_ctc_subtraversare_intentie',
                                'fn_ctc_subtraversare_salveaza', 'fn_ctc_subtraversare_anuleaza'])
 ORDER BY 1;
\echo === 0b. amprentele cerute de $pre$ (coloana egal: toate t): S0a / 20261209a + cele 8 functii 20270129a (md5 corp fara CR, DEFINER, proprietar, acl)
SELECT a.semnatura, md5(replace(p.prosrc, chr(13), '')) AS md5_corp, a.amprenta AS md5_asteptat, md5(replace(p.prosrc, chr(13), '')) = a.amprenta AS egal,
       p.prosecdef AS definer, p.provolatile::text AS volatil, p.proconfig::text AS config, pg_get_userbyid(p.proowner) AS proprietar, coalesce(p.proacl::text, '-') AS acl
  FROM (VALUES ('public.fn_ctc_drept(boolean)', '124242759e54cc879530f250ad86f561'), ('public.fn_ctc_carte_drept(bigint, boolean)', '789f7a6b36a3743a8784fc5ced610583'),
               ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155'),
               ('public.fn_ctc_subtraversari_optiuni()', 'd46b51166fe4ae8ed9c92054765fb687'), ('public.fn_ctc_subtraversare_garda()', '92c12e8f269fa5e3e9e2ad69dfda0b67'),
               ('public.fn_ctc_subtraversare_intentie_garda()', 'a65f8b7171440053422798985322feaa'), ('public.fn_ctc_subtraversare_istoric_scrie()', '694edc21412339db2b6dd341e2db3491'),
               ('public.fn_ctc_subtraversare_refuz_stergere()', '063fd446d26625f313c6667de57b8833'), ('public.fn_ctc_subtraversare_intentie(uuid, text, text)', 'eacbda5cad7ae27246c078f3ad9ddc40'),
               ('public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, text, text, date, text, text)', '3dfcd63cdbfbcd9eab3ecde2ed12b323'),
               ('public.fn_ctc_subtraversare_anuleaza(uuid, bigint, integer, text)', '583edc457c5946422dd4ea7ba1e9a618')) a(semnatura, amprenta)
  LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) ORDER BY 1;
\echo === 0c. ctc_subtraversari: coloana plansa (astepta text:false:false) si CHECK-urile = cele din 20270129a (astepta egal)
SELECT (SELECT format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || a.atthasdef::text FROM pg_attribute a
         WHERE a.attrelid = 'public.ctc_subtraversari'::regclass AND a.attname = 'plansa' AND NOT a.attisdropped) AS coloana_plansa,
       CASE WHEN (SELECT string_agg(k.conname || ': ' || pg_get_constraintdef(k.oid), ' | ' ORDER BY k.conname COLLATE "C") FROM pg_constraint k
                   WHERE k.conrelid = 'public.ctc_subtraversari'::regclass AND k.contype = 'c')
        IS DISTINCT FROM 'ctc_subtraversari_anulata_ck: CHECK (((stare = ''anulata''::text) = ((motiv_anulare IS NOT NULL) AND (anulata_de IS NOT NULL) AND (anulata_la IS NOT NULL)))) | ctc_subtraversari_categorie_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''categorii''::text) ? categorie)) | ctc_subtraversari_categorie_ck: CHECK ((cod ~ ((''^''::text || categorie) || ''([1-9][0-9]{0,2})?$''::text))) | ctc_subtraversari_cod_check: CHECK ((cod ~ (fn_ctc_subtraversari_optiuni() ->> ''cod_re''::text))) | ctc_subtraversari_denumire_check: CHECK (((denumire ~ ''[^[:space:]]''::text) AND (denumire !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(denumire) <= 200))) | ctc_subtraversari_executie_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''executie''::text) ? executie)) | ctc_subtraversari_executie_ck: CHECK (((executie = ''executat''::text) OR (data_executie IS NULL))) | ctc_subtraversari_km_ck: CHECK ((((km_start_m IS NULL) = (km_end_m IS NULL)) AND ((km_start_m IS NULL) OR (km_start_m <= km_end_m)))) | ctc_subtraversari_km_end_m_check: CHECK (((km_end_m IS NULL) OR (km_end_m >= 0))) | ctc_subtraversari_km_start_m_check: CHECK (((km_start_m IS NULL) OR (km_start_m >= 0))) | ctc_subtraversari_lungime_teava_m_check: CHECK (((lungime_teava_m IS NULL) OR ((lungime_teava_m > (0)::numeric) AND (lungime_teava_m <= (100000)::numeric)))) | ctc_subtraversari_lungime_tub_m_check: CHECK (((lungime_tub_m IS NULL) OR ((lungime_tub_m > (0)::numeric) AND (lungime_tub_m <= (100000)::numeric)))) | ctc_subtraversari_metoda_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''metode''::text) ? metoda)) | ctc_subtraversari_motiv_anulare_check: CHECK (((motiv_anulare IS NULL) OR ((motiv_anulare ~ ''[^[:space:]]''::text) AND (motiv_anulare !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(motiv_anulare) <= 500)))) | ctc_subtraversari_motiv_modificare_check: CHECK (((motiv_modificare IS NULL) OR ((motiv_modificare ~ ''[^[:space:]]''::text) AND (motiv_modificare !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(motiv_modificare) <= 500)))) | ctc_subtraversari_observatii_check: CHECK (((observatii IS NULL) OR ((observatii ~ ''[^[:space:]]''::text) AND (observatii !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(observatii) <= 500)))) | ctc_subtraversari_plansa_check: CHECK (((plansa IS NULL) OR ((plansa ~ ''[^[:space:]]''::text) AND (plansa !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(plansa) <= 60)))) | ctc_subtraversari_stare_check: CHECK ((stare = ANY (ARRAY[''activa''::text, ''anulata''::text]))) | ctc_subtraversari_tip_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''tipuri''::text) ? tip)) | ctc_subtraversari_tub_ck: CHECK (((lungime_tub_m IS NULL) OR ((fn_ctc_subtraversari_optiuni() -> ''tipuri_cu_tub''::text) ? tip))) | ctc_subtraversari_versiune_check: CHECK ((versiune >= 1)) | ctc_subtraversari_versiune_ck: CHECK (((versiune = 1) = (motiv_modificare IS NULL)))' THEN  -- CK_20270129a
         'DIFERIT' ELSE 'egal' END AS check_uri_20270129a,
       (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid IN ('public.ctc_subtraversari'::regclass, 'public.ctc_subtraversari_intentii'::regclass,
          'public.ctc_subtraversari_istoric'::regclass) AND tg.tgenabled::text = 'O') AS triggere_active_astepta_9;

\echo === 1. DATELE registrului (numarate): pe categorie si stare; cu plansa; CF (astepta 0 randuri la 1b); istoricul si cheile de intentie
SELECT x.categorie, x.stare, count(*) AS subtraversari, count(*) FILTER (WHERE x.plansa IS NOT NULL) AS cu_plansa
  FROM public.ctc_subtraversari x GROUP BY 1, 2 ORDER BY 1, 2;
\echo === 1b. subtraversarile cu cod CF (id, cod, stare, versiune; astepta 0 randuri — altfel migrarea refuza si decide omul)
SELECT x.id, x.cod, x.stare, x.versiune FROM public.ctc_subtraversari x WHERE x.categorie = 'CF' OR x.cod LIKE 'CF%' ORDER BY x.id;
SELECT (SELECT count(*) FROM public.ctc_subtraversari) AS subtraversari, (SELECT count(*) FROM public.ctc_subtraversari_istoric) AS istoric,
       (SELECT count(*) FROM public.ctc_subtraversari_intentii) AS chei_intentie,
       (SELECT count(*) FROM public.ctc_subtraversari WHERE plansa IS NOT NULL AND (plansa !~ '[^[:space:]]' OR plansa ~ '^[[:space:]]|[[:space:]]$' OR length(plansa) > 60)) AS planse_in_afara_formei_astepta_0;

\echo === 2. obiectele din afara S6 care cheama salvarea / citesc tabelul (astepta 0 randuri; altfel $pre$ / revenirea refuza)
SELECT p.oid::regprocedure::text AS functie_straina FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
   AND NOT (n.nspname = 'public' AND p.proname LIKE 'fn\_ctc\_subtravers%')
   AND p.prosrc ~* '[[:<:]](fn_ctc_subtraversare_salveaza|ctc_subtraversari)[[:>:]]'
UNION ALL
SELECT 'vedere ' || rw.ev_class::regclass::text FROM pg_depend d JOIN pg_rewrite rw ON rw.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
 WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = 'public.ctc_subtraversari'::regclass
ORDER BY 1;

\echo === 3. lock-urile tinute acum pe ctc_subtraversari de alte sesiuni (migrarea ia ACCESS EXCLUSIVE NOWAIT: un lock tinut = refuz 55P03, nimic schimbat)
SELECT l.mode::text, l.granted, count(*) AS n FROM pg_locks l WHERE l.relation = 'public.ctc_subtraversari'::regclass AND l.pid <> pg_backend_pid() GROUP BY 1, 2 ORDER BY 1, 2;

\echo === 4. sesiunile active
SELECT count(*) AS sesiuni_active_altele, count(*) FILTER (WHERE state = 'active') AS in_executie
  FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend';

ROLLBACK;
