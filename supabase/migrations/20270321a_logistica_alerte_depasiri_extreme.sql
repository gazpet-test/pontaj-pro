-- Version 20270321100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270321a — Logistică / alertele de service (auditul de noapte 26.12.2026, constatarea D11, confirmată pe producție):
--   (1) depășirile EXTREME ale reviziei (cel puțin 50.000 km / 5.000 ore / 365 zile peste scadență) nu mai dispar din
--       v_logistica_alerte_globale: rămân „critic”, cu mesajul „de verificat: revizie depășită sau kilometraj / contor / dată greșită”.
--       Până azi, cele trei CTE-uri vechi aveau o limită de jos (> -50.000 km / > -5.000 ore / > -365 zile) care ASCUNDEA tocmai cazurile
--       cele mai grave, iar v_declaratie_tehnica_status le dădea service_ok = true (absența alertei = „la zi”).
--   (2) utilajul cu plan pe trepte și bază cunoscută, dar FĂRĂ ore cunoscute (v_ment_trepte_stare.nivel = 'fara_ore'), primește un rând
--       „urgent” cu scadență necunoscută (km_ramase NULL, mesaj „ore necunoscute, de verificat”), iar în declarația tehnică
--       service_ok = NULL („nu se știe”, nu „la zi”) și poate_emite_declaratie = false.
--   Nimic altceva nu se schimbă: aceleași 8 / 15 coloane (nume + tip), security_invoker, proprietar, drepturi, dependenți; filtrul
--   „are plan pe trepte cu bază” rămâne în TOATE cele 3 CTE-uri vechi (regula celor 3 CTE); pragurile 500 / 1000 / 1500 km,
--   50 / 100 / 200 ore, 7 / 14 / 30 zile și telemetria veche rămân exact ca în 20270302c.
-- Dovada „singurele diferențe = cele căutate” (postcondiții pe DATE, toate activele, ca postgres peste RLS): definițiile VECHI (textul 20270302c
--   al alertelor și textul 20270229d al declarației, citind alertele vechi) sunt inlinate ca CTE-uri și comparate cu view-urile noi într-O SINGURĂ
--   instrucțiune SQL = o singură fotografie a datelor (în READ COMMITTED fiecare instrucțiune are propriul snapshot, iar lock-urile pe view-uri
--   nu opresc scrierile în tabelele sursă: două instrucțiuni ar putea vedea date diferite și ar da refuzuri false — r1 P2). Funcțiile chemate de
--   lanțul view-urilor trebuie să fie STABLE / IMMUTABLE (verificat în preflight, închis și peste apelurile dintre funcții — r2 P2), altfel
--   fotografia nu ar fi una singură. Se cere: niciun rând vechi nu dispare / nu se schimbă, rândurile noi sunt DOAR de cele două feluri de mai
--   sus, iar în declarație se schimbă doar service_ok / poate_emite_declaratie, doar pentru activele acelor rânduri noi (altfel EXCEPTION).
--   Rândul „depășit” cu ore necunoscute (restanțe + ore NULL) exista deja înainte: mesajul lui rămâne neschimbat („de verificat” se adaugă
--   DOAR la nivelul fara_ore — r1 P1). Mesajele NOI folosesc COALESCE(marca, ''): un activ cu marca necunoscută (NULL) ar fi avut altfel
--   mesaj NULL, iar rândul lui nou n-ar fi fost recunoscut de postcondiții (refuz fals — r2 P1); mesajele vechi rămân textual identice.
-- Preflight: proprietarul postgres al celor două view-uri, verificat ÎNAINTE de ALTER VIEW … OWNER (care ia lock-ul; r1 P2) și din nou sub lock;
--   definițiile de azi (md5 pe pg_get_viewdef: alerte db2838940bd1921b49d3eee75cd9a1f4 = 20270302c aplicată; declarație
--   8f6ccc095813657bf4345b5474b94ed4 = 20270229d), security_invoker, drepturi; lock ACCESS EXCLUSIVE doar pe cele două view-uri
--   (ALTER VIEW … OWNER TO postgres = fără efect, ia lock-ul), în ordinea alerte → declarație (L06: la fel în revenire).
-- Revenire: supabase/revenire/20270321a_logistica_alerte_depasiri_extreme_ROLLBACK.sql (pune înapoi EXACT textele 20270302c / 20270229d).
-- Ecranele: Logistica.jsx (alertele: nivelurile rămân critic / urgent / aproape; revizie_ore cu km_ramase NULL e deja tratat),
--   src/lib/declaratieTehnicaCerinte.js (service_ok NULL = „ore necunoscute (de verificat)”).
-- Tranzacția o deschide runner-ul; fișierul nu are BEGIN / COMMIT.
-- IZO_PORTI: neatins — doar view-urile de Logistică (alerte, declarație tehnică); nimic din perimetrul Izometrie / magazie_bucati
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270321a_logistica_alerte_depasiri_extreme:' || txid_current() THEN
    RAISE EXCEPTION '20270321a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270321a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270321a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regclass('public.v_logistica_alerte_globale') IS NULL OR to_regclass('public.v_declaratie_tehnica_status') IS NULL
     OR to_regclass('public.v_ment_trepte_stare') IS NULL OR to_regclass('public.v_active_km_ore') IS NULL THEN
    RAISE EXCEPTION '20270321a: view-urile de Logistica lipsesc (20270302c trebuie aplicata inainte)';
  END IF;
  -- proprietarul se verifică ÎNAINTE de ALTER VIEW … OWNER TO postgres (altfel ALTER-ul l-ar schimba în tăcere; r1 P2)
  IF (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass) IS DISTINCT FROM 'postgres'
     OR (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass) IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION '20270321a: proprietarul view-urilor nu e postgres — nimic schimbat';
  END IF;
END $garda$;
SET LOCAL search_path = public, pg_temp;

-- coordonare DDL (L15 / L06): lock exclusiv DOAR pe cele două view-uri, în ordinea alerte → declarație, ÎNAINTEA verificării definițiilor
ALTER VIEW public.v_logistica_alerte_globale OWNER TO postgres;
ALTER VIEW public.v_declaratie_tehnica_status OWNER TO postgres;

-- ─── 1. Preflight: proprietarul sub lock, definițiile revizuite, security_invoker, drepturile, coloanele, funcțiile din lanț ──────────
DO $pre$
DECLARE v_m1 text; v_m2 text; v_col text; v_vol text; v_lant text; v_fn oid[]; v_fn_noi oid[];
BEGIN
  -- sub lock: proprietarul e tot postgres (ALTER-ul de mai sus a fost fără efect)
  IF (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass) IS DISTINCT FROM 'postgres'
     OR (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass) IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION '20270321a: proprietarul view-urilor nu e postgres (sub lock) — nimic schimbat';
  END IF;
  v_m1 := md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true));
  v_m2 := md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true));
  IF v_m1 IS DISTINCT FROM 'db2838940bd1921b49d3eee75cd9a1f4' THEN
    RAISE EXCEPTION '20270321a: definitia v_logistica_alerte_globale nu e cea revizuita (20270302c): md5 % — nimic schimbat', v_m1;
  END IF;
  IF v_m2 IS DISTINCT FROM '8f6ccc095813657bf4345b5474b94ed4' THEN
    RAISE EXCEPTION '20270321a: definitia v_declaratie_tehnica_status nu e cea revizuita (20270229d): md5 % — nimic schimbat', v_m2;
  END IF;
  IF (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass
                      AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true'))
     OR (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass
                      AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true')) THEN
    RAISE EXCEPTION '20270321a: view-urile trebuie sa aiba exact optiunea security_invoker = on — nimic schimbat';
  END IF;
  IF (SELECT string_agg(x.grantee::regrole::text || '=' || x.privilege_type || CASE WHEN x.is_grantable THEN '*' ELSE '' END, ',' ORDER BY x.grantee::regrole::text, x.privilege_type)
        FROM pg_class c, aclexplode(c.relacl) x WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass)
     IS DISTINCT FROM 'anon=DELETE,anon=INSERT,anon=REFERENCES,anon=SELECT,anon=TRIGGER,anon=UPDATE,authenticated=DELETE,authenticated=INSERT,authenticated=REFERENCES,authenticated=SELECT,authenticated=TRIGGER,authenticated=UPDATE,postgres=DELETE,postgres=INSERT,postgres=MAINTAIN,postgres=REFERENCES,postgres=SELECT,postgres=TRIGGER,postgres=TRUNCATE,postgres=UPDATE,service_role=DELETE,service_role=INSERT,service_role=MAINTAIN,service_role=REFERENCES,service_role=SELECT,service_role=TRIGGER,service_role=TRUNCATE,service_role=UPDATE' THEN
    RAISE EXCEPTION '20270321a: drepturile v_declaratie_tehnica_status difera de cele revizuite — nimic schimbat';
  END IF;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col
    FROM pg_attribute a WHERE a.attrelid = 'public.v_logistica_alerte_globale'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  IF v_col IS DISTINCT FROM 'tip:text,asset_id:integer,nr_inmatriculare:text,marca:text,model:text,km_ramase:numeric,nivel:text,mesaj:text' THEN
    RAISE EXCEPTION '20270321a: coloanele v_logistica_alerte_globale (%) — nimic schimbat', v_col;
  END IF;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col
    FROM pg_attribute a WHERE a.attrelid = 'public.v_declaratie_tehnica_status'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  IF v_col IS DISTINCT FROM 'activ_id:integer,clasa:text,cat_tip:text,necesita_iscir:boolean,fara_service:boolean,service_ok:boolean,itp_ok:boolean,itp_exp:date,rca_ok:boolean,rca_exp:date,rovinieta_ok:boolean,rovinieta_exp:date,iscir_ok:boolean,iscir_exp:date,poate_emite_declaratie:boolean' THEN
    RAISE EXCEPTION '20270321a: coloanele v_declaratie_tehnica_status (%) — nimic schimbat', v_col;
  END IF;
  -- v_ment_trepte_stare are coloana nivel (valoarea 'fara_ore' pe care o folosește CTE-ul trepte_service)
  IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.v_ment_trepte_stare'::regclass AND a.attname = 'nivel' AND NOT a.attisdropped) THEN
    RAISE EXCEPTION '20270321a: v_ment_trepte_stare nu are coloana nivel — nimic schimbat';
  END IF;
  -- fotografia unică din postcondiții (o singură instrucțiune) cere ca funcțiile chemate de lanțul celor două view-uri să fie STABLE / IMMUTABLE:
  -- o funcție VOLATILE ar citi cu propriul snapshot, în afara fotografiei. (1) funcțiile numite de regulile de rescriere ale view-urilor
  -- (recursiv prin view-urile de dedesubt: pg_rewrite → pg_depend)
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
  -- (2) închiderea peste apelurile DINTRE funcții (r2 P2): o funcție STABLE poate chema una VOLATILE, iar corpurile plpgsql / sql scrise ca
  -- text n-au dependențe în pg_depend → fiecare funcție din lanț aduce dependențele ei de funcții din pg_depend (corpurile SQL standard,
  -- BEGIN ATOMIC) ȘI orice funcție din public al cărei nume apare ca un cuvânt întreg în corpul ei (prosrc; supra-aproximare: și un nume
  -- dintr-un comentariu intră în lanț), până nu mai apare nimic nou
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
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text) FILTER (WHERE p.provolatile = 'v'),
         string_agg(p.oid::regprocedure::text || ' ' || p.provolatile::text, ', ' ORDER BY p.oid::regprocedure::text)
    INTO v_vol, v_lant FROM pg_proc p WHERE p.oid = ANY (v_fn);
  IF v_vol IS NOT NULL THEN
    RAISE EXCEPTION '20270321a: functii VOLATILE in lantul view-urilor (%) — fotografia datelor nu ar fi una singura; nimic schimbat', v_vol;
  END IF;
  RAISE NOTICE '20270321a: functiile din lantul view-urilor (toate STABLE s / IMMUTABLE i): %', coalesce(v_lant, '-');
END $pre$;

-- ─── 2. v_logistica_alerte_globale ────────────────────────────────────────────────────────────────────────────────────────
-- Față de 20270302c (textul de acolo, păstrat ca formă): revizii_km / revizii_ore / revizii_data fără limita de jos, cu mesajul „de verificat”
-- de la pragul care ascundea rândul; trepte_service include 'fara_ore' (urgent, km_ramase NULL, mesajul cu „de verificat”). Restul identic.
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
                  CASE
                      -- D11: depășire extremă (cel puțin 50.000 km): până la 20270321a rândul era ascuns; acum cere verificare umană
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
                      -- D11: depășire extremă (cel puțin 5.000 ore)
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
                      -- D11: depășire extremă (cel puțin 365 de zile)
                      WHEN ((uf.urm_data - CURRENT_DATE) <= '-365'::integer) THEN (((((((('de verificat: revizie depășită sau dată greșită — '::text || COALESCE(a.marca, ''::text)) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' din '::text) || to_char((uf.urm_data)::timestamp with time zone, 'DD.MM.YYYY'::text)) || ' (acum '::text) || abs((uf.urm_data - CURRENT_DATE))) || ' zile)'::text)
                      WHEN ((uf.urm_data - CURRENT_DATE) < 0) THEN (((((((('Revizie DEPĂȘITĂ: '::text || a.marca) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' din '::text) || to_char((uf.urm_data)::timestamp with time zone, 'DD.MM.YYYY'::text)) || ' (acum '::text) || abs((uf.urm_data - CURRENT_DATE))) || ' zile)'::text)
                      ELSE (((((((('Revizie programată: '::text || a.marca) || ' '::text) || COALESCE(a.nr_inmatriculare, ''::text)) || ' pe '::text) || to_char((uf.urm_data)::timestamp with time zone, 'DD.MM.YYYY'::text)) || ' ('::text) || (uf.urm_data - CURRENT_DATE)) || ' zile)'::text)
                  END AS mesaj
             FROM (public.logistica_active a
               JOIN ultima_fisa_per_activ uf ON ((uf.activ_id = a.id)))
            WHERE ((uf.urm_data IS NOT NULL) AND (a.vandut = false) AND (a.deep_sleep = false) AND (COALESCE(a.service_la_cerere, false) = false) AND ((uf.urm_data - CURRENT_DATE) < 30))
              AND NOT (EXISTS (SELECT 1 FROM pe_trepte pt WHERE pt.activ_id = a.id))
          ), trepte_service AS (
           -- un rând pe UTILAJ (nu pe operație): treapta următoare + lista restanțelor; „critic” = depășit sau restanțe, „urgent” = cel mult 50 h
           -- sau ore necunoscute (D11: scadența nu se poate calcula → km_ramase NULL, de verificat — nu „la zi”). Un utilaj „depășit” (restanțe)
           -- cu ore necunoscute avea deja rând critic cu mesajul „(ore necunoscute)”: rămâne identic (r1 P1); „de verificat” doar la fara_ore.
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
     FROM telemetrie_veche;
  SELECT coalesce(c.relacl::text, '-') INTO v_acl2 FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col2
    FROM pg_attribute a WHERE a.attrelid = 'public.v_logistica_alerte_globale'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-') INTO v_dep2
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_logistica_alerte_globale'::regclass
     AND r.ev_class <> 'public.v_logistica_alerte_globale'::regclass;
  IF v_acl2 IS DISTINCT FROM v_acl OR v_col2 IS DISTINCT FROM v_col OR v_dep2 IS DISTINCT FROM v_dep THEN
    RAISE EXCEPTION '20270321a: v_logistica_alerte_globale — drepturile / coloanele / dependentele s-au schimbat (% / % / %)', v_acl2, v_col2, v_dep2;
  END IF;
END $view$;

-- ─── 3. v_declaratie_tehnica_status ───────────────────────────────────────────────────────────────────────────────────────
-- Față de 20270229d: CTE-ul nou service_nec (scadență necunoscută = rând revizie_* cu km_ramase NULL în alerte); service_ok devine
-- false (critic) / NULL (necunoscut) / true; poate_emite_declaratie cere lipsa AMBELOR. Restul identic (aceleași 15 coloane).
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
           SELECT DISTINCT g.asset_id AS activ_id
             FROM public.v_logistica_alerte_globale g
            WHERE (g.tip = ANY (ARRAY['revizie_data'::text, 'revizie_km'::text, 'revizie_ore'::text])) AND g.nivel = 'critic'::text
          ), service_nec AS (
           -- D11: scadența nu se poate calcula (utilaj pe trepte fără ore cunoscute): „nu se știe”, nu „la zi”
           SELECT DISTINCT g.asset_id AS activ_id
             FROM public.v_logistica_alerte_globale g
            WHERE (g.tip = ANY (ARRAY['revizie_data'::text, 'revizie_km'::text, 'revizie_ore'::text])) AND g.km_ramase IS NULL
          )
   SELECT cat.activ_id,
      cat.clasa,
      cat.cat_tip,
      cat.necesita_iscir,
      cat.fara_service,
          CASE
              WHEN cat.fara_service THEN true
              WHEN sd.activ_id IS NOT NULL THEN false
              WHEN sn.activ_id IS NOT NULL THEN NULL::boolean
              ELSE true
          END AS service_ok,
      di.exp IS NOT NULL AS itp_ok,
      di.exp AS itp_exp,
      dr.exp IS NOT NULL AS rca_ok,
      dr.exp AS rca_exp,
      dv.exp IS NOT NULL AS rovinieta_ok,
      dv.exp AS rovinieta_exp,
      ds.exp IS NOT NULL AS iscir_ok,
      ds.exp AS iscir_exp,
          CASE cat.clasa
              WHEN 'auto'::text THEN (cat.fara_service OR (sd.activ_id IS NULL AND sn.activ_id IS NULL)) AND di.exp IS NOT NULL AND dr.exp IS NOT NULL AND (dv.exp IS NOT NULL OR (cat.cat_tip = ANY (ARRAY['Camion'::text, 'Cap tractor'::text])))
              WHEN 'tractat'::text THEN di.exp IS NOT NULL AND dr.exp IS NOT NULL
              WHEN 'utilaj'::text THEN (cat.fara_service OR (sd.activ_id IS NULL AND sn.activ_id IS NULL)) AND (NOT cat.necesita_iscir OR ds.exp IS NOT NULL)
              ELSE false
          END AS poate_emite_declaratie
     FROM cat
       LEFT JOIN service_dep sd ON sd.activ_id = cat.activ_id
       LEFT JOIN service_nec sn ON sn.activ_id = cat.activ_id
       LEFT JOIN docvalid di ON di.activ_id = cat.activ_id AND di.tip_nume = 'ITP'::text
       LEFT JOIN docvalid dr ON dr.activ_id = cat.activ_id AND dr.tip_nume = 'RCA'::text
       LEFT JOIN docvalid dv ON dv.activ_id = cat.activ_id AND dv.tip_nume = 'Rovinietă'::text
       LEFT JOIN docvalid ds ON ds.activ_id = cat.activ_id AND ds.tip_nume = 'ISCIR'::text;
  SELECT coalesce(c.relacl::text, '-') INTO v_acl2 FROM pg_class c WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col2
    FROM pg_attribute a WHERE a.attrelid = 'public.v_declaratie_tehnica_status'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  IF v_acl2 IS DISTINCT FROM v_acl OR v_col2 IS DISTINCT FROM v_col THEN
    RAISE EXCEPTION '20270321a: v_declaratie_tehnica_status — drepturile / coloanele s-au schimbat (% / %)', v_acl2, v_col2;
  END IF;
END $decl$;

-- ─── 4. Postcondiții: forma view-urilor + „singurele diferențe = cele căutate”, pe TOATE activele, într-O instrucțiune ─────────
DO $post$
DECLARE
  v_a regclass := 'public.v_logistica_alerte_globale'::regclass;
  v_d regclass := 'public.v_declaratie_tehnica_status'::regclass;
  v_def text;
  v_inainte integer; v_dupa integer; v_disparute integer; v_extreme integer; v_necunoscute integer; v_straine integer; v_noi integer;
  v_decl_straine integer; v_decl_schimbate integer; v_decl_true_nou integer; v_decl_sok integer;
BEGIN
  v_def := pg_get_viewdef(v_a, true);
  IF (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = v_a) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = v_a AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true'))
     OR (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = v_a) IS DISTINCT FROM 'postgres'
     OR (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = v_d) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = v_d AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true'))
     OR (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = v_d) IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION '20270321a post: security_invoker / proprietarul view-urilor';
  END IF;
  -- regula celor 3 CTE (filtrul „are plan pe trepte cu bază” în revizii_km / _ore / _data), CTE-ul trepte_service, fără limitele de jos
  IF (length(v_def) - length(replace(v_def, 'FROM pe_trepte pt', ''))) / length('FROM pe_trepte pt') <> 3
     OR (length(v_def) - length(replace(v_def, 'WHERE pt.activ_id = a.id', ''))) / length('WHERE pt.activ_id = a.id') <> 3
     OR v_def NOT LIKE '%FROM trepte_service%' OR v_def NOT LIKE '%JOIN v_ment_trepte_stare t ON t.activ_id = a.id%'
     OR v_def LIKE '%> (- 50000::numeric)%' OR v_def LIKE '%> (- 5000::numeric)%' OR v_def LIKE '%> ''-365''::integer%'
     OR (length(v_def) - length(replace(v_def, 'de verificat', ''))) / length('de verificat') <> 4
     OR v_def NOT LIKE '%''fara_ore''::text%'
     OR md5(v_def) IN ('23e99915a1f99c1356e70260d041d10a', 'db2838940bd1921b49d3eee75cd9a1f4') THEN
    RAISE EXCEPTION '20270321a post: v_logistica_alerte_globale (filtrul in cele 3 CTE / trepte_service / limitele de jos / mesajele de verificat)';
  END IF;
  IF pg_get_viewdef(v_d, true) NOT LIKE '%service_nec%' OR md5(pg_get_viewdef(v_d, true)) = '8f6ccc095813657bf4345b5474b94ed4' THEN
    RAISE EXCEPTION '20270321a post: v_declaratie_tehnica_status fara service_nec';
  END IF;
  -- (a)+(b)+(c) într-O SINGURĂ instrucțiune = o singură fotografie a datelor (vezi antetul; r1 P2): alerte_vechi = textul 20270302c
  -- (secțiunea 8, cel din revenire), decl_veche = textul 20270229d citind alerte_vechi; comparate cu view-urile NOI prin EXCEPT ALL în ambele sensuri
  SELECT x.* INTO v_inainte, v_dupa, v_disparute, v_extreme, v_necunoscute, v_straine, v_noi, v_decl_straine, v_decl_schimbate, v_decl_true_nou, v_decl_sok
  FROM (
    WITH alerte_vechi AS (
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
         FROM telemetrie_veche
    ), decl_veche AS (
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
                 FROM alerte_vechi v_logistica_alerte_globale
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
           LEFT JOIN docvalid ds ON ds.activ_id = cat.activ_id AND ds.tip_nume = 'ISCIR'::text
    ), alerte_noi_def AS (
      SELECT g.tip, g.asset_id, g.nr_inmatriculare, g.marca, g.model, g.km_ramase, g.nivel, g.mesaj FROM public.v_logistica_alerte_globale g
    ), decl_noua AS (
      SELECT d.* FROM public.v_declaratie_tehnica_status d
    ), disparute AS (
      SELECT i.tip, i.asset_id, i.nr_inmatriculare, i.marca, i.model, i.km_ramase, i.nivel, i.mesaj FROM alerte_vechi i
      EXCEPT ALL
      SELECT n.tip, n.asset_id, n.nr_inmatriculare, n.marca, n.model, n.km_ramase, n.nivel, n.mesaj FROM alerte_noi_def n
    ), noi AS (
      SELECT n.tip, n.asset_id, n.nr_inmatriculare, n.marca, n.model, n.km_ramase, n.nivel, n.mesaj FROM alerte_noi_def n
      EXCEPT ALL
      SELECT i.tip, i.asset_id, i.nr_inmatriculare, i.marca, i.model, i.km_ramase, i.nivel, i.mesaj FROM alerte_vechi i
    )
    SELECT (SELECT count(*) FROM alerte_vechi)::integer AS inainte,
           (SELECT count(*) FROM alerte_noi_def)::integer AS dupa,
           (SELECT count(*) FROM disparute)::integer AS disparute,
           -- rândurile noi sunt DOAR: depășiri extreme (critic, „de verificat”, la pragul care le ascundea) sau scadență necunoscută (urgent, km_ramase NULL)
           (SELECT count(*) FROM noi n WHERE n.tip IN ('revizie_km', 'revizie_ore', 'revizie_data') AND n.nivel = 'critic' AND n.mesaj LIKE 'de verificat: revizie dep%'
              AND ((n.tip = 'revizie_km' AND n.km_ramase <= -50000) OR (n.tip = 'revizie_ore' AND n.km_ramase <= -5000) OR (n.tip = 'revizie_data' AND n.km_ramase <= -365)))::integer AS extreme,
           (SELECT count(*) FROM noi n WHERE n.tip = 'revizie_ore' AND n.nivel = 'urgent' AND n.km_ramase IS NULL AND n.mesaj LIKE 'Service %(ore necunoscute, de verificat)%')::integer AS necunoscute,
           (SELECT count(*) FROM noi n WHERE n.asset_id IS NULL)::integer AS straine,
           (SELECT count(*) FROM noi)::integer AS noi,
           -- declarația: aceleași active, doar service_ok / poate_emite_declaratie se pot schimba …
           (SELECT count(*) FROM decl_veche i FULL JOIN decl_noua d ON d.activ_id = i.activ_id
             WHERE i.activ_id IS NULL OR d.activ_id IS NULL
                OR (to_jsonb(i) - 'service_ok' - 'poate_emite_declaratie') IS DISTINCT FROM (to_jsonb(d) - 'service_ok' - 'poate_emite_declaratie'))::integer AS decl_straine,
           -- … și doar la activele rândurilor noi (true → false cu rând critic nou; true → NULL cu rând nou cu scadență necunoscută; emiterea doar scade)
           (SELECT count(*) FROM decl_veche i JOIN decl_noua d ON d.activ_id = i.activ_id
             WHERE (i.service_ok IS DISTINCT FROM d.service_ok OR i.poate_emite_declaratie IS DISTINCT FROM d.poate_emite_declaratie)
               AND NOT (i.service_ok IS TRUE AND i.fara_service IS FALSE
                        AND ((d.service_ok IS FALSE AND EXISTS (SELECT 1 FROM noi n WHERE n.asset_id = i.activ_id AND n.nivel = 'critic'))
                             OR (d.service_ok IS NULL AND EXISTS (SELECT 1 FROM noi n WHERE n.asset_id = i.activ_id AND n.km_ramase IS NULL)))
                        AND (d.poate_emite_declaratie IS FALSE OR d.poate_emite_declaratie IS NOT DISTINCT FROM i.poate_emite_declaratie)))::integer AS decl_schimbate,
           -- un activ cu rând nou (fără fara_service) nu mai poate avea service_ok = true
           (SELECT count(*) FROM noi n JOIN decl_noua d ON d.activ_id = n.asset_id WHERE d.service_ok IS TRUE AND d.fara_service IS FALSE)::integer AS decl_true_nou,
           (SELECT count(*) FROM decl_veche i JOIN decl_noua d ON d.activ_id = i.activ_id WHERE i.service_ok IS DISTINCT FROM d.service_ok)::integer AS decl_sok
  ) x;
  IF v_disparute <> 0 THEN
    RAISE EXCEPTION '20270321a post: % randuri de alerta de dinainte au disparut sau s-au schimbat', v_disparute;
  END IF;
  IF v_extreme + v_necunoscute <> v_noi OR v_straine <> 0 THEN
    RAISE EXCEPTION '20270321a post: randuri noi de alerta de alt fel decat cele cautate (extreme=%, necunoscute=%, total=%)', v_extreme, v_necunoscute, v_noi;
  END IF;
  IF v_decl_straine <> 0 THEN
    RAISE EXCEPTION '20270321a post: % randuri ale declaratiei tehnice difera in afara service_ok / poate_emite_declaratie', v_decl_straine;
  END IF;
  IF v_decl_schimbate <> 0 THEN
    RAISE EXCEPTION '20270321a post: % randuri ale declaratiei tehnice s-au schimbat altfel decat prin alertele noi', v_decl_schimbate;
  END IF;
  IF v_decl_true_nou <> 0 THEN
    RAISE EXCEPTION '20270321a post: % active cu alerta noua si service_ok = true', v_decl_true_nou;
  END IF;
  RAISE NOTICE '20270321a: % alerte inainte, % dupa; noi: % depasiri extreme (critic, de verificat), % scadente necunoscute (urgent); declaratia: % active cu service_ok schimbat',
    v_inainte, v_dupa, v_extreme, v_necunoscute, v_decl_sok;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270321a_logistica_alerte_depasiri_extreme:' || txid_current() THEN
    RAISE EXCEPTION '20270321a: garda finala invalida';
  END IF;
END $post$;
