-- REVENIRE 20270117a_izometrie_suduri_dosar. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 2000 (fără amprenta globală).
-- Scoate EXACT ce a pus migrarea: trigger-ul a1_izo_suduri_dosar + fn_izo_dosar_garda, politica izo_montaj_suduri_ins, drepturile de INSERT /
-- UPDATE date scriitorului pe izo_suduri, coloanele sursa / dosar_import_id (cu CHECK-urile și FK-ul lor), NOT NULL-ul pe declaratie_id și
-- data_sudura (înapoi), cele 3 tabele izo_dosar_ (cu trigger-ele, politicile, secvențele lor), cele 5 funcții fn_izo_dosar_ și fn_izo_sudura_sursa.
-- Refuză (nimic schimbat) dacă: există vreo sudură cu sursa 'dosar' (și anulată — e istoric) sau vreun rând în tabelele izo_dosar_ (datele reale nu se
--   pierd pe tăcute — golirea lor e o decizie separată a proprietarului), lipsește vreun obiect al migrării, există obiecte izo_dosar_ / fn_izo_dosar_ în
--   plus, garda E4b nu e cea revizuită, porțile Izometrie nu sunt verzi.
-- Nu atinge fn_izo_suduri_garda / fn_izo_suduri_marcheaza / RPC-urile de teren (migrarea nu le-a atins).
DO $pre$
DECLARE v_plafon text; v_n bigint;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270117a_izometrie_suduri_dosar_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270117a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN RAISE EXCEPTION '20270117a revenire: necesita READ COMMITTED'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270117a revenire: PLAFON_TRANZACTIE lipsa (cerut 2000/session: livrare_migrare.sh --plafon-tranzactie-ms 2000)';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  -- porțile Izometrie verzi ÎNAINTEA oricărei verificări care numește obiecte izo (PORTI_REGULA, PRE)
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270117a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
  -- starea EXACTĂ pusă de migrare (obiecte, proprietari, DEFINER, trigger-e, politici, coloane), nimic în plus
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
        AND c.relname IN ('izo_dosar_importuri', 'izo_dosar_suduri', 'izo_dosar_istoric')) <> 3
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'izo\_dosar\_%' AND c.relkind IN ('r', 'v', 'm', 'p', 'f')) <> 3
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'izo\_dosar\_%' AND c.relkind = 'S') <> 3
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_izo\_dosar\_%') <> 5
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND pg_get_userbyid(p.proowner) = 'postgres' AND p.prosecdef = (p.proname IN ('fn_izo_dosar_plan', 'fn_izo_dosar_blocheaza'))
           AND p.oid IN (to_regprocedure('public.fn_izo_dosar_plan(bigint, bigint, jsonb)'), to_regprocedure('public.fn_izo_dosar_blocheaza(bigint, bigint)'),
                         to_regprocedure('public.fn_izo_dosar_garda()'), to_regprocedure('public.fn_izo_dosar_imuabil()'), to_regprocedure('public.fn_izo_sudura_sursa(text)'))) <> 5
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_izo_dosar_aplica(bigint, bigint, text, jsonb, text, text)')
                      AND pg_get_userbyid(p.proowner) = 'izo_montaj_writer' AND p.prosecdef)
     OR (SELECT count(*) FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'izo_suduri'
           AND i.column_name IN ('sursa', 'dosar_import_id')) <> 2
     OR EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name IN ('izo_suduri', 'izo_dosar_suduri') AND i.column_name = 'km_m')
     -- numărul remedierii (coloana + CHECK-ul exact), cum l-a pus migrarea
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'izo_dosar_suduri' AND i.column_name = 'remediere' AND i.data_type = 'smallint' AND i.is_nullable = 'NO')
     -- (to_regclass, nu ::regclass: pe o bază fără tabel castul ar arunca în loc să lase refuzul curat „starea nu e cea pusa de migrare”;
     --  parantezele deparsate se păstrează — fără ele o grupare greșită ar trece drept aceeași constrângere, Jakarinos r7 P2)
     OR (SELECT regexp_replace(pg_get_constraintdef(k.oid), '[[:space:]]', '', 'g') FROM pg_constraint k
          WHERE k.conrelid = to_regclass('public.izo_dosar_suduri') AND k.conname = 'izo_dosar_suduri_remediere_ck' AND k.contype = 'c')
        IS DISTINCT FROM 'CHECK(((remediere>=0)AND(remediere<=9)AND(refacuta=(remediere>0))))'
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.izo_suduri'::regclass
           AND k.conname IN ('izo_suduri_sursa_ck', 'izo_suduri_dosar_import_fk', 'izo_suduri_dosar_ck')) <> 3
     OR NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.izo_suduri'::regclass AND g.tgname = 'a1_izo_suduri_dosar'
                      AND g.tgfoid = to_regprocedure('public.fn_izo_dosar_garda()'))
     OR (SELECT count(*) FROM pg_trigger g WHERE g.tgname IN ('a0_izo_dosar_imuabil', 'a0_izo_dosar_truncate') AND g.tgfoid = to_regprocedure('public.fn_izo_dosar_imuabil()')) <> 6
     OR (SELECT count(*) FROM pg_policy p WHERE p.polname LIKE 'izo\_dosar\_%') <> 11
     OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'public.izo_suduri'::regclass AND p.polname = 'izo_montaj_suduri_ins') <> 1
     OR (SELECT count(*) FROM information_schema.column_privileges g WHERE g.table_schema = 'public' AND g.table_name = 'izo_suduri'
           AND g.grantee = 'izo_montaj_writer' AND g.privilege_type = 'INSERT') <> 17
     OR to_regclass('public.izo_suduri_dosar_import_ix') IS NULL THEN
    RAISE EXCEPTION '20270117a revenire: starea nu e cea pusa de migrare (obiecte lipsa sau in plus); nimic schimbat';
  END IF;
  -- garda E4b e cea revizuită (migrarea n-a atins-o; o altă stare = altă analiză)
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) || '|' || pg_get_userbyid(p.proowner) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_izo_suduri_garda()'))
       IS DISTINCT FROM '550de127621b88860387016a2637171f|izo_montaj_writer' THEN
    RAISE EXCEPTION '20270117a revenire: garda E4b nu e cea revizuita';
  END IF;
  -- nimic străin nu depinde de funcțiile / coloanele migrării (în afara obiectelor ei)
  IF EXISTS (SELECT 1 FROM pg_depend d JOIN pg_proc p ON p.oid = d.refobjid AND d.refclassid = 'pg_proc'::regclass
              WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_izo\_dosar\_%' OR p.proname = 'fn_izo_sudura_sursa')
                AND d.deptype = 'n' AND d.classid NOT IN ('pg_constraint'::regclass, 'pg_trigger'::regclass, 'pg_policy'::regclass)) THEN
    RAISE EXCEPTION '20270117a revenire: un obiect strain depinde de functiile migrarii';
  END IF;
  -- L14: lock ÎNAINTEA verificării „fără date” (ordinea RPC-ului de aplicare: izo_suduri, apoi tabelele dosar); ocupat = refuz (NOWAIT)
  LOCK TABLE public.izo_suduri, public.izo_dosar_importuri, public.izo_dosar_suduri, public.izo_dosar_istoric IN ACCESS EXCLUSIVE MODE NOWAIT;
  SELECT (SELECT count(*) FROM public.izo_suduri WHERE sursa IS NOT NULL OR dosar_import_id IS NOT NULL OR declaratie_id IS NULL OR data_sudura IS NULL)
       + (SELECT count(*) FROM public.izo_dosar_importuri) + (SELECT count(*) FROM public.izo_dosar_suduri) + (SELECT count(*) FROM public.izo_dosar_istoric) INTO v_n;
  IF v_n > 0 THEN RAISE EXCEPTION '20270117a revenire: exista % randuri din importul din dosar (suduri dosar / importuri / istoric); revenirea nu sterge date (decizie separata)', v_n; END IF;
END $pre$;

DROP TRIGGER a1_izo_suduri_dosar ON public.izo_suduri;
DROP POLICY izo_montaj_suduri_ins ON public.izo_suduri;
-- drepturile date pe COLOANE (un REVOKE pe tabel nu le-ar atinge): cele 15 coloane vechi explicit, cele 2 noi dispar cu coloanele
REVOKE INSERT (proiect_id, tronson_id, nr, sufix, tip_sudura, stare, declaratie_id, executant, poanson, data_sudura, tranzitie_perete, tranzitie_confirmata_de,
               tranzitie_confirmata_la, tranzitie_confirmata_motiv, server_ver, sursa, dosar_import_id) ON public.izo_suduri FROM izo_montaj_writer;
REVOKE UPDATE (poanson, data_sudura, dosar_import_id) ON public.izo_suduri FROM izo_montaj_writer;
DROP INDEX public.izo_suduri_dosar_import_ix;
ALTER TABLE public.izo_suduri DROP CONSTRAINT izo_suduri_dosar_ck;
ALTER TABLE public.izo_suduri DROP COLUMN sursa, DROP COLUMN dosar_import_id;
ALTER TABLE public.izo_suduri ALTER COLUMN declaratie_id SET NOT NULL;
ALTER TABLE public.izo_suduri ALTER COLUMN data_sudura SET NOT NULL;
DROP FUNCTION public.fn_izo_dosar_aplica(bigint, bigint, text, jsonb, text, text);
DROP FUNCTION public.fn_izo_dosar_blocheaza(bigint, bigint);
DROP FUNCTION public.fn_izo_dosar_plan(bigint, bigint, jsonb);
DROP TABLE public.izo_dosar_istoric;
DROP TABLE public.izo_dosar_suduri;
DROP TABLE public.izo_dosar_importuri;
DROP FUNCTION public.fn_izo_dosar_garda();
DROP FUNCTION public.fn_izo_dosar_imuabil();
DROP FUNCTION public.fn_izo_sudura_sursa(text);

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'izo\_dosar\_%')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_izo\_dosar\_%' OR p.proname = 'fn_izo_sudura_sursa'))
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polname LIKE 'izo\_dosar\_%' OR p.polname = 'izo_montaj_suduri_ins')
     OR EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgname IN ('a1_izo_suduri_dosar', 'a0_izo_dosar_imuabil', 'a0_izo_dosar_truncate'))
     OR EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'izo_suduri' AND i.column_name IN ('sursa', 'dosar_import_id'))
     OR EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'izo_suduri' AND i.column_name IN ('declaratie_id', 'data_sudura') AND i.is_nullable = 'YES')
     OR has_table_privilege('izo_montaj_writer', 'public.izo_suduri', 'INSERT')
     OR EXISTS (SELECT 1 FROM information_schema.column_privileges g WHERE g.table_schema = 'public' AND g.table_name = 'izo_suduri' AND g.grantee = 'izo_montaj_writer'
                  AND (g.privilege_type = 'INSERT' OR (g.privilege_type = 'UPDATE' AND g.column_name IN ('poanson', 'data_sudura')))) THEN
    RAISE EXCEPTION '20270117a revenire post: au ramas obiecte / drepturi';
  END IF;
  -- garda E4b și trigger-ul ei neatinse
  IF NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.izo_suduri'::regclass AND g.tgname = 'a0_izo_suduri_proiectie' AND g.tgenabled = 'A') THEN
    RAISE EXCEPTION '20270117a revenire post: garda E4b lipseste';
  END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (docs/izometrie/PORTI_REGULA.md: revenirea urmează aceeași formă)
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270117a revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270117a_izometrie_suduri_dosar_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270117a revenire: garda final invalida';
  END IF;
END $post$;
