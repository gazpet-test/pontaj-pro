-- DRY 20270124a_izometrie_cod_sudura_v3: se ruleaza DUPA aplicarea migrarii (pe 20270114a + 20270115b + 20270116a + 20270120a [+ 20270121a]), intr-o singura
-- tranzactie cu ROLLBACK la final (nimic ramane), pe clona PG17 (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_izometrie_cod_sudura_v3_local.mjs).
-- Fiecare bloc scrie NOTICE 'DRY 20270124a <bloc> ok …'; orice abatere = exceptie. Valorile asteptate vin din decizia proprietarului (01.12.2026: SA / SW / SR = serii
-- separate pe tronson, BIS / NOU = sudura noua care o inlocuieste pe cea taiata) si din forma cheii aleasa (varianta D: seria in sufix ca „#S?”), scrise de mana
-- aici, nu din codul testat (L25). Identitatea: ambele surse JWT + SET LOCAL ROLE authenticated, verificate la fiecare schimbare (auth.uid, current_user, rol fara
-- BYPASSRLS). Conturi SINTETICE (uuid-uri f3000000-…): a = owner, b = managerul proiectului P1 (fisa 9231), d = 'executie' editor. Proiectul P1 cu tronsonul 'TR12'.
-- FIXTURI: pe clona, daca employees / profiles / executie_tronsoane cer alte coloane NOT NULL, se completeaza DOAR blocul FIXTURI.
-- Constrangerile productiei cunoscute (22.11.2026): employees.department NOT NULL, profiles.role explicit, o fisa = un cont, user_module_access.module → app_modules(key).
BEGIN;
SET LOCAL search_path = public, pg_temp;
CREATE TEMP TABLE nv_fix (k text PRIMARY KEY, id bigint) ON COMMIT DROP;
GRANT SELECT, INSERT ON nv_fix TO authenticated;

-- ── t_migrare: precondiția (normalizatorul v3 aplicat: seria în sufix, cheia canonică citită înapoi) ──
DO $t$
BEGIN
  IF to_regclass('public.sud_buletin_randuri') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.sud_buletin_randuri'::regclass AND a.attname = 'remediere' AND NOT a.attisdropped)
     OR (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\_sud\_%')
        <> 26 + (CASE WHEN to_regprocedure('public.fn_sud_drept_buletine(bigint)') IS NOT NULL THEN 1 ELSE 0 END)
     OR public.fn_sud_cod_normalizeaza('T1SA1', 1)->>'cheie' IS DISTINCT FROM 'T1S1#SA' THEN
    RAISE EXCEPTION 't_migrare FAIL: migrarea 20270124a nu e aplicata';
  END IF;
  RAISE NOTICE 'DRY 20270124a t_migrare ok';
END $t$;

-- ── FIXTURI (identitati sintetice; id-urile proiectului / tronsonului vin din RETURNING) ──
DO $fix$
DECLARE v bigint; v_t bigint;
BEGIN
  INSERT INTO public.employees (id, name, department) VALUES (9231, 'DRY V3 MP UNU', 'Executie');
  IF to_regclass('auth.users') IS NOT NULL THEN
    INSERT INTO auth.users (id) SELECT x::uuid FROM unnest(ARRAY['f3000000-0000-4000-8000-0000000000a1', 'f3000000-0000-4000-8000-0000000000b1',
      'f3000000-0000-4000-8000-0000000000d1']) x
    ON CONFLICT (id) DO NOTHING;
  END IF;
  INSERT INTO public.profiles (id, is_owner, employee_id, role) VALUES
    ('f3000000-0000-4000-8000-0000000000a1', true, NULL, 'teren'), ('f3000000-0000-4000-8000-0000000000b1', false, 9231, 'teren'),
    ('f3000000-0000-4000-8000-0000000000d1', false, NULL, 'teren')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('executie', NULL, 'Executie', true, true)
    ON CONFLICT (key) DO NOTHING;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('f3000000-0000-4000-8000-0000000000d1', 'executie', 'editor');
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-V3-P1', 'Dry cod v3 P1', 9231) RETURNING id INTO v;
  INSERT INTO nv_fix VALUES ('p1', v);
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v, 'TR12') RETURNING id INTO v_t;
  INSERT INTO nv_fix VALUES ('t1', v_t);
  RAISE NOTICE 'DRY 20270124a fixturi ok: P1 %', (SELECT id FROM nv_fix WHERE k = 'p1');
END $fix$;
CREATE FUNCTION pg_temp.nv_id(p text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT id FROM nv_fix WHERE k = p $f$;
CREATE FUNCTION pg_temp.nv_u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('f3000000-0000-4000-8000-0000000000' || CASE p WHEN 'a' THEN 'a1' WHEN 'b' THEN 'b1' WHEN 'd' THEN 'd1' END)::uuid
$f$;
CREATE FUNCTION pg_temp.nv_ca(p text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE v uuid := pg_temp.nv_u(p);
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  IF auth.uid() IS DISTINCT FROM v OR current_user <> 'authenticated' OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'identitate gresita: uid % user %', auth.uid(), current_user;
  END IF;
END $f$;
-- rezultatul unei instructiuni intr-o sub-tranzactie: 'ok' sau SQLSTATE: mesaj (instructiunea e text scris in acest fisier, nu date externe)
CREATE FUNCTION pg_temp.nv_cod(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || ': ' || SQLERRM;
END $f$;
CREATE FUNCTION pg_temp.nv_astept(p_bloc text, p_ce text, p_rez text, p_cod text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_rez IS NULL OR (p_cod = 'ok' AND p_rez <> 'ok') OR (p_cod <> 'ok' AND left(p_rez, length(p_cod) + 1) <> p_cod || ':') THEN
    RAISE EXCEPTION '% FAIL: % = % (astepta %)', p_bloc, p_ce, coalesce(p_rez, 'NULL'), p_cod;
  END IF;
END $f$;

SET LOCAL ROLE authenticated;

-- ── t_normalizeaza: seriile (cheia T<t>S<nr>#S?), BIS / NOU (inlocuieste), remedierile pe serii, motivele explicite; v1 / v2 neschimbate ──
DO $t$
DECLARE r record; n jsonb; v_got text;
BEGIN
  PERFORM pg_temp.nv_ca('d');
  FOR r IN SELECT * FROM (VALUES
      ('T10SA1', 10, 'ok|T10S1#SA|#SA|SA|-|0'), ('T10 SA 6', 10, 'ok|T10S6#SA|#SA|SA|-|0'), ('GAZPET TR10 SA1', 10, 'ok|T10S1#SA|#SA|SA|-|0'),
      ('TR10 SW33', 10, 'ok|T10S33#SW|#SW|SW|-|0'), ('T7SSR20', 7, 'ok|T7S20#SR|#SR|SR|-|0'), ('T7SR20', 7, 'ok|T7S20#SR|#SR|SR|-|0'),
      ('SA1', 10, 'ok|T10S1#SA|#SA|SA|-|0'), ('SSR21', 7, 'ok|T7S21#SR|#SR|SR|-|0'), ('T10S1#SA', 10, 'ok|T10S1#SA|#SA|SA|-|0'),
      ('T10SA1A', 10, 'ok|T10S1#SAA|#SAA|SA|-|0'), ('T10SA1R', 10, 'ok|T10S1#SA|#SA|SA|-|1'), ('T10SA1R2', 10, 'ok|T10S1#SA|#SA|SA|-|2'),
      ('T10SA1AR3', 10, 'ok|T10S1#SAA|#SAA|SA|-|3'), ('T7SSR20R', 7, 'ok|T7S20#SR|#SR|SR|-|1'),
      ('T3S191BIS', 3, 'ok|T3S191BIS|BIS|S|T3S191|0'), ('GAZPET TR9 S210NOU', 9, 'ok|T9S210NOU|NOU|S|T9S210|0'), ('S191BISR2', 3, 'ok|T3S191BIS|BIS|S|T3S191|2'),
      ('T10SA1BIS', 10, 'ok|T10S1#SABIS|#SABIS|SA|T10S1#SA|0'),
      ('T10S1', 10, 'ok|T10S1||S|-|0'), ('T12S5/AR2', 12, 'ok|T12S5/A|/A|S|-|2'), ('T12S5SA', 12, 'ok|T12S5SA|SA|S|-|0'), ('GAZPET TR9 S438R2', 9, 'ok|T9S438||S|-|2'),
      ('TD10SW5', 10, 'nepotrivit|prefix_td_neclar'), ('T10SA1#SA', 10, 'nepotrivit|serie_ambigua'), ('T10S1 #SA', 10, 'nepotrivit|serie_ambigua'),
      ('T10SA1R1', 10, 'nepotrivit|remediere_ambigua'), ('S191BISR1', 3, 'nepotrivit|remediere_ambigua'), ('T10 S A1', 10, 'nepotrivit|format'),
      ('T3S191/BIS', 3, 'nepotrivit|format'), ('T10SX1', 10, 'nepotrivit|format'), ('SA1', NULL, 'nepotrivit|fara_tronson'),
      ('T11SA1', 10, 'nepotrivit|alt_tronson'), ('T12S88?1', 12, 'nepotrivit|format'),
      -- r3: sufixul ramas terminat in R dupa scoaterea remedierii (cheie instabila) = remediere_ambigua, pe serii si pe seria S
      ('T10SA1RR', 10, 'nepotrivit|remediere_ambigua'), ('T10SA1RR2', 10, 'nepotrivit|remediere_ambigua'), ('T10S1RR', 10, 'nepotrivit|remediere_ambigua'),
      ('T10S1/RR', 10, 'nepotrivit|remediere_ambigua'), ('SA1RR', 10, 'nepotrivit|remediere_ambigua'), ('T10S1#SAR', 10, 'ok|T10S1#SA|#SA|SA|-|1')) x(raw, t, ast) LOOP
    n := public.fn_sud_cod_normalizeaza(r.raw, r.t);
    v_got := CASE WHEN n->>'stare' = 'ok' THEN concat_ws('|', 'ok', n->>'cheie', n->>'sufix', n->>'serie', coalesce(n->>'inlocuieste', '-'), n->>'remediere')
                  ELSE concat_ws('|', n->>'stare', n->>'motiv') END;
    IF v_got IS DISTINCT FROM r.ast THEN RAISE EXCEPTION 't_normalizeaza FAIL: % / % = % (astepta %)', r.raw, r.t, v_got, r.ast; END IF;
  END LOOP;
  -- SA1 ≠ S1; alt_tronson poarta seria in sufix; cheia canonica se citeste inapoi identic
  IF public.fn_sud_cod_normalizeaza('T10SA1', 10)->>'cheie' = public.fn_sud_cod_normalizeaza('T10S1', 10)->>'cheie'
     OR public.fn_sud_cod_normalizeaza('T11SA1', 10)->>'sufix' IS DISTINCT FROM '#SA'
     OR public.fn_sud_cod_normalizeaza(public.fn_sud_cod_normalizeaza('T7SSR20R2', 7)->>'cheie', 7)->>'cheie' IS DISTINCT FROM 'T7S20#SR' THEN
    RAISE EXCEPTION 't_normalizeaza FAIL: seria se amesteca sau cheia nu se citeste inapoi';
  END IF;
  -- idempotenta (r3): pentru TOATE codurile acceptate din lista de mai sus, cheia canonica recitita da aceeasi cheie, fara remediere
  SELECT string_agg(x.raw, ', ') INTO v_got
    FROM (VALUES ('T10SA1'), ('T10 SA 6'), ('T7SSR20R'), ('T10SA1AR3'), ('S191BISR2'), ('T10SA1BIS'), ('T12S5/AR2'), ('T12S5SA'), ('GAZPET TR9 S438R2'),
                 ('T10S1#SAR'), ('T10S1AR'), ('T10S1/R')) x(raw)
    CROSS JOIN LATERAL (SELECT public.fn_sud_cod_normalizeaza(x.raw, coalesce(public.fn_sud_tronson_nr(x.raw), CASE WHEN x.raw LIKE 'S191%' THEN 3 END)) AS n) a
    CROSS JOIN LATERAL (SELECT public.fn_sud_cod_normalizeaza(a.n->>'cheie', (a.n->>'tronson')::integer) AS n) b
   WHERE a.n->>'stare' IS DISTINCT FROM 'ok' OR b.n->>'cheie' IS DISTINCT FROM a.n->>'cheie' OR b.n->>'remediere' IS DISTINCT FROM '0';
  IF v_got IS NOT NULL THEN RAISE EXCEPTION 't_normalizeaza FAIL: cheia canonica nu se reciteste identic: %', v_got; END IF;
  RAISE NOTICE 'DRY 20270124a t_normalizeaza ok (33 cazuri)';
END $t$;

-- ── t_confirma: confirmarea scrie cheile v3 din normalizator; S1 si SA1 sunt randuri ale unor suduri DIFERITE ──
DO $t$
DECLARE v_id bigint; v_p bigint := pg_temp.nv_id('p1'); v_t bigint := pg_temp.nv_id('t1'); n int; s text;
  randuri text := '[{"cod_raw": "GAZPET TR12 S1", "rezultat": "respins", "data_inspectie": "2026-10-01"},
                   {"cod_raw": "GAZPET TR12 SA1", "rezultat": "acceptat", "data_inspectie": "2026-10-01"},
                   {"cod_raw": "T12SSR20R2", "rezultat": "acceptat"},
                   {"cod_raw": "T12S191BIS", "rezultat": "admis"},
                   {"cod_raw": "TD12SW5", "rezultat": "acceptat"},
                   {"cod_raw": "GAZPET TR13 SA5", "rezultat": "respins"}]';
BEGIN
  PERFORM pg_temp.nv_ca('b');
  INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ('izo-ndt', v_p || '/' || v_t || '/v3.pdf', auth.uid(), auth.uid()::text);
  v_id := public.fn_sud_buletin_incarca(v_t, 'PA-UT', 'V-1', DATE '2026-10-06', 'LAB DRY', v_p || '/' || v_t || '/v3.pdf', 'v3.pdf', repeat('f3', 32), NULL, NULL);
  INSERT INTO nv_fix VALUES ('b1', v_id);
  n := public.fn_sud_buletin_confirma(v_id, 1, randuri::jsonb);
  PERFORM pg_temp.nv_ca('a');
  SELECT string_agg(concat_ws(':', stare_cod, coalesce(motiv_cod, '-'), coalesce(cheie, '-'), coalesce(nr::text, '-'), sufix, remediere, rezultat), ',' ORDER BY ordine) INTO s
    FROM public.sud_buletin_randuri WHERE buletin_id = v_id;
  IF n <> 6 OR s IS DISTINCT FROM 'ok:-:T12S1:1::0:respins,ok:-:T12S1#SA:1:#SA:0:acceptat,ok:-:T12S20#SR:20:#SR:2:acceptat,ok:-:T12S191BIS:191:BIS:0:acceptat,'
                                   'nepotrivit:prefix_td_neclar:-:-::0:acceptat,nepotrivit:alt_tronson:-:-:#SA:0:respins' THEN
    RAISE EXCEPTION 't_confirma FAIL: randurile = % (%)', s, n;
  END IF;
  -- aceeasi cheie refacuta din (tronson_nr, nr, sufix), cum o fac ecranul / exportul / importul din dosar
  IF EXISTS (SELECT 1 FROM public.sud_buletin_randuri WHERE buletin_id = v_id AND stare_cod = 'ok' AND cheie IS DISTINCT FROM 'T' || tronson_nr || 'S' || nr || sufix) THEN
    RAISE EXCEPTION 't_confirma FAIL: cheia nu e cea refacuta din tronson + nr + sufix';
  END IF;
  RAISE NOTICE 'DRY 20270124a t_confirma ok (6 randuri: S1 / SA1 distincte, SSR20R2, S191BIS, TD, alt tronson cu serie)';
END $t$;

-- ── t_eliminare: marcajul pe SA1 nu e marcajul pe S1; sudura taiata se marcheaza cu inlocuitoarea BIS; codul remediat e refuzat ──
DO $t$
DECLARE v_t bigint := pg_temp.nv_id('t1'); v_e1 bigint; v_e2 bigint;
BEGIN
  PERFORM pg_temp.nv_ca('b');
  PERFORM pg_temp.nv_astept('t_eliminare', 'cod remediat SA1R', pg_temp.nv_cod(format('SELECT public.fn_sud_sudura_elimina(%s, ''T12SA1R'', ''refacerea'', NULL)', v_t)), '22023');
  PERFORM pg_temp.nv_astept('t_eliminare', 'cod TD', pg_temp.nv_cod(format('SELECT public.fn_sud_sudura_elimina(%s, ''TD12SW5'', ''neclar'', NULL)', v_t)), '22023');
  v_e1 := public.fn_sud_sudura_elimina(v_t, 'T12SA1', 'cupon', NULL);
  v_e2 := public.fn_sud_sudura_elimina(v_t, 'T12S191', 'taiata pentru proba', ARRAY['T12S191BIS']);
  -- S1 se poate marca separat (cheia ei e alta decat a lui SA1)
  PERFORM pg_temp.nv_astept('t_eliminare', 'S1 separat de SA1', pg_temp.nv_cod(format('SELECT public.fn_sud_sudura_elimina(%s, ''T12S1'', ''cupon S1'', NULL)', v_t)), 'ok');
  PERFORM pg_temp.nv_astept('t_eliminare', 'SA1 de doua ori', pg_temp.nv_cod(format('SELECT public.fn_sud_sudura_elimina(%s, ''T12 SA 1'', ''iar'', NULL)', v_t)), '23505');
  PERFORM pg_temp.nv_ca('a');
  IF (SELECT cheie FROM public.sud_suduri_eliminate WHERE id = v_e1) IS DISTINCT FROM 'T12S1#SA'
     OR (SELECT row(cheie, inlocuita_de) FROM public.sud_suduri_eliminate WHERE id = v_e2) IS DISTINCT FROM row('T12S191'::text, ARRAY['T12S191BIS']::text[]) THEN
    RAISE EXCEPTION 't_eliminare FAIL: cheile marcajelor';
  END IF;
  RAISE NOTICE 'DRY 20270124a t_eliminare ok';
END $t$;

-- ── t_coordonate: cheia cu serie trece CHECK-ul sud_coordonate (^T[0-9]+S[0-9]+) si nu se loveste de cheia S1 (ca postgres: tabelul e doar SELECT pentru clienti) ──
RESET ROLE;
DO $t$
DECLARE v_p bigint := pg_temp.nv_id('p1'); v_t bigint := pg_temp.nv_id('t1');
BEGIN
  IF (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.sud_coordonate'::regclass AND c.contype = 'c' AND pg_get_constraintdef(c.oid) LIKE '%cheie%')
       IS DISTINCT FROM 'CHECK ((cheie ~ ''^T[0-9]+S[0-9]+''::text))'
     OR NOT (public.fn_sud_cod_normalizeaza('T12SA1', 12)->>'cheie' ~ '^T[0-9]+S[0-9]+')
     OR NOT (public.fn_sud_cod_normalizeaza('T12S191BIS', 12)->>'cheie' ~ '^T[0-9]+S[0-9]+') THEN
    RAISE EXCEPTION 't_coordonate FAIL: CHECK-ul cheii sau cheile v3';
  END IF;
  RAISE NOTICE 'DRY 20270124a t_coordonate ok (proiect %, tronson %)', v_p, v_t;
END $t$;

-- ── t_anon: fara EXECUTE pe normalizator / SELECT pe randuri ──
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
DO $t$
BEGIN
  IF auth.uid() IS NOT NULL OR current_user <> 'anon' THEN RAISE EXCEPTION 't_anon: identitate gresita'; END IF;
  PERFORM pg_temp.nv_astept('t_anon', 'SELECT', pg_temp.nv_cod('SELECT count(*) FROM public.sud_buletin_randuri'), '42501');
  PERFORM pg_temp.nv_astept('t_anon', 'EXECUTE', pg_temp.nv_cod('SELECT public.fn_sud_cod_normalizeaza(''T1SA1'', 1)'), '42501');
  RAISE NOTICE 'DRY 20270124a t_anon ok';
END $t$;
RESET ROLE;
DO $t$ BEGIN RAISE NOTICE 'DRY 20270124a TOTUL OK'; END $t$;
ROLLBACK;
