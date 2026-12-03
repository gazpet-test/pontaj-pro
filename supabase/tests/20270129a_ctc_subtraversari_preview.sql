-- PREVIEW READ-ONLY pentru PRODUCTIE inaintea migrarii 20270129a (CTC S6: registrul subtraversarilor). NIMIC scris: o tranzactie REPEATABLE READ READ ONLY
-- cu ROLLBACK. Il ruleaza chat-ul (psql -X -v ON_ERROR_STOP=1 -f <fisier> > ...), iesirea merge in raportul probei.
-- Ce arata: (0) istoricul recent, ca S0a / S0b / S9a / S9a+ sunt aplicate si ca nu exista obiecte 20270129a; functiile fn_ctc_ in afara celor 80 straine
-- (astepta 0); amprentele cerute de $pre$ (3 corpuri); tipul de unitate „subtraversare” si trigger-ul S0a de pe ctc_carti; (1) ctc_carti (singurul obiect
-- existent atins: FK-ul nou): trigger-ele, FK-urile care il refera, lock-urile tinute acum pe el; (2) coloanele citite de migrare (tipuri; astepta 0 randuri) +
-- coloanele NOT NULL fara implicit ale tabelelor in care scrie fixtura dry-run-ului (pentru FIXTURI); (3) datele citite (numarate): cartile cu / fara
-- proiect si configuratie, unitatile de tip subtraversare, tronsoanele, si sudurile Izometriei cu traversarea in cheie („@TD<n>”, legatura de doar citire
-- din ecran); (4) sesiunile active. Fara date personale: proiectele / cartile prin id, sudurile numarate. Toate coloanele „char” sunt convertite ::text.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = public, pg_temp;

\echo === 0. istoricul din 20270120 incoace; S0a / S0b / S9a / S9a+ aplicate (astepta t / t / t / t); versiunea 20270129 libera (astepta f); obiectele 20270129a (astepta 0 / 0 / 0)
SELECT (SELECT string_agg(version || ' ' || name, ', ' ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version >= '20270120000000') AS istoric_din_20270120,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270122120000' OR name LIKE '20270122a%') AS s0a_in_istoric,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270123120000' OR name LIKE '20270123a%') AS s0b_in_istoric,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270126120000' OR name LIKE '20270126a%') AS s9a_in_istoric,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270127120000' OR name LIKE '20270127a%') AS s9a_plus_in_istoric,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270129120000' OR name LIKE '20270129a%') AS versiunea_20270129_folosita,
       (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'ctc\_subtravers%') AS relatii_20270129a,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_subtravers%') AS functii_20270129a,
       (SELECT count(*) FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_ctc\_subtravers%') AS triggere_20270129a,
       current_setting('server_version_num')::int AS server_version_num;
\echo === 0a. functiile fn_ctc_ in afara celor 80 straine (astepta 0 randuri) + numarul celor straine prezente (astepta 80)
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
                                'fn_ctc_sudori_propune', 'fn_ctc_sudori_verificare', 'fn_ctc_titulari', 'fn_ctc_semnatari_perioade', 'fn_ctc_semnatari_verifica'])
 ORDER BY 1;
SELECT count(DISTINCT p.proname) AS straine_prezente_astepta_80 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%'
   AND p.proname NOT LIKE 'fn\_ctc\_subtravers%';
\echo === 0b. amprentele cerute de $pre$ (coloana egal: toate t), DEFINER / volatil / proprietar / acl
SELECT a.semnatura, md5(replace(p.prosrc, chr(13), '')) AS md5_corp, a.amprenta AS md5_asteptat, md5(replace(p.prosrc, chr(13), '')) = a.amprenta AS egal,
       p.prosecdef AS definer, p.provolatile::text AS volatil, p.proconfig::text AS config, pg_get_userbyid(p.proowner) AS proprietar, coalesce(p.proacl::text, '-') AS acl
  FROM (VALUES ('public.fn_ctc_drept(boolean)', '124242759e54cc879530f250ad86f561'), ('public.fn_ctc_carte_drept(bigint, boolean)', '789f7a6b36a3743a8784fc5ced610583'),
               ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155')) a(semnatura, amprenta)
  LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) ORDER BY 1;
\echo === 0c. S0a: tipul de unitate subtraversare (astepta t) si trigger-ul de inghetare a proiectului cartii (astepta O = activ)
SELECT coalesce(public.fn_ctc_config_optiuni() -> 'unitati' -> 'tipuri' ? 'subtraversare', false) AS tip_subtraversare,
       (SELECT tg.tgenabled::text FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_carti'::regclass AND tg.tgname = 'trg_ctc_carti_proiect_inghetat' AND NOT tg.tgisinternal) AS trigger_inghetare,
       (SELECT relrowsecurity::text FROM pg_class WHERE oid = 'public.ctc_carte_configuratii'::regclass) AS rls_configuratii,
       (SELECT relrowsecurity::text FROM pg_class WHERE oid = 'public.ctc_carte_unitati'::regclass) AS rls_unitati;

\echo === 1. ctc_carti (singurul obiect existent atins: FK-ul nou ctc_subtraversari.carte_id): trigger-ele utilizator (trg_ctc_ astepta EXACT trg_ctc_carti_proiect_inghetat), FK-urile care il refera, lock-urile de acum
SELECT string_agg(tgname::text || ' (' || tgenabled::text || ')', ', ' ORDER BY tgname::text) AS triggere_utilizator
  FROM pg_trigger WHERE tgrelid = 'public.ctc_carti'::regclass AND NOT tgisinternal;
SELECT k.conrelid::regclass::text AS tabel, k.conname::text AS fk FROM pg_constraint k WHERE k.contype::text = 'f' AND k.confrelid = 'public.ctc_carti'::regclass ORDER BY 1, 2;
SELECT l.mode::text, l.granted, count(*) AS n FROM pg_locks l WHERE l.relation = 'public.ctc_carti'::regclass AND l.pid <> pg_backend_pid() GROUP BY 1, 2 ORDER BY 1, 2;

\echo === 2. coloanele citite de migrare: cele care NU au tipul asteptat (astepta: 0 randuri)
SELECT c.t, c.col, c.tipuri AS tip_asteptat, i.data_type AS tip_real
  FROM (VALUES
          ('ctc_carti', 'id', 'bigint'), ('ctc_carti', 'proiect_id', 'bigint'),
          ('ctc_carte_configuratii', 'carte_id', 'bigint'), ('ctc_carte_configuratii', 'stare', 'text'),
          ('ctc_carte_unitati', 'id', 'bigint'), ('ctc_carte_unitati', 'carte_id', 'bigint'), ('ctc_carte_unitati', 'tip', 'text'), ('ctc_carte_unitati', 'stare', 'text'),
          ('executie_tronsoane', 'id', 'bigint'), ('executie_tronsoane', 'proiect_id', 'bigint')) c(t, col, tipuri)
  LEFT JOIN information_schema.columns i ON i.table_schema = 'public' AND i.table_name = c.t AND i.column_name = c.col
 WHERE i.column_name IS NULL OR NOT (i.data_type = ANY (string_to_array(c.tipuri, '|')))
 ORDER BY 1, 2;
\echo === 2b. FIXTURI dry-run: coloanele NOT NULL fara valoare implicita ale tabelelor in care scrie fixtura (se completeaza blocul FIXTURI daca apar altele)
SELECT i.table_name::text AS tabel, string_agg(i.column_name::text || ':' || i.data_type::text, ', ' ORDER BY i.ordinal_position) AS not_null_fara_implicit
  FROM information_schema.columns i
 WHERE i.table_schema = 'public' AND i.is_nullable = 'NO' AND i.column_default IS NULL AND i.is_identity = 'NO'
   AND i.table_name IN ('profiles', 'user_module_access', 'app_modules', 'executie_proiecte', 'executie_tronsoane', 'executie_acces_proiect', 'ctc_carti')
 GROUP BY 1 ORDER BY 1;
SELECT g.tgrelid::regclass::text AS tabel, string_agg(g.tgname::text || ' (' || g.tgenabled::text || ')', ', ' ORDER BY g.tgname::text) AS triggere
  FROM pg_trigger g WHERE NOT g.tgisinternal AND g.tgrelid IN ('public.executie_proiecte'::regclass, 'public.executie_tronsoane'::regclass, 'public.ctc_carti'::regclass,
                                                               'public.executie_acces_proiect'::regclass)
 GROUP BY 1 ORDER BY 1;

\echo === 3. datele citite (numarate): cartile (cu proiect, cu configuratie activa), unitatile de tip subtraversare, tronsoanele proiectelor cu carte
SELECT count(*) AS carti, count(*) FILTER (WHERE c.proiect_id IS NOT NULL) AS cu_proiect,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = c.id AND k.stare = 'activa')) AS cu_configuratie_activa
  FROM public.ctc_carti c;
SELECT u.carte_id, count(*) FILTER (WHERE u.stare = 'activa') AS subtraversari_active, count(*) FILTER (WHERE u.stare = 'retrasa') AS retrase
  FROM public.ctc_carte_unitati u WHERE u.tip = 'subtraversare' GROUP BY 1 ORDER BY 1;
SELECT c.id AS carte_id, c.proiect_id, (SELECT count(*) FROM public.executie_tronsoane t WHERE t.proiect_id = c.proiect_id) AS tronsoane
  FROM public.ctc_carti c WHERE c.proiect_id IS NOT NULL ORDER BY 1;
\echo === 3b. sudurile Izometriei cu traversarea in cheie (sufixul „@TD<n>”, v3.1): pe proiect si cod de traversare (legatura de doar citire din ecran)
SELECT s.proiect_id, substring(s.sufix FROM '@(TD[0-9]+)') AS traversare, count(*) AS suduri, count(*) FILTER (WHERE s.stare = 'anulata') AS anulate
  FROM public.izo_suduri s WHERE s.sufix LIKE '%@TD%' GROUP BY 1, 2 ORDER BY 1, 2;

\echo === 4. sesiunile active (migrarea creeaza obiecte noi; singurul lock pe un obiect existent = SHARE ROW EXCLUSIVE pe ctc_carti, cat dureaza CREATE TABLE)
SELECT count(*) AS sesiuni_active_altele, count(*) FILTER (WHERE state = 'active') AS in_executie
  FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend';

ROLLBACK;
