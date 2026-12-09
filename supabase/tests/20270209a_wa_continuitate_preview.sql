-- PREVIEW READ-ONLY pentru PRODUCTIE inaintea migrarii 20270209a (WhatsApp: starea conversatiilor in BD).
-- NIMIC scris: o tranzactie REPEATABLE READ READ ONLY cu ROLLBACK. Il ruleaza chat-ul inaintea aplicarii (psql -X -v ON_ERROR_STOP=1 -f <fisier> > ...);
-- iesirea merge in raport. DOAR NUMARATORI si nume de obiecte: niciun nume de persoana, numar de telefon, email sau id de cont.
-- Ce arata: (0) istoricul, versiunea 20270209120000 libera, obiectele noi (astepta 0), rolul wa_colector (astepta f), schema wa (astepta f);
-- (1) coloanele citite (profiles.id uuid / is_owner boolean; employees.id integer + PK pe id / name text), numarul de angajati / profile (doar numaratori);
-- (2) drepturile de care are nevoie postgres (CREATEROLE, CREATE pe baza, rolurile API, auth.uid), fusul Europe/Bucharest;
-- (3) schema auth: cine are USAGE (postconditia cere ca rolul nou sa NU aiba; daca PUBLIC are USAGE pe auth, postconditia ar refuza — se vede aici inainte);
-- (4) privilegiile implicite ale lui postgres (pe ce scheme; in schema wa nu trebuie sa fie), lock-urile tinute pe employees, tranzactiile lungi.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = public, pg_temp;

\echo === 0. istoricul din 20270201 incoace; versiunea 20270209120000 libera (astepta f); obiecte wa noi (astepta 0); rolul / schema (astepta f / f)
SELECT (SELECT string_agg(version || ' ' || name, ', ' ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version >= '20270201000000') AS istoric_din_20270201,
       EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270209120000' OR name LIKE '20270209%') AS versiune_20270209_folosita,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'wa\_%') AS functii_wa_public_astepta_0,
       (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND (c.relname LIKE 'wa\_%' OR c.relname LIKE 'v\_wa\_%')) AS relatii_wa_astepta_0,
       (SELECT count(*) FROM pg_trigger WHERE tgname LIKE 'trg\_wa\_%') AS trigger_e_wa_astepta_0,
       EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wa_colector') AS rol_wa_colector_exista,
       EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'wa') AS schema_wa_exista,
       current_setting('server_version_num')::int AS server_version_num;

\echo === 1. coloanele citite: profiles.id uuid / is_owner boolean; employees.id integer cu PK pe id / name text; numaratori
SELECT (SELECT string_agg(column_name || ':' || data_type, ', ' ORDER BY column_name) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name IN ('id', 'is_owner')) AS profiles,
       (SELECT string_agg(column_name || ':' || data_type, ', ' ORDER BY column_name) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'employees' AND column_name IN ('id', 'name')) AS employees,
       (SELECT string_agg(a.attname::text, ',' ORDER BY x.o) FROM pg_constraint k JOIN unnest(k.conkey) WITH ORDINALITY x(n, o) ON true JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = x.n
          WHERE k.conrelid = 'public.employees'::regclass AND k.contype = 'p') AS employees_pk_astepta_id,
       (SELECT count(*) FROM public.employees) AS angajati, (SELECT count(*) FROM public.profiles) AS profile, (SELECT count(*) FROM public.profiles WHERE is_owner) AS owneri,
       (SELECT string_agg(polname || ':' || polcmd::text, ', ' ORDER BY polname) FROM pg_policy WHERE polrelid = 'public.employees'::regclass) AS politici_employees,
       (SELECT count(*) FROM pg_trigger tg WHERE tg.tgrelid = 'public.employees'::regclass AND NOT tg.tgisinternal) AS trigger_e_employees;

\echo === 2. drepturile lui postgres (CREATEROLE t, CREATE pe baza t), rolurile API (3), auth.uid (t), fusul Europe/Bucharest (t)
SELECT (SELECT rolcreaterole FROM pg_roles WHERE rolname = current_user) AS createrole, has_database_privilege(current_database(), 'CREATE') AS create_baza,
       (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')) AS roluri_api_astepta_3,
       to_regprocedure('auth.uid()') IS NOT NULL AS auth_uid, EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = 'Europe/Bucharest') AS fus_bucuresti,
       (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS postgres_e_superuser, current_user AS rol_curent;

\echo === 3. schema auth: ACL-ul (postconditia cere ca wa_colector sa nu aiba USAGE; daca apare =U pentru PUBLIC, se discuta inainte de aplicare)
SELECT n.nspname, pg_get_userbyid(n.nspowner) AS proprietar, coalesce(n.nspacl::text, '(implicit: doar proprietarul)') AS acl FROM pg_namespace n WHERE n.nspname IN ('auth', 'public');

\echo === 4. privilegiile implicite ale lui postgres (schema / tip de obiect / ACL), lock-urile pe employees, tranzactiile de peste 30 s
SELECT pg_get_userbyid(d.defaclrole) AS rol, coalesce(d.defaclnamespace::regnamespace::text, '(toate schemele)') AS schema, d.defaclobjtype AS tip, d.defaclacl::text AS acl FROM pg_default_acl d ORDER BY 1, 2, 3;
SELECT l.mode, l.granted, a.usename, a.application_name, a.state, left(a.query, 80) AS query FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
 WHERE l.relation = 'public.employees'::regclass AND l.pid <> pg_backend_pid();
SELECT a.pid, a.usename, a.application_name, a.state, now() - a.xact_start AS durata, left(a.query, 80) AS query FROM pg_stat_activity a
 WHERE a.xact_start IS NOT NULL AND now() - a.xact_start > interval '30 seconds' AND a.pid <> pg_backend_pid() ORDER BY a.xact_start;

ROLLBACK;
