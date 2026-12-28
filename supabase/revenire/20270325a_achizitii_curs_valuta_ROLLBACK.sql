-- REVENIRE 20270325a_achizitii_curs_valuta. Versiunea 20270325100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Scoate trigger-ul trg_cf_curs_valuta, functiile fn_cf_curs_valuta / fn_cf_curs_regula_intern / fn_cf_curs_dovada_intern, protectia liniilor
--   receptionate (trg_cfl_receptionata_protejata + fn_cfl_receptionata_protejata), pragul liniilor (trg_cfl_prag_aprobare + fn_cfl_prag_aprobare) si coloanele
--   comenzi_furnizor.curs_ron (cu CHECK-ul si comentariul ei) si comenzi_furnizor.curs_inghetat_la (marcajul inghetarii, derivat) si pune la loc
--   public.fn_cf_intra_stoc = corpul scris de 20270320a, verbatim (md5 fara CR = 77172ed34bf52dbd229784ffdc5dafd3), prin CREATE OR REPLACE:
--   acelasi oid, aceleasi drepturi.
-- Refuza daca: (a) obiectele NU sunt exact cele livrate de 20270325a (corp, atribute, DEFINER / INVOKER, proprietar, search_path, drepturi,
--   definitia trigger-ului, tipul / CHECK-ul coloanelor): o schimbare facuta intre timp nu se rescrie orb; (b) vreo comanda are deja un curs
--   scris (curs_ron IS NOT NULL): coloana nu se sterge cu date in ea - se exporta / se decide intai, la om. Marcajul curs_inghetat_la e derivat
--   (prima dovada de receptie vazuta) si pleaca odata cu coloana, fara refuz: fara regula cursului nu mai are ce ingheta; (c) trigger-ul
--   stocului (fn_stocuri_aplica_miscare) nu mai e corpul din productie - adica 20270325b e aplicata peste el (sau alta schimbare): se revine
--   intai 20270325b, altfel 20270325a nu s-ar mai putea reaplica (preflight-ul ei cere corpul de azi al trigger-ului).
-- Datele NU se ating: miscarile de stoc scrise cu pretul convertit (marcaj "x curs" in motiv) raman asa, sunt preturi corecte in lei.
-- Ordinea lock-urilor (L06): LOCK TABLE comenzi_furnizor ACCESS EXCLUSIVE la inceput (lock_timeout 2 s), apoi catalogul si datele.
-- IZO_PORTI: neatins - doar Achizitii (comenzi_furnizor + intrarea in stoc); fara izo / executie_*, fara SQL dinamic, fara storage
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270325a_achizitii_curs_valuta_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270325a revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270325a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270325a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
LOCK TABLE public.comenzi_furnizor IN ACCESS EXCLUSIVE MODE;

DO $pre$
DECLARE
  -- C_REV inceput (md5 pe prosrc fara CR al corpurilor livrate de 20270325a; scripts/achizitii/20270325a_corpuri.mjs)
  c_stoc_nou CONSTANT text := '6f873b96f17e15219ea2171a9ed81621';
  c_dovada_nou CONSTANT text := '2668a484927efa08f716180701317422';
  c_regula CONSTANT text := 'aefb4805b2855bf573d924699b5b7641';
  c_trigger CONSTANT text := '90665117ef929c062df26142c7596f9a';
  c_protejata CONSTANT text := 'ce11d70238bb442f9b183954700fdc92';
  c_prag CONSTANT text := '08d6c52eff15a1e659bf248ad9cf63ba';
  -- C_REV sfarsit
  -- trigger-ul stocului din productie (acelasi md5 ca in preflight-ul migrarii): altceva = 20270325b aplicata peste el (se revine intai ea)
  c_aplica_azi CONSTANT text := 'b56c13c686ad49f4c641eb461be371b5';
  c_acl_stoc CONSTANT text[] := ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false'];
  c_atr_stoc CONSTANT text := 'p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false|jsonb|f|u|f|100|0';
  c_trg_curs CONSTANT text := 'CREATE TRIGGER trg_cf_curs_valuta BEFORE INSERT OR UPDATE ON comenzi_furnizor FOR EACH ROW EXECUTE FUNCTION fn_cf_curs_valuta()';
  c_trg_protejata CONSTANT text := 'CREATE TRIGGER trg_cfl_receptionata_protejata BEFORE DELETE ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_receptionata_protejata()';
  c_trg_prag CONSTANT text := 'CREATE TRIGGER trg_cfl_prag_aprobare AFTER INSERT OR UPDATE OF cantitate, pret_unitar, comanda_furnizor_id ON comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION fn_cfl_prag_aprobare()';
  v_cf CONSTANT oid := 'public.comenzi_furnizor'::regclass;
  v_cfl CONSTANT oid := 'public.comenzi_furnizor_linii'::regclass;
  v_stoc oid := to_regprocedure('public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)');
  v_dovada oid := to_regprocedure('public.fn_cf_curs_dovada_intern(public.comenzi_furnizor)');
  v_regula oid := to_regprocedure('public.fn_cf_curs_regula_intern(text, public.comenzi_furnizor, public.comenzi_furnizor, uuid, boolean)');
  v_trigger oid := to_regprocedure('public.fn_cf_curs_valuta()');
  v_protejata oid := to_regprocedure('public.fn_cfl_receptionata_protejata()');
  v_prag oid := to_regprocedure('public.fn_cfl_prag_aprobare()');
  v text; v_n bigint;
BEGIN
  IF v_stoc IS NULL OR v_dovada IS NULL OR v_regula IS NULL OR v_trigger IS NULL OR v_protejata IS NULL OR v_prag IS NULL THEN
    RAISE EXCEPTION '20270325a revenire: obiectele livrate de 20270325a lipsesc; nimic schimbat';
  END IF;
  -- (c) ordinea: 20270325b (sau alta schimbare) peste trigger-ul stocului = se revine intai ea
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_stocuri_aplica_miscare()')) IS DISTINCT FROM c_aplica_azi THEN
    RAISE EXCEPTION '20270325a revenire: fn_stocuri_aplica_miscare nu e corpul din productie (20270325b aplicata peste el?): reveniti intai 20270325b; nimic schimbat';
  END IF;
  -- exact functia de intrare livrata (corp, atribute, drepturi); altfel nu se rescrie
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_stoc
                   AND md5(replace(p.prosrc, chr(13), '')) = c_stoc_nou AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'jsonb'::regtype
                   AND NOT p.proretset AND p.pronargs = 4 AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) = c_atr_stoc)
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_stoc) q) IS DISTINCT FROM c_acl_stoc THEN
    RAISE EXCEPTION '20270325a revenire: fn_cf_intra_stoc nu e cea livrata de 20270325a; nimic schimbat';
  END IF;
  -- exact functiile cursului livrate si trigger-ul lor
  v := (SELECT string_agg(p.proname || '=' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':' || pg_get_userbyid(p.proowner)
                          || ':' || coalesce(p.proconfig::text, '-') || ':' || (SELECT string_agg(q.x, ',' ORDER BY q.x COLLATE "C") FROM (
                               SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
                                 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) q), ' ' ORDER BY p.proname COLLATE "C")
          FROM pg_proc p WHERE p.oid IN (v_dovada, v_regula, v_trigger, v_protejata, v_prag));
  IF v IS DISTINCT FROM 'fn_cf_curs_dovada_intern=' || c_dovada_nou || ':true:s:postgres:{"search_path=public, pg_temp"}:authenticated|EXECUTE,postgres|EXECUTE,service_role|EXECUTE'
                     || ' fn_cf_curs_regula_intern=' || c_regula || ':true:s:postgres:{"search_path=public, pg_temp"}:authenticated|EXECUTE,postgres|EXECUTE,service_role|EXECUTE'
                     || ' fn_cf_curs_valuta=' || c_trigger || ':false:v:postgres:{"search_path=public, pg_temp"}:postgres|EXECUTE'
                     || ' fn_cfl_prag_aprobare=' || c_prag || ':true:v:postgres:{"search_path=public, pg_temp"}:postgres|EXECUTE'
                     || ' fn_cfl_receptionata_protejata=' || c_protejata || ':true:v:postgres:{"search_path=public, pg_temp"}:postgres|EXECUTE'
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_cf_curs_valuta', 'fn_cf_curs_regula_intern', 'fn_cf_curs_dovada_intern', 'fn_cfl_receptionata_protejata', 'fn_cfl_prag_aprobare')) <> 5
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_cf AND t.tgname = 'trg_cf_curs_valuta' AND NOT t.tgisinternal AND t.tgfoid = v_trigger
                      AND t.tgtype = 23 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0
                      AND (SELECT count(*) FROM unnest(t.tgattr)) = 0
                      AND regexp_replace(pg_get_triggerdef(t.oid), 'public\.', '', 'g') = c_trg_curs)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_cfl AND t.tgname = 'trg_cfl_receptionata_protejata' AND NOT t.tgisinternal AND t.tgfoid = v_protejata
                      AND t.tgtype = 11 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0
                      AND (SELECT count(*) FROM unnest(t.tgattr)) = 0
                      AND regexp_replace(pg_get_triggerdef(t.oid), 'public\.', '', 'g') = c_trg_protejata)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_cfl AND t.tgname = 'trg_cfl_prag_aprobare' AND NOT t.tgisinternal AND t.tgfoid = v_prag
                      AND t.tgtype = 21 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0
                      AND (SELECT count(*) FROM unnest(t.tgattr)) = 3
                      AND regexp_replace(pg_get_triggerdef(t.oid), 'public\.', '', 'g') = c_trg_prag)
     OR (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgfoid = v_trigger) <> 1
     OR (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgfoid = v_protejata) <> 1
     OR (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgfoid = v_prag) <> 1
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refobjid IN (v_dovada, v_regula, v_trigger, v_protejata, v_prag) AND d.deptype = 'n' AND d.classid <> 'pg_trigger'::regclass) THEN
    RAISE EXCEPTION '20270325a revenire: functiile / trigger-ele cursului si protectia liniilor nu sunt cele livrate sau au alti dependenti; nimic schimbat: %', coalesce(v, 'NULL');
  END IF;
  -- exact coloanele livrate (cursul: numeric, CHECK-ul lui, fara implicit, fara NOT NULL; marcajul: timestamptz, fara CHECK / implicit / NOT NULL)
  -- si fara alti dependenti (vederi, indecsi, alte constrangeri); singurul dependent acceptat: CHECK-ul cursului, scos odata cu coloana
  IF (SELECT format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-')
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = v_cf AND a.attname = 'curs_ron' AND NOT a.attisdropped) IS DISTINCT FROM 'numeric:false:-'
     OR (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = v_cf AND k.conname = 'comenzi_furnizor_curs_ron_check')
        IS DISTINCT FROM 'CHECK (((curs_ron IS NULL) OR ((curs_ron > (0)::numeric) AND (curs_ron < (1000)::numeric) AND (curs_ron = round(curs_ron, 4)))))'
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refobjid = v_cf AND d.refobjsubid = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = v_cf AND a.attname = 'curs_ron')
                  AND d.deptype IN ('n', 'a') AND d.classid NOT IN ('pg_constraint'::regclass))
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = v_cf AND k.conname <> 'comenzi_furnizor_curs_ron_check'
                  AND (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = v_cf AND a.attname = 'curs_ron') = ANY (k.conkey))
     OR (SELECT format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-')
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = v_cf AND a.attname = 'curs_inghetat_la' AND NOT a.attisdropped) IS DISTINCT FROM 'timestamp with time zone:false:-'
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refobjid = v_cf AND d.refobjsubid = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = v_cf AND a.attname = 'curs_inghetat_la')
                  AND d.deptype IN ('n', 'a'))
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = v_cf
                  AND (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = v_cf AND a.attname = 'curs_inghetat_la') = ANY (k.conkey)) THEN
    RAISE EXCEPTION '20270325a revenire: coloanele curs_ron / curs_inghetat_la nu sunt cele livrate sau au alti dependenti; nimic schimbat';
  END IF;
  -- (b) date: niciun curs scris (tabela e deja blocata ACCESS EXCLUSIVE)
  SELECT count(*) INTO v_n FROM public.comenzi_furnizor c WHERE c.curs_ron IS NOT NULL;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '20270325a revenire: % comenzi au deja cursul scris; coloana nu se sterge cu date in ea - exportati / decideti intai; nimic schimbat', v_n;
  END IF;
  PERFORM set_config('gazpet.f325r_stoc_oid', v_stoc::text, true);
  PERFORM set_config('gazpet.f325r_alte', (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid NOT IN (v_stoc, v_dovada, v_regula, v_trigger, v_protejata, v_prag)), true);
  PERFORM set_config('gazpet.f325r_cf', (SELECT 'p' || count(*) || ':' || coalesce(md5(string_agg(po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
        || array_to_string(po.polroles, '+') || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'),
        ',' ORDER BY po.polname COLLATE "C")), '-') FROM pg_policy po WHERE po.polrelid = v_cf)
      || ' ' || (SELECT 't' || count(*) || ':' || coalesce(md5(string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")), '-')
        FROM pg_trigger t WHERE t.tgrelid = v_cf AND NOT t.tgisinternal AND t.tgname <> 'trg_cf_curs_valuta')
      || ' ' || (SELECT 'r' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text FROM pg_class c WHERE c.oid = v_cf)
      || ' ' || (SELECT 'tl' || count(*) || ':' || coalesce(md5(string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")), '-')
        FROM pg_trigger t WHERE t.tgrelid = v_cfl AND NOT t.tgisinternal AND t.tgname NOT IN ('trg_cfl_receptionata_protejata', 'trg_cfl_prag_aprobare')), true);
END $pre$;

-- 1. corpul scris de 20270320a, verbatim (md5 fara CR = 77172ed34bf52dbd229784ffdc5dafd3); acelasi oid, aceleasi drepturi
CREATE OR REPLACE FUNCTION public.fn_cf_intra_stoc(p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_uid uuid := auth.uid(); v_payload jsonb; v_rez jsonb; v_p record; v_l public.comenzi_furnizor_linii; v_cf public.comenzi_furnizor;
  v_transfer boolean := coalesce(p_transfer_proiect, false); v_loc_tip text; v_loc_id bigint; v_loc_err text; v_mid bigint; v_tr bigint; k record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'CF_DREPT: operatie nepermisa' USING ERRCODE = '42501'; END IF;
  v_payload := jsonb_build_object('linie', p_linie_id, 'cantitate', trim_scale(p_cantitate), 'transfer_proiect', v_transfer);
  v_rez := public.fn_cf_intentie_reia_intern(p_cheie, 'fn_cf_intra_stoc', v_payload);
  IF v_rez IS NOT NULL THEN RETURN v_rez; END IF;
  SELECT * INTO v_p FROM public.fn_cf_linie_pregateste_intern(p_linie_id, true);
  v_l := v_p.linie;
  SELECT * INTO v_cf FROM public.comenzi_furnizor c WHERE c.id = v_l.comanda_furnizor_id;
  -- locația intrării (refuzul vine după verificarea dreptului)
  IF v_transfer THEN
    IF v_cf.proiect_id IS NULL THEN
      v_loc_err := 'CF_LOCATIE_INVALIDA: comanda nu are proiect pentru transportul direct';
    ELSIF v_l.denumire IS DISTINCT FROM btrim(v_l.denumire) THEN
      v_loc_err := 'CF_DENUMIRE_NECANONICA: transportul direct cere denumirea reperului fara spatii la capete';
    END IF;
    v_loc_tip := 'sediu'; v_loc_id := NULL;
  ELSIF v_cf.livrare_tip = 'sediu' THEN
    v_loc_tip := 'sediu'; v_loc_id := NULL;
  ELSIF v_cf.proiect_id IS NOT NULL THEN
    v_loc_tip := 'proiect'; v_loc_id := v_cf.proiect_id;
  ELSE
    v_loc_err := 'CF_LOCATIE_INVALIDA: comanda cu livrare pe santier fara proiect';
  END IF;
  -- pasul 3: toate cheile atinse, ÎNAINTEA primei mișcări (lock-urile consultative sortate, apoi rândurile, în aceeași ordine)
  IF v_loc_err IS NULL THEN
    FOR k IN SELECT x.t, x.i FROM (VALUES (v_loc_tip, v_loc_id, true), ('proiect'::text, v_cf.proiect_id, v_transfer)) x(t, i, atinsa)
              WHERE x.atinsa ORDER BY public.fn_stoc_cheie(x.t, x.i, v_l.denumire) LOOP
      PERFORM public.fn_stoc_cheie_lock(k.t, k.i, v_l.denumire);
    END LOOP;
    FOR k IN SELECT x.t, x.i FROM (VALUES (v_loc_tip, v_loc_id, true), ('proiect'::text, v_cf.proiect_id, v_transfer)) x(t, i, atinsa)
              WHERE x.atinsa ORDER BY public.fn_stoc_cheie(x.t, x.i, v_l.denumire) LOOP
      PERFORM public.fn_stoc_blocheaza(k.t, k.i, v_l.denumire);
    END LOOP;
  END IF;
  IF NOT public.fn_cf_drept_achizitii_intern(v_uid) THEN RAISE EXCEPTION 'CF_DREPT: operatie nepermisa' USING ERRCODE = '42501'; END IF;
  IF NOT v_l.intrare_reconciliata THEN
    RAISE EXCEPTION 'CF_NERECONCILIATA: receptie veche nereconciliata: reconciliati intai' USING ERRCODE = 'P0001';
  END IF;
  IF NOT public.fn_cf_cantitate_valida_intern(p_cantitate) OR p_cantitate <= 0 THEN
    RAISE EXCEPTION 'CF_CANTITATE_INVALIDA: cantitatea predata trebuie sa fie pozitiva, cu cel mult 3 zecimale' USING ERRCODE = 'P0001';
  END IF;
  IF p_cantitate > v_l.cantitate_primita - v_l.cantitate_intrata_stoc THEN
    RAISE EXCEPTION 'CF_PESTE_PRIMIT: se pot preda in stoc cel mult % (primit, neintrat)',
      trim_scale(greatest(v_l.cantitate_primita - v_l.cantitate_intrata_stoc, 0)) USING ERRCODE = 'P0001';
  END IF;
  IF v_loc_err IS NOT NULL THEN RAISE EXCEPTION '%', v_loc_err USING ERRCODE = 'P0001'; END IF;
  SET LOCAL app.cf_cantitati = '1';
  INSERT INTO public.stocuri_miscari (locatie_tip, locatie_id, material_denumire, um, delta, tip, motiv, ref_tip, ref_id, created_by, pret_unitar)
  VALUES (v_loc_tip, v_loc_id, v_l.denumire, v_l.um, p_cantitate, 'intrare_achizitie', 'Predare în stoc ' || v_cf.numar_comanda,
          'comanda_furnizor_linie', p_linie_id, v_uid, v_l.pret_unitar)
  RETURNING id INTO v_mid;
  UPDATE public.comenzi_furnizor_linii l SET cantitate_intrata_stoc = l.cantitate_intrata_stoc + p_cantitate WHERE l.id = p_linie_id RETURNING l.* INTO v_l;
  SET LOCAL app.cf_cantitati = '';
  IF v_transfer THEN
    v_tr := public.fn_transfer_executa_intern('sediu', NULL, 'proiect', v_cf.proiect_id, 'Transport direct la șantier — comanda ' || v_cf.numar_comanda,
              jsonb_build_array(jsonb_build_object('material_denumire', v_l.denumire, 'um', v_l.um, 'cantitate', p_cantitate)));
  END IF;
  v_rez := jsonb_build_object('linie_id', p_linie_id, 'intrata_stoc', trim_scale(v_l.cantitate_intrata_stoc), 'miscare_id', v_mid, 'transfer_id', v_tr,
                              'reluat', false);
  PERFORM public.fn_cf_intentie_inchide_intern(p_cheie, 'fn_cf_intra_stoc', v_payload, v_rez);
  RETURN v_rez;
END $f$;

-- 2. trigger-ele si functiile cursului (protectia si pragul liniilor), apoi coloanele (CHECK-ul si comentariile pleaca odata cu ele)
DROP TRIGGER trg_cfl_prag_aprobare ON public.comenzi_furnizor_linii;
DROP FUNCTION public.fn_cfl_prag_aprobare();
DROP TRIGGER trg_cfl_receptionata_protejata ON public.comenzi_furnizor_linii;
DROP FUNCTION public.fn_cfl_receptionata_protejata();
DROP TRIGGER trg_cf_curs_valuta ON public.comenzi_furnizor;
DROP FUNCTION public.fn_cf_curs_valuta();
DROP FUNCTION public.fn_cf_curs_regula_intern(text, public.comenzi_furnizor, public.comenzi_furnizor, uuid, boolean);
DROP FUNCTION public.fn_cf_curs_dovada_intern(public.comenzi_furnizor);
ALTER TABLE public.comenzi_furnizor DROP COLUMN curs_ron;
ALTER TABLE public.comenzi_furnizor DROP COLUMN curs_inghetat_la;

DO $post$
DECLARE
  c_stoc_azi CONSTANT text := '77172ed34bf52dbd229784ffdc5dafd3';
  c_acl_stoc CONSTANT text[] := ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false'];
  c_atr_stoc CONSTANT text := 'p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false|jsonb|f|u|f|100|0';
  v_cf CONSTANT oid := 'public.comenzi_furnizor'::regclass;
  v_cfl CONSTANT oid := 'public.comenzi_furnizor_linii'::regclass;
  v_stoc oid := to_regprocedure('public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)');
BEGIN
  IF v_stoc IS NULL OR v_stoc::text IS DISTINCT FROM current_setting('gazpet.f325r_stoc_oid', true)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_stoc
                   AND md5(replace(p.prosrc, chr(13), '')) = c_stoc_azi AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'jsonb'::regtype
                   AND NOT p.proretset AND p.pronargs = 4 AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) = c_atr_stoc)
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_stoc) q) IS DISTINCT FROM c_acl_stoc THEN
    RAISE EXCEPTION '20270325a revenire: postconditia fn_cf_intra_stoc (corpul din 20270320a, acelasi oid, aceleasi drepturi) nu e indeplinita';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = v_cf AND a.attname IN ('curs_ron', 'curs_inghetat_la') AND NOT a.attisdropped)
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_cf_curs_valuta', 'fn_cf_curs_regula_intern', 'fn_cf_curs_dovada_intern', 'fn_cfl_receptionata_protejata', 'fn_cfl_prag_aprobare'))
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_cf AND t.tgname = 'trg_cf_curs_valuta')
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_cfl AND t.tgname IN ('trg_cfl_receptionata_protejata', 'trg_cfl_prag_aprobare'))
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = v_cf AND k.conname = 'comenzi_furnizor_curs_ron_check') THEN
    RAISE EXCEPTION '20270325a revenire: a ramas un obiect al migrarii';
  END IF;
  IF (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_stoc) IS DISTINCT FROM current_setting('gazpet.f325r_alte', true) THEN
    RAISE EXCEPTION '20270325a revenire: alte functii din public s-au schimbat';
  END IF;
  IF (SELECT 'p' || count(*) || ':' || coalesce(md5(string_agg(po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
        || array_to_string(po.polroles, '+') || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'),
        ',' ORDER BY po.polname COLLATE "C")), '-') FROM pg_policy po WHERE po.polrelid = v_cf)
      || ' ' || (SELECT 't' || count(*) || ':' || coalesce(md5(string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")), '-')
        FROM pg_trigger t WHERE t.tgrelid = v_cf AND NOT t.tgisinternal)
      || ' ' || (SELECT 'r' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text FROM pg_class c WHERE c.oid = v_cf)
      || ' ' || (SELECT 'tl' || count(*) || ':' || coalesce(md5(string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")), '-')
        FROM pg_trigger t WHERE t.tgrelid = v_cfl AND NOT t.tgisinternal)
     IS DISTINCT FROM current_setting('gazpet.f325r_cf', true) THEN
    RAISE EXCEPTION '20270325a revenire: politicile / drepturile / celelalte trigger-e ale comenzii sau ale liniilor s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270325a_achizitii_curs_valuta_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270325a revenire: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.f325r_stoc_oid', '', true);
  PERFORM set_config('gazpet.f325r_alte', '', true);
  PERFORM set_config('gazpet.f325r_cf', '', true);
END $post$;
NOTIFY pgrst, 'reload schema';
