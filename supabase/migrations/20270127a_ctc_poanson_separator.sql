-- Version 20270127120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   PLAFONUL STANDARD (5000 ms): migrarea schimbă doar corpurile a două funcții SQL mici + citește o dată izo_suduri (preflight-ul de mai jos);
--   timpul e dominat de cele două calcule ale amprentei globale L15 v2 (~1,2–1,4 s fiecare pe producție, docs/LIVRARE_L15_V2.md §9). Dacă proba cu
--   ROLLBACK pe producție trece de 5000 ms, se trece pe plafonul extins ca la 20270126a (antet + garda din $pre$), nu se ocolește.
--   supabase/migrations/20270127a_ctc_poanson_separator.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al runnerului
--   în aceeași tranzacție, migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă
--   (scripts/livrare_l15_manifest.sh --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai runnerului):
--   supabase/tests/20270127a_ctc_poanson_separator.l15.obiecte.tsv. Preview pe producție (doar citire): supabase/tests/20270127a_ctc_poanson_separator_preview.sql.
--   Dry-run pe clonă după aplicare (ROLLBACK): supabase/tests/20270127a_ctc_poanson_separator_dryrun.sql. Proba locală: scripts/pglite/test_ctc_poanson_separator_local.mjs.
-- 20270127a_ctc_poanson_separator — CTC S9a+: „;” devine separator de poanson (decizia owner-ului din 02.12.2026, docs/ctc/S9A_WPS_SUDORI.md §6):
--   în celula de poanson din schemă „;” separă codurile, ca „/”, „,”, „+” și spațiul („PAA;WGP” = două poansoane). Azi asemenea celule ies „necunoscut”.
-- Ce face (NUMAI asta):
--   1. fn_ctc_sudare_optiuni(): cheia 'poanson_separatori' devine '[/,+;[:space:]]+' (azi '[/,+[:space:]]+'); TOATE celelalte chei rămân identice
--      (postcondiție: amprenta jsonb fără această cheie = cea de azi). Comentariul funcției (generic) rămâne neschimbat.
--   2. fn_ctc_poansoane_parseaza(text): separatoarele ignorate la capetele celulei primesc „;” (btrim E'/,+ \t\r\n' → E'/,+; \t\r\n'); împărțirea folosește
--      deja cheia de la pasul 1. Comentariul funcției spune noile separatoare.
--   Ambele: CREATE OR REPLACE cu aceeași semnătură, același tip întors, SQL, IMMUTABLE, PARALLEL SAFE, INVOKER, SET search_path = public, pg_temp;
--   proprietarul și drepturile (EXECUTE doar authenticated) rămân cele din 20270126a (CREATE OR REPLACE le păstrează; postcondiția le verifică exact).
-- Efectul: o celulă care NU conține „;” se desface exact ca azi (seturile de separatoare diferă doar prin „;”; preflight-ul o dovedește și pe datele
--   live din izo_suduri, sub aceeași fotografie); o celulă cu „;” care azi era NULL (necunoscută) se desface acum, dacă fiecare fragment are forma unui cod
--   ('PAA;WGP' → {PAA,WGP}, 'PAA; WGP' → 2, 'PAA;;WGP' → 2, ';PAA;' → {PAA}); un fragment invalid lasă în continuare TOATĂ celula necunoscută ('AB1;?').
--   Nimic nu e scris în tabele: rezultatul desfacerii nu e stocat nicăieri (îl calculează la citire fn_ctc_sudori_propune); CTC confirmă sudorii tot prin
--   RPC. CHECK-urile tabelelor S9a care cheamă fn_ctc_sudare_optiuni() citesc alte chei (neschimbate; dovedit mai sus), deci rândurile existente rămân valide.
-- Siguranța funcțiilor IMMUTABLE schimbate (review r1 P1-1 / P1-2): $pre$ calculează ÎNCHIDEREA textuală tranzitivă a funcțiilor care le cheamă (orice
--   schemă) și cere EXACT căile revizuite: 8 RPC-uri S9a (semnătură + amprenta corpului) și, drept consumatori persistenți ai închiderii, EXACT cele 9
--   CHECK-uri S9a (tabel + nume + amprenta definiției). Un CHECK nou, un index / o coloană generată / un view / o politică / un trigger / statistici pe
--   oricare funcție din închidere (direct sau printr-un wrapper) = refuz. Limita declarată: numele construit dinamic într-un EXECUTE nu e văzut.
--   Runda 2 (preview-ul producției 02.12: închiderea trecea de 40): un corp cu U&" intră fail-closed în închidere, CU EXCEPȚIA corpului revizuit al porții
--   public.fn_izo_porti_lipsa() (U&" doar ca text: comentariu + regex-ul porții), fixat pe semnătură + amprentă; fără ea închiderea producției = EXACT cele 8 RPC-uri S9a.
-- Fără lock-uri puternice: nicio relație existentă schimbată (doar corpurile din pg_proc); izo_suduri doar citit. Momentul declarat pentru diagnosticul
--   runnerului = începutul schimbărilor.
-- IZO_PORTI: neatins — doar două funcții fn_ctc_ INVOKER, fără SQL dinamic, fără apeluri fn_izo_* (numele porții e doar text comparat în excepția U&); izo_suduri doar citit în preflight
-- Ordinea: DUPĂ 20270126a (aplicată pe producție 02.12.2026; cerută în $pre$ prin amprentele corpurilor). Ecranul (fila „WPS și sudori”) citește
--   separatoarele din fn_ctc_sudare_optiuni(), deci textul de ajutor e corect înainte și după migrare (PR-ul de cod se poate face merge oricând).
-- Revenire: supabase/revenire/20270127a_ctc_poanson_separator_ROLLBACK.sql (repune corpurile și comentariul de azi VERBATIM). Revenirea 20270126a
--   refuză cât timp 20270127a e aplicată (amprentele celor două corpuri diferă): ordinea revenirilor = 20270127a, apoi 20270126a.
DO $pre$
DECLARE v_plafon text; v_n bigint; v_m bigint; v_rau text; v_inch oid[]; v_nou oid[]; v_re text; v_amp text; v_et constant text := '20270127a';
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270127a_ctc_poanson_separator:' || txid_current() THEN
    RAISE EXCEPTION '20270127a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270127a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270127a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270127a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270127a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270122a / 20270123a / 20270126a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270127a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.izo_suduri') IS NULL OR to_regclass('public.ctc_poansoane') IS NULL
     OR to_regprocedure('public.fn_ctc_sudori_propune(bigint, bigint, bigint, integer)') IS NULL THEN
    RAISE EXCEPTION '20270127a: 20270126a (S9a) nu e aplicata (izo_suduri / ctc_poansoane / fn_ctc_sudori_propune lipsesc); nimic schimbat';
  END IF;
  -- cele două funcții = EXACT 20270126a: corpul (md5 pe prosrc fără CR), limbaj, INVOKER, IMMUTABLE, PARALLEL SAFE, nestrict, neleakproof, calea,
  -- proprietarul, tipul întors, drepturile EXACTE; corpul nou deja prezent = reaplicare
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.fn_ctc_sudare_optiuni()'), to_regprocedure('public.fn_ctc_poansoane_parseaza(text)'))
               AND md5(replace(p.prosrc, chr(13), '')) IN ('885a6bbdc49d92f9c8a2f4810e80ce02', 'bba9e7957ce7de6e7440f62079e50ee1')) THEN
    RAISE EXCEPTION '20270127a: corpurile noi exista deja (reaplicare); nimic schimbat';
  END IF;
  SELECT string_agg(a.semnatura, ', ') INTO v_rau FROM (VALUES
      ('public.fn_ctc_sudare_optiuni()', '7c5544a407e0c1d32ca97665f3cb8021', 'jsonb'),
      ('public.fn_ctc_poansoane_parseaza(text)', 'f4b722df5df6d79d56875fe6316805e8', 'text[]')) a(semnatura, amprenta, intoarce)
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
   WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM 'sql' OR p.prokind IS DISTINCT FROM 'f'
      OR p.prosecdef OR p.provolatile IS DISTINCT FROM 'i' OR p.proparallel IS DISTINCT FROM 's' OR p.proisstrict OR p.proleakproof
      OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
      OR pg_get_function_result(p.oid) IS DISTINCT FROM a.intoarce
      OR (SELECT string_agg(x.d, ', ' ORDER BY x.d COLLATE "C") FROM (
            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
              FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) x) IS DISTINCT FROM 'authenticated:EXECUTE, postgres:EXECUTE';
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270127a: functiile nu sunt cele din 20270126a (corp / limbaj / INVOKER / IMMUTABLE / PARALLEL SAFE / cale / proprietar / tip / drepturi): %; nimic schimbat', v_rau;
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
  -- L14, pe datele live (o singură instrucțiune = o fotografie): o celulă FĂRĂ „;” și orice celulă desfăcută azi se desfac cu regula nouă exact ca azi
  -- (funcția de azi față de regula nouă scrisă aici independent: separatoarele + capetele cu „;”). Altfel refuz, decizie umană.
  SELECT count(*) FILTER (WHERE (strpos(coalesce(s.poanson, ''), ';') = 0 OR public.fn_ctc_poansoane_parseaza(s.poanson) IS NOT NULL)
                            AND public.fn_ctc_poansoane_parseaza(s.poanson) IS DISTINCT FROM n.nou),
         count(*) FILTER (WHERE strpos(coalesce(s.poanson, ''), ';') > 0)
    INTO v_n, v_m
    FROM public.izo_suduri s
    CROSS JOIN LATERAL (SELECT btrim(upper(coalesce(s.poanson, '')), E'/,+; \t\r\n') AS t) c
    CROSS JOIN LATERAL (SELECT CASE WHEN c.t = '' THEN NULL
                                    WHEN EXISTS (SELECT 1 FROM regexp_split_to_table(c.t, '[/,+;[:space:]]+') v WHERE v !~ '^[A-Z0-9][A-Z0-9.-]{0,19}$') THEN NULL
                                    ELSE ARRAY(SELECT DISTINCT v FROM regexp_split_to_table(c.t, '[/,+;[:space:]]+') v ORDER BY v) END AS nou) n;
  IF v_n > 0 THEN
    RAISE EXCEPTION '20270127a: % celule de poanson (fara „;” sau desfacute azi) s-ar desface altfel decat azi; decizie umana inainte; nimic schimbat', v_n;
  END IF;
  PERFORM set_config('gazpet.s9apv_nr_fn_ctc', (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%')::text, true);
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270127a: % celule cu „;” in izo_suduri (desfacute la citire dupa migrare); celulele fara „;” neschimbate; inceputul schimbarilor la % ms de la BEGIN',
    v_m, round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $pre$;

-- ─── 1. Listele S9a: „;” intră în separatoarele poansonului (decizia owner-ului din 02.12.2026); restul cheilor = 20270126a, neschimbate ───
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
    'poanson_separatori', '[/,+;[:space:]]+',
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

-- ─── 2. Celula de poanson: „;” ignorat și la capetele celulei (ca „/”, „,”, „+”, spațiul); împărțirea = separatoarele de la pasul 1 ───
CREATE OR REPLACE FUNCTION public.fn_ctc_poansoane_parseaza(p_celula text) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  WITH o AS (SELECT public.fn_ctc_sudare_optiuni() AS j),
       c AS (SELECT btrim(upper(coalesce(p_celula, '')), E'/,+; \t\r\n') AS t),
       f AS (SELECT v FROM c, o, regexp_split_to_table(c.t, o.j ->> 'poanson_separatori') AS v WHERE c.t <> '')
  SELECT CASE WHEN (SELECT t FROM c) = '' THEN NULL
              WHEN EXISTS (SELECT 1 FROM f, o WHERE f.v !~ (o.j ->> 'poanson_re')) THEN NULL
              ELSE ARRAY(SELECT DISTINCT f.v FROM f ORDER BY f.v) END
$f$;
COMMENT ON FUNCTION public.fn_ctc_poansoane_parseaza(text) IS 'CTC (S9a): celula de poanson din schemă → codurile (separatoare „/”, „,”, „;”, „+”, spațiu); un fragment fără forma unui cod = NULL (necunoscut, textul brut rămâne). 20270126a; „;” din 20270127a.';

-- ─── 3. Postcondiții ───
DO $post$
DECLARE v_rau text;
BEGIN
  -- corpurile = textul acestei migrări; atributele și drepturile = cele din 20270126a (CREATE OR REPLACE nu le-a schimbat)
  SELECT string_agg(a.semnatura, ', ') INTO v_rau FROM (VALUES
      ('public.fn_ctc_sudare_optiuni()', '885a6bbdc49d92f9c8a2f4810e80ce02', 'jsonb'),
      ('public.fn_ctc_poansoane_parseaza(text)', 'bba9e7957ce7de6e7440f62079e50ee1', 'text[]')) a(semnatura, amprenta, intoarce)
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
   WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM 'sql' OR p.prokind IS DISTINCT FROM 'f'
      OR p.prosecdef OR p.provolatile IS DISTINCT FROM 'i' OR p.proparallel IS DISTINCT FROM 's' OR p.proisstrict OR p.proleakproof
      OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
      OR pg_get_function_result(p.oid) IS DISTINCT FROM a.intoarce
      OR (SELECT string_agg(x.d, ', ' ORDER BY x.d COLLATE "C") FROM (
            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
              FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) x) IS DISTINCT FROM 'authenticated:EXECUTE, postgres:EXECUTE';
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270127a post: functiile (corp / limbaj / INVOKER / IMMUTABLE / PARALLEL SAFE / cale / proprietar / tip / drepturi): %', v_rau;
  END IF;
  -- comentariile: al listelor neschimbat (20270126a), al desfacerii = cel nou
  IF md5(coalesce(obj_description(to_regprocedure('public.fn_ctc_sudare_optiuni()'), 'pg_proc'), '')) IS DISTINCT FROM 'aae0d225238b379c98305953fafa5f6d'
     OR md5(coalesce(obj_description(to_regprocedure('public.fn_ctc_poansoane_parseaza(text)'), 'pg_proc'), '')) IS DISTINCT FROM '12c517cf9cd6cce37a1ad8d6308c4ff7' THEN
    RAISE EXCEPTION '20270127a post: comentariile functiilor';
  END IF;
  -- listele: DOAR separatoarele schimbate (amprenta jsonb fără cheie = 20270126a); nicio funcție fn_ctc_ în plus / în minus
  IF public.fn_ctc_sudare_optiuni() ->> 'poanson_separatori' IS DISTINCT FROM '[/,+;[:space:]]+'
     OR md5((public.fn_ctc_sudare_optiuni() - 'poanson_separatori')::text) IS DISTINCT FROM 'dbe856f897871fe89356f43a2ca3063f' THEN
    RAISE EXCEPTION '20270127a post: listele S9a s-au schimbat in afara separatoarelor poansonului';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%')::text IS DISTINCT FROM current_setting('gazpet.s9apv_nr_fn_ctc', true) THEN
    RAISE EXCEPTION '20270127a post: numarul functiilor fn_ctc_ s-a schimbat';
  END IF;
  -- desfacerea: cazurile deciziei (cu „;”) + cazurile 20270126a, neschimbate
  IF public.fn_ctc_poansoane_parseaza('PAA;WGP') IS DISTINCT FROM ARRAY['PAA', 'WGP'] OR public.fn_ctc_poansoane_parseaza('PAA; WGP') IS DISTINCT FROM ARRAY['PAA', 'WGP']
     OR public.fn_ctc_poansoane_parseaza('PAA;;WGP') IS DISTINCT FROM ARRAY['PAA', 'WGP'] OR public.fn_ctc_poansoane_parseaza(';PAA;') IS DISTINCT FROM ARRAY['PAA']
     OR public.fn_ctc_poansoane_parseaza('wgp ; paa / PAA') IS DISTINCT FROM ARRAY['PAA', 'WGP'] OR public.fn_ctc_poansoane_parseaza('AB1;?') IS NOT NULL
     OR public.fn_ctc_poansoane_parseaza(';') IS NOT NULL OR public.fn_ctc_poansoane_parseaza(' ; / ') IS NOT NULL
     OR public.fn_ctc_poansoane_parseaza('AB1/CD2') IS DISTINCT FROM ARRAY['AB1', 'CD2'] OR public.fn_ctc_poansoane_parseaza(' ab1 + cd2 ') IS DISTINCT FROM ARRAY['AB1', 'CD2']
     OR public.fn_ctc_poansoane_parseaza('CD2, AB1 AB1') IS DISTINCT FROM ARRAY['AB1', 'CD2'] OR public.fn_ctc_poansoane_parseaza('/AB1/') IS DISTINCT FROM ARRAY['AB1']
     OR public.fn_ctc_poansoane_parseaza('AB1 / ?') IS NOT NULL OR public.fn_ctc_poansoane_parseaza('') IS NOT NULL OR public.fn_ctc_poansoane_parseaza(NULL) IS NOT NULL
     OR public.fn_ctc_poansoane_parseaza(' / ') IS NOT NULL OR public.fn_ctc_poansoane_parseaza('P-1.2') IS DISTINCT FROM ARRAY['P-1.2']
     OR public.fn_ctc_poansoane_parseaza(repeat('A', 21)) IS NOT NULL OR public.fn_ctc_poansoane_parseaza('-AB') IS NOT NULL THEN
    RAISE EXCEPTION '20270127a post: desfacerea celulei de poanson nu da rezultatele asteptate';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270127a_ctc_poanson_separator:' || txid_current() THEN
    RAISE EXCEPTION '20270127a: garda final invalida';
  END IF;
  RAISE NOTICE '20270127a: sfarsit la % ms de la BEGIN, fara lock-uri puternice (schimbarile tinute % ms)', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
