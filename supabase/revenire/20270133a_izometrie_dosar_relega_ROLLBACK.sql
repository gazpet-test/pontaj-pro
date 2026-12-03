-- REVENIRE 20270133a_izometrie_dosar_relega. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 2000 (fără amprenta globală).
-- Scoate EXACT ce a pus migrarea: fn_izo_dosar_relega, fn_izo_dosar_relega_plan, fn_izo_dosar_reconciliaza, tabelul izo_dosar_relegari (cu politica,
-- trigger-ele, secvența și indexul lui) și repune corpul 20270117a al lui fn_izo_dosar_plan VERBATIM (CREATE OR REPLACE: proprietarul și ACL-ul rămân).
-- Refuză (nimic schimbat) dacă: există vreun rând în izo_dosar_relegari (urma re-legărilor nu se pierde pe tăcute — golirea ei e o decizie separată a
--   proprietarului), lipsește vreun obiect al migrării sau există obiecte fn_izo_dosar_ / izo_dosar_ în plus, corpurile nu sunt cele din migrare, un obiect
--   străin depinde de tabelul nou, porțile Izometrie nu sunt verzi.
-- Legăturile refăcute în izo_dosar_suduri RĂMÂN (sunt cele pe care le-ar calcula și un import nou; revenirea nu rescrie date).
DO $pre$
DECLARE v_n bigint; v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270133a_izometrie_dosar_relega_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270133a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN RAISE EXCEPTION '20270133a revenire: necesita READ COMMITTED'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270133a revenire: PLAFON_TRANZACTIE lipsa (cerut 2000/session: livrare_migrare.sh --plafon-tranzactie-ms 2000)';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  -- porțile Izometrie verzi ÎNAINTEA oricărei verificări care numește obiecte izo (PORTI_REGULA, PRE)
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270133a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
  -- starea EXACTĂ pusă de migrare: 8 funcții fn_izo_dosar_ (corpurile din migrare + cele 20270117a neatinse), 4 tabele izo_dosar_, nimic în plus
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_izo\_dosar\_%') <> 8
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'izo\_dosar\_%' AND c.relkind IN ('r', 'v', 'm', 'p', 'f')) <> 4
     OR to_regclass('public.izo_dosar_relegari') IS NULL
     OR EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_izo_dosar_plan(bigint, bigint, jsonb)', 'bb8002b831a3a252b61fcfe59a884e15', 'postgres', true),
          ('public.fn_izo_dosar_reconciliaza(bigint, bigint, integer, text, text, numeric, numeric)', '23d322074b624a58dd278cfb0e3d2057', 'postgres', false),
          ('public.fn_izo_dosar_relega_plan(bigint, bigint)', '5fb0864d6803131ace7670ecd69768a0', 'postgres', true),
          ('public.fn_izo_dosar_relega(bigint, bigint, text, text)', '210e81cdabc76793d5c9623d45757dc3', 'postgres', true),
          ('public.fn_izo_dosar_blocheaza(bigint, bigint)', '41acf1c1455a9ae1d4cbccf5f004e59c', 'postgres', true),
          ('public.fn_izo_dosar_aplica(bigint, bigint, text, jsonb, text, text)', 'd13665e554485daa7393c4ca3ac609bf', 'izo_montaj_writer', true),
          ('public.fn_izo_dosar_garda()', '33e8b00fd280b28cea37ebdf92620b31', 'postgres', false),
          ('public.fn_izo_dosar_imuabil()', 'bcd93862f4aeae17151af9fe3f77d0a9', 'postgres', false)) a(semnatura, amprenta, proprietar, definer)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM a.proprietar OR p.prosecdef IS DISTINCT FROM a.definer) THEN
    RAISE EXCEPTION '20270133a revenire: starea nu e cea pusa de migrare (functii / tabele lipsa, in plus sau cu alt corp); nimic schimbat';
  END IF;
  -- nimic străin nu depinde de tabelul nou (vederi, FK-uri spre el, alte tabele) — DROP TABLE nu trebuie să ia nimic cu el
  IF EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite w ON w.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
              WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = 'public.izo_dosar_relegari'::regclass)
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.confrelid = 'public.izo_dosar_relegari'::regclass AND k.conrelid <> 'public.izo_dosar_relegari'::regclass) THEN
    RAISE EXCEPTION '20270133a revenire: un obiect strain depinde de izo_dosar_relegari';
  END IF;
  -- L14: lock ÎNAINTEA verificării „fără date”; ocupat = refuz (NOWAIT). O re-legare în curs nu-și poate scrie rândul de urmă cât ținem lock-ul (și pică
  -- la COMMIT-ul nostru, cu tot cu scrierile ei: totul-sau-nimic)
  LOCK TABLE public.izo_dosar_relegari IN ACCESS EXCLUSIVE MODE NOWAIT;
  SELECT count(*) INTO v_n FROM public.izo_dosar_relegari;
  IF v_n > 0 THEN RAISE EXCEPTION '20270133a revenire: exista % re-legari inregistrate (izo_dosar_relegari); revenirea nu sterge urma (decizie separata)', v_n; END IF;
END $pre$;

DROP FUNCTION public.fn_izo_dosar_relega(bigint, bigint, text, text);
DROP FUNCTION public.fn_izo_dosar_relega_plan(bigint, bigint);
-- corpul 20270117a, VERBATIM (aceeași semnătură, DEFINER, STABLE; proprietarul și ACL-ul rămân la CREATE OR REPLACE)
CREATE OR REPLACE FUNCTION public.fn_izo_dosar_plan(p_proiect bigint, p_tronson bigint, p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  -- toleranța km schemă ↔ pachet (metri): poz_km_m e întreg, documentele au centimetri; 1,00 m = ok, 1,01 m = avertisment
  c_km_toleranta_m CONSTANT numeric := 1.00;
  v_tnr integer; v_tcod text; v_ttext integer; v_bloc jsonb := '[]'; v_avert jsonb := '[]'; v_rand jsonb := '[]';
  r jsonb; v_i integer := 0; v_n jsonb; v_cheie text; v_nr integer; v_suf text; v_ref boolean; v_rem integer; v_rac integer := 0;
  v_serie text; v_canon text; v_teava bigint; v_tn integer; v_tcod_pachet text; v_poz_km integer; v_bucata bigint; v_bn integer; v_leg text;
  v_km numeric; v_lung numeric; v_data date; v_poanson text; v_sarja text; v_cod_pachet text;
  v_existent record; v_op text; v_schimbari text[]; v_dup text;
  v_chei text[] := '{}'; v_disp jsonb := '[]'; v_ad integer := 0; v_mod integer := 0; v_nes integer := 0; v_ner integer := 0;
  v_rez jsonb; v_stare jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'izo_dosar: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT t.cod INTO v_tcod FROM public.executie_tronsoane t WHERE t.id = p_tronson AND t.proiect_id = p_proiect;
  IF v_tcod IS NULL THEN RAISE EXCEPTION 'izo_dosar: tronsonul nu e al proiectului sau nu exista' USING ERRCODE = '22023'; END IF;
  IF public.fn_sud_drept(p_proiect, 'scriere') IS NOT TRUE THEN RAISE EXCEPTION 'izo_dosar: doar managerul de proiect importa suduri din dosar' USING ERRCODE = '42501'; END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 4000000
     OR jsonb_typeof(p_payload->'format') IS DISTINCT FROM 'string' OR p_payload->>'format' NOT IN ('centralizator_intern', 'centralizator_dwg')
     OR jsonb_typeof(p_payload->'fisier') IS DISTINCT FROM 'string' OR btrim(p_payload->>'fisier') = '' OR length(p_payload->>'fisier') > 300
     OR jsonb_typeof(p_payload->'foaie') IS DISTINCT FROM 'string' OR btrim(p_payload->>'foaie') = '' OR length(p_payload->>'foaie') > 200
     OR jsonb_typeof(p_payload->'fisier_sha256') IS DISTINCT FROM 'string' OR (p_payload->>'fisier_sha256') !~ '^[0-9a-f]{64}$'
     OR coalesce(jsonb_typeof(p_payload->'tronson_text'), 'null') NOT IN ('string', 'null') OR length(p_payload->>'tronson_text') > 40
     OR jsonb_typeof(p_payload->'randuri') IS DISTINCT FROM 'array' OR jsonb_array_length(p_payload->'randuri') NOT BETWEEN 1 AND 5000 THEN
    RAISE EXCEPTION 'izo_dosar: payload invalid (format, fisier, foaie, fisier_sha256 hex, tronson_text, randuri 1..5000)' USING ERRCODE = '22023';
  END IF;
  v_tnr := public.fn_sud_tronson_nr(v_tcod);
  IF v_tnr IS NULL THEN
    v_bloc := v_bloc || jsonb_build_object('cod', 'tronson_fara_numar', 'detaliu', 'codul tronsonului din ERP nu are numar: ' || v_tcod);
  END IF;
  -- validarea 1 (spec §5): tronsonul scris în fișier = tronsonul ales (prinde foaia copiată de la alt tronson)
  v_ttext := public.fn_sud_tronson_nr(p_payload->>'tronson_text');
  IF v_ttext IS NULL THEN
    v_bloc := v_bloc || jsonb_build_object('cod', 'tronson_fisier_lipsa', 'detaliu', 'fisierul nu spune carui tronson ii apartine');
  ELSIF v_tnr IS NOT NULL AND v_ttext <> v_tnr THEN
    v_bloc := v_bloc || jsonb_build_object('cod', 'tronson_fisier_diferit', 'detaliu', format('fisierul este al tronsonului %s, ales %s', v_ttext, v_tnr));
  END IF;
  FOR r IN SELECT x FROM jsonb_array_elements(p_payload->'randuri') x LOOP
    v_i := v_i + 1;
    -- rand: întreg 1..1000000 (același interval ca CHECK-ul izo_dosar_suduri_rand_ck; refuz aici, nu la scriere)
    IF jsonb_typeof(r) <> 'object' OR jsonb_typeof(r->'rand') IS DISTINCT FROM 'number' OR (r->>'rand') !~ '^([1-9][0-9]{0,5}|1000000)$'
       OR jsonb_typeof(r->'indicativ') IS DISTINCT FROM 'string' OR btrim(r->>'indicativ') = '' OR length(r->>'indicativ') > 80
       OR coalesce(jsonb_typeof(r->'serie'), 'null') NOT IN ('string', 'null') OR length(r->>'serie') > 60
       OR coalesce(jsonb_typeof(r->'sarja'), 'null') NOT IN ('string', 'null') OR length(r->>'sarja') > 60
       OR coalesce(jsonb_typeof(r->'lungime_m'), 'null') NOT IN ('number', 'null')
       OR coalesce(jsonb_typeof(r->'poanson'), 'null') NOT IN ('string', 'null') OR length(r->>'poanson') > 200
       OR coalesce(jsonb_typeof(r->'km_m'), 'null') NOT IN ('number', 'null')
       OR coalesce(jsonb_typeof(r->'data_sudura'), 'null') NOT IN ('string', 'null')
       OR (jsonb_typeof(r->'data_sudura') = 'string' AND (r->>'data_sudura') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') THEN
      RAISE EXCEPTION 'izo_dosar: randul % are campuri de alt tip sau prea lungi (rand intreg 1..1000000, indicativ text <= 80, serie / sarja <= 60, lungime_m / km_m numere, poanson <= 200, data AAAA-LL-ZZ)', v_i
        USING ERRCODE = '22023';
    END IF;
    v_km := (r->>'km_m')::numeric; v_lung := (r->>'lungime_m')::numeric;
    IF v_km IS NOT NULL AND (v_km < 0 OR v_km > 10000000 OR v_km <> round(v_km, 2)) THEN
      RAISE EXCEPTION 'izo_dosar: randul %: km_m nereprezentabil (0..10000000, cel mult 2 zecimale)', v_i USING ERRCODE = '22023';
    END IF;
    IF v_lung IS NOT NULL AND (v_lung < 0 OR v_lung > 100 OR v_lung <> round(v_lung, 2)) THEN
      RAISE EXCEPTION 'izo_dosar: randul %: lungime_m nereprezentabila (0..100 m, cel mult 2 zecimale)', v_i USING ERRCODE = '22023';
    END IF;
    v_data := (r->>'data_sudura')::date;
    -- „azi” în fusul șantierului (Europe/Bucharest), nu al serverului (UTC): o sudură datată azi după ora 02:00 nu e „în viitor”
    IF v_data IS NOT NULL AND (v_data > (now() AT TIME ZONE 'Europe/Bucharest')::date + 1 OR v_data < date '2000-01-01') THEN
      RAISE EXCEPTION 'izo_dosar: randul %: data sudurii in afara perioadei', v_i USING ERRCODE = '22023';
    END IF;
    v_n := public.fn_sud_cod_normalizeaza(r->>'indicativ', v_tnr);
    IF v_n->>'stare' <> 'ok' THEN
      IF v_n->>'motiv' = 'alt_tronson' THEN
        -- racordul dintre tronsoane aparține tronsonului următor (spec §5.7): se raportează și se sare; mai mult de 2 = foaia altui tronson
        v_rac := v_rac + 1;
        v_avert := v_avert || jsonb_build_object('cod', 'racord_alt_tronson', 'rand', (r->>'rand')::integer, 'detaliu', r->>'indicativ');
        CONTINUE;
      END IF;
      v_bloc := v_bloc || jsonb_build_object('cod', 'indicativ_necitit', 'rand', (r->>'rand')::integer, 'detaliu', r->>'indicativ' || ' (' || coalesce(v_n->>'motiv', '?') || ')');
      CONTINUE;
    END IF;
    v_nr := (v_n->>'nr')::integer; v_suf := coalesce(v_n->>'sufix', ''); v_ref := coalesce((v_n->>'refacuta')::boolean, false); v_cheie := v_n->>'cheie';
    -- remedierea numerotată (spec v1.3 D1): numărul vine DOAR din normalizator (cheia 'remediere', din 20270120a). Cu normalizatorul vechi (fără cheie)
    -- un sufix terminat în „R<cifră>” ar fi o identitate fantomă („T9S438R2” ≠ T9S438) → blocant vizibil, nu sudură nouă (ca S2 în #1237)
    IF NOT (v_n ? 'remediere') AND v_suf ~ 'R[0-9]$' THEN
      v_bloc := v_bloc || jsonb_build_object('cod', 'remediere_numerotata', 'rand', (r->>'rand')::integer,
        'detaliu', r->>'indicativ' || ': remediere numerotata (R2, R3...); serverul nu cunoaste inca regula „a n-a remediere a aceleiasi suduri” si ar inregistra codul ca alta sudura; se importa dupa migrarea normalizatorului (20270120a)');
      CONTINUE;
    END IF;
    v_rem := CASE WHEN v_n ? 'remediere' THEN (v_n->>'remediere')::integer ELSE CASE WHEN v_ref THEN 1 ELSE 0 END END;
    IF v_cheie = ANY (v_chei) THEN
      v_bloc := v_bloc || jsonb_build_object('cod', 'indicativ_dublat', 'rand', (r->>'rand')::integer, 'detaliu', v_cheie);
      CONTINUE;
    END IF;
    v_chei := v_chei || v_cheie;
    -- identitatea e deja ocupată de o sudură de TEREN activă = conflict (dosarul nu suprascrie terenul)
    IF EXISTS (SELECT 1 FROM public.izo_suduri s WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson AND s.nr = v_nr AND s.sufix = v_suf
                 AND s.stare <> 'anulata' AND public.fn_izo_sudura_sursa(s.sursa) = 'teren') THEN
      v_bloc := v_bloc || jsonb_build_object('cod', 'exista_din_teren', 'rand', (r->>'rand')::integer, 'detaliu', v_cheie);
      CONTINUE;
    END IF;
    -- reconcilierea cu executie_tevi (serie în pachetele proiectului; același tronson are prioritate) și cu magazie_bucati (rădăcini active)
    v_serie := nullif(btrim(coalesce(r->>'serie', '')), ''); v_sarja := nullif(btrim(coalesce(r->>'sarja', '')), '');
    v_poanson := nullif(btrim(coalesce(r->>'poanson', '')), '');
    v_teava := NULL; v_bucata := NULL; v_tcod_pachet := NULL; v_cod_pachet := NULL; v_poz_km := NULL;
    IF v_serie IS NULL THEN
      v_leg := 'fara_serie';
    ELSE
      v_canon := upper(regexp_replace(v_serie, '[[:space:]._/-]', '', 'g'));
      SELECT count(*), min(t.id), min(t.sudura_cod), min(t.poz_km_m) INTO v_tn, v_teava, v_tcod_pachet, v_poz_km
        FROM public.executie_tevi t JOIN public.executie_pachete_lansare k ON k.id = t.pachet_id
       WHERE k.proiect_id = p_proiect AND t.serie_unica IS NOT NULL AND upper(regexp_replace(t.serie_unica, '[[:space:]._/-]', '', 'g')) = v_canon
         AND (k.tronson_id = p_tronson OR NOT EXISTS (SELECT 1 FROM public.executie_tevi t2 JOIN public.executie_pachete_lansare k2 ON k2.id = t2.pachet_id
                                                        WHERE k2.proiect_id = p_proiect AND k2.tronson_id = p_tronson AND t2.serie_unica IS NOT NULL
                                                          AND upper(regexp_replace(t2.serie_unica, '[[:space:]._/-]', '', 'g')) = v_canon));
      SELECT count(*), min(b.id) INTO v_bn, v_bucata FROM public.magazie_bucati b
       WHERE b.proiect_id = p_proiect AND b.serie_canon = v_canon AND b.tip_cod IN ('teava', 'curba') AND b.parinte_id IS NULL AND b.stare <> 'anulata';
      IF v_tn = 1 THEN
        v_leg := 'teava';
        IF v_bn <> 1 THEN v_bucata := NULL; END IF;
        v_cod_pachet := v_tcod_pachet;
        -- validarea 7: codul sudurii din pachetul de lansare ≠ indicativul din schemă = raport (schema la zi câștigă, D12)
        IF v_tcod_pachet IS NOT NULL AND coalesce(public.fn_sud_cod_normalizeaza(v_tcod_pachet, v_tnr)->>'cheie', '') IS DISTINCT FROM v_cheie THEN
          v_avert := v_avert || jsonb_build_object('cod', 'cod_diferit_pachet', 'rand', (r->>'rand')::integer, 'detaliu', v_cheie || ' / pachet: ' || v_tcod_pachet);
        END IF;
        -- un singur km pe sudură (poz_km_m al țevii): km-ul din schemă se compară cu toleranța c_km_toleranta_m, nu se stochează; fără poz_km_m = fără comparație
        IF v_km IS NOT NULL AND v_poz_km IS NOT NULL AND abs(v_km - v_poz_km) > c_km_toleranta_m THEN
          v_avert := v_avert || jsonb_build_object('cod', 'km_diferit_pachet', 'rand', (r->>'rand')::integer,
            'detaliu', format('%s: km schema %s m / pachet %s m (toleranta %s m)', v_cheie, v_km, v_poz_km, c_km_toleranta_m));
        END IF;
      ELSIF v_tn > 1 THEN
        v_leg := 'ambigua'; v_teava := NULL; v_bucata := NULL; v_poz_km := NULL;
        v_avert := v_avert || jsonb_build_object('cod', 'serie_ambigua_pachete', 'rand', (r->>'rand')::integer, 'detaliu', v_serie);
      ELSIF v_bn = 1 THEN
        v_leg := 'bucata'; v_teava := NULL;
      ELSE
        v_leg := 'nerezolvata'; v_teava := NULL; v_bucata := NULL;
        IF v_bn > 1 THEN v_avert := v_avert || jsonb_build_object('cod', 'serie_ambigua_stoc', 'rand', (r->>'rand')::integer, 'detaliu', v_serie); END IF;
      END IF;
    END IF;
    IF v_leg IN ('nerezolvata', 'ambigua', 'fara_serie') THEN v_ner := v_ner + 1; END IF;
    -- diff față de sudura dosar existentă (același tronson, aceeași identitate)
    SELECT s.id, s.poanson, s.data_sudura, d.serie_teava, d.sarja, d.lungime_m, d.refacuta, d.remediere, d.legatura, d.teava_id, d.bucata_id, d.cod_pachet
      INTO v_existent
      FROM public.izo_suduri s LEFT JOIN public.izo_dosar_suduri d ON d.sudura_id = s.id
     WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson AND s.nr = v_nr AND s.sufix = v_suf AND s.stare <> 'anulata'
       AND public.fn_izo_sudura_sursa(s.sursa) = 'dosar';
    IF v_existent.id IS NULL THEN
      v_op := 'adaugata'; v_ad := v_ad + 1; v_schimbari := '{}';
    ELSE
      v_schimbari := ARRAY(SELECT c FROM unnest(ARRAY[
        CASE WHEN v_existent.poanson IS DISTINCT FROM v_poanson THEN 'poanson' END,
        -- (km-ul din schemă nu e stocat, deci nu intră în diff: diferența față de pachet e avertisment la fiecare previzualizare)
        CASE WHEN v_existent.data_sudura IS DISTINCT FROM v_data THEN 'data_sudura' END,
        CASE WHEN v_existent.serie_teava IS DISTINCT FROM v_serie THEN 'serie' END,
        CASE WHEN v_existent.sarja IS DISTINCT FROM v_sarja THEN 'sarja' END,
        CASE WHEN v_existent.lungime_m IS DISTINCT FROM v_lung THEN 'lungime_m' END,
        CASE WHEN v_existent.refacuta IS DISTINCT FROM v_ref THEN 'refacuta' END,
        -- numărul remedierii (R → R2 pe aceeași sudură = execuție nouă, cu numărul schimbat; refacuta rămâne true)
        CASE WHEN v_existent.remediere IS DISTINCT FROM v_rem THEN 'remediere' END,
        CASE WHEN v_existent.legatura IS DISTINCT FROM v_leg OR v_existent.teava_id IS DISTINCT FROM v_teava OR v_existent.bucata_id IS DISTINCT FROM v_bucata THEN 'legatura' END,
        -- reconcilierea persistată = cea afișată: și codul sudurii din pachet (executie_tevi.sudura_cod corectat între importuri) intră în diff (Jakarinos r2)
        CASE WHEN v_existent.cod_pachet IS DISTINCT FROM v_cod_pachet THEN 'cod_pachet' END]) c WHERE c IS NOT NULL);
      IF cardinality(v_schimbari) = 0 THEN v_op := 'neschimbata'; v_nes := v_nes + 1; ELSE v_op := 'modificata'; v_mod := v_mod + 1; END IF;
    END IF;
    v_rand := v_rand || jsonb_build_object('rand', (r->>'rand')::integer, 'indicativ', r->>'indicativ', 'cheie', v_cheie, 'nr', v_nr, 'sufix', v_suf,
      'refacuta', v_ref, 'remediere', v_rem, 'serie', v_serie, 'sarja', v_sarja, 'lungime_m', v_lung, 'poanson', v_poanson, 'km_m', v_km, 'poz_km_m', v_poz_km, 'data_sudura', v_data,
      'legatura', v_leg, 'teava_id', v_teava, 'bucata_id', v_bucata, 'cod_pachet', v_cod_pachet, 'operatie', v_op, 'sudura_id', v_existent.id,
      'schimbari', to_jsonb(v_schimbari));
  END LOOP;
  IF v_rac > 2 THEN
    v_bloc := v_bloc || jsonb_build_object('cod', 'foaie_alt_tronson', 'detaliu', format('%s indicative ale altui tronson (cel mult 2 racorduri)', v_rac));
  END IF;
  IF jsonb_array_length(v_rand) = 0 AND jsonb_array_length(v_bloc) = 0 THEN
    v_bloc := v_bloc || jsonb_build_object('cod', 'fara_randuri', 'detaliu', 'niciun indicativ al tronsonului');
  END IF;
  -- dispărute: sudurile dosar active ale tronsonului care nu mai sunt în sursa nouă
  SELECT coalesce(jsonb_agg(jsonb_build_object('sudura_id', s.id, 'cheie', 'T' || v_tnr || 'S' || s.nr || s.sufix, 'nr', s.nr, 'sufix', s.sufix) ORDER BY s.nr, s.sufix), '[]')
    INTO v_disp
    FROM public.izo_suduri s
   WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson AND s.stare <> 'anulata' AND public.fn_izo_sudura_sursa(s.sursa) = 'dosar'
     AND NOT (('T' || v_tnr || 'S' || s.nr || s.sufix) = ANY (v_chei));
  v_rez := jsonb_build_object(
    'aplicabil', jsonb_array_length(v_bloc) = 0, 'tronson_nr', v_tnr, 'blocante', v_bloc, 'avertismente', v_avert,
    'numar', jsonb_build_object('total', jsonb_array_length(v_rand), 'adaugate', v_ad, 'modificate', v_mod, 'neschimbate', v_nes,
                                'disparute', jsonb_array_length(v_disp), 'nerezolvate', v_ner, 'racorduri', v_rac, 'blocante', jsonb_array_length(v_bloc)),
    'randuri', v_rand, 'disparute', v_disp);
  -- amprenta stării previzualizate: planul + (id, server_ver) ale TUTUROR sudurilor tronsonului (teren și dosar, anulate inclusiv; orice scriere
  -- E4b / import schimbă server_ver). fn_izo_dosar_aplica o recalculează sub lock și o compară cu cea confirmată de utilizator (40001 la diferență).
  SELECT coalesce(jsonb_agg(jsonb_build_array(s.id, s.server_ver) ORDER BY s.id), '[]'::jsonb) INTO v_stare
    FROM public.izo_suduri s WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson;
  RETURN v_rez || jsonb_build_object('amprenta', encode(sha256(convert_to(v_rez::text || '|' || v_stare::text, 'UTF8')), 'hex'));
END $f$;
DROP FUNCTION public.fn_izo_dosar_reconciliaza(bigint, bigint, integer, text, text, numeric, numeric);
DROP TABLE public.izo_dosar_relegari;

DO $post$
BEGIN
  -- starea 20270117a: 5 funcții fn_izo_dosar_ cu corpurile și atributele ei, 3 tabele izo_dosar_
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_izo\_dosar\_%') <> 5
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'izo\_dosar\_%' AND c.relkind IN ('r', 'S')) <> 6
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polname LIKE 'izo\_dosar\_relegari%')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_izo_dosar_plan(bigint, bigint, jsonb)')
                      AND md5(replace(p.prosrc, chr(13), '')) = '07613c64f044029314feaf9a54919dac' AND pg_get_userbyid(p.proowner) = 'postgres'
                      AND p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                      AND has_function_privilege('authenticated', p.oid, 'EXECUTE') AND has_function_privilege('izo_montaj_writer', p.oid, 'EXECUTE')
                      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270133a revenire post: starea 20270117a nu e refacuta exact (functii, tabele, corpul / atributele planului)';
  END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (docs/izometrie/PORTI_REGULA.md: revenirea urmează aceeași formă)
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270133a revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270133a_izometrie_dosar_relega_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270133a revenire: garda final invalida';
  END IF;
END $post$;
