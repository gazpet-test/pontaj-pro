-- Version 20270204130000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270204b_ctc_implicite_profil_carte.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al runnerului
--   în aceeași tranzacție, migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă
--   (scripts/livrare_l15_manifest.sh --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai
--   runnerului): supabase/tests/20270204b_ctc_implicite_profil_carte.l15.obiecte.tsv. Preview pe producție (doar citire):
--   supabase/tests/20270204b_ctc_implicite_profil_carte_preview.sql. Dry-run pe clonă după aplicare (ROLLBACK):
--   supabase/tests/20270204b_ctc_implicite_profil_carte_dryrun.sql. Concurența (cluster dispensabil, două sesiuni):
--   supabase/tests/20270204b_ctc_implicite_profil_carte_concurenta.sh. Proba locală: scripts/pglite/test_ctc_implicite_profil_local.mjs.
-- LOCK-ul e scris STATIC, la nivelul de sus, pe o linie, în forma acceptată de runner (setul de ZI se stabilește din text: ctc_profil_versiuni); nimic dinamic.
-- Numărul: 20270204b (20270204a e luat de izometrie/inventar-tronson; 20270203a de izometrie/clase-drept-ctc — pe branch-uri, 04.12.2026).
-- 20270204b_ctc_implicite_profil_carte — CTC: implicitele CONFIGURAȚIEI pe versiunea de profil + crearea cărții cu implicitele profilului aplicate ATOMIC.
--   Decizia owner-ului (04.12.2026): (1) la deschiderea unei cărți pe un profil care are implicite, ERP-ul creează SINGUR configurația v1 și regulile PVLA
--   v1 din implicitele PROFILULUI, cu motivul „implicitele profilului <cod> v<n>” și autorul = cel care a creat cartea; CTC schimbă doar abaterile
--   (versiune nouă + motiv, ca azi). (2) O decizie „pentru toate cărțile” = versiune nouă a implicitelor profilului (migrare); cărțile existente NU se
--   mută singure (D15). (3) Implicitele configurației (numerotarea S0-1 / S0-2 + setările) stau pe SERVER, pe versiunea de profil, ca implicitele
--   regulilor (ctc_pvla_reguli_implicite, 20270131a); ecranul le citește de acolo (L19: o singură definiție; valorile scrise în client dispar).
--   Ce nu e decis rămâne „necunoscut” explicit. Contractul: docs/ctc/S0_SCHELET_CARTE.md §6.
-- Ce face (DOAR obiecte noi; nicio coloană / politică / drept schimbat pe tabelele existente):
--   1. ctc_config_implicite — implicitele configurației pe profil_versiune_id (PK; tabel SEPARAT de ctc_pvla_reguli_implicite: alt concept — S0a, nu S4a —
--      și un tabel S4a scris doar prin migrare nu se extinde dintr-o migrare S0): numerotarea pe tip de document, cele 10 setări, volumele, sursa;
--      aceleași CHECK-uri ca ctc_carte_configuratii (fn_ctc_numerotare_valida / fn_ctc_config_valori / fn_ctc_volume_valide — listele O SINGURĂ DATĂ).
--      Scriere DOAR prin migrare (UPDATE / DELETE / TRUNCATE refuzate); citire = cine citește profilul (fn_ctc_drept(false)). Seed: Transgaz v1 =
--      numerotarea S0-1 / S0-2 (PVRC + PVLA + PV probă = serie comună pe proiect × volum; FD probă = registrul constructorului; PVV = fără număr;
--      tabel sudură + buletin VT = numerotare proprie; decizie = dezactivat), volumele = {conducta}, TOATE cele 10 setări = 'necunoscut' (locul probelor,
--      cuplările / închiderea după proba finală, planșele, forma tabelului, etalonările, ISC pe FD, informarea, pachetele — nedecise de owner; clientul
--      punea până azi varianta unei singure cărți, fără decizie).
--   2. fn_ctc_carte_creeaza(cheie, profil_versiune, proiect, contract, template, denumire, beneficiar, nr. contract, data, localitate, județ, tronsoane)
--      — RPC SECURITY DEFINER care, într-O tranzacție: inserează cartea (ctc_carti, F1), apoi, DACĂ s-a dat o versiune de profil cu implicite ale
--      configurației, cheamă fn_ctc_config_noua (S0a, corpul 20270130b: validările, lock-urile, proveniența din auth.uid()) cu setările implicite și
--      motivul „implicitele profilului <cod> v<n>”, iar dacă profilul are și implicite ale regulilor PVLA ȘI cartea are proiect (ctc_pvla_reguli cere
--      proiectul), cheamă fn_ctc_pvla_reguli_noua (S4a) cu cheia derivată md5(cheie || ':reguli')::uuid. Fără profil / fără implicite pe profil =
--      carte fără configurație (ca azi), NU eroare. Carte FĂRĂ proiect = nici configurație, nici reguli, chiar cu profil (o configurație ar îngheța
--      proiect_id = NULL prin trg_ctc_carti_proiect_inghetat și cartea n-ar mai primi niciodată un proiect; implicitele se aplică din „Schelet carte”
--      după legarea proiectului). Întoarce jsonb: cartea, configurația (id / versiune), regulile (id / versiune), profilul, motivul, explicațiile lipsei
--      pe FIECARE ramură (configuratie_lipsa / reguli_lipsa ∈ fara_profil / carte_fara_proiect / profil_fara_implicite). Validările FORMEI cererii
--      (denumire, lungimi, tronsoane) stau înaintea cheii (deterministe pe cerere); validările de STARE (template activ, proiectul / contractul există,
--      profilul activ) sunt doar ale unei creări NOI și stau DUPĂ cheie: o retrimitere a unei creări comise întoarce rezultatul vechi chiar dacă
--      template-ul s-a dezactivat sau profilul s-a retras între timp (L05). Checklist-ul din template (ctc_documente_carte) rămâne pasul client de după.
--      Dreptul: (a) de a crea cartea = ACEEAȘI regulă ca politica ctc_carti_insert (20260930h: owner sau steagul can_access_ctc), într-o singură funcție
--      (fn_ctc_carte_creare_drept; paritatea cu politica se probează pe conturi în dry-run); (b) accesul la proiectul cărții în Execuție
--      (fn_executie_proiect_permis(proiect, false); fără proiect = doar conturile nerestrânse — convenția 20270130b); (c) cu profil: și dreptul de
--      scriere pe modulul CTC (fn_ctc_drept(true)) — configurația o scrie fn_ctc_config_noua, cu drepturile ei; un cont fără modul deschide cartea
--      fără profil, ca azi. Refuz generic 42501, fără oracol pe proiect / profil. Tiparul 20270130b / 20270131a / 20270201a: PRE (dreptul + accesul
--      înaintea oricărui răspuns diferențiat) → ÎNCADRARE (handler care reverifică dreptul + accesul la orice eroare de după) → RETRY (cheia deja
--      scrisă: reverificare, apoi rezultatul vechi) → FINAL (reverificare înaintea rezultatului).
--      Idempotență (L04 / L05): ctc_carte_intentii — o cheie UUID pe intenție, amprenta cererii (md5 pe forma canonică), rezultatul; reîncercarea cu
--      aceeași cheie și aceeași cerere = același rezultat (aceeași carte); aceeași cheie cu altă cerere / alt cont = CT409 (nimic executat). Jurnalul
--      e citibil doar contului care a scris cheia, cu dreptul de creare, când cartea rezultată e vizibilă lui (politicile ctc_carti) ȘI accesul la
--      proiectul EFECTIV al cărții e încă al lui (fn_executie_proiect_permis, aceeași regulă ca RETRY-ul: reconcilierea prin jurnal nu ocolește restricția).
--      Revenirea refuză cu chei scrise și dacă implicitele nu sunt EXACT seed-ul (versiuni noi dintr-o migrare ulterioară se revin întâi ele).
--   3. Lock-uri (L01 / L06), în RPC: cheia intenției (INSERT … ON CONFLICT pe ctc_carte_intentii) → INSERT ctc_carti (indexul unic pe proiect poate
--      aștepta o inserare necomisă pe același proiect) → fn_ctc_config_noua: ctc_carti FOR UPDATE (rândul abia inserat) → configurațiile / unitățile
--      cărții (niciuna) → INSERT configurație (KEY SHARE pe ctc_profil_versiuni) → fn_ctc_pvla_reguli_noua: cheia derivată → ctc_carti FOR UPDATE →
--      configurația FOR SHARE → regulile cărții FOR UPDATE → INSERT. Toate rândurile blocate sunt ale cărții noi (invizibile altor sesiuni) + KEY SHARE
--      pe versiunea de profil: fără ciclu cu RPC-urile existente. Migrarea: LOCK static SHARE ROW EXCLUSIVE NOWAIT pe ctc_profil_versiuni (ținta FK-ului
--      noului tabel), ÎNAINTEA verificărilor de stare, ținut până la COMMIT; ocupat = 55P03, nimic schimbat.
-- Date: nicio dată existentă nu e atinsă; seed-ul scrie DOAR rândul Transgaz v1 în ctc_config_implicite. Cărțile existente nu primesc nimic (D15).
-- IZO_PORTI: neatins — obiectele noi sunt ctc_config_implicite / ctc_carte_intentii / fn_ctc_carte_* / fn_ctc_implicite_refuz; nimic izo_* / executie_* /
--   storage; executie_proiecte, contracte_terti, ctc_templates, profiles doar citite; nicio funcție nouă nu are SQL dinamic.
-- Ordinea livrării: 20270201a (aplicată) → ACEASTĂ migrare → PR-ul de ecran (CtcCarti.jsx folosește RPC-ul; „Schelet carte” / „Catalog PVLA” citesc
--   implicitele de pe server). Ecranul înaintea BD-ului: PGRST202 pe RPC → ecranul nu creează nimic și spune „încă neactiv”.
-- Revenire: supabase/revenire/20270204b_ctc_implicite_profil_carte_ROLLBACK.sql (refuză cu chei de intenție scrise: istoricul creărilor).
DO $pre$
DECLARE v_plafon text; r record; v_tip text; v_necunoscute text;
  -- funcțiile fn_ctc_ existente, EXACT după nume: cele 116 de după 20270201a (aceeași listă în $post$ și în revenire)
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
                                     'fn_ctc_pvla_pccvi_leaga', 'fn_ctc_pvla_pccvi_retrage', 'fn_ctc_pvla_pccvi_preia_model', 'fn_ctc_pccvi_coloane_salveaza',
                                     'fn_ctc_carte_citire', 'fn_ctc_doc_sursa_garda_final'];
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270204b_ctc_implicite_profil_carte:' || txid_current() THEN
    RAISE EXCEPTION '20270204b: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270204b: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270204b: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270204b: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270204b: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270122a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270204b: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('auth.uid()') IS NULL THEN RAISE EXCEPTION '20270204b: auth.uid() lipseste'; END IF;
  IF to_regclass('public.ctc_carti') IS NULL OR to_regclass('public.ctc_templates') IS NULL OR to_regclass('public.ctc_profiluri') IS NULL
     OR to_regclass('public.ctc_profil_versiuni') IS NULL OR to_regclass('public.ctc_carte_configuratii') IS NULL OR to_regclass('public.ctc_pvla_reguli_implicite') IS NULL
     OR to_regclass('public.ctc_pvla_reguli') IS NULL OR to_regclass('public.executie_proiecte') IS NULL OR to_regclass('public.contracte_terti') IS NULL
     OR to_regclass('public.profiles') IS NULL OR to_regclass('public.user_module_access') IS NULL THEN
    RAISE EXCEPTION '20270204b: lipsesc tabelele cerute (ctc_carti / ctc_templates / profilul S0a / configuratia S0a / implicitele S4a / executie_proiecte / contracte_terti / profiles / user_module_access); nimic schimbat';
  END IF;
  -- obiectele noi nu există (reaplicare = refuz), după nume / prefix, oricare semnătură
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
              AND (c.relname LIKE 'ctc\_config\_implicite%' OR c.relname LIKE 'ctc\_carte\_intentii%'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                 AND (p.proname IN ('fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza')
                      OR p.proname LIKE 'fn\_ctc\_carte\_cre%' OR p.proname LIKE 'fn\_ctc\_carte\_intentie%' OR p.proname LIKE 'fn\_ctc\_implicite%'))
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_ctc\_config\_implicite%' OR tg.tgname LIKE 'trg\_ctc\_carte\_intentii%')
     OR EXISTS (SELECT 1 FROM pg_type t WHERE t.typnamespace = 'public'::regnamespace AND (t.typname LIKE 'ctc\_config\_implicite%' OR t.typname LIKE 'ctc\_carte\_intentii%')) THEN
    RAISE EXCEPTION '20270204b: obiectele exista deja (reaplicare)';
  END IF;
  -- în afara celor 116 (după nume), nicio altă fn_ctc_%
  SELECT string_agg(p.proname::text, ', ' ORDER BY p.proname::text) INTO v_necunoscute FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_necunoscute IS NOT NULL THEN
    RAISE EXCEPTION '20270204b: functii fn_ctc_ necunoscute (in afara celor 116 de dupa 20270201a): %; nimic schimbat', v_necunoscute;
  END IF;
  -- funcțiile chemate de codul nou, cu corpurile LIVRATE (md5 pe prosrc fără CR, limbaj, volatilitate, DEFINER, calea, proprietarul, EXECUTE):
  -- S0a (20270122a), configurația cu corpul 20270130b, S4a (20270131a), citirea 20270201a, accesul la proiect (20261209a)
  -- >>> AMPRENTE DEPENDINTE (verificate de scripts/pglite/test_ctc_implicite_profil_local.mjs pe lanțul real)
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_ctc_drept(boolean)', '124242759e54cc879530f250ad86f561', 'sql', 's', true, true),
          ('public.fn_ctc_carte_drept(bigint, boolean)', '789f7a6b36a3743a8784fc5ced610583', 'sql', 's', true, true),
          ('public.fn_ctc_carte_citire(bigint)', '4827d750a7732ec642c96f2739199c78', 'sql', 's', true, true),
          ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155', 'sql', 's', true, true),
          ('public.fn_ctc_config_optiuni()', 'caacf05cf59061a2beae3fd6907bd7fa', 'sql', 'i', false, true),
          ('public.fn_ctc_config_valori(text)', '9e2e128877fb216b3f6b7eeafba4ba86', 'sql', 'i', false, true),
          ('public.fn_ctc_numerotare_valida(jsonb)', 'e1d54ccfba379ae4e68a723123418c7d', 'sql', 'i', false, true),
          ('public.fn_ctc_volume_valide(text[])', 'a78c4f2113958486460ba0bb36caf83a', 'sql', 'i', false, true),
          ('public.fn_ctc_config_setari_valide(jsonb)', '75b62bcc77df98cd4445eddbb0e5c206', 'sql', 'i', false, true),
          ('public.fn_ctc_config_noua(bigint, bigint, jsonb, text)', '09501bacacd6a5dfa80e37c8e20707ff', 'plpgsql', 'v', true, true),
          ('public.fn_ctc_pvla_optiuni()', '91a0b7ab5df9b220adfc0cc493de4917', 'sql', 'i', false, true),
          ('public.fn_ctc_pvla_reguli_valide(jsonb)', '617b08eea26f3208549b26fc485fa7ec', 'plpgsql', 'i', false, true),
          ('public.fn_ctc_pvla_intentie(uuid, text, text)', 'ea4a79e55d019c4e73b916ad9afc7f9c', 'plpgsql', 'v', true, false),
          ('public.fn_ctc_pvla_reguli_noua(uuid, bigint, integer, jsonb, text)', '58c53909ad51ad844f23db0d2860ca56', 'plpgsql', 'v', true, true)
        -- <<< AMPRENTE DEPENDINTE
        ) a(semnatura, amprenta, limbaj, vol, definer, exec_auth)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM a.limbaj
           OR p.provolatile::text IS DISTINCT FROM a.vol OR p.prosecdef IS DISTINCT FROM a.definer
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.exec_auth
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270204b: functiile chemate (S0a / 20270130b / S4a / 20270201a / fn_executie_proiect_permis) lipsesc sau nu au amprentele livrate; nimic schimbat';
  END IF;
  -- coloanele citite / scrise de RPC (tabelele vechi sunt create direct în producție: se verifică, nu se presupun)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_carti', 'id', 'bigint'), ('ctc_carti', 'proiect_id', 'bigint'), ('ctc_carti', 'contract_id', 'bigint'), ('ctc_carti', 'template_id', 'bigint'),
      ('ctc_carti', 'beneficiar_nume', 'text'), ('ctc_carti', 'denumire_obiectiv', 'text'), ('ctc_carti', 'numar_contract', 'text'), ('ctc_carti', 'data_contract', 'date'),
      ('ctc_carti', 'localitate', 'text'), ('ctc_carti', 'judet', 'text'), ('ctc_carti', 'tronsoane', 'ARRAY'), ('ctc_carti', 'status', 'text'), ('ctc_carti', 'created_by', 'uuid'),
      ('ctc_templates', 'id', 'bigint'), ('ctc_templates', 'activ', 'boolean'),
      ('executie_proiecte', 'id', 'bigint|integer'), ('contracte_terti', 'id', 'bigint|integer'),
      ('profiles', 'id', 'uuid'), ('profiles', 'is_owner', 'boolean'), ('profiles', 'can_access_ctc', 'boolean'),
      ('ctc_profiluri', 'cod', 'text'), ('ctc_profiluri', 'activ', 'boolean'), ('ctc_profil_versiuni', 'id', 'bigint'), ('ctc_profil_versiuni', 'versiune', 'integer'), ('ctc_profil_versiuni', 'stare', 'text'),
      ('ctc_pvla_reguli_implicite', 'profil_versiune_id', 'bigint'), ('ctc_pvla_reguli_implicite', 'montaj_echivalat_lansare', 'text'), ('ctc_pvla_reguli_implicite', 'montaj_echivalat_pana_la', 'date'),
      ('ctc_pvla_reguli_implicite', 'pat_cerut', 'text'), ('ctc_pvla_reguli_implicite', 'restante_ciorne', 'text'), ('ctc_pvla_reguli_implicite', 'toleranta_lungime_pct', 'numeric'),
      ('ctc_pvla_reguli_implicite', 'anunt_10_zile', 'text'), ('ctc_pvla_reguli_implicite', 'serie_pvla', 'text')
    ) v(t, c, tipuri) LOOP
    SELECT data_type INTO v_tip FROM information_schema.columns WHERE table_schema = 'public' AND table_name = r.t AND column_name = r.c;
    IF v_tip IS NULL OR NOT (v_tip = ANY (string_to_array(r.tipuri, '|'))) THEN
      RAISE EXCEPTION '20270204b: coloana %.% lipseste sau are alt tip (%; asteptat %)', r.t, r.c, coalesce(v_tip, 'lipsa'), r.tipuri;
    END IF;
  END LOOP;
  -- ctc_carti: cheia primară pe id, unicitatea pe proiect (ctc_carti_proiect_unic), politicile 20260930h EXACTE (dreptul de creare din RPC = politica de
  -- INSERT; amprenta deparsată calculată pe scheletul VERBATIM 20260930h de proba PGlite) și trigger-ele de azi (updated_at + S0a)
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ctc_carti'::regclass AND k.contype = 'p'
                   AND (SELECT string_agg(a.attname::text, ',' ORDER BY a.attname::text) FROM unnest(k.conkey) x(n) JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = x.n) = 'id')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ctc_carti'::regclass AND k.contype = 'u' AND k.conname = 'ctc_carti_proiect_unic'
                   AND (SELECT string_agg(a.attname::text, ',' ORDER BY a.attname::text) FROM unnest(k.conkey) x(n) JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = x.n) = 'proiect_id') THEN
    RAISE EXCEPTION '20270204b: ctc_carti nu are cheia primara pe id sau unicitatea ctc_carti_proiect_unic pe proiect_id; nimic schimbat';
  END IF;
  IF (SELECT md5(string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'),
                            E'\n' ORDER BY p.polname COLLATE "C"))
        FROM pg_policy p WHERE p.polrelid = 'public.ctc_carti'::regclass)
     IS DISTINCT FROM 'ad820016d2ec4b642f963ee8ef6a34cc'  -- POLITICI_CARTI_MD5
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.ctc_carti'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity)
     OR (SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_carti'::regclass AND NOT tgisinternal)
        IS DISTINCT FROM 'ctc_carti_updated_at, trg_ctc_carti_proiect_inghetat' THEN
    RAISE EXCEPTION '20270204b: politicile / RLS / trigger-ele ctc_carti nu sunt cele de azi (20260930h + 20270122a); dreptul de creare din RPC e scris pe politica de INSERT; nimic schimbat';
  END IF;
  -- listele comune neschimbate (seed-ul e scris pe ele): 10 setări, 8 tipuri de document, 7 politici, 4 volume; 7 chei ale regulilor S4a
  IF (SELECT count(*) FROM jsonb_object_keys(public.fn_ctc_config_optiuni() -> 'setari')) <> 10
     OR jsonb_array_length(public.fn_ctc_config_optiuni() -> 'numerotare' -> 'tipuri') <> 8
     OR jsonb_array_length(public.fn_ctc_config_optiuni() -> 'numerotare' -> 'politici') <> 7
     OR jsonb_array_length(public.fn_ctc_config_optiuni() -> 'volume') <> 4
     OR jsonb_array_length(public.fn_ctc_pvla_optiuni() -> 'reguli_chei') <> 7 THEN
    RAISE EXCEPTION '20270204b: listele comune (fn_ctc_config_optiuni / fn_ctc_pvla_optiuni) nu sunt cele pe care e scris seed-ul; nimic schimbat';
  END IF;
END $pre$;

-- ─── 0. Lock-ul, ÎNAINTEA verificărilor de stare (L14); static, pe o linie (verificarea de zi a runnerului îl citește din text): ținta FK-ului noului tabel ──
LOCK TABLE public.ctc_profil_versiuni IN SHARE ROW EXCLUSIVE MODE NOWAIT;

-- ─── 1. Starea de dinainte, sub lock ──────────────────────────────────────────────────────────────────────────────────────────────────────
DO $stare$
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270204b: tabela tinta obtinuta la % ms de la BEGIN (NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  -- profilul Transgaz v1 activ (seed-ul se leagă de el)
  IF (SELECT count(*) FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1 AND v.stare = 'activa') <> 1 THEN
    RAISE EXCEPTION '20270204b: profilul transgaz v1 activ lipseste; nimic schimbat';
  END IF;
  -- datele existente (postcondiția: neatinse): cărțile, configurațiile, regulile PVLA, politicile ctc_carti
  PERFORM set_config('gazpet.impl_date', (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(c)::text, '|' ORDER BY c.id), '')) FROM public.ctc_carti c)
                                          || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(k)::text, '|' ORDER BY k.id), '')) FROM public.ctc_carte_configuratii k)
                                          || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(g)::text, '|' ORDER BY g.id), '')) FROM public.ctc_pvla_reguli g), true);
  PERFORM set_config('gazpet.impl_politici', (SELECT md5(string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY p.polname COLLATE "C"))
        FROM pg_policy p WHERE p.polrelid = 'public.ctc_carti'::regclass), true);
  RAISE NOTICE '20270204b: carti existente (neatinse; nu primesc implicitele, D15): %', (SELECT count(*) FROM public.ctc_carti);
END $stare$;

-- ─── 2. Dreptul de a crea o carte: O SINGURĂ funcție (L19), aceeași regulă ca politica ctc_carti_insert (20260930h: owner sau steagul can_access_ctc) ──
CREATE FUNCTION public.fn_ctc_carte_creare_drept() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND (p.is_owner IS TRUE OR p.can_access_ctc IS TRUE))
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_carte_creare_drept() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_carte_creare_drept() TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_carte_creare_drept() IS 'CTC: apelantul (auth.uid()) poate crea o carte tehnică — aceeași regulă ca politica de INSERT pe ctc_carti (20260930h: owner sau can_access_ctc). Folosită de fn_ctc_carte_creeaza și de politica jurnalului cheilor. 20270204b.';

-- ─── 3. Implicitele configurației pe versiunea de profil (scriere DOAR prin migrare; aceleași CHECK-uri ca ctc_carte_configuratii) ─────────
CREATE TABLE public.ctc_config_implicite (
  profil_versiune_id           bigint PRIMARY KEY REFERENCES public.ctc_profil_versiuni(id),
  numerotare                   jsonb NOT NULL CONSTRAINT ctc_config_implicite_numerotare_ck CHECK (public.fn_ctc_numerotare_valida(numerotare)),
  plansa_pvla                  text NOT NULL CONSTRAINT ctc_config_implicite_plansa_ck CHECK (plansa_pvla = ANY (public.fn_ctc_config_valori('plansa_pvla'))),
  forma_tabel_sudura           text NOT NULL CONSTRAINT ctc_config_implicite_forma_ck CHECK (forma_tabel_sudura = ANY (public.fn_ctc_config_valori('forma_tabel_sudura'))),
  locul_probelor               text NOT NULL CONSTRAINT ctc_config_implicite_probe_ck CHECK (locul_probelor = ANY (public.fn_ctc_config_valori('locul_probelor'))),
  cuplari_dupa_proba_finala    text NOT NULL CONSTRAINT ctc_config_implicite_cuplari_ck CHECK (cuplari_dupa_proba_finala = ANY (public.fn_ctc_config_valori('cuplari_dupa_proba_finala'))),
  inchidere_dupa_proba_finala  text NOT NULL CONSTRAINT ctc_config_implicite_inchidere_ck CHECK (inchidere_dupa_proba_finala = ANY (public.fn_ctc_config_valori('inchidere_dupa_proba_finala'))),
  locul_etalonarilor           text NOT NULL CONSTRAINT ctc_config_implicite_etalonari_ck CHECK (locul_etalonarilor = ANY (public.fn_ctc_config_valori('locul_etalonarilor'))),
  isc_pe_fd                    text NOT NULL CONSTRAINT ctc_config_implicite_isc_ck CHECK (isc_pe_fd = ANY (public.fn_ctc_config_valori('isc_pe_fd'))),
  informare_autoritati         text NOT NULL CONSTRAINT ctc_config_implicite_informare_ck CHECK (informare_autoritati = ANY (public.fn_ctc_config_valori('informare_autoritati'))),
  pachet_proba                 text NOT NULL CONSTRAINT ctc_config_implicite_pachet_proba_ck CHECK (pachet_proba = ANY (public.fn_ctc_config_valori('pachet_proba'))),
  pachet_lansare               text NOT NULL CONSTRAINT ctc_config_implicite_pachet_lansare_ck CHECK (pachet_lansare = ANY (public.fn_ctc_config_valori('pachet_lansare'))),
  volume                       text[] NOT NULL CONSTRAINT ctc_config_implicite_volume_ck CHECK (public.fn_ctc_volume_valide(volume)),
  sursa                        text NOT NULL CONSTRAINT ctc_config_implicite_sursa_ck CHECK (sursa ~ '[^[:space:]]' AND length(sursa) <= 500)
);
COMMENT ON TABLE public.ctc_config_implicite IS '[CTC S0] Implicitele CONFIGURAȚIEI cărții pe versiune de profil (decizia owner-ului din 04.12.2026): numerotarea pe tip de document (S0-1 / S0-2), setările enumerate, volumele; necunoscut explicit unde nu e decis. O carte nouă deschisă pe profil le primește ca configurația v1 (fn_ctc_carte_creeaza); cărțile existente nu se mută (D15). Scriere doar prin migrare. 20270204b.';

-- scriere doar prin migrare: UPDATE / DELETE / TRUNCATE refuzate (și pe jurnalul cheilor: DELETE / TRUNCATE)
CREATE FUNCTION public.fn_ctc_implicite_refuz() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  RAISE EXCEPTION 'ctc: % nu se modifică și nu se șterge din aplicație (implicitele profilului se schimbă prin migrare, ca versiune nouă; jurnalul cheilor e istoric)', TG_TABLE_NAME USING ERRCODE = '23514';
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_implicite_refuz() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_implicite_refuz() IS 'CTC (trigger): refuză UPDATE / DELETE / TRUNCATE pe ctc_config_implicite și DELETE / TRUNCATE pe ctc_carte_intentii. 20270204b.';
CREATE TRIGGER trg_ctc_config_implicite_fara_modificare BEFORE UPDATE OR DELETE ON public.ctc_config_implicite FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_implicite_refuz();
CREATE TRIGGER trg_ctc_config_implicite_fara_truncate BEFORE TRUNCATE ON public.ctc_config_implicite FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_implicite_refuz();

-- ─── 4. Jurnalul cheilor de intenție ale creării (L04 / L05) ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE public.ctc_carte_intentii (
  cheie      uuid PRIMARY KEY,
  operatie   text NOT NULL CONSTRAINT ctc_carte_intentii_operatie_ck CHECK (operatie = 'carte_creeaza'),
  amprenta   text NOT NULL CONSTRAINT ctc_carte_intentii_amprenta_ck CHECK (amprenta ~ '^[0-9a-f]{32}$'),
  rezultat   jsonb CONSTRAINT ctc_carte_intentii_rezultat_ck CHECK (rezultat IS NULL OR (jsonb_typeof(rezultat) = 'object' AND jsonb_typeof(rezultat -> 'carte_id') = 'number' AND (rezultat ->> 'carte_id') ~ '^[0-9]{1,18}$')),
  creat_de   uuid NOT NULL,
  creat_la   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.ctc_carte_intentii IS '[CTC] Cheile de intenție ale creării cărților (L04 / L05): amprenta cererii și rezultatul (cartea, configurația, regulile), scrise o dată de fn_ctc_carte_creeaza. Retry cu aceeași cheie = același rezultat; altă cerere pe aceeași cheie = CT409. Citibil doar contului care a scris cheia. 20270204b.';

-- proveniența din auth.uid(); singura schimbare permisă = rezultatul scris o dată (NULL → valoare), restul înghețat
CREATE FUNCTION public.fn_ctc_carte_intentie_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ctc: cheile de intenție se scriu doar de un cont logat' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.creat_de := auth.uid(); NEW.creat_la := now();
    IF NEW.rezultat IS NOT NULL THEN
      RAISE EXCEPTION 'ctc: o cheie de intenție nouă nu are rezultat (îl scrie RPC-ul după creare)' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) - 'rezultat' IS DISTINCT FROM to_jsonb(OLD) - 'rezultat' OR OLD.rezultat IS NOT NULL OR NEW.rezultat IS NULL THEN
    RAISE EXCEPTION 'ctc: o cheie de intenție e înghețată; rezultatul se scrie o singură dată' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_carte_intentie_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_carte_intentie_garda() IS 'CTC (trigger): cheile de intenție ale creării — proveniența din auth.uid(), rezultatul scris o singură dată, restul înghețat. 20270204b.';
CREATE TRIGGER trg_ctc_carte_intentii_garda BEFORE INSERT OR UPDATE ON public.ctc_carte_intentii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_carte_intentie_garda();
CREATE TRIGGER trg_ctc_carte_intentii_fara_stergere BEFORE DELETE ON public.ctc_carte_intentii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_implicite_refuz();
CREATE TRIGGER trg_ctc_carte_intentii_fara_truncate BEFORE TRUNCATE ON public.ctc_carte_intentii FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_implicite_refuz();

-- ─── 5. RLS + drepturi: clienții doar citesc; anon / service_role nimic; scrierile doar prin RPC ────────────────────────────────────────────
ALTER TABLE public.ctc_config_implicite ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_carte_intentii ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ctc_config_implicite, public.ctc_carte_intentii FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.ctc_config_implicite, public.ctc_carte_intentii TO authenticated;
CREATE POLICY ctc_config_implicite_select ON public.ctc_config_implicite FOR SELECT TO authenticated USING (public.fn_ctc_drept(false));
-- cheile proprii (L05: după un răspuns necunoscut ecranul își caută cheia), cu dreptul de creare și cu REZULTATUL vizibil contului: cartea prin
-- politicile ctc_carti (evaluate ca apelantul) ȘI accesul la proiectul EFECTIV al cărții (aceeași regulă ca RETRY-ul RPC-ului: un cont restrâns
-- între timp la alt proiect nu mai vede nici rezultatul prin jurnal; Jakarinos r1 P1-1). O cheie fără rezultat (cerere necomisă) e vizibilă.
CREATE POLICY ctc_carte_intentii_select ON public.ctc_carte_intentii FOR SELECT TO authenticated
  USING (creat_de = auth.uid() AND public.fn_ctc_carte_creare_drept()
         AND (rezultat IS NULL OR EXISTS (SELECT 1 FROM public.ctc_carti c WHERE c.id = (rezultat ->> 'carte_id')::bigint
                                            AND coalesce(public.fn_executie_proiect_permis(c.proiect_id, false), false))));

-- ─── 6. Uneltele interne (EXECUTE doar proprietarul) ───────────────────────────────────────────────────────────────────────────────────────
-- cheia intenției (L04): revendicare atomică; NULL = cerere nouă, altfel rezultatul deja scris; altă cerere / alt cont pe aceeași cheie = CT409
CREATE FUNCTION public.fn_ctc_carte_intentie(p_cheie uuid, p_operatie text, p_amprenta text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_n integer; v_i public.ctc_carte_intentii%ROWTYPE;
BEGIN
  IF p_cheie IS NULL THEN
    RAISE EXCEPTION 'ctc: lipsește cheia de intenție (UUID per acțiune, refolosită la reîncercare)' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.ctc_carte_intentii (cheie, operatie, amprenta, creat_de) VALUES (p_cheie, p_operatie, p_amprenta, auth.uid())
  ON CONFLICT (cheie) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 1 THEN RETURN NULL; END IF;
  SELECT i.* INTO v_i FROM public.ctc_carte_intentii i WHERE i.cheie = p_cheie;
  IF v_i.creat_de IS DISTINCT FROM auth.uid() OR v_i.operatie IS DISTINCT FROM p_operatie OR v_i.amprenta IS DISTINCT FROM p_amprenta OR v_i.rezultat IS NULL THEN
    RAISE EXCEPTION 'ctc: cheia de intenție a fost folosită pentru altă cerere; apelul acesta nu a executat nimic' USING ERRCODE = 'CT409';
  END IF;
  RETURN v_i.rezultat;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_carte_intentie(uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_carte_intentie(uuid, text, text) IS 'CTC (intern): revendicarea cheii de intenție a creării (L04); NULL = cerere nouă, altfel rezultatul deja scris; altă cerere pe aceeași cheie = CT409. 20270204b.';

-- ─── 7. RPC-ul de creare (SECURITY DEFINER, proprietar postgres). Ordinea lock-urilor (L06): cheia intenției → INSERT ctc_carti (indexul unic pe
--     proiect) → fn_ctc_config_noua (cartea FOR UPDATE → configurații / unități → INSERT; KEY SHARE pe ctc_profil_versiuni) → fn_ctc_pvla_reguli_noua
--     (cheia derivată → cartea FOR UPDATE → configurația FOR SHARE → regulile FOR UPDATE → INSERT). PRE → ÎNCADRARE → RETRY → FINAL (20270130b). ──────
CREATE FUNCTION public.fn_ctc_carte_creeaza(p_cheie uuid, p_profil_versiune_id bigint, p_proiect_id bigint, p_contract_id bigint, p_template_id bigint,
                                             p_denumire_obiectiv text, p_beneficiar_nume text, p_numar_contract text, p_data_contract date,
                                             p_localitate text, p_judet text, p_tronsoane text[])
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez jsonb; v_c public.ctc_carti%ROWTYPE; v_k public.ctc_carte_configuratii%ROWTYPE; v_r public.ctc_pvla_reguli%ROWTYPE;
  v_impl public.ctc_config_implicite%ROWTYPE; v_ri public.ctc_pvla_reguli_implicite%ROWTYPE; v_profil text; v_pver integer; v_motiv text; v_con text;
  -- textele fără alb la capete; doar alb = lipsă (NULL), în afara denumirii, care e obligatorie
  v_den text := regexp_replace(coalesce(p_denumire_obiectiv, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_ben text := nullif(regexp_replace(coalesce(p_beneficiar_nume, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_nr text := nullif(regexp_replace(coalesce(p_numar_contract, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_loc text := nullif(regexp_replace(coalesce(p_localitate, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_jud text := nullif(regexp_replace(coalesce(p_judet, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_tr text[] := ARRAY(SELECT regexp_replace(x, '^[[:space:]]+|[[:space:]]+$', '', 'g') FROM unnest(coalesce(p_tronsoane, '{}'::text[])) WITH ORDINALITY u(x, i) ORDER BY u.i);
  m_generic constant text := 'ctc: crearea unei cărți tehnice cere accesul la modulul CTC (cărțile tehnice) și la proiectul ei';
BEGIN
  -- PRE: dreptul de a crea cartea (regula politicii de INSERT, 20260930h) + accesul la proiectul cărții în Execuție (fără proiect = doar conturile
  -- nerestrânse) + cu profil: dreptul de scriere pe modulul CTC (configurația o scrie fn_ctc_config_noua) — ÎNAINTEA oricărui răspuns diferențiat
  -- (validări, cheia, stările); refuz generic, fără oracol pe proiect / profil
  IF NOT public.fn_ctc_carte_creare_drept() THEN
    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
  END IF;
  IF NOT coalesce(public.fn_executie_proiect_permis(p_proiect_id, false), false) THEN
    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
  END IF;
  IF p_profil_versiune_id IS NOT NULL AND NOT coalesce(public.fn_ctc_drept(true), false) THEN
    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
  END IF;
  -- >>> ÎNCADRARE fn_ctc_carte_creeaza (tiparul 20270130b r6 / 20270131a r10): de aici până la rezultat, ORICE eroare — validări, cheia (CT409 după
  --     așteptarea unei cereri necomise), indexul unic pe proiect, refuzurile RPC-urilor chemate, lock — trece prin handlerul de la final
  BEGIN
  -- validările FORMEI cererii: deterministe pe cerere (identice la orice retrimitere), deci ÎNAINTEA cheii
  IF v_den = '' OR length(v_den) > 300 OR v_den ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'ctc: denumirea obiectivului e obligatorie (max. 300)' USING ERRCODE = '22023';
  END IF;
  IF length(v_ben) > 200 OR length(v_nr) > 100 OR length(v_loc) > 100 OR length(v_jud) > 100
     OR concat(v_ben, v_nr, v_loc, v_jud) ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'ctc: beneficiarul (max. 200), numărul contractului, localitatea și județul (max. 100) nu au forma cerută' USING ERRCODE = '22023';
  END IF;
  IF cardinality(v_tr) > 200 OR EXISTS (SELECT 1 FROM unnest(v_tr) x WHERE x IS NULL OR x = '' OR length(x) > 100 OR x ~ '[[:cntrl:]]')
     OR cardinality(v_tr) <> (SELECT count(DISTINCT x) FROM unnest(v_tr) x) THEN
    RAISE EXCEPTION 'ctc: tronsoanele / probele cărții = cel mult 200 de etichete nevide (max. 100 de caractere), fără dubluri' USING ERRCODE = '22023';
  END IF;
  -- cheia intenției (L04): amprenta pe forma canonică a cererii (textele fără alb la capete)
  v_rez := public.fn_ctc_carte_intentie(p_cheie, 'carte_creeaza', md5(jsonb_build_array(p_profil_versiune_id, p_proiect_id, p_contract_id, p_template_id, v_den, v_ben, v_nr,
                                                                                      p_data_contract, v_loc, v_jud, to_jsonb(v_tr))::text));
  IF v_rez IS NOT NULL THEN
    -- RETRY: rezultatul vechi se întoarce DOAR dacă cartea rezultată există încă și dreptul de creare, accesul la proiectul ei ACTUAL (cartea se poate
    -- muta pe alt proiect cât n-are schelet — aceeași regulă ca politica jurnalului și ca FINAL, nu proiectul din cerere; Jakarinos r2 P1-1) și (cu
    -- profil) scrierea CTC sunt valabile ACUM (cheia poate fi așteptată cât cererea originală e necomisă, iar dreptul retras între timp); altfel 42501
    SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = (v_rez ->> 'carte_id')::bigint;
    IF v_c.id IS NULL THEN
      RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
    END IF;
    IF NOT coalesce(public.fn_ctc_carte_creare_drept(), false) OR NOT coalesce(public.fn_executie_proiect_permis(v_c.proiect_id, false), false)
       OR (p_profil_versiune_id IS NOT NULL AND NOT coalesce(public.fn_ctc_drept(true), false)) THEN
      RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
    END IF;
    RETURN v_rez;
  END IF;
  -- validările de STARE (template activ, proiectul / contractul există, versiunea de profil activă): doar pentru o creare NOUĂ, deci DUPĂ cheie — o
  -- retrimitere a unei creări deja comise întoarce rezultatul vechi chiar dacă template-ul s-a dezactivat sau profilul s-a retras între timp (L05;
  -- Jakarinos r1 P1-2)
  IF p_template_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.ctc_templates t WHERE t.id = p_template_id AND t.activ) THEN
    RAISE EXCEPTION 'ctc: template-ul cărții (beneficiarul) e obligatoriu și trebuie să fie activ' USING ERRCODE = '22023';
  END IF;
  IF p_proiect_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.executie_proiecte x WHERE x.id = p_proiect_id) THEN
    RAISE EXCEPTION 'ctc: proiectul din Execuție nu există' USING ERRCODE = '22023';
  END IF;
  IF p_contract_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.contracte_terti x WHERE x.id = p_contract_id) THEN
    RAISE EXCEPTION 'ctc: contractul nu există' USING ERRCODE = '22023';
  END IF;
  IF p_profil_versiune_id IS NOT NULL THEN
    SELECT p.cod, v.versiune INTO v_profil, v_pver FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id
     WHERE v.id = p_profil_versiune_id AND v.stare = 'activa' AND p.activ;
    IF v_profil IS NULL THEN
      RAISE EXCEPTION 'ctc: versiunea de profil nu există sau nu e activă' USING ERRCODE = '22023';
    END IF;
  END IF;
  -- unicitatea cărții pe proiect = indexul unic ctc_carti_proiect_unic (L16); încălcarea lui primește mesajul propriu în handler. Fără verificare EXISTS
  -- înainte: la concurență n-ar ajuta (a doua cerere trece de ea și pică la INSERT) și ar fi un al doilea drum de cod pentru același răspuns.
  -- cartea (F1): proveniența creatorului; checklist-ul din template rămâne pasul client de după (ca azi)
  INSERT INTO public.ctc_carti (proiect_id, contract_id, template_id, beneficiar_nume, denumire_obiectiv, numar_contract, data_contract, localitate, judet, tronsoane, created_by)
  VALUES (p_proiect_id, p_contract_id, p_template_id, v_ben, v_den, v_nr, p_data_contract, v_loc, v_jud, v_tr, auth.uid())
  RETURNING * INTO v_c;
  v_rez := jsonb_build_object('carte_id', v_c.id, 'carte', to_jsonb(v_c), 'profil', NULL, 'configuratie_id', NULL, 'configuratie_versiune', NULL,
                              'reguli_id', NULL, 'reguli_versiune', NULL, 'motiv', NULL, 'configuratie_lipsa', NULL, 'reguli_lipsa', NULL);
  -- motivele lipsei (L18: explicate pe FIECARE ramură, niciodată NULL fără configurație / reguli): fara_profil, carte_fara_proiect, profil_fara_implicite
  IF p_profil_versiune_id IS NULL THEN
    v_rez := v_rez || jsonb_build_object('configuratie_lipsa', 'fara_profil', 'reguli_lipsa', 'fara_profil');
  ELSIF v_c.proiect_id IS NULL THEN
    -- carte fără proiect în Execuție: NICI configurația, nici regulile — o configurație ar îngheța proiect_id = NULL (trg_ctc_carti_proiect_inghetat,
    -- 20270122a: proiectul nu se mai schimbă cât cartea are schelet) și cartea n-ar mai putea primi niciodată un proiect; implicitele se aplică din
    -- „Schelet carte” după legarea proiectului (ecranul le propune de pe server)
    v_rez := v_rez || jsonb_build_object('profil', jsonb_build_object('versiune_id', p_profil_versiune_id, 'cod', v_profil, 'versiune', v_pver),
                                         'configuratie_lipsa', 'carte_fara_proiect', 'reguli_lipsa', 'carte_fara_proiect');
  ELSE
    v_motiv := format('implicitele profilului %s v%s', v_profil, v_pver);
    v_rez := v_rez || jsonb_build_object('profil', jsonb_build_object('versiune_id', p_profil_versiune_id, 'cod', v_profil, 'versiune', v_pver), 'motiv', v_motiv);
    SELECT i.* INTO v_impl FROM public.ctc_config_implicite i WHERE i.profil_versiune_id = p_profil_versiune_id;
    IF v_impl.profil_versiune_id IS NULL THEN
      -- profil fără implicite ale configurației = carte fără configurație (ca azi) și fără reguli (regulile cer configurația activă), nu eroare
      v_rez := v_rez || jsonb_build_object('configuratie_lipsa', 'profil_fara_implicite', 'reguli_lipsa', 'profil_fara_implicite');
    ELSE
      -- configurația v1 din implicitele profilului, prin RPC-ul S0a (validările, lock-urile, proveniența din auth.uid() = creatorul)
      v_k := public.fn_ctc_config_noua(v_c.id, p_profil_versiune_id,
               jsonb_build_object('plansa_pvla', v_impl.plansa_pvla, 'forma_tabel_sudura', v_impl.forma_tabel_sudura, 'locul_probelor', v_impl.locul_probelor,
                                  'cuplari_dupa_proba_finala', v_impl.cuplari_dupa_proba_finala, 'inchidere_dupa_proba_finala', v_impl.inchidere_dupa_proba_finala,
                                  'locul_etalonarilor', v_impl.locul_etalonarilor, 'isc_pe_fd', v_impl.isc_pe_fd, 'informare_autoritati', v_impl.informare_autoritati,
                                  'pachet_proba', v_impl.pachet_proba, 'pachet_lansare', v_impl.pachet_lansare,
                                  'numerotare', v_impl.numerotare, 'volume', to_jsonb(v_impl.volume)),
               v_motiv);
      v_rez := v_rez || jsonb_build_object('configuratie_id', v_k.id, 'configuratie_versiune', v_k.versiune);
      -- regulile PVLA v1 din implicitele profilului (S4a), prin RPC-ul S4a (cartea are proiect: ramura de mai sus a oprit cărțile fără proiect)
      SELECT ri.* INTO v_ri FROM public.ctc_pvla_reguli_implicite ri WHERE ri.profil_versiune_id = p_profil_versiune_id;
      IF v_ri.profil_versiune_id IS NULL THEN
        v_rez := v_rez || jsonb_build_object('reguli_lipsa', 'profil_fara_implicite');
      ELSE
        v_r := public.fn_ctc_pvla_reguli_noua(md5(p_cheie::text || ':reguli')::uuid, v_c.id, NULL,
                 jsonb_build_object('montaj_echivalat_lansare', v_ri.montaj_echivalat_lansare, 'montaj_echivalat_pana_la', v_ri.montaj_echivalat_pana_la,
                                    'pat_cerut', v_ri.pat_cerut, 'restante_ciorne', v_ri.restante_ciorne,
                                    'toleranta_lungime_pct', CASE WHEN v_ri.toleranta_lungime_pct IS NULL THEN to_jsonb('necunoscut'::text) ELSE to_jsonb(v_ri.toleranta_lungime_pct) END,
                                    'anunt_10_zile', v_ri.anunt_10_zile, 'serie_pvla', v_ri.serie_pvla),
                 v_motiv);
        v_rez := v_rez || jsonb_build_object('reguli_id', v_r.id, 'reguli_versiune', v_r.versiune);
      END IF;
    END IF;
  END IF;
  UPDATE public.ctc_carte_intentii i SET rezultat = v_rez WHERE i.cheie = p_cheie;
  -- FINAL: înaintea rezultatului, după toate lock-urile și scrierile, dreptul de creare, accesul la proiectul EFECTIV al cărții și (cu profil) scrierea
  -- CTC REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat, inclusiv cheia)
  IF NOT coalesce(public.fn_ctc_carte_creare_drept(), false) OR NOT coalesce(public.fn_executie_proiect_permis(v_c.proiect_id, false), false)
     OR (p_profil_versiune_id IS NOT NULL AND NOT coalesce(public.fn_ctc_drept(true), false)) THEN
    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
  END IF;
  RETURN v_rez;
  -- ÎNCADRARE fn_ctc_carte_creeaza, handlerul: o eroare de după verificarea de la început se întoarce doar dacă dreptul de creare, accesul și (cu profil)
  --     scrierea CTC sunt ÎNCĂ valabile în momentul erorii; altfel 42501 generic, fără nicio informație despre stare (scrierile blocului sunt deja anulate).
  --     Încălcarea indexului unic pe proiect (a doua carte pe același proiect; la concurență a doua cerere pică la INSERT după COMMIT-ul primei) = mesajul
  --     propriu al contractului (Jakarinos r2 P2), nu textul brut al constrângerii; e singurul loc care îl dă (fără verificare EXISTS înainte).
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_con = CONSTRAINT_NAME;
    IF NOT coalesce(public.fn_ctc_carte_creare_drept(), false) OR NOT coalesce(public.fn_executie_proiect_permis(p_proiect_id, false), false)
       OR (p_profil_versiune_id IS NOT NULL AND NOT coalesce(public.fn_ctc_drept(true), false)) THEN
      RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
    END IF;
    IF SQLSTATE = '23505' AND v_con = 'ctc_carti_proiect_unic' THEN
      RAISE EXCEPTION 'ctc: proiectul are deja o carte tehnică (o singură carte pe proiect)' USING ERRCODE = '23505';
    END IF;
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_carte_creeaza
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[]) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[]) IS 'CTC: creează cartea tehnică (F1) și, pe un profil cu implicite, configurația v1 (fn_ctc_config_noua) și regulile PVLA v1 (fn_ctc_pvla_reguli_noua, doar cu proiect) din implicitele profilului, atomic, cu motivul „implicitele profilului <cod> v<n>” și autorul = creatorul. Cheie de intenție (retry = același rezultat, și după dezactivarea template-ului / retragerea profilului; altă cerere = CT409). Fără profil / fără implicite / fără proiect = carte fără configurație și fără reguli (motivele în răspuns). Dreptul = politica de INSERT ctc_carti + accesul la proiect (+ scrierea CTC cu profil); refuz generic 42501. Întoarce jsonb (carte, configuratie_id, reguli_id, motiv, lipsuri). 20270204b.';

-- ─── 8. Seed: implicitele profilului Transgaz v1 = numerotarea S0-1 / S0-2 (decisă, SPEC v1.3 D2) + volumele {conducta}; restul setărilor NEDECISE
--     (necunoscut explicit; întrebările pentru owner stau în raportul livrării și în docs/ctc/S0_SCHELET_CARTE.md §6). Nicio dată de proiect. ──
INSERT INTO public.ctc_config_implicite (profil_versiune_id, numerotare, plansa_pvla, forma_tabel_sudura, locul_probelor, cuplari_dupa_proba_finala, inchidere_dupa_proba_finala,
                                         locul_etalonarilor, isc_pe_fd, informare_autoritati, pachet_proba, pachet_lansare, volume, sursa)
SELECT v.id,
       jsonb_build_object('pvrc', 'serie_comuna_proiect_volum', 'pvla', 'serie_comuna_proiect_volum', 'pv_proba', 'serie_comuna_proiect_volum', 'fd_proba', 'registrul_constructorului',
                          'pvv', 'fara_numar', 'tabel_sudura', 'numerotare_proprie', 'buletin_vt', 'numerotare_proprie', 'decizie', 'dezactivat'),
       'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut',
       ARRAY['conducta']::text[],
       'Decizia owner-ului din 04.12.2026: numerotarea S0-1 / S0-2 (SPEC_CARTE_TEHNICA_TRONSOANE v1.3 D2) si volumul Conducta; celelalte setari nedecise (necunoscut) pana la raspunsul owner-ului'
  FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id
 WHERE p.cod = 'transgaz' AND v.versiune = 1 AND v.stare = 'activa';

-- ─── 9. Postcondiții ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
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
                                     'fn_ctc_subtraversare_intentie', 'fn_ctc_subtraversare_salveaza', 'fn_ctc_subtraversare_anuleaza',
                                     'fn_ctc_pvla_optiuni', 'fn_ctc_pvla_lista', 'fn_ctc_pvla_submultime', 'fn_ctc_pvla_text_campuri', 'fn_ctc_pvla_text_tranzitie',
                                     'fn_ctc_pvla_reguli_valide', 'fn_ctc_pccvi_coloane_valide', 'fn_ctc_pvla_lant_subtraversare', 'fn_ctc_pvla_text_garda',
                                     'fn_ctc_pvla_reguli_garda', 'fn_ctc_pvla_pccvi_garda', 'fn_ctc_pccvi_coloane_garda', 'fn_ctc_pvla_intentie_garda',
                                     'fn_ctc_pvla_refuz_stergere', 'fn_ctc_pvla_intentie', 'fn_ctc_pvla_titular', 'fn_ctc_pvla_text_problema',
                                     'fn_ctc_pvla_rolurile_mele', 'fn_ctc_pvla_text_propune', 'fn_ctc_pvla_text_decide', 'fn_ctc_pvla_reguli_noua',
                                     'fn_ctc_pvla_pccvi_leaga', 'fn_ctc_pvla_pccvi_retrage', 'fn_ctc_pvla_pccvi_preia_model', 'fn_ctc_pccvi_coloane_salveaza',
                                     'fn_ctc_carte_citire', 'fn_ctc_doc_sursa_garda_final'];
  -- funcțiile NOI (după nume) și funcțiile din afara lor pe care le pot chema (lista exactă, nu prefix)
  v_noi constant text[] := ARRAY['fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza'];
  v_permise constant text[] := ARRAY['fn_ctc_drept', 'fn_executie_proiect_permis', 'fn_ctc_config_noua', 'fn_ctc_pvla_reguli_noua'];
BEGIN
  -- funcțiile noi: limbaj / definer / volatil / strict / leakproof / search_path / proprietar / drepturi EXACTE
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_ctc_carte_creare_drept()', 'sql', true, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_implicite_refuz()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_carte_intentie_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_carte_intentie(uuid, text, text)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[])', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE')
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
      RAISE EXCEPTION '20270204b: postconditie: functia % (limbaj / definer / volatil / strict / leakproof / search_path / owner / drepturi exacte)', r.fn;
    END IF;
  END LOOP;
  -- inventarul fn_ctc_%: cele 116 de dinainte + EXACT cele 5 noi, câte una
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_n <> 5 OR EXISTS (SELECT 1 FROM unnest(v_noi) x WHERE (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = x) <> 1) THEN
    RAISE EXCEPTION '20270204b: postconditie: % functii fn_ctc_ noi (asteptat exact cele 5, cate una)', v_n;
  END IF;
  -- funcțiile noi cheamă (în afara pg_catalog) DOAR auth.uid(), funcțiile noi și cele permise (după nume); nimic dinamic, nimic izo_ / sud_.
  -- Perimetru (ca 20270131a): verificare LEXICALĂ a formei nume"?<spații>(. Riscuri reziduale declarate: un comentariu între nume și „(”, casturi / operatori.
  SELECT string_agg(DISTINCT p2.oid::regprocedure::text, ', ') INTO v_alt
    FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc, '([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[(]', 'g') w
    JOIN pg_proc p2 ON lower(p2.proname) = lower(w[1]) AND p2.oid <> p.oid
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_noi)
     AND p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
     AND p2.oid IS DISTINCT FROM to_regprocedure('auth.uid()')
     AND NOT (p2.pronamespace = 'public'::regnamespace AND (p2.proname = ANY (v_noi) OR p2.proname = ANY (v_permise)));
  IF v_alt IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_noi)
                  AND (regexp_replace(p.prosrc, '''execute''', '', 'gi') ~* '[[:<:]]execute[[:>:]]' OR p.prosrc ~* '(fn_)?izo_|[[:<:]]sud_')) THEN
    RAISE EXCEPTION '20270204b: postconditie: functiile noi cheama in afara auth.uid(), a functiilor noi si a celor permise: %', coalesce(v_alt, 'cod dinamic sau nume din Izometrie / NDT');
  END IF;
  -- tabelele noi: RLS activ, fără FORCE, proprietar postgres, drepturile EXACTE (authenticated doar SELECT), fără drepturi pe coloane, o politică exactă
  FOR r IN SELECT * FROM (VALUES
      ('ctc_config_implicite', 'fn_ctc_drept(false)', '00000000000000000000000000000000'),
      ('ctc_carte_intentii', NULL, '38aef1413c58c658c3bb66a403e801af')) v(t, pol, pol_md5) LOOP   -- POLITICA_INTENTII_MD5 (deparsarea politicii jurnalului; calculată de proba PGlite)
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
                        AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL
                        AND (r.pol IS NULL OR pg_get_expr(p.polqual, p.polrelid) = r.pol)
                        AND (r.pol IS NOT NULL OR md5(pg_get_expr(p.polqual, p.polrelid)) = r.pol_md5)) THEN
      RAISE EXCEPTION '20270204b: postconditie: tabelul % (RLS / proprietar / drepturi exacte / politica)', r.t;
    END IF;
  END LOOP;
  -- fără secvențe noi (cheile sunt uuid / FK); trigger-ele EXACTE: 2 pe implicite (refuz UPDATE / DELETE ROW = 27, TRUNCATE = 34), 3 pe jurnal (garda 23, refuz 11, 34)
  IF EXISTS (SELECT 1 FROM pg_class s WHERE s.relnamespace = 'public'::regnamespace AND s.relkind = 'S' AND (s.relname LIKE 'ctc\_config\_implicite%' OR s.relname LIKE 'ctc\_carte\_intentii%'))
     OR (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text || ':' || tg.tgdeferrable::text || ':' || (tg.tgqual IS NULL)::text || ':' || tg.tgnargs,
                           ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg
          WHERE NOT tg.tgisinternal AND tg.tgrelid IN ('public.ctc_config_implicite'::regclass, 'public.ctc_carte_intentii'::regclass))
        IS DISTINCT FROM 'trg_ctc_carte_intentii_fara_stergere:fn_ctc_implicite_refuz():11:O:false:true:0,trg_ctc_carte_intentii_fara_truncate:fn_ctc_implicite_refuz():34:O:false:true:0,trg_ctc_carte_intentii_garda:fn_ctc_carte_intentie_garda():23:O:false:true:0,trg_ctc_config_implicite_fara_modificare:fn_ctc_implicite_refuz():27:O:false:true:0,trg_ctc_config_implicite_fara_truncate:fn_ctc_implicite_refuz():34:O:false:true:0' THEN
    RAISE EXCEPTION '20270204b: postconditie: secvente neasteptate sau trigger-ele tabelelor noi nu sunt cele 5 livrate';
  END IF;
  -- CHECK-urile implicitelor = aceleași validatoare ca ctc_carte_configuratii (listele o singură dată): numerotarea, cele 10 setări, volumele, sursa
  IF (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_config_implicite'::regclass AND k.contype = 'c') <> 13
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_config_implicite'::regclass AND k.contype = 'c'
           AND pg_get_constraintdef(k.oid) ~ '(fn_ctc_numerotare_valida|fn_ctc_config_valori|fn_ctc_volume_valide)\(') <> 12
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ctc_config_implicite'::regclass AND k.contype = 'f' AND k.confrelid = 'public.ctc_profil_versiuni'::regclass)
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_config_implicite'::regclass AND k.contype = 'p') <> 1 THEN
    RAISE EXCEPTION '20270204b: postconditie: constrangerile ctc_config_implicite (13 CHECK din care 12 pe validatoarele S0a, FK la ctc_profil_versiuni, PK)';
  END IF;
  -- seed-ul EXACT: un rând, Transgaz v1 activ, numerotarea S0-1 / S0-2, toate setările necunoscute, volumele {conducta}; jurnalul gol
  IF (SELECT count(*) FROM public.ctc_config_implicite) <> 1
     OR (SELECT count(*) FROM public.ctc_config_implicite i JOIN public.ctc_profil_versiuni v ON v.id = i.profil_versiune_id JOIN public.ctc_profiluri p ON p.id = v.profil_id
          WHERE p.cod = 'transgaz' AND v.versiune = 1 AND v.stare = 'activa'
            AND i.numerotare = '{"pvv": "fara_numar", "pvla": "serie_comuna_proiect_volum", "pvrc": "serie_comuna_proiect_volum", "decizie": "dezactivat", "fd_proba": "registrul_constructorului", "pv_proba": "serie_comuna_proiect_volum", "buletin_vt": "numerotare_proprie", "tabel_sudura": "numerotare_proprie"}'::jsonb
            AND i.volume = ARRAY['conducta']::text[]
            AND (SELECT count(*) FROM unnest(ARRAY[i.plansa_pvla, i.forma_tabel_sudura, i.locul_probelor, i.cuplari_dupa_proba_finala, i.inchidere_dupa_proba_finala,
                                                   i.locul_etalonarilor, i.isc_pe_fd, i.informare_autoritati, i.pachet_proba, i.pachet_lansare]) s WHERE s = 'necunoscut') = 10
            AND public.fn_ctc_config_setari_valide(jsonb_build_object('plansa_pvla', i.plansa_pvla, 'forma_tabel_sudura', i.forma_tabel_sudura, 'locul_probelor', i.locul_probelor,
                  'cuplari_dupa_proba_finala', i.cuplari_dupa_proba_finala, 'inchidere_dupa_proba_finala', i.inchidere_dupa_proba_finala, 'locul_etalonarilor', i.locul_etalonarilor,
                  'isc_pe_fd', i.isc_pe_fd, 'informare_autoritati', i.informare_autoritati, 'pachet_proba', i.pachet_proba, 'pachet_lansare', i.pachet_lansare,
                  'numerotare', i.numerotare, 'volume', to_jsonb(i.volume)))) <> 1
     OR (SELECT count(*) FROM public.ctc_carte_intentii) <> 0 THEN
    RAISE EXCEPTION '20270204b: postconditie: seed-ul implicitelor transgaz v1 (numerotarea S0-1 / S0-2, 10 setari necunoscute, volumele {conducta}, payload valid) sau jurnal nevid';
  END IF;
  -- datele existente NEATINSE (cărțile, configurațiile, regulile PVLA), politicile / trigger-ele ctc_carti neschimbate
  IF (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(c)::text, '|' ORDER BY c.id), '')) FROM public.ctc_carti c)
     || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(k)::text, '|' ORDER BY k.id), '')) FROM public.ctc_carte_configuratii k)
     || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(g)::text, '|' ORDER BY g.id), '')) FROM public.ctc_pvla_reguli g)
     IS DISTINCT FROM current_setting('gazpet.impl_date')
     OR (SELECT md5(string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY p.polname COLLATE "C"))
        FROM pg_policy p WHERE p.polrelid = 'public.ctc_carti'::regclass) IS DISTINCT FROM current_setting('gazpet.impl_politici')
     OR (SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_carti'::regclass AND NOT tgisinternal)
        IS DISTINCT FROM 'ctc_carti_updated_at, trg_ctc_carti_proiect_inghetat' THEN
    RAISE EXCEPTION '20270204b: postconditie: datele existente (carti / configuratii / reguli) sau politicile / trigger-ele ctc_carti s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270204b_ctc_implicite_profil_carte:' || txid_current() THEN
    RAISE EXCEPTION '20270204b: garda final invalida';
  END IF;
  RAISE NOTICE '20270204b: sfarsit la % ms de la BEGIN, % ms de la obtinerea tabelei tinta', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
