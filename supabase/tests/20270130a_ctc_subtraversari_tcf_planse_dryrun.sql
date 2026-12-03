-- DRY 20270130a_ctc_subtraversari_tcf_planse: se ruleaza DUPA 20270130a, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_ctc_subtraversari_tcf_planse_local.mjs). Nimic nu ramane scris.
-- Inlocuieste dry-run-ul 20270129a dupa aplicare (acela cheama semnatura veche cu planșa unica si codul CF): aceleasi blocuri, rescrise pe semnatura noua
-- (regresiile S6 rulate si dupa migrare, L25), plus blocul nou t_planse. Conturi, proiecte, tronsoane, carti, configuratii si unitati SINTETICE (create aici,
-- in tranzactie). Exemplele au FORMA celor din Lot 1 (TA4 pe 32 m, TD14 pe 75 m cu tub, THC fara numar, TD15 / TD16 / TD17), cu denumiri, km si planse
-- INVENTATE (repo public: fara codurile reale de plansa).
-- Conturile: ed = modulul ctc editor (nerestrans in Executie), vw = ctc viewer, ni = niciun modul ctc, rs = ctc editor RESTRANS in Executie la P2.
-- Fiecare pas ruleaza ca rolul authenticated cu JWT-ul contului (ambele surse), verificat la fiecare pas: auth.uid(), current_user, rol fara BYPASSRLS.
-- Valorile asteptate vin din contract (docs/ctc/S6_SUBTRAVERSARI.md §2-3 + §8), scrise de mana aici (L25).
--   t_drept       vw citeste, scrierea = 42501; ni: 42501 la scriere, 0 randuri la citire (RLS); rs: cartea P1 = 42501, acelasi mesaj ca o carte inexistenta
--                 (fara oracol); fara JWT = 42501; scrierea directa in tabele = 42501; anon fara EXECUTE (si pe validatorul planselor); semnatura veche lipseste
--   t_creare      fara configuratie activa = 23514; TA4 / TD14 / THC / TD15 / TCF2 (cod normalizat „ td 15 ” / „tcf 2”, categoria scrisa de server, proiectul
--                 din carte); coduri invalide (CF1, TD014, TD0, TX4, TD1000, TD14A) = 22023; cod dublu = 23505; tub la lest / data la planificat / data
--                 viitoare / 3 zecimale / km doar „de la” = 22023; retry cu aceeasi cheie = acelasi rand; alta cerere pe cheie = CT409
--   t_planse      lista: doua planse (detaliu + plan de situatie) in ordinea data, numarul fara alb la capete; NULL = []; refuzuri 22023 (numar repetat fara
--                 deosebire de majuscule, fel in afara listei, fel lipsa, cheie in plus, numar gol / doar alb / peste 60, numar ne-text, 21 de planse, obiect in
--                 loc de lista); retry cu aceeasi lista scrisa altfel = acelasi rand, alta lista pe aceeasi cheie = CT409; modificarea listei = v2 + istoric
--                 (inainte / dupa); UPDATE direct cu lista invalida = 23514 (CHECK), cu NULL = 23502
--   t_legaturi    unitatea de tip subtraversare a cartii = ok; unitate de alt tip / a altei carti = 23514; aceeasi unitate de doua ori = 23505; tronsonul
--                 altui proiect = 23514; unitatea retrasa ramane legata cat nu se schimba, legarea unei unitati retrase = 23514
--   t_modificare  fara motiv = 22023; versiune gresita = 40001; corectura = v2 + istoric (inainte / dupa / motiv); alta carte = 23514; UPDATE direct
--                 (postgres cu JWT) fara versiune + 1 = 23514; carte / proiect inghetate = 23514; CF prin UPDATE direct = 23514 (CHECK-ul revalidat)
--   t_anulare     fara motiv = 22023; versiune gresita = 40001; anulare = stare anulata + istoric „anulare” (planșele pastrate); a doua anulare / modificarea
--                 dupa = 23514; codul se refoloseste dupa anulare; DELETE / UPDATE pe istoric = 23514
--   t_citire      rs vede doar P2 (subtraversari + istoric), vw vede tot; cheile de intentie doar ale contului
-- NUMARATORILE sunt limitate la cartile sintetice ale dry-run-ului (c1 / c2) si la cheile contului ed: baza poate avea deja subtraversari reale (sau datele
--   de dinainte convertite de migrare), pe care viewer-ul / editorul nerestrans le vad.
-- FIXTURI: coloanele si constrangerile PRODUCTIEI cunoscute (profiles.role explicit, app_modules, cod_intern UNIQUE). Daca pe clona apare alta
--   constrangere (preview-ul listeaza coloanele NOT NULL fara implicit), se completeaza DOAR blocul FIXTURI.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $fix$
DECLARE u uuid; m text; n text; v_p1 bigint; v_p2 bigint; v_x bigint;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'DRY 20270130a PRECONDITIE: se ruleaza ca postgres (acum %)', current_user; END IF;
  IF nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL OR nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'DRY 20270130a PRECONDITIE: sesiune proaspata (fara JWT setat inainte)';
  END IF;
  IF to_regprocedure('public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, jsonb, text, date, text, text)') IS NULL
     OR to_regprocedure('public.fn_ctc_subtraversari_planse_valide(jsonb)') IS NULL OR to_regclass('public.ctc_subtraversari') IS NULL THEN
    RAISE EXCEPTION 't_drept FAIL: migrarea 20270130a nu e aplicata (RPC-ul cu lista de planse / validatorul lipsesc)';
  END IF;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('ctc', NULL, 'CTC', true, true), ('executie', NULL, 'Executie', true, true)
    ON CONFLICT (key) DO NOTHING;
  FOR u, m, n IN SELECT * FROM (VALUES ('f0000000-0000-4000-8000-0000000130a1'::uuid, 'ctc', 'editor'), ('f0000000-0000-4000-8000-0000000130a2'::uuid, 'ctc', 'viewer'),
                                       ('f0000000-0000-4000-8000-0000000130a3'::uuid, 'executie', 'admin'), ('f0000000-0000-4000-8000-0000000130a4'::uuid, 'ctc', 'editor')) v LOOP
    INSERT INTO auth.users (id) VALUES (u) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.profiles (id, is_owner, role, can_access_ctc, employee_id) VALUES (u, false, 'teren', m = 'ctc', NULL) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES (u, m, n);
  END LOOP;
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-S6C-P1', 'DRY S6C PROIECT UNU') RETURNING id INTO v_p1;
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-S6C-P2', 'DRY S6C PROIECT DOI') RETURNING id INTO v_p2;
  PERFORM set_config('dry.p1', v_p1::text, true); PERFORM set_config('dry.p2', v_p2::text, true);
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v_p1, 'DRY-S6C-T10') RETURNING id INTO v_x; PERFORM set_config('dry.t1', v_x::text, true);
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v_p2, 'DRY-S6C-T20') RETURNING id INTO v_x; PERFORM set_config('dry.t2', v_x::text, true);
  -- rs: restrans in Executie la P2 (vede P2, nu P1)
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('f0000000-0000-4000-8000-0000000130a4', v_p2, 'editor');
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p1, 'DRY S6C carte unu') RETURNING id INTO v_x; PERFORM set_config('dry.c1', v_x::text, true);
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (v_p2, 'DRY S6C carte doi') RETURNING id INTO v_x; PERFORM set_config('dry.c2', v_x::text, true);
  -- o carte fara proiect (lucrare fara Executie): scrierea = 23514 (nu 42501) pentru un cont cu drept
  INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (NULL, 'DRY S6C carte fara proiect') RETURNING id INTO v_x; PERFORM set_config('dry.c0', v_x::text, true);
  RAISE NOTICE 'DRY 20270130a fixturi ok: P1 %, P2 %', v_p1, v_p2;
END $fix$;

CREATE FUNCTION pg_temp.st_v(k text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT current_setting('dry.' || k)::bigint $f$;
CREATE FUNCTION pg_temp.st_u(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE k WHEN 'ed' THEN 'f0000000-0000-4000-8000-0000000130a1' WHEN 'vw' THEN 'f0000000-0000-4000-8000-0000000130a2'
                WHEN 'rs' THEN 'f0000000-0000-4000-8000-0000000130a4' ELSE 'f0000000-0000-4000-8000-0000000130a3' END::uuid $f$;
CREATE FUNCTION pg_temp.st_ca(k text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pg_temp.st_u(k)::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.st_u(k)::text, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF current_user <> 'authenticated' OR auth.uid() IS DISTINCT FROM pg_temp.st_u(k) OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'st_ca: identitate gresita (rol %, uid %)', current_user, auth.uid();
  END IF;
END $f$;
CREATE FUNCTION pg_temp.st_postgres() RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'st_postgres: rol %', current_user; END IF;
END $f$;
-- asteapta un cod SQLSTATE la un apel facut ca contul k (NULL = ca postgres, cu JWT-ul pus de apelant); true daca a venit exact acel cod
CREATE FUNCTION pg_temp.st_refuza(k text, sql text, cod text) RETURNS boolean LANGUAGE plpgsql AS $f$
DECLARE v_cod text;
BEGIN
  BEGIN
    IF k IS NOT NULL THEN PERFORM pg_temp.st_ca(k); END IF;
    EXECUTE sql;
    IF k IS NOT NULL THEN PERFORM pg_temp.st_postgres(); END IF;
    RETURN false;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_cod = RETURNED_SQLSTATE;
    IF k IS NOT NULL THEN PERFORM pg_temp.st_postgres(); END IF;
    IF v_cod <> cod THEN RAISE EXCEPTION 'st_refuza: % a dat % (astepta %) la: %', coalesce(k, 'postgres'), v_cod, cod, left(sql, 200); END IF;
    RETURN true;
  END;
END $f$;
-- mesajul unui refuz (pentru „acelasi refuz, fara oracol”)
CREATE FUNCTION pg_temp.st_mesaj(k text, sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v_cod text; v_msg text;
BEGIN
  BEGIN
    PERFORM pg_temp.st_ca(k);
    EXECUTE sql;
    PERFORM pg_temp.st_postgres();
    RETURN 'ok';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_cod = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    PERFORM pg_temp.st_postgres();
    RETURN v_cod || ': ' || v_msg;
  END;
END $f$;
-- apelul de salvare scris o singura data: (cheie, carte, id, versiune, cod, denumire, unitate, tronson, km de la, km pana la, teava, tip, tub, metoda,
-- planse (text JSON sau NULL), executie, data, motiv)
CREATE FUNCTION pg_temp.st_sql(cheie text, carte bigint, id bigint, vers integer, cod text, den text, unitate bigint, tronson bigint, km1 integer, km2 integer,
  teava text, tip text, tub text, metoda text, planse text, executie text, data text, motiv text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT format('SELECT public.fn_ctc_subtraversare_salveaza(%s::uuid, %s, %s, %s, %L, %L, %s, %s, %s, %s, %s, %L, %s, %L, %s, %L, %s, NULL, %L)',
    coalesce(quote_literal(cheie), 'gen_random_uuid()'), coalesce(carte::text, 'NULL'), coalesce(id::text, 'NULL'), coalesce(vers::text, 'NULL'), cod, den,
    coalesce(unitate::text, 'NULL'), coalesce(tronson::text, 'NULL'), coalesce(km1::text, 'NULL'), coalesce(km2::text, 'NULL'), coalesce(teava, 'NULL'), tip,
    coalesce(tub, 'NULL'), metoda, coalesce(quote_literal(planse) || '::jsonb', 'NULL'), executie, coalesce(quote_literal(data) || '::date', 'NULL'), motiv)
$f$;
GRANT EXECUTE ON FUNCTION pg_temp.st_v(text), pg_temp.st_u(text), pg_temp.st_ca(text), pg_temp.st_postgres() TO authenticated;
-- setarile Transgaz (S0-1 / S0-2) pentru configuratia cartii (cerinta S6: cartea are configuratie activa)
CREATE FUNCTION pg_temp.st_setari() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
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
DECLARE v_m1 text; v_m2 text; v_n integer;
BEGIN
  PERFORM pg_temp.st_ca('vw');
  IF (SELECT count(*) FROM public.ctc_subtraversari WHERE carte_id IN (pg_temp.st_v('c1'), pg_temp.st_v('c2'))) <> 0 OR public.fn_ctc_subtraversari_optiuni() -> 'categorii' IS NULL
     OR NOT public.fn_ctc_subtraversari_planse_valide('[]') THEN RAISE EXCEPTION 't_drept FAIL: viewer-ul nu citeste'; END IF;
  PERFORM pg_temp.st_postgres();
  IF NOT pg_temp.st_refuza('vw', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TA1', 'x', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '42501')
     OR NOT pg_temp.st_refuza('ni', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TA1', 'x', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '42501')
     OR NOT pg_temp.st_refuza('ni', 'SELECT public.fn_ctc_subtraversare_anuleaza(gen_random_uuid(), 1, 1, ''x'')', '42501')
     OR NOT pg_temp.st_refuza('ed', 'INSERT INTO public.ctc_subtraversari (carte_id, proiect_id, categorie, cod, denumire, tip, metoda, executie, creat_de, actualizat_de) VALUES (1, 1, ''TA'', ''TA1'', ''x'', ''lest'', ''necunoscut'', ''planificat'', gen_random_uuid(), gen_random_uuid())', '42501')
     OR NOT pg_temp.st_refuza('ed', 'UPDATE public.ctc_subtraversari SET planse = ''[]''', '42501')
     OR NOT pg_temp.st_refuza('ed', 'INSERT INTO public.ctc_subtraversari_intentii (cheie, operatie, amprenta, creat_de) VALUES (gen_random_uuid(), ''salveaza'', md5(''x''), gen_random_uuid())', '42501')
     -- semnatura veche (planșa unica text) nu mai exista: un client vechi nu scrie nimic
     OR NOT pg_temp.st_refuza('ed', format('SELECT public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), %s, NULL, NULL, ''TA1'', ''x'', NULL, NULL, NULL, NULL, NULL, ''necunoscut'', NULL, ''necunoscut'', ''PL-1''::text, ''planificat'', NULL, NULL, NULL)', pg_temp.st_v('c1')), '42883') THEN
    RAISE EXCEPTION 't_drept FAIL: refuzurile';
  END IF;
  PERFORM pg_temp.st_ca('ni');
  SELECT count(*) INTO v_n FROM public.ctc_subtraversari;
  PERFORM pg_temp.st_postgres();
  IF v_n <> 0 THEN RAISE EXCEPTION 't_drept FAIL: ni vede randuri'; END IF;
  -- rs: cartea P1 (nepermisa) si o carte inexistenta dau ACELASI refuz (fara oracol)
  v_m1 := pg_temp.st_mesaj('rs', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TA1', 'x', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL));
  v_m2 := pg_temp.st_mesaj('rs', pg_temp.st_sql(NULL, 999999999, NULL, NULL, 'TA1', 'x', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL));
  IF v_m1 NOT LIKE '42501:%' OR v_m1 IS DISTINCT FROM v_m2 THEN RAISE EXCEPTION 't_drept FAIL: oracol / refuz rs (% | %)', v_m1, v_m2; END IF;
  -- fara JWT (rolul authenticated fara sub) = 42501
  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), pg_temp.st_v('c1'), NULL, NULL, 'TA1', 'x', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL, NULL);
    RAISE EXCEPTION 't_drept FAIL: fara JWT a trecut';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM pg_temp.st_postgres();
  IF has_function_privilege('anon', 'public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, jsonb, text, date, text, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_ctc_subtraversare_anuleaza(uuid, bigint, integer, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_ctc_subtraversari_planse_valide(jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_ctc_subtraversare_intentie(uuid, text, text)', 'EXECUTE')
     OR has_table_privilege('anon', 'public.ctc_subtraversari', 'SELECT') OR has_table_privilege('authenticated', 'public.ctc_subtraversari', 'INSERT')
     OR has_table_privilege('authenticated', 'public.ctc_subtraversari', 'UPDATE') OR has_table_privilege('authenticated', 'public.ctc_subtraversari', 'DELETE') THEN
    RAISE EXCEPTION 't_drept FAIL: drepturi in plus (anon / scriere directa / unealta interna)';
  END IF;
  RAISE NOTICE 'DRY 20270130a t_drept OK';
END $t$;

-- ── t_creare ──
DO $t$
DECLARE s public.ctc_subtraversari%ROWTYPE; s2 public.ctc_subtraversari%ROWTYPE; v_k uuid := 'a0000000-0000-4000-8000-000000000130';
  v_pv bigint;
BEGIN
  -- fara configuratie activa = 23514; cartea fara proiect = 23514
  IF NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TA4', 'Paraul sintetic', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '23514')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c0'), NULL, NULL, 'TA4', 'Paraul sintetic', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '23514') THEN
    RAISE EXCEPTION 't_creare FAIL: fara configuratie / fara proiect';
  END IF;
  SELECT v.id INTO v_pv FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1;
  PERFORM pg_temp.st_ca('ed');
  PERFORM public.fn_ctc_config_noua(pg_temp.st_v('c1'), v_pv, pg_temp.st_setari(), 'dry-run 20270130a');
  PERFORM public.fn_ctc_config_noua(pg_temp.st_v('c2'), v_pv, pg_temp.st_setari(), 'dry-run 20270130a');
  -- TA4: lest, executat cu data, km 14+355 – 14+387 (forma Lot 1, denumire / plansa inventate)
  s := public.fn_ctc_subtraversare_salveaza(v_k, pg_temp.st_v('c1'), NULL, NULL, 'ta4', ' Paraul sintetic ', NULL, pg_temp.st_v('t1'), 14355, 14387, 32.5, 'lest', NULL,
         'sapatura_deschisa', '[{"numar": "PL-SINTETIC-01", "fel": "detaliu_executie"}]', 'executat', DATE '2026-05-20', NULL, NULL);
  IF s.cod <> 'TA4' OR s.categorie <> 'TA' OR s.denumire <> 'Paraul sintetic' OR s.proiect_id <> pg_temp.st_v('p1') OR s.versiune <> 1 OR s.stare <> 'activa'
     OR s.creat_de <> pg_temp.st_u('ed') OR s.actualizat_de <> pg_temp.st_u('ed') OR s.lungime_tub_m IS NOT NULL OR s.data_executie <> DATE '2026-05-20'
     OR s.planse IS DISTINCT FROM '[{"numar": "PL-SINTETIC-01", "fel": "detaliu_executie"}]'::jsonb THEN
    RAISE EXCEPTION 't_creare FAIL: TA4 %', to_jsonb(s);
  END IF;
  -- retry cu aceeasi cheie = acelasi rand (nimic nou); alta cerere pe aceeasi cheie = CT409
  s2 := public.fn_ctc_subtraversare_salveaza(v_k, pg_temp.st_v('c1'), NULL, NULL, 'TA4', 'Paraul sintetic', NULL, pg_temp.st_v('t1'), 14355, 14387, 32.50, 'lest', NULL,
          'sapatura_deschisa', '[{"fel": "detaliu_executie", "numar": " PL-SINTETIC-01 "}]', 'executat', DATE '2026-05-20', NULL, NULL);
  IF s2.id <> s.id OR (SELECT count(*) FROM public.ctc_subtraversari WHERE carte_id = pg_temp.st_v('c1')) <> 1 THEN RAISE EXCEPTION 't_creare FAIL: retry'; END IF;
  -- TD14: tub de protectie, teava 75 m, tub 70 m; THC fara numar, planificat; TD15 scris cu spatii si litere mici; TCF2 (cale ferata) scris „tcf 2”
  s := public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), pg_temp.st_v('c1'), NULL, NULL, 'TD14', 'Drum sintetic DS 1', NULL, NULL, 42055, 42130, 75, 'tub_protectie', 70,
         'foraj_orizontal', NULL, 'executat', NULL, NULL, NULL);
  IF s.categorie <> 'TD' OR s.lungime_tub_m <> 70 OR s.data_executie IS NOT NULL OR s.planse IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 't_creare FAIL: TD14 %', to_jsonb(s); END IF;
  s := public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), pg_temp.st_v('c1'), NULL, NULL, 'THC', 'Canal sintetic', NULL, NULL, 28400, 28400, NULL, 'necunoscut', NULL,
         'necunoscut', '[]', 'planificat', NULL, NULL, NULL);
  IF s.categorie <> 'THC' OR s.km_start_m <> 28400 OR s.lungime_teava_m IS NOT NULL THEN RAISE EXCEPTION 't_creare FAIL: THC %', to_jsonb(s); END IF;
  s := public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), pg_temp.st_v('c1'), NULL, NULL, ' td 15 ', 'Drum sintetic DS 2', NULL, NULL, NULL, NULL, NULL, 'fir_curent', NULL,
         'necunoscut', NULL, 'planificat', NULL, NULL, NULL);
  IF s.cod <> 'TD15' OR s.km_start_m IS NOT NULL THEN RAISE EXCEPTION 't_creare FAIL: TD15 %', to_jsonb(s); END IF;
  s := public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), pg_temp.st_v('c1'), NULL, NULL, 'tcf 2', 'Cale ferata sintetica', NULL, NULL, NULL, NULL, NULL, 'tub_protectie', NULL,
         'foraj_orizontal', NULL, 'planificat', NULL, NULL, NULL);
  IF s.cod <> 'TCF2' OR s.categorie <> 'TCF' THEN RAISE EXCEPTION 't_creare FAIL: TCF2 %', to_jsonb(s); END IF;
  PERFORM pg_temp.st_postgres();
  IF NOT pg_temp.st_refuza('ed', pg_temp.st_sql('a0000000-0000-4000-8000-000000000130', pg_temp.st_v('c1'), NULL, NULL, 'TA4', 'Alt text', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), 'CT409')
     -- forme invalide ale codului: CF (vechiul prefix de cale ferata) nu mai e acceptat; litera la final ramane refuzata
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'CF1', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'CF', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TCF02', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD014', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD0', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TX4', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD1000', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD14A', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '22023')
     -- cod dublu (forma canonica) = 23505
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'td14', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '23505')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TCF2', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '23505')
     -- denumirea goala; tubul la lest; data la planificat; data viitoare; 3 zecimale; km doar „de la”; km inversati; tip / metoda / executie in afara listei
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD16', '  ', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD16', chr(9) || chr(10), NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD16', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', '10', 'necunoscut', NULL, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD16', 'x', NULL, NULL, NULL, NULL, NULL, 'necunoscut', '10', 'necunoscut', NULL, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD16', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', '2026-01-01', NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD16', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'executat', '2099-01-01', NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD16', 'x', NULL, NULL, NULL, NULL, '12.345', 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD16', 'x', NULL, NULL, 100, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD16', 'x', NULL, NULL, 200, 100, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD16', 'x', NULL, NULL, NULL, NULL, NULL, 'teava', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD16', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, NULL, NULL, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD16', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'gata', NULL, NULL), '22023')
     -- crearea cu motiv = 22023
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD16', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, 'motiv'), '22023') THEN
    RAISE EXCEPTION 't_creare FAIL: refuzurile';
  END IF;
  IF (SELECT count(*) FROM public.ctc_subtraversari WHERE carte_id = pg_temp.st_v('c1')) <> 5 OR (SELECT count(*) FROM public.ctc_subtraversari_istoric WHERE carte_id = pg_temp.st_v('c1')) <> 0
     OR (SELECT count(*) FROM public.ctc_subtraversari_intentii WHERE creat_de = pg_temp.st_u('ed')) <> 5 THEN
    RAISE EXCEPTION 't_creare FAIL: numaratori (refuzurile au scris ceva)';
  END IF;
  RAISE NOTICE 'DRY 20270130a t_creare OK';
END $t$;

-- ── t_planse ──
DO $t$
DECLARE s public.ctc_subtraversari%ROWTYPE; s2 public.ctc_subtraversari%ROWTYPE; v_k uuid := 'b0000000-0000-4000-8000-000000000130'; h public.ctc_subtraversari_istoric%ROWTYPE;
  v_21 text;
BEGIN
  PERFORM pg_temp.st_ca('ed');
  -- doua planse (detaliu de executie + plan de situatie), in ordinea data; numarul fara alb la capete
  s := public.fn_ctc_subtraversare_salveaza(v_k, pg_temp.st_v('c1'), NULL, NULL, 'TD20', 'Drum sintetic DS 20', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut',
         '[{"numar": " DE-SINT-20 ", "fel": "detaliu_executie"}, {"numar": "PS-SINT-20", "fel": "plan_situatie"}]', 'planificat', NULL, NULL, NULL);
  IF s.planse IS DISTINCT FROM '[{"numar": "DE-SINT-20", "fel": "detaliu_executie"}, {"numar": "PS-SINT-20", "fel": "plan_situatie"}]'::jsonb THEN
    RAISE EXCEPTION 't_planse FAIL: lista %', s.planse;
  END IF;
  -- aceeasi lista scrisa altfel (cheile in alta ordine, alb la capete) pe aceeasi cheie = acelasi rand
  s2 := public.fn_ctc_subtraversare_salveaza(v_k, pg_temp.st_v('c1'), NULL, NULL, 'td 20', 'Drum sintetic DS 20', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut',
          '[{"fel": "detaliu_executie", "numar": "DE-SINT-20"}, {"fel": "plan_situatie", "numar": "PS-SINT-20  "}]', 'planificat', NULL, NULL, NULL);
  IF s2.id <> s.id THEN RAISE EXCEPTION 't_planse FAIL: retry cu aceeasi lista'; END IF;
  PERFORM set_config('dry.s20', s.id::text, true);
  PERFORM pg_temp.st_postgres();
  v_21 := (SELECT jsonb_agg(jsonb_build_object('numar', 'P-' || g, 'fel', 'altul'))::text FROM generate_series(1, 21) g);
  -- alta lista pe aceeasi cheie (ordinea schimbata) = CT409
  IF NOT pg_temp.st_refuza('ed', pg_temp.st_sql('b0000000-0000-4000-8000-000000000130', pg_temp.st_v('c1'), NULL, NULL, 'TD20', 'Drum sintetic DS 20', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut',
          '[{"numar": "PS-SINT-20", "fel": "plan_situatie"}, {"numar": "DE-SINT-20", "fel": "detaliu_executie"}]', 'planificat', NULL, NULL), 'CT409')
     -- numar repetat (fara deosebire de majuscule); fel in afara listei; fel lipsa; cheie in plus; numar gol / doar alb / peste 60; numar ne-text; 21 de planse; obiect
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD21', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', '[{"numar": "PL-1", "fel": "detaliu_executie"}, {"numar": "pl-1", "fel": "plan_situatie"}]', 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD21', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', '[{"numar": "PL-1", "fel": "altul"}, {"numar": "PL-1 ", "fel": "altul"}]', 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD21', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', '[{"numar": "PL-1", "fel": "sectiune"}]', 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD21', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', '[{"numar": "PL-1"}]', 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD21', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', '[{"numar": "PL-1", "fel": "altul", "pagina": 2}]', 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD21', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', '[{"numar": "", "fel": "altul"}]', 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD21', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', '[{"numar": "\t\n", "fel": "altul"}]', 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD21', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', jsonb_build_array(jsonb_build_object('numar', repeat('x', 61), 'fel', 'altul'))::text, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD21', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', '[{"numar": 7, "fel": "altul"}]', 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD21', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', v_21, 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD21', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', '{"numar": "PL-1", "fel": "altul"}', 'planificat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TD21', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', '["PL-1"]', 'planificat', NULL, NULL), '22023') THEN
    RAISE EXCEPTION 't_planse FAIL: refuzurile';
  END IF;
  -- 20 de planse = plafonul (trec); 60 de caractere = plafonul numarului (trece)
  PERFORM pg_temp.st_ca('ed');
  s2 := public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), pg_temp.st_v('c1'), NULL, NULL, 'TD22', 'Drum sintetic DS 22', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut',
          (SELECT jsonb_agg(jsonb_build_object('numar', CASE WHEN g = 1 THEN repeat('y', 60) ELSE 'P-' || g END, 'fel', 'necunoscut') ORDER BY g) FROM generate_series(1, 20) g),
          'planificat', NULL, NULL, NULL);
  IF jsonb_array_length(s2.planse) <> 20 OR s2.planse -> 0 ->> 'numar' <> repeat('y', 60) THEN RAISE EXCEPTION 't_planse FAIL: plafoanele'; END IF;
  -- modificarea listei (a treia plansa, fel altul) = v2 + istoric cu lista de dinainte / de dupa
  s := public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), pg_temp.st_v('c1'), s.id, 1, 'TD20', 'Drum sintetic DS 20', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut',
         '[{"numar": "DE-SINT-20", "fel": "detaliu_executie"}, {"numar": "PS-SINT-20", "fel": "plan_situatie"}, {"numar": "PR-SINT-20", "fel": "altul"}]', 'planificat', NULL, NULL,
         'profilul longitudinal adaugat');
  PERFORM pg_temp.st_postgres();
  IF s.versiune <> 2 OR jsonb_array_length(s.planse) <> 3 OR s.planse -> 2 ->> 'fel' <> 'altul' THEN RAISE EXCEPTION 't_planse FAIL: v2 %', to_jsonb(s); END IF;
  SELECT h0.* INTO h FROM public.ctc_subtraversari_istoric h0 WHERE h0.subtraversare_id = s.id;
  IF (SELECT count(*) FROM public.ctc_subtraversari_istoric WHERE subtraversare_id = s.id) <> 1 OR h.operatie <> 'modificare' OR h.motiv <> 'profilul longitudinal adaugat'
     OR jsonb_array_length(h.inainte -> 'planse') <> 2 OR jsonb_array_length(h.dupa -> 'planse') <> 3 OR h.de <> pg_temp.st_u('ed') THEN
    RAISE EXCEPTION 't_planse FAIL: istoricul %', to_jsonb(h);
  END IF;
  -- UPDATE direct (postgres cu JWT, versiune + 1 si motiv): o lista invalida = 23514 (CHECK-ul), NULL = 23502 (NOT NULL)
  PERFORM set_config('request.jwt.claim.sub', pg_temp.st_u('ed')::text, true);
  IF NOT pg_temp.st_refuza(NULL, format('UPDATE public.ctc_subtraversari SET planse = %L, versiune = versiune + 1, motiv_modificare = ''m'' WHERE id = %s',
          '[{"numar": "A", "fel": "altul"}, {"numar": "a", "fel": "altul"}]', s.id), '23514')
     OR NOT pg_temp.st_refuza(NULL, format('UPDATE public.ctc_subtraversari SET planse = %L, versiune = versiune + 1, motiv_modificare = ''m'' WHERE id = %s',
          '[{"numar": "A", "fel": "sectiune"}]', s.id), '23514')
     OR NOT pg_temp.st_refuza(NULL, format('UPDATE public.ctc_subtraversari SET planse = NULL, versiune = versiune + 1, motiv_modificare = ''m'' WHERE id = %s', s.id), '23502') THEN
    PERFORM set_config('request.jwt.claim.sub', '', true);
    RAISE EXCEPTION 't_planse FAIL: CHECK-ul listei pe calea directa';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  RAISE NOTICE 'DRY 20270130a t_planse OK';
END $t$;

-- ── t_legaturi ──
DO $t$
DECLARE u1 public.ctc_carte_unitati%ROWTYPE; u2 public.ctc_carte_unitati%ROWTYPE; u3 public.ctc_carte_unitati%ROWTYPE; uc2 public.ctc_carte_unitati%ROWTYPE;
  s public.ctc_subtraversari%ROWTYPE;
BEGIN
  PERFORM pg_temp.st_ca('ed');
  u1 := public.fn_ctc_unitate_adauga(pg_temp.st_v('c1'), 'subtraversare', 'U-TD17', 'Subtraversare sintetica', 'conducta', 'interval_km', 50000, 50040, NULL, NULL, 'normala');
  u2 := public.fn_ctc_unitate_adauga(pg_temp.st_v('c1'), 'tronson', 'U-T10', 'Tronson sintetic', 'conducta', 'interval_km', 0, 60000, NULL, NULL, 'normala');
  u3 := public.fn_ctc_unitate_adauga(pg_temp.st_v('c1'), 'subtraversare', 'U-TA9', 'A doua subtraversare', 'conducta', 'interval_km', 51000, 51020, NULL, NULL, 'normala');
  uc2 := public.fn_ctc_unitate_adauga(pg_temp.st_v('c2'), 'subtraversare', 'U-C2', 'Subtraversarea altei carti', 'conducta', 'interval_km', 100, 120, NULL, NULL, 'normala');
  PERFORM set_config('dry.u1', u1.id::text, true); PERFORM set_config('dry.u3', u3.id::text, true);
  s := public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), pg_temp.st_v('c1'), NULL, NULL, 'TD17', 'Drum sintetic DS 3', u1.id, pg_temp.st_v('t1'), 50000, 50040, 40,
         'tub_protectie', NULL, 'sapatura_deschisa', NULL, 'executat', NULL, NULL, NULL);
  IF s.unitate_id <> u1.id OR s.tronson_id <> pg_temp.st_v('t1') OR s.lungime_tub_m IS NOT NULL THEN RAISE EXCEPTION 't_legaturi FAIL: legarea %', to_jsonb(s); END IF;
  PERFORM set_config('dry.s17', s.id::text, true);
  PERFORM pg_temp.st_postgres();
  IF NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TA9', 'x', u2.id, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '23514')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TA9', 'x', uc2.id, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '23514')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TA9', 'x', 999999999, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '23514')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TA9', 'x', u1.id, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '23505')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TA9', 'x', NULL, pg_temp.st_v('t2'), NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '23514')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), NULL, NULL, 'TA9', 'x', NULL, 999999999, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL), '23514') THEN
    RAISE EXCEPTION 't_legaturi FAIL: refuzurile';
  END IF;
  -- unitatea retrasa (S0a): legatura ramane cat nu se schimba (alta modificare trece); legarea unei unitati retrase = 23514
  PERFORM pg_temp.st_ca('ed');
  PERFORM public.fn_ctc_unitate_retrage(u1.id, 'dry-run 20270130a');
  PERFORM public.fn_ctc_unitate_retrage(u3.id, 'dry-run 20270130a');
  s := public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), pg_temp.st_v('c1'), s.id, 1, 'TD17', 'Drum sintetic DS 3', u1.id, pg_temp.st_v('t1'), 50000, 50040, 40,
         'tub_protectie', 38, 'sapatura_deschisa', '[{"numar": "DE-SINT-17", "fel": "detaliu_executie"}]', 'executat', NULL, NULL, 'lungimea tubului citita din plansa');
  IF s.versiune <> 2 OR s.unitate_id <> u1.id OR s.lungime_tub_m <> 38 THEN RAISE EXCEPTION 't_legaturi FAIL: unitate retrasa neschimbata %', to_jsonb(s); END IF;
  PERFORM pg_temp.st_postgres();
  IF NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), pg_temp.st_v('s17'), 2, 'TD17', 'Drum sintetic DS 3', u3.id, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, 'mutata'), '23514') THEN
    RAISE EXCEPTION 't_legaturi FAIL: legarea unei unitati retrase';
  END IF;
  RAISE NOTICE 'DRY 20270130a t_legaturi OK';
END $t$;

-- ── t_modificare ──
DO $t$
DECLARE s public.ctc_subtraversari%ROWTYPE; v_id bigint; h public.ctc_subtraversari_istoric%ROWTYPE;
BEGIN
  SELECT x.id INTO v_id FROM public.ctc_subtraversari x WHERE x.carte_id = pg_temp.st_v('c1') AND x.cod = 'TD14';
  PERFORM set_config('dry.s14', v_id::text, true);
  IF NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), v_id, 1, 'TD14', 'Drum sintetic DS 1', NULL, NULL, 42055, 42130, '75', 'tub_protectie', '70', 'foraj_orizontal', NULL, 'executat', NULL, NULL), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), v_id, 1, 'TD14', 'Drum sintetic DS 1', NULL, NULL, 42055, 42130, '75', 'tub_protectie', '70', 'foraj_orizontal', NULL, 'executat', NULL, chr(9)), '22023')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), v_id, 3, 'TD14', 'Drum sintetic DS 1', NULL, NULL, 42055, 42130, '75', 'tub_protectie', '70', 'foraj_orizontal', NULL, 'executat', NULL, 'm'), '40001')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c2'), v_id, 1, 'TD14', 'Drum sintetic DS 1', NULL, NULL, 42055, 42130, '75', 'tub_protectie', '70', 'foraj_orizontal', NULL, 'executat', NULL, 'm'), '23514')
     -- recodarea unei subtraversari in CF prin RPC = 22023
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), v_id, 1, 'CF14', 'Drum sintetic DS 1', NULL, NULL, 42055, 42130, '75', 'tub_protectie', '70', 'foraj_orizontal', NULL, 'executat', NULL, 'm'), '22023') THEN
    RAISE EXCEPTION 't_modificare FAIL: refuzurile';
  END IF;
  PERFORM pg_temp.st_ca('ed');
  s := public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), pg_temp.st_v('c1'), v_id, 1, 'TD14', 'Drum sintetic DS 1', NULL, pg_temp.st_v('t1'), 42055, 42130, 75, 'tub_protectie', 72.5,
         'foraj_orizontal', '[{"numar": "PL-SINTETIC-14", "fel": "detaliu_executie"}, {"numar": "PS-SINTETIC-14", "fel": "plan_situatie"}]', 'executat', DATE '2026-06-02',
         'tubul masurat', '  tubul masurat pe teren  ');
  IF s.versiune <> 2 OR s.motiv_modificare <> 'tubul masurat pe teren' OR s.lungime_tub_m <> 72.5 OR s.observatii <> 'tubul masurat' OR s.creat_de <> pg_temp.st_u('ed')
     OR jsonb_array_length(s.planse) <> 2 THEN
    RAISE EXCEPTION 't_modificare FAIL: v2 %', to_jsonb(s);
  END IF;
  PERFORM pg_temp.st_postgres();
  SELECT h0.* INTO h FROM public.ctc_subtraversari_istoric h0 WHERE h0.subtraversare_id = v_id;
  IF (SELECT count(*) FROM public.ctc_subtraversari_istoric WHERE subtraversare_id = v_id) <> 1 OR h.operatie <> 'modificare' OR h.motiv <> 'tubul masurat pe teren'
     OR (h.inainte ->> 'lungime_tub_m')::numeric <> 70 OR (h.dupa ->> 'lungime_tub_m')::numeric <> 72.5 OR h.de <> pg_temp.st_u('ed') OR h.proiect_id <> pg_temp.st_v('p1')
     OR h.inainte -> 'planse' IS DISTINCT FROM '[]'::jsonb OR jsonb_array_length(h.dupa -> 'planse') <> 2 THEN
    RAISE EXCEPTION 't_modificare FAIL: istoricul %', to_jsonb(h);
  END IF;
  -- UPDATE direct ca postgres (cu JWT, ca sa treaca de proveniena): fara versiune + 1 = 23514; carte / proiect inghetate = 23514; CF = 23514 (CHECK-urile
  -- pe liste, revalidate de migrare)
  PERFORM set_config('request.jwt.claim.sub', pg_temp.st_u('ed')::text, true);
  IF NOT pg_temp.st_refuza(NULL, format('UPDATE public.ctc_subtraversari SET denumire = ''x'' WHERE id = %s', v_id), '23514')
     OR NOT pg_temp.st_refuza(NULL, format('UPDATE public.ctc_subtraversari SET carte_id = %s, versiune = versiune + 1, motiv_modificare = ''m'' WHERE id = %s', pg_temp.st_v('c2'), v_id), '23514')
     OR NOT pg_temp.st_refuza(NULL, format('UPDATE public.ctc_subtraversari SET proiect_id = %s, versiune = versiune + 1, motiv_modificare = ''m'' WHERE id = %s', pg_temp.st_v('p2'), v_id), '23514')
     OR NOT pg_temp.st_refuza(NULL, format('UPDATE public.ctc_subtraversari SET creat_de = gen_random_uuid(), versiune = versiune + 1, motiv_modificare = ''m'' WHERE id = %s', v_id), '23514')
     OR NOT pg_temp.st_refuza(NULL, format('UPDATE public.ctc_subtraversari SET denumire = %L, versiune = versiune + 1, motiv_modificare = %L WHERE id = %s', 'x', chr(9), v_id), '23514')
     OR NOT pg_temp.st_refuza(NULL, format('UPDATE public.ctc_subtraversari SET denumire = %L, versiune = versiune + 1, motiv_modificare = ''m'' WHERE id = %s', chr(9) || 'x', v_id), '23514')
     OR NOT pg_temp.st_refuza(NULL, format('UPDATE public.ctc_subtraversari SET categorie = ''CF'', cod = ''CF14'', versiune = versiune + 1, motiv_modificare = ''m'' WHERE id = %s', v_id), '23514') THEN
    PERFORM set_config('request.jwt.claim.sub', '', true);
    RAISE EXCEPTION 't_modificare FAIL: garda UPDATE direct';
  END IF;
  -- INSERT direct ca postgres (cu JWT): garda SUPRASCRIE proveniența, proiectul și versiunea date de client (L08); apoi anulat (subtranzacție)
  BEGIN
    INSERT INTO public.ctc_subtraversari (carte_id, proiect_id, categorie, cod, denumire, tip, metoda, executie, creat_de, actualizat_de, versiune)
    VALUES (pg_temp.st_v('c1'), pg_temp.st_v('p2'), 'TCF', 'TCF7', 'x', 'lest', 'necunoscut', 'planificat', '00000000-0000-4000-8000-00000000dead',
            '00000000-0000-4000-8000-00000000dead', 5)
    RETURNING * INTO s;
    IF s.creat_de <> pg_temp.st_u('ed') OR s.actualizat_de <> pg_temp.st_u('ed') OR s.proiect_id <> pg_temp.st_v('p1') OR s.versiune <> 1 OR s.planse IS DISTINCT FROM '[]'::jsonb THEN
      RAISE EXCEPTION 't_modificare FAIL: provenienta / proiectul / versiunea din client (%)', to_jsonb(s);
    END IF;
    RAISE EXCEPTION 'st_proba_anulata';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'st_proba_anulata' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  -- fara cont logat (sesiune administrativa) = 42501 chiar si pentru postgres
  IF NOT pg_temp.st_refuza(NULL, format('UPDATE public.ctc_subtraversari SET denumire = ''x'', versiune = versiune + 1, motiv_modificare = ''m'' WHERE id = %s', v_id), '42501') THEN
    RAISE EXCEPTION 't_modificare FAIL: fara cont logat';
  END IF;
  RAISE NOTICE 'DRY 20270130a t_modificare OK';
END $t$;

-- ── t_anulare ──
DO $t$
DECLARE s public.ctc_subtraversari%ROWTYPE; v_id bigint := pg_temp.st_v('s14');
BEGIN
  IF NOT pg_temp.st_refuza('ed', format('SELECT public.fn_ctc_subtraversare_anuleaza(gen_random_uuid(), %s, 2, ''  '')', v_id), '22023')
     OR NOT pg_temp.st_refuza('ed', format('SELECT public.fn_ctc_subtraversare_anuleaza(gen_random_uuid(), %s, 2, %L)', v_id, chr(9) || chr(10)), '22023')
     OR NOT pg_temp.st_refuza('ed', format('SELECT public.fn_ctc_subtraversare_anuleaza(gen_random_uuid(), %s, 1, ''dublura'')', v_id), '40001')
     OR NOT pg_temp.st_refuza('vw', format('SELECT public.fn_ctc_subtraversare_anuleaza(gen_random_uuid(), %s, 2, ''dublura'')', v_id), '42501')
     OR NOT pg_temp.st_refuza('rs', format('SELECT public.fn_ctc_subtraversare_anuleaza(gen_random_uuid(), %s, 2, ''dublura'')', v_id), '42501') THEN
    RAISE EXCEPTION 't_anulare FAIL: refuzurile';
  END IF;
  PERFORM pg_temp.st_ca('ed');
  s := public.fn_ctc_subtraversare_anuleaza(gen_random_uuid(), v_id, 2, 'introdusa pe cartea gresita');
  IF s.stare <> 'anulata' OR s.motiv_anulare <> 'introdusa pe cartea gresita' OR s.anulata_de <> pg_temp.st_u('ed') OR s.anulata_la IS NULL OR s.versiune <> 2
     OR s.lungime_tub_m <> 72.5 OR jsonb_array_length(s.planse) <> 2 THEN
    RAISE EXCEPTION 't_anulare FAIL: anularea %', to_jsonb(s);
  END IF;
  -- codul se refoloseste dupa anulare
  s := public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), pg_temp.st_v('c1'), NULL, NULL, 'TD14', 'Drum sintetic DS 1 (refacut)', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL,
         'necunoscut', NULL, 'planificat', NULL, NULL, NULL);
  IF s.versiune <> 1 OR s.id = v_id THEN RAISE EXCEPTION 't_anulare FAIL: refolosirea codului'; END IF;
  PERFORM pg_temp.st_postgres();
  IF (SELECT count(*) FROM public.ctc_subtraversari_istoric WHERE subtraversare_id = v_id AND operatie = 'anulare' AND motiv = 'introdusa pe cartea gresita') <> 1
     OR NOT pg_temp.st_refuza('ed', format('SELECT public.fn_ctc_subtraversare_anuleaza(gen_random_uuid(), %s, 2, ''din nou'')', v_id), '23514')
     OR NOT pg_temp.st_refuza('ed', pg_temp.st_sql(NULL, pg_temp.st_v('c1'), v_id, 2, 'TD14', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL, 'planificat', NULL, 'dupa anulare'), '23514')
     OR NOT pg_temp.st_refuza(NULL, format('DELETE FROM public.ctc_subtraversari WHERE id = %s', v_id), '23514')
     OR NOT pg_temp.st_refuza(NULL, 'DELETE FROM public.ctc_subtraversari_intentii', '23514')
     OR NOT pg_temp.st_refuza(NULL, 'UPDATE public.ctc_subtraversari_istoric SET motiv = ''x''', '23514') THEN
    RAISE EXCEPTION 't_anulare FAIL: dupa anulare / stergeri';
  END IF;
  -- reactivarea DIRECTĂ a unei anulate (postgres cu JWT, versiune + 1 și motiv, ca o modificare „corectă”) = 23514: anulata e finală
  PERFORM set_config('request.jwt.claim.sub', pg_temp.st_u('ed')::text, true);
  IF NOT pg_temp.st_refuza(NULL, format('UPDATE public.ctc_subtraversari SET stare = ''activa'', motiv_anulare = NULL, anulata_de = NULL, anulata_la = NULL, versiune = versiune + 1, motiv_modificare = ''reactivare'' WHERE id = %s', v_id), '23514') THEN
    PERFORM set_config('request.jwt.claim.sub', '', true);
    RAISE EXCEPTION 't_anulare FAIL: reactivarea directa';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  RAISE NOTICE 'DRY 20270130a t_anulare OK';
END $t$;

-- ── t_citire ──
DO $t$
DECLARE s public.ctc_subtraversari%ROWTYPE; v_n1 integer; v_n2 integer; v_h integer; v_i integer; v_ni integer;
BEGIN
  -- rs scrie pe P2 (permis)
  PERFORM pg_temp.st_ca('rs');
  s := public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), pg_temp.st_v('c2'), NULL, NULL, 'TCF1', 'Cale ferata sintetica', NULL, pg_temp.st_v('t2'), 300, 340, 40, 'tub_protectie', 36,
         'foraj_orizontal', '[{"numar": "PS-SINT-CF", "fel": "plan_situatie"}]', 'planificat', NULL, NULL, NULL);
  SELECT count(*) FILTER (WHERE carte_id = pg_temp.st_v('c1')), count(*) FILTER (WHERE carte_id = pg_temp.st_v('c2')) INTO v_n1, v_n2 FROM public.ctc_subtraversari;
  SELECT count(*) INTO v_h FROM public.ctc_subtraversari_istoric WHERE carte_id IN (pg_temp.st_v('c1'), pg_temp.st_v('c2'));
  SELECT count(*) INTO v_i FROM public.ctc_subtraversari_intentii;
  PERFORM pg_temp.st_postgres();
  IF v_n1 <> 0 OR v_n2 <> 1 OR v_h <> 0 OR v_i <> 1 THEN RAISE EXCEPTION 't_citire FAIL: rs vede % / % / istoric % / chei %', v_n1, v_n2, v_h, v_i; END IF;
  PERFORM pg_temp.st_ca('vw');
  SELECT count(*) FILTER (WHERE carte_id = pg_temp.st_v('c1')), count(*) FILTER (WHERE carte_id = pg_temp.st_v('c2')) INTO v_n1, v_n2 FROM public.ctc_subtraversari;
  SELECT count(*) INTO v_h FROM public.ctc_subtraversari_istoric WHERE carte_id IN (pg_temp.st_v('c1'), pg_temp.st_v('c2'));
  SELECT count(*) INTO v_i FROM public.ctc_subtraversari_intentii;
  PERFORM pg_temp.st_postgres();
  -- c1: TA4, TD14 anulata, THC, TD15, TCF2, TD20, TD22, TD17, TD14 refacut = 9; istoric: TD20 v2, TD17 v2, TD14 v2, TD14 anulare = 4; vw n-a scris nicio cheie
  IF v_n1 <> 9 OR v_n2 <> 1 OR v_h <> 4 OR v_i <> 0 THEN RAISE EXCEPTION 't_citire FAIL: vw vede % / % / istoric % / chei %', v_n1, v_n2, v_h, v_i; END IF;
  PERFORM pg_temp.st_ca('ni');
  SELECT count(*) INTO v_ni FROM public.ctc_subtraversari;
  PERFORM pg_temp.st_postgres();
  IF v_ni <> 0 THEN RAISE EXCEPTION 't_citire FAIL: ni vede % randuri', v_ni; END IF;
  RAISE NOTICE 'DRY 20270130a t_citire OK';
END $t$;

DO $t$ BEGIN RAISE NOTICE 'DRY 20270130a TOTUL OK'; END $t$;
ROLLBACK;
