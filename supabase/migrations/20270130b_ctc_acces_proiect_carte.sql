-- Version 20270130130000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   PLAFONUL EXTINS (15000 ms, doar în fereastra 21:00–06:00 Europe/Bucharest sau ziua cu acordul owner-ului dat runnerului, docs/LIVRARE_L15_V2.md §7 / §9),
--   aceeași regulă ca 20270129a / 20270130a (amprenta globală L15 v2 a depășit pe producție plafonul standard). Manifestul .l15.tsv îl generează
--   coordonatorul pe clonă (scripts/livrare_l15_manifest.sh --iesire); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai runnerului):
--   supabase/tests/20270130b_ctc_acces_proiect_carte.l15.obiecte.tsv. Preview pe producție (doar citire, doar numărători):
--   supabase/tests/20270130b_ctc_acces_proiect_carte_preview.sql. Dry-run pe clonă după aplicare (ROLLBACK): supabase/tests/20270130b_ctc_acces_proiect_carte_dryrun.sql.
--   Proba locală: scripts/pglite/test_ctc_acces_proiect_carte_local.mjs. Fișierul e GENERAT: scripts/pglite/genereaza_20270130b.cjs (șablonul
--   supabase/tests/20270130b_ctc_acces_proiect_carte_migrare.sablon + corpurile din 20270122a / 20270123a cu blocurile inserate).
-- ZIUA (cu acordul owner-ului): LOCK-ul e scris STATIC, la nivelul de sus, pe o linie, în forma acceptată de runner, deci setul relațiilor pentru
--   verificarea de zi se stabilește din text (ctc_carti); nimic dinamic (fără EXECUTE).
-- 20270130b_ctc_acces_proiect_carte — CTC: accesul la PROIECTUL cărții (restricțiile Execuției, fn_executie_proiect_permis) în RPC-urile S0a / S0b,
--   aliniate la convenția S9a / S6 / S4a. Decizia owner-ului (03.12.2026, varianta A): migrare separată, mică, ÎNAINTEA S4a (20270131a).
-- INVENTARUL RPC-urilor S0a / S0b / S9a / S6 care scriu sau întorc date ale unei cărți (docs/ctc/S0_ACCES_PROIECT.md §2):
--   aliniate AICI — S0a (20270122a): fn_ctc_config_noua, fn_ctc_unitate_adauga, fn_ctc_unitate_retrage, fn_ctc_pccvi_rand_salveaza, fn_ctc_pccvi_confirma;
--     S0b (20270123a): fn_ctc_registru_emite, _tipareste, _versiune_noua, _anuleaza, _scan, _avanseaza, _bifa, _bifa_retrage, _serie_istorica,
--     _import_istoric.
--   NU aici (decizia chat-ului 03.12.2026, varianta B) — garda surselor fn_ctc_doc_sursa_garda (trigger BEFORE pe ctc_documente_carte): rămâne EXACT
--     cum e azi (corp, trigger); accesul pe proiect la legarea surselor intră în migrarea separată a politicilor de citire S0a / S0b.
--   neschimbate — uneltele interne fn_ctc_registru_intentie / _aloca (fără EXECUTE pentru clienți, chemate doar din RPC-urile de mai sus);
--     fn_ctc_pccvi_amprenta (SECURITY INVOKER, citește sub RLS-ul apelantului); S9a (20270126a): fn_ctc_executie_salveaza / _retrage, fn_ctc_sudor_adauga /
--     _retrage, fn_ctc_sudori_propune / _verificare, fn_ctc_titulari, fn_ctc_semnatari_perioade / _verifica (au deja accesul pe proiect); procedurile /
--     poansoanele / domeniile / fn_ctc_sudori_persoane (date ale firmei, nu ale unei cărți); S6 (20270129a + 20270130a): fn_ctc_subtraversare_salveaza /
--     _anuleaza (au deja accesul pe proiect).
-- Ce face: DOAR corpurile celor 15 funcții (CREATE OR REPLACE: aceeași semnătură, același proprietar, aceleași drepturi și comentarii); corpul nou =
--   corpul aplicat (VERBATIM) + blocuri inserate „-- >>> 20270130b … -- <<< 20270130b” (proba PGlite: corpul nou fără blocuri = corpul aplicat):
--   (1) imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia de intenție, stări): accesul la proiectul cărții, același
--       42501 ca o carte inexistentă (fără oracol); (2) la reîncercarea cu o cheie deja scrisă (S0b): dreptul pe carte și accesul REVERIFICATE înainte să
--       se întoarcă rezultatul (cheia poate fi așteptată cât cererea originală e necomisă, iar accesul retras între timp); (3) FINAL, imediat înaintea
--       RETURN-ului rezultatului (ultima instrucțiune, DUPĂ toate lock-urile, așteptările și scrierile funcției și ale celor chemate — r1 P1): dreptul și
--       accesul REVERIFICATE pe proiectul efectiv; acces retras oricând în timpul cererii = 42501 și tot ce a scris cererea se anulează; (4) INCEPUT, doar la fn_ctc_unitate_retrage (singura care valida motivul înaintea dreptului — r1 P2): dreptul pe
--       cartea unității și accesul înaintea oricărei validări; (5) ÎNCADRARE (review r6 P1, pe clasă): de imediat după (1) până la rezultat corpul stă
--       într-un bloc cu handler — ORICE eroare de acolo (validare, stare, „configurația e identică cu versiunea N”, cheia CT409, index unic / constrângere
--       a instrucțiunii însăși, lock), deci și una apărută DUPĂ așteptarea unui lock cât accesul a fost retras, se întoarce doar dacă dreptul pe carte și
--       accesul sunt încă valabile în momentul erorii; altfel 42501 cu mesajul generic, fără nimic din starea cărții. Nicio altă ieșire din funcții în
--       afara rezultatului (după FINAL) și a reîncercării (după RETRY); înaintea (1) niciun lock / scriere / cheie (generatorul le verifică). Nivelul accesului =
--       citire în Execuție (fn_executie_proiect_permis(proiect, false)), convenția S9a / S6 / S4a: scrierea CTC o dă modulul CTC, proiectul doar se vede.
--   Owner-ul și conturile NErestrânse în Execuție (fără rânduri în executie_acces_proiect): neschimbat (fn_executie_proiect_permis = adevărat).
--   Conturile restrânse: neschimbat pe proiectele lor; pe celelalte (și pe o carte fără proiect) = 42501.
-- Ce NU face (decizia owner-ului: „doar corpul funcțiilor”): nu schimbă politici, drepturi pe tabele, coloane sau date.
-- Ordinea: 20270129a (aplicată) → 20270130a (S6+) → ACEASTĂ migrare → 20270131a (S4a, cere amprentele de aici). Cere EXACT în $stare$: 20270130a
--   (detaliul celor 9 funcții S6), cele 15 funcții cu detaliul aplicat (= blocurile DETALII din revenirile 20270122a / 20270123a), inventarul fn_ctc_ de
--   89 de nume (orice altă fn_ctc_, de ex. S4a aplicată înainte = refuz), funcțiile chemate de blocurile noi (fn_ctc_carte_drept, fn_executie_proiect_permis).
-- Lock-uri (L01 / L06 / L14): LOCK TABLE public.ctc_carti IN SHARE ROW EXCLUSIVE MODE NOWAIT, ÎNAINTEA verificărilor de stare, ținut până la COMMIT
--   (ocupat = 55P03, nimic schimbat). ctc_carti = părintele tuturor rândurilor atinse de cele 15 funcții; modul blochează doar scrierile pe ctc_carti
--   (mutarea proiectului unei cărți — înghețat oricum cât cartea are schelet), nu și lock-urile de rând ale RPC-urilor (FOR UPDATE / FOR KEY SHARE =
--   ROW SHARE). CREATE OR REPLACE nu ia alte lock-uri pe tabele. O cerere începută cu corpul vechi se termină cu el (corpul se leagă la apel).
-- IZO_PORTI: neatins — se schimbă doar corpuri fn_ctc_*; nimic izo_* / sud_* / executie_* schimbat (garda surselor, care citește sud_buletine /
--   executie_probe_presiune, nu e atinsă); nicio funcție nu primește SQL dinamic.
-- Revenire: supabase/revenire/20270130b_ctc_acces_proiect_carte_ROLLBACK.sql (repune corpurile 20270122a / 20270123a VERBATIM; refuză dacă 20270131a e aplicată).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270130b_ctc_acces_proiect_carte:' || txid_current() THEN
    RAISE EXCEPTION '20270130b: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270130b: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270130b: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270130b: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270130b: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270130a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270130b: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('auth.uid()') IS NULL OR to_regclass('public.ctc_carti') IS NULL OR to_regclass('public.ctc_registru_documente') IS NULL
     OR to_regclass('public.ctc_documente_carte') IS NULL OR to_regclass('public.ctc_subtraversari') IS NULL THEN
    RAISE EXCEPTION '20270130b: lipsesc auth.uid() / ctc_carti / ctc_registru_documente / ctc_documente_carte / ctc_subtraversari (S0a / S0b / S6); nimic schimbat';
  END IF;
END $pre$;

-- ─── 0. Lock-ul, ÎNAINTEA verificărilor de stare (L14); static, pe o linie (verificarea de zi a runnerului îl citește din text) ─────────────────────
LOCK TABLE public.ctc_carti IN SHARE ROW EXCLUSIVE MODE NOWAIT;

-- ─── 1. Starea de dinainte, sub lock: inventarul fn_ctc_, 20270130a EXACT, cele 15 funcții cu detaliul aplicat, funcțiile chemate de blocurile noi ──
DO $stare$
DECLARE r record; v_necunoscute text; v_are jsonb; v_rau text;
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
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  -- (mesajele nu folosesc cuvântul de blocare: verificarea de zi a runnerului refuză un literal terminat în el)
  RAISE NOTICE '20270130b: blocarea tabelului obtinuta la % ms de la BEGIN (NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  -- în afara celor 89 (după nume), nicio altă fn_ctc_% (S4a aplicată înaintea acestei migrări = refuz: ordinea e 20270130b → 20270131a)
  SELECT string_agg(p.proname::text, ', ' ORDER BY p.proname::text) INTO v_necunoscute FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_necunoscute IS NOT NULL THEN
    RAISE EXCEPTION '20270130b: functii fn_ctc_ necunoscute (in afara celor 80 din 20270129a si a celor 9 S6 de dupa 20270130a): %; nimic schimbat', v_necunoscute;
  END IF;
  -- câte funcții fn_ctc_ există (din lista celor 89; unele străine pot lipsi pe o bază fără autorizații): $post$ cere același număr
  PERFORM set_config('gazpet.s0aacc_nfn', (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%')::text, true);
  -- 20270130a aplicată EXACT (9 funcții S6) și cele 15 funcții țintă cu detaliul APLICAT (20270122a / 20270123a), câmp cu câmp, o singură supraîncărcare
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
      ('fn_ctc_subtraversari_planse_valide(jsonb)', 'fn_ctc_subtraversari_planse_valide', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'e7bb71b1a8de3aa692ab895c6d8ec187')),
      -- <<< STARE 20270130a
      -- >>> DETALII APLICATE 20270122a / 20270123a (= blocurile DETALII din revenirile lor; generate de scripts/pglite/genereaza_20270130b.cjs)
      ('fn_ctc_config_noua(bigint,bigint,jsonb,text)', 'fn_ctc_config_noua', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_configuratii', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd58f73d505183b51655745d70227f1ca')),
      ('fn_ctc_unitate_adauga(bigint,text,text,text,text,text,integer,integer,jsonb,bigint,text)', 'fn_ctc_unitate_adauga', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_unitati', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd89a2915d63a97ef74a93b84818015c7')),
      ('fn_ctc_unitate_retrage(bigint,text)', 'fn_ctc_unitate_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_unitati', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'feb98eb8a54a49895b06ab654b3668b3')),
      ('fn_ctc_pccvi_rand_salveaza(bigint,text,text,text,boolean,text,text)', 'fn_ctc_pccvi_rand_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pccvi_randuri', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '5fc2dfe18d797c02b4de09dfc4ece97b')),
      ('fn_ctc_pccvi_confirma(bigint,text)', 'fn_ctc_pccvi_confirma', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pccvi_confirmari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '2486f93588ec9505531a4780003ae5ba')),
      ('fn_ctc_registru_emite(uuid,bigint,text,bigint,bigint,text[],boolean)', 'fn_ctc_registru_emite', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'cc5e442dde8645faed412f5decea1a01')),
      ('fn_ctc_registru_tipareste(uuid,bigint)', 'fn_ctc_registru_tipareste', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '19b5f32b8912bba4b375df26b8bd896d')),
      ('fn_ctc_registru_versiune_noua(uuid,bigint,text)', 'fn_ctc_registru_versiune_noua', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '21908a42a5b3ab02d910acba6322b0c5')),
      ('fn_ctc_registru_anuleaza(uuid,bigint,text)', 'fn_ctc_registru_anuleaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '26b7e058fdf8256bf55475e87764d869')),
      ('fn_ctc_registru_scan(uuid,bigint,text)', 'fn_ctc_registru_scan', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'a52aa4353cf7ccb5ea21249f4c7d3e3e')),
      ('fn_ctc_registru_avanseaza(uuid,bigint,text)', 'fn_ctc_registru_avanseaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd68d67c72d3978d7fe2cca81b72f22b5')),
      ('fn_ctc_registru_bifa(uuid,bigint,text,integer,text,date)', 'fn_ctc_registru_bifa', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_semnaturi', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '2cdc7288e22a62ecf410d54ba22ff296')),
      ('fn_ctc_registru_bifa_retrage(uuid,bigint,text)', 'fn_ctc_registru_bifa_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_semnaturi', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '8daf657cecd4be64037861a6a7cee511')),
      ('fn_ctc_registru_serie_istorica(uuid,bigint,text,text,text)', 'fn_ctc_registru_serie_istorica', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_serii', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '789064109a3b024e9ae29c1729f1a8b0')),
      ('fn_ctc_registru_import_istoric(uuid,bigint,text,bigint,bigint,text,text)', 'fn_ctc_registru_import_istoric', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'dc23079d3f647d3d7448fb07f45b905e'))
      -- <<< DETALII APLICATE
    ) v(fn, nume, livrat) LOOP
    IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nume) <> 1 OR to_regprocedure('public.' || r.fn) IS NULL THEN
      RAISE EXCEPTION '20270130b: starea nu e cea asteptata (%: lipseste sau are supraincarcari); nimic schimbat', r.nume;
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
      RAISE EXCEPTION '20270130b: starea nu e cea asteptata (%): %; nimic schimbat', r.nume, v_rau;
    END IF;
  END LOOP;
  -- funcțiile chemate de blocurile noi, cu corpurile livrate (aceleași amprente ca în 20270129a / 20270130a)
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
    RAISE EXCEPTION '20270130b: fn_ctc_drept / fn_ctc_carte_drept / fn_executie_proiect_permis lipsesc sau nu au amprentele livrate; nimic schimbat';
  END IF;
  RAISE NOTICE '20270130b: starea de pornire OK (89 de functii fn_ctc_, 20270130a exact, cele 15 functii cu corpurile 20270122a / 20270123a)';
END $stare$;

-- ─── 2. Corpurile noi (generate): corpul aplicat + blocurile „20270130b” ──────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fn_ctc_config_noua(p_carte bigint, p_profil_versiune_id bigint, p_setari jsonb, p_motiv text)
RETURNS public.ctc_carte_configuratii
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte public.ctc_carti%ROWTYPE; v_activa public.ctc_carte_configuratii%ROWTYPE; v_noua public.ctc_carte_configuratii%ROWTYPE;
        v_ver integer; v_volume text[];
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: configurația cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> 20270130b: accesul la proiectul cărții în Execuție, imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, stările)
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: configurația cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  -- >>> 20270130b: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270130b
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul configurației lipsește sau e prea lung (max. 500)' USING ERRCODE = '22023';
  END IF;
  IF NOT public.fn_ctc_config_setari_valide(p_setari) THEN
    RAISE EXCEPTION 'ctc: setările configurației nu sunt din listele permise (fiecare setare, numerotarea pe tip de document și volumele sunt obligatorii și enumerate)' USING ERRCODE = '22023';
  END IF;
  -- L01: cartea, apoi configurațiile ei
  SELECT c.* INTO v_carte FROM public.ctc_carti c WHERE c.id = p_carte FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: configurația cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id
                  WHERE v.id = p_profil_versiune_id AND v.stare = 'activa' AND p.activ) THEN
    RAISE EXCEPTION 'ctc: versiunea de profil nu există sau nu e activă' USING ERRCODE = '22023';
  END IF;
  v_volume := ARRAY(SELECT jsonb_array_elements_text(p_setari -> 'volume'));
  PERFORM 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte ORDER BY k.id FOR UPDATE;
  PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte ORDER BY u.id FOR SHARE;
  SELECT k.* INTO v_activa FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa';
  IF FOUND
     AND v_activa.profil_versiune_id = p_profil_versiune_id AND v_activa.numerotare = (p_setari -> 'numerotare')
     AND v_activa.plansa_pvla = (p_setari ->> 'plansa_pvla') AND v_activa.forma_tabel_sudura = (p_setari ->> 'forma_tabel_sudura')
     AND v_activa.locul_probelor = (p_setari ->> 'locul_probelor') AND v_activa.cuplari_dupa_proba_finala = (p_setari ->> 'cuplari_dupa_proba_finala')
     AND v_activa.inchidere_dupa_proba_finala = (p_setari ->> 'inchidere_dupa_proba_finala') AND v_activa.locul_etalonarilor = (p_setari ->> 'locul_etalonarilor')
     AND v_activa.isc_pe_fd = (p_setari ->> 'isc_pe_fd') AND v_activa.informare_autoritati = (p_setari ->> 'informare_autoritati')
     AND v_activa.pachet_proba = (p_setari ->> 'pachet_proba') AND v_activa.pachet_lansare = (p_setari ->> 'pachet_lansare')
     AND v_activa.volume = v_volume THEN
    RAISE EXCEPTION 'ctc: configurația e identică cu versiunea activă %; nu se creează o versiune nouă', v_activa.versiune USING ERRCODE = '23505';
  END IF;
  -- volumele nu se pot scoate cât au unități active (Jakarinos r1 P2): unitatea rămâne în volumul ei; se retrage întâi
  IF EXISTS (SELECT 1 FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte AND u.stare = 'activa' AND NOT (u.volum = ANY (v_volume))) THEN
    RAISE EXCEPTION 'ctc: configurația scoate un volum care are unități active (%); unitățile se retrag întâi',
      (SELECT string_agg(DISTINCT u.volum, ', ') FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte AND u.stare = 'activa' AND NOT (u.volum = ANY (v_volume)))
      USING ERRCODE = '23514';
  END IF;
  SELECT coalesce(max(k.versiune), 0) + 1 INTO v_ver FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte;
  UPDATE public.ctc_carte_configuratii k SET stare = 'inlocuita', inlocuita_la = now() WHERE k.carte_id = p_carte AND k.stare = 'activa';
  INSERT INTO public.ctc_carte_configuratii (carte_id, versiune, stare, profil_versiune_id, numerotare, plansa_pvla, forma_tabel_sudura, locul_probelor,
      cuplari_dupa_proba_finala, inchidere_dupa_proba_finala, locul_etalonarilor, isc_pe_fd, informare_autoritati, pachet_proba, pachet_lansare, volume, motiv, creat_de)
  VALUES (p_carte, v_ver, 'activa', p_profil_versiune_id, p_setari -> 'numerotare', p_setari ->> 'plansa_pvla', p_setari ->> 'forma_tabel_sudura', p_setari ->> 'locul_probelor',
      p_setari ->> 'cuplari_dupa_proba_finala', p_setari ->> 'inchidere_dupa_proba_finala', p_setari ->> 'locul_etalonarilor', p_setari ->> 'isc_pe_fd',
      p_setari ->> 'informare_autoritati', p_setari ->> 'pachet_proba', p_setari ->> 'pachet_lansare', v_volume, btrim(p_motiv), auth.uid())
  RETURNING * INTO v_noua;
  -- >>> 20270130b: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: configurația cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  RETURN v_noua;
  -- >>> 20270130b: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: configurația cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270130b
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_unitate_adauga(p_carte bigint, p_tip text, p_cod text, p_denumire text, p_volum text, p_localizare text,
                                              p_km_start_m integer, p_km_end_m integer, p_segmente jsonb, p_tronson_id bigint, p_pozitie_in_carte text)
RETURNS public.ctc_carte_unitati
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte public.ctc_carti%ROWTYPE; v_cfg public.ctc_carte_configuratii%ROWTYPE; v_u public.ctc_carte_unitati%ROWTYPE; v_ordine integer;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> 20270130b: accesul la proiectul cărții în Execuție, imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, stările)
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  -- >>> 20270130b: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270130b
  SELECT c.* INTO v_carte FROM public.ctc_carti c WHERE c.id = p_carte FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501'; END IF;
  SELECT k.* INTO v_cfg FROM public.ctc_carte_configuratii k WHERE k.carte_id = p_carte AND k.stare = 'activa';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ctc: cartea nu are configurație activă; configurația se fixează înaintea unităților' USING ERRCODE = '23514';
  END IF;
  IF p_volum IS NULL OR NOT (p_volum = ANY (v_cfg.volume)) THEN
    RAISE EXCEPTION 'ctc: volumul nu e în configurația activă a cărții' USING ERRCODE = '23514';
  END IF;
  PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte ORDER BY u.id FOR UPDATE;
  SELECT coalesce(max(u.ordine), 0) + 10 INTO v_ordine FROM public.ctc_carte_unitati u WHERE u.carte_id = p_carte;
  INSERT INTO public.ctc_carte_unitati (carte_id, tip, cod, denumire, volum, localizare, km_start_m, km_end_m, segmente, tronson_id, pozitie_in_carte, ordine, creat_de)
  VALUES (p_carte, p_tip, btrim(p_cod), btrim(p_denumire), p_volum, p_localizare, p_km_start_m, p_km_end_m, p_segmente, p_tronson_id,
          coalesce(p_pozitie_in_carte, 'normala'), v_ordine, auth.uid())
  RETURNING * INTO v_u;
  -- >>> 20270130b: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  RETURN v_u;
  -- >>> 20270130b: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270130b
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_unitate_retrage(p_unitate bigint, p_motiv text) RETURNS public.ctc_carte_unitati
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_u public.ctc_carte_unitati%ROWTYPE; v_carte bigint;
BEGIN
  -- >>> 20270130b: la început, înaintea validărilor: dreptul pe cartea țintei și accesul la proiectul ei
  IF NOT coalesce(public.fn_ctc_carte_drept((SELECT u.carte_id FROM public.ctc_carte_unitati u WHERE u.id = p_unitate), true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = (SELECT u.carte_id FROM public.ctc_carte_unitati u WHERE u.id = p_unitate)), false), false) THEN
    RAISE EXCEPTION 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul retragerii lipsește sau e prea lung (max. 500)' USING ERRCODE = '22023';
  END IF;
  SELECT u.carte_id INTO v_carte FROM public.ctc_carte_unitati u WHERE u.id = p_unitate;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> 20270130b: accesul la proiectul cărții în Execuție, imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, stările)
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  -- >>> 20270130b: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270130b
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR UPDATE;
  SELECT u.* INTO v_u FROM public.ctc_carte_unitati u WHERE u.id = p_unitate FOR UPDATE;
  IF v_u.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: unitatea e deja retrasă' USING ERRCODE = '23514'; END IF;
  UPDATE public.ctc_carte_unitati u SET stare = 'retrasa', motiv_retragere = btrim(p_motiv) WHERE u.id = p_unitate RETURNING * INTO v_u;
  -- >>> 20270130b: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  RETURN v_u;
  -- >>> 20270130b: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270130b
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_rand_salveaza(p_carte bigint, p_identificator text, p_tip_cerinta text, p_descriere text, p_faza_determinanta boolean,
                                                   p_piesa_ceruta text, p_stare text)
RETURNS public.ctc_pccvi_randuri
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_r public.ctc_pccvi_randuri%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> 20270130b: accesul la proiectul cărții în Execuție, imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, stările)
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  -- >>> 20270130b: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270130b
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = p_carte FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501'; END IF;
  SELECT r.* INTO v_r FROM public.ctc_pccvi_randuri r WHERE r.carte_id = p_carte AND r.identificator = btrim(p_identificator) FOR UPDATE;
  IF FOUND THEN
    UPDATE public.ctc_pccvi_randuri r
       SET tip_cerinta = p_tip_cerinta, descriere = btrim(p_descriere), faza_determinanta = coalesce(p_faza_determinanta, false),
           piesa_ceruta = nullif(btrim(coalesce(p_piesa_ceruta, '')), ''), stare = p_stare
     WHERE r.id = v_r.id RETURNING * INTO v_r;
  ELSE
    INSERT INTO public.ctc_pccvi_randuri (carte_id, identificator, tip_cerinta, descriere, faza_determinanta, piesa_ceruta, sursa, stare, creat_de, actualizat_de)
    VALUES (p_carte, btrim(p_identificator), p_tip_cerinta, btrim(p_descriere), coalesce(p_faza_determinanta, false),
            nullif(btrim(coalesce(p_piesa_ceruta, '')), ''), 'manual', p_stare, auth.uid(), auth.uid())
    RETURNING * INTO v_r;
  END IF;
  -- >>> 20270130b: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  RETURN v_r;
  -- >>> 20270130b: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270130b
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_confirma(p_carte bigint, p_observatii text) RETURNS public.ctc_pccvi_confirmari
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_n integer; v_extrase integer; v_amp text; v_k public.ctc_pccvi_confirmari%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> 20270130b: accesul la proiectul cărții în Execuție, imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, stările)
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  -- >>> 20270130b: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270130b
  IF p_observatii IS NOT NULL AND length(p_observatii) > 1000 THEN RAISE EXCEPTION 'ctc: observațiile depășesc 1000 de caractere' USING ERRCODE = '22023'; END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = p_carte FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.ctc_pccvi_randuri r WHERE r.carte_id = p_carte ORDER BY r.id FOR UPDATE;
  SELECT count(*), count(*) FILTER (WHERE r.stare = 'extras') INTO v_n, v_extrase FROM public.ctc_pccvi_randuri r WHERE r.carte_id = p_carte;
  IF v_n = 0 THEN RAISE EXCEPTION 'ctc: PCCVI-ul nu are rânduri; nu există ce confirma' USING ERRCODE = '23514'; END IF;
  IF v_extrase > 0 THEN RAISE EXCEPTION 'ctc: % rânduri PCCVI sunt doar extrase (neconfirmate / nerespinse)', v_extrase USING ERRCODE = '23514'; END IF;
  v_amp := public.fn_ctc_pccvi_amprenta(p_carte);
  INSERT INTO public.ctc_pccvi_confirmari (carte_id, amprenta, nr_randuri, observatii, confirmat_de, confirmat_la)
  VALUES (p_carte, v_amp, v_n, nullif(btrim(coalesce(p_observatii, '')), ''), auth.uid(), now())
  ON CONFLICT (carte_id) DO UPDATE SET amprenta = EXCLUDED.amprenta, nr_randuri = EXCLUDED.nr_randuri, observatii = EXCLUDED.observatii,
    confirmat_de = EXCLUDED.confirmat_de, confirmat_la = EXCLUDED.confirmat_la
  RETURNING * INTO v_k;
  -- >>> 20270130b: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  RETURN v_k;
  -- >>> 20270130b: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270130b
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_emite(p_cheie uuid, p_carte bigint, p_pozitie_cod text, p_unitate bigint, p_proba bigint, p_roluri_extra text[], p_tipareste boolean)
RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_proiect bigint; v_cfg public.ctc_carte_configuratii%ROWTYPE; v_poz public.ctc_profil_pozitii%ROWTYPE; v_tip text;
        v_roluri text[]; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> 20270130b: accesul la proiectul cărții în Execuție, imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, stările)
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  -- >>> 20270130b: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270130b
  IF p_tipareste IS NULL OR p_pozitie_cod IS NULL THEN
    RAISE EXCEPTION 'ctc: emiterea cere poziția din profil și alegerea tipăririi' USING ERRCODE = '22023';
  END IF;
  IF p_roluri_extra IS NOT NULL AND (array_position(p_roluri_extra, NULL) IS NOT NULL
     OR NOT (p_roluri_extra <@ ARRAY(SELECT jsonb_array_elements_text(public.fn_ctc_registru_optiuni() -> 'roluri')))) THEN
    RAISE EXCEPTION 'ctc: rolurile în plus nu sunt din lista rolurilor de semnătură' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'emite', md5(jsonb_build_array(p_carte, p_pozitie_cod, p_unitate, p_proba,
             (SELECT coalesce(jsonb_agg(DISTINCT r ORDER BY r), '[]'::jsonb) FROM unnest(coalesce(p_roluri_extra, '{}')) r), p_tipareste)::text));
  -- >>> 20270130b: reîncercare (cheia există, poate după așteptarea unei cereri necomise): dreptul pe carte și accesul REVERIFICATE înainte de rezultat
  IF v_rez IS NOT NULL AND (NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false)) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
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
  INSERT INTO public.ctc_registru_documente (carte_id, volum, tip_document, pozitie_id, unitate_id, proba_id, origine, versiune, stare,
                                             roluri_cerute, creat_de, actualizat_de)
  VALUES (p_carte, v_poz.volum, v_tip, v_poz.id, p_unitate, p_proba, 'emis', 1, 'ciorna', v_roluri, auth.uid(), auth.uid())
  RETURNING * INTO v_d;
  IF p_tipareste THEN v_d := public.fn_ctc_registru_aloca(v_d.id, v_cfg.id); END IF;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  -- >>> 20270130b: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  RETURN v_d;
  -- >>> 20270130b: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270130b
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_tipareste(p_cheie uuid, p_document bigint) RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_cfg public.ctc_carte_configuratii%ROWTYPE; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> 20270130b: accesul la proiectul cărții în Execuție, imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, stările)
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  -- >>> 20270130b: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270130b
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'tipareste', md5(jsonb_build_array(p_document)::text));
  -- >>> 20270130b: reîncercare (cheia există, poate după așteptarea unei cereri necomise): dreptul pe carte și accesul REVERIFICATE înainte de rezultat
  IF v_rez IS NOT NULL AND (NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false)) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  IF v_rez IS NOT NULL THEN SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_rez; RETURN v_d; END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
  SELECT k.* INTO v_cfg FROM public.ctc_carte_configuratii k WHERE k.carte_id = v_carte AND k.stare = 'activa' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: cartea nu are configurație activă' USING ERRCODE = '23514'; END IF;
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = p_document FOR UPDATE;
  IF v_d.stare <> 'ciorna' THEN RAISE EXCEPTION 'ctc: doar o ciornă se tipărește (documentul e %)', v_d.stare USING ERRCODE = '23514'; END IF;
  v_d := public.fn_ctc_registru_aloca(v_d.id, v_cfg.id);
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  -- >>> 20270130b: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  RETURN v_d;
  -- >>> 20270130b: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270130b
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_versiune_noua(p_cheie uuid, p_document bigint, p_motiv text) RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_v public.ctc_registru_documente%ROWTYPE; v_n public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> 20270130b: accesul la proiectul cărții în Execuție, imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, stările)
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  -- >>> 20270130b: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270130b
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 450 THEN
    RAISE EXCEPTION 'ctc: motivul versiunii noi lipsește sau e prea lung (max. 450)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'versiune_noua', md5(jsonb_build_array(p_document, btrim(p_motiv))::text));
  -- >>> 20270130b: reîncercare (cheia există, poate după așteptarea unei cereri necomise): dreptul pe carte și accesul REVERIFICATE înainte de rezultat
  IF v_rez IS NOT NULL AND (NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false)) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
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
  -- >>> 20270130b: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  RETURN v_n;
  -- >>> 20270130b: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270130b
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_anuleaza(p_cheie uuid, p_document bigint, p_motiv text) RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> 20270130b: accesul la proiectul cărții în Execuție, imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, stările)
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  -- >>> 20270130b: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270130b
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul anulării lipsește sau e prea lung (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'anuleaza', md5(jsonb_build_array(p_document, btrim(p_motiv))::text));
  -- >>> 20270130b: reîncercare (cheia există, poate după așteptarea unei cereri necomise): dreptul pe carte și accesul REVERIFICATE înainte de rezultat
  IF v_rez IS NOT NULL AND (NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false)) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  IF v_rez IS NOT NULL THEN SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_rez; RETURN v_d; END IF;
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = p_document FOR UPDATE;
  IF v_d.stare = 'anulat' THEN RAISE EXCEPTION 'ctc: documentul e deja anulat' USING ERRCODE = '23514'; END IF;
  UPDATE public.ctc_registru_documente d SET stare = 'anulat', motiv_anulare = btrim(p_motiv) WHERE d.id = p_document RETURNING * INTO v_d;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  -- >>> 20270130b: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  RETURN v_d;
  -- >>> 20270130b: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270130b
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_scan(p_cheie uuid, p_document bigint, p_cale text) RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> 20270130b: accesul la proiectul cărții în Execuție, imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, stările)
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  -- >>> 20270130b: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270130b
  IF p_cale IS NULL OR left(p_cale, length('registru/' || v_carte || '/' || p_document || '/')) <> 'registru/' || v_carte || '/' || p_document || '/' THEN
    RAISE EXCEPTION 'ctc: scanul stă sub registru/<carte>/<document>/' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'scan', md5(jsonb_build_array(p_document, p_cale)::text));
  -- >>> 20270130b: reîncercare (cheia există, poate după așteptarea unei cereri necomise): dreptul pe carte și accesul REVERIFICATE înainte de rezultat
  IF v_rez IS NOT NULL AND (NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false)) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  IF v_rez IS NOT NULL THEN SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_rez; RETURN v_d; END IF;
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = p_document FOR UPDATE;
  IF v_d.stare <> 'tiparit' THEN RAISE EXCEPTION 'ctc: scanul se încarcă pe un document tipărit, înainte de semnare (documentul e %)', v_d.stare USING ERRCODE = '23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'ctc-documente' AND o.name = p_cale) THEN
    RAISE EXCEPTION 'ctc: fișierul scanului nu există în arhiva CTC' USING ERRCODE = '23514';
  END IF;
  UPDATE public.ctc_registru_documente d SET sursa_fisier = p_cale WHERE d.id = p_document RETURNING * INTO v_d;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  -- >>> 20270130b: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  RETURN v_d;
  -- >>> 20270130b: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270130b
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_avanseaza(p_cheie uuid, p_document bigint, p_stare text) RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE; v_lipsa text;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> 20270130b: accesul la proiectul cărții în Execuție, imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, stările)
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  -- >>> 20270130b: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270130b
  IF p_stare IS NULL OR p_stare NOT IN ('semnat', 'in_carte') THEN
    RAISE EXCEPTION 'ctc: avansarea duce doar în semnat sau în carte (tipărirea și anularea au RPC-urile lor)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'avanseaza', md5(jsonb_build_array(p_document, p_stare)::text));
  -- >>> 20270130b: reîncercare (cheia există, poate după așteptarea unei cereri necomise): dreptul pe carte și accesul REVERIFICATE înainte de rezultat
  IF v_rez IS NOT NULL AND (NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false)) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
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
  -- >>> 20270130b: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  RETURN v_d;
  -- >>> 20270130b: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270130b
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_bifa(p_cheie uuid, p_document bigint, p_rol text, p_employee integer, p_extern text, p_data date)
RETURNS public.ctc_registru_semnaturi
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE; v_z public.ctc_registru_semnaturi%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> 20270130b: accesul la proiectul cărții în Execuție, imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, stările)
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  -- >>> 20270130b: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270130b
  IF p_rol IS NULL OR p_data IS NULL OR (p_employee IS NULL) = (nullif(btrim(coalesce(p_extern, '')), '') IS NULL) THEN
    RAISE EXCEPTION 'ctc: bifa cere rolul, data și exact un semnatar (angajat sau extern)' USING ERRCODE = '22023';
  END IF;
  IF p_data > (now() AT TIME ZONE 'Europe/Bucharest')::date THEN
    RAISE EXCEPTION 'ctc: data semnării nu poate fi în viitor' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'bifa', md5(jsonb_build_array(p_document, p_rol, p_employee, nullif(btrim(coalesce(p_extern, '')), ''), p_data)::text));
  -- >>> 20270130b: reîncercare (cheia există, poate după așteptarea unei cereri necomise): dreptul pe carte și accesul REVERIFICATE înainte de rezultat
  IF v_rez IS NOT NULL AND (NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false)) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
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
  -- >>> 20270130b: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  RETURN v_z;
  -- >>> 20270130b: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270130b
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_bifa_retrage(p_cheie uuid, p_semnatura bigint, p_motiv text) RETURNS public.ctc_registru_semnaturi
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_doc bigint; v_d public.ctc_registru_documente%ROWTYPE; v_z public.ctc_registru_semnaturi%ROWTYPE;
BEGIN
  SELECT z.carte_id, z.document_id INTO v_carte, v_doc FROM public.ctc_registru_semnaturi z WHERE z.id = p_semnatura;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> 20270130b: accesul la proiectul cărții în Execuție, imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, stările)
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  -- >>> 20270130b: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270130b
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 500 THEN
    RAISE EXCEPTION 'ctc: motivul retragerii lipsește sau e prea lung (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'bifa_retrage', md5(jsonb_build_array(p_semnatura, btrim(p_motiv))::text));
  -- >>> 20270130b: reîncercare (cheia există, poate după așteptarea unei cereri necomise): dreptul pe carte și accesul REVERIFICATE înainte de rezultat
  IF v_rez IS NOT NULL AND (NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false)) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  IF v_rez IS NOT NULL THEN SELECT z.* INTO v_z FROM public.ctc_registru_semnaturi z WHERE z.id = v_rez; RETURN v_z; END IF;
  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = v_doc FOR UPDATE;
  SELECT z.* INTO v_z FROM public.ctc_registru_semnaturi z WHERE z.id = p_semnatura FOR UPDATE;
  IF v_d.stare <> 'tiparit' THEN RAISE EXCEPTION 'ctc: bifele se retrag doar cât documentul e tipărit (după semnare = versiune nouă, D13)' USING ERRCODE = '23514'; END IF;
  IF v_z.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: bifa e deja retrasă' USING ERRCODE = '23514'; END IF;
  UPDATE public.ctc_registru_semnaturi z SET stare = 'retrasa', motiv_retragere = btrim(p_motiv) WHERE z.id = p_semnatura RETURNING * INTO v_z;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_z.id WHERE i.cheie = p_cheie;
  -- >>> 20270130b: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  RETURN v_z;
  -- >>> 20270130b: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270130b
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_serie_istorica(p_cheie uuid, p_carte bigint, p_volum text, p_eticheta text, p_descriere text)
RETURNS public.ctc_registru_serii
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_cfg public.ctc_carte_configuratii%ROWTYPE; v_s public.ctc_registru_serii%ROWTYPE;
BEGIN
  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> 20270130b: accesul la proiectul cărții în Execuție, imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, stările)
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  -- >>> 20270130b: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270130b
  IF p_volum IS NULL OR p_eticheta IS NULL OR btrim(p_eticheta) !~ '^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,29}$'
     OR p_descriere IS NULL OR btrim(p_descriere) = '' OR length(p_descriere) > 500 THEN
    RAISE EXCEPTION 'ctc: seria istorică cere volumul, eticheta (max. 30, litere / cifre) și semnificația ei (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'serie_istorica', md5(jsonb_build_array(p_carte, p_volum, btrim(p_eticheta), btrim(p_descriere))::text));
  -- >>> 20270130b: reîncercare (cheia există, poate după așteptarea unei cereri necomise): dreptul pe carte și accesul REVERIFICATE înainte de rezultat
  IF v_rez IS NOT NULL AND (NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false)) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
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
  -- >>> 20270130b: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  RETURN v_s;
  -- >>> 20270130b: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270130b
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_registru_import_istoric(p_cheie uuid, p_serie bigint, p_pozitie_cod text, p_unitate bigint, p_proba bigint,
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
  -- >>> 20270130b: accesul la proiectul cărții în Execuție, imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, stările)
  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  -- >>> 20270130b: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270130b
  IF p_pozitie_cod IS NULL OR p_numar_tiparit IS NULL OR btrim(p_numar_tiparit) = '' OR length(p_numar_tiparit) > 60
     OR p_numar_canonic IS NULL OR btrim(p_numar_canonic) = '' OR length(btrim(p_numar_canonic)) > 60 THEN
    RAISE EXCEPTION 'ctc: importul istoric cere poziția, numărul tipărit (integral, max. 60) și forma lui canonică confirmată' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'import_istoric', md5(jsonb_build_array(p_serie, p_pozitie_cod, p_unitate, p_proba, p_numar_tiparit, btrim(p_numar_canonic))::text));
  -- >>> 20270130b: reîncercare (cheia există, poate după așteptarea unei cereri necomise): dreptul pe carte și accesul REVERIFICATE înainte de rezultat
  IF v_rez IS NOT NULL AND (NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false)) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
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
  INSERT INTO public.ctc_registru_documente (carte_id, volum, tip_document, pozitie_id, unitate_id, proba_id, origine, serie_id,
                                             numar_tiparit, numar_canonic, versiune, stare, roluri_cerute, creat_de, actualizat_de)
  VALUES (v_carte, v_s.volum, v_tip, v_poz.id, p_unitate, p_proba, 'import_istoric', v_s.id,
          p_numar_tiparit, btrim(p_numar_canonic), 1, 'tiparit', v_poz.roluri_semnatari, auth.uid(), auth.uid())
  RETURNING * INTO v_d;
  UPDATE public.ctc_registru_intentii i SET rezultat_id = v_d.id WHERE i.cheie = p_cheie;
  -- >>> 20270130b: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270130b
  RETURN v_d;
  -- >>> 20270130b: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270130b
END $f$;

-- ─── 3. Postcondiții ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_are jsonb; v_rau text; v_n integer;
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
  -- cele 15 funcții: detaliul NOU, câmp cu câmp (proprietar, drepturi, DEFINER, calea, volatilitatea = cele aplicate; doar corpul diferă)
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII 20270130b (generate de scripts/pglite/genereaza_20270130b.cjs; corp_md5 = corpul generat, verificat de proba PGlite)
      ('fn_ctc_config_noua(bigint,bigint,jsonb,text)', 'fn_ctc_config_noua', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_configuratii', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '09501bacacd6a5dfa80e37c8e20707ff')),
      ('fn_ctc_unitate_adauga(bigint,text,text,text,text,text,integer,integer,jsonb,bigint,text)', 'fn_ctc_unitate_adauga', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_unitati', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '205c65941f8bc7c4ffb210665f9866b9')),
      ('fn_ctc_unitate_retrage(bigint,text)', 'fn_ctc_unitate_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_unitati', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '68e5e502b5706433b56e1b2e2040ddac')),
      ('fn_ctc_pccvi_rand_salveaza(bigint,text,text,text,boolean,text,text)', 'fn_ctc_pccvi_rand_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pccvi_randuri', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'c2eff1c15f502a2f72bca02db6992c90')),
      ('fn_ctc_pccvi_confirma(bigint,text)', 'fn_ctc_pccvi_confirma', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pccvi_confirmari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'bfb5cc4dfa1d478543b54c4056781401')),
      ('fn_ctc_registru_emite(uuid,bigint,text,bigint,bigint,text[],boolean)', 'fn_ctc_registru_emite', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'fb6255180d2a3c2154489b1e0d8d6de7')),
      ('fn_ctc_registru_tipareste(uuid,bigint)', 'fn_ctc_registru_tipareste', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '0178f234cea467352e374321f8aca0f3')),
      ('fn_ctc_registru_versiune_noua(uuid,bigint,text)', 'fn_ctc_registru_versiune_noua', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'b979763626558c58d5b8944dfd49c9e3')),
      ('fn_ctc_registru_anuleaza(uuid,bigint,text)', 'fn_ctc_registru_anuleaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '11b52b4f4efceba4818f9ce2fdcb0f4f')),
      ('fn_ctc_registru_scan(uuid,bigint,text)', 'fn_ctc_registru_scan', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'c9f303597eb5fa0fcf56d285d3ebb754')),
      ('fn_ctc_registru_avanseaza(uuid,bigint,text)', 'fn_ctc_registru_avanseaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '99939df4c6dcc39c4334a303cc14ef88')),
      ('fn_ctc_registru_bifa(uuid,bigint,text,integer,text,date)', 'fn_ctc_registru_bifa', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_semnaturi', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '34ef4816cf73f74d2e65ed77b75077df')),
      ('fn_ctc_registru_bifa_retrage(uuid,bigint,text)', 'fn_ctc_registru_bifa_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_semnaturi', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '4e2abc7fb15e977563154f2a03c4c01a')),
      ('fn_ctc_registru_serie_istorica(uuid,bigint,text,text,text)', 'fn_ctc_registru_serie_istorica', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_serii', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '7440522e0113b6916744b335a11f2e7e')),
      ('fn_ctc_registru_import_istoric(uuid,bigint,text,bigint,bigint,text,text)', 'fn_ctc_registru_import_istoric', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '5b149b6d78c681d3905fd55347d104b3'))
      -- <<< DETALII 20270130b
    ) v(fn, nume, livrat) LOOP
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
      FROM (SELECT jsonb_object_keys(coalesce(v_are, '{}'::jsonb)) AS k UNION SELECT jsonb_object_keys(r.livrat)) c
     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);
    IF v_rau IS NOT NULL OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nume) <> 1 THEN
      RAISE EXCEPTION '20270130b: postconditie: functia % (%)', r.nume, coalesce(v_rau, 'supraincarcari');
    END IF;
  END LOOP;
  -- nicio funcție fn_ctc_ nouă sau scoasă: același număr ca în $stare$, toate din lista celor 89, câte o supraîncărcare
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%';
  IF v_n IS DISTINCT FROM current_setting('gazpet.s0aacc_nfn', true)::integer
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' GROUP BY p.proname HAVING count(*) > 1) THEN
    RAISE EXCEPTION '20270130b: postconditie: % functii fn_ctc_ (asteptat %, ca inainte, toate din lista celor 89, cate o supraincarcare)', v_n, current_setting('gazpet.s0aacc_nfn', true);
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270130b_ctc_acces_proiect_carte:' || txid_current() THEN
    RAISE EXCEPTION '20270130b: garda final invalida';
  END IF;
  RAISE NOTICE '20270130b: sfarsit la % ms de la BEGIN, % ms de la blocarea tabelului', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
