-- Version 20270201120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   PLAFONUL EXTINS (15000 ms, doar în fereastra 21:00–06:00 Europe/Bucharest sau ziua cu acordul owner-ului dat runnerului, docs/LIVRARE_L15_V2.md §7 / §9),
--   aceeași regulă ca 20270129a / 20270130a / 20270130b / 20270131a. Manifestul .l15.tsv îl generează coordonatorul pe clonă (scripts/livrare_l15_manifest.sh
--   --iesire); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai runnerului): supabase/tests/20270201a_ctc_citire_proiect_carte.l15.obiecte.tsv.
--   Preview pe producție (doar citire, doar numărători): supabase/tests/20270201a_ctc_citire_proiect_carte_preview.sql. Dry-run pe clonă după aplicare
--   (ROLLBACK): supabase/tests/20270201a_ctc_citire_proiect_carte_dryrun.sql. Concurența (cluster dispensabil, două sesiuni):
--   supabase/tests/20270201a_ctc_citire_proiect_carte_concurenta.sh. Proba locală: scripts/pglite/test_ctc_citire_proiect_local.mjs. Fișierul e GENERAT:
--   scripts/pglite/genereaza_20270201a.cjs (șablonul supabase/tests/20270201a_ctc_citire_proiect_carte_migrare.sablon + corpurile aplicate cu blocurile inserate).
-- ZIUA (cu acordul owner-ului): LOCK-ul e scris STATIC, la nivelul de sus, pe o linie, în forma acceptată de runner, deci setul relațiilor pentru
--   verificarea de zi se stabilește din text (cele 9 tabele + vederea, cu relațiile ei sursă); nimic dinamic (fără EXECUTE).
-- 20270201a_ctc_citire_proiect_carte — CTC: CITIREA datelor cărții S0a / S0b după accesul la PROIECTUL cărții + garda surselor la sfârșitul instrucțiunii.
--   Decizia owner-ului (03.12.2026, varianta A): o singură migrare, după S4a (20270131a). Contractul: docs/ctc/S0_ACCES_PROIECT.md §5–§7.
-- Ce face:
--   1. fn_ctc_carte_citire(carte) — O SINGURĂ definiție (L19) a citirii pe carte: dreptul CTC de citire pe carte (fn_ctc_carte_drept(carte, false)) ȘI
--      accesul la proiectul cărții în Execuție (fn_executie_proiect_permis(proiect, false)) — aceeași regulă ca politicile S9a / S6 / S4a și ca RPC-urile
--      20270130b. SECURITY DEFINER (proiectul cărții se citește ca proprietar: un cont cu modulul CTC dar fără steagul vechi nu vede rândul din ctc_carti,
--      iar răspunsul nu trebuie să depindă de asta); EXECUTE doar pentru authenticated (politicile o cheamă ca apelantul). Fără oracol: o carte
--      inexistentă, a unui proiect nepermis sau fără proiect (cont restrâns) = același „nu”.
--   2. POLITICILE DE CITIRE (ALTER POLICY: același nume, aceeași comandă, aceleași roluri; doar expresia): ctc_carte_configuratii, ctc_carte_unitati,
--      ctc_pccvi_randuri, ctc_pccvi_confirmari, ctc_registru_serii, ctc_registru_documente, ctc_registru_semnaturi = fn_ctc_carte_citire(carte_id);
--      ctc_registru_intentii (cheile proprii) = în plus rezultatul cheii e vizibil (documentul / bifa / seria, pe cartea lui); ctc_documente_carte_surse_noi_r
--      (RESTRICTIVE; rândurile pe sursele vechi rămân exact ca azi) = sursele noi doar cu fn_ctc_carte_citire(carte_id). Vederea v_ctc_carte_schelet
--      (security_invoker) arată o carte doar cui o poate citi (altfel rândul ar „minți”: fără configurație / PCCVI lipsă).
--   3. GARDA SURSELOR (varianta A): fn_ctc_doc_sursa_garda (trigger BEFORE) = corpul 20270123a VERBATIM + accesul la proiectul cărții (cartea veche la
--      mutare / întoarcere / ștergere, cartea nouă la scriere), imediat după dreptul pe carte; PLUS trei trigger-e NOI la SFÂRȘITUL INSTRUCȚIUNII
--      (trg_ctc_doc_sursa_garda_final_ins / _upd / _del: AFTER … FOR EACH STATEMENT, cu tabelele de tranziție; fn_ctc_doc_sursa_garda_final), care
--      REVERIFICĂ, pe TOATE rândurile scrise de instrucțiune pe o sursă nouă (înainte sau după), contul logat, dreptul de scriere CTC + accesul pe cartea
--      nouă și pe cea veche și, când legătura s-a schimbat, dreptul pe entitatea referită (aceeași regulă ca garda BEFORE). De ce: după un trigger BEFORE
--      instrucțiunea mai poate AȘTEPTA (unicitatea cheii primare cu un id dat explicit care se ciocnește cu o inserare necomisă, cheile străine — verificate
--      de trigger-ele lor de rând, care rulează înaintea celor de instrucțiune —, un lock de rând); trigger-ul de instrucțiune rulează după toate și le
--      vede pe toate rândurile odată. Acces / drept retras oricând până la sfârșitul instrucțiunii = 42501, nimic scris. NU e amânat la COMMIT: runnerul
--      refuză obiectele amânabile într-o livrare cu plafon (PLAFON_AMANABIL: cod rulat la COMMIT, după garda de timp); o cerere a unui client (PostgREST)
--      e o singură instrucțiune, deci sfârșitul ei e ultimul pas înaintea COMMIT-ului (nicio RPC nu scrie în ctc_documente_carte).
--   4. Reîncercarea S6 (fn_ctc_subtraversare_salveaza / _anuleaza): corpul aplicat VERBATIM + RETRY (cheia există, poate după așteptarea unei cereri
--      necomise: dreptul + accesul reverificate înainte de rezultat) + FINAL (înaintea rezultatului, după toate lock-urile și scrierile).
--   5. Restul din GO-ul S4a (fn_ctc_pccvi_coloane_salveaza): reîncercarea cu aceeași cheie întoarce rezultatul PRIMEI salvări (rândul scris atunci,
--      păstrat în jurnalul cheilor), nu starea de acum; o cheie scrisă înainte de această migrare (doar rand_id + versiune) primește rândul de acum DOAR
--      dacă e aceeași versiune (deci același conținut), altfel 40001 explicit; + FINAL ca la 4.
--   4–5, ÎNCADRAREA (aceeași clasă ca P1-ul 20270130b r6, Jakarinos #1268 r7): de imediat după verificarea de la început a dreptului + accesului până
--      la rezultat, corpul stă într-un bloc cu handler; ORICE eroare de acolo (versiunea / starea după lock, codul deja folosit, indexul unic al
--      instrucțiunii însăși, cheia CT409, lock) se întoarce doar dacă dreptul și accesul sunt încă valabile în momentul erorii; altfel 42501 generic,
--      fără nimic din starea cărții. Expresia handlerului = cea a FINAL-ului; înaintea încadrării nicio așteptare / scriere / cheie (generatorul o verifică).
--   Corpurile 3–5 = corpul aplicat (VERBATIM) + blocuri „-- >>> 20270201a … -- <<< 20270201a”; un singur rând ÎNLOCUIT (jurnalul S4a), cu rândul vechi
--   păstrat în bloc, în comentariu (proba PGlite: corpul nou fără blocuri, cu rândul vechi repus = corpul aplicat, octet cu octet).
--   NU aici (descrise în docs/ctc/S0_ACCES_PROIECT.md §7): RPC-urile S9a cu cheie (fn_ctc_executie_salveaza / _retrage, fn_ctc_sudor_adauga / _retrage)
--   citesc izo_suduri — schimbarea corpurilor lor intră în ritualul porților Izometrie, deci într-o migrare S9a separată; tabelele F1 (ctc_carti,
--   ctc_documente_carte pe sursele vechi, bucket-ul ctc-documente) rămân pe steagul vechi.
-- Owner-ul și conturile NErestrânse în Execuție: citesc exact ca azi (fn_executie_proiect_permis = adevărat). Conturile restrânse: exact ca azi pe
--   proiectele lor; cărțile altor proiecte (și cele fără proiect) nu le mai văd. Nicio dată atinsă.
-- Ordinea: 20270130a → 20270130b → 20270131a (aplicate) → ACEASTĂ migrare → PR-ul de ecran (lista cărților din „Schelet carte” după aceeași regulă).
-- Lock-uri (L01 / L06 / L14): LOCK TABLE … IN ACCESS EXCLUSIVE MODE NOWAIT pe cele 9 tabele ale politicilor + vederea (ALTER POLICY / CREATE TRIGGER /
--   CREATE OR REPLACE VIEW le cer oricum; LOCK pe vedere blochează și relațiile ei sursă: ctc_carti, ctc_profil_versiuni, ctc_profiluri), ÎNAINTEA
--   verificărilor de stare, ținut până la COMMIT; ocupat = 55P03, nimic schimbat. Ține câteva secunde (citirile CTC așteaptă cât ține).
-- IZO_PORTI: neatins — politici / trigger pe tabele ctc_*, corpuri fn_ctc_*, vederea CTC; nimic izo_* / executie_* / storage schimbat; sud_buletine și executie_probe_presiune doar citite din gardă (ca în 20270123a)
-- Revenire: supabase/revenire/20270201a_ctc_citire_proiect_carte_ROLLBACK.sql (repune politicile, vederea și corpurile VERBATIM; scoate trigger-ul și cele două funcții noi).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270201a_ctc_citire_proiect_carte:' || txid_current() THEN
    RAISE EXCEPTION '20270201a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270201a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270201a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270201a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270201a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270130a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270201a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('auth.uid()') IS NULL OR to_regclass('public.ctc_carti') IS NULL OR to_regclass('public.ctc_registru_documente') IS NULL
     OR to_regclass('public.ctc_documente_carte') IS NULL OR to_regclass('public.ctc_subtraversari') IS NULL OR to_regclass('public.ctc_pccvi_coloane') IS NULL
     OR to_regclass('public.v_ctc_carte_schelet') IS NULL THEN
    RAISE EXCEPTION '20270201a: lipsesc auth.uid() / tabelele S0a / S0b / S6 / S4a / vederea scheletului; nimic schimbat';
  END IF;
END $pre$;

-- ─── 0. Lock-ul, ÎNAINTEA verificărilor de stare (L14); static, pe o linie (verificarea de zi a runnerului îl citește din text) ─────────────────────
LOCK TABLE public.ctc_documente_carte, public.ctc_carte_configuratii, public.ctc_carte_unitati, public.ctc_pccvi_randuri, public.ctc_pccvi_confirmari, public.ctc_registru_serii, public.ctc_registru_documente, public.ctc_registru_semnaturi, public.ctc_registru_intentii, public.v_ctc_carte_schelet IN ACCESS EXCLUSIVE MODE NOWAIT;

-- ─── 1. Starea de dinainte, sub lock ──────────────────────────────────────────────────────────────────────────────────────────────────────
DO $stare$
DECLARE r record; v_necunoscute text; v_are jsonb; v_rau text;
  -- funcțiile fn_ctc_ existente, EXACT după nume: cele 89 de până la 20270130b + cele 25 S4a (20270131a); aceeași listă în $post$ (+ cele 2 noi) și în revenire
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
                                     'fn_ctc_subtraversare_intentie', 'fn_ctc_subtraversare_salveaza', 'fn_ctc_subtraversare_anuleaza',
                                     'fn_ctc_pvla_optiuni', 'fn_ctc_pvla_lista', 'fn_ctc_pvla_submultime', 'fn_ctc_pvla_text_campuri', 'fn_ctc_pvla_text_tranzitie',
                                     'fn_ctc_pvla_reguli_valide', 'fn_ctc_pccvi_coloane_valide', 'fn_ctc_pvla_lant_subtraversare', 'fn_ctc_pvla_text_garda',
                                     'fn_ctc_pvla_reguli_garda', 'fn_ctc_pvla_pccvi_garda', 'fn_ctc_pccvi_coloane_garda', 'fn_ctc_pvla_intentie_garda',
                                     'fn_ctc_pvla_refuz_stergere', 'fn_ctc_pvla_intentie', 'fn_ctc_pvla_titular', 'fn_ctc_pvla_text_problema',
                                     'fn_ctc_pvla_rolurile_mele', 'fn_ctc_pvla_text_propune', 'fn_ctc_pvla_text_decide', 'fn_ctc_pvla_reguli_noua',
                                     'fn_ctc_pvla_pccvi_leaga', 'fn_ctc_pvla_pccvi_retrage', 'fn_ctc_pvla_pccvi_preia_model', 'fn_ctc_pccvi_coloane_salveaza'];
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  -- (mesajele nu folosesc cuvântul de blocare: verificarea de zi a runnerului refuză un literal terminat în el)
  RAISE NOTICE '20270201a: tabelele obtinute la % ms de la BEGIN (NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  -- obiectele noi nu există (reaplicare = refuz)
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_ctc_carte_citire', 'fn_ctc_doc_sursa_garda_final'))
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_ctc\_doc\_sursa\_garda\_final%') THEN
    RAISE EXCEPTION '20270201a: obiectele noi exista deja (reaplicare); nimic schimbat';
  END IF;
  -- în afara celor 114 (după nume), nicio altă fn_ctc_%
  SELECT string_agg(p.proname::text, ', ' ORDER BY p.proname::text) INTO v_necunoscute FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_necunoscute IS NOT NULL THEN
    RAISE EXCEPTION '20270201a: functii fn_ctc_ necunoscute (in afara celor 89 de pana la 20270130b si a celor 25 S4a): %; nimic schimbat', v_necunoscute;
  END IF;
  PERFORM set_config('gazpet.citacc_nfn', (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%')::text, true);
  -- 20270131a (S4a) aplicată EXACT (cele 25 de funcții noi + amprenta PCCVI înlocuită = DETALII din revenirea ei) și cele 4 funcții țintă cu detaliul
  -- APLICAT, câmp cu câmp
  FOR r IN SELECT * FROM (VALUES
      -- >>> STARE 20270131a (= DETALII din supabase/revenire/20270131a_ctc_pvla_catalog_ROLLBACK.sql; generate de scripts/pglite/genereaza_20270201a.cjs)
      ('fn_ctc_pccvi_amprenta(bigint)', 'fn_ctc_pccvi_amprenta', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'a0b31e1c8bd4506a6782eea1a23e52a4')),
      ('fn_ctc_pccvi_coloane_garda()', 'fn_ctc_pccvi_coloane_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'c670f8f8679ade29250a593e425ac627')),
      ('fn_ctc_pccvi_coloane_salveaza(uuid,bigint,integer,jsonb)', 'fn_ctc_pccvi_coloane_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pccvi_coloane', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'aae5752f979a19e518eed78befc22ca6')),
      ('fn_ctc_pccvi_coloane_valide(jsonb)', 'fn_ctc_pccvi_coloane_valide', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '1b7f5ead260dee1aad66c9d72c47da57')),
      ('fn_ctc_pvla_intentie(uuid,text,text)', 'fn_ctc_pvla_intentie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'postgres:EXECUTE', 'corp_md5', 'ea4a79e55d019c4e73b916ad9afc7f9c')),
      ('fn_ctc_pvla_intentie_garda()', 'fn_ctc_pvla_intentie_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '524f13fd082b574417ac27b849931d59')),
      ('fn_ctc_pvla_lant_subtraversare(text,text)', 'fn_ctc_pvla_lant_subtraversare', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'b3240b9c42d8f9a76e0b1585756ccc6c')),
      ('fn_ctc_pvla_lista(text)', 'fn_ctc_pvla_lista', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text[]', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '4bb48b56507aba878af07669258d65cd')),
      ('fn_ctc_pvla_optiuni()', 'fn_ctc_pvla_optiuni', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '91a0b7ab5df9b220adfc0cc493de4917')),
      ('fn_ctc_pvla_pccvi_garda()', 'fn_ctc_pvla_pccvi_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '951c3671950f6baad3b7937500a2ba21')),
      ('fn_ctc_pvla_pccvi_leaga(uuid,bigint,text,text,text,bigint)', 'fn_ctc_pvla_pccvi_leaga', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_pccvi', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '24c947882f0bc1a4c68fdd96e217c1e4')),
      ('fn_ctc_pvla_pccvi_preia_model(uuid,bigint)', 'fn_ctc_pvla_pccvi_preia_model', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '9704552d1b264909538ab1343639c018')),
      ('fn_ctc_pvla_pccvi_retrage(uuid,bigint,text)', 'fn_ctc_pvla_pccvi_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_pccvi', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'c27de8f98b03ffcc0db182ec4341f711')),
      ('fn_ctc_pvla_refuz_stergere()', 'fn_ctc_pvla_refuz_stergere', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '1feca0fb268508d20efb3fa42c432ff5')),
      ('fn_ctc_pvla_reguli_garda()', 'fn_ctc_pvla_reguli_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '0527954a19e061114ae59972847e0083')),
      ('fn_ctc_pvla_reguli_noua(uuid,bigint,integer,jsonb,text)', 'fn_ctc_pvla_reguli_noua', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_reguli', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'ad81b00315b4709a76254deb5811dd2e')),
      ('fn_ctc_pvla_reguli_valide(jsonb)', 'fn_ctc_pvla_reguli_valide', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '617b08eea26f3208549b26fc485fa7ec')),
      ('fn_ctc_pvla_rolurile_mele(bigint)', 'fn_ctc_pvla_rolurile_mele', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '65f405d8cf97ff43db212a796392c8bb')),
      ('fn_ctc_pvla_submultime(text[],text)', 'fn_ctc_pvla_submultime', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '1f1b990dadac7a2e5fe6d1eb9e185d10')),
      ('fn_ctc_pvla_text_campuri(text)', 'fn_ctc_pvla_text_campuri', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text[]', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'db6cab14cbe8b8a58b7aa3e2a03d3db5')),
      ('fn_ctc_pvla_text_decide(uuid,bigint,text,text,text)', 'fn_ctc_pvla_text_decide', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_texte', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'b3dc8f29b9a5c2c2e383feb0bec68dbe')),
      ('fn_ctc_pvla_text_garda()', 'fn_ctc_pvla_text_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'e39e147cba7fe48bec60ee999aea3556')),
      ('fn_ctc_pvla_text_problema(bigint,text,text,text,text,text,text)', 'fn_ctc_pvla_text_problema', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'ad45494a3de813d3572ec7c1fe8c12e0')),
      ('fn_ctc_pvla_text_propune(uuid,bigint,text,text,text,text,text,text,text)', 'fn_ctc_pvla_text_propune', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_texte', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '5d0870104f4fcf548a109f3fc0844a14')),
      ('fn_ctc_pvla_text_tranzitie(text,text)', 'fn_ctc_pvla_text_tranzitie', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '581ef7e510ada2983e9a64a58d7e8741')),
      ('fn_ctc_pvla_titular(bigint,text)', 'fn_ctc_pvla_titular', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'postgres:EXECUTE', 'corp_md5', 'bfdf9484e1308daea6b0163e93969c17')),
      -- <<< STARE 20270131a
      -- >>> DETALII APLICATE (= rândurile DETALII din revenirile 20270123a / 20270130a / 20270131a; generate de scripts/pglite/genereaza_20270201a.cjs)
      ('fn_ctc_doc_sursa_garda()', 'fn_ctc_doc_sursa_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'bf50869744311117b0eb7f0d473bfb64')),
      ('fn_ctc_subtraversare_salveaza(uuid,bigint,bigint,integer,text,text,bigint,bigint,integer,integer,numeric,text,numeric,text,jsonb,text,date,text,text)', 'fn_ctc_subtraversare_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd77914f3db3fd1d8d39820c6d1952660')),
      ('fn_ctc_subtraversare_anuleaza(uuid,bigint,integer,text)', 'fn_ctc_subtraversare_anuleaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '583edc457c5946422dd4ea7ba1e9a618')),
      ('fn_ctc_pccvi_coloane_salveaza(uuid,bigint,integer,jsonb)', 'fn_ctc_pccvi_coloane_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pccvi_coloane', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'aae5752f979a19e518eed78befc22ca6'))
      -- <<< DETALII APLICATE
    ) v(fn, nume, livrat) LOOP
    IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nume) <> 1 OR to_regprocedure('public.' || r.fn) IS NULL THEN
      RAISE EXCEPTION '20270201a: starea nu e cea asteptata (%: lipseste sau are supraincarcari); nimic schimbat', r.nume;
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
      RAISE EXCEPTION '20270201a: starea nu e cea asteptata (%): %; nimic schimbat', r.nume, v_rau;
    END IF;
  END LOOP;
  -- funcțiile chemate de codul nou, cu corpurile livrate (aceleași amprente ca în 20270123a / 20270130b / 20270131a)
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_ctc_drept(boolean)', '124242759e54cc879530f250ad86f561', 'sql', 's', true, true),
          ('public.fn_ctc_carte_drept(bigint, boolean)', '789f7a6b36a3743a8784fc5ced610583', 'sql', 's', true, true),
          ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155', 'sql', 's', true, true),
          ('public.fn_sud_drept_buletine(bigint)', '8c722a84c21eef3321683e8c42df2899', 'sql', 's', true, true),
          ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349', 'sql', 's', true, true)
        ) a(semnatura, amprenta, limbaj, vol, definer, exec_auth)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM a.limbaj
           OR p.provolatile::text IS DISTINCT FROM a.vol OR p.prosecdef IS DISTINCT FROM a.definer
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.exec_auth
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270201a: fn_ctc_drept / fn_ctc_carte_drept / fn_executie_proiect_permis / fn_sud_drept_buletine / fn_sud_drept lipsesc sau nu au amprentele livrate; nimic schimbat';
  END IF;
  -- politicile celor 9 tabele, EXACT cele de azi (nume, comandă, permisivă / restrictivă, roluri, USING, WITH CHECK), RLS activ și neforțat
  IF (SELECT md5(string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'),
                            E'\n' ORDER BY c.relname COLLATE "C", p.polname COLLATE "C"))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
       WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ctc_carte_configuratii', 'ctc_carte_unitati', 'ctc_pccvi_randuri', 'ctc_pccvi_confirmari',
             'ctc_registru_serii', 'ctc_registru_documente', 'ctc_registru_semnaturi', 'ctc_registru_intentii', 'ctc_documente_carte'))
     IS DISTINCT FROM '9eea162116bb9b39b7bcd9c338e105ce'  -- POLITICI_MD5_VECHI
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['ctc_carte_configuratii', 'ctc_carte_unitati', 'ctc_pccvi_randuri', 'ctc_pccvi_confirmari', 'ctc_registru_serii',
                                           'ctc_registru_documente', 'ctc_registru_semnaturi', 'ctc_registru_intentii', 'ctc_documente_carte']) t
                 LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || t)
                WHERE c.oid IS NULL OR NOT c.relrowsecurity OR c.relforcerowsecurity) THEN
    RAISE EXCEPTION '20270201a: politicile de citire S0a / S0b / ctc_documente_carte nu sunt cele de azi (sau RLS schimbat); nimic schimbat';
  END IF;
  -- trigger-ele ctc_documente_carte: EXACT updated_at + garda BEFORE (20270123a): nume, funcție, tip, stare, amânabil, tabelele de tranziție, argumente, WHEN
  IF (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text || ':' || tg.tgdeferrable::text
                        || ':' || coalesce(tg.tgoldtable::text, '-') || ':' || coalesce(tg.tgnewtable::text, '-') || ':' || tg.tgnargs || ':' || (tg.tgqual IS NULL)::text,
                        ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_documente_carte'::regclass AND NOT tg.tgisinternal)
     IS DISTINCT FROM 'ctc_documente_carte_updated_at:set_updated_at():19:O:false:-:-:0:true,trg_ctc_doc_sursa_garda:fn_ctc_doc_sursa_garda():31:O:false:-:-:0:true' THEN
    RAISE EXCEPTION '20270201a: trigger-ele ctc_documente_carte nu sunt cele de azi; nimic schimbat';
  END IF;
  -- vederea scheletului: definiția 20270122a, security_invoker, proprietarul, drepturile
  IF (SELECT md5(pg_get_viewdef('public.v_ctc_carte_schelet'::regclass))) IS DISTINCT FROM '650bc90d0438de66c2eee5e0fe66a166'  -- VIEW_MD5_VECHI
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.v_ctc_carte_schelet'::regclass AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres'
                      AND c.reloptions = ARRAY['security_invoker=on'] AND c.relacl::text = '{postgres=arwdDxtm/postgres,authenticated=r/postgres}') THEN
    RAISE EXCEPTION '20270201a: vederea v_ctc_carte_schelet nu e cea din 20270122a; nimic schimbat';
  END IF;
  RAISE NOTICE '20270201a: starea de pornire OK (% functii fn_ctc_, 20270131a exact, cele 4 functii cu corpurile aplicate, politicile / trigger-ele / vederea de azi)',
    current_setting('gazpet.citacc_nfn');
END $stare$;

-- ─── 2. Citirea pe carte: O SINGURĂ definiție (L19) ──────────────────────────────────────────────────────────────────────────────────────────
-- citirea pe carte = dreptul CTC de citire pe carte ȘI accesul la proiectul cărții în Execuție (aceeași regulă ca S9a / S6 / S4a și ca RPC-urile 20270130b).
-- DEFINER: proiectul cărții se citește ca proprietar (rezultatul nu depinde de steagul vechi al contului); o carte inexistentă / a unui proiect nepermis /
-- fără proiect (cont restrâns) = același „nu” (fără oracol). EXECUTE doar authenticated: politicile o cheamă ca apelantul.
CREATE FUNCTION public.fn_ctc_carte_citire(p_carte bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT coalesce(public.fn_ctc_carte_drept(p_carte, false)
                  AND public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false)
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_carte_citire(bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_carte_citire(bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_carte_citire(bigint) IS 'CTC: citirea datelor unei cărți = dreptul CTC de citire pe carte (fn_ctc_carte_drept) ȘI accesul la proiectul cărții în Execuție (fn_executie_proiect_permis, citire). Singura definiție, folosită de politicile S0a / S0b, vederea scheletului și ecran. 20270201a.';

-- ─── 3. Politicile de citire (același nume / comandă / roluri; doar expresia) + vederea scheletului ─────────────────────────────────────────
ALTER POLICY ctc_carte_configuratii_select ON public.ctc_carte_configuratii USING (public.fn_ctc_carte_citire(carte_id));
ALTER POLICY ctc_carte_unitati_select ON public.ctc_carte_unitati USING (public.fn_ctc_carte_citire(carte_id));
ALTER POLICY ctc_pccvi_randuri_select ON public.ctc_pccvi_randuri USING (public.fn_ctc_carte_citire(carte_id));
ALTER POLICY ctc_pccvi_confirmari_select ON public.ctc_pccvi_confirmari USING (public.fn_ctc_carte_citire(carte_id));
ALTER POLICY ctc_registru_serii_select ON public.ctc_registru_serii USING (public.fn_ctc_carte_citire(carte_id));
ALTER POLICY ctc_registru_documente_select ON public.ctc_registru_documente USING (public.fn_ctc_carte_citire(carte_id));
ALTER POLICY ctc_registru_semnaturi_select ON public.ctc_registru_semnaturi USING (public.fn_ctc_carte_citire(carte_id));
-- cheile proprii (L05: după un răspuns necunoscut ecranul își caută cheia în jurnal), doar cu dreptul CTC și cu REZULTATUL cheii vizibil contului
-- (bifa / seria / documentul, pe cartea lui, după aceeași regulă): o cheie a cărui rezultat e pe o carte fără acces nu se mai vede (ca la S4a)
ALTER POLICY ctc_registru_intentii_select ON public.ctc_registru_intentii
  USING (creat_de = auth.uid() AND public.fn_ctc_drept(false)
         AND CASE WHEN operatie IN ('bifa', 'bifa_retrage')
                    THEN EXISTS (SELECT 1 FROM public.ctc_registru_semnaturi g WHERE g.id = rezultat_id AND public.fn_ctc_carte_citire(g.carte_id))
                  WHEN operatie = 'serie_istorica'
                    THEN EXISTS (SELECT 1 FROM public.ctc_registru_serii s WHERE s.id = rezultat_id AND public.fn_ctc_carte_citire(s.carte_id))
                  ELSE EXISTS (SELECT 1 FROM public.ctc_registru_documente d WHERE d.id = rezultat_id AND public.fn_ctc_carte_citire(d.carte_id)) END);
-- sursele noi din ctc_documente_carte (RESTRICTIVE, peste politicile 20260930h pe steagul vechi): doar cu citirea pe carte; sursele vechi exact ca azi
ALTER POLICY ctc_documente_carte_surse_noi_r ON public.ctc_documente_carte USING (sursa IN ('upload', 'arhiva_comenzi') OR public.fn_ctc_carte_citire(carte_id));
CREATE OR REPLACE VIEW public.v_ctc_carte_schelet WITH (security_invoker = on) AS
SELECT c.id AS carte_id,
       k.id AS configuratie_id, k.versiune AS configuratie_versiune, k.creat_la AS configuratie_la,
       pv.id AS profil_versiune_id, pv.versiune AS profil_versiune, p.cod AS profil_cod, p.denumire AS profil_denumire,
       k.volume,
       (CASE WHEN k.id IS NULL THEN NULL ELSE
          (SELECT count(*)::integer FROM unnest(ARRAY[k.plansa_pvla, k.forma_tabel_sudura, k.locul_probelor, k.cuplari_dupa_proba_finala, k.inchidere_dupa_proba_finala,
                                                     k.locul_etalonarilor, k.isc_pe_fd, k.informare_autoritati, k.pachet_proba, k.pachet_lansare]) s WHERE s = 'necunoscut')
          + (SELECT count(*)::integer FROM jsonb_each_text(k.numerotare) n WHERE n.value = 'necunoscut') END) AS setari_necunoscute,
       (SELECT count(*)::integer FROM public.ctc_carte_unitati u WHERE u.carte_id = c.id AND u.stare = 'activa') AS unitati_active,
       (SELECT count(*)::integer FROM public.ctc_pccvi_randuri r WHERE r.carte_id = c.id) AS pccvi_randuri,
       (SELECT count(*)::integer FROM public.ctc_pccvi_randuri r WHERE r.carte_id = c.id AND r.stare = 'extras') AS pccvi_extrase,
       (CASE WHEN NOT EXISTS (SELECT 1 FROM public.ctc_pccvi_randuri r WHERE r.carte_id = c.id) THEN 'lipsa'
             WHEN kc.carte_id IS NULL THEN 'neconfirmat'
             WHEN kc.amprenta IS DISTINCT FROM public.fn_ctc_pccvi_amprenta(c.id) THEN 'schimbat'
             ELSE 'confirmat' END) AS pccvi_stare,
       kc.confirmat_la AS pccvi_confirmat_la
  FROM public.ctc_carti c
  LEFT JOIN public.ctc_carte_configuratii k ON k.carte_id = c.id AND k.stare = 'activa'
  LEFT JOIN public.ctc_profil_versiuni pv ON pv.id = k.profil_versiune_id
  LEFT JOIN public.ctc_profiluri p ON p.id = pv.profil_id
  LEFT JOIN public.ctc_pccvi_confirmari kc ON kc.carte_id = c.id
 -- 20270201a: doar cărțile pe care contul le poate CITI (fn_ctc_carte_citire = dreptul CTC + accesul la proiectul cărții): altfel politicile i-ar ascunde
 -- configurația / unitățile / PCCVI-ul, iar rândul ar minți („fără configurație”, „PCCVI lipsă”). Fără citire = niciun rând (ecranul spune „fără drept”).
 WHERE public.fn_ctc_carte_citire(c.id);

-- ─── 4. Corpurile noi (generate): corpul aplicat + blocurile „20270201a” ──────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fn_ctc_doc_sursa_garda() RETURNS trigger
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
  -- >>> 20270201a: accesul la proiectul cărții (citire în Execuție), imediat după dreptul pe carte: cartea veche (mutare / întoarcere / ștergere) și cartea nouă; id-ul unui rând pe o sursă nouă (înainte sau după) nu se schimbă (garda de la sfârșitul instrucțiunii împerechează rândurile după id)
  IF (v_vechi_nou AND NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = OLD.carte_id), false), false)) OR (TG_OP <> 'DELETE' AND NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = NEW.carte_id), false), false)) THEN
    RAISE EXCEPTION 'ctc: legarea unei surse din arhive cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'ctc: id-ul unui rând legat de o sursă din arhive nu se schimbă' USING ERRCODE = '23514';
  END IF;
  -- <<< 20270201a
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

CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversare_salveaza(p_cheie uuid, p_carte bigint, p_subtraversare bigint, p_versiune integer, p_cod text, p_denumire text,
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
  -- >>> 20270201a: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270201a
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
  -- >>> 20270201a: reîncercare (cheia există, poate după așteptarea unei cereri necomise): dreptul pe carte și accesul REVERIFICATE înainte de rezultat
  IF v_rez IS NOT NULL AND (NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false)) THEN
    RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270201a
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
  -- >>> 20270201a: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270201a
  RETURN v_s;
  -- >>> 20270201a: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(p_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270201a
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversare_anuleaza(p_cheie uuid, p_subtraversare bigint, p_versiune integer, p_motiv text) RETURNS public.ctc_subtraversari
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_s public.ctc_subtraversari%ROWTYPE; v_motiv text := nullif(regexp_replace(coalesce(p_motiv, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
BEGIN
  SELECT x.* INTO v_s FROM public.ctc_subtraversari x WHERE x.id = p_subtraversare;
  IF v_s.id IS NULL OR NOT public.fn_ctc_carte_drept(v_s.carte_id, true) OR NOT public.fn_executie_proiect_permis(v_s.proiect_id, false) THEN
    RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> 20270201a: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270201a
  IF v_motiv IS NULL OR length(v_motiv) > 500 OR p_versiune IS NULL THEN
    RAISE EXCEPTION 'ctc: anularea cere versiunea citită și motivul (max. 500)' USING ERRCODE = '22023';
  END IF;
  v_rez := public.fn_ctc_subtraversare_intentie(p_cheie, 'anuleaza', md5(jsonb_build_array(p_subtraversare, p_versiune, v_motiv)::text));
  -- >>> 20270201a: reîncercare (cheia există, poate după așteptarea unei cereri necomise): dreptul pe carte și accesul REVERIFICATE înainte de rezultat
  IF v_rez IS NOT NULL AND (NOT coalesce(public.fn_ctc_carte_drept(v_s.carte_id, true), false) OR NOT coalesce(public.fn_executie_proiect_permis(v_s.proiect_id, false), false)) THEN
    RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270201a
  IF v_rez IS NOT NULL THEN SELECT x.* INTO v_s FROM public.ctc_subtraversari x WHERE x.id = v_rez; RETURN v_s; END IF;
  PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_s.carte_id FOR KEY SHARE;
  SELECT x.* INTO v_s FROM public.ctc_subtraversari x WHERE x.id = p_subtraversare FOR UPDATE;
  IF v_s.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: subtraversarea e deja anulată' USING ERRCODE = '23514'; END IF;
  IF v_s.versiune IS DISTINCT FROM p_versiune THEN
    RAISE EXCEPTION 'ctc: subtraversarea s-a schimbat între timp (acum v%); reîncarcă', v_s.versiune USING ERRCODE = '40001';
  END IF;
  UPDATE public.ctc_subtraversari x SET stare = 'anulata', motiv_anulare = v_motiv WHERE x.id = p_subtraversare RETURNING * INTO v_s;
  UPDATE public.ctc_subtraversari_intentii i SET rezultat_id = v_s.id WHERE i.cheie = p_cheie;
  -- >>> 20270201a: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(v_s.carte_id, true), false) OR NOT coalesce(public.fn_executie_proiect_permis(v_s.proiect_id, false), false) THEN
    RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270201a
  RETURN v_s;
  -- >>> 20270201a: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_s.carte_id, true), false) OR NOT coalesce(public.fn_executie_proiect_permis(v_s.proiect_id, false), false) THEN
      RAISE EXCEPTION 'ctc: subtraversările cer dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270201a
END $f$;

CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_coloane_salveaza(p_cheie uuid, p_rand bigint, p_versiune_citita integer, p_coloane jsonb)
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
  -- >>> 20270201a: ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
  -- <<< 20270201a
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
    -- >>> 20270201a: reîncercarea întoarce rezultatul PRIMEI salvări (rândul scris atunci, păstrat în jurnal), nu starea de acum; o cheie scrisă înainte de 20270201a (doar rand_id + versiune): rândul de acum, citit O SINGURĂ dată, DOAR dacă e aceeași versiune (deci același conținut), altfel 40001; rândul de după bloc nu mai e atins
    IF v_rez ? 'rand' THEN
      v_k := jsonb_populate_record(NULL::public.ctc_pccvi_coloane, v_rez -> 'rand');
      RETURN v_k;
    END IF;
    SELECT k.* INTO v_k FROM public.ctc_pccvi_coloane k WHERE k.rand_id = p_rand;
    IF v_k.versiune IS DISTINCT FROM (v_rez ->> 'versiune')::integer THEN
      RAISE EXCEPTION 'ctc: salvarea cu această cheie s-a făcut (v%), dar coloanele s-au schimbat după ea (acum %); reîncarcă', v_rez ->> 'versiune', coalesce('v' || v_k.versiune, 'fără coloane') USING ERRCODE = '40001';
    END IF;
    RETURN v_k;
    -- <<< 20270201a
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
  -- >>> 20270201a: înlocuiește rândul 20270131a de mai jos (păstrat în comentariu): jurnalul păstrează și rândul scris = rezultatul primei salvări (reîncercarea îl întoarce)
  -- 20270131a: UPDATE public.ctc_pvla_intentii i SET rezultat = jsonb_build_object('rand_id', v_k.rand_id, 'versiune', v_k.versiune), proiect_id = v_proiect WHERE i.cheie = p_cheie;
  UPDATE public.ctc_pvla_intentii i SET rezultat = jsonb_build_object('rand_id', v_k.rand_id, 'versiune', v_k.versiune, 'rand', to_jsonb(v_k)), proiect_id = v_proiect WHERE i.cheie = p_cheie;
  -- <<< 20270201a
  -- >>> 20270201a: înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- <<< 20270201a
  RETURN v_k;
  -- >>> 20270201a: ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< 20270201a
END $f$;

-- ─── 5. Garda surselor la sfârșitul instrucțiunii (varianta A): trigger-e AFTER … FOR EACH STATEMENT cu tabelele de tranziție ─────────────────────
-- La SFÂRȘITUL INSTRUCȚIUNII (trigger AFTER … FOR EACH STATEMENT cu tabelele de tranziție), DUPĂ toate așteptările ei — unicitatea cheii primare (un
-- id dat explicit care se ciocnește cu o inserare necomisă), cheile străine (verificate de trigger-ele lor de rând, care rulează înaintea acestuia), lock-urile
-- de rând — și pe TOATE rândurile scrise de instrucțiune deodată: pe fiecare rând pe o sursă nouă (înainte sau după), contul logat, scrierea CTC + accesul la
-- proiect pe cartea veche și pe cea nouă; când legătura s-a schimbat (inserare, sursă / carte / referință / fișier diferite), dreptul pe entitatea referită —
-- aceeași regulă ca garda BEFORE. O schimbare doar de metadate (stare, observații, pagini) nu cere din nou dreptul pe sursă (ca garda BEFORE); starea
-- entității (buletin confirmat, document semnat) o ține lock-ul FOR SHARE al gărzii BEFORE. NU e amânat la COMMIT: runnerul refuză obiectele amânabile
-- într-o livrare cu plafon (cod rulat la COMMIT, după garda de timp); o cerere a unui client (PostgREST) = o instrucțiune, deci sfârșitul ei e ultimul pas
-- înaintea COMMIT-ului. Rândurile UPDATE se împerechează după id (fără pereche = tratat ca legătură nouă). DEFINER: citește cărțile și entitățile referite
-- ca proprietar; refuz generic 42501, fără oracol.
CREATE FUNCTION public.fn_ctc_doc_sursa_garda_final() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    -- rândurile care erau pe o sursă nouă: cartea VECHE
    IF EXISTS (SELECT 1 FROM vechi o WHERE o.sursa NOT IN ('upload', 'arhiva_comenzi') AND (auth.uid() IS NULL OR NOT coalesce(public.fn_ctc_carte_drept(o.carte_id, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = o.carte_id), false), false))) THEN
      RAISE EXCEPTION 'ctc: legarea unei surse din arhive cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM noi n WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi') AND (auth.uid() IS NULL OR NOT coalesce(public.fn_ctc_carte_drept(n.carte_id, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = n.carte_id), false), false))) THEN
      RAISE EXCEPTION 'ctc: legarea unei surse din arhive cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM noi n WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi') AND n.sursa = 'buletin_ndt'
                 AND NOT EXISTS (SELECT 1 FROM public.sud_buletine b JOIN public.ctc_carti c ON c.id = n.carte_id
                   WHERE b.id = n.referinta_id AND b.proiect_id IS NOT NULL AND b.proiect_id = c.proiect_id
                     AND coalesce(public.fn_sud_drept_buletine(b.proiect_id), false) AND coalesce(public.fn_sud_drept(b.proiect_id, 'citire'), false))) THEN
      RAISE EXCEPTION 'ctc: buletinul NDT nu există, nu e al proiectului cărții sau nu ai dreptul pe el' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM noi n WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi') AND n.sursa = 'probe'
                 AND NOT EXISTS (SELECT 1 FROM public.executie_probe_presiune p JOIN public.ctc_carti c ON c.id = n.carte_id
                   WHERE p.id = n.referinta_id AND p.proiect_id IS NOT NULL AND p.proiect_id = c.proiect_id
                     AND coalesce(public.fn_executie_proiect_permis(p.proiect_id, false), false))) THEN
      RAISE EXCEPTION 'ctc: proba de presiune nu există, nu e a proiectului cărții sau nu ai dreptul pe ea' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM noi n WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi') AND n.sursa = 'registru'
                 AND NOT EXISTS (SELECT 1 FROM public.ctc_registru_documente d WHERE d.id = n.referinta_id AND d.carte_id = n.carte_id)) THEN
      RAISE EXCEPTION 'ctc: documentul din registru nu există sau nu e al cărții' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM noi n WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi') AND n.sursa NOT IN ('buletin_ndt', 'probe', 'registru')) THEN
      RAISE EXCEPTION 'ctc: sursă necunoscută' USING ERRCODE = '22023';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    -- cartea NOUĂ: rândul e pe o sursă nouă acum sau era înainte. Împerecherea după id e exactă pe rândurile cu o sursă nouă (garda BEFORE refuză
    -- schimbarea id-ului lor); un rând pe surse vechi cu id-ul schimbat rămâne fără pereche și NU e verificat (sursele vechi exact ca azi)
    IF EXISTS (SELECT 1 FROM noi n LEFT JOIN vechi o ON o.id = n.id
                WHERE (n.sursa NOT IN ('upload', 'arhiva_comenzi') OR (o.id IS NOT NULL AND o.sursa NOT IN ('upload', 'arhiva_comenzi'))) AND (auth.uid() IS NULL OR NOT coalesce(public.fn_ctc_carte_drept(n.carte_id, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = n.carte_id), false), false))) THEN
      RAISE EXCEPTION 'ctc: legarea unei surse din arhive cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM noi n LEFT JOIN vechi o ON o.id = n.id WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi')
                 AND (o.id IS NULL OR o.sursa IS DISTINCT FROM n.sursa OR o.carte_id IS DISTINCT FROM n.carte_id OR o.referinta_id IS DISTINCT FROM n.referinta_id
                      OR o.fisier_bucket IS DISTINCT FROM n.fisier_bucket OR o.fisier_path IS DISTINCT FROM n.fisier_path OR o.fisier_nume IS DISTINCT FROM n.fisier_nume) AND n.sursa = 'buletin_ndt'
                 AND NOT EXISTS (SELECT 1 FROM public.sud_buletine b JOIN public.ctc_carti c ON c.id = n.carte_id
                   WHERE b.id = n.referinta_id AND b.proiect_id IS NOT NULL AND b.proiect_id = c.proiect_id
                     AND coalesce(public.fn_sud_drept_buletine(b.proiect_id), false) AND coalesce(public.fn_sud_drept(b.proiect_id, 'citire'), false))) THEN
      RAISE EXCEPTION 'ctc: buletinul NDT nu există, nu e al proiectului cărții sau nu ai dreptul pe el' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM noi n LEFT JOIN vechi o ON o.id = n.id WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi')
                 AND (o.id IS NULL OR o.sursa IS DISTINCT FROM n.sursa OR o.carte_id IS DISTINCT FROM n.carte_id OR o.referinta_id IS DISTINCT FROM n.referinta_id
                      OR o.fisier_bucket IS DISTINCT FROM n.fisier_bucket OR o.fisier_path IS DISTINCT FROM n.fisier_path OR o.fisier_nume IS DISTINCT FROM n.fisier_nume) AND n.sursa = 'probe'
                 AND NOT EXISTS (SELECT 1 FROM public.executie_probe_presiune p JOIN public.ctc_carti c ON c.id = n.carte_id
                   WHERE p.id = n.referinta_id AND p.proiect_id IS NOT NULL AND p.proiect_id = c.proiect_id
                     AND coalesce(public.fn_executie_proiect_permis(p.proiect_id, false), false))) THEN
      RAISE EXCEPTION 'ctc: proba de presiune nu există, nu e a proiectului cărții sau nu ai dreptul pe ea' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM noi n LEFT JOIN vechi o ON o.id = n.id WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi')
                 AND (o.id IS NULL OR o.sursa IS DISTINCT FROM n.sursa OR o.carte_id IS DISTINCT FROM n.carte_id OR o.referinta_id IS DISTINCT FROM n.referinta_id
                      OR o.fisier_bucket IS DISTINCT FROM n.fisier_bucket OR o.fisier_path IS DISTINCT FROM n.fisier_path OR o.fisier_nume IS DISTINCT FROM n.fisier_nume) AND n.sursa = 'registru'
                 AND NOT EXISTS (SELECT 1 FROM public.ctc_registru_documente d WHERE d.id = n.referinta_id AND d.carte_id = n.carte_id)) THEN
      RAISE EXCEPTION 'ctc: documentul din registru nu există sau nu e al cărții' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM noi n LEFT JOIN vechi o ON o.id = n.id WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi')
                 AND (o.id IS NULL OR o.sursa IS DISTINCT FROM n.sursa OR o.carte_id IS DISTINCT FROM n.carte_id OR o.referinta_id IS DISTINCT FROM n.referinta_id
                      OR o.fisier_bucket IS DISTINCT FROM n.fisier_bucket OR o.fisier_path IS DISTINCT FROM n.fisier_path OR o.fisier_nume IS DISTINCT FROM n.fisier_nume) AND n.sursa NOT IN ('buletin_ndt', 'probe', 'registru')) THEN
      RAISE EXCEPTION 'ctc: sursă necunoscută' USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_doc_sursa_garda_final() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_doc_sursa_garda_final() IS 'CTC (trigger-ele de instrucțiune pe ctc_documente_carte, cu tabelele de tranziție): la sfârșitul instrucțiunii, după toate așteptările ei, pe rândurile scrise pe sursele buletin_ndt / probe / registru — contul logat, scrierea CTC + accesul la proiect pe cartea veche și pe cea nouă, dreptul pe entitatea referită când legătura s-a schimbat. Închide fereastra gărzii BEFORE. 20270201a.';
CREATE TRIGGER trg_ctc_doc_sursa_garda_final_ins AFTER INSERT ON public.ctc_documente_carte
  REFERENCING NEW TABLE AS noi FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_doc_sursa_garda_final();
CREATE TRIGGER trg_ctc_doc_sursa_garda_final_upd AFTER UPDATE ON public.ctc_documente_carte
  REFERENCING OLD TABLE AS vechi NEW TABLE AS noi FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_doc_sursa_garda_final();
CREATE TRIGGER trg_ctc_doc_sursa_garda_final_del AFTER DELETE ON public.ctc_documente_carte
  REFERENCING OLD TABLE AS vechi FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_doc_sursa_garda_final();

-- ─── 6. Postcondiții ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_are jsonb; v_rau text; v_n integer;
BEGIN
  -- cele 4 funcții schimbate (doar corpul) + cele 2 noi: detaliul LIVRAT, câmp cu câmp
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII 20270201a (generate de scripts/pglite/genereaza_20270201a.cjs; corp_md5 = corpul din acest fișier, verificat de proba PGlite)
      ('fn_ctc_doc_sursa_garda()', 'fn_ctc_doc_sursa_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '3747f5aa4afdd38d01908c5b4b83cd70')),
      ('fn_ctc_subtraversare_salveaza(uuid,bigint,bigint,integer,text,text,bigint,bigint,integer,integer,numeric,text,numeric,text,jsonb,text,date,text,text)', 'fn_ctc_subtraversare_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'eefa43eec42de950623b6066f40afc04')),
      ('fn_ctc_subtraversare_anuleaza(uuid,bigint,integer,text)', 'fn_ctc_subtraversare_anuleaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_subtraversari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '19d07326bc0af2d7d581847605483646')),
      ('fn_ctc_pccvi_coloane_salveaza(uuid,bigint,integer,jsonb)', 'fn_ctc_pccvi_coloane_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pccvi_coloane', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '2418bd124be35a6709a9355ba63985cd')),
      ('fn_ctc_carte_citire(bigint)', 'fn_ctc_carte_citire', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'boolean', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '4827d750a7732ec642c96f2739199c78')),
      ('fn_ctc_doc_sursa_garda_final()', 'fn_ctc_doc_sursa_garda_final', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '97cff7980a45cdd6397db2d926b9c420'))
      -- <<< DETALII 20270201a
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
      RAISE EXCEPTION '20270201a: postconditie: functia % (%)', r.nume, coalesce(v_rau, 'supraincarcari');
    END IF;
  END LOOP;
  -- fn_ctc_: EXACT cele de dinainte + cele 2 noi, câte o supraîncărcare
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%';
  IF v_n IS DISTINCT FROM current_setting('gazpet.citacc_nfn', true)::integer + 2
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' GROUP BY p.proname HAVING count(*) > 1) THEN
    RAISE EXCEPTION '20270201a: postconditie: % functii fn_ctc_ (asteptat % + 2, cate o supraincarcare)', v_n, current_setting('gazpet.citacc_nfn', true);
  END IF;
  -- politicile: EXACT cele noi (aceleași nume / comenzi / roluri; doar expresiile celor 9 schimbate), RLS neschimbat
  IF (SELECT md5(string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'),
                            E'\n' ORDER BY c.relname COLLATE "C", p.polname COLLATE "C"))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
       WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ctc_carte_configuratii', 'ctc_carte_unitati', 'ctc_pccvi_randuri', 'ctc_pccvi_confirmari',
             'ctc_registru_serii', 'ctc_registru_documente', 'ctc_registru_semnaturi', 'ctc_registru_intentii', 'ctc_documente_carte'))
     IS DISTINCT FROM 'c37e558dcc0a7b962d2329b1261e4606'  -- POLITICI_MD5_NOI
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['ctc_carte_configuratii', 'ctc_carte_unitati', 'ctc_pccvi_randuri', 'ctc_pccvi_confirmari', 'ctc_registru_serii',
                                           'ctc_registru_documente', 'ctc_registru_semnaturi', 'ctc_registru_intentii', 'ctc_documente_carte']) t
                 JOIN pg_class c ON c.oid = to_regclass('public.' || t) WHERE NOT c.relrowsecurity OR c.relforcerowsecurity) THEN
    RAISE EXCEPTION '20270201a: postconditie: politicile de citire nu sunt cele livrate';
  END IF;
  -- trigger-ele ctc_documente_carte: cele de azi + cele 3 de la sfârșitul instrucțiunii (AFTER INSERT / UPDATE / DELETE FOR EACH STATEMENT, cu tabelele de
  -- tranziție „vechi” / „noi”, neamânabile, fără argumente / WHEN)
  IF (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text || ':' || tg.tgdeferrable::text
                        || ':' || coalesce(tg.tgoldtable::text, '-') || ':' || coalesce(tg.tgnewtable::text, '-') || ':' || tg.tgnargs || ':' || (tg.tgqual IS NULL)::text,
                        ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_documente_carte'::regclass AND NOT tg.tgisinternal)
     IS DISTINCT FROM 'ctc_documente_carte_updated_at:set_updated_at():19:O:false:-:-:0:true,trg_ctc_doc_sursa_garda:fn_ctc_doc_sursa_garda():31:O:false:-:-:0:true,trg_ctc_doc_sursa_garda_final_del:fn_ctc_doc_sursa_garda_final():8:O:false:vechi:-:0:true,trg_ctc_doc_sursa_garda_final_ins:fn_ctc_doc_sursa_garda_final():4:O:false:-:noi:0:true,trg_ctc_doc_sursa_garda_final_upd:fn_ctc_doc_sursa_garda_final():16:O:false:vechi:noi:0:true' THEN
    RAISE EXCEPTION '20270201a: postconditie: trigger-ele ctc_documente_carte (garda de la sfarsitul instructiunii lipseste sau are alta forma)';
  END IF;
  -- vederea scheletului: definiția nouă (doar filtrul pe carte), aceleași opțiuni / proprietar / drepturi
  IF (SELECT md5(pg_get_viewdef('public.v_ctc_carte_schelet'::regclass))) IS DISTINCT FROM '0925f19ebfc0d93272ad378789472dae'  -- VIEW_MD5_NOU
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.v_ctc_carte_schelet'::regclass AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres'
                      AND c.reloptions = ARRAY['security_invoker=on'] AND c.relacl::text = '{postgres=arwdDxtm/postgres,authenticated=r/postgres}') THEN
    RAISE EXCEPTION '20270201a: postconditie: vederea v_ctc_carte_schelet';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270201a_ctc_citire_proiect_carte:' || txid_current() THEN
    RAISE EXCEPTION '20270201a: garda final invalida';
  END IF;
  RAISE NOTICE '20270201a: sfarsit la % ms de la BEGIN, % ms de la blocarea tabelelor', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
