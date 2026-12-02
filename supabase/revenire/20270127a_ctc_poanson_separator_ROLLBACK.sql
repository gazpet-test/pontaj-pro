-- Revenire 20270127a_ctc_poanson_separator. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Repune EXACT starea 20270126a a celor două funcții: corpurile VERBATIM din 20270126a (fn_ctc_sudare_optiuni cu 'poanson_separatori' = '[/,+[:space:]]+',
--   fn_ctc_poansoane_parseaza cu btrim E'/,+ \t\r\n') și comentariul desfacerii din 20270126a; atributele și drepturile nu se schimbă (CREATE OR REPLACE).
--   După revenire, o celulă cu „;” iese din nou „necunoscută” (NULL) la citire.
-- Date: migrarea nu a scris nimic, deci revenirea nu are ce pierde. Sudorii confirmați de CTC între timp pe o sudură cu „;” rămân valabili: legătura lor e
--   spre registrul poansoanelor (ctc_poansoane), nu spre celula din schemă; doar propunerea din poanson (calculată la citire) dispare pentru acea celulă.
-- Starea EXACTĂ a migrării e verificată înainte (corpurile 20270127a + atributele + drepturile + comentariile + închiderea / consumatorii revizuiți, același
--   bloc CONSUMATORI ca migrarea); altă stare = refuz, nimic schimbat.
-- ORDINEA: această revenire ÎNAINTEA revenirii 20270126a (aceea refuză cât timp corpurile sunt cele din 20270127a). Ecranul nu cere ordine (citește
--   separatoarele din fn_ctc_sudare_optiuni()).
-- IZO_PORTI: neatins — doar două funcții fn_ctc_ INVOKER, fără SQL dinamic, fără apeluri fn_izo_* (numele porții e doar text comparat în excepția U&)
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270127a_ctc_poanson_separator_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270127120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: niciunul explicit (nicio relație schimbată, nicio verificare pe date). Probe: scripts/pglite/test_ctc_poanson_separator_local.mjs.
DO $pre$
DECLARE v_plafon text; v_rau text; v_inch oid[]; v_nou oid[]; v_re text; v_amp text; v_et constant text := '20270127a revenire';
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
  -- >>> CONSUMATORI (bloc identic în migrare și în revenire; review r1 P1-1 / P1-2)
  -- Funcțiile sunt IMMUTABLE și citite de CHECK-uri: nimic nu are voie să le fi „înghețat” rezultatul în afara căilor REVIZUITE. (1) ÎNCHIDEREA: cele
  -- două funcții + orice funcție (orice schemă) al cărei corp numește una din închidere (textual, \m…\M, FĂRĂ deosebire de majuscule — identificatorii necitați se normalizează, review r2 P1; un corp cu U&"…" intră mereu, fail-closed; tranzitiv, cel mult 40) sau depinde de ea în pg_depend
  -- (corpuri BEGIN ATOMIC). Excepția U& (runda 2, preview-ul producției 02.12): un corp REVIZUIT, fixat pe semnătură + amprentă, în care U&" e doar text — azi
  -- public.fn_izo_porti_lipsa() (poarta Izometriei, 20261230a: U&" apare doar ca TEXT, într-un comentariu și în literalul regex cu care poarta caută ea
  -- însăși U&" în alte corpuri; corpul nu numește listele / desfacerea). Fără excepție, el și
  -- cei 65 care îl cheamă tranzitiv (porțile / RPC-urile Izometriei, accesul Execuției) intrau în închidere (76 > 40). Corpul lui schimbat sau orice alt corp
  -- cu U&" = intră în închidere, ca înainte (refuz). Închiderea revizuită (20270126a) = EXACT 8 RPC-uri S9a, fixate pe semnătură + amprenta corpului; pe
  -- producția din 02.12 închiderea calculată așa = aceleași 8 (aceeași amprentă). (2) CONSUMATORII persistenți
  -- (orice obiect din pg_depend în afara funcțiilor: CHECK, index, expresie, coloană generată / implicită, view, politică, trigger, statistici, partiționare)
  -- ai ÎNCHIDERII = EXACT cele 9 CHECK-uri S9a, fixate pe tabel + nume + amprenta definiției (citesc doar chei neschimbate, verificat în postcondiție).
  -- Orice altceva = refuz. Limita (declarată): un corp care construiește numele dinamic (EXECUTE pe text concatenat) nu intră în închiderea textuală.
  v_inch := ARRAY[to_regprocedure('public.fn_ctc_sudare_optiuni()'), to_regprocedure('public.fn_ctc_poansoane_parseaza(text)')];
  IF array_position(v_inch, NULL) IS NOT NULL THEN RAISE EXCEPTION '%: functiile S9a lipsesc', v_et; END IF;
  LOOP
    SELECT '\m(' || string_agg(DISTINCT regexp_replace(q.proname::text, '([^A-Za-z0-9_])', '\\\1', 'g'), '|') || ')\M' INTO v_re FROM pg_proc q WHERE q.oid = ANY (v_inch);
    SELECT array_agg(p.oid) INTO v_nou FROM pg_proc p
     WHERE p.oid <> ALL (v_inch)
       AND (p.prosrc ~* v_re
            OR (p.prosrc ~* 'U&"' AND p.pronamespace::regnamespace::text || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')=' || md5(replace(p.prosrc, chr(13), ''))
                                      NOT IN ('public.fn_izo_porti_lipsa()=23da4c3c9e4639f3600197f3d7b88977'))
            OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid
                                          AND d.refclassid = 'pg_proc'::regclass AND d.refobjid = ANY (v_inch)));
    EXIT WHEN v_nou IS NULL;
    v_inch := v_inch || v_nou;
    IF cardinality(v_inch) > 40 THEN RAISE EXCEPTION '%: inchiderea depaseste 40 de functii (revizuit: 10); nimic schimbat', v_et; END IF;
  END LOOP;
  SELECT count(*) || ':' || md5(string_agg(x.s, ',' ORDER BY x.s COLLATE "C")) INTO v_amp FROM (
    SELECT p.pronamespace::regnamespace::text || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')=' || md5(replace(p.prosrc, chr(13), '')) AS s
      FROM pg_proc p WHERE p.oid = ANY (v_inch) AND p.oid NOT IN (to_regprocedure('public.fn_ctc_sudare_optiuni()'), to_regprocedure('public.fn_ctc_poansoane_parseaza(text)'))) x;
  IF v_amp IS DISTINCT FROM '8:17d31863da19447ba6d4d5382c2da967' THEN
    RAISE EXCEPTION '%: inchiderea functiilor care cheama listele / desfacerea nu e cea revizuita (8 RPC-uri S9a): % = %; nimic schimbat', v_et, v_amp,
      (SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text COLLATE "C") FROM pg_proc p WHERE p.oid = ANY (v_inch));
  END IF;
  SELECT count(*) || ':' || md5(coalesce(string_agg(x.s, ',' ORDER BY x.s COLLATE "C"), '')) INTO v_amp FROM (
    SELECT CASE WHEN d.classid = 'pg_constraint'::regclass
                THEN coalesce((SELECT n.nspname || '.' || c.relname || '.' || k.conname || '=' || k.contype::text || ':' || md5(pg_get_constraintdef(k.oid))
                                 FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE k.oid = d.objid), 'constrangere:' || d.objid)
                ELSE d.classid::regclass::text || ':' || d.objid || ':' || d.objsubid END || '>' || d.refobjid::regproc::text || ':' || d.deptype::text AS s
      FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass AND d.refobjid = ANY (v_inch) AND d.classid <> 'pg_proc'::regclass) x;
  IF v_amp IS DISTINCT FROM '9:dea4f270e8440d84507cde53f9c5b9d1' THEN
    RAISE EXCEPTION '%: consumatorii persistenti ai functiilor IMMUTABLE nu sunt cei revizuiti (EXACT cele 9 CHECK-uri S9a): % = %; nimic schimbat', v_et, v_amp,
      (SELECT string_agg(pg_describe_object(d.classid, d.objid, d.objsubid), '; ' ORDER BY 1) FROM pg_depend d
        WHERE d.refclassid = 'pg_proc'::regclass AND d.refobjid = ANY (v_inch) AND d.classid <> 'pg_proc'::regclass);
  END IF;
  -- <<< CONSUMATORI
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
