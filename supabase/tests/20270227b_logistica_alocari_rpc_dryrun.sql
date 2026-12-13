-- DRY 20270227b_logistica_alocari_rpc: se ruleaza DUPA 20270227a + 20270227b, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17 (psql -v ON_ERROR_STOP=1 -f, ca superuser).
-- Conturi SINTETICE: o = owner, e = editor Logistica, v = viewer Logistica, u = fara modul. Utilaje: A, B functionale, N nefunctional, V vandut.
BEGIN;
CREATE TEMP TABLE lg_fix (k text PRIMARY KEY, v text);
GRANT ALL ON lg_fix TO PUBLIC;
CREATE FUNCTION pg_temp.azi() RETURNS date LANGUAGE sql AS $f$ SELECT (clock_timestamp() AT TIME ZONE 'Europe/Bucharest')::date $f$;
GRANT EXECUTE ON FUNCTION pg_temp.azi() TO PUBLIC;
CREATE FUNCTION pg_temp.incearca(q text) RETURNS text LANGUAGE plpgsql AS $f$ BEGIN EXECUTE q; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $f$;
GRANT EXECUTE ON FUNCTION pg_temp.incearca(text) TO PUBLIC;
DO $fix$
DECLARE s1 int; s2 int; a int; b int; n int; vv int; d0 date := pg_temp.azi(); a1 int; a2 int; a3 int;
BEGIN
  INSERT INTO auth.users (id) VALUES ('f0000000-0000-4000-8000-0000000000a9'), ('f0000000-0000-4000-8000-0000000000e9'), ('f0000000-0000-4000-8000-0000000000f9'), ('f0000000-0000-4000-8000-0000000000d9') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id, is_owner, role, email) VALUES ('f0000000-0000-4000-8000-0000000000a9', true, 'teren', 'lg-o@test.ro'), ('f0000000-0000-4000-8000-0000000000e9', false, 'teren', 'lg-e@test.ro'),
    ('f0000000-0000-4000-8000-0000000000f9', false, 'teren', 'lg-v@test.ro'), ('f0000000-0000-4000-8000-0000000000d9', false, 'teren', 'lg-u@test.ro')
    ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, email = EXCLUDED.email;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('f0000000-0000-4000-8000-0000000000e9', 'logistica', 'editor'), ('f0000000-0000-4000-8000-0000000000f9', 'logistica', 'viewer');
  INSERT INTO public.sites (name) VALUES ('LG site 1') RETURNING id INTO s1; INSERT INTO public.sites (name) VALUES ('LG site 2') RETURNING id INTO s2;
  INSERT INTO public.logistica_active (stare, tip_proprietate) VALUES ('Functional', 'inchiriat') RETURNING id INTO a; INSERT INTO public.logistica_active (stare, tip_proprietate) VALUES ('Functional', 'inchiriat') RETURNING id INTO b;
  INSERT INTO public.logistica_active (stare, tip_proprietate) VALUES ('Nefunctional', 'inchiriat') RETURNING id INTO n; INSERT INTO public.logistica_active (stare, tip_proprietate, vandut, data_vanzare) VALUES ('Functional', 'inchiriat', true, d0 + 100) RETURNING id INTO vv;
  INSERT INTO public.logistica_alocari (active_id, site_id, status, data_start, data_end) VALUES (a, s1, 'aprobata', d0 - 10, d0 + 5) RETURNING id INTO a1;
  INSERT INTO public.logistica_alocari (active_id, site_id, status, data_start, data_end) VALUES (b, s1, 'aprobata', d0 - 10, d0 + 5) RETURNING id INTO a2;
  INSERT INTO public.logistica_alocari (active_id, site_id, status, data_start, data_end) VALUES (a, s2, 'aprobata', d0 + 20, d0 + 30) RETURNING id INTO a3;
  INSERT INTO lg_fix VALUES ('s1', s1::text), ('s2', s2::text), ('a', a::text), ('b', b::text), ('n', n::text), ('v', vv::text), ('a1', a1::text), ('a2', a2::text), ('a3', a3::text);
END $fix$;

CREATE FUNCTION pg_temp.mesaj(q text) RETURNS text LANGUAGE plpgsql AS $f$ BEGIN EXECUTE q; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $f$;
GRANT EXECUTE ON FUNCTION pg_temp.mesaj(text) TO PUBLIC;
-- fara drept: viewer si cont fara modul (42501); functia interna nechemabila
DO $t$
DECLARE a1 int := (SELECT v::int FROM lg_fix WHERE k='a1'); a int := (SELECT v::int FROM lg_fix WHERE k='a'); s1 int := (SELECT v::int FROM lg_fix WHERE k='s1'); d0 date := pg_temp.azi(); cont text;
BEGIN
  FOREACH cont IN ARRAY ARRAY['f0000000-0000-4000-8000-0000000000f9', 'f0000000-0000-4000-8000-0000000000d9'] LOOP
    PERFORM set_config('request.jwt.claim.sub', cont, true); SET LOCAL ROLE authenticated;
    IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_prelungeste(ARRAY[%s], %L)', a1, d0 + 15)) IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'prelungeste fara drept (%)', cont; END IF;
    IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_aloca(%s, %s, %L, %L, NULL)', a, s1, d0, d0 + 10)) IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'aloca fara drept (%)', cont; END IF;
    IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_inchide(%s, %L)', a1, d0 + 3)) IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'inchide fara drept (%)', cont; END IF;
    IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_anuleaza(%s, ''motiv ok'')', a1)) IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'anuleaza fara drept (%)', cont; END IF;
    RESET ROLE;
  END LOOP;
  PERFORM set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000e9', true); SET LOCAL ROLE authenticated;
  IF pg_temp.incearca('SELECT public.fn_logistica_alocari_poate_scrie()') IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'functia interna chemabila de client'; END IF;
  RESET ROLE;
  RAISE NOTICE 'fara drept ok';
END $t$;

-- editor Logistica: prelungire (atomica, conflicte, reguli), mutare, inchidere, anulare
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000e9', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE a1 int := (SELECT v::int FROM lg_fix WHERE k='a1'); a2 int := (SELECT v::int FROM lg_fix WHERE k='a2'); a3 int := (SELECT v::int FROM lg_fix WHERE k='a3');
  a int := (SELECT v::int FROM lg_fix WHERE k='a'); b int := (SELECT v::int FROM lg_fix WHERE k='b'); n int := (SELECT v::int FROM lg_fix WHERE k='n'); vv int := (SELECT v::int FROM lg_fix WHERE k='v');
  s1 int := (SELECT v::int FROM lg_fix WHERE k='s1'); s2 int := (SELECT v::int FROM lg_fix WHERE k='s2'); d0 date := pg_temp.azi(); r jsonb;
BEGIN
  -- prelungire in masa
  r := public.fn_logistica_alocari_prelungeste(ARRAY[a1, a2, a1], d0 + 15);
  IF (r->>'prelungite')::int <> 2 OR (SELECT count(*) FROM public.logistica_alocari x WHERE x.id IN (a1, a2) AND x.data_end = d0 + 15 AND x.observatii_aprobare LIKE '%Prelungita de %(Logistica)%') <> 2 THEN RAISE EXCEPTION 'prelungire in masa: %', r; END IF;
  IF (SELECT count(*) FROM public.logistica_alocari_jurnal j WHERE j.actiune = 'prelungeste' AND j.sursa = 'logistica' AND j.alocare_id IN (a1, a2) AND j.data_end_noua = d0 + 15) <> 2 THEN RAISE EXCEPTION 'prelungire: jurnal'; END IF;
  -- atomic: a2 ar merge, a1 se suprapune cu alocarea de pe s2 (a3 de la d0+20): nimic nu se modifica
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_prelungeste(ARRAY[%s, %s], %L)', a2, a1, d0 + 25)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'prelungire cu suprapunere trebuia refuzata'; END IF;
  IF (SELECT data_end FROM public.logistica_alocari WHERE id = a2) <> d0 + 15 THEN RAISE EXCEPTION 'prelungirea refuzata a modificat totusi alocarea a2'; END IF;
  -- data noua nu depaseste sfarsitul actual / in trecut / lista goala / peste 200
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_prelungeste(ARRAY[%s], %L)', a2, d0 + 15)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'data egala cu sfarsitul actual'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_prelungeste(ARRAY[%s], %L)', a2, d0 - 1)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'data din trecut'; END IF;
  IF pg_temp.incearca('SELECT public.fn_logistica_alocari_prelungeste(ARRAY[]::int[], CURRENT_DATE)') IS DISTINCT FROM '22023' THEN RAISE EXCEPTION 'lista goala'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_prelungeste((SELECT array_agg(g) FROM generate_series(1, 201) g), %L)', d0 + 15)) IS DISTINCT FROM '22023' THEN RAISE EXCEPTION 'peste 200 de alocari'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_prelungeste(ARRAY[%s, 2147483000], %L)', a2, d0 + 20)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'alocare inexistenta in lot'; END IF;
  -- mutare: B (pe s1 prin a2) -> s2, la d0+2, cu alocarea vazuta a2
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_aloca(%s, %s, %L, %L, NULL)', b, s2, d0 + 2, d0 + 12)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'mutare fara alocarea vazuta'; END IF;
  r := public.fn_logistica_alocari_aloca(b, s2, d0 + 2, d0 + 12, a2);
  IF r->>'actiune' <> 'muta' OR r->'inchise' <> to_jsonb(ARRAY[a2]) OR (SELECT data_end FROM public.logistica_alocari WHERE id = a2) <> d0 + 1 OR (SELECT (data_finalizare AT TIME ZONE 'Europe/Bucharest')::date FROM public.logistica_alocari WHERE id = a2) <> d0 + 2
     OR NOT EXISTS (SELECT 1 FROM public.logistica_alocari x WHERE x.id = (r->>'alocare_id')::int AND x.site_id = s2 AND x.status = 'aprobata' AND x.observatii_aprobare LIKE 'Pusa din Logistica: %') THEN RAISE EXCEPTION 'mutare: %', r; END IF;
  -- alocare libera (fara alocare acoperitoare): V / N refuzate, site inexistent, deja pe site
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_aloca(%s, %s, %L, %L, NULL)', n, s1, d0, d0 + 5)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'nefunctional'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_aloca(%s, %s, %L, %L, NULL)', vv, s1, d0, d0 + 5)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'vandut'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_aloca(%s, 2147483000, %L, %L, NULL)', a, d0 + 12, d0 + 15)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'site inexistent'; END IF;
  -- alocare ulterioara in perioada (A are a3 de la d0+20 pe s2): refuz
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_aloca(%s, %s, %L, %L, NULL)', a, s1, d0 + 16, d0 + 25)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'alocare ulterioara in perioada'; END IF;
  -- mutare EXACT la data de start a alocarii existente (alocare viitoare, data mutarii >= azi): regula „incepe chiar la data mutarii” (izolata de garda de trecut)
  DECLARE ex int; BEGIN
    INSERT INTO public.logistica_alocari (active_id, site_id, status, data_start, data_end) VALUES (a, s1, 'aprobata', d0 + 40, d0 + 50) RETURNING id INTO ex;
    IF coalesce(pg_temp.mesaj(format('SELECT public.fn_logistica_alocari_aloca(%s, %s, %L, %L, %s)', a, s2, d0 + 40, d0 + 45, ex)), '') NOT LIKE '%incepe chiar la data mutarii%' THEN RAISE EXCEPTION 'mutare la data de start a unei alocari viitoare trebuia refuzata cu motivul exact'; END IF;
    DELETE FROM public.logistica_alocari WHERE id = ex;
  END;
  -- inchidere: de la data de start sau mai devreme = refuz (se foloseste anulare); dupa sfarsit +1 = refuz; valida; a doua oara = refuz
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_inchide(%s, %L)', a3, d0 + 20)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'inchidere la data de start'; END IF;
  -- trecutul nu se rescrie: inchidere cu data din trecut = refuz; mutare cu data din trecut peste o alocare existenta = refuz; mutare la data de START a alocarii existente = refuz (fara perioade inversate)
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_inchide(%s, %L)', a1, d0 - 1)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'inchidere cu data din trecut'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_aloca(%s, %s, %L, %L, %s)', a, s2, d0 - 1, d0 + 3, a1)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'mutare cu data din trecut peste alocare existenta'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_aloca(%s, %s, %L, %L, %s)', a, s2, d0 - 10, d0 + 3, a1)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'mutare la data de start a alocarii existente (a1 incepe la d0-10)'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_inchide(%s, %L)', a1, d0 + 17)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'inchidere dupa sfarsit'; END IF;
  r := public.fn_logistica_alocari_inchide(a1, d0 + 8);
  IF NOT EXISTS (SELECT 1 FROM public.logistica_alocari x WHERE x.id = a1 AND x.data_end = d0 + 7 AND (x.data_finalizare AT TIME ZONE 'Europe/Bucharest')::date = d0 + 8 AND x.observatii_finalizare LIKE 'Inchisa de %(Logistica)%')
     OR NOT EXISTS (SELECT 1 FROM public.logistica_alocari_jurnal j WHERE j.alocare_id = a1 AND j.actiune = 'inchide' AND j.sursa = 'logistica') THEN RAISE EXCEPTION 'inchidere: %', r; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_inchide(%s, %L)', a1, d0 + 8)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'a doua inchidere'; END IF;
  -- anulare: motiv scurt = 22023; alocare inceputa = 23514 (a2 a inceput); valida (a3 nu a inceput)
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_anuleaza(%s, ''ab'')', a3)) IS DISTINCT FROM '22023' THEN RAISE EXCEPTION 'motiv scurt'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_anuleaza(%s, %L)', a3, chr(9) || chr(9) || chr(9) || chr(10))) IS DISTINCT FROM '22023' THEN RAISE EXCEPTION 'motiv doar din taburi / newline'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_anuleaza(%s, ''motiv de test'')', (SELECT v::int FROM lg_fix WHERE k='a2'))) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'anulare alocare inceputa'; END IF;
  r := public.fn_logistica_alocari_anuleaza(a3, 'introdusa gresit');
  IF NOT EXISTS (SELECT 1 FROM public.logistica_alocari x WHERE x.id = a3 AND x.status = 'respinsa' AND x.motiv_respingere LIKE 'Anulata de %(Logistica)%introdusa gresit') OR NOT EXISTS (SELECT 1 FROM public.logistica_alocari_jurnal j WHERE j.alocare_id = a3 AND j.actiune = 'anuleaza') THEN RAISE EXCEPTION 'anulare: %', r; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_logistica_alocari_anuleaza(%s, ''a doua oara'')', a3)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'a doua anulare'; END IF;
  RAISE NOTICE 'prelungeste / aloca / inchide / anuleaza ok';
END $t$;
RESET ROLE;
-- owner are drept; anon / service_role nu pot chema RPC-urile
DO $t$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000a9', true); SET LOCAL ROLE authenticated;
  IF public.fn_logistica_alocari_aloca((SELECT v::int FROM lg_fix WHERE k='a'), (SELECT v::int FROM lg_fix WHERE k='s1'), pg_temp.azi() + 31, pg_temp.azi() + 40, NULL)->>'actiune' IS DISTINCT FROM 'aloca' THEN RAISE EXCEPTION 'owner nu a putut aloca'; END IF;
  RESET ROLE;
  IF has_function_privilege('anon', 'public.fn_logistica_alocari_aloca(integer,integer,date,date,integer)', 'EXECUTE') OR has_function_privilege('service_role', 'public.fn_logistica_alocari_inchide(integer,date)', 'EXECUTE') THEN RAISE EXCEPTION 'anon / service_role pot chema RPC-urile'; END IF;
  RAISE NOTICE 'dryrun 20270227b ok';
END $t$;
ROLLBACK;
