-- Version 20270222120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (psql --single-transaction, marcajul gazpet.livrare_migrare legat de txid).
-- 20270222a — Logistică: KPI-urile „Scadențe 30z” și „Doc. expirate” (v_kpi_logistica) nu mai numără documentele activelor
-- nefuncționale / în service — aceeași regulă ca ecranul (#1380, src/lib/logisticaActivStationar.js: stările 'Nefunctional',
-- 'In service' + variantele vechi 'In_service' / 'Service', fără majuscule / spații). Un document al unui activ NEGĂSIT rămâne numărat
-- (nu ascundem ce nu putem verifica, L18). Restul view-ului (totaluri, funcționale, în service, procent) e neschimbat.
-- Doar CREATE OR REPLACE VIEW (aceleași coloane, aceleași tipuri, security_invoker păstrat); drepturile view-ului rămân.
-- Rollback: supabase/revenire/20270222a_logistica_kpi_fara_stationare_ROLLBACK.sql (definiția de dinainte, md5 9a64164c442d8662d31f5f254d736016;
-- definiția nouă are md5 0ce1cb2fec3cfa8f13a0e1d94fe27163). Paritatea stărilor cu ecranul: src/lib/logisticaActivStationar.test.js.
-- Tranzacția o deschide runner-ul (scripts/livrare_migrare.sh, psql --single-transaction); fișierul nu are BEGIN / COMMIT.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270222a_logistica_kpi_fara_stationare:' || txid_current() THEN
    RAISE EXCEPTION '20270222a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270222a: armare persistenta refuzata';
  END IF;
END $garda$;
-- coordonare DDL (L15): lock exclusiv pe view ÎNAINTEA verificării definiției; o altă schimbare concurentă așteaptă până la COMMIT
LOCK TABLE public.v_kpi_logistica IN ACCESS EXCLUSIVE MODE;

-- preflight: definiția curentă e cea revizuită (altfel cineva a schimbat-o între timp — oprire)
DO $pre$ BEGIN
  IF md5(pg_get_viewdef('public.v_kpi_logistica'::regclass, true)) <> '9a64164c442d8662d31f5f254d736016' THEN
    RAISE EXCEPTION '20270222a: v_kpi_logistica are altă definiție decât cea revizuită — nu se aplică';
  END IF;
END $pre$;

CREATE OR REPLACE VIEW public.v_kpi_logistica WITH (security_invoker = on) AS
 WITH total AS (
         SELECT count(*)::integer AS nr_total_active,
            count(*) FILTER (WHERE logistica_active.stare = 'Functional'::text)::integer AS nr_functionale,
            count(*) FILTER (WHERE logistica_active.stare = 'Nefunctional'::text)::integer AS nr_nefunctionale
           FROM logistica_active
          WHERE logistica_active.vandut = false
        ), in_service AS (
         SELECT count(DISTINCT logistica_service_fise.activ_id)::integer AS nr_in_service
           FROM logistica_service_fise
          WHERE logistica_service_fise.status = ANY (ARRAY['deschis'::text, 'in_lucru'::text])
        ), alerte AS (
         SELECT count(*) FILTER (WHERE al.status = ANY (ARRAY['expira_30z'::text, 'expira_60z'::text]))::integer AS nr_scadente_30_zile,
            count(*) FILTER (WHERE al.status = 'expirat'::text)::integer AS nr_documente_expirate
           FROM v_logistica_alerte al
             LEFT JOIN logistica_active a ON a.id = al.entitate_id
          WHERE al.entitate_tip::text = 'activ'::text
            AND NOT (lower(btrim(COALESCE(a.stare, ''::text))) = ANY (ARRAY['nefunctional'::text, 'in service'::text, 'in_service'::text, 'service'::text]))
        )
 SELECT t.nr_total_active,
    t.nr_functionale,
    t.nr_nefunctionale,
    s.nr_in_service,
    a.nr_scadente_30_zile,
    a.nr_documente_expirate,
        CASE
            WHEN t.nr_total_active > 0 THEN round(100.0 * t.nr_functionale::numeric / t.nr_total_active::numeric, 1)
            ELSE 0::numeric
        END AS procent_functionale
   FROM total t
     CROSS JOIN in_service s
     CROSS JOIN alerte a;

-- postcondiții: security_invoker păstrat, aceleași 7 coloane în aceeași ordine
DO $post$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                 WHERE n.nspname = 'public' AND c.relname = 'v_kpi_logistica' AND 'security_invoker=on' = ANY (c.reloptions)) THEN
    RAISE EXCEPTION '20270222a: security_invoker lipsește pe v_kpi_logistica';
  END IF;
  IF (SELECT string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'v_kpi_logistica')
     <> 'nr_total_active,nr_functionale,nr_nefunctionale,nr_in_service,nr_scadente_30_zile,nr_documente_expirate,procent_functionale' THEN
    RAISE EXCEPTION '20270222a: coloanele v_kpi_logistica s-au schimbat';
  END IF;
  IF md5(pg_get_viewdef('public.v_kpi_logistica'::regclass, true)) <> '0ce1cb2fec3cfa8f13a0e1d94fe27163' THEN
    RAISE EXCEPTION '20270222a: definiția rezultată diferă de cea revizuită';
  END IF;
END $post$;

DO $garda_fin$ BEGIN
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270222a_logistica_kpi_fara_stationare:' || txid_current() THEN
    RAISE EXCEPTION '20270222a: garda finala invalida';
  END IF;
END $garda_fin$;
