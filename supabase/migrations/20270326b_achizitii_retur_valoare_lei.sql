-- Version 20270326200000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270326b - Achizitii: anularea unui retur la furnizor pune la loc VALOAREA in lei a marfii returnate, nu costul de acum al pozitiei (review
--   r63 pe PR #1540 r5, P1.4). Se aplica DUPA 20270325a (cursul) si 20270325b (costul necunoscut ramane necunoscut); independenta de 20270326a.
-- Fapt (azi, 20270110a): miscarea returului (retur_furnizor, delta negativ) si cea a anularii (retur_furnizor_anulare, delta pozitiv) nu poarta
--   pret_unitar; trigger-ul costului mediu (fn_stocuri_aplica_miscare) trateaza anularea ca "intrare fara pret": costul mediu ramane cel de ACUM.
--   100 buc x 10 lei returnate integral (pozitia ramane goala, cost 10); intre timp intra 1 buc x 10 EUR la curs 5 = 50 lei (pozitia goala ia
--   costul 50); anularea returului pune 100 buc la costul 50 => 101 buc x 50 = 5.050 lei in loc de 1.050 lei reali (50 + 100 x 10).
-- Ce face (o tranzactie; o deschide runner-ul, fisierul nu are BEGIN / COMMIT) - CREATE OR REPLACE pe doua RPC-uri din 20270110a, corpul de
--   azi (verificat pe md5) + inlocuiri numarate (scripts/achizitii/20270326a_corpuri.mjs, INLOCUIRI_RETUR / INLOCUIRI_ANULEAZA):
--   1. fn_cf_retur_inregistreaza: dupa blocarea pozitiei de stoc (fn_stoc_blocheaza, FOR UPDATE) citeste costul ei mediu in lei (NULL =
--      necunoscut) si il scrie ca pret_unitar pe miscarea returului (delta negativ: trigger-ul costului nu-l foloseste la iesiri; e evidenta
--      valorii care pleaca). Restul neschimbat.
--   2. fn_cf_retur_anuleaza: pretul in lei pe bucata al marfii puse la loc = pret_unitar de pe miscarea returului; daca lipseste (retur facut
--      inaintea acestei migrari sau pozitie cu cost necunoscut la retur) -> pretul in lei al liniei comenzii (RON: pretul; valuta cu curs:
--      pret x curs, 4 zecimale, ca fn_cf_intra_stoc din 20270325a); daca nici acela nu se stie -> NULL = necunoscut, costul nu se schimba (ca
--      azi). Miscarea anularii primeste acest pret: trigger-ul costului o trateaza ca intrare cu pret -> media ponderata pe valoarea reala
--      (1 x 50 + 100 x 10 = 1.050 lei pe 101 buc; pozitia cu cost necunoscut ramane necunoscuta - 20270325b). Restul neschimbat.
--   Oid-uri / ACL (EXECUTE authenticated + proprietar) / atribute / trigger-e neschimbate; niciun obiect nou.
-- NU face: nicio scriere de date, nicio corectare a istoricului (anularile facute pana acum raman cum sunt; costul il corecteaza omul in Magazie);
--   nicio schimbare de drepturi / politici / alte functii; stergerea returului / inchiderea fara inlocuire (fn_cf_retur_inchide_fara_inlocuire)
--   nu misca stocul si ramane neatinsa.
-- Fisa de securitate a-e: (a) nu citeste continut extern; (b) scrie stocuri_miscari.pret_unitar pe miscarile returului / anularii (ca azi
--   celelalte coloane ale lor); (c) DEFINER ca azi, acelasi proprietar / drepturi; identitatea din auth.uid(), ca azi; (d) aceiasi apelanti
--   (authenticated, prin ecranul Achizitii); (e) nicio actiune noua fara om (returul / anularea sunt ale omului).
-- Dependente (L15, amprente pe md5(replace(prosrc, chr(13), ''))): corpurile de azi ale celor doua functii (20270110a, aplicata), coloana
--   comenzi_furnizor.curs_ron (20270325a), fn_stocuri_aplica_miscare = corpul livrat de 20270325b (media ponderata; costul necunoscut ramane),
--   coloanele citite / scrise (tip exact), tipurile de miscare din CHECK-ul stocuri_miscari_tip_check (20270110a).
-- Ordinea lock-urilor (L06): LOCK TABLE comenzi_furnizor_retururi SHARE ROW EXCLUSIVE la inceput (niciun retur / nicio anulare nu intra cat se
--   schimba corpurile; lock_timeout 2 s), apoi catalogul. Nimic altceva nu se blocheaza.
-- Revenire: supabase/revenire/20270326b_achizitii_retur_valoare_lei_ROLLBACK.sql (corpurile de azi verbatim). Proba pe clona:
--   supabase/tests/20270326b_achizitii_retur_valoare_lei_clona.sql (P1.4 prin RPC-urile reale). Proba locala PGlite: scripts/pglite/test_achizitii_comanda_server_local.mjs t8.
-- IZO_PORTI: neatins - doar Achizitii (retururile la furnizor) si miscarile de stoc ale lor; fara izo / executie_*, fara SQL dinamic, fara storage
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270326b_achizitii_retur_valoare_lei:' || txid_current() THEN
    RAISE EXCEPTION '20270326b: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270326b: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270326b: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
LOCK TABLE public.comenzi_furnizor_retururi IN SHARE ROW EXCLUSIVE MODE;

DO $pre$
DECLARE
  -- C_PRE inceput (md5 pe prosrc fara CR; scripts/achizitii/20270326a_corpuri.mjs)
  c_retur_azi CONSTANT text := 'ebce09ca941c9bff8eba135a655a729a';
  c_anuleaza_azi CONSTANT text := 'a11d0830bd5d0e07de60f63829598c52';
  c_aplica_325b CONSTANT text := '3a3e3e5fc7fb9feefea0b0b50e0a257a';
  -- C_PRE sfarsit
  v_r oid := to_regprocedure('public.fn_cf_retur_inregistreaza(uuid, bigint, numeric, numeric, text, bigint, text, text, boolean)');
  v_a oid := to_regprocedure('public.fn_cf_retur_anuleaza(uuid, bigint, text)');
  v_ret CONSTANT oid := 'public.comenzi_furnizor_retururi'::regclass;
  v_sm CONSTANT oid := 'public.stocuri_miscari'::regclass;
  v_st CONSTANT oid := 'public.stocuri'::regclass;
  v_cfl CONSTANT oid := 'public.comenzi_furnizor_linii'::regclass;
BEGIN
  IF v_r IS NULL OR v_a IS NULL THEN
    RAISE EXCEPTION '20270326b: fn_cf_retur_inregistreaza / fn_cf_retur_anuleaza lipsesc (20270110a neaplicata) - nimic schimbat';
  END IF;
  -- 20270325a + 20270325b aplicate (cursul comenzii; media ponderata cu costul necunoscut pastrat), trigger-ul costului activ
  IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.comenzi_furnizor'::regclass AND a.attname = 'curs_ron' AND NOT a.attisdropped)
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_stocuri_aplica_miscare()')) IS DISTINCT FROM c_aplica_325b
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_sm AND t.tgname = 'trg_stocuri_aplica_miscare' AND NOT t.tgisinternal AND t.tgenabled = 'O'
                      AND t.tgfoid = to_regprocedure('public.fn_stocuri_aplica_miscare()')) THEN
    RAISE EXCEPTION '20270326b: necesita 20270325a si 20270325b aplicate (curs_ron + corpul livrat al fn_stocuri_aplica_miscare, trigger activ) - nimic schimbat';
  END IF;
  -- cele doua functii: corpul de azi exact, DEFINER, VOLATILE, plpgsql, jsonb, proprietar postgres, search_path, drepturile 20270110a
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_r AND md5(replace(p.prosrc, chr(13), '')) = c_retur_azi AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'jsonb'::regtype AND NOT p.proretset
                   AND NOT p.proisstrict AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_cf_retur_inregistreaza') <> 1
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_r) q)
        IS DISTINCT FROM ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false'] THEN
    RAISE EXCEPTION '20270326b: fn_cf_retur_inregistreaza nu e in forma din 20270110a (corp / DEFINER / proprietar / search_path / drepturi) - nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_a AND md5(replace(p.prosrc, chr(13), '')) = c_anuleaza_azi AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'jsonb'::regtype AND NOT p.proretset
                   AND NOT p.proisstrict AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_cf_retur_anuleaza') <> 1
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_a) q)
        IS DISTINCT FROM ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false'] THEN
    RAISE EXCEPTION '20270326b: fn_cf_retur_anuleaza nu e in forma din 20270110a (corp / DEFINER / proprietar / search_path / drepturi) - nimic schimbat';
  END IF;
  -- coloanele citite / scrise (tip exact) si tipurile de miscare
  IF (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN '!' ELSE '' END,
                        ',' ORDER BY c.relname, a.attname)
        FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
       WHERE c.oid IN (v_sm, v_st, v_cfl, 'public.comenzi_furnizor'::regclass, v_ret) AND NOT a.attisdropped AND (c.relname, a.attname) IN (
             ('stocuri', 'cost_mediu'), ('stocuri', 'material_denumire'), ('stocuri', 'locatie_tip'), ('stocuri', 'locatie_id'),
             ('stocuri_miscari', 'delta'), ('stocuri_miscari', 'pret_unitar'), ('stocuri_miscari', 'tip'),
             ('comenzi_furnizor_linii', 'pret_unitar'), ('comenzi_furnizor_linii', 'denumire'),
             ('comenzi_furnizor', 'moneda'), ('comenzi_furnizor', 'curs_ron'),
             ('comenzi_furnizor_retururi', 'stoc_miscare_id'), ('comenzi_furnizor_retururi', 'din_stoc')))
     IS DISTINCT FROM 'comenzi_furnizor.curs_ron:numeric,comenzi_furnizor.moneda:text!,comenzi_furnizor_linii.denumire:text!,comenzi_furnizor_linii.pret_unitar:numeric,'
       || 'comenzi_furnizor_retururi.din_stoc:numeric!,comenzi_furnizor_retururi.stoc_miscare_id:bigint,'
       || 'stocuri.cost_mediu:numeric,stocuri.locatie_id:bigint,stocuri.locatie_tip:text!,stocuri.material_denumire:text!,'
       || 'stocuri_miscari.delta:numeric!,stocuri_miscari.pret_unitar:numeric,stocuri_miscari.tip:text!' THEN
    RAISE EXCEPTION '20270326b: coloanele stocuri / miscari / linii / comenzi / retururi nu sunt cele asteptate - nimic schimbat';
  END IF;
  IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = v_sm AND k.conname = 'stocuri_miscari_tip_check') NOT LIKE '%''retur_furnizor''::text%''retur_furnizor_anulare''::text%' THEN
    RAISE EXCEPTION '20270326b: tipurile de miscare retur_furnizor / retur_furnizor_anulare lipsesc din CHECK-ul stocuri_miscari_tip_check - nimic schimbat';
  END IF;
  -- fotografia INAINTE (postconditiile o compara): oid-urile, drepturile si atributele celor doua functii, restul functiilor din public,
  -- politicile / trigger-ele / drepturile / constrangerile tabelelor atinse
  PERFORM set_config('gazpet.f326b_oid', v_r::text || ':' || v_a::text, true);
  PERFORM set_config('gazpet.f326b_fn', (SELECT string_agg(concat_ws(':', p.oid::text, coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.prosecdef, p.provolatile, p.proisstrict, p.proparallel,
        p.proleakproof, p.procost, p.prorows, coalesce(p.proconfig::text, '-'), pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), coalesce(obj_description(p.oid, 'pg_proc'), '-')), ' | ' ORDER BY p.oid)
        FROM pg_proc p WHERE p.oid IN (v_r, v_a)), true);
  PERFORM set_config('gazpet.f326b_alte', (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid NOT IN (v_r, v_a)), true);
  PERFORM set_config('gazpet.f326b_tab', (SELECT string_agg(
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

-- --- 1. Returul: costul mediu in lei al pozitiei blocate, scris pe miscarea returului ------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_cf_retur_inregistreaza(p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_din_stoc numeric, p_locatie_tip text,
  p_locatie_id bigint, p_motiv text, p_pv_path text, p_asteapta_inlocuire boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_uid uuid := auth.uid(); v_payload jsonb; v_rez jsonb; v_p record; v_l public.comenzi_furnizor_linii; v_cf public.comenzi_furnizor;
  v_loc_ok boolean; v_stoc numeric; v_min numeric; v_max numeric; v_din numeric; v_id bigint; v_mid bigint;
  -- 20270326b: costul mediu in LEI al pozitiei de stoc in clipa returului (NULL = necunoscut): valoarea marfii care pleaca, pusa pe miscare
  v_cost numeric;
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
    -- 20270326b: pozitia e blocata (FOR UPDATE, in fn_stoc_blocheaza); costul ei mediu de acum e valoarea in lei a marfii returnate
    SELECT s.cost_mediu INTO v_cost FROM public.stocuri s
     WHERE s.locatie_tip = p_locatie_tip AND s.locatie_id IS NOT DISTINCT FROM p_locatie_id AND s.material_denumire = v_l.denumire;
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
    -- 20270326b: miscarea returului poarta costul mediu in lei de la plecare (anularea pune la loc aceeasi valoare, nu costul de atunci)
    INSERT INTO public.stocuri_miscari (locatie_tip, locatie_id, material_denumire, um, delta, tip, motiv, ref_tip, ref_id, created_by, pret_unitar)
    VALUES (p_locatie_tip, p_locatie_id, v_l.denumire, v_l.um, -v_din, 'retur_furnizor', 'Retur la furnizor, comanda ' || v_cf.numar_comanda || ': ' || btrim(p_motiv),
            'comanda_furnizor_retur', v_id, v_uid, v_cost)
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

-- --- 2. Anularea: marfa pusa la loc intra cu valoarea ei in lei (de pe miscarea returului, altfel pretul in lei al liniei) ------------------
CREATE OR REPLACE FUNCTION public.fn_cf_retur_anuleaza(p_cheie uuid, p_retur_id bigint, p_motiv text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_uid uuid := auth.uid(); v_payload jsonb; v_rez jsonb; v_p record; v_l public.comenzi_furnizor_linii; v_linie_id bigint;
  v_t public.comenzi_furnizor_retururi; v_id bigint; v_mid bigint; v_numar text;
  -- 20270326b: valoarea in LEI pe bucata a marfii puse la loc: costul de pe miscarea returului (salvata pe retur), altfel pretul in lei al
  -- liniei (RON = pretul; valuta cu curs = pret x curs, 4 zecimale, ca la intrarea in stoc); NULL = necunoscut (costul mediu nu se schimba)
  v_pret_lei numeric; v_cf public.comenzi_furnizor;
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
  -- 20270326b: retur fara cost pe miscare (facut inaintea migrarii sau din pozitie cu cost necunoscut) -> pretul in lei al liniei
  SELECT m.pret_unitar INTO v_pret_lei FROM public.stocuri_miscari m WHERE m.id = v_t.stoc_miscare_id;
  IF v_pret_lei IS NULL THEN
    SELECT c.* INTO v_cf FROM public.comenzi_furnizor c WHERE c.id = v_t.comanda_furnizor_id;
    IF upper(btrim(coalesce(v_cf.moneda, ''))) IN ('RON', 'LEI') THEN
      v_pret_lei := v_l.pret_unitar;
    ELSIF v_cf.curs_ron IS NOT NULL AND v_l.pret_unitar IS NOT NULL THEN
      v_pret_lei := round(v_l.pret_unitar * v_cf.curs_ron, 4);
    END IF;
  END IF;
  v_id := nextval('public.comenzi_furnizor_retururi_id_seq'::regclass);
  SET LOCAL app.cf_cantitati = '1';
  IF v_t.din_stoc > 0 THEN
    -- 20270326b: marfa pusa la loc intra cu valoarea ei in lei (costul mediu o recalculeaza trigger-ul stocului din acest pret)
    INSERT INTO public.stocuri_miscari (locatie_tip, locatie_id, material_denumire, um, delta, tip, motiv, ref_tip, ref_id, created_by, pret_unitar)
    VALUES (v_t.locatie_tip, v_t.locatie_id, v_t.denumire, v_t.um, v_t.din_stoc, 'retur_furnizor_anulare',
            'Anulare retur la furnizor, comanda ' || v_numar || ': ' || btrim(p_motiv), 'comanda_furnizor_retur', v_id, v_uid, v_pret_lei)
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

-- --- Postconditii --------------------------------------------------------------------------------------------------------------------
DO $post$
DECLARE
  -- C_POST inceput (md5 pe prosrc fara CR ale corpurilor de mai sus; scripts/achizitii/20270326a_corpuri.mjs)
  c_retur CONSTANT text := '06542dcc985ecce458e3af3564254a15';
  c_anuleaza CONSTANT text := '2884d8b4eedd3f3b36dfc052f51cd2ba';
  -- C_POST sfarsit
  v_r oid := to_regprocedure('public.fn_cf_retur_inregistreaza(uuid, bigint, numeric, numeric, text, bigint, text, text, boolean)');
  v_a oid := to_regprocedure('public.fn_cf_retur_anuleaza(uuid, bigint, text)');
  v_ret CONSTANT oid := 'public.comenzi_furnizor_retururi'::regclass;
  v_sm CONSTANT oid := 'public.stocuri_miscari'::regclass;
  v_st CONSTANT oid := 'public.stocuri'::regclass;
  v_cfl CONSTANT oid := 'public.comenzi_furnizor_linii'::regclass;
BEGIN
  -- aceleasi oid-uri, corpurile asteptate; drepturile, proprietarul si atributele exact ca inainte (fotografia)
  IF v_r IS NULL OR v_a IS NULL OR v_r::text || ':' || v_a::text IS DISTINCT FROM current_setting('gazpet.f326b_oid', true)
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = v_r) IS DISTINCT FROM c_retur
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = v_a) IS DISTINCT FROM c_anuleaza
     OR (SELECT string_agg(concat_ws(':', p.oid::text, coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.prosecdef, p.provolatile, p.proisstrict, p.proparallel,
        p.proleakproof, p.procost, p.prorows, coalesce(p.proconfig::text, '-'), pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), coalesce(obj_description(p.oid, 'pg_proc'), '-')), ' | ' ORDER BY p.oid)
        FROM pg_proc p WHERE p.oid IN (v_r, v_a)) IS DISTINCT FROM current_setting('gazpet.f326b_fn', true)
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid IN (v_r, v_a) AND position(chr(34) IN p.prosrc) > 0) THEN
    RAISE EXCEPTION '20270326b post: functiile returului nu au corpurile asteptate sau li s-au schimbat oid-ul / drepturile / atributele';
  END IF;
  IF (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid NOT IN (v_r, v_a)) IS DISTINCT FROM current_setting('gazpet.f326b_alte', true) THEN
    RAISE EXCEPTION '20270326b post: alte functii din public s-au schimbat';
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
        ' | ' ORDER BY c.oid) FROM pg_class c WHERE c.oid IN (v_ret, v_sm, v_st, v_cfl)) IS DISTINCT FROM current_setting('gazpet.f326b_tab', true) THEN
    RAISE EXCEPTION '20270326b post: politicile / trigger-ele / drepturile / constrangerile retururilor, stocului sau liniilor s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270326b_achizitii_retur_valoare_lei:' || txid_current() THEN
    RAISE EXCEPTION '20270326b: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.f326b_oid', '', true);
  PERFORM set_config('gazpet.f326b_fn', '', true);
  PERFORM set_config('gazpet.f326b_alte', '', true);
  PERFORM set_config('gazpet.f326b_tab', '', true);
END $post$;
NOTIFY pgrst, 'reload schema';
