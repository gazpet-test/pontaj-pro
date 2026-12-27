-- Version 20270319100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270319a - Achizitii: intrarea in stoc din comenzile in valuta nu mai trece pretul in euro drept lei.
--   (Numerotarea facturilor, livrata initial impreuna cu aceasta migrare, s-a mutat in 20270324a_financiar_nr_factura, PR separat.)
-- Fapte (productie, 26.12.2026, coordonatoarea): 64 de comenzi EUR -> 86 de miscari de stoc cu pretul in euro scris ca lei (~96.700), deci
--   cost mediu / valoarea stocului gresite.
-- Ce face (o tranzactie; o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   public.fn_cf_intra_stoc(...): CREATE OR REPLACE cu corpul de azi (20270110a, verificat pe md5) + 4 inlocuiri numarate
--   (scripts/achizitii/20270319a_corpuri.mjs): pretul explicit 0 al liniei (reper gratuit) ramane 0 in ORICE moneda (ca azi: intra in costul
--   mediu ca zero lei; review Astra r63 P1); comanda in RON / LEI -> pretul liniei ca azi; in alta moneda -> pretul miscarii = NULL
--   (necunoscut, "fara cost", ca o linie fara pret), iar pretul original + moneda se scriu in motivul miscarii. Oid / ACL neschimbate.
-- NU face: nicio corectare a istoricului (miscarile vechi raman; previzualizarea lor: supabase/tests/20270319a_previzualizare_stoc_valuta.sql,
--   doar citire), nicio scriere de date la aplicare, nicio schimbare de tabele / politici / trigger-e / alte functii / drepturi.
--   Limita cunoscuta (Astra r63 P2, "cost vechi reutilizat"): o intrare cu pret NULL nu schimba costul mediu, deci la stoc epuizat costul vechi
--   ramane cel afisat; optiunile sunt in raportul intern, decizia la om.
-- Fisa de securitate a-e: (a) nu citeste continut extern; (b) scrie in stocuri_miscari ca azi, cu pret NULL in loc de pretul in valuta;
--   (c) DEFINER postgres, ca azi; (d) aceiasi apelanti ca azi (ACL neschimbat: authenticated; poarta de drept din corp neschimbata);
--   (e) nicio actiune noua fara om.
-- Ordinea lock-urilor (L06): neschimbata (20270110a). La aplicare: CREATE OR REPLACE pe randul din pg_proc al functiei, fara lock pe tabele.
-- Revenire: supabase/revenire/20270319a_achizitii_stoc_valuta_ROLLBACK.sql (corpul din 20270110a, verbatim).
--   Proba pe clona: supabase/tests/20270319a_achizitii_stoc_valuta_clona.sql. Proba locala PGlite: scripts/pglite/test_achizitii_stoc_valuta_local.mjs.
-- IZO_PORTI: neatins - doar functia de intrare in stoc din Achizitii; fara izo / executie_*, fara SQL dinamic, fara storage
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270319a_achizitii_stoc_valuta:' || txid_current() THEN
    RAISE EXCEPTION '20270319a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270319a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270319a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $pre$
DECLARE
  -- C_PRE inceput (md5 pe prosrc fara CR; scripts/achizitii/20270319a_corpuri.mjs)
  c_stoc_vechi CONSTANT text := 'ff1eb257aab2118afe9a34dfd0250d67';
  -- C_PRE sfarsit
  -- drepturile de azi, exacte: beneficiar|cine a dat|drept|transmisibil (ordine COLLATE "C")
  c_acl_stoc CONSTANT text[] := ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false'];
  -- atributele care NU sunt in prosrc si pe care CREATE OR REPLACE le rescrie (argumentele cu valorile implicite, tipul intors, STRICT,
  -- PARALLEL, LEAKPROOF, COST, ROWS): exact cele de azi, altfel o schimbare facuta intre timp ar fi suprascrisa in tacere
  c_atr_stoc CONSTANT text := 'p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false|jsonb|f|u|f|100|0';
  v_stoc oid := to_regprocedure('public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)');
BEGIN
  IF v_stoc IS NULL THEN
    RAISE EXCEPTION '20270319a: fn_cf_intra_stoc lipseste - nimic schimbat';
  END IF;
  -- corpul si atributele de azi, exact (o functie schimbata intre timp nu se rescrie orb)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_stoc
                   AND md5(replace(p.prosrc, chr(13), '')) = c_stoc_vechi AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'jsonb'::regtype
                   AND NOT p.proretset AND p.pronargs = 4 AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) = c_atr_stoc) THEN
    RAISE EXCEPTION '20270319a: fn_cf_intra_stoc nu e in forma din 20270110a (corp / DEFINER / proprietar / search_path / STRICT / PARALLEL / argumente cu valorile implicite) - nimic schimbat';
  END IF;
  IF (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_stoc) q)
     IS DISTINCT FROM c_acl_stoc THEN
    RAISE EXCEPTION '20270319a: drepturile pe fn_cf_intra_stoc nu sunt cele din 20270110a - nimic schimbat';
  END IF;
  -- coloanele citite / scrise de corpul nou (tip exact)
  IF (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN '!' ELSE '' END,
                        ',' ORDER BY c.relname, a.attname)
        FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
       WHERE c.relnamespace = 'public'::regnamespace AND NOT a.attisdropped AND (c.relname, a.attname) IN (
             ('comenzi_furnizor', 'moneda'), ('comenzi_furnizor_linii', 'pret_unitar'), ('comenzi_furnizor_linii', 'um'),
             ('stocuri_miscari', 'pret_unitar'), ('stocuri_miscari', 'motiv')))
     IS DISTINCT FROM 'comenzi_furnizor.moneda:text!,comenzi_furnizor_linii.pret_unitar:numeric,comenzi_furnizor_linii.um:text,stocuri_miscari.motiv:text,stocuri_miscari.pret_unitar:numeric' THEN
    RAISE EXCEPTION '20270319a: coloanele comenzi / stoc nu sunt cele asteptate - nimic schimbat';
  END IF;
  -- fotografia INAINTE (postconditiile o compara): oid-ul functiei si restul functiilor din public
  PERFORM set_config('gazpet.f319_stoc_oid', v_stoc::text, true);
  PERFORM set_config('gazpet.f319_alte', (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_stoc), true);
END $pre$;

-- --- Intrarea in stoc din comanda: pretul in valuta nu mai intra ca lei; pretul 0 ramane 0 -------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_cf_intra_stoc(p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_uid uuid := auth.uid(); v_payload jsonb; v_rez jsonb; v_p record; v_l public.comenzi_furnizor_linii; v_cf public.comenzi_furnizor;
  v_transfer boolean := coalesce(p_transfer_proiect, false); v_loc_tip text; v_loc_id bigint; v_loc_err text; v_mid bigint; v_tr bigint; k record;
  -- 20270319a: pretul in LEI al miscarii (NULL = necunoscut) si marcajul din motiv cand linia are pret in alta moneda
  v_pret_lei numeric; v_marcaj text := '';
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
  -- 20270319a: pretul liniei e in moneda comenzii, iar stocul tine costul in LEI (cost mediu, valoarea stocului). Pretul explicit 0 (reper
  -- gratuit) ramane 0 in orice moneda, ca azi: intra in costul mediu ca zero lei. Doar o comanda in RON da pretul direct; in alta moneda
  -- (EUR) nu exista curs salvat pe comanda -> pretul in lei e NECUNOSCUT (NULL = fara cost, ca o linie fara pret), iar pretul original si
  -- moneda raman in motivul miscarii. Niciodata euro trecut drept lei.
  IF v_l.pret_unitar = 0 THEN
    v_pret_lei := 0;
  ELSIF upper(btrim(coalesce(v_cf.moneda, ''))) IN ('RON', 'LEI') THEN
    v_pret_lei := v_l.pret_unitar;
  ELSE
    v_pret_lei := NULL;
    IF v_l.pret_unitar IS NOT NULL THEN
      v_marcaj := ' - pret ' || trim_scale(v_l.pret_unitar)::text || ' ' || coalesce(nullif(btrim(v_cf.moneda), ''), 'moneda necunoscuta')
                  || ' / ' || coalesce(nullif(btrim(v_l.um), ''), 'um') || ', fara curs: cost necunoscut in lei';
    END IF;
  END IF;
  SET LOCAL app.cf_cantitati = '1';
  INSERT INTO public.stocuri_miscari (locatie_tip, locatie_id, material_denumire, um, delta, tip, motiv, ref_tip, ref_id, created_by, pret_unitar)
  VALUES (v_loc_tip, v_loc_id, v_l.denumire, v_l.um, p_cantitate, 'intrare_achizitie', 'Predare în stoc ' || v_cf.numar_comanda || v_marcaj,
          'comanda_furnizor_linie', p_linie_id, v_uid, v_pret_lei)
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

-- --- Postconditii --------------------------------------------------------------------------------------------------------------------
DO $post$
DECLARE
  -- C_POST inceput (md5 pe prosrc fara CR al corpului de mai sus; scripts/achizitii/20270319a_corpuri.mjs)
  c_stoc_nou CONSTANT text := '9c8cdceedb8d9a9db4de97580a0fa4dd';
  -- C_POST sfarsit
  c_acl_stoc CONSTANT text[] := ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false'];
  c_atr_stoc CONSTANT text := 'p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false|jsonb|f|u|f|100|0';
  v_stoc oid := to_regprocedure('public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)');
BEGIN
  -- acelasi oid, corpul livrat, aceleasi atribute si drepturi
  IF v_stoc IS NULL OR v_stoc::text IS DISTINCT FROM current_setting('gazpet.f319_stoc_oid', true)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_stoc
                   AND md5(replace(p.prosrc, chr(13), '')) = c_stoc_nou AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'jsonb'::regtype
                   AND NOT p.proretset AND p.pronargs = 4 AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) = c_atr_stoc) THEN
    RAISE EXCEPTION '20270319a post: fn_cf_intra_stoc nu are corpul / atributele livrate sau a fost recreata';
  END IF;
  IF (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_stoc) q)
     IS DISTINCT FROM c_acl_stoc THEN
    RAISE EXCEPTION '20270319a post: drepturile pe fn_cf_intra_stoc s-au schimbat';
  END IF;
  -- restul functiilor din public: neschimbate
  IF (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_stoc) IS DISTINCT FROM current_setting('gazpet.f319_alte', true) THEN
    RAISE EXCEPTION '20270319a post: alte functii din public s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270319a_achizitii_stoc_valuta:' || txid_current() THEN
    RAISE EXCEPTION '20270319a: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.f319_stoc_oid', '', true);
  PERFORM set_config('gazpet.f319_alte', '', true);
END $post$;
NOTIFY pgrst, 'reload schema';
