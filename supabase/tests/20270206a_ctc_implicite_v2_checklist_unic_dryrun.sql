-- DRY 20270206a_ctc_implicite_v2_checklist_unic: se ruleaza DUPA 20270206a, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_ctc_implicite_v2_local.mjs). Nimic nu ramane scris.
-- Conturi, proiecte, template-uri, carti si profiluri SINTETICE (create aici, in tranzactie). Fara nume reale.
-- Conturile: ow = owner; fl = DOAR steagul vechi can_access_ctc (fara modulul ctc); md = DOAR modulul ctc (editor, fara steag); ed = steag + ctc editor;
--   vw = steag + ctc viewer; rs = steag + ctc editor RESTRANS in Executie la P2; ni = fara nimic CTC (executie admin).
-- Fiecare pas ruleaza ca rolul authenticated cu JWT-ul contului (ambele surse), verificat la fiecare pas: auth.uid(), current_user, rol fara BYPASSRLS.
-- Valorile asteptate vin din contract (docs/ctc/S0_SCHELET_CARTE.md §6.6; deciziile owner-ului 05.12.2026), scrise de mana aici (L25).
--   t_drept        paritatea fn_ctc_carte_creare_drept cu politica de INSERT pe ctc_documente_carte, pe cele 7 conturi + fara JWT (acelasi raspuns);
--                  RPC-ul de completare: ni / md / fara JWT = 42501 generic; rs: cartea de pe P1 = 42501, acelasi mesaj ca o carte inexistenta (fara oracol),
--                  carte fara proiect = 42501, cartea de pe P2 = trece; fl (doar steagul) = trece (ca politica); refuzurile nu scriu nimic; inserarea DIRECTA
--                  a unei pozitii din template deja existente = 23505 pe indexul unic (L07, toate caile); pozitiile de mana (fara template) nu intra in index;
--                  implicitele: UPDATE / DELETE = 42501 (client) / 23514 (proprietarul cu JWT: trigger-ele raman); vederea fara SELECT pentru anon /
--                  service_role, RPC-ul fara EXECUTE pentru anon
--   t_implicite    vederea activa = v2 pentru transgaz v1 (intercalate / da / da, 7 necunoscute); ed vede o singura linie pe versiune de profil; ni / fl 0 linii;
--                  o carte NOUA pe transgaz v1 (fn_ctc_carte_creeaza) primeste configuratia din v2 cu motivul „implicitele profilului transgaz v1 (implicite v2)”
--                  si implicite_versiune = 2; regulile PVLA pastreaza motivul profilului; vederea scheletului = 7 setari necunoscute; retry = acelasi rezultat;
--                  profil sintetic cu DOAR v1 → v1 (implicite v1); profil cu v1 + v2 + v3 → v3; profil fara implicite → profil_fara_implicite, implicite_versiune NULL
--   t_checklist    ed completeaza C1 (T1 + o proba) cu cele 4 randuri calculate de mana (clonarea din client): inserate 4, continutul din TEMPLATE, status lipsa,
--                  sursa upload; retry = 0 inserate, nimic scris; o pozitie stearsa de mana → completarea reinsereaza doar pe ea; refuzurile 22023 (pozitie a altui
--                  template, unitate straina, nerepetabila cu unitate, dubluri in cerere, forma gresita, chei in plus, peste 5000, carte fara template) si 42501
--                  (carte inexistenta) nu scriu nimic; pozitie repetabila FARA unitate pe o carte fara unitati = acceptata
--   t_in_timpul    (clasa 20270130b r6) accesul la proiect retras DUPA verificarea de la inceput: raspunsul diferentiat de dupa PRE (22023) si cererea care ar
--                  REUSI (FINAL) = EXACT 42501 generic, nimic scris, functia de acces chemata si DUPA limita
-- NUMARATORILE sunt limitate la obiectele sintetice ale dry-run-ului. FIXTURI: coloanele si constrangerile PRODUCTIEI cunoscute (profiles.role explicit,
--   app_modules, cod_intern UNIQUE). Daca pe clona apare alta constrangere, se completeaza DOAR blocul FIXTURI.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $fix$
DECLARE u uuid; m text; n text; f boolean; v_x bigint; v_pv bigint; v_t bigint;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'DRY 20270206a PRECONDITIE: se ruleaza ca postgres (acum %)', current_user; END IF;
  IF nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL OR nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'DRY 20270206a PRECONDITIE: sesiune proaspata (fara JWT setat inainte)';
  END IF;
  IF to_regprocedure('public.fn_ctc_checklist_completeaza(bigint, jsonb)') IS NULL OR to_regclass('public.v_ctc_config_implicite_active') IS NULL
     OR to_regclass('public.ctc_documente_carte_template_unitate_uq') IS NULL THEN
    RAISE EXCEPTION 't_drept FAIL: migrarea 20270206a nu e aplicata (RPC-ul / vederea / indexul lipsesc)';
  END IF;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true), ('executie', NULL, 'Executie', true, true)
    ON CONFLICT (key) DO NOTHING;
  -- conturile: (uuid, modulul / NULL, nivelul, steagul can_access_ctc)
  FOR u, m, n, f IN SELECT * FROM (VALUES ('f0000000-0000-4000-8000-0000000206a1'::uuid, NULL::text, NULL::text, false),   -- ow (owner, fara steag, fara modul)
                                          ('f0000000-0000-4000-8000-0000000206a2'::uuid, NULL, NULL, true),                 -- fl
                                          ('f0000000-0000-4000-8000-0000000206a3'::uuid, 'ctc', 'editor', false),           -- md
                                          ('f0000000-0000-4000-8000-0000000206a4'::uuid, 'ctc', 'editor', true),            -- ed
                                          ('f0000000-0000-4000-8000-0000000206a5'::uuid, 'ctc', 'viewer', true),            -- vw
                                          ('f0000000-0000-4000-8000-0000000206a6'::uuid, 'ctc', 'editor', true),            -- rs
                                          ('f0000000-0000-4000-8000-0000000206a7'::uuid, 'executie', 'admin', false)) v LOOP -- ni
    INSERT INTO auth.users (id) VALUES (u) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.profiles (id, is_owner, role, can_access_ctc) VALUES (u, u = 'f0000000-0000-4000-8000-0000000206a1', 'teren', f) ON CONFLICT (id) DO NOTHING;
    IF m IS NOT NULL THEN INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES (u, m, n); END IF;
  END LOOP;
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMP2-P1', 'DRY IMP2 PROIECT UNU') RETURNING id INTO v_x; PERFORM set_config('dry.p1', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMP2-P2', 'DRY IMP2 PROIECT DOI') RETURNING id INTO v_x; PERFORM set_config('dry.p2', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMP2-P3', 'DRY IMP2 PROIECT TREI') RETURNING id INTO v_x; PERFORM set_config('dry.p3', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMP2-P4', 'DRY IMP2 PROIECT PATRU') RETURNING id INTO v_x; PERFORM set_config('dry.p4', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMP2-P5', 'DRY IMP2 PROIECT CINCI') RETURNING id INTO v_x; PERFORM set_config('dry.p5', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMP2-P6', 'DRY IMP2 PROIECT SASE') RETURNING id INTO v_x; PERFORM set_config('dry.p6', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMP2-P7', 'DRY IMP2 PROIECT SAPTE') RETURNING id INTO v_x; PERFORM set_config('dry.p7', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMP2-P8', 'DRY IMP2 PROIECT OPT') RETURNING id INTO v_x; PERFORM set_config('dry.p8', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-IMP2-P9', 'DRY IMP2 PROIECT NOUA') RETURNING id INTO v_x; PERFORM set_config('dry.p9', v_x::text, true);
  -- rs: restrans in Executie la P2 (vede P2, nu P1)
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('f0000000-0000-4000-8000-0000000206a6', current_setting('dry.p2')::bigint, 'editor');
  -- template-ul T1 (4 pozitii: generala, repetabila pe tronson, repetabila pe proba, optionala generala) si T2 (alt template, o pozitie)
  INSERT INTO public.ctc_templates (beneficiar_nume, denumire, activ) VALUES ('DRY IMP2 BENEFICIAR', 'DRY IMP2 template T1', true) RETURNING id INTO v_t; PERFORM set_config('dry.t1', v_t::text, true);
  INSERT INTO public.ctc_template_pozitii (template_id, categorie, denumire_document, ordine, obligatoriu, repetabil) VALUES (v_t, 'Autorizații & avize', 'DRY pozitia generala', 10, true, false) RETURNING id INTO v_x; PERFORM set_config('dry.pg', v_x::text, true);
  INSERT INTO public.ctc_template_pozitii (template_id, categorie, denumire_document, ordine, obligatoriu, repetabil) VALUES (v_t, 'PVLA lucrări ascunse', 'DRY pozitia pe tronson', 610, true, true) RETURNING id INTO v_x; PERFORM set_config('dry.pt', v_x::text, true);
  INSERT INTO public.ctc_template_pozitii (template_id, categorie, denumire_document, ordine, obligatoriu, repetabil) VALUES (v_t, 'Probe presiune', 'DRY pozitia pe proba', 820, true, true) RETURNING id INTO v_x; PERFORM set_config('dry.pp', v_x::text, true);
  INSERT INTO public.ctc_template_pozitii (template_id, categorie, denumire_document, ordine, obligatoriu, repetabil) VALUES (v_t, 'As-Built / scheme', 'DRY pozitia optionala', 930, false, false) RETURNING id INTO v_x; PERFORM set_config('dry.po', v_x::text, true);
  INSERT INTO public.ctc_templates (beneficiar_nume, denumire, activ) VALUES ('DRY IMP2 BENEFICIAR', 'DRY IMP2 template T2', true) RETURNING id INTO v_t; PERFORM set_config('dry.t2', v_t::text, true);
  INSERT INTO public.ctc_template_pozitii (template_id, categorie, denumire_document, ordine, obligatoriu, repetabil) VALUES (v_t, 'Recepție', 'DRY pozitia altui template', 10, true, false) RETURNING id INTO v_x; PERFORM set_config('dry.pa', v_x::text, true);
  -- cartile (inserate direct, fara schelet): C1 pe P1 cu T1 + o proba; C2 pe P2 (rs); C3 fara proiect; C4 fara template; C5 pe P3 (t_in_timpul); C6 pe P6 fara unitati (fl)
  INSERT INTO public.ctc_carti (proiect_id, template_id, denumire_obiectiv, tronsoane) VALUES (current_setting('dry.p1')::bigint, current_setting('dry.t1')::bigint, 'DRY cartea C1', ARRAY['T1', 'Probă · rezistență']) RETURNING id INTO v_x; PERFORM set_config('dry.c1', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, template_id, denumire_obiectiv, tronsoane) VALUES (current_setting('dry.p2')::bigint, current_setting('dry.t1')::bigint, 'DRY cartea C2', ARRAY['T1']) RETURNING id INTO v_x; PERFORM set_config('dry.c2', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, template_id, denumire_obiectiv, tronsoane) VALUES (NULL, current_setting('dry.t1')::bigint, 'DRY cartea C3 fara proiect', '{}') RETURNING id INTO v_x; PERFORM set_config('dry.c3', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, template_id, denumire_obiectiv, tronsoane) VALUES (current_setting('dry.p4')::bigint, NULL, 'DRY cartea C4 fara template', '{}') RETURNING id INTO v_x; PERFORM set_config('dry.c4', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, template_id, denumire_obiectiv, tronsoane) VALUES (current_setting('dry.p3')::bigint, current_setting('dry.t1')::bigint, 'DRY cartea C5', ARRAY['T1']) RETURNING id INTO v_x; PERFORM set_config('dry.c5', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, template_id, denumire_obiectiv, tronsoane) VALUES (current_setting('dry.p6')::bigint, current_setting('dry.t1')::bigint, 'DRY cartea C6 fara unitati', '{}') RETURNING id INTO v_x; PERFORM set_config('dry.c6', v_x::text, true);
  -- profilul transgaz v1 (seed-urile 20270204b + 20270206a) + profiluri sintetice: dryx (fara implicite), dryy (DOAR v1, alte valori), dryz (v1 + v2 + v3)
  SELECT v.id INTO v_pv FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1 AND v.stare = 'activa';
  IF v_pv IS NULL THEN RAISE EXCEPTION 't_drept FAIL: profilul transgaz v1 activ lipseste'; END IF;
  PERFORM set_config('dry.pv', v_pv::text, true);
  INSERT INTO public.ctc_profiluri (cod, denumire) VALUES ('dryx', 'DRY profil fara implicite') RETURNING id INTO v_x;
  INSERT INTO public.ctc_profil_versiuni (profil_id, versiune, stare, sursa) VALUES (v_x, 1, 'activa', 'dry-run 20270206a') RETURNING id INTO v_pv; PERFORM set_config('dry.pvx', v_pv::text, true);
  INSERT INTO public.ctc_profiluri (cod, denumire) VALUES ('dryy', 'DRY profil cu implicite v1') RETURNING id INTO v_x;
  INSERT INTO public.ctc_profil_versiuni (profil_id, versiune, stare, sursa) VALUES (v_x, 1, 'activa', 'dry-run 20270206a') RETURNING id INTO v_pv; PERFORM set_config('dry.pvy', v_pv::text, true);
  INSERT INTO public.ctc_config_implicite (profil_versiune_id, versiune, numerotare, plansa_pvla, forma_tabel_sudura, locul_probelor, cuplari_dupa_proba_finala, inchidere_dupa_proba_finala,
                                           locul_etalonarilor, isc_pe_fd, informare_autoritati, pachet_proba, pachet_lansare, volume, sursa)
  SELECT v_pv, 1, i.numerotare, 'plansa_unitatii', i.forma_tabel_sudura, 'grupate', 'nu', i.inchidere_dupa_proba_finala, i.locul_etalonarilor, i.isc_pe_fd,
         i.informare_autoritati, i.pachet_proba, i.pachet_lansare, ARRAY['conducta', 'constructii']::text[], 'dry-run 20270206a: dryy v1'
    FROM public.ctc_config_implicite i WHERE i.profil_versiune_id = current_setting('dry.pv')::bigint AND i.versiune = 1;
  INSERT INTO public.ctc_profiluri (cod, denumire) VALUES ('dryz', 'DRY profil cu trei versiuni de implicite') RETURNING id INTO v_x;
  INSERT INTO public.ctc_profil_versiuni (profil_id, versiune, stare, sursa) VALUES (v_x, 1, 'activa', 'dry-run 20270206a') RETURNING id INTO v_pv; PERFORM set_config('dry.pvz', v_pv::text, true);
  INSERT INTO public.ctc_config_implicite (profil_versiune_id, versiune, numerotare, plansa_pvla, forma_tabel_sudura, locul_probelor, cuplari_dupa_proba_finala, inchidere_dupa_proba_finala,
                                           locul_etalonarilor, isc_pe_fd, informare_autoritati, pachet_proba, pachet_lansare, volume, sursa)
  SELECT v_pv, g.v, i.numerotare, i.plansa_pvla, i.forma_tabel_sudura, g.lp, i.cuplari_dupa_proba_finala, i.inchidere_dupa_proba_finala, i.locul_etalonarilor, i.isc_pe_fd,
         i.informare_autoritati, i.pachet_proba, i.pachet_lansare, i.volume, 'dry-run 20270206a: dryz v' || g.v
    FROM public.ctc_config_implicite i, (VALUES (1, 'grupate'), (2, 'intercalate'), (3, 'necunoscut')) g(v, lp)
   WHERE i.profil_versiune_id = current_setting('dry.pv')::bigint AND i.versiune = 1;
  RAISE NOTICE 'DRY 20270206a fixturi ok: P1 %, P2 %, C1 %, transgaz v1 = %', current_setting('dry.p1'), current_setting('dry.p2'), current_setting('dry.c1'), current_setting('dry.pv');
END $fix$;

CREATE FUNCTION pg_temp.pv_v(k text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT current_setting('dry.' || k)::bigint $f$;
CREATE FUNCTION pg_temp.pv_u(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE k WHEN 'ow' THEN 'f0000000-0000-4000-8000-0000000206a1' WHEN 'fl' THEN 'f0000000-0000-4000-8000-0000000206a2'
                WHEN 'md' THEN 'f0000000-0000-4000-8000-0000000206a3' WHEN 'ed' THEN 'f0000000-0000-4000-8000-0000000206a4'
                WHEN 'vw' THEN 'f0000000-0000-4000-8000-0000000206a5' WHEN 'rs' THEN 'f0000000-0000-4000-8000-0000000206a6'
                WHEN 'ni' THEN 'f0000000-0000-4000-8000-0000000206a7' END::uuid $f$;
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
-- apelul RPC-ului de completare: <carte> <pozitiile ca literal jsonb>
CREATE FUNCTION pg_temp.pv_compl(carte text, poz text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT format('SELECT public.fn_ctc_checklist_completeaza(%s, %L::jsonb) AS r', carte, poz)
$f$;
-- un rand cerut: {template_pozitie_id, tronson, ordine}
CREATE FUNCTION pg_temp.pv_rand(p text, tr text, ordine integer) RETURNS jsonb LANGUAGE sql STABLE AS $f$
  SELECT jsonb_build_object('template_pozitie_id', pg_temp.pv_v(p), 'tronson', tr, 'ordine', ordine)
$f$;
-- cele 4 randuri ale lui C1 (clonarea din client, ctcUtil.clonarePozitii / calculeazaOrdine, scrise de mana): generala 10*1000, optionala 930*1000,
-- tronson 600*1000 + 0*1000 + (610 - 600), proba 800*1000 + 0*1000 + (820 - 800)
CREATE FUNCTION pg_temp.pv_c1() RETURNS jsonb LANGUAGE sql STABLE AS $f$
  SELECT jsonb_build_array(pg_temp.pv_rand('pg', NULL, 10000), pg_temp.pv_rand('pt', 'T1', 600010), pg_temp.pv_rand('pp', 'Probă · rezistență', 800020), pg_temp.pv_rand('po', NULL, 930000))
$f$;
-- apelul RPC-ului de creare (20270204b): <cheie> <profil_versiune sau NULL> <proiect sau NULL> <template> <denumire>
CREATE FUNCTION pg_temp.pv_creeaza(k text, pv text, pr text, t text, den text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT format('SELECT public.fn_ctc_carte_creeaza(%L::uuid, %s, %s, NULL, %s, %L, %L, %L, DATE ''2026-01-15'', %L, %L, ARRAY[''T1'']::text[]) AS r',
                k, pv, pr, t, den, 'DRY beneficiar', 'C-1/2026', 'Localitatea', 'Judetul')
$f$;
-- paritatea dreptului de completare cu politica de INSERT pe ctc_documente_carte (20260930h): INSERT direct intr-un bloc care se anuleaza (P0001 = a trecut, 42501 = refuzat)
CREATE FUNCTION pg_temp.pv_insert_direct(k text) RETURNS boolean LANGUAGE plpgsql AS $f$
DECLARE v_cod text;
BEGIN
  BEGIN
    PERFORM pg_temp.pv_ca(k);
    INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine) VALUES (pg_temp.pv_v('c1'), 'DRY', 'DRY paritate ' || k, 1);
    RAISE EXCEPTION 'A_TRECUT' USING ERRCODE = 'P0001';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_cod = RETURNED_SQLSTATE;
    PERFORM pg_temp.pv_postgres();
    IF v_cod = 'P0001' THEN RETURN true; END IF;
    IF v_cod = '42501' THEN RETURN false; END IF;
    RAISE EXCEPTION 'pv_insert_direct: % a dat %', k, v_cod;
  END;
END $f$;
-- amprenta datelor atinse (checklist, carti, configuratii, reguli, chei, implicite): „nimic scris” = aceeasi amprenta
CREATE FUNCTION pg_temp.pv_amp() RETURNS text LANGUAGE sql AS $f$
  SELECT concat_ws('|',
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_documente_carte x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_carti x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_carte_configuratii x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_pvla_reguli x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.cheie), '')) FROM public.ctc_carte_intentii x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.profil_versiune_id, x.versiune), '')) FROM public.ctc_config_implicite x))
$f$;

-- ─── t_drept ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE k text; v jsonb; m1 text; m2 text; v_amp text; v_dr boolean; v_ins boolean;
  m_gen constant text := '42501: ctc: completarea checklist-ului cere accesul la modulul CTC (cărțile tehnice) și la proiectul cărții';
BEGIN
  v_amp := pg_temp.pv_amp();
  -- paritatea dreptului cu politica de INSERT pe checklist, pe cele 7 conturi + fara JWT; valorile asteptate scrise de mana: ow / fl / ed / vw / rs = da; md / ni / fara JWT = nu
  FOREACH k IN ARRAY ARRAY['ow', 'fl', 'md', 'ed', 'vw', 'rs', 'ni', 'fara_jwt'] LOOP
    v_dr := (pg_temp.pv_j(k, 'SELECT public.fn_ctc_carte_creare_drept() AS d') ->> 'd')::boolean;
    v_ins := pg_temp.pv_insert_direct(k);
    IF v_dr IS DISTINCT FROM v_ins OR v_dr IS DISTINCT FROM (k IN ('ow', 'fl', 'ed', 'vw', 'rs')) THEN
      RAISE EXCEPTION 't_drept FAIL: paritatea dreptului de completare cu politica de INSERT (%): functia %, INSERT direct %', k, v_dr, v_ins;
    END IF;
  END LOOP;
  -- fara drept (ni, md, fara JWT) = 42501 generic
  FOREACH k IN ARRAY ARRAY['ni', 'md', 'fara_jwt'] LOOP
    IF pg_temp.pv_mesaj(k, pg_temp.pv_compl(pg_temp.pv_v('c1')::text, pg_temp.pv_c1()::text)) IS DISTINCT FROM m_gen THEN
      RAISE EXCEPTION 't_drept FAIL: % nu primeste refuzul generic', k;
    END IF;
  END LOOP;
  -- rs: cartea de pe P1 (nepermis) = acelasi mesaj ca o carte inexistenta (fara oracol); carte fara proiect = 42501 (cont restrans); forma gresita a cererii
  -- pe cartea nepermisa = tot 42501 (dreptul inaintea validarilor)
  m1 := pg_temp.pv_mesaj('rs', pg_temp.pv_compl(pg_temp.pv_v('c1')::text, pg_temp.pv_c1()::text));
  m2 := pg_temp.pv_mesaj('rs', pg_temp.pv_compl('-1', pg_temp.pv_c1()::text));
  IF m1 IS DISTINCT FROM m2 OR m1 IS DISTINCT FROM m_gen THEN RAISE EXCEPTION 't_drept FAIL: oracol rs (% / %)', m1, m2; END IF;
  IF pg_temp.pv_mesaj('rs', pg_temp.pv_compl(pg_temp.pv_v('c3')::text, pg_temp.pv_c1()::text)) IS DISTINCT FROM m_gen
     OR pg_temp.pv_mesaj('rs', pg_temp.pv_compl(pg_temp.pv_v('c1')::text, '{"x": 1}')) IS DISTINCT FROM m_gen
     OR pg_temp.pv_mesaj('ed', pg_temp.pv_compl('NULL', pg_temp.pv_c1()::text)) IS DISTINCT FROM m_gen THEN
    RAISE EXCEPTION 't_drept FAIL: rs fara proiect / forma gresita pe carte nepermisa / carte NULL nu primesc 42501';
  END IF;
  IF pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_drept FAIL: refuzurile au scris ceva'; END IF;
  -- rs pe cartea lui (P2) = trece: 2 randuri (generala + tronson T1); fl (doar steagul, ca politica) pe C6 fara unitati: pozitia repetabila FARA unitate = acceptata
  v := pg_temp.pv_j('rs', pg_temp.pv_compl(pg_temp.pv_v('c2')::text, jsonb_build_array(pg_temp.pv_rand('pg', NULL, 10000), pg_temp.pv_rand('pt', 'T1', 600010))::text)) -> 'r';
  IF (v ->> 'inserate')::int IS DISTINCT FROM 2 OR (v ->> 'existente_template')::int IS DISTINCT FROM 2 OR (v ->> 'carte_id')::bigint IS DISTINCT FROM pg_temp.pv_v('c2') THEN
    RAISE EXCEPTION 't_drept FAIL: rs pe cartea lui %', v;
  END IF;
  v := pg_temp.pv_j('fl', pg_temp.pv_compl(pg_temp.pv_v('c6')::text, jsonb_build_array(pg_temp.pv_rand('pg', NULL, 10000), pg_temp.pv_rand('pt', NULL, 600000))::text)) -> 'r';
  IF (v ->> 'inserate')::int IS DISTINCT FROM 2 THEN RAISE EXCEPTION 't_drept FAIL: fl pe C6 fara unitati %', v; END IF;
  -- inserarea DIRECTA a unei pozitii din template deja existente (ed, politica permite) = 23505 pe indexul unic; pozitiile de mana (fara template) nu intra
  PERFORM pg_temp.pv_refuza('ed', format('INSERT INTO public.ctc_documente_carte (carte_id, template_pozitie_id, tronson, categorie, denumire_document, ordine) VALUES (%s, %s, NULL, %L, %L, 10000)',
                                         pg_temp.pv_v('c2'), pg_temp.pv_v('pg'), 'Autorizații & avize', 'DRY dublura directa'), '23505');
  PERFORM pg_temp.pv_refuza('ed', format('INSERT INTO public.ctc_documente_carte (carte_id, template_pozitie_id, tronson, categorie, denumire_document, ordine) VALUES (%s, %s, %L, %L, %L, 600010)',
                                         pg_temp.pv_v('c2'), pg_temp.pv_v('pt'), 'T1', 'PVLA lucrări ascunse', 'DRY dublura directa'), '23505');
  PERFORM pg_temp.pv_ca('ed');
  INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine) VALUES (pg_temp.pv_v('c2'), 'DRY', 'DRY pozitie de mana', 5), (pg_temp.pv_v('c2'), 'DRY', 'DRY pozitie de mana', 6);
  PERFORM pg_temp.pv_postgres();
  IF (SELECT count(*) FROM public.ctc_documente_carte d WHERE d.carte_id = pg_temp.pv_v('c2') AND d.template_pozitie_id IS NULL) <> 2 THEN
    RAISE EXCEPTION 't_drept FAIL: pozitiile de mana (fara template) trebuie sa poata fi doua';
  END IF;
  -- implicitele: scrierea directa = 42501 (clientii n-au drepturi); proprietarul cu JWT: UPDATE / DELETE = 23514 (trigger-ele de refuz raman)
  PERFORM pg_temp.pv_refuza('ow', 'UPDATE public.ctc_config_implicite SET locul_probelor = locul_probelor', '42501');
  PERFORM pg_temp.pv_refuza('ow', 'DELETE FROM public.ctc_config_implicite WHERE versiune = 2', '42501');
  PERFORM pg_temp.pv_refuza('ed', format('INSERT INTO public.ctc_config_implicite (profil_versiune_id, versiune, numerotare, plansa_pvla, forma_tabel_sudura, locul_probelor, cuplari_dupa_proba_finala, inchidere_dupa_proba_finala, locul_etalonarilor, isc_pe_fd, informare_autoritati, pachet_proba, pachet_lansare, volume, sursa) SELECT profil_versiune_id, 9, numerotare, plansa_pvla, forma_tabel_sudura, locul_probelor, cuplari_dupa_proba_finala, inchidere_dupa_proba_finala, locul_etalonarilor, isc_pe_fd, informare_autoritati, pachet_proba, pachet_lansare, volume, sursa FROM public.ctc_config_implicite WHERE profil_versiune_id = %s AND versiune = 2', pg_temp.pv_v('pv')), '42501');
  PERFORM set_config('request.jwt.claim.sub', pg_temp.pv_u('ow')::text, true);
  BEGIN
    UPDATE public.ctc_config_implicite SET locul_probelor = 'grupate' WHERE profil_versiune_id = pg_temp.pv_v('pv') AND versiune = 2;
    RAISE EXCEPTION 't_drept FAIL: UPDATE pe implicite a trecut' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  BEGIN
    DELETE FROM public.ctc_config_implicite WHERE profil_versiune_id = pg_temp.pv_v('pv') AND versiune = 2;
    RAISE EXCEPTION 't_drept FAIL: DELETE pe implicite a trecut' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  -- anon / service_role: fara SELECT pe vedere; anon fara EXECUTE pe RPC; clientii fara scriere pe implicite
  IF has_table_privilege('anon', 'public.v_ctc_config_implicite_active', 'SELECT') OR has_table_privilege('service_role', 'public.v_ctc_config_implicite_active', 'SELECT')
     OR NOT has_table_privilege('authenticated', 'public.v_ctc_config_implicite_active', 'SELECT')
     OR has_function_privilege('anon', 'public.fn_ctc_checklist_completeaza(bigint, jsonb)', 'EXECUTE') OR has_function_privilege('service_role', 'public.fn_ctc_checklist_completeaza(bigint, jsonb)', 'EXECUTE')
     OR has_table_privilege('authenticated', 'public.ctc_config_implicite', 'INSERT') OR has_table_privilege('authenticated', 'public.ctc_config_implicite', 'UPDATE') THEN
    RAISE EXCEPTION 't_drept FAIL: drepturi pe vedere / RPC / implicite pentru anon / service_role / clienti';
  END IF;
  RAISE NOTICE 'DRY 20270206a t_drept OK';
END $t$;

-- ─── t_implicite ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v jsonb; v2 jsonb; k uuid := 'd0000000-0000-4000-8000-000000020601'; sql text; c bigint; v_amp text;
BEGIN
  -- vederea activa pentru transgaz v1 = v2 (intercalate / da / da, 7 necunoscute); ed vede o singura linie pe versiune de profil (transgaz, dryy, dryz = v3); ni / fl 0
  v := pg_temp.pv_j('ed', format('SELECT versiune, locul_probelor, cuplari_dupa_proba_finala, inchidere_dupa_proba_finala, (SELECT count(*) FROM unnest(ARRAY[plansa_pvla, forma_tabel_sudura, locul_etalonarilor, isc_pe_fd, informare_autoritati, pachet_proba, pachet_lansare]) s WHERE s = %L) AS nec FROM public.v_ctc_config_implicite_active WHERE profil_versiune_id = %s', 'necunoscut', pg_temp.pv_v('pv')));
  IF v IS DISTINCT FROM '{"nec": 7, "versiune": 2, "locul_probelor": "intercalate", "cuplari_dupa_proba_finala": "da", "inchidere_dupa_proba_finala": "da"}'::jsonb THEN
    RAISE EXCEPTION 't_implicite FAIL: vederea activa transgaz v1 %', v;
  END IF;
  v := pg_temp.pv_j('ed', format('SELECT (SELECT count(*) FROM public.v_ctc_config_implicite_active) AS linii, (SELECT count(DISTINCT profil_versiune_id) FROM public.ctc_config_implicite) AS versiuni_profil, (SELECT versiune FROM public.v_ctc_config_implicite_active WHERE profil_versiune_id = %s) AS z, (SELECT count(*) FROM public.ctc_config_implicite WHERE profil_versiune_id = %s) AS z_toate', pg_temp.pv_v('pvz'), pg_temp.pv_v('pvz')));
  IF (v ->> 'linii')::int IS DISTINCT FROM (v ->> 'versiuni_profil')::int OR (v ->> 'z')::int IS DISTINCT FROM 3 OR (v ->> 'z_toate')::int IS DISTINCT FROM 3 THEN
    RAISE EXCEPTION 't_implicite FAIL: vederea nu da o singura linie pe versiune de profil / ultima versiune %', v;
  END IF;
  v := pg_temp.pv_j('ni', 'SELECT count(*) AS n FROM public.v_ctc_config_implicite_active'); v2 := pg_temp.pv_j('fl', 'SELECT count(*) AS n FROM public.v_ctc_config_implicite_active');
  IF (v ->> 'n')::int <> 0 OR (v2 ->> 'n')::int <> 0 THEN RAISE EXCEPTION 't_implicite FAIL: ni / fl vad vederea % %', v, v2; END IF;
  -- o carte NOUA pe transgaz v1 (ed, P5): configuratia din v2, motivul cu versiunea implicitelor, implicite_versiune = 2; regulile cu motivul profilului
  sql := pg_temp.pv_creeaza(k::text, pg_temp.pv_v('pv')::text, pg_temp.pv_v('p5')::text, pg_temp.pv_v('t1')::text, 'DRY cartea pe transgaz');
  v := pg_temp.pv_j('ed', sql) -> 'r';
  c := (v ->> 'carte_id')::bigint;
  IF c IS NULL OR (v ->> 'configuratie_versiune')::int IS DISTINCT FROM 1 OR (v ->> 'reguli_versiune')::int IS DISTINCT FROM 1 OR (v ->> 'implicite_versiune')::int IS DISTINCT FROM 2
     OR v ->> 'motiv' IS DISTINCT FROM 'implicitele profilului transgaz v1' OR v ->> 'configuratie_lipsa' IS NOT NULL OR v ->> 'reguli_lipsa' IS NOT NULL THEN
    RAISE EXCEPTION 't_implicite FAIL: rezultatul crearii %', v;
  END IF;
  SELECT to_jsonb(x) INTO v2 FROM public.ctc_carte_configuratii x WHERE x.id = (v ->> 'configuratie_id')::bigint;
  IF v2 IS NULL OR (v2 ->> 'carte_id')::bigint IS DISTINCT FROM c OR v2 ->> 'stare' IS DISTINCT FROM 'activa' OR (v2 ->> 'versiune')::int IS DISTINCT FROM 1
     OR v2 ->> 'motiv' IS DISTINCT FROM 'implicitele profilului transgaz v1 (implicite v2)' OR (v2 ->> 'creat_de')::uuid IS DISTINCT FROM pg_temp.pv_u('ed')
     OR v2 ->> 'locul_probelor' IS DISTINCT FROM 'intercalate' OR v2 ->> 'cuplari_dupa_proba_finala' IS DISTINCT FROM 'da' OR v2 ->> 'inchidere_dupa_proba_finala' IS DISTINCT FROM 'da'
     OR v2 -> 'numerotare' <> '{"pvv": "fara_numar", "pvla": "serie_comuna_proiect_volum", "pvrc": "serie_comuna_proiect_volum", "decizie": "dezactivat", "fd_proba": "registrul_constructorului", "pv_proba": "serie_comuna_proiect_volum", "buletin_vt": "numerotare_proprie", "tabel_sudura": "numerotare_proprie"}'::jsonb
     OR v2 -> 'volume' <> '["conducta"]'::jsonb
     OR (SELECT count(*) FROM jsonb_each_text(v2) e WHERE e.key IN ('plansa_pvla', 'forma_tabel_sudura', 'locul_etalonarilor', 'isc_pe_fd', 'informare_autoritati', 'pachet_proba', 'pachet_lansare') AND e.value = 'necunoscut') <> 7 THEN
    RAISE EXCEPTION 't_implicite FAIL: configuratia v1 din implicitele v2 %', v2;
  END IF;
  SELECT to_jsonb(x) INTO v2 FROM public.ctc_pvla_reguli x WHERE x.id = (v ->> 'reguli_id')::bigint;
  IF v2 IS NULL OR v2 ->> 'motiv' IS DISTINCT FROM 'implicitele profilului transgaz v1' OR (v2 ->> 'carte_id')::bigint IS DISTINCT FROM c THEN
    RAISE EXCEPTION 't_implicite FAIL: regulile v1 %', v2;
  END IF;
  v2 := pg_temp.pv_j('ed', format('SELECT configuratie_versiune, profil_cod, profil_versiune, setari_necunoscute FROM public.v_ctc_carte_schelet WHERE carte_id = %s', c));
  IF v2 IS DISTINCT FROM '{"profil_cod": "transgaz", "profil_versiune": 1, "configuratie_versiune": 1, "setari_necunoscute": 7}'::jsonb THEN
    RAISE EXCEPTION 't_implicite FAIL: vederea scheletului %', v2;
  END IF;
  -- retry = acelasi rezultat (cu implicite_versiune), nimic scris
  v_amp := pg_temp.pv_amp();
  IF pg_temp.pv_j('ed', sql) -> 'r' IS DISTINCT FROM v OR pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_implicite FAIL: retry'; END IF;
  -- dryy (DOAR v1, alte valori) → implicite v1 (grupate / nu / {conducta, constructii}); dryz (v1 + v2 + v3) → v3 (locul probelor necunoscut); dryx → fara
  v2 := pg_temp.pv_j('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, pg_temp.pv_v('pvy')::text, pg_temp.pv_v('p7')::text, pg_temp.pv_v('t1')::text, 'DRY cartea dryy')) -> 'r';
  IF (v2 ->> 'implicite_versiune')::int IS DISTINCT FROM 1 OR (v2 ->> 'configuratie_versiune')::int IS DISTINCT FROM 1
     OR (SELECT k.locul_probelor || '|' || k.cuplari_dupa_proba_finala || '|' || array_to_string(k.volume, ',') || '|' || k.motiv FROM public.ctc_carte_configuratii k WHERE k.id = (v2 ->> 'configuratie_id')::bigint)
        IS DISTINCT FROM 'grupate|nu|conducta,constructii|implicitele profilului dryy v1 (implicite v1)' THEN
    RAISE EXCEPTION 't_implicite FAIL: dryy %', v2;
  END IF;
  v2 := pg_temp.pv_j('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, pg_temp.pv_v('pvz')::text, pg_temp.pv_v('p8')::text, pg_temp.pv_v('t1')::text, 'DRY cartea dryz')) -> 'r';
  IF (v2 ->> 'implicite_versiune')::int IS DISTINCT FROM 3
     OR (SELECT k.locul_probelor || '|' || k.motiv FROM public.ctc_carte_configuratii k WHERE k.id = (v2 ->> 'configuratie_id')::bigint) IS DISTINCT FROM 'necunoscut|implicitele profilului dryz v1 (implicite v3)' THEN
    RAISE EXCEPTION 't_implicite FAIL: dryz %', v2;
  END IF;
  v2 := pg_temp.pv_j('ed', pg_temp.pv_creeaza(gen_random_uuid()::text, pg_temp.pv_v('pvx')::text, pg_temp.pv_v('p9')::text, pg_temp.pv_v('t1')::text, 'DRY cartea dryx')) -> 'r';
  IF v2 ->> 'configuratie_lipsa' IS DISTINCT FROM 'profil_fara_implicite' OR v2 ->> 'implicite_versiune' IS NOT NULL OR NOT (v2 ? 'implicite_versiune') THEN
    RAISE EXCEPTION 't_implicite FAIL: dryx %', v2;
  END IF;
  -- cartile de dinainte (C1..C6, fara schelet) nu primesc nimic (D15)
  IF (SELECT count(*) FROM public.ctc_carte_configuratii k WHERE k.carte_id IN (pg_temp.pv_v('c1'), pg_temp.pv_v('c2'), pg_temp.pv_v('c3'), pg_temp.pv_v('c4'), pg_temp.pv_v('c5'), pg_temp.pv_v('c6'))) <> 0 THEN
    RAISE EXCEPTION 't_implicite FAIL: cartile existente au primit configuratie';
  END IF;
  RAISE NOTICE 'DRY 20270206a t_implicite OK';
END $t$;

-- ─── t_checklist ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v jsonb; v2 jsonb; v_amp text; c bigint := pg_temp.pv_v('c1'); n0 integer;
BEGIN
  SELECT count(*) INTO n0 FROM public.ctc_documente_carte d WHERE d.carte_id = c;
  IF n0 <> 0 THEN RAISE EXCEPTION 't_checklist FAIL: C1 nu porneste goala (%)', n0; END IF;
  -- ed completeaza C1 cu cele 4 randuri calculate de mana: toate inserate, continutul din TEMPLATE, status lipsa, sursa upload, ids = 4 intregi
  v := pg_temp.pv_j('ed', pg_temp.pv_compl(c::text, pg_temp.pv_c1()::text)) -> 'r';
  IF (v ->> 'inserate')::int IS DISTINCT FROM 4 OR (v ->> 'cerute')::int IS DISTINCT FROM 4 OR (v ->> 'existente_template')::int IS DISTINCT FROM 4 OR (v ->> 'carte_id')::bigint IS DISTINCT FROM c
     OR jsonb_typeof(v -> 'ids') IS DISTINCT FROM 'array' OR jsonb_array_length(v -> 'ids') <> 4
     OR (SELECT count(*) FROM jsonb_array_elements(v -> 'ids') e WHERE jsonb_typeof(e) <> 'number' OR (e #>> '{}') !~ '^[1-9][0-9]{0,17}$') <> 0
     OR (SELECT count(*) FROM jsonb_object_keys(v)) <> 5 THEN
    RAISE EXCEPTION 't_checklist FAIL: completarea C1 %', v;
  END IF;
  SELECT jsonb_agg(jsonb_build_object('p', d.template_pozitie_id, 'tr', d.tronson, 'cat', d.categorie, 'den', d.denumire_document, 'o', d.ordine, 'ob', d.obligatoriu, 'st', d.status, 'su', d.sursa, 'b', d.fisier_bucket, 'np', d.nr_pozitie) ORDER BY d.ordine)
    INTO v2 FROM public.ctc_documente_carte d WHERE d.carte_id = c;
  IF v2 IS DISTINCT FROM jsonb_build_array(
       jsonb_build_object('p', pg_temp.pv_v('pg'), 'tr', NULL, 'cat', 'Autorizații & avize', 'den', 'DRY pozitia generala', 'o', 10000, 'ob', true, 'st', 'lipsa', 'su', 'upload', 'b', 'ctc-documente', 'np', NULL),
       jsonb_build_object('p', pg_temp.pv_v('pt'), 'tr', 'T1', 'cat', 'PVLA lucrări ascunse', 'den', 'DRY pozitia pe tronson', 'o', 600010, 'ob', true, 'st', 'lipsa', 'su', 'upload', 'b', 'ctc-documente', 'np', NULL),
       jsonb_build_object('p', pg_temp.pv_v('pp'), 'tr', 'Probă · rezistență', 'cat', 'Probe presiune', 'den', 'DRY pozitia pe proba', 'o', 800020, 'ob', true, 'st', 'lipsa', 'su', 'upload', 'b', 'ctc-documente', 'np', NULL),
       jsonb_build_object('p', pg_temp.pv_v('po'), 'tr', NULL, 'cat', 'As-Built / scheme', 'den', 'DRY pozitia optionala', 'o', 930000, 'ob', false, 'st', 'lipsa', 'su', 'upload', 'b', 'ctc-documente', 'np', NULL)) THEN
    RAISE EXCEPTION 't_checklist FAIL: randurile C1 %', v2;
  END IF;
  -- retry identic = 0 inserate, nimic scris; o cerere cu chei in plus (continut din client) = 22023, nimic scris
  v_amp := pg_temp.pv_amp();
  v := pg_temp.pv_j('ed', pg_temp.pv_compl(c::text, pg_temp.pv_c1()::text)) -> 'r';
  IF (v ->> 'inserate')::int IS DISTINCT FROM 0 OR (v ->> 'existente_template')::int IS DISTINCT FROM 4 OR jsonb_array_length(v -> 'ids') <> 0 OR pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN
    RAISE EXCEPTION 't_checklist FAIL: retry %', v;
  END IF;
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl(c::text, jsonb_build_array(pg_temp.pv_rand('pg', NULL, 10000) || '{"denumire_document": "DRY hack"}'::jsonb)::text), '22023');
  -- o pozitie stearsa de mana (ed, politica permite) → completarea reinsereaza DOAR pe ea
  PERFORM pg_temp.pv_ca('ed');
  DELETE FROM public.ctc_documente_carte d WHERE d.carte_id = c AND d.template_pozitie_id = pg_temp.pv_v('pt');
  PERFORM pg_temp.pv_postgres();
  v := pg_temp.pv_j('ed', pg_temp.pv_compl(c::text, pg_temp.pv_c1()::text)) -> 'r';
  IF (v ->> 'inserate')::int IS DISTINCT FROM 1 OR (v ->> 'existente_template')::int IS DISTINCT FROM 4
     OR (SELECT count(*) FROM public.ctc_documente_carte d WHERE d.carte_id = c AND d.template_pozitie_id = pg_temp.pv_v('pt') AND d.tronson = 'T1' AND d.id = (v -> 'ids' ->> 0)::bigint) <> 1 THEN
    RAISE EXCEPTION 't_checklist FAIL: reinserarea pozitiei sterse %', v;
  END IF;
  -- refuzurile 22023 (nimic scris): pozitia altui template, unitate straina, nerepetabila cu unitate, dubluri in cerere, forma gresita (nu e lista, element
  -- fara chei, id text, ordine negativa / zecimala / prea mare, tronson gol / cu caracter de control, peste 5000), carte fara template
  v_amp := pg_temp.pv_amp();
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl(c::text, jsonb_build_array(pg_temp.pv_rand('pa', NULL, 10000))::text), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl(c::text, jsonb_build_array(pg_temp.pv_rand('pt', 'Mal stâng', 601010))::text), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl(c::text, jsonb_build_array(pg_temp.pv_rand('pg', 'T1', 10000))::text), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl(c::text, jsonb_build_array(pg_temp.pv_rand('pt', 'T1', 600010), pg_temp.pv_rand('pt', 'T1', 600011))::text), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl(c::text, jsonb_build_array(pg_temp.pv_rand('pg', NULL, 10000), pg_temp.pv_rand('pg', NULL, 10001))::text), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl(c::text, '{"template_pozitie_id": 1}'), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl(c::text, '[{"template_pozitie_id": 1, "ordine": 1}]'), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl(c::text, format('[{"template_pozitie_id": "%s", "tronson": null, "ordine": 1}]', pg_temp.pv_v('pg'))), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl(c::text, format('[{"template_pozitie_id": %s, "tronson": null, "ordine": -1}]', pg_temp.pv_v('pg'))), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl(c::text, format('[{"template_pozitie_id": %s, "tronson": null, "ordine": 1.5}]', pg_temp.pv_v('pg'))), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl(c::text, format('[{"template_pozitie_id": %s, "tronson": null, "ordine": 1000000000}]', pg_temp.pv_v('pg'))), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl(c::text, format('[{"template_pozitie_id": %s, "tronson": "", "ordine": 1}]', pg_temp.pv_v('pt'))), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl(c::text, format('[{"template_pozitie_id": %s, "tronson": "T1\t", "ordine": 1}]', pg_temp.pv_v('pt'))), '22023');
  -- o lista goala e acceptata (0 cerute, 0 inserate, nimic scris)
  v := pg_temp.pv_j('ed', pg_temp.pv_compl(c::text, '[]')) -> 'r';
  IF (v ->> 'cerute')::int IS DISTINCT FROM 0 OR (v ->> 'inserate')::int IS DISTINCT FROM 0 OR (v ->> 'existente_template')::int IS DISTINCT FROM 4 THEN RAISE EXCEPTION 't_checklist FAIL: lista goala %', v; END IF;
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl(c::text, (SELECT jsonb_agg(pg_temp.pv_rand('pg', NULL, g))::text FROM generate_series(1, 5001) g)), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl(pg_temp.pv_v('c4')::text, jsonb_build_array(pg_temp.pv_rand('pg', NULL, 10000))::text), '22023');
  PERFORM pg_temp.pv_refuza('ed', pg_temp.pv_compl('-1', pg_temp.pv_c1()::text), '42501');
  IF pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_checklist FAIL: refuzurile au scris ceva'; END IF;
  -- inserarea DIRECTA a unei dubluri pe C1 (ed) = 23505 pe indexul unic, cu numele lui
  IF pg_temp.pv_mesaj('ed', format('INSERT INTO public.ctc_documente_carte (carte_id, template_pozitie_id, tronson, categorie, denumire_document, ordine) VALUES (%s, %s, %L, %L, %L, 800020)',
                                   c, pg_temp.pv_v('pp'), 'Probă · rezistență', 'Probe presiune', 'DRY dublura')) NOT LIKE '23505: %ctc_documente_carte_template_unitate_uq%' THEN
    RAISE EXCEPTION 't_checklist FAIL: dublura directa nu pica pe indexul unic';
  END IF;
  IF pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_checklist FAIL: dublura directa a scris ceva'; END IF;
  RAISE NOTICE 'DRY 20270206a t_checklist OK';
END $t$;

-- ─── t_in_timpul (clasa 20270130b r6): accesul la proiect retras DUPA verificarea de la inceput, cat cererea asteapta. Doua cazuri:
--     stare = raspunsul diferentiat de dupa PRE (22023: unitate straina) — accesul dispare dupa apelul 1 (PRE) → 42501 generic;
--     final = cererea ar REUSI (randuri noi pe C5) — accesul dispare inaintea ultimului apel (FINAL), dupa scriere → 42501 generic, nimic scris.
--     Martorul (fara injectie) = raspunsul diferentiat, respectiv reusita; cu injectie = EXACT „42501: <mesajul generic>”, NIMIC scris si functia de acces
--     chemata si DUPA limita. Injectie DOAR aici, intr-un SAVEPOINT intors la final; numaratoarea intr-o secventa temporara.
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
DECLARE r record; v text; v_amp text; n_martor bigint; c5 bigint := pg_temp.pv_v('c5');
  m_gen constant text := 'ctc: completarea checklist-ului cere accesul la modulul CTC (cărțile tehnice) și la proiectul cărții';
  q_martor text := pg_temp.pv_compl(pg_temp.pv_v('c5')::text, jsonb_build_array(pg_temp.pv_rand('pg', NULL, 10000))::text);
  q_final text := pg_temp.pv_compl(pg_temp.pv_v('c5')::text, jsonb_build_array(pg_temp.pv_rand('pt', 'T1', 600010), pg_temp.pv_rand('po', NULL, 930000))::text);
  q_stare text := pg_temp.pv_compl(pg_temp.pv_v('c5')::text, jsonb_build_array(pg_temp.pv_rand('pt', 'Mal stâng', 601010))::text);
BEGIN
  -- numarul apelurilor functiei de acces intr-o completare completa (martor pe C5, REUSESTE si scrie un rand): limita = n - 1 → doar FINAL spune „nu”
  PERFORM setval('pg_temp.dry_in_timpul_n', 1, false);
  PERFORM set_config('dry.limita_acces', '1000000', true);
  v := pg_temp.pv_mesaj('ed', q_martor);
  IF v <> 'ok' OR (SELECT count(*) FROM public.ctc_documente_carte d WHERE d.carte_id = c5) <> 1 THEN RAISE EXCEPTION 't_in_timpul FAIL: martorul a dat „%”', v; END IF;
  SELECT last_value INTO n_martor FROM pg_temp.dry_in_timpul_n;
  IF n_martor < 2 THEN RAISE EXCEPTION 't_in_timpul FAIL: martorul a chemat functia de acces doar % ori', n_martor; END IF;
  FOR r IN SELECT * FROM (VALUES
      ('stare', 1, '22023', '%nu e a cărții%', q_stare),
      ('final', (n_martor - 1)::int, 'ok', 'ok', q_final)
    ) x(caz, n, cod_martor, msg_martor, sql) LOOP
    v_amp := pg_temp.pv_amp();
    IF r.cod_martor <> 'ok' THEN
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
      IF v <> 'ok' OR pg_temp.pv_amp() IS NOT DISTINCT FROM v_amp OR (SELECT count(*) FROM public.ctc_documente_carte d WHERE d.carte_id = c5) <> 3 THEN
        RAISE EXCEPTION 't_in_timpul FAIL: % (martor dupa) a dat „%” sau nu a scris cele 2 randuri', r.caz, v;
      END IF;
    END IF;
  END LOOP;
  RAISE NOTICE 'DRY 20270206a t_in_timpul OK';
END $t$;
ROLLBACK TO SAVEPOINT dry_in_timpul;
RELEASE SAVEPOINT dry_in_timpul;

DO $t$ BEGIN RAISE NOTICE 'DRY 20270206a TOTUL OK'; END $t$;
ROLLBACK;
