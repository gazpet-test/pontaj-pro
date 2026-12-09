-- Version 20270215120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270215a_ofertare_grafic_plafon.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al runnerului în aceeași
--   tranzacție, migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă
--   (scripts/livrare_l15_manifest.sh --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai runnerului):
--   supabase/tests/20270215a_ofertare_grafic_plafon.l15.obiecte.tsv. Proba locală: scripts/pglite/test_ofertare_grafic_plafon_local.mjs (baza = scheletul
--   20270214a + migrarea 20270214a livrată ca runnerul, apoi 20270215a). Context: docs/ofertare/GRAFIC_AUTOMAT_ETAPA2.md §6.
-- LOCK-urile sunt scrise STATIC, la nivelul de sus, câte unul pe linie (forma acceptată de runner); nimic dinamic. Singurul alt LOCK din text ar fi în corpuri:
--   corpurile înlocuite aici (porneste, w_rezerva) nu au niciunul. Plafonul STANDARD 5000, fără verificarea de zi.
-- Numărul: 20270215a (ultimul pe toate branch-urile origin la 09.12.2026: 20270214a).
-- 20270215a_ofertare_grafic_plafon — Ofertare: graficul automat, plafoanele de cost coborâte ÎN BD (decizia owner-ului 09.12.2026: „Da, coboară-le”).
--   Workerul le ține deja în cod (worker/grafic-automat/cost.mjs: PLAFON_CERERE_USD = 5, MAX_APEL_USD = 2); aici le ține și baza (apărare în adâncime).
-- Ce face (doar valori de plafon, nimic altceva):
--   1. public.ofertare_grafic_coada.plafon_usd: DEFAULT 25 → DEFAULT 5; constrângerea ofertare_grafic_coada_plafon_ck (> 0 și ≤ 100) → (> 0 și ≤ 5),
--      același nume (DROP + ADD).
--   2. public.ofertare_grafic_apeluri.rezervat_usd: constrângerea ofertare_grafic_apeluri_rezervat_ck (> 0 și ≤ 5) → (> 0 și ≤ 2), același nume.
--   3. public.ofertare_grafic_porneste(bigint, text, numeric): CREATE OR REPLACE cu corpul IDENTIC celui din 20270214a, în afară de plafon: implicitul
--      coalesce(p_plafon_usd, 25) → 5; limita plafonului ales de owner ≤ 100 → ≤ 5 (și mesajul „între 0,01 și 100 $” → „între 0,01 și 5 $”). Regula
--      „plafon diferit de cel implicit doar de owner” rămâne neschimbată (corpul nu compară cu 25: orice plafon explicit cere ownerul).
--   4. public.ofertare_grafic_w_rezerva(text, bigint, uuid, uuid, numeric, text): CREATE OR REPLACE cu corpul IDENTIC celui din 20270214a, în afară de plafonul
--      unui apel: p_suma ≤ 5 → ≤ 2 (și mesajul „sumă între 0 și 5 $” → „între 0 și 2 $”) — aceeași limită ca constrângerea de la 2, cu refuzul curat 22023.
--   CREATE OR REPLACE păstrează proprietarul, drepturile (EXECUTE), comentariul și semnătura; SECURITY DEFINER și calea sunt rescrise identic; postcondițiile
--   le verifică pe toate.
-- Ce NU face: nu atinge alte funcții / tabele / drepturi / politici; nu scrie, nu șterge date; nu schimbă w_deconteaza (p_cost ≤ 100 = limita de sănătate a
--   costului raportat, nu un plafon — lăsată intenționat) și nici textele de comentariu ale 20270214a.
-- Refuzuri (nimic schimbat): starea nu e EXACT cea livrată de 20270214a (amprentele celor două corpuri = md5 al textului din 20270214a + md5 al
--   pg_get_functiondef calculat pe PGlite, DEFINER / cale / proprietar / drepturi; definițiile celor două constrângeri și implicitul 25); reaplicare
--   (corpurile sunt deja cele de aici); ORICE rând care ar încălca plafoanele noi (o cerere cu plafon_usd > 5, un apel cu rezervat_usd > 2) — se decide separat.
-- Lock-uri (L01 / L06 / L14), statice, ÎNAINTEA verificărilor de stare, ținute până la COMMIT; ocupat = 55P03, nimic schimbat: ACCESS EXCLUSIVE NOWAIT pe
--   ofertare_grafic_coada, apoi pe ofertare_grafic_apeluri (ordinea din RPC-uri: cererea, apoi apelurile ei; ALTER TABLE … DEFAULT / CONSTRAINT cer oricum
--   ACCESS EXCLUSIVE — luat de la început, fără ridicare de lock în mijlocul tranzacției).
-- GĂRZILE DE TIMP: plafonul tranzacției = 5000 ms pus de runner înainte de BEGIN (verificat în $pre$), lock_timeout 100 ms, garda finală a runnerului
--   (PLAFON_TIMP + LOCK_TINUT). Sub lock: doar EXISTS pe cele două tabele (pe producție goale la 09.12.2026) și validarea constrângerilor noi.
-- Date: nicio dată existentă nu e scrisă sau ștearsă.
-- IZO_PORTI: neatins — obiectele atinse sunt doar tabelele / funcțiile ofertare_grafic_* (coada, apeluri, porneste, w_rezerva); nimic izo_* / executie_* / storage.
-- Revenire: supabase/revenire/20270215a_ofertare_grafic_plafon_ROLLBACK.sql (readuce EXACT starea 20270214a; nu refuză pe date — rândurile ≤ 5 / ≤ 2 încap în
--   limitele vechi ≤ 100 / ≤ 5).
DO $pre$
DECLARE v_plafon text; r record;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270215a_ofertare_grafic_plafon:' || txid_current() THEN
    RAISE EXCEPTION '20270215a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270215a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270215a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270215a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270215a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270115a / 20270209a / 20270214a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270215a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regrole('anon') IS NULL OR to_regrole('authenticated') IS NULL OR to_regrole('service_role') IS NULL THEN
    RAISE EXCEPTION '20270215a: rolurile API (anon / authenticated / service_role) lipsesc; nimic schimbat';
  END IF;
  IF to_regclass('public.ofertare_grafic_coada') IS NULL OR to_regclass('public.ofertare_grafic_apeluri') IS NULL THEN
    RAISE EXCEPTION '20270215a: 20270214a nu e aplicata (ofertare_grafic_coada / ofertare_grafic_apeluri lipsesc); nimic schimbat';
  END IF;
  -- reaplicare: corpurile sunt deja cele de aici
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.ofertare_grafic_porneste(bigint, text, numeric)'),
                                                     to_regprocedure('public.ofertare_grafic_w_rezerva(text, bigint, uuid, uuid, numeric, text)'))
               AND md5(replace(p.prosrc, chr(13), '')) IN ('2831165d716167e9ce4f43a54e3fa2df', '43e240fc27306fc8390f68c54e52b9cf')) THEN
    RAISE EXCEPTION '20270215a: plafoanele sunt deja coborate (reaplicare); nimic schimbat';
  END IF;
  -- dependența: cele două funcții sunt EXACT cele din 20270214a (corpul = md5 al textului migrării; pg_get_functiondef = md5 calculat pe PGlite după
  -- 20270214a; DEFINER, cale, proprietar, drepturi), singurele cu numele lor
  FOR r IN SELECT * FROM (VALUES
      -- >>> DEPENDENTE 20270215a (starea 20270214a; scripts/pglite/test_ofertare_grafic_plafon_local.mjs le verifică pe text și pe catalog)
      ('public.ofertare_grafic_porneste(bigint,text,numeric)', 'ofertare_grafic_porneste', '01b801347b1bb39cc6d099a7096c37f9', '2dd350ca167b30fb6bf286d2ace07cc0',
       'authenticated:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_rezerva(text,bigint,uuid,uuid,numeric,text)', 'ofertare_grafic_w_rezerva', '0f5c1407252daaaca6b5471005dc889b', '44e30af02199443aa2141aef6197d78d',
       'anon:EXECUTE,postgres:EXECUTE')
      -- <<< DEPENDENTE 20270215a
    ) v(f, nume, corp_md5, def_md5, acl) LOOP
    IF to_regprocedure(r.f) IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(r.f) AND md5(replace(p.prosrc, chr(13), '')) = r.corp_md5
                        AND md5(replace(pg_get_functiondef(p.oid), chr(13), '')) = r.def_md5 AND p.prosecdef
                        AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                        AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                        AND (SELECT string_agg(pg_get_userbyid(e.grantee) || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END, ','
                                               ORDER BY pg_get_userbyid(e.grantee) COLLATE "C")
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e WHERE e.grantee <> 0) = r.acl)
       OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nume) <> 1 THEN
      RAISE EXCEPTION '20270215a: functia % nu e cea din 20270214a (corp / definitie / DEFINER / cale / proprietar / drepturi); nimic schimbat', r.f;
    END IF;
  END LOOP;
END $pre$;

-- ─── 0. Lock-urile, ÎNAINTEA verificărilor de stare (L14); statice, câte unul pe linie; ordinea din RPC-uri: cererea, apoi apelurile ───────────────────────
LOCK TABLE public.ofertare_grafic_coada IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.ofertare_grafic_apeluri IN ACCESS EXCLUSIVE MODE NOWAIT;

-- ─── 1. Starea, sub lock: constrângerile și implicitul = cele din 20270214a; niciun rând peste plafoanele noi; vecinii (recomparați în $post$) ────────────
DO $stare$
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270215a: tabelele tinta obtinute la % ms de la BEGIN (NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  IF (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ofertare_grafic_coada'::regclass AND k.conname = 'ofertare_grafic_coada_plafon_ck'
        AND k.contype = 'c' AND k.convalidated
        AND pg_get_constraintdef(k.oid) = 'CHECK (((plafon_usd > (0)::numeric) AND (plafon_usd <= (100)::numeric)))') <> 1
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ofertare_grafic_apeluri'::regclass AND k.conname = 'ofertare_grafic_apeluri_rezervat_ck'
        AND k.contype = 'c' AND k.convalidated
        AND pg_get_constraintdef(k.oid) = 'CHECK (((rezervat_usd > (0)::numeric) AND (rezervat_usd <= (5)::numeric)))') <> 1 THEN
    RAISE EXCEPTION '20270215a: constrangerile de plafon nu sunt cele din 20270214a (plafon_usd <= 100, rezervat_usd <= 5); nimic schimbat';
  END IF;
  IF (SELECT pg_get_expr(d.adbin, d.adrelid) FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
       WHERE d.adrelid = 'public.ofertare_grafic_coada'::regclass AND a.attname = 'plafon_usd') IS DISTINCT FROM '25' THEN
    RAISE EXCEPTION '20270215a: implicitul plafon_usd nu e cel din 20270214a (25); nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ofertare_grafic_coada q WHERE q.plafon_usd > 5) THEN
    RAISE EXCEPTION '20270215a: exista cereri cu plafon_usd peste 5 $ (ar incalca plafonul nou): se decide separat; nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ofertare_grafic_apeluri a WHERE a.rezervat_usd > 2) THEN
    RAISE EXCEPTION '20270215a: exista apeluri cu rezervat_usd peste 2 $ (ar incalca plafonul nou): se decide separat; nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.grafic_plafon_vecini', (
    -- >>> VECINI 20270215a
    SELECT md5(coalesce((SELECT string_agg(c.relname || '.' || k.conname || ':' || k.contype::text || ':' || pg_get_constraintdef(k.oid) || ':' || k.convalidated::text, E'\n'
                                           ORDER BY c.relname, k.conname COLLATE "C")
                          FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri')
                           AND k.conname NOT IN ('ofertare_grafic_coada_plafon_ck', 'ofertare_grafic_apeluri_rezervat_ck')), '')
      || '#' || coalesce((SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':'
                                           || CASE WHEN c.relname = 'ofertare_grafic_coada' AND a.attname = 'plafon_usd' THEN 'PLAFON' ELSE coalesce(pg_get_expr(d.adbin, d.adrelid), '-') END,
                                           E'\n' ORDER BY c.relname, a.attnum)
                          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri')
                           AND a.attnum > 0 AND NOT a.attisdropped), '')
      || '#' || coalesce((SELECT string_agg(c.relname || ':' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                          || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname, p.polname COLLATE "C")
                          FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri')), '')
      || '#' || coalesce((SELECT string_agg(c.relname || ':' || tg.tgname || ':' || tg.tgenabled::text || ':' || tg.tgfoid::regprocedure::text, ',' ORDER BY c.relname, tg.tgname COLLATE "C")
                          FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                         WHERE NOT tg.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri')), '-')
      || '#' || (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                    SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                      FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a), '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, ',' ORDER BY c.relname)
                   FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri'))
      || '#' || coalesce((SELECT string_agg(p.oid::regprocedure::text || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':'
                                           || coalesce(array_to_string(p.proconfig, ';'), '-') || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce(p.proacl::text, '-'),
                                           E'\n' ORDER BY p.oid::regprocedure::text COLLATE "C")
                          FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                           AND (p.proname LIKE 'ofertare\_grafic\_%' OR p.proname LIKE 'fn\_ofertare\_grafic\_%' OR p.proname = 'fn_grafic_versiuni_ai_garda')
                           AND p.proname NOT IN ('ofertare_grafic_porneste', 'ofertare_grafic_w_rezerva')), ''))
    -- <<< VECINI 20270215a
    ), true);
END $stare$;

-- ─── 2. Plafonul pe cerere: implicit 5 $, cel mult 5 $ ───────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.ofertare_grafic_coada ALTER COLUMN plafon_usd SET DEFAULT 5;
ALTER TABLE public.ofertare_grafic_coada DROP CONSTRAINT ofertare_grafic_coada_plafon_ck;
ALTER TABLE public.ofertare_grafic_coada ADD CONSTRAINT ofertare_grafic_coada_plafon_ck CHECK (plafon_usd > 0 AND plafon_usd <= 5);

-- ─── 3. Plafonul pe apel (rezervarea): cel mult 2 $ ──────────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.ofertare_grafic_apeluri DROP CONSTRAINT ofertare_grafic_apeluri_rezervat_ck;
ALTER TABLE public.ofertare_grafic_apeluri ADD CONSTRAINT ofertare_grafic_apeluri_rezervat_ck CHECK (rezervat_usd > 0 AND rezervat_usd <= 2);

-- ─── 4. RPC-urile: corpurile din 20270214a, doar valorile de plafon schimbate ────────────────────────────────────────────────────────────────────────────
-- pornirea: poarta pe cheltuială (CLAUDE.md pct. 10); cerut_de = auth.uid(); a doua pornire întoarce cererea vie (claim prin ON CONFLICT, L04)
CREATE OR REPLACE FUNCTION public.ofertare_grafic_porneste(p_licitatie_id bigint, p_mod text DEFAULT 'depunere', p_plafon_usd numeric DEFAULT NULL) RETURNS jsonb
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
    IF NOT (p_plafon_usd > 0 AND p_plafon_usd <= 5 AND p_plafon_usd = round(p_plafon_usd, 2)) THEN
      RAISE EXCEPTION 'Graficul automat: plafonul trebuie să fie între 0,01 și 5 $, cu cel mult două zecimale' USING ERRCODE = '22023';
    END IF;
  END IF;
  INSERT INTO public.ofertare_grafic_coada (licitatie_id, cerut_de, mod, plafon_usd)
  VALUES (p_licitatie_id, v_uid, p_mod, coalesce(p_plafon_usd, 5))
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

-- rezervarea ÎNAINTEA apelului plătit (L22): poarta pe cerut_de la FIECARE apel, plafonul cererii (consumat + rezervat + apelul ≤ plafon), cheia per intenție
CREATE OR REPLACE FUNCTION public.ofertare_grafic_w_rezerva(p_secret text, p_coada_id bigint, p_preluare uuid, p_cheie uuid, p_suma numeric, p_model text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE c record; a record; v_id bigint;
BEGIN
  IF public.fn_ofertare_grafic_worker_ok(p_secret) IS NOT TRUE THEN RAISE EXCEPTION 'acces refuzat' USING ERRCODE = '42501'; END IF;
  IF p_cheie IS NULL OR p_preluare IS NULL OR p_suma IS NULL OR NOT (p_suma > 0 AND p_suma <= 2 AND p_suma = round(p_suma, 6))
     OR p_model IS NULL OR p_model !~ '^[a-z0-9][a-z0-9.-]{2,79}$' THEN
    RAISE EXCEPTION 'Graficul automat: rezervare invalidă (cheie, sumă între 0 și 2 $ cu cel mult 6 zecimale, model)' USING ERRCODE = '22023';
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

-- ─── 5. Postcondiții — înainte de COMMIT ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record;
BEGIN
  IF (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ofertare_grafic_coada'::regclass AND k.conname = 'ofertare_grafic_coada_plafon_ck'
        AND k.contype = 'c' AND k.convalidated
        AND pg_get_constraintdef(k.oid) = 'CHECK (((plafon_usd > (0)::numeric) AND (plafon_usd <= (5)::numeric)))') <> 1
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ofertare_grafic_apeluri'::regclass AND k.conname = 'ofertare_grafic_apeluri_rezervat_ck'
        AND k.contype = 'c' AND k.convalidated
        AND pg_get_constraintdef(k.oid) = 'CHECK (((rezervat_usd > (0)::numeric) AND (rezervat_usd <= (2)::numeric)))') <> 1 THEN
    RAISE EXCEPTION '20270215a: postconditie constrangeri de plafon (plafon_usd <= 5, rezervat_usd <= 2)';
  END IF;
  IF (SELECT pg_get_expr(d.adbin, d.adrelid) FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
       WHERE d.adrelid = 'public.ofertare_grafic_coada'::regclass AND a.attname = 'plafon_usd') IS DISTINCT FROM '5' THEN
    RAISE EXCEPTION '20270215a: postconditie implicitul plafon_usd (5)';
  END IF;
  -- cele două funcții: corpul livrat aici, definiția, DEFINER, cale, proprietar, drepturile EXACTE (neschimbate de CREATE OR REPLACE)
  FOR r IN SELECT * FROM (VALUES
      -- >>> AMPRENTE 20270215a (md5 al corpurilor de aici; pg_get_functiondef calculat pe PGlite; scripts/pglite/test_ofertare_grafic_plafon_local.mjs)
      ('public.ofertare_grafic_porneste(bigint,text,numeric)', '2831165d716167e9ce4f43a54e3fa2df', '143c8c10a135b97a177bf1bed7260bc7', 'authenticated:EXECUTE,postgres:EXECUTE'),
      ('public.ofertare_grafic_w_rezerva(text,bigint,uuid,uuid,numeric,text)', '43e240fc27306fc8390f68c54e52b9cf', 'c1de2c3cae9227efb1e456eab669f82a', 'anon:EXECUTE,postgres:EXECUTE')
      -- <<< AMPRENTE 20270215a
    ) v(f, corp_md5, def_md5, acl) LOOP
    IF to_regprocedure(r.f) IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(r.f) AND md5(replace(p.prosrc, chr(13), '')) = r.corp_md5
                        AND md5(replace(pg_get_functiondef(p.oid), chr(13), '')) = r.def_md5 AND p.prosecdef
                        AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                        AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                        AND (SELECT string_agg(pg_get_userbyid(e.grantee) || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END, ','
                                               ORDER BY pg_get_userbyid(e.grantee) COLLATE "C")
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e WHERE e.grantee <> 0) = r.acl) THEN
      RAISE EXCEPTION '20270215a: postconditie functie % (corp / definitie / DEFINER / cale / proprietar / drepturi)', r.f;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        AND (p.proname LIKE 'ofertare\_grafic\_%' OR p.proname LIKE 'fn\_ofertare\_grafic\_%' OR p.proname = 'fn_grafic_versiuni_ai_garda')) <> 14 THEN
    RAISE EXCEPTION '20270215a: postconditie inventar functii (14)';
  END IF;
  -- vecinii: celelalte constrângeri, coloanele (fără implicitul plafonului), politicile, triggerele, drepturile, celelalte 12 funcții = cele de dinainte
  IF (
    -- >>> VECINI 20270215a
    SELECT md5(coalesce((SELECT string_agg(c.relname || '.' || k.conname || ':' || k.contype::text || ':' || pg_get_constraintdef(k.oid) || ':' || k.convalidated::text, E'\n'
                                           ORDER BY c.relname, k.conname COLLATE "C")
                          FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri')
                           AND k.conname NOT IN ('ofertare_grafic_coada_plafon_ck', 'ofertare_grafic_apeluri_rezervat_ck')), '')
      || '#' || coalesce((SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':'
                                           || CASE WHEN c.relname = 'ofertare_grafic_coada' AND a.attname = 'plafon_usd' THEN 'PLAFON' ELSE coalesce(pg_get_expr(d.adbin, d.adrelid), '-') END,
                                           E'\n' ORDER BY c.relname, a.attnum)
                          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri')
                           AND a.attnum > 0 AND NOT a.attisdropped), '')
      || '#' || coalesce((SELECT string_agg(c.relname || ':' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                          || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname, p.polname COLLATE "C")
                          FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
                         WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri')), '')
      || '#' || coalesce((SELECT string_agg(c.relname || ':' || tg.tgname || ':' || tg.tgenabled::text || ':' || tg.tgfoid::regprocedure::text, ',' ORDER BY c.relname, tg.tgname COLLATE "C")
                          FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                         WHERE NOT tg.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri')), '-')
      || '#' || (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (
                    SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                      FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a), '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, ',' ORDER BY c.relname)
                   FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ofertare_grafic_coada', 'ofertare_grafic_apeluri'))
      || '#' || coalesce((SELECT string_agg(p.oid::regprocedure::text || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef::text || ':'
                                           || coalesce(array_to_string(p.proconfig, ';'), '-') || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce(p.proacl::text, '-'),
                                           E'\n' ORDER BY p.oid::regprocedure::text COLLATE "C")
                          FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                           AND (p.proname LIKE 'ofertare\_grafic\_%' OR p.proname LIKE 'fn\_ofertare\_grafic\_%' OR p.proname = 'fn_grafic_versiuni_ai_garda')
                           AND p.proname NOT IN ('ofertare_grafic_porneste', 'ofertare_grafic_w_rezerva')), ''))
    -- <<< VECINI 20270215a
    ) IS DISTINCT FROM current_setting('gazpet.grafic_plafon_vecini', true) THEN
    RAISE EXCEPTION '20270215a: postconditie vecini (constrangeri / coloane / politici / triggere / drepturi / celelalte functii ofertare_grafic_*)';
  END IF;
END $post$;
