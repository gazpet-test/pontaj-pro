-- DRY 20270126a_ctc_wps_sudori: se ruleaza DUPA 20270126a, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_ctc_wps_sudori_local.mjs). Nimic nu ramane scris.
-- Conturi, angajati, proiecte, suduri, autorizatii si decizii SINTETICE (clona 176 are employees gol: fisele se creeaza aici, in tranzactie).
-- Conturile: ed = modulul ctc editor (nerestrans in Executie), vw = ctc viewer, ni = niciun modul, rs = ctc editor RESTRANS in Executie la P2.
-- Fiecare pas ruleaza ca rolul authenticated cu JWT-ul contului (ambele surse), verificat la fiecare pas: auth.uid(), current_user, rol fara BYPASSRLS.
-- Valorile asteptate vin din contract (docs/ctc/S9A_WPS_SUDORI.md §4-5, deciziile owner-ului din 02.12.2026), scrise de mana aici (L25).
--   t_drept       vw citeste, scrierea = 42501; ni: 42501 la citiri (nu lista goala); rs: proiectul P1 = 42501 (sudura existenta si inexistenta: acelasi
--                 refuz, fara oracol); fara JWT = 42501; scrierea directa in tabele = 42501
--   t_proceduri   WPQR + WPS pe el; aceeasi procedura vie = 23505; lista goala / zecimale in plus = 22023; WPS pe un id care nu e WPQR = 23514; retry cu
--                 aceeasi cheie = acelasi rand; alta cerere pe cheie = CT409; scan: cale straina = 22023, fisier lipsa = 23514, ok; UPDATE direct pe domeniu = 23514
--   t_poansoane   celula schemei -> coduri (/ , + spatiu; ; sau fragment invalid = NULL); suprapunere = 23505; inchiderea + alt titular dupa = ok; sfarsit
--                 inaintea inceputului = 22023; prelungirea peste alt titular = 23505; retragere; istoric
--   t_domeniu     v1; corectura fara versiune = 22023; versiune gresita = 40001; corectura = v2 + v1 inlocuita; autorizatie de alt tip = 23514
--   t_executii    inițiala + R pe aceeasi sudura; a doua creare = 40001; data viitoare = 22023; sudura anulata = 23514; sudori: autorizatia altuia = 23514,
--                 poansonul altuia = 23514, persoana dubla = 23505; retragerea executiei cu sudori = 23514; corectura CAS + istoric
--   t_propune     coduri + titularii activi la data de referinta (gasit / cod_necunoscut / fara_data); celula nedesfacuta = coduri NULL; paginare keyset
--   t_verificare  trecut / neconcordanta (expirata, proces neacoperit, grosime) / necunoscut (data lipsa, domeniu neconfirmat, fara sudori) cu motivele
--   t_semnatari   RTE inlocuit (perioada derivata), rubrica CTC, rol fara sursa; verificarea bifelor (decizia HR a titularului la citire; registrul S0b nescris)
-- FIXTURI: coloanele si constrangerile PRODUCTIEI cunoscute (employees.department NOT NULL, profiles.role explicit, app_modules, cod_intern UNIQUE, hr_decizii
--   CHECK-urile 20261018a: origine 'import' fara titlu / semnatar, numar + an; izo_suduri: sursa 'dosar' cere randul de import 20270117a). Daca pe clona apare
--   alta constrangere (preview-ul listeaza coloanele NOT NULL fara implicit), se completeaza DOAR blocul FIXTURI.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $fix$
DECLARE u uuid; m text; n text; v_p1 bigint; v_p2 bigint; v_t1 bigint; v_t2 bigint; v_x bigint; v_imp bigint; v_tip_s bigint; v_tip_n bigint; v_d1 bigint;
  v_emp bigint[] := '{}'; v_ext bigint; k integer; v_dep boolean; v_cols text;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'DRY 20270126a PRECONDITIE: se ruleaza ca postgres (acum %)', current_user; END IF;
  IF nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL OR nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'DRY 20270126a PRECONDITIE: sesiune proaspata (fara JWT setat inainte)';
  END IF;
  IF to_regprocedure('public.fn_ctc_sudori_verificare(bigint, bigint, bigint, bigint, integer)') IS NULL OR to_regclass('public.ctc_sudura_executii') IS NULL THEN
    RAISE EXCEPTION 't_drept FAIL: migrarea 20270126a nu e aplicata (RPC-urile / tabelele lipsesc)';
  END IF;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true), ('executie', NULL, 'Executie', true, true)
    ON CONFLICT (key) DO NOTHING;
  -- angajatii sintetici: a (RTE pana la inlocuire), b (RTE dupa), c (responsabil CTC in rubrica), s1 / s2 (sudori). employees.department exista pe productie
  v_dep := EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'employees' AND column_name = 'department');
  FOR k IN 1 .. 5 LOOP
    IF v_dep THEN
      EXECUTE 'INSERT INTO public.employees (name, department) VALUES ($1, $2) RETURNING id' INTO v_x USING 'ZZDRY0126A SINTETIC ' || k, 'dry-run 20270126a';
    ELSE
      INSERT INTO public.employees (name) VALUES ('ZZDRY0126A SINTETIC ' || k) RETURNING id INTO v_x;
    END IF;
    v_emp := v_emp || v_x;
  END LOOP;
  PERFORM set_config('dry.e_a', v_emp[1]::text, true); PERFORM set_config('dry.e_b', v_emp[2]::text, true); PERFORM set_config('dry.e_c', v_emp[3]::text, true);
  PERFORM set_config('dry.e_s1', v_emp[4]::text, true); PERFORM set_config('dry.e_s2', v_emp[5]::text, true);
  INSERT INTO public.hr_personal_extern (nume, firma) VALUES ('ZZDRY0126A EXTERN', 'DRY SRL') RETURNING id INTO v_ext;
  PERFORM set_config('dry.x1', v_ext::text, true);
  FOR u, m, n IN SELECT * FROM (VALUES ('f0000000-0000-4000-8000-0000000126a1'::uuid, 'ctc', 'editor'), ('f0000000-0000-4000-8000-0000000126a2'::uuid, 'ctc', 'viewer'),
                                       ('f0000000-0000-4000-8000-0000000126a3'::uuid, NULL, NULL), ('f0000000-0000-4000-8000-0000000126a4'::uuid, 'ctc', 'editor')) v LOOP
    INSERT INTO auth.users (id) VALUES (u) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.profiles (id, is_owner, role, can_access_ctc, employee_id) VALUES (u, false, 'teren', m IS NOT NULL, NULL) ON CONFLICT (id) DO NOTHING;
    IF m IS NOT NULL THEN INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES (u, m, n); END IF;
  END LOOP;
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-S9A-P1', 'DRY S9A PROIECT UNU') RETURNING id INTO v_p1;
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-S9A-P2', 'DRY S9A PROIECT DOI') RETURNING id INTO v_p2;
  PERFORM set_config('dry.p1', v_p1::text, true); PERFORM set_config('dry.p2', v_p2::text, true);
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v_p1, 'DRY-S9A-T1') RETURNING id INTO v_t1;
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v_p2, 'DRY-S9A-T2') RETURNING id INTO v_t2;
  PERFORM set_config('dry.t1', v_t1::text, true); PERFORM set_config('dry.t2', v_t2::text, true);
  -- rs: restrans in Executie la P2 (vede P2, nu P1)
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('f0000000-0000-4000-8000-0000000126a4', v_p2, 'viewer');
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p1, 'DRY S9A carte unu') RETURNING id INTO v_x; PERFORM set_config('dry.c1', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p2, 'DRY S9A carte doi') RETURNING id INTO v_x; PERFORM set_config('dry.c2', v_x::text, true);
  -- sudurile canonice (ca proprietarul: garda Izometriei lasa fixturile administrative); pe productie (20270117a) o sudura din dosar cere randul de import
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'izo_suduri' AND column_name = 'dosar_import_id') THEN
    EXECUTE 'INSERT INTO public.izo_dosar_importuri (proiect_id, tronson_id, import_id, format, fisier, foaie, fisier_sha256, payload_sha256, amprenta_plan, motiv, n_randuri, creat_de)
             VALUES ($1, $2, ''dry-s9a-1'', ''centralizator_dwg'', ''dry_s9a.xlsx'', ''DRY'', repeat(''a'', 64), repeat(''b'', 64), repeat(''c'', 64), ''dry-run 20270126a'', 4,
                     ''f0000000-0000-4000-8000-0000000126a1'') RETURNING id' INTO v_imp USING v_p1, v_t1;
    v_cols := ', sursa, dosar_import_id';
  ELSE
    v_cols := ', sursa';
  END IF;
  FOR k, m, n IN SELECT * FROM (VALUES (1, 'AB1/CD2', 'aprobata'), (2, 'AB1;X9', 'aprobata'), (3, 'AB1', 'anulata'), (4, ' ab1 + cd2 ', 'aprobata')) v LOOP
    EXECUTE format('INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, sufix, tip_sudura, stare, poanson, data_sudura%s) VALUES ($1, $2, $3, '''', ''linie'', $4, $5, NULL, ''dosar''%s) RETURNING id',
                   v_cols, CASE WHEN v_imp IS NULL THEN '' ELSE ', ' || v_imp END)
      INTO v_x USING v_p1, v_t1, k, n, m;
    PERFORM set_config('dry.w' || k, v_x::text, true);
  END LOOP;
  IF v_imp IS NOT NULL THEN
    EXECUTE 'INSERT INTO public.izo_dosar_importuri (proiect_id, tronson_id, import_id, format, fisier, foaie, fisier_sha256, payload_sha256, amprenta_plan, motiv, n_randuri, creat_de)
             VALUES ($1, $2, ''dry-s9a-2'', ''centralizator_dwg'', ''dry_s9a_2.xlsx'', ''DRY'', repeat(''d'', 64), repeat(''e'', 64), repeat(''f'', 64), ''dry-run 20270126a'', 1,
                     ''f0000000-0000-4000-8000-0000000126a1'') RETURNING id' INTO v_imp USING v_p2, v_t2;
  END IF;
  EXECUTE format('INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, sufix, tip_sudura, stare, poanson, data_sudura%s) VALUES ($1, $2, 1, '''', ''linie'', ''aprobata'', ''AB1'', NULL, ''dosar''%s) RETURNING id',
                 v_cols, CASE WHEN v_imp IS NULL THEN '' ELSE ', ' || v_imp END) INTO v_x USING v_p2, v_t2;
  PERFORM set_config('dry.w9', v_x::text, true);
  -- autorizatiile: un tip de sudor si unul de alta categorie (existente pe productie; altfel create aici)
  SELECT t.id INTO v_tip_s FROM public.hr_autorizatii_tipuri t WHERE t.categorie = 'sudura' ORDER BY t.id LIMIT 1;
  IF v_tip_s IS NULL THEN INSERT INTO public.hr_autorizatii_tipuri (cod, denumire, categorie) VALUES ('DRY_SUDOR_126A', 'DRY sudor', 'sudura') RETURNING id INTO v_tip_s; END IF;
  SELECT t.id INTO v_tip_n FROM public.hr_autorizatii_tipuri t WHERE t.categorie IS DISTINCT FROM 'sudura' ORDER BY t.id LIMIT 1;
  IF v_tip_n IS NULL THEN INSERT INTO public.hr_autorizatii_tipuri (cod, denumire, categorie) VALUES ('DRY_ALTCEVA_126A', 'DRY altceva', 'profesional') RETURNING id INTO v_tip_n; END IF;
  INSERT INTO public.hr_autorizatii (tip_id, employee_id, numar_autorizatie, emitent, data_emitere, data_expirare, fara_expirare, procedeu_sudura)
  VALUES (v_tip_s, v_emp[4], 'DRY-A1', 'DRY ISCIR', DATE '2025-01-01', DATE '2027-01-01', false, '135') RETURNING id INTO v_x; PERFORM set_config('dry.a1', v_x::text, true);
  INSERT INTO public.hr_autorizatii (tip_id, employee_id, numar_autorizatie, emitent, data_emitere, data_expirare, fara_expirare, procedeu_sudura)
  VALUES (v_tip_s, v_emp[5], 'DRY-A2', 'DRY ISCIR', DATE '2024-01-01', DATE '2025-06-01', false, '135') RETURNING id INTO v_x; PERFORM set_config('dry.a2', v_x::text, true);
  INSERT INTO public.hr_autorizatii (tip_id, extern_id, numar_autorizatie, emitent, data_emitere, data_expirare, fara_expirare, procedeu_sudura)
  VALUES (v_tip_s, v_ext, 'DRY-A3', 'DRY ISCIR', DATE '2024-01-01', NULL, true, '111') RETURNING id INTO v_x; PERFORM set_config('dry.a3', v_x::text, true);
  INSERT INTO public.hr_autorizatii (tip_id, employee_id, numar_autorizatie, emitent, data_emitere, data_expirare, fara_expirare)
  VALUES (v_tip_n, v_emp[4], 'DRY-N1', 'DRY', DATE '2024-01-01', DATE '2030-01-01', false) RETURNING id INTO v_x; PERFORM set_config('dry.an', v_x::text, true);
  -- deciziile HR pe P1 (importate, ca proprietarul): a = RTE de la 2026-01-01, INLOCUITA de b de la 2026-06-01 (perioada lui a se inchide la 2026-05-31)
  -- clona cu nomenclatoare goale (identitati sintetice): tipurile de decizie folosite, cu valorile de pe productie (ROLLBACK la final)
  INSERT INTO public.hr_decizii_tipuri (cod, denumire, eticheta_functie, nivel, autorizatie_ceruta, rol_cod, unic_activ, camp_efect)
  VALUES ('RTE', 'DRY RTE', 'RTE', 'proiect', 'obligatorie', 'rte', true, 'rte_employee_id'),
         ('RTS', 'DRY RTS', 'Responsabil Tehnic cu Sudura', 'proiect', 'obligatorie', NULL, true, 'rts_employee_id'),
         ('CTC_QC', 'DRY CTC', 'Responsabil CTC', 'proiect', 'nu', 'responsabil_cq', true, NULL)
  ON CONFLICT (cod) DO NOTHING;
  INSERT INTO public.hr_decizii (origine, tip_cod, eticheta_functie, nivel, employee_id, proiect_id, an, numar, data_efect, stare, creat_de)
  VALUES ('import', 'RTE', 'RTE', 'proiect', v_emp[1], v_p1, 2099, 99261, DATE '2026-01-01', 'inlocuita', 'f0000000-0000-4000-8000-0000000126a1') RETURNING id INTO v_d1;
  PERFORM set_config('dry.d1', v_d1::text, true);
  INSERT INTO public.hr_decizii (origine, tip_cod, eticheta_functie, nivel, employee_id, proiect_id, an, numar, data_efect, stare, inlocuieste_id, creat_de)
  VALUES ('import', 'RTE', 'RTE', 'proiect', v_emp[2], v_p1, 2099, 99262, DATE '2026-06-01', 'emisa', v_d1, 'f0000000-0000-4000-8000-0000000126a1') RETURNING id INTO v_x;
  PERFORM set_config('dry.d2', v_x::text, true);
  -- RTS fara data efectului (import vechi): perioada nesigura
  INSERT INTO public.hr_decizii (origine, tip_cod, eticheta_functie, nivel, employee_id, proiect_id, an, numar, data_efect, stare, creat_de)
  VALUES ('import', 'RTS', 'RTS', 'proiect', v_emp[1], v_p1, 2099, 99263, NULL, 'emisa', 'f0000000-0000-4000-8000-0000000126a1');
  -- o decizie CTC_QC pe P1 pentru a: NU conteaza pentru rolul ctc (decizia 6: rolul ctc = rubrica, fara decizie HR)
  INSERT INTO public.hr_decizii (origine, tip_cod, eticheta_functie, nivel, employee_id, proiect_id, an, numar, data_efect, stare, creat_de)
  VALUES ('import', 'CTC_QC', 'Responsabil CTC', 'proiect', v_emp[1], v_p1, 2099, 99264, DATE '2026-01-01', 'emisa', 'f0000000-0000-4000-8000-0000000126a1');
  -- rubrica CTC: c de la 2025-01-01 (pe productie rubrica are si responsabilii reali: verificarile cer apartenenta, nu numarul)
  INSERT INTO public.ctc_responsabili (employee_id, de_la, motiv, creat_de) VALUES (v_emp[3], DATE '2025-01-01', 'dry-run 20270126a', 'f0000000-0000-4000-8000-0000000126a1');
  -- fisierul scanului unei proceduri (bucket-ul ctc-documente) se pune in t_proceduri, cand id-ul procedurii e cunoscut
  RAISE NOTICE 'DRY 20270126a fixturi ok: P1 %, P2 %', v_p1, v_p2;
END $fix$;

CREATE FUNCTION pg_temp.sw_v(k text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT current_setting('dry.' || k)::bigint $f$;
CREATE FUNCTION pg_temp.sw_u(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE k WHEN 'ed' THEN 'f0000000-0000-4000-8000-0000000126a1' WHEN 'vw' THEN 'f0000000-0000-4000-8000-0000000126a2'
                WHEN 'rs' THEN 'f0000000-0000-4000-8000-0000000126a4' ELSE 'f0000000-0000-4000-8000-0000000126a3' END::uuid $f$;
CREATE FUNCTION pg_temp.sw_ca(k text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pg_temp.sw_u(k)::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.sw_u(k)::text, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF current_user <> 'authenticated' OR auth.uid() IS DISTINCT FROM pg_temp.sw_u(k) OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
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
-- asteapta un cod SQLSTATE la un apel facut ca contul k (NULL = ca postgres, cu JWT-ul pus de apelant); true daca a venit exact acel cod
CREATE FUNCTION pg_temp.sw_refuza(k text, sql text, cod text) RETURNS boolean LANGUAGE plpgsql AS $f$
DECLARE v_cod text;
BEGIN
  BEGIN
    IF k IS NOT NULL THEN PERFORM pg_temp.sw_ca(k); END IF;
    EXECUTE sql;
    IF k IS NOT NULL THEN PERFORM pg_temp.sw_postgres(); END IF;
    RETURN false;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_cod = RETURNED_SQLSTATE;
    IF k IS NOT NULL THEN PERFORM pg_temp.sw_postgres(); END IF;
    IF v_cod <> cod THEN RAISE EXCEPTION 'sw_refuza: % a dat % (astepta %) la: %', coalesce(k, 'postgres'), v_cod, cod, left(sql, 160); END IF;
    RETURN true;
  END;
END $f$;
-- mesajul unui refuz (pentru „acelasi refuz, fara oracol”)
CREATE FUNCTION pg_temp.sw_mesaj(k text, sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v_cod text; v_msg text;
BEGIN
  BEGIN
    PERFORM pg_temp.sw_ca(k);
    EXECUTE sql;
    PERFORM pg_temp.sw_postgres();
    RETURN 'ok';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_cod = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    PERFORM pg_temp.sw_postgres();
    RETURN v_cod || ': ' || v_msg;
  END;
END $f$;
GRANT EXECUTE ON FUNCTION pg_temp.sw_v(text), pg_temp.sw_u(text), pg_temp.sw_ca(text), pg_temp.sw_postgres() TO authenticated;
-- setarile Transgaz (S0-1 / S0-2) pentru configuratia cartii (registrul S0b numeroteaza PVLA)
CREATE FUNCTION pg_temp.sw_setari() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT jsonb_build_object(
    'plansa_pvla', 'plansa_unitatii', 'forma_tabel_sudura', 'grupat_pe_echipe', 'locul_probelor', 'intercalate', 'cuplari_dupa_proba_finala', 'da',
    'inchidere_dupa_proba_finala', 'da', 'locul_etalonarilor', 'langa_proba', 'isc_pe_fd', 'dupa_program_avizat', 'informare_autoritati', 'ceruta',
    'pachet_proba', 'cerut', 'pachet_lansare', 'cerut',
    'numerotare', jsonb_build_object('pvrc', 'serie_comuna_proiect_volum', 'pvla', 'serie_comuna_proiect_volum', 'pv_proba', 'serie_comuna_proiect_volum',
                                     'fd_proba', 'registrul_constructorului', 'pvv', 'fara_numar', 'tabel_sudura', 'numerotare_proprie',
                                     'buletin_vt', 'numerotare_proprie', 'decizie', 'dezactivat'),
    'volume', jsonb_build_array('conducta'))
$f$;

-- ── t_drept ──
DO $t$
DECLARE v_m1 text; v_m2 text;
BEGIN
  PERFORM pg_temp.sw_ca('vw');
  IF (SELECT count(*) FROM public.ctc_proceduri_sudare) <> 0 OR public.fn_ctc_sudare_optiuni() -> 'roluri_hr' IS NULL THEN RAISE EXCEPTION 't_drept FAIL: viewer-ul nu citeste'; END IF;
  PERFORM 1 FROM public.fn_ctc_sudori_propune(pg_temp.sw_v('c1'), NULL, NULL, 10);
  PERFORM pg_temp.sw_postgres();
  IF NOT pg_temp.sw_refuza('vw', format('SELECT public.fn_ctc_poanson_adauga(%L::uuid, ''VW1'', %s, NULL, DATE ''2025-01-01'', NULL)', 'a0000000-0000-4000-8000-000000000001', pg_temp.sw_v('e_s1')), '42501')
     OR NOT pg_temp.sw_refuza('ni', format('SELECT * FROM public.fn_ctc_sudori_propune(%s, NULL, NULL, 10)', pg_temp.sw_v('c1')), '42501')
     OR NOT pg_temp.sw_refuza('ni', 'SELECT * FROM public.fn_ctc_sudori_persoane()', '42501')
     OR NOT pg_temp.sw_refuza('ni', format('SELECT * FROM public.fn_ctc_semnatari_perioade(%s)', pg_temp.sw_v('c1')), '42501')
     OR NOT pg_temp.sw_refuza('rs', format('SELECT * FROM public.fn_ctc_sudori_verificare(%s, NULL, NULL, NULL, 10)', pg_temp.sw_v('c1')), '42501')
     OR NOT pg_temp.sw_refuza('rs', format('SELECT * FROM public.fn_ctc_sudori_propune(%s, NULL, NULL, 10)', pg_temp.sw_v('c1')), '42501')
     OR NOT pg_temp.sw_refuza('rs', format('SELECT * FROM public.fn_ctc_semnatari_perioade(%s)', pg_temp.sw_v('c1')), '42501')
     OR NOT pg_temp.sw_refuza('rs', format('SELECT * FROM public.fn_ctc_semnatari_verifica(%s)', pg_temp.sw_v('c1')), '42501')
     OR NOT pg_temp.sw_refuza('rs', format('SELECT * FROM public.fn_ctc_titulari(%s, ''rte'', DATE ''2026-03-01'')', pg_temp.sw_v('p1')), '42501')
     OR NOT pg_temp.sw_refuza('ed', 'INSERT INTO public.ctc_poansoane (cod, employee_id, de_la, creat_de, actualizat_de) VALUES (''DIR'', 1, current_date, gen_random_uuid(), gen_random_uuid())', '42501')
     OR NOT pg_temp.sw_refuza('ed', 'UPDATE public.ctc_proceduri_sudare SET numar = ''x''', '42501') THEN
    RAISE EXCEPTION 't_drept FAIL: refuzurile';
  END IF;
  -- rs vede P2 (citirile reusesc), dar o sudura din P1 si una inexistenta dau ACELASI refuz (fara oracol)
  PERFORM pg_temp.sw_ca('rs');
  PERFORM 1 FROM public.fn_ctc_sudori_propune(pg_temp.sw_v('c2'), NULL, NULL, 10);
  PERFORM pg_temp.sw_postgres();
  v_m1 := pg_temp.sw_mesaj('rs', format('SELECT public.fn_ctc_executie_salveaza(gen_random_uuid(), %s, 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)', pg_temp.sw_v('w1')));
  v_m2 := pg_temp.sw_mesaj('rs', 'SELECT public.fn_ctc_executie_salveaza(gen_random_uuid(), 999999999, 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)');
  IF v_m1 NOT LIKE '42501:%' OR v_m1 IS DISTINCT FROM v_m2 THEN RAISE EXCEPTION 't_drept FAIL: oracol / refuz rs (% | %)', v_m1, v_m2; END IF;
  -- fara JWT (rolul authenticated fara sub) = 42501
  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM * FROM public.fn_ctc_sudori_persoane();
    RAISE EXCEPTION 't_drept FAIL: fara JWT a trecut';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM pg_temp.sw_postgres();
  IF has_function_privilege('anon', 'public.fn_ctc_sudori_persoane()', 'EXECUTE') OR has_function_privilege('anon', 'public.fn_ctc_executie_salveaza(uuid, bigint, integer, date, bigint, text[], numeric, numeric, text, bigint, integer, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 't_drept FAIL: anon are EXECUTE';
  END IF;
  RAISE NOTICE 'DRY 20270126a t_drept OK';
END $t$;

-- ── t_proceduri ──
DO $t$
DECLARE q public.ctc_proceduri_sudare%ROWTYPE; w public.ctc_proceduri_sudare%ROWTYPE; r public.ctc_proceduri_sudare%ROWTYPE; v_k uuid := 'a0000000-0000-4000-8000-000000000011';
BEGIN
  PERFORM pg_temp.sw_ca('ed');
  q := public.fn_ctc_procedura_adauga(gen_random_uuid(), 'wpqr', ' DRY-WPQR-1 ', '0', DATE '2024-05-01', NULL, true, ARRAY['136', '135', '135'], ARRAY['1.2'],
         5.00, 20.00, 150.0, 1000.0, ARRAY['H-L045'], ARRAY['BW'], NULL, NULL);
  IF q.numar <> 'DRY-WPQR-1' OR q.procedee <> ARRAY['135', '136'] OR q.stare <> 'activa' OR q.creat_de <> pg_temp.sw_u('ed') THEN RAISE EXCEPTION 't_proceduri FAIL: WPQR %', to_jsonb(q); END IF;
  w := public.fn_ctc_procedura_adauga(v_k, 'wps', 'DRY-WPS-1', 'A', DATE '2025-01-01', NULL, true, ARRAY['135', '136'], ARRAY['1.2'], 6.30, 12.50, 219.1, 711.0,
         ARRAY['H-L045', 'J-L045'], ARRAY['BW'], ARRAY[q.id], 'dry');
  r := public.fn_ctc_procedura_adauga(v_k, 'wps', 'DRY-WPS-1', 'A', DATE '2025-01-01', NULL, true, ARRAY['135', '136'], ARRAY['1.2'], 6.30, 12.50, 219.1, 711.0,
         ARRAY['H-L045', 'J-L045'], ARRAY['BW'], ARRAY[q.id], 'dry');
  IF r.id <> w.id OR (SELECT count(*) FROM public.ctc_proceduri_sudare WHERE numar = 'DRY-WPS-1') <> 1
     OR NOT EXISTS (SELECT 1 FROM public.ctc_wps_wpqr WHERE wps_id = w.id AND wpqr_id = q.id) THEN
    RAISE EXCEPTION 't_proceduri FAIL: WPS / retry (% %)', w.id, r.id;
  END IF;
  PERFORM pg_temp.sw_postgres();
  PERFORM set_config('dry.wps', w.id::text, true); PERFORM set_config('dry.wpqr', q.id::text, true);
  IF NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_procedura_adauga(%L::uuid, ''wps'', ''DRY-WPS-1'', ''A'', NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)', v_k), 'CT409')
     OR NOT pg_temp.sw_refuza('ed', 'SELECT public.fn_ctc_procedura_adauga(gen_random_uuid(), ''wps'', ''dry-wps-1'', ''A'', NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)', '23505')
     OR NOT pg_temp.sw_refuza('ed', 'SELECT public.fn_ctc_procedura_adauga(gen_random_uuid(), ''wps'', ''DRY-X'', '''', NULL, NULL, false, ARRAY[]::text[], NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)', '22023')
     OR NOT pg_temp.sw_refuza('ed', 'SELECT public.fn_ctc_procedura_adauga(gen_random_uuid(), ''wps'', ''DRY-X'', '''', NULL, NULL, false, NULL, NULL, 6.305, NULL, NULL, NULL, NULL, NULL, NULL, NULL)', '22023')
     OR NOT pg_temp.sw_refuza('ed', 'SELECT public.fn_ctc_procedura_adauga(gen_random_uuid(), ''wps'', ''DRY-X'', '''', NULL, NULL, false, ARRAY[''999''], NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)', '23514')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_procedura_adauga(gen_random_uuid(), ''wps'', ''DRY-X'', '''', NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ARRAY[%s], NULL)', w.id), '23514')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_procedura_adauga(gen_random_uuid(), ''wpqr'', ''DRY-X'', '''', NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ARRAY[%s], NULL)', q.id), '22023')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_procedura_adauga(gen_random_uuid(), ''wps'', ''DRY-X'', '''', DATE ''2025-01-01'', DATE ''2024-01-01'', false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)'), '23514')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_procedura_scan(gen_random_uuid(), %s, ''proceduri/%s/x.pdf'', NULL)', w.id, q.id), '22023')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_procedura_scan(gen_random_uuid(), %s, ''proceduri/%s/lipsa.pdf'', NULL)', w.id, w.id), '23514') THEN
    RAISE EXCEPTION 't_proceduri FAIL: refuzurile';
  END IF;
  INSERT INTO storage.objects (bucket_id, name) VALUES ('ctc-documente', 'proceduri/' || w.id || '/dry_wps.pdf'), ('ctc-documente', 'proceduri/' || w.id || '/dry_wps_2.pdf');
  PERFORM pg_temp.sw_ca('ed');
  r := public.fn_ctc_procedura_scan(gen_random_uuid(), w.id, 'proceduri/' || w.id || '/dry_wps.pdf', NULL);
  PERFORM pg_temp.sw_postgres();
  IF r.fisier_path IS DISTINCT FROM 'proceduri/' || w.id || '/dry_wps.pdf' THEN RAISE EXCEPTION 't_proceduri FAIL: scan %', r.fisier_path; END IF;
  -- CAS pe calea citită (review r2): o a doua cerere bazată pe starea veche (fără scan) = 40001, scanul pus rămâne; cu calea citită corect = înlocuire
  IF NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_procedura_scan(gen_random_uuid(), %s, ''proceduri/%s/dry_wps_2.pdf'', NULL)', w.id, w.id), '40001')
     OR (SELECT x.fisier_path FROM public.ctc_proceduri_sudare x WHERE x.id = w.id) IS DISTINCT FROM 'proceduri/' || w.id || '/dry_wps.pdf' THEN
    RAISE EXCEPTION 't_proceduri FAIL: scanul fara CAS';
  END IF;
  PERFORM pg_temp.sw_ca('ed');
  r := public.fn_ctc_procedura_scan(gen_random_uuid(), w.id, 'proceduri/' || w.id || '/dry_wps_2.pdf', 'proceduri/' || w.id || '/dry_wps.pdf');
  PERFORM pg_temp.sw_postgres();
  IF r.fisier_path IS DISTINCT FROM 'proceduri/' || w.id || '/dry_wps_2.pdf'
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_procedura_scan(gen_random_uuid(), %s, ''proceduri/%s/dry_wps.pdf'', ''proceduri/%s/dry_wps.pdf'')', w.id, w.id, w.id), '40001') THEN
    RAISE EXCEPTION 't_proceduri FAIL: inlocuirea scanului cu CAS (%)', r.fisier_path;
  END IF;
  -- garda: domeniul unei proceduri e inghetat si pe calea directa (ca proprietarul, cu JWT)
  PERFORM set_config('request.jwt.claim.sub', pg_temp.sw_u('ed')::text, true);
  IF NOT pg_temp.sw_refuza(NULL, format('UPDATE public.ctc_proceduri_sudare SET grosime_max_mm = 30 WHERE id = %s', w.id), '23514')
     OR NOT pg_temp.sw_refuza(NULL, format('DELETE FROM public.ctc_proceduri_sudare WHERE id = %s', w.id), '23514') THEN
    RAISE EXCEPTION 't_proceduri FAIL: garda';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  -- o procedura retrasa: WPQR-ul de proba (WPS-ul ramane cu legatura)
  PERFORM pg_temp.sw_ca('ed');
  r := public.fn_ctc_procedura_adauga(gen_random_uuid(), 'wpqr', 'DRY-WPQR-2', '', NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
  r := public.fn_ctc_procedura_retrage(gen_random_uuid(), r.id, 'gresit introdus');
  PERFORM pg_temp.sw_postgres();
  IF r.stare <> 'retrasa' OR r.retrasa_de <> pg_temp.sw_u('ed') OR NOT EXISTS (SELECT 1 FROM public.ctc_sudare_istoric WHERE tabel = 'ctc_proceduri_sudare' AND rand_id = r.id AND operatie = 'retragere') THEN
    RAISE EXCEPTION 't_proceduri FAIL: retragere %', to_jsonb(r);
  END IF;
  IF NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_procedura_adauga(gen_random_uuid(), ''wps'', ''DRY-Y'', '''', NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ARRAY[%s], NULL)', r.id), '23514') THEN
    RAISE EXCEPTION 't_proceduri FAIL: WPS pe WPQR retras';
  END IF;
  PERFORM set_config('dry.wpqr_retras', r.id::text, true);
  RAISE NOTICE 'DRY 20270126a t_proceduri OK';
END $t$;

-- ── t_poansoane ──
DO $t$
DECLARE p public.ctc_poansoane%ROWTYPE;
BEGIN
  IF public.fn_ctc_poansoane_parseaza('AB1/CD2') IS DISTINCT FROM ARRAY['AB1', 'CD2'] OR public.fn_ctc_poansoane_parseaza(' ab1 + cd2 ') IS DISTINCT FROM ARRAY['AB1', 'CD2']
     OR public.fn_ctc_poansoane_parseaza('CD2, AB1 AB1') IS DISTINCT FROM ARRAY['AB1', 'CD2'] OR public.fn_ctc_poansoane_parseaza('/AB1/') IS DISTINCT FROM ARRAY['AB1']
     OR public.fn_ctc_poansoane_parseaza('AB1;X9') IS NOT NULL OR public.fn_ctc_poansoane_parseaza('AB1/') IS DISTINCT FROM ARRAY['AB1']
     OR public.fn_ctc_poansoane_parseaza('AB1 / ?') IS NOT NULL OR public.fn_ctc_poansoane_parseaza('') IS NOT NULL OR public.fn_ctc_poansoane_parseaza(NULL) IS NOT NULL
     OR public.fn_ctc_poansoane_parseaza(' / ') IS NOT NULL OR public.fn_ctc_poansoane_parseaza('P-1.2') IS DISTINCT FROM ARRAY['P-1.2']
     OR public.fn_ctc_poansoane_parseaza(repeat('A', 21)) IS NOT NULL THEN
    RAISE EXCEPTION 't_poansoane FAIL: desfacerea celulei';
  END IF;
  PERFORM pg_temp.sw_ca('ed');
  p := public.fn_ctc_poanson_adauga(gen_random_uuid(), ' ab1 ', pg_temp.sw_v('e_s1')::integer, NULL, DATE '2025-01-01', NULL);
  IF p.cod <> 'AB1' THEN RAISE EXCEPTION 't_poansoane FAIL: codul normalizat %', p.cod; END IF;
  PERFORM set_config('dry.pAB1', p.id::text, true);
  p := public.fn_ctc_poanson_adauga(gen_random_uuid(), 'CD2', pg_temp.sw_v('e_s2')::integer, NULL, DATE '2025-01-01', NULL);
  PERFORM set_config('dry.pCD2a', p.id::text, true);
  PERFORM pg_temp.sw_postgres();
  IF NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_poanson_adauga(gen_random_uuid(), ''CD2'', NULL, %s, DATE ''2026-01-01'', NULL)', pg_temp.sw_v('x1')), '23505')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_poanson_adauga(gen_random_uuid(), ''C D'', %s, NULL, DATE ''2026-01-01'', NULL)', pg_temp.sw_v('e_s2')), '22023')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_poanson_adauga(gen_random_uuid(), ''ZZ'', %s, %s, DATE ''2026-01-01'', NULL)', pg_temp.sw_v('e_s2'), pg_temp.sw_v('x1')), '22023')
     OR NOT pg_temp.sw_refuza('ed', 'SELECT public.fn_ctc_poanson_adauga(gen_random_uuid(), ''ZZ'', 999999999, NULL, DATE ''2026-01-01'', NULL)', '23514')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_poanson_inchide(gen_random_uuid(), %s, DATE ''2024-12-31'', NULL)', pg_temp.sw_v('pCD2a')), '22023') THEN
    RAISE EXCEPTION 't_poansoane FAIL: refuzurile';
  END IF;
  -- s2 preda codul la 2025-12-31; extern-ul il primeste de la 2026-01-01; prelungirea lui s2 peste extern = 23505
  PERFORM pg_temp.sw_ca('ed');
  p := public.fn_ctc_poanson_inchide(gen_random_uuid(), pg_temp.sw_v('pCD2a'), DATE '2025-12-31', NULL);
  p := public.fn_ctc_poanson_adauga(gen_random_uuid(), 'CD2', NULL, pg_temp.sw_v('x1'), DATE '2026-01-01', NULL);
  PERFORM set_config('dry.pCD2b', p.id::text, true);
  PERFORM pg_temp.sw_postgres();
  -- CAS pe sfârșitul citit (review r2): o a doua închidere bazată pe starea veche (deschis) = 40001, sfârșitul rămâne 2025-12-31; cu sfârșitul citit corect,
  -- o prelungire peste alt titular = 23505 (garda)
  IF NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_poanson_inchide(gen_random_uuid(), %s, DATE ''2025-06-30'', NULL)', pg_temp.sw_v('pCD2a')), '40001')
     OR (SELECT x.pana_la FROM public.ctc_poansoane x WHERE x.id = pg_temp.sw_v('pCD2a')) IS DISTINCT FROM DATE '2025-12-31' THEN
    RAISE EXCEPTION 't_poansoane FAIL: inchiderea fara CAS';
  END IF;
  IF NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_poanson_inchide(gen_random_uuid(), %s, DATE ''2026-02-01'', DATE ''2025-12-31'')', pg_temp.sw_v('pCD2a')), '23505') THEN
    RAISE EXCEPTION 't_poansoane FAIL: prelungirea peste alt titular';
  END IF;
  IF (SELECT pana_la FROM public.ctc_poansoane WHERE id = pg_temp.sw_v('pCD2a')) IS DISTINCT FROM DATE '2025-12-31'
     OR NOT EXISTS (SELECT 1 FROM public.ctc_sudare_istoric WHERE tabel = 'ctc_poansoane' AND rand_id = pg_temp.sw_v('pCD2a') AND operatie = 'modificare'
                     AND inainte ->> 'pana_la' IS NULL AND dupa ->> 'pana_la' = '2025-12-31' AND de = pg_temp.sw_u('ed')) THEN
    RAISE EXCEPTION 't_poansoane FAIL: inchiderea / istoricul';
  END IF;
  -- un rand gresit se retrage; codul retras nu mai blocheaza
  PERFORM pg_temp.sw_ca('ed');
  p := public.fn_ctc_poanson_adauga(gen_random_uuid(), 'EF3', pg_temp.sw_v('e_s2')::integer, NULL, DATE '2025-01-01', NULL);
  p := public.fn_ctc_poanson_retrage(gen_random_uuid(), p.id, 'titular gresit');
  p := public.fn_ctc_poanson_adauga(gen_random_uuid(), 'EF3', pg_temp.sw_v('e_s1')::integer, NULL, DATE '2025-01-01', NULL);
  PERFORM pg_temp.sw_postgres();
  IF NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_poanson_retrage(gen_random_uuid(), %s, ''a doua oara'')',
       (SELECT id FROM public.ctc_poansoane WHERE cod = 'EF3' AND stare = 'retrasa')), '23514') THEN
    RAISE EXCEPTION 't_poansoane FAIL: retragerea a doua oara';
  END IF;
  RAISE NOTICE 'DRY 20270126a t_poansoane OK';
END $t$;

-- ── t_domeniu ──
DO $t$
DECLARE d public.ctc_autorizatii_domeniu%ROWTYPE;
BEGIN
  PERFORM pg_temp.sw_ca('ed');
  d := public.fn_ctc_domeniu_confirma(gen_random_uuid(), pg_temp.sw_v('a1'), ARRAY['111', '135', '136'], 3.00, 30.00, 100.0, 1000.0, NULL, NULL, 'de pe scan');
  IF d.versiune <> 1 OR d.stare <> 'activa' OR d.motiv IS NOT NULL THEN RAISE EXCEPTION 't_domeniu FAIL: v1 %', to_jsonb(d); END IF;
  PERFORM pg_temp.sw_postgres();
  IF NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_domeniu_confirma(gen_random_uuid(), %s, ARRAY[''135''], 3, 30, 100, 1000, NULL, NULL, NULL)', pg_temp.sw_v('a1')), '40001')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_domeniu_confirma(gen_random_uuid(), %s, ARRAY[''135''], 3, 30, 100, 1000, 1, NULL, NULL)', pg_temp.sw_v('a1')), '22023')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_domeniu_confirma(gen_random_uuid(), %s, ARRAY[''135''], 3, 30, 100, 1000, 7, ''corectura'', NULL)', pg_temp.sw_v('a1')), '40001')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_domeniu_confirma(gen_random_uuid(), %s, ARRAY[''135''], 3, 30, 100, 1000, NULL, NULL, NULL)', pg_temp.sw_v('an')), '23514')
     OR NOT pg_temp.sw_refuza('ed', 'SELECT public.fn_ctc_domeniu_confirma(gen_random_uuid(), 999999999, ARRAY[''135''], 3, 30, 100, 1000, NULL, NULL, NULL)', '23514')
     OR NOT pg_temp.sw_refuza('vw', format('SELECT public.fn_ctc_domeniu_confirma(gen_random_uuid(), %s, ARRAY[''135''], 3, 30, 100, 1000, NULL, NULL, NULL)', pg_temp.sw_v('a3')), '42501') THEN
    RAISE EXCEPTION 't_domeniu FAIL: refuzurile';
  END IF;
  PERFORM pg_temp.sw_ca('ed');
  d := public.fn_ctc_domeniu_confirma(gen_random_uuid(), pg_temp.sw_v('a1'), ARRAY['111', '135', '136'], 3.00, 30.00, 100.0, 1000.0, 1, 'diametrul minim recitit', NULL);
  PERFORM pg_temp.sw_postgres();
  IF d.versiune <> 2 OR (SELECT stare FROM public.ctc_autorizatii_domeniu WHERE autorizatie_id = pg_temp.sw_v('a1') AND versiune = 1) <> 'inlocuita'
     OR (SELECT count(*) FROM public.ctc_autorizatii_domeniu WHERE autorizatie_id = pg_temp.sw_v('a1') AND stare = 'activa') <> 1 THEN
    RAISE EXCEPTION 't_domeniu FAIL: corectura %', to_jsonb(d);
  END IF;
  RAISE NOTICE 'DRY 20270126a t_domeniu OK';
END $t$;

-- ── t_propune (inaintea executiilor: data de referinta = data din Izometrie, NULL in dosar -> fara_data) ──
DO $t$
DECLARE r record; n integer := 0; v_ult bigint;
BEGIN
  PERFORM pg_temp.sw_ca('ed');
  SELECT * INTO r FROM public.fn_ctc_sudori_propune(pg_temp.sw_v('c1'), NULL, NULL, 50) WHERE sudura_id = pg_temp.sw_v('w1');
  IF r.coduri IS DISTINCT FROM ARRAY['AB1', 'CD2'] OR r.data_referinta IS NOT NULL OR r.executie_id IS NOT NULL
     OR (SELECT string_agg(e ->> 'cod' || ':' || (e ->> 'stare') || ':' || jsonb_array_length(e -> 'titulari'), ',' ORDER BY e ->> 'cod') FROM jsonb_array_elements(r.propuneri) e)
        IS DISTINCT FROM 'AB1:fara_data:1,CD2:fara_data:2' THEN
    RAISE EXCEPTION 't_propune FAIL: fara data %', to_jsonb(r);
  END IF;
  SELECT * INTO r FROM public.fn_ctc_sudori_propune(pg_temp.sw_v('c1'), NULL, NULL, 50) WHERE sudura_id = pg_temp.sw_v('w2');
  IF r.coduri IS NOT NULL OR r.poanson_brut <> 'AB1;X9' OR r.propuneri <> '[]'::jsonb THEN RAISE EXCEPTION 't_propune FAIL: celula nedesfacuta %', to_jsonb(r); END IF;
  -- paginare keyset: 2 + 2 = cele 4 suduri ale P1, fara dubluri; pagina dupa ultima = goala
  FOR r IN SELECT * FROM public.fn_ctc_sudori_propune(pg_temp.sw_v('c1'), pg_temp.sw_v('t1'), NULL, 2) LOOP n := n + 1; v_ult := r.sudura_id; END LOOP;
  FOR r IN SELECT * FROM public.fn_ctc_sudori_propune(pg_temp.sw_v('c1'), pg_temp.sw_v('t1'), v_ult, 2) LOOP n := n + 1; v_ult := r.sudura_id; END LOOP;
  IF n <> 4 OR EXISTS (SELECT 1 FROM public.fn_ctc_sudori_propune(pg_temp.sw_v('c1'), NULL, v_ult, 2)) THEN RAISE EXCEPTION 't_propune FAIL: paginarea (% randuri)', n; END IF;
  PERFORM pg_temp.sw_postgres();
  IF NOT pg_temp.sw_refuza('ed', format('SELECT * FROM public.fn_ctc_sudori_propune(%s, NULL, NULL, 501)', pg_temp.sw_v('c1')), '22023') THEN
    RAISE EXCEPTION 't_propune FAIL: pagina prea mare';
  END IF;
  RAISE NOTICE 'DRY 20270126a t_propune_fara_data OK';
END $t$;

-- ── t_executii ──
DO $t$
DECLARE e public.ctc_sudura_executii%ROWTYPE; z public.ctc_sudura_sudori%ROWTYPE; v_k uuid := 'a0000000-0000-4000-8000-000000000021';
BEGIN
  PERFORM pg_temp.sw_ca('ed');
  e := public.fn_ctc_executie_salveaza(v_k, pg_temp.sw_v('w1'), 0, DATE '2026-03-10', pg_temp.sw_v('wps'), NULL, NULL, NULL, NULL, NULL, NULL, NULL);
  IF e.proiect_id <> pg_temp.sw_v('p1') OR e.tronson_id <> pg_temp.sw_v('t1') OR e.versiune <> 1 OR e.remediere <> 0 THEN RAISE EXCEPTION 't_executii FAIL: initiala %', to_jsonb(e); END IF;
  PERFORM set_config('dry.x0', e.id::text, true);
  IF (public.fn_ctc_executie_salveaza(v_k, pg_temp.sw_v('w1'), 0, DATE '2026-03-10', pg_temp.sw_v('wps'), NULL, NULL, NULL, NULL, NULL, NULL, NULL)).id <> e.id THEN
    RAISE EXCEPTION 't_executii FAIL: retry';
  END IF;
  e := public.fn_ctc_executie_salveaza(gen_random_uuid(), pg_temp.sw_v('w1'), 1, NULL, pg_temp.sw_v('wps'), NULL, NULL, NULL, NULL, NULL, NULL, NULL);
  PERFORM set_config('dry.x1r', e.id::text, true);
  e := public.fn_ctc_executie_salveaza(gen_random_uuid(), pg_temp.sw_v('w4'), 0, DATE '2026-03-11', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
  PERFORM set_config('dry.x4', e.id::text, true);
  PERFORM pg_temp.sw_postgres();
  IF NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_executie_salveaza(gen_random_uuid(), %s, 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)', pg_temp.sw_v('w1')), '40001')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_executie_salveaza(gen_random_uuid(), %s, 0, current_date + 2, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)', pg_temp.sw_v('w2')), '22023')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_executie_salveaza(gen_random_uuid(), %s, 10, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)', pg_temp.sw_v('w2')), '22023')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_executie_salveaza(gen_random_uuid(), %s, 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)', pg_temp.sw_v('w3')), '23514')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_executie_salveaza(gen_random_uuid(), %s, 0, NULL, %s, NULL, NULL, NULL, NULL, NULL, NULL, NULL)', pg_temp.sw_v('w2'), pg_temp.sw_v('wpqr_retras')), '23514')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_executie_salveaza(gen_random_uuid(), %s, 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 1, NULL)', pg_temp.sw_v('w1')), '22023')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_executie_salveaza(gen_random_uuid(), %s, 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 5, ''x'')', pg_temp.sw_v('w1')), '22023')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_executie_salveaza(gen_random_uuid(), %s, 0, NULL, NULL, NULL, NULL, NULL, NULL, %s, NULL, ''x'')', pg_temp.sw_v('w1'), pg_temp.sw_v('x0')), '22023')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_executie_salveaza(gen_random_uuid(), %s, 0, NULL, NULL, NULL, NULL, NULL, NULL, %s, 5, ''x'')', pg_temp.sw_v('w1'), pg_temp.sw_v('x0')), '40001')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_executie_salveaza(gen_random_uuid(), %s, 0, NULL, NULL, NULL, NULL, NULL, NULL, %s, 1, ''x'')', pg_temp.sw_v('w1'), pg_temp.sw_v('x1r')), '40001') THEN
    RAISE EXCEPTION 't_executii FAIL: refuzurile';
  END IF;
  -- retragere → recreare pe aceeași (sudură, remediere) → corectura întârziată a execuției VECHI (aceeași versiune 1) = 40001, cea nouă neatinsă (r1 P1)
  PERFORM pg_temp.sw_ca('ed');
  e := public.fn_ctc_executie_salveaza(gen_random_uuid(), pg_temp.sw_v('w2'), 0, DATE '2026-03-12', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
  PERFORM set_config('dry.xv', e.id::text, true);
  e := public.fn_ctc_executie_retrage(gen_random_uuid(), e.id, 'introdusa gresit');
  -- execuția nouă: WPS activ, „fără expirare”, FĂRĂ data emiterii (verificarea trebuie să dea „necunoscut”, nu „trecut”)
  e := public.fn_ctc_executie_salveaza(gen_random_uuid(), pg_temp.sw_v('w2'), 0, DATE '2026-03-10',
         (public.fn_ctc_procedura_adauga(gen_random_uuid(), 'wps', 'DRY-WPS-FE', '', NULL, NULL, true, ARRAY['135', '136'], ARRAY['1.2'], 6.30, 12.50, 219.1, 711.0,
                                         ARRAY['H-L045'], ARRAY['BW'], NULL, NULL)).id, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
  PERFORM set_config('dry.xn', e.id::text, true);
  PERFORM pg_temp.sw_postgres();
  IF e.versiune <> 1 OR e.id = pg_temp.sw_v('xv')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_executie_salveaza(gen_random_uuid(), %s, 0, DATE ''2026-01-05'', NULL, NULL, NULL, NULL, NULL, %s, 1, ''corectura tarzie'')',
                                           pg_temp.sw_v('w2'), pg_temp.sw_v('xv')), '40001')
     OR (SELECT x.versiune::text || ':' || x.data_executie FROM public.ctc_sudura_executii x WHERE x.id = pg_temp.sw_v('xn')) IS DISTINCT FROM '1:2026-03-10' THEN
    RAISE EXCEPTION 't_executii FAIL: CAS pe identitatea executiei (retrasa % / noua %)', pg_temp.sw_v('xv'), pg_temp.sw_v('xn');
  END IF;
  -- sudorii: s1 cu autorizatia lui si poansonul AB1; s2 cu autorizatia expirata; extern-ul pe R; refuzurile
  PERFORM pg_temp.sw_ca('ed');
  z := public.fn_ctc_sudor_adauga(gen_random_uuid(), pg_temp.sw_v('x0'), pg_temp.sw_v('e_s1')::integer, NULL, pg_temp.sw_v('a1'), pg_temp.sw_v('pAB1'));
  IF z.sursa <> 'poanson' OR z.proiect_id <> pg_temp.sw_v('p1') THEN RAISE EXCEPTION 't_executii FAIL: sudor s1 %', to_jsonb(z); END IF;
  z := public.fn_ctc_sudor_adauga(gen_random_uuid(), pg_temp.sw_v('x0'), pg_temp.sw_v('e_s2')::integer, NULL, pg_temp.sw_v('a2'), NULL);
  IF z.sursa <> 'manual' THEN RAISE EXCEPTION 't_executii FAIL: sudor s2 %', to_jsonb(z); END IF;
  z := public.fn_ctc_sudor_adauga(gen_random_uuid(), pg_temp.sw_v('x1r'), NULL, pg_temp.sw_v('x1'), pg_temp.sw_v('a3'), pg_temp.sw_v('pCD2b'));
  z := public.fn_ctc_sudor_adauga(gen_random_uuid(), pg_temp.sw_v('xn'), pg_temp.sw_v('e_s1')::integer, NULL, pg_temp.sw_v('a1'), NULL);
  PERFORM pg_temp.sw_postgres();
  IF NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_sudor_adauga(gen_random_uuid(), %s, %s, NULL, %s, NULL)', pg_temp.sw_v('x0'), pg_temp.sw_v('e_s1'), pg_temp.sw_v('a1')), '23505')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_sudor_adauga(gen_random_uuid(), %s, %s, NULL, %s, NULL)', pg_temp.sw_v('x1r'), pg_temp.sw_v('e_s1'), pg_temp.sw_v('a2')), '23514')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_sudor_adauga(gen_random_uuid(), %s, %s, NULL, %s, NULL)', pg_temp.sw_v('x1r'), pg_temp.sw_v('e_s1'), pg_temp.sw_v('an')), '23514')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_sudor_adauga(gen_random_uuid(), %s, %s, NULL, NULL, %s)', pg_temp.sw_v('x1r'), pg_temp.sw_v('e_s1'), pg_temp.sw_v('pCD2b')), '23514')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_sudor_adauga(gen_random_uuid(), %s, %s, %s, NULL, NULL)', pg_temp.sw_v('x1r'), pg_temp.sw_v('e_s1'), pg_temp.sw_v('x1')), '22023')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT public.fn_ctc_executie_retrage(gen_random_uuid(), %s, ''are sudori'')', pg_temp.sw_v('x0')), '23514') THEN
    RAISE EXCEPTION 't_executii FAIL: refuzurile sudorilor';
  END IF;
  -- garda: sudura si remedierea inghetate pe calea directa; sudorul nu se modifica
  PERFORM set_config('request.jwt.claim.sub', pg_temp.sw_u('ed')::text, true);
  IF NOT pg_temp.sw_refuza(NULL, format('UPDATE public.ctc_sudura_executii SET remediere = 3 WHERE id = %s', pg_temp.sw_v('x0')), '23514')
     OR NOT pg_temp.sw_refuza(NULL, format('UPDATE public.ctc_sudura_executii SET data_executie = DATE ''2026-01-01'' WHERE id = %s', pg_temp.sw_v('x0')), '23514')
     OR NOT pg_temp.sw_refuza(NULL, format('UPDATE public.ctc_sudura_sudori SET autorizatie_id = NULL WHERE executie_id = %s', pg_temp.sw_v('x0')), '23514') THEN
    RAISE EXCEPTION 't_executii FAIL: garda';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  RAISE NOTICE 'DRY 20270126a t_executii OK';
END $t$;

-- ── t_verificare ──
CREATE FUNCTION pg_temp.sw_ver(p_executie bigint, p_emp bigint, p_ext bigint) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT jsonb_build_object('r', v.rezultat, 'v', (SELECT jsonb_object_agg(q.key, (q.value ->> 0) || ':' || (q.value ->> 1)) FROM jsonb_each(v.verificari) q))
    FROM public.fn_ctc_sudori_verificare(pg_temp.sw_v('c1'), NULL, NULL, NULL, 500) v
   WHERE v.executie_id = p_executie AND v.employee_id IS NOT DISTINCT FROM p_emp::integer AND v.extern_id IS NOT DISTINCT FROM p_ext $f$;
GRANT EXECUTE ON FUNCTION pg_temp.sw_ver(bigint, bigint, bigint) TO authenticated;
DO $t$
DECLARE j jsonb; e public.ctc_sudura_executii%ROWTYPE; v_toate text; v_pag text := ''; v_d bigint; v_ds bigint; v_n integer; v_pagini integer := 0; rr record;
BEGIN
  PERFORM pg_temp.sw_ca('ed');
  -- paginarea pe RÂNDURI (keyset execuție + sudor), pagini de 1 rând: aceleași rânduri, în aceeași ordine, ca o singură pagină mare (r1 P1)
  SELECT string_agg(v.executie_id || ':' || v.cheie_sudor, ',' ORDER BY v.executie_id, v.cheie_sudor), count(*) INTO v_toate, v_n
    FROM public.fn_ctc_sudori_verificare(pg_temp.sw_v('c1'), NULL, NULL, NULL, 500) v;
  IF v_n <> 5 OR (SELECT count(DISTINCT v.executie_id) FROM public.fn_ctc_sudori_verificare(pg_temp.sw_v('c1'), NULL, NULL, NULL, 500) v) <> 4 THEN
    RAISE EXCEPTION 't_verificare FAIL: randurile (% randuri: %)', v_n, v_toate;
  END IF;
  LOOP
    v_n := 0;
    FOR rr IN SELECT v.executie_id, v.cheie_sudor FROM public.fn_ctc_sudori_verificare(pg_temp.sw_v('c1'), NULL, v_d, v_ds, 1) v LOOP
      v_pag := v_pag || CASE WHEN v_pag = '' THEN '' ELSE ',' END || rr.executie_id || ':' || rr.cheie_sudor;
      v_d := rr.executie_id; v_ds := rr.cheie_sudor; v_n := v_n + 1;
    END LOOP;
    EXIT WHEN v_n = 0;
    v_pagini := v_pagini + 1;
    IF v_pagini > 50 THEN RAISE EXCEPTION 't_verificare FAIL: paginarea nu se termina'; END IF;
  END LOOP;
  IF v_pag IS DISTINCT FROM v_toate OR v_pagini <> 5 THEN RAISE EXCEPTION 't_verificare FAIL: paginarea pe randuri (% pagini: % / %)', v_pagini, v_pag, v_toate; END IF;
  PERFORM pg_temp.sw_postgres();
  IF NOT pg_temp.sw_refuza('ed', format('SELECT * FROM public.fn_ctc_sudori_verificare(%s, NULL, %s, NULL, 10)', pg_temp.sw_v('c1'), pg_temp.sw_v('x0')), '22023')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT * FROM public.fn_ctc_sudori_verificare(%s, NULL, %s, -1, 10)', pg_temp.sw_v('c1'), pg_temp.sw_v('x0')), '22023')
     OR NOT pg_temp.sw_refuza('ed', format('SELECT * FROM public.fn_ctc_sudori_verificare(%s, NULL, NULL, NULL, 501)', pg_temp.sw_v('c1')), '22023') THEN
    RAISE EXCEPTION 't_verificare FAIL: cursorul invalid';
  END IF;
  PERFORM pg_temp.sw_ca('ed');
  -- WPS activ „fără expirare” dar FĂRĂ data emiterii: procedura = necunoscut (nu trecut), restul trece → rezultatul general necunoscut (r1 P1)
  j := pg_temp.sw_ver(pg_temp.sw_v('xn'), pg_temp.sw_v('e_s1'), NULL);
  IF j IS DISTINCT FROM jsonb_build_object('r', 'necunoscut', 'v', jsonb_build_object('procedura', 'necunoscut:procedura_emitere_lipsa', 'autorizatie', 'trecut:autorizatie_a_titularului',
       'valabilitate', 'trecut:valabila_la_executie', 'proces', 'trecut:proces_acoperit', 'grosime', 'trecut:grosime_acoperita', 'diametru', 'trecut:diametru_acoperit')) THEN
    RAISE EXCEPTION 't_verificare FAIL: procedura fara emitere = %', j;
  END IF;
  -- fiecare criteriu = „rezultat:motiv”, comparat INTEGRAL (un rezultat schimbat cu același motiv e prins)
  j := pg_temp.sw_ver(pg_temp.sw_v('x0'), pg_temp.sw_v('e_s1'), NULL);
  IF j IS DISTINCT FROM jsonb_build_object('r', 'trecut', 'v', jsonb_build_object('procedura', 'trecut:procedura_fara_expirare', 'autorizatie', 'trecut:autorizatie_a_titularului',
       'valabilitate', 'trecut:valabila_la_executie', 'proces', 'trecut:proces_acoperit', 'grosime', 'trecut:grosime_acoperita', 'diametru', 'trecut:diametru_acoperit')) THEN
    RAISE EXCEPTION 't_verificare FAIL: s1 = %', j;
  END IF;
  j := pg_temp.sw_ver(pg_temp.sw_v('x0'), pg_temp.sw_v('e_s2'), NULL);
  IF j IS DISTINCT FROM jsonb_build_object('r', 'neconcordanta', 'v', jsonb_build_object('procedura', 'trecut:procedura_fara_expirare', 'autorizatie', 'trecut:autorizatie_a_titularului',
       'valabilitate', 'neconcordanta:expirata_la_executie', 'proces', 'necunoscut:domeniu_neconfirmat', 'grosime', 'necunoscut:domeniu_neconfirmat',
       'diametru', 'necunoscut:domeniu_neconfirmat')) THEN
    RAISE EXCEPTION 't_verificare FAIL: s2 = %', j;
  END IF;
  j := pg_temp.sw_ver(pg_temp.sw_v('x1r'), NULL, pg_temp.sw_v('x1'));
  IF j IS DISTINCT FROM jsonb_build_object('r', 'necunoscut', 'v', jsonb_build_object('procedura', 'necunoscut:data_executie_lipsa', 'autorizatie', 'trecut:autorizatie_a_titularului',
       'valabilitate', 'necunoscut:data_executie_lipsa', 'proces', 'necunoscut:domeniu_neconfirmat', 'grosime', 'necunoscut:domeniu_neconfirmat',
       'diametru', 'necunoscut:domeniu_neconfirmat')) THEN
    RAISE EXCEPTION 't_verificare FAIL: extern pe R = %', j;
  END IF;
  j := pg_temp.sw_ver(pg_temp.sw_v('x4'), NULL, NULL);
  IF j IS DISTINCT FROM jsonb_build_object('r', 'necunoscut', 'v', jsonb_build_object('procedura', 'necunoscut:procedura_lipsa', 'autorizatie', 'necunoscut:fara_sudori',
       'valabilitate', 'necunoscut:autorizatie_lipsa', 'proces', 'necunoscut:autorizatie_lipsa', 'grosime', 'necunoscut:autorizatie_lipsa', 'diametru', 'necunoscut:autorizatie_lipsa')) THEN
    RAISE EXCEPTION 't_verificare FAIL: fara sudori = %', j;
  END IF;
  -- corectura CTC (CAS + motiv): procesul 141 si grosimea 31 -> s1 neconcordanta pe proces si grosime; istoricul pastreaza randul vechi
  e := public.fn_ctc_executie_salveaza(gen_random_uuid(), pg_temp.sw_v('w1'), 0, DATE '2026-03-10', pg_temp.sw_v('wps'), ARRAY['141'], 31.00, NULL, NULL, pg_temp.sw_v('x0'), 1, 'procesul real din tabelul sudorilor');
  IF e.versiune <> 2 OR e.motiv_modificare IS NULL THEN RAISE EXCEPTION 't_verificare FAIL: corectura %', to_jsonb(e); END IF;
  j := pg_temp.sw_ver(pg_temp.sw_v('x0'), pg_temp.sw_v('e_s1'), NULL);
  IF j IS DISTINCT FROM jsonb_build_object('r', 'neconcordanta', 'v', jsonb_build_object('procedura', 'trecut:procedura_fara_expirare', 'autorizatie', 'trecut:autorizatie_a_titularului',
       'valabilitate', 'trecut:valabila_la_executie', 'proces', 'neconcordanta:proces_neacoperit', 'grosime', 'neconcordanta:grosime_neacoperita', 'diametru', 'trecut:diametru_acoperit')) THEN
    RAISE EXCEPTION 't_verificare FAIL: dupa corectura s1 = %', j;
  END IF;
  PERFORM pg_temp.sw_postgres();
  IF NOT EXISTS (SELECT 1 FROM public.ctc_sudare_istoric WHERE tabel = 'ctc_sudura_executii' AND rand_id = pg_temp.sw_v('x0') AND operatie = 'modificare'
                   AND (inainte ->> 'versiune')::int = 1 AND (dupa ->> 'versiune')::int = 2 AND motiv = 'procesul real din tabelul sudorilor' AND proiect_id = pg_temp.sw_v('p1')) THEN
    RAISE EXCEPTION 't_verificare FAIL: istoricul corecturii';
  END IF;
  -- retragerea sudorului s2 il scoate din verificare; viewer-ul vede istoricul, rs (restrans la P2) nu vede executiile P1
  PERFORM pg_temp.sw_ca('ed');
  PERFORM public.fn_ctc_sudor_retrage(gen_random_uuid(), (SELECT id FROM public.ctc_sudura_sudori WHERE executie_id = pg_temp.sw_v('x0') AND employee_id = pg_temp.sw_v('e_s2')::integer), 'nu a sudat');
  IF pg_temp.sw_ver(pg_temp.sw_v('x0'), pg_temp.sw_v('e_s2'), NULL) IS NOT NULL THEN RAISE EXCEPTION 't_verificare FAIL: sudorul retras apare'; END IF;
  PERFORM pg_temp.sw_postgres();
  PERFORM pg_temp.sw_ca('vw');
  IF (SELECT count(*) FROM public.ctc_sudare_istoric WHERE proiect_id = pg_temp.sw_v('p1')) < 2 THEN RAISE EXCEPTION 't_verificare FAIL: viewer-ul nu vede istoricul'; END IF;
  PERFORM pg_temp.sw_postgres();
  PERFORM pg_temp.sw_ca('rs');
  IF EXISTS (SELECT 1 FROM public.ctc_sudura_executii WHERE proiect_id = pg_temp.sw_v('p1')) OR EXISTS (SELECT 1 FROM public.ctc_sudare_istoric WHERE proiect_id = pg_temp.sw_v('p1')) THEN
    RAISE EXCEPTION 't_verificare FAIL: contul restrans vede P1';
  END IF;
  PERFORM pg_temp.sw_postgres();
  RAISE NOTICE 'DRY 20270126a t_verificare OK';
END $t$;

-- ── t_propune cu date: data de referinta = data executiei celei mai noi; R fara data -> fara_data ──
DO $t$
DECLARE r record;
BEGIN
  PERFORM pg_temp.sw_ca('ed');
  SELECT * INTO r FROM public.fn_ctc_sudori_propune(pg_temp.sw_v('c1'), NULL, NULL, 50) WHERE sudura_id = pg_temp.sw_v('w4');
  IF r.data_referinta IS DISTINCT FROM DATE '2026-03-11' OR r.coduri IS DISTINCT FROM ARRAY['AB1', 'CD2']
     OR (SELECT string_agg(e ->> 'cod' || ':' || (e ->> 'stare') || ':' || coalesce(e -> 'titulari' -> 0 ->> 'employee_id', 'x') || ':' || coalesce(e -> 'titulari' -> 0 ->> 'extern_id', 'x'),
                           ',' ORDER BY e ->> 'cod') FROM jsonb_array_elements(r.propuneri) e)
        IS DISTINCT FROM 'AB1:gasit:' || pg_temp.sw_v('e_s1') || ':x,CD2:gasit:x:' || pg_temp.sw_v('x1') THEN
    RAISE EXCEPTION 't_propune FAIL: cu data %', to_jsonb(r);
  END IF;
  SELECT * INTO r FROM public.fn_ctc_sudori_propune(pg_temp.sw_v('c1'), NULL, NULL, 50) WHERE sudura_id = pg_temp.sw_v('w1');
  IF r.remediere <> 1 OR r.data_referinta IS NOT NULL OR r.executie_id <> pg_temp.sw_v('x1r') THEN RAISE EXCEPTION 't_propune FAIL: R fara data %', to_jsonb(r); END IF;
  PERFORM pg_temp.sw_postgres();
  RAISE NOTICE 'DRY 20270126a t_propune_cu_data OK';
END $t$;

-- ── t_semnatari ──
DO $t$
DECLARE v_doc1 bigint; v_doc2 bigint; z public.ctc_registru_semnaturi%ROWTYPE; r record; s text;
BEGIN
  PERFORM pg_temp.sw_ca('ed');
  PERFORM public.fn_ctc_config_noua(pg_temp.sw_v('c1'), (SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1),
                                    pg_temp.sw_setari(), 'DRY S9A config');
  v_doc1 := (public.fn_ctc_registru_emite(gen_random_uuid(), pg_temp.sw_v('c1'), 'p2_pvla', NULL, NULL, NULL, true)).id;
  v_doc2 := (public.fn_ctc_registru_emite(gen_random_uuid(), pg_temp.sw_v('c1'), 'p2_pvla', NULL, NULL, NULL, true)).id;
  -- perioadele: a = RTE 2026-01-01 .. 2026-05-31 (inlocuita de b), b de la 2026-06-01; RTS cu data lipsa = nesigura; c = ctc din rubrica; diriginte fara sursa
  SELECT string_agg(t.employee_id || ':' || coalesce(t.de_la::text, '-') || ':' || coalesce(t.pana_la::text, '-') || ':' || t.perioada_sigura, ',' ORDER BY t.de_la) INTO s
    FROM public.fn_ctc_semnatari_perioade(pg_temp.sw_v('c1')) t WHERE t.rol = 'rte';
  IF s IS DISTINCT FROM pg_temp.sw_v('e_a') || ':2026-01-01:2026-05-31:true,' || pg_temp.sw_v('e_b') || ':2026-06-01:-:true' THEN RAISE EXCEPTION 't_semnatari FAIL: perioadele rte %', s; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fn_ctc_semnatari_perioade(pg_temp.sw_v('c1')) t WHERE t.rol = 'rts' AND t.employee_id = pg_temp.sw_v('e_a') AND NOT t.perioada_sigura AND t.de_la IS NULL)
     OR NOT EXISTS (SELECT 1 FROM public.fn_ctc_semnatari_perioade(pg_temp.sw_v('c1')) t WHERE t.rol = 'ctc' AND t.sursa = 'rubrica_ctc' AND t.employee_id = pg_temp.sw_v('e_c'))
     OR NOT EXISTS (SELECT 1 FROM public.fn_ctc_semnatari_perioade(pg_temp.sw_v('c1')) t WHERE t.rol = 'diriginte' AND t.sursa = 'fara_sursa' AND t.employee_id IS NULL)
     OR EXISTS (SELECT 1 FROM public.fn_ctc_semnatari_perioade(pg_temp.sw_v('c1')) t WHERE t.sursa = 'hr_decizie' AND t.rol = 'ctc') THEN
    RAISE EXCEPTION 't_semnatari FAIL: rts / ctc / diriginte';
  END IF;
  SELECT string_agg(t.employee_id::text, ',') INTO s FROM public.fn_ctc_titulari(pg_temp.sw_v('p1'), 'rte', DATE '2026-05-31') t;
  IF s IS DISTINCT FROM pg_temp.sw_v('e_a')::text THEN RAISE EXCEPTION 't_semnatari FAIL: titularul rte la 2026-05-31 = %', s; END IF;
  SELECT string_agg(t.employee_id::text, ',') INTO s FROM public.fn_ctc_titulari(pg_temp.sw_v('p1'), 'rte', DATE '2026-06-01') t;
  IF s IS DISTINCT FROM pg_temp.sw_v('e_b')::text THEN RAISE EXCEPTION 't_semnatari FAIL: titularul rte la 2026-06-01 = %', s; END IF;
  IF (SELECT count(*) FROM public.fn_ctc_titulari(pg_temp.sw_v('p1'), 'rte', DATE '2025-12-31')) <> 0
     OR (SELECT string_agg(t.sursa, ',') FROM public.fn_ctc_titulari(pg_temp.sw_v('p1'), 'isc', DATE '2026-03-01') t) IS DISTINCT FROM 'fara_sursa' THEN
    RAISE EXCEPTION 't_semnatari FAIL: inainte de prima decizie / isc';
  END IF;
  -- bifele (RPC-ul S0b, neschimbat): a semneaza rte pe doc1 in perioada lui; b semneaza rte pe doc2 in perioada lui a (nu e titular); c ctc; diriginte extern.
  -- S9a NU scrie in registru: hr_decizie_id ramane NULL pe toate; decizia HR a titularului apare la CITIRE, in verificare (cu dreptul pe proiect)
  z := public.fn_ctc_registru_bifa(gen_random_uuid(), v_doc1, 'rte', pg_temp.sw_v('e_a')::integer, NULL, DATE '2026-03-01');
  z := public.fn_ctc_registru_bifa(gen_random_uuid(), v_doc2, 'rte', pg_temp.sw_v('e_b')::integer, NULL, DATE '2026-03-01');
  z := public.fn_ctc_registru_bifa(gen_random_uuid(), v_doc1, 'ctc', pg_temp.sw_v('e_c')::integer, NULL, DATE '2026-03-01');
  z := public.fn_ctc_registru_bifa(gen_random_uuid(), v_doc1, 'diriginte', NULL, 'ZZDRY DIRIGINTE', DATE '2026-03-01');
  z := public.fn_ctc_registru_bifa(gen_random_uuid(), v_doc1, 'sef_santier', pg_temp.sw_v('e_s1')::integer, NULL, DATE '2026-03-01');
  SELECT string_agg(v.rol || ':' || v.rezultat || ':' || v.motiv, ',' ORDER BY v.document_id, v.rol) INTO s FROM public.fn_ctc_semnatari_verifica(pg_temp.sw_v('c1')) v;
  IF s IS DISTINCT FROM 'ctc:trecut:semnatar_titular,diriginte:necunoscut:rol_fara_sursa_in_erp,rte:trecut:semnatar_titular,sef_santier:necunoscut:fara_titular_la_data,'
                        || 'rte:neconcordanta:semneaza_altcineva' THEN
    RAISE EXCEPTION 't_semnatari FAIL: verificarea bifelor = %', s;
  END IF;
  -- decizia HR a titularului = la citire: bifa rte a lui a (titular sigur) poarta in „titulari” decizia d1; la b (netitular) titularul afisat e tot a / d1
  IF (SELECT string_agg(v.employee_id || ':' || (q ->> 'employee_id') || ':' || (q ->> 'hr_decizie_id'), ',' ORDER BY v.document_id)
        FROM public.fn_ctc_semnatari_verifica(pg_temp.sw_v('c1')) v CROSS JOIN LATERAL jsonb_array_elements(v.titulari) q WHERE v.rol = 'rte')
     IS DISTINCT FROM pg_temp.sw_v('e_a') || ':' || pg_temp.sw_v('e_a') || ':' || pg_temp.sw_v('d1') || ',' || pg_temp.sw_v('e_b') || ':' || pg_temp.sw_v('e_a') || ':' || pg_temp.sw_v('d1') THEN
    RAISE EXCEPTION 't_semnatari FAIL: decizia HR a titularului la citire';
  END IF;
  PERFORM pg_temp.sw_postgres();
  IF EXISTS (SELECT 1 FROM public.ctc_registru_semnaturi g WHERE g.carte_id = pg_temp.sw_v('c1') AND g.hr_decizie_id IS NOT NULL)
     OR (SELECT count(*) FROM public.ctc_registru_semnaturi g WHERE g.carte_id = pg_temp.sw_v('c1')) <> 5 THEN
    RAISE EXCEPTION 't_semnatari FAIL: registrul S0b scris de S9a (hr_decizie_id completat)';
  END IF;
  RAISE NOTICE 'DRY 20270126a t_semnatari OK';
END $t$;

DO $t$ BEGIN RAISE NOTICE 'DRY 20270126a TOTUL OK'; END $t$;
ROLLBACK;
