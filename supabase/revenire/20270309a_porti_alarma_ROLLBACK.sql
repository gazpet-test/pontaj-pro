-- REVENIRE 20270309a_porti_alarma. Versiunea 20270309120001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (fara plafon).
-- Scoate EXACT ce a creat 20270309a: v_porti_alerte, fn_porti_alerte / fn_porti_verifica / fn_porti_evalueaza, porti_jurnal, porti_stare.
-- REFUZA (nimic schimbat) daca: obiectele nu sunt exact cele din 20270309a (corpuri md5, proprietar, DEFINER, search_path); exista o programare
-- pg_cron care cheama fn_porti_verifica (se opreste intai, cu cron.unschedule); exista randuri in porti_stare / porti_jurnal (dupa ce verificarea
-- a rulat: datele sunt doar o stare derivata, dar nu se sterg tacit — backup + golire explicita, cu acordul owner-ului, apoi revenirea).
-- Lock-urile: LOCK ... NOWAIT pe ambele tabele inaintea verificarilor (ocupat = 55P03, nimic schimbat).
DO $start$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270309a_porti_alarma_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270309a revenire: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270309a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270309a revenire: izolarea trebuie sa fie READ COMMITTED';
  END IF;
  IF to_regclass('public.porti_stare') IS NULL OR to_regclass('public.porti_jurnal') IS NULL OR to_regclass('public.v_porti_alerte') IS NULL THEN
    RAISE EXCEPTION '20270309a revenire: 20270309a nu e aplicata (lipsesc tabelele / vederea)';
  END IF;
END $start$;
LOCK TABLE public.porti_stare, public.porti_jurnal IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $pre$
DECLARE v_o regprocedure;
BEGIN
  FOREACH v_o IN ARRAY ARRAY['public.fn_porti_evalueaza()', 'public.fn_porti_verifica()', 'public.fn_porti_alerte()']::regprocedure[] LOOP
    IF pg_get_userbyid((SELECT p.proowner FROM pg_proc p WHERE p.oid = v_o)) IS DISTINCT FROM 'postgres'
       OR (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = v_o) IS DISTINCT FROM (v_o = 'public.fn_porti_alerte()'::regprocedure)
       OR (SELECT p.proconfig FROM pg_proc p WHERE p.oid = v_o) IS DISTINCT FROM
            (CASE WHEN v_o = 'public.fn_porti_alerte()'::regprocedure THEN ARRAY['search_path=public, pg_temp'] ELSE ARRAY['search_path=pg_catalog, pg_temp'] END)::text[] THEN
      RAISE EXCEPTION '20270309a revenire: % nu e functia creata de 20270309a (proprietar / DEFINER / search_path)', v_o;
    END IF;
  END LOOP;
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = 'public.fn_porti_evalueaza()'::regprocedure) IS DISTINCT FROM '9dffa2b396cfd06a0a131e16c795b22a'
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = 'public.fn_porti_verifica()'::regprocedure) IS DISTINCT FROM '16d44e934e113a9fdea57ce60e08e8da'
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = 'public.fn_porti_alerte()'::regprocedure) IS DISTINCT FROM '659651d9a45861e72be52e6adec07463' THEN
    RAISE EXCEPTION '20270309a revenire: corpurile functiilor nu sunt cele din 20270309a';
  END IF;
  IF (SELECT reloptions FROM pg_class WHERE oid = 'public.v_porti_alerte'::regclass) IS DISTINCT FROM ARRAY['security_invoker=on']::text[] THEN
    RAISE EXCEPTION '20270309a revenire: vederea v_porti_alerte nu e cea din 20270309a';
  END IF;
  -- programarea periodica (daca a fost pornita) se opreste INTAI; IF imbricat: cron.job se planifica doar daca exista
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM cron.job j WHERE j.command ILIKE '%fn_porti_verifica%') THEN
      RAISE EXCEPTION '20270309a revenire: o programare pg_cron cheama inca fn_porti_verifica - opriti-o intai (cron.unschedule)';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.porti_stare) OR EXISTS (SELECT 1 FROM public.porti_jurnal) THEN
    RAISE EXCEPTION '20270309a revenire: porti_stare / porti_jurnal au randuri - backup + golire explicita intai (cu acordul owner-ului), apoi revenirea';
  END IF;
END $pre$;
DROP VIEW public.v_porti_alerte;
DROP FUNCTION public.fn_porti_alerte(), public.fn_porti_verifica(), public.fn_porti_evalueaza();
DROP TABLE public.porti_jurnal, public.porti_stare;
DO $post$
BEGIN
  IF to_regclass('public.porti_stare') IS NOT NULL OR to_regclass('public.porti_jurnal') IS NOT NULL OR to_regclass('public.v_porti_alerte') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                   AND p.proname IN ('fn_porti_evalueaza', 'fn_porti_verifica', 'fn_porti_alerte')) THEN
    RAISE EXCEPTION '20270309a revenire: au ramas obiecte ale alarmei';
  END IF;
END $post$;
