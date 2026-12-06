-- DRY 20270208b_financiar_contab_expert_1b: se ruleaza DUPA 20270208a + 20270208b, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_contab_expert_local.mjs, sectiunea „dry”). Nimic nu ramane scris.
-- Conturi, proiecte si mapari SINTETICE (create aici, in tranzactie). Fara nume reale: numele de persoana din lot e un text de proba.
-- Conturile: ow = owner; pr = financiar.contab_propune (editor); ac = contab_activeaza + contab_mapare (editor); fi = doar modulul financiar (citire); ni = nimic.
-- Fiecare pas ruleaza ca rolul authenticated cu JWT-ul contului (ambele surse) sau ca service_role (internele), verificat la fiecare pas (auth.uid(), current_user).
-- Valorile asteptate vin din specificatie (docs/FINANCIAR/IMPORT_EXPERT_SPEC.md §3, §5–§7) si din antetul migrarilor, scrise de mana aici (L25).
--   t_poarta     fluxul e deschis; fara drept = DREPT_LIPSA (config_curenta, intern_creeaza, perimetru, activeaza); internele nu se apeleaza ca authenticated (42501)
--   t_staging    creeaza (procesare) → acelasi cerere_id = acelasi import → alt payload = CONFLICT_CERERE → acelasi sha = FISIER_DUPLICAT; lot cu rand invalid = refuz
--                fara scrieri; lotul bun; retry identic = no-op; retry cu alt continut = CONFLICT_RAND; sigilarea cu suma gresita = INVALID comis (import nou);
--                sigilarea buna = propus cu snapshot_hash, blocantul contract_nemapat, avertismentul fara_total_general
--   t_activare   rezumatul (fara nume); activarea fara D6 = PERIMETRU_NECONFIRMAT; D6 → review_hash-ul vechi = CONFLICT_STALE; nealocat = BLOCANTE;
--                maparea contractului → versiune noua; tentativa (sursa depasit) → sigilare pe versiunea noua → activare OK (revizia 1, dovada reproductibila)
--   t_rls        sursa nu se citeste de nimeni prin API; persoanele doar owner / salarii; importurile / liniile doar cu modulul financiar; anon nimic
--   t_scriere    scrierea directa ca service_role / authenticated pe tabelele contab_* = 42501; trigger-ele I1 pentru postgres fara marcaj = 42501
-- NUMARATORILE sunt limitate la obiectele sintetice ale dry-run-ului. Importul legacy (iulie) e doar citit.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $fix$
DECLARE u uuid; m text; n text; v_x bigint;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'DRY 20270208b PRECONDITIE: se ruleaza ca postgres (acum %)', current_user; END IF;
  IF nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL OR nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'DRY 20270208b PRECONDITIE: sesiune proaspata (fara JWT setat inainte)';
  END IF;
  IF to_regprocedure('public.contab_expert_activeaza(bigint, text, bigint, bigint, text)') IS NULL OR NOT public.contab_expert_flux_activ() THEN
    RAISE EXCEPTION 't_poarta FAIL: migrarile 20270208a / 20270208b nu sunt aplicate (RPC-ul lipseste sau poarta e inchisa)';
  END IF;
  FOR u, m, n IN SELECT * FROM (VALUES ('f0000000-0000-4000-8000-0000000208b1'::uuid, NULL::text, NULL::text),      -- ow
                                       ('f0000000-0000-4000-8000-0000000208b2'::uuid, 'financiar.contab_propune', 'editor'),   -- pr
                                       ('f0000000-0000-4000-8000-0000000208b3'::uuid, 'financiar.contab_activeaza', 'editor'), -- ac
                                       ('f0000000-0000-4000-8000-0000000208b4'::uuid, 'financiar', 'viewer'),                 -- fi
                                       ('f0000000-0000-4000-8000-0000000208b5'::uuid, NULL, NULL)) v LOOP                      -- ni
    INSERT INTO auth.users (id) VALUES (u) ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.profiles (id, is_owner, role) VALUES (u, u = 'f0000000-0000-4000-8000-0000000208b1', 'teren') ON CONFLICT (id) DO NOTHING;
    IF m IS NOT NULL THEN INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES (u, m, n); END IF;
  END LOOP;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('f0000000-0000-4000-8000-0000000208b3', 'financiar.contab_mapare', 'editor');
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-CTB-P1', 'DRY CONTAB PROIECT UNU') RETURNING id INTO v_x; PERFORM set_config('dry.p1', v_x::text, true);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('DRY-CTB-P2', 'DRY CONTAB PROIECT DOI') RETURNING id INTO v_x; PERFORM set_config('dry.p2', v_x::text, true);
  RAISE NOTICE 'DRY 20270208b fixturi ok: P1 %, P2 %', current_setting('dry.p1'), current_setting('dry.p2');
END $fix$;

CREATE FUNCTION pg_temp.pv_u(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE k WHEN 'ow' THEN 'f0000000-0000-4000-8000-0000000208b1' WHEN 'pr' THEN 'f0000000-0000-4000-8000-0000000208b2' WHEN 'ac' THEN 'f0000000-0000-4000-8000-0000000208b3'
                WHEN 'fi' THEN 'f0000000-0000-4000-8000-0000000208b4' WHEN 'ni' THEN 'f0000000-0000-4000-8000-0000000208b5' END::uuid $f$;
CREATE FUNCTION pg_temp.pv_ca(k text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF k = 'srv' THEN
    PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claims', '', true);
    EXECUTE 'SET LOCAL ROLE service_role';
    IF current_user <> 'service_role' THEN RAISE EXCEPTION 'pv_ca: service_role gresit'; END IF;
    RETURN;
  END IF;
  IF k = 'anon' THEN
    PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claims', '', true);
    EXECUTE 'SET LOCAL ROLE anon';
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
  PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claims', '', true);
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'pv_postgres: rol %', current_user; END IF;
END $f$;
-- apel RPC (jsonb) ca un cont; intoarce rezultatul; readuce rolul postgres
CREATE FUNCTION pg_temp.pv_rpc(k text, sql text) RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE r jsonb;
BEGIN
  PERFORM pg_temp.pv_ca(k);
  EXECUTE sql INTO r;
  PERFORM pg_temp.pv_postgres();
  RETURN r;
END $f$;
-- asteapta un cod SQLSTATE la o instructiune facuta ca contul k (subtranzactie anulata); true daca a venit exact acel cod
CREATE FUNCTION pg_temp.pv_refuza(k text, sql text, cod text) RETURNS boolean LANGUAGE plpgsql AS $f$
DECLARE v boolean := false;
BEGIN
  BEGIN
    PERFORM pg_temp.pv_ca(k);
    EXECUTE sql;
    RAISE EXCEPTION 'DRY_A_TRECUT' USING ERRCODE = 'P0DRY';
  EXCEPTION WHEN OTHERS THEN
    v := (SQLSTATE = cod);
    IF NOT v THEN RAISE NOTICE 'pv_refuza: % a dat % (%) in loc de %', left(sql, 80), SQLSTATE, left(SQLERRM, 100), cod; END IF;
  END;
  PERFORM pg_temp.pv_postgres();
  RETURN v;
END $f$;
CREATE FUNCTION pg_temp.pv_cod(r jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $f$ SELECT coalesce(r ->> 'cod', CASE WHEN (r ->> 'ok')::boolean THEN 'OK' END, '?') $f$;
CREATE FUNCTION pg_temp.pv_lot(n integer) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT jsonb_agg(jsonb_build_object('rand_fizic', i, 'nr_crt', i - 2, 'document_nr', 'DRY-F' || i, 'document_data', '2026-10-0' || ((i % 9) + 1), 'partener', CASE WHEN i = 4 THEN NULL ELSE 'DRY FURNIZOR ' || i END,
    'articol', 'DRY ART', 'gestiune', 'DRY G', 'contract_brut', CASE WHEN i = 7 THEN 'DRY CONTRACT NOU' ELSE 'DRY ORSOVA' END, 'venit', NULL, 'cheltuiala', CASE WHEN i = 7 THEN '-50.25' ELSE '100' END,
    'tronson', NULL, 'cont', CASE WHEN i = 4 THEN '625' WHEN i = 7 THEN '999' ELSE '628' END, 'persoana_nume', CASE WHEN i = 4 THEN 'DRY PERSOANA DE PROBA' END) ORDER BY i)
  FROM generate_series(3, n + 2) i $f$;
CREATE FUNCTION pg_temp.pv_manifest(n integer, chelt text, sha text) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT jsonb_build_object('parser_versiune', 'wme_analiza_descriptiva_v1', 'sha256_fisier', sha, 'foi', 1, 'foi_vizibile', 1, 'randuri', jsonb_build_object('antet', 2, 'detaliu', n, 'subtotal', 0, 'total_general', 0, 'gol', 0, 'necunoscut', 0),
    'formule', 0, 'ascunse', 0, 'total_general', NULL, 'nr_linii', n, 'suma_venit', '0', 'suma_chelt', chelt) $f$;

DO $t$
DECLARE r jsonb;
BEGIN
  IF pg_temp.pv_cod(pg_temp.pv_rpc('ni', 'SELECT public.contab_expert_config_curenta()')) <> 'DREPT_LIPSA' THEN RAISE EXCEPTION 't_poarta FAIL: ni citeste configurarea'; END IF;
  r := pg_temp.pv_rpc('fi', 'SELECT public.contab_expert_config_curenta()');
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (r ->> 'poate_mapa')::boolean IS NOT FALSE THEN RAISE EXCEPTION 't_poarta FAIL: fi nu citeste configurarea sau poate mapa: %', r; END IF;
  IF pg_temp.pv_cod(pg_temp.pv_rpc('srv', format('SELECT public.contab_expert_intern_creeaza(%L, %L, %L, %L, %L, %L, %L, %L, NULL)', pg_temp.pv_u('ni'), 'd0000000-0000-4000-8000-000000000001', '2026-10-01', 'intermediar', '2026-10-22',
       'GAZPET/2026-10/d0000000-0000-4000-8000-00000000d001.xlsx', repeat('a', 64), 'dry.xlsx'))) <> 'DREPT_LIPSA' THEN RAISE EXCEPTION 't_poarta FAIL: un cont fara contab_propune creeaza importuri'; END IF;
  IF pg_temp.pv_cod(pg_temp.pv_rpc('pr', 'SELECT public.contab_perimetru_confirma(''x'')')) <> 'DREPT_LIPSA' THEN RAISE EXCEPTION 't_poarta FAIL: pr confirma perimetrul'; END IF;
  IF pg_temp.pv_cod(pg_temp.pv_rpc('pr', 'SELECT public.contab_expert_activeaza(1, NULL, NULL, NULL, NULL)')) <> 'DREPT_LIPSA' THEN RAISE EXCEPTION 't_poarta FAIL: pr activeaza'; END IF;
  IF NOT pg_temp.pv_refuza('pr', format('SELECT public.contab_expert_intern_creeaza(%L, %L, %L, %L, %L, %L, %L, %L, NULL)', pg_temp.pv_u('pr'), 'd0000000-0000-4000-8000-000000000001', '2026-10-01', 'intermediar', '2026-10-22',
       'GAZPET/2026-10/d0000000-0000-4000-8000-00000000d001.xlsx', repeat('a', 64), 'dry.xlsx'), '42501') THEN RAISE EXCEPTION 't_poarta FAIL: internele se apeleaza ca authenticated'; END IF;
  RAISE NOTICE 'DRY 20270208b t_poarta OK';
END $t$;

DO $t$
DECLARE r jsonb; v_id bigint; v_id2 bigint; v_sha text := repeat('d', 64); v_cale text := 'GAZPET/2026-10/d0000000-0000-4000-8000-00000000d001.xlsx';
  v_cr constant text := format('SELECT public.contab_expert_intern_creeaza(%L, %%L, %L, %L, %L, %L, %L, %L, NULL)', pg_temp.pv_u('pr'), '2026-10-01', 'intermediar', '2026-10-22', v_cale, repeat('d', 64), 'dry.xlsx');
BEGIN
  -- contractul sintetic al lotului e mapat la P1 (prin RPC, ca omul cu contab_mapare): versiune noua de configurare, in tranzactia dry-run-ului
  r := pg_temp.pv_rpc('ac', format('SELECT public.contab_mapare_seteaza(%L, %L, %s, %L)', 'DRY ORSOVA', 'proiect', current_setting('dry.p1'), 'dry-run'));
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 't_staging FAIL: maparea DRY ORSOVA %', r; END IF;
  r := pg_temp.pv_rpc('srv', format(v_cr, 'd0000000-0000-4000-8000-000000000011'));
  IF (r ->> 'ok')::boolean IS NOT TRUE OR r ->> 'stare' <> 'procesare' THEN RAISE EXCEPTION 't_staging FAIL: creeaza %', r; END IF;
  v_id := (r ->> 'import_id')::bigint; PERFORM set_config('dry.id1', v_id::text, true);
  r := pg_temp.pv_rpc('srv', format(v_cr, 'd0000000-0000-4000-8000-000000000011'));
  IF (r ->> 'import_id')::bigint <> v_id OR (r ->> 'existent')::boolean IS NOT TRUE THEN RAISE EXCEPTION 't_staging FAIL: cererea repetata nu e idempotenta: %', r; END IF;
  IF pg_temp.pv_cod(pg_temp.pv_rpc('srv', format('SELECT public.contab_expert_intern_creeaza(%L, %L, %L, %L, %L, %L, %L, %L, NULL)', pg_temp.pv_u('pr'), 'd0000000-0000-4000-8000-000000000011', '2026-10-01', 'intermediar', '2026-10-21', v_cale, v_sha, 'dry.xlsx'))) <> 'CONFLICT_CERERE' THEN
    RAISE EXCEPTION 't_staging FAIL: aceeasi cerere_id cu alt payload nu e CONFLICT_CERERE'; END IF;
  IF pg_temp.pv_cod(pg_temp.pv_rpc('srv', format(v_cr, 'd0000000-0000-4000-8000-000000000012'))) <> 'FISIER_DUPLICAT' THEN RAISE EXCEPTION 't_staging FAIL: acelasi sha ne-terminal nu e FISIER_DUPLICAT'; END IF;
  -- rand invalid (data necalendaristica) → refuz, nimic scris
  r := pg_temp.pv_rpc('srv', format('SELECT public.contab_expert_intern_adauga_sursa(%s, %L, %L::jsonb)', v_id, pg_temp.pv_u('pr'), jsonb_build_array(jsonb_build_object('rand_fizic', 3, 'nr_crt', 1, 'document_data', '2026-02-31', 'cont', '628', 'cheltuiala', '1'))::text));
  IF pg_temp.pv_cod(r) <> 'RAND_INVALID' OR (SELECT count(*) FROM public.contab_expert_linii_sursa WHERE import_id = v_id) <> 0 THEN RAISE EXCEPTION 't_staging FAIL: rand invalid %', r; END IF;
  r := pg_temp.pv_rpc('srv', format('SELECT public.contab_expert_intern_adauga_sursa(%s, %L, %L::jsonb)', v_id, pg_temp.pv_u('pr'), pg_temp.pv_lot(5)::text));
  IF (r ->> 'inserate')::int <> 5 THEN RAISE EXCEPTION 't_staging FAIL: lotul %', r; END IF;
  r := pg_temp.pv_rpc('srv', format('SELECT public.contab_expert_intern_adauga_sursa(%s, %L, %L::jsonb)', v_id, pg_temp.pv_u('pr'), pg_temp.pv_lot(5)::text));
  IF (r ->> 'inserate')::int <> 0 OR (r ->> 'existente')::int <> 5 THEN RAISE EXCEPTION 't_staging FAIL: retry identic %', r; END IF;
  r := pg_temp.pv_rpc('srv', format('SELECT public.contab_expert_intern_adauga_sursa(%s, %L, %L::jsonb)', v_id, pg_temp.pv_u('pr'), jsonb_build_array(jsonb_build_object('rand_fizic', 3, 'nr_crt', 1, 'document_nr', 'DRY-F3', 'document_data', '2026-10-04', 'partener', 'DRY FURNIZOR 3', 'articol', 'DRY ART', 'gestiune', 'DRY G', 'contract_brut', 'DRY ORSOVA', 'cheltuiala', '101', 'cont', '628'))::text));
  IF pg_temp.pv_cod(r) <> 'CONFLICT_RAND' THEN RAISE EXCEPTION 't_staging FAIL: retry cu alt continut %', r; END IF;
  -- sigilarea cu suma gresita = INVALID comis (pe un import separat, cu alt sha)
  r := pg_temp.pv_rpc('srv', format('SELECT public.contab_expert_intern_creeaza(%L, %L, %L, %L, %L, %L, %L, %L, NULL)', pg_temp.pv_u('pr'), 'd0000000-0000-4000-8000-000000000013', '2026-10-01', 'intermediar', '2026-10-22', v_cale, repeat('e', 64), 'dry.xlsx'));
  v_id2 := (r ->> 'import_id')::bigint;
  PERFORM pg_temp.pv_rpc('srv', format('SELECT public.contab_expert_intern_adauga_sursa(%s, %L, %L::jsonb)', v_id2, pg_temp.pv_u('pr'), pg_temp.pv_lot(5)::text));
  r := pg_temp.pv_rpc('srv', format('SELECT public.contab_expert_intern_sigileaza(%s, %L, %L::jsonb)', v_id2, pg_temp.pv_u('pr'), pg_temp.pv_manifest(5, '1', repeat('e', 64))::text));
  IF pg_temp.pv_cod(r) <> 'INVALID' OR (SELECT stare FROM public.contab_expert_importuri WHERE id = v_id2) <> 'invalid' THEN RAISE EXCEPTION 't_staging FAIL: sigilarea cu suma gresita %', r; END IF;
  -- sigilarea buna: 5 randuri, chelt 100*4 - 50.25 = 349.75
  r := pg_temp.pv_rpc('srv', format('SELECT public.contab_expert_intern_sigileaza(%s, %L, %L::jsonb)', v_id, pg_temp.pv_u('pr'), pg_temp.pv_manifest(5, '349.75', v_sha)::text));
  IF (r ->> 'ok')::boolean IS NOT TRUE OR r ->> 'stare' <> 'propus' OR (r ->> 'snapshot_hash') !~ '^[0-9a-f]{64}$'
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r -> 'blocante') b WHERE b ->> 'cod' = 'contract_nemapat' AND (b ->> 'nr')::int = 1)
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r -> 'avertismente') a WHERE a ->> 'cod' = 'fara_total_general') THEN RAISE EXCEPTION 't_staging FAIL: sigilarea buna %', r; END IF;
  IF (SELECT count(*) FROM public.contab_expert_linii WHERE import_id = v_id) <> 5 OR (SELECT count(*) FROM public.contab_expert_linii_persoane p JOIN public.contab_expert_linii l ON l.id = p.linie_id WHERE l.import_id = v_id) <> 1
     OR (SELECT count(*) FROM public.contab_expert_linii l JOIN public.contab_expert_linii_abateri a ON a.linie_id = l.id WHERE l.import_id = v_id) <> 2 THEN
    RAISE EXCEPTION 't_staging FAIL: snapshotul (5 linii, 1 persoana, 2 abateri: 625_fara_partener + cont_de_clarificat)'; END IF;
  RAISE NOTICE 'DRY 20270208b t_staging OK';
END $t$;

DO $t$
DECLARE r jsonb; rz jsonb; v_id bigint := current_setting('dry.id1')::bigint; v_id2 bigint; v_rh text;
BEGIN
  IF pg_temp.pv_cod(pg_temp.pv_rpc('ni', format('SELECT public.contab_expert_rezumat(%s)', v_id))) <> 'DREPT_LIPSA' THEN RAISE EXCEPTION 't_activare FAIL: ni citeste rezumatul'; END IF;
  rz := pg_temp.pv_rpc('fi', format('SELECT public.contab_expert_rezumat(%s)', v_id));
  IF (rz ->> 'nealocat')::int <> 1 OR (rz ->> 'perimetru_confirmat')::boolean IS NOT FALSE OR rz::text LIKE '%DRY PERSOANA%' THEN RAISE EXCEPTION 't_activare FAIL: rezumatul %', left(rz::text, 300); END IF;
  v_rh := rz ->> 'review_hash';
  IF pg_temp.pv_cod(pg_temp.pv_rpc('ac', format('SELECT public.contab_expert_activeaza(%s, %L, NULL, NULL, NULL)', v_id, v_rh))) <> 'PERIMETRU_NECONFIRMAT' THEN RAISE EXCEPTION 't_activare FAIL: fara D6'; END IF;
  r := pg_temp.pv_rpc('ac', 'SELECT public.contab_perimetru_confirma(''dry-run'')');
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 't_activare FAIL: D6 %', r; END IF;
  IF pg_temp.pv_cod(pg_temp.pv_rpc('ac', format('SELECT public.contab_expert_activeaza(%s, %L, NULL, NULL, NULL)', v_id, v_rh))) <> 'CONFLICT_STALE' THEN RAISE EXCEPTION 't_activare FAIL: hash-ul vechi nu e CONFLICT_STALE'; END IF;
  v_rh := pg_temp.pv_rpc('ac', format('SELECT public.contab_expert_rezumat(%s)', v_id)) ->> 'review_hash';
  IF pg_temp.pv_cod(pg_temp.pv_rpc('ac', format('SELECT public.contab_expert_activeaza(%s, %L, NULL, NULL, NULL)', v_id, v_rh))) <> 'BLOCANTE' THEN RAISE EXCEPTION 't_activare FAIL: nealocat nu e BLOCANTE'; END IF;
  r := pg_temp.pv_rpc('ac', format('SELECT public.contab_mapare_seteaza(%L, %L, %s, %L)', 'DRY CONTRACT NOU', 'proiect', current_setting('dry.p2'), 'dry-run'));
  IF (r ->> 'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 't_activare FAIL: maparea %', r; END IF;
  r := pg_temp.pv_rpc('srv', format('SELECT public.contab_expert_intern_tentativa(%L, %s, %L)', pg_temp.pv_u('pr'), v_id, 'd0000000-0000-4000-8000-000000000014'));
  v_id2 := (r ->> 'import_id')::bigint;
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (SELECT stare FROM public.contab_expert_importuri WHERE id = v_id) <> 'depasit' THEN RAISE EXCEPTION 't_activare FAIL: tentativa %', r; END IF;
  PERFORM pg_temp.pv_rpc('srv', format('SELECT public.contab_expert_intern_adauga_sursa(%s, %L, %L::jsonb)', v_id2, pg_temp.pv_u('pr'), pg_temp.pv_lot(5)::text));
  r := pg_temp.pv_rpc('srv', format('SELECT public.contab_expert_intern_sigileaza(%s, %L, %L::jsonb)', v_id2, pg_temp.pv_u('pr'), pg_temp.pv_manifest(5, '349.75', repeat('d', 64))::text));
  IF jsonb_array_length(r -> 'blocante') <> 0 THEN RAISE EXCEPTION 't_activare FAIL: tentativa sigilata are blocante %', r; END IF;
  rz := pg_temp.pv_rpc('ac', format('SELECT public.contab_expert_rezumat(%s)', v_id2));
  r := pg_temp.pv_rpc('ac', format('SELECT public.contab_expert_activeaza(%s, %L, NULL, NULL, NULL)', v_id2, rz ->> 'review_hash'));
  IF (r ->> 'ok')::boolean IS NOT TRUE OR (r ->> 'revizie')::int <> 1 THEN RAISE EXCEPTION 't_activare FAIL: activarea %', r; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.contab_expert_importuri i WHERE i.id = v_id2 AND i.stare = 'activ' AND i.activat_de = pg_temp.pv_u('ac')
                   AND public.contab_expert_sha256(i.snapshot_hash || i.context_aprobare::text) = i.review_hash_activat) THEN RAISE EXCEPTION 't_activare FAIL: dovada nu se reproduce'; END IF;
  IF (SELECT count(*) FROM public.contab_expert_obligatii o WHERE o.luna = DATE '2026-10-01' AND o.tip = 'intermediar' AND o.satisfacuta_de = v_id2) <> 1 THEN RAISE EXCEPTION 't_activare FAIL: obligatia intermediara'; END IF;
  IF (pg_temp.pv_rpc('ac', format('SELECT public.contab_expert_activeaza(%s, %L, NULL, NULL, NULL)', v_id2, rz ->> 'review_hash')) ->> 'deja_activ')::boolean IS NOT TRUE THEN RAISE EXCEPTION 't_activare FAIL: activarea repetata nu e deja_activ'; END IF;
  PERFORM set_config('dry.id2', v_id2::text, true);
  RAISE NOTICE 'DRY 20270208b t_activare OK';
END $t$;

DO $t$
DECLARE v_id2 bigint := current_setting('dry.id2')::bigint; n bigint;
BEGIN
  IF NOT pg_temp.pv_refuza('ow', 'SELECT count(*) FROM public.contab_expert_linii_sursa', '42501') OR NOT pg_temp.pv_refuza('anon', 'SELECT count(*) FROM public.contab_expert_importuri', '42501') THEN
    RAISE EXCEPTION 't_rls FAIL: sursa / anon'; END IF;
  PERFORM pg_temp.pv_ca('ac'); SELECT count(*) INTO n FROM public.contab_expert_linii_persoane; PERFORM pg_temp.pv_postgres();
  IF n <> 0 THEN RAISE EXCEPTION 't_rls FAIL: ac (fara salarii) vede % persoane', n; END IF;
  PERFORM pg_temp.pv_ca('ow'); SELECT count(*) INTO n FROM public.contab_expert_linii_persoane p JOIN public.contab_expert_linii l ON l.id = p.linie_id WHERE l.import_id = v_id2; PERFORM pg_temp.pv_postgres();
  IF n <> 1 THEN RAISE EXCEPTION 't_rls FAIL: owner vede % persoane (asteptat 1)', n; END IF;
  PERFORM pg_temp.pv_ca('ni'); SELECT count(*) INTO n FROM public.contab_expert_importuri; PERFORM pg_temp.pv_postgres();
  IF n <> 0 THEN RAISE EXCEPTION 't_rls FAIL: ni vede % importuri', n; END IF;
  PERFORM pg_temp.pv_ca('fi'); SELECT count(*) INTO n FROM public.contab_expert_importuri WHERE id = v_id2; PERFORM pg_temp.pv_postgres();
  IF n <> 1 THEN RAISE EXCEPTION 't_rls FAIL: fi nu vede importul activ'; END IF;
  IF pg_temp.pv_cod(pg_temp.pv_rpc('ac', format('SELECT public.contab_expert_fisier_drept(%s)', v_id2))) <> 'DREPT_LIPSA' OR (pg_temp.pv_rpc('ow', format('SELECT public.contab_expert_fisier_drept(%s)', v_id2)) ->> 'ok')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 't_rls FAIL: fisierul brut'; END IF;
  RAISE NOTICE 'DRY 20270208b t_rls OK';
END $t$;

DO $t$
DECLARE v_id2 bigint := current_setting('dry.id2')::bigint; r record;
BEGIN
  IF NOT pg_temp.pv_refuza('srv', format('UPDATE public.contab_expert_importuri SET stare = ''propus'' WHERE id = %s', v_id2), '42501')
     OR NOT pg_temp.pv_refuza('srv', format('DELETE FROM public.contab_expert_linii WHERE import_id = %s', v_id2), '42501')
     OR NOT pg_temp.pv_refuza('srv', format('INSERT INTO public.contab_expert_derogari (import_id, familie, tratament, motiv, actor, nr_perechi, suma_venit, suma_chelt) VALUES (%s, ''cont_64'', ''confirma_exclus'', ''x'', %L, 1, 0, 0)', v_id2, pg_temp.pv_u('ow')), '42501')
     OR NOT pg_temp.pv_refuza('ow', 'UPDATE public.contab_config_flux SET flux_nou_activ = false', '42501')
     OR NOT pg_temp.pv_refuza('ow', 'INSERT INTO public.contab_contract_map (contract_norm, tip) VALUES (''DRY X'', ''exclus'')', '42501')
     OR NOT pg_temp.pv_refuza('ow', 'UPDATE public.contab_santier_map SET proiect_id = NULL', '42501') THEN
    RAISE EXCEPTION 't_scriere FAIL: scriere directa permisa pentru service_role / authenticated'; END IF;
  -- postgres (proprietarul) fara marcaj: trigger-ele I1
  FOR r IN SELECT * FROM (VALUES (format('UPDATE public.contab_expert_importuri SET fisier_nume = ''alt'' WHERE id = %s', v_id2)), (format('DELETE FROM public.contab_expert_importuri WHERE id = %s', v_id2)),
                                 (format('UPDATE public.contab_expert_linii SET venit = 1 WHERE import_id = %s', v_id2)), ('DELETE FROM public.contab_expert_linii_persoane'),
                                 ('UPDATE public.contab_config_versiuni SET motiv = ''y'' WHERE id = 1'), ('DELETE FROM public.contab_expert_audit')) v(sql) LOOP
    BEGIN
      EXECUTE r.sql;
      RAISE EXCEPTION 't_scriere FAIL: a trecut pentru postgres: %', r.sql;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  RAISE NOTICE 'DRY 20270208b t_scriere OK';
END $t$;

DO $t$ BEGIN RAISE NOTICE 'DRY 20270208b TOTUL OK'; END $t$;
ROLLBACK;
