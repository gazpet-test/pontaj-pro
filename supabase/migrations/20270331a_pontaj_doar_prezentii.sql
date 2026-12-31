-- Version 20270331100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- 20270331a - Pontaj: numarul de oameni pe santier numara doar PREZENTII.
-- Fapt: v_pontaj_personal_santier numara toate randurile de pontaj ale zilei, si absentii (norma = LL, CO, CFP, IP, BO). Efect: dashboard-ul
--   santierului si precompletarea raportului zilnic de pe telefon arata mai multi oameni decat sunt (o zi cu toti in concediu = zeci de "prezenti").
-- Ce face: CREATE OR REPLACE pe aceeasi vedere, aceleasi coloane / tipuri / ordine; toate numaratorile (inclusiv total) iau doar randurile cu norma goala
--   (prezent), regula din src/echipePlan/echipePlanListe.js si instruiriApi.js. O zi in care toti sunt absenti RAMANE rand, cu zerouri: raportul de pe
--   telefon nu cade pe cifrele de ieri cand azi s-a pontat.
-- NU face: nicio scriere de date (rapoartele deja salvate raman cum sunt), nicio schimbare de drepturi; security_invoker = on pastrat.
-- Fisa a-e: (a) fara continut extern; (b) nu scrie nimic; (c) drepturile cititorului (security_invoker); (d) cititorii de azi; (e) nimic de confirmat.
-- Revenire: supabase/revenire/20270331a_pontaj_doar_prezentii_ROLLBACK.sql (vederea de azi, cuvant cu cuvant).

DO $garda$
BEGIN
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regclass('public.v_pontaj_personal_santier') IS NULL THEN RAISE EXCEPTION 'PONTAJ_PREZENTI: vederea lipseste'; END IF;
  IF md5(pg_get_viewdef('public.v_pontaj_personal_santier'::regclass, true)) <> '798190b75fc32aa4af908464afcf8a9f' THEN
    RAISE EXCEPTION 'PONTAJ_PREZENTI: vederea nu are forma asteptata (dinainte de 20270331a); se verifica de mana';
  END IF;
END $garda$;

CREATE OR REPLACE VIEW public.v_pontaj_personal_santier WITH (security_invoker = on) AS
WITH cls AS (
         SELECT pr.site_id,
            pr.date AS data,
            e.functie,
            (pr.norma IS NULL OR btrim(pr.norma) = '') AS prezent,
            e.functie ~~* '%SUDOR%'::text OR e.functie ~~* '%SUDARE%'::text OR e.functie ~~* '%LACATUS%'::text OR e.functie ~~* '%LĂCĂTUS%'::text OR e.functie ~~* '%MASINIST%'::text OR e.functie ~~* '%OPERATOR UTILAJ%'::text OR e.functie ~~* '%MECANIC UTILAJ%'::text OR e.functie ~~* '%EXCAVATOR%'::text OR e.functie ~~* '%BULDO%'::text OR e.functie ~~* '%SOFER%'::text OR e.functie ~~* '%ȘOFER%'::text OR e.functie ~~* '%NECALIFICAT%'::text AS is_trade,
            e.functie ~~* '%INGINER%'::text OR e.functie ~~* '%RTE%'::text OR e.functie ~~* '%DEVIZE%'::text OR e.functie ~~* '%ECONOMIST%'::text OR e.functie ~~* '%CONTABIL%'::text OR e.functie ~~* '%DIRECTOR%'::text OR e.functie ~~* '%ADMINISTRATOR%'::text OR e.functie ~~* '%REFERENT%'::text OR e.functie ~~* '%MANAGER%'::text OR e.functie ~~* '%SEF SANTIER%'::text OR e.functie ~~* '%SEF DE SANTIER%'::text OR e.functie ~~* '%ȘEF%'::text OR e.functie ~~* '%TEHNICIAN%'::text OR e.functie ~~* '%TOPOGRAF%'::text OR e.functie ~~* '%DESIGNER%'::text OR e.functie ~~* '%CONSILIER%'::text OR e.functie ~~* '%RESURSE UMANE%'::text AS is_tesa
           FROM pontaj_records pr
             JOIN employees e ON e.id = pr.employee_id
          WHERE pr.site_id IS NOT NULL
        )
 SELECT site_id,
    data,
    count(*) FILTER (WHERE prezent AND (functie ~~* '%SUDOR%'::text OR functie ~~* '%SUDARE%'::text)) AS sudori,
    count(*) FILTER (WHERE prezent AND (functie ~~* '%LACATUS%'::text OR functie ~~* '%LĂCĂTUS%'::text)) AS lacatusi,
    count(*) FILTER (WHERE prezent AND (functie ~~* '%MASINIST%'::text OR functie ~~* '%OPERATOR UTILAJ%'::text OR functie ~~* '%MECANIC UTILAJ%'::text OR functie ~~* '%EXCAVATOR%'::text OR functie ~~* '%BULDO%'::text)) AS operatori,
    count(*) FILTER (WHERE prezent AND (functie ~~* '%SOFER%'::text OR functie ~~* '%ȘOFER%'::text)) AS soferi,
    count(*) FILTER (WHERE prezent AND (functie ~~* '%NECALIFICAT%'::text)) AS necalificati,
    count(*) FILTER (WHERE prezent AND (NOT is_trade AND NOT is_tesa)) AS altii,
    count(*) FILTER (WHERE prezent) AS total,
    count(*) FILTER (WHERE prezent AND (is_tesa AND NOT is_trade)) AS tesa
   FROM cls
  GROUP BY site_id, data;
