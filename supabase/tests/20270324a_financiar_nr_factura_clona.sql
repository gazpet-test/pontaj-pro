-- Proba pe CLONA pentru 20270324a (numarul automat de factura). O ruleaza sesiunea coordonatoare, DOAR pe clona, DUPA aplicarea
-- migrarii prin runner (apply -> revenire -> re-apply, ca de obicei). NU pe productie.
--   psql -X -v ON_ERROR_STOP=1 -v serie=GAZ -f supabase/tests/20270324a_financiar_nr_factura_clona.sql
-- Tot ce scrie e intr-O tranzactie ANULATA la final (ROLLBACK): clona ramane cum era. ASCII, fara CR / BOM, fara \ir.
-- Ce dovedeste:
--   A1. contorul seriei RAMAS IN URMA (ca azi: GAZ 407, ultima factura 438): numarul automat = max(nr) + 1, apoi + 2 (contorul adus la zi);
--   A2. contorul INAINTE (peste max): numarul = contor + 1, ca pana acum;
--   A3. apelul se face ca utilizator logat (rol authenticated + JWT de owner), pe calea ecranelor; drepturile functiei = cele de azi
--       (authenticated + service_role, nu anon / PUBLIC);
--   A4. utilizator fara drepturi: refuz EXACT al portii de rol (P0001 "Acces interzis", ca azi; alta eroare se propaga), contorul neschimbat;
--   A5. o serie care NU e in contor: refuz clar (FACT_NR_SERIE), nu NULL; nimic scris; seria goala / NULL: refuz.
-- Concurenta (doua sesiuni pe aceeasi serie) nu se poate dovedi dintr-un singur psql: a fost rulata de coordonatoare pe versiunea combinata
--   (#1529; 439 / 440 in doua sesiuni) pe acelasi corp de functie.
-- Iesirea: NOTICE "OK ..." / "NEACOPERIT ..." si, la final, "PROBA_20270324a_GATA"; orice abatere = EXCEPTION (ON_ERROR_STOP) si ROLLBACK.
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = public, pg_temp;
SELECT set_config('proba.serie', :'serie', true);

-- 0. preconditii: migrarea aplicata (corpul livrat), owner pentru JWT, seria cu facturi
DO $pre$
BEGIN
  IF (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = to_regprocedure('public.fn_get_next_nr_factura(text)')) IS DISTINCT FROM '44bcad6dcfee18fed68efa4b8f859cae' THEN
    RAISE EXCEPTION 'PROBA: 20270324a nu e aplicata pe clona (corpul livrat lipseste)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.facturi_emise WHERE serie = current_setting('proba.serie'))
     OR NOT EXISTS (SELECT 1 FROM public.facturi_serii_counter WHERE serie = current_setting('proba.serie')) THEN
    RAISE EXCEPTION 'PROBA: seria % nu are facturi sau contor pe clona', current_setting('proba.serie');
  END IF;
  PERFORM set_config('proba.owner', (SELECT p.id::text FROM public.profiles p WHERE p.is_owner IS TRUE ORDER BY p.id LIMIT 1), true);
  IF coalesce(current_setting('proba.owner', true), '') = '' THEN RAISE EXCEPTION 'PROBA: niciun owner pe clona'; END IF;
  -- A3: drepturile functiei = cele de azi (ecranele o cheama ca authenticated); anon / PUBLIC nu
  IF NOT has_function_privilege('authenticated', 'public.fn_get_next_nr_factura(text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.fn_get_next_nr_factura(text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_get_next_nr_factura(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'PROBA: drepturile pe fn_get_next_nr_factura nu sunt cele de azi';
  END IF;
  RAISE NOTICE 'OK migrarea aplicata; drepturile functiei de numerotare = cele de azi';
END $pre$;

-- A1. contorul ramas in urma: il coboram (in tranzactia anulata) la max - 5, ca situatia de azi
UPDATE public.facturi_serii_counter SET last_nr = (SELECT max(nr) - 5 FROM public.facturi_emise WHERE serie = current_setting('proba.serie'))
 WHERE serie = current_setting('proba.serie');
SELECT set_config('proba.max', (SELECT max(nr)::text FROM public.facturi_emise WHERE serie = current_setting('proba.serie')), true);
SELECT set_config('request.jwt.claim.sub', current_setting('proba.owner'), true);
SELECT set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('proba.owner'))::text, true);
SET LOCAL ROLE authenticated;
SELECT set_config('proba.n1', public.fn_get_next_nr_factura(current_setting('proba.serie'))::text, true);
SELECT set_config('proba.n2', public.fn_get_next_nr_factura(current_setting('proba.serie'))::text, true);
RESET ROLE;
DO $a1$
DECLARE v_max integer := current_setting('proba.max')::integer;
BEGIN
  IF current_setting('proba.n1')::integer IS DISTINCT FROM v_max + 1 OR current_setting('proba.n2')::integer IS DISTINCT FROM v_max + 2 THEN
    RAISE EXCEPTION 'PROBA A1: contor in urma -> % si % (asteptat % si %)', current_setting('proba.n1'), current_setting('proba.n2'), v_max + 1, v_max + 2;
  END IF;
  IF (SELECT last_nr FROM public.facturi_serii_counter WHERE serie = current_setting('proba.serie')) IS DISTINCT FROM v_max + 2 THEN
    RAISE EXCEPTION 'PROBA A1: contorul nu a ramas la ultimul numar dat';
  END IF;
  RAISE NOTICE 'OK A1 contor in urma: % apoi % (max pe serie %)', v_max + 1, v_max + 2, v_max;
END $a1$;

-- A2. contorul inainte (peste max): numarul urmeaza contorul, ca pana acum
UPDATE public.facturi_serii_counter SET last_nr = current_setting('proba.max')::integer + 10 WHERE serie = current_setting('proba.serie');
SET LOCAL ROLE authenticated;
SELECT set_config('proba.n3', public.fn_get_next_nr_factura(current_setting('proba.serie'))::text, true);
RESET ROLE;
DO $a2$
BEGIN
  IF current_setting('proba.n3')::integer IS DISTINCT FROM current_setting('proba.max')::integer + 11 THEN
    RAISE EXCEPTION 'PROBA A2: contor inainte -> % (asteptat %)', current_setting('proba.n3'), current_setting('proba.max')::integer + 11;
  END IF;
  RAISE NOTICE 'OK A2 contor inainte: %', current_setting('proba.n3');
END $a2$;

-- A4. utilizator FARA drepturi (nu owner, rol in afara celor cu facturi): refuz, contorul neschimbat
DO $a4$
DECLARE v_u text; v_inainte integer; v_ok boolean := false;
BEGIN
  SELECT p.id::text INTO v_u FROM public.profiles p
   WHERE p.is_owner IS NOT TRUE AND coalesce(p.role, '') NOT IN ('superadmin', 'admin_logistica', 'contabilitate', 'admin') ORDER BY p.id LIMIT 1;
  IF v_u IS NULL THEN RAISE NOTICE 'NEACOPERIT A4: niciun utilizator fara drepturi pe clona'; RETURN; END IF;
  SELECT last_nr INTO v_inainte FROM public.facturi_serii_counter WHERE serie = current_setting('proba.serie');
  PERFORM set_config('request.jwt.claim.sub', v_u, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', v_u)::text, true);
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM public.fn_get_next_nr_factura(current_setting('proba.serie'));
    v_ok := true;
  EXCEPTION WHEN OTHERS THEN
    -- doar refuzul portii de rol dovedeste ceva (RAISE EXCEPTION fara ERRCODE = P0001, mesajul de azi); orice alta eroare
    -- (lock_timeout, eroare interna) se propaga, nu trece drept "OK"
    IF SQLSTATE <> 'P0001' OR SQLERRM <> 'Acces interzis' THEN RAISE; END IF;
    RAISE NOTICE 'OK A4 refuz pentru utilizator fara drepturi (% %)', SQLSTATE, SQLERRM;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', current_setting('proba.owner'), true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('proba.owner'))::text, true);
  IF v_ok THEN RAISE EXCEPTION 'PROBA A4: utilizatorul fara drepturi a primit un numar'; END IF;
  IF (SELECT last_nr FROM public.facturi_serii_counter WHERE serie = current_setting('proba.serie')) IS DISTINCT FROM v_inainte THEN
    RAISE EXCEPTION 'PROBA A4: contorul s-a schimbat dupa refuz';
  END IF;
END $a4$;

-- A5. o serie care nu e in contor: refuz clar (FACT_NR_SERIE), nu NULL; nimic scris in contor. Seria goala / NULL: refuz.
DO $a5$
DECLARE v_serie text := 'PROBA-' || substr(md5(random()::text), 1, 8); v_n integer; v_cnt bigint; v_rez text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.facturi_serii_counter WHERE serie = v_serie) THEN RAISE EXCEPTION 'PROBA A5: seria de proba exista deja'; END IF;
  SELECT count(*) INTO v_cnt FROM public.facturi_serii_counter;
  BEGIN
    SET LOCAL ROLE authenticated;
    v_n := public.fn_get_next_nr_factura(v_serie);
    v_rez := 'a intors ' || coalesce(v_n::text, 'NULL');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'FACT_NR_SERIE:%' THEN RAISE EXCEPTION 'PROBA A5: refuz cu alt mesaj: % (%)', SQLERRM, SQLSTATE; END IF;
    v_rez := NULL;
  END;
  RESET ROLE;
  IF v_rez IS NOT NULL THEN RAISE EXCEPTION 'PROBA A5: seria necunoscuta nu a fost refuzata (%)', v_rez; END IF;
  IF (SELECT count(*) FROM public.facturi_serii_counter) IS DISTINCT FROM v_cnt THEN RAISE EXCEPTION 'PROBA A5: contorul s-a schimbat'; END IF;
  BEGIN
    SET LOCAL ROLE authenticated;
    v_n := public.fn_get_next_nr_factura(NULL);
    v_rez := 'a intors ' || coalesce(v_n::text, 'NULL');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'FACT_NR_SERIE:%' THEN RAISE EXCEPTION 'PROBA A5: seria NULL refuzata cu alt mesaj: % (%)', SQLERRM, SQLSTATE; END IF;
    v_rez := NULL;
  END;
  RESET ROLE;
  IF v_rez IS NOT NULL THEN RAISE EXCEPTION 'PROBA A5: seria NULL nu a fost refuzata (%)', v_rez; END IF;
  RAISE NOTICE 'OK A5 seria necunoscuta / NULL: refuz FACT_NR_SERIE, contorul neschimbat';
END $a5$;

SELECT 'PROBA_20270324a_GATA' AS rezultat;
ROLLBACK;
