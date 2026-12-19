-- REVENIRE 20270230a_logistica_transfer_rezervor. Versiunea 20270230100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Pune înapoi definiția veche a v_rezervor_consistenta (md5 5c058f5aa1417af9a3b500279151b7c0, CREATE OR REPLACE: aceleași coloane, drepturi,
-- proprietar), apoi scoate cele două RPC-uri, registrul transferurilor și contorul. Nu atinge stocurile.
-- L14: după LOCK, refuză dacă există VREUN transfer (chiar anulat) sau vreun rând de contor: stocurile rezervoarelor au fost mișcate prin ele, iar
--   ștergerea registrului ar lăsa mișcările fără explicație. Revenirea cu transferuri înregistrate cere o decizie separată (alt fișier, aprobat).
-- Ordinea lock-urilor (L06): view (ACCESS EXCLUSIVE doar pe view) → contor → registru → (DROP: rezervoarele, prin FK) — aceeași ca în migrare
--   (view întâi) și ca în RPC-uri (contor înaintea registrului); cititorii view-ului așteaptă înainte să țină ceva.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270230a_logistica_transfer_rezervor_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270230a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270230a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regclass('public.logistica_transferuri_rezervor') IS NULL OR to_regclass('public.logistica_transferuri_rezervor_contor') IS NULL
     OR to_regprocedure('public.fn_logistica_transfer_rezervor(uuid,integer,integer,numeric,date,text,text)') IS NULL
     OR to_regprocedure('public.fn_logistica_transfer_rezervor_anuleaza(bigint,uuid,text)') IS NULL
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn_logistica_transfer_rezervor%') <> 2
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.v_rezervor_consistenta') AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres') THEN
    RAISE EXCEPTION '20270230a revenire: starea nu e cea pusa de migrare; nimic schimbat';
  END IF;
END $garda$;

ALTER VIEW public.v_rezervor_consistenta OWNER TO postgres;   -- proprietarul actual (verificat): nu schimbă nimic, ia lock-ul DOAR pe view
LOCK TABLE public.logistica_transferuri_rezervor_contor, public.logistica_transferuri_rezervor IN ACCESS EXCLUSIVE MODE;

DO $date$ DECLARE v_t bigint; v_c bigint; BEGIN
  -- definiția pusă de migrare, cu security_invoker. md5 calculat pe PostgreSQL 17.5 (PGlite), unde textul extras al definiției vechi dă exact
  -- md5-ul din producție (5c058f5a…) — deci același deparser; se reverifică în proba pe clonă (scripts/probe/proba_20270230a_transfer_rezervor.sh)
  IF md5(pg_get_viewdef('public.v_rezervor_consistenta'::regclass, true)) IS DISTINCT FROM 'bf310f940c0606be43ab5baac45355c6'
     OR NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_rezervor_consistenta'::regclass
                      AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true')) THEN
    RAISE EXCEPTION '20270230a revenire: v_rezervor_consistenta nu e definitia pusa de migrare (md5 %); nimic schimbat', md5(pg_get_viewdef('public.v_rezervor_consistenta'::regclass, true));
  END IF;
  SELECT count(*) INTO v_t FROM public.logistica_transferuri_rezervor;
  SELECT count(*) INTO v_c FROM public.logistica_transferuri_rezervor_contor;
  IF v_t > 0 OR v_c > 0 THEN
    RAISE EXCEPTION '20270230a revenire: exista % transferuri si % randuri de contor — stocurile au fost miscate prin ele; revenirea cere decizie separata; nimic schimbat', v_t, v_c;
  END IF;
END $date$;

-- definiția veche, EXACT textul extras din producție (18.12.2026, pg_get_viewdef)
DO $view$
DECLARE v_acl text; v_acl2 text; v_col text; v_col2 text;
BEGIN
  SELECT coalesce(c.relacl::text, '-') INTO v_acl FROM pg_class c WHERE c.oid = 'public.v_rezervor_consistenta'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col
    FROM pg_attribute a WHERE a.attrelid = 'public.v_rezervor_consistenta'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  CREATE OR REPLACE VIEW public.v_rezervor_consistenta WITH (security_invoker = on) AS  WITH ach AS (
         SELECT logistica_achizitii_vrac.rezervor_id,
            COALESCE(sum(logistica_achizitii_vrac.cantitate_litri), 0::numeric) AS total_in
           FROM logistica_achizitii_vrac
          GROUP BY logistica_achizitii_vrac.rezervor_id
        ), alim AS (
         SELECT logistica_alimentari.rezervor_id,
            COALESCE(sum(logistica_alimentari.cantitate_litri), 0::numeric) AS total_out,
            count(*) AS nr_alim
           FROM logistica_alimentari
          WHERE logistica_alimentari.rezervor_id IS NOT NULL
          GROUP BY logistica_alimentari.rezervor_id
        )
 SELECT r.id,
    r.nume,
    r.capacitate_litri,
    r.stoc_curent_litri AS stoc_raportat,
    COALESCE(ach.total_in, 0::numeric) AS total_achizitii_istoric,
    COALESCE(alim.total_out, 0::numeric) AS total_alimentari_istoric,
    COALESCE(alim.nr_alim, 0::bigint) AS nr_alimentari,
    COALESCE(ach.total_in, 0::numeric) - COALESCE(alim.total_out, 0::numeric) AS delta_calc,
    r.stoc_curent_litri - (COALESCE(ach.total_in, 0::numeric) - COALESCE(alim.total_out, 0::numeric)) AS delta_neexplicat_baseline,
        CASE
            WHEN r.capacitate_litri > 0::numeric THEN round(100.0 * r.stoc_curent_litri / r.capacitate_litri, 1)
            ELSE 0::numeric
        END AS stoc_procent,
        CASE
            WHEN r.capacitate_litri > 0::numeric AND r.stoc_curent_litri < (r.capacitate_litri * COALESCE(r.prag_alerta_procent, 10::numeric) / 100::numeric) THEN true
            ELSE false
        END AS sub_prag_alerta
   FROM logistica_rezervoare r
     LEFT JOIN ach ON ach.rezervor_id = r.id
     LEFT JOIN alim ON alim.rezervor_id = r.id
  WHERE r.activ = true;
  SELECT coalesce(c.relacl::text, '-') INTO v_acl2 FROM pg_class c WHERE c.oid = 'public.v_rezervor_consistenta'::regclass;
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) INTO v_col2
    FROM pg_attribute a WHERE a.attrelid = 'public.v_rezervor_consistenta'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  IF v_acl2 IS DISTINCT FROM v_acl OR v_col2 IS DISTINCT FROM v_col THEN
    RAISE EXCEPTION '20270230a revenire: drepturile / coloanele view-ului s-au schimbat (% / %)', v_acl2, v_col2;
  END IF;
END $view$;

DROP FUNCTION public.fn_logistica_transfer_rezervor(uuid, integer, integer, numeric, date, text, text);
DROP FUNCTION public.fn_logistica_transfer_rezervor_anuleaza(bigint, uuid, text);
DROP TABLE public.logistica_transferuri_rezervor;
DROP TABLE public.logistica_transferuri_rezervor_contor;

DO $post$ BEGIN
  IF to_regclass('public.logistica_transferuri_rezervor') IS NOT NULL OR to_regclass('public.logistica_transferuri_rezervor_contor') IS NOT NULL
     OR to_regclass('public.logistica_transferuri_rezervor_id_seq') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn_logistica_transfer_rezervor%')
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.confrelid = 'public.logistica_rezervoare'::regclass AND k.conname IN ('fk_ltr_sursa', 'fk_ltr_destinatie')) THEN
    RAISE EXCEPTION '20270230a revenire post: obiectele migrarii inca exista';
  END IF;
  IF md5(pg_get_viewdef('public.v_rezervor_consistenta'::regclass, true)) IS DISTINCT FROM '5c058f5aa1417af9a3b500279151b7c0'
     OR NOT EXISTS (SELECT 1 FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_rezervor_consistenta'::regclass
                      AND o.option_name = 'security_invoker' AND lower(o.option_value) IN ('on', 'true'))
     OR (SELECT count(*) FROM pg_class c, pg_options_to_table(c.reloptions) o WHERE c.oid = 'public.v_rezervor_consistenta'::regclass) <> 1 THEN
    RAISE EXCEPTION '20270230a revenire post: v_rezervor_consistenta nu e definitia veche (md5 %)', md5(pg_get_viewdef('public.v_rezervor_consistenta'::regclass, true));
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270230a_logistica_transfer_rezervor_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270230a revenire: garda finala invalida';
  END IF;
END $post$;
