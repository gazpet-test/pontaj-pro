-- Version 20270331100001. Revenire pentru 20270331a: vederea dinainte (numara si absentii).

DO $garda$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270331a_pontaj_doar_prezentii_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270331a ROLLBACK: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270331a ROLLBACK: armare persistenta refuzata';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regclass('public.v_pontaj_personal_santier') IS NULL THEN RAISE EXCEPTION 'PONTAJ_PREZENTI: vederea lipseste'; END IF;
  IF md5(pg_get_viewdef('public.v_pontaj_personal_santier'::regclass, true)) <> '9529a3cae8520ae234fa0a090adf336a' THEN
    RAISE EXCEPTION 'PONTAJ_PREZENTI: vederea nu are forma din 20270331a; se verifica de mana';
  END IF;
END $garda$;

CREATE OR REPLACE VIEW public.v_pontaj_personal_santier WITH (security_invoker = on) AS
WITH cls AS (
         SELECT pr.site_id,
            pr.date AS data,
            e.functie,
            e.functie ~~* '%SUDOR%'::text OR e.functie ~~* '%SUDARE%'::text OR e.functie ~~* '%LACATUS%'::text OR e.functie ~~* '%LĂCĂTUS%'::text OR e.functie ~~* '%MASINIST%'::text OR e.functie ~~* '%OPERATOR UTILAJ%'::text OR e.functie ~~* '%MECANIC UTILAJ%'::text OR e.functie ~~* '%EXCAVATOR%'::text OR e.functie ~~* '%BULDO%'::text OR e.functie ~~* '%SOFER%'::text OR e.functie ~~* '%ȘOFER%'::text OR e.functie ~~* '%NECALIFICAT%'::text AS is_trade,
            e.functie ~~* '%INGINER%'::text OR e.functie ~~* '%RTE%'::text OR e.functie ~~* '%DEVIZE%'::text OR e.functie ~~* '%ECONOMIST%'::text OR e.functie ~~* '%CONTABIL%'::text OR e.functie ~~* '%DIRECTOR%'::text OR e.functie ~~* '%ADMINISTRATOR%'::text OR e.functie ~~* '%REFERENT%'::text OR e.functie ~~* '%MANAGER%'::text OR e.functie ~~* '%SEF SANTIER%'::text OR e.functie ~~* '%SEF DE SANTIER%'::text OR e.functie ~~* '%ȘEF%'::text OR e.functie ~~* '%TEHNICIAN%'::text OR e.functie ~~* '%TOPOGRAF%'::text OR e.functie ~~* '%DESIGNER%'::text OR e.functie ~~* '%CONSILIER%'::text OR e.functie ~~* '%RESURSE UMANE%'::text AS is_tesa
           FROM pontaj_records pr
             JOIN employees e ON e.id = pr.employee_id
          WHERE pr.site_id IS NOT NULL
        )
 SELECT site_id,
    data,
    count(*) FILTER (WHERE functie ~~* '%SUDOR%'::text OR functie ~~* '%SUDARE%'::text) AS sudori,
    count(*) FILTER (WHERE functie ~~* '%LACATUS%'::text OR functie ~~* '%LĂCĂTUS%'::text) AS lacatusi,
    count(*) FILTER (WHERE functie ~~* '%MASINIST%'::text OR functie ~~* '%OPERATOR UTILAJ%'::text OR functie ~~* '%MECANIC UTILAJ%'::text OR functie ~~* '%EXCAVATOR%'::text OR functie ~~* '%BULDO%'::text) AS operatori,
    count(*) FILTER (WHERE functie ~~* '%SOFER%'::text OR functie ~~* '%ȘOFER%'::text) AS soferi,
    count(*) FILTER (WHERE functie ~~* '%NECALIFICAT%'::text) AS necalificati,
    count(*) FILTER (WHERE NOT is_trade AND NOT is_tesa) AS altii,
    count(*) AS total,
    count(*) FILTER (WHERE is_tesa AND NOT is_trade) AS tesa
   FROM cls
  GROUP BY site_id, data;

DO $post$
BEGIN
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270331a_pontaj_doar_prezentii_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270331a ROLLBACK post: garda final invalida';
  END IF;
  IF md5(pg_get_viewdef('public.v_pontaj_personal_santier'::regclass, true)) IS DISTINCT FROM '798190b75fc32aa4af908464afcf8a9f' THEN
    RAISE EXCEPTION '20270331a ROLLBACK post: vederea nu are forma asteptata';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.v_pontaj_personal_santier'::regclass AND 'security_invoker=on' = ANY (reloptions)) THEN
    RAISE EXCEPTION '20270331a ROLLBACK post: security_invoker lipseste';
  END IF;
END $post$;
