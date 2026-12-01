-- Version 20270123120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270123a_ctc_registru_documente.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al runnerului
--   în aceeași tranzacție, migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă
--   (scripts/livrare_l15_manifest.sh --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai
--   runnerului): supabase/tests/20270123a_ctc_registru_documente.l15.obiecte.tsv. Preview pe producție (doar citire):
--   supabase/tests/20270123a_ctc_registru_documente_preview.sql. Dry-run pe clonă după aplicare (ROLLBACK):
--   supabase/tests/20270123a_ctc_registru_documente_dryrun.sql. Proba locală: scripts/pglite/test_ctc_registru_local.mjs.
-- 20270123a_ctc_registru_documente — CTC S0b: registrul comun al documentelor emise + sursele extinse din ctc_documente_carte
--   (docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md v1.3 §1 D2 / D13 / D14 + S0-1 / S0-2, §5.10, §5.11; contractul: docs/ctc/S0_SCHELET_CARTE.md §3 + §3b).
--   Vine DUPĂ S0a (20270122a, aplicată pe producție 01.12.2026) și o CERE în $pre$ (tabelele + funcțiile ei chemate de aici, cu amprentele corpurilor
--   livrate); nu schimbă nimic din S0a.
-- Ce face:
--   1. REGISTRUL (tabele noi): ctc_registru_serii (carte, volum sau NULL = pe proiect, cheia seriei după politica aplicată, ultimul număr alocat;
--      serii istorice cu istorica = true, confirmate de CTC la creare), ctc_registru_documente (o versiune pe rând: identitatea documentului
--      document_uid, poziția din profil → tipul de document și volumul, unitate / probă opționale, seria + numărul alocat de server sau NULL =
--      identitate internă pentru tipurile fara_numar, versiune + motiv (D13: numărul rămâne, versiunea veche devine 'anulat'), stare ciorna /
--      tiparit / semnat / in_carte / anulat, scanul în sursa_fisier, rolurile cerute la semnare), ctc_registru_semnaturi (D14: bifă pe rol,
--      angajat sau extern, data semnării; hr_decizie_id rezervat S9a — acum NULL obligatoriu, fără dependență), ctc_registru_intentii (cheia UUID
--      per intenție a fiecărei scrieri: retry cu aceeași cheie = același rezultat; altă cerere pe aceeași cheie = refuz — L04 / L05).
--   2. ALOCAREA NUMĂRULUI (fn_ctc_registru_aloca, internă): politica tipului vine din configurația ACTIVĂ la tipărire (ctc_carte_configuratii.numerotare,
--      S0a); 'necunoscut' / 'dezactivat' = refuz explicit; tipul 'decizie' e refuzat mereu (întrebarea 1 din S0 §4 e deschisă la owner);
--      'fara_numar' = fără serie și număr. Altfel: pg_advisory_xact_lock pe (carte, volum, cheie) → seria creată la nevoie (INSERT … ON CONFLICT
--      DO NOTHING) → SELECT … FOR UPDATE pe rândul seriei → număr = ultimul + 1. Anularea nu eliberează numărul (seria nu scade niciodată; indexul unic
--      ține numărul pe versiunea 1 pentru totdeauna).
--   3. IMPORTUL ISTORIC (§5.10): fn_ctc_registru_serie_istorica creează o serie istorica = true pe (carte, volum, etichetă), confirmată de contul CTC
--      care o creează (descrierea = semnificația sufixului); fn_ctc_registru_import_istoric înregistrează numărul TIPĂRIT ca text (+ forma canonică
--      confirmată) pe seria istorică. Coliziunile NU se refuză și nu se „repară”: se judecă pe seria istorică (aceeași serie + același număr canonic pe
--      documente distincte = coliziune, arătată de v_ctc_registru). Doar mecanismul — fără date.
--   4. SURSELE din ctc_documente_carte (tabel existent, 20260930h): sursa ∈ upload / arhiva_comenzi / buletin_ndt (sud_buletine.id, bucket izo-ndt) /
--      probe (executie_probe_presiune.id, bucket executie-contracte) / registru (ctc_registru_documente.id, bucket ctc-documente); coloana nouă
--      referinta_id; CHECK-urile sursa / fisier_bucket / ctc_doc_sursa_coerenta (20260930h) înlocuite cu listele extinse (aceleași nume). Rândurile
--      existente (upload / arhiva_comenzi, referinta_id NULL) trec noul CHECK fără nicio modificare de date (preview-ul de producție o arată).
--      Garda nouă trg_ctc_doc_sursa_garda (BEFORE INSERT OR UPDATE OF sursa, fisier_bucket, fisier_path, fisier_nume, referinta_id, carte_id): pe
--      sursele noi cere contul logat + dreptul de scriere CTC pe carte (modulul, ca S0a) + dreptul pe entitatea referită, pe proiectul cărții (L09):
--      buletinul NDT confirmat cu fn_sud_drept_buletine (S2b), proba cu fn_executie_proiect_permis (citire), documentul registrului semnat / în carte
--      al aceleiași cărți; calea și bucket-ul le scrie SERVERUL din sursă (L08), clientul nu le poate alege. Sursele vechi rămân exact ca azi.
--   5. v_ctc_registru (security_invoker): documentele cu seria, poziția, rolurile lipsă la semnare, bifele active și coliziunea istorică.
-- Fișierele din izo-ndt: CTC le CITEȘTE prin politicile existente ale Izometriei (sud_ndt_citire + restrictiva sud_ndt_r_sel cer fn_sud_drept(proiect,
--   'citire'), iar fn_sud_drept_buletine — cerută aici la legare — o implică). Nicio politică nouă pe storage.objects (porțile Izometrie le amprentează).
-- Dreptul: fn_ctc_carte_drept(carte, true / false) din S0a (modulul ctc / ctc.%, editor / admin la scriere, viewer la citire; owner); refuz generic
--   42501, fără oracol. Clienții (authenticated) doar CITESC tabelele noi (RLS + dreptul); toate scrierile trec prin RPC-uri SECURITY DEFINER
--   (proprietar postgres, search_path fix, EXECUTE doar authenticated); anon / service_role: nimic. Proveniența (creat_de, actualizat_de, anulat_de,
--   retrasa_de, confirmata_de) o scriu gărzile BEFORE din auth.uid() (L08). Fără DELETE / TRUNCATE pe registru (se anulează / se retrag).
-- Lock-uri (L01 / L06), în ordinea: cheia intenției (INSERT … ON CONFLICT, înaintea oricărui lock) → ctc_carti FOR KEY SHARE → configurația activă
--   FOR SHARE → documentul FOR UPDATE → pg_advisory_xact_lock(seria) → seria FOR UPDATE; unitatea legată FOR KEY SHARE. FOR KEY SHARE pe carte (nu
--   FOR UPDATE): două emiteri pe serii diferite ale aceleiași cărți nu se așteaptă, iar RPC-urile S0a (carte FOR UPDATE → configurații) nu pot face
--   ciclu cu ele (o emitere care ține configurația FOR SHARE are deja cartea). Migrarea: lock-urile pe ctc_carti, ctc_documente_carte și tabelele S0a
--   referite de FK-uri, NOWAIT, cu bugetul de 1 s de la prima încercare; ocupat = 55P03, nimic schimbat.
-- Date: nicio dată existentă nu e schimbată (ctc_documente_carte primește o coloană NULL și CHECK-uri care acceptă toate rândurile existente).
-- IZO_PORTI: neatins — nicio schimbare pe obiecte izo_* / fn_izo_* / executie_tronsoane / storage; sud_buletine și executie_probe_presiune doar citite din gardă
-- Ordinea livrării: (1) această migrare, (2) merge PR-ului de ecran (fila „Registru” din „Schelet carte”). Ecranul înaintea BD-ului arată „încă
--   neactiv” (42P01 / PGRST202), fără scrieri. Revenire: supabase/revenire/20270123a_ctc_registru_documente_ROLLBACK.sql (refuză cu date în registru
--   sau cu rânduri pe sursele noi în ctc_documente_carte).
-- Funcțiile fn_ctc_ STRĂINE (existente, neatinse) sunt EXACT 28, după nume: autorizațiile (5, 20261222b / 20270111a), rubrica S2b (2, 20270121a) și
--   scheletul S0a (21, 20270122a); lista v_straine (aceeași în $pre$, $post$ și în revenire); orice altă fn_ctc_% = refuz în $pre$.
DO $pre$
DECLARE v_plafon text; r record; v_tip text; v_necunoscute text;
  -- funcțiile fn_ctc_ străine, EXACT după nume (aceeași listă în $post$ și în revenire)
  v_straine constant text[] := ARRAY['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
                                     'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage',
                                     'fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_ctc_config_valori', 'fn_ctc_pccvi_tipuri',
                                     'fn_ctc_numerotare_valida', 'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_config_setari_valide',
                                     'fn_ctc_unitate_garda', 'fn_ctc_pccvi_garda', 'fn_ctc_config_garda', 'fn_ctc_confirmare_garda', 'fn_ctc_carti_proiect_inghetat',
                                     'fn_ctc_refuz_stergere', 'fn_ctc_config_noua', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza',
                                     'fn_ctc_pccvi_amprenta', 'fn_ctc_pccvi_confirma'];
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270123a_ctc_registru_documente:' || txid_current() THEN
    RAISE EXCEPTION '20270123a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270123a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270123a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270123a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270123a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270111a / 20270122a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270123a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('auth.uid()') IS NULL THEN RAISE EXCEPTION '20270123a: auth.uid() lipseste'; END IF;
  IF to_regclass('public.ctc_carti') IS NULL OR to_regclass('public.ctc_documente_carte') IS NULL OR to_regclass('public.sud_buletine') IS NULL
     OR to_regclass('public.executie_probe_presiune') IS NULL OR to_regclass('public.executie_probe_tronsoane') IS NULL OR to_regclass('public.employees') IS NULL
     OR to_regclass('storage.objects') IS NULL THEN
    RAISE EXCEPTION '20270123a: lipseste ctc_carti / ctc_documente_carte / sud_buletine / executie_probe_presiune / executie_probe_tronsoane / employees / storage.objects';
  END IF;
  -- obiectele noi nu există (reaplicare = refuz), după nume și după prefix
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
              AND (c.relname LIKE 'ctc\_registru%' OR c.relname = 'v_ctc_registru'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                 AND (p.proname LIKE 'fn\_ctc\_registru%' OR p.proname = 'fn_ctc_doc_sursa_garda'))
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_ctc\_registru%' OR tg.tgname = 'trg_ctc_doc_sursa_garda')
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ctc_documente_carte'::regclass AND a.attname = 'referinta_id' AND NOT a.attisdropped) THEN
    RAISE EXCEPTION '20270123a: obiectele exista deja (reaplicare)';
  END IF;
  -- S0a (20270122a) aplicată ÎNAINTE: cele 7 tabele cu RLS + funcțiile chemate de aici, cu corpurile livrate (md5 pe prosrc fără CR = blocul DETALII din
  -- revenirea 20270122a), DEFINER / volatilitatea / calea / proprietarul / EXECUTE doar pentru authenticated. Plus fn_sud_drept_buletine (S2b,
  -- 20270121a) și fn_executie_proiect_permis (20261209a), chemate de garda surselor.
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['ctc_profiluri', 'ctc_profil_versiuni', 'ctc_profil_pozitii', 'ctc_carte_configuratii', 'ctc_carte_unitati',
                                        'ctc_pccvi_randuri', 'ctc_pccvi_confirmari']) t
              WHERE NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || t) AND c.relkind = 'r' AND c.relrowsecurity))
     OR EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_ctc_drept(boolean)', '124242759e54cc879530f250ad86f561', 'sql', 's', true),
          ('public.fn_ctc_carte_drept(bigint, boolean)', '789f7a6b36a3743a8784fc5ced610583', 'sql', 's', true),
          ('public.fn_ctc_config_optiuni()', 'caacf05cf59061a2beae3fd6907bd7fa', 'sql', 'i', false),
          ('public.fn_sud_drept_buletine(bigint)', '8c722a84c21eef3321683e8c42df2899', 'sql', 's', true),
          ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349', 'sql', 's', true),
          ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155', 'sql', 's', true)) a(semnatura, amprenta, limbaj, vol, definer)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM a.limbaj
           OR p.provolatile IS DISTINCT FROM a.vol OR p.prosecdef IS DISTINCT FROM a.definer
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270123a: 20270122a (CTC S0a) / fn_sud_drept_buletine / fn_sud_drept / fn_executie_proiect_permis lipsesc sau nu au amprentele livrate; S0b se aplica DUPA S0a; nimic schimbat';
  END IF;
  -- în afara obiectelor noi (refuzate mai sus), singurele fn_ctc_% sunt cele 28 străine, după nume (nu după prefix)
  SELECT string_agg(p.proname::text, ', ' ORDER BY p.proname::text) INTO v_necunoscute FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_necunoscute IS NOT NULL THEN
    RAISE EXCEPTION '20270123a: functii fn_ctc_ straine necunoscute (lista exacta: autorizatiile, rubrica S2b, scheletul S0a): %; nimic schimbat', v_necunoscute;
  END IF;
  -- coloanele citite de gărzi / RPC-uri / view, cu tipurile acceptate (tabelele vechi sunt create direct în producție: se verifică, nu se presupun)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_carti', 'id', 'bigint'), ('ctc_carti', 'proiect_id', 'bigint'),
      ('ctc_documente_carte', 'id', 'bigint'), ('ctc_documente_carte', 'carte_id', 'bigint'), ('ctc_documente_carte', 'sursa', 'text'),
      ('ctc_documente_carte', 'fisier_bucket', 'text'), ('ctc_documente_carte', 'fisier_path', 'text'), ('ctc_documente_carte', 'fisier_nume', 'text'),
      ('ctc_documente_carte', 'fisier_size_bytes', 'bigint'), ('ctc_documente_carte', 'cfd_id', 'bigint'),
      ('sud_buletine', 'id', 'bigint'), ('sud_buletine', 'proiect_id', 'bigint'), ('sud_buletine', 'fisier_path', 'text'), ('sud_buletine', 'fisier_nume', 'text'),
      ('sud_buletine', 'stare', 'text'),
      ('executie_probe_presiune', 'id', 'bigint'), ('executie_probe_presiune', 'proiect_id', 'bigint'), ('executie_probe_presiune', 'fisier_path', 'text'),
      ('executie_probe_presiune', 'fisier_nume', 'text'),
      ('executie_probe_tronsoane', 'id', 'bigint'), ('executie_probe_tronsoane', 'proiect_id', 'bigint'),
      ('employees', 'id', 'integer|bigint'),
      ('ctc_carte_unitati', 'id', 'bigint'), ('ctc_carte_unitati', 'carte_id', 'bigint'), ('ctc_carte_unitati', 'stare', 'text'),
      ('ctc_carte_configuratii', 'numerotare', 'jsonb'), ('ctc_carte_configuratii', 'volume', 'ARRAY'), ('ctc_carte_configuratii', 'profil_versiune_id', 'bigint'),
      ('ctc_profil_pozitii', 'roluri_semnatari', 'ARRAY'), ('ctc_profil_pozitii', 'volum', 'text'), ('ctc_profil_pozitii', 'tip', 'text')
    ) v(t, c, tipuri) LOOP
    SELECT data_type INTO v_tip FROM information_schema.columns WHERE table_schema = 'public' AND table_name = r.t AND column_name = r.c;
    IF v_tip IS NULL OR NOT (v_tip = ANY (string_to_array(r.tipuri, '|'))) THEN
      RAISE EXCEPTION '20270123a: coloana %.% lipseste sau are alt tip (%; asteptat %)', r.t, r.c, coalesce(v_tip, 'lipsa'), r.tipuri;
    END IF;
  END LOOP;
END $pre$;

-- ─── 0. Lock-urile, ÎNAINTEA verificărilor de stare (L14), toate în aceeași încercare (un eșec le eliberează pe toate): SHARE ROW EXCLUSIVE pe ctc_carti
--     și pe tabelele S0a referite de FK-urile noi (ctc_carte_configuratii, ctc_carte_unitati, ctc_profil_pozitii), ACCESS EXCLUSIVE pe
--     ctc_documente_carte (coloană + CHECK-uri + trigger), NOWAIT, bugetul 1 s de la PRIMA încercare (șablonul 20270111a / 20270122a). ──
DO $lock$
DECLARE v_incercari integer := 0; v_t0 timestamptz := clock_timestamp(); v_buget constant interval := interval '1 second';
BEGIN
  LOOP
    IF clock_timestamp() >= v_t0 + v_buget THEN
      RAISE EXCEPTION '20270123a: BUGET_LOCK: ctc_carti / ctc_documente_carte / tabelele S0a ocupate; % incercari, % ms de la prima incercare (bugetul e 1 s de la prima incercare; % ms de la BEGIN); nimic schimbat',
        v_incercari, round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), round(extract(epoch FROM clock_timestamp() - now()) * 1000) USING ERRCODE = '55P03';
    END IF;
    v_incercari := v_incercari + 1;
    BEGIN
      LOCK TABLE public.ctc_carti, public.ctc_carte_configuratii, public.ctc_carte_unitati, public.ctc_profil_pozitii IN SHARE ROW EXCLUSIVE MODE NOWAIT;
      LOCK TABLE public.ctc_documente_carte IN ACCESS EXCLUSIVE MODE NOWAIT;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM pg_sleep(0.05);
    END;
  END LOOP;
  IF clock_timestamp() >= v_t0 + v_buget THEN
    RAISE EXCEPTION '20270123a: BUGET_LOCK: lock-urile obtinute abia la % ms de la prima incercare (% incercari; bugetul e 1 s de la prima incercare; % ms de la BEGIN); nimic schimbat',
      round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), v_incercari, round(extract(epoch FROM clock_timestamp() - now()) * 1000) USING ERRCODE = '55P03';
  END IF;
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270123a: lock la % ms de la BEGIN (% incercari, % ms de la prima incercare)',
    round(extract(epoch FROM clock_timestamp() - now()) * 1000), v_incercari, round(extract(epoch FROM clock_timestamp() - v_t0) * 1000);
END $lock$;

-- ─── 1. Starea de dinainte (sub lock): ctc_documente_carte EXACT ca în 20260930h (CHECK-urile surselor cu definițiile lor, trigger-ul updated_at) și
--     rândurile existente trec noul CHECK (fără referinta_id: sursele vechi, bucket-urile lor) — aplicarea nu modifică date. ──
DO $stare$
DECLARE v_rau text; v_n bigint; r record;
BEGIN
  SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) INTO v_rau FROM pg_trigger
   WHERE tgrelid = 'public.ctc_documente_carte'::regclass AND NOT tgisinternal;
  IF v_rau IS DISTINCT FROM 'ctc_documente_carte_updated_at' THEN
    RAISE EXCEPTION '20270123a: triggerele ctc_documente_carte difera de 20260930h: %', coalesce(v_rau, '(niciunul)');
  END IF;
  -- politicile: EXACT cele 4 permisive din 20260930h (se adaugă una RESTRICTIVE pe sursele noi)
  SELECT string_agg(polname::text || ':' || polcmd::text || ':' || CASE WHEN polpermissive THEN 'p' ELSE 'r' END, ', ' ORDER BY polname::text) INTO v_rau
    FROM pg_policy WHERE polrelid = 'public.ctc_documente_carte'::regclass;
  IF v_rau IS DISTINCT FROM 'ctc_documente_carte_delete:d:p, ctc_documente_carte_insert:a:p, ctc_documente_carte_select:r:p, ctc_documente_carte_update:w:p'
     OR (SELECT md5(string_agg(p.polname::text || '|' || p.polcmd::text || '|' || p.polpermissive::text || '|'
                               || coalesce((SELECT string_agg(x::regrole::text, ',' ORDER BY x::regrole::text) FROM unnest(p.polroles) x), '') || '|'
                               || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''), chr(10) ORDER BY p.polname::text))
           FROM pg_policy p WHERE p.polrelid = 'public.ctc_documente_carte'::regclass) IS DISTINCT FROM '940e0b2f6c176c9188792baec41bb6df' THEN  -- POLITICI_DOC_VECHI_MD5_20270123a
    RAISE EXCEPTION '20270123a: politicile ctc_documente_carte difera de 20260930h (nume / roluri / expresii): %', coalesce(v_rau, '(niciuna)');
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('ctc_documente_carte_sursa_check', 'CHECK ((sursa = ANY (ARRAY[''upload''::text, ''arhiva_comenzi''::text])))'),
      ('ctc_documente_carte_fisier_bucket_check', 'CHECK ((fisier_bucket = ANY (ARRAY[''ctc-documente''::text, ''comenzi-furnizor''::text])))'),
      ('ctc_doc_sursa_coerenta', 'CHECK ((((sursa = ''upload''::text) AND (fisier_bucket = ''ctc-documente''::text)) OR ((sursa = ''arhiva_comenzi''::text) AND (fisier_bucket = ''comenzi-furnizor''::text))))')
    ) v(nume, def) LOOP
    IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_documente_carte'::regclass AND k.conname = r.nume AND k.contype = 'c' AND k.convalidated)
       IS DISTINCT FROM r.def THEN
      RAISE EXCEPTION '20270123a: CHECK-ul %.% nu are definitia din 20260930h', 'ctc_documente_carte', r.nume;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_documente_carte'::regclass AND k.contype = 'c'
        AND (pg_get_constraintdef(k.oid) ~ 'sursa' OR pg_get_constraintdef(k.oid) ~ 'fisier_bucket')) <> 3 THEN
    RAISE EXCEPTION '20270123a: alte CHECK-uri pe sursa / fisier_bucket in ctc_documente_carte decat cele 3 din 20260930h';
  END IF;
  SELECT count(*) INTO v_n FROM public.ctc_documente_carte d
   WHERE NOT ((d.sursa = 'upload' AND d.fisier_bucket = 'ctc-documente') OR (d.sursa = 'arhiva_comenzi' AND d.fisier_bucket = 'comenzi-furnizor'));
  IF v_n > 0 THEN RAISE EXCEPTION '20270123a: % randuri ctc_documente_carte in afara surselor 20260930h; nimic schimbat', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.ctc_documente_carte;
  RAISE NOTICE '20270123a: randuri ctc_documente_carte existente (neatinse; trec noul CHECK fara referinta_id): %', v_n;
END $stare$;

-- ─── 2. Listele registrului: O SINGURĂ definiție (L19) pentru CHECK-uri, gărzi, RPC-uri și ecran ──────────────────────────────────────────────
-- pozitii_tip: pozițiile GENERATE ale profilului Transgaz v1 (20270122a) care se emit din registru → tipul de document al numerotării (aceeași listă de
-- tipuri ca ctc_carte_configuratii.numerotare); o versiune de profil cu alte coduri = migrare care schimbă lista. roluri = aceeași listă ca CHECK-ul
-- ctc_profil_pozitii.roluri_semnatari (paritate în proba locală). tranzitii = tabelul stărilor (L20: CHECK-ul și garda derivă din el).
CREATE FUNCTION public.fn_ctc_registru_optiuni() RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT jsonb_build_object(
    'stari', jsonb_build_array('ciorna', 'tiparit', 'semnat', 'in_carte', 'anulat'),
    'tranzitii', jsonb_build_object(
      'ciorna',   jsonb_build_array('tiparit', 'anulat'),
      'tiparit',  jsonb_build_array('semnat', 'anulat'),
      'semnat',   jsonb_build_array('in_carte', 'anulat'),
      'in_carte', jsonb_build_array('anulat'),
      'anulat',   jsonb_build_array()),
    'politici_cu_serie', jsonb_build_array('serie_pe_tip_proiect', 'serie_comuna_proiect_volum', 'numerotare_proprie', 'registrul_constructorului'),
    'politici_emitere', jsonb_build_array('serie_pe_tip_proiect', 'serie_comuna_proiect_volum', 'numerotare_proprie', 'registrul_constructorului', 'fara_numar'),
    'roluri', jsonb_build_array('ctc', 'sef_santier', 'rte', 'rts', 'diriginte', 'proiectant', 'isc', 'examinator_vt', 'controlor', 'subcontractor'),
    'pozitii_tip', jsonb_build_object(
      'p1_pvrc_material', 'pvrc', 'p2_pvrc_unitate', 'pvrc', 'c_pvrc', 'pvrc',
      'p2_pvla', 'pvla', 'c_pvla', 'pvla',
      'p3_pv_rezistenta', 'pv_proba', 'p3_pv_etanseitate', 'pv_proba',
      'p3_fd_rezistenta', 'fd_proba', 'p3_fd_etanseitate', 'fd_proba',
      'p2_pvv', 'pvv', 'p2_tabel_sudura', 'tabel_sudura', 'p2_buletin_vt', 'buletin_vt',
      'p1_decizie_rte', 'decizie', 'p1_decizie_rts', 'decizie', 'p1_decizie_sef_santier', 'decizie', 'p1_decizie_ctc', 'decizie'),
    'tipuri_dezactivate', jsonb_build_array('decizie'),
    'origini', jsonb_build_array('emis', 'import_istoric'),
    'operatii', jsonb_build_array('emite', 'tipareste', 'versiune_noua', 'anuleaza', 'scan', 'avanseaza', 'bifa', 'bifa_retrage', 'serie_istorica', 'import_istoric'),
    'surse_document', jsonb_build_object('upload', 'ctc-documente', 'arhiva_comenzi', 'comenzi-furnizor', 'buletin_ndt', 'izo-ndt',
                                         'probe', 'executie-contracte', 'registru', 'ctc-documente'))
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_optiuni() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_optiuni() TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_registru_optiuni() IS 'CTC (registrul S0b): listele registrului — stările și tranzițiile, politicile cu serie, rolurile, pozițiile profilului emise → tipul de document, operațiile, sursele documentelor cărții. Singura definiție; o citesc CHECK-urile, gărzile, RPC-urile și ecranul. 20270123a.';

CREATE FUNCTION public.fn_ctc_registru_tranzitie_permisa(p_din text, p_in text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT p_din IS NOT NULL AND p_in IS NOT NULL AND coalesce((public.fn_ctc_registru_optiuni() -> 'tranzitii' -> p_din) ? p_in, false)
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_tranzitie_permisa(text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_tranzitie_permisa(text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_registru_tranzitie_permisa(text, text) IS 'CTC (registrul S0b): tranziția de stare e în tabelul fn_ctc_registru_optiuni()->tranzitii. 20270123a.';

-- cheia seriei după politica aplicată (O definiție: o folosesc alocarea și CHECK-ul seriilor). Intrările irelevante pentru politică se ignoră;
-- intrarea necesară lipsă sau o politică fără serie = NULL (CHECK-ul cere explicit IS NOT NULL — un NULL nu trece).
--   serie_pe_tip_proiect      = (carte, tip)          volum NULL (pe proiect: o carte pe proiect)   cheie 'tip:<tip>'
--   serie_comuna_proiect_volum = (carte, volum)       S0-1: PVRC + PVLA + PV de probă împreună       cheie 'comuna'
--   numerotare_proprie         = (carte, volum, tip)  tabel de sudură / buletin VT: n = 1..k          cheie 'proprie:<tip>'
--   registrul_constructorului  = (carte)              S0-2: FD-ul de probă, pe proiect              cheie 'constructor'
CREATE FUNCTION public.fn_ctc_registru_cheie_serie(p_politica text, p_tip text, p_volum text) RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT CASE
    WHEN p_politica = 'serie_pe_tip_proiect' AND p_tip IS NOT NULL
      THEN jsonb_build_object('volum', NULL, 'tip', p_tip, 'cheie', 'tip:' || p_tip)
    WHEN p_politica = 'serie_comuna_proiect_volum' AND p_volum IS NOT NULL
      THEN jsonb_build_object('volum', p_volum, 'tip', NULL, 'cheie', 'comuna')
    WHEN p_politica = 'numerotare_proprie' AND p_tip IS NOT NULL AND p_volum IS NOT NULL
      THEN jsonb_build_object('volum', p_volum, 'tip', p_tip, 'cheie', 'proprie:' || p_tip)
    WHEN p_politica = 'registrul_constructorului'
      THEN jsonb_build_object('volum', NULL, 'tip', NULL, 'cheie', 'constructor')
  END
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_cheie_serie(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_cheie_serie(text, text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_registru_cheie_serie(text, text, text) IS 'CTC (registrul S0b): cheia seriei (volum / tip / cheie) după politica de numerotare a tipului de document; NULL = politica nu are serie sau lipsește o intrare. O folosesc alocarea și CHECK-ul seriilor. 20270123a.';

-- ─── 3. Tabelele registrului ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE public.ctc_registru_serii (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id       bigint NOT NULL REFERENCES public.ctc_carti(id),
  volum          text CHECK (volum IS NULL OR public.fn_ctc_config_optiuni() -> 'volume' ? volum),
  cheie          text NOT NULL CHECK (length(cheie) <= 80),
  istorica       boolean NOT NULL,
  politica       text CHECK (politica IS NULL OR public.fn_ctc_registru_optiuni() -> 'politici_cu_serie' ? politica),
  tip_document   text CHECK (tip_document IS NULL OR public.fn_ctc_config_optiuni() -> 'numerotare' -> 'tipuri' ? tip_document),
  eticheta       text CHECK (eticheta IS NULL OR eticheta ~ '^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,29}$'),
  descriere      text CHECK (descriere IS NULL OR (btrim(descriere) <> '' AND length(descriere) <= 500)),
  ultimul_numar  integer NOT NULL DEFAULT 0 CHECK (ultimul_numar >= 0),
  confirmata_de  uuid,
  confirmata_la  timestamptz,
  creat_de       uuid NOT NULL,
  creat_la       timestamptz NOT NULL DEFAULT now(),
  -- seria emiterilor noi: cheia = EXACT cea a politicii (fn_ctc_registru_cheie_serie, cerută nenulă); seria istorică: etichetă + descriere confirmate
  CONSTRAINT ctc_registru_serii_forma_ck CHECK (
    (istorica AND politica IS NULL AND tip_document IS NULL AND volum IS NOT NULL AND eticheta IS NOT NULL AND descriere IS NOT NULL
       AND cheie = 'istorica:' || eticheta AND ultimul_numar = 0 AND confirmata_de IS NOT NULL AND confirmata_la IS NOT NULL)
    OR (NOT istorica AND eticheta IS NULL AND descriere IS NULL AND confirmata_de IS NULL AND confirmata_la IS NULL
       AND public.fn_ctc_registru_cheie_serie(politica, tip_document, volum) IS NOT NULL
       AND public.fn_ctc_registru_cheie_serie(politica, tip_document, volum) = jsonb_build_object('volum', volum, 'tip', tip_document, 'cheie', cheie))),
  CONSTRAINT ctc_registru_serii_cheie_uq UNIQUE NULLS NOT DISTINCT (carte_id, volum, cheie),
  CONSTRAINT ctc_registru_serii_id_carte_uq UNIQUE (id, carte_id)
);
COMMENT ON TABLE public.ctc_registru_serii IS '[CTC S0b] Seriile registrului comun pe carte: cheia după politica de numerotare (D2, S0-1, S0-2) cu ultimul număr alocat, sau serie istorică confirmată de CTC (§5.10). Scriere doar prin RPC-urile registrului. 20270123a.';

CREATE TABLE public.ctc_registru_documente (
  id                      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_uid            uuid NOT NULL,
  carte_id                bigint NOT NULL REFERENCES public.ctc_carti(id),
  volum                   text NOT NULL CHECK (public.fn_ctc_config_optiuni() -> 'volume' ? volum),
  tip_document            text NOT NULL CHECK (public.fn_ctc_config_optiuni() -> 'numerotare' -> 'tipuri' ? tip_document),
  pozitie_id              bigint NOT NULL REFERENCES public.ctc_profil_pozitii(id),
  unitate_id              bigint REFERENCES public.ctc_carte_unitati(id),
  proba_id                bigint,   -- executie_probe_tronsoane.id al proiectului cărții, verificat de RPC (fără FK: modulul Probe nu primește trigger-e)
  origine                 text NOT NULL CHECK (public.fn_ctc_registru_optiuni() -> 'origini' ? origine),
  politica                text CHECK (politica IS NULL OR public.fn_ctc_registru_optiuni() -> 'politici_emitere' ? politica),
  configuratie_id         bigint REFERENCES public.ctc_carte_configuratii(id),
  serie_id                bigint,
  numar                   integer CHECK (numar IS NULL OR numar >= 1),
  numar_tiparit           text CHECK (numar_tiparit IS NULL OR (btrim(numar_tiparit) <> '' AND length(numar_tiparit) <= 60)),
  numar_canonic           text CHECK (numar_canonic IS NULL OR (btrim(numar_canonic) <> '' AND numar_canonic = btrim(numar_canonic) AND length(numar_canonic) <= 60)),
  versiune                integer NOT NULL CHECK (versiune >= 1),
  versiune_precedenta_id  bigint REFERENCES public.ctc_registru_documente(id),
  motiv_versiune          text CHECK (motiv_versiune IS NULL OR (btrim(motiv_versiune) <> '' AND length(motiv_versiune) <= 500)),
  stare                   text NOT NULL CHECK (public.fn_ctc_registru_optiuni() -> 'stari' ? stare),
  roluri_cerute           text[] NOT NULL CHECK (cardinality(roluri_cerute) >= 1 AND array_position(roluri_cerute, NULL) IS NULL
                                          AND to_jsonb(roluri_cerute) <@ (public.fn_ctc_registru_optiuni() -> 'roluri')),
  sursa_fisier            text CHECK (sursa_fisier IS NULL OR sursa_fisier ~ '^registru/[0-9]{1,18}/[0-9]{1,18}/[A-Za-z0-9][A-Za-z0-9._-]{0,150}[.]pdf$'),
  motiv_anulare           text CHECK (motiv_anulare IS NULL OR (btrim(motiv_anulare) <> '' AND length(motiv_anulare) <= 500)),
  anulat_de               uuid,
  anulat_la               timestamptz,
  creat_de                uuid NOT NULL,
  creat_la                timestamptz NOT NULL DEFAULT now(),
  actualizat_de           uuid NOT NULL,
  actualizat_la           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_registru_documente_serie_fk FOREIGN KEY (serie_id, carte_id) REFERENCES public.ctc_registru_serii(id, carte_id),
  -- forma pe origine și stare (ciorna emisă — vie sau anulată înainte de tipărire: nimic alocat; emis tipărit: politica + configurația, serie + număr
  -- exact când politica are serie; import istoric: serie istorică + numărul tipărit și canonic, fără număr alocat). Jakarinos r1 P1: ciorna se anulează.
  CONSTRAINT ctc_registru_documente_forma_ck CHECK (
    (origine = 'emis' AND stare IN ('ciorna', 'anulat') AND versiune = 1 AND politica IS NULL AND configuratie_id IS NULL AND serie_id IS NULL AND numar IS NULL
       AND numar_tiparit IS NULL AND numar_canonic IS NULL)
    OR (origine = 'emis' AND stare <> 'ciorna' AND politica IS NOT NULL AND configuratie_id IS NOT NULL AND numar_tiparit IS NULL AND numar_canonic IS NULL
       AND ((politica = 'fara_numar') = (serie_id IS NULL)) AND ((serie_id IS NULL) = (numar IS NULL)))
    OR (origine = 'import_istoric' AND stare <> 'ciorna' AND politica IS NULL AND configuratie_id IS NULL AND serie_id IS NOT NULL AND numar IS NULL
       AND numar_tiparit IS NOT NULL AND numar_canonic IS NOT NULL)),
  CONSTRAINT ctc_registru_documente_versiune_ck CHECK ((versiune = 1) = (versiune_precedenta_id IS NULL) AND (versiune = 1) = (motiv_versiune IS NULL)),
  CONSTRAINT ctc_registru_documente_anulat_ck CHECK ((stare = 'anulat') = (motiv_anulare IS NOT NULL AND anulat_de IS NOT NULL AND anulat_la IS NOT NULL)),
  CONSTRAINT ctc_registru_documente_scan_ck CHECK (stare NOT IN ('semnat', 'in_carte') OR sursa_fisier IS NOT NULL),
  CONSTRAINT ctc_registru_documente_versiune_uq UNIQUE (document_uid, versiune)
);
-- L16: o singură versiune vie pe document; numărul alocat ținut pe versiunea 1 pentru totdeauna (anularea nu îl eliberează)
CREATE UNIQUE INDEX ctc_registru_documente_curent_uq ON public.ctc_registru_documente (document_uid) WHERE stare <> 'anulat';
CREATE UNIQUE INDEX ctc_registru_documente_numar_uq ON public.ctc_registru_documente (serie_id, numar) WHERE numar IS NOT NULL AND versiune = 1;
CREATE INDEX ctc_registru_documente_carte_ix ON public.ctc_registru_documente (carte_id, tip_document, id);
CREATE INDEX ctc_registru_documente_istoric_ix ON public.ctc_registru_documente (serie_id, numar_canonic) WHERE numar_canonic IS NOT NULL;
COMMENT ON TABLE public.ctc_registru_documente IS '[CTC S0b] Registrul comun al documentelor cărții: o versiune pe rând (D13), poziția din profil → tip și volum, numărul alocat de server pe serie (D2) sau identitatea internă (fara_numar), importul istoric ca text (§5.10), stare ciorna / tiparit / semnat / in_carte / anulat, rolurile cerute la semnare (D14). Scriere doar prin RPC-urile registrului. 20270123a.';

CREATE TABLE public.ctc_registru_semnaturi (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id      bigint NOT NULL REFERENCES public.ctc_registru_documente(id),
  carte_id         bigint NOT NULL REFERENCES public.ctc_carti(id),
  rol              text NOT NULL CHECK (public.fn_ctc_registru_optiuni() -> 'roluri' ? rol),
  employee_id      integer,   -- employees.id, verificat de RPC (fără FK: tabelul HR nu primește trigger-e)
  extern_nume      text CHECK (extern_nume IS NULL OR (btrim(extern_nume) <> '' AND length(extern_nume) <= 200)),
  data_semnare     date NOT NULL,
  hr_decizie_id    bigint,
  stare            text NOT NULL DEFAULT 'activa' CHECK (stare IN ('activa', 'retrasa')),
  motiv_retragere  text CHECK (motiv_retragere IS NULL OR (btrim(motiv_retragere) <> '' AND length(motiv_retragere) <= 500)),
  creat_de         uuid NOT NULL,
  creat_la         timestamptz NOT NULL DEFAULT now(),
  retrasa_de       uuid,
  retrasa_la       timestamptz,
  CONSTRAINT ctc_registru_semnaturi_semnatar_ck CHECK ((employee_id IS NULL) <> (extern_nume IS NULL)),
  -- legătura cu hr_decizii (titularul pe rol + perioadă, D5) vine în S9a; până atunci coloana e rezervată (NULL)
  CONSTRAINT ctc_registru_semnaturi_hr_decizie_s9a_ck CHECK (hr_decizie_id IS NULL),
  CONSTRAINT ctc_registru_semnaturi_retrasa_ck CHECK ((stare = 'retrasa') = (motiv_retragere IS NOT NULL AND retrasa_de IS NOT NULL AND retrasa_la IS NOT NULL))
);
CREATE UNIQUE INDEX ctc_registru_semnaturi_rol_uq ON public.ctc_registru_semnaturi (document_id, rol) WHERE stare = 'activa';
COMMENT ON TABLE public.ctc_registru_semnaturi IS '[CTC S0b] Bifele de semnătură pe rol ale unui document din registru (D14): angajat sau extern, data semnării; retragere cu motiv, fără ștergere. hr_decizie_id rezervat S9a. 20270123a.';

CREATE TABLE public.ctc_registru_intentii (
  cheie        uuid PRIMARY KEY,
  operatie     text NOT NULL CHECK (public.fn_ctc_registru_optiuni() -> 'operatii' ? operatie),
  amprenta     text NOT NULL CHECK (amprenta ~ '^[0-9a-f]{32}$'),
  rezultat_id  bigint,
  creat_de     uuid NOT NULL,
  creat_la     timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.ctc_registru_intentii IS '[CTC S0b] Cheile de intenție ale scrierilor din registru (L04 / L05): operația, amprenta cererii, rezultatul (documentul / seria / bifa). Retry cu aceeași cheie = același rezultat; altă cerere pe aceeași cheie = refuz. 20270123a.';

-- ─── 4. Gărzile (L07 / L08): proveniența din auth.uid(), identitate înghețată, stări din tabelul tranzițiilor, fără ștergeri ───────────────────
CREATE FUNCTION public.fn_ctc_registru_serie_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: seriile registrului se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now(); NEW.ultimul_numar := 0;
    IF NEW.istorica THEN NEW.confirmata_de := auth.uid(); NEW.confirmata_la := now(); END IF;
    RETURN NEW;
  END IF;
  -- UPDATE: doar ultimul_numar, crescut cu EXACT 1 (alocarea); restul e înghețat
  IF to_jsonb(NEW) - 'ultimul_numar' IS DISTINCT FROM to_jsonb(OLD) - 'ultimul_numar' OR NEW.ultimul_numar IS DISTINCT FROM OLD.ultimul_numar + 1 THEN
    RAISE EXCEPTION 'ctc: o serie a registrului nu se modifică; numărul crește doar cu 1, la alocare' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_serie_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_registru_serie_garda() IS 'CTC (trigger): seriile registrului — proveniența și confirmarea seriei istorice din auth.uid(); singura schimbare = ultimul_numar + 1. 20270123a.';
CREATE TRIGGER trg_ctc_registru_serie_garda BEFORE INSERT OR UPDATE ON public.ctc_registru_serii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_registru_serie_garda();

CREATE FUNCTION public.fn_ctc_registru_doc_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: registrul se scrie doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now(); NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();
    IF NEW.stare = 'anulat' OR NEW.anulat_de IS NOT NULL OR NEW.anulat_la IS NOT NULL OR NEW.motiv_anulare IS NOT NULL OR NEW.sursa_fisier IS NOT NULL
       OR NEW.stare NOT IN ('ciorna', 'tiparit') THEN
      RAISE EXCEPTION 'ctc: un document nou intră în registru ca ciornă sau tipărit, fără scan și fără anulare' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  -- UPDATE: identitatea, versiunea și proveniența sunt înghețate
  IF NEW.document_uid <> OLD.document_uid OR NEW.carte_id <> OLD.carte_id OR NEW.volum <> OLD.volum OR NEW.tip_document <> OLD.tip_document
     OR NEW.pozitie_id <> OLD.pozitie_id OR NEW.unitate_id IS DISTINCT FROM OLD.unitate_id OR NEW.proba_id IS DISTINCT FROM OLD.proba_id
     OR NEW.origine <> OLD.origine OR NEW.versiune <> OLD.versiune OR NEW.versiune_precedenta_id IS DISTINCT FROM OLD.versiune_precedenta_id
     OR NEW.motiv_versiune IS DISTINCT FROM OLD.motiv_versiune OR NEW.roluri_cerute <> OLD.roluri_cerute
     OR NEW.numar_tiparit IS DISTINCT FROM OLD.numar_tiparit OR NEW.numar_canonic IS DISTINCT FROM OLD.numar_canonic
     OR NEW.creat_de <> OLD.creat_de OR NEW.creat_la <> OLD.creat_la THEN
    RAISE EXCEPTION 'ctc: identitatea unui document din registru e înghețată (corectura = versiune nouă, D13)' USING ERRCODE = '23514';
  END IF;
  -- stările: doar tranzițiile din tabel (L20); un document anulat nu se mai schimbă
  IF NEW.stare <> OLD.stare AND NOT public.fn_ctc_registru_tranzitie_permisa(OLD.stare, NEW.stare) THEN
    RAISE EXCEPTION 'ctc: tranziția % → % nu e permisă în registru', OLD.stare, NEW.stare USING ERRCODE = '23514';
  END IF;
  IF OLD.stare = 'anulat' THEN
    RAISE EXCEPTION 'ctc: un document anulat nu se mai modifică' USING ERRCODE = '23514';
  END IF;
  -- numerotarea se fixează O DATĂ, la tipărirea unei ciorne (ciorna → tiparit); apoi e înghețată
  IF (NEW.politica IS DISTINCT FROM OLD.politica OR NEW.configuratie_id IS DISTINCT FROM OLD.configuratie_id
      OR NEW.serie_id IS DISTINCT FROM OLD.serie_id OR NEW.numar IS DISTINCT FROM OLD.numar)
     AND NOT (OLD.stare = 'ciorna' AND NEW.stare = 'tiparit') THEN
    RAISE EXCEPTION 'ctc: numărul unui document se alocă o singură dată, la tipărire' USING ERRCODE = '23514';
  END IF;
  -- scanul: se pune / înlocuiește doar cât documentul e tipărit (după semnare e înghețat)
  IF NEW.sursa_fisier IS DISTINCT FROM OLD.sursa_fisier AND NOT (OLD.stare = 'tiparit' AND NEW.stare = 'tiparit') THEN
    RAISE EXCEPTION 'ctc: scanul se încarcă doar pe un document tipărit, înainte de semnare' USING ERRCODE = '23514';
  END IF;
  IF NEW.stare = 'anulat' THEN
    NEW.anulat_de := auth.uid(); NEW.anulat_la := now();
  ELSIF NEW.anulat_de IS NOT NULL OR NEW.anulat_la IS NOT NULL OR NEW.motiv_anulare IS NOT NULL THEN
    RAISE EXCEPTION 'ctc: anularea se scrie doar odată cu starea anulat' USING ERRCODE = '23514';
  END IF;
  NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_doc_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_registru_doc_garda() IS 'CTC (trigger): documentele registrului — proveniența din auth.uid(), identitate și versiune înghețate, stări din tabelul tranzițiilor, numărul fixat o dată la tipărire, scanul doar pe tipărit, anularea finală. 20270123a.';
CREATE TRIGGER trg_ctc_registru_doc_garda BEFORE INSERT OR UPDATE ON public.ctc_registru_documente FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_registru_doc_garda();

CREATE FUNCTION public.fn_ctc_registru_semn_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: bifele de semnătură se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now();
    -- cartea bifei = cartea documentului (politica de citire stă pe ea)
    NEW.carte_id := (SELECT d.carte_id FROM public.ctc_registru_documente d WHERE d.id = NEW.document_id);
    IF NEW.stare <> 'activa' OR NEW.retrasa_de IS NOT NULL OR NEW.retrasa_la IS NOT NULL OR NEW.motiv_retragere IS NOT NULL THEN
      RAISE EXCEPTION 'ctc: o bifă nouă e activă, fără retragere' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) - 'stare' - 'motiv_retragere' - 'retrasa_de' - 'retrasa_la' IS DISTINCT FROM to_jsonb(OLD) - 'stare' - 'motiv_retragere' - 'retrasa_de' - 'retrasa_la'
     OR NOT (OLD.stare = 'activa' AND NEW.stare = 'retrasa') THEN
    RAISE EXCEPTION 'ctc: o bifă nu se modifică; se retrage o singură dată, cu motiv' USING ERRCODE = '23514';
  END IF;
  NEW.retrasa_de := auth.uid(); NEW.retrasa_la := now();
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_semn_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_registru_semn_garda() IS 'CTC (trigger): bifele de semnătură — proveniența din auth.uid(), imuabile în afara retragerii (o dată, cu motiv). 20270123a.';
CREATE TRIGGER trg_ctc_registru_semn_garda BEFORE INSERT OR UPDATE ON public.ctc_registru_semnaturi FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_registru_semn_garda();

CREATE FUNCTION public.fn_ctc_registru_intentie_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: cheile de intenție se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now(); NEW.rezultat_id := NULL;
    RETURN NEW;
  END IF;
  -- singura schimbare: rezultatul, o dată (NULL → id), de același cont
  IF to_jsonb(NEW) - 'rezultat_id' IS DISTINCT FROM to_jsonb(OLD) - 'rezultat_id' OR OLD.rezultat_id IS NOT NULL OR NEW.rezultat_id IS NULL
     OR OLD.creat_de <> auth.uid() THEN
    RAISE EXCEPTION 'ctc: o cheie de intenție primește rezultatul o singură dată' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_intentie_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_registru_intentie_garda() IS 'CTC (trigger): cheile de intenție — proveniența din auth.uid(); singura schimbare = rezultatul, o dată. 20270123a.';
CREATE TRIGGER trg_ctc_registru_intentie_garda BEFORE INSERT OR UPDATE ON public.ctc_registru_intentii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_registru_intentie_garda();

CREATE FUNCTION public.fn_ctc_registru_refuz_stergere() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  RAISE EXCEPTION 'ctc: % nu se șterge (registrul păstrează istoricul: documentele se anulează, bifele se retrag)', TG_TABLE_NAME USING ERRCODE = '23514';
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_refuz_stergere() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_registru_refuz_stergere() IS 'CTC (trigger): refuză DELETE / TRUNCATE pe tabelele registrului (istoric). 20270123a.';
CREATE TRIGGER trg_ctc_registru_serii_fara_stergere BEFORE DELETE ON public.ctc_registru_serii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_registru_refuz_stergere();
CREATE TRIGGER trg_ctc_registru_serii_fara_truncate BEFORE TRUNCATE ON public.ctc_registru_serii FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_registru_refuz_stergere();
CREATE TRIGGER trg_ctc_registru_documente_fara_stergere BEFORE DELETE ON public.ctc_registru_documente FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_registru_refuz_stergere();
CREATE TRIGGER trg_ctc_registru_documente_fara_truncate BEFORE TRUNCATE ON public.ctc_registru_documente FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_registru_refuz_stergere();
CREATE TRIGGER trg_ctc_registru_semnaturi_fara_stergere BEFORE DELETE ON public.ctc_registru_semnaturi FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_registru_refuz_stergere();
CREATE TRIGGER trg_ctc_registru_semnaturi_fara_truncate BEFORE TRUNCATE ON public.ctc_registru_semnaturi FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_registru_refuz_stergere();
CREATE TRIGGER trg_ctc_registru_intentii_fara_stergere BEFORE DELETE ON public.ctc_registru_intentii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_registru_refuz_stergere();
CREATE TRIGGER trg_ctc_registru_intentii_fara_truncate BEFORE TRUNCATE ON public.ctc_registru_intentii FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_registru_refuz_stergere();

-- ─── 5. RLS + drepturi: clienții doar citesc (authenticated, prin drept); anon / service_role nimic; scrierile doar prin RPC-uri ───────────────
ALTER TABLE public.ctc_registru_serii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_registru_documente ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_registru_semnaturi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_registru_intentii ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ctc_registru_serii, public.ctc_registru_documente, public.ctc_registru_semnaturi, public.ctc_registru_intentii FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.ctc_registru_serii_id_seq, public.ctc_registru_documente_id_seq, public.ctc_registru_semnaturi_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.ctc_registru_serii, public.ctc_registru_documente, public.ctc_registru_semnaturi, public.ctc_registru_intentii TO authenticated;
CREATE POLICY ctc_registru_serii_select ON public.ctc_registru_serii FOR SELECT TO authenticated USING (public.fn_ctc_carte_drept(carte_id, false));
CREATE POLICY ctc_registru_documente_select ON public.ctc_registru_documente FOR SELECT TO authenticated USING (public.fn_ctc_carte_drept(carte_id, false));
CREATE POLICY ctc_registru_semnaturi_select ON public.ctc_registru_semnaturi FOR SELECT TO authenticated USING (public.fn_ctc_carte_drept(carte_id, false));
-- cheile proprii (L05: după un răspuns necunoscut ecranul își caută cheia în jurnal), doar cu dreptul CTC
CREATE POLICY ctc_registru_intentii_select ON public.ctc_registru_intentii FOR SELECT TO authenticated USING (creat_de = auth.uid() AND public.fn_ctc_drept(false));

-- ─── 6. Uneltele interne ale RPC-urilor (EXECUTE doar proprietarul; chemate din RPC-urile DEFINER) ─────────────────────────────────────────────
-- cheia intenției (L04): revendicare atomică ÎNAINTEA oricărui lock (INSERT … ON CONFLICT DO NOTHING; o cerere concurentă cu aceeași cheie așteaptă
-- commit-ul celeilalte). Întoarce NULL = cerere nouă (RPC-ul continuă și scrie rezultatul), altfel id-ul rezultatului deja scris.
-- Aceeași cheie cu altă operație / altă amprentă / alt cont = CT409 (apelul nu execută nimic; cheia există deja pe server).
CREATE FUNCTION public.fn_ctc_registru_intentie(p_cheie uuid, p_operatie text, p_amprenta text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_n integer; v_i public.ctc_registru_intentii%ROWTYPE;
BEGIN
  IF p_cheie IS NULL THEN
    RAISE EXCEPTION 'ctc: lipsește cheia de intenție (UUID per acțiune, refolosită la reîncercare)' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.ctc_registru_intentii (cheie, operatie, amprenta, creat_de) VALUES (p_cheie, p_operatie, p_amprenta, auth.uid())
  ON CONFLICT (cheie) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 1 THEN RETURN NULL; END IF;
  SELECT i.* INTO v_i FROM public.ctc_registru_intentii i WHERE i.cheie = p_cheie;
  IF v_i.creat_de IS DISTINCT FROM auth.uid() OR v_i.operatie IS DISTINCT FROM p_operatie OR v_i.amprenta IS DISTINCT FROM p_amprenta OR v_i.rezultat_id IS NULL THEN
    -- cod PROPRIU (nu 22023): clientul trebuie să-l deosebească de un refuz de business — cheia EXISTĂ pe server (altă cerere / alt cont), deci
    -- intenția locală nu e dovedit neexecutată (L05, Jakarinos ecran r1 P1)
    RAISE EXCEPTION 'ctc: cheia de intenție a fost folosită pentru altă cerere; apelul acesta nu a executat nimic' USING ERRCODE = 'CT409';
  END IF;
  RETURN v_i.rezultat_id;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_intentie(uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_registru_intentie(uuid, text, text) IS 'CTC (intern): revendicarea cheii de intenție (L04); NULL = cerere nouă, altfel rezultatul deja scris; altă cerere pe aceeași cheie = CT409. 20270123a.';

-- alocarea numărului unei ciorne (ciorna → tiparit). Apelantul ține deja: cartea FOR KEY SHARE, configurația activă FOR SHARE, documentul FOR UPDATE.
-- Ordinea de aici: pg_advisory_xact_lock(carte, volum, cheie) → seria (creată la nevoie) FOR UPDATE → ultimul + 1.
CREATE FUNCTION public.fn_ctc_registru_aloca(p_document bigint, p_configuratie bigint) RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_d public.ctc_registru_documente%ROWTYPE; v_cfg public.ctc_carte_configuratii%ROWTYPE; v_pol text; v_k jsonb;
        v_s public.ctc_registru_serii%ROWTYPE;
BEGIN
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = p_document;
  SELECT k.* INTO v_cfg FROM public.ctc_carte_configuratii k WHERE k.id = p_configuratie AND k.carte_id = v_d.carte_id AND k.stare = 'activa';
  IF v_d.id IS NULL OR v_d.stare <> 'ciorna' OR v_cfg.id IS NULL THEN
    RAISE EXCEPTION 'ctc: alocarea cere o ciornă a cărții și configurația ei activă' USING ERRCODE = '23514';
  END IF;
  IF public.fn_ctc_registru_optiuni() -> 'tipuri_dezactivate' ? v_d.tip_document THEN
    RAISE EXCEPTION 'ctc: tipul % nu se numerotează din registru până la decizia owner-ului (S0 §4, întrebarea 1)', v_d.tip_document USING ERRCODE = '23514';
  END IF;
  v_pol := v_cfg.numerotare ->> v_d.tip_document;
  IF v_pol IS NULL OR v_pol = 'necunoscut' THEN
    RAISE EXCEPTION 'ctc: configurația activă nu spune cum se numerotează tipul % (politica necunoscută); se fixează întâi în configurație', v_d.tip_document USING ERRCODE = '23514';
  END IF;
  IF v_pol = 'dezactivat' THEN
    RAISE EXCEPTION 'ctc: numerotarea tipului % e dezactivată în configurația activă', v_d.tip_document USING ERRCODE = '23514';
  END IF;
  IF NOT (public.fn_ctc_registru_optiuni() -> 'politici_emitere' ? v_pol) THEN
    RAISE EXCEPTION 'ctc: politica % nu e cunoscută registrului', v_pol USING ERRCODE = '23514';
  END IF;
  IF v_pol = 'fara_numar' THEN
    UPDATE public.ctc_registru_documente d SET stare = 'tiparit', politica = v_pol, configuratie_id = v_cfg.id WHERE d.id = v_d.id RETURNING * INTO v_d;
    RETURN v_d;
  END IF;
  v_k := public.fn_ctc_registru_cheie_serie(v_pol, v_d.tip_document, v_d.volum);
  IF v_k IS NULL THEN RAISE EXCEPTION 'ctc: politica % nu dă o serie pentru tipul %', v_pol, v_d.tip_document USING ERRCODE = '23514'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ctc_registru:' || v_d.carte_id::text || ':' || coalesce(v_k ->> 'volum', '*') || ':' || (v_k ->> 'cheie'), 0));
  INSERT INTO public.ctc_registru_serii (carte_id, volum, cheie, istorica, politica, tip_document, creat_de)
  VALUES (v_d.carte_id, v_k ->> 'volum', v_k ->> 'cheie', false, v_pol, v_k ->> 'tip', auth.uid())
  ON CONFLICT (carte_id, volum, cheie) DO NOTHING;
  SELECT s.* INTO v_s FROM public.ctc_registru_serii s
   WHERE s.carte_id = v_d.carte_id AND s.volum IS NOT DISTINCT FROM (v_k ->> 'volum') AND s.cheie = (v_k ->> 'cheie') FOR UPDATE;
  IF v_s.id IS NULL OR v_s.istorica OR v_s.politica IS DISTINCT FROM v_pol THEN
    RAISE EXCEPTION 'ctc: seria % a cărții nu e o serie a politicii %', v_k ->> 'cheie', v_pol USING ERRCODE = '23514';
  END IF;
  UPDATE public.ctc_registru_serii s SET ultimul_numar = s.ultimul_numar + 1 WHERE s.id = v_s.id RETURNING * INTO v_s;
  UPDATE public.ctc_registru_documente d SET stare = 'tiparit', politica = v_pol, configuratie_id = v_cfg.id, serie_id = v_s.id, numar = v_s.ultimul_numar
   WHERE d.id = v_d.id RETURNING * INTO v_d;
  RETURN v_d;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_aloca(bigint, bigint) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_registru_aloca(bigint, bigint) IS 'CTC (intern): alocarea numărului la tipărire după politica din configurația activă (necunoscut / dezactivat / decizie = refuz; fara_numar = fără serie); advisory pe serie → seria FOR UPDATE → ultimul + 1. 20270123a.';

-- ─── 7. RPC-urile (SECURITY DEFINER, proprietar postgres). Ordinea lock-urilor (L06) în fiecare: cheia intenției → carte FOR KEY SHARE →
--     configurația activă FOR SHARE → documentul FOR UPDATE → advisory(seria) → seria FOR UPDATE. ─────────────────────────────────────────────
-- emite: o ciornă pe o poziție GENERATĂ a profilului configurației active (poziția → tip + volum), unitate / probă opționale ale aceleiași cărți /
-- aceluiași proiect, rolurile cerute = semnatarii poziției ∪ rolurile în plus (ex. isc la FD cu participare); cu p_tipareste = alocă și numărul.
CREATE FUNCTION public.fn_ctc_registru_emite(p_cheie uuid, p_carte bigint, p_pozitie_cod text, p_unitate bigint, p_proba bigint, p_roluri_extra text[], p_tipareste boolean)
RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_proiect bigint; v_cfg public.ctc_carte_configuratii%ROWTYPE; v_poz public.ctc_profil_pozitii%ROWTYPE; v_tip text;
        v_roluri text[]; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_tipareste IS NULL OR p_pozitie_cod IS NULL THEN
    RAISE EXCEPTION 'ctc: emiterea cere poziția din profil și alegerea tipăririi' USING ERRCODE = '22023';
  END IF;
  IF p_roluri_extra IS NOT NULL AND (array_position(p_roluri_extra, NULL) IS NOT NULL
     OR NOT (p_roluri_extra <@ ARRAY(SELECT jsonb_array_elements_text(public.fn_ctc_registru_optiuni() -> 'roluri')))) THEN
    RAISE EXCEPTION 'ctc: rolurile în plus nu sunt din lista rolurilor de semnătură' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'emite', md5(jsonb_build_array(p_carte, p_pozitie_cod, p_unitate, p_proba,
             (SELECT coalesce(jsonb_agg(DISTINCT r ORDER BY r), '[]'::jsonb) FROM unnest(coalesce(p_roluri_extra, '{}')) r), p_tipareste)::text));
  IF v_rez IS NOT NULL THEN
    SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_rez;
    RETURN v_d;
  END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte FOR KEY SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501'; END IF;
  SELECT k.* INTO v_cfg FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ctc: cartea nu are configurație activă; configurația se fixează înaintea registrului' USING ERRCODE = '23514';
  END IF;
  v_tip := public.fn_ctc_registru_optiuni() -> 'pozitii_tip' ->> p_pozitie_cod;
  SELECT z.* INTO v_poz FROM public.ctc_profil_pozitii z WHERE z.profil_versiune_id = v_cfg.profil_versiune_id AND z.cod = p_pozitie_cod AND z.tip = 'generat';
  IF v_tip IS NULL OR v_poz.id IS NULL THEN
    RAISE EXCEPTION 'ctc: poziția % nu e o piesă generată a profilului configurației, emisă din registru', p_pozitie_cod USING ERRCODE = '22023';
  END IF;
  IF public.fn_ctc_registru_optiuni() -> 'tipuri_dezactivate' ? v_tip THEN
    RAISE EXCEPTION 'ctc: tipul % nu intră în registru până la decizia owner-ului (S0 §4, întrebarea 1)', v_tip USING ERRCODE = '23514';
  END IF;
  IF NOT (v_poz.volum = ANY (v_cfg.volume)) THEN
    RAISE EXCEPTION 'ctc: volumul poziției (%) nu e în configurația activă a cărții', v_poz.volum USING ERRCODE = '23514';
  END IF;
  IF p_unitate IS NOT NULL THEN
    PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.id = p_unitate AND u.carte_id = p_carte AND u.stare = 'activa' AND u.volum = v_poz.volum FOR KEY SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'ctc: unitatea nu e o unitate activă a cărții, în volumul poziției' USING ERRCODE = '23514'; END IF;
  END IF;
  -- proba: ÎNTÂI accesul la proiectul cărții în Execuție (refuz generic, independent de id: fără oracol pe existența probelor unui proiect nepermis;
  -- Jakarinos r1 P1 / r2 P1), APOI apartenența probei la proiect (contul vede deja proiectul, deci 23514 nu dezvăluie nimic)
  IF p_proba IS NOT NULL AND NOT public.fn_executie_proiect_permis(v_proiect, false) THEN
    RAISE EXCEPTION 'ctc: legarea unei probe cere accesul la proiectul cărții în Execuție' USING ERRCODE = '42501';
  END IF;
  IF p_proba IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.executie_probe_tronsoane t WHERE t.id = p_proba AND t.proiect_id = v_proiect) THEN
    RAISE EXCEPTION 'ctc: proba nu există sau nu e a proiectului cărții' USING ERRCODE = '23514';
  END IF;
  v_roluri := ARRAY(SELECT DISTINCT r FROM unnest(v_poz.roluri_semnatari || coalesce(p_roluri_extra, '{}')) r ORDER BY r);
  INSERT INTO public.ctc_registru_documente (document_uid, carte_id, volum, tip_document, pozitie_id, unitate_id, proba_id, origine, versiune, stare,
                                             roluri_cerute, creat_de, actualizat_de)
  VALUES (gen_random_uuid(), p_carte, v_poz.volum, v_tip, v_poz.id, p_unitate, p_proba, 'emis', 1, 'ciorna', v_roluri, auth.uid(), auth.uid())
  RETURNING * INTO v_d;
  IF p_tipareste THEN v_d := public.fn_ctc_registru_aloca(v_d.id, v_cfg.id); END IF;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  RETURN v_d;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_emite(uuid, bigint, text, bigint, bigint, text[], boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_emite(uuid, bigint, text, bigint, bigint, text[], boolean) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_registru_emite(uuid, bigint, text, bigint, bigint, text[], boolean) IS 'CTC (registrul S0b): document nou (ciornă, opțional tipărit cu număr alocat) pe o poziție generată a profilului; cheia de intenție = același rezultat la reîncercare. Fără drept = 42501. 20270123a.';

-- tipărirea unei ciorne: alocă numărul după politica configurației ACTIVE de acum
CREATE FUNCTION public.fn_ctc_registru_tipareste(p_cheie uuid, p_document bigint) RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_cfg public.ctc_carte_configuratii%ROWTYPE; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'tipareste', md5(jsonb_build_array(p_document)::text));
  IF v_rez IS NOT NULL THEN SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_rez; RETURN v_d; END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
  SELECT k.* INTO v_cfg FROM public.ctc_carte_configuratii k WHERE k.carte_id = v_carte AND k.stare = 'activa' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: cartea nu are configurație activă' USING ERRCODE = '23514'; END IF;
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = p_document FOR UPDATE;
  IF v_d.stare <> 'ciorna' THEN RAISE EXCEPTION 'ctc: doar o ciornă se tipărește (documentul e %)', v_d.stare USING ERRCODE = '23514'; END IF;
  v_d := public.fn_ctc_registru_aloca(v_d.id, v_cfg.id);
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  RETURN v_d;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_tipareste(uuid, bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_tipareste(uuid, bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_registru_tipareste(uuid, bigint) IS 'CTC (registrul S0b): tipărirea unei ciorne = alocarea numărului după politica configurației active. Fără drept = 42501. 20270123a.';

-- versiune nouă (D13): documentul tipărit / semnat / în carte primește o versiune nouă cu motiv, cu ACELAȘI număr; versiunea veche devine anulată
-- (motivul ei trimite la versiunea nouă). Versiunea nouă pornește tipărită (se semnează din nou).
CREATE FUNCTION public.fn_ctc_registru_versiune_noua(p_cheie uuid, p_document bigint, p_motiv text) RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_v public.ctc_registru_documente%ROWTYPE; v_n public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 450 THEN
    RAISE EXCEPTION 'ctc: motivul versiunii noi lipsește sau e prea lung (max. 450)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'versiune_noua', md5(jsonb_build_array(p_document, btrim(p_motiv))::text));
  IF v_rez IS NOT NULL THEN SELECT d.* INTO v_n FROM public.ctc_registru_documente d WHERE d.id = v_rez; RETURN v_n; END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
  SELECT d.* INTO v_v FROM public.ctc_registru_documente d WHERE d.id = p_document FOR UPDATE;
  IF v_v.stare NOT IN ('tiparit', 'semnat', 'in_carte') THEN
    RAISE EXCEPTION 'ctc: versiune nouă doar pentru versiunea curentă a unui document tipărit (documentul e %)', v_v.stare USING ERRCODE = '23514';
  END IF;
  UPDATE public.ctc_registru_documente d SET stare = 'anulat', motiv_anulare = 'Înlocuit de versiunea ' || (v_v.versiune + 1) || ': ' || btrim(p_motiv)
   WHERE d.id = v_v.id;
  INSERT INTO public.ctc_registru_documente (document_uid, carte_id, volum, tip_document, pozitie_id, unitate_id, proba_id, origine, politica, configuratie_id,
      serie_id, numar, numar_tiparit, numar_canonic, versiune, versiune_precedenta_id, motiv_versiune, stare, roluri_cerute, creat_de, actualizat_de)
  VALUES (v_v.document_uid, v_v.carte_id, v_v.volum, v_v.tip_document, v_v.pozitie_id, v_v.unitate_id, v_v.proba_id, v_v.origine, v_v.politica, v_v.configuratie_id,
      v_v.serie_id, v_v.numar, v_v.numar_tiparit, v_v.numar_canonic, v_v.versiune + 1, v_v.id, btrim(p_motiv), 'tiparit', v_v.roluri_cerute, auth.uid(), auth.uid())
  RETURNING * INTO v_n;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_n.id WHERE i.cheie = p_cheie;
  RETURN v_n;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_versiune_noua(uuid, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_versiune_noua(uuid, bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_registru_versiune_noua(uuid, bigint, text) IS 'CTC (registrul S0b): corectura unui document tipărit = versiune nouă cu motiv, același număr; versiunea veche rămâne anulată (D13). Fără drept = 42501. 20270123a.';

CREATE FUNCTION public.fn_ctc_registru_anuleaza(p_cheie uuid, p_document bigint, p_motiv text) RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul anulării lipsește sau e prea lung (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'anuleaza', md5(jsonb_build_array(p_document, btrim(p_motiv))::text));
  IF v_rez IS NOT NULL THEN SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_rez; RETURN v_d; END IF;
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = p_document FOR UPDATE;
  IF v_d.stare = 'anulat' THEN RAISE EXCEPTION 'ctc: documentul e deja anulat' USING ERRCODE = '23514'; END IF;
  UPDATE public.ctc_registru_documente d SET stare = 'anulat', motiv_anulare = btrim(p_motiv) WHERE d.id = p_document RETURNING * INTO v_d;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  RETURN v_d;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_anuleaza(uuid, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_anuleaza(uuid, bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_registru_anuleaza(uuid, bigint, text) IS 'CTC (registrul S0b): anularea cu motiv a versiunii curente; numărul NU se eliberează. Fără drept = 42501. 20270123a.';

-- scanul semnat al unui document tipărit: fișierul există deja în ctc-documente, sub registru/<carte>/<document>/ (calea e a documentului, L09)
CREATE FUNCTION public.fn_ctc_registru_scan(p_cheie uuid, p_document bigint, p_cale text) RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_cale IS NULL OR left(p_cale, length('registru/' || v_carte || '/' || p_document || '/')) <> 'registru/' || v_carte || '/' || p_document || '/' THEN
    RAISE EXCEPTION 'ctc: scanul stă sub registru/<carte>/<document>/' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'scan', md5(jsonb_build_array(p_document, p_cale)::text));
  IF v_rez IS NOT NULL THEN SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_rez; RETURN v_d; END IF;
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = p_document FOR UPDATE;
  IF v_d.stare <> 'tiparit' THEN RAISE EXCEPTION 'ctc: scanul se încarcă pe un document tipărit, înainte de semnare (documentul e %)', v_d.stare USING ERRCODE = '23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'ctc-documente' AND o.name = p_cale) THEN
    RAISE EXCEPTION 'ctc: fișierul scanului nu există în arhiva CTC' USING ERRCODE = '23514';
  END IF;
  UPDATE public.ctc_registru_documente d SET sursa_fisier = p_cale WHERE d.id = p_document RETURNING * INTO v_d;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  RETURN v_d;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_scan(uuid, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_scan(uuid, bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_registru_scan(uuid, bigint, text) IS 'CTC (registrul S0b): scanul unui document tipărit (fișier existent în ctc-documente, sub registru/<carte>/<document>/). Scanul singur nu înseamnă semnat (D14). Fără drept = 42501. 20270123a.';

-- avansarea: tiparit → semnat DOAR cu scanul și cu bifa activă pe FIECARE rol cerut (D14, §5.11); semnat → in_carte
CREATE FUNCTION public.fn_ctc_registru_avanseaza(p_cheie uuid, p_document bigint, p_stare text) RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE; v_lipsa text;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_stare IS NULL OR p_stare NOT IN ('semnat', 'in_carte') THEN
    RAISE EXCEPTION 'ctc: avansarea duce doar în semnat sau în carte (tipărirea și anularea au RPC-urile lor)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'avanseaza', md5(jsonb_build_array(p_document, p_stare)::text));
  IF v_rez IS NOT NULL THEN SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_rez; RETURN v_d; END IF;
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = p_document FOR UPDATE;
  IF NOT public.fn_ctc_registru_tranzitie_permisa(v_d.stare, p_stare) THEN
    RAISE EXCEPTION 'ctc: tranziția % → % nu e permisă în registru', v_d.stare, p_stare USING ERRCODE = '23514';
  END IF;
  IF p_stare = 'semnat' THEN
    IF v_d.sursa_fisier IS NULL THEN RAISE EXCEPTION 'ctc: „semnat” cere scanul documentului' USING ERRCODE = '23514'; END IF;
    SELECT string_agg(r, ', ' ORDER BY r) INTO v_lipsa FROM unnest(v_d.roluri_cerute) r
     WHERE NOT EXISTS (SELECT 1 FROM public.ctc_registru_semnaturi z WHERE z.document_id = v_d.id AND z.rol = r AND z.stare = 'activa');
    IF v_lipsa IS NOT NULL THEN RAISE EXCEPTION 'ctc: „semnat” cere bifa pe fiecare rol (lipsă: %)', v_lipsa USING ERRCODE = '23514'; END IF;
  END IF;
  UPDATE public.ctc_registru_documente d SET stare = p_stare WHERE d.id = p_document RETURNING * INTO v_d;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  RETURN v_d;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_avanseaza(uuid, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_avanseaza(uuid, bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_registru_avanseaza(uuid, bigint, text) IS 'CTC (registrul S0b): tiparit → semnat (scan + bifă activă pe fiecare rol cerut, D14) și semnat → in_carte. Fără drept = 42501. 20270123a.';

-- bifa pe un rol cerut al unui document tipărit: angajat existent SAU semnatar extern (nume), data semnării nu e în viitor (Europe/Bucharest)
CREATE FUNCTION public.fn_ctc_registru_bifa(p_cheie uuid, p_document bigint, p_rol text, p_employee integer, p_extern text, p_data date)
RETURNS public.ctc_registru_semnaturi
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE; v_z public.ctc_registru_semnaturi%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_rol IS NULL OR p_data IS NULL OR (p_employee IS NULL) = (nullif(btrim(coalesce(p_extern, '')), '') IS NULL) THEN
    RAISE EXCEPTION 'ctc: bifa cere rolul, data și exact un semnatar (angajat sau extern)' USING ERRCODE = '22023';
  END IF;
  IF p_data > (now() AT TIME ZONE 'Europe/Bucharest')::date THEN
    RAISE EXCEPTION 'ctc: data semnării nu poate fi în viitor' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'bifa', md5(jsonb_build_array(p_document, p_rol, p_employee, nullif(btrim(coalesce(p_extern, '')), ''), p_data)::text));
  IF v_rez IS NOT NULL THEN SELECT z.* INTO v_z FROM public.ctc_registru_semnaturi z WHERE z.id = v_rez; RETURN v_z; END IF;
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = p_document FOR UPDATE;
  IF v_d.stare <> 'tiparit' THEN RAISE EXCEPTION 'ctc: bifele se pun pe un document tipărit (documentul e %)', v_d.stare USING ERRCODE = '23514'; END IF;
  IF NOT (p_rol = ANY (v_d.roluri_cerute)) THEN RAISE EXCEPTION 'ctc: rolul % nu e cerut pe acest document', p_rol USING ERRCODE = '23514'; END IF;
  IF p_employee IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_employee) THEN
    RAISE EXCEPTION 'ctc: angajatul nu există' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.ctc_registru_semnaturi (document_id, carte_id, rol, employee_id, extern_nume, data_semnare, creat_de)
  VALUES (v_d.id, v_d.carte_id, p_rol, p_employee, nullif(btrim(coalesce(p_extern, '')), ''), p_data, auth.uid())
  RETURNING * INTO v_z;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_z.id WHERE i.cheie = p_cheie;
  RETURN v_z;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_bifa(uuid, bigint, text, integer, text, date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_bifa(uuid, bigint, text, integer, text, date) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_registru_bifa(uuid, bigint, text, integer, text, date) IS 'CTC (registrul S0b): bifa de semnătură pe un rol cerut al unui document tipărit (angajat sau extern, data). Rol dublu activ = 23505; fără drept = 42501. 20270123a.';

CREATE FUNCTION public.fn_ctc_registru_bifa_retrage(p_cheie uuid, p_semnatura bigint, p_motiv text) RETURNS public.ctc_registru_semnaturi
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_doc bigint; v_d public.ctc_registru_documente%ROWTYPE; v_z public.ctc_registru_semnaturi%ROWTYPE;
BEGIN
  SELECT z.carte_id, z.document_id INTO v_carte, v_doc FROM public.ctc_registru_semnaturi z WHERE z.id = p_semnatura;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul retragerii lipsește sau e prea lung (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'bifa_retrage', md5(jsonb_build_array(p_semnatura, btrim(p_motiv))::text));
  IF v_rez IS NOT NULL THEN SELECT z.* INTO v_z FROM public.ctc_registru_semnaturi z WHERE z.id = v_rez; RETURN v_z; END IF;
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_doc FOR UPDATE;
  SELECT z.* INTO v_z FROM public.ctc_registru_semnaturi z WHERE z.id = p_semnatura FOR UPDATE;
  IF v_d.stare <> 'tiparit' THEN RAISE EXCEPTION 'ctc: bifele se retrag doar cât documentul e tipărit (după semnare = versiune nouă, D13)' USING ERRCODE = '23514'; END IF;
  IF v_z.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: bifa e deja retrasă' USING ERRCODE = '23514'; END IF;
  UPDATE public.ctc_registru_semnaturi z SET stare = 'retrasa', motiv_retragere = btrim(p_motiv) WHERE z.id = p_semnatura RETURNING * INTO v_z;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_z.id WHERE i.cheie = p_cheie;
  RETURN v_z;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_bifa_retrage(uuid, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_bifa_retrage(uuid, bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_registru_bifa_retrage(uuid, bigint, text) IS 'CTC (registrul S0b): retragerea cu motiv a unei bife, doar cât documentul e tipărit. Fără drept = 42501. 20270123a.';

-- seria istorică (§5.10): eticheta observată pe documentele vechi + semnificația ei (descrierea), confirmate de contul CTC care o creează
CREATE FUNCTION public.fn_ctc_registru_serie_istorica(p_cheie uuid, p_carte bigint, p_volum text, p_eticheta text, p_descriere text)
RETURNS public.ctc_registru_serii
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_cfg public.ctc_carte_configuratii%ROWTYPE; v_s public.ctc_registru_serii%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_volum IS NULL OR p_eticheta IS NULL OR btrim(p_eticheta) !~ '^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,29}$'
     OR p_descriere IS NULL OR btrim(p_descriere) = '' OR length(p_descriere) > 500 THEN
    RAISE EXCEPTION 'ctc: seria istorică cere volumul, eticheta (max. 30, litere / cifre) și semnificația ei (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'serie_istorica', md5(jsonb_build_array(p_carte, p_volum, btrim(p_eticheta), btrim(p_descriere))::text));
  IF v_rez IS NOT NULL THEN SELECT s.* INTO v_s FROM public.ctc_registru_serii s WHERE s.id = v_rez; RETURN v_s; END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = p_carte FOR KEY SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501'; END IF;
  SELECT k.* INTO v_cfg FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa' FOR SHARE;
  IF NOT FOUND OR NOT (p_volum = ANY (v_cfg.volume)) THEN
    RAISE EXCEPTION 'ctc: volumul seriei istorice nu e în configurația activă a cărții' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.ctc_registru_serii (carte_id, volum, cheie, istorica, eticheta, descriere, creat_de, confirmata_de, confirmata_la)
  VALUES (p_carte, p_volum, 'istorica:' || btrim(p_eticheta), true, btrim(p_eticheta), btrim(p_descriere), auth.uid(), auth.uid(), now())
  RETURNING * INTO v_s;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_s.id WHERE i.cheie = p_cheie;
  RETURN v_s;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_serie_istorica(uuid, bigint, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_serie_istorica(uuid, bigint, text, text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_registru_serie_istorica(uuid, bigint, text, text, text) IS 'CTC (registrul S0b): seria istorică observată (etichetă + semnificație), confirmată de contul CTC care o creează (§5.10). Etichetă dublă pe volum = 23505; fără drept = 42501. 20270123a.';

-- importul istoric (§5.10): numărul TIPĂRIT ca text (integral) + forma canonică confirmată, pe o serie istorică a aceluiași volum. Coliziunile NU se
-- refuză (se judecă pe seria istorică, v_ctc_registru.coliziune_istorica); documentul intră tipărit (semnăturile și scanul urmează fluxul obișnuit).
CREATE FUNCTION public.fn_ctc_registru_import_istoric(p_cheie uuid, p_serie bigint, p_pozitie_cod text, p_unitate bigint, p_proba bigint,
                                                     p_numar_tiparit text, p_numar_canonic text)
RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_proiect bigint; v_s public.ctc_registru_serii%ROWTYPE; v_cfg public.ctc_carte_configuratii%ROWTYPE;
        v_poz public.ctc_profil_pozitii%ROWTYPE; v_tip text; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT s.carte_id INTO v_carte FROM public.ctc_registru_serii s WHERE s.id = p_serie;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_pozitie_cod IS NULL OR p_numar_tiparit IS NULL OR btrim(p_numar_tiparit) = '' OR length(p_numar_tiparit) > 60
     OR p_numar_canonic IS NULL OR btrim(p_numar_canonic) = '' OR length(btrim(p_numar_canonic)) > 60 THEN
    RAISE EXCEPTION 'ctc: importul istoric cere poziția, numărul tipărit (integral, max. 60) și forma lui canonică confirmată' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'import_istoric', md5(jsonb_build_array(p_serie, p_pozitie_cod, p_unitate, p_proba, p_numar_tiparit, btrim(p_numar_canonic))::text));
  IF v_rez IS NOT NULL THEN SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_rez; RETURN v_d; END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
  SELECT k.* INTO v_cfg FROM public.ctc_carte_configuratii k WHERE k.carte_id = v_carte AND k.stare = 'activa' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: cartea nu are configurație activă' USING ERRCODE = '23514'; END IF;
  SELECT s.* INTO v_s FROM public.ctc_registru_serii s WHERE s.id = p_serie FOR SHARE;
  IF NOT v_s.istorica THEN RAISE EXCEPTION 'ctc: importul istoric cere o serie istorică confirmată (nu o serie a emiterilor noi)' USING ERRCODE = '23514'; END IF;
  v_tip := public.fn_ctc_registru_optiuni() -> 'pozitii_tip' ->> p_pozitie_cod;
  SELECT z.* INTO v_poz FROM public.ctc_profil_pozitii z WHERE z.profil_versiune_id = v_cfg.profil_versiune_id AND z.cod = p_pozitie_cod AND z.tip = 'generat';
  IF v_tip IS NULL OR v_poz.id IS NULL OR v_poz.volum <> v_s.volum THEN
    RAISE EXCEPTION 'ctc: poziția % nu e o piesă generată a profilului configurației, în volumul seriei istorice', p_pozitie_cod USING ERRCODE = '22023';
  END IF;
  IF p_unitate IS NOT NULL THEN
    PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.id = p_unitate AND u.carte_id = v_carte AND u.stare = 'activa' AND u.volum = v_s.volum FOR KEY SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'ctc: unitatea nu e o unitate activă a cărții, în volumul seriei' USING ERRCODE = '23514'; END IF;
  END IF;
  IF p_proba IS NOT NULL AND NOT public.fn_executie_proiect_permis(v_proiect, false) THEN
    RAISE EXCEPTION 'ctc: legarea unei probe cere accesul la proiectul cărții în Execuție' USING ERRCODE = '42501';
  END IF;
  IF p_proba IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.executie_probe_tronsoane t WHERE t.id = p_proba AND t.proiect_id = v_proiect) THEN
    RAISE EXCEPTION 'ctc: proba nu există sau nu e a proiectului cărții' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.ctc_registru_documente (document_uid, carte_id, volum, tip_document, pozitie_id, unitate_id, proba_id, origine, serie_id,
                                             numar_tiparit, numar_canonic, versiune, stare, roluri_cerute, creat_de, actualizat_de)
  VALUES (gen_random_uuid(), v_carte, v_s.volum, v_tip, v_poz.id, p_unitate, p_proba, 'import_istoric', v_s.id,
          p_numar_tiparit, btrim(p_numar_canonic), 1, 'tiparit', v_poz.roluri_semnatari, auth.uid(), auth.uid())
  RETURNING * INTO v_d;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  RETURN v_d;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_import_istoric(uuid, bigint, text, bigint, bigint, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_import_istoric(uuid, bigint, text, bigint, bigint, text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_registru_import_istoric(uuid, bigint, text, bigint, bigint, text, text) IS 'CTC (registrul S0b): numărul tipărit al unui document vechi, ca text, pe o serie istorică confirmată; coliziunile se judecă pe seria istorică, nu se refuză (§5.10). Fără drept = 42501. 20270123a.';

-- ─── 8. Starea registrului (security_invoker: rândurile sub RLS-ul tabelelor registrului) ────────────────────────────────────────────────────
CREATE VIEW public.v_ctc_registru WITH (security_invoker = on) AS
SELECT d.id, d.document_uid, d.carte_id, d.volum, d.tip_document, d.pozitie_id, z.cod AS pozitie_cod, z.denumire AS pozitie_denumire,
       d.unitate_id, d.proba_id, d.origine, d.politica, d.configuratie_id, d.serie_id, s.cheie AS serie_cheie, s.istorica AS serie_istorica,
       s.eticheta AS serie_eticheta, d.numar, d.numar_tiparit, d.numar_canonic, d.versiune, d.versiune_precedenta_id, d.motiv_versiune, d.stare,
       (d.stare <> 'anulat') AS curent, d.roluri_cerute, d.sursa_fisier, d.motiv_anulare, d.anulat_la, d.creat_la, d.actualizat_la,
       ARRAY(SELECT r FROM unnest(d.roluri_cerute) r
              WHERE NOT EXISTS (SELECT 1 FROM public.ctc_registru_semnaturi g WHERE g.document_id = d.id AND g.rol = r AND g.stare = 'activa') ORDER BY r) AS roluri_lipsa,
       (SELECT count(*)::integer FROM public.ctc_registru_semnaturi g WHERE g.document_id = d.id AND g.stare = 'activa') AS bife_active,
       -- §5.10: aceeași serie istorică + același număr canonic pe documente DISTINCTE (nu versiuni ale aceluiași), cele anulate nu se numără
       (d.origine = 'import_istoric' AND d.stare <> 'anulat'
        AND EXISTS (SELECT 1 FROM public.ctc_registru_documente o WHERE o.serie_id = d.serie_id AND o.numar_canonic = d.numar_canonic
                       AND o.document_uid <> d.document_uid AND o.stare <> 'anulat')) AS coliziune_istorica
  FROM public.ctc_registru_documente d
  JOIN public.ctc_profil_pozitii z ON z.id = d.pozitie_id
  LEFT JOIN public.ctc_registru_serii s ON s.id = d.serie_id;
REVOKE ALL ON public.v_ctc_registru FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.v_ctc_registru TO authenticated;
COMMENT ON VIEW public.v_ctc_registru IS '[CTC S0b] Documentele registrului cu seria, poziția din profil, rolurile lipsă la semnare, bifele active și coliziunea istorică (§5.10). security_invoker. 20270123a.';

-- ─── 9. Sursele din ctc_documente_carte (tabel existent, 20260930h): coloana referinta_id, CHECK-urile extinse (aceleași nume), garda surselor noi ──
ALTER TABLE public.ctc_documente_carte ADD COLUMN referinta_id bigint;
COMMENT ON COLUMN public.ctc_documente_carte.referinta_id IS '[CTC S0b] Pe sursele buletin_ndt / probe / registru: id-ul entității referite (sud_buletine / executie_probe_presiune / ctc_registru_documente); NULL pe upload / arhiva_comenzi. Calea și bucket-ul le scrie garda din sursă. 20270123a.';
ALTER TABLE public.ctc_documente_carte DROP CONSTRAINT ctc_doc_sursa_coerenta;
ALTER TABLE public.ctc_documente_carte DROP CONSTRAINT ctc_documente_carte_sursa_check;
ALTER TABLE public.ctc_documente_carte DROP CONSTRAINT ctc_documente_carte_fisier_bucket_check;
ALTER TABLE public.ctc_documente_carte ADD CONSTRAINT ctc_documente_carte_sursa_check
  CHECK (sursa IN ('upload', 'arhiva_comenzi', 'buletin_ndt', 'probe', 'registru'));
ALTER TABLE public.ctc_documente_carte ADD CONSTRAINT ctc_documente_carte_fisier_bucket_check
  CHECK (fisier_bucket IN ('ctc-documente', 'comenzi-furnizor', 'izo-ndt', 'executie-contracte'));
ALTER TABLE public.ctc_documente_carte ADD CONSTRAINT ctc_doc_sursa_coerenta CHECK (
  (sursa = 'upload' AND fisier_bucket = 'ctc-documente' AND referinta_id IS NULL)
  OR (sursa = 'arhiva_comenzi' AND fisier_bucket = 'comenzi-furnizor' AND referinta_id IS NULL)
  OR (sursa = 'buletin_ndt' AND fisier_bucket = 'izo-ndt' AND referinta_id IS NOT NULL AND cfd_id IS NULL)
  OR (sursa = 'probe' AND fisier_bucket = 'executie-contracte' AND referinta_id IS NOT NULL AND cfd_id IS NULL)
  OR (sursa = 'registru' AND fisier_bucket = 'ctc-documente' AND referinta_id IS NOT NULL AND cfd_id IS NULL));
CREATE INDEX ctc_documente_carte_referinta_idx ON public.ctc_documente_carte (sursa, referinta_id) WHERE referinta_id IS NOT NULL;

-- garda surselor noi (L07 / L08 / L09; Jakarinos r1 P1 / P2): DEFINER — citește entitatea referită ca proprietar și verifică EXPLICIT dreptul apelantului
-- pe ea (un cont fără drept pe sursă și o sursă inexistentă dau același refuz generic, 42501). Rândurile EXCLUSIV pe sursele vechi (upload /
-- arhiva_comenzi, înainte și după) trec neatinse (politicile 20260930h). ORICE scriere care atinge un rând pe o sursă nouă — inserarea, modificarea
-- oricărei coloane, întoarcerea pe o sursă veche, ștergerea — cere contul logat și scrierea CTC pe carte (modulul, nu doar steagul vechi):
--   * întoarcerea pe o sursă veche (acțiunile vechi ale ecranului: încarcă / atașează din arhivă / scoate fișierul) golește referinta_id (serverul);
--   * pe o sursă nouă: cartea are configurație (S0a îi îngheață atunci proiectul: o legătură nu rămâne pe proiectul altei cărți la o mutare);
--     sursa se revalidează și calea / bucket-ul se rescriu din ea la orice schimbare a coloanelor de sursă; o schimbare doar de metadate (status,
--     observații, pagini) nu le atinge.
CREATE FUNCTION public.fn_ctc_doc_sursa_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint; v_b record; v_p record; v_r record; v_vechi_nou boolean; v_nou boolean;
BEGIN
  v_vechi_nou := TG_OP IN ('UPDATE', 'DELETE') AND OLD.sursa NOT IN ('upload', 'arhiva_comenzi');
  v_nou := TG_OP IN ('INSERT', 'UPDATE') AND NEW.sursa NOT IN ('upload', 'arhiva_comenzi');
  IF NOT v_vechi_nou AND NOT v_nou THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF auth.uid() IS NULL OR (v_vechi_nou AND NOT public.fn_ctc_carte_drept(OLD.carte_id, true))
     OR (TG_OP <> 'DELETE' AND NOT public.fn_ctc_carte_drept(NEW.carte_id, true)) THEN
    RAISE EXCEPTION 'ctc: legarea unei surse din arhive cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF NOT v_nou THEN
    NEW.referinta_id := NULL;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND v_vechi_nou AND NEW.sursa = OLD.sursa AND NEW.carte_id = OLD.carte_id AND NEW.referinta_id IS NOT DISTINCT FROM OLD.referinta_id
     AND NEW.fisier_bucket = OLD.fisier_bucket AND NEW.fisier_path IS NOT DISTINCT FROM OLD.fisier_path AND NEW.fisier_nume IS NOT DISTINCT FROM OLD.fisier_nume
     AND NEW.fisier_size_bytes IS NOT DISTINCT FROM OLD.fisier_size_bytes AND NEW.cfd_id IS NOT DISTINCT FROM OLD.cfd_id THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = NEW.carte_id) THEN
    RAISE EXCEPTION 'ctc: legarea unei surse din arhive cere configurația cărții (proiectul cărții se îngheață odată cu ea)' USING ERRCODE = '23514';
  END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = NEW.carte_id;
  IF NEW.sursa = 'buletin_ndt' THEN
    SELECT b.proiect_id, b.fisier_path, b.fisier_nume, b.stare INTO v_b FROM public.sud_buletine b WHERE b.id = NEW.referinta_id FOR SHARE;
    -- dreptul pe buletine (S2b) ȘI citirea fișierului: politicile izo-ndt cer fn_sud_drept(proiect, 'citire'), pe care scrierea nu o implică
    IF v_b.proiect_id IS NULL OR v_proiect IS NULL OR v_b.proiect_id <> v_proiect OR NOT public.fn_sud_drept_buletine(v_b.proiect_id)
       OR NOT public.fn_sud_drept(v_b.proiect_id, 'citire') THEN
      RAISE EXCEPTION 'ctc: buletinul NDT nu există, nu e al proiectului cărții sau nu ai dreptul pe el' USING ERRCODE = '42501';
    END IF;
    IF v_b.stare <> 'confirmat' THEN RAISE EXCEPTION 'ctc: doar un buletin NDT confirmat intră în carte (acesta e %)', v_b.stare USING ERRCODE = '23514'; END IF;
    NEW.fisier_bucket := 'izo-ndt'; NEW.fisier_path := v_b.fisier_path; NEW.fisier_nume := v_b.fisier_nume;
  ELSIF NEW.sursa = 'probe' THEN
    SELECT p.proiect_id, p.fisier_path, p.fisier_nume INTO v_p FROM public.executie_probe_presiune p WHERE p.id = NEW.referinta_id FOR SHARE;
    IF v_p.proiect_id IS NULL OR v_proiect IS NULL OR v_p.proiect_id <> v_proiect OR NOT public.fn_executie_proiect_permis(v_p.proiect_id, false) THEN
      RAISE EXCEPTION 'ctc: proba de presiune nu există, nu e a proiectului cărții sau nu ai dreptul pe ea' USING ERRCODE = '42501';
    END IF;
    IF v_p.fisier_path IS NULL THEN RAISE EXCEPTION 'ctc: proba de presiune nu are fișier' USING ERRCODE = '23514'; END IF;
    NEW.fisier_bucket := 'executie-contracte'; NEW.fisier_path := v_p.fisier_path; NEW.fisier_nume := v_p.fisier_nume;
  ELSIF NEW.sursa = 'registru' THEN
    SELECT d.carte_id, d.stare, d.sursa_fisier, d.tip_document, d.numar, d.numar_tiparit, d.versiune INTO v_r
      FROM public.ctc_registru_documente d WHERE d.id = NEW.referinta_id FOR SHARE;
    IF v_r.carte_id IS NULL OR v_r.carte_id <> NEW.carte_id THEN
      RAISE EXCEPTION 'ctc: documentul din registru nu există sau nu e al cărții' USING ERRCODE = '42501';
    END IF;
    IF v_r.stare NOT IN ('semnat', 'in_carte') OR v_r.sursa_fisier IS NULL THEN
      RAISE EXCEPTION 'ctc: doar un document semnat (cu scan) din registru intră în carte (acesta e %)', v_r.stare USING ERRCODE = '23514';
    END IF;
    NEW.fisier_bucket := 'ctc-documente'; NEW.fisier_path := v_r.sursa_fisier;
    NEW.fisier_nume := v_r.tip_document || ' nr. ' || coalesce(v_r.numar::text, v_r.numar_tiparit, 'fără număr') || ' v' || v_r.versiune || '.pdf';
  ELSE
    RAISE EXCEPTION 'ctc: sursă necunoscută' USING ERRCODE = '22023';
  END IF;
  NEW.fisier_size_bytes := NULL; NEW.cfd_id := NULL;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_doc_sursa_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_doc_sursa_garda() IS 'CTC (trigger pe ctc_documente_carte): orice scriere / ștergere a unui rând pe sursele buletin_ndt / probe / registru — contul logat cu scrierea CTC (modulul) + configurația cărții + dreptul pe entitatea referită, pe proiectul cărții; calea și bucket-ul scrise de server; întoarcerea pe o sursă veche golește referința. Rândurile exclusiv pe sursele vechi neatinse. 20270123a.';
CREATE TRIGGER trg_ctc_doc_sursa_garda BEFORE INSERT OR UPDATE OR DELETE
  ON public.ctc_documente_carte FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_doc_sursa_garda();
-- citirea rândurilor pe sursele noi: DOAR cu dreptul CTC de modul (RESTRICTIVE, se adaugă la politicile 20260930h pe steagul vechi; rândurile pe
-- sursele vechi rămân exact ca azi). SCHIMBARE DE POLITICĂ pe un tabel existent: cere „da”-ul owner-ului la aplicare (Jakarinos r1 P1).
CREATE POLICY ctc_documente_carte_surse_noi_r ON public.ctc_documente_carte AS RESTRICTIVE FOR SELECT TO authenticated
  USING (sursa IN ('upload', 'arhiva_comenzi') OR public.fn_ctc_carte_drept(carte_id, false));

-- ─── 10. Postcondiții ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_rau text; v_alt text; v_n integer;
  v_straine constant text[] := ARRAY['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
                                     'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage',
                                     'fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_ctc_config_valori', 'fn_ctc_pccvi_tipuri',
                                     'fn_ctc_numerotare_valida', 'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_config_setari_valide',
                                     'fn_ctc_unitate_garda', 'fn_ctc_pccvi_garda', 'fn_ctc_config_garda', 'fn_ctc_confirmare_garda', 'fn_ctc_carti_proiect_inghetat',
                                     'fn_ctc_refuz_stergere', 'fn_ctc_config_noua', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza',
                                     'fn_ctc_pccvi_amprenta', 'fn_ctc_pccvi_confirma'];
  -- funcțiile străine pe care cele noi AU VOIE să le cheme (EXACT după nume): dreptul / listele S0a, dreptul buletinelor (S2b), accesul pe proiect
  v_permise constant text[] := ARRAY['fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_sud_drept_buletine', 'fn_sud_drept', 'fn_executie_proiect_permis'];
BEGIN
  -- tabelele noi: RLS activ, fără FORCE, proprietar postgres, drepturile EXACTE (authenticated doar SELECT; anon / service_role nimic), o politică
  FOR r IN SELECT * FROM (VALUES
      ('ctc_registru_serii', 'fn_ctc_carte_drept(carte_id, false)'), ('ctc_registru_documente', 'fn_ctc_carte_drept(carte_id, false)'),
      ('ctc_registru_semnaturi', 'fn_ctc_carte_drept(carte_id, false)'), ('ctc_registru_intentii', '((creat_de = auth.uid()) AND fn_ctc_drept(false))')) v(t, pol) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || r.t) AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity
                     AND pg_get_userbyid(c.relowner) = 'postgres'
                     AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                   || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                              FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                         = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE')
       OR EXISTS (SELECT 1 FROM pg_attribute att WHERE att.attrelid = to_regclass('public.' || r.t) AND att.attnum > 0 AND NOT att.attisdropped AND att.attacl IS NOT NULL) THEN
      RAISE EXCEPTION '20270123a: postconditie: tabelul % (RLS / proprietar / drepturi exacte)', r.t;
    END IF;
    IF (SELECT count(*) FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t)) <> 1
       OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) AND p.polname = r.t || '_select' AND p.polcmd = 'r' AND p.polpermissive
                        AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL AND pg_get_expr(p.polqual, p.polrelid) = r.pol) THEN
      RAISE EXCEPTION '20270123a: postconditie: politica de citire a tabelului %', r.t;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_class s WHERE s.relnamespace = 'public'::regnamespace AND s.relkind = 'S'
               AND s.relname IN ('ctc_registru_serii_id_seq', 'ctc_registru_documente_id_seq', 'ctc_registru_semnaturi_id_seq')
               AND (has_sequence_privilege('anon', s.oid, 'USAGE') OR has_sequence_privilege('authenticated', s.oid, 'USAGE') OR has_sequence_privilege('service_role', s.oid, 'USAGE')
                    OR has_sequence_privilege('anon', s.oid, 'SELECT') OR has_sequence_privilege('authenticated', s.oid, 'SELECT') OR has_sequence_privilege('service_role', s.oid, 'SELECT')
                    OR has_sequence_privilege('anon', s.oid, 'UPDATE') OR has_sequence_privilege('authenticated', s.oid, 'UPDATE') OR has_sequence_privilege('service_role', s.oid, 'UPDATE')))
     OR (SELECT count(*) FROM pg_class s WHERE s.relnamespace = 'public'::regnamespace AND s.relkind = 'S' AND s.relname LIKE 'ctc\_registru%') <> 3 THEN
    RAISE EXCEPTION '20270123a: postconditie: secventele tabelelor noi (lipsa sau cu drepturi pentru rolurile API)';
  END IF;
  -- funcțiile noi: limbaj / definer / volatil / strict / leakproof / search_path / proprietar / drepturi EXACTE
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_ctc_registru_optiuni()', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_tranzitie_permisa(text, text)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_cheie_serie(text, text, text)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_serie_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_registru_doc_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_registru_semn_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_registru_intentie_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_registru_refuz_stergere()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_registru_intentie(uuid, text, text)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_registru_aloca(bigint, bigint)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_registru_emite(uuid, bigint, text, bigint, bigint, text[], boolean)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_tipareste(uuid, bigint)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_versiune_noua(uuid, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_anuleaza(uuid, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_scan(uuid, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_avanseaza(uuid, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_bifa(uuid, bigint, text, integer, text, date)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_bifa_retrage(uuid, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_serie_istorica(uuid, bigint, text, text, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_import_istoric(uuid, bigint, text, bigint, bigint, text, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_doc_sursa_garda()', 'plpgsql', true, 'v', 'postgres:EXECUTE')
    ) v(fn, limbaj, definer, volatil, acl) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                    WHERE p.oid = to_regprocedure(r.fn) AND l.lanname = r.limbaj AND p.prosecdef = r.definer AND p.provolatile = r.volatil
                      AND p.prokind = 'f' AND NOT p.proisstrict AND NOT p.proleakproof
                      AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                      AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                             SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                    || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) = r.acl) THEN
      RAISE EXCEPTION '20270123a: postconditie: functia % (limbaj / definer / volatil / strict / leakproof / search_path / owner / drepturi exacte)', r.fn;
    END IF;
  END LOOP;
  -- în afara celor 28 străine (după nume), fn_ctc_% = EXACT cele 21 de aici
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_n <> 21 THEN RAISE EXCEPTION '20270123a: postconditie: % functii fn_ctc_ noi (asteptat 21)', v_n; END IF;
  -- funcțiile noi cheamă (în afara pg_catalog) DOAR auth.uid(), funcțiile lor și cele 5 permise (v_permise, după nume); nimic dinamic
  -- potrivirea ține cont de schemă: un apel CALIFICAT (s.f / "s"."f") se caută DOAR în schema s; unul NECALIFICAT se poate rezolva doar în
  -- pg_catalog (căutat implicit primul) sau în public (search_path = public, pg_temp; pg_temp nu se caută pentru funcții), deci se caută DOAR în
  -- public — orice suprasarcină din public cu numele lui e prinsă. Copia extensions.gen_random_uuid() (pgcrypto, Supabase) nu mai e legată de
  -- apelul necalificat gen_random_uuid(), iar extensions.x() / auth.x() calificate rămân prinse (Jakarinos r5, P1).
  SELECT string_agg(DISTINCT p2.oid::regprocedure::text, ', ') INTO v_alt
    FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc,
           '(?:([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[.][[:space:]]*"?)?([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[(]', 'g') w
    JOIN pg_proc p2 ON lower(p2.proname) = lower(w[2]) AND p2.oid <> p.oid
                   AND p2.pronamespace = CASE WHEN w[1] IS NULL THEN 'public'::regnamespace
                                              ELSE coalesce(to_regnamespace(lower(w[1])), to_regnamespace(w[1])) END
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine)
     AND p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
     AND p2.oid IS DISTINCT FROM to_regprocedure('auth.uid()')
     AND NOT (p2.pronamespace = 'public'::regnamespace AND p2.proname LIKE 'fn\_ctc\_%' AND p2.proname <> ALL (v_straine))
     AND NOT (p2.pronamespace = 'public'::regnamespace AND p2.proname = ANY (v_permise));
  IF v_alt IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine)
                  AND regexp_replace(p.prosrc, '''execute''', '', 'gi') ~* '[[:<:]]execute[[:>:]]') THEN
    RAISE EXCEPTION '20270123a: postconditie: functiile noi cheama in afara auth.uid(), a functiilor proprii si a celor permise: %', coalesce(v_alt, 'cod dinamic');
  END IF;
  -- trigger-ele EXACTE: gărzile BEFORE INSERT OR UPDATE ROW (23), refuzurile BEFORE DELETE ROW (11) / BEFORE TRUNCATE STATEMENT (34); fără WHEN / argumente / coloane
  FOR r IN SELECT * FROM (VALUES
      ('ctc_registru_serii', 'trg_ctc_registru_serie_garda', 'public.fn_ctc_registru_serie_garda()', 23),
      ('ctc_registru_documente', 'trg_ctc_registru_doc_garda', 'public.fn_ctc_registru_doc_garda()', 23),
      ('ctc_registru_semnaturi', 'trg_ctc_registru_semn_garda', 'public.fn_ctc_registru_semn_garda()', 23),
      ('ctc_registru_intentii', 'trg_ctc_registru_intentie_garda', 'public.fn_ctc_registru_intentie_garda()', 23),
      ('ctc_registru_serii', 'trg_ctc_registru_serii_fara_stergere', 'public.fn_ctc_registru_refuz_stergere()', 11),
      ('ctc_registru_serii', 'trg_ctc_registru_serii_fara_truncate', 'public.fn_ctc_registru_refuz_stergere()', 34),
      ('ctc_registru_documente', 'trg_ctc_registru_documente_fara_stergere', 'public.fn_ctc_registru_refuz_stergere()', 11),
      ('ctc_registru_documente', 'trg_ctc_registru_documente_fara_truncate', 'public.fn_ctc_registru_refuz_stergere()', 34),
      ('ctc_registru_semnaturi', 'trg_ctc_registru_semnaturi_fara_stergere', 'public.fn_ctc_registru_refuz_stergere()', 11),
      ('ctc_registru_semnaturi', 'trg_ctc_registru_semnaturi_fara_truncate', 'public.fn_ctc_registru_refuz_stergere()', 34),
      ('ctc_registru_intentii', 'trg_ctc_registru_intentii_fara_stergere', 'public.fn_ctc_registru_refuz_stergere()', 11),
      ('ctc_registru_intentii', 'trg_ctc_registru_intentii_fara_truncate', 'public.fn_ctc_registru_refuz_stergere()', 34)
    ) v(t, tg, fn, tip) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = to_regclass('public.' || r.t) AND tg.tgname = r.tg AND NOT tg.tgisinternal
                     AND tg.tgfoid = to_regprocedure(r.fn) AND tg.tgtype = r.tip AND tg.tgenabled = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0
                     AND coalesce(array_length(tg.tgattr::int2[], 1), 0) = 0) THEN
      RAISE EXCEPTION '20270123a: postconditie: trigger-ul %.% (functie / moment / evenimente / stare)', r.t, r.tg;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid IN (to_regclass('public.ctc_registru_serii'), to_regclass('public.ctc_registru_documente'),
        to_regclass('public.ctc_registru_semnaturi'), to_regclass('public.ctc_registru_intentii'))) <> 12 THEN
    RAISE EXCEPTION '20270123a: postconditie: alte trigger-e pe tabelele noi';
  END IF;
  -- ctc_documente_carte: EXACT trigger-ul vechi + garda surselor (BEFORE INSERT OR UPDATE OR DELETE, ROW, tgtype 31, toate coloanele, DEFINER)
  SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) INTO v_rau FROM pg_trigger WHERE tgrelid = 'public.ctc_documente_carte'::regclass AND NOT tgisinternal;
  IF v_rau IS DISTINCT FROM 'ctc_documente_carte_updated_at, trg_ctc_doc_sursa_garda' THEN RAISE EXCEPTION '20270123a: postconditie: triggerele ctc_documente_carte: %', v_rau; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_documente_carte'::regclass AND tg.tgname = 'trg_ctc_doc_sursa_garda' AND NOT tg.tgisinternal
                   AND tg.tgfoid = to_regprocedure('public.fn_ctc_doc_sursa_garda()') AND tg.tgtype = 31 AND tg.tgenabled = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0
                   AND coalesce(array_length(tg.tgattr::int2[], 1), 0) = 0) THEN
    RAISE EXCEPTION '20270123a: postconditie: trigger-ul ctc_documente_carte.trg_ctc_doc_sursa_garda (functie / moment / evenimente / coloane / stare)';
  END IF;
  -- ctc_documente_carte: cele 4 politici 20260930h + EXACT politica RESTRICTIVE de citire pe sursele noi
  SELECT string_agg(polname::text || ':' || polcmd::text || ':' || CASE WHEN polpermissive THEN 'p' ELSE 'r' END, ', ' ORDER BY polname::text) INTO v_rau
    FROM pg_policy WHERE polrelid = 'public.ctc_documente_carte'::regclass;
  IF v_rau IS DISTINCT FROM 'ctc_documente_carte_delete:d:p, ctc_documente_carte_insert:a:p, ctc_documente_carte_select:r:p, ctc_documente_carte_surse_noi_r:r:r, ctc_documente_carte_update:w:p'
     OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'public.ctc_documente_carte'::regclass AND p.polname = 'ctc_documente_carte_surse_noi_r'
                      AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL
                      AND pg_get_expr(p.polqual, p.polrelid) = '((sursa = ANY (ARRAY[''upload''::text, ''arhiva_comenzi''::text])) OR fn_ctc_carte_drept(carte_id, false))') THEN
    RAISE EXCEPTION '20270123a: postconditie: politicile ctc_documente_carte: %', v_rau;
  END IF;
  IF (SELECT md5(string_agg(p.polname::text || '|' || p.polcmd::text || '|' || p.polpermissive::text || '|'
                            || coalesce((SELECT string_agg(x::regrole::text, ',' ORDER BY x::regrole::text) FROM unnest(p.polroles) x), '') || '|'
                            || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || '|' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''), chr(10) ORDER BY p.polname::text))
        FROM pg_policy p WHERE p.polrelid = 'public.ctc_documente_carte'::regclass) IS DISTINCT FROM '523412f8c95fd03d671ec58b5c768a7f' THEN  -- POLITICI_DOC_MD5_20270123a
    RAISE EXCEPTION '20270123a: postconditie: politicile ctc_documente_carte (roluri / expresii) nu au amprenta livrata';
  END IF;
  -- ctc_documente_carte: CHECK-urile noi, exact; coloana nouă fără drepturi pe coloană; drepturile tabelului neschimbate de aici
  FOR r IN SELECT * FROM (VALUES
      ('ctc_documente_carte_sursa_check', 'CHECK ((sursa = ANY (ARRAY[''upload''::text, ''arhiva_comenzi''::text, ''buletin_ndt''::text, ''probe''::text, ''registru''::text])))'),
      ('ctc_documente_carte_fisier_bucket_check', 'CHECK ((fisier_bucket = ANY (ARRAY[''ctc-documente''::text, ''comenzi-furnizor''::text, ''izo-ndt''::text, ''executie-contracte''::text])))'),
      ('ctc_doc_sursa_coerenta', 'CHECK ((((sursa = ''upload''::text) AND (fisier_bucket = ''ctc-documente''::text) AND (referinta_id IS NULL)) OR ((sursa = ''arhiva_comenzi''::text) AND (fisier_bucket = ''comenzi-furnizor''::text) AND (referinta_id IS NULL)) OR ((sursa = ''buletin_ndt''::text) AND (fisier_bucket = ''izo-ndt''::text) AND (referinta_id IS NOT NULL) AND (cfd_id IS NULL)) OR ((sursa = ''probe''::text) AND (fisier_bucket = ''executie-contracte''::text) AND (referinta_id IS NOT NULL) AND (cfd_id IS NULL)) OR ((sursa = ''registru''::text) AND (fisier_bucket = ''ctc-documente''::text) AND (referinta_id IS NOT NULL) AND (cfd_id IS NULL))))')
    ) v(nume, def) LOOP
    IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_documente_carte'::regclass AND k.conname = r.nume AND k.contype = 'c' AND k.convalidated)
       IS DISTINCT FROM r.def THEN
      RAISE EXCEPTION '20270123a: postconditie: CHECK-ul ctc_documente_carte.% nu are definitia livrata', r.nume;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ctc_documente_carte'::regclass AND a.attname = 'referinta_id' AND NOT a.attisdropped
                   AND a.atttypid = 'bigint'::regtype AND NOT a.attnotnull AND a.attacl IS NULL AND NOT a.atthasdef)
     OR EXISTS (SELECT 1 FROM public.ctc_documente_carte d WHERE d.referinta_id IS NOT NULL OR d.sursa NOT IN ('upload', 'arhiva_comenzi')) THEN
    RAISE EXCEPTION '20270123a: postconditie: coloana ctc_documente_carte.referinta_id / randurile existente (nimic nu trebuia schimbat)';
  END IF;
  -- indexurile unice EXACTE (L16)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_registru_documente_curent_uq', 'CREATE UNIQUE INDEX ctc_registru_documente_curent_uq ON public.ctc_registru_documente USING btree (document_uid) WHERE (stare <> ''anulat''::text)'),
      ('ctc_registru_documente_numar_uq', 'CREATE UNIQUE INDEX ctc_registru_documente_numar_uq ON public.ctc_registru_documente USING btree (serie_id, numar) WHERE ((numar IS NOT NULL) AND (versiune = 1))'),
      ('ctc_registru_semnaturi_rol_uq', 'CREATE UNIQUE INDEX ctc_registru_semnaturi_rol_uq ON public.ctc_registru_semnaturi USING btree (document_id, rol) WHERE (stare = ''activa''::text)'),
      ('ctc_registru_serii_cheie_uq', 'CREATE UNIQUE INDEX ctc_registru_serii_cheie_uq ON public.ctc_registru_serii USING btree (carte_id, volum, cheie) NULLS NOT DISTINCT')
    ) v(ix, def) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = to_regclass('public.' || r.ix) AND i.indisunique AND i.indisvalid AND pg_get_indexdef(i.indexrelid) = r.def) THEN
      RAISE EXCEPTION '20270123a: postconditie: indexul unic %', r.ix;
    END IF;
  END LOOP;
  -- view-ul: definiția livrată (aceeași constantă o cere revenirea), security_invoker, drepturi exacte
  IF (SELECT md5(pg_get_viewdef('public.v_ctc_registru'::regclass))) IS DISTINCT FROM '369529008bce0a529222c76498a79886' THEN  -- VIEW_MD5_20270123a
    RAISE EXCEPTION '20270123a: postconditie: v_ctc_registru nu are definitia livrata';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.v_ctc_registru') AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres'
                   AND c.reloptions @> ARRAY['security_invoker=on']
                   AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                          SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                 || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                            FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                       = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE') THEN
    RAISE EXCEPTION '20270123a: postconditie: v_ctc_registru (security_invoker / proprietar / drepturi)';
  END IF;
  -- listele: pozițiile emise din registru sunt EXACT piese GENERATE ale profilului transgaz v1, cu semnatari, iar tipurile lor sunt din numerotare;
  -- rolurile registrului = lista din CHECK-ul ctc_profil_pozitii.roluri_semnatari (20270122a)
  IF EXISTS (SELECT 1 FROM jsonb_each_text(public.fn_ctc_registru_optiuni() -> 'pozitii_tip') e
              WHERE NOT (public.fn_ctc_config_optiuni() -> 'numerotare' -> 'tipuri' ? e.value)
                 OR NOT EXISTS (SELECT 1 FROM public.ctc_profil_pozitii z JOIN public.ctc_profil_versiuni v ON v.id = z.profil_versiune_id
                                  JOIN public.ctc_profiluri p ON p.id = v.profil_id
                                 WHERE p.cod = 'transgaz' AND v.versiune = 1 AND z.cod = e.key AND z.tip = 'generat'
                                   AND (cardinality(z.roluri_semnatari) >= 1 OR public.fn_ctc_registru_optiuni() -> 'tipuri_dezactivate' ? e.value)))
     OR (SELECT count(*) FROM jsonb_object_keys(public.fn_ctc_registru_optiuni() -> 'pozitii_tip')) <> 16
     OR (SELECT count(DISTINCT e.value) FROM jsonb_each_text(public.fn_ctc_registru_optiuni() -> 'pozitii_tip') e) <> 8
     OR (SELECT array_agg(x ORDER BY x COLLATE "C") FROM jsonb_array_elements_text(public.fn_ctc_registru_optiuni() -> 'roluri') x)
        IS DISTINCT FROM (SELECT array_agg(m[1] ORDER BY m[1] COLLATE "C") FROM pg_constraint k
                            CROSS JOIN LATERAL regexp_matches(pg_get_constraintdef(k.oid), '''([a-z_]+)''::text', 'g') m
                           WHERE k.conrelid = 'public.ctc_profil_pozitii'::regclass AND k.contype = 'c' AND pg_get_constraintdef(k.oid) ~ 'roluri_semnatari') THEN
    RAISE EXCEPTION '20270123a: postconditie: listele registrului (pozitiile emise / tipurile / rolurile) nu se potrivesc cu profilul si configuratia S0a';
  END IF;
  -- nicio dată în tabelele noi
  IF (SELECT count(*) FROM public.ctc_registru_serii) + (SELECT count(*) FROM public.ctc_registru_documente) + (SELECT count(*) FROM public.ctc_registru_semnaturi)
     + (SELECT count(*) FROM public.ctc_registru_intentii) <> 0 THEN
    RAISE EXCEPTION '20270123a: postconditie: date in tabelele noi';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270123a_ctc_registru_documente:' || txid_current() THEN
    RAISE EXCEPTION '20270123a: garda final invalida';
  END IF;
  RAISE NOTICE '20270123a: sfarsit la % ms de la BEGIN, lock-uri puternice tinute de % ms', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
