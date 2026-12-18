-- REVENIRE 20270229e_logistica_container_nr_canonic. Versiunea 20270229160001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Scoate cele două trigger-e și funcțiile de normalizare a numărului de container (unicitatea rămâne pe indexul existent). Nu atinge date.
-- L14: după LOCK, refuză dacă există containere (rânduri scrise sub protecția migrării): după revenire s-ar putea scrie din nou forme
--   necanonice lângă ele. Revenirea cu containere încărcate cere o decizie separată (alt fișier, aprobat), nu ocolirea acestei gărzi.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229e_logistica_container_nr_canonic_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270229e revenire: garda start invalida';
  END IF;
  IF to_regprocedure('public.fn_logistica_container_nr_canonic()') IS NULL
     OR to_regprocedure('public.fn_logistica_categorie_container_canonic()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.logistica_active'::regclass AND tgname = 'trg_logistica_container_nr_canonic')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.logistica_categorii'::regclass AND tgname = 'trg_logistica_categorie_container_canonic') THEN
    RAISE EXCEPTION '20270229e revenire: starea nu e cea pusa de migrare; nimic schimbat';
  END IF;
END $garda$;
LOCK TABLE public.logistica_categorii, public.logistica_active IN SHARE ROW EXCLUSIVE MODE;
DO $date$ DECLARE v_n bigint; BEGIN
  SELECT count(*) INTO v_n FROM public.logistica_active a JOIN public.logistica_categorii c ON c.id = a.categorie_id WHERE c.tip = 'Container';
  IF v_n > 0 THEN
    RAISE EXCEPTION '20270229e revenire: exista % containere scrise sub protectia migrarii — revenirea cere decizie separata; nimic schimbat', v_n;
  END IF;
END $date$;
DROP TRIGGER trg_logistica_container_nr_canonic ON public.logistica_active;
DROP TRIGGER trg_logistica_categorie_container_canonic ON public.logistica_categorii;
DROP FUNCTION public.fn_logistica_container_nr_canonic();
DROP FUNCTION public.fn_logistica_categorie_container_canonic();
DO $post$ BEGIN
  IF to_regprocedure('public.fn_logistica_container_nr_canonic()') IS NOT NULL
     OR to_regprocedure('public.fn_logistica_categorie_container_canonic()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgname IN ('trg_logistica_container_nr_canonic', 'trg_logistica_categorie_container_canonic')) THEN
    RAISE EXCEPTION '20270229e revenire post: trigger-ele / functiile inca exista';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229e_logistica_container_nr_canonic_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270229e revenire: garda finala invalida';
  END IF;
END $post$;
