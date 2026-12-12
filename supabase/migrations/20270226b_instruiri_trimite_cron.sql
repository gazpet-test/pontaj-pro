-- Version 20270226130000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <GLOBAL> --diferente-globale
-- 20270226b_instruiri_trimite_cron — Instruiri zilnice, E4: programarea cronului „instruiri_trimite” (pg_cron → pg_net → edge „instruiri-trimite”, cu x-intern-secret din Vault).
--   SE APLICĂ DOAR DUPĂ: 20270226a aplicată ȘI edge-ul „instruiri-trimite” publicat (verify_jwt=false, în NO_JWT) ȘI probă manuală reușită (docs/executie/INSTRUIRI_E4.md, ordinea de livrare).
--   '* 0-6 * * 1-6' (UTC, pg_cron pe GMT) = în fiecare minut între 00:00 și 06:59 UTC, luni–sâmbătă = de la 02:00 / 03:00 (EET / EEST) până la 09:00 / 10:00 ora României: acoperă orice confirmare
--   realistă dinaintea termenului de 09:00 (mailul pleacă la ≥ 5 minute după confirmare, nu la începutul unei ferestre înguste) și expirarea trimiterilor „în curs”. Excepție asumată: o confirmare făcută
--   între 00:00 și 02:00/03:00 ora României ar aștepta primul minut al ferestrei (tot înainte de 09:00) — nimeni nu confirmă instruirile noaptea; duminica nu rulează (instruirile sunt luni–sâmbătă). Regulile de timp
--   (ziua dosarului, ≥ 5 minute după confirmare, înainte de 09:00; alertele 08:30 / 08:50) le aplică funcțiile SQL din 20270226a, NU cronul.
-- Ce face: UN job pg_cron. Nu creează obiecte de schemă. Revenire: supabase/revenire/20270226b_instruiri_trimite_cron_ROLLBACK.sql (cron.unschedule).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270226b_instruiri_trimite_cron:' || txid_current() THEN
    RAISE EXCEPTION '20270226b: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270226b: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270226b: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270226b: PLAFON_TRANZACTIE lipsa: % (cerut 5000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                   AND c.xmin::text = (txid_current() % 4294967296)::text
                   AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted)) THEN
    RAISE EXCEPTION '20270226b: AMPRENTA_GLOBALA_LIPSA (pasul inainte al runnerului lipseste)';
  END IF;
END $pre$;

DO $stare$
BEGIN
  IF to_regprocedure('public.fn_instruiri_trimitere_de_facut(timestamptz)') IS NULL OR to_regclass('public.instruiri_alerte') IS NULL THEN
    RAISE EXCEPTION '20270226b: lipseste 20270226a';
  END IF;
  IF to_regclass('cron.job') IS NULL OR to_regprocedure('cron.schedule(text,text,text)') IS NULL
     OR to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') IS NULL OR to_regclass('vault.decrypted_secrets') IS NULL THEN
    RAISE EXCEPTION '20270226b: lipsesc pg_cron / pg_net / vault';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'instruiri_trimite') THEN RAISE EXCEPTION '20270226b: jobul instruiri_trimite exista deja'; END IF;
  IF current_setting('cron.timezone', true) IS DISTINCT FROM 'GMT' THEN
    RAISE EXCEPTION '20270226b: cron.timezone = % (astept GMT)', coalesce(current_setting('cron.timezone', true), '<nesetat>');
  END IF;
  IF (SELECT count(*) FROM vault.decrypted_secrets WHERE name = 'INTERN_EDGE_SECRET' AND decrypted_secret ~ '^[0-9a-f]{64}$') <> 1 THEN
    RAISE EXCEPTION '20270226b: INTERN_EDGE_SECRET lipsa sau nu are formatul de 64 hex';
  END IF;
END $stare$;

SELECT cron.schedule('instruiri_trimite', '* 0-6 * * 1-6', $cmd$SELECT net.http_post(url := 'https://dxczwkbciseqniprspcu.supabase.co/functions/v1/instruiri-trimite', body := '{"mod":"cron"}'::jsonb, headers := jsonb_build_object('Content-Type', 'application/json', 'x-intern-secret', (SELECT s.decrypted_secret FROM vault.decrypted_secrets s WHERE s.name = 'INTERN_EDGE_SECRET')), timeout_milliseconds := 30000)$cmd$);

DO $post$
BEGIN
  IF (SELECT count(*) FROM cron.job WHERE jobname = 'instruiri_trimite' AND schedule = '* 0-6 * * 1-6' AND active AND command LIKE '%/functions/v1/instruiri-trimite%' AND command LIKE '%INTERN_EDGE_SECRET%') <> 1 THEN
    RAISE EXCEPTION '20270226b: postconditie cron';
  END IF;
END $post$;
