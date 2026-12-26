-- Version 20270319100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270319a - Financiar + Achizitii: (A) numarul automat de factura sare peste numerele deja folosite si refuza clar seriile necunoscute;
--   (B) intrarea in stoc din comenzile in valuta nu mai trece pretul in euro drept lei.
-- Fapte (productie, 26.12.2026, coordonatoarea): (A) contorul seriei GAZ = 407, ultima factura GAZ = 438 -> numarul automat da 408, deja
--   folosit: emiterea din Situatii de plata cade cu "numar folosit" pana trece de 438 (numerele se scriu azi de mana). Corpul DE AZI al
--   fn_get_next_nr_factura (pg_get_functiondef, 26.12 23:27) e in supabase/tests/fixtures/20270319a_fn_get_next_nr_factura_azi.sql: poarta de
--   rol pe profiles (owner / superadmin / admin_logistica / contabilitate), UPDATE facturi_serii_counter SET last_nr = last_nr + 1 pe serie,
--   RETURN last_nr; pe o serie care nu e in contor intoarce NULL (ecranul salveaza apoi nr = NULL si cade cu o eroare de coloana).
--   (B) 64 de comenzi EUR -> 86 de miscari de stoc cu pretul in euro scris ca lei (~96.700), deci cost mediu / valoarea stocului subevaluate.
-- Ce face (o tranzactie; o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   A. public.fn_get_next_nr_factura(text): CREATE OR REPLACE (acelasi oid, aceleasi drepturi, acelasi proprietar / DEFINER / search_path) cu
--      corpul de azi verificat pe md5 (c_contor_azi) si rescris astfel: lacat consultativ pe serie -> poarta de rol IDENTICA cu cea de azi ->
--      urmatorul numar = greatest(contor, max(nr) al seriei din facturi_emise) + 1, scris in contor (UPDATE ... RETURNING) -> seria care nu e in
--      contor = refuz clar (FACT_NR_SERIE), nu NULL. Clientii (Financiar, Situatii de plata) cheama acelasi nume cu acelasi parametru: neschimbati.
--   B. public.fn_cf_intra_stoc(...): CREATE OR REPLACE cu corpul de azi (20270110a, verificat pe md5) + 4 inlocuiri numarate
--      (scripts/financiar/20270319a_corpuri.mjs): comanda in RON / LEI -> pretul liniei ca azi; in alta moneda -> pretul miscarii = NULL
--      (necunoscut, "fara cost", ca o linie fara pret), iar pretul original + moneda se scriu in motivul miscarii. Oid / ACL neschimbate.
-- NU face: nicio corectare a istoricului (miscarile vechi raman; previzualizarea lor: supabase/tests/20270319a_previzualizare_stoc_valuta.sql,
--   doar citire), nicio scriere de date la aplicare, nicio schimbare de tabele / politici / trigger-e / alte functii / drepturi.
-- Fisa de securitate a-e: (a) nu citeste continut extern; (b) A: consuma numere din contor ca azi (contorul poate sari peste numerele deja
--   folosite); B: scrie in stocuri_miscari ca azi, cu pret NULL in loc de pretul in valuta; (c) DEFINER postgres, ca azi; (d) aceiasi apelanti
--   ca azi (ACL neschimbat: authenticated, service_role; poarta de rol din corp neschimbata); (e) nicio actiune noua fara om.
-- Ordinea lock-urilor (L06): A = lacat consultativ pe serie -> randul contorului (UPDATE); facturi_emise doar citit. B neschimbata (20270110a).
--   La aplicare: CREATE OR REPLACE pe randurile din pg_proc ale celor doua functii, fara lock pe tabele.
-- Revenire: supabase/revenire/20270319a_financiar_nr_factura_stoc_valuta_ROLLBACK.sql (corpul de azi VERBATIM din fixture).
--   Proba pe clona: supabase/tests/20270319a_financiar_nr_factura_stoc_valuta_clona.sql. Proba locala PGlite: scripts/pglite/test_financiar_nr_factura_local.mjs.
-- IZO_PORTI: neatins - doar functiile de facturi si intrarea in stoc din Achizitii; fara izo / executie_*, fara SQL dinamic, fara storage
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270319a_financiar_nr_factura_stoc_valuta:' || txid_current() THEN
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
  -- C_PRE inceput (md5 pe prosrc fara CR; scripts/financiar/20270319a_corpuri.mjs)
  c_stoc_vechi CONSTANT text := 'ff1eb257aab2118afe9a34dfd0250d67';
  -- corpul DE AZI al fn_get_next_nr_factura (fixture supabase/tests/fixtures/20270319a_fn_get_next_nr_factura_azi.sql, din productie 26.12.2026)
  c_contor_azi CONSTANT text := 'a5bc9cce0f5b6658828ff4f82b82a373';
  -- C_PRE sfarsit
  -- drepturile de azi, exacte: beneficiar|cine a dat|drept|transmisibil (ordine COLLATE "C")
  c_acl_nr CONSTANT text[] := ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false', 'service_role|postgres|EXECUTE|false'];
  c_acl_stoc CONSTANT text[] := ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false'];
  -- atributele care NU sunt in prosrc si pe care CREATE OR REPLACE le rescrie (argumentele cu valorile implicite, tipul intors, STRICT,
  -- PARALLEL, LEAKPROOF, COST, ROWS): exact cele de azi, altfel o schimbare facuta intre timp ar fi suprascrisa in tacere
  c_atr_nr CONSTANT text := 'p_serie text|integer|f|u|f|100|0';
  c_atr_stoc CONSTANT text := 'p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false|jsonb|f|u|f|100|0';
  v_nr oid := to_regprocedure('public.fn_get_next_nr_factura(text)');
  v_stoc oid := to_regprocedure('public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)');
BEGIN
  IF v_nr IS NULL OR v_stoc IS NULL THEN
    RAISE EXCEPTION '20270319a: fn_get_next_nr_factura(text) sau fn_cf_intra_stoc lipseste - nimic schimbat';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_get_next_nr_factura') <> 1 THEN
    RAISE EXCEPTION '20270319a: fn_get_next_nr_factura are mai multe forme - nimic schimbat';
  END IF;
  -- A: functia de azi = exact corpul revizuit (fixture), plpgsql, DEFINER, volatila, intoarce integer, un parametru numit p_serie
  --    (CREATE OR REPLACE cere acelasi nume de parametru), proprietar postgres, search_path fix
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_nr AND md5(replace(p.prosrc, chr(13), '')) = c_contor_azi
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.provolatile = 'v'
                   AND p.prosecdef AND p.prokind = 'f' AND p.prorettype = 'integer'::regtype AND NOT p.proretset AND p.pronargs = 1
                   AND p.proargnames = ARRAY['p_serie'] AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) = c_atr_nr) THEN
    RAISE EXCEPTION '20270319a: fn_get_next_nr_factura nu e in forma revizuita (corp / plpgsql / DEFINER / integer / p_serie / proprietar / search_path / STRICT / PARALLEL / argumente) - nimic schimbat';
  END IF;
  IF (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_nr) q)
     IS DISTINCT FROM c_acl_nr THEN
    RAISE EXCEPTION '20270319a: drepturile pe fn_get_next_nr_factura nu sunt cele de azi (postgres, authenticated, service_role: EXECUTE) - nimic schimbat';
  END IF;
  -- B: corpul si atributele de azi, exact (o functie schimbata intre timp nu se rescrie orb)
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
  -- coloanele citite / scrise de corpurile noi (tip exact; last_nr NOT NULL, ca greatest(...) + 1 sa fie mereu un numar)
  IF (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN '!' ELSE '' END,
                        ',' ORDER BY c.relname, a.attname)
        FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
       WHERE c.relnamespace = 'public'::regnamespace AND NOT a.attisdropped AND (c.relname, a.attname) IN (
             ('facturi_emise', 'serie'), ('facturi_emise', 'nr'), ('facturi_serii_counter', 'serie'), ('facturi_serii_counter', 'last_nr'),
             ('profiles', 'id'), ('profiles', 'is_owner'), ('profiles', 'role'),
             ('comenzi_furnizor', 'moneda'), ('comenzi_furnizor_linii', 'pret_unitar'), ('comenzi_furnizor_linii', 'um'),
             ('stocuri_miscari', 'pret_unitar'), ('stocuri_miscari', 'motiv')))
     IS DISTINCT FROM 'comenzi_furnizor.moneda:text!,comenzi_furnizor_linii.pret_unitar:numeric,comenzi_furnizor_linii.um:text,facturi_emise.nr:integer!,facturi_emise.serie:text!,facturi_serii_counter.last_nr:integer!,facturi_serii_counter.serie:text!,profiles.id:uuid!,profiles.is_owner:boolean!,profiles.role:text!,stocuri_miscari.motiv:text,stocuri_miscari.pret_unitar:numeric' THEN
    RAISE EXCEPTION '20270319a: coloanele facturi / contor / profiles / comenzi / stoc nu sunt cele asteptate - nimic schimbat';
  END IF;
  -- contorul: un singur rand pe serie (index unic exact pe serie, nepartial, fara expresii, VALID / gata / viu), iar postgres il vede si
  -- il scrie (RLS nu e FORCE)
  IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = to_regclass('public.facturi_serii_counter') AND i.indisunique AND i.indpred IS NULL
                   AND i.indisvalid AND i.indisready AND i.indislive AND i.indexprs IS NULL
                   AND i.indnkeyatts = 1 AND i.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attname = 'serie'))
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.facturi_serii_counter') AND NOT c.relforcerowsecurity
                   AND (pg_get_userbyid(c.relowner) = 'postgres' OR EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname = 'postgres' AND r.rolbypassrls))) THEN
    RAISE EXCEPTION '20270319a: facturi_serii_counter nu are unicitate pe serie sau postgres nu-l vede integral - nimic schimbat';
  END IF;
  -- facturile: un numar o singura data pe serie (index unic VALID pe exact (serie, nr), nepartial, fara expresii). Lipsa lui = refuz:
  -- introducerea lui e o schimbare separata, cu aprobare (o factura cu numar scris de mana, concurenta, ar putea primi acelasi numar).
  IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = to_regclass('public.facturi_emise') AND i.indisunique AND i.indpred IS NULL
                   AND i.indisvalid AND i.indisready AND i.indislive AND i.indexprs IS NULL AND i.indnkeyatts = 2
                   AND (SELECT array_agg(a.attname::text ORDER BY a.attname::text) FROM pg_attribute a
                         WHERE a.attrelid = i.indrelid AND a.attnum IN (i.indkey[0], i.indkey[1])) = ARRAY['nr', 'serie']
                   AND i.indkey[0] <> 0 AND i.indkey[1] <> 0) THEN
    RAISE EXCEPTION '20270319a: facturi_emise nu are unicitate valida pe (serie, nr) - nimic schimbat';
  END IF;
  -- fotografia INAINTE (postconditiile o compara): oid-urile celor doua functii si restul functiilor din public
  PERFORM set_config('gazpet.f319_nr_oid', v_nr::text, true);
  PERFORM set_config('gazpet.f319_stoc_oid', v_stoc::text, true);
  PERFORM set_config('gazpet.f319_alte', (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid NOT IN (v_nr, v_stoc)), true);
END $pre$;

-- --- A. Numarul automat de factura (acelasi oid si aceleasi drepturi: CREATE OR REPLACE) -----------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_get_next_nr_factura(p_serie text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_nr integer;
  v_max integer;
BEGIN
  -- 20270319a. Ordinea lock-urilor (L06): 1 lacatul consultativ al seriei -> 2 randul contorului (UPDATE ... RETURNING). facturi_emise doar
  -- se citeste (max pe serie), fara lock: numarul intors e scris in contor inainte de COMMIT, deci urmatorul apel pe serie primeste un numar
  -- mai mare; o factura cu numarul scris de mana peste contor e prinsa aici (max), iar una scrisa concurent de unicitatea (serie, nr) la INSERT.
  IF p_serie IS NULL OR btrim(p_serie) = '' THEN
    RAISE EXCEPTION 'FACT_NR_SERIE: seria facturii lipseste' USING ERRCODE = 'P0001';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('fn_get_next_nr_factura:' || p_serie, 0));
  -- poarta de rol: IDENTICA cu cea de dinainte (corpul de azi, amprenta c_contor_azi)
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid()
    AND (is_owner = true OR role IN ('superadmin','admin_logistica','contabilitate'))) THEN
    RAISE EXCEPTION 'Acces interzis';
  END IF;
  -- contorul ramas in urma (numere scrise de mana): urmatorul numar = greatest(contor, max(nr) pe serie) + 1, scris in contor
  SELECT max(f.nr) INTO v_max FROM public.facturi_emise f WHERE f.serie = p_serie;
  UPDATE public.facturi_serii_counter c SET last_nr = greatest(c.last_nr, coalesce(v_max, 0)) + 1
    WHERE c.serie = p_serie RETURNING c.last_nr INTO v_nr;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'FACT_NR_SERIE: seria % nu exista in contorul de facturi; adaugati intai seria in facturi_serii_counter', p_serie USING ERRCODE = 'P0001';
  END IF;
  RETURN v_nr;
END $f$;

-- --- B. Intrarea in stoc din comanda: pretul in valuta nu mai intra ca lei ---------------------------------------------------------------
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
  -- 20270319a: pretul liniei e in moneda comenzii, iar stocul tine costul in LEI (cost mediu, valoarea stocului). Doar o comanda in RON
  -- da pretul direct; in alta moneda (EUR) nu exista curs salvat pe comanda -> pretul in lei e NECUNOSCUT (NULL = fara cost, ca o
  -- linie fara pret), iar pretul original si moneda raman in motivul miscarii. Niciodata euro trecut drept lei.
  IF upper(btrim(coalesce(v_cf.moneda, ''))) IN ('RON', 'LEI') THEN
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
  -- C_POST inceput (md5 pe prosrc fara CR al corpurilor de mai sus; scripts/financiar/20270319a_corpuri.mjs)
  c_numar CONSTANT text := '4b9afdb09975bb38c80ad143879c61d8';
  c_stoc_nou CONSTANT text := 'e0a386ea68d351d0065f99433dda0df4';
  -- C_POST sfarsit
  c_acl_nr CONSTANT text[] := ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false', 'service_role|postgres|EXECUTE|false'];
  c_acl_stoc CONSTANT text[] := ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false'];
  c_atr_nr CONSTANT text := 'p_serie text|integer|f|u|f|100|0';
  c_atr_stoc CONSTANT text := 'p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false|jsonb|f|u|f|100|0';
  v_nr oid := to_regprocedure('public.fn_get_next_nr_factura(text)');
  v_stoc oid := to_regprocedure('public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)');
BEGIN
  -- A: acelasi oid, corpul livrat, aceleasi atribute si drepturi ca inainte
  IF v_nr IS NULL OR v_nr::text IS DISTINCT FROM current_setting('gazpet.f319_nr_oid', true)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_nr
                   AND md5(replace(p.prosrc, chr(13), '')) = c_numar AND p.provolatile = 'v'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
                   AND p.prosecdef AND p.prokind = 'f' AND p.prorettype = 'integer'::regtype AND NOT p.proretset AND p.pronargs = 1
                   AND p.proargnames = ARRAY['p_serie'] AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) = c_atr_nr) THEN
    RAISE EXCEPTION '20270319a post: fn_get_next_nr_factura nu are corpul / atributele livrate sau a fost recreata';
  END IF;
  IF (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_nr) q)
     IS DISTINCT FROM c_acl_nr THEN
    RAISE EXCEPTION '20270319a post: drepturile pe fn_get_next_nr_factura s-au schimbat';
  END IF;
  -- B: acelasi oid, corpul livrat, aceleasi drepturi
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
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid NOT IN (v_nr, v_stoc)) IS DISTINCT FROM current_setting('gazpet.f319_alte', true) THEN
    RAISE EXCEPTION '20270319a post: alte functii din public s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270319a_financiar_nr_factura_stoc_valuta:' || txid_current() THEN
    RAISE EXCEPTION '20270319a: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.f319_nr_oid', '', true);
  PERFORM set_config('gazpet.f319_stoc_oid', '', true);
  PERFORM set_config('gazpet.f319_alte', '', true);
END $post$;
NOTIFY pgrst, 'reload schema';
