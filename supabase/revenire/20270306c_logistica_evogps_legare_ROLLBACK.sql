-- REVENIRE 20270306c_logistica_evogps_legare. Versiunea 20270306300001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Pune înapoi definiția v_active_km_ore_bord de la 20270306a (md5 d001fdd1996455b4993bc4a6fe606438, CREATE OR REPLACE: aceleași coloane,
-- drepturi, proprietar; dependentul v_active_km_ore rămâne) și comentariul ei, apoi scoate trigger-ele porții, dreptului și confirmării de pe telemetrie, indexul
-- idx_telemetrie_evogps_nume, v_evogps_trackere, funcțiile fn_evogps_* / fn_telemetrie_evogps_legare și cele 3 tabele (fără CASCADE).
-- Date (L14): după lock, REFUZĂ dacă există vreo legătură sau vreo primire (jurnalul ține zilele „de legat”, care NU sunt în telemetrie:
--   scoaterea lor ar pierde date; legăturile sunt decizii ale omului). Trackerele (doar nume, completate de migrare din istoric și de importuri)
--   se scot: reaplicarea le reface din telemetrie. Revenirea e pentru intervalul de dinaintea primului import EvoGPS de după aplicare; mai
--   târziu e o decizie separată (export + golire, cu „da”-ul owner-ului). Rândurile de telemetrie scrise prin poartă rămân (importuri normale).
-- L14: după lock, refuză dacă obiectele noi au alți dependenți (view-uri, FK-uri din alte tabele) sau dacă definițiile nu sunt cele puse de migrare.
-- Ordinea lock-urilor (L06), ca în migrare: v_active_km_ore_bord (ALTER VIEW … OWNER) → telemetria (ACCESS EXCLUSIVE, DROP TRIGGER / INDEX) →
--   primiri → legături → trackere (ACCESS EXCLUSIVE, înaintea verificării „fără date”) → v_evogps_trackere → funcțiile.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270306c_logistica_evogps_legare_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270306c revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270306c revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270306c revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.logistica_evogps_trackere') IS NULL OR to_regclass('public.logistica_evogps_legaturi') IS NULL
     OR to_regclass('public.logistica_evogps_primiri') IS NULL OR to_regclass('public.v_evogps_trackere') IS NULL
     OR to_regclass('public.idx_telemetrie_evogps_nume') IS NULL OR to_regclass('public.v_active_km_ore_bord') IS NULL
     OR to_regprocedure('public.fn_telemetrie_evogps_legare()') IS NULL OR to_regprocedure('public.fn_evogps_amprenta(jsonb)') IS NULL
     OR to_regprocedure('public.fn_telemetrie_evogps_drept()') IS NULL OR to_regprocedure('public.fn_telemetrie_evogps_confirma()') IS NULL
     OR to_regprocedure('public.fn_evogps_zile_ambigue(bigint)') IS NULL
     OR to_regprocedure('public.fn_evogps_legatura_adauga(uuid,text,integer,date,date,text)') IS NULL
     OR to_regprocedure('public.fn_evogps_legatura_inchide(bigint,date,date,boolean,text)') IS NULL THEN
    RAISE EXCEPTION '20270306c revenire: starea nu e cea pusa de migrare; nimic schimbat';
  END IF;
  IF (SELECT count(*) FROM pg_class c WHERE c.oid IN (to_regclass('public.v_active_km_ore_bord'), to_regclass('public.v_evogps_trackere'))
        AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres') <> 2
     OR (SELECT count(*) FROM pg_class c WHERE c.oid IN (to_regclass('public.logistica_evogps_trackere'), to_regclass('public.logistica_evogps_legaturi'),
           to_regclass('public.logistica_evogps_primiri')) AND c.relkind = 'r' AND pg_get_userbyid(c.relowner) = 'postgres') <> 3 THEN
    RAISE EXCEPTION '20270306c revenire: proprietarul / tipul obiectelor nu e cel pus de migrare; nimic schimbat';
  END IF;
END $garda$;

ALTER VIEW public.v_active_km_ore_bord OWNER TO postgres;   -- proprietarul actual (verificat): nu schimbă nimic, ia lock-ul DOAR pe view
LOCK TABLE public.logistica_telemetrie_zilnica IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.logistica_evogps_primiri, public.logistica_evogps_legaturi, public.logistica_evogps_trackere IN ACCESS EXCLUSIVE MODE;
ALTER VIEW public.v_evogps_trackere OWNER TO postgres;
ALTER FUNCTION public.fn_telemetrie_evogps_legare() OWNER TO postgres;
ALTER FUNCTION public.fn_telemetrie_evogps_drept() OWNER TO postgres;
ALTER FUNCTION public.fn_telemetrie_evogps_confirma() OWNER TO postgres;
ALTER FUNCTION public.fn_evogps_amprenta(jsonb) OWNER TO postgres;
ALTER FUNCTION public.fn_evogps_zile_ambigue(bigint) OWNER TO postgres;
ALTER FUNCTION public.fn_evogps_legatura_adauga(uuid, text, integer, date, date, text) OWNER TO postgres;
ALTER FUNCTION public.fn_evogps_legatura_inchide(bigint, date, date, boolean, text) OWNER TO postgres;

DO $pre$ BEGIN
  IF md5(pg_get_viewdef('public.v_active_km_ore_bord'::regclass, true)) IS DISTINCT FROM '23ba2f6077072a91995cf7e0d67d3cdc'
     OR md5(pg_get_viewdef('public.v_evogps_trackere'::regclass, true)) IS DISTINCT FROM '56980ed279e382dbdc4bd5857f0a0063' THEN
    RAISE EXCEPTION '20270306c revenire: definitiile view-urilor nu sunt cele puse de migrare; nimic schimbat';
  END IF;
  IF (SELECT string_agg(p.proname || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':' || pg_get_userbyid(p.proowner)
                        || ':' || array_to_string(p.proconfig, ';'), ',' ORDER BY p.proname)
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn_evogps%' OR p.proname IN ('fn_telemetrie_evogps_legare', 'fn_telemetrie_evogps_drept', 'fn_telemetrie_evogps_confirma')))
     IS DISTINCT FROM 'fn_evogps_amprenta:1bd7100618017cfd479c656fbc854041:false:i:postgres:search_path=public, pg_temp,fn_evogps_legatura_adauga:fac1276c8312edf0d5b65a7b2e913a57:true:v:postgres:search_path=public, pg_temp,fn_evogps_legatura_inchide:be0908f71c2f6b10fdec6463a94591ee:true:v:postgres:search_path=public, pg_temp,fn_evogps_zile_ambigue:2694d8422a82a39a900aac82b7b3f022:false:s:postgres:search_path=public, pg_temp,fn_telemetrie_evogps_confirma:44f0a3554537fd94d33bd6890b0bc476:true:v:postgres:search_path=public, pg_temp,fn_telemetrie_evogps_drept:fe51535d76cfe18815f8512ebbe16c8e:false:v:postgres:search_path=public, pg_temp,fn_telemetrie_evogps_legare:bdd73488149406cc4851523f3613db31:true:v:postgres:search_path=public, pg_temp' THEN
    RAISE EXCEPTION '20270306c revenire: functiile nu sunt cele puse de migrare; nimic schimbat';
  END IF;
  -- trigger-ele puse de migrare: exact cele două, singurele care folosesc funcțiile lor
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_telemetrie_zilnica'::regclass AND t.tgname = 'trg_telemetrie_evogps_legare'
                   AND pg_get_triggerdef(t.oid) = 'CREATE TRIGGER trg_telemetrie_evogps_legare BEFORE INSERT OR UPDATE ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_telemetrie_evogps_legare()')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_telemetrie_zilnica'::regclass AND t.tgname = 'trg_telemetrie_evogps_drept'
                   AND pg_get_triggerdef(t.oid) = 'CREATE TRIGGER trg_telemetrie_evogps_drept BEFORE INSERT OR UPDATE ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_telemetrie_evogps_drept()')
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgfoid = 'public.fn_telemetrie_evogps_legare()'::regprocedure AND t.tgname <> 'trg_telemetrie_evogps_legare')
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgfoid = 'public.fn_telemetrie_evogps_drept()'::regprocedure AND t.tgname <> 'trg_telemetrie_evogps_drept')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_telemetrie_zilnica'::regclass AND t.tgname = 'trg_telemetrie_evogps_confirma'
                   AND pg_get_triggerdef(t.oid) = 'CREATE TRIGGER trg_telemetrie_evogps_confirma AFTER INSERT OR UPDATE ON public.logistica_telemetrie_zilnica FOR EACH ROW EXECUTE FUNCTION fn_telemetrie_evogps_confirma()')
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgfoid = 'public.fn_telemetrie_evogps_confirma()'::regprocedure AND t.tgname <> 'trg_telemetrie_evogps_confirma') THEN
    RAISE EXCEPTION '20270306c revenire: trigger-ul portii nu e cel pus de migrare; nimic schimbat';
  END IF;
  -- dependenții obiectelor noi: EXACT cei puși de migrare (view-urile v_active_km_ore_bord / v_evogps_trackere, FK-urile dintre tabelele noi)
  IF (SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-')
        FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
       WHERE d.classid = 'pg_rewrite'::regclass AND r.ev_class NOT IN ('public.v_active_km_ore_bord'::regclass, 'public.v_evogps_trackere'::regclass)
         AND ((d.refclassid = 'pg_class'::regclass AND d.refobjid IN ('public.logistica_evogps_trackere'::regclass, 'public.logistica_evogps_legaturi'::regclass,
                 'public.logistica_evogps_primiri'::regclass, 'public.v_evogps_trackere'::regclass))
           OR (d.refclassid = 'pg_proc'::regclass AND d.refobjid IN ('public.fn_evogps_amprenta(jsonb)'::regprocedure, 'public.fn_evogps_zile_ambigue(bigint)'::regprocedure))))
       IS DISTINCT FROM '-'
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.contype = 'f'
                  AND k.confrelid IN ('public.logistica_evogps_trackere'::regclass, 'public.logistica_evogps_legaturi'::regclass, 'public.logistica_evogps_primiri'::regclass)
                  AND k.conrelid NOT IN ('public.logistica_evogps_legaturi'::regclass, 'public.logistica_evogps_primiri'::regclass)) THEN
    RAISE EXCEPTION '20270306c revenire: obiectele noi au alti dependenti; nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.logistica_evogps_legaturi) OR EXISTS (SELECT 1 FROM public.logistica_evogps_primiri) THEN
    RAISE EXCEPTION '20270306c revenire: exista legaturi / primiri EvoGPS (date noi); nimic schimbat';
  END IF;
END $pre$;

-- definiția de la 20270306a, EXACT (md5 al pg_get_viewdef = d001fdd1996455b4993bc4a6fe606438)
DO $view$
DECLARE v_acl text; v_acl2 text; v_col text; v_col2 text; v_dep text; v_dep2 text; v_opt text; v_opt2 text;
BEGIN
  SELECT coalesce(c.relacl::text, '-'), coalesce(c.reloptions::text, '-') INTO v_acl, v_opt FROM pg_class c WHERE c.oid = 'public.v_active_km_ore_bord'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col
    FROM pg_attribute a WHERE a.attrelid = 'public.v_active_km_ore_bord'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-') INTO v_dep
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
   WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_active_km_ore_bord'::regclass AND r.ev_class <> 'public.v_active_km_ore_bord'::regclass;
  CREATE OR REPLACE VIEW public.v_active_km_ore_bord WITH (security_invoker = on) AS
  WITH azi AS (
    SELECT (now() AT TIME ZONE 'Europe/Bucharest')::date AS zi
  ), citiri AS MATERIALIZED (
    SELECT c.activ_id, c.tip, c.val, c.data, c.sursa, c.sursa_id, c.acceptata FROM public.v_km_ore_citiri_bord c
  ), ancora AS (
    SELECT DISTINCT ON (c.activ_id, c.tip) c.activ_id, c.tip, c.val, c.data, c.sursa, c.sursa_id
      FROM citiri c
     WHERE c.acceptata
     ORDER BY c.activ_id, c.tip, c.data DESC, c.val DESC, c.sursa DESC, c.sursa_id DESC
  ), respinse AS (
    SELECT c.activ_id, c.tip, count(*) AS n
      FROM citiri c
     WHERE NOT c.acceptata
     GROUP BY c.activ_id, c.tip
  ), nume_multi AS (
    SELECT t.raw_data ->> 'evogps_name' AS nume
      FROM public.logistica_telemetrie_zilnica t
     WHERE t.sursa = 'evogps' AND (t.raw_data ->> 'evogps_name') IS NOT NULL
     GROUP BY t.raw_data ->> 'evogps_name'
    HAVING count(DISTINCT t.asset_id) > 1
  ), evo AS MATERIALIZED (
    SELECT e.activ_id, v.tip, e.data, v.val, (e.sigur AND v.val >= 0 AND v.val <= p.max_pe_zi) AS bun
      FROM (SELECT t.asset_id::bigint AS activ_id, t.data, t.total_km_zi, t.ore_motor_secunde,
                   (EXISTS (SELECT 1 FROM public.evogps_alias x
                             WHERE x.activ AND x.asset_id = t.asset_id AND lower(x.evogps_name) = lower(t.raw_data ->> 'evogps_name'))
                    OR ((t.raw_data ->> 'evogps_name') IS NOT NULL
                        AND (t.raw_data ->> 'match_type') IS DISTINCT FROM 'fuzzy'
                        AND NOT EXISTS (SELECT 1 FROM nume_multi m WHERE m.nume = (t.raw_data ->> 'evogps_name')))) AS sigur
              FROM public.logistica_telemetrie_zilnica t
             WHERE t.sursa = 'evogps' AND t.data <= (SELECT azi.zi FROM azi)) e
     CROSS JOIN LATERAL (VALUES ('km'::text, e.total_km_zi::numeric), ('ore'::text, e.ore_motor_secunde::numeric / 3600.0)) v(tip, val)
      JOIN public.fn_km_ore_praguri() p ON p.tip = v.tip
     WHERE v.val IS NOT NULL
  ), parcurs AS (
    SELECT a.activ_id, a.tip,
           sum(e.val) FILTER (WHERE e.bun) AS parcurs,
           count(*) FILTER (WHERE e.bun) AS zile,
           count(*) FILTER (WHERE NOT e.bun) AS nesigure
      FROM ancora a
      JOIN evo e ON e.activ_id = a.activ_id AND e.tip = a.tip AND e.data > a.data
     GROUP BY a.activ_id, a.tip
  )
  SELECT la.id AS activ_id, t.tip,
         an.val AS bord_val, an.data AS bord_data, an.sursa AS bord_sursa, an.sursa_id AS bord_sursa_id,
         CASE WHEN an.val IS NULL THEN NULL::numeric ELSE COALESCE(pa.parcurs, 0) END AS parcurs_evogps,
         COALESCE(pa.zile, 0) AS zile_evogps,
         COALESCE(pa.nesigure, 0) AS randuri_evogps_nesigure,
         COALESCE(r.n, 0) AS citiri_respinse,
         CASE WHEN an.val IS NULL THEN NULL::numeric ELSE an.val + COALESCE(pa.parcurs, 0) END AS valoare_curenta
    FROM public.logistica_active la
   CROSS JOIN (VALUES ('km'::text), ('ore'::text)) t(tip)
    LEFT JOIN ancora an ON an.activ_id = la.id AND an.tip = t.tip
    LEFT JOIN parcurs pa ON pa.activ_id = la.id AND pa.tip = t.tip
    LEFT JOIN respinse r ON r.activ_id = la.id AND r.tip = t.tip;
  SELECT coalesce(c.relacl::text, '-'), coalesce(c.reloptions::text, '-') INTO v_acl2, v_opt2 FROM pg_class c WHERE c.oid = 'public.v_active_km_ore_bord'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col2
    FROM pg_attribute a WHERE a.attrelid = 'public.v_active_km_ore_bord'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-') INTO v_dep2
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
   WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_active_km_ore_bord'::regclass AND r.ev_class <> 'public.v_active_km_ore_bord'::regclass;
  IF v_acl2 IS DISTINCT FROM v_acl OR v_opt2 IS DISTINCT FROM v_opt OR v_col2 IS DISTINCT FROM v_col OR v_dep2 IS DISTINCT FROM v_dep THEN
    RAISE EXCEPTION '20270306c revenire: v_active_km_ore_bord si-a schimbat drepturile / optiunile / coloanele / dependentii (% / % / % / %)', v_acl2, v_opt2, v_col2, v_dep2;
  END IF;
END $view$;
COMMENT ON VIEW public.v_active_km_ore_bord IS '20270306a: km / ore curente = ultima citire de bord acceptată + parcursul EvoGPS sigur de după ea (un rând pe activ și tip). Sursa afișată în Service.';

DROP TRIGGER trg_telemetrie_evogps_legare ON public.logistica_telemetrie_zilnica;
DROP TRIGGER trg_telemetrie_evogps_drept ON public.logistica_telemetrie_zilnica;
DROP TRIGGER trg_telemetrie_evogps_confirma ON public.logistica_telemetrie_zilnica;
DROP INDEX public.idx_telemetrie_evogps_nume;
DROP VIEW public.v_evogps_trackere;
DROP FUNCTION public.fn_evogps_legatura_adauga(uuid, text, integer, date, date, text);
DROP FUNCTION public.fn_evogps_legatura_inchide(bigint, date, date, boolean, text);
DROP FUNCTION public.fn_telemetrie_evogps_legare();
DROP FUNCTION public.fn_telemetrie_evogps_drept();
DROP FUNCTION public.fn_telemetrie_evogps_confirma();
DROP FUNCTION public.fn_evogps_zile_ambigue(bigint);
DROP FUNCTION public.fn_evogps_amprenta(jsonb);
DROP TABLE public.logistica_evogps_primiri;
DROP TABLE public.logistica_evogps_legaturi;
DROP TABLE public.logistica_evogps_trackere;

DO $post$ BEGIN
  IF md5(pg_get_viewdef('public.v_active_km_ore_bord'::regclass, true)) IS DISTINCT FROM 'd001fdd1996455b4993bc4a6fe606438'
     OR to_regclass('public.logistica_evogps_trackere') IS NOT NULL OR to_regclass('public.logistica_evogps_legaturi') IS NOT NULL
     OR to_regclass('public.logistica_evogps_primiri') IS NOT NULL OR to_regclass('public.v_evogps_trackere') IS NOT NULL
     OR to_regclass('public.idx_telemetrie_evogps_nume') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn_evogps%' OR p.proname IN ('fn_telemetrie_evogps_legare', 'fn_telemetrie_evogps_drept', 'fn_telemetrie_evogps_confirma')))
     OR (SELECT string_agg(t.tgname, ',' ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid = 'public.logistica_telemetrie_zilnica'::regclass AND NOT t.tgisinternal)
        IS DISTINCT FROM 'trg_telemetrie_fleetlink_garda,trg_telemetrie_update_km_actuali,trg_update_km_actuali_din_telemetrie' THEN
    RAISE EXCEPTION '20270306c revenire: starea dupa revenire nu e cea veche';
  END IF;
END $post$;
