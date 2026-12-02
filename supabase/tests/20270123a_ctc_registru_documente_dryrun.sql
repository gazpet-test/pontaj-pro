-- DRY 20270123a_ctc_registru_documente: se ruleaza DUPA 20270123a, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_ctc_registru_local.mjs). Nimic nu ramane scris.
-- Conturi si proiecte SINTETICE (fara date reale): u_ed = modulul ctc editor + MP-ul proiectului P1 (fisa unui angajat FARA cont, aleasa din employees
--   — singura citire de date existente, doar id-ul; tranzactia se anuleaza), u_e2 = modulul ctc editor fara fisa (nu e MP), u_vw = ctc viewer,
--   u_ni = niciun modul, u_fl = doar steagul vechi can_access_ctc. Fiecare pas ruleaza ca rolul authenticated cu JWT-ul contului (ambele surse),
--   verificat la fiecare pas: auth.uid(), current_user, rol fara BYPASSRLS. Cartile / proiectele / buletinele / probele DRY se creeaza ca postgres.
--   t_drept    vw citeste registrul dar emiterea = 42501; ni / fl: 0 randuri + 42501; anon = 42501; fara cont logat = 42501; scrierea directa = 42501
--   t_alocare  configuratia Transgaz S0-1 / S0-2 (volumele conducta + constructii): PVLA / PVRC / PV proba pe conducta = 1, 2, 3 (serie comuna);
--              PVLA constructii = 1 (alt volum); FD proba = 1 (registrul constructorului, pe proiect); tabel sudura 1 / buletin VT 1 (numerotare proprie,
--              pe tip); PVV = fara numar; decizie = 23514; politica necunoscut / dezactivat = 23514; serie_pe_tip_proiect = cheie tip:<tip>, volum NULL;
--              ciorna -> tipareste = urmatorul numar; ciorna tiparita a doua oara = 23514; retry cu aceeasi cheie = acelasi document si numar, fara serie noua;
--              aceeasi cheie cu alta cerere / de alt cont = CT409 (codul propriu al conflictului de cheie); anularea NU elibereaza numarul; pozitie neemisa = 22023; unitate / proba straine = 23514
--   t_versiuni versiune noua: acelasi numar, v1 anulata cu motivul care trimite la v2; versiune noua pe anulat = 23514; anulare + a doua anulare = 23514;
--              motiv gol = 22023; UPDATE / DELETE direct (ca postgres, cu JWT) = 23514; fara JWT = 42501
--   t_semnare  bifa pe rol cerut ok; rol necerut = 23514; rol dublu = 23505; angajat inexistent = 23514; doi semnatari / niciunul / data viitoare = 22023;
--              semnat fara scan = 23514; scan cu alta cale = 22023 / fisier inexistent = 23514; semnat cu roluri lipsa = 23514; toate bifele -> semnat;
--              bifa / retragere dupa semnare = 23514; semnat -> in_carte; view-ul: roluri_lipsa gol, bife_active
--   t_istoric  serie istorica ok; aceeasi eticheta = 23505; doua importuri cu acelasi numar canonic = AMBELE acceptate, coliziune true pe amandoua;
--              alt numar = fara coliziune; anularea unuia scoate coliziunea; versiunea noua a importului nu e coliziune; serie ne-istorica = 23514
--   t_surse    ctc_documente_carte: buletin confirmat al proiectului (u_ed, MP) -> calea si bucket-ul puse de server; buletin ciorna = 23514; buletinul altui
--              proiect / u_e2 fara drept pe buletine = 42501; proba cu fisier ok, fara fisier = 23514, alt proiect = 42501; documentul registrului semnat ok,
--              tiparit = 23514; sursa veche upload neatinsa; referinta pe upload = 23514 (CHECK); bucket ales de client = suprascris; u_fl (doar steagul) = 42501
-- FIXTURI: coloanele si constrangerile PRODUCTIEI (S0a: app_modules, profiles.role explicit, auth.users, cod_intern NOT NULL UNIQUE); sud_buletine (20270114a:
--   numar_cheie / fisier_sha256 / incarcat_de NOT NULL, stare confirmat cu confirmat_de / la); executie_probe_presiune (20260914); executie_probe_tronsoane
--   (20261202a: cod ^P[0-9], km); storage.objects (bucket ctc-documente existent). Daca pe clona apare alta constrangere, se completeaza blocul FIXTURI + scheletul.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $fix$
DECLARE u uuid; m text; n text; v_emp bigint; v_p1 bigint; v_p2 bigint; v_t1 bigint; v_t9 bigint; v_c1 bigint; v_c2 bigint; v_x bigint;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'DRY 20270123a PRECONDITIE: se ruleaza ca postgres (acum %)', current_user; END IF;
  IF nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL OR nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'DRY 20270123a PRECONDITIE: sesiune proaspata (fara JWT setat inainte)';
  END IF;
  IF to_regprocedure('public.fn_ctc_registru_emite(uuid, bigint, text, bigint, bigint, text[], boolean)') IS NULL OR to_regclass('public.ctc_registru_documente') IS NULL THEN
    RAISE EXCEPTION 't_drept FAIL: migrarea 20270123a nu e aplicata (RPC-urile / tabelele lipsesc)';
  END IF;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true), ('executie', NULL, 'Executie', true, true)
    ON CONFLICT (key) DO NOTHING;
  -- fisa MP-ului lui P1: un angajat existent FARA cont (profiles.employee_id), ca fixtura sa nu ciocneasca unicitatea fisei
  SELECT e.id INTO v_emp FROM public.employees e WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.employee_id IS NOT NULL AND p.employee_id::bigint = e.id::bigint)
   ORDER BY e.id LIMIT 1;
  -- clona cu identitati sintetice poate avea employees gol: fisa sintetica in aceeasi tranzactie (anulata la final de ROLLBACK)
  IF v_emp IS NULL THEN
    INSERT INTO public.employees (name, department) VALUES ('ZZDRY0123A SINTETIC', 'dry-run 20270123a') RETURNING id INTO v_emp;
  END IF;
  FOR u, m, n IN SELECT * FROM (VALUES ('f0000000-0000-4000-8000-0000000123a1'::uuid, 'ctc', 'editor'), ('f0000000-0000-4000-8000-0000000123a2'::uuid, 'ctc', 'viewer'),
                                       ('f0000000-0000-4000-8000-0000000123a3'::uuid, NULL, NULL), ('f0000000-0000-4000-8000-0000000123a5'::uuid, NULL, NULL),
                                       ('f0000000-0000-4000-8000-0000000123a6'::uuid, 'ctc', 'editor')) v LOOP
    INSERT INTO auth.users (id) VALUES (u) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.profiles (id, is_owner, role, can_access_ctc, employee_id)
    VALUES (u, false, 'teren', coalesce(m, '') = 'ctc' OR u = 'f0000000-0000-4000-8000-0000000123a5'::uuid,
            CASE WHEN u = 'f0000000-0000-4000-8000-0000000123a1'::uuid THEN v_emp END)
    ON CONFLICT (id) DO NOTHING;
    IF m IS NOT NULL THEN INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES (u, m, n); END IF;
  END LOOP;
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-S0B-P1', 'DRY S0B PROIECT UNU', v_emp) RETURNING id INTO v_p1;
  -- u_ed e MP pe AMBELE proiecte: legarea buletinului altui proiect se refuza din cauza proiectului cartii, nu a dreptului pe buletine
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-S0B-P2', 'DRY S0B PROIECT DOI', v_emp) RETURNING id INTO v_p2;
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v_p1, 'DRY-B-T1') RETURNING id INTO v_t1;
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v_p2, 'DRY-B-T9') RETURNING id INTO v_t9;
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p1, 'DRY S0B carte unu') RETURNING id INTO v_c1;
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p2, 'DRY S0B carte doi') RETURNING id INTO v_c2;
  -- cartea trei (proiectul trei, u_ed MP): FARA configuratie — legarea surselor noi o cere (proiectul se ingheata odata cu ea)
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-S0B-P3', 'DRY S0B PROIECT TREI', v_emp) RETURNING id INTO v_x;
  PERFORM set_config('dry.p3', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_x, 'DRY S0B carte trei (fara configuratie)') RETURNING id INTO v_x;
  PERFORM set_config('dry.c3', v_x::text, true);
  INSERT INTO public.executie_probe_presiune (proiect_id, denumire, fisier_path, fisier_nume) VALUES (current_setting('dry.p3')::bigint, 'DRY proba 3', 'probe-presiune/' || current_setting('dry.p3') || '/dry_p3.pdf', 'dry_p3.pdf') RETURNING id INTO v_x;
  PERFORM set_config('dry.pp3', v_x::text, true);
  PERFORM set_config('dry.emp', v_emp::text, true);
  PERFORM set_config('dry.p1', v_p1::text, true); PERFORM set_config('dry.p2', v_p2::text, true);
  PERFORM set_config('dry.t1', v_t1::text, true); PERFORM set_config('dry.c1', v_c1::text, true); PERFORM set_config('dry.c2', v_c2::text, true);
  -- probele (porțiunile probate) ale celor doua proiecte
  INSERT INTO public.executie_probe_tronsoane (proiect_id, cod, km_de_la_m, km_pana_la_m) VALUES (v_p1, 'P1', 0, 1000) RETURNING id INTO v_x;
  PERFORM set_config('dry.pt1', v_x::text, true);
  INSERT INTO public.executie_probe_tronsoane (proiect_id, cod, km_de_la_m, km_pana_la_m) VALUES (v_p2, 'P1', 0, 1000) RETURNING id INTO v_x;
  PERFORM set_config('dry.pt9', v_x::text, true);
  -- buletinele NDT: confirmat P1, ciorna P1, confirmat P2
  INSERT INTO public.sud_buletine (proiect_id, tronson_id, metoda, numar, numar_cheie, data_buletin, fisier_path, fisier_nume, fisier_sha256, stare, incarcat_de, confirmat_de, confirmat_la)
  VALUES (v_p1, v_t1, 'PM', 'DRY-1', 'DRY1', DATE '2026-11-02', v_p1 || '/' || v_t1 || '/dry1.pdf', 'dry1.pdf', repeat('a', 64), 'confirmat',
          'f0000000-0000-4000-8000-0000000123a1'::uuid, 'f0000000-0000-4000-8000-0000000123a1'::uuid, now()) RETURNING id INTO v_x;
  PERFORM set_config('dry.b1', v_x::text, true);
  INSERT INTO public.sud_buletine (proiect_id, tronson_id, metoda, numar, numar_cheie, data_buletin, fisier_path, fisier_nume, fisier_sha256, stare, incarcat_de)
  VALUES (v_p1, v_t1, 'PM', 'DRY-2', 'DRY2', DATE '2026-11-02', v_p1 || '/' || v_t1 || '/dry2.pdf', 'dry2.pdf', repeat('b', 64), 'ciorna',
          'f0000000-0000-4000-8000-0000000123a1'::uuid) RETURNING id INTO v_x;
  PERFORM set_config('dry.b2', v_x::text, true);
  INSERT INTO public.sud_buletine (proiect_id, tronson_id, metoda, numar, numar_cheie, data_buletin, fisier_path, fisier_nume, fisier_sha256, stare, incarcat_de, confirmat_de, confirmat_la)
  VALUES (v_p2, v_t9, 'PM', 'DRY-9', 'DRY9', DATE '2026-11-02', v_p2 || '/' || v_t9 || '/dry9.pdf', 'dry9.pdf', repeat('c', 64), 'confirmat',
          'f0000000-0000-4000-8000-0000000123a1'::uuid, 'f0000000-0000-4000-8000-0000000123a1'::uuid, now()) RETURNING id INTO v_x;
  PERFORM set_config('dry.b9', v_x::text, true);
  -- arhiva probelor de presiune: cu fisier P1, fara fisier P1, cu fisier P2
  INSERT INTO public.executie_probe_presiune (proiect_id, denumire, fisier_path, fisier_nume) VALUES (v_p1, 'DRY proba 1', 'probe-presiune/' || v_p1 || '/dry_p1.pdf', 'dry_p1.pdf') RETURNING id INTO v_x;
  PERFORM set_config('dry.pp1', v_x::text, true);
  INSERT INTO public.executie_probe_presiune (proiect_id, denumire) VALUES (v_p1, 'DRY proba fara fisier') RETURNING id INTO v_x;
  PERFORM set_config('dry.pp0', v_x::text, true);
  INSERT INTO public.executie_probe_presiune (proiect_id, denumire, fisier_path, fisier_nume) VALUES (v_p2, 'DRY proba 9', 'probe-presiune/' || v_p2 || '/dry_p9.pdf', 'dry_p9.pdf') RETURNING id INTO v_x;
  PERFORM set_config('dry.pp9', v_x::text, true);
END $fix$;
CREATE FUNCTION pg_temp.rd_v(k text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT current_setting('dry.' || k)::bigint $f$;
CREATE FUNCTION pg_temp.rd_u(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE k WHEN 'ed' THEN 'f0000000-0000-4000-8000-0000000123a1' WHEN 'vw' THEN 'f0000000-0000-4000-8000-0000000123a2'
                WHEN 'fl' THEN 'f0000000-0000-4000-8000-0000000123a5' WHEN 'e2' THEN 'f0000000-0000-4000-8000-0000000123a6'
                ELSE 'f0000000-0000-4000-8000-0000000123a3' END::uuid $f$;
CREATE FUNCTION pg_temp.rd_ca(k text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pg_temp.rd_u(k)::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.rd_u(k)::text, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF current_user <> 'authenticated' OR auth.uid() IS DISTINCT FROM pg_temp.rd_u(k)
     OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'rd_ca: identitate gresita (rol %, uid %)', current_user, auth.uid();
  END IF;
END $f$;
CREATE FUNCTION pg_temp.rd_postgres() RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'rd_postgres: rol %', current_user; END IF;
END $f$;
-- setarile Transgaz (S0-1 / S0-2), scrise de mana; volumele conducta + constructii
CREATE FUNCTION pg_temp.rd_setari(p_schimba jsonb DEFAULT '{}'::jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT jsonb_build_object(
    'plansa_pvla', 'plansa_unitatii', 'forma_tabel_sudura', 'grupat_pe_echipe', 'locul_probelor', 'intercalate', 'cuplari_dupa_proba_finala', 'da',
    'inchidere_dupa_proba_finala', 'da', 'locul_etalonarilor', 'langa_proba', 'isc_pe_fd', 'dupa_program_avizat', 'informare_autoritati', 'ceruta',
    'pachet_proba', 'cerut', 'pachet_lansare', 'cerut',
    'numerotare', jsonb_build_object('pvrc', 'serie_comuna_proiect_volum', 'pvla', 'serie_comuna_proiect_volum', 'pv_proba', 'serie_comuna_proiect_volum',
                                     'fd_proba', 'registrul_constructorului', 'pvv', 'fara_numar', 'tabel_sudura', 'numerotare_proprie',
                                     'buletin_vt', 'numerotare_proprie', 'decizie', 'dezactivat'),
    'volume', jsonb_build_array('conducta', 'constructii')) || p_schimba
$f$;
CREATE FUNCTION pg_temp.rd_numerotare(p_schimba jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT pg_temp.rd_setari(jsonb_build_object('numerotare', (pg_temp.rd_setari() -> 'numerotare') || p_schimba))
$f$;
CREATE FUNCTION pg_temp.rd_profil_v1() RETURNS bigint LANGUAGE sql STABLE AS $f$
  SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1 $f$;
-- asteapta un cod SQLSTATE la un apel facut ca contul k (NULL = ca postgres, cu JWT-ul pus de apelant); true daca a venit exact acel cod
CREATE FUNCTION pg_temp.rd_refuza(k text, sql text, cod text) RETURNS boolean LANGUAGE plpgsql AS $f$
DECLARE v_cod text;
BEGIN
  BEGIN
    IF k IS NOT NULL THEN PERFORM pg_temp.rd_ca(k); END IF;
    EXECUTE sql;
    IF k IS NOT NULL THEN PERFORM pg_temp.rd_postgres(); END IF;
    RETURN false;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_cod = RETURNED_SQLSTATE;
    IF k IS NOT NULL THEN PERFORM pg_temp.rd_postgres(); END IF;
    IF v_cod <> cod THEN RAISE EXCEPTION 'rd_refuza: % a dat % (astepta %) la: %', coalesce(k, 'postgres'), v_cod, cod, left(sql, 160); END IF;
    RETURN true;
  END;
END $f$;
-- emite ca contul k si intoarce documentul (cheie noua la fiecare apel, sau cheia data)
CREATE FUNCTION pg_temp.rd_emite(k text, p_poz text, p_tip boolean, p_cheie uuid DEFAULT NULL, p_carte text DEFAULT 'c1', p_unit bigint DEFAULT NULL,
                                 p_proba bigint DEFAULT NULL, p_extra text[] DEFAULT NULL) RETURNS public.ctc_registru_documente LANGUAGE plpgsql AS $f$
DECLARE v public.ctc_registru_documente%ROWTYPE;
BEGIN
  PERFORM pg_temp.rd_ca(k);
  SELECT * INTO v FROM public.fn_ctc_registru_emite(coalesce(p_cheie, gen_random_uuid()), pg_temp.rd_v(p_carte), p_poz, p_unit, p_proba, p_extra, p_tip);
  PERFORM pg_temp.rd_postgres();
  RETURN v;
END $f$;
GRANT EXECUTE ON FUNCTION pg_temp.rd_v(text), pg_temp.rd_u(text), pg_temp.rd_ca(text), pg_temp.rd_postgres(), pg_temp.rd_setari(jsonb), pg_temp.rd_numerotare(jsonb),
  pg_temp.rd_profil_v1() TO authenticated;

-- configuratia cartii c1 (S0a, ca editorul) + o unitate pe fiecare carte
DO $cfg$
DECLARE v_id bigint;
BEGIN
  PERFORM pg_temp.rd_ca('ed');
  PERFORM public.fn_ctc_config_noua(pg_temp.rd_v('c1'), pg_temp.rd_profil_v1(), pg_temp.rd_setari(), 'DRY S0B config');
  PERFORM public.fn_ctc_config_noua(pg_temp.rd_v('c2'), pg_temp.rd_profil_v1(), pg_temp.rd_setari(), 'DRY S0B config');
  SELECT id INTO v_id FROM public.fn_ctc_unitate_adauga(pg_temp.rd_v('c1'), 'robinet', 'DRY-R1', 'robinet dry', 'conducta', 'fara_km', NULL, NULL, NULL, NULL, NULL);
  PERFORM set_config('dry.u1', v_id::text, true);
  SELECT id INTO v_id FROM public.fn_ctc_unitate_adauga(pg_temp.rd_v('c1'), 'obiect', 'DRY-F6', 'fundatie dry', 'constructii', 'fara_km', NULL, NULL, NULL, NULL, NULL);
  PERFORM set_config('dry.u1c', v_id::text, true);
  SELECT id INTO v_id FROM public.fn_ctc_unitate_adauga(pg_temp.rd_v('c2'), 'robinet', 'DRY-R9', 'robinet dry', 'conducta', 'fara_km', NULL, NULL, NULL, NULL, NULL);
  PERFORM set_config('dry.u2', v_id::text, true);
  PERFORM pg_temp.rd_postgres();
END $cfg$;

-- ── t_drept ──
DO $t$
DECLARE v public.ctc_registru_documente%ROWTYPE; v_n integer; k text;
BEGIN
  v := pg_temp.rd_emite('ed', 'p2_pvla', true);
  IF v.id IS NULL THEN RAISE EXCEPTION 't_drept FAIL: editorul nu a emis'; END IF;
  -- viewer-ul citeste registrul, dar nu scrie
  PERFORM pg_temp.rd_ca('vw');
  SELECT count(*) INTO v_n FROM public.v_ctc_registru r WHERE r.id = v.id;
  IF v_n <> 1 THEN RAISE EXCEPTION 't_drept FAIL: viewer-ul nu vede documentul (are %)', v_n; END IF;
  PERFORM pg_temp.rd_postgres();
  IF NOT pg_temp.rd_refuza('vw', format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p2_pvla'', NULL, NULL, NULL, true)', pg_temp.rd_v('c1')), '42501') THEN
    RAISE EXCEPTION 't_drept FAIL: viewer-ul a emis';
  END IF;
  FOREACH k IN ARRAY ARRAY['ni', 'fl'] LOOP
    PERFORM pg_temp.rd_ca(k);
    SELECT (SELECT count(*) FROM public.ctc_registru_documente) + (SELECT count(*) FROM public.ctc_registru_serii) + (SELECT count(*) FROM public.v_ctc_registru) INTO v_n;
    IF v_n <> 0 THEN RAISE EXCEPTION 't_drept FAIL: % (fara modulul ctc) vede % randuri ale registrului', k, v_n; END IF;
    PERFORM pg_temp.rd_postgres();
    IF NOT pg_temp.rd_refuza(k, format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p2_pvla'', NULL, NULL, NULL, true)', pg_temp.rd_v('c1')), '42501')
       OR NOT pg_temp.rd_refuza(k, format('SELECT public.fn_ctc_registru_anuleaza(gen_random_uuid(), %s, ''x'')', v.id), '42501') THEN
      RAISE EXCEPTION 't_drept FAIL: % (fara modulul ctc) a trecut de RPC', k;
    END IF;
  END LOOP;
  -- scrierea directa a clientului (fara grant) = 42501
  IF NOT pg_temp.rd_refuza('ed', format('UPDATE public.ctc_registru_documente SET numar = 99 WHERE id = %s', v.id), '42501')
     OR NOT pg_temp.rd_refuza('ed', format('INSERT INTO public.ctc_registru_serii (carte_id, cheie, istorica) VALUES (%s, ''x'', false)', pg_temp.rd_v('c1')), '42501') THEN
    RAISE EXCEPTION 't_drept FAIL: clientul scrie direct in registru';
  END IF;
  -- anon: niciun drept
  PERFORM set_config('request.jwt.claim.sub', '', true);
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
    PERFORM 1 FROM public.ctc_registru_documente;
    RAISE EXCEPTION 't_drept FAIL: anon citeste registrul';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.fn_ctc_registru_optiuni();
    RAISE EXCEPTION 't_drept FAIL: anon executa fn_ctc_registru_optiuni';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM pg_temp.rd_postgres();
  -- authenticated fara JWT = 42501
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.fn_ctc_registru_emite(gen_random_uuid(), pg_temp.rd_v('c1'), 'p2_pvla', NULL, NULL, NULL, true);
    RAISE EXCEPTION 't_drept FAIL: emitere fara cont logat';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM pg_temp.rd_postgres();
  RAISE NOTICE 'DRY 20270123a t_drept OK';
END $t$;

-- ── t_alocare ──
DO $t$
DECLARE v public.ctc_registru_documente%ROWTYPE; v2 public.ctc_registru_documente%ROWTYPE; v_c uuid := gen_random_uuid(); v_n integer; v_s public.ctc_registru_serii%ROWTYPE;
BEGIN
  -- t_drept a emis deja PVLA nr. 1 pe conducta (serie comuna)
  SELECT * INTO v FROM public.ctc_registru_documente WHERE carte_id = pg_temp.rd_v('c1') AND tip_document = 'pvla' AND numar = 1;
  IF v.id IS NULL OR v.politica <> 'serie_comuna_proiect_volum' OR v.volum <> 'conducta' THEN RAISE EXCEPTION 't_alocare FAIL: PVLA nr. 1 lipseste'; END IF;
  v := pg_temp.rd_emite('ed', 'p1_pvrc_material', true);
  IF v.numar <> 2 OR v.tip_document <> 'pvrc' OR v.stare <> 'tiparit' THEN RAISE EXCEPTION 't_alocare FAIL: PVRC pe seria comuna = % (astepta 2)', v.numar; END IF;
  v := pg_temp.rd_emite('ed', 'p3_pv_rezistenta', true, NULL, 'c1', NULL, pg_temp.rd_v('pt1'));
  IF v.numar <> 3 OR v.tip_document <> 'pv_proba' OR v.proba_id <> pg_temp.rd_v('pt1') THEN RAISE EXCEPTION 't_alocare FAIL: PV proba = % (astepta 3)', v.numar; END IF;
  -- alt volum = alta serie comuna
  v := pg_temp.rd_emite('ed', 'c_pvla', true, NULL, 'c1', pg_temp.rd_v('u1c'));
  IF v.numar <> 1 OR v.volum <> 'constructii' THEN RAISE EXCEPTION 't_alocare FAIL: PVLA constructii = % (astepta 1)', v.numar; END IF;
  -- registrul constructorului (pe proiect, volum NULL) si numerotarea proprie (pe tip)
  v := pg_temp.rd_emite('ed', 'p3_fd_rezistenta', true, NULL, 'c1', NULL, NULL, ARRAY['isc']);
  SELECT * INTO v_s FROM public.ctc_registru_serii WHERE id = v.serie_id;
  IF v.numar <> 1 OR v_s.cheie <> 'constructor' OR v_s.volum IS NOT NULL OR NOT ('isc' = ANY (v.roluri_cerute)) THEN RAISE EXCEPTION 't_alocare FAIL: FD proba'; END IF;
  v := pg_temp.rd_emite('ed', 'p2_tabel_sudura', true);
  v2 := pg_temp.rd_emite('ed', 'p2_buletin_vt', true);
  IF v.numar <> 1 OR v2.numar <> 1 OR v.serie_id = v2.serie_id THEN RAISE EXCEPTION 't_alocare FAIL: numerotarea proprie (tabel %, buletin %)', v.numar, v2.numar; END IF;
  -- fara numar: identitate interna
  v := pg_temp.rd_emite('ed', 'p2_pvv', true);
  IF v.numar IS NOT NULL OR v.serie_id IS NOT NULL OR v.politica <> 'fara_numar' OR v.stare <> 'tiparit' THEN RAISE EXCEPTION 't_alocare FAIL: PVV fara numar'; END IF;
  -- decizie = refuz, oricare ar fi politica
  IF NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p1_decizie_ctc'', NULL, NULL, ARRAY[''ctc'']::text[], true)', pg_temp.rd_v('c1')), '23514') THEN
    RAISE EXCEPTION 't_alocare FAIL: decizia s-a numerotat';
  END IF;
  -- retry cu aceeasi cheie: acelasi document, acelasi numar, nicio serie noua; aceeasi cheie cu alta cerere = CT409
  v := pg_temp.rd_emite('ed', 'p2_pvla', true, v_c);
  SELECT count(*) INTO v_n FROM public.ctc_registru_serii WHERE carte_id = pg_temp.rd_v('c1');
  v2 := pg_temp.rd_emite('ed', 'p2_pvla', true, v_c);
  IF v2.id <> v.id OR v2.numar <> v.numar OR v.numar <> 4 OR (SELECT count(*) FROM public.ctc_registru_serii WHERE carte_id = pg_temp.rd_v('c1')) <> v_n
     OR (SELECT count(*) FROM public.ctc_registru_documente WHERE carte_id = pg_temp.rd_v('c1') AND tip_document = 'pvla' AND volum = 'conducta') <> 2 THEN
    RAISE EXCEPTION 't_alocare FAIL: retry cu aceeasi cheie (% / %, numar % / %)', v.id, v2.id, v.numar, v2.numar;
  END IF;
  IF NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_emite(%L::uuid, %s, ''p2_pvla'', NULL, NULL, NULL, false)', v_c, pg_temp.rd_v('c1')), 'CT409')
     OR NOT pg_temp.rd_refuza('e2', format('SELECT public.fn_ctc_registru_emite(%L::uuid, %s, ''p2_pvla'', NULL, NULL, NULL, true)', v_c, pg_temp.rd_v('c1')), 'CT409') THEN
    RAISE EXCEPTION 't_alocare FAIL: cheia refolosita cu alta cerere / de alt cont';
  END IF;
  -- ciorna -> tipareste: urmatorul numar; a doua tiparire = 23514; retry al tiparirii = acelasi numar
  v := pg_temp.rd_emite('ed', 'p2_pvla', false);
  IF v.stare <> 'ciorna' OR v.numar IS NOT NULL OR v.politica IS NOT NULL THEN RAISE EXCEPTION 't_alocare FAIL: ciorna are numar'; END IF;
  v_c := gen_random_uuid();
  PERFORM pg_temp.rd_ca('ed');
  SELECT * INTO v2 FROM public.fn_ctc_registru_tipareste(v_c, v.id);
  SELECT * INTO v FROM public.fn_ctc_registru_tipareste(v_c, v.id);
  PERFORM pg_temp.rd_postgres();
  IF v2.numar <> 5 OR v.numar <> 5 OR v2.stare <> 'tiparit' THEN RAISE EXCEPTION 't_alocare FAIL: tiparirea ciornei = % / % (astepta 5)', v2.numar, v.numar; END IF;
  IF NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_tipareste(gen_random_uuid(), %s)', v.id), '23514') THEN
    RAISE EXCEPTION 't_alocare FAIL: a doua tiparire';
  END IF;
  -- anularea nu elibereaza numarul
  PERFORM pg_temp.rd_ca('ed');
  PERFORM public.fn_ctc_registru_anuleaza(gen_random_uuid(), v.id, 'DRY anulare');
  PERFORM pg_temp.rd_postgres();
  v := pg_temp.rd_emite('ed', 'p2_pvla', true);
  IF v.numar <> 6 THEN RAISE EXCEPTION 't_alocare FAIL: dupa anulare numarul = % (astepta 6, nu se elibereaza 5)', v.numar; END IF;
  -- numerele seriei comune conducta sunt continue, fara dubluri
  IF (SELECT array_agg(numar ORDER BY numar) FROM public.ctc_registru_documente d JOIN public.ctc_registru_serii s ON s.id = d.serie_id
       WHERE s.carte_id = pg_temp.rd_v('c1') AND s.cheie = 'comuna' AND s.volum = 'conducta' AND d.versiune = 1) IS DISTINCT FROM ARRAY[1, 2, 3, 4, 5, 6] THEN
    RAISE EXCEPTION 't_alocare FAIL: seria comuna conducta nu e 1..6';
  END IF;
  -- politica necunoscut / dezactivat = refuz; serie_pe_tip_proiect = cheie tip:pvla, volum NULL
  PERFORM pg_temp.rd_ca('ed');
  PERFORM public.fn_ctc_config_noua(pg_temp.rd_v('c1'), pg_temp.rd_profil_v1(),
    pg_temp.rd_numerotare('{"pvla": "necunoscut", "pvrc": "dezactivat", "pv_proba": "serie_pe_tip_proiect", "decizie": "serie_pe_tip_proiect"}'), 'DRY politici');
  PERFORM pg_temp.rd_postgres();
  -- decizia ramane refuzata si cand configuratia ii da o politica cu serie (intrebarea 1 din S0 §4, deschisa la owner)
  IF NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p2_pvla'', NULL, NULL, NULL, true)', pg_temp.rd_v('c1')), '23514')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p1_pvrc_material'', NULL, NULL, NULL, true)', pg_temp.rd_v('c1')), '23514')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p1_decizie_rte'', NULL, NULL, ARRAY[''ctc'']::text[], true)', pg_temp.rd_v('c1')), '23514') THEN
    RAISE EXCEPTION 't_alocare FAIL: politica necunoscut / dezactivat / decizia a numerotat';
  END IF;
  v := pg_temp.rd_emite('ed', 'p2_pvla', false);   -- ciorna merge (politica se cere doar la tiparire)
  v := pg_temp.rd_emite('ed', 'p3_pv_etanseitate', true);
  SELECT * INTO v_s FROM public.ctc_registru_serii WHERE id = v.serie_id;
  IF v.numar <> 1 OR v_s.cheie <> 'tip:pv_proba' OR v_s.volum IS NOT NULL OR v_s.tip_document <> 'pv_proba' OR v.politica <> 'serie_pe_tip_proiect' THEN
    RAISE EXCEPTION 't_alocare FAIL: serie_pe_tip_proiect';
  END IF;
  -- intrari straine: pozitie neemisa / atasata, unitate a altei carti, unitate in alt volum, proba altui proiect
  IF NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p1_borderou'', NULL, NULL, NULL, false)', pg_temp.rd_v('c1')), '22023')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p3_diagrama'', NULL, NULL, NULL, false)', pg_temp.rd_v('c1')), '22023')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p2_pvv'', %s, NULL, NULL, false)', pg_temp.rd_v('c1'), pg_temp.rd_v('u2')), '23514')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p2_pvv'', %s, NULL, NULL, false)', pg_temp.rd_v('c1'), pg_temp.rd_v('u1c')), '23514')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p2_pvv'', NULL, %s, NULL, false)', pg_temp.rd_v('c1'), pg_temp.rd_v('pt9')), '23514')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_emite(gen_random_uuid(), %s, ''p2_pvv'', NULL, NULL, ARRAY[''sef'']::text[], false)', pg_temp.rd_v('c1')), '22023')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_emite(NULL, %s, ''p2_pvv'', NULL, NULL, NULL, false)', pg_temp.rd_v('c1')), '22023') THEN
    RAISE EXCEPTION 't_alocare FAIL: intrari straine acceptate';
  END IF;
  RAISE NOTICE 'DRY 20270123a t_alocare OK';
END $t$;

-- ── t_versiuni ──
DO $t$
DECLARE v public.ctc_registru_documente%ROWTYPE; v2 public.ctc_registru_documente%ROWTYPE; v_vechi public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.ctc_registru_documente WHERE carte_id = pg_temp.rd_v('c1') AND tip_document = 'pvrc' AND numar = 2;
  PERFORM pg_temp.rd_ca('ed');
  SELECT * INTO v2 FROM public.fn_ctc_registru_versiune_noua(gen_random_uuid(), v.id, 'DRY corectura cantitate');
  PERFORM pg_temp.rd_postgres();
  SELECT * INTO v_vechi FROM public.ctc_registru_documente WHERE id = v.id;
  IF v2.numar <> 2 OR v2.serie_id <> v.serie_id OR v2.versiune <> 2 OR v2.document_uid <> v.document_uid OR v2.stare <> 'tiparit' OR v2.versiune_precedenta_id <> v.id
     OR v_vechi.stare <> 'anulat' OR v_vechi.motiv_anulare NOT LIKE '%versiunea 2: DRY corectura cantitate' OR v_vechi.anulat_de IS DISTINCT FROM pg_temp.rd_u('ed') THEN
    RAISE EXCEPTION 't_versiuni FAIL: versiunea noua (D13)';
  END IF;
  IF NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_versiune_noua(gen_random_uuid(), %s, ''x'')', v.id), '23514')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_versiune_noua(gen_random_uuid(), %s, ''  '')', v2.id), '22023')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_anuleaza(gen_random_uuid(), %s, NULL)', v2.id), '22023') THEN
    RAISE EXCEPTION 't_versiuni FAIL: versiune pe anulat / motiv gol';
  END IF;
  -- o ciorna nu primeste versiune noua
  v := pg_temp.rd_emite('ed', 'p2_pvv', false);
  IF NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_versiune_noua(gen_random_uuid(), %s, ''x'')', v.id), '23514') THEN
    RAISE EXCEPTION 't_versiuni FAIL: versiune noua pe ciorna';
  END IF;
  -- ciorna se anuleaza (fara numar, seriile neatinse); retry cu aceeasi cheie = acelasi rand (Jakarinos r1 P1)
  DECLARE v_c uuid := gen_random_uuid(); v_a public.ctc_registru_documente%ROWTYPE; v_b public.ctc_registru_documente%ROWTYPE; v_ser text;
  BEGIN
    SELECT string_agg(id || ':' || ultimul_numar, ',' ORDER BY id) INTO v_ser FROM public.ctc_registru_serii WHERE carte_id = pg_temp.rd_v('c1');
    PERFORM pg_temp.rd_ca('ed');
    SELECT * INTO v_a FROM public.fn_ctc_registru_anuleaza(v_c, v.id, 'DRY ciorna gresita');
    SELECT * INTO v_b FROM public.fn_ctc_registru_anuleaza(v_c, v.id, 'DRY ciorna gresita');
    PERFORM pg_temp.rd_postgres();
    IF v_a.stare <> 'anulat' OR v_a.numar IS NOT NULL OR v_a.politica IS NOT NULL OR v_b.id <> v_a.id OR v_b.stare <> 'anulat'
       OR (SELECT string_agg(id || ':' || ultimul_numar, ',' ORDER BY id) FROM public.ctc_registru_serii WHERE carte_id = pg_temp.rd_v('c1')) IS DISTINCT FROM v_ser THEN
      RAISE EXCEPTION 't_versiuni FAIL: anularea ciornei (stare %, numar %, retry %)', v_a.stare, v_a.numar, v_b.id;
    END IF;
  END;
  PERFORM pg_temp.rd_ca('ed');
  PERFORM public.fn_ctc_registru_anuleaza(gen_random_uuid(), v2.id, 'DRY anulare v2');
  PERFORM pg_temp.rd_postgres();
  IF NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_anuleaza(gen_random_uuid(), %s, ''din nou'')', v2.id), '23514') THEN
    RAISE EXCEPTION 't_versiuni FAIL: a doua anulare';
  END IF;
  -- garda: UPDATE / DELETE direct, chiar ca proprietar cu JWT, = 23514 (pe un document VIU tiparit: numarul / seria inghetate); fara JWT = 42501
  SELECT * INTO v FROM public.ctc_registru_documente WHERE carte_id = pg_temp.rd_v('c1') AND tip_document = 'tabel_sudura' AND stare = 'tiparit';
  PERFORM set_config('request.jwt.claim.sub', pg_temp.rd_u('ed')::text, true);
  IF NOT pg_temp.rd_refuza(NULL, format('UPDATE public.ctc_registru_documente SET numar = 99 WHERE id = %s', v.id), '23514')
     OR NOT pg_temp.rd_refuza(NULL, format('UPDATE public.ctc_registru_documente SET carte_id = carte_id, document_uid = gen_random_uuid() WHERE id = %s', v.id), '23514')
     OR NOT pg_temp.rd_refuza(NULL, format('UPDATE public.ctc_registru_documente SET numar = 99 WHERE id = %s', v2.id), '23514')
     OR NOT pg_temp.rd_refuza(NULL, format('UPDATE public.ctc_registru_documente SET stare = ''tiparit'' WHERE id = %s', v2.id), '23514')
     OR NOT pg_temp.rd_refuza(NULL, format('UPDATE public.ctc_registru_serii SET ultimul_numar = 1 WHERE id = %s', v2.serie_id), '23514')
     OR NOT pg_temp.rd_refuza(NULL, format('DELETE FROM public.ctc_registru_documente WHERE id = %s', v2.id), '23514') THEN
    RAISE EXCEPTION 't_versiuni FAIL: garda documentelor / seriilor';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  IF NOT pg_temp.rd_refuza(NULL, format('UPDATE public.ctc_registru_documente SET actualizat_la = now() WHERE id = %s', v2.id), '42501') THEN
    RAISE EXCEPTION 't_versiuni FAIL: scriere fara cont logat';
  END IF;
  RAISE NOTICE 'DRY 20270123a t_versiuni OK';
END $t$;

-- ── t_semnare ──
DO $t$
DECLARE v public.ctc_registru_documente%ROWTYPE; z public.ctc_registru_semnaturi%ROWTYPE; r text; v_n integer; v_cale text; v_c uuid := gen_random_uuid();
BEGIN
  v := pg_temp.rd_emite('ed', 'p2_tabel_sudura', true);   -- roluri cerute: sef_santier
  v := pg_temp.rd_emite('ed', 'p1_pvrc_material', false);  -- ciorna: bifa = 23514
  IF NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), %s, ''ctc'', NULL, ''Ext'', current_date - 1)', v.id), '23514') THEN
    RAISE EXCEPTION 't_semnare FAIL: bifa pe ciorna';
  END IF;
  -- documentul de lucru: PV de proba (ctc, sef_santier, rte, proiectant, diriginte)
  SELECT * INTO v FROM public.ctc_registru_documente WHERE carte_id = pg_temp.rd_v('c1') AND tip_document = 'pv_proba' AND numar = 3;
  IF v.roluri_cerute IS DISTINCT FROM ARRAY['ctc', 'diriginte', 'proiectant', 'rte', 'sef_santier'] THEN RAISE EXCEPTION 't_semnare FAIL: rolurile PV-ului de proba %', v.roluri_cerute; END IF;
  PERFORM pg_temp.rd_ca('ed');
  SELECT * INTO z FROM public.fn_ctc_registru_bifa(v_c, v.id, 'ctc', pg_temp.rd_v('emp')::integer, NULL, current_date - 1);
  IF z.creat_de IS DISTINCT FROM pg_temp.rd_u('ed') OR z.carte_id <> v.carte_id OR (SELECT id FROM public.fn_ctc_registru_bifa(v_c, v.id, 'ctc', pg_temp.rd_v('emp')::integer, NULL, current_date - 1)) <> z.id THEN
    RAISE EXCEPTION 't_semnare FAIL: bifa (provenienta / retry)';
  END IF;
  PERFORM pg_temp.rd_postgres();
  IF NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), %s, ''controlor'', NULL, ''Ext'', current_date)', v.id), '23514')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), %s, ''ctc'', NULL, ''Alt nume'', current_date)', v.id), '23505')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), %s, ''rte'', -5, NULL, current_date)', v.id), '23514')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), %s, ''rte'', %s, ''Si extern'', current_date)', v.id, pg_temp.rd_v('emp')), '22023')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), %s, ''rte'', NULL, ''  '', current_date)', v.id), '22023')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), %s, ''rte'', NULL, ''Ext'', current_date + 3)', v.id), '22023') THEN
    RAISE EXCEPTION 't_semnare FAIL: bife invalide acceptate';
  END IF;
  -- semnat cu roluri lipsa (doar ctc bifat; nici scanul nu e) = 23514
  IF NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_avanseaza(gen_random_uuid(), %s, ''semnat'')', v.id), '23514') THEN
    RAISE EXCEPTION 't_semnare FAIL: semnat cu roluri lipsa';
  END IF;
  PERFORM pg_temp.rd_ca('ed');
  FOREACH r IN ARRAY ARRAY['diriginte', 'proiectant', 'rte', 'sef_santier'] LOOP
    PERFORM public.fn_ctc_registru_bifa(gen_random_uuid(), v.id, r, NULL, 'DRY semnatar ' || r, current_date);
  END LOOP;
  PERFORM pg_temp.rd_postgres();
  -- TOATE bifele puse, fara scan: semnat = 23514 (D14: bifele singure nu ajung, nici scanul singur); scanul: alta cale = 22023, fisier inexistent = 23514
  IF NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_avanseaza(gen_random_uuid(), %s, ''semnat'')', v.id), '23514')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_scan(gen_random_uuid(), %s, ''registru/%s/999999/scan.pdf'')', v.id, pg_temp.rd_v('c1')), '22023')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_scan(gen_random_uuid(), %s, ''registru/%s/%s/lipsa.pdf'')', v.id, pg_temp.rd_v('c1'), v.id), '23514') THEN
    RAISE EXCEPTION 't_semnare FAIL: semnat fara scan / scanul';
  END IF;
  v_cale := 'registru/' || pg_temp.rd_v('c1') || '/' || v.id || '/scan.pdf';
  INSERT INTO storage.objects (bucket_id, name) VALUES ('ctc-documente', v_cale);
  PERFORM pg_temp.rd_ca('ed');
  PERFORM public.fn_ctc_registru_scan(gen_random_uuid(), v.id, v_cale);
  -- o bifa retrasa nu conteaza: rte retras -> semnat = 23514
  SELECT * INTO z FROM public.ctc_registru_semnaturi WHERE document_id = v.id AND rol = 'rte';
  PERFORM public.fn_ctc_registru_bifa_retrage(gen_random_uuid(), z.id, 'DRY semnatar gresit');
  PERFORM pg_temp.rd_postgres();
  IF NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_avanseaza(gen_random_uuid(), %s, ''semnat'')', v.id), '23514')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_bifa_retrage(gen_random_uuid(), %s, ''din nou'')', z.id), '23514')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_avanseaza(gen_random_uuid(), %s, ''in_carte'')', v.id), '23514') THEN
    RAISE EXCEPTION 't_semnare FAIL: semnat cu bifa retrasa / tiparit -> in_carte';
  END IF;
  PERFORM pg_temp.rd_ca('ed');
  PERFORM public.fn_ctc_registru_bifa(gen_random_uuid(), v.id, 'rte', NULL, 'DRY RTE corect', current_date);
  SELECT * INTO v FROM public.fn_ctc_registru_avanseaza(gen_random_uuid(), v.id, 'semnat');
  PERFORM pg_temp.rd_postgres();
  IF v.stare <> 'semnat' OR v.sursa_fisier <> v_cale THEN RAISE EXCEPTION 't_semnare FAIL: semnarea'; END IF;
  IF NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), %s, ''isc'', NULL, ''x'', current_date)', v.id), '23514')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_bifa_retrage(gen_random_uuid(), (SELECT id FROM public.ctc_registru_semnaturi WHERE document_id = %s AND rol = ''ctc''), ''x'')', v.id), '23514')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_scan(gen_random_uuid(), %s, %L)', v.id, v_cale), '23514') THEN
    RAISE EXCEPTION 't_semnare FAIL: schimbari dupa semnare';
  END IF;
  PERFORM pg_temp.rd_ca('ed');
  SELECT * INTO v FROM public.fn_ctc_registru_avanseaza(gen_random_uuid(), v.id, 'in_carte');
  SELECT cardinality(roluri_lipsa), bife_active INTO v_n, z.id FROM public.v_ctc_registru WHERE id = v.id;
  PERFORM pg_temp.rd_postgres();
  IF v.stare <> 'in_carte' OR v_n <> 0 OR z.id <> 5 THEN RAISE EXCEPTION 't_semnare FAIL: in carte / view (lipsa %, bife %)', v_n, z.id; END IF;
  PERFORM set_config('dry.doc_semnat', v.id::text, true);
  RAISE NOTICE 'DRY 20270123a t_semnare OK';
END $t$;

-- ── t_istoric ──
DO $t$
DECLARE s public.ctc_registru_serii%ROWTYPE; a public.ctc_registru_documente%ROWTYPE; b public.ctc_registru_documente%ROWTYPE; c public.ctc_registru_documente%ROWTYPE;
        v_ca boolean; v_cb boolean; v_cc boolean; v_n integer;
BEGIN
  PERFORM pg_temp.rd_ca('ed');
  SELECT * INTO s FROM public.fn_ctc_registru_serie_istorica(gen_random_uuid(), pg_temp.rd_v('c1'), 'conducta', 'E', 'DRY seria comuna istorica, sufixul E');
  PERFORM pg_temp.rd_postgres();
  IF NOT s.istorica OR s.cheie <> 'istorica:E' OR s.confirmata_de IS DISTINCT FROM pg_temp.rd_u('ed') OR s.confirmata_la IS NULL THEN RAISE EXCEPTION 't_istoric FAIL: seria'; END IF;
  IF NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_serie_istorica(gen_random_uuid(), %s, ''conducta'', ''E'', ''alta'')', pg_temp.rd_v('c1')), '23505')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_serie_istorica(gen_random_uuid(), %s, ''fibra_optica'', ''F'', ''x'')', pg_temp.rd_v('c1')), '23514')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_serie_istorica(gen_random_uuid(), %s, ''conducta'', ''E;x'', ''x'')', pg_temp.rd_v('c1')), '22023') THEN
    RAISE EXCEPTION 't_istoric FAIL: serie dubla / volum in afara configuratiei / eticheta invalida';
  END IF;
  PERFORM pg_temp.rd_ca('ed');
  SELECT * INTO a FROM public.fn_ctc_registru_import_istoric(gen_random_uuid(), s.id, 'p2_pvla', NULL, NULL, '12E', '12');
  SELECT * INTO b FROM public.fn_ctc_registru_import_istoric(gen_random_uuid(), s.id, 'p3_pv_rezistenta', NULL, NULL, '12 E', '12');
  SELECT * INTO c FROM public.fn_ctc_registru_import_istoric(gen_random_uuid(), s.id, 'p2_pvla', NULL, NULL, '13E', '13');
  SELECT coliziune_istorica INTO v_ca FROM public.v_ctc_registru WHERE id = a.id;
  SELECT coliziune_istorica INTO v_cb FROM public.v_ctc_registru WHERE id = b.id;
  SELECT coliziune_istorica INTO v_cc FROM public.v_ctc_registru WHERE id = c.id;
  PERFORM pg_temp.rd_postgres();
  IF a.numar IS NOT NULL OR a.numar_tiparit <> '12E' OR a.stare <> 'tiparit' OR a.origine <> 'import_istoric' OR b.numar_tiparit <> '12 E'
     OR NOT v_ca OR NOT v_cb OR v_cc THEN
    RAISE EXCEPTION 't_istoric FAIL: importul / coliziunea (% % %)', v_ca, v_cb, v_cc;
  END IF;
  -- versiunea noua a importului nu e coliziune (acelasi document); anularea celuilalt scoate coliziunea
  PERFORM pg_temp.rd_ca('ed');
  SELECT * INTO a FROM public.fn_ctc_registru_versiune_noua(gen_random_uuid(), a.id, 'DRY corectura import');
  PERFORM public.fn_ctc_registru_anuleaza(gen_random_uuid(), b.id, 'DRY dublura confirmata');
  SELECT coliziune_istorica INTO v_ca FROM public.v_ctc_registru WHERE id = a.id;
  SELECT count(*) INTO v_n FROM public.v_ctc_registru WHERE serie_id = s.id AND coliziune_istorica;
  PERFORM pg_temp.rd_postgres();
  IF v_ca OR v_n <> 0 OR a.numar_tiparit <> '12E' OR a.versiune <> 2 THEN RAISE EXCEPTION 't_istoric FAIL: dupa versiune / anulare (coliziune %, %)', v_ca, v_n; END IF;
  -- import pe o serie ne-istorica = 23514; pozitia altui volum = 22023; numar gol = 22023
  IF NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_import_istoric(gen_random_uuid(), (SELECT min(id) FROM public.ctc_registru_serii WHERE carte_id = %s AND NOT istorica), ''p2_pvla'', NULL, NULL, ''1'', ''1'')', pg_temp.rd_v('c1')), '23514')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_import_istoric(gen_random_uuid(), %s, ''c_pvla'', NULL, NULL, ''1C'', ''1'')', s.id), '22023')
     OR NOT pg_temp.rd_refuza('ed', format('SELECT public.fn_ctc_registru_import_istoric(gen_random_uuid(), %s, ''p2_pvla'', NULL, NULL, '' '', ''1'')', s.id), '22023') THEN
    RAISE EXCEPTION 't_istoric FAIL: import invalid acceptat';
  END IF;
  RAISE NOTICE 'DRY 20270123a t_istoric OK';
END $t$;

-- ── t_surse ──
DO $t$
DECLARE d record; v_id bigint; v_tip public.ctc_registru_documente%ROWTYPE;
BEGIN
  -- buletinul confirmat al proiectului, de MP-ul lui (u_ed): calea si bucket-ul le pune serverul (clientul cerea alt bucket / alta cale)
  PERFORM pg_temp.rd_ca('ed');
  INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, fisier_path, referinta_id)
  VALUES (pg_temp.rd_v('c1'), 'NDT', 'DRY raport', 10, 'buletin_ndt', 'izo-ndt', 'alt/drum.pdf', pg_temp.rd_v('b1')) RETURNING id INTO v_id;
  SELECT * INTO d FROM public.ctc_documente_carte WHERE id = v_id;
  PERFORM pg_temp.rd_postgres();
  IF d.fisier_path <> pg_temp.rd_v('p1') || '/' || pg_temp.rd_v('t1') || '/dry1.pdf' OR d.fisier_bucket <> 'izo-ndt' OR d.fisier_nume <> 'dry1.pdf' THEN
    RAISE EXCEPTION 't_surse FAIL: calea buletinului nu e cea din sursa (%)', d.fisier_path;
  END IF;
  -- mutarea legaturii pe buletinul altui proiect = 42501; pe ciorna = 23514
  IF NOT pg_temp.rd_refuza('ed', format('UPDATE public.ctc_documente_carte SET referinta_id = %s WHERE id = %s', pg_temp.rd_v('b9'), v_id), '42501')
     OR NOT pg_temp.rd_refuza('ed', format('UPDATE public.ctc_documente_carte SET referinta_id = %s WHERE id = %s', pg_temp.rd_v('b2'), v_id), '23514') THEN
    RAISE EXCEPTION 't_surse FAIL: legarea buletinului altui proiect / a unei ciorne';
  END IF;
  -- calea nu se poate schimba de client: UPDATE pe fisier_path = recalculata din sursa
  PERFORM pg_temp.rd_ca('ed');
  UPDATE public.ctc_documente_carte SET fisier_path = 'alt/drum.pdf' WHERE id = v_id;
  SELECT * INTO d FROM public.ctc_documente_carte WHERE id = v_id;
  PERFORM pg_temp.rd_postgres();
  IF d.fisier_path = 'alt/drum.pdf' THEN RAISE EXCEPTION 't_surse FAIL: clientul a schimbat calea buletinului'; END IF;
  -- u_e2 (editor CTC, dar nu MP: fara drept pe buletine) = 42501; u_fl (doar steagul vechi) = 42501 pe orice sursa noua
  IF NOT pg_temp.rd_refuza('e2', format('INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (%s, ''NDT'', ''x'', 11, ''buletin_ndt'', ''izo-ndt'', %s)', pg_temp.rd_v('c1'), pg_temp.rd_v('b1')), '42501')
     OR NOT pg_temp.rd_refuza('fl', format('INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (%s, ''Probe'', ''x'', 12, ''probe'', ''executie-contracte'', %s)', pg_temp.rd_v('c1'), pg_temp.rd_v('pp1')), '42501') THEN
    RAISE EXCEPTION 't_surse FAIL: sursa noua fara drept';
  END IF;
  -- proba de presiune: cu fisier ok (calea din sursa), fara fisier = 23514, alt proiect = 42501
  PERFORM pg_temp.rd_ca('e2');
  INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id)
  VALUES (pg_temp.rd_v('c1'), 'Probe', 'DRY PV proba', 20, 'probe', 'executie-contracte', pg_temp.rd_v('pp1')) RETURNING id INTO v_id;
  SELECT * INTO d FROM public.ctc_documente_carte WHERE id = v_id;
  PERFORM pg_temp.rd_postgres();
  IF d.fisier_path <> 'probe-presiune/' || pg_temp.rd_v('p1') || '/dry_p1.pdf' THEN RAISE EXCEPTION 't_surse FAIL: calea probei (%)', d.fisier_path; END IF;
  IF NOT pg_temp.rd_refuza('e2', format('INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (%s, ''Probe'', ''x'', 21, ''probe'', ''executie-contracte'', %s)', pg_temp.rd_v('c1'), pg_temp.rd_v('pp0')), '23514')
     OR NOT pg_temp.rd_refuza('e2', format('INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (%s, ''Probe'', ''x'', 22, ''probe'', ''executie-contracte'', %s)', pg_temp.rd_v('c1'), pg_temp.rd_v('pp9')), '42501') THEN
    RAISE EXCEPTION 't_surse FAIL: proba fara fisier / a altui proiect';
  END IF;
  -- documentul registrului: semnat / in carte ok (calea = scanul); tiparit = 23514; al altei carti = 42501
  PERFORM pg_temp.rd_ca('e2');
  INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id)
  VALUES (pg_temp.rd_v('c1'), 'Probe', 'DRY PV proba generat', 30, 'registru', 'ctc-documente', pg_temp.rd_v('doc_semnat')) RETURNING id INTO v_id;
  SELECT * INTO d FROM public.ctc_documente_carte WHERE id = v_id;
  PERFORM pg_temp.rd_postgres();
  IF d.fisier_path <> 'registru/' || pg_temp.rd_v('c1') || '/' || pg_temp.rd_v('doc_semnat') || '/scan.pdf' OR d.fisier_nume NOT LIKE 'pv_proba nr. 3 v1%' THEN
    RAISE EXCEPTION 't_surse FAIL: documentul registrului (% / %)', d.fisier_path, d.fisier_nume;
  END IF;
  SELECT * INTO v_tip FROM public.ctc_registru_documente WHERE carte_id = pg_temp.rd_v('c1') AND stare = 'tiparit' ORDER BY id LIMIT 1;
  IF NOT pg_temp.rd_refuza('e2', format('INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (%s, ''x'', ''x'', 31, ''registru'', ''ctc-documente'', %s)', pg_temp.rd_v('c1'), v_tip.id), '23514')
     OR NOT pg_temp.rd_refuza('e2', format('INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (%s, ''x'', ''x'', 32, ''registru'', ''ctc-documente'', %s)', pg_temp.rd_v('c2'), pg_temp.rd_v('doc_semnat')), '42501') THEN
    RAISE EXCEPTION 't_surse FAIL: document din registru tiparit / al altei carti';
  END IF;
  -- sursele vechi neatinse: upload cu fisier propriu (u_fl, doar steagul vechi, ca azi); referinta pe upload = 23514 (CHECK)
  PERFORM pg_temp.rd_ca('fl');
  INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, fisier_path) VALUES (pg_temp.rd_v('c1'), 'x', 'DRY upload', 40, 'c/upload.pdf') RETURNING id INTO v_id;
  SELECT * INTO d FROM public.ctc_documente_carte WHERE id = v_id;
  PERFORM pg_temp.rd_postgres();
  IF d.sursa <> 'upload' OR d.fisier_bucket <> 'ctc-documente' OR d.fisier_path <> 'c/upload.pdf' OR d.referinta_id IS NOT NULL THEN RAISE EXCEPTION 't_surse FAIL: upload-ul vechi'; END IF;
  IF NOT pg_temp.rd_refuza('fl', format('UPDATE public.ctc_documente_carte SET referinta_id = 1 WHERE id = %s', v_id), '23514')
     OR NOT pg_temp.rd_refuza('fl', format('UPDATE public.ctc_documente_carte SET fisier_bucket = ''izo-ndt'' WHERE id = %s', v_id), '23514') THEN
    RAISE EXCEPTION 't_surse FAIL: referinta / bucket strain pe upload';
  END IF;
  -- protectia randurilor pe sursele noi (Jakarinos r1 P1 / P2): contul doar cu steagul vechi nu le vede (politica RESTRICTIVE) si nu le poate
  -- schimba / sterge (0 randuri); viewer-ul CTC cu steag le vede, dar orice scriere = 42501; editorul le intoarce pe o sursa veche cu payload-ul
  -- EXACT al ecranului vechi (src/ctc/ctcDb.js scoateFisier) si serverul goleste referinta
  DECLARE v_leg bigint; v_n integer; v_reg bigint;
  BEGIN
    SELECT id INTO v_leg FROM public.ctc_documente_carte WHERE carte_id = pg_temp.rd_v('c1') AND sursa = 'probe' ORDER BY id LIMIT 1;
    SELECT id INTO v_reg FROM public.ctc_documente_carte WHERE carte_id = pg_temp.rd_v('c1') AND sursa = 'registru' ORDER BY id LIMIT 1;
    PERFORM pg_temp.rd_ca('fl');
    SELECT count(*) INTO v_n FROM public.ctc_documente_carte WHERE carte_id = pg_temp.rd_v('c1') AND sursa NOT IN ('upload', 'arhiva_comenzi');
    IF v_n <> 0 THEN RAISE EXCEPTION 't_surse FAIL: contul doar cu steagul vede % randuri pe sursele noi', v_n; END IF;
    UPDATE public.ctc_documente_carte SET status = 'verificat' WHERE id = v_leg;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 0 THEN RAISE EXCEPTION 't_surse FAIL: contul doar cu steagul a modificat un rand pe o sursa noua'; END IF;
    DELETE FROM public.ctc_documente_carte WHERE id = v_leg;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 0 THEN RAISE EXCEPTION 't_surse FAIL: contul doar cu steagul a sters un rand pe o sursa noua'; END IF;
    PERFORM pg_temp.rd_postgres();
    PERFORM pg_temp.rd_ca('vw');
    SELECT count(*) INTO v_n FROM public.ctc_documente_carte WHERE id = v_leg;
    PERFORM pg_temp.rd_postgres();
    IF v_n <> 1 THEN RAISE EXCEPTION 't_surse FAIL: viewer-ul CTC nu vede legatura'; END IF;
    IF NOT pg_temp.rd_refuza('vw', format('UPDATE public.ctc_documente_carte SET status = ''verificat'' WHERE id = %s', v_leg), '42501')
       OR NOT pg_temp.rd_refuza('vw', format('DELETE FROM public.ctc_documente_carte WHERE id = %s', v_leg), '42501') THEN
      RAISE EXCEPTION 't_surse FAIL: viewer-ul a scris pe o legatura';
    END IF;
    -- editorul: o schimbare doar de metadate pastreaza legatura; „scoate fisierul” (payload-ul vechi) o intoarce pe upload, cu referinta golita
    PERFORM pg_temp.rd_ca('ed');
    UPDATE public.ctc_documente_carte SET status = 'verificat', observatii = 'DRY verificat' WHERE id = v_reg;
    UPDATE public.ctc_documente_carte SET fisier_path = NULL, fisier_nume = NULL, fisier_size_bytes = NULL, cfd_id = NULL, sursa = 'upload', fisier_bucket = 'ctc-documente',
      nr_pagini = NULL, nr_pagina_start = NULL, nr_pagina_end = NULL, status = 'lipsa', verificat_de = NULL, verificat_la = NULL, uploadat_de = NULL, uploadat_la = NULL
     WHERE id = v_leg;
    PERFORM pg_temp.rd_postgres();
    IF (SELECT sursa || '|' || coalesce(referinta_id::text, '-') || '|' || coalesce(fisier_path, '-') FROM public.ctc_documente_carte WHERE id = v_leg) <> 'upload|-|-'
       OR (SELECT sursa || '|' || status || '|' || (fisier_path LIKE 'registru/%')::text FROM public.ctc_documente_carte WHERE id = v_reg) <> 'registru|verificat|true' THEN
      RAISE EXCEPTION 't_surse FAIL: scoaterea fisierului / schimbarea de metadate pe o legatura';
    END IF;
  END;
  -- cartea fara configuratie: legarea unei surse noi = 23514 (proiectul cartii nu e inca inghetat)
  IF NOT pg_temp.rd_refuza('ed', format('INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (%s, ''P'', ''x'', 70, ''probe'', ''executie-contracte'', %s)', pg_temp.rd_v('c3'), pg_temp.rd_v('pp3')), '23514') THEN
    RAISE EXCEPTION 't_surse FAIL: legare pe o carte fara configuratie';
  END IF;
  RAISE NOTICE 'DRY 20270123a t_surse OK';
END $t$;

DO $t$ BEGIN RAISE NOTICE 'DRY 20270123a TOTUL OK'; END $t$;
ROLLBACK;
