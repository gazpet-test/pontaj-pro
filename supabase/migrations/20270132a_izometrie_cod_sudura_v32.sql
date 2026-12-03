-- Version 20270132120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   PLAFONUL EXTINS (15000 ms, doar în fereastra 21:00–06:00 Europe/Bucharest, docs/LIVRARE_L15_V2.md §9): aceeași amprentă globală L15 v2 ca la
--   20270114a / 20270115b / 20270116a / 20270120a / 20270121a / 20270124a / 20270125a, a cărei probă cu ROLLBACK pe producție a depășit plafonul standard.
--   supabase/migrations/20270132a_izometrie_cod_sudura_v32.l15.tsv (manifestul îl generează coordonatorul pe clonă, docs/LIVRARE_L15_V2.md §5).
--   Numărul: 20270130a / 20270130b / 20270131a sunt ocupate pe branch-urile CTC → 20270132a (liber pe toate branch-urile origin, 03.12.2026).
-- ORDINEA pe producție: DUPĂ 20270125a și 20270128a. Starea cerută = producția din 03.12.2026 (după 15:28): 20270114a … 20270124a + 20270125a (v3.1)
--   + 20270126a + 20270127a + 20270128a (sud_impartiri + fn_sud_impartire_valida / _rezerva / _salveaza) + 20270129a aplicate. Aici: normalizatorul
--   trebuie să fie EXACT v3.1 (20270125a, amprenta ee4d7801…), cu atributele lui; EXACT 13 tabele sud_ (12 + sud_impartiri) și EXACT 30 de funcții
--   fn_sud_ (26 + fn_sud_drept_buletine din 20270121a, cu amprenta livrată 8c722a84… + cele 3 fn_sud_impartire_* din 20270128a, cu amprentele livrate);
--   obiectele 20270128a NU sunt atinse: amprenta lor (corpuri, atribute, ACL, RLS, politici, constrângeri, trigger-e) se ține minte în preflight și
--   postcondiția o cere identică. 20270122a / 20270123a / 20270126a / 20270127a / 20270129a (ctc_* / fn_ctc_*) NU sunt numărate de prefixele de aici
--   (sud\_%, fn\_sud\_%) și nu numesc nimic sud_ / fn_sud_; 20270122a se anunță.
-- 20270132a_izometrie_cod_sudura_v32 — Izometrie / CTC: normalizatorul codului de sudură v3.2 = SUDURA SUPLIMENTARĂ „/k” (decizia proprietarului
--   03.12.2026, varianta B). În Lot 1, pe T10, există suduri suplimentare NORMALE (nu remedieri, confirmat de inginerul CTC), numite pe buletine și pe
--   actele semnate „T10SW65/2”, „T10SW61/3”, „SW 65/2”. Numele rămâne exact ca pe acte (fără rescriere cu literă); forma va mai apărea (Lot 2).
--   * FORMA: „/k” intră în SUFIX, după serie și după traversare, înaintea restului: „T10SW65/2” → nr 65, sufix '#SW/2', cheie 'T10S65#SW/2', serie 'SW';
--     cu traversare: „TR10 TD14 SW65/2” → sufix '#SW@TD14/2', cheie 'T10S65#SW@TD14/2' (aceeași regulă de poziție ca litera din v3.1); seria S:
--     „T10S65/2” → sufix '/2'. Sufixul = ['#' + seria, dacă nu e S] + ['@TD' + n] + ['/' + k] + restul (BIS / NOU). Cheia e DISTINCTĂ de sudura de
--     bază (T10S65#SW) și de forma cu literă (T10S65#SWB). k = 1…99, scris fără zero în față; spațiile din jurul „/” nu contează („SW 65 / 2”).
--     Neambiguu: „/” urmat de cifră nu apare în nicio formă v1…v3.1 (acolo „/” e urmat de literă: „/A1”), iar k are doar cifre. Cheia se citește înapoi.
--     Remedierile R / R2…R9 rămân în afara cheii („SW65/2R2” → cheia T10S65#SW/2, remediere 2); BIS / NOU pe „/k” → inlocuieste 'T10S65#SW/2'.
--     Formele scurte (tronsonul din context, ca „SA1” în v3): „SW65/2”, „S65/2”, „TD14 SW65/2”; cheia canonică scurtă „S65#SW/2”. Fără serie („65/2”) = refuz.
--   * NEPOTRIVIT cu motiv explicit (nu se ghicește): k = 0 / cu zero în față / 3+ cifre / zecimal → 'suplimentara_numar'; „/” fără număr →
--     'suplimentara_fara_numar'; literă lângă „/k” (SW65A/2, SW65/2A, SW65BIS/2) → 'suplimentara_litera'; k mai mare decât numărul sudurii („SW65/66”,
--     care se poate citi și „65 și 66”) → 'suplimentara_ambigua'; alt cod cu „/<cifră>” (fără serie, „/2/3”) → 'suplimentara_format'. Motivele noi
--     înlocuiesc DOAR motivele v3.1 'format' / 'td_format' ale codurilor cu „/”; 'serie_ambigua' / 'localizare_ambigua' / 'td_*' rămân ca în v3.1.
--   * EXCEPȚIA DE COMPATIBILITATE (runda 4, acceptată explicit de coordonator 03.12.2026; docs/izometrie/COD_SUDURA_V32.md §Compatibilitate):
--     v3.2 = v3.1 EXACT pe orice cod fără „/”. Pe codurile CU „/” dar FĂRĂ „/<cifră>” („/” fără nicio cifră după el, nici după spații / semne:
--     regula brută '/[^A-Za-z0-9]*[0-9]' nu se potrivește) starea, cheia și toate celelalte câmpuri rămân cele v3.1; se schimbă DOAR motivul, și
--     numai pe textul gardat (ASCII tipăribil, spații simple) cu „/” la capăt („SW65/”, „T10SW65/”, „T10SW65 /”, „TR10 TD14 SW65/”), listă închisă:
--     'format' -> 'suplimentara_fara_numar' și 'td_format' -> 'suplimentara_fara_numar' (a doua = aceeași formă pe un cod cu traversare, unde
--     v3.1 dă 'td_format'). Starea rămâne 'nepotrivit', deci nicio sudură nu devine citită și nicio cheie nu se schimbă. Orice altă abatere
--     pică proba de paritate (scripts/pglite/test_ndt_import_cod_local.mjs, EXCEPTII_COMPAT).
--   * GRANIȚELE DE RÂND (runda 3): „/k” se citește DOAR pe un text brut ASCII tipăribil cu spații simple (^[ -~]*$, clasă explicită, nu \s); textul
--     cu tab / sfârșit de rând / NBSP / alt caracter non-ASCII și „/” urmat de cifră = 'suplimentara_format' („SW65⏎/2” nu devine T10S65#SW/2,
--     „SW65/2⏎R2” nu devine remedierea 2); fără „/<cifră>” motivul v3.1. Aceeași regulă în Python / JS (docs/izometrie/COD_SUDURA_V32.md).
--   * PARITATE: ramura nouă se încearcă DOAR unde v3.1 refuza (formele v1 / v2 / v3 / v3.1 întâi, cu exact regexurile de azi) → orice cod acceptat de
--     v3.1 dă EXACT aceeași ieșire jsonb; niciun câmp nou. Probat pe cazuri_cod_sql.json + 67500 de coduri generate (SQL / Python / JS,
--     scripts/pglite/test_ndt_import_cod_local.mjs).
-- Ce scrie: fn_sud_cod_normalizeaza CREATE OR REPLACE (aceeași semnătură, IMMUTABLE, INVOKER, ACL păstrat) + RE-NORMALIZAREA rândurilor din
--   sud_buletin_randuri care azi sunt 'nepotrivit' și la care v3.2 dă alte coloane derivate (din cod_raw + tronsonul buletinului, aceeași atribuire ca
--   fn_sud_buletin_confirma); NOTICE cu numărul exact al celor re-normalizate, separat: devenite 'ok' / doar motivul (stare 'nepotrivit'
--   neschimbată, restul coloanelor identice — ex. excepția de compatibilitate) / alt tronson cu sufixul v3.2, plus tranzițiile motiv vechi -> nou.
--   Rândurile 'ok' NU se ating: postcondiția cere rândurile 'ok' de dinainte OCTET CU OCTET (to_jsonb pe rândul întreg, număr + md5 din preflight) și
--   nerescrise de tranzacție (xmin), iar rândurile scrise de migrare = exact cele re-normalizate (r4). Dovada „cheile nu
--   se schimbă” (L14): preflight-ul cere ca TOATE rândurile să fie egale cu normalizatorul v3.1 (altfel refuz, decizie umană), postcondiția cere ca TOATE
--   să fie egale cu v3.2; cheile din sud_coordonate (recalculate din cod) și sud_suduri_eliminate (cheie + inlocuita_de, citite înapoi) rămân aceleași.
-- Neschimbate: fn_sud_buletin_confirma, fn_sud_sudura_elimina, fn_izo_dosar_* (20270117a), drepturile, politicile, tabelele (nicio coloană, niciun CHECK
--   nou; sud_coordonate.cheie CHECK '^T[0-9]+S[0-9]+' acceptă cheia cu „/k”; izo_suduri.sufix e text fără CHECK de formă, unicitatea (proiect, tronson,
--   nr, sufix) ține T10S65#SW și T10S65#SW/2 separat; CHECK-ul remedierii din 20270120a privește doar remediere / refacuta). Fișa: funcția nu citește
--   conținut extern în afara argumentului; scrie doar re-normalizarea de aici.
-- Identitate: niciun apel de client aici; scrierile rămân în funcțiile DEFINER cu auth.uid() (neschimbate). Concurență (L01 / L06): $pre$ ia ÎNTÂI
--   LOCK TABLE sud_buletin_randuri ACCESS EXCLUSIVE NOWAIT (ocupat = 55P03, nimic schimbat), ținut până la COMMIT, și abia APOI verifică datele;
--   nicio confirmare nu poate scrie între preflight și re-normalizare. Celelalte tabele se citesc doar.
-- Revenire: supabase/revenire/20270132a_izometrie_cod_sudura_v32_ROLLBACK.sql (repune corpul v3.1 VERBATIM; refuză cât timp există chei cu „/k”:
--   rânduri 'ok', marcaje de eliminare, coordonate sau suduri Izometrie).
-- Probe: scripts/pglite/test_izometrie_cod_sudura_v32_local.mjs (pe 20270114a … 20270122a + 20270124a + 20270125a + 20270128a aplicate ca runnerul);
--   paritatea replicilor: scripts/pglite/test_ndt_import_cod_local.mjs; dry-run-ul de clonă: supabase/tests/20270132a_izometrie_cod_sudura_v32_dryrun.sql.
DO $pre$
DECLARE v_plafon text; v_n bigint; v_f bigint; v_s22 boolean;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270132a_izometrie_cod_sudura_v32:' || txid_current() THEN
    RAISE EXCEPTION '20270132a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270132a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270132a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270132a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270132a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270132a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.sud_buletine') IS NULL OR to_regclass('public.sud_buletin_randuri') IS NULL OR to_regclass('public.executie_tronsoane') IS NULL
     OR to_regclass('public.sud_coordonate') IS NULL OR to_regclass('public.sud_suduri_eliminate') IS NULL OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION '20270132a: dependente lipsa (sud_buletine, sud_buletin_randuri, sud_coordonate, sud_suduri_eliminate, executie_tronsoane, auth.uid)';
  END IF;
  -- starea producției: cele 13 tabele sud_ (12 + sud_impartiri din 20270128a; listă + LIKE), EXACT 30 de funcții fn_sud_ (26 + fn_sud_drept_buletine din
  -- 20270121a + fn_sud_impartire_valida / _rezerva / _salveaza din 20270128a; 20270124a / 20270125a nu adaugă funcții), bucket-ul izo-sud-doc; numărul
  -- se ține minte pentru postcondiție. Prefixele numărate NU prind obiectele CTC (ctc_*): doar anunțate.
  v_s22 := to_regprocedure('public.fn_ctc_drept(boolean)') IS NOT NULL;
  SELECT count(*) INTO v_f FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%';
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN
        ('sud_metode_proiect', 'sud_buletine', 'sud_buletin_randuri', 'sud_suduri_eliminate', 'sud_export_deblocari', 'sud_exporturi', 'sud_citiri',
         'sud_coordonate_incarcari', 'sud_coordonate', 'sud_clase_surse', 'sud_clase_interval', 'sud_pachete_subcontractor', 'sud_impartiri')) <> 13
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 13
     OR v_f <> 30
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_sud_drept_buletine') <> 1
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_impartire\_%') <> 3
     OR NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'izo-sud-doc') THEN
    RAISE EXCEPTION '20270132a: starea 20270114a + 20270115b + 20270116a + 20270120a + 20270121a + 20270124a + 20270125a + 20270128a lipseste sau are obiecte sud_ in plus (13 tabele / 30 functii fn_sud_ = 26 + fn_sud_drept_buletine + 3 fn_sud_impartire_*)';
  END IF;
  -- 20270128a aplicată EXACT (constantele postcondiției ei: corpurile md5 fără CR, limbajul, volatilitatea, DEFINER, cale, proprietar, EXECUTE doar
  -- authenticated; sud_impartiri cu RLS nefortat). Migrarea de aici NU o atinge: amprenta completă a obiectelor ei se ține minte pentru postcondiție.
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.sud_impartiri') AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity)
     OR EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_impartire_valida(jsonb, integer)', '2dc1d31488e658121f667bf423639cce', 'i', false),
          ('public.fn_sud_impartire_rezerva(uuid, text, text, integer, text)', '078069f31bdfff78727364e5fe07f0b9', 'v', true),
          ('public.fn_sud_impartire_salveaza(uuid, jsonb, numeric, boolean, text)', 'c63843ccfe0ec7a8bd33f1dd80cdd7fd', 'v', true)) a(semnatura, amprenta, vol, definer)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM 'plpgsql'
           OR p.provolatile IS DISTINCT FROM a.vol OR p.prosecdef IS DISTINCT FROM a.definer
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270132a: 20270128a (sud_impartiri + fn_sud_impartire_*) lipseste sau nu are amprentele livrate; nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.v32_imp', (
    SELECT md5(string_agg(x, chr(10) ORDER BY x)) FROM (
      SELECT 'f|' || p.oid::regprocedure::text || '|' || md5(replace(p.prosrc, chr(13), '')) || '|' || l.lanname || '|' || p.prosecdef::text || '|' || p.provolatile::text
             || '|' || coalesce(array_to_string(p.proconfig, ';'), '-') || '|' || pg_get_userbyid(p.proowner) || '|' || coalesce(p.proacl::text, '-')
             || '|' || coalesce(obj_description(p.oid, 'pg_proc'), '-') AS x
        FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_impartire\_%'
      UNION ALL
      SELECT 'r|' || c.relname || '|' || c.relkind::text || '|' || c.relrowsecurity::text || '|' || c.relforcerowsecurity::text || '|' || pg_get_userbyid(c.relowner)
             || '|' || coalesce(c.relacl::text, '-')
        FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'sud\_impartiri%'
      UNION ALL
      SELECT 'a|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull::text || '|' || a.attidentity::text
             || '|' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || '|' || coalesce(a.attacl::text, '-')
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = 'public.sud_impartiri'::regclass AND a.attnum > 0 AND NOT a.attisdropped
      UNION ALL
      SELECT 'c|' || c.conname || '|' || c.contype::text || '|' || pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.sud_impartiri'::regclass
      UNION ALL
      SELECT 'i|' || pg_get_indexdef(i.indexrelid) FROM pg_index i WHERE i.indrelid = 'public.sud_impartiri'::regclass
      UNION ALL
      SELECT 'p|' || p.polname || '|' || p.polcmd::text || '|' || p.polpermissive::text || '|' || p.polroles::text
             || '|' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-')
        FROM pg_policy p WHERE p.polrelid = 'public.sud_impartiri'::regclass
      UNION ALL
      SELECT 'g|' || t.tgname || '|' || t.tgfoid::regprocedure::text || '|' || t.tgenabled::text || '|' || t.tgtype::text
        FROM pg_trigger t WHERE t.tgrelid = 'public.sud_impartiri'::regclass) s), true);
  -- 20270121a aplicată EXACT (aceeași constantă ca preflight-urile 20270122a / 20270124a / 20270125a): fn_sud_drept_buletine + rubrica ctc_responsabili cu RLS
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.ctc_responsabili') AND c.relkind = 'r' AND c.relrowsecurity)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                     WHERE p.oid = to_regprocedure('public.fn_sud_drept_buletine(bigint)')
                       AND md5(replace(p.prosrc, chr(13), '')) = '8c722a84c21eef3321683e8c42df2899' AND l.lanname = 'sql' AND p.provolatile = 's'
                       AND p.prosecdef AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                       AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
                       AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270132a: 20270121a (fn_sud_drept_buletine + ctc_responsabili) lipseste sau nu are amprenta livrata (8c722a84...); nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.v32_nr_fn_sud', v_f::text, true);
  RAISE NOTICE '20270132a: % functii fn_sud_ (26 + fn_sud_drept_buletine 20270121a + 3 fn_sud_impartire_* 20270128a); 20270122a (ctc_*, independenta) %', v_f, CASE WHEN v_s22 THEN 'aplicata' ELSE 'NEaplicata' END;
  -- normalizatorul = EXACT v3.1 (20270125a; md5 pe prosrc fără CR) cu atributele lui; fn_sud_tronson_nr (20270114a), pe care se sprijină re-normalizarea
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_cod_normalizeaza(text, integer)', 'ee4d7801465449621adc859a79071fd5', 'plpgsql'),
          ('public.fn_sud_tronson_nr(text)', '98b53b0b9a5285bf189e7f4dec9c0d5e', 'sql')) a(semnatura, amprenta, limbaj)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
        LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
           OR p.prosecdef OR p.provolatile IS DISTINCT FROM 'i' OR l.lanname IS DISTINCT FROM a.limbaj
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')
           OR NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270132a: normalizatorul nu e v3.1 (20270125a) sau fn_sud_tronson_nr nu e cea din 20270114a (corp / INVOKER / IMMUTABLE / plpgsql / cale / proprietar / EXECUTE)';
  END IF;
  -- coloanele citite / scrise de re-normalizare, cu tipurile lor (stratul 20270120a: remediere smallint) și CHECK-urile tabelului neschimbate (6)
  IF EXISTS (SELECT 1 FROM (VALUES ('sud_buletin_randuri', 'cod_raw', 'text'), ('sud_buletin_randuri', 'stare_cod', 'text'), ('sud_buletin_randuri', 'motiv_cod', 'text'),
                                   ('sud_buletin_randuri', 'tronson_nr', 'integer'), ('sud_buletin_randuri', 'nr', 'integer'), ('sud_buletin_randuri', 'sufix', 'text'),
                                   ('sud_buletin_randuri', 'refacuta', 'boolean'), ('sud_buletin_randuri', 'remediere', 'smallint'), ('sud_buletin_randuri', 'cheie', 'text'),
                                   ('sud_buletin_randuri', 'buletin_id', 'bigint'), ('sud_buletine', 'tronson_id', 'bigint'), ('executie_tronsoane', 'cod', 'text'),
                                   ('sud_coordonate', 'cod', 'text'), ('sud_coordonate', 'cheie', 'text'), ('sud_coordonate', 'tronson_id', 'bigint'),
                                   ('sud_suduri_eliminate', 'cheie', 'text'), ('sud_suduri_eliminate', 'inlocuita_de', 'ARRAY'), ('sud_suduri_eliminate', 'tronson_id', 'bigint')) c(t, col, tip)
              WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = c.t AND i.column_name = c.col AND i.data_type = c.tip))
     OR (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.sud_buletin_randuri'::regclass AND c.conname = 'sud_buletin_randuri_remediere_ck' AND c.contype = 'c')
        IS DISTINCT FROM 'CHECK (((remediere >= 0) AND (remediere <= 9) AND (refacuta = (remediere > 0))))'
     OR (SELECT count(*) FROM pg_constraint c WHERE c.conrelid = 'public.sud_buletin_randuri'::regclass AND c.contype = 'c') <> 6 THEN
    RAISE EXCEPTION '20270132a: coloanele citite de re-normalizare lipsesc / au alt tip sau CHECK-urile sud_buletin_randuri nu sunt cele din 20270120a (6, remediere_ck exact)';
  END IF;
  -- L01 / L06: lock-ul ÎNAINTEA verificării pe date, ținut până la COMMIT; ocupat = 55P03, nimic schimbat
  LOCK TABLE public.sud_buletin_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270132a: lock la % ms de la BEGIN (1 incercari, NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  -- preflight pe datele live (L14): TOATE rândurile = normalizatorul v3.1 de acum pe cod_raw + tronsonul buletinului (aceeași atribuire ca confirmarea).
  -- Altfel datele s-au decalat față de normalizator (ex. tronson redenumit după confirmare) și „cheile nu se schimbă” n-ar mai fi dovedit: refuz.
  SELECT count(*) INTO v_n
    FROM public.sud_buletin_randuri r
    JOIN public.sud_buletine b ON b.id = r.buletin_id
    JOIN public.executie_tronsoane t ON t.id = b.tronson_id
    CROSS JOIN LATERAL (SELECT public.fn_sud_cod_normalizeaza(r.cod_raw, public.fn_sud_tronson_nr(t.cod)) AS n) x
   WHERE (r.stare_cod, r.motiv_cod, r.tronson_nr, r.nr, r.sufix, r.refacuta, r.remediere::integer, r.cheie)
         IS DISTINCT FROM (x.n->>'stare', x.n->>'motiv', CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'tronson')::integer END,
                           CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'nr')::integer END, coalesce(x.n->>'sufix', ''),
                           coalesce((x.n->>'refacuta')::boolean, false), coalesce((x.n->>'remediere')::integer, 0), x.n->>'cheie');
  IF v_n > 0 THEN
    RAISE EXCEPTION '20270132a: % randuri din sud_buletin_randuri nu corespund normalizatorului v3.1; decizie umana inainte; nimic schimbat', v_n;
  END IF;
  SELECT count(*) INTO v_n FROM public.sud_buletin_randuri WHERE stare_cod = 'nepotrivit';
  RAISE NOTICE '20270132a: % randuri nepotrivite verificate cu normalizatorul v3.2 (re-normalizate doar cele pe care v3.2 le citeste altfel)', v_n;
  -- r4: rândurile 'ok' de ACUM, RÂNDUL ÎNTREG (to_jsonb, toate coloanele), ținute minte pentru postcondiție: numărul + md5 în ordinea id-ului.
  -- Re-normalizarea nu le atinge (doar 'nepotrivit'); postcondiția cere aceleași rânduri, octet cu octet, neatinse de tranzacția livrării
  PERFORM set_config('gazpet.v32_ok', (SELECT count(*) || '/' || md5(coalesce(string_agg(to_jsonb(r)::text, chr(10) ORDER BY r.id), ''))
                                         FROM public.sud_buletin_randuri r WHERE r.stare_cod = 'ok'), true);
  -- cheile din celelalte două tabele care țin chei derivate, citite ACUM cu v3.1 (amprentă pe id → cheia recalculată; rândurile existente la preflight):
  -- coordonatele (cheia din cod, ca fn_sud_coord_confirma) și sudurile eliminate (cheia + înlocuitoarele, citite înapoi). Postcondiția le recitește
  -- cu v3.2 și cere aceeași amprentă (orice schimbare adusă de v3.2 o oprește).
  PERFORM set_config('gazpet.v32_coord', (SELECT coalesce(max(c.id), 0) || '/' || md5(coalesce(string_agg(c.id || ':' || coalesce(public.fn_sud_cod_normalizeaza(c.cod, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-'), ',' ORDER BY c.id), ''))
                                              FROM public.sud_coordonate c LEFT JOIN public.executie_tronsoane t ON t.id = c.tronson_id), true);
  PERFORM set_config('gazpet.v32_elim', (SELECT coalesce(max(e.id), 0) || '/' || md5(coalesce(string_agg(e.id || ':' || coalesce(public.fn_sud_cod_normalizeaza(e.cheie, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-')
                                                     || '=' || coalesce((SELECT string_agg(coalesce(public.fn_sud_cod_normalizeaza(k, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-'), ';' ORDER BY o)
                                                                           FROM unnest(e.inlocuita_de) WITH ORDINALITY u(k, o)), ''), ',' ORDER BY e.id), ''))
                                              FROM public.sud_suduri_eliminate e LEFT JOIN public.executie_tronsoane t ON t.id = e.tronson_id), true);
  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN RAISE EXCEPTION '20270132a: portile Izometrie (fn_izo_porti_lipsa) lipsesc'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270132a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- ─────────── 1. normalizatorul (înlocuit): v3.1 + sudura suplimentară „/k” în sufix, după serie și traversare ───────────
-- formele v1 / v2 / v3 / v3.1 se încearcă ÎNTÂI, cu exact regexurile de azi; ramura v3.2 doar unde v3.1 refuza. Cheia: T<tronson>S<nr><sufix>,
-- sufixul = ['#' + seria, dacă nu e S] + ['@TD' + n, dacă e pe o traversare] + ['/' + k, dacă e o sudură suplimentară] + restul (A, /A1, BIS, NOU …),
-- fără remediere (R, R2 … ca în v2)
CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$
DECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := ''; v_ref boolean := false; v_rem integer := 0; v_ser text := 'S'; v_inl text; v_loc text;
  v_k integer; v_mot text; v_g boolean;
BEGIN
  v_s := btrim(regexp_replace(regexp_replace(upper(btrim(coalesce(p_raw, ''))), '^(?:GAZPET\s+INSTAL|GAZPET)\s+', ''), '\s+', ' ', 'g'));
  IF v_s = '' THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'gol'); END IF;
  v_m := regexp_match(v_s, '^T(?:R)?\s*-?\s*([0-9]{1,3})\s*-?\s*S\s*-?\s*([0-9]{1,5})\s*((?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
  IF v_m IS NOT NULL THEN v_t := v_m[1]::integer; v_nr := v_m[2]::integer; v_suf := coalesce(v_m[3], '');
  ELSE
    v_m := regexp_match(v_s, '^(?:S\s*-?\s*)?([0-9]{1,5})\s*((?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
    IF v_m IS NOT NULL THEN
      IF p_tronson IS NULL THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'fara_tronson'); END IF;
      v_t := p_tronson; v_nr := v_m[1]::integer; v_suf := coalesce(v_m[2], '');
    ELSE
      -- v3: seria înaintea numărului (T10SA1, T10 SA 6, T7SSR20 = „S” + SR + 20) | cheia canonică citită înapoi (T10S1#SA) | seria S cu BIS / NOU (T3S191BIS);
      -- grupurile: 1 tronson, 2 litera seriei înainte, 3 / 4 numărul, 5 litera seriei după „#”, 6 restul sufixului
      v_m := regexp_match(v_s, '^T(?:R)?\s*-?\s*([0-9]{1,3})\s*-?\s*(?:(?:S\s*-?\s*)?S([AWR])\s*-?\s*([0-9]{1,5})|S\s*-?\s*([0-9]{1,5})(?:#S([AWR]))?)\s*((?:BIS|NOU)(?:\s*R[0-9]?)?|(?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
      IF v_m IS NOT NULL THEN
        v_t := v_m[1]::integer; v_m := v_m[2:6];
      ELSE
        -- formele scurte (tronsonul din context): SA1, SSR20, 191BIS, S1#SA; grupurile: 1 litera seriei înainte, 2 / 3 numărul, 4 litera după „#”, 5 restul
        v_m := regexp_match(v_s, '^(?:(?:S\s*-?\s*)?S([AWR])\s*-?\s*([0-9]{1,5})|(?:S\s*-?\s*)?([0-9]{1,5})(?:#S([AWR]))?)\s*((?:BIS|NOU)(?:\s*R[0-9]?)?|(?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
        IF v_m IS NULL THEN
          -- v3.1: traversarea de drum „TD<n>” (răspunsul CTC, 01.12.2026), încercată DOAR aici (unde v3 refuza). Două forme, aduse la același tablou
          -- [1 tronson (NULL = din context), 2 litera seriei înainte, 3 / 4 numărul, 5 litera după „#”, 6 restul, 7 numărul traversării]:
          -- A) localizarea înaintea sudurii: TR10 TD14 SW1, TR10 TD14 S5, TD14 SSR20 (scurt); grupurile: 1 tronson, 2 TD, 3 seria, 4 / 5 numărul, 6 restul
          v_m := regexp_match(v_s, '^(?:T(?:R)?\s*-?\s*([0-9]{1,3})\s*-?\s*)?TD\s*-?\s*([0-9]+)\s*-?\s*(?:(?:S\s*-?\s*)?S([AWR])\s*-?\s*([0-9]{1,5})|S\s*-?\s*([0-9]{1,5}))\s*((?:BIS|NOU)(?:\s*R[0-9]?)?|(?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
          IF v_m IS NOT NULL THEN
            v_m := ARRAY[v_m[1], v_m[3], v_m[4], v_m[5], NULL, v_m[6], v_m[2]];
          ELSE
            -- B) cheia canonică citită înapoi: T10S1#SW@TD14, T10S5@TD14A, S1#SW@TD14 (scurt); grupurile: 1 tronson, 2 numărul, 3 seria, 4 TD, 5 restul
            v_m := regexp_match(v_s, '^(?:T(?:R)?\s*-?\s*([0-9]{1,3})\s*-?\s*S\s*-?\s*|(?:S\s*-?\s*)?)([0-9]{1,5})(?:#S([AWR]))?@TD([0-9]+)\s*((?:BIS|NOU)(?:\s*R[0-9]?)?|(?:/\s*)?[A-Z]{1,2}[0-9]?)?$');
            IF v_m IS NOT NULL THEN v_m := ARRAY[v_m[1], NULL, NULL, v_m[2], v_m[3], v_m[5], v_m[4]]; END IF;
          END IF;
          IF v_m IS NULL THEN
            -- v3.2: sudura suplimentară „/k” (decizia proprietarului 03.12.2026), încercată DOAR aici (unde v3.1 refuza: „/” urmat de cifră nu e citit de
            -- nicio formă v1…v3.1). Același tablou + 8 = k. A) forma scrisă: T10SW65/2, SW 65 / 2, TR10 TD14 SW65/2, T10S65/2; grupurile: 1 tronson,
            -- 2 TD, 3 seria, 4 / 5 numărul, 6 k, 7 restul (BIS / NOU sau litere: remedierea se scoate mai jos, orice altă literă = refuz explicit)
            -- r3 (granițele, L11 / L13): formele „/k” se încearcă DOAR pe un text scris pe UN rând, cu spații simple — textul BRUT (p_raw, înaintea
            -- curățării) are numai caractere ASCII tipăribile și spațiul simplu (intervalul U+0020 „ ” … U+007E „~”). Clasa e scrisă explicit (nu \s,
            -- care depinde de locale și diferă între replici): orice tab, sfârșit de rând, NBSP, U+2009 sau alt caracter non-ASCII = ramura „/k” nu se
            -- încearcă (refuz mai jos)
            v_g := coalesce(p_raw, '') ~ '^[ -~]*$';
            IF v_g THEN
              v_m := regexp_match(v_s, '^(?:T(?:R)?\s*-?\s*([0-9]{1,3})\s*-?\s*)?(?:TD\s*-?\s*([0-9]+)\s*-?\s*)?(?:(?:S\s*-?\s*)?S([AWR])\s*-?\s*([0-9]{1,5})|S\s*-?\s*([0-9]{1,5}))\s*/\s*([0-9]+)\s*((?:BIS|NOU)(?:\s*R[0-9]?)?|[A-Z]{1,3}[0-9]?)?$');
              IF v_m IS NOT NULL THEN
                v_m := ARRAY[v_m[1], v_m[3], v_m[4], v_m[5], NULL, v_m[7], v_m[2], v_m[6]];
              ELSE
                -- B) cheia canonică citită înapoi: T10S65#SW/2, T10S65#SW@TD14/2, T10S5@TD14/2, S65#SW/2 (scurt); grupurile: 1 tronson, 2 numărul, 3 seria,
                -- 4 TD, 5 k, 6 restul
                v_m := regexp_match(v_s, '^(?:T(?:R)?\s*-?\s*([0-9]{1,3})\s*-?\s*S\s*-?\s*|S\s*-?\s*)([0-9]{1,5})(?:#S([AWR]))?(?:@TD([0-9]+))?\s*/\s*([0-9]+)\s*((?:BIS|NOU)(?:\s*R[0-9]?)?|[A-Z]{1,3}[0-9]?)?$');
                IF v_m IS NOT NULL THEN v_m := ARRAY[v_m[1], NULL, NULL, v_m[2], v_m[3], v_m[6], v_m[4], v_m[5]]; END IF;
              END IF;
            END IF;
            IF v_m IS NULL THEN
              -- r3: textul care NU trece garda și are „/” urmat de o cifră (cu orice în afară de litere / cifre între ele: „SW65\n/2”, „SW65/\t2”,
              -- „SW65 /<NBSP>2”) = 'suplimentara_format', calculat tot pe textul BRUT (aceeași decizie în SQL / Python / JS, oricum ar curăța fiecare spațiile)
              IF NOT v_g AND coalesce(p_raw, '') ~ '/[^A-Za-z0-9]*[0-9]' THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'suplimentara_format'); END IF;
              -- motivul explicit: un cod cu „TD” pe care nu-l citim (fără număr / număr ciudat / altă formă), „@” sau „#” în afara formei canonice, altfel
              -- formatul; v3.2: pe 'format' / 'td_format', un cod cu „/” primește motivul „/k” (fără număr → număr → literă → altă formă) — r3: DOAR pe
              -- textul care trece garda (altfel rămâne motivul v3.1)
              v_mot := CASE
                WHEN strpos(v_s, 'TD') > 0 THEN CASE WHEN v_s ~ 'TD\s*-?\s*(?:[0-9]{4}|[0-9]+[.,][0-9])' THEN 'td_numar' WHEN v_s ~ 'TD\s*-?\s*[0-9]' THEN 'td_format' ELSE 'td_fara_numar' END
                WHEN strpos(v_s, '@') > 0 THEN 'localizare_ambigua' WHEN strpos(v_s, '#') > 0 THEN 'serie_ambigua' ELSE 'format' END;
              IF v_g AND v_mot IN ('format', 'td_format') AND strpos(v_s, '/') > 0 THEN
                v_mot := CASE WHEN v_s ~ '/\s*$' THEN 'suplimentara_fara_numar'
                              WHEN v_s ~ '/\s*(?:0|[0-9]{3}|[0-9]+[.,][0-9])' THEN 'suplimentara_numar'
                              WHEN v_s ~ 'S[AWR]?\s*-?\s*[0-9]+\s*[A-Z]+\s*/\s*[0-9]|/\s*[0-9]+\s*[A-Z]' THEN 'suplimentara_litera'
                              WHEN v_s ~ '/\s*[0-9]' THEN 'suplimentara_format'
                              ELSE v_mot END;
              END IF;
              RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', v_mot);
            END IF;
            -- k: 1…99, scris fără zero în față (/0, /07, /100 = refuz, nu se ghicește)
            IF v_m[8] !~ '^[1-9][0-9]?$' THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'suplimentara_numar'); END IF;
            v_k := v_m[8]::integer;
          END IF;
          -- numărul traversării: cel mult 3 cifre scrise, nenul (zerourile din față nu contează: TD014 = TD14); altfel refuz (v3.2: traversarea e opțională)
          IF length(v_m[7]) > 3 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'td_numar'); END IF;
          IF v_m[7]::integer = 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'td_numar'); END IF;
          v_loc := 'TD' || v_m[7]::integer;
          IF v_m[1] IS NOT NULL THEN v_t := v_m[1]::integer;
          ELSIF p_tronson IS NULL THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'fara_tronson');
          ELSE v_t := p_tronson;
          END IF;
          v_m := v_m[2:6];
        ELSE
          IF p_tronson IS NULL THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'fara_tronson'); END IF;
          v_t := p_tronson;
        END IF;
      END IF;
      v_ser := 'S' || coalesce(v_m[1], v_m[4], ''); v_nr := coalesce(v_m[2], v_m[3])::integer; v_suf := coalesce(v_m[5], '');
    END IF;
  END IF;
  IF v_t <= 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'tronson'); END IF;
  IF v_nr <= 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'numar'); END IF;
  -- v3.2: „a/b” cu b mai mare decât numărul sudurii se citește și ca „suduri a și b” (SW65/66) → nu se ghicește
  IF v_k > v_nr THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'suplimentara_ambigua'); END IF;
  v_suf := regexp_replace(v_suf, '\s', '', 'g');
  v_m := regexp_match(v_suf, '^(.*)R([0-9])$');
  IF v_m IS NOT NULL THEN
    -- remediere NUMEROTATA: R2..R9 = a n-a remediere a aceleiasi suduri; R0 / R1 nu sunt in conventie (prima remediere e „R”) → ambiguu, refuz
    IF v_m[2] IN ('0', '1') THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'remediere_ambigua'); END IF;
    v_rem := v_m[2]::integer; v_ref := true; v_suf := regexp_replace(v_m[1], '/$', '');
  ELSIF right(v_suf, 1) = 'R' THEN v_rem := 1; v_ref := true; v_suf := regexp_replace(left(v_suf, length(v_suf) - 1), '/$', '');
  END IF;
  -- v3: după scoaterea remedierii, sufixul NU poate rămâne terminat în „R” (RR, RR2, /RR): cheia s-ar reciti ca altă remediere → instabilă, refuz
  IF right(v_suf, 1) = 'R' THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'remediere_ambigua'); END IF;
  -- v3.2: după „/k” rămân doar BIS / NOU (literă + „/k” = refuz explicit: SW65/2A nu se ghicește)
  IF v_k IS NOT NULL AND v_suf NOT IN ('', 'BIS', 'NOU') THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'suplimentara_litera'); END IF;
  -- BIS / NOU = sudură NOUĂ care o înlocuiește pe cea tăiată (același tronson, aceeași serie, aceeași traversare, același număr, aceeași „/k”); seria ≠ S
  -- intră în sufix ca „#S?”, traversarea ca „@TD<n>”, sudura suplimentară ca „/k” (în ordinea asta, înaintea restului)
  IF v_suf IN ('BIS', 'NOU') THEN v_inl := 'T' || v_t || 'S' || v_nr || CASE WHEN v_ser <> 'S' THEN '#' || v_ser ELSE '' END || coalesce('@' || v_loc, '') || coalesce('/' || v_k, ''); END IF;
  IF v_k IS NOT NULL THEN v_suf := '/' || v_k || v_suf; END IF;
  IF v_loc IS NOT NULL THEN v_suf := '@' || v_loc || v_suf; END IF;
  IF v_ser <> 'S' THEN v_suf := '#' || v_ser || v_suf; END IF;
  -- 'localizare' apare DOAR pe codurile cu traversare: pe tot ce citea v3, ieșirea rămâne EXACT cea a lui v3 (v3.2 nu adaugă niciun câmp)
  IF p_tronson IS NOT NULL AND v_t <> p_tronson THEN
    RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'alt_tronson', 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref, 'remediere', v_rem,
                              'serie', v_ser, 'inlocuieste', v_inl) || CASE WHEN v_loc IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('localizare', v_loc) END;
  END IF;
  RETURN jsonb_build_object('stare', 'ok', 'motiv', NULL, 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref, 'remediere', v_rem,
                            'serie', v_ser, 'inlocuieste', v_inl, 'cheie', 'T' || v_t || 'S' || v_nr || v_suf)
         || CASE WHEN v_loc IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('localizare', v_loc) END;
END $f$;

-- ─────────── 2. re-normalizarea rândurilor 'nepotrivit' pe care v3.2 le citește altfel (din cod_raw + tronsonul buletinului, toate coloanele derivate) ───────────
DO $renorm$
DECLARE v_n bigint; v_ok bigint; v_mot bigint; v_alt bigint; v_tr text;
BEGIN
  -- r4: clasificarea rândurilor care se schimbă, ÎNAINTE de UPDATE (sub lock-ul din $pre$: nimic nu se schimbă între cele două instrucțiuni):
  --   'ok'    = devenite ok (sudurile suplimentare „/k” citite);
  --   'motiv' = rămân 'nepotrivit' și se schimbă DOAR motiv_cod (toate celelalte coloane identice: ex. format → suplimentara_fara_numar, excepția de
  --             compatibilitate acceptată, sau format → suplimentara_numar / _litera / _ambigua / _format pe codurile cu „/<cifră>”);
  --   'alte'  = rămân 'nepotrivit' cu alte coloane schimbate (alt_tronson cu „/k”: sufixul / remedierea v3.2).
  -- Tranzițiile motiv vechi -> motiv nou se anunță cu numărul lor.
  WITH d AS (
    SELECT r2.motiv_cod AS m0, x.n,
           CASE WHEN x.n->>'stare' = 'ok' THEN 'ok'
                WHEN (r2.stare_cod, r2.tronson_nr, r2.nr, r2.sufix, r2.refacuta, r2.remediere::integer, r2.cheie)
                     IS NOT DISTINCT FROM (x.n->>'stare', NULL::integer, NULL::integer, coalesce(x.n->>'sufix', ''),
                                           coalesce((x.n->>'refacuta')::boolean, false), coalesce((x.n->>'remediere')::integer, 0), x.n->>'cheie') THEN 'motiv'
                ELSE 'alte' END AS k
      FROM public.sud_buletin_randuri r2
      JOIN public.sud_buletine b ON b.id = r2.buletin_id
      JOIN public.executie_tronsoane t ON t.id = b.tronson_id
      CROSS JOIN LATERAL (SELECT public.fn_sud_cod_normalizeaza(r2.cod_raw, public.fn_sud_tronson_nr(t.cod)) AS n) x
     WHERE r2.stare_cod = 'nepotrivit'
       AND (r2.stare_cod, r2.motiv_cod, r2.tronson_nr, r2.nr, r2.sufix, r2.refacuta, r2.remediere::integer, r2.cheie)
           IS DISTINCT FROM (x.n->>'stare', x.n->>'motiv', CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'tronson')::integer END,
                             CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'nr')::integer END, coalesce(x.n->>'sufix', ''),
                             coalesce((x.n->>'refacuta')::boolean, false), coalesce((x.n->>'remediere')::integer, 0), x.n->>'cheie'))
  SELECT coalesce(sum(g.c) FILTER (WHERE g.k = 'ok'), 0), coalesce(sum(g.c) FILTER (WHERE g.k = 'motiv'), 0), coalesce(sum(g.c) FILTER (WHERE g.k = 'alte'), 0),
         coalesce(string_agg(g.k || ' ' || coalesce(g.m0, '-') || ' -> ' || coalesce(g.m1, 'ok') || ': ' || g.c, ', ' ORDER BY g.k, g.m0, g.m1), 'niciuna')
    INTO v_ok, v_mot, v_alt, v_tr
    FROM (SELECT d.k, d.m0, d.n->>'motiv' AS m1, count(*) AS c FROM d GROUP BY 1, 2, 3) g;
  UPDATE public.sud_buletin_randuri r
     SET stare_cod = x.n->>'stare', motiv_cod = x.n->>'motiv',
         tronson_nr = CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'tronson')::integer END, nr = CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'nr')::integer END,
         sufix = coalesce(x.n->>'sufix', ''), refacuta = coalesce((x.n->>'refacuta')::boolean, false), remediere = coalesce((x.n->>'remediere')::integer, 0),
         cheie = x.n->>'cheie'
    FROM (SELECT r2.id, public.fn_sud_cod_normalizeaza(r2.cod_raw, public.fn_sud_tronson_nr(t.cod)) AS n
            FROM public.sud_buletin_randuri r2
            JOIN public.sud_buletine b ON b.id = r2.buletin_id
            JOIN public.executie_tronsoane t ON t.id = b.tronson_id
           WHERE r2.stare_cod = 'nepotrivit') x
   WHERE x.id = r.id
     AND (r.stare_cod, r.motiv_cod, r.tronson_nr, r.nr, r.sufix, r.refacuta, r.remediere::integer, r.cheie)
         IS DISTINCT FROM (x.n->>'stare', x.n->>'motiv', CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'tronson')::integer END,
                           CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'nr')::integer END, coalesce(x.n->>'sufix', ''),
                           coalesce((x.n->>'refacuta')::boolean, false), coalesce((x.n->>'remediere')::integer, 0), x.n->>'cheie');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n IS DISTINCT FROM v_ok + v_mot + v_alt THEN
    RAISE EXCEPTION '20270132a: re-normalizarea a scris % randuri, clasificarea a numarat % (ok % + doar motivul % + alte coloane %)', v_n, v_ok + v_mot + v_alt, v_ok, v_mot, v_alt;
  END IF;
  -- pentru postcondiție: câte rânduri a scris re-normalizarea și câte au devenit ok
  PERFORM set_config('gazpet.v32_renorm', v_n || '/' || v_ok, true);
  RAISE NOTICE '20270132a: % randuri nepotrivite re-normalizate cu v3.2: % devenite ok, % doar motivul (stare nepotrivit neschimbata, restul coloanelor identice), % alt tronson cu sufixul v3.2', v_n, v_ok, v_mot, v_alt;
  RAISE NOTICE '20270132a: tranzitii (clasa motiv_vechi -> motiv_nou: numar): %', v_tr;
END $renorm$;

-- ─────────── postcondiții ───────────
DO $post$
DECLARE v_rau text; v_n bigint;
BEGIN
  -- tabelele sud_: 13 (cu sud_impartiri), RLS activ, nefortat, doar SELECT pentru authenticated / service_role (neschimbate)
  SELECT string_agg(c.relname || ':' || coalesce(a.d, '-'), '; ') INTO v_rau
    FROM pg_class c LEFT JOIN LATERAL (
      SELECT string_agg(x.d, ',' ORDER BY x.d) d FROM (
        SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || '=' || e.privilege_type AS d
          FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e WHERE e.grantee <> c.relowner) x) a ON true
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%'
     AND (NOT c.relrowsecurity OR c.relforcerowsecurity OR a.d IS DISTINCT FROM 'authenticated=SELECT,service_role=SELECT');
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270132a post: drepturile tabelelor sud_: %', v_rau; END IF;
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 13 THEN
    RAISE EXCEPTION '20270132a post: numarul tabelelor sud_ (asteptat 13)';
  END IF;
  IF (SELECT count(*) FROM pg_constraint c WHERE c.conrelid = 'public.sud_buletin_randuri'::regclass AND c.contype = 'c') <> 6 THEN
    RAISE EXCEPTION '20270132a post: numarul constrangerilor CHECK pe sud_buletin_randuri (asteptat 6, neschimbat)';
  END IF;
  -- funcțiile fn_sud_: același număr ca înainte; DEFINER toate în afara celor pure / ajutătoare; cale sigură; proprietar postgres; fără EXECUTE pentru
  -- anon / PUBLIC / service_role; EXECUTE pentru authenticated pe toate, în afara celor 3 ajutătoare 20270116a
  SELECT string_agg(p.proname, ', ') INTO v_rau FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%'
     AND (p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) <> 'postgres'
          OR p.prosecdef <> (p.proname NOT IN ('fn_sud_cod_normalizeaza', 'fn_sud_tronson_nr', 'fn_sud_citire_valida', 'fn_sud_doc_fisier_ok',
                                                'fn_sud_coord_rand_valid', 'fn_sud_clasa_interval_valid', 'fn_sud_impartire_valida'))
          OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
             <> (p.proname NOT IN ('fn_sud_doc_fisier_ok', 'fn_sud_coord_rand_valid', 'fn_sud_clasa_interval_valid'))
          OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e
                      WHERE e.grantee = 0 OR e.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'service_role'))));
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270132a post: functiile fn_sud_: %', v_rau; END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%')::text IS DISTINCT FROM current_setting('gazpet.v32_nr_fn_sud', true) THEN
    RAISE EXCEPTION '20270132a post: numarul functiilor fn_sud_ s-a schimbat';
  END IF;
  -- obiectele 20270128a (sud_impartiri + fn_sud_impartire_*) NEATINSE: aceeași amprentă completă ca în preflight (aceeași expresie, text identic)
  IF (SELECT md5(string_agg(x, chr(10) ORDER BY x)) FROM (
      SELECT 'f|' || p.oid::regprocedure::text || '|' || md5(replace(p.prosrc, chr(13), '')) || '|' || l.lanname || '|' || p.prosecdef::text || '|' || p.provolatile::text
             || '|' || coalesce(array_to_string(p.proconfig, ';'), '-') || '|' || pg_get_userbyid(p.proowner) || '|' || coalesce(p.proacl::text, '-')
             || '|' || coalesce(obj_description(p.oid, 'pg_proc'), '-') AS x
        FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_impartire\_%'
      UNION ALL
      SELECT 'r|' || c.relname || '|' || c.relkind::text || '|' || c.relrowsecurity::text || '|' || c.relforcerowsecurity::text || '|' || pg_get_userbyid(c.relowner)
             || '|' || coalesce(c.relacl::text, '-')
        FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'sud\_impartiri%'
      UNION ALL
      SELECT 'a|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull::text || '|' || a.attidentity::text
             || '|' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || '|' || coalesce(a.attacl::text, '-')
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = 'public.sud_impartiri'::regclass AND a.attnum > 0 AND NOT a.attisdropped
      UNION ALL
      SELECT 'c|' || c.conname || '|' || c.contype::text || '|' || pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.sud_impartiri'::regclass
      UNION ALL
      SELECT 'i|' || pg_get_indexdef(i.indexrelid) FROM pg_index i WHERE i.indrelid = 'public.sud_impartiri'::regclass
      UNION ALL
      SELECT 'p|' || p.polname || '|' || p.polcmd::text || '|' || p.polpermissive::text || '|' || p.polroles::text
             || '|' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-')
        FROM pg_policy p WHERE p.polrelid = 'public.sud_impartiri'::regclass
      UNION ALL
      SELECT 'g|' || t.tgname || '|' || t.tgfoid::regprocedure::text || '|' || t.tgenabled::text || '|' || t.tgtype::text
        FROM pg_trigger t WHERE t.tgrelid = 'public.sud_impartiri'::regclass) s) IS DISTINCT FROM current_setting('gazpet.v32_imp', true)
     OR coalesce(current_setting('gazpet.v32_imp', true), '') !~ '^[0-9a-f]{32}$' THEN
    RAISE EXCEPTION '20270132a post: obiectele 20270128a (sud_impartiri / fn_sud_impartire_*) s-au schimbat';
  END IF;
  -- normalizatorul = corpul acestei migrări, INVOKER, IMMUTABLE, plpgsql (ACL-ul e verificat mai sus, împreună cu celelalte)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                  WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)') AND md5(replace(p.prosrc, chr(13), '')) = '528957e2e34eab5aa80dc5fe3a716a74'
                    AND NOT p.prosecdef AND p.provolatile = 'i' AND l.lanname = 'plpgsql') THEN
    RAISE EXCEPTION '20270132a post: normalizatorul nu e corpul din aceasta migrare (sau nu e INVOKER / IMMUTABLE / plpgsql)';
  END IF;
  -- DATELE: TOATE rândurile = v3.2 pe cod_raw + tronsonul buletinului (rândurile 'ok' erau = v3.1 în preflight și n-au fost atinse → v3.1 = v3.2 pe ele)
  SELECT count(*) INTO v_n
    FROM public.sud_buletin_randuri r
    JOIN public.sud_buletine b ON b.id = r.buletin_id
    JOIN public.executie_tronsoane t ON t.id = b.tronson_id
    CROSS JOIN LATERAL (SELECT public.fn_sud_cod_normalizeaza(r.cod_raw, public.fn_sud_tronson_nr(t.cod)) AS n) x
   WHERE (r.stare_cod, r.motiv_cod, r.tronson_nr, r.nr, r.sufix, r.refacuta, r.remediere::integer, r.cheie)
         IS DISTINCT FROM (x.n->>'stare', x.n->>'motiv', CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'tronson')::integer END,
                           CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'nr')::integer END, coalesce(x.n->>'sufix', ''),
                           coalesce((x.n->>'refacuta')::boolean, false), coalesce((x.n->>'remediere')::integer, 0), x.n->>'cheie');
  IF v_n > 0 THEN RAISE EXCEPTION '20270132a post: % randuri din sud_buletin_randuri nu corespund normalizatorului v3.2', v_n; END IF;
  -- r4: rândurile 'ok' de DINAINTE rămân OCTET CU OCTET (rândul întreg, to_jsonb) și NEATINSE: cele nescrise de această tranzacție (xmin ≠ tranzacția
  -- livrării) au exact numărul + md5 din preflight; cele scrise de ea sunt exact cele re-normalizate (număr), iar dintre ele 'ok' exact cele
  -- devenite ok. Un rând 'ok' vechi rescris (chiar cu aceleași valori) iese din primul set → numărul / md5 diferă → refuz.
  IF coalesce(current_setting('gazpet.v32_ok', true), '') !~ '^[0-9]+/[0-9a-f]{32}$'
     OR coalesce(current_setting('gazpet.v32_renorm', true), '') !~ '^[0-9]+/[0-9]+$'
     OR (SELECT count(*) || '/' || md5(coalesce(string_agg(to_jsonb(r)::text, chr(10) ORDER BY r.id), ''))
           FROM public.sud_buletin_randuri r WHERE r.stare_cod = 'ok' AND r.xmin::text <> (txid_current() % 4294967296)::text)
        IS DISTINCT FROM current_setting('gazpet.v32_ok', true) THEN
    RAISE EXCEPTION '20270132a post: randurile ok de dinainte nu mai sunt octet cu octet cele din preflight (sau au fost rescrise)';
  END IF;
  IF (SELECT count(*) || '/' || count(*) FILTER (WHERE r.stare_cod = 'ok') FROM public.sud_buletin_randuri r WHERE r.xmin::text = (txid_current() % 4294967296)::text)
     IS DISTINCT FROM current_setting('gazpet.v32_renorm', true) THEN
    RAISE EXCEPTION '20270132a post: randurile scrise de migrare nu sunt exact cele re-normalizate (asteptat %)', current_setting('gazpet.v32_renorm', true);
  END IF;
  -- cheile din celelalte tabele NU se schimbă sub v3.2: aceeași amprentă ca în preflight (calculată acolo cu v3.1), pe rândurile existente atunci
  IF (SELECT split_part(current_setting('gazpet.v32_coord', true), '/', 1) || '/' || md5(coalesce(string_agg(c.id || ':' || coalesce(public.fn_sud_cod_normalizeaza(c.cod, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-'), ',' ORDER BY c.id), ''))
        FROM public.sud_coordonate c LEFT JOIN public.executie_tronsoane t ON t.id = c.tronson_id
       WHERE c.id <= split_part(current_setting('gazpet.v32_coord', true), '/', 1)::bigint) IS DISTINCT FROM current_setting('gazpet.v32_coord', true) THEN
    RAISE EXCEPTION '20270132a post: cheile coordonatelor (recalculate din cod) difera intre v3.1 si v3.2';
  END IF;
  IF (SELECT split_part(current_setting('gazpet.v32_elim', true), '/', 1) || '/' || md5(coalesce(string_agg(e.id || ':' || coalesce(public.fn_sud_cod_normalizeaza(e.cheie, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-')
                || '=' || coalesce((SELECT string_agg(coalesce(public.fn_sud_cod_normalizeaza(k, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-'), ';' ORDER BY o)
                                      FROM unnest(e.inlocuita_de) WITH ORDINALITY u(k, o)), ''), ',' ORDER BY e.id), ''))
        FROM public.sud_suduri_eliminate e LEFT JOIN public.executie_tronsoane t ON t.id = e.tronson_id
       WHERE e.id <= split_part(current_setting('gazpet.v32_elim', true), '/', 1)::bigint) IS DISTINCT FROM current_setting('gazpet.v32_elim', true) THEN
    RAISE EXCEPTION '20270132a post: cheile sudurilor eliminate (citite inapoi) difera intre v3.1 si v3.2';
  END IF;
  -- lock-ul din $pre$ e încă ținut de această tranzacție (L01: nimic nu s-a putut strecura între preflight și re-normalizare)
  IF NOT EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = 'public.sud_buletin_randuri'::regclass AND l.pid = pg_backend_pid()
                   AND l.mode = 'AccessExclusiveLock' AND l.granted) THEN
    RAISE EXCEPTION '20270132a post: lock-ul ACCESS EXCLUSIVE pe sud_buletin_randuri nu mai e tinut de tranzactia livrarii';
  END IF;
  -- normalizatorul: cazurile de bază ale v3 / v3.1 (neschimbate) + sudurile suplimentare (setul complet e în proba PGlite, dry-run și cazuri_cod_sql.json)
  IF public.fn_sud_cod_normalizeaza('GAZPET TR9 S438R2', 9) IS DISTINCT FROM
       '{"nr": 438, "cheie": "T9S438", "motiv": null, "serie": "S", "stare": "ok", "sufix": "", "tronson": 9, "refacuta": true, "remediere": 2, "inlocuieste": null}'::jsonb
     OR public.fn_sud_cod_normalizeaza('T10SA1', 10) IS DISTINCT FROM
       '{"nr": 1, "cheie": "T10S1#SA", "motiv": null, "serie": "SA", "stare": "ok", "sufix": "#SA", "tronson": 10, "refacuta": false, "remediere": 0, "inlocuieste": null}'::jsonb
     OR public.fn_sud_cod_normalizeaza('GAZPET TR10 TD14 SW1', 10) IS DISTINCT FROM
       '{"nr": 1, "cheie": "T10S1#SW@TD14", "motiv": null, "serie": "SW", "stare": "ok", "sufix": "#SW@TD14", "tronson": 10, "refacuta": false, "remediere": 0, "inlocuieste": null, "localizare": "TD14"}'::jsonb
     OR public.fn_sud_cod_normalizeaza('T10SW65/2', 10) IS DISTINCT FROM
       '{"nr": 65, "cheie": "T10S65#SW/2", "motiv": null, "serie": "SW", "stare": "ok", "sufix": "#SW/2", "tronson": 10, "refacuta": false, "remediere": 0, "inlocuieste": null}'::jsonb
     OR public.fn_sud_cod_normalizeaza('SW 65/2', 10)->>'cheie' IS DISTINCT FROM 'T10S65#SW/2'
     OR public.fn_sud_cod_normalizeaza('T10S65#SW/2', 10)->>'cheie' IS DISTINCT FROM 'T10S65#SW/2'
     OR public.fn_sud_cod_normalizeaza('GAZPET TR10 SW65', 10)->>'cheie' IS DISTINCT FROM 'T10S65#SW'
     OR public.fn_sud_cod_normalizeaza('TR10 TD14 SW65/2', 10)->>'cheie' IS DISTINCT FROM 'T10S65#SW@TD14/2'
     OR public.fn_sud_cod_normalizeaza('T10S65/2', 10)->>'cheie' IS DISTINCT FROM 'T10S65/2'
     OR public.fn_sud_cod_normalizeaza('T10SW65/2BIS', 10)->>'inlocuieste' IS DISTINCT FROM 'T10S65#SW/2'
     OR public.fn_sud_cod_normalizeaza('T10SW65/2R2', 10)->>'remediere' IS DISTINCT FROM '2'
     OR public.fn_sud_cod_normalizeaza('T10SW65/0', 10)->>'motiv' IS DISTINCT FROM 'suplimentara_numar'
     OR public.fn_sud_cod_normalizeaza('T10SW65/', 10)->>'motiv' IS DISTINCT FROM 'suplimentara_fara_numar'
     OR public.fn_sud_cod_normalizeaza('T10SW65A/2', 10)->>'motiv' IS DISTINCT FROM 'suplimentara_litera'
     OR public.fn_sud_cod_normalizeaza('T10SW65/66', 10)->>'motiv' IS DISTINCT FROM 'suplimentara_ambigua'
     OR public.fn_sud_cod_normalizeaza('T7SSR20', 7)->>'cheie' IS DISTINCT FROM 'T7S20#SR'
     OR public.fn_sud_cod_normalizeaza('T3S191BIS', 3)->>'inlocuieste' IS DISTINCT FROM 'T3S191'
     OR public.fn_sud_cod_normalizeaza('TR10 TD SW1', 10)->>'motiv' IS DISTINCT FROM 'td_fara_numar'
     OR public.fn_sud_cod_normalizeaza('T10S1#SW@', 10)->>'motiv' IS DISTINCT FROM 'localizare_ambigua'
     OR public.fn_sud_cod_normalizeaza('T10SA1#SA', 10)->>'motiv' IS DISTINCT FROM 'serie_ambigua'
     OR public.fn_sud_cod_normalizeaza('T12S88?1', 12)->>'motiv' IS DISTINCT FROM 'format' THEN
    RAISE EXCEPTION '20270132a post: normalizatorul nu da rezultatele asteptate pe cazurile de baza';
  END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (docs/izometrie/PORTI_REGULA.md); amprentele nu se schimbă (nimic izo_),
  -- deci ștampilele recalculate ies identice
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270132a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270132a_izometrie_cod_sudura_v32:' || txid_current() THEN
    RAISE EXCEPTION '20270132a: garda final invalida';
  END IF;
  RAISE NOTICE '20270132a: sfarsit la % ms de la BEGIN, lock-uri puternice tinute de % ms', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
