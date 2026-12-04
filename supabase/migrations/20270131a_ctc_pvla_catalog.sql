-- Version 20270131120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   PLAFONUL EXTINS (15000 ms, doar în fereastra 21:00–06:00 Europe/Bucharest sau ziua cu acordul owner-ului dat runnerului, docs/LIVRARE_L15_V2.md §7 / §9),
--   aceeași regulă ca 20270129a / 20270130a. Manifestul .l15.tsv îl generează coordonatorul pe clonă (scripts/livrare_l15_manifest.sh --iesire); lista
--   OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai runnerului): supabase/tests/20270131a_ctc_pvla_catalog.l15.obiecte.tsv. Preview pe producție
--   (doar citire): supabase/tests/20270131a_ctc_pvla_catalog_preview.sql. Dry-run pe clonă după aplicare (ROLLBACK): supabase/tests/20270131a_ctc_pvla_catalog_dryrun.sql.
--   Proba locală: scripts/pglite/test_ctc_pvla_catalog_local.mjs.
-- ZIUA (cu acordul owner-ului): LOCK-ul e scris STATIC, pe o linie, în forma acceptată de runner („LOCK TABLE public.a, public.b IN <MOD> MODE NOWAIT;”),
--   deci setul relațiilor pentru verificarea de zi se stabilește din text (ctc_carti, ctc_profil_versiuni, ctc_pccvi_randuri); nimic dinamic (fără EXECUTE).
-- 20270131a_ctc_pvla_catalog — CTC S4a: catalogul fazelor PVLA legat de PCCVI, textele fixe versionate (D12), regulile cărții (deciziile owner-ului din
--   03.12.2026) și programul de control pe coloane (decizia 5a). Contractul: docs/ctc/S4_PVLA.md §1, §2.1–§2.3, §4, §5 rândul S4a (+ §7 lecțiile).
-- CE CERE din 20270130a (S6+, se aplică înaintea ei): 20270130a aplicată EXACT — detaliul celor 9 funcții S6 (= blocul DETALII din revenirea 20270130a,
--   câmp cu câmp) și coloana planse — pentru că (a) inventarul funcțiilor fn_ctc_ al acestei migrări le cunoaște pe cele 9 după nume (orice altă fn_ctc_ =
--   refuz) și (b) derivarea lanțului unei subtraversări (fn_ctc_pvla_lant_subtraversare, §2.1) e scrisă pe listele S6 de tip / metodă, citite din
--   fn_ctc_subtraversari_optiuni() la aplicare (lista diferită = refuz). NU atinge niciun obiect S6 și nu cheamă la rulare nicio funcție S6 (revenirea
--   20270130a rămâne posibilă după revenirea acestei migrări). Ordinea livrării: 20270129a (aplicată) → 20270130a → 20270130b → 20270131a → PR-ul de ecran S4a.
-- CE CERE din 20270130b (accesul la proiectul cărții în RPC-urile S0a / S0b, se aplică înaintea ei): rândul PCCVI și confirmarea PCCVI cu corpurile
--   20270130b (blocul AMPRENTE DEPENDINTE de mai jos; corpurile S0a = refuz). Nu atinge nicio funcție 20270130b; revenirea 20270130b rămâne posibilă după
--   revenirea acestei migrări.
-- Ce face (obiecte NOI; o singură funcție existentă înlocuită, compatibil):
--   1. fn_ctc_pvla_optiuni(): O SINGURĂ definiție a listelor S4 (lanțuri, formulare, granularități, obligativități + condiții, roluri, BM-uri, obiecte,
--      cantități cu tip și unitate, câmpurile textelor, stările și tranzițiile textelor, setările regulilor cu valorile lor, coloanele PCCVI), citită de
--      CHECK-uri, gărzi, RPC-uri și ecran (L19).
--   2. CATALOGUL profilului (scris DOAR prin migrare; clienții citesc; UPDATE / DELETE / TRUNCATE refuzate): ctc_pvla_faze (22 de faze: formularul cerut,
--      codul formularului, semnatarii de bază, granularitatea, cantitățile, BM-urile, faze doar istorice), ctc_pvla_lanturi (34 de pași: lanțul, faza,
--      OBIECTUL verificat — conductă / tub de protecție, parte din identitate pe lanțul cu tub —, ordinea reală + succesorul real, obligativitatea pe lanț
--      cu condiția enumerată, „P sondaj”, rândurile PCCVI propuse, textele PROPUSE de catalog), ctc_pvla_reguli_implicite (deciziile owner-ului din
--      03.12.2026 ca valori implicite ale profilului Transgaz), ctc_pccvi_model (rândurile programului de control al Lotului 1, varianta de execuție
--      aprobată, pe coloane — roluri, fără persoane — ca propunere de preluat de CTC).
--   3. PE CARTE (scriere doar prin RPC-uri SECURITY DEFINER, cheie de intenție pe fiecare scriere, proveniența din auth.uid() în gărzi BEFORE):
--      ctc_pvla_texte (textele fixe pe (lanț, fază, obiect), versionate: propus → aprobat_ctc_rte → aprobat / respins; aprobarea nouă face versiunea
--      veche „inlocuit”; D12 — propune CTC-ul titular, confirmă RTE-ul titular, aprobă MP-ul / owner-ul), ctc_pvla_reguli (versionate: o versiune
--      activă, schimbarea = versiune nouă cu motiv, identică = 23505, CAS pe versiunea citită), ctc_pvla_pccvi (legătura fază → rândul PCCVI al cărții,
--      confirmată de CTC; retragere cu motiv), ctc_pccvi_coloane (programul pe coloane: formularul, semnatarii, „sondaj P”, „ISC participă”,
--      granularitatea, BM-urile — câte un rând pe rândul PCCVI, versionat, CAS), ctc_pvla_intentii (cheile de intenție, L04 / L05, CT409).
--   4. fn_ctc_pccvi_amprenta (S0a) ÎNLOCUITĂ COMPATIBIL: un rând PCCVI fără coloane are EXACT serializarea de azi (confirmările existente rămân
--      „confirmat”); cu coloane, ele intră în amprentă (o schimbare de coloană = „schimbat”, §4.5a). Postcondiția compară, pe fiecare carte, amprenta
--      nouă cu cea veche (calculată sub lock în $pre$).
-- Drept / identitate: citirea = fn_ctc_carte_drept(carte, false) (+ fn_executie_proiect_permis pe proiectul cărții la textele / regulile / legăturile;
--   ctc_pccvi_coloane are EXACT politica lui ctc_pccvi_randuri, ca amprenta INVOKER să vadă aceleași rânduri); scrierea = fn_ctc_carte_drept(carte, true)
--   + fn_executie_proiect_permis(proiect, false); rolurile D12 = titularul la ziua de business (S9a fn_ctc_titulari_interne: „ctc” din rubrica S2b,
--   „rte” din deciziile HR, perioada sigură; contul → profiles.employee_id) și fn_sud_drept(proiect, 'scriere') pentru MP / owner. Refuz generic 42501.
-- Lock-uri (L01 / L06, scrise în fiecare RPC): cheia de intenție → ctc_carti FOR UPDATE (aceeași ordine ca RPC-urile PCCVI S0a, deci fără ciclu cu
--   confirmarea PCCVI) → configurația activă FOR SHARE → rândurile țintă ORDER BY id FOR UPDATE. Migrarea: LOCK TABLE NOWAIT pe ctc_carti,
--   ctc_profil_versiuni, ctc_pccvi_randuri (țintele FK-urilor noi; SHARE ROW EXCLUSIVE, ținut până la COMMIT) ÎNAINTEA verificărilor de date;
--   ocupat = 55P03, nimic schimbat.
-- Reverificarea accesului (review r10 P1, aceeași clasă ca 20270130b r6): în cele 6 RPC-uri de scriere fn_ctc_pvla_* corpul de după verificarea de la
--   început (dreptul pe carte + accesul la proiect) stă într-un bloc cu handler (ÎNCADRARE): orice eroare ridicată după — cheia de intenție CT409 după
--   așteptarea unei cereri necomise, versiunea / starea după lock (40001), „identice” / „există deja” (23505), „deja retrasă” (23514), lock — se
--   întoarce doar dacă dreptul și accesul sunt încă valabile în momentul erorii; altfel 42501 cu mesajul generic al RPC-ului. Înaintea rezultatului
--   (FINAL) dreptul și accesul se reverifică încă o dată. Înaintea încadrării nu există nicio instrucțiune care așteaptă, scrie sau revendică o cheie.
--   fn_ctc_pccvi_coloane_salveaza (al 7-lea RPC cu cheie) primește aceeași încadrare în 20270201a (corpul ei de aici e premisa VERBATIM a acelei migrări).
-- Date: nicio dată existentă nu e scrisă; seed-urile intră DOAR în tabelele noi de catalog. ctc_pccvi_randuri / ctc_pccvi_confirmari neatinse (verificat
--   în $post$: conținut + amprente pe fiecare carte).
-- IZO_PORTI: neatins — obiectele noi sunt ctc_pvla_* / ctc_pccvi_coloane / ctc_pccvi_model / fn_ctc_pvla_* / fn_ctc_pccvi_coloane_*; nimic izo_* /
--   executie_* / hr_* scris; executie_proiecte, profiles, hr_decizii (prin S9a) doar citite în funcții; nicio funcție nouă nu are SQL dinamic.
-- Revenire: supabase/revenire/20270131a_ctc_pvla_catalog_ROLLBACK.sql (refuză cu date de carte în tabelele noi; repune corpul S0a al amprentei VERBATIM).
DO $pre$
DECLARE v_plafon text; r record; v_necunoscute text; v_are jsonb; v_rau text;
  -- funcțiile fn_ctc_ existente, EXACT după nume: cele 80 din 20270129a + cele 9 S6 de după 20270130a (aceeași listă în $post$ și în revenire)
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
                                     'fn_ctc_doc_sursa_garda',
                                     'fn_ctc_sudare_optiuni', 'fn_ctc_poansoane_parseaza', 'fn_ctc_sudare_procedura_garda', 'fn_ctc_sudare_wps_wpqr_garda',
                                     'fn_ctc_sudare_poanson_garda', 'fn_ctc_sudare_domeniu_garda', 'fn_ctc_sudare_executie_garda', 'fn_ctc_sudare_sudor_garda',
                                     'fn_ctc_sudare_intentie_garda', 'fn_ctc_sudare_istoric_scrie', 'fn_ctc_sudare_refuz_stergere', 'fn_ctc_sudare_intentie',
                                     'fn_ctc_titulari_perioade_interne', 'fn_ctc_titulari_interne', 'fn_ctc_procedura_adauga', 'fn_ctc_procedura_scan',
                                     'fn_ctc_procedura_retrage', 'fn_ctc_poanson_adauga', 'fn_ctc_poanson_inchide', 'fn_ctc_poanson_retrage', 'fn_ctc_domeniu_confirma',
                                     'fn_ctc_executie_salveaza', 'fn_ctc_executie_retrage', 'fn_ctc_sudor_adauga', 'fn_ctc_sudor_retrage', 'fn_ctc_sudori_persoane',
                                     'fn_ctc_sudori_propune', 'fn_ctc_sudori_verificare', 'fn_ctc_titulari', 'fn_ctc_semnatari_perioade', 'fn_ctc_semnatari_verifica',
                                     'fn_ctc_subtraversari_optiuni', 'fn_ctc_subtraversari_planse_valide', 'fn_ctc_subtraversare_garda',
                                     'fn_ctc_subtraversare_intentie_garda', 'fn_ctc_subtraversare_istoric_scrie', 'fn_ctc_subtraversare_refuz_stergere',
                                     'fn_ctc_subtraversare_intentie', 'fn_ctc_subtraversare_salveaza', 'fn_ctc_subtraversare_anuleaza'];
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270131a_ctc_pvla_catalog:' || txid_current() THEN
    RAISE EXCEPTION '20270131a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270131a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270131a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270131a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270131a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270130a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270131a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('auth.uid()') IS NULL THEN RAISE EXCEPTION '20270131a: auth.uid() lipseste'; END IF;
  IF to_regclass('public.ctc_carti') IS NULL OR to_regclass('public.ctc_profil_versiuni') IS NULL OR to_regclass('public.ctc_profiluri') IS NULL
     OR to_regclass('public.ctc_pccvi_randuri') IS NULL OR to_regclass('public.ctc_pccvi_confirmari') IS NULL OR to_regclass('public.ctc_carte_configuratii') IS NULL
     OR to_regclass('public.ctc_responsabili') IS NULL OR to_regclass('public.profiles') IS NULL OR to_regclass('public.executie_proiecte') IS NULL
     OR to_regclass('public.ctc_subtraversari') IS NULL THEN
    RAISE EXCEPTION '20270131a: lipsesc tabelele S0a / S2b / S6 cerute (ctc_carti, ctc_profil_*, ctc_pccvi_*, ctc_carte_configuratii, ctc_responsabili, profiles, executie_proiecte, ctc_subtraversari); nimic schimbat';
  END IF;
  -- obiectele noi nu există (reaplicare = refuz), după nume / prefix, oricare semnătură
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
              AND (c.relname LIKE 'ctc\_pvla%' OR c.relname IN ('ctc_pccvi_coloane', 'ctc_pccvi_model') OR c.relname LIKE 'ctc\_pccvi\_coloane%' OR c.relname LIKE 'ctc\_pccvi\_model%'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_ctc\_pvla%' OR p.proname LIKE 'fn\_ctc\_pccvi\_coloane%'))
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_ctc\_pvla%' OR tg.tgname LIKE 'trg\_ctc\_pccvi\_coloane%' OR tg.tgname LIKE 'trg\_ctc\_pccvi\_model%')
     OR EXISTS (SELECT 1 FROM pg_type t WHERE t.typnamespace = 'public'::regnamespace AND (t.typname LIKE 'ctc\_pvla%' OR t.typname LIKE '\_ctc\_pvla%')) THEN
    RAISE EXCEPTION '20270131a: obiectele exista deja (reaplicare)';
  END IF;
  -- în afara celor 89 de mai sus (după nume), nicio altă fn_ctc_%
  SELECT string_agg(p.proname::text, ', ' ORDER BY p.proname::text) INTO v_necunoscute FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_necunoscute IS NOT NULL THEN
    RAISE EXCEPTION '20270131a: functii fn_ctc_ necunoscute (in afara celor 80 din 20270129a si a celor 9 S6 de dupa 20270130a): %; nimic schimbat', v_necunoscute;
  END IF;
  -- 20270130a aplicată EXACT: detaliul celor 9 funcții S6 (= DETALII din revenirea 20270130a, câmp cu câmp), o singură supraîncărcare fiecare; coloana planse
  FOR r IN SELECT * FROM (VALUES
      -- >>> STARE 20270130a (= DETALII din supabase/revenire/20270130a_ctc_subtraversari_tcf_planse_ROLLBACK.sql; verificat de proba PGlite)
      ('fn_ctc_subtraversare_anuleaza(uuid,bigint,integer,text)', 'fn_ctc_subtraversare_anuleaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '583edc457c5946422dd4ea7ba1e9a618')),
      ('fn_ctc_subtraversare_garda()', 'fn_ctc_subtraversare_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '92c12e8f269fa5e3e9e2ad69dfda0b67')),
      ('fn_ctc_subtraversare_intentie(uuid,text,text)', 'fn_ctc_subtraversare_intentie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'bigint', 'acl', 'postgres:EXECUTE', 'corp_md5', 'eacbda5cad7ae27246c078f3ad9ddc40')),
      ('fn_ctc_subtraversare_intentie_garda()', 'fn_ctc_subtraversare_intentie_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'a65f8b7171440053422798985322feaa')),
      ('fn_ctc_subtraversare_istoric_scrie()', 'fn_ctc_subtraversare_istoric_scrie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '694edc21412339db2b6dd341e2db3491')),
      ('fn_ctc_subtraversare_refuz_stergere()', 'fn_ctc_subtraversare_refuz_stergere', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '063fd446d26625f313c6667de57b8833')),
      ('fn_ctc_subtraversare_salveaza(uuid,bigint,bigint,integer,text,text,bigint,bigint,integer,integer,numeric,text,numeric,text,jsonb,text,date,text,text)', 'fn_ctc_subtraversare_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd77914f3db3fd1d8d39820c6d1952660')),
      ('fn_ctc_subtraversari_optiuni()', 'fn_ctc_subtraversari_optiuni', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '554e6b2e9edaff9f57bf56818a58eb44')),
      ('fn_ctc_subtraversari_planse_valide(jsonb)', 'fn_ctc_subtraversari_planse_valide', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'e7bb71b1a8de3aa692ab895c6d8ec187'))
      -- <<< STARE 20270130a
    ) v(fn, nume, livrat) LOOP
    IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nume) <> 1 OR to_regprocedure('public.' || r.fn) IS NULL THEN
      RAISE EXCEPTION '20270131a: 20270130a (S6+) nu e aplicata exact (%: lipseste sau are supraincarcari); S4a vine DUPA 20270130a; nimic schimbat', r.nume;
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
      FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure('public.' || r.fn);
    SELECT string_agg(k || ': are ' || coalesce(v_are ->> k, 'LIPSESTE') || ', livrat ' || coalesce(r.livrat ->> k, 'LIPSESTE'), '; ' ORDER BY k COLLATE "C")
      INTO v_rau
      FROM (SELECT jsonb_object_keys(v_are) AS k UNION SELECT jsonb_object_keys(r.livrat)) c
     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);
    IF v_rau IS NOT NULL THEN
      RAISE EXCEPTION '20270131a: 20270130a (S6+) nu e aplicata exact (%): %; nimic schimbat', r.nume, v_rau;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ctc_subtraversari'::regclass AND a.attname = 'planse' AND NOT a.attisdropped)
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ctc_subtraversari'::regclass AND a.attname = 'plansa' AND NOT a.attisdropped) THEN
    RAISE EXCEPTION '20270131a: 20270130a (S6+) nu e aplicata (coloana planse lipseste); nimic schimbat';
  END IF;
  -- listele S6 pe care e scrisă derivarea lanțului (fn_ctc_pvla_lant_subtraversare): EXACT tipurile și metodele de azi
  IF (SELECT array_agg(x ORDER BY x COLLATE "C") FROM jsonb_array_elements_text(public.fn_ctc_subtraversari_optiuni() -> 'tipuri') x)
       IS DISTINCT FROM ARRAY['fir_curent', 'lest', 'necunoscut', 'tub_protectie']
     OR (SELECT array_agg(x ORDER BY x COLLATE "C") FROM jsonb_array_elements_text(public.fn_ctc_subtraversari_optiuni() -> 'metode') x)
       IS DISTINCT FROM ARRAY['foraj_orizontal', 'necunoscut', 'sapatura_deschisa'] THEN
    RAISE EXCEPTION '20270131a: listele S6 de tip / metoda difera de cele pe care e scrisa derivarea lantului; nimic schimbat';
  END IF;
  -- funcțiile chemate de funcțiile noi (L15: amprenta corpului fără CR, limbajul, volatilitatea, DEFINER, calea, proprietarul, EXECUTE): S0a, S2b-dependințe,
  -- S9a (titularii), 20261018a (_hr_azi), 20270114a (fn_sud_drept), 20261209a (fn_executie_proiect_permis). Funcția S0a înlocuită (amprenta PCCVI) are corpul S0a;
  -- rândul PCCVI și confirmarea au corpurile 20270130b (accesul la proiectul cărții).
  -- >>> AMPRENTE DEPENDINTE (md5 = corpul livrat; generate / verificate de scripts/pglite/test_ctc_pvla_catalog_local.mjs)
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_ctc_drept(boolean)', '124242759e54cc879530f250ad86f561', 'sql', 's', true, true),
          ('public.fn_ctc_carte_drept(bigint, boolean)', '789f7a6b36a3743a8784fc5ced610583', 'sql', 's', true, true),
          ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155', 'sql', 's', true, true),
          ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349', 'sql', 's', true, true),
          ('public._hr_azi()', 'b4ab0dd33f1f608407aa6d6f29d4ed04', 'sql', 's', false, true),
          ('public.fn_ctc_config_optiuni()', 'caacf05cf59061a2beae3fd6907bd7fa', 'sql', 'i', false, true),
          ('public.fn_ctc_pccvi_tipuri()', 'b21bcd9accdebd7ac28ad60880d57459', 'sql', 'i', false, true),
          ('public.fn_ctc_pccvi_amprenta(bigint)', 'eb78ad16a7725bed026049130b64a60f', 'sql', 's', false, true),
          ('public.fn_ctc_pccvi_garda()', '70f1a21b7c6fcfa8ede21cce8d8f4623', 'plpgsql', 'v', false, false),
          ('public.fn_ctc_pccvi_rand_salveaza(bigint, text, text, text, boolean, text, text)', 'c2eff1c15f502a2f72bca02db6992c90', 'plpgsql', 'v', true, true),
          ('public.fn_ctc_pccvi_confirma(bigint, text)', 'bfb5cc4dfa1d478543b54c4056781401', 'plpgsql', 'v', true, true),
          ('public.fn_ctc_sudare_optiuni()', '885a6bbdc49d92f9c8a2f4810e80ce02', 'sql', 'i', false, true),
          ('public.fn_ctc_titulari_perioade_interne(bigint)', '18032f811621875e2dcf5581bb413450', 'sql', 's', false, false),
          ('public.fn_ctc_titulari_interne(bigint, text, date)', '0b234296ec408a5a6c7c41e9a92fa91b', 'sql', 's', false, false)
        -- <<< AMPRENTE DEPENDINTE
        ) a(semnatura, amprenta, limbaj, vol, definer, exec_auth)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM a.limbaj
           OR p.provolatile::text IS DISTINCT FROM a.vol OR p.prosecdef IS DISTINCT FROM a.definer
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.exec_auth
           -- _hr_azi (20261018a) are EXECUTE și pentru alte roluri în producție (ca în verificarea de start a 20270121a): se verifică doar corpul / atributele
           OR (a.semnatura <> 'public._hr_azi()' AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')))) THEN
    RAISE EXCEPTION '20270131a: functiile chemate (S0a / 20270130b / S9a / fn_sud_drept / fn_executie_proiect_permis / _hr_azi) lipsesc sau nu au amprentele livrate; nimic schimbat';
  END IF;
  -- ctc_pccvi_randuri (ținta FK-ului nou; amprenta o citește): coloanele, CHECK-urile și trigger-ele S0a EXACTE, RLS + politica + drepturile S0a
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attnum) FROM pg_attribute a
       WHERE a.attrelid = 'public.ctc_pccvi_randuri'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
       IS DISTINCT FROM 'id:bigint:true,carte_id:bigint:true,identificator:text:true,tip_cerinta:text:true,descriere:text:true,faza_determinanta:boolean:true,piesa_ceruta:text:false,sursa:text:true,stare:text:true,creat_de:uuid:true,creat_la:timestamp with time zone:true,actualizat_de:uuid:true,actualizat_la:timestamp with time zone:true'
     OR (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text, ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg
          WHERE tg.tgrelid = 'public.ctc_pccvi_randuri'::regclass AND NOT tg.tgisinternal)
       IS DISTINCT FROM 'trg_ctc_pccvi_fara_stergere:fn_ctc_refuz_stergere():11:O,trg_ctc_pccvi_fara_truncate:fn_ctc_refuz_stergere():34:O,trg_ctc_pccvi_garda:fn_ctc_pccvi_garda():23:O'
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.ctc_pccvi_randuri'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity AND pg_get_userbyid(c.relowner) = 'postgres')
     OR (SELECT string_agg(p.polname || ':' || p.polcmd::text || ':' || pg_get_expr(p.polqual, p.polrelid), ' | ' ORDER BY p.polname COLLATE "C") FROM pg_policy p
          WHERE p.polrelid = 'public.ctc_pccvi_randuri'::regclass) IS DISTINCT FROM 'ctc_pccvi_randuri_select:r:fn_ctc_carte_drept(carte_id, false)'
     OR has_table_privilege('authenticated', 'public.ctc_pccvi_randuri', 'INSERT') OR has_table_privilege('authenticated', 'public.ctc_pccvi_randuri', 'UPDATE')
     OR has_table_privilege('anon', 'public.ctc_pccvi_randuri', 'SELECT') THEN
    RAISE EXCEPTION '20270131a: ctc_pccvi_randuri nu e in starea S0a (coloane / trigger-e / RLS / politica / drepturi); nimic schimbat';
  END IF;
  -- L01 / L06 / L14: lock-ul ÎNAINTEA verificării datelor, ținut până la COMMIT (țintele FK-urilor noi); ocupat = 55P03, nimic schimbat
  LOCK TABLE public.ctc_carti, public.ctc_profil_versiuni, public.ctc_pccvi_randuri IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270131a: tabelele tinta blocate la % ms de la BEGIN (NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  -- profilul Transgaz v1 activ (catalogul se leagă de el)
  IF (SELECT count(*) FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1 AND v.stare = 'activa') <> 1 THEN
    RAISE EXCEPTION '20270131a: profilul transgaz v1 activ lipseste; nimic schimbat';
  END IF;
  -- datele PCCVI de dinainte (conținut complet) și amprenta pe fiecare carte cu corpul S0a (postcondiția: aceleași rânduri, aceeași amprentă cu corpul nou)
  PERFORM set_config('gazpet.s4a_pccvi', (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_pccvi_randuri x)
                                           || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(k)::text, '|' ORDER BY k.carte_id), '')) FROM public.ctc_pccvi_confirmari k), true);
  PERFORM set_config('gazpet.s4a_amprente', (SELECT coalesce(string_agg(c.id || '=' || coalesce(public.fn_ctc_pccvi_amprenta(c.id), '-'), ',' ORDER BY c.id), '')
                                               FROM public.ctc_carti c), true);
  RAISE NOTICE '20270131a: % carti, % randuri PCCVI, % confirmari (neatinse)', (SELECT count(*) FROM public.ctc_carti),
    (SELECT count(*) FROM public.ctc_pccvi_randuri), (SELECT count(*) FROM public.ctc_pccvi_confirmari);
END $pre$;

-- ─── 1. Listele S4: O SINGURĂ definiție (L19) ───────────────────────────────────────────────────────────────────────────────────────────────
-- lanturi: F = fir_curent, L = subtr_lest, T = subtr_tub, U = traversare_utilitate, alte (pistonare / blocul final). formulare: ce cere programul
-- (în practică toate pe formularul PVLA). roluri: rolurile S0b ale formularului (bază = mereu; sondaj = proiectantul, doar dacă participă).
-- cantitati: cheia → tipul (numar = cel mult 2 zecimale, refuz nu rotunjire; intreg) și unitatea. campuri_comune: câmpurile {…} permise în orice text
-- (pe lângă cantitățile fazei). reguli: setările cărții cu valorile lor (necunoscut explicit ≠ „nu se aplică”); toleranta_lungime_pct = număr 0…100 cu
-- cel mult 2 zecimale sau „necunoscut”. pccvi_*: coloanele programului de control (semnatarii = literele programului: B, E, P, PS, I).
CREATE FUNCTION public.fn_ctc_pvla_optiuni() RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT jsonb_build_object(
    'lanturi', jsonb_build_array('fir_curent', 'subtr_lest', 'subtr_tub', 'traversare_utilitate', 'alte'),
    'lanturi_denumiri', jsonb_build_object('fir_curent', 'Fir curent', 'subtr_lest', 'Subtraversare cu lest (șanț deschis)',
                                           'subtr_tub', 'Subtraversare cu tub de protecție', 'traversare_utilitate', 'Traversare de utilitate', 'alte', 'Alte faze'),
    'formulare', jsonb_build_array('pv', 'pvla', 'pv_bm', 'pvla_bm'),
    'granularitati', jsonb_build_array('sector', 'portiune_lansata', 'grup_suduri', 'subtraversare', 'traversare', 'obiect'),
    'obligativitati', jsonb_build_array('cerut', 'conditionat', 'optional', 'de_confirmat'),
    'conditii', jsonb_build_object('pat_pe_fir', jsonb_build_array('F_si_L'), 'pat_pe_lest', jsonb_build_array('F_si_L', 'doar_L')),
    'roluri_baza', jsonb_build_array('ctc', 'sef_santier', 'rte', 'diriginte'),
    'roluri_sondaj', jsonb_build_array('proiectant'),
    'obiecte', jsonb_build_array('conducta', 'tub_protectie'),
    'bm', jsonb_build_array('rugozitate', 'aderenta', 'izolatie_tub', 'anozi', 'contact_tub'),
    'cantitati', jsonb_build_object(
      'L_m', jsonb_build_object('tip', 'numar', 'unitate', 'm'), 'L_tub_m', jsonb_build_object('tip', 'numar', 'unitate', 'm'),
      'N_suduri', jsonb_build_object('tip', 'intreg', 'unitate', 'buc'), 'nr_curbe', jsonb_build_object('tip', 'intreg', 'unitate', 'buc'),
      'latime_m', jsonb_build_object('tip', 'numar', 'unitate', 'm'), 'adancime_cm', jsonb_build_object('tip', 'numar', 'unitate', 'cm'),
      'volum_mc', jsonb_build_object('tip', 'numar', 'unitate', 'mc'), 'grosime_pat_cm', jsonb_build_object('tip', 'numar', 'unitate', 'cm'),
      'pas_distantiere_m', jsonb_build_object('tip', 'numar', 'unitate', 'm')),
    'campuri_comune', jsonb_build_array('tronson', 'subtraversare', 'dn', 'de_mm', 'grosimi_mm', 'marca', 'dn_tub'),
    'text_stari', jsonb_build_array('propus', 'aprobat_ctc_rte', 'aprobat', 'respins', 'inlocuit'),
    'text_tranzitii', jsonb_build_array('propus>aprobat_ctc_rte', 'propus>respins', 'aprobat_ctc_rte>aprobat', 'aprobat_ctc_rte>respins', 'aprobat>inlocuit'),
    'text_pasi', jsonb_build_array('confirma_rte', 'aproba', 'respinge'),
    'text_max', jsonb_build_object('titlu', 500, 'concluzie', 2000, 'se_poate_trece_la', 300, 'motiv', 500),
    'reguli', jsonb_build_object(
      'montaj_echivalat_lansare', jsonb_build_array('permis_pana_la', 'interzis', 'necunoscut'),
      'pat_cerut', jsonb_build_array('F_si_L', 'doar_L', 'nu', 'necunoscut'),
      'restante_ciorne', jsonb_build_array('erp', 'ctc', 'necunoscut'),
      'anunt_10_zile', jsonb_build_array('verificat', 'neverificat', 'necunoscut'),
      'serie_pvla', jsonb_build_array('continua_serie_istorica', 'serie_noua', 'necunoscut')),
    'reguli_chei', jsonb_build_array('montaj_echivalat_lansare', 'montaj_echivalat_pana_la', 'pat_cerut', 'restante_ciorne', 'toleranta_lungime_pct',
                                     'anunt_10_zile', 'serie_pvla'),
    'pccvi_formulare', jsonb_build_array('pv', 'pvla', 'bm', 'bv', 'cc', 'fp', 'ft', 'pm'),
    'pccvi_semnatari', jsonb_build_array('B', 'E', 'P', 'PS', 'I'),
    'pccvi_da_nu', jsonb_build_array('da', 'nu', 'nu_se_aplica', 'necunoscut'),
    'pccvi_isc', jsonb_build_array('da', 'partial', 'nu', 'necunoscut'),
    'pccvi_granularitati', jsonb_build_array('lot', 'material', 'proba', 'sector', 'grup_suduri', 'portiune_lansata', 'traversare', 'obiect', 'sudura',
                                             'statie', 'echipament', 'tronson', 'sistem', 'necunoscut'),
    'operatii', jsonb_build_array('text_propune', 'text_decide', 'reguli_noua', 'pccvi_leaga', 'pccvi_retrage', 'pccvi_preia_model', 'pccvi_coloane'))
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_optiuni() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_optiuni() TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_optiuni() IS 'CTC (S4a): listele PVLA — lanțuri, formulare, granularități, obligativități + condiții, roluri, obiecte, BM-uri, cantități (tip + unitate), câmpurile textelor, stările / tranzițiile / pașii textelor, setările regulilor, coloanele PCCVI, operațiile. Singura definiție; o citesc CHECK-urile, gărzile, RPC-urile și ecranul. 20270131a.';

-- lista din optiuni ca text[] (CHECK-uri, RPC-uri): elementele unui tablou, cheile unui obiect (ex. cantitati); altceva = listă goală
CREATE FUNCTION public.fn_ctc_pvla_lista(p_cheie text) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT CASE jsonb_typeof(public.fn_ctc_pvla_optiuni() -> p_cheie)
    WHEN 'array' THEN ARRAY(SELECT jsonb_array_elements_text(public.fn_ctc_pvla_optiuni() -> p_cheie))
    WHEN 'object' THEN ARRAY(SELECT jsonb_object_keys(public.fn_ctc_pvla_optiuni() -> p_cheie))
    ELSE ARRAY[]::text[] END
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_lista(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_lista(text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_lista(text) IS 'CTC (S4a): o listă din fn_ctc_pvla_optiuni ca text[] (elementele unui tablou / cheile unui obiect; altceva = listă goală). 20270131a.';

-- un tablou text[] e o submulțime FĂRĂ DUBLURI și fără NULL a unei liste din optiuni (fail-closed: NULL = fals)
CREATE FUNCTION public.fn_ctc_pvla_submultime(p text[], p_lista text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT p IS NOT NULL AND array_position(p, NULL) IS NULL AND p <@ public.fn_ctc_pvla_lista(p_lista)
     AND cardinality(p) = (SELECT count(DISTINCT x) FROM unnest(p) x)
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_submultime(text[], text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_submultime(text[], text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_submultime(text[], text) IS 'CTC (S4a): tabloul e o submulțime fără dubluri și fără NULL a listei date din fn_ctc_pvla_optiuni; NULL = fals. 20270131a.';

-- câmpurile {nume} ale unui text, în ordinea apariției, fără dubluri; NULL dacă textul are acolade în afara formei {nume} (L13: forma exactă)
CREATE FUNCTION public.fn_ctc_pvla_text_campuri(p_text text) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT CASE
    WHEN p_text IS NULL THEN ARRAY[]::text[]
    WHEN regexp_replace(p_text, '[{][a-zA-Z][a-zA-Z0-9_]{0,39}[}]', '', 'g') ~ '[{}]' THEN NULL
    ELSE coalesce((SELECT array_agg(n ORDER BY i) FROM (SELECT m[1] AS n, min(o) AS i
                     FROM regexp_matches(p_text, '[{]([a-zA-Z][a-zA-Z0-9_]{0,39})[}]', 'g') WITH ORDINALITY x(m, o) GROUP BY m[1]) y), ARRAY[]::text[])
  END
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_text_campuri(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_text_campuri(text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_text_campuri(text) IS 'CTC (S4a): câmpurile {nume} ale unui text (ordinea primei apariții, fără dubluri); NULL = acolade în afara formei {nume}. Singura definiție (ecranul o cere prin RPC-uri). 20270131a.';

-- tranziția stării unui text (L20: garda derivă din tabelul tranzițiilor „din>în”; perechea ORDONATĂ: containerul jsonb al tablourilor ignoră ordinea)
CREATE FUNCTION public.fn_ctc_pvla_text_tranzitie(p_din text, p_in text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT coalesce(public.fn_ctc_pvla_optiuni() -> 'text_tranzitii' ? (p_din || '>' || p_in), false)
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_text_tranzitie(text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_text_tranzitie(text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_text_tranzitie(text, text) IS 'CTC (S4a): tranziția permisă a stării unui text (din tabelul text_tranzitii al fn_ctc_pvla_optiuni). 20270131a.';

-- setările regulilor (payload-ul RPC-ului): EXACT cheile reguli_chei; fiecare valoare din lista ei; montaj_echivalat_pana_la = dată „AAAA-LL-ZZ” validă
-- doar la permis_pana_la (altfel null); toleranta_lungime_pct = „necunoscut” sau număr 0…100 cu cel mult 2 zecimale (refuz, nu rotunjire). Fail-closed.
CREATE FUNCTION public.fn_ctc_pvla_reguli_valide(p jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
DECLARE v_o jsonb := public.fn_ctc_pvla_optiuni(); k text; v_t numeric; v_d date;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  IF (SELECT array_agg(x ORDER BY x COLLATE "C") FROM jsonb_object_keys(p) x)
     IS DISTINCT FROM (SELECT array_agg(x ORDER BY x COLLATE "C") FROM jsonb_array_elements_text(v_o -> 'reguli_chei') x) THEN
    RETURN false;
  END IF;
  FOR k IN SELECT jsonb_object_keys(v_o -> 'reguli') LOOP
    IF jsonb_typeof(p -> k) IS DISTINCT FROM 'string' OR NOT ((v_o -> 'reguli' -> k) ? (p ->> k)) THEN RETURN false; END IF;
  END LOOP;
  IF (p ->> 'montaj_echivalat_lansare') = 'permis_pana_la' THEN
    IF jsonb_typeof(p -> 'montaj_echivalat_pana_la') IS DISTINCT FROM 'string' OR (p ->> 'montaj_echivalat_pana_la') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN false; END IF;
    BEGIN
      v_d := (p ->> 'montaj_echivalat_pana_la')::date;
    EXCEPTION WHEN OTHERS THEN RETURN false;
    END;
    IF to_char(v_d, 'YYYY-MM-DD') IS DISTINCT FROM (p ->> 'montaj_echivalat_pana_la') OR v_d < DATE '2000-01-01' OR v_d > DATE '2100-12-31' THEN RETURN false; END IF;
  ELSIF jsonb_typeof(p -> 'montaj_echivalat_pana_la') IS DISTINCT FROM 'null' THEN
    RETURN false;
  END IF;
  IF jsonb_typeof(p -> 'toleranta_lungime_pct') = 'string' THEN
    RETURN (p ->> 'toleranta_lungime_pct') = 'necunoscut';
  END IF;
  IF jsonb_typeof(p -> 'toleranta_lungime_pct') IS DISTINCT FROM 'number' THEN RETURN false; END IF;
  v_t := (p ->> 'toleranta_lungime_pct')::numeric;
  RETURN v_t >= 0 AND v_t <= 100 AND v_t = round(v_t, 2);
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_reguli_valide(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_reguli_valide(jsonb) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_reguli_valide(jsonb) IS 'CTC (S4a): setările regulilor cărții = exact cheile din reguli_chei, valorile din liste, data limitei doar la permis_pana_la, toleranța = necunoscut sau 0…100 cu cel mult 2 zecimale. 20270131a.';

-- coloanele unui rând PCCVI (payload-ul RPC-ului): EXACT cheile formular / semnatari / bm_cerute (tablou fără dubluri din listă, sau null = necunoscut),
-- sondaj_proiectant / isc_participa / granularitate (text din listă; necunoscut explicit). Fail-closed.
CREATE FUNCTION public.fn_ctc_pccvi_coloane_valide(p jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
DECLARE r record;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) IS DISTINCT FROM 'object'
     OR (SELECT array_agg(x ORDER BY x COLLATE "C") FROM jsonb_object_keys(p) x)
        IS DISTINCT FROM ARRAY['bm_cerute', 'formular', 'granularitate', 'isc_participa', 'semnatari', 'sondaj_proiectant'] THEN
    RETURN false;
  END IF;
  FOR r IN SELECT * FROM (VALUES ('formular', 'pccvi_formulare'), ('semnatari', 'pccvi_semnatari'), ('bm_cerute', 'bm')) v(k, lista) LOOP
    IF jsonb_typeof(p -> r.k) = 'null' THEN CONTINUE; END IF;
    IF jsonb_typeof(p -> r.k) IS DISTINCT FROM 'array' OR EXISTS (SELECT 1 FROM jsonb_array_elements(p -> r.k) e WHERE jsonb_typeof(e) IS DISTINCT FROM 'string')
       OR NOT public.fn_ctc_pvla_submultime(ARRAY(SELECT jsonb_array_elements_text(p -> r.k)), r.lista) THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN jsonb_typeof(p -> 'sondaj_proiectant') = 'string' AND (p ->> 'sondaj_proiectant') = ANY (public.fn_ctc_pvla_lista('pccvi_da_nu'))
     AND jsonb_typeof(p -> 'isc_participa') = 'string' AND (p ->> 'isc_participa') = ANY (public.fn_ctc_pvla_lista('pccvi_isc'))
     AND jsonb_typeof(p -> 'granularitate') = 'string' AND (p ->> 'granularitate') = ANY (public.fn_ctc_pvla_lista('pccvi_granularitati'));
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pccvi_coloane_valide(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pccvi_coloane_valide(jsonb) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pccvi_coloane_valide(jsonb) IS 'CTC (S4a): coloanele unui rând PCCVI = exact formular / semnatari / bm_cerute (listă fără dubluri sau null = necunoscut) și sondaj_proiectant / isc_participa / granularitate (din liste, necunoscut explicit). 20270131a.';

-- lanțul unei subtraversări după tip + metodă S6 (§2.1, L19): lest + săpătură deschisă → subtr_lest; tub de protecție + săpătură deschisă → subtr_tub;
-- fir curent + săpătură deschisă → fir_curent (pe intervalul ei); orice altceva (foraj orizontal: lanț nemodelat; tip / metodă necunoscute sau în afara
-- listelor S6) → 'necunoscut' (nicio cerință aplicată automat). Scrisă pe listele S6 verificate în $pre$; nu cheamă funcții S6 la rulare.
CREATE FUNCTION public.fn_ctc_pvla_lant_subtraversare(p_tip text, p_metoda text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT CASE
    WHEN p_metoda IS DISTINCT FROM 'sapatura_deschisa' THEN 'necunoscut'
    WHEN p_tip = 'lest' THEN 'subtr_lest'
    WHEN p_tip = 'tub_protectie' THEN 'subtr_tub'
    WHEN p_tip = 'fir_curent' THEN 'fir_curent'
    ELSE 'necunoscut'
  END
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_lant_subtraversare(text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_lant_subtraversare(text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_lant_subtraversare(text, text) IS 'CTC (S4a): lanțul PVLA al unei subtraversări din tipul și metoda S6 (lest / tub de protecție / fir curent + săpătură deschisă); foraj orizontal, necunoscut sau altă valoare = necunoscut (nicio cerință aplicată automat). Singura definiție. 20270131a.';

-- ─── 2. Catalogul profilului (scris DOAR prin migrare; clienții citesc; fără modificări / ștergeri) ──────────────────────────────────────────
CREATE TABLE public.ctc_pvla_faze (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  profil_versiune_id  bigint NOT NULL REFERENCES public.ctc_profil_versiuni(id),
  volum               text NOT NULL CONSTRAINT ctc_pvla_faze_volum_ck CHECK (public.fn_ctc_config_optiuni() -> 'volume' ? volum),
  cod                 text NOT NULL CONSTRAINT ctc_pvla_faze_cod_ck CHECK (cod ~ '^[A-Z][A-Z0-9_]{1,39}$'),
  ordine              integer NOT NULL CONSTRAINT ctc_pvla_faze_ordine_ck CHECK (ordine > 0),
  denumire            text NOT NULL CONSTRAINT ctc_pvla_faze_denumire_ck CHECK (denumire ~ '[^[:space:]]' AND length(denumire) <= 200),
  formular_cerut      text NOT NULL CONSTRAINT ctc_pvla_faze_formular_ck CHECK (formular_cerut = ANY (public.fn_ctc_pvla_lista('formulare'))),
  cod_formular        text NOT NULL CONSTRAINT ctc_pvla_faze_cod_formular_ck CHECK (cod_formular ~ '^[a-z0-9][a-z0-9_-]{1,39}$'),
  roluri_semnatari    text[] NOT NULL CONSTRAINT ctc_pvla_faze_roluri_ck CHECK (public.fn_ctc_pvla_submultime(roluri_semnatari, 'roluri_baza')
                                                                                   AND roluri_semnatari @> public.fn_ctc_pvla_lista('roluri_baza')),
  granularitate       text NOT NULL CONSTRAINT ctc_pvla_faze_granularitate_ck CHECK (granularitate = ANY (public.fn_ctc_pvla_lista('granularitati'))),
  cantitati           text[] NOT NULL CONSTRAINT ctc_pvla_faze_cantitati_ck CHECK (public.fn_ctc_pvla_submultime(cantitati, 'cantitati')),
  bm_cerute           text[] NOT NULL CONSTRAINT ctc_pvla_faze_bm_ck CHECK (public.fn_ctc_pvla_submultime(bm_cerute, 'bm')),
  istoric_doar        boolean NOT NULL DEFAULT false,
  observatii          text CONSTRAINT ctc_pvla_faze_observatii_ck CHECK (observatii IS NULL OR (observatii ~ '[^[:space:]]' AND length(observatii) <= 1000)),
  CONSTRAINT ctc_pvla_faze_bm_formular_ck CHECK ((cardinality(bm_cerute) > 0) = (formular_cerut IN ('pv_bm', 'pvla_bm'))),
  CONSTRAINT ctc_pvla_faze_cod_uq UNIQUE (profil_versiune_id, cod),
  CONSTRAINT ctc_pvla_faze_ordine_uq UNIQUE (profil_versiune_id, ordine)
);
COMMENT ON TABLE public.ctc_pvla_faze IS '[CTC S4a] Catalogul fazelor PVLA pe versiune de profil: codul, formularul cerut de program și codul formularului real, semnatarii de bază, granularitatea, cantitățile cerute, BM-urile cerute, fazele doar istorice. Scriere doar prin migrare. 20270131a.';

CREATE TABLE public.ctc_pvla_lanturi (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  profil_versiune_id  bigint NOT NULL,
  lant                text NOT NULL CONSTRAINT ctc_pvla_lanturi_lant_ck CHECK (lant = ANY (public.fn_ctc_pvla_lista('lanturi'))),
  ordine              integer NOT NULL CONSTRAINT ctc_pvla_lanturi_ordine_ck CHECK (ordine > 0),
  faza_cod            text NOT NULL,
  obiect              text NOT NULL CONSTRAINT ctc_pvla_lanturi_obiect_ck CHECK (obiect = ANY (public.fn_ctc_pvla_lista('obiecte'))),
  succesor_ordine     integer,
  obligativitate      text NOT NULL CONSTRAINT ctc_pvla_lanturi_oblig_ck CHECK (obligativitate = ANY (public.fn_ctc_pvla_lista('obligativitati'))),
  conditie            text CONSTRAINT ctc_pvla_lanturi_conditie_ck CHECK (conditie IS NULL OR public.fn_ctc_pvla_optiuni() -> 'conditii' ? conditie),
  roluri_sondaj       text[] NOT NULL CONSTRAINT ctc_pvla_lanturi_sondaj_ck CHECK (public.fn_ctc_pvla_submultime(roluri_sondaj, 'roluri_sondaj')),
  pccvi_ref           text[] NOT NULL CONSTRAINT ctc_pvla_lanturi_pccvi_ck CHECK (array_position(pccvi_ref, NULL) IS NULL),   -- fără dubluri + ⊆ modelul: $post$
  titlu_model         text NOT NULL CONSTRAINT ctc_pvla_lanturi_titlu_ck CHECK (titlu_model ~ '[^[:space:]]' AND titlu_model !~ '^[[:space:]]|[[:space:]]$'),
  concluzie_model     text NOT NULL CONSTRAINT ctc_pvla_lanturi_concluzie_ck CHECK (concluzie_model ~ '[^[:space:]]' AND concluzie_model !~ '^[[:space:]]|[[:space:]]$'),
  se_poate_model      text NOT NULL CONSTRAINT ctc_pvla_lanturi_se_poate_ck CHECK (se_poate_model ~ '[^[:space:]]' AND se_poate_model !~ '^[[:space:]]|[[:space:]]$'),
  observatii          text CONSTRAINT ctc_pvla_lanturi_observatii_ck CHECK (observatii IS NULL OR (observatii ~ '[^[:space:]]' AND length(observatii) <= 1000)),
  CONSTRAINT ctc_pvla_lanturi_conditie_oblig_ck CHECK ((obligativitate = 'conditionat') = (conditie IS NOT NULL)),
  CONSTRAINT ctc_pvla_lanturi_succesor_ck CHECK (succesor_ordine IS NULL OR succesor_ordine > ordine),
  CONSTRAINT ctc_pvla_lanturi_faza_fk FOREIGN KEY (profil_versiune_id, faza_cod) REFERENCES public.ctc_pvla_faze (profil_versiune_id, cod),
  CONSTRAINT ctc_pvla_lanturi_pas_uq UNIQUE (profil_versiune_id, lant, faza_cod, obiect),
  CONSTRAINT ctc_pvla_lanturi_ordine_uq UNIQUE (profil_versiune_id, lant, ordine),
  CONSTRAINT ctc_pvla_lanturi_succesor_fk FOREIGN KEY (profil_versiune_id, lant, succesor_ordine) REFERENCES public.ctc_pvla_lanturi (profil_versiune_id, lant, ordine)
);
COMMENT ON TABLE public.ctc_pvla_lanturi IS '[CTC S4a] Pașii lanțurilor PVLA pe versiune de profil: lanțul, faza, obiectul verificat (conductă / tub de protecție), ordinea reală și succesorul real, obligativitatea pe lanț (condiția enumerată), „P sondaj”, rândurile PCCVI propuse, textele PROPUSE (titlu / concluzie / „Se poate trece la”, cu câmpuri {…}). Scriere doar prin migrare. 20270131a.';

CREATE TABLE public.ctc_pvla_reguli_implicite (
  profil_versiune_id        bigint PRIMARY KEY REFERENCES public.ctc_profil_versiuni(id),
  montaj_echivalat_lansare  text NOT NULL CONSTRAINT ctc_pvla_reguli_implicite_montaj_ck CHECK (public.fn_ctc_pvla_optiuni() -> 'reguli' -> 'montaj_echivalat_lansare' ? montaj_echivalat_lansare),
  montaj_echivalat_pana_la  date,
  pat_cerut                 text NOT NULL CONSTRAINT ctc_pvla_reguli_implicite_pat_ck CHECK (public.fn_ctc_pvla_optiuni() -> 'reguli' -> 'pat_cerut' ? pat_cerut),
  restante_ciorne           text NOT NULL CONSTRAINT ctc_pvla_reguli_implicite_restante_ck CHECK (public.fn_ctc_pvla_optiuni() -> 'reguli' -> 'restante_ciorne' ? restante_ciorne),
  toleranta_lungime_pct     numeric(5,2) CONSTRAINT ctc_pvla_reguli_implicite_toleranta_ck CHECK (toleranta_lungime_pct IS NULL OR (toleranta_lungime_pct >= 0 AND toleranta_lungime_pct <= 100)),
  anunt_10_zile             text NOT NULL CONSTRAINT ctc_pvla_reguli_implicite_anunt_ck CHECK (public.fn_ctc_pvla_optiuni() -> 'reguli' -> 'anunt_10_zile' ? anunt_10_zile),
  serie_pvla                text NOT NULL CONSTRAINT ctc_pvla_reguli_implicite_serie_ck CHECK (public.fn_ctc_pvla_optiuni() -> 'reguli' -> 'serie_pvla' ? serie_pvla),
  sursa                     text NOT NULL CONSTRAINT ctc_pvla_reguli_implicite_sursa_ck CHECK (sursa ~ '[^[:space:]]' AND length(sursa) <= 500),
  CONSTRAINT ctc_pvla_reguli_implicite_data_ck CHECK ((montaj_echivalat_lansare = 'permis_pana_la') = (montaj_echivalat_pana_la IS NOT NULL))
);
COMMENT ON TABLE public.ctc_pvla_reguli_implicite IS '[CTC S4a] Valorile implicite ale regulilor PVLA pe versiune de profil (deciziile owner-ului din 03.12.2026 pentru profilul Transgaz); o carte NU le primește automat: ecranul le propune, CTC le salvează ca versiune a regulilor cărții. toleranta NULL = necunoscut. Scriere doar prin migrare. 20270131a.';

CREATE TABLE public.ctc_pccvi_model (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  profil_versiune_id  bigint NOT NULL REFERENCES public.ctc_profil_versiuni(id),
  identificator       text NOT NULL CONSTRAINT ctc_pccvi_model_identificator_ck CHECK (identificator ~ '^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,29}$'),
  ordine              integer NOT NULL CONSTRAINT ctc_pccvi_model_ordine_ck CHECK (ordine > 0),
  descriere           text NOT NULL CONSTRAINT ctc_pccvi_model_descriere_ck CHECK (descriere ~ '[^[:space:]]' AND length(descriere) <= 2000),
  tip_cerinta         text NOT NULL CONSTRAINT ctc_pccvi_model_tip_ck CHECK (tip_cerinta = ANY (public.fn_ctc_pccvi_tipuri())),
  faza_determinanta   boolean NOT NULL,
  formular            text[] CONSTRAINT ctc_pccvi_model_formular_ck CHECK (formular IS NULL OR public.fn_ctc_pvla_submultime(formular, 'pccvi_formulare')),
  semnatari           text[] CONSTRAINT ctc_pccvi_model_semnatari_ck CHECK (semnatari IS NULL OR public.fn_ctc_pvla_submultime(semnatari, 'pccvi_semnatari')),
  sondaj_proiectant   text NOT NULL CONSTRAINT ctc_pccvi_model_sondaj_ck CHECK (sondaj_proiectant = ANY (public.fn_ctc_pvla_lista('pccvi_da_nu'))),
  isc_participa       text NOT NULL CONSTRAINT ctc_pccvi_model_isc_ck CHECK (isc_participa = ANY (public.fn_ctc_pvla_lista('pccvi_isc'))),
  granularitate       text NOT NULL CONSTRAINT ctc_pccvi_model_granularitate_ck CHECK (granularitate = ANY (public.fn_ctc_pvla_lista('pccvi_granularitati'))),
  bm_cerute           text[] CONSTRAINT ctc_pccvi_model_bm_ck CHECK (bm_cerute IS NULL OR public.fn_ctc_pvla_submultime(bm_cerute, 'bm')),
  observatii          text CONSTRAINT ctc_pccvi_model_observatii_ck CHECK (observatii IS NULL OR (observatii ~ '[^[:space:]]' AND length(observatii) <= 300)),
  CONSTRAINT ctc_pccvi_model_identificator_uq UNIQUE (profil_versiune_id, identificator),
  CONSTRAINT ctc_pccvi_model_ordine_uq UNIQUE (profil_versiune_id, ordine)
);
COMMENT ON TABLE public.ctc_pccvi_model IS '[CTC S4a] Modelul programului de control pe coloane (PCCVI Lot 1, varianta de execuție aprobată + avizul ISC; doar roluri, fără persoane): propunere pe care CTC o preia în rândurile PCCVI ale cărții (stare extras) și o confirmă. NULL = necunoscut. Scriere doar prin migrare. 20270131a.';

-- ─── 3. Tabelele cărții (scriere doar prin RPC-uri; fără ștergere) ──────────────────────────────────────────────────────────────────────────
CREATE TABLE public.ctc_pvla_intentii (
  cheie      uuid PRIMARY KEY,
  operatie   text NOT NULL CONSTRAINT ctc_pvla_intentii_operatie_ck CHECK (operatie = ANY (public.fn_ctc_pvla_lista('operatii'))),
  amprenta   text NOT NULL CONSTRAINT ctc_pvla_intentii_amprenta_ck CHECK (amprenta ~ '^[0-9a-f]{32}$'),
  rezultat   jsonb,
  proiect_id bigint,
  creat_de   uuid NOT NULL,
  creat_la   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.ctc_pvla_intentii IS '[CTC S4a] Cheile de intenție ale scrierilor S4a (L04 / L05): operația, amprenta cererii, rezultatul și proiectul cărții (scrise o dată, de RPC; citirea cere accesul la proiect). Retry cu aceeași cheie = același rezultat; altă cerere pe aceeași cheie = CT409. 20270131a.';

CREATE TABLE public.ctc_pvla_texte (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id            bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id          bigint NOT NULL,
  profil_versiune_id  bigint NOT NULL REFERENCES public.ctc_profil_versiuni(id),
  lant                text NOT NULL,
  faza_cod            text NOT NULL,
  obiect              text NOT NULL,
  versiune            integer NOT NULL CONSTRAINT ctc_pvla_texte_versiune_ck CHECK (versiune >= 1),
  titlu               text NOT NULL CONSTRAINT ctc_pvla_texte_titlu_ck CHECK (titlu ~ '[^[:space:]]' AND titlu !~ '^[[:space:]]|[[:space:]]$' AND titlu !~ '[[:cntrl:]]' AND length(titlu) <= 500),
  concluzie           text NOT NULL CONSTRAINT ctc_pvla_texte_concluzie_ck CHECK (concluzie ~ '[^[:space:]]' AND concluzie !~ '^[[:space:]]|[[:space:]]$'
                                                                                     AND regexp_replace(concluzie, E'\n', '', 'g') !~ '[[:cntrl:]]' AND length(concluzie) <= 2000),
  se_poate_trece_la   text CONSTRAINT ctc_pvla_texte_se_poate_ck CHECK (se_poate_trece_la IS NULL OR (se_poate_trece_la ~ '[^[:space:]]' AND se_poate_trece_la !~ '^[[:space:]]|[[:space:]]$'
                                                                                                       AND se_poate_trece_la !~ '[[:cntrl:]]' AND length(se_poate_trece_la) <= 300)),
  campuri             text[] NOT NULL,
  stare               text NOT NULL CONSTRAINT ctc_pvla_texte_stare_ck CHECK (stare = ANY (public.fn_ctc_pvla_lista('text_stari'))),
  motiv               text NOT NULL CONSTRAINT ctc_pvla_texte_motiv_ck CHECK (motiv ~ '[^[:space:]]' AND motiv !~ '^[[:space:]]|[[:space:]]$' AND length(motiv) <= 500),
  propus_de           uuid NOT NULL,
  propus_la           timestamptz NOT NULL DEFAULT now(),
  rte_de              uuid,
  rte_la              timestamptz,
  aprobat_de          uuid,
  aprobat_la          timestamptz,
  respins_de          uuid,
  respins_la          timestamptz,
  motiv_respingere    text CONSTRAINT ctc_pvla_texte_motiv_resp_ck CHECK (motiv_respingere IS NULL OR (motiv_respingere ~ '[^[:space:]]' AND motiv_respingere !~ '^[[:space:]]|[[:space:]]$' AND length(motiv_respingere) <= 500)),
  inlocuit_la         timestamptz,
  CONSTRAINT ctc_pvla_texte_pas_fk FOREIGN KEY (profil_versiune_id, lant, faza_cod, obiect) REFERENCES public.ctc_pvla_lanturi (profil_versiune_id, lant, faza_cod, obiect),
  CONSTRAINT ctc_pvla_texte_rte_ck CHECK ((rte_de IS NULL) = (rte_la IS NULL) AND ((rte_de IS NOT NULL) = (stare IN ('aprobat_ctc_rte', 'aprobat', 'inlocuit') OR (stare = 'respins' AND rte_de IS NOT NULL)))),
  CONSTRAINT ctc_pvla_texte_aprobat_ck CHECK ((aprobat_de IS NULL) = (aprobat_la IS NULL) AND ((aprobat_de IS NOT NULL) = (stare IN ('aprobat', 'inlocuit')))),
  CONSTRAINT ctc_pvla_texte_respins_ck CHECK ((respins_de IS NULL) = (respins_la IS NULL) AND ((respins_de IS NOT NULL) = (stare = 'respins')) AND ((motiv_respingere IS NOT NULL) = (stare = 'respins'))),
  CONSTRAINT ctc_pvla_texte_inlocuit_ck CHECK ((inlocuit_la IS NOT NULL) = (stare = 'inlocuit')),
  CONSTRAINT ctc_pvla_texte_versiune_uq UNIQUE (carte_id, lant, faza_cod, obiect, versiune)
);
CREATE UNIQUE INDEX ctc_pvla_texte_aprobat_uq ON public.ctc_pvla_texte (carte_id, lant, faza_cod, obiect) WHERE stare = 'aprobat';
CREATE UNIQUE INDEX ctc_pvla_texte_in_lucru_uq ON public.ctc_pvla_texte (carte_id, lant, faza_cod, obiect) WHERE stare IN ('propus', 'aprobat_ctc_rte');
CREATE INDEX ctc_pvla_texte_carte_ix ON public.ctc_pvla_texte (carte_id, lant, faza_cod, obiect, versiune);
COMMENT ON TABLE public.ctc_pvla_texte IS '[CTC S4a] Textele fixe PVLA ale cărții pe (lanț, fază, obiect), versionate (D12): propus (CTC) → aprobat_ctc_rte (RTE) → aprobat (MP / owner) / respins; o aprobare nouă face versiunea veche inlocuit (doar pentru emiterile următoare). Conținutul unei versiuni nu se schimbă. Scriere doar prin RPC-uri. 20270131a.';

CREATE TABLE public.ctc_pvla_reguli (
  id                        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id                  bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id                bigint NOT NULL,
  versiune                  integer NOT NULL CONSTRAINT ctc_pvla_reguli_versiune_ck CHECK (versiune >= 1),
  stare                     text NOT NULL CONSTRAINT ctc_pvla_reguli_stare_ck CHECK (stare IN ('activa', 'inlocuita')),
  montaj_echivalat_lansare  text NOT NULL CONSTRAINT ctc_pvla_reguli_montaj_ck CHECK (public.fn_ctc_pvla_optiuni() -> 'reguli' -> 'montaj_echivalat_lansare' ? montaj_echivalat_lansare),
  montaj_echivalat_pana_la  date,
  pat_cerut                 text NOT NULL CONSTRAINT ctc_pvla_reguli_pat_ck CHECK (public.fn_ctc_pvla_optiuni() -> 'reguli' -> 'pat_cerut' ? pat_cerut),
  restante_ciorne           text NOT NULL CONSTRAINT ctc_pvla_reguli_restante_ck CHECK (public.fn_ctc_pvla_optiuni() -> 'reguli' -> 'restante_ciorne' ? restante_ciorne),
  toleranta_lungime_pct     numeric(5,2) CONSTRAINT ctc_pvla_reguli_toleranta_ck CHECK (toleranta_lungime_pct IS NULL OR (toleranta_lungime_pct >= 0 AND toleranta_lungime_pct <= 100)),
  anunt_10_zile             text NOT NULL CONSTRAINT ctc_pvla_reguli_anunt_ck CHECK (public.fn_ctc_pvla_optiuni() -> 'reguli' -> 'anunt_10_zile' ? anunt_10_zile),
  serie_pvla                text NOT NULL CONSTRAINT ctc_pvla_reguli_serie_ck CHECK (public.fn_ctc_pvla_optiuni() -> 'reguli' -> 'serie_pvla' ? serie_pvla),
  motiv                     text NOT NULL CONSTRAINT ctc_pvla_reguli_motiv_ck CHECK (motiv ~ '[^[:space:]]' AND motiv !~ '^[[:space:]]|[[:space:]]$' AND length(motiv) <= 500),
  creat_de                  uuid NOT NULL,
  creat_la                  timestamptz NOT NULL DEFAULT now(),
  inlocuita_la              timestamptz,
  CONSTRAINT ctc_pvla_reguli_data_ck CHECK ((montaj_echivalat_lansare = 'permis_pana_la') = (montaj_echivalat_pana_la IS NOT NULL)),
  CONSTRAINT ctc_pvla_reguli_inlocuita_ck CHECK ((stare = 'inlocuita') = (inlocuita_la IS NOT NULL)),
  CONSTRAINT ctc_pvla_reguli_versiune_uq UNIQUE (carte_id, versiune)
);
CREATE UNIQUE INDEX ctc_pvla_reguli_activa_uq ON public.ctc_pvla_reguli (carte_id) WHERE stare = 'activa';
COMMENT ON TABLE public.ctc_pvla_reguli IS '[CTC S4a] Regulile PVLA ale cărții (deciziile owner-ului ca parametri, §2.3 / §4), versionate ca configurația S0a: o versiune activă; schimbarea = versiune nouă cu motiv, cea veche inlocuita; identică = refuz. toleranta NULL = necunoscut. Fără rând = toate necunoscute. 20270131a.';

CREATE TABLE public.ctc_pvla_pccvi (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id            bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id          bigint NOT NULL,
  profil_versiune_id  bigint NOT NULL,
  lant                text NOT NULL,
  faza_cod            text NOT NULL,
  obiect              text NOT NULL,
  pccvi_rand_id       bigint NOT NULL REFERENCES public.ctc_pccvi_randuri(id),
  stare               text NOT NULL CONSTRAINT ctc_pvla_pccvi_stare_ck CHECK (stare IN ('activa', 'retrasa')),
  creat_de            uuid NOT NULL,
  creat_la            timestamptz NOT NULL DEFAULT now(),
  retrasa_de          uuid,
  retrasa_la          timestamptz,
  motiv_retragere     text CONSTRAINT ctc_pvla_pccvi_motiv_ck CHECK (motiv_retragere IS NULL OR (motiv_retragere ~ '[^[:space:]]' AND motiv_retragere !~ '^[[:space:]]|[[:space:]]$' AND length(motiv_retragere) <= 500)),
  CONSTRAINT ctc_pvla_pccvi_pas_fk FOREIGN KEY (profil_versiune_id, lant, faza_cod, obiect) REFERENCES public.ctc_pvla_lanturi (profil_versiune_id, lant, faza_cod, obiect),
  CONSTRAINT ctc_pvla_pccvi_retrasa_ck CHECK ((stare = 'retrasa') = (retrasa_de IS NOT NULL AND retrasa_la IS NOT NULL AND motiv_retragere IS NOT NULL)
                                             AND (stare = 'retrasa' OR (retrasa_de IS NULL AND retrasa_la IS NULL AND motiv_retragere IS NULL)))
);
CREATE UNIQUE INDEX ctc_pvla_pccvi_activa_uq ON public.ctc_pvla_pccvi (carte_id, lant, faza_cod, obiect, pccvi_rand_id) WHERE stare = 'activa';
CREATE INDEX ctc_pvla_pccvi_carte_ix ON public.ctc_pvla_pccvi (carte_id, id);
COMMENT ON TABLE public.ctc_pvla_pccvi IS '[CTC S4a] Legătura confirmată de CTC dintre un pas de lanț PVLA (lanț, fază, obiect) și un rând PCCVI al cărții (numerele de ordine diferă între programe); retragere cu motiv, fără ștergere. Scriere doar prin RPC-uri. 20270131a.';

CREATE TABLE public.ctc_pccvi_coloane (
  rand_id            bigint PRIMARY KEY REFERENCES public.ctc_pccvi_randuri(id),
  carte_id           bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id         bigint NOT NULL,
  formular           text[] CONSTRAINT ctc_pccvi_coloane_formular_ck CHECK (formular IS NULL OR public.fn_ctc_pvla_submultime(formular, 'pccvi_formulare')),
  semnatari          text[] CONSTRAINT ctc_pccvi_coloane_semnatari_ck CHECK (semnatari IS NULL OR public.fn_ctc_pvla_submultime(semnatari, 'pccvi_semnatari')),
  sondaj_proiectant  text NOT NULL CONSTRAINT ctc_pccvi_coloane_sondaj_ck CHECK (sondaj_proiectant = ANY (public.fn_ctc_pvla_lista('pccvi_da_nu'))),
  isc_participa      text NOT NULL CONSTRAINT ctc_pccvi_coloane_isc_ck CHECK (isc_participa = ANY (public.fn_ctc_pvla_lista('pccvi_isc'))),
  granularitate      text NOT NULL CONSTRAINT ctc_pccvi_coloane_granularitate_ck CHECK (granularitate = ANY (public.fn_ctc_pvla_lista('pccvi_granularitati'))),
  bm_cerute          text[] CONSTRAINT ctc_pccvi_coloane_bm_ck CHECK (bm_cerute IS NULL OR public.fn_ctc_pvla_submultime(bm_cerute, 'bm')),
  versiune           integer NOT NULL CONSTRAINT ctc_pccvi_coloane_versiune_ck CHECK (versiune >= 1),
  actualizat_de      uuid NOT NULL,
  actualizat_la      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ctc_pccvi_coloane_carte_ix ON public.ctc_pccvi_coloane (carte_id, rand_id);
COMMENT ON TABLE public.ctc_pccvi_coloane IS '[CTC S4a] Programul de control pe coloane (decizia 5a): pe un rând PCCVI al cărții — formularul cerut, semnatarii (B / E / P / PS / I), „sondaj P”, „ISC participă”, granularitatea, BM-urile; NULL / necunoscut explicit. Intră în amprenta confirmării PCCVI (fn_ctc_pccvi_amprenta). Versionat (CAS). Scriere doar prin RPC. 20270131a.';

-- ─── 4. Gărzile (L07 / L08 / L20): proveniența din auth.uid(), proiectul din carte, identitatea înghețată, tranzițiile din tabel, fără ștergeri ─
-- textele: INSERT = propus, versiunea următoare, proveniența din auth.uid(), proiectul din carte, câmpurile {…} calculate de server; UPDATE = doar
-- tranziția stării (din tabelul tranzițiilor), cu ștampila pasului din auth.uid(); conținutul (titlu / concluzie / se poate / motiv / identitatea) înghețat.
CREATE FUNCTION public.fn_ctc_pvla_text_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: textele PVLA se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = NEW.carte_id;
    IF v_proiect IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu există sau nu e legată de un proiect' USING ERRCODE = '23514'; END IF;
    IF NEW.stare <> 'propus' OR NEW.rte_de IS NOT NULL OR NEW.rte_la IS NOT NULL OR NEW.aprobat_de IS NOT NULL OR NEW.aprobat_la IS NOT NULL
       OR NEW.respins_de IS NOT NULL OR NEW.respins_la IS NOT NULL OR NEW.motiv_respingere IS NOT NULL OR NEW.inlocuit_la IS NOT NULL THEN
      RAISE EXCEPTION 'ctc: un text nou e doar propus' USING ERRCODE = '23514';
    END IF;
    NEW.proiect_id := v_proiect; NEW.propus_de := auth.uid(); NEW.propus_la := now();
    NEW.campuri := coalesce(public.fn_ctc_pvla_text_campuri(NEW.titlu || ' ' || NEW.concluzie || ' ' || coalesce(NEW.se_poate_trece_la, '')), ARRAY[]::text[]);
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) - 'stare' - 'rte_de' - 'rte_la' - 'aprobat_de' - 'aprobat_la' - 'respins_de' - 'respins_la' - 'motiv_respingere' - 'inlocuit_la'
     IS DISTINCT FROM to_jsonb(OLD) - 'stare' - 'rte_de' - 'rte_la' - 'aprobat_de' - 'aprobat_la' - 'respins_de' - 'respins_la' - 'motiv_respingere' - 'inlocuit_la' THEN
    RAISE EXCEPTION 'ctc: conținutul unei versiuni de text nu se schimbă (schimbarea = versiune nouă propusă)' USING ERRCODE = '23514';
  END IF;
  IF NOT public.fn_ctc_pvla_text_tranzitie(OLD.stare, NEW.stare) THEN
    RAISE EXCEPTION 'ctc: tranziția % → % a textului nu e permisă', OLD.stare, NEW.stare USING ERRCODE = '23514';
  END IF;
  -- ștampilele pașilor anteriori rămân; pasul curent primește contul și ora serverului
  IF NEW.rte_de IS DISTINCT FROM OLD.rte_de AND OLD.rte_de IS NOT NULL OR NEW.aprobat_de IS DISTINCT FROM OLD.aprobat_de AND OLD.aprobat_de IS NOT NULL THEN
    RAISE EXCEPTION 'ctc: ștampilele pașilor deja făcuți nu se schimbă' USING ERRCODE = '23514';
  END IF;
  NEW.rte_la := OLD.rte_la; NEW.aprobat_la := OLD.aprobat_la; NEW.respins_de := NULL; NEW.respins_la := NULL; NEW.inlocuit_la := NULL;
  IF NEW.stare = 'aprobat_ctc_rte' THEN
    NEW.rte_de := auth.uid(); NEW.rte_la := now(); NEW.motiv_respingere := NULL;
  ELSIF NEW.stare = 'aprobat' THEN
    NEW.rte_de := OLD.rte_de; NEW.aprobat_de := auth.uid(); NEW.aprobat_la := now(); NEW.motiv_respingere := NULL;
  ELSIF NEW.stare = 'respins' THEN
    NEW.rte_de := OLD.rte_de; NEW.aprobat_de := OLD.aprobat_de; NEW.respins_de := auth.uid(); NEW.respins_la := now();
  ELSIF NEW.stare = 'inlocuit' THEN
    NEW.rte_de := OLD.rte_de; NEW.aprobat_de := OLD.aprobat_de; NEW.motiv_respingere := NULL; NEW.inlocuit_la := now();
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_text_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_text_garda() IS 'CTC (trigger S4a): textele PVLA — un text nou e propus, proveniența și proiectul din server, câmpurile {…} calculate; apoi doar tranzițiile din tabel, cu ștampila pasului din auth.uid(); conținutul înghețat. 20270131a.';
CREATE TRIGGER trg_ctc_pvla_text_garda BEFORE INSERT OR UPDATE ON public.ctc_pvla_texte FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_text_garda();

-- regulile: INSERT = activă, proveniența și proiectul din server; UPDATE = doar activa → inlocuita (o dată), restul înghețat (ca S0a)
CREATE FUNCTION public.fn_ctc_pvla_reguli_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: regulile PVLA se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = NEW.carte_id;
    IF v_proiect IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu există sau nu e legată de un proiect' USING ERRCODE = '23514'; END IF;
    IF NEW.stare <> 'activa' OR NEW.inlocuita_la IS NOT NULL THEN
      RAISE EXCEPTION 'ctc: o versiune nouă a regulilor e activă' USING ERRCODE = '23514';
    END IF;
    NEW.proiect_id := v_proiect; NEW.creat_de := auth.uid(); NEW.creat_la := now();
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) - 'stare' - 'inlocuita_la' IS DISTINCT FROM to_jsonb(OLD) - 'stare' - 'inlocuita_la' OR NOT (OLD.stare = 'activa' AND NEW.stare = 'inlocuita') THEN
    RAISE EXCEPTION 'ctc: regulile nu se modifică (schimbarea = versiune nouă); versiunea activă devine doar înlocuită' USING ERRCODE = '23514';
  END IF;
  NEW.inlocuita_la := now();
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_reguli_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_reguli_garda() IS 'CTC (trigger S4a): regulile PVLA — proveniența și proiectul din server; imuabile în afara trecerii activa → inlocuita. 20270131a.';
CREATE TRIGGER trg_ctc_pvla_reguli_garda BEFORE INSERT OR UPDATE ON public.ctc_pvla_reguli FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reguli_garda();

-- legăturile fază → rând PCCVI: INSERT = activă, rândul PCCVI al ACELEIAȘI cărți; UPDATE = doar retragerea (o dată, cu motiv), restul înghețat
CREATE FUNCTION public.fn_ctc_pvla_pccvi_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: legăturile PVLA – PCCVI se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = NEW.carte_id;
    IF v_proiect IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu există sau nu e legată de un proiect' USING ERRCODE = '23514'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.ctc_pccvi_randuri r WHERE r.id = NEW.pccvi_rand_id AND r.carte_id = NEW.carte_id) THEN
      RAISE EXCEPTION 'ctc: rândul PCCVI nu e al acestei cărți' USING ERRCODE = '23514';
    END IF;
    IF NEW.stare <> 'activa' OR NEW.retrasa_de IS NOT NULL OR NEW.retrasa_la IS NOT NULL OR NEW.motiv_retragere IS NOT NULL THEN
      RAISE EXCEPTION 'ctc: o legătură nouă e activă' USING ERRCODE = '23514';
    END IF;
    NEW.proiect_id := v_proiect; NEW.creat_de := auth.uid(); NEW.creat_la := now();
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) - 'stare' - 'retrasa_de' - 'retrasa_la' - 'motiv_retragere' IS DISTINCT FROM to_jsonb(OLD) - 'stare' - 'retrasa_de' - 'retrasa_la' - 'motiv_retragere'
     OR NOT (OLD.stare = 'activa' AND NEW.stare = 'retrasa') THEN
    RAISE EXCEPTION 'ctc: o legătură se retrage o singură dată, fără alte schimbări' USING ERRCODE = '23514';
  END IF;
  NEW.retrasa_de := auth.uid(); NEW.retrasa_la := now();
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_pccvi_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_pccvi_garda() IS 'CTC (trigger S4a): legăturile fază → rând PCCVI — rândul aceleiași cărți, proveniența și proiectul din server; doar retragerea o dată, cu motiv. 20270131a.';
CREATE TRIGGER trg_ctc_pvla_pccvi_garda BEFORE INSERT OR UPDATE ON public.ctc_pvla_pccvi FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_pccvi_garda();

-- coloanele PCCVI: cartea = cartea rândului și proiectul = proiectul cărții (scrise de server, înghețate), versiunea 1 la inserare / + 1 la fiecare
-- schimbare, proveniența din auth.uid()
CREATE FUNCTION public.fn_ctc_pccvi_coloane_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_proiect bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: coloanele PCCVI se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  SELECT r.carte_id INTO v_carte FROM public.ctc_pccvi_randuri r WHERE r.id = NEW.rand_id;
  IF v_carte IS NULL THEN RAISE EXCEPTION 'ctc: rândul PCCVI nu există' USING ERRCODE = '23514'; END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte;
    IF v_proiect IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu e legată de un proiect' USING ERRCODE = '23514'; END IF;
    NEW.versiune := 1; NEW.proiect_id := v_proiect;
  ELSE
    IF NEW.rand_id <> OLD.rand_id OR NEW.carte_id <> OLD.carte_id OR NEW.proiect_id IS DISTINCT FROM OLD.proiect_id THEN
      RAISE EXCEPTION 'ctc: coloanele rămân pe rândul, cartea și proiectul lor' USING ERRCODE = '23514';
    END IF;
    IF NEW.versiune IS DISTINCT FROM OLD.versiune + 1 THEN
      RAISE EXCEPTION 'ctc: o schimbare a coloanelor crește versiunea cu 1' USING ERRCODE = '23514';
    END IF;
  END IF;
  NEW.carte_id := v_carte; NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pccvi_coloane_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pccvi_coloane_garda() IS 'CTC (trigger S4a): coloanele PCCVI — cartea din rând și proiectul din carte (înghețate), versiunea 1 / + 1, proveniența din auth.uid(). 20270131a.';
CREATE TRIGGER trg_ctc_pccvi_coloane_garda BEFORE INSERT OR UPDATE ON public.ctc_pccvi_coloane FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pccvi_coloane_garda();

CREATE FUNCTION public.fn_ctc_pvla_intentie_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: cheile de intenție se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now(); NEW.rezultat := NULL; NEW.proiect_id := NULL;
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) - 'rezultat' - 'proiect_id' IS DISTINCT FROM to_jsonb(OLD) - 'rezultat' - 'proiect_id' OR OLD.rezultat IS NOT NULL OR NEW.rezultat IS NULL
     OR OLD.proiect_id IS NOT NULL OR NEW.proiect_id IS NULL OR OLD.creat_de <> auth.uid() THEN
    RAISE EXCEPTION 'ctc: o cheie de intenție primește rezultatul și proiectul o singură dată' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_intentie_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_intentie_garda() IS 'CTC (trigger S4a): cheile de intenție — proveniența din auth.uid(); singura schimbare = rezultatul + proiectul, o dată. 20270131a.';
CREATE TRIGGER trg_ctc_pvla_intentie_garda BEFORE INSERT OR UPDATE ON public.ctc_pvla_intentii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_intentie_garda();

CREATE FUNCTION public.fn_ctc_pvla_refuz_stergere() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  RAISE EXCEPTION 'ctc: % nu se șterge și nu se rescrie (catalogul se schimbă prin migrare; datele cărții se retrag / se înlocuiesc cu versiune nouă)', TG_TABLE_NAME USING ERRCODE = '23514';
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_refuz_stergere() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_refuz_stergere() IS 'CTC (trigger S4a): refuză DELETE / TRUNCATE pe tabelele S4a și UPDATE pe catalog. 20270131a.';
CREATE TRIGGER trg_ctc_pvla_faze_fara_modificare BEFORE UPDATE OR DELETE ON public.ctc_pvla_faze FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_faze_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_faze FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_lanturi_fara_modificare BEFORE UPDATE OR DELETE ON public.ctc_pvla_lanturi FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_lanturi_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_lanturi FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reguli_implicite_fara_modificare BEFORE UPDATE OR DELETE ON public.ctc_pvla_reguli_implicite FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reguli_implicite_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_reguli_implicite FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pccvi_model_fara_modificare BEFORE UPDATE OR DELETE ON public.ctc_pccvi_model FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pccvi_model_fara_truncate BEFORE TRUNCATE ON public.ctc_pccvi_model FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_texte_fara_stergere BEFORE DELETE ON public.ctc_pvla_texte FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_texte_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_texte FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reguli_fara_stergere BEFORE DELETE ON public.ctc_pvla_reguli FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reguli_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_reguli FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_pccvi_fara_stergere BEFORE DELETE ON public.ctc_pvla_pccvi FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_pccvi_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_pccvi FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pccvi_coloane_fara_stergere BEFORE DELETE ON public.ctc_pccvi_coloane FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pccvi_coloane_fara_truncate BEFORE TRUNCATE ON public.ctc_pccvi_coloane FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_intentii_fara_stergere BEFORE DELETE ON public.ctc_pvla_intentii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_intentii_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_intentii FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_refuz_stergere();

-- ─── 5. RLS + drepturi: clienții doar citesc; anon / service_role nimic; scrierile doar prin RPC-uri ─────────────────────────────────────────
ALTER TABLE public.ctc_pvla_faze ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pvla_lanturi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pvla_reguli_implicite ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pccvi_model ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pvla_intentii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pvla_texte ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pvla_reguli ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pvla_pccvi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pccvi_coloane ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ctc_pvla_faze, public.ctc_pvla_lanturi, public.ctc_pvla_reguli_implicite, public.ctc_pccvi_model, public.ctc_pvla_intentii,
  public.ctc_pvla_texte, public.ctc_pvla_reguli, public.ctc_pvla_pccvi, public.ctc_pccvi_coloane FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.ctc_pvla_faze_id_seq, public.ctc_pvla_lanturi_id_seq, public.ctc_pccvi_model_id_seq, public.ctc_pvla_texte_id_seq,
  public.ctc_pvla_reguli_id_seq, public.ctc_pvla_pccvi_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.ctc_pvla_faze, public.ctc_pvla_lanturi, public.ctc_pvla_reguli_implicite, public.ctc_pccvi_model, public.ctc_pvla_intentii,
  public.ctc_pvla_texte, public.ctc_pvla_reguli, public.ctc_pvla_pccvi, public.ctc_pccvi_coloane TO authenticated;
CREATE POLICY ctc_pvla_faze_select ON public.ctc_pvla_faze FOR SELECT TO authenticated USING (public.fn_ctc_drept(false));
CREATE POLICY ctc_pvla_lanturi_select ON public.ctc_pvla_lanturi FOR SELECT TO authenticated USING (public.fn_ctc_drept(false));
CREATE POLICY ctc_pvla_reguli_implicite_select ON public.ctc_pvla_reguli_implicite FOR SELECT TO authenticated USING (public.fn_ctc_drept(false));
CREATE POLICY ctc_pccvi_model_select ON public.ctc_pccvi_model FOR SELECT TO authenticated USING (public.fn_ctc_drept(false));
-- cheile proprii (L05: după un răspuns necunoscut ecranul își caută cheia în jurnal), doar cu dreptul CTC și accesul de AZI la proiectul cărții (review r6)
CREATE POLICY ctc_pvla_intentii_select ON public.ctc_pvla_intentii FOR SELECT TO authenticated
  USING (creat_de = auth.uid() AND public.fn_ctc_drept(false) AND public.fn_executie_proiect_permis(proiect_id, false));
CREATE POLICY ctc_pvla_texte_select ON public.ctc_pvla_texte FOR SELECT TO authenticated
  USING (public.fn_ctc_carte_drept(carte_id, false) AND public.fn_executie_proiect_permis(proiect_id, false));
CREATE POLICY ctc_pvla_reguli_select ON public.ctc_pvla_reguli FOR SELECT TO authenticated
  USING (public.fn_ctc_carte_drept(carte_id, false) AND public.fn_executie_proiect_permis(proiect_id, false));
CREATE POLICY ctc_pvla_pccvi_select ON public.ctc_pvla_pccvi FOR SELECT TO authenticated
  USING (public.fn_ctc_carte_drept(carte_id, false) AND public.fn_executie_proiect_permis(proiect_id, false));
-- ca textele / regulile / legăturile: dreptul pe carte ȘI accesul la proiect (review r5). Amprenta (INVOKER) e aceeași pentru orice cont cu acces la
-- proiect (singurii care pot confirma); un cont fără acces la proiect nu vede coloanele.
CREATE POLICY ctc_pccvi_coloane_select ON public.ctc_pccvi_coloane FOR SELECT TO authenticated
  USING (public.fn_ctc_carte_drept(carte_id, false) AND public.fn_executie_proiect_permis(proiect_id, false));

-- ─── 6. Uneltele interne (EXECUTE doar proprietarul; le cheamă RPC-urile DEFINER) ──────────────────────────────────────────────────────────
-- cheia intenției (L04): revendicare atomică ÎNAINTEA oricărui alt pas; NULL = cerere nouă, altfel rezultatul deja scris; altă cerere pe cheie = CT409
CREATE FUNCTION public.fn_ctc_pvla_intentie(p_cheie uuid, p_operatie text, p_amprenta text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_n integer; v_i public.ctc_pvla_intentii%ROWTYPE;
BEGIN
  IF p_cheie IS NULL THEN
    RAISE EXCEPTION 'ctc: lipsește cheia de intenție (UUID per acțiune, refolosită la reîncercare)' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.ctc_pvla_intentii (cheie, operatie, amprenta, creat_de) VALUES (p_cheie, p_operatie, p_amprenta, auth.uid())
  ON CONFLICT (cheie) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 1 THEN RETURN NULL; END IF;
  SELECT i.* INTO v_i FROM public.ctc_pvla_intentii i WHERE i.cheie = p_cheie;
  IF v_i.creat_de IS DISTINCT FROM auth.uid() OR v_i.operatie IS DISTINCT FROM p_operatie OR v_i.amprenta IS DISTINCT FROM p_amprenta OR v_i.rezultat IS NULL THEN
    RAISE EXCEPTION 'ctc: cheia de intenție a fost folosită pentru altă cerere; apelul acesta nu a executat nimic' USING ERRCODE = 'CT409';
  END IF;
  RETURN v_i.rezultat;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_intentie(uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_intentie(uuid, text, text) IS 'CTC (intern S4a): revendicarea cheii de intenție (L04); NULL = cerere nouă, altfel rezultatul deja scris; altă cerere pe aceeași cheie = CT409. 20270131a.';

-- contul curent e titular SIGUR al rolului (ctc / rte) pe proiect, la ziua de business (S9a fn_ctc_titulari_interne + profiles.employee_id; L19)
CREATE FUNCTION public.fn_ctc_pvla_titular(p_proiect bigint, p_rol text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT coalesce(auth.uid() IS NOT NULL AND p_proiect IS NOT NULL AND p_rol IN ('ctc', 'rte')
    AND EXISTS (SELECT 1 FROM public.profiles p JOIN public.fn_ctc_titulari_interne(p_proiect, p_rol, public._hr_azi()) t ON t.employee_id::bigint = p.employee_id::bigint
                 WHERE p.id = auth.uid() AND p.employee_id IS NOT NULL AND t.perioada_sigura), false)
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_titular(bigint, text) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_titular(bigint, text) IS 'CTC (intern S4a): contul curent e titular sigur al rolului ctc / rte pe proiect la ziua de business (fn_ctc_titulari_interne, S9a). 20270131a.';

-- problema unui text față de catalog (NULL = în regulă): pasul (lanț, fază, obiect) există în versiunea de profil; câmpurile {…} = forma exactă și doar
-- câmpurile comune + cantitățile fazei. O SINGURĂ definiție: RPC-ul de propunere și postcondiția textelor modelului.
CREATE FUNCTION public.fn_ctc_pvla_text_problema(p_profil_versiune bigint, p_lant text, p_faza text, p_obiect text, p_titlu text, p_concluzie text, p_se_poate text)
RETURNS text
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $f$
DECLARE v_cant text[]; v_c text[];
BEGIN
  SELECT f.cantitati INTO v_cant FROM public.ctc_pvla_lanturi l JOIN public.ctc_pvla_faze f ON f.profil_versiune_id = l.profil_versiune_id AND f.cod = l.faza_cod
   WHERE l.profil_versiune_id = p_profil_versiune AND l.lant = p_lant AND l.faza_cod = p_faza AND l.obiect = p_obiect;
  IF NOT FOUND THEN RETURN 'pasul (lanț, fază, obiect) nu e în catalogul profilului cărții'; END IF;
  IF public.fn_ctc_pvla_text_campuri(p_titlu) IS NULL OR public.fn_ctc_pvla_text_campuri(p_concluzie) IS NULL OR public.fn_ctc_pvla_text_campuri(p_se_poate) IS NULL THEN
    RETURN 'acolade în afara formei {camp}';
  END IF;
  v_c := public.fn_ctc_pvla_text_campuri(p_titlu) || public.fn_ctc_pvla_text_campuri(p_concluzie) || public.fn_ctc_pvla_text_campuri(p_se_poate);
  IF NOT (v_c <@ (public.fn_ctc_pvla_lista('campuri_comune') || v_cant)) THEN
    RETURN 'câmpuri necunoscute pentru această fază: ' || array_to_string(ARRAY(SELECT DISTINCT x FROM unnest(v_c) x
                                                                                WHERE NOT (x = ANY (public.fn_ctc_pvla_lista('campuri_comune') || v_cant)) ORDER BY 1), ', ');
  END IF;
  RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_text_problema(bigint, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_text_problema(bigint, text, text, text, text, text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_text_problema(bigint, text, text, text, text, text, text) IS 'CTC (S4a): problema unui text față de catalog (NULL = în regulă): pasul există, câmpurile {…} au forma exactă și sunt doar câmpurile comune + cantitățile fazei. Singura definiție (RPC + postcondiția modelelor; ecranul o cheamă pentru previzualizare). 20270131a.';

-- ─── 7. RPC-urile (SECURITY DEFINER, proprietar postgres). Ordinea lock-urilor (L06), aceeași pe toate: cheia intenției → ctc_carti FOR UPDATE
--     (ca RPC-urile PCCVI S0a) → configurația activă FOR SHARE → rândurile țintă ORDER BY id FOR UPDATE. Dreptul se reverifică DUPĂ lock-ul cărții,
--     pe proiectul recitit; refuzul anulează și cheia (aceeași tranzacție). Fără drept / carte inexistentă = același 42501 (fără oracol). ─────────
--     ÎNCADRARE (r10 P1): în fn_ctc_pvla_text_propune / _text_decide / _reguli_noua / _pccvi_leaga / _pccvi_retrage / _pccvi_preia_model, de după
--     verificarea de la început până la rezultat, orice eroare trece prin handlerul care reverifică dreptul + accesul (altfel 42501 generic); FINAL
--     = aceeași reverificare înaintea rezultatului.
-- rolurile contului pe carte (ecranul arată butoanele după ele; L19: flag calculat de server)
CREATE FUNCTION public.fn_ctc_pvla_rolurile_mele(p_carte bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, false) THEN
    RAISE EXCEPTION 'ctc: catalogul PVLA cere acces la modulul CTC și la proiect' USING ERRCODE = '42501';
  END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte;
  IF v_proiect IS NOT NULL AND NOT public.fn_executie_proiect_permis(v_proiect, false) THEN
    RAISE EXCEPTION 'ctc: catalogul PVLA cere acces la modulul CTC și la proiect' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('proiect', v_proiect IS NOT NULL,
    'scriere', v_proiect IS NOT NULL AND public.fn_ctc_carte_drept(p_carte, true),
    'ctc', v_proiect IS NOT NULL AND public.fn_ctc_carte_drept(p_carte, true) AND public.fn_ctc_pvla_titular(v_proiect, 'ctc'),
    'rte', v_proiect IS NOT NULL AND public.fn_ctc_pvla_titular(v_proiect, 'rte'),
    'mp', v_proiect IS NOT NULL AND public.fn_sud_drept(v_proiect, 'scriere'));
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_rolurile_mele(bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_rolurile_mele(bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_rolurile_mele(bigint) IS 'CTC (S4a): rolurile contului pe carte pentru catalogul PVLA — scriere CTC, CTC titular (propune textele), RTE titular (confirmă), MP / owner (aprobă). Aceleași reguli ca RPC-urile. Fără drept = 42501. 20270131a.';

-- text nou PROPUS (CTC titular): versiunea următoare pe (lanț, fază, obiect); NULL la „Se poate trece la” = cerut explicit fără acest rând; motiv obligatoriu.
-- O versiune deja în lucru (propus / aprobat_ctc_rte) pe aceeași cheie = 23505 (se decide întâi). Câmpurile {…} validate față de catalog (22023).
CREATE FUNCTION public.fn_ctc_pvla_text_propune(p_cheie uuid, p_carte bigint, p_lant text, p_faza text, p_obiect text, p_titlu text, p_concluzie text,
  p_se_poate text, p_motiv text)
RETURNS public.ctc_pvla_texte
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez jsonb; v_proiect bigint; v_pv bigint; v_t public.ctc_pvla_texte%ROWTYPE; v_ver integer; v_problema text; v_m jsonb := public.fn_ctc_pvla_optiuni() -> 'text_max';
  v_titlu text := regexp_replace(coalesce(p_titlu, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_concl text := regexp_replace(coalesce(p_concluzie, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_se text := nullif(regexp_replace(coalesce(p_se_poate, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_motiv text := regexp_replace(coalesce(p_motiv, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: textele PVLA cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- accesul la proiectul cărții ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, reîncercarea): proiect inaccesibil = același 42501 ca o carte
  -- inexistentă (fără oracol; review r1 P1 / r2 P2). Se reverifică după lock-ul cărții.
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: textele PVLA cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> ÎNCADRARE fn_ctc_pvla_text_propune (review r10 P1; aceeași clasă ca 20270130b r6): de aici până la rezultat, ORICE eroare — validări, cheia de intenție (CT409
  --     după așteptarea unei cereri necomise), starea / versiunea după lock, „deja …”, indexul unic, lock — trece prin handlerul de la final.
  BEGIN
  IF v_titlu = '' OR v_concl = '' OR v_motiv = '' OR length(v_titlu) > (v_m ->> 'titlu')::int OR length(v_concl) > (v_m ->> 'concluzie')::int
     OR length(v_se) > (v_m ->> 'se_poate_trece_la')::int OR length(v_motiv) > (v_m ->> 'motiv')::int
     OR v_titlu ~ '[[:cntrl:]]' OR coalesce(v_se, '') ~ '[[:cntrl:]]' OR regexp_replace(v_concl, E'\n', '', 'g') ~ '[[:cntrl:]]' OR v_motiv ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'ctc: titlul (max. 500), concluzia (max. 2000) și motivul (max. 500) sunt obligatorii; „Se poate trece la” max. 300; fără caractere de control (rând nou doar în concluzie)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_pvla_intentie(p_cheie, 'text_propune', md5(jsonb_build_array(p_carte, p_lant, p_faza, p_obiect, v_titlu, v_concl, v_se, v_motiv)::text));
  IF v_rez IS NOT NULL THEN
    -- reîncercare: dreptul pe carte (modulul CTC, nivelul RPC-ului) și accesul la proiect REVERIFICATE după revendicarea cheii (cheia poate fi așteptată
    -- cât cererea originală e necomisă, iar dreptul retras între timp); fără drept = 42501, rezultatul vechi nu se întoarce (review r3 / r4 P1)
    IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false)
       OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: textele PVLA cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    SELECT t.* INTO v_t FROM public.ctc_pvla_texte t WHERE t.id = (v_rez ->> 'id')::bigint; RETURN v_t;
  END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte FOR UPDATE;
  IF v_proiect IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu e legată de un proiect din Execuție' USING ERRCODE = '23514'; END IF;
  IF NOT public.fn_executie_proiect_permis(v_proiect, false) OR NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: textele PVLA cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF NOT public.fn_ctc_pvla_titular(v_proiect, 'ctc') THEN
    RAISE EXCEPTION 'ctc: textele PVLA le propune responsabilul CTC titular (D12)' USING ERRCODE = '42501';
  END IF;
  SELECT k.profil_versiune_id INTO v_pv FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa' FOR SHARE;
  IF v_pv IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu are configurație activă (Schelet carte)' USING ERRCODE = '23514'; END IF;
  v_problema := public.fn_ctc_pvla_text_problema(v_pv, p_lant, p_faza, p_obiect, v_titlu, v_concl, v_se);
  IF v_problema IS NOT NULL THEN RAISE EXCEPTION 'ctc: textul nu se potrivește catalogului: %', v_problema USING ERRCODE = '22023'; END IF;
  PERFORM 1 FROM public.ctc_pvla_texte t WHERE t.carte_id = p_carte AND t.lant = p_lant AND t.faza_cod = p_faza AND t.obiect = p_obiect ORDER BY t.id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.ctc_pvla_texte t WHERE t.carte_id = p_carte AND t.lant = p_lant AND t.faza_cod = p_faza AND t.obiect = p_obiect
               AND t.stare IN ('propus', 'aprobat_ctc_rte')) THEN
    RAISE EXCEPTION 'ctc: există deja o versiune în lucru pentru acest text; se aprobă sau se respinge întâi' USING ERRCODE = '23505';
  END IF;
  SELECT coalesce(max(t.versiune), 0) + 1 INTO v_ver FROM public.ctc_pvla_texte t WHERE t.carte_id = p_carte AND t.lant = p_lant AND t.faza_cod = p_faza AND t.obiect = p_obiect;
  INSERT INTO public.ctc_pvla_texte (carte_id, proiect_id, profil_versiune_id, lant, faza_cod, obiect, versiune, titlu, concluzie, se_poate_trece_la, campuri, stare, motiv, propus_de)
  VALUES (p_carte, v_proiect, v_pv, p_lant, p_faza, p_obiect, v_ver, v_titlu, v_concl, v_se, ARRAY[]::text[], 'propus', v_motiv, auth.uid())
  RETURNING * INTO v_t;
  UPDATE public.ctc_pvla_intentii i SET rezultat = jsonb_build_object('id', v_t.id), proiect_id = v_proiect WHERE i.cheie = p_cheie;
  -- FINAL fn_ctc_pvla_text_propune: înaintea rezultatului, după toate lock-urile și scrierile, dreptul pe carte și accesul REVERIFICATE (retrase oricând în
  --     timpul cererii = 42501, totul anulat, inclusiv cheia)
  IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false)
     OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: textele PVLA cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  RETURN v_t;
  -- ÎNCADRARE fn_ctc_pvla_text_propune, handlerul: o eroare de după verificarea de la început se întoarce doar dacă dreptul pe carte și accesul la proiect
  --     sunt ÎNCĂ valabile în momentul erorii; altfel 42501 generic, fără nicio informație despre stare (scrierile blocului sunt deja anulate)
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false)
       OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: textele PVLA cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_text_propune
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_text_propune(uuid, bigint, text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_text_propune(uuid, bigint, text, text, text, text, text, text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_text_propune(uuid, bigint, text, text, text, text, text, text, text) IS 'CTC (S4a): versiune nouă propusă a unui text PVLA (CTC titular, D12), validată față de catalog; o versiune deja în lucru = 23505; fără drept / alt rol = 42501. 20270131a.';

-- decizia pe un text (D12): confirma_rte (propus → aprobat_ctc_rte, RTE titular), aproba (aprobat_ctc_rte → aprobat, MP / owner: fn_sud_drept 'scriere';
-- versiunea aprobată anterior devine inlocuit), respinge (cu motiv: la propus — CTC sau RTE titular; la aprobat_ctc_rte — RTE titular sau MP / owner).
-- CAS: starea citită de ecran (p_stare_citita) = starea sub lock, altfel 40001.
CREATE FUNCTION public.fn_ctc_pvla_text_decide(p_cheie uuid, p_text bigint, p_stare_citita text, p_pas text, p_motiv text)
RETURNS public.ctc_pvla_texte
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez jsonb; v_carte bigint; v_proiect bigint; v_t public.ctc_pvla_texte%ROWTYPE;
  v_motiv text := nullif(regexp_replace(coalesce(p_motiv, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
BEGIN
  SELECT t.carte_id INTO v_carte FROM public.ctc_pvla_texte t WHERE t.id = p_text;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, false) THEN
    RAISE EXCEPTION 'ctc: decizia pe text cere acces la modulul CTC și la proiect' USING ERRCODE = '42501';
  END IF;
  -- accesul la proiectul cărții ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, reîncercarea): proiect inaccesibil = același 42501 ca o carte
  -- inexistentă (fără oracol; review r1 P1 / r2 P2). Se reverifică după lock-ul cărții.
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: decizia pe text cere acces la modulul CTC și la proiect' USING ERRCODE = '42501';
  END IF;
  -- >>> ÎNCADRARE fn_ctc_pvla_text_decide (review r10 P1; aceeași clasă ca 20270130b r6): de aici până la rezultat, ORICE eroare — validări, cheia de intenție (CT409
  --     după așteptarea unei cereri necomise), starea / versiunea după lock, „deja …”, indexul unic, lock — trece prin handlerul de la final.
  BEGIN
  IF p_pas IS NULL OR NOT (p_pas = ANY (public.fn_ctc_pvla_lista('text_pasi'))) OR p_stare_citita IS NULL
     OR (p_pas = 'respinge') <> (v_motiv IS NOT NULL) OR length(v_motiv) > 500 OR v_motiv ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'ctc: pasul e confirma_rte / aproba / respinge, cu starea citită; motivul (max. 500) doar și obligatoriu la respingere' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_pvla_intentie(p_cheie, 'text_decide', md5(jsonb_build_array(p_text, p_stare_citita, p_pas, v_motiv)::text));
  IF v_rez IS NOT NULL THEN
    -- reîncercare: dreptul pe carte (modulul CTC, nivelul RPC-ului) și accesul la proiect REVERIFICATE după revendicarea cheii (cheia poate fi așteptată
    -- cât cererea originală e necomisă, iar dreptul retras între timp); fără drept = 42501, rezultatul vechi nu se întoarce (review r3 / r4 P1)
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, false), false)
       OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: decizia pe text cere acces la modulul CTC și la proiect' USING ERRCODE = '42501';
    END IF;
    SELECT t.* INTO v_t FROM public.ctc_pvla_texte t WHERE t.id = p_text; RETURN v_t;
  END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR UPDATE;
  IF v_proiect IS NULL OR NOT public.fn_executie_proiect_permis(v_proiect, false) OR NOT public.fn_ctc_carte_drept(v_carte, false) THEN
    RAISE EXCEPTION 'ctc: decizia pe text cere acces la modulul CTC și la proiect' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = v_carte AND k.stare = 'activa' FOR SHARE;
  -- toate versiunile aceleiași chei (identitatea e înghețată de gardă), ORDER BY id; apoi rândul țintă (deja ținut)
  SELECT t.* INTO v_t FROM public.ctc_pvla_texte t WHERE t.id = p_text;
  PERFORM 1 FROM public.ctc_pvla_texte t WHERE t.carte_id = v_t.carte_id AND t.lant = v_t.lant AND t.faza_cod = v_t.faza_cod AND t.obiect = v_t.obiect
     ORDER BY t.id FOR UPDATE;
  SELECT t.* INTO v_t FROM public.ctc_pvla_texte t WHERE t.id = p_text;
  IF v_t.stare IS DISTINCT FROM p_stare_citita THEN
    RAISE EXCEPTION 'ctc: textul s-a schimbat între timp (acum %); reîncarcă', v_t.stare USING ERRCODE = '40001';
  END IF;
  IF p_pas = 'confirma_rte' THEN
    IF v_t.stare <> 'propus' THEN RAISE EXCEPTION 'ctc: doar un text propus se confirmă de RTE' USING ERRCODE = '23514'; END IF;
    IF NOT public.fn_ctc_pvla_titular(v_proiect, 'rte') THEN
      RAISE EXCEPTION 'ctc: textul îl confirmă RTE-ul titular al proiectului (D12)' USING ERRCODE = '42501';
    END IF;
    UPDATE public.ctc_pvla_texte t SET stare = 'aprobat_ctc_rte' WHERE t.id = v_t.id RETURNING * INTO v_t;
  ELSIF p_pas = 'aproba' THEN
    IF v_t.stare <> 'aprobat_ctc_rte' THEN RAISE EXCEPTION 'ctc: doar un text confirmat de CTC + RTE se aprobă' USING ERRCODE = '23514'; END IF;
    IF NOT public.fn_sud_drept(v_proiect, 'scriere') THEN
      RAISE EXCEPTION 'ctc: aprobarea finală a textului o dă managerul de proiect (sau owner-ul) (D12)' USING ERRCODE = '42501';
    END IF;
    UPDATE public.ctc_pvla_texte t SET stare = 'inlocuit'
     WHERE t.carte_id = v_t.carte_id AND t.lant = v_t.lant AND t.faza_cod = v_t.faza_cod AND t.obiect = v_t.obiect AND t.stare = 'aprobat';
    UPDATE public.ctc_pvla_texte t SET stare = 'aprobat' WHERE t.id = v_t.id RETURNING * INTO v_t;
  ELSE
    IF v_t.stare = 'propus' THEN
      IF NOT ((public.fn_ctc_carte_drept(v_carte, true) AND public.fn_ctc_pvla_titular(v_proiect, 'ctc')) OR public.fn_ctc_pvla_titular(v_proiect, 'rte')) THEN
        RAISE EXCEPTION 'ctc: un text propus îl resping CTC-ul sau RTE-ul titular' USING ERRCODE = '42501';
      END IF;
    ELSIF v_t.stare = 'aprobat_ctc_rte' THEN
      IF NOT (public.fn_ctc_pvla_titular(v_proiect, 'rte') OR public.fn_sud_drept(v_proiect, 'scriere')) THEN
        RAISE EXCEPTION 'ctc: un text confirmat îl resping RTE-ul titular sau managerul de proiect' USING ERRCODE = '42501';
      END IF;
    ELSE
      RAISE EXCEPTION 'ctc: doar un text în lucru (propus / confirmat) se respinge' USING ERRCODE = '23514';
    END IF;
    UPDATE public.ctc_pvla_texte t SET stare = 'respins', motiv_respingere = v_motiv WHERE t.id = v_t.id RETURNING * INTO v_t;
  END IF;
  UPDATE public.ctc_pvla_intentii i SET rezultat = jsonb_build_object('id', v_t.id, 'stare', v_t.stare), proiect_id = v_proiect WHERE i.cheie = p_cheie;
  -- FINAL fn_ctc_pvla_text_decide: înaintea rezultatului, după toate lock-urile și scrierile, dreptul pe carte și accesul REVERIFICATE (retrase oricând în
  --     timpul cererii = 42501, totul anulat, inclusiv cheia)
  IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, false), false)
     OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: decizia pe text cere acces la modulul CTC și la proiect' USING ERRCODE = '42501';
  END IF;
  RETURN v_t;
  -- ÎNCADRARE fn_ctc_pvla_text_decide, handlerul: o eroare de după verificarea de la început se întoarce doar dacă dreptul pe carte și accesul la proiect
  --     sunt ÎNCĂ valabile în momentul erorii; altfel 42501 generic, fără nicio informație despre stare (scrierile blocului sunt deja anulate)
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, false), false)
       OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: decizia pe text cere acces la modulul CTC și la proiect' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_text_decide
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_text_decide(uuid, bigint, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_text_decide(uuid, bigint, text, text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_text_decide(uuid, bigint, text, text, text) IS 'CTC (S4a): decizia pe un text PVLA (D12) — confirma_rte (RTE titular), aproba (MP / owner; aprobatul vechi devine inlocuit), respinge (cu motiv). CAS pe starea citită (40001); alt rol = 42501. 20270131a.';

-- regulile cărții: versiune nouă cu motiv; CAS pe versiunea activă citită (NULL = nicio versiune activă așteptată; altfel 40001); identică = 23505.
CREATE FUNCTION public.fn_ctc_pvla_reguli_noua(p_cheie uuid, p_carte bigint, p_versiune_citita integer, p_setari jsonb, p_motiv text)
RETURNS public.ctc_pvla_reguli
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez jsonb; v_proiect bigint; v_a public.ctc_pvla_reguli%ROWTYPE; v_n public.ctc_pvla_reguli%ROWTYPE; v_ver integer;
  v_motiv text := regexp_replace(coalesce(p_motiv, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'); v_tol numeric; v_data date;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: regulile PVLA cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- accesul la proiectul cărții ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, reîncercarea): proiect inaccesibil = același 42501 ca o carte
  -- inexistentă (fără oracol; review r1 P1 / r2 P2). Se reverifică după lock-ul cărții.
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: regulile PVLA cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> ÎNCADRARE fn_ctc_pvla_reguli_noua (review r10 P1; aceeași clasă ca 20270130b r6): de aici până la rezultat, ORICE eroare — validări, cheia de intenție (CT409
  --     după așteptarea unei cereri necomise), starea / versiunea după lock, „deja …”, indexul unic, lock — trece prin handlerul de la final.
  BEGIN
  IF v_motiv = '' OR length(v_motiv) > 500 OR v_motiv ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'ctc: motivul regulilor e obligatoriu (max. 500)' USING ERRCODE = '22023';
  END IF;
  IF NOT public.fn_ctc_pvla_reguli_valide(p_setari) THEN
    RAISE EXCEPTION 'ctc: setările nu sunt din listele permise (toate setările obligatorii; data limitei doar la permis_pana_la; toleranța = necunoscut sau 0…100 cu cel mult 2 zecimale)' USING ERRCODE = '22023';
  END IF;
  -- forma canonică (5 = 5.0 = 5.00): aceeași cerere scrisă altfel = aceeași amprentă a cheii (rotunjirea e exactă după validare)
  v_tol := CASE WHEN jsonb_typeof(p_setari -> 'toleranta_lungime_pct') = 'number' THEN round((p_setari ->> 'toleranta_lungime_pct')::numeric, 2) END;
  v_data := (p_setari ->> 'montaj_echivalat_pana_la')::date;
  v_rez := public.fn_ctc_pvla_intentie(p_cheie, 'reguli_noua', md5(jsonb_build_array(p_carte, p_versiune_citita, p_setari ->> 'montaj_echivalat_lansare', v_data,
             p_setari ->> 'pat_cerut', p_setari ->> 'restante_ciorne', v_tol, p_setari ->> 'anunt_10_zile', p_setari ->> 'serie_pvla', v_motiv)::text));
  IF v_rez IS NOT NULL THEN
    -- reîncercare: dreptul pe carte (modulul CTC, nivelul RPC-ului) și accesul la proiect REVERIFICATE după revendicarea cheii (cheia poate fi așteptată
    -- cât cererea originală e necomisă, iar dreptul retras între timp); fără drept = 42501, rezultatul vechi nu se întoarce (review r3 / r4 P1)
    IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false)
       OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: regulile PVLA cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    SELECT x.* INTO v_n FROM public.ctc_pvla_reguli x WHERE x.id = (v_rez ->> 'id')::bigint; RETURN v_n;
  END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte FOR UPDATE;
  IF v_proiect IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu e legată de un proiect din Execuție' USING ERRCODE = '23514'; END IF;
  IF NOT public.fn_executie_proiect_permis(v_proiect, false) OR NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: regulile PVLA cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: cartea nu are configurație activă (Schelet carte)' USING ERRCODE = '23514'; END IF;
  PERFORM 1 FROM public.ctc_pvla_reguli x WHERE x.carte_id = p_carte ORDER BY x.id FOR UPDATE;
  SELECT x.* INTO v_a FROM public.ctc_pvla_reguli x WHERE x.carte_id = p_carte AND x.stare = 'activa';
  IF v_a.versiune IS DISTINCT FROM p_versiune_citita THEN
    RAISE EXCEPTION 'ctc: regulile s-au schimbat între timp (activă acum: %); reîncarcă', coalesce('v' || v_a.versiune, 'niciuna') USING ERRCODE = '40001';
  END IF;
  IF v_a.id IS NOT NULL AND v_a.montaj_echivalat_lansare = p_setari ->> 'montaj_echivalat_lansare' AND v_a.montaj_echivalat_pana_la IS NOT DISTINCT FROM v_data
     AND v_a.pat_cerut = p_setari ->> 'pat_cerut' AND v_a.restante_ciorne = p_setari ->> 'restante_ciorne' AND v_a.toleranta_lungime_pct IS NOT DISTINCT FROM v_tol
     AND v_a.anunt_10_zile = p_setari ->> 'anunt_10_zile' AND v_a.serie_pvla = p_setari ->> 'serie_pvla' THEN
    RAISE EXCEPTION 'ctc: regulile sunt identice cu versiunea activă %; nu se creează o versiune nouă', v_a.versiune USING ERRCODE = '23505';
  END IF;
  SELECT coalesce(max(x.versiune), 0) + 1 INTO v_ver FROM public.ctc_pvla_reguli x WHERE x.carte_id = p_carte;
  UPDATE public.ctc_pvla_reguli x SET stare = 'inlocuita' WHERE x.carte_id = p_carte AND x.stare = 'activa';
  INSERT INTO public.ctc_pvla_reguli (carte_id, proiect_id, versiune, stare, montaj_echivalat_lansare, montaj_echivalat_pana_la, pat_cerut, restante_ciorne,
      toleranta_lungime_pct, anunt_10_zile, serie_pvla, motiv, creat_de)
  VALUES (p_carte, v_proiect, v_ver, 'activa', p_setari ->> 'montaj_echivalat_lansare', v_data, p_setari ->> 'pat_cerut', p_setari ->> 'restante_ciorne',
      v_tol, p_setari ->> 'anunt_10_zile', p_setari ->> 'serie_pvla', v_motiv, auth.uid())
  RETURNING * INTO v_n;
  UPDATE public.ctc_pvla_intentii i SET rezultat = jsonb_build_object('id', v_n.id), proiect_id = v_proiect WHERE i.cheie = p_cheie;
  -- FINAL fn_ctc_pvla_reguli_noua: înaintea rezultatului, după toate lock-urile și scrierile, dreptul pe carte și accesul REVERIFICATE (retrase oricând în
  --     timpul cererii = 42501, totul anulat, inclusiv cheia)
  IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false)
     OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: regulile PVLA cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  RETURN v_n;
  -- ÎNCADRARE fn_ctc_pvla_reguli_noua, handlerul: o eroare de după verificarea de la început se întoarce doar dacă dreptul pe carte și accesul la proiect
  --     sunt ÎNCĂ valabile în momentul erorii; altfel 42501 generic, fără nicio informație despre stare (scrierile blocului sunt deja anulate)
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false)
       OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: regulile PVLA cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_reguli_noua
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_reguli_noua(uuid, bigint, integer, jsonb, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_reguli_noua(uuid, bigint, integer, jsonb, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_reguli_noua(uuid, bigint, integer, jsonb, text) IS 'CTC (S4a): versiune nouă a regulilor PVLA ale cărții (setări enumerate + motiv), CAS pe versiunea activă citită (40001); identică = 23505; fără drept = 42501. 20270131a.';

-- legătura fază → rând PCCVI (confirmarea CTC): pasul din catalogul profilului cărții; rândul PCCVI al aceleiași cărți; aceeași legătură activă = 23505.
CREATE FUNCTION public.fn_ctc_pvla_pccvi_leaga(p_cheie uuid, p_carte bigint, p_lant text, p_faza text, p_obiect text, p_rand bigint)
RETURNS public.ctc_pvla_pccvi
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez jsonb; v_proiect bigint; v_pv bigint; v_l public.ctc_pvla_pccvi%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- accesul la proiectul cărții ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, reîncercarea): proiect inaccesibil = același 42501 ca o carte
  -- inexistentă (fără oracol; review r1 P1 / r2 P2). Se reverifică după lock-ul cărții.
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> ÎNCADRARE fn_ctc_pvla_pccvi_leaga (review r10 P1; aceeași clasă ca 20270130b r6): de aici până la rezultat, ORICE eroare — validări, cheia de intenție (CT409
  --     după așteptarea unei cereri necomise), starea / versiunea după lock, „deja …”, indexul unic, lock — trece prin handlerul de la final.
  BEGIN
  IF p_lant IS NULL OR p_faza IS NULL OR p_obiect IS NULL OR p_rand IS NULL THEN
    RAISE EXCEPTION 'ctc: legătura cere lanțul, faza, obiectul și rândul PCCVI' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_pvla_intentie(p_cheie, 'pccvi_leaga', md5(jsonb_build_array(p_carte, p_lant, p_faza, p_obiect, p_rand)::text));
  IF v_rez IS NOT NULL THEN
    -- reîncercare: dreptul pe carte (modulul CTC, nivelul RPC-ului) și accesul la proiect REVERIFICATE după revendicarea cheii (cheia poate fi așteptată
    -- cât cererea originală e necomisă, iar dreptul retras între timp); fără drept = 42501, rezultatul vechi nu se întoarce (review r3 / r4 P1)
    IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false)
       OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    SELECT x.* INTO v_l FROM public.ctc_pvla_pccvi x WHERE x.id = (v_rez ->> 'id')::bigint; RETURN v_l;
  END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte FOR UPDATE;
  IF v_proiect IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu e legată de un proiect din Execuție' USING ERRCODE = '23514'; END IF;
  IF NOT public.fn_executie_proiect_permis(v_proiect, false) OR NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  SELECT k.profil_versiune_id INTO v_pv FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa' FOR SHARE;
  IF v_pv IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu are configurație activă (Schelet carte)' USING ERRCODE = '23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ctc_pvla_lanturi l WHERE l.profil_versiune_id = v_pv AND l.lant = p_lant AND l.faza_cod = p_faza AND l.obiect = p_obiect) THEN
    RAISE EXCEPTION 'ctc: pasul (lanț, fază, obiect) nu e în catalogul profilului cărții' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.ctc_pccvi_randuri r WHERE r.id = p_rand AND r.carte_id = p_carte FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: rândul PCCVI nu e al acestei cărți' USING ERRCODE = '23514'; END IF;
  PERFORM 1 FROM public.ctc_pvla_pccvi x WHERE x.carte_id = p_carte AND x.lant = p_lant AND x.faza_cod = p_faza AND x.obiect = p_obiect ORDER BY x.id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.ctc_pvla_pccvi x WHERE x.carte_id = p_carte AND x.lant = p_lant AND x.faza_cod = p_faza AND x.obiect = p_obiect
               AND x.pccvi_rand_id = p_rand AND x.stare = 'activa') THEN
    RAISE EXCEPTION 'ctc: legătura există deja' USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.ctc_pvla_pccvi (carte_id, proiect_id, profil_versiune_id, lant, faza_cod, obiect, pccvi_rand_id, stare, creat_de)
  VALUES (p_carte, v_proiect, v_pv, p_lant, p_faza, p_obiect, p_rand, 'activa', auth.uid())
  RETURNING * INTO v_l;
  UPDATE public.ctc_pvla_intentii i SET rezultat = jsonb_build_object('id', v_l.id), proiect_id = v_proiect WHERE i.cheie = p_cheie;
  -- FINAL fn_ctc_pvla_pccvi_leaga: înaintea rezultatului, după toate lock-urile și scrierile, dreptul pe carte și accesul REVERIFICATE (retrase oricând în
  --     timpul cererii = 42501, totul anulat, inclusiv cheia)
  IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false)
     OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  RETURN v_l;
  -- ÎNCADRARE fn_ctc_pvla_pccvi_leaga, handlerul: o eroare de după verificarea de la început se întoarce doar dacă dreptul pe carte și accesul la proiect
  --     sunt ÎNCĂ valabile în momentul erorii; altfel 42501 generic, fără nicio informație despre stare (scrierile blocului sunt deja anulate)
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false)
       OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_pccvi_leaga
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_pccvi_leaga(uuid, bigint, text, text, text, bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_pccvi_leaga(uuid, bigint, text, text, text, bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_pccvi_leaga(uuid, bigint, text, text, text, bigint) IS 'CTC (S4a): leagă (confirmă) un pas PVLA (lanț, fază, obiect) de un rând PCCVI al cărții; aceeași legătură activă = 23505; fără drept = 42501. 20270131a.';

CREATE FUNCTION public.fn_ctc_pvla_pccvi_retrage(p_cheie uuid, p_legatura bigint, p_motiv text)
RETURNS public.ctc_pvla_pccvi
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez jsonb; v_carte bigint; v_proiect bigint; v_l public.ctc_pvla_pccvi%ROWTYPE;
  v_motiv text := regexp_replace(coalesce(p_motiv, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
BEGIN
  SELECT x.carte_id INTO v_carte FROM public.ctc_pvla_pccvi x WHERE x.id = p_legatura;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- accesul la proiectul cărții ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, reîncercarea): proiect inaccesibil = același 42501 ca o carte
  -- inexistentă (fără oracol; review r1 P1 / r2 P2). Se reverifică după lock-ul cărții.
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> ÎNCADRARE fn_ctc_pvla_pccvi_retrage (review r10 P1; aceeași clasă ca 20270130b r6): de aici până la rezultat, ORICE eroare — validări, cheia de intenție (CT409
  --     după așteptarea unei cereri necomise), starea / versiunea după lock, „deja …”, indexul unic, lock — trece prin handlerul de la final.
  BEGIN
  IF v_motiv = '' OR length(v_motiv) > 500 OR v_motiv ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'ctc: retragerea cere motiv (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_pvla_intentie(p_cheie, 'pccvi_retrage', md5(jsonb_build_array(p_legatura, v_motiv)::text));
  IF v_rez IS NOT NULL THEN
    -- reîncercare: dreptul pe carte (modulul CTC, nivelul RPC-ului) și accesul la proiect REVERIFICATE după revendicarea cheii (cheia poate fi așteptată
    -- cât cererea originală e necomisă, iar dreptul retras între timp); fără drept = 42501, rezultatul vechi nu se întoarce (review r3 / r4 P1)
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false)
       OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    SELECT x.* INTO v_l FROM public.ctc_pvla_pccvi x WHERE x.id = p_legatura; RETURN v_l;
  END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR UPDATE;
  IF v_proiect IS NULL OR NOT public.fn_executie_proiect_permis(v_proiect, false) OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  SELECT x.* INTO v_l FROM public.ctc_pvla_pccvi x WHERE x.id = p_legatura FOR UPDATE;
  IF v_l.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: legătura e deja retrasă' USING ERRCODE = '23514'; END IF;
  UPDATE public.ctc_pvla_pccvi x SET stare = 'retrasa', motiv_retragere = v_motiv WHERE x.id = p_legatura RETURNING * INTO v_l;
  UPDATE public.ctc_pvla_intentii i SET rezultat = jsonb_build_object('id', v_l.id), proiect_id = v_proiect WHERE i.cheie = p_cheie;
  -- FINAL fn_ctc_pvla_pccvi_retrage: înaintea rezultatului, după toate lock-urile și scrierile, dreptul pe carte și accesul REVERIFICATE (retrase oricând în
  --     timpul cererii = 42501, totul anulat, inclusiv cheia)
  IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false)
     OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  RETURN v_l;
  -- ÎNCADRARE fn_ctc_pvla_pccvi_retrage, handlerul: o eroare de după verificarea de la început se întoarce doar dacă dreptul pe carte și accesul la proiect
  --     sunt ÎNCĂ valabile în momentul erorii; altfel 42501 generic, fără nicio informație despre stare (scrierile blocului sunt deja anulate)
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false)
       OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: legăturile PVLA – PCCVI cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_pccvi_retrage
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_pccvi_retrage(uuid, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_pccvi_retrage(uuid, bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_pccvi_retrage(uuid, bigint, text) IS 'CTC (S4a): retrage o legătură fază → rând PCCVI, cu motiv (o singură dată); fără drept = 42501. 20270131a.';

-- preluarea modelului PCCVI al profilului cărții în rândurile PCCVI ale cărții (stare extras, sursa pt) + coloanele lor; rândurile cu același
-- identificator deja în carte NU se ating (raportate). CTC le confirmă apoi din ecranul „Schelet carte” (S0a). Rezultat: {inserate, existente}.
CREATE FUNCTION public.fn_ctc_pvla_pccvi_preia_model(p_cheie uuid, p_carte bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez jsonb; v_proiect bigint; v_pv bigint; m record; v_id bigint; v_ins integer := 0; v_exist integer := 0;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- accesul la proiectul cărții ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, reîncercarea): proiect inaccesibil = același 42501 ca o carte
  -- inexistentă (fără oracol; review r1 P1 / r2 P2). Se reverifică după lock-ul cărții.
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> ÎNCADRARE fn_ctc_pvla_pccvi_preia_model (review r10 P1; aceeași clasă ca 20270130b r6): de aici până la rezultat, ORICE eroare — validări, cheia de intenție (CT409
  --     după așteptarea unei cereri necomise), starea / versiunea după lock, „deja …”, indexul unic, lock — trece prin handlerul de la final.
  BEGIN
  v_rez := public.fn_ctc_pvla_intentie(p_cheie, 'pccvi_preia_model', md5(jsonb_build_array(p_carte)::text));
  IF v_rez IS NOT NULL THEN
    -- reîncercare: dreptul pe carte (modulul CTC, nivelul RPC-ului) și accesul la proiect REVERIFICATE după revendicarea cheii (cheia poate fi așteptată
    -- cât cererea originală e necomisă, iar dreptul retras între timp); fără drept = 42501, rezultatul vechi nu se întoarce (review r3 / r4 P1)
    IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false)
       OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RETURN v_rez;
  END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte FOR UPDATE;
  IF v_proiect IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu e legată de un proiect din Execuție' USING ERRCODE = '23514'; END IF;
  IF NOT public.fn_executie_proiect_permis(v_proiect, false) OR NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  SELECT k.profil_versiune_id INTO v_pv FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa' FOR SHARE;
  IF v_pv IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu are configurație activă (Schelet carte)' USING ERRCODE = '23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ctc_pccvi_model x WHERE x.profil_versiune_id = v_pv) THEN
    RAISE EXCEPTION 'ctc: profilul cărții nu are un model de program de control' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM public.ctc_pccvi_randuri r WHERE r.carte_id = p_carte ORDER BY r.id FOR UPDATE;
  FOR m IN SELECT x.* FROM public.ctc_pccvi_model x WHERE x.profil_versiune_id = v_pv ORDER BY x.ordine, x.id LOOP
    IF EXISTS (SELECT 1 FROM public.ctc_pccvi_randuri r WHERE r.carte_id = p_carte AND r.identificator = m.identificator) THEN
      v_exist := v_exist + 1;
      CONTINUE;
    END IF;
    INSERT INTO public.ctc_pccvi_randuri (carte_id, identificator, tip_cerinta, descriere, faza_determinanta, piesa_ceruta, sursa, stare, creat_de, actualizat_de)
    VALUES (p_carte, m.identificator, m.tip_cerinta, m.descriere, m.faza_determinanta, NULL, 'pt', 'extras', auth.uid(), auth.uid())
    RETURNING id INTO v_id;
    INSERT INTO public.ctc_pccvi_coloane (rand_id, carte_id, proiect_id, formular, semnatari, sondaj_proiectant, isc_participa, granularitate, bm_cerute, versiune, actualizat_de)
    -- listele în forma CANONICĂ a salvării (ordinea din listele S4a): salvarea identică imediat după preluare = 23505, amprenta PCCVI neschimbată
    VALUES (v_id, p_carte, v_proiect,
            CASE WHEN m.formular IS NOT NULL THEN ARRAY(SELECT x FROM unnest(public.fn_ctc_pvla_lista('pccvi_formulare')) WITH ORDINALITY o(x, i) WHERE x = ANY (m.formular) ORDER BY i) END,
            CASE WHEN m.semnatari IS NOT NULL THEN ARRAY(SELECT x FROM unnest(public.fn_ctc_pvla_lista('pccvi_semnatari')) WITH ORDINALITY o(x, i) WHERE x = ANY (m.semnatari) ORDER BY i) END,
            m.sondaj_proiectant, m.isc_participa, m.granularitate,
            CASE WHEN m.bm_cerute IS NOT NULL THEN ARRAY(SELECT x FROM unnest(public.fn_ctc_pvla_lista('bm')) WITH ORDINALITY o(x, i) WHERE x = ANY (m.bm_cerute) ORDER BY i) END,
            1, auth.uid());
    v_ins := v_ins + 1;
  END LOOP;
  v_rez := jsonb_build_object('inserate', v_ins, 'existente', v_exist);
  UPDATE public.ctc_pvla_intentii i SET rezultat = v_rez, proiect_id = v_proiect WHERE i.cheie = p_cheie;
  -- FINAL fn_ctc_pvla_pccvi_preia_model: înaintea rezultatului, după toate lock-urile și scrierile, dreptul pe carte și accesul REVERIFICATE (retrase oricând în
  --     timpul cererii = 42501, totul anulat, inclusiv cheia)
  IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false)
     OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  RETURN v_rez;
  -- ÎNCADRARE fn_ctc_pvla_pccvi_preia_model, handlerul: o eroare de după verificarea de la început se întoarce doar dacă dreptul pe carte și accesul la proiect
  --     sunt ÎNCĂ valabile în momentul erorii; altfel 42501 generic, fără nicio informație despre stare (scrierile blocului sunt deja anulate)
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false)
       OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_pccvi_preia_model
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_pccvi_preia_model(uuid, bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_pccvi_preia_model(uuid, bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_pccvi_preia_model(uuid, bigint) IS 'CTC (S4a): preia modelul PCCVI al profilului cărții în rândurile PCCVI ale cărții (extras, cu coloane); identificatorii existenți rămân neatinși. Rezultat {inserate, existente}. Fără drept = 42501. 20270131a.';

-- coloanele unui rând PCCVI: CAS pe versiunea citită (NULL = rândul nu are încă coloane; altfel 40001); identice = 23505.
CREATE FUNCTION public.fn_ctc_pccvi_coloane_salveaza(p_cheie uuid, p_rand bigint, p_versiune_citita integer, p_coloane jsonb)
RETURNS public.ctc_pccvi_coloane
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez jsonb; v_carte bigint; v_proiect bigint; v_k public.ctc_pccvi_coloane%ROWTYPE;
  v_f text[]; v_s text[]; v_b text[];
BEGIN
  SELECT r.carte_id INTO v_carte FROM public.ctc_pccvi_randuri r WHERE r.id = p_rand;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- accesul la proiectul cărții ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, reîncercarea): proiect inaccesibil = același 42501 ca o carte
  -- inexistentă (fără oracol; review r1 P1 / r2 P2). Se reverifică după lock-ul cărții.
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF NOT public.fn_ctc_pccvi_coloane_valide(p_coloane) THEN
    RAISE EXCEPTION 'ctc: coloanele = formular / semnatari / bm_cerute (listă fără dubluri sau null = necunoscut) și sondaj_proiectant / isc_participa / granularitate (din liste)' USING ERRCODE = '22023';
  END IF;
  -- forma canonică a listelor (ordinea din listele S4a): aceeași cerere scrisă altfel = aceeași amprentă și același rând
  v_f := CASE WHEN jsonb_typeof(p_coloane -> 'formular') = 'array' THEN ARRAY(SELECT x FROM unnest(public.fn_ctc_pvla_lista('pccvi_formulare')) WITH ORDINALITY o(x, i) WHERE p_coloane -> 'formular' ? x ORDER BY i) END;
  v_s := CASE WHEN jsonb_typeof(p_coloane -> 'semnatari') = 'array' THEN ARRAY(SELECT x FROM unnest(public.fn_ctc_pvla_lista('pccvi_semnatari')) WITH ORDINALITY o(x, i) WHERE p_coloane -> 'semnatari' ? x ORDER BY i) END;
  v_b := CASE WHEN jsonb_typeof(p_coloane -> 'bm_cerute') = 'array' THEN ARRAY(SELECT x FROM unnest(public.fn_ctc_pvla_lista('bm')) WITH ORDINALITY o(x, i) WHERE p_coloane -> 'bm_cerute' ? x ORDER BY i) END;
  v_rez := public.fn_ctc_pvla_intentie(p_cheie, 'pccvi_coloane', md5(jsonb_build_array(p_rand, p_versiune_citita, v_f, v_s, p_coloane ->> 'sondaj_proiectant',
             p_coloane ->> 'isc_participa', p_coloane ->> 'granularitate', v_b)::text));
  IF v_rez IS NOT NULL THEN
    -- reîncercare: dreptul pe carte (modulul CTC, nivelul RPC-ului) și accesul la proiect REVERIFICATE după revendicarea cheii (cheia poate fi așteptată
    -- cât cererea originală e necomisă, iar dreptul retras între timp); fără drept = 42501, rezultatul vechi nu se întoarce (review r3 / r4 P1)
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false)
       OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    SELECT k.* INTO v_k FROM public.ctc_pccvi_coloane k WHERE k.rand_id = p_rand; RETURN v_k;
  END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR UPDATE;
  IF v_proiect IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu e legată de un proiect din Execuție' USING ERRCODE = '23514'; END IF;
  IF NOT public.fn_executie_proiect_permis(v_proiect, false) OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.ctc_pccvi_randuri r WHERE r.id = p_rand FOR UPDATE;
  SELECT k.* INTO v_k FROM public.ctc_pccvi_coloane k WHERE k.rand_id = p_rand FOR UPDATE;
  IF v_k.versiune IS DISTINCT FROM p_versiune_citita THEN
    RAISE EXCEPTION 'ctc: coloanele rândului s-au schimbat între timp (acum %); reîncarcă', coalesce('v' || v_k.versiune, 'fără coloane') USING ERRCODE = '40001';
  END IF;
  IF v_k.rand_id IS NOT NULL AND v_k.formular IS NOT DISTINCT FROM v_f AND v_k.semnatari IS NOT DISTINCT FROM v_s AND v_k.bm_cerute IS NOT DISTINCT FROM v_b
     AND v_k.sondaj_proiectant = p_coloane ->> 'sondaj_proiectant' AND v_k.isc_participa = p_coloane ->> 'isc_participa' AND v_k.granularitate = p_coloane ->> 'granularitate' THEN
    RAISE EXCEPTION 'ctc: coloanele sunt identice cu cele salvate' USING ERRCODE = '23505';
  END IF;
  IF v_k.rand_id IS NULL THEN
    INSERT INTO public.ctc_pccvi_coloane (rand_id, carte_id, proiect_id, formular, semnatari, sondaj_proiectant, isc_participa, granularitate, bm_cerute, versiune, actualizat_de)
    VALUES (p_rand, v_carte, v_proiect, v_f, v_s, p_coloane ->> 'sondaj_proiectant', p_coloane ->> 'isc_participa', p_coloane ->> 'granularitate', v_b, 1, auth.uid())
    RETURNING * INTO v_k;
  ELSE
    UPDATE public.ctc_pccvi_coloane k SET formular = v_f, semnatari = v_s, sondaj_proiectant = p_coloane ->> 'sondaj_proiectant', isc_participa = p_coloane ->> 'isc_participa',
           granularitate = p_coloane ->> 'granularitate', bm_cerute = v_b, versiune = k.versiune + 1
     WHERE k.rand_id = p_rand RETURNING * INTO v_k;
  END IF;
  UPDATE public.ctc_pvla_intentii i SET rezultat = jsonb_build_object('rand_id', v_k.rand_id, 'versiune', v_k.versiune), proiect_id = v_proiect WHERE i.cheie = p_cheie;
  RETURN v_k;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pccvi_coloane_salveaza(uuid, bigint, integer, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pccvi_coloane_salveaza(uuid, bigint, integer, jsonb) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pccvi_coloane_salveaza(uuid, bigint, integer, jsonb) IS 'CTC (S4a): coloanele programului de control pe un rând PCCVI (formular, semnatari, sondaj P, ISC, granularitate, BM), CAS pe versiunea citită (40001); identice = 23505; fără drept = 42501. Schimbarea intră în amprenta confirmării PCCVI. 20270131a.';

-- ─── 8. Amprenta PCCVI (S0a) ÎNLOCUITĂ COMPATIBIL: un rând fără coloane = EXACT tabloul de azi; cu coloane, tabloul primește un al 7-lea element
--     (obiectul coloanelor, cu versiunea). INVOKER ca în S0a (citirea trece prin RLS; contul cu acces la proiect vede toate coloanele cărții). ───────────────
CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_amprenta(p_carte bigint) RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $f$
  SELECT md5(jsonb_agg(jsonb_build_array(r.identificator, r.tip_cerinta, r.descriere, r.faza_determinanta, r.piesa_ceruta, r.stare)
                       || CASE WHEN k.rand_id IS NULL THEN '[]'::jsonb
                               ELSE jsonb_build_array(jsonb_build_object('formular', k.formular, 'semnatari', k.semnatari, 'sondaj_proiectant', k.sondaj_proiectant,
                                                                         'isc_participa', k.isc_participa, 'granularitate', k.granularitate, 'bm_cerute', k.bm_cerute,
                                                                         'versiune', k.versiune)) END
                       ORDER BY r.identificator COLLATE "C", r.id)::text)
    FROM public.ctc_pccvi_randuri r LEFT JOIN public.ctc_pccvi_coloane k ON k.rand_id = r.id WHERE r.carte_id = p_carte
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pccvi_amprenta(bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pccvi_amprenta(bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pccvi_amprenta(bigint) IS 'CTC (scheletul cărții): md5 al rândurilor PCCVI ale cărții (identificator, tip, descriere, FD, piesă, stare + coloanele programului, dacă există), sub RLS-ul apelantului; NULL fără rânduri. Aceeași definiție la confirmare și în view. 20270122a; coloanele 20270131a (fără coloane = amprenta 20270122a).';

-- ─── 9. Seed: catalogul profilului Transgaz v1 (docs/ctc/S4_PVLA.md §1.2–§1.3). Nicio dată de proiect, niciun nume. ───────────────────────────
-- formularul real al tuturor fazelor: il_029_001 (PVLA); semnatarii de bază: ctc, sef_santier, rte, diriginte (E + B). Fazele 15–19 și cele de lest din
-- varianta compilată sunt „de_confirmat” (CTC confirmă dacă se cer). MONTAJ_FIR: de confirmat de CTC pe proiectele noi (§4.7); istoricul îl are.
INSERT INTO public.ctc_pvla_faze (profil_versiune_id, volum, cod, ordine, denumire, formular_cerut, cod_formular, roluri_semnatari, granularitate, cantitati, bm_cerute, istoric_doar, observatii)
SELECT v.id, 'conducta', f.cod, f.ordine, f.denumire, f.formular, 'il_029_001', ARRAY['ctc', 'sef_santier', 'rte', 'diriginte'], f.gran, f.cant::text[], f.bm::text[], false, f.obs
  FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id AND p.cod = 'transgaz' AND v.versiune = 1,
  (VALUES
    ('CULOAR',               10, 'Culoar de lucru cu decopertarea stratului vegetal',                 'pvla',    'sector',           '{L_m,latime_m,adancime_cm,volum_mc}', '{}', 'Caiet de sarcini / practică (fără rând PCCVI).'),
    ('MONTAJ_FIR',           20, 'Montare țeavă pe culoarul de lucru (sudura firului)',               'pvla',    'sector',           '{L_m,N_suduri}',                      '{}', 'Sudura e documentată de PCCVI 4.8–4.12; până în 01.2026 PV-ul de țeavă al sectorului (decizia 2).'),
    ('CURATARE_SUDURI',      30, 'Curățarea suprafețelor din zona sudurilor',                         'pv_bm',   'grup_suduri',      '{N_suduri}',                          '{rugozitate}', 'BM de rugozitate la fiecare 10 suduri (caiet de sarcini).'),
    ('IZOLARE_SUDURI',       40, 'Izolarea sudurilor cu manșoane',                                    'pv_bm',   'grup_suduri',      '{N_suduri}',                          '{aderenta}', 'BM de aderență pe loturi de 50 de suduri.'),
    ('SANT',                 50, 'Execuția șanțului',                                                 'pvla',    'sector',           '{L_m,latime_m,adancime_cm}',          '{}', NULL),
    ('PAT',                  60, 'Pat din pământ mărunțit',                                           'pvla',    'sector',           '{grosime_pat_cm}',                    '{}', 'Cerut după regula pat_cerut a cărții (decizia 3); PV doar unde patul s-a executat.'),
    ('LANSARE',              70, 'Lansarea conductei în șanț',                                        'pvla',    'portiune_lansata', '{L_m}',                               '{}', 'Pe fiecare porțiune lansată (PCCVI 4.15).'),
    ('MONTAJ_CURBA',         80, 'Montarea curbelor în șanț',                                         'pvla',    'obiect',           '{nr_curbe}',                          '{}', NULL),
    ('ASTUPARE',             90, 'Astuparea și compactarea șanțului',                                 'pv',      'sector',           '{}',                                  '{}', 'Programul cere PV; practica folosește formularul PVLA.'),
    ('REDARE_TEREN',        100, 'Aducerea terenului la starea inițială',                             'pv',      'sector',           '{L_m}',                               '{}', 'Programul cere PV; practica folosește formularul PVLA.'),
    ('SUBTR_MONTAJ',        110, 'Montarea țevii la subtraversare',                                   'pvla',    'subtraversare',    '{L_m}',                               '{}', NULL),
    ('SUBTR_GROPI_POZITIE', 120, 'Gropile de poziție la subtraversare',                               'pvla',    'subtraversare',    '{}',                                  '{}', 'Practică (fără rând PCCVI).'),
    ('SUBTR_MONTAJ_TUB',    130, 'Montarea tubului de protecție',                                     'pvla',    'subtraversare',    '{L_tub_m}',                           '{}', NULL),
    ('SUBTR_INTRODUCERE',   140, 'Introducerea conductei prin tubul de protecție (distanțiere, etanșare)', 'pvla', 'subtraversare',  '{L_m,L_tub_m,pas_distantiere_m}',     '{}', NULL),
    ('SUBTR_IZOLARE_TUB',   150, 'Izolația și protecția mecanică a tubului de protecție',             'pvla_bm', 'subtraversare',    '{}',                                  '{izolatie_tub}', 'Propusă din program (4.30a), fără istoric.'),
    ('SUBTR_ANOZI',         160, 'Montajul anozilor de zinc',                                         'pvla_bm', 'subtraversare',    '{}',                                  '{anozi}', 'Propusă din program (4.30b), fără istoric.'),
    ('SUBTR_CONTACT_TUB',   170, 'Contactul tub de protecție – conductă',                             'pvla_bm', 'subtraversare',    '{}',                                  '{contact_tub}', 'Propusă din program (4.30c), fără istoric.'),
    ('SUBTR_FIBRA_CAMERETE',180, 'Fibra optică și cameretele la subtraversare',                       'pvla',    'subtraversare',    '{}',                                  '{}', 'Propusă din program (4.30d), fără istoric.'),
    ('TRAVERSARE_UTILITATE',190, 'Traversarea unei conducte de fluide / apă / canal / cablu, cu distanțele față de ea', 'pv', 'traversare', '{}',                  '{}', 'Programul 4.27–4.29 + 4.20; obiectul vine din registrul traversărilor de utilități (decizia 5c, felie separată).'),
    ('LEST_BETON',          200, 'Execuția lestului de beton',                                        'pvla',    'subtraversare',    '{}',                                  '{}', 'Din varianta compilată; de confirmat de CTC.'),
    ('LANSARE_TRAGERE',     210, 'Lansarea conductei prin tragere de pe malul opus',                  'pvla',    'subtraversare',    '{L_m}',                               '{}', 'Din varianta compilată; de confirmat de CTC.'),
    ('PISTONARE',           220, 'Pistonarea conductei',                                              'pvla',    'sector',           '{}',                                  '{}', 'Blocul final, pentru proiectele care o cer; Lot 1 nu are PV de pistonare în istoric.')
  ) f(cod, ordine, denumire, formular, gran, cant, bm, obs);

-- pașii lanțurilor (ordinea reală §1.3; succesorul real = pasul următor din lanț). Textele = PROPUNEREA catalogului (cea mai deasă variantă din istoric,
-- cu greșelile de șablon reparate, §1.4): CTC o folosește ca punct de plecare pentru textele cărții; la emitere contează DOAR textul aprobat al cărții.
INSERT INTO public.ctc_pvla_lanturi (profil_versiune_id, lant, ordine, faza_cod, obiect, succesor_ordine, obligativitate, conditie, roluri_sondaj, pccvi_ref, titlu_model, concluzie_model, se_poate_model, observatii)
SELECT v.id, s.lant, s.ordine, s.faza, s.obiect, s.succ, s.oblig, s.cond, s.sondaj::text[], s.pccvi::text[], s.titlu, s.concl, s.se, s.obs
  FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id AND p.cod = 'transgaz' AND v.versiune = 1,
  (VALUES
    -- F: culoar → montaj pe culoar → curățare → izolare → (PVV, S5) → șanț → pat → lansare → curbe → astupare → redare
    ('fir_curent', 10, 'CULOAR', 'conducta', 20, 'cerut', NULL, '{}', '{}',
     'Realizarea culoarului de lucru cu decopertarea stratului vegetal pentru montajul conductei de transport gaze naturale Dn{dn} – TRONSON {tronson}',
     'Realizarea culoarului de lucru cu decopertarea stratului vegetal, în lungime de {L_m} m, lățime de {latime_m} m și adâncime de cca. {adancime_cm} cm, a fost executată conform proiectului tehnic, rezultând un volum de {volum_mc} mc.',
     'montajul țevilor și execuția șanțului pentru lansarea conductei', NULL),
    ('fir_curent', 20, 'MONTAJ_FIR', 'conducta', 30, 'de_confirmat', NULL, '{}', '{}',
     'montare țeavă Dn{dn} ({de_mm} x {grosimi_mm} mm, {marca}) protejată anticoroziv, L = {L_m} m, pe culoarul de lucru – {N_suduri} buc. suduri – TRONSON {tronson}',
     'Montajul țevilor Dn{dn} ({de_mm} x {grosimi_mm} mm) s-a realizat prin sudură cap la cap. Sudurile de montaj s-au realizat conform WPS aprobat și au fost examinate conform programului de control, fiind admise.',
     'curățarea și izolarea sudurilor', 'Pe proiectele noi, CTC confirmă unde se cere (§4.7).'),
    ('fir_curent', 30, 'CURATARE_SUDURI', 'conducta', 40, 'cerut', NULL, '{}', '{4.5}',
     'curățare suprafețe metalice din zona sudurilor – {N_suduri} buc. – TRONSON {tronson}',
     'Curățarea suprafețelor metalice s-a realizat prin sablare cu nisip, gradul de curățare al suprafețelor fiind Sa 2 ½.',
     'izolarea sudurilor', NULL),
    ('fir_curent', 40, 'IZOLARE_SUDURI', 'conducta', 50, 'cerut', NULL, '{proiectant}', '{4.7}',
     'izolare porțiuni de conductă din zona sudurilor – {N_suduri} buc. – TRONSON {tronson}',
     'Lucrările de izolare s-au executat manual, conform proiectului. Sudurile s-au izolat cu manșoane termocontractile, conform SR EN 12068.',
     'verificarea izolației în zona sudurilor', 'După izolare urmează verificarea continuității izolației (PVV, S5), apoi șanțul.'),
    ('fir_curent', 50, 'SANT', 'conducta', 60, 'cerut', NULL, '{}', '{4.4}',
     'execuție șanț conductă – TRONSON {tronson}',
     'Lucrările de săpătură s-au executat conform proiectului, pe o lungime de aprox. {L_m} m. Șanțul a fost curățat de bolovani, rădăcini și alte corpuri dure, pentru a nu deteriora izolația conductei la lansare.',
     'execuția patului și lansarea conductei', 'Fraza istorică „Nu există alte conducte…” nu intră în textul fix: distanțele față de alte obiective (4.20) au PV propriu.'),
    ('fir_curent', 60, 'PAT', 'conducta', 70, 'conditionat', 'pat_pe_fir', '{}', '{}',
     'execuție pat din pământ mărunțit – TRONSON {tronson}',
     'Patul din pământ mărunțit, în grosime de {grosime_pat_cm} cm, s-a executat pe toată lungimea șanțului realizat.',
     'lansarea conductei', 'Decizia 3: cerut pe fir la pat_cerut = F_si_L; PV doar unde patul s-a executat.'),
    ('fir_curent', 70, 'LANSARE', 'conducta', 80, 'cerut', NULL, '{}', '{4.15}',
     'lansare țeavă Dn{dn} ({de_mm} x {grosimi_mm} mm, {marca}) protejată anticoroziv, L = {L_m} m – TRONSON {tronson}',
     'Lansarea conductei s-a realizat prin așezarea acesteia în șanțul săpat anterior, utilizându-se macarale mobile tip lansator.',
     'astuparea șanțului', 'Pe fiecare porțiune lansată; montajul pe culoar ține loc de lansare doar prin regula montaj_echivalat_lansare + confirmare cu dovadă (decizia 2).'),
    ('fir_curent', 80, 'MONTAJ_CURBA', 'conducta', 90, 'cerut', NULL, '{}', '{4.15}',
     'montare curbe Dn{dn} – {nr_curbe} buc. – TRONSON {tronson}',
     'Montarea curbelor s-a realizat prin sudură cap la cap. Sudurile de montaj s-au realizat conform WPS aprobat și au fost examinate conform programului de control, fiind admise.',
     'astuparea șanțului', 'Concluzia nu mai poartă grosimea țevii (greșeală de șablon în istoric).'),
    ('fir_curent', 90, 'ASTUPARE', 'conducta', 100, 'cerut', NULL, '{}', '{4.25}',
     'astupare și compactare șanț conductă – TRONSON {tronson}',
     'Lucrările de astupare s-au executat după montajul monotubului de fibră optică, pe toată lungimea șanțului, până la stratul fertil și astfel încât corpurile tari să nu deterioreze izolația. Gradul de compactare s-a realizat la gradul de compactare al terenului natural din jur.',
     'readucerea terenului la starea inițială', NULL),
    ('fir_curent', 100, 'REDARE_TEREN', 'conducta', NULL, 'cerut', NULL, '{}', '{4.25}',
     'readucerea terenului la starea inițială – TRONSON {tronson}',
     'Lucrările executate respectă prescripțiile proiectului tehnic. Astuparea cu pământ fertil a culoarului de lucru s-a realizat mecanizat până la profilul inițial al terenului, conform proiectului tehnic. Terenul a fost readus la starea inițială.',
     'recepția la terminarea lucrărilor', NULL),
    -- L (șanț deschis, cu lest): șanț → pat → montaj → curățare → izolare → (lest / lansare prin tragere: de confirmat) → astupare
    ('subtr_lest', 10, 'SANT', 'conducta', 20, 'cerut', NULL, '{proiectant}', '{4.4,4.26}',
     'execuție șanț conductă pentru montarea conductei și a curbelor care formează subtraversarea {subtraversare} – TRONSON {tronson}',
     'Lucrările de săpătură s-au executat conform proiectului, pe o lungime de aprox. {L_m} m. Șanțul a fost curățat de bolovani, rădăcini și alte corpuri dure, pentru a nu deteriora izolația conductei la lansare. Adâncimea șanțului a fost verificată înainte de lansare, conform proiectului.',
     'execuția patului din pământ mărunțit', 'Istoricul nu avea „Se poate trece la” aici; 4.26 cere adâncimea înainte de lansare.'),
    ('subtr_lest', 20, 'PAT', 'conducta', 30, 'conditionat', 'pat_pe_lest', '{}', '{}',
     'execuție pat din pământ mărunțit la șanțul conductei pentru subtraversarea {subtraversare} – TRONSON {tronson}',
     'Patul din pământ mărunțit, în grosime de {grosime_pat_cm} cm, s-a executat pe toată lungimea șanțului realizat.',
     'montarea conductei', 'Decizia 3: cerut la subtraversările cu lest (F_si_L sau doar_L); PV doar unde patul s-a executat.'),
    ('subtr_lest', 30, 'SUBTR_MONTAJ', 'conducta', 40, 'cerut', NULL, '{}', '{4.15}',
     'montare țeavă Dn{dn} ({de_mm} x {grosimi_mm} mm, {marca}) protejată anticoroziv, L = {L_m} m, la subtraversarea {subtraversare} – TRONSON {tronson}',
     'Montajul țevilor Dn{dn} s-a realizat prin sudură cap la cap. Sudurile de montaj s-au realizat conform WPS aprobat și au fost examinate conform programului de control, fiind admise.',
     'curățarea și izolarea sudurilor', NULL),
    ('subtr_lest', 40, 'CURATARE_SUDURI', 'conducta', 50, 'cerut', NULL, '{}', '{4.5}',
     'curățare suprafețe metalice din zona sudurilor – {N_suduri} buc. – subtraversarea {subtraversare} – TRONSON {tronson}',
     'Curățarea suprafețelor metalice s-a realizat prin sablare cu nisip, gradul de curățare al suprafețelor fiind Sa 2 ½.',
     'izolarea sudurilor', 'Textul numește subtraversarea (istoricul nu o numea).'),
    ('subtr_lest', 50, 'IZOLARE_SUDURI', 'conducta', 60, 'cerut', NULL, '{proiectant}', '{4.7}',
     'izolare porțiuni de conductă din zona sudurilor – {N_suduri} buc. – subtraversarea {subtraversare} – TRONSON {tronson}',
     'Lucrările de izolare s-au executat manual, conform proiectului. Sudurile s-au izolat cu manșoane termocontractile, conform SR EN 12068.',
     'astuparea șanțului', NULL),
    ('subtr_lest', 60, 'LEST_BETON', 'conducta', 70, 'de_confirmat', NULL, '{}', '{}',
     'execuția lestului de beton la subtraversarea {subtraversare} – TRONSON {tronson}',
     'Lestarea conductei s-a executat conform proiectului.',
     'lansarea conductei', 'Din varianta compilată; poziția în lanț de confirmat de CTC.'),
    ('subtr_lest', 70, 'LANSARE_TRAGERE', 'conducta', 80, 'de_confirmat', NULL, '{}', '{4.15}',
     'lansarea conductei prin tragere de pe malul opus la subtraversarea {subtraversare}, L = {L_m} m – TRONSON {tronson}',
     'Lansarea conductei s-a realizat prin tragere de pe malul opus, conform proiectului.',
     'astuparea șanțului', 'Din varianta compilată; de confirmat de CTC.'),
    ('subtr_lest', 80, 'ASTUPARE', 'conducta', NULL, 'cerut', NULL, '{}', '{4.25}',
     'astupare șanț conductă la subtraversarea {subtraversare} – TRONSON {tronson}',
     'Lucrările de astupare s-au executat după montajul monotubului de fibră optică, pe toată lungimea șanțului, până la stratul fertil și astfel încât corpurile tari să nu deterioreze izolația. Gradul de compactare s-a realizat la gradul de compactare al terenului natural din jur.',
     'redarea în circuit a {subtraversare}', NULL),
    -- T (șanț deschis, cu tub): șanț → gropi → tub → curățare / izolare sudurile tubului → montaj → curățare → izolare → introducere → (4.30a–d) → astupare
    ('subtr_tub', 10, 'SANT', 'conducta', 20, 'cerut', NULL, '{}', '{4.4}',
     'execuție șanț conductă pentru montarea tubului de protecție Dn{dn_tub} și a conductei Dn{dn} care formează subtraversarea {subtraversare} – TRONSON {tronson}',
     'Lucrările de săpătură s-au executat conform proiectului, pe o lungime de aprox. {L_m} m. Șanțul a fost curățat de bolovani, rădăcini și alte corpuri dure, pentru a nu deteriora izolația conductei la lansare.',
     'execuția gropilor de poziție', NULL),
    ('subtr_tub', 20, 'SUBTR_GROPI_POZITIE', 'conducta', 30, 'cerut', NULL, '{}', '{}',
     'execuție gropi de poziție la subtraversarea {subtraversare} – TRONSON {tronson}',
     'Execuția gropilor de poziție a fost realizată respectând cerințele și dimensiunile din proiect.',
     'montarea tubului de protecție Dn{dn_tub}', NULL),
    ('subtr_tub', 30, 'SUBTR_MONTAJ_TUB', 'tub_protectie', 40, 'cerut', NULL, '{proiectant}', '{}',
     'montare tub de protecție Dn{dn_tub}, L = {L_tub_m} m, pentru subtraversarea {subtraversare} – TRONSON {tronson}',
     'Montajul tubului de protecție Dn{dn_tub}, în lungime de {L_tub_m} m, s-a executat conform proiectului.',
     'curățarea și izolarea sudurilor tubului de protecție', '„P sondaj” propus (lanțul cu tub, 4.30).'),
    ('subtr_tub', 40, 'CURATARE_SUDURI', 'tub_protectie', 50, 'de_confirmat', NULL, '{}', '{4.5}',
     'curățare suprafețe metalice din zona sudurilor tubului de protecție – {N_suduri} buc. – subtraversarea {subtraversare} – TRONSON {tronson}',
     'Curățarea suprafețelor metalice s-a realizat prin sablare cu nisip, gradul de curățare al suprafețelor fiind Sa 2 ½.',
     'izolarea sudurilor tubului de protecție', 'În istoric o singură pereche curățare / izolare a sudurilor tubului; de confirmat de CTC.'),
    ('subtr_tub', 50, 'IZOLARE_SUDURI', 'tub_protectie', 60, 'de_confirmat', NULL, '{proiectant}', '{4.7}',
     'izolare porțiuni din zona sudurilor tubului de protecție – {N_suduri} buc. – subtraversarea {subtraversare} – TRONSON {tronson}',
     'Lucrările de izolare s-au executat manual, conform proiectului. Sudurile s-au izolat cu manșoane termocontractile, conform SR EN 12068.',
     'montarea conductei', NULL),
    ('subtr_tub', 60, 'SUBTR_MONTAJ', 'conducta', 70, 'cerut', NULL, '{}', '{4.15}',
     'montare țeavă Dn{dn} ({de_mm} x {grosimi_mm} mm, {marca}) protejată anticoroziv, L = {L_m} m, la subtraversarea {subtraversare} – TRONSON {tronson}',
     'Montajul țevilor Dn{dn} s-a realizat prin sudură cap la cap. Sudurile de montaj s-au realizat conform WPS aprobat și au fost examinate conform programului de control, fiind admise.',
     'curățarea și izolarea sudurilor', NULL),
    ('subtr_tub', 70, 'CURATARE_SUDURI', 'conducta', 80, 'cerut', NULL, '{}', '{4.5}',
     'curățare suprafețe metalice din zona sudurilor – {N_suduri} buc. – subtraversarea {subtraversare} – TRONSON {tronson}',
     'Curățarea suprafețelor metalice s-a realizat prin sablare cu nisip, gradul de curățare al suprafețelor fiind Sa 2 ½.',
     'izolarea sudurilor', NULL),
    ('subtr_tub', 80, 'IZOLARE_SUDURI', 'conducta', 90, 'cerut', NULL, '{proiectant}', '{4.7}',
     'izolare porțiuni de conductă din zona sudurilor – {N_suduri} buc. – subtraversarea {subtraversare} – TRONSON {tronson}',
     'Lucrările de izolare s-au executat manual, conform proiectului. Sudurile s-au izolat cu manșoane termocontractile, conform SR EN 12068.',
     'introducerea conductei prin tubul de protecție', NULL),
    ('subtr_tub', 90, 'SUBTR_INTRODUCERE', 'conducta', 100, 'cerut', NULL, '{proiectant}', '{4.15}',
     'introducere țeavă Dn{dn} ({de_mm} x {grosimi_mm} mm) protejată mecanic, L = {L_m} m, prin tubul de protecție Dn{dn_tub}, L = {L_tub_m} m, izolat și protejat mecanic – subtraversarea {subtraversare} – TRONSON {tronson}',
     'Conducta Dn{dn} ({de_mm} x {grosimi_mm} mm) protejată anticoroziv a fost introdusă în tubul de protecție Dn{dn_tub}, cu elementele distanțiere montate la o distanță între ele de aprox. {pas_distantiere_m} m și câte două distanțiere la capetele tubului de protecție. Spațiul inelar dintre conductă și tubul de protecție a fost etanșat prin montarea burdufurilor.',
     'astuparea șanțului și refacerea căii de comunicație', '„P sondaj” propus (4.30).'),
    ('subtr_tub', 100, 'SUBTR_IZOLARE_TUB', 'tub_protectie', 110, 'de_confirmat', NULL, '{proiectant}', '{4.30a}',
     'izolația și protecția mecanică a tubului de protecție Dn{dn_tub} la subtraversarea {subtraversare} – TRONSON {tronson}',
     'Izolația și protecția mecanică a tubului de protecție s-au executat conform proiectului; rezultatele măsurătorilor sunt consemnate în buletinul de măsurare anexat.',
     'montajul anozilor de zinc', 'Propusă din program; poziția în lanț de confirmat de CTC.'),
    ('subtr_tub', 110, 'SUBTR_ANOZI', 'tub_protectie', 120, 'de_confirmat', NULL, '{proiectant}', '{4.30b}',
     'montajul anozilor de zinc la tubul de protecție al subtraversării {subtraversare} – TRONSON {tronson}',
     'Anozii de zinc s-au montat conform proiectului; rezultatele măsurătorilor sunt consemnate în buletinul de măsurare anexat.',
     'verificarea contactului tub de protecție – conductă', 'Propusă din program; de confirmat de CTC.'),
    ('subtr_tub', 120, 'SUBTR_CONTACT_TUB', 'tub_protectie', 130, 'de_confirmat', NULL, '{proiectant}', '{4.30c}',
     'verificarea contactului tub de protecție – conductă la subtraversarea {subtraversare} – TRONSON {tronson}',
     'Izolarea electrică dintre tubul de protecție și conductă a fost verificată conform proiectului; rezultatele sunt consemnate în buletinul de măsurare anexat.',
     'montarea fibrei optice și a cameretelor', 'Propusă din program; de confirmat de CTC.'),
    ('subtr_tub', 130, 'SUBTR_FIBRA_CAMERETE', 'conducta', 140, 'de_confirmat', NULL, '{proiectant}', '{4.30d}',
     'montarea fibrei optice și a cameretelor la subtraversarea {subtraversare} – TRONSON {tronson}',
     'Fibra optică și cameretele s-au montat conform proiectului.',
     'astuparea șanțului și refacerea căii de comunicație', 'Propusă din program; de confirmat de CTC.'),
    ('subtr_tub', 140, 'ASTUPARE', 'conducta', NULL, 'cerut', NULL, '{}', '{4.25}',
     'astupare șanț conductă la subtraversarea {subtraversare} – TRONSON {tronson}',
     'Lucrările de astupare s-au executat pe toată lungimea șanțului, cu gradul de compactare cerut de proiect.',
     'redarea în circulație a căii de comunicație', NULL),
    -- U: un singur PV pe traversare (după șanț, înaintea lansării pe sectorul ei)
    ('traversare_utilitate', 10, 'TRAVERSARE_UTILITATE', 'conducta', NULL, 'de_confirmat', NULL, '{proiectant}', '{4.20,4.27,4.28,4.29}',
     'traversarea utilității {subtraversare} de către conducta Dn{dn} – TRONSON {tronson}',
     'Distanțele dintre conductă și utilitatea traversată au fost verificate la punctul de intersecție și respectă prevederile proiectului.',
     'lansarea conductei', 'Obiectul vine din registrul traversărilor de utilități (decizia 5c, felie separată); până atunci cerința rămâne „necunoscut”.'),
    -- alte: blocul final (pistonarea), pentru proiectele care o cer
    ('alte', 10, 'PISTONARE', 'conducta', NULL, 'de_confirmat', NULL, '{}', '{}',
     'pistonarea conductei – TRONSON {tronson}',
     'Pistonarea conductei s-a executat conform proiectului.',
     'proba de rezistență și etanșeitate', NULL)
  ) s(lant, ordine, faza, obiect, succ, oblig, cond, sondaj, pccvi, titlu, concl, se, obs);

-- regulile implicite ale profilului Transgaz = deciziile owner-ului din 03.12.2026 (docs/ctc/S4_PVLA.md §4): (1) seria „A” continuă; (2) montajul pe
-- culoar ține loc de lansare până la 31.01.2026, doar cu confirmare pe fiecare PV; (3) patul pe fir + subtraversările cu lest; (3, 4) ciornele le
-- pregătește ERP-ul; (5b) anunțul de 10 zile se verifică. Toleranța de lungime (§5.3) nu e decisă: necunoscut (NULL).
INSERT INTO public.ctc_pvla_reguli_implicite (profil_versiune_id, montaj_echivalat_lansare, montaj_echivalat_pana_la, pat_cerut, restante_ciorne, toleranta_lungime_pct,
    anunt_10_zile, serie_pvla, sursa)
SELECT v.id, 'permis_pana_la', DATE '2026-01-31', 'F_si_L', 'erp', NULL, 'verificat', 'continua_serie_istorica',
       'Deciziile owner-ului din 03.12.2026 (docs/ctc/S4_PVLA.md §4: 1A, 2A, 3A, 4A, 5b); toleranța de lungime nedecisă'
  FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id AND p.cod = 'transgaz' AND v.versiune = 1;

-- modelul PCCVI (programul de control al Lotului 1, varianta de execuție aprobată, cu avizul ISC). Doar roluri (B / E / P / PS / I), fără persoane.
-- Granularitatea nu e scrisă în program: „necunoscut” (o fixează CTC), în afara probelor (avizul ISC: proba pe primul tronson). BM-urile cu tip doar
-- unde caietul de sarcini îl dă (4.5, 4.7, 4.30a–c); alt „+BM” = tip necunoscut (NULL).
INSERT INTO public.ctc_pccvi_model (profil_versiune_id, identificator, ordine, descriere, tip_cerinta, faza_determinanta, formular, semnatari, sondaj_proiectant,
    isc_participa, granularitate, bm_cerute, observatii)
SELECT v.id, m.id_, m.ord, m.descr, m.tip, m.fd, m.form::text[], m.semn::text[], m.sondaj, m.isc, m.gran, m.bm::text[], m.obs
  FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id AND p.cod = 'transgaz' AND v.versiune = 1,
  (VALUES
    ('1',             10, 'Ordin de începere',                                                     'alta',                false, '{fp}',        '{B}',          'nu_se_aplica', 'nu', 'necunoscut', '{}', NULL),
    ('2',             20, 'Predare-primire amplasament',                                           'alta',                false, '{pv}',        '{B,E,P,PS}',   'nu',           'nu', 'necunoscut', '{}', 'În varianta din proiect: fază determinantă cu ISC; în varianta aprobată, nu.'),
    ('3.1',           30, 'Material tubular (și confecții metalice proprii)',                      'receptie_material',   false, '{pv,cc}',     '{E,B}',        'nu_se_aplica', 'nu', 'necunoscut', '{}', NULL),
    ('3.2',           40, 'Teste distructive pe materialul tubular și izolație',                   'alta',                false, '{pv}',        '{E,B,P}',      'da',           'nu', 'necunoscut', '{}', NULL),
    ('3.3',           50, 'Protecția anticorozivă exterioară',                                     'receptie_material',   false, '{pv,cc}',     '{E,B}',        'nu_se_aplica', 'nu', 'necunoscut', '{}', NULL),
    ('3.4',           60, 'Protecția mecanică a izolației',                                        'receptie_material',   false, '{pv}',        '{E,B}',        'nu_se_aplica', 'nu', 'necunoscut', '{}', 'Rubrica FD goală în program.'),
    ('3.5',           70, 'Echipamente, utilaje, instalații, alte materiale',                      'receptie_material',   false, '{pv}',        '{E,B}',        'nu_se_aplica', 'nu', 'necunoscut', '{}', NULL),
    ('3.6',           80, 'Materiale pe bază de certificate și probe de beton',                    'receptie_material',   false, '{bv,pm,cc}',  '{B,E}',        'nu_se_aplica', 'nu', 'necunoscut', '{}', '„PM” nu e definit în legenda programului.'),
    ('4.1',           90, 'Natura terenului de fundare',                                           'lucrare_ascunsa',     false, '{pvla}',      '{B,E,P}',      'nu',           'nu', 'necunoscut', '{}', NULL),
    ('4.2',          100, 'Armare fundații și plăci betonate',                                     'lucrare_ascunsa',     false, '{pvla}',      '{B,E,P}',      'nu',           'nu', 'necunoscut', '{}', NULL),
    ('4.3',          110, 'Aspectul betonului după decofrare',                                     'lucrare_ascunsa',     false, '{pvla}',      '{B,E}',        'nu_se_aplica', 'nu', 'necunoscut', '{}', NULL),
    ('4.4',          120, 'Modul de realizare a șanțului',                                         'lucrare_ascunsa',     false, '{pvla}',      '{E,B}',        'nu_se_aplica', 'nu', 'necunoscut', '{}', NULL),
    ('4.5',          130, 'Curățarea înainte de izolare / vopsire',                                'lucrare_ascunsa',     false, '{pv,bm}',     '{E,B}',        'nu_se_aplica', 'nu', 'necunoscut', '{rugozitate}', NULL),
    ('4.6',          140, 'Izolația anticorozivă în stație fixă',                                  'verificare_izolatie', false, '{pv,bm}',     '{B,E,P}',      'da',           'nu', 'necunoscut', NULL, NULL),
    ('4.7',          150, 'Izolația anticorozivă pe traseu',                                       'lucrare_ascunsa',     false, '{pv,bm}',     '{B,E,P}',      'da',           'nu', 'necunoscut', '{aderenta}', NULL),
    ('4.8',          160, 'Fișa procedeelor de sudare (WPS)',                                      'procedura_sudare',    false, '{ft}',        '{E}',          'nu_se_aplica', 'nu', 'necunoscut', '{}', NULL),
    ('4.9',          170, 'Tabelul sudorilor calificați și copiile calificărilor',                 'calificare_personal', false, '{fp}',        '{E}',          'nu_se_aplica', 'nu', 'necunoscut', '{}', NULL),
    ('4.10',         180, 'Buletine de examinare vizuală (inclusiv remedieri)',                    'examinare_vizuala',   false, '{bv}',        '{E}',          'nu_se_aplica', 'nu', 'necunoscut', '{}', NULL),
    ('4.11',         190, 'Buletine NDT (RT / UT / MT / PT, inclusiv remedieri)',                  'control_ndt',         false, '{bm}',        '{E}',          'nu_se_aplica', 'nu', 'necunoscut', NULL, NULL),
    ('4.12',         200, 'Jurnalul sudurilor (tabelul de execuție)',                              'examinare_vizuala',   false, '{fp}',        '{E}',          'nu_se_aplica', 'nu', 'necunoscut', '{}', NULL),
    ('4.13',         210, 'Teste distructive pe suduri și pe materialul tubular',                  'alta',                false, '{pv}',        '{E,B,P}',      'da',           'nu', 'necunoscut', '{}', NULL),
    ('4.14',         220, 'Continuitatea izolației înainte de lansarea în șanț',                   'verificare_izolatie', false, '{pv,bm}',     '{E,B}',        'nu_se_aplica', 'nu', 'necunoscut', NULL, 'PVV (S5).'),
    ('4.15',         230, 'Lansarea și montarea conductei în poziția definitivă',                  'lucrare_ascunsa',     false, '{pvla}',      '{E,B}',        'nu_se_aplica', 'nu', 'necunoscut', '{}', NULL),
    ('4.16',         240, 'Izolația la sudurile de întregire',                                     'verificare_izolatie', false, '{pv,bm}',     '{E,B}',        'nu_se_aplica', 'nu', 'necunoscut', NULL, NULL),
    ('4.17',         250, 'Prizele de pământare',                                                  'alta',                false, '{pv,bm}',     '{E,B}',        'nu_se_aplica', 'nu', 'necunoscut', NULL, NULL),
    ('4.18',         260, 'Anozi reactivi de zinc',                                                'alta',                false, '{pv,bm}',     '{E,B}',        'nu_se_aplica', 'nu', 'necunoscut', NULL, NULL),
    ('4.19',         270, 'Examinare vizuală și NDT la sudurile de întregire',                     'control_ndt',         false, '{bv,bm}',     '{E}',          'nu_se_aplica', 'nu', 'necunoscut', NULL, NULL),
    ('4.20',         280, 'Distanțele față de alte conducte și obiective subterane',               'lucrare_ascunsa',     false, '{pv}',        '{E,B}',        'nu_se_aplica', 'nu', 'necunoscut', '{}', NULL),
    ('4.21',         290, 'Cota de fundare pentru construcții și suporți',                         'lucrare_ascunsa',     false, '{pvla}',      '{E,B}',        'nu_se_aplica', 'nu', 'necunoscut', '{}', NULL),
    ('4.22',         300, 'Prizele anodice',                                                       'alta',                false, '{pv}',        '{E,B}',        'nu_se_aplica', 'nu', 'necunoscut', '{}', NULL),
    ('4.23',         310, 'Stația de robinete',                                                    'faza_determinanta',   true,  '{pv}',        '{E,B,P,I}',    'nu',           'nu', 'necunoscut', '{}', 'Programul cere ISC; avizul ISC participă doar la proba pe primul tronson.'),
    ('4.24',         320, 'Echipamente',                                                           'receptie_material',   false, '{pv}',        '{E,B}',        'nu_se_aplica', 'nu', 'necunoscut', '{}', NULL),
    ('4.25',         330, 'Astuparea șanțului și aducerea terenului la condițiile inițiale',       'lucrare_ascunsa',     false, '{pv}',        '{E,B}',        'nu_se_aplica', 'nu', 'necunoscut', '{}', NULL),
    ('4.26',         340, 'Traversări de canale: adâncimea șanțului înainte de lansare',          'lucrare_ascunsa',     false, '{pvla}',      '{E,B,P}',      'da',           'nu', 'necunoscut', '{}', NULL),
    ('4.27',         350, 'Traversări de conducte de fluide inflamabile',                          'lucrare_ascunsa',     false, '{pv}',        '{E,B,P}',      'da',           'nu', 'necunoscut', '{}', NULL),
    ('4.28',         360, 'Traversări de conducte de apă, de irigații, canalizări',                'lucrare_ascunsa',     false, '{pv}',        '{E,B,P}',      'da',           'nu', 'necunoscut', '{}', NULL),
    ('4.29',         370, 'Traversări de cabluri electrice și de comunicații',                     'lucrare_ascunsa',     false, '{pv}',        '{E,B,P}',      'da',           'nu', 'necunoscut', '{}', NULL),
    ('4.30a',        380, 'Drum / cale ferată cu tub: izolația și protecția mecanică a tubului',   'lucrare_ascunsa',     false, '{pvla,bm}',   '{E,B,P}',      'da',           'nu', 'necunoscut', '{izolatie_tub}', NULL),
    ('4.30b',        390, 'Drum / cale ferată cu tub: montajul anozilor de zinc',                  'lucrare_ascunsa',     false, '{pvla,bm}',   '{E,B,P}',      'da',           'nu', 'necunoscut', '{anozi}', NULL),
    ('4.30c',        400, 'Drum / cale ferată cu tub: contactul tub de protecție – conductă',      'lucrare_ascunsa',     false, '{pvla,bm}',   '{E,B,P}',      'da',           'nu', 'necunoscut', '{contact_tub}', NULL),
    ('4.30d',        410, 'Drum / cale ferată cu tub: montarea fibrei optice și a cameretelor',    'lucrare_ascunsa',     false, '{pvla}',      '{E,B,P}',      'da',           'nu', 'necunoscut', '{}', NULL),
    ('4.31',         420, 'Fibra optică la firul liniar',                                          'lucrare_ascunsa',     false, '{pvla}',      '{E,B,P}',      'da',           'nu', 'necunoscut', '{}', NULL),
    ('5 rezistenta', 430, 'Proba de rezistență (diagramă)',                                        'proba_presiune',      true,  '{pv}',        '{I,B,E,P}',    'nu',           'partial', 'proba', '{}', 'Avizul ISC: participă doar la proba pe primul tronson.'),
    ('5 etanseitate',440, 'Proba de etanșeitate (diagramă)',                                       'proba_presiune',      true,  '{pv}',        '{I,B,E,P}',    'nu',           'partial', 'proba', '{}', 'Avizul ISC: participă doar la proba pe primul tronson.'),
    ('6',            450, 'Controlul izolației după astupare',                                     'verificare_izolatie', false, '{pv,bm}',     '{B,P}',        'nu',           'nu', 'necunoscut', NULL, 'Al beneficiarului.'),
    ('7',            460, 'Eficiența protecției catodice',                                         'alta',                false, '{pv,bm}',     '{B,P}',        'nu',           'nu', 'necunoscut', NULL, 'Al beneficiarului.'),
    ('8',            470, 'Recepția (HG 273/1994 + HG 940/2006)',                                  'alta',                false, NULL,          '{B,E,P,PS,I}', 'nu',           'necunoscut', 'necunoscut', '{}', 'E / P / PS / I au statut de invitați; în afara cărții de execuție.')
  ) m(id_, ord, descr, tip, fd, form, semn, sondaj, isc, gran, bm, obs);

-- ─── 10. Postcondiții ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_alt text; v_n integer; v_rau text;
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
                                     'fn_ctc_doc_sursa_garda',
                                     'fn_ctc_sudare_optiuni', 'fn_ctc_poansoane_parseaza', 'fn_ctc_sudare_procedura_garda', 'fn_ctc_sudare_wps_wpqr_garda',
                                     'fn_ctc_sudare_poanson_garda', 'fn_ctc_sudare_domeniu_garda', 'fn_ctc_sudare_executie_garda', 'fn_ctc_sudare_sudor_garda',
                                     'fn_ctc_sudare_intentie_garda', 'fn_ctc_sudare_istoric_scrie', 'fn_ctc_sudare_refuz_stergere', 'fn_ctc_sudare_intentie',
                                     'fn_ctc_titulari_perioade_interne', 'fn_ctc_titulari_interne', 'fn_ctc_procedura_adauga', 'fn_ctc_procedura_scan',
                                     'fn_ctc_procedura_retrage', 'fn_ctc_poanson_adauga', 'fn_ctc_poanson_inchide', 'fn_ctc_poanson_retrage', 'fn_ctc_domeniu_confirma',
                                     'fn_ctc_executie_salveaza', 'fn_ctc_executie_retrage', 'fn_ctc_sudor_adauga', 'fn_ctc_sudor_retrage', 'fn_ctc_sudori_persoane',
                                     'fn_ctc_sudori_propune', 'fn_ctc_sudori_verificare', 'fn_ctc_titulari', 'fn_ctc_semnatari_perioade', 'fn_ctc_semnatari_verifica',
                                     'fn_ctc_subtraversari_optiuni', 'fn_ctc_subtraversari_planse_valide', 'fn_ctc_subtraversare_garda',
                                     'fn_ctc_subtraversare_intentie_garda', 'fn_ctc_subtraversare_istoric_scrie', 'fn_ctc_subtraversare_refuz_stergere',
                                     'fn_ctc_subtraversare_intentie', 'fn_ctc_subtraversare_salveaza', 'fn_ctc_subtraversare_anuleaza'];
  -- funcțiile NOI (după nume) și funcțiile din afara lor pe care le pot chema (lista exactă, nu prefix)
  v_noi constant text[] := ARRAY['fn_ctc_pvla_optiuni', 'fn_ctc_pvla_lista', 'fn_ctc_pvla_submultime', 'fn_ctc_pvla_text_campuri', 'fn_ctc_pvla_text_tranzitie',
                                 'fn_ctc_pvla_reguli_valide', 'fn_ctc_pccvi_coloane_valide', 'fn_ctc_pvla_lant_subtraversare', 'fn_ctc_pvla_text_garda',
                                 'fn_ctc_pvla_reguli_garda', 'fn_ctc_pvla_pccvi_garda', 'fn_ctc_pccvi_coloane_garda', 'fn_ctc_pvla_intentie_garda',
                                 'fn_ctc_pvla_refuz_stergere', 'fn_ctc_pvla_intentie', 'fn_ctc_pvla_titular', 'fn_ctc_pvla_text_problema',
                                 'fn_ctc_pvla_rolurile_mele', 'fn_ctc_pvla_text_propune', 'fn_ctc_pvla_text_decide', 'fn_ctc_pvla_reguli_noua',
                                 'fn_ctc_pvla_pccvi_leaga', 'fn_ctc_pvla_pccvi_retrage', 'fn_ctc_pvla_pccvi_preia_model', 'fn_ctc_pccvi_coloane_salveaza'];
  v_permise constant text[] := ARRAY['fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_executie_proiect_permis', 'fn_sud_drept', '_hr_azi', 'fn_ctc_config_optiuni',
                                     'fn_ctc_pccvi_tipuri', 'fn_ctc_titulari_interne'];
BEGIN
  -- funcțiile noi: limbaj / definer / volatil / strict / leakproof / search_path / proprietar / drepturi EXACTE; amprenta S0a înlocuită: aceleași atribute
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_ctc_pvla_optiuni()', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_lista(text)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_submultime(text[], text)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_text_campuri(text)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_text_tranzitie(text, text)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_reguli_valide(jsonb)', 'plpgsql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pccvi_coloane_valide(jsonb)', 'plpgsql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_lant_subtraversare(text, text)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_text_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_reguli_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_pccvi_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pccvi_coloane_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_intentie_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_refuz_stergere()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_intentie(uuid, text, text)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_titular(bigint, text)', 'sql', true, 's', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_text_problema(bigint, text, text, text, text, text, text)', 'plpgsql', false, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_rolurile_mele(bigint)', 'plpgsql', true, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_text_propune(uuid, bigint, text, text, text, text, text, text, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_text_decide(uuid, bigint, text, text, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_reguli_noua(uuid, bigint, integer, jsonb, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_pccvi_leaga(uuid, bigint, text, text, text, bigint)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_pccvi_retrage(uuid, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_pccvi_preia_model(uuid, bigint)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pccvi_coloane_salveaza(uuid, bigint, integer, jsonb)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pccvi_amprenta(bigint)', 'sql', false, 's', 'authenticated:EXECUTE, postgres:EXECUTE')
    ) v(fn, limbaj, definer, volatil, acl) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                    WHERE p.oid = to_regprocedure(r.fn) AND l.lanname = r.limbaj AND p.prosecdef = r.definer AND p.provolatile::text = r.volatil
                      AND p.prokind::text = 'f' AND NOT p.proisstrict AND NOT p.proleakproof
                      AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                      AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                             SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                    || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) = r.acl) THEN
      RAISE EXCEPTION '20270131a: postconditie: functia % (limbaj / definer / volatil / strict / leakproof / search_path / owner / drepturi exacte)', r.fn;
    END IF;
  END LOOP;
  -- inventarul fn_ctc_%: cele 89 de dinainte (o singură supraîncărcare fiecare dintre cele 9 S6 + amprenta) + EXACT cele 25 noi, câte una
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_n <> 25 OR EXISTS (SELECT 1 FROM unnest(v_noi) x WHERE (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = x) <> 1)
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_ctc_pccvi_amprenta') <> 1 THEN
    RAISE EXCEPTION '20270131a: postconditie: % functii fn_ctc_ noi (asteptat exact cele 25, cate una)', v_n;
  END IF;
  -- funcțiile noi (+ amprenta) cheamă (în afara pg_catalog) DOAR auth.uid(), funcțiile noi și cele permise (după nume); nimic dinamic, nimic izo_ / sud_ / S6.
  -- Perimetru (ca 20270130a): verificare LEXICALĂ a formei nume"?<spații>(. Riscuri reziduale declarate: un comentariu între nume și „(”, casturi / operatori.
  SELECT string_agg(DISTINCT p2.oid::regprocedure::text, ', ') INTO v_alt
    FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc, '([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[(]', 'g') w
    JOIN pg_proc p2 ON lower(p2.proname) = lower(w[1]) AND p2.oid <> p.oid
   WHERE p.pronamespace = 'public'::regnamespace AND (p.proname = ANY (v_noi) OR p.proname = 'fn_ctc_pccvi_amprenta')
     AND p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
     AND p2.oid IS DISTINCT FROM to_regprocedure('auth.uid()')
     AND NOT (p2.pronamespace = 'public'::regnamespace AND (p2.proname = ANY (v_noi) OR p2.proname = ANY (v_permise)));
  IF v_alt IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname = ANY (v_noi) OR p.proname = 'fn_ctc_pccvi_amprenta')
                  AND (regexp_replace(p.prosrc, '''execute''', '', 'gi') ~* '[[:<:]]execute[[:>:]]' OR p.prosrc ~* '(fn_)?izo_|[[:<:]]sud_|ctc_subtravers')) THEN
    RAISE EXCEPTION '20270131a: postconditie: functiile noi cheama in afara auth.uid(), a functiilor noi si a celor permise: %', coalesce(v_alt, 'cod dinamic sau nume din Izometrie / NDT / S6');
  END IF;
  -- tabelele noi: RLS activ, fără FORCE, proprietar postgres, drepturile EXACTE (authenticated doar SELECT), fără drepturi pe coloane, o politică exactă
  FOR r IN SELECT * FROM (VALUES
      ('ctc_pvla_faze', 'fn_ctc_drept(false)'), ('ctc_pvla_lanturi', 'fn_ctc_drept(false)'), ('ctc_pvla_reguli_implicite', 'fn_ctc_drept(false)'),
      ('ctc_pccvi_model', 'fn_ctc_drept(false)'), ('ctc_pvla_intentii', '((creat_de = auth.uid()) AND fn_ctc_drept(false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_pvla_texte', '(fn_ctc_carte_drept(carte_id, false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_pvla_reguli', '(fn_ctc_carte_drept(carte_id, false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_pvla_pccvi', '(fn_ctc_carte_drept(carte_id, false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_pccvi_coloane', '(fn_ctc_carte_drept(carte_id, false) AND fn_executie_proiect_permis(proiect_id, false))')) v(t, pol) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || r.t) AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity
                     AND pg_get_userbyid(c.relowner) = 'postgres'
                     AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                   || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                              FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                         = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE')
       OR EXISTS (SELECT 1 FROM pg_attribute att WHERE att.attrelid = to_regclass('public.' || r.t) AND att.attnum > 0 AND NOT att.attisdropped AND att.attacl IS NOT NULL)
       OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t)) <> 1
       OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) AND p.polname = r.t || '_select' AND p.polcmd::text = 'r' AND p.polpermissive
                        AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL AND pg_get_expr(p.polqual, p.polrelid) = r.pol) THEN
      RAISE EXCEPTION '20270131a: postconditie: tabelul % (RLS / proprietar / drepturi exacte / politica)', r.t;
    END IF;
  END LOOP;
  -- trigger-ele noi: 23 (5 gărzi + 18 de refuz), toate active; pe tabelele S0a, niciunul nou
  IF (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgenabled::text = 'O'
        AND tg.tgrelid IN (SELECT to_regclass('public.' || t) FROM unnest(ARRAY['ctc_pvla_faze', 'ctc_pvla_lanturi', 'ctc_pvla_reguli_implicite', 'ctc_pccvi_model',
                                                                              'ctc_pvla_intentii', 'ctc_pvla_texte', 'ctc_pvla_reguli', 'ctc_pvla_pccvi', 'ctc_pccvi_coloane']) t)) <> 23
     OR (SELECT count(*) FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_pccvi_randuri'::regclass AND NOT tg.tgisinternal) <> 3
     OR (SELECT count(*) FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_carti'::regclass AND NOT tg.tgisinternal AND tg.tgname LIKE 'trg\_ctc\_pvla%') <> 0 THEN
    RAISE EXCEPTION '20270131a: postconditie: trigger-ele S4a (asteptat 23 active pe tabelele noi, niciunul pe S0a)';
  END IF;
  -- listele: lanțurile, rolurile de bază ⊆ rolurile S0b ale poziției p2_pvla; tranzițiile; derivarea lanțului pe TOATE combinațiile S6 (+ valori străine)
  IF public.fn_ctc_pvla_lista('lanturi') IS DISTINCT FROM ARRAY['fir_curent', 'subtr_lest', 'subtr_tub', 'traversare_utilitate', 'alte']
     OR NOT EXISTS (SELECT 1 FROM public.ctc_profil_pozitii pp JOIN public.ctc_profil_versiuni v ON v.id = pp.profil_versiune_id JOIN public.ctc_profiluri p ON p.id = v.profil_id
                     WHERE p.cod = 'transgaz' AND v.versiune = 1 AND pp.cod = 'p2_pvla' AND pp.roluri_semnatari @> public.fn_ctc_pvla_lista('roluri_baza')
                       AND public.fn_ctc_pvla_lista('roluri_baza') @> pp.roluri_semnatari)
     OR NOT public.fn_ctc_pvla_text_tranzitie('propus', 'aprobat_ctc_rte') OR NOT public.fn_ctc_pvla_text_tranzitie('aprobat', 'inlocuit')
     OR public.fn_ctc_pvla_text_tranzitie('propus', 'aprobat') OR public.fn_ctc_pvla_text_tranzitie('respins', 'propus') OR public.fn_ctc_pvla_text_tranzitie(NULL, 'propus')
     OR public.fn_ctc_pvla_text_tranzitie('aprobat_ctc_rte', 'propus') OR public.fn_ctc_pvla_text_tranzitie('inlocuit', 'aprobat')
     OR public.fn_ctc_pvla_lant_subtraversare('lest', 'sapatura_deschisa') IS DISTINCT FROM 'subtr_lest'
     OR public.fn_ctc_pvla_lant_subtraversare('tub_protectie', 'sapatura_deschisa') IS DISTINCT FROM 'subtr_tub'
     OR public.fn_ctc_pvla_lant_subtraversare('fir_curent', 'sapatura_deschisa') IS DISTINCT FROM 'fir_curent'
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['lest', 'tub_protectie', 'fir_curent', 'necunoscut', 'altceva', NULL]) t, unnest(ARRAY['foraj_orizontal', 'necunoscut', 'altceva', NULL]) m
                 WHERE public.fn_ctc_pvla_lant_subtraversare(t, m) IS DISTINCT FROM 'necunoscut')
     OR public.fn_ctc_pvla_lant_subtraversare('necunoscut', 'sapatura_deschisa') IS DISTINCT FROM 'necunoscut'
     OR public.fn_ctc_pvla_text_campuri('a {L_m} b {tronson} {L_m}') IS DISTINCT FROM ARRAY['L_m', 'tronson']
     OR public.fn_ctc_pvla_text_campuri('a {L_m b') IS NOT NULL OR public.fn_ctc_pvla_text_campuri('a } b') IS NOT NULL OR public.fn_ctc_pvla_text_campuri('{1x}') IS NOT NULL
     OR NOT public.fn_ctc_pvla_reguli_valide('{"montaj_echivalat_lansare": "permis_pana_la", "montaj_echivalat_pana_la": "2026-01-31", "pat_cerut": "F_si_L", "restante_ciorne": "erp", "toleranta_lungime_pct": "necunoscut", "anunt_10_zile": "verificat", "serie_pvla": "continua_serie_istorica"}')
     OR public.fn_ctc_pvla_reguli_valide('{"montaj_echivalat_lansare": "interzis", "montaj_echivalat_pana_la": "2026-01-31", "pat_cerut": "F_si_L", "restante_ciorne": "erp", "toleranta_lungime_pct": 5, "anunt_10_zile": "verificat", "serie_pvla": "serie_noua"}')
     OR public.fn_ctc_pvla_reguli_valide('{"montaj_echivalat_lansare": "interzis", "montaj_echivalat_pana_la": null, "pat_cerut": "F_si_L", "restante_ciorne": "erp", "toleranta_lungime_pct": 5.123, "anunt_10_zile": "verificat", "serie_pvla": "serie_noua"}')
     OR NOT public.fn_ctc_pccvi_coloane_valide('{"formular": ["pv", "bm"], "semnatari": ["E", "B"], "sondaj_proiectant": "nu_se_aplica", "isc_participa": "nu", "granularitate": "necunoscut", "bm_cerute": null}')
     OR public.fn_ctc_pccvi_coloane_valide('{"formular": ["pv", "pv"], "semnatari": null, "sondaj_proiectant": "nu", "isc_participa": "nu", "granularitate": "sector", "bm_cerute": []}') THEN
    RAISE EXCEPTION '20270131a: postconditie: listele S4a / rolurile p2_pvla / tranzitiile / derivarea lantului / validatoarele pe cazuri';
  END IF;
  -- catalogul: 22 de faze, 34 de pași (10 F + 8 L + 14 T + 1 U + 1 alte), succesorul = pasul următor din același lanț (sau NULL la ultimul), textele
  -- modelului valide față de catalog (aceeași funcție ca RPC-ul), rândurile PCCVI propuse = identificatori ai modelului, fără dubluri; implicitele = deciziile
  SELECT string_agg(l.lant || ':' || n, ',' ORDER BY l.lant) INTO v_rau FROM (SELECT lant, count(*) AS n FROM public.ctc_pvla_lanturi GROUP BY lant) l;
  IF (SELECT count(*) FROM public.ctc_pvla_faze) <> 22 OR v_rau IS DISTINCT FROM 'alte:1,fir_curent:10,subtr_lest:8,subtr_tub:14,traversare_utilitate:1'
     OR EXISTS (SELECT 1 FROM public.ctc_pvla_lanturi l
                 WHERE l.succesor_ordine IS DISTINCT FROM (SELECT min(x.ordine) FROM public.ctc_pvla_lanturi x
                                                            WHERE x.profil_versiune_id = l.profil_versiune_id AND x.lant = l.lant AND x.ordine > l.ordine))
     OR EXISTS (SELECT 1 FROM public.ctc_pvla_lanturi l
                 WHERE public.fn_ctc_pvla_text_problema(l.profil_versiune_id, l.lant, l.faza_cod, l.obiect, l.titlu_model, l.concluzie_model, l.se_poate_model) IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.ctc_pvla_lanturi l, unnest(l.pccvi_ref) x
                 WHERE NOT EXISTS (SELECT 1 FROM public.ctc_pccvi_model m WHERE m.profil_versiune_id = l.profil_versiune_id AND m.identificator = x))
     OR EXISTS (SELECT 1 FROM public.ctc_pvla_lanturi l WHERE cardinality(l.pccvi_ref) <> (SELECT count(DISTINCT x) FROM unnest(l.pccvi_ref) x))
     OR EXISTS (SELECT 1 FROM public.ctc_pvla_faze f WHERE NOT EXISTS (SELECT 1 FROM public.ctc_pvla_lanturi l WHERE l.profil_versiune_id = f.profil_versiune_id AND l.faza_cod = f.cod))
     OR (SELECT count(*) FROM public.ctc_pccvi_model) <> 47
     OR (SELECT count(*) FROM public.ctc_pvla_reguli_implicite ri WHERE ri.montaj_echivalat_lansare = 'permis_pana_la' AND ri.montaj_echivalat_pana_la = DATE '2026-01-31'
           AND ri.pat_cerut = 'F_si_L' AND ri.restante_ciorne = 'erp' AND ri.toleranta_lungime_pct IS NULL AND ri.anunt_10_zile = 'verificat'
           AND ri.serie_pvla = 'continua_serie_istorica') <> 1
     OR (SELECT count(*) FROM public.ctc_pvla_reguli_implicite) <> 1 THEN
    RAISE EXCEPTION '20270131a: postconditie: catalogul (faze / pasi pe lanturi % / succesori / textele modelului / PCCVI propus / modelul / implicitele)', coalesce(v_rau, '-');
  END IF;
  -- tabelele cărții goale; datele PCCVI și amprentele pe fiecare carte NESCHIMBATE (corpul nou fără coloane = corpul S0a)
  IF (SELECT count(*) FROM public.ctc_pvla_texte) + (SELECT count(*) FROM public.ctc_pvla_reguli) + (SELECT count(*) FROM public.ctc_pvla_pccvi)
     + (SELECT count(*) FROM public.ctc_pccvi_coloane) + (SELECT count(*) FROM public.ctc_pvla_intentii) <> 0
     OR (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_pccvi_randuri x)
        || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(k)::text, '|' ORDER BY k.carte_id), '')) FROM public.ctc_pccvi_confirmari k)
        IS DISTINCT FROM current_setting('gazpet.s4a_pccvi')
     OR (SELECT coalesce(string_agg(c.id || '=' || coalesce(public.fn_ctc_pccvi_amprenta(c.id), '-'), ',' ORDER BY c.id), '') FROM public.ctc_carti c)
        IS DISTINCT FROM current_setting('gazpet.s4a_amprente') THEN
    RAISE EXCEPTION '20270131a: postconditie: datele PCCVI / amprentele pe carte s-au schimbat sau tabelele cartii nu sunt goale';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270131a_ctc_pvla_catalog:' || txid_current() THEN
    RAISE EXCEPTION '20270131a: garda final invalida';
  END IF;
  RAISE NOTICE '20270131a: sfarsit la % ms de la BEGIN, % ms de la blocarea tintelor', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
