-- Version 20270120120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   PLAFONUL EXTINS (15000 ms, doar în fereastra 21:00–06:00 Europe/Bucharest, docs/LIVRARE_L15_V2.md §9): aceeași amprentă globală L15 v2 ca la
--   20270114a / 20270115b, a cărei probă cu ROLLBACK pe producție a depășit plafonul standard de 5000 ms.
--   supabase/migrations/20270120a_izometrie_ndt_remediere.l15.tsv (manifestul îl generează coordonatorul pe clonă, docs/LIVRARE_L15_V2.md §5).
--   Numărul: 20270116a (#1224, în main, APLICATĂ pe producție 30.11.2026), 20270117a (S1, #1228, alt branch), 20270118a / 20270119a pe main → 20270120a.
--   Se aplică DUPĂ 20270116a (o cere exact: 12 tabele sud_ / 26 funcții fn_sud_). Ordinea față de 20270117a nu e impusă: 20270117a nu adaugă obiecte
--   sud_ și acceptă ambele corpuri ale normalizatorului (v1 20270114a / v2 de aici).
-- 20270120a_izometrie_ndt_remediere — Izometrie, buletine NDT: remedierea NUMEROTATĂ a sudurii (spec CTC v1.3, decizia D1, 30.11.2026).
--   Exemplu real (T9, PAUT 362/2026): „GAZPET TR9 S438” respinsă → „S438R” respinsă → „S438R2” admisă. Regula: R, R2, R3… = remedieri succesive ale
--   ACELEIAȘI suduri (cheia fără sufix), cu numărul remedierii păstrat; nu sudură nouă, nu indicativ necitit. Azi normalizatorul (20270114a) ia „R2”
--   drept sufix de cod: „T9S438R2” ar fi ALTĂ sudură, cu refacuta = false (identitate fantomă). Până la această migrare ecranul de import (PR #1237)
--   refuză să încarce astfel de rânduri.
-- Ce face:
--   * fn_sud_cod_normalizeaza: CREATE OR REPLACE, aceeași semnătură, IMMUTABLE, aceeași regulă + sufixul „R<cifră>” la final: R2…R9 → refacuta = true,
--     remediere = cifra, sufixul rămâne fără „R<cifră>” (și fără „/” rămas); „R” simplu → remediere = 1 (ca până acum). R0 / R1 nu există în convenția
--     laboratorului (prima remediere e „R”) → stare 'nepotrivit', motiv 'remediere_ambigua' (nu se ghicește). Ieșirea primește cheia 'remediere' (0 fără).
--   * sud_buletin_randuri.remediere smallint NOT NULL DEFAULT 0 + CHECK sud_buletin_randuri_remediere_ck (0..9 și refacuta = (remediere > 0)); backfill:
--     refacuta → 1; rândurile cu sufix „R<cifră>” (identități fantomă scrise de normalizatorul vechi) se RE-NORMALIZEAZĂ cu funcția nouă (L14: markerii legacy
--     înlocuiți), din cod_raw + tronsonul buletinului, pe toate coloanele derivate (stare_cod, motiv_cod, tronson_nr, nr, sufix, refacuta, remediere, cheie).
--   * fn_sud_buletin_confirma: CREATE OR REPLACE, același corp ca 20270114a + coloana remediere la INSERT (din normalizator).
--   Neschimbate: fn_sud_sudura_elimina (refuză codul refăcut, deci și R2), drepturile (CREATE OR REPLACE păstrează ACL), politicile, celelalte 24 de funcții
--   (inclusiv fn_sud_export_inregistreaza cu corpul 20270116a și cele 11 funcții noi ale 20270116a).
-- Preflight pe date (L14): rânduri cu sufix „R0” / „R1” = refuz (decizie umană, nu re-normalizare automată); numărul rândurilor re-normalizate se anunță.
-- Identitate: niciun apel de client aici; scrierile rămân în funcțiile DEFINER cu auth.uid() (neschimbate). Concurență (L06 / L01, Jakarinos r1 P1):
--   $pre$ ia ÎNTÂI LOCK TABLE sud_buletin_randuri ACCESS EXCLUSIVE NOWAIT (ocupat = 55P03, nimic schimbat), ținut până la COMMIT, și abia APOI numără
--   rândurile „R0 / R1” / „R<cifră>” pe date: nicio confirmare nu poate comite un rând între numărare și backfill. ALTER TABLE găsește lock-ul deja
--   ținut. Nicio altă tabelă nu e scrisă.
-- Revenire: supabase/revenire/20270120a_izometrie_ndt_remediere_ROLLBACK.sql (refuză dacă există rânduri cu remediere ≥ 2; repune corpurile 20270114a).
-- Probe: scripts/pglite/test_izometrie_ndt_remediere_local.mjs (pe 20270114a + 20270115b + 20270116a aplicate); paritatea replicilor:
--   scripts/pglite/test_ndt_import_cod_local.mjs.
DO $pre$
DECLARE v_plafon text; v_n bigint; v_r bigint;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270120a_izometrie_ndt_remediere:' || txid_current() THEN
    RAISE EXCEPTION '20270120a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270120a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270120a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270120a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270120a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270120a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.sud_buletine') IS NULL OR to_regclass('public.sud_buletin_randuri') IS NULL OR to_regclass('public.executie_tronsoane') IS NULL
     OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION '20270120a: dependente lipsa (sud_buletine, sud_buletin_randuri, executie_tronsoane, auth.uid)';
  END IF;
  -- 20270114a + 20270115b + 20270116a aplicate EXACT (producția de după 30.11.2026): cele 12 tabele sud_ (7 din 20270114a / 20270115b + 5 din 20270116a),
  -- 26 funcții fn_sud_ (15 + 11), bucket-ul izo-sud-doc, nimic în plus; corpurile pe care se sprijină / pe care le înlocuiește această migrare = cele
  -- revizuite (md5 pe prosrc fără CR; exportul = corpul 20270116a, ajutătoarele 20270116a fără EXECUTE pentru clienți) + DEFINER / volatilitate,
  -- calea, proprietarul, EXECUTE-ul clienților
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN
        ('sud_metode_proiect', 'sud_buletine', 'sud_buletin_randuri', 'sud_suduri_eliminate', 'sud_export_deblocari', 'sud_exporturi', 'sud_citiri',
         'sud_coordonate_incarcari', 'sud_coordonate', 'sud_clase_surse', 'sud_clase_interval', 'sud_pachete_subcontractor')) <> 12
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 12
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%') <> 26
     OR NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'izo-sud-doc') THEN
    RAISE EXCEPTION '20270120a: starea 20270114a + 20270115b + 20270116a lipseste sau are obiecte sud_ in plus (reaplicare?)';
  END IF;
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_cod_normalizeaza(text, integer)', '32a362818c35312d99338496073003bb', false, 'i', true),
          ('public.fn_sud_buletin_confirma(bigint, integer, jsonb)', '012ce0c9f75a9256d1e93db53195e75a', true, 'v', true),
          ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349', true, 's', true),
          ('public.fn_sud_tronson_nr(text)', '98b53b0b9a5285bf189e7f4dec9c0d5e', false, 'i', true),
          ('public.fn_sud_export_inregistreaza(bigint, text, jsonb, bigint, text)', '027413e5b45bd549c4e626e1839a01ca', true, 'v', true),
          ('public.fn_sud_doc_fisier_ok(bigint, bigint, text)', 'ae5a46b64a8d9a7e120a33c9e37c23b1', false, 's', false),
          ('public.fn_sud_coord_rand_valid(jsonb)', 'bab05a3c083e0e57c3f070f25faaf20a', false, 'i', false),
          ('public.fn_sud_clasa_interval_valid(jsonb)', 'bb8a5970eaf43038287d670a000bcbab', false, 'i', false)) a(semnatura, amprenta, definer, vol, cu_auth)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
           OR p.prosecdef IS DISTINCT FROM a.definer OR p.provolatile IS DISTINCT FROM a.vol
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')
           OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.cu_auth) THEN
    RAISE EXCEPTION '20270120a: normalizatorul / confirmarea / fn_sud_drept / fn_sud_tronson_nr / fn_sud_export_inregistreaza / ajutatoarele 20270116a nu sunt cele din 20270114a + 20270115b + 20270116a';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.sud_buletin_randuri'::regclass AND a.attname = 'remediere' AND NOT a.attisdropped)
     OR to_regclass('public.sud_buletin_randuri_remediere_ck') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.sud_buletin_randuri'::regclass AND conname = 'sud_buletin_randuri_remediere_ck') THEN
    RAISE EXCEPTION '20270120a: coloana / constrangerea remediere exista deja (reaplicare?)';
  END IF;
  -- coloanele citite / scrise de backfill, cu tipurile pe care se sprijină re-normalizarea
  IF EXISTS (SELECT 1 FROM (VALUES ('sud_buletin_randuri', 'cod_raw', 'text'), ('sud_buletin_randuri', 'stare_cod', 'text'), ('sud_buletin_randuri', 'motiv_cod', 'text'),
                                   ('sud_buletin_randuri', 'tronson_nr', 'integer'), ('sud_buletin_randuri', 'nr', 'integer'), ('sud_buletin_randuri', 'sufix', 'text'),
                                   ('sud_buletin_randuri', 'refacuta', 'boolean'), ('sud_buletin_randuri', 'cheie', 'text'), ('sud_buletin_randuri', 'buletin_id', 'bigint'),
                                   ('sud_buletine', 'tronson_id', 'bigint'), ('executie_tronsoane', 'cod', 'text')) c(t, col, tip)
              WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = c.t AND i.column_name = c.col AND i.data_type = c.tip)) THEN
    RAISE EXCEPTION '20270120a: coloanele citite de backfill lipsesc sau au alt tip (sud_buletin_randuri / sud_buletine / executie_tronsoane)';
  END IF;
  -- L01 / L06: lock-ul ÎNAINTEA verificării pe date, ținut până la COMMIT (o confirmare comisă între numărare și ALTER TABLE ar scrie un rând
  -- „R1” pe care backfill-ul l-ar re-normaliza automat în 'remediere_ambigua', fără decizie umană); ocupat = 55P03, nimic schimbat
  LOCK TABLE public.sud_buletin_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270120a: lock la % ms de la BEGIN (1 incercari, NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  -- preflight pe datele live (L14): „R0” / „R1” la finalul sufixului nu sunt în convenție (prima remediere e „R”) → funcția nouă le-ar refuza; un rând
  -- deja scris așa e o decizie umană (corectarea buletinului), nu o re-normalizare pe tăcute
  SELECT count(*) INTO v_n FROM public.sud_buletin_randuri WHERE sufix ~ 'R[01]$';
  IF v_n > 0 THEN RAISE EXCEPTION '20270120a: % randuri au sufixul „R0” / „R1” (ambiguu); se corecteaza buletinele intai; nimic schimbat', v_n; END IF;
  SELECT count(*) INTO v_r FROM public.sud_buletin_randuri WHERE sufix ~ 'R[2-9]$';
  RAISE NOTICE '20270120a: % randuri cu sufix „R<cifra>” se re-normalizeaza (identitati fantomă ale normalizatorului vechi)', v_r;
  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN RAISE EXCEPTION '20270120a: portile Izometrie (fn_izo_porti_lipsa) lipsesc'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270120a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- ─────────── 1. normalizatorul (înlocuit): + remedierea numerotată ───────────
-- regula legacy din 20270114a (fn_izo_sudura_normalizeaza E4b / src/lib/izoSudura.js: R final = refacere) + sufixul „R<cifră>” (D1 v1.3); cheia în forma
-- ERP-ului: T<tronson>S<nr><sufix>, aceeași pentru sudura originală și pentru fiecare remediere a ei
CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$
DECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := ''; v_ref boolean := false; v_rem integer := 0;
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
  v_m := regexp_match(v_suf, '^(.*)R([0-9])$');
  IF v_m IS NOT NULL THEN
    -- remediere NUMEROTATA: R2..R9 = a n-a remediere a aceleiasi suduri; R0 / R1 nu sunt in conventie (prima remediere e „R”) → ambiguu, refuz
    IF v_m[2] IN ('0', '1') THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'remediere_ambigua'); END IF;
    v_rem := v_m[2]::integer; v_ref := true; v_suf := regexp_replace(v_m[1], '/$', '');
  ELSIF right(v_suf, 1) = 'R' THEN v_rem := 1; v_ref := true; v_suf := regexp_replace(left(v_suf, length(v_suf) - 1), '/$', '');
  END IF;
  IF p_tronson IS NOT NULL AND v_t <> p_tronson THEN
    RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'alt_tronson', 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref, 'remediere', v_rem);
  END IF;
  RETURN jsonb_build_object('stare', 'ok', 'motiv', NULL, 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref, 'remediere', v_rem,
                            'cheie', 'T' || v_t || 'S' || v_nr || v_suf);
END $f$;

-- ─────────── 2. coloana remediere + backfill + CHECK ───────────
ALTER TABLE public.sud_buletin_randuri ADD COLUMN remediere smallint NOT NULL DEFAULT 0;
UPDATE public.sud_buletin_randuri SET remediere = 1 WHERE refacuta;
-- rândurile cu sufix „R<cifră>” (scrise de normalizatorul vechi ca sufix de cod): re-normalizate cu funcția nouă, din cod_raw + tronsonul buletinului,
-- pe TOATE coloanele derivate (aceeași atribuire ca în fn_sud_buletin_confirma); „R0” / „R1” sunt excluse de preflight (refuz)
UPDATE public.sud_buletin_randuri r
   SET stare_cod = x.n->>'stare', motiv_cod = x.n->>'motiv',
       tronson_nr = CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'tronson')::integer END, nr = CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'nr')::integer END,
       sufix = coalesce(x.n->>'sufix', ''), refacuta = coalesce((x.n->>'refacuta')::boolean, false), remediere = coalesce((x.n->>'remediere')::integer, 0),
       cheie = x.n->>'cheie'
  FROM (SELECT r2.id, public.fn_sud_cod_normalizeaza(r2.cod_raw, public.fn_sud_tronson_nr(t.cod)) AS n
          FROM public.sud_buletin_randuri r2
          JOIN public.sud_buletine b ON b.id = r2.buletin_id
          JOIN public.executie_tronsoane t ON t.id = b.tronson_id
         WHERE r2.sufix ~ 'R[0-9]$') x
 WHERE x.id = r.id;
ALTER TABLE public.sud_buletin_randuri ADD CONSTRAINT sud_buletin_randuri_remediere_ck CHECK (remediere >= 0 AND remediere <= 9 AND refacuta = (remediere > 0));

-- ─────────── 3. confirmarea (înlocuită): același corp ca 20270114a + coloana remediere ───────────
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
    INSERT INTO public.sud_buletin_randuri (buletin_id, ordine, cod_raw, stare_cod, motiv_cod, tronson_nr, nr, sufix, refacuta, remediere, cheie, rezultat,
                                            data_inspectie, ind_start, ind_end, ind_lungime, ind_inaltime, ind_adancime, observatii)
    VALUES (b.id, v_i, r->>'cod_raw', v_n->>'stare', v_n->>'motiv',
            CASE WHEN v_n->>'stare' = 'ok' THEN (v_n->>'tronson')::integer END, CASE WHEN v_n->>'stare' = 'ok' THEN (v_n->>'nr')::integer END,
            coalesce(v_n->>'sufix', ''), coalesce((v_n->>'refacuta')::boolean, false), coalesce((v_n->>'remediere')::integer, 0), v_n->>'cheie', v_rez,
            (r->>'data_inspectie')::date, (r->>'start_mm')::numeric, (r->>'end_mm')::numeric, (r->>'lungime_mm')::numeric,
            (r->>'inaltime_mm')::numeric, (r->>'adancime_mm')::numeric, r->>'observatii');
  END LOOP;
  UPDATE public.sud_buletine SET stare = 'confirmat', confirmat_de = auth.uid(), confirmat_la = now(), versiune = versiune + 1 WHERE id = b.id;
  RETURN v_i;
END $f$;

-- ─────────── postcondiții ───────────
DO $post$
DECLARE v_rau text; v_n bigint;
BEGIN
  -- tabelele sud_: 12, RLS activ, nefortat, doar SELECT pentru authenticated / service_role (neschimbate)
  SELECT string_agg(c.relname || ':' || coalesce(a.d, '-'), '; ') INTO v_rau
    FROM pg_class c LEFT JOIN LATERAL (
      SELECT string_agg(x.d, ',' ORDER BY x.d) d FROM (
        SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || '=' || e.privilege_type AS d
          FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e WHERE e.grantee <> c.relowner) x) a ON true
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%'
     AND (NOT c.relrowsecurity OR c.relforcerowsecurity OR a.d IS DISTINCT FROM 'authenticated=SELECT,service_role=SELECT');
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270120a post: drepturile tabelelor sud_: %', v_rau; END IF;
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 12 THEN
    RAISE EXCEPTION '20270120a post: numarul tabelelor sud_';
  END IF;
  -- coloana: smallint NOT NULL DEFAULT 0, fără drepturi pe coloană; constrângerea EXACTĂ (deparsată)
  IF NOT EXISTS (SELECT 1 FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                  WHERE a.attrelid = 'public.sud_buletin_randuri'::regclass AND a.attname = 'remediere' AND NOT a.attisdropped
                    AND a.atttypid = 'smallint'::regtype AND a.attnotnull AND a.attacl IS NULL AND pg_get_expr(d.adbin, d.adrelid) = '0') THEN
    RAISE EXCEPTION '20270120a post: coloana sud_buletin_randuri.remediere nu e smallint NOT NULL DEFAULT 0 fara drepturi pe coloana';
  END IF;
  IF (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.sud_buletin_randuri'::regclass AND c.conname = 'sud_buletin_randuri_remediere_ck' AND c.contype = 'c')
     IS DISTINCT FROM 'CHECK (((remediere >= 0) AND (remediere <= 9) AND (refacuta = (remediere > 0))))' THEN
    RAISE EXCEPTION '20270120a post: constrangerea sud_buletin_randuri_remediere_ck lipseste sau are alta definitie';
  END IF;
  IF (SELECT count(*) FROM pg_constraint c WHERE c.conrelid = 'public.sud_buletin_randuri'::regclass AND c.contype = 'c') <> 6 THEN
    RAISE EXCEPTION '20270120a post: numarul constrangerilor CHECK pe sud_buletin_randuri (asteptat 6: 4 pe coloane + cheie_ck din 20270114a + remediere_ck)';
  END IF;
  -- datele: niciun sufix „R<cifră>” rămas, refacuta = (remediere > 0) peste tot (și CHECK-ul o cere; aici și pentru rândurile vechi)
  SELECT count(*) INTO v_n FROM public.sud_buletin_randuri WHERE sufix ~ 'R[0-9]$' OR refacuta IS DISTINCT FROM (remediere > 0) OR remediere < 0 OR remediere > 9;
  IF v_n > 0 THEN RAISE EXCEPTION '20270120a post: % randuri cu sufix „R<cifra>” ramas sau refacuta <> (remediere > 0)', v_n; END IF;
  -- lock-ul din $pre$ e încă ținut de această tranzacție (L01: nimic nu s-a putut strecura între preflight și backfill)
  IF NOT EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = 'public.sud_buletin_randuri'::regclass AND l.pid = pg_backend_pid()
                   AND l.mode = 'AccessExclusiveLock' AND l.granted) THEN
    RAISE EXCEPTION '20270120a post: lock-ul ACCESS EXCLUSIVE pe sud_buletin_randuri nu mai e tinut de tranzactia livrarii';
  END IF;
  -- funcțiile fn_sud_: 26; DEFINER toate în afara celor pure / ajutătoare (normalizator, tronson, validarea citirii, cele 3 ajutătoare 20270116a);
  -- cale sigură; proprietar postgres; fără EXECUTE pentru anon / PUBLIC / service_role; EXECUTE pentru authenticated pe toate, în afara celor 3
  -- ajutătoare 20270116a (chemate doar din funcțiile DEFINER); cele două înlocuite = corpurile acestei migrări, exportul = corpul 20270116a (neatins)
  SELECT string_agg(p.proname, ', ') INTO v_rau FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%'
     AND (p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) <> 'postgres'
          OR p.prosecdef <> (p.proname NOT IN ('fn_sud_cod_normalizeaza', 'fn_sud_tronson_nr', 'fn_sud_citire_valida', 'fn_sud_doc_fisier_ok',
                                                'fn_sud_coord_rand_valid', 'fn_sud_clasa_interval_valid'))
          OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
             <> (p.proname NOT IN ('fn_sud_doc_fisier_ok', 'fn_sud_coord_rand_valid', 'fn_sud_clasa_interval_valid'))
          OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e
                      WHERE e.grantee = 0 OR e.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'service_role'))));
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270120a post: functiile fn_sud_: %', v_rau; END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%') <> 26 THEN
    RAISE EXCEPTION '20270120a post: numarul functiilor fn_sud_';
  END IF;
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_cod_normalizeaza(text, integer)', '0e6d9be4ce3ad2a7be23c0860e5d3e3d', 'i'),
          ('public.fn_sud_buletin_confirma(bigint, integer, jsonb)', 'a066787a2333d60ce4188d03bcc8956d', 'v'),
          ('public.fn_sud_export_inregistreaza(bigint, text, jsonb, bigint, text)', '027413e5b45bd549c4e626e1839a01ca', 'v')) a(semnatura, amprenta, vol)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR p.provolatile IS DISTINCT FROM a.vol) THEN
    RAISE EXCEPTION '20270120a post: corpurile noi (normalizator / confirmare) nu sunt cele din aceasta migrare sau exportul nu mai e cel din 20270116a';
  END IF;
  -- normalizatorul: cazurile de bază ale regulii noi (setul complet e în proba PGlite + cazuri_cod_sql.json)
  IF public.fn_sud_cod_normalizeaza('GAZPET TR9 S438R2', 9) IS DISTINCT FROM
       '{"nr": 438, "cheie": "T9S438", "motiv": null, "stare": "ok", "sufix": "", "tronson": 9, "refacuta": true, "remediere": 2}'::jsonb
     OR public.fn_sud_cod_normalizeaza('GAZPET TR12 S126R', 12) IS DISTINCT FROM
       '{"nr": 126, "cheie": "T12S126", "motiv": null, "stare": "ok", "sufix": "", "tronson": 12, "refacuta": true, "remediere": 1}'::jsonb
     OR public.fn_sud_cod_normalizeaza('T17S50A', 17) IS DISTINCT FROM
       '{"nr": 50, "cheie": "T17S50A", "motiv": null, "stare": "ok", "sufix": "A", "tronson": 17, "refacuta": false, "remediere": 0}'::jsonb
     OR public.fn_sud_cod_normalizeaza('T12S5/AR3', 12)->>'cheie' IS DISTINCT FROM 'T12S5/A'
     OR (public.fn_sud_cod_normalizeaza('T12S5/AR3', 12)->>'remediere')::integer IS DISTINCT FROM 3
     OR public.fn_sud_cod_normalizeaza('T12S438R1', 12)->>'motiv' IS DISTINCT FROM 'remediere_ambigua'
     OR public.fn_sud_cod_normalizeaza('T12S438R0', 12)->>'stare' IS DISTINCT FROM 'nepotrivit'
     OR public.fn_sud_cod_normalizeaza('T12S88?1', 12)->>'stare' IS DISTINCT FROM 'nepotrivit'
     OR public.fn_sud_cod_normalizeaza('GAZPET TR13 S5R2', 12)->>'motiv' IS DISTINCT FROM 'alt_tronson'
     OR (public.fn_sud_cod_normalizeaza('GAZPET TR13 S5R2', 12)->>'remediere')::integer IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION '20270120a post: normalizatorul nu da rezultatele asteptate pe cazurile de baza';
  END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (docs/izometrie/PORTI_REGULA.md); amprentele nu se schimbă (nimic izo_),
  -- deci ștampilele recalculate ies identice
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270120a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270120a_izometrie_ndt_remediere:' || txid_current() THEN
    RAISE EXCEPTION '20270120a: garda final invalida';
  END IF;
  RAISE NOTICE '20270120a: sfarsit la % ms de la BEGIN, lock-uri puternice tinute de % ms', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
