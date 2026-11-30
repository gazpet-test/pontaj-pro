-- DRY 20270117a_izometrie_suduri_dosar: se ruleaza DUPA aplicarea migrarii, intr-o singura tranzactie cu ROLLBACK la final (nimic ramane),
-- pe clona PG17 (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_izometrie_suduri_dosar_local.mjs). Fiecare bloc scrie
-- NOTICE 'DRY 20270117a <bloc> ok …'; orice abatere = exceptie. Valorile asteptate vin din contract (docs/ctc/S1_IMPORT_SUDURI_DOSAR.md) si din
-- spec (§5 validarile 1, 6, 7), nu din codul testat (L25). Identitatea: ambele surse JWT + SET LOCAL ROLE authenticated, verificate la fiecare
-- schimbare (auth.uid, current_user, rol fara BYPASSRLS). Conturi SINTETICE (uuid-uri f2000000-…): a = owner, b = managerul proiectului P1
-- (fisa 9311), c = managerul P2 (fisa 9312), d = 'executie' editor cu atribuire izo pe P1 (citeste), g = fara modul.
-- Proiectul P1 cu tronsoanele T1 / T2 si un pachet cu 5 tevi; P2 cu un tronson. Fluxul de teren se proba ca izo_teren_editor (SET LOCAL ROLE, ca
-- RPC-urile E4b), pe o declaratie de montaj in ciorna.
-- FIXTURI: pe clona, daca employees / profiles / izo_preverificari / izo_declaratii cer alte coloane NOT NULL, se completeaza DOAR blocul FIXTURI.
-- Constrangerile productiei cunoscute (22.11.2026): employees.department NOT NULL, profiles.role explicit, o fisa = un cont, user_module_access.module → app_modules(key).
-- executie_tevi.poz_km_m NU se scrie de mana: pe productie e derivat de cascada pachetului (fn_executie_recalc_poz_km: km_start_m al pachetului + lungimile
-- cumulate, ROUND la metru; pachet fara km_start_m = toate tevile NULL). Fixtura da km_start_m + lungimi si VERIFICA pozitiile derivate (proba pe clona 176,
-- 30.11.2026: valorile puse direct deveneau NULL si avertismentul km_diferit_pachet@16 lipsea).
BEGIN;
SET LOCAL search_path = public, pg_temp;
CREATE TEMP TABLE sd_fix (k text PRIMARY KEY, id bigint) ON COMMIT DROP;
GRANT SELECT, INSERT ON sd_fix TO authenticated, izo_teren_editor;
GRANT SELECT ON sd_fix TO anon;

-- ── t_migrare: precondiția (migrarea aplicată) ──
DO $t$
BEGIN
  IF to_regclass('public.izo_dosar_importuri') IS NULL OR to_regclass('public.izo_dosar_suduri') IS NULL OR to_regclass('public.izo_dosar_istoric') IS NULL
     OR (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\_izo\_dosar\_%') <> 5
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'izo_suduri' AND column_name = 'sursa')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.izo_suduri'::regclass AND tgname = 'a1_izo_suduri_dosar' AND tgenabled = 'A') THEN
    RAISE EXCEPTION 't_migrare FAIL: migrarea 20270117a nu e aplicata';
  END IF;
  -- secventele identity ale tabelelor noi: fara USAGE pentru scriitor (poarta E4 „ACL schema/secvente” tine lista exacta; identity nu cere USAGE) si poarta E4
  -- verde (fn_izo_porti_e4_lipsa: reala pe clona, reprodusa in schelet; nu toata fn_izo_porti_lipsa, pentru ca fixturile probei PGlite schimba stampilele stub-urilor)
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S' AND c.relname LIKE 'izo\_dosar\_%'
               AND (has_sequence_privilege('izo_montaj_writer', c.oid, 'USAGE') OR has_sequence_privilege('authenticated', c.oid, 'USAGE')))
     OR public.fn_izo_porti_e4_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION 't_migrare FAIL: secventele izo_dosar_ au drepturi sau poarta E4 nu e verde: %', public.fn_izo_porti_e4_lipsa();
  END IF;
  RAISE NOTICE 'DRY 20270117a t_migrare ok';
END $t$;

-- ── FIXTURI (identitati sintetice; id-urile vin din RETURNING) ──
DO $fix$
DECLARE v bigint; v_t bigint; v_t2 bigint; v_k bigint; v_pv bigint; v_s text;
BEGIN
  INSERT INTO public.employees (id, name, department) VALUES (9311, 'DRY S1 MP UNU', 'Executie'), (9312, 'DRY S1 MP DOI', 'Executie');
  IF to_regclass('auth.users') IS NOT NULL THEN
    INSERT INTO auth.users (id) SELECT x::uuid FROM unnest(ARRAY['f2000000-0000-4000-8000-0000000000a1', 'f2000000-0000-4000-8000-0000000000b1',
      'f2000000-0000-4000-8000-0000000000c1', 'f2000000-0000-4000-8000-0000000000d1', 'f2000000-0000-4000-8000-0000000000f1']) x
    ON CONFLICT (id) DO NOTHING;
  END IF;
  INSERT INTO public.profiles (id, is_owner, employee_id, role) VALUES
    ('f2000000-0000-4000-8000-0000000000a1', true, NULL, 'teren'), ('f2000000-0000-4000-8000-0000000000b1', false, 9311, 'teren'),
    ('f2000000-0000-4000-8000-0000000000c1', false, 9312, 'teren'), ('f2000000-0000-4000-8000-0000000000d1', false, NULL, 'teren'),
    ('f2000000-0000-4000-8000-0000000000f1', false, NULL, 'teren')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('executie', NULL, 'Executie', true, true) ON CONFLICT (key) DO NOTHING;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('f2000000-0000-4000-8000-0000000000d1', 'executie', 'editor');
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-S1-P1', 'Dry S1 P1', 9311) RETURNING id INTO v;
  INSERT INTO sd_fix VALUES ('p1', v);
  INSERT INTO public.executie_tronsoane (proiect_id, cod, km_start_m, km_end_m) VALUES (v, 'T1', 0, 2000) RETURNING id INTO v_t;
  INSERT INTO sd_fix VALUES ('t1', v_t);
  INSERT INTO public.executie_tronsoane (proiect_id, cod, km_start_m, km_end_m) VALUES (v, 'T2', 2000, 5000) RETURNING id INTO v_t2;
  INSERT INTO sd_fix VALUES ('t2', v_t2);
  -- pachetul cu km_start_m 48; pozitiile tevilor le DERIVA cascada productiei (prima = 48; apoi + 13,00 → 61; + 12,30 → 73,30 → 73; + 11,70 → 85),
  -- iar fixtura le verifica: fara trigger-ele de recalcul (sau cu alta formula) = FAIL aici, nu un t_plan „trecut” fara nicio comparatie de km
  INSERT INTO public.executie_pachete_lansare (proiect_id, tronson_id, km_start_m) VALUES (v, v_t, 48) RETURNING id INTO v_k;
  INSERT INTO public.executie_tevi (pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, sudura_cod) VALUES
    (v_k, 1, 'teava', 'DRY1CA00001', 'SA00001', 12.37, 'T1S108'), (v_k, 2, 'teava', 'DRY1CA00002', 'SA00001', 13.00, 'T1S107'),
    (v_k, 3, 'teava', 'DRY1CA00003', 'SA00002', 12.30, 'T1S999'), (v_k, 4, 'teava', 'DRY1CA00009', 'SA00002', 11.70, 'T1S105');
  SELECT string_agg(coalesce(poz_km_m::text, '-'), ',' ORDER BY poz_in_pachet) INTO v_s FROM public.executie_tevi WHERE pachet_id = v_k;
  IF v_s IS DISTINCT FROM '48,61,73,85' THEN
    RAISE EXCEPTION 'fixturi FAIL: poz_km_m derivat de cascada pachetului = % (astepta 48,61,73,85: fn_executie_recalc_poz_km / trigger-ele ei lipsesc sau au alta formula)', v_s;
  END IF;
  INSERT INTO public.izo_atribuiri (proiect_id, profile_id, rol, acordat_de, motiv) VALUES (v, 'f2000000-0000-4000-8000-0000000000d1', 'inginer_izometrie', 'dry', 'dry-run 20270117a');
  -- declaratia de montaj in ciorna pentru fluxul de teren (fn_izo_sudura_ins)
  INSERT INTO public.izo_preverificari (uid, proiect_id, tronson_id, autor_profile_id, dispozitiv_id)
  VALUES (gen_random_uuid(), v, v_t, 'f2000000-0000-4000-8000-0000000000b1', gen_random_uuid()) RETURNING id INTO v_pv;
  INSERT INTO public.izo_declaratii (uid, preverificare_id, proiect_id, tronson_id, tip, versiune, declarat_de, declarat_de_angajat, dispozitiv_id, ultimul_op_id,
                                     stare, identificare, payload, data_montaj)
  VALUES (gen_random_uuid(), v_pv, v, v_t, 'montaj', 1, 'f2000000-0000-4000-8000-0000000000b1', 9311, gen_random_uuid(), gen_random_uuid(),
          'ciorna', 'nerezolvata', '{}'::jsonb, DATE '2026-11-01') RETURNING id INTO v;
  INSERT INTO sd_fix VALUES ('decl', v);
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-S1-P2', 'Dry S1 P2', 9312) RETURNING id INTO v;
  INSERT INTO sd_fix VALUES ('p2', v);
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v, 'TR1') RETURNING id INTO v_t;
  INSERT INTO sd_fix VALUES ('tb1', v_t);
  RAISE NOTICE 'DRY 20270117a fixturi ok: P1 %, P2 %', (SELECT id FROM sd_fix WHERE k = 'p1'), (SELECT id FROM sd_fix WHERE k = 'p2');
END $fix$;
CREATE FUNCTION pg_temp.sd_id(p text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT id FROM sd_fix WHERE k = p $f$;
CREATE FUNCTION pg_temp.sd_u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('f2000000-0000-4000-8000-0000000000' || CASE p WHEN 'a' THEN 'a1' WHEN 'b' THEN 'b1' WHEN 'c' THEN 'c1' WHEN 'd' THEN 'd1' WHEN 'g' THEN 'f1' END)::uuid
$f$;
CREATE FUNCTION pg_temp.sd_ca(p text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE v uuid := pg_temp.sd_u(p);
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  IF auth.uid() IS DISTINCT FROM v OR current_user <> 'authenticated' OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'identitate gresita: uid % user %', auth.uid(), current_user;
  END IF;
END $f$;
-- rezultatul unei instructiuni intr-o sub-tranzactie: 'ok' sau SQLSTATE: mesaj (instructiunea e text scris in acest fisier, nu date externe)
CREATE FUNCTION pg_temp.sd_cod(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || ': ' || SQLERRM;
END $f$;
CREATE FUNCTION pg_temp.sd_astept(p_bloc text, p_ce text, p_rez text, p_cod text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_rez IS NULL OR (p_cod = 'ok' AND p_rez <> 'ok') OR (p_cod <> 'ok' AND left(p_rez, length(p_cod) + 1) <> p_cod || ':') THEN
    RAISE EXCEPTION '% FAIL: % = % (astepta %)', p_bloc, p_ce, coalesce(p_rez, 'NULL'), p_cod;
  END IF;
END $f$;
-- un rand de payload (date sintetice, doar coduri)
CREATE FUNCTION pg_temp.sd_rand(p_rand int, p_ind text, p_serie text, p_poanson text, p_km numeric) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT jsonb_build_object('rand', p_rand, 'indicativ', p_ind, 'serie', p_serie, 'sarja', 'SA00001', 'lungime_m', 12.37, 'poanson', p_poanson, 'km_m', p_km, 'data_sudura', NULL)
$f$;
CREATE FUNCTION pg_temp.sd_payload(p_sha text, p_tronson_text text, p_randuri jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT jsonb_build_object('format', 'centralizator_dwg', 'fisier', 'dry_s1.xlsx', 'foaie', 'CENTRALIZATOR', 'fisier_sha256', p_sha, 'tronson_text', p_tronson_text, 'randuri', p_randuri)
$f$;
-- km-ul din schema fata de poz_km_m DERIVAT al tevii (48 / 61 / 73, verificat in FIXTURI): 48.97 si 62.00 (diferenta exact 1,00 m) = ok; 74.01 (1,01 m) = avertisment km_diferit_pachet
CREATE FUNCTION pg_temp.sd_p1() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT pg_temp.sd_payload(repeat('a1', 32), 'T1', jsonb_build_array(
    pg_temp.sd_rand(14, 'T1S108', 'DRY1CA00001', 'PAA;WGP', 48.97), pg_temp.sd_rand(15, 'T1S107', 'DRY1CA00002', 'MCN;PGM', 62.00),
    pg_temp.sd_rand(16, 'T1S106R', 'DRY1CA00003', 'TK;TZ', 74.01), pg_temp.sd_rand(17, 'T1S105', 'DRY1CA00099', 'GJ/GV', NULL),
    pg_temp.sd_rand(18, 'T1S104', NULL, 'PAA;WGP', NULL), pg_temp.sd_rand(19, 'T2S223', 'DRY1CA00006', NULL, NULL)))
$f$;
-- amprenta planului pentru P1 / T1 (contul curent trebuie sa aiba dreptul; cea previzualizata si confirmata, ceruta de fn_izo_dosar_aplica)
CREATE FUNCTION pg_temp.sd_amp(p jsonb) RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT (public.fn_izo_dosar_plan(pg_temp.sd_id('p1'), pg_temp.sd_id('t1'), p))->>'amprenta'
$f$;

SET LOCAL ROLE authenticated;

-- ── t_drept: planul e al managerului proiectului / owner-ului (fn_sud_drept 'scriere'); editorul executie, MP-ul altui proiect, contul fara modul = 42501 ──
DO $t$
DECLARE c text; f text := 'SELECT public.fn_izo_dosar_plan(%s, %s, %L::jsonb)';
BEGIN
  FOREACH c IN ARRAY ARRAY['d', 'c', 'g'] LOOP
    PERFORM pg_temp.sd_ca(c);
    PERFORM pg_temp.sd_astept('t_drept', 'contul ' || c, pg_temp.sd_cod(format(f, pg_temp.sd_id('p1'), pg_temp.sd_id('t1'), pg_temp.sd_p1()::text)), '42501');
  END LOOP;
  PERFORM pg_temp.sd_ca('b');
  PERFORM pg_temp.sd_astept('t_drept', 'tronsonul altui proiect', pg_temp.sd_cod(format(f, pg_temp.sd_id('p1'), pg_temp.sd_id('tb1'), pg_temp.sd_p1()::text)), '22023');
  PERFORM pg_temp.sd_astept('t_drept', 'MP P1 pe P1 / T1', pg_temp.sd_cod(format(f, pg_temp.sd_id('p1'), pg_temp.sd_id('t1'), pg_temp.sd_p1()::text)), 'ok');
  PERFORM pg_temp.sd_ca('a');
  PERFORM pg_temp.sd_astept('t_drept', 'owner pe P1 / T1', pg_temp.sd_cod(format(f, pg_temp.sd_id('p1'), pg_temp.sd_id('t1'), pg_temp.sd_p1()::text)), 'ok');
  RAISE NOTICE 'DRY 20270117a t_drept ok';
END $t$;

-- ── t_plan: validarile (spec §5.1 / §5.7), reconcilierea cu executie_tevi, numaratorile — scrise de mana din contract ──
DO $t$
DECLARE p jsonb; v jsonb; s text;
BEGIN
  PERFORM pg_temp.sd_ca('b');
  v := public.fn_izo_dosar_plan(pg_temp.sd_id('p1'), pg_temp.sd_id('t1'), pg_temp.sd_p1());
  IF (v->>'aplicabil')::boolean IS NOT TRUE OR v->'numar' IS DISTINCT FROM
       '{"total": 5, "adaugate": 5, "blocante": 0, "disparute": 0, "racorduri": 1, "modificate": 0, "nerezolvate": 2, "neschimbate": 0}'::jsonb THEN
    RAISE EXCEPTION 't_plan FAIL: numaratorile = %', v->'numar';
  END IF;
  SELECT string_agg(r->>'cheie' || ':' || (r->>'legatura') || ':' || (r->>'refacuta'), ',' ORDER BY (r->>'rand')::int) INTO s FROM jsonb_array_elements(v->'randuri') r;
  IF s IS DISTINCT FROM 'T1S108:teava:false,T1S107:teava:false,T1S106:teava:true,T1S105:nerezolvata:false,T1S104:fara_serie:false' THEN
    RAISE EXCEPTION 't_plan FAIL: legaturile = %', s;
  END IF;
  SELECT string_agg(a->>'cod' || '@' || coalesce(a->>'rand', '-'), ',' ORDER BY a->>'cod') INTO s FROM jsonb_array_elements(v->'avertismente') a;
  IF s IS DISTINCT FROM 'cod_diferit_pachet@16,km_diferit_pachet@16,racord_alt_tronson@19' THEN RAISE EXCEPTION 't_plan FAIL: avertismentele = %', s; END IF;
  -- km-ul din schema ramane in plan (km_m) langa cel al tevii (poz_km_m); nicio pozitie a doua nu se stocheaza (verificat in t_aplica)
  SELECT string_agg(r->>'cheie' || ':' || coalesce(r->>'km_m', '-') || '/' || coalesce(r->>'poz_km_m', '-'), ',' ORDER BY (r->>'rand')::int) INTO s FROM jsonb_array_elements(v->'randuri') r;
  IF s IS DISTINCT FROM 'T1S108:48.97/48,T1S107:62.00/61,T1S106:74.01/73,T1S105:-/-,T1S104:-/-' THEN RAISE EXCEPTION 't_plan FAIL: km schema / pachet = %', s; END IF;
  -- validarea 1: foaia altui tronson (titlul spune T2) = blocant; tronson_text lipsa = blocant
  v := public.fn_izo_dosar_plan(pg_temp.sd_id('p1'), pg_temp.sd_id('t1'), pg_temp.sd_p1() || '{"tronson_text": "T2"}');
  IF (v->>'aplicabil')::boolean OR (v->'blocante'->0->>'cod') IS DISTINCT FROM 'tronson_fisier_diferit' THEN RAISE EXCEPTION 't_plan FAIL: tronson gresit = %', v->'blocante'; END IF;
  v := public.fn_izo_dosar_plan(pg_temp.sd_id('p1'), pg_temp.sd_id('t1'), pg_temp.sd_p1() - 'tronson_text');
  IF (v->>'aplicabil')::boolean OR (v->'blocante'->0->>'cod') IS DISTINCT FROM 'tronson_fisier_lipsa' THEN RAISE EXCEPTION 't_plan FAIL: tronson lipsa = %', v->'blocante'; END IF;
  -- indicativ dublat (si R fata de baza = aceeasi identitate) = blocant
  p := pg_temp.sd_payload(repeat('a2', 32), 'T1', jsonb_build_array(pg_temp.sd_rand(1, 'T1S5', 'DRY1CA00001', NULL, NULL), pg_temp.sd_rand(2, 'T1S5R', 'DRY1CA00002', NULL, NULL)));
  v := public.fn_izo_dosar_plan(pg_temp.sd_id('p1'), pg_temp.sd_id('t1'), p);
  IF (v->>'aplicabil')::boolean OR (v->'blocante'->0->>'cod') IS DISTINCT FROM 'indicativ_dublat' THEN RAISE EXCEPTION 't_plan FAIL: dublura = %', v->'blocante'; END IF;
  -- mai mult de 2 racorduri = foaia altui tronson (copia T1 pusa la T2)
  p := pg_temp.sd_payload(repeat('a3', 32), 'T1', jsonb_build_array(pg_temp.sd_rand(1, 'T2S1', NULL, NULL, NULL), pg_temp.sd_rand(2, 'T2S2', NULL, NULL, NULL), pg_temp.sd_rand(3, 'T2S3', NULL, NULL, NULL)));
  v := public.fn_izo_dosar_plan(pg_temp.sd_id('p1'), pg_temp.sd_id('t1'), p);
  IF (v->>'aplicabil')::boolean OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v->'blocante') b WHERE b->>'cod' = 'foaie_alt_tronson') THEN RAISE EXCEPTION 't_plan FAIL: racorduri = %', v->'blocante'; END IF;
  -- indicativ necitit = blocant pe rand
  p := pg_temp.sd_payload(repeat('a4', 32), 'T1', jsonb_build_array(pg_temp.sd_rand(1, 'T1S??', NULL, NULL, NULL)));
  v := public.fn_izo_dosar_plan(pg_temp.sd_id('p1'), pg_temp.sd_id('t1'), p);
  IF (v->>'aplicabil')::boolean OR (v->'blocante'->0->>'cod') IS DISTINCT FROM 'indicativ_necitit' THEN RAISE EXCEPTION 't_plan FAIL: necitit = %', v->'blocante'; END IF;
  -- tipuri gresite / valori nereprezentabile = 22023 (nu coercitie tacuta)
  PERFORM pg_temp.sd_astept('t_plan', 'indicativ numar', pg_temp.sd_cod(format('SELECT public.fn_izo_dosar_plan(%s, %s, %L::jsonb)', pg_temp.sd_id('p1'), pg_temp.sd_id('t1'),
    pg_temp.sd_payload(repeat('a5', 32), 'T1', '[{"rand": 1, "indicativ": 108}]'::jsonb)::text)), '22023');
  PERFORM pg_temp.sd_astept('t_plan', 'km cu 3 zecimale', pg_temp.sd_cod(format('SELECT public.fn_izo_dosar_plan(%s, %s, %L::jsonb)', pg_temp.sd_id('p1'), pg_temp.sd_id('t1'),
    pg_temp.sd_payload(repeat('a5', 32), 'T1', jsonb_build_array(pg_temp.sd_rand(1, 'T1S1', NULL, NULL, 48.975)))::text)), '22023');
  PERFORM pg_temp.sd_astept('t_plan', 'data in viitor', pg_temp.sd_cod(format('SELECT public.fn_izo_dosar_plan(%s, %s, %L::jsonb)', pg_temp.sd_id('p1'), pg_temp.sd_id('t1'),
    pg_temp.sd_payload(repeat('a5', 32), 'T1', jsonb_build_array(pg_temp.sd_rand(1, 'T1S1', NULL, NULL, NULL) || '{"data_sudura": "2099-01-01"}'))::text)), '22023');
  PERFORM pg_temp.sd_astept('t_plan', 'sha invalid', pg_temp.sd_cod(format('SELECT public.fn_izo_dosar_plan(%s, %s, %L::jsonb)', pg_temp.sd_id('p1'), pg_temp.sd_id('t1'),
    pg_temp.sd_payload('abc', 'T1', jsonb_build_array(pg_temp.sd_rand(1, 'T1S1', NULL, NULL, NULL)))::text)), '22023');
  PERFORM pg_temp.sd_astept('t_plan', 'randuri goale', pg_temp.sd_cod(format('SELECT public.fn_izo_dosar_plan(%s, %s, %L::jsonb)', pg_temp.sd_id('p1'), pg_temp.sd_id('t1'),
    pg_temp.sd_payload(repeat('a5', 32), 'T1', '[]'::jsonb)::text)), '22023');
  PERFORM pg_temp.sd_astept('t_plan', 'rand 0 (in afara CHECK-ului 1..1000000)', pg_temp.sd_cod(format('SELECT public.fn_izo_dosar_plan(%s, %s, %L::jsonb)', pg_temp.sd_id('p1'), pg_temp.sd_id('t1'),
    pg_temp.sd_payload(repeat('a5', 32), 'T1', jsonb_build_array(pg_temp.sd_rand(0, 'T1S1', NULL, NULL, NULL)))::text)), '22023');
  -- amprenta: hex 64, stabila la aceeasi stare + acelasi continut
  IF pg_temp.sd_amp(pg_temp.sd_p1()) !~ '^[0-9a-f]{64}$' OR pg_temp.sd_amp(pg_temp.sd_p1()) IS DISTINCT FROM (public.fn_izo_dosar_plan(pg_temp.sd_id('p1'), pg_temp.sd_id('t1'), pg_temp.sd_p1()))->>'amprenta' THEN
    RAISE EXCEPTION 't_plan FAIL: amprenta planului';
  END IF;
  RAISE NOTICE 'DRY 20270117a t_plan ok';
END $t$;

-- ── t_aplica: importul initial (5 suduri aprobate, dosar), identitatea cererii (aceeasi cheie + aceleasi argumente = duplicat; alt continut / tronson /
--    motiv / amprenta = 23505), confirmarea veche = 40001, aceeasi sursa (fisier + foaie) = 23505, motiv si amprenta obligatorii, blocante = 22023 fara
--    scriere, scrierea directa = refuz ──
DO $t$
DECLARE r jsonb; n int; s text; a1 text; a2 text; v_p bigint := pg_temp.sd_id('p1'); v_t bigint := pg_temp.sd_id('t1'); v_t2 bigint := pg_temp.sd_id('t2');
  f text := 'SELECT public.fn_izo_dosar_aplica(%s, %s, %L, %L::jsonb, %L, %L)';
BEGIN
  PERFORM pg_temp.sd_ca('b');
  a1 := pg_temp.sd_amp(pg_temp.sd_p1());
  PERFORM pg_temp.sd_astept('t_aplica', 'motiv lipsa', pg_temp.sd_cod(format(f, v_p, v_t, 'dry-s1-0', pg_temp.sd_p1()::text, '', a1)), '22023');
  PERFORM pg_temp.sd_astept('t_aplica', 'import_id invalid', pg_temp.sd_cod(format(f, v_p, v_t, 'x', pg_temp.sd_p1()::text, 'motiv', a1)), '22023');
  PERFORM pg_temp.sd_astept('t_aplica', 'amprenta invalida', pg_temp.sd_cod(format(f, v_p, v_t, 'dry-s1-0', pg_temp.sd_p1()::text, 'motiv', 'abc')), '22023');
  PERFORM pg_temp.sd_astept('t_aplica', 'cu blocante (tronson gresit)', pg_temp.sd_cod(format(f, v_p, v_t, 'dry-s1-x', (pg_temp.sd_p1() || '{"tronson_text": "T2"}')::text, 'motiv',
    pg_temp.sd_amp(pg_temp.sd_p1() || '{"tronson_text": "T2"}'))), '22023');
  PERFORM pg_temp.sd_ca('a');
  IF EXISTS (SELECT 1 FROM public.izo_dosar_importuri) OR EXISTS (SELECT 1 FROM public.izo_suduri WHERE sursa IS NOT NULL) THEN RAISE EXCEPTION 't_aplica FAIL: refuzurile au scris'; END IF;
  PERFORM pg_temp.sd_ca('d');
  PERFORM pg_temp.sd_astept('t_aplica', 'editorul executie aplica', pg_temp.sd_cod(format(f, v_p, v_t, 'dry-s1-d', pg_temp.sd_p1()::text, 'motiv', a1)), '42501');
  PERFORM pg_temp.sd_ca('b');
  r := public.fn_izo_dosar_aplica(v_p, v_t, 'dry-s1-1', pg_temp.sd_p1(), 'import initial din dosar', a1);
  IF (r->>'duplicat')::boolean OR r->'numar'->>'adaugate' IS DISTINCT FROM '5' OR r->'numar'->>'nerezolvate' IS DISTINCT FROM '2' THEN RAISE EXCEPTION 't_aplica FAIL: rezultat = %', r; END IF;
  INSERT INTO sd_fix VALUES ('imp1', (r->>'import_id')::bigint);
  -- retry identic = duplicat; orice alt argument pe aceeasi cheie = 23505 (Jakarinos r1 P2)
  r := public.fn_izo_dosar_aplica(v_p, v_t, 'dry-s1-1', pg_temp.sd_p1(), 'import initial din dosar', a1);
  IF (r->>'duplicat')::boolean IS NOT TRUE OR (r->>'import_id')::bigint IS DISTINCT FROM pg_temp.sd_id('imp1') THEN RAISE EXCEPTION 't_aplica FAIL: duplicatul = %', r; END IF;
  PERFORM pg_temp.sd_astept('t_aplica', 'aceeasi cheie, alt continut', pg_temp.sd_cod(format(f, v_p, v_t, 'dry-s1-1', (pg_temp.sd_p1() || '{"foaie": "ALTA"}')::text, 'import initial din dosar', a1)), '23505');
  PERFORM pg_temp.sd_astept('t_aplica', 'aceeasi cheie, alt motiv', pg_temp.sd_cod(format(f, v_p, v_t, 'dry-s1-1', pg_temp.sd_p1()::text, 'alt motiv', a1)), '23505');
  PERFORM pg_temp.sd_astept('t_aplica', 'aceeasi cheie, alt tronson', pg_temp.sd_cod(format(f, v_p, v_t2, 'dry-s1-1', pg_temp.sd_p1()::text, 'import initial din dosar', a1)), '23505');
  a2 := pg_temp.sd_amp(pg_temp.sd_p1());
  IF a2 = a1 THEN RAISE EXCEPTION 't_aplica FAIL: amprenta nu s-a schimbat dupa import'; END IF;
  PERFORM pg_temp.sd_astept('t_aplica', 'aceeasi cheie, alta amprenta', pg_temp.sd_cod(format(f, v_p, v_t, 'dry-s1-1', pg_temp.sd_p1()::text, 'import initial din dosar', a2)), '23505');
  -- confirmarea veche (Jakarinos r1 P1): amprenta dinaintea importului, pe o cheie noua = 40001, nimic scris
  PERFORM pg_temp.sd_astept('t_aplica', 'confirmare veche', pg_temp.sd_cod(format(f, v_p, v_t, 'dry-s1-v', pg_temp.sd_p1()::text, 'confirmare veche', a1)), '40001');
  s := pg_temp.sd_cod(format(f, v_p, v_t, 'dry-s1-2', pg_temp.sd_p1()::text, 'aceeasi sursa', a2));
  IF s NOT LIKE '23505: izo_dosar: sursa_deja_importata:' || pg_temp.sd_id('imp1') THEN RAISE EXCEPTION 't_aplica FAIL: aceeasi sursa = %', s; END IF;
  PERFORM pg_temp.sd_ca('a');
  -- (ca owner: MP-ul fara atribuire izo nu vede tabelele dosar — fn_izo_citire)
  IF (SELECT count(*) FROM public.izo_dosar_importuri) <> 1 OR (SELECT amprenta_plan FROM public.izo_dosar_importuri WHERE id = pg_temp.sd_id('imp1')) IS DISTINCT FROM a1 THEN
    RAISE EXCEPTION 't_aplica FAIL: refuzurile de dupa import au scris sau amprenta nu e pastrata';
  END IF;
  SELECT count(*), string_agg(nr || sufix || ':' || stare || ':' || coalesce(poanson, '-'), ',' ORDER BY nr) INTO n, s
    FROM public.izo_suduri WHERE tronson_id = v_t AND public.fn_izo_sudura_sursa(sursa) = 'dosar';
  IF n <> 5 OR s IS DISTINCT FROM '104:aprobata:PAA;WGP,105:aprobata:GJ/GV,106:aprobata:TK;TZ,107:aprobata:MCN;PGM,108:aprobata:PAA;WGP' THEN
    RAISE EXCEPTION 't_aplica FAIL: sudurile dosar = % (%)', s, n;
  END IF;
  -- un singur km pe sudura: nicio coloana km pe izo_suduri / izo_dosar_suduri (pozitia e executie_tevi.poz_km_m a tevii legate); avertismentul km ramane in rezultatul importului
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('izo_suduri', 'izo_dosar_suduri') AND column_name = 'km_m')
     OR NOT EXISTS (SELECT 1 FROM public.izo_dosar_importuri i, jsonb_array_elements(i.rezultat->'avertismente') a WHERE i.id = pg_temp.sd_id('imp1') AND a->>'cod' = 'km_diferit_pachet' AND (a->>'rand')::int = 16) THEN
    RAISE EXCEPTION 't_aplica FAIL: km stocat sau avertismentul km lipseste din rezultatul importului';
  END IF;
  IF EXISTS (SELECT 1 FROM public.izo_suduri WHERE tronson_id = v_t AND sursa = 'dosar' AND (declaratie_id IS NOT NULL OR data_sudura IS NOT NULL OR tip_sudura <> 'linie' OR dosar_import_id IS DISTINCT FROM pg_temp.sd_id('imp1'))) THEN
    RAISE EXCEPTION 't_aplica FAIL: coloanele unei suduri dosar';
  END IF;
  SELECT string_agg(d.legatura || ':' || coalesce(d.teava_id::text, '-') || ':' || d.refacuta, ',' ORDER BY s.nr) INTO s
    FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.tronson_id = v_t;
  IF s !~ '^fara_serie:-:false,nerezolvata:-:false,teava:[0-9]+:true,teava:[0-9]+:false,teava:[0-9]+:false$' THEN RAISE EXCEPTION 't_aplica FAIL: legaturile = %', s; END IF;
  -- numarul remedierii (D1 v1.3): „R” simplu = 1, restul 0; refacuta e derivatul lui (CHECK)
  SELECT string_agg(d.remediere::text, ',' ORDER BY s.nr) INTO s FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.tronson_id = v_t;
  IF s IS DISTINCT FROM '0,0,1,0,0' THEN RAISE EXCEPTION 't_aplica FAIL: remedierea = %', s; END IF;
  IF (SELECT count(*) FROM public.izo_dosar_istoric WHERE import_id = pg_temp.sd_id('imp1') AND operatie = 'adaugata' AND inainte IS NULL
        AND (dupa->'sudura'->>'id')::bigint = sudura_id AND (dupa->'dosar'->>'sudura_id')::bigint = sudura_id AND dupa->'sudura'->>'sursa' = 'dosar') <> 5 THEN
    RAISE EXCEPTION 't_aplica FAIL: istoricul (dupa = {sudura, dosar})';
  END IF;
  -- scrierile directe (owner inclusiv) = refuz pe toate tabelele
  PERFORM pg_temp.sd_astept('t_aplica', 'INSERT direct izo_suduri', pg_temp.sd_cod(format('INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, sufix, tip_sudura, stare, sursa, dosar_import_id) VALUES (%s, %s, 700, '''', ''linie'', ''aprobata'', ''dosar'', %s)', v_p, v_t, pg_temp.sd_id('imp1'))), '42501');
  PERFORM pg_temp.sd_astept('t_aplica', 'UPDATE direct izo_suduri', pg_temp.sd_cod('UPDATE public.izo_suduri SET poanson = ''x'' WHERE sursa = ''dosar'''), '42501');
  PERFORM pg_temp.sd_astept('t_aplica', 'INSERT direct importuri', pg_temp.sd_cod(format('INSERT INTO public.izo_dosar_importuri (proiect_id, tronson_id, import_id, format, fisier, foaie, fisier_sha256, payload_sha256, motiv, n_randuri, creat_de) VALUES (%s, %s, ''x-1'', ''centralizator_dwg'', ''f'', ''s'', %L, %L, ''motiv'', 1, auth.uid())', v_p, v_t, repeat('b1', 32), repeat('b2', 32))), '42501');
  PERFORM pg_temp.sd_astept('t_aplica', 'UPDATE direct istoric', pg_temp.sd_cod('UPDATE public.izo_dosar_istoric SET motiv = ''x'''), '42501');
  PERFORM pg_temp.sd_astept('t_aplica', 'DELETE direct suduri dosar', pg_temp.sd_cod('DELETE FROM public.izo_dosar_suduri'), '42501');
  RAISE NOTICE 'DRY 20270117a t_aplica ok (import % cu 5 suduri)', pg_temp.sd_id('imp1');
END $t$;

-- ── t_reimport: sursa noua pe acelasi tronson = diff (adaugata / modificata / neschimbate / disparute → anulata), cu istoric si motiv ──
DO $t$
DECLARE p jsonb; v jsonb; r jsonb; s text; v_p bigint := pg_temp.sd_id('p1'); v_t bigint := pg_temp.sd_id('t1');
BEGIN
  PERFORM pg_temp.sd_ca('b');
  p := pg_temp.sd_payload(repeat('c1', 32), 'T1', jsonb_build_array(
    pg_temp.sd_rand(14, 'T1S108', 'DRY1CA00001', 'PAA;WGP', 48.97), pg_temp.sd_rand(15, 'T1S107', 'DRY1CA00002', 'ALT;ECHIPA', 61.36),
    pg_temp.sd_rand(16, 'T1S106R', 'DRY1CA00003', 'TK;TZ', 73.66), pg_temp.sd_rand(17, 'T1S105', 'DRY1CA00099', 'GJ/GV', NULL),
    pg_temp.sd_rand(18, 'T1S102', 'DRY1CA00009', 'PAA;WGP', 98.00)));
  v := public.fn_izo_dosar_plan(v_p, v_t, p);
  -- (T1S105 cu seria DRY1CA00099 rămâne nerezolvată și la reimport: 1; T1S107 / T1S106 au alt km decât la primul import — km-ul nu e stocat, deci NU e „modificata”)
  IF v->'numar' IS DISTINCT FROM '{"total": 5, "adaugate": 1, "blocante": 0, "disparute": 1, "racorduri": 0, "modificate": 1, "nerezolvate": 1, "neschimbate": 3}'::jsonb THEN
    RAISE EXCEPTION 't_reimport FAIL: planul = %', v->'numar';
  END IF;
  SELECT string_agg(x->>'cheie' || ':' || (x->>'operatie') || ':' || coalesce((SELECT string_agg(c, '/') FROM jsonb_array_elements_text(x->'schimbari') c), ''), ',' ORDER BY (x->>'rand')::int) INTO s FROM jsonb_array_elements(v->'randuri') x;
  IF s IS DISTINCT FROM 'T1S108:neschimbata:,T1S107:modificata:poanson,T1S106:neschimbata:,T1S105:neschimbata:,T1S102:adaugata:' OR (v->'disparute'->0->>'cheie') IS DISTINCT FROM 'T1S104' THEN
    RAISE EXCEPTION 't_reimport FAIL: operatiile = % / disparute %', s, v->'disparute';
  END IF;
  r := public.fn_izo_dosar_aplica(v_p, v_t, 'dry-s1-3', p, 'schema revizuita rev.2', v->>'amprenta');
  IF r->'numar' IS DISTINCT FROM '{"total": 5, "adaugate": 1, "disparute": 1, "racorduri": 0, "modificate": 1, "nerezolvate": 1, "neschimbate": 3}'::jsonb THEN RAISE EXCEPTION 't_reimport FAIL: rezultatul = %', r; END IF;
  INSERT INTO sd_fix VALUES ('imp3', (r->>'import_id')::bigint);
  PERFORM pg_temp.sd_ca('a');
  SELECT string_agg(nr || ':' || stare || ':' || coalesce(poanson, '-') || ':' || dosar_import_id, ',' ORDER BY nr) INTO s FROM public.izo_suduri WHERE tronson_id = v_t AND sursa = 'dosar';
  IF s IS DISTINCT FROM format('102:aprobata:PAA;WGP:%s,104:anulata:PAA;WGP:%s,105:aprobata:GJ/GV:%s,106:aprobata:TK;TZ:%s,107:aprobata:ALT;ECHIPA:%s,108:aprobata:PAA;WGP:%s',
       pg_temp.sd_id('imp3'), pg_temp.sd_id('imp3'), pg_temp.sd_id('imp1'), pg_temp.sd_id('imp1'), pg_temp.sd_id('imp3'), pg_temp.sd_id('imp1')) THEN
    RAISE EXCEPTION 't_reimport FAIL: sudurile = %', s;
  END IF;
  SELECT string_agg(operatie || '=' || n, ',' ORDER BY operatie) INTO s FROM (SELECT operatie, count(*) n FROM public.izo_dosar_istoric WHERE import_id = pg_temp.sd_id('imp3') GROUP BY 1) z;
  IF s IS DISTINCT FROM 'adaugata=1,disparuta=1,modificata=1' THEN RAISE EXCEPTION 't_reimport FAIL: istoricul = %', s; END IF;
  IF (SELECT motiv FROM public.izo_dosar_istoric WHERE import_id = pg_temp.sd_id('imp3') AND operatie = 'disparuta') IS DISTINCT FROM 'schema revizuita rev.2' THEN RAISE EXCEPTION 't_reimport FAIL: motivul'; END IF;
  -- imaginile complete {sudura, dosar} inainte / dupa (modificarea poansonului pe T1S107; disparuta T1S104: aprobata → anulata)
  IF (SELECT row(h.inainte->'sudura'->>'poanson', h.dupa->'sudura'->>'poanson', h.inainte->'dosar'->>'poanson', h.dupa->'dosar'->>'poanson', (h.inainte->'sudura'->>'dosar_import_id')::bigint, (h.dupa->'dosar'->>'import_id')::bigint)
        FROM public.izo_dosar_istoric h WHERE h.import_id = pg_temp.sd_id('imp3') AND h.operatie = 'modificata')
     IS DISTINCT FROM row('MCN;PGM'::text, 'ALT;ECHIPA'::text, 'MCN;PGM'::text, 'ALT;ECHIPA'::text, pg_temp.sd_id('imp1'), pg_temp.sd_id('imp3')) THEN
    RAISE EXCEPTION 't_reimport FAIL: imaginile modificarii';
  END IF;
  IF (SELECT row(h.inainte->'sudura'->>'stare', h.dupa->'sudura'->>'stare', h.inainte->'dosar'->>'indicativ_brut') FROM public.izo_dosar_istoric h WHERE h.import_id = pg_temp.sd_id('imp3') AND h.operatie = 'disparuta')
     IS DISTINCT FROM row('aprobata'::text, 'anulata'::text, 'T1S104'::text) THEN
    RAISE EXCEPTION 't_reimport FAIL: imaginile disparutei';
  END IF;
  RAISE NOTICE 'DRY 20270117a t_reimport ok';
END $t$;

-- ── t_cod_pachet: codul sudurii din pachet corectat intre importuri (editorul pachetului, ca postgres) → la sursa urmatoare T1S108 e „modificata”
--    doar prin cod_pachet, proveniența persistata are codul nou, istoricul perechea (Jakarinos r2 P2) ──
RESET ROLE;
UPDATE public.executie_tevi SET sudura_cod = 'T1S208' WHERE serie_unica = 'DRY1CA00001';
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p jsonb; v jsonb; r jsonb; s text; v_p bigint := pg_temp.sd_id('p1'); v_t bigint := pg_temp.sd_id('t1');
BEGIN
  PERFORM pg_temp.sd_ca('b');
  p := pg_temp.sd_payload(repeat('c2', 32), 'T1', jsonb_build_array(
    pg_temp.sd_rand(14, 'T1S108', 'DRY1CA00001', 'PAA;WGP', 48.97), pg_temp.sd_rand(15, 'T1S107', 'DRY1CA00002', 'ALT;ECHIPA', 61.36),
    pg_temp.sd_rand(16, 'T1S106R', 'DRY1CA00003', 'TK;TZ', 73.66), pg_temp.sd_rand(17, 'T1S105', 'DRY1CA00099', 'GJ/GV', NULL),
    pg_temp.sd_rand(18, 'T1S102', 'DRY1CA00009', 'PAA;WGP', 98.00)));
  v := public.fn_izo_dosar_plan(v_p, v_t, p);
  SELECT string_agg(x->>'cheie' || ':' || (x->>'operatie') || ':' || coalesce((SELECT string_agg(c, '/') FROM jsonb_array_elements_text(x->'schimbari') c), '') || ':' || coalesce(x->>'cod_pachet', '-'), ',' ORDER BY (x->>'rand')::int) INTO s
    FROM jsonb_array_elements(v->'randuri') x;
  IF s IS DISTINCT FROM 'T1S108:modificata:cod_pachet:T1S208,T1S107:neschimbata::T1S107,T1S106:neschimbata::T1S999,T1S105:neschimbata::-,T1S102:neschimbata::T1S105' THEN
    RAISE EXCEPTION 't_cod_pachet FAIL: operatiile = %', s;
  END IF;
  r := public.fn_izo_dosar_aplica(v_p, v_t, 'dry-s1-4', p, 'cod pachet corectat', v->>'amprenta');
  IF r->'numar'->>'modificate' IS DISTINCT FROM '1' OR r->'numar'->>'neschimbate' IS DISTINCT FROM '4' THEN RAISE EXCEPTION 't_cod_pachet FAIL: rezultatul = %', r; END IF;
  INSERT INTO sd_fix VALUES ('imp4', (r->>'import_id')::bigint);
  PERFORM pg_temp.sd_ca('a');
  IF (SELECT row(d.cod_pachet, h.inainte->'dosar'->>'cod_pachet', h.dupa->'dosar'->>'cod_pachet') FROM public.izo_dosar_istoric h JOIN public.izo_dosar_suduri d ON d.sudura_id = h.sudura_id
        WHERE h.import_id = pg_temp.sd_id('imp4') AND h.operatie = 'modificata') IS DISTINCT FROM row('T1S208'::text, 'T1S108'::text, 'T1S208'::text) THEN
    RAISE EXCEPTION 't_cod_pachet FAIL: proveniența / istoricul codului din pachet';
  END IF;
  RAISE NOTICE 'DRY 20270117a t_cod_pachet ok';
END $t$;

-- ── t_citire: cine vede sudurile dosar / importurile (owner, atribuirea izo pe P1: da; MP fara atribuire, MP P2, fara modul: nu — ca izo_suduri) ──
DO $t$
DECLARE c text; ns int; ni int; nd int; nh int;
BEGIN
  FOREACH c IN ARRAY ARRAY['a', 'd', 'b', 'c', 'g'] LOOP
    PERFORM pg_temp.sd_ca(c);
    SELECT count(*) INTO ns FROM public.izo_suduri WHERE tronson_id = pg_temp.sd_id('t1');
    SELECT count(*) INTO ni FROM public.izo_dosar_importuri WHERE proiect_id = pg_temp.sd_id('p1');
    SELECT count(*) INTO nd FROM public.izo_dosar_suduri d JOIN public.izo_dosar_importuri i ON i.id = d.import_id WHERE i.proiect_id = pg_temp.sd_id('p1');
    SELECT count(*) INTO nh FROM public.izo_dosar_istoric h JOIN public.izo_dosar_importuri i ON i.id = h.import_id WHERE i.proiect_id = pg_temp.sd_id('p1');
    IF (c IN ('a', 'd') AND (ns, ni, nd, nh) <> (6, 3, 6, 9)) OR (c IN ('b', 'c', 'g') AND (ns, ni, nd, nh) <> (0, 0, 0, 0)) THEN
      RAISE EXCEPTION 't_citire FAIL: contul % vede % suduri / % importuri / % proveniente / % istoric', c, ns, ni, nd, nh;
    END IF;
  END LOOP;
  RAISE NOTICE 'DRY 20270117a t_citire ok';
END $t$;

-- ── t_teren: fluxul de teren E4b merge neschimbat (fn_izo_sudura_ins ca izo_teren_editor), iar sudurile dosar nu-i sunt accesibile ──
RESET ROLE;
SET LOCAL ROLE izo_teren_editor;
DO $t$
DECLARE v_id bigint; s text;
BEGIN
  IF current_user <> 'izo_teren_editor' THEN RAISE EXCEPTION 't_teren: rolul'; END IF;
  v_id := public.fn_izo_sudura_ins(pg_temp.sd_id('decl'), 500, '', 'linie', 'Gazpet', 'XX', DATE '2026-11-02');
  INSERT INTO sd_fix VALUES ('s500', v_id);
  s := pg_temp.sd_cod(format('SELECT public.fn_izo_sudura_stare(%s, ''anulata'', NULL)', (SELECT id FROM public.izo_suduri WHERE nr = 108 AND tronson_id = pg_temp.sd_id('t1'))));
  IF s NOT LIKE '42501:%' THEN RAISE EXCEPTION 't_teren FAIL: RPC-ul de teren a atins o sudura dosar (%)', s; END IF;
  PERFORM public.fn_izo_sudura_stare(v_id, 'anulata', NULL);
  RAISE NOTICE 'DRY 20270117a t_teren ok (sudura de teren % scrisa si anulata prin fluxul E4b)', v_id;
END $t$;
RESET ROLE;
DO $t$
BEGIN
  IF (SELECT row(sursa, dosar_import_id, stare) FROM public.izo_suduri WHERE id = pg_temp.sd_id('s500')) IS DISTINCT FROM row(NULL::text, NULL::bigint, 'anulata'::text) THEN
    RAISE EXCEPTION 't_teren FAIL: sudura de teren are coloane dosar';
  END IF;
  -- conflictul cu terenul: o sudura de teren ACTIVA cu aceeasi identitate blocheaza importul (aici 500 e anulata, deci nu blocheaza; 108 dosar nu e teren)
  RAISE NOTICE 'DRY 20270117a t_teren_coloane ok';
END $t$;

-- ── t_remediere: remedierea numerotata (spec v1.3 D1; coerent cu S2 #1237 si 20270120a #1239). Comportamentul depinde de normalizatorul instalat:
--    v1 (20270114a, fara cheia 'remediere'): „R<cifra>” la final = blocant 'remediere_numerotata' pe rand (nu identitate fantoma), „R” = remediere 1;
--    v2 (20270120a): R2..R9 = remedieri ale aceleiasi suduri (cheia fara sufix, refacuta, remediere = cifra), R0 / R1 = indicativ necitit (remediere_ambigua),
--    T1S301 + T1S301R2 = aceeasi identitate (dublat); numarul se scrie in izo_dosar_suduri.remediere si intra in diff ('remediere'). CHECK-ul refuza
--    remediere fara refacuta (si ca postgres direct). ──
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p jsonb; v jsonb; r jsonb; s text; v2 boolean; v_p bigint := pg_temp.sd_id('p1'); v_t bigint := pg_temp.sd_id('t1');
BEGIN
  PERFORM pg_temp.sd_ca('b');
  v2 := (public.fn_sud_cod_normalizeaza('T1S1', 1) ? 'remediere');
  p := pg_temp.sd_payload(repeat('d1', 32), 'T1', jsonb_build_array(
    pg_temp.sd_rand(1, 'T1S300R2', NULL, NULL, NULL), pg_temp.sd_rand(2, 'T1S301', NULL, NULL, NULL), pg_temp.sd_rand(3, 'T1S301/R2', NULL, NULL, NULL),
    pg_temp.sd_rand(4, 'T1S302R1', NULL, NULL, NULL), pg_temp.sd_rand(5, 'T1S303R', NULL, NULL, NULL), pg_temp.sd_rand(6, 'T1S304AR3', NULL, NULL, NULL)));
  v := public.fn_izo_dosar_plan(v_p, v_t, p);
  SELECT string_agg(b->>'cod' || '@' || coalesce(b->>'rand', '-'), ',' ORDER BY (b->>'rand')::int) INTO s FROM jsonb_array_elements(v->'blocante') b;
  IF (v->>'aplicabil')::boolean THEN RAISE EXCEPTION 't_remediere FAIL: planul e aplicabil (%)', v->'blocante'; END IF;
  IF NOT v2 AND s IS DISTINCT FROM 'remediere_numerotata@1,remediere_numerotata@3,remediere_numerotata@4,remediere_numerotata@6' THEN RAISE EXCEPTION 't_remediere FAIL (v1): blocantele = %', s; END IF;
  IF v2 AND s IS DISTINCT FROM 'indicativ_dublat@3,indicativ_necitit@4' THEN RAISE EXCEPTION 't_remediere FAIL (v2): blocantele = %', s; END IF;
  IF v2 AND (SELECT b->>'detaliu' FROM jsonb_array_elements(v->'blocante') b WHERE b->>'cod' = 'indicativ_necitit') NOT LIKE '%remediere_ambigua%' THEN RAISE EXCEPTION 't_remediere FAIL (v2): R1 fara motivul remediere_ambigua'; END IF;
  SELECT string_agg(x->>'cheie' || ':' || (x->>'refacuta') || ':' || (x->>'remediere'), ',' ORDER BY (x->>'rand')::int) INTO s FROM jsonb_array_elements(v->'randuri') x;
  IF NOT v2 AND s IS DISTINCT FROM 'T1S301:false:0,T1S303:true:1' THEN RAISE EXCEPTION 't_remediere FAIL (v1): randurile = %', s; END IF;
  IF v2 AND s IS DISTINCT FROM 'T1S300:true:2,T1S301:false:0,T1S303:true:1,T1S304A:true:3' THEN RAISE EXCEPTION 't_remediere FAIL (v2): randurile = %', s; END IF;
  IF v2 THEN
    -- aplicarea unei remedieri numerotate, apoi a treia remediere a aceleiasi suduri = „modificata” doar prin 'remediere'; originala fara R = refacuta + remediere
    p := pg_temp.sd_payload(repeat('d2', 32), 'T1', jsonb_build_array(pg_temp.sd_rand(1, 'T1S300R2', NULL, NULL, NULL), pg_temp.sd_rand(2, 'T1S303R', NULL, NULL, NULL)));
    r := public.fn_izo_dosar_aplica(v_p, v_t, 'dry-s1-r2', p, 'remediere numerotata', pg_temp.sd_amp(p));
    IF r->'numar'->>'adaugate' IS DISTINCT FROM '2' THEN RAISE EXCEPTION 't_remediere FAIL (v2): aplicarea = %', r; END IF;
    PERFORM pg_temp.sd_ca('a');
    SELECT string_agg(s2.nr || s2.sufix || ':' || d.refacuta || ':' || d.remediere || ':' || d.indicativ_brut, ',' ORDER BY s2.nr) INTO s
      FROM public.izo_dosar_suduri d JOIN public.izo_suduri s2 ON s2.id = d.sudura_id WHERE s2.tronson_id = v_t AND s2.nr IN (300, 303);
    IF s IS DISTINCT FROM '300:true:2:T1S300R2,303:true:1:T1S303R' THEN RAISE EXCEPTION 't_remediere FAIL (v2): proveniența = %', s; END IF;
    PERFORM pg_temp.sd_ca('b');
    p := pg_temp.sd_payload(repeat('d3', 32), 'T1', jsonb_build_array(pg_temp.sd_rand(1, 'T1S300R3', NULL, NULL, NULL), pg_temp.sd_rand(2, 'T1S303', NULL, NULL, NULL)));
    v := public.fn_izo_dosar_plan(v_p, v_t, p);
    SELECT string_agg(x->>'cheie' || ':' || (x->>'operatie') || ':' || coalesce((SELECT string_agg(c, '/' ORDER BY c) FROM jsonb_array_elements_text(x->'schimbari') c), ''), ',' ORDER BY (x->>'rand')::int) INTO s FROM jsonb_array_elements(v->'randuri') x;
    IF s IS DISTINCT FROM 'T1S300:modificata:remediere,T1S303:modificata:refacuta/remediere' THEN RAISE EXCEPTION 't_remediere FAIL (v2): diff-ul remedierii = %', s; END IF;
  END IF;
  RAISE NOTICE 'DRY 20270117a t_remediere ok (normalizator %)', CASE WHEN v2 THEN 'v2: R2..R9 = remedieri numerotate' ELSE 'v1: R2..R9 blocate pana la 20270120a' END;
END $t$;
RESET ROLE;
DO $t$
DECLARE v_t bigint := pg_temp.sd_id('t1'); v_s bigint := (SELECT id FROM public.izo_suduri WHERE nr = 108 AND tronson_id = pg_temp.sd_id('t1'));
BEGIN
  -- CHECK-ul izo_dosar_suduri_remediere_ck, si pentru o scriere administrativa directa (postgres): remediere fara refacuta / peste 9 / refacuta fara remediere = 23514
  PERFORM pg_temp.sd_astept('t_remediere_check', 'remediere 2 pe o sudura nerefacuta', pg_temp.sd_cod(format('UPDATE public.izo_dosar_suduri SET remediere = 2 WHERE sudura_id = %s', v_s)), '23514');
  -- limita negativa (Jakarinos r7 P2): o grupare gresita „(a AND b AND refacuta) = (remediere > 0)” ar accepta -1 pe o sudura nerefacuta
  PERFORM pg_temp.sd_astept('t_remediere_check', 'remediere -1 pe o sudura nerefacuta', pg_temp.sd_cod(format('UPDATE public.izo_dosar_suduri SET remediere = -1 WHERE sudura_id = %s', v_s)), '23514');
  IF (SELECT regexp_replace(pg_get_constraintdef(k.oid), '[[:space:]]', '', 'g') FROM pg_constraint k WHERE k.conrelid = 'public.izo_dosar_suduri'::regclass AND k.conname = 'izo_dosar_suduri_remediere_ck')
     IS DISTINCT FROM 'CHECK(((remediere>=0)AND(remediere<=9)AND(refacuta=(remediere>0))))' THEN
    RAISE EXCEPTION 't_remediere_check FAIL: definitia CHECK-ului (cu paranteze) = %', (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.izo_dosar_suduri'::regclass AND k.conname = 'izo_dosar_suduri_remediere_ck');
  END IF;
  PERFORM pg_temp.sd_astept('t_remediere_check', 'remediere 10', pg_temp.sd_cod(format('UPDATE public.izo_dosar_suduri SET refacuta = true, remediere = 10 WHERE sudura_id = %s', v_s)), '23514');
  PERFORM pg_temp.sd_astept('t_remediere_check', 'refacuta fara remediere', pg_temp.sd_cod(format('UPDATE public.izo_dosar_suduri SET refacuta = true WHERE sudura_id = %s', v_s)), '23514');
  PERFORM pg_temp.sd_astept('t_remediere_check', 'refacuta + remediere 1 (forma legitima)', pg_temp.sd_cod(format('UPDATE public.izo_dosar_suduri SET refacuta = true, remediere = 1 WHERE sudura_id = %s', v_s)), 'ok');
  UPDATE public.izo_dosar_suduri SET refacuta = false, remediere = 0 WHERE sudura_id = v_s;
  RAISE NOTICE 'DRY 20270117a t_remediere_check ok';
END $t$;

-- ── t_anon: fara EXECUTE / SELECT ──
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
DO $t$
BEGIN
  IF auth.uid() IS NOT NULL OR current_user <> 'anon' THEN RAISE EXCEPTION 't_anon: identitate gresita'; END IF;
  PERFORM pg_temp.sd_astept('t_anon', 'SELECT', pg_temp.sd_cod('SELECT count(*) FROM public.izo_dosar_importuri'), '42501');
  PERFORM pg_temp.sd_astept('t_anon', 'EXECUTE plan', pg_temp.sd_cod(format('SELECT public.fn_izo_dosar_plan(%s, %s, %L::jsonb)', pg_temp.sd_id('p1'), pg_temp.sd_id('t1'), pg_temp.sd_p1()::text)), '42501');
  RAISE NOTICE 'DRY 20270117a t_anon ok';
END $t$;
RESET ROLE;
DO $t$ BEGIN RAISE NOTICE 'DRY 20270117a TOTUL OK'; END $t$;
ROLLBACK;
