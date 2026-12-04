-- DRY 20270131a_ctc_pvla_catalog: se ruleaza DUPA 20270131a, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_ctc_pvla_catalog_local.mjs). Nimic nu ramane scris.
-- Conturi, angajati, proiecte, carti, configuratii, decizii HR si rubrica CTC SINTETICE (create aici, in tranzactie). Fara nume reale.
-- Conturile: ed = ctc editor (fara angajat), vw = ctc viewer, ni = fara modulul ctc, rs = ctc editor RESTRANS in Executie la P2, ct = ctc editor + responsabil
--   CTC in rubrica (titular „ctc”), rt = ctc viewer + RTE pe P1 (decizie HR emisa), mp = ctc viewer + managerul de proiect al P1.
-- Fiecare pas ruleaza ca rolul authenticated cu JWT-ul contului (ambele surse), verificat la fiecare pas: auth.uid(), current_user, rol fara BYPASSRLS.
-- Valorile asteptate vin din contract (docs/ctc/S4_PVLA.md §1.2-§1.3, §2.1-§2.3, §4; deciziile owner-ului din 03.12.2026), scrise de mana aici (L25).
--   t_drept      vw citeste catalogul, scrierea = 42501; ni: 42501 la scriere, 0 randuri la citire (RLS); rs: cartea P1 = 42501, acelasi mesaj ca o carte
--                inexistenta (fara oracol); fara JWT = 42501; scrierea directa in tabele = 42501; anon fara SELECT / EXECUTE; rolurile contului (rolurile_mele)
--   t_catalog    22 de faze, pasii pe lanturi (F 10, L 8, T 14, U 1, alte 1), ordinea reala F, patul conditionat de regula, LANSARE = 4.15, obiectul tub pe
--                lantul T, fazele propuse de_confirmat, BM-urile, „P sondaj”, regulile implicite = deciziile owner-ului, modelul PCCVI (47 de randuri, 4.23 FD,
--                proba cu ISC partial), derivarea lantului din tip + metoda S6, textele modelului valide fata de catalog
--   t_reguli     fara configuratie = 23514; carte fara proiect = 23514; v1 cu implicitele; identica = 23505; CAS gresit = 40001; retry = acelasi rand; alta
--                cerere pe cheie = CT409; setari invalide = 22023 (toleranta cu 3 zecimale, data la „interzis”, cheie lipsa, valoare straina); v2 = v1 inlocuita;
--                UPDATE direct = 23514
--   t_texte      ed (fara rol CTC) propune = 42501; ct propune = propus v1 (campurile calculate); a doua versiune in lucru = 23505; acolade gresite / camp
--                strain fazei / pas in afara catalogului = 22023; ct confirma ca RTE = 42501; rt confirma; rt aproba = 42501; mp aproba; v2 → v1 inlocuit;
--                CAS pe stare = 40001; respingere fara motiv = 22023; respingere de rt la propus; UPDATE direct al continutului / tranzitie sarita = 23514; DELETE = 23514
--   t_pccvi      preluarea modelului (47 extrase cu coloane; a doua = 0 noi, 47 existente; retry = acelasi rezultat); coloanele: CAS, identice = 23505, invalide =
--                22023; amprenta: carte confirmata ramane „confirmat” fara coloane, devine „schimbat” cu coloane, reconfirmata = „confirmat”; legaturile: leaga,
--                dubla = 23505, randul altei carti = 23514, pas strain = 22023, retragere fara motiv = 22023, retragere, a doua = 23514
--   t_citire     rs vede doar cartea P2 (texte / reguli / legaturi), vw vede ambele; cheile de intentie doar ale contului
--   t_reincercare cerere reusita → accesul la proiect retras → aceeasi cerere (aceeasi cheie) = 42501; fara oracol pe parametri invalizi; jurnalul cheilor
--   t_in_timpul  (review r10 P1, pe clasa) accesul retras DUPA verificarea de la inceput, cat cererea asteapta: pentru fiecare din cele 6 RPC-uri incadrate,
--                cheia folosita pentru alta cerere (CT409), raspunsul diferentiat de dupa lock (40001 / 23505 / 23514) si cererea care ar reusi (FINAL) =
--                EXACT 42501 cu mesajul generic, nimic dezvaluit, nimic scris (nici cheia); martorul fara injectie = raspunsul diferentiat / reusita
-- NUMARATORILE sunt limitate la cartile sintetice ale dry-run-ului. FIXTURI: coloanele si constrangerile PRODUCTIEI cunoscute (employees.department NOT NULL,
--   profiles.role explicit, app_modules, cod_intern UNIQUE, hr_decizii 20261018a). Daca pe clona apare alta constrangere, se completeaza DOAR blocul FIXTURI.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $fix$
DECLARE u uuid; m text; n text; e bigint; v_p1 bigint; v_p2 bigint; v_p3 bigint; v_p4 bigint; v_x bigint; v_emp bigint[] := '{}'; k integer; v_dep boolean;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'DRY 20270131a PRECONDITIE: se ruleaza ca postgres (acum %)', current_user; END IF;
  IF nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL OR nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'DRY 20270131a PRECONDITIE: sesiune proaspata (fara JWT setat inainte)';
  END IF;
  IF to_regprocedure('public.fn_ctc_pvla_text_propune(uuid, bigint, text, text, text, text, text, text, text)') IS NULL OR to_regclass('public.ctc_pvla_faze') IS NULL THEN
    RAISE EXCEPTION 't_drept FAIL: migrarea 20270131a nu e aplicata (RPC-urile / tabelele lipsesc)';
  END IF;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true), ('executie', NULL, 'Executie', true, true)
    ON CONFLICT (key) DO NOTHING;
  -- angajatii sintetici: 1 = responsabil CTC (rubrica), 2 = RTE pe P1, 3 = managerul de proiect al P1
  v_dep := EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'employees' AND column_name = 'department');
  FOR k IN 1 .. 3 LOOP
    IF v_dep THEN
      EXECUTE 'INSERT INTO public.employees (name, department) VALUES ($1, $2) RETURNING id' INTO v_x USING 'ZZDRY0131A SINTETIC ' || k, 'dry-run 20270131a';
    ELSE
      INSERT INTO public.employees (name) VALUES ('ZZDRY0131A SINTETIC ' || k) RETURNING id INTO v_x;
    END IF;
    v_emp := v_emp || v_x;
  END LOOP;
  FOR u, m, n, e IN SELECT * FROM (VALUES ('f0000000-0000-4000-8000-0000000131a1'::uuid, 'ctc', 'editor', NULL::bigint),
                                          ('f0000000-0000-4000-8000-0000000131a2'::uuid, 'ctc', 'viewer', NULL),
                                          ('f0000000-0000-4000-8000-0000000131a3'::uuid, 'executie', 'admin', NULL),
                                          ('f0000000-0000-4000-8000-0000000131a4'::uuid, 'ctc', 'editor', NULL),
                                          ('f0000000-0000-4000-8000-0000000131a5'::uuid, 'ctc', 'editor', v_emp[1]),
                                          ('f0000000-0000-4000-8000-0000000131a6'::uuid, 'ctc', 'viewer', v_emp[2]),
                                          ('f0000000-0000-4000-8000-0000000131a7'::uuid, 'ctc', 'viewer', v_emp[3])) v LOOP
    INSERT INTO auth.users (id) VALUES (u) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.profiles (id, is_owner, role, can_access_ctc, employee_id) VALUES (u, false, 'teren', m = 'ctc', e) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES (u, m, n);
  END LOOP;
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-S4A-P1', 'DRY S4A PROIECT UNU', v_emp[3]) RETURNING id INTO v_p1;
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-S4A-P2', 'DRY S4A PROIECT DOI') RETURNING id INTO v_p2;
  -- o carte pe proiect (ctc_carti_proiect_unic): P3 = cartea fara configuratie, P4 = cartea PCCVI
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-S4A-P3', 'DRY S4A PROIECT TREI') RETURNING id INTO v_p3;
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-S4A-P4', 'DRY S4A PROIECT PATRU') RETURNING id INTO v_p4;
  PERFORM set_config('dry.p1', v_p1::text, true); PERFORM set_config('dry.p2', v_p2::text, true);
  -- rs: restrans in Executie la P2 (vede P2, nu P1)
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('f0000000-0000-4000-8000-0000000131a4', v_p2, 'editor');
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p1, 'DRY S4A carte unu') RETURNING id INTO v_x; PERFORM set_config('dry.c1', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p2, 'DRY S4A carte doi') RETURNING id INTO v_x; PERFORM set_config('dry.c2', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (NULL, 'DRY S4A carte fara proiect') RETURNING id INTO v_x; PERFORM set_config('dry.c0', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p3, 'DRY S4A carte fara configuratie') RETURNING id INTO v_x; PERFORM set_config('dry.c3', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p4, 'DRY S4A carte PCCVI') RETURNING id INTO v_x; PERFORM set_config('dry.c4', v_x::text, true);
  -- decizia HR a RTE-ului pe P1 (importata, ca proprietarul) si rubrica CTC (pe productie rubrica are si responsabilii reali: verificarile cer apartenenta)
  INSERT INTO public.hr_decizii_tipuri (cod, denumire, eticheta_functie, nivel, autorizatie_ceruta, rol_cod, unic_activ, camp_efect)
  VALUES ('RTE', 'DRY RTE', 'RTE', 'proiect', 'obligatorie', 'rte', true, 'rte_employee_id') ON CONFLICT (cod) DO NOTHING;
  INSERT INTO public.hr_decizii (origine, tip_cod, eticheta_functie, nivel, employee_id, proiect_id, an, numar, data_efect, stare, creat_de)
  VALUES ('import', 'RTE', 'RTE', 'proiect', v_emp[2], v_p1, 2099, 99311, DATE '2026-01-01', 'emisa', 'f0000000-0000-4000-8000-0000000131a1');
  INSERT INTO public.ctc_responsabili (employee_id, de_la, motiv, creat_de) VALUES (v_emp[1], DATE '2025-01-01', 'dry-run 20270131a', 'f0000000-0000-4000-8000-0000000131a1');
  RAISE NOTICE 'DRY 20270131a fixturi ok: P1 %, P2 %', v_p1, v_p2;
END $fix$;

CREATE FUNCTION pg_temp.pv_v(k text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT current_setting('dry.' || k)::bigint $f$;
CREATE FUNCTION pg_temp.pv_u(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE k WHEN 'ed' THEN 'f0000000-0000-4000-8000-0000000131a1' WHEN 'vw' THEN 'f0000000-0000-4000-8000-0000000131a2'
                WHEN 'ni' THEN 'f0000000-0000-4000-8000-0000000131a3' WHEN 'rs' THEN 'f0000000-0000-4000-8000-0000000131a4'
                WHEN 'ct' THEN 'f0000000-0000-4000-8000-0000000131a5' WHEN 'rt' THEN 'f0000000-0000-4000-8000-0000000131a6'
                WHEN 'mp' THEN 'f0000000-0000-4000-8000-0000000131a7' END::uuid $f$;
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
CREATE FUNCTION pg_temp.pv_setari(montaj text, data text, pat text, tol text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT format('{"montaj_echivalat_lansare": %s, "montaj_echivalat_pana_la": %s, "pat_cerut": %s, "restante_ciorne": "erp", "toleranta_lungime_pct": %s, "anunt_10_zile": "verificat", "serie_pvla": "continua_serie_istorica"}',
                to_json(montaj), coalesce(to_json(data)::text, 'null'), to_json(pat), tol)
$f$;

-- configuratiile cartilor c1 / c2 / c4 (profilul transgaz v1), ca ed
DO $cfg$
DECLARE c text;
BEGIN
  PERFORM pg_temp.pv_ca('ed');
  FOREACH c IN ARRAY ARRAY['c1', 'c2', 'c4'] LOOP
    PERFORM public.fn_ctc_config_noua(pg_temp.pv_v(c), (SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1),
      '{"plansa_pvla": "plansa_unitatii", "forma_tabel_sudura": "grupat_pe_echipe", "locul_probelor": "intercalate", "cuplari_dupa_proba_finala": "da", "inchidere_dupa_proba_finala": "da",
        "locul_etalonarilor": "langa_proba", "isc_pe_fd": "dupa_program_avizat", "informare_autoritati": "ceruta", "pachet_proba": "cerut", "pachet_lansare": "cerut",
        "numerotare": {"pvrc": "serie_comuna_proiect_volum", "pvla": "serie_comuna_proiect_volum", "pv_proba": "serie_comuna_proiect_volum", "fd_proba": "registrul_constructorului",
                       "pvv": "fara_numar", "tabel_sudura": "numerotare_proprie", "buletin_vt": "numerotare_proprie", "decizie": "dezactivat"}, "volume": ["conducta"]}'::jsonb, 'dry-run 20270131a');
  END LOOP;
  PERFORM pg_temp.pv_postgres();
END $cfg$;

-- ─── t_drept ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v jsonb; m1 text; m2 text; v_n bigint;
BEGIN
  v := pg_temp.pv_j('vw', 'SELECT count(*) AS n FROM public.ctc_pvla_faze');
  IF (v ->> 'n')::int < 22 THEN RAISE EXCEPTION 't_drept FAIL: viewer-ul nu vede catalogul (%)', v; END IF;
  v := pg_temp.pv_j('ni', 'SELECT (SELECT count(*) FROM public.ctc_pvla_faze) + (SELECT count(*) FROM public.ctc_pvla_lanturi) + (SELECT count(*) FROM public.ctc_pccvi_model) AS n');
  IF (v ->> 'n')::int <> 0 THEN RAISE EXCEPTION 't_drept FAIL: contul fara modulul ctc vede catalogul (%)', v; END IF;
  PERFORM pg_temp.pv_refuza('vw', format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, NULL, %L::jsonb, %L)', pg_temp.pv_v('c1'),
    pg_temp.pv_setari('interzis', NULL, 'nu', '"necunoscut"'), 'x'), '42501');
  PERFORM pg_temp.pv_refuza('ni', format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, NULL, %L::jsonb, %L)', pg_temp.pv_v('c1'),
    pg_temp.pv_setari('interzis', NULL, 'nu', '"necunoscut"'), 'x'), '42501');
  PERFORM pg_temp.pv_refuza('fara_jwt', format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, NULL, %L::jsonb, %L)', pg_temp.pv_v('c1'),
    pg_temp.pv_setari('interzis', NULL, 'nu', '"necunoscut"'), 'x'), '42501');
  -- rs: cartea P1 (proiect nepermis) = acelasi mesaj ca o carte inexistenta
  m1 := pg_temp.pv_mesaj('rs', format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, NULL, %L::jsonb, %L)', pg_temp.pv_v('c1'), pg_temp.pv_setari('interzis', NULL, 'nu', '"necunoscut"'), 'x'));
  m2 := pg_temp.pv_mesaj('rs', format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, NULL, %L::jsonb, %L)', -1, pg_temp.pv_setari('interzis', NULL, 'nu', '"necunoscut"'), 'x'));
  IF m1 IS DISTINCT FROM m2 OR m1 NOT LIKE '42501:%' THEN RAISE EXCEPTION 't_drept FAIL: oracol (% / %)', m1, m2; END IF;
  -- scrierea directa in tabele (fara INSERT / UPDATE pentru clienti)
  PERFORM pg_temp.pv_refuza('ed', format('INSERT INTO public.ctc_pvla_reguli (carte_id, proiect_id, versiune, stare, montaj_echivalat_lansare, pat_cerut, restante_ciorne, anunt_10_zile, serie_pvla, motiv, creat_de) VALUES (%s, %s, 1, %L, %L, %L, %L, %L, %L, %L, %L)',
    pg_temp.pv_v('c1'), pg_temp.pv_v('p1'), 'activa', 'interzis', 'nu', 'erp', 'verificat', 'serie_noua', 'x', pg_temp.pv_u('ed')), '42501');
  PERFORM pg_temp.pv_refuza('ed', 'UPDATE public.ctc_pvla_faze SET denumire = denumire', '42501');
  PERFORM pg_temp.pv_refuza('ed', format('INSERT INTO public.ctc_pccvi_coloane (rand_id, carte_id, sondaj_proiectant, isc_participa, granularitate, versiune, actualizat_de) VALUES (1, %s, %L, %L, %L, 1, %L)',
    pg_temp.pv_v('c1'), 'nu', 'nu', 'lot', pg_temp.pv_u('ed')), '42501');
  -- rolurile contului (flag-uri calculate de server, aceleasi reguli ca RPC-urile)
  v := pg_temp.pv_j('ct', format('SELECT public.fn_ctc_pvla_rolurile_mele(%s) AS r', pg_temp.pv_v('c1'))) -> 'r';
  IF v IS DISTINCT FROM '{"ctc": true, "mp": false, "rte": false, "proiect": true, "scriere": true}'::jsonb THEN RAISE EXCEPTION 't_drept FAIL: rolurile ct %', v; END IF;
  v := pg_temp.pv_j('rt', format('SELECT public.fn_ctc_pvla_rolurile_mele(%s) AS r', pg_temp.pv_v('c1'))) -> 'r';
  IF v IS DISTINCT FROM '{"ctc": false, "mp": false, "rte": true, "proiect": true, "scriere": false}'::jsonb THEN RAISE EXCEPTION 't_drept FAIL: rolurile rt %', v; END IF;
  v := pg_temp.pv_j('mp', format('SELECT public.fn_ctc_pvla_rolurile_mele(%s) AS r', pg_temp.pv_v('c1'))) -> 'r';
  IF v IS DISTINCT FROM '{"ctc": false, "mp": true, "rte": false, "proiect": true, "scriere": false}'::jsonb THEN RAISE EXCEPTION 't_drept FAIL: rolurile mp %', v; END IF;
  v := pg_temp.pv_j('ed', format('SELECT public.fn_ctc_pvla_rolurile_mele(%s) AS r', pg_temp.pv_v('c1'))) -> 'r';
  IF v IS DISTINCT FROM '{"ctc": false, "mp": false, "rte": false, "proiect": true, "scriere": true}'::jsonb THEN RAISE EXCEPTION 't_drept FAIL: rolurile ed %', v; END IF;
  -- RTE-ul pe P1 nu e RTE pe P2; rs nu vede cartea P1
  v := pg_temp.pv_j('rt', format('SELECT public.fn_ctc_pvla_rolurile_mele(%s) AS r', pg_temp.pv_v('c2'))) -> 'r';
  IF (v ->> 'rte')::boolean THEN RAISE EXCEPTION 't_drept FAIL: RTE-ul P1 apare RTE pe P2 %', v; END IF;
  PERFORM pg_temp.pv_refuza('rs', format('SELECT public.fn_ctc_pvla_rolurile_mele(%s)', pg_temp.pv_v('c1')), '42501');
  RAISE NOTICE 'DRY 20270131a t_drept OK';
END $t$;

-- ─── t_catalog (valorile din contract, scrise de mana) ─────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v_pv bigint; v text;
BEGIN
  SELECT v2.id INTO v_pv FROM public.ctc_profil_versiuni v2 JOIN public.ctc_profiluri p ON p.id = v2.profil_id WHERE p.cod = 'transgaz' AND v2.versiune = 1;
  IF (SELECT count(*) FROM public.ctc_pvla_faze WHERE profil_versiune_id = v_pv) <> 22 THEN RAISE EXCEPTION 't_catalog FAIL: 22 de faze'; END IF;
  SELECT string_agg(lant || ':' || n, ',' ORDER BY lant) INTO v FROM (SELECT lant, count(*) AS n FROM public.ctc_pvla_lanturi WHERE profil_versiune_id = v_pv GROUP BY lant) x;
  IF v IS DISTINCT FROM 'alte:1,fir_curent:10,subtr_lest:8,subtr_tub:14,traversare_utilitate:1' THEN RAISE EXCEPTION 't_catalog FAIL: pasii pe lanturi %', v; END IF;
  SELECT string_agg(faza_cod, '>' ORDER BY ordine) INTO v FROM public.ctc_pvla_lanturi WHERE profil_versiune_id = v_pv AND lant = 'fir_curent';
  IF v IS DISTINCT FROM 'CULOAR>MONTAJ_FIR>CURATARE_SUDURI>IZOLARE_SUDURI>SANT>PAT>LANSARE>MONTAJ_CURBA>ASTUPARE>REDARE_TEREN' THEN RAISE EXCEPTION 't_catalog FAIL: ordinea F %', v; END IF;
  SELECT string_agg(faza_cod || '/' || obiect, '>' ORDER BY ordine) INTO v FROM public.ctc_pvla_lanturi WHERE profil_versiune_id = v_pv AND lant = 'subtr_lest';
  IF v IS DISTINCT FROM 'SANT/conducta>PAT/conducta>SUBTR_MONTAJ/conducta>CURATARE_SUDURI/conducta>IZOLARE_SUDURI/conducta>LEST_BETON/conducta>LANSARE_TRAGERE/conducta>ASTUPARE/conducta' THEN
    RAISE EXCEPTION 't_catalog FAIL: ordinea L %', v;
  END IF;
  -- lantul T: curatarea / izolarea sudurilor TUBULUI inaintea montajului conductei (obiectul face parte din identitate)
  SELECT string_agg(faza_cod || '/' || obiect, '>' ORDER BY ordine) INTO v FROM public.ctc_pvla_lanturi WHERE profil_versiune_id = v_pv AND lant = 'subtr_tub' AND ordine <= 90;
  IF v IS DISTINCT FROM 'SANT/conducta>SUBTR_GROPI_POZITIE/conducta>SUBTR_MONTAJ_TUB/tub_protectie>CURATARE_SUDURI/tub_protectie>IZOLARE_SUDURI/tub_protectie>SUBTR_MONTAJ/conducta>CURATARE_SUDURI/conducta>IZOLARE_SUDURI/conducta>SUBTR_INTRODUCERE/conducta' THEN
    RAISE EXCEPTION 't_catalog FAIL: ordinea T %', v;
  END IF;
  -- decizia 3: patul conditionat de regula (pe fir doar la F_si_L; la lest F_si_L sau doar_L)
  IF (SELECT obligativitate || ':' || conditie FROM public.ctc_pvla_lanturi WHERE profil_versiune_id = v_pv AND lant = 'fir_curent' AND faza_cod = 'PAT') IS DISTINCT FROM 'conditionat:pat_pe_fir'
     OR (SELECT obligativitate || ':' || conditie FROM public.ctc_pvla_lanturi WHERE profil_versiune_id = v_pv AND lant = 'subtr_lest' AND faza_cod = 'PAT') IS DISTINCT FROM 'conditionat:pat_pe_lest'
     OR public.fn_ctc_pvla_optiuni() -> 'conditii' -> 'pat_pe_fir' IS DISTINCT FROM '["F_si_L"]'::jsonb
     OR public.fn_ctc_pvla_optiuni() -> 'conditii' -> 'pat_pe_lest' IS DISTINCT FROM '["F_si_L", "doar_L"]'::jsonb
     OR EXISTS (SELECT 1 FROM public.ctc_pvla_lanturi WHERE profil_versiune_id = v_pv AND lant = 'subtr_tub' AND faza_cod = 'PAT') THEN
    RAISE EXCEPTION 't_catalog FAIL: patul (decizia 3)';
  END IF;
  -- PCCVI: lansarea = 4.15 pe fiecare portiune lansata; sant L = 4.4 + 4.26 cu P sondaj; izolarea = 4.7 cu P sondaj; BM-urile; propusele de_confirmat
  IF (SELECT pccvi_ref FROM public.ctc_pvla_lanturi WHERE profil_versiune_id = v_pv AND lant = 'fir_curent' AND faza_cod = 'LANSARE') IS DISTINCT FROM '{4.15}'::text[]
     OR (SELECT granularitate FROM public.ctc_pvla_faze WHERE profil_versiune_id = v_pv AND cod = 'LANSARE') IS DISTINCT FROM 'portiune_lansata'
     OR (SELECT pccvi_ref::text || roluri_sondaj::text FROM public.ctc_pvla_lanturi WHERE profil_versiune_id = v_pv AND lant = 'subtr_lest' AND faza_cod = 'SANT') IS DISTINCT FROM '{4.4,4.26}{proiectant}'
     OR (SELECT roluri_sondaj FROM public.ctc_pvla_lanturi WHERE profil_versiune_id = v_pv AND lant = 'fir_curent' AND faza_cod = 'SANT') IS DISTINCT FROM '{}'::text[]
     OR (SELECT roluri_sondaj FROM public.ctc_pvla_lanturi WHERE profil_versiune_id = v_pv AND lant = 'fir_curent' AND faza_cod = 'IZOLARE_SUDURI') IS DISTINCT FROM '{proiectant}'::text[]
     OR (SELECT bm_cerute FROM public.ctc_pvla_faze WHERE profil_versiune_id = v_pv AND cod = 'CURATARE_SUDURI') IS DISTINCT FROM '{rugozitate}'::text[]
     OR (SELECT bm_cerute FROM public.ctc_pvla_faze WHERE profil_versiune_id = v_pv AND cod = 'IZOLARE_SUDURI') IS DISTINCT FROM '{aderenta}'::text[]
     OR (SELECT string_agg(faza_cod || ':' || obligativitate, ',' ORDER BY faza_cod) FROM public.ctc_pvla_lanturi WHERE profil_versiune_id = v_pv
          AND faza_cod IN ('SUBTR_IZOLARE_TUB', 'SUBTR_ANOZI', 'SUBTR_CONTACT_TUB', 'SUBTR_FIBRA_CAMERETE', 'TRAVERSARE_UTILITATE', 'MONTAJ_FIR'))
        IS DISTINCT FROM 'MONTAJ_FIR:de_confirmat,SUBTR_ANOZI:de_confirmat,SUBTR_CONTACT_TUB:de_confirmat,SUBTR_FIBRA_CAMERETE:de_confirmat,SUBTR_IZOLARE_TUB:de_confirmat,TRAVERSARE_UTILITATE:de_confirmat'
     OR EXISTS (SELECT 1 FROM public.ctc_pvla_faze WHERE profil_versiune_id = v_pv AND (cod_formular <> 'il_029_001' OR roluri_semnatari <> '{ctc,sef_santier,rte,diriginte}'::text[])) THEN
    RAISE EXCEPTION 't_catalog FAIL: legaturile PCCVI / sondaj / BM / propuse';
  END IF;
  -- deciziile owner-ului (03.12.2026) ca implicite ale profilului
  IF (SELECT row(montaj_echivalat_lansare, montaj_echivalat_pana_la, pat_cerut, restante_ciorne, toleranta_lungime_pct, anunt_10_zile, serie_pvla)::text FROM public.ctc_pvla_reguli_implicite WHERE profil_versiune_id = v_pv)
     IS DISTINCT FROM '(permis_pana_la,2026-01-31,F_si_L,erp,,verificat,continua_serie_istorica)' THEN
    RAISE EXCEPTION 't_catalog FAIL: regulile implicite';
  END IF;
  -- modelul PCCVI: 47 de randuri; 4.23 faza determinanta cu I in program; probele cu ISC partial; 4.7 sondaj; 4.5 BM rugozitate; granularitatea necunoscuta
  IF (SELECT count(*) FROM public.ctc_pccvi_model WHERE profil_versiune_id = v_pv) <> 47
     OR (SELECT faza_determinanta::text || semnatari::text FROM public.ctc_pccvi_model WHERE profil_versiune_id = v_pv AND identificator = '4.23') IS DISTINCT FROM 'true{E,B,P,I}'
     OR (SELECT string_agg(isc_participa || ':' || granularitate, ',') FROM public.ctc_pccvi_model WHERE profil_versiune_id = v_pv AND identificator LIKE '5 %') IS DISTINCT FROM 'partial:proba,partial:proba'
     OR (SELECT sondaj_proiectant FROM public.ctc_pccvi_model WHERE profil_versiune_id = v_pv AND identificator = '4.7') IS DISTINCT FROM 'da'
     OR (SELECT bm_cerute FROM public.ctc_pccvi_model WHERE profil_versiune_id = v_pv AND identificator = '4.5') IS DISTINCT FROM '{rugozitate}'::text[]
     OR (SELECT count(*) FROM public.ctc_pccvi_model WHERE profil_versiune_id = v_pv AND granularitate <> 'necunoscut') <> 2 THEN
    RAISE EXCEPTION 't_catalog FAIL: modelul PCCVI';
  END IF;
  -- derivarea lantului (S6 tip + metoda); textele modelului valide fata de catalog
  IF public.fn_ctc_pvla_lant_subtraversare('lest', 'sapatura_deschisa') <> 'subtr_lest' OR public.fn_ctc_pvla_lant_subtraversare('tub_protectie', 'sapatura_deschisa') <> 'subtr_tub'
     OR public.fn_ctc_pvla_lant_subtraversare('fir_curent', 'sapatura_deschisa') <> 'fir_curent' OR public.fn_ctc_pvla_lant_subtraversare('tub_protectie', 'foraj_orizontal') <> 'necunoscut'
     OR public.fn_ctc_pvla_lant_subtraversare('necunoscut', 'sapatura_deschisa') <> 'necunoscut' OR public.fn_ctc_pvla_lant_subtraversare('lest', NULL) <> 'necunoscut'
     OR EXISTS (SELECT 1 FROM public.ctc_pvla_lanturi l WHERE l.profil_versiune_id = v_pv
                  AND public.fn_ctc_pvla_text_problema(l.profil_versiune_id, l.lant, l.faza_cod, l.obiect, l.titlu_model, l.concluzie_model, l.se_poate_model) IS NOT NULL) THEN
    RAISE EXCEPTION 't_catalog FAIL: derivarea lantului / textele modelului';
  END IF;
  -- catalogul nu se modifica / sterge nici de proprietar
  BEGIN
    UPDATE public.ctc_pvla_faze SET denumire = denumire || '.' WHERE profil_versiune_id = v_pv AND cod = 'PAT';
    RAISE EXCEPTION 't_catalog FAIL: catalogul s-a modificat' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  RAISE NOTICE 'DRY 20270131a t_catalog OK';
END $t$;

-- ─── t_reguli ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v jsonb; v2 jsonb; k uuid := 'd0000000-0000-4000-8000-000000013101'; s text := pg_temp.pv_setari('permis_pana_la', '2026-01-31', 'F_si_L', '"necunoscut"');
  sql text;
BEGIN
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, NULL, %L::jsonb, %L)', pg_temp.pv_v('c3'), s, 'x'), '23514');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, NULL, %L::jsonb, %L)', pg_temp.pv_v('c0'), s, 'x'), '23514');
  sql := format('SELECT * FROM public.fn_ctc_pvla_reguli_noua(%L::uuid, %s, NULL, %L::jsonb, %L)', k, pg_temp.pv_v('c1'), s, 'deciziile owner-ului 03.12');
  v := pg_temp.pv_j('ed', sql);
  IF v ->> 'versiune' <> '1' OR v ->> 'stare' <> 'activa' OR v ->> 'montaj_echivalat_pana_la' <> '2026-01-31' OR v ->> 'toleranta_lungime_pct' IS NOT NULL
     OR (v ->> 'proiect_id')::bigint <> pg_temp.pv_v('p1') OR (v ->> 'creat_de')::uuid <> pg_temp.pv_u('ed') THEN
    RAISE EXCEPTION 't_reguli FAIL: v1 %', v;
  END IF;
  v2 := pg_temp.pv_j('ed', sql);
  IF v2 ->> 'id' <> v ->> 'id' THEN RAISE EXCEPTION 't_reguli FAIL: retry = alt rand'; END IF;
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_reguli_noua(%L::uuid, %s, NULL, %L::jsonb, %L)', k, pg_temp.pv_v('c1'), s, 'alt motiv'), 'CT409');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, 1, %L::jsonb, %L)', pg_temp.pv_v('c1'), s, 'identica'), '23505');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, NULL, %L::jsonb, %L)', pg_temp.pv_v('c1'), pg_temp.pv_setari('interzis', NULL, 'doar_L', '5'), 'cas'), '40001');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, 1, %L::jsonb, %L)', pg_temp.pv_v('c1'), pg_temp.pv_setari('interzis', NULL, 'doar_L', '5.125'), 'x'), '22023');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, 1, %L::jsonb, %L)', pg_temp.pv_v('c1'), pg_temp.pv_setari('interzis', '2026-01-31', 'doar_L', '5'), 'x'), '22023');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, 1, %L::jsonb, %L)', pg_temp.pv_v('c1'), pg_temp.pv_setari('permis_pana_la', NULL, 'doar_L', '5'), 'x'), '22023');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, 1, %L::jsonb, %L)', pg_temp.pv_v('c1'), pg_temp.pv_setari('interzis', NULL, 'pe_tot', '5'), 'x'), '22023');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, 1, %L::jsonb, %L)', pg_temp.pv_v('c1'), '{"pat_cerut": "nu"}', 'x'), '22023');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, 1, %L::jsonb, %L)', pg_temp.pv_v('c1'), pg_temp.pv_setari('interzis', NULL, 'doar_L', '5'), '  '), '22023');
  v2 := pg_temp.pv_j('ed', format('SELECT * FROM public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, 1, %L::jsonb, %L)', pg_temp.pv_v('c1'), pg_temp.pv_setari('interzis', NULL, 'doar_L', '5'), 'proba v2'));
  IF v2 ->> 'versiune' <> '2' OR (v2 ->> 'toleranta_lungime_pct')::numeric <> 5
     OR (SELECT stare || ':' || (inlocuita_la IS NOT NULL)::text FROM public.ctc_pvla_reguli WHERE id = (v ->> 'id')::bigint) <> 'inlocuita:true' THEN
    RAISE EXCEPTION 't_reguli FAIL: v2 %', v2;
  END IF;
  -- UPDATE direct (proprietarul cu JWT): continutul inghetat
  PERFORM set_config('request.jwt.claim.sub', pg_temp.pv_u('ed')::text, true);
  BEGIN
    UPDATE public.ctc_pvla_reguli SET pat_cerut = 'nu' WHERE id = (v2 ->> 'id')::bigint;
    RAISE EXCEPTION 't_reguli FAIL: UPDATE direct trecut' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  -- regulile cartii P2 (pentru t_citire)
  PERFORM pg_temp.pv_j('rs', format('SELECT * FROM public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, NULL, %L::jsonb, %L)', pg_temp.pv_v('c2'), s, 'P2'));
  RAISE NOTICE 'DRY 20270131a t_reguli OK';
END $t$;

-- ─── t_texte ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v jsonb; v2 jsonb; v3 jsonb; c bigint := pg_temp.pv_v('c1');
  t1 text := 'Realizarea culoarului de lucru – TRONSON {tronson}'; c1 text := 'Culoar de {L_m} m, latime {latime_m} m.'; s1 text := 'executia santului';
  p text;
BEGIN
  p := 'SELECT * FROM public.fn_ctc_pvla_text_propune(%L::uuid, %s, %L, %L, %L, %L, %L, %L, %L)';
  PERFORM pg_temp.pv_refuza('ed', format(p, gen_random_uuid(), c, 'fir_curent', 'CULOAR', 'conducta', t1, c1, s1, 'propunere'), '42501');
  PERFORM pg_temp.pv_refuza('rt', format(p, gen_random_uuid(), c, 'fir_curent', 'CULOAR', 'conducta', t1, c1, s1, 'propunere'), '42501');
  PERFORM pg_temp.pv_refuza('ct', format(p, gen_random_uuid(), c, 'fir_curent', 'CULOAR', 'conducta', 'Culoar {tronson', c1, s1, 'x'), '22023');
  PERFORM pg_temp.pv_refuza('ct', format(p, gen_random_uuid(), c, 'fir_curent', 'CULOAR', 'conducta', t1, 'Culoar cu {nr_curbe} curbe', s1, 'x'), '22023');
  PERFORM pg_temp.pv_refuza('ct', format(p, gen_random_uuid(), c, 'fir_curent', 'SUBTR_ANOZI', 'tub_protectie', t1, c1, s1, 'x'), '22023');
  PERFORM pg_temp.pv_refuza('ct', format(p, gen_random_uuid(), c, 'fir_curent', 'CULOAR', 'conducta', t1, c1, s1, ''), '22023');
  v := pg_temp.pv_j('ct', format(p, 'd0000000-0000-4000-8000-000000013111', c, 'fir_curent', 'CULOAR', 'conducta', '  ' || t1 || ' ', c1, s1, 'propunere'));
  IF v ->> 'stare' <> 'propus' OR v ->> 'versiune' <> '1' OR v ->> 'titlu' <> t1 OR v -> 'campuri' <> '["tronson", "L_m", "latime_m"]'::jsonb
     OR (v ->> 'propus_de')::uuid <> pg_temp.pv_u('ct') OR (v ->> 'proiect_id')::bigint <> pg_temp.pv_v('p1') THEN
    RAISE EXCEPTION 't_texte FAIL: propunerea %', v;
  END IF;
  v2 := pg_temp.pv_j('ct', format(p, 'd0000000-0000-4000-8000-000000013111', c, 'fir_curent', 'CULOAR', 'conducta', '  ' || t1 || ' ', c1, s1, 'propunere'));
  IF v2 ->> 'id' <> v ->> 'id' THEN RAISE EXCEPTION 't_texte FAIL: retry = alt rand'; END IF;
  PERFORM pg_temp.pv_refuza('ct', format(p, gen_random_uuid(), c, 'fir_curent', 'CULOAR', 'conducta', t1 || ' (2)', c1, s1, 'a doua'), '23505');
  -- decizii: rolul gresit = 42501; RTE confirma; MP aproba
  p := 'SELECT * FROM public.fn_ctc_pvla_text_decide(gen_random_uuid(), %s, %L, %L, %L)';
  PERFORM pg_temp.pv_refuza('ct', format(p, v ->> 'id', 'propus', 'confirma_rte', NULL), '42501');
  PERFORM pg_temp.pv_refuza('mp', format(p, v ->> 'id', 'propus', 'confirma_rte', NULL), '42501');
  PERFORM pg_temp.pv_refuza('rt', format(p, v ->> 'id', 'propus', 'aproba', NULL), '23514');
  PERFORM pg_temp.pv_refuza('rt', format(p, v ->> 'id', 'aprobat', 'confirma_rte', NULL), '40001');
  PERFORM pg_temp.pv_refuza('rt', format(p, v ->> 'id', 'propus', 'confirma_rte', 'motiv in plus'), '22023');
  v := pg_temp.pv_j('rt', format(p, v ->> 'id', 'propus', 'confirma_rte', NULL));
  IF v ->> 'stare' <> 'aprobat_ctc_rte' OR (v ->> 'rte_de')::uuid <> pg_temp.pv_u('rt') THEN RAISE EXCEPTION 't_texte FAIL: confirmarea RTE %', v; END IF;
  PERFORM pg_temp.pv_refuza('rt', format(p, v ->> 'id', 'aprobat_ctc_rte', 'aproba', NULL), '42501');
  PERFORM pg_temp.pv_refuza('ct', format(p, v ->> 'id', 'aprobat_ctc_rte', 'aproba', NULL), '42501');
  v := pg_temp.pv_j('mp', format(p, v ->> 'id', 'aprobat_ctc_rte', 'aproba', NULL));
  IF v ->> 'stare' <> 'aprobat' OR (v ->> 'aprobat_de')::uuid <> pg_temp.pv_u('mp') OR (v ->> 'rte_de')::uuid <> pg_temp.pv_u('rt') THEN RAISE EXCEPTION 't_texte FAIL: aprobarea %', v; END IF;
  -- versiunea 2: aprobata, o inlocuieste pe 1 (doar pentru emiterile urmatoare)
  v2 := pg_temp.pv_j('ct', format('SELECT * FROM public.fn_ctc_pvla_text_propune(gen_random_uuid(), %s, %L, %L, %L, %L, %L, %L, %L)', c, 'fir_curent', 'CULOAR', 'conducta', t1, c1 || ' Corectat.', NULL, 'fara se poate, la cererea CTC'));
  IF v2 ->> 'versiune' <> '2' OR v2 ->> 'se_poate_trece_la' IS NOT NULL THEN RAISE EXCEPTION 't_texte FAIL: v2 %', v2; END IF;
  v2 := pg_temp.pv_j('rt', format(p, v2 ->> 'id', 'propus', 'confirma_rte', NULL));
  v2 := pg_temp.pv_j('mp', format(p, v2 ->> 'id', 'aprobat_ctc_rte', 'aproba', NULL));
  IF v2 ->> 'stare' <> 'aprobat' OR (SELECT stare || ':' || (inlocuit_la IS NOT NULL)::text FROM public.ctc_pvla_texte WHERE id = (v ->> 'id')::bigint) <> 'inlocuit:true'
     OR (SELECT count(*) FROM public.ctc_pvla_texte WHERE carte_id = c AND faza_cod = 'CULOAR' AND stare = 'aprobat') <> 1 THEN
    RAISE EXCEPTION 't_texte FAIL: inlocuirea';
  END IF;
  -- respingerea: fara motiv = 22023; RTE respinge la propus (cu motiv); respins = final
  v3 := pg_temp.pv_j('ct', format('SELECT * FROM public.fn_ctc_pvla_text_propune(gen_random_uuid(), %s, %L, %L, %L, %L, %L, %L, %L)', c, 'subtr_tub', 'SUBTR_MONTAJ_TUB', 'tub_protectie',
                                  'montare tub Dn{dn_tub}, L = {L_tub_m} m – {subtraversare}', 'Tubul s-a montat conform proiectului.', 'introducerea conductei', 'propunere tub'));
  PERFORM pg_temp.pv_refuza('rt', format(p, v3 ->> 'id', 'propus', 'respinge', NULL), '22023');
  PERFORM pg_temp.pv_refuza('mp', format(p, v3 ->> 'id', 'propus', 'respinge', 'nu'), '42501');
  v3 := pg_temp.pv_j('rt', format(p, v3 ->> 'id', 'propus', 'respinge', 'formulare de refacut'));
  IF v3 ->> 'stare' <> 'respins' OR v3 ->> 'motiv_respingere' <> 'formulare de refacut' OR (v3 ->> 'respins_de')::uuid <> pg_temp.pv_u('rt') THEN RAISE EXCEPTION 't_texte FAIL: respingerea %', v3; END IF;
  PERFORM pg_temp.pv_refuza('rt', format(p, v3 ->> 'id', 'respins', 'confirma_rte', NULL), '23514');
  -- calea directa (proprietarul cu JWT): continutul inghetat chiar si cu o tranzitie permisa (aprobat → inlocuit); tranzitia sarita (respins → confirmat);
  -- stergerea
  PERFORM set_config('request.jwt.claim.sub', pg_temp.pv_u('ct')::text, true);
  BEGIN
    UPDATE public.ctc_pvla_texte SET titlu = titlu || '.', stare = 'inlocuit' WHERE id = (v2 ->> 'id')::bigint;
    RAISE EXCEPTION 't_texte FAIL: continutul s-a schimbat' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  BEGIN
    UPDATE public.ctc_pvla_texte SET stare = 'aprobat_ctc_rte' WHERE id = (v3 ->> 'id')::bigint;
    RAISE EXCEPTION 't_texte FAIL: tranzitia respins → aprobat_ctc_rte a trecut' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  v3 := pg_temp.pv_j('ct', format('SELECT * FROM public.fn_ctc_pvla_text_propune(gen_random_uuid(), %s, %L, %L, %L, %L, %L, %L, %L)', c, 'fir_curent', 'PAT', 'conducta',
                                  'pat – TRONSON {tronson}', 'Pat de {grosime_pat_cm} cm.', 'lansarea conductei', 'propunere pat'));
  PERFORM set_config('request.jwt.claim.sub', pg_temp.pv_u('ct')::text, true);
  BEGIN
    UPDATE public.ctc_pvla_texte SET stare = 'aprobat' WHERE id = (v3 ->> 'id')::bigint;
    RAISE EXCEPTION 't_texte FAIL: tranzitia sarita' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  BEGIN
    DELETE FROM public.ctc_pvla_texte WHERE id = (v3 ->> 'id')::bigint;
    RAISE EXCEPTION 't_texte FAIL: stergerea' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  RAISE NOTICE 'DRY 20270131a t_texte OK';
END $t$;

-- ─── t_pccvi ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v jsonb; v2 jsonb; c bigint := pg_temp.pv_v('c1'); c4 bigint := pg_temp.pv_v('c4'); k uuid := 'd0000000-0000-4000-8000-000000013121'; r bigint; r2 bigint;
  col text := '{"formular": ["pvla", "bm"], "semnatari": ["B", "E", "P"], "sondaj_proiectant": "da", "isc_participa": "nu", "granularitate": "traversare", "bm_cerute": ["izolatie_tub"]}';
BEGIN
  v := pg_temp.pv_j('ed', format('SELECT public.fn_ctc_pvla_pccvi_preia_model(%L::uuid, %s) AS r', k, c)) -> 'r';
  IF v IS DISTINCT FROM '{"inserate": 47, "existente": 0}'::jsonb OR (SELECT count(*) FROM public.ctc_pccvi_randuri WHERE carte_id = c AND stare = 'extras' AND sursa = 'pt') <> 47
     OR (SELECT count(*) FROM public.ctc_pccvi_coloane WHERE carte_id = c AND versiune = 1) <> 47 THEN
    RAISE EXCEPTION 't_pccvi FAIL: preluarea %', v;
  END IF;
  IF pg_temp.pv_j('ed', format('SELECT public.fn_ctc_pvla_pccvi_preia_model(%L::uuid, %s) AS r', k, c)) -> 'r' IS DISTINCT FROM v THEN RAISE EXCEPTION 't_pccvi FAIL: retry'; END IF;
  v := pg_temp.pv_j('ed', format('SELECT public.fn_ctc_pvla_pccvi_preia_model(gen_random_uuid(), %s) AS r', c)) -> 'r';
  IF v IS DISTINCT FROM '{"inserate": 0, "existente": 47}'::jsonb THEN RAISE EXCEPTION 't_pccvi FAIL: a doua preluare %', v; END IF;
  -- (review r1 P2) preluarea scrie forma canonica: salvarea IDENTICA imediat dupa preluare = 23505 pe FIECARE rand (versiunea si amprenta neschimbate)
  FOR r IN SELECT k.rand_id FROM public.ctc_pccvi_coloane k WHERE k.carte_id = c ORDER BY k.rand_id LOOP
    PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pccvi_coloane_salveaza(gen_random_uuid(), %s, 1, %L::jsonb)', r,
      (SELECT jsonb_build_object('formular', to_jsonb(k.formular), 'semnatari', to_jsonb(k.semnatari), 'sondaj_proiectant', k.sondaj_proiectant, 'isc_participa', k.isc_participa,
                                 'granularitate', k.granularitate, 'bm_cerute', to_jsonb(k.bm_cerute)) FROM public.ctc_pccvi_coloane k WHERE k.rand_id = r)), '23505');
  END LOOP;
  IF (SELECT count(*) FROM public.ctc_pccvi_coloane WHERE carte_id = c AND versiune = 1) <> 47 THEN RAISE EXCEPTION 't_pccvi FAIL: salvarea identica a schimbat versiunea'; END IF;
  PERFORM pg_temp.pv_refuza('vw', format('SELECT public.fn_ctc_pvla_pccvi_preia_model(gen_random_uuid(), %s)', c), '42501');
  -- coloanele: CAS (randul din model are v1), invalide, identice
  SELECT id INTO r FROM public.ctc_pccvi_randuri WHERE carte_id = c AND identificator = '4.30a';
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pccvi_coloane_salveaza(gen_random_uuid(), %s, NULL, %L::jsonb)', r, col), '40001');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pccvi_coloane_salveaza(gen_random_uuid(), %s, 1, %L::jsonb)', r, replace(col, '"P"]', '"P", "X"]')), '22023');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pccvi_coloane_salveaza(gen_random_uuid(), %s, 1, %L::jsonb)', r, replace(col, '"traversare"', '"pe_traversare"')), '22023');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pccvi_coloane_salveaza(gen_random_uuid(), %s, 1, %L::jsonb)', r, replace(col, '["B", "E", "P"]', '["B", "B"]')), '22023');
  v := pg_temp.pv_j('ed', format('SELECT * FROM public.fn_ctc_pccvi_coloane_salveaza(gen_random_uuid(), %s, 1, %L::jsonb)', r, col));
  IF v ->> 'versiune' <> '2' OR v ->> 'granularitate' <> 'traversare' OR v -> 'semnatari' <> '["B", "E", "P"]'::jsonb OR (v ->> 'actualizat_de')::uuid <> pg_temp.pv_u('ed') THEN
    RAISE EXCEPTION 't_pccvi FAIL: coloanele v2 %', v;
  END IF;
  -- aceeasi cerere scrisa altfel (ordinea listelor) = identica
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pccvi_coloane_salveaza(gen_random_uuid(), %s, 2, %L::jsonb)', r, replace(col, '["B", "E", "P"]', '["P", "E", "B"]')), '23505');
  -- amprenta: cartea c4 cu doua randuri manuale (S0a), confirmata; fara coloane ramane confirmat; cu coloane = schimbat; reconfirmata = confirmat
  PERFORM pg_temp.pv_ca('ed');
  PERFORM public.fn_ctc_pccvi_rand_salveaza(c4, '4.4', 'lucrare_ascunsa', 'Modul de realizare a santului', false, NULL, 'confirmat');
  PERFORM public.fn_ctc_pccvi_rand_salveaza(c4, '4.15', 'lucrare_ascunsa', 'Lansarea conductei', false, NULL, 'confirmat');
  PERFORM public.fn_ctc_pccvi_confirma(c4, 'dry-run');
  PERFORM pg_temp.pv_postgres();
  IF (pg_temp.pv_j('ed', format('SELECT pccvi_stare FROM public.v_ctc_carte_schelet WHERE carte_id = %s', c4)) ->> 'pccvi_stare') <> 'confirmat' THEN RAISE EXCEPTION 't_pccvi FAIL: confirmarea S0a'; END IF;
  SELECT id INTO r2 FROM public.ctc_pccvi_randuri WHERE carte_id = c4 AND identificator = '4.15';
  PERFORM pg_temp.pv_j('ed', format('SELECT * FROM public.fn_ctc_pccvi_coloane_salveaza(gen_random_uuid(), %s, NULL, %L::jsonb)', r2,
    '{"formular": ["pvla"], "semnatari": ["E", "B"], "sondaj_proiectant": "nu_se_aplica", "isc_participa": "nu", "granularitate": "portiune_lansata", "bm_cerute": []}'));
  IF (pg_temp.pv_j('ed', format('SELECT pccvi_stare FROM public.v_ctc_carte_schelet WHERE carte_id = %s', c4)) ->> 'pccvi_stare') <> 'schimbat' THEN RAISE EXCEPTION 't_pccvi FAIL: coloanele nu schimba amprenta'; END IF;
  PERFORM pg_temp.pv_ca('ed'); PERFORM public.fn_ctc_pccvi_confirma(c4, 'reconfirmare cu coloane'); PERFORM pg_temp.pv_postgres();
  IF (pg_temp.pv_j('ed', format('SELECT pccvi_stare FROM public.v_ctc_carte_schelet WHERE carte_id = %s', c4)) ->> 'pccvi_stare') <> 'confirmat' THEN RAISE EXCEPTION 't_pccvi FAIL: reconfirmarea'; END IF;
  -- legaturile faza → rand PCCVI
  SELECT id INTO r FROM public.ctc_pccvi_randuri WHERE carte_id = c AND identificator = '4.15';
  v := pg_temp.pv_j('ed', format('SELECT * FROM public.fn_ctc_pvla_pccvi_leaga(gen_random_uuid(), %s, %L, %L, %L, %s)', c, 'fir_curent', 'LANSARE', 'conducta', r));
  IF v ->> 'stare' <> 'activa' OR (v ->> 'pccvi_rand_id')::bigint <> r OR (v ->> 'creat_de')::uuid <> pg_temp.pv_u('ed') THEN RAISE EXCEPTION 't_pccvi FAIL: legatura %', v; END IF;
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_pccvi_leaga(gen_random_uuid(), %s, %L, %L, %L, %s)', c, 'fir_curent', 'LANSARE', 'conducta', r), '23505');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_pccvi_leaga(gen_random_uuid(), %s, %L, %L, %L, %s)', c, 'fir_curent', 'LANSARE', 'conducta', r2), '23514');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_pccvi_leaga(gen_random_uuid(), %s, %L, %L, %L, %s)', c, 'fir_curent', 'LANSARE', 'tub_protectie', r), '22023');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_pccvi_retrage(gen_random_uuid(), %s, %L)', v ->> 'id', ' '), '22023');
  v2 := pg_temp.pv_j('ed', format('SELECT * FROM public.fn_ctc_pvla_pccvi_retrage(gen_random_uuid(), %s, %L)', v ->> 'id', 'legatura gresita'));
  IF v2 ->> 'stare' <> 'retrasa' OR (v2 ->> 'retrasa_de')::uuid <> pg_temp.pv_u('ed') THEN RAISE EXCEPTION 't_pccvi FAIL: retragerea %', v2; END IF;
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_pccvi_retrage(gen_random_uuid(), %s, %L)', v ->> 'id', 'din nou'), '23514');
  -- dupa retragere, legatura se poate pune din nou (istoricul ramane)
  PERFORM pg_temp.pv_j('ed', format('SELECT * FROM public.fn_ctc_pvla_pccvi_leaga(gen_random_uuid(), %s, %L, %L, %L, %s)', c, 'fir_curent', 'LANSARE', 'conducta', r));
  IF (SELECT count(*) FROM public.ctc_pvla_pccvi WHERE carte_id = c) <> 2 THEN RAISE EXCEPTION 't_pccvi FAIL: istoricul legaturilor'; END IF;
  RAISE NOTICE 'DRY 20270131a t_pccvi OK';
END $t$;

-- ─── t_citire ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v jsonb; c1 bigint := pg_temp.pv_v('c1'); c2 bigint := pg_temp.pv_v('c2');
BEGIN
  v := pg_temp.pv_j('rs', format('SELECT (SELECT count(*) FROM public.ctc_pvla_reguli WHERE carte_id IN (%s, %s)) AS r, (SELECT count(*) FROM public.ctc_pvla_reguli WHERE carte_id = %s) AS r2,
                                         (SELECT count(*) FROM public.ctc_pvla_texte WHERE carte_id = %s) AS t1, (SELECT count(*) FROM public.ctc_pvla_pccvi WHERE carte_id = %s) AS l1,
                                         (SELECT count(*) FROM public.ctc_pccvi_coloane WHERE carte_id = %s) AS k1', c1, c2, c2, c1, c1, c1));
  -- (review r5) coloanele PCCVI ale cartii P1: ascunse contului restrans la P2 (k1 = 0), ca textele / regulile / legaturile
  IF v IS DISTINCT FROM '{"r": 1, "k1": 0, "l1": 0, "r2": 1, "t1": 0}'::jsonb THEN RAISE EXCEPTION 't_citire FAIL: contul restrans %', v; END IF;
  v := pg_temp.pv_j('vw', format('SELECT (SELECT count(*) FROM public.ctc_pvla_reguli WHERE carte_id IN (%s, %s)) AS r, (SELECT count(*) FROM public.ctc_pvla_texte WHERE carte_id = %s) AS t1,
                                         (SELECT count(*) FROM public.ctc_pvla_pccvi WHERE carte_id = %s) AS l1', c1, c2, c1, c1));
  IF v IS DISTINCT FROM '{"r": 3, "l1": 2, "t1": 4}'::jsonb THEN RAISE EXCEPTION 't_citire FAIL: viewer-ul %', v; END IF;
  v := pg_temp.pv_j('vw', 'SELECT count(*) AS n FROM public.ctc_pvla_intentii');
  IF (v ->> 'n')::int <> 0 THEN RAISE EXCEPTION 't_citire FAIL: viewer-ul vede cheile altora %', v; END IF;
  v := pg_temp.pv_j('ed', 'SELECT count(*) AS n FROM public.ctc_pvla_intentii WHERE creat_de = auth.uid()');
  IF (v ->> 'n')::int < 5 THEN RAISE EXCEPTION 't_citire FAIL: cheile proprii %', v; END IF;
  v := pg_temp.pv_j('ni', format('SELECT (SELECT count(*) FROM public.ctc_pvla_reguli WHERE carte_id IN (%s, %s)) + (SELECT count(*) FROM public.ctc_pccvi_coloane WHERE carte_id = %s) AS n', c1, c2, c1));
  IF (v ->> 'n')::int <> 0 THEN RAISE EXCEPTION 't_citire FAIL: contul fara modul vede randuri %', v; END IF;
  RAISE NOTICE 'DRY 20270131a t_citire OK';
END $t$;

-- ─── t_reincercare (review r1 P1): cerere reusita → accesul la proiect retras → aceeasi cerere (aceeasi cheie) = 42501, nu rezultatul vechi ─────
DO $t$
DECLARE v jsonb; v2 jsonb; c bigint := pg_temp.pv_v('c1'); r bigint;
  q_pre text; q_col text; q_lg text; q_rt text; q_reg text; q_tp text; q_td text; q_a text; q_b text;
BEGIN
  SELECT id INTO r FROM public.ctc_pccvi_randuri WHERE carte_id = c AND identificator = '4.15';
  q_pre := format('SELECT public.fn_ctc_pvla_pccvi_preia_model(%L::uuid, %s) AS r', 'd0000000-0000-4000-8000-000000013131', c);
  q_col := format('SELECT * FROM public.fn_ctc_pccvi_coloane_salveaza(%L::uuid, %s, 1, %L::jsonb)', 'd0000000-0000-4000-8000-000000013132', r,
                  '{"formular": ["pvla", "bm"], "semnatari": ["B", "E", "P"], "sondaj_proiectant": "da", "isc_participa": "nu", "granularitate": "traversare", "bm_cerute": ["izolatie_tub"]}');
  q_lg := format('SELECT * FROM public.fn_ctc_pvla_pccvi_leaga(%L::uuid, %s, %L, %L, %L, %s)', 'd0000000-0000-4000-8000-000000013133', c, 'fir_curent', 'CULOAR', 'conducta', r);
  q_reg := format('SELECT * FROM public.fn_ctc_pvla_reguli_noua(%L::uuid, %s, 2, %L::jsonb, %L)', 'd0000000-0000-4000-8000-000000013135', c,
                  pg_temp.pv_setari('interzis', NULL, 'nu', '"necunoscut"'), 'reincercare');
  q_tp := format('SELECT * FROM public.fn_ctc_pvla_text_propune(%L::uuid, %s, %L, %L, %L, %L, %L, %L, %L)', 'd0000000-0000-4000-8000-000000013136', c, 'fir_curent', 'LANSARE', 'conducta',
                 'lansare Dn{dn}, L = {L_m} m – TRONSON {tronson}', 'Lansarea s-a realizat.', 'astuparea santului', 'propunere lansare');
  -- cu accesul: fiecare reuseste, iar reincercarea intoarce acelasi rezultat
  v := pg_temp.pv_j('ed', q_pre) -> 'r';
  IF v IS DISTINCT FROM '{"inserate": 0, "existente": 47}'::jsonb OR pg_temp.pv_j('ed', q_pre) -> 'r' IS DISTINCT FROM v THEN RAISE EXCEPTION 't_reincercare FAIL: preluarea %', v; END IF;
  v := pg_temp.pv_j('ed', q_col);
  IF v ->> 'versiune' <> '2' OR pg_temp.pv_j('ed', q_col) ->> 'versiune' <> '2' THEN RAISE EXCEPTION 't_reincercare FAIL: coloanele %', v; END IF;
  v := pg_temp.pv_j('ed', q_lg);
  IF v ->> 'stare' <> 'activa' OR pg_temp.pv_j('ed', q_lg) ->> 'id' <> v ->> 'id' THEN RAISE EXCEPTION 't_reincercare FAIL: legatura %', v; END IF;
  q_rt := format('SELECT * FROM public.fn_ctc_pvla_pccvi_retrage(%L::uuid, %s, %L)', 'd0000000-0000-4000-8000-000000013134', v ->> 'id', 'reincercare');
  v2 := pg_temp.pv_j('ed', q_rt);
  IF v2 ->> 'stare' <> 'retrasa' OR pg_temp.pv_j('ed', q_rt) ->> 'id' <> v2 ->> 'id' THEN RAISE EXCEPTION 't_reincercare FAIL: retragerea %', v2; END IF;
  v := pg_temp.pv_j('ed', q_reg);
  IF v ->> 'versiune' <> '3' OR pg_temp.pv_j('ed', q_reg) ->> 'id' <> v ->> 'id' THEN RAISE EXCEPTION 't_reincercare FAIL: regulile %', v; END IF;
  v := pg_temp.pv_j('ct', q_tp);
  IF v ->> 'stare' <> 'propus' OR pg_temp.pv_j('ct', q_tp) ->> 'id' <> v ->> 'id' THEN RAISE EXCEPTION 't_reincercare FAIL: propunerea %', v; END IF;
  q_td := format('SELECT * FROM public.fn_ctc_pvla_text_decide(%L::uuid, %s, %L, %L, NULL)', 'd0000000-0000-4000-8000-000000013137', v ->> 'id', 'propus', 'confirma_rte');
  v2 := pg_temp.pv_j('rt', q_td);
  IF v2 ->> 'stare' <> 'aprobat_ctc_rte' OR pg_temp.pv_j('rt', q_td) ->> 'id' <> v2 ->> 'id' THEN RAISE EXCEPTION 't_reincercare FAIL: confirmarea %', v2; END IF;
  -- (review r2 P2) fara oracol: rs (CTC editor, restrans la P2) cu parametri INVALIZI pe obiecte ale P1 primeste EXACT raspunsul unui id inexistent
  FOR q_a, q_b IN SELECT * FROM (VALUES
      (format('SELECT public.fn_ctc_pvla_text_decide(gen_random_uuid(), %s, %L, NULL, NULL)', (SELECT min(id) FROM public.ctc_pvla_texte WHERE carte_id = c), 'propus'),
       format('SELECT public.fn_ctc_pvla_text_decide(gen_random_uuid(), %s, %L, NULL, NULL)', -1, 'propus')),
      (format('SELECT public.fn_ctc_pvla_pccvi_retrage(gen_random_uuid(), %s, %L)', (SELECT min(id) FROM public.ctc_pvla_pccvi WHERE carte_id = c), ' '),
       format('SELECT public.fn_ctc_pvla_pccvi_retrage(gen_random_uuid(), %s, %L)', -1, ' ')),
      (format('SELECT public.fn_ctc_pccvi_coloane_salveaza(gen_random_uuid(), %s, 1, %L::jsonb)', r, '{}'),
       format('SELECT public.fn_ctc_pccvi_coloane_salveaza(gen_random_uuid(), %s, 1, %L::jsonb)', -1, '{}')),
      (format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, NULL, %L::jsonb, %L)', c, '{}', ''),
       format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, NULL, %L::jsonb, %L)', -1, '{}', '')),
      (format('SELECT public.fn_ctc_pvla_text_propune(gen_random_uuid(), %s, NULL, NULL, NULL, %L, %L, NULL, %L)', c, '', '', ''),
       format('SELECT public.fn_ctc_pvla_text_propune(gen_random_uuid(), %s, NULL, NULL, NULL, %L, %L, NULL, %L)', -1, '', '', '')),
      (format('SELECT public.fn_ctc_pvla_pccvi_leaga(gen_random_uuid(), %s, NULL, NULL, NULL, NULL)', c),
       format('SELECT public.fn_ctc_pvla_pccvi_leaga(gen_random_uuid(), %s, NULL, NULL, NULL, NULL)', -1)),
      (format('SELECT public.fn_ctc_pvla_pccvi_preia_model(NULL, %s)', c), format('SELECT public.fn_ctc_pvla_pccvi_preia_model(NULL, %s)', -1))) x LOOP
    v := to_jsonb(ARRAY[pg_temp.pv_mesaj('rs', q_a), pg_temp.pv_mesaj('rs', q_b)]);
    IF v ->> 0 IS DISTINCT FROM v ->> 1 OR v ->> 0 NOT LIKE '42501:%' THEN RAISE EXCEPTION 't_reincercare FAIL: oracol % (ascuns / inexistent)', v; END IF;
  END LOOP;
  -- accesul la P1 retras (contul devine restrans la P3); dreptul pe modulul CTC ramane
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel)
  SELECT pg_temp.pv_u(k), (SELECT id FROM public.executie_proiecte WHERE cod_intern = 'DRY-S4A-P3'), 'editor' FROM unnest(ARRAY['ed', 'ct', 'rt']) k;
  IF NOT (pg_temp.pv_j('ed', format('SELECT public.fn_ctc_carte_drept(%s, true) AS d', c)) ->> 'd')::boolean THEN RAISE EXCEPTION 't_reincercare FAIL: dreptul CTC pierdut'; END IF;
  PERFORM pg_temp.pv_refuza('ed', q_pre, '42501');
  PERFORM pg_temp.pv_refuza('ed', q_col, '42501');
  PERFORM pg_temp.pv_refuza('ed', q_lg, '42501');
  PERFORM pg_temp.pv_refuza('ed', q_rt, '42501');
  PERFORM pg_temp.pv_refuza('ed', q_reg, '42501');
  PERFORM pg_temp.pv_refuza('ct', q_tp, '42501');
  PERFORM pg_temp.pv_refuza('rt', q_td, '42501');
  -- (review r6) nici jurnalul propriu al cheilor (rezultatele) nu se mai citeste fara accesul la proiect; dupa redare, da
  q_a := 'SELECT count(*) AS n FROM public.ctc_pvla_intentii WHERE cheie IN (''d0000000-0000-4000-8000-000000013131'', ''d0000000-0000-4000-8000-000000013132'','
         || ' ''d0000000-0000-4000-8000-000000013133'', ''d0000000-0000-4000-8000-000000013134'', ''d0000000-0000-4000-8000-000000013135'')';
  IF (pg_temp.pv_j('ed', q_a) ->> 'n')::int <> 0 OR (pg_temp.pv_j('ct', replace(q_a, '13131', '13136')) ->> 'n')::int <> 0 THEN
    RAISE EXCEPTION 't_reincercare FAIL: jurnalul cheilor vizibil fara accesul la proiect';
  END IF;
  -- (L20) accesul redat: aceeasi cheie intoarce rezultatul scris initial (refuzul nu a atins cheia), nimic scris in plus
  DELETE FROM public.executie_acces_proiect WHERE profile_id IN (pg_temp.pv_u('ed'), pg_temp.pv_u('ct'), pg_temp.pv_u('rt'))
    AND proiect_id = (SELECT id FROM public.executie_proiecte WHERE cod_intern = 'DRY-S4A-P3');
  IF (pg_temp.pv_j('ed', q_a) ->> 'n')::int <> 5 OR (SELECT count(*) FROM public.ctc_pvla_intentii WHERE proiect_id IS DISTINCT FROM pg_temp.pv_v('p1')
                                                       AND cheie::text LIKE 'd0000000-0000-4000-8000-00000001313_') > 0 THEN
    RAISE EXCEPTION 't_reincercare FAIL: jurnalul dupa redarea accesului / proiectul cheilor';
  END IF;
  v := pg_temp.pv_j('ed', q_reg);
  IF v ->> 'versiune' <> '3' OR (SELECT count(*) FROM public.ctc_pvla_reguli WHERE carte_id = c) <> 3 THEN RAISE EXCEPTION 't_reincercare FAIL: reguli dupa redarea accesului %', v; END IF;
  IF pg_temp.pv_j('ct', q_tp) ->> 'stare' <> 'aprobat_ctc_rte' OR pg_temp.pv_j('rt', q_td) ->> 'stare' <> 'aprobat_ctc_rte'
     OR pg_temp.pv_j('ed', q_pre) -> 'r' IS DISTINCT FROM '{"inserate": 0, "existente": 47}'::jsonb THEN
    RAISE EXCEPTION 't_reincercare FAIL: reincercarile dupa redarea accesului';
  END IF;
  RAISE NOTICE 'DRY 20270131a t_reincercare OK';
END $t$;

-- ─── t_in_timpul (review r10 P1, pe CLASA): accesul la proiect retras DUPA verificarea de la inceput, cat cererea asteapta (cheia unei cereri necomise,
--     un lock). Pentru FIECARE din cele 6 RPC-uri incadrate (text_propune, text_decide, reguli_noua, pccvi_leaga, pccvi_retrage, pccvi_preia_model), trei cazuri:
--       cheie  = cheia de intentie folosita pentru ALTA cerere (CT409, ridicat de fn_ctc_pvla_intentie dupa asteptare) — accesul dispare dupa apelul 1;
--       stare  = raspunsul diferentiat de DUPA lock (versiunea activa / starea textului 40001, „exista deja” 23505, „deja retrasa” / fara configuratie
--                23514) — accesul dispare dupa apelul 2 (reverificarea de dupa lock-ul cartii);
--       final  = cererea ar REUSI — accesul dispare dupa apelul 2, inaintea rezultatului (FINAL).
--     Martorul (fara injectie) = raspunsul diferentiat, respectiv reusita; cu injectie = EXACT „42501: <mesajul generic al RPC-ului>”, NIMIC scris (nici
--     cheia) si functia de acces chemata si DUPA limita (refuzul vine din reverificare, nu dintr-o verificare de dinainte).
--     Injectie DOAR aici, intr-un SAVEPOINT intors la final: functia de acces raspunde ca regula reala (20261209a) la primele N apeluri ale cererii si „nu”
--     dupa — retragerea COMISA de alt cont. Numaratoarea sta intr-o secventa temporara (netranzactionala): o stergere facuta in aceeasi tranzactie ar fi
--     anulata odata cu subtranzactia blocului, inaintea handlerului.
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
CREATE FUNCTION pg_temp.pv_amp() RETURNS text LANGUAGE sql AS $f$
  SELECT concat_ws('|',
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_pvla_texte x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_pvla_reguli x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_pvla_pccvi x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.rand_id), '')) FROM public.ctc_pccvi_coloane x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.cheie), '')) FROM public.ctc_pvla_intentii x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_pccvi_randuri x))
$f$;
DO $t$
DECLARE r record; v text; v_amp text; c bigint := pg_temp.pv_v('c1'); r415 bigint; v_text bigint; v_lg_retrasa bigint; v_lg_activa bigint; v_pas record;
  m_txt constant text := 'ctc: textele PVLA cer dreptul de scriere în modulul CTC';
  m_dec constant text := 'ctc: decizia pe text cere acces la modulul CTC și la proiect';
  m_reg constant text := 'ctc: regulile PVLA cer dreptul de scriere în modulul CTC';
  m_leg constant text := 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC';
  m_pcc constant text := 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC';
BEGIN
  -- starea lasata de t_reincercare pe cartea c1: regulile active v3; textul LANSARE (fir curent, conducta) confirmat de RTE (aprobat_ctc_rte), cheia ...136
  -- (propunerea, ct) si ...137 (confirmarea, rt); legatura CULOAR retrasa (cheile ...133 / ...134, ed); legatura LANSARE activa (t_pccvi); cheile ...131
  -- (preluarea, ed) si ...135 (regulile, ed)
  SELECT id INTO r415 FROM public.ctc_pccvi_randuri WHERE carte_id = c AND identificator = '4.15';
  SELECT (rezultat ->> 'id')::bigint INTO v_text FROM public.ctc_pvla_intentii WHERE cheie = 'd0000000-0000-4000-8000-000000013136';
  SELECT (rezultat ->> 'id')::bigint INTO v_lg_retrasa FROM public.ctc_pvla_intentii WHERE cheie = 'd0000000-0000-4000-8000-000000013134';
  SELECT id INTO v_lg_activa FROM public.ctc_pvla_pccvi WHERE carte_id = c AND lant = 'fir_curent' AND faza_cod = 'LANSARE' AND obiect = 'conducta' AND pccvi_rand_id = r415 AND stare = 'activa';
  -- un pas din catalog fara nicio versiune de text pe carte (pentru propunerea care ar reusi)
  SELECT l.lant, l.faza_cod, l.obiect INTO v_pas FROM public.ctc_pvla_lanturi l
   WHERE l.profil_versiune_id = (SELECT k.profil_versiune_id FROM public.ctc_carte_configuratii k WHERE k.carte_id = c AND k.stare = 'activa')
     AND NOT EXISTS (SELECT 1 FROM public.ctc_pvla_texte t WHERE t.carte_id = c AND t.lant = l.lant AND t.faza_cod = l.faza_cod AND t.obiect = l.obiect)
   ORDER BY l.lant, l.ordine LIMIT 1;
  IF r415 IS NULL OR v_text IS NULL OR v_lg_retrasa IS NULL OR v_lg_activa IS NULL OR v_pas.lant IS NULL
     OR (SELECT stare FROM public.ctc_pvla_texte WHERE id = v_text) <> 'aprobat_ctc_rte' OR (SELECT stare FROM public.ctc_pvla_pccvi WHERE id = v_lg_retrasa) <> 'retrasa'
     OR (SELECT versiune FROM public.ctc_pvla_reguli WHERE carte_id = c AND stare = 'activa') <> 3 THEN
    RAISE EXCEPTION 't_in_timpul FAIL: fixturile (starea lasata de t_reincercare pe cartea c1)';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      -- cheie: aceeasi cheie, alta cerere → CT409 (martor); accesul dispare dupa verificarea de la inceput (apelul 1)
      ('text_propune / cheie', 'ct', 1, 'CT409', '%folosită pentru altă cerere%', m_txt,
       format('SELECT public.fn_ctc_pvla_text_propune(%L::uuid, %s, %L, %L, %L, %L, %L, %L, %L)', 'd0000000-0000-4000-8000-000000013136', c, 'fir_curent', 'LANSARE', 'conducta',
              'lansare Dn{dn}, L = {L_m} m – TRONSON {tronson}', 'Lansarea s-a realizat.', 'astuparea santului', 'alt motiv')),
      ('text_decide / cheie', 'rt', 1, 'CT409', '%folosită pentru altă cerere%', m_dec,
       format('SELECT public.fn_ctc_pvla_text_decide(%L::uuid, %s, %L, %L, %L)', 'd0000000-0000-4000-8000-000000013137', v_text, 'aprobat_ctc_rte', 'respinge', 'alt motiv')),
      ('reguli_noua / cheie', 'ed', 1, 'CT409', '%folosită pentru altă cerere%', m_reg,
       format('SELECT public.fn_ctc_pvla_reguli_noua(%L::uuid, %s, 2, %L::jsonb, %L)', 'd0000000-0000-4000-8000-000000013135', c, pg_temp.pv_setari('interzis', NULL, 'nu', '"necunoscut"'), 'alt motiv')),
      ('pccvi_leaga / cheie', 'ed', 1, 'CT409', '%folosită pentru altă cerere%', m_leg,
       format('SELECT public.fn_ctc_pvla_pccvi_leaga(%L::uuid, %s, %L, %L, %L, %s)', 'd0000000-0000-4000-8000-000000013133', c, 'fir_curent', 'LANSARE', 'conducta', r415)),
      ('pccvi_retrage / cheie', 'ed', 1, 'CT409', '%folosită pentru altă cerere%', m_leg,
       format('SELECT public.fn_ctc_pvla_pccvi_retrage(%L::uuid, %s, %L)', 'd0000000-0000-4000-8000-000000013134', v_lg_retrasa, 'alt motiv')),
      ('pccvi_preia_model / cheie', 'ed', 1, 'CT409', '%folosită pentru altă cerere%', m_pcc,
       format('SELECT public.fn_ctc_pvla_pccvi_preia_model(%L::uuid, %s)', 'd0000000-0000-4000-8000-000000013131', pg_temp.pv_v('c2'))),
      -- stare: raspunsul diferentiat de dupa lock; accesul dispare dupa reverificarea de dupa lock-ul cartii (apelul 2)
      ('text_propune / stare', 'ct', 2, '23505', '%există deja o versiune în lucru%', m_txt,
       format('SELECT public.fn_ctc_pvla_text_propune(gen_random_uuid(), %s, %L, %L, %L, %L, %L, NULL, %L)', c, 'fir_curent', 'LANSARE', 'conducta', 'alt titlu', 'Alta concluzie.', 'in timpul')),
      ('text_decide / stare', 'rt', 2, '40001', '%acum aprobat_ctc_rte%', m_dec,
       format('SELECT public.fn_ctc_pvla_text_decide(gen_random_uuid(), %s, %L, %L, NULL)', v_text, 'propus', 'confirma_rte')),
      ('reguli_noua / stare', 'ed', 2, '40001', '%activă acum: v3%', m_reg,
       format('SELECT public.fn_ctc_pvla_reguli_noua(gen_random_uuid(), %s, 1, %L::jsonb, %L)', c, pg_temp.pv_setari('interzis', NULL, 'F_si_L', '"necunoscut"'), 'in timpul')),
      ('pccvi_leaga / stare', 'ed', 2, '23505', '%legătura există deja%', m_leg,
       format('SELECT public.fn_ctc_pvla_pccvi_leaga(gen_random_uuid(), %s, %L, %L, %L, %s)', c, 'fir_curent', 'LANSARE', 'conducta', r415)),
      ('pccvi_retrage / stare', 'ed', 2, '23514', '%deja retrasă%', m_leg,
       format('SELECT public.fn_ctc_pvla_pccvi_retrage(gen_random_uuid(), %s, %L)', v_lg_retrasa, 'in timpul')),
      ('pccvi_preia_model / stare', 'ed', 2, '23514', '%nu are configurație activă%', m_pcc,
       format('SELECT public.fn_ctc_pvla_pccvi_preia_model(gen_random_uuid(), %s)', pg_temp.pv_v('c3'))),
      -- final: cererea ar reusi (martorul, rulat DUPA varianta cu injectie); accesul dispare dupa apelul 2, inaintea rezultatului
      ('text_propune / final', 'ct', 2, 'ok', 'ok', m_txt,
       format('SELECT public.fn_ctc_pvla_text_propune(%L::uuid, %s, %L, %L, %L, %L, %L, NULL, %L)', 'd0000000-0000-4000-8000-000000013141', c, v_pas.lant, v_pas.faza_cod, v_pas.obiect,
              'titlu in timpul', 'Concluzie in timpul.', 'in timpul')),
      ('reguli_noua / final', 'ed', 2, 'ok', 'ok', m_reg,
       format('SELECT public.fn_ctc_pvla_reguli_noua(%L::uuid, %s, 3, %L::jsonb, %L)', 'd0000000-0000-4000-8000-000000013142', c, pg_temp.pv_setari('interzis', NULL, 'F_si_L', '"necunoscut"'), 'in timpul')),
      ('pccvi_leaga / final', 'ed', 2, 'ok', 'ok', m_leg,
       format('SELECT public.fn_ctc_pvla_pccvi_leaga(%L::uuid, %s, %L, %L, %L, %s)', 'd0000000-0000-4000-8000-000000013143', c, 'fir_curent', 'CULOAR', 'conducta', r415)),
      ('pccvi_retrage / final', 'ed', 2, 'ok', 'ok', m_leg,
       format('SELECT public.fn_ctc_pvla_pccvi_retrage(%L::uuid, %s, %L)', 'd0000000-0000-4000-8000-000000013144', v_lg_activa, 'in timpul')),
      ('pccvi_preia_model / final', 'ed', 2, 'ok', 'ok', m_pcc,
       format('SELECT public.fn_ctc_pvla_pccvi_preia_model(%L::uuid, %s)', 'd0000000-0000-4000-8000-000000013145', c)),
      -- (ultimul: martorul schimba starea textului folosit de cazurile de mai sus)
      ('text_decide / final', 'rt', 2, 'ok', 'ok', m_dec,
       format('SELECT public.fn_ctc_pvla_text_decide(%L::uuid, %s, %L, %L, %L)', 'd0000000-0000-4000-8000-000000013146', v_text, 'aprobat_ctc_rte', 'respinge', 'in timpul'))
    ) x(caz, cont, n, cod_martor, msg_martor, msg_generic, sql) LOOP
    v_amp := pg_temp.pv_amp();
    IF r.cod_martor <> 'ok' THEN
      -- martorul: fara injectie, raspunsul diferentiat (codul + textul cu starea); nimic scris
      PERFORM set_config('dry.limita_acces', '', true);
      v := pg_temp.pv_mesaj(r.cont, r.sql);
      IF v NOT LIKE r.cod_martor || ': ' || r.msg_martor THEN RAISE EXCEPTION 't_in_timpul FAIL: % (martor) a dat „%”', r.caz, v; END IF;
    END IF;
    -- accesul retras dupa apelul N al functiei de acces: EXACT 42501 + mesajul generic, nimic scris, functia chemata si dupa limita
    PERFORM setval('pg_temp.dry_in_timpul_n', 1, false);
    PERFORM set_config('dry.limita_acces', r.n::text, true);
    v := pg_temp.pv_mesaj(r.cont, r.sql);
    PERFORM set_config('dry.limita_acces', '', true);
    IF v IS DISTINCT FROM '42501: ' || r.msg_generic THEN
      RAISE EXCEPTION 't_in_timpul FAIL: % — acces retras dupa apelul % a dat „%” (astepta „42501: %”)', r.caz, r.n, v, r.msg_generic;
    END IF;
    IF (SELECT last_value FROM pg_temp.dry_in_timpul_n) <= r.n THEN
      RAISE EXCEPTION 't_in_timpul FAIL: % — functia de acces nu a fost chemata dupa limita (% apeluri)', r.caz, (SELECT last_value FROM pg_temp.dry_in_timpul_n);
    END IF;
    IF pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_in_timpul FAIL: % — cererea refuzata a lasat scrieri', r.caz; END IF;
    IF r.cod_martor = 'ok' THEN
      -- martorul: aceeasi cerere, fara injectie, reuseste si scrie (deci refuzul de mai sus a venit doar din retragerea accesului)
      v := pg_temp.pv_mesaj(r.cont, r.sql);
      IF v <> 'ok' OR pg_temp.pv_amp() IS NOT DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_in_timpul FAIL: % (martor) a dat „%” sau nu a scris nimic', r.caz, v; END IF;
    END IF;
  END LOOP;
  RAISE NOTICE 'DRY 20270131a t_in_timpul OK';
END $t$;
ROLLBACK TO SAVEPOINT dry_in_timpul;
RELEASE SAVEPOINT dry_in_timpul;

DO $t$ BEGIN RAISE NOTICE 'DRY 20270131a TOTUL OK'; END $t$;
ROLLBACK;
