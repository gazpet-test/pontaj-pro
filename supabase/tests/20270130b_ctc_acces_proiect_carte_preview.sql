-- PREVIEW READ-ONLY pentru PRODUCTIE inaintea migrarii 20270130b (CTC: accesul la proiectul cartii in RPC-urile S0a / S0b). NIMIC scris: o tranzactie
-- REPEATABLE READ READ ONLY cu ROLLBACK. Il ruleaza chat-ul DUPA aplicarea 20270130a (psql -X -v ON_ERROR_STOP=1 -f <fisier> > ...); iesirea merge in raport.
-- DOAR NUMARATORI: niciun nume, email, id de cont sau text de document.
-- Ce arata: (0) istoricul, 20270130a aplicata, versiunea 20270130130000 libera; functiile fn_ctc_ in afara celor 89 (astepta 0); amprentele cerute de $stare$
-- (cele 16 functii cu corpurile 20270122a / 20270123a, functiile de drept si de acces: toate egal = t); trigger-ul garzii surselor;
-- (1) CINE AR FI AFECTAT: conturile cu modulul CTC (fara owner), cate sunt restranse in Executie, cate au scriere CTC si cel putin o carte pe un proiect
--     nepermis (sau fara proiect) — acelea primesc 42501 dupa migrare pe cartile respective; perechi (cont, carte) afectate;
-- (2) SCRIERI DEJA FACUTE de conturi care AZI nu au acces la proiectul cartii (pe tabel; informativ — migrarea nu atinge date; de decis separat daca se
--     verifica / se refac); (3) lock-urile tinute acum pe ctc_carti in moduri care blocheaza LOCK ... SHARE ROW EXCLUSIVE NOWAIT (astepta 0; altfel 55P03);
-- (4) tranzactiile lungi (> 5 s) acum.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = public, pg_temp;

\echo === 0. istoricul din 20270129 incoace; 20270130a aplicata (astepta t); versiunea 20270130130000 libera (astepta f); 20270131a NEaplicata (astepta f)
SELECT (SELECT string_agg(version || ' ' || name, ', ' ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version >= '20270129000000') AS istoric_din_20270129,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270130120000' OR name LIKE '20270130a%') AS s6c_in_istoric,
       EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.ctc_subtraversari') AND a.attname = 'planse' AND NOT a.attisdropped) AS coloana_planse,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270130130000' OR name LIKE '20270130b%') AS versiunea_20270130b_folosita,
       EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_pvla%') AS s4a_aplicata,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%') AS functii_fn_ctc_astepta_89,
       current_setting('server_version_num')::int AS server_version_num;

\echo === 0a. amprentele cerute de $stare$ (astepta t pe fiecare rand): cele 16 functii cu corpurile aplicate + functiile de drept / acces
SELECT a.semnatura, md5(replace(p.prosrc, chr(13), '')) = a.amprenta AS egal, p.prosecdef AS definer, pg_get_userbyid(p.proowner) AS proprietar
  FROM (VALUES
    ('public.fn_ctc_config_noua(bigint, bigint, jsonb, text)', 'd58f73d505183b51655745d70227f1ca'),
    ('public.fn_ctc_unitate_adauga(bigint, text, text, text, text, text, integer, integer, jsonb, bigint, text)', 'd89a2915d63a97ef74a93b84818015c7'),
    ('public.fn_ctc_unitate_retrage(bigint, text)', 'feb98eb8a54a49895b06ab654b3668b3'),
    ('public.fn_ctc_pccvi_rand_salveaza(bigint, text, text, text, boolean, text, text)', '5fc2dfe18d797c02b4de09dfc4ece97b'),
    ('public.fn_ctc_pccvi_confirma(bigint, text)', '2486f93588ec9505531a4780003ae5ba'),
    ('public.fn_ctc_registru_emite(uuid, bigint, text, bigint, bigint, text[], boolean)', 'cc5e442dde8645faed412f5decea1a01'),
    ('public.fn_ctc_registru_tipareste(uuid, bigint)', '19b5f32b8912bba4b375df26b8bd896d'),
    ('public.fn_ctc_registru_versiune_noua(uuid, bigint, text)', '21908a42a5b3ab02d910acba6322b0c5'),
    ('public.fn_ctc_registru_anuleaza(uuid, bigint, text)', '26b7e058fdf8256bf55475e87764d869'),
    ('public.fn_ctc_registru_scan(uuid, bigint, text)', 'a52aa4353cf7ccb5ea21249f4c7d3e3e'),
    ('public.fn_ctc_registru_avanseaza(uuid, bigint, text)', 'd68d67c72d3978d7fe2cca81b72f22b5'),
    ('public.fn_ctc_registru_bifa(uuid, bigint, text, integer, text, date)', '2cdc7288e22a62ecf410d54ba22ff296'),
    ('public.fn_ctc_registru_bifa_retrage(uuid, bigint, text)', '8daf657cecd4be64037861a6a7cee511'),
    ('public.fn_ctc_registru_serie_istorica(uuid, bigint, text, text, text)', '789064109a3b024e9ae29c1729f1a8b0'),
    ('public.fn_ctc_registru_import_istoric(uuid, bigint, text, bigint, bigint, text, text)', 'dc23079d3f647d3d7448fb07f45b905e'),
    ('public.fn_ctc_doc_sursa_garda()', 'bf50869744311117b0eb7f0d473bfb64'),
    ('public.fn_ctc_drept(boolean)', '124242759e54cc879530f250ad86f561'),
    ('public.fn_ctc_carte_drept(bigint, boolean)', '789f7a6b36a3743a8784fc5ced610583'),
    ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155')) a(semnatura, amprenta)
  LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
 ORDER BY a.semnatura;

\echo === 0b. trigger-ul garzii surselor (astepta 1 rand: trg_ctc_doc_sursa_garda, tip 31, O)
SELECT tg.tgname, tg.tgtype, tg.tgenabled FROM pg_trigger tg WHERE tg.tgfoid = to_regprocedure('public.fn_ctc_doc_sursa_garda()');

\echo === 1. cine ar fi afectat (DOAR numaratori): conturile cu modulul CTC, fara owner
WITH ctc AS (
  SELECT u.profile_id, bool_or(u.access_level IN ('editor', 'admin')) AS scrie
    FROM public.user_module_access u JOIN public.profiles p ON p.id = u.profile_id
   WHERE (u.module = 'ctc' OR u.module LIKE 'ctc.%') AND p.is_owner IS NOT TRUE
   GROUP BY u.profile_id
), restr AS (
  SELECT c.*, EXISTS (SELECT 1 FROM public.executie_acces_proiect a WHERE a.profile_id = c.profile_id) AS restrans FROM ctc c
), perechi AS (
  SELECT r.profile_id, r.scrie, k.id AS carte_id, k.proiect_id IS NULL AS fara_proiect
    FROM restr r CROSS JOIN public.ctc_carti k
   WHERE r.restrans AND (k.proiect_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.executie_acces_proiect a WHERE a.profile_id = r.profile_id AND a.proiect_id = k.proiect_id))
)
SELECT (SELECT count(*) FROM restr) AS conturi_ctc,
       (SELECT count(*) FROM restr WHERE scrie) AS conturi_ctc_cu_scriere,
       (SELECT count(*) FROM restr WHERE restrans) AS conturi_ctc_restranse_in_executie,
       (SELECT count(DISTINCT profile_id) FROM perechi WHERE scrie) AS conturi_cu_scriere_afectate,
       (SELECT count(DISTINCT profile_id) FROM perechi WHERE NOT scrie) AS conturi_doar_citire_cu_carti_nepermise,
       (SELECT count(*) FROM perechi WHERE scrie AND NOT fara_proiect) AS perechi_cont_carte_proiect_nepermis,
       (SELECT count(*) FROM perechi WHERE scrie AND fara_proiect) AS perechi_cont_carte_fara_proiect,
       (SELECT count(*) FROM public.ctc_carti) AS carti_total,
       (SELECT count(*) FROM public.ctc_carti WHERE proiect_id IS NULL) AS carti_fara_proiect;

\echo === 2. scrieri deja facute de conturi care AZI nu au acces la proiectul cartii (owner si conturile nerestranse = mereu permis; DOAR numaratori)
WITH permis AS (
  SELECT k.id AS carte_id, pr.id AS profile_id,
         (pr.is_owner IS TRUE OR NOT EXISTS (SELECT 1 FROM public.executie_acces_proiect a WHERE a.profile_id = pr.id)
          OR (k.proiect_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.executie_acces_proiect a WHERE a.profile_id = pr.id AND a.proiect_id = k.proiect_id))) AS ok
    FROM public.ctc_carti k CROSS JOIN public.profiles pr
)
SELECT t.tabel, count(*) AS randuri, count(*) FILTER (WHERE NOT coalesce(pm.ok, true)) AS scrise_de_cont_fara_acces_azi
  FROM (SELECT 'ctc_carte_configuratii' AS tabel, carte_id, creat_de AS autor FROM public.ctc_carte_configuratii
        UNION ALL SELECT 'ctc_carte_unitati', carte_id, creat_de FROM public.ctc_carte_unitati
        UNION ALL SELECT 'ctc_pccvi_randuri (creat)', carte_id, creat_de FROM public.ctc_pccvi_randuri
        UNION ALL SELECT 'ctc_pccvi_randuri (actualizat)', carte_id, actualizat_de FROM public.ctc_pccvi_randuri
        UNION ALL SELECT 'ctc_pccvi_confirmari', carte_id, confirmat_de FROM public.ctc_pccvi_confirmari
        UNION ALL SELECT 'ctc_registru_documente (creat)', carte_id, creat_de FROM public.ctc_registru_documente
        UNION ALL SELECT 'ctc_registru_documente (actualizat)', carte_id, actualizat_de FROM public.ctc_registru_documente
        UNION ALL SELECT 'ctc_registru_semnaturi', carte_id, creat_de FROM public.ctc_registru_semnaturi
        UNION ALL SELECT 'ctc_registru_serii', carte_id, creat_de FROM public.ctc_registru_serii) t
  LEFT JOIN permis pm ON pm.carte_id = t.carte_id AND pm.profile_id = t.autor
 GROUP BY t.tabel ORDER BY t.tabel;

\echo === 3. lock-urile tinute ACUM pe ctc_carti in moduri care blocheaza SHARE ROW EXCLUSIVE (astepta 0)
SELECT count(*) AS lockuri_care_blocheaza FROM pg_locks l
 WHERE l.relation = 'public.ctc_carti'::regclass AND l.pid <> pg_backend_pid()
   AND l.mode IN ('RowExclusiveLock', 'ShareUpdateExclusiveLock', 'ShareLock', 'ShareRowExclusiveLock', 'ExclusiveLock', 'AccessExclusiveLock');

\echo === 4. tranzactiile deschise de peste 5 s acum (doar numarul si starea)
SELECT a.state, count(*) AS n FROM pg_stat_activity a
 WHERE a.pid <> pg_backend_pid() AND a.xact_start IS NOT NULL AND a.xact_start < now() - interval '5 seconds' GROUP BY a.state ORDER BY a.state;

ROLLBACK;
