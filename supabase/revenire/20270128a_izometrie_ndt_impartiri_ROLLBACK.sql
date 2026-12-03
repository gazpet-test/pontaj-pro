-- REVENIRE 20270128a_izometrie_ndt_impartiri. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 2000 (fără amprenta globală).
-- Scoate EXACT ce a pus migrarea: tabelul sud_impartiri (cu politica, indexul și secvența lui) și funcțiile fn_sud_impartire_valida /
--   fn_sud_impartire_rezerva / fn_sud_impartire_salveaza. Nimic altceva nu e atins (migrarea n-a schimbat obiecte existente).
-- Refuză (nimic schimbat) dacă: sud_impartiri are rânduri (cererile plătite nu se pierd pe tăcute — golirea e o decizie separată a
--   proprietarului), starea nu e cea lăsată de migrare (obiecte lipsă / în plus, corpuri schimbate, politică în plus), porțile Izometrie nu sunt verzi.
-- După revenire, funcția edge nouă dă din nou „actualizare_in_curs” pe citirea AI a antetelor (fail-closed, fără cost); împărțirea din text merge.
DO $pre$
DECLARE v_plafon text; v_n bigint;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270128a_izometrie_ndt_impartiri_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270128a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN RAISE EXCEPTION '20270128a revenire: necesita READ COMMITTED'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270128a revenire: PLAFON_TRANZACTIE lipsa (cerut 2000/session: livrare_migrare.sh --plafon-tranzactie-ms 2000)';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.sud_impartiri') IS NULL
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 13
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%') <> 30
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_impartire\_%') <> 3
     OR EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_impartire_valida(jsonb, integer)', '2dc1d31488e658121f667bf423639cce'),
          ('public.fn_sud_impartire_rezerva(uuid, text, text, integer, text)', '078069f31bdfff78727364e5fe07f0b9'),
          ('public.fn_sud_impartire_salveaza(uuid, jsonb, numeric, boolean, text)', 'c63843ccfe0ec7a8bd33f1dd80cdd7fd')) a(semnatura, amprenta)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta)
     OR (SELECT count(*) FROM pg_policy WHERE polrelid = to_regclass('public.sud_impartiri')) <> 1
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.sud_impartiri'))
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refobjid = to_regclass('public.sud_impartiri') AND d.classid = 'pg_rewrite'::regclass) THEN
    RAISE EXCEPTION '20270128a revenire: starea nu e cea pusa de migrare (obiecte lipsa sau in plus, corp schimbat, vedere / trigger pe tabel); nimic schimbat';
  END IF;
  -- L14: lock ÎNAINTEA verificării „fără date” (o rezervare scrisă între numărare și DROP s-ar pierde); ocupat = refuz (NOWAIT)
  LOCK TABLE public.sud_impartiri IN ACCESS EXCLUSIVE MODE NOWAIT;
  SELECT count(*) FROM public.sud_impartiri INTO v_n;
  IF v_n > 0 THEN RAISE EXCEPTION '20270128a revenire: exista % cereri de impartire in sud_impartiri; revenirea nu sterge date (decizie separata)', v_n; END IF;
  PERFORM set_config('gazpet.imp_rev_secv', (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S'
                                               AND c.relname LIKE 'sud\_%')::text, true);
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270128a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

DROP FUNCTION public.fn_sud_impartire_salveaza(uuid, jsonb, numeric, boolean, text);
DROP FUNCTION public.fn_sud_impartire_rezerva(uuid, text, text, integer, text);
DROP TABLE public.sud_impartiri;
DROP FUNCTION public.fn_sud_impartire_valida(jsonb, integer);

DO $post$
BEGIN
  IF to_regclass('public.sud_impartiri') IS NOT NULL OR to_regclass('public.sud_impartiri_id_seq') IS NOT NULL
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 12
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%') <> 27
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_impartire\_%')
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S' AND c.relname LIKE 'sud\_%')::text
        IS DISTINCT FROM ((current_setting('gazpet.imp_rev_secv', true))::bigint - 1)::text THEN
    RAISE EXCEPTION '20270128a revenire post: starea de dinaintea migrarii nu e refacuta exact';
  END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (docs/izometrie/PORTI_REGULA.md: revenirea urmează aceeași formă)
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270128a revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270128a_izometrie_ndt_impartiri_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270128a revenire: garda final invalida';
  END IF;
END $post$;
