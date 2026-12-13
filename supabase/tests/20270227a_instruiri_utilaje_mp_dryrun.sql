-- DRY 20270227a_instruiri_utilaje_mp: se ruleaza DUPA aplicarea migrarii, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17 (psql -v ON_ERROR_STOP=1 -f, ca superuser).
-- Conturi SINTETICE: a = owner, b = MP cu drept DOAR pe P1, c = MP cu drept DOAR pe P2. Utilaje: A functional, B nefunctional, C vandut.
BEGIN;
CREATE TEMP TABLE ut_fix (k text PRIMARY KEY, v text);
GRANT ALL ON ut_fix TO PUBLIC;
DO $fix$
DECLARE s1 int; s2 int; p1 bigint; p2 bigint; a int; b int; c int;
BEGIN
  INSERT INTO public.employees (id, name, department, active) VALUES (9701, 'UT MP1', 'Executie', true), (9702, 'UT MP2', 'Executie', true);
  INSERT INTO auth.users (id) VALUES ('f0000000-0000-4000-8000-0000000000a7'), ('f0000000-0000-4000-8000-0000000000b7'), ('f0000000-0000-4000-8000-0000000000c7') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id, is_owner, employee_id, role, email) VALUES ('f0000000-0000-4000-8000-0000000000a7', true, NULL, 'teren', 'ut-owner@test.ro'),
    ('f0000000-0000-4000-8000-0000000000b7', false, 9701, 'teren', 'ut-mp1@test.ro'), ('f0000000-0000-4000-8000-0000000000c7', false, 9702, 'teren', 'ut-mp2@test.ro')
    ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role, email = EXCLUDED.email;
  INSERT INTO public.sites (name) VALUES ('UT site 1') RETURNING id INTO s1; INSERT INTO public.sites (name) VALUES ('UT site 2') RETURNING id INTO s2;
  INSERT INTO public.executie_proiecte (cod_intern, nume, site_id) VALUES ('UT-P1', 'Utilaje P1', s1) RETURNING id INTO p1; INSERT INTO public.executie_proiecte (cod_intern, nume, site_id) VALUES ('UT-P2', 'Utilaje P2', s2) RETURNING id INTO p2;
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('f0000000-0000-4000-8000-0000000000b7', p1, 'editor'), ('f0000000-0000-4000-8000-0000000000c7', p2, 'editor');
  INSERT INTO public.logistica_active (stare, tip_proprietate) VALUES ('Functional', 'inchiriat') RETURNING id INTO a; INSERT INTO public.logistica_active (stare, tip_proprietate) VALUES ('Nefunctional', 'inchiriat') RETURNING id INTO b;
  INSERT INTO public.logistica_active (stare, tip_proprietate, vandut, data_vanzare) VALUES ('Functional', 'inchiriat', true, CURRENT_DATE + 100) RETURNING id INTO c;   -- marcat vandut, cu data de vanzare VIITOARE: tot refuzat
  INSERT INTO ut_fix VALUES ('s1', s1::text), ('s2', s2::text), ('p1', p1::text), ('p2', p2::text), ('a', a::text), ('b', b::text), ('c', c::text);
END $fix$;

-- helper de test: ziua Romaniei (functia interna nu e chemabila de clienti)
CREATE FUNCTION pg_temp.azi() RETURNS date LANGUAGE sql AS $f$ SELECT (clock_timestamp() AT TIME ZONE 'Europe/Bucharest')::date $f$;
GRANT EXECUTE ON FUNCTION pg_temp.azi() TO PUBLIC;
-- cheama o actiune si intoarce SQLSTATE (NULL = a reusit)
CREATE FUNCTION pg_temp.incearca(q text) RETURNS text LANGUAGE plpgsql AS $f$ BEGIN EXECUTE q; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $f$;
GRANT EXECUTE ON FUNCTION pg_temp.incearca(text) TO PUBLIC;

-- b (MP1, drept doar pe P1): alocare noua + marcaj + jurnal; refuzuri
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000b7', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-0000000000b7","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ut_fix WHERE k='p1'); p2 bigint := (SELECT v::bigint FROM ut_fix WHERE k='p2'); a int := (SELECT v::int FROM ut_fix WHERE k='a');
  b int := (SELECT v::int FROM ut_fix WHERE k='b'); c int := (SELECT v::int FROM ut_fix WHERE k='c'); d0 date := pg_temp.azi(); r jsonb; id1 int;
BEGIN
  r := public.fn_instruiri_utilaj_aloca(p1, a, d0, d0 + 30, NULL);
  id1 := (r->>'alocare_id')::int; INSERT INTO ut_fix VALUES ('id1', id1::text);
  IF r->>'actiune' <> 'aloca' OR r->'inchise' <> '[]'::jsonb THEN RAISE EXCEPTION 'aloca: raspuns %', r; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.logistica_alocari x WHERE x.id = id1 AND x.status = 'aprobata' AND x.active_id = a AND x.site_id = (SELECT v::int FROM ut_fix WHERE k='s1')
                   AND x.data_start = d0 AND x.data_end = d0 + 30 AND x.aprobata_de = 'f0000000-0000-4000-8000-0000000000b7' AND x.observatii_aprobare LIKE 'Pusa de MP: UT MP1,%') THEN
    RAISE EXCEPTION 'aloca: randul din logistica_alocari nu are forma / marcajul asteptat'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.logistica_alocari_jurnal j WHERE j.alocare_id = id1 AND j.actiune = 'aloca' AND j.sursa = 'mp' AND j.proiect_id = p1 AND j.de_nume = 'UT MP1') THEN RAISE EXCEPTION 'aloca: jurnal'; END IF;
  -- a doua alocare pe acelasi proiect: cu „vazuta” veche => stare schimbata (P0001-like check_violation 23514); cu vazuta corecta => deja alocat aici (tot 23514, alt motiv)
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_aloca(%s, %s, %L, %L, NULL)', p1, a, d0, d0 + 30)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'realocare cu vazuta veche trebuia refuzata'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_aloca(%s, %s, %L, %L, %s)', p1, a, d0, d0 + 30, id1)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'realocare pe acelasi proiect trebuia refuzata'; END IF;
  -- nefunctional / vandut / date
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_aloca(%s, %s, %L, %L, NULL)', p1, b, d0, d0 + 30)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'utilaj nefunctional trebuia refuzat'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_aloca(%s, %s, %L, %L, NULL)', p1, c, d0, d0 + 30)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'utilaj vandut trebuia refuzat'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_aloca(%s, %s, %L, %L, %s)', p1, a, d0 - 8, d0 + 30, id1)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'start prea vechi'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_aloca(%s, %s, %L, %L, %s)', p1, a, d0 + 31, d0 + 40, id1)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'start prea departe'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_aloca(%s, %s, %L, %L, %s)', p1, a, d0, d0 - 1, id1)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'sfarsit inainte de start'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_aloca(%s, %s, %L, %L, %s)', p1, a, d0, d0 + 400, id1)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'durata peste 366 de zile'; END IF;
  -- fara drept pe destinatie (P2) => 42501
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_aloca(%s, %s, %L, %L, %s)', p2, a, d0 + 1, d0 + 30, id1)) IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'fara drept pe destinatie trebuia refuzat (42501)'; END IF;
  -- jurnalul e doar-citire pentru clienti
  IF pg_temp.incearca('INSERT INTO public.logistica_alocari_jurnal (de, sursa, actiune, active_id) VALUES (auth.uid(), ''mp'', ''aloca'', 1)') IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'insert direct in jurnal trebuia refuzat'; END IF;
  IF (SELECT count(*) FROM public.logistica_alocari_jurnal) < 1 THEN RAISE EXCEPTION 'jurnalul trebuia sa fie citibil'; END IF;
  -- functiile interne nu sunt chemabile de clienti
  IF pg_temp.incearca('SELECT public.fn_alocari_nume_cont()') IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'functia interna chemabila de client'; END IF;
  RAISE NOTICE 'aloca + refuzuri ok';
END $t$;
RESET ROLE;

-- c (MP2, drept doar pe P2) MUTA utilajul pe P2 (nu are drept pe P1): alocarea veche de pe P1 se inchide la data mutarii
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000c7', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-0000000000c7","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ut_fix WHERE k='p1'); p2 bigint := (SELECT v::bigint FROM ut_fix WHERE k='p2'); a int := (SELECT v::int FROM ut_fix WHERE k='a'); id1 int := (SELECT v::int FROM ut_fix WHERE k='id1');
  d0 date := pg_temp.azi(); r jsonb; id2 int; veche record;
BEGIN
  -- vazuta gresita (NULL: MP2 n-a vazut alocarea de pe P1) => refuz, nimic modificat
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_aloca(%s, %s, %L, %L, NULL)', p2, a, d0 + 2, d0 + 30)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'mutare cu stare veche trebuia refuzata'; END IF;
  r := public.fn_instruiri_utilaj_aloca(p2, a, d0 + 2, d0 + 30, id1);
  id2 := (r->>'alocare_id')::int; INSERT INTO ut_fix VALUES ('id2', id2::text);
  IF r->>'actiune' <> 'muta' OR r->'inchise' <> to_jsonb(ARRAY[id1]) THEN RAISE EXCEPTION 'muta: raspuns %', r; END IF;
  SELECT x.data_end, x.data_finalizare, x.observatii_finalizare, x.status INTO veche FROM public.logistica_alocari x WHERE x.id = id1;
  IF veche.data_end <> d0 + 1 OR (veche.data_finalizare AT TIME ZONE 'Europe/Bucharest')::date <> d0 + 2 OR veche.status <> 'aprobata' OR veche.observatii_finalizare NOT LIKE 'Inchisa prin mutare de UT MP2%' THEN
    RAISE EXCEPTION 'muta: alocarea veche nu s-a inchis corect %', veche; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.logistica_alocari_jurnal j WHERE j.alocare_id = id2 AND j.actiune = 'muta' AND j.alocari_inchise = ARRAY[id1] AND j.proiect_id = p2) THEN RAISE EXCEPTION 'muta: jurnal'; END IF;
  -- exact o alocare activa pe utilaj la d0+2 (pe P2), una la d0+1 (pe P1)
  IF (SELECT count(*) FROM public.logistica_alocari x WHERE x.active_id = a AND x.status = 'aprobata' AND x.data_start <= d0 + 2 AND (x.data_end IS NULL OR x.data_end >= d0 + 2) AND (x.data_finalizare IS NULL OR (x.data_finalizare AT TIME ZONE 'Europe/Bucharest')::date > d0 + 2)) <> 1 THEN RAISE EXCEPTION 'la data mutarii trebuia sa fie o singura alocare activa'; END IF;
  IF (SELECT count(*) FROM public.logistica_alocari x WHERE x.active_id = a AND x.id = id1 AND x.data_start <= d0 + 1 AND x.data_end >= d0 + 1 AND (x.data_finalizare AT TIME ZONE 'Europe/Bucharest')::date > d0 + 1) <> 1 THEN RAISE EXCEPTION 'ziua dinaintea mutarii trebuia sa ramana pe P1'; END IF;
  RAISE NOTICE 'muta ok';
END $t$;
RESET ROLE;

-- b incearca sa-l mute inapoi cu starea veche (id1) => refuz; cu starea curenta (id2) => reuseste; apoi elibereaza (vazuta gresita refuzata; corecta reuseste)
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000b7', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-0000000000b7","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ut_fix WHERE k='p1'); a int := (SELECT v::int FROM ut_fix WHERE k='a'); id1 int := (SELECT v::int FROM ut_fix WHERE k='id1'); id2 int := (SELECT v::int FROM ut_fix WHERE k='id2');
  d0 date := pg_temp.azi(); r jsonb; id3 int;
BEGIN
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_aloca(%s, %s, %L, %L, %s)', p1, a, d0 + 5, d0 + 30, id1)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'mutare inapoi cu stare veche (a doua mutare simultana) trebuia refuzata'; END IF;
  r := public.fn_instruiri_utilaj_aloca(p1, a, d0 + 5, d0 + 30, id2); id3 := (r->>'alocare_id')::int;
  IF r->>'actiune' <> 'muta' OR r->'inchise' <> to_jsonb(ARRAY[id2]) THEN RAISE EXCEPTION 'muta inapoi: %', r; END IF;
  -- eliberare: vazuta gresita, fara drept pe P2, apoi corecta
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_elibereaza(%s, %s, %L, %s)', p1, a, d0 + 6, id1)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'eliberare cu vazuta gresita'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_elibereaza(%s, %s, %L, %s)', (SELECT v::bigint FROM ut_fix WHERE k='p2'), a, d0 + 6, id2)) IS DISTINCT FROM '42501' THEN RAISE EXCEPTION 'eliberare fara drept'; END IF;
  r := public.fn_instruiri_utilaj_elibereaza(p1, a, d0 + 6, id3);
  IF r->>'actiune' <> 'elibereaza' OR r->'inchise' <> to_jsonb(ARRAY[id3]) THEN RAISE EXCEPTION 'elibereaza: %', r; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.logistica_alocari x WHERE x.id = id3 AND x.data_end = d0 + 5 AND (x.data_finalizare AT TIME ZONE 'Europe/Bucharest')::date = d0 + 6 AND x.observatii_finalizare LIKE 'Eliberata de UT MP1%') THEN RAISE EXCEPTION 'elibereaza: alocarea nu s-a inchis'; END IF;
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_elibereaza(%s, %s, %L, %s)', p1, a, d0 + 6, id3)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'a doua eliberare trebuia refuzata'; END IF;
  RAISE NOTICE 'concurenta stare + elibereaza ok';
END $t$;
RESET ROLE;

-- alocare ulterioara in perioada ceruta (se rezolva din Logistica) => refuz; owner (nerestrans) poate aloca pe orice proiect
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ut_fix WHERE k='p1'); p2 bigint := (SELECT v::bigint FROM ut_fix WHERE k='p2'); a int := (SELECT v::int FROM ut_fix WHERE k='a'); s2 int := (SELECT v::int FROM ut_fix WHERE k='s2');
  d0 date := pg_temp.azi(); r jsonb; id4 int;
BEGIN
  INSERT INTO public.logistica_alocari (active_id, site_id, status, data_start, data_end) VALUES (a, s2, 'aprobata', d0 + 20, d0 + 25);
  PERFORM set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000a7', true); PERFORM set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-0000000000a7","role":"authenticated"}', true);
  SET LOCAL ROLE authenticated;
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_aloca(%s, %s, %L, %L, NULL)', p1, a, d0 + 10, d0 + 30)) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'alocare ulterioara in perioada trebuia refuzata'; END IF;
  r := public.fn_instruiri_utilaj_aloca(p1, a, d0 + 10, d0 + 15, NULL); id4 := (r->>'alocare_id')::int;   -- owner: fara restrictii pe proiect; perioada nu atinge alocarea de la d0+20
  IF r->>'actiune' <> 'aloca' THEN RAISE EXCEPTION 'owner aloca: %', r; END IF;
  -- eliberare chiar in ziua de start a alocarii (data_start = data eliberarii): data_end = ziua dinainte (interval inchis, nu „deschis” / NULL)
  r := public.fn_instruiri_utilaj_elibereaza(p1, a, d0 + 10, id4);
  IF NOT EXISTS (SELECT 1 FROM public.logistica_alocari x WHERE x.id = id4 AND x.data_end = d0 + 9 AND (x.data_finalizare AT TIME ZONE 'Europe/Bucharest')::date = d0 + 10) THEN RAISE EXCEPTION 'eliberare in ziua de start: data_end trebuia sa fie ziua dinainte'; END IF;
  -- finalizarea e la amiaza (ora Romaniei): serializata in UTC cade in ACEEASI zi (cititorii care compara primele 10 caractere)
  IF (SELECT left(to_json(x.data_finalizare)::text, 11) FROM public.logistica_alocari x WHERE x.id = id4) <> '"' || (d0 + 10)::text THEN RAISE EXCEPTION 'data_finalizare serializata nu cade in ziua mutarii'; END IF;
  RESET ROLE;
  -- doua alocari suprapuse pe acelasi site la aceeasi data: refuz (nu se inchid alocari nevazute); owner
  INSERT INTO public.logistica_alocari (active_id, site_id, status, data_start, data_end) VALUES (a, (SELECT v::int FROM ut_fix WHERE k='s1'), 'aprobata', d0 + 11, d0 + 14), (a, (SELECT v::int FROM ut_fix WHERE k='s1'), 'aprobata', d0 + 12, d0 + 14);
  PERFORM set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000a7', true); SET LOCAL ROLE authenticated;
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_elibereaza(%s, %s, %L, %s)', p1, a, d0 + 13, (SELECT min(x.id) FROM public.logistica_alocari x WHERE x.active_id = a AND x.data_start = d0 + 11))) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'eliberare cu mai multe alocari suprapuse trebuia refuzata'; END IF;
  RESET ROLE;
  -- alocari suprapuse pe site-uri DIFERITE la aceeasi data (una pe P1, una pe alt site): eliberarea de pe P1 se refuza (stare ambigua)
  INSERT INTO public.logistica_alocari (active_id, site_id, status, data_start, data_end) VALUES (a, (SELECT v::int FROM ut_fix WHERE k='s1'), 'aprobata', d0 + 17, d0 + 19), (a, (SELECT v::int FROM ut_fix WHERE k='s2'), 'aprobata', d0 + 17, d0 + 19);
  PERFORM set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000a7', true); SET LOCAL ROLE authenticated;
  IF pg_temp.incearca(format('SELECT public.fn_instruiri_utilaj_elibereaza(%s, %s, %L, %s)', p1, a, d0 + 18, (SELECT min(x.id) FROM public.logistica_alocari x WHERE x.active_id = a AND x.data_start = d0 + 17))) IS DISTINCT FROM '23514' THEN RAISE EXCEPTION 'eliberare cu alocari suprapuse pe site-uri diferite trebuia refuzata'; END IF;
  RESET ROLE;
  RAISE NOTICE 'ulterioare + owner ok';
END $t$;

-- anon / service_role nu pot chema RPC-urile
DO $t$
BEGIN
  IF has_function_privilege('anon', 'public.fn_instruiri_utilaj_aloca(bigint,integer,date,date,integer)', 'EXECUTE') OR has_function_privilege('service_role', 'public.fn_instruiri_utilaj_elibereaza(bigint,integer,date,integer)', 'EXECUTE') THEN RAISE EXCEPTION 'anon / service_role pot chema RPC-urile'; END IF;
  RAISE NOTICE 'dryrun 20270227a ok';
END $t$;
ROLLBACK;
