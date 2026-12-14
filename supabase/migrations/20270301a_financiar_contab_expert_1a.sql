-- Version 20270301120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270301a_financiar_contab_expert_1a.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al runnerului
--   în aceeași tranzacție, migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă
--   (scripts/livrare_l15_manifest.sh --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai
--   runnerului): supabase/tests/20270301a_financiar_contab_expert_1a.l15.obiecte.tsv. Preview pe producție (doar citire):
--   supabase/tests/20270301a_financiar_contab_expert_1a_preview.sql. Dry-run pe clonă după aplicare (ROLLBACK):
--   supabase/tests/20270301a_financiar_contab_expert_1a_dryrun.sql. Proba locală: scripts/pglite/test_contab_expert_local.mjs.
-- LOCK-urile sunt scrise STATIC, la nivelul de sus, câte unul pe linie, în forma acceptată de runner (setul de ZI se stabilește din text); nimic dinamic.
-- Numărul: 20270301a (20270207a e luat de izometrie/subcontractor-pachet pe branch, 06.12.2026).
-- 20270301a_financiar_contab_expert_1a — Financiar: importul WinMentor Expert („Analiza descriptivă”), specificația docs/FINANCIAR/IMPORT_EXPERT_SPEC.md
--   v5.1, ETAPA 1a (ADITIVĂ, §12): se poate aplica singură, fluxul vechi (edge-ul v12 + tab-ul vechi) rămâne funcțional. Poarta
--   contab_config_flux.flux_nou_activ = false → TOATE RPC-urile noi răspund {ok:false, cod:'FLUX_INACTIV'}; etapa 1b (20270301b) o deschide.
-- Ce face:
--   1. Rolul dedicat contab_owner (NOLOGIN NOINHERIT NOBYPASSRLS; postgres are doar SET pe el, ca izo_registru_writer din 20261102a): proprietarul TUTUROR
--      funcțiilor contab_* care scriu. Tabelele rămân ale lui postgres (administrarea DDL, în afara garanției §4.9); contab_owner primește DOAR drepturile DML
--      de care au nevoie funcțiile lui, prin GRANT + o politică „owner_all” pe fiecare tabel protejat. anon / authenticated / service_role: NICIUN drept de
--      scriere pe niciun tabel contab_* (V01) — singura cale de scriere sunt funcțiile SECURITY DEFINER ale lui contab_owner. Patru funcții „cititor” rămân
--      ale lui postgres (apelantul auth.uid(), dreptul din profiles / user_module_access, citirea pentru RLS): contab_owner n-are USAGE pe schema auth și e
--      sub RLS pe profiles; ele doar citesc.
--   2. Tabele NOI: contab_config_flux (poarta + contul de automatizare), contab_contract_map + contab_cont_clasificare (dicționare editabile, §4.5, seed din
--      contab_santier_map + D1), contab_config_versiuni (snapshot imuabil de configurare, §4.6), contab_clasif_confirmari + contab_perimetru_confirmari (D1 / D6),
--      contab_expert_linii_sursa (stratul sursă, fără SELECT pentru authenticated), contab_expert_linii_abateri, contab_expert_linii_persoane (date personale
--      izolate), contab_expert_derogari, contab_expert_audit (append-only), contab_expert_obligatii (reminder §10).
--   3. Coloanele noi, NULLABLE, pe contab_expert_importuri / contab_expert_linii (§4.1 / §4.3) + lărgirea sumelor la numeric(18,4) / numeric(22,4) (I6: sume
--      exacte; valorile existente sunt reprezentabile identic — verificat în $stare$ și $post$). Fără CHECK-uri, fără trigger pe tabelele vechi (etapa 1b).
--   4. Funcțiile: regulile r1 (§6: clasa, destinația, abaterile ca SET, tratamentul implicit care bate matricea, categoria unică), hash-urile fără recursie
--      (§7.2), internele de staging (intern_creeaza / adauga_sursa / sigileaza / invalideaza / timeout / tentativa — EXECUTE doar service_role),
--      publicele (activeaza / respinge / derogare / rezumat / fisier_drept / config_curenta / mapare / clasif / confirmări — EXECUTE authenticated),
--      trigger-ele de imutabilitate și marcajul de operație (contab.op) pe tabelele noi; publicele pun marcajul prin interna contab_op_marcaj (EXECUTE doar
--      contab_owner), ca textul lor să nu conțină set_config (gate-ul permanent 0e, SEC F2, scripts/control_0e.sql: 0 rânduri după livrare).
--   5. Sub-modulele în app_modules (FK user_module_access.module): financiar.contab_propune / financiar.contab_activeaza / financiar.contab_mapare — DOAR
--      cheile; acordarea lor în producție = decizia explicită a owner-ului (D4), nu face parte din migrare.
-- Lock-uri (L01 / L06 / L14), statice, ÎNAINTEA verificărilor de stare, ținute până la COMMIT; ocupat = 55P03, nimic schimbat: ACCESS EXCLUSIVE pe
--   contab_expert_importuri + contab_expert_linii (coloane noi, tipuri lărgite, FK-uri noi spre ele), SHARE ROW EXCLUSIVE pe contab_santier_map (seed-ul
--   citește) și executie_proiecte (ținta FK-ului contab_contract_map). Ordinea lock-urilor din RPC-uri (în fiecare): advisory lunar
--   (contab_expert, societate||luna) → importul FOR UPDATE (și loturile: serializate pe import) → activul curent FOR UPDATE → copii ORDER BY id; advisory
--   contab_config → dicționare. Dreptul actorului se REVERIFICĂ după fiecare lock care poate aștepta (advisory și FOR UPDATE), înaintea oricărei scrieri.
-- Date: nicio dată existentă nu e scrisă sau ștearsă; seed-urile scriu DOAR în tabelele noi (dicționare, versiunea de configurare v1, poarta închisă) și
--   în app_modules (3 chei). Iulie (legacy) rămâne neatinsă (etapa 1b o marchează legacy).
-- IZO_PORTI: RITUALUL porților (docs/izometrie/PORTI_REGULA.md): GRANT CREATE ON SCHEMA public (temporar, pentru ALTER FUNCTION … OWNER TO contab_owner, apoi
--   REVOKE) e o atingere „sigură” → garda PRE în $pre$, cele 5 ștampile calculate + garda POST în $post$ (nimic izo_* / executie_* / storage scris;
--   nicio funcție nouă nu are SQL dinamic). Verificat de proba PGlite cu poarta E2 reală (fixturi/porti_reale_e2.mjs).
-- Revenire: supabase/revenire/20270301a_financiar_contab_expert_1a_ROLLBACK.sql (refuză cu date în tabelele noi în afara seed-ului; scoate tot, repune tipurile).
DO $pre$
DECLARE v_plafon text; r record; v_tip text; v_necunoscute text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270301a_financiar_contab_expert_1a:' || txid_current() THEN
    RAISE EXCEPTION '20270301a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270301a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270301a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270301a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270301a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270122a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270301a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  -- IZO PRE (docs/izometrie/PORTI_REGULA.md): porțile verzi înaintea primei schimbări
  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN RAISE EXCEPTION '20270301a: portile Izometrie (fn_izo_porti_lipsa) lipsesc'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270301a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
  -- drepturile de care are nevoie postgres NOSUPERUSER (ca 20261102a / 20261118a): CREATEROLE, CREATE pe public, rolurile API
  IF (SELECT rolcreaterole FROM pg_roles WHERE rolname = current_user) IS NOT TRUE THEN RAISE EXCEPTION '20270301a: postgres fara CREATEROLE; nimic schimbat'; END IF;
  IF NOT has_schema_privilege('public', 'CREATE') THEN RAISE EXCEPTION '20270301a: postgres fara CREATE pe schema public; nimic schimbat'; END IF;
  IF to_regrole('anon') IS NULL OR to_regrole('authenticated') IS NULL OR to_regrole('service_role') IS NULL THEN
    RAISE EXCEPTION '20270301a: rolurile API (anon / authenticated / service_role) lipsesc; nimic schimbat';
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL THEN RAISE EXCEPTION '20270301a: auth.uid() lipseste'; END IF;
  IF to_regclass('public.contab_expert_importuri') IS NULL OR to_regclass('public.contab_expert_linii') IS NULL OR to_regclass('public.contab_santier_map') IS NULL
     OR to_regclass('public.profiles') IS NULL OR to_regclass('public.user_module_access') IS NULL OR to_regclass('public.app_modules') IS NULL
     OR to_regclass('public.executie_proiecte') IS NULL THEN
    RAISE EXCEPTION '20270301a: lipsesc tabelele cerute (contab_expert_* / contab_santier_map / profiles / user_module_access / app_modules / executie_proiecte); nimic schimbat';
  END IF;
  -- obiectele noi nu există (reaplicare = refuz), după nume / prefix
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'contab_owner')
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v', 'S', 'i')
                 AND c.relname LIKE 'contab\_%' AND c.relname NOT IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map',
                   'contab_expert_importuri_id_seq', 'contab_expert_linii_id_seq', 'contab_expert_importuri_pkey', 'contab_expert_importuri_luna_key',
                   'contab_expert_linii_pkey', 'contab_santier_map_pkey', 'contab_expert_linii_cont_idx', 'contab_expert_linii_import_id_idx', 'contab_expert_linii_proiect_id_idx'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_%')
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_contab\_%')
     OR EXISTS (SELECT 1 FROM pg_type t WHERE t.typnamespace = 'public'::regnamespace AND t.typname LIKE 'contab\_%' AND t.typrelid NOT IN
                 (SELECT oid FROM pg_class WHERE relname IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map')))
     OR EXISTS (SELECT 1 FROM public.app_modules m WHERE m.key LIKE 'financiar.contab\_%')
     OR EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = 'contabilitate') THEN
    RAISE EXCEPTION '20270301a: obiectele exista deja (reaplicare)';
  END IF;
  IF to_regclass('storage.buckets') IS NULL OR to_regclass('storage.objects') IS NULL THEN RAISE EXCEPTION '20270301a: schema storage lipseste; nimic schimbat'; END IF;
  -- tabelele vechi au EXACT forma v12 (coloanele citite / scrise aici; create direct în producție, 21.08.2026)
  FOR r IN SELECT * FROM (VALUES
      ('contab_expert_importuri', 'id', 'bigint'), ('contab_expert_importuri', 'luna', 'date'), ('contab_expert_importuri', 'fisier_nume', 'text'),
      ('contab_expert_importuri', 'storage_path', 'text'), ('contab_expert_importuri', 'gmail_message_id', 'text'), ('contab_expert_importuri', 'nr_linii', 'integer'),
      ('contab_expert_importuri', 'total_venit', 'numeric'), ('contab_expert_importuri', 'total_cheltuiala', 'numeric'),
      ('contab_expert_importuri', 'importat_la', 'timestamp with time zone'), ('contab_expert_importuri', 'importat_de', 'uuid'),
      ('contab_expert_linii', 'id', 'bigint'), ('contab_expert_linii', 'import_id', 'bigint'), ('contab_expert_linii', 'nr_crt', 'integer'),
      ('contab_expert_linii', 'document_nr', 'text'), ('contab_expert_linii', 'document_data', 'date'), ('contab_expert_linii', 'partener', 'text'),
      ('contab_expert_linii', 'articol', 'text'), ('contab_expert_linii', 'gestiune', 'text'), ('contab_expert_linii', 'santier_text', 'text'),
      ('contab_expert_linii', 'proiect_id', 'bigint'), ('contab_expert_linii', 'venit', 'numeric'), ('contab_expert_linii', 'cheltuiala', 'numeric'),
      ('contab_expert_linii', 'cont', 'text'), ('contab_expert_linii', 'tronson', 'text'), ('contab_expert_linii', 'persoana_nume', 'text'),
      ('contab_santier_map', 'santier_text', 'text'), ('contab_santier_map', 'proiect_id', 'bigint'),
      ('profiles', 'id', 'uuid'), ('profiles', 'is_owner', 'boolean'), ('profiles', 'can_access_salarii', 'boolean'),
      ('user_module_access', 'profile_id', 'uuid'), ('user_module_access', 'module', 'text'), ('user_module_access', 'access_level', 'text'),
      ('app_modules', 'key', 'text'), ('app_modules', 'parent_key', 'text'), ('executie_proiecte', 'id', 'bigint|integer')
    ) v(t, c, tipuri) LOOP
    SELECT data_type INTO v_tip FROM information_schema.columns WHERE table_schema = 'public' AND table_name = r.t AND column_name = r.c;
    IF v_tip IS NULL OR NOT (v_tip = ANY (string_to_array(r.tipuri, '|'))) THEN
      RAISE EXCEPTION '20270301a: coloana %.% lipseste sau are alt tip (%; asteptat %)', r.t, r.c, coalesce(v_tip, 'lipsa'), r.tipuri;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contab_expert_importuri') <> 10
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contab_expert_linii') <> 15 THEN
    RAISE EXCEPTION '20270301a: contab_expert_importuri / _linii au alte coloane decat forma v12 (10 / 15); nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.contab_expert_linii'::regclass AND a.attname = 'venit' AND format_type(a.atttypid, a.atttypmod) = 'numeric(14,2)')
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.contab_expert_linii'::regclass AND a.attname = 'cheltuiala' AND format_type(a.atttypid, a.atttypmod) = 'numeric(14,2)')
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.contab_expert_importuri'::regclass AND a.attname = 'total_venit' AND format_type(a.atttypid, a.atttypmod) = 'numeric(14,2)')
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.contab_expert_importuri'::regclass AND a.attname = 'total_cheltuiala' AND format_type(a.atttypid, a.atttypmod) = 'numeric(14,2)') THEN
    RAISE EXCEPTION '20270301a: sumele vechi nu sunt numeric(14,2) (largirea e scrisa pe tipul v12); nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.contab_expert_importuri'::regclass AND k.conname = 'contab_expert_importuri_luna_key' AND k.contype = 'u')
     OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'public.contab_santier_map'::regclass AND p.polname = 'scriere autentificati mapare') THEN
    RAISE EXCEPTION '20270301a: UNIQUE(luna) sau politica ALL veche pe contab_santier_map lipsesc (etapa 1b le scoate; aici trebuie sa existe); nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.app_modules m WHERE m.key = 'financiar') THEN RAISE EXCEPTION '20270301a: modulul financiar lipseste din app_modules; nimic schimbat'; END IF;
END $pre$;

-- ─── 0. Lock-urile, ÎNAINTEA verificărilor de stare (L14); statice, câte unul pe linie (verificarea de zi a runnerului le citește din text) ─────────
LOCK TABLE public.contab_expert_importuri, public.contab_expert_linii IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.contab_santier_map, public.executie_proiecte IN SHARE ROW EXCLUSIVE MODE NOWAIT;

-- ─── 1. Starea de dinainte, sub lock ───────────────────────────────────────────────────────────────────────────────────────────────────────
DO $stare$
DECLARE v_dubluri text;
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270301a: tabelele tinta obtinute la % ms de la BEGIN (NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  -- datele vechi, amprentate (recomparate în $post$ după lărgirea tipurilor): importurile și liniile, octet cu octet pe rândul întreg
  PERFORM set_config('gazpet.contab_date', (SELECT count(*) || ':' || md5(coalesce(string_agg(jsonb_build_object('id', i.id, 'luna', i.luna, 'fisier_nume', i.fisier_nume, 'storage_path', i.storage_path, 'gmail_message_id', i.gmail_message_id,
          'nr_linii', i.nr_linii, 'total_venit', i.total_venit::numeric(14,2)::text, 'total_cheltuiala', i.total_cheltuiala::numeric(14,2)::text, 'importat_la', i.importat_la, 'importat_de', i.importat_de)::text, '|' ORDER BY i.id), ''))
        FROM public.contab_expert_importuri i)
    || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(jsonb_build_object('id', l.id, 'import_id', l.import_id, 'nr_crt', l.nr_crt, 'document_nr', l.document_nr, 'document_data', l.document_data,
          'partener', l.partener, 'articol', l.articol, 'gestiune', l.gestiune, 'santier_text', l.santier_text, 'proiect_id', l.proiect_id, 'venit', l.venit::numeric(14,2)::text,
          'cheltuiala', l.cheltuiala::numeric(14,2)::text, 'cont', l.cont, 'tronson', l.tronson, 'persoana_nume', l.persoana_nume)::text, '|' ORDER BY l.id), ''))
        FROM public.contab_expert_linii l)
    || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(m)::text, '|' ORDER BY m.santier_text COLLATE "C"), '')) FROM public.contab_santier_map m), true);
  -- politicile / trigger-ele / drepturile tabelelor vechi, neschimbate de 1a (recomparate în $post$)
  PERFORM set_config('gazpet.contab_politici', (SELECT md5(string_agg(c.relname || ':' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname, p.polname COLLATE "C"))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relname IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map') AND p.polname NOT LIKE '%\_owner\_all')
    || '#' || coalesce((SELECT string_agg(c.relname || ':' || tg.tgname, ',' ORDER BY c.relname, tg.tgname) FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                WHERE NOT tg.tgisinternal AND c.relname IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map')), '-')
    || '#' || (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                  SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                    FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e WHERE e.grantee IS DISTINCT FROM to_regrole('contab_owner')::oid) a), '-'), ',' ORDER BY c.relname) FROM pg_class c
                WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map')), true);
  -- seed-ul dicționarului de contracte e DETERMINIST: două santier_text care normalizează la fel trebuie să indice același proiect
  SELECT string_agg(x.norm, ', ') INTO v_dubluri FROM (
    SELECT upper(nullif(btrim(regexp_replace(replace(m.santier_text, chr(160), ' '), '[[:space:]]+', ' ', 'g')), '')) AS norm
      FROM public.contab_santier_map m WHERE m.proiect_id IS NOT NULL GROUP BY 1 HAVING count(DISTINCT m.proiect_id) > 1) x;
  IF v_dubluri IS NOT NULL THEN RAISE EXCEPTION '20270301a: contab_santier_map are mapari contradictorii dupa normalizare (%): se curata inainte; nimic schimbat', v_dubluri; END IF;
  PERFORM set_config('gazpet.contab_seed_n', (SELECT count(DISTINCT upper(nullif(btrim(regexp_replace(replace(m.santier_text, chr(160), ' '), '[[:space:]]+', ' ', 'g')), '')))::text
    FROM public.contab_santier_map m WHERE m.proiect_id IS NOT NULL AND nullif(btrim(m.santier_text), '') IS NOT NULL), true);
  -- sumele vechi sunt reprezentabile identic în tipurile lărgite (numeric(14,2) ⊂ numeric(18,4)): nicio valoare peste 12 cifre întregi
  IF EXISTS (SELECT 1 FROM public.contab_expert_linii l WHERE abs(l.venit) >= 1000000000000 OR abs(l.cheltuiala) >= 1000000000000)
     OR EXISTS (SELECT 1 FROM public.contab_expert_importuri i WHERE abs(i.total_venit) >= 1000000000000 OR abs(i.total_cheltuiala) >= 1000000000000) THEN
    RAISE EXCEPTION '20270301a: sume vechi nereprezentabile in tipurile largite; nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.contab_sume', (SELECT md5(coalesce(string_agg(l.id || ':' || l.venit::numeric(14,2)::text || ':' || l.cheltuiala::numeric(14,2)::text, '|' ORDER BY l.id), '')) FROM public.contab_expert_linii l)
    || '#' || (SELECT md5(coalesce(string_agg(i.id || ':' || coalesce(i.total_venit::numeric(14,2)::text, '-') || ':' || coalesce(i.total_cheltuiala::numeric(14,2)::text, '-'), '|' ORDER BY i.id), '')) FROM public.contab_expert_importuri i), true);
END $stare$;

-- ─── 2. Rolul dedicat (V01) ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE ROLE contab_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- PG16+: creatorul non-superuser primește automat ADMIN (fără SET / INHERIT); SET e necesar la ALTER FUNCTION … OWNER TO (ca 20261102a)
GRANT contab_owner TO postgres WITH INHERIT FALSE, SET TRUE;
GRANT USAGE ON SCHEMA public TO contab_owner;

-- ─── 3. Sub-modulele (chei pentru user_module_access; acordarea = decizia owner-ului, D4) ──────────────────────────────────────────────────
INSERT INTO public.app_modules (key, parent_key, name, icon, description, is_active, show_on_homepage)
VALUES ('financiar.contab_propune', 'financiar', 'Financiar — Contabilitate: propune import', '📥', 'Încarcă exportul WinMentor Expert și pornește o tentativă / revizie (nu activează).', true, false),
       ('financiar.contab_activeaza', 'financiar', 'Financiar — Contabilitate: activează import', '✅', 'Activează sau respinge un import propus, după ce a văzut previzualizarea.', true, false),
       ('financiar.contab_mapare', 'financiar', 'Financiar — Contabilitate: mapare și clasificare', '🗂', 'Dicționarul contractelor, matricea conturilor, confirmările D1 / D6.', true, false);

-- ─── 3b. Bucket-ul privat al fișierelor brute (§8): fără politici pe storage.objects pentru authenticated — obiectele le scrie / semnează DOAR edge-ul, cu service_role ─
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('contabilitate', 'contabilitate', false, 10485760, ARRAY['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
ON CONFLICT (id) DO NOTHING;

-- ─── 4. Poarta fluxului nou + contul de automatizare (scrise DOAR prin migrare: niciun drept DML pentru vreun rol) ─────────────────────────
CREATE TABLE public.contab_config_flux (
  id smallint PRIMARY KEY CONSTRAINT contab_config_flux_id_ck CHECK (id = 1),
  flux_nou_activ boolean NOT NULL DEFAULT false,
  automat_profile_id uuid,
  -- ETALONUL inventarului vechi la aplicarea 1a (identitatea importului legacy + amprenta datelor lui): etapa 1b îl compară EXACT cu inventarul de la aplicarea ei
  -- (precondiția anti-drift, Copilot r5; Jakarinos #1293 r1 P1.6: luna singură nu dovedește identitatea)
  etalon_1a text CONSTRAINT contab_config_flux_etalon_ck CHECK (etalon_1a ~ '^[0-9]+:[0-9a-f]{32}$'),
  actualizat_la timestamptz NOT NULL DEFAULT now());
INSERT INTO public.contab_config_flux (id, flux_nou_activ, automat_profile_id) VALUES (1, false, NULL);

-- ─── 5. Dicționarele editabile (§4.5) și versiunile imuabile de configurare (§4.6) ─────────────────────────────────────────────────────────
CREATE TABLE public.contab_contract_map (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contract_norm text NOT NULL CONSTRAINT contab_contract_map_norm_uq UNIQUE
    CONSTRAINT contab_contract_map_norm_ck CHECK (contract_norm <> '' AND contract_norm = upper(btrim(regexp_replace(contract_norm, '[[:space:]]+', ' ', 'g'))) AND length(contract_norm) <= 200),
  tip text NOT NULL CONSTRAINT contab_contract_map_tip_ck CHECK (tip IN ('proiect', 'parc_auto', 'investitii', 'centru_intern', 'exclus')),
  proiect_id bigint CONSTRAINT contab_contract_map_proiect_fk REFERENCES public.executie_proiecte(id) ON DELETE RESTRICT,
  motiv text CONSTRAINT contab_contract_map_motiv_ck CHECK (motiv IS NULL OR length(motiv) <= 500),
  actualizat_de uuid,
  actualizat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT contab_contract_map_proiect_ck CHECK ((tip = 'proiect') = (proiect_id IS NOT NULL)));
CREATE TABLE public.contab_cont_clasificare (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  prefix text NOT NULL CONSTRAINT contab_cont_clasificare_prefix_ck CHECK (prefix ~ '^[0-9]{1,4}([.][0-9]{1,4})?$'),
  conditie text NOT NULL CONSTRAINT contab_cont_clasificare_conditie_ck CHECK (conditie IN ('oricare', 'cu_partener', 'fara_partener')),
  clasa text NOT NULL CONSTRAINT contab_cont_clasificare_clasa_ck CHECK (clasa IN ('cost', 'stoc_consumat', 'investitie', 'finantare', 'avans', 'exclus')),
  motiv text CONSTRAINT contab_cont_clasificare_motiv_ck CHECK (motiv IS NULL OR length(motiv) <= 500),
  actualizat_de uuid,
  actualizat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT contab_cont_clasificare_uq UNIQUE (prefix, conditie));
CREATE TABLE public.contab_config_versiuni (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  map jsonb NOT NULL CONSTRAINT contab_config_versiuni_map_ck CHECK (jsonb_typeof(map) = 'array'),
  clasif jsonb NOT NULL CONSTRAINT contab_config_versiuni_clasif_ck CHECK (jsonb_typeof(clasif) = 'array'),
  aliasuri_flota jsonb NOT NULL DEFAULT '[]'::jsonb CONSTRAINT contab_config_versiuni_aliasuri_ck CHECK (jsonb_typeof(aliasuri_flota) = 'array'),
  map_hash text NOT NULL CONSTRAINT contab_config_versiuni_map_hash_ck CHECK (map_hash ~ '^[0-9a-f]{64}$'),
  clasif_hash text NOT NULL CONSTRAINT contab_config_versiuni_clasif_hash_ck CHECK (clasif_hash ~ '^[0-9a-f]{64}$'),
  creat_de uuid,
  creat_la timestamptz NOT NULL DEFAULT now(),
  motiv text CONSTRAINT contab_config_versiuni_motiv_ck CHECK (motiv IS NULL OR length(motiv) <= 500));
CREATE TABLE public.contab_clasif_confirmari (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clasif_hash text NOT NULL CONSTRAINT contab_clasif_confirmari_hash_uq UNIQUE CONSTRAINT contab_clasif_confirmari_hash_ck CHECK (clasif_hash ~ '^[0-9a-f]{64}$'),
  confirmat_de uuid NOT NULL,
  confirmat_la timestamptz NOT NULL DEFAULT now(),
  nota text CONSTRAINT contab_clasif_confirmari_nota_ck CHECK (nota IS NULL OR length(nota) <= 500));
CREATE TABLE public.contab_perimetru_confirmari (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  societate text NOT NULL CONSTRAINT contab_perimetru_confirmari_societate_ck CHECK (societate = 'GAZPET'),
  moneda text NOT NULL CONSTRAINT contab_perimetru_confirmari_moneda_ck CHECK (moneda = 'RON'),
  confirmat_de uuid NOT NULL,
  confirmat_la timestamptz NOT NULL DEFAULT now(),
  nota text CONSTRAINT contab_perimetru_confirmari_nota_ck CHECK (nota IS NULL OR length(nota) <= 500),
  CONSTRAINT contab_perimetru_confirmari_uq UNIQUE (societate, moneda));

-- ─── 6. Coloanele noi pe tabelele vechi (NULLABLE, fără CHECK; etapa 1b le închide) + lărgirea sumelor (I6) ───────────────────────────────
ALTER TABLE public.contab_expert_importuri
  ALTER COLUMN total_venit TYPE numeric(22,4),
  ALTER COLUMN total_cheltuiala TYPE numeric(22,4),
  ADD COLUMN societate text,
  ADD COLUMN moneda text,
  ADD COLUMN varianta text,
  ADD COLUMN perioada_de date,
  ADD COLUMN perioada_pana date,
  ADD COLUMN stare text,
  ADD COLUMN sursa text,
  ADD COLUMN cerere_id uuid,
  ADD COLUMN cerere_payload_hash text,
  ADD COLUMN precedent_id bigint CONSTRAINT contab_expert_importuri_precedent_fk REFERENCES public.contab_expert_importuri(id) ON DELETE RESTRICT,
  ADD COLUMN sha256_fisier text,
  ADD COLUMN parser_versiune text,
  ADD COLUMN reguli_versiune text,
  ADD COLUMN config_versiune_id bigint CONSTRAINT contab_expert_importuri_config_fk REFERENCES public.contab_config_versiuni(id) ON DELETE RESTRICT,
  ADD COLUMN manifest jsonb,
  ADD COLUMN raport_validare jsonb,
  ADD COLUMN snapshot_hash text,
  ADD COLUMN sigilat_la timestamptz,
  ADD COLUMN propus_de uuid,
  ADD COLUMN regim_venit text,
  ADD COLUMN revizie integer,
  ADD COLUMN motiv_revizie text,
  ADD COLUMN activat_de uuid,
  ADD COLUMN activat_la timestamptz,
  ADD COLUMN review_hash_activat text,
  ADD COLUMN activ_comparat_id bigint,
  ADD COLUMN activ_comparat_snapshot_hash text,
  ADD COLUMN context_aprobare jsonb,
  ADD COLUMN respins_de uuid,
  ADD COLUMN respins_la timestamptz,
  ADD COLUMN respins_motiv text,
  ADD COLUMN invalid_motiv text,
  ADD COLUMN invalidat_de_tehnic text;
CREATE UNIQUE INDEX contab_expert_importuri_cerere_uq ON public.contab_expert_importuri (cerere_id);
CREATE INDEX contab_expert_importuri_luna_stare_idx ON public.contab_expert_importuri (societate, luna, stare);

-- ─── 7. Stratul sursă (§4.2): doar INSERT prin intern_adauga_sursa, fără SELECT pentru authenticated (conține nume) ───────────────────────
CREATE TABLE public.contab_expert_linii_sursa (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  import_id bigint NOT NULL CONSTRAINT contab_expert_linii_sursa_import_fk REFERENCES public.contab_expert_importuri(id) ON DELETE RESTRICT,
  rand_fizic integer NOT NULL CONSTRAINT contab_expert_linii_sursa_rand_ck CHECK (rand_fizic >= 3),
  nr_crt integer NOT NULL CONSTRAINT contab_expert_linii_sursa_nr_ck CHECK (nr_crt >= 1),
  document_nr text,
  document_data date NOT NULL,
  partener text,
  articol text,
  gestiune text,
  contract_brut text,
  venit_text text CONSTRAINT contab_expert_linii_sursa_venit_text_ck CHECK (venit_text IS NULL OR venit_text ~ '^-?[0-9]{1,12}[.][0-9]{4}$'),
  chelt_text text CONSTRAINT contab_expert_linii_sursa_chelt_text_ck CHECK (chelt_text IS NULL OR chelt_text ~ '^-?[0-9]{1,12}[.][0-9]{4}$'),
  venit numeric(18,4),
  cheltuiala numeric(18,4),
  tronson text,
  cont text NOT NULL,
  persoana_nume text,
  hash_linie text NOT NULL CONSTRAINT contab_expert_linii_sursa_hash_ck CHECK (hash_linie ~ '^[0-9a-f]{64}$'),
  CONSTRAINT contab_expert_linii_sursa_uq UNIQUE (import_id, rand_fizic),
  CONSTRAINT contab_expert_linii_sursa_venit_ck CHECK ((venit IS NULL) = (venit_text IS NULL)),
  CONSTRAINT contab_expert_linii_sursa_chelt_ck CHECK ((cheltuiala IS NULL) = (chelt_text IS NULL)));

-- ─── 8. Stratul snapshot: coloanele noi pe contab_expert_linii (§4.3) + abaterile + persoanele ─────────────────────────────────────────────
ALTER TABLE public.contab_expert_linii
  ALTER COLUMN venit TYPE numeric(18,4),
  ALTER COLUMN cheltuiala TYPE numeric(18,4),
  ADD COLUMN sursa_id bigint CONSTRAINT contab_expert_linii_sursa_fk REFERENCES public.contab_expert_linii_sursa(id) ON DELETE RESTRICT,
  ADD COLUMN rand_fizic integer,
  ADD COLUMN contract_norm text,
  ADD COLUMN destinatie_tip text,
  ADD COLUMN destinatie_proiect_id bigint,
  ADD COLUMN clasa text,
  ADD COLUMN categorie_bruta text,
  ADD COLUMN hash_linie text;
CREATE UNIQUE INDEX contab_expert_linii_sursa_id_uq ON public.contab_expert_linii (sursa_id);
CREATE TABLE public.contab_expert_linii_abateri (
  linie_id bigint NOT NULL CONSTRAINT contab_expert_linii_abateri_linie_fk REFERENCES public.contab_expert_linii(id) ON DELETE RESTRICT,
  familie text NOT NULL CONSTRAINT contab_expert_linii_abateri_familie_ck CHECK (familie IN ('venit_regim_erp', 'cont_64', '625_fara_partener', 'investitii_cont', '213_alt_contract', 'cont_de_clarificat')),
  CONSTRAINT contab_expert_linii_abateri_pk PRIMARY KEY (linie_id, familie));
CREATE TABLE public.contab_expert_linii_persoane (
  linie_id bigint PRIMARY KEY CONSTRAINT contab_expert_linii_persoane_linie_fk REFERENCES public.contab_expert_linii(id) ON DELETE RESTRICT,
  persoana_nume text NOT NULL CONSTRAINT contab_expert_linii_persoane_nume_ck CHECK (persoana_nume <> ''));

-- ─── 9. Derogările (§4.7), auditul (append-only), obligațiile (§10) ───────────────────────────────────────────────────────────────────────
CREATE TABLE public.contab_expert_derogari (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  import_id bigint NOT NULL CONSTRAINT contab_expert_derogari_import_fk REFERENCES public.contab_expert_importuri(id) ON DELETE RESTRICT,
  familie text NOT NULL CONSTRAINT contab_expert_derogari_familie_ck CHECK (familie IN ('venit_regim_erp', 'cont_64', '625_fara_partener', 'investitii_cont', '213_alt_contract', 'cont_de_clarificat')),
  tratament text NOT NULL CONSTRAINT contab_expert_derogari_tratament_ck CHECK (tratament IN ('confirma_exclus', 'trateaza_cost', 'accepta_investitie', 'reclasifica')),
  clasa_noua text CONSTRAINT contab_expert_derogari_clasa_ck CHECK (clasa_noua IS NULL OR clasa_noua IN ('cost', 'stoc_consumat', 'investitie', 'finantare', 'avans', 'exclus')),
  motiv text NOT NULL CONSTRAINT contab_expert_derogari_motiv_ck CHECK (btrim(motiv) <> '' AND length(motiv) <= 1000),
  actor uuid NOT NULL,
  la timestamptz NOT NULL DEFAULT now(),
  nr_perechi integer NOT NULL CONSTRAINT contab_expert_derogari_nr_ck CHECK (nr_perechi >= 1),
  suma_venit numeric(22,4) NOT NULL,
  suma_chelt numeric(22,4) NOT NULL,
  CONSTRAINT contab_expert_derogari_uq UNIQUE (import_id, familie),
  CONSTRAINT contab_expert_derogari_reclasifica_ck CHECK ((tratament = 'reclasifica') = (clasa_noua IS NOT NULL)));
CREATE TABLE public.contab_expert_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  import_id bigint CONSTRAINT contab_expert_audit_import_fk REFERENCES public.contab_expert_importuri(id) ON DELETE RESTRICT,
  actiune text NOT NULL CONSTRAINT contab_expert_audit_actiune_ck CHECK (actiune ~ '^[a-z_]{3,40}$'),
  actor uuid,
  identitate_tehnica text CONSTRAINT contab_expert_audit_identitate_ck CHECK (identitate_tehnica IS NULL OR identitate_tehnica ~ '^[a-z]+:[a-z0-9_-]{1,60}$'),
  la timestamptz NOT NULL DEFAULT now(),
  detalii jsonb NOT NULL DEFAULT '{}'::jsonb);
CREATE INDEX contab_expert_audit_import_idx ON public.contab_expert_audit (import_id, id);
CREATE TABLE public.contab_expert_obligatii (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  societate text NOT NULL CONSTRAINT contab_expert_obligatii_societate_ck CHECK (societate = 'GAZPET'),
  luna date NOT NULL CONSTRAINT contab_expert_obligatii_luna_ck CHECK (luna = date_trunc('month', luna)::date),
  tip text NOT NULL CONSTRAINT contab_expert_obligatii_tip_ck CHECK (tip IN ('intermediar', 'final')),
  scadenta date NOT NULL,
  satisfacuta_de bigint CONSTRAINT contab_expert_obligatii_import_fk REFERENCES public.contab_expert_importuri(id) ON DELETE RESTRICT,
  satisfacuta_la timestamptz,
  CONSTRAINT contab_expert_obligatii_uq UNIQUE (societate, luna, tip),
  CONSTRAINT contab_expert_obligatii_satisfacuta_ck CHECK ((satisfacuta_de IS NULL) = (satisfacuta_la IS NULL)));

-- ─── 10. Funcțiile „cititor” (rămân ale lui postgres: contab_owner n-are USAGE pe schema auth și e sub RLS pe profiles / user_module_access) ──
-- apelantul = auth.uid() (L08); NULL = fără utilizator
CREATE FUNCTION public.contab_expert_apelant() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT auth.uid()
$f$;
-- dreptul unui cont pe o capabilitate (§8): owner = tot; altfel intrare EXPLICITĂ în user_module_access pe sub-cheia EXACTĂ (admin / editor);
-- 'citire' = owner sau modulul financiar sau orice sub-cheie contab_; 'salarii' = owner sau steagul can_access_salarii; 'owner' = doar owner
CREATE FUNCTION public.contab_expert_drept(p_actor uuid, p_cap text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT p_actor IS NOT NULL AND p_cap IN ('citire', 'propune', 'activeaza', 'mapare', 'owner', 'salarii') AND (
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_actor AND p.is_owner IS TRUE)
    OR (p_cap = 'citire' AND EXISTS (SELECT 1 FROM public.user_module_access u WHERE u.profile_id = p_actor
                                       AND (u.module = 'financiar' OR starts_with(u.module, 'financiar.contab_'))))
    OR (p_cap IN ('propune', 'activeaza', 'mapare') AND EXISTS (SELECT 1 FROM public.user_module_access u WHERE u.profile_id = p_actor
                                       AND u.module = 'financiar.contab_' || p_cap AND u.access_level IN ('admin', 'editor')))
    OR (p_cap = 'salarii' AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_actor AND p.can_access_salarii IS TRUE)))
$f$;
-- predicatele RLS (O singură definiție, L19): citirea Contabilitate / a datelor personale, pentru apelantul curent
CREATE FUNCTION public.contab_expert_citire() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT public.contab_expert_drept(auth.uid(), 'citire')
$f$;
CREATE FUNCTION public.contab_expert_citire_persoane() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT public.contab_expert_drept(auth.uid(), 'salarii')
$f$;

-- ─── 11. Ajutătoare pure (deținute de contab_owner) ──────────────────────────────────────────────────────────────────────────────────────
CREATE FUNCTION public.contab_expert_refuz_json(p_cod text, p_mesaj text) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT jsonb_build_object('ok', false, 'cod', p_cod, 'mesaj', p_mesaj)
$f$;
-- normalizarea textului (§5.1): NBSP → spațiu, spații multiple → unul, capete tăiate, gol → NULL. Nimic altceva (fără fuzzy).
CREATE FUNCTION public.contab_expert_norm(p text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT nullif(btrim(regexp_replace(replace(p, chr(160), ' '), '[[:space:]]+', ' ', 'g')), '')
$f$;
CREATE FUNCTION public.contab_expert_contract_norm(p text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT upper(public.contab_expert_norm(p))
$f$;
CREATE FUNCTION public.contab_expert_sha256(p text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT encode(sha256(convert_to(p, 'UTF8')), 'hex')
$f$;
-- suma ca text canonic cu exact 4 zecimale (în hash-uri și în context); NULL rămâne NULL
CREATE FUNCTION public.contab_expert_suma_text(p numeric) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT CASE WHEN p IS NULL THEN NULL ELSE to_char(round(p, 4), 'FM9999999999999990.0000') END
$f$;
-- scadența obligațiilor (§10): intermediar pe 20 ale lunii; final pe 15 ale lunii următoare
CREATE FUNCTION public.contab_expert_scadenta(p_luna date, p_tip text) RETURNS date
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT CASE p_tip WHEN 'intermediar' THEN p_luna + 19 WHEN 'final' THEN (p_luna + interval '1 month')::date + 14 END
$f$;
CREATE FUNCTION public.contab_expert_flux_activ() RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$
  SELECT coalesce((SELECT f.flux_nou_activ FROM public.contab_config_flux f WHERE f.id = 1), false)
$f$;
CREATE FUNCTION public.contab_expert_e_automat(p_actor uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$
  SELECT p_actor IS NOT NULL AND EXISTS (SELECT 1 FROM public.contab_config_flux f WHERE f.id = 1 AND f.automat_profile_id = p_actor)
$f$;
-- marcajul de operație (contab.op, citit de trigger-ele de gardă din §17): funcțiile EXPUSE (EXECUTE authenticated) îl pun DOAR prin această funcție INTERNĂ
-- (gate-ul permanent 0e, SEC F2: nicio funcție expusă nu poate avea set_config în text). DEFINER al lui contab_owner, EXECUTE doar contab_owner (apelabilă
-- numai din interiorul funcțiilor lui); set_config(…, true) e local tranzacției, deci valoarea persistă după ieșirea din funcție (o singură variabilă, nu e în
-- SET-ul funcției) și trigger-ele o citesc identic. Internele (EXECUTE doar service_role) și blocurile migrărilor nu sunt în perimetrul gate-ului și rămân pe set_config.
CREATE FUNCTION public.contab_op_marcaj(p_op text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT set_config('contab.op', p_op, true)
$f$;

-- ─── 12. Regulile r1 (§6) — funcții versionate; o schimbare = funcții _r2 noi, cele vechi rămân ─────────────────────────────────────────
-- clasa din matrice: cel mai lung prefix care se potrivește; la același prefix condiția specifică bate 'oricare'; fără potrivire → de_clarificat
CREATE FUNCTION public.contab_expert_clasa_r1(p_cont text, p_partener text, p_clasif jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT coalesce((
    SELECT e ->> 'clasa' FROM jsonb_array_elements(coalesce(p_clasif, '[]'::jsonb)) e
     WHERE p_cont IS NOT NULL AND starts_with(p_cont, e ->> 'prefix')
       AND ((e ->> 'conditie') = 'oricare'
            OR ((e ->> 'conditie') = 'cu_partener' AND p_partener IS NOT NULL)
            OR ((e ->> 'conditie') = 'fara_partener' AND p_partener IS NULL))
     ORDER BY length(e ->> 'prefix') DESC, CASE WHEN (e ->> 'conditie') = 'oricare' THEN 1 ELSE 0 END
     LIMIT 1), 'de_clarificat')
$f$;
-- destinația din dicționarul de contracte: {tip, proiect_id} sau NULL (nemapat → nealocat)
CREATE FUNCTION public.contab_expert_destinatie_r1(p_contract_norm text, p_map jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT (SELECT jsonb_build_object('tip', e ->> 'tip', 'proiect_id', (e ->> 'proiect_id')::bigint)
            FROM jsonb_array_elements(coalesce(p_map, '[]'::jsonb)) e WHERE p_contract_norm IS NOT NULL AND e ->> 'contract_norm' = p_contract_norm LIMIT 1)
$f$;
-- abaterile = SET de predicate fixe, evaluate independent de matrice (§6.2), sortat
CREATE FUNCTION public.contab_expert_abateri_r1(p_venit numeric, p_cont text, p_partener text, p_destinatie_tip text, p_clasa text) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT coalesce(array_agg(f ORDER BY f), '{}'::text[]) FROM unnest(ARRAY[
    CASE WHEN coalesce(p_venit, 0) <> 0 THEN 'venit_regim_erp' END,
    CASE WHEN coalesce(p_cont, '') LIKE '64%' THEN 'cont_64' END,
    CASE WHEN coalesce(p_cont, '') LIKE '625%' AND p_partener IS NULL THEN '625_fara_partener' END,
    CASE WHEN p_destinatie_tip = 'investitii' AND coalesce(p_cont, '') NOT LIKE '213%' THEN 'investitii_cont' END,
    CASE WHEN coalesce(p_cont, '') LIKE '213%' AND p_destinatie_tip IS NOT NULL AND p_destinatie_tip <> 'investitii' THEN '213_alt_contract' END,
    CASE WHEN p_clasa = 'de_clarificat' THEN 'cont_de_clarificat' END]) f WHERE f IS NOT NULL
$f$;
-- clasa efectivă (§6.3): clasa din matrice → suprascrisă de tratamentul implicit al familiilor prezente (exclus > de_clarificat > investitie,
-- cel mai conservator) → suprascrisă de derogarea owner (p_derogari = [{familie, tratament, clasa_noua}]; venit_regim_erp n-are efect pe clasă)
CREATE FUNCTION public.contab_expert_clasa_efectiva_r1(p_clasa text, p_familii text[], p_derogari jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT coalesce(
    (SELECT CASE d ->> 'tratament' WHEN 'confirma_exclus' THEN 'exclus' WHEN 'trateaza_cost' THEN 'cost' WHEN 'accepta_investitie' THEN 'investitie'
                                   WHEN 'reclasifica' THEN d ->> 'clasa_noua' END
       FROM jsonb_array_elements(coalesce(p_derogari, '[]'::jsonb)) d
      WHERE (d ->> 'familie') = ANY (coalesce(p_familii, '{}'::text[])) AND (d ->> 'familie') <> 'venit_regim_erp'
      ORDER BY d ->> 'familie' LIMIT 1),
    CASE WHEN coalesce(p_familii, '{}'::text[]) && ARRAY['venit_regim_erp', 'cont_64', '625_fara_partener'] THEN 'exclus'
         WHEN 'cont_de_clarificat' = ANY (coalesce(p_familii, '{}'::text[])) THEN 'de_clarificat'
         WHEN coalesce(p_familii, '{}'::text[]) && ARRAY['213_alt_contract', 'investitii_cont'] THEN 'investitie'
         ELSE p_clasa END)
$f$;
-- categoria unică (§6.1): clasa bate destinația; venitul e MEREU exclus (regim ERP); contract nemapat = nealocat
CREATE FUNCTION public.contab_expert_categorie_r1(p_venit numeric, p_destinatie_tip text, p_destinatie_proiect_id bigint, p_clasa_ef text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT CASE
    WHEN p_destinatie_tip IS NULL THEN 'nealocat'
    WHEN coalesce(p_venit, 0) <> 0 THEN 'exclus'
    WHEN p_clasa_ef = 'exclus' THEN 'exclus'
    WHEN p_clasa_ef = 'finantare' THEN 'finantare'
    WHEN p_clasa_ef = 'avans' THEN 'avans'
    WHEN p_clasa_ef = 'investitie' THEN 'investitii'
    WHEN p_clasa_ef = 'de_clarificat' THEN 'de_clarificat'
    WHEN p_clasa_ef IN ('cost', 'stoc_consumat') AND p_destinatie_tip = 'proiect' AND p_destinatie_proiect_id IS NOT NULL THEN 'proiect:' || p_destinatie_proiect_id
    WHEN p_clasa_ef IN ('cost', 'stoc_consumat') AND p_destinatie_tip IN ('parc_auto', 'centru_intern', 'exclus') THEN p_destinatie_tip
    WHEN p_clasa_ef IN ('cost', 'stoc_consumat') AND p_destinatie_tip = 'investitii' THEN 'investitii'
    ELSE 'de_clarificat' END
$f$;

-- ─── 13. Configurarea: JSON canonic al dicționarelor (elemente sortate; jsonb sortează cheile), versiune nouă imuabilă ──────────────────
CREATE FUNCTION public.contab_config_map_json() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$
  SELECT coalesce(jsonb_agg(jsonb_build_object('contract_norm', m.contract_norm, 'tip', m.tip, 'proiect_id', m.proiect_id) ORDER BY m.contract_norm COLLATE "C"), '[]'::jsonb)
    FROM public.contab_contract_map m
$f$;
CREATE FUNCTION public.contab_config_clasif_json() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$
  SELECT coalesce(jsonb_agg(jsonb_build_object('prefix', c.prefix, 'conditie', c.conditie, 'clasa', c.clasa) ORDER BY c.prefix COLLATE "C", c.conditie COLLATE "C"), '[]'::jsonb)
    FROM public.contab_cont_clasificare c
$f$;
-- se cheamă DOAR sub pg_advisory_xact_lock(hashtext('contab_config')) și cu marcajul contab.op = 'config'
CREATE FUNCTION public.contab_config_versiune_noua(p_actor uuid, p_motiv text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_map jsonb; v_clasif jsonb; v_id bigint;
BEGIN
  v_map := public.contab_config_map_json();
  v_clasif := public.contab_config_clasif_json();
  INSERT INTO public.contab_config_versiuni (map, clasif, aliasuri_flota, map_hash, clasif_hash, creat_de, motiv)
  VALUES (v_map, v_clasif, '[]'::jsonb, public.contab_expert_sha256(v_map::text), public.contab_expert_sha256(v_clasif::text), p_actor, left(p_motiv, 500))
  RETURNING id INTO v_id;
  RETURN v_id;
END $f$;

-- ─── 14. Liniile efective, contextul aprobării, review_hash (§7.2, fără recursie) ─────────────────────────────────────────────────────────
-- fiecare linie a snapshotului cu familiile ei, clasa efectivă (derogările importului) și categoria efectivă — aceeași funcție la afișare, în hash, la activare
CREATE FUNCTION public.contab_expert_linii_efective(p_import_id bigint)
RETURNS TABLE (linie_id bigint, rand_fizic integer, venit numeric, cheltuiala numeric, clasa text, clasa_efectiva text, categorie_bruta text, categorie text, familii text[], hash_linie text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  WITH d AS (SELECT coalesce(jsonb_agg(jsonb_build_object('familie', x.familie, 'tratament', x.tratament, 'clasa_noua', x.clasa_noua) ORDER BY x.familie), '[]'::jsonb) AS j
               FROM public.contab_expert_derogari x WHERE x.import_id = p_import_id),
       l AS (SELECT l.id, l.rand_fizic, l.venit, l.cheltuiala, l.clasa, l.categorie_bruta, l.destinatie_tip, l.destinatie_proiect_id, l.hash_linie,
                    coalesce((SELECT array_agg(a.familie ORDER BY a.familie) FROM public.contab_expert_linii_abateri a WHERE a.linie_id = l.id), '{}'::text[]) AS fam
               FROM public.contab_expert_linii l WHERE l.import_id = p_import_id)
  SELECT l.id, l.rand_fizic, l.venit, l.cheltuiala, l.clasa, e.ce, l.categorie_bruta,
         public.contab_expert_categorie_r1(l.venit, l.destinatie_tip, l.destinatie_proiect_id, e.ce), l.fam, l.hash_linie
    FROM l CROSS JOIN d CROSS JOIN LATERAL (SELECT public.contab_expert_clasa_efectiva_r1(l.clasa, l.fam, d.j) AS ce) e
$f$;
-- contextul aprobării: derogări + totaluri pe categorii efective + activul curent (valori STOCATE) + D1 / D6 pe id-uri de confirmări
CREATE FUNCTION public.contab_expert_context(p_import_id bigint) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT jsonb_build_object(
    'derogari', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'familie', d.familie, 'tratament', d.tratament, 'clasa_noua', d.clasa_noua, 'motiv', d.motiv, 'actor', d.actor) ORDER BY d.familie), '[]'::jsonb)
                   FROM public.contab_expert_derogari d WHERE d.import_id = i.id),
    'totaluri', (SELECT coalesce(jsonb_agg(jsonb_build_object('categorie', t.categorie, 'venit', public.contab_expert_suma_text(t.v), 'cheltuiala', public.contab_expert_suma_text(t.c), 'nr', t.n) ORDER BY t.categorie COLLATE "C"), '[]'::jsonb)
                   FROM (SELECT e.categorie, sum(coalesce(e.venit, 0)) AS v, sum(coalesce(e.cheltuiala, 0)) AS c, count(*) AS n FROM public.contab_expert_linii_efective(i.id) e GROUP BY e.categorie) t),
    'activ_curent_id', a.id, 'activ_curent_snapshot_hash', a.snapshot_hash, 'activ_curent_review_hash', a.review_hash_activat,
    'clasif_hash', v.clasif_hash,
    'clasif_confirmare_id', (SELECT c.id FROM public.contab_clasif_confirmari c WHERE c.clasif_hash = v.clasif_hash),
    'perimetru_confirmare_id', (SELECT p.id FROM public.contab_perimetru_confirmari p WHERE p.societate = i.societate AND p.moneda = i.moneda))
    FROM public.contab_expert_importuri i
    LEFT JOIN public.contab_config_versiuni v ON v.id = i.config_versiune_id
    LEFT JOIN public.contab_expert_importuri a ON a.societate = i.societate AND a.luna = i.luna AND a.stare = 'activ' AND a.id <> i.id
   WHERE i.id = p_import_id
$f$;
CREATE FUNCTION public.contab_expert_review_hash(p_import_id bigint) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT public.contab_expert_sha256(i.snapshot_hash || public.contab_expert_context(i.id)::text)
    FROM public.contab_expert_importuri i WHERE i.id = p_import_id AND i.snapshot_hash IS NOT NULL
$f$;

-- ─── 15. Internele de staging (§7.1) — EXECUTE doar service_role (edge-ul, după JWT); actorul se REVERIFICĂ în BD ────────────────────────
-- Lock-uri (L06): advisory lunar (contab_expert, 'GAZPET' || luna) → importul → audit.
CREATE FUNCTION public.contab_expert_intern_creeaza(p_actor uuid, p_cerere_id uuid, p_luna date, p_varianta text, p_perioada_pana date, p_storage_path text,
                                                    p_sha256_fisier text, p_fisier_nume text, p_gmail_message_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_hash text; r record; v_id bigint; v_pana date; v_sfarsit date;
BEGIN
  IF NOT public.contab_expert_flux_activ() THEN RETURN public.contab_expert_refuz_json('FLUX_INACTIV', 'fluxul nou de import nu e activ'); END IF;
  IF p_actor IS NULL OR NOT public.contab_expert_drept(p_actor, 'propune') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate propune importuri'); END IF;
  IF p_cerere_id IS NULL OR p_luna IS NULL OR p_varianta IS NULL OR p_storage_path IS NULL OR p_sha256_fisier IS NULL OR p_fisier_nume IS NULL THEN
    RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'campuri obligatorii lipsa');
  END IF;
  IF p_varianta NOT IN ('intermediar', 'final') THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'varianta necunoscuta'); END IF;
  IF p_luna <> date_trunc('month', p_luna)::date THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'luna trebuie sa fie prima zi a lunii'); END IF;
  v_sfarsit := (p_luna + interval '1 month - 1 day')::date;
  IF p_varianta = 'final' THEN
    IF p_perioada_pana IS NOT NULL AND p_perioada_pana <> v_sfarsit THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'varianta finala acopera luna intreaga'); END IF;
    v_pana := v_sfarsit;
  ELSE
    IF p_perioada_pana IS NULL OR p_perioada_pana < p_luna OR p_perioada_pana > v_sfarsit THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'perioada_pana trebuie sa fie in luna declarata'); END IF;
    v_pana := p_perioada_pana;
  END IF;
  IF p_sha256_fisier !~ '^[0-9a-f]{64}$' THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'sha256 invalid'); END IF;
  IF p_storage_path !~ '^GAZPET/[0-9]{4}-[0-9]{2}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]xlsx$' THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'calea din storage nu are forma asteptata'); END IF;
  IF length(p_fisier_nume) > 300 OR btrim(p_fisier_nume) = '' OR (p_gmail_message_id IS NOT NULL AND p_gmail_message_id !~ '^[A-Za-z0-9_-]{1,64}$') THEN
    RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'numele fisierului sau id-ul de mail au forma gresita');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('contab_expert'), hashtext('GAZPET' || p_luna::text));
  IF NOT public.contab_expert_drept(p_actor, 'propune') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate propune importuri'); END IF;
  v_hash := public.contab_expert_sha256(jsonb_build_array(p_luna::text, p_varianta, v_pana::text, p_storage_path, p_sha256_fisier, p_fisier_nume, p_gmail_message_id)::text);
  SELECT * INTO r FROM public.contab_expert_importuri i WHERE i.cerere_id = p_cerere_id;
  IF FOUND THEN
    IF r.cerere_payload_hash = v_hash AND r.propus_de = p_actor THEN
      RETURN jsonb_build_object('ok', true, 'import_id', r.id, 'stare', r.stare, 'existent', true);
    END IF;
    RETURN public.contab_expert_refuz_json('CONFLICT_CERERE', 'cerere_id folosit pentru alta cerere sau alt cont');
  END IF;
  IF EXISTS (SELECT 1 FROM public.contab_expert_importuri i WHERE i.societate = 'GAZPET' AND i.luna = p_luna AND i.varianta = p_varianta
               AND i.sha256_fisier = p_sha256_fisier AND i.stare IN ('procesare', 'propus', 'activ')) THEN
    RETURN public.contab_expert_refuz_json('FISIER_DUPLICAT', 'acelasi fisier e deja in lucru sau activ pe aceasta luna si varianta; pentru o reluare foloseste revizia din fisierul activ');
  END IF;
  PERFORM set_config('contab.op', 'creeaza', true);
  -- cheia cererii: INSERT … ON CONFLICT DO NOTHING + recitire (L04; Jakarinos #1293 r1 P2: aceeași cerere_id pe luni diferite ia lock-uri lunare diferite)
  INSERT INTO public.contab_expert_importuri (luna, fisier_nume, storage_path, gmail_message_id, importat_la, importat_de, societate, moneda, varianta, perioada_de, perioada_pana,
                                              stare, sursa, cerere_id, cerere_payload_hash, sha256_fisier, parser_versiune, reguli_versiune, propus_de, regim_venit)
  VALUES (p_luna, p_fisier_nume, p_storage_path, p_gmail_message_id, now(), p_actor, 'GAZPET', 'RON', p_varianta, p_luna, v_pana,
          'procesare', 'upload', p_cerere_id, v_hash, p_sha256_fisier, 'wme_analiza_descriptiva_v1', 'r1', p_actor, 'erp')
  ON CONFLICT (cerere_id) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    PERFORM set_config('contab.op', '', true);
    SELECT * INTO r FROM public.contab_expert_importuri i WHERE i.cerere_id = p_cerere_id;
    IF FOUND AND r.cerere_payload_hash = v_hash AND r.propus_de = p_actor THEN RETURN jsonb_build_object('ok', true, 'import_id', r.id, 'stare', r.stare, 'existent', true); END IF;
    RETURN public.contab_expert_refuz_json('CONFLICT_CERERE', 'cerere_id folosit pentru alta cerere sau alt cont');
  END IF;
  INSERT INTO public.contab_expert_audit (import_id, actiune, actor, detalii)
  VALUES (v_id, 'creeaza', p_actor, jsonb_build_object('luna', p_luna, 'varianta', p_varianta, 'perioada_pana', v_pana, 'sha256_fisier', p_sha256_fisier, 'din_mail', p_gmail_message_id IS NOT NULL));
  PERFORM set_config('contab.op', '', true);
  RETURN jsonb_build_object('ok', true, 'import_id', v_id, 'stare', 'procesare', 'existent', false);
END $f$;

-- liniile sursă în loturi (≤ 500): validarea COMPLETĂ a lotului înaintea oricărei scrieri (L02); hash_linie calculat în SQL (V02); retry identic = no-op,
-- diferit = CONFLICT_RAND fără nimic scris (sub-tranzacția anulează lotul). FOR UPDATE pe părinte (loturile se serializează între ele și cu sigilarea; Jakarinos r1 P1.5).
CREATE FUNCTION public.contab_expert_intern_adauga_sursa(p_import_id bigint, p_actor uuid, p_batch jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE r record; x jsonb; v_n integer := 0; v_e integer := 0; v_cnt integer; v_hash text; v_hash_vechi text; v_data date; v_venit numeric; v_chelt numeric;
        v_venit_t text; v_chelt_t text; v_cont text; v_part text; v_pers text; v_doc text; v_art text; v_gest text; v_contract text; v_tronson text; v_rand integer; v_nr integer; c text;
BEGIN
  IF NOT public.contab_expert_flux_activ() THEN RETURN public.contab_expert_refuz_json('FLUX_INACTIV', 'fluxul nou de import nu e activ'); END IF;
  IF p_actor IS NULL OR NOT public.contab_expert_drept(p_actor, 'propune') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate propune importuri'); END IF;
  IF p_batch IS NULL OR jsonb_typeof(p_batch) <> 'array' OR jsonb_array_length(p_batch) = 0 OR jsonb_array_length(p_batch) > 500 THEN
    RETURN public.contab_expert_refuz_json('BATCH_INVALID', 'lotul trebuie sa fie o lista de 1..500 randuri');
  END IF;
  -- loturile aceluiași import se SERIALIZEAZĂ (FOR UPDATE pe părinte; Jakarinos #1293 r1 P1.5: două loturi paralele cu aceleași rânduri în altă ordine ar
  -- putea intra în deadlock pe cheia (import_id, rand_fizic)); edge-ul le trimite oricum pe rând. Sigilarea ia tot FOR UPDATE → se exclud.
  SELECT * INTO r FROM public.contab_expert_importuri i WHERE i.id = p_import_id FOR UPDATE;
  IF NOT FOUND THEN RETURN public.contab_expert_refuz_json('STARE_INVALIDA', 'import inexistent'); END IF;
  -- dreptul REVERIFICAT după lock (revocat cât am așteptat = refuz; Jakarinos #1293 r1 P1.4)
  IF NOT public.contab_expert_drept(p_actor, 'propune') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate propune importuri'); END IF;
  IF r.stare IS DISTINCT FROM 'procesare' THEN RETURN public.contab_expert_refuz_json('STARE_INVALIDA', 'importul nu mai e in procesare'); END IF;
  IF r.propus_de IS DISTINCT FROM p_actor THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'alt cont a pornit importul'); END IF;
  -- 1. validarea fiecărui rând (§5.3), fără scrieri; cheile obligatorii se cer explicit (lipsa ≠ trecere; Jakarinos #1293 r1 P1.3)
  FOR x IN SELECT * FROM jsonb_array_elements(p_batch) LOOP
    IF jsonb_typeof(x) IS DISTINCT FROM 'object' THEN RETURN public.contab_expert_refuz_json('RAND_INVALID', 'rand care nu e obiect'); END IF;
    FOREACH c IN ARRAY ARRAY['rand_fizic', 'nr_crt', 'document_data', 'cont'] LOOP
      IF NOT (x ? c) OR jsonb_typeof(x -> c) = 'null' THEN RETURN public.contab_expert_refuz_json('RAND_INVALID', c || ' lipsa la randul ' || coalesce(x ->> 'rand_fizic', '?')); END IF;
    END LOOP;
    IF jsonb_typeof(x -> 'rand_fizic') IS DISTINCT FROM 'number' OR coalesce((x ->> 'rand_fizic') !~ '^[0-9]{1,7}$', true) OR (x ->> 'rand_fizic')::integer < 3 THEN
      RETURN public.contab_expert_refuz_json('RAND_INVALID', 'rand_fizic invalid: ' || coalesce(x ->> 'rand_fizic', 'null'));
    END IF;
    IF jsonb_typeof(x -> 'nr_crt') IS DISTINCT FROM 'number' OR coalesce((x ->> 'nr_crt') !~ '^[0-9]{1,7}$', true) OR (x ->> 'nr_crt')::integer < 1 THEN
      RETURN public.contab_expert_refuz_json('RAND_INVALID', 'nr_crt invalid la randul ' || (x ->> 'rand_fizic'));
    END IF;
    IF jsonb_typeof(x -> 'document_data') IS DISTINCT FROM 'string' OR coalesce((x ->> 'document_data') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$', true) THEN
      RETURN public.contab_expert_refuz_json('RAND_INVALID', 'document_data invalida la randul ' || (x ->> 'rand_fizic'));
    END IF;
    BEGIN
      v_data := (x ->> 'document_data')::date;
    EXCEPTION WHEN OTHERS THEN
      RETURN public.contab_expert_refuz_json('RAND_INVALID', 'document_data necalendaristica la randul ' || (x ->> 'rand_fizic'));
    END;
    IF v_data::text <> (x ->> 'document_data') THEN RETURN public.contab_expert_refuz_json('RAND_INVALID', 'document_data necanonica la randul ' || (x ->> 'rand_fizic')); END IF;
    FOREACH c IN ARRAY ARRAY['venit', 'cheltuiala'] LOOP
      IF x ? c AND jsonb_typeof(x -> c) IS DISTINCT FROM 'null' AND (jsonb_typeof(x -> c) IS DISTINCT FROM 'string' OR coalesce((x ->> c) !~ '^-?[0-9]{1,12}([.][0-9]{1,4})?$', true)) THEN
        RETURN public.contab_expert_refuz_json('RAND_INVALID', c || ' nu e text zecimal canonic la randul ' || (x ->> 'rand_fizic'));
      END IF;
    END LOOP;
    FOREACH c IN ARRAY ARRAY['document_nr', 'partener', 'articol', 'gestiune', 'contract_brut', 'tronson', 'cont', 'persoana_nume'] LOOP
      IF x ? c AND jsonb_typeof(x -> c) IS DISTINCT FROM 'null' AND (jsonb_typeof(x -> c) IS DISTINCT FROM 'string' OR length(x ->> c) > 500) THEN
        RETURN public.contab_expert_refuz_json('RAND_INVALID', c || ' nu e text de cel mult 500 de caractere la randul ' || (x ->> 'rand_fizic'));
      END IF;
    END LOOP;
    IF public.contab_expert_norm(x ->> 'cont') IS NULL THEN RETURN public.contab_expert_refuz_json('RAND_INVALID', 'cont lipsa la randul ' || (x ->> 'rand_fizic')); END IF;
  END LOOP;
  -- 2. scrierea, într-o sub-tranzacție, în ordinea rand_fizic (ordine deterministă a cheilor): un rând existent cu alt conținut anulează TOT lotul
  PERFORM set_config('contab.op', 'adauga_sursa', true);
  BEGIN
    FOR x IN SELECT e.x FROM jsonb_array_elements(p_batch) e(x) ORDER BY (e.x ->> 'rand_fizic')::integer LOOP
      v_rand := (x ->> 'rand_fizic')::integer; v_nr := (x ->> 'nr_crt')::integer; v_data := (x ->> 'document_data')::date;
      v_venit := (x ->> 'venit')::numeric; v_chelt := (x ->> 'cheltuiala')::numeric;
      v_venit_t := public.contab_expert_suma_text(v_venit); v_chelt_t := public.contab_expert_suma_text(v_chelt);
      v_doc := public.contab_expert_norm(x ->> 'document_nr'); v_part := public.contab_expert_norm(x ->> 'partener'); v_art := public.contab_expert_norm(x ->> 'articol');
      v_gest := public.contab_expert_norm(x ->> 'gestiune'); v_contract := public.contab_expert_norm(x ->> 'contract_brut'); v_tronson := public.contab_expert_norm(x ->> 'tronson');
      v_cont := public.contab_expert_norm(x ->> 'cont'); v_pers := public.contab_expert_norm(x ->> 'persoana_nume');
      v_hash := public.contab_expert_sha256(jsonb_build_array(v_rand, v_nr, v_doc, v_data::text, v_part, v_art, v_gest, v_contract, v_venit_t, v_chelt_t, v_tronson, v_cont, v_pers)::text);
      INSERT INTO public.contab_expert_linii_sursa (import_id, rand_fizic, nr_crt, document_nr, document_data, partener, articol, gestiune, contract_brut, venit_text, chelt_text,
                                                    venit, cheltuiala, tronson, cont, persoana_nume, hash_linie)
      VALUES (p_import_id, v_rand, v_nr, v_doc, v_data, v_part, v_art, v_gest, v_contract, v_venit_t, v_chelt_t, v_venit, v_chelt, v_tronson, v_cont, v_pers, v_hash)
      ON CONFLICT (import_id, rand_fizic) DO NOTHING;
      GET DIAGNOSTICS v_cnt = ROW_COUNT;
      IF v_cnt = 1 THEN
        v_n := v_n + 1;
      ELSE
        SELECT s.hash_linie INTO v_hash_vechi FROM public.contab_expert_linii_sursa s WHERE s.import_id = p_import_id AND s.rand_fizic = v_rand;
        IF v_hash_vechi IS DISTINCT FROM v_hash THEN
          RAISE EXCEPTION 'randul % exista deja cu alt continut', v_rand USING ERRCODE = 'CT409';
        END IF;
        v_e := v_e + 1;
      END IF;
    END LOOP;
  EXCEPTION WHEN SQLSTATE 'CT409' THEN
    PERFORM set_config('contab.op', '', true);
    RETURN public.contab_expert_refuz_json('CONFLICT_RAND', SQLERRM);
  END;
  PERFORM set_config('contab.op', '', true);
  RETURN jsonb_build_object('ok', true, 'inserate', v_n, 'existente', v_e);
END $f$;

-- sigilarea (§7.1 / §5.4): FOR UPDATE pe părinte; manifestul și controalele în SQL; la eșec → 'invalid' SCRIS și comis (fără RAISE);
-- la reușită: o singură versiune de configurare citită o dată, snapshotul prin INSERT … SELECT, abaterile, persoanele, snapshot_hash → 'propus'.
CREATE FUNCTION public.contab_expert_intern_sigileaza(p_import_id bigint, p_actor uuid, p_manifest jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE r record; s record; cfg record; v_prob text[] := '{}'::text[]; v_avert jsonb := '[]'::jsonb; v_bloc jsonb := '[]'::jsonb; v_raport jsonb; v_hash text; c text;
        v_tg jsonb; v_n_doc_afara bigint; v_n_in_luna bigint; v_nr_lipsa bigint; v_dubluri bigint; v_nealocat bigint; v_pers bigint;
BEGIN
  IF NOT public.contab_expert_flux_activ() THEN RETURN public.contab_expert_refuz_json('FLUX_INACTIV', 'fluxul nou de import nu e activ'); END IF;
  IF p_actor IS NULL OR NOT public.contab_expert_drept(p_actor, 'propune') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate propune importuri'); END IF;
  IF p_manifest IS NULL OR jsonb_typeof(p_manifest) <> 'object' THEN RETURN public.contab_expert_refuz_json('MANIFEST_INVALID', 'manifestul lipseste'); END IF;
  SELECT * INTO r FROM public.contab_expert_importuri i WHERE i.id = p_import_id FOR UPDATE;
  IF NOT FOUND THEN RETURN public.contab_expert_refuz_json('STARE_INVALIDA', 'import inexistent'); END IF;
  -- dreptul REVERIFICAT după lock (Jakarinos #1293 r1 P1.4)
  IF NOT public.contab_expert_drept(p_actor, 'propune') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate propune importuri'); END IF;
  IF r.propus_de IS DISTINCT FROM p_actor THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'alt cont a pornit importul'); END IF;
  IF r.stare = 'propus' AND r.snapshot_hash IS NOT NULL THEN RETURN jsonb_build_object('ok', true, 'stare', 'propus', 'deja_sigilat', true, 'snapshot_hash', r.snapshot_hash); END IF;
  IF r.stare IS DISTINCT FROM 'procesare' THEN RETURN public.contab_expert_refuz_json('STARE_INVALIDA', 'importul nu e in procesare (' || coalesce(r.stare, '-') || ')'); END IF;
  PERFORM set_config('contab.op', 'sigileaza', true);
  -- 1. manifestul: câmpuri obligatorii (și cele imbricate) cerute EXPLICIT, tipuri prin IS DISTINCT FROM, predicate sigure la NULL (Jakarinos #1293 r1 P1.3)
  FOREACH c IN ARRAY ARRAY['parser_versiune', 'sha256_fisier', 'foi', 'foi_vizibile', 'randuri', 'formule', 'ascunse', 'nr_linii', 'suma_venit', 'suma_chelt', 'total_general'] LOOP
    IF NOT (p_manifest ? c) THEN v_prob := array_append(v_prob, 'manifest fara campul ' || c); END IF;
  END LOOP;
  IF cardinality(v_prob) = 0 THEN
    IF (p_manifest ->> 'parser_versiune') IS DISTINCT FROM r.parser_versiune THEN v_prob := array_append(v_prob, 'parser_versiune diferit de cel al importului'); END IF;
    IF (p_manifest ->> 'sha256_fisier') IS DISTINCT FROM r.sha256_fisier THEN v_prob := array_append(v_prob, 'sha256_fisier diferit de cel al importului'); END IF;
    FOREACH c IN ARRAY ARRAY['foi', 'foi_vizibile', 'formule', 'ascunse', 'nr_linii'] LOOP
      IF jsonb_typeof(p_manifest -> c) IS DISTINCT FROM 'number' OR coalesce((p_manifest ->> c) !~ '^[0-9]{1,9}$', true) THEN v_prob := array_append(v_prob, c || ' nu e numar intreg'); END IF;
    END LOOP;
    IF jsonb_typeof(p_manifest -> 'randuri') IS DISTINCT FROM 'object' THEN v_prob := array_append(v_prob, 'randuri nu e obiect');
    ELSE
      FOREACH c IN ARRAY ARRAY['antet', 'detaliu', 'subtotal', 'total_general', 'gol', 'necunoscut'] LOOP
        IF NOT (p_manifest -> 'randuri' ? c) OR jsonb_typeof(p_manifest -> 'randuri' -> c) IS DISTINCT FROM 'number' OR coalesce((p_manifest -> 'randuri' ->> c) !~ '^[0-9]{1,9}$', true) THEN
          v_prob := array_append(v_prob, 'randuri.' || c || ' lipsa sau nu e numar intreg');
        END IF;
      END LOOP;
    END IF;
    FOREACH c IN ARRAY ARRAY['suma_venit', 'suma_chelt'] LOOP
      IF jsonb_typeof(p_manifest -> c) IS DISTINCT FROM 'string' OR coalesce((p_manifest ->> c) !~ '^-?[0-9]{1,13}([.][0-9]{1,4})?$', true) THEN v_prob := array_append(v_prob, c || ' nu e text zecimal'); END IF;
    END LOOP;
    v_tg := p_manifest -> 'total_general';
    IF jsonb_typeof(v_tg) IS DISTINCT FROM 'null' AND jsonb_typeof(v_tg) IS DISTINCT FROM 'object' THEN v_prob := array_append(v_prob, 'total_general nu e null sau obiect');
    ELSIF jsonb_typeof(v_tg) = 'object' THEN
      FOREACH c IN ARRAY ARRAY['venit', 'chelt'] LOOP
        IF NOT (v_tg ? c) OR jsonb_typeof(v_tg -> c) IS DISTINCT FROM 'string' OR coalesce((v_tg ->> c) !~ '^-?[0-9]{1,13}([.][0-9]{1,4})?$', true) THEN
          v_prob := array_append(v_prob, 'total_general.' || c || ' lipsa sau nu e text zecimal');
        END IF;
      END LOOP;
    END IF;
  END IF;
  -- 2. controalele pe date (doar dacă manifestul are forma bună)
  IF cardinality(v_prob) = 0 THEN
    SELECT count(*) AS n, coalesce(sum(x.venit), 0) AS sv, coalesce(sum(x.cheltuiala), 0) AS sc,
           count(*) FILTER (WHERE coalesce(x.venit, 0) <> 0 AND coalesce(x.cheltuiala, 0) <> 0) AS ambele,
           count(*) FILTER (WHERE x.venit IS NULL AND x.cheltuiala IS NULL) AS goale,
           count(*) - count(DISTINCT x.nr_crt) AS nr_repetate, coalesce(max(x.nr_crt), 0) - count(DISTINCT x.nr_crt) AS nr_goluri,
           count(*) FILTER (WHERE x.cheltuiala < 0) AS storno_n, coalesce(sum(x.cheltuiala) FILTER (WHERE x.cheltuiala < 0), 0) AS storno_s,
           count(*) FILTER (WHERE x.document_data < r.perioada_de OR x.document_data > r.perioada_pana) AS afara,
           count(*) FILTER (WHERE x.document_data >= r.luna AND x.document_data <= (r.luna + interval '1 month - 1 day')::date) AS in_luna
      INTO s FROM public.contab_expert_linii_sursa x WHERE x.import_id = p_import_id;
    SELECT coalesce(sum(g.n - 1), 0) INTO v_dubluri FROM (SELECT count(*) AS n FROM public.contab_expert_linii_sursa x WHERE x.import_id = p_import_id
      GROUP BY x.nr_crt IS NULL, x.document_nr, x.document_data, x.partener, x.articol, x.gestiune, x.contract_brut, x.venit_text, x.chelt_text, x.tronson, x.cont, x.persoana_nume HAVING count(*) > 1) g;
    IF (p_manifest -> 'randuri' ->> 'necunoscut')::bigint <> 0 THEN v_prob := array_append(v_prob, 'randuri necunoscute in fisier'); END IF;
    IF (p_manifest ->> 'formule')::bigint <> 0 OR (p_manifest ->> 'ascunse')::bigint <> 0 THEN v_prob := array_append(v_prob, 'formule sau randuri / foi ascunse'); END IF;
    IF (p_manifest ->> 'foi_vizibile')::bigint <> 1 THEN v_prob := array_append(v_prob, 'nu e exact o foaie vizibila'); END IF;
    IF (p_manifest -> 'randuri' ->> 'antet')::bigint <> 2 THEN v_prob := array_append(v_prob, 'antetul nu are 2 randuri'); END IF;
    IF s.n = 0 OR (p_manifest -> 'randuri' ->> 'detaliu')::bigint = 0 THEN v_prob := array_append(v_prob, 'zero randuri de detaliu'); END IF;
    IF s.n <> (p_manifest ->> 'nr_linii')::bigint OR s.n <> (p_manifest -> 'randuri' ->> 'detaliu')::bigint THEN
      v_prob := array_append(v_prob, format('numarul de linii difera: BD %s, manifest %s, detaliu %s', s.n, p_manifest ->> 'nr_linii', p_manifest -> 'randuri' ->> 'detaliu'));
    END IF;
    IF s.sv <> (p_manifest ->> 'suma_venit')::numeric OR s.sc <> (p_manifest ->> 'suma_chelt')::numeric THEN v_prob := array_append(v_prob, 'sumele recalculate difera de manifest'); END IF;
    IF jsonb_typeof(v_tg) = 'object' THEN
      IF (v_tg ->> 'venit')::numeric <> s.sv OR (v_tg ->> 'chelt')::numeric <> s.sc THEN v_prob := array_append(v_prob, 'totalul general din fisier difera de suma detaliilor'); END IF;
      IF (p_manifest -> 'randuri' ->> 'total_general')::bigint <> 1 THEN v_prob := array_append(v_prob, 'total general repetat sau contradictoriu'); END IF;
    ELSE
      IF (p_manifest -> 'randuri' ->> 'total_general')::bigint <> 0 THEN v_prob := array_append(v_prob, 'randuri de total general fara valoare in manifest'); END IF;
      v_avert := v_avert || jsonb_build_object('cod', 'fara_total_general', 'mesaj', 'fisierul nu are suma de control externa; totalul se confirma la activare');
    END IF;
    IF s.ambele > 0 THEN v_prob := array_append(v_prob, s.ambele || ' linii cu venit si cheltuiala nenule'); END IF;
    IF s.nr_repetate > 0 THEN v_prob := array_append(v_prob, s.nr_repetate || ' valori nr_crt repetate'); END IF;
    IF cardinality(v_prob) = 0 THEN
      IF s.goale > 0 THEN v_avert := v_avert || jsonb_build_object('cod', 'sume_goale', 'nr', s.goale); END IF;
      IF s.nr_goluri > 0 THEN v_avert := v_avert || jsonb_build_object('cod', 'goluri_nr_crt', 'nr', s.nr_goluri); END IF;
      IF s.storno_n > 0 THEN v_avert := v_avert || jsonb_build_object('cod', 'storno', 'nr', s.storno_n, 'suma', public.contab_expert_suma_text(s.storno_s)); END IF;
      IF v_dubluri > 0 THEN v_avert := v_avert || jsonb_build_object('cod', 'dubluri', 'nr', v_dubluri); END IF;
      IF s.afara > 0 THEN v_avert := v_avert || jsonb_build_object('cod', 'documente_in_afara_perioadei', 'nr', s.afara); END IF;
      IF s.in_luna = 0 THEN v_bloc := v_bloc || jsonb_build_object('cod', 'fara_documente_in_luna', 'mesaj', 'niciun document in luna declarata'); END IF;
    END IF;
  END IF;
  -- 3. eșec → invalid, SCRIS (comis de apelant), fără RAISE
  IF cardinality(v_prob) > 0 THEN
    v_raport := jsonb_build_object('probleme', to_jsonb(v_prob), 'avertismente', v_avert, 'blocante', v_bloc);
    UPDATE public.contab_expert_importuri SET stare = 'invalid', invalid_motiv = left(array_to_string(v_prob, '; '), 1000), raport_validare = v_raport,
           invalidat_de_tehnic = 'sigileaza', manifest = p_manifest WHERE id = p_import_id;
    INSERT INTO public.contab_expert_audit (import_id, actiune, actor, identitate_tehnica, detalii) VALUES (p_import_id, 'invalideaza', p_actor, 'rpc:sigileaza', v_raport);
    PERFORM set_config('contab.op', '', true);
    RETURN jsonb_build_object('ok', false, 'cod', 'INVALID', 'mesaj', 'importul a fost invalidat', 'probleme', to_jsonb(v_prob));
  END IF;
  -- 4. configurarea: O singură versiune, citită o dată; toate liniile se rezolvă din jsonb-ul ei
  SELECT v.id, v.map, v.clasif, v.map_hash, v.clasif_hash INTO cfg FROM public.contab_config_versiuni v ORDER BY v.id DESC LIMIT 1;
  IF NOT FOUND THEN
    v_raport := jsonb_build_object('probleme', jsonb_build_array('nicio versiune de configurare'), 'avertismente', v_avert, 'blocante', v_bloc);
    UPDATE public.contab_expert_importuri SET stare = 'invalid', invalid_motiv = 'nicio versiune de configurare', raport_validare = v_raport, invalidat_de_tehnic = 'sigileaza', manifest = p_manifest WHERE id = p_import_id;
    INSERT INTO public.contab_expert_audit (import_id, actiune, actor, identitate_tehnica, detalii) VALUES (p_import_id, 'invalideaza', p_actor, 'rpc:sigileaza', v_raport);
    PERFORM set_config('contab.op', '', true);
    RETURN jsonb_build_object('ok', false, 'cod', 'INVALID', 'mesaj', 'nicio versiune de configurare');
  END IF;
  -- 5. snapshotul: liniile (persoana_nume rămâne NULL aici — numele merg DOAR în _persoane), abaterile ca set, persoanele
  INSERT INTO public.contab_expert_linii (import_id, nr_crt, document_nr, document_data, partener, articol, gestiune, santier_text, proiect_id, venit, cheltuiala, cont, tronson,
                                          sursa_id, rand_fizic, contract_norm, destinatie_tip, destinatie_proiect_id, clasa, categorie_bruta, hash_linie)
  SELECT x.import_id, x.nr_crt, x.document_nr, x.document_data, x.partener, x.articol, x.gestiune, x.contract_brut,
         CASE WHEN d.tip = 'proiect' THEN d.pid END, x.venit, x.cheltuiala, x.cont, x.tronson,
         x.id, x.rand_fizic, n.cn, d.tip, d.pid, k.cl,
         public.contab_expert_categorie_r1(x.venit, d.tip, d.pid, public.contab_expert_clasa_efectiva_r1(k.cl, public.contab_expert_abateri_r1(x.venit, x.cont, x.partener, d.tip, k.cl), '[]'::jsonb)),
         x.hash_linie
    FROM public.contab_expert_linii_sursa x
    CROSS JOIN LATERAL (SELECT public.contab_expert_contract_norm(x.contract_brut) AS cn) n
    CROSS JOIN LATERAL (SELECT public.contab_expert_destinatie_r1(n.cn, cfg.map) AS j) dj
    CROSS JOIN LATERAL (SELECT dj.j ->> 'tip' AS tip, (dj.j ->> 'proiect_id')::bigint AS pid) d
    CROSS JOIN LATERAL (SELECT public.contab_expert_clasa_r1(x.cont, x.partener, cfg.clasif) AS cl) k
   WHERE x.import_id = p_import_id ORDER BY x.rand_fizic;
  INSERT INTO public.contab_expert_linii_abateri (linie_id, familie)
  SELECT l.id, f FROM public.contab_expert_linii l, unnest(public.contab_expert_abateri_r1(l.venit, l.cont, l.partener, l.destinatie_tip, l.clasa)) f WHERE l.import_id = p_import_id;
  INSERT INTO public.contab_expert_linii_persoane (linie_id, persoana_nume)
  SELECT l.id, x.persoana_nume FROM public.contab_expert_linii l JOIN public.contab_expert_linii_sursa x ON x.id = l.sursa_id WHERE l.import_id = p_import_id AND x.persoana_nume IS NOT NULL;
  SELECT count(*) INTO v_nealocat FROM public.contab_expert_linii l WHERE l.import_id = p_import_id AND l.categorie_bruta = 'nealocat';
  SELECT count(*) INTO v_pers FROM public.contab_expert_linii_persoane p JOIN public.contab_expert_linii l ON l.id = p.linie_id WHERE l.import_id = p_import_id;
  IF v_nealocat > 0 THEN v_bloc := v_bloc || jsonb_build_object('cod', 'contract_nemapat', 'nr', v_nealocat, 'mesaj', 'linii pe contracte fara destinatie (nederogabil)'); END IF;
  v_raport := jsonb_build_object('probleme', '[]'::jsonb, 'avertismente', v_avert, 'blocante', v_bloc, 'nr_persoane', v_pers);
  -- 6. snapshot_hash (§7.2): calculat o dată, înghețat
  v_hash := public.contab_expert_sha256(jsonb_build_object(
    'societate', r.societate, 'luna', r.luna::text, 'varianta', r.varianta, 'perioada_de', r.perioada_de::text, 'perioada_pana', r.perioada_pana::text,
    'regim_venit', r.regim_venit, 'parser_versiune', r.parser_versiune, 'reguli_versiune', r.reguli_versiune, 'sha256_fisier', r.sha256_fisier,
    'manifest', p_manifest, 'config_versiune_id', cfg.id, 'map_hash', cfg.map_hash, 'clasif_hash', cfg.clasif_hash,
    'linii', (SELECT coalesce(jsonb_agg(jsonb_build_array(l.rand_fizic, l.hash_linie, l.contract_norm, l.destinatie_tip, l.destinatie_proiect_id, l.clasa, l.categorie_bruta,
                 (SELECT coalesce(jsonb_agg(a.familie ORDER BY a.familie), '[]'::jsonb) FROM public.contab_expert_linii_abateri a WHERE a.linie_id = l.id)) ORDER BY l.rand_fizic), '[]'::jsonb)
                FROM public.contab_expert_linii l WHERE l.import_id = p_import_id),
    'raport_validare', v_raport)::text);
  UPDATE public.contab_expert_importuri SET stare = 'propus', snapshot_hash = v_hash, config_versiune_id = cfg.id, manifest = p_manifest, raport_validare = v_raport,
         sigilat_la = now(), nr_linii = s.n, total_venit = s.sv, total_cheltuiala = s.sc WHERE id = p_import_id;
  INSERT INTO public.contab_expert_audit (import_id, actiune, actor, detalii)
  VALUES (p_import_id, 'sigileaza', p_actor, jsonb_build_object('snapshot_hash', v_hash, 'nr_linii', s.n, 'config_versiune_id', cfg.id, 'blocante', jsonb_array_length(v_bloc), 'avertismente', jsonb_array_length(v_avert)));
  PERFORM set_config('contab.op', '', true);
  RETURN jsonb_build_object('ok', true, 'stare', 'propus', 'snapshot_hash', v_hash, 'nr_linii', s.n, 'blocante', v_bloc, 'avertismente', v_avert);
END $f$;

-- invalidarea tehnică (V06): nu cere drept uman; doar procesare → invalid; idempotentă pe invalid; refuz pe celelalte stări
CREATE FUNCTION public.contab_expert_intern_invalideaza(p_import_id bigint, p_motiv text, p_raport jsonb, p_identitate_tehnica text, p_actor uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE r record;
BEGIN
  IF p_identitate_tehnica IS NULL OR p_identitate_tehnica !~ '^[a-z]+:[a-z0-9_-]{1,60}$' THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'identitatea tehnica are forma gresita'); END IF;
  IF p_motiv IS NULL OR btrim(p_motiv) = '' THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'motiv lipsa'); END IF;
  SELECT * INTO r FROM public.contab_expert_importuri i WHERE i.id = p_import_id FOR UPDATE;
  IF NOT FOUND THEN RETURN public.contab_expert_refuz_json('STARE_INVALIDA', 'import inexistent'); END IF;
  IF r.stare = 'invalid' THEN RETURN jsonb_build_object('ok', true, 'stare', 'invalid', 'deja', true); END IF;
  IF r.stare IS DISTINCT FROM 'procesare' THEN RETURN public.contab_expert_refuz_json('STARE_INVALIDA', 'doar un import in procesare se poate invalida'); END IF;
  PERFORM set_config('contab.op', 'invalideaza', true);
  UPDATE public.contab_expert_importuri SET stare = 'invalid', invalid_motiv = left(p_motiv, 1000),
         raport_validare = CASE WHEN jsonb_typeof(p_raport) = 'object' THEN p_raport ELSE jsonb_build_object('probleme', jsonb_build_array(left(p_motiv, 1000))) END,
         invalidat_de_tehnic = p_identitate_tehnica WHERE id = p_import_id;
  INSERT INTO public.contab_expert_audit (import_id, actiune, actor, identitate_tehnica, detalii) VALUES (p_import_id, 'invalideaza', p_actor, p_identitate_tehnica, jsonb_build_object('motiv', left(p_motiv, 1000)));
  PERFORM set_config('contab.op', '', true);
  RETURN jsonb_build_object('ok', true, 'stare', 'invalid', 'deja', false);
END $f$;

-- job-ul de timeout (§3): procesare mai vechi de 1 h → invalid, cu SKIP LOCKED (nu concurează cu o sigilare în curs); identitatea cron:timeout
CREATE FUNCTION public.contab_expert_intern_timeout() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE r record; v_n integer := 0; v_rez jsonb;
BEGIN
  FOR r IN SELECT i.id FROM public.contab_expert_importuri i WHERE i.stare = 'procesare' AND i.importat_la < now() - interval '1 hour' ORDER BY i.id FOR UPDATE SKIP LOCKED LOOP
    v_rez := public.contab_expert_intern_invalideaza(r.id, 'timeout: procesarea nu s-a incheiat intr-o ora', NULL, 'cron:timeout', NULL);
    IF (v_rez ->> 'ok')::boolean AND NOT (v_rez ->> 'deja')::boolean THEN v_n := v_n + 1; END IF;
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'invalidate', v_n);
END $f$;

-- tentativa nouă din același fișier (§3 / §7.1): întâi idempotența pe cerere_id, apoi sursa ∈ {propus, activ}; sursa propus → depasit (ÎNAINTE de INSERT,
-- ca indexul unic parțial al etapei 1b să nu vadă două ne-terminale cu același sha), sursa activ rămâne activ până la activarea succesorului.
CREATE FUNCTION public.contab_expert_intern_tentativa(p_actor uuid, p_sursa_id bigint, p_cerere_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE s record; r record; v_hash text; v_id bigint;
BEGIN
  IF NOT public.contab_expert_flux_activ() THEN RETURN public.contab_expert_refuz_json('FLUX_INACTIV', 'fluxul nou de import nu e activ'); END IF;
  IF p_actor IS NULL OR NOT public.contab_expert_drept(p_actor, 'propune') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate propune importuri'); END IF;
  IF p_cerere_id IS NULL OR p_sursa_id IS NULL THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'campuri obligatorii lipsa'); END IF;
  SELECT * INTO s FROM public.contab_expert_importuri i WHERE i.id = p_sursa_id;
  IF NOT FOUND THEN RETURN public.contab_expert_refuz_json('STARE_INVALIDA', 'importul sursa nu exista'); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('contab_expert'), hashtext(coalesce(s.societate, 'GAZPET') || s.luna::text));
  IF NOT public.contab_expert_drept(p_actor, 'propune') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate propune importuri'); END IF;
  v_hash := public.contab_expert_sha256(jsonb_build_array('tentativa', p_sursa_id)::text);
  SELECT * INTO r FROM public.contab_expert_importuri i WHERE i.cerere_id = p_cerere_id;
  IF FOUND THEN
    IF r.cerere_payload_hash = v_hash AND r.propus_de = p_actor THEN
      RETURN jsonb_build_object('ok', true, 'import_id', r.id, 'stare', r.stare, 'existent', true, 'storage_path', r.storage_path, 'sha256_fisier', r.sha256_fisier,
                                'luna', r.luna, 'varianta', r.varianta, 'perioada_pana', r.perioada_pana);
    END IF;
    RETURN public.contab_expert_refuz_json('CONFLICT_CERERE', 'cerere_id folosit pentru alta cerere sau alt cont');
  END IF;
  SELECT * INTO s FROM public.contab_expert_importuri i WHERE i.id = p_sursa_id FOR UPDATE;
  -- dreptul REVERIFICAT după FOR UPDATE (rândul poate fi ținut de staging fără advisory lunar; Jakarinos #1293 r2 P1)
  IF NOT public.contab_expert_drept(p_actor, 'propune') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate propune importuri'); END IF;
  IF s.sursa IS DISTINCT FROM 'upload' OR s.stare NOT IN ('propus', 'activ') THEN RETURN public.contab_expert_refuz_json('STARE_INVALIDA', 'sursa trebuie sa fie un import propus sau activ din upload'); END IF;
  -- o tentativă ne-terminală din același fișier există deja (din activ se poate porni una singură odată): refuz determinist, nu 23505 pe indexul artefactului (r2 P2)
  IF EXISTS (SELECT 1 FROM public.contab_expert_importuri x WHERE x.societate = s.societate AND x.luna = s.luna AND x.varianta = s.varianta AND x.sha256_fisier = s.sha256_fisier
               AND x.id <> s.id AND x.stare IN ('procesare', 'propus')) THEN
    RETURN public.contab_expert_refuz_json('TENTATIVA_IN_CURS', 'exista deja o tentativa in lucru din acelasi fisier; termina-o (activare / respingere) sau reia-o cu aceeasi cerere');
  END IF;
  PERFORM set_config('contab.op', 'tentativa', true);
  -- cheia cererii întâi (ON CONFLICT DO NOTHING + recitire, ca la creare): sursa se marchează depasit DOAR dacă importul nou a fost creat
  INSERT INTO public.contab_expert_importuri (luna, fisier_nume, storage_path, gmail_message_id, importat_la, importat_de, societate, moneda, varianta, perioada_de, perioada_pana,
                                              stare, sursa, cerere_id, cerere_payload_hash, precedent_id, sha256_fisier, parser_versiune, reguli_versiune, propus_de, regim_venit)
  SELECT s.luna, s.fisier_nume, s.storage_path, s.gmail_message_id, now(), p_actor, s.societate, s.moneda, s.varianta, s.perioada_de, s.perioada_pana,
         'procesare', 'upload', p_cerere_id, v_hash, s.id, s.sha256_fisier, 'wme_analiza_descriptiva_v1', 'r1', p_actor, s.regim_venit
   WHERE s.stare = 'activ'
  ON CONFLICT (cerere_id) DO NOTHING
  RETURNING id INTO v_id;
  IF s.stare = 'propus' THEN
    -- sursa propusă devine depasit ÎNAINTE de inserare (indexul unic parțial al etapei 1b nu vede două ne-terminale cu același sha); într-o sub-tranzacție:
    -- o coliziune pe cerere_id (altă lună, concurent) anulează și depasit-ul și se întoarce ca CONFLICT_CERERE
    BEGIN
      UPDATE public.contab_expert_importuri SET stare = 'depasit' WHERE id = s.id;
      INSERT INTO public.contab_expert_importuri (luna, fisier_nume, storage_path, gmail_message_id, importat_la, importat_de, societate, moneda, varianta, perioada_de, perioada_pana,
                                                  stare, sursa, cerere_id, cerere_payload_hash, precedent_id, sha256_fisier, parser_versiune, reguli_versiune, propus_de, regim_venit)
      VALUES (s.luna, s.fisier_nume, s.storage_path, s.gmail_message_id, now(), p_actor, s.societate, s.moneda, s.varianta, s.perioada_de, s.perioada_pana,
              'procesare', 'upload', p_cerere_id, v_hash, s.id, s.sha256_fisier, 'wme_analiza_descriptiva_v1', 'r1', p_actor, s.regim_venit)
      RETURNING id INTO v_id;
    EXCEPTION WHEN unique_violation THEN
      v_id := NULL;
    END;
  END IF;
  IF v_id IS NULL THEN
    PERFORM set_config('contab.op', '', true);
    RETURN public.contab_expert_refuz_json('CONFLICT_CERERE', 'cerere_id folosit pentru alta cerere sau alt cont');
  END IF;
  INSERT INTO public.contab_expert_audit (import_id, actiune, actor, detalii) VALUES (v_id, 'tentativa', p_actor, jsonb_build_object('precedent_id', s.id, 'precedent_stare', s.stare));
  IF s.stare = 'propus' THEN INSERT INTO public.contab_expert_audit (import_id, actiune, actor, detalii) VALUES (s.id, 'depasit', p_actor, jsonb_build_object('succesor_id', v_id)); END IF;
  PERFORM set_config('contab.op', '', true);
  RETURN jsonb_build_object('ok', true, 'import_id', v_id, 'stare', 'procesare', 'existent', false, 'storage_path', s.storage_path, 'sha256_fisier', s.sha256_fisier,
                            'luna', s.luna, 'varianta', s.varianta, 'perioada_pana', s.perioada_pana);
END $f$;

-- ─── 16. RPC-urile publice (EXECUTE authenticated; apelantul = auth.uid() prin contab_expert_apelant, L08; marcajul contab.op DOAR prin contab_op_marcaj — 0e) ──
-- activarea (§7.3), în ordinea exactă: om cu contab_activeaza (contul de automatizare refuzat) → advisory lunar → reverificarea dreptului → deja activ
-- (idempotent) → propus → activul văzut + review_hash recalculat (CONFLICT_STALE) → D6 / nealocat / blocante nederogabile / final: D1 + perechi → ierarhie
-- → revizie → inlocuit / activ + dovada (context_aprobare EXACT obiectul hash-uit) → obligații → audit. Lock-uri: advisory → import FOR UPDATE → activ FOR UPDATE.
CREATE FUNCTION public.contab_expert_activeaza(p_import_id bigint, p_review_hash_vazut text, p_activ_vazut_id bigint, p_confirm_regresie_fata_de bigint, p_motiv_revizie text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_actor uuid := public.contab_expert_apelant(); i record; a record; v_ctx jsonb; v_rh text; v_bloc bigint; v_nealocat bigint; v_rev integer; v_motiv text;
BEGIN
  IF NOT public.contab_expert_flux_activ() THEN RETURN public.contab_expert_refuz_json('FLUX_INACTIV', 'fluxul nou de import nu e activ'); END IF;
  IF v_actor IS NULL OR NOT public.contab_expert_drept(v_actor, 'activeaza') OR public.contab_expert_e_automat(v_actor) THEN
    RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate activa importuri');
  END IF;
  SELECT * INTO i FROM public.contab_expert_importuri x WHERE x.id = p_import_id;
  IF NOT FOUND THEN RETURN public.contab_expert_refuz_json('STARE_INVALIDA', 'import inexistent'); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('contab_expert'), hashtext(coalesce(i.societate, 'GAZPET') || i.luna::text));
  IF NOT public.contab_expert_drept(v_actor, 'activeaza') OR public.contab_expert_e_automat(v_actor) THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate activa importuri'); END IF;
  SELECT * INTO i FROM public.contab_expert_importuri x WHERE x.id = p_import_id FOR UPDATE;
  -- reverificare și după FOR UPDATE (rândul poate fi ținut de staging fără advisory lunar; Jakarinos #1293 r2 P1)
  IF NOT public.contab_expert_drept(v_actor, 'activeaza') OR public.contab_expert_e_automat(v_actor) THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate activa importuri'); END IF;
  IF i.stare = 'activ' THEN RETURN jsonb_build_object('ok', true, 'import_id', i.id, 'deja_activ', true, 'revizie', i.revizie); END IF;
  IF i.stare IS DISTINCT FROM 'propus' THEN RETURN public.contab_expert_refuz_json('STARE_INVALIDA', 'doar un import propus se poate activa (acum: ' || coalesce(i.stare, '-') || ')'); END IF;
  IF i.sursa IS DISTINCT FROM 'upload' OR i.reguli_versiune IS DISTINCT FROM 'r1' OR i.snapshot_hash IS NULL OR i.config_versiune_id IS NULL THEN
    RETURN public.contab_expert_refuz_json('STARE_INVALIDA', 'importul nu are snapshot sigilat cu regulile r1');
  END IF;
  SELECT * INTO a FROM public.contab_expert_importuri x WHERE x.societate = i.societate AND x.luna = i.luna AND x.stare = 'activ' AND x.id <> i.id ORDER BY x.id FOR UPDATE;
  IF NOT public.contab_expert_drept(v_actor, 'activeaza') OR public.contab_expert_e_automat(v_actor) THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate activa importuri'); END IF;
  -- contextul se construiește O dată, sub lock; același obiect se hash-uiește și se salvează (V03)
  v_ctx := public.contab_expert_context(i.id);
  v_rh := public.contab_expert_sha256(i.snapshot_hash || v_ctx::text);
  IF a.id IS DISTINCT FROM p_activ_vazut_id OR v_rh IS DISTINCT FROM p_review_hash_vazut THEN
    RETURN public.contab_expert_refuz_json('CONFLICT_STALE', 'ce ai vazut nu mai e actual (derogari, confirmari sau activul lunii s-au schimbat) - reincarca');
  END IF;
  IF (v_ctx ->> 'perimetru_confirmare_id') IS NULL THEN RETURN public.contab_expert_refuz_json('PERIMETRU_NECONFIRMAT', 'perimetrul (D6: exportul = doar GAZPET, RON) nu e confirmat'); END IF;
  SELECT count(*) INTO v_nealocat FROM public.contab_expert_linii_efective(i.id) e WHERE e.categorie = 'nealocat';
  IF v_nealocat > 0 THEN RETURN jsonb_build_object('ok', false, 'cod', 'BLOCANTE', 'mesaj', 'linii pe contracte nemapate (nederogabil)', 'nealocat', v_nealocat); END IF;
  IF jsonb_array_length(coalesce(i.raport_validare -> 'blocante', '[]'::jsonb)) > 0
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(i.raport_validare -> 'blocante') b WHERE b ->> 'cod' <> 'contract_nemapat') THEN
    RETURN jsonb_build_object('ok', false, 'cod', 'BLOCANTE', 'mesaj', 'blocante nederogabile din validare', 'blocante', i.raport_validare -> 'blocante');
  END IF;
  IF i.varianta = 'final' THEN
    IF (v_ctx ->> 'clasif_confirmare_id') IS NULL THEN RETURN public.contab_expert_refuz_json('MATRICE_NECONFIRMATA', 'matricea conturilor (D1) nu e confirmata pe hash-ul versiunii inghetate'); END IF;
    SELECT count(*) INTO v_bloc FROM public.contab_expert_linii l JOIN public.contab_expert_linii_abateri ab ON ab.linie_id = l.id
     WHERE l.import_id = i.id AND NOT EXISTS (SELECT 1 FROM public.contab_expert_derogari d WHERE d.import_id = i.id AND d.familie = ab.familie);
    IF v_bloc > 0 THEN RETURN jsonb_build_object('ok', false, 'cod', 'BLOCANTE', 'mesaj', 'perechi (linie, regula) fara derogare pe varianta finala', 'perechi', v_bloc); END IF;
  END IF;
  v_motiv := nullif(btrim(coalesce(p_motiv_revizie, '')), '');
  IF a.id IS NOT NULL THEN
    IF i.varianta = 'intermediar' AND a.varianta IN ('final', 'legacy') THEN RETURN public.contab_expert_refuz_json('IERARHIE', 'un intermediar nu poate inlocui un final activ'); END IF;
    IF i.varianta = 'final' AND a.varianta IN ('final', 'legacy') AND v_motiv IS NULL THEN RETURN public.contab_expert_refuz_json('MOTIV_REVIZIE_LIPSA', 'un final peste un final cere motivul reviziei'); END IF;
    IF i.varianta = 'intermediar' AND a.varianta = 'intermediar' AND i.perioada_pana < a.perioada_pana AND p_confirm_regresie_fata_de IS DISTINCT FROM a.id THEN
      RETURN jsonb_build_object('ok', false, 'cod', 'REGRESIE_NECONFIRMATA', 'mesaj', 'intermediarul acopera mai putin decat activul; confirma regresia fata de activ', 'activ_id', a.id);
    END IF;
  END IF;
  SELECT coalesce(max(x.revizie), 0) + 1 INTO v_rev FROM public.contab_expert_importuri x WHERE x.societate = i.societate AND x.luna = i.luna AND x.varianta = i.varianta;
  PERFORM public.contab_op_marcaj('activeaza');
  IF a.id IS NOT NULL THEN UPDATE public.contab_expert_importuri SET stare = 'inlocuit' WHERE id = a.id; END IF;
  UPDATE public.contab_expert_importuri SET stare = 'activ', revizie = v_rev, motiv_revizie = v_motiv, activat_de = v_actor, activat_la = now(), review_hash_activat = v_rh,
         activ_comparat_id = a.id, activ_comparat_snapshot_hash = a.snapshot_hash, context_aprobare = v_ctx WHERE id = i.id;
  INSERT INTO public.contab_expert_obligatii (societate, luna, tip, scadenta, satisfacuta_de, satisfacuta_la)
  VALUES (i.societate, i.luna, i.varianta, public.contab_expert_scadenta(i.luna, i.varianta), i.id, now())
  ON CONFLICT (societate, luna, tip) DO UPDATE SET satisfacuta_de = coalesce(public.contab_expert_obligatii.satisfacuta_de, EXCLUDED.satisfacuta_de),
                                                   satisfacuta_la = coalesce(public.contab_expert_obligatii.satisfacuta_la, EXCLUDED.satisfacuta_la);
  IF i.varianta = 'final' THEN
    INSERT INTO public.contab_expert_obligatii (societate, luna, tip, scadenta, satisfacuta_de, satisfacuta_la)
    VALUES (i.societate, i.luna, 'intermediar', public.contab_expert_scadenta(i.luna, 'intermediar'), i.id, now())
    ON CONFLICT (societate, luna, tip) DO UPDATE SET satisfacuta_de = coalesce(public.contab_expert_obligatii.satisfacuta_de, EXCLUDED.satisfacuta_de),
                                                     satisfacuta_la = coalesce(public.contab_expert_obligatii.satisfacuta_la, EXCLUDED.satisfacuta_la);
  END IF;
  INSERT INTO public.contab_expert_audit (import_id, actiune, actor, detalii)
  VALUES (i.id, 'activeaza', v_actor, jsonb_build_object('review_hash', v_rh, 'revizie', v_rev, 'inlocuit_id', a.id, 'motiv_revizie', v_motiv));
  IF a.id IS NOT NULL THEN INSERT INTO public.contab_expert_audit (import_id, actiune, actor, detalii) VALUES (a.id, 'inlocuit', v_actor, jsonb_build_object('succesor_id', i.id)); END IF;
  PERFORM public.contab_op_marcaj('');
  RETURN jsonb_build_object('ok', true, 'import_id', i.id, 'revizie', v_rev, 'inlocuit_id', a.id, 'review_hash', v_rh, 'deja_activ', false);
END $f$;

CREATE FUNCTION public.contab_expert_respinge(p_import_id bigint, p_motiv text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_actor uuid := public.contab_expert_apelant(); i record; v_motiv text := nullif(btrim(coalesce(p_motiv, '')), '');
BEGIN
  IF NOT public.contab_expert_flux_activ() THEN RETURN public.contab_expert_refuz_json('FLUX_INACTIV', 'fluxul nou de import nu e activ'); END IF;
  IF v_actor IS NULL OR NOT public.contab_expert_drept(v_actor, 'activeaza') OR public.contab_expert_e_automat(v_actor) THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate respinge importuri'); END IF;
  IF v_motiv IS NULL OR length(v_motiv) > 1000 THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'motivul respingerii e obligatoriu (cel mult 1000 de caractere)'); END IF;
  SELECT * INTO i FROM public.contab_expert_importuri x WHERE x.id = p_import_id;
  IF NOT FOUND THEN RETURN public.contab_expert_refuz_json('STARE_INVALIDA', 'import inexistent'); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('contab_expert'), hashtext(coalesce(i.societate, 'GAZPET') || i.luna::text));
  IF NOT public.contab_expert_drept(v_actor, 'activeaza') OR public.contab_expert_e_automat(v_actor) THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate respinge importuri'); END IF;
  SELECT * INTO i FROM public.contab_expert_importuri x WHERE x.id = p_import_id FOR UPDATE;
  IF NOT public.contab_expert_drept(v_actor, 'activeaza') OR public.contab_expert_e_automat(v_actor) THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate respinge importuri'); END IF;
  IF i.stare = 'respins' THEN RETURN jsonb_build_object('ok', true, 'import_id', i.id, 'deja', true); END IF;
  IF i.stare IS DISTINCT FROM 'propus' THEN RETURN public.contab_expert_refuz_json('STARE_INVALIDA', 'doar un import propus se poate respinge'); END IF;
  PERFORM public.contab_op_marcaj('respinge');
  UPDATE public.contab_expert_importuri SET stare = 'respins', respins_de = v_actor, respins_la = now(), respins_motiv = v_motiv WHERE id = i.id;
  INSERT INTO public.contab_expert_audit (import_id, actiune, actor, detalii) VALUES (i.id, 'respinge', v_actor, jsonb_build_object('motiv', v_motiv));
  PERFORM public.contab_op_marcaj('');
  RETURN jsonb_build_object('ok', true, 'import_id', i.id, 'deja', false);
END $f$;

-- derogarea (§6.3, D9): DOAR owner; candidat propus; tratament permis pentru familie; efectul pe clasă trebuie să coincidă cu al celorlalte derogări de pe
-- aceeași linie (altfel DEROGARE_CONFLICT cu rândurile fizice); a doua pe aceeași familie = DEROGARE_EXISTA; nr_perechi și sumele le calculează serverul.
CREATE FUNCTION public.contab_expert_derogare(p_import_id bigint, p_familie text, p_tratament text, p_clasa_noua text, p_motiv text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_actor uuid := public.contab_expert_apelant(); i record; v_efect text; v_conflict text; v_n bigint; v_sv numeric; v_sc numeric; v_id bigint; v_motiv text := nullif(btrim(coalesce(p_motiv, '')), '');
BEGIN
  IF NOT public.contab_expert_flux_activ() THEN RETURN public.contab_expert_refuz_json('FLUX_INACTIV', 'fluxul nou de import nu e activ'); END IF;
  IF v_actor IS NULL OR NOT public.contab_expert_drept(v_actor, 'owner') OR public.contab_expert_e_automat(v_actor) THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'derogarile sunt doar ale owner-ului'); END IF;
  IF v_motiv IS NULL OR length(v_motiv) > 1000 THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'motivul e obligatoriu (cel mult 1000 de caractere)'); END IF;
  IF p_familie IS NULL OR p_tratament IS NULL THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'familia si tratamentul sunt obligatorii'); END IF;
  -- matricea §6.3, evaluată sigur la NULL (IS NOT TRUE; Jakarinos #1293 r2 P2)
  IF ((p_familie = 'venit_regim_erp' AND p_tratament = 'confirma_exclus')
       OR (p_familie IN ('cont_64', '625_fara_partener') AND p_tratament IN ('confirma_exclus', 'trateaza_cost'))
       OR (p_familie = 'investitii_cont' AND p_tratament IN ('accepta_investitie', 'confirma_exclus'))
       OR (p_familie = '213_alt_contract' AND p_tratament = 'accepta_investitie')
       OR (p_familie = 'cont_de_clarificat' AND p_tratament = 'reclasifica')) IS NOT TRUE THEN
    RETURN public.contab_expert_refuz_json('TRATAMENT_NEPERMIS', 'tratamentul nu e permis pentru aceasta familie (matricea §6.3)');
  END IF;
  IF (p_tratament = 'reclasifica') <> (p_clasa_noua IS NOT NULL) OR (p_clasa_noua IS NOT NULL AND p_clasa_noua NOT IN ('cost', 'stoc_consumat', 'investitie', 'finantare', 'avans', 'exclus')) THEN
    RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'clasa_noua se da doar la reclasificare si trebuie sa fie una din clasele cunoscute');
  END IF;
  SELECT * INTO i FROM public.contab_expert_importuri x WHERE x.id = p_import_id;
  IF NOT FOUND THEN RETURN public.contab_expert_refuz_json('STARE_INVALIDA', 'import inexistent'); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('contab_expert'), hashtext(coalesce(i.societate, 'GAZPET') || i.luna::text));
  IF NOT public.contab_expert_drept(v_actor, 'owner') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'derogarile sunt doar ale owner-ului'); END IF;
  SELECT * INTO i FROM public.contab_expert_importuri x WHERE x.id = p_import_id FOR UPDATE;
  IF NOT public.contab_expert_drept(v_actor, 'owner') OR public.contab_expert_e_automat(v_actor) THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'derogarile sunt doar ale owner-ului'); END IF;
  IF i.stare IS DISTINCT FROM 'propus' OR i.reguli_versiune IS DISTINCT FROM 'r1' THEN RETURN public.contab_expert_refuz_json('STARE_INVALIDA', 'derogarile se dau doar pe un import propus (reguli r1)'); END IF;
  IF EXISTS (SELECT 1 FROM public.contab_expert_derogari d WHERE d.import_id = i.id AND d.familie = p_familie) THEN RETURN public.contab_expert_refuz_json('DEROGARE_EXISTA', 'familia are deja o derogare; corectarea = tentativa noua'); END IF;
  SELECT count(*), coalesce(sum(coalesce(l.venit, 0)), 0), coalesce(sum(coalesce(l.cheltuiala, 0)), 0) INTO v_n, v_sv, v_sc
    FROM public.contab_expert_linii l JOIN public.contab_expert_linii_abateri ab ON ab.linie_id = l.id AND ab.familie = p_familie WHERE l.import_id = i.id;
  IF v_n = 0 THEN RETURN public.contab_expert_refuz_json('FARA_PERECHI', 'nicio linie a importului nu are aceasta familie'); END IF;
  -- efectul pe clasă al derogării noi (NULL = fără efect) față de efectul derogărilor existente pe aceleași linii
  v_efect := CASE p_tratament WHEN 'confirma_exclus' THEN 'exclus' WHEN 'trateaza_cost' THEN 'cost' WHEN 'accepta_investitie' THEN 'investitie' WHEN 'reclasifica' THEN p_clasa_noua END;
  IF p_familie <> 'venit_regim_erp' THEN
    SELECT string_agg(DISTINCT l.rand_fizic::text, ', ' ORDER BY l.rand_fizic::text) INTO v_conflict
      FROM public.contab_expert_linii l
      JOIN public.contab_expert_linii_abateri ab ON ab.linie_id = l.id AND ab.familie = p_familie
      JOIN public.contab_expert_linii_abateri alt ON alt.linie_id = l.id AND alt.familie <> p_familie AND alt.familie <> 'venit_regim_erp'
      JOIN public.contab_expert_derogari d ON d.import_id = i.id AND d.familie = alt.familie
     WHERE l.import_id = i.id
       AND (CASE d.tratament WHEN 'confirma_exclus' THEN 'exclus' WHEN 'trateaza_cost' THEN 'cost' WHEN 'accepta_investitie' THEN 'investitie' WHEN 'reclasifica' THEN d.clasa_noua END) IS DISTINCT FROM v_efect;
    IF v_conflict IS NOT NULL THEN
      RETURN jsonb_build_object('ok', false, 'cod', 'DEROGARE_CONFLICT', 'mesaj', 'alta derogare da alta clasa pe aceleasi linii', 'randuri', left(v_conflict, 500));
    END IF;
  END IF;
  PERFORM public.contab_op_marcaj('derogare');
  INSERT INTO public.contab_expert_derogari (import_id, familie, tratament, clasa_noua, motiv, actor, nr_perechi, suma_venit, suma_chelt)
  VALUES (i.id, p_familie, p_tratament, p_clasa_noua, v_motiv, v_actor, v_n, v_sv, v_sc) RETURNING id INTO v_id;
  INSERT INTO public.contab_expert_audit (import_id, actiune, actor, detalii)
  VALUES (i.id, 'derogare', v_actor, jsonb_build_object('derogare_id', v_id, 'familie', p_familie, 'tratament', p_tratament, 'clasa_noua', p_clasa_noua, 'nr_perechi', v_n));
  PERFORM public.contab_op_marcaj('');
  RETURN jsonb_build_object('ok', true, 'derogare_id', v_id, 'nr_perechi', v_n, 'review_hash', public.contab_expert_review_hash(i.id));
END $f$;

-- rezumatul (§7.4 / §9) într-o singură citire: importul (fără nume), categoriile efective, abaterile pe familie, blocantele, avertismentele, diff-ul față de
-- activul lunii (totaluri, nr. linii, adăugări / eliminări pe multiset de hash_linie, mutări între categorii), review_hash, confirmările, derogările.
CREATE FUNCTION public.contab_expert_rezumat(p_import_id bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_actor uuid := public.contab_expert_apelant(); i record; a record; v jsonb; v_ctx jsonb; v_diff jsonb := NULL; v_bloc_perechi bigint := 0; v_nealocat bigint := 0;
BEGIN
  IF NOT public.contab_expert_flux_activ() THEN RETURN public.contab_expert_refuz_json('FLUX_INACTIV', 'fluxul nou de import nu e activ'); END IF;
  IF v_actor IS NULL OR NOT public.contab_expert_drept(v_actor, 'citire') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'fara drept de citire pe Contabilitate'); END IF;
  SELECT * INTO i FROM public.contab_expert_importuri x WHERE x.id = p_import_id;
  IF NOT FOUND THEN RETURN public.contab_expert_refuz_json('STARE_INVALIDA', 'import inexistent'); END IF;
  v := jsonb_build_object('ok', true, 'import_id', i.id, 'luna', i.luna, 'societate', i.societate, 'moneda', i.moneda, 'varianta', i.varianta, 'perioada_de', i.perioada_de, 'perioada_pana', i.perioada_pana,
         'stare', i.stare, 'sursa', i.sursa, 'regim_venit', i.regim_venit, 'fisier_nume', i.fisier_nume, 'nr_linii', i.nr_linii,
         'total_venit', public.contab_expert_suma_text(i.total_venit), 'total_cheltuiala', public.contab_expert_suma_text(i.total_cheltuiala),
         'importat_la', i.importat_la, 'sigilat_la', i.sigilat_la, 'propus_de', i.propus_de, 'activat_de', i.activat_de, 'activat_la', i.activat_la, 'revizie', i.revizie, 'motiv_revizie', i.motiv_revizie,
         'precedent_id', i.precedent_id, 'parser_versiune', i.parser_versiune, 'reguli_versiune', i.reguli_versiune, 'sha256_fisier', i.sha256_fisier, 'snapshot_hash', i.snapshot_hash,
         'raport_validare', i.raport_validare, 'invalid_motiv', i.invalid_motiv, 'respins_motiv', i.respins_motiv, 'review_hash_activat', i.review_hash_activat, 'din_mail', i.gmail_message_id IS NOT NULL);
  IF i.sursa IS DISTINCT FROM 'upload' OR i.snapshot_hash IS NULL THEN RETURN v || jsonb_build_object('legacy', i.sursa = 'legacy', 'sigilat', false); END IF;
  SELECT * INTO a FROM public.contab_expert_importuri x WHERE x.societate = i.societate AND x.luna = i.luna AND x.stare = 'activ' AND x.id <> i.id ORDER BY x.id LIMIT 1;
  v_ctx := public.contab_expert_context(i.id);
  SELECT count(*) INTO v_nealocat FROM public.contab_expert_linii_efective(i.id) e WHERE e.categorie = 'nealocat';
  SELECT count(*) INTO v_bloc_perechi FROM public.contab_expert_linii l JOIN public.contab_expert_linii_abateri ab ON ab.linie_id = l.id
   WHERE l.import_id = i.id AND NOT EXISTS (SELECT 1 FROM public.contab_expert_derogari d WHERE d.import_id = i.id AND d.familie = ab.familie);
  IF a.id IS NOT NULL AND a.snapshot_hash IS NOT NULL THEN
    v_diff := jsonb_build_object('activ_id', a.id, 'activ_varianta', a.varianta, 'activ_perioada_pana', a.perioada_pana, 'activ_nr_linii', a.nr_linii,
      'activ_total_venit', public.contab_expert_suma_text(a.total_venit), 'activ_total_cheltuiala', public.contab_expert_suma_text(a.total_cheltuiala),
      'adaugate', (SELECT count(*) FROM (SELECT hash_linie, count(*) AS n FROM public.contab_expert_linii WHERE import_id = i.id GROUP BY 1) x
                     LEFT JOIN (SELECT hash_linie, count(*) AS n FROM public.contab_expert_linii WHERE import_id = a.id GROUP BY 1) y ON y.hash_linie = x.hash_linie
                     CROSS JOIN LATERAL generate_series(1, greatest(x.n - coalesce(y.n, 0), 0)) g),
      'eliminate', (SELECT count(*) FROM (SELECT hash_linie, count(*) AS n FROM public.contab_expert_linii WHERE import_id = a.id GROUP BY 1) x
                     LEFT JOIN (SELECT hash_linie, count(*) AS n FROM public.contab_expert_linii WHERE import_id = i.id GROUP BY 1) y ON y.hash_linie = x.hash_linie
                     CROSS JOIN LATERAL generate_series(1, greatest(x.n - coalesce(y.n, 0), 0)) g),
      'categorii_activ', (SELECT coalesce(jsonb_agg(jsonb_build_object('categorie', t.categorie, 'venit', public.contab_expert_suma_text(t.v), 'cheltuiala', public.contab_expert_suma_text(t.c), 'nr', t.n) ORDER BY t.categorie COLLATE "C"), '[]'::jsonb)
                            FROM (SELECT e.categorie, sum(coalesce(e.venit, 0)) AS v, sum(coalesce(e.cheltuiala, 0)) AS c, count(*) AS n FROM public.contab_expert_linii_efective(a.id) e GROUP BY e.categorie) t),
      'mutari', (SELECT coalesce(jsonb_agg(jsonb_build_object('hash_linie', m.hash_linie, 'din', m.din, 'in', m.in_) ORDER BY m.hash_linie), '[]'::jsonb)
                   FROM (SELECT DISTINCT n.hash_linie, o.categorie AS din, n.categorie AS in_
                           FROM public.contab_expert_linii_efective(i.id) n JOIN public.contab_expert_linii_efective(a.id) o ON o.hash_linie = n.hash_linie AND o.categorie <> n.categorie) m));
  END IF;
  RETURN v || jsonb_build_object('legacy', false, 'sigilat', true,
    'config_versiune_id', i.config_versiune_id, 'map_hash', (SELECT c.map_hash FROM public.contab_config_versiuni c WHERE c.id = i.config_versiune_id),
    'clasif_hash', v_ctx ->> 'clasif_hash', 'clasif_confirmata', (v_ctx ->> 'clasif_confirmare_id') IS NOT NULL, 'perimetru_confirmat', (v_ctx ->> 'perimetru_confirmare_id') IS NOT NULL,
    'totaluri', v_ctx -> 'totaluri', 'derogari', v_ctx -> 'derogari',
    'abateri', (SELECT coalesce(jsonb_agg(jsonb_build_object('familie', t.familie, 'nr', t.n, 'venit', public.contab_expert_suma_text(t.v), 'cheltuiala', public.contab_expert_suma_text(t.c),
                                                             'derogata', EXISTS (SELECT 1 FROM public.contab_expert_derogari d WHERE d.import_id = i.id AND d.familie = t.familie)) ORDER BY t.familie COLLATE "C"), '[]'::jsonb)
                  FROM (SELECT ab.familie, count(*) AS n, sum(coalesce(l.venit, 0)) AS v, sum(coalesce(l.cheltuiala, 0)) AS c
                          FROM public.contab_expert_linii l JOIN public.contab_expert_linii_abateri ab ON ab.linie_id = l.id WHERE l.import_id = i.id GROUP BY ab.familie) t),
    'nealocat', v_nealocat, 'perechi_fara_derogare', v_bloc_perechi,
    'blocant_final', v_nealocat > 0 OR v_bloc_perechi > 0 OR (v_ctx ->> 'clasif_confirmare_id') IS NULL OR (v_ctx ->> 'perimetru_confirmare_id') IS NULL
                     OR jsonb_array_length(coalesce(i.raport_validare -> 'blocante', '[]'::jsonb)) > 0,
    'blocant_intermediar', v_nealocat > 0 OR (v_ctx ->> 'perimetru_confirmare_id') IS NULL
                     OR EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(i.raport_validare -> 'blocante', '[]'::jsonb)) b WHERE b ->> 'cod' <> 'contract_nemapat'),
    'activ_curent_id', a.id, 'diff', v_diff, 'review_hash', public.contab_expert_sha256(i.snapshot_hash || v_ctx::text));
END $f$;

-- fișierul brut (§4.4): calea doar pentru owner sau (contab_activeaza ȘI can_access_salarii); URL-ul semnat îl face edge-ul, cu service_role, DUPĂ acest răspuns
CREATE FUNCTION public.contab_expert_fisier_drept(p_import_id bigint) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT CASE
    WHEN NOT public.contab_expert_flux_activ() THEN public.contab_expert_refuz_json('FLUX_INACTIV', 'fluxul nou de import nu e activ')
    WHEN NOT (public.contab_expert_drept(public.contab_expert_apelant(), 'owner')
              OR (public.contab_expert_drept(public.contab_expert_apelant(), 'activeaza') AND public.contab_expert_drept(public.contab_expert_apelant(), 'salarii')))
      THEN public.contab_expert_refuz_json('DREPT_LIPSA', 'fisierul brut contine nume de persoane')
    WHEN NOT EXISTS (SELECT 1 FROM public.contab_expert_importuri i WHERE i.id = p_import_id AND i.storage_path IS NOT NULL) THEN public.contab_expert_refuz_json('STARE_INVALIDA', 'import fara fisier')
    ELSE (SELECT jsonb_build_object('ok', true, 'storage_path', i.storage_path, 'fisier_nume', i.fisier_nume, 'sha256_fisier', i.sha256_fisier) FROM public.contab_expert_importuri i WHERE i.id = p_import_id)
  END
$f$;

-- configurarea curentă (ecranul de mapare / matrice): cea mai nouă versiune, cu starea confirmărilor D1 / D6
CREATE FUNCTION public.contab_expert_config_curenta() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT CASE
    WHEN NOT public.contab_expert_flux_activ() THEN public.contab_expert_refuz_json('FLUX_INACTIV', 'fluxul nou de import nu e activ')
    WHEN NOT public.contab_expert_drept(public.contab_expert_apelant(), 'citire') THEN public.contab_expert_refuz_json('DREPT_LIPSA', 'fara drept de citire pe Contabilitate')
    ELSE (SELECT jsonb_build_object('ok', true, 'versiune_id', v.id, 'creat_la', v.creat_la, 'motiv', v.motiv, 'map', v.map, 'clasif', v.clasif, 'map_hash', v.map_hash, 'clasif_hash', v.clasif_hash,
                  'clasif_confirmare_id', (SELECT c.id FROM public.contab_clasif_confirmari c WHERE c.clasif_hash = v.clasif_hash),
                  'perimetru_confirmare_id', (SELECT p.id FROM public.contab_perimetru_confirmari p WHERE p.societate = 'GAZPET' AND p.moneda = 'RON'),
                  'poate_mapa', public.contab_expert_drept(public.contab_expert_apelant(), 'mapare'))
            FROM public.contab_config_versiuni v ORDER BY v.id DESC LIMIT 1)
  END
$f$;

-- dicționarele (§4.5): scriere DOAR aici, sub advisory contab_config, cu versiune nouă în aceeași tranzacție
CREATE FUNCTION public.contab_mapare_seteaza(p_contract text, p_tip text, p_proiect_id bigint, p_motiv text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_actor uuid := public.contab_expert_apelant(); v_norm text := public.contab_expert_contract_norm(p_contract); v_ver bigint;
BEGIN
  IF NOT public.contab_expert_flux_activ() THEN RETURN public.contab_expert_refuz_json('FLUX_INACTIV', 'fluxul nou de import nu e activ'); END IF;
  IF v_actor IS NULL OR NOT public.contab_expert_drept(v_actor, 'mapare') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate schimba maparea'); END IF;
  IF v_norm IS NULL OR length(v_norm) > 200 THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'contractul lipseste sau e prea lung'); END IF;
  IF p_tip IS NULL OR p_tip NOT IN ('proiect', 'parc_auto', 'investitii', 'centru_intern', 'exclus') OR (p_tip = 'proiect') <> (p_proiect_id IS NOT NULL) THEN
    RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'tipul destinatiei e necunoscut sau proiectul nu se potriveste cu tipul');
  END IF;
  IF p_motiv IS NOT NULL AND length(p_motiv) > 500 THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'motiv prea lung'); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('contab_config'));
  IF NOT public.contab_expert_drept(v_actor, 'mapare') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate schimba maparea'); END IF;
  PERFORM public.contab_op_marcaj('config');
  -- existența proiectului o dovedește FK-ul (contab_owner nu citește executie_proiecte sub RLS); încălcarea = refuz curat, nimic scris
  BEGIN
    INSERT INTO public.contab_contract_map (contract_norm, tip, proiect_id, motiv, actualizat_de, actualizat_la) VALUES (v_norm, p_tip, p_proiect_id, p_motiv, v_actor, now())
    ON CONFLICT (contract_norm) DO UPDATE SET tip = EXCLUDED.tip, proiect_id = EXCLUDED.proiect_id, motiv = EXCLUDED.motiv, actualizat_de = EXCLUDED.actualizat_de, actualizat_la = EXCLUDED.actualizat_la;
  EXCEPTION WHEN foreign_key_violation THEN
    PERFORM public.contab_op_marcaj('');
    RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'proiect inexistent');
  END;
  v_ver := public.contab_config_versiune_noua(v_actor, 'mapare ' || v_norm || ' -> ' || p_tip || coalesce(':' || p_proiect_id, ''));
  INSERT INTO public.contab_expert_audit (import_id, actiune, actor, detalii) VALUES (NULL, 'mapare', v_actor, jsonb_build_object('contract_norm', v_norm, 'tip', p_tip, 'proiect_id', p_proiect_id, 'versiune_id', v_ver));
  PERFORM public.contab_op_marcaj('');
  RETURN jsonb_build_object('ok', true, 'versiune_id', v_ver, 'contract_norm', v_norm);
END $f$;

-- matricea conturilor: p_clasa NULL = scoaterea rândului (contul redevine de_clarificat)
CREATE FUNCTION public.contab_clasif_seteaza(p_prefix text, p_conditie text, p_clasa text, p_motiv text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_actor uuid := public.contab_expert_apelant(); v_ver bigint;
BEGIN
  IF NOT public.contab_expert_flux_activ() THEN RETURN public.contab_expert_refuz_json('FLUX_INACTIV', 'fluxul nou de import nu e activ'); END IF;
  IF v_actor IS NULL OR NOT public.contab_expert_drept(v_actor, 'mapare') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate schimba matricea'); END IF;
  IF p_prefix IS NULL OR p_prefix !~ '^[0-9]{1,4}([.][0-9]{1,4})?$' OR p_conditie IS NULL OR p_conditie NOT IN ('oricare', 'cu_partener', 'fara_partener')
     OR (p_clasa IS NOT NULL AND p_clasa NOT IN ('cost', 'stoc_consumat', 'investitie', 'finantare', 'avans', 'exclus')) OR (p_motiv IS NOT NULL AND length(p_motiv) > 500) THEN
    RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'prefix / conditie / clasa / motiv cu forma gresita');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('contab_config'));
  IF NOT public.contab_expert_drept(v_actor, 'mapare') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate schimba matricea'); END IF;
  PERFORM public.contab_op_marcaj('config');
  IF p_clasa IS NULL THEN
    DELETE FROM public.contab_cont_clasificare c WHERE c.prefix = p_prefix AND c.conditie = p_conditie;
  ELSE
    INSERT INTO public.contab_cont_clasificare (prefix, conditie, clasa, motiv, actualizat_de, actualizat_la) VALUES (p_prefix, p_conditie, p_clasa, p_motiv, v_actor, now())
    ON CONFLICT (prefix, conditie) DO UPDATE SET clasa = EXCLUDED.clasa, motiv = EXCLUDED.motiv, actualizat_de = EXCLUDED.actualizat_de, actualizat_la = EXCLUDED.actualizat_la;
  END IF;
  v_ver := public.contab_config_versiune_noua(v_actor, 'clasificare ' || p_prefix || '/' || p_conditie || ' -> ' || coalesce(p_clasa, '(scos)'));
  INSERT INTO public.contab_expert_audit (import_id, actiune, actor, detalii) VALUES (NULL, 'clasificare', v_actor, jsonb_build_object('prefix', p_prefix, 'conditie', p_conditie, 'clasa', p_clasa, 'versiune_id', v_ver));
  PERFORM public.contab_op_marcaj('');
  RETURN jsonb_build_object('ok', true, 'versiune_id', v_ver);
END $f$;

-- D1 pe hash: se confirmă DOAR un clasif_hash al unei versiuni existente; idempotent (același rând)
CREATE FUNCTION public.contab_clasif_confirma(p_clasif_hash text, p_nota text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_actor uuid := public.contab_expert_apelant(); v_id bigint;
BEGIN
  IF NOT public.contab_expert_flux_activ() THEN RETURN public.contab_expert_refuz_json('FLUX_INACTIV', 'fluxul nou de import nu e activ'); END IF;
  IF v_actor IS NULL OR NOT public.contab_expert_drept(v_actor, 'mapare') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate confirma matricea'); END IF;
  IF p_clasif_hash IS NULL OR p_clasif_hash !~ '^[0-9a-f]{64}$' OR (p_nota IS NOT NULL AND length(p_nota) > 500) THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'hash sau nota cu forma gresita'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.contab_config_versiuni v WHERE v.clasif_hash = p_clasif_hash) THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'hash-ul nu apartine niciunei versiuni de configurare'); END IF;
  PERFORM public.contab_op_marcaj('confirma');
  INSERT INTO public.contab_clasif_confirmari (clasif_hash, confirmat_de, nota) VALUES (p_clasif_hash, v_actor, p_nota) ON CONFLICT (clasif_hash) DO NOTHING;
  SELECT c.id INTO v_id FROM public.contab_clasif_confirmari c WHERE c.clasif_hash = p_clasif_hash;
  INSERT INTO public.contab_expert_audit (import_id, actiune, actor, detalii) VALUES (NULL, 'confirma_matrice', v_actor, jsonb_build_object('clasif_hash', p_clasif_hash, 'confirmare_id', v_id));
  PERFORM public.contab_op_marcaj('');
  RETURN jsonb_build_object('ok', true, 'confirmare_id', v_id);
END $f$;

-- D6: perimetrul GAZPET / RON, o singură dată (idempotent)
CREATE FUNCTION public.contab_perimetru_confirma(p_nota text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_actor uuid := public.contab_expert_apelant(); v_id bigint;
BEGIN
  IF NOT public.contab_expert_flux_activ() THEN RETURN public.contab_expert_refuz_json('FLUX_INACTIV', 'fluxul nou de import nu e activ'); END IF;
  IF v_actor IS NULL OR NOT public.contab_expert_drept(v_actor, 'mapare') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate confirma perimetrul'); END IF;
  IF p_nota IS NOT NULL AND length(p_nota) > 500 THEN RETURN public.contab_expert_refuz_json('CERERE_INVALIDA', 'nota prea lunga'); END IF;
  PERFORM public.contab_op_marcaj('confirma');
  INSERT INTO public.contab_perimetru_confirmari (societate, moneda, confirmat_de, nota) VALUES ('GAZPET', 'RON', v_actor, p_nota) ON CONFLICT (societate, moneda) DO NOTHING;
  SELECT p.id INTO v_id FROM public.contab_perimetru_confirmari p WHERE p.societate = 'GAZPET' AND p.moneda = 'RON';
  INSERT INTO public.contab_expert_audit (import_id, actiune, actor, detalii) VALUES (NULL, 'confirma_perimetru', v_actor, jsonb_build_object('confirmare_id', v_id));
  PERFORM public.contab_op_marcaj('');
  RETURN jsonb_build_object('ok', true, 'confirmare_id', v_id);
END $f$;

-- ─── 17. Trigger-ele (I1): refuz pe DELETE / TRUNCATE și pe UPDATE unde rândurile sunt imuabile; INSERT doar sub marcajul operației, cu părintele în starea cerută ──
CREATE FUNCTION public.contab_expert_refuz() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
BEGIN
  RAISE EXCEPTION 'contab: % pe % nu e permis (tabel protejat, I1)', TG_OP, TG_TABLE_NAME USING ERRCODE = '42501';
END $f$;
-- argumente: [0] operația cerută în contab.op; [1] starea cerută a importului părinte sau '-'; [2] cum se găsește părintele: 'import_id' | 'linie_id' | '-'
CREATE FUNCTION public.contab_expert_garda_op() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
DECLARE v_op text := nullif(current_setting('contab.op', true), ''); v_import bigint; v_stare text;
BEGIN
  -- excepția de migrare (V04, etapa 1b): numele liniilor legacy intră în _persoane sub marcajul 'migrare_legacy', DOAR pentru un import sursa = 'legacy'
  IF v_op = 'migrare_legacy' AND TG_TABLE_NAME = 'contab_expert_linii_persoane' AND TG_OP = 'INSERT' THEN
    SELECT i.sursa INTO v_stare FROM public.contab_expert_importuri i JOIN public.contab_expert_linii l ON l.import_id = i.id WHERE l.id = (to_jsonb(NEW) ->> 'linie_id')::bigint;
    IF v_stare IS DISTINCT FROM 'legacy' THEN RAISE EXCEPTION 'contab: migrare_legacy doar pentru un import legacy' USING ERRCODE = '42501'; END IF;
    RETURN NEW;
  END IF;
  IF v_op IS DISTINCT FROM TG_ARGV[0] THEN
    RAISE EXCEPTION 'contab: % pe % doar din operatia % (acum: %)', TG_OP, TG_TABLE_NAME, TG_ARGV[0], coalesce(v_op, '-') USING ERRCODE = '42501';
  END IF;
  IF TG_ARGV[1] <> '-' THEN
    IF TG_ARGV[2] = 'import_id' THEN
      v_import := (to_jsonb(NEW) ->> 'import_id')::bigint;
    ELSIF TG_ARGV[2] = 'linie_id' THEN
      SELECT l.import_id INTO v_import FROM public.contab_expert_linii l WHERE l.id = (to_jsonb(NEW) ->> 'linie_id')::bigint;
    END IF;
    SELECT i.stare INTO v_stare FROM public.contab_expert_importuri i WHERE i.id = v_import;
    IF v_stare IS DISTINCT FROM TG_ARGV[1] THEN
      RAISE EXCEPTION 'contab: importul % nu e in starea % (acum: %)', coalesce(v_import::text, '-'), TG_ARGV[1], coalesce(v_stare, 'lipsa') USING ERRCODE = '42501';
    END IF;
  END IF;
  -- la DELETE (dicționarele, sub 'config') trigger-ul BEFORE trebuie să întoarcă OLD, altfel ștergerea e anulată tăcut (Jakarinos #1293 r1 P1.2)
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $f$;
-- importuri (legată de trigger în etapa 1b, când tabelul vechi devine protejat): INSERT doar din creeaza / tentativa (procesare, upload); DELETE refuzat;
-- UPDATE: în 'procesare' doar sub sigileaza / invalideaza; după, doar câmpurile de tranziție și tranzițiile din tabelul §3, fiecare sub marcajul operației ei;
-- 'depasit' și 'inlocuit' schimbă DOAR starea (dovada activării rămâne)
CREATE FUNCTION public.contab_expert_importuri_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
DECLARE v_op text := nullif(current_setting('contab.op', true), ''); v_veche jsonb; v_noua jsonb; v_dif text[];
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'contab: DELETE pe contab_expert_importuri nu e permis (I1)' USING ERRCODE = '42501'; END IF;
  -- marcaj lipsă / gol = refuz explicit (Jakarinos #1293 r1 P1.1: NULL într-un NOT IN / NOT (...) ar sări ramura de refuz)
  IF v_op IS NULL THEN RAISE EXCEPTION 'contab: % pe contab_expert_importuri fara marcajul operatiei' , TG_OP USING ERRCODE = '42501'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF (v_op IN ('creeaza', 'tentativa') AND NEW.stare = 'procesare' AND NEW.sursa = 'upload') IS NOT TRUE THEN
      RAISE EXCEPTION 'contab: un import se creeaza doar prin creeaza / tentativa, in procesare, din upload' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.stare IS NULL THEN RAISE EXCEPTION 'contab: import fara stare (legacy nemigrat) nu se scrie' USING ERRCODE = '42501'; END IF;
  IF OLD.stare = 'procesare' THEN
    IF (v_op IN ('sigileaza', 'invalideaza')) IS NOT TRUE THEN RAISE EXCEPTION 'contab: un import in procesare se scrie doar din sigileaza / invalideaza' USING ERRCODE = '42501'; END IF;
    IF ((v_op = 'sigileaza' AND NEW.stare IN ('propus', 'invalid')) OR (v_op = 'invalideaza' AND NEW.stare = 'invalid')) IS NOT TRUE THEN
      RAISE EXCEPTION 'contab: tranzitie nepermisa din procesare in % sub %', coalesce(NEW.stare, '-'), v_op USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  v_veche := to_jsonb(OLD) - ARRAY['stare', 'revizie', 'motiv_revizie', 'activat_de', 'activat_la', 'review_hash_activat', 'activ_comparat_id', 'activ_comparat_snapshot_hash', 'context_aprobare',
                                   'respins_de', 'respins_la', 'respins_motiv'];
  v_noua := to_jsonb(NEW) - ARRAY['stare', 'revizie', 'motiv_revizie', 'activat_de', 'activat_la', 'review_hash_activat', 'activ_comparat_id', 'activ_comparat_snapshot_hash', 'context_aprobare',
                                  'respins_de', 'respins_la', 'respins_motiv'];
  IF v_veche <> v_noua THEN
    SELECT array_agg(k ORDER BY k) INTO v_dif FROM jsonb_object_keys(v_noua) k WHERE v_noua -> k IS DISTINCT FROM v_veche -> k;
    RAISE EXCEPTION 'contab: dupa procesare se schimba doar campurile de tranzitie (difera: %)', array_to_string(v_dif, ', ') USING ERRCODE = '42501';
  END IF;
  IF ((OLD.stare = 'propus' AND NEW.stare = 'activ' AND v_op = 'activeaza')
       OR (OLD.stare = 'activ' AND NEW.stare = 'inlocuit' AND v_op = 'activeaza')
       OR (OLD.stare = 'propus' AND NEW.stare = 'respins' AND v_op = 'respinge')
       OR (OLD.stare = 'propus' AND NEW.stare = 'depasit' AND v_op = 'tentativa')) IS NOT TRUE THEN
    RAISE EXCEPTION 'contab: tranzitie nepermisa % -> % sub operatia %', OLD.stare, coalesce(NEW.stare, '-'), v_op USING ERRCODE = '42501';
  END IF;
  IF NEW.stare IN ('depasit', 'inlocuit') AND to_jsonb(OLD) - 'stare' <> to_jsonb(NEW) - 'stare' THEN
    RAISE EXCEPTION 'contab: % schimba doar starea', NEW.stare USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $f$;
-- sursa: INSERT doar din adauga_sursa pe un import în procesare; UPDATE / DELETE / TRUNCATE refuzate
CREATE TRIGGER trg_contab_linii_sursa_garda BEFORE INSERT ON public.contab_expert_linii_sursa FOR EACH ROW EXECUTE FUNCTION public.contab_expert_garda_op('adauga_sursa', 'procesare', 'import_id');
CREATE TRIGGER trg_contab_linii_sursa_imuabil BEFORE UPDATE OR DELETE ON public.contab_expert_linii_sursa FOR EACH ROW EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_linii_sursa_truncate BEFORE TRUNCATE ON public.contab_expert_linii_sursa FOR EACH STATEMENT EXECUTE FUNCTION public.contab_expert_refuz();
-- abaterile și persoanele: create doar de sigilare (părintele încă în procesare), apoi imuabile
CREATE TRIGGER trg_contab_linii_abateri_garda BEFORE INSERT ON public.contab_expert_linii_abateri FOR EACH ROW EXECUTE FUNCTION public.contab_expert_garda_op('sigileaza', 'procesare', 'linie_id');
CREATE TRIGGER trg_contab_linii_abateri_imuabil BEFORE UPDATE OR DELETE ON public.contab_expert_linii_abateri FOR EACH ROW EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_linii_abateri_truncate BEFORE TRUNCATE ON public.contab_expert_linii_abateri FOR EACH STATEMENT EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_linii_persoane_garda BEFORE INSERT ON public.contab_expert_linii_persoane FOR EACH ROW EXECUTE FUNCTION public.contab_expert_garda_op('sigileaza', 'procesare', 'linie_id');
CREATE TRIGGER trg_contab_linii_persoane_imuabil BEFORE UPDATE OR DELETE ON public.contab_expert_linii_persoane FOR EACH ROW EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_linii_persoane_truncate BEFORE TRUNCATE ON public.contab_expert_linii_persoane FOR EACH STATEMENT EXECUTE FUNCTION public.contab_expert_refuz();
-- derogările: doar din derogare, pe un import propus; imuabile
CREATE TRIGGER trg_contab_derogari_garda BEFORE INSERT ON public.contab_expert_derogari FOR EACH ROW EXECUTE FUNCTION public.contab_expert_garda_op('derogare', 'propus', 'import_id');
CREATE TRIGGER trg_contab_derogari_imuabil BEFORE UPDATE OR DELETE ON public.contab_expert_derogari FOR EACH ROW EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_derogari_truncate BEFORE TRUNCATE ON public.contab_expert_derogari FOR EACH STATEMENT EXECUTE FUNCTION public.contab_expert_refuz();
-- versiunile de configurare și confirmările: doar din operațiile lor; imuabile
CREATE TRIGGER trg_contab_config_versiuni_garda BEFORE INSERT ON public.contab_config_versiuni FOR EACH ROW EXECUTE FUNCTION public.contab_expert_garda_op('config', '-', '-');
CREATE TRIGGER trg_contab_config_versiuni_imuabil BEFORE UPDATE OR DELETE ON public.contab_config_versiuni FOR EACH ROW EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_config_versiuni_truncate BEFORE TRUNCATE ON public.contab_config_versiuni FOR EACH STATEMENT EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_clasif_confirmari_garda BEFORE INSERT ON public.contab_clasif_confirmari FOR EACH ROW EXECUTE FUNCTION public.contab_expert_garda_op('confirma', '-', '-');
CREATE TRIGGER trg_contab_clasif_confirmari_imuabil BEFORE UPDATE OR DELETE ON public.contab_clasif_confirmari FOR EACH ROW EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_clasif_confirmari_truncate BEFORE TRUNCATE ON public.contab_clasif_confirmari FOR EACH STATEMENT EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_perimetru_confirmari_garda BEFORE INSERT ON public.contab_perimetru_confirmari FOR EACH ROW EXECUTE FUNCTION public.contab_expert_garda_op('confirma', '-', '-');
CREATE TRIGGER trg_contab_perimetru_confirmari_imuabil BEFORE UPDATE OR DELETE ON public.contab_perimetru_confirmari FOR EACH ROW EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_perimetru_confirmari_truncate BEFORE TRUNCATE ON public.contab_perimetru_confirmari FOR EACH STATEMENT EXECUTE FUNCTION public.contab_expert_refuz();
-- dicționarele: scrise doar din config (RPC-urile de mapare); fără TRUNCATE
CREATE TRIGGER trg_contab_contract_map_garda BEFORE INSERT OR UPDATE OR DELETE ON public.contab_contract_map FOR EACH ROW EXECUTE FUNCTION public.contab_expert_garda_op('config', '-', '-');
CREATE TRIGGER trg_contab_contract_map_truncate BEFORE TRUNCATE ON public.contab_contract_map FOR EACH STATEMENT EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_cont_clasificare_garda BEFORE INSERT OR UPDATE OR DELETE ON public.contab_cont_clasificare FOR EACH ROW EXECUTE FUNCTION public.contab_expert_garda_op('config', '-', '-');
CREATE TRIGGER trg_contab_cont_clasificare_truncate BEFORE TRUNCATE ON public.contab_cont_clasificare FOR EACH STATEMENT EXECUTE FUNCTION public.contab_expert_refuz();
-- auditul: append-only; obligațiile: fără DELETE / TRUNCATE (scrise de activare și de reminder)
CREATE TRIGGER trg_contab_audit_imuabil BEFORE UPDATE OR DELETE ON public.contab_expert_audit FOR EACH ROW EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_audit_truncate BEFORE TRUNCATE ON public.contab_expert_audit FOR EACH STATEMENT EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_obligatii_fara_stergere BEFORE DELETE ON public.contab_expert_obligatii FOR EACH ROW EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_obligatii_truncate BEFORE TRUNCATE ON public.contab_expert_obligatii FOR EACH STATEMENT EXECUTE FUNCTION public.contab_expert_refuz();
-- poarta: fără DELETE / TRUNCATE (UPDATE doar prin migrare: niciun rol n-are drept pe tabel)
CREATE TRIGGER trg_contab_config_flux_fara_stergere BEFORE DELETE ON public.contab_config_flux FOR EACH ROW EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_config_flux_truncate BEFORE TRUNCATE ON public.contab_config_flux FOR EACH STATEMENT EXECUTE FUNCTION public.contab_expert_refuz();

-- ─── 18. Drepturile și proprietarii (V01): API-ul fără DML pe tabelele contab_*, scrierea doar prin funcțiile lui contab_owner ─────────────
DO $acl$
DECLARE t text; s text;
BEGIN
  -- toate tabelele contab_* (vechi și noi): REVOCĂ scrierea de la API; service_role rămâne doar cu citirea pe tabelele vechi (edge-ul v12 le scria —
  -- etapa 1b închide complet; aici drepturile lui de scriere pe tabelele VECHI rămân, altfel v12 ar pica: 1a e aditivă)
  FOREACH t IN ARRAY ARRAY['contab_config_flux', 'contab_contract_map', 'contab_cont_clasificare', 'contab_config_versiuni', 'contab_clasif_confirmari', 'contab_perimetru_confirmari',
                           'contab_expert_linii_sursa', 'contab_expert_linii_abateri', 'contab_expert_linii_persoane', 'contab_expert_derogari', 'contab_expert_audit', 'contab_expert_obligatii'] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated, service_role', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
  FOREACH s IN ARRAY ARRAY['contab_contract_map_id_seq', 'contab_cont_clasificare_id_seq', 'contab_config_versiuni_id_seq', 'contab_clasif_confirmari_id_seq', 'contab_perimetru_confirmari_id_seq',
                           'contab_expert_linii_sursa_id_seq', 'contab_expert_derogari_id_seq', 'contab_expert_audit_id_seq', 'contab_expert_obligatii_id_seq'] LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM PUBLIC, anon, authenticated, service_role', s);
  END LOOP;
  -- citirea pentru authenticated prin RLS (contab_expert_citire / _persoane); sursa: NICIO politică pentru authenticated (nume)
  FOREACH t IN ARRAY ARRAY['contab_contract_map', 'contab_cont_clasificare', 'contab_config_versiuni', 'contab_clasif_confirmari', 'contab_perimetru_confirmari',
                           'contab_expert_linii_abateri', 'contab_expert_derogari', 'contab_expert_audit', 'contab_expert_obligatii'] LOOP
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.contab_expert_citire())', t || '_select', t);
  END LOOP;
  GRANT SELECT ON TABLE public.contab_expert_linii_persoane TO authenticated;
  CREATE POLICY contab_expert_linii_persoane_select ON public.contab_expert_linii_persoane FOR SELECT TO authenticated USING (public.contab_expert_citire_persoane());
  -- contab_owner: DOAR ce scriu funcțiile lui (+ o politică permisivă pe fiecare tabel protejat; tabelele au RLS și sunt ale lui postgres)
  FOREACH t IN ARRAY ARRAY['contab_expert_importuri', 'contab_expert_linii', 'contab_contract_map', 'contab_cont_clasificare', 'contab_config_versiuni', 'contab_clasif_confirmari',
                           'contab_perimetru_confirmari', 'contab_expert_linii_sursa', 'contab_expert_linii_abateri', 'contab_expert_linii_persoane', 'contab_expert_derogari',
                           'contab_expert_audit', 'contab_expert_obligatii'] LOOP
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO contab_owner USING (true) WITH CHECK (true)', t || '_owner_all', t);
  END LOOP;
  -- poarta: contab_owner doar o CITEȘTE (RLS: o politică SELECT; niciun drept de scriere pentru vreun rol — se scrie doar prin migrare)
  CREATE POLICY contab_config_flux_owner_select ON public.contab_config_flux FOR SELECT TO contab_owner USING (true);
  GRANT SELECT, INSERT, UPDATE ON TABLE public.contab_expert_importuri, public.contab_expert_obligatii TO contab_owner;
  GRANT SELECT, INSERT ON TABLE public.contab_expert_linii, public.contab_expert_linii_sursa, public.contab_expert_linii_abateri, public.contab_expert_linii_persoane,
    public.contab_expert_derogari, public.contab_expert_audit, public.contab_config_versiuni, public.contab_clasif_confirmari, public.contab_perimetru_confirmari TO contab_owner;
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.contab_contract_map, public.contab_cont_clasificare TO contab_owner;
  GRANT SELECT ON TABLE public.contab_config_flux TO contab_owner;
  -- funcțiile: nimic pentru PUBLIC / anon; apoi EXACT ce trebuie
  FOREACH t IN ARRAY ARRAY['contab_expert_apelant()', 'contab_expert_drept(uuid, text)', 'contab_expert_citire()', 'contab_expert_citire_persoane()',
      'contab_expert_refuz_json(text, text)', 'contab_expert_norm(text)', 'contab_expert_contract_norm(text)', 'contab_expert_sha256(text)', 'contab_expert_suma_text(numeric)',
      'contab_expert_scadenta(date, text)', 'contab_expert_flux_activ()', 'contab_expert_e_automat(uuid)', 'contab_op_marcaj(text)', 'contab_expert_clasa_r1(text, text, jsonb)', 'contab_expert_destinatie_r1(text, jsonb)',
      'contab_expert_abateri_r1(numeric, text, text, text, text)', 'contab_expert_clasa_efectiva_r1(text, text[], jsonb)', 'contab_expert_categorie_r1(numeric, text, bigint, text)',
      'contab_config_map_json()', 'contab_config_clasif_json()', 'contab_config_versiune_noua(uuid, text)', 'contab_expert_linii_efective(bigint)', 'contab_expert_context(bigint)',
      'contab_expert_review_hash(bigint)', 'contab_expert_refuz()', 'contab_expert_garda_op()', 'contab_expert_importuri_garda()',
      'contab_expert_intern_creeaza(uuid, uuid, date, text, date, text, text, text, text)', 'contab_expert_intern_adauga_sursa(bigint, uuid, jsonb)', 'contab_expert_intern_sigileaza(bigint, uuid, jsonb)',
      'contab_expert_intern_invalideaza(bigint, text, jsonb, text, uuid)', 'contab_expert_intern_timeout()', 'contab_expert_intern_tentativa(uuid, bigint, uuid)',
      'contab_expert_activeaza(bigint, text, bigint, bigint, text)', 'contab_expert_respinge(bigint, text)', 'contab_expert_derogare(bigint, text, text, text, text)', 'contab_expert_rezumat(bigint)',
      'contab_expert_fisier_drept(bigint)', 'contab_expert_config_curenta()', 'contab_mapare_seteaza(text, text, bigint, text)', 'contab_clasif_seteaza(text, text, text, text)',
      'contab_clasif_confirma(text, text)', 'contab_perimetru_confirma(text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated, service_role', t);
  END LOOP;
  -- cititorii (ai lui postgres): apelantul + dreptul pentru contab_owner; predicatele RLS pentru authenticated și contab_owner
  GRANT EXECUTE ON FUNCTION public.contab_expert_apelant(), public.contab_expert_drept(uuid, text) TO contab_owner;
  GRANT EXECUTE ON FUNCTION public.contab_expert_citire(), public.contab_expert_citire_persoane() TO authenticated, contab_owner;
  -- internele: service_role (edge-ul); publicele: authenticated
  GRANT EXECUTE ON FUNCTION public.contab_expert_intern_creeaza(uuid, uuid, date, text, date, text, text, text, text), public.contab_expert_intern_adauga_sursa(bigint, uuid, jsonb),
    public.contab_expert_intern_sigileaza(bigint, uuid, jsonb), public.contab_expert_intern_invalideaza(bigint, text, jsonb, text, uuid), public.contab_expert_intern_timeout(),
    public.contab_expert_intern_tentativa(uuid, bigint, uuid) TO service_role;
  GRANT EXECUTE ON FUNCTION public.contab_expert_activeaza(bigint, text, bigint, bigint, text), public.contab_expert_respinge(bigint, text), public.contab_expert_derogare(bigint, text, text, text, text),
    public.contab_expert_rezumat(bigint), public.contab_expert_fisier_drept(bigint), public.contab_expert_config_curenta(), public.contab_mapare_seteaza(text, text, bigint, text),
    public.contab_clasif_seteaza(text, text, text, text), public.contab_clasif_confirma(text, text), public.contab_perimetru_confirma(text) TO authenticated;
  -- proprietarul funcțiilor care scriu / rezolvă: contab_owner (CREATE pe public doar pe durata ALTER OWNER, ca 20261102a); contab_op_marcaj rămâne DOAR a lui
  -- (fără EXECUTE pentru postgres: nu e în bucla de GRANT de mai jos; blocurile migrărilor, rulate ca postgres, pun marcajul direct cu set_config)
  GRANT CREATE ON SCHEMA public TO contab_owner;
  FOREACH t IN ARRAY ARRAY['contab_expert_refuz_json(text, text)', 'contab_expert_norm(text)', 'contab_expert_contract_norm(text)', 'contab_expert_sha256(text)', 'contab_expert_suma_text(numeric)',
      'contab_expert_scadenta(date, text)', 'contab_expert_flux_activ()', 'contab_expert_e_automat(uuid)', 'contab_op_marcaj(text)', 'contab_expert_clasa_r1(text, text, jsonb)', 'contab_expert_destinatie_r1(text, jsonb)',
      'contab_expert_abateri_r1(numeric, text, text, text, text)', 'contab_expert_clasa_efectiva_r1(text, text[], jsonb)', 'contab_expert_categorie_r1(numeric, text, bigint, text)',
      'contab_config_map_json()', 'contab_config_clasif_json()', 'contab_config_versiune_noua(uuid, text)', 'contab_expert_linii_efective(bigint)', 'contab_expert_context(bigint)',
      'contab_expert_review_hash(bigint)', 'contab_expert_refuz()', 'contab_expert_garda_op()', 'contab_expert_importuri_garda()',
      'contab_expert_intern_creeaza(uuid, uuid, date, text, date, text, text, text, text)', 'contab_expert_intern_adauga_sursa(bigint, uuid, jsonb)', 'contab_expert_intern_sigileaza(bigint, uuid, jsonb)',
      'contab_expert_intern_invalideaza(bigint, text, jsonb, text, uuid)', 'contab_expert_intern_timeout()', 'contab_expert_intern_tentativa(uuid, bigint, uuid)',
      'contab_expert_activeaza(bigint, text, bigint, bigint, text)', 'contab_expert_respinge(bigint, text)', 'contab_expert_derogare(bigint, text, text, text, text)', 'contab_expert_rezumat(bigint)',
      'contab_expert_fisier_drept(bigint)', 'contab_expert_config_curenta()', 'contab_mapare_seteaza(text, text, bigint, text)', 'contab_clasif_seteaza(text, text, text, text)',
      'contab_clasif_confirma(text, text)', 'contab_perimetru_confirma(text)'] LOOP
    EXECUTE format('ALTER FUNCTION public.%s OWNER TO contab_owner', t);
  END LOOP;
  REVOKE CREATE ON SCHEMA public FROM contab_owner;
  -- după ALTER OWNER postgres nu mai poate da GRANT pe ele: EXECUTE pentru postgres (verificările migrării, dry-run, cron) îl dă owner-ul prin SET ROLE
  SET LOCAL ROLE contab_owner;
  FOREACH t IN ARRAY ARRAY['contab_expert_refuz_json(text, text)', 'contab_expert_norm(text)', 'contab_expert_contract_norm(text)', 'contab_expert_sha256(text)', 'contab_expert_suma_text(numeric)',
      'contab_expert_scadenta(date, text)', 'contab_expert_flux_activ()', 'contab_expert_e_automat(uuid)', 'contab_expert_clasa_r1(text, text, jsonb)', 'contab_expert_destinatie_r1(text, jsonb)',
      'contab_expert_abateri_r1(numeric, text, text, text, text)', 'contab_expert_clasa_efectiva_r1(text, text[], jsonb)', 'contab_expert_categorie_r1(numeric, text, bigint, text)',
      'contab_config_map_json()', 'contab_config_clasif_json()', 'contab_config_versiune_noua(uuid, text)', 'contab_expert_linii_efective(bigint)', 'contab_expert_context(bigint)',
      'contab_expert_review_hash(bigint)', 'contab_expert_refuz()', 'contab_expert_garda_op()', 'contab_expert_importuri_garda()',
      'contab_expert_intern_creeaza(uuid, uuid, date, text, date, text, text, text, text)', 'contab_expert_intern_adauga_sursa(bigint, uuid, jsonb)', 'contab_expert_intern_sigileaza(bigint, uuid, jsonb)',
      'contab_expert_intern_invalideaza(bigint, text, jsonb, text, uuid)', 'contab_expert_intern_timeout()', 'contab_expert_intern_tentativa(uuid, bigint, uuid)',
      'contab_expert_activeaza(bigint, text, bigint, bigint, text)', 'contab_expert_respinge(bigint, text)', 'contab_expert_derogare(bigint, text, text, text, text)', 'contab_expert_rezumat(bigint)',
      'contab_expert_fisier_drept(bigint)', 'contab_expert_config_curenta()', 'contab_mapare_seteaza(text, text, bigint, text)', 'contab_clasif_seteaza(text, text, text, text)',
      'contab_clasif_confirma(text, text)', 'contab_perimetru_confirma(text)'] LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO postgres', t);
  END LOOP;
  RESET ROLE;
  IF current_user IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION '20270301a: rolul nu a revenit la postgres dupa GRANT'; END IF;
  -- trigger-ele trag și sub session_replication_role = replica (ca 20261102a)
  FOREACH t IN ARRAY ARRAY['contab_expert_linii_sursa', 'contab_expert_linii_abateri', 'contab_expert_linii_persoane', 'contab_expert_derogari', 'contab_config_versiuni', 'contab_clasif_confirmari',
                           'contab_perimetru_confirmari', 'contab_contract_map', 'contab_cont_clasificare', 'contab_expert_audit', 'contab_expert_obligatii', 'contab_config_flux'] LOOP
    FOR s IN SELECT tg.tgname FROM pg_trigger tg WHERE tg.tgrelid = to_regclass('public.' || t) AND NOT tg.tgisinternal LOOP
      EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER %I', t, s);
    END LOOP;
  END LOOP;
END $acl$;

-- ─── 19. Seed-urile (sub marcajul config, ca funcțiile): dicționarele + versiunea de configurare v1 ──────────────────────────────────────
DO $seed$
DECLARE v_ver bigint; v_n bigint;
BEGIN
  PERFORM set_config('contab.op', 'config', true);
  -- contractele din contab_santier_map (DISTINCT pe forma normalizată; deterministe — verificat în $stare$): PARC AUTO → parc_auto (nu proiectul),
  -- SEDIU / ACHIZITII → centru_intern, INVESTITII → investitii, restul → proiect
  INSERT INTO public.contab_contract_map (contract_norm, tip, proiect_id, motiv, actualizat_de)
  SELECT x.norm,
         CASE WHEN x.norm = 'PARC AUTO' THEN 'parc_auto' WHEN x.norm IN ('SEDIU', 'ACHIZITII') THEN 'centru_intern' WHEN x.norm = 'INVESTITII' THEN 'investitii' ELSE 'proiect' END,
         CASE WHEN x.norm IN ('PARC AUTO', 'SEDIU', 'ACHIZITII', 'INVESTITII') THEN NULL ELSE x.proiect_id END,
         'seed 20270301a din contab_santier_map', NULL
    FROM (SELECT public.contab_expert_contract_norm(m.santier_text) AS norm, min(m.proiect_id) AS proiect_id
            FROM public.contab_santier_map m WHERE m.proiect_id IS NOT NULL AND public.contab_expert_contract_norm(m.santier_text) IS NOT NULL GROUP BY 1) x
   ORDER BY x.norm;
  -- categoriile convenite care pot lipsi din maparea veche
  INSERT INTO public.contab_contract_map (contract_norm, tip, proiect_id, motiv, actualizat_de)
  SELECT v.n, v.t, NULL, 'seed 20270301a (categorie, §4.5)', NULL FROM (VALUES ('PARC AUTO', 'parc_auto'), ('SEDIU', 'centru_intern'), ('ACHIZITII', 'centru_intern'), ('INVESTITII', 'investitii')) v(n, t)
   WHERE NOT EXISTS (SELECT 1 FROM public.contab_contract_map m WHERE m.contract_norm = v.n);
  -- matricea conturilor D1 (seed neconfirmat; confirmarea pe hash prin contab_clasif_confirma)
  INSERT INTO public.contab_cont_clasificare (prefix, conditie, clasa, motiv, actualizat_de) VALUES
    ('6', 'oricare', 'cost', 'seed D1: cheltuielile clasei 6', NULL),
    ('64', 'oricare', 'exclus', 'seed D1: salariile sunt in ERP (regula 21.08)', NULL),
    ('625', 'cu_partener', 'cost', 'seed D1: deplasari cu partener (cazare)', NULL),
    ('625', 'fara_partener', 'exclus', 'seed D1: diurna e in ERP (regula 24.08)', NULL),
    ('302', 'oricare', 'stoc_consumat', 'seed D1: materiale pe santier (de confirmat)', NULL),
    ('303', 'oricare', 'stoc_consumat', 'seed D1: obiecte de inventar (de confirmat)', NULL),
    ('213', 'oricare', 'investitie', 'seed D1: imobilizari corporale', NULL),
    ('205', 'oricare', 'investitie', 'seed D1: imobilizari necorporale', NULL),
    ('167', 'oricare', 'finantare', 'seed D1: rate de leasing (rambursare de datorie)', NULL),
    ('471', 'oricare', 'avans', 'seed D1: cheltuieli in avans', NULL),
    ('7', 'oricare', 'exclus', 'seed D1: veniturile nu intra in cost', NULL);
  v_ver := public.contab_config_versiune_noua(NULL, 'seed 20270301a: dictionarele initiale');
  PERFORM set_config('contab.op', '', true);
  -- etalonul inventarului vechi (Jakarinos #1293 r2 P1): id-urile importurilor + md5 pe JSON-ul canonic al TUTUROR coloanelor v12 (importuri și linii, NULL explicit,
  -- sume exacte, ordine după id) — aceeași expresie în $post$ (1a) și în ANTI-DRIFT (1b); generată dintr-o singură sursă (scripts/pglite/test_contab_expert_local.mjs o verifică)
  UPDATE public.contab_config_flux SET etalon_1a = coalesce((SELECT string_agg(i.id::text, ',' ORDER BY i.id) FROM public.contab_expert_importuri i), '') || ':' || md5(
    (SELECT coalesce(jsonb_agg(jsonb_build_array(i.id, i.luna, i.fisier_nume, i.storage_path, i.gmail_message_id, i.nr_linii, i.total_venit, i.total_cheltuiala,
                                                 (extract(epoch FROM i.importat_la) * 1000000)::bigint, i.importat_de) ORDER BY i.id), '[]'::jsonb)::text
       FROM public.contab_expert_importuri i)
    || '#' || (SELECT coalesce(jsonb_agg(jsonb_build_array(l.id, l.import_id, l.nr_crt, l.document_nr, l.document_data, l.partener, l.articol, l.gestiune, l.santier_text, l.proiect_id, l.venit, l.cheltuiala, l.cont, l.tronson, l.persoana_nume) ORDER BY l.id), '[]'::jsonb)::text
       FROM public.contab_expert_linii l)) WHERE id = 1;
  IF v_ver <> 1 THEN RAISE EXCEPTION '20270301a: versiunea de configurare seed nu are id 1 (%)', v_ver; END IF;
  SELECT count(*) INTO v_n FROM public.contab_contract_map;
  RAISE NOTICE '20270301a: seed: % contracte mapate, 11 randuri in matrice, versiunea de configurare 1', v_n;
END $seed$;

-- ─── 20. Postcondițiile ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_n integer; v_alt text; v_tg text;
  v_fn constant text[] := ARRAY['contab_expert_apelant', 'contab_expert_drept', 'contab_expert_citire', 'contab_expert_citire_persoane',
    'contab_expert_refuz_json', 'contab_expert_norm', 'contab_expert_contract_norm', 'contab_expert_sha256', 'contab_expert_suma_text', 'contab_expert_scadenta',
    'contab_expert_flux_activ', 'contab_expert_e_automat', 'contab_op_marcaj', 'contab_expert_clasa_r1', 'contab_expert_destinatie_r1', 'contab_expert_abateri_r1', 'contab_expert_clasa_efectiva_r1',
    'contab_expert_categorie_r1', 'contab_config_map_json', 'contab_config_clasif_json', 'contab_config_versiune_noua', 'contab_expert_linii_efective', 'contab_expert_context',
    'contab_expert_review_hash', 'contab_expert_refuz', 'contab_expert_garda_op', 'contab_expert_importuri_garda', 'contab_expert_intern_creeaza', 'contab_expert_intern_adauga_sursa', 'contab_expert_intern_sigileaza',
    'contab_expert_intern_invalideaza', 'contab_expert_intern_timeout', 'contab_expert_intern_tentativa', 'contab_expert_activeaza', 'contab_expert_respinge', 'contab_expert_derogare',
    'contab_expert_rezumat', 'contab_expert_fisier_drept', 'contab_expert_config_curenta', 'contab_mapare_seteaza', 'contab_clasif_seteaza', 'contab_clasif_confirma', 'contab_perimetru_confirma'];
BEGIN
  -- 1. rolul: fără LOGIN / SUPER / BYPASSRLS / INHERIT; membri: doar postgres (SET, fără INHERIT); niciun rol API nu-l poate prelua
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'contab_owner' AND NOT rolbypassrls AND NOT rolcanlogin AND NOT rolsuper AND NOT rolinherit AND NOT rolcreaterole AND NOT rolcreatedb)
     OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'contab_owner'::regrole AND m.member <> 'postgres'::regrole)
     OR NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'contab_owner'::regrole AND m.member = 'postgres'::regrole AND m.set_option)
     OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'contab_owner'::regrole AND m.inherit_option)
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['anon', 'authenticated', 'service_role', 'authenticator']) a(n)
                 WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = a.n) AND (pg_has_role(a.n, 'contab_owner', 'MEMBER') OR pg_has_role(a.n, 'contab_owner', 'USAGE')))
     OR has_schema_privilege('contab_owner', 'public', 'CREATE') OR NOT has_schema_privilege('contab_owner', 'public', 'USAGE') THEN
    RAISE EXCEPTION '20270301a: postconditie: rolul contab_owner (atribute / membri / CREATE pe public)';
  END IF;
  -- 2. cheile sub-modulelor: exact 3, sub financiar, active, nu pe prima pagină
  IF (SELECT count(*) FROM public.app_modules m WHERE m.key LIKE 'financiar.contab\_%') <> 3
     OR (SELECT count(*) FROM public.app_modules m WHERE m.key IN ('financiar.contab_propune', 'financiar.contab_activeaza', 'financiar.contab_mapare')
          AND m.parent_key = 'financiar' AND m.is_active AND NOT m.show_on_homepage) <> 3 THEN
    RAISE EXCEPTION '20270301a: postconditie: cheile financiar.contab_* in app_modules';
  END IF;
  -- 3. tabelele noi: RLS activ fără FORCE, proprietar postgres, drepturile EXACTE, fără drepturi pe coloane, politicile exacte
  FOR r IN SELECT * FROM (VALUES
      ('contab_config_flux', 'contab_owner:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'contab_config_flux_owner_select'),
      ('contab_contract_map', 'authenticated:SELECT, contab_owner:DELETE, contab_owner:INSERT, contab_owner:SELECT, contab_owner:UPDATE, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'contab_contract_map_owner_all,contab_contract_map_select'),
      ('contab_cont_clasificare', 'authenticated:SELECT, contab_owner:DELETE, contab_owner:INSERT, contab_owner:SELECT, contab_owner:UPDATE, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'contab_cont_clasificare_owner_all,contab_cont_clasificare_select'),
      ('contab_config_versiuni', 'authenticated:SELECT, contab_owner:INSERT, contab_owner:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'contab_config_versiuni_owner_all,contab_config_versiuni_select'),
      ('contab_clasif_confirmari', 'authenticated:SELECT, contab_owner:INSERT, contab_owner:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'contab_clasif_confirmari_owner_all,contab_clasif_confirmari_select'),
      ('contab_perimetru_confirmari', 'authenticated:SELECT, contab_owner:INSERT, contab_owner:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'contab_perimetru_confirmari_owner_all,contab_perimetru_confirmari_select'),
      ('contab_expert_linii_sursa', 'contab_owner:INSERT, contab_owner:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'contab_expert_linii_sursa_owner_all'),
      ('contab_expert_linii_abateri', 'authenticated:SELECT, contab_owner:INSERT, contab_owner:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'contab_expert_linii_abateri_owner_all,contab_expert_linii_abateri_select'),
      ('contab_expert_linii_persoane', 'authenticated:SELECT, contab_owner:INSERT, contab_owner:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'contab_expert_linii_persoane_owner_all,contab_expert_linii_persoane_select'),
      ('contab_expert_derogari', 'authenticated:SELECT, contab_owner:INSERT, contab_owner:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'contab_expert_derogari_owner_all,contab_expert_derogari_select'),
      ('contab_expert_audit', 'authenticated:SELECT, contab_owner:INSERT, contab_owner:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'contab_expert_audit_owner_all,contab_expert_audit_select'),
      ('contab_expert_obligatii', 'authenticated:SELECT, contab_owner:INSERT, contab_owner:SELECT, contab_owner:UPDATE, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE', 'contab_expert_obligatii_owner_all,contab_expert_obligatii_select')
    ) v(t, acl, pol) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || r.t) AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity AND pg_get_userbyid(c.relowner) = 'postgres'
                     AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                              FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a) = r.acl)
       OR EXISTS (SELECT 1 FROM pg_attribute att WHERE att.attrelid = to_regclass('public.' || r.t) AND att.attnum > 0 AND NOT att.attisdropped AND att.attacl IS NOT NULL)
       OR coalesce((SELECT string_agg(p.polname, ',' ORDER BY p.polname COLLATE "C") FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t)), '') <> r.pol
       OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) AND p.polname LIKE '%\_owner\_all'
                    AND NOT (p.polcmd::text = '*' AND p.polpermissive AND p.polroles = ARRAY['contab_owner'::regrole::oid] AND pg_get_expr(p.polqual, p.polrelid) = 'true' AND pg_get_expr(p.polwithcheck, p.polrelid) = 'true'))
       OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) AND p.polname LIKE '%\_owner\_select'
                    AND NOT (p.polcmd::text = 'r' AND p.polpermissive AND p.polroles = ARRAY['contab_owner'::regrole::oid] AND p.polwithcheck IS NULL AND pg_get_expr(p.polqual, p.polrelid) = 'true'))
       OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) AND p.polname LIKE '%\_select' AND p.polname NOT LIKE '%\_owner\_select'
                    AND NOT (p.polcmd::text = 'r' AND p.polpermissive AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL
                             AND pg_get_expr(p.polqual, p.polrelid) = CASE WHEN r.t = 'contab_expert_linii_persoane' THEN 'contab_expert_citire_persoane()' ELSE 'contab_expert_citire()' END)) THEN
      RAISE EXCEPTION '20270301a: postconditie: tabelul % (RLS / proprietar / drepturi exacte / politici)', r.t;
    END IF;
  END LOOP;
  -- secvențele identity ale tabelelor noi: fără drepturi pentru API (identity nu cere USAGE)
  IF EXISTS (SELECT 1 FROM pg_class s WHERE s.relnamespace = 'public'::regnamespace AND s.relkind = 'S' AND s.relname LIKE 'contab\_%'
              AND s.relname NOT IN ('contab_expert_importuri_id_seq', 'contab_expert_linii_id_seq')
              AND (has_sequence_privilege('anon', s.oid, 'USAGE') OR has_sequence_privilege('authenticated', s.oid, 'USAGE') OR has_sequence_privilege('service_role', s.oid, 'USAGE')
                   OR has_sequence_privilege('anon', s.oid, 'UPDATE') OR has_sequence_privilege('authenticated', s.oid, 'UPDATE') OR has_sequence_privilege('service_role', s.oid, 'UPDATE'))) THEN
    RAISE EXCEPTION '20270301a: postconditie: secvente noi cu drepturi pentru rolurile API';
  END IF;
  -- 4. trigger-ele EXACTE pe tabelele noi (nume:functie:tgtype:enabled A)
  SELECT string_agg(c.relname || '.' || tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text || ':' || tg.tgnargs, ',' ORDER BY c.relname, tg.tgname COLLATE "C") INTO v_tg
    FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid WHERE NOT tg.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'contab\_%'
     AND c.relname NOT IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map');
  IF v_tg IS DISTINCT FROM 'contab_clasif_confirmari.trg_contab_clasif_confirmari_garda:contab_expert_garda_op():7:A:3,contab_clasif_confirmari.trg_contab_clasif_confirmari_imuabil:contab_expert_refuz():27:A:0,contab_clasif_confirmari.trg_contab_clasif_confirmari_truncate:contab_expert_refuz():34:A:0,'
     || 'contab_config_flux.trg_contab_config_flux_fara_stergere:contab_expert_refuz():11:A:0,contab_config_flux.trg_contab_config_flux_truncate:contab_expert_refuz():34:A:0,'
     || 'contab_config_versiuni.trg_contab_config_versiuni_garda:contab_expert_garda_op():7:A:3,contab_config_versiuni.trg_contab_config_versiuni_imuabil:contab_expert_refuz():27:A:0,contab_config_versiuni.trg_contab_config_versiuni_truncate:contab_expert_refuz():34:A:0,'
     || 'contab_cont_clasificare.trg_contab_cont_clasificare_garda:contab_expert_garda_op():31:A:3,contab_cont_clasificare.trg_contab_cont_clasificare_truncate:contab_expert_refuz():34:A:0,'
     || 'contab_contract_map.trg_contab_contract_map_garda:contab_expert_garda_op():31:A:3,contab_contract_map.trg_contab_contract_map_truncate:contab_expert_refuz():34:A:0,'
     || 'contab_expert_audit.trg_contab_audit_imuabil:contab_expert_refuz():27:A:0,contab_expert_audit.trg_contab_audit_truncate:contab_expert_refuz():34:A:0,'
     || 'contab_expert_derogari.trg_contab_derogari_garda:contab_expert_garda_op():7:A:3,contab_expert_derogari.trg_contab_derogari_imuabil:contab_expert_refuz():27:A:0,contab_expert_derogari.trg_contab_derogari_truncate:contab_expert_refuz():34:A:0,'
     || 'contab_expert_linii_abateri.trg_contab_linii_abateri_garda:contab_expert_garda_op():7:A:3,contab_expert_linii_abateri.trg_contab_linii_abateri_imuabil:contab_expert_refuz():27:A:0,contab_expert_linii_abateri.trg_contab_linii_abateri_truncate:contab_expert_refuz():34:A:0,'
     || 'contab_expert_linii_persoane.trg_contab_linii_persoane_garda:contab_expert_garda_op():7:A:3,contab_expert_linii_persoane.trg_contab_linii_persoane_imuabil:contab_expert_refuz():27:A:0,contab_expert_linii_persoane.trg_contab_linii_persoane_truncate:contab_expert_refuz():34:A:0,'
     || 'contab_expert_linii_sursa.trg_contab_linii_sursa_garda:contab_expert_garda_op():7:A:3,contab_expert_linii_sursa.trg_contab_linii_sursa_imuabil:contab_expert_refuz():27:A:0,contab_expert_linii_sursa.trg_contab_linii_sursa_truncate:contab_expert_refuz():34:A:0,'
     || 'contab_expert_obligatii.trg_contab_obligatii_fara_stergere:contab_expert_refuz():11:A:0,contab_expert_obligatii.trg_contab_obligatii_truncate:contab_expert_refuz():34:A:0,'
     || 'contab_perimetru_confirmari.trg_contab_perimetru_confirmari_garda:contab_expert_garda_op():7:A:3,contab_perimetru_confirmari.trg_contab_perimetru_confirmari_imuabil:contab_expert_refuz():27:A:0,contab_perimetru_confirmari.trg_contab_perimetru_confirmari_truncate:contab_expert_refuz():34:A:0' THEN
    RAISE EXCEPTION '20270301a: postconditie: trigger-ele tabelelor noi nu sunt cele 34 livrate: %', coalesce(v_tg, '-');
  END IF;
  -- 5. funcțiile: exact cele 43 (după nume, câte una), limbaj / definer / volatilitate / search_path / proprietar / drepturi EXACTE
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_%';
  IF v_n <> 43 OR EXISTS (SELECT 1 FROM unnest(v_fn) x WHERE (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = x) <> 1) THEN
    RAISE EXCEPTION '20270301a: postconditie: % functii contab_ (asteptat exact cele 43, cate una)', v_n;
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.contab_expert_apelant()', 'sql', true, 's', 'postgres', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_drept(uuid, text)', 'sql', true, 's', 'postgres', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_citire()', 'sql', true, 's', 'postgres', 'authenticated:EXECUTE, contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_citire_persoane()', 'sql', true, 's', 'postgres', 'authenticated:EXECUTE, contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_refuz_json(text, text)', 'sql', false, 'i', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_norm(text)', 'sql', false, 'i', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_contract_norm(text)', 'sql', false, 'i', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_sha256(text)', 'sql', false, 'i', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_suma_text(numeric)', 'sql', false, 'i', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_scadenta(date, text)', 'sql', false, 'i', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_flux_activ()', 'sql', false, 's', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_e_automat(uuid)', 'sql', false, 's', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_op_marcaj(text)', 'sql', true, 'v', 'contab_owner', 'contab_owner:EXECUTE'),
      ('public.contab_expert_clasa_r1(text, text, jsonb)', 'sql', false, 'i', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_destinatie_r1(text, jsonb)', 'sql', false, 'i', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_abateri_r1(numeric, text, text, text, text)', 'sql', false, 'i', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_clasa_efectiva_r1(text, text[], jsonb)', 'sql', false, 'i', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_categorie_r1(numeric, text, bigint, text)', 'sql', false, 'i', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_config_map_json()', 'sql', false, 's', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_config_clasif_json()', 'sql', false, 's', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_config_versiune_noua(uuid, text)', 'plpgsql', true, 'v', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_linii_efective(bigint)', 'sql', true, 's', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_context(bigint)', 'sql', true, 's', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_review_hash(bigint)', 'sql', true, 's', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_refuz()', 'plpgsql', false, 'v', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_garda_op()', 'plpgsql', false, 'v', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_importuri_garda()', 'plpgsql', false, 'v', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_intern_creeaza(uuid, uuid, date, text, date, text, text, text, text)', 'plpgsql', true, 'v', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE, service_role:EXECUTE'),
      ('public.contab_expert_intern_adauga_sursa(bigint, uuid, jsonb)', 'plpgsql', true, 'v', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE, service_role:EXECUTE'),
      ('public.contab_expert_intern_sigileaza(bigint, uuid, jsonb)', 'plpgsql', true, 'v', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE, service_role:EXECUTE'),
      ('public.contab_expert_intern_invalideaza(bigint, text, jsonb, text, uuid)', 'plpgsql', true, 'v', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE, service_role:EXECUTE'),
      ('public.contab_expert_intern_timeout()', 'plpgsql', true, 'v', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE, service_role:EXECUTE'),
      ('public.contab_expert_intern_tentativa(uuid, bigint, uuid)', 'plpgsql', true, 'v', 'contab_owner', 'contab_owner:EXECUTE, postgres:EXECUTE, service_role:EXECUTE'),
      ('public.contab_expert_activeaza(bigint, text, bigint, bigint, text)', 'plpgsql', true, 'v', 'contab_owner', 'authenticated:EXECUTE, contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_respinge(bigint, text)', 'plpgsql', true, 'v', 'contab_owner', 'authenticated:EXECUTE, contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_derogare(bigint, text, text, text, text)', 'plpgsql', true, 'v', 'contab_owner', 'authenticated:EXECUTE, contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_rezumat(bigint)', 'plpgsql', true, 's', 'contab_owner', 'authenticated:EXECUTE, contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_fisier_drept(bigint)', 'sql', true, 's', 'contab_owner', 'authenticated:EXECUTE, contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_expert_config_curenta()', 'sql', true, 's', 'contab_owner', 'authenticated:EXECUTE, contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_mapare_seteaza(text, text, bigint, text)', 'plpgsql', true, 'v', 'contab_owner', 'authenticated:EXECUTE, contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_clasif_seteaza(text, text, text, text)', 'plpgsql', true, 'v', 'contab_owner', 'authenticated:EXECUTE, contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_clasif_confirma(text, text)', 'plpgsql', true, 'v', 'contab_owner', 'authenticated:EXECUTE, contab_owner:EXECUTE, postgres:EXECUTE'),
      ('public.contab_perimetru_confirma(text)', 'plpgsql', true, 'v', 'contab_owner', 'authenticated:EXECUTE, contab_owner:EXECUTE, postgres:EXECUTE')
    ) v(fn, limbaj, definer, volatil, proprietar, acl) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                    WHERE p.oid = to_regprocedure(r.fn) AND l.lanname = r.limbaj AND p.prosecdef = r.definer AND p.provolatile::text = r.volatil AND p.prokind::text = 'f'
                      AND NOT p.proisstrict AND NOT p.proleakproof AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = r.proprietar
                      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
                      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                      AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                             SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) = r.acl) THEN
      RAISE EXCEPTION '20270301a: postconditie: functia % (limbaj / definer / volatil / strict / leakproof / search_path / proprietar / drepturi exacte)', r.fn;
    END IF;
  END LOOP;
  -- funcțiile contab_* nu au SQL dinamic (închiderea porții E2) și cheamă în afara pg_catalog doar auth.uid() și funcții contab_*
  SELECT string_agg(DISTINCT p2.oid::regprocedure::text, ', ') INTO v_alt
    FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc, '(?:([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[.][[:space:]]*"?)?([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[(]', 'g') w
    JOIN pg_proc p2 ON lower(p2.proname) = lower(w[2]) AND p2.oid <> p.oid
     -- regula STRICTA ca la 0f79a998 (potrivire dupa nume, in TOATE schemele) cu O singura exceptie ingusta: o functie MEMBRA A UNEI EXTENSII al carei nume exista si in pg_catalog (ex. agregatele pgvector
     -- sum / avg) cand apelul e FARA schema (extensia sta in alta schema decat cele din search_path = public, pg_temp; un membru de extensie din public / pg_temp NU e exceptat). Orice apel calificat ramane semnalat, indiferent de schema / ghilimele.
     AND NOT (w[1] IS NULL
              AND EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p2.oid AND d.deptype = 'e')
              AND p2.pronamespace <> 'public'::regnamespace AND NOT EXISTS (SELECT 1 FROM pg_namespace n0 WHERE n0.oid = p2.pronamespace AND n0.nspname LIKE 'pg_temp%')  -- doar functii din afara cai efective de cautare (public, pg_temp)
              AND EXISTS (SELECT 1 FROM pg_proc c0 WHERE c0.pronamespace = 'pg_catalog'::regnamespace AND lower(c0.proname) = lower(p2.proname)))
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_fn)
     AND p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
     AND p2.oid IS DISTINCT FROM to_regprocedure('auth.uid()')
     AND NOT (p2.pronamespace = 'public'::regnamespace AND p2.proname = ANY (v_fn));
  IF v_alt IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_fn)
                  AND (regexp_replace(p.prosrc, '''execute''', '', 'gi') ~* '[[:<:]]execute[[:>:]]' OR p.prosrc ~* '(fn_)?izo_|[[:<:]]sud_')) THEN
    RAISE EXCEPTION '20270301a: postconditie: functiile contab_ cheama in afara auth.uid() si a lor sau au cod dinamic / nume Izometrie: %', coalesce(v_alt, 'cod dinamic');
  END IF;
  -- 6. coloanele noi (10 + 33 pe importuri, 15 + 8 pe linii), tipurile lărgite, indexurile noi
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contab_expert_importuri') <> 43
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contab_expert_linii') <> 23
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.contab_expert_linii'::regclass AND a.attname = 'venit' AND format_type(a.atttypid, a.atttypmod) = 'numeric(18,4)')
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.contab_expert_linii'::regclass AND a.attname = 'cheltuiala' AND format_type(a.atttypid, a.atttypmod) = 'numeric(18,4)')
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.contab_expert_importuri'::regclass AND a.attname = 'total_venit' AND format_type(a.atttypid, a.atttypmod) = 'numeric(22,4)')
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.contab_expert_importuri'::regclass AND a.attname = 'total_cheltuiala' AND format_type(a.atttypid, a.atttypmod) = 'numeric(22,4)')
     OR (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'contab_expert_importuri')
        IS DISTINCT FROM 'contab_expert_importuri_cerere_uq,contab_expert_importuri_luna_key,contab_expert_importuri_luna_stare_idx,contab_expert_importuri_pkey'
     OR (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'contab_expert_linii')
        IS DISTINCT FROM 'contab_expert_linii_cont_idx,contab_expert_linii_import_id_idx,contab_expert_linii_pkey,contab_expert_linii_proiect_id_idx,contab_expert_linii_sursa_id_uq,idx_contab_linii_persoana' THEN
    RAISE EXCEPTION '20270301a: postconditie: coloanele / tipurile / indexurile tabelelor vechi';
  END IF;
  -- 7. datele vechi NEATINSE (valorile pe coloanele v12, sumele identice numeric), politicile / trigger-ele / drepturile vechi neschimbate (în afara celor pentru contab_owner)
  IF (SELECT count(*) || ':' || md5(coalesce(string_agg(jsonb_build_object('id', i.id, 'luna', i.luna, 'fisier_nume', i.fisier_nume, 'storage_path', i.storage_path, 'gmail_message_id', i.gmail_message_id,
          'nr_linii', i.nr_linii, 'total_venit', i.total_venit::numeric(14,2)::text, 'total_cheltuiala', i.total_cheltuiala::numeric(14,2)::text, 'importat_la', i.importat_la, 'importat_de', i.importat_de)::text, '|' ORDER BY i.id), ''))
        FROM public.contab_expert_importuri i)
     || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(jsonb_build_object('id', l.id, 'import_id', l.import_id, 'nr_crt', l.nr_crt, 'document_nr', l.document_nr, 'document_data', l.document_data,
          'partener', l.partener, 'articol', l.articol, 'gestiune', l.gestiune, 'santier_text', l.santier_text, 'proiect_id', l.proiect_id, 'venit', l.venit::numeric(14,2)::text,
          'cheltuiala', l.cheltuiala::numeric(14,2)::text, 'cont', l.cont, 'tronson', l.tronson, 'persoana_nume', l.persoana_nume)::text, '|' ORDER BY l.id), ''))
        FROM public.contab_expert_linii l)
     || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(m)::text, '|' ORDER BY m.santier_text COLLATE "C"), '')) FROM public.contab_santier_map m)
     IS DISTINCT FROM current_setting('gazpet.contab_date')
     OR (SELECT md5(coalesce(string_agg(l.id || ':' || l.venit::numeric(14,2)::text || ':' || l.cheltuiala::numeric(14,2)::text, '|' ORDER BY l.id), '')) FROM public.contab_expert_linii l)
        || '#' || (SELECT md5(coalesce(string_agg(i.id || ':' || coalesce(i.total_venit::numeric(14,2)::text, '-') || ':' || coalesce(i.total_cheltuiala::numeric(14,2)::text, '-'), '|' ORDER BY i.id), '')) FROM public.contab_expert_importuri i)
        IS DISTINCT FROM current_setting('gazpet.contab_sume')
     OR EXISTS (SELECT 1 FROM public.contab_expert_importuri i WHERE i.stare IS NOT NULL OR i.sursa IS NOT NULL OR i.varianta IS NOT NULL OR i.cerere_id IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.contab_expert_linii l WHERE l.sursa_id IS NOT NULL OR l.hash_linie IS NOT NULL OR l.categorie_bruta IS NOT NULL) THEN
    RAISE EXCEPTION '20270301a: postconditie: datele vechi (importuri / linii / mapari) s-au schimbat sau coloanele noi nu sunt NULL';
  END IF;
  IF (SELECT md5(string_agg(c.relname || ':' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname, p.polname COLLATE "C"))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relname IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map') AND p.polname NOT LIKE '%\_owner\_all')
     || '#' || coalesce((SELECT string_agg(c.relname || ':' || tg.tgname, ',' ORDER BY c.relname, tg.tgname) FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                WHERE NOT tg.tgisinternal AND c.relname IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map')), '-')
     || '#' || (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                  SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                    FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e WHERE e.grantee IS DISTINCT FROM to_regrole('contab_owner')::oid) a), '-'), ',' ORDER BY c.relname) FROM pg_class c
                WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map'))
     IS DISTINCT FROM current_setting('gazpet.contab_politici')
     OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid IN ('public.contab_expert_importuri'::regclass, 'public.contab_expert_linii'::regclass) AND p.polname LIKE '%\_owner\_all') <> 2
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'public.contab_santier_map'::regclass AND p.polname LIKE '%\_owner\_all')
     OR NOT has_table_privilege('contab_owner', 'public.contab_expert_importuri', 'INSERT') OR NOT has_table_privilege('contab_owner', 'public.contab_expert_importuri', 'UPDATE')
     OR has_table_privilege('contab_owner', 'public.contab_expert_importuri', 'DELETE') OR has_table_privilege('contab_owner', 'public.contab_expert_linii', 'UPDATE')
     OR has_table_privilege('contab_owner', 'public.contab_santier_map', 'INSERT') THEN
    RAISE EXCEPTION '20270301a: postconditie: politicile / trigger-ele / drepturile tabelelor vechi (in afara celor adaugate pentru contab_owner)';
  END IF;
  -- 8. seed-urile EXACTE: dicționarul (contractele vechi + cele 4 categorii), matricea D1 (11 rânduri), versiunea de configurare 1 cu hash-urile recalculate, poarta închisă, restul gol
  IF (SELECT count(*) FROM public.contab_contract_map m WHERE m.tip = 'proiect') <> current_setting('gazpet.contab_seed_n')::integer
       - (SELECT count(*) FROM public.contab_contract_map m WHERE m.tip <> 'proiect' AND m.motiv = 'seed 20270301a din contab_santier_map')
     OR (SELECT count(*) FROM public.contab_contract_map m WHERE m.contract_norm IN ('PARC AUTO', 'SEDIU', 'ACHIZITII', 'INVESTITII')) <> 4
     OR EXISTS (SELECT 1 FROM public.contab_contract_map m WHERE (m.contract_norm = 'PARC AUTO' AND m.tip <> 'parc_auto') OR (m.contract_norm IN ('SEDIU', 'ACHIZITII') AND m.tip <> 'centru_intern')
                 OR (m.contract_norm = 'INVESTITII' AND m.tip <> 'investitii') OR (m.tip = 'proiect' AND m.proiect_id IS NULL) OR m.actualizat_de IS NOT NULL)
     OR (SELECT count(*) FROM public.contab_cont_clasificare) <> 11
     OR (SELECT string_agg(c.prefix || '/' || c.conditie || '=' || c.clasa, ',' ORDER BY c.prefix COLLATE "C", c.conditie COLLATE "C") FROM public.contab_cont_clasificare c)
        IS DISTINCT FROM '167/oricare=finantare,205/oricare=investitie,213/oricare=investitie,302/oricare=stoc_consumat,303/oricare=stoc_consumat,471/oricare=avans,6/oricare=cost,625/cu_partener=cost,625/fara_partener=exclus,64/oricare=exclus,7/oricare=exclus'
     OR (SELECT count(*) FROM public.contab_config_versiuni) <> 1
     OR NOT EXISTS (SELECT 1 FROM public.contab_config_versiuni v WHERE v.id = 1 AND v.creat_de IS NULL AND v.map = public.contab_config_map_json() AND v.clasif = public.contab_config_clasif_json()
                      AND v.map_hash = public.contab_expert_sha256(v.map::text) AND v.clasif_hash = public.contab_expert_sha256(v.clasif::text) AND v.aliasuri_flota = '[]'::jsonb)
     OR NOT EXISTS (SELECT 1 FROM public.contab_config_flux f WHERE f.id = 1 AND f.flux_nou_activ IS FALSE AND f.automat_profile_id IS NULL
                      AND f.etalon_1a = coalesce((SELECT string_agg(i.id::text, ',' ORDER BY i.id) FROM public.contab_expert_importuri i), '') || ':' || md5(
    (SELECT coalesce(jsonb_agg(jsonb_build_array(i.id, i.luna, i.fisier_nume, i.storage_path, i.gmail_message_id, i.nr_linii, i.total_venit, i.total_cheltuiala,
                                                 (extract(epoch FROM i.importat_la) * 1000000)::bigint, i.importat_de) ORDER BY i.id), '[]'::jsonb)::text
       FROM public.contab_expert_importuri i)
    || '#' || (SELECT coalesce(jsonb_agg(jsonb_build_array(l.id, l.import_id, l.nr_crt, l.document_nr, l.document_data, l.partener, l.articol, l.gestiune, l.santier_text, l.proiect_id, l.venit, l.cheltuiala, l.cont, l.tronson, l.persoana_nume) ORDER BY l.id), '[]'::jsonb)::text
       FROM public.contab_expert_linii l)))
     OR (SELECT count(*) FROM public.contab_config_flux) <> 1
     OR (SELECT count(*) FROM public.contab_expert_linii_sursa) + (SELECT count(*) FROM public.contab_expert_linii_abateri) + (SELECT count(*) FROM public.contab_expert_linii_persoane)
        + (SELECT count(*) FROM public.contab_expert_derogari) + (SELECT count(*) FROM public.contab_expert_audit) + (SELECT count(*) FROM public.contab_expert_obligatii)
        + (SELECT count(*) FROM public.contab_clasif_confirmari) + (SELECT count(*) FROM public.contab_perimetru_confirmari) <> 0 THEN
    RAISE EXCEPTION '20270301a: postconditie: seed-urile (dictionar / matrice / versiunea 1 / poarta) sau date neasteptate in tabelele noi';
  END IF;
  -- 8b. bucket-ul privat, fără politici pentru authenticated pe el
  IF NOT EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = 'contabilitate' AND b.public IS FALSE AND b.file_size_limit = 10485760
                   AND b.allowed_mime_types = ARRAY['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND (pg_get_expr(p.polqual, p.polrelid) LIKE '%contabilitate%' OR pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%contabilitate%')) THEN
    RAISE EXCEPTION '20270301a: postconditie: bucket-ul contabilitate (privat, 10 MB, xlsx) sau politici neasteptate pe storage.objects';
  END IF;
  -- 9. poarta: fluxul inactiv → RPC-urile răspund FLUX_INACTIV (proba de fum, ca postgres, fără scrieri)
  IF (public.contab_expert_config_curenta() ->> 'cod') IS DISTINCT FROM 'FLUX_INACTIV' OR NOT public.contab_expert_flux_activ() IS FALSE THEN
    RAISE EXCEPTION '20270301a: postconditie: poarta fluxului nou nu raspunde FLUX_INACTIV';
  END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (docs/izometrie/PORTI_REGULA.md; nimic izo_ nu s-a schimbat, deci ies identice)
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270301a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270301a_financiar_contab_expert_1a:' || txid_current() THEN
    RAISE EXCEPTION '20270301a: garda final invalida';
  END IF;
  RAISE NOTICE '20270301a: sfarsit la % ms de la BEGIN, % ms de la obtinerea tabelelor tinta', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
