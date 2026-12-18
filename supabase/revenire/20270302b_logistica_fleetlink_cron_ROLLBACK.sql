-- REVENIRE 20270302b_logistica_fleetlink_cron. Versiunea 20270302100101. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Scoate jobul pg_cron „fleetlink_sync” (cron.unschedule). Nu atinge datele; se aplică ÎNAINTEA revenirii 20270302a.
DO $pre$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270302b_logistica_fleetlink_cron_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270302b revenire: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270302b revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270302b revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('cron.job') IS NULL OR to_regprocedure('cron.unschedule(text)') IS NULL
     OR (SELECT count(*) FROM cron.job WHERE jobname = 'fleetlink_sync' AND command LIKE '%/functions/v1/fleetlink-sync''%') <> 1 THEN
    RAISE EXCEPTION '20270302b revenire: jobul fleetlink_sync nu exista (sau nu e cel pus de migrare)';
  END IF;
END $pre$;

SELECT cron.unschedule('fleetlink_sync');

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'fleetlink_sync') THEN RAISE EXCEPTION '20270302b revenire: postconditie esuata'; END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270302b_logistica_fleetlink_cron_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270302b revenire: garda finala invalida';
  END IF;
END $post$;
