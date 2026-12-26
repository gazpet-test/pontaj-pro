-- REVENIRE 20270319a_financiar_nr_factura_stoc_valuta. Versiunea 20270319100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Pune la loc: (A) public.fn_get_next_nr_factura(text) = functia de dinainte (cea redenumita de 20270319a in fn_get_next_nr_factura_contor:
--   acelasi oid si corp, prin RENAME), cu drepturile pe care le are azi functia livrata (= copia celor de dinainte); functia livrata se sterge.
--   (B) public.fn_cf_intra_stoc = corpul din 20270110a, verbatim (CREATE OR REPLACE: acelasi oid, aceleasi drepturi).
-- Refuza daca functiile NU sunt exact cele livrate de 20270319a (corp, DEFINER, proprietar, search_path, drepturi): o functie schimbata
--   intre timp nu se rescrie orb. Datele NU se ating: contorul ramane cum l-a adus la zi functia livrata (un contor mai mare nu strica nimic;
--   numerele deja date raman date). Miscarile de stoc scrise cu pret NULL raman asa.
-- IZO_PORTI: neatins - doar functiile de facturi si intrarea in stoc din Achizitii; fara izo / executie_*, fara SQL dinamic, fara storage
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270319a_financiar_nr_factura_stoc_valuta_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270319a revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270319a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270319a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $pre$
DECLARE
  -- C_REV inceput (md5 pe prosrc fara CR ale corpurilor livrate de 20270319a)
  c_numar CONSTANT text := 'bc58d8d5a1ddccccb24259f95e74b7cd';
  c_stoc_nou CONSTANT text := 'e0a386ea68d351d0065f99433dda0df4';
  -- C_REV_CONTOR: amprenta corpului de azi al fn_get_next_nr_factura, aceeasi ca in migrare (c_contor_azi): functia redenumita trebuie
  -- sa fie EXACT corpul revizuit, altfel nu i se da numele si drepturile inapoi
  c_contor_azi CONSTANT text := 'DE_COMPLETAT_DUPA_REVIZUIREA_DEFINITIEI';
  -- C_REV sfarsit
  v_contor oid := to_regprocedure('public.fn_get_next_nr_factura_contor(text)');
  v_nr oid := to_regprocedure('public.fn_get_next_nr_factura(text)');
  v_stoc oid := to_regprocedure('public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)');
  v_benef text;
BEGIN
  IF v_contor IS NULL OR v_nr IS NULL OR v_stoc IS NULL THEN
    RAISE EXCEPTION '20270319a revenire: functiile livrate de 20270319a lipsesc; nimic schimbat';
  END IF;
  IF c_contor_azi !~ '^[0-9a-f]{32}$'
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = v_contor) IS DISTINCT FROM c_contor_azi THEN
    RAISE EXCEPTION '20270319a revenire: fn_get_next_nr_factura_contor nu are corpul de dinainte (amprenta revizuita); nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_nr
                   AND md5(replace(p.prosrc, chr(13), '')) = c_numar
                   AND p.prosecdef AND p.prokind = 'f' AND p.prorettype = 'integer'::regtype AND NOT p.proretset AND p.pronargs = 1
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_contor
                   AND p.prosecdef AND p.prokind = 'f' AND p.prorettype = 'integer'::regtype AND NOT p.proretset AND p.pronargs = 1
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT coalesce(string_agg(q.x, ',' ORDER BY q.x COLLATE "C"), '') FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
         WHERE p.oid = v_contor AND a.grantee IS DISTINCT FROM p.proowner) q) <> ''
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_get_next_nr_factura', 'fn_get_next_nr_factura_contor')) <> 2 THEN
    RAISE EXCEPTION '20270319a revenire: functiile de numerotare nu sunt cele livrate de 20270319a; nimic schimbat';
  END IF;
  v_benef := (SELECT coalesce(string_agg(q.x, ',' ORDER BY q.x COLLATE "C"), '') FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
         WHERE p.oid = v_nr AND a.grantee IS DISTINCT FROM p.proowner) q);
  -- beneficiarii acceptati: doar PUBLIC / anon / authenticated / service_role, EXECUTE, fara drept de transmitere (altfel nu-i putem
  -- copia fara SQL dinamic -> refuz, nimic schimbat)
  IF EXISTS (SELECT 1 FROM unnest(string_to_array(nullif(v_benef, ''), ',')) b(x)
              WHERE b.x NOT IN ('PUBLIC|EXECUTE|false', 'anon|EXECUTE|false', 'authenticated|EXECUTE|false', 'service_role|EXECUTE|false')) THEN
    RAISE EXCEPTION '20270319a revenire: drepturile pe fn_get_next_nr_factura au alti beneficiari; nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_stoc
                   AND md5(replace(p.prosrc, chr(13), '')) = c_stoc_nou AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'jsonb'::regtype
                   AND NOT p.proretset AND p.pronargs = 4 AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_stoc) q) IS DISTINCT FROM ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false']::text[] THEN
    RAISE EXCEPTION '20270319a revenire: fn_cf_intra_stoc nu e cea livrata de 20270319a; nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.f319r_contor_oid', v_contor::text, true);
  PERFORM set_config('gazpet.f319r_benef', v_benef, true);
  PERFORM set_config('gazpet.f319r_stoc_oid', v_stoc::text, true);
  PERFORM set_config('gazpet.f319r_alte', (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind),
        ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid NOT IN (v_contor, v_nr, v_stoc)), true);
END $pre$;

-- A: functia livrata iese, cea de dinainte isi ia numele inapoi, cu drepturile de azi ale functiei livrate (= cele de dinainte)
DROP FUNCTION public.fn_get_next_nr_factura(text);
ALTER FUNCTION public.fn_get_next_nr_factura_contor(text) RENAME TO fn_get_next_nr_factura;
REVOKE ALL ON FUNCTION public.fn_get_next_nr_factura(text) FROM PUBLIC, anon, authenticated, service_role;
DO $acl$
BEGIN
  -- copia EXACTA a drepturilor de dinainte (doar beneficiarii acceptati la verificarea de la inceput), fara SQL dinamic
  IF position(',PUBLIC|EXECUTE|false,' in ',' || current_setting('gazpet.f319r_benef', true) || ',') > 0 THEN GRANT EXECUTE ON FUNCTION public.fn_get_next_nr_factura(text) TO PUBLIC; END IF;
  IF position(',anon|EXECUTE|false,' in ',' || current_setting('gazpet.f319r_benef', true) || ',') > 0 THEN GRANT EXECUTE ON FUNCTION public.fn_get_next_nr_factura(text) TO anon; END IF;
  IF position(',authenticated|EXECUTE|false,' in ',' || current_setting('gazpet.f319r_benef', true) || ',') > 0 THEN GRANT EXECUTE ON FUNCTION public.fn_get_next_nr_factura(text) TO authenticated; END IF;
  IF position(',service_role|EXECUTE|false,' in ',' || current_setting('gazpet.f319r_benef', true) || ',') > 0 THEN GRANT EXECUTE ON FUNCTION public.fn_get_next_nr_factura(text) TO service_role; END IF;
END $acl$;

-- B: corpul din 20270110a, verbatim (md5 fara CR = ff1eb257aab2118afe9a34dfd0250d67)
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
    v_tr := public.fn_transfer_executa('sediu', NULL, 'proiect', v_cf.proiect_id, 'Transport direct la șantier — comanda ' || v_cf.numar_comanda,
              jsonb_build_array(jsonb_build_object('material_denumire', v_l.denumire, 'um', v_l.um, 'cantitate', p_cantitate)));
  END IF;
  v_rez := jsonb_build_object('linie_id', p_linie_id, 'intrata_stoc', trim_scale(v_l.cantitate_intrata_stoc), 'miscare_id', v_mid, 'transfer_id', v_tr,
                              'reluat', false);
  PERFORM public.fn_cf_intentie_inchide_intern(p_cheie, 'fn_cf_intra_stoc', v_payload, v_rez);
  RETURN v_rez;
END $f$;

DO $post$
DECLARE
  c_stoc_vechi CONSTANT text := 'ff1eb257aab2118afe9a34dfd0250d67';
  v_nr oid := to_regprocedure('public.fn_get_next_nr_factura(text)');
  v_stoc oid := to_regprocedure('public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)');
BEGIN
  IF v_nr IS NULL OR v_nr::text IS DISTINCT FROM current_setting('gazpet.f319r_contor_oid', true)
     OR to_regprocedure('public.fn_get_next_nr_factura_contor(text)') IS NOT NULL
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_nr
                   AND p.prosecdef AND p.prokind = 'f' AND p.prorettype = 'integer'::regtype AND NOT p.proretset AND p.pronargs = 1
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT coalesce(string_agg(q.x, ',' ORDER BY q.x COLLATE "C"), '') FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
         WHERE p.oid = v_nr AND a.grantee IS DISTINCT FROM p.proowner) q) IS DISTINCT FROM current_setting('gazpet.f319r_benef', true) THEN
    RAISE EXCEPTION '20270319a revenire: postconditia numerotarii (functia de dinainte, acelasi oid, aceleasi drepturi) nu e indeplinita';
  END IF;
  IF v_stoc IS NULL OR v_stoc::text IS DISTINCT FROM current_setting('gazpet.f319r_stoc_oid', true)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_stoc
                   AND md5(replace(p.prosrc, chr(13), '')) = c_stoc_vechi AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'jsonb'::regtype
                   AND NOT p.proretset AND p.pronargs = 4 AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_stoc) q) IS DISTINCT FROM ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false']::text[] THEN
    RAISE EXCEPTION '20270319a revenire: postconditia fn_cf_intra_stoc (corpul din 20270110a, acelasi oid, aceleasi drepturi) nu e indeplinita';
  END IF;
  IF (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind),
        ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid NOT IN (v_nr, v_stoc)) IS DISTINCT FROM current_setting('gazpet.f319r_alte', true) THEN
    RAISE EXCEPTION '20270319a revenire: alte functii din public s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270319a_financiar_nr_factura_stoc_valuta_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270319a revenire: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.f319r_contor_oid', '', true);
  PERFORM set_config('gazpet.f319r_benef', '', true);
  PERFORM set_config('gazpet.f319r_stoc_oid', '', true);
  PERFORM set_config('gazpet.f319r_alte', '', true);
END $post$;
NOTIFY pgrst, 'reload schema';
