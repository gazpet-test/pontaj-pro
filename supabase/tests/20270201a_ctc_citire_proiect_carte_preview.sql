-- PREVIEW READ-ONLY pentru PRODUCTIE inaintea migrarii 20270201a (CTC: citirea datelor cartii S0a / S0b dupa accesul la proiect + garda surselor la
-- COMMIT). NIMIC scris: o tranzactie REPEATABLE READ READ ONLY cu ROLLBACK. Il ruleaza chat-ul DUPA aplicarea 20270131a (psql -X -v ON_ERROR_STOP=1 -f
-- <fisier> > ...); iesirea merge in raport. DOAR NUMARATORI: niciun nume, email, id de cont sau text de document.
-- Ce arata: (0) istoricul, 20270131a aplicata, versiunea 20270201120000 libera, functiile fn_ctc_ (astepta 114, in afara listei 0);
-- (0a) amprentele cerute de $stare$ (cele 4 functii cu corpurile aplicate, functiile chemate, politicile / vederea / trigger-ele: toate egal = t);
-- (1) CINE AR FI AFECTAT: conturile cu modulul CTC (fara owner), cate sunt restranse in Executie, cate NU au acces la proiectul a cel putin o carte
--     existenta (acelea nu mai citesc datele S0a / S0b ale cartilor respective); perechi (cont, carte) pierdute; cartile fara proiect;
-- (2) CE NU AR MAI VEDEA, pe tabel: randurile S0a / S0b de pe cartile nepermise, insumate pe conturile restranse (doar numere);
-- (3) GARDA SURSELOR: randurile pe sursele noi (buletin_ndt / probe / registru), pe carti cu / fara proiect (nimic atins);
-- (4) RESTUL S4a: cheile salvarii coloanelor PCCVI scrise inainte (forma veche: rand_id + versiune) si cate au fost depasite de o salvare ulterioara;
-- (5) lock-urile tinute ACUM pe cele 10 relatii (9 tabele + vederea, cu sursele ei) in orice mod (ACCESS EXCLUSIVE le blocheaza pe toate; astepta 0);
-- (6) tranzactiile lungi (> 5 s) acum.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = public, pg_temp;

\echo === 0. istoricul din 20270130 incoace; 20270131a aplicata (astepta t); versiunea 20270201120000 libera (astepta f); fn_ctc_ (astepta 114) si in afara listei (astepta 0)
SELECT (SELECT string_agg(version || ' ' || name, ', ' ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version >= '20270130000000') AS istoric_din_20270130,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270131120000' OR name LIKE '20270131a%') AS s4a_in_istoric,
       to_regclass('public.ctc_pccvi_coloane') IS NOT NULL AS s4a_aplicata,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270201120000' OR name LIKE '20270201a%') AS versiunea_20270201a_folosita,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%') AS functii_fn_ctc_astepta_114,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_ctc_carte_citire', 'fn_ctc_doc_sursa_garda_final')) AS noi_existente_astepta_0,
       current_setting('server_version_num')::int AS server_version_num;

\echo === 0a. amprentele cerute de $stare$ (astepta t pe fiecare rand)
SELECT a.ce, a.are = a.cere AS egal
  FROM (VALUES
    ('fn_ctc_doc_sursa_garda()', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_doc_sursa_garda()')), 'bf50869744311117b0eb7f0d473bfb64'),
    -- >>> AMPRENTE PREVIEW (= DETALII APLICATE din migrare; verificat de proba PGlite)
    ('fn_ctc_subtraversare_salveaza', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, jsonb, text, date, text, text)')), 'd77914f3db3fd1d8d39820c6d1952660'),
    ('fn_ctc_subtraversare_anuleaza', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_subtraversare_anuleaza(uuid, bigint, integer, text)')), '583edc457c5946422dd4ea7ba1e9a618'),
    ('fn_ctc_pccvi_coloane_salveaza', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_pccvi_coloane_salveaza(uuid, bigint, integer, jsonb)')), 'aae5752f979a19e518eed78befc22ca6'),
    -- <<< AMPRENTE PREVIEW
    ('fn_ctc_drept', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_drept(boolean)')), '124242759e54cc879530f250ad86f561'),
    ('fn_ctc_carte_drept', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_carte_drept(bigint, boolean)')), '789f7a6b36a3743a8784fc5ced610583'),
    ('fn_executie_proiect_permis', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_executie_proiect_permis(bigint, boolean)')), 'bd4320f76e9f36f492c7186c0a982155'),
    ('fn_sud_drept_buletine', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_sud_drept_buletine(bigint)')), '8c722a84c21eef3321683e8c42df2899'),
    ('fn_sud_drept', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_sud_drept(bigint, text)')), 'b95f48de906c9d0047579ca69e961349'),
    ('politicile celor 9 tabele', (SELECT md5(string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'),
                            E'\n' ORDER BY c.relname COLLATE "C", p.polname COLLATE "C"))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
       WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ctc_carte_configuratii', 'ctc_carte_unitati', 'ctc_pccvi_randuri', 'ctc_pccvi_confirmari',
             'ctc_registru_serii', 'ctc_registru_documente', 'ctc_registru_semnaturi', 'ctc_registru_intentii', 'ctc_documente_carte')), '9eea162116bb9b39b7bcd9c338e105ce'),
    ('vederea v_ctc_carte_schelet', (SELECT md5(pg_get_viewdef('public.v_ctc_carte_schelet'::regclass))), '650bc90d0438de66c2eee5e0fe66a166'),
    ('trigger-ele ctc_documente_carte', (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text || ':' || tg.tgdeferrable::text || ':' || tg.tginitdeferred::text,
                        ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_documente_carte'::regclass AND NOT tg.tgisinternal),
      'ctc_documente_carte_updated_at:set_updated_at():19:O:false:false,trg_ctc_doc_sursa_garda:fn_ctc_doc_sursa_garda():31:O:false:false')
  ) a(ce, are, cere)
 ORDER BY a.ce;

\echo === 1. cine ar fi afectat (DOAR numaratori): conturile cu modulul CTC, fara owner; „citire pierduta” = cont restrans fara acces la proiectul cartii
WITH ctc AS (
  SELECT u.profile_id, bool_or(u.access_level IN ('editor', 'admin')) AS scrie
    FROM public.user_module_access u JOIN public.profiles p ON p.id = u.profile_id
   WHERE (u.module = 'ctc' OR u.module LIKE 'ctc.%') AND u.access_level IN ('viewer', 'editor', 'admin') AND p.is_owner IS NOT TRUE
   GROUP BY u.profile_id
), restr AS (
  SELECT c.*, EXISTS (SELECT 1 FROM public.executie_acces_proiect a WHERE a.profile_id = c.profile_id) AS restrans FROM ctc c
), perechi AS (
  SELECT r.profile_id, r.scrie, k.id AS carte_id, k.proiect_id IS NULL AS fara_proiect
    FROM restr r CROSS JOIN public.ctc_carti k
   WHERE r.restrans AND (k.proiect_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.executie_acces_proiect a WHERE a.profile_id = r.profile_id AND a.proiect_id = k.proiect_id))
)
SELECT (SELECT count(*) FROM restr) AS conturi_ctc,
       (SELECT count(*) FROM restr WHERE restrans) AS conturi_ctc_restranse_in_executie,
       (SELECT count(DISTINCT profile_id) FROM perechi) AS conturi_care_pierd_citirea_pe_cel_putin_o_carte,
       (SELECT count(DISTINCT profile_id) FROM perechi WHERE scrie) AS din_care_cu_scriere_ctc,
       (SELECT count(*) FROM perechi WHERE NOT fara_proiect) AS perechi_cont_carte_proiect_nepermis,
       (SELECT count(*) FROM perechi WHERE fara_proiect) AS perechi_cont_carte_fara_proiect,
       (SELECT count(*) FROM public.ctc_carti) AS carti_total,
       (SELECT count(*) FROM public.ctc_carti WHERE proiect_id IS NULL) AS carti_fara_proiect;

\echo === 2. ce NU ar mai vedea conturile restranse, pe tabel (randuri pe cartile nepermise, insumate pe conturi; owner / nerestransi = neschimbat)
WITH restr AS (
  SELECT DISTINCT u.profile_id FROM public.user_module_access u JOIN public.profiles p ON p.id = u.profile_id
   WHERE (u.module = 'ctc' OR u.module LIKE 'ctc.%') AND u.access_level IN ('viewer', 'editor', 'admin') AND p.is_owner IS NOT TRUE
     AND EXISTS (SELECT 1 FROM public.executie_acces_proiect a WHERE a.profile_id = u.profile_id)
), nepermis AS (
  SELECT r.profile_id, k.id AS carte_id FROM restr r CROSS JOIN public.ctc_carti k
   WHERE k.proiect_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.executie_acces_proiect a WHERE a.profile_id = r.profile_id AND a.proiect_id = k.proiect_id)
)
SELECT t.tabel, count(*) AS randuri_total, coalesce(sum(np.n), 0) AS randuri_x_conturi_pierdute
  FROM (SELECT 'ctc_carte_configuratii' AS tabel, carte_id FROM public.ctc_carte_configuratii
        UNION ALL SELECT 'ctc_carte_unitati', carte_id FROM public.ctc_carte_unitati
        UNION ALL SELECT 'ctc_pccvi_randuri', carte_id FROM public.ctc_pccvi_randuri
        UNION ALL SELECT 'ctc_pccvi_confirmari', carte_id FROM public.ctc_pccvi_confirmari
        UNION ALL SELECT 'ctc_registru_serii', carte_id FROM public.ctc_registru_serii
        UNION ALL SELECT 'ctc_registru_documente', carte_id FROM public.ctc_registru_documente
        UNION ALL SELECT 'ctc_registru_semnaturi', carte_id FROM public.ctc_registru_semnaturi
        UNION ALL SELECT 'ctc_documente_carte (surse noi)', carte_id FROM public.ctc_documente_carte WHERE sursa NOT IN ('upload', 'arhiva_comenzi')) t
  LEFT JOIN (SELECT carte_id, count(*) AS n FROM nepermis GROUP BY carte_id) np ON np.carte_id = t.carte_id
 GROUP BY t.tabel ORDER BY t.tabel;

\echo === 3. garda surselor: randurile pe sursele noi (informativ, nimic atins): pe carte cu proiect / fara proiect
SELECT d.sursa, count(*) AS randuri, count(*) FILTER (WHERE k.proiect_id IS NULL) AS pe_carti_fara_proiect
  FROM public.ctc_documente_carte d JOIN public.ctc_carti k ON k.id = d.carte_id
 WHERE d.sursa NOT IN ('upload', 'arhiva_comenzi') GROUP BY d.sursa ORDER BY d.sursa;

\echo === 4. restul S4a: cheile salvarii coloanelor PCCVI (forma veche = fara „rand”); cate au fost depasite de o salvare ulterioara (reincercarea lor = 40001)
SELECT count(*) AS chei_coloane,
       count(*) FILTER (WHERE NOT (i.rezultat ? 'rand')) AS forma_veche,
       count(*) FILTER (WHERE NOT (i.rezultat ? 'rand') AND (SELECT k.versiune FROM public.ctc_pccvi_coloane k WHERE k.rand_id = (i.rezultat ->> 'rand_id')::bigint)
                               IS DISTINCT FROM (i.rezultat ->> 'versiune')::integer) AS forma_veche_depasite
  FROM public.ctc_pvla_intentii i WHERE i.operatie = 'pccvi_coloane';

\echo === 5. lock-urile tinute ACUM pe cele 9 tabele + vederea si sursele ei (orice mod blocheaza ACCESS EXCLUSIVE; astepta 0)
SELECT count(*) AS lockuri_care_blocheaza FROM pg_locks l
 WHERE l.pid <> pg_backend_pid() AND l.relation IN ('public.ctc_documente_carte'::regclass, 'public.ctc_carte_configuratii'::regclass, 'public.ctc_carte_unitati'::regclass,
   'public.ctc_pccvi_randuri'::regclass, 'public.ctc_pccvi_confirmari'::regclass, 'public.ctc_registru_serii'::regclass, 'public.ctc_registru_documente'::regclass,
   'public.ctc_registru_semnaturi'::regclass, 'public.ctc_registru_intentii'::regclass, 'public.v_ctc_carte_schelet'::regclass, 'public.ctc_carti'::regclass,
   'public.ctc_profil_versiuni'::regclass, 'public.ctc_profiluri'::regclass);

\echo === 6. tranzactiile deschise de peste 5 s acum (doar numarul si starea)
SELECT a.state, count(*) AS n FROM pg_stat_activity a
 WHERE a.pid <> pg_backend_pid() AND a.xact_start IS NOT NULL AND a.xact_start < now() - interval '5 seconds' GROUP BY a.state ORDER BY a.state;

ROLLBACK;
