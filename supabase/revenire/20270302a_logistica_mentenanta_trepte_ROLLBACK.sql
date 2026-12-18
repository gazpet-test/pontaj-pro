-- REVENIRE 20270302a_logistica_mentenanta_trepte. Versiunea 20270302100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Pune înapoi definiția veche a v_logistica_alerte_globale (md5 f4abd58fbf7db4c9da09eb17300e5a78, CREATE OR REPLACE: aceleași coloane, drepturi,
-- proprietar; dependentul v_declaratie_tehnica_status rămâne), apoi scoate view-ul de stare, RPC-urile, funcțiile și cele 5 tabele noi.
-- Nu atinge fișele / intrările de service (cele create prin RPC rămân, ca fișe obișnuite).
-- L14: după LOCK, refuză dacă există VREUN rând în tabelele noi (șablon, operații, asignări, service-uri, evidență): sunt configurare aprobată și
--   istoric de lucru; revenirea cu date cere o decizie separată (alt fișier, aprobat).
-- Ordinea lock-urilor (L06): view-ul de alerte (ACCESS EXCLUSIVE doar pe view) → tabelele noi, de la copii spre părinți (evidența → service-uri →
--   asignări → linii → șabloane) — RPC-urile țin asignarea, apoi scriu în service-uri / evidență: revenirea nu ține nimic din ele când le cere.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270302a_logistica_mentenanta_trepte_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270302a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270302a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regclass('public.logistica_ment_sabloane') IS NULL OR to_regclass('public.logistica_ment_sablon_linii') IS NULL
     OR to_regclass('public.logistica_ment_asignari') IS NULL OR to_regclass('public.logistica_ment_servicii') IS NULL
     OR to_regclass('public.logistica_ment_efectuari') IS NULL OR to_regclass('public.v_ment_trepte_stare') IS NULL
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 8) = 'fn_ment_') <> 12
     OR (SELECT count(*) FROM pg_trigger t WHERE t.tgname IN ('lmsv_dovada_fisa', 'lme_dovada_intrare') AND NOT t.tgisinternal) <> 2
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.v_logistica_alerte_globale') AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres') THEN
    RAISE EXCEPTION '20270302a revenire: starea nu e cea pusa de migrare; nimic schimbat';
  END IF;
END $garda$;

ALTER VIEW public.v_logistica_alerte_globale OWNER TO postgres;   -- proprietarul actual (verificat): nu schimbă nimic, ia lock-ul DOAR pe view
LOCK TABLE public.logistica_ment_efectuari, public.logistica_ment_servicii, public.logistica_ment_asignari, public.logistica_ment_sablon_linii,
  public.logistica_ment_sabloane IN ACCESS EXCLUSIVE MODE;

DO $date$ DECLARE v_n text; BEGIN
  -- definiția pusă de migrare, cu security_invoker. md5 calculat pe PostgreSQL 17.5 (PGlite), unde textul extras al definițiilor vechi dă
  -- exact md5-urile din producție (v_declaratie_tehnica_status: 8f6ccc09…); se reverifică în proba pe clonă
  IF md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) IS DISTINCT FROM '8ef9d9d098bb39f330d900b568fd43f4'
     OR NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass
                      AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true')) THEN
    RAISE EXCEPTION '20270302a revenire: v_logistica_alerte_globale nu e definitia pusa de migrare (md5 %); nimic schimbat', md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true));
  END IF;
  SELECT string_agg(x.t || '=' || x.n, ', ') INTO v_n FROM (
    SELECT 'sabloane' AS t, count(*) AS n FROM public.logistica_ment_sabloane
    UNION ALL SELECT 'linii', count(*) FROM public.logistica_ment_sablon_linii
    UNION ALL SELECT 'asignari', count(*) FROM public.logistica_ment_asignari
    UNION ALL SELECT 'servicii', count(*) FROM public.logistica_ment_servicii
    UNION ALL SELECT 'efectuari', count(*) FROM public.logistica_ment_efectuari) x WHERE x.n > 0;
  IF v_n IS NOT NULL THEN
    RAISE EXCEPTION '20270302a revenire: exista date in tabelele noi (%) — configurare / istoric de lucru; revenirea cere decizie separata; nimic schimbat', v_n;
  END IF;
END $date$;

-- definiția veche, EXACT textul din dump-ul clonei 177 (pg_dump; md5 al pg_get_viewdef = f4abd58fbf7db4c9da09eb17300e5a78)
DO $view$
DECLARE v_acl text; v_acl2 text; v_col text; v_col2 text;
BEGIN
  SELECT coalesce(c.relacl::text, '-') INTO v_acl FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col
    FROM pg_attribute a WHERE a.attrelid = 'public.v_logistica_alerte_globale'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  CREATE OR REPLACE VIEW public.v_logistica_alerte_globale WITH (security_invoker='on') AS
 WITH ultima_fisa_per_activ AS (
         SELECT DISTINCT ON (f.activ_id) f.activ_id,
            f.urmatoarea_km AS urm_km,
            f.urmatoarea_ore AS urm_ore,
            f.urmatoarea_data AS urm_data,
            f.data_fisei AS ultima_fisa_data
           FROM public.logistica_service_fise f
          WHERE ((f.urmatoarea_km IS NOT NULL) OR (f.urmatoarea_data IS NOT NULL) OR (f.urmatoarea_ore IS NOT NULL))
          ORDER BY f.activ_id, f.data_fisei DESC, f.id DESC
        ), revizii_km AS (
         SELECT 'revizie_km'::text AS tip,
            a.id AS asset_id,
            a.nr_inmatriculare,
            a.marca,
            a.model,
            ((uf.urm_km)::numeric - km.km_live) AS km_ramase,
                CASE
                    WHEN (((uf.urm_km)::numeric - km.km_live) < (500)::numeric) THEN 'critic'::text
                    WHEN (((uf.urm_km)::numeric - km.km_live) < (1000)::numeric) THEN 'urgent'::text
                    ELSE 'aproape'::text
                END AS nivel,
            (((((((('Revizie km: '::text || a.marca) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' ('::text) || ((uf.urm_km)::numeric - km.km_live)) || ' km până la '::text) || uf.urm_km) || ')'::text) AS mesaj
           FROM ((public.logistica_active a
             JOIN ultima_fisa_per_activ uf ON ((uf.activ_id = a.id)))
             JOIN public.v_active_km_ore km ON ((km.activ_id = a.id)))
          WHERE ((uf.urm_km IS NOT NULL) AND (km.km_live IS NOT NULL) AND (a.vandut = false) AND (a.deep_sleep = false) AND (COALESCE(a.service_la_cerere, false) = false) AND (((uf.urm_km)::numeric - km.km_live) < (1500)::numeric) AND (((uf.urm_km)::numeric - km.km_live) > (- (50000)::numeric)))
        ), revizii_ore AS (
         SELECT 'revizie_ore'::text AS tip,
            a.id AS asset_id,
            a.nr_inmatriculare,
            a.marca,
            a.model,
            ((uf.urm_ore)::numeric - (km.ore_live)::numeric) AS km_ramase,
                CASE
                    WHEN (((uf.urm_ore)::numeric - (km.ore_live)::numeric) < (50)::numeric) THEN 'critic'::text
                    WHEN (((uf.urm_ore)::numeric - (km.ore_live)::numeric) < (100)::numeric) THEN 'urgent'::text
                    ELSE 'aproape'::text
                END AS nivel,
            (((((((('Revizie ore: '::text || a.marca) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' ('::text) || ((uf.urm_ore)::numeric - (km.ore_live)::numeric)) || ' ore până la '::text) || uf.urm_ore) || ')'::text) AS mesaj
           FROM ((public.logistica_active a
             JOIN ultima_fisa_per_activ uf ON ((uf.activ_id = a.id)))
             JOIN public.v_active_km_ore km ON ((km.activ_id = a.id)))
          WHERE ((uf.urm_ore IS NOT NULL) AND (km.ore_live IS NOT NULL) AND (a.vandut = false) AND (a.deep_sleep = false) AND (COALESCE(a.service_la_cerere, false) = false) AND (((uf.urm_ore)::numeric - (km.ore_live)::numeric) < (200)::numeric) AND (((uf.urm_ore)::numeric - (km.ore_live)::numeric) > (- (5000)::numeric)))
        ), revizii_data AS (
         SELECT 'revizie_data'::text AS tip,
            a.id AS asset_id,
            a.nr_inmatriculare,
            a.marca,
            a.model,
            ((uf.urm_data - CURRENT_DATE))::numeric AS km_ramase,
                CASE
                    WHEN ((uf.urm_data - CURRENT_DATE) < 7) THEN 'critic'::text
                    WHEN ((uf.urm_data - CURRENT_DATE) < 14) THEN 'urgent'::text
                    ELSE 'aproape'::text
                END AS nivel,
                CASE
                    WHEN ((uf.urm_data - CURRENT_DATE) < 0) THEN (((((((('Revizie DEPĂȘITĂ: '::text || a.marca) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' din '::text) || to_char((uf.urm_data)::timestamp with time zone, 'DD.MM.YYYY'::text)) || ' (acum '::text) || abs((uf.urm_data - CURRENT_DATE))) || ' zile)'::text)
                    ELSE (((((((('Revizie programată: '::text || a.marca) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' pe '::text) || to_char((uf.urm_data)::timestamp with time zone, 'DD.MM.YYYY'::text)) || ' ('::text) || (uf.urm_data - CURRENT_DATE)) || ' zile)'::text)
                END AS mesaj
           FROM (public.logistica_active a
             JOIN ultima_fisa_per_activ uf ON ((uf.activ_id = a.id)))
          WHERE ((uf.urm_data IS NOT NULL) AND (a.vandut = false) AND (a.deep_sleep = false) AND (COALESCE(a.service_la_cerere, false) = false) AND ((uf.urm_data - CURRENT_DATE) < 30) AND ((uf.urm_data - CURRENT_DATE) > '-365'::integer))
        ), telemetrie_veche AS (
         SELECT 'telemetrie_veche'::text AS tip,
            NULL::integer AS asset_id,
            NULL::text AS nr_inmatriculare,
            NULL::text AS marca,
            NULL::text AS model,
            ((CURRENT_DATE - max(logistica_telemetrie_zilnica.data)))::numeric AS km_ramase,
                CASE
                    WHEN ((CURRENT_DATE - max(logistica_telemetrie_zilnica.data)) > 14) THEN 'critic'::text
                    WHEN ((CURRENT_DATE - max(logistica_telemetrie_zilnica.data)) > 7) THEN 'urgent'::text
                    ELSE 'aproape'::text
                END AS nivel,
            (((('Ultima telemetrie EvoGPS: acum '::text || (CURRENT_DATE - max(logistica_telemetrie_zilnica.data))) || ' zile ('::text) || to_char((max(logistica_telemetrie_zilnica.data))::timestamp with time zone, 'DD.MM.YYYY'::text)) || ')'::text) AS mesaj
           FROM public.logistica_telemetrie_zilnica
         HAVING ((CURRENT_DATE - max(logistica_telemetrie_zilnica.data)) > 7)
        )
 SELECT revizii_km.tip,
    revizii_km.asset_id,
    revizii_km.nr_inmatriculare,
    revizii_km.marca,
    revizii_km.model,
    revizii_km.km_ramase,
    revizii_km.nivel,
    revizii_km.mesaj
   FROM revizii_km
UNION ALL
 SELECT revizii_ore.tip,
    revizii_ore.asset_id,
    revizii_ore.nr_inmatriculare,
    revizii_ore.marca,
    revizii_ore.model,
    revizii_ore.km_ramase,
    revizii_ore.nivel,
    revizii_ore.mesaj
   FROM revizii_ore
UNION ALL
 SELECT revizii_data.tip,
    revizii_data.asset_id,
    revizii_data.nr_inmatriculare,
    revizii_data.marca,
    revizii_data.model,
    revizii_data.km_ramase,
    revizii_data.nivel,
    revizii_data.mesaj
   FROM revizii_data
UNION ALL
 SELECT telemetrie_veche.tip,
    telemetrie_veche.asset_id,
    telemetrie_veche.nr_inmatriculare,
    telemetrie_veche.marca,
    telemetrie_veche.model,
    telemetrie_veche.km_ramase,
    telemetrie_veche.nivel,
    telemetrie_veche.mesaj
   FROM telemetrie_veche;
  SELECT coalesce(c.relacl::text, '-') INTO v_acl2 FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col2
    FROM pg_attribute a WHERE a.attrelid = 'public.v_logistica_alerte_globale'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  IF v_acl2 IS DISTINCT FROM v_acl OR v_col2 IS DISTINCT FROM v_col THEN
    RAISE EXCEPTION '20270302a revenire: drepturile / coloanele view-ului s-au schimbat (% / %)', v_acl2, v_col2;
  END IF;
END $view$;

DROP VIEW public.v_ment_trepte_stare;
-- gărzile dovezii (pe tabelele existente): după verificarea „fără date” nu mai există nicio fișă / intrare legată
DROP TRIGGER lmsv_dovada_fisa ON public.logistica_service_fise;
DROP TRIGGER lme_dovada_intrare ON public.logistica_service_intrari;
DROP FUNCTION public.fn_ment_tg_dovada_fisa();
DROP FUNCTION public.fn_ment_tg_dovada_intrare();
DROP FUNCTION public.fn_ment_service_finalizeaza(uuid, integer, integer, integer, integer, date, jsonb, text);
DROP FUNCTION public.fn_ment_asignare_salveaza(integer, bigint, integer, text, integer, integer);
DROP FUNCTION public.fn_ment_propunere(integer, integer);
DROP FUNCTION public.fn_ment_poate_service();
DROP FUNCTION public.fn_ment_asteptate(bigint, integer);
DROP FUNCTION public.fn_ment_eticheta(bigint, integer);
DROP FUNCTION public.fn_ment_treapta_tinta(integer, integer, integer);
DROP FUNCTION public.fn_ment_prag_ore();
DROP TABLE public.logistica_ment_efectuari;
DROP TABLE public.logistica_ment_servicii;
DROP TABLE public.logistica_ment_asignari;
DROP TABLE public.logistica_ment_sablon_linii;
DROP TABLE public.logistica_ment_sabloane;
DROP FUNCTION public.fn_ment_tg_sablon_linie();
DROP FUNCTION public.fn_ment_tg_sablon();

DO $post$ BEGIN
  IF to_regclass('public.logistica_ment_sabloane') IS NOT NULL OR to_regclass('public.logistica_ment_sablon_linii') IS NOT NULL
     OR to_regclass('public.logistica_ment_asignari') IS NOT NULL OR to_regclass('public.logistica_ment_servicii') IS NOT NULL
     OR to_regclass('public.logistica_ment_efectuari') IS NOT NULL OR to_regclass('public.v_ment_trepte_stare') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 8) = 'fn_ment_')
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conname IN ('fk_lme_intrare', 'fk_lmsv_fisa', 'fk_lma_activ', 'fk_lmsl_preset', 'fk_lme_preset'))
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname IN ('lmsv_dovada_fisa', 'lme_dovada_intrare')) THEN
    RAISE EXCEPTION '20270302a revenire post: obiectele migrarii inca exista';
  END IF;
  IF md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) IS DISTINCT FROM 'f4abd58fbf7db4c9da09eb17300e5a78'
     OR NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass
                      AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true'))
     OR (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass) <> 1 THEN
    RAISE EXCEPTION '20270302a revenire post: v_logistica_alerte_globale nu e definitia veche (md5 %)', md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true));
  END IF;
  IF to_regclass('public.v_declaratie_tehnica_status') IS NOT NULL
     AND md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true)) IS DISTINCT FROM '8f6ccc095813657bf4345b5474b94ed4' THEN
    RAISE EXCEPTION '20270302a revenire post: v_declaratie_tehnica_status s-a schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270302a_logistica_mentenanta_trepte_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270302a revenire: garda finala invalida';
  END IF;
END $post$;
