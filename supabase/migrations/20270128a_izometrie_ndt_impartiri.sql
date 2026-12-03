-- Version 20270128120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   PLAFONUL EXTINS (15000 ms, doar în fereastra 21:00–06:00 Europe/Bucharest, docs/LIVRARE_L15_V2.md §9): aceeași amprentă globală L15 v2 ca la
--   20270114a / 20270115b / 20270121a / 20270124a / 20270125a, a cărei probă cu ROLLBACK pe producție a depășit plafonul standard de 5000 ms.
--   supabase/migrations/20270128a_izometrie_ndt_impartiri.l15.tsv (manifestul îl generează coordonatorul pe clonă, docs/LIVRARE_L15_V2.md §5).
--   Numărul: 20270128a, rezervat de chat pentru PR #1255 (verificat liber pe toate branch-urile origin).
-- ORDINEA pe producție (docs/izometrie/NDT_IMPARTE_PDF.md §Livrare): (1) funcția edge izo-ndt-citeste nouă (fără migrare: modul „imparte” dă
--   „actualizare_in_curs” ÎNAINTEA oricărui cost) → (2) ACEASTĂ migrare → (3) merge-ul ecranului. Starea cerută = producția din 02.12.2026:
--   20270114a + 20270115b + 20270116a + 20270120a + 20270121a + 20270124a (+ 20270122a / 20270123a / 20270126a, independente: prefixe ctc_) aplicate;
--   20270125a (normalizatorul v3.1) poate fi aplicată sau nu (clona 176 nu o are): migrarea NU atinge și NU cere normalizatorul, doar îl anunță.
-- 20270128a_izometrie_ndt_impartiri — Izometrie, buletine NDT: idempotența împărțirii unui PDF cu mai multe buletine (modul „imparte” al funcției
--   edge izo-ndt-citeste), ÎN TABEL, cu CAS (review PR #1255 r1: idempotența în obiecte Storage putea fi ștearsă ca „orfan” după 2 ore → a doua
--   plată cu aceeași cheie; rezultatul nesalvat era raportat ca succes). Decizia proprietarului: varianta A (tabel), 02.12.2026.
-- Ce face:
--   * Tabel NOU public.sud_impartiri (prefix sud_, NICIUN FK spre executie_* / izo_*, niciun ALTER pe ele): o cerere de citire AI a antetelor unui
--     PDF = un rând, cu cheia de cerere (UUID generat de ecran, refolosit la reluare, L04) unică. Legătura cererii: proiectul / tronsonul (din cale),
--     fișierul sursă + amprenta lui (SHA-256 verificat de edge pe conținut), numărul de pagini, modelul. Stările: rezervat (înaintea apelului
--     plătit) → gata (citirea paginilor validată) | esuat (cod de eroare + costul). Clienții au DOAR SELECT (RLS: fn_sud_drept_buletine).
--   * fn_sud_impartire_rezerva(cheie, cale, amprenta, pagini, model) (DEFINER, dreptul buletinelor pe proiectul din cale): cheia existentă = aceeași
--     cerere → starea ei (gata = citirea salvată, fără al doilea apel AI și fără a doua rezervare de plafon; rezervat = in_curs / necunoscut după
--     5 minute; esuat); cheie nouă → rând rezervat, fără altă cerere rezervată proaspătă pe aceeași sursă, cel mult 3 cereri care costă pe sursă.
--   * fn_sud_impartire_salveaza(cheie, rezultat, cost, cost_cunoscut, eroare) (DEFINER): închide cererea proprie rezervată: gata (rezultatul trece
--     fn_sud_impartire_valida) sau esuat (codul de eroare). Repetarea identică = același id (reluarea salvării după rețea, L05).
--   * fn_sud_impartire_valida(rezultat, pagini) (IMMUTABLE, pură): forma exactă a citirii paginilor din funcția edge (valideazaRezultatImpartire
--     din imparte.ts; paritate pe supabase/tests/20270128a_impartiri_cazuri.json, rulat pe ambele părți). NULL = validă, altfel motivul.
-- Identitate: auth.uid() obligatoriu în fiecare funcție; autorul, momentele, starea, proiectul / tronsonul (din cale) le pune serverul. Funcția edge
--   cheamă rezervarea și salvarea cu JWT-ul apelantului (nu service_role). Limită declarată (ca la sud_citiri): rezultatul salvat e declarat de
--   apelant (care are oricum dreptul buletinelor și corectează granițele de mână); serverul îi verifică forma și legătura cu sursa, nu proveniența.
-- Concurență (L01 / L06): rezervarea și salvarea iau ÎNTÂI lock-ul consultativ al sursei (proiect + amprentă), apoi rândul cererii; nicio altă
--   tabelă blocată (executie_tronsoane doar citită).
-- Revenire: supabase/revenire/20270128a_izometrie_ndt_impartiri_ROLLBACK.sql (refuză dacă sud_impartiri are rânduri).
-- Probe: scripts/pglite/test_izometrie_ndt_impartiri_local.mjs (pe 20270114a … 20270124a aplicate ca runnerul, cu și fără 20270125a); dry-run pe
--   clonă: supabase/tests/20270128a_izometrie_ndt_impartiri_dryrun.sql.
DO $pre$
DECLARE v_plafon text; v_f bigint; v_s bigint; v_norm text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270128a_izometrie_ndt_impartiri:' || txid_current() THEN
    RAISE EXCEPTION '20270128a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270128a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270128a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270128a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270128a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270128a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.executie_tronsoane') IS NULL OR to_regclass('public.profiles') IS NULL OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION '20270128a: dependente lipsa (executie_tronsoane, profiles, auth.uid)';
  END IF;
  -- reaplicare: nimic din această migrare nu există încă
  IF to_regclass('public.sud_impartiri') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_impartire\_%') THEN
    RAISE EXCEPTION '20270128a: sud_impartiri / fn_sud_impartire_* exista deja (reaplicare)';
  END IF;
  -- starea producției: cele 12 tabele sud_ (listă + LIKE), EXACT 27 de funcții fn_sud_ (26 + fn_sud_drept_buletine din 20270121a; 20270124a /
  -- 20270125a nu adaugă funcții); numerele se țin minte pentru postcondiție. Prefixele numărate NU prind obiectele ctc_* (20270122a / 23a / 26a).
  SELECT count(*) INTO v_f FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%';
  SELECT count(*) INTO v_s FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S' AND c.relname LIKE 'sud\_%';
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN
        ('sud_metode_proiect', 'sud_buletine', 'sud_buletin_randuri', 'sud_suduri_eliminate', 'sud_export_deblocari', 'sud_exporturi', 'sud_citiri',
         'sud_coordonate_incarcari', 'sud_coordonate', 'sud_clase_surse', 'sud_clase_interval', 'sud_pachete_subcontractor')) <> 12
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 12
     OR v_f <> 27
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_sud_drept_buletine') <> 1 THEN
    RAISE EXCEPTION '20270128a: starea 20270114a + 20270115b + 20270116a + 20270120a + 20270121a + 20270124a lipseste sau are obiecte sud_ in plus (12 tabele / 27 functii fn_sud_)';
  END IF;
  -- dreptul folosit aici (L15: corp + callee tranzitive, constantele livrate): fn_sud_drept_buletine (20270121a) → fn_sud_drept (20270114a) + _hr_azi
  -- (20261018a, INVOKER; EXECUTE și pentru alte roluri, ca în producție) + rubrica ctc_responsabili cu RLS
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.ctc_responsabili') AND c.relkind = 'r' AND c.relrowsecurity)
     OR EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_drept_buletine(bigint)', '8c722a84c21eef3321683e8c42df2899', 'sql', true, 's', true),
          ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349', 'sql', true, 's', true),
          ('public._hr_azi()', 'b4ab0dd33f1f608407aa6d6f29d4ed04', 'sql', false, 's', true)) a(semnatura, amprenta, limbaj, definer, vol, cu_auth)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
           OR l.lanname IS DISTINCT FROM a.limbaj OR p.prosecdef IS DISTINCT FROM a.definer OR p.provolatile IS DISTINCT FROM a.vol
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.cu_auth
           OR (a.semnatura <> 'public._hr_azi()' AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')))) THEN
    RAISE EXCEPTION '20270128a: fn_sud_drept_buletine (20270121a) / fn_sud_drept (20270114a) / _hr_azi / ctc_responsabili lipsesc sau nu au amprentele livrate; nimic schimbat';
  END IF;
  -- lanțul TRANZITIV al lui fn_sud_drept (L15): fn_executie_proiect_permis → callee-urile 20261209a și fn_executie_pachete_acces (20261029a)
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155', true, true, 'boolean'),
          ('public.fn_executie_acces_nerestrans()', 'b863c5324684dbf4eb9af81474fbc4e1', true, true, 'boolean'),
          ('public.fn_executie_acces_nerestrans_cont(uuid)', '9a07e0089139e54ba5c6a0cfaaf093cc', false, false, 'boolean'),
          ('public.fn_executie_acces_lista(boolean)', 'd9e123a46b83530a7203d4a24da5cf9b', true, false, 'bigint[]'),
          ('public.fn_executie_acces_lista_cont(uuid, boolean)', 'e7cf9b852002a1c1cbe781772c33bf0c', false, false, 'bigint[]'),
          ('public.fn_executie_pachete_acces(boolean)', 'c7ea33f39d888cb40d065ff4d02dd7b1', true, true, 'boolean')) a(semnatura, amprenta, definer, cu_auth, tip)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
           OR p.prolang IS DISTINCT FROM (SELECT l.oid FROM pg_language l WHERE l.lanname = 'sql')
           OR p.prosecdef IS DISTINCT FROM a.definer OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
           OR p.provolatile IS DISTINCT FROM 's' OR p.prorettype IS DISTINCT FROM to_regtype(a.tip)::oid
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR has_function_privilege('anon', p.oid, 'EXECUTE')
           OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.cu_auth) THEN
    RAISE EXCEPTION '20270128a: lantul de drept (fn_executie_proiect_permis + callee 20261209a, fn_executie_pachete_acces 20261029a) lipseste sau nu e cel revizuit';
  END IF;
  -- coloanele citite de rezervare (tronsonul aparține proiectului din cale)
  IF (SELECT count(*) FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'executie_tronsoane'
        AND i.column_name IN ('id', 'proiect_id') AND i.data_type IN ('bigint', 'integer')) <> 2 THEN
    RAISE EXCEPTION '20270128a: coloanele executie_tronsoane (id, proiect_id) lipsesc sau au alt tip';
  END IF;
  -- normalizatorul codului de sudură: NEATINS și NECERUT; doar anunțat (v3 = 20270124a, v3.1 = 20270125a)
  SELECT CASE md5(replace(p.prosrc, chr(13), '')) WHEN '63b33ad0eec37e1548c62632622671b4' THEN 'v3 (20270124a)'
              WHEN 'ee4d7801465449621adc859a79071fd5' THEN 'v3.1 (20270125a)' ELSE 'alt corp' END
    INTO v_norm FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)');
  PERFORM set_config('gazpet.imp_nr_fn_sud', v_f::text, true);
  PERFORM set_config('gazpet.imp_nr_secv_sud', v_s::text, true);
  RAISE NOTICE '20270128a: % functii fn_sud_, % secvente sud_; normalizatorul (neatins): %', v_f, v_s, coalesce(v_norm, 'lipsa');
  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN RAISE EXCEPTION '20270128a: portile Izometrie (fn_izo_porti_lipsa) lipsesc'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270128a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- ─────────── tabelul cererilor de împărțire ───────────
-- Calea sursei: EXACT forma ecranului (<proiect>/<tronson>/<uuid>.pdf, ca RE_CALE_SURSA din imparte.ts); proiectul și tronsonul rândului = cele din cale.
CREATE TABLE public.sud_impartiri (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proiect_id bigint NOT NULL,
  tronson_id bigint NOT NULL,
  cheie_idempotenta uuid NOT NULL,
  fisier_path text NOT NULL,
  fisier_sha256 text NOT NULL CHECK (fisier_sha256 ~ '^[0-9a-f]{64}$'),
  nr_pagini integer NOT NULL CHECK (nr_pagini BETWEEN 1 AND 40),
  model text NOT NULL CHECK (model ~ '^claude-[a-z0-9.-]{1,60}$'),
  stare text NOT NULL DEFAULT 'rezervat' CHECK (stare IN ('rezervat', 'gata', 'esuat')),
  rezultat jsonb,
  cost_usd numeric CHECK (cost_usd >= 0 AND cost_usd <= 1000),
  cost_cunoscut boolean,
  eroare_cod text CHECK (eroare_cod ~ '^[a-z_]{1,60}$'),
  creat_de uuid NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  incheiat_la timestamptz,
  CONSTRAINT sud_impartiri_cheie_uq UNIQUE (cheie_idempotenta),
  CONSTRAINT sud_impartiri_cale_ck CHECK (
    fisier_path ~ '^[1-9][0-9]{0,17}/[1-9][0-9]{0,17}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]pdf$'
    AND split_part(fisier_path, '/', 1) = proiect_id::text AND split_part(fisier_path, '/', 2) = tronson_id::text),
  CONSTRAINT sud_impartiri_stare_ck CHECK (
    (stare = 'rezervat' AND rezultat IS NULL AND cost_usd IS NULL AND cost_cunoscut IS NULL AND eroare_cod IS NULL AND incheiat_la IS NULL)
    OR (stare = 'gata' AND rezultat IS NOT NULL AND cost_usd IS NOT NULL AND cost_cunoscut IS NOT NULL AND eroare_cod IS NULL AND incheiat_la IS NOT NULL)
    OR (stare = 'esuat' AND rezultat IS NULL AND cost_usd IS NOT NULL AND cost_cunoscut IS NOT NULL AND eroare_cod IS NOT NULL AND incheiat_la IS NOT NULL))
);
CREATE INDEX sud_impartiri_sursa_ix ON public.sud_impartiri (proiect_id, fisier_sha256, id);

-- Forma rezultatului salvat = citirea paginilor scoasă de valideazaPaginiAi din funcția edge: { versiune: 1, pagini: [ … ] }, EXACT nr_pagini
-- pagini, fiecare cu EXACT cele 10 chei, în ordine (pagina = 1..N), sursa 'ai'; „ilizibila” = tip fara_text cu motivul 'ilizibila', altfel motiv null.
-- Textele: null sau 1..N caractere (puncte de cod), cu cel puțin un caracter în afara spațiului / tab / CR / LF. Peste limită = invalid (L21).
-- Ordinea evaluării e garantată prin CASE (castul numai pe numere). NULL = valid; altfel motivul (pentru mesajul RPC-ului).
CREATE FUNCTION public.fn_sud_impartire_valida(p_rezultat jsonb, p_nr_pagini integer) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$
DECLARE x jsonb; v_i integer := 0; v_m text[]; v_ne constant text := '[^ ' || chr(9) || chr(10) || chr(13) || ']';
BEGIN
  IF p_nr_pagini IS NULL OR p_nr_pagini < 1 OR p_nr_pagini > 40 THEN RETURN 'nr_pagini'; END IF;
  IF p_rezultat IS NULL OR jsonb_typeof(p_rezultat) IS DISTINCT FROM 'object' THEN RETURN 'rezultatul nu e obiect'; END IF;
  IF octet_length(p_rezultat::text) > 200000 THEN RETURN 'rezultatul are peste 200 KB'; END IF;
  IF NOT (p_rezultat ?& ARRAY['versiune', 'pagini'])
     OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_rezultat) k WHERE k NOT IN ('versiune', 'pagini')) THEN
    RETURN 'cheile rezultatului';
  END IF;
  IF jsonb_typeof(p_rezultat->'versiune') IS DISTINCT FROM 'number' OR (p_rezultat->>'versiune')::numeric <> 1 THEN RETURN 'versiune'; END IF;
  IF jsonb_typeof(p_rezultat->'pagini') IS DISTINCT FROM 'array' OR jsonb_array_length(p_rezultat->'pagini') <> p_nr_pagini THEN
    RETURN 'pagini: altul decat numarul de pagini al sursei';
  END IF;
  FOR x IN SELECT e FROM jsonb_array_elements(p_rezultat->'pagini') WITH ORDINALITY u(e, o) ORDER BY o LOOP
    v_i := v_i + 1;
    IF jsonb_typeof(x) IS DISTINCT FROM 'object' THEN RETURN format('pagina %s nu e obiect', v_i); END IF;
    IF NOT (x ?& ARRAY['pagina', 'tip', 'metoda', 'metoda_document', 'numar', 'data', 'anexa_pagina', 'anexa_din', 'sursa', 'motiv'])
       OR EXISTS (SELECT 1 FROM jsonb_object_keys(x) k WHERE k NOT IN ('pagina', 'tip', 'metoda', 'metoda_document', 'numar', 'data', 'anexa_pagina',
                                                                       'anexa_din', 'sursa', 'motiv')) THEN
      RETURN format('pagina %s: chei', v_i);
    END IF;
    IF (CASE WHEN jsonb_typeof(x->'pagina') <> 'number' THEN true ELSE (x->>'pagina')::numeric <> v_i END) THEN RETURN format('pagina %s: ordine', v_i); END IF;
    IF jsonb_typeof(x->'tip') <> 'string' OR x->>'tip' NOT IN ('raport', 'anexa', 'alta', 'fara_text') THEN RETURN format('pagina %s: tip', v_i); END IF;
    IF jsonb_typeof(x->'sursa') <> 'string' OR x->>'sursa' <> 'ai' THEN RETURN format('pagina %s: sursa', v_i); END IF;
    IF (CASE WHEN x->>'tip' = 'fara_text' THEN jsonb_typeof(x->'motiv') <> 'string' OR x->>'motiv' <> 'ilizibila'
            ELSE jsonb_typeof(x->'motiv') <> 'null' END) THEN
      RETURN format('pagina %s: motiv', v_i);
    END IF;
    IF jsonb_typeof(x->'metoda') <> 'null' AND (jsonb_typeof(x->'metoda') <> 'string' OR x->>'metoda' NOT IN ('PM', 'PA-UT', 'UT', 'PT', 'RT', 'VT')) THEN
      RETURN format('pagina %s: metoda', v_i);
    END IF;
    IF EXISTS (SELECT 1 FROM (VALUES ('metoda_document', 60), ('numar', 30)) t(k, n)
                WHERE jsonb_typeof(x->t.k) <> 'null'
                  AND (jsonb_typeof(x->t.k) <> 'string' OR length(x->>t.k) < 1 OR length(x->>t.k) > t.n OR x->>t.k !~ v_ne)) THEN
      RETURN format('pagina %s: text de alt tip, gol sau prea lung', v_i);
    END IF;
    IF jsonb_typeof(x->'data') <> 'null' THEN
      IF jsonb_typeof(x->'data') <> 'string' THEN RETURN format('pagina %s: data', v_i); END IF;
      v_m := regexp_match(x->>'data', '^([0-9]{4})-([0-9]{2})-([0-9]{2})$');
      IF v_m IS NULL THEN RETURN format('pagina %s: data', v_i); END IF;
      IF v_m[1]::int < 2000 OR v_m[1]::int > 2100 OR v_m[2]::int NOT BETWEEN 1 AND 12 OR v_m[3]::int < 1 THEN RETURN format('pagina %s: data', v_i); END IF;
      IF v_m[3]::int > extract(day FROM make_date(v_m[1]::int, v_m[2]::int, 1) + interval '1 month - 1 day') THEN RETURN format('pagina %s: data', v_i); END IF;
    END IF;
    IF EXISTS (SELECT 1 FROM unnest(ARRAY['anexa_pagina', 'anexa_din']) k
                WHERE CASE WHEN jsonb_typeof(x->k) = 'null' THEN false WHEN jsonb_typeof(x->k) <> 'number' THEN true
                           ELSE (x->>k)::numeric <> trunc((x->>k)::numeric) OR (x->>k)::numeric < 1 OR (x->>k)::numeric > 999 END) THEN
      RETURN format('pagina %s: anexa_pagina / anexa_din', v_i);
    END IF;
  END LOOP;
  RETURN NULL;
END $f$;

-- Rezervarea cererii, ÎNAINTEA rezervării de plafon și a apelului plătit (L04 / L22). Ordinea lock-urilor (L06): lock-ul consultativ al sursei
-- (proiect + amprentă) → rândul cererii (citire / INSERT). Dreptul se verifică înaintea lock-ului (nu depinde de rânduri blocate; un cont fără drept
-- nu ia lock-uri). Întoarce {rezultat: nou | gata | in_curs | necunoscut | esuat, id, ...}; „necunoscut” = cerere rezervată mai veche de 5 minute
-- (funcția edge se oprește la ~150 s): costul ei rămâne necunoscut, nu se reia automat (L05), o împărțire nouă cere o cheie nouă.
CREATE FUNCTION public.fn_sud_impartire_rezerva(p_cheie uuid, p_fisier_path text, p_sha256 text, p_nr_pagini integer, p_model text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_m text[]; v_proiect bigint; v_tronson bigint; c public.sud_impartiri%ROWTYPE; v_id bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  v_m := regexp_match(coalesce(p_fisier_path, ''), '^([1-9][0-9]{0,17})/([1-9][0-9]{0,17})/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]pdf$');
  IF p_cheie IS NULL OR v_m IS NULL OR p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$' OR p_nr_pagini IS NULL OR p_nr_pagini NOT BETWEEN 1 AND 40
     OR p_model IS NULL OR p_model !~ '^claude-[a-z0-9.-]{1,60}$' THEN
    RAISE EXCEPTION 'sud: cerere de impartire invalida (cheie, cale, amprenta, pagini, model)' USING ERRCODE = '22023';
  END IF;
  v_proiect := v_m[1]::bigint; v_tronson := v_m[2]::bigint;
  -- L09: dreptul buletinelor pe proiectul din CALE (calea Storage e ținta), apoi tronsonul chiar al proiectului; mesaj generic
  IF public.fn_sud_drept_buletine(v_proiect) IS NOT TRUE THEN
    RAISE EXCEPTION 'sud: doar managerul de proiect, responsabilul CTC sau proprietarul' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.executie_tronsoane t WHERE t.id = v_tronson AND t.proiect_id = v_proiect) THEN
    RAISE EXCEPTION 'sud: tronsonul nu e al proiectului din cale' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('sud_impartiri|' || v_proiect::text || '|' || p_sha256, 0));
  SELECT * INTO c FROM public.sud_impartiri WHERE cheie_idempotenta = p_cheie;
  IF FOUND THEN
    -- aceeași cheie = aceeași intenție: alt fișier / amprentă / număr de pagini / model / autor = cheie refolosită (L04: refuz, nu răspunsul altuia)
    IF c.fisier_path <> p_fisier_path OR c.fisier_sha256 <> p_sha256 OR c.nr_pagini <> p_nr_pagini OR c.model <> p_model OR c.creat_de <> auth.uid() THEN
      RAISE EXCEPTION 'sud: cheie_alta_cerere' USING ERRCODE = '22023';
    END IF;
    RETURN jsonb_build_object('rezultat', CASE WHEN c.stare <> 'rezervat' THEN c.stare
                                               WHEN c.creat_la < now() - interval '5 minutes' THEN 'necunoscut' ELSE 'in_curs' END,
      'id', c.id, 'date', c.rezultat, 'cost_usd', c.cost_usd, 'cost_cunoscut', c.cost_cunoscut, 'eroare_cod', c.eroare_cod, 'creat_la', c.creat_la);
  END IF;
  -- o singură cerere în lucru pe sursă (două taburi / două click-uri cu chei diferite nu plătesc de două ori)
  IF EXISTS (SELECT 1 FROM public.sud_impartiri WHERE proiect_id = v_proiect AND fisier_sha256 = p_sha256 AND stare = 'rezervat'
               AND creat_la >= now() - interval '5 minutes') THEN
    RAISE EXCEPTION 'sud: alta impartire a aceluiasi PDF e in curs' USING ERRCODE = '55006';
  END IF;
  -- plafonul pe sursă: cererile care costă sau al căror cost e necunoscut (cele închise înaintea apelului, cu 0 cunoscut, nu se numără)
  IF (SELECT count(*) FROM public.sud_impartiri WHERE proiect_id = v_proiect AND fisier_sha256 = p_sha256
        AND NOT (stare = 'esuat' AND cost_cunoscut IS TRUE AND cost_usd = 0)) >= 3 THEN
    RAISE EXCEPTION 'sud: limita de citiri AI ale antetelor pe acelasi PDF (3) e atinsa' USING ERRCODE = '54000';
  END IF;
  INSERT INTO public.sud_impartiri (proiect_id, tronson_id, cheie_idempotenta, fisier_path, fisier_sha256, nr_pagini, model, creat_de)
  VALUES (v_proiect, v_tronson, p_cheie, p_fisier_path, p_sha256, p_nr_pagini, p_model, auth.uid())
  ON CONFLICT (cheie_idempotenta) DO NOTHING RETURNING id INTO v_id;
  -- conflict = aceeași cheie scrisă concurent pe ALTĂ sursă (pe aceeași sursă lock-ul serializează): refuz, nimic scris
  IF v_id IS NULL THEN RAISE EXCEPTION 'sud: cheie_alta_cerere' USING ERRCODE = '22023'; END IF;
  RETURN jsonb_build_object('rezultat', 'nou', 'id', v_id);
END $f$;

-- Închiderea cererii proprii rezervate: gata (rezultatul valid) sau esuat (cod de eroare). Costul: cunoscut (usage) sau necunoscut (= rezerva).
-- Repetarea identică după un răspuns pierdut = același id; altă închidere a unei cereri încheiate = 55000. Se poate închide și după 5 minute
-- (reluarea salvării din ecran, cu rezultatul primit). Ordinea lock-urilor (L06): lock-ul consultativ al sursei → rândul cererii FOR UPDATE.
CREATE FUNCTION public.fn_sud_impartire_salveaza(p_cheie uuid, p_rezultat jsonb, p_cost_usd numeric, p_cost_cunoscut boolean, p_eroare text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE c public.sud_impartiri%ROWTYPE; v_proiect bigint; v_sha text; v_rau text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT proiect_id, fisier_sha256 INTO v_proiect, v_sha FROM public.sud_impartiri WHERE cheie_idempotenta = p_cheie;
  IF v_proiect IS NULL THEN RAISE EXCEPTION 'sud: cerere de impartire inexistenta' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('sud_impartiri|' || v_proiect::text || '|' || v_sha, 0));
  SELECT * INTO c FROM public.sud_impartiri WHERE cheie_idempotenta = p_cheie FOR UPDATE;
  IF c.creat_de <> auth.uid() OR public.fn_sud_drept_buletine(c.proiect_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'sud: doar cel care a pornit impartirea o poate inchide' USING ERRCODE = '42501';
  END IF;
  IF p_cost_cunoscut IS NULL OR p_cost_usd IS NULL OR p_cost_usd < 0 OR p_cost_usd > 1000 THEN
    RAISE EXCEPTION 'sud: costul citirii lipseste sau e invalid' USING ERRCODE = '22023';
  END IF;
  IF (p_rezultat IS NULL) = (p_eroare IS NULL) THEN RAISE EXCEPTION 'sud: fie rezultatul, fie codul de eroare' USING ERRCODE = '22023'; END IF;
  IF p_eroare IS NOT NULL AND p_eroare !~ '^[a-z_]{1,60}$' THEN RAISE EXCEPTION 'sud: cod de eroare invalid' USING ERRCODE = '22023'; END IF;
  IF c.stare <> 'rezervat' THEN
    IF (c.stare = 'gata' AND p_rezultat IS NOT NULL AND c.rezultat = p_rezultat AND c.cost_usd = p_cost_usd AND c.cost_cunoscut = p_cost_cunoscut)
       OR (c.stare = 'esuat' AND p_eroare IS NOT NULL AND c.eroare_cod = p_eroare AND c.cost_usd = p_cost_usd AND c.cost_cunoscut = p_cost_cunoscut) THEN
      RETURN c.id;
    END IF;
    RAISE EXCEPTION 'sud: cererea de impartire e deja incheiata (%)', c.stare USING ERRCODE = '55000';
  END IF;
  IF p_eroare IS NOT NULL THEN
    UPDATE public.sud_impartiri SET stare = 'esuat', eroare_cod = p_eroare, cost_usd = p_cost_usd, cost_cunoscut = p_cost_cunoscut, incheiat_la = now()
     WHERE id = c.id;
    RETURN c.id;
  END IF;
  v_rau := public.fn_sud_impartire_valida(p_rezultat, c.nr_pagini);
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION 'sud: rezultatul impartirii are alta forma (%)', v_rau USING ERRCODE = '22023'; END IF;
  UPDATE public.sud_impartiri SET stare = 'gata', rezultat = p_rezultat, cost_usd = p_cost_usd, cost_cunoscut = p_cost_cunoscut, incheiat_la = now()
   WHERE id = c.id;
  RETURN c.id;
END $f$;

-- ─────────── drepturi pe obiecte ───────────
ALTER TABLE public.sud_impartiri ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sud_impartiri FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.sud_impartiri TO authenticated, service_role;
-- secvența de identitate primește ALL din privilegiile implicite: clienții nu o folosesc (scrierile sunt ale funcțiilor DEFINER)
REVOKE ALL ON SEQUENCE public.sud_impartiri_id_seq FROM PUBLIC, anon, authenticated, service_role;
CREATE POLICY sud_impartiri_citire ON public.sud_impartiri FOR SELECT TO authenticated
  USING ((SELECT public.fn_sud_drept_buletine(proiect_id)));

REVOKE ALL ON FUNCTION public.fn_sud_impartire_valida(jsonb, integer), public.fn_sud_impartire_rezerva(uuid, text, text, integer, text),
  public.fn_sud_impartire_salveaza(uuid, jsonb, numeric, boolean, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.fn_sud_impartire_valida(jsonb, integer), public.fn_sud_impartire_rezerva(uuid, text, text, integer, text),
  public.fn_sud_impartire_salveaza(uuid, jsonb, numeric, boolean, text) TO authenticated;

-- ─────────── postcondiții ───────────
DO $post$
DECLARE v_rau text;
BEGIN
  -- tabelele sud_: 13, RLS activ, nefortat, doar SELECT pentru authenticated / service_role (inclusiv cele 12 existente)
  SELECT string_agg(c.relname || ':' || coalesce(a.d, '-'), '; ') INTO v_rau
    FROM pg_class c LEFT JOIN LATERAL (
      SELECT string_agg(x.d, ',' ORDER BY x.d) d FROM (
        SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || '=' || e.privilege_type AS d
          FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e WHERE e.grantee <> c.relowner) x) a ON true
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%'
     AND (NOT c.relrowsecurity OR c.relforcerowsecurity OR a.d IS DISTINCT FROM 'authenticated=SELECT,service_role=SELECT');
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270128a post: drepturile tabelelor sud_: %', v_rau; END IF;
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\_%') <> 13 THEN
    RAISE EXCEPTION '20270128a post: numarul tabelelor sud_ (asteptat 13)';
  END IF;
  -- tabelul nou: proprietar postgres, fără trigger-e, 2 CHECK numite + 6 CHECK de coloană + PK + UNIQUE, nicio cheie străină / de excludere
  -- ('n' = NOT NULL ca constrângere, doar de la PostgreSQL 18: proba PGlite)
  IF pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid = 'public.sud_impartiri'::regclass)) IS DISTINCT FROM 'postgres'
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.sud_impartiri'::regclass)
     OR (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.sud_impartiri'::regclass AND contype = 'c') <> 8
     OR (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.sud_impartiri'::regclass AND contype IN ('p', 'u')) <> 2
     OR EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.sud_impartiri'::regclass AND contype NOT IN ('c', 'p', 'u', 'n')) THEN
    RAISE EXCEPTION '20270128a post: sud_impartiri (proprietar, trigger-e, constrangeri)';
  END IF;
  -- politicile pe sud_impartiri: EXACT una, permisivă, SELECT, authenticated, cu condiția exactă și fără WITH CHECK
  IF (SELECT count(*) FROM pg_policy WHERE polrelid = 'public.sud_impartiri'::regclass) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.sud_impartiri'::regclass AND polname = 'sud_impartiri_citire' AND polcmd = 'r'
                      AND polpermissive AND polroles = ARRAY['authenticated'::regrole::oid] AND polwithcheck IS NULL
                      AND pg_get_expr(polqual, polrelid) = '( SELECT fn_sud_drept_buletine(sud_impartiri.proiect_id) AS fn_sud_drept_buletine)') THEN
    RAISE EXCEPTION '20270128a post: politicile sud_impartiri';
  END IF;
  -- secvențele sud_: una în plus (identitatea tabelului nou), fără niciun drept în afara proprietarului
  SELECT string_agg(c.relname, ', ' ORDER BY c.relname) INTO v_rau FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S' AND c.relname LIKE 'sud\_%'
     AND EXISTS (SELECT 1 FROM aclexplode(coalesce(c.relacl, acldefault('s', c.relowner))) e WHERE e.grantee <> c.relowner);
  IF v_rau IS NOT NULL
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S' AND c.relname LIKE 'sud\_%')::text
        IS DISTINCT FROM ((current_setting('gazpet.imp_nr_secv_sud', true))::bigint + 1)::text THEN
    RAISE EXCEPTION '20270128a post: secventele sud_ (numar sau drepturi): %', coalesce(v_rau, 'numar');
  END IF;
  -- funcțiile fn_sud_: cu 3 mai multe; DEFINER toate în afara celor pure / ajutătoare; cale sigură; proprietar postgres; fără EXECUTE pentru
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
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270128a post: functiile fn_sud_: %', v_rau; END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_sud\_%')::text
     IS DISTINCT FROM ((current_setting('gazpet.imp_nr_fn_sud', true))::bigint + 3)::text THEN
    RAISE EXCEPTION '20270128a post: numarul functiilor fn_sud_ (asteptat +3)';
  END IF;
  -- funcțiile noi: corpurile acestei migrări (md5 pe prosrc fără CR), limbajul, volatilitatea
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_impartire_valida(jsonb, integer)', '2dc1d31488e658121f667bf423639cce', 'i'),
          ('public.fn_sud_impartire_rezerva(uuid, text, text, integer, text)', '078069f31bdfff78727364e5fe07f0b9', 'v'),
          ('public.fn_sud_impartire_salveaza(uuid, jsonb, numeric, boolean, text)', 'c63843ccfe0ec7a8bd33f1dd80cdd7fd', 'v')) a(semnatura, amprenta, vol)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM 'plpgsql'
           OR p.provolatile IS DISTINCT FROM a.vol) THEN
    RAISE EXCEPTION '20270128a post: functiile noi nu au corpurile / atributele acestei migrari';
  END IF;
  -- validarea: un caz valid minim trece, cazurile de bază invalide nu (setul complet, cu paritatea edge ↔ SQL, e în proba PGlite)
  IF public.fn_sud_impartire_valida('{"versiune": 1, "pagini": [{"pagina": 1, "tip": "raport", "metoda": "PM", "metoda_document": "MT", "numar": "331",
        "data": "2026-11-12", "anexa_pagina": null, "anexa_din": null, "sursa": "ai", "motiv": null}]}'::jsonb, 1) IS NOT NULL
     OR public.fn_sud_impartire_valida('{"versiune": 1, "pagini": [{"pagina": 1, "tip": "raport", "metoda": "PM", "metoda_document": "MT", "numar": "331",
        "data": "2026-11-12", "anexa_pagina": null, "anexa_din": null, "sursa": "ai", "motiv": null}]}'::jsonb, 2) IS NULL
     OR public.fn_sud_impartire_valida('{"versiune": 1, "pagini": []}'::jsonb, 1) IS NULL
     OR public.fn_sud_impartire_valida('[]'::jsonb, 1) IS NULL THEN
    RAISE EXCEPTION '20270128a post: validarea rezultatului nu da rezultatele asteptate';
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
    RAISE EXCEPTION '20270128a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270128a_izometrie_ndt_impartiri:' || txid_current() THEN
    RAISE EXCEPTION '20270128a: garda final invalida';
  END IF;
  RAISE NOTICE '20270128a: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
