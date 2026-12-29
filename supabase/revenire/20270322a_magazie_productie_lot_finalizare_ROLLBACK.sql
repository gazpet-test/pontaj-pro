-- REVENIRE 20270322a_magazie_productie_lot_finalizare. Versiunea 20270322100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Scoate EXACT ce a pus 20270322a: view-ul v_productie_loturi_incomplete, RPC-ul fn_productie_lot_finalizeaza, triggerul
-- trg_productie_lot_componente_garda + funcția lui fn_productie_lot_componente_garda, indexul productie_loturi_finalizare_cheie_unic, indexul
-- productie_serii_serie_unic DOAR dacă migrarea l-a creat și coloanele productie_loturi.finalizare_cheie / finalizare_cost. Bucățile / seriile /
-- mișcările scrise prin RPC rămân — sunt date operaționale corecte, nu se ating (nicio scriere de date).
-- Indexul unic pe serie (r5, pct. 10 al migrării): decizia migrării stă în comentariul coloanei finalizare_cheie — „| serie_unic=creat:
-- productie_serii_serie_unic” (migrarea l-a creat → se scoate, după verificarea definiției și a comentariului) sau „| serie_unic=pastrat:<nume>”
-- (baza avea deja un index unic exact pe (serie), migrarea l-a păstrat → NU se atinge; revenirea cere ca el să fie tot acolo, exact pe (serie),
-- valid, nepartial, iar indexul migrării să lipsească, și verifică la final că a rămas neschimbat). Marcaj lipsă / nerecunoscut / în contradicție
-- cu catalogul = refuz, nimic schimbat. Pe producție și pe clonă: „pastrat:productie_serii_serie_key” (constrângerea UNIQUE existentă).
-- DOVADA pentru reconciliere (r2, Jakarinos P2): cheile de intenție și costurile confirmate se pierd din tabel, dar ÎNAINTE de ștergere
-- revenirea scrie câte un NOTICE pe fiecare lot finalizat prin RPC (id, cod, cheie, cost, data) + numărul lor → jurnalul runnerului le păstrează.
-- Procedura: înainte de revenire se lămuresc cu Magazia încercările încă ambigue (ecranul lor arată „Lămurește încercarea anterioară”); după
-- revenire + reaplicare, o cheie veche primește LOT_FINALIZAT (nu „deja”) și ecranul o șterge — lotul e finalizat corect, doar legătura
-- cheie ↔ lot se citește din jurnal.
-- Refuză dacă vreun obiect nu e EXACT cel pus de 20270322a: RPC-ul și funcția gărzii (md5 pe corp fără CR + atribute INVOKER / proconfig /
-- proprietar / drepturi exacte: doar proprietarul, authenticated, service_role), triggerul (tgtype 31, activ, fără WHEN / argumente, singurul
-- pe tabel), view-ul (security_invoker, proprietar, coloanele și md5-ul definiției scris de migrare în comentariul lui — calculat pe ACELAȘI
-- server, deci independent de versiunea de deparsare), indexurile (definiția exactă din pg_get_indexdef + comentariul), coloanele (tip).
-- Ordinea lock-urilor (L06): productie_loturi (ACCESS EXCLUSIVE — DROP COLUMN) → productie_serii (ACCESS EXCLUSIVE — DROP INDEX) →
-- productie_lot_componente (ACCESS EXCLUSIVE — DROP TRIGGER), ca în migrare, ÎNAINTEA verificărilor.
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
     OR to_regclass('public.productie_lot_componente') IS NULL OR to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN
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
LOCK TABLE public.productie_lot_componente IN ACCESS EXCLUSIVE MODE;

DO $pre$
DECLARE v_p record; v_g record; v_t record; v_nr int; v_l record; v_idx record; v_marcaj text; v_fel text; v_nume text;
BEGIN
  IF to_regprocedure('public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)') IS NULL
     OR to_regprocedure('public.fn_productie_lot_componente_garda()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.productie_lot_componente'::regclass AND t.tgname = 'trg_productie_lot_componente_garda')
     OR to_regclass('public.v_productie_loturi_incomplete') IS NULL
     OR to_regclass('public.productie_loturi_finalizare_cheie_unic') IS NULL
     OR (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname IN ('finalizare_cheie', 'finalizare_cost') AND NOT a.attisdropped) <> 2 THEN
    RAISE EXCEPTION '20270322a revenire: obiectele migrarii lipsesc (neaplicata sau deja revenita); nimic schimbat';
  END IF;
  -- RPC-ul: corpul (md5 fara CR), atributele, drepturile EXACTE (doar proprietarul, authenticated, service_role)
  SELECT p.prosecdef, p.provolatile, p.proconfig, md5(replace(p.prosrc, chr(13), '')) AS m, pg_get_userbyid(p.proowner) AS owner,
         p.prorettype::regtype::text AS ret INTO v_p
    FROM pg_proc p WHERE p.oid = 'public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)'::regprocedure;
  IF v_p.m IS DISTINCT FROM 'fdfc90ecc219bcfa4e39655e83f663f1' OR v_p.prosecdef OR v_p.provolatile <> 'v' OR v_p.owner <> 'postgres' OR v_p.ret <> 'jsonb'
     OR v_p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
     OR has_function_privilege('anon', 'public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 WHERE p.oid = 'public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)'::regprocedure
                   AND (a.grantee = 0 OR a.grantee NOT IN (p.proowner, 'authenticated'::regrole, 'service_role'::regrole))) THEN
    RAISE EXCEPTION '20270322a revenire: fn_productie_lot_finalizeaza nu e exact cea pusa de 20270322a (corp %, atribute / drepturi) — nimic schimbat', v_p.m;
  END IF;
  -- garda componentelor: functia (md5, INVOKER, trigger, fara drepturi in afara proprietarului) + triggerul (forma exacta, singurul pe tabel)
  SELECT p.prosecdef, p.provolatile, p.proconfig, md5(replace(p.prosrc, chr(13), '')) AS m, pg_get_userbyid(p.proowner) AS owner,
         p.prorettype::regtype::text AS ret INTO v_g
    FROM pg_proc p WHERE p.oid = 'public.fn_productie_lot_componente_garda()'::regprocedure;
  IF v_g.m IS DISTINCT FROM '11390aa7831fe86c98d58822bf88a616' OR v_g.prosecdef OR v_g.owner <> 'postgres' OR v_g.ret <> 'trigger'
     OR v_g.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 WHERE p.oid = 'public.fn_productie_lot_componente_garda()'::regprocedure AND (a.grantee = 0 OR a.grantee <> p.proowner)) THEN
    RAISE EXCEPTION '20270322a revenire: fn_productie_lot_componente_garda nu e exact cea pusa de 20270322a (corp %) — nimic schimbat', v_g.m;
  END IF;
  SELECT t.tgtype, t.tgenabled, t.tgnargs, (t.tgqual IS NULL) AS fara_when, t.tgfoid INTO v_t
    FROM pg_trigger t WHERE t.tgrelid = 'public.productie_lot_componente'::regclass AND t.tgname = 'trg_productie_lot_componente_garda';
  IF v_t.tgtype <> 31 OR v_t.tgenabled <> 'O' OR v_t.tgnargs <> 0 OR NOT v_t.fara_when OR v_t.tgfoid <> 'public.fn_productie_lot_componente_garda()'::regprocedure
     OR (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid = 'public.productie_lot_componente'::regclass AND NOT t.tgisinternal) <> 1 THEN
    RAISE EXCEPTION '20270322a revenire: trg_productie_lot_componente_garda nu e exact cel pus de 20270322a (sau tabelul are si alte triggere); nimic schimbat';
  END IF;
  -- view-ul: invoker, proprietar, coloanele si definitia = md5-ul scris de migrare in comentariu (acelasi server → aceeasi deparsare)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.v_productie_loturi_incomplete'::regclass AND c.relkind = 'v'
                  AND c.reloptions @> ARRAY['security_invoker=on'] AND pg_get_userbyid(c.relowner) = 'postgres')
     OR obj_description('public.v_productie_loturi_incomplete'::regclass, 'pg_class') IS DISTINCT FROM
        '20270322a: loturile finalizate cu serii / bucati / miscare de stoc incomplete (constatarea N1); coloana lipsuri spune ce lipseste. Citire; reconcilierea e pas uman.'
          || ' | def=' || md5(pg_get_viewdef('public.v_productie_loturi_incomplete'::regclass))
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) FROM pg_attribute a
          WHERE a.attrelid = 'public.v_productie_loturi_incomplete'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
        IS DISTINCT FROM 'lot_id:bigint,produs_id:bigint,cod_lot:text,cantitate:numeric,status:text,data_finalizare:date,prin_rpc:boolean,'
                         'nr_serii:bigint,nr_serii_fara_bucata:bigint,nr_miscari:bigint,cantitate_miscari:numeric,lipsuri:text[]'
     OR has_table_privilege('anon', 'public.v_productie_loturi_incomplete', 'SELECT')
     OR NOT has_table_privilege('authenticated', 'public.v_productie_loturi_incomplete', 'SELECT') THEN
    RAISE EXCEPTION '20270322a revenire: v_productie_loturi_incomplete nu e exact view-ul migrarii (definitie / invoker / coloane / drepturi); nimic schimbat';
  END IF;
  -- indexul cheii (definitia exacta) si coloanele (tip)
  IF pg_get_indexdef('public.productie_loturi_finalizare_cheie_unic'::regclass) IS DISTINCT FROM 'CREATE UNIQUE INDEX productie_loturi_finalizare_cheie_unic ON public.productie_loturi USING btree (finalizare_cheie) WHERE (finalizare_cheie IS NOT NULL)'
     OR (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname = 'finalizare_cheie') IS DISTINCT FROM 'uuid'
     OR (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname = 'finalizare_cost') IS DISTINCT FROM 'numeric' THEN
    RAISE EXCEPTION '20270322a revenire: indexul cheii / coloanele nu sunt cele puse de migrare; nimic schimbat';
  END IF;
  -- indexul unic pe serie: decizia migrarii din marcajul coloanei finalizare_cheie (creat:… / pastrat:…), confruntata cu catalogul
  v_marcaj := split_part(coalesce(col_description('public.productie_loturi'::regclass,
                (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname = 'finalizare_cheie')), ''), ' | serie_unic=', 2);
  v_fel := split_part(v_marcaj, ':', 1); v_nume := split_part(v_marcaj, ':', 2);
  SELECT count(*) AS nr, min(c.relname) AS nume, min(md5(pg_get_indexdef(i.indexrelid))) AS m INTO v_idx
    FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_am am ON am.oid = c.relam
   WHERE i.indrelid = 'public.productie_serii'::regclass AND i.indisunique AND i.indimmediate
     AND i.indnatts = 1 AND i.indnkeyatts = 1
     AND i.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attname = 'serie' AND NOT a.attisdropped)
     AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indisvalid AND i.indisready AND i.indislive
     AND am.amname = 'btree'
     AND i.indclass[0] = (SELECT oc.oid FROM pg_opclass oc WHERE oc.opcname = 'text_ops' AND oc.opcmethod = am.oid)
     AND i.indcollation[0] = (SELECT a.attcollation FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attname = 'serie' AND NOT a.attisdropped);
  IF v_fel = 'creat' THEN
    IF v_nume <> 'productie_serii_serie_unic' OR to_regclass('public.productie_serii_serie_unic') IS NULL OR v_idx.nr <> 1 OR v_idx.nume <> 'productie_serii_serie_unic'
       OR obj_description(to_regclass('public.productie_serii_serie_unic'), 'pg_class') IS DISTINCT FROM
          '20270322a: seriile produselor finite sunt unice in baza (nu doar prin numerotarea din ecran)'
       OR pg_get_indexdef(to_regclass('public.productie_serii_serie_unic')) IS DISTINCT FROM 'CREATE UNIQUE INDEX productie_serii_serie_unic ON public.productie_serii USING btree (serie)' THEN
      RAISE EXCEPTION '20270322a revenire: marcajul spune ca migrarea a creat productie_serii_serie_unic, dar indexul lipseste / nu e exact cel pus / nu e singurul pe serie (%); nimic schimbat', v_marcaj;
    END IF;
    PERFORM set_config('gazpet.r20270322a_serie_pastrat', '', true);
  ELSIF v_fel = 'pastrat' THEN
    IF to_regclass('public.productie_serii_serie_unic') IS NOT NULL OR v_idx.nr <> 1 OR v_idx.nume IS DISTINCT FROM v_nume OR v_nume = '' THEN
      RAISE EXCEPTION '20270322a revenire: marcajul spune ca migrarea a pastrat indexul "%" pe serie, dar catalogul arata altceva (% indexuri unice exact pe serie: %; al migrarii: %); nimic schimbat',
        v_nume, v_idx.nr, coalesce(v_idx.nume, '-'), coalesce(to_regclass('public.productie_serii_serie_unic')::text, 'lipsa');
    END IF;
    -- indexul pastrat NU se atinge; la final se verifica ca e tot acolo, cu aceeasi definitie
    PERFORM set_config('gazpet.r20270322a_serie_pastrat', v_idx.m || ' ' || v_idx.nume, true);
  ELSE
    RAISE EXCEPTION '20270322a revenire: marcajul deciziei pe indexul seriei lipseste din comentariul coloanei finalizare_cheie (%); nimic schimbat', coalesce(nullif(v_marcaj, ''), '-');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass
              AND d.refobjid IN ('public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)'::regprocedure, 'public.fn_productie_lot_componente_garda()'::regprocedure)
              AND d.deptype = 'n' AND d.classid <> 'pg_proc'::regclass
              AND NOT (d.classid = 'pg_trigger'::regclass AND d.objid = (SELECT t.oid FROM pg_trigger t WHERE t.tgrelid = 'public.productie_lot_componente'::regclass AND t.tgname = 'trg_productie_lot_componente_garda')))
     OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite rw ON rw.oid = d.objid WHERE d.classid = 'pg_rewrite'::regclass
                 AND d.refobjid = 'public.v_productie_loturi_incomplete'::regclass AND rw.ev_class <> 'public.v_productie_loturi_incomplete'::regclass) THEN
    RAISE EXCEPTION '20270322a revenire: alt obiect depinde de RPC / garda / view (nerevizuit); nimic schimbat';
  END IF;
  -- DOVADA (ramane in jurnalul runnerului): fiecare lot finalizat prin RPC, cu cheia si costul confirmat, inainte sa dispara din tabel
  v_nr := 0;
  FOR v_l IN SELECT l.id, l.cod_lot, l.finalizare_cheie, l.finalizare_cost, l.data_finalizare FROM public.productie_loturi l WHERE l.finalizare_cheie IS NOT NULL ORDER BY l.id LOOP
    v_nr := v_nr + 1;
    RAISE NOTICE '20270322a revenire: dovada lot % (%): cheie %, cost confirmat %, finalizat %', v_l.id, coalesce(v_l.cod_lot, '-'), v_l.finalizare_cheie, v_l.finalizare_cost, v_l.data_finalizare;
  END LOOP;
  RAISE NOTICE '20270322a revenire: % loturi finalizate prin RPC isi pierd cheia de intentie si costul confirmat din tabel (dovada: NOTICE-urile de mai sus; bucatile / seriile / miscarile lor raman)', v_nr;
  -- portile Izometrie verzi INAINTE (starea lasata de migrare)
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270322a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

DROP VIEW public.v_productie_loturi_incomplete;
DROP FUNCTION public.fn_productie_lot_finalizeaza(uuid, bigint, integer, numeric);
DROP TRIGGER trg_productie_lot_componente_garda ON public.productie_lot_componente;
DROP FUNCTION public.fn_productie_lot_componente_garda();
DROP INDEX public.productie_loturi_finalizare_cheie_unic;
-- indexul seriei: doar cel creat de migrare (marcajul „creat”, verificat mai sus); cel pastrat nu se atinge
DO $serie$ BEGIN
  IF nullif(current_setting('gazpet.r20270322a_serie_pastrat', true), '') IS NULL THEN
    DROP INDEX public.productie_serii_serie_unic;
  ELSE
    RAISE NOTICE '20270322a revenire: indexul unic pe serie "%" era dinaintea migrarii: ramane', substr(current_setting('gazpet.r20270322a_serie_pastrat', true), 34);
  END IF;
END $serie$;
ALTER TABLE public.productie_loturi DROP COLUMN finalizare_cheie;
ALTER TABLE public.productie_loturi DROP COLUMN finalizare_cost;

DO $post$
DECLARE v_pastrat text := nullif(current_setting('gazpet.r20270322a_serie_pastrat', true), ''); v_idx record;
BEGIN
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270322a_magazie_productie_lot_finalizare_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270322a revenire post: marcajul runnerului lipseste';
  END IF;
  -- indexul pastrat pe serie: tot acolo, exact pe (serie), valid, cu aceeasi definitie ca la verificare (nimic sters / redenumit)
  IF v_pastrat IS NOT NULL THEN
    SELECT count(*) AS nr, min(c.relname) AS nume, min(md5(pg_get_indexdef(i.indexrelid))) AS m INTO v_idx
      FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
     WHERE i.indrelid = 'public.productie_serii'::regclass AND i.indisunique AND i.indisvalid AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indnatts = 1
       AND i.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attname = 'serie' AND NOT a.attisdropped);
    IF v_idx.nr <> 1 OR v_idx.nume IS DISTINCT FROM substr(v_pastrat, 34) OR v_idx.m IS DISTINCT FROM left(v_pastrat, 32) THEN
      RAISE EXCEPTION '20270322a revenire post: indexul unic pastrat pe serie ("%") nu mai e acolo neschimbat', substr(v_pastrat, 34);
    END IF;
  END IF;
  IF to_regprocedure('public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)') IS NOT NULL
     OR to_regprocedure('public.fn_productie_lot_componente_garda()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.productie_lot_componente'::regclass AND NOT t.tgisinternal)
     OR to_regclass('public.v_productie_loturi_incomplete') IS NOT NULL
     OR to_regclass('public.productie_loturi_finalizare_cheie_unic') IS NOT NULL OR to_regclass('public.productie_serii_serie_unic') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname IN ('finalizare_cheie', 'finalizare_cost') AND NOT a.attisdropped) THEN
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
  RAISE NOTICE '20270322a revenire: RPC, garda componentelor, view, indexuri si coloanele scoase — gata';
END $post$;
