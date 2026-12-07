-- PREVIEW READ-ONLY pentru PRODUCTIE inaintea migrarii 20270204b (CTC: implicitele configuratiei pe profil + crearea cartii cu implicitele aplicate).
-- NIMIC scris: o tranzactie REPEATABLE READ READ ONLY cu ROLLBACK. Il ruleaza chat-ul DUPA aplicarea 20270201a (psql -X -v ON_ERROR_STOP=1 -f
-- <fisier> > ...); iesirea merge in raport. DOAR NUMARATORI: niciun nume, email, id de cont sau text de document.
-- Ce arata: (0) istoricul, 20270201a aplicata, versiunea 20270204130000 libera, functiile fn_ctc_ (astepta 116, in afara listei 0), obiectele noi (astepta 0);
-- (0a) amprentele cerute de $pre$ (cele 14 functii chemate, politicile ctc_carti, trigger-ele ctc_carti: toate egal = t);
-- (1) profilul transgaz v1 activ (astepta 1) si implicitele S4a pe el (astepta 1); listele comune (10 setari / 8 tipuri / 7 politici / 4 volume / 7 chei reguli);
-- (2) CINE E AFECTAT (doar numaratori): conturile care pot crea carti azi (owner / steag), din care cu modulul CTC (pot deschide carti pe profil) si fara
--     modul (deschid doar fara profil, ca azi); conturile restranse in Executie dintre ele;
-- (3) cartile existente (neatinse, D15): total, cu / fara proiect, cu / fara configuratie, cu / fara reguli PVLA;
-- (4) template-urile active (lista din ecran) si coloanele ctc_carti scrise de RPC (astepta toate prezente);
-- (5) lock-urile tinute ACUM pe ctc_profil_versiuni (SHARE ROW EXCLUSIVE conflicta cu scrierile; astepta 0) si tranzactiile lungi (> 5 s).
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = public, pg_temp;

\echo === 0. istoricul din 20270201 incoace; 20270201a aplicata (astepta t); versiunea 20270204130000 libera (astepta f); fn_ctc_ (astepta 116) si in afara listei (astepta 0); obiecte noi (astepta 0)
SELECT (SELECT string_agg(version || ' ' || name, ', ' ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version >= '20270201000000') AS istoric_din_20270201,
       to_regprocedure('public.fn_ctc_carte_citire(bigint)') IS NOT NULL AS citire_20270201a_aplicata,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270204130000' OR name LIKE '20270204b%') AS versiunea_20270204b_folosita,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%') AS functii_fn_ctc_astepta_116,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza')) AS functii_noi_existente_astepta_0,
       (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ctc_config_implicite', 'ctc_carte_intentii')) AS tabele_noi_existente_astepta_0,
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
    -- <<< AMPRENTE PREVIEW
    ('politicile ctc_carti (20260930h)', (SELECT md5(string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY p.polname COLLATE "C"))
        FROM pg_policy p WHERE p.polrelid = 'public.ctc_carti'::regclass), 'ad820016d2ec4b642f963ee8ef6a34cc'),  -- POLITICI_CARTI_MD5
    ('trigger-ele ctc_carti', (SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_carti'::regclass AND NOT tgisinternal), 'ctc_carti_updated_at, trg_ctc_carti_proiect_inghetat')
  ) a(ce, are, cere)
 ORDER BY a.ce;

\echo === 1. profilul transgaz v1 activ (astepta 1), implicitele S4a pe el (astepta 1), listele comune (astepta 10 / 8 / 7 / 4 / 7)
SELECT (SELECT count(*) FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1 AND v.stare = 'activa') AS transgaz_v1_activ,
       (SELECT count(*) FROM public.ctc_pvla_reguli_implicite ri JOIN public.ctc_profil_versiuni v ON v.id = ri.profil_versiune_id JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1) AS implicite_reguli_s4a,
       (SELECT count(*) FROM jsonb_object_keys(public.fn_ctc_config_optiuni() -> 'setari')) AS setari,
       jsonb_array_length(public.fn_ctc_config_optiuni() -> 'numerotare' -> 'tipuri') AS tipuri_document,
       jsonb_array_length(public.fn_ctc_config_optiuni() -> 'numerotare' -> 'politici') AS politici_numerotare,
       jsonb_array_length(public.fn_ctc_config_optiuni() -> 'volume') AS volume,
       jsonb_array_length(public.fn_ctc_pvla_optiuni() -> 'reguli_chei') AS chei_reguli_s4a;

\echo === 2. cine e afectat (DOAR numaratori): conturile care pot crea carti azi (owner / steag), din care cu modulul CTC (editor / admin: pot deschide carti pe profil), restranse in Executie
WITH cont AS (
  SELECT p.id, p.is_owner IS TRUE AS owner, p.can_access_ctc IS TRUE AS steag,
         EXISTS (SELECT 1 FROM public.user_module_access u WHERE u.profile_id = p.id AND (u.module = 'ctc' OR u.module LIKE 'ctc.%') AND u.access_level IN ('editor', 'admin')) AS modul_scriere,
         EXISTS (SELECT 1 FROM public.executie_acces_proiect a WHERE a.profile_id = p.id) AS restrans
    FROM public.profiles p
)
SELECT count(*) FILTER (WHERE owner OR steag) AS pot_crea_carti,
       count(*) FILTER (WHERE (owner OR steag) AND (owner OR modul_scriere)) AS din_care_pot_deschide_pe_profil,
       count(*) FILTER (WHERE steag AND NOT owner AND NOT modul_scriere) AS doar_steag_fara_profil,
       count(*) FILTER (WHERE (owner OR steag) AND restrans AND NOT owner) AS din_care_restranse_in_executie,
       count(*) FILTER (WHERE modul_scriere AND NOT steag AND NOT owner) AS modul_fara_steag_nu_pot_crea
  FROM cont;

\echo === 3. cartile existente (neatinse, D15): total, cu / fara proiect, cu / fara configuratie activa, cu / fara reguli PVLA active
SELECT count(*) AS carti,
       count(*) FILTER (WHERE c.proiect_id IS NOT NULL) AS cu_proiect,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = c.id AND k.stare = 'activa')) AS cu_configuratie,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.ctc_pvla_reguli g WHERE g.carte_id = c.id AND g.stare = 'activa')) AS cu_reguli_pvla
  FROM public.ctc_carti c;

\echo === 4. template-urile active (lista din ecran; astepta >= 1) si coloanele ctc_carti scrise de RPC (astepta 11)
SELECT (SELECT count(*) FROM public.ctc_templates t WHERE t.activ) AS template_uri_active,
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ctc_carti'
          AND column_name IN ('proiect_id', 'contract_id', 'template_id', 'beneficiar_nume', 'denumire_obiectiv', 'numar_contract', 'data_contract', 'localitate', 'judet', 'tronsoane', 'created_by')) AS coloane_rpc_astepta_11;

\echo === 5. lock-urile tinute ACUM pe ctc_profil_versiuni (in afara ACCESS SHARE / ROW SHARE; astepta 0) si tranzactiile deschise de peste 5 s
SELECT (SELECT count(*) FROM pg_locks l WHERE l.pid <> pg_backend_pid() AND l.relation = 'public.ctc_profil_versiuni'::regclass AND l.mode NOT IN ('AccessShareLock', 'RowShareLock')) AS lockuri_care_blocheaza,
       (SELECT count(*) FROM pg_stat_activity a WHERE a.pid <> pg_backend_pid() AND a.xact_start IS NOT NULL AND a.xact_start < now() - interval '5 seconds') AS tranzactii_peste_5s;

ROLLBACK;
