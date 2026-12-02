-- DRY 20270127a_ctc_poanson_separator: se ruleaza DUPA 20270127a, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_ctc_poanson_separator_local.mjs). Nimic nu ramane scris.
-- Valorile asteptate vin din decizia owner-ului (02.12.2026: „;” separa poansoane, ca „/”, „,”, „+”, spatiul) si din contractul 20270126a
-- (docs/ctc/S9A_WPS_SUDORI.md §4), scrise de mana aici (L25).
--   t_parseaza  celula -> coduri: cazurile cu „;” (PAA;WGP, PAA; WGP, PAA;;WGP, ;PAA;, amestec cu / si +) + un fragment invalid = NULL; cazurile 20270126a neschimbate
--   t_optiuni   listele S9a: doar 'poanson_separatori' schimbat (restul cheilor = valorile 20270126a, scrise de mana)
--   t_date      datele LIVE din izo_suduri: o celula FARA „;” se desface exact ca dupa regula 20270126a (scrisa aici independent, inline); celulele cu „;”
--               numarate (cate se desfac acum / cate raman necunoscute)
--   t_propune   capat la capat, ca un cont CTC editor: suduri sintetice cu celule „DRYPAA;DRYWGP” / „DRYPAA; DRYWGP” / „DRYPAA;?” + registrul poansoanelor
--               -> fn_ctc_sudori_propune da ambele coduri, „gasit” la data sudurii; celula cu fragment invalid ramane necunoscuta, fara propuneri
-- FIXTURI: aceleasi forme ca dry-run-ul 20270126a (trecut pe clona 176, 02.12.2026): employees.department daca exista, profiles.role explicit,
--   app_modules, cod_intern UNIC, izo_suduri din dosar cu randul de import 20270117a. Codurile de poanson sunt sintetice (DRYPAA / DRYWGP).
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $fix$
DECLARE v_p1 bigint; v_t1 bigint; v_x bigint; v_imp bigint; v_emp bigint[] := '{}'; k integer; v_dep boolean; v_cols text; m text;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'DRY 20270127a PRECONDITIE: se ruleaza ca postgres (acum %)', current_user; END IF;
  IF nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL OR nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'DRY 20270127a PRECONDITIE: sesiune proaspata (fara JWT setat inainte)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_poansoane_parseaza(text)')
                    AND md5(replace(p.prosrc, chr(13), '')) = 'bba9e7957ce7de6e7440f62079e50ee1')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_sudare_optiuni()')
                       AND md5(replace(p.prosrc, chr(13), '')) = '885a6bbdc49d92f9c8a2f4810e80ce02') THEN
    RAISE EXCEPTION 't_parseaza FAIL: migrarea 20270127a nu e aplicata (corpurile nu sunt cele livrate)';
  END IF;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true), ('executie', NULL, 'Executie', true, true)
    ON CONFLICT (key) DO NOTHING;
  v_dep := EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'employees' AND column_name = 'department');
  FOR k IN 1 .. 2 LOOP
    IF v_dep THEN
      EXECUTE 'INSERT INTO public.employees (name, department) VALUES ($1, $2) RETURNING id' INTO v_x USING 'ZZDRY0127A SINTETIC ' || k, 'dry-run 20270127a';
    ELSE
      INSERT INTO public.employees (name) VALUES ('ZZDRY0127A SINTETIC ' || k) RETURNING id INTO v_x;
    END IF;
    v_emp := v_emp || v_x;
  END LOOP;
  PERFORM set_config('dry.e_s1', v_emp[1]::text, true); PERFORM set_config('dry.e_s2', v_emp[2]::text, true);
  INSERT INTO auth.users (id) VALUES ('f0000000-0000-4000-8000-0000000127a1') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id, is_owner, role, can_access_ctc, employee_id) VALUES ('f0000000-0000-4000-8000-0000000127a1', false, 'teren', true, NULL) ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('f0000000-0000-4000-8000-0000000127a1', 'ctc', 'editor');
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-S9APV-P1', 'DRY S9A+ PROIECT UNU') RETURNING id INTO v_p1;
  PERFORM set_config('dry.p1', v_p1::text, true);
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v_p1, 'DRY-S9APV-T1') RETURNING id INTO v_t1;
  PERFORM set_config('dry.t1', v_t1::text, true);
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p1, 'DRY S9A+ carte unu') RETURNING id INTO v_x; PERFORM set_config('dry.c1', v_x::text, true);
  -- sudurile canonice (ca proprietarul); pe productie (20270117a) o sudura din dosar cere randul de import
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'izo_suduri' AND column_name = 'dosar_import_id') THEN
    EXECUTE 'INSERT INTO public.izo_dosar_importuri (proiect_id, tronson_id, import_id, format, fisier, foaie, fisier_sha256, payload_sha256, amprenta_plan, motiv, n_randuri, creat_de)
             VALUES ($1, $2, ''dry-s9apv-1'', ''centralizator_dwg'', ''dry_s9apv.xlsx'', ''DRY'', repeat(''a'', 64), repeat(''b'', 64), repeat(''c'', 64), ''dry-run 20270127a'', 4,
                     ''f0000000-0000-4000-8000-0000000127a1'') RETURNING id' INTO v_imp USING v_p1, v_t1;
    v_cols := ', sursa, dosar_import_id';
  ELSE
    v_cols := ', sursa';
  END IF;
  FOR k, m IN SELECT * FROM (VALUES (1, 'DRYPAA;DRYWGP'), (2, 'drypaa; drywgp'), (3, 'DRYPAA;?'), (4, 'DRYPAA/DRYWGP')) v LOOP
    EXECUTE format('INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, sufix, tip_sudura, stare, poanson, data_sudura%s) VALUES ($1, $2, $3, '''', ''linie'', ''aprobata'', $4, DATE ''2026-03-01'', ''dosar''%s) RETURNING id',
                   v_cols, CASE WHEN v_imp IS NULL THEN '' ELSE ', ' || v_imp END)
      INTO v_x USING v_p1, v_t1, k, m;
    PERFORM set_config('dry.w' || k, v_x::text, true);
  END LOOP;
  RAISE NOTICE 'DRY 20270127a fixturi ok: P1 %', v_p1;
END $fix$;

CREATE FUNCTION pg_temp.sw_v(k text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT current_setting('dry.' || k)::bigint $f$;
CREATE FUNCTION pg_temp.sw_ca() RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000127a1', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'f0000000-0000-4000-8000-0000000127a1', 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF current_user <> 'authenticated' OR auth.uid() IS DISTINCT FROM 'f0000000-0000-4000-8000-0000000127a1'::uuid OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'sw_ca: identitate gresita (rol %, uid %)', current_user, auth.uid();
  END IF;
END $f$;
CREATE FUNCTION pg_temp.sw_postgres() RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'sw_postgres: rol %', current_user; END IF;
END $f$;
GRANT EXECUTE ON FUNCTION pg_temp.sw_v(text), pg_temp.sw_ca(), pg_temp.sw_postgres() TO authenticated;

-- ── t_parseaza (ca authenticated: EXECUTE e al clientului) ──
DO $t$
DECLARE r record; v_rau text := '';
BEGIN
  PERFORM pg_temp.sw_ca();
  FOR r IN SELECT * FROM (VALUES
      ('PAA;WGP', ARRAY['PAA', 'WGP']), ('PAA; WGP', ARRAY['PAA', 'WGP']), ('PAA;;WGP', ARRAY['PAA', 'WGP']), (';PAA;', ARRAY['PAA']),
      ('paa;wgp', ARRAY['PAA', 'WGP']), ('WGP ; PAA / PAA', ARRAY['PAA', 'WGP']), ('PAA;WGP+X1,Y2', ARRAY['PAA', 'WGP', 'X1', 'Y2']), ('PAA;' || chr(9) || 'WGP', ARRAY['PAA', 'WGP']),
      ('AB1;?', NULL), (';', NULL), (' ; / ', NULL), ('PAA;' || repeat('A', 21), NULL), ('PAA;-X', NULL), ('PAA:WGP', NULL), ('PAA|WGP', NULL),
      -- 20270126a, neschimbate
      ('AB1/CD2', ARRAY['AB1', 'CD2']), (' ab1 + cd2 ', ARRAY['AB1', 'CD2']), ('CD2, AB1 AB1', ARRAY['AB1', 'CD2']), ('/AB1/', ARRAY['AB1']), ('AB1/', ARRAY['AB1']),
      ('AB1 / ?', NULL), ('', NULL), (NULL, NULL), (' / ', NULL), ('P-1.2', ARRAY['P-1.2']), (repeat('A', 21), NULL), ('-AB', NULL), ('AB1//CD2', ARRAY['AB1', 'CD2'])
    ) v(celula, asteptat) LOOP
    IF public.fn_ctc_poansoane_parseaza(r.celula) IS DISTINCT FROM r.asteptat THEN
      v_rau := v_rau || format('%L -> %s (astepta %s); ', r.celula, coalesce(public.fn_ctc_poansoane_parseaza(r.celula)::text, 'NULL'), coalesce(r.asteptat::text, 'NULL'));
    END IF;
  END LOOP;
  PERFORM pg_temp.sw_postgres();
  IF v_rau <> '' THEN RAISE EXCEPTION 't_parseaza FAIL: %', v_rau; END IF;
  RAISE NOTICE 'DRY 20270127a t_parseaza OK';
END $t$;

-- ── t_optiuni: doar separatoarele schimbate (valorile 20270126a scrise de mana) ──
DO $t$
DECLARE o jsonb := public.fn_ctc_sudare_optiuni();
BEGIN
  IF o ->> 'poanson_separatori' IS DISTINCT FROM '[/,+;[:space:]]+' OR o ->> 'poanson_re' IS DISTINCT FROM '^[A-Z0-9][A-Z0-9.-]{0,19}$'
     OR o -> 'tipuri_procedura' IS DISTINCT FROM '["wps", "wpqr"]'::jsonb OR o -> 'tip_imbinare' IS DISTINCT FROM '["BW", "FW"]'::jsonb
     OR o -> 'procedee' IS DISTINCT FROM '["111", "114", "121", "131", "135", "136", "138", "141", "142", "15", "311"]'::jsonb
     OR o -> 'roluri' IS DISTINCT FROM '["ctc", "sef_santier", "rte", "rts", "diriginte", "proiectant", "isc", "examinator_vt", "controlor", "subcontractor"]'::jsonb
     OR o -> 'remediere_max' IS DISTINCT FROM '9'::jsonb OR jsonb_array_length(o -> 'operatii') <> 11 OR jsonb_array_length(o -> 'material_grupe') <> 33
     OR jsonb_array_length(o -> 'pozitii') <> 11
     OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(o) k) IS DISTINCT FROM
        ARRAY['hr_stari_efect', 'material_grupe', 'operatii', 'poanson_re', 'poanson_separatori', 'pozitii', 'procedee', 'remediere_max', 'rezultate', 'roluri',
              'roluri_fara_sursa', 'roluri_hr', 'roluri_rubrica', 'tip_imbinare', 'tipuri_procedura'] THEN
    RAISE EXCEPTION 't_optiuni FAIL: %', o;
  END IF;
  RAISE NOTICE 'DRY 20270127a t_optiuni OK';
END $t$;

-- ── t_date: datele live; regula 20270126a scrisa aici inline (separatoare / , + spatiu; capetele E'/,+ \t\r\n') ──
DO $t$
DECLARE v_dif bigint; v_cu bigint; v_cu_ok bigint; v_tot bigint;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE strpos(coalesce(s.poanson, ''), ';') = 0 AND public.fn_ctc_poansoane_parseaza(s.poanson) IS DISTINCT FROM v.vechi),
         count(*) FILTER (WHERE strpos(coalesce(s.poanson, ''), ';') > 0),
         count(*) FILTER (WHERE strpos(coalesce(s.poanson, ''), ';') > 0 AND public.fn_ctc_poansoane_parseaza(s.poanson) IS NOT NULL)
    INTO v_tot, v_dif, v_cu, v_cu_ok
    FROM public.izo_suduri s
    CROSS JOIN LATERAL (SELECT btrim(upper(coalesce(s.poanson, '')), E'/,+ \t\r\n') AS t) c
    CROSS JOIN LATERAL (SELECT CASE WHEN c.t = '' THEN NULL
                                    WHEN EXISTS (SELECT 1 FROM regexp_split_to_table(c.t, '[/,+[:space:]]+') x WHERE x !~ '^[A-Z0-9][A-Z0-9.-]{0,19}$') THEN NULL
                                    ELSE ARRAY(SELECT DISTINCT x FROM regexp_split_to_table(c.t, '[/,+[:space:]]+') x ORDER BY x) END AS vechi) v
   WHERE s.poanson IS NULL OR s.poanson NOT LIKE 'DRYPAA%' AND s.poanson NOT LIKE 'drypaa%';
  IF v_dif > 0 THEN RAISE EXCEPTION 't_date FAIL: % celule fara „;” se desfac altfel decat dupa regula 20270126a', v_dif; END IF;
  RAISE NOTICE 'DRY 20270127a t_date: % suduri; % celule cu „;”, din care % desfacute acum (restul raman necunoscute: fragment invalid)', v_tot, v_cu, v_cu_ok;
  RAISE NOTICE 'DRY 20270127a t_date OK';
END $t$;

-- ── t_propune: capat la capat, ca editorul CTC ──
DO $t$
DECLARE r record; p public.ctc_poansoane%ROWTYPE; n integer := 0;
BEGIN
  PERFORM pg_temp.sw_ca();
  p := public.fn_ctc_poanson_adauga(gen_random_uuid(), 'DRYPAA', pg_temp.sw_v('e_s1')::integer, NULL, DATE '2025-01-01', NULL);
  p := public.fn_ctc_poanson_adauga(gen_random_uuid(), 'DRYWGP', pg_temp.sw_v('e_s2')::integer, NULL, DATE '2025-01-01', NULL);
  FOR r IN SELECT * FROM public.fn_ctc_sudori_propune(pg_temp.sw_v('c1'), pg_temp.sw_v('t1'), NULL, 50) WHERE sudura_id IN (pg_temp.sw_v('w1'), pg_temp.sw_v('w2'), pg_temp.sw_v('w4')) LOOP
    IF r.coduri IS DISTINCT FROM ARRAY['DRYPAA', 'DRYWGP'] OR r.data_referinta IS DISTINCT FROM DATE '2026-03-01'
       OR (SELECT string_agg(e ->> 'cod' || ':' || (e ->> 'stare') || ':' || jsonb_array_length(e -> 'titulari'), ',' ORDER BY e ->> 'cod') FROM jsonb_array_elements(r.propuneri) e)
          IS DISTINCT FROM 'DRYPAA:gasit:1,DRYWGP:gasit:1'
       OR (SELECT string_agg(e -> 'titulari' -> 0 ->> 'employee_id', ',' ORDER BY e ->> 'cod') FROM jsonb_array_elements(r.propuneri) e)
          IS DISTINCT FROM pg_temp.sw_v('e_s1') || ',' || pg_temp.sw_v('e_s2') THEN
      RAISE EXCEPTION 't_propune FAIL: celula % -> %', r.poanson_brut, to_jsonb(r);
    END IF;
    n := n + 1;
  END LOOP;
  IF n <> 3 THEN RAISE EXCEPTION 't_propune FAIL: % suduri cu „;” / „/” verificate (asteptat 3)', n; END IF;
  SELECT * INTO r FROM public.fn_ctc_sudori_propune(pg_temp.sw_v('c1'), pg_temp.sw_v('t1'), NULL, 50) WHERE sudura_id = pg_temp.sw_v('w3');
  IF r.coduri IS NOT NULL OR r.poanson_brut IS DISTINCT FROM 'DRYPAA;?' OR r.propuneri <> '[]'::jsonb THEN
    RAISE EXCEPTION 't_propune FAIL: celula cu fragment invalid %', to_jsonb(r);
  END IF;
  IF (SELECT count(*) FROM public.fn_ctc_sudori_propune(pg_temp.sw_v('c1'), pg_temp.sw_v('t1'), NULL, 50)) <> 4 THEN
    RAISE EXCEPTION 't_propune FAIL: numarul sudurilor';
  END IF;
  PERFORM pg_temp.sw_postgres();
  RAISE NOTICE 'DRY 20270127a t_propune OK';
END $t$;

DO $t$ BEGIN RAISE NOTICE 'DRY 20270127a TOTUL OK'; END $t$;
ROLLBACK;
