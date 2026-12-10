-- Revenire 20270217a_logistica_nr_inventar_inchiriat_comodat. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a lui Răzvan (supabase/revenire/README.md).
-- Readuce corpul fn_active_nr_inventar_obligatoriu și triggerul din 20261122a: nr. inventar din nou obligatoriu la ORICE activ nou (și închiriat / comodat).
-- Gestionarul tranzacției e operatorul. Un singur string:
--   BEGIN ISOLATION LEVEL READ COMMITTED;
--   SELECT set_config('gazpet.revenire_20270217a', 'READUCE_20261122A:' || txid_current(), true);
--   <conținutul exact al fișierului>
--   COMMIT;
-- harness-armare: gazpet.revenire_20270217a READUCE_20261122A
DO $revenire$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.revenire_20270217a', true) IS DISTINCT FROM 'READUCE_20261122A:' || txid_current() THEN
    RAISE EXCEPTION '20270217a revenire: garda invalida (armare lipsa sau din alta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.revenire_20270217a=%') THEN
    RAISE EXCEPTION '20270217a revenire: armare persistenta refuzata';
  END IF;
  PERFORM set_config('lock_timeout', '5s', true);
  -- același lacăt ca runnerul de migrări (scripts/livrare_migrare.sh, 1_pre), luat ÎNAINTEA verificării: nicio migrare concurentă nu poate
  -- schimba funcția / triggerul între verificarea stării și înlocuire (jak #1365 r2); se eliberează la COMMIT / ROLLBACK
  PERFORM pg_advisory_xact_lock(hashtext('gazpet.livrare_migrare'));
  -- pornește DOAR din starea exactă 20270217a (altfel ar șterge o corecție ulterioară)
  IF (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_active_nr_inventar_obligatoriu()')) IS DISTINCT FROM '6bd5120cdf28b257456565919e91c376'
     OR (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_active'::regclass AND t.tgname = 'trg_active_nr_inventar'
           AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0
           AND pg_get_triggerdef(t.oid) = 'CREATE TRIGGER trg_active_nr_inventar BEFORE INSERT OR UPDATE OF nr_inventar, tip_proprietate ON public.logistica_active FOR EACH ROW EXECUTE FUNCTION fn_active_nr_inventar_obligatoriu()') <> 1
     OR (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.logistica_active'::regclass AND tgname = 'trg_active_nr_inventar') <> 1 THEN
    RAISE EXCEPTION '20270217a revenire: starea nu e exact 20270217a (functie / trigger modificate ulterior)';
  END IF;
END $revenire$;

CREATE OR REPLACE FUNCTION public.fn_active_nr_inventar_obligatoriu() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  NEW.nr_inventar := public.fn_nr_inventar_norm(NEW.nr_inventar);
  IF TG_OP = 'INSERT' AND NEW.nr_inventar IS NULL THEN
    RAISE EXCEPTION 'Nr. inventar (registrul imobilizărilor) este obligatoriu la activ nou' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND public.fn_nr_inventar_norm(OLD.nr_inventar) IS NOT NULL AND NEW.nr_inventar IS NULL THEN
    RAISE EXCEPTION 'Nr. inventar nu se poate șterge, doar corecta' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $fn$;
COMMENT ON FUNCTION public.fn_active_nr_inventar_obligatoriu() IS '20261122a: activ nou doar cu nr. inventar; numărul existent nu se golește (Răzvan 28.10.2026)';

DROP TRIGGER trg_active_nr_inventar ON public.logistica_active;
CREATE TRIGGER trg_active_nr_inventar BEFORE INSERT OR UPDATE OF nr_inventar ON public.logistica_active
FOR EACH ROW EXECUTE FUNCTION public.fn_active_nr_inventar_obligatoriu();

DO $post$
DECLARE v_fn regprocedure := 'public.fn_active_nr_inventar_obligatoriu()'::regprocedure;
BEGIN
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = v_fn) IS DISTINCT FROM '26de9b1396ef401265d08e8417aba222'
     OR (SELECT prosecdef FROM pg_proc WHERE oid = v_fn)
     OR has_function_privilege('anon', v_fn, 'EXECUTE') OR has_function_privilege('authenticated', v_fn, 'EXECUTE')
     OR (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_active'::regclass AND t.tgname = 'trg_active_nr_inventar'
           AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0
           AND pg_get_triggerdef(t.oid) = 'CREATE TRIGGER trg_active_nr_inventar BEFORE INSERT OR UPDATE OF nr_inventar ON public.logistica_active FOR EACH ROW EXECUTE FUNCTION fn_active_nr_inventar_obligatoriu()') <> 1 THEN
    RAISE EXCEPTION '20270217a revenire: postconditie (corp / atribute / drepturi / trigger 20261122a)';
  END IF;
END $post$;
