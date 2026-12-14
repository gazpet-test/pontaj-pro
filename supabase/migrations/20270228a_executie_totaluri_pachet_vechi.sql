-- Version 20270228120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <GLOBAL> --diferente-globale 20270228a_executie_totaluri_pachet_vechi.l15.tsv
--   (manifestul .l15.tsv îl generează pregătitorul pe clonă, docs/LIVRARE_L15_V2.md §5).
-- 20270228a_executie_totaluri_pachet_vechi — totalurile din antetul pachetului de lansare și pentru pachetul VECHI la mutarea unei țevi.
-- Bug (găsit 14.12.2026 la împărțirea pachetului 64, aprobarea A94): triggerul AFTER pe executie_tevi (tg_tevi_update_totaluri →
--   fn_executie_update_pachet_totaluri) recalcula nr_tevi / total_lungime_m / nr_pending_sant DOAR pentru COALESCE(NEW.pachet_id, OLD.pachet_id), adică la un
--   UPDATE care schimbă pachet_id doar pentru pachetul nou; antetul pachetului vechi rămânea cu totalurile dinainte (cache greșit, rândurile corecte).
-- Ce face (o tranzacție): înlocuiește corpul funcției cu aceeași formulă, aplicată pe AMBELE pachete când diferă (OLD.pachet_id și NEW.pachet_id), în ordinea
--   id-urilor (L06), cu antetele blocate ÎNTÂI (FOR UPDATE, ordonat) și totalurile citite după lock (snapshot nou → fără totaluri stale la scrieri concurente). Semnătura, owner-ul, SECURITY DEFINER, search_path, ACL-ul și triggerul rămân.
--   NU corectează datele: antetul pachetului 64 se recalculează separat, cu „da”-ul owner-ului (operație pe date reale, pct. 3).
--   Fișa a–e: trigger, nu automatizare — (a) nu citește conținut extern; (b) scrie doar coloanele de total din executie_pachete_lansare; (c) DEFINER, ca înainte;
--   (d) declanșat doar de scrierile pe executie_tevi (care trec prin gărzile existente); (e) n/a.
-- Revenire: supabase/revenire/20270228a_executie_totaluri_pachet_vechi_ROLLBACK.sql (corpul vechi, identic cu cel de azi).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270228a_executie_totaluri_pachet_vechi:' || txid_current() THEN
    RAISE EXCEPTION '20270228a: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270228a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270228a: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270228a: PLAFON_TRANZACTIE lipsa: % (cerut 5000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                   AND c.xmin::text = (txid_current() % 4294967296)::text
                   AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted)) THEN
    RAISE EXCEPTION '20270228a: AMPRENTA_GLOBALA_LIPSA (pasul inainte al runnerului lipseste)';
  END IF;
END $pre$;

-- Lock-urile, ÎNAINTEA verificărilor de stare (L14): triggerul rulează la orice scriere pe executie_tevi; tabela se blochează pe durata înlocuirii
LOCK TABLE public.executie_tevi IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE v_def text;
BEGIN
  IF to_regprocedure('public.fn_executie_update_pachet_totaluri()') IS NULL THEN
    RAISE EXCEPTION '20270228a: lipseste public.fn_executie_update_pachet_totaluri()';
  END IF;
  -- baseline: corpul de azi, exact (md5 pe pg_get_functiondef, citit live 14.12.2026); altceva = cineva l-a schimbat între timp → refuz
  SELECT md5(pg_get_functiondef('public.fn_executie_update_pachet_totaluri()'::regprocedure)) INTO v_def;
  IF v_def IS DISTINCT FROM 'b49f7c1c41f8850904457663b0ad9376' THEN
    RAISE EXCEPTION '20270228a: functia nu e cea asteptata (md5 %, asteptat b49f7c1c41f8850904457663b0ad9376)', v_def;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.executie_tevi'::regclass AND g.tgname = 'tg_tevi_update_totaluri'
                   AND g.tgfoid = 'public.fn_executie_update_pachet_totaluri()'::regprocedure AND NOT g.tgisinternal) THEN
    RAISE EXCEPTION '20270228a: triggerul tg_tevi_update_totaluri lipseste sau cheama alta functie';
  END IF;
END $stare$;

CREATE OR REPLACE FUNCTION public.fn_executie_update_pachet_totaluri()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_ids BIGINT[];
  v_pachet_id BIGINT;
BEGIN
  -- pachetele atinse: NEW și OLD (la mutare între pachete sunt două), fiecare o dată, în ordinea id-urilor (L06)
  SELECT array_agg(DISTINCT x ORDER BY x) INTO v_ids FROM unnest(ARRAY[
      CASE WHEN TG_OP <> 'DELETE' THEN NEW.pachet_id END,
      CASE WHEN TG_OP <> 'INSERT' THEN OLD.pachet_id END]) AS x
    WHERE x IS NOT NULL;
  IF v_ids IS NULL THEN RETURN COALESCE(NEW, OLD); END IF;
  -- (1) antetele se blocheaza INTAI, toate odata, in ordinea id-urilor; (2) totalurile se citesc DUPA lock, cu snapshot nou
  --     (READ COMMITTED: fiecare instructiune plpgsql are snapshot propriu) => includ tevile unei tranzactii concurente care a tinut antetul
  PERFORM 1 FROM public.executie_pachete_lansare p WHERE p.id = ANY (v_ids) ORDER BY p.id FOR UPDATE;
  FOREACH v_pachet_id IN ARRAY v_ids
  LOOP
    UPDATE public.executie_pachete_lansare p
    SET nr_tevi = (SELECT COUNT(*) FROM public.executie_tevi WHERE pachet_id = v_pachet_id AND tip_rand != 'separator'),
        total_lungime_m = (SELECT COALESCE(SUM(lungime_m), 0) FROM public.executie_tevi WHERE pachet_id = v_pachet_id),
        nr_pending_sant = (SELECT COUNT(*) FROM public.executie_tevi WHERE pachet_id = v_pachet_id AND sudura_sant_pending = true)
    WHERE p.id = v_pachet_id;
  END LOOP;

  RETURN COALESCE(NEW, OLD);
END;
$function$;

DO $post$
DECLARE v_p regprocedure := 'public.fn_executie_update_pachet_totaluri()'::regprocedure;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND pg_get_userbyid(p.proowner) = 'postgres' AND p.prosecdef
                   AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR has_function_privilege('anon', v_p, 'EXECUTE') OR has_function_privilege('authenticated', v_p, 'EXECUTE')
     OR (SELECT proacl::text FROM pg_proc WHERE oid = v_p) IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
    RAISE EXCEPTION '20270228a: postconditie functie (owner / DEFINER / cale / ACL neschimbat)';
  END IF;
  -- corpul pus e EXACT cel din acest fisier (md5 masurat pe clona); revenirea verifica acelasi md5 inainte sa-l inlocuiasca
  IF md5(pg_get_functiondef(v_p)) IS DISTINCT FROM 'a1669df1d27245e4a9643ab9943c054d' THEN
    RAISE EXCEPTION '20270228a: corpul pus nu e cel asteptat (md5 %)', md5(pg_get_functiondef(v_p));
  END IF;
END $post$;
