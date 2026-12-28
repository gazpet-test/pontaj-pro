-- REVENIRE 20270326b_achizitii_retur_valoare_lei. Versiunea 20270326200001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Pune la loc public.fn_cf_retur_inregistreaza(...) si public.fn_cf_retur_anuleaza(...) = corpurile din 20270110a dinaintea 20270326b, verbatim
--   (md5 fara CR = ebce09ca941c9bff8eba135a655a729a / a11d0830bd5d0e07de60f63829598c52), prin CREATE OR REPLACE: aceleasi oid-uri, aceleasi drepturi / atribute.
-- Refuza daca functiile NU sunt exact cele livrate de 20270326b (corp, DEFINER, proprietar, search_path, drepturi): o schimbare facuta intre
--   timp nu se rescrie orb.
-- Datele NU se ating: miscarile de retur / anulare scrise cu pret cat a fost 20270326b aplicata raman asa (pretul lor e valoarea reala a marfii);
--   anularile de dupa revenire se poarta iar ca azi (costul de acum al pozitiei).
-- Ordinea (L15): independenta de 20270326a; nu cere revenirea altei migrari.
-- Ordinea lock-urilor (L06): LOCK TABLE comenzi_furnizor_retururi SHARE ROW EXCLUSIVE la inceput (lock_timeout 2 s), apoi catalogul.
-- IZO_PORTI: neatins - doar Achizitii (retururile la furnizor); fara izo / executie_*, fara SQL dinamic, fara storage
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270326b_achizitii_retur_valoare_lei_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270326b revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270326b revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270326b revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
LOCK TABLE public.comenzi_furnizor_retururi IN SHARE ROW EXCLUSIVE MODE;

DO $pre$
DECLARE
  -- C_REV inceput (md5 pe prosrc fara CR ale corpurilor livrate de 20270326b; scripts/achizitii/20270326a_corpuri.mjs)
  c_retur_nou CONSTANT text := '06542dcc985ecce458e3af3564254a15';
  c_anuleaza_nou CONSTANT text := '32a3bd0e7a5273707ab6b290a07df431';
  -- C_REV sfarsit
  v_r oid := to_regprocedure('public.fn_cf_retur_inregistreaza(uuid, bigint, numeric, numeric, text, bigint, text, text, boolean)');
  v_a oid := to_regprocedure('public.fn_cf_retur_anuleaza(uuid, bigint, text)');
  v_ret CONSTANT oid := 'public.comenzi_furnizor_retururi'::regclass;
  v_sm CONSTANT oid := 'public.stocuri_miscari'::regclass;
  v_st CONSTANT oid := 'public.stocuri'::regclass;
  v_cfl CONSTANT oid := 'public.comenzi_furnizor_linii'::regclass;
BEGIN
  IF v_r IS NULL OR v_a IS NULL THEN
    RAISE EXCEPTION '20270326b revenire: fn_cf_retur_inregistreaza / fn_cf_retur_anuleaza lipsesc; nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_r AND md5(replace(p.prosrc, chr(13), '')) = c_retur_nou AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'jsonb'::regtype AND NOT p.proretset
                   AND NOT p.proisstrict AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_cf_retur_inregistreaza') <> 1
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_r) q)
        IS DISTINCT FROM ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false'] THEN
    RAISE EXCEPTION '20270326b revenire: fn_cf_retur_inregistreaza nu e cea livrata de 20270326b (corp / DEFINER / proprietar / search_path / drepturi); nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_a AND md5(replace(p.prosrc, chr(13), '')) = c_anuleaza_nou AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'jsonb'::regtype AND NOT p.proretset
                   AND NOT p.proisstrict AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_cf_retur_anuleaza') <> 1
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_a) q)
        IS DISTINCT FROM ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false'] THEN
    RAISE EXCEPTION '20270326b revenire: fn_cf_retur_anuleaza nu e cea livrata de 20270326b (corp / DEFINER / proprietar / search_path / drepturi); nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.f326br_oid', v_r::text || ':' || v_a::text, true);
  PERFORM set_config('gazpet.f326br_fn', (SELECT string_agg(concat_ws(':', p.oid::text, coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.prosecdef, p.provolatile, p.proisstrict, p.proparallel,
        p.proleakproof, p.procost, p.prorows, coalesce(p.proconfig::text, '-'), pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), coalesce(obj_description(p.oid, 'pg_proc'), '-')), ' | ' ORDER BY p.oid)
        FROM pg_proc p WHERE p.oid IN (v_r, v_a)), true);
  PERFORM set_config('gazpet.f326br_alte', (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid NOT IN (v_r, v_a)), true);
  PERFORM set_config('gazpet.f326br_tab', (SELECT string_agg(
        (SELECT 'p' || count(*) || ':' || coalesce(md5(string_agg(po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
             || array_to_string(po.polroles, '+') || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'),
             ',' ORDER BY po.polname COLLATE "C")), '-') FROM pg_policy po WHERE po.polrelid = c.oid)
        || ' t' || (SELECT count(*) || ':' || coalesce(md5(string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")), '-')
             FROM pg_trigger t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal)
        || ' r' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text
        || ' k' || (SELECT count(*) || ':' || coalesce(md5(string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname COLLATE "C")), '-')
             FROM pg_constraint k WHERE k.conrelid = c.oid),
        ' | ' ORDER BY c.oid) FROM pg_class c WHERE c.oid IN (v_ret, v_sm, v_st, v_cfl)), true);
END $pre$;

-- 1. returul: corpul 20270110a, verbatim
CREATE OR REPLACE FUNCTION public.fn_cf_retur_inregistreaza(p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_din_stoc numeric, p_locatie_tip text,
  p_locatie_id bigint, p_motiv text, p_pv_path text, p_asteapta_inlocuire boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_uid uuid := auth.uid(); v_payload jsonb; v_rez jsonb; v_p record; v_l public.comenzi_furnizor_linii; v_cf public.comenzi_furnizor;
  v_loc_ok boolean; v_stoc numeric; v_min numeric; v_max numeric; v_din numeric; v_id bigint; v_mid bigint;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'CF_DREPT: operatie nepermisa' USING ERRCODE = '42501'; END IF;
  v_payload := jsonb_build_object('linie', p_linie_id, 'cantitate', trim_scale(p_cantitate), 'din_stoc', trim_scale(p_din_stoc),
    'locatie_tip', p_locatie_tip, 'locatie_id', p_locatie_id, 'motiv', btrim(p_motiv), 'pv', p_pv_path, 'asteapta', coalesce(p_asteapta_inlocuire, false));
  v_rez := public.fn_cf_intentie_reia_intern(p_cheie, 'fn_cf_retur_inregistreaza', v_payload);
  IF v_rez IS NOT NULL THEN RETURN v_rez; END IF;
  SELECT * INTO v_p FROM public.fn_cf_linie_pregateste_intern(p_linie_id, true);
  v_l := v_p.linie;
  SELECT * INTO v_cf FROM public.comenzi_furnizor c WHERE c.id = v_l.comanda_furnizor_id;
  v_loc_ok := (p_locatie_tip = 'sediu' AND p_locatie_id IS NULL)
              OR (p_locatie_tip = 'proiect' AND p_locatie_id IS NOT NULL AND p_locatie_id IS NOT DISTINCT FROM v_cf.proiect_id);
  IF coalesce(v_loc_ok, false) THEN
    v_stoc := public.fn_stoc_blocheaza(p_locatie_tip, p_locatie_id, v_l.denumire);
  END IF;
  IF NOT public.fn_cf_drept_achizitii_intern(v_uid) THEN RAISE EXCEPTION 'CF_DREPT: operatie nepermisa' USING ERRCODE = '42501'; END IF;
  IF NOT coalesce(v_loc_ok, false) THEN
    RAISE EXCEPTION 'CF_LOCATIE_INVALIDA: returul se face din sediu sau din proiectul comenzii' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_l.intrare_reconciliata THEN
    RAISE EXCEPTION 'CF_NERECONCILIATA: receptie veche nereconciliata: reconciliati intai' USING ERRCODE = 'P0001';
  END IF;
  IF p_motiv IS NULL OR length(btrim(p_motiv)) < 5 THEN
    RAISE EXCEPTION 'CF_MOTIV: motivul are cel putin 5 caractere' USING ERRCODE = 'P0001';
  END IF;
  IF p_pv_path IS NOT NULL AND (p_pv_path NOT LIKE v_cf.id::text || '/%' OR position('..' IN p_pv_path) > 0) THEN
    RAISE EXCEPTION 'CF_PV_INVALID: PV-ul returului apartine altei comenzi' USING ERRCODE = 'P0001';
  END IF;
  IF NOT public.fn_cf_cantitate_valida_intern(p_cantitate) OR p_cantitate <= 0 THEN
    RAISE EXCEPTION 'CF_CANTITATE_INVALIDA: cantitatea returnata trebuie sa fie pozitiva, cu cel mult 3 zecimale' USING ERRCODE = 'P0001';
  END IF;
  IF p_cantitate > v_l.cantitate_primita THEN
    RAISE EXCEPTION 'CF_PESTE_PRIMIT: se pot returna cel mult %', trim_scale(greatest(v_l.cantitate_primita, 0)) USING ERRCODE = 'P0001';
  END IF;
  v_min := greatest(0, p_cantitate - (v_l.cantitate_primita - v_l.cantitate_intrata_stoc));
  v_max := least(p_cantitate, v_l.cantitate_intrata_stoc);
  v_din := coalesce(p_din_stoc, v_max);
  IF NOT public.fn_cf_cantitate_valida_intern(v_din) OR v_din < v_min OR v_din > v_max THEN
    RAISE EXCEPTION 'CF_DIN_STOC_INVALID: partea din stoc trebuie sa fie intre % si %', trim_scale(v_min), trim_scale(v_max) USING ERRCODE = 'P0001';
  END IF;
  IF v_din > v_stoc THEN
    RAISE EXCEPTION 'CF_STOC_INSUFICIENT: in stoc sunt doar %', trim_scale(v_stoc) USING ERRCODE = 'P0001';
  END IF;
  v_id := nextval('public.comenzi_furnizor_retururi_id_seq'::regclass);
  SET LOCAL app.cf_cantitati = '1';
  IF v_din > 0 THEN
    INSERT INTO public.stocuri_miscari (locatie_tip, locatie_id, material_denumire, um, delta, tip, motiv, ref_tip, ref_id, created_by)
    VALUES (p_locatie_tip, p_locatie_id, v_l.denumire, v_l.um, -v_din, 'retur_furnizor', 'Retur la furnizor, comanda ' || v_cf.numar_comanda || ': ' || btrim(p_motiv),
            'comanda_furnizor_retur', v_id, v_uid)
    RETURNING id INTO v_mid;
  END IF;
  UPDATE public.comenzi_furnizor_linii l
     SET cantitate_primita = l.cantitate_primita - p_cantitate, cantitate_intrata_stoc = l.cantitate_intrata_stoc - v_din
   WHERE l.id = p_linie_id RETURNING l.* INTO v_l;
  SET LOCAL app.cf_cantitati = '';
  INSERT INTO public.comenzi_furnizor_retururi (id, comanda_furnizor_id, linie_id, tip, cantitate, din_stoc, motiv, pv_retur_path, asteapta_inlocuire,
    denumire, um, locatie_tip, locatie_id, stoc_miscare_id, cheie, payload_hash, creat_de)
  VALUES (v_id, v_cf.id, p_linie_id, 'retur', p_cantitate, v_din, btrim(p_motiv), p_pv_path, coalesce(p_asteapta_inlocuire, false),
    v_l.denumire, v_l.um, p_locatie_tip, p_locatie_id, v_mid, p_cheie, md5(v_payload::text), v_uid);
  PERFORM public.fn_cf_linie_verifica_intern(p_linie_id);
  v_rez := jsonb_build_object('retur_id', v_id, 'din_stoc', trim_scale(v_din), 'primita', trim_scale(v_l.cantitate_primita),
                              'intrata_stoc', trim_scale(v_l.cantitate_intrata_stoc), 'stoc_ramas', trim_scale(v_stoc - v_din), 'reluat', false);
  PERFORM public.fn_cf_intentie_inchide_intern(p_cheie, 'fn_cf_retur_inregistreaza', v_payload, v_rez);
  RETURN v_rez;
END $f$;

-- 2. anularea: corpul 20270110a, verbatim
CREATE OR REPLACE FUNCTION public.fn_cf_retur_anuleaza(p_cheie uuid, p_retur_id bigint, p_motiv text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_uid uuid := auth.uid(); v_payload jsonb; v_rez jsonb; v_p record; v_l public.comenzi_furnizor_linii; v_linie_id bigint;
  v_t public.comenzi_furnizor_retururi; v_id bigint; v_mid bigint; v_numar text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'CF_DREPT: operatie nepermisa' USING ERRCODE = '42501'; END IF;
  v_payload := jsonb_build_object('retur', p_retur_id, 'motiv', btrim(p_motiv));
  v_rez := public.fn_cf_intentie_reia_intern(p_cheie, 'fn_cf_retur_anuleaza', v_payload);
  IF v_rez IS NOT NULL THEN RETURN v_rez; END IF;
  SELECT t.linie_id INTO v_linie_id FROM public.comenzi_furnizor_retururi t WHERE t.id = p_retur_id AND t.tip = 'retur';
  IF NOT FOUND THEN RAISE EXCEPTION 'CF_RETUR_INEXISTENT: returul nu exista' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO v_p FROM public.fn_cf_linie_pregateste_intern(v_linie_id, true);
  v_l := v_p.linie;
  SELECT * INTO v_t FROM public.comenzi_furnizor_retururi t WHERE t.id = p_retur_id;
  PERFORM public.fn_stoc_blocheaza(v_t.locatie_tip, v_t.locatie_id, v_t.denumire);
  SELECT * INTO v_t FROM public.comenzi_furnizor_retururi t WHERE t.id = p_retur_id FOR UPDATE;
  IF NOT public.fn_cf_drept_achizitii_intern(v_uid) THEN RAISE EXCEPTION 'CF_DREPT: operatie nepermisa' USING ERRCODE = '42501'; END IF;
  IF NOT v_l.intrare_reconciliata THEN
    RAISE EXCEPTION 'CF_NERECONCILIATA: receptie veche nereconciliata: reconciliati intai' USING ERRCODE = 'P0001';
  END IF;
  IF p_motiv IS NULL OR length(btrim(p_motiv)) < 5 THEN
    RAISE EXCEPTION 'CF_MOTIV: motivul are cel putin 5 caractere' USING ERRCODE = 'P0001';
  END IF;
  IF v_t.inchis_fel IS NOT DISTINCT FROM 'anulat' OR EXISTS (SELECT 1 FROM public.comenzi_furnizor_retururi a WHERE a.retur_id = p_retur_id) THEN
    RAISE EXCEPTION 'CF_DEJA_ANULAT: returul a fost deja anulat' USING ERRCODE = 'P0001';
  END IF;
  IF v_t.cantitate_inlocuita > 0 THEN
    RAISE EXCEPTION 'CF_RETUR_INLOCUIT: returul are deja inlocuire receptionata (%); nu se mai anuleaza', trim_scale(v_t.cantitate_inlocuita) USING ERRCODE = 'P0001';
  END IF;
  SELECT c.numar_comanda INTO v_numar FROM public.comenzi_furnizor c WHERE c.id = v_t.comanda_furnizor_id;
  v_id := nextval('public.comenzi_furnizor_retururi_id_seq'::regclass);
  SET LOCAL app.cf_cantitati = '1';
  IF v_t.din_stoc > 0 THEN
    INSERT INTO public.stocuri_miscari (locatie_tip, locatie_id, material_denumire, um, delta, tip, motiv, ref_tip, ref_id, created_by)
    VALUES (v_t.locatie_tip, v_t.locatie_id, v_t.denumire, v_t.um, v_t.din_stoc, 'retur_furnizor_anulare',
            'Anulare retur la furnizor, comanda ' || v_numar || ': ' || btrim(p_motiv), 'comanda_furnizor_retur', v_id, v_uid)
    RETURNING id INTO v_mid;
  END IF;
  UPDATE public.comenzi_furnizor_linii l
     SET cantitate_primita = l.cantitate_primita + v_t.cantitate, cantitate_intrata_stoc = l.cantitate_intrata_stoc + v_t.din_stoc
   WHERE l.id = v_linie_id RETURNING l.* INTO v_l;
  UPDATE public.comenzi_furnizor_retururi t
     SET asteapta_inlocuire = false, inchis_fel = 'anulat', inchis_la = now(), inchis_motiv = btrim(p_motiv)
   WHERE t.id = p_retur_id;
  SET LOCAL app.cf_cantitati = '';
  INSERT INTO public.comenzi_furnizor_retururi (id, comanda_furnizor_id, linie_id, tip, retur_id, cantitate, din_stoc, motiv, denumire, um, locatie_tip,
    locatie_id, stoc_miscare_id, cheie, payload_hash, creat_de)
  VALUES (v_id, v_t.comanda_furnizor_id, v_linie_id, 'anulare', p_retur_id, v_t.cantitate, v_t.din_stoc, btrim(p_motiv), v_t.denumire, v_t.um,
    v_t.locatie_tip, v_t.locatie_id, v_mid, p_cheie, md5(v_payload::text), v_uid);
  PERFORM public.fn_cf_linie_verifica_intern(v_linie_id);
  v_rez := jsonb_build_object('anulare_id', v_id, 'retur_id', p_retur_id, 'pus_inapoi_in_stoc', trim_scale(v_t.din_stoc),
                              'primita', trim_scale(v_l.cantitate_primita), 'intrata_stoc', trim_scale(v_l.cantitate_intrata_stoc), 'reluat', false);
  PERFORM public.fn_cf_intentie_inchide_intern(p_cheie, 'fn_cf_retur_anuleaza', v_payload, v_rez);
  RETURN v_rez;
END $f$;

DO $post$
DECLARE
  -- C_POST inceput (md5 pe prosrc fara CR ale corpurilor de mai sus; scripts/achizitii/20270326a_corpuri.mjs)
  c_retur CONSTANT text := 'ebce09ca941c9bff8eba135a655a729a';
  c_anuleaza CONSTANT text := 'a11d0830bd5d0e07de60f63829598c52';
  -- C_POST sfarsit
  v_r oid := to_regprocedure('public.fn_cf_retur_inregistreaza(uuid, bigint, numeric, numeric, text, bigint, text, text, boolean)');
  v_a oid := to_regprocedure('public.fn_cf_retur_anuleaza(uuid, bigint, text)');
  v_ret CONSTANT oid := 'public.comenzi_furnizor_retururi'::regclass;
  v_sm CONSTANT oid := 'public.stocuri_miscari'::regclass;
  v_st CONSTANT oid := 'public.stocuri'::regclass;
  v_cfl CONSTANT oid := 'public.comenzi_furnizor_linii'::regclass;
BEGIN
  -- aceleasi oid-uri, corpurile asteptate; drepturile, proprietarul si atributele exact ca inainte (fotografia)
  IF v_r IS NULL OR v_a IS NULL OR v_r::text || ':' || v_a::text IS DISTINCT FROM current_setting('gazpet.f326br_oid', true)
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = v_r) IS DISTINCT FROM c_retur
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = v_a) IS DISTINCT FROM c_anuleaza
     OR (SELECT string_agg(concat_ws(':', p.oid::text, coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.prosecdef, p.provolatile, p.proisstrict, p.proparallel,
        p.proleakproof, p.procost, p.prorows, coalesce(p.proconfig::text, '-'), pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), coalesce(obj_description(p.oid, 'pg_proc'), '-')), ' | ' ORDER BY p.oid)
        FROM pg_proc p WHERE p.oid IN (v_r, v_a)) IS DISTINCT FROM current_setting('gazpet.f326br_fn', true)
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid IN (v_r, v_a) AND position(chr(34) IN p.prosrc) > 0) THEN
    RAISE EXCEPTION '20270326b revenire post: functiile returului nu au corpurile asteptate sau li s-au schimbat oid-ul / drepturile / atributele';
  END IF;
  IF (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid NOT IN (v_r, v_a)) IS DISTINCT FROM current_setting('gazpet.f326br_alte', true) THEN
    RAISE EXCEPTION '20270326b revenire post: alte functii din public s-au schimbat';
  END IF;
  IF (SELECT string_agg(
        (SELECT 'p' || count(*) || ':' || coalesce(md5(string_agg(po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
             || array_to_string(po.polroles, '+') || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'),
             ',' ORDER BY po.polname COLLATE "C")), '-') FROM pg_policy po WHERE po.polrelid = c.oid)
        || ' t' || (SELECT count(*) || ':' || coalesce(md5(string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")), '-')
             FROM pg_trigger t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal)
        || ' r' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text
        || ' k' || (SELECT count(*) || ':' || coalesce(md5(string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname COLLATE "C")), '-')
             FROM pg_constraint k WHERE k.conrelid = c.oid),
        ' | ' ORDER BY c.oid) FROM pg_class c WHERE c.oid IN (v_ret, v_sm, v_st, v_cfl)) IS DISTINCT FROM current_setting('gazpet.f326br_tab', true) THEN
    RAISE EXCEPTION '20270326b revenire post: politicile / trigger-ele / drepturile / constrangerile retururilor, stocului sau liniilor s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270326b_achizitii_retur_valoare_lei_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270326b revenire: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.f326br_oid', '', true);
  PERFORM set_config('gazpet.f326br_fn', '', true);
  PERFORM set_config('gazpet.f326br_alte', '', true);
  PERFORM set_config('gazpet.f326br_tab', '', true);
END $post$;
NOTIFY pgrst, 'reload schema';
