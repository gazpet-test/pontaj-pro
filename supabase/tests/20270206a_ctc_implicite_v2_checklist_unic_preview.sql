-- PREVIEW READ-ONLY pentru PRODUCTIE inaintea migrarii 20270206a (CTC: implicitele v2 ale profilului Transgaz + unicitatea checklist-ului).
-- NIMIC scris: o tranzactie REPEATABLE READ READ ONLY cu ROLLBACK. Il ruleaza chat-ul DUPA aplicarea 20270204b (psql -X -v ON_ERROR_STOP=1 -f
-- <fisier> > ...); iesirea merge in raport. DOAR NUMARATORI si id-uri: niciun nume, email, id de cont sau text de document.
-- Ce arata: (0) istoricul, 20270204b aplicata, versiunea 20270206120000 libera, functiile fn_ctc_ (astepta 121, in afara listei 0), obiectele noi (astepta 0);
-- (0a) amprentele cerute de $pre$ (cele 19 functii chemate / inlocuite, politicile ctc_carti si ctc_documente_carte, trigger-ele si indexurile checklist-ului,
--      paritatea politicii de INSERT checklist = ctc_carti: toate egal = t);
-- (1) profilul transgaz v1 activ (astepta 1), implicitele = exact seed-ul 20270204b (astepta 1), listele comune (10 / 8 / 7 / 4), valorile decise in liste (t);
-- (2) PREFLIGHT: DUBLURILE din checklist pe cheia (carte, pozitie din template, unitate) — astepta 0 grupuri; daca sunt, migrarea refuza fail-closed si
--     lista de aici (id-urile randurilor, pe grupuri) e ce decide omul (nu se sterg automat);
-- (3) checklist-ul azi (DOAR numaratori): randuri, din care clonate din template / de mana, carti cu checklist, carti cu / fara template, unitati pe carte (max);
-- (4) CINE E AFECTAT (doar numaratori): conturile care pot scrie checklist-ul azi (owner / steag = politica de INSERT), din care restranse in Executie;
--     cartile existente (neatinse, D15), cu / fara configuratie;
-- (5) lock-urile tinute ACUM pe ctc_config_implicite (ACCESS EXCLUSIVE conflicta cu orice) si pe ctc_documente_carte (SHARE ROW EXCLUSIVE conflicta cu
--     scrierile; astepta 0) si tranzactiile lungi (> 5 s).
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = public, pg_temp;

\echo === 0. istoricul din 20270204 incoace; 20270204b aplicata (astepta t); versiunea 20270206120000 libera (astepta f); fn_ctc_ (astepta 121) si in afara listei (astepta 0); obiecte noi (astepta 0)
SELECT (SELECT string_agg(version || ' ' || name, ', ' ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version >= '20270204000000') AS istoric_din_20270204,
       to_regprocedure('public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[])') IS NOT NULL AND to_regclass('public.ctc_config_implicite') IS NOT NULL AS impl_20270204b_aplicata,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270206120000' OR name LIKE '20270206a%') AS versiunea_20270206a_folosita,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%') AS functii_fn_ctc_astepta_121,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_checklist%') AS functii_noi_existente_astepta_0,
       (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('v_ctc_config_implicite_active', 'ctc_documente_carte_template_unitate_uq')) AS obiecte_noi_existente_astepta_0,
       EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ctc_config_implicite'::regclass AND a.attname = 'versiune' AND NOT a.attisdropped) AS coloana_versiune_exista_astepta_f,
       current_setting('server_version_num')::int AS server_version_num;

\echo === 0a. amprentele cerute de $pre$ (astepta t pe fiecare rand)
SELECT a.ce, a.are = a.cere AS egal
  FROM (VALUES
    -- >>> AMPRENTE PREVIEW (= AMPRENTE DEPENDINTE din migrare; verificat de proba PGlite)
    ('fn_ctc_drept', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_drept(boolean)')), '124242759e54cc879530f250ad86f561'),
    ('fn_ctc_carte_drept', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_carte_drept(bigint, boolean)')), '789f7a6b36a3743a8784fc5ced610583'),
    ('fn_ctc_carte_citire', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_carte_citire(bigint)')), '4827d750a7732ec642c96f2739199c78'),
    ('fn_executie_proiect_permis', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_executie_proiect_permis(bigint, boolean)')), 'bd4320f76e9f36f492c7186c0a982155'),
    ('fn_ctc_config_optiuni', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_config_optiuni()')), 'caacf05cf59061a2beae3fd6907bd7fa'),
    ('fn_ctc_config_valori', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_config_valori(text)')), '9e2e128877fb216b3f6b7eeafba4ba86'),
    ('fn_ctc_numerotare_valida', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_numerotare_valida(jsonb)')), 'e1d54ccfba379ae4e68a723123418c7d'),
    ('fn_ctc_volume_valide', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_volume_valide(text[])')), 'a78c4f2113958486460ba0bb36caf83a'),
    ('fn_ctc_config_setari_valide', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_config_setari_valide(jsonb)')), '75b62bcc77df98cd4445eddbb0e5c206'),
    ('fn_ctc_config_noua', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_config_noua(bigint, bigint, jsonb, text)')), '09501bacacd6a5dfa80e37c8e20707ff'),
    ('fn_ctc_pvla_optiuni', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_pvla_optiuni()')), '91a0b7ab5df9b220adfc0cc493de4917'),
    ('fn_ctc_pvla_reguli_valide', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_pvla_reguli_valide(jsonb)')), '617b08eea26f3208549b26fc485fa7ec'),
    ('fn_ctc_pvla_intentie', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_pvla_intentie(uuid, text, text)')), 'ea4a79e55d019c4e73b916ad9afc7f9c'),
    ('fn_ctc_pvla_reguli_noua', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_pvla_reguli_noua(uuid, bigint, integer, jsonb, text)')), '58c53909ad51ad844f23db0d2860ca56'),
    ('fn_ctc_carte_creare_drept', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_carte_creare_drept()')), 'da8ca3293cbedc6bddf16376efff0221'),
    ('fn_ctc_implicite_refuz', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_implicite_refuz()')), 'e70d75c61881b8afb75f798c64b7bbc5'),
    ('fn_ctc_carte_intentie_garda', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_carte_intentie_garda()')), 'd3c23694f74aabb9c687eb21bb7f9a63'),
    ('fn_ctc_carte_intentie', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_carte_intentie(uuid, text, text)')), '00350e88771c0fe24f8a76a1ee985b7a'),
    ('fn_ctc_carte_creeaza', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[])')), 'b0f089e2cce499439a064635ffb5fb68'),
    -- <<< AMPRENTE PREVIEW
    ('politicile ctc_carti (20260930h)', (SELECT md5(string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY p.polname COLLATE "C"))
        FROM pg_policy p WHERE p.polrelid = 'public.ctc_carti'::regclass), 'ad820016d2ec4b642f963ee8ef6a34cc'),  -- POLITICI_CARTI_MD5
    ('politicile ctc_documente_carte (20260930h + 20270123a + 20270201a)', (SELECT md5(string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY p.polname COLLATE "C"))
        FROM pg_policy p WHERE p.polrelid = 'public.ctc_documente_carte'::regclass), 'b46afeb8e4d289bfb33584f8e76008af'),  -- POLITICI_DOC_MD5
    ('paritatea INSERT checklist = INSERT ctc_carti', (SELECT pg_get_expr(p.polwithcheck, p.polrelid) FROM pg_policy p WHERE p.polrelid = 'public.ctc_documente_carte'::regclass AND p.polname = 'ctc_documente_carte_insert'),
        (SELECT pg_get_expr(p.polwithcheck, p.polrelid) FROM pg_policy p WHERE p.polrelid = 'public.ctc_carti'::regclass AND p.polname = 'ctc_carti_insert')),
    ('trigger-ele ctc_documente_carte', (SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_documente_carte'::regclass AND NOT tgisinternal),
        'ctc_documente_carte_updated_at, trg_ctc_doc_sursa_garda, trg_ctc_doc_sursa_garda_final_del, trg_ctc_doc_sursa_garda_final_ins, trg_ctc_doc_sursa_garda_final_upd'),
    ('indexurile ctc_documente_carte', (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'ctc_documente_carte'),
        'ctc_documente_carte_carte_idx,ctc_documente_carte_cfd_idx,ctc_documente_carte_pkey,ctc_documente_carte_referinta_idx,ctc_documente_carte_tronson_idx'),
    ('trigger-ele 20270204b (implicite + jurnal)', (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text, ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg
          WHERE NOT tg.tgisinternal AND tg.tgrelid IN ('public.ctc_config_implicite'::regclass, 'public.ctc_carte_intentii'::regclass)),
        'trg_ctc_carte_intentii_fara_stergere:fn_ctc_implicite_refuz():11:O,trg_ctc_carte_intentii_fara_truncate:fn_ctc_implicite_refuz():34:O,trg_ctc_carte_intentii_garda:fn_ctc_carte_intentie_garda():23:O,trg_ctc_config_implicite_fara_modificare:fn_ctc_implicite_refuz():27:O,trg_ctc_config_implicite_fara_truncate:fn_ctc_implicite_refuz():34:O')
  ) a(ce, are, cere)
 ORDER BY a.ce;

\echo === 1. profilul transgaz v1 activ (astepta 1), implicitele = exact seed-ul 20270204b (astepta 1 din 1), listele comune (astepta 10 / 8 / 7 / 4), valorile decise in liste (astepta t t t)
SELECT (SELECT count(*) FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1 AND v.stare = 'activa') AS transgaz_v1_activ,
       (SELECT count(*) FROM public.ctc_config_implicite) AS implicite_randuri,
       (SELECT count(*) FROM public.ctc_config_implicite i JOIN public.ctc_profil_versiuni v ON v.id = i.profil_versiune_id JOIN public.ctc_profiluri p ON p.id = v.profil_id
         WHERE p.cod = 'transgaz' AND v.versiune = 1 AND i.volume = ARRAY['conducta']::text[]
           AND (SELECT count(*) FROM unnest(ARRAY[i.plansa_pvla, i.forma_tabel_sudura, i.locul_probelor, i.cuplari_dupa_proba_finala, i.inchidere_dupa_proba_finala,
                                                  i.locul_etalonarilor, i.isc_pe_fd, i.informare_autoritati, i.pachet_proba, i.pachet_lansare]) s WHERE s = 'necunoscut') = 10) AS implicite_seed_v1_exact,
       (SELECT count(*) FROM jsonb_object_keys(public.fn_ctc_config_optiuni() -> 'setari')) AS setari,
       jsonb_array_length(public.fn_ctc_config_optiuni() -> 'numerotare' -> 'tipuri') AS tipuri_document,
       jsonb_array_length(public.fn_ctc_config_optiuni() -> 'numerotare' -> 'politici') AS politici_numerotare,
       jsonb_array_length(public.fn_ctc_config_optiuni() -> 'volume') AS volume,
       'intercalate' = ANY (public.fn_ctc_config_valori('locul_probelor')) AS intercalate_in_lista,
       'da' = ANY (public.fn_ctc_config_valori('cuplari_dupa_proba_finala')) AS cuplari_da_in_lista,
       'da' = ANY (public.fn_ctc_config_valori('inchidere_dupa_proba_finala')) AS inchidere_da_in_lista;

\echo === 2. PREFLIGHT: dublurile din checklist pe (carte, pozitie din template, unitate) — astepta 0 grupuri; altfel migrarea refuza, iar id-urile de aici le decide omul
SELECT count(*) AS grupuri_dublate, coalesce(sum(n), 0) AS randuri_in_grupuri, coalesce(sum(n) - count(*), 0) AS randuri_in_plus
  FROM (SELECT d.carte_id, d.template_pozitie_id, d.tronson, count(*) AS n FROM public.ctc_documente_carte d WHERE d.template_pozitie_id IS NOT NULL
         GROUP BY d.carte_id, d.template_pozitie_id, d.tronson HAVING count(*) > 1) g;
SELECT g.carte_id, g.template_pozitie_id, g.tronson IS NULL AS pozitie_generala, g.n AS randuri, g.ids, g.stari
  FROM (SELECT d.carte_id, d.template_pozitie_id, d.tronson, count(*) AS n, string_agg(d.id::text, ',' ORDER BY d.id) AS ids, string_agg(d.status, ',' ORDER BY d.id) AS stari
          FROM public.ctc_documente_carte d WHERE d.template_pozitie_id IS NOT NULL
         GROUP BY d.carte_id, d.template_pozitie_id, d.tronson HAVING count(*) > 1) g
 ORDER BY g.carte_id, g.template_pozitie_id, g.tronson
 LIMIT 200;

\echo === 3. checklist-ul azi (numaratori): randuri, clonate din template / de mana, carti cu checklist, carti cu / fara template, unitati pe carte (maxim)
SELECT (SELECT count(*) FROM public.ctc_documente_carte) AS randuri_checklist,
       (SELECT count(*) FROM public.ctc_documente_carte WHERE template_pozitie_id IS NOT NULL) AS din_template,
       (SELECT count(*) FROM public.ctc_documente_carte WHERE template_pozitie_id IS NULL) AS de_mana,
       (SELECT count(DISTINCT carte_id) FROM public.ctc_documente_carte) AS carti_cu_checklist,
       (SELECT count(*) FROM public.ctc_carti) AS carti,
       (SELECT count(*) FROM public.ctc_carti WHERE template_id IS NOT NULL) AS carti_cu_template,
       (SELECT coalesce(max(cardinality(tronsoane)), 0) FROM public.ctc_carti) AS unitati_pe_carte_max,
       (SELECT count(*) FROM public.ctc_template_pozitii) AS pozitii_template;

\echo === 4. cine e afectat (DOAR numaratori): conturile care pot scrie checklist-ul azi (owner / steag), restranse in Executie; cartile existente (D15) cu / fara configuratie
WITH cont AS (
  SELECT p.id, p.is_owner IS TRUE AS owner, p.can_access_ctc IS TRUE AS steag,
         EXISTS (SELECT 1 FROM public.executie_acces_proiect a WHERE a.profile_id = p.id) AS restrans
    FROM public.profiles p
)
SELECT (SELECT count(*) FILTER (WHERE owner OR steag) FROM cont) AS pot_scrie_checklist,
       (SELECT count(*) FILTER (WHERE (owner OR steag) AND restrans AND NOT owner) FROM cont) AS din_care_restranse_in_executie,
       (SELECT count(*) FROM public.ctc_carti c WHERE EXISTS (SELECT 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = c.id AND k.stare = 'activa')) AS carti_cu_configuratie,
       (SELECT count(*) FROM public.ctc_carti c WHERE NOT EXISTS (SELECT 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = c.id)) AS carti_fara_configuratie,
       (SELECT count(*) FROM public.ctc_carte_intentii) AS chei_de_intentie_scrise;

\echo === 5. lock-urile tinute ACUM pe ctc_config_implicite (orice mod, in afara ACCESS SHARE scurt; astepta 0) si pe ctc_documente_carte (in afara ACCESS SHARE / ROW SHARE; astepta 0); tranzactiile deschise de peste 5 s
SELECT (SELECT count(*) FROM pg_locks l WHERE l.pid <> pg_backend_pid() AND l.relation = 'public.ctc_config_implicite'::regclass) AS lockuri_implicite,
       (SELECT count(*) FROM pg_locks l WHERE l.pid <> pg_backend_pid() AND l.relation = 'public.ctc_documente_carte'::regclass AND l.mode NOT IN ('AccessShareLock', 'RowShareLock')) AS lockuri_checklist_care_blocheaza,
       (SELECT count(*) FROM pg_stat_activity a WHERE a.pid <> pg_backend_pid() AND a.xact_start IS NOT NULL AND a.xact_start < now() - interval '5 seconds') AS tranzactii_peste_5s;

ROLLBACK;
