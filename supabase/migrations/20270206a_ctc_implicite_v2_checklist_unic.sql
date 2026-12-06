-- Version 20270206120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270206a_ctc_implicite_v2_checklist_unic.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al runnerului
--   în aceeași tranzacție, migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă
--   (scripts/livrare_l15_manifest.sh --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai
--   runnerului): supabase/tests/20270206a_ctc_implicite_v2_checklist_unic.l15.obiecte.tsv. Preview pe producție (doar citire):
--   supabase/tests/20270206a_ctc_implicite_v2_checklist_unic_preview.sql. Dry-run pe clonă după aplicare (ROLLBACK):
--   supabase/tests/20270206a_ctc_implicite_v2_checklist_unic_dryrun.sql. Concurența (cluster dispensabil, două sesiuni):
--   supabase/tests/20270206a_ctc_implicite_v2_checklist_unic_concurenta.sh. Proba locală: scripts/pglite/test_ctc_implicite_v2_local.mjs.
-- LOCK-urile sunt scrise STATIC, la nivelul de sus, câte unul pe linie, în forma acceptată de runner (setul de ZI se stabilește din text); nimic dinamic.
-- Numărul: 20270206a (20270203a / 20270204a sunt ale Izometriei pe branch-uri, 20270204b = implicitele v1 (#1284, pe main), 20270205a = S4b (#1286)).
-- 20270206a_ctc_implicite_v2_checklist_unic — CTC: (a) versiunea 2 a implicitelor configurației Transgaz v1 + (b) unicitatea checklist-ului în BD.
--   Deciziile owner-ului (05.12.2026, răspunsurile la întrebările §6.4 din docs/ctc/S0_SCHELET_CARTE.md):
--   (a) 1 + 2: locul_probelor = intercalate; cuplari_dupa_proba_finala = da; inchidere_dupa_proba_finala = da. 3–7: rămân „necunoscut” în implicite
--       (diferă de la un proiect la altul; CTC le alege pe fiecare carte). 8: cărțile existente nu se mută singure (D15). 9: cartea fără proiect nu
--       primește configurația / regulile la creare (neschimbat). Decizia „pentru toate cărțile” = VERSIUNE NOUĂ a implicitelor profilului (20270204b, (2)):
--       ctc_config_implicite primește coloana `versiune` (PK → (profil_versiune_id, versiune)); rândul v1 rămâne NEATINS (istoric), rândul v2 e adăugat;
--       implicitele ACTIVE ale unei versiuni de profil = ULTIMA versiune (vederea v_ctc_config_implicite_active, security_invoker; L19: o singură definiție
--       pentru RPC și ecran). Tabelul rămâne „scriere doar prin migrare” (UPDATE / DELETE / TRUNCATE refuzate; nicio scriere UPDATE / DELETE aici:
--       doar ALTER TABLE + INSERT). fn_ctc_carte_creeaza (20270204b) citește implicitele prin vedere; motivul configurației = „implicitele profilului <cod>
--       v<n> (implicite v<k>)”, răspunsul primește `implicite_versiune`; regulile PVLA (S4a, neversionate) neschimbate; corpul 20270204b VERBATIM în afara
--       blocurilor marcate „>>> 20270206a”.
--   (b) 10, varianta A: index UNIC parțial pe ctc_documente_carte (carte_id, template_pozitie_id, tronson) NULLS NOT DISTINCT WHERE template_pozitie_id
--       IS NOT NULL (L16: cheia canonică poziție-template + unitate, NULL = poziție generală) + PREFLIGHT pe dublurile EXISTENTE: dacă există, migrarea
--       refuză fail-closed cu numărul lor și primele grupuri (nu le șterge: decizia omului, pe preview-ul §2) + RPC-ul de completare
--       fn_ctc_checklist_completeaza(carte, poziții) cu ON CONFLICT DO NOTHING pe indexul parțial (PostgREST nu îl poate ținti): rândurile cerute de ecran
--       (poziția din template + unitatea + ordinea; clonarea rămâne O definiție, în client — ctcUtil.clonarePozitii), serverul VALIDEAZĂ (poziția e a
--       template-ului cărții, unitatea e a cărții, nerepetabilă = fără unitate, fără dubluri în cerere) și COPIAZĂ conținutul din template (categorie,
--       denumire, obligatoriu), nu din cerere. Idempotent prin construcție (retry = 0 inserate); fără cheie de intenție: nu e cantitate / bani / mail (L04),
--       iar rezultatul e determinat de stare (reuniune de mulțimi). Dreptul = EXACT regula politicii de INSERT pe ctc_documente_carte (20260930h: owner sau
--       steagul can_access_ctc = fn_ctc_carte_creare_drept, aceeași expresie ca ctc_carti_insert — paritatea e verificată în $pre$ pe deparsare) + accesul la
--       proiectul cărții (fn_executie_proiect_permis(proiect, false); fără proiect = doar conturile nerestrânse, convenția 20270130b). Refuz generic 42501,
--       fără oracol (carte inexistentă = carte nepermisă). Tiparul PRE → ÎNCADRARE → FINAL → handler (20270130b / 20270204b).
--   Lock-uri (L01 / L06): RPC-ul = cartea FOR NO KEY UPDATE (părintele, ÎNTÂI; NO KEY, ca verificarea FK — KEY SHARE — a unei inserări directe concurente să
--     nu aștepte cartea cât RPC-ul așteaptă intrarea ei din index: ciclul din review r1) → pozițiile SURSĂ ale template-ului FOR SHARE, ORDER BY id (editarea /
--     mutarea / ștergerea lor e blocată de la validare până după copiere) → INSERT ctc_documente_carte (indexul unic poate aștepta o inserare necomisă a aceleiași
--     poziții, care nu mai așteaptă nimic de la noi). Aceeași ordine ca fn_ctc_config_noua (cartea întâi): fără ciclu.
--     Migrarea: 2 LOCK-uri statice NOWAIT — ACCESS EXCLUSIVE pe ctc_config_implicite (ALTER TABLE: coloana + PK; 1 rând), SHARE ROW EXCLUSIVE pe
--     ctc_documente_carte (CREATE INDEX cere SHARE; preflight-ul pe dubluri sub lock, L14); ocupat = 55P03, nimic schimbat. Plafonul standard 5000.
-- Date: niciun rând existent nu e modificat sau șters: ctc_config_implicite v1 rămâne (primește versiune = 1 prin DEFAULT la ADD COLUMN, apoi DEFAULT-ul
--   scos), v2 e adăugat; ctc_documente_carte doar indexată (preflight: zero dubluri); cărțile / configurațiile / regulile / cheile de intenție NEATINSE.
-- IZO_PORTI: neatins — obiectele atinse sunt ctc_config_implicite / v_ctc_config_implicite_active / fn_ctc_carte_creeaza / fn_ctc_checklist_completeaza /
--   indexul pe ctc_documente_carte; nimic izo_* / executie_* / storage; nicio funcție nu are SQL dinamic.
-- Ordinea livrării: 20270204b (aplicată) → ACEASTĂ migrare → PR-ul de ecran #1285 (completarea checklist-ului prin RPC; implicitele citite din vedere).
--   Ecranul înaintea BD-ului: PGRST202 pe RPC / 42P01 pe vedere → ecranul nu scrie nimic și spune „încă neactiv”. Față de 20270205a (S4b, #1286):
--   ambele cer lista EXACTĂ a funcțiilor fn_ctc_ → a doua aplicată trebuie să cunoască funcțiile primei (ordinea = decizia coordonatorului).
-- Revenire: supabase/revenire/20270206a_ctc_implicite_v2_checklist_unic_ROLLBACK.sql (corpul 20270204b al RPC-ului VERBATIM; refuză cu alte versiuni
--   de implicite decât v1 + v2 sau cu structura schimbată).
DO $pre$
DECLARE v_plafon text; r record; v_tip text; v_necunoscute text; v_col text; v_cst text; v_idx text;
  -- funcțiile fn_ctc_ existente, EXACT după nume: cele 116 de după 20270201a + cele 5 ale 20270204b = 121 (aceeași listă în $post$ și în revenire)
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
                                     'fn_ctc_carte_citire', 'fn_ctc_doc_sursa_garda_final',
                                     'fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza'];
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270206a_ctc_implicite_v2_checklist_unic:' || txid_current() THEN
    RAISE EXCEPTION '20270206a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270206a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270206a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270206a: cere PostgreSQL 17 (plafonul tranzactiei, NULLS NOT DISTINCT)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270206a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270122a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270206a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('auth.uid()') IS NULL THEN RAISE EXCEPTION '20270206a: auth.uid() lipseste'; END IF;
  IF to_regclass('public.ctc_carti') IS NULL OR to_regclass('public.ctc_templates') IS NULL OR to_regclass('public.ctc_template_pozitii') IS NULL
     OR to_regclass('public.ctc_documente_carte') IS NULL OR to_regclass('public.ctc_profiluri') IS NULL OR to_regclass('public.ctc_profil_versiuni') IS NULL
     OR to_regclass('public.ctc_config_implicite') IS NULL OR to_regclass('public.ctc_carte_intentii') IS NULL OR to_regclass('public.ctc_carte_configuratii') IS NULL
     OR to_regclass('public.ctc_pvla_reguli') IS NULL OR to_regclass('public.executie_proiecte') IS NULL OR to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION '20270206a: lipsesc tabelele cerute (F1 / S0a / 20270204b / executie_proiecte / profiles): 20270204b nu e aplicata; nimic schimbat';
  END IF;
  -- obiectele noi nu există (reaplicare = refuz), după nume / prefix, oricare semnătură
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
              AND (c.relname LIKE 'v\_ctc\_config\_implicite%' OR c.relname = 'ctc_documente_carte_template_unitate_uq'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_checklist%')
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ctc_config_implicite'::regclass AND a.attname = 'versiune' AND NOT a.attisdropped)
     OR EXISTS (SELECT 1 FROM pg_type t WHERE t.typnamespace = 'public'::regnamespace AND t.typname LIKE 'v\_ctc\_config\_implicite%') THEN
    RAISE EXCEPTION '20270206a: obiectele exista deja (reaplicare)';
  END IF;
  -- în afara celor 121 (după nume), nicio altă fn_ctc_%
  SELECT string_agg(p.proname::text, ', ' ORDER BY p.proname::text) INTO v_necunoscute FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_necunoscute IS NOT NULL THEN
    RAISE EXCEPTION '20270206a: functii fn_ctc_ necunoscute (in afara celor 121 de dupa 20270204b): %; nimic schimbat', v_necunoscute;
  END IF;
  -- funcțiile chemate / înlocuite, cu corpurile LIVRATE (md5 pe prosrc fără CR, limbaj, volatilitate, DEFINER, calea, proprietarul, EXECUTE):
  -- cele 14 cerute de 20270204b (S0a, 20270130b, S4a, 20270201a, 20261209a) + cele 5 ale 20270204b (fn_ctc_carte_creeaza = corpul ÎNLOCUIT aici)
  -- >>> AMPRENTE DEPENDINTE (verificate de scripts/pglite/test_ctc_implicite_v2_local.mjs pe lanțul real)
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
          ('public.fn_ctc_pvla_reguli_noua(uuid, bigint, integer, jsonb, text)', '58c53909ad51ad844f23db0d2860ca56', 'plpgsql', 'v', true, true),
          ('public.fn_ctc_carte_creare_drept()', 'da8ca3293cbedc6bddf16376efff0221', 'sql', 's', true, true),
          ('public.fn_ctc_implicite_refuz()', 'e70d75c61881b8afb75f798c64b7bbc5', 'plpgsql', 'v', false, false),
          ('public.fn_ctc_carte_intentie_garda()', 'd3c23694f74aabb9c687eb21bb7f9a63', 'plpgsql', 'v', false, false),
          ('public.fn_ctc_carte_intentie(uuid, text, text)', '00350e88771c0fe24f8a76a1ee985b7a', 'plpgsql', 'v', true, false),
          ('public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[])', 'b0f089e2cce499439a064635ffb5fb68', 'plpgsql', 'v', true, true)
        -- <<< AMPRENTE DEPENDINTE
        ) a(semnatura, amprenta, limbaj, vol, definer, exec_auth)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM a.limbaj
           OR p.provolatile::text IS DISTINCT FROM a.vol OR p.prosecdef IS DISTINCT FROM a.definer
           OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp'] OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.exec_auth
           OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270206a: functiile chemate / inlocuite (S0a / 20270130b / S4a / 20270201a / fn_executie_proiect_permis / 20270204b) lipsesc sau nu au amprentele livrate; nimic schimbat';
  END IF;
  -- fiecare din cele 5 funcții 20270204b are o singură supraîncărcare (CREATE OR REPLACE țintește exact semnătura de mai sus)
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza']) x
              WHERE (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = x) <> 1) THEN
    RAISE EXCEPTION '20270206a: functiile 20270204b au supraincarcari; nimic schimbat';
  END IF;
  -- coloanele citite / scrise (tabelele vechi sunt create direct în producție: se verifică, nu se presupun)
  FOR r IN SELECT * FROM (VALUES
      ('ctc_carti', 'id', 'bigint'), ('ctc_carti', 'proiect_id', 'bigint'), ('ctc_carti', 'template_id', 'bigint'), ('ctc_carti', 'tronsoane', 'ARRAY'),
      ('ctc_documente_carte', 'id', 'bigint'), ('ctc_documente_carte', 'carte_id', 'bigint'), ('ctc_documente_carte', 'template_pozitie_id', 'bigint'),
      ('ctc_documente_carte', 'tronson', 'text'), ('ctc_documente_carte', 'categorie', 'text'), ('ctc_documente_carte', 'denumire_document', 'text'),
      ('ctc_documente_carte', 'ordine', 'integer'), ('ctc_documente_carte', 'obligatoriu', 'boolean'), ('ctc_documente_carte', 'status', 'text'),
      ('ctc_documente_carte', 'sursa', 'text'), ('ctc_documente_carte', 'fisier_bucket', 'text'), ('ctc_documente_carte', 'nr_pozitie', 'integer'),
      ('ctc_template_pozitii', 'id', 'bigint'), ('ctc_template_pozitii', 'template_id', 'bigint'), ('ctc_template_pozitii', 'categorie', 'text'),
      ('ctc_template_pozitii', 'denumire_document', 'text'), ('ctc_template_pozitii', 'ordine', 'integer'), ('ctc_template_pozitii', 'obligatoriu', 'boolean'),
      ('ctc_template_pozitii', 'repetabil', 'boolean'),
      ('ctc_profiluri', 'cod', 'text'), ('ctc_profil_versiuni', 'id', 'bigint'), ('ctc_profil_versiuni', 'versiune', 'integer'), ('ctc_profil_versiuni', 'stare', 'text')
    ) v(t, c, tipuri) LOOP
    SELECT data_type INTO v_tip FROM information_schema.columns WHERE table_schema = 'public' AND table_name = r.t AND column_name = r.c;
    IF v_tip IS NULL OR NOT (v_tip = ANY (string_to_array(r.tipuri, '|'))) THEN
      RAISE EXCEPTION '20270206a: coloana %.% lipseste sau are alt tip (%; asteptat %)', r.t, r.c, coalesce(v_tip, 'lipsa'), r.tipuri;
    END IF;
  END LOOP;
  -- ctc_documente_carte: status / sursa / fisier_bucket cu DEFAULT (RPC-ul scrie doar coloanele cerute; restul vine din DEFAULT-urile 20260930h)
  IF (SELECT count(*) FROM pg_attribute a JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = 'public.ctc_documente_carte'::regclass AND a.attname IN ('status', 'sursa', 'fisier_bucket', 'obligatoriu')) <> 4 THEN
    RAISE EXCEPTION '20270206a: ctc_documente_carte nu are DEFAULT pe status / sursa / fisier_bucket / obligatoriu; nimic schimbat';
  END IF;
  -- structura EXACTĂ a tabelelor 20270204b (= blocul STRUCTURA din revenirea 20270204b; o altă structură = altă migrare între timp → refuz)
  FOR r IN SELECT * FROM (VALUES
      -- >>> STRUCTURA 20270204b (copiata din supabase/revenire/20270204b_ctc_implicite_profil_carte_ROLLBACK.sql; verificata de proba PGlite)
      ('ctc_carte_intentii', 'cheie:uuid:true:-,operatie:text:true:-,amprenta:text:true:-,rezultat:jsonb:false:-,creat_de:uuid:true:-,creat_la:timestamp with time zone:true:now()', 'ctc_carte_intentii_amprenta_ck:c,ctc_carte_intentii_operatie_ck:c,ctc_carte_intentii_pkey:p,ctc_carte_intentii_rezultat_ck:c', 'ctc_carte_intentii_pkey'),
      ('ctc_config_implicite', 'profil_versiune_id:bigint:true:-,numerotare:jsonb:true:-,plansa_pvla:text:true:-,forma_tabel_sudura:text:true:-,locul_probelor:text:true:-,cuplari_dupa_proba_finala:text:true:-,inchidere_dupa_proba_finala:text:true:-,locul_etalonarilor:text:true:-,isc_pe_fd:text:true:-,informare_autoritati:text:true:-,pachet_proba:text:true:-,pachet_lansare:text:true:-,volume:text[]:true:-,sursa:text:true:-', 'ctc_config_implicite_cuplari_ck:c,ctc_config_implicite_etalonari_ck:c,ctc_config_implicite_forma_ck:c,ctc_config_implicite_inchidere_ck:c,ctc_config_implicite_informare_ck:c,ctc_config_implicite_isc_ck:c,ctc_config_implicite_numerotare_ck:c,ctc_config_implicite_pachet_lansare_ck:c,ctc_config_implicite_pachet_proba_ck:c,ctc_config_implicite_pkey:p,ctc_config_implicite_plansa_ck:c,ctc_config_implicite_probe_ck:c,ctc_config_implicite_profil_versiune_id_fkey:f,ctc_config_implicite_sursa_ck:c,ctc_config_implicite_volume_ck:c', 'ctc_config_implicite_pkey')
      -- <<< STRUCTURA 20270204b
    ) v(t, coloane, constrangeri, indexuri) LOOP
    SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY a.attnum)
      INTO v_col FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = to_regclass('public.' || r.t) AND a.attnum > 0 AND NOT a.attisdropped;
    SELECT string_agg(k.conname || ':' || k.contype::text, ',' ORDER BY k.conname COLLATE "C") INTO v_cst FROM pg_constraint k WHERE k.conrelid = to_regclass('public.' || r.t) AND k.contype <> 'n';
    SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") INTO v_idx FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = r.t;
    IF v_col IS DISTINCT FROM r.coloane OR v_cst IS DISTINCT FROM r.constrangeri OR v_idx IS DISTINCT FROM r.indexuri THEN
      RAISE EXCEPTION '20270206a: structura tabelului % nu e cea livrata de 20270204b (coloane / constrangeri / indexuri); nimic schimbat', r.t;
    END IF;
  END LOOP;
  -- trigger-ele 20270204b EXACTE (implicitele: refuz UPDATE / DELETE / TRUNCATE; jurnalul: garda + refuzuri) și RLS / politicile lor
  IF (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text || ':' || tg.tgdeferrable::text || ':' || (tg.tgqual IS NULL)::text || ':' || tg.tgnargs,
                        ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg
        WHERE NOT tg.tgisinternal AND tg.tgrelid IN ('public.ctc_config_implicite'::regclass, 'public.ctc_carte_intentii'::regclass))
     IS DISTINCT FROM 'trg_ctc_carte_intentii_fara_stergere:fn_ctc_implicite_refuz():11:O:false:true:0,trg_ctc_carte_intentii_fara_truncate:fn_ctc_implicite_refuz():34:O:false:true:0,trg_ctc_carte_intentii_garda:fn_ctc_carte_intentie_garda():23:O:false:true:0,trg_ctc_config_implicite_fara_modificare:fn_ctc_implicite_refuz():27:O:false:true:0,trg_ctc_config_implicite_fara_truncate:fn_ctc_implicite_refuz():34:O:false:true:0'
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.ctc_config_implicite'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity AND pg_get_userbyid(c.relowner) = 'postgres')
     OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'public.ctc_config_implicite'::regclass) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'public.ctc_config_implicite'::regclass AND p.polname = 'ctc_config_implicite_select' AND p.polcmd::text = 'r'
                      AND p.polpermissive AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL AND pg_get_expr(p.polqual, p.polrelid) = 'fn_ctc_drept(false)')
     OR has_table_privilege('authenticated', 'public.ctc_config_implicite', 'INSERT') OR has_table_privilege('authenticated', 'public.ctc_config_implicite', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.ctc_config_implicite', 'DELETE') OR has_table_privilege('anon', 'public.ctc_config_implicite', 'SELECT')
     OR has_table_privilege('service_role', 'public.ctc_config_implicite', 'SELECT') OR NOT has_table_privilege('authenticated', 'public.ctc_config_implicite', 'SELECT') THEN
    RAISE EXCEPTION '20270206a: trigger-ele / RLS / politica / drepturile tabelelor 20270204b nu sunt cele livrate; nimic schimbat';
  END IF;
  -- ctc_documente_carte: indexurile de azi EXACT (20260930h + 20270123a), trigger-ele de azi EXACT (20260930h + 20270123a + 20270201a), politicile de azi
  -- (deparsarea EXACTĂ, calculată pe scheletul VERBATIM de proba PGlite) și PARITATEA regulii: WITH CHECK-ul politicii de INSERT pe checklist = WITH
  -- CHECK-ul politicii de INSERT pe ctc_carti (= fn_ctc_carte_creare_drept, 20270204b): dreptul RPC-ului de completare e scris pe ea
  IF (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'ctc_documente_carte')
     IS DISTINCT FROM 'ctc_documente_carte_carte_idx,ctc_documente_carte_cfd_idx,ctc_documente_carte_pkey,ctc_documente_carte_referinta_idx,ctc_documente_carte_tronson_idx' THEN
    RAISE EXCEPTION '20270206a: indexurile ctc_documente_carte nu sunt cele de azi (pkey, carte_idx, tronson_idx, cfd_idx, referinta_idx); nimic schimbat';
  END IF;
  IF (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text || ':' || tg.tgdeferrable::text
                        || ':' || coalesce(tg.tgoldtable, '-') || ':' || coalesce(tg.tgnewtable, '-') || ':' || tg.tgnargs || ':' || (tg.tgqual IS NULL)::text,
                        ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_documente_carte'::regclass AND NOT tg.tgisinternal)
     IS DISTINCT FROM 'ctc_documente_carte_updated_at:set_updated_at():19:O:false:-:-:0:true,trg_ctc_doc_sursa_garda:fn_ctc_doc_sursa_garda():31:O:false:-:-:0:true,trg_ctc_doc_sursa_garda_final_del:fn_ctc_doc_sursa_garda_final():8:O:false:vechi:-:0:true,trg_ctc_doc_sursa_garda_final_ins:fn_ctc_doc_sursa_garda_final():4:O:false:-:noi:0:true,trg_ctc_doc_sursa_garda_final_upd:fn_ctc_doc_sursa_garda_final():16:O:false:vechi:noi:0:true' THEN
    RAISE EXCEPTION '20270206a: trigger-ele ctc_documente_carte nu sunt cele de azi (20260930h + 20270123a + 20270201a); nimic schimbat';
  END IF;
  IF (SELECT md5(string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'),
                            E'\n' ORDER BY p.polname COLLATE "C"))
        FROM pg_policy p WHERE p.polrelid = 'public.ctc_documente_carte'::regclass)
     IS DISTINCT FROM 'b46afeb8e4d289bfb33584f8e76008af'  -- POLITICI_DOC_MD5
     OR (SELECT md5(string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'),
                            E'\n' ORDER BY p.polname COLLATE "C"))
        FROM pg_policy p WHERE p.polrelid = 'public.ctc_carti'::regclass)
     IS DISTINCT FROM 'ad820016d2ec4b642f963ee8ef6a34cc'  -- POLITICI_CARTI_MD5 (20270204b)
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.ctc_documente_carte'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity)
     OR (SELECT pg_get_expr(p.polwithcheck, p.polrelid) FROM pg_policy p WHERE p.polrelid = 'public.ctc_documente_carte'::regclass AND p.polname = 'ctc_documente_carte_insert' AND p.polcmd::text = 'a')
        IS DISTINCT FROM (SELECT pg_get_expr(p.polwithcheck, p.polrelid) FROM pg_policy p WHERE p.polrelid = 'public.ctc_carti'::regclass AND p.polname = 'ctc_carti_insert' AND p.polcmd::text = 'a') THEN
    RAISE EXCEPTION '20270206a: politicile / RLS ctc_documente_carte sau ctc_carti nu sunt cele de azi, ori regula de INSERT pe checklist difera de cea pe ctc_carti (dreptul RPC-ului e scris pe ea); nimic schimbat';
  END IF;
  -- listele comune neschimbate (seed-ul v2 e scris pe ele): 10 setări, 8 tipuri de document, 7 politici, 4 volume; valorile decise există în liste
  IF (SELECT count(*) FROM jsonb_object_keys(public.fn_ctc_config_optiuni() -> 'setari')) <> 10
     OR jsonb_array_length(public.fn_ctc_config_optiuni() -> 'numerotare' -> 'tipuri') <> 8
     OR jsonb_array_length(public.fn_ctc_config_optiuni() -> 'numerotare' -> 'politici') <> 7
     OR jsonb_array_length(public.fn_ctc_config_optiuni() -> 'volume') <> 4
     OR NOT ('intercalate' = ANY (public.fn_ctc_config_valori('locul_probelor')))
     OR NOT ('da' = ANY (public.fn_ctc_config_valori('cuplari_dupa_proba_finala')))
     OR NOT ('da' = ANY (public.fn_ctc_config_valori('inchidere_dupa_proba_finala'))) THEN
    RAISE EXCEPTION '20270206a: listele comune (fn_ctc_config_optiuni) nu sunt cele pe care e scris seed-ul v2 (intercalate / da / da); nimic schimbat';
  END IF;
END $pre$;

-- ─── 0. Lock-urile, ÎNAINTEA verificărilor de stare (L14); statice, câte unul pe linie (verificarea de zi a runnerului le citește din text) ─────────
--     ACCESS EXCLUSIVE pe implicite (ALTER TABLE; 1 rând), SHARE ROW EXCLUSIVE pe checklist (CREATE INDEX + preflight-ul pe dubluri); ambele NOWAIT ──
LOCK TABLE public.ctc_config_implicite IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.ctc_documente_carte IN SHARE ROW EXCLUSIVE MODE NOWAIT;

-- ─── 1. Starea de dinainte, sub lock ──────────────────────────────────────────────────────────────────────────────────────────────────────
DO $stare$
DECLARE v_n bigint; v_lista text;
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270206a: tabelele tinta obtinute la % ms de la BEGIN (NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  -- profilul Transgaz v1 activ (seed-ul v2 se leagă de el)
  IF (SELECT count(*) FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1 AND v.stare = 'activa') <> 1 THEN
    RAISE EXCEPTION '20270206a: profilul transgaz v1 activ lipseste; nimic schimbat';
  END IF;
  -- implicitele = EXACT seed-ul 20270204b (un rând, transgaz v1, numerotarea S0-1 / S0-2, 10 × necunoscut, {conducta}, sursa): orice alt rând sau altă
  -- valoare = altă migrare între timp → refuz (aceeași verificare ca revenirea 20270204b)
  SELECT count(*) INTO v_n FROM public.ctc_config_implicite;
  IF v_n <> 1
     OR (SELECT count(*) FROM public.ctc_config_implicite i JOIN public.ctc_profil_versiuni v ON v.id = i.profil_versiune_id JOIN public.ctc_profiluri p ON p.id = v.profil_id
          WHERE p.cod = 'transgaz' AND v.versiune = 1
            AND i.numerotare = '{"pvv": "fara_numar", "pvla": "serie_comuna_proiect_volum", "pvrc": "serie_comuna_proiect_volum", "decizie": "dezactivat", "fd_proba": "registrul_constructorului", "pv_proba": "serie_comuna_proiect_volum", "buletin_vt": "numerotare_proprie", "tabel_sudura": "numerotare_proprie"}'::jsonb
            AND i.volume = ARRAY['conducta']::text[]
            AND (SELECT count(*) FROM unnest(ARRAY[i.plansa_pvla, i.forma_tabel_sudura, i.locul_probelor, i.cuplari_dupa_proba_finala, i.inchidere_dupa_proba_finala,
                                                   i.locul_etalonarilor, i.isc_pe_fd, i.informare_autoritati, i.pachet_proba, i.pachet_lansare]) s WHERE s = 'necunoscut') = 10
            AND i.sursa = 'Decizia owner-ului din 04.12.2026: numerotarea S0-1 / S0-2 (SPEC_CARTE_TEHNICA_TRONSOANE v1.3 D2) si volumul Conducta; celelalte setari nedecise (necunoscut) pana la raspunsul owner-ului') <> 1 THEN
    RAISE EXCEPTION '20270206a: implicitele nu sunt exact seed-ul 20270204b (% randuri); nimic schimbat', v_n;
  END IF;
  -- PREFLIGHT (L14 / L16): dublurile EXISTENTE pe cheia canonică (carte, poziție din template, unitate; NULL = poziție generală) — indexul unic n-ar putea
  -- fi creat; NU se șterg automat (sunt date ale cărților): migrarea refuză cu numărul lor și primele 20 de grupuri (id-uri), omul decide pe preview (§2)
  SELECT count(*), string_agg(format('carte %s / pozitie %s / unitate %s: id-urile %s', g.carte_id, g.template_pozitie_id, coalesce(g.tronson, '(generala)'), g.ids), '; ' ORDER BY g.carte_id, g.template_pozitie_id, g.tronson)
    INTO v_n, v_lista
    FROM (SELECT d.carte_id, d.template_pozitie_id, d.tronson, string_agg(d.id::text, ',' ORDER BY d.id) AS ids, row_number() OVER (ORDER BY d.carte_id, d.template_pozitie_id, d.tronson) AS rn
            FROM public.ctc_documente_carte d WHERE d.template_pozitie_id IS NOT NULL
           GROUP BY d.carte_id, d.template_pozitie_id, d.tronson HAVING count(*) > 1) g
   WHERE g.rn <= 20;
  IF v_n > 0 THEN
    RAISE EXCEPTION '20270206a: DUBLURI_CHECKLIST: % grupuri de pozitii dublate in ctc_documente_carte (aceeasi pozitie din template pe aceeasi unitate a unei carti); nu se sterg automat — se decid pe preview (supabase/tests/20270206a_ctc_implicite_v2_checklist_unic_preview.sql §2); primele: %; nimic schimbat',
      (SELECT count(*) FROM (SELECT 1 FROM public.ctc_documente_carte d WHERE d.template_pozitie_id IS NOT NULL GROUP BY d.carte_id, d.template_pozitie_id, d.tronson HAVING count(*) > 1) z), v_lista;
  END IF;
  -- datele existente (postcondiția: neatinse): checklist-ul (rândurile, complet), cărțile, configurațiile, regulile PVLA, cheile de intenție; politicile
  -- ctc_documente_carte / ctc_carti; rândul v1 al implicitelor (complet)
  PERFORM set_config('gazpet.impl2_date', (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(d)::text, '|' ORDER BY d.id), '')) FROM public.ctc_documente_carte d)
                                           || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(c)::text, '|' ORDER BY c.id), '')) FROM public.ctc_carti c)
                                           || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(k)::text, '|' ORDER BY k.id), '')) FROM public.ctc_carte_configuratii k)
                                           || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(g)::text, '|' ORDER BY g.id), '')) FROM public.ctc_pvla_reguli g)
                                           || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.cheie), '')) FROM public.ctc_carte_intentii x), true);
  PERFORM set_config('gazpet.impl2_politici', (SELECT md5(string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname COLLATE "C", p.polname COLLATE "C"))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE p.polrelid IN ('public.ctc_carti'::regclass, 'public.ctc_documente_carte'::regclass, 'public.ctc_config_implicite'::regclass)), true);
  PERFORM set_config('gazpet.impl2_v1', (SELECT to_jsonb(i)::text FROM public.ctc_config_implicite i), true);
  RAISE NOTICE '20270206a: randuri checklist existente (neatinse, doar indexate): %; carti existente (neatinse, D15): %', (SELECT count(*) FROM public.ctc_documente_carte), (SELECT count(*) FROM public.ctc_carti);
END $stare$;

-- ─── 2. Implicitele configurației, VERSIONATE: coloana `versiune` (v1 = rândul existent, prin DEFAULT la adăugare; DEFAULT-ul scos: versiunile se scriu
--     explicit), PK → (profil_versiune_id, versiune). Niciun UPDATE / DELETE (trigger-ele de refuz rămân neatinse). ─────────────────────────────────
ALTER TABLE public.ctc_config_implicite ADD COLUMN versiune integer NOT NULL DEFAULT 1 CONSTRAINT ctc_config_implicite_versiune_ck CHECK (versiune >= 1);
ALTER TABLE public.ctc_config_implicite ALTER COLUMN versiune DROP DEFAULT;
ALTER TABLE public.ctc_config_implicite DROP CONSTRAINT ctc_config_implicite_pkey;
ALTER TABLE public.ctc_config_implicite ADD CONSTRAINT ctc_config_implicite_pkey PRIMARY KEY (profil_versiune_id, versiune);
COMMENT ON COLUMN public.ctc_config_implicite.versiune IS '[CTC S0] Versiunea implicitelor pe versiunea de profil (1 = seed-ul 20270204b; o decizie nouă a owner-ului = rând nou, versiunea următoare, prin migrare; rândurile vechi rămân istoric). Activă = ultima (v_ctc_config_implicite_active). 20270206a.';

-- ─── 3. Implicitele ACTIVE = ultima versiune a fiecărei versiuni de profil: O definiție (L19) pentru RPC și ecran; security_invoker (politica tabelului) ──
CREATE VIEW public.v_ctc_config_implicite_active WITH (security_invoker = on) AS
  SELECT DISTINCT ON (i.profil_versiune_id) i.profil_versiune_id, i.numerotare, i.plansa_pvla, i.forma_tabel_sudura, i.locul_probelor, i.cuplari_dupa_proba_finala,
         i.inchidere_dupa_proba_finala, i.locul_etalonarilor, i.isc_pe_fd, i.informare_autoritati, i.pachet_proba, i.pachet_lansare, i.volume, i.sursa, i.versiune
    FROM public.ctc_config_implicite i
   ORDER BY i.profil_versiune_id, i.versiune DESC;
REVOKE ALL ON public.v_ctc_config_implicite_active FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.v_ctc_config_implicite_active TO authenticated;
COMMENT ON VIEW public.v_ctc_config_implicite_active IS '[CTC S0] Implicitele ACTIVE ale configurației pe versiune de profil = ultima versiune din ctc_config_implicite (security_invoker: citire = cine citește profilul). Singura definiție, folosită de fn_ctc_carte_creeaza și de ecran (Carte nouă, Schelet carte). 20270206a.';

-- ─── 4. Seed: versiunea 2 a implicitelor Transgaz v1 = v1 cu cele 3 decizii ale owner-ului din 05.12.2026; restul (3–7) rămâne necunoscut ─────────
INSERT INTO public.ctc_config_implicite (profil_versiune_id, versiune, numerotare, plansa_pvla, forma_tabel_sudura, locul_probelor, cuplari_dupa_proba_finala, inchidere_dupa_proba_finala,
                                         locul_etalonarilor, isc_pe_fd, informare_autoritati, pachet_proba, pachet_lansare, volume, sursa)
SELECT i.profil_versiune_id, 2, i.numerotare, i.plansa_pvla, i.forma_tabel_sudura, 'intercalate', 'da', 'da',
       i.locul_etalonarilor, i.isc_pe_fd, i.informare_autoritati, i.pachet_proba, i.pachet_lansare, i.volume,
       'Decizia owner-ului din 05.12.2026 (intrebarile 1 + 2): locul probelor = intercalate dupa unitatea probata; cuplarile si piesele de inchidere dupa proba finala = da; setarile 3-7 raman necunoscut (difera de la un proiect la altul, CTC le alege pe fiecare carte)'
  FROM public.ctc_config_implicite i JOIN public.ctc_profil_versiuni v ON v.id = i.profil_versiune_id JOIN public.ctc_profiluri p ON p.id = v.profil_id
 WHERE p.cod = 'transgaz' AND v.versiune = 1 AND v.stare = 'activa' AND i.versiune = 1;

-- ─── 5. fn_ctc_carte_creeaza (20270204b): corpul VERBATIM, cu DOUĂ blocuri marcate „>>> 20270206a”: implicitele citite prin vederea activă și motivul /
--     răspunsul cu versiunea implicitelor. Semnătura, drepturile, DEFINER, calea neschimbate. ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fn_ctc_carte_creeaza(p_cheie uuid, p_profil_versiune_id bigint, p_proiect_id bigint, p_contract_id bigint, p_template_id bigint,
                                             p_denumire_obiectiv text, p_beneficiar_nume text, p_numar_contract text, p_data_contract date,
                                             p_localitate text, p_judet text, p_tronsoane text[])
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez jsonb; v_c public.ctc_carti%ROWTYPE; v_k public.ctc_carte_configuratii%ROWTYPE; v_r public.ctc_pvla_reguli%ROWTYPE;
  v_impl public.ctc_config_implicite%ROWTYPE; v_ri public.ctc_pvla_reguli_implicite%ROWTYPE; v_profil text; v_pver integer; v_motiv text; v_con text;
  v_motiv_cfg text;  -- 20270206a: motivul configurației poartă și versiunea implicitelor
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
  -- >>> 20270206a: răspunsul declară și versiunea implicitelor aplicate (NULL fără configurație)
  v_rez := jsonb_build_object('carte_id', v_c.id, 'carte', to_jsonb(v_c), 'profil', NULL, 'configuratie_id', NULL, 'configuratie_versiune', NULL,
                              'reguli_id', NULL, 'reguli_versiune', NULL, 'motiv', NULL, 'configuratie_lipsa', NULL, 'reguli_lipsa', NULL, 'implicite_versiune', NULL);
  -- <<< 20270206a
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
    -- >>> 20270206a: implicitele ACTIVE (ultima versiune) ale versiunii de profil, prin vederea comună cu ecranul (L19); configurația poartă în motiv
    --     versiunea implicitelor („… (implicite v2)”); regulile PVLA (S4a, neversionate) păstrează motivul profilului
    SELECT i.* INTO v_impl FROM public.v_ctc_config_implicite_active i WHERE i.profil_versiune_id = p_profil_versiune_id;
    -- <<< 20270206a
    IF v_impl.profil_versiune_id IS NULL THEN
      -- profil fără implicite ale configurației = carte fără configurație (ca azi) și fără reguli (regulile cer configurația activă), nu eroare
      v_rez := v_rez || jsonb_build_object('configuratie_lipsa', 'profil_fara_implicite', 'reguli_lipsa', 'profil_fara_implicite');
    ELSE
      -- configurația v1 din implicitele profilului, prin RPC-ul S0a (validările, lock-urile, proveniența din auth.uid() = creatorul)
      -- >>> 20270206a
      v_motiv_cfg := format('%s (implicite v%s)', v_motiv, v_impl.versiune);
      v_k := public.fn_ctc_config_noua(v_c.id, p_profil_versiune_id,
               jsonb_build_object('plansa_pvla', v_impl.plansa_pvla, 'forma_tabel_sudura', v_impl.forma_tabel_sudura, 'locul_probelor', v_impl.locul_probelor,
                                  'cuplari_dupa_proba_finala', v_impl.cuplari_dupa_proba_finala, 'inchidere_dupa_proba_finala', v_impl.inchidere_dupa_proba_finala,
                                  'locul_etalonarilor', v_impl.locul_etalonarilor, 'isc_pe_fd', v_impl.isc_pe_fd, 'informare_autoritati', v_impl.informare_autoritati,
                                  'pachet_proba', v_impl.pachet_proba, 'pachet_lansare', v_impl.pachet_lansare,
                                  'numerotare', v_impl.numerotare, 'volume', to_jsonb(v_impl.volume)),
               v_motiv_cfg);
      v_rez := v_rez || jsonb_build_object('configuratie_id', v_k.id, 'configuratie_versiune', v_k.versiune, 'implicite_versiune', v_impl.versiune);
      -- <<< 20270206a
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
COMMENT ON FUNCTION public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[]) IS 'CTC: creează cartea tehnică (F1) și, pe un profil cu implicite, configurația v1 (fn_ctc_config_noua) și regulile PVLA v1 (fn_ctc_pvla_reguli_noua, doar cu proiect) din implicitele profilului, atomic, cu motivul „implicitele profilului <cod> v<n>” și autorul = creatorul. Cheie de intenție (retry = același rezultat, și după dezactivarea template-ului / retragerea profilului; altă cerere = CT409). Fără profil / fără implicite / fără proiect = carte fără configurație și fără reguli (motivele în răspuns). Dreptul = politica de INSERT ctc_carti + accesul la proiect (+ scrierea CTC cu profil); refuz generic 42501. Întoarce jsonb (carte, configuratie_id, reguli_id, motiv, lipsuri). 20270204b. Implicitele active = ultima versiune (v_ctc_config_implicite_active); motivul configurației poartă versiunea implicitelor („… (implicite v<k>)”), răspunsul are implicite_versiune. 20270206a.';

-- ─── 6. Unicitatea checklist-ului (L16): cheia canonică (carte, poziția din template, unitatea; NULL = poziție generală, deci NULLS NOT DISTINCT),
--     doar pe rândurile clonate din template (pozițiile adăugate de mână, fără template_pozitie_id, nu intră). Preflight-ul de mai sus garantează zero dubluri. ──
CREATE UNIQUE INDEX ctc_documente_carte_template_unitate_uq ON public.ctc_documente_carte (carte_id, template_pozitie_id, tronson) NULLS NOT DISTINCT WHERE template_pozitie_id IS NOT NULL;
COMMENT ON INDEX public.ctc_documente_carte_template_unitate_uq IS '[CTC] O singură poziție din template pe (carte, poziție, unitate); NULL = poziția generală. Garanția pe server a completării checklist-ului (fn_ctc_checklist_completeaza, ON CONFLICT DO NOTHING). 20270206a.';

-- ─── 7. RPC-ul de completare a checklist-ului (SECURITY DEFINER, proprietar postgres). Ordinea lock-urilor (L06): cartea FOR NO KEY UPDATE (părintele, întâi;
--     aceeași ordine ca fn_ctc_config_noua) → pozițiile sursă ale template-ului FOR SHARE (ORDER BY id) → INSERT ctc_documente_carte (indexul unic). PRE → ÎNCADRARE →
--     FINAL → handler (20270130b / 20270204b). Idempotent prin construcție: ON CONFLICT DO NOTHING pe indexul parțial; retry = 0 inserate. ──────────
CREATE FUNCTION public.fn_ctc_checklist_completeaza(p_carte_id bigint, p_pozitii jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_c public.ctc_carti%ROWTYPE; v_n integer := 0; v_ids bigint[]; v_dupa integer; v_el jsonb; v_i integer := 0; r record;
  m_generic constant text := 'ctc: completarea checklist-ului cere accesul la modulul CTC (cărțile tehnice) și la proiectul cărții';
BEGIN
  -- PRE: dreptul de a scrie checklist-ul = ACEEAȘI regulă ca politica de INSERT pe ctc_documente_carte (20260930h: owner sau steagul can_access_ctc =
  -- fn_ctc_carte_creare_drept) + accesul la proiectul cărții în Execuție (fără proiect = doar conturile nerestrânse) — ÎNAINTEA oricărui răspuns
  -- diferențiat; carte inexistentă = același refuz generic (fără oracol pe carte / proiect)
  IF NOT public.fn_ctc_carte_creare_drept() THEN
    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
  END IF;
  SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = p_carte_id;
  IF v_c.id IS NULL OR NOT coalesce(public.fn_executie_proiect_permis(v_c.proiect_id, false), false) THEN
    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
  END IF;
  -- >>> ÎNCADRARE fn_ctc_checklist_completeaza: de aici până la rezultat, ORICE eroare — validări, lock, FK, index — trece prin handlerul de la final
  BEGIN
  -- validările FORMEI cererii (deterministe): o listă de cel mult 5000 de obiecte {template_pozitie_id: întreg, tronson: text sau null, ordine: întreg ≥ 0},
  -- cu EXACT aceste chei (conținutul — categorie, denumire, obligatoriu — nu se primește din client, vine din template), fără dubluri pe (poziție, unitate)
  IF p_pozitii IS NULL OR jsonb_typeof(p_pozitii) <> 'array' OR jsonb_array_length(p_pozitii) > 5000 THEN
    RAISE EXCEPTION 'ctc: pozițiile de completat = o listă de cel mult 5000 de obiecte (poziția din template, unitatea, ordinea)' USING ERRCODE = '22023';
  END IF;
  FOR v_el IN SELECT x FROM jsonb_array_elements(p_pozitii) x LOOP
    v_i := v_i + 1;
    IF jsonb_typeof(v_el) <> 'object' OR NOT (v_el ? 'template_pozitie_id') OR NOT (v_el ? 'tronson') OR NOT (v_el ? 'ordine')
       OR (SELECT count(*) FROM jsonb_object_keys(v_el)) <> 3
       OR jsonb_typeof(v_el -> 'template_pozitie_id') <> 'number' OR (v_el ->> 'template_pozitie_id') !~ '^[1-9][0-9]{0,17}$'
       OR jsonb_typeof(v_el -> 'tronson') NOT IN ('null', 'string')
       OR (jsonb_typeof(v_el -> 'tronson') = 'string' AND ((v_el ->> 'tronson') = '' OR length(v_el ->> 'tronson') > 100 OR (v_el ->> 'tronson') ~ '[[:cntrl:]]'))
       OR jsonb_typeof(v_el -> 'ordine') <> 'number' OR (v_el ->> 'ordine') !~ '^[0-9]{1,9}$' THEN
      RAISE EXCEPTION 'ctc: poziția % din cerere nu are forma cerută (exact cheile template_pozitie_id întreg, tronson text sau null, ordine întreg 0..999999999)', v_i USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM jsonb_array_elements(p_pozitii) x) <> (SELECT count(DISTINCT (x ->> 'template_pozitie_id') || '|' || coalesce(x ->> 'tronson', '')) FROM jsonb_array_elements(p_pozitii) x) THEN
    RAISE EXCEPTION 'ctc: cererea are aceeași poziție din template pe aceeași unitate de două ori' USING ERRCODE = '22023';
  END IF;
  -- lock-ul părintelui (L01): cartea FOR NO KEY UPDATE (serializează completările între ele, dar LASĂ verificarea FK — KEY SHARE — a unei inserări directe
  -- concurente: cu FOR UPDATE, o inserare directă a aceleiași poziții ar ține intrarea din index și ar aștepta cartea, iar RPC-ul ar aștepta intrarea → ciclu;
  -- Jakarinos r1 P1-2), apoi starea ei (template-ul, unitățile) și pozițiile cerute
  SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = p_carte_id FOR NO KEY UPDATE;
  IF v_c.id IS NULL THEN
    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
  END IF;
  IF v_c.template_id IS NULL THEN
    RAISE EXCEPTION 'ctc: cartea nu are template (checklist-ul se completează doar din template)' USING ERRCODE = '22023';
  END IF;
  -- pozițiile SURSĂ ale template-ului, blocate FOR SHARE (ORDER BY id, L06) ÎNAINTEA validării și ținute până după copiere: o editare / mutare pe alt
  -- template / ștergere concurentă a unei poziții (UPDATE / DELETE direct, permise de politici) nu mai poate intra între validare și INSERT (Jakarinos r1 P1-1;
  -- L03: sursa derivării nu se schimbă sub noi); o poziție ștearsă înaintea lock-ului nu e găsită mai jos → 22023
  PERFORM 1 FROM public.ctc_template_pozitii t WHERE t.id IN (SELECT (x ->> 'template_pozitie_id')::bigint FROM jsonb_array_elements(p_pozitii) x) ORDER BY t.id FOR SHARE;
  -- fiecare poziție cerută: a template-ului cărții; unitatea = una din unitățile cărții (sau niciuna); o poziție nerepetabilă nu are unitate
  FOR r IN SELECT x.template_pozitie_id, x.tronson, t.id AS t_id, t.repetabil
             FROM jsonb_to_recordset(p_pozitii) AS x(template_pozitie_id bigint, tronson text, ordine integer)
             LEFT JOIN public.ctc_template_pozitii t ON t.id = x.template_pozitie_id AND t.template_id = v_c.template_id LOOP
    IF r.t_id IS NULL THEN
      RAISE EXCEPTION 'ctc: poziția % nu e a template-ului cărții', r.template_pozitie_id USING ERRCODE = '22023';
    END IF;
    IF r.tronson IS NOT NULL AND NOT (r.tronson = ANY (coalesce(v_c.tronsoane, '{}'::text[]))) THEN
      RAISE EXCEPTION 'ctc: unitatea „%” nu e a cărții (tronsoanele / probele cărții se adaugă întâi)', r.tronson USING ERRCODE = '22023';
    END IF;
    IF NOT r.repetabil AND r.tronson IS NOT NULL THEN
      RAISE EXCEPTION 'ctc: poziția % nu se repetă pe unități (fără tronson / probă)', r.template_pozitie_id USING ERRCODE = '22023';
    END IF;
  END LOOP;
  -- inserarea: conținutul din TEMPLATE (categorie, denumire, obligatoriu), nu din cerere; status = lipsa (DEFAULT-urile 20260930h pentru sursă / bucket);
  -- dublurile (rânduri deja existente, inclusiv necomise de altă sesiune, care sunt așteptate) = ON CONFLICT DO NOTHING pe indexul unic parțial (L16)
  WITH cer AS (SELECT x.template_pozitie_id, x.tronson, x.ordine FROM jsonb_to_recordset(p_pozitii) AS x(template_pozitie_id bigint, tronson text, ordine integer)),
       ins AS (INSERT INTO public.ctc_documente_carte (carte_id, template_pozitie_id, tronson, categorie, denumire_document, ordine, obligatoriu, status)
               SELECT v_c.id, t.id, x.tronson, t.categorie, t.denumire_document, x.ordine, t.obligatoriu, 'lipsa'
                 FROM cer x JOIN public.ctc_template_pozitii t ON t.id = x.template_pozitie_id
                ORDER BY x.ordine, t.id
               ON CONFLICT (carte_id, template_pozitie_id, tronson) WHERE template_pozitie_id IS NOT NULL DO NOTHING
               RETURNING id)
  SELECT count(*)::integer, array_agg(id ORDER BY id) INTO v_n, v_ids FROM ins;
  -- L12: nimic nu dispare tăcit — FIECARE poziție cerută există acum pe carte (inserată aici sau deja prezentă); altfel eroare, nu succes parțial
  IF (SELECT count(*) FROM jsonb_to_recordset(p_pozitii) AS x(template_pozitie_id bigint, tronson text, ordine integer)
       WHERE EXISTS (SELECT 1 FROM public.ctc_documente_carte d WHERE d.carte_id = v_c.id AND d.template_pozitie_id = x.template_pozitie_id AND d.tronson IS NOT DISTINCT FROM x.tronson))
     <> jsonb_array_length(p_pozitii) THEN
    RAISE EXCEPTION 'ctc: completarea checklist-ului nu a putut scrie toate pozițiile cerute (nimic păstrat)' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*)::integer INTO v_dupa FROM public.ctc_documente_carte d WHERE d.carte_id = v_c.id AND d.template_pozitie_id IS NOT NULL;
  -- FINAL: înaintea rezultatului, după toate lock-urile și scrierile, dreptul și accesul la proiectul EFECTIV al cărții REVERIFICATE (retrase în timpul
  -- cererii = 42501, totul anulat)
  IF NOT coalesce(public.fn_ctc_carte_creare_drept(), false) OR NOT coalesce(public.fn_executie_proiect_permis(v_c.proiect_id, false), false) THEN
    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('carte_id', v_c.id, 'cerute', jsonb_array_length(p_pozitii), 'inserate', v_n, 'existente_template', v_dupa, 'ids', to_jsonb(coalesce(v_ids, '{}'::bigint[])));
  -- ÎNCADRARE fn_ctc_checklist_completeaza, handlerul: o eroare de după verificarea de la început se întoarce doar dacă dreptul și accesul la proiectul
  --     cărții sunt ÎNCĂ valabile în momentul erorii; altfel 42501 generic (scrierile blocului sunt deja anulate)
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_creare_drept(), false) OR NOT coalesce(public.fn_executie_proiect_permis(v_c.proiect_id, false), false) THEN
      RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_checklist_completeaza
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_checklist_completeaza(bigint, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_checklist_completeaza(bigint, jsonb) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_checklist_completeaza(bigint, jsonb) IS 'CTC: completează checklist-ul unei cărți cu pozițiile din template cerute de ecran ([{template_pozitie_id, tronson, ordine}]; clonarea rămâne definită în client, ctcUtil.clonarePozitii): validează (poziția e a template-ului cărții, unitatea e a cărții, nerepetabilă = fără unitate, fără dubluri în cerere), copiază conținutul din template, inserează cu ON CONFLICT DO NOTHING pe indexul unic (carte, poziție, unitate). Idempotent (retry = 0 inserate). Dreptul = politica de INSERT pe checklist (owner / steag) + accesul la proiectul cărții; refuz generic 42501. Întoarce jsonb (carte_id, cerute, inserate, existente_template, ids). 20270206a.';

-- ─── 8. Postcondiții ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_alt text; v_n integer; v_v1 jsonb;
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
                                     'fn_ctc_carte_citire', 'fn_ctc_doc_sursa_garda_final',
                                     'fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza'];
  -- funcția NOUĂ (după nume) + cea ÎNLOCUITĂ, și funcțiile din afara lor pe care le pot chema (lista exactă, nu prefix)
  v_noi constant text[] := ARRAY['fn_ctc_checklist_completeaza'];
  v_atinse constant text[] := ARRAY['fn_ctc_checklist_completeaza', 'fn_ctc_carte_creeaza'];
  v_permise constant text[] := ARRAY['fn_ctc_carte_creare_drept', 'fn_executie_proiect_permis', 'fn_ctc_drept', 'fn_ctc_config_noua', 'fn_ctc_pvla_reguli_noua', 'fn_ctc_carte_intentie'];
BEGIN
  -- funcția nouă și cea înlocuită: limbaj / definer / volatil / strict / leakproof / search_path / proprietar / drepturi EXACTE
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_ctc_checklist_completeaza(bigint, jsonb)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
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
      RAISE EXCEPTION '20270206a: postconditie: functia % (limbaj / definer / volatil / strict / leakproof / search_path / owner / drepturi exacte)', r.fn;
    END IF;
  END LOOP;
  -- inventarul fn_ctc_%: cele 121 de dinainte + EXACT cea nouă, o singură supraîncărcare; corpul RPC-ului înlocuit s-a schimbat (nu mai e cel 20270204b)
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_n <> 1 OR EXISTS (SELECT 1 FROM unnest(v_atinse) x WHERE (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = x) <> 1)
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[])')) = 'b0f089e2cce499439a064635ffb5fb68'
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[])')
                      AND p.prosrc LIKE '%public.v_ctc_config_implicite_active i WHERE i.profil_versiune_id = p_profil_versiune_id%' AND p.prosrc LIKE '%(implicite v%s)%') THEN
    RAISE EXCEPTION '20270206a: postconditie: % functii fn_ctc_ noi (asteptat exact 1) sau fn_ctc_carte_creeaza nu are corpul 20270206a', v_n;
  END IF;
  -- funcțiile atinse cheamă (în afara pg_catalog) DOAR auth.uid(), funcțiile atinse și cele permise (după nume); nimic dinamic, nimic izo_ / sud_.
  -- Perimetru (ca 20270131a): verificare LEXICALĂ a formei nume"?<spații>(. Riscuri reziduale declarate: un comentariu între nume și „(”, casturi / operatori.
  SELECT string_agg(DISTINCT p2.oid::regprocedure::text, ', ') INTO v_alt
    FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc, '([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[(]', 'g') w
    JOIN pg_proc p2 ON lower(p2.proname) = lower(w[1]) AND p2.oid <> p.oid
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_atinse)
     AND p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
     AND p2.oid IS DISTINCT FROM to_regprocedure('auth.uid()')
     AND NOT (p2.pronamespace = 'public'::regnamespace AND (p2.proname = ANY (v_atinse) OR p2.proname = ANY (v_permise)));
  IF v_alt IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (v_atinse)
                  AND (regexp_replace(p.prosrc, '''execute''', '', 'gi') ~* '[[:<:]]execute[[:>:]]' OR p.prosrc ~* '(fn_)?izo_|[[:<:]]sud_')) THEN
    RAISE EXCEPTION '20270206a: postconditie: functiile atinse cheama in afara auth.uid(), a functiilor atinse si a celor permise: %', coalesce(v_alt, 'cod dinamic sau nume din Izometrie / NDT');
  END IF;
  -- ctc_config_implicite: 15 coloane (versiune ultima, integer NOT NULL FĂRĂ default), PK pe (profil_versiune_id, versiune), 14 CHECK-uri (13 + versiune_ck),
  -- FK-ul, RLS / politica / drepturile / trigger-ele EXACT ca în 20270204b; fără secvențe noi
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY a.attnum)
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = 'public.ctc_config_implicite'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
     IS DISTINCT FROM 'profil_versiune_id:bigint:true:-,numerotare:jsonb:true:-,plansa_pvla:text:true:-,forma_tabel_sudura:text:true:-,locul_probelor:text:true:-,cuplari_dupa_proba_finala:text:true:-,inchidere_dupa_proba_finala:text:true:-,locul_etalonarilor:text:true:-,isc_pe_fd:text:true:-,informare_autoritati:text:true:-,pachet_proba:text:true:-,pachet_lansare:text:true:-,volume:text[]:true:-,sursa:text:true:-,versiune:integer:true:-'
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ctc_config_implicite'::regclass AND k.contype = 'p' AND k.conname = 'ctc_config_implicite_pkey'
                      AND (SELECT string_agg(a.attname::text, ',' ORDER BY x.o) FROM unnest(k.conkey) WITH ORDINALITY x(n, o) JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = x.n) = 'profil_versiune_id,versiune')
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_config_implicite'::regclass AND k.contype = 'c') <> 14
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ctc_config_implicite'::regclass AND k.conname = 'ctc_config_implicite_versiune_ck' AND k.contype = 'c')
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_config_implicite'::regclass AND k.contype = 'c'
           AND pg_get_constraintdef(k.oid) ~ '(fn_ctc_numerotare_valida|fn_ctc_config_valori|fn_ctc_volume_valide)\(') <> 12
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ctc_config_implicite'::regclass AND k.contype = 'f' AND k.confrelid = 'public.ctc_profil_versiuni'::regclass)
     OR (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'ctc_config_implicite') IS DISTINCT FROM 'ctc_config_implicite_pkey'
     OR EXISTS (SELECT 1 FROM pg_class s WHERE s.relnamespace = 'public'::regnamespace AND s.relkind = 'S' AND s.relname LIKE 'ctc\_config\_implicite%')
     OR EXISTS (SELECT 1 FROM pg_attribute att WHERE att.attrelid = 'public.ctc_config_implicite'::regclass AND att.attnum > 0 AND NOT att.attisdropped AND att.attacl IS NOT NULL) THEN
    RAISE EXCEPTION '20270206a: postconditie: structura ctc_config_implicite (coloana versiune / PK compusa / 14 CHECK / FK / fara secvente)';
  END IF;
  IF (SELECT string_agg(tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text || ':' || tg.tgdeferrable::text || ':' || (tg.tgqual IS NULL)::text || ':' || tg.tgnargs,
                        ',' ORDER BY tg.tgname COLLATE "C") FROM pg_trigger tg
        WHERE NOT tg.tgisinternal AND tg.tgrelid IN ('public.ctc_config_implicite'::regclass, 'public.ctc_carte_intentii'::regclass))
     IS DISTINCT FROM 'trg_ctc_carte_intentii_fara_stergere:fn_ctc_implicite_refuz():11:O:false:true:0,trg_ctc_carte_intentii_fara_truncate:fn_ctc_implicite_refuz():34:O:false:true:0,trg_ctc_carte_intentii_garda:fn_ctc_carte_intentie_garda():23:O:false:true:0,trg_ctc_config_implicite_fara_modificare:fn_ctc_implicite_refuz():27:O:false:true:0,trg_ctc_config_implicite_fara_truncate:fn_ctc_implicite_refuz():34:O:false:true:0'
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.ctc_config_implicite'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity AND pg_get_userbyid(c.relowner) = 'postgres'
                      AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                             SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                    || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                               FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                          = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE')
     OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'public.ctc_config_implicite'::regclass) <> 1 THEN
    RAISE EXCEPTION '20270206a: postconditie: trigger-ele / RLS / drepturile ctc_config_implicite nu sunt cele 20270204b';
  END IF;
  -- vederea: security_invoker, proprietar postgres, EXACT cele 15 coloane (în ordinea tabelului), drepturile EXACTE (authenticated doar SELECT), întoarce v2
  -- pentru transgaz v1 și o singură linie pe versiune de profil
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.v_ctc_config_implicite_active') AND c.relkind = 'v' AND pg_get_userbyid(c.relowner) = 'postgres'
                   AND c.reloptions::text[] = ARRAY['security_invoker=on']
                   AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                          SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                 || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                            FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e) a)
                       = 'authenticated:SELECT, postgres:DELETE, postgres:INSERT, postgres:MAINTAIN, postgres:REFERENCES, postgres:SELECT, postgres:TRIGGER, postgres:TRUNCATE, postgres:UPDATE')
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) FROM pg_attribute a
          WHERE a.attrelid = to_regclass('public.v_ctc_config_implicite_active') AND a.attnum > 0 AND NOT a.attisdropped)
        IS DISTINCT FROM (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attnum) FROM pg_attribute a
                           WHERE a.attrelid = 'public.ctc_config_implicite'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
     OR (SELECT count(*) FROM public.v_ctc_config_implicite_active) <> (SELECT count(DISTINCT profil_versiune_id) FROM public.ctc_config_implicite)
     OR (SELECT count(*) FROM public.v_ctc_config_implicite_active a WHERE a.versiune <> (SELECT max(i.versiune) FROM public.ctc_config_implicite i WHERE i.profil_versiune_id = a.profil_versiune_id)) <> 0 THEN
    RAISE EXCEPTION '20270206a: postconditie: vederea v_ctc_config_implicite_active (security_invoker / coloane / drepturi / ultima versiune)';
  END IF;
  -- seed-ul EXACT: 2 rânduri pe transgaz v1 activ; v1 = rândul de dinainte NESCHIMBAT (în afara coloanei noi, = 1); v2 = v1 cu intercalate / da / da, restul
  -- (7 setări) necunoscut, numerotarea / volumele identice, sursa 05.12.2026; payload-ul v2 valid pentru fn_ctc_config_noua
  v_v1 := current_setting('gazpet.impl2_v1')::jsonb;
  IF (SELECT count(*) FROM public.ctc_config_implicite) <> 2
     OR (SELECT to_jsonb(i) - 'versiune' FROM public.ctc_config_implicite i WHERE i.versiune = 1) IS DISTINCT FROM v_v1
     OR (SELECT count(*) FROM public.ctc_config_implicite i JOIN public.ctc_profil_versiuni v ON v.id = i.profil_versiune_id JOIN public.ctc_profiluri p ON p.id = v.profil_id
          WHERE p.cod = 'transgaz' AND v.versiune = 1 AND v.stare = 'activa' AND i.versiune = 2
            AND i.numerotare = (v_v1 -> 'numerotare') AND to_jsonb(i.volume) = (v_v1 -> 'volume')
            AND i.locul_probelor = 'intercalate' AND i.cuplari_dupa_proba_finala = 'da' AND i.inchidere_dupa_proba_finala = 'da'
            AND (SELECT count(*) FROM unnest(ARRAY[i.plansa_pvla, i.forma_tabel_sudura, i.locul_etalonarilor, i.isc_pe_fd, i.informare_autoritati, i.pachet_proba, i.pachet_lansare]) s WHERE s = 'necunoscut') = 7
            AND i.sursa LIKE 'Decizia owner-ului din 05.12.2026%'
            AND public.fn_ctc_config_setari_valide(jsonb_build_object('plansa_pvla', i.plansa_pvla, 'forma_tabel_sudura', i.forma_tabel_sudura, 'locul_probelor', i.locul_probelor,
                  'cuplari_dupa_proba_finala', i.cuplari_dupa_proba_finala, 'inchidere_dupa_proba_finala', i.inchidere_dupa_proba_finala, 'locul_etalonarilor', i.locul_etalonarilor,
                  'isc_pe_fd', i.isc_pe_fd, 'informare_autoritati', i.informare_autoritati, 'pachet_proba', i.pachet_proba, 'pachet_lansare', i.pachet_lansare,
                  'numerotare', i.numerotare, 'volume', to_jsonb(i.volume)))) <> 1
     OR (SELECT a.versiune || ':' || a.locul_probelor || ':' || a.cuplari_dupa_proba_finala || ':' || a.inchidere_dupa_proba_finala FROM public.v_ctc_config_implicite_active a
          JOIN public.ctc_profil_versiuni v ON v.id = a.profil_versiune_id JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1)
        IS DISTINCT FROM '2:intercalate:da:da' THEN
    RAISE EXCEPTION '20270206a: postconditie: seed-ul implicitelor (v1 neschimbat, v2 = intercalate / da / da + 7 necunoscute, vederea = v2)';
  END IF;
  -- indexul unic: UNIQUE, NULLS NOT DISTINCT, coloanele (carte_id, template_pozitie_id, tronson), predicatul, valid; restul indexurilor de azi neschimbate
  IF NOT EXISTS (SELECT 1 FROM pg_index x JOIN pg_class c ON c.oid = x.indexrelid
                  WHERE c.relname = 'ctc_documente_carte_template_unitate_uq' AND x.indrelid = 'public.ctc_documente_carte'::regclass
                    AND x.indisunique AND x.indnullsnotdistinct AND x.indisvalid AND x.indisready AND NOT x.indisprimary AND x.indpred IS NOT NULL
                    AND pg_get_expr(x.indpred, x.indrelid) = '(template_pozitie_id IS NOT NULL)'
                    AND (SELECT string_agg(a.attname::text, ',' ORDER BY k.o) FROM unnest(x.indkey::int2[]) WITH ORDINALITY k(n, o) JOIN pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = k.n) = 'carte_id,template_pozitie_id,tronson')
     OR (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'ctc_documente_carte')
        IS DISTINCT FROM 'ctc_documente_carte_carte_idx,ctc_documente_carte_cfd_idx,ctc_documente_carte_pkey,ctc_documente_carte_referinta_idx,ctc_documente_carte_template_unitate_uq,ctc_documente_carte_tronson_idx' THEN
    RAISE EXCEPTION '20270206a: postconditie: indexul unic ctc_documente_carte_template_unitate_uq (UNIQUE / NULLS NOT DISTINCT / coloane / predicat) sau indexurile de azi';
  END IF;
  -- datele existente NEATINSE (checklist-ul, cărțile, configurațiile, regulile, cheile), politicile ctc_carti / ctc_documente_carte / implicite neschimbate,
  -- trigger-ele ctc_documente_carte neschimbate
  IF (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(d)::text, '|' ORDER BY d.id), '')) FROM public.ctc_documente_carte d)
     || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(c)::text, '|' ORDER BY c.id), '')) FROM public.ctc_carti c)
     || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(k)::text, '|' ORDER BY k.id), '')) FROM public.ctc_carte_configuratii k)
     || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(g)::text, '|' ORDER BY g.id), '')) FROM public.ctc_pvla_reguli g)
     || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.cheie), '')) FROM public.ctc_carte_intentii x)
     IS DISTINCT FROM current_setting('gazpet.impl2_date')
     OR (SELECT md5(string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
                            || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\n' ORDER BY c.relname COLLATE "C", p.polname COLLATE "C"))
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE p.polrelid IN ('public.ctc_carti'::regclass, 'public.ctc_documente_carte'::regclass, 'public.ctc_config_implicite'::regclass))
        IS DISTINCT FROM current_setting('gazpet.impl2_politici')
     OR (SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_documente_carte'::regclass AND NOT tgisinternal)
        IS DISTINCT FROM 'ctc_documente_carte_updated_at, trg_ctc_doc_sursa_garda, trg_ctc_doc_sursa_garda_final_del, trg_ctc_doc_sursa_garda_final_ins, trg_ctc_doc_sursa_garda_final_upd' THEN
    RAISE EXCEPTION '20270206a: postconditie: datele existente (checklist / carti / configuratii / reguli / chei) sau politicile / trigger-ele s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270206a_ctc_implicite_v2_checklist_unic:' || txid_current() THEN
    RAISE EXCEPTION '20270206a: garda final invalida';
  END IF;
  RAISE NOTICE '20270206a: sfarsit la % ms de la BEGIN, % ms de la obtinerea tabelelor tinta', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
