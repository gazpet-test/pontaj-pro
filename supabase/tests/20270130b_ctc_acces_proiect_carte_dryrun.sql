-- DRY 20270130b_ctc_acces_proiect_carte: se ruleaza DUPA 20270130b, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_ctc_acces_proiect_carte_local.mjs). Nimic nu ramane scris. NU pe productie.
-- Conturi, proiecte, carti, configuratii, unitati, randuri PCCVI si documente de registru SINTETICE (create aici, in tranzactie).
-- Conturile (toate cu modulul ctc editor + steagul vechi can_access_ctc): ed = NErestrans in Executie (ca owner-ul / contul fara restrictii: neschimbat);
--   rs = restrans la P2 (nivel viewer: citirea proiectului ajunge); rv = restrans la P1 + P2, caruia i se ia P1 in timpul testelor.
-- Fiecare pas ruleaza ca rolul authenticated cu JWT-ul contului (ambele surse), verificat la fiecare pas: auth.uid(), current_user, rol fara BYPASSRLS.
-- Valorile asteptate vin din contract (antetul migrarii: cele 15 functii), scrise de mana aici (L25).
--   t_regresie        ed (nerestrans) lucreaza pe c1 / c0 (carte fara proiect) ca azi: configuratie, unitati, PCCVI + confirmare, tot registrul; rs pe c2
--                     (proiectul lui) ca azi: configuratie noua, unitate adaugata / retrasa, rand PCCVI, confirmare, emitere, anulare
--   t_s0a             rs pe c1 (P1, nepermis): cele 5 RPC-uri S0a = 42501, ACELASI mesaj ca o carte / unitate inexistenta (fara oracol), si cu parametri
--                     invalizi (validarile vin dupa acces: 42501, nu 22023); c0 (fara proiect) = 42501 pentru rs; nimic scris (amprenta randurilor)
--   t_confirma        confirmarea PCCVI pe cartea altui proiect: rs nu confirma lista lui c1 (42501), confirmarea si amprenta raman cele ale lui ed
--   t_s0b             rs pe c1: cele 10 RPC-uri ale registrului = 42501, acelasi mesaj ca un id inexistent, si cu parametri invalizi; cheia altui cont
--                     (care ar da CT409 fara verificarea de dinainte) = tot 42501; nimic scris (registrul + cheile)
--   t_garda_neatinsa  garda surselor (fn_ctc_doc_sursa_garda) NU e in 20270130b (decizia 03.12.2026, varianta B): corpul ei fara blocuri 20270130b,
--                     trigger-ul activ, ed leaga sursa „registru” pe c1 ca azi (accesul pe proiect la legare = migrarea politicilor de citire)
--   t_reincercare     acces luat INTRE cerere si reincercare: rv executa 10 cereri cu chei pe c1, i se ia P1; aceleasi chei = 42501 (nu rezultatul vechi);
--                     accesul repus = acelasi rezultat (cheia nu s-a consumat); dreptul CTC luat (viewer) = 42501 la reincercare
--   t_in_timpul       (1, review r6 P1, pe clasa) acces luat DUPA verificarea de la inceput, cu o cerere care ar da un raspuns DIFERENTIAT dupa lock
--                     (configuratia identica cu versiunea N, „deja anulat / retras”, starea documentului, CHECK / index unic, cheia CT409): pentru cele 15
--                     functii martorul = raspunsul diferentiat, injectia = EXACT 42501 + mesajul generic (injectie pe functia de acces, intr-un SAVEPOINT
--                     intors la final; nimic ramas). (2) acces luat IN TIMPUL cererii (injectie: un trigger temporar pe jurnalul cheilor sterge accesul lui rv la P1 imediat dupa revendicarea
--                     cheii, deci dupa verificarea de la inceput): cele 10 RPC-uri ale registrului = 42501, nimic scris. Pentru cele 5 RPC-uri S0a (fara cheie)
--                     acelasi caz il proba proba de concurenta (doua sesiuni) si proba PGlite (injectie pe functia de acces).
-- FIXTURI: coloanele si constrangerile PRODUCTIEI cunoscute (profiles.role explicit, app_modules, cod_intern UNIQUE, storage.objects pe ctc-documente).
--   Daca pe clona apare alta constrangere, se completeaza DOAR blocul FIXTURI.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $fix$
DECLARE u uuid; v_p1 bigint; v_p2 bigint; v_x bigint;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'DRY 20270130b PRECONDITIE: se ruleaza ca postgres (acum %)', current_user; END IF;
  IF nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL OR nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'DRY 20270130b PRECONDITIE: sesiune proaspata (fara JWT setat inainte)';
  END IF;
  IF position('20270130b' IN (SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_pccvi_confirma(bigint, text)'))) = 0 THEN
    RAISE EXCEPTION 't_regresie FAIL: migrarea 20270130b nu e aplicata (fn_ctc_pccvi_confirma are corpul vechi)';
  END IF;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true), ('executie', NULL, 'Executie', true, true)
    ON CONFLICT (key) DO NOTHING;
  FOREACH u IN ARRAY ARRAY['f0000000-0000-4000-8000-0000000130b1'::uuid, 'f0000000-0000-4000-8000-0000000130b2'::uuid, 'f0000000-0000-4000-8000-0000000130b3'::uuid] LOOP
    INSERT INTO auth.users (id) VALUES (u) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.profiles (id, is_owner, role, can_access_ctc, employee_id) VALUES (u, false, 'teren', true, NULL) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES (u, 'ctc', 'editor');
  END LOOP;
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-ACC-P1', 'DRY ACCES PROIECT UNU') RETURNING id INTO v_p1;
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-ACC-P2', 'DRY ACCES PROIECT DOI') RETURNING id INTO v_p2;
  PERFORM set_config('dry.p1', v_p1::text, true); PERFORM set_config('dry.p2', v_p2::text, true);
  -- rs: restrans la P2 (viewer); rv: restrans la P1 + P2 (P1 i se ia in t_reincercare / t_in_timpul)
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('f0000000-0000-4000-8000-0000000130b2', v_p2, 'viewer'),
    ('f0000000-0000-4000-8000-0000000130b3', v_p1, 'viewer'), ('f0000000-0000-4000-8000-0000000130b3', v_p2, 'viewer');
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p1, 'DRY ACCES carte unu') RETURNING id INTO v_x; PERFORM set_config('dry.c1', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p2, 'DRY ACCES carte doi') RETURNING id INTO v_x; PERFORM set_config('dry.c2', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (NULL, 'DRY ACCES carte fara proiect') RETURNING id INTO v_x; PERFORM set_config('dry.c0', v_x::text, true);
  RAISE NOTICE 'DRY 20270130b fixturi ok: P1 %, P2 %', v_p1, v_p2;
END $fix$;

CREATE FUNCTION pg_temp.dr_v(k text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT current_setting('dry.' || k)::bigint $f$;
CREATE FUNCTION pg_temp.dr_u(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE k WHEN 'ed' THEN 'f0000000-0000-4000-8000-0000000130b1' WHEN 'rs' THEN 'f0000000-0000-4000-8000-0000000130b2'
                WHEN 'rv' THEN 'f0000000-0000-4000-8000-0000000130b3' END::uuid $f$;
CREATE FUNCTION pg_temp.dr_ca(k text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pg_temp.dr_u(k)::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.dr_u(k)::text, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF current_user <> 'authenticated' OR auth.uid() IS DISTINCT FROM pg_temp.dr_u(k) OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'dr_ca: identitate gresita (rol %, uid %)', current_user, auth.uid();
  END IF;
END $f$;
CREATE FUNCTION pg_temp.dr_postgres() RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'dr_postgres: rol %', current_user; END IF;
END $f$;
-- rezultatul unui apel ca contul k: 'ok' sau 'COD: mesaj' (subtranzactie: un refuz nu lasa nimic scris)
CREATE FUNCTION pg_temp.dr_rez(k text, sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v_cod text; v_msg text;
BEGIN
  BEGIN
    PERFORM pg_temp.dr_ca(k);
    EXECUTE sql;
    PERFORM pg_temp.dr_postgres();
    RETURN 'ok';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_cod = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    PERFORM pg_temp.dr_postgres();
    RETURN v_cod || ': ' || v_msg;
  END;
END $f$;
-- apelul trebuie sa dea EXACT codul cerut (altfel FAIL cu ce a venit)
CREATE FUNCTION pg_temp.dr_cere(bloc text, k text, sql text, cod text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v text := pg_temp.dr_rez(k, sql);
BEGIN
  IF (cod = 'ok' AND v <> 'ok') OR (cod <> 'ok' AND v NOT LIKE cod || ':%') THEN
    RAISE EXCEPTION '% FAIL: % a dat „%” (astepta %) la: %', bloc, k, v, cod, left(sql, 220);
  END IF;
  RETURN v;
END $f$;
-- toate randurile S0a / S0b ale cartilor sintetice + cheile conturilor rs / rv (vazute ca postgres): „nimic scris” = amprenta neschimbata
CREATE FUNCTION pg_temp.dr_amprenta() RETURNS text LANGUAGE sql STABLE AS $f$
  WITH c AS (SELECT unnest(ARRAY[pg_temp.dr_v('c1'), pg_temp.dr_v('c2'), pg_temp.dr_v('c0')]) AS id)
  SELECT md5(concat_ws('#',
    (SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.id) FROM public.ctc_carte_configuratii x WHERE x.carte_id IN (SELECT id FROM c)),
    (SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.id) FROM public.ctc_carte_unitati x WHERE x.carte_id IN (SELECT id FROM c)),
    (SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.id) FROM public.ctc_pccvi_randuri x WHERE x.carte_id IN (SELECT id FROM c)),
    (SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.carte_id) FROM public.ctc_pccvi_confirmari x WHERE x.carte_id IN (SELECT id FROM c)),
    (SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.id) FROM public.ctc_registru_documente x WHERE x.carte_id IN (SELECT id FROM c)),
    (SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.id) FROM public.ctc_registru_semnaturi x WHERE x.carte_id IN (SELECT id FROM c)),
    (SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.id) FROM public.ctc_registru_serii x WHERE x.carte_id IN (SELECT id FROM c)),
    (SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.cheie) FROM public.ctc_registru_intentii x WHERE x.creat_de IN (pg_temp.dr_u('rs'), pg_temp.dr_u('rv'))),
    (SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.id) FROM public.ctc_documente_carte x WHERE x.carte_id IN (SELECT id FROM c))))
$f$;
CREATE FUNCTION pg_temp.dr_setari(p_volume jsonb DEFAULT '["conducta"]'::jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT jsonb_build_object(
    'plansa_pvla', 'plansa_unitatii', 'forma_tabel_sudura', 'grupat_pe_echipe', 'locul_probelor', 'intercalate', 'cuplari_dupa_proba_finala', 'da',
    'inchidere_dupa_proba_finala', 'da', 'locul_etalonarilor', 'langa_proba', 'isc_pe_fd', 'dupa_program_avizat', 'informare_autoritati', 'ceruta',
    'pachet_proba', 'cerut', 'pachet_lansare', 'cerut',
    'numerotare', jsonb_build_object('pvrc', 'serie_comuna_proiect_volum', 'pvla', 'serie_comuna_proiect_volum', 'pv_proba', 'serie_comuna_proiect_volum',
                                     'fd_proba', 'registrul_constructorului', 'pvv', 'fara_numar', 'tabel_sudura', 'numerotare_proprie',
                                     'buletin_vt', 'numerotare_proprie', 'decizie', 'dezactivat'),
    'volume', p_volume)
$f$;
CREATE FUNCTION pg_temp.dr_profil() RETURNS bigint LANGUAGE sql STABLE AS $f$
  SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1 $f$;
GRANT EXECUTE ON FUNCTION pg_temp.dr_v(text), pg_temp.dr_u(text), pg_temp.dr_ca(text), pg_temp.dr_postgres(), pg_temp.dr_setari(jsonb), pg_temp.dr_profil() TO authenticated;

-- ── t_regresie (si pregatirea): ed nerestrans pe c1 / c0, rs pe c2 — exact ca azi ──
DO $t$
DECLARE v_id bigint; d public.ctc_registru_documente%ROWTYPE; r text; v_cale text;
BEGIN
  PERFORM pg_temp.dr_ca('ed');
  PERFORM public.fn_ctc_config_noua(pg_temp.dr_v('c1'), pg_temp.dr_profil(), pg_temp.dr_setari(), 'DRY 20270130b config');
  PERFORM public.fn_ctc_config_noua(pg_temp.dr_v('c2'), pg_temp.dr_profil(), pg_temp.dr_setari(), 'DRY 20270130b config');
  PERFORM public.fn_ctc_config_noua(pg_temp.dr_v('c0'), pg_temp.dr_profil(), pg_temp.dr_setari(), 'DRY 20270130b config (carte fara proiect)');
  SELECT id INTO v_id FROM public.fn_ctc_unitate_adauga(pg_temp.dr_v('c1'), 'robinet', 'DRY-ACC-R1', 'robinet dry', 'conducta', 'fara_km', NULL, NULL, NULL, NULL, NULL);
  PERFORM set_config('dry.u1', v_id::text, true);
  SELECT id INTO v_id FROM public.fn_ctc_unitate_adauga(pg_temp.dr_v('c1'), 'robinet', 'DRY-ACC-R2', 'robinet dry 2', 'conducta', 'fara_km', NULL, NULL, NULL, NULL, NULL);
  PERFORM set_config('dry.u1b', v_id::text, true);
  SELECT id INTO v_id FROM public.fn_ctc_unitate_adauga(pg_temp.dr_v('c0'), 'robinet', 'DRY-ACC-R0', 'robinet dry 0', 'conducta', 'fara_km', NULL, NULL, NULL, NULL, NULL);
  PERFORM public.fn_ctc_unitate_retrage(v_id, 'DRY retragere pe cartea fara proiect');
  PERFORM public.fn_ctc_pccvi_rand_salveaza(pg_temp.dr_v('c1'), '1.1', 'alta', 'DRY rand PCCVI c1', false, NULL, 'confirmat');
  PERFORM public.fn_ctc_pccvi_rand_salveaza(pg_temp.dr_v('c2'), '1.1', 'alta', 'DRY rand PCCVI c2', false, NULL, 'confirmat');
  PERFORM public.fn_ctc_pccvi_confirma(pg_temp.dr_v('c1'), 'DRY confirmare ed');
  -- registrul pe c1: d1 tiparit (bife + scan), dc ciorna, d2 tiparit (versiune noua), d3 tiparit (anulare), dS semnat complet (sursa „registru”)
  FOREACH r IN ARRAY ARRAY['d1', 'd2', 'd3', 'dS', 'dA'] LOOP
    SELECT * INTO d FROM public.fn_ctc_registru_emite(gen_random_uuid(), pg_temp.dr_v('c1'), 'p2_pvla', NULL, NULL, NULL, true);
    PERFORM set_config('dry.' || r, d.id::text, true);
  END LOOP;
  SELECT * INTO d FROM public.fn_ctc_registru_emite(gen_random_uuid(), pg_temp.dr_v('c1'), 'p2_pvla', NULL, NULL, NULL, false);
  PERFORM set_config('dry.dc', d.id::text, true);
  SELECT id INTO v_id FROM public.fn_ctc_registru_bifa(gen_random_uuid(), pg_temp.dr_v('d1'), 'rte', NULL, 'DRY semnatar rte', current_date);
  PERFORM set_config('dry.z1', v_id::text, true);
  -- dS si dA: toate bifele + scanul (dS ajunge semnat; dA ramane tiparit, gata de „semnat”)
  FOREACH r IN ARRAY ARRAY['dS', 'dA', 'd1'] LOOP
    v_cale := 'registru/' || pg_temp.dr_v('c1') || '/' || pg_temp.dr_v(r) || '/scan.pdf';
    PERFORM pg_temp.dr_postgres();
    INSERT INTO storage.objects (bucket_id, name) VALUES ('ctc-documente', v_cale);
    PERFORM pg_temp.dr_ca('ed');
    IF r <> 'd1' THEN
      PERFORM public.fn_ctc_registru_bifa(gen_random_uuid(), pg_temp.dr_v(r), x, NULL, 'DRY semnatar ' || x, current_date)
        FROM unnest((SELECT d2.roluri_cerute FROM public.ctc_registru_documente d2 WHERE d2.id = pg_temp.dr_v(r))) x;
      PERFORM public.fn_ctc_registru_scan(gen_random_uuid(), pg_temp.dr_v(r), v_cale);
    END IF;
  END LOOP;
  PERFORM public.fn_ctc_registru_avanseaza(gen_random_uuid(), pg_temp.dr_v('dS'), 'semnat');
  SELECT id INTO v_id FROM public.fn_ctc_registru_serie_istorica(gen_random_uuid(), pg_temp.dr_v('c1'), 'conducta', 'A', 'DRY seria istorica A');
  PERFORM set_config('dry.s1', v_id::text, true);
  PERFORM public.fn_ctc_registru_import_istoric(gen_random_uuid(), v_id, 'p2_pvla', NULL, NULL, 'A 7', 'A7');
  -- sursa „registru” legata de ed (nerestrans), ca azi
  INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id)
  VALUES (pg_temp.dr_v('c1'), 'PVLA', 'DRY PVLA semnat', 900, 'registru', 'ctc-documente', pg_temp.dr_v('dS'));
  -- registrul pe c0 (carte fara proiect): ed nerestrans emite ca azi
  PERFORM public.fn_ctc_registru_emite(gen_random_uuid(), pg_temp.dr_v('c0'), 'p2_pvla', NULL, NULL, NULL, true);
  PERFORM pg_temp.dr_postgres();
  -- rs pe c2 (proiectul lui, acces doar de citire in Executie): ca azi
  PERFORM pg_temp.dr_ca('rs');
  PERFORM public.fn_ctc_config_noua(pg_temp.dr_v('c2'), pg_temp.dr_profil(), pg_temp.dr_setari('["conducta", "constructii"]'), 'DRY rs volum nou');
  SELECT id INTO v_id FROM public.fn_ctc_unitate_adauga(pg_temp.dr_v('c2'), 'robinet', 'DRY-ACC-R9', 'robinet dry rs', 'conducta', 'fara_km', NULL, NULL, NULL, NULL, NULL);
  PERFORM public.fn_ctc_unitate_retrage(v_id, 'DRY retragere rs');
  PERFORM public.fn_ctc_pccvi_rand_salveaza(pg_temp.dr_v('c2'), '1.2', 'alta', 'DRY rand rs', false, NULL, 'confirmat');
  PERFORM public.fn_ctc_pccvi_confirma(pg_temp.dr_v('c2'), 'DRY confirmare rs');
  SELECT * INTO d FROM public.fn_ctc_registru_emite(gen_random_uuid(), pg_temp.dr_v('c2'), 'p2_pvla', NULL, NULL, NULL, true);
  PERFORM public.fn_ctc_registru_anuleaza(gen_random_uuid(), d.id, 'DRY anulare rs');
  PERFORM pg_temp.dr_postgres();
  IF (SELECT confirmat_de FROM public.ctc_pccvi_confirmari WHERE carte_id = pg_temp.dr_v('c2')) IS DISTINCT FROM pg_temp.dr_u('rs')
     OR (SELECT count(*) FROM public.ctc_carte_configuratii WHERE carte_id = pg_temp.dr_v('c2')) <> 2
     OR (SELECT stare FROM public.ctc_registru_documente WHERE id = pg_temp.dr_v('dS')) <> 'semnat'
     OR (SELECT count(*) FROM public.ctc_registru_documente WHERE carte_id = pg_temp.dr_v('c0')) <> 1 THEN
    RAISE EXCEPTION 't_regresie FAIL: fluxurile de azi (ed nerestrans / rs pe proiectul lui)';
  END IF;
  PERFORM set_config('dry.amp', pg_temp.dr_amprenta(), true);
  RAISE NOTICE 'DRY 20270130b t_regresie OK';
END $t$;

-- ── t_s0a: rs pe c1 (P1 nepermis) si pe c0 (fara proiect) ──
DO $t$
DECLARE r record; v_a text; v_b text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('config_noua', format('SELECT public.fn_ctc_config_noua(%s, %s, %L::jsonb, ''DRY rs'')', pg_temp.dr_v('c1'), pg_temp.dr_profil(), pg_temp.dr_setari('["conducta", "constructii"]')),
                      format('SELECT public.fn_ctc_config_noua(999999999, %s, %L::jsonb, ''DRY rs'')', pg_temp.dr_profil(), pg_temp.dr_setari('["conducta", "constructii"]')),
                      format('SELECT public.fn_ctc_config_noua(%s, %s, ''{}''::jsonb, '''')', pg_temp.dr_v('c1'), pg_temp.dr_profil())),
      ('unitate_adauga', format('SELECT public.fn_ctc_unitate_adauga(%s, ''robinet'', ''DRY-RS'', ''x'', ''conducta'', ''fara_km'', NULL, NULL, NULL, NULL, NULL)', pg_temp.dr_v('c1')),
                         'SELECT public.fn_ctc_unitate_adauga(999999999, ''robinet'', ''DRY-RS'', ''x'', ''conducta'', ''fara_km'', NULL, NULL, NULL, NULL, NULL)',
                         format('SELECT public.fn_ctc_unitate_adauga(%s, ''robinet'', ''DRY-RS'', ''x'', ''volum_inexistent'', ''fara_km'', NULL, NULL, NULL, NULL, NULL)', pg_temp.dr_v('c1'))),
      ('unitate_retrage', format('SELECT public.fn_ctc_unitate_retrage(%s, ''DRY rs'')', pg_temp.dr_v('u1')),
                          'SELECT public.fn_ctc_unitate_retrage(999999999, ''DRY rs'')',
                          -- motivul gol: validarea vine DUPĂ drept și acces (review r1 P2)
                          format('SELECT public.fn_ctc_unitate_retrage(%s, '''')', pg_temp.dr_v('u1'))),
      ('pccvi_rand_salveaza', format('SELECT public.fn_ctc_pccvi_rand_salveaza(%s, ''9.9'', ''alta'', ''x'', false, NULL, ''confirmat'')', pg_temp.dr_v('c1')),
                              'SELECT public.fn_ctc_pccvi_rand_salveaza(999999999, ''9.9'', ''alta'', ''x'', false, NULL, ''confirmat'')',
                              format('SELECT public.fn_ctc_pccvi_rand_salveaza(%s, ''9.9'', ''inventat'', ''x'', false, NULL, ''verificat'')', pg_temp.dr_v('c1'))),
      ('pccvi_confirma', format('SELECT public.fn_ctc_pccvi_confirma(%s, NULL)', pg_temp.dr_v('c1')),
                         'SELECT public.fn_ctc_pccvi_confirma(999999999, NULL)',
                         format('SELECT public.fn_ctc_pccvi_confirma(%s, %L)', pg_temp.dr_v('c1'), repeat('x', 1500)))
    ) v(fn, pe_c1, inexistent, invalid) LOOP
    v_a := pg_temp.dr_cere('t_s0a ' || r.fn, 'rs', r.pe_c1, '42501');
    v_b := pg_temp.dr_cere('t_s0a ' || r.fn, 'rs', r.inexistent, '42501');
    IF v_a IS DISTINCT FROM v_b THEN RAISE EXCEPTION 't_s0a FAIL: % — oracol (proiect nepermis „%” / inexistent „%”)', r.fn, v_a, v_b; END IF;
    PERFORM pg_temp.dr_cere('t_s0a ' || r.fn || ' (parametri invalizi)', 'rs', r.invalid, '42501');
  END LOOP;
  -- c0: cartea fara proiect e nepermisa contului restrans
  PERFORM pg_temp.dr_cere('t_s0a c0', 'rs', format('SELECT public.fn_ctc_config_noua(%s, %s, %L::jsonb, ''DRY rs'')', pg_temp.dr_v('c0'), pg_temp.dr_profil(), pg_temp.dr_setari('["conducta", "constructii"]')), '42501');
  PERFORM pg_temp.dr_cere('t_s0a c0', 'rs', format('SELECT public.fn_ctc_unitate_adauga(%s, ''robinet'', ''DRY-RS'', ''x'', ''conducta'', ''fara_km'', NULL, NULL, NULL, NULL, NULL)', pg_temp.dr_v('c0')), '42501');
  PERFORM pg_temp.dr_cere('t_s0a c0', 'rs', format('SELECT public.fn_ctc_pccvi_rand_salveaza(%s, ''9.9'', ''alta'', ''x'', false, NULL, ''confirmat'')', pg_temp.dr_v('c0')), '42501');
  PERFORM pg_temp.dr_cere('t_s0a c0', 'rs', format('SELECT public.fn_ctc_pccvi_confirma(%s, NULL)', pg_temp.dr_v('c0')), '42501');
  IF pg_temp.dr_amprenta() IS DISTINCT FROM current_setting('dry.amp') THEN RAISE EXCEPTION 't_s0a FAIL: rs a scris pe c1 / c0'; END IF;
  RAISE NOTICE 'DRY 20270130b t_s0a OK';
END $t$;

-- ── t_confirma: confirmarea PCCVI pe cartea altui proiect ──
DO $t$
DECLARE k public.ctc_pccvi_confirmari%ROWTYPE;
BEGIN
  SELECT * INTO k FROM public.ctc_pccvi_confirmari WHERE carte_id = pg_temp.dr_v('c1');
  PERFORM pg_temp.dr_cere('t_confirma', 'rs', format('SELECT public.fn_ctc_pccvi_confirma(%s, ''DRY incercare rs'')', pg_temp.dr_v('c1')), '42501');
  PERFORM pg_temp.dr_cere('t_confirma', 'rs', format('SELECT (public.fn_ctc_pccvi_confirma(%s, NULL)).amprenta', pg_temp.dr_v('c1')), '42501');
  IF (SELECT to_jsonb(x) FROM public.ctc_pccvi_confirmari x WHERE x.carte_id = pg_temp.dr_v('c1')) IS DISTINCT FROM to_jsonb(k) OR k.confirmat_de IS DISTINCT FROM pg_temp.dr_u('ed') THEN
    RAISE EXCEPTION 't_confirma FAIL: confirmarea lui c1 s-a schimbat';
  END IF;
  RAISE NOTICE 'DRY 20270130b t_confirma OK';
END $t$;

-- ── t_s0b: registrul pe c1 pentru rs ──
DO $t$
DECLARE r record; v_a text; v_b text; v_k uuid;
BEGIN
  -- o cheie folosita deja de ed (fara verificarea de la inceput, rs ar primi CT409 = oracol pe cheie)
  SELECT cheie INTO v_k FROM public.ctc_registru_intentii WHERE creat_de = pg_temp.dr_u('ed') ORDER BY cheie LIMIT 1;
  FOR r IN SELECT * FROM (VALUES
      ('emite', format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p2_pvla'', NULL, NULL, NULL, true)', pg_temp.dr_v('c1')),
                'SELECT public.fn_ctc_registru_emite(gen_random_uuid(), 999999999, ''p2_pvla'', NULL, NULL, NULL, true)',
                format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p2_pvla'', NULL, NULL, ARRAY[''rol_inventat''], NULL)', pg_temp.dr_v('c1'))),
      ('tipareste', format('SELECT public.fn_ctc_registru_tipareste(gen_random_uuid(), %s)', pg_temp.dr_v('dc')),
                    'SELECT public.fn_ctc_registru_tipareste(gen_random_uuid(), 999999999)',
                    format('SELECT public.fn_ctc_registru_tipareste(%L::uuid, %s)', v_k, pg_temp.dr_v('dc'))),
      ('versiune_noua', format('SELECT public.fn_ctc_registru_versiune_noua(gen_random_uuid(), %s, ''DRY rs'')', pg_temp.dr_v('d2')),
                        'SELECT public.fn_ctc_registru_versiune_noua(gen_random_uuid(), 999999999, ''DRY rs'')',
                        format('SELECT public.fn_ctc_registru_versiune_noua(gen_random_uuid(), %s, '''')', pg_temp.dr_v('d2'))),
      ('anuleaza', format('SELECT public.fn_ctc_registru_anuleaza(gen_random_uuid(), %s, ''DRY rs'')', pg_temp.dr_v('d3')),
                   'SELECT public.fn_ctc_registru_anuleaza(gen_random_uuid(), 999999999, ''DRY rs'')',
                   format('SELECT public.fn_ctc_registru_anuleaza(gen_random_uuid(), %s, '''')', pg_temp.dr_v('d3'))),
      ('scan', format('SELECT public.fn_ctc_registru_scan(gen_random_uuid(), %s, ''registru/%s/%s/scan.pdf'')', pg_temp.dr_v('d1'), pg_temp.dr_v('c1'), pg_temp.dr_v('d1')),
               'SELECT public.fn_ctc_registru_scan(gen_random_uuid(), 999999999, ''registru/1/999999999/scan.pdf'')',
               format('SELECT public.fn_ctc_registru_scan(gen_random_uuid(), %s, ''alta/cale.pdf'')', pg_temp.dr_v('d1'))),
      ('avanseaza', format('SELECT public.fn_ctc_registru_avanseaza(gen_random_uuid(), %s, ''semnat'')', pg_temp.dr_v('dA')),
                    'SELECT public.fn_ctc_registru_avanseaza(gen_random_uuid(), 999999999, ''semnat'')',
                    format('SELECT public.fn_ctc_registru_avanseaza(gen_random_uuid(), %s, ''anulat'')', pg_temp.dr_v('dA'))),
      ('bifa', format('SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), %s, ''ctc'', NULL, ''DRY rs'', current_date)', pg_temp.dr_v('d1')),
               'SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), 999999999, ''ctc'', NULL, ''DRY rs'', current_date)',
               format('SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), %s, ''ctc'', NULL, NULL, current_date + 5)', pg_temp.dr_v('d1'))),
      ('bifa_retrage', format('SELECT public.fn_ctc_registru_bifa_retrage(gen_random_uuid(), %s, ''DRY rs'')', pg_temp.dr_v('z1')),
                       'SELECT public.fn_ctc_registru_bifa_retrage(gen_random_uuid(), 999999999, ''DRY rs'')',
                       format('SELECT public.fn_ctc_registru_bifa_retrage(gen_random_uuid(), %s, '''')', pg_temp.dr_v('z1'))),
      ('serie_istorica', format('SELECT public.fn_ctc_registru_serie_istorica(gen_random_uuid(), %s, ''conducta'', ''B'', ''DRY rs'')', pg_temp.dr_v('c1')),
                         'SELECT public.fn_ctc_registru_serie_istorica(gen_random_uuid(), 999999999, ''conducta'', ''B'', ''DRY rs'')',
                         format('SELECT public.fn_ctc_registru_serie_istorica(gen_random_uuid(), %s, ''conducta'', ''#'', '''')', pg_temp.dr_v('c1'))),
      ('import_istoric', format('SELECT public.fn_ctc_registru_import_istoric(gen_random_uuid(), %s, ''p2_pvla'', NULL, NULL, ''A 8'', ''A8'')', pg_temp.dr_v('s1')),
                         'SELECT public.fn_ctc_registru_import_istoric(gen_random_uuid(), 999999999, ''p2_pvla'', NULL, NULL, ''A 8'', ''A8'')',
                         format('SELECT public.fn_ctc_registru_import_istoric(gen_random_uuid(), %s, NULL, NULL, NULL, '''', NULL)', pg_temp.dr_v('s1')))
    ) v(fn, pe_c1, inexistent, invalid) LOOP
    v_a := pg_temp.dr_cere('t_s0b ' || r.fn, 'rs', r.pe_c1, '42501');
    v_b := pg_temp.dr_cere('t_s0b ' || r.fn, 'rs', r.inexistent, '42501');
    IF v_a IS DISTINCT FROM v_b THEN RAISE EXCEPTION 't_s0b FAIL: % — oracol (proiect nepermis „%” / inexistent „%”)', r.fn, v_a, v_b; END IF;
    PERFORM pg_temp.dr_cere('t_s0b ' || r.fn || ' (parametri invalizi / cheia altui cont)', 'rs', r.invalid, '42501');
  END LOOP;
  -- c0 (fara proiect): rs nu emite
  PERFORM pg_temp.dr_cere('t_s0b emite (c0)', 'rs', format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p2_pvla'', NULL, NULL, NULL, true)', pg_temp.dr_v('c0')), '42501');
  IF pg_temp.dr_amprenta() IS DISTINCT FROM current_setting('dry.amp') THEN RAISE EXCEPTION 't_s0b FAIL: rs a scris in registrul lui c1 / c0 sau in jurnalul cheilor'; END IF;
  RAISE NOTICE 'DRY 20270130b t_s0b OK';
END $t$;

-- ── t_garda_neatinsa: garda surselor NU e in 20270130b (varianta B): corpul ei fara blocuri 20270130b, trigger-ul acelasi; legarea sursei
--    „registru” de catre ed (t_regresie) a mers ca azi ──
DO $t$
BEGIN
  IF position('20270130b' IN (SELECT p.prosrc FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_doc_sursa_garda()'))) <> 0
     OR (SELECT count(*) FROM pg_trigger tg WHERE tg.tgfoid = to_regprocedure('public.fn_ctc_doc_sursa_garda()') AND tg.tgname = 'trg_ctc_doc_sursa_garda'
           AND tg.tgrelid = 'public.ctc_documente_carte'::regclass AND tg.tgenabled::text = 'O') <> 1
     OR (SELECT count(*) FROM public.ctc_documente_carte WHERE carte_id = pg_temp.dr_v('c1') AND sursa = 'registru' AND referinta_id = pg_temp.dr_v('dS')) <> 1 THEN
    RAISE EXCEPTION 't_garda_neatinsa FAIL: garda surselor schimbata sau legarea de azi nu merge';
  END IF;
  RAISE NOTICE 'DRY 20270130b t_garda_neatinsa OK';
END $t$;

-- cele 10 cereri cu chei ale lui rv pe c1 (sabloane: %1$L = cheia); valide pe starea de acum (folosite intai „in timpul cererii”, cu ROLLBACK, apoi pentru
-- reincercare). Ordinea conteaza doar pentru t_reincercare (bifa ctc pe d1, apoi retragerea bifei rte).
DO $t$
BEGIN
  PERFORM set_config('dry.rv_tipare', jsonb_build_object(
      'emite', 'SELECT to_jsonb(x) FROM public.fn_ctc_registru_emite(%1$L::uuid, ' || pg_temp.dr_v('c1') || ', ''p2_pvla'', NULL, NULL, NULL, false) x',
      'tipareste', 'SELECT to_jsonb(x) FROM public.fn_ctc_registru_tipareste(%1$L::uuid, ' || pg_temp.dr_v('dc') || ') x',
      'versiune_noua', 'SELECT to_jsonb(x) FROM public.fn_ctc_registru_versiune_noua(%1$L::uuid, ' || pg_temp.dr_v('d2') || ', ''DRY rv'') x',
      'anuleaza', 'SELECT to_jsonb(x) FROM public.fn_ctc_registru_anuleaza(%1$L::uuid, ' || pg_temp.dr_v('d3') || ', ''DRY rv'') x',
      'bifa', 'SELECT to_jsonb(x) FROM public.fn_ctc_registru_bifa(%1$L::uuid, ' || pg_temp.dr_v('d1') || ', ''ctc'', NULL, ''DRY rv'', current_date) x',
      'bifa_retrage', 'SELECT to_jsonb(x) FROM public.fn_ctc_registru_bifa_retrage(%1$L::uuid, ' || pg_temp.dr_v('z1') || ', ''DRY rv'') x',
      'scan', 'SELECT to_jsonb(x) FROM public.fn_ctc_registru_scan(%1$L::uuid, ' || pg_temp.dr_v('d1') || ', ''registru/' || pg_temp.dr_v('c1') || '/' || pg_temp.dr_v('d1') || '/scan.pdf'') x',
      'avanseaza', 'SELECT to_jsonb(x) FROM public.fn_ctc_registru_avanseaza(%1$L::uuid, ' || pg_temp.dr_v('dA') || ', ''semnat'') x',
      'serie_istorica', 'SELECT to_jsonb(x) FROM public.fn_ctc_registru_serie_istorica(%1$L::uuid, ' || pg_temp.dr_v('c1') || ', ''conducta'', ''C'', ''DRY rv'') x',
      'import_istoric', 'SELECT to_jsonb(x) FROM public.fn_ctc_registru_import_istoric(%1$L::uuid, ' || pg_temp.dr_v('s1') || ', ''p2_pvla'', NULL, NULL, ''A 9'', ''A9'') x')::text, true);
END $t$;

-- ── t_in_timpul, partea 1 (review r6 P1, pe CLASA): acces luat DUPA verificarea de la inceput, iar cererea ar da un raspuns DIFERENTIAT dupa lock
--    (configuratia identica cu versiunea N, „deja anulat / retras”, starea documentului, index unic / CHECK al instructiunii insesi, cheia CT409).
--    Injectie (DOAR aici, intr-un SAVEPOINT intors la final): functia de acces e inlocuita cu una care raspunde ca regula reala si, la apelul N al
--    cererii (= verificarea de la inceput; 2 la retragerea unitatii: INCEPUT + PRE), sterge accesul lui rv la P1. Pentru fiecare din cele 15 functii:
--    martorul (fara injectie) = codul diferentiat asteptat; cu injectie = EXACT „42501: <mesajul generic>” (nimic despre starea cartii).
SAVEPOINT dry_dupa_lock;
CREATE OR REPLACE FUNCTION public.fn_executie_proiect_permis(p_proiect bigint, p_scriere boolean DEFAULT false) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v boolean := p_scriere IS NOT NULL AND (public.fn_executie_acces_nerestrans() OR (p_proiect IS NOT NULL AND p_proiect = ANY (public.fn_executie_acces_lista(p_scriere))));
        n integer := nullif(current_setting('dry.retrage_dupa', true), '')::integer;
BEGIN
  IF n IS NOT NULL THEN
    IF n <= 1 THEN
      PERFORM set_config('dry.retrage_dupa', '', true);
      DELETE FROM public.executie_acces_proiect WHERE profile_id = auth.uid() AND proiect_id = current_setting('dry.p1')::bigint;
    ELSE
      PERFORM set_config('dry.retrage_dupa', (n - 1)::text, true);
    END IF;
  END IF;
  RETURN v;
END $f$;
DO $t$
DECLARE r record; v text; v_k uuid;
  m_cfg constant text := 'ctc: configurația cărții cere dreptul de scriere în modulul CTC';
  m_uni constant text := 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC';
  m_pcc constant text := 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC';
  m_reg constant text := 'ctc: registrul cere dreptul de scriere în modulul CTC';
BEGIN
  -- starea pregatita de ed (in SAVEPOINT): unitatea u1b retrasa, d3 anulat, bifa z1 retrasa, un rand PCCVI doar extras
  PERFORM pg_temp.dr_cere('t_in_timpul pregatire', 'ed', format('SELECT public.fn_ctc_unitate_retrage(%s, ''DRY prep'')', pg_temp.dr_v('u1b')), 'ok');
  PERFORM pg_temp.dr_cere('t_in_timpul pregatire', 'ed', format('SELECT public.fn_ctc_registru_anuleaza(gen_random_uuid(), %s, ''DRY prep'')', pg_temp.dr_v('d3')), 'ok');
  PERFORM pg_temp.dr_cere('t_in_timpul pregatire', 'ed', format('SELECT public.fn_ctc_registru_bifa_retrage(gen_random_uuid(), %s, ''DRY prep'')', pg_temp.dr_v('z1')), 'ok');
  PERFORM pg_temp.dr_cere('t_in_timpul pregatire', 'ed', format('SELECT public.fn_ctc_pccvi_rand_salveaza(%s, ''1.9'', ''alta'', ''DRY extras'', false, NULL, ''extras'')', pg_temp.dr_v('c1')), 'ok');
  SELECT cheie INTO v_k FROM public.ctc_registru_intentii WHERE creat_de = pg_temp.dr_u('ed') ORDER BY cheie LIMIT 1;
  FOR r IN SELECT * FROM (VALUES
      ('config_noua identica', 1, '23505', '%identică cu versiunea activă 1%', m_cfg,
       format('SELECT public.fn_ctc_config_noua(%s, %s, %L::jsonb, ''DRY rv'')', pg_temp.dr_v('c1'), pg_temp.dr_profil(), pg_temp.dr_setari())),
      ('unitate_adauga volum', 1, '23514', '%volumul nu e în configurația activă%', m_uni,
       format('SELECT public.fn_ctc_unitate_adauga(%s, ''robinet'', ''DRY-RV'', ''x'', ''constructii'', ''fara_km'', NULL, NULL, NULL, NULL, NULL)', pg_temp.dr_v('c1'))),
      ('unitate_retrage deja', 2, '23514', '%deja retrasă%', m_uni,
       format('SELECT public.fn_ctc_unitate_retrage(%s, ''DRY rv'')', pg_temp.dr_v('u1b'))),
      ('pccvi_rand_salveaza CHECK', 1, '23514', '%', m_pcc,
       format('SELECT public.fn_ctc_pccvi_rand_salveaza(%s, ''9.9'', ''inventat'', ''x'', false, NULL, ''confirmat'')', pg_temp.dr_v('c1'))),
      ('pccvi_confirma extrase', 1, '23514', '%doar extrase%', m_pcc,
       format('SELECT public.fn_ctc_pccvi_confirma(%s, NULL)', pg_temp.dr_v('c1'))),
      ('emite pozitie', 1, '22023', '%nu e o piesă generată%', m_reg,
       format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p_inexistent'', NULL, NULL, NULL, false)', pg_temp.dr_v('c1'))),
      ('emite cheia altei cereri', 1, 'CT409', '%cheia de intenție a fost folosită%', m_reg,
       format('SELECT public.fn_ctc_registru_emite(%L::uuid, %s, ''p2_pvla'', NULL, NULL, NULL, false)', v_k, pg_temp.dr_v('c1'))),
      ('tipareste tiparit', 1, '23514', '%documentul e tiparit%', m_reg,
       format('SELECT public.fn_ctc_registru_tipareste(gen_random_uuid(), %s)', pg_temp.dr_v('d2'))),
      ('versiune_noua ciorna', 1, '23514', '%documentul e ciorna%', m_reg,
       format('SELECT public.fn_ctc_registru_versiune_noua(gen_random_uuid(), %s, ''DRY rv'')', pg_temp.dr_v('dc'))),
      ('anuleaza deja', 1, '23514', '%deja anulat%', m_reg,
       format('SELECT public.fn_ctc_registru_anuleaza(gen_random_uuid(), %s, ''DRY rv'')', pg_temp.dr_v('d3'))),
      ('scan semnat', 1, '23514', '%documentul e semnat%', m_reg,
       format('SELECT public.fn_ctc_registru_scan(gen_random_uuid(), %s, ''registru/%s/%s/scan.pdf'')', pg_temp.dr_v('dS'), pg_temp.dr_v('c1'), pg_temp.dr_v('dS'))),
      ('avanseaza fara scan', 1, '23514', '%cere scanul%', m_reg,
       format('SELECT public.fn_ctc_registru_avanseaza(gen_random_uuid(), %s, ''semnat'')', pg_temp.dr_v('d2'))),
      ('bifa semnat', 1, '23514', '%documentul e semnat%', m_reg,
       format('SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), %s, ''ctc'', NULL, ''DRY rv'', current_date)', pg_temp.dr_v('dS'))),
      ('bifa_retrage deja', 1, '23514', '%deja retrasă%', m_reg,
       format('SELECT public.fn_ctc_registru_bifa_retrage(gen_random_uuid(), %s, ''DRY rv'')', pg_temp.dr_v('z1'))),
      ('serie_istorica index unic', 1, '23505', '%ctc_registru_serii_cheie_uq%', m_reg,
       format('SELECT public.fn_ctc_registru_serie_istorica(gen_random_uuid(), %s, ''conducta'', ''A'', ''DRY rv'')', pg_temp.dr_v('c1'))),
      ('import_istoric pozitie', 1, '22023', '%nu e o piesă generată%', m_reg,
       format('SELECT public.fn_ctc_registru_import_istoric(gen_random_uuid(), %s, ''p_inexistent'', NULL, NULL, ''A 99'', ''A99'')', pg_temp.dr_v('s1')))
    ) x(caz, n, cod_martor, msg_martor, msg_generic, sql) LOOP
    -- martorul: fara injectie, raspunsul diferentiat (codul + textul cu starea)
    PERFORM set_config('dry.retrage_dupa', '', true);
    v := pg_temp.dr_cere('t_in_timpul dupa lock ' || r.caz || ' (martor)', 'rv', r.sql, r.cod_martor);
    IF v NOT LIKE r.cod_martor || ': ' || r.msg_martor THEN RAISE EXCEPTION 't_in_timpul FAIL: % (martor) a dat „%”', r.caz, v; END IF;
    -- accesul luat dupa verificarea de la inceput: EXACT 42501 + mesajul generic
    PERFORM set_config('dry.retrage_dupa', r.n::text, true);
    v := pg_temp.dr_rez('rv', r.sql);
    PERFORM set_config('dry.retrage_dupa', '', true);
    IF v IS DISTINCT FROM '42501: ' || r.msg_generic THEN
      RAISE EXCEPTION 't_in_timpul FAIL: % — acces luat dupa verificarea de la inceput a dat „%” (astepta „42501: %”)', r.caz, v, r.msg_generic;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.executie_acces_proiect WHERE profile_id = pg_temp.dr_u('rv') AND proiect_id = pg_temp.dr_v('p1')) THEN
      RAISE EXCEPTION 't_in_timpul FAIL: % — accesul lui rv a ramas sters (stergerea injectiei trebuia anulata odata cu cererea)', r.caz;
    END IF;
  END LOOP;
END $t$;
ROLLBACK TO SAVEPOINT dry_dupa_lock;
RELEASE SAVEPOINT dry_dupa_lock;

-- ── t_in_timpul, partea 2: acces luat IN TIMPUL cererii (injectie: accesul dispare imediat dupa revendicarea cheii, deci dupa verificarea de la inceput) ──
-- Rulat INAINTEA t_reincercare, pe stari inca valide: fara verificarea finala cererea ar reusi (fiecare refuz e anulat cu tot ce a scris, deci starea
-- ramane aceeasi pentru urmatoarea cerere).
CREATE FUNCTION public.zz_dry_20270130b_retrage() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  DELETE FROM public.executie_acces_proiect WHERE profile_id = NEW.creat_de AND proiect_id = current_setting('dry.p1')::bigint;
  RETURN NULL;
END $f$;
CREATE TRIGGER zz_dry_20270130b_retrage AFTER INSERT ON public.ctc_registru_intentii FOR EACH ROW
  WHEN (NEW.creat_de = 'f0000000-0000-4000-8000-0000000130b3'::uuid) EXECUTE FUNCTION public.zz_dry_20270130b_retrage();
DO $t$
DECLARE r record; v_amp text := pg_temp.dr_amprenta();
BEGIN
  FOR r IN SELECT k, x FROM jsonb_each_text(current_setting('dry.rv_tipare')::jsonb) e(k, x) LOOP
    PERFORM pg_temp.dr_cere('t_in_timpul ' || r.k, 'rv', format(r.x, gen_random_uuid()), '42501');
  END LOOP;
  IF pg_temp.dr_amprenta() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_in_timpul FAIL: cererile refuzate au lasat scrieri'; END IF;
  -- martorul: fara injectie, o cerere noua a aceluiasi cont trece (rv are P1)
  DROP TRIGGER zz_dry_20270130b_retrage ON public.ctc_registru_intentii;
  PERFORM pg_temp.dr_cere('t_in_timpul martor', 'rv', format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p2_pvla'', NULL, NULL, NULL, false)', pg_temp.dr_v('c1')), 'ok');
  RAISE NOTICE 'DRY 20270130b t_in_timpul OK';
END $t$;
DROP FUNCTION public.zz_dry_20270130b_retrage();

-- ── t_reincercare: acces luat INTRE cerere si reincercare (rv) ──
DO $t$
DECLARE r record; v_rez jsonb := '{}'::jsonb; v text; v_cerere text;
BEGIN
  -- cele 10 cereri cu chei, pe c1, ca rv (are P1): toate reusesc; rezultatul (randul) se tine minte
  FOR r IN SELECT * FROM unnest(ARRAY['emite', 'tipareste', 'versiune_noua', 'anuleaza', 'bifa', 'bifa_retrage', 'scan', 'avanseaza', 'serie_istorica', 'import_istoric']) WITH ORDINALITY u(fn, o) ORDER BY o LOOP
    v_cerere := format(current_setting('dry.rv_tipare')::jsonb ->> r.fn, gen_random_uuid());
    PERFORM pg_temp.dr_ca('rv');
    EXECUTE v_cerere INTO v;
    PERFORM pg_temp.dr_postgres();
    v_rez := v_rez || jsonb_build_object(r.fn, jsonb_build_object('sql', v_cerere, 'id', v::jsonb -> 'id'));
  END LOOP;
  PERFORM set_config('dry.amp_rv', pg_temp.dr_amprenta(), true);
  -- accesul la P1 luat (rv ramane restrans, la P2): aceeasi cheie = 42501, nu rezultatul vechi; nimic scris
  DELETE FROM public.executie_acces_proiect WHERE profile_id = pg_temp.dr_u('rv') AND proiect_id = pg_temp.dr_v('p1');
  FOR r IN SELECT k, x FROM jsonb_each(v_rez) e(k, x) LOOP
    PERFORM pg_temp.dr_cere('t_reincercare ' || r.k || ' (acces luat)', 'rv', r.x ->> 'sql', '42501');
  END LOOP;
  -- accesul repus: aceeasi cheie = ACELASI rezultat (refuzul nu a consumat cheia)
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES (pg_temp.dr_u('rv'), pg_temp.dr_v('p1'), 'viewer');
  FOR r IN SELECT k, x FROM jsonb_each(v_rez) e(k, x) LOOP
    PERFORM pg_temp.dr_ca('rv');
    EXECUTE r.x ->> 'sql' INTO v;
    PERFORM pg_temp.dr_postgres();
    IF v::jsonb -> 'id' IS DISTINCT FROM r.x -> 'id' THEN RAISE EXCEPTION 't_reincercare FAIL: % — dupa repunere alt rezultat (% / %)', r.k, v::jsonb -> 'id', r.x -> 'id'; END IF;
  END LOOP;
  -- dreptul CTC luat (viewer): reincercarea = 42501
  UPDATE public.user_module_access SET access_level = 'viewer' WHERE profile_id = pg_temp.dr_u('rv') AND module = 'ctc';
  FOR r IN SELECT k, x FROM jsonb_each(v_rez) e(k, x) LOOP
    PERFORM pg_temp.dr_cere('t_reincercare ' || r.k || ' (drept luat)', 'rv', r.x ->> 'sql', '42501');
  END LOOP;
  UPDATE public.user_module_access SET access_level = 'editor' WHERE profile_id = pg_temp.dr_u('rv') AND module = 'ctc';
  IF pg_temp.dr_amprenta() IS DISTINCT FROM current_setting('dry.amp_rv') THEN RAISE EXCEPTION 't_reincercare FAIL: reincercarile au scris'; END IF;
  RAISE NOTICE 'DRY 20270130b t_reincercare OK';
END $t$;


DO $t$ BEGIN RAISE NOTICE 'DRY 20270130b TOTUL OK'; END $t$;
ROLLBACK;
