-- REVENIRE 20270306a_logistica_km_ore_bord. Versiunea 20270306100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Pune înapoi definiția veche a v_active_km_ore (md5 2ed497be75fd2d1f74200f0d693bfbdc, CREATE OR REPLACE: aceleași coloane, drepturi, proprietar;
-- dependenții v_logistica_alerte_globale / v_ment_trepte_stare rămân) și corpul vechi al fn_update_km_actuali_din_telemetrie
-- (md5 4dd19f90f3117ab5898dd0f9acaa74b5), apoi scoate v_active_km_ore_bord și v_km_ore_citiri_bord (fără CASCADE).
-- Date: migrarea nu a scris nimic, deci revenirea nu are ce date să refuze. De reținut: km_actuali NU se reurcă retroactiv la kilometrajul
--   EvoGPS importat cât timp migrarea a fost activă (trigger-ul vechi urcă din nou doar la următorul rând de telemetrie).
-- L14: după lock, refuză dacă view-urile noi au alți dependenți decât lanțul pus de migrare (v_active_km_ore → v_active_km_ore_bord →
--   v_km_ore_citiri_bord) sau dacă definițiile nu sunt cele puse de migrare.
-- Ordinea lock-urilor (L06): v_active_km_ore → funcția → v_active_km_ore_bord → v_km_ore_citiri_bord → fn_km_ore_praguri → jurnalul de
--   ajustări (SHARE ROW EXCLUSIVE, pentru DROP TRIGGER). Scoate și trigger-ul jurnalului (fn_km_ore_ajustare_aplica): ajustările salvate
--   rămân în jurnal; ecranul vechi scrie din nou activul singur.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270306a_logistica_km_ore_bord_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270306a revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270306a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270306a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.v_km_ore_citiri_bord') IS NULL OR to_regclass('public.v_active_km_ore_bord') IS NULL OR to_regclass('public.v_active_km_ore') IS NULL
     OR to_regprocedure('public.fn_update_km_actuali_din_telemetrie()') IS NULL OR to_regprocedure('public.fn_km_ore_praguri()') IS NULL
     OR to_regprocedure('public.fn_km_ore_ajustare_aplica()') IS NULL THEN
    RAISE EXCEPTION '20270306a revenire: starea nu e cea pusa de migrare; nimic schimbat';
  END IF;
  IF (SELECT count(*) FROM pg_class c WHERE c.oid IN (to_regclass('public.v_active_km_ore'), to_regclass('public.v_active_km_ore_bord'), to_regclass('public.v_km_ore_citiri_bord'))
        AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres') <> 3
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_km_ore_praguri()') AND pg_get_userbyid(p.proowner) = 'postgres') THEN
    RAISE EXCEPTION '20270306a revenire: proprietarul / tipul obiectelor nu e cel pus de migrare; nimic schimbat';
  END IF;
END $garda$;

ALTER VIEW public.v_active_km_ore OWNER TO postgres;   -- proprietarul actual (verificat): nu schimbă nimic, ia lock-ul DOAR pe view
ALTER FUNCTION public.fn_update_km_actuali_din_telemetrie() OWNER TO postgres;
ALTER VIEW public.v_active_km_ore_bord OWNER TO postgres;
ALTER VIEW public.v_km_ore_citiri_bord OWNER TO postgres;
ALTER FUNCTION public.fn_km_ore_praguri() OWNER TO postgres;
LOCK TABLE public.logistica_active_km_ore_ajustari IN SHARE ROW EXCLUSIVE MODE;   -- DROP TRIGGER: lock-ul înaintea verificării

DO $pre$ BEGIN
  IF md5(pg_get_viewdef('public.v_active_km_ore'::regclass, true)) IS DISTINCT FROM '49e19aa085209b9ab37ec0dcbf2a0237'
     OR md5(pg_get_viewdef('public.v_km_ore_citiri_bord'::regclass, true)) IS DISTINCT FROM 'b797e55c0a717c3fb7201bb6d031cd96'
     OR md5(pg_get_viewdef('public.v_active_km_ore_bord'::regclass, true)) IS DISTINCT FROM 'd001fdd1996455b4993bc4a6fe606438' THEN
    RAISE EXCEPTION '20270306a revenire: definitiile nu sunt cele puse de migrare; nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_update_km_actuali_din_telemetrie()'::regprocedure AND p.prosecdef
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND md5(replace(p.prosrc, chr(13), '')) = '5a1a01c4976c89ada70366501d94572d') THEN
    RAISE EXCEPTION '20270306a revenire: fn_update_km_actuali_din_telemetrie nu e cea pusa de migrare; nimic schimbat';
  END IF;
  -- dependenții view-urilor noi: EXACT lanțul pus de migrare (alt view / funcție construită pe ele = decizie separată)
  IF (SELECT coalesce(string_agg(DISTINCT d.refobjid::regclass::text || '<-' || r.ev_class::regclass::text, ',' ORDER BY d.refobjid::regclass::text || '<-' || r.ev_class::regclass::text), '-')
        FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
       WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid IN ('public.v_active_km_ore_bord'::regclass, 'public.v_km_ore_citiri_bord'::regclass)
         AND r.ev_class <> d.refobjid)
     IS DISTINCT FROM 'v_active_km_ore_bord<-v_active_km_ore,v_km_ore_citiri_bord<-v_active_km_ore_bord'
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refobjid IN ('public.v_active_km_ore_bord'::regclass, 'public.v_km_ore_citiri_bord'::regclass)
                  AND d.classid <> 'pg_rewrite'::regclass AND d.deptype = 'n') THEN
    RAISE EXCEPTION '20270306a revenire: view-urile noi au alti dependenti; nimic schimbat';
  END IF;
  -- funcția pragurilor: folosită EXACT de cele două view-uri noi
  IF (SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-')
        FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
       WHERE d.classid = 'pg_rewrite'::regclass AND d.refclassid = 'pg_proc'::regclass AND d.refobjid = 'public.fn_km_ore_praguri()'::regprocedure)
     IS DISTINCT FROM 'v_active_km_ore_bord,v_km_ore_citiri_bord'
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass AND d.refobjid = 'public.fn_km_ore_praguri()'::regprocedure
                  AND d.classid <> 'pg_rewrite'::regclass AND d.deptype = 'n')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_km_ore_praguri()'::regprocedure AND md5(replace(p.prosrc, chr(13), '')) = 'f37c2ba0f3d50eb8888db9861d36942c') THEN
    RAISE EXCEPTION '20270306a revenire: fn_km_ore_praguri are alti dependenti sau alt corp; nimic schimbat';
  END IF;
  -- trigger-ul jurnalului: exact cel pus de migrare, singurul pe tabel; funcția lui = corpul pus de migrare
  IF (SELECT string_agg(pg_get_triggerdef(t.oid), ' | ') FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_active_km_ore_ajustari'::regclass AND NOT t.tgisinternal)
       IS DISTINCT FROM 'CREATE TRIGGER trg_km_ore_ajustare_aplica AFTER INSERT ON public.logistica_active_km_ore_ajustari FOR EACH ROW EXECUTE FUNCTION fn_km_ore_ajustare_aplica()'
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_km_ore_ajustare_aplica()'::regprocedure AND md5(replace(p.prosrc, chr(13), '')) = '6aea910efdcf03d8e8634ed860452fb8')
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgfoid = 'public.fn_km_ore_ajustare_aplica()'::regprocedure AND t.tgname <> 'trg_km_ore_ajustare_aplica') THEN
    RAISE EXCEPTION '20270306a revenire: trigger-ul jurnalului de ajustari nu e cel pus de migrare; nimic schimbat';
  END IF;
END $pre$;

-- definiția veche, EXACT textul din dump-ul clonei 177 (md5 al pg_get_viewdef = 2ed497be75fd2d1f74200f0d693bfbdc)
DO $view$
DECLARE v_acl text; v_acl2 text; v_col text; v_col2 text; v_dep text; v_dep2 text;
BEGIN
  SELECT coalesce(c.relacl::text, '-') INTO v_acl FROM pg_class c WHERE c.oid = 'public.v_active_km_ore'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col
    FROM pg_attribute a WHERE a.attrelid = 'public.v_active_km_ore'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-') INTO v_dep
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
   WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_active_km_ore'::regclass AND r.ev_class <> 'public.v_active_km_ore'::regclass;
  CREATE OR REPLACE VIEW public.v_active_km_ore WITH (security_invoker='on') AS
 SELECT a.id AS activ_id,
    GREATEST((a.km_actuali)::numeric, (ka.km_max)::numeric, (kf.km_max)::numeric, kt.km_max) AS km_live,
    GREATEST(a.ore_functionare_actuale, oa.ore_max, ofi.ore_max, ot.ore_max) AS ore_live,
    a.km_actuali AS km_manual,
    ka.km_max AS km_din_alimentari,
    kf.km_max AS km_din_service,
    kt.km_max AS km_din_telemetrie,
    kt.ultima_data AS ultima_telemetrie_data,
    a.ore_functionare_actuale AS ore_manual,
    oa.ore_max AS ore_din_alimentari,
    ofi.ore_max AS ore_din_service,
    ot.ore_max AS ore_din_telemetrie
   FROM ((((((public.logistica_active a
     LEFT JOIN ( SELECT logistica_alimentari.active_id,
            max(logistica_alimentari.km_la_alimentare) AS km_max
           FROM public.logistica_alimentari
          WHERE (logistica_alimentari.km_la_alimentare IS NOT NULL)
          GROUP BY logistica_alimentari.active_id) ka ON ((ka.active_id = a.id)))
     LEFT JOIN ( SELECT logistica_alimentari.active_id,
            max(logistica_alimentari.ore_la_alimentare) AS ore_max
           FROM public.logistica_alimentari
          WHERE (logistica_alimentari.ore_la_alimentare IS NOT NULL)
          GROUP BY logistica_alimentari.active_id) oa ON ((oa.active_id = a.id)))
     LEFT JOIN ( SELECT logistica_service_fise.activ_id,
            max(GREATEST(logistica_service_fise.km_iesire, logistica_service_fise.km_intrare)) AS km_max
           FROM public.logistica_service_fise
          WHERE ((logistica_service_fise.km_iesire IS NOT NULL) OR (logistica_service_fise.km_intrare IS NOT NULL))
          GROUP BY logistica_service_fise.activ_id) kf ON ((kf.activ_id = a.id)))
     LEFT JOIN ( SELECT logistica_service_fise.activ_id,
            max(GREATEST(logistica_service_fise.ore_iesire, logistica_service_fise.ore_intrare)) AS ore_max
           FROM public.logistica_service_fise
          WHERE ((logistica_service_fise.ore_iesire IS NOT NULL) OR (logistica_service_fise.ore_intrare IS NOT NULL))
          GROUP BY logistica_service_fise.activ_id) ofi ON ((ofi.activ_id = a.id)))
     LEFT JOIN ( SELECT logistica_telemetrie_zilnica.asset_id,
            max(logistica_telemetrie_zilnica.km_sfarsit_zi) AS km_max,
            max(logistica_telemetrie_zilnica.data) AS ultima_data
           FROM public.logistica_telemetrie_zilnica
          WHERE (logistica_telemetrie_zilnica.km_sfarsit_zi IS NOT NULL)
          GROUP BY logistica_telemetrie_zilnica.asset_id) kt ON ((kt.asset_id = a.id)))
     LEFT JOIN ( SELECT logistica_telemetrie_zilnica.asset_id,
            (max(((logistica_telemetrie_zilnica.ore_motor_secunde)::numeric / 3600.0)))::integer AS ore_max
           FROM public.logistica_telemetrie_zilnica
          WHERE ((logistica_telemetrie_zilnica.ore_motor_secunde IS NOT NULL) AND (logistica_telemetrie_zilnica.ore_motor_secunde > 0))
          GROUP BY logistica_telemetrie_zilnica.asset_id) ot ON ((ot.asset_id = a.id)));
  SELECT coalesce(c.relacl::text, '-') INTO v_acl2 FROM pg_class c WHERE c.oid = 'public.v_active_km_ore'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col2
    FROM pg_attribute a WHERE a.attrelid = 'public.v_active_km_ore'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-') INTO v_dep2
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
   WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_active_km_ore'::regclass AND r.ev_class <> 'public.v_active_km_ore'::regclass;
  IF v_acl2 IS DISTINCT FROM v_acl OR v_col2 IS DISTINCT FROM v_col OR v_dep2 IS DISTINCT FROM v_dep THEN
    RAISE EXCEPTION '20270306a revenire: v_active_km_ore si-a schimbat drepturile / coloanele / dependentii (% / % / %)', v_acl2, v_col2, v_dep2;
  END IF;
END $view$;

-- corpul vechi, EXACT din dump-ul clonei 177 (md5 4dd19f90f3117ab5898dd0f9acaa74b5)
CREATE OR REPLACE FUNCTION public.fn_update_km_actuali_din_telemetrie() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  -- KM rămâne sync ca înainte
  IF NEW.km_sfarsit_zi IS NOT NULL THEN
    UPDATE public.logistica_active
    SET km_actuali = NEW.km_sfarsit_zi
    WHERE id = NEW.asset_id
      AND (km_actuali IS NULL OR km_actuali < NEW.km_sfarsit_zi);
  END IF;

  -- ORE EvoGPS → ore_actuale_evogps (NU ore_functionare_actuale care e ore BORD)
  IF NEW.ore_motor_secunde IS NOT NULL AND NEW.ore_motor_secunde > 0 THEN
    UPDATE public.logistica_active
    SET ore_actuale_evogps = (NEW.ore_motor_secunde / 3600)::integer
    WHERE id = NEW.asset_id
      AND (ore_actuale_evogps IS NULL OR ore_actuale_evogps < (NEW.ore_motor_secunde / 3600)::integer);
  END IF;

  RETURN NEW;
END;
$$;
COMMENT ON FUNCTION public.fn_update_km_actuali_din_telemetrie() IS 'Refactor 22.05.2026: ore EvoGPS → ore_actuale_evogps (separat de ore_functionare_actuale = ore bord).';

DROP VIEW public.v_active_km_ore_bord;
DROP VIEW public.v_km_ore_citiri_bord;
DROP FUNCTION public.fn_km_ore_praguri();
DROP TRIGGER trg_km_ore_ajustare_aplica ON public.logistica_active_km_ore_ajustari;
DROP FUNCTION public.fn_km_ore_ajustare_aplica();

DO $post$ BEGIN
  IF md5(pg_get_viewdef('public.v_active_km_ore'::regclass, true)) IS DISTINCT FROM '2ed497be75fd2d1f74200f0d693bfbdc'
     OR to_regclass('public.v_active_km_ore_bord') IS NOT NULL OR to_regclass('public.v_km_ore_citiri_bord') IS NOT NULL
     OR to_regprocedure('public.fn_km_ore_praguri()') IS NOT NULL OR to_regprocedure('public.fn_km_ore_ajustare_aplica()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_active_km_ore_ajustari'::regclass AND NOT t.tgisinternal)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_update_km_actuali_din_telemetrie()'::regprocedure AND p.prosecdef
                      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                      AND md5(replace(p.prosrc, chr(13), '')) = '4dd19f90f3117ab5898dd0f9acaa74b5') THEN
    RAISE EXCEPTION '20270306a revenire: starea dupa revenire nu e cea veche';
  END IF;
END $post$;
