-- DRY 20270132a_izometrie_cod_sudura_v32: se ruleaza DUPA aplicarea migrarii (pe 20270114a + 20270115b + 20270116a + 20270120a + 20270121a [+ 20270122a] + 20270124a
-- + 20270125a + 20270128a), intr-o singura tranzactie cu ROLLBACK la final (nimic ramane), pe clona PG17 (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite
-- (scripts/pglite/test_izometrie_cod_sudura_v32_local.mjs). Fiecare bloc scrie NOTICE 'DRY 20270132a <bloc> ok …'; orice abatere = exceptie.
-- Valorile asteptate vin din decizia proprietarului (03.12.2026, varianta B: pe T10 exista suduri suplimentare NORMALE „T10SW65/2”, „T10SW61/3”, „SW 65/2”,
-- numite asa pe buletine si pe actele semnate; numele ramane exact ca pe acte) si din forma cheii aleasa („/k” in sufix dupa serie si traversare),
-- scrise de mana aici, nu din codul testat (L25).
-- Identitatea: ambele surse JWT + SET LOCAL ROLE authenticated, verificate la fiecare schimbare (auth.uid, current_user, rol fara BYPASSRLS). Conturi SINTETICE
-- (uuid-uri f3200000-…): a = owner, b = managerul proiectului P1 (fisa 9242), d = 'executie' editor. Proiectul P1 cu tronsonul 'TR12'.
-- FIXTURI: pe clona, daca employees / profiles / executie_tronsoane cer alte coloane NOT NULL, se completeaza DOAR blocul FIXTURI.
-- Constrangerile productiei cunoscute (22.11.2026): employees.department NOT NULL, profiles.role explicit, o fisa = un cont, user_module_access.module → app_modules(key).
BEGIN;
SET LOCAL search_path = public, pg_temp;
CREATE TEMP TABLE nv_fix (k text PRIMARY KEY, id bigint) ON COMMIT DROP;
GRANT SELECT, INSERT ON nv_fix TO authenticated;

-- ── t_migrare: preconditia (normalizatorul v3.2 aplicat: „/k” in sufix, cheia canonica citita inapoi) ──
DO $t$
BEGIN
  IF to_regclass('public.sud_buletin_randuri') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.sud_buletin_randuri'::regclass AND a.attname = 'remediere' AND NOT a.attisdropped)
     OR (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\_sud\_%') <> 30
     OR (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname LIKE 'sud\_%') <> 13
     OR to_regprocedure('public.fn_sud_drept_buletine(bigint)') IS NULL
     -- 20270128a prezentă și neatinsă de v3.2 (corpurile livrate, md5 pe prosrc fără CR)
     OR to_regclass('public.sud_impartiri') IS NULL
     OR (SELECT count(*) FROM (VALUES ('public.fn_sud_impartire_valida(jsonb, integer)', '2dc1d31488e658121f667bf423639cce'),
           ('public.fn_sud_impartire_rezerva(uuid, text, text, integer, text)', '078069f31bdfff78727364e5fe07f0b9'),
           ('public.fn_sud_impartire_salveaza(uuid, jsonb, numeric, boolean, text)', 'c63843ccfe0ec7a8bd33f1dd80cdd7fd')) a(s, m)
           JOIN pg_proc p ON p.oid = to_regprocedure(a.s) WHERE md5(replace(p.prosrc, chr(13), '')) = a.m) <> 3
     OR public.fn_sud_cod_normalizeaza('TR1 TD14 SW1', 1)->>'cheie' IS DISTINCT FROM 'T1S1#SW@TD14'
     OR public.fn_sud_cod_normalizeaza('T1SW65/2', 1)->>'cheie' IS DISTINCT FROM 'T1S65#SW/2' THEN
    RAISE EXCEPTION 't_migrare FAIL: migrarea 20270132a nu e aplicata';
  END IF;
  RAISE NOTICE 'DRY 20270132a t_migrare ok';
END $t$;

-- ── FIXTURI (identitati sintetice; id-urile proiectului / tronsonului vin din RETURNING) ──
DO $fix$
DECLARE v bigint; v_t bigint;
BEGIN
  INSERT INTO public.employees (id, name, department) VALUES (9242, 'DRY V32 MP UNU', 'Executie');
  IF to_regclass('auth.users') IS NOT NULL THEN
    INSERT INTO auth.users (id) SELECT x::uuid FROM unnest(ARRAY['f3200000-0000-4000-8000-0000000000a1', 'f3200000-0000-4000-8000-0000000000b1',
      'f3200000-0000-4000-8000-0000000000d1']) x
    ON CONFLICT (id) DO NOTHING;
  END IF;
  INSERT INTO public.profiles (id, is_owner, employee_id, role) VALUES
    ('f3200000-0000-4000-8000-0000000000a1', true, NULL, 'teren'), ('f3200000-0000-4000-8000-0000000000b1', false, 9242, 'teren'),
    ('f3200000-0000-4000-8000-0000000000d1', false, NULL, 'teren')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('executie', NULL, 'Executie', true, true)
    ON CONFLICT (key) DO NOTHING;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('f3200000-0000-4000-8000-0000000000d1', 'executie', 'editor');
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-V32-P1', 'Dry cod v3.2 P1', 9242) RETURNING id INTO v;
  INSERT INTO nv_fix VALUES ('p1', v);
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v, 'TR12') RETURNING id INTO v_t;
  INSERT INTO nv_fix VALUES ('t1', v_t);
  RAISE NOTICE 'DRY 20270132a fixturi ok: P1 %', (SELECT id FROM nv_fix WHERE k = 'p1');
END $fix$;
CREATE FUNCTION pg_temp.nv_id(p text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT id FROM nv_fix WHERE k = p $f$;
CREATE FUNCTION pg_temp.nv_u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('f3200000-0000-4000-8000-0000000000' || CASE p WHEN 'a' THEN 'a1' WHEN 'b' THEN 'b1' WHEN 'd' THEN 'd1' END)::uuid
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

-- ── t_normalizeaza: sudurile suplimentare (cheia T<t>S<nr>[#S?][@TD<n>]/k[BIS|NOU]), remedieri, BIS / NOU, motivele explicite; v1 / v2 / v3 / v3.1 neschimbate ──
DO $t$
DECLARE r record; n jsonb; v_got text;
BEGIN
  PERFORM pg_temp.nv_ca('d');
  FOR r IN SELECT * FROM (VALUES
      -- cazurile reale (actele semnate / buletinele T10) si formele lor
      ('T10SW65/2', 10, 'ok|T10S65#SW/2|#SW/2|SW|-|-|0'), ('T10SW61/3', 10, 'ok|T10S61#SW/3|#SW/3|SW|-|-|0'),
      ('SW 65/2', 10, 'ok|T10S65#SW/2|#SW/2|SW|-|-|0'), ('GAZPET TR10 SW 65/2', 10, 'ok|T10S65#SW/2|#SW/2|SW|-|-|0'),
      ('TR10 SW 65 / 2', 10, 'ok|T10S65#SW/2|#SW/2|SW|-|-|0'), ('T10 SW65/2', 10, 'ok|T10S65#SW/2|#SW/2|SW|-|-|0'),
      ('T10S65#SW/2', 10, 'ok|T10S65#SW/2|#SW/2|SW|-|-|0'), ('S65#SW/2', 10, 'ok|T10S65#SW/2|#SW/2|SW|-|-|0'),
      -- distincta de sudura de baza si de forma cu litera
      ('T10SW65', 10, 'ok|T10S65#SW|#SW|SW|-|-|0'), ('T10SW65B', 10, 'ok|T10S65#SWB|#SWB|SW|-|-|0'),
      -- cu traversare (aceeasi regula de pozitie ca litera din v3.1), seria S, alte serii
      ('TR10 TD14 SW65/2', 10, 'ok|T10S65#SW@TD14/2|#SW@TD14/2|SW|TD14|-|0'), ('T10S65#SW@TD14/2', 10, 'ok|T10S65#SW@TD14/2|#SW@TD14/2|SW|TD14|-|0'),
      ('T10 TD14 SW65/2', 10, 'ok|T10S65#SW@TD14/2|#SW@TD14/2|SW|TD14|-|0'), ('TD14 S5/2', 10, 'ok|T10S5@TD14/2|@TD14/2|S|TD14|-|0'),
      ('T10S65/2', 10, 'ok|T10S65/2|/2|S|-|-|0'), ('T7SSR20/2', 7, 'ok|T7S20#SR/2|#SR/2|SR|-|-|0'), ('T10SA6/1', 10, 'ok|T10S6#SA/1|#SA/1|SA|-|-|0'),
      -- remedierile raman in afara cheii; BIS / NOU pe „/k” inlocuiesc cheia „/k”
      ('T10SW65/2R', 10, 'ok|T10S65#SW/2|#SW/2|SW|-|-|1'), ('T10SW65/2R2', 10, 'ok|T10S65#SW/2|#SW/2|SW|-|-|2'), ('T10SW65 / 2 R2', 10, 'ok|T10S65#SW/2|#SW/2|SW|-|-|2'),
      ('T10SW65/2BIS', 10, 'ok|T10S65#SW/2BIS|#SW/2BIS|SW|-|T10S65#SW/2|0'), ('T10SW65/2BISR2', 10, 'ok|T10S65#SW/2BIS|#SW/2BIS|SW|-|T10S65#SW/2|2'),
      ('T10S65/2NOU', 10, 'ok|T10S65/2NOU|/2NOU|S|-|T10S65/2|0'), ('TR10 TD14 SW65/2BIS', 10, 'ok|T10S65#SW@TD14/2BIS|#SW@TD14/2BIS|SW|TD14|T10S65#SW@TD14/2|0'),
      -- v1 / v2 / v3 / v3.1 neschimbate
      ('T10SA1', 10, 'ok|T10S1#SA|#SA|SA|-|-|0'), ('T7SSR20', 7, 'ok|T7S20#SR|#SR|SR|-|-|0'), ('T3S191BIS', 3, 'ok|T3S191BIS|BIS|S|-|T3S191|0'),
      ('T10S1', 10, 'ok|T10S1||S|-|-|0'), ('GAZPET TR9 S438R2', 9, 'ok|T9S438||S|-|-|2'), ('T12S5/AR2', 12, 'ok|T12S5/A|/A|S|-|-|2'),
      ('T12S5/A1', 12, 'ok|T12S5/A1|/A1|S|-|-|0'), ('GAZPET TR10 TD14 SW1', 10, 'ok|T10S1#SW@TD14|#SW@TD14|SW|TD14|-|0'),
      -- refuzuri cu motiv explicit (nu se ghiceste)
      ('T10SW65/0', 10, 'nepotrivit|suplimentara_numar'), ('T10SW65/07', 10, 'nepotrivit|suplimentara_numar'), ('T10SW65/100', 10, 'nepotrivit|suplimentara_numar'),
      ('T10SW65/2.5', 10, 'nepotrivit|suplimentara_numar'), ('T10SW65/', 10, 'nepotrivit|suplimentara_fara_numar'),
      ('T10SW65A/2', 10, 'nepotrivit|suplimentara_litera'), ('T10SW65/2A', 10, 'nepotrivit|suplimentara_litera'), ('T10SW65BIS/2', 10, 'nepotrivit|suplimentara_litera'),
      ('T10SW65/66', 10, 'nepotrivit|suplimentara_ambigua'), ('T10SW1/2', 10, 'nepotrivit|suplimentara_ambigua'),
      ('65/2', 10, 'nepotrivit|suplimentara_format'), ('T10SW65/2/3', 10, 'nepotrivit|suplimentara_format'), ('T10SW/2', 10, 'nepotrivit|suplimentara_format'),
      ('T10SW65/2RR', 10, 'nepotrivit|remediere_ambigua'), ('T10SW65/2R1', 10, 'nepotrivit|remediere_ambigua'), ('TR10 TD0 SW65/2', 10, 'nepotrivit|td_numar'),
      ('T10SA65#SW/2', 10, 'nepotrivit|serie_ambigua'), ('SW65/2', NULL, 'nepotrivit|fara_tronson'), ('T11SW65/2', 10, 'nepotrivit|alt_tronson'),
      ('T3S191/BIS', 3, 'nepotrivit|format'), ('T12S88?1', 12, 'nepotrivit|format'),
      -- r3 (granitele de rand): „/k” se citeste DOAR pe text ASCII tiparibil cu spatii simple; sfarsit de rand / tab / NBSP (chr 160) / U+2009 (chr 8201)
      -- oriunde + „/” urmat de cifra = suplimentara_format; fara „/<cifra>” ramane motivul v3.1; spatiile simple se citesc ca inainte
      ('T10SW65' || chr(10) || '/2', 10, 'nepotrivit|suplimentara_format'), ('T10SW65/2' || chr(10) || 'R2', 10, 'nepotrivit|suplimentara_format'),
      ('SW65' || chr(160) || '/2', 10, 'nepotrivit|suplimentara_format'), (chr(9) || 'GAZPET TR10 SW65/2', 10, 'nepotrivit|suplimentara_format'),
      ('SW65' || chr(13) || chr(10) || '/2', 10, 'nepotrivit|suplimentara_format'), ('SW65 /' || chr(9) || '2', 10, 'nepotrivit|suplimentara_format'),
      ('SW65/' || chr(160) || '2', 10, 'nepotrivit|suplimentara_format'), ('SW65' || chr(8201) || '/2', 10, 'nepotrivit|suplimentara_format'),
      ('T10SW65/2' || chr(10), 10, 'nepotrivit|suplimentara_format'), ('SW65' || chr(10) || '/0', 10, 'nepotrivit|suplimentara_format'),
      ('SW65/' || chr(10), 10, 'nepotrivit|format'), ('  T10 - SW - 65 / 2  ', 10, 'ok|T10S65#SW/2|#SW/2|SW|-|-|0'),
      ('sw65/2 r2', 10, 'ok|T10S65#SW/2|#SW/2|SW|-|-|2')) x(raw, t, ast) LOOP
    n := public.fn_sud_cod_normalizeaza(r.raw, r.t);
    v_got := CASE WHEN n->>'stare' = 'ok' THEN concat_ws('|', 'ok', n->>'cheie', n->>'sufix', n->>'serie', coalesce(n->>'localizare', '-'), coalesce(n->>'inlocuieste', '-'), n->>'remediere')
                  ELSE concat_ws('|', n->>'stare', n->>'motiv') END;
    IF v_got IS DISTINCT FROM r.ast THEN RAISE EXCEPTION 't_normalizeaza FAIL: % / % = % (astepta %)', r.raw, r.t, v_got, r.ast; END IF;
  END LOOP;
  -- sudura suplimentara nu se amesteca cu sudura de baza / cu forma cu litera; alt_tronson poarta „/k” in sufix; niciun camp nou (ca v3: fara 'localizare')
  IF public.fn_sud_cod_normalizeaza('T10SW65/2', 10)->>'cheie' IN (public.fn_sud_cod_normalizeaza('T10SW65', 10)->>'cheie', public.fn_sud_cod_normalizeaza('T10SW65B', 10)->>'cheie')
     OR public.fn_sud_cod_normalizeaza('T11SW65/2', 10)->>'sufix' IS DISTINCT FROM '#SW/2'
     OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(public.fn_sud_cod_normalizeaza('T10SW65/2', 10)) k)
        IS DISTINCT FROM (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(public.fn_sud_cod_normalizeaza('T10SW65', 10)) k) THEN
    RAISE EXCEPTION 't_normalizeaza FAIL: „/k” se amesteca cu sudura de baza / litera sau iesirea are alte campuri';
  END IF;
  -- idempotenta: pentru codurile acceptate, cheia canonica recitita da aceeasi cheie, fara remediere
  SELECT string_agg(x.raw, ', ') INTO v_got
    FROM (VALUES ('T10SW65/2'), ('SW 65 / 2'), ('TR10 TD14 SW65/2'), ('T10S65/2'), ('T10SW65/2BISR2'), ('T10S65/2NOU'), ('T10SSR20/2'),
                 ('GAZPET TR10 TD14 SW1'), ('T10SA1')) x(raw)
    CROSS JOIN LATERAL (SELECT public.fn_sud_cod_normalizeaza(x.raw, 10) AS n) a
    CROSS JOIN LATERAL (SELECT public.fn_sud_cod_normalizeaza(a.n->>'cheie', 10) AS n) b
   WHERE a.n->>'stare' IS DISTINCT FROM 'ok' OR b.n->>'cheie' IS DISTINCT FROM a.n->>'cheie' OR b.n->>'remediere' IS DISTINCT FROM '0'
      OR b.n->>'localizare' IS DISTINCT FROM a.n->>'localizare' OR b.n->>'inlocuieste' IS DISTINCT FROM a.n->>'inlocuieste';
  IF v_got IS NOT NULL THEN RAISE EXCEPTION 't_normalizeaza FAIL: cheia canonica nu se reciteste identic: %', v_got; END IF;
  RAISE NOTICE 'DRY 20270132a t_normalizeaza ok (suduri suplimentare /k, v1 / v2 / v3 / v3.1 neschimbate, refuzuri)';
END $t$;

-- ── t_confirma: confirmarea scrie cheile v3.2 din normalizator; SW65/2 si SW65 sunt randuri ale unor suduri DIFERITE ──
DO $t$
DECLARE v_id bigint; v_p bigint := pg_temp.nv_id('p1'); v_t bigint := pg_temp.nv_id('t1'); n int; s text;
  randuri text := '[{"cod_raw": "GAZPET TR12 SW65", "rezultat": "respins", "data_inspectie": "2026-10-01"},
                   {"cod_raw": "GAZPET TR12 SW 65/2", "rezultat": "acceptat", "data_inspectie": "2026-10-01"},
                   {"cod_raw": "T12SW61/3R2", "rezultat": "acceptat"},
                   {"cod_raw": "TR12 TD14 SW65/2", "rezultat": "admis"},
                   {"cod_raw": "TR12 SW65/0", "rezultat": "acceptat"},
                   {"cod_raw": "GAZPET TR13 SW65/2", "rezultat": "respins"}]';
BEGIN
  PERFORM pg_temp.nv_ca('b');
  INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ('izo-ndt', v_p || '/' || v_t || '/v32.pdf', auth.uid(), auth.uid()::text);
  v_id := public.fn_sud_buletin_incarca(v_t, 'PA-UT', 'V32-1', DATE '2026-10-06', 'LAB DRY', v_p || '/' || v_t || '/v32.pdf', 'v32.pdf', repeat('f5', 32), NULL, NULL);
  INSERT INTO nv_fix VALUES ('b1', v_id);
  n := public.fn_sud_buletin_confirma(v_id, 1, randuri::jsonb);
  PERFORM pg_temp.nv_ca('a');
  SELECT string_agg(concat_ws(':', stare_cod, coalesce(motiv_cod, '-'), coalesce(cheie, '-'), coalesce(nr::text, '-'), sufix, remediere, rezultat), ',' ORDER BY ordine) INTO s
    FROM public.sud_buletin_randuri WHERE buletin_id = v_id;
  IF n <> 6 OR s IS DISTINCT FROM 'ok:-:T12S65#SW:65:#SW:0:respins,ok:-:T12S65#SW/2:65:#SW/2:0:acceptat,ok:-:T12S61#SW/3:61:#SW/3:2:acceptat,'
                                   'ok:-:T12S65#SW@TD14/2:65:#SW@TD14/2:0:acceptat,nepotrivit:suplimentara_numar:-:-::0:acceptat,nepotrivit:alt_tronson:-:-:#SW/2:0:respins' THEN
    RAISE EXCEPTION 't_confirma FAIL: randurile = % (%)', s, n;
  END IF;
  -- aceeasi cheie refacuta din (tronson_nr, nr, sufix), cum o fac ecranul / exportul / importul din dosar
  IF EXISTS (SELECT 1 FROM public.sud_buletin_randuri WHERE buletin_id = v_id AND stare_cod = 'ok' AND cheie IS DISTINCT FROM 'T' || tronson_nr || 'S' || nr || sufix) THEN
    RAISE EXCEPTION 't_confirma FAIL: cheia nu e cea refacuta din tronson + nr + sufix';
  END IF;
  RAISE NOTICE 'DRY 20270132a t_confirma ok (6 randuri: SW65 / SW65/2 distincte, SW61/3R2, TD14 SW65/2, /0 refuzat, alt tronson cu /k)';
END $t$;

-- ── t_eliminare: marcajul pe SW65/2 nu e marcajul pe SW65; sudura taiata se marcheaza cu inlocuitoarea BIS de pe „/k” ──
DO $t$
DECLARE v_t bigint := pg_temp.nv_id('t1'); v_e1 bigint; v_e2 bigint;
BEGIN
  PERFORM pg_temp.nv_ca('b');
  PERFORM pg_temp.nv_astept('t_eliminare', 'cod remediat SW65/2R', pg_temp.nv_cod(format('SELECT public.fn_sud_sudura_elimina(%s, ''T12SW65/2R'', ''refacerea'', NULL)', v_t)), '22023');
  PERFORM pg_temp.nv_astept('t_eliminare', 'k nul', pg_temp.nv_cod(format('SELECT public.fn_sud_sudura_elimina(%s, ''T12SW65/0'', ''neclar'', NULL)', v_t)), '22023');
  v_e1 := public.fn_sud_sudura_elimina(v_t, 'GAZPET TR12 SW 65/2', 'cupon', NULL);
  v_e2 := public.fn_sud_sudura_elimina(v_t, 'T12SW61/3', 'taiata pentru proba', ARRAY['T12SW61/3BIS']);
  -- SW65 (sudura de baza) se poate marca separat (cheia ei e alta decat a lui SW65/2)
  PERFORM pg_temp.nv_astept('t_eliminare', 'SW65 separat de SW65/2', pg_temp.nv_cod(format('SELECT public.fn_sud_sudura_elimina(%s, ''GAZPET TR12 SW65'', ''cupon SW65'', NULL)', v_t)), 'ok');
  PERFORM pg_temp.nv_astept('t_eliminare', 'SW65/2 de doua ori (forma canonica)', pg_temp.nv_cod(format('SELECT public.fn_sud_sudura_elimina(%s, ''T12S65#SW/2'', ''iar'', NULL)', v_t)), '23505');
  PERFORM pg_temp.nv_ca('a');
  IF (SELECT cheie FROM public.sud_suduri_eliminate WHERE id = v_e1) IS DISTINCT FROM 'T12S65#SW/2'
     OR (SELECT row(cheie, inlocuita_de) FROM public.sud_suduri_eliminate WHERE id = v_e2) IS DISTINCT FROM row('T12S61#SW/3'::text, ARRAY['T12S61#SW/3BIS']::text[]) THEN
    RAISE EXCEPTION 't_eliminare FAIL: cheile marcajelor';
  END IF;
  RAISE NOTICE 'DRY 20270132a t_eliminare ok';
END $t$;

-- ── t_coordonate: cheia cu „/k” trece CHECK-ul sud_coordonate (^T[0-9]+S[0-9]+) (ca postgres: tabelul e doar SELECT pentru clienti) ──
RESET ROLE;
DO $t$
DECLARE v_p bigint := pg_temp.nv_id('p1'); v_t bigint := pg_temp.nv_id('t1');
BEGIN
  IF (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.sud_coordonate'::regclass AND c.contype = 'c' AND pg_get_constraintdef(c.oid) LIKE '%cheie%')
       IS DISTINCT FROM 'CHECK ((cheie ~ ''^T[0-9]+S[0-9]+''::text))'
     OR NOT (public.fn_sud_cod_normalizeaza('T12SW65/2', 12)->>'cheie' ~ '^T[0-9]+S[0-9]+')
     OR NOT (public.fn_sud_cod_normalizeaza('TR12 TD14 S5/2', 12)->>'cheie' ~ '^T[0-9]+S[0-9]+') THEN
    RAISE EXCEPTION 't_coordonate FAIL: CHECK-ul cheii sau cheile v3.2';
  END IF;
  RAISE NOTICE 'DRY 20270132a t_coordonate ok (proiect %, tronson %)', v_p, v_t;
END $t$;

-- ── t_anon: fara EXECUTE pe normalizator / SELECT pe randuri ──
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
DO $t$
BEGIN
  IF auth.uid() IS NOT NULL OR current_user <> 'anon' THEN RAISE EXCEPTION 't_anon: identitate gresita'; END IF;
  PERFORM pg_temp.nv_astept('t_anon', 'SELECT', pg_temp.nv_cod('SELECT count(*) FROM public.sud_buletin_randuri'), '42501');
  PERFORM pg_temp.nv_astept('t_anon', 'EXECUTE', pg_temp.nv_cod('SELECT public.fn_sud_cod_normalizeaza(''T1SW65/2'', 1)'), '42501');
  RAISE NOTICE 'DRY 20270132a t_anon ok';
END $t$;
RESET ROLE;
DO $t$ BEGIN RAISE NOTICE 'DRY 20270132a TOTUL OK'; END $t$;
ROLLBACK;
