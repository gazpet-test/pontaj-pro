-- PREVIEW READ-ONLY pentru PRODUCTIE inaintea migrarilor 20270208a (etapa 1a) si 20270208b (etapa 1b) — Financiar: importul WinMentor Expert v5.1.
-- NIMIC scris: o tranzactie REPEATABLE READ READ ONLY cu ROLLBACK. Il ruleaza chat-ul inaintea aplicarii (psql -X -v ON_ERROR_STOP=1 -f <fisier> > ...);
-- iesirea merge in raport. DOAR NUMARATORI si nume de obiecte: niciun nume de persoana, partener, email sau id de cont.
-- Ce arata: (0) istoricul, versiunile 20270208120000 / 20270208130000 libere, obiectele noi (astepta 0), rolul contab_owner (astepta f);
-- (1) forma v12 a tabelelor vechi (10 / 15 coloane, tipurile numeric(14,2), UNIQUE(luna), politicile si trigger-ele de azi, drepturile API);
-- (2) ETALONUL iulie (anti-drift 1b): numarul de importuri (astepta 1, luna 2026-07-01), linii, sume, cate linii au nume (astepta 357), sume cu > 2 zecimale (astepta 0);
-- (3) seed-ul dictionarului: maparile din contab_santier_map (cate, cate cu proiect, cate normalizeaza la fel cu proiecte diferite — astepta 0), categoriile fixe
--     prezente ca santier_text (PARC AUTO / SEDIU / ACHIZITII / INVESTITII);
-- (4) drepturile de care are nevoie postgres (CREATEROLE, CREATE pe public, rolurile API); modulul financiar in app_modules;
-- (5) cine citeste azi tabelele contab (conturi cu modulul financiar / sub-chei financiar.*), lock-urile tinute pe tabelele tinta, tranzactiile lungi.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = public, pg_temp;

\echo === 0. istoricul din 20270201 incoace; versiunile 20270208120000 / 20270208130000 libere (astepta f); obiecte noi (astepta 0); rolul contab_owner (astepta f)
SELECT (SELECT string_agg(version || ' ' || name, ', ' ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version >= '20270201000000') AS istoric_din_20270201,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version IN ('20270208120000', '20270208130000') OR name LIKE '20270208%') AS versiuni_20270208_folosite,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_%') AS functii_contab_astepta_0,
       (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'contab\_%'
          AND c.relname NOT IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map')) AS tabele_contab_noi_astepta_0,
       EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'contab_owner') AS rol_contab_owner_exista,
       (SELECT count(*) FROM public.app_modules m WHERE m.key LIKE 'financiar.contab\_%') AS chei_contab_astepta_0,
       current_setting('server_version_num')::int AS server_version_num;

\echo === 1. forma v12 a tabelelor vechi: coloane (astepta 10 / 15 / 3), tipurile sumelor (astepta numeric(14,2)), UNIQUE(luna) (t), politicile si trigger-ele (astepta 4 politici, 0 trigger-e), drepturile API
SELECT (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contab_expert_importuri') AS col_importuri,
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contab_expert_linii') AS col_linii,
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contab_santier_map') AS col_santier_map,
       (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ', ' ORDER BY a.attname) FROM pg_attribute a WHERE a.attrelid = 'public.contab_expert_linii'::regclass AND a.attname IN ('venit', 'cheltuiala')) AS tipuri_linii,
       (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ', ' ORDER BY a.attname) FROM pg_attribute a WHERE a.attrelid = 'public.contab_expert_importuri'::regclass AND a.attname IN ('total_venit', 'total_cheltuiala')) AS tipuri_importuri,
       EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.contab_expert_importuri'::regclass AND k.conname = 'contab_expert_importuri_luna_key' AND k.contype = 'u') AS unique_luna,
       (SELECT string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text, ' | ' ORDER BY c.relname, p.polname) FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
          WHERE c.relname IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map')) AS politici,
       (SELECT count(*) FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid WHERE NOT tg.tgisinternal AND c.relname IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map')) AS trigger_e_astepta_0,
       (SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, '-'), ' | ' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map')) AS acl;

\echo === 2. ETALONUL iulie (anti-drift 1b): importuri (astepta 1, luna 2026-07-01), linii, sume, linii cu nume (astepta 357), sume cu > 2 zecimale (astepta 0)
SELECT (SELECT count(*) FROM public.contab_expert_importuri) AS importuri_astepta_1,
       (SELECT string_agg(i.id || ':' || i.luna::text || ':' || coalesce(i.nr_linii::text, '-') || ':' || coalesce(i.total_venit::text, '-') || ':' || coalesce(i.total_cheltuiala::text, '-'), ' | ' ORDER BY i.id) FROM public.contab_expert_importuri i) AS importuri_id_luna_nr_venit_chelt,
       (SELECT count(*) FROM public.contab_expert_linii) AS linii, (SELECT sum(venit) FROM public.contab_expert_linii) AS suma_venit, (SELECT sum(cheltuiala) FROM public.contab_expert_linii) AS suma_chelt,
       (SELECT count(*) FROM public.contab_expert_linii WHERE persoana_nume IS NOT NULL) AS linii_cu_nume_astepta_357,
       (SELECT count(*) FROM public.contab_expert_linii l WHERE l.venit <> round(l.venit, 2) OR l.cheltuiala <> round(l.cheltuiala, 2)) AS sume_peste_2_zecimale_astepta_0,
       (SELECT count(*) FROM public.contab_expert_linii WHERE proiect_id IS NULL) AS linii_fara_proiect, (SELECT count(DISTINCT santier_text) FROM public.contab_expert_linii) AS santiere_distincte;

\echo === 3. seed-ul dictionarului din contab_santier_map: randuri, cu proiect, contradictii dupa normalizare (astepta 0), categoriile fixe prezente
SELECT (SELECT count(*) FROM public.contab_santier_map) AS mapari, (SELECT count(*) FROM public.contab_santier_map WHERE proiect_id IS NOT NULL) AS mapari_cu_proiect,
       (SELECT count(*) FROM (SELECT upper(nullif(btrim(regexp_replace(replace(m.santier_text, chr(160), ' '), '[[:space:]]+', ' ', 'g')), '')) n FROM public.contab_santier_map m WHERE m.proiect_id IS NOT NULL GROUP BY 1 HAVING count(DISTINCT m.proiect_id) > 1) x) AS contradictii_astepta_0,
       (SELECT count(DISTINCT upper(nullif(btrim(regexp_replace(replace(m.santier_text, chr(160), ' '), '[[:space:]]+', ' ', 'g')), ''))) FROM public.contab_santier_map m WHERE m.proiect_id IS NOT NULL) AS contracte_seed,
       (SELECT string_agg(m.santier_text || '→' || coalesce(m.proiect_id::text, 'NULL'), ' | ' ORDER BY m.santier_text) FROM public.contab_santier_map m WHERE upper(btrim(m.santier_text)) IN ('PARC AUTO', 'SEDIU', 'ACHIZITII', 'INVESTITII')) AS categorii_fixe_azi,
       (SELECT count(*) FROM public.executie_proiecte e WHERE e.id IN (SELECT proiect_id FROM public.contab_santier_map WHERE proiect_id IS NOT NULL)) AS proiecte_tinta_existente;

\echo === 4. drepturile lui postgres (CREATEROLE t, CREATE pe public t), rolurile API (3), modulul financiar (t), sub-chei financiar.* de azi
SELECT (SELECT rolcreaterole FROM pg_roles WHERE rolname = current_user) AS createrole, has_schema_privilege('public', 'CREATE') AS create_public,
       (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')) AS roluri_api_astepta_3,
       EXISTS (SELECT 1 FROM public.app_modules WHERE key = 'financiar') AS modul_financiar,
       (SELECT string_agg(key, ', ' ORDER BY key) FROM public.app_modules WHERE key LIKE 'financiar.%') AS sub_chei_financiar,
       to_regprocedure('public.fn_izo_porti_lipsa()') IS NOT NULL AS porti_izo_prezente, public.fn_izo_porti_lipsa() AS porti_izo_lipsa_astepta_gol;

\echo === 5. cine citeste azi (numaratori): conturi cu modulul financiar / sub-chei; lock-uri pe tabelele tinta (astepta 0); tranzactii > 5 s (astepta 0)
SELECT (SELECT count(DISTINCT profile_id) FROM public.user_module_access WHERE module = 'financiar') AS conturi_financiar,
       (SELECT count(DISTINCT profile_id) FROM public.user_module_access WHERE module LIKE 'financiar.%') AS conturi_sub_chei_financiar,
       (SELECT count(*) FROM public.profiles WHERE is_owner) AS owneri, (SELECT count(*) FROM public.profiles WHERE can_access_salarii) AS conturi_salarii,
       (SELECT count(*) FROM pg_locks l JOIN pg_class c ON c.oid = l.relation WHERE c.relname IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map', 'executie_proiecte') AND l.pid <> pg_backend_pid()) AS lockuri_tinta,
       (SELECT count(*) FROM pg_stat_activity a WHERE a.state <> 'idle' AND a.pid <> pg_backend_pid() AND now() - a.xact_start > interval '5 seconds') AS tranzactii_lungi;
ROLLBACK;
