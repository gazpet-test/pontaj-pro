-- DRY 20270120a_izometrie_ndt_remediere: se ruleaza DUPA aplicarea migrarii (pe 20270114a + 20270115b + 20270116a), intr-o singura tranzactie cu ROLLBACK la final
-- (nimic ramane), pe clona PG17 (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_izometrie_ndt_remediere_local.mjs). Fiecare bloc
-- scrie NOTICE 'DRY 20270120a <bloc> ok …'; orice abatere = exceptie. Valorile asteptate vin din regula D1 v1.3 (docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md,
-- docs/ctc/S2_IMPORT_NDT_DOSAR.md §3c), scrise de mana aici, nu din codul testat (L25). Identitatea: ambele surse JWT + SET LOCAL ROLE authenticated,
-- verificate la fiecare schimbare (auth.uid, current_user, rol fara BYPASSRLS). Conturi SINTETICE (uuid-uri f2000000-…): a = owner, b = managerul
-- proiectului P1 (fisa 9221), d = 'executie' editor. Proiectul P1 cu tronsonul 'TR12'. Fisierul din izo-ndt il scrie contul, ca Storage API.
-- FIXTURI: pe clona, daca employees / profiles / executie_tronsoane cer alte coloane NOT NULL, se completeaza DOAR blocul FIXTURI.
-- Constrangerile productiei cunoscute (22.11.2026): employees.department NOT NULL, profiles.role explicit, o fisa = un cont, user_module_access.module → app_modules(key).
BEGIN;
SET LOCAL search_path = public, pg_temp;
CREATE TEMP TABLE nr_fix (k text PRIMARY KEY, id bigint) ON COMMIT DROP;
GRANT SELECT, INSERT ON nr_fix TO authenticated;

-- ── t_migrare: precondiția (migrarea aplicată: coloana + constrângerea + corpurile noi) ──
DO $t$
BEGIN
  IF to_regclass('public.sud_buletin_randuri') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.sud_buletin_randuri'::regclass AND a.attname = 'remediere' AND NOT a.attisdropped AND a.attnotnull)
     OR NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = 'public.sud_buletin_randuri'::regclass AND c.conname = 'sud_buletin_randuri_remediere_ck')
     OR (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\_sud\_%') <> 26
     OR (public.fn_sud_cod_normalizeaza('T1S1R2', 1)->>'remediere') IS DISTINCT FROM '2' THEN
    RAISE EXCEPTION 't_migrare FAIL: migrarea 20270120a nu e aplicata';
  END IF;
  RAISE NOTICE 'DRY 20270120a t_migrare ok';
END $t$;

-- ── FIXTURI (identitati sintetice; id-urile proiectului / tronsonului vin din RETURNING) ──
DO $fix$
DECLARE v bigint; v_t bigint;
BEGIN
  INSERT INTO public.employees (id, name, department) VALUES (9221, 'DRY REM MP UNU', 'Executie');
  IF to_regclass('auth.users') IS NOT NULL THEN
    INSERT INTO auth.users (id) SELECT x::uuid FROM unnest(ARRAY['f2000000-0000-4000-8000-0000000000a1', 'f2000000-0000-4000-8000-0000000000b1',
      'f2000000-0000-4000-8000-0000000000d1']) x
    ON CONFLICT (id) DO NOTHING;
  END IF;
  INSERT INTO public.profiles (id, is_owner, employee_id, role) VALUES
    ('f2000000-0000-4000-8000-0000000000a1', true, NULL, 'teren'), ('f2000000-0000-4000-8000-0000000000b1', false, 9221, 'teren'),
    ('f2000000-0000-4000-8000-0000000000d1', false, NULL, 'teren')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('executie', NULL, 'Executie', true, true)
    ON CONFLICT (key) DO NOTHING;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('f2000000-0000-4000-8000-0000000000d1', 'executie', 'editor');
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-REM-P1', 'Dry remediere P1', 9221) RETURNING id INTO v;
  INSERT INTO nr_fix VALUES ('p1', v);
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v, 'TR12') RETURNING id INTO v_t;
  INSERT INTO nr_fix VALUES ('t1', v_t);
  RAISE NOTICE 'DRY 20270120a fixturi ok: P1 %', (SELECT id FROM nr_fix WHERE k = 'p1');
END $fix$;
CREATE FUNCTION pg_temp.nr_id(p text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT id FROM nr_fix WHERE k = p $f$;
CREATE FUNCTION pg_temp.nr_u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('f2000000-0000-4000-8000-0000000000' || CASE p WHEN 'a' THEN 'a1' WHEN 'b' THEN 'b1' WHEN 'd' THEN 'd1' END)::uuid
$f$;
CREATE FUNCTION pg_temp.nr_ca(p text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE v uuid := pg_temp.nr_u(p);
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  IF auth.uid() IS DISTINCT FROM v OR current_user <> 'authenticated' OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'identitate gresita: uid % user %', auth.uid(), current_user;
  END IF;
END $f$;
-- rezultatul unei instructiuni intr-o sub-tranzactie: 'ok' sau SQLSTATE: mesaj (instructiunea e text scris in acest fisier, nu date externe)
CREATE FUNCTION pg_temp.nr_cod(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || ': ' || SQLERRM;
END $f$;
CREATE FUNCTION pg_temp.nr_astept(p_bloc text, p_ce text, p_rez text, p_cod text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_rez IS NULL OR (p_cod = 'ok' AND p_rez <> 'ok') OR (p_cod <> 'ok' AND left(p_rez, length(p_cod) + 1) <> p_cod || ':') THEN
    RAISE EXCEPTION '% FAIL: % = % (astepta %)', p_bloc, p_ce, coalesce(p_rez, 'NULL'), p_cod;
  END IF;
END $f$;

SET LOCAL ROLE authenticated;

-- ── t_normalizeaza: regula D1 v1.3 pe cazurile scrise de mana (cheia aceeasi pentru sudura si remedierile ei; R0 / R1 ambigue; restul neschimbat) ──
DO $t$
DECLARE r record; n jsonb; v_ast text; v_got text;
BEGIN
  PERFORM pg_temp.nr_ca('d');
  FOR r IN SELECT * FROM (VALUES
      ('GAZPET TR9 S438', 9, 'ok|T9S438||f|0'), ('GAZPET TR9 S438R', 9, 'ok|T9S438||t|1'), ('GAZPET TR9 S438R2', 9, 'ok|T9S438||t|2'),
      ('GAZPET TR9 S438 R3', 9, 'ok|T9S438||t|3'), ('T9S438R9', 9, 'ok|T9S438||t|9'), ('T12S5/AR2', 12, 'ok|T12S5/A|/A|t|2'),
      ('T12S5AR2', 12, 'ok|T12S5A|A|t|2'), ('S438R2', 9, 'ok|T9S438||t|2'), ('438R2', 9, 'ok|T9S438||t|2'),
      ('T17S50A', 17, 'ok|T17S50A|A|f|0'), ('T12S5A1', 12, 'ok|T12S5A1|A1|f|0'), ('T12S5/A1', 12, 'ok|T12S5/A1|/A1|f|0'),
      ('T9S438R1', 9, 'nepotrivit|remediere_ambigua'), ('T9S438R0', 9, 'nepotrivit|remediere_ambigua'), ('T9S438AR1', 9, 'nepotrivit|remediere_ambigua'),
      ('T12S88?1', 12, 'nepotrivit|format'), ('', 12, 'nepotrivit|gol'), ('GAZPET TR13 S5R2', 12, 'nepotrivit|alt_tronson'),
      ('T12S5/A1R', 12, 'nepotrivit|format')) x(raw, t, ast) LOOP
    n := public.fn_sud_cod_normalizeaza(r.raw, r.t);
    v_got := CASE WHEN n->>'stare' = 'ok' THEN concat_ws('|', 'ok', n->>'cheie', coalesce(n->>'sufix', '?'), CASE WHEN (n->>'refacuta')::boolean THEN 't' ELSE 'f' END, n->>'remediere')
                  ELSE concat_ws('|', n->>'stare', n->>'motiv') END;
    IF v_got IS DISTINCT FROM r.ast THEN RAISE EXCEPTION 't_normalizeaza FAIL: % / % = % (astepta %)', r.raw, r.t, v_got, r.ast; END IF;
  END LOOP;
  -- alt_tronson poarta si remedierea; nepotrivit-ele fara cheie
  n := public.fn_sud_cod_normalizeaza('GAZPET TR13 S5R2', 12);
  IF (n->>'remediere')::int IS DISTINCT FROM 2 OR (n->>'refacuta')::boolean IS DISTINCT FROM true OR n ? 'cheie' THEN RAISE EXCEPTION 't_normalizeaza FAIL: alt_tronson cu R2 = %', n; END IF;
  -- cheile celor 3 stari ale aceleiasi suduri sunt IDENTICE (identitatea canonica, D1)
  IF public.fn_sud_cod_normalizeaza('GAZPET TR9 S438', 9)->>'cheie' IS DISTINCT FROM public.fn_sud_cod_normalizeaza('GAZPET TR9 S438R2', 9)->>'cheie'
     OR public.fn_sud_cod_normalizeaza('GAZPET TR9 S438R', 9)->>'cheie' IS DISTINCT FROM public.fn_sud_cod_normalizeaza('GAZPET TR9 S438R2', 9)->>'cheie' THEN
    RAISE EXCEPTION 't_normalizeaza FAIL: cheia sudurii difera intre original si remedieri';
  END IF;
  RAISE NOTICE 'DRY 20270120a t_normalizeaza ok (19 cazuri)';
END $t$;

-- ── t_confirma: confirmarea scrie remediere din normalizator; CHECK-ul leaga refacuta de remediere; clientul vechi (fara camp nou in payload) merge ──
DO $t$
DECLARE v_id bigint; v_p bigint := pg_temp.nr_id('p1'); v_t bigint := pg_temp.nr_id('t1'); n int; s text;
  randuri text := '[{"cod_raw": "GAZPET TR12 S438", "rezultat": "respins", "data_inspectie": "2026-10-01"},
                   {"cod_raw": "GAZPET TR12 S438R", "rezultat": "respins", "data_inspectie": "2026-10-03"},
                   {"cod_raw": "GAZPET TR12 S438R2", "rezultat": "acceptat", "data_inspectie": "2026-10-05"},
                   {"cod_raw": "GAZPET TR12 S438R1", "rezultat": "acceptat"},
                   {"cod_raw": "T12S5/AR3", "rezultat": "admis"},
                   {"cod_raw": "GAZPET TR13 S5R2", "rezultat": "respins"},
                   {"cod_raw": "T12S50A", "rezultat": "acceptat"}]';
BEGIN
  PERFORM pg_temp.nr_ca('b');
  INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ('izo-ndt', v_p || '/' || v_t || '/rem1.pdf', auth.uid(), auth.uid()::text);
  v_id := public.fn_sud_buletin_incarca(v_t, 'PA-UT', 'R-362', DATE '2026-10-06', 'LAB DRY', v_p || '/' || v_t || '/rem1.pdf', 'rem1.pdf', repeat('e1', 32), NULL, NULL);
  INSERT INTO nr_fix VALUES ('b1', v_id);
  PERFORM pg_temp.nr_ca('d');
  PERFORM pg_temp.nr_astept('t_confirma', 'editor executie', pg_temp.nr_cod(format('SELECT public.fn_sud_buletin_confirma(%s, 1, %L::jsonb)', v_id, randuri)), '42501');
  PERFORM pg_temp.nr_ca('b');
  n := public.fn_sud_buletin_confirma(v_id, 1, randuri::jsonb);
  PERFORM pg_temp.nr_ca('a');
  SELECT string_agg(concat_ws(':', stare_cod, coalesce(motiv_cod, '-'), coalesce(cheie, '-'), sufix, CASE WHEN refacuta THEN 'R' ELSE '-' END, remediere, rezultat), ',' ORDER BY ordine) INTO s
    FROM public.sud_buletin_randuri WHERE buletin_id = v_id;
  IF n <> 7 OR s IS DISTINCT FROM 'ok:-:T12S438::-:0:respins,ok:-:T12S438::R:1:respins,ok:-:T12S438::R:2:acceptat,nepotrivit:remediere_ambigua:-::-:0:acceptat,'
                                   'ok:-:T12S5/A:/A:R:3:acceptat,nepotrivit:alt_tronson:-::R:2:respins,ok:-:T12S50A:A:-:0:acceptat' THEN
    RAISE EXCEPTION 't_confirma FAIL: randurile = % (%)', s, n;
  END IF;
  IF (SELECT count(DISTINCT cheie) FROM public.sud_buletin_randuri WHERE buletin_id = v_id AND cheie LIKE 'T12S438%') <> 1 THEN
    RAISE EXCEPTION 't_confirma FAIL: originalul si remedierile S438 nu au aceeasi cheie';
  END IF;
  IF (SELECT row(stare, versiune, confirmat_de) FROM public.sud_buletine WHERE id = v_id) IS DISTINCT FROM row('confirmat'::text, 2, pg_temp.nr_u('b')) THEN
    RAISE EXCEPTION 't_confirma FAIL: buletinul nu e confirmat v2 de MP';
  END IF;
  -- scrierile directe raman refuzate pentru clienti (RLS: doar SELECT); remediere nu e scriibila din afara functiei
  PERFORM pg_temp.nr_ca('b');
  PERFORM pg_temp.nr_astept('t_confirma', 'UPDATE direct remediere', pg_temp.nr_cod(format('UPDATE public.sud_buletin_randuri SET remediere = 5 WHERE buletin_id = %s', v_id)), '42501');
  RAISE NOTICE 'DRY 20270120a t_confirma ok (7 randuri: S438 + R + R2 pe aceeasi cheie, R1 ambiguu, /AR3, alt tronson cu R2, A)';
END $t$;

-- ── t_eliminare: sudura taiata se marcheaza pe cheia fara remediere; codul remediat (R si R2) e refuzat ──
DO $t$
DECLARE v_t bigint := pg_temp.nr_id('t1'); v_e bigint;
BEGIN
  PERFORM pg_temp.nr_ca('b');
  PERFORM pg_temp.nr_astept('t_eliminare', 'cod refacut R', pg_temp.nr_cod(format('SELECT public.fn_sud_sudura_elimina(%s, ''T12S438R'', ''refacerea'', NULL)', v_t)), '22023');
  PERFORM pg_temp.nr_astept('t_eliminare', 'cod remediat R2', pg_temp.nr_cod(format('SELECT public.fn_sud_sudura_elimina(%s, ''T12S438R2'', ''a doua remediere'', NULL)', v_t)), '22023');
  PERFORM pg_temp.nr_astept('t_eliminare', 'cod R1 ambiguu', pg_temp.nr_cod(format('SELECT public.fn_sud_sudura_elimina(%s, ''T12S438R1'', ''ambiguu'', NULL)', v_t)), '22023');
  v_e := public.fn_sud_sudura_elimina(v_t, 'GAZPET TR12 S438', 'cupon', NULL);
  PERFORM pg_temp.nr_ca('a');
  IF (SELECT cheie FROM public.sud_suduri_eliminate WHERE id = v_e) IS DISTINCT FROM 'T12S438' THEN RAISE EXCEPTION 't_eliminare FAIL: cheia marcajului'; END IF;
  RAISE NOTICE 'DRY 20270120a t_eliminare ok';
END $t$;

-- ── t_check: constrangerea leaga refacuta de remediere si limiteaza 0..9 (ca postgres, direct pe tabel: clientii n-au voie sa scrie oricum) ──
RESET ROLE;
DO $t$
DECLARE v_id bigint := pg_temp.nr_id('b1');
BEGIN
  PERFORM pg_temp.nr_astept('t_check', 'remediere 2 fara refacuta', pg_temp.nr_cod(format('UPDATE public.sud_buletin_randuri SET refacuta = false WHERE buletin_id = %s AND remediere = 2', v_id)), '23514');
  PERFORM pg_temp.nr_astept('t_check', 'refacuta fara remediere', pg_temp.nr_cod(format('UPDATE public.sud_buletin_randuri SET remediere = 0 WHERE buletin_id = %s AND remediere = 1', v_id)), '23514');
  PERFORM pg_temp.nr_astept('t_check', 'remediere 10', pg_temp.nr_cod(format('UPDATE public.sud_buletin_randuri SET remediere = 10 WHERE buletin_id = %s AND remediere = 2', v_id)), '23514');
  PERFORM pg_temp.nr_astept('t_check', 'remediere -1', pg_temp.nr_cod(format('UPDATE public.sud_buletin_randuri SET remediere = -1, refacuta = false WHERE buletin_id = %s AND remediere = 0', v_id)), '23514');
  PERFORM pg_temp.nr_astept('t_check', 'remediere 3 cu refacuta', pg_temp.nr_cod(format('UPDATE public.sud_buletin_randuri SET remediere = 3 WHERE buletin_id = %s AND remediere = 2', v_id)), 'ok');
  RAISE NOTICE 'DRY 20270120a t_check ok';
END $t$;

-- ── t_anon: fara EXECUTE pe normalizator / SELECT pe randuri ──
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
DO $t$
BEGIN
  IF auth.uid() IS NOT NULL OR current_user <> 'anon' THEN RAISE EXCEPTION 't_anon: identitate gresita'; END IF;
  PERFORM pg_temp.nr_astept('t_anon', 'SELECT', pg_temp.nr_cod('SELECT count(*) FROM public.sud_buletin_randuri'), '42501');
  PERFORM pg_temp.nr_astept('t_anon', 'EXECUTE', pg_temp.nr_cod('SELECT public.fn_sud_cod_normalizeaza(''T1S1R2'', 1)'), '42501');
  RAISE NOTICE 'DRY 20270120a t_anon ok';
END $t$;
RESET ROLE;
DO $t$ BEGIN RAISE NOTICE 'DRY 20270120a TOTUL OK'; END $t$;
ROLLBACK;
