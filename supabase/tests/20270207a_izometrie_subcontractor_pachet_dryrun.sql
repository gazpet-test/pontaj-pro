-- DRY 20270207a_izometrie_subcontractor_pachet: se ruleaza DUPA aplicarea migrarii, ca postgres, intr-o singura tranzactie cu ROLLBACK la final
-- (nimic ramane; ultimul bloc verifica asta), pe clona PG17 (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_izometrie_subcontractor_local.mjs).
-- Fiecare bloc scrie NOTICE 'DRY 20270207a <bloc> ok'; orice abatere = exceptie. Asteptarile vin din regulile contractului (docs/izometrie/PR6_SUBCONTRACTOR.md)
-- si din forma numerotarii (prefix_cod_document + 5 cifre [+ _rev_N]), nu din codul testat (L25). Identitatea: ambele surse JWT + SET LOCAL ROLE
-- authenticated, verificate la fiecare schimbare (auth.uid, current_user, rol fara BYPASSRLS). Conturi SINTETICE f4000000-…: a = MP P1, b = MP P2, c = fara drept.
-- FIXTURI: pe clona, daca employees / profiles / executie_* cer alte coloane NOT NULL, se completeaza DOAR blocul FIXTURI. Fluxul montaj nu se
-- porneste aici (izo_tronson_config are garda proprie): refuzul pe flux e probat in PGlite. Toate valorile sunt inventate (coduri DRYPR6…).
BEGIN;
SET LOCAL search_path = public, pg_temp;
CREATE TEMP TABLE np_fix (k text PRIMARY KEY, id bigint) ON COMMIT DROP;
GRANT SELECT ON np_fix TO authenticated;

-- ── t_migrare: preconditia (migrarea aplicata, porti verzi) ──
DO $t$
BEGIN
  IF to_regclass('public.sud_subcontr_intentii') IS NULL
     OR to_regprocedure('public.fn_sud_subcontr_pachet_creeaza(bigint, text, integer, text, text, text, text, text, text, text, jsonb, uuid)') IS NULL
     OR current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 't_migrare FAIL: migrarea 20270207a nu e aplicata sau rolul nu e postgres';
  END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION 't_migrare FAIL: porti neverzi'; END IF;
  RAISE NOTICE 'DRY 20270207a t_migrare ok';
END $t$;

-- ── FIXTURI (identitati sintetice; id-urile vin din RETURNING) ──
DO $fix$
DECLARE v bigint; v_t bigint;
BEGIN
  INSERT INTO public.employees (id, name, department) VALUES (9271, 'DRY PR6 MP UNU', 'Executie'), (9272, 'DRY PR6 MP DOI', 'Executie');
  IF to_regclass('auth.users') IS NOT NULL THEN
    INSERT INTO auth.users (id) SELECT x::uuid FROM unnest(ARRAY['f4000000-0000-4000-8000-0000000000a1', 'f4000000-0000-4000-8000-0000000000b1',
      'f4000000-0000-4000-8000-0000000000c1']) x
    ON CONFLICT (id) DO NOTHING;
  END IF;
  INSERT INTO public.profiles (id, is_owner, employee_id, role) VALUES
    ('f4000000-0000-4000-8000-0000000000a1', false, 9271, 'teren'), ('f4000000-0000-4000-8000-0000000000b1', false, 9272, 'teren'),
    ('f4000000-0000-4000-8000-0000000000c1', false, NULL, 'teren')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role;
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id, prefix_cod_document) VALUES ('DRY-PR6-P1', 'Dry PR6 P1', 9271, 'DRYPR6_P1_')
    RETURNING id INTO v;
  INSERT INTO np_fix VALUES ('p1', v);
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v, 'TR91') RETURNING id INTO v_t;
  INSERT INTO np_fix VALUES ('t1', v_t);
  -- un pachet existent (numerotat de trigger: numarul 5, revizia 0) pentru refuzul „exista deja”
  INSERT INTO public.executie_pachete_lansare (proiect_id, tronson_id, numar_document, revizie) VALUES (v, v_t, 5, 0) RETURNING id INTO v;
  INSERT INTO np_fix VALUES ('k5', v);
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id, prefix_cod_document) VALUES ('DRY-PR6-P2', 'Dry PR6 P2', 9272, 'DRYPR6_P2_')
    RETURNING id INTO v;
  INSERT INTO np_fix VALUES ('p2', v);
  -- fisierele din arhiva tronsonului, „incarcate” de MP-ul P1 acum (fixtura scrisa ca postgres; politicile de incarcare sunt ale 20270116a)
  INSERT INTO storage.objects (bucket_id, name, owner_id)
  SELECT 'izo-sud-doc', (SELECT id FROM np_fix WHERE k = 'p1') || '/' || (SELECT id FROM np_fix WHERE k = 't1') || '/' || n, 'f4000000-0000-4000-8000-0000000000a1'
    FROM unnest(ARRAY['dry_aprobat.pdf', 'dry_centralizator.xlsx']) n;
  IF (SELECT prefix_cod_document || ':' || urmator_numar_document FROM public.executie_proiecte WHERE id = (SELECT id FROM np_fix WHERE k = 'p1')) <> 'DRYPR6_P1_:6'
     OR (SELECT cod_document_full FROM public.executie_pachete_lansare WHERE id = (SELECT id FROM np_fix WHERE k = 'k5')) <> 'DRYPR6_P1_00005' THEN
    RAISE EXCEPTION 'FIXTURI FAIL: numerotarea clonei difera de forma asteptata (prefix + 5 cifre, contor = numar + 1)';
  END IF;
  RAISE NOTICE 'DRY 20270207a fixturi ok';
END $fix$;
CREATE FUNCTION pg_temp.np_id(p text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT id FROM np_fix WHERE k = p $f$;
CREATE FUNCTION pg_temp.np_u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('f4000000-0000-4000-8000-0000000000' || CASE p WHEN 'a' THEN 'a1' WHEN 'b' THEN 'b1' WHEN 'c' THEN 'c1' END)::uuid
$f$;
CREATE FUNCTION pg_temp.np_ca(p text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE v uuid := pg_temp.np_u(p);
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  IF auth.uid() IS DISTINCT FROM v OR current_user <> 'authenticated' OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'identitate gresita: uid % user %', auth.uid(), current_user;
  END IF;
END $f$;
-- rezultatul unei instructiuni intr-o sub-tranzactie: 'ok' sau SQLSTATE: mesaj (instructiunea e text scris in acest fisier, nu date externe)
CREATE FUNCTION pg_temp.np_cod(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || ': ' || SQLERRM;
END $f$;
CREATE FUNCTION pg_temp.np_astept(p_bloc text, p_ce text, p_rez text, p_cod text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_rez IS NULL OR (p_cod = 'ok' AND p_rez <> 'ok') OR (p_cod <> 'ok' AND left(p_rez, length(p_cod) + 1) <> p_cod || ':') THEN
    RAISE EXCEPTION '% FAIL: % = % (astepta %)', p_bloc, p_ce, coalesce(p_rez, 'NULL'), p_cod;
  END IF;
END $f$;
-- un rand al centralizatorului (forma exacta trimisa de ecran)
CREATE FUNCTION pg_temp.np_rand(p_serie text, p_sudura text, p_lung numeric) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT jsonb_build_object('tip_rand', 'teava', 'lot', NULL, 'serie_unica', p_serie, 'tip', 'L360', 'dimensiune', '610x8', 'sarja', 'SJ-DRY',
    'lungime_m', p_lung, 'sudura_cod', p_sudura, 'sudura_refacuta', false, 'sudura_sant_pending', false, 'pm_cod', NULL, 'pa_ut_cod', NULL,
    'ut_cod', NULL, 'observatii', NULL, 'unghi_curba', NULL, 'import_metadata', NULL)
$f$;
-- apelul RPC ca text (doar valori din acest fisier)
CREATE FUNCTION pg_temp.np_apel(p_cod text, p_rev int, p_sub text, p_randuri jsonb, p_cheie text) RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT format('SELECT public.fn_sud_subcontr_pachet_creeaza(%s, %L, %s, %L, %L, %L, %L, %L, %L, %L, %L::jsonb, %L::uuid)',
    pg_temp.np_id('t1'), p_cod, p_rev, p_sub,
    pg_temp.np_id('p1') || '/' || pg_temp.np_id('t1') || '/dry_aprobat.pdf', 'dry_aprobat.pdf', repeat('a1', 32),
    pg_temp.np_id('p1') || '/' || pg_temp.np_id('t1') || '/dry_centralizator.xlsx', 'dry_centralizator.xlsx', repeat('b2', 32),
    p_randuri::text, p_cheie)
$f$;
-- starea care NU trebuie sa se schimbe la refuz: anteturi, marcaje, randuri, intentii ale P1 + contorul numerotarii
CREATE FUNCTION pg_temp.np_stare() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT concat_ws('|',
    (SELECT count(*) FROM public.executie_pachete_lansare WHERE proiect_id = pg_temp.np_id('p1')),
    (SELECT count(*) FROM public.sud_pachete_subcontractor WHERE proiect_id = pg_temp.np_id('p1')),
    (SELECT count(*) FROM public.executie_tevi t JOIN public.executie_pachete_lansare k ON k.id = t.pachet_id WHERE k.proiect_id = pg_temp.np_id('p1')),
    (SELECT count(*) FROM public.sud_subcontr_intentii WHERE proiect_id = pg_temp.np_id('p1')),
    (SELECT urmator_numar_document FROM public.executie_proiecte WHERE id = pg_temp.np_id('p1')))
$f$;

SET LOCAL ROLE authenticated;

-- ── t_refuz: fara drept / cod nereprezentabil / pachet existent / rand rau dupa rand bun = 42501 / 22023 / 23505, NIMIC scris ──
DO $t$
DECLARE v_inainte text := pg_temp.np_stare(); v_bun jsonb := jsonb_build_array(pg_temp.np_rand('DRY-PR6-S1', 'T91S1', 12.5));
BEGIN
  PERFORM pg_temp.np_ca('c');
  PERFORM pg_temp.np_astept('t_refuz', 'fara drept', pg_temp.np_cod(pg_temp.np_apel('DRYPR6_P1_00012', 0, 'Firma DRY', v_bun, 'f4000000-0000-4000-8000-000000000101')), '42501');
  PERFORM pg_temp.np_ca('b');
  PERFORM pg_temp.np_astept('t_refuz', 'MP alt proiect', pg_temp.np_cod(pg_temp.np_apel('DRYPR6_P1_00012', 0, 'Firma DRY', v_bun, 'f4000000-0000-4000-8000-000000000102')), '42501');
  PERFORM pg_temp.np_ca('a');
  PERFORM pg_temp.np_astept('t_refuz', 'prefix strain', pg_temp.np_cod(pg_temp.np_apel('ALT_PREFIX_00012', 0, 'Firma DRY', v_bun, 'f4000000-0000-4000-8000-000000000103')), '22023');
  PERFORM pg_temp.np_astept('t_refuz', '4 cifre', pg_temp.np_cod(pg_temp.np_apel('DRYPR6_P1_0012', 0, 'Firma DRY', v_bun, 'f4000000-0000-4000-8000-000000000104')), '22023');
  PERFORM pg_temp.np_astept('t_refuz', 'sufix alta revizie', pg_temp.np_cod(pg_temp.np_apel('DRYPR6_P1_00012_rev_2', 1, 'Firma DRY', v_bun, 'f4000000-0000-4000-8000-000000000105')), '22023');
  PERFORM pg_temp.np_astept('t_refuz', 'pachet existent', pg_temp.np_cod(pg_temp.np_apel('DRYPR6_P1_00005', 0, 'Firma DRY', v_bun, 'f4000000-0000-4000-8000-000000000106')), '23505');
  PERFORM pg_temp.np_astept('t_refuz', 'rand rau dupa rand bun', pg_temp.np_cod(pg_temp.np_apel('DRYPR6_P1_00012', 0, 'Firma DRY',
    v_bun || jsonb_build_array(pg_temp.np_rand('DRY-PR6-S2', 'T91S2', 12.0005)), 'f4000000-0000-4000-8000-000000000107')), '22023');
  PERFORM pg_temp.np_astept('t_refuz', 'cheie in plus', pg_temp.np_cod(pg_temp.np_apel('DRYPR6_P1_00012', 0, 'Firma DRY',
    jsonb_build_array(pg_temp.np_rand('DRY-PR6-S1', 'T91S1', 12.5) || '{"pachet_id": 1}'), 'f4000000-0000-4000-8000-000000000108')), '22023');
  IF pg_temp.np_stare() IS DISTINCT FROM v_inainte THEN RAISE EXCEPTION 't_refuz FAIL: stare schimbata % -> %', v_inainte, pg_temp.np_stare(); END IF;
  RAISE NOTICE 'DRY 20270207a t_refuz ok';
END $t$;

-- ── t_creare: un apel = antet cu codul real (numar 12, revizia 1, sufixul _rev_1) + marcaj activ „excel” + toate randurile in ordine + intentia ──
DO $t$
DECLARE r jsonb; v_rand jsonb := jsonb_build_array(pg_temp.np_rand('DRY-PR6-S1', 'T91S1', 12.5), pg_temp.np_rand('DRY-PR6-S2', 'T91S2', 11.75));
  v_k bigint;
BEGIN
  PERFORM pg_temp.np_ca('a');
  EXECUTE pg_temp.np_apel(' dryPR6_p1_00012_REV_1 ', 1, 'Firma DRY', v_rand, 'f4000000-0000-4000-8000-000000000201') INTO r;
  v_k := (r->>'pachet_id')::bigint;
  IF r->>'cheie' <> 'f4000000-0000-4000-8000-000000000201' OR (r->>'nr_randuri')::int <> 2 OR r->>'cod_document' <> 'DRYPR6_P1_00012_rev_1' THEN
    RAISE EXCEPTION 't_creare FAIL: rezultat %', r;
  END IF;
  -- authenticated nu scrie in np_fix: id-ul pachetului trece la blocul urmator printr-un GUC local tranzactiei
  PERFORM set_config('np.k12', v_k::text, true);
  RAISE NOTICE 'DRY 20270207a t_creare ok: pachet %', v_k;
END $t$;
RESET ROLE;
DO $t$
DECLARE v_k bigint := current_setting('np.k12')::bigint;
BEGIN
  IF (SELECT concat_ws(':', (proiect_id = pg_temp.np_id('p1'))::text, (tronson_id = pg_temp.np_id('t1'))::text, numar_document, revizie, cod_document_full)
        FROM public.executie_pachete_lansare WHERE id = v_k) IS DISTINCT FROM 'true:true:12:1:DRYPR6_P1_00012_rev_1'
     OR (SELECT string_agg(concat_ws(':', poz_in_pachet, serie_unica, sudura_cod, lungime_m::text), ',' ORDER BY poz_in_pachet)
           FROM public.executie_tevi WHERE pachet_id = v_k) IS DISTINCT FROM '1:DRY-PR6-S1:T91S1:12.500,2:DRY-PR6-S2:T91S2:11.750'
     OR (SELECT string_agg(concat_ws(':', cod_document, cod_document_cheie, revizie, subcontractor, sursa_randuri, activ::text, creat_de), ',')
           FROM public.sud_pachete_subcontractor WHERE pachet_id = v_k)
        IS DISTINCT FROM 'DRYPR6_P1_00012_rev_1:DRYPR6_P1_00012_REV_1:1:Firma DRY:excel:true:f4000000-0000-4000-8000-0000000000a1'
     OR (SELECT urmator_numar_document FROM public.executie_proiecte WHERE id = pg_temp.np_id('p1')) <> 13
     OR (SELECT count(*) FROM public.sud_subcontr_intentii WHERE cheie = 'f4000000-0000-4000-8000-000000000201' AND rezultat IS NOT NULL
           AND creat_de = 'f4000000-0000-4000-8000-0000000000a1' AND proiect_id = pg_temp.np_id('p1')) <> 1 THEN
    RAISE EXCEPTION 't_creare FAIL: starea scrisa nu corespunde';
  END IF;
  RAISE NOTICE 'DRY 20270207a t_creare_stare ok';
END $t$;
SET LOCAL ROLE authenticated;

-- ── t_reluare: aceeasi cheie + acelasi continut = acelasi rezultat fara scrieri; alt continut / alt apelant = refuz ──
DO $t$
DECLARE r jsonb; r2 jsonb; v_inainte text := pg_temp.np_stare();
  v_rand jsonb := jsonb_build_array(pg_temp.np_rand('DRY-PR6-S1', 'T91S1', 12.5), pg_temp.np_rand('DRY-PR6-S2', 'T91S2', 11.75));
BEGIN
  PERFORM pg_temp.np_ca('a');
  EXECUTE pg_temp.np_apel(' dryPR6_p1_00012_REV_1 ', 1, 'Firma DRY', v_rand, 'f4000000-0000-4000-8000-000000000201') INTO r;
  EXECUTE pg_temp.np_apel(' dryPR6_p1_00012_REV_1 ', 1, 'Firma DRY', v_rand, 'f4000000-0000-4000-8000-000000000201') INTO r2;
  IF r IS DISTINCT FROM r2 OR (r->>'pachet_id')::bigint <> current_setting('np.k12')::bigint THEN RAISE EXCEPTION 't_reluare FAIL: %', r; END IF;
  PERFORM pg_temp.np_astept('t_reluare', 'alt continut', pg_temp.np_cod(pg_temp.np_apel(' dryPR6_p1_00012_REV_1 ', 1, 'Alta firma', v_rand,
    'f4000000-0000-4000-8000-000000000201')), '22023');
  IF pg_temp.np_stare() IS DISTINCT FROM v_inainte THEN RAISE EXCEPTION 't_reluare FAIL: stare schimbata'; END IF;
  RAISE NOTICE 'DRY 20270207a t_reluare ok';
END $t$;
RESET ROLE;
ROLLBACK;

-- ── t_urme: dupa ROLLBACK nu ramane nimic din fixturi (rulat in afara tranzactiei) ──
DO $t$
BEGIN
  IF EXISTS (SELECT 1 FROM public.executie_proiecte WHERE cod_intern LIKE 'DRY-PR6-%')
     OR EXISTS (SELECT 1 FROM public.employees WHERE id IN (9271, 9272))
     OR EXISTS (SELECT 1 FROM public.sud_subcontr_intentii WHERE cheie::text LIKE 'f4000000-%')
     OR EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'izo-sud-doc' AND name LIKE '%/dry_%') THEN
    RAISE EXCEPTION 't_urme FAIL: au ramas date ale dry-run-ului';
  END IF;
  RAISE NOTICE 'DRY 20270207a t_urme ok';
END $t$;
