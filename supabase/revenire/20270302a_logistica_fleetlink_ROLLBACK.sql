-- REVENIRE 20270302a_logistica_fleetlink. Versiunea 20270302100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Se aplică DUPĂ revenirea 20270302b (cronul), dacă 20270302b a fost aplicată.
-- Pune înapoi definiția veche a v_logistica_alerte_globale (înlocuirea inversă a fragmentului; md5 f4abd58fbf7db4c9da09eb17300e5a78), scoate
-- garda de pe telemetrie, CHECK-ul sursei revine la lista veche, scoate RPC-urile, funcțiile și cele două tabele noi.
-- L14: după LOCK, refuză dacă există VREO rulare (deci și vreo citire) sau VREUN rând de telemetrie 'fleetlink': orele au intrat deja în
--   telemetrie / ore_actuale_evogps, iar ștergerea jurnalului le-ar lăsa fără explicație. Revenirea cu date cere o decizie separată (alt fișier, aprobat).
-- Ordinea lock-urilor (L06): view-ul de alerte (ACCESS EXCLUSIVE doar pe view) → telemetria → rulările → citirile — aceeași ca în migrare
--   (view, apoi telemetria) și ca în RPC-uri (rularea înaintea citirilor).
DO $garda$ DECLARE v_cron boolean; BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270302a_logistica_fleetlink_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270302a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270302a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.logistica_fleetlink_rulari') IS NULL OR to_regclass('public.logistica_fleetlink_citiri') IS NULL
     OR to_regprocedure('public.fn_fleetlink_rulare_inchide(bigint,jsonb)') IS NULL OR to_regprocedure('public.fn_fleetlink_rulare_porneste(text,uuid)') IS NULL
     OR to_regprocedure('public.fn_fleetlink_poate_porni()') IS NULL OR to_regprocedure('public.fn_fleetlink_drept(uuid)') IS NULL
     OR to_regprocedure('public.fn_fleetlink_serie_canonica(text)') IS NULL OR to_regprocedure('public.fn_telemetrie_fleetlink_garda()') IS NULL
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn_fleetlink%') <> 5
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_telemetrie_zilnica'::regclass AND t.tgname = 'trg_telemetrie_fleetlink_garda'
                      AND t.tgfoid = 'public.fn_telemetrie_fleetlink_garda()'::regprocedure)
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.v_logistica_alerte_globale') AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres') THEN
    RAISE EXCEPTION '20270302a revenire: starea nu e cea pusa de migrare; nimic schimbat';
  END IF;
  -- cronul (20270302b) trebuie scos întâi: altfel ar porni rulări pe o funcție edge fără RPC-uri. SQL dinamic: o referință statică la
  -- cron.job s-ar rezolva la planificare și ar pica acolo unde pg_cron lipsește (clonă / probă locală).
  IF to_regclass('cron.job') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM cron.job WHERE jobname = $1)' INTO v_cron USING 'fleetlink_sync';
    IF v_cron THEN
      RAISE EXCEPTION '20270302a revenire: jobul pg_cron fleetlink_sync exista — se aplica intai revenirea 20270302b; nimic schimbat';
    END IF;
  END IF;
END $garda$;

ALTER VIEW public.v_logistica_alerte_globale OWNER TO postgres;   -- proprietarul actual (verificat): nu schimbă nimic, ia lock-ul DOAR pe view
LOCK TABLE public.logistica_telemetrie_zilnica, public.logistica_fleetlink_rulari, public.logistica_fleetlink_citiri IN ACCESS EXCLUSIVE MODE;

DO $date$ DECLARE v_r bigint; v_c bigint; v_t bigint; BEGIN
  IF md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) IS DISTINCT FROM '23e99915a1f99c1356e70260d041d10a'
     OR NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass
                      AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true')) THEN
    RAISE EXCEPTION '20270302a revenire: v_logistica_alerte_globale nu e definitia pusa de migrare (md5 %); nimic schimbat', md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true));
  END IF;
  SELECT count(*) INTO v_r FROM public.logistica_fleetlink_rulari;
  SELECT count(*) INTO v_c FROM public.logistica_fleetlink_citiri;
  SELECT count(*) INTO v_t FROM public.logistica_telemetrie_zilnica WHERE sursa = 'fleetlink';
  IF v_r > 0 OR v_c > 0 OR v_t > 0 THEN
    RAISE EXCEPTION '20270302a revenire: exista % rulari, % citiri si % randuri de telemetrie fleetlink — orele au intrat deja in ERP; revenirea cere decizie separata; nimic schimbat', v_r, v_c, v_t;
  END IF;
END $date$;

-- view-ul de alerte: înlocuirea inversă a fragmentului (aceleași drepturi, coloane, dependențe)
DO $alerte$
DECLARE
  v_def text := pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true);
  v_vechi constant text := '           FROM logistica_telemetrie_zilnica' || chr(10) || '         HAVING (CURRENT_DATE - max(logistica_telemetrie_zilnica.data)) > 7' || chr(10);
  v_nou constant text := '           FROM logistica_telemetrie_zilnica' || chr(10) || '          WHERE logistica_telemetrie_zilnica.sursa = ''evogps''::text' || chr(10)
                          || '         HAVING (CURRENT_DATE - max(logistica_telemetrie_zilnica.data)) > 7' || chr(10);
  v_acl text; v_acl2 text; v_col text; v_col2 text; v_dep text; v_dep2 text;
BEGIN
  IF (length(v_def) - length(replace(v_def, v_nou, ''))) / length(v_nou) <> 1 THEN
    RAISE EXCEPTION '20270302a revenire: fragmentul pus de migrare nu apare exact o data; nimic schimbat';
  END IF;
  SELECT coalesce(c.relacl::text, '-') INTO v_acl FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col
    FROM pg_attribute a WHERE a.attrelid = 'public.v_logistica_alerte_globale'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-') INTO v_dep
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_logistica_alerte_globale'::regclass
     AND r.ev_class <> 'public.v_logistica_alerte_globale'::regclass;
  EXECUTE 'CREATE OR REPLACE VIEW public.v_logistica_alerte_globale WITH (security_invoker = on) AS ' || replace(v_def, v_nou, v_vechi);
  SELECT coalesce(c.relacl::text, '-') INTO v_acl2 FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col2
    FROM pg_attribute a WHERE a.attrelid = 'public.v_logistica_alerte_globale'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-') INTO v_dep2
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_logistica_alerte_globale'::regclass
     AND r.ev_class <> 'public.v_logistica_alerte_globale'::regclass;
  IF v_acl2 IS DISTINCT FROM v_acl OR v_col2 IS DISTINCT FROM v_col OR v_dep2 IS DISTINCT FROM v_dep THEN
    RAISE EXCEPTION '20270302a revenire: drepturile / coloanele / dependentele view-ului s-au schimbat (% / % / %)', v_acl2, v_col2, v_dep2;
  END IF;
END $alerte$;

DROP TRIGGER trg_telemetrie_fleetlink_garda ON public.logistica_telemetrie_zilnica;
DROP FUNCTION public.fn_telemetrie_fleetlink_garda();
ALTER TABLE public.logistica_telemetrie_zilnica DROP CONSTRAINT logistica_telemetrie_zilnica_sursa_check;
ALTER TABLE public.logistica_telemetrie_zilnica ADD CONSTRAINT logistica_telemetrie_zilnica_sursa_check
  CHECK (sursa = ANY (ARRAY['evogps'::text, 'manual'::text, 'rompetrol'::text, 'altele'::text]));
DROP FUNCTION public.fn_fleetlink_rulare_inchide(bigint, jsonb);
DROP FUNCTION public.fn_fleetlink_rulare_porneste(text, uuid);
DROP FUNCTION public.fn_fleetlink_poate_porni();
DROP FUNCTION public.fn_fleetlink_drept(uuid);
DROP FUNCTION public.fn_fleetlink_serie_canonica(text);
DROP TABLE public.logistica_fleetlink_citiri;
DROP TABLE public.logistica_fleetlink_rulari;

DO $post$ BEGIN
  IF to_regclass('public.logistica_fleetlink_rulari') IS NOT NULL OR to_regclass('public.logistica_fleetlink_citiri') IS NOT NULL
     OR to_regclass('public.logistica_fleetlink_rulari_id_seq') IS NOT NULL OR to_regclass('public.logistica_fleetlink_citiri_id_seq') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn_fleetlink%' OR p.proname = 'fn_telemetrie_fleetlink_garda'))
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.confrelid = 'public.logistica_active'::regclass AND k.conname = 'fk_lfc_activ') THEN
    RAISE EXCEPTION '20270302a revenire post: obiectele migrarii inca exista';
  END IF;
  IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.logistica_telemetrie_zilnica'::regclass AND k.conname = 'logistica_telemetrie_zilnica_sursa_check')
       IS DISTINCT FROM 'CHECK ((sursa = ANY (ARRAY[''evogps''::text, ''manual''::text, ''rompetrol''::text, ''altele''::text])))'
     OR (SELECT string_agg(t.tgname, ',' ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_telemetrie_zilnica'::regclass AND NOT t.tgisinternal)
       IS DISTINCT FROM 'trg_telemetrie_update_km_actuali,trg_update_km_actuali_din_telemetrie' THEN
    RAISE EXCEPTION '20270302a revenire post: CHECK-ul sursei / trigger-ele telemetriei nu sunt cele vechi';
  END IF;
  IF md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) IS DISTINCT FROM 'f4abd58fbf7db4c9da09eb17300e5a78'
     OR NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass
                      AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true'))
     OR (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass) <> 1 THEN
    RAISE EXCEPTION '20270302a revenire post: v_logistica_alerte_globale nu e definitia veche (md5 %)', md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true));
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270302a_logistica_fleetlink_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270302a revenire: garda finala invalida';
  END IF;
END $post$;
