-- PREVIEW READ-ONLY pentru PRODUCTIE inaintea migrarii 20270210a (Logistica: dreptul separat pentru PIN-urile QR ale soferilor).
-- NIMIC scris: o tranzactie REPEATABLE READ READ ONLY cu ROLLBACK. Il ruleaza chat-ul (psql -X -v ON_ERROR_STOP=1 -f <fisier> > ...); iesirea merge
-- in raport. DOAR NUMARATORI si id-uri de angajat: niciun nume, PIN, telefon, CNP sau id de cont.
-- Ce arata: (0) versiunea 20270210120000 libera, obiectele noi absente (astepta 0), cheia de modul absenta;
-- (1) garda 20261117a EXACTA (corp, proprietati, drepturi) si cele 2 triggere ale ei (astepta t);
-- (2) PREFLIGHT: PIN-urile ACTIVE dublate (astepta 0 grupuri; daca sunt, migrarea refuza DUBLURI_PIN si lista de id-uri de aici e ce decide omul —
--     nu se schimba automat); qr_pin_active NOT NULL (astepta t);
-- (3) PIN-urile azi (DOAR numaratori): active / inactive / fara PIN, cate au alt format decat 6 cifre (raman valabile), fise INACTIVE cu PIN ACTIV
--     (acestea apar in lista noua, de dezactivat);
-- (4) CINE E AFECTAT (numaratori): conturile care vad / scriu PIN-urile azi si dupa (owner, date personale, din care fara „Modifica angajati”);
-- (5) lock-urile tinute ACUM pe employees (SHARE ROW EXCLUSIVE conflicta cu scrierile; astepta 0) si tranzactiile lungi (> 5 s).
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = public, pg_temp;

\echo === 0. versiunea 20270210120000 libera (astepta f); functii fn_pin_qr_ (astepta 0); indexul (astepta f); cheia pin_qr_soferi (astepta 0)
SELECT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '20270210120000' OR name LIKE '20270210a%') AS versiunea_folosita,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_pin\_qr\_%') AS functii_noi_astepta_0,
       to_regclass('public.employees_qr_pin_activ_uq') IS NOT NULL AS index_exista_astepta_f,
       (SELECT count(*) FROM public.app_modules WHERE key = 'pin_qr_soferi') AS cheia_astepta_0,
       (SELECT count(*) FROM public.user_module_access WHERE module = 'pin_qr_soferi') AS drepturi_astepta_0,
       current_setting('server_version_num')::int AS server_version_num;

\echo === 1. garda fn_employees_pii_write_guard = 20261117a (astepta t pe fiecare coloana)
SELECT md5(replace(p.prosrc, chr(13), '')) = '8c75a84f69b4386a6690b54d596f84b4' AS corp_egal,
       p.prosecdef AND p.provolatile = 'v' AND pg_get_userbyid(p.proowner) = 'postgres' AS definer_owner,
       p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AS config_egal,
       NOT has_function_privilege('authenticated', p.oid, 'EXECUTE') AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
         AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE') AS fara_execute_clienti,
       (SELECT count(*) FROM pg_proc x WHERE x.pronamespace = 'public'::regnamespace AND x.proname = 'fn_employees_pii_write_guard') = 1 AS o_semnatura,
       -- aceeași condiție ca blocul TRIGGERE GARDA 20261117a din migrare / revenire
       (SELECT count(*) FROM pg_trigger t WHERE t.tgfoid = p.oid) = 2
         AND (SELECT count(*) FROM pg_trigger t
               WHERE t.tgrelid = 'public.employees'::regclass AND t.tgfoid = p.oid AND NOT t.tgisinternal
                 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgconstraint = 0 AND NOT t.tgdeferrable AND NOT t.tginitdeferred
                 AND ((t.tgname = 'trg_employees_zz_pii_write_personal' AND t.tgtype = 19 AND t.tgnargs = 1 AND encode(t.tgargs, 'hex') = '61646472657373656400'
                       AND ARRAY(SELECT a.attname::text COLLATE "C" FROM unnest(t.tgattr::int2[]) k JOIN pg_attribute a ON a.attrelid = t.tgrelid AND a.attnum = k ORDER BY 1)
                           = ARRAY['adresa', 'cnp', 'data_nasterii', 'email', 'iban', 'observatii_hr', 'qr_pin', 'qr_pin_active', 'qr_pin_creat_la', 'telefon']
                       AND cardinality(t.tgattr::int2[]) = 10)
                   OR (t.tgname = 'trg_employees_zz_pii_write' AND t.tgtype = 23 AND t.tgnargs = 0 AND cardinality(t.tgattr::int2[]) = 0))) = 2 AS triggere_egale,
       NOT EXISTS (SELECT 1 FROM pg_proc x WHERE coalesce(x.prosrc, '') || ' ' || coalesce(pg_get_function_sqlbody(x.oid), '') ILIKE '%pin\_qr\_scriere%'
                                             OR array_to_string(x.proconfig, ' ') ILIKE '%pin\_qr\_scriere%')
         AND NOT EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE c ILIKE '%pin\_qr\_scriere%') AS marcaj_nefolosit
  FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_employees_pii_write_guard()');

\echo === 2. PREFLIGHT: PIN-uri ACTIVE dublate (astepta 0 randuri); qr_pin_active NOT NULL (astepta t)
SELECT row_number() OVER (ORDER BY min(e.id)) AS grup, count(*) AS angajati, array_agg(e.id ORDER BY e.id) AS id_angajati
  FROM public.employees e WHERE e.qr_pin_active AND e.qr_pin IS NOT NULL GROUP BY e.qr_pin HAVING count(*) > 1 ORDER BY 1;
SELECT a.attnotnull AS qr_pin_active_not_null FROM pg_attribute a WHERE a.attrelid = 'public.employees'::regclass AND a.attname = 'qr_pin_active';

\echo === 3. PIN-urile azi (numaratori)
SELECT count(*) FILTER (WHERE e.qr_pin IS NOT NULL AND e.qr_pin_active) AS pin_active,
       count(*) FILTER (WHERE e.qr_pin IS NOT NULL AND NOT e.qr_pin_active) AS pin_inactive,
       count(*) FILTER (WHERE e.qr_pin IS NULL AND e.active) AS angajati_activi_fara_pin,
       count(*) FILTER (WHERE e.qr_pin IS NOT NULL AND e.qr_pin !~ '^[0-9]{6}$') AS pin_alt_format_decat_6_cifre,
       count(*) FILTER (WHERE e.qr_pin IS NULL AND e.qr_pin_active) AS activ_fara_pin,
       count(*) FILTER (WHERE e.active IS NOT TRUE AND e.qr_pin_active) AS fise_inactive_cu_pin_activ,
       count(*) FILTER (WHERE e.active IS TRUE OR e.qr_pin_active) AS randuri_in_lista_noua
  FROM public.employees e;

\echo === 4. cine vede / scrie PIN-urile (numaratori de conturi)
SELECT count(*) FILTER (WHERE p.is_owner) AS owner,
       count(*) FILTER (WHERE NOT p.is_owner AND p.can_access_personal_data) AS date_personale,
       count(*) FILTER (WHERE NOT p.is_owner AND p.can_access_personal_data AND NOT p.can_modify_employees) AS date_personale_fara_modifica_angajati_scriu_acum_prin_rpc,
       count(*) FILTER (WHERE NOT p.is_owner AND NOT p.can_access_personal_data
                          AND EXISTS (SELECT 1 FROM public.user_module_access u WHERE u.profile_id = p.id AND u.module = 'logistica')) AS logistica_fara_date_personale
  FROM public.profiles p;

\echo === 5. lock-uri tinute acum pe employees (astepta 0) si tranzactii lungi (> 5 s)
SELECT (SELECT count(*) FROM pg_locks l WHERE l.relation = 'public.employees'::regclass AND l.granted AND l.mode IN ('RowExclusiveLock', 'ShareRowExclusiveLock', 'ExclusiveLock', 'AccessExclusiveLock', 'ShareUpdateExclusiveLock')
          AND l.pid <> pg_backend_pid()) AS lock_scriere_employees,
       (SELECT count(*) FROM pg_stat_activity a WHERE a.xact_start < now() - interval '5 seconds' AND a.pid <> pg_backend_pid() AND a.state <> 'idle') AS tranzactii_lungi;
ROLLBACK;
