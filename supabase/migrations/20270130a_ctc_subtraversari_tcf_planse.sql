-- Version 20270130120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   PLAFONUL EXTINS (15000 ms, doar în fereastra 21:00–06:00 Europe/Bucharest sau ziua cu acordul owner-ului dat runnerului, docs/LIVRARE_L15_V2.md §7 / §9),
--   aceeași regulă ca 20270129a (garda pe clonă ~1,9 s; producția a depășit de două ori plafonul standard la S9a). Manifestul .l15.tsv îl generează
--   coordonatorul pe clonă (scripts/livrare_l15_manifest.sh --iesire); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai runnerului):
--   supabase/tests/20270130a_ctc_subtraversari_tcf_planse.l15.obiecte.tsv. Preview pe producție (doar citire): supabase/tests/20270130a_ctc_subtraversari_tcf_planse_preview.sql.
--   Dry-run pe clonă după aplicare (ROLLBACK): supabase/tests/20270130a_ctc_subtraversari_tcf_planse_dryrun.sql. Proba locală: scripts/pglite/test_ctc_subtraversari_tcf_planse_local.mjs.
-- 20270130a_ctc_subtraversari_tcf_planse — CTC S6+: corecturile registrului subtraversărilor după răspunsurile inginerului CTC (02.12.2026)
--   (contractul: docs/ctc/S6_SUBTRAVERSARI.md §8). Vine DUPĂ 20270129a (S6, aplicată pe producție 02.12.2026; registrul gol), pe care o cere EXACT în $pre$.
-- Ce face:
--   1. Codul de cale ferată devine TCF (Traversare Cale Ferată): categoriile = TA (traversare apă), TD (traversare drum), THC (traversare canal hidrografic),
--      TCF; „CF” nu mai e acceptat (forma codului, CHECK-urile, RPC-ul, textele). Codul rămâne fără literă la final (litera ține de numele drumului).
--      Rânduri existente cu CF: REFUZ în $pre$, după lock (nimic schimbat) — migrarea NU recodifică date (o recodificare automată ar scrie un istoric fără
--      cont logat și ar rescrie și rândurile anulate, finale). Pe producție registrul e gol (preview-ul numără); un CF apărut între timp îl decide omul.
--   2. Planșele: de la una (plansa text) la o LISTĂ pe subtraversare (planse jsonb, NOT NULL, implicit []): fiecare element = {numar, fel}, numărul planșei
--      (1…60 de caractere, fără alb la capete) și felul (detaliu_executie / plan_situatie / altul / necunoscut — „necunoscut” explicit), cel mult 20, fără
--      numere repetate (fără deosebire de majuscule); lista goală = nicio planșă cunoscută. Forma = O SINGURĂ funcție (fn_ctc_subtraversari_planse_valide,
--      L19), chemată de CHECK și de RPC. Lista se scrie în același RPC de salvare (o intenție = un RPC, L02), deci păstrează regulile de azi: versiune + 1
--      cu motiv la orice modificare, istoricul (rândul de dinainte / de după), CAS, cheia de intenție, nimic șters.
--      Planșa unică de azi trece în listă FĂRĂ PIERDERE: plansa = X → [{numar: X, fel: necunoscut}], NULL → [] (ALTER COLUMN … TYPE … USING: aceeași
--      coloană, aceeași poziție; nu e o modificare a datelor, deci fără versiune nouă și fără rând de istoric; postcondiția o dovedește rând cu rând).
--   3. fn_ctc_subtraversari_optiuni: categoriile TCF, denumirile categoriilor (categorii_denumiri: textele de ajutor, THC = Traversare canal hidrografic),
--      felurile planșelor și plafoanele listei. Restul listelor neschimbate (metoda rămâne: decizia owner-ului).
--   4. fn_ctc_subtraversare_salveaza: semnătura nouă (p_planse jsonb în locul lui p_plansa text; aceeași poziție); corpul = cel din 20270129a cu TCF + lista.
--      Semnătura veche se scoate (DROP): un client vechi primește „funcția nu există” (PGRST202), nu o scriere pe jumătate. Ordinea livrării: (1) această
--      migrare, (2) imediat merge-ul PR-ului de ecran (fila arată și editează lista; „încă neactiv” cât lipsește).
-- Neschimbate (amprentele din 20270129a cerute în $pre$ și reverificate în $post$): garda, cheile de intenție, istoricul, refuzul ștergerii, anularea,
--   politicile, drepturile, indexurile, trigger-ele, tabelele de chei și de istoric. Dreptul / identitatea / lock-urile RPC-ului: ca în 20270129a.
-- Lock-uri (L01 / L06): $pre$ ia LOCK TABLE ctc_subtraversari ACCESS EXCLUSIVE NOWAIT (ocupat = 55P03, nimic schimbat) ÎNAINTEA verificării datelor (CF,
--   planșele), ținut până la COMMIT; e singurul tabel schimbat și singurul lock puternic (RPC-urile iau cheia → ctc_carti → configurația → unitatea →
--   subtraversarea: niciun ciclu posibil cu un singur lock al migrării). Un RPC vechi blocat pe tabel continuă după COMMIT cu corpul vechi și pică la
--   coloana plansa (nimic scris, cheia lui anulată odată cu tranzacția).
-- IZO_PORTI: neatins — se schimbă doar ctc_subtraversari și funcțiile fn_ctc_subtravers*; nimic izo_* / executie_* (legătura cu sudurile rămâne doar TD, în ecran)
-- Revenire: supabase/revenire/20270130a_ctc_subtraversari_tcf_planse_ROLLBACK.sql (repune 20270129a VERBATIM; refuză cu un cod TCF sau cu o listă care nu
--   încape în planșa unică: mai multe planșe sau un fel cunoscut).
-- Funcțiile fn_ctc_ STRĂINE (existente, neatinse) sunt EXACT cele 80 din 20270129a; cele 8 ale 20270129a sunt cerute cu detaliul livrat (v_s6).
DO $pre$
DECLARE v_plafon text; r record; v_necunoscute text; v_are jsonb; v_rau text; v_n bigint;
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
                                     'fn_ctc_sudori_propune', 'fn_ctc_sudori_verificare', 'fn_ctc_titulari', 'fn_ctc_semnatari_perioade', 'fn_ctc_semnatari_verifica'];
  v_s6 constant text[] := ARRAY['fn_ctc_subtraversari_optiuni', 'fn_ctc_subtraversare_garda', 'fn_ctc_subtraversare_intentie_garda',
                                'fn_ctc_subtraversare_istoric_scrie', 'fn_ctc_subtraversare_refuz_stergere', 'fn_ctc_subtraversare_intentie',
                                'fn_ctc_subtraversare_salveaza', 'fn_ctc_subtraversare_anuleaza'];
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270130a_ctc_subtraversari_tcf_planse:' || txid_current() THEN
    RAISE EXCEPTION '20270130a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270130a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270130a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270130a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270130a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270129a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270130a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('auth.uid()') IS NULL THEN RAISE EXCEPTION '20270130a: auth.uid() lipseste'; END IF;
  IF to_regclass('public.ctc_subtraversari') IS NULL OR to_regclass('public.ctc_subtraversari_intentii') IS NULL OR to_regclass('public.ctc_subtraversari_istoric') IS NULL THEN
    RAISE EXCEPTION '20270130a: 20270129a (S6) nu e aplicata: lipsesc tabelele ctc_subtraversari*; nimic schimbat';
  END IF;
  -- obiectele noi nu există (reaplicare = refuz)
  IF to_regprocedure('public.fn_ctc_subtraversari_planse_valide(jsonb)') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_ctc_subtraversari_planse_valide')
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ctc_subtraversari'::regclass AND a.attname = 'planse' AND NOT a.attisdropped) THEN
    RAISE EXCEPTION '20270130a: obiectele exista deja (reaplicare)';
  END IF;
  -- S0a (20270122a) / 20261209a: funcțiile de drept chemate de RPC-ul rescris, cu corpurile livrate (aceleași amprente ca în 20270129a)
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_ctc_drept(boolean)', '124242759e54cc879530f250ad86f561', 'sql', 's', true, true),
          ('public.fn_ctc_carte_drept(bigint, boolean)', '789f7a6b36a3743a8784fc5ced610583', 'sql', 's', true, true),
          ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155', 'sql', 's', true, true)
        ) a(semnatura, amprenta, limbaj, vol, definer, exec_auth)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM a.limbaj
           OR p.provolatile::text IS DISTINCT FROM a.vol OR p.prosecdef IS DISTINCT FROM a.definer
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.exec_auth
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270130a: 20270122a (S0a) / fn_executie_proiect_permis lipsesc sau nu au amprentele livrate; nimic schimbat';
  END IF;
  -- în afara celor 80 străine și a celor 8 ale 20270129a (după nume), nicio altă fn_ctc_%
  SELECT string_agg(p.proname::text, ', ' ORDER BY p.proname::text) INTO v_necunoscute FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine) AND p.proname <> ALL (v_s6);
  IF v_necunoscute IS NOT NULL THEN
    RAISE EXCEPTION '20270130a: functii fn_ctc_ necunoscute (in afara celor 80 straine si a celor 8 din 20270129a): %; nimic schimbat', v_necunoscute;
  END IF;
  -- 20270129a aplicată EXACT: detaliul celor 8 funcții (= blocul DETALII din revenirea 20270129a, câmp cu câmp), o singură supraîncărcare fiecare
  FOR r IN SELECT * FROM (VALUES
      -- >>> STARE 20270129a (= DETALII din supabase/revenire/20270129a_ctc_subtraversari_ROLLBACK.sql; verificat de proba PGlite)
      ('fn_ctc_subtraversari_optiuni()', 'fn_ctc_subtraversari_optiuni', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd46b51166fe4ae8ed9c92054765fb687')),
      ('fn_ctc_subtraversare_garda()', 'fn_ctc_subtraversare_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '92c12e8f269fa5e3e9e2ad69dfda0b67')),
      ('fn_ctc_subtraversare_intentie_garda()', 'fn_ctc_subtraversare_intentie_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'a65f8b7171440053422798985322feaa')),
      ('fn_ctc_subtraversare_istoric_scrie()', 'fn_ctc_subtraversare_istoric_scrie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '694edc21412339db2b6dd341e2db3491')),
      ('fn_ctc_subtraversare_refuz_stergere()', 'fn_ctc_subtraversare_refuz_stergere', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '063fd446d26625f313c6667de57b8833')),
      ('fn_ctc_subtraversare_intentie(uuid,text,text)', 'fn_ctc_subtraversare_intentie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'bigint', 'acl', 'postgres:EXECUTE', 'corp_md5', 'eacbda5cad7ae27246c078f3ad9ddc40')),
      ('fn_ctc_subtraversare_salveaza(uuid,bigint,bigint,integer,text,text,bigint,bigint,integer,integer,numeric,text,numeric,text,text,text,date,text,text)', 'fn_ctc_subtraversare_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '3dfcd63cdbfbcd9eab3ecde2ed12b323')),
      ('fn_ctc_subtraversare_anuleaza(uuid,bigint,integer,text)', 'fn_ctc_subtraversare_anuleaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '583edc457c5946422dd4ea7ba1e9a618'))
      -- <<< STARE 20270129a
    ) v(fn, nume, livrat) LOOP
    IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nume) <> 1 OR to_regprocedure('public.' || r.fn) IS NULL THEN
      RAISE EXCEPTION '20270130a: starea nu e cea din 20270129a (%: lipseste sau are supraincarcari); nimic schimbat', r.nume;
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
      RAISE EXCEPTION '20270130a: starea nu e cea din 20270129a (%): %; nimic schimbat', r.nume, v_rau;
    END IF;
  END LOOP;
  -- tabelul schimbat: coloana plansa (text) și CHECK-urile EXACTE din 20270129a; trigger-ele EXACTE (garda / istoricul pe care se sprijină lista nouă)
  IF (SELECT format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || a.atthasdef::text FROM pg_attribute a
       WHERE a.attrelid = 'public.ctc_subtraversari'::regclass AND a.attname = 'plansa' AND NOT a.attisdropped) IS DISTINCT FROM 'text:false:false'
     OR (SELECT string_agg(k.conname || ': ' || pg_get_constraintdef(k.oid), ' | ' ORDER BY k.conname COLLATE "C") FROM pg_constraint k
          WHERE k.conrelid = 'public.ctc_subtraversari'::regclass AND k.contype = 'c')
        IS DISTINCT FROM 'ctc_subtraversari_anulata_ck: CHECK (((stare = ''anulata''::text) = ((motiv_anulare IS NOT NULL) AND (anulata_de IS NOT NULL) AND (anulata_la IS NOT NULL)))) | ctc_subtraversari_categorie_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''categorii''::text) ? categorie)) | ctc_subtraversari_categorie_ck: CHECK ((cod ~ ((''^''::text || categorie) || ''([1-9][0-9]{0,2})?$''::text))) | ctc_subtraversari_cod_check: CHECK ((cod ~ (fn_ctc_subtraversari_optiuni() ->> ''cod_re''::text))) | ctc_subtraversari_denumire_check: CHECK (((denumire ~ ''[^[:space:]]''::text) AND (denumire !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(denumire) <= 200))) | ctc_subtraversari_executie_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''executie''::text) ? executie)) | ctc_subtraversari_executie_ck: CHECK (((executie = ''executat''::text) OR (data_executie IS NULL))) | ctc_subtraversari_km_ck: CHECK ((((km_start_m IS NULL) = (km_end_m IS NULL)) AND ((km_start_m IS NULL) OR (km_start_m <= km_end_m)))) | ctc_subtraversari_km_end_m_check: CHECK (((km_end_m IS NULL) OR (km_end_m >= 0))) | ctc_subtraversari_km_start_m_check: CHECK (((km_start_m IS NULL) OR (km_start_m >= 0))) | ctc_subtraversari_lungime_teava_m_check: CHECK (((lungime_teava_m IS NULL) OR ((lungime_teava_m > (0)::numeric) AND (lungime_teava_m <= (100000)::numeric)))) | ctc_subtraversari_lungime_tub_m_check: CHECK (((lungime_tub_m IS NULL) OR ((lungime_tub_m > (0)::numeric) AND (lungime_tub_m <= (100000)::numeric)))) | ctc_subtraversari_metoda_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''metode''::text) ? metoda)) | ctc_subtraversari_motiv_anulare_check: CHECK (((motiv_anulare IS NULL) OR ((motiv_anulare ~ ''[^[:space:]]''::text) AND (motiv_anulare !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(motiv_anulare) <= 500)))) | ctc_subtraversari_motiv_modificare_check: CHECK (((motiv_modificare IS NULL) OR ((motiv_modificare ~ ''[^[:space:]]''::text) AND (motiv_modificare !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(motiv_modificare) <= 500)))) | ctc_subtraversari_observatii_check: CHECK (((observatii IS NULL) OR ((observatii ~ ''[^[:space:]]''::text) AND (observatii !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(observatii) <= 500)))) | ctc_subtraversari_plansa_check: CHECK (((plansa IS NULL) OR ((plansa ~ ''[^[:space:]]''::text) AND (plansa !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(plansa) <= 60)))) | ctc_subtraversari_stare_check: CHECK ((stare = ANY (ARRAY[''activa''::text, ''anulata''::text]))) | ctc_subtraversari_tip_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''tipuri''::text) ? tip)) | ctc_subtraversari_tub_ck: CHECK (((lungime_tub_m IS NULL) OR ((fn_ctc_subtraversari_optiuni() -> ''tipuri_cu_tub''::text) ? tip))) | ctc_subtraversari_versiune_check: CHECK ((versiune >= 1)) | ctc_subtraversari_versiune_ck: CHECK (((versiune = 1) = (motiv_modificare IS NULL)))' THEN  -- CK_20270129a
    RAISE EXCEPTION '20270130a: ctc_subtraversari nu e in starea 20270129a (coloana plansa text / CHECK-urile exacte); nimic schimbat';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('ctc_subtraversari', 'trg_ctc_subtraversare_garda', 'public.fn_ctc_subtraversare_garda()', 23),
      ('ctc_subtraversari_intentii', 'trg_ctc_subtraversare_intentie_garda', 'public.fn_ctc_subtraversare_intentie_garda()', 23),
      ('ctc_subtraversari', 'trg_ctc_subtraversare_istoric', 'public.fn_ctc_subtraversare_istoric_scrie()', 17),
      ('ctc_subtraversari', 'trg_ctc_subtraversari_fara_stergere', 'public.fn_ctc_subtraversare_refuz_stergere()', 11),
      ('ctc_subtraversari', 'trg_ctc_subtraversari_fara_truncate', 'public.fn_ctc_subtraversare_refuz_stergere()', 34),
      ('ctc_subtraversari_intentii', 'trg_ctc_subtraversari_intentii_fara_stergere', 'public.fn_ctc_subtraversare_refuz_stergere()', 11),
      ('ctc_subtraversari_intentii', 'trg_ctc_subtraversari_intentii_fara_truncate', 'public.fn_ctc_subtraversare_refuz_stergere()', 34),
      ('ctc_subtraversari_istoric', 'trg_ctc_subtraversari_istoric_fara_modificare', 'public.fn_ctc_subtraversare_refuz_stergere()', 27),
      ('ctc_subtraversari_istoric', 'trg_ctc_subtraversari_istoric_fara_truncate', 'public.fn_ctc_subtraversare_refuz_stergere()', 34)
    ) v(t, tg, fn, tip) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = to_regclass('public.' || r.t) AND tg.tgname = r.tg AND NOT tg.tgisinternal
                     AND tg.tgfoid = to_regprocedure(r.fn) AND tg.tgtype = r.tip AND tg.tgenabled::text = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0
                     AND coalesce(array_length(tg.tgattr::int2[], 1), 0) = 0) THEN
      RAISE EXCEPTION '20270130a: trigger-ul %.% nu e cel din 20270129a; nimic schimbat', r.t, r.tg;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid IN ('public.ctc_subtraversari'::regclass, 'public.ctc_subtraversari_intentii'::regclass,
        'public.ctc_subtraversari_istoric'::regclass)) <> 9 THEN
    RAISE EXCEPTION '20270130a: alte trigger-e pe tabelele S6; nimic schimbat';
  END IF;
  -- indexurile EXACTE din 20270129a (unicitatea codului / unității, L16), valide (review r2 P2, simetric cu revenirea)
  IF (SELECT string_agg(pg_get_indexdef(i.indexrelid), ' | ' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C") FROM pg_index i
       WHERE i.indrelid IN ('public.ctc_subtraversari'::regclass, 'public.ctc_subtraversari_intentii'::regclass, 'public.ctc_subtraversari_istoric'::regclass))
     IS DISTINCT FROM 'CREATE INDEX ctc_subtraversari_carte_ix ON public.ctc_subtraversari USING btree (carte_id, km_start_m, id) | CREATE INDEX ctc_subtraversari_istoric_rand_ix ON public.ctc_subtraversari_istoric USING btree (subtraversare_id, id) | CREATE UNIQUE INDEX ctc_subtraversari_cod_uq ON public.ctc_subtraversari USING btree (carte_id, cod) WHERE (stare = ''activa''::text) | CREATE UNIQUE INDEX ctc_subtraversari_intentii_pkey ON public.ctc_subtraversari_intentii USING btree (cheie) | CREATE UNIQUE INDEX ctc_subtraversari_istoric_pkey ON public.ctc_subtraversari_istoric USING btree (id) | CREATE UNIQUE INDEX ctc_subtraversari_pkey ON public.ctc_subtraversari USING btree (id) | CREATE UNIQUE INDEX ctc_subtraversari_unitate_uq ON public.ctc_subtraversari USING btree (unitate_id) WHERE ((stare = ''activa''::text) AND (unitate_id IS NOT NULL))'
     OR EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid IN ('public.ctc_subtraversari'::regclass, 'public.ctc_subtraversari_intentii'::regclass, 'public.ctc_subtraversari_istoric'::regclass)
                  AND NOT (i.indisvalid AND i.indisready AND i.indislive)) THEN
    RAISE EXCEPTION '20270130a: indexurile tabelelor S6 nu sunt cele din 20270129a; nimic schimbat';
  END IF;
  -- review r1 P2-2: securitatea tabelelor S6 EXACT ca în 20270129a (RLS activ, fără FORCE, proprietar, drepturile exacte, fără drepturi pe coloane, o politică)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_subtraversari', '(fn_ctc_carte_drept(carte_id, false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_subtraversari_intentii', '((creat_de = auth.uid()) AND fn_ctc_drept(false))'),
      ('ctc_subtraversari_istoric', '(fn_ctc_carte_drept(carte_id, false) AND fn_executie_proiect_permis(proiect_id, false))')) v(t, pol) LOOP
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
      RAISE EXCEPTION '20270130a: tabelul % nu e in starea 20270129a (RLS / proprietar / drepturi / politica); nimic schimbat', r.t;
    END IF;
  END LOOP;
  -- review r1 P2-1: nimic din afara S6 nu CITEȘTE tabelul (coloana plansa se redenumește și își schimbă tipul): vederi (catalogul) și funcții care numesc
  -- tabelul în corp (catalogul nu vede corpurile-text), în orice schemă, fără deosebire de majuscule
  IF EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite rw ON rw.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
              WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = 'public.ctc_subtraversari'::regclass)
     OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                   AND NOT (n.nspname = 'public' AND p.proname = ANY (v_s6))
                   AND p.prosrc ~* '[[:<:]]ctc_subtraversari[[:>:]]') THEN
    RAISE EXCEPTION '20270130a: alte obiecte (vederi / functii) citesc tabelul ctc_subtraversari (coloana plansa se schimba); nimic schimbat';
  END IF;
  -- nimic din afara S6 nu cheamă RPC-ul de salvare (semnătura veche se scoate): fără dependențe în catalog și fără apeluri textuale (fără deosebire de majuscule)
  IF EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_proc'::regclass
               AND d.refobjid = to_regprocedure('public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, text, text, date, text, text)')
               AND d.deptype = 'n')
     OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                   AND NOT (n.nspname = 'public' AND p.proname = ANY (v_s6))
                   AND p.prosrc ~* '[[:<:]]fn_ctc_subtraversare_salveaza[[:>:]]') THEN
    RAISE EXCEPTION '20270130a: alte obiecte depind de fn_ctc_subtraversare_salveaza (semnatura veche se scoate); nimic schimbat';
  END IF;
  -- L01 / L06 / L14: lock-ul ÎNAINTEA verificării datelor, ținut până la COMMIT; ocupat = 55P03, nimic schimbat. Singurul obiect existent schimbat.
  LOCK TABLE public.ctc_subtraversari IN ACCESS EXCLUSIVE MODE NOWAIT;
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270130a: lock la % ms de la BEGIN (NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  -- preflight pe datele live: codurile CF (active SAU anulate) = refuz (migrarea nu recodifică; decizie umană)
  SELECT count(*) INTO v_n FROM public.ctc_subtraversari x WHERE x.categorie = 'CF' OR x.cod LIKE 'CF%';
  IF v_n > 0 THEN
    RAISE EXCEPTION '20270130a: exista % subtraversari cu codul CF<n> (active sau anulate); codul de cale ferata devine TCF, iar migrarea nu recodifica date (decizie umana: preview-ul le listeaza); nimic schimbat', v_n;
  END IF;
  -- amprenta datelor de dinainte (postcondiția dovedește „fără pierdere”: planșa unică → lista, rând cu rând; versiunile și istoricul neatinse)
  PERFORM set_config('gazpet.s6c_inainte', (SELECT count(*) || ':' || md5(coalesce(string_agg(jsonb_build_array(x.id, x.plansa, x.versiune, x.actualizat_la, x.stare)::text, '|' ORDER BY x.id), ''))
                                              FROM public.ctc_subtraversari x), true);
  -- istoricul și cheile de intenție: conținutul COMPLET (review r1: nu doar numărul / ultimul id)
  PERFORM set_config('gazpet.s6c_istoric', (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(h)::text, '|' ORDER BY h.id), '')) FROM public.ctc_subtraversari_istoric h)
                                              || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(i)::text, '|' ORDER BY i.cheie), '')) FROM public.ctc_subtraversari_intentii i), true);
  RAISE NOTICE '20270130a: % subtraversari (% cu plansa), % randuri de istoric; nicio subtraversare CF',
    (SELECT count(*) FROM public.ctc_subtraversari), (SELECT count(*) FROM public.ctc_subtraversari WHERE plansa IS NOT NULL), (SELECT count(*) FROM public.ctc_subtraversari_istoric);
END $pre$;

-- ─── 2. Listele: O SINGURĂ definiție (L19). TCF în locul lui CF; denumirile categoriilor (textele de ajutor); felurile planșelor și plafoanele listei ──
-- categorii = prefixul codului: TA = Traversare apă, TD = Traversare drum, THC = Traversare canal hidrografic, TCF = Traversare cale ferată (răspunsurile
-- inginerului CTC, 02.12.2026); cod_re = forma canonică (prefixul + numărul 1…999 fără zerouri în față, opțional; fără literă la final: litera ține de
-- numele drumului, nu de cod). planse_feluri = felul unei planșe (detaliu de execuție / plan de situație / altul / necunoscut); planse_max = câte planșe
-- are o subtraversare; plansa_max_caractere = lungimea numărului unei planșe. Restul neschimbat față de 20270129a.
CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversari_optiuni() RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT jsonb_build_object(
    'categorii', jsonb_build_array('TA', 'TD', 'THC', 'TCF'),
    'categorii_denumiri', jsonb_build_object('TA', 'Traversare apă', 'TD', 'Traversare drum', 'THC', 'Traversare canal hidrografic', 'TCF', 'Traversare cale ferată'),
    'cod_re', '^(TA|TD|THC|TCF)([1-9][0-9]{0,2})?$',
    'tipuri', jsonb_build_array('lest', 'tub_protectie', 'fir_curent', 'necunoscut'),
    'tipuri_cu_tub', jsonb_build_array('tub_protectie'),
    'metode', jsonb_build_array('sapatura_deschisa', 'foraj_orizontal', 'necunoscut'),
    'executie', jsonb_build_array('planificat', 'executat'),
    'planse_feluri', jsonb_build_array('detaliu_executie', 'plan_situatie', 'altul', 'necunoscut'),
    'planse_max', 20,
    'plansa_max_caractere', 60,
    'lungime_max_m', 100000,
    'izometrie_cheie', jsonb_build_object('TD', '@TD'),
    'operatii', jsonb_build_array('salveaza', 'anuleaza'))
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_subtraversari_optiuni() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_subtraversari_optiuni() TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_subtraversari_optiuni() IS 'CTC (S6): listele subtraversărilor — categoriile codului (TA / TD / THC / TCF) cu denumirile lor, forma canonică a codului, tipurile (lest / tub de protecție / fir curent / necunoscut), metodele, starea execuției, felurile planșelor și plafoanele listei, categoriile cu traversarea în cheia Izometriei, operațiile. Singura definiție; o citesc CHECK-urile, garda, RPC-urile și ecranul. 20270129a, TCF + planșe 20270130a.';

-- forma listei de planșe (L19: o singură definiție, chemată de CHECK și de RPC): un tablou de cel mult planse_max elemente, fiecare EXACT {numar, fel}:
-- numărul = text cu cel puțin un caracter care nu e alb, fără alb la capete, cel mult plansa_max_caractere; felul ∈ planse_feluri; numerele unice fără
-- deosebire de majuscule. CASE păstrează ordinea evaluării (jsonb_array_length / jsonb_object_keys aruncă pe alt tip).
CREATE FUNCTION public.fn_ctc_subtraversari_planse_valide(p_planse jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT CASE
    WHEN p_planse IS NULL OR jsonb_typeof(p_planse) IS DISTINCT FROM 'array' THEN false
    WHEN jsonb_array_length(p_planse) > (public.fn_ctc_subtraversari_optiuni() ->> 'planse_max')::integer THEN false
    WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(p_planse) e(x)
                  WHERE CASE
                    WHEN jsonb_typeof(e.x) IS DISTINCT FROM 'object' THEN true
                    WHEN (SELECT array_agg(k ORDER BY k COLLATE "C") FROM jsonb_object_keys(e.x) k) IS DISTINCT FROM ARRAY['fel', 'numar'] THEN true
                    WHEN jsonb_typeof(e.x -> 'numar') IS DISTINCT FROM 'string' OR jsonb_typeof(e.x -> 'fel') IS DISTINCT FROM 'string' THEN true
                    WHEN (e.x ->> 'numar') !~ '[^[:space:]]' OR (e.x ->> 'numar') ~ '^[[:space:]]|[[:space:]]$'
                      OR length(e.x ->> 'numar') > (public.fn_ctc_subtraversari_optiuni() ->> 'plansa_max_caractere')::integer THEN true
                    ELSE NOT (public.fn_ctc_subtraversari_optiuni() -> 'planse_feluri' ? (e.x ->> 'fel'))
                  END) THEN false
    ELSE (SELECT count(DISTINCT lower(e.x ->> 'numar')) FROM jsonb_array_elements(p_planse) e(x)) = jsonb_array_length(p_planse)
  END
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_subtraversari_planse_valide(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_subtraversari_planse_valide(jsonb) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_subtraversari_planse_valide(jsonb) IS 'CTC (S6+): forma listei de planșe a unei subtraversări — cel mult planse_max elemente {numar, fel}, numărul fără alb la capete (max. plansa_max_caractere), felul din planse_feluri, numere unice (fără deosebire de majuscule). Singura definiție; o cheamă CHECK-ul și RPC-ul de salvare. 20270130a.';

-- ─── 3. Tabelul: planșa unică → lista (aceeași coloană, aceeași poziție), CHECK-urile pe liste revalidate cu definiția nouă ──────────────────
-- Semnătura veche a RPC-ului de salvare se scoate ÎNAINTE (scrie coloana plansa). CHECK-urile care cheamă lista (categorie, cod) se scot și se pun la loc,
-- cu aceeași definiție, ca PostgreSQL să le REVALIDEZE pe rândurile existente cu lista nouă (o funcție IMMUTABLE schimbată nu revalidează singură).
DROP FUNCTION public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, text, text, date, text, text);
ALTER TABLE public.ctc_subtraversari
  DROP CONSTRAINT ctc_subtraversari_plansa_check,
  DROP CONSTRAINT ctc_subtraversari_categorie_check,
  DROP CONSTRAINT ctc_subtraversari_cod_check;
ALTER TABLE public.ctc_subtraversari
  ALTER COLUMN plansa TYPE jsonb USING (CASE WHEN plansa IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('numar', plansa, 'fel', 'necunoscut')) END);
ALTER TABLE public.ctc_subtraversari RENAME COLUMN plansa TO planse;
ALTER TABLE public.ctc_subtraversari
  ALTER COLUMN planse SET DEFAULT '[]'::jsonb,
  ALTER COLUMN planse SET NOT NULL,
  ADD CONSTRAINT ctc_subtraversari_planse_check CHECK (public.fn_ctc_subtraversari_planse_valide(planse)),
  ADD CONSTRAINT ctc_subtraversari_categorie_check CHECK (public.fn_ctc_subtraversari_optiuni() -> 'categorii' ? categorie),
  ADD CONSTRAINT ctc_subtraversari_cod_check CHECK (cod ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re'));
COMMENT ON TABLE public.ctc_subtraversari IS '[CTC S6] Subtraversările proiectului cărții: cod (TA / TD / THC / TCF + număr), denumire, tronson și unitate opționale, km, lungimi, tip (lest / tub de protecție / fir curent / necunoscut), metodă, planșele (listă {numar, fel}; [] = necunoscute), execuție. NULL = necunoscut. Editare = versiune + motiv (istoric); fără ștergere: anulare cu motiv. Scriere doar prin RPC-uri. 20270129a, TCF + planșe 20270130a.';

-- ─── 4. RPC-ul de salvare (SECURITY DEFINER, proprietar postgres). Ordinea lock-urilor (L06), ca în 20270129a: cheia intenției → ctc_carti FOR KEY SHARE →
--     configurația activă FOR SHARE → unitatea legată FOR SHARE → subtraversarea FOR UPDATE. ─────────────────────────────────────────────────────
-- creare (p_subtraversare + p_versiune + p_motiv NULL) sau modificare (toate trei date: CAS pe IDENTITATEA citită și pe versiunea ei — 40001 dacă s-a
-- schimbat — + motiv). Codul se scrie cu majuscule, fără spații (tcf 2 → TCF2); categoria = prefixul codului (scrisă de server). Lungimile cu mai mult de
-- 2 zecimale = refuz (numeric(9,2) ar rotunji în tăcere). Lungimea tubului doar la tipul tub_protectie. Data execuției doar la „executat”, nu în viitor.
-- Planșele: lista [{numar, fel}] (NULL = []), numărul fără alb la capete; forma = fn_ctc_subtraversari_planse_valide (altfel 22023); ordinea dată se păstrează.
-- Dreptul: scrierea CTC pe carte + accesul pe proiectul cărții în Execuție (o carte inexistentă și una nepermisă dau același 42501, fără oracol).
CREATE FUNCTION public.fn_ctc_subtraversare_salveaza(p_cheie uuid, p_carte bigint, p_subtraversare bigint, p_versiune integer, p_cod text, p_denumire text,
  p_unitate bigint, p_tronson bigint, p_km_start_m integer, p_km_end_m integer, p_lungime_teava_m numeric, p_tip text, p_lungime_tub_m numeric,
  p_metoda text, p_planse jsonb, p_executie text, p_data_executie date, p_observatii text, p_motiv text)
RETURNS public.ctc_subtraversari
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_proiect bigint; v_s public.ctc_subtraversari%ROWTYPE; v_o jsonb := public.fn_ctc_subtraversari_optiuni();
  v_cod text := upper(regexp_replace(coalesce(p_cod, ''), '[[:space:]]+', '', 'g')); v_categorie text;
  -- textele fără alb (spațiu / tab / rând nou) la capete; doar alb = gol (review r1 P2-1)
  v_den text := regexp_replace(coalesce(p_denumire, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_obs text := nullif(regexp_replace(coalesce(p_observatii, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), ''); v_motiv text := nullif(regexp_replace(coalesce(p_motiv, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_teava numeric; v_tub numeric; v_planse jsonb;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte;
  IF v_proiect IS NOT NULL AND NOT public.fn_executie_proiect_permis(v_proiect, false) THEN
    RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF v_proiect IS NULL THEN
    RAISE EXCEPTION 'ctc: cartea nu e legată de un proiect din Execuție' USING ERRCODE = '23514';
  END IF;
  IF v_cod !~ (v_o ->> 'cod_re') THEN
    RAISE EXCEPTION 'ctc: codul subtraversării = TA / TD / THC / TCF + numărul (1…999, fără zerouri în față, fără literă la final), ex. TA4, TD14, TCF2, THC' USING ERRCODE = '22023';
  END IF;
  v_categorie := substring(v_cod FROM '^(THC|TCF|TA|TD)');
  IF v_den = '' OR length(v_den) > 200 OR length(v_obs) > 500 THEN
    RAISE EXCEPTION 'ctc: denumirea e obligatorie (max. 200); observațiile max. 500' USING ERRCODE = '22023';
  END IF;
  -- planșele: un tablou (NULL = nicio planșă); numărul unei planșe fără alb la capete (doar dacă e text: alt tip rămâne și e refuzat de formă)
  IF p_planse IS NOT NULL AND jsonb_typeof(p_planse) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'ctc: planșele se dau ca listă [{numar, fel}] (lista goală = necunoscute)' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(jsonb_agg(CASE WHEN jsonb_typeof(e.x) = 'object' AND jsonb_typeof(e.x -> 'numar') = 'string'
                                 THEN jsonb_set(e.x, '{numar}', to_jsonb(regexp_replace(e.x ->> 'numar', '^[[:space:]]+|[[:space:]]+$', '', 'g')))
                                 ELSE e.x END ORDER BY e.i), '[]'::jsonb)
    INTO v_planse FROM jsonb_array_elements(coalesce(p_planse, '[]'::jsonb)) WITH ORDINALITY e(x, i);
  IF NOT public.fn_ctc_subtraversari_planse_valide(v_planse) THEN
    RAISE EXCEPTION 'ctc: planșele = cel mult % pe subtraversare, fiecare cu numărul (1…% caractere) și felul (detaliu de execuție / plan de situație / altul / necunoscut), fără numere repetate',
      v_o ->> 'planse_max', v_o ->> 'plansa_max_caractere' USING ERRCODE = '22023';
  END IF;
  IF (p_km_start_m IS NULL) <> (p_km_end_m IS NULL) OR p_km_start_m < 0 OR p_km_end_m < p_km_start_m THEN
    RAISE EXCEPTION 'ctc: km de la–la: ambele sau niciunul (necunoscut), pozitive, de la ≤ până la' USING ERRCODE = '22023';
  END IF;
  IF p_lungime_teava_m <= 0 OR p_lungime_teava_m > (v_o ->> 'lungime_max_m')::numeric OR p_lungime_teava_m <> round(p_lungime_teava_m, 2)
     OR p_lungime_tub_m <= 0 OR p_lungime_tub_m > (v_o ->> 'lungime_max_m')::numeric OR p_lungime_tub_m <> round(p_lungime_tub_m, 2) THEN
    RAISE EXCEPTION 'ctc: lungimile sunt pozitive, cel mult 100000 m, cu cel mult 2 zecimale (lipsa = necunoscut)' USING ERRCODE = '22023';
  END IF;
  -- forma canonică (32.5 = 32.50): aceeași cerere scrisă altfel are aceeași amprentă a cheii de intenție (rotunjirea e exactă după verificarea de mai sus)
  v_teava := round(p_lungime_teava_m, 2); v_tub := round(p_lungime_tub_m, 2);
  IF p_tip IS NULL OR NOT (v_o -> 'tipuri' ? p_tip) OR p_metoda IS NULL OR NOT (v_o -> 'metode' ? p_metoda)
     OR p_executie IS NULL OR NOT (v_o -> 'executie' ? p_executie) THEN
    RAISE EXCEPTION 'ctc: tipul / metoda / starea execuției sunt din liste (necunoscut se alege explicit)' USING ERRCODE = '22023';
  END IF;
  IF p_lungime_tub_m IS NOT NULL AND NOT (v_o -> 'tipuri_cu_tub' ? p_tip) THEN
    RAISE EXCEPTION 'ctc: lungimea tubului de protecție se dă doar la tipul tub_protectie (la lest / fir curent nu se aplică)' USING ERRCODE = '22023';
  END IF;
  IF p_data_executie IS NOT NULL AND (p_executie <> 'executat' OR p_data_executie > (now() AT TIME ZONE 'Europe/Bucharest')::date OR p_data_executie < DATE '2000-01-01') THEN
    RAISE EXCEPTION 'ctc: data execuției se dă doar la „executat”, nu în viitor și nu înainte de 2000 (lipsa = necunoscută)' USING ERRCODE = '22023';
  END IF;
  IF (p_subtraversare IS NULL) <> (p_versiune IS NULL) OR (p_subtraversare IS NULL) <> (v_motiv IS NULL) OR length(v_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: crearea nu are motiv; o modificare cere subtraversarea și versiunea citite și motivul (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_subtraversare_intentie(p_cheie, 'salveaza', md5(jsonb_build_array(p_carte, p_subtraversare, p_versiune, v_cod, v_den, p_unitate, p_tronson,
             p_km_start_m, p_km_end_m, v_teava, p_tip, v_tub, p_metoda, v_planse, p_executie, p_data_executie, v_obs, v_motiv)::text));
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_s FROM public.ctc_subtraversari x WHERE x.id = v_rez; RETURN v_s; END IF;
  -- review r1 P1-1 (20270129a): după lock-ul cărții (FOR KEY SHARE) și după configurația activă (care îngheață proiectul, S0a), proiectul se RECITEȘTE și
  -- dreptul se REVERIFICĂ pe proiectul efectiv; refuzul anulează și cheia de intenție (aceeași tranzacție).
  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = p_carte FOR KEY SHARE;
  PERFORM 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ctc: cartea nu are configurație activă (Schelet carte); subtraversările se adaugă după configurare' USING ERRCODE = '23514';
  END IF;
  IF v_proiect IS NULL OR NOT public.fn_executie_proiect_permis(v_proiect, false) THEN
    RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF p_unitate IS NOT NULL THEN
    PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.id = p_unitate AND u.carte_id = p_carte FOR SHARE;
  END IF;
  IF p_subtraversare IS NOT NULL THEN
    SELECT x.* INTO v_s FROM public.ctc_subtraversari x WHERE x.id = p_subtraversare AND x.carte_id = p_carte FOR UPDATE;
    IF v_s.id IS NULL THEN RAISE EXCEPTION 'ctc: subtraversarea nu există în această carte' USING ERRCODE = '23514'; END IF;
    IF v_s.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: subtraversarea e anulată; nu se mai modifică' USING ERRCODE = '23514'; END IF;
    IF v_s.versiune IS DISTINCT FROM p_versiune THEN
      RAISE EXCEPTION 'ctc: subtraversarea s-a schimbat între timp (acum v%); reîncarcă', v_s.versiune USING ERRCODE = '40001';
    END IF;
  END IF;
  -- mesajele de unicitate pentru ecran (indexurile unice rămân garanția, L16)
  IF EXISTS (SELECT 1 FROM public.ctc_subtraversari x WHERE x.carte_id = p_carte AND x.cod = v_cod AND x.stare = 'activa' AND x.id IS DISTINCT FROM p_subtraversare) THEN
    RAISE EXCEPTION 'ctc: codul % e deja folosit de o subtraversare activă a cărții', v_cod USING ERRCODE = '23505';
  END IF;
  IF p_unitate IS NOT NULL AND EXISTS (SELECT 1 FROM public.ctc_subtraversari x WHERE x.unitate_id = p_unitate AND x.stare = 'activa' AND x.id IS DISTINCT FROM p_subtraversare) THEN
    RAISE EXCEPTION 'ctc: unitatea aleasă e deja legată de altă subtraversare activă' USING ERRCODE = '23505';
  END IF;
  IF p_subtraversare IS NULL THEN
    INSERT INTO public.ctc_subtraversari (carte_id, proiect_id, categorie, cod, denumire, unitate_id, tronson_id, km_start_m, km_end_m, lungime_teava_m, tip,
                                          lungime_tub_m, metoda, planse, executie, data_executie, observatii, creat_de, actualizat_de)
    VALUES (p_carte, v_proiect, v_categorie, v_cod, v_den, p_unitate, p_tronson, p_km_start_m, p_km_end_m, v_teava, p_tip,
            v_tub, p_metoda, v_planse, p_executie, p_data_executie, v_obs, auth.uid(), auth.uid())
    RETURNING * INTO v_s;
  ELSE
    UPDATE public.ctc_subtraversari x SET categorie = v_categorie, cod = v_cod, denumire = v_den, unitate_id = p_unitate, tronson_id = p_tronson,
           km_start_m = p_km_start_m, km_end_m = p_km_end_m, lungime_teava_m = v_teava, tip = p_tip, lungime_tub_m = v_tub,
           metoda = p_metoda, planse = v_planse, executie = p_executie, data_executie = p_data_executie, observatii = v_obs,
           versiune = x.versiune + 1, motiv_modificare = v_motiv
     WHERE x.id = v_s.id RETURNING * INTO v_s;
  END IF;
  UPDATE public.ctc_subtraversari_intentii i SET rezultat_id = v_s.id WHERE i.cheie = p_cheie;
  RETURN v_s;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, jsonb, text, date, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, jsonb, text, date, text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, jsonb, text, date, text, text) IS 'CTC (S6): subtraversarea unei cărți — creare sau modificare cu CAS pe identitatea + versiunea citite (40001) și motiv; codul canonic (TA / TD / THC / TCF), legăturile opționale (unitate, tronson), km, lungimi, tip, metodă, planșele (listă {numar, fel}), execuție. Fără drept = 42501. 20270129a, TCF + planșe 20270130a.';

-- ─── 5. Postcondiții ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_alt text; v_n integer;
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
                                     'fn_ctc_sudori_propune', 'fn_ctc_sudori_verificare', 'fn_ctc_titulari', 'fn_ctc_semnatari_perioade', 'fn_ctc_semnatari_verifica'];
  v_permise constant text[] := ARRAY['fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_executie_proiect_permis'];
BEGIN
  -- funcțiile S6 după migrare: limbaj / definer / volatil / strict / leakproof / search_path / proprietar / drepturi EXACTE; cele neatinse = corpurile 20270129a
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_ctc_subtraversari_optiuni()', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE', NULL),
      ('public.fn_ctc_subtraversari_planse_valide(jsonb)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE', NULL),
      ('public.fn_ctc_subtraversare_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE', '92c12e8f269fa5e3e9e2ad69dfda0b67'),
      ('public.fn_ctc_subtraversare_intentie_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE', 'a65f8b7171440053422798985322feaa'),
      ('public.fn_ctc_subtraversare_istoric_scrie()', 'plpgsql', false, 'v', 'postgres:EXECUTE', '694edc21412339db2b6dd341e2db3491'),
      ('public.fn_ctc_subtraversare_refuz_stergere()', 'plpgsql', false, 'v', 'postgres:EXECUTE', '063fd446d26625f313c6667de57b8833'),
      ('public.fn_ctc_subtraversare_intentie(uuid, text, text)', 'plpgsql', true, 'v', 'postgres:EXECUTE', 'eacbda5cad7ae27246c078f3ad9ddc40'),
      ('public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, jsonb, text, date, text, text)',
       'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE', NULL),
      ('public.fn_ctc_subtraversare_anuleaza(uuid, bigint, integer, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE', '583edc457c5946422dd4ea7ba1e9a618')
    ) v(fn, limbaj, definer, volatil, acl, corp) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                    WHERE p.oid = to_regprocedure(r.fn) AND l.lanname = r.limbaj AND p.prosecdef = r.definer AND p.provolatile::text = r.volatil
                      AND p.prokind::text = 'f' AND NOT p.proisstrict AND NOT p.proleakproof
                      AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)
                      AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                             SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                    || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) = r.acl
                      AND (r.corp IS NULL OR md5(replace(p.prosrc, chr(13), '')) = r.corp)) THEN
      RAISE EXCEPTION '20270130a: postconditie: functia % (limbaj / definer / volatil / strict / leakproof / search_path / owner / drepturi exacte / corpul 20270129a)', r.fn;
    END IF;
  END LOOP;
  -- în afara celor 80 străine (după nume), fn_ctc_% = EXACT cele 9 S6 (8 din 20270129a + validatorul planșelor), câte o supraîncărcare (salvarea veche scoasă)
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_n <> 9 OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_ctc_subtraversare_salveaza') <> 1 THEN
    RAISE EXCEPTION '20270130a: postconditie: % functii fn_ctc_ S6 (asteptat 9, o singura fn_ctc_subtraversare_salveaza)', v_n;
  END IF;
  -- funcțiile S6 cheamă (în afara pg_catalog) DOAR auth.uid(), funcțiile S6 și cele 3 permise (după nume); nimic dinamic, nimic fn_izo_ / izo_ / sud_.
  -- Perimetru (ca 20270129a): verificare LEXICALĂ a formei nume"?<spații>(. Riscuri reziduale declarate: un comentariu între nume și „(”, casturi / operatori.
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
                  AND (regexp_replace(p.prosrc, '''execute''', '', 'gi') ~* '[[:<:]]execute[[:>:]]' OR p.prosrc ~* '(fn_)?izo_|sud_')) THEN
    RAISE EXCEPTION '20270130a: postconditie: functiile S6 cheama in afara auth.uid(), a functiilor S6 si a celor permise: %', coalesce(v_alt, 'cod dinamic sau nume din registrul Izometriei / NDT');
  END IF;
  -- coloana: plansa scoasă, planse jsonb NOT NULL implicit []; CHECK-urile EXACTE (lista nouă și cele revalidate)
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ctc_subtraversari'::regclass AND a.attname = 'plansa' AND NOT a.attisdropped)
     OR (SELECT format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-')
           FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
          WHERE a.attrelid = 'public.ctc_subtraversari'::regclass AND a.attname = 'planse' AND NOT a.attisdropped) IS DISTINCT FROM 'jsonb:true:''[]''::jsonb'
     OR (SELECT string_agg(k.conname || ': ' || pg_get_constraintdef(k.oid), ' | ' ORDER BY k.conname COLLATE "C") FROM pg_constraint k
          WHERE k.conrelid = 'public.ctc_subtraversari'::regclass AND k.contype = 'c')
        IS DISTINCT FROM 'ctc_subtraversari_anulata_ck: CHECK (((stare = ''anulata''::text) = ((motiv_anulare IS NOT NULL) AND (anulata_de IS NOT NULL) AND (anulata_la IS NOT NULL)))) | ctc_subtraversari_categorie_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''categorii''::text) ? categorie)) | ctc_subtraversari_categorie_ck: CHECK ((cod ~ ((''^''::text || categorie) || ''([1-9][0-9]{0,2})?$''::text))) | ctc_subtraversari_cod_check: CHECK ((cod ~ (fn_ctc_subtraversari_optiuni() ->> ''cod_re''::text))) | ctc_subtraversari_denumire_check: CHECK (((denumire ~ ''[^[:space:]]''::text) AND (denumire !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(denumire) <= 200))) | ctc_subtraversari_executie_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''executie''::text) ? executie)) | ctc_subtraversari_executie_ck: CHECK (((executie = ''executat''::text) OR (data_executie IS NULL))) | ctc_subtraversari_km_ck: CHECK ((((km_start_m IS NULL) = (km_end_m IS NULL)) AND ((km_start_m IS NULL) OR (km_start_m <= km_end_m)))) | ctc_subtraversari_km_end_m_check: CHECK (((km_end_m IS NULL) OR (km_end_m >= 0))) | ctc_subtraversari_km_start_m_check: CHECK (((km_start_m IS NULL) OR (km_start_m >= 0))) | ctc_subtraversari_lungime_teava_m_check: CHECK (((lungime_teava_m IS NULL) OR ((lungime_teava_m > (0)::numeric) AND (lungime_teava_m <= (100000)::numeric)))) | ctc_subtraversari_lungime_tub_m_check: CHECK (((lungime_tub_m IS NULL) OR ((lungime_tub_m > (0)::numeric) AND (lungime_tub_m <= (100000)::numeric)))) | ctc_subtraversari_metoda_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''metode''::text) ? metoda)) | ctc_subtraversari_motiv_anulare_check: CHECK (((motiv_anulare IS NULL) OR ((motiv_anulare ~ ''[^[:space:]]''::text) AND (motiv_anulare !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(motiv_anulare) <= 500)))) | ctc_subtraversari_motiv_modificare_check: CHECK (((motiv_modificare IS NULL) OR ((motiv_modificare ~ ''[^[:space:]]''::text) AND (motiv_modificare !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(motiv_modificare) <= 500)))) | ctc_subtraversari_observatii_check: CHECK (((observatii IS NULL) OR ((observatii ~ ''[^[:space:]]''::text) AND (observatii !~ ''^[[:space:]]|[[:space:]]$''::text) AND (length(observatii) <= 500)))) | ctc_subtraversari_planse_check: CHECK (fn_ctc_subtraversari_planse_valide(planse)) | ctc_subtraversari_stare_check: CHECK ((stare = ANY (ARRAY[''activa''::text, ''anulata''::text]))) | ctc_subtraversari_tip_check: CHECK (((fn_ctc_subtraversari_optiuni() -> ''tipuri''::text) ? tip)) | ctc_subtraversari_tub_ck: CHECK (((lungime_tub_m IS NULL) OR ((fn_ctc_subtraversari_optiuni() -> ''tipuri_cu_tub''::text) ? tip))) | ctc_subtraversari_versiune_check: CHECK ((versiune >= 1)) | ctc_subtraversari_versiune_ck: CHECK (((versiune = 1) = (motiv_modificare IS NULL)))' THEN  -- CK_20270130a
    RAISE EXCEPTION '20270130a: postconditie: coloana planse / CHECK-urile ctc_subtraversari';
  END IF;
  -- trigger-ele, politicile, indexurile, FK-urile S6: neschimbate (9 trigger-e; o politică pe tabel; indexurile din 20270129a)
  IF (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid IN ('public.ctc_subtraversari'::regclass, 'public.ctc_subtraversari_intentii'::regclass,
        'public.ctc_subtraversari_istoric'::regclass)) <> 9
     OR NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_subtraversari'::regclass AND tg.tgname = 'trg_ctc_subtraversare_garda' AND NOT tg.tgisinternal
                      AND tg.tgfoid = 'public.fn_ctc_subtraversare_garda()'::regprocedure AND tg.tgtype = 23 AND tg.tgenabled::text = 'O')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_subtraversari'::regclass AND tg.tgname = 'trg_ctc_subtraversare_istoric' AND NOT tg.tgisinternal
                      AND tg.tgfoid = 'public.fn_ctc_subtraversare_istoric_scrie()'::regprocedure AND tg.tgtype = 17 AND tg.tgenabled::text = 'O')
     OR (SELECT string_agg(p.polname || ': ' || pg_get_expr(p.polqual, p.polrelid), ' | ' ORDER BY p.polname COLLATE "C") FROM pg_policy p
          WHERE p.polrelid IN ('public.ctc_subtraversari'::regclass, 'public.ctc_subtraversari_intentii'::regclass, 'public.ctc_subtraversari_istoric'::regclass))
        IS DISTINCT FROM 'ctc_subtraversari_intentii_select: ((creat_de = auth.uid()) AND fn_ctc_drept(false)) | '
                         'ctc_subtraversari_istoric_select: (fn_ctc_carte_drept(carte_id, false) AND fn_executie_proiect_permis(proiect_id, false)) | '
                         'ctc_subtraversari_select: (fn_ctc_carte_drept(carte_id, false) AND fn_executie_proiect_permis(proiect_id, false))'
     OR (SELECT string_agg(pg_get_indexdef(i.indexrelid), ' | ' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C") FROM pg_index i
          WHERE i.indrelid IN ('public.ctc_subtraversari'::regclass, 'public.ctc_subtraversari_intentii'::regclass, 'public.ctc_subtraversari_istoric'::regclass))
        IS DISTINCT FROM 'CREATE INDEX ctc_subtraversari_carte_ix ON public.ctc_subtraversari USING btree (carte_id, km_start_m, id) | CREATE INDEX ctc_subtraversari_istoric_rand_ix ON public.ctc_subtraversari_istoric USING btree (subtraversare_id, id) | CREATE UNIQUE INDEX ctc_subtraversari_cod_uq ON public.ctc_subtraversari USING btree (carte_id, cod) WHERE (stare = ''activa''::text) | CREATE UNIQUE INDEX ctc_subtraversari_intentii_pkey ON public.ctc_subtraversari_intentii USING btree (cheie) | CREATE UNIQUE INDEX ctc_subtraversari_istoric_pkey ON public.ctc_subtraversari_istoric USING btree (id) | CREATE UNIQUE INDEX ctc_subtraversari_pkey ON public.ctc_subtraversari USING btree (id) | CREATE UNIQUE INDEX ctc_subtraversari_unitate_uq ON public.ctc_subtraversari USING btree (unitate_id) WHERE ((stare = ''activa''::text) AND (unitate_id IS NOT NULL))'
     OR EXISTS (SELECT 1 FROM pg_attribute att WHERE att.attrelid = 'public.ctc_subtraversari'::regclass AND att.attnum > 0 AND NOT att.attisdropped AND att.attacl IS NOT NULL)
     OR has_table_privilege('authenticated', 'public.ctc_subtraversari', 'INSERT') OR has_table_privilege('authenticated', 'public.ctc_subtraversari', 'UPDATE')
     OR has_table_privilege('anon', 'public.ctc_subtraversari', 'SELECT') OR NOT has_table_privilege('authenticated', 'public.ctc_subtraversari', 'SELECT') THEN
    RAISE EXCEPTION '20270130a: postconditie: trigger-ele / politicile / indexurile / drepturile S6 nu mai sunt cele din 20270129a';
  END IF;
  -- securitatea tabelelor S6 neschimbată: RLS activ, fără FORCE, proprietar postgres, drepturile EXACTE, fără drepturi pe coloane (review r1 P2-2)
  FOR r IN SELECT * FROM unnest(ARRAY['ctc_subtraversari', 'ctc_subtraversari_intentii', 'ctc_subtraversari_istoric']) v(t) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || r.t) AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity
                     AND pg_get_userbyid(c.relowner) = 'postgres'
                     AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                   || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                              FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                         = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE')
       OR EXISTS (SELECT 1 FROM pg_attribute att WHERE att.attrelid = to_regclass('public.' || r.t) AND att.attnum > 0 AND NOT att.attisdropped AND att.attacl IS NOT NULL) THEN
      RAISE EXCEPTION '20270130a: postconditie: tabelul % (RLS / proprietar / drepturi exacte)', r.t;
    END IF;
  END LOOP;
  -- listele: categoriile = TA / TCF / TD / THC (fără CF), fiecare cu denumire; forma codului pe cazuri; felurile planșelor; tipul cu tub ∈ tipuri; TD ∈ categorii
  IF (SELECT array_agg(x ORDER BY x COLLATE "C") FROM jsonb_array_elements_text(public.fn_ctc_subtraversari_optiuni() -> 'categorii') x) IS DISTINCT FROM ARRAY['TA', 'TCF', 'TD', 'THC']
     OR (SELECT array_agg(x ORDER BY x COLLATE "C") FROM jsonb_object_keys(public.fn_ctc_subtraversari_optiuni() -> 'categorii_denumiri') x) IS DISTINCT FROM ARRAY['TA', 'TCF', 'TD', 'THC']
     OR public.fn_ctc_subtraversari_optiuni() -> 'categorii_denumiri' ->> 'THC' IS DISTINCT FROM 'Traversare canal hidrografic'
     OR NOT ((public.fn_ctc_subtraversari_optiuni() -> 'tipuri') @> (public.fn_ctc_subtraversari_optiuni() -> 'tipuri_cu_tub'))
     OR NOT (public.fn_ctc_subtraversari_optiuni() -> 'planse_feluri' ? 'necunoscut')
     OR NOT (public.fn_ctc_subtraversari_optiuni() -> 'categorii' ? 'TD')
     OR NOT ('TA4' ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re')) OR NOT ('THC' ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re'))
     OR NOT ('TCF2' ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re'))
     OR ('CF1' ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re')) OR ('TD14A' ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re'))
     OR ('TD014' ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re')) OR ('TD0' ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re'))
     OR ('TX4' ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re')) OR ('TD1000' ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re'))
     -- forma listei de planșe, pe cazuri
     OR NOT public.fn_ctc_subtraversari_planse_valide('[]')
     OR NOT public.fn_ctc_subtraversari_planse_valide('[{"numar": "PL-1", "fel": "detaliu_executie"}, {"numar": "PS-2", "fel": "plan_situatie"}]')
     OR public.fn_ctc_subtraversari_planse_valide('[{"numar": "PL-1", "fel": "necunoscut"}, {"numar": "pl-1", "fel": "altul"}]')
     OR public.fn_ctc_subtraversari_planse_valide('[{"numar": "PL-1", "fel": "sectiune"}]')
     OR public.fn_ctc_subtraversari_planse_valide('[{"numar": " PL-1", "fel": "altul"}]')
     OR public.fn_ctc_subtraversari_planse_valide('[{"numar": "PL-1", "fel": "altul", "x": 1}]')
     OR public.fn_ctc_subtraversari_planse_valide('[{"numar": 1, "fel": "altul"}]')
     OR public.fn_ctc_subtraversari_planse_valide('{"numar": "PL-1", "fel": "altul"}')
     OR public.fn_ctc_subtraversari_planse_valide(NULL) IS DISTINCT FROM false THEN
    RAISE EXCEPTION '20270130a: postconditie: listele subtraversarilor / forma planselor';
  END IF;
  -- datele: FĂRĂ PIERDERE, rând cu rând — planșa unică de dinainte = singurul element al listei (fel necunoscut), NULL = []; versiunile, stările și ora
  -- ultimei modificări neschimbate; istoricul neatins (niciun rând nou)
  IF (SELECT count(*) || ':' || md5(coalesce(string_agg(jsonb_build_array(x.id,
            CASE jsonb_array_length(x.planse) WHEN 0 THEN NULL WHEN 1 THEN CASE WHEN x.planse -> 0 ->> 'fel' = 'necunoscut' THEN x.planse -> 0 ->> 'numar' END END,
            x.versiune, x.actualizat_la, x.stare)::text, '|' ORDER BY x.id), ''))
        FROM public.ctc_subtraversari x) IS DISTINCT FROM current_setting('gazpet.s6c_inainte')
     OR EXISTS (SELECT 1 FROM public.ctc_subtraversari x WHERE jsonb_array_length(x.planse) > 1)
     OR (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(h)::text, '|' ORDER BY h.id), '')) FROM public.ctc_subtraversari_istoric h)
        || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(i)::text, '|' ORDER BY i.cheie), '')) FROM public.ctc_subtraversari_intentii i)
        IS DISTINCT FROM current_setting('gazpet.s6c_istoric')
     OR EXISTS (SELECT 1 FROM public.ctc_subtraversari x WHERE x.categorie = 'CF' OR x.cod LIKE 'CF%') THEN
    RAISE EXCEPTION '20270130a: postconditie: datele (plansa -> planse fara pierdere / versiuni / istoric neatins)';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270130a_ctc_subtraversari_tcf_planse:' || txid_current() THEN
    RAISE EXCEPTION '20270130a: garda final invalida';
  END IF;
  RAISE NOTICE '20270130a: sfarsit la % ms de la BEGIN, % ms de la lock', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
