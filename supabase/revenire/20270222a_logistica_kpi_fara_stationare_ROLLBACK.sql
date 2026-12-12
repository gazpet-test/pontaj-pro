-- ROLLBACK 20270222a — readuce v_kpi_logistica la definiția de dinainte (md5 9a64164c442d8662d31f5f254d736016).
BEGIN;
-- coordonare DDL (L15): lock exclusiv pe view ÎNAINTEA verificării definiției; o altă schimbare concurentă așteaptă până la COMMIT
LOCK TABLE public.v_kpi_logistica IN ACCESS EXCLUSIVE MODE;
-- preflight: se revine DOAR de la definiția introdusă de 20270222a (md5 0ce1cb2fec3cfa8f13a0e1d94fe27163); altă definiție = oprire
DO $pre$ BEGIN
  IF md5(pg_get_viewdef('public.v_kpi_logistica'::regclass, true)) <> '0ce1cb2fec3cfa8f13a0e1d94fe27163' THEN
    RAISE EXCEPTION 'ROLLBACK 20270222a: v_kpi_logistica nu are definiția din 20270222a — nu se revine';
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
         SELECT count(*) FILTER (WHERE v_logistica_alerte.status = ANY (ARRAY['expira_30z'::text, 'expira_60z'::text]))::integer AS nr_scadente_30_zile,
            count(*) FILTER (WHERE v_logistica_alerte.status = 'expirat'::text)::integer AS nr_documente_expirate
           FROM v_logistica_alerte
          WHERE v_logistica_alerte.entitate_tip::text = 'activ'::text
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
DO $post$ BEGIN
  IF md5(pg_get_viewdef('public.v_kpi_logistica'::regclass, true)) <> '9a64164c442d8662d31f5f254d736016' THEN
    RAISE EXCEPTION 'ROLLBACK 20270222a: definiția readusă diferă de cea originală';
  END IF;
END $post$;
COMMIT;
