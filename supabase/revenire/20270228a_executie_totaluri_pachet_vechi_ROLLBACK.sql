-- Version 20270228120001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 (fara amprenta globala, ca revenirile 20270227a).
-- Revenirea 20270228a (varianta B): sterge cele trei triggere pe instructiune + functia fn_executie_pachet_totaluri_instr() si repune triggerul pe RAND
-- tg_tevi_update_totaluri -> fn_executie_update_pachet_totaluri() (functia veche n-a fost atinsa de 20270228a: md5 b49f7c1c41f8850904457663b0ad9376).
-- Refuza daca functia noua nu e EXACT cea pusa de 20270228a (md5 b92dccc475f818eef22a8e661fe25235) sau daca owner / ACL / triggerele au derivat. Nu atinge datele.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270228a_executie_totaluri_pachet_vechi_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270228a ROLLBACK: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270228a ROLLBACK: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270228a ROLLBACK: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270228a ROLLBACK: PLAFON_TRANZACTIE lipsa: % (cerut 5000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
END $pre$;

LOCK TABLE public.executie_tevi IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE v_def text; v_p regprocedure := to_regprocedure('public.fn_executie_pachet_totaluri_instr()');
BEGIN
  IF v_p IS NULL THEN
    RAISE EXCEPTION '20270228a ROLLBACK: lipseste functia noua (nimic de revenit)';
  END IF;
  -- EXACT functia pusa de 20270228a; orice versiune ulterioara = refuz, nu se sterge
  SELECT md5(pg_get_functiondef(v_p)) INTO v_def;
  IF v_def IS DISTINCT FROM 'b92dccc475f818eef22a8e661fe25235' THEN
    RAISE EXCEPTION '20270228a ROLLBACK: functia noua nu e cea pusa de 20270228a (md5 %, asteptat b92dccc475f818eef22a8e661fe25235)', v_def;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proacl::text = '{postgres=X/postgres,service_role=X/postgres}') THEN
    RAISE EXCEPTION '20270228a ROLLBACK: owner / ACL ale functiei noi au derivat';
  END IF;
  IF md5(pg_get_functiondef('public.fn_executie_update_pachet_totaluri()'::regprocedure)) IS DISTINCT FROM 'b49f7c1c41f8850904457663b0ad9376'
     OR (SELECT proacl::text FROM pg_proc WHERE oid = 'public.fn_executie_update_pachet_totaluri()'::regprocedure) IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION '20270228a ROLLBACK: functia veche (de repus in trigger) a derivat';
  END IF;
  -- exact cele 3 triggere puse de 20270228a, cu definitia lor; triggerul vechi lipseste; nimic altceva nu foloseste functia noua
  IF (SELECT count(*) FROM pg_trigger g WHERE g.tgrelid = 'public.executie_tevi'::regclass AND NOT g.tgisinternal AND g.tgenabled = 'O' AND g.tgfoid = v_p
        AND pg_get_triggerdef(g.oid) IN (
          'CREATE TRIGGER tg_tevi_totaluri_ins AFTER INSERT ON public.executie_tevi REFERENCING NEW TABLE AS tr_nou FOR EACH STATEMENT EXECUTE FUNCTION fn_executie_pachet_totaluri_instr()',
          'CREATE TRIGGER tg_tevi_totaluri_upd AFTER UPDATE ON public.executie_tevi REFERENCING OLD TABLE AS tr_vechi NEW TABLE AS tr_nou FOR EACH STATEMENT EXECUTE FUNCTION fn_executie_pachet_totaluri_instr()',
          'CREATE TRIGGER tg_tevi_totaluri_del AFTER DELETE ON public.executie_tevi REFERENCING OLD TABLE AS tr_vechi FOR EACH STATEMENT EXECUTE FUNCTION fn_executie_pachet_totaluri_instr()')) <> 3
     OR (SELECT count(*) FROM pg_trigger g WHERE g.tgfoid = v_p) <> 3
     OR EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.executie_tevi'::regclass AND g.tgname = 'tg_tevi_update_totaluri') THEN
    RAISE EXCEPTION '20270228a ROLLBACK: triggerele nu sunt cele puse de 20270228a';
  END IF;
END $stare$;

DROP TRIGGER tg_tevi_totaluri_ins ON public.executie_tevi;
DROP TRIGGER tg_tevi_totaluri_upd ON public.executie_tevi;
DROP TRIGGER tg_tevi_totaluri_del ON public.executie_tevi;
DROP FUNCTION public.fn_executie_pachet_totaluri_instr();
CREATE TRIGGER tg_tevi_update_totaluri AFTER INSERT OR DELETE OR UPDATE ON public.executie_tevi
  FOR EACH ROW EXECUTE FUNCTION public.fn_executie_update_pachet_totaluri();

DO $post$
BEGIN
  IF to_regprocedure('public.fn_executie_pachet_totaluri_instr()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.executie_tevi'::regclass AND g.tgname LIKE 'tg\_tevi\_totaluri\_%')
     OR (SELECT count(*) FROM pg_trigger g WHERE g.tgrelid = 'public.executie_tevi'::regclass AND NOT g.tgisinternal
           AND g.tgname = 'tg_tevi_update_totaluri' AND g.tgenabled = 'O'
           AND pg_get_triggerdef(g.oid) = 'CREATE TRIGGER tg_tevi_update_totaluri AFTER INSERT OR DELETE OR UPDATE ON public.executie_tevi FOR EACH ROW EXECUTE FUNCTION fn_executie_update_pachet_totaluri()') <> 1
     OR md5(pg_get_functiondef('public.fn_executie_update_pachet_totaluri()'::regprocedure)) IS DISTINCT FROM 'b49f7c1c41f8850904457663b0ad9376' THEN
    RAISE EXCEPTION '20270228a ROLLBACK: postconditie (trigger pe rand repus identic, functia noua stearsa)';
  END IF;
END $post$;
