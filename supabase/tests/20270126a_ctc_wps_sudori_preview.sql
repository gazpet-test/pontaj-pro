-- PREVIEW READ-ONLY pentru PRODUCTIE inaintea migrarii 20270126a (CTC S9a: WPS / WPQR, poansoane, sudorii pe executie, semnatarii pe rol). NIMIC scris:
-- o tranzactie REPEATABLE READ READ ONLY cu ROLLBACK. Il ruleaza chat-ul (psql -X -v ON_ERROR_STOP=1 -f <fisier> > ...), iesirea merge in raportul probei.
-- Ce arata: (0) istoricul recent, ca S0a / S0b sunt aplicate si ca nu exista obiecte 20270126a; amprentele cerute de $pre$ (5 corpuri); portile Izometrie;
-- (1) ctc_registru_semnaturi: trigger-ele (astepta EXACT cele 3 din S0b), CHECK-urile (astepta cele 7, cu cel rezervat S9a), politica, bifele existente;
-- (2) coloanele citite de migrare (tipuri; astepta 0 randuri) + coloanele NOT NULL fara implicit ale tabelelor in care scrie fixtura dry-run-ului (pentru FIXTURI);
-- (3) datele citite (numarate): autorizatiile de sudor, deciziile HR pe tipurile cu rol de semnatura (pe stare / fara data), rubrica CTC, sudurile
--     Izometriei si cate celule de poanson se desfac dupa regula deciziei 2 (formele separatoarelor); (4) lock-urile si sesiunile.
-- Nu contine date personale: persoanele / documentele apar doar numarate, proiectele prin id. Toate coloanele „char” sunt convertite explicit ::text.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = public, pg_temp;

\echo === 0. istoricul din 20270120 incoace; S0a + S0b aplicate (astepta t / t); versiunea 20270126 libera (astepta f); obiectele 20270126a (astepta 0)
SELECT (SELECT string_agg(version || ' ' || name, ', ' ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version >= '20270120000000') AS istoric_din_20270120,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270122120000' OR name LIKE '20270122a%') AS s0a_in_istoric,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270123120000' OR name LIKE '20270123a%') AS s0b_in_istoric,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270126120000' OR name LIKE '20270126a%') AS versiunea_20270126_folosita,
       (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
          AND (c.relname LIKE 'ctc\_proceduri\_sudare%' OR c.relname LIKE 'ctc\_wps\_wpqr%' OR c.relname LIKE 'ctc\_poansoane%' OR c.relname LIKE 'ctc\_autorizatii\_domeniu%'
               OR c.relname LIKE 'ctc\_sudura\_%' OR c.relname LIKE 'ctc\_sudare\_%')) AS tabele_20270126a,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
          AND (p.proname LIKE 'fn\_ctc\_sudare\_%' OR p.proname LIKE 'fn\_ctc\_sudori\_%' OR p.proname LIKE 'fn\_ctc\_procedura\_%' OR p.proname LIKE 'fn\_ctc\_poans%'
               OR p.proname LIKE 'fn\_ctc\_domeniu\_%' OR p.proname LIKE 'fn\_ctc\_executie\_%' OR p.proname LIKE 'fn\_ctc\_sudor\_%' OR p.proname LIKE 'fn\_ctc\_titulari%'
               OR p.proname LIKE 'fn\_ctc\_semnatari\_%')) AS functii_20270126a,
       current_setting('server_version_num')::int AS server_version_num;
\echo === 0a. functiile fn_ctc_ in afara celor 49 straine (astepta 0 randuri)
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
                                'fn_ctc_doc_sursa_garda'])
 ORDER BY 1;
\echo === 0b. amprentele cerute de $pre$ (coloana egal: toate t), DEFINER / volatil / proprietar / acl
SELECT a.semnatura, md5(replace(p.prosrc, chr(13), '')) AS md5_corp, a.amprenta AS md5_asteptat, md5(replace(p.prosrc, chr(13), '')) = a.amprenta AS egal,
       p.prosecdef AS definer, p.provolatile::text AS volatil, p.proconfig::text AS config, pg_get_userbyid(p.proowner) AS proprietar, coalesce(p.proacl::text, '-') AS acl
  FROM (VALUES ('public.fn_ctc_drept(boolean)', '124242759e54cc879530f250ad86f561'), ('public.fn_ctc_carte_drept(bigint, boolean)', '789f7a6b36a3743a8784fc5ced610583'),
               ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155'),
               ('public.fn_ctc_registru_semn_garda()', '13871eea784fdda12ba4744450f5f1e5'),
               ('public.fn_ctc_registru_bifa(uuid, bigint, text, integer, text, date)', '2cdc7288e22a62ecf410d54ba22ff296')) a(semnatura, amprenta)
  LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) ORDER BY 1;
\echo === 0c. portile Izometrie (astepta {} = verzi) si stampilele lor
SELECT public.fn_izo_porti_lipsa()::text AS porti_lipsa;
SELECT f AS functie, obj_description(to_regprocedure('public.' || f || '()'), 'pg_proc') AS stampila
  FROM unnest(ARRAY['fn_izo_porti_definitii', 'fn_izo_porti_e3_definitii', 'fn_izo_porti_e3b_definitii', 'fn_izo_porti_e4_definitii', 'fn_izo_porti_e4b_definitii']) f ORDER BY 1;

\echo === 1. ctc_registru_semnaturi (S0b): trigger-ele (astepta EXACT 3), CHECK-urile (astepta 7, cu hr_decizie_s9a_ck = CHECK ((hr_decizie_id IS NULL))), politica, bifele
SELECT (SELECT string_agg(tgname::text || ' (' || tgenabled::text || ')', ', ' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_registru_semnaturi'::regclass AND NOT tgisinternal) AS triggere,
       (SELECT relrowsecurity::text || '/' || relforcerowsecurity::text || '/' || pg_get_userbyid(relowner) FROM pg_class WHERE oid = 'public.ctc_registru_semnaturi'::regclass) AS rls_force_proprietar;
SELECT k.conname::text, pg_get_constraintdef(k.oid) AS definitie, k.convalidated FROM pg_constraint k WHERE k.conrelid = 'public.ctc_registru_semnaturi'::regclass AND k.contype::text = 'c' ORDER BY 1;
SELECT p.polname::text, p.polcmd::text, p.polpermissive, pg_get_expr(p.polqual, p.polrelid) AS using_expr FROM pg_policy p WHERE p.polrelid = 'public.ctc_registru_semnaturi'::regclass ORDER BY 1;
SELECT count(*) AS bife, count(*) FILTER (WHERE stare = 'activa') AS active, count(*) FILTER (WHERE hr_decizie_id IS NOT NULL) AS cu_hr_decizie_id_astepta_0,
       count(*) FILTER (WHERE employee_id IS NOT NULL AND rol IN ('rte', 'rts', 'sef_santier')) AS angajati_pe_roluri_hr
  FROM public.ctc_registru_semnaturi;

\echo === 2. coloanele citite de migrare: cele care NU au tipul asteptat (astepta: 0 randuri)
SELECT c.t, c.col, c.tipuri AS tip_asteptat, i.data_type AS tip_real
  FROM (VALUES
          ('ctc_carti', 'id', 'bigint'), ('ctc_carti', 'proiect_id', 'bigint'),
          ('ctc_registru_semnaturi', 'id', 'bigint'), ('ctc_registru_semnaturi', 'document_id', 'bigint'), ('ctc_registru_semnaturi', 'carte_id', 'bigint'),
          ('ctc_registru_semnaturi', 'rol', 'text'), ('ctc_registru_semnaturi', 'employee_id', 'integer'), ('ctc_registru_semnaturi', 'extern_nume', 'text'),
          ('ctc_registru_semnaturi', 'data_semnare', 'date'), ('ctc_registru_semnaturi', 'hr_decizie_id', 'bigint'), ('ctc_registru_semnaturi', 'stare', 'text'),
          ('ctc_responsabili', 'employee_id', 'integer'), ('ctc_responsabili', 'de_la', 'date'), ('ctc_responsabili', 'pana_la', 'date'),
          ('hr_decizii', 'id', 'bigint'), ('hr_decizii', 'tip_cod', 'text'), ('hr_decizii', 'nivel', 'text'), ('hr_decizii', 'proiect_id', 'bigint'),
          ('hr_decizii', 'employee_id', 'integer'), ('hr_decizii', 'data_efect', 'date'), ('hr_decizii', 'data_efect_pana', 'date'), ('hr_decizii', 'stare', 'text'),
          ('hr_decizii', 'inlocuieste_id', 'bigint'), ('hr_decizii', 'revoca_id', 'bigint'),
          ('hr_autorizatii', 'id', 'bigint|integer'), ('hr_autorizatii', 'tip_id', 'integer|bigint'), ('hr_autorizatii', 'employee_id', 'bigint|integer'),
          ('hr_autorizatii', 'extern_id', 'bigint|integer'), ('hr_autorizatii', 'numar_autorizatie', 'text|character varying'),
          ('hr_autorizatii', 'emitent', 'text|character varying'), ('hr_autorizatii', 'data_emitere', 'date'), ('hr_autorizatii', 'data_expirare', 'date'),
          ('hr_autorizatii', 'fara_expirare', 'boolean'), ('hr_autorizatii', 'procedeu_sudura', 'text|character varying'),
          ('hr_autorizatii', 'diametru_teava_mm', 'numeric|integer|double precision|real'), ('hr_autorizatii', 'inlocuita_de_id', 'bigint|integer'),
          ('hr_autorizatii', 'deleted_at', 'timestamp with time zone|timestamp without time zone'),
          ('hr_autorizatii_tipuri', 'id', 'integer|bigint'), ('hr_autorizatii_tipuri', 'categorie', 'text|character varying'),
          ('hr_personal_extern', 'id', 'bigint|integer'), ('hr_personal_extern', 'nume', 'text|character varying'), ('hr_personal_extern', 'firma', 'text|character varying'),
          ('employees', 'id', 'integer|bigint'), ('employees', 'name', 'text|character varying'),
          ('izo_suduri', 'id', 'bigint'), ('izo_suduri', 'proiect_id', 'bigint'), ('izo_suduri', 'tronson_id', 'bigint'), ('izo_suduri', 'nr', 'integer'),
          ('izo_suduri', 'sufix', 'text'), ('izo_suduri', 'stare', 'text'), ('izo_suduri', 'poanson', 'text'), ('izo_suduri', 'data_sudura', 'date'),
          ('executie_tronsoane', 'id', 'bigint'), ('executie_tronsoane', 'proiect_id', 'bigint'), ('executie_tronsoane', 'cod', 'text')) c(t, col, tipuri)
  LEFT JOIN information_schema.columns i ON i.table_schema = 'public' AND i.table_name = c.t AND i.column_name = c.col
 WHERE i.column_name IS NULL OR NOT (i.data_type = ANY (string_to_array(c.tipuri, '|')))
 ORDER BY 1, 2;
\echo === 2b. FIXTURI dry-run: coloanele NOT NULL fara valoare implicita ale tabelelor in care scrie fixtura (se completeaza blocul FIXTURI daca apar altele)
SELECT i.table_name::text AS tabel, string_agg(i.column_name::text || ':' || i.data_type::text, ', ' ORDER BY i.ordinal_position) AS not_null_fara_implicit
  FROM information_schema.columns i
 WHERE i.table_schema = 'public' AND i.is_nullable = 'NO' AND i.column_default IS NULL AND i.is_identity = 'NO'
   AND i.table_name IN ('employees', 'hr_personal_extern', 'hr_autorizatii', 'hr_autorizatii_tipuri', 'hr_decizii', 'izo_suduri', 'izo_dosar_importuri', 'executie_proiecte',
                        'executie_tronsoane', 'ctc_carti', 'ctc_responsabili', 'profiles')
 GROUP BY 1 ORDER BY 1;
SELECT g.tgrelid::regclass::text AS tabel, string_agg(g.tgname::text || ' (' || g.tgenabled::text || ')', ', ' ORDER BY g.tgname::text) AS triggere
  FROM pg_trigger g WHERE NOT g.tgisinternal AND g.tgrelid IN ('public.hr_decizii'::regclass, 'public.hr_autorizatii'::regclass, 'public.hr_personal_extern'::regclass,
                                                               'public.izo_suduri'::regclass, 'public.employees'::regclass)
 GROUP BY 1 ORDER BY 1;
SELECT to_regclass('storage.objects') IS NOT NULL AS storage_objects, EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'ctc-documente') AS bucket_ctc_documente,
       to_regclass('public.izo_dosar_importuri') IS NOT NULL AS izo_dosar_importuri;

\echo === 3. datele citite (numarate): autorizatiile de sudor; deciziile HR pe rolurile cu sursa; rubrica CTC
SELECT count(*) AS autorizatii_sudor, count(*) FILTER (WHERE a.deleted_at IS NULL) AS nesterse, count(*) FILTER (WHERE a.extern_id IS NOT NULL) AS la_externi,
       count(*) FILTER (WHERE a.data_emitere IS NULL) AS fara_emitere, count(*) FILTER (WHERE a.data_expirare IS NULL AND NOT coalesce(a.fara_expirare, false)) AS fara_expirare_si_fara_bifa
  FROM public.hr_autorizatii a JOIN public.hr_autorizatii_tipuri t ON t.id = a.tip_id WHERE t.categorie = 'sudura';
SELECT d.tip_cod::text, d.stare::text, d.nivel::text, count(*) AS decizii, count(*) FILTER (WHERE d.data_efect IS NULL) AS fara_data_efect,
       count(*) FILTER (WHERE d.data_efect_pana IS NOT NULL) AS cu_data_efect_pana, count(*) FILTER (WHERE d.employee_id IS NULL) AS fara_angajat,
       count(*) FILTER (WHERE d.stare IN ('inlocuita', 'revocata') AND NOT EXISTS (SELECT 1 FROM public.hr_decizii s WHERE (s.inlocuieste_id = d.id OR s.revoca_id = d.id)
                          AND s.stare IN ('emisa', 'semnata', 'inlocuita', 'revocata'))) AS inlocuite_fara_succesor_emis
  FROM public.hr_decizii d WHERE d.tip_cod IN ('RTE', 'RTE_MEC', 'RTS', 'SEF_SANTIER', 'CTC_QC') GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;
SELECT count(*) AS rubrica_ctc, count(*) FILTER (WHERE activ) AS active, min(de_la) AS primul_de_la FROM public.ctc_responsabili;
\echo === 3b. sudurile Izometriei: celulele de poanson dupa regula deciziei 2 (separatoare / , + spatiu); „alte_forme” = necunoscut la desfacere
SELECT count(*) AS suduri, count(*) FILTER (WHERE s.poanson IS NULL OR btrim(s.poanson) = '') AS fara_poanson,
       count(*) FILTER (WHERE upper(btrim(s.poanson, E'/,+ \t\r\n')) ~ '^[A-Z0-9][A-Z0-9.-]{0,19}([/,+[:space:]]+[A-Z0-9][A-Z0-9.-]{0,19})*$') AS se_desfac,
       count(*) FILTER (WHERE s.poanson ~ ';') AS cu_punct_si_virgula,
       count(*) FILTER (WHERE btrim(coalesce(s.poanson, '')) <> '' AND NOT (upper(btrim(s.poanson, E'/,+ \t\r\n')) ~ '^[A-Z0-9][A-Z0-9.-]{0,19}([/,+[:space:]]+[A-Z0-9][A-Z0-9.-]{0,19})*$')) AS alte_forme,
       count(*) FILTER (WHERE s.data_sudura IS NULL) AS fara_data_sudura
  FROM public.izo_suduri s WHERE s.stare <> 'anulata';
SELECT s.proiect_id, count(*) AS suduri FROM public.izo_suduri s WHERE s.stare <> 'anulata' GROUP BY 1 ORDER BY 1;

\echo === 4. lock-uri tinute acum pe tabelul blocat de migrare (NOWAIT, bugetul 1 s) si sesiunile active
SELECT l.relation::regclass::text AS tabel, l.locktype::text, l.mode::text, l.granted, a.application_name, a.state, left(a.query, 80) AS query
  FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
 WHERE l.relation = 'public.ctc_registru_semnaturi'::regclass AND l.pid <> pg_backend_pid();
SELECT count(*) AS sesiuni_active_altele, count(*) FILTER (WHERE state = 'active') AS in_executie
  FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend';

ROLLBACK;
