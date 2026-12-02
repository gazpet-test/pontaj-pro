-- Revenire 20270127a_ctc_poanson_separator. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Repune EXACT starea 20270126a a celor două funcții: corpurile VERBATIM din 20270126a (fn_ctc_sudare_optiuni cu 'poanson_separatori' = '[/,+[:space:]]+',
--   fn_ctc_poansoane_parseaza cu btrim E'/,+ \t\r\n') și comentariul desfacerii din 20270126a; atributele și drepturile nu se schimbă (CREATE OR REPLACE).
--   După revenire, o celulă cu „;” iese din nou „necunoscută” (NULL) la citire.
-- Date: migrarea nu a scris nimic, deci revenirea nu are ce pierde. Sudorii confirmați de CTC între timp pe o sudură cu „;” rămân valabili: legătura lor e
--   spre registrul poansoanelor (ctc_poansoane), nu spre celula din schemă; doar propunerea din poanson (calculată la citire) dispare pentru acea celulă.
-- Starea EXACTĂ a migrării e verificată înainte (corpurile 20270127a + atributele + drepturile + comentariile); altă stare = refuz, nimic schimbat.
-- ORDINEA: această revenire ÎNAINTEA revenirii 20270126a (aceea refuză cât timp corpurile sunt cele din 20270127a). Ecranul nu cere ordine (citește
--   separatoarele din fn_ctc_sudare_optiuni()).
-- IZO_PORTI: neatins — doar două funcții fn_ctc_ INVOKER, fără SQL dinamic, fără fn_izo_*
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270127a_ctc_poanson_separator_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270127120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: niciunul explicit (nicio relație schimbată, nicio verificare pe date). Probe: scripts/pglite/test_ctc_poanson_separator_local.mjs.
DO $pre$
DECLARE v_plafon text; v_rau text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270127a_ctc_poanson_separator_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270127a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270127a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270127a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270127a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270127a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  -- starea EXACTĂ a migrării: corpurile 20270127a, atributele și drepturile 20270126a, comentariile
  SELECT string_agg(a.semnatura, ', ') INTO v_rau FROM (VALUES
      ('public.fn_ctc_sudare_optiuni()', '885a6bbdc49d92f9c8a2f4810e80ce02', 'jsonb', 'aae0d225238b379c98305953fafa5f6d'),
      ('public.fn_ctc_poansoane_parseaza(text)', 'bba9e7957ce7de6e7440f62079e50ee1', 'text[]', '12c517cf9cd6cce37a1ad8d6308c4ff7')) a(semnatura, amprenta, intoarce, comentariu)
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
   WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM 'sql' OR p.prokind IS DISTINCT FROM 'f'
      OR p.prosecdef OR p.provolatile IS DISTINCT FROM 'i' OR p.proparallel IS DISTINCT FROM 's' OR p.proisstrict OR p.proleakproof
      OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
      OR pg_get_function_result(p.oid) IS DISTINCT FROM a.intoarce
      OR md5(coalesce(obj_description(p.oid, 'pg_proc'), '')) IS DISTINCT FROM a.comentariu
      OR (SELECT string_agg(x.d, ', ' ORDER BY x.d COLLATE "C") FROM (
            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
              FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) x) IS DISTINCT FROM 'authenticated:EXECUTE, postgres:EXECUTE';
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270127a revenire: starea nu e cea din 20270127a (corp / atribute / drepturi / comentariu): %; nimic schimbat', v_rau;
  END IF;
  -- aceleași dependențe permise ca la migrare (CHECK-urile S9a fără separatoare): nimic nu a „înghețat” rezultatul între timp
  SELECT string_agg(pg_describe_object(d.classid, d.objid, d.objsubid), '; ') INTO v_rau FROM pg_depend d
   WHERE d.refclassid = 'pg_proc'::regclass
     AND d.refobjid IN (to_regprocedure('public.fn_ctc_sudare_optiuni()'), to_regprocedure('public.fn_ctc_poansoane_parseaza(text)'))
     AND NOT (d.classid = 'pg_constraint'::regclass AND EXISTS (
               SELECT 1 FROM pg_constraint k WHERE k.oid = d.objid AND k.contype = 'c'
                  AND k.conrelid IN ('public.ctc_proceduri_sudare'::regclass, 'public.ctc_poansoane'::regclass, 'public.ctc_autorizatii_domeniu'::regclass,
                                     'public.ctc_sudura_executii'::regclass, 'public.ctc_sudare_intentii'::regclass)
                  AND pg_get_constraintdef(k.oid) !~ 'poanson_separatori|fn_ctc_poansoane_parseaza'));
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270127a revenire: alte obiecte depind de functiile IMMUTABLE: %; nimic schimbat', v_rau;
  END IF;
  PERFORM set_config('gazpet.s9apv_nr_fn_ctc', (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%')::text, true);
END $pre$;

-- corpurile 20270126a, VERBATIM
CREATE OR REPLACE FUNCTION public.fn_ctc_sudare_optiuni() RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT jsonb_build_object(
    'tipuri_procedura', jsonb_build_array('wps', 'wpqr'),
    'procedee', jsonb_build_array('111', '114', '121', '131', '135', '136', '138', '141', '142', '15', '311'),
    'material_grupe', jsonb_build_array('1.1', '1.2', '1.3', '1.4', '2.1', '2.2', '3.1', '3.2', '3.3', '4.1', '4.2', '5.1', '5.2', '5.3', '5.4',
                                        '6.1', '6.2', '6.3', '6.4', '7.1', '7.2', '7.3', '8.1', '8.2', '8.3', '9.1', '9.2', '9.3', '10.1', '10.2', '11.1', '11.2', '11.3'),
    'pozitii', jsonb_build_array('PA', 'PB', 'PC', 'PD', 'PE', 'PF', 'PG', 'PH', 'PJ', 'H-L045', 'J-L045'),
    'tip_imbinare', jsonb_build_array('BW', 'FW'),
    'poanson_re', '^[A-Z0-9][A-Z0-9.-]{0,19}$',
    'poanson_separatori', '[/,+[:space:]]+',
    'roluri', jsonb_build_array('ctc', 'sef_santier', 'rte', 'rts', 'diriginte', 'proiectant', 'isc', 'examinator_vt', 'controlor', 'subcontractor'),
    'roluri_hr', jsonb_build_object('rte', jsonb_build_array('RTE', 'RTE_MEC'), 'rts', jsonb_build_array('RTS'), 'sef_santier', jsonb_build_array('SEF_SANTIER')),
    'roluri_rubrica', jsonb_build_array('ctc'),
    'roluri_fara_sursa', jsonb_build_array('diriginte', 'proiectant', 'isc', 'examinator_vt', 'controlor', 'subcontractor'),
    'hr_stari_efect', jsonb_build_array('emisa', 'semnata', 'inlocuita', 'revocata'),
    'rezultate', jsonb_build_array('trecut', 'neconcordanta', 'necunoscut'),
    'remediere_max', 9,
    'operatii', jsonb_build_array('procedura_adauga', 'procedura_scan', 'procedura_retrage', 'poanson_adauga', 'poanson_inchide', 'poanson_retrage',
                                  'domeniu_confirma', 'executie_salveaza', 'executie_retrage', 'sudor_adauga', 'sudor_retrage'))
$f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_poansoane_parseaza(p_celula text) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  WITH o AS (SELECT public.fn_ctc_sudare_optiuni() AS j),
       c AS (SELECT btrim(upper(coalesce(p_celula, '')), E'/,+ \t\r\n') AS t),
       f AS (SELECT v FROM c, o, regexp_split_to_table(c.t, o.j ->> 'poanson_separatori') AS v WHERE c.t <> '')
  SELECT CASE WHEN (SELECT t FROM c) = '' THEN NULL
              WHEN EXISTS (SELECT 1 FROM f, o WHERE f.v !~ (o.j ->> 'poanson_re')) THEN NULL
              ELSE ARRAY(SELECT DISTINCT f.v FROM f ORDER BY f.v) END
$f$;
COMMENT ON FUNCTION public.fn_ctc_poansoane_parseaza(text) IS 'CTC (S9a): celula de poanson din schemă → codurile (separatoare „/”, „,”, „+”, spațiu); un fragment fără forma unui cod = NULL (necunoscut, textul brut rămâne). 20270126a.';

DO $post$
DECLARE v_rau text;
BEGIN
  -- starea 20270126a: corpurile + atributele + drepturile + comentariile (aceleași valori ca în detaliul revenirii 20270126a)
  SELECT string_agg(a.semnatura, ', ') INTO v_rau FROM (VALUES
      ('public.fn_ctc_sudare_optiuni()', '7c5544a407e0c1d32ca97665f3cb8021', 'jsonb', 'aae0d225238b379c98305953fafa5f6d'),
      ('public.fn_ctc_poansoane_parseaza(text)', 'f4b722df5df6d79d56875fe6316805e8', 'text[]', '2bfa58bed419c3b44096b2c9bd2b2409')) a(semnatura, amprenta, intoarce, comentariu)
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
   WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM 'sql' OR p.prokind IS DISTINCT FROM 'f'
      OR p.prosecdef OR p.provolatile IS DISTINCT FROM 'i' OR p.proparallel IS DISTINCT FROM 's' OR p.proisstrict OR p.proleakproof
      OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
      OR pg_get_function_result(p.oid) IS DISTINCT FROM a.intoarce
      OR md5(coalesce(obj_description(p.oid, 'pg_proc'), '')) IS DISTINCT FROM a.comentariu
      OR (SELECT string_agg(x.d, ', ' ORDER BY x.d COLLATE "C") FROM (
            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
              FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) x) IS DISTINCT FROM 'authenticated:EXECUTE, postgres:EXECUTE';
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270127a revenire post: functiile nu au revenit la 20270126a: %', v_rau;
  END IF;
  IF public.fn_ctc_sudare_optiuni() ->> 'poanson_separatori' IS DISTINCT FROM '[/,+[:space:]]+'
     OR md5(public.fn_ctc_sudare_optiuni()::text) IS DISTINCT FROM '214ba0e2588f376d3c63298de0b201c1' THEN
    RAISE EXCEPTION '20270127a revenire post: listele S9a nu sunt cele din 20270126a';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%')::text IS DISTINCT FROM current_setting('gazpet.s9apv_nr_fn_ctc', true) THEN
    RAISE EXCEPTION '20270127a revenire post: numarul functiilor fn_ctc_ s-a schimbat';
  END IF;
  IF public.fn_ctc_poansoane_parseaza('PAA;WGP') IS NOT NULL OR public.fn_ctc_poansoane_parseaza('AB1;X9') IS NOT NULL
     OR public.fn_ctc_poansoane_parseaza('AB1/CD2') IS DISTINCT FROM ARRAY['AB1', 'CD2'] OR public.fn_ctc_poansoane_parseaza('/AB1/') IS DISTINCT FROM ARRAY['AB1'] THEN
    RAISE EXCEPTION '20270127a revenire post: desfacerea nu e cea din 20270126a';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270127a_ctc_poanson_separator_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270127a revenire: garda final invalida';
  END IF;
END $post$;
