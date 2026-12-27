-- REVENIRE 20270321a_logistica_alerte_depasiri_extreme. Versiunea 20270321100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Pune înapoi EXACT definițiile de dinainte: v_logistica_alerte_globale = textul din 20270302c (md5 pg_get_viewdef db2838940bd1921b49d3eee75cd9a1f4),
-- v_declaratie_tehnica_status = textul din 20270229d (md5 8f6ccc095813657bf4345b5474b94ed4). CREATE OR REPLACE: aceleași coloane, drepturi,
-- proprietar, dependenți. Fără date. Refuză dacă definițiile de acum nu sunt EXACT cele puse de 20270321a (md5 calculate pe PostgreSQL 17 /
-- PGlite, reverificate în proba pe clonă) sau dacă drepturile / security_invoker diferă.
-- Ordinea lock-urilor (L06): alerte → declarație, ca în migrare (ALTER VIEW … OWNER TO postgres = fără efect, ia lock-ul doar pe view);
-- proprietarul postgres e verificat ÎNAINTE de ALTER și din nou sub lock (r1 P2).
-- După revenire: niciun rând de alertă nu apare în plus, iar cele care dispar sunt DOAR cele două feluri aduse de migrare — verificat într-O
-- SINGURĂ instrucțiune (definiția pusă de migrare inlinată ca CTE față de view-ul repus = o singură fotografie a datelor; r1 P2); un rând
-- dispărut cu mesaj NULL nu e „al migrării” (predicatul se cere ADEVĂRAT, IS NOT TRUE — r2 P2).
-- IZO_PORTI: neatins — doar view-urile de Logistică (alerte, declarație tehnică); nimic din perimetrul Izometrie / magazie_bucati
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270321a_logistica_alerte_depasiri_extreme_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270321a revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270321a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270321a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regclass('public.v_logistica_alerte_globale') IS NULL OR to_regclass('public.v_declaratie_tehnica_status') IS NULL
     OR to_regclass('public.v_ment_trepte_stare') IS NULL OR to_regclass('public.v_active_km_ore') IS NULL THEN
    RAISE EXCEPTION '20270321a revenire: view-urile de Logistica lipsesc; nimic schimbat';
  END IF;
  -- proprietarul se verifică ÎNAINTE de ALTER VIEW … OWNER TO postgres (altfel ALTER-ul l-ar schimba în tăcere; r1 P2)
  IF (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass) IS DISTINCT FROM 'postgres'
     OR (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass) IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION '20270321a revenire: proprietarul view-urilor nu e postgres; nimic schimbat';
  END IF;
END $garda$;
SET LOCAL search_path = public, pg_temp;

ALTER VIEW public.v_logistica_alerte_globale OWNER TO postgres;
ALTER VIEW public.v_declaratie_tehnica_status OWNER TO postgres;

DO $pre$
DECLARE v_m1 text; v_m2 text; v_vol text; v_fn oid[]; v_fn_noi oid[];
BEGIN
  IF (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass) IS DISTINCT FROM 'postgres'
     OR (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass) IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION '20270321a revenire: proprietarul view-urilor nu e postgres (sub lock); nimic schimbat';
  END IF;
  v_m1 := md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true));
  v_m2 := md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true));
  IF v_m1 IS DISTINCT FROM 'b7da06a906f887e997dc6ae82a9b5bf2' THEN
    RAISE EXCEPTION '20270321a revenire: v_logistica_alerte_globale nu e definitia pusa de migrare (md5 %); nimic schimbat', v_m1;
  END IF;
  IF v_m2 IS DISTINCT FROM 'ce4ea3a0e0983f4548a408153d1465e2' THEN
    RAISE EXCEPTION '20270321a revenire: v_declaratie_tehnica_status nu e definitia pusa de migrare (md5 %); nimic schimbat', v_m2;
  END IF;
  IF (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass
                      AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true'))
     OR (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass
                      AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true')) THEN
    RAISE EXCEPTION '20270321a revenire: view-urile trebuie sa aiba exact optiunea security_invoker = on; nimic schimbat';
  END IF;
  IF (SELECT string_agg(x.grantee::regrole::text || '=' || x.privilege_type || CASE WHEN x.is_grantable THEN '*' ELSE '' END, ',' ORDER BY x.grantee::regrole::text, x.privilege_type)
        FROM pg_class c, aclexplode(c.relacl) x WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass)
     IS DISTINCT FROM 'anon=DELETE,anon=INSERT,anon=REFERENCES,anon=SELECT,anon=TRIGGER,anon=UPDATE,authenticated=DELETE,authenticated=INSERT,authenticated=REFERENCES,authenticated=SELECT,authenticated=TRIGGER,authenticated=UPDATE,postgres=DELETE,postgres=INSERT,postgres=MAINTAIN,postgres=REFERENCES,postgres=SELECT,postgres=TRIGGER,postgres=TRUNCATE,postgres=UPDATE,service_role=DELETE,service_role=INSERT,service_role=MAINTAIN,service_role=REFERENCES,service_role=SELECT,service_role=TRIGGER,service_role=TRUNCATE,service_role=UPDATE' THEN
    RAISE EXCEPTION '20270321a revenire: drepturile v_declaratie_tehnica_status difera de cele revizuite; nimic schimbat';
  END IF;
  -- fotografia unică din postcondiții cere funcții STABLE / IMMUTABLE în lanțul view-urilor (ca în migrare): (1) funcțiile numite de regulile
  -- de rescriere (recursiv prin view-uri), (2) închiderea peste apelurile dintre funcții — pg_depend + numele din corpuri (prosrc; r2 P2)
  SELECT coalesce(array_agg(x.objid), '{}'::oid[]) INTO v_fn FROM (
    WITH RECURSIVE dep(classid, objid) AS (
        SELECT 'pg_class'::regclass::oid, c.oid FROM pg_class c
         WHERE c.oid IN ('public.v_logistica_alerte_globale'::regclass, 'public.v_declaratie_tehnica_status'::regclass)
      UNION
        SELECT d.refclassid, d.refobjid
          FROM dep JOIN pg_rewrite r ON dep.classid = 'pg_class'::regclass::oid AND r.ev_class = dep.objid
          JOIN pg_depend d ON d.classid = 'pg_rewrite'::regclass AND d.objid = r.oid
         WHERE d.refclassid IN ('pg_class'::regclass::oid, 'pg_proc'::regclass::oid))
    SELECT dep.objid FROM dep WHERE dep.classid = 'pg_proc'::regclass::oid) x;
  LOOP
    SELECT array_agg(DISTINCT q.oid) INTO v_fn_noi FROM (
        SELECT d.refobjid AS oid FROM pg_depend d
         WHERE d.classid = 'pg_proc'::regclass AND d.objid = ANY (v_fn) AND d.refclassid = 'pg_proc'::regclass
      UNION ALL
        SELECT p2.oid FROM pg_proc p JOIN pg_proc p2 ON p2.pronamespace = 'public'::regnamespace AND p2.oid <> p.oid
         WHERE p.oid = ANY (v_fn) AND p2.proname ~ '^[A-Za-z_][A-Za-z0-9_]*$' AND p.prosrc ~* ('\m' || p2.proname || '\M')) q
     WHERE q.oid <> ALL (v_fn);
    EXIT WHEN v_fn_noi IS NULL;
    v_fn := v_fn || v_fn_noi;
  END LOOP;
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text) FILTER (WHERE p.provolatile = 'v')
    INTO v_vol FROM pg_proc p WHERE p.oid = ANY (v_fn);
  IF v_vol IS NOT NULL THEN
    RAISE EXCEPTION '20270321a revenire: functii VOLATILE in lantul view-urilor (%); nimic schimbat', v_vol;
  END IF;
END $pre$;

-- ─── 1. v_logistica_alerte_globale: EXACT textul din 20270302c (secțiunea 8) ──────────────────────────────────────────────
DO $view$
DECLARE v_acl text; v_acl2 text; v_col text; v_col2 text; v_dep text; v_dep2 text;
BEGIN
  SELECT coalesce(c.relacl::text, '-') INTO v_acl FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col
    FROM pg_attribute a WHERE a.attrelid = 'public.v_logistica_alerte_globale'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-') INTO v_dep
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_logistica_alerte_globale'::regclass
     AND r.ev_class <> 'public.v_logistica_alerte_globale'::regclass;
  CREATE OR REPLACE VIEW public.v_logistica_alerte_globale WITH (security_invoker = on) AS
   WITH ultima_fisa_per_activ AS (
           SELECT DISTINCT ON (f.activ_id) f.activ_id,
              f.urmatoarea_km AS urm_km,
              f.urmatoarea_ore AS urm_ore,
              f.urmatoarea_data AS urm_data,
              f.data_fisei AS ultima_fisa_data
             FROM public.logistica_service_fise f
            WHERE ((f.urmatoarea_km IS NOT NULL) OR (f.urmatoarea_data IS NOT NULL) OR (f.urmatoarea_ore IS NOT NULL))
            ORDER BY f.activ_id, f.data_fisei DESC, f.id DESC
          ), pe_trepte AS (
           -- utilajele urmărite pe trepte (plan activ cu bază cunoscută): ies din alertele vechi pe fișe, au rândul lor în trepte_service
           SELECT x.activ_id
             FROM public.logistica_ment_asignari x
            WHERE x.activa AND x.baza_treapta_ore IS NOT NULL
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
              AND NOT (EXISTS (SELECT 1 FROM pe_trepte pt WHERE pt.activ_id = a.id))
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
              AND NOT (EXISTS (SELECT 1 FROM pe_trepte pt WHERE pt.activ_id = a.id))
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
              AND NOT (EXISTS (SELECT 1 FROM pe_trepte pt WHERE pt.activ_id = a.id))
          ), trepte_service AS (
           -- un rând pe UTILAJ (nu pe operație): treapta următoare + lista restanțelor; „critic” = depășit sau restanțe, „urgent” = cel mult 50 h
           SELECT 'revizie_ore'::text AS tip,
              a.id AS asset_id,
              a.nr_inmatriculare,
              a.marca,
              a.model,
              -- orele rămase până la scadența CEA MAI APROPIATĂ (treapta sau rodajul; r1 P2): aceeași valoare care decide nivelul
              (LEAST(t.ore_ramase, t.rodaj_ramase_ore))::numeric AS km_ramase,
                  CASE
                      WHEN (t.nivel = 'depasit'::text) THEN 'critic'::text
                      ELSE 'urgent'::text
                  END AS nivel,
              (((((((('Service '::text || COALESCE((t.eticheta_ore)::text, '?'::text)) || ' h: '::text) || COALESCE(a.marca, ''::text)) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text))
                || CASE
                      WHEN (t.ore_ramase IS NULL) THEN ' (ore necunoscute)'::text
                      WHEN (t.ore_ramase < 0) THEN ((((' (depășit cu '::text || abs(t.ore_ramase)) || ' h, treapta '::text) || t.urmatoarea_treapta_ore) || ' h)'::text)
                      ELSE ((((' ('::text || t.ore_ramase) || ' h până la '::text) || t.urmatoarea_treapta_ore) || ' h)'::text)
                   END)
                || CASE
                      WHEN (t.nr_restante > 0) THEN ('; restanțe: '::text || (SELECT string_agg((r.value ->> 'denumire'::text), ', '::text ORDER BY r.ordinality) FROM jsonb_array_elements(t.restante) WITH ORDINALITY r(value, ordinality)))
                      ELSE ''::text
                   END)
                || CASE
                      WHEN (t.rodaj_ramase_ore < 0) THEN (('; rodaj depășit cu '::text || abs(t.rodaj_ramase_ore)) || ' h'::text)
                      WHEN (t.rodaj_ramase_ore IS NOT NULL) THEN (('; rodaj în '::text || t.rodaj_ramase_ore) || ' h'::text)
                      ELSE ''::text
                   END) AS mesaj
             FROM (public.logistica_active a
               JOIN public.v_ment_trepte_stare t ON ((t.activ_id = a.id)))
            WHERE ((t.nivel = ANY (ARRAY['depasit'::text, 'aproape'::text])) AND (a.vandut = false) AND (a.deep_sleep = false) AND (COALESCE(a.service_la_cerere, false) = false))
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
            WHERE (logistica_telemetrie_zilnica.sursa = 'evogps'::text)
           HAVING ((CURRENT_DATE - max(logistica_telemetrie_zilnica.data)) > 7)
          )
   SELECT revizii_km.tip, revizii_km.asset_id, revizii_km.nr_inmatriculare, revizii_km.marca, revizii_km.model, revizii_km.km_ramase, revizii_km.nivel, revizii_km.mesaj
     FROM revizii_km
  UNION ALL
   SELECT revizii_ore.tip, revizii_ore.asset_id, revizii_ore.nr_inmatriculare, revizii_ore.marca, revizii_ore.model, revizii_ore.km_ramase, revizii_ore.nivel, revizii_ore.mesaj
     FROM revizii_ore
  UNION ALL
   SELECT revizii_data.tip, revizii_data.asset_id, revizii_data.nr_inmatriculare, revizii_data.marca, revizii_data.model, revizii_data.km_ramase, revizii_data.nivel, revizii_data.mesaj
     FROM revizii_data
  UNION ALL
   SELECT trepte_service.tip, trepte_service.asset_id, trepte_service.nr_inmatriculare, trepte_service.marca, trepte_service.model, trepte_service.km_ramase, trepte_service.nivel, trepte_service.mesaj
     FROM trepte_service
  UNION ALL
   SELECT telemetrie_veche.tip, telemetrie_veche.asset_id, telemetrie_veche.nr_inmatriculare, telemetrie_veche.marca, telemetrie_veche.model, telemetrie_veche.km_ramase, telemetrie_veche.nivel, telemetrie_veche.mesaj
     FROM telemetrie_veche;
  SELECT coalesce(c.relacl::text, '-') INTO v_acl2 FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col2
    FROM pg_attribute a WHERE a.attrelid = 'public.v_logistica_alerte_globale'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-') INTO v_dep2
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_logistica_alerte_globale'::regclass
     AND r.ev_class <> 'public.v_logistica_alerte_globale'::regclass;
  IF v_acl2 IS DISTINCT FROM v_acl OR v_col2 IS DISTINCT FROM v_col OR v_dep2 IS DISTINCT FROM v_dep THEN
    RAISE EXCEPTION '20270321a revenire: v_logistica_alerte_globale — drepturile / coloanele / dependentele s-au schimbat (% / % / %)', v_acl2, v_col2, v_dep2;
  END IF;
END $view$;

-- ─── 2. v_declaratie_tehnica_status: EXACT textul din 20270229d ───────────────────────────────────────────────────────────
DO $decl$
DECLARE v_acl text; v_acl2 text; v_col text; v_col2 text;
BEGIN
  SELECT coalesce(c.relacl::text, '-') INTO v_acl FROM pg_class c WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col
    FROM pg_attribute a WHERE a.attrelid = 'public.v_declaratie_tehnica_status'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  CREATE OR REPLACE VIEW public.v_declaratie_tehnica_status WITH (security_invoker = on) AS
   WITH cat AS (
           SELECT a.id AS activ_id,
              COALESCE(a.fara_service_gazpet, false) AS fara_service,
              COALESCE(a.necesita_iscir, false) AS necesita_iscir,
              c.tip AS cat_tip,
                  CASE
                      WHEN c.tip = ANY (ARRAY['Autoturism'::text, 'Autoutilitară'::text, 'Camion'::text, 'Cap tractor'::text]) THEN 'auto'::text
                      WHEN c.tip = ANY (ARRAY['Remorcă'::text, 'Semiremorcă'::text, 'Trailer'::text, 'Rulotă'::text]) THEN 'tractat'::text
                      WHEN c.tip = 'Container'::text THEN 'container'::text
                      ELSE 'utilaj'::text
                  END AS clasa
             FROM public.logistica_active a
               LEFT JOIN public.logistica_categorii c ON c.id = a.categorie_id
            WHERE COALESCE(a.vandut, false) = false
          ), docvalid AS (
           SELECT d.entitate_id AS activ_id,
              t.nume AS tip_nume,
              max(d.data_expirare) AS exp
             FROM public.logistica_documente d
               JOIN public.logistica_tipuri_documente t ON t.id = d.tip_id
            WHERE d.entitate_tip::text = 'activ'::text AND (t.nume = ANY (ARRAY['ITP'::text, 'RCA'::text, 'Rovinietă'::text, 'ISCIR'::text])) AND d.data_expirare >= CURRENT_DATE
            GROUP BY d.entitate_id, t.nume
          ), service_dep AS (
           SELECT DISTINCT v_logistica_alerte_globale.asset_id AS activ_id
             FROM public.v_logistica_alerte_globale
            WHERE (v_logistica_alerte_globale.tip = ANY (ARRAY['revizie_data'::text, 'revizie_km'::text, 'revizie_ore'::text])) AND v_logistica_alerte_globale.nivel = 'critic'::text
          )
   SELECT cat.activ_id,
      cat.clasa,
      cat.cat_tip,
      cat.necesita_iscir,
      cat.fara_service,
      cat.fara_service OR sd.activ_id IS NULL AS service_ok,
      di.exp IS NOT NULL AS itp_ok,
      di.exp AS itp_exp,
      dr.exp IS NOT NULL AS rca_ok,
      dr.exp AS rca_exp,
      dv.exp IS NOT NULL AS rovinieta_ok,
      dv.exp AS rovinieta_exp,
      ds.exp IS NOT NULL AS iscir_ok,
      ds.exp AS iscir_exp,
          CASE cat.clasa
              WHEN 'auto'::text THEN (cat.fara_service OR sd.activ_id IS NULL) AND di.exp IS NOT NULL AND dr.exp IS NOT NULL AND (dv.exp IS NOT NULL OR (cat.cat_tip = ANY (ARRAY['Camion'::text, 'Cap tractor'::text])))
              WHEN 'tractat'::text THEN di.exp IS NOT NULL AND dr.exp IS NOT NULL
              WHEN 'utilaj'::text THEN (cat.fara_service OR sd.activ_id IS NULL) AND (NOT cat.necesita_iscir OR ds.exp IS NOT NULL)
              ELSE false
          END AS poate_emite_declaratie
     FROM cat
       LEFT JOIN service_dep sd ON sd.activ_id = cat.activ_id
       LEFT JOIN docvalid di ON di.activ_id = cat.activ_id AND di.tip_nume = 'ITP'::text
       LEFT JOIN docvalid dr ON dr.activ_id = cat.activ_id AND dr.tip_nume = 'RCA'::text
       LEFT JOIN docvalid dv ON dv.activ_id = cat.activ_id AND dv.tip_nume = 'Rovinietă'::text
       LEFT JOIN docvalid ds ON ds.activ_id = cat.activ_id AND ds.tip_nume = 'ISCIR'::text;
  SELECT coalesce(c.relacl::text, '-') INTO v_acl2 FROM pg_class c WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col2
    FROM pg_attribute a WHERE a.attrelid = 'public.v_declaratie_tehnica_status'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  IF v_acl2 IS DISTINCT FROM v_acl OR v_col2 IS DISTINCT FROM v_col THEN
    RAISE EXCEPTION '20270321a revenire: v_declaratie_tehnica_status — drepturile / coloanele s-au schimbat (% / %)', v_acl2, v_col2;
  END IF;
END $decl$;

-- ─── 3. Postcondiții: definițiile = cele de dinainte (md5), forma; rândurile care dispar sunt doar cele aduse de migrare ─────
DO $post$
DECLARE v_m1 text; v_m2 text; v_noi integer; v_straine integer;
BEGIN
  v_m1 := md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true));
  v_m2 := md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true));
  IF v_m1 IS DISTINCT FROM 'db2838940bd1921b49d3eee75cd9a1f4' THEN
    RAISE EXCEPTION '20270321a revenire: definitia rezultata a v_logistica_alerte_globale difera de 20270302c (md5 %)', v_m1;
  END IF;
  IF v_m2 IS DISTINCT FROM '8f6ccc095813657bf4345b5474b94ed4' THEN
    RAISE EXCEPTION '20270321a revenire: definitia rezultata a v_declaratie_tehnica_status difera de 20270229d (md5 %)', v_m2;
  END IF;
  IF (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass
                      AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true'))
     OR (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass
                      AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true'))
     OR (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass) IS DISTINCT FROM 'postgres'
     OR (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass) IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION '20270321a revenire: security_invoker / proprietarul view-urilor';
  END IF;
  IF (SELECT string_agg(x.grantee::regrole::text || '=' || x.privilege_type || CASE WHEN x.is_grantable THEN '*' ELSE '' END, ',' ORDER BY x.grantee::regrole::text, x.privilege_type)
        FROM pg_class c, aclexplode(c.relacl) x WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass)
     IS DISTINCT FROM 'anon=DELETE,anon=INSERT,anon=REFERENCES,anon=SELECT,anon=TRIGGER,anon=UPDATE,authenticated=DELETE,authenticated=INSERT,authenticated=REFERENCES,authenticated=SELECT,authenticated=TRIGGER,authenticated=UPDATE,postgres=DELETE,postgres=INSERT,postgres=MAINTAIN,postgres=REFERENCES,postgres=SELECT,postgres=TRIGGER,postgres=TRUNCATE,postgres=UPDATE,service_role=DELETE,service_role=INSERT,service_role=MAINTAIN,service_role=REFERENCES,service_role=SELECT,service_role=TRIGGER,service_role=TRUNCATE,service_role=UPDATE' THEN
    RAISE EXCEPTION '20270321a revenire: drepturile v_declaratie_tehnica_status s-au schimbat';
  END IF;
  -- într-O SINGURĂ instrucțiune (o singură fotografie a datelor, ca în migrare — r1 P2): alerte_migrare = textul pus de 20270321a, comparat cu
  -- view-ul repus (20270302c): niciun rând în plus după revenire; ce dispare = DOAR depășirile extreme „de verificat” și scadențele necunoscute
  SELECT x.* INTO v_noi, v_straine FROM (
    WITH alerte_migrare AS (
       WITH ultima_fisa_per_activ AS (
               SELECT DISTINCT ON (f.activ_id) f.activ_id,
                  f.urmatoarea_km AS urm_km,
                  f.urmatoarea_ore AS urm_ore,
                  f.urmatoarea_data AS urm_data,
                  f.data_fisei AS ultima_fisa_data
                 FROM public.logistica_service_fise f
                WHERE ((f.urmatoarea_km IS NOT NULL) OR (f.urmatoarea_data IS NOT NULL) OR (f.urmatoarea_ore IS NOT NULL))
                ORDER BY f.activ_id, f.data_fisei DESC, f.id DESC
              ), pe_trepte AS (
               SELECT x.activ_id
                 FROM public.logistica_ment_asignari x
                WHERE x.activa AND x.baza_treapta_ore IS NOT NULL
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
                      CASE
                          WHEN (((uf.urm_km)::numeric - km.km_live) <= (- (50000)::numeric)) THEN (((((((('de verificat: revizie depășită sau kilometraj greșit — '::text || COALESCE(a.marca, ''::text)) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' ('::text) || abs(((uf.urm_km)::numeric - km.km_live))) || ' km peste '::text) || uf.urm_km) || ')'::text)
                          ELSE (((((((('Revizie km: '::text || a.marca) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' ('::text) || ((uf.urm_km)::numeric - km.km_live)) || ' km până la '::text) || uf.urm_km) || ')'::text)
                      END AS mesaj
                 FROM ((public.logistica_active a
                   JOIN ultima_fisa_per_activ uf ON ((uf.activ_id = a.id)))
                   JOIN public.v_active_km_ore km ON ((km.activ_id = a.id)))
                WHERE ((uf.urm_km IS NOT NULL) AND (km.km_live IS NOT NULL) AND (a.vandut = false) AND (a.deep_sleep = false) AND (COALESCE(a.service_la_cerere, false) = false) AND (((uf.urm_km)::numeric - km.km_live) < (1500)::numeric))
                  AND NOT (EXISTS (SELECT 1 FROM pe_trepte pt WHERE pt.activ_id = a.id))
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
                      CASE
                          WHEN (((uf.urm_ore)::numeric - (km.ore_live)::numeric) <= (- (5000)::numeric)) THEN (((((((('de verificat: revizie depășită sau contor de ore greșit — '::text || COALESCE(a.marca, ''::text)) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' ('::text) || abs(((uf.urm_ore)::numeric - (km.ore_live)::numeric))) || ' ore peste '::text) || uf.urm_ore) || ')'::text)
                          ELSE (((((((('Revizie ore: '::text || a.marca) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' ('::text) || ((uf.urm_ore)::numeric - (km.ore_live)::numeric)) || ' ore până la '::text) || uf.urm_ore) || ')'::text)
                      END AS mesaj
                 FROM ((public.logistica_active a
                   JOIN ultima_fisa_per_activ uf ON ((uf.activ_id = a.id)))
                   JOIN public.v_active_km_ore km ON ((km.activ_id = a.id)))
                WHERE ((uf.urm_ore IS NOT NULL) AND (km.ore_live IS NOT NULL) AND (a.vandut = false) AND (a.deep_sleep = false) AND (COALESCE(a.service_la_cerere, false) = false) AND (((uf.urm_ore)::numeric - (km.ore_live)::numeric) < (200)::numeric))
                  AND NOT (EXISTS (SELECT 1 FROM pe_trepte pt WHERE pt.activ_id = a.id))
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
                          WHEN ((uf.urm_data - CURRENT_DATE) <= '-365'::integer) THEN (((((((('de verificat: revizie depășită sau dată greșită — '::text || COALESCE(a.marca, ''::text)) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' din '::text) || to_char((uf.urm_data)::timestamp with time zone, 'DD.MM.YYYY'::text)) || ' (acum '::text) || abs((uf.urm_data - CURRENT_DATE))) || ' zile)'::text)
                          WHEN ((uf.urm_data - CURRENT_DATE) < 0) THEN (((((((('Revizie DEPĂȘITĂ: '::text || a.marca) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' din '::text) || to_char((uf.urm_data)::timestamp with time zone, 'DD.MM.YYYY'::text)) || ' (acum '::text) || abs((uf.urm_data - CURRENT_DATE))) || ' zile)'::text)
                          ELSE (((((((('Revizie programată: '::text || a.marca) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' pe '::text) || to_char((uf.urm_data)::timestamp with time zone, 'DD.MM.YYYY'::text)) || ' ('::text) || (uf.urm_data - CURRENT_DATE)) || ' zile)'::text)
                      END AS mesaj
                 FROM (public.logistica_active a
                   JOIN ultima_fisa_per_activ uf ON ((uf.activ_id = a.id)))
                WHERE ((uf.urm_data IS NOT NULL) AND (a.vandut = false) AND (a.deep_sleep = false) AND (COALESCE(a.service_la_cerere, false) = false) AND ((uf.urm_data - CURRENT_DATE) < 30))
                  AND NOT (EXISTS (SELECT 1 FROM pe_trepte pt WHERE pt.activ_id = a.id))
              ), trepte_service AS (
               SELECT 'revizie_ore'::text AS tip,
                  a.id AS asset_id,
                  a.nr_inmatriculare,
                  a.marca,
                  a.model,
                  (LEAST(t.ore_ramase, t.rodaj_ramase_ore))::numeric AS km_ramase,
                      CASE
                          WHEN (t.nivel = 'depasit'::text) THEN 'critic'::text
                          ELSE 'urgent'::text
                      END AS nivel,
                  (((((((('Service '::text || COALESCE((t.eticheta_ore)::text, '?'::text)) || ' h: '::text) || COALESCE(a.marca, ''::text)) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text))
                    || CASE
                          WHEN (t.nivel = 'fara_ore'::text) THEN ' (ore necunoscute, de verificat)'::text
                          WHEN (t.ore_ramase IS NULL) THEN ' (ore necunoscute)'::text
                          WHEN (t.ore_ramase < 0) THEN ((((' (depășit cu '::text || abs(t.ore_ramase)) || ' h, treapta '::text) || t.urmatoarea_treapta_ore) || ' h)'::text)
                          ELSE ((((' ('::text || t.ore_ramase) || ' h până la '::text) || t.urmatoarea_treapta_ore) || ' h)'::text)
                       END)
                    || CASE
                          WHEN (t.nr_restante > 0) THEN ('; restanțe: '::text || (SELECT string_agg((r.value ->> 'denumire'::text), ', '::text ORDER BY r.ordinality) FROM jsonb_array_elements(t.restante) WITH ORDINALITY r(value, ordinality)))
                          ELSE ''::text
                       END)
                    || CASE
                          WHEN (t.rodaj_ramase_ore < 0) THEN (('; rodaj depășit cu '::text || abs(t.rodaj_ramase_ore)) || ' h'::text)
                          WHEN (t.rodaj_ramase_ore IS NOT NULL) THEN (('; rodaj în '::text || t.rodaj_ramase_ore) || ' h'::text)
                          ELSE ''::text
                       END) AS mesaj
                 FROM (public.logistica_active a
                   JOIN public.v_ment_trepte_stare t ON ((t.activ_id = a.id)))
                WHERE ((t.nivel = ANY (ARRAY['depasit'::text, 'aproape'::text, 'fara_ore'::text])) AND (a.vandut = false) AND (a.deep_sleep = false) AND (COALESCE(a.service_la_cerere, false) = false))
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
                WHERE (logistica_telemetrie_zilnica.sursa = 'evogps'::text)
               HAVING ((CURRENT_DATE - max(logistica_telemetrie_zilnica.data)) > 7)
              )
       SELECT revizii_km.tip, revizii_km.asset_id, revizii_km.nr_inmatriculare, revizii_km.marca, revizii_km.model, revizii_km.km_ramase, revizii_km.nivel, revizii_km.mesaj
         FROM revizii_km
      UNION ALL
       SELECT revizii_ore.tip, revizii_ore.asset_id, revizii_ore.nr_inmatriculare, revizii_ore.marca, revizii_ore.model, revizii_ore.km_ramase, revizii_ore.nivel, revizii_ore.mesaj
         FROM revizii_ore
      UNION ALL
       SELECT revizii_data.tip, revizii_data.asset_id, revizii_data.nr_inmatriculare, revizii_data.marca, revizii_data.model, revizii_data.km_ramase, revizii_data.nivel, revizii_data.mesaj
         FROM revizii_data
      UNION ALL
       SELECT trepte_service.tip, trepte_service.asset_id, trepte_service.nr_inmatriculare, trepte_service.marca, trepte_service.model, trepte_service.km_ramase, trepte_service.nivel, trepte_service.mesaj
         FROM trepte_service
      UNION ALL
       SELECT telemetrie_veche.tip, telemetrie_veche.asset_id, telemetrie_veche.nr_inmatriculare, telemetrie_veche.marca, telemetrie_veche.model, telemetrie_veche.km_ramase, telemetrie_veche.nivel, telemetrie_veche.mesaj
         FROM telemetrie_veche
    ), alerte_acum AS (
      SELECT g.tip, g.asset_id, g.nr_inmatriculare, g.marca, g.model, g.km_ramase, g.nivel, g.mesaj FROM public.v_logistica_alerte_globale g
    ), noi AS (
      SELECT a.tip, a.asset_id, a.nr_inmatriculare, a.marca, a.model, a.km_ramase, a.nivel, a.mesaj FROM alerte_acum a
      EXCEPT ALL
      SELECT m.tip, m.asset_id, m.nr_inmatriculare, m.marca, m.model, m.km_ramase, m.nivel, m.mesaj FROM alerte_migrare m
    ), disparute AS (
      SELECT m.tip, m.asset_id, m.nr_inmatriculare, m.marca, m.model, m.km_ramase, m.nivel, m.mesaj FROM alerte_migrare m
      EXCEPT ALL
      SELECT a.tip, a.asset_id, a.nr_inmatriculare, a.marca, a.model, a.km_ramase, a.nivel, a.mesaj FROM alerte_acum a
    )
    SELECT (SELECT count(*) FROM noi)::integer AS noi,
           -- un rând dispărut e „al migrării” doar dacă predicatul e ADEVĂRAT; NULL (mesaj NULL) = străin (IS NOT TRUE, nu NOT; r2 P2)
           (SELECT count(*) FROM disparute d
             WHERE (d.mesaj LIKE 'de verificat: revizie dep%' AND d.nivel = 'critic') IS NOT TRUE
               AND (d.tip = 'revizie_ore' AND d.nivel = 'urgent' AND d.km_ramase IS NULL AND d.mesaj LIKE 'Service %(ore necunoscute, de verificat)%') IS NOT TRUE)::integer AS straine
  ) x;
  IF v_noi <> 0 OR v_straine <> 0 THEN
    RAISE EXCEPTION '20270321a revenire: alertele difera altfel decat prin randurile aduse de migrare (noi=%, disparute straine=%)', v_noi, v_straine;
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270321a_logistica_alerte_depasiri_extreme_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270321a revenire: garda finala invalida';
  END IF;
END $post$;
