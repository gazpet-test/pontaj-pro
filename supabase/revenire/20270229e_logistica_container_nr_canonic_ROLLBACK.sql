-- REVENIRE 20270229e_logistica_container_nr_canonic. Versiunea 20270229160001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Scoate trigger-ul și funcția de normalizare a numărului de container (unicitatea rămâne pe indexul existent). Datele nu se ating (numerele rămân cum sunt).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229e_logistica_container_nr_canonic_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270229e revenire: garda start invalida';
  END IF;
  IF to_regprocedure('public.fn_logistica_container_nr_canonic()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.logistica_active'::regclass AND tgname = 'trg_logistica_container_nr_canonic') THEN
    RAISE EXCEPTION '20270229e revenire: starea nu e cea pusa de migrare; nimic schimbat';
  END IF;
END $garda$;
LOCK TABLE public.logistica_active IN SHARE ROW EXCLUSIVE MODE;
DROP TRIGGER trg_logistica_container_nr_canonic ON public.logistica_active;
DROP FUNCTION public.fn_logistica_container_nr_canonic();
DO $post$ BEGIN
  IF to_regprocedure('public.fn_logistica_container_nr_canonic()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.logistica_active'::regclass AND tgname = 'trg_logistica_container_nr_canonic') THEN
    RAISE EXCEPTION '20270229e revenire post: trigger-ul / functia inca exista';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229e_logistica_container_nr_canonic_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270229e revenire: garda finala invalida';
  END IF;
END $post$;
