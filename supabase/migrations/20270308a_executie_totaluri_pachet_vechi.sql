-- Version 20270308100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270308a_executie_totaluri_pachet_vechi.l15.tsv (manifestul îl generează coordonatoarea pe clonă, docs/LIVRARE_L15_V2.md §5;
--   lista revizuită a obiectelor: supabase/tests/20270308a_executie_totaluri_pachet_vechi.l15.obiecte.tsv). Plafonul EXTINS, ca 20270219a / 20270303a:
--   ritualul porților Izometrie (PRE + POST, ~2,6 s / apel pe producție) + cele 5 ștampile nu încap în 5000 ms.
-- Renumerotată 21.12.2026 (fostă 20270228a, review Jakarinos 20.12 P1: anterioară migrărilor aplicate pe main; acum peste 20270307c, maximul pe
--   toate branch-urile origin). Conținutul funcției și al triggerelor IDENTIC cu 20270228a (md5 46242a7b… neschimbat).
-- 20270308a_executie_totaluri_pachet_vechi — totalurile din antetul pachetului de lansare și pentru pachetul VECHI la mutarea unei țevi (varianta B, decizia owner-ului 15.12.2026).
-- Bug (găsit 14.12.2026 la împărțirea pachetului 64, aprobarea A94): triggerul AFTER pe rând tg_tevi_update_totaluri → fn_executie_update_pachet_totaluri
--   recalcula nr_tevi / total_lungime_m / nr_pending_sant DOAR pentru COALESCE(NEW.pachet_id, OLD.pachet_id): la mutarea unei țevi antetul pachetului VECHI
--   rămânea cu totalurile dinainte; în plus, la scrieri concurente în același pachet, totalurile se citeau cu snapshotul de dinaintea așteptării (stale).
-- Ce face (o tranzacție):
--   - triggerul pe RÂND tg_tevi_update_totaluri se înlocuiește cu trei triggere pe INSTRUCȚIUNE (tabele de tranziție): tg_tevi_totaluri_ins / _upd / _del →
--     fn_executie_pachet_totaluri_instr(); funcția veche fn_executie_update_pachet_totaluri() rămâne NEATINSĂ (nefolosită), pentru revenire;
--   - pe instrucțiune: pachetele atinse (NEW și OLD; la UPDATE doar rândurile la care s-a schimbat pachet_id / tip_rand / lungime_m / sudura_sant_pending),
--     fiecare o dată; antetele se blochează ÎNTÂI, toate, într-o singură instrucțiune, în ordinea id-urilor (L06); totalurile se recalculează după lock,
--     într-o instrucțiune nouă (snapshot nou în READ COMMITTED) ⇒ includ scrierile comise de tranzacția care a ținut antetul;
--   - aceeași formulă ca azi: nr_tevi = rânduri cu tip_rand != 'separator' (NULL nu se numără), total_lungime_m = SUM(lungime_m) pe toate rândurile,
--     nr_pending_sant = rânduri cu sudura_sant_pending = true.
--   Limită rămasă (declarată): o tranzacție cu MAI MULTE instrucțiuni care ating pachete în ordine opusă față de alta poate face deadlock (PG îl detectează
--   și anulează o tranzacție); în aplicație fiecare scriere e o instrucțiune; în interiorul unei instrucțiuni ordinea e globală.
--   NU corectează datele: antetele deja greșite (ex. pachetul 64) se recalculează separat, cu „da”-ul owner-ului (pct. 3).
--   Fișa a–e: trigger, nu automatizare — (a) nu citește conținut extern; (b) scrie doar coloanele de total din executie_pachete_lansare; (c) SECURITY DEFINER,
--   ca funcția de azi (owner postgres, search_path fix), EXECUTE doar postgres / service_role; (d) declanșat doar de scrierile pe executie_tevi (care trec
--   prin gărzile existente); (e) n/a.
--   Porțile Izometrie (docs/izometrie/PORTI_REGULA.md): triggerele de pe executie_tevi și funcțiile lor sunt în amprenta porții E4 ⇒ ritualul complet:
--   PRE (poarta verde, în $pre$, înaintea lock-ului și a oricărei schimbări) → schimbarea → cele 5 ștampile CALCULATE → POST (poarta verde).
--   Lock-ul: șablonul cu buget de 1 s din docs/LIVRARE_L15_V2.md (executie_tevi, ACCESS EXCLUSIVE: DROP TRIGGER îl cere; încercări NOWAIT).
-- Revenire: supabase/revenire/20270308a_executie_totaluri_pachet_vechi_ROLLBACK.sql (șterge cele trei triggere + funcția nouă, repune triggerul pe rând identic).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270308a_executie_totaluri_pachet_vechi:' || txid_current() THEN
    RAISE EXCEPTION '20270308a: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270308a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270308a: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270308a: PLAFON_TRANZACTIE lipsa: % (cerut 15000/session pus de runner, --plafon-extins)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                   AND c.xmin::text = (txid_current() % 4294967296)::text
                   AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted)) THEN
    RAISE EXCEPTION '20270308a: AMPRENTA_GLOBALA_LIPSA (pasul inainte al runnerului lipseste)';
  END IF;
  -- PRE: porțile Izometrie verzi ÎNAINTEA lock-ului și a primei schimbări (triggerele executie_tevi sunt în amprenta E4)
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270308a: porti invalide inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- Lock-urile, ÎNAINTEA verificărilor de stare (L14): DROP / CREATE TRIGGER pe executie_tevi (șablonul cu buget, docs/LIVRARE_L15_V2.md)
DO $lock$
DECLARE v_incercari integer := 0; v_t0 timestamptz := clock_timestamp(); v_buget constant interval := interval '1 second';
BEGIN
  LOOP
    IF clock_timestamp() >= v_t0 + v_buget THEN
      RAISE EXCEPTION '20270308a: BUGET_LOCK: % incercari, % ms de la prima incercare; nimic schimbat', v_incercari,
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
    RAISE EXCEPTION '20270308a: BUGET_LOCK: lock-urile obtinute abia la % ms de la prima incercare; nimic schimbat',
      round(extract(epoch FROM clock_timestamp() - v_t0) * 1000) USING ERRCODE = '55P03';
  END IF;
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270308a: lock la % ms de la BEGIN (% incercari, % ms de la prima incercare)',
    round(extract(epoch FROM clock_timestamp() - now()) * 1000), v_incercari, round(extract(epoch FROM clock_timestamp() - v_t0) * 1000);
END $lock$;

DO $stare$
DECLARE v_def text;
BEGIN
  IF to_regprocedure('public.fn_executie_update_pachet_totaluri()') IS NULL THEN
    RAISE EXCEPTION '20270308a: lipseste public.fn_executie_update_pachet_totaluri()';
  END IF;
  -- baseline: funcția de azi, exact (md5 pg_get_functiondef, citit live 14.12.2026) — rămâne neatinsă, dar trebuie să fie cea cunoscută (pentru revenire)
  SELECT md5(pg_get_functiondef('public.fn_executie_update_pachet_totaluri()'::regprocedure)) INTO v_def;
  IF v_def IS DISTINCT FROM 'b49f7c1c41f8850904457663b0ad9376' THEN
    RAISE EXCEPTION '20270308a: functia veche nu e cea asteptata (md5 %, asteptat b49f7c1c41f8850904457663b0ad9376)', v_def;
  END IF;
  IF (SELECT count(*) FROM pg_trigger g WHERE g.tgrelid = 'public.executie_tevi'::regclass AND NOT g.tgisinternal
        AND g.tgname = 'tg_tevi_update_totaluri' AND g.tgenabled = 'O'
        AND pg_get_triggerdef(g.oid) = 'CREATE TRIGGER tg_tevi_update_totaluri AFTER INSERT OR DELETE OR UPDATE ON public.executie_tevi FOR EACH ROW EXECUTE FUNCTION fn_executie_update_pachet_totaluri()') <> 1 THEN
    RAISE EXCEPTION '20270308a: triggerul tg_tevi_update_totaluri nu e cel asteptat';
  END IF;
  IF to_regprocedure('public.fn_executie_pachet_totaluri_instr()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.executie_tevi'::regclass AND g.tgname LIKE 'tg\_tevi\_totaluri\_%') THEN
    RAISE EXCEPTION '20270308a: functia / triggerele noi exista deja';
  END IF;
END $stare$;

CREATE FUNCTION public.fn_executie_pachet_totaluri_instr()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_ids BIGINT[];
BEGIN
  -- pachetele atinse de INSTRUCȚIUNE, fiecare o dată, în ordinea id-urilor (L06)
  IF TG_OP = 'INSERT' THEN
    SELECT array_agg(DISTINCT n.pachet_id ORDER BY n.pachet_id) INTO v_ids FROM tr_nou n WHERE n.pachet_id IS NOT NULL;
  ELSIF TG_OP = 'DELETE' THEN
    SELECT array_agg(DISTINCT o.pachet_id ORDER BY o.pachet_id) INTO v_ids FROM tr_vechi o WHERE o.pachet_id IS NOT NULL;
  ELSE
    -- perechile OLD/NEW după id: doar cele cu o coloană relevantă schimbată; imaginile FĂRĂ pereche (UPDATE care schimbă id-ul) intră toate.
    -- Corect și la permutări de id: dacă fiecare pereche după id are aceleași coloane relevante, multisetul (pachet, tip, lungime, pending) e neschimbat.
    SELECT array_agg(DISTINCT x ORDER BY x) INTO v_ids FROM (
      SELECT unnest(ARRAY[n.pachet_id, o.pachet_id]) AS x
      FROM tr_nou n JOIN tr_vechi o ON o.id = n.id
      WHERE n.pachet_id IS DISTINCT FROM o.pachet_id OR n.tip_rand IS DISTINCT FROM o.tip_rand
         OR n.lungime_m IS DISTINCT FROM o.lungime_m OR n.sudura_sant_pending IS DISTINCT FROM o.sudura_sant_pending
      UNION ALL
      SELECT n.pachet_id FROM tr_nou n WHERE NOT EXISTS (SELECT 1 FROM tr_vechi o WHERE o.id = n.id)
      UNION ALL
      SELECT o.pachet_id FROM tr_vechi o WHERE NOT EXISTS (SELECT 1 FROM tr_nou n WHERE n.id = o.id)
    ) s WHERE x IS NOT NULL;
  END IF;
  IF v_ids IS NULL THEN RETURN NULL; END IF;

  -- (1) antetele: toate odată, ordonat, FOR NO KEY UPDATE = același lock pe care îl ia UPDATE-ul antetului (și triggerul de azi); NU intră în
  --     conflict cu KEY SHARE-ul pus de verificarea FK executie_tevi.pachet_id la inserări / mutări concurente (FOR UPDATE ar face deadlock acolo);
  -- (2) totalurile: instrucțiune nouă, după lock (snapshot nou în READ COMMITTED)
  PERFORM 1 FROM public.executie_pachete_lansare p WHERE p.id = ANY (v_ids) ORDER BY p.id FOR NO KEY UPDATE;
  UPDATE public.executie_pachete_lansare p
  SET nr_tevi = t.nr_tevi, total_lungime_m = t.total_lungime_m, nr_pending_sant = t.nr_pending_sant
  FROM (
    SELECT i.id,
           (SELECT COUNT(*) FROM public.executie_tevi x WHERE x.pachet_id = i.id AND x.tip_rand != 'separator') AS nr_tevi,
           (SELECT COALESCE(SUM(x.lungime_m), 0) FROM public.executie_tevi x WHERE x.pachet_id = i.id) AS total_lungime_m,
           (SELECT COUNT(*) FROM public.executie_tevi x WHERE x.pachet_id = i.id AND x.sudura_sant_pending = true) AS nr_pending_sant
    FROM unnest(v_ids) AS i(id)
  ) t
  WHERE p.id = t.id;
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_executie_pachet_totaluri_instr() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_executie_pachet_totaluri_instr() TO service_role;

DROP TRIGGER tg_tevi_update_totaluri ON public.executie_tevi;
CREATE TRIGGER tg_tevi_totaluri_ins AFTER INSERT ON public.executie_tevi
  REFERENCING NEW TABLE AS tr_nou FOR EACH STATEMENT EXECUTE FUNCTION public.fn_executie_pachet_totaluri_instr();
CREATE TRIGGER tg_tevi_totaluri_upd AFTER UPDATE ON public.executie_tevi
  REFERENCING OLD TABLE AS tr_vechi NEW TABLE AS tr_nou FOR EACH STATEMENT EXECUTE FUNCTION public.fn_executie_pachet_totaluri_instr();
CREATE TRIGGER tg_tevi_totaluri_del AFTER DELETE ON public.executie_tevi
  REFERENCING OLD TABLE AS tr_vechi FOR EACH STATEMENT EXECUTE FUNCTION public.fn_executie_pachet_totaluri_instr();

-- postcondițiile structurale (funcția nouă, funcția veche, triggerele exacte), înaintea ștampilelor
DO $verif$
DECLARE v_p regprocedure := 'public.fn_executie_pachet_totaluri_instr()'::regprocedure;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND pg_get_userbyid(p.proowner) = 'postgres' AND p.prosecdef
                   AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR has_function_privilege('anon', v_p, 'EXECUTE') OR has_function_privilege('authenticated', v_p, 'EXECUTE')
     OR (SELECT proacl::text FROM pg_proc WHERE oid = v_p) IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION '20270308a: postconditie functie noua (owner / DEFINER / cale / ACL)';
  END IF;
  IF md5(pg_get_functiondef(v_p)) IS DISTINCT FROM '46242a7bfce01e27dc75b390e454be91' THEN
    RAISE EXCEPTION '20270308a: functia noua nu e cea din acest fisier (md5 %)', md5(pg_get_functiondef(v_p));
  END IF;
  IF md5(pg_get_functiondef('public.fn_executie_update_pachet_totaluri()'::regprocedure)) IS DISTINCT FROM 'b49f7c1c41f8850904457663b0ad9376' THEN
    RAISE EXCEPTION '20270308a: functia veche s-a schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.executie_tevi'::regclass AND g.tgname = 'tg_tevi_update_totaluri')
     OR (SELECT count(*) FROM pg_trigger g WHERE g.tgrelid = 'public.executie_tevi'::regclass AND NOT g.tgisinternal AND g.tgenabled = 'O'
           AND g.tgfoid = v_p AND pg_get_triggerdef(g.oid) IN (
             'CREATE TRIGGER tg_tevi_totaluri_ins AFTER INSERT ON public.executie_tevi REFERENCING NEW TABLE AS tr_nou FOR EACH STATEMENT EXECUTE FUNCTION fn_executie_pachet_totaluri_instr()',
             'CREATE TRIGGER tg_tevi_totaluri_upd AFTER UPDATE ON public.executie_tevi REFERENCING OLD TABLE AS tr_vechi NEW TABLE AS tr_nou FOR EACH STATEMENT EXECUTE FUNCTION fn_executie_pachet_totaluri_instr()',
             'CREATE TRIGGER tg_tevi_totaluri_del AFTER DELETE ON public.executie_tevi REFERENCING OLD TABLE AS tr_vechi FOR EACH STATEMENT EXECUTE FUNCTION fn_executie_pachet_totaluri_instr()')) <> 3
     OR (SELECT count(*) FROM pg_trigger g WHERE g.tgfoid = v_p) <> 3 THEN
    RAISE EXCEPTION '20270308a: postconditie triggere (vechiul sters, cele 3 noi pe instructiune, definitia exacta)';
  END IF;
END $verif$;

-- ștampilele porților Izometrie, CALCULATE, după ultima schimbare (docs/izometrie/PORTI_REGULA.md pct. 3)
DO $stampile$
BEGIN
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
END $stampile$;

-- POST: porțile Izometrie verzi după ștampile + garda finală
DO $post$
BEGIN
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270308a: porti invalide dupa migrare: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270308a_executie_totaluri_pachet_vechi:' || txid_current() THEN
    RAISE EXCEPTION '20270308a: garda finala invalida';
  END IF;
END $post$;
