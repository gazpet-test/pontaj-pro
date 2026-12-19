-- Version 20270305200000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270305b - Portal angajat F1a, pasul 2: deciziile si perioada cererilor de concediu trec DOAR prin RPC-urile cu versiune (CAS).
-- Retrage EXECUTE pentru authenticated pe cele trei RPC-uri ale securizarii (20270304a) care schimba starea / perioada FARA versiunea
-- asteptata: fn_concediu_hr_semneaza, fn_concediu_hr_respinge, fn_concediu_hr_actualizeaza_perioada. Inlocuitoarele (20270305a):
-- fn_concediu_hr_decide (pasii 'mp' / 'hr' / 'respinge') si fn_concediu_hr_perioada, ambele cu stare + versiune asteptate.
-- ORDINEA (L14, regula clientului vechi): se aplica DOAR dupa ce ecranul HR (TabConcedii, faza F1b) foloseste RPC-urile cu versiune si e
-- in productie; altfel butoanele de semnare / respingere / perioada din ecranul HR primesc 42501. Nu atinge alte drepturi si nu sterge nimic.
-- Revenire: supabase/revenire/20270305b_portal_f1a_retrage_rpc_vechi_ROLLBACK.sql (repune exact EXECUTE pentru authenticated).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270305b_portal_f1a_retrage_rpc_vechi:' || txid_current() THEN
    RAISE EXCEPTION '20270305b: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270305b: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270305b: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $pre$ BEGIN
  -- 20270305a aplicata (inlocuitoarele exista, executabile de authenticated)
  IF to_regprocedure('public.fn_concediu_hr_decide(bigint, text, text, text, integer)') IS NULL
     OR to_regprocedure('public.fn_concediu_hr_perioada(bigint, date, date, text, integer)') IS NULL
     OR NOT has_function_privilege('authenticated', 'public.fn_concediu_hr_decide(bigint, text, text, text, integer)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.fn_concediu_hr_perioada(bigint, date, date, text, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION '20270305b: 20270305a nu e aplicata (RPC-urile cu versiune lipsesc) - nimic schimbat';
  END IF;
  -- cele trei RPC-uri vechi: exista, executabile de authenticated DOAR prin grant direct (nu prin PUBLIC), nu de anon
  IF to_regprocedure('public.fn_concediu_hr_semneaza(bigint, text)') IS NULL
     OR to_regprocedure('public.fn_concediu_hr_respinge(bigint, text)') IS NULL
     OR to_regprocedure('public.fn_concediu_hr_actualizeaza_perioada(bigint, date, date, integer)') IS NULL THEN
    RAISE EXCEPTION '20270305b: RPC-urile securizarii lipsesc - nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a
              WHERE p.oid IN ('public.fn_concediu_hr_semneaza(bigint, text)'::regprocedure, 'public.fn_concediu_hr_respinge(bigint, text)'::regprocedure,
                              'public.fn_concediu_hr_actualizeaza_perioada(bigint, date, date, integer)'::regprocedure)
                AND a.privilege_type = 'EXECUTE' AND (a.grantee = 0 OR pg_get_userbyid(a.grantee) IN ('anon', 'teren')))
     OR (SELECT count(*) FROM pg_proc p, aclexplode(p.proacl) a
          WHERE p.oid IN ('public.fn_concediu_hr_semneaza(bigint, text)'::regprocedure, 'public.fn_concediu_hr_respinge(bigint, text)'::regprocedure,
                          'public.fn_concediu_hr_actualizeaza_perioada(bigint, date, date, integer)'::regprocedure)
            AND a.privilege_type = 'EXECUTE' AND pg_get_userbyid(a.grantee) = 'authenticated') <> 3 THEN
    RAISE EXCEPTION '20270305b: drepturile RPC-urilor vechi nu sunt cele asteptate (PUBLIC / anon / teren sau authenticated lipsa) - nimic schimbat';
  END IF;
END $pre$;

REVOKE EXECUTE ON FUNCTION public.fn_concediu_hr_semneaza(bigint, text), public.fn_concediu_hr_respinge(bigint, text),
  public.fn_concediu_hr_actualizeaza_perioada(bigint, date, date, integer) FROM authenticated;

DO $post$ BEGIN
  IF has_function_privilege('authenticated', 'public.fn_concediu_hr_semneaza(bigint, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_concediu_hr_respinge(bigint, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_concediu_hr_actualizeaza_perioada(bigint, date, date, integer)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.fn_concediu_hr_decide(bigint, text, text, text, integer)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.fn_concediu_hr_perioada(bigint, date, date, text, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION '20270305b: postconditia drepturilor nu e indeplinita';
  END IF;
END $post$;
