-- Version 20270308100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   supabase/revenire/20270308a_executie_totaluri_pachet_vechi_ROLLBACK.l15.tsv (manifestul il genereaza coordonatoarea pe clona, DUPA aplicarea migrarii;
--   lista revizuita a obiectelor: supabase/tests/20270308a_executie_totaluri_pachet_vechi_ROLLBACK.l15.obiecte.tsv). Plafonul EXTINS, ca 20270303a:
--   ritualul portilor Izometrie (PRE + POST + cele 5 stampile) nu incape in plafonul standard.
-- Revenirea 20270308a (fosta 20270228a; varianta B): sterge cele trei triggere pe instructiune + functia fn_executie_pachet_totaluri_instr() si repune
-- triggerul pe RAND tg_tevi_update_totaluri -> fn_executie_update_pachet_totaluri() (functia veche n-a fost atinsa de 20270308a: md5 b49f7c1c41f8850904457663b0ad9376).
-- Refuza daca functia noua nu e EXACT cea pusa de 20270308a (md5 46242a7bfce01e27dc75b390e454be91) sau daca owner / ACL / triggerele au derivat. Nu atinge datele
-- (antetele raman cum le-a lasat varianta B = corecte; bug-ul pachetului vechi revine pentru mutarile de dupa revenire).
-- Portile Izometrie (docs/izometrie/PORTI_REGULA.md): PRE verde (starea lasata de migrare) -> schimbarea inversa -> cele 5 stampile calculate -> POST verde.
-- Tranzactia o deschide runner-ul; fisierul nu are BEGIN / COMMIT.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270308a_executie_totaluri_pachet_vechi_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270308a ROLLBACK: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270308a ROLLBACK: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270308a ROLLBACK: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270308a ROLLBACK: PLAFON_TRANZACTIE lipsa: % (cerut 15000/session pus de runner, --plafon-extins)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                   AND c.xmin::text = (txid_current() % 4294967296)::text
                   AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted)) THEN
    RAISE EXCEPTION '20270308a ROLLBACK: AMPRENTA_GLOBALA_LIPSA (pasul inainte al runnerului lipseste)';
  END IF;
  -- PRE: portile Izometrie verzi (starea lasata de migrare) inaintea lock-ului si a primei schimbari
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270308a ROLLBACK: porti invalide inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- Lock-ul, INAINTEA verificarilor de stare (L14); sablonul cu buget de 1 s din docs/LIVRARE_L15_V2.md
DO $lock$
DECLARE v_incercari integer := 0; v_t0 timestamptz := clock_timestamp(); v_buget constant interval := interval '1 second';
BEGIN
  LOOP
    IF clock_timestamp() >= v_t0 + v_buget THEN
      RAISE EXCEPTION '20270308a ROLLBACK: BUGET_LOCK: % incercari, % ms de la prima incercare; nimic schimbat', v_incercari,
        round(extract(epoch FROM clock_timestamp() - v_t0) * 1000) USING ERRCODE = '55P03';
    END IF;
    v_incercari := v_incercari + 1;
    BEGIN
      LOCK TABLE public.executie_tevi IN ACCESS EXCLUSIVE MODE NOWAIT;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM pg_sleep(0.05);
    END;
  END LOOP;
  IF clock_timestamp() >= v_t0 + v_buget THEN
    RAISE EXCEPTION '20270308a ROLLBACK: BUGET_LOCK: lock-urile obtinute abia la % ms de la prima incercare; nimic schimbat',
      round(extract(epoch FROM clock_timestamp() - v_t0) * 1000) USING ERRCODE = '55P03';
  END IF;
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270308a ROLLBACK: lock la % ms de la BEGIN (% incercari, % ms de la prima incercare)',
    round(extract(epoch FROM clock_timestamp() - now()) * 1000), v_incercari, round(extract(epoch FROM clock_timestamp() - v_t0) * 1000);
END $lock$;

DO $stare$
DECLARE v_def text; v_p regprocedure := to_regprocedure('public.fn_executie_pachet_totaluri_instr()');
BEGIN
  IF v_p IS NULL THEN
    RAISE EXCEPTION '20270308a ROLLBACK: lipseste functia noua (nimic de revenit)';
  END IF;
  -- EXACT functia pusa de 20270308a; orice versiune ulterioara = refuz, nu se sterge
  SELECT md5(pg_get_functiondef(v_p)) INTO v_def;
  IF v_def IS DISTINCT FROM '46242a7bfce01e27dc75b390e454be91' THEN
    RAISE EXCEPTION '20270308a ROLLBACK: functia noua nu e cea pusa de 20270308a (md5 %, asteptat 46242a7bfce01e27dc75b390e454be91)', v_def;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proacl::text = '{postgres=X/postgres,service_role=X/postgres}') THEN
    RAISE EXCEPTION '20270308a ROLLBACK: owner / ACL ale functiei noi au derivat';
  END IF;
  IF md5(pg_get_functiondef('public.fn_executie_update_pachet_totaluri()'::regprocedure)) IS DISTINCT FROM 'b49f7c1c41f8850904457663b0ad9376'
     OR (SELECT proacl::text FROM pg_proc WHERE oid = 'public.fn_executie_update_pachet_totaluri()'::regprocedure) IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION '20270308a ROLLBACK: functia veche (de repus in trigger) a derivat';
  END IF;
  -- exact cele 3 triggere puse de 20270308a, cu definitia lor; triggerul vechi lipseste; nimic altceva nu foloseste functia noua
  IF (SELECT count(*) FROM pg_trigger g WHERE g.tgrelid = 'public.executie_tevi'::regclass AND NOT g.tgisinternal AND g.tgenabled = 'O' AND g.tgfoid = v_p
        AND pg_get_triggerdef(g.oid) IN (
          'CREATE TRIGGER tg_tevi_totaluri_ins AFTER INSERT ON public.executie_tevi REFERENCING NEW TABLE AS tr_nou FOR EACH STATEMENT EXECUTE FUNCTION fn_executie_pachet_totaluri_instr()',
          'CREATE TRIGGER tg_tevi_totaluri_upd AFTER UPDATE ON public.executie_tevi REFERENCING OLD TABLE AS tr_vechi NEW TABLE AS tr_nou FOR EACH STATEMENT EXECUTE FUNCTION fn_executie_pachet_totaluri_instr()',
          'CREATE TRIGGER tg_tevi_totaluri_del AFTER DELETE ON public.executie_tevi REFERENCING OLD TABLE AS tr_vechi FOR EACH STATEMENT EXECUTE FUNCTION fn_executie_pachet_totaluri_instr()')) <> 3
     OR (SELECT count(*) FROM pg_trigger g WHERE g.tgfoid = v_p) <> 3
     OR EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.executie_tevi'::regclass AND g.tgname = 'tg_tevi_update_totaluri') THEN
    RAISE EXCEPTION '20270308a ROLLBACK: triggerele nu sunt cele puse de 20270308a';
  END IF;
END $stare$;

DROP TRIGGER tg_tevi_totaluri_ins ON public.executie_tevi;
DROP TRIGGER tg_tevi_totaluri_upd ON public.executie_tevi;
DROP TRIGGER tg_tevi_totaluri_del ON public.executie_tevi;
DROP FUNCTION public.fn_executie_pachet_totaluri_instr();
CREATE TRIGGER tg_tevi_update_totaluri AFTER INSERT OR DELETE OR UPDATE ON public.executie_tevi
  FOR EACH ROW EXECUTE FUNCTION public.fn_executie_update_pachet_totaluri();

-- postconditiile structurale, inaintea stampilelor
DO $verif$
BEGIN
  IF to_regprocedure('public.fn_executie_pachet_totaluri_instr()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.executie_tevi'::regclass AND g.tgname LIKE 'tg\_tevi\_totaluri\_%')
     OR (SELECT count(*) FROM pg_trigger g WHERE g.tgrelid = 'public.executie_tevi'::regclass AND NOT g.tgisinternal
           AND g.tgname = 'tg_tevi_update_totaluri' AND g.tgenabled = 'O'
           AND pg_get_triggerdef(g.oid) = 'CREATE TRIGGER tg_tevi_update_totaluri AFTER INSERT OR DELETE OR UPDATE ON public.executie_tevi FOR EACH ROW EXECUTE FUNCTION fn_executie_update_pachet_totaluri()') <> 1
     OR md5(pg_get_functiondef('public.fn_executie_update_pachet_totaluri()'::regprocedure)) IS DISTINCT FROM 'b49f7c1c41f8850904457663b0ad9376' THEN
    RAISE EXCEPTION '20270308a ROLLBACK: postconditie (trigger pe rand repus identic, functia noua stearsa)';
  END IF;
END $verif$;

-- stampilele portilor Izometrie, CALCULATE, dupa ultima schimbare
DO $stampile$
BEGIN
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
END $stampile$;

-- POST: portile Izometrie verzi dupa stampile + garda finala
DO $post$
BEGIN
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270308a ROLLBACK: porti invalide dupa revenire: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270308a_executie_totaluri_pachet_vechi_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270308a ROLLBACK: garda finala invalida';
  END IF;
END $post$;
