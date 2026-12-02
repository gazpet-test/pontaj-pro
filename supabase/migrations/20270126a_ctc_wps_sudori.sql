-- Version 20270126120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270126a_ctc_wps_sudori.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al runnerului în aceeași
--   tranzacție, migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă (scripts/livrare_l15_manifest.sh
--   --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai runnerului):
--   supabase/tests/20270126a_ctc_wps_sudori.l15.obiecte.tsv. Preview pe producție (doar citire): supabase/tests/20270126a_ctc_wps_sudori_preview.sql.
--   Dry-run pe clonă după aplicare (ROLLBACK): supabase/tests/20270126a_ctc_wps_sudori_dryrun.sql. Proba locală: scripts/pglite/test_ctc_wps_sudori_local.mjs.
-- 20270126a_ctc_wps_sudori — CTC S9a: WPS / WPQR, poansoanele, sudorii pe execuție cu verificarea autorizației la data execuției, semnatarii pe rol + perioadă
--   (docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md v1.3 §1 D1 / D5 / D14 / D15, §4 rândul S9a, §5 regula comună; contractul și deciziile owner-ului din
--   02.12.2026 „A peste tot”: docs/ctc/S9A_WPS_SUDORI.md §4). Vine DUPĂ S0a (20270122a) și S0b (20270123a), ambele aplicate pe producție, și le cere în $pre$.
-- Ce face:
--   1. PROCEDURILE DE SUDARE ale FIRMEI (decizia 1: comune tuturor proiectelor; legătura cu proiectul = sudurile care le folosesc): ctc_proceduri_sudare
--      (WPS / WPQR: număr, revizie, emitere, valabilitate sau „fără expirare”, domeniul ENUMERAT — procedee ISO 4063, grupe de material ISO/TR 15608,
--      grosime și diametru min–max, poziții ISO 6947, tip de îmbinare; o valoare lipsă = „necunoscut”, nu „orice” — scanul în ctc-documente sub
--      proceduri/<id>/; retragere cu motiv, fără ștergere) + ctc_wps_wpqr (WPS-ul → WPQR-urile pe care se sprijină; tipurile impuse de FK-uri compuse).
--   2. POANSOANELE (decizia 2): registrul firmei ctc_poansoane — cod personal, titular (angajat SAU personal extern), perioadă de_la / pana_la; un cod are
--      cel mult un titular pe zi (suprapunerea = 23505, verificată de gardă sub lock-ul consultativ al codului). Celula din schemă se desface cu
--      fn_ctc_poansoane_parseaza (separatoare „/”, „,”, „+”, spațiu); ce nu se poate desface = necunoscut, cu textul brut păstrat (în izo_suduri).
--   3. DOMENIUL AUTORIZAȚIEI (decizia 4): ctc_autorizatii_domeniu — CTC confirmă de pe scan procesul, grosimea și diametrul fiecărei autorizații de
--      sudor din HR (referință la hr_autorizatii.id, fără FK: HR nu primește nimic); corectura = versiune nouă cu motiv (CAS pe versiune). Fără confirmare =
--      verificarea dă „necunoscut”.
--   4. EXECUȚIILE ȘI SUDORII (deciziile 3 + 5): ctc_sudura_executii — sudura canonică (izo_suduri.id, fără FK: porțile Izometriei) + numărul remedierii
--      (0 = inițială, 1 = R, 2 = R2 …), data execuției completată de CTC (NULL = necunoscut), procedura aleasă (WPS / WPQR); procesul / grosimea /
--      diametrul vin din procedură, iar CTC le poate corecta pe execuție (versiune + motiv, istoric în ctc_sudare_istoric). ctc_sudura_sudori — sudorii
--      execuției (angajat / extern), autorizația folosită, poansonul din registru dacă legătura vine din el; retragere cu motiv.
--   5. VERIFICAREA la data execuției (regula comună §5: trecut / neconcordanta / necunoscut, cu motive; nu blochează nimic): fn_ctc_sudori_verificare.
--      Propunerea din poanson (doar citire, CTC confirmă prin RPC): fn_ctc_sudori_propune.
--   6. SEMNATARII PE ROL + PERIOADĂ (D5; deciziile 6 + 7): rte / rts / sef_santier din hr_decizii (tipurile RTE + RTE_MEC / RTS / SEF_SANTIER, pe
--      proiect; sfârșitul unei decizii înlocuite / revocate = data efectului celei care o înlocuiește − 1 zi), ctc din rubrica ctc_responsabili (S2b) pe
--      TOATE proiectele, fără decizie HR; diriginte / proiectant / isc / examinator_vt / controlor / subcontractor = „fără sursă în ERP” (necunoscut).
--      O singură definiție internă (fn_ctc_titulari_perioade_interne / fn_ctc_titulari_interne), citită de fn_ctc_titulari, fn_ctc_semnatari_perioade,
--      fn_ctc_semnatari_verifica și de garda nouă pe ctc_registru_semnaturi (S0b): la o bifă pe rte / rts / sef_santier, hr_decizie_id = decizia
--      semnatarului valabilă sigur la data semnării (una singură), altfel NULL (= necunoscut, fără refuz). CHECK-ul S0b „hr_decizie_id IS NULL” se
--      înlocuiește cu „NULL sau angajat pe un rol cu decizie HR”; corpurile RPC-urilor S0b rămân neatinse.
-- Dreptul: citirea = fn_ctc_drept(false) (S0a: owner / modulul ctc / ctc.*), scrierea = fn_ctc_drept(true) (editor / admin); pe datele unui proiect
--   (execuții, sudori, propuneri, semnatari) și accesul pe proiect al Execuției fn_executie_proiect_permis(proiect, false) (L09). Refuz generic 42501.
--   Clienții (authenticated) doar CITESC tabelele noi (RLS); scrierile trec prin RPC-uri SECURITY DEFINER (proprietar postgres, search_path fix,
--   EXECUTE doar authenticated, cheie de intenție UUID per acțiune — L04 / L05); anon / service_role: nimic. Proveniența o scriu gărzile BEFORE din
--   auth.uid() (L08). Fără DELETE / TRUNCATE (retrageri / versiuni). Datele personale ale sudorilor NU intră în tabelele CTC: doar referințe (employees.id,
--   hr_personal_extern.id, hr_autorizatii.id); numele le dau funcțiile de citire (ca 20261222b).
-- Lock-uri (L01 / L06): cheia intenției (INSERT … ON CONFLICT, înaintea oricărui lock) → lock-ul consultativ al obiectului (codul poansonului /
--   sudura / autorizația) → rândul părinte FOR UPDATE / FOR KEY SHARE → rândurile copil. Migrarea: ACCESS EXCLUSIVE pe ctc_registru_semnaturi (CHECK +
--   trigger), NOWAIT, bugetul de 1 s de la prima încercare; ocupat = 55P03, nimic schimbat.
-- Date: nicio dată existentă nu e schimbată (rândurile existente din ctc_registru_semnaturi au hr_decizie_id NULL și trec noul CHECK).
-- Porțile Izometriei: funcțiile noi CITESC izo_suduri ca proprietar (DEFINER) și nu cheamă nimic fn_izo_; nimic nu se creează / schimbă pe obiecte izo_*.
--   Ritualul docs/izometrie/PORTI_REGULA.md: PRE (porțile verzi) în $pre$, ștampilele calculate + POST în $post$ (amprentele nu se schimbă, deci
--   ștampilele recalculate ies identice).
-- Ordinea livrării: (1) această migrare, (2) merge PR-ului de ecran (filele „WPS și sudori” și „Semnatari”). Ecranul înaintea BD-ului arată „încă
--   neactiv” (42P01 / PGRST202), fără scrieri. Revenire: supabase/revenire/20270126a_ctc_wps_sudori_ROLLBACK.sql (refuză cu date în tabelele noi sau cu
--   hr_decizie_id completat în registru).
-- Funcțiile fn_ctc_ STRĂINE (existente, neatinse) sunt EXACT 49, după nume: autorizațiile (5), rubrica S2b (2), scheletul S0a (21), registrul S0b (21);
--   lista v_straine (aceeași în $pre$, $post$ și în revenire); orice altă fn_ctc_% = refuz în $pre$.
DO $pre$
DECLARE v_plafon text; r record; v_tip text; v_necunoscute text;
  v_straine constant text[] := ARRAY['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
                                     'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage',
                                     'fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_ctc_config_valori', 'fn_ctc_pccvi_tipuri',
                                     'fn_ctc_numerotare_valida', 'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_config_setari_valide',
                                     'fn_ctc_unitate_garda', 'fn_ctc_pccvi_garda', 'fn_ctc_config_garda', 'fn_ctc_confirmare_garda', 'fn_ctc_carti_proiect_inghetat',
                                     'fn_ctc_refuz_stergere', 'fn_ctc_config_noua', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza',
                                     'fn_ctc_pccvi_amprenta', 'fn_ctc_pccvi_confirma',
                                     'fn_ctc_registru_optiuni', 'fn_ctc_registru_tranzitie_permisa', 'fn_ctc_registru_cheie_serie', 'fn_ctc_registru_serie_garda',
                                     'fn_ctc_registru_doc_garda', 'fn_ctc_registru_semn_garda', 'fn_ctc_registru_intentie_garda', 'fn_ctc_registru_refuz_stergere',
                                     'fn_ctc_registru_intentie', 'fn_ctc_registru_aloca', 'fn_ctc_registru_emite', 'fn_ctc_registru_tipareste',
                                     'fn_ctc_registru_versiune_noua', 'fn_ctc_registru_anuleaza', 'fn_ctc_registru_scan', 'fn_ctc_registru_avanseaza',
                                     'fn_ctc_registru_bifa', 'fn_ctc_registru_bifa_retrage', 'fn_ctc_registru_serie_istorica', 'fn_ctc_registru_import_istoric',
                                     'fn_ctc_doc_sursa_garda'];
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270126a_ctc_wps_sudori:' || txid_current() THEN
    RAISE EXCEPTION '20270126a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270126a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270126a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270126a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270126a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270122a / 20270123a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270126a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('auth.uid()') IS NULL THEN RAISE EXCEPTION '20270126a: auth.uid() lipseste'; END IF;
  -- IZO PRE (docs/izometrie/PORTI_REGULA.md): porțile verzi înaintea primei schimbări
  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN RAISE EXCEPTION '20270126a: portile Izometrie (fn_izo_porti_lipsa) lipsesc'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270126a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
  IF to_regclass('public.ctc_carti') IS NULL OR to_regclass('public.ctc_registru_semnaturi') IS NULL OR to_regclass('public.ctc_responsabili') IS NULL
     OR to_regclass('public.hr_decizii') IS NULL OR to_regclass('public.hr_autorizatii') IS NULL OR to_regclass('public.hr_autorizatii_tipuri') IS NULL
     OR to_regclass('public.hr_personal_extern') IS NULL OR to_regclass('public.employees') IS NULL OR to_regclass('public.izo_suduri') IS NULL
     OR to_regclass('public.executie_tronsoane') IS NULL OR to_regclass('storage.objects') IS NULL THEN
    RAISE EXCEPTION '20270126a: lipseste ctc_carti / ctc_registru_semnaturi / ctc_responsabili / hr_decizii / hr_autorizatii / hr_autorizatii_tipuri / hr_personal_extern / employees / izo_suduri / executie_tronsoane / storage.objects';
  END IF;
  -- obiectele noi nu există (reaplicare = refuz), după nume și după prefix
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
              AND (c.relname LIKE 'ctc\_proceduri\_sudare%' OR c.relname LIKE 'ctc\_wps\_wpqr%' OR c.relname LIKE 'ctc\_poansoane%'
                   OR c.relname LIKE 'ctc\_autorizatii\_domeniu%' OR c.relname LIKE 'ctc\_sudura\_%' OR c.relname LIKE 'ctc\_sudare\_%'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                 AND (p.proname LIKE 'fn\_ctc\_sudare\_%' OR p.proname LIKE 'fn\_ctc\_sudori\_%' OR p.proname LIKE 'fn\_ctc\_procedura\_%'
                      OR p.proname LIKE 'fn\_ctc\_poans%' OR p.proname LIKE 'fn\_ctc\_domeniu\_%' OR p.proname LIKE 'fn\_ctc\_executie\_%'
                      OR p.proname LIKE 'fn\_ctc\_sudor\_%' OR p.proname LIKE 'fn\_ctc\_titulari%' OR p.proname LIKE 'fn\_ctc\_semnatari\_%'))
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_ctc\_sudare\_%' OR tg.tgname = 'trg_ctc_semnatari_titular')
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conname = 'ctc_registru_semnaturi_hr_decizie_ck') THEN
    RAISE EXCEPTION '20270126a: obiectele exista deja (reaplicare)';
  END IF;
  -- S0a (20270122a) + S0b (20270123a) aplicate ÎNAINTE: tabelele lor cu RLS + funcțiile chemate de aici / de care depinde garda nouă, cu corpurile livrate
  -- (md5 pe prosrc fără CR), DEFINER / volatilitatea / calea / proprietarul / EXECUTE; fn_executie_proiect_permis (20261209a) — accesul pe proiect.
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['ctc_carte_configuratii', 'ctc_registru_documente', 'ctc_registru_semnaturi', 'ctc_responsabili']) t
              WHERE NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || t) AND c.relkind = 'r' AND c.relrowsecurity))
     OR EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_ctc_drept(boolean)', '124242759e54cc879530f250ad86f561', 'sql', 's', true, true),
          ('public.fn_ctc_carte_drept(bigint, boolean)', '789f7a6b36a3743a8784fc5ced610583', 'sql', 's', true, true),
          ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155', 'sql', 's', true, true),
          ('public.fn_ctc_registru_semn_garda()', '13871eea784fdda12ba4744450f5f1e5', 'plpgsql', 'v', false, false),
          ('public.fn_ctc_registru_bifa(uuid, bigint, text, integer, text, date)', '2cdc7288e22a62ecf410d54ba22ff296', 'plpgsql', 'v', true, true)
        ) a(semnatura, amprenta, limbaj, vol, definer, exec_auth)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM a.limbaj
           OR p.provolatile::text IS DISTINCT FROM a.vol OR p.prosecdef IS DISTINCT FROM a.definer
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.exec_auth
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270126a: 20270122a (S0a) / 20270123a (S0b) / fn_executie_proiect_permis lipsesc sau nu au amprentele livrate; S9a se aplica DUPA S0b; nimic schimbat';
  END IF;
  -- în afara obiectelor noi (refuzate mai sus), singurele fn_ctc_% sunt cele 49 străine, după nume (nu după prefix)
  SELECT string_agg(p.proname::text, ', ' ORDER BY p.proname::text) INTO v_necunoscute FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_necunoscute IS NOT NULL THEN
    RAISE EXCEPTION '20270126a: functii fn_ctc_ straine necunoscute (lista exacta: autorizatiile, rubrica S2b, S0a, S0b): %; nimic schimbat', v_necunoscute;
  END IF;
  -- coloanele citite de gărzi / RPC-uri / funcțiile de citire, cu tipurile acceptate (tabelele HR / Izometrie se verifică, nu se presupun)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_carti', 'id', 'bigint'), ('ctc_carti', 'proiect_id', 'bigint'),
      ('ctc_registru_semnaturi', 'id', 'bigint'), ('ctc_registru_semnaturi', 'document_id', 'bigint'), ('ctc_registru_semnaturi', 'carte_id', 'bigint'),
      ('ctc_registru_semnaturi', 'rol', 'text'), ('ctc_registru_semnaturi', 'employee_id', 'integer'), ('ctc_registru_semnaturi', 'extern_nume', 'text'),
      ('ctc_registru_semnaturi', 'data_semnare', 'date'), ('ctc_registru_semnaturi', 'hr_decizie_id', 'bigint'), ('ctc_registru_semnaturi', 'stare', 'text'),
      ('ctc_responsabili', 'employee_id', 'integer'), ('ctc_responsabili', 'de_la', 'date'), ('ctc_responsabili', 'pana_la', 'date'),
      ('hr_decizii', 'id', 'bigint'), ('hr_decizii', 'tip_cod', 'text'), ('hr_decizii', 'nivel', 'text'), ('hr_decizii', 'proiect_id', 'bigint'),
      ('hr_decizii', 'employee_id', 'integer'), ('hr_decizii', 'data_efect', 'date'), ('hr_decizii', 'data_efect_pana', 'date'), ('hr_decizii', 'stare', 'text'),
      ('hr_decizii', 'inlocuieste_id', 'bigint'), ('hr_decizii', 'revoca_id', 'bigint'),
      ('hr_autorizatii', 'id', 'bigint|integer'), ('hr_autorizatii', 'tip_id', 'integer|bigint'), ('hr_autorizatii', 'employee_id', 'bigint|integer'),
      ('hr_autorizatii', 'extern_id', 'bigint|integer'), ('hr_autorizatii', 'numar_autorizatie', 'text|character varying'),
      ('hr_autorizatii', 'emitent', 'text|character varying'), ('hr_autorizatii', 'data_emitere', 'date'), ('hr_autorizatii', 'data_expirare', 'date'),
      ('hr_autorizatii', 'fara_expirare', 'boolean'), ('hr_autorizatii', 'procedeu_sudura', 'text|character varying'),
      ('hr_autorizatii', 'diametru_teava_mm', 'numeric|integer|double precision|real'), ('hr_autorizatii', 'inlocuita_de_id', 'bigint|integer'),
      ('hr_autorizatii', 'deleted_at', 'timestamp with time zone|timestamp without time zone'),
      ('hr_autorizatii_tipuri', 'id', 'integer|bigint'), ('hr_autorizatii_tipuri', 'categorie', 'text|character varying'),
      ('hr_personal_extern', 'id', 'bigint|integer'), ('hr_personal_extern', 'nume', 'text|character varying'), ('hr_personal_extern', 'firma', 'text|character varying'),
      ('employees', 'id', 'integer|bigint'), ('employees', 'name', 'text|character varying'),
      ('izo_suduri', 'id', 'bigint'), ('izo_suduri', 'proiect_id', 'bigint'), ('izo_suduri', 'tronson_id', 'bigint'), ('izo_suduri', 'nr', 'integer'),
      ('izo_suduri', 'sufix', 'text'), ('izo_suduri', 'stare', 'text'), ('izo_suduri', 'poanson', 'text'), ('izo_suduri', 'data_sudura', 'date'),
      ('executie_tronsoane', 'id', 'bigint'), ('executie_tronsoane', 'proiect_id', 'bigint'), ('executie_tronsoane', 'cod', 'text')
    ) v(t, c, tipuri) LOOP
    SELECT data_type INTO v_tip FROM information_schema.columns WHERE table_schema = 'public' AND table_name = r.t AND column_name = r.c;
    IF v_tip IS NULL OR NOT (v_tip = ANY (string_to_array(r.tipuri, '|'))) THEN
      RAISE EXCEPTION '20270126a: coloana %.% lipseste sau are alt tip (%; asteptat %)', r.t, r.c, coalesce(v_tip, 'lipsa'), r.tipuri;
    END IF;
  END LOOP;
END $pre$;

-- ─── 0. Lock-ul pe ctc_registru_semnaturi (CHECK înlocuit + trigger nou), ÎNAINTEA verificărilor de stare (L14): ACCESS EXCLUSIVE NOWAIT, bugetul 1 s de
--     la PRIMA încercare (șablonul 20270122a / 20270123a). Tabelele noi nu au FK spre tabele existente. ─────────────────────────────────────────────
DO $lock$
DECLARE v_incercari integer := 0; v_t0 timestamptz := clock_timestamp(); v_buget constant interval := interval '1 second';
BEGIN
  LOOP
    IF clock_timestamp() >= v_t0 + v_buget THEN
      RAISE EXCEPTION '20270126a: BUGET_LOCK: ctc_registru_semnaturi ocupat; % incercari, % ms de la prima incercare (bugetul e 1 s de la prima incercare; % ms de la BEGIN); nimic schimbat',
        v_incercari, round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), round(extract(epoch FROM clock_timestamp() - now()) * 1000) USING ERRCODE = '55P03';
    END IF;
    v_incercari := v_incercari + 1;
    BEGIN
      LOCK TABLE public.ctc_registru_semnaturi IN ACCESS EXCLUSIVE MODE NOWAIT;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM pg_sleep(0.05);
    END;
  END LOOP;
  IF clock_timestamp() >= v_t0 + v_buget THEN
    RAISE EXCEPTION '20270126a: BUGET_LOCK: lock-ul obtinut abia la % ms de la prima incercare (% incercari; bugetul e 1 s de la prima incercare; % ms de la BEGIN); nimic schimbat',
      round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), v_incercari, round(extract(epoch FROM clock_timestamp() - now()) * 1000) USING ERRCODE = '55P03';
  END IF;
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270126a: lock la % ms de la BEGIN (% incercari, % ms de la prima incercare)',
    round(extract(epoch FROM clock_timestamp() - now()) * 1000), v_incercari, round(extract(epoch FROM clock_timestamp() - v_t0) * 1000);
END $lock$;

-- ─── 1. Starea de dinainte (sub lock): ctc_registru_semnaturi EXACT ca în 20270123a (trigger-ele, CHECK-ul rezervat S9a, politica), fără hr_decizie_id ──
DO $stare$
DECLARE v_rau text; v_n bigint;
BEGIN
  SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) INTO v_rau FROM pg_trigger WHERE tgrelid = 'public.ctc_registru_semnaturi'::regclass AND NOT tgisinternal;
  IF v_rau IS DISTINCT FROM 'trg_ctc_registru_semn_garda, trg_ctc_registru_semnaturi_fara_stergere, trg_ctc_registru_semnaturi_fara_truncate' THEN
    RAISE EXCEPTION '20270126a: triggerele ctc_registru_semnaturi difera de 20270123a: %', coalesce(v_rau, '(niciunul)');
  END IF;
  -- CHECK-urile: EXACT cele 7 din 20270123a, după nume; cel rezervat S9a (singurul înlocuit) cu definiția lui exactă
  SELECT string_agg(k.conname::text, ', ' ORDER BY k.conname::text) INTO v_rau
    FROM pg_constraint k WHERE k.conrelid = 'public.ctc_registru_semnaturi'::regclass AND k.contype = 'c';
  IF v_rau IS DISTINCT FROM 'ctc_registru_semnaturi_extern_nume_check, ctc_registru_semnaturi_hr_decizie_s9a_ck, ctc_registru_semnaturi_motiv_retragere_check, '
                            || 'ctc_registru_semnaturi_retrasa_ck, ctc_registru_semnaturi_rol_check, ctc_registru_semnaturi_semnatar_ck, ctc_registru_semnaturi_stare_check'
     OR (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_registru_semnaturi'::regclass
           AND k.conname = 'ctc_registru_semnaturi_hr_decizie_s9a_ck' AND k.contype = 'c' AND k.convalidated) IS DISTINCT FROM 'CHECK ((hr_decizie_id IS NULL))' THEN
    RAISE EXCEPTION '20270126a: CHECK-urile ctc_registru_semnaturi difera de 20270123a: %', coalesce(v_rau, '(niciunul)');
  END IF;
  SELECT string_agg(polname::text || ':' || polcmd::text || ':' || CASE WHEN polpermissive THEN 'p' ELSE 'r' END || ':' || coalesce(pg_get_expr(polqual, polrelid), ''), ', ' ORDER BY polname::text)
    INTO v_rau FROM pg_policy WHERE polrelid = 'public.ctc_registru_semnaturi'::regclass;
  IF v_rau IS DISTINCT FROM 'ctc_registru_semnaturi_select:r:p:fn_ctc_carte_drept(carte_id, false)' THEN
    RAISE EXCEPTION '20270126a: politicile ctc_registru_semnaturi difera de 20270123a: %', coalesce(v_rau, '(niciuna)');
  END IF;
  SELECT count(*) INTO v_n FROM public.ctc_registru_semnaturi WHERE hr_decizie_id IS NOT NULL;
  IF v_n > 0 THEN RAISE EXCEPTION '20270126a: % bife cu hr_decizie_id (CHECK-ul S0b il tine NULL); nimic schimbat', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.ctc_registru_semnaturi;
  RAISE NOTICE '20270126a: bife existente in registru (neatinse; hr_decizie_id NULL trece noul CHECK): %', v_n;
END $stare$;

-- ─── 2. Listele: O SINGURĂ definiție (L19) pentru CHECK-uri, gărzi, RPC-uri și ecran ────────────────────────────────────────────────────────
-- procedee = ISO 4063 (procesele întâlnite la conductele de oțel); material_grupe = ISO/TR 15608; pozitii = ISO 6947 (țeavă: PH / PJ / H-L045 / J-L045);
-- tip_imbinare = BW (cap la cap) / FW (de colț). roluri_hr = rolul de semnătură → tipurile de decizie HR (nivel proiect); roluri_rubrica = ctc din
-- rubrica S2b (decizia 6); roluri_fara_sursa = fără sursă în ERP (decizia 7). Rolurile = lista S0b (fn_ctc_registru_optiuni, paritate în postcondiții).
-- poanson_re = forma unui cod; poanson_separatori = separatoarele din celula schemei (decizia 2: „/”, „,”, „+”, spațiu).
CREATE FUNCTION public.fn_ctc_sudare_optiuni() RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT jsonb_build_object(
    'tipuri_procedura', jsonb_build_array('wps', 'wpqr'),
    'procedee', jsonb_build_array('111', '114', '121', '131', '135', '136', '138', '141', '142', '15', '311'),
    'material_grupe', jsonb_build_array('1.1', '1.2', '1.3', '1.4', '2.1', '2.2', '3.1', '3.2', '3.3', '4.1', '4.2', '5.1', '5.2', '5.3', '5.4',
                                        '6.1', '6.2', '6.3', '6.4', '7.1', '7.2', '7.3', '8.1', '8.2', '8.3', '9.1', '9.2', '9.3', '10.1', '10.2', '11.1', '11.2', '11.3'),
    'pozitii', jsonb_build_array('PA', 'PB', 'PC', 'PD', 'PE', 'PF', 'PG', 'PH', 'PJ', 'H-L045', 'J-L045'),
    'tip_imbinare', jsonb_build_array('BW', 'FW'),
    'poanson_re', '^[A-Z0-9][A-Z0-9.-]{0,19}$',
    'poanson_separatori', '[/,+[:space:]]+',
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
REVOKE ALL ON FUNCTION public.fn_ctc_sudare_optiuni() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_sudare_optiuni() TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_sudare_optiuni() IS 'CTC (S9a): listele sudării — procedee ISO 4063, grupe de material, poziții, tipuri de îmbinare, forma și separatoarele poansonului, rolurile de semnătură și sursa lor (HR / rubrica CTC / fără sursă), rezultatele verificării, operațiile. Singura definiție; o citesc CHECK-urile, gărzile, RPC-urile și ecranul. 20270126a.';

-- celula de poanson din schemă → lista codurilor (decizia 2): separatoarele de la capete se ignoră; un fragment care nu are forma unui cod face TOATĂ
-- celula „necunoscută” (NULL; textul brut rămâne în izo_suduri). Gol / NULL = NULL. Codurile: majuscule, unice, în ordinea alfabetică.
CREATE FUNCTION public.fn_ctc_poansoane_parseaza(p_celula text) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  WITH o AS (SELECT public.fn_ctc_sudare_optiuni() AS j),
       c AS (SELECT btrim(upper(coalesce(p_celula, '')), E'/,+ \t\r\n') AS t),
       f AS (SELECT v FROM c, o, regexp_split_to_table(c.t, o.j ->> 'poanson_separatori') AS v WHERE c.t <> '')
  SELECT CASE WHEN (SELECT t FROM c) = '' THEN NULL
              WHEN EXISTS (SELECT 1 FROM f, o WHERE f.v !~ (o.j ->> 'poanson_re')) THEN NULL
              ELSE ARRAY(SELECT DISTINCT f.v FROM f ORDER BY f.v) END
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_poansoane_parseaza(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_poansoane_parseaza(text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_poansoane_parseaza(text) IS 'CTC (S9a): celula de poanson din schemă → codurile (separatoare „/”, „,”, „+”, spațiu); un fragment fără forma unui cod = NULL (necunoscut, textul brut rămâne). 20270126a.';

-- ─── 3. Tabelele ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- WPS / WPQR ale firmei. Domeniul: listele de mai sus; NULL = necunoscut (o listă goală nu e permisă). Valabilitatea: valabil_pana SAU fara_expirare;
-- ambele lipsă = necunoscut (S0-3). Identitatea, domeniul și datele sunt înghețate după creare (corectura = retragere + rând nou, altă revizie).
CREATE TABLE public.ctc_proceduri_sudare (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tip              text NOT NULL CHECK (public.fn_ctc_sudare_optiuni() -> 'tipuri_procedura' ? tip),
  numar            text NOT NULL CHECK (numar = btrim(numar) AND numar <> '' AND length(numar) <= 60),
  revizie          text NOT NULL DEFAULT '' CHECK (revizie = btrim(revizie) AND length(revizie) <= 20),
  data_emitere     date,
  valabil_pana     date,
  fara_expirare    boolean NOT NULL DEFAULT false,
  procedee         text[] CHECK (procedee IS NULL OR (cardinality(procedee) >= 1 AND array_position(procedee, NULL) IS NULL
                                                     AND to_jsonb(procedee) <@ (public.fn_ctc_sudare_optiuni() -> 'procedee'))),
  material_grupe   text[] CHECK (material_grupe IS NULL OR (cardinality(material_grupe) >= 1 AND array_position(material_grupe, NULL) IS NULL
                                                           AND to_jsonb(material_grupe) <@ (public.fn_ctc_sudare_optiuni() -> 'material_grupe'))),
  grosime_min_mm   numeric(6,2) CHECK (grosime_min_mm IS NULL OR grosime_min_mm > 0),
  grosime_max_mm   numeric(6,2) CHECK (grosime_max_mm IS NULL OR grosime_max_mm > 0),
  diametru_min_mm  numeric(7,1) CHECK (diametru_min_mm IS NULL OR diametru_min_mm > 0),
  diametru_max_mm  numeric(7,1) CHECK (diametru_max_mm IS NULL OR diametru_max_mm > 0),
  pozitii          text[] CHECK (pozitii IS NULL OR (cardinality(pozitii) >= 1 AND array_position(pozitii, NULL) IS NULL
                                                    AND to_jsonb(pozitii) <@ (public.fn_ctc_sudare_optiuni() -> 'pozitii'))),
  tip_imbinare     text[] CHECK (tip_imbinare IS NULL OR (cardinality(tip_imbinare) >= 1 AND array_position(tip_imbinare, NULL) IS NULL
                                                         AND to_jsonb(tip_imbinare) <@ (public.fn_ctc_sudare_optiuni() -> 'tip_imbinare'))),
  observatii       text CHECK (observatii IS NULL OR (btrim(observatii) <> '' AND length(observatii) <= 500)),
  fisier_path      text CHECK (fisier_path IS NULL OR fisier_path ~ '^proceduri/[0-9]{1,18}/[A-Za-z0-9][A-Za-z0-9._-]{0,150}[.]pdf$'),
  stare            text NOT NULL DEFAULT 'activa' CHECK (stare IN ('activa', 'retrasa')),
  motiv_retragere  text CHECK (motiv_retragere IS NULL OR (btrim(motiv_retragere) <> '' AND length(motiv_retragere) <= 500)),
  retrasa_de       uuid,
  retrasa_la       timestamptz,
  creat_de         uuid NOT NULL,
  creat_la         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_proceduri_sudare_expirare_ck CHECK (NOT (fara_expirare AND valabil_pana IS NOT NULL)),
  CONSTRAINT ctc_proceduri_sudare_perioada_ck CHECK (valabil_pana IS NULL OR data_emitere IS NULL OR valabil_pana >= data_emitere),
  CONSTRAINT ctc_proceduri_sudare_grosime_ck CHECK (grosime_min_mm IS NULL OR grosime_max_mm IS NULL OR grosime_min_mm <= grosime_max_mm),
  CONSTRAINT ctc_proceduri_sudare_diametru_ck CHECK (diametru_min_mm IS NULL OR diametru_max_mm IS NULL OR diametru_min_mm <= diametru_max_mm),
  CONSTRAINT ctc_proceduri_sudare_retrasa_ck CHECK ((stare = 'retrasa') = (motiv_retragere IS NOT NULL AND retrasa_de IS NOT NULL AND retrasa_la IS NOT NULL)),
  CONSTRAINT ctc_proceduri_sudare_id_tip_uq UNIQUE (id, tip)
);
-- L16: o procedură vie pe (tip, număr fără diferențe de majuscule, revizie)
CREATE UNIQUE INDEX ctc_proceduri_sudare_cheie_uq ON public.ctc_proceduri_sudare (tip, lower(numar), revizie) WHERE stare = 'activa';
COMMENT ON TABLE public.ctc_proceduri_sudare IS '[CTC S9a] WPS / WPQR ale firmei (decizia 1: comune tuturor proiectelor): număr, revizie, valabilitate, domeniul enumerat (NULL = necunoscut), scanul în ctc-documente sub proceduri/<id>/; retragere cu motiv, fără ștergere. Scriere doar prin RPC-uri. 20270126a.';

CREATE TABLE public.ctc_wps_wpqr (
  wps_id     bigint NOT NULL,
  wps_tip    text NOT NULL DEFAULT 'wps' CHECK (wps_tip = 'wps'),
  wpqr_id    bigint NOT NULL,
  wpqr_tip   text NOT NULL DEFAULT 'wpqr' CHECK (wpqr_tip = 'wpqr'),
  creat_de   uuid NOT NULL,
  creat_la   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_wps_wpqr_pk PRIMARY KEY (wps_id, wpqr_id),
  CONSTRAINT ctc_wps_wpqr_wps_fk FOREIGN KEY (wps_id, wps_tip) REFERENCES public.ctc_proceduri_sudare(id, tip),
  CONSTRAINT ctc_wps_wpqr_wpqr_fk FOREIGN KEY (wpqr_id, wpqr_tip) REFERENCES public.ctc_proceduri_sudare(id, tip)
);
COMMENT ON TABLE public.ctc_wps_wpqr IS '[CTC S9a] WPS-ul → WPQR-urile pe care se sprijină (tipurile impuse de FK-urile compuse). Scris o dată, la crearea WPS-ului. 20270126a.';

-- registrul poansoanelor firmei (decizia 2): un cod are cel mult un titular pe zi (garda, sub lock-ul consultativ al codului)
CREATE TABLE public.ctc_poansoane (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cod              text NOT NULL CHECK (cod ~ (public.fn_ctc_sudare_optiuni() ->> 'poanson_re')),
  employee_id      integer,   -- employees.id, verificat de RPC (fără FK: tabelul HR nu primește trigger-e)
  extern_id        bigint,    -- hr_personal_extern.id, verificat de RPC (idem)
  de_la            date NOT NULL,
  pana_la          date,
  stare            text NOT NULL DEFAULT 'activa' CHECK (stare IN ('activa', 'retrasa')),
  motiv_retragere  text CHECK (motiv_retragere IS NULL OR (btrim(motiv_retragere) <> '' AND length(motiv_retragere) <= 500)),
  retrasa_de       uuid,
  retrasa_la       timestamptz,
  creat_de         uuid NOT NULL,
  creat_la         timestamptz NOT NULL DEFAULT now(),
  actualizat_de    uuid NOT NULL,
  actualizat_la    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_poansoane_titular_ck CHECK ((employee_id IS NULL) <> (extern_id IS NULL)),
  CONSTRAINT ctc_poansoane_perioada_ck CHECK (pana_la IS NULL OR pana_la >= de_la),
  CONSTRAINT ctc_poansoane_retrasa_ck CHECK ((stare = 'retrasa') = (motiv_retragere IS NOT NULL AND retrasa_de IS NOT NULL AND retrasa_la IS NOT NULL))
);
CREATE INDEX ctc_poansoane_cod_ix ON public.ctc_poansoane (cod, de_la) WHERE stare = 'activa';
COMMENT ON TABLE public.ctc_poansoane IS '[CTC S9a] Registrul poansoanelor firmei (decizia 2): cod personal, titular (angajat sau extern), perioadă; un cod are cel mult un titular pe zi. Retragere cu motiv, fără ștergere. Scriere doar prin RPC-uri. 20270126a.';

-- domeniul confirmat de CTC al unei autorizații de sudor din HR (decizia 4); o versiune vie pe autorizație
CREATE TABLE public.ctc_autorizatii_domeniu (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  autorizatie_id   bigint NOT NULL,   -- hr_autorizatii.id (categoria sudura), verificat de RPC (fără FK: HR neatins)
  versiune         integer NOT NULL CHECK (versiune >= 1),
  procedee         text[] CHECK (procedee IS NULL OR (cardinality(procedee) >= 1 AND array_position(procedee, NULL) IS NULL
                                                     AND to_jsonb(procedee) <@ (public.fn_ctc_sudare_optiuni() -> 'procedee'))),
  grosime_min_mm   numeric(6,2) CHECK (grosime_min_mm IS NULL OR grosime_min_mm > 0),
  grosime_max_mm   numeric(6,2) CHECK (grosime_max_mm IS NULL OR grosime_max_mm > 0),
  diametru_min_mm  numeric(7,1) CHECK (diametru_min_mm IS NULL OR diametru_min_mm > 0),
  diametru_max_mm  numeric(7,1) CHECK (diametru_max_mm IS NULL OR diametru_max_mm > 0),
  observatii       text CHECK (observatii IS NULL OR (btrim(observatii) <> '' AND length(observatii) <= 500)),
  motiv            text CHECK (motiv IS NULL OR (btrim(motiv) <> '' AND length(motiv) <= 500)),
  stare            text NOT NULL DEFAULT 'activa' CHECK (stare IN ('activa', 'inlocuita')),
  inlocuita_de     uuid,
  inlocuita_la     timestamptz,
  creat_de         uuid NOT NULL,
  creat_la         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_autorizatii_domeniu_motiv_ck CHECK ((versiune = 1) = (motiv IS NULL)),
  CONSTRAINT ctc_autorizatii_domeniu_grosime_ck CHECK (grosime_min_mm IS NULL OR grosime_max_mm IS NULL OR grosime_min_mm <= grosime_max_mm),
  CONSTRAINT ctc_autorizatii_domeniu_diametru_ck CHECK (diametru_min_mm IS NULL OR diametru_max_mm IS NULL OR diametru_min_mm <= diametru_max_mm),
  CONSTRAINT ctc_autorizatii_domeniu_inlocuita_ck CHECK ((stare = 'inlocuita') = (inlocuita_de IS NOT NULL AND inlocuita_la IS NOT NULL)),
  CONSTRAINT ctc_autorizatii_domeniu_versiune_uq UNIQUE (autorizatie_id, versiune)
);
CREATE UNIQUE INDEX ctc_autorizatii_domeniu_activa_uq ON public.ctc_autorizatii_domeniu (autorizatie_id) WHERE stare = 'activa';
COMMENT ON TABLE public.ctc_autorizatii_domeniu IS '[CTC S9a] Domeniul confirmat de CTC (de pe scan) al unei autorizații de sudor din HR: procesele, grosimea și diametrul (decizia 4; NULL = necunoscut). Corectura = versiune nouă cu motiv. HR neatins. 20270126a.';

-- execuțiile unei suduri canonice (D1 / decizia 3): inițiala (0) și remedierile (R = 1, R2 = 2 …), cu data, procedura și corecturile CTC (decizia 5)
CREATE TABLE public.ctc_sudura_executii (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sudura_id         bigint NOT NULL,   -- izo_suduri.id, verificat de gardă (fără FK: porțile Izometriei)
  proiect_id        bigint NOT NULL,   -- scris de gardă din sudură
  tronson_id        bigint NOT NULL,   -- idem
  remediere         smallint NOT NULL CHECK (remediere >= 0 AND remediere <= 9),
  data_executie     date,
  procedura_id      bigint REFERENCES public.ctc_proceduri_sudare(id),
  procedee_ctc      text[] CHECK (procedee_ctc IS NULL OR (cardinality(procedee_ctc) >= 1 AND array_position(procedee_ctc, NULL) IS NULL
                                                         AND to_jsonb(procedee_ctc) <@ (public.fn_ctc_sudare_optiuni() -> 'procedee'))),
  grosime_ctc_mm    numeric(6,2) CHECK (grosime_ctc_mm IS NULL OR grosime_ctc_mm > 0),
  diametru_ctc_mm   numeric(7,1) CHECK (diametru_ctc_mm IS NULL OR diametru_ctc_mm > 0),
  observatii        text CHECK (observatii IS NULL OR (btrim(observatii) <> '' AND length(observatii) <= 500)),
  versiune          integer NOT NULL DEFAULT 1 CHECK (versiune >= 1),
  motiv_modificare  text CHECK (motiv_modificare IS NULL OR (btrim(motiv_modificare) <> '' AND length(motiv_modificare) <= 500)),
  stare             text NOT NULL DEFAULT 'activa' CHECK (stare IN ('activa', 'retrasa')),
  motiv_retragere   text CHECK (motiv_retragere IS NULL OR (btrim(motiv_retragere) <> '' AND length(motiv_retragere) <= 500)),
  retrasa_de        uuid,
  retrasa_la        timestamptz,
  creat_de          uuid NOT NULL,
  creat_la          timestamptz NOT NULL DEFAULT now(),
  actualizat_de     uuid NOT NULL,
  actualizat_la     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_sudura_executii_versiune_ck CHECK ((versiune = 1) = (motiv_modificare IS NULL)),
  CONSTRAINT ctc_sudura_executii_retrasa_ck CHECK ((stare = 'retrasa') = (motiv_retragere IS NOT NULL AND retrasa_de IS NOT NULL AND retrasa_la IS NOT NULL))
);
CREATE UNIQUE INDEX ctc_sudura_executii_cheie_uq ON public.ctc_sudura_executii (sudura_id, remediere) WHERE stare = 'activa';
CREATE INDEX ctc_sudura_executii_tronson_ix ON public.ctc_sudura_executii (proiect_id, tronson_id, id);
COMMENT ON TABLE public.ctc_sudura_executii IS '[CTC S9a] Execuțiile unei suduri canonice (izo_suduri): inițiala și remedierile, data execuției (NULL = necunoscut), procedura aleasă, corecturile CTC ale procesului / grosimii / diametrului (versiune + motiv, istoric). Retragere cu motiv. 20270126a.';

CREATE TABLE public.ctc_sudura_sudori (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  executie_id      bigint NOT NULL REFERENCES public.ctc_sudura_executii(id),
  proiect_id       bigint NOT NULL,   -- scris de gardă din execuție
  employee_id      integer,           -- employees.id, verificat de RPC
  extern_id        bigint,            -- hr_personal_extern.id, verificat de RPC
  autorizatie_id   bigint,            -- hr_autorizatii.id (a titularului, categoria sudura), verificat de RPC; NULL = necunoscut
  poanson_id       bigint REFERENCES public.ctc_poansoane(id),
  sursa            text NOT NULL CHECK (sursa IN ('poanson', 'manual')),
  stare            text NOT NULL DEFAULT 'activa' CHECK (stare IN ('activa', 'retrasa')),
  motiv_retragere  text CHECK (motiv_retragere IS NULL OR (btrim(motiv_retragere) <> '' AND length(motiv_retragere) <= 500)),
  retrasa_de       uuid,
  retrasa_la       timestamptz,
  creat_de         uuid NOT NULL,
  creat_la         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_sudura_sudori_titular_ck CHECK ((employee_id IS NULL) <> (extern_id IS NULL)),
  CONSTRAINT ctc_sudura_sudori_sursa_ck CHECK ((sursa = 'poanson') = (poanson_id IS NOT NULL)),
  CONSTRAINT ctc_sudura_sudori_retrasa_ck CHECK ((stare = 'retrasa') = (motiv_retragere IS NOT NULL AND retrasa_de IS NOT NULL AND retrasa_la IS NOT NULL))
);
-- L16: o persoană o singură dată pe execuție (rândurile vii)
CREATE UNIQUE INDEX ctc_sudura_sudori_angajat_uq ON public.ctc_sudura_sudori (executie_id, employee_id) WHERE stare = 'activa' AND employee_id IS NOT NULL;
CREATE UNIQUE INDEX ctc_sudura_sudori_extern_uq ON public.ctc_sudura_sudori (executie_id, extern_id) WHERE stare = 'activa' AND extern_id IS NOT NULL;
COMMENT ON TABLE public.ctc_sudura_sudori IS '[CTC S9a] Sudorii unei execuții (angajat sau extern), autorizația folosită (NULL = necunoscut) și poansonul din registru dacă legătura vine din el. Doar referințe, fără date personale. Retragere cu motiv. 20270126a.';

CREATE TABLE public.ctc_sudare_intentii (
  cheie        uuid PRIMARY KEY,
  operatie     text NOT NULL CHECK (public.fn_ctc_sudare_optiuni() -> 'operatii' ? operatie),
  amprenta     text NOT NULL CHECK (amprenta ~ '^[0-9a-f]{32}$'),
  rezultat_id  bigint,
  creat_de     uuid NOT NULL,
  creat_la     timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.ctc_sudare_intentii IS '[CTC S9a] Cheile de intenție ale scrierilor S9a (L04 / L05): operația, amprenta cererii, rezultatul. Retry cu aceeași cheie = același rezultat; altă cerere pe aceeași cheie = CT409. 20270126a.';

CREATE TABLE public.ctc_sudare_istoric (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tabel       text NOT NULL CHECK (tabel IN ('ctc_proceduri_sudare', 'ctc_poansoane', 'ctc_sudura_executii', 'ctc_sudura_sudori')),
  rand_id     bigint NOT NULL,
  proiect_id  bigint,
  operatie    text NOT NULL CHECK (operatie IN ('modificare', 'retragere')),
  inainte     jsonb NOT NULL,
  dupa        jsonb NOT NULL,
  motiv       text,
  de          uuid NOT NULL,
  la          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ctc_sudare_istoric_rand_ix ON public.ctc_sudare_istoric (tabel, rand_id, id);
COMMENT ON TABLE public.ctc_sudare_istoric IS '[CTC S9a] Istoricul modificărilor S9a (rândul de dinainte și de după, motivul, cine, când), scris de trigger-ul AFTER UPDATE; nu se modifică și nu se șterge. 20270126a.';

-- ─── 4. Gărzile (L07 / L08): proveniența din auth.uid(), identitate înghețată, fără ștergeri ────────────────────────────────────────────────
CREATE FUNCTION public.fn_ctc_sudare_procedura_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: procedurile de sudare se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now();
    IF NEW.stare <> 'activa' OR NEW.motiv_retragere IS NOT NULL OR NEW.retrasa_de IS NOT NULL OR NEW.retrasa_la IS NOT NULL OR NEW.fisier_path IS NOT NULL THEN
      RAISE EXCEPTION 'ctc: o procedură nouă e activă, fără scan și fără retragere' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.stare = 'retrasa' THEN RAISE EXCEPTION 'ctc: o procedură retrasă nu se mai modifică' USING ERRCODE = '23514'; END IF;
  IF to_jsonb(NEW) - 'fisier_path' - 'stare' - 'motiv_retragere' - 'retrasa_de' - 'retrasa_la'
     IS DISTINCT FROM to_jsonb(OLD) - 'fisier_path' - 'stare' - 'motiv_retragere' - 'retrasa_de' - 'retrasa_la' THEN
    RAISE EXCEPTION 'ctc: identitatea, domeniul și datele unei proceduri sunt înghețate (corectura = retragere + revizie nouă)' USING ERRCODE = '23514';
  END IF;
  IF NEW.stare = 'retrasa' THEN
    IF NEW.fisier_path IS DISTINCT FROM OLD.fisier_path THEN RAISE EXCEPTION 'ctc: retragerea nu schimbă scanul' USING ERRCODE = '23514'; END IF;
    NEW.retrasa_de := auth.uid(); NEW.retrasa_la := now();
  ELSIF NEW.motiv_retragere IS NOT NULL OR NEW.retrasa_de IS NOT NULL OR NEW.retrasa_la IS NOT NULL THEN
    RAISE EXCEPTION 'ctc: retragerea se scrie doar odată cu starea retrasa' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_sudare_procedura_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_sudare_procedura_garda() IS 'CTC (trigger S9a): procedurile — proveniența din auth.uid(); singurele schimbări = scanul (cât e activă) și retragerea o dată, cu motiv. 20270126a.';
CREATE TRIGGER trg_ctc_sudare_procedura_garda BEFORE INSERT OR UPDATE ON public.ctc_proceduri_sudare FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_procedura_garda();

CREATE FUNCTION public.fn_ctc_sudare_wps_wpqr_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: legăturile WPS → WPQR se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'ctc: o legătură WPS → WPQR nu se modifică' USING ERRCODE = '23514'; END IF;
  NEW.creat_de := auth.uid(); NEW.creat_la := now();
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_sudare_wps_wpqr_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_sudare_wps_wpqr_garda() IS 'CTC (trigger S9a): legăturile WPS → WPQR — proveniența din auth.uid(), imuabile. 20270126a.';
CREATE TRIGGER trg_ctc_sudare_wps_wpqr_garda BEFORE INSERT OR UPDATE ON public.ctc_wps_wpqr FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_wps_wpqr_garda();

-- poansoanele: suprapunerea (aceeași zi, același cod, alt rând activ) = 23505, ÎN GARDĂ (L19: o singură definiție; RPC-urile țin lock-ul consultativ al
-- codului înaintea scrierii, deci instrucțiunea gărzii vede rândurile comise de o cerere concurentă — L01)
CREATE FUNCTION public.fn_ctc_sudare_poanson_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: poansoanele se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now(); NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();
    IF NEW.stare <> 'activa' OR NEW.motiv_retragere IS NOT NULL OR NEW.retrasa_de IS NOT NULL OR NEW.retrasa_la IS NOT NULL THEN
      RAISE EXCEPTION 'ctc: un poanson nou e activ, fără retragere' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF OLD.stare = 'retrasa' THEN RAISE EXCEPTION 'ctc: un poanson retras nu se mai modifică' USING ERRCODE = '23514'; END IF;
    IF NEW.cod <> OLD.cod OR NEW.employee_id IS DISTINCT FROM OLD.employee_id OR NEW.extern_id IS DISTINCT FROM OLD.extern_id OR NEW.de_la <> OLD.de_la
       OR NEW.creat_de <> OLD.creat_de OR NEW.creat_la <> OLD.creat_la THEN
      RAISE EXCEPTION 'ctc: codul, titularul și începutul unui poanson sunt înghețate (greșeala = retragere + rând nou)' USING ERRCODE = '23514';
    END IF;
    IF NEW.stare = 'retrasa' THEN
      IF NEW.pana_la IS DISTINCT FROM OLD.pana_la THEN RAISE EXCEPTION 'ctc: retragerea nu schimbă perioada' USING ERRCODE = '23514'; END IF;
      NEW.retrasa_de := auth.uid(); NEW.retrasa_la := now();
    ELSIF NEW.motiv_retragere IS NOT NULL OR NEW.retrasa_de IS NOT NULL OR NEW.retrasa_la IS NOT NULL THEN
      RAISE EXCEPTION 'ctc: retragerea se scrie doar odată cu starea retrasa' USING ERRCODE = '23514';
    END IF;
    NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();
  END IF;
  IF NEW.stare = 'activa' AND EXISTS (
       SELECT 1 FROM public.ctc_poansoane x
        WHERE x.cod = NEW.cod AND x.stare = 'activa' AND x.id IS DISTINCT FROM NEW.id
          AND x.de_la <= coalesce(NEW.pana_la, 'infinity'::date) AND NEW.de_la <= coalesce(x.pana_la, 'infinity'::date)) THEN
    RAISE EXCEPTION 'ctc: poansonul % are deja un titular în această perioadă', NEW.cod USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_sudare_poanson_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_sudare_poanson_garda() IS 'CTC (trigger S9a): poansoanele — proveniența din auth.uid(); cod / titular / început înghețate; un cod cu cel mult un titular pe zi (23505); retragere o dată, cu motiv. 20270126a.';
CREATE TRIGGER trg_ctc_sudare_poanson_garda BEFORE INSERT OR UPDATE ON public.ctc_poansoane FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_poanson_garda();

CREATE FUNCTION public.fn_ctc_sudare_domeniu_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: domeniul autorizațiilor se scrie doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now();
    IF NEW.stare <> 'activa' OR NEW.inlocuita_de IS NOT NULL OR NEW.inlocuita_la IS NOT NULL THEN
      RAISE EXCEPTION 'ctc: o confirmare nouă de domeniu e activă' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) - 'stare' - 'inlocuita_de' - 'inlocuita_la' IS DISTINCT FROM to_jsonb(OLD) - 'stare' - 'inlocuita_de' - 'inlocuita_la'
     OR NOT (OLD.stare = 'activa' AND NEW.stare = 'inlocuita') THEN
    RAISE EXCEPTION 'ctc: o confirmare de domeniu nu se modifică; se înlocuiește o singură dată, de versiunea următoare' USING ERRCODE = '23514';
  END IF;
  NEW.inlocuita_de := auth.uid(); NEW.inlocuita_la := now();
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_sudare_domeniu_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_sudare_domeniu_garda() IS 'CTC (trigger S9a): domeniul confirmat al autorizațiilor — proveniența din auth.uid(); imuabil în afara înlocuirii (o dată). 20270126a.';
CREATE TRIGGER trg_ctc_sudare_domeniu_garda BEFORE INSERT OR UPDATE ON public.ctc_autorizatii_domeniu FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_domeniu_garda();

-- execuțiile: proiectul și tronsonul le scrie SERVERUL din sudură (L08); sudura anulată sau inexistentă = refuz; corectura = versiune + 1 cu motiv
CREATE FUNCTION public.fn_ctc_sudare_executie_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
DECLARE v_s record;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: execuțiile se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT s.proiect_id, s.tronson_id, s.stare INTO v_s FROM public.izo_suduri s WHERE s.id = NEW.sudura_id;
    IF v_s.proiect_id IS NULL OR v_s.stare = 'anulata' THEN
      RAISE EXCEPTION 'ctc: sudura nu există sau e anulată' USING ERRCODE = '23514';
    END IF;
    NEW.proiect_id := v_s.proiect_id; NEW.tronson_id := v_s.tronson_id;
    NEW.creat_de := auth.uid(); NEW.creat_la := now(); NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now(); NEW.versiune := 1;
    IF NEW.stare <> 'activa' OR NEW.motiv_modificare IS NOT NULL OR NEW.motiv_retragere IS NOT NULL OR NEW.retrasa_de IS NOT NULL OR NEW.retrasa_la IS NOT NULL THEN
      RAISE EXCEPTION 'ctc: o execuție nouă e activă, fără corectură și fără retragere' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.stare = 'retrasa' THEN RAISE EXCEPTION 'ctc: o execuție retrasă nu se mai modifică' USING ERRCODE = '23514'; END IF;
  IF NEW.sudura_id <> OLD.sudura_id OR NEW.proiect_id <> OLD.proiect_id OR NEW.tronson_id <> OLD.tronson_id OR NEW.remediere <> OLD.remediere
     OR NEW.creat_de <> OLD.creat_de OR NEW.creat_la <> OLD.creat_la THEN
    RAISE EXCEPTION 'ctc: sudura și numărul remedierii unei execuții sunt înghețate' USING ERRCODE = '23514';
  END IF;
  IF NEW.stare = 'retrasa' THEN
    IF to_jsonb(NEW) - 'stare' - 'motiv_retragere' - 'retrasa_de' - 'retrasa_la' - 'actualizat_de' - 'actualizat_la'
       IS DISTINCT FROM to_jsonb(OLD) - 'stare' - 'motiv_retragere' - 'retrasa_de' - 'retrasa_la' - 'actualizat_de' - 'actualizat_la' THEN
      RAISE EXCEPTION 'ctc: retragerea nu schimbă datele execuției' USING ERRCODE = '23514';
    END IF;
    NEW.retrasa_de := auth.uid(); NEW.retrasa_la := now();
  ELSE
    IF NEW.motiv_retragere IS NOT NULL OR NEW.retrasa_de IS NOT NULL OR NEW.retrasa_la IS NOT NULL THEN
      RAISE EXCEPTION 'ctc: retragerea se scrie doar odată cu starea retrasa' USING ERRCODE = '23514';
    END IF;
    IF NEW.versiune IS DISTINCT FROM OLD.versiune + 1 OR NEW.motiv_modificare IS NULL THEN
      RAISE EXCEPTION 'ctc: o corectură a execuției crește versiunea cu 1 și are motiv' USING ERRCODE = '23514';
    END IF;
  END IF;
  NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_sudare_executie_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_sudare_executie_garda() IS 'CTC (trigger S9a): execuțiile — proiectul / tronsonul din sudură (server), sudura activă, proveniența din auth.uid(); corectura = versiune + 1 cu motiv; retragere o dată. 20270126a.';
CREATE TRIGGER trg_ctc_sudare_executie_garda BEFORE INSERT OR UPDATE ON public.ctc_sudura_executii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_executie_garda();

CREATE FUNCTION public.fn_ctc_sudare_sudor_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
DECLARE v_e record;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: sudorii se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT e.proiect_id, e.stare INTO v_e FROM public.ctc_sudura_executii e WHERE e.id = NEW.executie_id;
    IF v_e.stare IS DISTINCT FROM 'activa' THEN RAISE EXCEPTION 'ctc: sudorii se pun pe o execuție activă' USING ERRCODE = '23514'; END IF;
    NEW.proiect_id := v_e.proiect_id; NEW.creat_de := auth.uid(); NEW.creat_la := now();
    IF NEW.stare <> 'activa' OR NEW.motiv_retragere IS NOT NULL OR NEW.retrasa_de IS NOT NULL OR NEW.retrasa_la IS NOT NULL THEN
      RAISE EXCEPTION 'ctc: un sudor nou e activ, fără retragere' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) - 'stare' - 'motiv_retragere' - 'retrasa_de' - 'retrasa_la' IS DISTINCT FROM to_jsonb(OLD) - 'stare' - 'motiv_retragere' - 'retrasa_de' - 'retrasa_la'
     OR NOT (OLD.stare = 'activa' AND NEW.stare = 'retrasa') THEN
    RAISE EXCEPTION 'ctc: un sudor nu se modifică; se retrage o singură dată, cu motiv' USING ERRCODE = '23514';
  END IF;
  NEW.retrasa_de := auth.uid(); NEW.retrasa_la := now();
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_sudare_sudor_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_sudare_sudor_garda() IS 'CTC (trigger S9a): sudorii — proiectul din execuție (server), execuția activă, proveniența din auth.uid(); imuabili în afara retragerii (o dată, cu motiv). 20270126a.';
CREATE TRIGGER trg_ctc_sudare_sudor_garda BEFORE INSERT OR UPDATE ON public.ctc_sudura_sudori FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_sudor_garda();

CREATE FUNCTION public.fn_ctc_sudare_intentie_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: cheile de intenție se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now(); NEW.rezultat_id := NULL;
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) - 'rezultat_id' IS DISTINCT FROM to_jsonb(OLD) - 'rezultat_id' OR OLD.rezultat_id IS NOT NULL OR NEW.rezultat_id IS NULL
     OR OLD.creat_de <> auth.uid() THEN
    RAISE EXCEPTION 'ctc: o cheie de intenție primește rezultatul o singură dată' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_sudare_intentie_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_sudare_intentie_garda() IS 'CTC (trigger S9a): cheile de intenție — proveniența din auth.uid(); singura schimbare = rezultatul, o dată. 20270126a.';
CREATE TRIGGER trg_ctc_sudare_intentie_garda BEFORE INSERT OR UPDATE ON public.ctc_sudare_intentii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_intentie_garda();

-- istoricul: rândul de dinainte / de după la ORICE modificare a procedurilor, poansoanelor, execuțiilor și sudorilor (AFTER UPDATE, aceeași tranzacție)
CREATE FUNCTION public.fn_ctc_sudare_istoric_scrie() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  INSERT INTO public.ctc_sudare_istoric (tabel, rand_id, proiect_id, operatie, inainte, dupa, motiv, de)
  VALUES (TG_TABLE_NAME, NEW.id, (to_jsonb(NEW) ->> 'proiect_id')::bigint,
          CASE WHEN to_jsonb(NEW) ->> 'stare' IS DISTINCT FROM to_jsonb(OLD) ->> 'stare' THEN 'retragere' ELSE 'modificare' END,
          to_jsonb(OLD), to_jsonb(NEW), coalesce(to_jsonb(NEW) ->> 'motiv_retragere', to_jsonb(NEW) ->> 'motiv_modificare'), auth.uid());
  RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_sudare_istoric_scrie() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_sudare_istoric_scrie() IS 'CTC (trigger S9a, AFTER UPDATE): scrie în ctc_sudare_istoric rândul de dinainte și de după, motivul și contul. 20270126a.';
CREATE TRIGGER trg_ctc_sudare_istoric_procedura AFTER UPDATE ON public.ctc_proceduri_sudare FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_istoric_scrie();
CREATE TRIGGER trg_ctc_sudare_istoric_poanson AFTER UPDATE ON public.ctc_poansoane FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_istoric_scrie();
CREATE TRIGGER trg_ctc_sudare_istoric_executie AFTER UPDATE ON public.ctc_sudura_executii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_istoric_scrie();
CREATE TRIGGER trg_ctc_sudare_istoric_sudor AFTER UPDATE ON public.ctc_sudura_sudori FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_istoric_scrie();

CREATE FUNCTION public.fn_ctc_sudare_refuz_stergere() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  RAISE EXCEPTION 'ctc: % nu se șterge și nu se rescrie (datele S9a păstrează istoricul: se retrag / se înlocuiesc)', TG_TABLE_NAME USING ERRCODE = '23514';
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_sudare_refuz_stergere() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_sudare_refuz_stergere() IS 'CTC (trigger S9a): refuză DELETE / TRUNCATE pe tabelele S9a și UPDATE pe istoric. 20270126a.';
CREATE TRIGGER trg_ctc_sudare_proceduri_fara_stergere BEFORE DELETE ON public.ctc_proceduri_sudare FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();
CREATE TRIGGER trg_ctc_sudare_proceduri_fara_truncate BEFORE TRUNCATE ON public.ctc_proceduri_sudare FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();
CREATE TRIGGER trg_ctc_sudare_wps_wpqr_fara_stergere BEFORE DELETE ON public.ctc_wps_wpqr FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();
CREATE TRIGGER trg_ctc_sudare_wps_wpqr_fara_truncate BEFORE TRUNCATE ON public.ctc_wps_wpqr FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();
CREATE TRIGGER trg_ctc_sudare_poansoane_fara_stergere BEFORE DELETE ON public.ctc_poansoane FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();
CREATE TRIGGER trg_ctc_sudare_poansoane_fara_truncate BEFORE TRUNCATE ON public.ctc_poansoane FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();
CREATE TRIGGER trg_ctc_sudare_domeniu_fara_stergere BEFORE DELETE ON public.ctc_autorizatii_domeniu FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();
CREATE TRIGGER trg_ctc_sudare_domeniu_fara_truncate BEFORE TRUNCATE ON public.ctc_autorizatii_domeniu FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();
CREATE TRIGGER trg_ctc_sudare_executii_fara_stergere BEFORE DELETE ON public.ctc_sudura_executii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();
CREATE TRIGGER trg_ctc_sudare_executii_fara_truncate BEFORE TRUNCATE ON public.ctc_sudura_executii FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();
CREATE TRIGGER trg_ctc_sudare_sudori_fara_stergere BEFORE DELETE ON public.ctc_sudura_sudori FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();
CREATE TRIGGER trg_ctc_sudare_sudori_fara_truncate BEFORE TRUNCATE ON public.ctc_sudura_sudori FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();
CREATE TRIGGER trg_ctc_sudare_intentii_fara_stergere BEFORE DELETE ON public.ctc_sudare_intentii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();
CREATE TRIGGER trg_ctc_sudare_intentii_fara_truncate BEFORE TRUNCATE ON public.ctc_sudare_intentii FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();
CREATE TRIGGER trg_ctc_sudare_istoric_fara_modificare BEFORE UPDATE OR DELETE ON public.ctc_sudare_istoric FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();
CREATE TRIGGER trg_ctc_sudare_istoric_fara_truncate BEFORE TRUNCATE ON public.ctc_sudare_istoric FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();

-- ─── 5. RLS + drepturi: clienții doar citesc (authenticated, prin drept); anon / service_role nimic; scrierile doar prin RPC-uri ───────────────
ALTER TABLE public.ctc_proceduri_sudare ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_wps_wpqr ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_poansoane ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_autorizatii_domeniu ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_sudura_executii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_sudura_sudori ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_sudare_intentii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_sudare_istoric ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ctc_proceduri_sudare, public.ctc_wps_wpqr, public.ctc_poansoane, public.ctc_autorizatii_domeniu, public.ctc_sudura_executii,
  public.ctc_sudura_sudori, public.ctc_sudare_intentii, public.ctc_sudare_istoric FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.ctc_proceduri_sudare_id_seq, public.ctc_poansoane_id_seq, public.ctc_autorizatii_domeniu_id_seq, public.ctc_sudura_executii_id_seq,
  public.ctc_sudura_sudori_id_seq, public.ctc_sudare_istoric_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.ctc_proceduri_sudare, public.ctc_wps_wpqr, public.ctc_poansoane, public.ctc_autorizatii_domeniu, public.ctc_sudura_executii,
  public.ctc_sudura_sudori, public.ctc_sudare_intentii, public.ctc_sudare_istoric TO authenticated;
CREATE POLICY ctc_proceduri_sudare_select ON public.ctc_proceduri_sudare FOR SELECT TO authenticated USING (public.fn_ctc_drept(false));
CREATE POLICY ctc_wps_wpqr_select ON public.ctc_wps_wpqr FOR SELECT TO authenticated USING (public.fn_ctc_drept(false));
CREATE POLICY ctc_poansoane_select ON public.ctc_poansoane FOR SELECT TO authenticated USING (public.fn_ctc_drept(false));
CREATE POLICY ctc_autorizatii_domeniu_select ON public.ctc_autorizatii_domeniu FOR SELECT TO authenticated USING (public.fn_ctc_drept(false));
CREATE POLICY ctc_sudura_executii_select ON public.ctc_sudura_executii FOR SELECT TO authenticated
  USING (public.fn_ctc_drept(false) AND public.fn_executie_proiect_permis(proiect_id, false));
CREATE POLICY ctc_sudura_sudori_select ON public.ctc_sudura_sudori FOR SELECT TO authenticated
  USING (public.fn_ctc_drept(false) AND public.fn_executie_proiect_permis(proiect_id, false));
-- cheile proprii (L05: după un răspuns necunoscut ecranul își caută cheia în jurnal), doar cu dreptul CTC
CREATE POLICY ctc_sudare_intentii_select ON public.ctc_sudare_intentii FOR SELECT TO authenticated USING (creat_de = auth.uid() AND public.fn_ctc_drept(false));
CREATE POLICY ctc_sudare_istoric_select ON public.ctc_sudare_istoric FOR SELECT TO authenticated
  USING (public.fn_ctc_drept(false) AND (proiect_id IS NULL OR public.fn_executie_proiect_permis(proiect_id, false)));

-- ─── 6. Uneltele interne (EXECUTE doar proprietarul) ────────────────────────────────────────────────────────────────────────────────────
-- cheia intenției (L04): revendicare atomică ÎNAINTEA oricărui lock; NULL = cerere nouă, altfel rezultatul deja scris; altă cerere pe aceeași cheie = CT409
CREATE FUNCTION public.fn_ctc_sudare_intentie(p_cheie uuid, p_operatie text, p_amprenta text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_n integer; v_i public.ctc_sudare_intentii%ROWTYPE;
BEGIN
  IF p_cheie IS NULL THEN
    RAISE EXCEPTION 'ctc: lipsește cheia de intenție (UUID per acțiune, refolosită la reîncercare)' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.ctc_sudare_intentii (cheie, operatie, amprenta, creat_de) VALUES (p_cheie, p_operatie, p_amprenta, auth.uid())
  ON CONFLICT (cheie) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 1 THEN RETURN NULL; END IF;
  SELECT i.* INTO v_i FROM public.ctc_sudare_intentii i WHERE i.cheie = p_cheie;
  IF v_i.creat_de IS DISTINCT FROM auth.uid() OR v_i.operatie IS DISTINCT FROM p_operatie OR v_i.amprenta IS DISTINCT FROM p_amprenta OR v_i.rezultat_id IS NULL THEN
    RAISE EXCEPTION 'ctc: cheia de intenție a fost folosită pentru altă cerere; apelul acesta nu a executat nimic' USING ERRCODE = 'CT409';
  END IF;
  RETURN v_i.rezultat_id;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_sudare_intentie(uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_sudare_intentie(uuid, text, text) IS 'CTC (intern S9a): revendicarea cheii de intenție (L04); NULL = cerere nouă, altfel rezultatul deja scris; altă cerere pe aceeași cheie = CT409. 20270126a.';

-- PERIOADELE titularilor pe rolurile cu sursă, pe un proiect (D5; O SINGURĂ definiție, L19):
--   * rte / rts / sef_santier: deciziile HR pe proiect cu tipurile din roluri_hr, emise (stările din hr_stari_efect); începutul = data_efect; sfârșitul =
--     cel mai mic dintre data_efect_pana și (data_efect a primei decizii emise care o înlocuiește / revocă − 1 zi). perioada_sigura = fals dacă lipsește
--     data efectului / angajatul, dacă o decizie care o înlocuiește / revocă n-are dată, sau dacă e înlocuită / revocată fără succesor găsit și fără
--     data_efect_pana (HR nu închide singur perioada, inventarul S9a §1);
--   * ctc: rubrica ctc_responsabili (S2b) pe toate proiectele (decizia 6), de_la .. pana_la inclusiv (retragerea pune pana_la).
-- INVOKER, fără EXECUTE pentru clienți: o cheamă doar funcțiile DEFINER și garda de mai jos (ca proprietarul lor).
CREATE FUNCTION public.fn_ctc_titulari_perioade_interne(p_proiect bigint)
RETURNS TABLE (rol text, sursa text, employee_id integer, hr_decizie_id bigint, tip_cod text, de_la date, pana_la date, perioada_sigura boolean)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$
  WITH o AS (SELECT public.fn_ctc_sudare_optiuni() AS j),
  tipuri AS (SELECT r.key AS rol, x AS tip FROM o, jsonb_each(o.j -> 'roluri_hr') AS r, jsonb_array_elements_text(r.value) AS x),
  stari AS (SELECT x AS stare FROM o, jsonb_array_elements_text(o.j -> 'hr_stari_efect') AS x),
  d AS (
    SELECT t.rol, h.id, h.tip_cod, h.employee_id, h.data_efect, h.data_efect_pana, h.stare,
           (SELECT min(s.data_efect) FROM public.hr_decizii s
             WHERE (s.inlocuieste_id = h.id OR s.revoca_id = h.id) AND s.stare IN (SELECT stari.stare FROM stari)) AS succ_efect,
           EXISTS (SELECT 1 FROM public.hr_decizii s
                    WHERE (s.inlocuieste_id = h.id OR s.revoca_id = h.id) AND s.stare IN (SELECT stari.stare FROM stari) AND s.data_efect IS NULL) AS succ_fara_data
      FROM public.hr_decizii h JOIN tipuri t ON t.tip = h.tip_cod
     WHERE p_proiect IS NOT NULL AND h.nivel = 'proiect' AND h.proiect_id = p_proiect AND h.stare IN (SELECT stari.stare FROM stari))
  SELECT d.rol, 'hr_decizie'::text, d.employee_id::integer, d.id, d.tip_cod, d.data_efect, least(d.data_efect_pana, d.succ_efect - 1),
         (d.data_efect IS NOT NULL AND d.employee_id IS NOT NULL AND NOT d.succ_fara_data
          AND NOT (d.stare IN ('inlocuita', 'revocata') AND d.succ_efect IS NULL AND d.data_efect_pana IS NULL)
          AND (least(d.data_efect_pana, d.succ_efect - 1) IS NULL OR least(d.data_efect_pana, d.succ_efect - 1) >= d.data_efect))
    FROM d
  UNION ALL
  SELECT 'ctc'::text, 'rubrica_ctc'::text, r.employee_id::integer, NULL::bigint, NULL::text, r.de_la, r.pana_la, true
    FROM public.ctc_responsabili r
   WHERE p_proiect IS NOT NULL
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_titulari_perioade_interne(bigint) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_titulari_perioade_interne(bigint) IS 'CTC (intern S9a): perioadele titularilor pe rolurile cu sursă ale unui proiect — rte / rts / sef_santier din hr_decizii (sfârșitul derivat din decizia care o înlocuiește / revocă), ctc din rubrica ctc_responsabili; perioada_sigura = fals la date lipsă. Singura definiție (L19). 20270126a.';

-- titularii unui rol la o dată: perioadele care o pot conține (o perioadă cu început necunoscut intră, nesigură)
CREATE FUNCTION public.fn_ctc_titulari_interne(p_proiect bigint, p_rol text, p_data date)
RETURNS TABLE (rol text, sursa text, employee_id integer, hr_decizie_id bigint, tip_cod text, de_la date, pana_la date, perioada_sigura boolean)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$
  SELECT t.rol, t.sursa, t.employee_id, t.hr_decizie_id, t.tip_cod, t.de_la, t.pana_la, t.perioada_sigura
    FROM public.fn_ctc_titulari_perioade_interne(p_proiect) t
   WHERE p_data IS NOT NULL AND t.rol = p_rol AND (t.de_la IS NULL OR t.de_la <= p_data) AND (t.pana_la IS NULL OR p_data <= t.pana_la)
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_titulari_interne(bigint, text, date) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_titulari_interne(bigint, text, date) IS 'CTC (intern S9a): titularii unui rol pe proiect la o dată (filtrul perioadelor din fn_ctc_titulari_perioade_interne). 20270126a.';

-- ─── 7. RPC-urile (SECURITY DEFINER, proprietar postgres). Ordinea lock-urilor (L06): cheia intenției → lock-ul consultativ al obiectului →
--     rândul părinte FOR UPDATE / FOR KEY SHARE → rândurile copil. ───────────────────────────────────────────────────────────────────────
-- procedură nouă (WPS / WPQR). Numerele cu mai multe zecimale decât coloana = refuz (numeric(6,2) / (7,1) ar rotunji în tăcere); listele se
-- normalizează (unice, ordonate), o listă goală = refuz (lipsa = NULL). Un WPS se poate sprijini pe WPQR-uri ACTIVE (FOR KEY SHARE).
CREATE FUNCTION public.fn_ctc_procedura_adauga(p_cheie uuid, p_tip text, p_numar text, p_revizie text, p_data_emitere date, p_valabil_pana date,
  p_fara_expirare boolean, p_procedee text[], p_material_grupe text[], p_grosime_min numeric, p_grosime_max numeric, p_diametru_min numeric,
  p_diametru_max numeric, p_pozitii text[], p_tip_imbinare text[], p_wpqr bigint[], p_observatii text)
RETURNS public.ctc_proceduri_sudare
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_p public.ctc_proceduri_sudare%ROWTYPE; v_wpqr bigint[]; v_n integer;
BEGIN
  IF NOT public.fn_ctc_drept(true) THEN
    RAISE EXCEPTION 'ctc: procedurile de sudare cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_tip IS NULL OR p_numar IS NULL OR btrim(p_numar) = '' OR p_fara_expirare IS NULL THEN
    RAISE EXCEPTION 'ctc: procedura cere tipul, numărul și alegerea „fără expirare”' USING ERRCODE = '22023';
  END IF;
  IF cardinality(p_procedee) = 0 OR cardinality(p_material_grupe) = 0 OR cardinality(p_pozitii) = 0 OR cardinality(p_tip_imbinare) = 0 THEN
    RAISE EXCEPTION 'ctc: o listă a domeniului e goală (lipsa se trimite ca NULL = necunoscut)' USING ERRCODE = '22023';
  END IF;
  IF p_grosime_min <> round(p_grosime_min, 2) OR p_grosime_max <> round(p_grosime_max, 2) OR p_diametru_min <> round(p_diametru_min, 1)
     OR p_diametru_max <> round(p_diametru_max, 1) THEN
    RAISE EXCEPTION 'ctc: grosimea are cel mult 2 zecimale, diametrul cel mult 1' USING ERRCODE = '22023';
  END IF;
  IF p_wpqr IS NOT NULL AND (p_tip <> 'wps' OR array_position(p_wpqr, NULL) IS NOT NULL) THEN
    RAISE EXCEPTION 'ctc: doar un WPS se sprijină pe WPQR-uri (lista fără goluri)' USING ERRCODE = '22023';
  END IF;
  v_wpqr := ARRAY(SELECT DISTINCT w FROM unnest(coalesce(p_wpqr, '{}'::bigint[])) AS w ORDER BY w);
  v_rez := public.fn_ctc_sudare_intentie(p_cheie, 'procedura_adauga', md5(jsonb_build_array(p_tip, btrim(p_numar), btrim(coalesce(p_revizie, '')), p_data_emitere,
             p_valabil_pana, p_fara_expirare, p_procedee, p_material_grupe, p_grosime_min, p_grosime_max, p_diametru_min, p_diametru_max, p_pozitii,
             p_tip_imbinare, v_wpqr, nullif(btrim(coalesce(p_observatii, '')), ''))::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_p FROM public.ctc_proceduri_sudare x WHERE x.id = v_rez; RETURN v_p; END IF;
  SELECT count(*) INTO v_n FROM (SELECT x.id FROM public.ctc_proceduri_sudare x WHERE x.id = ANY (v_wpqr) AND x.tip = 'wpqr' AND x.stare = 'activa' FOR KEY SHARE) AS q;
  IF v_n <> cardinality(v_wpqr) THEN
    RAISE EXCEPTION 'ctc: un WPQR din listă nu există, nu e WPQR sau e retras' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.ctc_proceduri_sudare (tip, numar, revizie, data_emitere, valabil_pana, fara_expirare, procedee, material_grupe, grosime_min_mm, grosime_max_mm,
                                           diametru_min_mm, diametru_max_mm, pozitii, tip_imbinare, observatii, creat_de)
  VALUES (p_tip, btrim(p_numar), btrim(coalesce(p_revizie, '')), p_data_emitere, p_valabil_pana, p_fara_expirare,
          CASE WHEN p_procedee IS NULL THEN NULL ELSE ARRAY(SELECT DISTINCT x FROM unnest(p_procedee) AS x ORDER BY x) END,
          CASE WHEN p_material_grupe IS NULL THEN NULL ELSE ARRAY(SELECT DISTINCT x FROM unnest(p_material_grupe) AS x ORDER BY x) END,
          p_grosime_min, p_grosime_max, p_diametru_min, p_diametru_max,
          CASE WHEN p_pozitii IS NULL THEN NULL ELSE ARRAY(SELECT DISTINCT x FROM unnest(p_pozitii) AS x ORDER BY x) END,
          CASE WHEN p_tip_imbinare IS NULL THEN NULL ELSE ARRAY(SELECT DISTINCT x FROM unnest(p_tip_imbinare) AS x ORDER BY x) END,
          nullif(btrim(coalesce(p_observatii, '')), ''), auth.uid())
  RETURNING * INTO v_p;
  INSERT INTO public.ctc_wps_wpqr (wps_id, wpqr_id, creat_de) SELECT v_p.id, w, auth.uid() FROM unnest(v_wpqr) AS w;
  UPDATE public.ctc_sudare_intentii i SET rezultat_id = v_p.id WHERE i.cheie = p_cheie;
  RETURN v_p;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_procedura_adauga(uuid, text, text, text, date, date, boolean, text[], text[], numeric, numeric, numeric, numeric, text[], text[], bigint[], text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_procedura_adauga(uuid, text, text, text, date, date, boolean, text[], text[], numeric, numeric, numeric, numeric, text[], text[], bigint[], text)
  TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_procedura_adauga(uuid, text, text, text, date, date, boolean, text[], text[], numeric, numeric, numeric, numeric, text[], text[], bigint[], text)
  IS 'CTC (S9a): WPS / WPQR nou al firmei, cu domeniul enumerat (NULL = necunoscut) și, la WPS, WPQR-urile active pe care se sprijină. Procedură vie dublă = 23505; fără drept = 42501. 20270126a.';

-- scanul unei proceduri active: fișierul există deja în ctc-documente, sub proceduri/<id>/ (calea e a procedurii, L09)
CREATE FUNCTION public.fn_ctc_procedura_scan(p_cheie uuid, p_procedura bigint, p_cale text) RETURNS public.ctc_proceduri_sudare
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_p public.ctc_proceduri_sudare%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_drept(true) THEN
    RAISE EXCEPTION 'ctc: procedurile de sudare cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_procedura IS NULL OR p_cale IS NULL OR left(p_cale, length('proceduri/' || p_procedura || '/')) <> 'proceduri/' || p_procedura || '/' THEN
    RAISE EXCEPTION 'ctc: scanul stă sub proceduri/<procedură>/' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_sudare_intentie(p_cheie, 'procedura_scan', md5(jsonb_build_array(p_procedura, p_cale)::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_p FROM public.ctc_proceduri_sudare x WHERE x.id = v_rez; RETURN v_p; END IF;
  SELECT x.* INTO v_p FROM public.ctc_proceduri_sudare x WHERE x.id = p_procedura FOR UPDATE;
  IF v_p.id IS NULL OR v_p.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: procedura nu există sau e retrasă' USING ERRCODE = '23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'ctc-documente' AND o.name = p_cale) THEN
    RAISE EXCEPTION 'ctc: fișierul scanului nu există în arhiva CTC' USING ERRCODE = '23514';
  END IF;
  UPDATE public.ctc_proceduri_sudare x SET fisier_path = p_cale WHERE x.id = p_procedura RETURNING * INTO v_p;
  UPDATE public.ctc_sudare_intentii i SET rezultat_id = v_p.id WHERE i.cheie = p_cheie;
  RETURN v_p;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_procedura_scan(uuid, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_procedura_scan(uuid, bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_procedura_scan(uuid, bigint, text) IS 'CTC (S9a): scanul unei proceduri active (fișier existent în ctc-documente, sub proceduri/<id>/). Fără drept = 42501. 20270126a.';

CREATE FUNCTION public.fn_ctc_procedura_retrage(p_cheie uuid, p_procedura bigint, p_motiv text) RETURNS public.ctc_proceduri_sudare
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_p public.ctc_proceduri_sudare%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_drept(true) THEN
    RAISE EXCEPTION 'ctc: procedurile de sudare cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul retragerii lipsește sau e prea lung (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_sudare_intentie(p_cheie, 'procedura_retrage', md5(jsonb_build_array(p_procedura, btrim(p_motiv))::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_p FROM public.ctc_proceduri_sudare x WHERE x.id = v_rez; RETURN v_p; END IF;
  SELECT x.* INTO v_p FROM public.ctc_proceduri_sudare x WHERE x.id = p_procedura FOR UPDATE;
  IF v_p.id IS NULL OR v_p.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: procedura nu există sau e deja retrasă' USING ERRCODE = '23514'; END IF;
  UPDATE public.ctc_proceduri_sudare x SET stare = 'retrasa', motiv_retragere = btrim(p_motiv) WHERE x.id = p_procedura RETURNING * INTO v_p;
  UPDATE public.ctc_sudare_intentii i SET rezultat_id = v_p.id WHERE i.cheie = p_cheie;
  RETURN v_p;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_procedura_retrage(uuid, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_procedura_retrage(uuid, bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_procedura_retrage(uuid, bigint, text) IS 'CTC (S9a): retragerea cu motiv a unei proceduri (execuțiile care o folosesc rămân; verificarea o arată retrasă). Fără drept = 42501. 20270126a.';

-- poanson nou: codul normalizat (majuscule), titularul existent (angajat SAU extern); lock-ul consultativ al codului, apoi garda verifică suprapunerea
CREATE FUNCTION public.fn_ctc_poanson_adauga(p_cheie uuid, p_cod text, p_employee integer, p_extern bigint, p_de_la date, p_pana_la date)
RETURNS public.ctc_poansoane
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_cod text := upper(btrim(coalesce(p_cod, ''))); v_x public.ctc_poansoane%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_drept(true) THEN
    RAISE EXCEPTION 'ctc: registrul poansoanelor cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF v_cod !~ (public.fn_ctc_sudare_optiuni() ->> 'poanson_re') OR p_de_la IS NULL OR (p_employee IS NULL) = (p_extern IS NULL) THEN
    RAISE EXCEPTION 'ctc: poansonul cere un cod valid (litere / cifre / „.” / „-”, max. 20), data de început și exact un titular' USING ERRCODE = '22023';
  END IF;
  IF p_pana_la IS NOT NULL AND p_pana_la < p_de_la THEN RAISE EXCEPTION 'ctc: perioada poansonului e inversată' USING ERRCODE = '22023'; END IF;
  v_rez := public.fn_ctc_sudare_intentie(p_cheie, 'poanson_adauga', md5(jsonb_build_array(v_cod, p_employee, p_extern, p_de_la, p_pana_la)::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_x FROM public.ctc_poansoane x WHERE x.id = v_rez; RETURN v_x; END IF;
  IF p_employee IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_employee) THEN
    RAISE EXCEPTION 'ctc: angajatul nu există' USING ERRCODE = '23514';
  END IF;
  IF p_extern IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.hr_personal_extern e WHERE e.id = p_extern) THEN
    RAISE EXCEPTION 'ctc: persoana externă nu există' USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ctc_poanson:' || v_cod, 0));
  INSERT INTO public.ctc_poansoane (cod, employee_id, extern_id, de_la, pana_la, creat_de, actualizat_de)
  VALUES (v_cod, p_employee, p_extern, p_de_la, p_pana_la, auth.uid(), auth.uid())
  RETURNING * INTO v_x;
  UPDATE public.ctc_sudare_intentii i SET rezultat_id = v_x.id WHERE i.cheie = p_cheie;
  RETURN v_x;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_poanson_adauga(uuid, text, integer, bigint, date, date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_poanson_adauga(uuid, text, integer, bigint, date, date) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_poanson_adauga(uuid, text, integer, bigint, date, date) IS 'CTC (S9a): poanson nou în registrul firmei (cod, titular angajat sau extern, perioadă). Același cod cu alt titular în aceeași perioadă = 23505; fără drept = 42501. 20270126a.';

-- sfârșitul perioadei unui poanson activ (cel puțin începutul); garda reverifică suprapunerea (o prelungire nu poate acoperi alt titular)
CREATE FUNCTION public.fn_ctc_poanson_inchide(p_cheie uuid, p_poanson bigint, p_pana_la date) RETURNS public.ctc_poansoane
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_cod text; v_x public.ctc_poansoane%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_drept(true) THEN
    RAISE EXCEPTION 'ctc: registrul poansoanelor cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_poanson IS NULL OR p_pana_la IS NULL THEN RAISE EXCEPTION 'ctc: închiderea cere poansonul și data de sfârșit' USING ERRCODE = '22023'; END IF;
  v_rez := public.fn_ctc_sudare_intentie(p_cheie, 'poanson_inchide', md5(jsonb_build_array(p_poanson, p_pana_la)::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_x FROM public.ctc_poansoane x WHERE x.id = v_rez; RETURN v_x; END IF;
  SELECT x.cod INTO v_cod FROM public.ctc_poansoane x WHERE x.id = p_poanson;
  IF v_cod IS NULL THEN RAISE EXCEPTION 'ctc: poansonul nu există' USING ERRCODE = '23514'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ctc_poanson:' || v_cod, 0));
  SELECT x.* INTO v_x FROM public.ctc_poansoane x WHERE x.id = p_poanson FOR UPDATE;
  IF v_x.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: poansonul e retras' USING ERRCODE = '23514'; END IF;
  IF p_pana_la < v_x.de_la THEN RAISE EXCEPTION 'ctc: sfârșitul e înaintea începutului (%)', v_x.de_la USING ERRCODE = '22023'; END IF;
  UPDATE public.ctc_poansoane x SET pana_la = p_pana_la WHERE x.id = p_poanson RETURNING * INTO v_x;
  UPDATE public.ctc_sudare_intentii i SET rezultat_id = v_x.id WHERE i.cheie = p_cheie;
  RETURN v_x;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_poanson_inchide(uuid, bigint, date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_poanson_inchide(uuid, bigint, date) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_poanson_inchide(uuid, bigint, date) IS 'CTC (S9a): sfârșitul perioadei unui poanson activ (istoric în ctc_sudare_istoric); suprapunerea cu alt titular = 23505. Fără drept = 42501. 20270126a.';

CREATE FUNCTION public.fn_ctc_poanson_retrage(p_cheie uuid, p_poanson bigint, p_motiv text) RETURNS public.ctc_poansoane
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_cod text; v_x public.ctc_poansoane%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_drept(true) THEN
    RAISE EXCEPTION 'ctc: registrul poansoanelor cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul retragerii lipsește sau e prea lung (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_sudare_intentie(p_cheie, 'poanson_retrage', md5(jsonb_build_array(p_poanson, btrim(p_motiv))::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_x FROM public.ctc_poansoane x WHERE x.id = v_rez; RETURN v_x; END IF;
  SELECT x.cod INTO v_cod FROM public.ctc_poansoane x WHERE x.id = p_poanson;
  IF v_cod IS NULL THEN RAISE EXCEPTION 'ctc: poansonul nu există' USING ERRCODE = '23514'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ctc_poanson:' || v_cod, 0));
  SELECT x.* INTO v_x FROM public.ctc_poansoane x WHERE x.id = p_poanson FOR UPDATE;
  IF v_x.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: poansonul e deja retras' USING ERRCODE = '23514'; END IF;
  UPDATE public.ctc_poansoane x SET stare = 'retrasa', motiv_retragere = btrim(p_motiv) WHERE x.id = p_poanson RETURNING * INTO v_x;
  UPDATE public.ctc_sudare_intentii i SET rezultat_id = v_x.id WHERE i.cheie = p_cheie;
  RETURN v_x;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_poanson_retrage(uuid, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_poanson_retrage(uuid, bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_poanson_retrage(uuid, bigint, text) IS 'CTC (S9a): retragerea cu motiv a unui rând greșit din registrul poansoanelor (sudorii legați prin el rămân; verificarea nu-l mai propune). Fără drept = 42501. 20270126a.';

-- domeniul confirmat al unei autorizații de sudor (decizia 4): prima confirmare = versiunea 1 (p_versiune_curenta NULL); corectura = CAS pe versiunea
-- vie (alta = 40001, nimic scris) + motiv → versiunea veche „inlocuita”. Autorizația: existentă, neștearsă, de sudor (citită ca proprietar; HR neatins).
CREATE FUNCTION public.fn_ctc_domeniu_confirma(p_cheie uuid, p_autorizatie bigint, p_procedee text[], p_grosime_min numeric, p_grosime_max numeric,
  p_diametru_min numeric, p_diametru_max numeric, p_versiune_curenta integer, p_motiv text, p_observatii text)
RETURNS public.ctc_autorizatii_domeniu
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_v public.ctc_autorizatii_domeniu%ROWTYPE; v_n public.ctc_autorizatii_domeniu%ROWTYPE; v_motiv text := nullif(btrim(coalesce(p_motiv, '')), '');
BEGIN
  IF NOT public.fn_ctc_drept(true) THEN
    RAISE EXCEPTION 'ctc: confirmarea domeniului cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_autorizatie IS NULL OR cardinality(p_procedee) = 0 THEN
    RAISE EXCEPTION 'ctc: confirmarea cere autorizația; lista proceselor nu e goală (lipsa = NULL)' USING ERRCODE = '22023';
  END IF;
  IF p_grosime_min <> round(p_grosime_min, 2) OR p_grosime_max <> round(p_grosime_max, 2) OR p_diametru_min <> round(p_diametru_min, 1)
     OR p_diametru_max <> round(p_diametru_max, 1) THEN
    RAISE EXCEPTION 'ctc: grosimea are cel mult 2 zecimale, diametrul cel mult 1' USING ERRCODE = '22023';
  END IF;
  IF (p_versiune_curenta IS NULL) <> (v_motiv IS NULL) OR length(v_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: prima confirmare nu are motiv; o corectură cere versiunea curentă și motivul (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_sudare_intentie(p_cheie, 'domeniu_confirma', md5(jsonb_build_array(p_autorizatie, p_procedee, p_grosime_min, p_grosime_max, p_diametru_min,
             p_diametru_max, p_versiune_curenta, v_motiv, nullif(btrim(coalesce(p_observatii, '')), ''))::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_n FROM public.ctc_autorizatii_domeniu x WHERE x.id = v_rez; RETURN v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.hr_autorizatii a JOIN public.hr_autorizatii_tipuri t ON t.id = a.tip_id
                  WHERE a.id = p_autorizatie AND a.deleted_at IS NULL AND t.categorie = 'sudura') THEN
    RAISE EXCEPTION 'ctc: autorizația nu există, e ștearsă sau nu e de sudor' USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ctc_domeniu:' || p_autorizatie, 0));
  SELECT x.* INTO v_v FROM public.ctc_autorizatii_domeniu x WHERE x.autorizatie_id = p_autorizatie AND x.stare = 'activa' FOR UPDATE;
  IF v_v.versiune IS DISTINCT FROM p_versiune_curenta THEN
    RAISE EXCEPTION 'ctc: domeniul autorizației s-a schimbat între timp (versiunea vie e %); reîncarcă', coalesce(v_v.versiune::text, 'niciuna') USING ERRCODE = '40001';
  END IF;
  IF v_v.id IS NOT NULL THEN UPDATE public.ctc_autorizatii_domeniu x SET stare = 'inlocuita' WHERE x.id = v_v.id; END IF;
  INSERT INTO public.ctc_autorizatii_domeniu (autorizatie_id, versiune, procedee, grosime_min_mm, grosime_max_mm, diametru_min_mm, diametru_max_mm, observatii, motiv, creat_de)
  VALUES (p_autorizatie, coalesce(v_v.versiune, 0) + 1,
          CASE WHEN p_procedee IS NULL THEN NULL ELSE ARRAY(SELECT DISTINCT x FROM unnest(p_procedee) AS x ORDER BY x) END,
          p_grosime_min, p_grosime_max, p_diametru_min, p_diametru_max, nullif(btrim(coalesce(p_observatii, '')), ''), v_motiv, auth.uid())
  RETURNING * INTO v_n;
  UPDATE public.ctc_sudare_intentii i SET rezultat_id = v_n.id WHERE i.cheie = p_cheie;
  RETURN v_n;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_domeniu_confirma(uuid, bigint, text[], numeric, numeric, numeric, numeric, integer, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_domeniu_confirma(uuid, bigint, text[], numeric, numeric, numeric, numeric, integer, text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_domeniu_confirma(uuid, bigint, text[], numeric, numeric, numeric, numeric, integer, text, text) IS 'CTC (S9a): confirmarea de pe scan a domeniului unei autorizații de sudor (procese, grosime, diametru; NULL = necunoscut); corectura = CAS pe versiune (40001) + motiv. Fără drept = 42501. 20270126a.';

-- execuția unei suduri (deciziile 3 + 5): creare (p_versiune NULL; una vie pe (sudură, remediere), altfel 40001) sau corectură (CAS pe versiune + motiv).
-- Dreptul: scrierea CTC + accesul pe proiectul sudurii în Execuție (o sudură inexistentă și una pe un proiect nepermis dau același 42501, fără oracol).
CREATE FUNCTION public.fn_ctc_executie_salveaza(p_cheie uuid, p_sudura bigint, p_remediere integer, p_data date, p_procedura bigint, p_procedee text[],
  p_grosime numeric, p_diametru numeric, p_observatii text, p_versiune integer, p_motiv text)
RETURNS public.ctc_sudura_executii
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_proiect bigint; v_e public.ctc_sudura_executii%ROWTYPE; v_motiv text := nullif(btrim(coalesce(p_motiv, '')), '');
  v_procedee text[]; v_obs text := nullif(btrim(coalesce(p_observatii, '')), '');
BEGIN
  IF NOT public.fn_ctc_drept(true) THEN
    RAISE EXCEPTION 'ctc: execuțiile cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  SELECT s.proiect_id INTO v_proiect FROM public.izo_suduri s WHERE s.id = p_sudura;
  IF v_proiect IS NULL OR NOT public.fn_executie_proiect_permis(v_proiect, false) THEN
    RAISE EXCEPTION 'ctc: execuțiile cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_remediere IS NULL OR p_remediere < 0 OR p_remediere > (public.fn_ctc_sudare_optiuni() ->> 'remediere_max')::integer THEN
    RAISE EXCEPTION 'ctc: numărul remedierii e 0 (inițiala) … 9' USING ERRCODE = '22023';
  END IF;
  IF p_data IS NOT NULL AND (p_data > (now() AT TIME ZONE 'Europe/Bucharest')::date OR p_data < DATE '2000-01-01') THEN
    RAISE EXCEPTION 'ctc: data execuției e în viitor sau înainte de 2000' USING ERRCODE = '22023';
  END IF;
  IF cardinality(p_procedee) = 0 OR p_grosime <> round(p_grosime, 2) OR p_diametru <> round(p_diametru, 1) THEN
    RAISE EXCEPTION 'ctc: lista proceselor nu e goală (lipsa = NULL); grosimea are cel mult 2 zecimale, diametrul cel mult 1' USING ERRCODE = '22023';
  END IF;
  IF (p_versiune IS NULL) <> (v_motiv IS NULL) OR length(v_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: crearea nu are motiv; o corectură cere versiunea citită și motivul (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_procedee := CASE WHEN p_procedee IS NULL THEN NULL ELSE ARRAY(SELECT DISTINCT x FROM unnest(p_procedee) AS x ORDER BY x) END;
  v_rez := public.fn_ctc_sudare_intentie(p_cheie, 'executie_salveaza', md5(jsonb_build_array(p_sudura, p_remediere, p_data, p_procedura, v_procedee, p_grosime,
             p_diametru, v_obs, p_versiune, v_motiv)::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_e FROM public.ctc_sudura_executii x WHERE x.id = v_rez; RETURN v_e; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ctc_sudura:' || p_sudura, 0));
  IF p_procedura IS NOT NULL THEN
    PERFORM 1 FROM public.ctc_proceduri_sudare x WHERE x.id = p_procedura AND x.stare = 'activa' FOR KEY SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'ctc: procedura aleasă nu există sau e retrasă' USING ERRCODE = '23514'; END IF;
  END IF;
  SELECT x.* INTO v_e FROM public.ctc_sudura_executii x WHERE x.sudura_id = p_sudura AND x.remediere = p_remediere AND x.stare = 'activa' FOR UPDATE;
  IF v_e.versiune IS DISTINCT FROM p_versiune THEN
    RAISE EXCEPTION 'ctc: execuția s-a schimbat între timp (versiunea vie e %); reîncarcă', coalesce(v_e.versiune::text, 'niciuna') USING ERRCODE = '40001';
  END IF;
  IF v_e.id IS NULL THEN
    INSERT INTO public.ctc_sudura_executii (sudura_id, proiect_id, tronson_id, remediere, data_executie, procedura_id, procedee_ctc, grosime_ctc_mm, diametru_ctc_mm,
                                            observatii, creat_de, actualizat_de)
    VALUES (p_sudura, v_proiect, 0, p_remediere, p_data, p_procedura, v_procedee, p_grosime, p_diametru, v_obs, auth.uid(), auth.uid())
    RETURNING * INTO v_e;
  ELSE
    UPDATE public.ctc_sudura_executii x SET data_executie = p_data, procedura_id = p_procedura, procedee_ctc = v_procedee, grosime_ctc_mm = p_grosime,
           diametru_ctc_mm = p_diametru, observatii = v_obs, versiune = x.versiune + 1, motiv_modificare = v_motiv
     WHERE x.id = v_e.id RETURNING * INTO v_e;
  END IF;
  UPDATE public.ctc_sudare_intentii i SET rezultat_id = v_e.id WHERE i.cheie = p_cheie;
  RETURN v_e;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_executie_salveaza(uuid, bigint, integer, date, bigint, text[], numeric, numeric, text, integer, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_executie_salveaza(uuid, bigint, integer, date, bigint, text[], numeric, numeric, text, integer, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_executie_salveaza(uuid, bigint, integer, date, bigint, text[], numeric, numeric, text, integer, text) IS 'CTC (S9a): execuția unei suduri (inițiala / remedierea): creare sau corectură cu CAS pe versiune (40001) și motiv; data, procedura, corecturile procesului / grosimii / diametrului. Fără drept = 42501. 20270126a.';

-- retragerea unei execuții: doar fără sudori activi (se retrag întâi, explicit)
CREATE FUNCTION public.fn_ctc_executie_retrage(p_cheie uuid, p_executie bigint, p_motiv text) RETURNS public.ctc_sudura_executii
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_e public.ctc_sudura_executii%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_drept(true) THEN
    RAISE EXCEPTION 'ctc: execuțiile cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  SELECT x.* INTO v_e FROM public.ctc_sudura_executii x WHERE x.id = p_executie;
  IF v_e.id IS NULL OR NOT public.fn_executie_proiect_permis(v_e.proiect_id, false) THEN
    RAISE EXCEPTION 'ctc: execuțiile cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul retragerii lipsește sau e prea lung (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_sudare_intentie(p_cheie, 'executie_retrage', md5(jsonb_build_array(p_executie, btrim(p_motiv))::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_e FROM public.ctc_sudura_executii x WHERE x.id = v_rez; RETURN v_e; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ctc_sudura:' || v_e.sudura_id, 0));
  SELECT x.* INTO v_e FROM public.ctc_sudura_executii x WHERE x.id = p_executie FOR UPDATE;
  IF v_e.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: execuția e deja retrasă' USING ERRCODE = '23514'; END IF;
  IF EXISTS (SELECT 1 FROM public.ctc_sudura_sudori z WHERE z.executie_id = p_executie AND z.stare = 'activa') THEN
    RAISE EXCEPTION 'ctc: execuția are sudori activi; se retrag întâi sudorii' USING ERRCODE = '23514';
  END IF;
  UPDATE public.ctc_sudura_executii x SET stare = 'retrasa', motiv_retragere = btrim(p_motiv) WHERE x.id = p_executie RETURNING * INTO v_e;
  UPDATE public.ctc_sudare_intentii i SET rezultat_id = v_e.id WHERE i.cheie = p_cheie;
  RETURN v_e;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_executie_retrage(uuid, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_executie_retrage(uuid, bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_executie_retrage(uuid, bigint, text) IS 'CTC (S9a): retragerea cu motiv a unei execuții fără sudori activi. Fără drept = 42501. 20270126a.';

-- sudor pe execuție: titularul existent (angajat SAU extern); autorizația (opțională) = de sudor, neștearsă, A TITULARULUI; poansonul (opțional) = activ, al
-- titularului (sursa „poanson”), altfel „manual”. Aceeași persoană vie de două ori pe execuție = 23505 (indexurile unice).
CREATE FUNCTION public.fn_ctc_sudor_adauga(p_cheie uuid, p_executie bigint, p_employee integer, p_extern bigint, p_autorizatie bigint, p_poanson bigint)
RETURNS public.ctc_sudura_sudori
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_e public.ctc_sudura_executii%ROWTYPE; v_z public.ctc_sudura_sudori%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_drept(true) THEN
    RAISE EXCEPTION 'ctc: sudorii cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  SELECT x.* INTO v_e FROM public.ctc_sudura_executii x WHERE x.id = p_executie;
  IF v_e.id IS NULL OR NOT public.fn_executie_proiect_permis(v_e.proiect_id, false) THEN
    RAISE EXCEPTION 'ctc: sudorii cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF (p_employee IS NULL) = (p_extern IS NULL) THEN
    RAISE EXCEPTION 'ctc: sudorul e exact o persoană (angajat sau extern)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_sudare_intentie(p_cheie, 'sudor_adauga', md5(jsonb_build_array(p_executie, p_employee, p_extern, p_autorizatie, p_poanson)::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_z FROM public.ctc_sudura_sudori x WHERE x.id = v_rez; RETURN v_z; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ctc_sudura:' || v_e.sudura_id, 0));
  SELECT x.* INTO v_e FROM public.ctc_sudura_executii x WHERE x.id = p_executie FOR UPDATE;
  IF v_e.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: execuția e retrasă' USING ERRCODE = '23514'; END IF;
  IF p_employee IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_employee) THEN
    RAISE EXCEPTION 'ctc: angajatul nu există' USING ERRCODE = '23514';
  END IF;
  IF p_extern IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.hr_personal_extern e WHERE e.id = p_extern) THEN
    RAISE EXCEPTION 'ctc: persoana externă nu există' USING ERRCODE = '23514';
  END IF;
  IF p_autorizatie IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.hr_autorizatii a JOIN public.hr_autorizatii_tipuri t ON t.id = a.tip_id
        WHERE a.id = p_autorizatie AND a.deleted_at IS NULL AND t.categorie = 'sudura'
          AND a.employee_id::bigint IS NOT DISTINCT FROM p_employee::bigint AND a.extern_id::bigint IS NOT DISTINCT FROM p_extern) THEN
    RAISE EXCEPTION 'ctc: autorizația nu există, e ștearsă, nu e de sudor sau nu e a acestei persoane' USING ERRCODE = '23514';
  END IF;
  IF p_poanson IS NOT NULL THEN
    PERFORM 1 FROM public.ctc_poansoane x WHERE x.id = p_poanson AND x.stare = 'activa'
       AND x.employee_id IS NOT DISTINCT FROM p_employee AND x.extern_id IS NOT DISTINCT FROM p_extern FOR KEY SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'ctc: poansonul nu există, e retras sau nu e al acestei persoane' USING ERRCODE = '23514'; END IF;
  END IF;
  INSERT INTO public.ctc_sudura_sudori (executie_id, proiect_id, employee_id, extern_id, autorizatie_id, poanson_id, sursa, creat_de)
  VALUES (p_executie, v_e.proiect_id, p_employee, p_extern, p_autorizatie, p_poanson, CASE WHEN p_poanson IS NULL THEN 'manual' ELSE 'poanson' END, auth.uid())
  RETURNING * INTO v_z;
  UPDATE public.ctc_sudare_intentii i SET rezultat_id = v_z.id WHERE i.cheie = p_cheie;
  RETURN v_z;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_sudor_adauga(uuid, bigint, integer, bigint, bigint, bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_sudor_adauga(uuid, bigint, integer, bigint, bigint, bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_sudor_adauga(uuid, bigint, integer, bigint, bigint, bigint) IS 'CTC (S9a): sudor pe o execuție activă (angajat sau extern), cu autorizația lui (opțional) și poansonul din registru (opțional). Persoană dublă = 23505; fără drept = 42501. 20270126a.';

CREATE FUNCTION public.fn_ctc_sudor_retrage(p_cheie uuid, p_sudor bigint, p_motiv text) RETURNS public.ctc_sudura_sudori
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_z public.ctc_sudura_sudori%ROWTYPE; v_sudura bigint;
BEGIN
  IF NOT public.fn_ctc_drept(true) THEN
    RAISE EXCEPTION 'ctc: sudorii cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  SELECT x.* INTO v_z FROM public.ctc_sudura_sudori x WHERE x.id = p_sudor;
  IF v_z.id IS NULL OR NOT public.fn_executie_proiect_permis(v_z.proiect_id, false) THEN
    RAISE EXCEPTION 'ctc: sudorii cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul retragerii lipsește sau e prea lung (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_sudare_intentie(p_cheie, 'sudor_retrage', md5(jsonb_build_array(p_sudor, btrim(p_motiv))::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_z FROM public.ctc_sudura_sudori x WHERE x.id = v_rez; RETURN v_z; END IF;
  SELECT e.sudura_id INTO v_sudura FROM public.ctc_sudura_executii e WHERE e.id = v_z.executie_id;
  PERFORM pg_advisory_xact_lock(hashtextextended('ctc_sudura:' || v_sudura, 0));
  PERFORM 1 FROM public.ctc_sudura_executii e WHERE e.id = v_z.executie_id FOR UPDATE;
  SELECT x.* INTO v_z FROM public.ctc_sudura_sudori x WHERE x.id = p_sudor FOR UPDATE;
  IF v_z.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: sudorul e deja retras' USING ERRCODE = '23514'; END IF;
  UPDATE public.ctc_sudura_sudori x SET stare = 'retrasa', motiv_retragere = btrim(p_motiv) WHERE x.id = p_sudor RETURNING * INTO v_z;
  UPDATE public.ctc_sudare_intentii i SET rezultat_id = v_z.id WHERE i.cheie = p_cheie;
  RETURN v_z;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_sudor_retrage(uuid, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_sudor_retrage(uuid, bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_sudor_retrage(uuid, bigint, text) IS 'CTC (S9a): retragerea cu motiv a unui sudor de pe execuție (schimbarea autorizației = retragere + rând nou). Fără drept = 42501. 20270126a.';

-- ─── 8. Citirile (SECURITY DEFINER, STABLE; cont fără drept = 42501, nu listă goală — L18) ────────────────────────────────────────────────
-- persoanele cu autorizații de sudor (neșterse) sau cu poansoane în registru: numele (și firma, la extern), autorizațiile cu câmpurile profesionale din HR
-- și domeniul confirmat de CTC. FĂRĂ CNP / contact / alte câmpuri HR (ca 20261222b).
CREATE FUNCTION public.fn_ctc_sudori_persoane()
RETURNS TABLE (employee_id integer, extern_id bigint, nume text, firma text, autorizatii jsonb, poansoane jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF NOT public.fn_ctc_drept(false) THEN
    RAISE EXCEPTION 'ctc: sudorii cer acces la modulul CTC' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH a AS (
    SELECT x.employee_id::integer AS emp, x.extern_id::bigint AS ext, x.id::bigint AS id, x.numar_autorizatie::text AS numar, x.emitent::text AS emitent,
           x.data_emitere, x.data_expirare, coalesce(x.fara_expirare, false) AS fara_expirare, x.procedeu_sudura::text AS procedeu_hr,
           x.diametru_teava_mm::numeric AS diametru_hr, (x.inlocuita_de_id IS NOT NULL) AS inlocuita
      FROM public.hr_autorizatii x JOIN public.hr_autorizatii_tipuri t ON t.id = x.tip_id
     WHERE x.deleted_at IS NULL AND t.categorie = 'sudura' AND (x.employee_id IS NOT NULL OR x.extern_id IS NOT NULL)),
  pers AS (SELECT a.emp, a.ext FROM a UNION SELECT p.employee_id, p.extern_id FROM public.ctc_poansoane p)
  SELECT pers.emp, pers.ext, coalesce(e.name, x.nume)::text, (CASE WHEN pers.ext IS NOT NULL THEN x.firma END)::text,
         coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'numar', a.numar, 'emitent', a.emitent, 'data_emitere', a.data_emitere,
                          'data_expirare', a.data_expirare, 'fara_expirare', a.fara_expirare, 'procedeu_hr', a.procedeu_hr, 'diametru_hr', a.diametru_hr,
                          'inlocuita', a.inlocuita,
                          'domeniu', (SELECT to_jsonb(dd) - 'creat_de' - 'inlocuita_de' FROM public.ctc_autorizatii_domeniu dd
                                       WHERE dd.autorizatie_id = a.id AND dd.stare = 'activa'))
                          ORDER BY a.data_expirare DESC NULLS LAST, a.id)
                     FROM a WHERE a.emp IS NOT DISTINCT FROM pers.emp AND a.ext IS NOT DISTINCT FROM pers.ext), '[]'::jsonb),
         coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'cod', p.cod, 'de_la', p.de_la, 'pana_la', p.pana_la, 'stare', p.stare) ORDER BY p.cod, p.de_la)
                     FROM public.ctc_poansoane p WHERE p.employee_id IS NOT DISTINCT FROM pers.emp AND p.extern_id IS NOT DISTINCT FROM pers.ext), '[]'::jsonb)
    FROM pers
    LEFT JOIN public.employees e ON e.id = pers.emp
    LEFT JOIN public.hr_personal_extern x ON x.id = pers.ext;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_sudori_persoane() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_sudori_persoane() TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_sudori_persoane() IS 'CTC (S9a): persoanele cu autorizații de sudor sau poansoane — numele, autorizațiile (câmpurile profesionale HR + domeniul confirmat de CTC) și poansoanele. Fără date personale. Cont fără CTC = 42501. 20270126a.';

-- sudurile cărții (opțional un tronson), pe pagini (keyset pe id: p_dupa = ultimul id primit, p_limita ≤ 500; L23), cu PROPUNEREA din poanson:
-- celula desfăcută în coduri; data de referință = data execuției celei mai noi (inițiala: cu rezerva datei din Izometrie); pe fiecare cod titularii
-- activi la acea dată ('gasit' / 'ambiguu' / 'cod_necunoscut'; fără dată: 'fara_data' cu toți titularii codului). Nimic nu se scrie.
CREATE FUNCTION public.fn_ctc_sudori_propune(p_carte bigint, p_tronson bigint, p_dupa bigint, p_limita integer)
RETURNS TABLE (sudura_id bigint, tronson_id bigint, nr integer, sufix text, stare_sudura text, data_sudura date, poanson_brut text, coduri text[],
               executie_id bigint, remediere smallint, data_referinta date, propuneri jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint;
BEGIN
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte;
  IF NOT public.fn_ctc_carte_drept(p_carte, false) OR v_proiect IS NULL OR NOT public.fn_executie_proiect_permis(v_proiect, false) THEN
    RAISE EXCEPTION 'ctc: sudurile cărții cer acces la modulul CTC și la proiect' USING ERRCODE = '42501';
  END IF;
  IF p_limita IS NULL OR p_limita < 1 OR p_limita > 500 THEN RAISE EXCEPTION 'ctc: pagina are între 1 și 500 de suduri' USING ERRCODE = '22023'; END IF;
  RETURN QUERY
  WITH s AS (
    SELECT z.id, z.tronson_id, z.nr, z.sufix, z.stare, z.data_sudura, z.poanson, public.fn_ctc_poansoane_parseaza(z.poanson) AS coduri
      FROM public.izo_suduri z
     WHERE z.proiect_id = v_proiect AND (p_tronson IS NULL OR z.tronson_id = p_tronson) AND z.id > coalesce(p_dupa, 0)
     ORDER BY z.id LIMIT p_limita),
  e AS (
    SELECT DISTINCT ON (x.sudura_id) x.sudura_id, x.id, x.remediere, x.data_executie
      FROM public.ctc_sudura_executii x WHERE x.sudura_id IN (SELECT s.id FROM s) AND x.stare = 'activa'
     ORDER BY x.sudura_id, x.remediere DESC),
  r AS (
    SELECT s.*, e.id AS executie_id, e.remediere,
           CASE WHEN e.id IS NULL THEN s.data_sudura WHEN e.remediere = 0 THEN coalesce(e.data_executie, s.data_sudura) ELSE e.data_executie END AS data_ref
      FROM s LEFT JOIN e ON e.sudura_id = s.id)
  SELECT r.id, r.tronson_id, r.nr, r.sufix, r.stare, r.data_sudura, r.poanson, r.coduri, r.executie_id, r.remediere, r.data_ref,
         coalesce((SELECT jsonb_agg(jsonb_build_object('cod', k.cod, 'stare',
                             CASE WHEN k.n = 0 THEN 'cod_necunoscut' WHEN r.data_ref IS NULL THEN 'fara_data' WHEN k.n = 1 THEN 'gasit' ELSE 'ambiguu' END,
                             'titulari', k.titulari) ORDER BY k.cod)
                     FROM (SELECT c AS cod, count(p.id) AS n,
                                  coalesce(jsonb_agg(jsonb_build_object('poanson_id', p.id, 'employee_id', p.employee_id, 'extern_id', p.extern_id,
                                                     'de_la', p.de_la, 'pana_la', p.pana_la) ORDER BY p.de_la) FILTER (WHERE p.id IS NOT NULL), '[]'::jsonb) AS titulari
                             FROM unnest(coalesce(r.coduri, '{}'::text[])) AS c
                             LEFT JOIN public.ctc_poansoane p ON p.cod = c AND p.stare = 'activa'
                                   AND (r.data_ref IS NULL OR (p.de_la <= r.data_ref AND (p.pana_la IS NULL OR r.data_ref <= p.pana_la)))
                            GROUP BY c) AS k), '[]'::jsonb)
    FROM r ORDER BY r.id;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_sudori_propune(bigint, bigint, bigint, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_sudori_propune(bigint, bigint, bigint, integer) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_sudori_propune(bigint, bigint, bigint, integer) IS 'CTC (S9a): sudurile proiectului cărții, pe pagini (keyset pe id), cu propunerea din poanson (codurile desfăcute, titularii activi la data de referință; nimic scris). Fără drept = 42501. 20270126a.';

-- VERIFICAREA la data execuției (regula comună §5; O SINGURĂ definiție, L19), pe execuțiile active ale cărții (opțional un tronson), pe pagini (keyset pe
-- id-ul execuției, p_limita ≤ 500 execuții): un rând pe (execuție, sudor activ); execuția fără sudori = un rând „necunoscut / fara_sudori”.
--   procedura:    aleasă, activă, valabilă la dată (emisă ≤ dată ≤ valabil_pana sau fără expirare)     | retrasă / în afara valabilității | lipsă / dată lipsă / valabilitate necunoscută
--   autorizatie:  a titularului, de sudor, neștearsă                                                    | ștearsă / alt tip / alt titular   | lipsă
--   valabilitate: emisă ≤ data execuției ≤ expirare (sau fără expirare)                                 | emisă după / expirată             | data execuției / emiterii / expirării lipsă
--   proces:       procesele execuției ⊆ procesele confirmate ale autorizației                           | proces neacoperit                 | proces / domeniu lipsă
--   grosime / diametru: intervalul execuției ⊆ intervalul confirmat                                     | în afara                          | valoare lipsă
-- Procesul / grosimea / diametrul execuției = corectura CTC, altfel procedura aleasă (grosimea / diametrul ca interval min–max). Rezultatul = cel mai rău
-- (neconcordanta > necunoscut > trecut).
CREATE FUNCTION public.fn_ctc_sudori_verificare(p_carte bigint, p_tronson bigint, p_dupa bigint, p_limita integer)
RETURNS TABLE (executie_id bigint, sudura_id bigint, tronson_id bigint, nr integer, sufix text, remediere smallint, data_executie date, sudor_id bigint,
               employee_id integer, extern_id bigint, titular text, autorizatie_id bigint, verificari jsonb, rezultat text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint;
BEGIN
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte;
  IF NOT public.fn_ctc_carte_drept(p_carte, false) OR v_proiect IS NULL OR NOT public.fn_executie_proiect_permis(v_proiect, false) THEN
    RAISE EXCEPTION 'ctc: verificarea sudorilor cere acces la modulul CTC și la proiect' USING ERRCODE = '42501';
  END IF;
  IF p_limita IS NULL OR p_limita < 1 OR p_limita > 500 THEN RAISE EXCEPTION 'ctc: pagina are între 1 și 500 de execuții' USING ERRCODE = '22023'; END IF;
  RETURN QUERY
  WITH ex AS (
    SELECT x.* FROM public.ctc_sudura_executii x
     WHERE x.proiect_id = v_proiect AND x.stare = 'activa' AND (p_tronson IS NULL OR x.tronson_id = p_tronson) AND x.id > coalesce(p_dupa, 0)
     ORDER BY x.id LIMIT p_limita),
  ev AS (
    SELECT ex.id, ex.sudura_id, ex.tronson_id, ex.remediere, ex.data_executie, s.nr, s.sufix,
           coalesce(ex.procedee_ctc, pr.procedee) AS w_proc,
           coalesce(ex.grosime_ctc_mm, pr.grosime_min_mm) AS w_gmin, coalesce(ex.grosime_ctc_mm, pr.grosime_max_mm) AS w_gmax,
           coalesce(ex.diametru_ctc_mm, pr.diametru_min_mm) AS w_dmin, coalesce(ex.diametru_ctc_mm, pr.diametru_max_mm) AS w_dmax,
           CASE WHEN pr.id IS NULL THEN jsonb_build_array('necunoscut', 'procedura_lipsa')
                WHEN pr.stare = 'retrasa' THEN jsonb_build_array('neconcordanta', 'procedura_retrasa')
                WHEN ex.data_executie IS NULL THEN jsonb_build_array('necunoscut', 'data_executie_lipsa')
                WHEN pr.data_emitere IS NOT NULL AND pr.data_emitere > ex.data_executie THEN jsonb_build_array('neconcordanta', 'procedura_emisa_dupa')
                WHEN pr.fara_expirare THEN jsonb_build_array('trecut', 'procedura_fara_expirare')
                WHEN pr.valabil_pana IS NULL THEN jsonb_build_array('necunoscut', 'procedura_valabilitate_lipsa')
                WHEN pr.valabil_pana < ex.data_executie THEN jsonb_build_array('neconcordanta', 'procedura_expirata')
                WHEN pr.data_emitere IS NULL THEN jsonb_build_array('necunoscut', 'procedura_emitere_lipsa')
                ELSE jsonb_build_array('trecut', 'procedura_valabila') END AS v_proc
      FROM ex JOIN public.izo_suduri s ON s.id = ex.sudura_id
      LEFT JOIN public.ctc_proceduri_sudare pr ON pr.id = ex.procedura_id),
  sd AS (
    SELECT ev.*, z.id AS sudor_id, z.employee_id AS z_emp, z.extern_id AS z_ext, z.autorizatie_id AS z_aut,
           a.id AS a_id, a.employee_id::bigint AS a_emp, a.extern_id::bigint AS a_ext, a.deleted_at AS a_sters, t.categorie::text AS a_cat,
           a.data_emitere AS a_emis, a.data_expirare AS a_exp, coalesce(a.fara_expirare, false) AS a_fara,
           dm.procedee AS d_proc, dm.grosime_min_mm AS d_gmin, dm.grosime_max_mm AS d_gmax, dm.diametru_min_mm AS d_dmin, dm.diametru_max_mm AS d_dmax,
           coalesce(em.name, pe.nume)::text AS nume
      FROM ev
      LEFT JOIN public.ctc_sudura_sudori z ON z.executie_id = ev.id AND z.stare = 'activa'
      LEFT JOIN public.hr_autorizatii a ON a.id = z.autorizatie_id
      LEFT JOIN public.hr_autorizatii_tipuri t ON t.id = a.tip_id
      LEFT JOIN public.ctc_autorizatii_domeniu dm ON dm.autorizatie_id = a.id AND dm.stare = 'activa'
      LEFT JOIN public.employees em ON em.id = z.employee_id
      LEFT JOIN public.hr_personal_extern pe ON pe.id = z.extern_id),
  vf AS (
    SELECT sd.*,
      jsonb_build_object(
        'procedura', sd.v_proc,
        'autorizatie', CASE WHEN sd.sudor_id IS NULL THEN jsonb_build_array('necunoscut', 'fara_sudori')
                            WHEN sd.z_aut IS NULL THEN jsonb_build_array('necunoscut', 'autorizatie_lipsa')
                            WHEN sd.a_id IS NULL OR sd.a_sters IS NOT NULL THEN jsonb_build_array('neconcordanta', 'autorizatie_stearsa')
                            WHEN sd.a_cat IS DISTINCT FROM 'sudura' THEN jsonb_build_array('neconcordanta', 'autorizatie_alt_tip')
                            WHEN sd.a_emp IS DISTINCT FROM sd.z_emp::bigint OR sd.a_ext IS DISTINCT FROM sd.z_ext THEN jsonb_build_array('neconcordanta', 'autorizatie_alt_titular')
                            ELSE jsonb_build_array('trecut', 'autorizatie_a_titularului') END,
        'valabilitate', CASE WHEN sd.sudor_id IS NULL OR sd.a_id IS NULL THEN jsonb_build_array('necunoscut', 'autorizatie_lipsa')
                             WHEN sd.data_executie IS NULL THEN jsonb_build_array('necunoscut', 'data_executie_lipsa')
                             WHEN sd.a_emis IS NULL THEN jsonb_build_array('necunoscut', 'emitere_lipsa')
                             WHEN sd.a_emis > sd.data_executie THEN jsonb_build_array('neconcordanta', 'emisa_dupa_executie')
                             WHEN sd.a_fara THEN jsonb_build_array('trecut', 'fara_expirare')
                             WHEN sd.a_exp IS NULL THEN jsonb_build_array('necunoscut', 'expirare_lipsa')
                             WHEN sd.a_exp < sd.data_executie THEN jsonb_build_array('neconcordanta', 'expirata_la_executie')
                             ELSE jsonb_build_array('trecut', 'valabila_la_executie') END,
        'proces', CASE WHEN sd.sudor_id IS NULL OR sd.a_id IS NULL THEN jsonb_build_array('necunoscut', 'autorizatie_lipsa')
                       WHEN sd.w_proc IS NULL THEN jsonb_build_array('necunoscut', 'proces_executie_lipsa')
                       WHEN sd.d_proc IS NULL THEN jsonb_build_array('necunoscut', 'domeniu_neconfirmat')
                       WHEN sd.w_proc <@ sd.d_proc THEN jsonb_build_array('trecut', 'proces_acoperit')
                       ELSE jsonb_build_array('neconcordanta', 'proces_neacoperit') END,
        'grosime', CASE WHEN sd.sudor_id IS NULL OR sd.a_id IS NULL THEN jsonb_build_array('necunoscut', 'autorizatie_lipsa')
                        WHEN sd.w_gmin IS NULL OR sd.w_gmax IS NULL THEN jsonb_build_array('necunoscut', 'grosime_executie_lipsa')
                        WHEN sd.d_gmin IS NULL OR sd.d_gmax IS NULL THEN jsonb_build_array('necunoscut', 'domeniu_neconfirmat')
                        WHEN sd.d_gmin <= sd.w_gmin AND sd.w_gmax <= sd.d_gmax THEN jsonb_build_array('trecut', 'grosime_acoperita')
                        ELSE jsonb_build_array('neconcordanta', 'grosime_neacoperita') END,
        'diametru', CASE WHEN sd.sudor_id IS NULL OR sd.a_id IS NULL THEN jsonb_build_array('necunoscut', 'autorizatie_lipsa')
                         WHEN sd.w_dmin IS NULL OR sd.w_dmax IS NULL THEN jsonb_build_array('necunoscut', 'diametru_executie_lipsa')
                         WHEN sd.d_dmin IS NULL OR sd.d_dmax IS NULL THEN jsonb_build_array('necunoscut', 'domeniu_neconfirmat')
                         WHEN sd.d_dmin <= sd.w_dmin AND sd.w_dmax <= sd.d_dmax THEN jsonb_build_array('trecut', 'diametru_acoperit')
                         ELSE jsonb_build_array('neconcordanta', 'diametru_neacoperit') END) AS ver
      FROM sd)
  SELECT vf.id, vf.sudura_id, vf.tronson_id, vf.nr, vf.sufix, vf.remediere, vf.data_executie, vf.sudor_id, vf.z_emp, vf.z_ext, vf.nume, vf.z_aut, vf.ver,
         CASE WHEN EXISTS (SELECT 1 FROM jsonb_each(vf.ver) AS q WHERE q.value ->> 0 = 'neconcordanta') THEN 'neconcordanta'
              WHEN EXISTS (SELECT 1 FROM jsonb_each(vf.ver) AS q WHERE q.value ->> 0 = 'necunoscut') THEN 'necunoscut'
              ELSE 'trecut' END
    FROM vf ORDER BY vf.id, vf.sudor_id NULLS FIRST;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_sudori_verificare(bigint, bigint, bigint, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_sudori_verificare(bigint, bigint, bigint, integer) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_sudori_verificare(bigint, bigint, bigint, integer) IS 'CTC (S9a): verificarea la data execuției (procedura, autorizația, valabilitatea, procesul, grosimea, diametrul) → trecut / neconcordanta / necunoscut cu motive, pe (execuție, sudor), pe pagini. Singura definiție. Fără drept = 42501. 20270126a.';

-- titularii unui rol pe proiect la o dată (D5): perioadele care conțin data; rolurile fără sursă = un rând „fara_sursa”
CREATE FUNCTION public.fn_ctc_titulari(p_proiect bigint, p_rol text, p_data date)
RETURNS TABLE (rol text, sursa text, employee_id integer, nume text, hr_decizie_id bigint, tip_cod text, de_la date, pana_la date, perioada_sigura boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF NOT public.fn_ctc_drept(false) OR p_proiect IS NULL OR NOT public.fn_executie_proiect_permis(p_proiect, false) THEN
    RAISE EXCEPTION 'ctc: semnatarii cer acces la modulul CTC și la proiect' USING ERRCODE = '42501';
  END IF;
  IF p_data IS NULL OR p_rol IS NULL OR NOT (public.fn_ctc_sudare_optiuni() -> 'roluri' ? p_rol) THEN
    RAISE EXCEPTION 'ctc: titularii cer un rol din listă și o dată' USING ERRCODE = '22023';
  END IF;
  IF public.fn_ctc_sudare_optiuni() -> 'roluri_fara_sursa' ? p_rol THEN
    RETURN QUERY SELECT p_rol, 'fara_sursa'::text, NULL::integer, NULL::text, NULL::bigint, NULL::text, NULL::date, NULL::date, false;
    RETURN;
  END IF;
  RETURN QUERY
  SELECT t.rol, t.sursa, t.employee_id, e.name::text, t.hr_decizie_id, t.tip_cod, t.de_la, t.pana_la, t.perioada_sigura
    FROM public.fn_ctc_titulari_interne(p_proiect, p_rol, p_data) t LEFT JOIN public.employees e ON e.id = t.employee_id
   ORDER BY t.de_la NULLS FIRST, t.employee_id;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_titulari(bigint, text, date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_titulari(bigint, text, date) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_titulari(bigint, text, date) IS 'CTC (S9a): titularii unui rol pe proiect la o dată — rte / rts / sef_santier din hr_decizii, ctc din rubrica CTC, restul „fara_sursa” (necunoscut, nu refuz). Fără drept = 42501. 20270126a.';

-- toate perioadele pe fiecare rol, pentru proiectul cărții (fila „Semnatari”); rolurile fără sursă = câte un rând „fara_sursa”
CREATE FUNCTION public.fn_ctc_semnatari_perioade(p_carte bigint)
RETURNS TABLE (rol text, sursa text, employee_id integer, nume text, hr_decizie_id bigint, tip_cod text, de_la date, pana_la date, perioada_sigura boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint;
BEGIN
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte;
  IF NOT public.fn_ctc_carte_drept(p_carte, false) OR v_proiect IS NULL OR NOT public.fn_executie_proiect_permis(v_proiect, false) THEN
    RAISE EXCEPTION 'ctc: semnatarii cer acces la modulul CTC și la proiect' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT t.rol, t.sursa, t.employee_id, e.name::text, t.hr_decizie_id, t.tip_cod, t.de_la, t.pana_la, t.perioada_sigura
    FROM public.fn_ctc_titulari_perioade_interne(v_proiect) t LEFT JOIN public.employees e ON e.id = t.employee_id
  UNION ALL
  SELECT x, 'fara_sursa'::text, NULL::integer, NULL::text, NULL::bigint, NULL::text, NULL::date, NULL::date, false
    FROM jsonb_array_elements_text(public.fn_ctc_sudare_optiuni() -> 'roluri_fara_sursa') AS x
  ORDER BY 1, 7 NULLS FIRST, 3;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_semnatari_perioade(bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_semnatari_perioade(bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_semnatari_perioade(bigint) IS 'CTC (S9a): perioadele titularilor pe fiecare rol, pentru proiectul cărții (HR / rubrica CTC / fără sursă). Fără drept = 42501. 20270126a.';

-- verificarea bifelor active ale cărții (§5.12): semnatarul = un titular sigur la data semnării → trecut; titularii siguri și niciunul nu e semnatarul →
-- neconcordanta; rol fără sursă / fără titular / perioadă nesigură / semnatar extern → necunoscut (cu motivul)
CREATE FUNCTION public.fn_ctc_semnatari_verifica(p_carte bigint)
RETURNS TABLE (semnatura_id bigint, document_id bigint, rol text, employee_id integer, extern_nume text, data_semnare date, hr_decizie_id bigint,
               rezultat text, motiv text, titulari jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint;
BEGIN
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte;
  IF NOT public.fn_ctc_carte_drept(p_carte, false) OR v_proiect IS NULL OR NOT public.fn_executie_proiect_permis(v_proiect, false) THEN
    RAISE EXCEPTION 'ctc: semnatarii cer acces la modulul CTC și la proiect' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH b AS (
    SELECT g.id, g.document_id, g.rol, g.employee_id, g.extern_nume, g.data_semnare, g.hr_decizie_id,
           (public.fn_ctc_sudare_optiuni() -> 'roluri_fara_sursa' ? g.rol) AS fara_sursa,
           (SELECT coalesce(jsonb_agg(jsonb_build_object('employee_id', t.employee_id, 'hr_decizie_id', t.hr_decizie_id, 'de_la', t.de_la, 'pana_la', t.pana_la,
                                                         'sigura', t.perioada_sigura) ORDER BY t.employee_id), '[]'::jsonb)
              FROM public.fn_ctc_titulari_interne(v_proiect, g.rol, g.data_semnare) t) AS tit
      FROM public.ctc_registru_semnaturi g WHERE g.carte_id = p_carte AND g.stare = 'activa')
  SELECT b.id, b.document_id, b.rol, b.employee_id, b.extern_nume, b.data_semnare, b.hr_decizie_id,
         CASE WHEN b.fara_sursa THEN 'necunoscut'
              WHEN b.employee_id IS NULL THEN 'necunoscut'
              WHEN jsonb_array_length(b.tit) = 0 THEN 'necunoscut'
              WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(b.tit) AS q WHERE (q ->> 'employee_id')::integer = b.employee_id AND (q ->> 'sigura')::boolean) THEN 'trecut'
              WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(b.tit) AS q WHERE NOT (q ->> 'sigura')::boolean) THEN 'necunoscut'
              ELSE 'neconcordanta' END,
         CASE WHEN b.fara_sursa THEN 'rol_fara_sursa_in_erp'
              WHEN b.employee_id IS NULL THEN 'semnatar_extern'
              WHEN jsonb_array_length(b.tit) = 0 THEN 'fara_titular_la_data'
              WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(b.tit) AS q WHERE (q ->> 'employee_id')::integer = b.employee_id AND (q ->> 'sigura')::boolean) THEN 'semnatar_titular'
              WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(b.tit) AS q WHERE NOT (q ->> 'sigura')::boolean) THEN 'perioada_nesigura'
              ELSE 'semneaza_altcineva' END,
         b.tit
    FROM b ORDER BY b.document_id, b.rol;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_semnatari_verifica(bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_semnatari_verifica(bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_semnatari_verifica(bigint) IS 'CTC (S9a): bifele active ale cărții față de titularii rolului la data semnării → trecut / neconcordanta / necunoscut cu motiv (§5.12). Fără drept = 42501. 20270126a.';

-- ─── 9. Legătura cu registrul S0b (ctc_registru_semnaturi, 20270123a): CHECK-ul rezervat înlocuit + garda titularului (BEFORE INSERT, după garda S0b) ──
-- hr_decizie_id = decizia HR a SEMNATARULUI pe rolul bifei, sigură la data semnării, dacă e UNA singură; altfel NULL (= necunoscut, fără refuz). Coloana o
-- scrie doar garda (orice valoare trimisă e suprascrisă; UPDATE-ul o ține înghețată prin garda S0b). Rândurile existente rămân cu NULL.
ALTER TABLE public.ctc_registru_semnaturi DROP CONSTRAINT ctc_registru_semnaturi_hr_decizie_s9a_ck;
ALTER TABLE public.ctc_registru_semnaturi ADD CONSTRAINT ctc_registru_semnaturi_hr_decizie_ck
  CHECK (hr_decizie_id IS NULL OR (employee_id IS NOT NULL AND rol IN ('rte', 'rts', 'sef_santier')));
CREATE FUNCTION public.fn_ctc_semnatari_titular_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint; v_id bigint; v_n integer;
BEGIN
  NEW.hr_decizie_id := NULL;
  IF NEW.employee_id IS NOT NULL AND public.fn_ctc_sudare_optiuni() -> 'roluri_hr' ? NEW.rol THEN
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = NEW.carte_id;
    SELECT min(t.hr_decizie_id), count(DISTINCT t.hr_decizie_id) INTO v_id, v_n
      FROM public.fn_ctc_titulari_interne(v_proiect, NEW.rol, NEW.data_semnare) t
     WHERE t.sursa = 'hr_decizie' AND t.employee_id = NEW.employee_id AND t.perioada_sigura;
    IF v_n = 1 THEN NEW.hr_decizie_id := v_id; END IF;
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_semnatari_titular_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_semnatari_titular_garda() IS 'CTC (trigger S9a pe ctc_registru_semnaturi, BEFORE INSERT): hr_decizie_id = decizia HR sigură a semnatarului pe rolul bifei la data semnării (una singură), altfel NULL. Scrisă doar de server. 20270126a.';
CREATE TRIGGER trg_ctc_semnatari_titular BEFORE INSERT ON public.ctc_registru_semnaturi FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_semnatari_titular_garda();

-- ─── 10. Postcondiții + ritualul porților Izometrie ─────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_rau text; v_alt text; v_n integer;
  v_straine constant text[] := ARRAY['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
                                     'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage',
                                     'fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_ctc_config_valori', 'fn_ctc_pccvi_tipuri',
                                     'fn_ctc_numerotare_valida', 'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_config_setari_valide',
                                     'fn_ctc_unitate_garda', 'fn_ctc_pccvi_garda', 'fn_ctc_config_garda', 'fn_ctc_confirmare_garda', 'fn_ctc_carti_proiect_inghetat',
                                     'fn_ctc_refuz_stergere', 'fn_ctc_config_noua', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza',
                                     'fn_ctc_pccvi_amprenta', 'fn_ctc_pccvi_confirma',
                                     'fn_ctc_registru_optiuni', 'fn_ctc_registru_tranzitie_permisa', 'fn_ctc_registru_cheie_serie', 'fn_ctc_registru_serie_garda',
                                     'fn_ctc_registru_doc_garda', 'fn_ctc_registru_semn_garda', 'fn_ctc_registru_intentie_garda', 'fn_ctc_registru_refuz_stergere',
                                     'fn_ctc_registru_intentie', 'fn_ctc_registru_aloca', 'fn_ctc_registru_emite', 'fn_ctc_registru_tipareste',
                                     'fn_ctc_registru_versiune_noua', 'fn_ctc_registru_anuleaza', 'fn_ctc_registru_scan', 'fn_ctc_registru_avanseaza',
                                     'fn_ctc_registru_bifa', 'fn_ctc_registru_bifa_retrage', 'fn_ctc_registru_serie_istorica', 'fn_ctc_registru_import_istoric',
                                     'fn_ctc_doc_sursa_garda'];
  -- funcțiile străine pe care cele noi AU VOIE să le cheme (EXACT după nume): dreptul S0a și accesul pe proiect (20261209a)
  v_permise constant text[] := ARRAY['fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_executie_proiect_permis'];
BEGIN
  -- tabelele noi: RLS activ, fără FORCE, proprietar postgres, drepturile EXACTE (authenticated doar SELECT; anon / service_role nimic), o politică
  FOR r IN SELECT * FROM (VALUES
      ('ctc_proceduri_sudare', 'fn_ctc_drept(false)'), ('ctc_wps_wpqr', 'fn_ctc_drept(false)'), ('ctc_poansoane', 'fn_ctc_drept(false)'),
      ('ctc_autorizatii_domeniu', 'fn_ctc_drept(false)'),
      ('ctc_sudura_executii', '(fn_ctc_drept(false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_sudura_sudori', '(fn_ctc_drept(false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_sudare_intentii', '((creat_de = auth.uid()) AND fn_ctc_drept(false))'),
      ('ctc_sudare_istoric', '(fn_ctc_drept(false) AND ((proiect_id IS NULL) OR fn_executie_proiect_permis(proiect_id, false)))')) v(t, pol) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || r.t) AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity
                     AND pg_get_userbyid(c.relowner) = 'postgres'
                     AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                   || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                              FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                         = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE')
       OR EXISTS (SELECT 1 FROM pg_attribute att WHERE att.attrelid = to_regclass('public.' || r.t) AND att.attnum > 0 AND NOT att.attisdropped AND att.attacl IS NOT NULL) THEN
      RAISE EXCEPTION '20270126a: postconditie: tabelul % (RLS / proprietar / drepturi exacte)', r.t;
    END IF;
    IF (SELECT count(*) FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t)) <> 1
       OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) AND p.polname = r.t || '_select' AND p.polcmd::text = 'r' AND p.polpermissive
                        AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL AND pg_get_expr(p.polqual, p.polrelid) = r.pol) THEN
      RAISE EXCEPTION '20270126a: postconditie: politica de citire a tabelului %', r.t;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_class s WHERE s.relnamespace = 'public'::regnamespace AND s.relkind = 'S'
               AND s.relname IN ('ctc_proceduri_sudare_id_seq', 'ctc_poansoane_id_seq', 'ctc_autorizatii_domeniu_id_seq', 'ctc_sudura_executii_id_seq',
                                 'ctc_sudura_sudori_id_seq', 'ctc_sudare_istoric_id_seq')
               AND (has_sequence_privilege('anon', s.oid, 'USAGE') OR has_sequence_privilege('authenticated', s.oid, 'USAGE') OR has_sequence_privilege('service_role', s.oid, 'USAGE')
                    OR has_sequence_privilege('anon', s.oid, 'SELECT') OR has_sequence_privilege('authenticated', s.oid, 'SELECT') OR has_sequence_privilege('service_role', s.oid, 'SELECT')
                    OR has_sequence_privilege('anon', s.oid, 'UPDATE') OR has_sequence_privilege('authenticated', s.oid, 'UPDATE') OR has_sequence_privilege('service_role', s.oid, 'UPDATE')))
     OR (SELECT count(*) FROM pg_class s WHERE s.relnamespace = 'public'::regnamespace AND s.relkind = 'S'
           AND (s.relname LIKE 'ctc\_proceduri\_sudare%' OR s.relname LIKE 'ctc\_poansoane%' OR s.relname LIKE 'ctc\_autorizatii\_domeniu%'
                OR s.relname LIKE 'ctc\_sudura\_%' OR s.relname LIKE 'ctc\_sudare\_%' OR s.relname LIKE 'ctc\_wps\_wpqr%')) <> 6 THEN
    RAISE EXCEPTION '20270126a: postconditie: secventele tabelelor noi (lipsa sau cu drepturi pentru rolurile API)';
  END IF;
  -- funcțiile noi: limbaj / definer / volatil / strict / leakproof / search_path / proprietar / drepturi EXACTE
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_ctc_sudare_optiuni()', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_poansoane_parseaza(text)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_sudare_procedura_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_sudare_wps_wpqr_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_sudare_poanson_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_sudare_domeniu_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_sudare_executie_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_sudare_sudor_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_sudare_intentie_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_sudare_istoric_scrie()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_sudare_refuz_stergere()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_sudare_intentie(uuid, text, text)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_titulari_perioade_interne(bigint)', 'sql', false, 's', 'postgres:EXECUTE'),
      ('public.fn_ctc_titulari_interne(bigint, text, date)', 'sql', false, 's', 'postgres:EXECUTE'),
      ('public.fn_ctc_procedura_adauga(uuid, text, text, text, date, date, boolean, text[], text[], numeric, numeric, numeric, numeric, text[], text[], bigint[], text)',
       'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_procedura_scan(uuid, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_procedura_retrage(uuid, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_poanson_adauga(uuid, text, integer, bigint, date, date)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_poanson_inchide(uuid, bigint, date)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_poanson_retrage(uuid, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_domeniu_confirma(uuid, bigint, text[], numeric, numeric, numeric, numeric, integer, text, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_executie_salveaza(uuid, bigint, integer, date, bigint, text[], numeric, numeric, text, integer, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_executie_retrage(uuid, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_sudor_adauga(uuid, bigint, integer, bigint, bigint, bigint)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_sudor_retrage(uuid, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_sudori_persoane()', 'plpgsql', true, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_sudori_propune(bigint, bigint, bigint, integer)', 'plpgsql', true, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_sudori_verificare(bigint, bigint, bigint, integer)', 'plpgsql', true, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_titulari(bigint, text, date)', 'plpgsql', true, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_semnatari_perioade(bigint)', 'plpgsql', true, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_semnatari_verifica(bigint)', 'plpgsql', true, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_semnatari_titular_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE')
    ) v(fn, limbaj, definer, volatil, acl) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                    WHERE p.oid = to_regprocedure(r.fn) AND l.lanname = r.limbaj AND p.prosecdef = r.definer AND p.provolatile::text = r.volatil
                      AND p.prokind::text = 'f' AND NOT p.proisstrict AND NOT p.proleakproof
                      AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                      AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                             SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                    || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) = r.acl) THEN
      RAISE EXCEPTION '20270126a: postconditie: functia % (limbaj / definer / volatil / strict / leakproof / search_path / owner / drepturi exacte)', r.fn;
    END IF;
  END LOOP;
  -- în afara celor 49 străine (după nume), fn_ctc_% = EXACT cele 32 de aici
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_n <> 32 THEN RAISE EXCEPTION '20270126a: postconditie: % functii fn_ctc_ noi (asteptat 32)', v_n; END IF;
  -- funcțiile noi cheamă (în afara pg_catalog) DOAR auth.uid(), funcțiile lor și cele 3 permise (v_permise, după nume); nimic dinamic.
  -- Perimetru: verificare LEXICALĂ a formei nume"?<spații>( (după nume, în orice schemă). Fără excepții textuale (S0b r5–r7): UUID-urile vin din
  -- valori implicite / din client, niciun apel de generator. Riscuri reziduale declarate: un comentariu între nume și „(”, apelurile prin casturi / operatori.
  SELECT string_agg(DISTINCT p2.oid::regprocedure::text, ', ') INTO v_alt
    FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc, '([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[(]', 'g') w
    JOIN pg_proc p2 ON lower(p2.proname) = lower(w[1]) AND p2.oid <> p.oid
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine)
     AND p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
     AND p2.oid IS DISTINCT FROM to_regprocedure('auth.uid()')
     AND NOT (p2.pronamespace = 'public'::regnamespace AND p2.proname LIKE 'fn\_ctc\_%' AND p2.proname <> ALL (v_straine))
     AND NOT (p2.pronamespace = 'public'::regnamespace AND p2.proname = ANY (v_permise));
  IF v_alt IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine)
                  AND (regexp_replace(p.prosrc, '''execute''', '', 'gi') ~* '[[:<:]]execute[[:>:]]' OR p.prosrc ~* 'fn_izo_')) THEN
    RAISE EXCEPTION '20270126a: postconditie: functiile noi cheama in afara auth.uid(), a functiilor proprii si a celor permise: %', coalesce(v_alt, 'cod dinamic / fn_izo_');
  END IF;
  -- trigger-ele EXACTE: gărzile BEFORE INSERT OR UPDATE ROW (23), istoricul AFTER UPDATE ROW (17), refuzurile BEFORE DELETE ROW (11) / BEFORE UPDATE OR
  -- DELETE ROW (27) / BEFORE TRUNCATE STATEMENT (34), garda titularului BEFORE INSERT ROW (7); fără WHEN / argumente / coloane
  FOR r IN SELECT * FROM (VALUES
      ('ctc_proceduri_sudare', 'trg_ctc_sudare_procedura_garda', 'public.fn_ctc_sudare_procedura_garda()', 23),
      ('ctc_wps_wpqr', 'trg_ctc_sudare_wps_wpqr_garda', 'public.fn_ctc_sudare_wps_wpqr_garda()', 23),
      ('ctc_poansoane', 'trg_ctc_sudare_poanson_garda', 'public.fn_ctc_sudare_poanson_garda()', 23),
      ('ctc_autorizatii_domeniu', 'trg_ctc_sudare_domeniu_garda', 'public.fn_ctc_sudare_domeniu_garda()', 23),
      ('ctc_sudura_executii', 'trg_ctc_sudare_executie_garda', 'public.fn_ctc_sudare_executie_garda()', 23),
      ('ctc_sudura_sudori', 'trg_ctc_sudare_sudor_garda', 'public.fn_ctc_sudare_sudor_garda()', 23),
      ('ctc_sudare_intentii', 'trg_ctc_sudare_intentie_garda', 'public.fn_ctc_sudare_intentie_garda()', 23),
      ('ctc_proceduri_sudare', 'trg_ctc_sudare_istoric_procedura', 'public.fn_ctc_sudare_istoric_scrie()', 17),
      ('ctc_poansoane', 'trg_ctc_sudare_istoric_poanson', 'public.fn_ctc_sudare_istoric_scrie()', 17),
      ('ctc_sudura_executii', 'trg_ctc_sudare_istoric_executie', 'public.fn_ctc_sudare_istoric_scrie()', 17),
      ('ctc_sudura_sudori', 'trg_ctc_sudare_istoric_sudor', 'public.fn_ctc_sudare_istoric_scrie()', 17),
      ('ctc_proceduri_sudare', 'trg_ctc_sudare_proceduri_fara_stergere', 'public.fn_ctc_sudare_refuz_stergere()', 11),
      ('ctc_proceduri_sudare', 'trg_ctc_sudare_proceduri_fara_truncate', 'public.fn_ctc_sudare_refuz_stergere()', 34),
      ('ctc_wps_wpqr', 'trg_ctc_sudare_wps_wpqr_fara_stergere', 'public.fn_ctc_sudare_refuz_stergere()', 11),
      ('ctc_wps_wpqr', 'trg_ctc_sudare_wps_wpqr_fara_truncate', 'public.fn_ctc_sudare_refuz_stergere()', 34),
      ('ctc_poansoane', 'trg_ctc_sudare_poansoane_fara_stergere', 'public.fn_ctc_sudare_refuz_stergere()', 11),
      ('ctc_poansoane', 'trg_ctc_sudare_poansoane_fara_truncate', 'public.fn_ctc_sudare_refuz_stergere()', 34),
      ('ctc_autorizatii_domeniu', 'trg_ctc_sudare_domeniu_fara_stergere', 'public.fn_ctc_sudare_refuz_stergere()', 11),
      ('ctc_autorizatii_domeniu', 'trg_ctc_sudare_domeniu_fara_truncate', 'public.fn_ctc_sudare_refuz_stergere()', 34),
      ('ctc_sudura_executii', 'trg_ctc_sudare_executii_fara_stergere', 'public.fn_ctc_sudare_refuz_stergere()', 11),
      ('ctc_sudura_executii', 'trg_ctc_sudare_executii_fara_truncate', 'public.fn_ctc_sudare_refuz_stergere()', 34),
      ('ctc_sudura_sudori', 'trg_ctc_sudare_sudori_fara_stergere', 'public.fn_ctc_sudare_refuz_stergere()', 11),
      ('ctc_sudura_sudori', 'trg_ctc_sudare_sudori_fara_truncate', 'public.fn_ctc_sudare_refuz_stergere()', 34),
      ('ctc_sudare_intentii', 'trg_ctc_sudare_intentii_fara_stergere', 'public.fn_ctc_sudare_refuz_stergere()', 11),
      ('ctc_sudare_intentii', 'trg_ctc_sudare_intentii_fara_truncate', 'public.fn_ctc_sudare_refuz_stergere()', 34),
      ('ctc_sudare_istoric', 'trg_ctc_sudare_istoric_fara_modificare', 'public.fn_ctc_sudare_refuz_stergere()', 27),
      ('ctc_sudare_istoric', 'trg_ctc_sudare_istoric_fara_truncate', 'public.fn_ctc_sudare_refuz_stergere()', 34),
      ('ctc_registru_semnaturi', 'trg_ctc_semnatari_titular', 'public.fn_ctc_semnatari_titular_garda()', 7)
    ) v(t, tg, fn, tip) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = to_regclass('public.' || r.t) AND tg.tgname = r.tg AND NOT tg.tgisinternal
                     AND tg.tgfoid = to_regprocedure(r.fn) AND tg.tgtype = r.tip AND tg.tgenabled::text = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0
                     AND coalesce(array_length(tg.tgattr::int2[], 1), 0) = 0) THEN
      RAISE EXCEPTION '20270126a: postconditie: trigger-ul %.% (functie / moment / evenimente / stare)', r.t, r.tg;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid IN (to_regclass('public.ctc_proceduri_sudare'), to_regclass('public.ctc_wps_wpqr'),
        to_regclass('public.ctc_poansoane'), to_regclass('public.ctc_autorizatii_domeniu'), to_regclass('public.ctc_sudura_executii'),
        to_regclass('public.ctc_sudura_sudori'), to_regclass('public.ctc_sudare_intentii'), to_regclass('public.ctc_sudare_istoric'))) <> 27 THEN
    RAISE EXCEPTION '20270126a: postconditie: alte trigger-e pe tabelele noi';
  END IF;
  -- ctc_registru_semnaturi: EXACT trigger-ele S0b + garda titularului; CHECK-ul nou exact, cel rezervat scos; politica neschimbată
  SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) INTO v_rau FROM pg_trigger WHERE tgrelid = 'public.ctc_registru_semnaturi'::regclass AND NOT tgisinternal;
  IF v_rau IS DISTINCT FROM 'trg_ctc_registru_semn_garda, trg_ctc_registru_semnaturi_fara_stergere, trg_ctc_registru_semnaturi_fara_truncate, trg_ctc_semnatari_titular' THEN
    RAISE EXCEPTION '20270126a: postconditie: triggerele ctc_registru_semnaturi: %', v_rau;
  END IF;
  IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_registru_semnaturi'::regclass AND k.conname = 'ctc_registru_semnaturi_hr_decizie_ck'
        AND k.contype = 'c' AND k.convalidated)
     IS DISTINCT FROM 'CHECK (((hr_decizie_id IS NULL) OR ((employee_id IS NOT NULL) AND (rol = ANY (ARRAY[''rte''::text, ''rts''::text, ''sef_santier''::text])))))'
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ctc_registru_semnaturi'::regclass AND k.conname = 'ctc_registru_semnaturi_hr_decizie_s9a_ck')
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_registru_semnaturi'::regclass AND k.contype = 'c') <> 7
     OR (SELECT string_agg(polname::text || ':' || coalesce(pg_get_expr(polqual, polrelid), ''), ', ') FROM pg_policy WHERE polrelid = 'public.ctc_registru_semnaturi'::regclass)
        IS DISTINCT FROM 'ctc_registru_semnaturi_select:fn_ctc_carte_drept(carte_id, false)'
     OR EXISTS (SELECT 1 FROM public.ctc_registru_semnaturi WHERE hr_decizie_id IS NOT NULL) THEN
    RAISE EXCEPTION '20270126a: postconditie: CHECK-urile / politica / datele ctc_registru_semnaturi';
  END IF;
  -- indexurile unice EXACTE (L16)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_proceduri_sudare_cheie_uq', 'CREATE UNIQUE INDEX ctc_proceduri_sudare_cheie_uq ON public.ctc_proceduri_sudare USING btree (tip, lower(numar), revizie) WHERE (stare = ''activa''::text)'),
      ('ctc_autorizatii_domeniu_activa_uq', 'CREATE UNIQUE INDEX ctc_autorizatii_domeniu_activa_uq ON public.ctc_autorizatii_domeniu USING btree (autorizatie_id) WHERE (stare = ''activa''::text)'),
      ('ctc_autorizatii_domeniu_versiune_uq', 'CREATE UNIQUE INDEX ctc_autorizatii_domeniu_versiune_uq ON public.ctc_autorizatii_domeniu USING btree (autorizatie_id, versiune)'),
      ('ctc_sudura_executii_cheie_uq', 'CREATE UNIQUE INDEX ctc_sudura_executii_cheie_uq ON public.ctc_sudura_executii USING btree (sudura_id, remediere) WHERE (stare = ''activa''::text)'),
      ('ctc_sudura_sudori_angajat_uq', 'CREATE UNIQUE INDEX ctc_sudura_sudori_angajat_uq ON public.ctc_sudura_sudori USING btree (executie_id, employee_id) WHERE ((stare = ''activa''::text) AND (employee_id IS NOT NULL))'),
      ('ctc_sudura_sudori_extern_uq', 'CREATE UNIQUE INDEX ctc_sudura_sudori_extern_uq ON public.ctc_sudura_sudori USING btree (executie_id, extern_id) WHERE ((stare = ''activa''::text) AND (extern_id IS NOT NULL))')
    ) v(ix, def) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = to_regclass('public.' || r.ix) AND i.indisunique AND i.indisvalid AND pg_get_indexdef(i.indexrelid) = r.def) THEN
      RAISE EXCEPTION '20270126a: postconditie: indexul unic %', r.ix;
    END IF;
  END LOOP;
  -- listele: rolurile = lista registrului S0b; rolurile cu sursă HR / rubrică / fără sursă = partiția lor; tipurile HR există în nomenclator, pe proiect
  IF (SELECT array_agg(x ORDER BY x COLLATE "C") FROM jsonb_array_elements_text(public.fn_ctc_sudare_optiuni() -> 'roluri') x)
       IS DISTINCT FROM (SELECT array_agg(x ORDER BY x COLLATE "C") FROM jsonb_array_elements_text(public.fn_ctc_registru_optiuni() -> 'roluri') x)
     OR (SELECT array_agg(x ORDER BY x COLLATE "C") FROM jsonb_array_elements_text(public.fn_ctc_sudare_optiuni() -> 'roluri') x)
       IS DISTINCT FROM (SELECT array_agg(x ORDER BY x COLLATE "C") FROM (
            SELECT jsonb_object_keys(public.fn_ctc_sudare_optiuni() -> 'roluri_hr') x
            UNION ALL SELECT jsonb_array_elements_text(public.fn_ctc_sudare_optiuni() -> 'roluri_rubrica')
            UNION ALL SELECT jsonb_array_elements_text(public.fn_ctc_sudare_optiuni() -> 'roluri_fara_sursa')) q)
     OR (SELECT array_agg(x ORDER BY x COLLATE "C") FROM jsonb_object_keys(public.fn_ctc_sudare_optiuni() -> 'roluri_hr') x)
       IS DISTINCT FROM ARRAY['rte', 'rts', 'sef_santier'] THEN
    RAISE EXCEPTION '20270126a: postconditie: listele rolurilor nu se potrivesc cu registrul S0b / CHECK-ul hr_decizie_ck';
  END IF;
  -- nicio dată în tabelele noi
  IF (SELECT count(*) FROM public.ctc_proceduri_sudare) + (SELECT count(*) FROM public.ctc_wps_wpqr) + (SELECT count(*) FROM public.ctc_poansoane)
     + (SELECT count(*) FROM public.ctc_autorizatii_domeniu) + (SELECT count(*) FROM public.ctc_sudura_executii) + (SELECT count(*) FROM public.ctc_sudura_sudori)
     + (SELECT count(*) FROM public.ctc_sudare_intentii) + (SELECT count(*) FROM public.ctc_sudare_istoric) <> 0 THEN
    RAISE EXCEPTION '20270126a: postconditie: date in tabelele noi';
  END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (docs/izometrie/PORTI_REGULA.md; nimic izo_ nu s-a schimbat, deci ies identice)
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270126a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270126a_ctc_wps_sudori:' || txid_current() THEN
    RAISE EXCEPTION '20270126a: garda final invalida';
  END IF;
  RAISE NOTICE '20270126a: sfarsit la % ms de la BEGIN, lock-uri puternice tinute de % ms', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
