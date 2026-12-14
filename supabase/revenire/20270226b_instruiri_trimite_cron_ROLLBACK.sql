-- Version 20270226130001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 (fara amprenta globala).
-- Revenirea 20270226b: scoate jobul pg_cron „instruiri_trimite” (cron.unschedule). Nu atinge datele; se aplica INAINTEA reveniri 20270226a.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270226b_instruiri_trimite_cron_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270226b ROLLBACK: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270226b ROLLBACK: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270226b ROLLBACK: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270226b ROLLBACK: PLAFON_TRANZACTIE lipsa: % (cerut 5000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('cron.job') IS NULL OR to_regprocedure('cron.unschedule(text)') IS NULL OR NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'instruiri_trimite') THEN
    RAISE EXCEPTION '20270226b ROLLBACK: jobul instruiri_trimite nu exista';
  END IF;
END $pre$;

SELECT cron.unschedule('instruiri_trimite');

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'instruiri_trimite') THEN RAISE EXCEPTION '20270226b ROLLBACK: postconditie esuata'; END IF;
END $post$;
