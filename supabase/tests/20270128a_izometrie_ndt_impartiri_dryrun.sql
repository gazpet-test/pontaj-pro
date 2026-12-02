-- DRY 20270128a_izometrie_ndt_impartiri: se ruleaza DUPA aplicarea migrarii (pe 20270114a + 20270115b + 20270116a + 20270120a + 20270121a + 20270124a
-- [+ 20270125a]), intr-o singura tranzactie cu ROLLBACK la final (nimic ramane), pe clona PG17 (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite
-- (scripts/pglite/test_izometrie_ndt_impartiri_local.mjs). Fiecare bloc scrie NOTICE 'DRY 20270128a <bloc> ok …'; orice abatere = exceptie.
-- Valorile asteptate vin din regulile scrise in antetul migrarii (cheia = intentia, CAS pe stare, o cerere in lucru pe sursa, 3 care costa pe sursa,
-- dreptul buletinelor pe proiectul din CALE, doar SELECT pentru clienti) si din review-ul PR #1255 r1, nu din codul testat (L25).
-- Identitatea: ambele surse JWT + SET LOCAL ROLE authenticated, verificate la fiecare schimbare (auth.uid, current_user, rol fara BYPASSRLS).
-- Conturi SINTETICE (uuid-uri f3200000-…): a = owner, b = managerul proiectului P1 (fisa 9251), c = managerul P2 (fisa 9252), d = 'executie' editor
-- (citeste P1, fara dreptul buletinelor), g = fara modul. P1 are tronsonul T1, P2 tronsonul T2.
-- FIXTURI: pe clona, daca employees / profiles / executie_tronsoane cer alte coloane NOT NULL, se completeaza DOAR blocul FIXTURI.
-- Constrangerile productiei cunoscute (22.11.2026): employees.department NOT NULL, profiles.role explicit, o fisa = un cont, user_module_access.module → app_modules(key).
BEGIN;
SET LOCAL search_path = public, pg_temp;
CREATE TEMP TABLE ni_fix (k text PRIMARY KEY, id bigint) ON COMMIT DROP;
CREATE TEMP TABLE ni_val (k text PRIMARY KEY, v text) ON COMMIT DROP;
GRANT SELECT, INSERT ON ni_fix, ni_val TO authenticated;
GRANT SELECT ON ni_fix, ni_val TO anon;

-- ── t_migrare: preconditia (migrarea aplicata) ──
DO $t$
BEGIN
  IF to_regclass('public.sud_impartiri') IS NULL
     OR to_regprocedure('public.fn_sud_impartire_valida(jsonb, integer)') IS NULL
     OR to_regprocedure('public.fn_sud_impartire_rezerva(uuid, text, text, integer, text)') IS NULL
     OR to_regprocedure('public.fn_sud_impartire_salveaza(uuid, jsonb, numeric, boolean, text)') IS NULL
     OR (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\_sud\_%') <> 30 THEN
    RAISE EXCEPTION 't_migrare FAIL: migrarea 20270128a nu e aplicata';
  END IF;
  RAISE NOTICE 'DRY 20270128a t_migrare ok';
END $t$;

-- ── FIXTURI (identitati sintetice; id-urile proiectelor / tronsoanelor vin din RETURNING) ──
DO $fix$
DECLARE v bigint; v_t bigint;
BEGIN
  INSERT INTO public.employees (id, name, department) VALUES (9251, 'DRY IMP MP UNU', 'Executie'), (9252, 'DRY IMP MP DOI', 'Executie');
  IF to_regclass('auth.users') IS NOT NULL THEN
    INSERT INTO auth.users (id) SELECT x::uuid FROM unnest(ARRAY['f3200000-0000-4000-8000-0000000000a1', 'f3200000-0000-4000-8000-0000000000b1',
      'f3200000-0000-4000-8000-0000000000c1', 'f3200000-0000-4000-8000-0000000000d1', 'f3200000-0000-4000-8000-0000000000f1']) x
    ON CONFLICT (id) DO NOTHING;
  END IF;
  INSERT INTO public.profiles (id, is_owner, employee_id, role) VALUES
    ('f3200000-0000-4000-8000-0000000000a1', true, NULL, 'teren'), ('f3200000-0000-4000-8000-0000000000b1', false, 9251, 'teren'),
    ('f3200000-0000-4000-8000-0000000000c1', false, 9252, 'teren'), ('f3200000-0000-4000-8000-0000000000d1', false, NULL, 'teren'),
    ('f3200000-0000-4000-8000-0000000000f1', false, NULL, 'teren')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('executie', NULL, 'Executie', true, true)
    ON CONFLICT (key) DO NOTHING;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('f3200000-0000-4000-8000-0000000000d1', 'executie', 'editor');
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-IMP-P1', 'Dry impartiri P1', 9251) RETURNING id INTO v;
  INSERT INTO ni_fix VALUES ('p1', v);
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v, 'TR12') RETURNING id INTO v_t;
  INSERT INTO ni_fix VALUES ('t1', v_t);
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-IMP-P2', 'Dry impartiri P2', 9252) RETURNING id INTO v;
  INSERT INTO ni_fix VALUES ('p2', v);
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v, 'TR13') RETURNING id INTO v_t;
  INSERT INTO ni_fix VALUES ('t2', v_t);
  RAISE NOTICE 'DRY 20270128a fixturi ok: P1 %, P2 %', (SELECT id FROM ni_fix WHERE k = 'p1'), (SELECT id FROM ni_fix WHERE k = 'p2');
END $fix$;
CREATE FUNCTION pg_temp.ni_id(p text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT id FROM ni_fix WHERE k = p $f$;
CREATE FUNCTION pg_temp.ni_v(p text) RETURNS text LANGUAGE sql STABLE AS $f$ SELECT v FROM ni_val WHERE k = p $f$;
CREATE FUNCTION pg_temp.ni_u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('f3200000-0000-4000-8000-0000000000' || CASE p WHEN 'a' THEN 'a1' WHEN 'b' THEN 'b1' WHEN 'c' THEN 'c1' WHEN 'd' THEN 'd1' WHEN 'g' THEN 'f1' END)::uuid
$f$;
-- cheile de cerere (UUID-uri fixe, sintetice): K1 … K12
CREATE FUNCTION pg_temp.ni_k(p int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$ SELECT ('f32c0000-0000-4000-8000-' || lpad(p::text, 12, '0'))::uuid $f$;
-- calea sursei pe proiectul / tronsonul fixturii: <p>/<t>/<uuid>.pdf (uuid sintetic per sursa)
CREATE FUNCTION pg_temp.ni_cale(p_p text, p_t text, p_n int) RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT pg_temp.ni_id(p_p) || '/' || pg_temp.ni_id(p_t) || '/f32d0000-0000-4000-8000-' || lpad(p_n::text, 12, '0') || '.pdf'
$f$;
CREATE FUNCTION pg_temp.ni_sha(p_n int) RETURNS text LANGUAGE sql IMMUTABLE AS $f$ SELECT repeat(to_hex(p_n), 64 / length(to_hex(p_n))) $f$;
CREATE FUNCTION pg_temp.ni_ca(p text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE v uuid := pg_temp.ni_u(p);
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  IF auth.uid() IS DISTINCT FROM v OR current_user <> 'authenticated' OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'identitate gresita: uid % user %', auth.uid(), current_user;
  END IF;
END $f$;
-- rezultatul unei instructiuni intr-o sub-tranzactie: 'ok' sau SQLSTATE: mesaj (instructiunea e text scris in acest fisier, nu date externe)
CREATE FUNCTION pg_temp.ni_cod(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || ': ' || SQLERRM;
END $f$;
CREATE FUNCTION pg_temp.ni_astept(p_bloc text, p_ce text, p_rez text, p_cod text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_rez IS NULL OR (p_cod = 'ok' AND p_rez <> 'ok') OR (p_cod <> 'ok' AND left(p_rez, length(p_cod) + 1) <> p_cod || ':') THEN
    RAISE EXCEPTION '% FAIL: % = % (astepta %)', p_bloc, p_ce, coalesce(p_rez, 'NULL'), p_cod;
  END IF;
END $f$;
-- rezultatul valid minim (forma valideazaRezultatImpartire; supabase/tests/20270128a_impartiri_cazuri.json, pagina de baza): n pagini de raport PM 331
CREATE FUNCTION pg_temp.ni_rezultat(p_n int) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT jsonb_build_object('versiune', 1, 'pagini', (SELECT jsonb_agg(jsonb_build_object('pagina', i, 'tip', 'raport', 'metoda', 'PM', 'metoda_document', 'MT',
    'numar', '331', 'data', '2026-11-12', 'anexa_pagina', NULL, 'anexa_din', NULL, 'sursa', 'ai', 'motiv', NULL) ORDER BY i) FROM generate_series(1, p_n) i))
$f$;
CREATE FUNCTION pg_temp.ni_rez(p_k int, p_cale text, p_sha text, p_n int) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT public.fn_sud_impartire_rezerva(pg_temp.ni_k(p_k), p_cale, p_sha, p_n, 'claude-haiku-5-5')
$f$;
CREATE FUNCTION pg_temp.ni_rez_sql(p_k int, p_cale text, p_sha text, p_n int) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT format('SELECT public.fn_sud_impartire_rezerva(%L::uuid, %L, %L, %s, %L)', pg_temp.ni_k(p_k), p_cale, p_sha, p_n, 'claude-haiku-5-5')
$f$;

SET LOCAL ROLE authenticated;

-- ── t_valida: forma rezultatului (cazurile de baza; setul complet cu paritatea edge ↔ SQL e in proba PGlite) ──
DO $t$
DECLARE r jsonb := pg_temp.ni_rezultat(2);
BEGIN
  PERFORM pg_temp.ni_ca('b');
  IF public.fn_sud_impartire_valida(r, 2) IS NOT NULL THEN RAISE EXCEPTION 't_valida FAIL: rezultatul minim valid e refuzat: %', public.fn_sud_impartire_valida(r, 2); END IF;
  IF public.fn_sud_impartire_valida(r, 3) IS NULL THEN RAISE EXCEPTION 't_valida FAIL: alt numar de pagini acceptat'; END IF;
  IF public.fn_sud_impartire_valida(jsonb_set(r, '{pagini,1,pagina}', '1'), 2) IS NULL THEN RAISE EXCEPTION 't_valida FAIL: pagina repetata acceptata'; END IF;
  IF public.fn_sud_impartire_valida(jsonb_set(r, '{pagini,0,sursa}', '"text"'), 2) IS NULL THEN RAISE EXCEPTION 't_valida FAIL: sursa text acceptata'; END IF;
  IF public.fn_sud_impartire_valida(jsonb_set(r, '{pagini,0,data}', '"2026-02-30"'), 2) IS NULL THEN RAISE EXCEPTION 't_valida FAIL: data inexistenta acceptata'; END IF;
  IF public.fn_sud_impartire_valida(jsonb_set(r, '{pagini,0,numar}', to_jsonb(repeat('1', 31))), 2) IS NULL THEN RAISE EXCEPTION 't_valida FAIL: numar peste 30 acceptat'; END IF;
  IF public.fn_sud_impartire_valida(r || '{"propuneri": []}', 2) IS NULL THEN RAISE EXCEPTION 't_valida FAIL: cheie in plus acceptata'; END IF;
  IF public.fn_sud_impartire_valida(jsonb_set(r, '{pagini,0,metoda}', '"ALTA"'), 2) IS NULL THEN RAISE EXCEPTION 't_valida FAIL: metoda in afara listei acceptata'; END IF;
  RAISE NOTICE 'DRY 20270128a t_valida ok';
END $t$;

-- ── t_rezerva: cheie noua = nou; aceeasi cheie = in_curs (fara al doilea rand); alta cheie pe aceeasi sursa = 55006; cheie refolosita = 22023 ──
DO $t$
DECLARE c1 text := pg_temp.ni_cale('p1', 't1', 1); s1 text := pg_temp.ni_sha(1); j jsonb; v_n bigint;
BEGIN
  PERFORM pg_temp.ni_ca('b');
  j := pg_temp.ni_rez(1, c1, s1, 4);
  IF j->>'rezultat' IS DISTINCT FROM 'nou' OR (j->>'id') IS NULL THEN RAISE EXCEPTION 't_rezerva FAIL: prima rezervare = %', j; END IF;
  INSERT INTO ni_val VALUES ('id1', j->>'id');
  j := pg_temp.ni_rez(1, c1, s1, 4);
  IF j->>'rezultat' IS DISTINCT FROM 'in_curs' OR j->>'id' IS DISTINCT FROM pg_temp.ni_v('id1') THEN RAISE EXCEPTION 't_rezerva FAIL: a doua cu aceeasi cheie = %', j; END IF;
  SELECT count(*) INTO v_n FROM public.sud_impartiri WHERE cheie_idempotenta = pg_temp.ni_k(1);
  IF v_n <> 1 THEN RAISE EXCEPTION 't_rezerva FAIL: % randuri pe K1 (astepta 1)', v_n; END IF;
  PERFORM pg_temp.ni_astept('t_rezerva', 'alta cheie, aceeasi sursa in lucru', pg_temp.ni_cod(pg_temp.ni_rez_sql(2, c1, s1, 4)), '55006');
  PERFORM pg_temp.ni_astept('t_rezerva', 'K1 pe alta amprenta', pg_temp.ni_cod(pg_temp.ni_rez_sql(1, c1, pg_temp.ni_sha(2), 4)), '22023');
  PERFORM pg_temp.ni_astept('t_rezerva', 'K1 cu alt numar de pagini', pg_temp.ni_cod(pg_temp.ni_rez_sql(1, c1, s1, 5)), '22023');
  PERFORM pg_temp.ni_astept('t_rezerva', 'K1 pe alt fisier', pg_temp.ni_cod(pg_temp.ni_rez_sql(1, pg_temp.ni_cale('p1', 't1', 9), s1, 4)), '22023');
  -- intrari invalide: cale in afara formei, amprenta, pagini, model
  PERFORM pg_temp.ni_astept('t_rezerva', 'cale cu ..', pg_temp.ni_cod(pg_temp.ni_rez_sql(3, pg_temp.ni_id('p1') || '/' || pg_temp.ni_id('t1') || '/../x.pdf', s1, 4)), '22023');
  PERFORM pg_temp.ni_astept('t_rezerva', 'amprenta majuscule', pg_temp.ni_cod(pg_temp.ni_rez_sql(3, pg_temp.ni_cale('p1', 't1', 3), upper(pg_temp.ni_sha(10)), 4)), '22023');
  PERFORM pg_temp.ni_astept('t_rezerva', '41 de pagini', pg_temp.ni_cod(pg_temp.ni_rez_sql(3, pg_temp.ni_cale('p1', 't1', 3), pg_temp.ni_sha(3), 41)), '22023');
  PERFORM pg_temp.ni_astept('t_rezerva', 'model in afara formei', pg_temp.ni_cod(format('SELECT public.fn_sud_impartire_rezerva(%L::uuid, %L, %L, 4, %L)',
    pg_temp.ni_k(3), pg_temp.ni_cale('p1', 't1', 3), pg_temp.ni_sha(3), 'gpt-5')), '22023');
  -- tronsonul altui proiect sub calea P1 (L09: tinta Storage verificata, nu doar existenta)
  PERFORM pg_temp.ni_astept('t_rezerva', 'tronsonul P2 sub P1', pg_temp.ni_cod(pg_temp.ni_rez_sql(3, pg_temp.ni_id('p1') || '/' || pg_temp.ni_id('t2') || '/f32d0000-0000-4000-8000-000000000003.pdf', pg_temp.ni_sha(3), 4)), '22023');
  RAISE NOTICE 'DRY 20270128a t_rezerva ok';
END $t$;

-- ── t_drept: dreptul buletinelor pe proiectul din CALE; mesaj generic; anon fara EXECUTE ──
DO $t$
DECLARE c3 text := pg_temp.ni_cale('p1', 't1', 3); s3 text := pg_temp.ni_sha(3);
BEGIN
  PERFORM pg_temp.ni_ca('c');   -- MP-ul altui proiect
  PERFORM pg_temp.ni_astept('t_drept', 'MP P2 pe P1', pg_temp.ni_cod(pg_temp.ni_rez_sql(3, c3, s3, 4)), '42501');
  -- chiar pe cheia existenta K1 (raspunsul altuia nu se intoarce)
  PERFORM pg_temp.ni_astept('t_drept', 'MP P2 cu cheia K1', pg_temp.ni_cod(pg_temp.ni_rez_sql(1, pg_temp.ni_cale('p1', 't1', 1), pg_temp.ni_sha(1), 4)), '42501');
  PERFORM pg_temp.ni_ca('d');   -- executie editor: citeste P1, fara dreptul buletinelor
  PERFORM pg_temp.ni_astept('t_drept', 'executie editor', pg_temp.ni_cod(pg_temp.ni_rez_sql(3, c3, s3, 4)), '42501');
  PERFORM pg_temp.ni_ca('g');
  PERFORM pg_temp.ni_astept('t_drept', 'fara modul', pg_temp.ni_cod(pg_temp.ni_rez_sql(3, c3, s3, 4)), '42501');
  -- owner-ul: are dreptul (o cerere noua pe alta sursa)
  PERFORM pg_temp.ni_ca('a');
  IF pg_temp.ni_rez(4, pg_temp.ni_cale('p1', 't1', 4), pg_temp.ni_sha(4), 2)->>'rezultat' IS DISTINCT FROM 'nou' THEN RAISE EXCEPTION 't_drept FAIL: owner-ul nu poate rezerva'; END IF;
  RAISE NOTICE 'DRY 20270128a t_drept ok';
END $t$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $t$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '{"role": "anon"}', true);
  PERFORM pg_temp.ni_astept('t_anon', 'anon rezerva', pg_temp.ni_cod(format('SELECT public.fn_sud_impartire_rezerva(%L::uuid, %L, %L, 4, %L)',
    'f32c0000-0000-4000-8000-000000000099', '1/1/f32d0000-0000-4000-8000-000000000099.pdf', repeat('a', 64), 'claude-haiku-5-5')), '42501');
  PERFORM pg_temp.ni_astept('t_anon', 'anon citeste', pg_temp.ni_cod('SELECT count(*) FROM public.sud_impartiri'), '42501');
  RAISE NOTICE 'DRY 20270128a t_anon ok';
END $t$;
RESET ROLE;
SET LOCAL ROLE authenticated;

-- ── t_salveaza: doar autorul; forma validata; gata; repetarea identica = acelasi id; alta inchidere = 55000; rezervarea intoarce rezultatul ──
DO $t$
DECLARE r jsonb := pg_temp.ni_rezultat(4); j jsonb; v bigint;
BEGIN
  PERFORM pg_temp.ni_ca('c');
  PERFORM pg_temp.ni_astept('t_salveaza', 'alt cont inchide K1', pg_temp.ni_cod(format('SELECT public.fn_sud_impartire_salveaza(%L::uuid, %L::jsonb, 0.0014, true, NULL)', pg_temp.ni_k(1), r)), '42501');
  -- chiar si un cont CU dreptul buletinelor pe P1 (owner-ul): doar autorul cererii o inchide (L08)
  PERFORM pg_temp.ni_ca('a');
  PERFORM pg_temp.ni_astept('t_salveaza', 'owner-ul inchide cererea MP-ului', pg_temp.ni_cod(format('SELECT public.fn_sud_impartire_salveaza(%L::uuid, %L::jsonb, 0.0014, true, NULL)', pg_temp.ni_k(1), r)), '42501');
  PERFORM pg_temp.ni_ca('b');
  PERFORM pg_temp.ni_astept('t_salveaza', 'rezultat cu 3 pagini pe o sursa de 4', pg_temp.ni_cod(format('SELECT public.fn_sud_impartire_salveaza(%L::uuid, %L::jsonb, 0.0014, true, NULL)', pg_temp.ni_k(1), pg_temp.ni_rezultat(3))), '22023');
  PERFORM pg_temp.ni_astept('t_salveaza', 'si rezultat si eroare', pg_temp.ni_cod(format('SELECT public.fn_sud_impartire_salveaza(%L::uuid, %L::jsonb, 0.0014, true, %L)', pg_temp.ni_k(1), r, 'x')), '22023');
  PERFORM pg_temp.ni_astept('t_salveaza', 'cost negativ', pg_temp.ni_cod(format('SELECT public.fn_sud_impartire_salveaza(%L::uuid, %L::jsonb, -1, true, NULL)', pg_temp.ni_k(1), r)), '22023');
  PERFORM pg_temp.ni_astept('t_salveaza', 'cheie inexistenta', pg_temp.ni_cod(format('SELECT public.fn_sud_impartire_salveaza(%L::uuid, %L::jsonb, 0, true, NULL)', pg_temp.ni_k(11), r)), '22023');
  v := public.fn_sud_impartire_salveaza(pg_temp.ni_k(1), r, 0.0014, true, NULL);
  IF v::text IS DISTINCT FROM pg_temp.ni_v('id1') THEN RAISE EXCEPTION 't_salveaza FAIL: id %', v; END IF;
  IF public.fn_sud_impartire_salveaza(pg_temp.ni_k(1), r, 0.0014, true, NULL) IS DISTINCT FROM v THEN RAISE EXCEPTION 't_salveaza FAIL: repetarea identica'; END IF;
  PERFORM pg_temp.ni_astept('t_salveaza', 'alt rezultat dupa gata', pg_temp.ni_cod(format('SELECT public.fn_sud_impartire_salveaza(%L::uuid, %L::jsonb, 0.0014, true, NULL)', pg_temp.ni_k(1), jsonb_set(r, '{pagini,0,numar}', '"332"'))), '55000');
  PERFORM pg_temp.ni_astept('t_salveaza', 'eroare dupa gata', pg_temp.ni_cod(format('SELECT public.fn_sud_impartire_salveaza(%L::uuid, NULL, 0, true, %L)', pg_temp.ni_k(1), 'apel_ai_esuat')), '55000');
  j := pg_temp.ni_rez(1, pg_temp.ni_cale('p1', 't1', 1), pg_temp.ni_sha(1), 4);
  IF j->>'rezultat' IS DISTINCT FROM 'gata' OR j->'date' IS DISTINCT FROM r OR (j->>'cost_usd')::numeric IS DISTINCT FROM 0.0014 OR j->>'cost_cunoscut' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 't_salveaza FAIL: rezervarea dupa gata = %', j;
  END IF;
  IF (SELECT stare || '/' || (incheiat_la IS NOT NULL) || '/' || creat_de FROM public.sud_impartiri WHERE cheie_idempotenta = pg_temp.ni_k(1))
     IS DISTINCT FROM 'gata/true/' || pg_temp.ni_u('b') THEN
    RAISE EXCEPTION 't_salveaza FAIL: randul K1 nu e gata, cu autorul b';
  END IF;
  RAISE NOTICE 'DRY 20270128a t_salveaza ok';
END $t$;

-- ── t_plafon: pe aceeasi sursa, cel mult 3 cereri care costa (esuat cu 0 cunoscut nu se numara); esuat = intors, nu reluat ──
DO $t$
DECLARE c5 text := pg_temp.ni_cale('p1', 't1', 5); s5 text := pg_temp.ni_sha(5); j jsonb;
BEGIN
  PERFORM pg_temp.ni_ca('b');
  -- K5: inchisa inaintea apelului platit (plafon), 0 cunoscut → nu se numara
  PERFORM pg_temp.ni_rez(5, c5, s5, 2);
  PERFORM public.fn_sud_impartire_salveaza(pg_temp.ni_k(5), NULL, 0, true, 'plafon_depasit');
  j := pg_temp.ni_rez(5, c5, s5, 2);
  IF j->>'rezultat' IS DISTINCT FROM 'esuat' OR j->>'eroare_cod' IS DISTINCT FROM 'plafon_depasit' OR (j->>'cost_usd')::numeric <> 0 OR j->>'cost_cunoscut' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 't_plafon FAIL: K5 esuat = %', j;
  END IF;
  -- K6 (gata, platita), K7 (esuat cu cost necunoscut), K8 (esuat cu cost) = 3 care costa
  PERFORM pg_temp.ni_rez(6, c5, s5, 2); PERFORM public.fn_sud_impartire_salveaza(pg_temp.ni_k(6), pg_temp.ni_rezultat(2), 0.0014, true, NULL);
  PERFORM pg_temp.ni_rez(7, c5, s5, 2); PERFORM public.fn_sud_impartire_salveaza(pg_temp.ni_k(7), NULL, 0.02, false, 'apel_ai_esuat');
  PERFORM pg_temp.ni_rez(8, c5, s5, 2); PERFORM public.fn_sud_impartire_salveaza(pg_temp.ni_k(8), NULL, 0.0014, true, 'raspuns_ai_invalid');
  PERFORM pg_temp.ni_astept('t_plafon', 'a 4-a care costa pe sursa', pg_temp.ni_cod(pg_temp.ni_rez_sql(9, c5, s5, 2)), '54000');
  -- alta sursa a aceluiasi proiect: limita e pe sursa, nu pe proiect
  IF pg_temp.ni_rez(9, pg_temp.ni_cale('p1', 't1', 6), pg_temp.ni_sha(6), 2)->>'rezultat' IS DISTINCT FROM 'nou' THEN RAISE EXCEPTION 't_plafon FAIL: alta sursa refuzata'; END IF;
  RAISE NOTICE 'DRY 20270128a t_plafon ok';
END $t$;

-- ── t_necunoscut: cererea rezervata mai veche de 5 minute = necunoscut (nu se reia), iar alta cheie pe aceeasi sursa nu mai e blocata ──
RESET ROLE;
UPDATE public.sud_impartiri SET creat_la = now() - interval '6 minutes' WHERE cheie_idempotenta = pg_temp.ni_k(9);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE j jsonb;
BEGIN
  PERFORM pg_temp.ni_ca('b');
  j := pg_temp.ni_rez(9, pg_temp.ni_cale('p1', 't1', 6), pg_temp.ni_sha(6), 2);
  IF j->>'rezultat' IS DISTINCT FROM 'necunoscut' THEN RAISE EXCEPTION 't_necunoscut FAIL: %', j; END IF;
  IF pg_temp.ni_rez(10, pg_temp.ni_cale('p1', 't1', 6), pg_temp.ni_sha(6), 2)->>'rezultat' IS DISTINCT FROM 'nou' THEN RAISE EXCEPTION 't_necunoscut FAIL: alta cheie blocata de o cerere veche'; END IF;
  -- reluarea salvarii dupa 5 minute e permisa (ecranul: „Reia salvarea”)
  IF public.fn_sud_impartire_salveaza(pg_temp.ni_k(9), pg_temp.ni_rezultat(2), 0.0014, true, NULL) IS NULL THEN RAISE EXCEPTION 't_necunoscut FAIL: salvarea tarzie'; END IF;
  RAISE NOTICE 'DRY 20270128a t_necunoscut ok';
END $t$;

-- ── t_rls: citirea doar pe proiectele cu dreptul buletinelor; nicio scriere directa (L07) ──
DO $t$
DECLARE v_n bigint;
BEGIN
  PERFORM pg_temp.ni_ca('b');
  SELECT count(*) INTO v_n FROM public.sud_impartiri WHERE proiect_id = pg_temp.ni_id('p1');
  IF v_n < 7 THEN RAISE EXCEPTION 't_rls FAIL: MP-ul vede % cereri pe P1', v_n; END IF;
  PERFORM pg_temp.ni_astept('t_rls', 'INSERT direct', pg_temp.ni_cod(format('INSERT INTO public.sud_impartiri (proiect_id, tronson_id, cheie_idempotenta, fisier_path, fisier_sha256, nr_pagini, model, creat_de) VALUES (%s, %s, %L, %L, %L, 1, %L, auth.uid())',
    pg_temp.ni_id('p1'), pg_temp.ni_id('t1'), pg_temp.ni_k(12), pg_temp.ni_cale('p1', 't1', 12), pg_temp.ni_sha(12), 'claude-haiku-5-5')), '42501');
  PERFORM pg_temp.ni_astept('t_rls', 'UPDATE direct', pg_temp.ni_cod(format('UPDATE public.sud_impartiri SET stare = %L WHERE cheie_idempotenta = %L', 'rezervat', pg_temp.ni_k(1))), '42501');
  PERFORM pg_temp.ni_astept('t_rls', 'DELETE direct', pg_temp.ni_cod(format('DELETE FROM public.sud_impartiri WHERE cheie_idempotenta = %L', pg_temp.ni_k(1))), '42501');
  PERFORM pg_temp.ni_ca('c');
  IF (SELECT count(*) FROM public.sud_impartiri WHERE proiect_id = pg_temp.ni_id('p1')) <> 0 THEN RAISE EXCEPTION 't_rls FAIL: MP-ul P2 vede cererile P1'; END IF;
  PERFORM pg_temp.ni_ca('d');
  IF (SELECT count(*) FROM public.sud_impartiri WHERE proiect_id = pg_temp.ni_id('p1')) <> 0 THEN RAISE EXCEPTION 't_rls FAIL: editorul executie vede cererile P1'; END IF;
  PERFORM pg_temp.ni_ca('a');
  IF (SELECT count(*) FROM public.sud_impartiri WHERE proiect_id = pg_temp.ni_id('p1')) < 7 THEN RAISE EXCEPTION 't_rls FAIL: owner-ul nu vede cererile P1'; END IF;
  RAISE NOTICE 'DRY 20270128a t_rls ok';
END $t$;

DO $t$ BEGIN RAISE NOTICE 'DRY 20270128a TOTUL OK'; END $t$;
ROLLBACK;
