-- DRY 20270133a_izometrie_dosar_relega: se ruleaza DUPA aplicarea migrarii (pe 20270117a + normalizatorul v3.1 / v3.2), intr-o singura tranzactie cu
-- ROLLBACK la final (nimic ramane), pe clona PG17 (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_izometrie_dosar_relega_local.mjs).
-- Fiecare bloc scrie NOTICE 'DRY 20270133a <bloc> ok …'; orice abatere = exceptie. Valorile asteptate sunt scrise de mana din regula de reconciliere a
-- contractului (docs/ctc/S1_IMPORT_SUDURI_DOSAR.md §3 + §7), nu din codul testat (L25). Identitatea: ambele surse JWT + SET LOCAL ROLE authenticated,
-- verificate la fiecare schimbare (auth.uid, current_user, rol fara BYPASSRLS). Conturi SINTETICE (uuid-uri f3300000-…): a = owner, b = managerul
-- proiectului P1 (fisa 9331), c = managerul P2 (fisa 9332), d = 'executie' editor cu atribuire izo pe P1 (citeste), g = fara modul.
-- Scenariul = cazul real (Lot 1, T5 / T6 / T9): importul din dosar intra INAINTEA pachetelor de lansare (toate legaturile 'nerezolvata'), pachetele vin
-- dupa, iar re-legarea reface legatura fara sa reimporte (garda sursei ramane: reimportul aceleiasi foi = sursa_deja_importata).
-- FIXTURI: pe clona, daca employees / profiles / executie_* cer alte coloane NOT NULL, se completeaza DOAR blocurile FIXTURI.
-- Constrangerile productiei cunoscute (22.11.2026): employees.department NOT NULL, profiles.role explicit, o fisa = un cont, user_module_access.module → app_modules(key).
-- executie_tevi.poz_km_m NU se scrie de mana (il deriva cascada pachetului); re-legarea nu compara km (km-ul din schema nu e stocat).
-- Concurenta (doua sesiuni) NU se proba aici: supabase/tests/20270133a_izometrie_dosar_relega_concurenta.sh (cluster dispensabil).
BEGIN;
SET LOCAL search_path = public, pg_temp;
CREATE TEMP TABLE rl_fix (k text PRIMARY KEY, id bigint, t text) ON COMMIT DROP;
GRANT SELECT, INSERT, UPDATE ON rl_fix TO authenticated;
GRANT SELECT ON rl_fix TO anon;

-- ── t_migrare: preconditia (migrarea aplicata: 8 functii fn_izo_dosar_, tabelul de urma, functia comuna fara EXECUTE pentru clienti) ──
DO $t$
BEGIN
  IF to_regclass('public.izo_dosar_relegari') IS NULL
     OR (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\_izo\_dosar\_%') <> 8
     OR to_regprocedure('public.fn_izo_dosar_reconciliaza(bigint, bigint, integer, text, text, numeric, numeric)') IS NULL
     OR has_function_privilege('authenticated', 'public.fn_izo_dosar_reconciliaza(bigint, bigint, integer, text, text, numeric, numeric)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.fn_izo_dosar_relega(bigint, bigint, text, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_izo_dosar_relega_plan(bigint, bigint)', 'EXECUTE') THEN
    RAISE EXCEPTION 't_migrare FAIL: migrarea 20270133a nu e aplicata';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.izo_dosar_relegari_id_seq'::regclass
               AND (has_sequence_privilege('izo_montaj_writer', c.oid, 'USAGE') OR has_sequence_privilege('authenticated', c.oid, 'USAGE')))
     OR public.fn_izo_porti_e4_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION 't_migrare FAIL: secventa izo_dosar_relegari are drepturi sau poarta E4 nu e verde: %', public.fn_izo_porti_e4_lipsa();
  END IF;
  RAISE NOTICE 'DRY 20270133a t_migrare ok';
END $t$;

-- ── FIXTURI (identitati sintetice; id-urile vin din RETURNING). P1: tronsoanele T4 (cel re-legat) si T5 (pachetele altui tronson); P2: TR1. ──
DO $fix$
DECLARE v bigint; v_t bigint;
BEGIN
  INSERT INTO public.employees (id, name, department) VALUES (9331, 'DRY RL MP UNU', 'Executie'), (9332, 'DRY RL MP DOI', 'Executie');
  IF to_regclass('auth.users') IS NOT NULL THEN
    INSERT INTO auth.users (id) SELECT x::uuid FROM unnest(ARRAY['f3300000-0000-4000-8000-0000000000a1', 'f3300000-0000-4000-8000-0000000000b1',
      'f3300000-0000-4000-8000-0000000000c1', 'f3300000-0000-4000-8000-0000000000d1', 'f3300000-0000-4000-8000-0000000000f1']) x
    ON CONFLICT (id) DO NOTHING;
  END IF;
  INSERT INTO public.profiles (id, is_owner, employee_id, role) VALUES
    ('f3300000-0000-4000-8000-0000000000a1', true, NULL, 'teren'), ('f3300000-0000-4000-8000-0000000000b1', false, 9331, 'teren'),
    ('f3300000-0000-4000-8000-0000000000c1', false, 9332, 'teren'), ('f3300000-0000-4000-8000-0000000000d1', false, NULL, 'teren'),
    ('f3300000-0000-4000-8000-0000000000f1', false, NULL, 'teren')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('executie', NULL, 'Executie', true, true) ON CONFLICT (key) DO NOTHING;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('f3300000-0000-4000-8000-0000000000d1', 'executie', 'editor');
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-RL-P1', 'Dry re-legare P1', 9331) RETURNING id INTO v;
  INSERT INTO rl_fix (k, id) VALUES ('p1', v);
  INSERT INTO public.executie_tronsoane (proiect_id, cod, km_start_m, km_end_m) VALUES (v, 'T4', 0, 5000) RETURNING id INTO v_t;
  INSERT INTO rl_fix (k, id) VALUES ('t4', v_t);
  INSERT INTO public.executie_tronsoane (proiect_id, cod, km_start_m, km_end_m) VALUES (v, 'T5', 5000, 9000) RETURNING id INTO v_t;
  INSERT INTO rl_fix (k, id) VALUES ('t5', v_t);
  INSERT INTO public.izo_atribuiri (proiect_id, profile_id, rol, acordat_de, motiv) VALUES (v, 'f3300000-0000-4000-8000-0000000000d1', 'inginer_izometrie', 'dry', 'dry-run 20270133a');
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-RL-P2', 'Dry re-legare P2', 9332) RETURNING id INTO v;
  INSERT INTO rl_fix (k, id) VALUES ('p2', v);
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v, 'TR1') RETURNING id INTO v_t;
  INSERT INTO rl_fix (k, id) VALUES ('tb1', v_t);
  RAISE NOTICE 'DRY 20270133a fixturi ok: P1 %, P2 %', (SELECT id FROM rl_fix WHERE k = 'p1'), (SELECT id FROM rl_fix WHERE k = 'p2');
END $fix$;
CREATE FUNCTION pg_temp.rl_id(p text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT id FROM rl_fix WHERE k = p $f$;
CREATE FUNCTION pg_temp.rl_txt(p text) RETURNS text LANGUAGE sql STABLE AS $f$ SELECT t FROM rl_fix WHERE k = p $f$;
CREATE FUNCTION pg_temp.rl_u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('f3300000-0000-4000-8000-0000000000' || CASE p WHEN 'a' THEN 'a1' WHEN 'b' THEN 'b1' WHEN 'c' THEN 'c1' WHEN 'd' THEN 'd1' WHEN 'g' THEN 'f1' END)::uuid
$f$;
CREATE FUNCTION pg_temp.rl_ca(p text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE v uuid := pg_temp.rl_u(p);
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  IF auth.uid() IS DISTINCT FROM v OR current_user <> 'authenticated' OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'identitate gresita: uid % user %', auth.uid(), current_user;
  END IF;
END $f$;
-- rezultatul unei instructiuni intr-o sub-tranzactie: 'ok' sau SQLSTATE: mesaj (instructiunea e text scris in acest fisier, nu date externe)
CREATE FUNCTION pg_temp.rl_cod(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || ': ' || SQLERRM;
END $f$;
CREATE FUNCTION pg_temp.rl_astept(p_bloc text, p_ce text, p_rez text, p_cod text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_rez IS NULL OR (p_cod = 'ok' AND p_rez <> 'ok') OR (p_cod <> 'ok' AND left(p_rez, length(p_cod) + 1) <> p_cod || ':') THEN
    RAISE EXCEPTION '% FAIL: % = % (astepta %)', p_bloc, p_ce, coalesce(p_rez, 'NULL'), p_cod;
  END IF;
END $f$;
-- payload-ul importului T4 (date sintetice, doar coduri): S1..S4 + S6 cu serie, S5 fara serie
CREATE FUNCTION pg_temp.rl_payload() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT jsonb_build_object('format', 'centralizator_dwg', 'fisier', 'dry_rl.xlsx', 'foaie', 'CENTRALIZATOR', 'fisier_sha256', repeat('b3', 32), 'tronson_text', 'T4',
    'randuri', (SELECT jsonb_agg(jsonb_build_object('rand', 10 + n, 'indicativ', 'T4S' || n, 'serie', CASE WHEN n = 5 THEN NULL ELSE 'DRY4CA000' || n END,
                  'sarja', 'SA00001', 'lungime_m', 12.37, 'poanson', 'PAA;WGP', 'km_m', NULL, 'data_sudura', NULL) ORDER BY n) FROM generate_series(1, 6) n))
$f$;
-- legăturile rândurilor dosar ale T4 (cheie:legătură:țeavă?:cod_pachet), citite ca owner
CREATE FUNCTION pg_temp.rl_legaturi() RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT string_agg('T4S' || s.nr || ':' || d.legatura || ':' || (d.teava_id IS NOT NULL) || ':' || coalesce(d.cod_pachet, '-'), ',' ORDER BY s.nr)
    FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.tronson_id = pg_temp.rl_id('t4') AND s.stare <> 'anulata'
$f$;
-- amprenta sudurilor T4 (rândul izo_suduri întreg) și a coloanelor izo_dosar_suduri pe care re-legarea NU le scrie
CREATE FUNCTION pg_temp.rl_neatinse() RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT md5(coalesce((SELECT string_agg(to_jsonb(s)::text, ',' ORDER BY s.id) FROM public.izo_suduri s WHERE s.tronson_id = pg_temp.rl_id('t4')), '')
    || '|' || coalesce((SELECT string_agg(concat_ws(':', d.id, d.sudura_id, d.import_id, d.rand, d.indicativ_brut, d.refacuta, d.remediere, d.serie_teava, d.sarja, d.lungime_m, d.poanson), ',' ORDER BY d.id)
                          FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.tronson_id = pg_temp.rl_id('t4')), '')
    || '|' || (SELECT count(*) FROM public.izo_dosar_importuri)::text || '|' || (SELECT count(*) FROM public.izo_dosar_istoric)::text)
$f$;

SET LOCAL ROLE authenticated;

-- ── t_import: importul T4 INAINTEA pachetelor (cazul real): toate legaturile 'nerezolvata', S5 'fara_serie' ──
DO $t$
DECLARE v jsonb; s text;
BEGIN
  PERFORM pg_temp.rl_ca('b');
  v := public.fn_izo_dosar_aplica(pg_temp.rl_id('p1'), pg_temp.rl_id('t4'), 'dry-rl-import-1', pg_temp.rl_payload(), 'dosar T4 inainte de pachete',
         (public.fn_izo_dosar_plan(pg_temp.rl_id('p1'), pg_temp.rl_id('t4'), pg_temp.rl_payload()))->>'amprenta');
  IF v->'numar'->>'adaugate' IS DISTINCT FROM '6' THEN RAISE EXCEPTION 't_import FAIL: importul = %', v; END IF;
  PERFORM pg_temp.rl_ca('a');
  s := pg_temp.rl_legaturi();
  IF s IS DISTINCT FROM 'T4S1:nerezolvata:false:-,T4S2:nerezolvata:false:-,T4S3:nerezolvata:false:-,T4S4:nerezolvata:false:-,T4S5:fara_serie:false:-,T4S6:nerezolvata:false:-' THEN
    RAISE EXCEPTION 't_import FAIL: legaturile dupa import = %', s;
  END IF;
  RAISE NOTICE 'DRY 20270133a t_import ok';
END $t$;

-- ── FIXTURI 2: pachetele de lansare incarcate DUPA import. T4: DRY4CA0001 (cod T4S1), DRY4CA0002 (cod T4S99: difera de schema); T5: DRY4CA0004 de doua ori
--    (serie ambigua intre pachete), DRY4CA0006 o data (doar pe alt tronson al proiectului = teava, regula importului). DRY4CA0003 nu e nicaieri. ──
RESET ROLE;
DO $fix$
DECLARE v_k bigint;
BEGIN
  INSERT INTO public.executie_pachete_lansare (proiect_id, tronson_id, km_start_m) VALUES (pg_temp.rl_id('p1'), pg_temp.rl_id('t4'), 500) RETURNING id INTO v_k;
  INSERT INTO public.executie_tevi (pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, sudura_cod) VALUES
    (v_k, 1, 'teava', 'DRY4CA0001', 'SA00001', 12.37, 'T4S1'), (v_k, 2, 'teava', 'DRY4CA0002', 'SA00001', 13.00, 'T4S99');
  INSERT INTO public.executie_pachete_lansare (proiect_id, tronson_id, km_start_m) VALUES (pg_temp.rl_id('p1'), pg_temp.rl_id('t5'), 5000) RETURNING id INTO v_k;
  INSERT INTO public.executie_tevi (pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, sudura_cod) VALUES
    (v_k, 1, 'teava', 'DRY4CA0004', 'SA00002', 12.30, 'T5S1'), (v_k, 2, 'teava', 'DRY4CA0004', 'SA00002', 12.30, 'T5S2'),
    (v_k, 3, 'teava', 'DRY4CA0006', 'SA00002', 12.30, 'T4S6');
  INSERT INTO rl_fix (k, t) VALUES ('neatinse0', pg_temp.rl_neatinse());
  RAISE NOTICE 'DRY 20270133a fixturi2 ok';
END $fix$;
SET LOCAL ROLE authenticated;

-- ── t_drept: re-legarea e a managerului proiectului / owner-ului (fn_sud_drept 'scriere', ca importul); editorul executie cu atribuire, MP-ul altui
--    proiect, contul fara modul = 42501; tronsonul altui proiect = 22023 ──
DO $t$
DECLARE c text; fp text := 'SELECT public.fn_izo_dosar_relega_plan(%s, %s)'; fa text := 'SELECT public.fn_izo_dosar_relega(%s, %s, %L, %L)';
BEGIN
  FOREACH c IN ARRAY ARRAY['d', 'c', 'g'] LOOP
    PERFORM pg_temp.rl_ca(c);
    PERFORM pg_temp.rl_astept('t_drept', 'plan contul ' || c, pg_temp.rl_cod(format(fp, pg_temp.rl_id('p1'), pg_temp.rl_id('t4'))), '42501');
    PERFORM pg_temp.rl_astept('t_drept', 'aplicare contul ' || c, pg_temp.rl_cod(format(fa, pg_temp.rl_id('p1'), pg_temp.rl_id('t4'), 'motiv dry', repeat('0', 64))), '42501');
  END LOOP;
  PERFORM pg_temp.rl_ca('b');
  PERFORM pg_temp.rl_astept('t_drept', 'tronsonul altui proiect', pg_temp.rl_cod(format(fp, pg_temp.rl_id('p1'), pg_temp.rl_id('tb1'))), '22023');
  PERFORM pg_temp.rl_astept('t_drept', 'MP P1 pe P1 / T4', pg_temp.rl_cod(format(fp, pg_temp.rl_id('p1'), pg_temp.rl_id('t4'))), 'ok');
  PERFORM pg_temp.rl_ca('a');
  PERFORM pg_temp.rl_astept('t_drept', 'owner pe P1 / T4', pg_temp.rl_cod(format(fp, pg_temp.rl_id('p1'), pg_temp.rl_id('t4'))), 'ok');
  RAISE NOTICE 'DRY 20270133a t_drept ok';
END $t$;

-- ── t_plan: previzualizarea re-legarii (valori scrise de mana din regula de reconciliere) + paritatea cu planul de import pe aceeasi foaie ──
DO $t$
DECLARE v jsonb; p jsonb; s text; s2 text;
BEGIN
  PERFORM pg_temp.rl_ca('b');
  v := public.fn_izo_dosar_relega_plan(pg_temp.rl_id('p1'), pg_temp.rl_id('t4'));
  IF v->'numar' IS DISTINCT FROM '{"total": 6, "schimbate": 4, "neschimbate": 2}'::jsonb
     OR v->'inainte' IS DISTINCT FROM '{"teava": 0, "bucata": 0, "ambigua": 0, "fara_serie": 1, "nerezolvata": 5}'::jsonb
     OR v->'dupa' IS DISTINCT FROM '{"teava": 3, "bucata": 0, "ambigua": 1, "fara_serie": 1, "nerezolvata": 1}'::jsonb
     OR v->'tranzitii' IS DISTINCT FROM '{"nerezolvata>teava": 3, "nerezolvata>ambigua": 1}'::jsonb THEN
    RAISE EXCEPTION 't_plan FAIL: numaratorile = % / % / % / %', v->'numar', v->'inainte', v->'dupa', v->'tranzitii';
  END IF;
  SELECT string_agg(r->>'cheie' || ':' || (r->'din'->>'legatura') || '>' || (r->'in'->>'legatura') || ':' || coalesce(r->'in'->>'cod_pachet', '-'), ',' ORDER BY r->>'cheie') INTO s
    FROM jsonb_array_elements(v->'randuri') r;
  IF s IS DISTINCT FROM 'T4S1:nerezolvata>teava:T4S1,T4S2:nerezolvata>teava:T4S99,T4S4:nerezolvata>ambigua:-,T4S6:nerezolvata>teava:T4S6' THEN
    RAISE EXCEPTION 't_plan FAIL: randurile = %', s;
  END IF;
  SELECT string_agg(a->>'cod' || '@' || (a->>'cheie'), ',' ORDER BY a->>'cod') INTO s FROM jsonb_array_elements(v->'avertismente') a;
  IF s IS DISTINCT FROM 'cod_diferit_pachet@T4S2,serie_ambigua_pachete@T4S4' THEN RAISE EXCEPTION 't_plan FAIL: avertismentele = %', s; END IF;
  IF v->>'amprenta' !~ '^[0-9a-f]{64}$' OR (public.fn_izo_dosar_relega_plan(pg_temp.rl_id('p1'), pg_temp.rl_id('t4')))->>'amprenta' IS DISTINCT FROM v->>'amprenta' THEN
    RAISE EXCEPTION 't_plan FAIL: amprenta nu e stabila pe aceeasi stare';
  END IF;
  -- paritatea (L19): planul de import pe ACEEASI foaie calculeaza aceeasi legatura (legatura, teava_id, bucata_id, cod_pachet) pe fiecare rand
  p := public.fn_izo_dosar_plan(pg_temp.rl_id('p1'), pg_temp.rl_id('t4'), pg_temp.rl_payload());
  SELECT string_agg(x->>'cheie' || ':' || (x->>'legatura') || ':' || coalesce(x->>'teava_id', '-') || ':' || coalesce(x->>'bucata_id', '-') || ':' || coalesce(x->>'cod_pachet', '-'), ',' ORDER BY x->>'cheie')
    INTO s FROM jsonb_array_elements(p->'randuri') x;
  SELECT string_agg(k || ':' || l, ',' ORDER BY k) INTO s2 FROM (
    SELECT r->>'cheie' AS k, (r->'in'->>'legatura') || ':' || coalesce(r->'in'->>'teava_id', '-') || ':' || coalesce(r->'in'->>'bucata_id', '-') || ':' || coalesce(r->'in'->>'cod_pachet', '-') AS l
      FROM jsonb_array_elements(v->'randuri') r
    UNION ALL SELECT 'T4S3', 'nerezolvata:-:-:-' UNION ALL SELECT 'T4S5', 'fara_serie:-:-:-') z;
  IF s IS DISTINCT FROM s2 THEN RAISE EXCEPTION 't_plan FAIL: paritatea plan de import / re-legare: % <> %', s, s2; END IF;
  RAISE NOTICE 'DRY 20270133a t_plan ok (paritate cu fn_izo_dosar_plan pe 6 randuri)';
END $t$;

-- ── t_relega: validarile, confirmarea veche (PT412, nimic scris), aplicarea, urma, idempotenta ──
DO $t$
DECLARE v jsonb; r jsonb; amp text; s text;
BEGIN
  PERFORM pg_temp.rl_ca('b');
  amp := (public.fn_izo_dosar_relega_plan(pg_temp.rl_id('p1'), pg_temp.rl_id('t4')))->>'amprenta';
  PERFORM pg_temp.rl_astept('t_relega', 'motiv gol', pg_temp.rl_cod(format('SELECT public.fn_izo_dosar_relega(%s, %s, %L, %L)', pg_temp.rl_id('p1'), pg_temp.rl_id('t4'), ' ', amp)), '22023');
  PERFORM pg_temp.rl_astept('t_relega', 'amprenta invalida', pg_temp.rl_cod(format('SELECT public.fn_izo_dosar_relega(%s, %s, %L, %L)', pg_temp.rl_id('p1'), pg_temp.rl_id('t4'), 'pachete incarcate', 'abc')), '22023');
  PERFORM pg_temp.rl_astept('t_relega', 'amprenta altei stari', pg_temp.rl_cod(format('SELECT public.fn_izo_dosar_relega(%s, %s, %L, %L)', pg_temp.rl_id('p1'), pg_temp.rl_id('t4'), 'pachete incarcate', repeat('0', 64))), 'PT412');
  r := public.fn_izo_dosar_relega(pg_temp.rl_id('p1'), pg_temp.rl_id('t4'), 'pachetele de lansare incarcate dupa import', amp);
  IF (r->>'schimbate')::int IS DISTINCT FROM 4 OR r->>'relegare_id' IS NULL OR r->'numar'->'tranzitii' IS DISTINCT FROM '{"nerezolvata>teava": 3, "nerezolvata>ambigua": 1}'::jsonb THEN
    RAISE EXCEPTION 't_relega FAIL: rezultatul = %', r;
  END IF;
  INSERT INTO rl_fix (k, id, t) VALUES ('relega', (r->>'relegare_id')::bigint, amp);
  -- protocolul (Jakarinos r1 P1): aplicarea tine lock-ul consultativ EXCLUSIV (73010, proiect) pana la COMMIT — scriitorii pachetelor / tevilor / bucatilor
  -- il cer PARTAJAT, deci sursele reconcilierii nu se schimba intre recalculare si COMMIT
  IF NOT EXISTS (SELECT 1 FROM pg_locks l WHERE l.locktype = 'advisory' AND l.classid = 73010 AND l.objid = pg_temp.rl_id('p1')::integer AND l.objsubid = 2
                   AND l.mode = 'ExclusiveLock' AND l.granted AND l.pid = pg_backend_pid()) THEN
    RAISE EXCEPTION 't_relega FAIL: aplicarea nu tine lock-ul exclusiv (73010, proiect)';
  END IF;
  -- idempotenta: a doua previzualizare = 0 schimbari; a doua aplicare = nimic scris; confirmarea veche (amprenta de dinainte) = PT412
  v := public.fn_izo_dosar_relega_plan(pg_temp.rl_id('p1'), pg_temp.rl_id('t4'));
  IF v->'numar' IS DISTINCT FROM '{"total": 6, "schimbate": 0, "neschimbate": 6}'::jsonb OR jsonb_array_length(v->'randuri') <> 0 THEN RAISE EXCEPTION 't_relega FAIL: a doua previzualizare = %', v->'numar'; END IF;
  r := public.fn_izo_dosar_relega(pg_temp.rl_id('p1'), pg_temp.rl_id('t4'), 'a doua rulare', v->>'amprenta');
  IF (r->>'schimbate')::int IS DISTINCT FROM 0 OR r->>'relegare_id' IS NOT NULL THEN RAISE EXCEPTION 't_relega FAIL: a doua aplicare = %', r; END IF;
  PERFORM pg_temp.rl_astept('t_relega', 'reincercarea cu amprenta de dinainte', pg_temp.rl_cod(format('SELECT public.fn_izo_dosar_relega(%s, %s, %L, %L)', pg_temp.rl_id('p1'), pg_temp.rl_id('t4'), 'pachetele de lansare incarcate dupa import', amp)), 'PT412');
  -- planul de import pe aceeasi foaie: acum totul 'neschimbata' (legatura persistata = cea calculata)
  v := public.fn_izo_dosar_plan(pg_temp.rl_id('p1'), pg_temp.rl_id('t4'), pg_temp.rl_payload());
  IF v->'numar'->>'neschimbate' IS DISTINCT FROM '6' OR v->'numar'->>'modificate' IS DISTINCT FROM '0' THEN RAISE EXCEPTION 't_relega FAIL: planul de import dupa re-legare = %', v->'numar'; END IF;
  -- garda sursei NU e ocolita: reimportul aceleiasi foi = 23505 sursa_deja_importata
  PERFORM pg_temp.rl_astept('t_relega', 'reimportul aceleiasi foi', pg_temp.rl_cod(format('SELECT public.fn_izo_dosar_aplica(%s, %s, %L, %L::jsonb, %L, %L)', pg_temp.rl_id('p1'), pg_temp.rl_id('t4'),
    'dry-rl-import-2', pg_temp.rl_payload()::text, 'reimport', v->>'amprenta')), '23505');
  PERFORM pg_temp.rl_ca('a');
  s := pg_temp.rl_legaturi();
  IF s IS DISTINCT FROM 'T4S1:teava:true:T4S1,T4S2:teava:true:T4S99,T4S3:nerezolvata:false:-,T4S4:ambigua:false:-,T4S5:fara_serie:false:-,T4S6:teava:true:T4S6' THEN
    RAISE EXCEPTION 't_relega FAIL: legaturile dupa re-legare = %', s;
  END IF;
  RAISE NOTICE 'DRY 20270133a t_relega ok';
END $t$;

-- ── t_urma (ca postgres): un rand de urma, cu cine / motiv / cate / imaginile; sudurile, sursa importului si istoricul importurilor neatinse; urma imuabila ──
RESET ROLE;
DO $t$
DECLARE g record; v_id bigint := pg_temp.rl_id('relega');
BEGIN
  SELECT * INTO g FROM public.izo_dosar_relegari WHERE proiect_id = pg_temp.rl_id('p1');
  IF (SELECT count(*) FROM public.izo_dosar_relegari WHERE proiect_id = pg_temp.rl_id('p1')) <> 1 OR g.id IS DISTINCT FROM v_id
     OR g.creat_de IS DISTINCT FROM pg_temp.rl_u('b') OR g.motiv IS DISTINCT FROM 'pachetele de lansare incarcate dupa import' OR g.n_schimbate <> 4
     OR g.tronson_id IS DISTINCT FROM pg_temp.rl_id('t4') OR g.amprenta_plan IS DISTINCT FROM pg_temp.rl_txt('relega')
     OR (SELECT string_agg((x->'inainte'->>'legatura') || '>' || (x->'dupa'->>'legatura'), ',' ORDER BY (x->>'dosar_id')::bigint) FROM jsonb_array_elements(g.schimbari) x)
          IS DISTINCT FROM 'nerezolvata>teava,nerezolvata>teava,nerezolvata>ambigua,nerezolvata>teava'
     OR g.numar->'dupa' IS DISTINCT FROM '{"teava": 3, "bucata": 0, "ambigua": 1, "fara_serie": 1, "nerezolvata": 1}'::jsonb THEN
    RAISE EXCEPTION 't_urma FAIL: randul de urma = %', to_jsonb(g) - 'schimbari';
  END IF;
  -- sudurile (rândul izo_suduri întreg), proveniența ne-legată (rând, indicativ, serie, șarjă, lungime, poanson, import), importurile și istoricul lor: neatinse
  IF pg_temp.rl_neatinse() IS DISTINCT FROM pg_temp.rl_txt('neatinse0') THEN
    RAISE EXCEPTION 't_urma FAIL: re-legarea a atins sudurile / proveniența / importurile (amprenta % <> %)', pg_temp.rl_neatinse(), pg_temp.rl_txt('neatinse0');
  END IF;
  PERFORM pg_temp.rl_astept('t_urma', 'UPDATE pe urma', pg_temp.rl_cod(format('UPDATE public.izo_dosar_relegari SET motiv = %L WHERE id = %s', 'altul', v_id)), '42501');
  PERFORM pg_temp.rl_astept('t_urma', 'DELETE pe urma', pg_temp.rl_cod(format('DELETE FROM public.izo_dosar_relegari WHERE id = %s', v_id)), '42501');
  PERFORM pg_temp.rl_astept('t_urma', 'TRUNCATE pe urma', pg_temp.rl_cod('TRUNCATE public.izo_dosar_relegari'), '42501');
  RAISE NOTICE 'DRY 20270133a t_urma ok';
END $t$;

-- ── t_citire: urma se citeste ca importurile (owner / atribuire izo pe proiect); MP-ul altui proiect nu o vede; clientii nu scriu ──
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  PERFORM pg_temp.rl_ca('d');
  IF (SELECT count(*) FROM public.izo_dosar_relegari WHERE proiect_id = pg_temp.rl_id('p1')) <> 1 THEN RAISE EXCEPTION 't_citire FAIL: editorul cu atribuire izo nu vede urma'; END IF;
  PERFORM pg_temp.rl_ca('c');
  IF (SELECT count(*) FROM public.izo_dosar_relegari WHERE proiect_id = pg_temp.rl_id('p1')) <> 0 THEN RAISE EXCEPTION 't_citire FAIL: MP-ul altui proiect vede urma'; END IF;
  PERFORM pg_temp.rl_ca('b');
  PERFORM pg_temp.rl_astept('t_citire', 'INSERT direct', pg_temp.rl_cod(format('INSERT INTO public.izo_dosar_relegari (proiect_id, tronson_id, motiv, amprenta_plan, n_schimbate, numar, schimbari, creat_de) VALUES (%s, %s, %L, %L, 1, %L, %L, %L)',
    pg_temp.rl_id('p1'), pg_temp.rl_id('t4'), 'fals', repeat('0', 64), '{}', '[{}]', pg_temp.rl_u('b'))), '42501');
  PERFORM pg_temp.rl_astept('t_citire', 'UPDATE direct pe izo_dosar_suduri', pg_temp.rl_cod(format('UPDATE public.izo_dosar_suduri SET legatura = %L WHERE id > 0', 'nerezolvata')), '42501');
  PERFORM pg_temp.rl_astept('t_citire', 'functia comuna', pg_temp.rl_cod(format('SELECT public.fn_izo_dosar_reconciliaza(%s, %s, 4, %L, %L, NULL, 12.37)', pg_temp.rl_id('p1'), pg_temp.rl_id('t4'), 'T4S1', 'DRY4CA0001')), '42501');
  RAISE NOTICE 'DRY 20270133a t_citire ok';
END $t$;
RESET ROLE;

-- ── t_anon: fara EXECUTE / SELECT ──
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
DO $t$
BEGIN
  IF auth.uid() IS NOT NULL OR current_user <> 'anon' THEN RAISE EXCEPTION 't_anon: identitate gresita'; END IF;
  PERFORM pg_temp.rl_astept('t_anon', 'SELECT urma', pg_temp.rl_cod('SELECT count(*) FROM public.izo_dosar_relegari'), '42501');
  PERFORM pg_temp.rl_astept('t_anon', 'EXECUTE plan', pg_temp.rl_cod(format('SELECT public.fn_izo_dosar_relega_plan(%s, %s)', pg_temp.rl_id('p1'), pg_temp.rl_id('t4'))), '42501');
  PERFORM pg_temp.rl_astept('t_anon', 'EXECUTE aplicare', pg_temp.rl_cod(format('SELECT public.fn_izo_dosar_relega(%s, %s, %L, %L)', pg_temp.rl_id('p1'), pg_temp.rl_id('t4'), 'motiv anon', repeat('0', 64))), '42501');
  RAISE NOTICE 'DRY 20270133a t_anon ok';
END $t$;
RESET ROLE;

-- ── t_departajare (r5, cerinta 03.12.2026): seria pe MAI MULTE pozitii (teava taiata), functia comuna chemata direct ca postgres, pe tipurile clonei
--    (executie_tevi.lungime_m, normalizatorul real). Asteptarile scrise de mana din regula: (1) codul sudurii decide intre doua bucati egale; (2) altfel
--    lungimea, |delta| <= 0,01 m (0,010 da, 0,011 nu); (3) cod si lungime pe pozitii diferite = 'ambigua' + departajare_conflict; (4) pozitii identice
--    (dublura de granita, fara cod) sau fara lungime = 'ambigua'. FIXTURI: pe clona se completeaza doar INSERT-urile, daca cer alte coloane. ──
DO $fix$
DECLARE v_t bigint; v_k bigint; v_k2 bigint;
BEGIN
  INSERT INTO public.executie_tronsoane (proiect_id, cod, km_start_m, km_end_m) VALUES (pg_temp.rl_id('p1'), 'T6', 9000, 12000) RETURNING id INTO v_t;
  INSERT INTO public.executie_pachete_lansare (proiect_id, tronson_id, km_start_m) VALUES (pg_temp.rl_id('p1'), v_t, 9100) RETURNING id INTO v_k;
  INSERT INTO public.executie_pachete_lansare (proiect_id, tronson_id, km_start_m) VALUES (pg_temp.rl_id('p1'), v_t, 9200) RETURNING id INTO v_k2;
  INSERT INTO public.executie_tevi (pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, sudura_cod) VALUES
    (v_k, 1, 'teava', 'DRY6CA0001', 'SA00001', 1.5, 'T6S1'), (v_k, 2, 'teava', 'DRY6CA0001', 'SA00001', 1.5, 'T6S2'),
    (v_k, 3, 'teava', 'DRY6CA0002', 'SA00001', 4.2, NULL), (v_k, 4, 'teava', 'DRY6CA0002', 'SA00001', 6.011, NULL),
    (v_k, 5, 'teava', 'DRY6CA0003', 'SA00001', 3.0, 'T6S5'), (v_k, 6, 'teava', 'DRY6CA0003', 'SA00001', 9.0, NULL),
    (v_k, 7, 'teava', 'DRY6CA0004', 'SA00001', 12.0, 'T6S7'), (v_k2, 1, 'teava', 'DRY6CA0004', 'SA00001', 12.0, NULL);
  INSERT INTO rl_fix (k, id) VALUES ('t6', v_t), ('k61', v_k), ('k62', v_k2);
END $fix$;
-- rezultatul functiei comune pe T6, ca text: legatura:pachet#pozitie:avertismentele
CREATE FUNCTION pg_temp.rl_dep(p_cheie text, p_serie text, p_lung numeric) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v jsonb := public.fn_izo_dosar_reconciliaza(pg_temp.rl_id('p1'), pg_temp.rl_id('t6'), 6, p_cheie, p_serie, NULL, p_lung);
BEGIN
  RETURN (v->>'legatura') || ':' || coalesce((SELECT CASE t.pachet_id WHEN pg_temp.rl_id('k61') THEN 'k61' WHEN pg_temp.rl_id('k62') THEN 'k62' END || '#' || t.poz_in_pachet
                                                FROM public.executie_tevi t WHERE t.id = (v->>'teava_id')::bigint), '-')
    || ':' || coalesce((SELECT string_agg(a->>'cod', ',' ORDER BY i) FROM jsonb_array_elements(v->'avertismente') WITH ORDINALITY x(a, i)), '');
END $f$;
DO $t$
DECLARE c record; s text;
BEGIN
  FOR c IN SELECT * FROM (VALUES
      ('T6S1', 'DRY6CA0001', 1.50, 'teava:k61#1:departajat_sudura'), ('T6S2', 'DRY6CA0001', 1.50, 'teava:k61#2:departajat_sudura'),
      ('T6S3', 'DRY6CA0001', 1.50, 'ambigua:-:serie_ambigua_pachete'),
      ('T6S3', 'DRY6CA0002', 4.21, 'teava:k61#3:departajat_lungime'), ('T6S3', 'DRY6CA0002', 6.00, 'ambigua:-:serie_ambigua_pachete'),
      ('T6S3', 'DRY6CA0002', NULL, 'ambigua:-:serie_ambigua_pachete'),
      ('T6S5', 'DRY6CA0003', 9.00, 'ambigua:-:serie_ambigua_pachete,departajare_conflict'), ('T6S5', 'DRY6CA0003', 3.00, 'teava:k61#5:departajat_sudura'),
      ('T6S7', 'DRY6CA0004', 12.00, 'teava:k61#7:departajat_sudura'), ('T6S8', 'DRY6CA0004', 12.00, 'ambigua:-:serie_ambigua_pachete')) x(cheie, serie, lung, astept) LOOP
    s := pg_temp.rl_dep(c.cheie, c.serie, c.lung);
    IF s IS DISTINCT FROM c.astept THEN RAISE EXCEPTION 't_departajare FAIL: % / % / % = % (astepta %)', c.cheie, c.serie, c.lung, s, c.astept; END IF;
  END LOOP;
  RAISE NOTICE 'DRY 20270133a t_departajare ok';
END $t$;
DO $t$ BEGIN RAISE NOTICE 'DRY 20270133a TOTUL OK'; END $t$;
ROLLBACK;
