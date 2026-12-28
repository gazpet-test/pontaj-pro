-- REVENIRE 20270325b_stocuri_cost_necunoscut. Versiunea 20270325200001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Pune la loc public.fn_stocuri_aplica_miscare() = corpul din productie dinaintea 20270325b, verbatim (md5 fara CR =
--   b56c13c686ad49f4c641eb461be371b5), prin CREATE OR REPLACE: acelasi oid, aceleasi drepturi / atribute.
-- Refuza daca functia NU e exact cea livrata de 20270325b (corp, DEFINER, proprietar, search_path, trigger-ul ei): o schimbare facuta intre
--   timp nu se rescrie orb.
-- Datele NU se ating: pozitiile de stoc care au ramas cu costul necunoscut cat a fost 20270325b aplicata raman asa (costul il pune omul in
--   Magazie); nimic din ce a scris regula noua nu e "gresit", doar mai prudent.
-- Ordinea (L15): se revine INAINTEA revenirii 20270325a (revenirea 20270325a refuza cat timp corpul de aici e instalat; preflight-ul 20270325a
--   cere corpul de azi al acestei functii); revenirea de aici nu depinde de 20270325a.
-- Ordinea lock-urilor (L06): LOCK TABLE stocuri_miscari SHARE ROW EXCLUSIVE la inceput (lock_timeout 2 s), apoi catalogul.
-- IZO_PORTI: neatins - doar trigger-ul costului mediu al stocului (stocuri / stocuri_miscari); fara izo / executie_*, fara SQL dinamic, fara storage
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270325b_stocuri_cost_necunoscut_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270325b revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270325b revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270325b revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
LOCK TABLE public.stocuri_miscari IN SHARE ROW EXCLUSIVE MODE;

DO $pre$
DECLARE
  -- C_REV inceput (md5 pe prosrc fara CR; scripts/achizitii/20270325a_corpuri.mjs)
  c_aplica_nou CONSTANT text := '3a3e3e5fc7fb9feefea0b0b50e0a257a';
  -- C_REV sfarsit
  c_trg_aplica CONSTANT text := 'CREATE TRIGGER trg_stocuri_aplica_miscare AFTER INSERT ON stocuri_miscari FOR EACH ROW EXECUTE FUNCTION fn_stocuri_aplica_miscare()';
  v_fn oid := to_regprocedure('public.fn_stocuri_aplica_miscare()');
  v_sm CONSTANT oid := 'public.stocuri_miscari'::regclass;
  v_st CONSTANT oid := 'public.stocuri'::regclass;
BEGIN
  IF v_fn IS NULL THEN
    RAISE EXCEPTION '20270325b revenire: fn_stocuri_aplica_miscare lipseste; nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_fn
                   AND md5(replace(p.prosrc, chr(13), '')) = c_aplica_nou AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'trigger'::regtype
                   AND NOT p.proretset AND p.pronargs = 0 AND NOT p.proisstrict AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_stocuri_aplica_miscare') <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_sm AND t.tgname = 'trg_stocuri_aplica_miscare' AND NOT t.tgisinternal
                      AND t.tgfoid = v_fn AND t.tgtype = 5 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0
                      AND regexp_replace(pg_get_triggerdef(t.oid), 'public\.', '', 'g') = c_trg_aplica)
     OR (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgfoid = v_fn) <> 1 THEN
    RAISE EXCEPTION '20270325b revenire: fn_stocuri_aplica_miscare / trigger-ul ei nu sunt cele livrate de 20270325b; nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.f325br_oid', v_fn::text, true);
  PERFORM set_config('gazpet.f325br_fn', (SELECT concat_ws(':', coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.prosecdef, p.provolatile, p.proisstrict, p.proparallel,
        p.proleakproof, p.procost, p.prorows, coalesce(p.proconfig::text, '-'), pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), coalesce(obj_description(p.oid, 'pg_proc'), '-'))
        FROM pg_proc p WHERE p.oid = v_fn), true);
  PERFORM set_config('gazpet.f325br_alte', (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_fn), true);
  PERFORM set_config('gazpet.f325br_trg', (SELECT 't' || count(*) || ':' || coalesce(md5(string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text,
        ',' ORDER BY t.tgrelid::regclass::text || '.' || t.tgname COLLATE "C")), '-')
        FROM pg_trigger t WHERE t.tgrelid IN (v_sm, v_st) AND NOT t.tgisinternal)
      || ' ' || (SELECT string_agg('r' || c.oid::regclass::text || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text, ' ' ORDER BY c.oid::regclass::text COLLATE "C") FROM pg_class c WHERE c.oid IN (v_sm, v_st)), true);
END $pre$;

-- 1. corpul din productie dinaintea 20270325b, verbatim (md5 fara CR = b56c13c686ad49f4c641eb461be371b5); acelasi oid, aceleasi drepturi
CREATE OR REPLACE FUNCTION public.fn_stocuri_aplica_miscare()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_id bigint; v_cant_veche numeric; v_cost_vechi numeric; v_cost_nou numeric;
BEGIN
  SELECT id, cantitate, cost_mediu INTO v_id, v_cant_veche, v_cost_vechi
    FROM public.stocuri
   WHERE locatie_tip = NEW.locatie_tip
     AND locatie_id IS NOT DISTINCT FROM NEW.locatie_id
     AND material_denumire = NEW.material_denumire;

  IF v_id IS NULL THEN
    -- poziție nouă; dacă e intrare cu preț, cost_mediu = prețul
    INSERT INTO public.stocuri (locatie_tip, locatie_id, material_denumire, um, cantitate, cost_mediu)
    VALUES (NEW.locatie_tip, NEW.locatie_id, NEW.material_denumire, NEW.um, NEW.delta,
            CASE WHEN NEW.delta > 0 AND NEW.pret_unitar IS NOT NULL THEN NEW.pret_unitar ELSE NULL END);
  ELSE
    IF NEW.delta > 0 AND NEW.pret_unitar IS NOT NULL THEN
      -- intrare cu preț → WAC. Dacă nu știm costul vechi, luăm prețul nou (ultimul cunoscut).
      IF v_cost_vechi IS NULL OR v_cant_veche <= 0 THEN
        v_cost_nou := NEW.pret_unitar;
      ELSE
        v_cost_nou := (v_cant_veche * v_cost_vechi + NEW.delta * NEW.pret_unitar)
                      / NULLIF(v_cant_veche + NEW.delta, 0);
      END IF;
      UPDATE public.stocuri
         SET cantitate = cantitate + NEW.delta, cost_mediu = v_cost_nou,
             um = COALESCE(um, NEW.um), updated_at = now()
       WHERE id = v_id;
    ELSE
      -- ieșire sau intrare fără preț → cost_mediu neschimbat
      UPDATE public.stocuri
         SET cantitate = cantitate + NEW.delta, um = COALESCE(um, NEW.um), updated_at = now()
       WHERE id = v_id;
    END IF;
  END IF;
  RETURN NEW;
END $function$;

-- --- Postconditii --------------------------------------------------------------------------------------------------------------------
DO $post$
DECLARE
  c_aplica_azi CONSTANT text := 'b56c13c686ad49f4c641eb461be371b5';
  v_fn oid := to_regprocedure('public.fn_stocuri_aplica_miscare()');
  v_sm CONSTANT oid := 'public.stocuri_miscari'::regclass;
  v_st CONSTANT oid := 'public.stocuri'::regclass;
BEGIN
  IF v_fn IS NULL OR v_fn::text IS DISTINCT FROM current_setting('gazpet.f325br_oid', true)
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = v_fn) IS DISTINCT FROM c_aplica_azi
     OR (SELECT concat_ws(':', coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.prosecdef, p.provolatile, p.proisstrict, p.proparallel,
        p.proleakproof, p.procost, p.prorows, coalesce(p.proconfig::text, '-'), pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), coalesce(obj_description(p.oid, 'pg_proc'), '-'))
        FROM pg_proc p WHERE p.oid = v_fn) IS DISTINCT FROM current_setting('gazpet.f325br_fn', true) THEN
    RAISE EXCEPTION '20270325b revenire post: fn_stocuri_aplica_miscare nu are corpul de dinainte sau i s-au schimbat oid-ul / drepturile / atributele';
  END IF;
  IF (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_fn) IS DISTINCT FROM current_setting('gazpet.f325br_alte', true) THEN
    RAISE EXCEPTION '20270325b revenire post: alte functii din public s-au schimbat';
  END IF;
  IF (SELECT 't' || count(*) || ':' || coalesce(md5(string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text,
        ',' ORDER BY t.tgrelid::regclass::text || '.' || t.tgname COLLATE "C")), '-')
        FROM pg_trigger t WHERE t.tgrelid IN (v_sm, v_st) AND NOT t.tgisinternal)
      || ' ' || (SELECT string_agg('r' || c.oid::regclass::text || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text, ' ' ORDER BY c.oid::regclass::text COLLATE "C") FROM pg_class c WHERE c.oid IN (v_sm, v_st))
     IS DISTINCT FROM current_setting('gazpet.f325br_trg', true) THEN
    RAISE EXCEPTION '20270325b revenire post: trigger-ele / drepturile pe stocuri sau stocuri_miscari s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270325b_stocuri_cost_necunoscut_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270325b revenire: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.f325br_oid', '', true);
  PERFORM set_config('gazpet.f325br_fn', '', true);
  PERFORM set_config('gazpet.f325br_alte', '', true);
  PERFORM set_config('gazpet.f325br_trg', '', true);
END $post$;
