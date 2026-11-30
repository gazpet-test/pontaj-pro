-- REVENIRE 20270120a_izometrie_ndt_remediere. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 2000 (fără amprenta globală).
-- Scoate EXACT ce a pus migrarea: constrângerea sud_buletin_randuri_remediere_ck și coloana sud_buletin_randuri.remediere; repune fn_sud_cod_normalizeaza
--   și fn_sud_buletin_confirma cu corpurile 20270114a (aceleași semnături, ACL păstrat de CREATE OR REPLACE). Starea refăcută = 20270114a + 20270115b +
--   20270116a (12 tabele sud_ / 26 funcții fn_sud_; exportul rămâne corpul 20270116a, neatins de migrare).
-- Refuză (nimic schimbat) dacă: există rânduri cu remediere ≥ 2 (remedieri numerotate scrise cu regula nouă — normalizatorul vechi nu le poate reprezenta
--   decât ca identități fantomă; golirea / rescrierea lor e o decizie separată a proprietarului), starea nu e cea lăsată de migrare (coloana / constrângerea
--   lipsă, corpurile noi schimbate, obiecte sud_ în plus sau lipsă), porțile Izometrie nu sunt verzi.
-- Rândurile cu remediere = 1 (refacuta = true) sunt reprezentabile și în vechiul model (refacuta rămâne): nu opresc revenirea. Rândurile re-normalizate de
--   migrare din identități fantomă au remediere ≥ 2 → revenirea e refuzată cât timp există (nu se refac identitățile fantomă pe tăcute).
DO $pre$
DECLARE v_plafon text; v_n bigint;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270120a_izometrie_ndt_remediere_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270120a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN RAISE EXCEPTION '20270120a revenire: necesita READ COMMITTED'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270120a revenire: PLAFON_TRANZACTIE lipsa (cerut 2000/session: livrare_migrare.sh --plafon-tranzactie-ms 2000)';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.sud_buletin_randuri') IS NULL
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 12
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%') <> 26
     -- stratul 20270116a neatins de migrare (exportul = corpul 20270116a)
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p
          WHERE p.oid = to_regprocedure('public.fn_sud_export_inregistreaza(bigint, text, jsonb, bigint, text)')) IS DISTINCT FROM '027413e5b45bd549c4e626e1839a01ca'
     -- coloana EXACT cum a pus-o migrarea (Jakarinos r1 P2: tip, NOT NULL, DEFAULT 0, fără drepturi pe coloană) și constrângerea cu definiția EXACTĂ
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                      WHERE a.attrelid = 'public.sud_buletin_randuri'::regclass AND a.attname = 'remediere' AND NOT a.attisdropped
                        AND a.atttypid = 'smallint'::regtype AND a.attnotnull AND a.attacl IS NULL AND pg_get_expr(d.adbin, d.adrelid) = '0')
     OR (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.sud_buletin_randuri'::regclass AND c.conname = 'sud_buletin_randuri_remediere_ck' AND c.contype = 'c')
        IS DISTINCT FROM 'CHECK (((remediere >= 0) AND (remediere <= 9) AND (refacuta = (remediere > 0))))'
     OR (SELECT count(*) FROM pg_constraint c WHERE c.conrelid = 'public.sud_buletin_randuri'::regclass AND c.contype = 'c') <> 6
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p
          WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)')) IS DISTINCT FROM '0e6d9be4ce3ad2a7be23c0860e5d3e3d'
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p
          WHERE p.oid = to_regprocedure('public.fn_sud_buletin_confirma(bigint, integer, jsonb)')) IS DISTINCT FROM 'a066787a2333d60ce4188d03bcc8956d' THEN
    RAISE EXCEPTION '20270120a revenire: starea nu e cea pusa de migrare (coloana remediere smallint NOT NULL DEFAULT 0 fara ACL / constrangerea cu definitia exacta / 6 CHECK-uri / corpurile noi lipsesc ori s-au schimbat, exportul nu e cel din 20270116a, obiecte sud_ in plus sau lipsa fata de 12 tabele / 26 functii); nimic schimbat';
  END IF;
  -- L14: lock ÎNAINTEA verificării „fără date” (o confirmare scrisă între numărare și DROP COLUMN s-ar pierde); ocupat = refuz (NOWAIT)
  LOCK TABLE public.sud_buletin_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;
  SELECT count(*) INTO v_n FROM public.sud_buletin_randuri WHERE remediere >= 2;
  IF v_n > 0 THEN RAISE EXCEPTION '20270120a revenire: exista % randuri cu remediere numerotata (>= 2); revenirea nu le rescrie ca identitati fantoma (decizie separata)', v_n; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270120a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

ALTER TABLE public.sud_buletin_randuri DROP CONSTRAINT sud_buletin_randuri_remediere_ck;
ALTER TABLE public.sud_buletin_randuri DROP COLUMN remediere;

-- corpurile 20270114a, VERBATIM (proba PGlite verifică textul față de supabase/migrations/20270114a_izometrie_buletine_ndt.sql)
-- CORP_20270114A_INCEPUT
CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$
DECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := ''; v_ref boolean := false;
BEGIN
  v_s := btrim(regexp_replace(regexp_replace(upper(btrim(coalesce(p_raw, ''))), '^(?:GAZPET\s+INSTAL|GAZPET)\s+', ''), '\s+', ' ', 'g'));
  IF v_s = '' THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'gol'); END IF;
  v_m := regexp_match(v_s, '^T(?:R)?\s*-?\s*([0-9]{1,3})\s*-?\s*S\s*-?\s*([0-9]{1,5})\s*((?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
  IF v_m IS NOT NULL THEN v_t := v_m[1]::integer; v_nr := v_m[2]::integer; v_suf := coalesce(v_m[3], '');
  ELSE
    v_m := regexp_match(v_s, '^(?:S\s*-?\s*)?([0-9]{1,5})\s*((?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
    IF v_m IS NULL THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'format'); END IF;
    IF p_tronson IS NULL THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'fara_tronson'); END IF;
    v_t := p_tronson; v_nr := v_m[1]::integer; v_suf := coalesce(v_m[2], '');
  END IF;
  IF v_t <= 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'tronson'); END IF;
  IF v_nr <= 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'numar'); END IF;
  v_suf := regexp_replace(v_suf, '\s', '', 'g');
  IF right(v_suf, 1) = 'R' THEN v_ref := true; v_suf := regexp_replace(left(v_suf, length(v_suf) - 1), '/$', ''); END IF;
  IF p_tronson IS NOT NULL AND v_t <> p_tronson THEN
    RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'alt_tronson', 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref);
  END IF;
  RETURN jsonb_build_object('stare', 'ok', 'motiv', NULL, 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref,
                            'cheie', 'T' || v_t || 'S' || v_nr || v_suf);
END $f$;
CREATE OR REPLACE FUNCTION public.fn_sud_buletin_confirma(p_id bigint, p_versiune integer, p_randuri jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE b public.sud_buletine%ROWTYPE; v_tnr integer; r jsonb; v_n jsonb; v_i integer := 0; v_rez text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.sud_buletine WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'sud: buletin inexistent' USING ERRCODE = '22023'; END IF;
  IF public.fn_sud_drept(b.proiect_id, 'scriere') IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect' USING ERRCODE = '42501'; END IF;
  IF b.stare <> 'ciorna' THEN RAISE EXCEPTION 'sud: buletinul nu e ciorna (%)', b.stare USING ERRCODE = '55000'; END IF;
  IF p_versiune IS DISTINCT FROM b.versiune THEN RAISE EXCEPTION 'sud: buletinul s-a schimbat intre timp; reincarca' USING ERRCODE = '40001'; END IF;
  IF p_randuri IS NULL OR jsonb_typeof(p_randuri) <> 'array' OR jsonb_array_length(p_randuri) = 0 OR jsonb_array_length(p_randuri) > 2000 THEN
    RAISE EXCEPTION 'sud: randurile lipsesc sau sunt peste 2000' USING ERRCODE = '22023';
  END IF;
  SELECT public.fn_sud_tronson_nr(t.cod) INTO v_tnr FROM public.executie_tronsoane t WHERE t.id = b.tronson_id;
  FOR r IN SELECT x FROM jsonb_array_elements(p_randuri) x LOOP
    v_i := v_i + 1;
    IF jsonb_typeof(r) <> 'object' THEN RAISE EXCEPTION 'sud: randul % nu e obiect', v_i USING ERRCODE = '22023'; END IF;
    -- tipurile câmpurilor (conținut extern: nicio coerciție tăcută, nicio trunchiere; peste limită = refuz, L21)
    IF jsonb_typeof(r->'cod_raw') IS DISTINCT FROM 'string' OR length(r->>'cod_raw') > 80
       OR jsonb_typeof(r->'rezultat') IS DISTINCT FROM 'string'
       OR coalesce(jsonb_typeof(r->'data_inspectie'), 'null') NOT IN ('string', 'null')
       OR (jsonb_typeof(r->'data_inspectie') = 'string' AND r->>'data_inspectie' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
       OR coalesce(jsonb_typeof(r->'observatii'), 'null') NOT IN ('string', 'null') OR length(r->>'observatii') > 500
       OR EXISTS (SELECT 1 FROM unnest(ARRAY['start_mm', 'end_mm', 'lungime_mm', 'inaltime_mm', 'adancime_mm']) k
                   WHERE coalesce(jsonb_typeof(r->k), 'null') NOT IN ('number', 'null')) THEN
      RAISE EXCEPTION 'sud: randul % are campuri de alt tip sau prea lungi (cod_raw text <= 80, data AAAA-LL-ZZ, indicatii numere, observatii <= 500)', v_i
        USING ERRCODE = '22023';
    END IF;
    v_rez := lower(btrim(r->>'rezultat'));
    v_rez := CASE WHEN v_rez IN ('acceptat', 'accepted', 'admis') THEN 'acceptat' WHEN v_rez IN ('respins', 'rejected') THEN 'respins' END;
    IF v_rez IS NULL THEN RAISE EXCEPTION 'sud: randul % are rezultat necunoscut', v_i USING ERRCODE = '22023'; END IF;
    v_n := public.fn_sud_cod_normalizeaza(r->>'cod_raw', v_tnr);
    INSERT INTO public.sud_buletin_randuri (buletin_id, ordine, cod_raw, stare_cod, motiv_cod, tronson_nr, nr, sufix, refacuta, cheie, rezultat,
                                            data_inspectie, ind_start, ind_end, ind_lungime, ind_inaltime, ind_adancime, observatii)
    VALUES (b.id, v_i, r->>'cod_raw', v_n->>'stare', v_n->>'motiv',
            CASE WHEN v_n->>'stare' = 'ok' THEN (v_n->>'tronson')::integer END, CASE WHEN v_n->>'stare' = 'ok' THEN (v_n->>'nr')::integer END,
            coalesce(v_n->>'sufix', ''), coalesce((v_n->>'refacuta')::boolean, false), v_n->>'cheie', v_rez,
            (r->>'data_inspectie')::date, (r->>'start_mm')::numeric, (r->>'end_mm')::numeric, (r->>'lungime_mm')::numeric,
            (r->>'inaltime_mm')::numeric, (r->>'adancime_mm')::numeric, r->>'observatii');
  END LOOP;
  UPDATE public.sud_buletine SET stare = 'confirmat', confirmat_de = auth.uid(), confirmat_la = now(), versiune = versiune + 1 WHERE id = b.id;
  RETURN v_i;
END $f$;
-- CORP_20270114A_SFARSIT

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.sud_buletin_randuri'::regclass AND a.attname = 'remediere' AND NOT a.attisdropped)
     OR EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = 'public.sud_buletin_randuri'::regclass AND c.conname = 'sud_buletin_randuri_remediere_ck')
     OR (SELECT count(*) FROM pg_constraint c WHERE c.conrelid = 'public.sud_buletin_randuri'::regclass AND c.contype = 'c') <> 5
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 12
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%') <> 26
     OR EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_cod_normalizeaza(text, integer)', '32a362818c35312d99338496073003bb', false, 'i'),
          ('public.fn_sud_buletin_confirma(bigint, integer, jsonb)', '012ce0c9f75a9256d1e93db53195e75a', true, 'v'),
          ('public.fn_sud_export_inregistreaza(bigint, text, jsonb, bigint, text)', '027413e5b45bd549c4e626e1839a01ca', true, 'v')) a(semnatura, amprenta, definer, vol)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR p.prosecdef IS DISTINCT FROM a.definer
           OR p.provolatile IS DISTINCT FROM a.vol OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
           OR NOT has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE')
           OR has_function_privilege('service_role', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270120a revenire post: starea 20270114a + 20270115b + 20270116a nu e refacuta exact';
  END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (docs/izometrie/PORTI_REGULA.md: revenirea urmează aceeași formă)
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270120a revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270120a_izometrie_ndt_remediere_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270120a revenire: garda final invalida';
  END IF;
END $post$;
