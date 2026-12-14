-- Version 20270217120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (psql --single-transaction, marcajul gazpet.livrare_migrare legat de txid).
-- 20270217a_logistica_nr_inventar_inchiriat_comodat — decizia owner-ului 10.12.2026: utilajele ÎNCHIRIATE și cele în COMODAT nu sunt în registrul
-- imobilizărilor (confirmat de contabilitate), deci nu au număr de inventar. Regula din 20261122a („nr. inventar obligatoriu la activ nou”) le bloca.
-- Ce face (doar fn_active_nr_inventar_obligatoriu + triggerul ei):
--   1) INSERT fără număr: refuzat DOAR dacă tip_proprietate NU e inchiriat / comodat (firma și leasing rămân obligatorii, ca azi);
--   2) „numărul existent nu se golește, doar se corectează”: neschimbat, pentru toate tipurile;
--   3) gaura nouă închisă: trecerea unui activ din inchiriat / comodat pe firma / leasing fără număr = refuz. De aceea triggerul pornește acum și la
--      UPDATE OF tip_proprietate. Editarea unui activ firma existent FĂRĂ număr (148 de rânduri azi) NU e blocată: OLD nu e inchiriat / comodat.
-- Ce NU face: nicio dată, niciun drept, nicio politică; fn_nr_inventar_norm neatinsă; atributele funcției (INVOKER, search_path, owner, ACL) păstrate.
-- Revenire: supabase/revenire/20270217a_logistica_nr_inventar_inchiriat_comodat_ROLLBACK.sql (readuce corpul și triggerul din 20261122a).
DO $pre$
DECLARE v_fn regprocedure := to_regprocedure('public.fn_active_nr_inventar_obligatoriu()');
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270217a_logistica_nr_inventar_inchiriat_comodat:' || txid_current() THEN
    RAISE EXCEPTION '20270217a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270217a: armare persistenta refuzata';
  END IF;
  PERFORM set_config('lock_timeout', '5s', true);
  IF v_fn IS NULL OR to_regprocedure('public.fn_nr_inventar_norm(text)') IS NULL THEN RAISE EXCEPTION '20270217a: 20261122a nu e aplicata'; END IF;
  -- funcția e exact cea din 20261122a (corp, limbaj, INVOKER, owner)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                  WHERE p.oid = v_fn AND l.lanname = 'plpgsql' AND NOT p.prosecdef AND p.proowner = 'postgres'::regrole
                    AND md5(p.prosrc) = '26de9b1396ef401265d08e8417aba222') THEN
    RAISE EXCEPTION '20270217a: fn_active_nr_inventar_obligatoriu nu e cea din 20261122a (deja aplicata sau modificata)';
  END IF;
  -- triggerul e exact cel din 20261122a: BEFORE INSERT OR UPDATE OF nr_inventar, FOR EACH ROW, activ
  IF (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_active'::regclass AND t.tgname = 'trg_active_nr_inventar'
        AND t.tgfoid = v_fn AND t.tgenabled = 'O' AND t.tgtype = 23
        AND t.tgattr::text = (SELECT attnum::text FROM pg_attribute WHERE attrelid = 'public.logistica_active'::regclass AND attname = 'nr_inventar' AND NOT attisdropped)
        AND t.tgqual IS NULL AND t.tgnargs = 0 AND NOT t.tgisinternal
        AND pg_get_triggerdef(t.oid) = 'CREATE TRIGGER trg_active_nr_inventar BEFORE INSERT OR UPDATE OF nr_inventar ON public.logistica_active FOR EACH ROW EXECUTE FUNCTION fn_active_nr_inventar_obligatoriu()') <> 1
     OR (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.logistica_active'::regclass AND tgname = 'trg_active_nr_inventar') <> 1 THEN
    RAISE EXCEPTION '20270217a: trg_active_nr_inventar difera de cel din 20261122a';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.logistica_active'::regclass AND attname = 'tip_proprietate' AND NOT attisdropped) THEN
    RAISE EXCEPTION '20270217a: coloana tip_proprietate lipseste';
  END IF;
END $pre$;

CREATE OR REPLACE FUNCTION public.fn_active_nr_inventar_obligatoriu() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  NEW.nr_inventar := public.fn_nr_inventar_norm(NEW.nr_inventar);
  IF TG_OP = 'INSERT' AND NEW.nr_inventar IS NULL AND coalesce(NEW.tip_proprietate, 'firma') NOT IN ('inchiriat', 'comodat') THEN
    RAISE EXCEPTION 'Nr. inventar (registrul imobilizărilor) este obligatoriu la activ nou' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND public.fn_nr_inventar_norm(OLD.nr_inventar) IS NOT NULL AND NEW.nr_inventar IS NULL THEN
    RAISE EXCEPTION 'Nr. inventar nu se poate șterge, doar corecta' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.nr_inventar IS NULL
     AND coalesce(OLD.tip_proprietate, 'firma') IN ('inchiriat', 'comodat')
     AND coalesce(NEW.tip_proprietate, 'firma') NOT IN ('inchiriat', 'comodat') THEN
    RAISE EXCEPTION 'La trecerea pe proprietatea firmei / leasing, nr. de inventar e obligatoriu' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $fn$;
COMMENT ON FUNCTION public.fn_active_nr_inventar_obligatoriu() IS
  '20261122a + 20270217a: activ nou doar cu nr. inventar (nu și închiriat / comodat); numărul existent nu se golește; trecerea închiriat / comodat -> firma / leasing cere număr (Răzvan 28.10 și 10.12.2026)';

DROP TRIGGER trg_active_nr_inventar ON public.logistica_active;
CREATE TRIGGER trg_active_nr_inventar BEFORE INSERT OR UPDATE OF nr_inventar, tip_proprietate ON public.logistica_active
FOR EACH ROW EXECUTE FUNCTION public.fn_active_nr_inventar_obligatoriu();

DO $post$
DECLARE v_fn regprocedure := 'public.fn_active_nr_inventar_obligatoriu()'::regprocedure;
BEGIN
  IF (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_active'::regclass AND t.tgname = 'trg_active_nr_inventar'
        AND t.tgfoid = v_fn AND t.tgenabled = 'O' AND t.tgtype = 23
        AND (SELECT array_agg(a.attname::text ORDER BY a.attname) FROM pg_attribute a
              WHERE a.attrelid = t.tgrelid AND a.attnum = ANY (t.tgattr::int2[])) = ARRAY['nr_inventar', 'tip_proprietate']
        AND t.tgqual IS NULL AND t.tgnargs = 0
        AND pg_get_triggerdef(t.oid) = 'CREATE TRIGGER trg_active_nr_inventar BEFORE INSERT OR UPDATE OF nr_inventar, tip_proprietate ON public.logistica_active FOR EACH ROW EXECUTE FUNCTION fn_active_nr_inventar_obligatoriu()') <> 1 THEN
    RAISE EXCEPTION '20270217a: postconditie trigger';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = v_fn) IS DISTINCT FROM '6bd5120cdf28b257456565919e91c376' THEN
    RAISE EXCEPTION '20270217a: postconditie corp functie';
  END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid = v_fn) OR has_function_privilege('anon', v_fn, 'EXECUTE') OR has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION '20270217a: postconditie atribute / drepturi functie';
  END IF;
END $post$;
