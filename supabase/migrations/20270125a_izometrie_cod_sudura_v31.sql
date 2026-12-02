-- Version 20270125120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   PLAFONUL EXTINS (15000 ms, doar în fereastra 21:00–06:00 Europe/Bucharest, docs/LIVRARE_L15_V2.md §9): aceeași amprentă globală L15 v2 ca la
--   20270114a / 20270115b / 20270116a / 20270120a / 20270121a / 20270124a, a cărei probă cu ROLLBACK pe producție a depășit plafonul standard de 5000 ms.
--   supabase/migrations/20270125a_izometrie_cod_sudura_v31.l15.tsv (manifestul îl generează coordonatorul pe clonă, docs/LIVRARE_L15_V2.md §5).
--   Numărul: 20270123a e rezervat (CTC S0b), 20270124a = v3 (aplicată pe producție 01.12.2026) → 20270125a (liber pe toate branch-urile origin).
-- ORDINEA pe producție: DUPĂ 20270124a. Starea cerută = producția din 02.12.2026: 20270114a + 20270115b + 20270116a + 20270117a + 20270118a + 20270120a
--   + 20270121a + 20270122a + 20270124a aplicate. Aici: normalizatorul trebuie să fie EXACT v3 (20270124a, amprenta 63b33ad0…), cu atributele lui;
--   EXACT 27 de funcții fn_sud_ (26 + fn_sud_drept_buletine din 20270121a, cu amprenta livrată 8c722a84…); 20270122a (ctc_* / fn_ctc_* / trg_ctc_*)
--   NU e numărată de prefixele de aici (sud\_%, fn\_sud\_%), doar se anunță.
-- 20270125a_izometrie_cod_sudura_v31 — Izometrie / CTC: normalizatorul codului de sudură v3.1 = TRAVERSAREA DE DRUM „TD<n>” (răspunsul CTC, decizia
--   proprietarului 01.12.2026, Lot 1). În datele Lot 1, pe T10 apar „GAZPET TR10 TD14 SW1” … „SW10” (buletinele 442 / 443) ȘI „TR10 SW1”…„SW61” pe traseu
--   (buletinele 395 / 396): SW1–SW10 de la TD14 sunt ALTE suduri decât SW1–SW10 de pe traseu → cheia conține traversarea.
--   * FORMA: localizarea intră în SUFIX, după serie, marcată cu „@”: „TR10 TD14 SW1” → nr 1, sufix '#SW@TD14', cheie 'T10S1#SW@TD14', serie 'SW',
--     localizare 'TD14' (câmp nou, informativ, prezent DOAR pe codurile cu traversare). Sufixul = ['#' + seria, dacă nu e S] + ['@TD' + n] + restul.
--     Fără serie (seria S): „TR10 TD14 S5” → sufix '@TD14', cheie 'T10S5@TD14' (seria S nu primește niciodată „#”, ca în v3).
--     Litera după număr: „TR10 TD14 SW1A” → sufix '#SW@TD14A' (restul vine DUPĂ localizare: identitatea sudurii T10S1#SW@TD14 rămâne prefixul cheii, ca
--     '#SA' + 'A' în v3). Neambiguu: numărul TD are doar cifre, iar restul începe mereu cu literă sau „/”. Cheia canonică se citește înapoi identic.
--     Remedierile R / R2…R9 rămân în afara cheii (ca în v2 / v3); „RR” = remediere_ambigua (ca în v3); BIS / NOU → inlocuieste 'T10S1#SW@TD14'.
--     Formele scurte (tronsonul din context, ca „SA1” în v3): „TD14 SW1”, „TD14 S5”; cheia canonică scurtă „S1#SW@TD14”.
--     Numărul traversării: 1…999, cel mult 3 cifre scrise (zerourile din față nu contează: TD014 = TD14, ca T010 / S007).
--   * NEPOTRIVIT cu motiv explicit (nu se ghicește): TD fără număr → 'td_fara_numar'; TD0 / TD cu 4+ cifre / TD14.5 → 'td_numar'; alt cod cu „TD”
--     pe care nu-l citim → 'td_format'; „@” în afara formei canonice → 'localizare_ambigua'. Motivul v3 'prefix_td_neclar' dispare (sensul lui TD e
--     confirmat); 'serie_ambigua' / 'format' rămân ca în v3 pe codurile fără TD / „@”.
--   * PARITATE: ramura nouă se încearcă DOAR unde v3 refuza (formele v1 / v2 / v3 întâi, cu exact regexurile de azi) → orice cod acceptat de v3 dă
--     EXACT aceeași ieșire jsonb (aceeași cheie, aceleași câmpuri, fără 'localizare'); probat pe cazuri_cod_sql.json + 30000 de coduri generate (SQL /
--     Python / JS, scripts/pglite/test_ndt_import_cod_local.mjs).
-- Ce scrie: fn_sud_cod_normalizeaza CREATE OR REPLACE (aceeași semnătură, IMMUTABLE, INVOKER, ACL păstrat) + RE-NORMALIZAREA rândurilor din
--   sud_buletin_randuri care azi sunt 'nepotrivit' și la care v3.1 dă alte coloane derivate (din cod_raw + tronsonul buletinului, aceeași atribuire ca
--   fn_sud_buletin_confirma). Rândurile 'ok' NU se ating. Dovada „cheile nu se schimbă” (L14): preflight-ul cere ca TOATE rândurile să fie egale cu
--   normalizatorul v3 (altfel refuz, decizie umană), postcondiția cere ca TOATE să fie egale cu v3.1; cheile din sud_coordonate (recalculate din cod)
--   și sud_suduri_eliminate (cheie + inlocuita_de, citite înapoi) trebuie să rămână aceleași sub v3.1.
-- Neschimbate: fn_sud_buletin_confirma (scrie sufix / cheie din normalizator; ignoră 'localizare'), fn_sud_sudura_elimina, fn_izo_dosar_* (20270117a),
--   drepturile, politicile, tabelele (nicio coloană, niciun CHECK nou; sud_coordonate.cheie CHECK '^T[0-9]+S[0-9]+' acceptă cheia cu „@TD”; izo_suduri.sufix
--   e text fără CHECK de formă, unicitatea (proiect, tronson, nr, sufix) ține T10S1#SW și T10S1#SW@TD14 separat). Fișa: funcția nu citește conținut
--   extern în afara argumentului; scrie doar re-normalizarea de aici.
-- Identitate: niciun apel de client aici; scrierile rămân în funcțiile DEFINER cu auth.uid() (neschimbate). Concurență (L01 / L06): $pre$ ia ÎNTÂI
--   LOCK TABLE sud_buletin_randuri ACCESS EXCLUSIVE NOWAIT (ocupat = 55P03, nimic schimbat), ținut până la COMMIT, și abia APOI verifică datele;
--   nicio confirmare nu poate scrie între preflight și re-normalizare. Celelalte tabele se citesc doar.
-- Revenire: supabase/revenire/20270125a_izometrie_cod_sudura_v31_ROLLBACK.sql (repune corpul v3 VERBATIM; refuză cât timp există chei cu „@TD”:
--   rânduri 'ok', marcaje de eliminare, coordonate sau suduri Izometrie).
-- Probe: scripts/pglite/test_izometrie_cod_sudura_v31_local.mjs (pe 20270114a + 20270115b + 20270116a + 20270120a + 20270121a + 20270122a + 20270124a
--   aplicate ca runnerul); paritatea replicilor: scripts/pglite/test_ndt_import_cod_local.mjs; importul din dosar sub v3.1:
--   scripts/pglite/test_izometrie_suduri_dosar_local.mjs (secțiunea 3d).
DO $pre$
DECLARE v_plafon text; v_n bigint; v_f bigint; v_s22 boolean;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270125a_izometrie_cod_sudura_v31:' || txid_current() THEN
    RAISE EXCEPTION '20270125a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270125a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270125a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270125a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270125a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270125a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.sud_buletine') IS NULL OR to_regclass('public.sud_buletin_randuri') IS NULL OR to_regclass('public.executie_tronsoane') IS NULL
     OR to_regclass('public.sud_coordonate') IS NULL OR to_regclass('public.sud_suduri_eliminate') IS NULL OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION '20270125a: dependente lipsa (sud_buletine, sud_buletin_randuri, sud_coordonate, sud_suduri_eliminate, executie_tronsoane, auth.uid)';
  END IF;
  -- starea producției: cele 12 tabele sud_ (listă + LIKE), EXACT 27 de funcții fn_sud_ (26 + fn_sud_drept_buletine din 20270121a; 20270124a nu adaugă
  -- funcții), bucket-ul izo-sud-doc; numărul se ține minte pentru postcondiție. Prefixele numărate NU prind obiectele 20270122a (ctc_*): doar anunțată.
  v_s22 := to_regprocedure('public.fn_ctc_drept(boolean)') IS NOT NULL;
  SELECT count(*) INTO v_f FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%';
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN
        ('sud_metode_proiect', 'sud_buletine', 'sud_buletin_randuri', 'sud_suduri_eliminate', 'sud_export_deblocari', 'sud_exporturi', 'sud_citiri',
         'sud_coordonate_incarcari', 'sud_coordonate', 'sud_clase_surse', 'sud_clase_interval', 'sud_pachete_subcontractor')) <> 12
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 12
     OR v_f <> 27
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_sud_drept_buletine') <> 1
     OR NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'izo-sud-doc') THEN
    RAISE EXCEPTION '20270125a: starea 20270114a + 20270115b + 20270116a + 20270120a + 20270121a + 20270124a lipseste sau are obiecte sud_ in plus (12 tabele / 27 functii fn_sud_ = 26 + fn_sud_drept_buletine)';
  END IF;
  -- 20270121a aplicată EXACT (aceeași constantă ca preflight-urile 20270122a / 20270124a): fn_sud_drept_buletine + rubrica ctc_responsabili cu RLS
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.ctc_responsabili') AND c.relkind = 'r' AND c.relrowsecurity)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                     WHERE p.oid = to_regprocedure('public.fn_sud_drept_buletine(bigint)')
                       AND md5(replace(p.prosrc, chr(13), '')) = '8c722a84c21eef3321683e8c42df2899' AND l.lanname = 'sql' AND p.provolatile = 's'
                       AND p.prosecdef AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                       AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
                       AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270125a: 20270121a (fn_sud_drept_buletine + ctc_responsabili) lipseste sau nu are amprenta livrata (8c722a84...); nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.v31_nr_fn_sud', v_f::text, true);
  RAISE NOTICE '20270125a: % functii fn_sud_ (26 + fn_sud_drept_buletine 20270121a); 20270122a (ctc_*, independenta) %', v_f, CASE WHEN v_s22 THEN 'aplicata' ELSE 'NEaplicata' END;
  -- normalizatorul = EXACT v3 (20270124a; md5 pe prosrc fără CR) cu atributele lui; fn_sud_tronson_nr (20270114a), pe care se sprijină re-normalizarea
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_cod_normalizeaza(text, integer)', '63b33ad0eec37e1548c62632622671b4', 'plpgsql'),
          ('public.fn_sud_tronson_nr(text)', '98b53b0b9a5285bf189e7f4dec9c0d5e', 'sql')) a(semnatura, amprenta, limbaj)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
        LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
           OR p.prosecdef OR p.provolatile IS DISTINCT FROM 'i' OR l.lanname IS DISTINCT FROM a.limbaj
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')
           OR NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270125a: normalizatorul nu e v3 (20270124a) sau fn_sud_tronson_nr nu e cea din 20270114a (corp / INVOKER / IMMUTABLE / plpgsql / cale / proprietar / EXECUTE)';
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
    RAISE EXCEPTION '20270125a: coloanele citite de re-normalizare lipsesc / au alt tip sau CHECK-urile sud_buletin_randuri nu sunt cele din 20270120a (6, remediere_ck exact)';
  END IF;
  -- L01 / L06: lock-ul ÎNAINTEA verificării pe date, ținut până la COMMIT; ocupat = 55P03, nimic schimbat
  LOCK TABLE public.sud_buletin_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270125a: lock la % ms de la BEGIN (1 incercari, NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  -- preflight pe datele live (L14): TOATE rândurile = normalizatorul v3 de acum pe cod_raw + tronsonul buletinului (aceeași atribuire ca confirmarea).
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
    RAISE EXCEPTION '20270125a: % randuri din sud_buletin_randuri nu corespund normalizatorului v3; decizie umana inainte; nimic schimbat', v_n;
  END IF;
  SELECT count(*) INTO v_n FROM public.sud_buletin_randuri WHERE stare_cod = 'nepotrivit';
  RAISE NOTICE '20270125a: % randuri nepotrivite verificate cu normalizatorul v3.1 (re-normalizate doar cele pe care v3.1 le citeste altfel)', v_n;
  -- cheile din celelalte două tabele care țin chei derivate, citite ACUM cu v3 (amprentă pe id → cheia recalculată; rândurile existente la preflight):
  -- coordonatele (cheia din cod, ca fn_sud_coord_confirma) și sudurile eliminate (cheia + înlocuitoarele, citite înapoi). Postcondiția le recitește
  -- cu v3.1 și cere aceeași amprentă (orice schimbare adusă de v3.1 o oprește).
  PERFORM set_config('gazpet.v31_coord', (SELECT coalesce(max(c.id), 0) || '/' || md5(coalesce(string_agg(c.id || ':' || coalesce(public.fn_sud_cod_normalizeaza(c.cod, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-'), ',' ORDER BY c.id), ''))
                                              FROM public.sud_coordonate c LEFT JOIN public.executie_tronsoane t ON t.id = c.tronson_id), true);
  PERFORM set_config('gazpet.v31_elim', (SELECT coalesce(max(e.id), 0) || '/' || md5(coalesce(string_agg(e.id || ':' || coalesce(public.fn_sud_cod_normalizeaza(e.cheie, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-')
                                                     || '=' || coalesce((SELECT string_agg(coalesce(public.fn_sud_cod_normalizeaza(k, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-'), ';' ORDER BY o)
                                                                           FROM unnest(e.inlocuita_de) WITH ORDINALITY u(k, o)), ''), ',' ORDER BY e.id), ''))
                                              FROM public.sud_suduri_eliminate e LEFT JOIN public.executie_tronsoane t ON t.id = e.tronson_id), true);
  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN RAISE EXCEPTION '20270125a: portile Izometrie (fn_izo_porti_lipsa) lipsesc'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270125a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- ─────────── 1. normalizatorul (înlocuit): v3 + traversarea de drum „TD<n>” în sufix ca „@TD<n>” ───────────
-- formele v1 / v2 / v3 se încearcă ÎNTÂI, cu exact regexurile de azi; ramura v3.1 doar unde v3 refuza. Cheia: T<tronson>S<nr><sufix>,
-- sufixul = ['#' + seria, dacă nu e S] + ['@TD' + n, dacă e pe o traversare] + restul (A, /A1, BIS, NOU …), fără remediere (R, R2 … ca în v2)
CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$
DECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := ''; v_ref boolean := false; v_rem integer := 0; v_ser text := 'S'; v_inl text; v_loc text;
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
            -- motivul explicit: un cod cu „TD” pe care nu-l citim (fără număr / număr ciudat / altă formă), „@” sau „#” în afara formei canonice, altfel formatul
            RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', CASE
              WHEN strpos(v_s, 'TD') > 0 THEN CASE WHEN v_s ~ 'TD\s*-?\s*(?:[0-9]{4}|[0-9]+[.,][0-9])' THEN 'td_numar' WHEN v_s ~ 'TD\s*-?\s*[0-9]' THEN 'td_format' ELSE 'td_fara_numar' END
              WHEN strpos(v_s, '@') > 0 THEN 'localizare_ambigua' WHEN strpos(v_s, '#') > 0 THEN 'serie_ambigua' ELSE 'format' END);
          END IF;
          -- numărul traversării: cel mult 3 cifre scrise, nenul (zerourile din față nu contează: TD014 = TD14); altfel refuz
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
  -- BIS / NOU = sudură NOUĂ care o înlocuiește pe cea tăiată (același tronson, aceeași serie, aceeași traversare, același număr); seria ≠ S intră în
  -- sufix ca „#S?”, traversarea ca „@TD<n>” (după serie, înaintea restului)
  IF v_suf IN ('BIS', 'NOU') THEN v_inl := 'T' || v_t || 'S' || v_nr || CASE WHEN v_ser <> 'S' THEN '#' || v_ser ELSE '' END || coalesce('@' || v_loc, ''); END IF;
  IF v_loc IS NOT NULL THEN v_suf := '@' || v_loc || v_suf; END IF;
  IF v_ser <> 'S' THEN v_suf := '#' || v_ser || v_suf; END IF;
  -- 'localizare' apare DOAR pe codurile cu traversare: pe tot ce citea v3, ieșirea rămâne EXACT cea a lui v3
  IF p_tronson IS NOT NULL AND v_t <> p_tronson THEN
    RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'alt_tronson', 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref, 'remediere', v_rem,
                              'serie', v_ser, 'inlocuieste', v_inl) || CASE WHEN v_loc IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('localizare', v_loc) END;
  END IF;
  RETURN jsonb_build_object('stare', 'ok', 'motiv', NULL, 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', v_ref, 'remediere', v_rem,
                            'serie', v_ser, 'inlocuieste', v_inl, 'cheie', 'T' || v_t || 'S' || v_nr || v_suf)
         || CASE WHEN v_loc IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('localizare', v_loc) END;
END $f$;

-- ─────────── 2. re-normalizarea rândurilor 'nepotrivit' pe care v3.1 le citește altfel (din cod_raw + tronsonul buletinului, toate coloanele derivate) ───────────
DO $renorm$
DECLARE v_n bigint;
BEGIN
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
  RAISE NOTICE '20270125a: % randuri nepotrivite re-normalizate cu v3.1 (traversarile TD / motivele noi)', v_n;
END $renorm$;

-- ─────────── postcondiții ───────────
DO $post$
DECLARE v_rau text; v_n bigint;
BEGIN
  -- tabelele sud_: 12, RLS activ, nefortat, doar SELECT pentru authenticated / service_role (neschimbate)
  SELECT string_agg(c.relname || ':' || coalesce(a.d, '-'), '; ') INTO v_rau
    FROM pg_class c LEFT JOIN LATERAL (
      SELECT string_agg(x.d, ',' ORDER BY x.d) d FROM (
        SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || '=' || e.privilege_type AS d
          FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e WHERE e.grantee <> c.relowner) x) a ON true
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%'
     AND (NOT c.relrowsecurity OR c.relforcerowsecurity OR a.d IS DISTINCT FROM 'authenticated=SELECT,service_role=SELECT');
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270125a post: drepturile tabelelor sud_: %', v_rau; END IF;
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 12 THEN
    RAISE EXCEPTION '20270125a post: numarul tabelelor sud_';
  END IF;
  IF (SELECT count(*) FROM pg_constraint c WHERE c.conrelid = 'public.sud_buletin_randuri'::regclass AND c.contype = 'c') <> 6 THEN
    RAISE EXCEPTION '20270125a post: numarul constrangerilor CHECK pe sud_buletin_randuri (asteptat 6, neschimbat)';
  END IF;
  -- funcțiile fn_sud_: același număr ca înainte; DEFINER toate în afara celor pure / ajutătoare; cale sigură; proprietar postgres; fără EXECUTE pentru
  -- anon / PUBLIC / service_role; EXECUTE pentru authenticated pe toate, în afara celor 3 ajutătoare 20270116a
  SELECT string_agg(p.proname, ', ') INTO v_rau FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%'
     AND (p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) <> 'postgres'
          OR p.prosecdef <> (p.proname NOT IN ('fn_sud_cod_normalizeaza', 'fn_sud_tronson_nr', 'fn_sud_citire_valida', 'fn_sud_doc_fisier_ok',
                                                'fn_sud_coord_rand_valid', 'fn_sud_clasa_interval_valid'))
          OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
             <> (p.proname NOT IN ('fn_sud_doc_fisier_ok', 'fn_sud_coord_rand_valid', 'fn_sud_clasa_interval_valid'))
          OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e
                      WHERE e.grantee = 0 OR e.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'service_role'))));
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270125a post: functiile fn_sud_: %', v_rau; END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%')::text IS DISTINCT FROM current_setting('gazpet.v31_nr_fn_sud', true) THEN
    RAISE EXCEPTION '20270125a post: numarul functiilor fn_sud_ s-a schimbat';
  END IF;
  -- normalizatorul = corpul acestei migrări, INVOKER, IMMUTABLE, plpgsql (ACL-ul e verificat mai sus, împreună cu celelalte)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                  WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)') AND md5(replace(p.prosrc, chr(13), '')) = 'ee4d7801465449621adc859a79071fd5'
                    AND NOT p.prosecdef AND p.provolatile = 'i' AND l.lanname = 'plpgsql') THEN
    RAISE EXCEPTION '20270125a post: normalizatorul nu e corpul din aceasta migrare (sau nu e INVOKER / IMMUTABLE / plpgsql)';
  END IF;
  -- DATELE: TOATE rândurile = v3.1 pe cod_raw + tronsonul buletinului (rândurile 'ok' erau = v3 în preflight și n-au fost atinse → v3 = v3.1 pe ele)
  SELECT count(*) INTO v_n
    FROM public.sud_buletin_randuri r
    JOIN public.sud_buletine b ON b.id = r.buletin_id
    JOIN public.executie_tronsoane t ON t.id = b.tronson_id
    CROSS JOIN LATERAL (SELECT public.fn_sud_cod_normalizeaza(r.cod_raw, public.fn_sud_tronson_nr(t.cod)) AS n) x
   WHERE (r.stare_cod, r.motiv_cod, r.tronson_nr, r.nr, r.sufix, r.refacuta, r.remediere::integer, r.cheie)
         IS DISTINCT FROM (x.n->>'stare', x.n->>'motiv', CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'tronson')::integer END,
                           CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'nr')::integer END, coalesce(x.n->>'sufix', ''),
                           coalesce((x.n->>'refacuta')::boolean, false), coalesce((x.n->>'remediere')::integer, 0), x.n->>'cheie');
  IF v_n > 0 THEN RAISE EXCEPTION '20270125a post: % randuri din sud_buletin_randuri nu corespund normalizatorului v3.1', v_n; END IF;
  -- cheile din celelalte tabele NU se schimbă sub v3.1: aceeași amprentă ca în preflight (calculată acolo cu v3), pe rândurile existente atunci
  IF (SELECT split_part(current_setting('gazpet.v31_coord', true), '/', 1) || '/' || md5(coalesce(string_agg(c.id || ':' || coalesce(public.fn_sud_cod_normalizeaza(c.cod, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-'), ',' ORDER BY c.id), ''))
        FROM public.sud_coordonate c LEFT JOIN public.executie_tronsoane t ON t.id = c.tronson_id
       WHERE c.id <= split_part(current_setting('gazpet.v31_coord', true), '/', 1)::bigint) IS DISTINCT FROM current_setting('gazpet.v31_coord', true) THEN
    RAISE EXCEPTION '20270125a post: cheile coordonatelor (recalculate din cod) difera intre v3 si v3.1';
  END IF;
  IF (SELECT split_part(current_setting('gazpet.v31_elim', true), '/', 1) || '/' || md5(coalesce(string_agg(e.id || ':' || coalesce(public.fn_sud_cod_normalizeaza(e.cheie, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-')
                || '=' || coalesce((SELECT string_agg(coalesce(public.fn_sud_cod_normalizeaza(k, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-'), ';' ORDER BY o)
                                      FROM unnest(e.inlocuita_de) WITH ORDINALITY u(k, o)), ''), ',' ORDER BY e.id), ''))
        FROM public.sud_suduri_eliminate e LEFT JOIN public.executie_tronsoane t ON t.id = e.tronson_id
       WHERE e.id <= split_part(current_setting('gazpet.v31_elim', true), '/', 1)::bigint) IS DISTINCT FROM current_setting('gazpet.v31_elim', true) THEN
    RAISE EXCEPTION '20270125a post: cheile sudurilor eliminate (citite inapoi) difera intre v3 si v3.1';
  END IF;
  -- lock-ul din $pre$ e încă ținut de această tranzacție (L01: nimic nu s-a putut strecura între preflight și re-normalizare)
  IF NOT EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = 'public.sud_buletin_randuri'::regclass AND l.pid = pg_backend_pid()
                   AND l.mode = 'AccessExclusiveLock' AND l.granted) THEN
    RAISE EXCEPTION '20270125a post: lock-ul ACCESS EXCLUSIVE pe sud_buletin_randuri nu mai e tinut de tranzactia livrarii';
  END IF;
  -- normalizatorul: cazurile de bază ale v3 (neschimbate) + traversările (setul complet e în proba PGlite, dry-run și cazuri_cod_sql.json)
  IF public.fn_sud_cod_normalizeaza('GAZPET TR9 S438R2', 9) IS DISTINCT FROM
       '{"nr": 438, "cheie": "T9S438", "motiv": null, "serie": "S", "stare": "ok", "sufix": "", "tronson": 9, "refacuta": true, "remediere": 2, "inlocuieste": null}'::jsonb
     OR public.fn_sud_cod_normalizeaza('T10SA1', 10) IS DISTINCT FROM
       '{"nr": 1, "cheie": "T10S1#SA", "motiv": null, "serie": "SA", "stare": "ok", "sufix": "#SA", "tronson": 10, "refacuta": false, "remediere": 0, "inlocuieste": null}'::jsonb
     OR public.fn_sud_cod_normalizeaza('GAZPET TR10 SW1', 10)->>'cheie' IS DISTINCT FROM 'T10S1#SW'
     OR public.fn_sud_cod_normalizeaza('GAZPET TR10 TD14 SW1', 10) IS DISTINCT FROM
       '{"nr": 1, "cheie": "T10S1#SW@TD14", "motiv": null, "serie": "SW", "stare": "ok", "sufix": "#SW@TD14", "tronson": 10, "refacuta": false, "remediere": 0, "inlocuieste": null, "localizare": "TD14"}'::jsonb
     OR public.fn_sud_cod_normalizeaza('T10S1#SW@TD14', 10)->>'cheie' IS DISTINCT FROM 'T10S1#SW@TD14'
     OR public.fn_sud_cod_normalizeaza('TR10 TD14 SW1A', 10)->>'cheie' IS DISTINCT FROM 'T10S1#SW@TD14A'
     OR public.fn_sud_cod_normalizeaza('TR10 TD14 S5', 10)->>'cheie' IS DISTINCT FROM 'T10S5@TD14'
     OR public.fn_sud_cod_normalizeaza('TR10 TD14 SW1BIS', 10)->>'inlocuieste' IS DISTINCT FROM 'T10S1#SW@TD14'
     OR public.fn_sud_cod_normalizeaza('TR10 TD14 SW1R2', 10)->>'remediere' IS DISTINCT FROM '2'
     OR public.fn_sud_cod_normalizeaza('T7SSR20', 7)->>'cheie' IS DISTINCT FROM 'T7S20#SR'
     OR public.fn_sud_cod_normalizeaza('T3S191BIS', 3)->>'inlocuieste' IS DISTINCT FROM 'T3S191'
     OR public.fn_sud_cod_normalizeaza('TR10 TD SW1', 10)->>'motiv' IS DISTINCT FROM 'td_fara_numar'
     OR public.fn_sud_cod_normalizeaza('TR10 TD0 SW1', 10)->>'motiv' IS DISTINCT FROM 'td_numar'
     OR public.fn_sud_cod_normalizeaza('TR10 TD14 SW1RR', 10)->>'motiv' IS DISTINCT FROM 'remediere_ambigua'
     OR public.fn_sud_cod_normalizeaza('T10S1#SW@', 10)->>'motiv' IS DISTINCT FROM 'localizare_ambigua'
     OR public.fn_sud_cod_normalizeaza('T10SA1#SA', 10)->>'motiv' IS DISTINCT FROM 'serie_ambigua'
     OR public.fn_sud_cod_normalizeaza('T12S88?1', 12)->>'motiv' IS DISTINCT FROM 'format' THEN
    RAISE EXCEPTION '20270125a post: normalizatorul nu da rezultatele asteptate pe cazurile de baza';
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
    RAISE EXCEPTION '20270125a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270125a_izometrie_cod_sudura_v31:' || txid_current() THEN
    RAISE EXCEPTION '20270125a: garda final invalida';
  END IF;
  RAISE NOTICE '20270125a: sfarsit la % ms de la BEGIN, lock-uri puternice tinute de % ms', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
