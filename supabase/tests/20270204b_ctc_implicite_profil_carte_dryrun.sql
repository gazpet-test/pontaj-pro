-- DRY 20270204b_ctc_implicite_profil_carte: se ruleaza DUPA 20270204b, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_ctc_implicite_profil_local.mjs). Nimic nu ramane scris.
-- Conturi, proiecte, template-uri si profiluri SINTETICE (create aici, in tranzactie). Fara nume reale.
-- Conturile: ow = owner; fl = DOAR steagul vechi can_access_ctc (fara modulul ctc); md = DOAR modulul ctc (editor, fara steag); ed = steag + ctc editor;
--   vw = steag + ctc viewer; rs = steag + ctc editor RESTRANS in Executie la P2; ni = fara nimic CTC (executie admin).
-- Fiecare pas ruleaza ca rolul authenticated cu JWT-ul contului (ambele surse), verificat la fiecare pas: auth.uid(), current_user, rol fara BYPASSRLS.
-- Valorile asteptate vin din contract (docs/ctc/S0_SCHELET_CARTE.md §6; decizia owner-ului 04.12.2026), scrise de mana aici (L25).
--   t_drept        paritatea fn_ctc_carte_creare_drept cu politica de INSERT pe ctc_carti, pe cele 7 conturi (acelasi raspuns); ni / md / fara JWT = 42501;
--                  fl creeaza FARA profil (ca azi), CU profil = 42501 (configuratia cere modulul); vw cu profil = 42501; rs: P1 = 42501, acelasi mesaj ca un
--                  proiect inexistent (fara oracol), carte fara proiect = 42501 (restrans); scrierea directa in tabelele noi = 42501; anon fara SELECT / EXECUTE
--   t_creare       ed pe P1 cu profilul transgaz v1: cartea (tronsoane curatate, created_by = ed), configuratia v1 = implicitele (numerotarea S0-1 / S0-2,
--                  10 setari necunoscute, {conducta}, motivul „implicitele profilului transgaz v1”, creat_de = ed), regulile PVLA v1 = implicitele S4a
--                  (creat_de = ed, proiectul P1), vederea scheletului; retry = ACELASI rezultat, o singura carte; aceeasi cheie + alta cerere = CT409;
--                  a doua carte pe P1 = 23505; fara profil = carte fara configuratie (configuratie_lipsa = fara_profil); profil fara implicite = carte fara
--                  configuratie (profil_fara_implicite); profil cu implicite de configuratie dar fara reguli = configuratie fara reguli (profil_fara_implicite);
--                  carte fara proiect cu profil = configuratie, fara reguli (carte_fara_proiect); refuzurile 22023 (denumire, template, proiect, contract,
--                  tronsoane, profil, cheie) nu scriu nimic
--   t_citire       cheile proprii doar ale contului (ed vede ale lui; vw / ni nu vad ale lui ed); implicitele se vad cu modulul (ni / fl: 0 randuri)
--   t_reincercare  cerere reusita → accesul la proiect retras → aceeasi cerere (aceeasi cheie) = 42501, nu rezultatul vechi; redat → acelasi rezultat
--   t_in_timpul    (clasa 20270130b r6 / 20270131a r10) accesul retras DUPA verificarea de la inceput: cheia altei cereri (CT409), raspunsul diferentiat
--                  de dupa cheie (23505: proiectul are deja carte), cererea care ar reusi (FINAL) = EXACT 42501 cu mesajul generic, nimic scris (nici cheia)
-- NUMARATORILE sunt limitate la obiectele sintetice ale dry-run-ului. FIXTURI: coloanele si constrangerile PRODUCTIEI cunoscute (profiles.role explicit,
--   app_modules, cod_intern UNIQUE). Daca pe clona apare alta constrangere, se completeaza DOAR blocul FIXTURI.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $fix$
DECLARE u uuid; m text; n text; f boolean; v_x bigint; v_pv bigint;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'DRY 20270204b PRECONDITIE: se ruleaza ca postgres (acum %)', current_user; END IF;
  IF nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL OR nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'DRY 20270204b PRECONDITIE: sesiune proaspata (fara JWT setat inainte)';
  END IF;
  IF to_regprocedure('public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[])') IS NULL OR to_regclass('public.ctc_config_implicite') IS NULL THEN
    RAISE EXCEPTION 't_drept FAIL: migrarea 20270204b nu e aplicata (RPC-ul / tabelele lipsesc)';
  END IF;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true), ('executie', NULL, 'Executie', true, true)
    ON CONFLICT (key) DO NOTHING;
  -- conturile: (uuid, modulul / NULL, nivelul, steagul can_access_ctc)
  FOR u, m, n, f IN SELECT * FROM (VALUES ('f0000000-0000-4000-8000-0000000204b1'::uuid, NULL::text, NULL::text, false),   -- ow (owner, fara steag, fara modul)
                                          ('f0000000-0000-4000-8000-0000000204b2'::uuid, NULL, NULL, true),                 -- fl
                                          ('f0000000-0000-4000-8000-0000000204b3'::uuid, 'ctc', 'editor', false),           -- md
                                          ('f0000000-0000-4000-8000-0000000204b4'::uuid, 'ctc', 'editor', true),            -- ed
                                          ('f0000000-0000-4000-8000-0000000204b5'::uuid, 'ctc', 'viewer', true),            -- vw
                                          ('f0000000-0000-4000-8000-0000000204b6'::uuid, 'ctc', 'editor', true),            -- rs
                                          ('f0000000-0000-4000-8000-0000000204b7'::uuid, 'executie', 'admin', false)) v LOOP -- ni
    INSERT INTO auth.users (id) VALUES (u) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.profiles (id, is_owner, role, can_access_ctc) VALUES (u, u = 'f0000000-0000-4000-8000-0000000204b1', 'teren', f) ON CONFLICT (id) DO NOTHING;
    IF m IS NOT NULL THEN INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES (u, m, n); END IF;
  END LOOP;
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMPL-P1', 'DRY IMPL PROIECT UNU') RETURNING id INTO v_x; PERFORM set_config('dry.p1', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMPL-P2', 'DRY IMPL PROIECT DOI') RETURNING id INTO v_x; PERFORM set_config('dry.p2', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMPL-P3', 'DRY IMPL PROIECT TREI') RETURNING id INTO v_x; PERFORM set_config('dry.p3', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMPL-P4', 'DRY IMPL PROIECT PATRU') RETURNING id INTO v_x; PERFORM set_config('dry.p4', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMPL-P5', 'DRY IMPL PROIECT CINCI') RETURNING id INTO v_x; PERFORM set_config('dry.p5', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMPL-P6', 'DRY IMPL PROIECT SASE') RETURNING id INTO v_x; PERFORM set_config('dry.p6', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMPL-P7', 'DRY IMPL PROIECT SAPTE') RETURNING id INTO v_x; PERFORM set_config('dry.p7', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMPL-P8', 'DRY IMPL PROIECT OPT') RETURNING id INTO v_x; PERFORM set_config('dry.p8', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMPL-P9', 'DRY IMPL PROIECT NOUA') RETURNING id INTO v_x; PERFORM set_config('dry.p9', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMPL-P10', 'DRY IMPL PROIECT ZECE') RETURNING id INTO v_x; PERFORM set_config('dry.p10', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMPL-P11', 'DRY IMPL PROIECT UNSPREZECE') RETURNING id INTO v_x; PERFORM set_config('dry.p11', v_x::text, true);
  -- rs: restrans in Executie la P2 (vede P2, nu P1)
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('f0000000-0000-4000-8000-0000000204b6', current_setting('dry.p2')::bigint, 'editor');
  INSERT INTO public.ctc_templates (beneficiar_nume, denumire, activ) VALUES ('DRY IMPL BENEFICIAR', 'DRY IMPL template activ', true) RETURNING id INTO v_x; PERFORM set_config('dry.t1', v_x::text, true);
  INSERT INTO public.ctc_templates (beneficiar_nume, denumire, activ) VALUES ('DRY IMPL BENEFICIAR', 'DRY IMPL template inactiv', false) RETURNING id INTO v_x; PERFORM set_config('dry.t2', v_x::text, true);
  -- profilul transgaz v1 (seed-ul migrarii) + doua profiluri sintetice: dryx (fara nicio implicita), dryy (implicite de configuratie, fara reguli PVLA)
  SELECT v.id INTO v_pv FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1 AND v.stare = 'activa';
  IF v_pv IS NULL THEN RAISE EXCEPTION 't_drept FAIL: profilul transgaz v1 activ lipseste'; END IF;
  PERFORM set_config('dry.pv', v_pv::text, true);
  INSERT INTO public.ctc_profiluri (cod, denumire) VALUES ('dryx', 'DRY profil fara implicite') RETURNING id INTO v_x;
  INSERT INTO public.ctc_profil_versiuni (profil_id, versiune, stare, sursa) VALUES (v_x, 1, 'activa', 'dry-run 20270204b') RETURNING id INTO v_pv; PERFORM set_config('dry.pvx', v_pv::text, true);
  INSERT INTO public.ctc_profiluri (cod, denumire) VALUES ('dryy', 'DRY profil cu implicite de configuratie') RETURNING id INTO v_x;
  INSERT INTO public.ctc_profil_versiuni (profil_id, versiune, stare, sursa) VALUES (v_x, 1, 'activa', 'dry-run 20270204b') RETURNING id INTO v_pv; PERFORM set_config('dry.pvy', v_pv::text, true);
  INSERT INTO public.ctc_config_implicite (profil_versiune_id, numerotare, plansa_pvla, forma_tabel_sudura, locul_probelor, cuplari_dupa_proba_finala, inchidere_dupa_proba_finala,
                                           locul_etalonarilor, isc_pe_fd, informare_autoritati, pachet_proba, pachet_lansare, volume, sursa)
  SELECT v_pv, i.numerotare, 'plansa_unitatii', i.forma_tabel_sudura, 'grupate', i.cuplari_dupa_proba_finala, i.inchidere_dupa_proba_finala, i.locul_etalonarilor, i.isc_pe_fd,
         i.informare_autoritati, i.pachet_proba, i.pachet_lansare, ARRAY['conducta', 'constructii']::text[], 'dry-run 20270204b'
    FROM public.ctc_config_implicite i WHERE i.profil_versiune_id = current_setting('dry.pv')::bigint;
  RAISE NOTICE 'DRY 20270204b fixturi ok: P1 %, P2 %, transgaz v1 = %', current_setting('dry.p1'), current_setting('dry.p2'), current_setting('dry.pv');
END $fix$;

CREATE FUNCTION pg_temp.pv_v(k text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT current_setting('dry.' || k)::bigint $f$;
CREATE FUNCTION pg_temp.pv_u(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE k WHEN 'ow' THEN 'f0000000-0000-4000-8000-0000000204b1' WHEN 'fl' THEN 'f0000000-0000-4000-8000-0000000204b2'
                WHEN 'md' THEN 'f0000000-0000-4000-8000-0000000204b3' WHEN 'ed' THEN 'f0000000-0000-4000-8000-0000000204b4'
                WHEN 'vw' THEN 'f0000000-0000-4000-8000-0000000204b5' WHEN 'rs' THEN 'f0000000-0000-4000-8000-0000000204b6'
                WHEN 'ni' THEN 'f0000000-0000-4000-8000-0000000204b7' END::uuid $f$;
CREATE FUNCTION pg_temp.pv_ca(k text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF k = 'fara_jwt' THEN
    PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claims', '', true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    IF current_user <> 'authenticated' OR auth.uid() IS NOT NULL THEN RAISE EXCEPTION 'pv_ca: fara JWT gresit'; END IF;
    RETURN;
  END IF;
  PERFORM set_config('request.jwt.claim.sub', pg_temp.pv_u(k)::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.pv_u(k)::text, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF current_user <> 'authenticated' OR auth.uid() IS DISTINCT FROM pg_temp.pv_u(k) OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'pv_ca: identitate gresita (rol %, uid %)', current_user, auth.uid();
  END IF;
END $f$;
CREATE FUNCTION pg_temp.pv_postgres() RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'pv_postgres: rol %', current_user; END IF;
END $f$;
-- asteapta un cod SQLSTATE la un apel facut ca contul k; true daca a venit exact acel cod
CREATE FUNCTION pg_temp.pv_refuza(k text, sql text, cod text) RETURNS boolean LANGUAGE plpgsql AS $f$
DECLARE v_cod text; v_msg text;
BEGIN
  BEGIN
    PERFORM pg_temp.pv_ca(k);
    EXECUTE sql;
    PERFORM pg_temp.pv_postgres();
    RAISE EXCEPTION 'pv_refuza: % a TRECUT (astepta %) la: %', k, cod, left(sql, 200) USING ERRCODE = 'P0099';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_cod = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    PERFORM pg_temp.pv_postgres();
    IF v_cod <> cod THEN RAISE EXCEPTION 'pv_refuza: % a dat % (astepta %) la: % — %', k, v_cod, cod, left(sql, 160), left(v_msg, 160); END IF;
    RETURN true;
  END;
END $f$;
-- mesajul unui refuz (pentru „acelasi refuz, fara oracol”)
CREATE FUNCTION pg_temp.pv_mesaj(k text, sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v_cod text; v_msg text;
BEGIN
  BEGIN
    PERFORM pg_temp.pv_ca(k);
    EXECUTE sql;
    PERFORM pg_temp.pv_postgres();
    RETURN 'ok';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_cod = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    PERFORM pg_temp.pv_postgres();
    RETURN v_cod || ': ' || v_msg;
  END;
END $f$;
-- un apel ca contul k, cu primul rand intors ca jsonb (eroarea trece mai departe, cu identitatea refacuta)
CREATE FUNCTION pg_temp.pv_j(k text, sql text) RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE v jsonb;
BEGIN
  PERFORM pg_temp.pv_ca(k);
  EXECUTE 'SELECT to_jsonb(x) FROM (' || sql || ') x LIMIT 1' INTO v;
  PERFORM pg_temp.pv_postgres();
  RETURN v;
END $f$;
-- apelul RPC-ului de creare: <cheie> <profil_versiune sau NULL> <proiect sau NULL> <template> <denumire> <tronsoane ca literal SQL de text[]>
CREATE FUNCTION pg_temp.pv_creeaza(k text, pv text, pr text, t text, den text, tr text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT format('SELECT public.fn_ctc_carte_creeaza(%L::uuid, %s, %s, NULL, %s, %L, %L, %L, DATE ''2026-01-15'', %L, %L, %s) AS r',
                k, pv, pr, t, den, 'DRY beneficiar', 'C-1/2026', 'Localitatea', 'Judetul', tr)
$f$;
-- paritatea dreptului de creare cu politica de INSERT (20260930h): INSERT direct intr-un bloc care se anuleaza (P0001 = a trecut, 42501 = refuzat)
CREATE FUNCTION pg_temp.pv_insert_direct(k text) RETURNS boolean LANGUAGE plpgsql AS $f$
DECLARE v_cod text;
BEGIN
  BEGIN
    PERFORM pg_temp.pv_ca(k);
    INSERT INTO public.ctc_carti (denumire_obiectiv) VALUES ('DRY paritate ' || k);
    RAISE EXCEPTION 'A_TRECUT' USING ERRCODE = 'P0001';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_cod = RETURNED_SQLSTATE;
    PERFORM pg_temp.pv_postgres();
    IF v_cod = 'P0001' THEN RETURN true; END IF;
    IF v_cod = '42501' THEN RETURN false; END IF;
    RAISE EXCEPTION 'pv_insert_direct: % a dat %', k, v_cod;
  END;
END $f$;
-- amprenta datelor atinse de RPC (carti, configuratii, reguli, chei): „nimic scris” = aceeasi amprenta
CREATE FUNCTION pg_temp.pv_amp() RETURNS text LANGUAGE sql AS $f$
  SELECT concat_ws('|',
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_carti x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_carte_configuratii x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_pvla_reguli x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.cheie), '')) FROM public.ctc_carte_intentii x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.cheie), '')) FROM public.ctc_pvla_intentii x))
$f$;

-- ─── t_drept ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE k text; v jsonb; m1 text; m2 text; v_amp text; v_dr boolean; v_ins boolean;
  m_gen constant text := '42501: ctc: crearea unei cărți tehnice cere accesul la modulul CTC (cărțile tehnice) și la proiectul ei';
BEGIN
  v_amp := pg_temp.pv_amp();
  -- paritatea dreptului cu politica, pe cele 7 conturi + fara JWT; valorile asteptate scrise de mana: ow / fl / ed / vw / rs = da; md / ni / fara JWT = nu
  FOREACH k IN ARRAY ARRAY['ow', 'fl', 'md', 'ed', 'vw', 'rs', 'ni', 'fara_jwt'] LOOP
    v_dr := (pg_temp.pv_j(k, 'SELECT public.fn_ctc_carte_creare_drept() AS d') ->> 'd')::boolean;
    v_ins := pg_temp.pv_insert_direct(k);
    IF v_dr IS DISTINCT FROM v_ins OR v_dr IS DISTINCT FROM (k IN ('ow', 'fl', 'ed', 'vw', 'rs')) THEN
      RAISE EXCEPTION 't_drept FAIL: paritatea dreptului de creare (%): functia %, INSERT direct %', k, v_dr, v_ins;
    END IF;
  END LOOP;
  -- fara drept de creare (ni, md, fara JWT) = 42501 generic
  FOREACH k IN ARRAY ARRAY['ni', 'md', 'fara_jwt'] LOOP
    IF pg_temp.pv_mesaj(k, pg_temp.pv_creeaza(gen_random_uuid()::text, 'NULL', pg_temp.pv_v('p1')::text, pg_temp.pv_v('t1')::text, 'DRY x', 'NULL')) IS DISTINCT FROM m_gen THEN
      RAISE EXCEPTION 't_drept FAIL: % nu primeste refuzul generic', k;
    END IF;
  END LOOP;
  -- fl (doar steagul): CU profil = 42501 (configuratia cere modulul), INAINTEA oricarei validari (denumirea goala nu da 22023: fara oracol pe drept); vw (viewer): cu profil = 42501
  IF pg_temp.pv_mesaj('fl', pg_temp.pv_creeaza(gen_random_uuid()::text, pg_temp.pv_v('pv')::text, pg_temp.pv_v('p4')::text, pg_temp.pv_v('t1')::text, 'DRY fl', 'NULL')) IS DISTINCT FROM m_gen
     OR pg_temp.pv_mesaj('fl', pg_temp.pv_creeaza(gen_random_uuid()::text, pg_temp.pv_v('pv')::text, pg_temp.pv_v('p4')::text, pg_temp.pv_v('t1')::text, '   ', 'NULL')) IS DISTINCT FROM m_gen
     OR pg_temp.pv_mesaj('vw', pg_temp.pv_creeaza(gen_random_uuid()::text, pg_temp.pv_v('pv')::text, pg_temp.pv_v('p4')::text, pg_temp.pv_v('t1')::text, 'DRY vw', 'NULL')) IS DISTINCT FROM m_gen THEN
    RAISE EXCEPTION 't_drept FAIL: fl / vw cu profil nu primesc 42501 (generic, inaintea validarilor)';
  END IF;
  -- rs: P1 (nepermis) = acelasi mesaj ca un proiect inexistent; carte fara proiect = 42501 (cont restrans)
  m1 := pg_temp.pv_mesaj('rs', pg_temp.pv_creeaza(gen_random_uuid()::text, 'NULL', pg_temp.pv_v('p1')::text, pg_temp.pv_v('t1')::text, 'DRY rs', 'NULL'));
  m2 := pg_temp.pv_mesaj('rs', pg_temp.pv_creeaza(gen_random_uuid()::text, 'NULL', '-1', pg_temp.pv_v('t1')::text, 'DRY rs', 'NULL'));
  IF m1 IS DISTINCT FROM m2 OR m1 IS DISTINCT FROM m_gen THEN RAISE EXCEPTION 't_drept FAIL: oracol rs (% / %)', m1, m2; END IF;
  IF pg_temp.pv_mesaj('rs', pg_temp.pv_creeaza(gen_random_uuid()::text, 'NULL', 'NULL', pg_temp.pv_v('t1')::text, 'DRY rs', 'NULL')) IS DISTINCT FROM m_gen THEN
    RAISE EXCEPTION 't_drept FAIL: rs fara proiect nu primeste 42501';
  END IF;
  IF pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_drept FAIL: refuzurile au scris ceva'; END IF;
  -- scrierea directa in tabelele noi (fara INSERT / UPDATE / DELETE pentru clienti)
  PERFORM pg_temp.pv_refuza('ed', format('INSERT INTO public.ctc_carte_intentii (cheie, operatie, amprenta, creat_de) VALUES (gen_random_uuid(), %L, %L, %L)', 'carte_creeaza', repeat('a', 32), pg_temp.pv_u('ed')), '42501');
  PERFORM pg_temp.pv_refuza('ow', 'UPDATE public.ctc_config_implicite SET locul_probelor = locul_probelor', '42501');
  PERFORM pg_temp.pv_refuza('ow', 'DELETE FROM public.ctc_config_implicite', '42501');
  -- proprietarul (postgres, cu JWT) nu poate modifica / sterge implicitele (trigger-ele de refuz), nici sterge chei
  PERFORM set_config('request.jwt.claim.sub', pg_temp.pv_u('ow')::text, true);
  BEGIN
    UPDATE public.ctc_config_implicite SET locul_probelor = 'grupate' WHERE profil_versiune_id = pg_temp.pv_v('pv');
    RAISE EXCEPTION 't_drept FAIL: UPDATE pe implicite a trecut' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  BEGIN
    DELETE FROM public.ctc_config_implicite WHERE profil_versiune_id = pg_temp.pv_v('pv');
    RAISE EXCEPTION 't_drept FAIL: DELETE pe implicite a trecut' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  -- anon: fara SELECT pe tabelele noi, fara EXECUTE pe RPC; service_role: fara SELECT
  IF has_table_privilege('anon', 'public.ctc_config_implicite', 'SELECT') OR has_table_privilege('anon', 'public.ctc_carte_intentii', 'SELECT')
     OR has_table_privilege('service_role', 'public.ctc_config_implicite', 'SELECT') OR has_table_privilege('service_role', 'public.ctc_carte_intentii', 'SELECT')
     OR has_function_privilege('anon', 'public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[])', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_ctc_carte_intentie(uuid, text, text)', 'EXECUTE')
     OR has_table_privilege('authenticated', 'public.ctc_config_implicite', 'INSERT') OR has_table_privilege('authenticated', 'public.ctc_carte_intentii', 'UPDATE') THEN
    RAISE EXCEPTION 't_drept FAIL: drepturi pe tabelele / functiile noi pentru anon / service_role / clienti';
  END IF;
  RAISE NOTICE 'DRY 20270204b t_drept OK';
END $t$;

-- ─── t_creare ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v jsonb; v2 jsonb; k uuid := 'd0000000-0000-4000-8000-000000020401'; sql text; c bigint; v_amp text; kk uuid;
  tr constant text := 'ARRAY['' T1 '', ''Mal drept'']::text[]';
BEGIN
  -- ed pe P1 cu profilul transgaz v1
  sql := pg_temp.pv_creeaza(k::text, pg_temp.pv_v('pv')::text, pg_temp.pv_v('p1')::text, pg_temp.pv_v('t1')::text, '  DRY cartea unu  ', tr);
  v := pg_temp.pv_j('ed', sql) -> 'r';
  c := (v ->> 'carte_id')::bigint;
  IF c IS NULL OR v -> 'carte' ->> 'denumire_obiectiv' IS DISTINCT FROM 'DRY cartea unu' OR (v -> 'carte' ->> 'created_by')::uuid IS DISTINCT FROM pg_temp.pv_u('ed')
     OR v -> 'carte' -> 'tronsoane' IS DISTINCT FROM '["T1", "Mal drept"]'::jsonb OR v -> 'carte' ->> 'status' IS DISTINCT FROM 'in_lucru' OR (v -> 'carte' ->> 'proiect_id')::bigint IS DISTINCT FROM pg_temp.pv_v('p1')
     OR v ->> 'motiv' IS DISTINCT FROM 'implicitele profilului transgaz v1' OR v -> 'profil' ->> 'cod' IS DISTINCT FROM 'transgaz' OR (v -> 'profil' ->> 'versiune')::int IS DISTINCT FROM 1
     OR (v ->> 'configuratie_versiune')::int IS DISTINCT FROM 1 OR (v ->> 'reguli_versiune')::int IS DISTINCT FROM 1 OR v ->> 'configuratie_lipsa' IS NOT NULL OR v ->> 'reguli_lipsa' IS NOT NULL THEN
    RAISE EXCEPTION 't_creare FAIL: rezultatul crearii %', v;
  END IF;
  -- configuratia v1 = implicitele (numerotarea S0-1 / S0-2, 10 setari necunoscute, {conducta}), motivul, autorul = ed
  SELECT to_jsonb(x) INTO v2 FROM public.ctc_carte_configuratii x WHERE x.id = (v ->> 'configuratie_id')::bigint;
  IF v2 IS NULL OR (v2 ->> 'carte_id')::bigint IS DISTINCT FROM c OR v2 ->> 'stare' IS DISTINCT FROM 'activa' OR (v2 ->> 'versiune')::int IS DISTINCT FROM 1 OR (v2 ->> 'profil_versiune_id')::bigint IS DISTINCT FROM pg_temp.pv_v('pv')
     OR v2 ->> 'motiv' IS DISTINCT FROM 'implicitele profilului transgaz v1' OR (v2 ->> 'creat_de')::uuid IS DISTINCT FROM pg_temp.pv_u('ed')
     OR v2 -> 'numerotare' <> '{"pvv": "fara_numar", "pvla": "serie_comuna_proiect_volum", "pvrc": "serie_comuna_proiect_volum", "decizie": "dezactivat", "fd_proba": "registrul_constructorului", "pv_proba": "serie_comuna_proiect_volum", "buletin_vt": "numerotare_proprie", "tabel_sudura": "numerotare_proprie"}'::jsonb
     OR v2 -> 'volume' <> '["conducta"]'::jsonb
     OR (SELECT count(*) FROM jsonb_each_text(v2) e WHERE e.key IN ('plansa_pvla', 'forma_tabel_sudura', 'locul_probelor', 'cuplari_dupa_proba_finala', 'inchidere_dupa_proba_finala',
                                                                    'locul_etalonarilor', 'isc_pe_fd', 'informare_autoritati', 'pachet_proba', 'pachet_lansare') AND e.value = 'necunoscut') <> 10 THEN
    RAISE EXCEPTION 't_creare FAIL: configuratia v1 %', v2;
  END IF;
  -- regulile PVLA v1 = implicitele S4a (deciziile owner-ului din 03.12.2026), autorul = ed, proiectul P1
  SELECT to_jsonb(x) INTO v2 FROM public.ctc_pvla_reguli x WHERE x.id = (v ->> 'reguli_id')::bigint;
  IF v2 IS NULL OR (v2 ->> 'carte_id')::bigint IS DISTINCT FROM c OR (v2 ->> 'proiect_id')::bigint IS DISTINCT FROM pg_temp.pv_v('p1') OR v2 ->> 'stare' IS DISTINCT FROM 'activa' OR (v2 ->> 'versiune')::int IS DISTINCT FROM 1
     OR v2 ->> 'montaj_echivalat_lansare' IS DISTINCT FROM 'permis_pana_la' OR v2 ->> 'montaj_echivalat_pana_la' IS DISTINCT FROM '2026-01-31' OR v2 ->> 'pat_cerut' IS DISTINCT FROM 'F_si_L' OR v2 ->> 'restante_ciorne' IS DISTINCT FROM 'erp'
     OR v2 ->> 'toleranta_lungime_pct' IS NOT NULL OR v2 ->> 'anunt_10_zile' IS DISTINCT FROM 'verificat' OR v2 ->> 'serie_pvla' IS DISTINCT FROM 'continua_serie_istorica'
     OR v2 ->> 'motiv' IS DISTINCT FROM 'implicitele profilului transgaz v1' OR (v2 ->> 'creat_de')::uuid IS DISTINCT FROM pg_temp.pv_u('ed') THEN
    RAISE EXCEPTION 't_creare FAIL: regulile v1 %', v2;
  END IF;
  -- vederea scheletului (ed): configuratie v1, profilul transgaz v1, 18 setari necunoscute (10 setari + 8 tipuri de document? nu: numerotarea e decisa → 10)
  v2 := pg_temp.pv_j('ed', format('SELECT configuratie_versiune, profil_cod, profil_versiune, setari_necunoscute FROM public.v_ctc_carte_schelet WHERE carte_id = %s', c));
  IF v2 IS DISTINCT FROM '{"profil_cod": "transgaz", "profil_versiune": 1, "configuratie_versiune": 1, "setari_necunoscute": 10}'::jsonb THEN
    RAISE EXCEPTION 't_creare FAIL: vederea scheletului %', v2;
  END IF;
  -- jurnalul cheilor: cheia principala cu rezultatul; cheia derivata a regulilor in jurnalul S4a
  IF (SELECT (rezultat ->> 'carte_id')::bigint FROM public.ctc_carte_intentii WHERE cheie = k) <> c
     OR (SELECT count(*) FROM public.ctc_pvla_intentii WHERE cheie = md5(k::text || ':reguli')::uuid AND operatie = 'reguli_noua') <> 1 THEN
    RAISE EXCEPTION 't_creare FAIL: jurnalul cheilor';
  END IF;
  -- retry: aceeasi cheie, aceeasi cerere (alb diferit) = ACELASI rezultat, o singura carte
  v_amp := pg_temp.pv_amp();
  v2 := pg_temp.pv_j('ed', pg_temp.pv_creeaza(k::text, pg_temp.pv_v('pv')::text, pg_temp.pv_v('p1')::text, pg_temp.pv_v('t1')::text, 'DRY cartea unu', 'ARRAY[''T1'', '' Mal drept'']::text[]')) -> 'r';
  IF v2 IS DISTINCT FROM v OR pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_creare FAIL: retry = alt rezultat sau a scris'; END IF;
  -- aceeasi cheie, alta cerere = CT409; alt cont, aceeasi cheie = CT409
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_creeaza(k::text, pg_temp.pv_v('pv')::text, pg_temp.pv_v('p1')::text, pg_temp.pv_v('t1')::text, 'DRY alta denumire', tr), 'CT409');
  PERFORM pg_temp.pv_refuza('ow', pg_temp.pv_creeaza(k::text, pg_temp.pv_v('pv')::text, pg_temp.pv_v('p1')::text, pg_temp.pv_v('t1')::text, 'DRY cartea unu', tr), 'CT409');
  -- a doua carte pe P1 = 23505 (o singura carte pe proiect), nimic scris (nici cheia)
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, 'NULL', pg_temp.pv_v('p1')::text, pg_temp.pv_v('t1')::text, 'DRY dubla', 'NULL'), '23505');
  IF pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_creare FAIL: refuzurile au scris ceva'; END IF;
  -- fara profil = carte fara configuratie (ca azi); lipsa regulilor explicata la fel (L18: niciodata NULL fara configuratie / reguli)
  v2 := pg_temp.pv_j('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, 'NULL', pg_temp.pv_v('p4')::text, pg_temp.pv_v('t1')::text, 'DRY fara profil', 'NULL')) -> 'r';
  -- comparatiile pe motivele lipsei cu IS DISTINCT FROM: un motiv NULL (neexplicat) trebuie sa PICE, nu sa treaca vacuu (L18)
  IF v2 ->> 'configuratie_lipsa' IS DISTINCT FROM 'fara_profil' OR v2 ->> 'reguli_lipsa' IS DISTINCT FROM 'fara_profil' OR v2 ->> 'configuratie_id' IS NOT NULL OR v2 ->> 'reguli_id' IS NOT NULL OR v2 ->> 'profil' IS NOT NULL
     OR (SELECT count(*) FROM public.ctc_carte_configuratii WHERE carte_id = (v2 ->> 'carte_id')::bigint) <> 0 THEN
    RAISE EXCEPTION 't_creare FAIL: fara profil %', v2;
  END IF;
  -- profil fara nicio implicita (dryx) = carte fara configuratie si fara reguli, nu eroare; ambele lipsuri explicate
  v2 := pg_temp.pv_j('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, pg_temp.pv_v('pvx')::text, pg_temp.pv_v('p5')::text, pg_temp.pv_v('t1')::text, 'DRY profil fara implicite', 'NULL')) -> 'r';
  IF v2 ->> 'configuratie_lipsa' IS DISTINCT FROM 'profil_fara_implicite' OR v2 ->> 'reguli_lipsa' IS DISTINCT FROM 'profil_fara_implicite' OR v2 ->> 'configuratie_id' IS NOT NULL OR v2 ->> 'reguli_id' IS NOT NULL
     OR v2 -> 'profil' ->> 'cod' IS DISTINCT FROM 'dryx' OR v2 ->> 'motiv' IS DISTINCT FROM 'implicitele profilului dryx v1'
     OR (SELECT count(*) FROM public.ctc_carte_configuratii WHERE carte_id = (v2 ->> 'carte_id')::bigint) <> 0 THEN
    RAISE EXCEPTION 't_creare FAIL: profil fara implicite %', v2;
  END IF;
  -- profil cu implicite de configuratie, fara reguli PVLA (dryy) = configuratie v1 (valorile lui), fara reguli
  v2 := pg_temp.pv_j('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, pg_temp.pv_v('pvy')::text, pg_temp.pv_v('p6')::text, pg_temp.pv_v('t1')::text, 'DRY profil dryy', 'NULL')) -> 'r';
  IF (v2 ->> 'configuratie_versiune')::int IS DISTINCT FROM 1 OR v2 ->> 'reguli_lipsa' IS DISTINCT FROM 'profil_fara_implicite' OR v2 ->> 'reguli_id' IS NOT NULL OR v2 ->> 'configuratie_lipsa' IS NOT NULL
     OR (SELECT locul_probelor || '|' || array_to_string(volume, ',') FROM public.ctc_carte_configuratii WHERE id = (v2 ->> 'configuratie_id')::bigint) IS DISTINCT FROM 'grupate|conducta,constructii'
     OR (SELECT count(*) FROM public.ctc_pvla_reguli WHERE carte_id = (v2 ->> 'carte_id')::bigint) <> 0 THEN
    RAISE EXCEPTION 't_creare FAIL: profil dryy %', v2;
  END IF;
  -- carte fara proiect, cu profilul transgaz (ed, nerestrans) = NICI configuratie, nici reguli (o configuratie ar ingheta proiect_id = NULL prin
  -- trg_ctc_carti_proiect_inghetat si cartea n-ar mai primi niciodata un proiect); profilul cerut e in raspuns; proiectul se poate lega ulterior
  v2 := pg_temp.pv_j('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, pg_temp.pv_v('pv')::text, 'NULL', pg_temp.pv_v('t1')::text, 'DRY fara proiect', 'NULL')) -> 'r';
  IF v2 ->> 'configuratie_lipsa' IS DISTINCT FROM 'carte_fara_proiect' OR v2 ->> 'reguli_lipsa' IS DISTINCT FROM 'carte_fara_proiect' OR v2 ->> 'configuratie_id' IS NOT NULL OR v2 ->> 'reguli_id' IS NOT NULL
     OR v2 -> 'profil' ->> 'cod' IS DISTINCT FROM 'transgaz' OR v2 ->> 'motiv' IS NOT NULL OR v2 -> 'carte' ->> 'proiect_id' IS NOT NULL
     OR (SELECT count(*) FROM public.ctc_carte_configuratii WHERE carte_id = (v2 ->> 'carte_id')::bigint) <> 0 THEN
    RAISE EXCEPTION 't_creare FAIL: carte fara proiect %', v2;
  END IF;
  -- ... si proiectul i se poate lega apoi (proprietarul, cu JWT): trigger-ul de inghetare nu se declanseaza fara schelet
  PERFORM set_config('request.jwt.claim.sub', pg_temp.pv_u('ed')::text, true);
  UPDATE public.ctc_carti SET proiect_id = pg_temp.pv_v('p9') WHERE id = (v2 ->> 'carte_id')::bigint;
  UPDATE public.ctc_carti SET proiect_id = NULL WHERE id = (v2 ->> 'carte_id')::bigint;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  -- refuzurile 22023 (nimic scris): denumire goala, template inactiv / lipsa, proiect inexistent (ed nerestrans), contract inexistent, tronsoane cu dubluri /
  -- goale / peste 200, profil inexistent, cheie lipsa; beneficiar prea lung
  v_amp := pg_temp.pv_amp();
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, 'NULL', pg_temp.pv_v('p7')::text, pg_temp.pv_v('t1')::text, '   ', 'NULL'), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, 'NULL', pg_temp.pv_v('p7')::text, pg_temp.pv_v('t2')::text, 'DRY x', 'NULL'), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, 'NULL', pg_temp.pv_v('p7')::text, 'NULL', 'DRY x', 'NULL'), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, 'NULL', '-1', pg_temp.pv_v('t1')::text, 'DRY x', 'NULL'), '22023');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_carte_creeaza(gen_random_uuid(), NULL, %s, -1, %s, %L, NULL, NULL, NULL, NULL, NULL, NULL)', pg_temp.pv_v('p7'), pg_temp.pv_v('t1'), 'DRY x'), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, 'NULL', pg_temp.pv_v('p7')::text, pg_temp.pv_v('t1')::text, 'DRY x', 'ARRAY[''T1'', ''T1 '']::text[]'), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, 'NULL', pg_temp.pv_v('p7')::text, pg_temp.pv_v('t1')::text, 'DRY x', 'ARRAY[''T1'', ''  '']::text[]'), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, 'NULL', pg_temp.pv_v('p7')::text, pg_temp.pv_v('t1')::text, 'DRY x', '(SELECT array_agg(''T'' || g) FROM generate_series(1, 201) g)'), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, '-1', pg_temp.pv_v('p7')::text, pg_temp.pv_v('t1')::text, 'DRY x', 'NULL'), '22023');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_carte_creeaza(NULL, NULL, %s, NULL, %s, %L, NULL, NULL, NULL, NULL, NULL, NULL)', pg_temp.pv_v('p7'), pg_temp.pv_v('t1'), 'DRY x'), '22023');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_carte_creeaza(gen_random_uuid(), NULL, %s, NULL, %s, %L, %L, NULL, NULL, NULL, NULL, NULL)', pg_temp.pv_v('p7'), pg_temp.pv_v('t1'), 'DRY x', repeat('b', 201)), '22023');
  IF pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_creare FAIL: refuzurile 22023 au scris ceva'; END IF;
  -- UPDATE direct al rezultatului unei chei (proprietarul cu JWT) = 23514 (inghetat)
  PERFORM set_config('request.jwt.claim.sub', pg_temp.pv_u('ed')::text, true);
  BEGIN
    UPDATE public.ctc_carte_intentii SET rezultat = '{"carte_id": 1}'::jsonb WHERE cheie = k;
    RAISE EXCEPTION 't_creare FAIL: UPDATE direct al cheii a trecut' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  BEGIN
    DELETE FROM public.ctc_carte_intentii WHERE cheie = k;
    RAISE EXCEPTION 't_creare FAIL: DELETE al cheii a trecut' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('dry.c1', c::text, true);
  RAISE NOTICE 'DRY 20270204b t_creare OK';
END $t$;

-- ─── t_citire ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v jsonb; k text;
BEGIN
  v := pg_temp.pv_j('ed', 'SELECT (SELECT count(*) FROM public.ctc_carte_intentii) AS chei, (SELECT count(*) FROM public.ctc_config_implicite) AS impl');
  IF (v ->> 'chei')::int < 5 OR (v ->> 'impl')::int < 2 THEN RAISE EXCEPTION 't_citire FAIL: ed nu-si vede cheile / implicitele %', v; END IF;
  FOREACH k IN ARRAY ARRAY['vw', 'ow', 'rs'] LOOP
    v := pg_temp.pv_j(k, 'SELECT count(*) AS n FROM public.ctc_carte_intentii');
    IF (v ->> 'n')::int <> 0 THEN RAISE EXCEPTION 't_citire FAIL: % vede cheile lui ed %', k, v; END IF;
  END LOOP;
  FOREACH k IN ARRAY ARRAY['ni', 'fl', 'md'] LOOP
    v := pg_temp.pv_j(k, 'SELECT (SELECT count(*) FROM public.ctc_carte_intentii) AS chei, (SELECT count(*) FROM public.ctc_config_implicite) AS impl');
    IF (v ->> 'chei')::int <> 0 OR ((k IN ('ni', 'fl')) AND (v ->> 'impl')::int <> 0) OR (k = 'md' AND (v ->> 'impl')::int < 2) THEN
      RAISE EXCEPTION 't_citire FAIL: % (chei / implicite) %', k, v;
    END IF;
  END LOOP;
  RAISE NOTICE 'DRY 20270204b t_citire OK';
END $t$;

-- ─── t_reincercare: cerere reusita → accesul la proiect retras → aceeasi cerere (aceeasi cheie) = 42501, nu rezultatul vechi; redat → acelasi rezultat ──
DO $t$
DECLARE v jsonb; v2 jsonb; v3 jsonb; k uuid := 'd0000000-0000-4000-8000-000000020402'; k2 uuid; sql text; sql2 text; v_amp text;
BEGIN
  sql := pg_temp.pv_creeaza(k::text, pg_temp.pv_v('pv')::text, pg_temp.pv_v('p2')::text, pg_temp.pv_v('t1')::text, 'DRY cartea doi', 'NULL');
  v := pg_temp.pv_j('ed', sql) -> 'r';
  IF (v ->> 'configuratie_versiune')::int <> 1 OR (v ->> 'reguli_versiune')::int <> 1 THEN RAISE EXCEPTION 't_reincercare FAIL: crearea %', v; END IF;
  IF pg_temp.pv_j('ed', sql) -> 'r' IS DISTINCT FROM v THEN RAISE EXCEPTION 't_reincercare FAIL: retry cu acces'; END IF;
  v_amp := pg_temp.pv_amp();
  -- starea s-a schimbat DUPA comitere (template-ul dezactivat, apoi versiunea de profil retrasa): aceeasi cheie + aceeasi cerere = ACELASI rezultat (L05),
  -- nu 22023 (validarile de stare sunt doar ale unei creari NOI); o creare NOUA cu acel template / profil = 22023, nimic scris
  UPDATE public.ctc_templates SET activ = false WHERE id = pg_temp.pv_v('t1');
  IF pg_temp.pv_j('ed', sql) -> 'r' IS DISTINCT FROM v OR pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_reincercare FAIL: retry dupa dezactivarea template-ului'; END IF;
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, pg_temp.pv_v('pv')::text, pg_temp.pv_v('p8')::text, pg_temp.pv_v('t1')::text, 'DRY template inactiv', 'NULL'), '22023');
  UPDATE public.ctc_templates SET activ = true WHERE id = pg_temp.pv_v('t1');
  UPDATE public.ctc_profil_versiuni SET stare = 'retrasa' WHERE id = pg_temp.pv_v('pv');
  IF pg_temp.pv_j('ed', sql) -> 'r' IS DISTINCT FROM v OR pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_reincercare FAIL: retry dupa retragerea profilului'; END IF;
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, pg_temp.pv_v('pv')::text, pg_temp.pv_v('p8')::text, pg_temp.pv_v('t1')::text, 'DRY profil retras', 'NULL'), '22023');
  UPDATE public.ctc_profil_versiuni SET stare = 'activa' WHERE id = pg_temp.pv_v('pv');
  IF pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_reincercare FAIL: refuzurile de stare au scris ceva'; END IF;
  -- cheia proprie se vede in jurnal cu rezultatul (cartea P2, acces intreg)
  IF (SELECT (x ->> 'n')::int FROM pg_temp.pv_j('ed', format('SELECT count(*) AS n FROM public.ctc_carte_intentii WHERE cheie = %L AND rezultat IS NOT NULL', k)) x) <> 1 THEN
    RAISE EXCEPTION 't_reincercare FAIL: ed nu-si vede cheia cu rezultat';
  END IF;
  -- accesul la P2 retras (ed devine restrans la P3); dreptul CTC si steagul raman
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES (pg_temp.pv_u('ed'), pg_temp.pv_v('p3'), 'editor');
  v_amp := pg_temp.pv_amp();
  PERFORM pg_temp.pv_refuza('ed', sql, '42501');
  -- nici o creare noua pe P2 / P8; si REZULTATUL din jurnal e invizibil (politica jurnalului cere accesul la proiectul efectiv al cartii, ca RETRY-ul):
  -- reconcilierea prin jurnal nu ocoleste restrictia (Jakarinos r1 P1-1)
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, 'NULL', pg_temp.pv_v('p8')::text, pg_temp.pv_v('t1')::text, 'DRY P8 restrans', 'NULL'), '42501');
  IF (SELECT (x ->> 'n')::int FROM pg_temp.pv_j('ed', format('SELECT count(*) AS n FROM public.ctc_carte_intentii WHERE cheie = %L', k)) x) <> 0 THEN
    RAISE EXCEPTION 't_reincercare FAIL: cheia cu rezultatul cartii P2 ramane citibila dupa restrangerea la P3';
  END IF;
  IF pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_reincercare FAIL: refuzurile au scris ceva'; END IF;
  -- accesul redat: aceeasi cheie intoarce rezultatul scris initial, nimic scris in plus; cheia se vede iar
  DELETE FROM public.executie_acces_proiect WHERE profile_id = pg_temp.pv_u('ed') AND proiect_id = pg_temp.pv_v('p3');
  v2 := pg_temp.pv_j('ed', sql) -> 'r';
  IF v2 IS DISTINCT FROM v OR pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_reincercare FAIL: dupa redarea accesului'; END IF;
  IF (SELECT (x ->> 'n')::int FROM pg_temp.pv_j('ed', format('SELECT count(*) AS n FROM public.ctc_carte_intentii WHERE cheie = %L AND rezultat IS NOT NULL', k)) x) <> 1 THEN
    RAISE EXCEPTION 't_reincercare FAIL: cheia nu se mai vede dupa redarea accesului';
  END IF;
  -- cartea MUTATA pe alt proiect dupa creare (fara schelet se poate: carte fara profil pe P10 → P11): RETRY-ul verifica proiectul ACTUAL al cartii, nu pe
  -- cel din cerere — ed restrans la P10 (are acces la proiectul din cerere, nu la cel al cartii) = 42501 si cheia invizibila; acces intreg = acelasi rezultat
  k2 := 'd0000000-0000-4000-8000-000000020403';
  sql2 := pg_temp.pv_creeaza(k2::text, 'NULL', pg_temp.pv_v('p10')::text, pg_temp.pv_v('t1')::text, 'DRY cartea mutata', 'NULL');
  v3 := pg_temp.pv_j('ed', sql2) -> 'r';
  IF (v3 -> 'carte' ->> 'proiect_id')::bigint IS DISTINCT FROM pg_temp.pv_v('p10') OR v3 ->> 'configuratie_id' IS NOT NULL THEN RAISE EXCEPTION 't_reincercare FAIL: crearea pe P10 %', v3; END IF;
  UPDATE public.ctc_carti SET proiect_id = pg_temp.pv_v('p11') WHERE id = (v3 ->> 'carte_id')::bigint;
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES (pg_temp.pv_u('ed'), pg_temp.pv_v('p10'), 'editor');
  v_amp := pg_temp.pv_amp();
  PERFORM pg_temp.pv_refuza('ed', sql2, '42501');
  IF (SELECT (x ->> 'n')::int FROM pg_temp.pv_j('ed', format('SELECT count(*) AS n FROM public.ctc_carte_intentii WHERE cheie = %L', k2)) x) <> 0 THEN
    RAISE EXCEPTION 't_reincercare FAIL: cheia cartii mutate pe P11 ramane citibila contului restrans la P10';
  END IF;
  IF pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_reincercare FAIL: refuzul pe cartea mutata a scris ceva'; END IF;
  DELETE FROM public.executie_acces_proiect WHERE profile_id = pg_temp.pv_u('ed') AND proiect_id = pg_temp.pv_v('p10');
  IF pg_temp.pv_j('ed', sql2) -> 'r' IS DISTINCT FROM v3 OR pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_reincercare FAIL: retry dupa mutare, cu acces intreg'; END IF;
  -- cartea rezultata STEARSA (ca proprietar) = retry 42501 generic (rezultatul vechi nu se mai intoarce), nimic scris
  DELETE FROM public.ctc_documente_carte WHERE carte_id = (v3 ->> 'carte_id')::bigint;
  DELETE FROM public.ctc_carti WHERE id = (v3 ->> 'carte_id')::bigint;
  v_amp := pg_temp.pv_amp();
  PERFORM pg_temp.pv_refuza('ed', sql2, '42501');
  IF pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_reincercare FAIL: retry pe cartea stearsa a scris ceva'; END IF;
  RAISE NOTICE 'DRY 20270204b t_reincercare OK';
END $t$;

-- ─── t_in_timpul (clasa 20270130b r6 / 20270131a r10): accesul la proiect retras DUPA verificarea de la inceput, cat cererea asteapta. Trei cazuri:
--     cheie = cheia folosita pentru ALTA cerere (CT409, dupa revendicare) — accesul dispare dupa apelul 1 (PRE);
--     stare = raspunsul diferentiat de DUPA cheie (23505: proiectul are deja carte) — accesul dispare dupa apelul 1;
--     retry = cheia unei cereri deja reusite (rezultatul vechi) — accesul dispare dupa apelul 1: RETRY reverifica, nu intoarce rezultatul;
--     final = cererea ar REUSI — accesul dispare inaintea ultimului apel (FINAL), dupa toate scrierile; si FARA profil (doar PRE + FINAL: apelul 2).
--     Martorul (fara injectie) = raspunsul diferentiat, respectiv reusita; cu injectie = EXACT „42501: <mesajul generic>”, NIMIC scris (nici cheia) si
--     functia de acces chemata si DUPA limita. Injectie DOAR aici, intr-un SAVEPOINT intors la final; numaratoarea intr-o secventa temporara.
SAVEPOINT dry_in_timpul;
CREATE TEMP SEQUENCE dry_in_timpul_n;
CREATE OR REPLACE FUNCTION public.fn_executie_proiect_permis(p_proiect bigint, p_scriere boolean DEFAULT false) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v boolean := p_scriere IS NOT NULL AND (public.fn_executie_acces_nerestrans() OR (p_proiect IS NOT NULL AND p_proiect = ANY (public.fn_executie_acces_lista(p_scriere))));
        lim integer := nullif(current_setting('dry.limita_acces', true), '')::integer;
BEGIN
  IF lim IS NOT NULL AND nextval('pg_temp.dry_in_timpul_n') > lim THEN RETURN false; END IF;
  RETURN v;
END $f$;
DO $t$
DECLARE r record; v text; v_amp text; n_martor bigint;
  m_gen constant text := 'ctc: crearea unei cărți tehnice cere accesul la modulul CTC (cărțile tehnice) și la proiectul ei';
  q_final text := pg_temp.pv_creeaza('d0000000-0000-4000-8000-000000020411', pg_temp.pv_v('pv')::text, pg_temp.pv_v('p7')::text, pg_temp.pv_v('t1')::text, 'DRY in timpul', 'NULL');
  q_final2 text := pg_temp.pv_creeaza('d0000000-0000-4000-8000-000000020412', pg_temp.pv_v('pv')::text, pg_temp.pv_v('p8')::text, pg_temp.pv_v('t1')::text, 'DRY in timpul 2', 'NULL');
BEGIN
  -- numarul apelurilor functiei de acces intr-o creare completa (martor pe P7, REUSESTE si scrie): limita = n - 1 → doar FINAL spune „nu”
  PERFORM setval('pg_temp.dry_in_timpul_n', 1, false);
  PERFORM set_config('dry.limita_acces', '1000000', true);
  v := pg_temp.pv_mesaj('ed', q_final);
  IF v <> 'ok' THEN RAISE EXCEPTION 't_in_timpul FAIL: martorul final a dat „%”', v; END IF;
  SELECT last_value INTO n_martor FROM pg_temp.dry_in_timpul_n;
  IF n_martor < 3 THEN RAISE EXCEPTION 't_in_timpul FAIL: martorul a chemat functia de acces doar % ori', n_martor; END IF;
  FOR r IN SELECT * FROM (VALUES
      ('cheie', 1, 'CT409', '%folosită pentru altă cerere%',
       pg_temp.pv_creeaza('d0000000-0000-4000-8000-000000020401', pg_temp.pv_v('pv')::text, pg_temp.pv_v('p1')::text, pg_temp.pv_v('t1')::text, 'DRY alta cerere pe cheia unu', 'NULL')),
      ('stare', 1, '23505', '%are deja o carte%',
       pg_temp.pv_creeaza(gen_random_uuid()::text, 'NULL', pg_temp.pv_v('p1')::text, pg_temp.pv_v('t1')::text, 'DRY a doua pe P1', 'NULL')),
      -- retry: cheia d0…20402 = crearea reusita din t_reincercare (ed, P2, accesul redat): martorul intoarce rezultatul vechi fara sa scrie
      ('retry', 1, 'retry', 'ok',
       pg_temp.pv_creeaza('d0000000-0000-4000-8000-000000020402', pg_temp.pv_v('pv')::text, pg_temp.pv_v('p2')::text, pg_temp.pv_v('t1')::text, 'DRY cartea doi', 'NULL')),
      ('final', (n_martor - 1)::int, 'ok', 'ok', q_final2),
      ('final fara profil', 1, 'ok', 'ok',
       pg_temp.pv_creeaza('d0000000-0000-4000-8000-000000020413', 'NULL', pg_temp.pv_v('p9')::text, pg_temp.pv_v('t1')::text, 'DRY in timpul fara profil', 'NULL'))
    ) x(caz, n, cod_martor, msg_martor, sql) LOOP
    v_amp := pg_temp.pv_amp();
    IF r.cod_martor = 'retry' THEN
      -- martorul: reincercarea cu acces intoarce rezultatul vechi, fara sa scrie nimic
      PERFORM set_config('dry.limita_acces', '', true);
      v := pg_temp.pv_mesaj('ed', r.sql);
      IF v <> 'ok' OR pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_in_timpul FAIL: % (martor) a dat „%” sau a scris', r.caz, v; END IF;
    ELSIF r.cod_martor <> 'ok' THEN
      PERFORM set_config('dry.limita_acces', '', true);
      v := pg_temp.pv_mesaj('ed', r.sql);
      IF v NOT LIKE r.cod_martor || ': ' || r.msg_martor THEN RAISE EXCEPTION 't_in_timpul FAIL: % (martor) a dat „%”', r.caz, v; END IF;
    END IF;
    PERFORM setval('pg_temp.dry_in_timpul_n', 1, false);
    PERFORM set_config('dry.limita_acces', r.n::text, true);
    v := pg_temp.pv_mesaj('ed', r.sql);
    PERFORM set_config('dry.limita_acces', '', true);
    IF v IS DISTINCT FROM '42501: ' || m_gen THEN
      RAISE EXCEPTION 't_in_timpul FAIL: % — acces retras dupa apelul % a dat „%” (astepta „42501: %”)', r.caz, r.n, v, m_gen;
    END IF;
    IF (SELECT last_value FROM pg_temp.dry_in_timpul_n) <= r.n THEN
      RAISE EXCEPTION 't_in_timpul FAIL: % — functia de acces nu a fost chemata dupa limita', r.caz;
    END IF;
    IF pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_in_timpul FAIL: % — cererea refuzata a lasat scrieri', r.caz; END IF;
    IF r.cod_martor = 'ok' THEN
      v := pg_temp.pv_mesaj('ed', r.sql);
      IF v <> 'ok' OR pg_temp.pv_amp() IS NOT DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_in_timpul FAIL: % (martor) a dat „%” sau nu a scris nimic', r.caz, v; END IF;
    END IF;
  END LOOP;
  RAISE NOTICE 'DRY 20270204b t_in_timpul OK';
END $t$;
ROLLBACK TO SAVEPOINT dry_in_timpul;
RELEASE SAVEPOINT dry_in_timpul;

DO $t$ BEGIN RAISE NOTICE 'DRY 20270204b TOTUL OK'; END $t$;
ROLLBACK;
