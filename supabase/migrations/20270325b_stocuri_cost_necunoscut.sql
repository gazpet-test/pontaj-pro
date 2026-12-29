-- Version 20270325200000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270325b - Stocuri: costul mediu NECUNOSCUT (NULL) al unei pozitii cu cantitate ramane necunoscut la o intrare cu pret (review r5 al PR #1540,
--   P1.3; regula e aceeasi pentru orice moneda - pretul miscarii e deja in lei cand ajunge aici).
-- Fapt (trigger-ul de azi, productie): o pozitie cu 100 buc si cost_mediu NULL primeste 1 buc la 50 lei -> cost_mediu 50 pe toate cele 101 buc
--   (valoare 5.050 lei in loc de 50 lei cunoscuti). Costul "necunoscut" e o stare deliberata in Magazie (se afiseaza "-", valoarea grupului e
--   "partiala", butonul "Sterge cost" il pune NULL) - nu o lipsa pe care sa o umple prima intrare cu pret.
-- Ce face (o tranzactie; o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   public.fn_stocuri_aplica_miscare() (trigger AFTER INSERT pe stocuri_miscari, DEFINER): CREATE OR REPLACE cu corpul de AZI (productie,
--   verificat pe md5) + DOUA inlocuiri numarate (scripts/achizitii/20270325a_corpuri.mjs, INLOCUIRI_APLICA): (1) ramura "cost vechi NULL sau
--   cantitate <= 0 -> pretul nou" devine: cantitate <= 0 -> pretul nou (pozitia goala, ca azi); cost vechi NULL cu cantitate > 0 -> ramane NULL;
--   altfel media ponderata, ca azi; (2) (review r5 runda 2 + 3) transfer_in FARA pret - fn_transfer_executa trimite pretul = costul sursei, deci
--   NULL inseamna "costul sursei necunoscut" - si intrare_achizitie FARA pret (linia comenzii fara pret: valoarea marfii necunoscuta) fac
--   necunoscut costul destinatiei (10 buc la 20 + 1 buc fara cost nu sunt 220 lei cunoscuti; azi destinatia ramanea la 20, iar transportul direct
--   ducea apoi costul vechi al sediului spre proiect ca pret "cunoscut"). Pozitia noua, iesirile si ajustarea fara pret (pastreaza costul, ca azi):
--   neschimbate.
--   Oid / ACL / atribute neschimbate.
-- Efecte in lant (aceeasi regula peste tot, fara exceptii): intrarile din comenzi (fn_cf_intra_stoc, in lei), transferurile (transfer_in cu
--   pret = costul sursei: destinatie cu cost necunoscut ramane necunoscuta; sursa cu cost necunoscut face destinatia necunoscuta), ajustarile cu
--   pret din Magazie. Magazia de productie are tabelul si calculul ei (productie_materiale), neatinse.
-- NU face: nicio scriere de date, nicio corectare a istoricului (pozitiile care au luat deja un cost din prima intrare raman cum sunt; le
--   corecteaza omul in Magazie), nicio schimbare de drepturi / politici / alte functii.
-- Ordinea (L15): se aplica DUPA 20270325a (al carei preflight cere corpul de AZI al acestei functii) si se revine INAINTEA revenirii 20270325a
--   daca se vrea reaplicarea ei; preflight-ul de aici cere 20270325a aplicata (coloana curs_ron + corpul livrat al fn_cf_intra_stoc).
-- Fisa de securitate a-e: (a) nu citeste continut extern; (b) scrie stocuri.cost_mediu ca azi (din trigger), doar mai rar; (c) DEFINER ca
--   azi, acelasi proprietar / drepturi; (d) aceiasi apelanti (trigger-ul); (e) nicio actiune noua fara om.
-- Ordinea lock-urilor (L06): LOCK TABLE stocuri_miscari SHARE ROW EXCLUSIVE la inceput (nicio miscare nu intra cat se schimba corpul;
--   lock_timeout 2 s), apoi catalogul. Nimic altceva nu se blocheaza.
-- Revenire: supabase/revenire/20270325b_stocuri_cost_necunoscut_ROLLBACK.sql (corpul de azi verbatim). Proba pe clona:
--   supabase/tests/20270325b_stocuri_cost_necunoscut_clona.sql. Proba locala PGlite: scripts/pglite/test_achizitii_curs_valuta_local.mjs t7.
-- IZO_PORTI: neatins - doar trigger-ul costului mediu al stocului (stocuri / stocuri_miscari); fara izo / executie_*, fara SQL dinamic, fara storage
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270325b_stocuri_cost_necunoscut:' || txid_current() THEN
    RAISE EXCEPTION '20270325b: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270325b: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270325b: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
LOCK TABLE public.stocuri_miscari IN SHARE ROW EXCLUSIVE MODE;

DO $pre$
DECLARE
  -- C_PRE inceput (md5 pe prosrc fara CR; scripts/achizitii/20270325a_corpuri.mjs)
  c_aplica_azi CONSTANT text := 'b56c13c686ad49f4c641eb461be371b5';
  c_intra_325a CONSTANT text := '6f873b96f17e15219ea2171a9ed81621';
  -- C_PRE sfarsit
  c_trg_aplica CONSTANT text := 'CREATE TRIGGER trg_stocuri_aplica_miscare AFTER INSERT ON stocuri_miscari FOR EACH ROW EXECUTE FUNCTION fn_stocuri_aplica_miscare()';
  v_fn oid := to_regprocedure('public.fn_stocuri_aplica_miscare()');
  v_sm CONSTANT oid := 'public.stocuri_miscari'::regclass;
  v_st CONSTANT oid := 'public.stocuri'::regclass;
BEGIN
  IF v_fn IS NULL THEN
    RAISE EXCEPTION '20270325b: fn_stocuri_aplica_miscare lipseste - nimic schimbat';
  END IF;
  -- 20270325a aplicata (ordinea migrarilor: preflight-ul ei cere corpul de azi al acestei functii)
  IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.comenzi_furnizor'::regclass AND a.attname = 'curs_ron' AND NOT a.attisdropped)
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)')) IS DISTINCT FROM c_intra_325a THEN
    RAISE EXCEPTION '20270325b: necesita 20270325a aplicata (curs_ron + corpul livrat al fn_cf_intra_stoc) - nimic schimbat';
  END IF;
  -- functia: corpul de azi exact, DEFINER, VOLATILE, plpgsql, trigger, proprietar postgres, search_path, nu STRICT; o singura functie cu acest nume
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_fn
                   AND md5(replace(p.prosrc, chr(13), '')) = c_aplica_azi AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'trigger'::regtype
                   AND NOT p.proretset AND p.pronargs = 0 AND NOT p.proisstrict AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_stocuri_aplica_miscare') <> 1 THEN
    RAISE EXCEPTION '20270325b: fn_stocuri_aplica_miscare nu e in forma din productie (corp / DEFINER / proprietar / search_path / STRICT) - nimic schimbat';
  END IF;
  -- trigger-ul: AFTER INSERT pe stocuri_miscari, FOR EACH ROW, activ, definitia exacta; functia e folosita de UN singur trigger
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_sm AND t.tgname = 'trg_stocuri_aplica_miscare' AND NOT t.tgisinternal
                   AND t.tgfoid = v_fn AND t.tgtype = 5 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0
                   AND regexp_replace(pg_get_triggerdef(t.oid), 'public\.', '', 'g') = c_trg_aplica)
     OR (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgfoid = v_fn) <> 1 THEN
    RAISE EXCEPTION '20270325b: trigger-ul trg_stocuri_aplica_miscare nu e cel asteptat - nimic schimbat';
  END IF;
  -- coloanele citite / scrise (tip exact)
  IF (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN '!' ELSE '' END,
                        ',' ORDER BY c.relname, a.attname)
        FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
       WHERE c.oid IN (v_sm, v_st) AND NOT a.attisdropped AND (c.relname, a.attname) IN (
             ('stocuri', 'cantitate'), ('stocuri', 'cost_mediu'), ('stocuri', 'material_denumire'), ('stocuri', 'locatie_tip'), ('stocuri', 'locatie_id'),
             ('stocuri_miscari', 'delta'), ('stocuri_miscari', 'pret_unitar'), ('stocuri_miscari', 'material_denumire'), ('stocuri_miscari', 'locatie_tip'), ('stocuri_miscari', 'locatie_id'),
             ('stocuri_miscari', 'tip')))
     IS DISTINCT FROM 'stocuri.cantitate:numeric(15,3)!,stocuri.cost_mediu:numeric,stocuri.locatie_id:bigint,stocuri.locatie_tip:text!,stocuri.material_denumire:text!,'
       || 'stocuri_miscari.delta:numeric!,stocuri_miscari.locatie_id:bigint,stocuri_miscari.locatie_tip:text!,stocuri_miscari.material_denumire:text!,stocuri_miscari.pret_unitar:numeric,stocuri_miscari.tip:text!' THEN
    RAISE EXCEPTION '20270325b: coloanele stocuri / stocuri_miscari nu sunt cele asteptate - nimic schimbat';
  END IF;
  -- fotografia INAINTE (postconditiile o compara): oid-ul, drepturile si atributele functiei, restul functiilor din public, trigger-ele celor doua tabele
  PERFORM set_config('gazpet.f325b_oid', v_fn::text, true);
  PERFORM set_config('gazpet.f325b_fn', (SELECT concat_ws(':', coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.prosecdef, p.provolatile, p.proisstrict, p.proparallel,
        p.proleakproof, p.procost, p.prorows, coalesce(p.proconfig::text, '-'), pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), coalesce(obj_description(p.oid, 'pg_proc'), '-'))
        FROM pg_proc p WHERE p.oid = v_fn), true);
  PERFORM set_config('gazpet.f325b_alte', (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_fn), true);
  PERFORM set_config('gazpet.f325b_trg', (SELECT 't' || count(*) || ':' || coalesce(md5(string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text,
        ',' ORDER BY t.tgrelid::regclass::text || '.' || t.tgname COLLATE "C")), '-')
        FROM pg_trigger t WHERE t.tgrelid IN (v_sm, v_st) AND NOT t.tgisinternal)
      || ' ' || (SELECT string_agg('r' || c.oid::regclass::text || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text, ' ' ORDER BY c.oid::regclass::text COLLATE "C") FROM pg_class c WHERE c.oid IN (v_sm, v_st)), true);
END $pre$;

-- --- 1. Trigger-ul costului mediu: corpul de azi + doua inlocuiri (costul necunoscut ramane / devine necunoscut) --------------------------------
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
      -- intrare cu preț → WAC. 20270325b: o poziție CU cantitate și cu costul necunoscut (NULL) rămâne cu costul necunoscut - prețul noii
      -- intrări nu se întinde peste cantitatea veche (100 buc fără cost + 1 buc la 50 lei nu fac 5.050 lei); costul îl pune omul în Magazie.
      -- Poziția goală (cantitate <= 0) ia prețul noii intrări, ca până acum.
      IF v_cant_veche <= 0 THEN
        v_cost_nou := NEW.pret_unitar;
      ELSIF v_cost_vechi IS NULL THEN
        v_cost_nou := NULL;
      ELSE
        v_cost_nou := (v_cant_veche * v_cost_vechi + NEW.delta * NEW.pret_unitar)
                      / NULLIF(v_cant_veche + NEW.delta, 0);
      END IF;
      UPDATE public.stocuri
         SET cantitate = cantitate + NEW.delta, cost_mediu = v_cost_nou,
             um = COALESCE(um, NEW.um), updated_at = now()
       WHERE id = v_id;
    ELSIF NEW.delta > 0 AND NEW.tip IN ('transfer_in', 'intrare_achizitie') THEN
      -- 20270325b: transfer FĂRĂ preț = costul sursei era necunoscut; intrare din comandă FĂRĂ preț = valoarea mărfii e necunoscută.
      -- Cantitatea primită are cost necunoscut, deci și media destinației devine necunoscută (10 buc la 20 lei + 1 buc fără cost nu fac
      -- 220 lei cunoscuți; transportul direct nu mai duce un cost "cunoscut" spre proiect); costul îl pune omul în Magazie.
      -- Ajustarea fără preț (corecție de cantitate) păstrează costul, ca până acum.
      UPDATE public.stocuri
         SET cantitate = cantitate + NEW.delta, cost_mediu = NULL, um = COALESCE(um, NEW.um), updated_at = now()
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
  -- C_POST inceput (md5 pe prosrc fara CR al corpului de mai sus; scripts/achizitii/20270325a_corpuri.mjs)
  c_aplica_nou CONSTANT text := '3a3e3e5fc7fb9feefea0b0b50e0a257a';
  -- C_POST sfarsit
  v_fn oid := to_regprocedure('public.fn_stocuri_aplica_miscare()');
  v_sm CONSTANT oid := 'public.stocuri_miscari'::regclass;
  v_st CONSTANT oid := 'public.stocuri'::regclass;
BEGIN
  -- acelasi oid, corpul livrat; drepturile, proprietarul si atributele exact ca inainte (fotografia)
  IF v_fn IS NULL OR v_fn::text IS DISTINCT FROM current_setting('gazpet.f325b_oid', true)
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = v_fn) IS DISTINCT FROM c_aplica_nou
     OR (SELECT concat_ws(':', coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.prosecdef, p.provolatile, p.proisstrict, p.proparallel,
        p.proleakproof, p.procost, p.prorows, coalesce(p.proconfig::text, '-'), pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), coalesce(obj_description(p.oid, 'pg_proc'), '-'))
        FROM pg_proc p WHERE p.oid = v_fn) IS DISTINCT FROM current_setting('gazpet.f325b_fn', true) THEN
    RAISE EXCEPTION '20270325b post: fn_stocuri_aplica_miscare nu are corpul livrat sau i s-au schimbat oid-ul / drepturile / atributele';
  END IF;
  IF (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
        pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_fn) IS DISTINCT FROM current_setting('gazpet.f325b_alte', true) THEN
    RAISE EXCEPTION '20270325b post: alte functii din public s-au schimbat';
  END IF;
  IF (SELECT 't' || count(*) || ':' || coalesce(md5(string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text,
        ',' ORDER BY t.tgrelid::regclass::text || '.' || t.tgname COLLATE "C")), '-')
        FROM pg_trigger t WHERE t.tgrelid IN (v_sm, v_st) AND NOT t.tgisinternal)
      || ' ' || (SELECT string_agg('r' || c.oid::regclass::text || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text, ' ' ORDER BY c.oid::regclass::text COLLATE "C") FROM pg_class c WHERE c.oid IN (v_sm, v_st))
     IS DISTINCT FROM current_setting('gazpet.f325b_trg', true) THEN
    RAISE EXCEPTION '20270325b post: trigger-ele / drepturile pe stocuri sau stocuri_miscari s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270325b_stocuri_cost_necunoscut:' || txid_current() THEN
    RAISE EXCEPTION '20270325b: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.f325b_oid', '', true);
  PERFORM set_config('gazpet.f325b_fn', '', true);
  PERFORM set_config('gazpet.f325b_alte', '', true);
  PERFORM set_config('gazpet.f325b_trg', '', true);
END $post$;
