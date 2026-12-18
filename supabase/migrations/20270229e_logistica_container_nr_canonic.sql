-- Version 20270229160000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270229e — Logistică / registrul containerelor (PR #1439, aprobarea A157, varianta A): baza scrie numărul scurt al unui container
--   (cod_intern) în forma canonică, indiferent cine scrie (ecran, script, SQL direct): majuscule, fără spații — aceeași regulă ca
--   normNrContainer din src/lib/logisticaContainere.js (L19) — și refuză orice altă formă decât C<n> (fără zero în față, ≤ 4 cifre).
--   Unicitatea o dă indexul unic EXISTENT ux_logistica_active_cod_intern (pe cod_intern, toate activele): după normalizare, „c 7” și
--   „C7” sunt aceeași cheie, iar o a doua salvare (simultană sau nu) primește duplicate key. Fără lock-uri noi, fără date modificate.
-- Trigger BEFORE INSERT / UPDATE OF cod_intern, categorie_id pe logistica_active; activele din alte categorii: neschimbate (iese imediat).
-- Preflight (sub lock): niciun container existent cu număr necanonic / invalid și nicio coliziune după normalizare (producție: 0 containere).
-- Revenire: supabase/revenire/20270229e_logistica_container_nr_canonic_ROLLBACK.sql (scoate trigger-ul și funcția).
-- Tranzacția o deschide runner-ul; fișierul nu are BEGIN / COMMIT.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229e_logistica_container_nr_canonic:' || txid_current() THEN
    RAISE EXCEPTION '20270229e: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270229e: armare persistenta refuzata';
  END IF;
  IF to_regprocedure('public.fn_logistica_container_nr_canonic()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.logistica_active'::regclass AND tgname = 'trg_logistica_container_nr_canonic') THEN
    RAISE EXCEPTION '20270229e: trigger-ul / functia exista deja';
  END IF;
  -- unicitatea se sprijină pe indexul existent: trebuie să fie exact cel citit pe producție (18.12.2026)
  IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
                  WHERE i.indrelid = 'public.logistica_active'::regclass AND c.relname = 'ux_logistica_active_cod_intern' AND i.indisunique AND i.indisvalid
                    AND pg_get_indexdef(i.indexrelid) = 'CREATE UNIQUE INDEX ux_logistica_active_cod_intern ON public.logistica_active USING btree (cod_intern) WHERE (cod_intern IS NOT NULL)') THEN
    RAISE EXCEPTION '20270229e: indexul unic ux_logistica_active_cod_intern lipseste sau e altul — nimic schimbat';
  END IF;
END $garda$;

-- lock înaintea verificării datelor existente (L01): nicio scriere concurentă între preflight și CREATE TRIGGER
LOCK TABLE public.logistica_active IN SHARE ROW EXCLUSIVE MODE;

DO $pre$ DECLARE v_inv bigint; v_col bigint; BEGIN
  SELECT count(*) INTO v_inv FROM public.logistica_active a JOIN public.logistica_categorii c ON c.id = a.categorie_id
   WHERE c.tip = 'Container' AND a.cod_intern IS DISTINCT FROM upper(regexp_replace(coalesce(a.cod_intern, ''), '\s', '', 'g'))
      OR c.tip = 'Container' AND coalesce(a.cod_intern, '') !~ '^C[1-9][0-9]{0,3}$';
  SELECT count(*) INTO v_col FROM public.logistica_active a JOIN public.logistica_categorii c ON c.id = a.categorie_id
   WHERE c.tip = 'Container' AND EXISTS (SELECT 1 FROM public.logistica_active b WHERE b.id <> a.id
           AND upper(regexp_replace(coalesce(b.cod_intern, ''), '\s', '', 'g')) = upper(regexp_replace(coalesce(a.cod_intern, ''), '\s', '', 'g')));
  IF v_inv > 0 OR v_col > 0 THEN
    RAISE EXCEPTION '20270229e: % containere cu numar necanonic / invalid si % coliziuni dupa normalizare — se corecteaza inainte; nimic schimbat', v_inv, v_col;
  END IF;
END $pre$;

CREATE FUNCTION public.fn_logistica_container_nr_canonic() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_nr text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.logistica_categorii c WHERE c.id = NEW.categorie_id AND c.tip = 'Container') THEN RETURN NEW; END IF;
  v_nr := upper(regexp_replace(coalesce(NEW.cod_intern, ''), '\s', '', 'g'));
  IF v_nr !~ '^C[1-9][0-9]{0,3}$' THEN
    RAISE EXCEPTION 'Containerul are nevoie de nr. scurt de forma C1, C2 … (primit: %)', coalesce(NEW.cod_intern, 'gol') USING ERRCODE = 'check_violation';
  END IF;
  NEW.cod_intern := v_nr;   -- unicitatea: indexul ux_logistica_active_cod_intern, pe valoarea canonică
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_logistica_container_nr_canonic() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_logistica_container_nr_canonic BEFORE INSERT OR UPDATE OF cod_intern, categorie_id ON public.logistica_active
  FOR EACH ROW EXECUTE FUNCTION public.fn_logistica_container_nr_canonic();

DO $post$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.logistica_active'::regclass AND tgname = 'trg_logistica_container_nr_canonic' AND tgenabled = 'O')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_logistica_container_nr_canonic()'::regprocedure AND p.prosecdef
                    AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270229e post: trigger-ul / functia nu sunt cum trebuie';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229e_logistica_container_nr_canonic:' || txid_current() THEN
    RAISE EXCEPTION '20270229e: garda finala invalida';
  END IF;
END $post$;
