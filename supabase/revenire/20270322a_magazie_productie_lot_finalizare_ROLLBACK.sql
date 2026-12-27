-- REVENIRE 20270322a_magazie_productie_lot_finalizare. Versiunea 20270322100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Scoate EXACT ce a pus 20270322a: view-ul v_productie_loturi_incomplete, RPC-ul fn_productie_lot_finalizeaza, indexurile
-- productie_loturi_finalizare_cheie_unic și productie_serii_serie_unic (doar cel pus de migrare, recunoscut după comentariul lui) și coloana
-- productie_loturi.finalizare_cheie. Cheile de intenție de pe loturile finalizate prin RPC se pierd (NOTICE cu numărul lor): fără RPC nu mai au
-- consumator, iar bucățile / seriile / mișcările scrise prin RPC rămân — sunt date operaționale corecte, nu se ating (nicio scriere de date).
-- Refuză dacă RPC-ul nu e EXACT cel pus de 20270322a (md5 pe corp fără CR + atribute INVOKER / proconfig / proprietar / drepturi), dacă
-- view-ul / indexurile / coloana nu sunt cele ale migrării sau dacă indexul seriilor nu poartă comentariul migrării (alt index unic = nu e al nostru).
-- Ordinea lock-urilor (L06): productie_loturi (ACCESS EXCLUSIVE — DROP COLUMN) → productie_serii (ACCESS EXCLUSIVE — DROP INDEX), ca în migrare,
-- ÎNAINTEA verificărilor.
-- Perimetrul Izometrie: RPC-ul numește magazie_bucati → ritualul porților (docs/izometrie/PORTI_REGULA.md): PRE verde, schimbarea inversă,
-- ștampilele calculate, POST verde.
-- După revenire ecranul (dacă e deja livrat) primește PGRST202 la finalizare și spune clar că migrarea lipsește — nu scrie nimic.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270322a_magazie_productie_lot_finalizare_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270322a revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270322a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270322a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regclass('public.productie_loturi') IS NULL OR to_regclass('public.productie_serii') IS NULL
     OR to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN
    RAISE EXCEPTION '20270322a revenire: lipsesc obiectele de baza; nimic schimbat';
  END IF;
  IF (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.productie_loturi'::regclass) IS DISTINCT FROM 'postgres'
     OR (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.productie_serii'::regclass) IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION '20270322a revenire: proprietarul tabelelor nu e postgres; nimic schimbat';
  END IF;
END $garda$;
SET LOCAL search_path = public, pg_temp;

LOCK TABLE public.productie_loturi IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.productie_serii IN ACCESS EXCLUSIVE MODE;

DO $pre$
DECLARE v_p record; v_nr int;
BEGIN
  IF to_regprocedure('public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)') IS NULL
     OR to_regclass('public.v_productie_loturi_incomplete') IS NULL
     OR to_regclass('public.productie_loturi_finalizare_cheie_unic') IS NULL
     OR to_regclass('public.productie_serii_serie_unic') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname = 'finalizare_cheie' AND NOT a.attisdropped) THEN
    RAISE EXCEPTION '20270322a revenire: obiectele migrarii lipsesc (neaplicata sau deja revenita); nimic schimbat';
  END IF;
  SELECT p.prosecdef, p.provolatile, p.proconfig, md5(replace(p.prosrc, chr(13), '')) AS m, pg_get_userbyid(p.proowner) AS owner,
         p.prorettype::regtype::text AS ret INTO v_p
    FROM pg_proc p WHERE p.oid = 'public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)'::regprocedure;
  IF v_p.m IS DISTINCT FROM 'c1aafdc4595037a256b960f246c57598' OR v_p.prosecdef OR v_p.provolatile <> 'v' OR v_p.owner <> 'postgres' OR v_p.ret <> 'jsonb'
     OR v_p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
     OR has_function_privilege('anon', 'public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)', 'EXECUTE') THEN
    RAISE EXCEPTION '20270322a revenire: fn_productie_lot_finalizeaza nu e exact cea pusa de 20270322a (corp %, atribute / drepturi) — nimic schimbat', v_p.m;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.v_productie_loturi_incomplete'::regclass AND c.relkind = 'v'
                  AND c.reloptions @> ARRAY['security_invoker=on'] AND pg_get_userbyid(c.relowner) = 'postgres') THEN
    RAISE EXCEPTION '20270322a revenire: v_productie_loturi_incomplete nu e view-ul migrarii; nimic schimbat';
  END IF;
  IF obj_description('public.productie_serii_serie_unic'::regclass, 'pg_class') IS DISTINCT FROM
       '20270322a: seriile produselor finite sunt unice in baza (nu doar prin numerotarea din ecran)'
     OR NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = 'public.productie_serii_serie_unic'::regclass AND i.indrelid = 'public.productie_serii'::regclass AND i.indisunique)
     OR NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = 'public.productie_loturi_finalizare_cheie_unic'::regclass AND i.indrelid = 'public.productie_loturi'::regclass AND i.indisunique)
     OR (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname = 'finalizare_cheie') IS DISTINCT FROM 'uuid' THEN
    RAISE EXCEPTION '20270322a revenire: indexurile / coloana nu sunt cele puse de migrare; nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass
              AND d.refobjid = 'public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)'::regprocedure AND d.deptype = 'n' AND d.classid <> 'pg_proc'::regclass)
     OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite rw ON rw.oid = d.objid WHERE d.classid = 'pg_rewrite'::regclass
                 AND d.refobjid = 'public.v_productie_loturi_incomplete'::regclass AND rw.ev_class <> 'public.v_productie_loturi_incomplete'::regclass) THEN
    RAISE EXCEPTION '20270322a revenire: alt obiect depinde de RPC / view (nerevizuit); nimic schimbat';
  END IF;
  SELECT count(*) INTO v_nr FROM public.productie_loturi l WHERE l.finalizare_cheie IS NOT NULL;
  RAISE NOTICE '20270322a revenire: % loturi finalizate prin RPC isi pierd cheia de intentie (bucatile / seriile / miscarile lor raman)', v_nr;
  -- portile Izometrie verzi INAINTE (starea lasata de migrare)
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270322a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

DROP VIEW public.v_productie_loturi_incomplete;
DROP FUNCTION public.fn_productie_lot_finalizeaza(uuid, bigint, integer, numeric);
DROP INDEX public.productie_loturi_finalizare_cheie_unic;
DROP INDEX public.productie_serii_serie_unic;
ALTER TABLE public.productie_loturi DROP COLUMN finalizare_cheie;

DO $post$ BEGIN
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270322a_magazie_productie_lot_finalizare_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270322a revenire post: marcajul runnerului lipseste';
  END IF;
  IF to_regprocedure('public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)') IS NOT NULL
     OR to_regclass('public.v_productie_loturi_incomplete') IS NOT NULL
     OR to_regclass('public.productie_loturi_finalizare_cheie_unic') IS NOT NULL OR to_regclass('public.productie_serii_serie_unic') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname = 'finalizare_cheie' AND NOT a.attisdropped) THEN
    RAISE EXCEPTION '20270322a revenire post: obiectele migrarii mai exista';
  END IF;
  -- productie_loturi: exact coloanele de dinainte de 20270322a
  IF (SELECT string_agg(a.attname, ',' ORDER BY a.attname) FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
     IS DISTINCT FROM 'cantitate,cod_lot,created_at,created_by,data_finalizare,data_start,id,note,produs_id,status' THEN
    RAISE EXCEPTION '20270322a revenire post: coloanele productie_loturi nu sunt cele de dinainte';
  END IF;
  -- stampilele Izometrie CALCULATE, apoi POST
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270322a revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  RAISE NOTICE '20270322a revenire: RPC, view, indexuri si coloana scoase — gata';
END $post$;
