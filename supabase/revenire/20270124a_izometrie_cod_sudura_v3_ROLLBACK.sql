-- REVENIRE 20270124a_izometrie_cod_sudura_v3. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 2000 (fără amprenta globală).
-- Repune fn_sud_cod_normalizeaza cu corpul v2 (20270120a, VERBATIM; aceeași semnătură, ACL păstrat de CREATE OR REPLACE) și re-normalizează cu el
--   rândurile 'nepotrivit' din sud_buletin_randuri pe care v3 le citea altfel (motivele noi 'prefix_td_neclar' / 'serie_ambigua', alt_tronson cu serie):
--   după revenire TOATE rândurile = v2 (postcondiție), ca înainte de migrare.
-- Refuză (nimic schimbat) cât timp există CHEI v3 (seria în sufix „#S?” sau sufixul BIS / NOU), pe care v2 nu le poate reprezenta:
--   rânduri 'ok' în sud_buletin_randuri, marcaje în sud_suduri_eliminate (cheia sau înlocuitoarele, active sau retrase), coordonate în sud_coordonate,
--   suduri neanulate în izo_suduri (scrise de importul din dosar, 20270117a). Golirea / rescrierea lor e o decizie separată a proprietarului.
-- Refuză și dacă starea nu e cea lăsată de migrare (corpul v3 schimbat, atribute, obiecte sud_ în plus / lipsă) sau porțile Izometrie nu sunt verzi.
-- Lock-uri (L06, toate NOWAIT, ocupat = 55P03, nimic schimbat), în ordinea: sud_buletin_randuri ACCESS EXCLUSIVE (se rescrie) → sud_suduri_eliminate,
--   sud_coordonate, izo_suduri în SHARE (nimic nou scris cu chei v3 între verificare și COMMIT); abia apoi verificările „fără date v3” (L14).
DO $pre$
DECLARE v_plafon text; v_f bigint; v_n bigint; v_e bigint; v_c bigint; v_i bigint := 0;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270124a_izometrie_cod_sudura_v3_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270124a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN RAISE EXCEPTION '20270124a revenire: necesita READ COMMITTED'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270124a revenire: PLAFON_TRANZACTIE lipsa (cerut 2000/session: livrare_migrare.sh --plafon-tranzactie-ms 2000)';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  SELECT count(*) INTO v_f FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%';
  IF to_regclass('public.sud_buletin_randuri') IS NULL OR to_regclass('public.sud_coordonate') IS NULL OR to_regclass('public.sud_suduri_eliminate') IS NULL
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 12
     -- EXACT 27 de funcții fn_sud_: cele 26 ale stării 20270120a + fn_sud_drept_buletine (20270121a, cerută de migrare; obiectele 20270122a sunt ctc_*, nenumărate)
     OR v_f <> 27 OR to_regprocedure('public.fn_sud_drept_buletine(bigint)') IS NULL
     OR (SELECT count(*) FROM pg_constraint c WHERE c.conrelid = 'public.sud_buletin_randuri'::regclass AND c.contype = 'c') <> 6
     -- normalizatorul = EXACT corpul v3 al migrării, cu atributele lui (INVOKER, IMMUTABLE, plpgsql, cale, proprietar, EXECUTE doar authenticated)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                     WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)') AND md5(replace(p.prosrc, chr(13), '')) = '63b33ad0eec37e1548c62632622671b4'
                       AND NOT p.prosecdef AND p.provolatile = 'i' AND l.lanname = 'plpgsql' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                       AND pg_get_userbyid(p.proowner) = 'postgres' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
                       AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE'))
     -- fn_sud_tronson_nr (20270114a), cu care se re-normalizează
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_sud_tronson_nr(text)')) IS DISTINCT FROM '98b53b0b9a5285bf189e7f4dec9c0d5e' THEN
    RAISE EXCEPTION '20270124a revenire: starea nu e cea pusa de migrare (normalizatorul v3 lipseste / s-a schimbat / alte atribute, fn_sud_tronson_nr schimbata, obiecte sud_ in plus sau lipsa fata de 12 tabele / 27 functii = 26 + fn_sud_drept_buletine, CHECK-uri <> 6); nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.v3_nr_fn_sud', v_f::text, true);
  -- L14 / L06: lock-urile ÎNAINTEA verificării „fără chei v3”, în ordinea din antet; ocupat = refuz (NOWAIT)
  LOCK TABLE public.sud_buletin_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;
  LOCK TABLE public.sud_suduri_eliminate, public.sud_coordonate IN SHARE MODE NOWAIT;
  IF to_regclass('public.izo_suduri') IS NOT NULL THEN
    LOCK TABLE public.izo_suduri IN SHARE MODE NOWAIT;
  END IF;
  -- cheile v3: seria în sufix („#S?”) sau sufixul BIS / NOU (singurele forme pe care v2 nu le produce)
  SELECT count(*) INTO v_n FROM public.sud_buletin_randuri WHERE stare_cod = 'ok' AND (sufix ~ '^#S[AWR]' OR sufix ~ '^(#S[AWR])?(BIS|NOU)$');
  SELECT count(*) INTO v_e FROM public.sud_suduri_eliminate e
   WHERE e.cheie ~ '^T[0-9]+S[0-9]+(#S[AWR]|(BIS|NOU)$)' OR EXISTS (SELECT 1 FROM unnest(e.inlocuita_de) k WHERE k ~ '^T[0-9]+S[0-9]+(#S[AWR]|(BIS|NOU)$)');
  SELECT count(*) INTO v_c FROM public.sud_coordonate c WHERE c.cheie ~ '^T[0-9]+S[0-9]+(#S[AWR]|(BIS|NOU)$)';
  IF to_regclass('public.izo_suduri') IS NOT NULL THEN
    SELECT count(*) INTO v_i FROM public.izo_suduri s WHERE s.stare <> 'anulata' AND (s.sufix ~ '^#S[AWR]' OR s.sufix ~ '^(#S[AWR])?(BIS|NOU)$');
  END IF;
  IF v_n + v_e + v_c + v_i > 0 THEN
    RAISE EXCEPTION '20270124a revenire: exista chei v3 (serie SA / SW / SR sau BIS / NOU): % randuri de buletin ok, % marcaje de eliminare, % coordonate, % suduri Izometrie; normalizatorul v2 nu le poate reprezenta (decizie separata); nimic schimbat',
      v_n, v_e, v_c, v_i;
  END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270124a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- corpul 20270120a (v2), VERBATIM (proba PGlite verifică textul față de supabase/migrations/20270120a_izometrie_ndt_remediere.sql)
-- CORP_20270120A_INCEPUT
CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$
DECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := ''; v_ref boolean := false; v_rem integer := 0;
BEGIN
  v_s := btrim(regexp_replace(regexp_replace(upper(btrim(coalesce(p_raw, ''))), '^(?:GAZPET\s+INSTAL|GAZPET)\s+', ''), '\s+', ' ', 'g'));
  IF v_s = '' THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'gol'); END IF;
  v_m := regexp_match(v_s, '^T(?:R)?\s*-?\s*([0-9]{1,3})\s*-?\s*S\s*-?\s*([0-9]{1,5})\s*((?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
  IF v_m IS NOT NULL THEN v_t := v_m[1]::integer; v_nr := v_m[2]::integer; v_suf := coalesce(v_m[3], '');
  ELSE
    v_m := regexp_match(v_s, '^(?:S\s*-?\s*)?([0-9]{1,5})\s*((?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
    IF v_m IS NULL THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'format'); END IF;
    IF p_tronson IS NULL THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'fara_tronson'); END IF;
    v_t := p_tronson; v_nr := v_m[1]::integer; v_suf := coalesce(v_m[2], '');
  END IF;
  IF v_t <= 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'tronson'); END IF;
  IF v_nr <= 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'numar'); END IF;
  v_suf := regexp_replace(v_suf, '\s', '', 'g');
  v_m := regexp_match(v_suf, '^(.*)R([0-9])$');
  IF v_m IS NOT NULL THEN
    -- remediere NUMEROTATA: R2..R9 = a n-a remediere a aceleiasi suduri; R0 / R1 nu sunt in conventie (prima remediere e „R”) → ambiguu, refuz
    IF v_m[2] IN ('0', '1') THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'remediere_ambigua'); END IF;
    v_rem := v_m[2]::integer; v_ref := true; v_suf := regexp_replace(v_m[1], '/$', '');
  ELSIF right(v_suf, 1) = 'R' THEN v_rem := 1; v_ref := true; v_suf := regexp_replace(left(v_suf, length(v_suf) - 1), '/$', '');
  END IF;
  IF p_tronson IS NOT NULL AND v_t <> p_tronson THEN
    RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'alt_tronson', 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref, 'remediere', v_rem);
  END IF;
  RETURN jsonb_build_object('stare', 'ok', 'motiv', NULL, 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref, 'remediere', v_rem,
                            'cheie', 'T' || v_t || 'S' || v_nr || v_suf);
END $f$;
-- CORP_20270120A_SFARSIT

-- rândurile 'nepotrivit' citite altfel de v3 (motivele noi, alt_tronson cu serie) revin la ieșirea v2 (aceeași atribuire ca fn_sud_buletin_confirma)
DO $renorm$
DECLARE v_n bigint;
BEGIN
  UPDATE public.sud_buletin_randuri r
     SET stare_cod = x.n->>'stare', motiv_cod = x.n->>'motiv',
         tronson_nr = CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'tronson')::integer END, nr = CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'nr')::integer END,
         sufix = coalesce(x.n->>'sufix', ''), refacuta = coalesce((x.n->>'refacuta')::boolean, false), remediere = coalesce((x.n->>'remediere')::integer, 0),
         cheie = x.n->>'cheie'
    FROM (SELECT r2.id, public.fn_sud_cod_normalizeaza(r2.cod_raw, public.fn_sud_tronson_nr(t.cod)) AS n
            FROM public.sud_buletin_randuri r2
            JOIN public.sud_buletine b ON b.id = r2.buletin_id
            JOIN public.executie_tronsoane t ON t.id = b.tronson_id
           WHERE r2.stare_cod = 'nepotrivit') x
   WHERE x.id = r.id
     AND (r.stare_cod, r.motiv_cod, r.tronson_nr, r.nr, r.sufix, r.refacuta, r.remediere::integer, r.cheie)
         IS DISTINCT FROM (x.n->>'stare', x.n->>'motiv', CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'tronson')::integer END,
                           CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'nr')::integer END, coalesce(x.n->>'sufix', ''),
                           coalesce((x.n->>'refacuta')::boolean, false), coalesce((x.n->>'remediere')::integer, 0), x.n->>'cheie');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE '20270124a revenire: % randuri nepotrivite readuse la iesirea v2', v_n;
END $renorm$;

DO $post$
DECLARE v_n bigint;
BEGIN
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 12
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%')::text IS DISTINCT FROM current_setting('gazpet.v3_nr_fn_sud', true)
     OR (SELECT count(*) FROM pg_constraint c WHERE c.conrelid = 'public.sud_buletin_randuri'::regclass AND c.contype = 'c') <> 6
     OR NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                     WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)') AND md5(replace(p.prosrc, chr(13), '')) = '0e6d9be4ce3ad2a7be23c0860e5d3e3d'
                       AND NOT p.prosecdef AND p.provolatile = 'i' AND l.lanname = 'plpgsql' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                       AND pg_get_userbyid(p.proowner) = 'postgres' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
                       AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270124a revenire post: starea 20270120a nu e refacuta exact (normalizatorul v2 cu atributele lui, 12 tabele, functiile fn_sud_, 6 CHECK-uri)';
  END IF;
  -- datele: TOATE rândurile = v2 (ca înainte de migrare)
  SELECT count(*) INTO v_n
    FROM public.sud_buletin_randuri r
    JOIN public.sud_buletine b ON b.id = r.buletin_id
    JOIN public.executie_tronsoane t ON t.id = b.tronson_id
    CROSS JOIN LATERAL (SELECT public.fn_sud_cod_normalizeaza(r.cod_raw, public.fn_sud_tronson_nr(t.cod)) AS n) x
   WHERE (r.stare_cod, r.motiv_cod, r.tronson_nr, r.nr, r.sufix, r.refacuta, r.remediere::integer, r.cheie)
         IS DISTINCT FROM (x.n->>'stare', x.n->>'motiv', CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'tronson')::integer END,
                           CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'nr')::integer END, coalesce(x.n->>'sufix', ''),
                           coalesce((x.n->>'refacuta')::boolean, false), coalesce((x.n->>'remediere')::integer, 0), x.n->>'cheie');
  IF v_n > 0 THEN RAISE EXCEPTION '20270124a revenire post: % randuri nu corespund normalizatorului v2', v_n; END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (docs/izometrie/PORTI_REGULA.md: revenirea urmează aceeași formă)
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270124a revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270124a_izometrie_cod_sudura_v3_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270124a revenire: garda final invalida';
  END IF;
END $post$;
