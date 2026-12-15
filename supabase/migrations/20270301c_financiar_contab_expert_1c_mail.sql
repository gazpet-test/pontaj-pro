-- Version 20270301140000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270301c_financiar_contab_expert_1c_mail.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2; fără pasul „înainte” al runnerului în aceeași
--   tranzacție migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Lista OBIECTELOR revizuită: supabase/tests/20270301c_financiar_contab_expert_1c_mail.l15.obiecte.tsv.
--   Proba locală: scripts/pglite/test_contab_expert_local.mjs (secțiunea 7).
-- 20270301c_financiar_contab_expert_1c_mail — Financiar: importul WinMentor Expert v5.1, ETAPA 1c (ADITIVĂ, mică): două funcții INTERNE DE CITIRE pentru
--   funcția edge contab-expert-mail (preluarea exporturilor din mail — felia 2 a brief-ului owner-ului din 06.12.2026 — și recuperarea lunilor lipsă, felia 3):
--   1. contab_expert_intern_mail_context() → poarta fluxului + contul de automatizare (contab_config_flux.automat_profile_id: actorul rulărilor pornite de cron)
--      și dacă el poate propune (dreptul se citește din BD, nu se presupune). Edge-ul NU primește actorul din cerere (L08): îl citește de aici.
--   2. contab_expert_intern_mail_stari(text[]) → stările importurilor după id-ul mesajului de mail (orice stare), ca edge-ul să nu re-preia ce există deja și ca
--      ecranul să arate, pe fiecare mail găsit, dacă e deja în ERP. Fără date personale (nu citește liniile, nici _persoane).
--   EXECUTE DOAR service_role (edge-ul, după poarta lui); un JWT de om pe calea serverului (auth.uid() IS NOT NULL) = refuz {ok:false, cod:'DREPT_LIPSA'}.
--   Ale lui postgres (doar citesc; postgres e proprietarul tabelelor, fără FORCE RLS → nu au nevoie de politici noi, de ALTER OWNER sau de GRANT pe schema).
--   Niciun DML (nimic scris în date — asta se verifică CITIND acest fișier: singurele instrucțiuni sunt DO / CREATE FUNCTION / REVOKE / GRANT); nicio schimbare la cele
--   43 de funcții, politici, trigger-e, RLS / FORCE / proprietar pe tabelele contab*, poartă (verificat în $post$ prin amprenta luată în $pre$). Amprenta globală L15 v2
--   a runnerului acoperă CATALOGUL (diferența = manifestul revizuit), NU conținutul datelor; numărătorile de mai jos sunt doar o plasă grosieră, nu o dovadă.
--   CERE 1a (20270301a) + 1b (20270301b) aplicate (43 de funcții contab_*, poarta deschisă, coloana persoana_nume scoasă). Revenirea 1b refuză cu 1c aplicată.
-- Lock-uri: niciunul pe tabele (nu citește și nu scrie date; DDL doar în pg_proc, cu lock_timeout 100ms ca restul lanțului).
-- IZO_PORTI: neatins — doar două funcții contab_* noi ale lui postgres, fără SQL dinamic, fără GRANT pe schema, fără ALTER OWNER; nimic izo_* / executie_* / storage / profiles.
-- Revenire: supabase/revenire/20270301c_financiar_contab_expert_1c_mail_ROLLBACK.sql (scoate cele două funcții; verifică exact 43 după, restul identic).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270301c_financiar_contab_expert_1c_mail:' || txid_current() THEN
    RAISE EXCEPTION '20270301c: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270301c: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270301c: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270301c: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270301c: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270301c: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT has_schema_privilege('public', 'CREATE') THEN RAISE EXCEPTION '20270301c: postgres fara CREATE pe schema public; nimic schimbat'; END IF;
  IF to_regrole('service_role') IS NULL OR to_regrole('authenticated') IS NULL OR to_regrole('anon') IS NULL OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION '20270301c: rolurile API sau auth.uid() lipsesc; nimic schimbat';
  END IF;
  -- 1a + 1b aplicate: rolul, tabelele, exact cele 43 de funcții, poarta deschisă, coloana persoana_nume scoasă, trigger-ele 1b pe tabelele vechi
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'contab_owner') OR to_regclass('public.contab_config_flux') IS NULL OR to_regclass('public.contab_expert_importuri') IS NULL
     OR to_regprocedure('public.contab_expert_drept(uuid, text)') IS NULL OR to_regprocedure('public.contab_expert_flux_activ()') IS NULL THEN
    RAISE EXCEPTION '20270301c: etapa 1a (20270301a) nu e aplicata; nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contab_expert_linii' AND column_name = 'persoana_nume')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname = 'trg_contab_importuri_garda' AND tg.tgrelid = 'public.contab_expert_importuri'::regclass)
     OR NOT EXISTS (SELECT 1 FROM public.contab_config_flux f WHERE f.id = 1 AND f.flux_nou_activ IS TRUE) THEN
    RAISE EXCEPTION '20270301c: etapa 1b (20270301b) nu e aplicata (coloana / trigger-ele / poarta); nimic schimbat';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_%') <> 43
     OR to_regprocedure('public.contab_expert_intern_mail_context()') IS NOT NULL OR to_regprocedure('public.contab_expert_intern_mail_stari(text[])') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_expert\_intern\_mail%') THEN
    RAISE EXCEPTION '20270301c: inventarul functiilor contab_ nu e cel al etapelor 1a + 1b (43) sau functiile 1c exista deja (reaplicare); nimic schimbat';
  END IF;
  IF (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.contab_expert_importuri'::regclass) IS DISTINCT FROM 'postgres'
     OR (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.contab_config_flux'::regclass) IS DISTINCT FROM 'postgres'
     OR (SELECT c.relforcerowsecurity FROM pg_class c WHERE c.oid = 'public.contab_expert_importuri'::regclass) IS TRUE
     OR (SELECT c.relforcerowsecurity FROM pg_class c WHERE c.oid = 'public.contab_config_flux'::regclass) IS TRUE THEN
    RAISE EXCEPTION '20270301c: tabelele citite nu sunt ale lui postgres fara FORCE RLS (functiile 1c citesc ca proprietar); nimic schimbat';
  END IF;
  -- amprenta PERIMETRULUI pe care migrarea promite că nu-l atinge: funcțiile contab_* (semnătură, proprietar, definer, volatilitate, config, drepturi, corp), politicile,
  -- trigger-ele (definiția completă, cu WHEN), RLS / FORCE pe tabelele contab*, poarta, numărătorile tabelelor citite. Garanția pe CONȚINUTUL datelor NU e a acestei
  -- amprente (numărătorile nu văd un UPDATE) și NICI a amprentei globale L15 (care acoperă doar catalogul): ea stă în faptul, verificabil la citire, că migrarea nu conține DML.
  PERFORM set_config('gazpet.contab_1c_stare', (
      SELECT md5(coalesce(string_agg(p.oid::regprocedure::text || ':' || pg_get_userbyid(p.proowner) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':' || coalesce(array_to_string(p.proconfig, ';'), '-')
                 || ':' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type AS d
                                       FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '-')
                 || ':' || md5(p.prosrc), ',' ORDER BY p.oid::regprocedure::text COLLATE "C"), ''))
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_%')
    || '#' || (SELECT md5(coalesce(string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polroles::regrole[]::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-')
                 || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',' ORDER BY c.relname, p.polname COLLATE "C"), ''))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relname LIKE 'contab%')
    || '#' || (SELECT md5(coalesce(string_agg(c.relname || '.' || tg.tgname || ':' || tg.tgenabled::text || ':' || pg_get_triggerdef(tg.oid), ',' ORDER BY c.relname, tg.tgname COLLATE "C"), ''))
        FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid WHERE NOT tg.tgisinternal AND c.relname LIKE 'contab%')
    || '#' || (SELECT md5(coalesce(string_agg(c.relname || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':' || pg_get_userbyid(c.relowner), ',' ORDER BY c.relname COLLATE "C"), ''))
        FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'contab%')
    || '#' || (SELECT f.flux_nou_activ::text || ':' || coalesce(f.automat_profile_id::text, '-') || ':' || coalesce(f.etalon_1a, '-') FROM public.contab_config_flux f WHERE f.id = 1)
    || '#' || (SELECT count(*) FROM public.contab_expert_importuri) || ':' || (SELECT count(*) FROM public.contab_expert_linii) || ':' || (SELECT count(*) FROM public.contab_expert_audit), true);
END $pre$;

-- ─── 1. Cele două funcții interne de citire (ale lui postgres; EXECUTE doar service_role) ──────────────────────────────────────────────────────
-- contextul pentru edge-ul de mail: poarta + contul de automatizare + dacă el poate propune (dreptul citit din BD prin contab_expert_drept, L08 / L09).
-- Calea serverului e singura acceptată: un JWT de om (auth.uid() IS NOT NULL) = refuz, nimic citit.
CREATE FUNCTION public.contab_expert_intern_mail_context() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT CASE WHEN auth.uid() IS NOT NULL THEN jsonb_build_object('ok', false, 'cod', 'DREPT_LIPSA', 'mesaj', 'doar calea serverului (fara JWT de om)')
              ELSE jsonb_build_object('ok', true, 'flux_activ', coalesce(f.flux_nou_activ, false), 'automat_profile_id', f.automat_profile_id,
                     'automat_poate_propune', f.automat_profile_id IS NOT NULL AND public.contab_expert_drept(f.automat_profile_id, 'propune')) END
    FROM (SELECT 1 AS unu) x LEFT JOIN public.contab_config_flux f ON f.id = 1
$f$;
-- stările importurilor după id-ul mesajului de mail (orice stare): cel mult 100 de id-uri, fiecare în forma Gmail ([A-Za-z0-9_-]{1,64}); fără date personale.
CREATE FUNCTION public.contab_expert_intern_mail_stari(p_ids text[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v jsonb;
BEGIN
  IF auth.uid() IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'cod', 'DREPT_LIPSA', 'mesaj', 'doar calea serverului (fara JWT de om)'); END IF;
  IF p_ids IS NULL OR cardinality(p_ids) = 0 OR cardinality(p_ids) > 100
     OR EXISTS (SELECT 1 FROM unnest(p_ids) x WHERE x IS NULL OR x !~ '^[A-Za-z0-9_-]{1,64}$') THEN
    RETURN jsonb_build_object('ok', false, 'cod', 'CERERE_INVALIDA', 'mesaj', 'lista de id-uri de mail lipsa, goala, peste 100 sau cu forma gresita');
  END IF;
  -- cerere_id + propus_de: ca cronul să-și recunoască PROPRIA cerere rămasă în 'procesare' (și s-o reia cu aceleași chei), nu pe a unui om (Jakarinos mail r1 P1.1)
  SELECT coalesce(jsonb_agg(jsonb_build_object('gmail_message_id', i.gmail_message_id, 'import_id', i.id, 'stare', i.stare, 'luna', i.luna, 'varianta', i.varianta,
                                               'revizie', i.revizie, 'perioada_pana', i.perioada_pana, 'sha256_fisier', i.sha256_fisier, 'cerere_id', i.cerere_id, 'propus_de', i.propus_de) ORDER BY i.id), '[]'::jsonb)
    INTO v FROM public.contab_expert_importuri i WHERE i.gmail_message_id = ANY (p_ids);
  RETURN jsonb_build_object('ok', true, 'stari', v);
END $f$;

-- ─── 2. Drepturile: nimic pentru PUBLIC / anon / authenticated; EXECUTE doar service_role (static, fără SQL dinamic) ────────────────────────────
REVOKE ALL ON FUNCTION public.contab_expert_intern_mail_context() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.contab_expert_intern_mail_stari(text[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.contab_expert_intern_mail_context(), public.contab_expert_intern_mail_stari(text[]) TO service_role;

-- ─── 3. Postcondițiile ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_alt text;
BEGIN
  -- exact 45 de funcții; cele două noi: sql / plpgsql, DEFINER, STABLE, search_path fixat, ale lui postgres, drepturi EXACTE (postgres + service_role), fără PUBLIC / anon
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_%') <> 45 THEN
    RAISE EXCEPTION '20270301c: postconditie: inventarul functiilor contab_ nu e 45';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.contab_expert_intern_mail_context()', 'sql'), ('public.contab_expert_intern_mail_stari(text[])', 'plpgsql')) v(fn, limbaj) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                    WHERE p.oid = to_regprocedure(r.fn) AND l.lanname = r.limbaj AND p.prosecdef AND p.provolatile::text = 's' AND p.prokind::text = 'f'
                      AND NOT p.proisstrict AND NOT p.proleakproof AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
                      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                      AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                             SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) = 'postgres:EXECUTE, service_role:EXECUTE') THEN
      RAISE EXCEPTION '20270301c: postconditie: functia % (limbaj / definer / stable / search_path / proprietar postgres / drepturi exacte)', r.fn;
    END IF;
  END LOOP;
  -- verificare TEXTUALĂ a numelor apelate în corpurile celor două funcții (nu închiderea tranzitivă — aceea e a porții E2 a Izometriei și a amprentei globale L15):
  -- în afara pg_catalog apar doar auth.uid() și contab_expert_drept; fără cod dinamic, fără nume Izometrie
  SELECT string_agg(DISTINCT p2.oid::regprocedure::text, ', ') INTO v_alt
    FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc, '(?:([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[.][[:space:]]*"?)?([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[(]', 'g') w
    JOIN pg_proc p2 ON lower(p2.proname) = lower(w[2]) AND p2.oid <> p.oid
     -- regula STRICTA ca la 0f79a998 (potrivire dupa nume, in TOATE schemele) cu O singura exceptie ingusta: o functie MEMBRA A UNEI EXTENSII al carei nume exista si in pg_catalog (ex. agregatele pgvector
     -- sum / avg) cand apelul e FARA schema (extensia sta in alta schema decat cele din search_path = public, pg_temp; un membru de extensie din public / pg_temp NU e exceptat). Orice apel calificat ramane semnalat, indiferent de schema / ghilimele.
     AND NOT (w[1] IS NULL
              AND EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p2.oid AND d.deptype = 'e')
              AND p2.pronamespace <> 'public'::regnamespace AND NOT EXISTS (SELECT 1 FROM pg_namespace n0 WHERE n0.oid = p2.pronamespace AND n0.nspname LIKE 'pg_temp%')  -- doar functii din afara cai efective de cautare (public, pg_temp)
              AND EXISTS (SELECT 1 FROM pg_proc c0 WHERE c0.pronamespace = 'pg_catalog'::regnamespace AND lower(c0.proname) = lower(p2.proname)))
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('contab_expert_intern_mail_context', 'contab_expert_intern_mail_stari')
     AND p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
     AND p2.oid IS DISTINCT FROM to_regprocedure('auth.uid()') AND p2.oid IS DISTINCT FROM to_regprocedure('public.contab_expert_drept(uuid, text)');
  IF v_alt IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('contab_expert_intern_mail_context', 'contab_expert_intern_mail_stari')
                  AND (p.prosrc ~* '[[:<:]]execute[[:>:]]' OR p.prosrc ~* '(fn_)?izo_|[[:<:]]sud_')) THEN
    RAISE EXCEPTION '20270301c: postconditie: functiile 1c cheama altceva decat auth.uid() / contab_expert_drept sau au cod dinamic / nume Izometrie: %', coalesce(v_alt, 'cod dinamic');
  END IF;
  -- perimetrul amprentat în $pre$ e identic (cele 43 de funcții vechi, politicile, trigger-ele cu definiția completă, RLS / FORCE / proprietar, poarta, numărătorile)
  IF (SELECT md5(coalesce(string_agg(p.oid::regprocedure::text || ':' || pg_get_userbyid(p.proowner) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':' || coalesce(array_to_string(p.proconfig, ';'), '-')
                 || ':' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type AS d
                                       FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '-')
                 || ':' || md5(p.prosrc), ',' ORDER BY p.oid::regprocedure::text COLLATE "C"), ''))
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_%' AND p.proname NOT IN ('contab_expert_intern_mail_context', 'contab_expert_intern_mail_stari'))
    || '#' || (SELECT md5(coalesce(string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polroles::regrole[]::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-')
                 || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',' ORDER BY c.relname, p.polname COLLATE "C"), ''))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relname LIKE 'contab%')
    || '#' || (SELECT md5(coalesce(string_agg(c.relname || '.' || tg.tgname || ':' || tg.tgenabled::text || ':' || pg_get_triggerdef(tg.oid), ',' ORDER BY c.relname, tg.tgname COLLATE "C"), ''))
        FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid WHERE NOT tg.tgisinternal AND c.relname LIKE 'contab%')
    || '#' || (SELECT md5(coalesce(string_agg(c.relname || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':' || pg_get_userbyid(c.relowner), ',' ORDER BY c.relname COLLATE "C"), ''))
        FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'contab%')
    || '#' || (SELECT f.flux_nou_activ::text || ':' || coalesce(f.automat_profile_id::text, '-') || ':' || coalesce(f.etalon_1a, '-') FROM public.contab_config_flux f WHERE f.id = 1)
    || '#' || (SELECT count(*) FROM public.contab_expert_importuri) || ':' || (SELECT count(*) FROM public.contab_expert_linii) || ':' || (SELECT count(*) FROM public.contab_expert_audit)
     IS DISTINCT FROM current_setting('gazpet.contab_1c_stare') THEN
    RAISE EXCEPTION '20270301c: postconditie: perimetrul amprentat (functiile vechi / politici / trigger-e / RLS / poarta / numaratori) s-a schimbat';
  END IF;
  -- proba de fum, ca postgres (fără JWT): contextul răspunde, cu poarta deschisă și contul de automatizare încă nesetat (se seteaza de owner, separat)
  IF (public.contab_expert_intern_mail_context() ->> 'ok') IS DISTINCT FROM 'true' OR (public.contab_expert_intern_mail_context() ->> 'flux_activ') IS DISTINCT FROM 'true'
     OR (public.contab_expert_intern_mail_stari(ARRAY['proba-20270301c']) ->> 'ok') IS DISTINCT FROM 'true'
     OR (public.contab_expert_intern_mail_stari(ARRAY['a b']) ->> 'cod') IS DISTINCT FROM 'CERERE_INVALIDA' THEN
    RAISE EXCEPTION '20270301c: postconditie: proba de fum a functiilor 1c';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270301c_financiar_contab_expert_1c_mail:' || txid_current() THEN
    RAISE EXCEPTION '20270301c: garda final invalida';
  END IF;
  RAISE NOTICE '20270301c: sfarsit la % ms de la BEGIN; 2 functii interne de citire adaugate (45 contab_)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
