-- PREVIEW READ-ONLY pentru PRODUCTIE inaintea migrarii 20270123a (CTC S0b: registrul comun + sursele extinse din ctc_documente_carte). NIMIC scris:
-- o tranzactie REPEATABLE READ READ ONLY cu ROLLBACK. Il ruleaza chat-ul (psql -X -v ON_ERROR_STOP=1 -f <fisier> > ...), iesirea merge in raportul probei.
-- Ce arata: (0) istoricul recent, ca 20270122a (S0a) e aplicata si ca nu exista obiecte 20270123a; amprentele cerute de $pre$ (5 corpuri);
-- (1) ctc_documente_carte: CHECK-urile surselor (asteptat EXACT definitiile din 20260930h), trigger-ele (asteptat DOAR ctc_documente_carte_updated_at),
--     randurile pe fiecare sursa / bucket si cate ar fi RESPINSE de noul CHECK (asteptat 0: aplicarea nu modifica date);
-- (2) coloanele citite de migrare (tipuri); (3) ce exista in sursele noi (buletine NDT pe stare, arhiva probelor cu / fara fisier, fara nume);
-- (4) lock-urile tinute acum pe tabelele blocate de migrare si sesiunile active.
-- Nu contine date personale: conturile si documentele apar doar numarate, proiectele prin id.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = public, pg_temp;

\echo === 0. istoricul din 20270120 incoace; S0a aplicata (astepta t); obiectele 20270123a (astepta 0); fn_ctc_ in afara celor 28 straine (astepta 0)
SELECT (SELECT string_agg(version || ' ' || name, ', ' ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version >= '20270120000000') AS istoric_din_20270120,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270122120000' OR name LIKE '20270122a%') AS s0a_20270122a_in_istoric,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270123120000' OR name LIKE '20270123a%') AS versiunea_20270123_folosita,
       (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND (c.relname LIKE 'ctc\_registru%' OR c.relname = 'v_ctc_registru')) AS obiecte_20270123a,
       EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ctc_documente_carte'::regclass AND a.attname = 'referinta_id' AND NOT a.attisdropped) AS coloana_referinta_id,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%'
          AND p.proname <> ALL (ARRAY['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
                                      'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage',
                                      'fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_ctc_config_valori', 'fn_ctc_pccvi_tipuri',
                                      'fn_ctc_numerotare_valida', 'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_config_setari_valide',
                                      'fn_ctc_unitate_garda', 'fn_ctc_pccvi_garda', 'fn_ctc_config_garda', 'fn_ctc_confirmare_garda', 'fn_ctc_carti_proiect_inghetat',
                                      'fn_ctc_refuz_stergere', 'fn_ctc_config_noua', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza',
                                      'fn_ctc_pccvi_amprenta', 'fn_ctc_pccvi_confirma'])) AS functii_fn_ctc_necunoscute,
       current_setting('server_version_num')::int AS server_version_num;

\echo === 0b. amprentele cerute de $pre$ (coloana egal: toate t), DEFINER / proprietar / acl
SELECT a.semnatura, md5(replace(p.prosrc, chr(13), '')) AS md5_corp, a.amprenta AS md5_asteptat, md5(replace(p.prosrc, chr(13), '')) = a.amprenta AS egal,
       p.prosecdef AS definer, p.provolatile AS volatil, p.proconfig AS config, pg_get_userbyid(p.proowner) AS proprietar, coalesce(p.proacl::text, '-') AS acl
  FROM (VALUES ('public.fn_ctc_drept(boolean)', '124242759e54cc879530f250ad86f561'), ('public.fn_ctc_carte_drept(bigint, boolean)', '789f7a6b36a3743a8784fc5ced610583'),
               ('public.fn_ctc_config_optiuni()', 'caacf05cf59061a2beae3fd6907bd7fa'), ('public.fn_sud_drept_buletine(bigint)', '8c722a84c21eef3321683e8c42df2899'),
               ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155')) a(semnatura, amprenta)
  LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) ORDER BY 1;
SELECT t AS tabel_s0a, (SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.' || t)) AS rls
  FROM unnest(ARRAY['ctc_profiluri', 'ctc_profil_versiuni', 'ctc_profil_pozitii', 'ctc_carte_configuratii', 'ctc_carte_unitati', 'ctc_pccvi_randuri', 'ctc_pccvi_confirmari']) t ORDER BY 1;
\echo === 0c. S0a: datele scheletului (neatinse de 20270123a): configuratii / unitati / PCCVI (numarate)
SELECT (SELECT count(*) FROM public.ctc_carte_configuratii) AS configuratii, (SELECT count(*) FROM public.ctc_carte_unitati) AS unitati,
       (SELECT count(*) FROM public.ctc_pccvi_randuri) AS pccvi_randuri, (SELECT count(*) FROM public.ctc_profil_pozitii) AS pozitii_profil;

\echo === 1a. ctc_documente_carte: CHECK-urile pe sursa / bucket (astepta EXACT 3, cu definitiile 20260930h; coloana egal: toate t)
SELECT k.conname, pg_get_constraintdef(k.oid) AS definitie, k.convalidated,
       pg_get_constraintdef(k.oid) = CASE k.conname
         WHEN 'ctc_documente_carte_sursa_check' THEN 'CHECK ((sursa = ANY (ARRAY[''upload''::text, ''arhiva_comenzi''::text])))'
         WHEN 'ctc_documente_carte_fisier_bucket_check' THEN 'CHECK ((fisier_bucket = ANY (ARRAY[''ctc-documente''::text, ''comenzi-furnizor''::text])))'
         WHEN 'ctc_doc_sursa_coerenta' THEN 'CHECK ((((sursa = ''upload''::text) AND (fisier_bucket = ''ctc-documente''::text)) OR ((sursa = ''arhiva_comenzi''::text) AND (fisier_bucket = ''comenzi-furnizor''::text))))'
       END AS egal
  FROM pg_constraint k WHERE k.conrelid = 'public.ctc_documente_carte'::regclass AND k.contype = 'c' ORDER BY 1;
\echo === 1b. ctc_documente_carte: trigger-ele (astepta DOAR ctc_documente_carte_updated_at), RLS / proprietar, politicile
SELECT (SELECT string_agg(tgname::text || ' (' || tgenabled::text || ')', ', ' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_documente_carte'::regclass AND NOT tgisinternal) AS triggere,
       (SELECT relrowsecurity::text || '/' || relforcerowsecurity::text || '/' || pg_get_userbyid(relowner) FROM pg_class WHERE oid = 'public.ctc_documente_carte'::regclass) AS rls_force_proprietar,
       pg_size_pretty(pg_total_relation_size('public.ctc_documente_carte')) AS marime;
SELECT p.polname, p.polcmd, (SELECT string_agg(pg_get_userbyid(x), ',') FROM unnest(p.polroles) x) AS roluri FROM pg_policy p WHERE p.polrelid = 'public.ctc_documente_carte'::regclass ORDER BY 1;
-- amprenta COMPLETA a politicilor (aceeasi expresie ca in $stare$ al migrarii; astepta egal = t, altfel migrarea refuza)
SELECT a.md5 AS politici_md5, a.md5 = '940e0b2f6c176c9188792baec41bb6df' AS egal
  FROM (SELECT md5(string_agg(p.polname::text || '|' || p.polcmd::text || '|' || p.polpermissive::text || '|'
                              || coalesce((SELECT string_agg(x::regrole::text, ',' ORDER BY x::regrole::text) FROM unnest(p.polroles) x), '') || '|'
                              || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''), chr(10) ORDER BY p.polname::text)) AS md5
          FROM pg_policy p WHERE p.polrelid = 'public.ctc_documente_carte'::regclass) a;
\echo === 1c. randurile existente pe sursa / bucket si cate RESPINGE noul CHECK al coerentei (cu referinta_id NULL pe toate; astepta respinse = 0)
SELECT d.sursa, d.fisier_bucket, count(*) AS randuri, count(*) FILTER (WHERE d.cfd_id IS NOT NULL) AS cu_cfd, count(*) FILTER (WHERE d.fisier_path IS NOT NULL) AS cu_fisier,
       count(*) FILTER (WHERE NOT (
         (d.sursa = 'upload' AND d.fisier_bucket = 'ctc-documente')
         OR (d.sursa = 'arhiva_comenzi' AND d.fisier_bucket = 'comenzi-furnizor'))) AS respinse_de_noul_check
  FROM public.ctc_documente_carte d GROUP BY 1, 2 ORDER BY 1, 2;
SELECT count(*) AS total_randuri, count(*) FILTER (WHERE d.sursa NOT IN ('upload', 'arhiva_comenzi', 'buletin_ndt', 'probe', 'registru')) AS respinse_de_lista_surselor,
       count(*) FILTER (WHERE d.fisier_bucket NOT IN ('ctc-documente', 'comenzi-furnizor', 'izo-ndt', 'executie-contracte')) AS respinse_de_lista_bucketurilor,
       md5(coalesce(jsonb_agg(jsonb_build_array(d.id, d.sursa, d.fisier_bucket, d.fisier_path, d.cfd_id) ORDER BY d.id)::text, '')) AS md5_surse_inainte
  FROM public.ctc_documente_carte d;

\echo === 2. coloanele citite de migrare: cele care NU au tipul asteptat (astepta: 0 randuri)
SELECT c.t, c.col, c.tipuri AS tip_asteptat, i.data_type AS tip_real
  FROM (VALUES
          ('ctc_carti', 'id', 'bigint'), ('ctc_carti', 'proiect_id', 'bigint'),
          ('ctc_documente_carte', 'id', 'bigint'), ('ctc_documente_carte', 'carte_id', 'bigint'), ('ctc_documente_carte', 'sursa', 'text'),
          ('ctc_documente_carte', 'fisier_bucket', 'text'), ('ctc_documente_carte', 'fisier_path', 'text'), ('ctc_documente_carte', 'fisier_nume', 'text'),
          ('ctc_documente_carte', 'fisier_size_bytes', 'bigint'), ('ctc_documente_carte', 'cfd_id', 'bigint'),
          ('sud_buletine', 'id', 'bigint'), ('sud_buletine', 'proiect_id', 'bigint'), ('sud_buletine', 'fisier_path', 'text'), ('sud_buletine', 'fisier_nume', 'text'),
          ('sud_buletine', 'stare', 'text'),
          ('executie_probe_presiune', 'id', 'bigint'), ('executie_probe_presiune', 'proiect_id', 'bigint'), ('executie_probe_presiune', 'fisier_path', 'text'),
          ('executie_probe_presiune', 'fisier_nume', 'text'),
          ('executie_probe_tronsoane', 'id', 'bigint'), ('executie_probe_tronsoane', 'proiect_id', 'bigint'),
          ('employees', 'id', 'integer|bigint'),
          ('ctc_carte_unitati', 'id', 'bigint'), ('ctc_carte_unitati', 'carte_id', 'bigint'), ('ctc_carte_unitati', 'stare', 'text'),
          ('ctc_carte_configuratii', 'numerotare', 'jsonb'), ('ctc_carte_configuratii', 'volume', 'ARRAY'), ('ctc_carte_configuratii', 'profil_versiune_id', 'bigint'),
          ('ctc_profil_pozitii', 'roluri_semnatari', 'ARRAY'), ('ctc_profil_pozitii', 'volum', 'text'), ('ctc_profil_pozitii', 'tip', 'text')) c(t, col, tipuri)
  LEFT JOIN information_schema.columns i ON i.table_schema = 'public' AND i.table_name = c.t AND i.column_name = c.col
 WHERE i.column_name IS NULL OR NOT (i.data_type = ANY (string_to_array(c.tipuri, '|')))
 ORDER BY 1, 2;
SELECT to_regclass('storage.objects') IS NOT NULL AS storage_objects, EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'ctc-documente') AS bucket_ctc_documente,
       EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'izo-ndt') AS bucket_buletin_ndt, EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'executie-contracte') AS bucket_executie_contracte;

\echo === 3. sursele noi (informativ, numarate): buletinele NDT pe stare si proiect; arhiva probelor cu / fara fisier
SELECT b.proiect_id, b.stare, count(*) AS buletine FROM public.sud_buletine b GROUP BY 1, 2 ORDER BY 1, 2;
SELECT p.proiect_id, count(*) AS probe, count(*) FILTER (WHERE p.fisier_path IS NOT NULL) AS cu_fisier FROM public.executie_probe_presiune p GROUP BY 1 ORDER BY 1;
\echo === 3b. cartile pe proiect (id) si cine scrie registrul: conturi cu modulul ctc pe niveluri; employees fara cont (fixtura dry-run-ului alege unul)
SELECT count(*) AS carti, count(*) FILTER (WHERE proiect_id IS NOT NULL) AS cu_proiect FROM public.ctc_carti;
SELECT 'modul ' || u.module || ' / ' || u.access_level AS cine, count(*) AS conturi FROM public.user_module_access u WHERE u.module = 'ctc' OR u.module LIKE 'ctc.%' GROUP BY 1 ORDER BY 1;
SELECT count(*) AS angajati_fara_cont FROM public.employees e WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.employee_id IS NOT NULL AND p.employee_id::bigint = e.id::bigint);

\echo === 4. lock-uri tinute acum pe tabelele blocate de migrare (NOWAIT, bugetul 1 s) si sesiunile active
SELECT l.relation::regclass::text AS tabel, l.locktype, l.mode, l.granted, a.application_name, a.state, left(a.query, 80) AS query
  FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
 WHERE l.relation IN ('public.ctc_carti'::regclass, 'public.ctc_documente_carte'::regclass, 'public.ctc_carte_configuratii'::regclass,
                      'public.ctc_carte_unitati'::regclass, 'public.ctc_profil_pozitii'::regclass) AND l.pid <> pg_backend_pid();
SELECT count(*) AS sesiuni_active_altele, count(*) FILTER (WHERE state = 'active') AS in_executie
  FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend';

ROLLBACK;
