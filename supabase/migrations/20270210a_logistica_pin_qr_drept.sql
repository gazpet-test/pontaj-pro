-- Version 20270210120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270210a_logistica_pin_qr_drept.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al runnerului
--   în aceeași tranzacție, migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă
--   (scripts/livrare_l15_manifest.sh --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai
--   runnerului): supabase/tests/20270210a_logistica_pin_qr_drept.l15.obiecte.tsv. Preview pe producție (doar citire, doar numărători):
--   supabase/tests/20270210a_logistica_pin_qr_drept_preview.sql. Proba locală: scripts/pglite/test_logistica_pin_qr_local.mjs.
-- LOCK-ul e scris STATIC, la nivelul de sus, pe o linie, în forma acceptată de runner; nimic dinamic.
-- Numărul: 20270210a (20270207a–20270209a sunt pe alte branch-uri: izometrie/pr6-subcontractor, financiar/contab-expert-import, wa/continuitate-bd).
-- 20270210a_logistica_pin_qr_drept — Logistica → „PIN-uri șoferi” (alimentări QR): un drept SEPARAT, minim, pentru PIN-urile QR ale șoferilor, fără
--   restul datelor personale. Decizia owner-ului (07.12.2026, varianta A). Azi PIN-ul se vede / se scrie doar de owner sau de contul cu
--   profiles.can_access_personal_data, care deschide TOATE datele personale (CNP, IBAN, adresă, telefon, email, observații HR).
-- Ce face:
--   (1) cheia de modul NOUĂ 'pin_qr_soferi' (rând în app_modules, ținta cheii străine din user_module_access). Fără punct și fără prefixul altui modul:
--       interfața tratează 'x.y' ca acces la modulul x (hasModuleAccess, potrivire pe prefix), deci 'logistica.qr_pin' ar deschide tot modulul Logistica
--       oricui primește doar dreptul PIN, iar o regulă din BD scrisă pe prefix (LIKE 'logistica.%', ca la 'executie.%' / 'ctc.%') l-ar lărgi la fel.
--       Tiparul 'santiere_creare' (20261222a): drept pe cont, în user_module_access, acordat de owner. show_on_homepage = false. Migrarea NU îl acordă.
--       Nivelul: viewer = vede PIN-urile; editor / admin = vede + setează / activează / dezactivează.
--   (2) public.fn_pin_qr_drept(p_scriere) — O SINGURĂ definiție a regulii (L19), pentru apelant (auth.uid(), L08): owner, SAU can_access_personal_data
--       (cei care văd PIN-ul azi, neschimbat), SAU cheia EXACTĂ 'pin_qr_soferi' cu nivelul cerut. Fără EXECUTE pentru clienți (o cheamă doar RPC-urile
--       și garda de mai jos, ca proprietarul).
--   (3) public.fn_pin_qr_lista() — DOAR id, nume, funcție, fișa activă, qr_pin, qr_pin_active, qr_pin_creat_la (fără CNP / IBAN / adresă / telefon /
--       email / observații / mărimi); angajații activi + cei INACTIVI care au încă PIN-ul activ (ca să poată fi dezactivat). Ordine stabilă pe id
--       (paginare keyset în ecran, plafonul PostgREST de 1000).
--   (4) public.fn_pin_qr_scrie(angajat, acțiune, pin, pin_citit, activ_citit) → jsonb: 'seteaza' (exact 6 cifre, devine activ, data = acum),
--       'activeaza' (PIN-ul existent; fișa trebuie să fie activă), 'dezactiveaza'. L01: rândul angajatului FOR UPDATE, apoi CAS pe valoarea citită
--       de ecran (PIN + activ; altfel PT409 = HTTP 409, refuz cert). Reluarea după un răspuns pierdut (L05): starea cerută există deja → nimic scris,
--       „schimbat”: false. Unicitatea între PIN-urile active = indexul (5), nu „insert-apoi-count”; încălcarea → 23505 cu mesaj clar.
--   (5) indexul UNIC parțial employees_qr_pin_activ_uq ON employees (qr_pin) WHERE qr_pin_active (L16: cheia = PIN-ul exact, pe rândurile cu PIN activ;
--       PIN NULL nu intră în conflict). Impus pe TOATE căile (L07): RPC, UPDATE direct al owner-ului / HR, orice edge. PREFLIGHT sub lock (L14): dacă
--       există deja PIN-uri active dublate, migrarea refuză cu NUMĂRUL lor (fără valori) — nu le schimbă (decizia omului, pe preview).
--   (6) garda existentă fn_employees_pii_write_guard (20261117a) primește O excepție îngustă, corpul de azi VERBATIM în rest (blocul „>>> 20270210a”):
--       un UPDATE trece fără regulile gărzii (date personale, „Modifică angajați”) DOAR dacă rulează din fn_pin_qr_scrie (marcajul
--       gazpet.pin_qr_scriere îl pune DOAR instrucțiunea STATICĂ `SET LOCAL` din corpul acelei funcții, imediat înaintea UPDATE-ului, și îl golește imediat
--       după; la orice eroare din blocul UPDATE-ului subtranzacția îl readuce; niciun client nu poate scrie GUC-uri prin API, iar poarta 0e ține
--       invariantul), DOAR dacă rândul nu se schimbă în afara celor 3 coloane PIN și DOAR pentru un cont cu dreptul PIN de scriere (reverificat în
--       gardă). Identitatea rămâne auth.uid(). r4 (07.12.2026, blocajul de pe clonă): marcajul NU mai stă în configurația funcției (clauza SET pe un
--       parametru gazpet.* cere superuser sau GRANT SET ON PARAMETER din PG15; rolul de livrare postgres nu e superuser → CREATE FUNCTION refuza 42501);
--       tiparul SET LOCAL static = 20261130l (gazpet.convocare_rezerva), aplicat de postgres NOSUPERUSER. Fără excepție, triggerul ar refuza RPC-ul pentru contul cu dreptul nou (rulează și sub SECURITY
--       DEFINER), dar și pentru HR-ul doar cu date personale (a doua regulă cere „Modifică angajați”). Triggerele, politicile și drepturile lui
--       employees NU se schimbă: contul cu dreptul PIN nu primește SELECT pe coloanele personale și nici UPDATE direct.
--   NOTĂ (decizie de confirmat la review): regula din cerere = owner SAU can_access_personal_data SAU cheia. Azi HR-ul doar cu date personale (fără
--       can_modify_employees) VEDE PIN-urile, iar ecranul îi arată „Set PIN”, dar BD-ul nu scrie (RLS: 0 rânduri, ecranul arăta fals „PIN setat”).
--       Cu RPC-ul, acest cont chiar scrie PIN-ul. Varianta strictă (scriere = owner SAU date personale + Modifică angajați SAU cheia) e o linie în
--       fn_pin_qr_drept; raportul o pune ca opțiune.
-- Ce NU face: nu acordă dreptul nimănui; nu schimbă fn_employees_personal / fn_employees_marimi / politicile / ACL-ul lui employees; nu atinge PIN-urile
--   existente (nici formatul celor de 4–5 cifre: rămân valabile, se pot activa / dezactiva; doar setarea unui PIN nou cere 6 cifre); fără jurnal nou
--   (nu există tiparul pentru UPDATE pe employees; „când” = qr_pin_creat_la — jurnalul „cine” e propus separat, în raport).
-- Lock-uri (L06): migrarea = LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE NOWAIT (CREATE INDEX cere SHARE; preflight-ul pe dubluri sub
--   lock; ocupat = 55P03, nimic schimbat), ÎNAINTEA verificărilor de stare, ținut până la COMMIT; apoi rândul nou din app_modules. RPC-ul = un singur
--   rând (angajatul) FOR UPDATE, apoi UPDATE pe el (indexul unic poate aștepta o scriere necomisă a aceluiași PIN, care nu așteaptă nimic de la noi).
-- IZO_PORTI: neatins — obiectele atinse sunt employees (indexul), fn_employees_pii_write_guard (corp), app_modules (un rând) și cele 3 funcții noi
--   fn_pin_qr_*; nimic izo_* / executie_* / storage; nicio funcție nu are SQL dinamic; corpurile nu numesc mutatori de cale.
-- Ordinea livrării: ACEASTĂ migrare → PR-ul de ecran (Logistica → PIN-uri șoferi prin RPC-uri). Ecranul înaintea BD-ului: PGRST202 / 42883 pe RPC →
--   ecranul folosește calea de azi (owner / date personale), iar contul fără niciun drept vede „PIN — fără drept”.
-- Revenire: supabase/revenire/20270210a_logistica_pin_qr_drept_ROLLBACK.sql (corpul 20261117a al gărzii VERBATIM; refuză dacă dreptul e acordat).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270210a_logistica_pin_qr_drept:' || txid_current() THEN
    RAISE EXCEPTION '20270210a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270210a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270210a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270210a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270210a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270122a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270210a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('auth.uid()') IS NULL OR to_regclass('public.employees') IS NULL OR to_regclass('public.profiles') IS NULL
     OR to_regclass('public.app_modules') IS NULL OR to_regclass('public.user_module_access') IS NULL THEN
    RAISE EXCEPTION '20270210a: lipsesc auth.uid() / employees / profiles / app_modules / user_module_access; nimic schimbat';
  END IF;
END $pre$;

-- ─── 0. Lock-ul, ÎNAINTEA verificărilor de stare (L14); static, pe o linie ────────────────────────────────────────────────────────────────────────
LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE NOWAIT;

-- ─── 1. Starea de dinainte, sub lock: obiectele noi lipsesc, coloanele / tipurile, garda 20261117a EXACTĂ cu triggerele ei, dublurile PIN ──────────
DO $stare$
DECLARE r record; v_tip text; v_are jsonb; v_rau text; v_dubluri bigint;
BEGIN
  RAISE NOTICE '20270210a: tabelul employees obtinut la % ms de la BEGIN (NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  -- reaplicare = refuz (orice supraîncărcare a numelor noi, cheia, indexul)
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_pin\_qr\_%')
     OR EXISTS (SELECT 1 FROM public.app_modules WHERE key = 'pin_qr_soferi')
     OR EXISTS (SELECT 1 FROM public.user_module_access WHERE module = 'pin_qr_soferi')
     OR to_regclass('public.employees_qr_pin_activ_uq') IS NOT NULL THEN
    RAISE EXCEPTION '20270210a: obiectele exista deja (reaplicare); nimic schimbat';
  END IF;
  -- coloanele citite / scrise, cu tipurile acceptate
  FOR r IN SELECT * FROM (VALUES
      ('employees', 'id', 'integer|bigint'), ('employees', 'name', 'text'), ('employees', 'functie', 'text'), ('employees', 'active', 'boolean'),
      ('employees', 'qr_pin', 'text'), ('employees', 'qr_pin_active', 'boolean'), ('employees', 'qr_pin_creat_la', 'timestamp with time zone'),
      ('profiles', 'id', 'uuid'), ('profiles', 'is_owner', 'boolean'), ('profiles', 'can_access_personal_data', 'boolean'),
      ('user_module_access', 'profile_id', 'uuid'), ('user_module_access', 'module', 'text|character varying'),
      ('user_module_access', 'access_level', 'text|character varying'),
      ('app_modules', 'key', 'text|character varying'), ('app_modules', 'parent_key', 'text|character varying'),
      ('app_modules', 'name', 'text|character varying'), ('app_modules', 'icon', 'text|character varying'),
      ('app_modules', 'description', 'text|character varying'), ('app_modules', 'is_active', 'boolean'),
      ('app_modules', 'show_on_homepage', 'boolean')
    ) v(t, c, tipuri) LOOP
    SELECT data_type INTO v_tip FROM information_schema.columns WHERE table_schema = 'public' AND table_name = r.t AND column_name = r.c;
    IF v_tip IS NULL OR NOT (v_tip = ANY (string_to_array(r.tipuri, '|'))) THEN
      RAISE EXCEPTION '20270210a: coloana %.% lipseste sau are alt tip (%; asteptat %); nimic schimbat', r.t, r.c, coalesce(v_tip, 'lipsa'), r.tipuri;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.employees'::regclass AND a.attname = 'qr_pin_active' AND a.attnotnull) THEN
    RAISE EXCEPTION '20270210a: employees.qr_pin_active nu e NOT NULL (indexul partial presupune true / false); nimic schimbat';
  END IF;
  -- garda 20261117a: detaliul APLICAT (corpul din supabase/migrations/20261117a_employees_pii.sql, verificat de proba PGlite), o singură semnătură
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_employees_pii_write_guard') <> 1 THEN
    RAISE EXCEPTION '20270210a: fn_employees_pii_write_guard lipseste sau are supraincarcari; nimic schimbat';
  END IF;
  SELECT jsonb_build_object(
           'tip', p.prokind::text, 'limbaj', l.lanname::text, 'definer', p.prosecdef::text, 'volatil', p.provolatile::text,
           'strict', p.proisstrict::text, 'leakproof', p.proleakproof::text, 'proprietar', pg_get_userbyid(p.proowner)::text,
           'config', coalesce(array_to_string(p.proconfig, '; '), '(mostenit)'), 'intoarce', coalesce(pg_get_function_result(p.oid), '-'),
           'acl', coalesce((SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                    SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                           || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                      FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '(niciun drept)'),
           'corp_md5', md5(replace(p.prosrc, chr(13), '')))
    INTO v_are
    FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure('public.fn_employees_pii_write_guard()');
  -- >>> STARE GARDA 20261117a
  SELECT string_agg(k || ': are ' || coalesce(v_are ->> k, 'LIPSESTE') || ', livrat ' || coalesce(x.livrat ->> k, 'LIPSESTE'), '; ' ORDER BY k COLLATE "C")
    INTO v_rau
    FROM (SELECT jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false',
                                    'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE',
                                    'corp_md5', '8c75a84f69b4386a6690b54d596f84b4') AS livrat) x,
         LATERAL (SELECT jsonb_object_keys(v_are) AS k UNION SELECT jsonb_object_keys(x.livrat)) c
   WHERE (v_are ->> k) IS DISTINCT FROM (x.livrat ->> k);
  -- <<< STARE GARDA 20261117a
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270210a: garda fn_employees_pii_write_guard nu e cea din 20261117a: %; nimic schimbat', v_rau;
  END IF;
  -- >>> TRIGGERE GARDA 20261117a (același bloc în postcondiții și în revenire)
  -- EXACT cele 2 triggere din 20261117a care cheamă garda: nume, tabel, moment + evenimente (tgtype), active ('O'), fără WHEN / constrângere / amânare,
  -- argumentele exacte ('addressed' / niciunul) și coloanele UPDATE OF exacte (după nume); niciun alt trigger nu cheamă garda
  IF (SELECT count(*) FROM pg_trigger t WHERE t.tgfoid = to_regprocedure('public.fn_employees_pii_write_guard()')) <> 2
     OR (SELECT count(*) FROM pg_trigger t
          WHERE t.tgrelid = 'public.employees'::regclass AND t.tgfoid = to_regprocedure('public.fn_employees_pii_write_guard()') AND NOT t.tgisinternal
            AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgconstraint = 0 AND NOT t.tgdeferrable AND NOT t.tginitdeferred
            AND ((t.tgname = 'trg_employees_zz_pii_write_personal' AND t.tgtype = 19 AND t.tgnargs = 1 AND encode(t.tgargs, 'hex') = '61646472657373656400'
                  AND ARRAY(SELECT a.attname::text COLLATE "C" FROM unnest(t.tgattr::int2[]) k JOIN pg_attribute a ON a.attrelid = t.tgrelid AND a.attnum = k ORDER BY 1)
                      = ARRAY['adresa', 'cnp', 'data_nasterii', 'email', 'iban', 'observatii_hr', 'qr_pin', 'qr_pin_active', 'qr_pin_creat_la', 'telefon']
                  AND cardinality(t.tgattr::int2[]) = 10)
              OR (t.tgname = 'trg_employees_zz_pii_write' AND t.tgtype = 23 AND t.tgnargs = 0 AND cardinality(t.tgattr::int2[]) = 0))) <> 2 THEN
    RAISE EXCEPTION '20270210a: triggerele garzii de date personale nu sunt exact cele din 20261117a; nimic schimbat';
  END IF;
  -- <<< TRIGGERE GARDA 20261117a
  -- marcajul de proveniență gazpet.pin_qr_scriere: înainte de migrare NIMIC nu îl pune sau citește (nicio funcție din nicio schemă, prin corp sau
  -- configurație; corpul = prosrc + corpul SQL standard deparsat (RETURN … / BEGIN ATOMIC, din prosqlbody, ca poarta 0e); nicio setare persistentă de
  -- rol / bază) — după migrare, postcondițiile cer EXACT RPC-ul (SET LOCAL static în corp, nicio configurație) și garda (citirea)
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE coalesce(p.prosrc, '') || ' ' || coalesce(pg_get_function_sqlbody(p.oid), '') ILIKE '%pin\_qr\_scriere%'
                                         OR array_to_string(p.proconfig, ' ') ILIKE '%pin\_qr\_scriere%')
     OR EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE c ILIKE '%pin\_qr\_scriere%') THEN
    RAISE EXCEPTION '20270210a: marcajul gazpet.pin_qr_scriere e deja folosit (functie / setare de rol); nimic schimbat';
  END IF;
  -- PREFLIGHT (L14), sub lock: PIN-uri active dublate = refuz, cu numărul lor (fără valori); decizia e a omului, pe preview
  SELECT count(*) INTO v_dubluri FROM (SELECT e.qr_pin FROM public.employees e WHERE e.qr_pin_active AND e.qr_pin IS NOT NULL
                                        GROUP BY e.qr_pin HAVING count(*) > 1) d;
  IF v_dubluri > 0 THEN
    RAISE EXCEPTION '20270210a: DUBLURI_PIN: % PIN-uri active sunt folosite de mai multi angajati; indexul unic nu se poate crea (preview: supabase/tests/20270210a_logistica_pin_qr_drept_preview.sql); nimic schimbat', v_dubluri;
  END IF;
  RAISE NOTICE '20270210a: starea de pornire OK (garda 20261117a exacta, fara dubluri PIN active)';
END $stare$;

-- ─── 2. Cheia de modul (catalog; NU acordă nimic) ────────────────────────────────────────────────────────────────────────────────────────────────
INSERT INTO public.app_modules (key, parent_key, name, icon, description, is_active, show_on_homepage)
VALUES ('pin_qr_soferi', NULL, 'PIN-uri QR șoferi', '🔑',
        'Logistica → QR & Reconciliere → PIN-uri șoferi: vede (viewer) sau setează / activează / dezactivează (editor / admin) PIN-urile QR. Fără alte date personale. 20270210a.',
        true, false);

-- ─── 3. Regula dreptului: O SINGURĂ definiție (L19), pentru apelant (L08) ───────────────────────────────────────────────────────────────────────
CREATE FUNCTION public.fn_pin_qr_drept(p_scriere boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND (p.is_owner IS TRUE OR p.can_access_personal_data IS TRUE))
    OR EXISTS (SELECT 1 FROM public.user_module_access u
                WHERE u.profile_id = auth.uid() AND u.module = 'pin_qr_soferi'
                  AND (u.access_level IN ('editor', 'admin') OR (p_scriere IS FALSE AND u.access_level = 'viewer'))))
$f$;
REVOKE ALL ON FUNCTION public.fn_pin_qr_drept(boolean) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_pin_qr_drept(boolean) IS 'Dreptul apelantului (auth.uid()) pe PIN-urile QR: owner, date personale sau cheia pin_qr_soferi (viewer = citire; editor / admin = și scriere). Internă: fără EXECUTE pentru clienți. 20270210a.';

-- ─── 4. Garda de date personale: corpul 20261117a VERBATIM + excepția PIN (blocul marcat) ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fn_employees_pii_write_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $epi_write_guard$
DECLARE personal boolean;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  personal := EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=auth.uid() AND (p.is_owner IS TRUE OR p.can_access_personal_data IS TRUE));
  -- >>> 20270210a: excepția PIN QR. DOAR un UPDATE care rulează din RPC-ul fn_pin_qr_scrie: marcajul gazpet.pin_qr_scriere îl pune doar el, static,
  --     în jurul UPDATE-ului său, și îl golește imediat după; DOAR dacă rândul nu se schimbă în afara celor 3 coloane PIN și DOAR pentru un cont cu dreptul PIN de scriere.
  --     Atunci regulile de mai jos (date personale, Modifică angajați) nu se mai aplică acestui UPDATE. Orice altă cale, coloană sau cont = ele, neschimbate.
  IF TG_OP = 'UPDATE' AND current_setting('gazpet.pin_qr_scriere', true) IS NOT DISTINCT FROM 'fn_pin_qr_scrie'
     AND (to_jsonb(NEW) - ARRAY['qr_pin','qr_pin_active','qr_pin_creat_la']) IS NOT DISTINCT FROM (to_jsonb(OLD) - ARRAY['qr_pin','qr_pin_active','qr_pin_creat_la'])
     AND public.fn_pin_qr_drept(true) THEN
    RETURN NEW;
  END IF;
  -- <<< 20270210a
  IF TG_OP='INSERT' THEN
    -- false implicit/explicit ramane exceptia aprobata la INSERT.
    IF (NEW.cnp IS NOT NULL OR NEW.iban IS NOT NULL OR NEW.adresa IS NOT NULL OR NEW.data_nasterii IS NOT NULL OR NEW.telefon IS NOT NULL OR NEW.email IS NOT NULL OR NEW.observatii_hr IS NOT NULL OR NEW.qr_pin IS NOT NULL OR NEW.qr_pin_active IS TRUE OR NEW.qr_pin_creat_la IS NOT NULL) AND NOT personal THEN
      RAISE EXCEPTION 'Acces refuzat la modificarea datelor personale ale angajatului' USING ERRCODE='42501';
    END IF;
  ELSIF TG_NARGS>0 THEN
    -- Refuz independent de valoarea veche sau noua: inchide oracolul PIN/CNP/IBAN.
    IF NOT personal THEN RAISE EXCEPTION 'Acces refuzat la modificarea datelor personale ale angajatului' USING ERRCODE='42501'; END IF;
  ELSE
    IF ROW(NEW.cnp,NEW.iban,NEW.adresa,NEW.data_nasterii,NEW.telefon,NEW.email,NEW.observatii_hr,NEW.qr_pin,NEW.qr_pin_active,NEW.qr_pin_creat_la) IS DISTINCT FROM ROW(OLD.cnp,OLD.iban,OLD.adresa,OLD.data_nasterii,OLD.telefon,OLD.email,OLD.observatii_hr,OLD.qr_pin,OLD.qr_pin_active,OLD.qr_pin_creat_la) AND NOT personal THEN
      RAISE EXCEPTION 'Acces refuzat la modificarea datelor personale ale angajatului' USING ERRCODE='42501';
    END IF;
    -- RLS Magazie permite numai marimi; nu extinde scrierea publica pentru gestionari.
    IF NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=auth.uid()
      AND (p.is_owner IS TRUE OR p.can_modify_employees IS TRUE))
      AND (to_jsonb(NEW)-ARRAY['marime_incaltaminte','marime_imbracaminte'])
        IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['marime_incaltaminte','marime_imbracaminte']) THEN
      RAISE EXCEPTION 'Acces refuzat la modificarea datelor personale ale angajatului' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN NEW;
END $epi_write_guard$;

-- ─── 5. Unicitatea PIN-urilor active (L16), pe toate căile (L07); preflight-ul de mai sus a dovedit zero dubluri, sub lock ───────────────────────
CREATE UNIQUE INDEX employees_qr_pin_activ_uq ON public.employees USING btree (qr_pin) WHERE qr_pin_active;

-- ─── 6. Lista PIN-urilor: DOAR coloanele PIN (+ id / nume / funcție / fișa activă, deja publice) ────────────────────────────────────────────────
CREATE FUNCTION public.fn_pin_qr_lista()
RETURNS TABLE (id bigint, name text, functie text, activ boolean, qr_pin text, qr_pin_active boolean, qr_pin_creat_la timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF NOT public.fn_pin_qr_drept(false) THEN
    RAISE EXCEPTION 'PIN-uri QR: contul nu are dreptul de a vedea PIN-urile șoferilor' USING ERRCODE = '42501';
  END IF;
  -- activi + inactivi cu PIN-ul încă activ (de dezactivat); ordinea stabilă pe id pentru paginarea keyset din ecran
  RETURN QUERY SELECT e.id::bigint, e.name, e.functie, e.active IS TRUE, e.qr_pin, e.qr_pin_active, e.qr_pin_creat_la
    FROM public.employees e WHERE e.active IS TRUE OR e.qr_pin_active IS TRUE ORDER BY e.id;
END $f$;
REVOKE ALL ON FUNCTION public.fn_pin_qr_lista() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_pin_qr_lista() TO authenticated;
COMMENT ON FUNCTION public.fn_pin_qr_lista() IS 'PIN-urile QR ale șoferilor (id, nume, funcție, fișa activă, qr_pin, qr_pin_active, qr_pin_creat_la) pentru apelantul cu dreptul PIN; fără alte date personale. 20270210a.';

-- ─── 7. Scrierea PIN-ului: dreptul → validarea → rândul FOR UPDATE → reluare / CAS → UPDATE (indexul unic) ───────────────────────────────────────
-- Ordinea lock-urilor (L06): rândul angajatului FOR UPDATE, apoi UPDATE pe același rând (intrarea în indexul unic). Un singur rând, un singur tabel.
-- Marcajul gazpet.pin_qr_scriere: `SET LOCAL` STATIC în corp, DOAR în blocul UPDATE-ului (pus imediat înainte, golit imediat după; o eroare în bloc
-- anulează subtranzacția, deci și marcajul); NU în configurația funcției (clauza SET pe gazpet.* cere superuser din PG15). Garda de date personale
-- îl citește ca proveniență, nu ca identitate (identitatea = auth.uid(), reverificată acolo prin fn_pin_qr_drept).
CREATE FUNCTION public.fn_pin_qr_scrie(p_employee_id bigint, p_actiune text, p_pin text, p_pin_citit text, p_activ_citit boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_e record; v_pin text; v_activ boolean; v_rez record; v_constr text;
BEGIN
  IF NOT public.fn_pin_qr_drept(true) THEN
    RAISE EXCEPTION 'PIN-uri QR: contul nu are dreptul de a seta PIN-urile șoferilor' USING ERRCODE = '42501';
  END IF;
  IF p_actiune IS NULL OR p_actiune NOT IN ('seteaza', 'activeaza', 'dezactiveaza') THEN
    RAISE EXCEPTION 'PIN-uri QR: acțiune necunoscută (seteaza / activeaza / dezactiveaza)' USING ERRCODE = '22023';
  END IF;
  IF p_actiune = 'seteaza' THEN
    IF p_pin IS NULL OR p_pin !~ '^[0-9]{6}$' THEN
      RAISE EXCEPTION 'PIN-uri QR: PIN-ul are exact 6 cifre' USING ERRCODE = '22023';
    END IF;
  ELSIF p_pin IS NOT NULL THEN
    RAISE EXCEPTION 'PIN-uri QR: PIN-ul se trimite doar la setare' USING ERRCODE = '22023';
  END IF;
  IF p_employee_id IS NULL OR p_activ_citit IS NULL THEN
    RAISE EXCEPTION 'PIN-uri QR: lipsesc angajatul sau starea citită' USING ERRCODE = '22023';
  END IF;
  SELECT e.id, e.active, e.qr_pin, e.qr_pin_active, e.qr_pin_creat_la INTO v_e FROM public.employees e WHERE e.id = p_employee_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PIN-uri QR: angajatul nu există' USING ERRCODE = 'P0002';
  END IF;
  v_pin := CASE WHEN p_actiune = 'seteaza' THEN p_pin ELSE v_e.qr_pin END;
  v_activ := p_actiune <> 'dezactiveaza';
  -- reluare (L05: răspunsul unui apel anterior pierdut): starea cerută există deja → nimic scris
  IF v_e.qr_pin IS NOT DISTINCT FROM v_pin AND v_e.qr_pin_active IS NOT DISTINCT FROM v_activ THEN
    RETURN jsonb_build_object('id', v_e.id, 'schimbat', false, 'qr_pin_active', v_e.qr_pin_active, 'qr_pin_creat_la', v_e.qr_pin_creat_la);
  END IF;
  -- CAS pe valoarea citită de ecran (L01): altă valoare = refuz cert (HTTP 409), ecranul reîncarcă
  IF v_e.qr_pin IS DISTINCT FROM p_pin_citit OR v_e.qr_pin_active IS DISTINCT FROM p_activ_citit THEN
    RAISE EXCEPTION 'PIN-uri QR: PIN-ul angajatului s-a schimbat între timp; reîncarcă lista' USING ERRCODE = 'PT409';
  END IF;
  IF v_activ AND v_e.active IS NOT TRUE THEN
    RAISE EXCEPTION 'PIN-uri QR: fișa angajatului e inactivă; PIN-ul se poate doar dezactiva' USING ERRCODE = '22023';
  END IF;
  IF p_actiune = 'activeaza' AND v_e.qr_pin IS NULL THEN
    RAISE EXCEPTION 'PIN-uri QR: angajatul nu are PIN; setează unul' USING ERRCODE = '22023';
  END IF;
  BEGIN
    -- marcajul de proveniență: DOAR pe durata acestui UPDATE (garda îl citește); golit imediat după; la eroare, anularea blocului îl readuce
    SET LOCAL gazpet.pin_qr_scriere = 'fn_pin_qr_scrie';
    UPDATE public.employees e
       SET qr_pin = v_pin, qr_pin_active = v_activ,
           qr_pin_creat_la = CASE WHEN p_actiune = 'seteaza' THEN now() ELSE e.qr_pin_creat_la END
     WHERE e.id = v_e.id
    RETURNING e.qr_pin_active, e.qr_pin_creat_la INTO v_rez;
    SET LOCAL gazpet.pin_qr_scriere = '';
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constr = CONSTRAINT_NAME;
    IF v_constr = 'employees_qr_pin_activ_uq' THEN
      RAISE EXCEPTION 'PIN-uri QR: PIN-ul e deja folosit de alt angajat (PIN activ); alege altul' USING ERRCODE = '23505';
    END IF;
    RAISE;
  END;
  RETURN jsonb_build_object('id', v_e.id, 'schimbat', true, 'qr_pin_active', v_rez.qr_pin_active, 'qr_pin_creat_la', v_rez.qr_pin_creat_la);
END $f$;
REVOKE ALL ON FUNCTION public.fn_pin_qr_scrie(bigint, text, text, text, boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_pin_qr_scrie(bigint, text, text, text, boolean) TO authenticated;
COMMENT ON FUNCTION public.fn_pin_qr_scrie(bigint, text, text, text, boolean) IS 'Setează (6 cifre) / activează / dezactivează PIN-ul QR al unui angajat, cu CAS pe valoarea citită; apelantul cu dreptul PIN de scriere (auth.uid()). 20270210a.';

-- ─── 8. Postcondiții ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_alt text;
BEGIN
  -- funcțiile noi: limbaj, DEFINER, volatilitate, configurația exactă, proprietar, EXECUTE (doar authenticated pe cele două RPC-uri; nimeni pe regulă)
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_pin_qr_drept(boolean)', 'sql', 's', ARRAY['search_path=public, pg_temp'], false),
      ('public.fn_pin_qr_lista()', 'plpgsql', 's', ARRAY['search_path=public, pg_temp'], true),
      ('public.fn_pin_qr_scrie(bigint, text, text, text, boolean)', 'plpgsql', 'v', ARRAY['search_path=public, pg_temp'], true)
    ) v(semn, limbaj, vol, cfg, auth_exec) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                    WHERE p.oid = to_regprocedure(r.semn) AND l.lanname = r.limbaj AND p.prosecdef AND p.provolatile::text = r.vol
                      AND p.proconfig IS NOT DISTINCT FROM r.cfg AND pg_get_userbyid(p.proowner) = 'postgres'
                      AND has_function_privilege('authenticated', p.oid, 'EXECUTE') = r.auth_exec
                      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)) THEN
      RAISE EXCEPTION '20270210a post: functia % (limbaj / definer / volatilitate / configuratie / owner / EXECUTE)', r.semn;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_pin\_qr\_%') <> 3 THEN
    RAISE EXCEPTION '20270210a post: altfel decat cele 3 functii fn_pin_qr_';
  END IF;
  -- garda: aceleași proprietăți și drepturi ca în 20261117a (CREATE OR REPLACE le păstrează), doar corpul nou; triggerele neschimbate
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                  WHERE p.oid = to_regprocedure('public.fn_employees_pii_write_guard()') AND l.lanname = 'plpgsql' AND p.prosecdef AND p.provolatile = 'v'
                    AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                    AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE') AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
                    AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                    -- >>> AMPRENTA-CORP garda noua
                    AND md5(replace(p.prosrc, chr(13), '')) = '14702863e9e216715ab9b18ae2cf17de'
                    -- <<< AMPRENTA-CORP garda noua
                 ) THEN
    RAISE EXCEPTION '20270210a post: garda fn_employees_pii_write_guard (corp / proprietati / drepturi)';
  END IF;
  -- >>> TRIGGERE GARDA 20261117a (același bloc în verificarea de stare și în revenire)
  -- EXACT cele 2 triggere din 20261117a care cheamă garda: nume, tabel, moment + evenimente (tgtype), active ('O'), fără WHEN / constrângere / amânare,
  -- argumentele exacte ('addressed' / niciunul) și coloanele UPDATE OF exacte (după nume); niciun alt trigger nu cheamă garda
  IF (SELECT count(*) FROM pg_trigger t WHERE t.tgfoid = to_regprocedure('public.fn_employees_pii_write_guard()')) <> 2
     OR (SELECT count(*) FROM pg_trigger t
          WHERE t.tgrelid = 'public.employees'::regclass AND t.tgfoid = to_regprocedure('public.fn_employees_pii_write_guard()') AND NOT t.tgisinternal
            AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgconstraint = 0 AND NOT t.tgdeferrable AND NOT t.tginitdeferred
            AND ((t.tgname = 'trg_employees_zz_pii_write_personal' AND t.tgtype = 19 AND t.tgnargs = 1 AND encode(t.tgargs, 'hex') = '61646472657373656400'
                  AND ARRAY(SELECT a.attname::text COLLATE "C" FROM unnest(t.tgattr::int2[]) k JOIN pg_attribute a ON a.attrelid = t.tgrelid AND a.attnum = k ORDER BY 1)
                      = ARRAY['adresa', 'cnp', 'data_nasterii', 'email', 'iban', 'observatii_hr', 'qr_pin', 'qr_pin_active', 'qr_pin_creat_la', 'telefon']
                  AND cardinality(t.tgattr::int2[]) = 10)
              OR (t.tgname = 'trg_employees_zz_pii_write' AND t.tgtype = 23 AND t.tgnargs = 0 AND cardinality(t.tgattr::int2[]) = 0))) <> 2 THEN
    RAISE EXCEPTION '20270210a: triggerele garzii de date personale nu sunt exact cele din 20261117a; nimic schimbat';
  END IF;
  -- <<< TRIGGERE GARDA 20261117a
  -- marcajul de proveniență: EXACT RPC-ul de scriere îl pune (SET LOCAL static în corp, corpul exact de mai jos) și EXACT garda îl citește (corpul);
  -- nicio altă funcție, din nicio schemă, nicio configurație de funcție și nicio setare persistentă de rol / bază (altfel o sesiune ar avea marcajul fără RPC)
  IF (SELECT array_agg(p.oid::regprocedure::text ORDER BY p.oid::regprocedure::text) FROM pg_proc p
       WHERE coalesce(p.prosrc, '') || ' ' || coalesce(pg_get_function_sqlbody(p.oid), '') ILIKE '%pin\_qr\_scriere%')
       IS DISTINCT FROM ARRAY['fn_employees_pii_write_guard()', 'fn_pin_qr_scrie(bigint,text,text,text,boolean)']
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE array_to_string(p.proconfig, ' ') ILIKE '%pin\_qr\_scriere%')
     OR EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE c ILIKE '%pin\_qr\_scriere%')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_pin_qr_scrie(bigint, text, text, text, boolean)')
                      -- >>> AMPRENTA-CORP scriere
                      AND md5(replace(p.prosrc, chr(13), '')) = '0d05a29f1011e67b85ef9f00d11a9e71'
                      -- <<< AMPRENTA-CORP scriere
                   ) THEN
    RAISE EXCEPTION '20270210a post: marcajul gazpet.pin_qr_scriere e pus / citit si in afara RPC-ului de scriere si a garzii (sau corpul RPC-ului nu e cel revizuit)';
  END IF;
  -- indexul: unic, valid, exact definiția revizuită
  IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = to_regclass('public.employees_qr_pin_activ_uq') AND i.indisunique AND i.indisvalid
                   AND i.indrelid = 'public.employees'::regclass
                   AND pg_get_indexdef(i.indexrelid) = 'CREATE UNIQUE INDEX employees_qr_pin_activ_uq ON public.employees USING btree (qr_pin) WHERE qr_pin_active') THEN
    RAISE EXCEPTION '20270210a post: indexul employees_qr_pin_activ_uq';
  END IF;
  -- cheia de modul: exact rândul scris; migrarea NU acordă dreptul nimănui
  IF (SELECT count(*) FROM public.app_modules WHERE key = 'pin_qr_soferi') <> 1
     OR NOT EXISTS (SELECT 1 FROM public.app_modules WHERE key = 'pin_qr_soferi'
                      -- >>> RAND CHEIE 20270210a (același text în INSERT-ul de mai sus și în revenire)
                      AND parent_key IS NULL AND name = 'PIN-uri QR șoferi' AND icon = '🔑' AND is_active AND NOT show_on_homepage
                      AND description = 'Logistica → QR & Reconciliere → PIN-uri șoferi: vede (viewer) sau setează / activează / dezactivează (editor / admin) PIN-urile QR. Fără alte date personale. 20270210a.'
                      -- <<< RAND CHEIE 20270210a
                   )
     OR EXISTS (SELECT 1 FROM public.user_module_access WHERE module = 'pin_qr_soferi') THEN
    RAISE EXCEPTION '20270210a post: cheia de modul pin_qr_soferi (sau dreptul apare acordat)';
  END IF;
  -- funcțiile noi și garda cheamă DOAR auth.uid() și fn_pin_qr_drept (în afara pg_catalog); fără SQL dinamic, fără mutatori de cale în corpuri
  SELECT string_agg(DISTINCT p.proname || ' -> ' || p2.oid::regprocedure::text, ', ') INTO v_alt
    FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc, '([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*\(', 'g') w
    JOIN pg_proc p2 ON lower(p2.proname) = lower(w[1]) AND p2.oid <> p.oid
   WHERE p.oid IN (to_regprocedure('public.fn_pin_qr_drept(boolean)'), to_regprocedure('public.fn_pin_qr_lista()'),
                   to_regprocedure('public.fn_pin_qr_scrie(bigint, text, text, text, boolean)'), to_regprocedure('public.fn_employees_pii_write_guard()'))
     AND p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
     AND p2.oid NOT IN ('auth.uid()'::regprocedure, 'public.fn_pin_qr_drept(boolean)'::regprocedure);
  IF v_alt IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p
                 WHERE p.oid IN (to_regprocedure('public.fn_pin_qr_drept(boolean)'), to_regprocedure('public.fn_pin_qr_lista()'),
                                 to_regprocedure('public.fn_pin_qr_scrie(bigint, text, text, text, boolean)'), to_regprocedure('public.fn_employees_pii_write_guard()'))
                   AND p.prosrc ~* '(\mexecute\M|set_config|search_path)') THEN
    RAISE EXCEPTION '20270210a post: functiile cheama in afara lantului revizuit sau au SQL dinamic / mutatori: %', coalesce(v_alt, 'EXECUTE / set_config / search_path');
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270210a_logistica_pin_qr_drept:' || txid_current() THEN
    RAISE EXCEPTION '20270210a: garda final invalida';
  END IF;
  RAISE NOTICE '20270210a: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
