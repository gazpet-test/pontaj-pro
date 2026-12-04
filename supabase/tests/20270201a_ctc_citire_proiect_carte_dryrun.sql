-- DRY 20270201a_ctc_citire_proiect_carte: se ruleaza DUPA 20270201a, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_ctc_citire_proiect_local.mjs). Nimic nu ramane scris. NU pe productie.
-- Conturi, proiecte, carti, configuratii, unitati, randuri PCCVI, documente de registru, surse, subtraversari, coloane PCCVI SINTETICE (create aici).
-- Conturile (modulul ctc editor + steagul vechi can_access_ctc, in afara de nf): ed = NErestrans in Executie (ca owner-ul / contul fara restrictii:
--   neschimbat); rs = restrans la P2 (viewer); rv = restrans la P1 + P2, caruia i se ia P1 in timpul testelor; rn = restrans DOAR la P3 (proiect fara
--   carte): nu citeste nimic; nf = modulul ctc FARA steagul vechi, restrans la P2 (citirea nu depinde de steag).
-- Fiecare pas ruleaza ca rolul authenticated cu JWT-ul contului (ambele surse), verificat la fiecare pas: auth.uid(), current_user, rol fara BYPASSRLS.
-- Valorile asteptate vin din contract (antetul migrarii), scrise de mana aici (L25).
--   t_regresie   ed scrie pe c1 / c2 / c0 (configuratie, unitati, PCCVI + confirmare, registru, bife, serie istorica, sursa „registru”, subtraversare,
--                coloane PCCVI); ed CITESTE tot (cele 9 tabele, vederea, jurnalul) ca postgres; rs / nf citesc pe c2 EXACT ce vede postgres (ca azi)
--   t_citire     rs / nf pe c1 si c0 = NIMIC in cele 8 tabele S0a / S0b, sursele noi, vedere; rn (restrans la P3) = nimic nicaieri; jurnalul cheilor
--                lui rv: cheile cu rezultat pe c1 dispar cand i se ia P1, cele pe c2 raman; fn_ctc_carte_citire fara oracol (inexistent = alt proiect)
--   t_acces_luat acces luat intre doua citiri ale aceleiasi tranzactii: rv vede c1, i se ia P1, la urmatoarea citire nu mai vede nimic (fara cache)
--   t_garda      garda surselor: rs nu leaga / muta pe c1 (BEFORE); acces luat DUPA garda BEFORE (trigger de rand „a0” de proba, care ruleaza inaintea
--                celor de instructiune) = 42501 la sfarsitul instructiunii (inserare / stergere / metadate), nimic scris; o instructiune pe DOUA randuri
--                (c1 + c2) in care accesul la c1 dispare abia la al doilea rand = 42501 (verificarea vede toate randurile odata); martor fara injectie = ok;
--                o schimbare doar de metadate pe un rand legat = ok (fara dreptul pe sursa reverificat)
--   t_s6         subtraversarile: reincercarea cu aceeasi cheie dupa acces luat = 42501 (nu rezultatul vechi); accesul repus = acelasi rezultat; acces
--                luat DUPA scriere (trigger de proba pe ctc_subtraversari) = 42501 la FINAL, nimic scris
--   t_s4a        coloanele PCCVI: reincercarea cu cheia primei salvari dupa o salvare noua a altui cont = randul PRIMEI salvari (v1, nu v2); acces luat
--                dupa scriere = 42501 la FINAL; reincercarea dupa acces luat = 42501
--   (incadrarea) salvarea S6 cu versiune veche, anularea unei subtraversari deja anulate, coloanele cu versiune veche: martor = raspunsul diferentiat
--                (40001 „acum vN” / 23514); acces luat dupa ultima verificare de dinaintea lock-ului = EXACT 42501 + mesajul generic (injectie pe functia
--                de acces, in SAVEPOINT intors la final; fara notificare noua: un esec opreste dry-run-ul)
-- FIXTURI: coloanele si constrangerile PRODUCTIEI cunoscute (profiles.role explicit, app_modules, cod_intern UNIQUE, storage.objects pe ctc-documente).
--   Daca pe clona apare alta constrangere, se completeaza DOAR blocul FIXTURI.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $fix$
DECLARE u uuid; v_p1 bigint; v_p2 bigint; v_p3 bigint; v_x bigint;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'DRY 20270201a PRECONDITIE: se ruleaza ca postgres (acum %)', current_user; END IF;
  IF nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL OR nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'DRY 20270201a PRECONDITIE: sesiune proaspata (fara JWT setat inainte)';
  END IF;
  IF to_regprocedure('public.fn_ctc_carte_citire(bigint)') IS NULL
     OR (SELECT count(*) FROM pg_trigger WHERE tgname LIKE 'trg\_ctc\_doc\_sursa\_garda\_final\_%' AND tgrelid = 'public.ctc_documente_carte'::regclass) <> 3 THEN
    RAISE EXCEPTION 't_regresie FAIL: migrarea 20270201a nu e aplicata (fn_ctc_carte_citire / trigger-ele de la sfarsitul instructiunii lipsesc)';
  END IF;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true), ('executie', NULL, 'Executie', true, true)
    ON CONFLICT (key) DO NOTHING;
  FOREACH u IN ARRAY ARRAY['f0000000-0000-4000-8000-0000000201a1'::uuid, 'f0000000-0000-4000-8000-0000000201a2'::uuid, 'f0000000-0000-4000-8000-0000000201a3'::uuid,
                           'f0000000-0000-4000-8000-0000000201a4'::uuid, 'f0000000-0000-4000-8000-0000000201a5'::uuid] LOOP
    INSERT INTO auth.users (id) VALUES (u) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.profiles (id, is_owner, role, can_access_ctc, employee_id) VALUES (u, false, 'teren', u <> 'f0000000-0000-4000-8000-0000000201a5'::uuid, NULL)
      ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES (u, 'ctc', 'editor');
  END LOOP;
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-CIT-P1', 'DRY CITIRE PROIECT UNU') RETURNING id INTO v_p1;
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-CIT-P2', 'DRY CITIRE PROIECT DOI') RETURNING id INTO v_p2;
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-CIT-P3', 'DRY CITIRE PROIECT TREI') RETURNING id INTO v_p3;
  PERFORM set_config('dry.p1', v_p1::text, true); PERFORM set_config('dry.p2', v_p2::text, true); PERFORM set_config('dry.p3', v_p3::text, true);
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('f0000000-0000-4000-8000-0000000201a2', v_p2, 'viewer'),
    ('f0000000-0000-4000-8000-0000000201a3', v_p1, 'viewer'), ('f0000000-0000-4000-8000-0000000201a3', v_p2, 'viewer'),
    ('f0000000-0000-4000-8000-0000000201a4', v_p3, 'viewer'), ('f0000000-0000-4000-8000-0000000201a5', v_p2, 'viewer');
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p1, 'DRY CITIRE carte unu') RETURNING id INTO v_x; PERFORM set_config('dry.c1', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p2, 'DRY CITIRE carte doi') RETURNING id INTO v_x; PERFORM set_config('dry.c2', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (NULL, 'DRY CITIRE carte fara proiect') RETURNING id INTO v_x; PERFORM set_config('dry.c0', v_x::text, true);
  RAISE NOTICE 'DRY 20270201a fixturi ok: P1 %, P2 %, P3 %', v_p1, v_p2, v_p3;
END $fix$;

CREATE FUNCTION pg_temp.dr_v(k text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT current_setting('dry.' || k)::bigint $f$;
CREATE FUNCTION pg_temp.dr_u(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE k WHEN 'ed' THEN 'f0000000-0000-4000-8000-0000000201a1' WHEN 'rs' THEN 'f0000000-0000-4000-8000-0000000201a2'
                WHEN 'rv' THEN 'f0000000-0000-4000-8000-0000000201a3' WHEN 'rn' THEN 'f0000000-0000-4000-8000-0000000201a4'
                WHEN 'nf' THEN 'f0000000-0000-4000-8000-0000000201a5' END::uuid $f$;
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
CREATE FUNCTION pg_temp.dr_cere(bloc text, k text, sql text, cod text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v text := pg_temp.dr_rez(k, sql);
BEGIN
  IF (cod = 'ok' AND v <> 'ok') OR (cod <> 'ok' AND v NOT LIKE cod || ':%') THEN
    RAISE EXCEPTION '% FAIL: % a dat „%” (astepta %) la: %', bloc, k, v, cod, left(sql, 220);
  END IF;
  RETURN v;
END $f$;
-- cate randuri vede contul k pe cartea c, pe fiecare suprafata de citire (json {tabel: n}); ca postgres (k = NULL) = tot
CREATE FUNCTION pg_temp.dr_vede(k text, c bigint) RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE v jsonb;
BEGIN
  IF k IS NOT NULL THEN PERFORM pg_temp.dr_ca(k); END IF;
  SELECT jsonb_build_object(
    'configuratii', (SELECT count(*) FROM public.ctc_carte_configuratii x WHERE x.carte_id = c),
    'unitati', (SELECT count(*) FROM public.ctc_carte_unitati x WHERE x.carte_id = c),
    'pccvi', (SELECT count(*) FROM public.ctc_pccvi_randuri x WHERE x.carte_id = c),
    'confirmari', (SELECT count(*) FROM public.ctc_pccvi_confirmari x WHERE x.carte_id = c),
    'serii', (SELECT count(*) FROM public.ctc_registru_serii x WHERE x.carte_id = c),
    'documente', (SELECT count(*) FROM public.ctc_registru_documente x WHERE x.carte_id = c),
    'semnaturi', (SELECT count(*) FROM public.ctc_registru_semnaturi x WHERE x.carte_id = c),
    'registru_vedere', (SELECT count(*) FROM public.v_ctc_registru x WHERE x.carte_id = c),
    'surse_noi', (SELECT count(*) FROM public.ctc_documente_carte x WHERE x.carte_id = c AND x.sursa NOT IN ('upload', 'arhiva_comenzi')),
    'surse_vechi', (SELECT count(*) FROM public.ctc_documente_carte x WHERE x.carte_id = c AND x.sursa IN ('upload', 'arhiva_comenzi')),
    -- vederea filtrează în definiție (nu prin RLS): pentru postgres (fără cont) „tot” = cartea există
    'schelet', CASE WHEN k IS NULL THEN (SELECT count(*) FROM public.ctc_carti x WHERE x.id = c)
                    ELSE (SELECT count(*) FROM public.v_ctc_carte_schelet x WHERE x.carte_id = c) END) INTO v;
  IF k IS NOT NULL THEN PERFORM pg_temp.dr_postgres(); END IF;
  RETURN v;
END $f$;
-- toate randurile scrise pe cartile sintetice + cheile conturilor (vazute ca postgres): „nimic scris” = amprenta neschimbata
CREATE FUNCTION pg_temp.dr_amprenta() RETURNS text LANGUAGE sql STABLE AS $f$
  WITH c AS (SELECT unnest(ARRAY[pg_temp.dr_v('c1'), pg_temp.dr_v('c2'), pg_temp.dr_v('c0')]) AS id)
  SELECT md5(concat_ws('#',
    (SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.id) FROM public.ctc_documente_carte x WHERE x.carte_id IN (SELECT id FROM c)),
    (SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.id) FROM public.ctc_subtraversari x WHERE x.carte_id IN (SELECT id FROM c)),
    (SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.cheie) FROM public.ctc_subtraversari_intentii x WHERE x.creat_de IN (pg_temp.dr_u('rs'), pg_temp.dr_u('rv'))),
    (SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.rand_id) FROM public.ctc_pccvi_coloane x WHERE x.carte_id IN (SELECT id FROM c)),
    (SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.cheie) FROM public.ctc_pvla_intentii x WHERE x.creat_de IN (pg_temp.dr_u('rs'), pg_temp.dr_u('rv')))))
$f$;
CREATE FUNCTION pg_temp.dr_setari() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT jsonb_build_object(
    'plansa_pvla', 'plansa_unitatii', 'forma_tabel_sudura', 'grupat_pe_echipe', 'locul_probelor', 'intercalate', 'cuplari_dupa_proba_finala', 'da',
    'inchidere_dupa_proba_finala', 'da', 'locul_etalonarilor', 'langa_proba', 'isc_pe_fd', 'dupa_program_avizat', 'informare_autoritati', 'ceruta',
    'pachet_proba', 'cerut', 'pachet_lansare', 'cerut',
    'numerotare', jsonb_build_object('pvrc', 'serie_comuna_proiect_volum', 'pvla', 'serie_comuna_proiect_volum', 'pv_proba', 'serie_comuna_proiect_volum',
                                     'fd_proba', 'registrul_constructorului', 'pvv', 'fara_numar', 'tabel_sudura', 'numerotare_proprie',
                                     'buletin_vt', 'numerotare_proprie', 'decizie', 'dezactivat'),
    'volume', '["conducta"]'::jsonb)
$f$;
CREATE FUNCTION pg_temp.dr_profil() RETURNS bigint LANGUAGE sql STABLE AS $f$
  SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1 $f$;
-- salvarea unei subtraversari noi (cheia, cartea, codul): toate celelalte campuri „necunoscut” / lipsa
CREATE FUNCTION pg_temp.dr_sub(k text, c bigint, cod text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT format('SELECT to_jsonb(x) FROM public.fn_ctc_subtraversare_salveaza(%L::uuid, %s, NULL, NULL, %L, ''DRY subtraversare'', NULL, NULL, NULL, NULL, NULL, ''necunoscut'', NULL, ''necunoscut'', NULL, ''planificat'', NULL, NULL, NULL) x', k, c, cod)
$f$;
CREATE FUNCTION pg_temp.dr_col(k text, r bigint, v integer, gran text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT format('SELECT to_jsonb(x) FROM public.fn_ctc_pccvi_coloane_salveaza(%L::uuid, %s, %s, %L::jsonb) x', k, r, coalesce(v::text, 'NULL'),
    jsonb_build_object('formular', '["pvla"]'::jsonb, 'semnatari', '["B", "E"]'::jsonb, 'sondaj_proiectant', 'nu', 'isc_participa', 'nu', 'granularitate', gran, 'bm_cerute', NULL))
$f$;
GRANT EXECUTE ON FUNCTION pg_temp.dr_v(text), pg_temp.dr_u(text), pg_temp.dr_ca(text), pg_temp.dr_postgres(), pg_temp.dr_setari(), pg_temp.dr_profil() TO authenticated;

-- ── t_regresie (si pregatirea): ed nerestrans scrie si citeste tot; rs / nf citesc c2 exact ca postgres ──
DO $t$
DECLARE v_id bigint; d public.ctc_registru_documente%ROWTYPE; r text; v_cale text; c bigint; v jsonb;
BEGIN
  PERFORM pg_temp.dr_ca('ed');
  FOREACH c IN ARRAY ARRAY[pg_temp.dr_v('c1'), pg_temp.dr_v('c2'), pg_temp.dr_v('c0')] LOOP
    PERFORM public.fn_ctc_config_noua(c, pg_temp.dr_profil(), pg_temp.dr_setari(), 'DRY 20270201a config');
    PERFORM public.fn_ctc_unitate_adauga(c, 'robinet', 'DRY-CIT-R' || c, 'robinet dry', 'conducta', 'fara_km', NULL, NULL, NULL, NULL, NULL);
    PERFORM public.fn_ctc_pccvi_rand_salveaza(c, '1.1', 'alta', 'DRY rand PCCVI', false, NULL, 'confirmat');
    PERFORM public.fn_ctc_pccvi_confirma(c, 'DRY confirmare ed');
    SELECT * INTO d FROM public.fn_ctc_registru_emite(gen_random_uuid(), c, 'p2_pvla', NULL, NULL, NULL, true);
    PERFORM set_config('dry.d_' || c, d.id::text, true);
    PERFORM public.fn_ctc_registru_bifa(gen_random_uuid(), d.id, x, NULL, 'DRY semnatar ' || x, current_date) FROM unnest(d.roluri_cerute) x;
    v_cale := 'registru/' || c || '/' || d.id || '/scan.pdf';
    PERFORM pg_temp.dr_postgres();
    INSERT INTO storage.objects (bucket_id, name) VALUES ('ctc-documente', v_cale);
    PERFORM pg_temp.dr_ca('ed');
    PERFORM public.fn_ctc_registru_scan(gen_random_uuid(), d.id, v_cale);
    PERFORM public.fn_ctc_registru_avanseaza(gen_random_uuid(), d.id, 'semnat');
    PERFORM public.fn_ctc_registru_serie_istorica(gen_random_uuid(), c, 'conducta', 'A', 'DRY seria istorica A');
    -- sursa „registru” legata de ed (nerestrans), ca azi + o sursa veche (upload)
    INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id)
    VALUES (c, 'PVLA', 'DRY PVLA semnat', 900, 'registru', 'ctc-documente', d.id);
    INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine) VALUES (c, 'Diverse', 'DRY upload', 901);
  END LOOP;
  -- subtraversare pe c1 si c2 (cartile cu proiect), coloane PCCVI pe randul lui c1
  PERFORM public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), pg_temp.dr_v('c1'), NULL, NULL, 'TA1', 'DRY TA1', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL, NULL);
  PERFORM public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), pg_temp.dr_v('c2'), NULL, NULL, 'TA1', 'DRY TA1', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL, NULL);
  PERFORM pg_temp.dr_postgres();
  PERFORM set_config('dry.r1', (SELECT min(id) FROM public.ctc_pccvi_randuri WHERE carte_id = pg_temp.dr_v('c1'))::text, true);
  -- ed (nerestrans) vede pe fiecare carte EXACT ce vede postgres; rs si nf (restransi la P2) vad c2 EXACT ca postgres
  FOREACH c IN ARRAY ARRAY[pg_temp.dr_v('c1'), pg_temp.dr_v('c2'), pg_temp.dr_v('c0')] LOOP
    v := pg_temp.dr_vede(NULL, c);
    IF (SELECT bool_or(value::int = 0) FROM jsonb_each_text(v - 'surse_vechi')) THEN RAISE EXCEPTION 't_regresie FAIL: fixturile incomplete pe % (%)', c, v; END IF;
    IF pg_temp.dr_vede('ed', c) IS DISTINCT FROM v THEN RAISE EXCEPTION 't_regresie FAIL: ed (nerestrans) pe % vede % (postgres %)', c, pg_temp.dr_vede('ed', c), v; END IF;
  END LOOP;
  IF pg_temp.dr_vede('rs', pg_temp.dr_v('c2')) IS DISTINCT FROM pg_temp.dr_vede(NULL, pg_temp.dr_v('c2')) THEN
    RAISE EXCEPTION 't_regresie FAIL: rs pe c2 (proiectul lui) vede % (postgres %)', pg_temp.dr_vede('rs', pg_temp.dr_v('c2')), pg_temp.dr_vede(NULL, pg_temp.dr_v('c2'));
  END IF;
  -- nf: fara steagul vechi nu vede ctc_carti / ctc_documente_carte (politicile 20260930h, neatinse) si deci nici vederea; tabelele S0a / S0b le vede pe P2
  v := pg_temp.dr_vede('nf', pg_temp.dr_v('c2'));
  IF v IS DISTINCT FROM (pg_temp.dr_vede(NULL, pg_temp.dr_v('c2')) || '{"surse_noi": 0, "surse_vechi": 0, "schelet": 0}'::jsonb) THEN
    RAISE EXCEPTION 't_regresie FAIL: nf pe c2 vede % (asteptat ca postgres, fara ctc_carti / ctc_documente_carte pe steagul vechi)', v;
  END IF;
  -- jurnalul cheilor: ed isi vede toate cheile registrului
  PERFORM pg_temp.dr_ca('ed');
  v := to_jsonb((SELECT count(*) FROM public.ctc_registru_intentii));
  PERFORM pg_temp.dr_postgres();
  IF v IS DISTINCT FROM to_jsonb((SELECT count(*) FROM public.ctc_registru_intentii WHERE creat_de = pg_temp.dr_u('ed'))) OR v::text = '0' THEN
    RAISE EXCEPTION 't_regresie FAIL: ed isi vede % chei (postgres %)', v, (SELECT count(*) FROM public.ctc_registru_intentii WHERE creat_de = pg_temp.dr_u('ed'));
  END IF;
  PERFORM set_config('dry.amp', pg_temp.dr_amprenta(), true);
  RAISE NOTICE 'DRY 20270201a t_regresie OK';
END $t$;

-- ── t_citire: conturile restranse nu citesc nimic din cartile altor proiecte / fara proiect; rn (P3, fara carte) nu citeste nimic ──
DO $t$
DECLARE c bigint; v jsonb; zero jsonb;
BEGIN
  zero := (SELECT jsonb_object_agg(key, 0) FROM jsonb_each(pg_temp.dr_vede(NULL, pg_temp.dr_v('c1'))));
  FOREACH c IN ARRAY ARRAY[pg_temp.dr_v('c1'), pg_temp.dr_v('c0')] LOOP
    v := pg_temp.dr_vede('rs', c);
    -- sursele VECHI raman pe steagul vechi (20260930h, neatinse): rs le vede ca azi; restul = nimic
    IF v - 'surse_vechi' IS DISTINCT FROM zero - 'surse_vechi' OR (v ->> 'surse_vechi')::int <> 1 THEN RAISE EXCEPTION 't_citire FAIL: rs pe % vede %', c, v; END IF;
    v := pg_temp.dr_vede('nf', c);
    IF v IS DISTINCT FROM zero THEN RAISE EXCEPTION 't_citire FAIL: nf pe % vede %', c, v; END IF;
  END LOOP;
  FOREACH c IN ARRAY ARRAY[pg_temp.dr_v('c1'), pg_temp.dr_v('c2'), pg_temp.dr_v('c0')] LOOP
    v := pg_temp.dr_vede('rn', c);
    IF v - 'surse_vechi' IS DISTINCT FROM zero - 'surse_vechi' THEN RAISE EXCEPTION 't_citire FAIL: rn (restrans la P3, fara carte) pe % vede %', c, v; END IF;
  END LOOP;
  -- rn nu vede NIMIC in cele 8 tabele S0a / S0b, nici in vedere / registru, pe nicio carte (nu doar pe cele sintetice)
  PERFORM pg_temp.dr_ca('rn');
  IF (SELECT count(*) FROM public.ctc_carte_configuratii) + (SELECT count(*) FROM public.ctc_carte_unitati) + (SELECT count(*) FROM public.ctc_pccvi_randuri)
     + (SELECT count(*) FROM public.ctc_pccvi_confirmari) + (SELECT count(*) FROM public.ctc_registru_serii) + (SELECT count(*) FROM public.ctc_registru_documente)
     + (SELECT count(*) FROM public.ctc_registru_semnaturi) + (SELECT count(*) FROM public.ctc_registru_intentii) + (SELECT count(*) FROM public.v_ctc_registru)
     + (SELECT count(*) FROM public.v_ctc_carte_schelet) + (SELECT count(*) FROM public.ctc_documente_carte WHERE sursa NOT IN ('upload', 'arhiva_comenzi')) <> 0 THEN
    RAISE EXCEPTION 't_citire FAIL: rn citeste randuri S0a / S0b';
  END IF;
  -- fn_ctc_carte_citire (apelabila de authenticated): fara oracol — cartea altui proiect, cea fara proiect si una inexistenta = acelasi „nu”
  IF public.fn_ctc_carte_citire(pg_temp.dr_v('c1')) OR public.fn_ctc_carte_citire(pg_temp.dr_v('c0')) OR public.fn_ctc_carte_citire(999999999)
     OR public.fn_ctc_carte_citire(NULL) OR public.fn_ctc_carte_citire(pg_temp.dr_v('c2')) THEN
    RAISE EXCEPTION 't_citire FAIL: fn_ctc_carte_citire pentru rn';
  END IF;
  PERFORM pg_temp.dr_postgres();
  PERFORM pg_temp.dr_ca('rs');
  IF NOT public.fn_ctc_carte_citire(pg_temp.dr_v('c2')) OR public.fn_ctc_carte_citire(pg_temp.dr_v('c1')) OR public.fn_ctc_carte_citire(999999999) THEN
    RAISE EXCEPTION 't_citire FAIL: fn_ctc_carte_citire pentru rs';
  END IF;
  PERFORM pg_temp.dr_postgres();
  RAISE NOTICE 'DRY 20270201a t_citire OK';
END $t$;

-- ── t_acces_luat: acces luat intre doua citiri ale aceleiasi tranzactii (fara cache); jurnalul cheilor lui rv ──
DO $t$
DECLARE v jsonb; n1 bigint; n2 bigint;
BEGIN
  -- rv scrie cu chei pe c1 si pe c2 (registrul)
  PERFORM pg_temp.dr_ca('rv');
  PERFORM public.fn_ctc_registru_emite(gen_random_uuid(), pg_temp.dr_v('c1'), 'p2_pvla', NULL, NULL, NULL, false);
  PERFORM public.fn_ctc_registru_serie_istorica(gen_random_uuid(), pg_temp.dr_v('c1'), 'conducta', 'B', 'DRY rv B');
  PERFORM public.fn_ctc_registru_emite(gen_random_uuid(), pg_temp.dr_v('c2'), 'p2_pvla', NULL, NULL, NULL, false);
  n1 := (SELECT count(*) FROM public.ctc_registru_intentii);
  PERFORM pg_temp.dr_postgres();
  IF n1 <> 3 THEN RAISE EXCEPTION 't_acces_luat FAIL: rv isi vede % chei (astepta 3)', n1; END IF;
  v := pg_temp.dr_vede('rv', pg_temp.dr_v('c1'));
  IF v IS DISTINCT FROM pg_temp.dr_vede(NULL, pg_temp.dr_v('c1')) THEN RAISE EXCEPTION 't_acces_luat FAIL: rv (cu P1) pe c1 vede %', v; END IF;
  DELETE FROM public.executie_acces_proiect WHERE profile_id = pg_temp.dr_u('rv') AND proiect_id = pg_temp.dr_v('p1');
  v := pg_temp.dr_vede('rv', pg_temp.dr_v('c1'));
  IF v - 'surse_vechi' IS DISTINCT FROM (SELECT jsonb_object_agg(key, 0) FROM jsonb_each(v - 'surse_vechi')) THEN RAISE EXCEPTION 't_acces_luat FAIL: rv (fara P1) pe c1 vede %', v; END IF;
  PERFORM pg_temp.dr_ca('rv');
  n2 := (SELECT count(*) FROM public.ctc_registru_intentii);
  PERFORM pg_temp.dr_postgres();
  IF n2 <> 1 THEN RAISE EXCEPTION 't_acces_luat FAIL: dupa P1 luat rv isi vede % chei (astepta 1: doar cea cu rezultat pe c2)', n2; END IF;
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES (pg_temp.dr_u('rv'), pg_temp.dr_v('p1'), 'viewer');
  RAISE NOTICE 'DRY 20270201a t_acces_luat OK';
END $t$;

-- ── t_garda: garda surselor (BEFORE + verificarea de la sfarsitul instructiunii) ──
CREATE FUNCTION public.zz_dry_20270201a_retrage() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  DELETE FROM public.executie_acces_proiect WHERE profile_id = auth.uid() AND proiect_id = current_setting('dry.p1')::bigint;
  RETURN NULL;
END $f$;
DO $t$
DECLARE v_amp text; v_d bigint; v_rand bigint;
BEGIN
  v_amp := pg_temp.dr_amprenta();
  -- rs: nu leaga sursa „registru” pe c1, nu muta randul legat al lui c2 pe c1, nu sterge / nu schimba randul legat al lui c1 (nu-l vede: 0 randuri)
  PERFORM pg_temp.dr_cere('t_garda leaga', 'rs', format('INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (%s, ''PVLA'', ''x'', 950, ''registru'', ''ctc-documente'', %s)',
    pg_temp.dr_v('c1'), pg_temp.dr_v('d_' || pg_temp.dr_v('c1'))), '42501');
  PERFORM pg_temp.dr_cere('t_garda muta', 'rs', format('UPDATE public.ctc_documente_carte SET carte_id = %s WHERE carte_id = %s AND sursa = ''registru''', pg_temp.dr_v('c1'), pg_temp.dr_v('c2')), '42501');
  IF pg_temp.dr_amprenta() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_garda FAIL: rs a scris'; END IF;
  -- rv (P1 + P2): legarea pe c1 cu ACCESUL LUAT DUPA garda BEFORE (trigger de rand „a0”, inaintea celor de instructiune) = 42501, nimic scris
  v_d := pg_temp.dr_v('d_' || pg_temp.dr_v('c1'));
  EXECUTE 'CREATE TRIGGER a0_dry_20270201a_retrage AFTER INSERT OR UPDATE OR DELETE ON public.ctc_documente_carte FOR EACH ROW
             WHEN (auth.uid() = ''f0000000-0000-4000-8000-0000000201a3''::uuid) EXECUTE FUNCTION public.zz_dry_20270201a_retrage()';
  PERFORM pg_temp.dr_cere('t_garda in timpul (inserare)', 'rv', format('INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (%s, ''PVLA'', ''x'', 951, ''registru'', ''ctc-documente'', %s)',
    pg_temp.dr_v('c1'), v_d), '42501');
  SELECT id INTO v_rand FROM public.ctc_documente_carte WHERE carte_id = pg_temp.dr_v('c1') AND sursa = 'registru';
  PERFORM pg_temp.dr_cere('t_garda in timpul (stergere)', 'rv', format('DELETE FROM public.ctc_documente_carte WHERE id = %s', v_rand), '42501');
  PERFORM pg_temp.dr_cere('t_garda in timpul (metadate)', 'rv', format('UPDATE public.ctc_documente_carte SET observatii = ''DRY rv'' WHERE id = %s', v_rand), '42501');
  -- rv nu a pierdut P1 (refuzul a anulat si stergerea accesului): martorul FARA injectie — aceleasi scrieri trec
  IF NOT EXISTS (SELECT 1 FROM public.executie_acces_proiect WHERE profile_id = pg_temp.dr_u('rv') AND proiect_id = pg_temp.dr_v('p1')) THEN
    RAISE EXCEPTION 't_garda FAIL: accesul lui rv nu a fost repus de anulare';
  END IF;
  -- o instructiune pe DOUA randuri: c1 (primul) si c2 (al doilea); accesul la P1 dispare abia la al doilea rand (trigger-ul „a0” cu WHEN pe c2) — o
  -- verificare pe rand ar fi trecut primul rand INAINTE; cea de la sfarsitul instructiunii le vede pe amandoua = 42501, nimic scris
  EXECUTE 'DROP TRIGGER a0_dry_20270201a_retrage ON public.ctc_documente_carte';
  EXECUTE format('CREATE TRIGGER a0_dry_20270201a_retrage AFTER INSERT ON public.ctc_documente_carte FOR EACH ROW
                    WHEN (auth.uid() = ''f0000000-0000-4000-8000-0000000201a3''::uuid AND NEW.carte_id = %s) EXECUTE FUNCTION public.zz_dry_20270201a_retrage()', pg_temp.dr_v('c2'));
  PERFORM pg_temp.dr_cere('t_garda doua randuri', 'rv', format('INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (%s, ''PVLA'', ''x'', 954, ''registru'', ''ctc-documente'', %s), (%s, ''PVLA'', ''x'', 955, ''registru'', ''ctc-documente'', %s)',
    pg_temp.dr_v('c1'), v_d, pg_temp.dr_v('c2'), pg_temp.dr_v('d_' || pg_temp.dr_v('c2'))), '42501');
  IF pg_temp.dr_amprenta() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_garda FAIL: scrierile refuzate au ramas'; END IF;
  EXECUTE 'DROP TRIGGER a0_dry_20270201a_retrage ON public.ctc_documente_carte';
  PERFORM pg_temp.dr_cere('t_garda martor (metadate)', 'rv', format('UPDATE public.ctc_documente_carte SET observatii = ''DRY rv'' WHERE id = %s', v_rand), 'ok');
  PERFORM pg_temp.dr_cere('t_garda martor (inserare)', 'rv', format('INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (%s, ''PVLA'', ''x'', 952, ''registru'', ''ctc-documente'', %s)',
    pg_temp.dr_v('c1'), v_d), 'ok');
  -- acces luat INAINTE (P1 sters): BEFORE refuza stergerea / mutarea pe c1 (rv vede randul prin politicile pe steagul vechi; sursa noua o ascunde: 0 randuri)
  DELETE FROM public.executie_acces_proiect WHERE profile_id = pg_temp.dr_u('rv') AND proiect_id = pg_temp.dr_v('p1');
  PERFORM pg_temp.dr_cere('t_garda fara acces (leaga)', 'rv', format('INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (%s, ''PVLA'', ''x'', 953, ''registru'', ''ctc-documente'', %s)',
    pg_temp.dr_v('c1'), v_d), '42501');
  PERFORM pg_temp.dr_cere('t_garda fara acces (sursa veche -> noua)', 'rv', format('UPDATE public.ctc_documente_carte SET sursa = ''registru'', fisier_bucket = ''ctc-documente'', referinta_id = %s WHERE carte_id = %s AND sursa = ''upload''', v_d, pg_temp.dr_v('c1')), '42501');
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES (pg_temp.dr_u('rv'), pg_temp.dr_v('p1'), 'viewer');
  -- id-ul (review r1 P2): pe un rand pe SURSE VECHI, rs (restrans la P2, steagul vechi) schimba id-ul pe c1 = ca azi (ok); pe un rand pe o sursa NOUA,
  -- chiar ed (nerestrans) = 23514 (id-ul legaturilor e imuabil: garda de la sfarsitul instructiunii le imperecheaza dupa id)
  PERFORM pg_temp.dr_cere('t_garda id (sursa veche, alt proiect)', 'rs', format('UPDATE public.ctc_documente_carte SET id = id + 1000000 WHERE carte_id = %s AND sursa = ''upload''', pg_temp.dr_v('c1')), 'ok');
  IF NOT EXISTS (SELECT 1 FROM public.ctc_documente_carte WHERE carte_id = pg_temp.dr_v('c1') AND sursa = 'upload' AND id > 1000000) THEN
    RAISE EXCEPTION 't_garda FAIL: schimbarea id-ului unui rand pe sursa veche n-a avut loc (0 randuri)';
  END IF;
  PERFORM pg_temp.dr_cere('t_garda id (sursa noua)', 'ed', format('UPDATE public.ctc_documente_carte SET id = id + 2000000 WHERE carte_id = %s AND sursa = ''registru''', pg_temp.dr_v('c2')), '23514');
  PERFORM set_config('dry.amp', pg_temp.dr_amprenta(), true);
  RAISE NOTICE 'DRY 20270201a t_garda OK';
END $t$;
DROP FUNCTION public.zz_dry_20270201a_retrage();

-- ── t_s6: reincercarea si verificarea finala a subtraversarilor ──
CREATE FUNCTION public.zz_dry_20270201a_retrage_s6() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  DELETE FROM public.executie_acces_proiect WHERE profile_id = auth.uid() AND proiect_id = current_setting('dry.p1')::bigint;
  RETURN NULL;
END $f$;
DO $t$
DECLARE k uuid := 'd0000000-0000-4000-8000-0000000201a1'; v text; v2 text; v_amp text;
BEGIN
  -- rv salveaza TA2 pe c1 cu cheia k
  PERFORM pg_temp.dr_ca('rv');
  EXECUTE pg_temp.dr_sub(k::text, pg_temp.dr_v('c1'), 'TA2') INTO v;
  PERFORM pg_temp.dr_postgres();
  v_amp := pg_temp.dr_amprenta();
  -- accesul la P1 luat: aceeasi cheie = 42501 (nu rezultatul vechi); accesul repus = acelasi rezultat
  DELETE FROM public.executie_acces_proiect WHERE profile_id = pg_temp.dr_u('rv') AND proiect_id = pg_temp.dr_v('p1');
  PERFORM pg_temp.dr_cere('t_s6 reincercare (acces luat)', 'rv', pg_temp.dr_sub(k::text, pg_temp.dr_v('c1'), 'TA2'), '42501');
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES (pg_temp.dr_u('rv'), pg_temp.dr_v('p1'), 'viewer');
  PERFORM pg_temp.dr_ca('rv');
  EXECUTE pg_temp.dr_sub(k::text, pg_temp.dr_v('c1'), 'TA2') INTO v2;
  PERFORM pg_temp.dr_postgres();
  IF (v::jsonb ->> 'id') IS DISTINCT FROM (v2::jsonb ->> 'id') THEN RAISE EXCEPTION 't_s6 FAIL: reincercarea dupa repunere a dat alt rezultat'; END IF;
  -- dreptul CTC luat (viewer): reincercarea = 42501
  UPDATE public.user_module_access SET access_level = 'viewer' WHERE profile_id = pg_temp.dr_u('rv') AND module = 'ctc';
  PERFORM pg_temp.dr_cere('t_s6 reincercare (drept luat)', 'rv', pg_temp.dr_sub(k::text, pg_temp.dr_v('c1'), 'TA2'), '42501');
  UPDATE public.user_module_access SET access_level = 'editor' WHERE profile_id = pg_temp.dr_u('rv') AND module = 'ctc';
  -- acces luat DUPA scriere (trigger de proba pe ctc_subtraversari, dupa verificarea de dupa lock-uri): FINAL = 42501, nimic scris
  EXECUTE 'CREATE TRIGGER zz_dry_20270201a_s6 AFTER INSERT OR UPDATE ON public.ctc_subtraversari FOR EACH ROW
             WHEN (auth.uid() = ''f0000000-0000-4000-8000-0000000201a3''::uuid) EXECUTE FUNCTION public.zz_dry_20270201a_retrage_s6()';
  PERFORM pg_temp.dr_cere('t_s6 in timpul (salvare)', 'rv', pg_temp.dr_sub(gen_random_uuid()::text, pg_temp.dr_v('c1'), 'TA3'), '42501');
  PERFORM pg_temp.dr_cere('t_s6 in timpul (anulare)', 'rv', format('SELECT public.fn_ctc_subtraversare_anuleaza(gen_random_uuid(), %s, 1, ''DRY rv'')', v::jsonb ->> 'id'), '42501');
  EXECUTE 'DROP TRIGGER zz_dry_20270201a_s6 ON public.ctc_subtraversari';
  IF pg_temp.dr_amprenta() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_s6 FAIL: cererile refuzate au lasat scrieri'; END IF;
  -- martorul: fara injectie, anularea trece
  PERFORM pg_temp.dr_cere('t_s6 martor (anulare)', 'rv', format('SELECT public.fn_ctc_subtraversare_anuleaza(gen_random_uuid(), %s, 1, ''DRY rv'')', v::jsonb ->> 'id'), 'ok');
  RAISE NOTICE 'DRY 20270201a t_s6 OK';
END $t$;
DROP FUNCTION public.zz_dry_20270201a_retrage_s6();

-- ── t_s4a: reincercarea coloanelor PCCVI intoarce rezultatul PRIMEI salvari; FINAL ──
CREATE FUNCTION public.zz_dry_20270201a_retrage_s4a() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  DELETE FROM public.executie_acces_proiect WHERE profile_id = auth.uid() AND proiect_id = current_setting('dry.p1')::bigint;
  RETURN NULL;
END $f$;
DO $t$
DECLARE k uuid := 'd0000000-0000-4000-8000-0000000201a2'; v jsonb; v2 jsonb; v3 jsonb; v_amp text;
BEGIN
  -- rv: prima salvare (v1, granularitate „sector”) cu cheia k; ed: o salvare noua (v2, „obiect”)
  PERFORM pg_temp.dr_ca('rv');
  EXECUTE pg_temp.dr_col(k::text, pg_temp.dr_v('r1'), NULL, 'sector') INTO v;
  PERFORM pg_temp.dr_postgres();
  PERFORM pg_temp.dr_ca('ed');
  EXECUTE pg_temp.dr_col(gen_random_uuid()::text, pg_temp.dr_v('r1'), 1, 'obiect') INTO v2;
  PERFORM pg_temp.dr_postgres();
  IF v ->> 'versiune' <> '1' OR v2 ->> 'versiune' <> '2' THEN RAISE EXCEPTION 't_s4a FAIL: fixturile (% / %)', v, v2; END IF;
  -- reincercarea lui rv cu k = randul PRIMEI salvari (v1, „sector”, cine / cand de atunci), nu starea de acum (v2)
  PERFORM pg_temp.dr_ca('rv');
  EXECUTE pg_temp.dr_col(k::text, pg_temp.dr_v('r1'), NULL, 'sector') INTO v3;
  PERFORM pg_temp.dr_postgres();
  IF v3 IS DISTINCT FROM v THEN RAISE EXCEPTION 't_s4a FAIL: reincercarea a intors % (prima salvare %)', v3, v; END IF;
  v_amp := pg_temp.dr_amprenta();
  -- reincercarea dupa acces luat = 42501
  DELETE FROM public.executie_acces_proiect WHERE profile_id = pg_temp.dr_u('rv') AND proiect_id = pg_temp.dr_v('p1');
  PERFORM pg_temp.dr_cere('t_s4a reincercare (acces luat)', 'rv', pg_temp.dr_col(k::text, pg_temp.dr_v('r1'), NULL, 'sector'), '42501');
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES (pg_temp.dr_u('rv'), pg_temp.dr_v('p1'), 'viewer');
  -- acces luat DUPA scriere (trigger de proba pe ctc_pccvi_coloane): FINAL = 42501, nimic scris
  EXECUTE 'CREATE TRIGGER zz_dry_20270201a_s4a AFTER INSERT OR UPDATE ON public.ctc_pccvi_coloane FOR EACH ROW
             WHEN (auth.uid() = ''f0000000-0000-4000-8000-0000000201a3''::uuid) EXECUTE FUNCTION public.zz_dry_20270201a_retrage_s4a()';
  PERFORM pg_temp.dr_cere('t_s4a in timpul', 'rv', pg_temp.dr_col(gen_random_uuid()::text, pg_temp.dr_v('r1'), 2, 'grup_suduri'), '42501');
  EXECUTE 'DROP TRIGGER zz_dry_20270201a_s4a ON public.ctc_pccvi_coloane';
  IF pg_temp.dr_amprenta() IS DISTINCT FROM v_amp THEN RAISE EXCEPTION 't_s4a FAIL: cererea refuzata a lasat scrieri'; END IF;
  PERFORM pg_temp.dr_cere('t_s4a martor', 'rv', pg_temp.dr_col(gen_random_uuid()::text, pg_temp.dr_v('r1'), 2, 'grup_suduri'), 'ok');
  RAISE NOTICE 'DRY 20270201a t_s4a OK';
END $t$;
DROP FUNCTION public.zz_dry_20270201a_retrage_s4a();

-- ── t_s6 / t_s4a, ÎNCADRAREA (clasa P1-ului 20270130b r6, Jakarinos #1268 r7): acces luat DUPA ultima verificare a accesului care precede o asteptare,
--    iar cererea ar da un raspuns DIFERENTIAT dupa lock (versiunea „acum vN”, „deja anulata”). Injectie DOAR aici, intr-un SAVEPOINT intors la final:
--    functia de acces raspunde ca regula reala la primele N apeluri ale cererii si „nu” dupa (= retragere COMISA de alt cont: numaratoarea sta intr-o
--    secventa temporara, netranzactionala, deci NU se anuleaza odata cu subtranzactia blocului — o stergere in aceeasi tranzactie ar fi anulata inaintea
--    handlerului). Martorul (fara limita) = codul diferentiat; cu limita = EXACT „42501: <mesajul generic>” si functia a fost chemata dupa limita.
--    Nicio notificare noua (numele blocurilor dry-run raman aceleasi); un esec opreste dry-run-ul.
SAVEPOINT dry_incadrare;
CREATE TEMP SEQUENCE dry_incadrare_n;
CREATE OR REPLACE FUNCTION public.fn_executie_proiect_permis(p_proiect bigint, p_scriere boolean DEFAULT false) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v boolean := p_scriere IS NOT NULL AND (public.fn_executie_acces_nerestrans() OR (p_proiect IS NOT NULL AND p_proiect = ANY (public.fn_executie_acces_lista(p_scriere))));
        lim integer := nullif(current_setting('dry.limita_acces', true), '')::integer;
BEGIN
  IF lim IS NOT NULL AND nextval('pg_temp.dry_incadrare_n') > lim THEN RETURN false; END IF;
  RETURN v;
END $f$;
DO $t$
DECLARE r record; v text;
  m_sub constant text := 'ctc: subtraversările cer dreptul de scriere în modulul CTC';
  m_pcc constant text := 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC';
  v_ta1 bigint := (SELECT id FROM public.ctc_subtraversari WHERE carte_id = pg_temp.dr_v('c1') AND cod = 'TA1');
  v_ta2 bigint := (SELECT id FROM public.ctc_subtraversari WHERE carte_id = pg_temp.dr_v('c1') AND cod = 'TA2');
BEGIN
  IF v_ta1 IS NULL OR v_ta2 IS NULL OR (SELECT stare FROM public.ctc_subtraversari WHERE id = v_ta2) <> 'anulata' THEN
    RAISE EXCEPTION 't_s6 FAIL (incadrare): fixturile (TA1 activa, TA2 anulata pe c1)';
  END IF;
  -- N = apelul functiei de acces dupa care dispare accesul: salvarea reverifica deja accesul dupa lock-ul cartii (apelul 2), iar versiunea se compara
  -- dupa lock-ul subtraversarii, care vine DUPA acea reverificare; anularea are un singur apel inainte (verificarea de la inceput); coloanele reverifica
  -- dupa lock-ul cartii (apelul 2), iar versiunea se compara dupa lock-ul randului, DUPA acea reverificare
  FOR r IN SELECT * FROM (VALUES
      ('s6 salvare: versiunea dupa lock', 2, '40001', '%acum v1%', m_sub,
       format('SELECT public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), %s, %s, 99, ''TA1'', ''DRY rv'', NULL, NULL, NULL, NULL, NULL, ''necunoscut'', NULL, ''necunoscut'', NULL, ''planificat'', NULL, NULL, ''DRY motiv'')',
              pg_temp.dr_v('c1'), v_ta1)),
      ('s6 anulare: deja anulata', 1, '23514', '%deja anulată%', m_sub,
       format('SELECT public.fn_ctc_subtraversare_anuleaza(gen_random_uuid(), %s, 1, ''DRY rv'')', v_ta2)),
      ('s4a coloane: versiunea dupa lock', 2, '40001', '%acum v3%', m_pcc,
       pg_temp.dr_col(gen_random_uuid()::text, pg_temp.dr_v('r1'), 1, 'sector'))
    ) x(caz, n, cod_martor, msg_martor, msg_generic, sql) LOOP
    PERFORM set_config('dry.limita_acces', '', true);
    v := pg_temp.dr_cere('t_s6 incadrare ' || r.caz || ' (martor)', 'rv', r.sql, r.cod_martor);
    IF v NOT LIKE r.cod_martor || ': ' || r.msg_martor THEN RAISE EXCEPTION 't_s6 FAIL (incadrare): % (martor) a dat „%”', r.caz, v; END IF;
    PERFORM setval('pg_temp.dry_incadrare_n', 1, false);
    PERFORM set_config('dry.limita_acces', r.n::text, true);
    v := pg_temp.dr_rez('rv', r.sql);
    PERFORM set_config('dry.limita_acces', '', true);
    IF v IS DISTINCT FROM '42501: ' || r.msg_generic THEN
      RAISE EXCEPTION 't_s6 FAIL (incadrare): % — acces luat dupa ultima verificare a dat „%” (astepta „42501: %”)', r.caz, v, r.msg_generic;
    END IF;
    -- nevacuu: functia de acces a fost chemata si DUPA limita (refuzul vine dintr-o reverificare de dupa ultima verificare de dinaintea asteptarii)
    IF (SELECT last_value FROM pg_temp.dry_incadrare_n) <= r.n THEN
      RAISE EXCEPTION 't_s6 FAIL (incadrare): % — functia de acces nu a fost chemata dupa limita (% apeluri)', r.caz, (SELECT last_value FROM pg_temp.dry_incadrare_n);
    END IF;
  END LOOP;
END $t$;
ROLLBACK TO SAVEPOINT dry_incadrare;
RELEASE SAVEPOINT dry_incadrare;

DO $t$ BEGIN RAISE NOTICE 'DRY 20270201a TOTUL OK'; END $t$;
ROLLBACK;
