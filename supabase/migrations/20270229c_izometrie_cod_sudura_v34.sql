-- Version 20270229140000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270229c_izometrie_cod_sudura_v34.l15.tsv (manifestul îl generează pregătitorul pe clonă, docs/LIVRARE_L15_V2.md §5).
--   PLAFONUL EXTINS (15000 ms, fereastra 16:00–06:00 Europe/Bucharest sau ziua cu --zi-cu-acord-owner, docs/LIVRARE_L15_V2.md §9), ca 20270229a: aceeași
--   formă (amprenta globală înainte / după + o trecere completă a normalizatorului pe sud_buletin_randuri sub lock), măsurată la ~7,5 s pe producție la v3.3.
--   Numărul: 20270229a (v3.3) și 20270229b (porțile) sunt aplicate, 20270228a e ocupat (#1421) → 20270229c, versiunea 20270229140000.
-- 20270229c_izometrie_cod_sudura_v34 — Izometrie / CTC: normalizatorul codului de sudură v3.4 = seria „SCP” (cartea tehnică Lot 1, 17.12.2026; cererea
--   docs/izometrie/COD_SUDURA_V34_CERERE.md): pachetul final al unui tronson conține „T4SCP1” / „T4SCP2”, iar buletinele lor NDT le scriu
--   „GAZPET TR4 SCP1” / „GAZPET TR4 SCP2”. Azi toate ies 'nepotrivit' / 'format' (import din dosar „indicativ necitit” = blocant, buletine nepotrivite).
--   * FORMELE (doar cu tronsonul scris; forma minimă, motivul în docs/izometrie/COD_SUDURA_V34.md):
--       A) T<t>SCP<nr>, opțional cu remedierea R / R2…R9 → seria SCP în sufix (ca SA / SW / SR / SX), sufix '#SCP', cheie 'T4S1#SCP' ≠ 'T4S1';
--       B) T<t>S<nr>#SCP = cheia lui A citită înapoi (idempotența). Litera, „/k”, BIS / NOU, forma scurtă, „SC<nr>”, „SP<nr>” = refuz, ca azi.
--   * PARITATE: ramura nouă se încearcă după v3.3, DISJUNCTĂ de tot ce citeau v1…v3.3 (orice text care se potrivește aici era refuzat de toate ramurile)
--     → pe orice alt cod ieșirea jsonb e EXACT v3.3; niciun câmp nou. Probat SQL / Python / JS (scripts/pglite/test_ndt_import_cod_local.mjs: „v3.4 = v3.3
--     EXACT, în afară de citirile noi cu sufixul '#SCP'”, pe tabel, pe setul generat, pe granițe, pe setul v3.3 și pe un set v3.4).
-- Ce scrie: fn_sud_cod_normalizeaza CREATE OR REPLACE (aceeași semnătură, IMMUTABLE, INVOKER, ACL păstrat) + RE-NORMALIZAREA rândurilor din
--   sud_buletin_randuri care azi sunt 'nepotrivit' și la care v3.4 dă alte coloane derivate (aceeași logică și aceleași gărzi ca 20270229a: rândurile 'ok'
--   neatinse octet cu octet, cheile din sud_coordonate / sud_suduri_eliminate recitite identic).
-- Neschimbate: tabelele, celelalte funcții fn_sud_ (amprenta lor completă se ține minte în preflight și postcondiția o cere identică), drepturile, politicile.
--   sud_coordonate.cheie CHECK '^T[0-9]+S[0-9]+' acceptă cheile noi; izo_suduri.sufix e text fără CHECK de formă.
-- Fișa: funcția nu citește conținut extern în afara argumentului; nu trimite nimic; scrie doar re-normalizarea de aici.
-- Concurență (L01 / L06, ca 20270229a r7): $pre$ ia ÎNTÂI sud_buletin_randuri ACCESS EXCLUSIVE NOWAIT, apoi sud_buletine și executie_tronsoane EXCLUSIVE NOWAIT
--   (ocupat = 55P03, nimic schimbat), ținute până la COMMIT: funcțiile care normalizează și scriu așteaptă ÎNAINTE de normalizare.
-- Revenire: supabase/revenire/20270229c_izometrie_cod_sudura_v34_ROLLBACK.sql (repune corpul v3.3 VERBATIM; refuză cât timp există chei v3.4).
-- amprenta obiectelor sud_ / fn_sud_ (fără normalizator), aceeași expresie în preflight și în postcondiție; funcție TEMPORARĂ (pg_temp, dispare la sfârșitul
-- sesiunii; o șterge și postcondiția). Nu intră în catalogul permanent.
CREATE FUNCTION pg_temp.v34_tmp_amprenta() RETURNS text LANGUAGE sql STABLE AS $a$
  SELECT md5(string_agg(x, chr(10) ORDER BY x)) FROM (
    SELECT 'f|' || p.oid::regprocedure::text || '|' || md5(replace(p.prosrc, chr(13), '')) || '|' || l.lanname || '|' || p.prosecdef::text || '|' || p.provolatile::text
           || '|' || coalesce(array_to_string(p.proconfig, ';'), '-') || '|' || pg_get_userbyid(p.proowner) || '|' || coalesce(p.proacl::text, '-')
           || '|' || coalesce(obj_description(p.oid, 'pg_proc'), '-') AS x
      FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
     WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%' AND p.proname <> 'fn_sud_cod_normalizeaza'
    UNION ALL
    SELECT 'r|' || c.relname || '|' || c.relkind::text || '|' || c.relrowsecurity::text || '|' || c.relforcerowsecurity::text || '|' || pg_get_userbyid(c.relowner)
           || '|' || coalesce(c.relacl::text, '-')
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'sud\_%'
    UNION ALL
    SELECT 'a|' || c.relname || '|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull::text || '|' || a.attidentity::text
           || '|' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || '|' || coalesce(a.attacl::text, '-')
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%' AND a.attnum > 0 AND NOT a.attisdropped
    UNION ALL
    SELECT 'c|' || t.relname || '|' || c.conname || '|' || c.contype::text || '|' || pg_get_constraintdef(c.oid)
      FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid WHERE t.relnamespace = 'public'::regnamespace AND t.relname LIKE 'sud\_%'
    UNION ALL
    SELECT 'i|' || pg_get_indexdef(i.indexrelid) FROM pg_index i JOIN pg_class t ON t.oid = i.indrelid WHERE t.relnamespace = 'public'::regnamespace AND t.relname LIKE 'sud\_%'
    UNION ALL
    SELECT 'p|' || t.relname || '|' || p.polname || '|' || p.polcmd::text || '|' || p.polpermissive::text || '|' || p.polroles::text
           || '|' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-')
      FROM pg_policy p JOIN pg_class t ON t.oid = p.polrelid WHERE t.relnamespace = 'public'::regnamespace AND t.relname LIKE 'sud\_%'
    UNION ALL
    SELECT 'g|' || c.relname || '|' || t.tgname || '|' || t.tgfoid::regprocedure::text || '|' || t.tgenabled::text || '|' || t.tgtype::text
      FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'sud\_%' AND NOT t.tgisinternal) s
$a$;

DO $pre$
DECLARE v_plafon text; v_n bigint;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229c_izometrie_cod_sudura_v34:' || txid_current() THEN
    RAISE EXCEPTION '20270229c: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270229c: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270229c: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270229c: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270229c: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270229c: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.sud_buletine') IS NULL OR to_regclass('public.sud_buletin_randuri') IS NULL OR to_regclass('public.executie_tronsoane') IS NULL
     OR to_regclass('public.sud_coordonate') IS NULL OR to_regclass('public.sud_suduri_eliminate') IS NULL OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION '20270229c: dependente lipsa (sud_buletine, sud_buletin_randuri, sud_coordonate, sud_suduri_eliminate, executie_tronsoane, auth.uid)';
  END IF;
  -- starea producției: amprenta COMPLETĂ a obiectelor sud_ / fn_sud_ (în afară de normalizatorul înlocuit aici): corpuri, atribute, ACL, comentarii, tabele,
  -- coloane, constrângeri, indecși, politici, trigger-e. Se ține minte; postcondiția o cere identică (nimic altceva nu se schimbă).
  PERFORM set_config('gazpet.v34_amprenta', pg_temp.v34_tmp_amprenta(), true);
  RAISE NOTICE '20270229c: amprenta obiectelor sud_ / fn_sud_ (fara normalizator) %', current_setting('gazpet.v34_amprenta');
  -- normalizatorul = EXACT v3.3 (20270229a; md5 pe prosrc fără CR, constanta postcondiției 20270229a) cu atributele lui; fn_sud_tronson_nr (20270114a)
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_cod_normalizeaza(text, integer)', '79fc65aa6a9d77925a57f27d4b489fa9', 'plpgsql'),
          ('public.fn_sud_tronson_nr(text)', '98b53b0b9a5285bf189e7f4dec9c0d5e', 'sql')) a(semnatura, amprenta, limbaj)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
        LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
           OR p.prosecdef OR p.provolatile IS DISTINCT FROM 'i' OR l.lanname IS DISTINCT FROM a.limbaj
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')
           OR NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
           OR (a.semnatura LIKE 'public.fn_sud_cod_normalizeaza%' AND p.proacl::text IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres}')) THEN  -- r2: ACL-ul EXACT al normalizatorului
    RAISE EXCEPTION '20270229c: normalizatorul nu e v3.3 (20270229a) sau fn_sud_tronson_nr nu e cea din 20270114a (corp / INVOKER / IMMUTABLE / plpgsql / cale / proprietar / EXECUTE)';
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
    RAISE EXCEPTION '20270229c: coloanele citite de re-normalizare lipsesc / au alt tip sau CHECK-urile sud_buletin_randuri nu sunt cele din 20270120a (6, remediere_ck exact)';
  END IF;
  -- L01 / L06: lock-ul ÎNAINTEA verificării pe date, ținut până la COMMIT; ocupat = 55P03, nimic schimbat
  LOCK TABLE public.sud_buletin_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;
  -- r6 (Jakarinos r5): sursele tronsonului folosit de verificarea completă (sud_buletine.tronson_id, executie_tronsoane.cod) se fixează până la COMMIT:
  -- r7 (Jakarinos r6): EXCLUSIVE, nu SHARE — EXCLUSIVE oprește și SELECT … FOR UPDATE, primul pas al TUTUROR funcțiilor care normalizează și scriu
  -- (fn_sud_buletin_confirma: buletinul FOR UPDATE; fn_sud_coord_incarca / fn_sud_coord_confirma / fn_sud_sudura_elimina: tronsonul FOR UPDATE).
  -- Cu SHARE, confirmarea trecea de FOR UPDATE, normaliza cu corpul vechi și abia apoi aștepta la INSERT (rând vechi scris după COMMIT); cu EXCLUSIVE
  -- așteaptă ÎNAINTE de normalizare și, după COMMIT, citește normalizatorul nou. Citirile simple (SELECT) merg mai departe.
  -- NOWAIT (ocupat = 55P03, nimic schimbat; un apel deja în curs care ține FOR UPDATE = refuz, nu deadlock); ordinea: randuri → buletine → tronsoane
  LOCK TABLE public.sud_buletine IN EXCLUSIVE MODE NOWAIT;
  LOCK TABLE public.executie_tronsoane IN EXCLUSIVE MODE NOWAIT;
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270229c: lock la % ms de la BEGIN (1 incercari, NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  -- preflight pe datele live (L14), sub lock-ul de mai sus: (1) niciun rând 'ok' nu are textul (curățat ca normalizatorul) în forma v3.4 — v3.3 le
  -- refuză, deci ar fi o derivă; (2) r5 (Jakarinos r4): TOATE rândurile = normalizatorul v3.3 de acum pe cod_raw + tronsonul buletinului (aceeași
  -- atribuire ca confirmarea) — o trecere completă (~4,5 s pe producție), O SINGURĂ DATĂ: dovedește cheile stocate (inclusiv ale rândurilor 'ok')
  -- față de normalizator ȘI tronsonul curent. POST-ul nu o repetă: rândurile 'ok' rămân octet cu octet (md5 + xmin), niciunul nu are formă v3.4, iar
  -- pe orice altă formă v3.4 = v3.3 (paritatea, scripts/pglite/test_ndt_import_cod_local.mjs, ~90.000 de coduri).
  SELECT count(*) INTO v_n FROM public.sud_buletin_randuri r
   WHERE r.stare_cod = 'ok' AND btrim(regexp_replace(regexp_replace(upper(btrim(coalesce(r.cod_raw, ''))), '^(?:GAZPET\s+INSTAL|GAZPET)\s+', ''), '\s+', ' ', 'g')) ~ '^T(?:R)? ?-? ?([0-9]{1,3}) ?-? ?(?:SCP ?-? ?([0-9]{1,5})( ?R([0-9])?)?|S ?-? ?([0-9]{1,5})#SCP)$';
  IF v_n > 0 THEN
    RAISE EXCEPTION '20270229c: % randuri ok au deja un text in forma v3.4 (deriva fata de v3.3); decizie umana inainte; nimic schimbat', v_n;
  END IF;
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
    RAISE EXCEPTION '20270229c: % randuri din sud_buletin_randuri nu corespund normalizatorului v3.3; decizie umana inainte; nimic schimbat', v_n;
  END IF;
  SELECT count(*) INTO v_n FROM public.sud_buletin_randuri WHERE stare_cod = 'nepotrivit';
  RAISE NOTICE '20270229c: % randuri nepotrivite verificate cu normalizatorul v3.4 (re-normalizate doar cele pe care v3.3 le citeste altfel)', v_n;
  -- r4: rândurile 'ok' de ACUM, RÂNDUL ÎNTREG (to_jsonb, toate coloanele), ținute minte pentru postcondiție: numărul + md5 în ordinea id-ului.
  -- Re-normalizarea nu le atinge (doar 'nepotrivit'); postcondiția cere aceleași rânduri, octet cu octet, neatinse de tranzacția livrării
  PERFORM set_config('gazpet.v34_ok', (SELECT count(*) || '/' || md5(coalesce(string_agg(to_jsonb(r)::text, chr(10) ORDER BY r.id), ''))
                                         FROM public.sud_buletin_randuri r WHERE r.stare_cod = 'ok'), true);
  -- cheile din celelalte două tabele care țin chei derivate, citite ACUM cu v3.3 (amprentă pe id → cheia recalculată; rândurile existente la preflight):
  -- coordonatele (cheia din cod, ca fn_sud_coord_confirma) și sudurile eliminate (cheia + înlocuitoarele, citite înapoi). Postcondiția le recitește
  -- cu v3.4 și cere aceeași amprentă (orice schimbare adusă de v3.3 o oprește).
  PERFORM set_config('gazpet.v34_coord', (SELECT coalesce(max(c.id), 0) || '/' || md5(coalesce(string_agg(c.id || ':' || coalesce(public.fn_sud_cod_normalizeaza(c.cod, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-'), ',' ORDER BY c.id), ''))
                                              FROM public.sud_coordonate c LEFT JOIN public.executie_tronsoane t ON t.id = c.tronson_id), true);
  PERFORM set_config('gazpet.v34_elim', (SELECT coalesce(max(e.id), 0) || '/' || md5(coalesce(string_agg(e.id || ':' || coalesce(public.fn_sud_cod_normalizeaza(e.cheie, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-')
                                                     || '=' || coalesce((SELECT string_agg(coalesce(public.fn_sud_cod_normalizeaza(k, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-'), ';' ORDER BY o)
                                                                           FROM unnest(e.inlocuita_de) WITH ORDINALITY u(k, o)), ''), ',' ORDER BY e.id), ''))
                                              FROM public.sud_suduri_eliminate e LEFT JOIN public.executie_tronsoane t ON t.id = e.tronson_id), true);
  -- r5: porțile Izometrie NU se mai rulează aici (2,6 s pe apel pe producție): regula porților (scripts/izometrie/porti_regula.mjs) clasifică
  -- 20270229a „nu atinge perimetrul”, iar amprentele porților nu se schimbă (nimic izo_); proba pe clonă verifică porțile verzi după aplicare
END $pre$;

-- ─────────── 1. normalizatorul (înlocuit): v3.3 + seria „SCP” ───────────
-- corpul v3.3 VERBATIM (20270229a), cu ramura v3.4 imediat după ramura v3.3; disjunctă de tot ce citea v3.3 (vezi antetul)
CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$
DECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := ''; v_ref boolean := false; v_rem integer := 0; v_ser text := 'S'; v_inl text; v_loc text;
  v_k integer; v_mot text; v_g boolean;
BEGIN
  v_s := btrim(regexp_replace(regexp_replace(upper(btrim(coalesce(p_raw, ''))), '^(?:GAZPET\s+INSTAL|GAZPET)\s+', ''), '\s+', ' ', 'g'));
  IF v_s = '' THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'gol'); END IF;
  -- v3.3 (20270229a, cartea Lot 1, 16.12.2026): sudurile NOI scrise pe buletinele T10 (ROMINSTA) ca „T10S82/ANOU” și „T10SX1NOU”, plus citirea înapoi a
  -- cheii canonice „T10S1#SXNOU”. Încercate PRIMELE, dar DISJUNCTE de tot ce citea v3.2: fiecare text care se potrivește aici era refuzat de toate
  -- ramurile v1…v3.2 (sufixul „/<literă>NOU” nu încape în „(?:/)?[A-Z]{1,2}[0-9]?” și nici în „BIS|NOU”; seria „SX” nu e în [AWR]; „#SX” nu e în
  -- „#S[AWR]”; „/” e urmat de literă, nu de cifră) → pe orice alt text ieșirea rămâne EXACT v3.2. Doar cu tronsonul scris (formele complete),
  -- doar NOU (nu BIS, nu remediere, nu „SX” fără NOU), litera de după „/” fără R (R = remediere). Textul e cel curățat mai sus, cu spațiul simplu.
  --   A) T<t>S<nr>/<L>NOU → serie S, sufix '/<L>NOU', înlocuiește T<t>S<nr>/<L>
  --   B) T<t>SX<nr>NOU    → serie SX, sufix '#SXNOU', înlocuiește T<t>S<nr>#SX;   C) T<t>S<nr>#SXNOU (cheia citită înapoi) = B
  v_m := regexp_match(v_s, '^T(?:R)? ?-? ?([0-9]{1,3}) ?-? ?S ?-? ?([0-9]{1,5}) ?/ ?([A-QS-Z]) ?NOU$');
  IF v_m IS NOT NULL THEN
    v_t := v_m[1]::integer; v_nr := v_m[2]::integer; v_ser := 'S'; v_suf := '/' || v_m[3] || 'NOU'; v_inl := 'T' || v_t || 'S' || v_nr || '/' || v_m[3];
  ELSE
    v_m := regexp_match(v_s, '^T(?:R)? ?-? ?([0-9]{1,3}) ?-? ?(?:SX ?-? ?([0-9]{1,5}) ?NOU|S ?-? ?([0-9]{1,5})#SXNOU)$');
    IF v_m IS NOT NULL THEN
      v_t := v_m[1]::integer; v_nr := coalesce(v_m[2], v_m[3])::integer; v_ser := 'SX'; v_suf := '#SXNOU'; v_inl := 'T' || v_t || 'S' || v_nr || '#SX';
    END IF;
  END IF;
  IF v_m IS NOT NULL THEN
    IF v_t <= 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'tronson'); END IF;
    IF v_nr <= 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'numar'); END IF;
    IF p_tronson IS NOT NULL AND v_t <> p_tronson THEN
      RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'alt_tronson', 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', false, 'remediere', 0,
                                'serie', v_ser, 'inlocuieste', v_inl);
    END IF;
    RETURN jsonb_build_object('stare', 'ok', 'motiv', NULL, 'tronson', v_t, 'nr', v_nr, 'sufix', v_suf, 'refacuta', false, 'remediere', 0,
                              'serie', v_ser, 'inlocuieste', v_inl, 'cheie', 'T' || v_t || 'S' || v_nr || v_suf);
  END IF;
  -- v3.4 (20270229c, cartea Lot 1, 17.12.2026): seria „SCP” — pachetul final al unui tronson scrie „T4SCP1”, buletinele NDT „GAZPET TR4 SCP1” — plus
  -- citirea înapoi a cheii „T4S1#SCP”. Încercată după v3.3, DISJUNCTĂ de tot ce citeau v1…v3.3: după „S” urmează „CP” (nu cifră, nu A / W / R, nu X),
  -- iar „#SCP” nu e „#S[AWR]” și nici „#SXNOU” → pe orice alt text ieșirea rămâne EXACT v3.3; niciun câmp nou. Forma MINIMĂ (decizia de la cod: singurele
  -- coduri reale sunt „SCP<nr>”; fiecare sufix în plus ar fi gramatică fără niciun exemplu): doar cu tronsonul scris, numărul și, opțional, remedierea
  -- „R” / „R2”…„R9” (aceeași sudură, aceeași regulă ca la toate seriile: R0 / R1 = 'remediere_ambigua'). Litera, „/k”, BIS / NOU, forma scurtă „SCP1”,
  -- „SC<nr>”, „SP<nr>”, „SCP” fără număr rămân refuzate ca azi ('format'); „SCP0” = 'numar'. Textul e cel curățat mai sus, cu spațiul simplu.
  --   A) T<t>SCP<nr>[R|R<k>] → serie SCP, sufix '#SCP', cheie 'T<t>S<nr>#SCP' (≠ 'T<t>S<nr>', sudura de pe traseu cu același număr)
  --   B) T<t>S<nr>#SCP       = cheia lui A citită înapoi (idempotența; remedierea nu face parte din cheie)
  v_m := regexp_match(v_s, '^T(?:R)? ?-? ?([0-9]{1,3}) ?-? ?(?:SCP ?-? ?([0-9]{1,5})( ?R([0-9])?)?|S ?-? ?([0-9]{1,5})#SCP)$');
  IF v_m IS NOT NULL THEN
    v_t := v_m[1]::integer; v_nr := coalesce(v_m[2], v_m[5])::integer;
    IF v_t <= 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'tronson'); END IF;
    IF v_nr <= 0 THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'numar'); END IF;
    IF v_m[3] IS NOT NULL THEN
      IF v_m[4] IN ('0', '1') THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'remediere_ambigua'); END IF;
      v_ref := true; v_rem := coalesce(v_m[4]::integer, 1);
    END IF;
    IF p_tronson IS NOT NULL AND v_t <> p_tronson THEN
      RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'alt_tronson', 'tronson', v_t, 'nr', v_nr, 'sufix', '#SCP', 'refacuta', v_ref, 'remediere', v_rem,
                                'serie', 'SCP', 'inlocuieste', NULL::text);
    END IF;
    RETURN jsonb_build_object('stare', 'ok', 'motiv', NULL, 'tronson', v_t, 'nr', v_nr, 'sufix', '#SCP', 'refacuta', v_ref, 'remediere', v_rem,
                              'serie', 'SCP', 'inlocuieste', NULL::text, 'cheie', 'T' || v_t || 'S' || v_nr || '#SCP');
  END IF;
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

-- ─────────── 2. re-normalizarea rândurilor 'nepotrivit' pe care v3.4 le citește altfel (din cod_raw + tronsonul buletinului, toate coloanele derivate) ───────────
DO $renorm$
DECLARE v_n bigint; v_ok bigint; v_mot bigint; v_alt bigint; v_tr text;
BEGIN
  -- r4: clasificarea rândurilor care se schimbă, ÎNAINTE de UPDATE (sub lock-ul din $pre$: nimic nu se schimbă între cele două instrucțiuni):
  --   'ok'    = devenite ok (sudurile suplimentare „/k” citite);
  --   'motiv' = rămân 'nepotrivit' și se schimbă DOAR motiv_cod (toate celelalte coloane identice: ex. format → suplimentara_fara_numar, excepția de
  --             compatibilitate acceptată, sau format → suplimentara_numar / _litera / _ambigua / _format pe codurile cu „/<cifră>”);
  --   'alte'  = rămân 'nepotrivit' cu alte coloane schimbate (alt_tronson cu „/k”: sufixul / remedierea v3.4).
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
    RAISE EXCEPTION '20270229c: re-normalizarea a scris % randuri, clasificarea a numarat % (ok % + doar motivul % + alte coloane %)', v_n, v_ok + v_mot + v_alt, v_ok, v_mot, v_alt;
  END IF;
  -- pentru postcondiție: câte rânduri a scris re-normalizarea și câte au devenit ok
  PERFORM set_config('gazpet.v34_renorm', v_n || '/' || v_ok, true);
  RAISE NOTICE '20270229c: % randuri nepotrivite re-normalizate cu v3.4: % devenite ok, % doar motivul (stare nepotrivit neschimbata, restul coloanelor identice), % alt tronson cu sufixul v3.4', v_n, v_ok, v_mot, v_alt;
  RAISE NOTICE '20270229c: tranzitii (clasa motiv_vechi -> motiv_nou: numar): %', v_tr;
END $renorm$;

-- ─────────── postcondiții ───────────
DO $post$
DECLARE v_n bigint;
BEGIN
  -- tot ce e sud_ / fn_sud_ în afară de normalizator: EXACT amprenta din preflight
  IF pg_temp.v34_tmp_amprenta() IS DISTINCT FROM current_setting('gazpet.v34_amprenta', true)
     OR coalesce(current_setting('gazpet.v34_amprenta', true), '') !~ '^[0-9a-f]{32}$' THEN
    RAISE EXCEPTION '20270229c post: obiectele sud_ / fn_sud_ (in afara normalizatorului) s-au schimbat';
  END IF;
  -- normalizatorul = corpul acestei migrări, INVOKER, IMMUTABLE, plpgsql, cale sigură, proprietar postgres, EXECUTE doar authenticated (ca v3.3)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                  WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)') AND md5(replace(p.prosrc, chr(13), '')) = '13699c3893285b9ce2e1c868e3392e37'
                    AND NOT p.prosecdef AND p.provolatile = 'i' AND l.lanname = 'plpgsql' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                    AND pg_get_userbyid(p.proowner) = 'postgres' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
                    AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                    AND p.proacl::text = '{postgres=X/postgres,authenticated=X/postgres}') THEN  -- r2: ACL-ul EXACT (păstrat de CREATE OR REPLACE)
    RAISE EXCEPTION '20270229c post: normalizatorul nu e corpul din aceasta migrare (sau atributele / drepturile s-au schimbat)';
  END IF;
  -- DATELE (r4): rândurile 'nepotrivit' și cele scrise de această tranzacție (re-normalizate) = v3.4; rândurile 'ok' de dinainte: octet cu octet,
  -- neatinse (mai jos, md5 + xmin) — pe ele v3.4 = v3.3 (paritatea dovedită; niciunul nu are formă v3.4, verificat în preflight)
  SELECT count(*) INTO v_n
    FROM public.sud_buletin_randuri r
    JOIN public.sud_buletine b ON b.id = r.buletin_id
    JOIN public.executie_tronsoane t ON t.id = b.tronson_id
    CROSS JOIN LATERAL (SELECT public.fn_sud_cod_normalizeaza(r.cod_raw, public.fn_sud_tronson_nr(t.cod)) AS n) x
   WHERE (r.stare_cod = 'nepotrivit' OR r.xmin::text = (txid_current() % 4294967296)::text) AND (r.stare_cod, r.motiv_cod, r.tronson_nr, r.nr, r.sufix, r.refacuta, r.remediere::integer, r.cheie)
         IS DISTINCT FROM (x.n->>'stare', x.n->>'motiv', CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'tronson')::integer END,
                           CASE WHEN x.n->>'stare' = 'ok' THEN (x.n->>'nr')::integer END, coalesce(x.n->>'sufix', ''),
                           coalesce((x.n->>'refacuta')::boolean, false), coalesce((x.n->>'remediere')::integer, 0), x.n->>'cheie');
  IF v_n > 0 THEN RAISE EXCEPTION '20270229c post: % randuri din sud_buletin_randuri nu corespund normalizatorului v3.4', v_n; END IF;
  -- r4: rândurile 'ok' de DINAINTE rămân OCTET CU OCTET (rândul întreg, to_jsonb) și NEATINSE: cele nescrise de această tranzacție (xmin ≠ tranzacția
  -- livrării) au exact numărul + md5 din preflight; cele scrise de ea sunt exact cele re-normalizate (număr), iar dintre ele 'ok' exact cele
  -- devenite ok. Un rând 'ok' vechi rescris (chiar cu aceleași valori) iese din primul set → numărul / md5 diferă → refuz.
  IF coalesce(current_setting('gazpet.v34_ok', true), '') !~ '^[0-9]+/[0-9a-f]{32}$'
     OR coalesce(current_setting('gazpet.v34_renorm', true), '') !~ '^[0-9]+/[0-9]+$'
     OR (SELECT count(*) || '/' || md5(coalesce(string_agg(to_jsonb(r)::text, chr(10) ORDER BY r.id), ''))
           FROM public.sud_buletin_randuri r WHERE r.stare_cod = 'ok' AND r.xmin::text <> (txid_current() % 4294967296)::text)
        IS DISTINCT FROM current_setting('gazpet.v34_ok', true) THEN
    RAISE EXCEPTION '20270229c post: randurile ok de dinainte nu mai sunt octet cu octet cele din preflight (sau au fost rescrise)';
  END IF;
  IF (SELECT count(*) || '/' || count(*) FILTER (WHERE r.stare_cod = 'ok') FROM public.sud_buletin_randuri r WHERE r.xmin::text = (txid_current() % 4294967296)::text)
     IS DISTINCT FROM current_setting('gazpet.v34_renorm', true) THEN
    RAISE EXCEPTION '20270229c post: randurile scrise de migrare nu sunt exact cele re-normalizate (asteptat %)', current_setting('gazpet.v34_renorm', true);
  END IF;
  -- cheile din celelalte tabele NU se schimbă sub v3.4: aceeași amprentă ca în preflight (calculată acolo cu v3.3), pe rândurile existente atunci
  IF (SELECT split_part(current_setting('gazpet.v34_coord', true), '/', 1) || '/' || md5(coalesce(string_agg(c.id || ':' || coalesce(public.fn_sud_cod_normalizeaza(c.cod, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-'), ',' ORDER BY c.id), ''))
        FROM public.sud_coordonate c LEFT JOIN public.executie_tronsoane t ON t.id = c.tronson_id
       WHERE c.id <= split_part(current_setting('gazpet.v34_coord', true), '/', 1)::bigint) IS DISTINCT FROM current_setting('gazpet.v34_coord', true) THEN
    RAISE EXCEPTION '20270229c post: cheile coordonatelor (recalculate din cod) difera intre v3.3 si v3.4';
  END IF;
  IF (SELECT split_part(current_setting('gazpet.v34_elim', true), '/', 1) || '/' || md5(coalesce(string_agg(e.id || ':' || coalesce(public.fn_sud_cod_normalizeaza(e.cheie, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-')
                || '=' || coalesce((SELECT string_agg(coalesce(public.fn_sud_cod_normalizeaza(k, public.fn_sud_tronson_nr(t.cod))->>'cheie', '-'), ';' ORDER BY o)
                                      FROM unnest(e.inlocuita_de) WITH ORDINALITY u(k, o)), ''), ',' ORDER BY e.id), ''))
        FROM public.sud_suduri_eliminate e LEFT JOIN public.executie_tronsoane t ON t.id = e.tronson_id
       WHERE e.id <= split_part(current_setting('gazpet.v34_elim', true), '/', 1)::bigint) IS DISTINCT FROM current_setting('gazpet.v34_elim', true) THEN
    RAISE EXCEPTION '20270229c post: cheile sudurilor eliminate (citite inapoi) difera intre v3.3 si v3.4';
  END IF;
  -- lock-ul din $pre$ e încă ținut de această tranzacție (L01: nimic nu s-a putut strecura între preflight și re-normalizare)
  IF NOT EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = 'public.sud_buletin_randuri'::regclass AND l.pid = pg_backend_pid()
                   AND l.mode = 'AccessExclusiveLock' AND l.granted) THEN
    RAISE EXCEPTION '20270229c post: lock-ul ACCESS EXCLUSIVE pe sud_buletin_randuri nu mai e tinut de tranzactia livrarii';
  END IF;
  IF (SELECT count(*) FROM pg_locks l WHERE l.pid = pg_backend_pid() AND l.granted AND l.mode = 'ExclusiveLock'
        AND l.relation IN ('public.sud_buletine'::regclass, 'public.executie_tronsoane'::regclass)) <> 2 THEN
    RAISE EXCEPTION '20270229c post: lock-urile EXCLUSIVE pe sud_buletine / executie_tronsoane (sursele tronsonului) nu mai sunt tinute';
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
    RAISE EXCEPTION '20270229c post: normalizatorul nu da rezultatele asteptate pe cazurile de baza (v3.3)';
  END IF;
  -- v3.3 (neschimbate): cele 4 forme de pe buletinele T10 + citirea înapoi + refuzurile păstrate
  IF public.fn_sud_cod_normalizeaza('T10S82/ANOU', 10) IS DISTINCT FROM
       '{"nr": 82, "cheie": "T10S82/ANOU", "motiv": null, "serie": "S", "stare": "ok", "sufix": "/ANOU", "tronson": 10, "refacuta": false, "remediere": 0, "inlocuieste": "T10S82/A"}'::jsonb
     OR public.fn_sud_cod_normalizeaza('T10SX1NOU', 10) IS DISTINCT FROM
       '{"nr": 1, "cheie": "T10S1#SXNOU", "motiv": null, "serie": "SX", "stare": "ok", "sufix": "#SXNOU", "tronson": 10, "refacuta": false, "remediere": 0, "inlocuieste": "T10S1#SX"}'::jsonb
     OR public.fn_sud_cod_normalizeaza('T10SX2NOU', 10)->>'cheie' IS DISTINCT FROM 'T10S2#SXNOU'
     OR public.fn_sud_cod_normalizeaza('T10SX3NOU', 10)->>'cheie' IS DISTINCT FROM 'T10S3#SXNOU'
     OR public.fn_sud_cod_normalizeaza('T10S1#SXNOU', 10)->>'cheie' IS DISTINCT FROM 'T10S1#SXNOU'
     OR public.fn_sud_cod_normalizeaza('T10SX1NOU', 9)->>'motiv' IS DISTINCT FROM 'alt_tronson'
     OR public.fn_sud_cod_normalizeaza('T10SX1', 10)->>'motiv' IS DISTINCT FROM 'format'
     OR public.fn_sud_cod_normalizeaza('T10S82/RNOU', 10)->>'motiv' IS DISTINCT FROM 'format'
     OR public.fn_sud_cod_normalizeaza('SX1NOU', 10)->>'motiv' IS DISTINCT FROM 'format' THEN
    RAISE EXCEPTION '20270229c post: normalizatorul nu da rezultatele asteptate pe cazurile v3.3';
  END IF;
  -- v3.4: seria „SCP” (scrisă, cu prefixul firmei, cu remediere), citirea înapoi și refuzurile păstrate
  IF public.fn_sud_cod_normalizeaza('T4SCP1', 4) IS DISTINCT FROM
       '{"nr": 1, "cheie": "T4S1#SCP", "motiv": null, "serie": "SCP", "stare": "ok", "sufix": "#SCP", "tronson": 4, "refacuta": false, "remediere": 0, "inlocuieste": null}'::jsonb
     OR public.fn_sud_cod_normalizeaza('GAZPET TR4 SCP2', 4) IS DISTINCT FROM
       '{"nr": 2, "cheie": "T4S2#SCP", "motiv": null, "serie": "SCP", "stare": "ok", "sufix": "#SCP", "tronson": 4, "refacuta": false, "remediere": 0, "inlocuieste": null}'::jsonb
     OR public.fn_sud_cod_normalizeaza('TR4 SCP1R2', 4) IS DISTINCT FROM
       '{"nr": 1, "cheie": "T4S1#SCP", "motiv": null, "serie": "SCP", "stare": "ok", "sufix": "#SCP", "tronson": 4, "refacuta": true, "remediere": 2, "inlocuieste": null}'::jsonb
     OR public.fn_sud_cod_normalizeaza('T4S1#SCP', 4)->>'cheie' IS DISTINCT FROM 'T4S1#SCP'
     OR public.fn_sud_cod_normalizeaza('T4S1', 4)->>'cheie' IS DISTINCT FROM 'T4S1'
     OR public.fn_sud_cod_normalizeaza('T4SCP1', 5)->>'motiv' IS DISTINCT FROM 'alt_tronson'
     OR public.fn_sud_cod_normalizeaza('T4SCP1R1', 4)->>'motiv' IS DISTINCT FROM 'remediere_ambigua'
     OR public.fn_sud_cod_normalizeaza('T4SCP0', 4)->>'motiv' IS DISTINCT FROM 'numar'
     OR public.fn_sud_cod_normalizeaza('SCP1', 4)->>'motiv' IS DISTINCT FROM 'format'
     OR public.fn_sud_cod_normalizeaza('T4SCP1A', 4)->>'motiv' IS DISTINCT FROM 'format'
     OR public.fn_sud_cod_normalizeaza('T4SCP1NOU', 4)->>'motiv' IS DISTINCT FROM 'format'
     OR public.fn_sud_cod_normalizeaza('T4SC1', 4)->>'motiv' IS DISTINCT FROM 'format'
     OR public.fn_sud_cod_normalizeaza('T4SP1', 4)->>'motiv' IS DISTINCT FROM 'format' THEN
    RAISE EXCEPTION '20270229c post: normalizatorul nu da rezultatele asteptate pe cazurile v3.4';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229c_izometrie_cod_sudura_v34:' || txid_current() THEN
    RAISE EXCEPTION '20270229c: garda final invalida';
  END IF;
  RAISE NOTICE '20270229c: sfarsit la % ms de la BEGIN, lock-uri puternice tinute de % ms', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
  DROP FUNCTION pg_temp.v34_tmp_amprenta();
END $post$;
