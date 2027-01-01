-- Version 20270331100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- 20270331a - Pontaj: numarul de oameni pe santier numara doar PREZENTII.
-- Fapt: v_pontaj_personal_santier numara toate randurile de pontaj ale zilei, si absentii (norma = LL, CO, CFP, IP, BO). Efect: dashboard-ul
--   santierului si precompletarea raportului zilnic de pe telefon arata mai multi oameni decat sunt (o zi cu toti in concediu = zeci de "prezenti").
-- Ce face: CREATE OR REPLACE pe aceeasi vedere, aceleasi coloane / tipuri / ordine; toate numaratorile (inclusiv total) iau doar randurile cu norma goala
--   (prezent), regula din src/echipePlan/echipePlanListe.js si instruiriApi.js. O zi in care toti sunt absenti RAMANE rand, cu zerouri: raportul de pe
--   telefon nu cade pe cifrele de ieri cand azi s-a pontat. "Goala" = exact ca .trim() din JavaScript (tab, linie noua, spatiu nedespartitor etc.).
--   Angajatii fara functie completata lipseau din toate meseriile (NULL nu e nici meserie, nici TESA) desi intrau in total; acum intra la "altii", deci
--   suma meseriilor = total cand functia intra intr-o singura categorie.
-- NU face: nicio scriere de date (rapoartele deja salvate raman cum sunt), nicio schimbare de drepturi; security_invoker = on pastrat.
-- Fisa a-e: (a) fara continut extern; (b) nu scrie nimic; (c) drepturile cititorului (security_invoker); (d) cititorii de azi; (e) nimic de confirmat.
-- Revenire: supabase/revenire/20270331a_pontaj_doar_prezentii_ROLLBACK.sql (vederea de azi, cuvant cu cuvant).

DO $garda$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270331a_pontaj_doar_prezentii:' || txid_current() THEN
    RAISE EXCEPTION '20270331a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270331a: armare persistenta refuzata';
  END IF;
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
            COALESCE(e.functie, ''::text) AS functie,
            (pr.norma IS NULL OR btrim(pr.norma, E' \t\n\x0B\f\r\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF') = '') AS prezent,
            COALESCE(e.functie, ''::text) ~~* '%SUDOR%'::text OR COALESCE(e.functie, ''::text) ~~* '%SUDARE%'::text OR COALESCE(e.functie, ''::text) ~~* '%LACATUS%'::text OR COALESCE(e.functie, ''::text) ~~* '%LĂCĂTUS%'::text OR COALESCE(e.functie, ''::text) ~~* '%MASINIST%'::text OR COALESCE(e.functie, ''::text) ~~* '%OPERATOR UTILAJ%'::text OR COALESCE(e.functie, ''::text) ~~* '%MECANIC UTILAJ%'::text OR COALESCE(e.functie, ''::text) ~~* '%EXCAVATOR%'::text OR COALESCE(e.functie, ''::text) ~~* '%BULDO%'::text OR COALESCE(e.functie, ''::text) ~~* '%SOFER%'::text OR COALESCE(e.functie, ''::text) ~~* '%ȘOFER%'::text OR COALESCE(e.functie, ''::text) ~~* '%NECALIFICAT%'::text AS is_trade,
            COALESCE(e.functie, ''::text) ~~* '%INGINER%'::text OR COALESCE(e.functie, ''::text) ~~* '%RTE%'::text OR COALESCE(e.functie, ''::text) ~~* '%DEVIZE%'::text OR COALESCE(e.functie, ''::text) ~~* '%ECONOMIST%'::text OR COALESCE(e.functie, ''::text) ~~* '%CONTABIL%'::text OR COALESCE(e.functie, ''::text) ~~* '%DIRECTOR%'::text OR COALESCE(e.functie, ''::text) ~~* '%ADMINISTRATOR%'::text OR COALESCE(e.functie, ''::text) ~~* '%REFERENT%'::text OR COALESCE(e.functie, ''::text) ~~* '%MANAGER%'::text OR COALESCE(e.functie, ''::text) ~~* '%SEF SANTIER%'::text OR COALESCE(e.functie, ''::text) ~~* '%SEF DE SANTIER%'::text OR COALESCE(e.functie, ''::text) ~~* '%ȘEF%'::text OR COALESCE(e.functie, ''::text) ~~* '%TEHNICIAN%'::text OR COALESCE(e.functie, ''::text) ~~* '%TOPOGRAF%'::text OR COALESCE(e.functie, ''::text) ~~* '%DESIGNER%'::text OR COALESCE(e.functie, ''::text) ~~* '%CONSILIER%'::text OR COALESCE(e.functie, ''::text) ~~* '%RESURSE UMANE%'::text AS is_tesa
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

DO $post$
BEGIN
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270331a_pontaj_doar_prezentii:' || txid_current() THEN
    RAISE EXCEPTION '20270331a post: garda final invalida';
  END IF;
  IF md5(pg_get_viewdef('public.v_pontaj_personal_santier'::regclass, true)) IS DISTINCT FROM '9529a3cae8520ae234fa0a090adf336a' THEN
    RAISE EXCEPTION '20270331a post: vederea nu are forma asteptata';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.v_pontaj_personal_santier'::regclass AND 'security_invoker=on' = ANY (reloptions)) THEN
    RAISE EXCEPTION '20270331a post: security_invoker lipseste';
  END IF;
END $post$;
