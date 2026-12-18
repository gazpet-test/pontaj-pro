-- Version 20270229160000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270229e — Logistică / registrul containerelor (PR #1439): numărul scurt al unui container (cod_intern „C1”, „C2” …) e UNIC între containere,
--   garantat pe server (Jakarinos r1–r5: verificarea din ecran nu acoperă salvările simultane și scrierile directe). Un index unic nu poate filtra
--   după categoria „Container” fără id-uri fixe, deci: trigger BEFORE INSERT / UPDATE OF cod_intern, categorie_id, care, DOAR pentru activele din
--   categoria Container: normalizează numărul ca aplicația (majuscule, fără spații — normNrContainer), cere forma C<n> (fără zero în față, ≤ 4 cifre)
--   și refuză un număr deja folosit de alt container (inclusiv vândut). Concurența: lock consultativ pe tranzacție (aceeași cheie pentru toate
--   containerele) ÎNAINTEA verificării; o a doua salvare cu același număr așteaptă și apoi vede rândul comis → refuz (L01 / L06).
-- Celelalte active: neschimbate (trigger-ul iese imediat). Fără date modificate. Preflight: niciun container existent cu număr invalid / dublat.
-- Revenire: supabase/revenire/20270229e_logistica_container_nr_unic_ROLLBACK.sql (scoate trigger-ul și funcția).
-- Tranzacția o deschide runner-ul; fișierul nu are BEGIN / COMMIT.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229e_logistica_container_nr_unic:' || txid_current() THEN
    RAISE EXCEPTION '20270229e: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270229e: armare persistenta refuzata';
  END IF;
  IF to_regprocedure('public.fn_logistica_container_nr_unic()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.logistica_active'::regclass AND tgname = 'trg_logistica_container_nr_unic') THEN
    RAISE EXCEPTION '20270229e: trigger-ul / functia exista deja';
  END IF;
END $garda$;

-- lock înaintea verificării datelor existente (L01): nicio inserare concurentă între preflight și CREATE TRIGGER
LOCK TABLE public.logistica_active IN SHARE ROW EXCLUSIVE MODE;

DO $pre$ DECLARE v_inv bigint; v_dub bigint; BEGIN
  SELECT count(*) INTO v_inv FROM public.logistica_active a JOIN public.logistica_categorii c ON c.id = a.categorie_id
   WHERE c.tip = 'Container' AND upper(regexp_replace(coalesce(a.cod_intern, ''), '\s', '', 'g')) !~ '^C[1-9][0-9]{0,3}$';
  SELECT count(*) INTO v_dub FROM (SELECT upper(regexp_replace(a.cod_intern, '\s', '', 'g')) k FROM public.logistica_active a
     JOIN public.logistica_categorii c ON c.id = a.categorie_id WHERE c.tip = 'Container' GROUP BY 1 HAVING count(*) > 1) d;
  IF v_inv > 0 OR v_dub > 0 THEN
    RAISE EXCEPTION '20270229e: % containere cu numar invalid si % numere dublate — se corecteaza inainte; nimic schimbat', v_inv, v_dub;
  END IF;
END $pre$;

CREATE FUNCTION public.fn_logistica_container_nr_unic() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_tip text; v_nr text;
BEGIN
  SELECT c.tip INTO v_tip FROM public.logistica_categorii c WHERE c.id = NEW.categorie_id;
  IF v_tip IS DISTINCT FROM 'Container' THEN RETURN NEW; END IF;
  v_nr := upper(regexp_replace(coalesce(NEW.cod_intern, ''), '\s', '', 'g'));
  IF v_nr !~ '^C[1-9][0-9]{0,3}$' THEN
    RAISE EXCEPTION 'Containerul are nevoie de nr. scurt de forma C1, C2 … (primit: %)', coalesce(NEW.cod_intern, 'gol') USING ERRCODE = 'check_violation';
  END IF;
  -- o singură cheie pentru toate containerele: salvările de container se ordonează; a doua o vede pe prima comisă
  PERFORM pg_advisory_xact_lock(hashtextextended('logistica.container.nr', 0));
  IF EXISTS (SELECT 1 FROM public.logistica_active a JOIN public.logistica_categorii c ON c.id = a.categorie_id
              WHERE c.tip = 'Container' AND a.id IS DISTINCT FROM NEW.id AND upper(regexp_replace(coalesce(a.cod_intern, ''), '\s', '', 'g')) = v_nr) THEN
    RAISE EXCEPTION 'Nr. % e deja folosit de alt container', v_nr USING ERRCODE = 'unique_violation';
  END IF;
  NEW.cod_intern := v_nr;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_logistica_container_nr_unic() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_logistica_container_nr_unic BEFORE INSERT OR UPDATE OF cod_intern, categorie_id ON public.logistica_active
  FOR EACH ROW EXECUTE FUNCTION public.fn_logistica_container_nr_unic();

DO $post$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.logistica_active'::regclass AND tgname = 'trg_logistica_container_nr_unic' AND tgenabled = 'O')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_logistica_container_nr_unic()'::regprocedure AND p.prosecdef
                    AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270229e post: trigger-ul / functia nu sunt cum trebuie';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229e_logistica_container_nr_unic:' || txid_current() THEN
    RAISE EXCEPTION '20270229e: garda finala invalida';
  END IF;
END $post$;
