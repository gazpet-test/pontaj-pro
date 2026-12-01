-- DRY 20270125a_izometrie_cod_sudura_v31: se ruleaza DUPA aplicarea migrarii (pe 20270114a + 20270115b + 20270116a + 20270120a + 20270121a [+ 20270122a] + 20270124a),
-- intr-o singura tranzactie cu ROLLBACK la final (nimic ramane), pe clona PG17 (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite
-- (scripts/pglite/test_izometrie_cod_sudura_v31_local.mjs). Fiecare bloc scrie NOTICE 'DRY 20270125a <bloc> ok …'; orice abatere = exceptie.
-- Valorile asteptate vin din raspunsul CTC si decizia proprietarului (01.12.2026: „TD” = traversare de drum; pe T10, „TR10 TD14 SW1…SW10” sunt ALTE suduri
-- decat „TR10 SW1…SW10” de pe traseu) si din forma cheii aleasa (traversarea in sufix dupa serie, „@TD<n>”), scrise de mana aici, nu din codul testat (L25).
-- Identitatea: ambele surse JWT + SET LOCAL ROLE authenticated, verificate la fiecare schimbare (auth.uid, current_user, rol fara BYPASSRLS). Conturi SINTETICE
-- (uuid-uri f3100000-…): a = owner, b = managerul proiectului P1 (fisa 9241), d = 'executie' editor. Proiectul P1 cu tronsonul 'TR12'.
-- FIXTURI: pe clona, daca employees / profiles / executie_tronsoane cer alte coloane NOT NULL, se completeaza DOAR blocul FIXTURI.
-- Constrangerile productiei cunoscute (22.11.2026): employees.department NOT NULL, profiles.role explicit, o fisa = un cont, user_module_access.module → app_modules(key).
BEGIN;
SET LOCAL search_path = public, pg_temp;
CREATE TEMP TABLE nv_fix (k text PRIMARY KEY, id bigint) ON COMMIT DROP;
GRANT SELECT, INSERT ON nv_fix TO authenticated;

-- ── t_migrare: preconditia (normalizatorul v3.1 aplicat: traversarea in sufix, cheia canonica citita inapoi) ──
DO $t$
BEGIN
  IF to_regclass('public.sud_buletin_randuri') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.sud_buletin_randuri'::regclass AND a.attname = 'remediere' AND NOT a.attisdropped)
     OR (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\_sud\_%') <> 27
     OR to_regprocedure('public.fn_sud_drept_buletine(bigint)') IS NULL
     OR public.fn_sud_cod_normalizeaza('TR1 TD14 SW1', 1)->>'cheie' IS DISTINCT FROM 'T1S1#SW@TD14' THEN
    RAISE EXCEPTION 't_migrare FAIL: migrarea 20270125a nu e aplicata';
  END IF;
  RAISE NOTICE 'DRY 20270125a t_migrare ok';
END $t$;

-- ── FIXTURI (identitati sintetice; id-urile proiectului / tronsonului vin din RETURNING) ──
DO $fix$
DECLARE v bigint; v_t bigint;
BEGIN
  INSERT INTO public.employees (id, name, department) VALUES (9241, 'DRY V31 MP UNU', 'Executie');
  IF to_regclass('auth.users') IS NOT NULL THEN
    INSERT INTO auth.users (id) SELECT x::uuid FROM unnest(ARRAY['f3100000-0000-4000-8000-0000000000a1', 'f3100000-0000-4000-8000-0000000000b1',
      'f3100000-0000-4000-8000-0000000000d1']) x
    ON CONFLICT (id) DO NOTHING;
  END IF;
  INSERT INTO public.profiles (id, is_owner, employee_id, role) VALUES
    ('f3100000-0000-4000-8000-0000000000a1', true, NULL, 'teren'), ('f3100000-0000-4000-8000-0000000000b1', false, 9241, 'teren'),
    ('f3100000-0000-4000-8000-0000000000d1', false, NULL, 'teren')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('executie', NULL, 'Executie', true, true)
    ON CONFLICT (key) DO NOTHING;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('f3100000-0000-4000-8000-0000000000d1', 'executie', 'editor');
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-V31-P1', 'Dry cod v3.1 P1', 9241) RETURNING id INTO v;
  INSERT INTO nv_fix VALUES ('p1', v);
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v, 'TR12') RETURNING id INTO v_t;
  INSERT INTO nv_fix VALUES ('t1', v_t);
  RAISE NOTICE 'DRY 20270125a fixturi ok: P1 %', (SELECT id FROM nv_fix WHERE k = 'p1');
END $fix$;
CREATE FUNCTION pg_temp.nv_id(p text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT id FROM nv_fix WHERE k = p $f$;
CREATE FUNCTION pg_temp.nv_u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('f3100000-0000-4000-8000-0000000000' || CASE p WHEN 'a' THEN 'a1' WHEN 'b' THEN 'b1' WHEN 'd' THEN 'd1' END)::uuid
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

-- ── t_normalizeaza: traversarile (cheia T<t>S<nr>[#S?]@TD<n>[rest]), localizare, remedieri, BIS / NOU, motivele explicite; v1 / v2 / v3 neschimbate ──
DO $t$
DECLARE r record; n jsonb; v_got text;
BEGIN
  PERFORM pg_temp.nv_ca('d');
  FOR r IN SELECT * FROM (VALUES
      ('GAZPET TR10 TD14 SW1', 10, 'ok|T10S1#SW@TD14|#SW@TD14|SW|TD14|-|0'), ('GAZPET TR10 TD14 SW10', 10, 'ok|T10S10#SW@TD14|#SW@TD14|SW|TD14|-|0'),
      ('GAZPET TR10 SW1', 10, 'ok|T10S1#SW|#SW|SW|-|-|0'), ('GAZPET TR10 SW10', 10, 'ok|T10S10#SW|#SW|SW|-|-|0'),
      ('TR 10 - TD 14 - SW 1', 10, 'ok|T10S1#SW@TD14|#SW@TD14|SW|TD14|-|0'), ('T10TD14SW1', 10, 'ok|T10S1#SW@TD14|#SW@TD14|SW|TD14|-|0'),
      ('TD14 SW1', 10, 'ok|T10S1#SW@TD14|#SW@TD14|SW|TD14|-|0'), ('TD10SW5', 10, 'ok|T10S5#SW@TD10|#SW@TD10|SW|TD10|-|0'),
      ('TR10 TD14 S5', 10, 'ok|T10S5@TD14|@TD14|S|TD14|-|0'), ('TR10 TD14 SSR20', 10, 'ok|T10S20#SR@TD14|#SR@TD14|SR|TD14|-|0'),
      ('TR10 TD14 SW1A', 10, 'ok|T10S1#SW@TD14A|#SW@TD14A|SW|TD14|-|0'), ('TR10 TD014 SW1', 10, 'ok|T10S1#SW@TD14|#SW@TD14|SW|TD14|-|0'),
      ('TR10 TD14 SW1R', 10, 'ok|T10S1#SW@TD14|#SW@TD14|SW|TD14|-|1'), ('TR10 TD14 SW1R2', 10, 'ok|T10S1#SW@TD14|#SW@TD14|SW|TD14|-|2'),
      ('TR10 TD14 SW1AR3', 10, 'ok|T10S1#SW@TD14A|#SW@TD14A|SW|TD14|-|3'),
      ('TR10 TD14 SW1BIS', 10, 'ok|T10S1#SW@TD14BIS|#SW@TD14BIS|SW|TD14|T10S1#SW@TD14|0'), ('TR10 TD14 S5NOU', 10, 'ok|T10S5@TD14NOU|@TD14NOU|S|TD14|T10S5@TD14|0'),
      ('T10S1#SW@TD14', 10, 'ok|T10S1#SW@TD14|#SW@TD14|SW|TD14|-|0'), ('T10S5@TD14', 10, 'ok|T10S5@TD14|@TD14|S|TD14|-|0'),
      ('S1#SW@TD14', 10, 'ok|T10S1#SW@TD14|#SW@TD14|SW|TD14|-|0'), ('T10S1#SW@TD14R2', 10, 'ok|T10S1#SW@TD14|#SW@TD14|SW|TD14|-|2'),
      -- v3 / v2 / v1 neschimbate (fara localizare)
      ('T10SA1', 10, 'ok|T10S1#SA|#SA|SA|-|-|0'), ('T7SSR20', 7, 'ok|T7S20#SR|#SR|SR|-|-|0'), ('T3S191BIS', 3, 'ok|T3S191BIS|BIS|S|-|T3S191|0'),
      ('T10S1', 10, 'ok|T10S1||S|-|-|0'), ('GAZPET TR9 S438R2', 9, 'ok|T9S438||S|-|-|2'), ('T12S5/AR2', 12, 'ok|T12S5/A|/A|S|-|-|2'),
      -- refuzuri cu motiv explicit
      ('TR10 TD SW1', 10, 'nepotrivit|td_fara_numar'), ('TR10 TD0 SW1', 10, 'nepotrivit|td_numar'), ('TR10 TD1234 SW1', 10, 'nepotrivit|td_numar'),
      ('TR10 TD14.5 SW1', 10, 'nepotrivit|td_numar'), ('TR10 SW1 TD14', 10, 'nepotrivit|td_format'), ('TR10 TD14', 10, 'nepotrivit|td_format'),
      ('TR10 TD14 SW1RR', 10, 'nepotrivit|remediere_ambigua'), ('TR10 TD14 SW1R1', 10, 'nepotrivit|remediere_ambigua'),
      ('T10S1#SW@', 10, 'nepotrivit|localizare_ambigua'), ('T10SA1#SA', 10, 'nepotrivit|serie_ambigua'), ('TD14 SW1', NULL, 'nepotrivit|fara_tronson'),
      ('TR11 TD14 SW1', 10, 'nepotrivit|alt_tronson'), ('TR0 TD14 SW1', 10, 'nepotrivit|tronson'), ('T12S88?1', 12, 'nepotrivit|format')) x(raw, t, ast) LOOP
    n := public.fn_sud_cod_normalizeaza(r.raw, r.t);
    v_got := CASE WHEN n->>'stare' = 'ok' THEN concat_ws('|', 'ok', n->>'cheie', n->>'sufix', n->>'serie', coalesce(n->>'localizare', '-'), coalesce(n->>'inlocuieste', '-'), n->>'remediere')
                  ELSE concat_ws('|', n->>'stare', n->>'motiv') END;
    IF v_got IS DISTINCT FROM r.ast THEN RAISE EXCEPTION 't_normalizeaza FAIL: % / % = % (astepta %)', r.raw, r.t, v_got, r.ast; END IF;
  END LOOP;
  -- traversarea nu se amesteca cu traseul; alt_tronson poarta traversarea in sufix; 'localizare' lipseste pe codurile fara traversare (iesirea v3 neschimbata)
  IF public.fn_sud_cod_normalizeaza('GAZPET TR10 TD14 SW1', 10)->>'cheie' = public.fn_sud_cod_normalizeaza('GAZPET TR10 SW1', 10)->>'cheie'
     OR public.fn_sud_cod_normalizeaza('TR11 TD14 SW1', 10)->>'sufix' IS DISTINCT FROM '#SW@TD14'
     OR public.fn_sud_cod_normalizeaza('TR11 TD14 SW1', 10)->>'localizare' IS DISTINCT FROM 'TD14'
     OR public.fn_sud_cod_normalizeaza('T10SA1', 10) ? 'localizare' OR public.fn_sud_cod_normalizeaza('T10S1', 10) ? 'localizare' THEN
    RAISE EXCEPTION 't_normalizeaza FAIL: traversarea se amesteca sau localizarea apare pe coduri fara traversare';
  END IF;
  -- idempotenta: pentru codurile acceptate, cheia canonica recitita da aceeasi cheie, fara remediere
  SELECT string_agg(x.raw, ', ') INTO v_got
    FROM (VALUES ('GAZPET TR10 TD14 SW1'), ('TR10 TD14 SW1AR3'), ('TR10 TD14 S5NOU'), ('TR10 TD14 SW1BIS'), ('TR10 TD014 SW1'), ('TR10 TD14 SSR20'),
                 ('T10S1#SW@TD14R2'), ('GAZPET TR10 SW1'), ('T10SA1')) x(raw)
    CROSS JOIN LATERAL (SELECT public.fn_sud_cod_normalizeaza(x.raw, 10) AS n) a
    CROSS JOIN LATERAL (SELECT public.fn_sud_cod_normalizeaza(a.n->>'cheie', 10) AS n) b
   WHERE a.n->>'stare' IS DISTINCT FROM 'ok' OR b.n->>'cheie' IS DISTINCT FROM a.n->>'cheie' OR b.n->>'remediere' IS DISTINCT FROM '0'
      OR b.n->>'localizare' IS DISTINCT FROM a.n->>'localizare';
  IF v_got IS NOT NULL THEN RAISE EXCEPTION 't_normalizeaza FAIL: cheia canonica nu se reciteste identic: %', v_got; END IF;
  RAISE NOTICE 'DRY 20270125a t_normalizeaza ok (traversari, v1 / v2 / v3 neschimbate, refuzuri)';
END $t$;

-- ── t_confirma: confirmarea scrie cheile v3.1 din normalizator; SW1 de pe traversare si SW1 de pe traseu sunt randuri ale unor suduri DIFERITE ──
DO $t$
DECLARE v_id bigint; v_p bigint := pg_temp.nv_id('p1'); v_t bigint := pg_temp.nv_id('t1'); n int; s text;
  randuri text := '[{"cod_raw": "GAZPET TR12 SW1", "rezultat": "respins", "data_inspectie": "2026-10-01"},
                   {"cod_raw": "GAZPET TR12 TD14 SW1", "rezultat": "acceptat", "data_inspectie": "2026-10-01"},
                   {"cod_raw": "TD14 SW2R2", "rezultat": "acceptat"},
                   {"cod_raw": "TR12 TD14 S5BIS", "rezultat": "admis"},
                   {"cod_raw": "TR12 TD SW4", "rezultat": "acceptat"},
                   {"cod_raw": "GAZPET TR13 TD14 SW5", "rezultat": "respins"}]';
BEGIN
  PERFORM pg_temp.nv_ca('b');
  INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ('izo-ndt', v_p || '/' || v_t || '/v31.pdf', auth.uid(), auth.uid()::text);
  v_id := public.fn_sud_buletin_incarca(v_t, 'PA-UT', 'V31-1', DATE '2026-10-06', 'LAB DRY', v_p || '/' || v_t || '/v31.pdf', 'v31.pdf', repeat('f4', 32), NULL, NULL);
  INSERT INTO nv_fix VALUES ('b1', v_id);
  n := public.fn_sud_buletin_confirma(v_id, 1, randuri::jsonb);
  PERFORM pg_temp.nv_ca('a');
  SELECT string_agg(concat_ws(':', stare_cod, coalesce(motiv_cod, '-'), coalesce(cheie, '-'), coalesce(nr::text, '-'), sufix, remediere, rezultat), ',' ORDER BY ordine) INTO s
    FROM public.sud_buletin_randuri WHERE buletin_id = v_id;
  IF n <> 6 OR s IS DISTINCT FROM 'ok:-:T12S1#SW:1:#SW:0:respins,ok:-:T12S1#SW@TD14:1:#SW@TD14:0:acceptat,ok:-:T12S2#SW@TD14:2:#SW@TD14:2:acceptat,'
                                   'ok:-:T12S5@TD14BIS:5:@TD14BIS:0:acceptat,nepotrivit:td_fara_numar:-:-::0:acceptat,nepotrivit:alt_tronson:-:-:#SW@TD14:0:respins' THEN
    RAISE EXCEPTION 't_confirma FAIL: randurile = % (%)', s, n;
  END IF;
  -- aceeasi cheie refacuta din (tronson_nr, nr, sufix), cum o fac ecranul / exportul / importul din dosar
  IF EXISTS (SELECT 1 FROM public.sud_buletin_randuri WHERE buletin_id = v_id AND stare_cod = 'ok' AND cheie IS DISTINCT FROM 'T' || tronson_nr || 'S' || nr || sufix) THEN
    RAISE EXCEPTION 't_confirma FAIL: cheia nu e cea refacuta din tronson + nr + sufix';
  END IF;
  RAISE NOTICE 'DRY 20270125a t_confirma ok (6 randuri: SW1 traseu / TD14 SW1 distincte, TD14 SW2R2, TD14 S5BIS, TD fara numar, alt tronson cu traversare)';
END $t$;

-- ── t_eliminare: marcajul pe TD14 SW1 nu e marcajul pe SW1 de pe traseu; sudura taiata se marcheaza cu inlocuitoarea BIS de pe traversare ──
DO $t$
DECLARE v_t bigint := pg_temp.nv_id('t1'); v_e1 bigint; v_e2 bigint;
BEGIN
  PERFORM pg_temp.nv_ca('b');
  PERFORM pg_temp.nv_astept('t_eliminare', 'cod remediat TD14 SW1R', pg_temp.nv_cod(format('SELECT public.fn_sud_sudura_elimina(%s, ''TR12 TD14 SW1R'', ''refacerea'', NULL)', v_t)), '22023');
  PERFORM pg_temp.nv_astept('t_eliminare', 'TD fara numar', pg_temp.nv_cod(format('SELECT public.fn_sud_sudura_elimina(%s, ''TR12 TD SW1'', ''neclar'', NULL)', v_t)), '22023');
  v_e1 := public.fn_sud_sudura_elimina(v_t, 'GAZPET TR12 TD14 SW1', 'cupon', NULL);
  v_e2 := public.fn_sud_sudura_elimina(v_t, 'TR12 TD14 S5', 'taiata pentru proba', ARRAY['TR12 TD14 S5BIS']);
  -- SW1 de pe traseu se poate marca separat (cheia ei e alta decat a lui TD14 SW1)
  PERFORM pg_temp.nv_astept('t_eliminare', 'SW1 traseu separat de TD14 SW1', pg_temp.nv_cod(format('SELECT public.fn_sud_sudura_elimina(%s, ''GAZPET TR12 SW1'', ''cupon SW1'', NULL)', v_t)), 'ok');
  PERFORM pg_temp.nv_astept('t_eliminare', 'TD14 SW1 de doua ori (forma canonica)', pg_temp.nv_cod(format('SELECT public.fn_sud_sudura_elimina(%s, ''T12S1#SW@TD14'', ''iar'', NULL)', v_t)), '23505');
  PERFORM pg_temp.nv_ca('a');
  IF (SELECT cheie FROM public.sud_suduri_eliminate WHERE id = v_e1) IS DISTINCT FROM 'T12S1#SW@TD14'
     OR (SELECT row(cheie, inlocuita_de) FROM public.sud_suduri_eliminate WHERE id = v_e2) IS DISTINCT FROM row('T12S5@TD14'::text, ARRAY['T12S5@TD14BIS']::text[]) THEN
    RAISE EXCEPTION 't_eliminare FAIL: cheile marcajelor';
  END IF;
  RAISE NOTICE 'DRY 20270125a t_eliminare ok';
END $t$;

-- ── t_coordonate: cheia cu traversare trece CHECK-ul sud_coordonate (^T[0-9]+S[0-9]+) (ca postgres: tabelul e doar SELECT pentru clienti) ──
RESET ROLE;
DO $t$
DECLARE v_p bigint := pg_temp.nv_id('p1'); v_t bigint := pg_temp.nv_id('t1');
BEGIN
  IF (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.sud_coordonate'::regclass AND c.contype = 'c' AND pg_get_constraintdef(c.oid) LIKE '%cheie%')
       IS DISTINCT FROM 'CHECK ((cheie ~ ''^T[0-9]+S[0-9]+''::text))'
     OR NOT (public.fn_sud_cod_normalizeaza('TR12 TD14 SW1', 12)->>'cheie' ~ '^T[0-9]+S[0-9]+')
     OR NOT (public.fn_sud_cod_normalizeaza('TR12 TD14 S5', 12)->>'cheie' ~ '^T[0-9]+S[0-9]+') THEN
    RAISE EXCEPTION 't_coordonate FAIL: CHECK-ul cheii sau cheile v3.1';
  END IF;
  RAISE NOTICE 'DRY 20270125a t_coordonate ok (proiect %, tronson %)', v_p, v_t;
END $t$;

-- ── t_anon: fara EXECUTE pe normalizator / SELECT pe randuri ──
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
DO $t$
BEGIN
  IF auth.uid() IS NOT NULL OR current_user <> 'anon' THEN RAISE EXCEPTION 't_anon: identitate gresita'; END IF;
  PERFORM pg_temp.nv_astept('t_anon', 'SELECT', pg_temp.nv_cod('SELECT count(*) FROM public.sud_buletin_randuri'), '42501');
  PERFORM pg_temp.nv_astept('t_anon', 'EXECUTE', pg_temp.nv_cod('SELECT public.fn_sud_cod_normalizeaza(''TR1 TD14 SW1'', 1)'), '42501');
  RAISE NOTICE 'DRY 20270125a t_anon ok';
END $t$;
RESET ROLE;
DO $t$ BEGIN RAISE NOTICE 'DRY 20270125a TOTUL OK'; END $t$;
ROLLBACK;
