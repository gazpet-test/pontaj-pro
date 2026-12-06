-- DRY 20270205a_ctc_pvla_registru: se ruleaza DUPA 20270205a, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_ctc_pvla_registru_local.mjs). Nimic nu ramane scris.
-- Conturi, angajati, proiecte, carti, configuratii, unitati, decizii HR, rubrica CTC, reguli si texte S4a SINTETICE (create aici, in tranzactie). Fara nume reale.
-- Conturile: ed = ctc editor + MP-ul lui P1 (angajat 3), vw = ctc viewer, ni = fara modulul ctc, rs = ctc editor RESTRANS in Executie la P2,
--   ct = ctc editor + responsabil CTC in rubrica (angajat 1), rt = ctc viewer + RTE pe P1 (angajat 2, decizie HR emisa); angajatul 4 = sef de santier pe P1.
-- Fiecare pas ruleaza ca rolul authenticated cu JWT-ul contului (ambele surse), verificat la fiecare pas: auth.uid(), current_user, rol fara BYPASSRLS.
-- Valorile asteptate vin din contract (docs/ctc/S4_PVLA.md §2.4-§2.10, §2.9 a-d, §3.4), scrise de mana aici (L25).
--   t_drept      vw citeste tabelele S4b (goale), scrierea = 42501; ni: 42501 la scriere; rs: cartea P1 = 42501, acelasi mesaj ca o carte inexistenta (fara oracol);
--                fara JWT = 42501; scrierea directa in tabele = 42501 (fara INSERT / UPDATE / DELETE pentru clienti)
--   t_ambalaje   (d) emiterea / importul unui PVLA prin S0b = 23514 „din fila PVLA”; PVRC prin S0b = ca azi
--   t_flux       semnatar extern (nume fara prenume = 22023); sablonul D12 (CTC → RTE → MP; pasul sarit = 23514); ciorna cu suduri (sudura altui proiect = 42501,
--                cheie straina = 22023, CAS = 40001); verificarea = CTC titular (ed = 42501), textul redat, semnatarii din surse; tiparirea inaintea pornirii = 23514
--   t_serie      (b) pornirea: CTC titular, ≥ max istoric, o singura data (23505); tiparirea = 721A; reincercarea = acelasi manifest; PV tiparit inghetat (23514)
--   t_pachet     pachet cu 2 PV-uri: neverificat = 23514, PV din pachet singur = 23514, tiparite impreuna = 722A, 723A in ordinea (faza, id)
--   t_corectura  (D13) o corectie vie pe document (23505); identitatea inghetata (23514); sectorul disjunct (23514); versiunea 2 cu acelasi numar, vechea anulata;
--                interpretarea: contradictia cu actul = 23514, versiune noua cu CAS
--   t_import     (a) (c) sursa refolosita (sha256), ancora fara numar → document FARA serie cu proiectantul ca rol; ancora cu numar pe seria istorica; dublura
--                fara referinta promovata = 23514; reconcilierea; (b) un act 725A dupa pornirea de la 720 = 23514
--   t_in_timpul  (pe clasa, 20270130b r6 / S4a r10) accesul la proiect retras DUPA verificarea de la inceput: pentru fiecare RPC S4b si ambalaj S0b, cererea care
--                ar reusi / ar da raspuns diferentiat = EXACT 42501 generic, nimic scris (nici cheia), functia de acces chemata si dupa limita
-- FIXTURI: coloanele si constrangerile PRODUCTIEI cunoscute (employees.department NOT NULL, profiles.role explicit, app_modules, cod_intern UNIQUE, hr_decizii 20261018a,
--   izo_suduri 20270117a: o sudura sursa = 'dosar' cere randul ei de import in izo_dosar_importuri (CHECK izo_suduri_dosar_ck) — scris ca proprietarul, ca dry-run-ul S9a).
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $fix$
DECLARE u uuid; m text; n text; e bigint; v_p1 bigint; v_p2 bigint; v_x bigint; v_imp bigint; v_emp bigint[] := '{}'; k integer; v_dep boolean;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'DRY 20270205a PRECONDITIE: se ruleaza ca postgres (acum %)', current_user; END IF;
  IF nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL OR nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'DRY 20270205a PRECONDITIE: sesiune proaspata (fara JWT setat inainte)';
  END IF;
  IF to_regprocedure('public.fn_ctc_pvla_ciorna_salveaza(uuid, bigint, bigint, integer, jsonb)') IS NULL OR to_regclass('public.ctc_pvla') IS NULL THEN
    RAISE EXCEPTION 't_drept FAIL: migrarea 20270205a nu e aplicata (RPC-urile / tabelele lipsesc)';
  END IF;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true), ('executie', NULL, 'Executie', true, true)
    ON CONFLICT (key) DO NOTHING;
  v_dep := EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'employees' AND column_name = 'department');
  FOR k IN 1 .. 4 LOOP
    IF v_dep THEN
      EXECUTE 'INSERT INTO public.employees (name, department) VALUES ($1, $2) RETURNING id' INTO v_x USING 'ZZDRY0203A SINTETIC' || k || ' PRENUME', 'dry-run 20270205a';
    ELSE
      INSERT INTO public.employees (name) VALUES ('ZZDRY0203A SINTETIC' || k || ' PRENUME') RETURNING id INTO v_x;
    END IF;
    v_emp := v_emp || v_x;
  END LOOP;
  FOR u, m, n, e IN SELECT * FROM (VALUES ('f0000000-0000-4000-8000-0000000203a1'::uuid, 'ctc', 'editor', v_emp[3]),
                                          ('f0000000-0000-4000-8000-0000000203a2'::uuid, 'ctc', 'viewer', NULL::bigint),
                                          ('f0000000-0000-4000-8000-0000000203a3'::uuid, 'executie', 'admin', NULL),
                                          ('f0000000-0000-4000-8000-0000000203a4'::uuid, 'ctc', 'editor', NULL),
                                          ('f0000000-0000-4000-8000-0000000203a5'::uuid, 'ctc', 'editor', v_emp[1]),
                                          ('f0000000-0000-4000-8000-0000000203a6'::uuid, 'ctc', 'viewer', v_emp[2])) v LOOP
    INSERT INTO auth.users (id) VALUES (u) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.profiles (id, is_owner, role, can_access_ctc, employee_id) VALUES (u, false, 'teren', m = 'ctc', e) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES (u, m, n);
  END LOOP;
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-S4B-P1', 'DRY S4B PROIECT UNU', v_emp[3]) RETURNING id INTO v_p1;
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-S4B-P2', 'DRY S4B PROIECT DOI') RETURNING id INTO v_p2;
  PERFORM set_config('dry.p1', v_p1::text, true); PERFORM set_config('dry.p2', v_p2::text, true);
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('f0000000-0000-4000-8000-0000000203a4', v_p2, 'editor');
  INSERT INTO public.executie_tronsoane (proiect_id, cod, km_start_m, km_end_m) VALUES (v_p1, 'DRYT1', 0, 12500) RETURNING id INTO v_x; PERFORM set_config('dry.tr1', v_x::text, true);
  -- sudura din dosar a lui P1: pe productie (20270117a) un rand sursa = 'dosar' cere randul de import (izo_suduri_dosar_ck: dosar_import_id, fara declaratie / data);
  -- importul se scrie ca proprietarul (garda a1_izo_suduri_dosar lasa sesiunea postgres), ca in dry-run-ul S9a (20270126a). Clona 176, 06.12.2026: fara el, 23514 la fixturi.
  INSERT INTO public.izo_dosar_importuri (proiect_id, tronson_id, import_id, format, fisier, foaie, fisier_sha256, payload_sha256, amprenta_plan, motiv, n_randuri, creat_de)
  VALUES (v_p1, v_x, 'dry-s4b-1', 'centralizator_dwg', 'dry_s4b.xlsx', 'DRY', repeat('a', 64), repeat('b', 64), repeat('c', 64), 'dry-run 20270205a', 1, 'f0000000-0000-4000-8000-0000000203a1') RETURNING id INTO v_imp;
  INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, tip_sudura, stare, poanson, sursa, dosar_import_id) VALUES (v_p1, v_x, 9001, 'linie', 'aprobata', 'ZZ1', 'dosar', v_imp) RETURNING id INTO v_x;
  PERFORM set_config('dry.s1', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p1, 'DRY S4B carte unu') RETURNING id INTO v_x; PERFORM set_config('dry.c1', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p2, 'DRY S4B carte doi') RETURNING id INTO v_x; PERFORM set_config('dry.c2', v_x::text, true);
  INSERT INTO public.hr_decizii_tipuri (cod, denumire, eticheta_functie, nivel, autorizatie_ceruta, rol_cod, unic_activ, camp_efect)
  VALUES ('RTE', 'DRY RTE', 'RTE', 'proiect', 'obligatorie', 'rte', true, 'rte_employee_id'), ('SEF_SANTIER', 'DRY sef', 'Sef de santier', 'proiect', 'nu', 'sef_santier', true, 'sef_santier_employee_id') ON CONFLICT (cod) DO NOTHING;
  INSERT INTO public.hr_decizii (origine, tip_cod, eticheta_functie, nivel, employee_id, proiect_id, an, numar, data_efect, stare, creat_de)
  VALUES ('import', 'RTE', 'RTE', 'proiect', v_emp[2], v_p1, 2099, 99321, DATE '2026-01-01', 'emisa', 'f0000000-0000-4000-8000-0000000203a1'),
         ('import', 'SEF_SANTIER', 'Sef de santier', 'proiect', v_emp[4], v_p1, 2099, 99322, DATE '2026-01-01', 'emisa', 'f0000000-0000-4000-8000-0000000203a1');
  INSERT INTO public.ctc_responsabili (employee_id, de_la, motiv, creat_de) VALUES (v_emp[1], DATE '2025-01-01', 'dry-run 20270205a', 'f0000000-0000-4000-8000-0000000203a1');
  -- pe clona exista responsabili CTC REALI (rubrica e globala, nu pe proiect): ciornele aleg explicit CTC-ul sintetic (semnatari_alesi.ctc), ca in ecran
  PERFORM set_config('dry.ctc', v_emp[1]::text, true);
  RAISE NOTICE 'DRY 20270205a fixturi ok: P1 %, P2 %', v_p1, v_p2;
END $fix$;

CREATE FUNCTION pg_temp.pv_v(k text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT current_setting('dry.' || k)::bigint $f$;
CREATE FUNCTION pg_temp.pv_u(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE k WHEN 'ed' THEN 'f0000000-0000-4000-8000-0000000203a1' WHEN 'vw' THEN 'f0000000-0000-4000-8000-0000000203a2'
                WHEN 'ni' THEN 'f0000000-0000-4000-8000-0000000203a3' WHEN 'rs' THEN 'f0000000-0000-4000-8000-0000000203a4'
                WHEN 'ct' THEN 'f0000000-0000-4000-8000-0000000203a5' WHEN 'rt' THEN 'f0000000-0000-4000-8000-0000000203a6' END::uuid $f$;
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
CREATE FUNCTION pg_temp.pv_cheie(n integer) RETURNS text LANGUAGE sql IMMUTABLE AS $f$ SELECT 'd0000000-0000-4000-8000-0000002030' || lpad(n::text, 2, '0') $f$;
-- ciorna LANSARE pe fir curent, sectorul [de, pana] in unitatea T1
CREATE FUNCTION pg_temp.pv_ciorna(de integer, pana integer) RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT jsonb_build_object('unitate_id', pg_temp.pv_v('u1'), 'lant', 'fir_curent', 'faza_cod', 'LANSARE', 'obiect', 'conducta', 'data_inceput', '2026-05-14', 'data_sfarsit', '2026-05-14',
    'localizare', jsonb_build_object('tip', 'interval', 'segmente', jsonb_build_array(jsonb_build_object('de_la_m', de, 'pana_la_m', pana))), 'cantitati', jsonb_build_object('L_m', pana - de),
    'teava', jsonb_build_object('dn', 600, 'de_mm', 610, 'grosimi_mm', jsonb_build_array(7.1), 'marca', 'L360NE'), 'planse', jsonb_build_array('Schema de montaj T1'), 'proiect_nr', 'P-1/2026',
    'proiectant_participare', 'nu_se_aplica', 'semnatari_alesi', jsonb_build_object('ctc', pg_temp.pv_v('ctc')::text),
    'suduri', jsonb_build_array(jsonb_build_object('sudura_id', pg_temp.pv_v('s1'), 'remediere', 0, 'identificator', 'T1S9001')))::text
$f$;

-- configuratiile cartilor c1 / c2 (profilul transgaz v1), unitatea T1 pe c1, regulile S4a (implicitele) si textul aprobat LANSARE (D12: ct → rt → ed = MP), seria istorica A
DO $cfg$
DECLARE c text; v_t bigint;
BEGIN
  PERFORM pg_temp.pv_ca('ed');
  FOREACH c IN ARRAY ARRAY['c1', 'c2'] LOOP
    PERFORM public.fn_ctc_config_noua(pg_temp.pv_v(c), (SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1),
      '{"plansa_pvla": "plansa_unitatii", "forma_tabel_sudura": "grupat_pe_echipe", "locul_probelor": "intercalate", "cuplari_dupa_proba_finala": "da", "inchidere_dupa_proba_finala": "da",
        "locul_etalonarilor": "langa_proba", "isc_pe_fd": "dupa_program_avizat", "informare_autoritati": "ceruta", "pachet_proba": "cerut", "pachet_lansare": "cerut",
        "numerotare": {"pvrc": "serie_comuna_proiect_volum", "pvla": "serie_comuna_proiect_volum", "pv_proba": "serie_comuna_proiect_volum", "fd_proba": "registrul_constructorului",
                       "pvv": "fara_numar", "tabel_sudura": "numerotare_proprie", "buletin_vt": "numerotare_proprie", "decizie": "dezactivat"}, "volume": ["conducta"]}'::jsonb, 'dry-run 20270205a');
  END LOOP;
  PERFORM set_config('dry.u1', (SELECT id FROM public.fn_ctc_unitate_adauga(pg_temp.pv_v('c1'), 'tronson', 'T1', 'Tronsonul 1', 'conducta', 'interval_km', 0, 12500, NULL, pg_temp.pv_v('tr1'), 'normala'))::text, true);
  PERFORM public.fn_ctc_pvla_reguli_noua(pg_temp.pv_cheie(1)::uuid, pg_temp.pv_v('c1'), NULL,
    '{"montaj_echivalat_lansare": "permis_pana_la", "montaj_echivalat_pana_la": "2026-01-31", "pat_cerut": "F_si_L", "restante_ciorne": "erp", "toleranta_lungime_pct": "necunoscut", "anunt_10_zile": "verificat", "serie_pvla": "continua_serie_istorica"}'::jsonb, 'implicitele');
  PERFORM set_config('dry.serieA', (SELECT id FROM public.fn_ctc_registru_serie_istorica(pg_temp.pv_cheie(2)::uuid, pg_temp.pv_v('c1'), 'conducta', 'A', 'seria istorica A'))::text, true);
  PERFORM pg_temp.pv_postgres();
  SELECT (pg_temp.pv_j('ct', format('SELECT id FROM public.fn_ctc_pvla_text_propune(%L::uuid, %s, %L, %L, %L, %L, %L, %L, %L)', pg_temp.pv_cheie(3), pg_temp.pv_v('c1'), 'fir_curent', 'LANSARE', 'conducta',
    'lansare țeavă Dn{dn} ({de_mm} x {grosimi_mm} mm, {marca}), L = {L_m} m – TRONSON {tronson}', 'Lansarea conductei s-a realizat prin așezarea acesteia în șanțul săpat anterior.', 'astuparea șanțului', 'propunere')) ->> 'id')::bigint INTO v_t;
  PERFORM pg_temp.pv_j('rt', format('SELECT stare FROM public.fn_ctc_pvla_text_decide(%L::uuid, %s, %L, %L, NULL)', pg_temp.pv_cheie(4), v_t, 'propus', 'confirma_rte'));
  PERFORM pg_temp.pv_j('ed', format('SELECT stare FROM public.fn_ctc_pvla_text_decide(%L::uuid, %s, %L, %L, NULL)', pg_temp.pv_cheie(5), v_t, 'aprobat_ctc_rte', 'aproba'));
  IF (SELECT stare FROM public.ctc_pvla_texte WHERE id = v_t) <> 'aprobat' THEN RAISE EXCEPTION 'DRY 20270205a fixturi: textul LANSARE nu e aprobat'; END IF;
END $cfg$;

-- ─── t_drept ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v jsonb; m1 text; m2 text; c bigint := pg_temp.pv_v('c1');
BEGIN
  v := pg_temp.pv_j('vw', 'SELECT (SELECT count(*) FROM public.ctc_pvla) + (SELECT count(*) FROM public.ctc_pvla_pachete) + (SELECT count(*) FROM public.ctc_carte_semnatari_externi) AS n');
  IF (v ->> 'n')::int <> 0 THEN RAISE EXCEPTION 't_drept FAIL: tabelele S4b nu sunt goale la start (%)', v; END IF;
  PERFORM pg_temp.pv_refuza('vw', format('SELECT public.fn_ctc_pvla_pachet_creeaza(gen_random_uuid(), %s, %s, DATE %L, NULL)', c, pg_temp.pv_v('u1'), '2026-05-15'), '42501');
  PERFORM pg_temp.pv_refuza('ni', format('SELECT public.fn_ctc_pvla_pachet_creeaza(gen_random_uuid(), %s, %s, DATE %L, NULL)', c, pg_temp.pv_v('u1'), '2026-05-15'), '42501');
  PERFORM pg_temp.pv_refuza('fara_jwt', format('SELECT public.fn_ctc_pvla_pachet_creeaza(gen_random_uuid(), %s, %s, DATE %L, NULL)', c, pg_temp.pv_v('u1'), '2026-05-15'), '42501');
  -- rs: cartea P1 (proiect nepermis) = acelasi mesaj ca o carte inexistenta; un PV inexistent = acelasi mesaj
  m1 := pg_temp.pv_mesaj('rs', format('SELECT public.fn_ctc_pvla_pachet_creeaza(gen_random_uuid(), %s, %s, DATE %L, NULL)', c, pg_temp.pv_v('u1'), '2026-05-15'));
  m2 := pg_temp.pv_mesaj('rs', format('SELECT public.fn_ctc_pvla_pachet_creeaza(gen_random_uuid(), %s, %s, DATE %L, NULL)', -1, pg_temp.pv_v('u1'), '2026-05-15'));
  IF m1 IS DISTINCT FROM m2 OR m1 NOT LIKE '42501:%' OR pg_temp.pv_mesaj('ed', 'SELECT public.fn_ctc_pvla_verifica(gen_random_uuid(), -1, 1)') IS DISTINCT FROM m1 THEN
    RAISE EXCEPTION 't_drept FAIL: oracol (% / %)', m1, m2;
  END IF;
  -- scrierea directa in tabele (fara INSERT / UPDATE / DELETE pentru clienti)
  PERFORM pg_temp.pv_refuza('ed', format('INSERT INTO public.ctc_carte_semnatari_externi (carte_id, proiect_id, rol, volum, nume, de_la, motiv, creat_de) VALUES (%s, %s, %L, %L, %L, DATE %L, %L, %L)',
    c, pg_temp.pv_v('p1'), 'diriginte', 'conducta', 'X Y', '2025-01-01', 'x', pg_temp.pv_u('ed')), '42501');
  PERFORM pg_temp.pv_refuza('ed', 'UPDATE public.ctc_pvla SET observatii = observatii', '42501');
  PERFORM pg_temp.pv_refuza('ed', 'DELETE FROM public.ctc_pvla_suduri', '42501');
  RAISE NOTICE 'DRY 20270205a t_drept OK';
END $t$;

-- ─── t_ambalaje (d) ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v jsonb; c bigint := pg_temp.pv_v('c1');
BEGIN
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, %L, %s, NULL, NULL, false)', c, 'p2_pvla', pg_temp.pv_v('u1')), '23514');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_registru_import_istoric(gen_random_uuid(), %s, %L, %s, NULL, %L, %L)', pg_temp.pv_v('serieA'), 'p2_pvla', pg_temp.pv_v('u1'), '600A', '600A'), '23514');
  IF pg_temp.pv_mesaj('ed', format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, %L, %s, NULL, NULL, false)', c, 'p2_pvla', pg_temp.pv_v('u1'))) NOT LIKE '23514: %fila PVLA%' THEN
    RAISE EXCEPTION 't_ambalaje FAIL: mesajul rutei S4';
  END IF;
  v := pg_temp.pv_j('ed', format('SELECT id, stare FROM public.fn_ctc_registru_emite(gen_random_uuid(), %s, %L, %s, NULL, NULL, false)', c, 'p2_pvrc_unitate', pg_temp.pv_v('u1')));
  IF v ->> 'stare' <> 'ciorna' THEN RAISE EXCEPTION 't_ambalaje FAIL: PVRC prin S0b (%)', v; END IF;
  PERFORM set_config('dry.pvrc', v ->> 'id', true);
  RAISE NOTICE 'DRY 20270205a t_ambalaje OK';
END $t$;

-- ─── t_flux ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v jsonb; c bigint := pg_temp.pv_v('c1'); v_sb bigint; v_pv bigint; v_e bigint;
BEGIN
  v := pg_temp.pv_j('ed', format('SELECT id, stare FROM public.fn_ctc_pvla_semnatar_extern_adauga(%L::uuid, %s, %L, %L, %L, DATE %L, NULL, %L)', pg_temp.pv_cheie(10), c, 'diriginte', 'conducta', 'DIRIGINTE UNU', '2025-01-01', 'contract'));
  v_e := (v ->> 'id')::bigint; PERFORM set_config('dry.ext', v_e::text, true);
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_semnatar_extern_adauga(gen_random_uuid(), %s, %L, %L, %L, DATE %L, NULL, %L)', c, 'proiectant', 'conducta', 'PROIECTANT', '2025-01-01', 'x'), '22023');
  -- sablonul D12
  v := pg_temp.pv_j('ct', format('SELECT id, stare FROM public.fn_ctc_pvla_sablon_propune(%L::uuid, %s, %L, %L, false, %L)', pg_temp.pv_cheie(11), c, 'sabloane/pvla/' || c || '/v1.docx', repeat('a', 64), 'formularul real'));
  v_sb := (v ->> 'id')::bigint; PERFORM set_config('dry.sb', v_sb::text, true);
  PERFORM pg_temp.pv_refuza('ct', format('SELECT public.fn_ctc_pvla_sablon_propune(gen_random_uuid(), %s, %L, %L, false, %L)', c, 'sabloane/pvla/' || c || '/v1b.docx', repeat('b', 64), 'x'), '23505');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_sablon_decide(gen_random_uuid(), %s, %L, %L, NULL)', v_sb, 'propus', 'aproba'), '23514');
  PERFORM pg_temp.pv_refuza('ct', format('SELECT public.fn_ctc_pvla_sablon_decide(gen_random_uuid(), %s, %L, %L, NULL)', v_sb, 'propus', 'confirma_rte'), '42501');
  v := pg_temp.pv_j('rt', format('SELECT stare FROM public.fn_ctc_pvla_sablon_decide(%L::uuid, %s, %L, %L, NULL)', pg_temp.pv_cheie(12), v_sb, 'propus', 'confirma_rte'));
  v := pg_temp.pv_j('ed', format('SELECT stare FROM public.fn_ctc_pvla_sablon_decide(%L::uuid, %s, %L, %L, NULL)', pg_temp.pv_cheie(13), v_sb, 'aprobat_ctc_rte', 'aproba'));
  IF v ->> 'stare' <> 'aprobat' THEN RAISE EXCEPTION 't_flux FAIL: sablonul nu e aprobat (%)', v; END IF;
  -- ciorna + suduri
  v := pg_temp.pv_j('ed', format('SELECT id, stare, versiune FROM public.fn_ctc_pvla_ciorna_salveaza(%L::uuid, %s, NULL, NULL, %L::jsonb)', pg_temp.pv_cheie(14), c, pg_temp.pv_ciorna(1180, 1992)));
  v_pv := (v ->> 'id')::bigint; PERFORM set_config('dry.pv1', v_pv::text, true);
  IF v ->> 'stare' <> 'ciorna' OR (SELECT count(*) FROM public.ctc_pvla_suduri WHERE pvla_id = v_pv) <> 1 THEN RAISE EXCEPTION 't_flux FAIL: ciorna (%)', v; END IF;
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_ciorna_salveaza(gen_random_uuid(), %s, %s, 1, %L::jsonb)', c, v_pv, '{"suduri": [{"sudura_id": -1, "remediere": 0, "identificator": "X"}]}'), '42501');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_ciorna_salveaza(gen_random_uuid(), %s, %s, 1, %L::jsonb)', c, v_pv, '{"camp_strain": 1}'), '22023');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_ciorna_salveaza(gen_random_uuid(), %s, %s, 7, %L::jsonb)', c, v_pv, '{"observatii": "x"}'), '40001');
  -- verificarea: ed (MP, nu CTC titular) = 42501; ct = verificat; semnatarii din surse; textul redat
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_verifica(gen_random_uuid(), %s, 1)', v_pv), '42501');
  v := pg_temp.pv_j('ct', format('SELECT stare, titlu, semnatari_fotografie AS f FROM public.fn_ctc_pvla_verifica(%L::uuid, %s, 1)', pg_temp.pv_cheie(15), v_pv));
  IF v ->> 'stare' <> 'verificata' OR v ->> 'titlu' <> 'lansare țeavă Dn600 (610 x 7.1 mm, L360NE), L = 812 m – TRONSON T1'
     OR v -> 'f' -> 'ctc' ->> 'nume_complet' NOT LIKE 'ZZDRY0203A SINTETIC1%' OR v -> 'f' -> 'rte' ->> 'nume_complet' NOT LIKE 'ZZDRY0203A SINTETIC2%'
     OR v -> 'f' -> 'sef_santier' ->> 'nume_complet' NOT LIKE 'ZZDRY0203A SINTETIC4%' OR (v -> 'f' -> 'diriginte' ->> 'semnatar_extern_id')::bigint <> v_e THEN
    RAISE EXCEPTION 't_flux FAIL: verificarea (%)', v;
  END IF;
  -- tiparirea inaintea pornirii seriei = 23514
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_tipareste(gen_random_uuid(), %s)', v_pv), '23514');
  RAISE NOTICE 'DRY 20270205a t_flux OK';
END $t$;

-- ─── t_serie (b) ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v jsonb; v2 jsonb; c bigint := pg_temp.pv_v('c1'); v_pv bigint := pg_temp.pv_v('pv1');
BEGIN
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_serie_pornire(gen_random_uuid(), %s, %L, %s, 720, %L, %L)', c, 'conducta', pg_temp.pv_v('serieA'), 'cifre_A', 'x'), '42501');
  PERFORM pg_temp.pv_refuza('ct', format('SELECT public.fn_ctc_pvla_serie_pornire(gen_random_uuid(), %s, %L, %s, 720, %L, %L)', c, 'conducta', pg_temp.pv_v('serieA'), 'alta_forma', 'x'), '22023');
  v := pg_temp.pv_j('ct', format('SELECT id, ultimul_pe_hartie, sufix_tiparit FROM public.fn_ctc_pvla_serie_pornire(%L::uuid, %s, %L, %s, 720, %L, %L)', pg_temp.pv_cheie(20), c, 'conducta', pg_temp.pv_v('serieA'), 'cifre_A', 'ultimul pe hartie'));
  IF (v ->> 'ultimul_pe_hartie')::int <> 720 OR v ->> 'sufix_tiparit' <> 'A' OR (SELECT ultimul_numar FROM public.ctc_registru_serii WHERE carte_id = c AND cheie = 'comuna') <> 720 THEN
    RAISE EXCEPTION 't_serie FAIL: pornirea (%)', v;
  END IF;
  PERFORM pg_temp.pv_refuza('ct', format('SELECT public.fn_ctc_pvla_serie_pornire(gen_random_uuid(), %s, %L, %s, 800, %L, %L)', c, 'conducta', pg_temp.pv_v('serieA'), 'cifre_A', 'x'), '23505');
  v := pg_temp.pv_j('ed', format('SELECT public.fn_ctc_pvla_tipareste(%L::uuid, %s) AS m', pg_temp.pv_cheie(21), v_pv)) -> 'm';
  IF v ->> 'numar_afisat' <> '721A' OR v -> 'campuri' -> 'identificare' ->> 'text' <> 'între km1+180 – km1+992' OR v -> 'campuri' -> 'nr' ->> 'text' <> '721A'
     OR v -> 'semnatari' -> 'proiectant' ->> 'participare' <> 'nu_se_aplica' THEN RAISE EXCEPTION 't_serie FAIL: manifestul (%)', v; END IF;
  v2 := pg_temp.pv_j('ed', format('SELECT public.fn_ctc_pvla_tipareste(%L::uuid, %s) AS m', pg_temp.pv_cheie(21), v_pv)) -> 'm';
  IF v2 IS DISTINCT FROM v THEN RAISE EXCEPTION 't_serie FAIL: reincercarea nu intoarce acelasi manifest'; END IF;
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_ciorna_salveaza(gen_random_uuid(), %s, %s, 4, %L::jsonb)', c, v_pv, '{"observatii": "x"}'), '23514');
  PERFORM set_config('dry.doc1', (SELECT document_id FROM public.ctc_pvla WHERE id = v_pv)::text, true);
  RAISE NOTICE 'DRY 20270205a t_serie OK';
END $t$;

-- ─── t_pachet ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v jsonb; c bigint := pg_temp.pv_v('c1'); v_k bigint; v_d1 bigint; v_d2 bigint;
BEGIN
  v_k := (pg_temp.pv_j('ed', format('SELECT id FROM public.fn_ctc_pvla_pachet_creeaza(%L::uuid, %s, %s, DATE %L, %L)', pg_temp.pv_cheie(30), c, pg_temp.pv_v('u1'), '2026-05-15', 'km2–km4')) ->> 'id')::bigint;
  v_d1 := (pg_temp.pv_j('ed', format('SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza(%L::uuid, %s, NULL, NULL, %L::jsonb)', pg_temp.pv_cheie(31), c, pg_temp.pv_ciorna(2000, 3000))) ->> 'id')::bigint;
  v_d2 := (pg_temp.pv_j('ed', format('SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza(%L::uuid, %s, NULL, NULL, %L::jsonb)', pg_temp.pv_cheie(32), c, pg_temp.pv_ciorna(3000, 4000))) ->> 'id')::bigint;
  PERFORM pg_temp.pv_j('ed', format('SELECT id FROM public.fn_ctc_pvla_pachet_membru(%L::uuid, %s, 1, %s)', pg_temp.pv_cheie(33), v_d1, v_k));
  PERFORM pg_temp.pv_j('ed', format('SELECT id FROM public.fn_ctc_pvla_pachet_membru(%L::uuid, %s, 1, %s)', pg_temp.pv_cheie(34), v_d2, v_k));
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_pachet_tipareste(gen_random_uuid(), %s)', v_k), '23514');
  PERFORM pg_temp.pv_j('ct', format('SELECT stare FROM public.fn_ctc_pvla_verifica(%L::uuid, %s, 2)', pg_temp.pv_cheie(35), v_d1));
  PERFORM pg_temp.pv_j('ct', format('SELECT stare FROM public.fn_ctc_pvla_verifica(%L::uuid, %s, 2)', pg_temp.pv_cheie(36), v_d2));
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_tipareste(gen_random_uuid(), %s)', v_d1), '23514');
  v := pg_temp.pv_j('ed', format('SELECT public.fn_ctc_pvla_pachet_tipareste(%L::uuid, %s) AS m', pg_temp.pv_cheie(37), v_k)) -> 'm';
  IF jsonb_array_length(v -> 'pvuri') <> 2 OR v -> 'pvuri' -> 0 ->> 'numar_afisat' <> '722A' OR v -> 'pvuri' -> 1 ->> 'numar_afisat' <> '723A' OR (v -> 'pvuri' -> 0 ->> 'pvla_id')::bigint <> v_d1
     OR (SELECT stare FROM public.ctc_pvla_pachete WHERE id = v_k) <> 'tiparit' THEN RAISE EXCEPTION 't_pachet FAIL: (%)', v; END IF;
  PERFORM set_config('dry.k1', v_k::text, true); PERFORM set_config('dry.d1', v_d1::text, true); PERFORM set_config('dry.d2', v_d2::text, true);
  -- runda 1 Jakarinos: (1) subtraversarea inexistenta / a altei carti la ciorna = 42501 generic (fara oracol de existenta); (11) abandonul cu versiunea NULL = 22023
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_ciorna_salveaza(gen_random_uuid(), %s, NULL, NULL, %L::jsonb)', c, (pg_temp.pv_ciorna(9000, 9100)::jsonb || '{"subtraversare_id": 999999999}'::jsonb)::text), '42501');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_ciorna_abandoneaza(gen_random_uuid(), %s, NULL, %L)', v_d1, 'x'), '22023');
  RAISE NOTICE 'DRY 20270205a t_pachet OK';
END $t$;

-- ─── t_corectura (D13) + interpretari ────────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v jsonb; c bigint := pg_temp.pv_v('c1'); v_doc bigint := pg_temp.pv_v('doc1'); v_x bigint; v_nou bigint;
BEGIN
  v := pg_temp.pv_j('ed', format('SELECT id, corecteaza_document_id, profil_validare FROM public.fn_ctc_pvla_corectura_deschide(%L::uuid, %s, %L, %L)', pg_temp.pv_cheie(40), v_doc, 'continut', 'lungimea gresita'));
  v_x := (v ->> 'id')::bigint;
  IF (v ->> 'corecteaza_document_id')::bigint <> v_doc OR v ->> 'profil_validare' <> 'emitere' THEN RAISE EXCEPTION 't_corectura FAIL: deschiderea (%)', v; END IF;
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_corectura_deschide(gen_random_uuid(), %s, %L, %L)', v_doc, 'continut', 'inca una'), '23505');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_ciorna_salveaza(gen_random_uuid(), %s, %s, 1, %L::jsonb)', c, v_x, '{"faza_cod": "CULOAR"}'), '23514');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_ciorna_salveaza(gen_random_uuid(), %s, %s, 1, %L::jsonb)', c, v_x, '{"localizare": {"tip": "interval", "segmente": [{"de_la_m": 5000, "pana_la_m": 6000}]}, "tip_corectie": "rectificare_transcriere", "dovada": "jurnal"}'), '23514');
  PERFORM pg_temp.pv_j('ed', format('SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza(%L::uuid, %s, %s, 1, %L::jsonb)', pg_temp.pv_cheie(41), c, v_x, '{"cantitati": {"L_m": 810}}'));
  PERFORM pg_temp.pv_j('ct', format('SELECT stare FROM public.fn_ctc_pvla_verifica(%L::uuid, %s, 2)', pg_temp.pv_cheie(42), v_x));
  v := pg_temp.pv_j('ed', format('SELECT public.fn_ctc_pvla_tipareste(%L::uuid, %s) AS m', pg_temp.pv_cheie(43), v_x)) -> 'm';
  v_nou := (v ->> 'document_id')::bigint;
  IF (v ->> 'versiune')::int <> 2 OR v ->> 'numar_afisat' <> '721A' OR (SELECT stare FROM public.ctc_registru_documente WHERE id = v_doc) <> 'anulat'
     OR (SELECT numar FROM public.ctc_registru_documente WHERE id = v_nou) <> 721 THEN RAISE EXCEPTION 't_corectura FAIL: versiunea noua (%)', v; END IF;
  -- interpretarile pe versiunea noua
  v := pg_temp.pv_j('ct', format('SELECT id, versiune FROM public.fn_ctc_pvla_interpretare_confirma(%L::uuid, %s, %L, %L::jsonb, %L, %L, %L, NULL)', pg_temp.pv_cheie(44), v_nou, 'sector', '{"segmente": [{"de_la_m": 1200, "pana_la_m": 1900}]}', 'jurnal_santier', 'jurnal 14.05.2026', 'sectorul real'));
  PERFORM pg_temp.pv_refuza('ct', format('SELECT public.fn_ctc_pvla_interpretare_confirma(gen_random_uuid(), %s, %L, %L::jsonb, %L, %L, %L, 1)', v_nou, 'sector', '{"segmente": [{"de_la_m": 100, "pana_la_m": 500}]}', 'jurnal_santier', 'x', 'x'), '23514');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_interpretare_confirma(gen_random_uuid(), %s, %L, %L::jsonb, %L, %L, %L, 1)', v_nou, 'sector', '{"segmente": [{"de_la_m": 1200, "pana_la_m": 1900}]}', 'jurnal_santier', 'x', 'x'), '42501');
  PERFORM pg_temp.pv_refuza('ct', format('SELECT public.fn_ctc_pvla_interpretare_confirma(gen_random_uuid(), %s, %L, %L::jsonb, %L, %L, %L, 0)', v_nou, 'sector', '{"segmente": [{"de_la_m": 1200, "pana_la_m": 1900}]}', 'jurnal_santier', 'x', 'x'), '40001');
  v_x := (pg_temp.pv_j('ct', format('SELECT versiune FROM public.fn_ctc_pvla_interpretare_confirma(%L::uuid, %s, %L, %L::jsonb, %L, %L, %L, 1)', pg_temp.pv_cheie(45), v_nou, 'sector', '{"segmente": [{"de_la_m": 1180, "pana_la_m": 1992}]}', 'pachet_lansare', 'pachetul 7', 'tot sectorul')) ->> 'versiune')::int;
  IF v_x IS DISTINCT FROM 2 OR (SELECT stare FROM public.ctc_pvla_interpretari WHERE id = (v ->> 'id')::bigint) IS DISTINCT FROM 'inlocuita' THEN
    RAISE EXCEPTION 't_corectura FAIL: interpretarile (v1 %, v2 versiune %, starea v1 %)', v, v_x, (SELECT stare FROM public.ctc_pvla_interpretari WHERE id = (v ->> 'id')::bigint);
  END IF;
  PERFORM set_config('dry.docnou', v_nou::text, true);
  RAISE NOTICE 'DRY 20270205a t_corectura OK';
END $t$;

-- ─── t_import (a) (c) + coliziunea (b) ───────────────────────────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE v jsonb; c bigint := pg_temp.pv_v('c1'); v_su bigint; v_ra bigint; v_rb bigint; v_d1 bigint; v_d2 bigint; v_su3 bigint; v_rc bigint;
BEGIN
  v := pg_temp.pv_j('ed', format('SELECT id, stare FROM public.fn_ctc_pvla_import_sursa(%L::uuid, %s, %L, %L, %L, 2)', pg_temp.pv_cheie(50), c, 'Procese verbale la SL - T1.docx', repeat('c', 64), 'la_sl'));
  v_su := (v ->> 'id')::bigint;
  IF (pg_temp.pv_j('ed', format('SELECT id FROM public.fn_ctc_pvla_import_sursa(%L::uuid, %s, %L, %L, %L, 2)', pg_temp.pv_cheie(51), c, 'alt nume.docx', repeat('c', 64), 'la_sl')) ->> 'id')::bigint <> v_su THEN RAISE EXCEPTION 't_import FAIL: sursa nu e refolosita'; END IF;
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_import_sursa(gen_random_uuid(), %s, %L, %L, %L, 3)', c, 'x.docx', repeat('c', 64), 'la_sl'), '23514');
  v_ra := (pg_temp.pv_j('ed', format('SELECT id FROM public.fn_ctc_pvla_import_rand(%L::uuid, %s, %L, %L::jsonb, %L::jsonb, %L::jsonb)', pg_temp.pv_cheie(52), v_su, 'p1#1', '{"faza": "culoar de lucru TRONSON 1", "nr": "", "concluzii": "S-a decopertat."}',
    format('{"nr_crt": 1, "faza_cod": "CULOAR", "unitate_id": %s, "data_inceput": "2025-07-17", "proiectant_participare": "a_participat"}', pg_temp.pv_v('u1')), '["km in afara tronsonului"]')) ->> 'id')::bigint;
  v_rb := (pg_temp.pv_j('ed', format('SELECT id FROM public.fn_ctc_pvla_import_rand(%L::uuid, %s, %L, %L::jsonb, %L::jsonb, %L::jsonb)', pg_temp.pv_cheie(53), v_su, 'p2#2', '{"faza": "culoar de lucru TRONSON 1", "nr": "Nr. 635A", "concluzii": "S-a decopertat."}',
    format('{"nr_crt": 2, "faza_cod": "CULOAR", "unitate_id": %s, "numar_tiparit": "635A", "numar_canonic": "635A", "lant": "fir_curent", "obiect": "conducta"}', pg_temp.pv_v('u1')), '[]')) ->> 'id')::bigint;
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_import_rand(gen_random_uuid(), %s, %L, %L::jsonb, %L::jsonb, %L::jsonb)', v_su, 'p1#1', '{"faza": "altceva"}', '{}', '[]'), '23505');
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_import_decide(gen_random_uuid(), %s, 1, %L, NULL, NULL, NULL)', v_ra, 'confirmat'), '42501');
  PERFORM pg_temp.pv_j('ct', format('SELECT stare FROM public.fn_ctc_pvla_import_decide(%L::uuid, %s, 1, %L, NULL, NULL, NULL)', pg_temp.pv_cheie(54), v_ra, 'confirmat'));
  PERFORM pg_temp.pv_refuza('ct', format('SELECT public.fn_ctc_pvla_import_decide(gen_random_uuid(), %s, 1, %L, NULL, %s, NULL)', v_rb, 'dublura_identica', v_ra), '23514');
  PERFORM pg_temp.pv_j('ct', format('SELECT stare FROM public.fn_ctc_pvla_import_decide(%L::uuid, %s, 1, %L, NULL, NULL, NULL)', pg_temp.pv_cheie(55), v_rb, 'confirmat'));
  PERFORM pg_temp.pv_refuza('ct', format('SELECT public.fn_ctc_pvla_import_reconciliaza(gen_random_uuid(), %s, NULL)', v_su), '23514');
  v := pg_temp.pv_j('ct', format('SELECT id, stare, lant, document_id FROM public.fn_ctc_pvla_import_promoveaza(%L::uuid, %s, 2, NULL, NULL)', pg_temp.pv_cheie(56), v_ra));
  v_d1 := (v ->> 'document_id')::bigint;
  PERFORM pg_temp.pv_refuza('ct', format('SELECT public.fn_ctc_pvla_import_promoveaza(gen_random_uuid(), %s, 2, NULL, NULL)', v_rb), '23514');
  v_d2 := (pg_temp.pv_j('ct', format('SELECT document_id FROM public.fn_ctc_pvla_import_promoveaza(%L::uuid, %s, 2, %s, %L)', pg_temp.pv_cheie(57), v_rb, pg_temp.pv_v('serieA'), 'cifre_A')) ->> 'document_id')::bigint;
  IF v ->> 'stare' <> 'tiparita' OR v ->> 'lant' IS NOT NULL
     OR (SELECT serie_id IS NULL AND numar_tiparit IS NULL AND 'proiectant' = ANY (roluri_cerute) AND origine = 'import_istoric' FROM public.ctc_registru_documente WHERE id = v_d1) IS NOT TRUE
     OR (SELECT serie_id = pg_temp.pv_v('serieA') AND numar_canonic = '635A' AND NOT ('proiectant' = ANY (roluri_cerute)) FROM public.ctc_registru_documente WHERE id = v_d2) IS NOT TRUE THEN
    RAISE EXCEPTION 't_import FAIL: documentele promovate (%)', v;
  END IF;
  IF (pg_temp.pv_j('ct', format('SELECT stare FROM public.fn_ctc_pvla_import_reconciliaza(%L::uuid, %s, NULL)', pg_temp.pv_cheie(58), v_su)) ->> 'stare') <> 'reconciliata' THEN RAISE EXCEPTION 't_import FAIL: reconcilierea'; END IF;
  PERFORM set_config('dry.su', v_su::text, true); PERFORM set_config('dry.rb', v_rb::text, true);
  -- (b) un act istoric 725A dupa pornirea de la 720 = 23514 (trigger-ul coliziunii)
  v_su3 := (pg_temp.pv_j('ed', format('SELECT id FROM public.fn_ctc_pvla_import_sursa(%L::uuid, %s, %L, %L, %L, 1)', pg_temp.pv_cheie(59), c, 'T2.docx', repeat('d', 64), 'la_sl')) ->> 'id')::bigint;
  v_rc := (pg_temp.pv_j('ed', format('SELECT id FROM public.fn_ctc_pvla_import_rand(%L::uuid, %s, %L, %L::jsonb, %L::jsonb, %L::jsonb)', pg_temp.pv_cheie(60), v_su3, 'p1#1', '{"faza": "x"}',
    format('{"nr_crt": 1, "faza_cod": "CULOAR", "unitate_id": %s, "numar_tiparit": "725A", "numar_canonic": "725A"}', pg_temp.pv_v('u1')), '[]')) ->> 'id')::bigint;
  PERFORM pg_temp.pv_j('ct', format('SELECT stare FROM public.fn_ctc_pvla_import_decide(%L::uuid, %s, 1, %L, NULL, NULL, NULL)', pg_temp.pv_cheie(61), v_rc, 'confirmat'));
  PERFORM pg_temp.pv_refuza('ct', format('SELECT public.fn_ctc_pvla_import_promoveaza(gen_random_uuid(), %s, 2, %s, %L)', v_rc, pg_temp.pv_v('serieA'), 'cifre_A'), '23514');
  PERFORM set_config('dry.su3', v_su3::text, true); PERFORM set_config('dry.rc', v_rc::text, true);
  -- bifa externa S0b pe versiunea noua + asocierea (ct), a doua = 23505
  v := pg_temp.pv_j('ed', format('SELECT id FROM public.fn_ctc_registru_bifa(%L::uuid, %s, %L, NULL, %L, DATE %L)', pg_temp.pv_cheie(62), pg_temp.pv_v('docnou'), 'diriginte', 'DIRIGINTE UNU', '2026-05-16'));
  PERFORM set_config('dry.bifa', v ->> 'id', true);
  PERFORM pg_temp.pv_j('ct', format('SELECT id FROM public.fn_ctc_pvla_bifa_externa_asociaza(%L::uuid, %s, %s, %L)', pg_temp.pv_cheie(63), (v ->> 'id')::bigint, pg_temp.pv_v('ext'), 'semnatura de pe scan'));
  -- anexa BM: LANSARE nu cere BM (23514); o ciorna CURATARE_SUDURI (pv_bm, rugozitate) + un document BM al cartii (fixtura, ca postgres) → anexa legata; dublura = 23505
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_anexa_leaga(gen_random_uuid(), %s, -1, %L, %L)', pg_temp.pv_v('pv1'), 'rugozitate', 'x'), '23514');
  INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, fisier_path) VALUES (c, 'bm', 'DRY BM rugozitate', 1, 'upload', 'ctc-documente', 'dry/' || c || '/bm1.pdf') RETURNING id INTO v_d1;
  v_d2 := (pg_temp.pv_j('ed', format('SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza(%L::uuid, %s, NULL, NULL, %L::jsonb)', pg_temp.pv_cheie(66), c,
    (pg_temp.pv_ciorna(6000, 6100)::jsonb || jsonb_build_object('faza_cod', 'CURATARE_SUDURI', 'cantitati', jsonb_build_object('N_suduri', 1)))::text)) ->> 'id')::bigint;
  v := pg_temp.pv_j('ed', format('SELECT id, stare FROM public.fn_ctc_pvla_anexa_leaga(%L::uuid, %s, %s, %L, %L)', pg_temp.pv_cheie(67), v_d2, v_d1, 'rugozitate', 'BM-ul lotului'));
  IF v ->> 'stare' IS DISTINCT FROM 'activa' THEN RAISE EXCEPTION 't_import FAIL: anexa (%)', v; END IF;
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_anexa_leaga(gen_random_uuid(), %s, %s, %L, %L)', v_d2, v_d1, 'rugozitate', 'x'), '23505');
  PERFORM set_config('dry.anexa', v ->> 'id', true); PERFORM set_config('dry.bm', v_d1::text, true);
  -- a doua asociere pe ACEEASI bifa (dry.bifa, nu id-ul anexei) = 23505
  PERFORM pg_temp.pv_refuza('ct', format('SELECT public.fn_ctc_pvla_bifa_externa_asociaza(gen_random_uuid(), %s, %s, %L)', pg_temp.pv_v('bifa'), pg_temp.pv_v('ext'), 'x'), '23505');
  -- artefactul pe pachet: paginile acopera TOATE PV-urile manifestului cu acel sablon (d1 + d2); doar d1 = 23514 (runda 1 Jakarinos, 7); idempotent; sablon diferit = 23514
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_artefact_inregistreaza(gen_random_uuid(), NULL, %s, %L, %L, %L, %s, %L, %L::jsonb)', pg_temp.pv_v('k1'), 'pvla/' || c || '/partial.docx', repeat('e', 64), 'pvla-docx-v1', pg_temp.pv_v('sb'), repeat('a', 64), format('[{"pvla_id": %s, "pagina": 1}]', pg_temp.pv_v('d1'))), '23514');
  v := pg_temp.pv_j('ed', format('SELECT id FROM public.fn_ctc_pvla_artefact_inregistreaza(%L::uuid, NULL, %s, %L, %L, %L, %s, %L, %L::jsonb)', pg_temp.pv_cheie(64), pg_temp.pv_v('k1'), 'pvla/' || c || '/pachet.docx', repeat('e', 64), 'pvla-docx-v1', pg_temp.pv_v('sb'), repeat('a', 64), format('[{"pvla_id": %s, "pagina": 1}, {"pvla_id": %s, "pagina": 2}]', pg_temp.pv_v('d1'), pg_temp.pv_v('d2'))));
  IF (pg_temp.pv_j('ed', format('SELECT id FROM public.fn_ctc_pvla_artefact_inregistreaza(%L::uuid, NULL, %s, %L, %L, %L, %s, %L, %L::jsonb)', pg_temp.pv_cheie(65), pg_temp.pv_v('k1'), 'pvla/' || c || '/pachet.docx', repeat('e', 64), 'pvla-docx-v1', pg_temp.pv_v('sb'), repeat('a', 64), format('[{"pvla_id": %s, "pagina": 1}, {"pvla_id": %s, "pagina": 2}]', pg_temp.pv_v('d1'), pg_temp.pv_v('d2')))) ->> 'id') IS DISTINCT FROM (v ->> 'id') THEN
    RAISE EXCEPTION 't_import FAIL: artefactul nu e idempotent';
  END IF;
  PERFORM pg_temp.pv_refuza('ed', format('SELECT public.fn_ctc_pvla_artefact_inregistreaza(gen_random_uuid(), NULL, %s, %L, %L, %L, %s, %L, %L::jsonb)', pg_temp.pv_v('k1'), 'pvla/' || c || '/alt.docx', repeat('f', 64), 'pvla-docx-v1', pg_temp.pv_v('sb'), repeat('b', 64), format('[{"pvla_id": %s, "pagina": 1}]', pg_temp.pv_v('d1'))), '23514');
  -- citirea: vw vede cele 7 PV-uri ale cartii c1 (pv1, corectura, 2 din pachet, 2 importate, ciorna CURATARE_SUDURI); rs (restrans la P2) niciunul
  IF (pg_temp.pv_j('vw', format('SELECT count(*) AS n FROM public.ctc_pvla WHERE carte_id = %s', c)) ->> 'n')::int <> 7 OR (pg_temp.pv_j('rs', format('SELECT count(*) AS n FROM public.ctc_pvla WHERE carte_id = %s', c)) ->> 'n')::int <> 0 THEN
    RAISE EXCEPTION 't_import FAIL: citirea PV-urilor pe carte';
  END IF;
  RAISE NOTICE 'DRY 20270205a t_import OK';
END $t$;

-- ─── t_in_timpul (pe CLASA): accesul la proiect retras DUPA verificarea de la inceput (cat cererea asteapta / scrie). Pentru fiecare RPC S4b si ambalaj S0b:
--     functia de acces raspunde ca regula reala la primul apel (verificarea de la inceput) si „nu” dupa → EXACT 42501 + mesajul generic al RPC-ului, nimic scris
--     (nici cheia). Injectie DOAR aici, intr-un SAVEPOINT intors la final; numaratoarea intr-o secventa temporara (netranzactionala).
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
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_pvla x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_pvla_pachete x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_carte_semnatari_externi x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_pvla_sabloane x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_pvla_interpretari x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_pvla_import_randuri x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.cheie), '')) FROM public.ctc_pvla_registru_intentii x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.cheie), '')) FROM public.ctc_registru_intentii x),
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_registru_documente x))
$f$;
DO $t$
DECLARE r record; v text; v_amp text; c bigint := pg_temp.pv_v('c1'); v_pv bigint; v_ext bigint := pg_temp.pv_v('ext');
  m_s4b constant text := 'ctc: registrul PVLA cere dreptul în modulul CTC și accesul la proiectul cărții';
  m_s0b constant text := 'ctc: registrul cere dreptul de scriere în modulul CTC';
BEGIN
  -- o ciorna proaspata (fara pachet) pentru cererile care ar reusi
  v_pv := (pg_temp.pv_j('ed', format('SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza(%L::uuid, %s, NULL, NULL, %L::jsonb)', pg_temp.pv_cheie(70), c, pg_temp.pv_ciorna(5000, 5500))) ->> 'id')::bigint;
  FOR r IN SELECT * FROM (VALUES
      ('ciorna_salveaza', 'ed', m_s4b, format('SELECT public.fn_ctc_pvla_ciorna_salveaza(gen_random_uuid(), %s, %s, 1, %L::jsonb)', c, v_pv, '{"observatii": "x"}')),
      ('ciorna_abandoneaza', 'ed', m_s4b, format('SELECT public.fn_ctc_pvla_ciorna_abandoneaza(gen_random_uuid(), %s, 1, %L)', v_pv, 'x')),
      ('verifica', 'ct', m_s4b, format('SELECT public.fn_ctc_pvla_verifica(gen_random_uuid(), %s, 1)', v_pv)),
      ('tipareste', 'ed', m_s4b, format('SELECT public.fn_ctc_pvla_tipareste(gen_random_uuid(), %s)', v_pv)),
      ('pachet_creeaza', 'ed', m_s4b, format('SELECT public.fn_ctc_pvla_pachet_creeaza(gen_random_uuid(), %s, %s, DATE %L, NULL)', c, pg_temp.pv_v('u1'), '2026-05-16')),
      ('pachet_membru', 'ed', m_s4b, format('SELECT public.fn_ctc_pvla_pachet_membru(gen_random_uuid(), %s, 1, NULL)', v_pv)),
      ('pachet_tipareste', 'ed', m_s4b, format('SELECT public.fn_ctc_pvla_pachet_tipareste(gen_random_uuid(), %s)', pg_temp.pv_v('k1'))),
      ('pachet_abandoneaza', 'ed', m_s4b, format('SELECT public.fn_ctc_pvla_pachet_abandoneaza(gen_random_uuid(), %s, 1, %L)', pg_temp.pv_v('k1'), 'x')),
      ('corectura_deschide', 'ed', m_s4b, format('SELECT public.fn_ctc_pvla_corectura_deschide(gen_random_uuid(), %s, %L, %L)', pg_temp.pv_v('docnou'), 'continut', 'x')),
      ('interpretare_confirma', 'ct', m_s4b, format('SELECT public.fn_ctc_pvla_interpretare_confirma(gen_random_uuid(), %s, %L, %L::jsonb, %L, %L, %L, 2)', pg_temp.pv_v('docnou'), 'sector', '{"segmente": [{"de_la_m": 1300, "pana_la_m": 1400}]}', 'scan', 'x', 'x')),
      ('anexa_leaga', 'ed', m_s4b, format('SELECT public.fn_ctc_pvla_anexa_leaga(gen_random_uuid(), %s, %s, %L, %L)', v_pv, pg_temp.pv_v('bm'), 'rugozitate', 'x')),
      ('anexa_retrage', 'ed', m_s4b, format('SELECT public.fn_ctc_pvla_anexa_retrage(gen_random_uuid(), %s, %L)', pg_temp.pv_v('anexa'), 'x')),
      ('semnatar_extern_adauga', 'ed', m_s4b, format('SELECT public.fn_ctc_pvla_semnatar_extern_adauga(gen_random_uuid(), %s, %L, %L, %L, DATE %L, NULL, %L)', c, 'isc', 'conducta', 'ISC UNU', '2025-01-01', 'x')),
      ('semnatar_extern_retrage', 'ed', m_s4b, format('SELECT public.fn_ctc_pvla_semnatar_extern_retrage(gen_random_uuid(), %s, %L)', v_ext, 'x')),
      ('bifa_externa_asociaza', 'ct', m_s4b, format('SELECT public.fn_ctc_pvla_bifa_externa_asociaza(gen_random_uuid(), %s, %s, %L)', pg_temp.pv_v('bifa'), v_ext, 'x')),
      ('sablon_propune', 'ct', m_s4b, format('SELECT public.fn_ctc_pvla_sablon_propune(gen_random_uuid(), %s, %L, %L, true, %L)', c, 'sabloane/pvla/' || c || '/v5.docx', repeat('9', 64), 'x')),
      ('sablon_decide', 'rt', m_s4b, format('SELECT public.fn_ctc_pvla_sablon_decide(gen_random_uuid(), %s, %L, %L, NULL)', pg_temp.pv_v('sb'), 'aprobat', 'confirma_rte')),
      ('artefact_inregistreaza', 'ed', m_s4b, format('SELECT public.fn_ctc_pvla_artefact_inregistreaza(gen_random_uuid(), NULL, %s, %L, %L, %L, %s, %L, %L::jsonb)', pg_temp.pv_v('k1'), 'pvla/' || c || '/alt2.docx', repeat('7', 64), 'pvla-docx-v1', pg_temp.pv_v('sb'), repeat('a', 64), format('[{"pvla_id": %s, "pagina": 1}]', pg_temp.pv_v('d1')))),
      ('serie_pornire', 'ct', m_s4b, format('SELECT public.fn_ctc_pvla_serie_pornire(gen_random_uuid(), %s, %L, %s, 900, %L, %L)', c, 'conducta', pg_temp.pv_v('serieA'), 'cifre_A', 'x')),
      ('import_sursa', 'ed', m_s4b, format('SELECT public.fn_ctc_pvla_import_sursa(gen_random_uuid(), %s, %L, %L, %L, 1)', c, 'T3.docx', repeat('8', 64), 'la_sl')),
      ('import_rand', 'ed', m_s4b, format('SELECT public.fn_ctc_pvla_import_rand(gen_random_uuid(), %s, %L, %L::jsonb, %L::jsonb, %L::jsonb)', pg_temp.pv_v('su3'), 'p9#9', '{"faza": "x"}', '{"nr_crt": 9, "faza_cod": "CULOAR"}', '[]')),
      ('import_decide', 'ct', m_s4b, format('SELECT public.fn_ctc_pvla_import_decide(gen_random_uuid(), %s, 2, %L, %L, NULL, NULL)', pg_temp.pv_v('rc'), 'respins', 'x')),
      ('import_promoveaza', 'ct', m_s4b, format('SELECT public.fn_ctc_pvla_import_promoveaza(gen_random_uuid(), %s, 2, %s, %L)', pg_temp.pv_v('rc'), pg_temp.pv_v('serieA'), 'cifre_A')),
      ('import_reconciliaza', 'ct', m_s4b, format('SELECT public.fn_ctc_pvla_import_reconciliaza(gen_random_uuid(), %s, NULL)', pg_temp.pv_v('su3'))),
      ('S0b emite (ambalaj)', 'ed', m_s0b, format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, %L, %s, NULL, NULL, false)', c, 'p2_pvrc_unitate', pg_temp.pv_v('u1'))),
      ('S0b tipareste (ambalaj)', 'ed', m_s0b, format('SELECT public.fn_ctc_registru_tipareste(gen_random_uuid(), %s)', pg_temp.pv_v('pvrc'))),
      ('S0b versiune_noua (ambalaj)', 'ed', m_s0b, format('SELECT public.fn_ctc_registru_versiune_noua(gen_random_uuid(), %s, %L)', pg_temp.pv_v('docnou'), 'x')),
      ('S0b import_istoric (ambalaj)', 'ed', m_s0b, format('SELECT public.fn_ctc_registru_import_istoric(gen_random_uuid(), %s, %L, %s, NULL, %L, %L)', pg_temp.pv_v('serieA'), 'p2_pvrc_unitate', pg_temp.pv_v('u1'), '10A', '10A'))
    ) x(caz, cont, msg_generic, sql) LOOP
    v_amp := pg_temp.pv_amp();
    -- accesul retras dupa PRIMUL apel al functiei de acces (verificarea de la inceput trece; tot ce urmeaza o gaseste retrasa): EXACT 42501 generic, nimic scris
    PERFORM setval('pg_temp.dry_in_timpul_n', 1, false);
    PERFORM set_config('dry.limita_acces', '1', true);
    v := pg_temp.pv_mesaj(r.cont, r.sql);
    PERFORM set_config('dry.limita_acces', '', true);
    IF v IS DISTINCT FROM '42501: ' || r.msg_generic THEN
      RAISE EXCEPTION 't_in_timpul FAIL: % — acces retras dupa verificarea de la inceput a dat „%” (astepta „42501: %”)', r.caz, v, r.msg_generic;
    END IF;
    IF (SELECT last_value FROM pg_temp.dry_in_timpul_n) <= 1 THEN RAISE EXCEPTION 't_in_timpul FAIL: % — functia de acces nu a fost chemata dupa limita', r.caz; END IF;
    IF pg_temp.pv_amp() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_in_timpul FAIL: % — cererea refuzata a lasat scrieri', r.caz; END IF;
  END LOOP;
  RAISE NOTICE 'DRY 20270205a t_in_timpul OK';
END $t$;
ROLLBACK TO SAVEPOINT dry_in_timpul;
RELEASE SAVEPOINT dry_in_timpul;

DO $t$ BEGIN RAISE NOTICE 'DRY 20270205a TOTUL OK'; END $t$;
ROLLBACK;
