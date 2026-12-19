-- Version 20270302100100. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270302b — Logistică: FleetLink faza 1, programarea zilnică (pg_cron → pg_net → edge „fleetlink-sync”, cu x-intern-secret din Vault).
--   SE APLICĂ DOAR DUPĂ: 20270302a aplicată ȘI edge-ul „fleetlink-sync” publicat (verify_jwt=false, în NO_JWT) ȘI secretele FLEETLINK_* puse
--   ȘI o rulare manuală reușită din butonul „Sincronizează FleetLink” (ordinea de livrare: docs/logistica/FLEETLINK.md).
--   '20 4 * * *' (UTC, pg_cron pe GMT) = 06:20 ora României iarna, 07:20 vara: o dată pe zi, înaintea zilei de lucru. FleetLink e doar citit.
-- Ce face: UN job pg_cron. Nu creează obiecte de schemă. Revenire: supabase/revenire/20270302b_logistica_fleetlink_cron_ROLLBACK.sql (cron.unschedule).
DO $pre$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270302b_logistica_fleetlink_cron:' || txid_current() THEN
    RAISE EXCEPTION '20270302b: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270302b: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270302b: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
END $pre$;

DO $stare$
BEGIN
  IF to_regprocedure('public.fn_fleetlink_rulare_porneste(text,uuid)') IS NULL OR to_regprocedure('public.fn_fleetlink_rulare_inchide(bigint,jsonb)') IS NULL
     OR to_regclass('public.logistica_fleetlink_rulari') IS NULL THEN
    RAISE EXCEPTION '20270302b: lipseste 20270302a';
  END IF;
  IF to_regclass('cron.job') IS NULL OR to_regprocedure('cron.schedule(text,text,text)') IS NULL
     OR to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') IS NULL OR to_regclass('vault.decrypted_secrets') IS NULL THEN
    RAISE EXCEPTION '20270302b: lipsesc pg_cron / pg_net / vault';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'fleetlink_sync') THEN RAISE EXCEPTION '20270302b: jobul fleetlink_sync exista deja'; END IF;
  IF current_setting('cron.timezone', true) IS DISTINCT FROM 'GMT' THEN
    RAISE EXCEPTION '20270302b: cron.timezone = % (astept GMT)', coalesce(current_setting('cron.timezone', true), '<nesetat>');
  END IF;
  IF (SELECT count(*) FROM vault.decrypted_secrets WHERE name = 'INTERN_EDGE_SECRET' AND decrypted_secret ~ '^[0-9a-f]{64}$') <> 1 THEN
    RAISE EXCEPTION '20270302b: INTERN_EDGE_SECRET lipsa sau nu are formatul de 64 hex';
  END IF;
  -- condiția de livrare verificabilă din BD: cel puțin o rulare manuală (buton) reușită a funcției edge publicate
  IF NOT EXISTS (SELECT 1 FROM public.logistica_fleetlink_rulari r WHERE r.apelant = 'buton' AND r.stare = 'ok') THEN
    RAISE EXCEPTION '20270302b: nicio rulare manuala reusita a fleetlink-sync — intai edge-ul publicat + secretele + butonul';
  END IF;
END $stare$;

-- timeout 60 s la pg_net: funcția edge își termină singură treaba (termen intern 90 s pentru FleetLink); răspunsul nu e folosit de cron
SELECT cron.schedule('fleetlink_sync', '20 4 * * *', $cmd$SELECT net.http_post(url := 'https://dxczwkbciseqniprspcu.supabase.co/functions/v1/fleetlink-sync', body := '{"mod":"cron"}'::jsonb, headers := jsonb_build_object('Content-Type', 'application/json', 'x-intern-secret', (SELECT s.decrypted_secret FROM vault.decrypted_secrets s WHERE s.name = 'INTERN_EDGE_SECRET')), timeout_milliseconds := 60000)$cmd$);

DO $post$
BEGIN
  IF (SELECT count(*) FROM cron.job WHERE jobname = 'fleetlink_sync' AND schedule = '20 4 * * *' AND active AND command LIKE '%/functions/v1/fleetlink-sync''%'
        AND command LIKE '%INTERN_EDGE_SECRET%') <> 1 THEN
    RAISE EXCEPTION '20270302b: postconditie cron';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270302b_logistica_fleetlink_cron:' || txid_current() THEN
    RAISE EXCEPTION '20270302b: garda finala invalida';
  END IF;
END $post$;
