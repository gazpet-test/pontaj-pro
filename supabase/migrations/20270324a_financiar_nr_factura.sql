-- Version 20270324100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270324a - Financiar: numarul automat de factura sare peste numerele deja folosite si refuza clar seriile necunoscute.
--   Partea de numerotare din #1529 (20270319a), livrata SEPARAT: corpul functiei e cel revizuit acolo (Astra r63: contorul, drepturile,
--   revenirea = inchise; proba pe clona verde: 439, 440; doua sesiuni 439 / 440). Stocul in valuta ramane in #1529.
-- Fapte (productie, 26.12.2026, coordonatoarea): contorul seriei GAZ = 407, ultima factura GAZ = 438 -> numarul automat da 408, deja
--   folosit: emiterea din Situatii de plata cade cu "numar folosit" pana trece de 438 (numerele se scriu azi de mana). Corpul DE AZI al
--   fn_get_next_nr_factura (pg_get_functiondef, 26.12 23:27) e in supabase/tests/fixtures/20270324a_fn_get_next_nr_factura_azi.sql: poarta de
--   rol pe profiles (owner / superadmin / admin_logistica / contabilitate), UPDATE facturi_serii_counter SET last_nr = last_nr + 1 pe serie,
--   RETURN last_nr; pe o serie care nu e in contor intoarce NULL (ecranul salveaza apoi nr = NULL si cade cu o eroare de coloana).
-- Ce face (o tranzactie; o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   public.fn_get_next_nr_factura(text): CREATE OR REPLACE (acelasi oid, aceleasi drepturi, acelasi proprietar / DEFINER / search_path) cu
--   corpul de azi verificat pe md5 (c_contor_azi) si rescris astfel: lacat consultativ pe serie -> poarta de rol IDENTICA cu cea de azi ->
--   urmatorul numar = greatest(contor, max(nr) al seriei din facturi_emise) + 1, scris in contor (UPDATE ... RETURNING) -> seria care nu e in
--   contor = refuz clar (FACT_NR_SERIE), nu NULL. Clientii (Financiar, Situatii de plata) cheama acelasi nume cu acelasi parametru: neschimbati.
-- NU face: nicio scriere de date la aplicare, nicio schimbare de tabele / politici / trigger-e / alte functii / drepturi. Un numar scris de
--   mana aberant (ex. 999999) muta contorul acolo la urmatorul apel (greatest): readucerea lui e o corectie de date, cu omul (notat in PR).
-- Fisa de securitate a-e: (a) nu citeste continut extern; (b) consuma numere din contor ca azi (contorul poate sari peste numerele deja
--   folosite); (c) DEFINER postgres, ca azi; (d) aceiasi apelanti ca azi (ACL neschimbat: authenticated, service_role; poarta de rol din corp
--   neschimbata); (e) nicio actiune noua fara om.
-- Ordinea lock-urilor (L06): lacat consultativ pe serie -> randul contorului (UPDATE); facturi_emise doar citit.
--   La aplicare: CREATE OR REPLACE pe randul din pg_proc al functiei, fara lock pe tabele.
-- Revenire: supabase/revenire/20270324a_financiar_nr_factura_ROLLBACK.sql (corpul de azi VERBATIM din fixture).
--   Proba pe clona: supabase/tests/20270324a_financiar_nr_factura_clona.sql. Proba locala PGlite: scripts/pglite/test_financiar_nr_factura_local.mjs.
-- IZO_PORTI: neatins - doar functia de numerotare a facturilor; fara izo / executie_*, fara SQL dinamic, fara storage
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270324a_financiar_nr_factura:' || txid_current() THEN
    RAISE EXCEPTION '20270324a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270324a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270324a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $pre$
DECLARE
  -- C_PRE inceput (md5 pe prosrc fara CR; scripts/financiar/20270324a_corpuri.mjs)
  -- corpul DE AZI al fn_get_next_nr_factura (fixture supabase/tests/fixtures/20270324a_fn_get_next_nr_factura_azi.sql, din productie 26.12.2026)
  c_contor_azi CONSTANT text := 'a5bc9cce0f5b6658828ff4f82b82a373';
  -- C_PRE sfarsit
  -- drepturile de azi, exacte: beneficiar|cine a dat|drept|transmisibil (ordine COLLATE "C")
  c_acl_nr CONSTANT text[] := ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false', 'service_role|postgres|EXECUTE|false'];
  -- atributele care NU sunt in prosrc si pe care CREATE OR REPLACE le rescrie (argumentele cu valorile implicite, tipul intors, STRICT,
  -- PARALLEL, LEAKPROOF, COST, ROWS): exact cele de azi, altfel o schimbare facuta intre timp ar fi suprascrisa in tacere
  c_atr_nr CONSTANT text := 'p_serie text|integer|f|u|f|100|0';
  v_nr oid := to_regprocedure('public.fn_get_next_nr_factura(text)');
BEGIN
  IF v_nr IS NULL THEN
    RAISE EXCEPTION '20270324a: fn_get_next_nr_factura(text) lipseste - nimic schimbat';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_get_next_nr_factura') <> 1 THEN
    RAISE EXCEPTION '20270324a: fn_get_next_nr_factura are mai multe forme - nimic schimbat';
  END IF;
  -- functia de azi = exact corpul revizuit (fixture), plpgsql, DEFINER, volatila, intoarce integer, un parametru numit p_serie
  -- (CREATE OR REPLACE cere acelasi nume de parametru), proprietar postgres, search_path fix
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_nr AND md5(replace(p.prosrc, chr(13), '')) = c_contor_azi
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.provolatile = 'v'
                   AND p.prosecdef AND p.prokind = 'f' AND p.prorettype = 'integer'::regtype AND NOT p.proretset AND p.pronargs = 1
                   AND p.proargnames = ARRAY['p_serie'] AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) = c_atr_nr) THEN
    RAISE EXCEPTION '20270324a: fn_get_next_nr_factura nu e in forma revizuita (corp / plpgsql / DEFINER / integer / p_serie / proprietar / search_path / STRICT / PARALLEL / argumente) - nimic schimbat';
  END IF;
  IF (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_nr) q)
     IS DISTINCT FROM c_acl_nr THEN
    RAISE EXCEPTION '20270324a: drepturile pe fn_get_next_nr_factura nu sunt cele de azi (postgres, authenticated, service_role: EXECUTE) - nimic schimbat';
  END IF;
  -- coloanele citite / scrise de corpul nou (tip exact; last_nr NOT NULL, ca greatest(...) + 1 sa fie mereu un numar)
  IF (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN '!' ELSE '' END,
                        ',' ORDER BY c.relname, a.attname)
        FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
       WHERE c.relnamespace = 'public'::regnamespace AND NOT a.attisdropped AND (c.relname, a.attname) IN (
             ('facturi_emise', 'serie'), ('facturi_emise', 'nr'), ('facturi_serii_counter', 'serie'), ('facturi_serii_counter', 'last_nr'),
             ('profiles', 'id'), ('profiles', 'is_owner'), ('profiles', 'role')))
     IS DISTINCT FROM 'facturi_emise.nr:integer!,facturi_emise.serie:text!,facturi_serii_counter.last_nr:integer!,facturi_serii_counter.serie:text!,profiles.id:uuid!,profiles.is_owner:boolean!,profiles.role:text!' THEN
    RAISE EXCEPTION '20270324a: coloanele facturi / contor / profiles nu sunt cele asteptate - nimic schimbat';
  END IF;
  -- contorul: un singur rand pe serie (index unic exact pe serie, nepartial, fara expresii, VALID / gata / viu), iar postgres il vede si
  -- il scrie (RLS nu e FORCE)
  IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = to_regclass('public.facturi_serii_counter') AND i.indisunique AND i.indpred IS NULL
                   AND i.indisvalid AND i.indisready AND i.indislive AND i.indexprs IS NULL
                   AND i.indnkeyatts = 1 AND i.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attname = 'serie'))
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.facturi_serii_counter') AND NOT c.relforcerowsecurity
                   AND (pg_get_userbyid(c.relowner) = 'postgres' OR EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname = 'postgres' AND r.rolbypassrls))) THEN
    RAISE EXCEPTION '20270324a: facturi_serii_counter nu are unicitate pe serie sau postgres nu-l vede integral - nimic schimbat';
  END IF;
  -- facturile: un numar o singura data pe serie (index unic VALID pe exact (serie, nr), nepartial, fara expresii). Lipsa lui = refuz:
  -- introducerea lui e o schimbare separata, cu aprobare (o factura cu numar scris de mana, concurenta, ar putea primi acelasi numar).
  IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = to_regclass('public.facturi_emise') AND i.indisunique AND i.indpred IS NULL
                   AND i.indisvalid AND i.indisready AND i.indislive AND i.indexprs IS NULL AND i.indnkeyatts = 2
                   AND (SELECT array_agg(a.attname::text ORDER BY a.attname::text) FROM pg_attribute a
                         WHERE a.attrelid = i.indrelid AND a.attnum IN (i.indkey[0], i.indkey[1])) = ARRAY['nr', 'serie']
                   AND i.indkey[0] <> 0 AND i.indkey[1] <> 0) THEN
    RAISE EXCEPTION '20270324a: facturi_emise nu are unicitate valida pe (serie, nr) - nimic schimbat';
  END IF;
  -- fotografia INAINTE (postconditiile o compara): oid-ul functiei si restul functiilor din public
  PERFORM set_config('gazpet.f324_nr_oid', v_nr::text, true);
  PERFORM set_config('gazpet.f324_alte', (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_nr), true);
END $pre$;

-- --- Numarul automat de factura (acelasi oid si aceleasi drepturi: CREATE OR REPLACE) ----------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_get_next_nr_factura(p_serie text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_nr integer;
  v_max integer;
BEGIN
  -- 20270324a. Ordinea lock-urilor (L06): 1 lacatul consultativ al seriei -> 2 randul contorului (UPDATE ... RETURNING). facturi_emise doar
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

-- --- Postconditii --------------------------------------------------------------------------------------------------------------------
DO $post$
DECLARE
  -- C_POST inceput (md5 pe prosrc fara CR al corpului de mai sus; scripts/financiar/20270324a_corpuri.mjs)
  c_numar CONSTANT text := '44bcad6dcfee18fed68efa4b8f859cae';
  -- C_POST sfarsit
  c_acl_nr CONSTANT text[] := ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false', 'service_role|postgres|EXECUTE|false'];
  c_atr_nr CONSTANT text := 'p_serie text|integer|f|u|f|100|0';
  v_nr oid := to_regprocedure('public.fn_get_next_nr_factura(text)');
BEGIN
  -- acelasi oid, corpul livrat, aceleasi atribute si drepturi ca inainte
  IF v_nr IS NULL OR v_nr::text IS DISTINCT FROM current_setting('gazpet.f324_nr_oid', true)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_nr
                   AND md5(replace(p.prosrc, chr(13), '')) = c_numar AND p.provolatile = 'v'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
                   AND p.prosecdef AND p.prokind = 'f' AND p.prorettype = 'integer'::regtype AND NOT p.proretset AND p.pronargs = 1
                   AND p.proargnames = ARRAY['p_serie'] AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                   AND concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) = c_atr_nr) THEN
    RAISE EXCEPTION '20270324a post: fn_get_next_nr_factura nu are corpul / atributele livrate sau a fost recreata';
  END IF;
  IF (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_nr) q)
     IS DISTINCT FROM c_acl_nr THEN
    RAISE EXCEPTION '20270324a post: drepturile pe fn_get_next_nr_factura s-au schimbat';
  END IF;
  -- restul functiilor din public: neschimbate
  IF (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_nr) IS DISTINCT FROM current_setting('gazpet.f324_alte', true) THEN
    RAISE EXCEPTION '20270324a post: alte functii din public s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270324a_financiar_nr_factura:' || txid_current() THEN
    RAISE EXCEPTION '20270324a: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.f324_nr_oid', '', true);
  PERFORM set_config('gazpet.f324_alte', '', true);
END $post$;
NOTIFY pgrst, 'reload schema';
