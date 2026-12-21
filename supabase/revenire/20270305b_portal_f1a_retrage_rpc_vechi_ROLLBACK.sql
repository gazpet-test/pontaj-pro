-- REVENIRE 20270305b_portal_f1a_retrage_rpc_vechi. Versiunea 20270305200001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Repune EXECUTE pentru authenticated pe cele trei RPC-uri ale securizarii retrase de 20270305b. Nu atinge altceva.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270305b_portal_f1a_retrage_rpc_vechi_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270305b revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270305b revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regprocedure('public.fn_concediu_hr_semneaza(bigint, text)') IS NULL
     OR to_regprocedure('public.fn_concediu_hr_respinge(bigint, text)') IS NULL
     OR to_regprocedure('public.fn_concediu_hr_actualizeaza_perioada(bigint, date, date, integer)') IS NULL
     OR has_function_privilege('authenticated', 'public.fn_concediu_hr_semneaza(bigint, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_concediu_hr_respinge(bigint, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_concediu_hr_actualizeaza_perioada(bigint, date, date, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION '20270305b revenire: starea nu e cea pusa de migrare; nimic schimbat';
  END IF;
END $garda$;
SET LOCAL search_path = public, pg_temp;

GRANT EXECUTE ON FUNCTION public.fn_concediu_hr_semneaza(bigint, text), public.fn_concediu_hr_respinge(bigint, text),
  public.fn_concediu_hr_actualizeaza_perioada(bigint, date, date, integer) TO authenticated;

DO $post$ BEGIN
  IF NOT has_function_privilege('authenticated', 'public.fn_concediu_hr_semneaza(bigint, text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.fn_concediu_hr_respinge(bigint, text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.fn_concediu_hr_actualizeaza_perioada(bigint, date, date, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION '20270305b revenire: postconditia drepturilor nu e indeplinita';
  END IF;
END $post$;
