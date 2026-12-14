-- Version 20270214120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270214a_ofertare_grafic_coada.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al runnerului în aceeași
--   tranzacție, migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă
--   (scripts/livrare_l15_manifest.sh --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai runnerului):
--   supabase/tests/20270214a_ofertare_grafic_coada.l15.obiecte.tsv. Proba locală: scripts/pglite/test_ofertare_grafic_coada_local.mjs. Proba cu două
--   sesiuni (clonă dispensabilă): supabase/tests/20270214a_ofertare_grafic_coada_concurenta.sh. Specificația: docs/ofertare/GRAFIC_AUTOMAT_SPEC.md (§4, §5, §8)
--   + docs/ofertare/GRAFIC_AUTOMAT_ETAPA2.md (schema, stările, worker-ul).
-- LOCK-urile sunt scrise STATIC, la nivelul de sus, câte unul pe linie (forma acceptată de runner); nimic dinamic. Singurul alt LOCK din text e în CORPUL
--   ofertare_grafic_w_rezultat (SHARE pe tabelele surselor la salvare, executat de worker, NU la livrare): validatorul standard îl acceptă; verificarea de zi
--   (--zi-cu-acord, doar cu plafonul extins) l-ar refuza ca formă — migrarea se livrează cu plafonul STANDARD 5000, fără verificarea de zi.
-- Numărul: 20270214a (ultimul pe toate branch-urile origin la 08.12.2026: 20270213a).
-- 20270214a_ofertare_grafic_coada — Ofertare: graficul automat, etapa 2 (coada + worker + generator; decizia owner-ului 24.11.2026, spec §12).
-- Ce face:
--   1. public.ofertare_grafic_coada — o cerere de grafic automat pe licitație (O SINGURĂ cerere vie pe licitație: index unic parțial pe stările vii), cu
--      stările din spec §4 (in_coada → genereaza → calculeaza → verifica → go; asteapta_date / nogo_final = pauze până răspunde omul; eroare / oprit / go =
--      finale), contoarele (iterații, verificări Paw, întoarceri structurale), PLAFONUL de cost pe cerere (implicit 25 $, cumulat peste pauze), costul decontat +
--      rezervat + marcajul „cost necunoscut” (L22), preluarea workerului (token + termen, L03) și ultimul rezultat încheiat (idempotență, L04 / L05).
--   2. public.ofertare_grafic_intrebari — întrebările „se oprește și întreabă” (spec §5.3): ce lipsește, de ce, tipul răspunsului (număr + unitate / dată /
--      alegere / text), unde se salvează; o cheie canonică unică pe cerere (L16); răspunsul omului, cu cine și când.
--   3. public.ofertare_grafic_apeluri — jurnalul apelurilor AI plătite: rezervarea ÎNAINTEA apelului (cheie UUID per intenție, L04), decontarea o dată, „necunoscut”
--      = rezervarea întreagă socotită cost (L22). Decontarea scrie și în ai_usage_log (același pas, L02).
--   4. Garda pe public.grafic_versiuni (trigger BEFORE INSERT OR UPDATE, SECURITY INVOKER): versiunile cu mod 'ai' nu le scrie / schimbă direct niciun client
--      (anon / authenticated / service_role); doar RPC-ul workerului (DEFINER, proprietar postgres). Proveniența versiunii AI = serverul (L08). Plus politica
--      RESTRICTIVĂ grafic_ver_ai_doar_ofertare (SELECT, authenticated): rândurile 'ai' le citește doar cine are acces Ofertare (ca coada); rândurile vechi ca azi.
--   5. RPC-uri pentru OAMENI (authenticated; identitatea = auth.uid(), niciodată un parametru, L08):
--      ofertare_grafic_porneste(licitație, mod, plafon) — poarta pe cheltuială fn_ofertare_poate_cheltui (owner / responsabil 1-2 numit de owner sau de un
--        admin Ofertare; CLAUDE.md pct. 10); a doua pornire întoarce cererea vie existentă; plafonul diferit de 25 $ doar de owner;
--      ofertare_grafic_opreste(cerere) — oprirea nu costă: oricine cu acces Ofertare (ca ofertare_coada_opreste din 20261124a; L20);
--      ofertare_grafic_raspunde(întrebare, răspuns) — răspunsul tipizat, doar cine trece poarta licitației întrebării (L09), doar cât cererea e în pauză;
--        echipele / utilajele (parametru.echipe.* / parametru.utilaje.*) = întreg 0–1000 (contractul citit de worker);
--      ofertare_grafic_reia(cerere) — reluarea costă: poarta; fără întrebări blocante deschise; resetează contoarele (C5), costul rămâne cumulat.
--   6. RPC-uri pentru WORKER (serverul AI; EXECUTE doar anon = cheia publică a gateway-ului; autentificarea reală = secretul propriu GRAFIC_WORKER_SECRET din
--      Vault, comparat DOAR cu valoarea curentă — fără _VECHI, L10; fără service_role, spec §8.2): w_preia (cea mai veche cerere în coadă, FOR UPDATE SKIP LOCKED;
--      poarta re-verificată pe cerut_de; preluările expirate: cu apel AI în zbor = eroare + cost necunoscut, fără = reluare, a 3-a întrerupere = eroare),
--      w_intrari (intrările licitației cererii, spec §5.1, + amprenta lor), w_document (textul unui document AL licitației cererii), w_semnal (etapa + prelungirea
--      termenului), w_rezerva (poarta + plafonul ÎNAINTEA apelului plătit; reluarea aceleiași chei dă voie doar cât preluarea e vie), w_deconteaza (o dată,
--      idempotent), w_rezultat (întrebări / versiune respinsă de motor / versiune calculată / eroare; CAS pe tokenul preluării; idempotent pe același token ȘI
--      același conținut; salvează doar dacă amprenta intrărilor recalculată acum = cea citită, altfel nimic salvat și cererea se reia, L03).
--      Datele de intrare = O SINGURĂ funcție internă, fn_ofertare_grafic_date_intrari (L19).
--   Workerul (worker/grafic-automat/) și generatorul NU sunt în BD; secretul GRAFIC_WORKER_SECRET NU e creat aici (cât lipsește, RPC-urile workerului refuză tot).
-- Ce NU face: nu schimbă tabelele / drepturile existente (grafic_versiuni primește DOAR triggerul de gardă și politica restrictivă pe rândurile 'ai'), nu atinge
--   fn_ofertare_poate_cheltui / fn_are_acces_ofertare, nu creează secrete, nu scrie date (tabelele noi pornesc goale), nu trimite nimic (nicio notificare / mail).
-- Lock-uri (L01 / L06 / L14), statice, ÎNAINTEA verificărilor de stare, ținute până la COMMIT; ocupat = 55P03, nimic schimbat: SHARE ROW EXCLUSIVE NOWAIT pe
--   ofertare_licitatii (ținta FK-ului cozii), apoi ACCESS EXCLUSIVE NOWAIT pe grafic_versiuni (ținta FK-ului ultimei versiuni, CREATE TRIGGER, CREATE POLICY —
--   cel mai puternic lock cerut, luat de la început: fără ridicare de lock în mijlocul tranzacției).

--   Ordinea lock-urilor din funcții (aceeași pe toate căile, cu FK-urile și CASCADE-urile numărate): [licitația] → cererea (rândul din coadă, FOR UPDATE) →
--   apelurile ei (FOR UPDATE) → [w_rezultat: SHARE pe tabelele surselor, alfabetic: grafic_parametri, ofertare_cantitati, ofertare_cerinte,
--   ofertare_documente_atribuire, ofertare_norme_productivitate] → întrebările ei → INSERT în grafic_versiuni → INSERT în ai_usage_log.
--   Licitația: w_rezultat o ia FOR SHARE ÎNAINTEA cererii (runda 3) — aceeași ordine ca ștergerea licitației (rândul ei FOR UPDATE, apoi cererile, versiunile și
--   parametrii prin ON DELETE CASCADE) și ca FK-ul versiunii (KEY SHARE pe licitație). Celelalte RPC-uri care blochează cererea nu ating licitația după ea
--   (porneste inserează cererea fără să blocheze alt rând; FK-ul = KEY SHARE pe licitație, fără lock pe cerere înainte). Scriitorii surselor nu ating coada.
-- GĂRZILE DE TIMP: plafonul tranzacției = 5000 ms pus de runner înainte de BEGIN (verificat în $pre$), lock_timeout 100 ms (lock-urile implicite), garda finală
--   a runnerului (PLAFON_TIMP + LOCK_TINUT). Sub lock nu se numără rânduri.
-- Date: nicio dată existentă nu e scrisă sau ștearsă.
-- IZO_PORTI: neatins — obiectele atinse sunt tabelele / funcțiile ofertare_grafic_*, funcția și triggerul de gardă pe grafic_versiuni; nimic izo_* / executie_* / storage.
-- Revenire: supabase/revenire/20270214a_ofertare_grafic_coada_ROLLBACK.sql (refuză cu orice rând în tabelele noi sau orice versiune 'ai' în grafic_versiuni).
DO $pre$
DECLARE v_plafon text; r record; v_tip text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270214a_ofertare_grafic_coada:' || txid_current() THEN
    RAISE EXCEPTION '20270214a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270214a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270214a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270214a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270214a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270115a / 20270209a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270214a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regrole('anon') IS NULL OR to_regrole('authenticated') IS NULL OR to_regrole('service_role') IS NULL THEN
    RAISE EXCEPTION '20270214a: rolurile API (anon / authenticated / service_role) lipsesc; nimic schimbat';
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL THEN RAISE EXCEPTION '20270214a: auth.uid() lipseste'; END IF;
  -- obiectele noi nu există (reaplicare = refuz), după nume / prefix, oricare semnătură
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'ofertare\_grafic\_%')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'ofertare\_grafic\_%' OR p.proname LIKE 'fn\_ofertare\_grafic\_%'
                                                                                          OR p.proname = 'fn_grafic_versiuni_ai_garda'))
     OR EXISTS (SELECT 1 FROM pg_type t WHERE t.typnamespace = 'public'::regnamespace AND t.typname LIKE 'ofertare\_grafic\_%')
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname = 'trg_grafic_versiuni_ai_garda') THEN
    RAISE EXCEPTION '20270214a: obiectele exista deja (reaplicare)';
  END IF;
  -- coloanele citite / scrise (tabelele vechi sunt create direct în producție: se verifică, nu se presupun; tipurile din dumpul clonei 176)
  FOR r IN SELECT * FROM (VALUES
      ('profiles', 'id', 'uuid'), ('profiles', 'is_owner', 'boolean'),
      ('ofertare_licitatii', 'id', 'bigint'), ('ofertare_licitatii', 'nr_anunt', 'text'), ('ofertare_licitatii', 'obiect', 'text'),
      ('ofertare_licitatii', 'autoritate', 'text'),
      ('grafic_versiuni', 'id', 'bigint'), ('grafic_versiuni', 'licitatie_id', 'bigint'), ('grafic_versiuni', 'versiune', 'integer'),
      ('grafic_versiuni', 'mod', 'text'), ('grafic_versiuni', 'generat_de', 'uuid'), ('grafic_versiuni', 'durata_zile', 'integer'),
      ('grafic_versiuni', 'poarta', 'jsonb'), ('grafic_versiuni', 'snapshot', 'jsonb'), ('grafic_versiuni', 'activitati', 'jsonb'), ('grafic_versiuni', 'nota', 'text'),
      ('grafic_parametri', 'licitatie_id', 'bigint'), ('grafic_parametri', 'parametri', 'jsonb'),
      ('ofertare_cerinte', 'id', 'bigint'), ('ofertare_cerinte', 'licitatie_id', 'bigint'), ('ofertare_cerinte', 'text_cerinta', 'text'),
      ('ofertare_cerinte', 'tip', 'text'), ('ofertare_cerinte', 'stare', 'text'), ('ofertare_cerinte', 'inlocuita_de', 'bigint'),
      ('ofertare_cerinte', 'duplicat_al', 'bigint'), ('ofertare_cerinte', 'sursa_document_id', 'bigint'), ('ofertare_cerinte', 'sursa_pagina', 'integer'),
      ('ofertare_cerinte', 'sursa_sectiune', 'text'), ('ofertare_cerinte', 'cand_se_prezinta', 'text'),
      ('ofertare_documente_atribuire', 'id', 'bigint'), ('ofertare_documente_atribuire', 'licitatie_id', 'bigint'),
      ('ofertare_documente_atribuire', 'nume_original', 'text'), ('ofertare_documente_atribuire', 'tip', 'text'),
      ('ofertare_documente_atribuire', 'revizie', 'text'), ('ofertare_documente_atribuire', 'text_extras', 'text'),
      ('ofertare_documente_atribuire', 'status_procesare', 'text'), ('ofertare_documente_atribuire', 'pagini_necitite', 'ARRAY'),
      ('ofertare_cantitati', 'id', 'bigint'), ('ofertare_cantitati', 'licitatie_id', 'bigint'), ('ofertare_cantitati', 'cod_articol', 'text'),
      ('ofertare_cantitati', 'denumire', 'text'), ('ofertare_cantitati', 'um', 'text'), ('ofertare_cantitati', 'cantitate', 'numeric'),
      ('ofertare_cantitati', 'obiect', 'text'), ('ofertare_cantitati', 'categorie', 'text'), ('ofertare_cantitati', 'status', 'text'),
      ('ofertare_cantitati', 'ordine', 'integer'),
      ('ofertare_norme_productivitate', 'id', 'integer'), ('ofertare_norme_productivitate', 'cod', 'text'), ('ofertare_norme_productivitate', 'activitate', 'text'),
      ('ofertare_norme_productivitate', 'tip_lucrare', 'text'), ('ofertare_norme_productivitate', 'parametru', 'text'),
      ('ofertare_norme_productivitate', 'um', 'text'), ('ofertare_norme_productivitate', 'echipa', 'text'),
      ('ofertare_norme_productivitate', 'productie_zi', 'numeric'), ('ofertare_norme_productivitate', 'coef_iarna', 'numeric'),
      ('ofertare_norme_productivitate', 'coef_teren_greu', 'numeric'), ('ofertare_norme_productivitate', 'ore_zi', 'numeric'),
      ('ofertare_norme_productivitate', 'sursa', 'text'), ('ofertare_norme_productivitate', 'incredere', 'text'),
      ('ai_usage_log', 'function_name', 'text'), ('ai_usage_log', 'model', 'text'), ('ai_usage_log', 'tokens_in', 'integer'),
      ('ai_usage_log', 'tokens_out', 'integer'), ('ai_usage_log', 'cost_usd', 'numeric'), ('ai_usage_log', 'ref_table', 'text'),
      ('ai_usage_log', 'ref_id', 'bigint')
    ) v(t, c, tipuri) LOOP
    SELECT data_type INTO v_tip FROM information_schema.columns WHERE table_schema = 'public' AND table_name = r.t AND column_name = r.c;
    IF v_tip IS NULL OR NOT (v_tip = ANY (string_to_array(r.tipuri, '|'))) THEN
      RAISE EXCEPTION '20270214a: coloana %.% lipseste sau are alt tip (%; asteptat %)', r.t, r.c, coalesce(v_tip, 'lipsa'), r.tipuri;
    END IF;
  END LOOP;
  -- numerotarea versiunilor: unicitatea (licitatie_id, versiune) de pe producție (RPC-ul ia max + 1; o coliziune cu UI-ul = 23505, reîncercare idempotentă)
  IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = 'public.grafic_versiuni'::regclass AND i.indisunique AND i.indnatts = 2
                   AND pg_get_indexdef(i.indexrelid) LIKE '%(licitatie_id, versiune)') THEN
    RAISE EXCEPTION '20270214a: grafic_versiuni nu are unicitatea (licitatie_id, versiune); nimic schimbat';
  END IF;
  -- dependenta 1: fn_are_acces_ofertare() din 20260912, neschimbata (aceleasi conditii ca in 20270115a)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure('public.fn_are_acces_ofertare()')
                   AND md5(replace(p.prosrc, chr(13), '')) = '429d28e2a61fb24c8009d67050c16c85' AND l.lanname = 'sql' AND p.prokind = 'f'
                   AND p.prosecdef AND p.provolatile = 's' AND NOT p.proretset AND pg_get_function_result(p.oid) = 'boolean'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                   AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                          SELECT pg_get_userbyid(e.grantee) || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                            FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) = 'authenticated:EXECUTE, postgres:EXECUTE, service_role:EXECUTE')
     OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'fn_are_acces_ofertare') <> 1 THEN
    RAISE EXCEPTION '20270214a: fn_are_acces_ofertare() nu e cea din 20260912 (corp md5 429d28e2a61fb24c8009d67050c16c85); coordonatorul da textul exact (pg_get_functiondef)';
  END IF;
  -- dependenta 2: fn_ofertare_poate_cheltui(bigint, uuid) din 20261124a, neschimbata (poarta pe cheltuiala; EXECUTE doar service_role + proprietar)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure('public.fn_ofertare_poate_cheltui(bigint, uuid)')
                   AND md5(replace(p.prosrc, chr(13), '')) = '07fba9e2e4249481fa9184fc48abc58d' AND l.lanname = 'sql' AND p.prokind = 'f'
                   AND p.prosecdef AND p.provolatile = 's' AND NOT p.proretset AND pg_get_function_result(p.oid) = 'boolean'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                   AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                          SELECT pg_get_userbyid(e.grantee) || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                            FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) = 'postgres:EXECUTE, service_role:EXECUTE')
     OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'fn_ofertare_poate_cheltui') <> 1 THEN
    RAISE EXCEPTION '20270214a: fn_ofertare_poate_cheltui(bigint, uuid) nu e cea din 20261124a (corp md5 07fba9e2e4249481fa9184fc48abc58d); coordonatorul da textul exact (pg_get_functiondef)';
  END IF;
  -- dependenta 3: Vault — vault.decrypted_secrets (name, decrypted_secret), citibil de postgres (proprietarul funcției care verifică secretul workerului)
  IF to_regclass('vault.decrypted_secrets') IS NULL
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'vault' AND table_name = 'decrypted_secrets'
           AND ((column_name = 'name' AND data_type = 'text') OR (column_name = 'decrypted_secret' AND data_type = 'text'))) <> 2
     OR NOT has_table_privilege('vault.decrypted_secrets', 'SELECT') THEN
    RAISE EXCEPTION '20270214a: vault.decrypted_secrets lipseste sau nu e citibila de postgres (name, decrypted_secret text); nimic schimbat';
  END IF;

END $pre$;

-- ─── 0. Lock-urile, ÎNAINTEA verificărilor de stare (L14); statice, câte unul pe linie ──────────────────────────────────────────────────────────────────────
LOCK TABLE public.ofertare_licitatii IN SHARE ROW EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.grafic_versiuni IN ACCESS EXCLUSIVE MODE NOWAIT;

-- ─── 1. Starea vecinilor, sub lock (recomparată în $post$: doar triggerul de gardă e nou) ──────────────────────────────────────────────────────────────────
DO $stare$
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270214a: tabelele tinta obtinute la % ms de la BEGIN (NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  PERFORM set_config('gazpet.grafic_vecini', (
    -- >>> VECINI 20270214a
    SELECT md5(coalesce((SELECT string_agg(c.relname || ':' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                          || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname, p.polname COLLATE "C")
                          FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_licitatii', 'grafic_versiuni')
                                 AND p.polname <> 'grafic_ver_ai_doar_ofertare'), '')
      || '#' || coalesce((SELECT string_agg(c.relname || ':' || tg.tgname || ':' || tg.tgenabled::text || ':' || tg.tgfoid::regprocedure::text, ',' ORDER BY c.relname, tg.tgname COLLATE "C")
                          FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                         WHERE NOT tg.tgisinternal AND tg.tgname <> 'trg_grafic_versiuni_ai_garda'
                           AND c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_licitatii', 'grafic_versiuni')), '-')
      || '#' || (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                    SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                      FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a), '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, ',' ORDER BY c.relname)
                   FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_licitatii', 'grafic_versiuni')))
    -- <<< VECINI 20270214a
    ), true);
END $stare$;

-- ─── 2. Tabelele ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- cererile: o singură cerere VIE pe licitație (index unic parțial pe stările vii, L16); stările finale (go / eroare / oprit) rămân istoric
CREATE TABLE public.ofertare_grafic_coada (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  licitatie_id bigint NOT NULL CONSTRAINT ofertare_grafic_coada_licitatie_fk REFERENCES public.ofertare_licitatii(id) ON DELETE CASCADE,
  cerut_de uuid NOT NULL,
  cerut_la timestamptz NOT NULL DEFAULT now(),
  mod text NOT NULL CONSTRAINT ofertare_grafic_coada_mod_ck CHECK (mod IN ('schita', 'lucru', 'depunere')),
  stare text NOT NULL DEFAULT 'in_coada' CONSTRAINT ofertare_grafic_coada_stare_ck
    CHECK (stare IN ('in_coada', 'genereaza', 'calculeaza', 'verifica', 'go', 'asteapta_date', 'nogo_final', 'eroare', 'oprit')),
  iteratie integer NOT NULL DEFAULT 0 CONSTRAINT ofertare_grafic_coada_iteratie_ck CHECK (iteratie BETWEEN 0 AND 30),
  verificari_paw integer NOT NULL DEFAULT 0 CONSTRAINT ofertare_grafic_coada_paw_ck CHECK (verificari_paw BETWEEN 0 AND 3),
  intoarceri_structurale integer NOT NULL DEFAULT 0 CONSTRAINT ofertare_grafic_coada_intoarceri_ck CHECK (intoarceri_structurale BETWEEN 0 AND 4),
  plafon_usd numeric(8,2) NOT NULL DEFAULT 25 CONSTRAINT ofertare_grafic_coada_plafon_ck CHECK (plafon_usd > 0 AND plafon_usd <= 100),
  cost_usd numeric(12,6) NOT NULL DEFAULT 0 CONSTRAINT ofertare_grafic_coada_cost_ck CHECK (cost_usd >= 0),
  rezervat_usd numeric(12,6) NOT NULL DEFAULT 0 CONSTRAINT ofertare_grafic_coada_rezervat_ck CHECK (rezervat_usd >= 0),
  cost_necunoscut boolean NOT NULL DEFAULT false,
  preluare_id uuid,
  preluat_la timestamptz,
  lease_pana timestamptz,
  lucrator text CONSTRAINT ofertare_grafic_coada_lucrator_ck CHECK (lucrator IS NULL OR lucrator ~ '^[A-Za-z0-9_.:@-]{1,120}$'),
  preluari integer NOT NULL DEFAULT 0 CONSTRAINT ofertare_grafic_coada_preluari_ck CHECK (preluari BETWEEN 0 AND 3),
  preluare_incheiata uuid,
  rezultat_incheiat jsonb,
  probleme jsonb CONSTRAINT ofertare_grafic_coada_probleme_ck CHECK (probleme IS NULL OR jsonb_typeof(probleme) = 'array'),
  ultima_versiune_id bigint CONSTRAINT ofertare_grafic_coada_versiune_fk REFERENCES public.grafic_versiuni(id),
  nota text CONSTRAINT ofertare_grafic_coada_nota_ck CHECK (nota IS NULL OR length(nota) <= 2000),
  oprit_de uuid,
  oprit_la timestamptz,
  actualizat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ofertare_grafic_coada_lucru_ck CHECK ((stare IN ('genereaza', 'calculeaza')) = (preluare_id IS NOT NULL)
                                                  AND (preluare_id IS NULL) = (lease_pana IS NULL) AND (preluare_id IS NULL) = (preluat_la IS NULL)
                                                  AND (preluare_id IS NULL) = (lucrator IS NULL)),
  CONSTRAINT ofertare_grafic_coada_oprit_ck CHECK ((stare = 'oprit') = (oprit_la IS NOT NULL) AND (oprit_de IS NULL OR stare = 'oprit')),
  CONSTRAINT ofertare_grafic_coada_incheiat_ck CHECK ((preluare_incheiata IS NULL) = (rezultat_incheiat IS NULL)));
CREATE UNIQUE INDEX ofertare_grafic_coada_vie_uq ON public.ofertare_grafic_coada (licitatie_id)
  WHERE stare IN ('in_coada', 'genereaza', 'calculeaza', 'verifica', 'asteapta_date', 'nogo_final');
CREATE INDEX ofertare_grafic_coada_in_coada_idx ON public.ofertare_grafic_coada (cerut_la, id) WHERE stare = 'in_coada';
CREATE INDEX ofertare_grafic_coada_lease_idx ON public.ofertare_grafic_coada (lease_pana) WHERE preluare_id IS NOT NULL;
CREATE INDEX ofertare_grafic_coada_licitatie_idx ON public.ofertare_grafic_coada (licitatie_id, id);
CREATE INDEX ofertare_grafic_coada_versiune_idx ON public.ofertare_grafic_coada (ultima_versiune_id) WHERE ultima_versiune_id IS NOT NULL;
COMMENT ON TABLE public.ofertare_grafic_coada IS
  '[Ofertare] Graficul automat (spec GRAFIC_AUTOMAT_SPEC §4/§8): o cerere pe licitație, scrisă DOAR prin RPC-urile ofertare_grafic_* (20270214a).';

-- întrebările „se oprește și întreabă” (spec §5.3); cheia canonică unică pe cerere (L16); conținutul vine din generator = DATE pentru om
CREATE TABLE public.ofertare_grafic_intrebari (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  coada_id bigint NOT NULL CONSTRAINT ofertare_grafic_intrebari_coada_fk REFERENCES public.ofertare_grafic_coada(id) ON DELETE CASCADE,
  licitatie_id bigint NOT NULL,
  iteratie integer NOT NULL CONSTRAINT ofertare_grafic_intrebari_iteratie_ck CHECK (iteratie BETWEEN 1 AND 30),
  cheie text NOT NULL CONSTRAINT ofertare_grafic_intrebari_cheie_ck CHECK (cheie ~ '^[a-z0-9][a-z0-9_.:-]{2,119}$'),
  -- generator = AI; worker = verificările deterministe dinaintea oricărui apel plătit (cantități nevalidate, data OI, documente fără text); limita = §6.3
  origine text NOT NULL CONSTRAINT ofertare_grafic_intrebari_origine_ck CHECK (origine IN ('generator', 'worker', 'limita')),
  ce_lipseste text NOT NULL CONSTRAINT ofertare_grafic_intrebari_ce_ck CHECK (ce_lipseste ~ '[^[:space:]]' AND length(ce_lipseste) <= 2000),
  de_ce text NOT NULL CONSTRAINT ofertare_grafic_intrebari_de_ce_ck CHECK (de_ce ~ '[^[:space:]]' AND length(de_ce) <= 2000),
  tip_raspuns text NOT NULL CONSTRAINT ofertare_grafic_intrebari_tip_ck CHECK (tip_raspuns IN ('numar', 'data', 'alegere', 'text')),
  unitate text CONSTRAINT ofertare_grafic_intrebari_unitate_ck CHECK (unitate IS NULL OR (unitate ~ '[^[:space:]]' AND length(unitate) <= 40)),
  optiuni jsonb,
  unde_se_salveaza text NOT NULL CONSTRAINT ofertare_grafic_intrebari_unde_ck
    CHECK (unde_se_salveaza IN ('norma', 'parametru', 'repartizare_subcontractant', 'cantitati', 'cerinta', 'grafic')),
  activitati text[] NOT NULL DEFAULT '{}' CONSTRAINT ofertare_grafic_intrebari_activitati_ck CHECK (cardinality(activitati) <= 200),
  pe_drum_critic boolean,
  blocanta boolean NOT NULL DEFAULT true,
  stare text NOT NULL DEFAULT 'deschisa' CONSTRAINT ofertare_grafic_intrebari_stare_ck CHECK (stare IN ('deschisa', 'raspunsa', 'anulata')),
  raspuns jsonb,
  raspuns_de uuid,
  raspuns_la timestamptz,
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ofertare_grafic_intrebari_cheie_uq UNIQUE (coada_id, cheie),
  CONSTRAINT ofertare_grafic_intrebari_numar_ck CHECK ((tip_raspuns = 'numar') = (unitate IS NOT NULL)),
  CONSTRAINT ofertare_grafic_intrebari_optiuni_ck CHECK ((tip_raspuns = 'alegere') = (optiuni IS NOT NULL)
    AND (optiuni IS NULL OR (jsonb_typeof(optiuni) = 'array' AND jsonb_array_length(optiuni) BETWEEN 2 AND 20))),
  CONSTRAINT ofertare_grafic_intrebari_raspuns_ck CHECK ((stare = 'raspunsa') = (raspuns IS NOT NULL)
    AND (raspuns IS NULL) = (raspuns_de IS NULL) AND (raspuns IS NULL) = (raspuns_la IS NULL)));
CREATE INDEX ofertare_grafic_intrebari_deschise_idx ON public.ofertare_grafic_intrebari (coada_id) WHERE stare = 'deschisa';
COMMENT ON TABLE public.ofertare_grafic_intrebari IS
  '[Ofertare] Întrebările graficului automat pentru om (spec §5.3); scrise de worker prin ofertare_grafic_w_rezultat, răspunse prin ofertare_grafic_raspunde (20270214a).';

-- apelurile AI plătite: rezervare înainte (cheie per intenție, L04), decontare o dată, „necunoscut” = rezervarea întreagă socotită cost (L22)
CREATE TABLE public.ofertare_grafic_apeluri (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  coada_id bigint NOT NULL CONSTRAINT ofertare_grafic_apeluri_coada_fk REFERENCES public.ofertare_grafic_coada(id) ON DELETE CASCADE,
  cheie uuid NOT NULL CONSTRAINT ofertare_grafic_apeluri_cheie_uq UNIQUE,
  preluare_id uuid NOT NULL,
  iteratie integer NOT NULL CONSTRAINT ofertare_grafic_apeluri_iteratie_ck CHECK (iteratie BETWEEN 1 AND 30),
  model text NOT NULL CONSTRAINT ofertare_grafic_apeluri_model_ck CHECK (model ~ '^[a-z0-9][a-z0-9.-]{2,79}$'),
  rezervat_usd numeric(12,6) NOT NULL CONSTRAINT ofertare_grafic_apeluri_rezervat_ck CHECK (rezervat_usd > 0 AND rezervat_usd <= 5),
  stare text NOT NULL DEFAULT 'deschis' CONSTRAINT ofertare_grafic_apeluri_stare_ck CHECK (stare IN ('deschis', 'decontat', 'necunoscut')),
  cost_usd numeric(12,6) CONSTRAINT ofertare_grafic_apeluri_cost_ck CHECK (cost_usd IS NULL OR cost_usd >= 0),
  tokeni_in integer CONSTRAINT ofertare_grafic_apeluri_tin_ck CHECK (tokeni_in IS NULL OR tokeni_in >= 0),
  tokeni_out integer CONSTRAINT ofertare_grafic_apeluri_tout_ck CHECK (tokeni_out IS NULL OR tokeni_out >= 0),
  creat_la timestamptz NOT NULL DEFAULT now(),
  inchis_la timestamptz,
  CONSTRAINT ofertare_grafic_apeluri_inchis_ck CHECK ((stare = 'deschis') = (inchis_la IS NULL)),
  CONSTRAINT ofertare_grafic_apeluri_decontat_ck CHECK ((stare = 'decontat') = (cost_usd IS NOT NULL)
    AND (cost_usd IS NULL) = (tokeni_in IS NULL) AND (cost_usd IS NULL) = (tokeni_out IS NULL)));
CREATE INDEX ofertare_grafic_apeluri_deschise_idx ON public.ofertare_grafic_apeluri (coada_id) WHERE stare = 'deschis';
COMMENT ON TABLE public.ofertare_grafic_apeluri IS
  '[Ofertare] Jurnalul apelurilor AI plătite ale graficului automat (rezervare → decontare / necunoscut), scris DOAR prin ofertare_grafic_w_* (20270214a).';

-- RLS + drepturi: citirea stării / întrebărilor pentru cine are acces Ofertare (ca celelalte cozi Ofertare); nicio scriere directă (nici service_role);
-- apelurile (costuri) nu se citesc din API decât de service_role
ALTER TABLE public.ofertare_grafic_coada ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ofertare_grafic_intrebari ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ofertare_grafic_apeluri ENABLE ROW LEVEL SECURITY;
CREATE POLICY ofertare_grafic_coada_sel ON public.ofertare_grafic_coada FOR SELECT TO authenticated USING ((SELECT public.fn_are_acces_ofertare()));
CREATE POLICY ofertare_grafic_intrebari_sel ON public.ofertare_grafic_intrebari FOR SELECT TO authenticated USING ((SELECT public.fn_are_acces_ofertare()));
REVOKE ALL ON TABLE public.ofertare_grafic_coada, public.ofertare_grafic_intrebari, public.ofertare_grafic_apeluri FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.ofertare_grafic_coada, public.ofertare_grafic_intrebari TO authenticated;
GRANT SELECT ON TABLE public.ofertare_grafic_coada, public.ofertare_grafic_intrebari, public.ofertare_grafic_apeluri TO service_role;
REVOKE ALL ON SEQUENCE public.ofertare_grafic_coada_id_seq, public.ofertare_grafic_intrebari_id_seq, public.ofertare_grafic_apeluri_id_seq
  FROM PUBLIC, anon, authenticated, service_role;

-- ─── 3. Garda pe grafic_versiuni: versiunile 'ai' le scrie doar RPC-ul workerului (DEFINER postgres) ─────────────────────────────────────────────────────────
-- SECURITY INVOKER ca să deosebească apelantul prin current_user (în DEFINER ar fi mereu proprietarul); mod normalizat (fără spații, litere mici)
CREATE FUNCTION public.fn_grafic_versiuni_ai_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF current_user IN ('anon', 'authenticated', 'service_role')
     AND (lower(btrim(coalesce(NEW.mod, ''))) = 'ai' OR (TG_OP = 'UPDATE' AND lower(btrim(coalesce(OLD.mod, ''))) = 'ai')) THEN
    RAISE EXCEPTION 'Versiunile graficului automat (mod ai) le scrie doar coada graficului automat.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_grafic_versiuni_ai_garda() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER trg_grafic_versiuni_ai_garda BEFORE INSERT OR UPDATE ON public.grafic_versiuni FOR EACH ROW EXECUTE FUNCTION public.fn_grafic_versiuni_ai_garda();
-- Citirea versiunilor 'ai' (activități, parametri, snapshot-ul intrărilor) = ca a cozii: doar cu acces Ofertare (L07). Politică RESTRICTIVĂ, doar pe rândurile 'ai':
-- rândurile vechi (oferta / intern) rămân citibile EXACT ca azi (grafic_ver_sel). Doar pentru authenticated: anon nu vede oricum nimic (auth.uid() nul) și n-are
-- EXECUTE pe fn_are_acces_ofertare (o politică cu funcția ar transforma „0 rânduri” în eroare). Schimbare de vizibilitate pe un tabel existent → aprobarea owner-ului.
CREATE POLICY grafic_ver_ai_doar_ofertare ON public.grafic_versiuni AS RESTRICTIVE FOR SELECT TO authenticated
  USING (lower(btrim(coalesce(mod, ''))) <> 'ai' OR (SELECT public.fn_are_acces_ofertare()));

-- ─── 4. Secretul workerului (helper intern, fără EXECUTE pentru rolurile API) ─────────────────────────────────────────────────────────────────────────────
-- DOAR secretul curent (L10: fără variantă _VECHI acceptată fără termen, cum face fn_verifica_secret); comparat pe sha256 (nu textul brut)
CREATE FUNCTION public.fn_ofertare_grafic_worker_ok(p_secret text) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT CASE WHEN coalesce(p_secret ~ '^[0-9a-f]{64}$', false)
              THEN EXISTS (SELECT 1 FROM vault.decrypted_secrets s
                            WHERE s.name = 'GRAFIC_WORKER_SECRET' AND s.decrypted_secret IS NOT NULL
                              AND sha256(convert_to(s.decrypted_secret, 'UTF8')) = sha256(convert_to(p_secret, 'UTF8')))
              ELSE false END
$f$;
REVOKE ALL ON FUNCTION public.fn_ofertare_grafic_worker_ok(text) FROM PUBLIC, anon, authenticated, service_role;

-- ─── 5. RPC-urile pentru oameni ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- pornirea: poarta pe cheltuială (CLAUDE.md pct. 10); cerut_de = auth.uid(); a doua pornire întoarce cererea vie (claim prin ON CONFLICT, L04)
CREATE FUNCTION public.ofertare_grafic_porneste(p_licitatie_id bigint, p_mod text DEFAULT 'depunere', p_plafon_usd numeric DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_uid uuid := auth.uid(); v_id bigint; r record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Graficul automat: pornirea cere un utilizator autentificat' USING ERRCODE = '42501'; END IF;
  IF public.fn_are_acces_ofertare() IS NOT TRUE THEN RAISE EXCEPTION 'Graficul automat: fără acces la Ofertare' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ofertare_licitatii l WHERE l.id = p_licitatie_id) THEN
    RAISE EXCEPTION 'Graficul automat: licitația nu există' USING ERRCODE = 'PT404';
  END IF;
  IF public.fn_ofertare_poate_cheltui(p_licitatie_id, v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'Graficul automat costă — îl pornește doar ownerul sau un responsabil al licitației numit de owner / un admin Ofertare.' USING ERRCODE = '42501';
  END IF;
  IF p_mod IS NULL OR p_mod NOT IN ('schita', 'lucru', 'depunere') THEN
    RAISE EXCEPTION 'Graficul automat: mod necunoscut (schita / lucru / depunere)' USING ERRCODE = '22023';
  END IF;
  IF p_plafon_usd IS NOT NULL THEN
    IF coalesce((SELECT pr.is_owner FROM public.profiles pr WHERE pr.id = v_uid), false) IS NOT TRUE THEN
      RAISE EXCEPTION 'Graficul automat: plafonul de cost diferit de cel implicit îl stabilește doar ownerul' USING ERRCODE = '42501';
    END IF;
    IF NOT (p_plafon_usd > 0 AND p_plafon_usd <= 100 AND p_plafon_usd = round(p_plafon_usd, 2)) THEN
      RAISE EXCEPTION 'Graficul automat: plafonul trebuie să fie între 0,01 și 100 $, cu cel mult două zecimale' USING ERRCODE = '22023';
    END IF;
  END IF;
  INSERT INTO public.ofertare_grafic_coada (licitatie_id, cerut_de, mod, plafon_usd)
  VALUES (p_licitatie_id, v_uid, p_mod, coalesce(p_plafon_usd, 25))
  ON CONFLICT (licitatie_id) WHERE stare IN ('in_coada', 'genereaza', 'calculeaza', 'verifica', 'asteapta_date', 'nogo_final') DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    SELECT q.id, q.stare, q.mod INTO r FROM public.ofertare_grafic_coada q
     WHERE q.licitatie_id = p_licitatie_id AND q.stare IN ('in_coada', 'genereaza', 'calculeaza', 'verifica', 'asteapta_date', 'nogo_final');
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Graficul automat: cererea vie s-a închis chiar acum — reîncearcă' USING ERRCODE = 'PT409';
    END IF;
    RETURN jsonb_build_object('id', r.id, 'existent', true, 'stare', r.stare, 'mod', r.mod);
  END IF;
  RETURN jsonb_build_object('id', v_id, 'existent', false, 'stare', 'in_coada', 'mod', p_mod);
END $f$;

-- oprirea nu costă: oricine cu acces Ofertare (L20: operația de siguranță ocolește poarta pe cheltuială); întrebările deschise se anulează
CREATE FUNCTION public.ofertare_grafic_opreste(p_coada_id bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_uid uuid := auth.uid(); v_id bigint;
BEGIN
  IF v_uid IS NULL OR public.fn_are_acces_ofertare() IS NOT TRUE THEN
    RAISE EXCEPTION 'Graficul automat: fără acces la Ofertare' USING ERRCODE = '42501';
  END IF;
  -- ordinea: cererea, apoi întrebările ei
  UPDATE public.ofertare_grafic_coada
     SET stare = 'oprit', oprit_de = v_uid, oprit_la = now(), preluare_id = NULL, preluat_la = NULL, lease_pana = NULL, lucrator = NULL,
         nota = 'Oprită manual.', actualizat_la = now()
   WHERE id = p_coada_id AND stare IN ('in_coada', 'genereaza', 'calculeaza', 'verifica', 'asteapta_date', 'nogo_final')
   RETURNING id INTO v_id;
  IF v_id IS NULL THEN RETURN jsonb_build_object('ok', true, 'oprite', 0); END IF;
  UPDATE public.ofertare_grafic_intrebari SET stare = 'anulata' WHERE coada_id = v_id AND stare = 'deschisa';
  RETURN jsonb_build_object('ok', true, 'oprite', 1);
END $f$;

-- răspunsul omului: {"valoare": …, "nota": "…" (opțional)}; tipul verificat aici (număr / dată AAAA-LL-ZZ / una dintre opțiuni / text nevid)
CREATE FUNCTION public.ofertare_grafic_raspunde(p_intrebare_id bigint, p_raspuns jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_uid uuid := auth.uid(); v_coada bigint; c record; q record; v_val jsonb; v_nota text; v_txt text; v_d date; v_n integer;
BEGIN
  IF v_uid IS NULL OR public.fn_are_acces_ofertare() IS NOT TRUE THEN
    RAISE EXCEPTION 'Graficul automat: fără acces la Ofertare' USING ERRCODE = '42501';
  END IF;
  SELECT i.coada_id INTO v_coada FROM public.ofertare_grafic_intrebari i WHERE i.id = p_intrebare_id;
  IF v_coada IS NULL THEN RAISE EXCEPTION 'Graficul automat: întrebarea nu există' USING ERRCODE = 'PT404'; END IF;
  -- ordinea lock-urilor: cererea, apoi întrebarea
  SELECT * INTO c FROM public.ofertare_grafic_coada WHERE id = v_coada FOR UPDATE;
  SELECT * INTO q FROM public.ofertare_grafic_intrebari WHERE id = p_intrebare_id FOR UPDATE;
  IF public.fn_ofertare_poate_cheltui(c.licitatie_id, v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'Graficul automat: la întrebări răspunde ownerul sau un responsabil al licitației numit de owner / un admin Ofertare.' USING ERRCODE = '42501';
  END IF;
  IF c.stare NOT IN ('asteapta_date', 'nogo_final') THEN
    RAISE EXCEPTION 'Graficul automat: cererea nu așteaptă răspunsuri (stare %)', c.stare USING ERRCODE = 'P0001';
  END IF;
  IF q.stare = 'anulata' THEN RAISE EXCEPTION 'Graficul automat: întrebarea e anulată' USING ERRCODE = 'P0001'; END IF;
  IF (CASE WHEN jsonb_typeof(p_raspuns) = 'object'
           THEN NOT (p_raspuns ? 'valoare') OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_raspuns) k WHERE k NOT IN ('valoare', 'nota')) ELSE true END) THEN
    RAISE EXCEPTION 'Graficul automat: răspunsul are forma {"valoare": …, "nota": "…"}' USING ERRCODE = '22023';
  END IF;
  v_val := p_raspuns -> 'valoare';
  IF p_raspuns ? 'nota' AND jsonb_typeof(p_raspuns -> 'nota') <> 'null' THEN
    IF jsonb_typeof(p_raspuns -> 'nota') <> 'string' OR (p_raspuns ->> 'nota') !~ '[^[:space:]]' OR length(p_raspuns ->> 'nota') > 1000 THEN
      RAISE EXCEPTION 'Graficul automat: nota e un text nevid de cel mult 1000 de caractere' USING ERRCODE = '22023';
    END IF;
    v_nota := p_raspuns ->> 'nota';
  END IF;
  IF q.tip_raspuns = 'numar' THEN
    IF jsonb_typeof(v_val) <> 'number' THEN RAISE EXCEPTION 'Graficul automat: răspunsul cerut e un număr (%)', q.unitate USING ERRCODE = '22023'; END IF;
    -- echipele / utilajele le citește motorul direct: număr ÎNTREG 0–1000 (același contract ca în worker; altfel răspunsul ar fi ignorat acolo)
    IF q.cheie ~ '^parametru[.](echipe|utilaje)[.]' AND (v_val::text) !~ '^[0-9]{1,4}$' THEN
      RAISE EXCEPTION 'Graficul automat: numărul de echipe / utilaje e un întreg între 0 și 1000' USING ERRCODE = '22023';
    END IF;
    IF q.cheie ~ '^parametru[.](echipe|utilaje)[.]' AND (v_val::text)::integer > 1000 THEN
      RAISE EXCEPTION 'Graficul automat: numărul de echipe / utilaje e un întreg între 0 și 1000' USING ERRCODE = '22023';
    END IF;
  ELSIF q.tip_raspuns = 'data' THEN
    v_txt := CASE WHEN jsonb_typeof(v_val) = 'string' THEN v_val #>> '{}' END;
    IF v_txt IS NULL OR v_txt !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
      RAISE EXCEPTION 'Graficul automat: răspunsul cerut e o dată AAAA-LL-ZZ' USING ERRCODE = '22023';
    END IF;
    BEGIN v_d := v_txt::date; EXCEPTION WHEN others THEN v_d := NULL; END;
    IF v_d IS NULL OR to_char(v_d, 'YYYY-MM-DD') <> v_txt THEN
      RAISE EXCEPTION 'Graficul automat: data % nu există', v_txt USING ERRCODE = '22023';
    END IF;
  ELSIF q.tip_raspuns = 'alegere' THEN
    IF jsonb_typeof(v_val) <> 'string' OR NOT (q.optiuni @> jsonb_build_array(v_val)) THEN
      RAISE EXCEPTION 'Graficul automat: răspunsul trebuie să fie una dintre opțiunile întrebării' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF jsonb_typeof(v_val) <> 'string' OR (v_val #>> '{}') !~ '[^[:space:]]' OR length(v_val #>> '{}') > 4000 THEN
      RAISE EXCEPTION 'Graficul automat: răspunsul e un text nevid de cel mult 4000 de caractere' USING ERRCODE = '22023';
    END IF;
  END IF;
  UPDATE public.ofertare_grafic_intrebari
     SET stare = 'raspunsa', raspuns = jsonb_build_object('valoare', v_val) || CASE WHEN v_nota IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('nota', v_nota) END,
         raspuns_de = v_uid, raspuns_la = now()
   WHERE id = p_intrebare_id;
  SELECT count(*) INTO v_n FROM public.ofertare_grafic_intrebari WHERE coada_id = c.id AND stare = 'deschisa' AND blocanta;
  RETURN jsonb_build_object('ok', true, 'blocante_ramase', v_n);
END $f$;

-- reluarea costă: poarta; fără întrebări blocante deschise; contoarele de verificări se resetează (C5), costul rămâne cumulat; cine reia devine cerut_de
CREATE FUNCTION public.ofertare_grafic_reia(p_coada_id bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_uid uuid := auth.uid(); c record; v_n integer;
BEGIN
  IF v_uid IS NULL OR public.fn_are_acces_ofertare() IS NOT TRUE THEN
    RAISE EXCEPTION 'Graficul automat: fără acces la Ofertare' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO c FROM public.ofertare_grafic_coada WHERE id = p_coada_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Graficul automat: cererea nu există' USING ERRCODE = 'PT404'; END IF;
  IF public.fn_ofertare_poate_cheltui(c.licitatie_id, v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'Graficul automat: reluarea costă — o face doar ownerul sau un responsabil al licitației numit de owner / un admin Ofertare.' USING ERRCODE = '42501';
  END IF;
  IF c.stare NOT IN ('asteapta_date', 'nogo_final') THEN
    RAISE EXCEPTION 'Graficul automat: cererea nu e în pauză (stare %)', c.stare USING ERRCODE = 'P0001';
  END IF;
  IF c.cost_necunoscut THEN
    RAISE EXCEPTION 'Graficul automat: cererea are un cost necunoscut — se oprește și se pornește alta după verificarea consumului' USING ERRCODE = 'P0001';
  END IF;
  IF c.cost_usd + c.rezervat_usd >= c.plafon_usd THEN
    RAISE EXCEPTION 'Graficul automat: plafonul de cost al cererii (% $) e consumat', c.plafon_usd USING ERRCODE = 'P0001';
  END IF;
  IF c.iteratie >= 30 THEN RAISE EXCEPTION 'Graficul automat: limita de 30 de iterații a cererii e atinsă' USING ERRCODE = 'P0001'; END IF;
  SELECT count(*) INTO v_n FROM public.ofertare_grafic_intrebari WHERE coada_id = c.id AND stare = 'deschisa' AND blocanta;
  IF v_n > 0 THEN
    RAISE EXCEPTION 'Graficul automat: mai sunt % întrebări blocante fără răspuns', v_n USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.ofertare_grafic_coada
     SET stare = 'in_coada', cerut_de = v_uid, verificari_paw = 0, intoarceri_structurale = 0, nota = NULL, actualizat_la = now()
   WHERE id = c.id;
  RETURN jsonb_build_object('ok', true, 'id', c.id, 'stare', 'in_coada');
END $f$;

-- ─── 6. RPC-urile workerului (anon + secretul GRAFIC_WORKER_SECRET; refuz generic) ──────────────────────────────────────────────────────────────────────────
-- preluarea: întâi preluările expirate (L05), apoi cea mai veche cerere în coadă (FOR UPDATE SKIP LOCKED: două lucrătoare nu iau aceeași cerere)
CREATE FUNCTION public.ofertare_grafic_w_preia(p_secret text, p_lucrator text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE c record; x record; v_prel uuid; v_sum numeric; v_n integer; v_lease timestamptz;
BEGIN
  IF public.fn_ofertare_grafic_worker_ok(p_secret) IS NOT TRUE THEN RAISE EXCEPTION 'acces refuzat' USING ERRCODE = '42501'; END IF;
  IF p_lucrator IS NULL OR p_lucrator !~ '^[A-Za-z0-9_.:@-]{1,120}$' THEN
    RAISE EXCEPTION 'Graficul automat: numele lucrătorului e invalid' USING ERRCODE = '22023';
  END IF;
  -- 1a. preluări expirate: cu apel AI în zbor = cost necunoscut (rezervarea întreagă), cererea se închide; fără = reluare; a 3-a întrerupere = eroare
  FOR x IN SELECT q.id, q.preluari FROM public.ofertare_grafic_coada q WHERE q.preluare_id IS NOT NULL AND q.lease_pana < now()
           ORDER BY q.id FOR UPDATE OF q SKIP LOCKED LOOP
    WITH u AS (UPDATE public.ofertare_grafic_apeluri SET stare = 'necunoscut', inchis_la = now() WHERE coada_id = x.id AND stare = 'deschis' RETURNING rezervat_usd)
    SELECT coalesce(sum(u.rezervat_usd), 0), count(*) INTO v_sum, v_n FROM u;
    IF v_n > 0 THEN
      UPDATE public.ofertare_grafic_coada
         SET stare = 'eroare', cost_usd = cost_usd + v_sum, rezervat_usd = rezervat_usd - v_sum, cost_necunoscut = true,
             preluare_id = NULL, preluat_la = NULL, lease_pana = NULL, lucrator = NULL, actualizat_la = now(),
             nota = 'Prelucrarea s-a întrerupt cu un apel AI în curs: costul lui e necunoscut (socotit la valoarea rezervată). Cererea se închide; o cerere nouă se pornește după verificarea consumului.'
       WHERE id = x.id;
      INSERT INTO public.ai_usage_log (function_name, model, tokens_in, tokens_out, cost_usd, ref_table, ref_id)
      VALUES ('ofertare_grafic_generator_necunoscut', NULL, 0, 0, round(v_sum, 6), 'ofertare_grafic_coada', x.id);
    ELSIF x.preluari >= 3 THEN
      UPDATE public.ofertare_grafic_coada
         SET stare = 'eroare', preluare_id = NULL, preluat_la = NULL, lease_pana = NULL, lucrator = NULL, actualizat_la = now(),
             nota = 'Prelucrarea s-a întrerupt de 3 ori la rând (fără apel AI în curs). Cererea se închide.'
       WHERE id = x.id;
    ELSE
      UPDATE public.ofertare_grafic_coada
         SET stare = 'in_coada', preluare_id = NULL, preluat_la = NULL, lease_pana = NULL, lucrator = NULL, actualizat_la = now(),
             nota = 'Reluată după o întrerupere a lucrătorului.'
       WHERE id = x.id;
    END IF;
  END LOOP;
  -- 1b. apeluri rămase deschise pe cereri fără preluare (oprite / închise în timpul apelului), mai vechi de 2 ore: cost necunoscut
  FOR x IN SELECT q.id FROM public.ofertare_grafic_coada q
            WHERE q.preluare_id IS NULL
              AND EXISTS (SELECT 1 FROM public.ofertare_grafic_apeluri a WHERE a.coada_id = q.id AND a.stare = 'deschis' AND a.creat_la < now() - interval '2 hours')
           ORDER BY q.id FOR UPDATE OF q SKIP LOCKED LOOP
    WITH u AS (UPDATE public.ofertare_grafic_apeluri SET stare = 'necunoscut', inchis_la = now()
                WHERE coada_id = x.id AND stare = 'deschis' AND creat_la < now() - interval '2 hours' RETURNING rezervat_usd)
    SELECT coalesce(sum(u.rezervat_usd), 0), count(*) INTO v_sum, v_n FROM u;
    IF v_n > 0 THEN
      UPDATE public.ofertare_grafic_coada
         SET cost_usd = cost_usd + v_sum, rezervat_usd = rezervat_usd - v_sum, cost_necunoscut = true, actualizat_la = now()
       WHERE id = x.id;
      INSERT INTO public.ai_usage_log (function_name, model, tokens_in, tokens_out, cost_usd, ref_table, ref_id)
      VALUES ('ofertare_grafic_generator_necunoscut', NULL, 0, 0, round(v_sum, 6), 'ofertare_grafic_coada', x.id);
    END IF;
  END LOOP;
  -- 2. preluarea: poarta re-verificată pe cerut_de (spec §8.1), plafonul și limita de iterații înainte de orice cheltuială
  LOOP
    SELECT * INTO c FROM public.ofertare_grafic_coada q WHERE q.stare = 'in_coada' ORDER BY q.cerut_la, q.id LIMIT 1 FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF public.fn_ofertare_poate_cheltui(c.licitatie_id, c.cerut_de) IS NOT TRUE THEN
      UPDATE public.ofertare_grafic_coada SET stare = 'oprit', oprit_la = now(), actualizat_la = now(),
             nota = 'Refuzat: cine a cerut graficul nu mai trece poarta pe cheltuială (owner / responsabil numit de owner sau de un admin Ofertare).'
       WHERE id = c.id;
      CONTINUE;
    END IF;
    IF c.cost_necunoscut OR c.cost_usd + c.rezervat_usd >= c.plafon_usd OR c.iteratie >= 30 THEN
      UPDATE public.ofertare_grafic_coada SET stare = 'oprit', oprit_la = now(), actualizat_la = now(),
             nota = CASE WHEN c.cost_necunoscut THEN 'Oprită: cererea are un cost necunoscut.'
                         WHEN c.iteratie >= 30 THEN 'Oprită: limita de 30 de iterații a cererii e atinsă.'
                         ELSE format('Oprită: plafonul de cost al cererii (%s $) e consumat.', c.plafon_usd) END
       WHERE id = c.id;
      CONTINUE;
    END IF;
    v_prel := gen_random_uuid();
    v_lease := now() + interval '45 minutes';
    UPDATE public.ofertare_grafic_coada
       SET stare = 'genereaza', preluare_id = v_prel, preluat_la = now(), lease_pana = v_lease, lucrator = p_lucrator,
           preluari = preluari + 1, iteratie = iteratie + 1, nota = NULL, actualizat_la = now()
     WHERE id = c.id;
    RETURN jsonb_build_object('id', c.id, 'licitatie_id', c.licitatie_id, 'preluare', v_prel, 'iteratie', c.iteratie + 1, 'mod', c.mod,
                              'plafon_usd', c.plafon_usd, 'cost_usd', c.cost_usd, 'rezervat_usd', c.rezervat_usd, 'lease_pana', v_lease);
  END LOOP;
END $f$;

-- DATELE de intrare ale unei cereri (spec §5.1) — O SINGURĂ definiție (L19), folosită de w_intrari (ce primește generatorul) și de w_rezultat (amprenta
-- recalculată la salvare: o versiune se salvează doar dacă sursele sunt încă cele citite, L03). Funcție internă (INVOKER, fără EXECUTE pentru rolurile API;
-- chemată doar din RPC-urile DEFINER ale workerului). Conținutul documentelor e DATE (pct. 10): aici doar lungimea și sha256, textul îl dă w_document.
-- Articolele de deviz: DOAR cantitățile validate (regula R5, C3); identitatea = „ART-<id>” (unică prin construcție, fără coliziuni cu codurile din deviz),
-- codul din deviz (cod_articol) rămâne separat, pentru denumiri.
CREATE FUNCTION public.fn_ofertare_grafic_date_intrari(p_licitatie_id bigint, p_coada_id bigint) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $f$
  SELECT jsonb_build_object(
    'licitatie', (SELECT jsonb_build_object('id', l.id, 'nr_anunt', l.nr_anunt, 'obiect', l.obiect, 'autoritate', l.autoritate)
                    FROM public.ofertare_licitatii l WHERE l.id = p_licitatie_id),
    -- cerințele valide: neînlocuite, nu duplicate, nu „nu se aplică”; cele „de_analizat” vin marcate (raportul le listează ca neconfirmate)
    'cerinte', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'text', r.text_cerinta, 'tip', r.tip, 'stare', r.stare,
                                                             'document_id', r.sursa_document_id, 'pagina', r.sursa_pagina, 'sectiune', r.sursa_sectiune,
                                                             'cand', r.cand_se_prezinta) ORDER BY r.id), '[]'::jsonb)
                  FROM public.ofertare_cerinte r
                 WHERE r.licitatie_id = p_licitatie_id AND r.inlocuita_de IS NULL AND r.duplicat_al IS NULL AND r.stare IS DISTINCT FROM 'nu_se_aplica'),
    'articole', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'cod', 'ART-' || q.id, 'cod_articol', q.cod_articol, 'denumire', q.denumire, 'um', q.um,
                                                              'cantitate', q.cantitate, 'obiect', q.obiect, 'categorie', q.categorie)
                                           ORDER BY q.ordine NULLS LAST, q.id), '[]'::jsonb)
                   FROM public.ofertare_cantitati q WHERE q.licitatie_id = p_licitatie_id AND q.status = 'validat'),
    'norme', (SELECT coalesce(jsonb_agg(jsonb_build_object('cod', n.cod, 'activitate', n.activitate, 'tip_lucrare', n.tip_lucrare, 'parametru', n.parametru,
                                                           'um', n.um, 'echipa', n.echipa, 'productie_zi', n.productie_zi, 'coef_iarna', n.coef_iarna,
                                                           'coef_teren_greu', n.coef_teren_greu, 'ore_zi', n.ore_zi, 'sursa', n.sursa) ORDER BY n.cod, n.id), '[]'::jsonb)
                FROM public.ofertare_norme_productivitate n WHERE n.incredere = 'validat'),
    'parametri', coalesce((SELECT p.parametri FROM public.grafic_parametri p WHERE p.licitatie_id = p_licitatie_id), '{}'::jsonb),
    'intrebari', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'cheie', i.cheie, 'iteratie', i.iteratie, 'origine', i.origine,
                                                               'ce_lipseste', i.ce_lipseste, 'tip_raspuns', i.tip_raspuns, 'unitate', i.unitate, 'optiuni', i.optiuni,
                                                               'unde_se_salveaza', i.unde_se_salveaza, 'stare', i.stare, 'raspuns', i.raspuns) ORDER BY i.id), '[]'::jsonb)
                    FROM public.ofertare_grafic_intrebari i WHERE i.coada_id = p_coada_id),
    'documente', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'nume', d.nume_original, 'tip', d.tip, 'revizie', d.revizie,
                                                               'status', d.status_procesare, 'pagini_necitite', to_jsonb(d.pagini_necitite),
                                                               'lungime', coalesce(length(d.text_extras), 0),
                                                               'sha256', encode(sha256(convert_to(coalesce(d.text_extras, ''), 'UTF8')), 'hex')) ORDER BY d.id), '[]'::jsonb)
                    FROM public.ofertare_documente_atribuire d WHERE d.licitatie_id = p_licitatie_id))
$f$;
REVOKE ALL ON FUNCTION public.fn_ofertare_grafic_date_intrari(bigint, bigint) FROM PUBLIC, anon, authenticated, service_role;

-- intrările generatorului, DOAR ale licitației cererii preluate, + amprenta lor (md5 al JSON-ului canonic; w_rezultat o recalculează la salvare)
CREATE FUNCTION public.ofertare_grafic_w_intrari(p_secret text, p_coada_id bigint, p_preluare uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE c record; v_date jsonb;
BEGIN
  IF public.fn_ofertare_grafic_worker_ok(p_secret) IS NOT TRUE THEN RAISE EXCEPTION 'acces refuzat' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.ofertare_grafic_coada WHERE id = p_coada_id;
  IF NOT FOUND OR c.preluare_id IS DISTINCT FROM p_preluare OR c.stare NOT IN ('genereaza', 'calculeaza') THEN
    RAISE EXCEPTION 'Graficul automat: preluarea nu mai e valabilă' USING ERRCODE = 'PT409';
  END IF;
  v_date := public.fn_ofertare_grafic_date_intrari(c.licitatie_id, c.id);
  RETURN v_date || jsonb_build_object(
    'cerere', jsonb_build_object('id', c.id, 'licitatie_id', c.licitatie_id, 'mod', c.mod, 'iteratie', c.iteratie, 'plafon_usd', c.plafon_usd,
                                 'cost_usd', c.cost_usd, 'intoarceri_structurale', c.intoarceri_structurale, 'probleme', coalesce(c.probleme, '[]'::jsonb)),
    'amprenta', md5(v_date::text));
END $f$;

-- textul unui document — DOAR al licitației cererii (L09: FK-ul dovedește doar existența)
CREATE FUNCTION public.ofertare_grafic_w_document(p_secret text, p_coada_id bigint, p_preluare uuid, p_document_id bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE c record; d record;
BEGIN
  IF public.fn_ofertare_grafic_worker_ok(p_secret) IS NOT TRUE THEN RAISE EXCEPTION 'acces refuzat' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.ofertare_grafic_coada WHERE id = p_coada_id;
  IF NOT FOUND OR c.preluare_id IS DISTINCT FROM p_preluare OR c.stare NOT IN ('genereaza', 'calculeaza') THEN
    RAISE EXCEPTION 'Graficul automat: preluarea nu mai e valabilă' USING ERRCODE = 'PT409';
  END IF;
  SELECT x.id, x.text_extras INTO d FROM public.ofertare_documente_atribuire x WHERE x.id = p_document_id AND x.licitatie_id = c.licitatie_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'acces refuzat' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object('id', d.id, 'sha256', encode(sha256(convert_to(coalesce(d.text_extras, ''), 'UTF8')), 'hex'), 'text', d.text_extras);
END $f$;

-- semnalul de viață: etapa (doar înainte: genereaza → calculeaza) + prelungirea termenului preluării
CREATE FUNCTION public.ofertare_grafic_w_semnal(p_secret text, p_coada_id bigint, p_preluare uuid, p_etapa text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_lease timestamptz;
BEGIN
  IF public.fn_ofertare_grafic_worker_ok(p_secret) IS NOT TRUE THEN RAISE EXCEPTION 'acces refuzat' USING ERRCODE = '42501'; END IF;
  IF p_etapa IS NULL OR p_etapa NOT IN ('genereaza', 'calculeaza') THEN RAISE EXCEPTION 'Graficul automat: etapă necunoscută' USING ERRCODE = '22023'; END IF;
  UPDATE public.ofertare_grafic_coada SET stare = p_etapa, lease_pana = now() + interval '45 minutes', actualizat_la = now()
   WHERE id = p_coada_id AND preluare_id = p_preluare AND stare IN ('genereaza', 'calculeaza') AND NOT (stare = 'calculeaza' AND p_etapa = 'genereaza')
   RETURNING lease_pana INTO v_lease;
  IF v_lease IS NULL THEN RAISE EXCEPTION 'Graficul automat: preluarea nu mai e valabilă' USING ERRCODE = 'PT409'; END IF;
  RETURN jsonb_build_object('ok', true, 'lease_pana', v_lease);
END $f$;

-- rezervarea ÎNAINTEA apelului plătit (L22): poarta pe cerut_de la FIECARE apel, plafonul cererii (consumat + rezervat + apelul ≤ plafon), cheia per intenție
CREATE FUNCTION public.ofertare_grafic_w_rezerva(p_secret text, p_coada_id bigint, p_preluare uuid, p_cheie uuid, p_suma numeric, p_model text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE c record; a record; v_id bigint;
BEGIN
  IF public.fn_ofertare_grafic_worker_ok(p_secret) IS NOT TRUE THEN RAISE EXCEPTION 'acces refuzat' USING ERRCODE = '42501'; END IF;
  IF p_cheie IS NULL OR p_preluare IS NULL OR p_suma IS NULL OR NOT (p_suma > 0 AND p_suma <= 5 AND p_suma = round(p_suma, 6))
     OR p_model IS NULL OR p_model !~ '^[a-z0-9][a-z0-9.-]{2,79}$' THEN
    RAISE EXCEPTION 'Graficul automat: rezervare invalidă (cheie, sumă între 0 și 5 $ cu cel mult 6 zecimale, model)' USING ERRCODE = '22023';
  END IF;
  -- ordinea lock-urilor: cererea, apoi apelul
  SELECT * INTO c FROM public.ofertare_grafic_coada WHERE id = p_coada_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Graficul automat: preluarea nu mai e valabilă' USING ERRCODE = 'PT409'; END IF;
  SELECT * INTO a FROM public.ofertare_grafic_apeluri WHERE cheie = p_cheie;
  IF FOUND THEN
    IF a.coada_id = p_coada_id AND a.preluare_id = p_preluare AND a.rezervat_usd = p_suma AND a.model = p_model THEN
      -- aceeași intenție reluată (răspunsul primei încercări s-a pierdut): permisiunea de apel se dă din nou DOAR dacă cererea e încă a acestei preluări,
      -- în „genereaza”, iar rezervarea e încă deschisă; altfel {ok: false} — workerul n-a primit „ok” deci n-a chemat API-ul și decontează rezervarea cu 0
      IF a.stare IS DISTINCT FROM 'deschis' OR c.preluare_id IS DISTINCT FROM p_preluare OR c.stare IS DISTINCT FROM 'genereaza' THEN
        RETURN jsonb_build_object('ok', false, 'deja', true, 'motiv', 'preluare', 'apel_id', a.id, 'stare', a.stare);
      END IF;
      -- runda 2 P1-3: și reluarea dă voie la apel doar cu poarta pe cheltuială trecută ACUM (aceeași regulă ca o rezervare nouă)
      IF public.fn_ofertare_poate_cheltui(c.licitatie_id, c.cerut_de) IS NOT TRUE THEN
        UPDATE public.ofertare_grafic_coada
           SET stare = 'oprit', oprit_la = now(), preluare_id = NULL, preluat_la = NULL, lease_pana = NULL, lucrator = NULL, actualizat_la = now(),
               nota = 'Refuzat: cine a cerut graficul nu mai trece poarta pe cheltuială (owner / responsabil numit de owner sau de un admin Ofertare).'
         WHERE id = c.id;
        RETURN jsonb_build_object('ok', false, 'deja', true, 'motiv', 'poarta', 'apel_id', a.id, 'stare', a.stare);
      END IF;
      RETURN jsonb_build_object('ok', true, 'deja', true, 'apel_id', a.id, 'stare', a.stare);
    END IF;
    RAISE EXCEPTION 'Graficul automat: cheia apelului e deja folosită pentru alt apel' USING ERRCODE = '22023';
  END IF;
  IF c.preluare_id IS DISTINCT FROM p_preluare OR c.stare <> 'genereaza' THEN
    RAISE EXCEPTION 'Graficul automat: preluarea nu mai e valabilă' USING ERRCODE = 'PT409';
  END IF;
  IF public.fn_ofertare_poate_cheltui(c.licitatie_id, c.cerut_de) IS NOT TRUE THEN
    UPDATE public.ofertare_grafic_coada
       SET stare = 'oprit', oprit_la = now(), preluare_id = NULL, preluat_la = NULL, lease_pana = NULL, lucrator = NULL, actualizat_la = now(),
           nota = 'Refuzat: cine a cerut graficul nu mai trece poarta pe cheltuială (owner / responsabil numit de owner sau de un admin Ofertare).'
     WHERE id = c.id;
    RETURN jsonb_build_object('ok', false, 'motiv', 'poarta');
  END IF;
  IF c.cost_necunoscut THEN RETURN jsonb_build_object('ok', false, 'motiv', 'cost_necunoscut'); END IF;
  IF c.cost_usd + c.rezervat_usd + p_suma > c.plafon_usd THEN
    UPDATE public.ofertare_grafic_coada
       SET stare = 'oprit', oprit_la = now(), preluare_id = NULL, preluat_la = NULL, lease_pana = NULL, lucrator = NULL, actualizat_la = now(),
           nota = format('Oprită: plafonul de cost al cererii (%s $) ar fi depășit (consumat %s $, rezervat %s $, apelul următor până la %s $).',
                         c.plafon_usd, round(c.cost_usd, 4), round(c.rezervat_usd, 4), round(p_suma, 4))
     WHERE id = c.id;
    RETURN jsonb_build_object('ok', false, 'motiv', 'plafon');
  END IF;
  INSERT INTO public.ofertare_grafic_apeluri (coada_id, cheie, preluare_id, iteratie, model, rezervat_usd)
  VALUES (c.id, p_cheie, p_preluare, c.iteratie, p_model, p_suma) RETURNING id INTO v_id;
  UPDATE public.ofertare_grafic_coada SET rezervat_usd = rezervat_usd + p_suma, actualizat_la = now() WHERE id = c.id;
  RETURN jsonb_build_object('ok', true, 'apel_id', v_id);
END $f$;

-- decontarea, o dată (idempotentă pe aceeași cheie și aceleași valori); „necunoscut” = rezervarea întreagă socotită cost, cererea vie se închide (L22)
CREATE FUNCTION public.ofertare_grafic_w_deconteaza(p_secret text, p_coada_id bigint, p_cheie uuid, p_rezultat text, p_cost numeric, p_tokeni_in integer,
                                                    p_tokeni_out integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE c record; a record;
BEGIN
  IF public.fn_ofertare_grafic_worker_ok(p_secret) IS NOT TRUE THEN RAISE EXCEPTION 'acces refuzat' USING ERRCODE = '42501'; END IF;
  IF p_rezultat IS NULL OR p_rezultat NOT IN ('decontat', 'necunoscut')
     OR (p_rezultat = 'decontat' AND (p_cost IS NULL OR p_cost < 0 OR p_cost > 100 OR p_tokeni_in IS NULL OR p_tokeni_in < 0 OR p_tokeni_out IS NULL OR p_tokeni_out < 0))
     OR (p_rezultat = 'necunoscut' AND (p_cost IS NOT NULL OR p_tokeni_in IS NOT NULL OR p_tokeni_out IS NOT NULL)) THEN
    RAISE EXCEPTION 'Graficul automat: decontare invalidă' USING ERRCODE = '22023';
  END IF;
  -- ordinea lock-urilor: cererea, apoi apelul
  SELECT * INTO c FROM public.ofertare_grafic_coada WHERE id = p_coada_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Graficul automat: apelul nu există' USING ERRCODE = 'PT404'; END IF;
  SELECT * INTO a FROM public.ofertare_grafic_apeluri WHERE cheie = p_cheie AND coada_id = p_coada_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Graficul automat: apelul nu există' USING ERRCODE = 'PT404'; END IF;
  IF a.stare <> 'deschis' THEN
    IF a.stare = p_rezultat AND (p_rezultat = 'necunoscut'
                                 OR (a.cost_usd = round(p_cost, 6) AND a.tokeni_in = p_tokeni_in AND a.tokeni_out = p_tokeni_out)) THEN
      RETURN jsonb_build_object('ok', true, 'deja', true, 'stare', a.stare);
    END IF;
    RAISE EXCEPTION 'Graficul automat: apelul e deja închis (%)', a.stare USING ERRCODE = 'PT409';
  END IF;
  IF p_rezultat = 'decontat' THEN
    UPDATE public.ofertare_grafic_apeluri SET stare = 'decontat', cost_usd = round(p_cost, 6), tokeni_in = p_tokeni_in, tokeni_out = p_tokeni_out, inchis_la = now()
     WHERE id = a.id;
    UPDATE public.ofertare_grafic_coada SET cost_usd = cost_usd + round(p_cost, 6), rezervat_usd = rezervat_usd - a.rezervat_usd, actualizat_la = now()
     WHERE id = c.id;
    INSERT INTO public.ai_usage_log (function_name, model, tokens_in, tokens_out, cost_usd, ref_table, ref_id)
    VALUES ('ofertare_grafic_generator', a.model, p_tokeni_in, p_tokeni_out, round(p_cost, 6), 'ofertare_grafic_coada', c.id);
    -- costul real peste plafon (estimarea a greșit): cererea vie se oprește
    IF c.cost_usd + round(p_cost, 6) > c.plafon_usd AND c.stare IN ('in_coada', 'genereaza', 'calculeaza', 'verifica', 'asteapta_date', 'nogo_final') THEN
      UPDATE public.ofertare_grafic_coada
         SET stare = 'oprit', oprit_la = now(), preluare_id = NULL, preluat_la = NULL, lease_pana = NULL, lucrator = NULL, actualizat_la = now(),
             nota = format('Oprită: costul real a depășit plafonul cererii (%s $).', c.plafon_usd)
       WHERE id = c.id;
    END IF;
  ELSE
    UPDATE public.ofertare_grafic_apeluri SET stare = 'necunoscut', inchis_la = now() WHERE id = a.id;
    UPDATE public.ofertare_grafic_coada SET cost_usd = cost_usd + a.rezervat_usd, rezervat_usd = rezervat_usd - a.rezervat_usd, cost_necunoscut = true,
           actualizat_la = now()
     WHERE id = c.id;
    INSERT INTO public.ai_usage_log (function_name, model, tokens_in, tokens_out, cost_usd, ref_table, ref_id)
    VALUES ('ofertare_grafic_generator_necunoscut', a.model, 0, 0, a.rezervat_usd, 'ofertare_grafic_coada', c.id);
    IF c.stare IN ('in_coada', 'genereaza', 'calculeaza', 'verifica', 'asteapta_date', 'nogo_final') THEN
      UPDATE public.ofertare_grafic_coada
         SET stare = 'eroare', preluare_id = NULL, preluat_la = NULL, lease_pana = NULL, lucrator = NULL, actualizat_la = now(),
             nota = 'Un apel AI s-a încheiat fără cost cunoscut (socotit la valoarea rezervată). Cererea se închide; o cerere nouă se pornește după verificarea consumului.'
       WHERE id = c.id;
    END IF;
  END IF;
  SELECT * INTO c FROM public.ofertare_grafic_coada WHERE id = p_coada_id;
  RETURN jsonb_build_object('ok', true, 'stare', c.stare, 'cost_usd', c.cost_usd, 'rezervat_usd', c.rezervat_usd);
END $f$;

-- rezultatul unei preluări (CAS pe token, L03; idempotent pe același token, L04 / L05): întrebări / versiune respinsă de motor / versiune calculată / eroare
CREATE FUNCTION public.ofertare_grafic_w_rezultat(p_secret text, p_coada_id bigint, p_preluare uuid, p_rezultat jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE c record; v_tip text; v_rez jsonb; v_ver jsonb; v_ver_id bigint; v_nr integer; v_n integer; v_lista jsonb; x jsonb; i integer;
        v_stare text; v_nota text; v_intoarceri integer; v_probleme text; v_origine text; v_amp_rez text; v_amp_intrari text; v_lic bigint;
BEGIN
  IF public.fn_ofertare_grafic_worker_ok(p_secret) IS NOT TRUE THEN RAISE EXCEPTION 'acces refuzat' USING ERRCODE = '42501'; END IF;
  IF p_preluare IS NULL OR p_rezultat IS NULL OR jsonb_typeof(p_rezultat) <> 'object' THEN
    RAISE EXCEPTION 'Graficul automat: rezultat invalid' USING ERRCODE = '22023';
  END IF;
  v_tip := p_rezultat ->> 'tip';
  IF v_tip IS NULL OR v_tip NOT IN ('intrebari', 'structural', 'calculat', 'eroare') THEN
    RAISE EXCEPTION 'Graficul automat: tip de rezultat necunoscut' USING ERRCODE = '22023';
  END IF;
  -- amprenta CONȚINUTULUI (jsonb::text e canonic: chei ordonate, spații fixe) — aceeași preluare + alt conținut = refuz (L04)
  v_amp_rez := md5(p_rezultat::text);
  -- ordinea lock-urilor (L06, runda 3): LICITAȚIA → cererea, aceeași ca ștergerea licitației (rândul licitației, apoi cererile ei prin ON DELETE CASCADE)
  -- și ca FK-ul versiunii (KEY SHARE pe licitație); licitația cererii se citește fără lock, apoi se revalidează sub lock-ul cererii (id-ul ei nu se schimbă)
  SELECT q.licitatie_id INTO v_lic FROM public.ofertare_grafic_coada q WHERE q.id = p_coada_id;
  IF v_lic IS NULL THEN RAISE EXCEPTION 'Graficul automat: preluarea nu mai e valabilă' USING ERRCODE = 'PT409'; END IF;
  PERFORM 1 FROM public.ofertare_licitatii l WHERE l.id = v_lic FOR SHARE;
  SELECT * INTO c FROM public.ofertare_grafic_coada WHERE id = p_coada_id FOR UPDATE;
  IF NOT FOUND OR c.licitatie_id IS DISTINCT FROM v_lic THEN RAISE EXCEPTION 'Graficul automat: preluarea nu mai e valabilă' USING ERRCODE = 'PT409'; END IF;
  IF c.preluare_incheiata IS NOT DISTINCT FROM p_preluare THEN
    IF c.rezultat_incheiat ->> 'amprenta_rezultat' = v_amp_rez THEN RETURN c.rezultat_incheiat || jsonb_build_object('deja', true); END IF;
    RAISE EXCEPTION 'Graficul automat: preluarea a fost deja încheiată cu alt rezultat' USING ERRCODE = '22023';
  END IF;
  IF c.preluare_id IS DISTINCT FROM p_preluare OR c.stare NOT IN ('genereaza', 'calculeaza') THEN
    RAISE EXCEPTION 'Graficul automat: preluarea nu mai e valabilă' USING ERRCODE = 'PT409';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ofertare_grafic_apeluri a WHERE a.coada_id = c.id AND a.stare = 'deschis') THEN
    RAISE EXCEPTION 'Graficul automat: mai sunt apeluri AI nedecontate pe cerere' USING ERRCODE = 'PT409';
  END IF;
  -- L03: întrebările / versiunea se salvează DOAR dacă sursele (cerințe, articole, norme, parametri, întrebări, documente) sunt încă cele citite de worker:
  -- amprenta recalculată ACUM, sub lock-ul cererii, din ACEEAȘI funcție ca w_intrari. Altfel nimic nu se salvează, iar cererea se reia cu datele noi.
  IF v_tip <> 'eroare' THEN
    IF jsonb_typeof(p_rezultat -> 'amprenta_intrari') IS DISTINCT FROM 'string' OR (p_rezultat ->> 'amprenta_intrari') !~ '^[0-9a-f]{32}$' THEN
      RAISE EXCEPTION 'Graficul automat: rezultatul cere amprenta intrărilor citite (w_intrari.amprenta)' USING ERRCODE = '22023';
    END IF;
    -- atomic față de scrierile surselor (runda 2 P1-2): SHARE pe tabelele surselor (conflictă cu orice scriere — ROW EXCLUSIVE), pe lângă lock-ul rândului
    -- licitației luat la început, ÎNAINTEA recalculului: o scriere comisă înainte e văzută de recalcul; una începută după așteaptă COMMIT-ul acestei salvări.
    -- Întrebările cererii sunt deja serializate de lock-ul cererii (se răspunde doar în pauză). Ordinea (L06): licitația → cererea → tabelele surselor
    -- (alfabetic). Un lock ținut de o scriere lungă = așteptare cel mult cât statement_timeout-ul rolului API; depășit = 57014 = HTTP 5xx = „necunoscut”
    -- pentru worker, care reia ACELAȘI rezultat (idempotent).
    LOCK TABLE public.grafic_parametri, public.ofertare_cantitati, public.ofertare_cerinte, public.ofertare_documente_atribuire,
               public.ofertare_norme_productivitate IN SHARE MODE;
    v_amp_intrari := md5(public.fn_ofertare_grafic_date_intrari(c.licitatie_id, c.id)::text);
    IF v_amp_intrari IS DISTINCT FROM p_rezultat ->> 'amprenta_intrari' THEN
      v_rez := jsonb_build_object('ok', false, 'tip', v_tip, 'motiv', 'surse_schimbate', 'stare', 'in_coada', 'amprenta_rezultat', v_amp_rez);
      UPDATE public.ofertare_grafic_coada
         SET stare = 'in_coada', preluare_id = NULL, preluat_la = NULL, lease_pana = NULL, lucrator = NULL, preluari = 0,
             preluare_incheiata = p_preluare, rezultat_incheiat = v_rez, actualizat_la = now(),
             nota = 'Sursele (cerințe, cantități, norme, parametri, documente sau răspunsuri) s-au schimbat în timpul generării; nimic salvat, cererea se reia cu datele noi.'
       WHERE id = c.id;
      RETURN v_rez;
    END IF;
  END IF;
  v_intoarceri := c.intoarceri_structurale;
  IF v_tip = 'eroare' THEN
    v_nota := CASE WHEN jsonb_typeof(p_rezultat -> 'nota') = 'string' THEN p_rezultat ->> 'nota' END;
    IF v_nota IS NULL OR v_nota !~ '[^[:space:]]' OR length(v_nota) > 1000 THEN
      RAISE EXCEPTION 'Graficul automat: eroarea cere o notă (text nevid, cel mult 1000 de caractere)' USING ERRCODE = '22023';
    END IF;
    v_stare := 'eroare';
  ELSIF v_tip = 'intrebari' THEN
    v_origine := coalesce(p_rezultat ->> 'origine', 'generator');
    IF v_origine NOT IN ('generator', 'worker') THEN RAISE EXCEPTION 'Graficul automat: originea întrebărilor e generator / worker' USING ERRCODE = '22023'; END IF;
    v_lista := p_rezultat -> 'intrebari';
    IF (CASE WHEN jsonb_typeof(v_lista) = 'array' THEN jsonb_array_length(v_lista) NOT BETWEEN 1 AND 60 ELSE true END) THEN
      RAISE EXCEPTION 'Graficul automat: întrebările sunt o listă de 1–60 de elemente' USING ERRCODE = '22023';
    END IF;
    FOR i IN 0 .. jsonb_array_length(v_lista) - 1 LOOP
      x := v_lista -> i;
      -- forma, pas cu pas (ordinea evaluării unui OR nu e garantată: listele se deschid doar după ce tipul lor e verificat)
      IF jsonb_typeof(x) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Graficul automat: întrebarea % nu are forma cerută', i + 1 USING ERRCODE = '22023';
      END IF;
      IF EXISTS (SELECT 1 FROM jsonb_object_keys(x) k WHERE k NOT IN ('cheie', 'ce_lipseste', 'de_ce', 'tip_raspuns', 'unitate', 'optiuni', 'unde_se_salveaza',
                                                                       'activitati', 'pe_drum_critic', 'blocanta'))
         OR jsonb_typeof(x -> 'cheie') IS DISTINCT FROM 'string' OR jsonb_typeof(x -> 'ce_lipseste') IS DISTINCT FROM 'string'
         OR jsonb_typeof(x -> 'de_ce') IS DISTINCT FROM 'string' OR jsonb_typeof(x -> 'tip_raspuns') IS DISTINCT FROM 'string'
         OR jsonb_typeof(x -> 'unde_se_salveaza') IS DISTINCT FROM 'string' OR jsonb_typeof(x -> 'blocanta') IS DISTINCT FROM 'boolean'
         OR coalesce(jsonb_typeof(x -> 'unitate'), 'null') NOT IN ('string', 'null') OR coalesce(jsonb_typeof(x -> 'optiuni'), 'null') NOT IN ('array', 'null')
         OR coalesce(jsonb_typeof(x -> 'activitati'), 'null') NOT IN ('array', 'null') OR coalesce(jsonb_typeof(x -> 'pe_drum_critic'), 'null') NOT IN ('boolean', 'null') THEN
        RAISE EXCEPTION 'Graficul automat: întrebarea % nu are forma cerută', i + 1 USING ERRCODE = '22023';
      END IF;
      IF (CASE WHEN jsonb_typeof(x -> 'activitati') = 'array'
               THEN EXISTS (SELECT 1 FROM jsonb_array_elements(x -> 'activitati') e WHERE jsonb_typeof(e) <> 'string') ELSE false END)
         OR (CASE WHEN jsonb_typeof(x -> 'optiuni') = 'array'
               THEN EXISTS (SELECT 1 FROM jsonb_array_elements(x -> 'optiuni') e WHERE jsonb_typeof(e) <> 'string') ELSE false END) THEN
        RAISE EXCEPTION 'Graficul automat: întrebarea % are elemente care nu sunt text', i + 1 USING ERRCODE = '22023';
      END IF;
      -- contractul cheilor citite DIRECT de worker (L19; aceeași gramatică în worker/grafic-automat/schema.mjs și worker.mjs): familia „parametru.data_oi…”
      -- = EXACT parametru.data_oi, tip „data”; familia „parametru.echipe. / parametru.utilaje.” = EXACT un tip [a-z0-9_-]{1,60}, tip „numar”
      IF ((x ->> 'cheie') ~ '^parametru[.]data_oi' AND ((x ->> 'cheie') <> 'parametru.data_oi' OR (x ->> 'tip_raspuns') <> 'data'))
         OR ((x ->> 'cheie') ~ '^parametru[.](echipe|utilaje)[.]'
             AND ((x ->> 'cheie') !~ '^parametru[.](echipe|utilaje)[.][a-z0-9_-]{1,60}$' OR (x ->> 'tip_raspuns') <> 'numar')) THEN
        RAISE EXCEPTION 'Graficul automat: întrebarea % are o cheie de parametru cu alt tip de răspuns decât cel citit de motor', i + 1 USING ERRCODE = '22023';
      END IF;
      INSERT INTO public.ofertare_grafic_intrebari (coada_id, licitatie_id, iteratie, cheie, origine, ce_lipseste, de_ce, tip_raspuns, unitate, optiuni,
                                                    unde_se_salveaza, activitati, pe_drum_critic, blocanta)
      VALUES (c.id, c.licitatie_id, c.iteratie, x ->> 'cheie', v_origine, x ->> 'ce_lipseste', x ->> 'de_ce', x ->> 'tip_raspuns',
              CASE WHEN jsonb_typeof(x -> 'unitate') = 'string' THEN x ->> 'unitate' END,
              CASE WHEN jsonb_typeof(x -> 'optiuni') = 'array' THEN x -> 'optiuni' END,
              x ->> 'unde_se_salveaza',
              ARRAY(SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(x -> 'activitati') = 'array' THEN x -> 'activitati' ELSE '[]'::jsonb END)),
              CASE WHEN jsonb_typeof(x -> 'pe_drum_critic') = 'boolean' THEN (x ->> 'pe_drum_critic')::boolean END, (x ->> 'blocanta')::boolean)
      ON CONFLICT (coada_id, cheie) DO NOTHING;
    END LOOP;
    SELECT count(*) INTO v_n FROM public.ofertare_grafic_intrebari WHERE coada_id = c.id AND stare = 'deschisa' AND blocanta;
    IF v_n = 0 THEN
      RAISE EXCEPTION 'Graficul automat: nicio întrebare blocantă deschisă (generatorul a repetat întrebări deja puse sau a dat doar întrebări neblocante)' USING ERRCODE = '22023';
    END IF;
    v_stare := 'asteapta_date';
  ELSE
    v_ver := p_rezultat -> 'versiune';
    IF jsonb_typeof(v_ver) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Graficul automat: versiunea nu are forma cerută' USING ERRCODE = '22023'; END IF;
    IF (CASE WHEN jsonb_typeof(v_ver -> 'activitati') = 'array' THEN jsonb_array_length(v_ver -> 'activitati') NOT BETWEEN 1 AND 3000 ELSE true END)
       OR jsonb_typeof(v_ver -> 'poarta') IS DISTINCT FROM 'object' OR jsonb_typeof(v_ver #> '{poarta,trece_verificarile}') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(v_ver -> 'snapshot') IS DISTINCT FROM 'object'
       OR (CASE coalesce(jsonb_typeof(v_ver -> 'durata_zile'), 'null') WHEN 'null' THEN false
                                                                    WHEN 'number' THEN (v_ver ->> 'durata_zile') !~ '^[0-9]{1,5}$' ELSE true END)
       OR coalesce(jsonb_typeof(v_ver -> 'nota'), 'null') NOT IN ('string', 'null') OR length(coalesce(v_ver ->> 'nota', '')) > 1000 THEN
      RAISE EXCEPTION 'Graficul automat: versiunea nu are forma cerută' USING ERRCODE = '22023';
    END IF;
    IF (v_tip = 'calculat') <> ((v_ver #>> '{poarta,trece_verificarile}') = 'true') THEN
      RAISE EXCEPTION 'Graficul automat: tipul rezultatului nu se potrivește cu verificările motorului' USING ERRCODE = '22023';
    END IF;
    IF v_tip = 'structural'
       AND (CASE WHEN jsonb_typeof(p_rezultat -> 'probleme') = 'array' THEN jsonb_array_length(p_rezultat -> 'probleme') NOT BETWEEN 1 AND 500 ELSE true END) THEN
      RAISE EXCEPTION 'Graficul automat: respingerea motorului cere lista problemelor' USING ERRCODE = '22023';
    END IF;
    SELECT coalesce(max(g.versiune), 0) + 1 INTO v_nr FROM public.grafic_versiuni g WHERE g.licitatie_id = c.licitatie_id;
    INSERT INTO public.grafic_versiuni (licitatie_id, versiune, mod, generat_de, durata_zile, poarta, snapshot, activitati, nota)
    VALUES (c.licitatie_id, v_nr, 'ai', c.cerut_de, (v_ver ->> 'durata_zile')::integer, v_ver -> 'poarta',
            (v_ver -> 'snapshot') || jsonb_build_object('coada_id', c.id, 'iteratie', c.iteratie, 'mod_cerere', c.mod, 'preluare', p_preluare),
            v_ver -> 'activitati', v_ver ->> 'nota')
    RETURNING id INTO v_ver_id;
    IF v_tip = 'calculat' THEN
      v_stare := 'verifica';
      v_intoarceri := 0;
    ELSE
      v_intoarceri := least(c.intoarceri_structurale + 1, 4);
      IF v_intoarceri > 3 THEN
        v_stare := 'asteapta_date';
        SELECT string_agg(left(coalesce(e ->> 'mesaj', e::text), 200), '; ') INTO v_probleme
          FROM (SELECT e FROM jsonb_array_elements(p_rezultat -> 'probleme') e LIMIT 8) s;
        INSERT INTO public.ofertare_grafic_intrebari (coada_id, licitatie_id, iteratie, cheie, origine, ce_lipseste, de_ce, tip_raspuns, unde_se_salveaza, blocanta)
        VALUES (c.id, c.licitatie_id, c.iteratie, 'limita-motor-' || c.iteratie, 'limita',
                left('Motorul de calcul a respins graficul de 4 ori la rând. Ultimele probleme: ' || coalesce(v_probleme, '-'), 2000),
                'Fără o decizie a omului (date noi sau o lămurire a cerinței) generatorul ar repeta aceleași greșeli; spec §6.3: la a patra întoarcere fluxul se oprește.',
                'text', 'grafic', true)
        ON CONFLICT (coada_id, cheie) DO NOTHING;
      ELSE
        v_stare := 'in_coada';
      END IF;
    END IF;
  END IF;
  v_rez := jsonb_build_object('ok', true, 'tip', v_tip, 'stare', v_stare, 'versiune_id', v_ver_id, 'versiune', v_nr, 'amprenta_rezultat', v_amp_rez);
  UPDATE public.ofertare_grafic_coada
     SET stare = v_stare, preluare_id = NULL, preluat_la = NULL, lease_pana = NULL, lucrator = NULL, preluari = 0,
         preluare_incheiata = p_preluare, rezultat_incheiat = v_rez, intoarceri_structurale = v_intoarceri,
         probleme = CASE v_tip WHEN 'structural' THEN p_rezultat -> 'probleme' WHEN 'calculat' THEN NULL ELSE probleme END,
         ultima_versiune_id = coalesce(v_ver_id, ultima_versiune_id),
         nota = CASE v_tip WHEN 'eroare' THEN v_nota WHEN 'intrebari' THEN 'Așteaptă răspunsurile omului.'
                           WHEN 'calculat' THEN 'Graficul a trecut verificările motorului; urmează verificarea independentă.'
                           ELSE CASE WHEN v_stare = 'asteapta_date' THEN 'Motorul a respins graficul de 4 ori: așteaptă decizia omului.'
                                     ELSE 'Motorul a respins graficul; generatorul reia cu lista problemelor.' END END,
         actualizat_la = now()
   WHERE id = c.id;
  RETURN v_rez;
END $f$;

-- drepturile: oamenii (authenticated) doar cele 4 RPC-uri; workerul (anon + secret) doar cele 7; nimic pentru PUBLIC / service_role
REVOKE ALL ON FUNCTION public.ofertare_grafic_porneste(bigint, text, numeric), public.ofertare_grafic_opreste(bigint),
  public.ofertare_grafic_raspunde(bigint, jsonb), public.ofertare_grafic_reia(bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ofertare_grafic_porneste(bigint, text, numeric), public.ofertare_grafic_opreste(bigint),
  public.ofertare_grafic_raspunde(bigint, jsonb), public.ofertare_grafic_reia(bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.ofertare_grafic_w_preia(text, text), public.ofertare_grafic_w_intrari(text, bigint, uuid),
  public.ofertare_grafic_w_document(text, bigint, uuid, bigint), public.ofertare_grafic_w_semnal(text, bigint, uuid, text),
  public.ofertare_grafic_w_rezerva(text, bigint, uuid, uuid, numeric, text),
  public.ofertare_grafic_w_deconteaza(text, bigint, uuid, text, numeric, integer, integer),
  public.ofertare_grafic_w_rezultat(text, bigint, uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ofertare_grafic_w_preia(text, text), public.ofertare_grafic_w_intrari(text, bigint, uuid),
  public.ofertare_grafic_w_document(text, bigint, uuid, bigint), public.ofertare_grafic_w_semnal(text, bigint, uuid, text),
  public.ofertare_grafic_w_rezerva(text, bigint, uuid, uuid, numeric, text),
  public.ofertare_grafic_w_deconteaza(text, bigint, uuid, text, numeric, integer, integer),
  public.ofertare_grafic_w_rezultat(text, bigint, uuid, jsonb) TO anon;
COMMENT ON FUNCTION public.ofertare_grafic_porneste(bigint, text, numeric) IS
  '20270214a: pornirea graficului automat — auth.uid() + fn_ofertare_poate_cheltui; o singură cerere vie pe licitație.';
COMMENT ON FUNCTION public.ofertare_grafic_w_preia(text, text) IS
  '20270214a: workerul graficului automat (serverul AI) — doar cu secretul Vault GRAFIC_WORKER_SECRET; fără el refuză tot.';

-- ─── 7. Postcondiții (drepturi, RLS, funcții, vecini) — înainte de COMMIT ───────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_acl text; v_drepturi text[] := ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
        v_rol text; v_drept text; v_asteptat boolean;
BEGIN
  -- tabelele: RLS activ, neforțat; drepturile EXACTE, verificate pe rând (has_table_privilege cu listă = ORICARE)
  FOR r IN SELECT * FROM (VALUES ('ofertare_grafic_coada', 'authenticated,service_role'), ('ofertare_grafic_intrebari', 'authenticated,service_role'),
                                 ('ofertare_grafic_apeluri', 'service_role')) v(t, cititori) LOOP
    IF NOT (SELECT relrowsecurity AND NOT relforcerowsecurity FROM pg_class WHERE oid = ('public.' || r.t)::regclass) THEN
      RAISE EXCEPTION '20270214a: postconditie RLS pe %', r.t;
    END IF;
    FOREACH v_rol IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      FOREACH v_drept IN ARRAY v_drepturi LOOP
        v_asteptat := v_drept = 'SELECT' AND v_rol = ANY (string_to_array(r.cititori, ','));
        IF has_table_privilege(v_rol, 'public.' || r.t, v_drept) IS DISTINCT FROM v_asteptat THEN
          RAISE EXCEPTION '20270214a: postconditie drept % % pe % (asteptat %)', v_rol, v_drept, r.t, v_asteptat;
        END IF;
      END LOOP;
      FOREACH v_drept IN ARRAY ARRAY['USAGE', 'SELECT', 'UPDATE'] LOOP
        IF has_sequence_privilege(v_rol, pg_get_serial_sequence('public.' || r.t, 'id'), v_drept) THEN
          RAISE EXCEPTION '20270214a: postconditie secventa % % pe %', v_rol, v_drept, r.t;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  IF (SELECT string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polroles::regrole[]::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-')
                        || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ' | ' ORDER BY c.relname, p.polname COLLATE "C")
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'ofertare\_grafic\_%')
     IS DISTINCT FROM 'ofertare_grafic_coada.ofertare_grafic_coada_sel:r:{authenticated}:( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare):- | '
                      || 'ofertare_grafic_intrebari.ofertare_grafic_intrebari_sel:r:{authenticated}:( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare):-' THEN
    RAISE EXCEPTION '20270214a: postconditie politici';
  END IF;
  -- funcțiile: inventarul EXACT, DEFINER (garda = INVOKER), cale sigură, proprietar postgres, EXECUTE exact
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_grafic_versiuni_ai_garda()', false, 'postgres:EXECUTE'),
      ('public.fn_ofertare_grafic_worker_ok(text)', true, 'postgres:EXECUTE'),
      ('public.fn_ofertare_grafic_date_intrari(bigint,bigint)', false, 'postgres:EXECUTE'),
      ('public.ofertare_grafic_porneste(bigint,text,numeric)', true, 'authenticated:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_opreste(bigint)', true, 'authenticated:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_raspunde(bigint,jsonb)', true, 'authenticated:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_reia(bigint)', true, 'authenticated:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_preia(text,text)', true, 'anon:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_intrari(text,bigint,uuid)', true, 'anon:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_document(text,bigint,uuid,bigint)', true, 'anon:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_semnal(text,bigint,uuid,text)', true, 'anon:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_rezerva(text,bigint,uuid,uuid,numeric,text)', true, 'anon:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_deconteaza(text,bigint,uuid,text,numeric,integer,integer)', true, 'anon:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_rezultat(text,bigint,uuid,jsonb)', true, 'anon:EXECUTE,postgres:EXECUTE')
    ) v(f, definer, acl) LOOP
    SELECT string_agg(pg_get_userbyid(e.grantee) || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END, ',' ORDER BY pg_get_userbyid(e.grantee) COLLATE "C")
      INTO v_acl FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e WHERE p.oid = to_regprocedure(r.f) AND e.grantee <> 0;
    IF to_regprocedure(r.f) IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(r.f) AND p.prosecdef = r.definer AND p.proconfig = ARRAY['search_path=public, pg_temp']
                        AND pg_get_userbyid(p.proowner) = 'postgres'
                        AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0))
       OR v_acl IS DISTINCT FROM r.acl THEN
      RAISE EXCEPTION '20270214a: postconditie functie % (acl %)', r.f, coalesce(v_acl, '-');
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        AND (p.proname LIKE 'ofertare\_grafic\_%' OR p.proname LIKE 'fn\_ofertare\_grafic\_%' OR p.proname = 'fn_grafic_versiuni_ai_garda')) <> 14 THEN
    RAISE EXCEPTION '20270214a: postconditie inventar functii (14)';
  END IF;
  -- politica restrictivă pe grafic_versiuni: exact una, RESTRICTIVE, SELECT, authenticated, expresia livrată
  IF (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'public.grafic_versiuni'::regclass AND p.polname = 'grafic_ver_ai_doar_ofertare' AND NOT p.polpermissive
        AND p.polcmd = 'r' AND p.polroles::regrole[]::text = '{authenticated}' AND p.polwithcheck IS NULL
        AND pg_get_expr(p.polqual, p.polrelid) = '((lower(btrim(COALESCE(mod, ''''::text))) <> ''ai''::text) OR ( SELECT fn_are_acces_ofertare() AS fn_are_acces_ofertare))') <> 1 THEN
    RAISE EXCEPTION '20270214a: postconditie politica grafic_ver_ai_doar_ofertare';
  END IF;
  -- triggerul de gardă: exact unul, BEFORE INSERT OR UPDATE, pe rând, activ, fără WHEN / argumente / coloane
  IF (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid = 'public.grafic_versiuni'::regclass AND t.tgname = 'trg_grafic_versiuni_ai_garda'
        AND t.tgfoid = 'public.fn_grafic_versiuni_ai_garda()'::regprocedure AND t.tgenabled = 'O' AND t.tgtype = 23 AND t.tgqual IS NULL AND t.tgnargs = 0
        AND cardinality(t.tgattr::int2[]) = 0) <> 1 THEN
    RAISE EXCEPTION '20270214a: postconditie trigger de garda';
  END IF;
  -- vecinii: politicile, triggerele proprii (fără cel nou) și drepturile pe ofertare_licitatii / grafic_versiuni = cele de dinainte
  IF (
    -- >>> VECINI 20270214a
    SELECT md5(coalesce((SELECT string_agg(c.relname || ':' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                          || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname, p.polname COLLATE "C")
                          FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_licitatii', 'grafic_versiuni')
                                 AND p.polname <> 'grafic_ver_ai_doar_ofertare'), '')
      || '#' || coalesce((SELECT string_agg(c.relname || ':' || tg.tgname || ':' || tg.tgenabled::text || ':' || tg.tgfoid::regprocedure::text, ',' ORDER BY c.relname, tg.tgname COLLATE "C")
                          FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                         WHERE NOT tg.tgisinternal AND tg.tgname <> 'trg_grafic_versiuni_ai_garda'
                           AND c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_licitatii', 'grafic_versiuni')), '-')
      || '#' || (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                    SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                      FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a), '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, ',' ORDER BY c.relname)
                   FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_licitatii', 'grafic_versiuni')))
    -- <<< VECINI 20270214a
    ) IS DISTINCT FROM current_setting('gazpet.grafic_vecini', true) THEN
    RAISE EXCEPTION '20270214a: postconditie vecini (politici / triggere / drepturi pe ofertare_licitatii, grafic_versiuni)';
  END IF;
  -- secretul workerului: fără format valid sau fără secret în Vault = refuz (fail-closed)
  IF public.fn_ofertare_grafic_worker_ok(NULL) OR public.fn_ofertare_grafic_worker_ok('') OR public.fn_ofertare_grafic_worker_ok(repeat('z', 64))
     OR public.fn_ofertare_grafic_worker_ok(upper(md5('x') || md5('y'))) THEN
    RAISE EXCEPTION '20270214a: postconditie secret worker';
  END IF;
END $post$;
