-- Version 20270205120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   PLAFONUL EXTINS (15000 ms, doar în fereastra 16:00–06:00 Europe/Bucharest sau ziua cu acordul owner-ului dat runnerului, docs/LIVRARE_L15_V2.md §7 / §9),
--   aceeași regulă ca 20270130a / 20270130b / 20270131a / 20270201a. Manifestul .l15.tsv îl generează coordonatorul pe clonă (scripts/livrare_l15_manifest.sh
--   --iesire); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai runnerului): supabase/tests/20270205a_ctc_pvla_registru.l15.obiecte.tsv.
--   Preview pe producție (doar citire): supabase/tests/20270205a_ctc_pvla_registru_preview.sql. Dry-run pe clonă după aplicare (ROLLBACK):
--   supabase/tests/20270205a_ctc_pvla_registru_dryrun.sql. Concurența (cluster dispensabil): supabase/tests/20270205a_ctc_pvla_registru_concurenta.sh.
--   Proba locală: scripts/pglite/test_ctc_pvla_registru_local.mjs. Fișierul e GENERAT: scripts/pglite/genereaza_20270205a.cjs (șablonul
--   supabase/tests/20270205a_ctc_pvla_registru_migrare.sablon + corpurile S0b aplicate cu blocurile inserate + ambalajele).
-- ZIUA (cu acordul owner-ului): LOCK-urile sunt scrise STATIC, la nivelul de sus, câte unul pe linie, în forma acceptată de runner, deci setul relațiilor
--   pentru verificarea de zi se stabilește din text; nimic dinamic (fără EXECUTE).
-- 20270205a_ctc_pvla_registru — CTC S4b: REGISTRUL PVLA (a doua felie de cod S4). Contractul: docs/ctc/S4_PVLA.md §2.4–§2.10, §2.9 (a)–(d), §3.4, §9.
-- Ce face:
--   1. EXTINDERILE S0b (§2.9), pe funcții APLICATE (corpurile 20270123a / 20270130b VERBATIM + blocuri „-- >>> 20270205a … -- <<< 20270205a”):
--      (a) PV istoric FĂRĂ număr: ctc_registru_documente_forma_ck acceptă la import_istoric serie / numărul tipărit / numărul canonic toate NULL (identitate
--          doar internă); fn_ctc_registru_import_istoric_intern primește cartea și seria opțională. Preflight pe date: toate rândurile existente trec CHECK-ul nou.
--      (b) SERIA „A” CONTINUĂ de la ultimul număr de pe hârtie (decizia owner-ului 1A): ctc_registru_serii_continuare (seria emiterilor noi ↔ seria istorică
--          continuată, forma canonică confirmată „cifre_A”, sufixul tipărit, ultimul număr de pe hârtie), fn_ctc_pvla_serie_pornire (o dată, sub advisory-ul
--          alocării, cât seria nouă e la 0 și fără documente, ≥ max(componenta numerică a actelor istorice vii) și ≥ numărul dat de CTC),
--          fn_ctc_registru_serie_garda (corpul 20270123a + saltul confirmat), fn_ctc_registru_componenta / fn_ctc_registru_numar_afisat (O definiție a
--          componentei numerice și a afișării „721A”), trigger NOU pe ctc_registru_documente (coliziunea nou ↔ istoric, în ambele sensuri, L07).
--      (c) ROLURILE CONDIȚIONATE (proiectantul): fn_ctc_registru_versiune_noua_intern(…, p_roluri_extra) recalculează rolurile versiunii noi (rolurile de bază
--          ale poziției ∪ cele date; NULL = copiate, ca azi); fn_ctc_registru_import_istoric_intern(…, p_roluri_extra) la fel la import.
--      (d) RUTA OBLIGATORIE PRIN S4: fn_ctc_registru_emite / _tipareste / _versiune_noua / _import_istoric devin AMBALAJE cu aceeași semnătură — pentru
--          pozițiile pozitii_ruta_s4 (p2_pvla, c_pvla; O definiție în fn_ctc_registru_optiuni) refuză 23514 „din fila PVLA”, pentru restul cheamă funcția
--          internă (…_intern, EXECUTE revocat de la toți clienții). Preflight: niciun document PVLA viu în registru (altfel refuz cu lista id / carte / stare).
--   2. OBIECTE NOI S4b (ctc_pvla_*, ctc_carte_semnatari_externi, ctc_registru_serii_continuare): PV-ul (ctc_pvla: ciornă → verificat → tipărit; corectura
--      D13; importul), sudurile lui, interpretările versionate (ce se află despre un act, fără să-l schimbe), anexele BM, pachetul zilei (numere consecutive în
--      ordinea fazelor, manifest imuabil), semnatarii externi ai cărții (diriginte / proiectant / ISC, pe volum și perioadă), asocierea bifelor externe,
--      șabloanele DOCX aprobate (D12: CTC → RTE → MP), artefactele generate (idempotent, sha256), zona de import (surse + ancore, reconciliere pe numitor),
--      cheile de intenție S4b.
--   3. RPC-uri SECURITY DEFINER (EXECUTE doar authenticated), fiecare: dreptul de scriere pe carte + accesul la proiect ÎNAINTEA oricărui răspuns diferențiat
--      → ÎNCADRARE (handler: orice eroare de după verificarea de la început se întoarce doar dacă dreptul + accesul sunt încă valabile, altfel 42501 generic)
--      → cheia de intenție (CT409) → lock-uri în ordinea §2.6 → scrieri → FINAL (dreptul + accesul reverificate) → rezultat. Rolul CTC titular (S2b) la
--      verificare, promovare și interpretări; MP / owner (fn_sud_drept 'scriere') la aprobarea șablonului.
--   4. Tipărirea = fn_ctc_pvla_tipareste (singur) / fn_ctc_pvla_pachet_tipareste (toate PV-urile ciornă verificate ale pachetului, în ordinea
--      (ordinea fazei în lanț, id), cu chei S0b derivate determinist): recalculează amprenta canonică sub lock (sursele: textul aprobat, regulile, șablonul,
--      unitatea, subtraversarea, semnatarii) și refuză orice diferență (40001 „reverifică”); emite documentul S0b prin funcția internă (p2_pvla / c_pvla după
--      volum; rolurile condiționate după participarea proiectantului) sau versiunea nouă (corectura, §2.4.1); scrie manifestul (număr afișat, câmpurile redate,
--      semnatarii, șablonul) IMUABIL; fișierul DOCX se generează după COMMIT din manifest (src/ctc/pvlaDocx.js), înregistrat în ctc_pvla_artefacte.
-- CE CERE: 20270131a (S4a: catalogul, textele, regulile — EXACT, DETALII din revenirea ei), 20270201a (fn_ctc_carte_citire pentru politicile de citire;
--   corpurile S0b de după 20270130b, neatinse de 20270201a), 20270130a (S6+: tipul / metoda subtraversării, fn_ctc_pvla_lant_subtraversare le citește),
--   20270204b (implicitele profilului: 5 funcții fn_ctc_) și 20270206a (implicitele v2 + unicitatea checklist-ului: fn_ctc_checklist_completeaza, corpul nou al
--   fn_ctc_carte_creeaza) APLICATE EXACT — ordinea decisă de coordonator (06.12.2026): 20270205a se aplică A TREIA, după 20270204b și 20270206a; cele 6 funcții ale
--   lor sunt în lista exactă a celor 122 și în AMPRENTE DEPENDINTE (corpurile livrate), dar NU sunt chemate și nu sunt atinse.
--   Nicio funcție din 20270132a / 20270133a / 20270202a (Izometrie) nu e atinsă sau chemată.
-- Lock-uri (L01 / L06 / L14): ACCESS EXCLUSIVE NOWAIT pe ctc_registru_documente + ctc_registru_serii (CHECK-ul schimbat, trigger-ul nou, garda seriei),
--   SHARE ROW EXCLUSIVE NOWAIT pe țintele FK-urilor noi (ctc_carti, ctc_carte_unitati, ctc_subtraversari, ctc_documente_carte, ctc_registru_semnaturi,
--   ctc_pvla_faze, ctc_pvla_lanturi, ctc_pvla_texte, ctc_pvla_reguli, ctc_profil_versiuni), ÎNAINTEA verificărilor de date, ținute până la COMMIT;
--   ocupat = 55P03, nimic schimbat. Ordinea lock-urilor din RPC-uri (scrisă în fiecare): cheia S4b → ctc_carti FOR KEY SHARE → configurația activă
--   FOR SHARE → regulile FOR SHARE → advisory partajat semnatari externi → textul / șablonul FOR SHARE → unitatea / subtraversarea FOR SHARE → pachetul FOR
--   UPDATE → PV-urile ORDER BY id FOR UPDATE → documentul vechi FOR UPDATE → apelul S0b (cheia derivată → carte KEY SHARE → configurație → document →
--   advisory serie → seria FOR UPDATE).
-- Date: nicio dată existentă nu e scrisă; CHECK-ul schimbat e o relaxare (verificat pe toate rândurile în $stare$). Documentele, seriile și bifele existente
--   = IDENTICE după aplicare (numărate și amprentate în $stare$, reverificate în $post$).
-- IZO_PORTI: RITUALUL porților (docs/izometrie/PORTI_REGULA.md), ca S9a: funcțiile DEFINER fn_ctc_pvla_ciorna_salveaza / fn_ctc_pvla_reg_interpretare_valida (chemată de fn_ctc_pvla_interpretare_confirma și de validare) CITESC
--   izo_suduri (fără FK, L09) → garda PRE în $pre$, cele 5 ștampile calculate + garda POST în $post$. Nimic izo_* / executie_* / hr_* scris; nicio funcție nouă
--   nu are SQL dinamic (EXECUTE-ul ștampilelor e în blocul DO al postcondițiilor, nu într-o funcție).
-- Revenire: supabase/revenire/20270205a_ctc_pvla_registru_ROLLBACK.sql (refuză cu date S4b; repune corpurile S0b VERBATIM + CHECK-ul 20270123a).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270205a_ctc_pvla_registru:' || txid_current() THEN
    RAISE EXCEPTION '20270205a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270205a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270205a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270205a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270205a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270130a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270205a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  -- IZO PRE (docs/izometrie/PORTI_REGULA.md; funcțiile S4b CITESC izo_suduri ca S9a): porțile verzi înaintea primei schimbări
  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN RAISE EXCEPTION '20270205a: portile Izometrie (fn_izo_porti_lipsa) lipsesc'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270205a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL OR to_regclass('public.ctc_carti') IS NULL OR to_regclass('public.ctc_registru_documente') IS NULL
     OR to_regclass('public.ctc_registru_serii') IS NULL OR to_regclass('public.ctc_registru_semnaturi') IS NULL OR to_regclass('public.ctc_carte_unitati') IS NULL
     OR to_regclass('public.ctc_subtraversari') IS NULL OR to_regclass('public.ctc_documente_carte') IS NULL OR to_regclass('public.ctc_pvla_faze') IS NULL
     OR to_regclass('public.ctc_pvla_lanturi') IS NULL OR to_regclass('public.ctc_pvla_texte') IS NULL OR to_regclass('public.ctc_pvla_reguli') IS NULL
     OR to_regclass('public.ctc_profil_versiuni') IS NULL OR to_regclass('public.izo_suduri') IS NULL OR to_regclass('public.employees') IS NULL
     OR to_regprocedure('public.fn_ctc_carte_citire(bigint)') IS NULL THEN
    RAISE EXCEPTION '20270205a: lipsesc auth.uid() / tabelele S0a / S0b / S6 / S4a / fn_ctc_carte_citire (20270201a); nimic schimbat';
  END IF;
END $pre$;

-- ─── 0. Lock-urile, ÎNAINTEA verificărilor de stare (L14); statice, câte unul pe linie (verificarea de zi a runnerului le citește din text) ──────────
LOCK TABLE public.ctc_registru_documente, public.ctc_registru_serii IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.ctc_carti, public.ctc_carte_unitati, public.ctc_subtraversari, public.ctc_documente_carte, public.ctc_registru_semnaturi, public.ctc_pvla_faze, public.ctc_pvla_lanturi, public.ctc_pvla_texte, public.ctc_pvla_reguli, public.ctc_profil_versiuni IN SHARE ROW EXCLUSIVE MODE NOWAIT;

-- ─── 1. Starea de dinainte, sub lock ──────────────────────────────────────────────────────────────────────────────────────────────────────
DO $stare$
DECLARE r record; v_necunoscute text; v_ids text; v_n bigint;
  -- funcțiile fn_ctc_ existente, EXACT după nume: cele 114 de până la 20270131a + cele 2 din 20270201a + cele 5 din 20270204b + 1 din 20270206a = 122
  --   (ordinea de aplicare decisă de coordonator, 06.12.2026: 20270205a vine DUPĂ 20270204b și 20270206a); aceeași listă în $post$ (+ cele noi) și în preview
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
                                     'fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza',
                                     'fn_ctc_checklist_completeaza'];
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  -- (mesajele nu folosesc cuvântul de blocare: verificarea de zi a runnerului refuză un literal terminat în el)
  RAISE NOTICE '20270205a: tabelele obtinute la % ms de la BEGIN (NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  -- obiectele noi nu există (reaplicare = refuz), după nume / prefix, oricare semnătură
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
              AND (c.relname IN ('ctc_pvla', 'ctc_carte_semnatari_externi', 'ctc_registru_serii_continuare') OR c.relname LIKE 'ctc\_pvla\_registru%'
                   OR c.relname LIKE 'ctc\_pvla\_suduri%' OR c.relname LIKE 'ctc\_pvla\_interpretari%' OR c.relname LIKE 'ctc\_pvla\_anexe%' OR c.relname LIKE 'ctc\_pvla\_pachete%'
                   OR c.relname LIKE 'ctc\_pvla\_bife%' OR c.relname LIKE 'ctc\_pvla\_artefacte%' OR c.relname LIKE 'ctc\_pvla\_sabloane%' OR c.relname LIKE 'ctc\_pvla\_import%'
                   OR c.relname LIKE 'ctc\_carte\_semnatari\_externi%' OR c.relname LIKE 'ctc\_registru\_serii\_continuare%' OR c.relname LIKE 'ctc\_pvla\_id%'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                 AND (p.proname LIKE 'fn\_ctc\_pvla\_reg\_%' OR p.proname LIKE 'fn\_ctc\_registru\_%\_intern' OR p.proname IN ('fn_ctc_registru_componenta', 'fn_ctc_registru_numar_afisat')
                      OR p.proname LIKE 'fn\_ctc\_pvla\_ciorna%' OR p.proname LIKE 'fn\_ctc\_pvla\_verifica%' OR p.proname LIKE 'fn\_ctc\_pvla\_tipareste%' OR p.proname LIKE 'fn\_ctc\_pvla\_pachet%'
                      OR p.proname LIKE 'fn\_ctc\_pvla\_corectie%' OR p.proname LIKE 'fn\_ctc\_pvla\_interpretare%' OR p.proname LIKE 'fn\_ctc\_pvla\_anexa%' OR p.proname LIKE 'fn\_ctc\_pvla\_semnatar%'
                      OR p.proname LIKE 'fn\_ctc\_pvla\_bifa%' OR p.proname LIKE 'fn\_ctc\_pvla\_sablon%' OR p.proname LIKE 'fn\_ctc\_pvla\_artefact%' OR p.proname LIKE 'fn\_ctc\_pvla\_serie%'
                      OR p.proname LIKE 'fn\_ctc\_pvla\_import%'))
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_ctc\_pvla\_reg\_%' OR tg.tgname LIKE 'trg\_ctc\_pvla\_serie%')
     OR EXISTS (SELECT 1 FROM pg_type t WHERE t.typnamespace = 'public'::regnamespace AND (t.typname = 'ctc_pvla' OR t.typname = '_ctc_pvla')) THEN
    RAISE EXCEPTION '20270205a: obiectele exista deja (reaplicare)';
  END IF;
  -- în afara celor 116 (după nume), nicio altă fn_ctc_%
  SELECT string_agg(p.proname::text, ', ' ORDER BY p.proname::text) INTO v_necunoscute FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_necunoscute IS NOT NULL THEN
    RAISE EXCEPTION '20270205a: functii fn_ctc_ necunoscute (in afara celor 122 de dupa 20270206a): %; nimic schimbat', v_necunoscute;
  END IF;
  -- funcțiile ÎNLOCUITE / CHEMATE (+ cele 6 ale straturilor 20270204b / 20270206a, nechemate: starea de start EXACTĂ): corpul livrat (md5 pe prosrc fără CR),
  --   proprietarul postgres, calea fixă; o singură supraîncărcare fiecare
  FOR r IN SELECT * FROM (VALUES
      -- >>> AMPRENTE DEPENDINTE (md5 = corpul livrat; generate / verificate de scripts/pglite/test_ctc_pvla_registru_local.mjs --scrie-amprente)
      ('public.fn_ctc_registru_optiuni()', 'ca50d4fb33b08f0dfd44a60510bc45b7'),
      ('public.fn_ctc_registru_serie_garda()', '77c87f2c158cbeddcaf4b23954bb7d3a'),
      ('public.fn_ctc_registru_doc_garda()', 'b1ccb451f9cba934e346b53e708361e6'),
      ('public.fn_ctc_registru_intentie(uuid, text, text)', 'cee67bdc916dbfc014a8bc5a5c99893a'),
      ('public.fn_ctc_registru_aloca(bigint, bigint)', 'b13411659824602f68c16beddf739cc5'),
      ('public.fn_ctc_registru_emite(uuid, bigint, text, bigint, bigint, text[], boolean)', 'fb6255180d2a3c2154489b1e0d8d6de7'),
      ('public.fn_ctc_registru_tipareste(uuid, bigint)', '0178f234cea467352e374321f8aca0f3'),
      ('public.fn_ctc_registru_versiune_noua(uuid, bigint, text)', 'b979763626558c58d5b8944dfd49c9e3'),
      ('public.fn_ctc_registru_import_istoric(uuid, bigint, text, bigint, bigint, text, text)', '5b149b6d78c681d3905fd55347d104b3'),
      ('public.fn_ctc_carte_citire(bigint)', '4827d750a7732ec642c96f2739199c78'),
      ('public.fn_ctc_drept(boolean)', '124242759e54cc879530f250ad86f561'),
      ('public.fn_ctc_carte_drept(bigint, boolean)', '789f7a6b36a3743a8784fc5ced610583'),
      ('public.fn_ctc_config_optiuni()', 'caacf05cf59061a2beae3fd6907bd7fa'),
      ('public.fn_ctc_pvla_optiuni()', '91a0b7ab5df9b220adfc0cc493de4917'),
      ('public.fn_ctc_pvla_lista(text)', '4bb48b56507aba878af07669258d65cd'),
      ('public.fn_ctc_pvla_titular(bigint, text)', 'bfdf9484e1308daea6b0163e93969c17'),
      ('public.fn_ctc_pvla_lant_subtraversare(text, text)', 'b3240b9c42d8f9a76e0b1585756ccc6c'),
      ('public.fn_ctc_titulari_interne(bigint, text, date)', '0b234296ec408a5a6c7c41e9a92fa91b'),
      ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155'),
      ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349'),
      ('public._hr_azi()', 'b4ab0dd33f1f608407aa6d6f29d4ed04'),
      ('public.fn_ctc_carte_creare_drept()', 'da8ca3293cbedc6bddf16376efff0221'),
      ('public.fn_ctc_implicite_refuz()', 'e70d75c61881b8afb75f798c64b7bbc5'),
      ('public.fn_ctc_carte_intentie_garda()', 'd3c23694f74aabb9c687eb21bb7f9a63'),
      ('public.fn_ctc_carte_intentie(uuid, text, text)', '00350e88771c0fe24f8a76a1ee985b7a'),
      ('public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[])', 'f0a16caddd73d4d765db9253c054b7bb'),
      ('public.fn_ctc_checklist_completeaza(bigint, jsonb)', '0fdec62f8f120a7b7d457f1418f2dfed')
        -- <<< AMPRENTE DEPENDINTE
    ) v(fn, amprenta) LOOP
    IF to_regprocedure(r.fn) IS NULL
       OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = (SELECT pronamespace FROM pg_proc WHERE oid = to_regprocedure(r.fn)) AND p.proname = (SELECT proname FROM pg_proc WHERE oid = to_regprocedure(r.fn))) <> 1
       OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(r.fn) AND md5(replace(p.prosrc, chr(13), '')) = r.amprenta
                        AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp']) THEN
      RAISE EXCEPTION '20270205a: functiile chemate / inlocuite lipsesc sau nu au amprentele livrate (%); nimic schimbat', r.fn;
    END IF;
  END LOOP;
  -- (d) PREFLIGHT: niciun document PVLA viu în registru (ciorne / numere de probă emise din fila „Registru” fără conținut S4): rezolvarea = anulare prin S0b, decizia owner-ului
  SELECT string_agg(format('id=%s carte=%s stare=%s', d.id, d.carte_id, d.stare), '; ' ORDER BY d.id) INTO v_ids
    FROM public.ctc_registru_documente d JOIN public.ctc_profil_pozitii z ON z.id = d.pozitie_id
   WHERE z.cod IN ('p2_pvla', 'c_pvla') AND d.stare <> 'anulat';
  IF v_ids IS NOT NULL THEN
    RAISE EXCEPTION '20270205a: documente PVLA vii in registru fara continut S4 (se anuleaza prin S0b, cu motiv, inaintea aplicarii): %; nimic schimbat', v_ids;
  END IF;
  -- (a) PREFLIGHT pe date: toate rândurile existente trec CHECK-ul NOU al formei (o relaxare; verificat explicit, L14)
  SELECT count(*) INTO v_n FROM public.ctc_registru_documente d
   WHERE NOT ((d.origine = 'emis' AND d.stare IN ('ciorna', 'anulat') AND d.versiune = 1 AND d.politica IS NULL AND d.configuratie_id IS NULL AND d.serie_id IS NULL AND d.numar IS NULL
                 AND d.numar_tiparit IS NULL AND d.numar_canonic IS NULL)
              OR (d.origine = 'emis' AND d.stare <> 'ciorna' AND d.politica IS NOT NULL AND d.configuratie_id IS NOT NULL AND d.numar_tiparit IS NULL AND d.numar_canonic IS NULL
                 AND ((d.politica = 'fara_numar') = (d.serie_id IS NULL)) AND ((d.serie_id IS NULL) = (d.numar IS NULL)))
              OR (d.origine = 'import_istoric' AND d.stare <> 'ciorna' AND d.politica IS NULL AND d.configuratie_id IS NULL AND d.numar IS NULL
                 AND ((d.serie_id IS NOT NULL AND d.numar_tiparit IS NOT NULL AND d.numar_canonic IS NOT NULL)
                      OR (d.serie_id IS NULL AND d.numar_tiparit IS NULL AND d.numar_canonic IS NULL))));
  IF v_n <> 0 THEN RAISE EXCEPTION '20270205a: % documente nu ar trece CHECK-ul nou al formei; nimic schimbat', v_n; END IF;
  -- fotografia datelor S0b de dinainte (neatinse de migrare; reverificate în $post$)
  PERFORM set_config('gazpet.s4b_s0b', (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(d)::text, '|' ORDER BY d.id), '')) FROM public.ctc_registru_documente d)
                                      || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(s)::text, '|' ORDER BY s.id), '')) FROM public.ctc_registru_serii s)
                                      || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(z)::text, '|' ORDER BY z.id), '')) FROM public.ctc_registru_semnaturi z), true);
  RAISE NOTICE '20270205a: % documente, % serii, % bife in registru (neatinse)', (SELECT count(*) FROM public.ctc_registru_documente), (SELECT count(*) FROM public.ctc_registru_serii),
    (SELECT count(*) FROM public.ctc_registru_semnaturi);
END $stare$;

-- ─── 2. Extinderile S0b (a) (b) (c) (d): corpurile aplicate + blocurile; ambalajele (GENERATE de scripts/pglite/genereaza_20270205a.cjs) ─────────────
-- (d) fn_ctc_registru_optiuni: corpul 20270123a VERBATIM + lista pozitii_ruta_s4 (CREATE OR REPLACE: aceleași drepturi și comentariu)
CREATE OR REPLACE FUNCTION public.fn_ctc_registru_optiuni() RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT jsonb_build_object(
    'stari', jsonb_build_array('ciorna', 'tiparit', 'semnat', 'in_carte', 'anulat'),
    -- >>> 20270205a: (d) pozițiile emise / corectate / importate DOAR din fila PVLA (ruta S4; O definiție pentru ambalajele S0b, RPC-urile S4b și ecran)
    'pozitii_ruta_s4', jsonb_build_array('p2_pvla', 'c_pvla'),
    -- <<< 20270205a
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

-- (b) fn_ctc_registru_serie_garda: corpul 20270123a VERBATIM + pornirea confirmată a seriei (o dată, de la 0, fără documente pe serie)
CREATE OR REPLACE FUNCTION public.fn_ctc_registru_serie_garda() RETURNS trigger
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
  -- >>> 20270205a: înlocuiește rândul 20270123a de mai jos (păstrat în comentariu): (b) contorul crește cu 1 (alocarea) SAU, o singură dată, de la 0 la ultimul număr de pe hârtie confirmat (fn_ctc_pvla_serie_pornire), cât seria emiterilor noi nu are niciun document
  -- 20270123a: IF to_jsonb(NEW) - 'ultimul_numar' IS DISTINCT FROM to_jsonb(OLD) - 'ultimul_numar' OR NEW.ultimul_numar IS DISTINCT FROM OLD.ultimul_numar + 1 THEN
  IF to_jsonb(NEW) - 'ultimul_numar' IS DISTINCT FROM to_jsonb(OLD) - 'ultimul_numar'
     OR (NEW.ultimul_numar IS DISTINCT FROM OLD.ultimul_numar + 1
         AND NOT (OLD.ultimul_numar = 0 AND NOT OLD.istorica AND NEW.ultimul_numar > 0
                  AND EXISTS (SELECT 1 FROM public.ctc_registru_serii_continuare k WHERE k.serie_id = OLD.id AND k.ultimul_pe_hartie = NEW.ultimul_numar)
                  AND NOT EXISTS (SELECT 1 FROM public.ctc_registru_documente d WHERE d.serie_id = OLD.id))) THEN
  -- <<< 20270205a
    RAISE EXCEPTION 'ctc: o serie a registrului nu se modifică; numărul crește doar cu 1, la alocare' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $f$;

-- (d) fn_ctc_registru_emite_intern: corpul 20270130b al lui fn_ctc_registru_emite (VERBATIM); EXECUTE doar proprietarul — o cheamă DOAR
-- ambalajul public (pozițiile din afara rutei S4) și RPC-urile S4b (PVLA: tipărirea, corectura, importul), cu același proprietar.
CREATE OR REPLACE FUNCTION public.fn_ctc_registru_emite_intern(p_cheie uuid, p_carte bigint, p_pozitie_cod text, p_unitate bigint, p_proba bigint, p_roluri_extra text[], p_tipareste boolean)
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
REVOKE ALL ON FUNCTION public.fn_ctc_registru_emite_intern(uuid, bigint, text, bigint, bigint, text[], boolean) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_registru_emite_intern(uuid, bigint, text, bigint, bigint, text[], boolean) IS 'CTC (intern S4b): corpul 20270130b al lui fn_ctc_registru_emite; chemat doar de ambalajul public și de RPC-urile PVLA. 20270205a.';

-- (d) fn_ctc_registru_tipareste_intern: corpul 20270130b al lui fn_ctc_registru_tipareste (VERBATIM); EXECUTE doar proprietarul — o cheamă DOAR
-- ambalajul public (pozițiile din afara rutei S4) și RPC-urile S4b (PVLA: tipărirea, corectura, importul), cu același proprietar.
CREATE OR REPLACE FUNCTION public.fn_ctc_registru_tipareste_intern(p_cheie uuid, p_document bigint) RETURNS public.ctc_registru_documente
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
REVOKE ALL ON FUNCTION public.fn_ctc_registru_tipareste_intern(uuid, bigint) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_registru_tipareste_intern(uuid, bigint) IS 'CTC (intern S4b): corpul 20270130b al lui fn_ctc_registru_tipareste; chemat doar de ambalajul public și de RPC-urile PVLA. 20270205a.';

-- (d) fn_ctc_registru_versiune_noua_intern: corpul 20270130b al lui fn_ctc_registru_versiune_noua (VERBATIM + blocurile versiune_noua); EXECUTE doar proprietarul — o cheamă DOAR
-- ambalajul public (pozițiile din afara rutei S4) și RPC-urile S4b (PVLA: tipărirea, corectura, importul), cu același proprietar.
CREATE OR REPLACE FUNCTION public.fn_ctc_registru_versiune_noua_intern(p_cheie uuid, p_document bigint, p_motiv text, p_roluri_extra text[]) RETURNS public.ctc_registru_documente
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
  -- >>> 20270205a: (c) rolurile condiționate: doar din lista rolurilor S0b; rolurile de bază ale poziției nu se pot scoate (ele sunt mereu reunite mai jos)
  IF p_roluri_extra IS NOT NULL AND (array_position(p_roluri_extra, NULL) IS NOT NULL
     OR NOT (p_roluri_extra <@ ARRAY(SELECT jsonb_array_elements_text(public.fn_ctc_registru_optiuni() -> 'roluri')))) THEN
    RAISE EXCEPTION 'ctc: rolurile în plus nu sunt din lista rolurilor de semnătură' USING ERRCODE = '22023';
  END IF;
  -- <<< 20270205a
  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 450 THEN
    RAISE EXCEPTION 'ctc: motivul versiunii noi lipsește sau e prea lung (max. 450)' USING ERRCODE = '22023';
  END IF;
  -- >>> 20270205a: înlocuiește rândul 20270130b de mai jos (păstrat în comentariu): amprenta cheii cuprinde rolurile recalculate (NULL = formula de azi, cheile vechi rămân valabile)
  -- 20270130b: v_rez := public.fn_ctc_registru_intentie(p_cheie, 'versiune_noua', md5(jsonb_build_array(p_document, btrim(p_motiv))::text));
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'versiune_noua', md5(CASE WHEN p_roluri_extra IS NULL THEN jsonb_build_array(p_document, btrim(p_motiv))::text
             ELSE jsonb_build_array(p_document, btrim(p_motiv), (SELECT coalesce(jsonb_agg(DISTINCT r ORDER BY r), '[]'::jsonb) FROM unnest(p_roluri_extra) r))::text END));
  -- <<< 20270205a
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
      -- >>> 20270205a: înlocuiește rândul 20270130b de mai jos (păstrat în comentariu): rolurile versiunii noi = rolurile de bază ale poziției ∪ cele condiționate date (NULL = copiate din versiunea veche, ca azi)
      -- 20270130b: v_v.serie_id, v_v.numar, v_v.numar_tiparit, v_v.numar_canonic, v_v.versiune + 1, v_v.id, btrim(p_motiv), 'tiparit', v_v.roluri_cerute, auth.uid(), auth.uid())
          v_v.serie_id, v_v.numar, v_v.numar_tiparit, v_v.numar_canonic, v_v.versiune + 1, v_v.id, btrim(p_motiv), 'tiparit',
          CASE WHEN p_roluri_extra IS NULL THEN v_v.roluri_cerute
               ELSE ARRAY(SELECT DISTINCT r FROM public.ctc_profil_pozitii z, unnest(z.roluri_semnatari || p_roluri_extra) r WHERE z.id = v_v.pozitie_id ORDER BY r) END,
          auth.uid(), auth.uid())
      -- <<< 20270205a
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
REVOKE ALL ON FUNCTION public.fn_ctc_registru_versiune_noua_intern(uuid, bigint, text, text[]) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_registru_versiune_noua_intern(uuid, bigint, text, text[]) IS 'CTC (intern S4b): corpul 20270130b al lui fn_ctc_registru_versiune_noua + extinderile S4b (docs/ctc/S4_PVLA.md §2.9); chemat doar de ambalajul public și de RPC-urile PVLA. 20270205a.';

-- (d) fn_ctc_registru_import_istoric_intern: corpul 20270130b al lui fn_ctc_registru_import_istoric (VERBATIM + blocurile import_istoric); EXECUTE doar proprietarul — o cheamă DOAR
-- ambalajul public (pozițiile din afara rutei S4) și RPC-urile S4b (PVLA: tipărirea, corectura, importul), cu același proprietar.
CREATE OR REPLACE FUNCTION public.fn_ctc_registru_import_istoric_intern(p_cheie uuid, p_serie bigint, p_pozitie_cod text, p_unitate bigint, p_proba bigint,
                                                     p_numar_tiparit text, p_numar_canonic text, p_carte bigint, p_roluri_extra text[])
RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_rez bigint; v_carte bigint; v_proiect bigint; v_s public.ctc_registru_serii%ROWTYPE; v_cfg public.ctc_carte_configuratii%ROWTYPE;
        v_poz public.ctc_profil_pozitii%ROWTYPE; v_tip text; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  -- >>> 20270205a: înlocuiește rândul 20270130b de mai jos (păstrat în comentariu): (a) cartea vine ca parametru (seria poate lipsi la PV-urile istorice fără număr); o serie dată trebuie să fie a cărții
  -- 20270130b: SELECT s.carte_id INTO v_carte FROM public.ctc_registru_serii s WHERE s.id = p_serie;
  v_carte := p_carte;
  IF p_serie IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ctc_registru_serii s WHERE s.id = p_serie AND s.carte_id = p_carte) THEN v_carte := NULL; END IF;
  -- <<< 20270205a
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
  -- >>> 20270205a: înlocuiește rândul 20270130b de mai jos (păstrat în comentariu): (a) fără serie: niciun număr (identitate doar internă); cu serie: numărul tipărit integral + forma canonică confirmată. (c) rolurile condiționate din lista S0b
  -- 20270130b: IF p_pozitie_cod IS NULL OR p_numar_tiparit IS NULL OR btrim(p_numar_tiparit) = '' OR length(p_numar_tiparit) > 60
  IF p_roluri_extra IS NOT NULL AND (array_position(p_roluri_extra, NULL) IS NOT NULL
     OR NOT (p_roluri_extra <@ ARRAY(SELECT jsonb_array_elements_text(public.fn_ctc_registru_optiuni() -> 'roluri')))) THEN
    RAISE EXCEPTION 'ctc: rolurile în plus nu sunt din lista rolurilor de semnătură' USING ERRCODE = '22023';
  END IF;
  IF p_pozitie_cod IS NULL OR NOT ((p_serie IS NULL AND p_numar_tiparit IS NULL AND p_numar_canonic IS NULL)
     OR (p_serie IS NOT NULL AND p_numar_tiparit IS NOT NULL AND btrim(p_numar_tiparit) <> '' AND length(p_numar_tiparit) <= 60
  -- <<< 20270205a
     -- >>> 20270205a: înlocuiește rândul 20270130b de mai jos (păstrat în comentariu): (a) continuarea validării de mai sus
     -- 20270130b: OR p_numar_canonic IS NULL OR btrim(p_numar_canonic) = '' OR length(btrim(p_numar_canonic)) > 60 THEN
            AND p_numar_canonic IS NOT NULL AND btrim(p_numar_canonic) <> '' AND length(btrim(p_numar_canonic)) <= 60)) THEN
     -- <<< 20270205a
    RAISE EXCEPTION 'ctc: importul istoric cere poziția, numărul tipărit (integral, max. 60) și forma lui canonică confirmată' USING ERRCODE = '22023';
  END IF;
  -- >>> 20270205a: înlocuiește rândul 20270130b de mai jos (păstrat în comentariu): amprenta cheii cuprinde cartea și rolurile (cu serie și fără roluri în plus = formula de azi, cheile vechi rămân valabile)
  -- 20270130b: v_rez := public.fn_ctc_registru_intentie(p_cheie, 'import_istoric', md5(jsonb_build_array(p_serie, p_pozitie_cod, p_unitate, p_proba, p_numar_tiparit, btrim(p_numar_canonic))::text));
  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'import_istoric', md5(CASE WHEN p_serie IS NOT NULL AND p_roluri_extra IS NULL
             THEN jsonb_build_array(p_serie, p_pozitie_cod, p_unitate, p_proba, p_numar_tiparit, btrim(p_numar_canonic))::text
             ELSE jsonb_build_array(p_carte, p_serie, p_pozitie_cod, p_unitate, p_proba, p_numar_tiparit, btrim(p_numar_canonic),
                                    (SELECT coalesce(jsonb_agg(DISTINCT r ORDER BY r), '[]'::jsonb) FROM unnest(coalesce(p_roluri_extra, '{}')) r))::text END));
  -- <<< 20270205a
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
  -- >>> 20270205a: înlocuiește rândul 20270130b de mai jos (păstrat în comentariu): (a) seria istorică se cere doar când e dată
  -- 20270130b: IF NOT v_s.istorica THEN RAISE EXCEPTION 'ctc: importul istoric cere o serie istorică confirmată (nu o serie a emiterilor noi)' USING ERRCODE = '23514'; END IF;
  IF p_serie IS NOT NULL AND v_s.istorica IS NOT TRUE THEN RAISE EXCEPTION 'ctc: importul istoric cere o serie istorică confirmată (nu o serie a emiterilor noi)' USING ERRCODE = '23514'; END IF;
  -- <<< 20270205a
  v_tip := public.fn_ctc_registru_optiuni() -> 'pozitii_tip' ->> p_pozitie_cod;
  SELECT z.* INTO v_poz FROM public.ctc_profil_pozitii z WHERE z.profil_versiune_id = v_cfg.profil_versiune_id AND z.cod = p_pozitie_cod AND z.tip = 'generat';
  -- >>> 20270205a: înlocuiește rândul 20270130b de mai jos (păstrat în comentariu): (a) volumul poziției: al seriei (dacă e dată) și al configurației active
  -- 20270130b: IF v_tip IS NULL OR v_poz.id IS NULL OR v_poz.volum <> v_s.volum THEN
  IF v_tip IS NULL OR v_poz.id IS NULL OR (p_serie IS NOT NULL AND v_poz.volum <> v_s.volum) OR NOT (v_poz.volum = ANY (v_cfg.volume)) THEN
  -- <<< 20270205a
    RAISE EXCEPTION 'ctc: poziția % nu e o piesă generată a profilului configurației, în volumul seriei istorice', p_pozitie_cod USING ERRCODE = '22023';
  END IF;
  IF p_unitate IS NOT NULL THEN
    -- >>> 20270205a: înlocuiește rândul 20270130b de mai jos (păstrat în comentariu): (a) volumul unității = volumul poziției (seria poate lipsi)
    -- 20270130b: PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.id = p_unitate AND u.carte_id = v_carte AND u.stare = 'activa' AND u.volum = v_s.volum FOR KEY SHARE;
      PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.id = p_unitate AND u.carte_id = v_carte AND u.stare = 'activa' AND u.volum = v_poz.volum FOR KEY SHARE;
    -- <<< 20270205a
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
  -- >>> 20270205a: înlocuiește rândul 20270130b de mai jos (păstrat în comentariu): (a) volumul din poziție; seria poate lipsi
  -- 20270130b: VALUES (v_carte, v_s.volum, v_tip, v_poz.id, p_unitate, p_proba, 'import_istoric', v_s.id,
  VALUES (v_carte, v_poz.volum, v_tip, v_poz.id, p_unitate, p_proba, 'import_istoric', p_serie,
  -- <<< 20270205a
          -- >>> 20270205a: înlocuiește rândul 20270130b de mai jos (păstrat în comentariu): (c) rolurile = rolurile de bază ale poziției ∪ cele condiționate (proiectantul a semnat actul vechi)
          -- 20270130b: p_numar_tiparit, btrim(p_numar_canonic), 1, 'tiparit', v_poz.roluri_semnatari, auth.uid(), auth.uid())
                  p_numar_tiparit, btrim(p_numar_canonic), 1, 'tiparit', ARRAY(SELECT DISTINCT r FROM unnest(v_poz.roluri_semnatari || coalesce(p_roluri_extra, '{}')) r ORDER BY r), auth.uid(), auth.uid())
          -- <<< 20270205a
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
REVOKE ALL ON FUNCTION public.fn_ctc_registru_import_istoric_intern(uuid, bigint, text, bigint, bigint, text, text, bigint, text[]) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_registru_import_istoric_intern(uuid, bigint, text, bigint, bigint, text, text, bigint, text[]) IS 'CTC (intern S4b): corpul 20270130b al lui fn_ctc_registru_import_istoric + extinderile S4b (docs/ctc/S4_PVLA.md §2.9); chemat doar de ambalajul public și de RPC-urile PVLA. 20270205a.';

-- (d) AMBALAJ fn_ctc_registru_emite: aceeași semnătură, aceleași drepturi (CREATE OR REPLACE le păstrează); corpul 20270130b e în fn_ctc_registru_emite_intern. Pozițiile din
-- pozitii_ruta_s4 (p2_pvla, c_pvla; O definiție, fn_ctc_registru_optiuni) = 23514 „din fila PVLA”; restul pozițiilor = comportament neschimbat.
-- Verificarea de la început (dreptul pe carte + accesul la proiect) → ÎNCADRARE: ruta → funcția internă → FINAL; handlerul reverifică (20270130b).
CREATE OR REPLACE FUNCTION public.fn_ctc_registru_emite(p_cheie uuid, p_carte bigint, p_pozitie_cod text, p_unitate bigint, p_proba bigint, p_roluri_extra text[], p_tipareste boolean)
RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  v_carte := p_carte;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> ÎNCADRARE fn_ctc_registru_emite (20270205a): de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
    IF public.fn_ctc_registru_optiuni() -> 'pozitii_ruta_s4' ? p_pozitie_cod THEN
      RAISE EXCEPTION 'ctc: PVLA se emit / corectează / importă din fila PVLA' USING ERRCODE = '23514';
    END IF;
    v_d := public.fn_ctc_registru_emite_intern(p_cheie, p_carte, p_pozitie_cod, p_unitate, p_proba, p_roluri_extra, p_tipareste);
    -- FINAL fn_ctc_registru_emite: înaintea rezultatului, după toate lock-urile și scrierile funcției interne: dreptul pe carte și accesul REVERIFICATE
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RETURN v_d;
  -- ÎNCADRARE fn_ctc_registru_emite, handlerul: o eroare de după verificarea de la început se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile;
  -- altfel 42501 generic (nimic din starea cărții)
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_registru_emite
END $f$;

-- (d) AMBALAJ fn_ctc_registru_tipareste: aceeași semnătură, aceleași drepturi (CREATE OR REPLACE le păstrează); corpul 20270130b e în fn_ctc_registru_tipareste_intern. Pozițiile din
-- pozitii_ruta_s4 (p2_pvla, c_pvla; O definiție, fn_ctc_registru_optiuni) = 23514 „din fila PVLA”; restul pozițiilor = comportament neschimbat.
-- Verificarea de la început (dreptul pe carte + accesul la proiect) → ÎNCADRARE: ruta → funcția internă → FINAL; handlerul reverifică (20270130b).
CREATE OR REPLACE FUNCTION public.fn_ctc_registru_tipareste(p_cheie uuid, p_document bigint)
RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> ÎNCADRARE fn_ctc_registru_tipareste (20270205a): de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
    IF public.fn_ctc_registru_optiuni() -> 'pozitii_ruta_s4' ? (SELECT z.cod FROM public.ctc_registru_documente d JOIN public.ctc_profil_pozitii z ON z.id = d.pozitie_id WHERE d.id = p_document) THEN
      RAISE EXCEPTION 'ctc: PVLA se emit / corectează / importă din fila PVLA' USING ERRCODE = '23514';
    END IF;
    v_d := public.fn_ctc_registru_tipareste_intern(p_cheie, p_document);
    -- FINAL fn_ctc_registru_tipareste: înaintea rezultatului, după toate lock-urile și scrierile funcției interne: dreptul pe carte și accesul REVERIFICATE
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RETURN v_d;
  -- ÎNCADRARE fn_ctc_registru_tipareste, handlerul: o eroare de după verificarea de la început se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile;
  -- altfel 42501 generic (nimic din starea cărții)
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_registru_tipareste
END $f$;

-- (d) AMBALAJ fn_ctc_registru_versiune_noua: aceeași semnătură, aceleași drepturi (CREATE OR REPLACE le păstrează); corpul 20270130b e în fn_ctc_registru_versiune_noua_intern. Pozițiile din
-- pozitii_ruta_s4 (p2_pvla, c_pvla; O definiție, fn_ctc_registru_optiuni) = 23514 „din fila PVLA”; restul pozițiilor = comportament neschimbat.
-- Verificarea de la început (dreptul pe carte + accesul la proiect) → ÎNCADRARE: ruta → funcția internă → FINAL; handlerul reverifică (20270130b).
CREATE OR REPLACE FUNCTION public.fn_ctc_registru_versiune_noua(p_cheie uuid, p_document bigint, p_motiv text)
RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> ÎNCADRARE fn_ctc_registru_versiune_noua (20270205a): de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
    IF public.fn_ctc_registru_optiuni() -> 'pozitii_ruta_s4' ? (SELECT z.cod FROM public.ctc_registru_documente d JOIN public.ctc_profil_pozitii z ON z.id = d.pozitie_id WHERE d.id = p_document) THEN
      RAISE EXCEPTION 'ctc: PVLA se emit / corectează / importă din fila PVLA' USING ERRCODE = '23514';
    END IF;
    v_d := public.fn_ctc_registru_versiune_noua_intern(p_cheie, p_document, p_motiv, NULL);
    -- FINAL fn_ctc_registru_versiune_noua: înaintea rezultatului, după toate lock-urile și scrierile funcției interne: dreptul pe carte și accesul REVERIFICATE
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RETURN v_d;
  -- ÎNCADRARE fn_ctc_registru_versiune_noua, handlerul: o eroare de după verificarea de la început se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile;
  -- altfel 42501 generic (nimic din starea cărții)
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_registru_versiune_noua
END $f$;

-- (d) AMBALAJ fn_ctc_registru_import_istoric: aceeași semnătură, aceleași drepturi (CREATE OR REPLACE le păstrează); corpul 20270130b e în fn_ctc_registru_import_istoric_intern. Pozițiile din
-- pozitii_ruta_s4 (p2_pvla, c_pvla; O definiție, fn_ctc_registru_optiuni) = 23514 „din fila PVLA”; restul pozițiilor = comportament neschimbat.
-- Verificarea de la început (dreptul pe carte + accesul la proiect) → ÎNCADRARE: ruta → funcția internă → FINAL; handlerul reverifică (20270130b).
CREATE OR REPLACE FUNCTION public.fn_ctc_registru_import_istoric(p_cheie uuid, p_serie bigint, p_pozitie_cod text, p_unitate bigint, p_proba bigint,
                                                     p_numar_tiparit text, p_numar_canonic text)
RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
  SELECT s.carte_id INTO v_carte FROM public.ctc_registru_serii s WHERE s.id = p_serie;
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
  END IF;
  -- >>> ÎNCADRARE fn_ctc_registru_import_istoric (20270205a): de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
    IF public.fn_ctc_registru_optiuni() -> 'pozitii_ruta_s4' ? p_pozitie_cod THEN
      RAISE EXCEPTION 'ctc: PVLA se emit / corectează / importă din fila PVLA' USING ERRCODE = '23514';
    END IF;
    v_d := public.fn_ctc_registru_import_istoric_intern(p_cheie, p_serie, p_pozitie_cod, p_unitate, p_proba, p_numar_tiparit, p_numar_canonic, v_carte, NULL);
    -- FINAL fn_ctc_registru_import_istoric: înaintea rezultatului, după toate lock-urile și scrierile funcției interne: dreptul pe carte și accesul REVERIFICATE
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RETURN v_d;
  -- ÎNCADRARE fn_ctc_registru_import_istoric, handlerul: o eroare de după verificarea de la început se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile;
  -- altfel 42501 generic (nimic din starea cărții)
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN
      RAISE EXCEPTION 'ctc: registrul cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_registru_import_istoric
END $f$;

-- (a) CHECK-ul formei: la import_istoric seria / numărul tipărit / numărul canonic sunt toate prezente SAU toate lipsă (PV istoric fără număr, §2.9 a)
ALTER TABLE public.ctc_registru_documente DROP CONSTRAINT ctc_registru_documente_forma_ck;
ALTER TABLE public.ctc_registru_documente ADD CONSTRAINT ctc_registru_documente_forma_ck CHECK (
    (origine = 'emis' AND stare IN ('ciorna', 'anulat') AND versiune = 1 AND politica IS NULL AND configuratie_id IS NULL AND serie_id IS NULL AND numar IS NULL
       AND numar_tiparit IS NULL AND numar_canonic IS NULL)
    OR (origine = 'emis' AND stare <> 'ciorna' AND politica IS NOT NULL AND configuratie_id IS NOT NULL AND numar_tiparit IS NULL AND numar_canonic IS NULL
       AND ((politica = 'fara_numar') = (serie_id IS NULL)) AND ((serie_id IS NULL) = (numar IS NULL)))
    OR (origine = 'import_istoric' AND stare <> 'ciorna' AND politica IS NULL AND configuratie_id IS NULL AND numar IS NULL
       AND ((serie_id IS NOT NULL AND numar_tiparit IS NOT NULL AND numar_canonic IS NOT NULL)
            OR (serie_id IS NULL AND numar_tiparit IS NULL AND numar_canonic IS NULL))));

-- ─── 3. Listele S4b: O SINGURĂ definiție pentru CHECK-uri, gărzi, RPC-uri și ecran (L19) ─────────────────────────────────────────────────────
CREATE FUNCTION public.fn_ctc_pvla_registru_optiuni() RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT jsonb_build_object(
    'stari', jsonb_build_array('ciorna', 'verificata', 'tiparita', 'abandonata'),
    'origini', jsonb_build_array('emis', 'restanta', 'import_istoric'),
    'profiluri_validare', jsonb_build_array('emitere', 'corectura_import', 'import_istoric'),
    'localizari', jsonb_build_array('interval', 'punct', 'obiect', 'ca_in_document'),
    'participari', jsonb_build_array('a_participat', 'absent_sondaj', 'nu_se_aplica', 'necunoscut'),
    'tipuri_corectie', jsonb_build_array('continut', 'rectificare_transcriere'),
    'roluri_externe', jsonb_build_array('diriginte', 'proiectant', 'isc'),
    'interpretari_tipuri', jsonb_build_array('sector', 'suduri', 'subtraversare', 'lant_obiect', 'echivalare_lansare', 'varianta_aleasa'),
    'interpretari_surse', jsonb_build_array('jurnal_santier', 'pachet_lansare', 'schema_S1', 'scan', 'confirmare_ctc'),
    'pachet_stari', jsonb_build_array('deschis', 'tiparit', 'abandonat'),
    'sablon_stari', jsonb_build_array('propus', 'aprobat_ctc_rte', 'aprobat', 'respins', 'inlocuit'),
    'sablon_tranzitii', jsonb_build_array('propus>aprobat_ctc_rte', 'propus>respins', 'aprobat_ctc_rte>aprobat', 'aprobat_ctc_rte>respins', 'aprobat>inlocuit'),
    'sablon_pasi', jsonb_build_array('confirma_rte', 'aproba', 'respinge'),
    'import_tipuri', jsonb_build_array('la_sl', 'scan', 'compilat'),
    'import_stari', jsonb_build_array('citit', 'confirmat', 'promovat', 'dublura_identica', 'varianta', 'respins'),
    'import_decizii', jsonb_build_array('confirmat', 'dublura_identica', 'varianta', 'respins'),
    'import_surse_stari', jsonb_build_array('incompleta', 'reconciliata'),
    'pagini_clasificari', jsonb_build_array('parte_din_document', 'dublura', 'pagina_fara_pv', 'incerta'),
    'forme_canonice', jsonb_build_object('cifre_A', 'A'),
    'pozitie_pe_volum', jsonb_build_object('conducta', 'p2_pvla'),
    'pozitie_implicita', 'c_pvla',
    'rubrici', jsonb_build_array('nr', 'data', 'faza', 'identificare', 'proiect_nr', 'planse', 'dispozitie_nr', 'dispozitie_data', 'concluzii', 'se_poate_trece_la'),
    'rubrici_necompletat_import', jsonb_build_array('nr', 'data', 'faza', 'identificare', 'proiect_nr', 'planse', 'dispozitie_nr', 'dispozitie_data', 'concluzii', 'se_poate_trece_la'),
    'campuri_ciorna', jsonb_build_array('unitate_id', 'lant', 'faza_cod', 'obiect', 'subtraversare_id', 'origine', 'data_planificata', 'data_inceput', 'data_sfarsit',
                                        'localizare', 'cantitati', 'teava', 'planse', 'dispozitie_santier', 'proiectant_participare', 'anunt', 'proiect_nr',
                                        'observatii', 'semnatari_alesi', 'suduri', 'tip_corectie', 'dovada', 'motiv', 'interpretari_reconfirmate', 'texte_act'),
    'teava_chei', jsonb_build_array('dn', 'de_mm', 'grosimi_mm', 'marca', 'dn_tub'),
    'maxime', jsonb_build_object('motiv', 500, 'dovada', 500, 'observatii', 2000, 'nume', 200, 'planse', 5, 'ancora', 150, 'fisier', 500, 'suduri', 2000),
    'operatii', jsonb_build_array('ciorna_salveaza', 'ciorna_abandoneaza', 'verifica', 'tipareste', 'pachet_creeaza', 'pachet_membru', 'pachet_tipareste',
                                  'pachet_abandoneaza', 'corectura_deschide', 'interpretare_confirma', 'anexa_leaga', 'anexa_retrage', 'semnatar_extern_adauga',
                                  'semnatar_extern_retrage', 'bifa_externa_asociaza', 'sablon_propune', 'sablon_decide', 'artefact_inregistreaza', 'serie_pornire',
                                  'import_sursa', 'import_rand', 'import_decide', 'import_promoveaza', 'import_reconciliaza'))
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_registru_optiuni() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_registru_optiuni() TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_registru_optiuni() IS 'CTC (S4b): listele registrului PVLA — stările PV-ului, originile, profilurile de validare, localizările, participarea proiectantului, interpretările, pachetele, șabloanele, importul, formele canonice ale seriei, rubricile manifestului, câmpurile ciornei, operațiile. Singura definiție; o citesc CHECK-urile, gărzile, RPC-urile și ecranul. 20270205a.';

CREATE FUNCTION public.fn_ctc_pvla_registru_lista(p_cheie text) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT CASE jsonb_typeof(public.fn_ctc_pvla_registru_optiuni() -> p_cheie)
    WHEN 'array' THEN ARRAY(SELECT jsonb_array_elements_text(public.fn_ctc_pvla_registru_optiuni() -> p_cheie))
    WHEN 'object' THEN ARRAY(SELECT jsonb_object_keys(public.fn_ctc_pvla_registru_optiuni() -> p_cheie))
    ELSE ARRAY[]::text[] END
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_registru_lista(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_registru_lista(text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_registru_lista(text) IS 'CTC (S4b): o listă din fn_ctc_pvla_registru_optiuni ca text[] (elementele unui tablou / cheile unui obiect; altceva = listă goală). 20270205a.';

-- (b) componenta numerică a unui număr canonic istoric după forma CONFIRMATĂ (listă albă, nu expresie de la client); nepotrivire / depășire = NULL (necunoscut)
CREATE FUNCTION public.fn_ctc_registru_componenta(p_numar text, p_forma text) RETURNS integer
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT CASE WHEN p_forma = 'cifre_A' AND p_numar ~ '^[1-9][0-9]{0,9}A$' AND left(p_numar, -1)::numeric <= 2147483647 THEN left(p_numar, -1)::integer END
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_componenta(text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_componenta(text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_registru_componenta(text, text) IS 'CTC (S4b, §2.9 b): componenta numerică a unui număr canonic istoric după forma confirmată (cifre_A = „<cifre>A”); altă formă = NULL (necunoscut). Singura definiție. 20270205a.';

-- ─── 4. Tabelele S4b (scriere doar prin RPC-uri; proveniența din auth.uid() în gărzi BEFORE; fără DELETE / TRUNCATE) ──────────────────────────
CREATE TABLE public.ctc_pvla_registru_intentii (
  cheie      uuid PRIMARY KEY,
  operatie   text NOT NULL CONSTRAINT ctc_pvla_registru_intentii_operatie_ck CHECK (operatie = ANY (public.fn_ctc_pvla_registru_lista('operatii'))),
  amprenta   text NOT NULL CONSTRAINT ctc_pvla_registru_intentii_amprenta_ck CHECK (amprenta ~ '^[0-9a-f]{32}$'),
  rezultat   jsonb,
  proiect_id bigint,
  creat_de   uuid NOT NULL,
  creat_la   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.ctc_pvla_registru_intentii IS '[CTC S4b] Cheile de intenție ale scrierilor din registrul PVLA (L04 / L05): operația, amprenta cererii, rezultatul și proiectul cărții (scrise o dată, de RPC). Retry cu aceeași cheie = același rezultat; altă cerere pe aceeași cheie = CT409. 20270205a.';

-- (b) seria emiterilor noi care CONTINUĂ o serie istorică a aceleiași cărți și volum (decizia 1A): o singură pornire, confirmată de CTC
CREATE TABLE public.ctc_registru_serii_continuare (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id           bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id         bigint NOT NULL,
  volum              text NOT NULL CONSTRAINT ctc_registru_serii_continuare_volum_ck CHECK (public.fn_ctc_config_optiuni() -> 'volume' ? volum),
  serie_id           bigint NOT NULL,
  continua_serie_id  bigint NOT NULL,
  forma_canonica     text NOT NULL CONSTRAINT ctc_registru_serii_continuare_forma_ck CHECK (forma_canonica = ANY (public.fn_ctc_pvla_registru_lista('forme_canonice'))),
  sufix_tiparit      text NOT NULL CONSTRAINT ctc_registru_serii_continuare_sufix_ck CHECK (sufix_tiparit = (public.fn_ctc_pvla_registru_optiuni() -> 'forme_canonice' ->> forma_canonica)),
  ultimul_pe_hartie  integer NOT NULL CONSTRAINT ctc_registru_serii_continuare_ultimul_ck CHECK (ultimul_pe_hartie > 0),
  motiv              text NOT NULL CONSTRAINT ctc_registru_serii_continuare_motiv_ck CHECK (motiv ~ '[^[:space:]]' AND motiv !~ '[[:cntrl:]]' AND length(motiv) <= 500),
  creat_de           uuid NOT NULL,
  creat_la           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_registru_serii_continuare_serie_fk FOREIGN KEY (serie_id, carte_id) REFERENCES public.ctc_registru_serii (id, carte_id),
  CONSTRAINT ctc_registru_serii_continuare_istorica_fk FOREIGN KEY (continua_serie_id, carte_id) REFERENCES public.ctc_registru_serii (id, carte_id),
  CONSTRAINT ctc_registru_serii_continuare_serie_uq UNIQUE (serie_id),
  CONSTRAINT ctc_registru_serii_continuare_istorica_uq UNIQUE (continua_serie_id),
  CONSTRAINT ctc_registru_serii_continuare_diferite_ck CHECK (serie_id <> continua_serie_id)
);
COMMENT ON TABLE public.ctc_registru_serii_continuare IS '[CTC S4b] Seria emiterilor noi care continuă seria istorică „A” (decizia 1A): forma canonică confirmată, sufixul tipărit, ultimul număr dat pe hârtie (de la care pornește contorul, o singură dată, fn_ctc_pvla_serie_pornire). Imuabil. 20270205a.';

CREATE TABLE public.ctc_carte_semnatari_externi (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id         bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id       bigint NOT NULL,
  rol              text NOT NULL CONSTRAINT ctc_carte_semnatari_externi_rol_ck CHECK (rol = ANY (public.fn_ctc_pvla_registru_lista('roluri_externe'))),
  volum            text NOT NULL CONSTRAINT ctc_carte_semnatari_externi_volum_ck CHECK (public.fn_ctc_config_optiuni() -> 'volume' ? volum),
  nume             text NOT NULL CONSTRAINT ctc_carte_semnatari_externi_nume_ck CHECK (nume ~ '[^[:space:]]' AND nume !~ '^[[:space:]]|[[:space:]]$' AND nume !~ '[[:cntrl:]]' AND length(nume) <= 200),
  de_la            date NOT NULL,
  pana_la          date CONSTRAINT ctc_carte_semnatari_externi_perioada_ck CHECK (pana_la IS NULL OR pana_la >= de_la),
  stare            text NOT NULL DEFAULT 'activa' CONSTRAINT ctc_carte_semnatari_externi_stare_ck CHECK (stare IN ('activa', 'retrasa')),
  motiv            text NOT NULL CONSTRAINT ctc_carte_semnatari_externi_motiv_ck CHECK (motiv ~ '[^[:space:]]' AND motiv !~ '[[:cntrl:]]' AND length(motiv) <= 500),
  motiv_retragere  text CONSTRAINT ctc_carte_semnatari_externi_motiv_retr_ck CHECK (motiv_retragere IS NULL OR (motiv_retragere ~ '[^[:space:]]' AND motiv_retragere !~ '[[:cntrl:]]' AND length(motiv_retragere) <= 500)),
  creat_de         uuid NOT NULL,
  creat_la         timestamptz NOT NULL DEFAULT now(),
  retras_de        uuid,
  retras_la        timestamptz,
  CONSTRAINT ctc_carte_semnatari_externi_retras_ck CHECK ((stare = 'retrasa') = (motiv_retragere IS NOT NULL AND retras_de IS NOT NULL AND retras_la IS NOT NULL)),
  CONSTRAINT ctc_carte_semnatari_externi_id_carte_uq UNIQUE (id, carte_id)
);
CREATE INDEX ctc_carte_semnatari_externi_carte_ix ON public.ctc_carte_semnatari_externi (carte_id, rol, volum, id);
COMMENT ON TABLE public.ctc_carte_semnatari_externi IS '[CTC S4b] Semnatarii externi ai cărții (diriginte / proiectant / ISC) pe volum și perioadă — sursa numelor din subsolul PVLA pentru rolurile fără decizie HR (§2.8). Retragere cu motiv, fără ștergere. Numele stau în BD, nu în repo. 20270205a.';

CREATE TABLE public.ctc_pvla_sabloane (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id          bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id        bigint NOT NULL,
  cale              text NOT NULL CONSTRAINT ctc_pvla_sabloane_cale_ck CHECK (cale ~ '^sabloane/pvla/[0-9]{1,18}/[A-Za-z0-9][A-Za-z0-9._-]{0,80}[.]docx$'),
  sha256            text NOT NULL CONSTRAINT ctc_pvla_sabloane_sha_ck CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  cu_proiectant     boolean NOT NULL,
  versiune          integer NOT NULL CONSTRAINT ctc_pvla_sabloane_versiune_ck CHECK (versiune >= 1),
  stare             text NOT NULL CONSTRAINT ctc_pvla_sabloane_stare_ck CHECK (stare = ANY (public.fn_ctc_pvla_registru_lista('sablon_stari'))),
  motiv             text NOT NULL CONSTRAINT ctc_pvla_sabloane_motiv_ck CHECK (motiv ~ '[^[:space:]]' AND motiv !~ '[[:cntrl:]]' AND length(motiv) <= 500),
  creat_de          uuid NOT NULL,
  creat_la          timestamptz NOT NULL DEFAULT now(),
  rte_de            uuid,
  rte_la            timestamptz,
  aprobat_de        uuid,
  aprobat_la        timestamptz,
  respins_de        uuid,
  respins_la        timestamptz,
  motiv_respingere  text CONSTRAINT ctc_pvla_sabloane_motiv_resp_ck CHECK (motiv_respingere IS NULL OR (motiv_respingere ~ '[^[:space:]]' AND motiv_respingere !~ '[[:cntrl:]]' AND length(motiv_respingere) <= 500)),
  inlocuit_la       timestamptz,
  CONSTRAINT ctc_pvla_sabloane_rte_ck CHECK ((rte_de IS NULL) = (rte_la IS NULL) AND ((rte_de IS NOT NULL) = (stare IN ('aprobat_ctc_rte', 'aprobat', 'inlocuit') OR (stare = 'respins' AND rte_de IS NOT NULL)))),
  CONSTRAINT ctc_pvla_sabloane_aprobat_ck CHECK ((aprobat_de IS NULL) = (aprobat_la IS NULL) AND ((aprobat_de IS NOT NULL) = (stare IN ('aprobat', 'inlocuit')))),
  CONSTRAINT ctc_pvla_sabloane_respins_ck CHECK ((respins_de IS NULL) = (respins_la IS NULL) AND ((respins_de IS NOT NULL) = (stare = 'respins')) AND ((motiv_respingere IS NOT NULL) = (stare = 'respins'))),
  CONSTRAINT ctc_pvla_sabloane_inlocuit_ck CHECK ((inlocuit_la IS NOT NULL) = (stare = 'inlocuit')),
  CONSTRAINT ctc_pvla_sabloane_cale_uq UNIQUE (cale),
  CONSTRAINT ctc_pvla_sabloane_versiune_uq UNIQUE (carte_id, cu_proiectant, versiune),
  CONSTRAINT ctc_pvla_sabloane_id_carte_uq UNIQUE (id, carte_id)
);
CREATE UNIQUE INDEX ctc_pvla_sabloane_aprobat_uq ON public.ctc_pvla_sabloane (carte_id, cu_proiectant) WHERE stare = 'aprobat';
CREATE UNIQUE INDEX ctc_pvla_sabloane_in_lucru_uq ON public.ctc_pvla_sabloane (carte_id, cu_proiectant) WHERE stare IN ('propus', 'aprobat_ctc_rte');
COMMENT ON TABLE public.ctc_pvla_sabloane IS '[CTC S4b] Șabloanele DOCX ale PVLA pe carte (4 roluri / 5 roluri cu proiectantul), cu sha256, versionate și aprobate ca textele (D12: CTC propune, RTE confirmă, MP aprobă); o aprobare nouă face versiunea veche „inlocuit”. Fișierul stă în ctc-documente (sabloane/pvla/<carte>/…), nesuprascris. 20270205a.';

CREATE TABLE public.ctc_pvla_pachete (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id        bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id      bigint NOT NULL,
  unitate_id      bigint NOT NULL REFERENCES public.ctc_carte_unitati(id),
  volum           text NOT NULL CONSTRAINT ctc_pvla_pachete_volum_ck CHECK (public.fn_ctc_config_optiuni() -> 'volume' ? volum),
  data            date NOT NULL,
  localizare      text CONSTRAINT ctc_pvla_pachete_localizare_ck CHECK (localizare IS NULL OR (localizare ~ '[^[:space:]]' AND localizare !~ '[[:cntrl:]]' AND length(localizare) <= 200)),
  stare           text NOT NULL DEFAULT 'deschis' CONSTRAINT ctc_pvla_pachete_stare_ck CHECK (stare = ANY (public.fn_ctc_pvla_registru_lista('pachet_stari'))),
  manifest        jsonb,
  motiv           text CONSTRAINT ctc_pvla_pachete_motiv_ck CHECK (motiv IS NULL OR (motiv ~ '[^[:space:]]' AND motiv !~ '[[:cntrl:]]' AND length(motiv) <= 500)),
  versiune        integer NOT NULL DEFAULT 1 CONSTRAINT ctc_pvla_pachete_versiune_ck CHECK (versiune >= 1),
  creat_de        uuid NOT NULL,
  creat_la        timestamptz NOT NULL DEFAULT now(),
  actualizat_de   uuid NOT NULL,
  actualizat_la   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_pvla_pachete_manifest_ck CHECK ((stare = 'tiparit') = (manifest IS NOT NULL)),
  CONSTRAINT ctc_pvla_pachete_abandon_ck CHECK (stare <> 'abandonat' OR motiv IS NOT NULL),
  CONSTRAINT ctc_pvla_pachete_id_carte_uq UNIQUE (id, carte_id)
);
CREATE INDEX ctc_pvla_pachete_carte_ix ON public.ctc_pvla_pachete (carte_id, data, id);
COMMENT ON TABLE public.ctc_pvla_pachete IS '[CTC S4b] Pachetul zilei (§2.6): PV-urile unei zile pe o unitate, tipărite împreună cu numere consecutive în ordinea fazelor; manifestul (imuabil) = lista PV-urilor cu documentul, numărul, câmpurile redate și semnatarii. 20270205a.';

CREATE TABLE public.ctc_pvla_import_surse (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id   bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id bigint NOT NULL,
  fisier     text NOT NULL CONSTRAINT ctc_pvla_import_surse_fisier_ck CHECK (fisier ~ '[^[:space:]]' AND fisier !~ '[[:cntrl:]]' AND length(fisier) <= 500),
  sha256     text NOT NULL CONSTRAINT ctc_pvla_import_surse_sha_ck CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  tip        text NOT NULL CONSTRAINT ctc_pvla_import_surse_tip_ck CHECK (tip = ANY (public.fn_ctc_pvla_registru_lista('import_tipuri'))),
  numitor    integer NOT NULL CONSTRAINT ctc_pvla_import_surse_numitor_ck CHECK (numitor > 0),
  stare      text NOT NULL DEFAULT 'incompleta' CONSTRAINT ctc_pvla_import_surse_stare_ck CHECK (stare = ANY (public.fn_ctc_pvla_registru_lista('import_surse_stari'))),
  pagini     jsonb NOT NULL DEFAULT '[]'::jsonb CONSTRAINT ctc_pvla_import_surse_pagini_ck CHECK (jsonb_typeof(pagini) = 'array'),
  creat_de   uuid NOT NULL,
  creat_la   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_pvla_import_surse_sha_uq UNIQUE (carte_id, sha256),
  CONSTRAINT ctc_pvla_import_surse_id_carte_uq UNIQUE (id, carte_id)
);
COMMENT ON TABLE public.ctc_pvla_import_surse IS '[CTC S4b] Zona de import (§2.10): o sursă = un fișier (sha256) al cărții — „la SL”, scan sau compilație — cu numitorul declarat (nr. crt. / pagini); același fișier încărcat a doua oară refolosește intrările (L16). Reconcilierea = toate ancorele / paginile cu stare finală. 20270205a.';

CREATE TABLE public.ctc_pvla_import_randuri (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id         bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id       bigint NOT NULL,
  sursa_id         bigint NOT NULL,
  ancora           text NOT NULL CONSTRAINT ctc_pvla_import_randuri_ancora_ck CHECK (ancora ~ '[^[:space:]]' AND ancora !~ '[[:cntrl:]]' AND length(ancora) <= 150),
  texte_brute      jsonb NOT NULL CONSTRAINT ctc_pvla_import_randuri_texte_ck CHECK (jsonb_typeof(texte_brute) = 'object'),
  valori           jsonb NOT NULL CONSTRAINT ctc_pvla_import_randuri_valori_ck CHECK (jsonb_typeof(valori) = 'object'),
  incertitudini    jsonb NOT NULL CONSTRAINT ctc_pvla_import_randuri_incert_ck CHECK (jsonb_typeof(incertitudini) = 'array'),
  cheie_semantica  text NOT NULL CONSTRAINT ctc_pvla_import_randuri_cheie_ck CHECK (cheie_semantica ~ '^[0-9a-f]{32}$'),
  grup_varianta    uuid,
  referinta_id     bigint REFERENCES public.ctc_pvla_import_randuri(id),
  stare            text NOT NULL DEFAULT 'citit' CONSTRAINT ctc_pvla_import_randuri_stare_ck CHECK (stare = ANY (public.fn_ctc_pvla_registru_lista('import_stari'))),
  motiv            text CONSTRAINT ctc_pvla_import_randuri_motiv_ck CHECK (motiv IS NULL OR (motiv ~ '[^[:space:]]' AND motiv !~ '[[:cntrl:]]' AND length(motiv) <= 500)),
  document_id      bigint REFERENCES public.ctc_registru_documente(id),
  versiune         integer NOT NULL DEFAULT 1 CONSTRAINT ctc_pvla_import_randuri_versiune_ck CHECK (versiune >= 1),
  creat_de         uuid NOT NULL,
  creat_la         timestamptz NOT NULL DEFAULT now(),
  actualizat_de    uuid NOT NULL,
  actualizat_la    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_pvla_import_randuri_sursa_fk FOREIGN KEY (sursa_id, carte_id) REFERENCES public.ctc_pvla_import_surse (id, carte_id),
  CONSTRAINT ctc_pvla_import_randuri_ancora_uq UNIQUE (sursa_id, ancora),
  CONSTRAINT ctc_pvla_import_randuri_id_carte_uq UNIQUE (id, carte_id),
  CONSTRAINT ctc_pvla_import_randuri_promovat_ck CHECK ((stare = 'promovat') = (document_id IS NOT NULL)),
  CONSTRAINT ctc_pvla_import_randuri_dublura_ck CHECK (stare <> 'dublura_identica' OR referinta_id IS NOT NULL),
  CONSTRAINT ctc_pvla_import_randuri_varianta_ck CHECK (stare <> 'varianta' OR grup_varianta IS NOT NULL),
  CONSTRAINT ctc_pvla_import_randuri_respins_ck CHECK (stare <> 'respins' OR motiv IS NOT NULL)
);
CREATE INDEX ctc_pvla_import_randuri_sursa_ix ON public.ctc_pvla_import_randuri (sursa_id, stare, id);
CREATE INDEX ctc_pvla_import_randuri_cheie_ix ON public.ctc_pvla_import_randuri (carte_id, cheie_semantica);
COMMENT ON TABLE public.ctc_pvla_import_randuri IS '[CTC S4b] Zona de import (§2.10): o ancoră = un PV din sursă, cu textele brute întregi, valorile citite NULLABLE (nimic inventat), incertitudinile, cheia semantică (md5 pe textele normalizate) și starea finală (citit → confirmat → promovat / dublura_identica / varianta / respins). 20270205a.';

-- PV-ul: un rând pe versiune de document (ciornă → verificat de CTC → tipărit); conținutul e înghețat la tipărire (interpretările stau separat, §2.5)
CREATE TABLE public.ctc_pvla (
  id                        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id                  bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id                bigint NOT NULL,
  profil_versiune_id        bigint NOT NULL REFERENCES public.ctc_profil_versiuni(id),
  unitate_id                bigint NOT NULL REFERENCES public.ctc_carte_unitati(id),
  volum                     text NOT NULL CONSTRAINT ctc_pvla_volum_ck CHECK (public.fn_ctc_config_optiuni() -> 'volume' ? volum),
  document_id               bigint REFERENCES public.ctc_registru_documente(id),
  corecteaza_document_id    bigint REFERENCES public.ctc_registru_documente(id),
  pachet_id                 bigint,
  import_rand_id            bigint,
  origine                   text NOT NULL CONSTRAINT ctc_pvla_origine_ck CHECK (origine = ANY (public.fn_ctc_pvla_registru_lista('origini'))),
  profil_validare           text NOT NULL CONSTRAINT ctc_pvla_profil_ck CHECK (profil_validare = ANY (public.fn_ctc_pvla_registru_lista('profiluri_validare'))),
  faza_cod                  text NOT NULL,
  lant                      text,
  obiect                    text,
  subtraversare_id          bigint REFERENCES public.ctc_subtraversari(id),
  subtraversare_fotografie  jsonb,
  data_planificata          date,
  data_inceput              date,
  data_sfarsit              date,
  localizare                jsonb CONSTRAINT ctc_pvla_localizare_ck CHECK (localizare IS NULL OR (jsonb_typeof(localizare) = 'object' AND (localizare ->> 'tip') = ANY (public.fn_ctc_pvla_registru_lista('localizari')))),
  cantitati                 jsonb NOT NULL DEFAULT '{}'::jsonb CONSTRAINT ctc_pvla_cantitati_ck CHECK (jsonb_typeof(cantitati) = 'object'),
  teava                     jsonb CONSTRAINT ctc_pvla_teava_ck CHECK (teava IS NULL OR jsonb_typeof(teava) = 'object'),
  planse                    text[] CONSTRAINT ctc_pvla_planse_ck CHECK (planse IS NULL OR (array_position(planse, NULL) IS NULL AND cardinality(planse) BETWEEN 1 AND 5)),
  dispozitie_santier        jsonb CONSTRAINT ctc_pvla_dispozitie_ck CHECK (dispozitie_santier IS NULL OR jsonb_typeof(dispozitie_santier) = 'object'),
  proiectant_participare    text NOT NULL DEFAULT 'necunoscut' CONSTRAINT ctc_pvla_participare_ck CHECK (proiectant_participare = ANY (public.fn_ctc_pvla_registru_lista('participari'))),
  anunt                     jsonb CONSTRAINT ctc_pvla_anunt_ck CHECK (anunt IS NULL OR jsonb_typeof(anunt) = 'object'),
  proiect_nr                text CONSTRAINT ctc_pvla_proiect_nr_ck CHECK (proiect_nr IS NULL OR (proiect_nr ~ '[^[:space:]]' AND proiect_nr !~ '[[:cntrl:]]' AND length(proiect_nr) <= 120)),
  observatii                text CONSTRAINT ctc_pvla_observatii_ck CHECK (observatii IS NULL OR (observatii ~ '[^[:space:]]' AND length(observatii) <= 2000)),
  semnatari_alesi           jsonb NOT NULL DEFAULT '{}'::jsonb CONSTRAINT ctc_pvla_alesi_ck CHECK (jsonb_typeof(semnatari_alesi) = 'object'),
  texte_act                 jsonb CONSTRAINT ctc_pvla_texte_act_ck CHECK (texte_act IS NULL OR jsonb_typeof(texte_act) = 'object'),
  tip_corectie              text CONSTRAINT ctc_pvla_tip_corectie_ck CHECK (tip_corectie IS NULL OR tip_corectie = ANY (public.fn_ctc_pvla_registru_lista('tipuri_corectie'))),
  motiv                     text CONSTRAINT ctc_pvla_motiv_ck CHECK (motiv IS NULL OR (motiv ~ '[^[:space:]]' AND motiv !~ '[[:cntrl:]]' AND length(motiv) <= 450)),
  dovada                    text CONSTRAINT ctc_pvla_dovada_ck CHECK (dovada IS NULL OR (dovada ~ '[^[:space:]]' AND dovada !~ '[[:cntrl:]]' AND length(dovada) <= 500)),
  interpretari_reconfirmate bigint[] NOT NULL DEFAULT '{}'::bigint[],
  -- fixate la verificare (ieșiri ale verificării, nu intrări ale amprentei)
  text_id                   bigint REFERENCES public.ctc_pvla_texte(id),
  reguli_id                 bigint REFERENCES public.ctc_pvla_reguli(id),
  sablon_id                 bigint REFERENCES public.ctc_pvla_sabloane(id),
  sablon_sha256             text CONSTRAINT ctc_pvla_sablon_sha_ck CHECK (sablon_sha256 IS NULL OR sablon_sha256 ~ '^[0-9a-f]{64}$'),
  titlu                     text,
  concluzie                 text,
  se_poate_trece_la         text,
  semnatari_fotografie      jsonb CONSTRAINT ctc_pvla_foto_ck CHECK (semnatari_fotografie IS NULL OR jsonb_typeof(semnatari_fotografie) = 'object'),
  amprenta                  text CONSTRAINT ctc_pvla_amprenta_ck CHECK (amprenta IS NULL OR amprenta ~ '^[0-9a-f]{32}$'),
  verificat_de              uuid,
  verificat_la              timestamptz,
  manifest                  jsonb,
  stare                     text NOT NULL DEFAULT 'ciorna' CONSTRAINT ctc_pvla_stare_ck CHECK (stare = ANY (public.fn_ctc_pvla_registru_lista('stari'))),
  versiune                  integer NOT NULL DEFAULT 1 CONSTRAINT ctc_pvla_versiune_ck CHECK (versiune >= 1),
  creat_de                  uuid NOT NULL,
  creat_la                  timestamptz NOT NULL DEFAULT now(),
  actualizat_de             uuid NOT NULL,
  actualizat_la             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_pvla_faza_fk FOREIGN KEY (profil_versiune_id, faza_cod) REFERENCES public.ctc_pvla_faze (profil_versiune_id, cod),
  CONSTRAINT ctc_pvla_pas_fk FOREIGN KEY (profil_versiune_id, lant, faza_cod, obiect) REFERENCES public.ctc_pvla_lanturi (profil_versiune_id, lant, faza_cod, obiect) MATCH SIMPLE,
  CONSTRAINT ctc_pvla_pachet_fk FOREIGN KEY (pachet_id, carte_id) REFERENCES public.ctc_pvla_pachete (id, carte_id),
  CONSTRAINT ctc_pvla_import_fk FOREIGN KEY (import_rand_id, carte_id) REFERENCES public.ctc_pvla_import_randuri (id, carte_id),
  CONSTRAINT ctc_pvla_document_uq UNIQUE (document_id),
  CONSTRAINT ctc_pvla_import_uq UNIQUE (import_rand_id),
  CONSTRAINT ctc_pvla_id_carte_uq UNIQUE (id, carte_id),
  CONSTRAINT ctc_pvla_date_ck CHECK (data_inceput IS NULL OR data_sfarsit IS NULL OR data_sfarsit >= data_inceput),
  CONSTRAINT ctc_pvla_tiparit_ck CHECK ((stare = 'tiparita') = (document_id IS NOT NULL AND manifest IS NOT NULL)),
  CONSTRAINT ctc_pvla_verificat_ck CHECK ((stare IN ('verificata', 'tiparita')) = (amprenta IS NOT NULL AND verificat_de IS NOT NULL AND verificat_la IS NOT NULL AND semnatari_fotografie IS NOT NULL)),
  CONSTRAINT ctc_pvla_abandon_ck CHECK (stare <> 'abandonata' OR motiv IS NOT NULL),
  CONSTRAINT ctc_pvla_corectura_pachet_ck CHECK (corecteaza_document_id IS NULL OR pachet_id IS NULL),
  CONSTRAINT ctc_pvla_corectura_motiv_ck CHECK (corecteaza_document_id IS NULL OR (motiv IS NOT NULL AND tip_corectie IS NOT NULL)),
  CONSTRAINT ctc_pvla_corectura_dovada_ck CHECK (tip_corectie IS DISTINCT FROM 'rectificare_transcriere' OR dovada IS NOT NULL OR stare IN ('ciorna', 'abandonata')),
  CONSTRAINT ctc_pvla_profil_import_ck CHECK ((profil_validare = 'import_istoric') = (import_rand_id IS NOT NULL)),
  CONSTRAINT ctc_pvla_profil_corectura_ck CHECK (profil_validare <> 'corectura_import' OR corecteaza_document_id IS NOT NULL),
  CONSTRAINT ctc_pvla_import_tiparit_ck CHECK (profil_validare <> 'import_istoric' OR stare = 'tiparita')
);
CREATE UNIQUE INDEX ctc_pvla_corectura_vie_uq ON public.ctc_pvla (corecteaza_document_id) WHERE stare IN ('ciorna', 'verificata');
CREATE INDEX ctc_pvla_carte_ix ON public.ctc_pvla (carte_id, unitate_id, id);
CREATE INDEX ctc_pvla_pachet_ix ON public.ctc_pvla (pachet_id, id) WHERE pachet_id IS NOT NULL;
COMMENT ON TABLE public.ctc_pvla IS '[CTC S4b] PV-ul de lucrări ascunse (§2.4): conținutul (faza / lanțul / obiectul, unitatea, subtraversarea, datele, sectorul, cantitățile, țeava, planșele, participarea proiectantului), ciornă → verificat de CTC (amprenta canonică, semnatarii aleși, textul / regulile / șablonul fixate) → tipărit (documentul S0b, manifestul imuabil); corectura D13 = ciornă de corecție; importul istoric = conținutul actului așa cum e scris. Înghețat după tipărire. 20270205a.';

CREATE TABLE public.ctc_pvla_suduri (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id      bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id    bigint NOT NULL,
  pvla_id       bigint NOT NULL,
  sudura_id     bigint NOT NULL,   -- izo_suduri.id al proiectului, verificat de RPC (fără FK: porțile Izometriei, ca S9a)
  remediere     integer NOT NULL DEFAULT 0 CONSTRAINT ctc_pvla_suduri_remediere_ck CHECK (remediere BETWEEN 0 AND 9),
  obiect        text NOT NULL CONSTRAINT ctc_pvla_suduri_obiect_ck CHECK (obiect = ANY (public.fn_ctc_pvla_lista('obiecte'))),
  identificator text NOT NULL CONSTRAINT ctc_pvla_suduri_ident_ck CHECK (identificator ~ '^[A-Za-z0-9][A-Za-z0-9._/+-]{0,39}$'),
  creat_de      uuid NOT NULL,
  creat_la      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_pvla_suduri_pvla_fk FOREIGN KEY (pvla_id, carte_id) REFERENCES public.ctc_pvla (id, carte_id),
  CONSTRAINT ctc_pvla_suduri_uq UNIQUE (pvla_id, sudura_id, remediere)
);
CREATE INDEX ctc_pvla_suduri_sudura_ix ON public.ctc_pvla_suduri (carte_id, sudura_id, remediere);
COMMENT ON TABLE public.ctc_pvla_suduri IS '[CTC S4b] Sudurile unui PV (§2.5): execuția (izo_suduri.id + remedierea) și obiectul, cu identificatorul tipărit; parte a actului, înghețată la tipărire (lista se poate înlocui doar pe ciornă, într-un singur RPC cu antetul). 20270205a.';

CREATE TABLE public.ctc_pvla_interpretari (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id      bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id    bigint NOT NULL,
  document_id   bigint NOT NULL REFERENCES public.ctc_registru_documente(id),
  amprenta      text NOT NULL CONSTRAINT ctc_pvla_interpretari_amprenta_ck CHECK (amprenta ~ '^[0-9a-f]{32}$'),
  tip           text NOT NULL CONSTRAINT ctc_pvla_interpretari_tip_ck CHECK (tip = ANY (public.fn_ctc_pvla_registru_lista('interpretari_tipuri'))),
  valoare       jsonb NOT NULL CONSTRAINT ctc_pvla_interpretari_valoare_ck CHECK (jsonb_typeof(valoare) = 'object'),
  sursa         text NOT NULL CONSTRAINT ctc_pvla_interpretari_sursa_ck CHECK (sursa = ANY (public.fn_ctc_pvla_registru_lista('interpretari_surse'))),
  dovada        text NOT NULL CONSTRAINT ctc_pvla_interpretari_dovada_ck CHECK (dovada ~ '[^[:space:]]' AND dovada !~ '[[:cntrl:]]' AND length(dovada) <= 500),
  motiv         text NOT NULL CONSTRAINT ctc_pvla_interpretari_motiv_ck CHECK (motiv ~ '[^[:space:]]' AND motiv !~ '[[:cntrl:]]' AND length(motiv) <= 500),
  versiune      integer NOT NULL CONSTRAINT ctc_pvla_interpretari_versiune_ck CHECK (versiune >= 1),
  stare         text NOT NULL DEFAULT 'activa' CONSTRAINT ctc_pvla_interpretari_stare_ck CHECK (stare IN ('activa', 'inlocuita')),
  inlocuita_la  timestamptz,
  creat_de      uuid NOT NULL,
  creat_la      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_pvla_interpretari_inlocuita_ck CHECK ((stare = 'inlocuita') = (inlocuita_la IS NOT NULL)),
  CONSTRAINT ctc_pvla_interpretari_versiune_uq UNIQUE (document_id, tip, versiune)
);
CREATE UNIQUE INDEX ctc_pvla_interpretari_activa_uq ON public.ctc_pvla_interpretari (document_id, tip) WHERE stare = 'activa';
COMMENT ON TABLE public.ctc_pvla_interpretari IS '[CTC S4b] Ce se confirmă DESPRE un act existent fără să-l schimbe (§2.5): pe versiunea documentului + amprenta conținutului, tipul (sector / suduri / subtraversare / lanț-obiect / echivalare lansare / variantă aleasă), valoarea, sursa și dovada; o interpretare activă pe (versiune, tip), schimbarea = versiune nouă. 20270205a.';

CREATE TABLE public.ctc_pvla_anexe (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id           bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id         bigint NOT NULL,
  pvla_id            bigint NOT NULL,
  document_carte_id  bigint NOT NULL REFERENCES public.ctc_documente_carte(id),
  tip_bm             text NOT NULL CONSTRAINT ctc_pvla_anexe_tip_ck CHECK (tip_bm = ANY (public.fn_ctc_pvla_lista('bm'))),
  stare              text NOT NULL DEFAULT 'activa' CONSTRAINT ctc_pvla_anexe_stare_ck CHECK (stare IN ('activa', 'retrasa')),
  motiv              text NOT NULL CONSTRAINT ctc_pvla_anexe_motiv_ck CHECK (motiv ~ '[^[:space:]]' AND motiv !~ '[[:cntrl:]]' AND length(motiv) <= 500),
  motiv_retragere    text CONSTRAINT ctc_pvla_anexe_motiv_retr_ck CHECK (motiv_retragere IS NULL OR (motiv_retragere ~ '[^[:space:]]' AND motiv_retragere !~ '[[:cntrl:]]' AND length(motiv_retragere) <= 500)),
  creat_de           uuid NOT NULL,
  creat_la           timestamptz NOT NULL DEFAULT now(),
  retras_de          uuid,
  retras_la          timestamptz,
  CONSTRAINT ctc_pvla_anexe_pvla_fk FOREIGN KEY (pvla_id, carte_id) REFERENCES public.ctc_pvla (id, carte_id),
  CONSTRAINT ctc_pvla_anexe_retras_ck CHECK ((stare = 'retrasa') = (motiv_retragere IS NOT NULL AND retras_de IS NOT NULL AND retras_la IS NOT NULL))
);
CREATE UNIQUE INDEX ctc_pvla_anexe_activa_uq ON public.ctc_pvla_anexe (pvla_id, document_carte_id, tip_bm) WHERE stare = 'activa';
COMMENT ON TABLE public.ctc_pvla_anexe IS '[CTC S4b] Legătura PV ↔ buletin de măsurare (document al cărții cu sursa upload / registru), cu tipul BM-ului; se poate adăuga și după tipărire (nu intră în amprentă), se retrage cu motiv. 20270205a.';

CREATE TABLE public.ctc_pvla_bife_externe (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id             bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id           bigint NOT NULL,
  semnatura_id         bigint NOT NULL REFERENCES public.ctc_registru_semnaturi(id),
  semnatar_extern_id   bigint NOT NULL,
  motiv                text NOT NULL CONSTRAINT ctc_pvla_bife_externe_motiv_ck CHECK (motiv ~ '[^[:space:]]' AND motiv !~ '[[:cntrl:]]' AND length(motiv) <= 500),
  creat_de             uuid NOT NULL,
  creat_la             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_pvla_bife_externe_semnatar_fk FOREIGN KEY (semnatar_extern_id, carte_id) REFERENCES public.ctc_carte_semnatari_externi (id, carte_id),
  CONSTRAINT ctc_pvla_bife_externe_semnatura_uq UNIQUE (semnatura_id)
);
COMMENT ON TABLE public.ctc_pvla_bife_externe IS '[CTC S4b] Asocierea confirmată de CTC între o bifă externă S0b (extern_nume = doar dovadă) și semnatarul extern al cărții (§2.8): egalitatea numelor nu dovedește nimic. O asociere pe bifă, imuabilă (bifa se retrage, asocierea rămâne istoric). 20270205a.';

CREATE TABLE public.ctc_pvla_artefacte (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  carte_id            bigint NOT NULL REFERENCES public.ctc_carti(id),
  proiect_id          bigint NOT NULL,
  pvla_id             bigint,
  pachet_id           bigint,
  sablon_id           bigint NOT NULL,
  sablon_sha256       text NOT NULL CONSTRAINT ctc_pvla_artefacte_sablon_sha_ck CHECK (sablon_sha256 ~ '^[0-9a-f]{64}$'),
  sha256              text NOT NULL CONSTRAINT ctc_pvla_artefacte_sha_ck CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  cale                text NOT NULL CONSTRAINT ctc_pvla_artefacte_cale_ck CHECK (cale ~ '^pvla/[0-9]{1,18}/[A-Za-z0-9][A-Za-z0-9._-]{0,150}[.]docx$'),
  generator_versiune  text NOT NULL CONSTRAINT ctc_pvla_artefacte_generator_ck CHECK (generator_versiune ~ '^[a-z0-9][a-z0-9.-]{0,59}$'),
  pagini              jsonb NOT NULL CONSTRAINT ctc_pvla_artefacte_pagini_ck CHECK (jsonb_typeof(pagini) = 'array' AND jsonb_array_length(pagini) >= 1),
  creat_de            uuid NOT NULL,
  creat_la            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ctc_pvla_artefacte_pvla_fk FOREIGN KEY (pvla_id, carte_id) REFERENCES public.ctc_pvla (id, carte_id),
  CONSTRAINT ctc_pvla_artefacte_pachet_fk FOREIGN KEY (pachet_id, carte_id) REFERENCES public.ctc_pvla_pachete (id, carte_id),
  CONSTRAINT ctc_pvla_artefacte_sablon_fk FOREIGN KEY (sablon_id, carte_id) REFERENCES public.ctc_pvla_sabloane (id, carte_id),
  CONSTRAINT ctc_pvla_artefacte_tinta_ck CHECK ((pvla_id IS NULL) <> (pachet_id IS NULL)),
  CONSTRAINT ctc_pvla_artefacte_cale_uq UNIQUE (cale),
  CONSTRAINT ctc_pvla_artefacte_sha_uq UNIQUE NULLS NOT DISTINCT (pvla_id, pachet_id, sha256)
);
COMMENT ON TABLE public.ctc_pvla_artefacte IS '[CTC S4b] Fișierele DOCX generate după tipărire, din manifest (§3.1): ținta (PV singur sau pachet), calea în ctc-documente, sha256, versiunea generatorului, șablonul (id + sha256) și paginile; înregistrare idempotentă (același sha256 pe aceeași țintă = același rând). Imuabil. 20270205a.';

-- ─── 5. Gărzile (L07 / L08): proveniența din auth.uid(), proiectul din carte, imuabilități pe tabel, fără DELETE / TRUNCATE ──────────────────────
-- O singură funcție de gardă pentru tabelele S4b „pe carte”: INSERT = proveniența + proiectul cărții (cartea trebuie să fie legată de un proiect);
-- UPDATE = cartea / proiectul / proveniența înghețate + regula tabelului (ce se poate schimba, și doar din starea potrivită). Rulează DOAR în instrucțiunile
-- RPC-urilor (clienții nu au DML), ca invocator = proprietarul RPC-ului.
CREATE FUNCTION public.fn_ctc_pvla_reg_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint; v_vechi jsonb; v_nou jsonb; v_libere text[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'ctc: registrul PVLA se scrie doar de un cont logat' USING ERRCODE = '42501'; END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = NEW.carte_id;
    IF v_proiect IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu e legată de un proiect din Execuție' USING ERRCODE = '23514'; END IF;
    NEW.proiect_id := v_proiect; NEW.creat_de := auth.uid(); NEW.creat_la := now();
    IF TG_TABLE_NAME IN ('ctc_pvla', 'ctc_pvla_pachete', 'ctc_pvla_import_randuri') THEN NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now(); END IF;
    -- câmpurile se citesc DOAR în ramura tabelului (un câmp inexistent pe alt tabel ar da 42703 la evaluarea expresiei)
    CASE TG_TABLE_NAME
      WHEN 'ctc_pvla' THEN
        IF NEW.stare NOT IN ('ciorna', 'tiparita') OR NEW.versiune <> 1 OR (NEW.stare = 'ciorna' AND (NEW.amprenta IS NOT NULL OR NEW.document_id IS NOT NULL OR NEW.manifest IS NOT NULL))
           OR (NEW.stare = 'tiparita' AND NEW.profil_validare <> 'import_istoric') THEN
          RAISE EXCEPTION 'ctc: un PV nou intră ca ciornă (sau tipărit, doar la importul istoric), versiunea 1' USING ERRCODE = '23514';
        END IF;
        IF NEW.stare = 'tiparita' THEN NEW.verificat_de := auth.uid(); NEW.verificat_la := now(); END IF;
      WHEN 'ctc_pvla_pachete' THEN
        IF NEW.stare <> 'deschis' OR NEW.versiune <> 1 OR NEW.manifest IS NOT NULL THEN RAISE EXCEPTION 'ctc: un pachet nou e deschis, versiunea 1, fără manifest' USING ERRCODE = '23514'; END IF;
      WHEN 'ctc_pvla_sabloane' THEN
        IF NEW.stare <> 'propus' OR NEW.rte_de IS NOT NULL OR NEW.aprobat_de IS NOT NULL OR NEW.respins_de IS NOT NULL OR NEW.inlocuit_la IS NOT NULL THEN
          RAISE EXCEPTION 'ctc: un șablon nou e propus, fără decizii' USING ERRCODE = '23514';
        END IF;
      WHEN 'ctc_carte_semnatari_externi', 'ctc_pvla_anexe' THEN
        IF NEW.stare <> 'activa' OR NEW.retras_de IS NOT NULL OR NEW.retras_la IS NOT NULL OR NEW.motiv_retragere IS NOT NULL THEN
          RAISE EXCEPTION 'ctc: un rând nou e activ, fără retragere' USING ERRCODE = '23514';
        END IF;
      WHEN 'ctc_pvla_interpretari' THEN
        IF NEW.stare <> 'activa' OR NEW.inlocuita_la IS NOT NULL THEN RAISE EXCEPTION 'ctc: o interpretare nouă e activă' USING ERRCODE = '23514'; END IF;
      WHEN 'ctc_pvla_import_surse' THEN
        IF NEW.stare <> 'incompleta' OR NEW.pagini <> '[]'::jsonb THEN RAISE EXCEPTION 'ctc: o sursă nouă e incompletă, fără pagini clasificate' USING ERRCODE = '23514'; END IF;
      WHEN 'ctc_pvla_import_randuri' THEN
        IF NEW.stare <> 'citit' OR NEW.versiune <> 1 OR NEW.document_id IS NOT NULL OR NEW.referinta_id IS NOT NULL OR NEW.grup_varianta IS NOT NULL THEN
          RAISE EXCEPTION 'ctc: o ancoră nouă e citită, versiunea 1, fără decizie' USING ERRCODE = '23514';
        END IF;
      ELSE NULL;
    END CASE;
    RETURN NEW;
  END IF;
  -- UPDATE
  IF NEW.carte_id <> OLD.carte_id OR NEW.proiect_id <> OLD.proiect_id OR NEW.creat_de <> OLD.creat_de OR NEW.creat_la <> OLD.creat_la THEN
    RAISE EXCEPTION 'ctc: cartea, proiectul și proveniența unui rând S4b sunt înghețate' USING ERRCODE = '23514';
  END IF;
  v_vechi := to_jsonb(OLD); v_nou := to_jsonb(NEW);
  CASE TG_TABLE_NAME
    WHEN 'ctc_pvla' THEN
      IF OLD.stare NOT IN ('ciorna', 'verificata') THEN RAISE EXCEPTION 'ctc: un PV tipărit / abandonat nu se mai modifică (corectura = ciornă nouă, D13)' USING ERRCODE = '23514'; END IF;
      IF NEW.versiune <> OLD.versiune + 1 THEN RAISE EXCEPTION 'ctc: versiunea PV-ului crește cu 1 la fiecare scriere (CAS)' USING ERRCODE = '23514'; END IF;
      -- identitatea rândului: unitatea / faza / lanțul / obiectul / subtraversarea se pot schimba doar pe o ciornă FĂRĂ corecție (corectura le îngheață, §2.4.1);
      -- originea, profilul, corectura, importul, profilul de versiune nu se schimbă niciodată
      IF NEW.origine <> OLD.origine OR NEW.profil_validare <> OLD.profil_validare OR NEW.corecteaza_document_id IS DISTINCT FROM OLD.corecteaza_document_id
         OR NEW.import_rand_id IS DISTINCT FROM OLD.import_rand_id OR NEW.profil_versiune_id <> OLD.profil_versiune_id OR NEW.volum <> OLD.volum THEN
        RAISE EXCEPTION 'ctc: originea, profilul și legăturile de corectură / import ale PV-ului sunt înghețate' USING ERRCODE = '23514';
      END IF;
      IF OLD.corecteaza_document_id IS NOT NULL AND (NEW.unitate_id <> OLD.unitate_id OR NEW.faza_cod <> OLD.faza_cod
          OR (OLD.lant IS NOT NULL AND NEW.lant IS DISTINCT FROM OLD.lant) OR (OLD.obiect IS NOT NULL AND NEW.obiect IS DISTINCT FROM OLD.obiect)
          OR (OLD.subtraversare_id IS NOT NULL AND NEW.subtraversare_id IS DISTINCT FROM OLD.subtraversare_id)) THEN
        RAISE EXCEPTION 'ctc: identitatea actului e înghețată în corecție (D13: altă fază / alt sector = PV nou); un câmp necunoscut se poate doar completa' USING ERRCODE = '23514';
      END IF;
      IF NEW.stare = 'tiparita' AND OLD.stare <> 'verificata' THEN RAISE EXCEPTION 'ctc: se tipărește doar un PV verificat de CTC' USING ERRCODE = '23514'; END IF;
      IF NEW.document_id IS DISTINCT FROM OLD.document_id AND NOT (OLD.document_id IS NULL AND NEW.stare = 'tiparita') THEN
        RAISE EXCEPTION 'ctc: documentul PV-ului se leagă o singură dată, la tipărire' USING ERRCODE = '23514';
      END IF;
      NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();
      IF NEW.stare = 'verificata' AND OLD.stare = 'ciorna' THEN NEW.verificat_de := auth.uid(); NEW.verificat_la := now(); END IF;
    WHEN 'ctc_pvla_pachete' THEN
      IF OLD.stare <> 'deschis' THEN RAISE EXCEPTION 'ctc: un pachet tipărit / abandonat nu se mai modifică' USING ERRCODE = '23514'; END IF;
      IF NEW.versiune <> OLD.versiune + 1 OR NEW.unitate_id <> OLD.unitate_id OR NEW.volum <> OLD.volum THEN
        RAISE EXCEPTION 'ctc: versiunea pachetului crește cu 1; unitatea și volumul sunt înghețate' USING ERRCODE = '23514';
      END IF;
      NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();
    WHEN 'ctc_pvla_sabloane' THEN
      v_libere := ARRAY['stare', 'rte_de', 'rte_la', 'aprobat_de', 'aprobat_la', 'respins_de', 'respins_la', 'motiv_respingere', 'inlocuit_la'];
      IF v_nou - v_libere IS DISTINCT FROM v_vechi - v_libere OR NOT ((OLD.stare || '>' || NEW.stare) = ANY (public.fn_ctc_pvla_registru_lista('sablon_tranzitii'))) THEN
        RAISE EXCEPTION 'ctc: șablonul: doar tranzițiile de stare din listă (propus → confirmat RTE → aprobat / respins; aprobat → înlocuit)' USING ERRCODE = '23514';
      END IF;
      IF NEW.stare = 'aprobat_ctc_rte' THEN NEW.rte_de := auth.uid(); NEW.rte_la := now();
      ELSIF NEW.stare = 'aprobat' THEN NEW.aprobat_de := auth.uid(); NEW.aprobat_la := now();
      ELSIF NEW.stare = 'respins' THEN NEW.respins_de := auth.uid(); NEW.respins_la := now();
      ELSIF NEW.stare = 'inlocuit' THEN NEW.inlocuit_la := now(); END IF;
    WHEN 'ctc_carte_semnatari_externi', 'ctc_pvla_anexe' THEN
      v_libere := ARRAY['stare', 'motiv_retragere', 'retras_de', 'retras_la'];
      IF v_nou - v_libere IS DISTINCT FROM v_vechi - v_libere OR NOT (OLD.stare = 'activa' AND NEW.stare = 'retrasa') THEN
        RAISE EXCEPTION 'ctc: rândul nu se modifică; se retrage o singură dată, cu motiv' USING ERRCODE = '23514';
      END IF;
      NEW.retras_de := auth.uid(); NEW.retras_la := now();
    WHEN 'ctc_pvla_interpretari' THEN
      v_libere := ARRAY['stare', 'inlocuita_la'];
      IF v_nou - v_libere IS DISTINCT FROM v_vechi - v_libere OR NOT (OLD.stare = 'activa' AND NEW.stare = 'inlocuita') THEN
        RAISE EXCEPTION 'ctc: o interpretare nu se modifică; se înlocuiește cu o versiune nouă' USING ERRCODE = '23514';
      END IF;
      NEW.inlocuita_la := now();
    WHEN 'ctc_pvla_import_surse' THEN
      v_libere := ARRAY['stare', 'pagini'];
      IF v_nou - v_libere IS DISTINCT FROM v_vechi - v_libere OR NOT (OLD.stare = 'incompleta' AND NEW.stare = 'reconciliata') THEN
        RAISE EXCEPTION 'ctc: sursa de import se schimbă doar la reconciliere (o dată)' USING ERRCODE = '23514';
      END IF;
    WHEN 'ctc_pvla_import_randuri' THEN
      v_libere := ARRAY['stare', 'motiv', 'grup_varianta', 'referinta_id', 'document_id', 'versiune', 'actualizat_de', 'actualizat_la'];
      IF v_nou - v_libere IS DISTINCT FROM v_vechi - v_libere OR NEW.versiune <> OLD.versiune + 1 OR OLD.stare NOT IN ('citit', 'confirmat', 'varianta')
         OR (OLD.stare = 'confirmat' AND NEW.stare <> 'promovat') THEN
        RAISE EXCEPTION 'ctc: ancora de import: textele și valorile citite sunt înghețate; decizia se dă din „citit” / „varianta”, promovarea din „confirmat”' USING ERRCODE = '23514';
      END IF;
      NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now();
    WHEN 'ctc_pvla_registru_intentii' THEN
      IF v_nou - 'rezultat' - 'proiect_id' IS DISTINCT FROM v_vechi - 'rezultat' - 'proiect_id' OR OLD.rezultat IS NOT NULL OR NEW.rezultat IS NULL OR OLD.creat_de <> auth.uid() THEN
        RAISE EXCEPTION 'ctc: o cheie de intenție primește rezultatul o singură dată' USING ERRCODE = '23514';
      END IF;
    ELSE
      RAISE EXCEPTION 'ctc: % e imuabil (istoricul PVLA nu se rescrie)', TG_TABLE_NAME USING ERRCODE = '23514';
  END CASE;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_reg_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_reg_garda() IS 'CTC (trigger S4b): tabelele registrului PVLA — proveniența din auth.uid(), proiectul din carte, cartea / proveniența înghețate, imuabilitățile și tranzițiile fiecărui tabel (PV-ul tipărit înghețat, identitatea înghețată în corecție, versiuni CAS). 20270205a.';

-- cheia de intenție S4b: INSERT = proveniența; singura schimbare = rezultatul + proiectul, o dată (în garda de mai sus)
CREATE FUNCTION public.fn_ctc_pvla_reg_intentie_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'ctc: cheile de intenție se scriu doar de un cont logat' USING ERRCODE = '42501'; END IF;
  IF TG_OP = 'INSERT' THEN NEW.creat_de := auth.uid(); NEW.creat_la := now(); NEW.rezultat := NULL; NEW.proiect_id := NULL; RETURN NEW; END IF;
  IF to_jsonb(NEW) - 'rezultat' - 'proiect_id' IS DISTINCT FROM to_jsonb(OLD) - 'rezultat' - 'proiect_id' OR OLD.rezultat IS NOT NULL OR NEW.rezultat IS NULL
     OR NEW.proiect_id IS NULL OR OLD.creat_de <> auth.uid() THEN
    RAISE EXCEPTION 'ctc: o cheie de intenție primește rezultatul o singură dată' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_reg_intentie_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_reg_intentie_garda() IS 'CTC (trigger S4b): cheile de intenție — proveniența din auth.uid(); singura schimbare = rezultatul + proiectul, o dată. 20270205a.';

-- fără ștergere: istoricul rămâne; EXCEPȚIA declarată: sudurile unei CIORNE (lista se înlocuiește în același RPC cu antetul, L02) — pe un PV verificat / tipărit = refuz
CREATE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'ctc_pvla_suduri' AND auth.uid() IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.ctc_pvla p WHERE p.id = OLD.pvla_id AND p.stare = 'ciorna') THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'ctc: % nu se șterge (registrul PVLA păstrează istoricul: ciornele se abandonează, legăturile se retrag)', TG_TABLE_NAME USING ERRCODE = '23514';
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_reg_refuz_stergere() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_reg_refuz_stergere() IS 'CTC (trigger S4b): refuză DELETE / TRUNCATE pe tabelele registrului PVLA; singura ștergere permisă = sudurile unei ciorne (înlocuirea listei în RPC). 20270205a.';

-- (b) coliziunea seriei continuate, pe ambele sensuri (L07: trigger BEFORE pe ctc_registru_documente, deci și calea PostgREST / CASCADE ar fi prinsă):
--   * un document EMIS pe seria care continuă istoricul nu poate avea numărul = componenta unui act istoric viu al seriei continuate;
--   * un act ISTORIC importat pe o serie continuată are componenta cunoscută și ≤ ultimul număr de pe hârtie (numerele de după sunt ale ERP-ului).
--   Advisory-ul alocării (ctc_registru:<carte>:<volum>:comuna) e luat ÎNAINTE de verificare pe orice import pe o serie istorică, ca pornirea
--   (fn_ctc_pvla_serie_pornire, care ia același advisory întâi) și importul să nu se încrucișeze (L01 / L06; alocarea îl ține deja).
CREATE FUNCTION public.fn_ctc_pvla_serie_continuare_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
DECLARE v_k public.ctc_registru_serii_continuare%ROWTYPE; v_n integer; v_s public.ctc_registru_serii%ROWTYPE;
BEGIN
  IF NEW.stare = 'anulat' OR NEW.serie_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.origine = 'emis' AND NEW.numar IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.numar IS DISTINCT FROM OLD.numar OR NEW.serie_id IS DISTINCT FROM OLD.serie_id OR OLD.stare = 'anulat') THEN
    SELECT k.* INTO v_k FROM public.ctc_registru_serii_continuare k WHERE k.serie_id = NEW.serie_id;
    IF FOUND AND EXISTS (SELECT 1 FROM public.ctc_registru_documente d WHERE d.serie_id = v_k.continua_serie_id AND d.stare <> 'anulat'
                           AND public.fn_ctc_registru_componenta(d.numar_canonic, v_k.forma_canonica) = NEW.numar) THEN
      RAISE EXCEPTION 'ctc: numărul % e deja al unui act istoric din seria continuată', NEW.numar USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.origine = 'import_istoric' AND (TG_OP = 'INSERT' OR NEW.numar_canonic IS DISTINCT FROM OLD.numar_canonic OR NEW.serie_id IS DISTINCT FROM OLD.serie_id OR OLD.stare = 'anulat') THEN
    SELECT s.* INTO v_s FROM public.ctc_registru_serii s WHERE s.id = NEW.serie_id;
    IF v_s.istorica THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('ctc_registru:' || NEW.carte_id::text || ':' || v_s.volum || ':comuna', 0));
      SELECT k.* INTO v_k FROM public.ctc_registru_serii_continuare k WHERE k.continua_serie_id = NEW.serie_id;
      IF FOUND THEN
        v_n := public.fn_ctc_registru_componenta(NEW.numar_canonic, v_k.forma_canonica);
        IF v_n IS NULL OR v_n > v_k.ultimul_pe_hartie THEN
          RAISE EXCEPTION 'ctc: numărul istoric % nu are forma confirmată a seriei continuate sau e peste ultimul număr de pe hârtie (%)', NEW.numar_canonic, v_k.ultimul_pe_hartie USING ERRCODE = '23514';
        END IF;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_serie_continuare_garda() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_serie_continuare_garda() IS 'CTC (trigger S4b, §2.9 b): coliziunea dintre numerele emise pe seria care continuă istoricul și componentele numerice ale actelor istorice vii (și invers: un act istoric importat pe o serie continuată ≤ ultimul număr de pe hârtie). 20270205a.';
CREATE TRIGGER trg_ctc_pvla_serie_continuare_garda BEFORE INSERT OR UPDATE ON public.ctc_registru_documente FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_serie_continuare_garda();

CREATE TRIGGER trg_ctc_pvla_reg_intentii_garda BEFORE INSERT OR UPDATE ON public.ctc_pvla_registru_intentii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_intentie_garda();
CREATE TRIGGER trg_ctc_pvla_reg_continuare_garda BEFORE INSERT OR UPDATE ON public.ctc_registru_serii_continuare FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_garda();
CREATE TRIGGER trg_ctc_pvla_reg_externi_garda BEFORE INSERT OR UPDATE ON public.ctc_carte_semnatari_externi FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_garda();
CREATE TRIGGER trg_ctc_pvla_reg_sabloane_garda BEFORE INSERT OR UPDATE ON public.ctc_pvla_sabloane FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_garda();
CREATE TRIGGER trg_ctc_pvla_reg_pachete_garda BEFORE INSERT OR UPDATE ON public.ctc_pvla_pachete FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_garda();
CREATE TRIGGER trg_ctc_pvla_reg_import_surse_garda BEFORE INSERT OR UPDATE ON public.ctc_pvla_import_surse FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_garda();
CREATE TRIGGER trg_ctc_pvla_reg_import_randuri_garda BEFORE INSERT OR UPDATE ON public.ctc_pvla_import_randuri FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_garda();
CREATE TRIGGER trg_ctc_pvla_reg_pvla_garda BEFORE INSERT OR UPDATE ON public.ctc_pvla FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_garda();
CREATE TRIGGER trg_ctc_pvla_reg_suduri_garda BEFORE INSERT OR UPDATE ON public.ctc_pvla_suduri FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_garda();
CREATE TRIGGER trg_ctc_pvla_reg_interpretari_garda BEFORE INSERT OR UPDATE ON public.ctc_pvla_interpretari FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_garda();
CREATE TRIGGER trg_ctc_pvla_reg_anexe_garda BEFORE INSERT OR UPDATE ON public.ctc_pvla_anexe FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_garda();
CREATE TRIGGER trg_ctc_pvla_reg_bife_garda BEFORE INSERT OR UPDATE ON public.ctc_pvla_bife_externe FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_garda();
CREATE TRIGGER trg_ctc_pvla_reg_artefacte_garda BEFORE INSERT OR UPDATE ON public.ctc_pvla_artefacte FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_garda();
CREATE TRIGGER trg_ctc_pvla_reg_intentii_fara_stergere BEFORE DELETE ON public.ctc_pvla_registru_intentii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_intentii_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_registru_intentii FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_continuare_fara_stergere BEFORE DELETE ON public.ctc_registru_serii_continuare FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_continuare_fara_truncate BEFORE TRUNCATE ON public.ctc_registru_serii_continuare FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_externi_fara_stergere BEFORE DELETE ON public.ctc_carte_semnatari_externi FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_externi_fara_truncate BEFORE TRUNCATE ON public.ctc_carte_semnatari_externi FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_sabloane_fara_stergere BEFORE DELETE ON public.ctc_pvla_sabloane FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_sabloane_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_sabloane FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_pachete_fara_stergere BEFORE DELETE ON public.ctc_pvla_pachete FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_pachete_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_pachete FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_import_surse_fara_stergere BEFORE DELETE ON public.ctc_pvla_import_surse FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_import_surse_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_import_surse FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_import_randuri_fara_stergere BEFORE DELETE ON public.ctc_pvla_import_randuri FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_import_randuri_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_import_randuri FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_pvla_fara_stergere BEFORE DELETE ON public.ctc_pvla FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_pvla_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_suduri_fara_stergere BEFORE DELETE ON public.ctc_pvla_suduri FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_suduri_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_suduri FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_interpretari_fara_stergere BEFORE DELETE ON public.ctc_pvla_interpretari FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_interpretari_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_interpretari FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_anexe_fara_stergere BEFORE DELETE ON public.ctc_pvla_anexe FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_anexe_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_anexe FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_bife_fara_stergere BEFORE DELETE ON public.ctc_pvla_bife_externe FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_bife_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_bife_externe FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_artefacte_fara_stergere BEFORE DELETE ON public.ctc_pvla_artefacte FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
CREATE TRIGGER trg_ctc_pvla_reg_artefacte_fara_truncate BEFORE TRUNCATE ON public.ctc_pvla_artefacte FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();

-- ─── 6. RLS + drepturi: clienții doar citesc (authenticated), prin citirea pe carte (fn_ctc_carte_citire = dreptul CTC ȘI accesul la proiect, 20270201a) ──
ALTER TABLE public.ctc_pvla_registru_intentii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_registru_serii_continuare ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_carte_semnatari_externi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pvla_sabloane ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pvla_pachete ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pvla_import_surse ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pvla_import_randuri ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pvla ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pvla_suduri ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pvla_interpretari ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pvla_anexe ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pvla_bife_externe ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ctc_pvla_artefacte ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ctc_pvla_registru_intentii, public.ctc_registru_serii_continuare, public.ctc_carte_semnatari_externi, public.ctc_pvla_sabloane, public.ctc_pvla_pachete,
  public.ctc_pvla_import_surse, public.ctc_pvla_import_randuri, public.ctc_pvla, public.ctc_pvla_suduri, public.ctc_pvla_interpretari, public.ctc_pvla_anexe,
  public.ctc_pvla_bife_externe, public.ctc_pvla_artefacte FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.ctc_registru_serii_continuare_id_seq, public.ctc_carte_semnatari_externi_id_seq, public.ctc_pvla_sabloane_id_seq, public.ctc_pvla_pachete_id_seq,
  public.ctc_pvla_import_surse_id_seq, public.ctc_pvla_import_randuri_id_seq, public.ctc_pvla_id_seq, public.ctc_pvla_suduri_id_seq, public.ctc_pvla_interpretari_id_seq,
  public.ctc_pvla_anexe_id_seq, public.ctc_pvla_bife_externe_id_seq, public.ctc_pvla_artefacte_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.ctc_pvla_registru_intentii, public.ctc_registru_serii_continuare, public.ctc_carte_semnatari_externi, public.ctc_pvla_sabloane, public.ctc_pvla_pachete,
  public.ctc_pvla_import_surse, public.ctc_pvla_import_randuri, public.ctc_pvla, public.ctc_pvla_suduri, public.ctc_pvla_interpretari, public.ctc_pvla_anexe,
  public.ctc_pvla_bife_externe, public.ctc_pvla_artefacte TO authenticated;
-- cheile proprii (L05: după un răspuns necunoscut ecranul își caută cheia în jurnal), doar cu dreptul CTC și accesul de AZI la proiectul cărții (ca S4a)
CREATE POLICY ctc_pvla_registru_intentii_select ON public.ctc_pvla_registru_intentii FOR SELECT TO authenticated
  USING (creat_de = auth.uid() AND public.fn_ctc_drept(false) AND public.fn_executie_proiect_permis(proiect_id, false));
CREATE POLICY ctc_registru_serii_continuare_select ON public.ctc_registru_serii_continuare FOR SELECT TO authenticated USING (public.fn_ctc_carte_citire(carte_id));
CREATE POLICY ctc_carte_semnatari_externi_select ON public.ctc_carte_semnatari_externi FOR SELECT TO authenticated USING (public.fn_ctc_carte_citire(carte_id));
CREATE POLICY ctc_pvla_sabloane_select ON public.ctc_pvla_sabloane FOR SELECT TO authenticated USING (public.fn_ctc_carte_citire(carte_id));
CREATE POLICY ctc_pvla_pachete_select ON public.ctc_pvla_pachete FOR SELECT TO authenticated USING (public.fn_ctc_carte_citire(carte_id));
CREATE POLICY ctc_pvla_import_surse_select ON public.ctc_pvla_import_surse FOR SELECT TO authenticated USING (public.fn_ctc_carte_citire(carte_id));
CREATE POLICY ctc_pvla_import_randuri_select ON public.ctc_pvla_import_randuri FOR SELECT TO authenticated USING (public.fn_ctc_carte_citire(carte_id));
CREATE POLICY ctc_pvla_select ON public.ctc_pvla FOR SELECT TO authenticated USING (public.fn_ctc_carte_citire(carte_id));
CREATE POLICY ctc_pvla_suduri_select ON public.ctc_pvla_suduri FOR SELECT TO authenticated USING (public.fn_ctc_carte_citire(carte_id));
CREATE POLICY ctc_pvla_interpretari_select ON public.ctc_pvla_interpretari FOR SELECT TO authenticated USING (public.fn_ctc_carte_citire(carte_id));
CREATE POLICY ctc_pvla_anexe_select ON public.ctc_pvla_anexe FOR SELECT TO authenticated USING (public.fn_ctc_carte_citire(carte_id));
CREATE POLICY ctc_pvla_bife_externe_select ON public.ctc_pvla_bife_externe FOR SELECT TO authenticated USING (public.fn_ctc_carte_citire(carte_id));
CREATE POLICY ctc_pvla_artefacte_select ON public.ctc_pvla_artefacte FOR SELECT TO authenticated USING (public.fn_ctc_carte_citire(carte_id));

-- (b) afișarea unui număr alocat: „721A” pe seria care continuă istoricul, altfel numărul simplu (O definiție pentru ecran, manifest, exporturi); INVOKER
CREATE FUNCTION public.fn_ctc_registru_numar_afisat(p_serie bigint, p_numar integer) RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $f$
  SELECT CASE WHEN p_numar IS NULL THEN NULL ELSE p_numar::text || coalesce((SELECT k.sufix_tiparit FROM public.ctc_registru_serii_continuare k WHERE k.serie_id = p_serie), '') END
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_registru_numar_afisat(bigint, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_registru_numar_afisat(bigint, integer) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_registru_numar_afisat(bigint, integer) IS 'CTC (S4b, §2.9 b): numărul afișat / tipărit al unui document emis — numărul + sufixul seriei istorice continuate („721A”), altfel numărul simplu. Singura definiție (ecran, manifest, exporturi). 20270205a.';

-- ─── 7. Uneltele interne ale RPC-urilor (EXECUTE doar proprietarul) ──────────────────────────────────────────────────────────────────────────
-- accesul pe carte: dreptul CTC (scriere / citire) ȘI accesul la proiectul cărții; NULL / carte inexistentă / proiect nepermis = ACELAȘI refuz generic (fără oracol).
-- Fiecare RPC S4b o cheamă la ÎNCEPUT (înaintea oricărui răspuns diferențiat), după revendicarea cheii, la FINAL și în handlerul încadrării.
CREATE FUNCTION public.fn_ctc_pvla_reg_acces(p_carte bigint, p_scriere boolean) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF auth.uid() IS NULL OR p_carte IS NULL OR NOT coalesce(public.fn_ctc_carte_drept(p_carte, p_scriere), false)
     OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false) THEN
    RAISE EXCEPTION 'ctc: registrul PVLA cere dreptul în modulul CTC și accesul la proiectul cărții' USING ERRCODE = '42501';
  END IF;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_reg_acces(bigint, boolean) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_reg_acces(bigint, boolean) IS 'CTC (intern S4b): dreptul CTC pe carte ȘI accesul la proiectul cărții, refuz generic 42501 (NULL / inexistent / nepermis = același mesaj). Chemat la început, după cheie, la final și în handlerul fiecărui RPC S4b. 20270205a.';

-- cheia intenției S4b (L04): revendicare atomică; NULL = cerere nouă, altfel rezultatul deja scris; altă cerere pe cheie = CT409 (ca S0b / S4a)
CREATE FUNCTION public.fn_ctc_pvla_reg_intentie(p_cheie uuid, p_operatie text, p_amprenta text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_n integer; v_i public.ctc_pvla_registru_intentii%ROWTYPE;
BEGIN
  IF p_cheie IS NULL THEN
    RAISE EXCEPTION 'ctc: lipsește cheia de intenție (UUID per acțiune, refolosită la reîncercare)' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.ctc_pvla_registru_intentii (cheie, operatie, amprenta, creat_de) VALUES (p_cheie, p_operatie, p_amprenta, auth.uid())
  ON CONFLICT (cheie) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 1 THEN RETURN NULL; END IF;
  SELECT i.* INTO v_i FROM public.ctc_pvla_registru_intentii i WHERE i.cheie = p_cheie;
  IF v_i.creat_de IS DISTINCT FROM auth.uid() OR v_i.operatie IS DISTINCT FROM p_operatie OR v_i.amprenta IS DISTINCT FROM p_amprenta OR v_i.rezultat IS NULL THEN
    RAISE EXCEPTION 'ctc: cheia de intenție a fost folosită pentru altă cerere; apelul acesta nu a executat nimic' USING ERRCODE = 'CT409';
  END IF;
  RETURN v_i.rezultat;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_reg_intentie(uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_reg_intentie(uuid, text, text) IS 'CTC (intern S4b): revendicarea cheii de intenție (L04); NULL = cerere nouă, altfel rezultatul deja scris; altă cerere pe aceeași cheie = CT409. 20270205a.';

-- rezultatul unei chei: scris o dată, cu proiectul cărții (politica de citire a jurnalului)
CREATE FUNCTION public.fn_ctc_pvla_reg_rezultat(p_cheie uuid, p_carte bigint, p_rezultat jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  UPDATE public.ctc_pvla_registru_intentii i SET rezultat = p_rezultat, proiect_id = (SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte) WHERE i.cheie = p_cheie;
  IF NOT FOUND THEN RAISE EXCEPTION 'ctc: cheia de intenție a dispărut în timpul cererii' USING ERRCODE = '23514'; END IF;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_reg_rezultat(uuid, bigint, jsonb) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_reg_rezultat(uuid, bigint, jsonb) IS 'CTC (intern S4b): scrie rezultatul unei chei de intenție (o dată) cu proiectul cărții. 20270205a.';

-- textul curățat (fără spații la capete) sau NULL
CREATE FUNCTION public.fn_ctc_pvla_reg_text(p text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT nullif(regexp_replace(coalesce(p, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '')
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_reg_text(text) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_reg_text(text) IS 'CTC (intern S4b): textul fără spațiile de la capete; gol = NULL. 20270205a.';

-- un număr de metri → „km12+345” (întregii; zecimalele se păstrează după „+”)
CREATE FUNCTION public.fn_ctc_pvla_reg_km(p_m numeric) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$
  SELECT CASE WHEN p_m IS NULL THEN NULL ELSE 'km' || floor(p_m / 1000)::bigint::text || '+'
    || lpad(trunc(p_m - floor(p_m / 1000) * 1000)::bigint::text, 3, '0')
    || CASE WHEN p_m = trunc(p_m) THEN '' ELSE '.' || rtrim(substr((p_m - trunc(p_m))::text, 3), '0') END END
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_reg_km(numeric) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_reg_km(numeric) IS 'CTC (intern S4b): metri → „km12+345” pentru rubrica de identificare. 20270205a.';

-- redarea unui text fix: fiecare {camp} primește valoarea lui (nevidă), altfel 23514 cu numele câmpului (nimic nu se inventează)
CREATE FUNCTION public.fn_ctc_pvla_reg_reda(p_text text, p_valori jsonb) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$
DECLARE v text := p_text; r text[]; x text;
BEGIN
  IF p_text IS NULL THEN RETURN NULL; END IF;
  FOR r IN SELECT regexp_matches(p_text, '[{]([a-zA-Z][a-zA-Z0-9_]{0,39})[}]', 'g') LOOP
    x := p_valori ->> r[1];
    IF x IS NULL OR x !~ '[^[:space:]]' THEN RAISE EXCEPTION 'ctc: câmpul {%} al textului nu are valoare în PV', r[1] USING ERRCODE = '23514'; END IF;
    v := replace(v, '{' || r[1] || '}', x);
  END LOOP;
  RETURN v;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_reg_reda(text, jsonb) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_reg_reda(text, jsonb) IS 'CTC (intern S4b): textul fix cu câmpurile {…} înlocuite cu valorile PV-ului; câmp fără valoare = refuz 23514. 20270205a.';

-- ─── 8. Validarea de emitere + amprenta canonică (O definiție: verificarea CTC și tipărirea o cheamă identic, L19; §2.7, §3.4) ──────────────────────
-- Întoarce fotografiile calculate (semnatarii aleși, subtraversarea, textele redate, textul / regulile / șablonul fixate) și amprenta canonică = md5 pe o
-- serializare jsonb structurată a conținutului PV-ului + a surselor lui. Coloanele DERIVATE ale rândului (fotografiile, amprenta, textul / șablonul fixate,
-- documentul, starea, versiunea) NU intră în amprentă: recalcularea la tipărire pe același conținut + aceleași surse dă aceeași amprentă.
-- Refuză (23514 / 22023 / 40001) tot ce e cert greșit (§3.4); profilul corectura_import lasă NULL ce actul nu spune (§2.4.1).
-- validarea SEMANTICĂ a unei interpretări (§2.5) față de conținutul unui PV — O definiție (L19): la confirmare (față de actul tipărit / importat) ȘI la
-- reconfirmarea pe o corectură (față de conținutul CORECTAT: sectorul rectificat, lanțul / subtraversarea completate). O interpretare care contrazice
-- conținutul = 23514 (contradicția cere corectura actului, D13); țintele (subtraversarea, sudurile) verificate pe cartea / proiectul PV-ului (L09, refuz
-- generic). Rulează sub lock-urile apelantului (nu blochează nimic).
CREATE FUNCTION public.fn_ctc_pvla_reg_interpretare_valida(p_pvla bigint, p_tip text, p_valoare jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE s public.ctc_pvla%ROWTYPE; reg public.ctc_pvla_reguli%ROWTYPE; e jsonb;
BEGIN
  SELECT q.* INTO s FROM public.ctc_pvla q WHERE q.id = p_pvla;
  IF s.id IS NULL THEN RAISE EXCEPTION 'ctc: PV-ul interpretării nu există' USING ERRCODE = '23514'; END IF;
  SELECT q.* INTO reg FROM public.ctc_pvla_reguli q WHERE q.carte_id = s.carte_id AND q.stare = 'activa';
  CASE p_tip
    WHEN 'sector' THEN
      IF jsonb_typeof(p_valoare -> 'segmente') IS DISTINCT FROM 'array' OR jsonb_array_length(p_valoare -> 'segmente') = 0 THEN RAISE EXCEPTION 'ctc: sectorul interpretat cere segmente de km' USING ERRCODE = '22023'; END IF;
      FOR e IN SELECT x FROM jsonb_array_elements(p_valoare -> 'segmente') x LOOP
        IF jsonb_typeof(e) IS DISTINCT FROM 'object' OR jsonb_typeof(e -> 'de_la_m') IS DISTINCT FROM 'number' OR jsonb_typeof(e -> 'pana_la_m') IS DISTINCT FROM 'number' OR (e ->> 'de_la_m')::numeric >= (e ->> 'pana_la_m')::numeric THEN
          RAISE EXCEPTION 'ctc: segment de km invalid în interpretare' USING ERRCODE = '22023';
        END IF;
        IF s.localizare ->> 'tip' = 'interval' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(s.localizare -> 'segmente') a
               WHERE (a ->> 'de_la_m')::numeric <= (e ->> 'de_la_m')::numeric AND (a ->> 'pana_la_m')::numeric >= (e ->> 'pana_la_m')::numeric) THEN
          RAISE EXCEPTION 'ctc: sectorul interpretat iese din km-ii scriși în act: contradicția cere corectura actului (D13), nu o interpretare' USING ERRCODE = '23514';
        END IF;
      END LOOP;
    WHEN 'subtraversare' THEN
      IF NOT EXISTS (SELECT 1 FROM public.ctc_subtraversari x WHERE x.id = (p_valoare ->> 'subtraversare_id')::bigint AND x.carte_id = s.carte_id) THEN
        RAISE EXCEPTION 'ctc: registrul PVLA cere dreptul în modulul CTC și accesul la proiectul cărții' USING ERRCODE = '42501';
      END IF;
      IF s.subtraversare_id IS NOT NULL AND s.subtraversare_id IS DISTINCT FROM (p_valoare ->> 'subtraversare_id')::bigint THEN
        RAISE EXCEPTION 'ctc: actul numește altă subtraversare: contradicția cere corectura actului (D13)' USING ERRCODE = '23514';
      END IF;
    WHEN 'lant_obiect' THEN
      IF NOT EXISTS (SELECT 1 FROM public.ctc_pvla_lanturi l WHERE l.profil_versiune_id = s.profil_versiune_id AND l.faza_cod = s.faza_cod AND l.lant = p_valoare ->> 'lant' AND l.obiect = p_valoare ->> 'obiect') THEN
        RAISE EXCEPTION 'ctc: faza actului nu e în lanțul / pe obiectul interpretat' USING ERRCODE = '23514';
      END IF;
      IF (s.lant IS NOT NULL AND s.lant IS DISTINCT FROM p_valoare ->> 'lant') OR (s.obiect IS NOT NULL AND s.obiect IS DISTINCT FROM p_valoare ->> 'obiect') THEN
        RAISE EXCEPTION 'ctc: actul numește alt lanț / obiect: contradicția cere corectura actului (D13)' USING ERRCODE = '23514';
      END IF;
    WHEN 'suduri' THEN
      IF jsonb_typeof(p_valoare -> 'suduri') IS DISTINCT FROM 'array' OR jsonb_array_length(p_valoare -> 'suduri') = 0
         OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_valoare -> 'suduri') x WHERE jsonb_typeof(x) IS DISTINCT FROM 'object' OR jsonb_typeof(x -> 'sudura_id') IS DISTINCT FROM 'number'
                      OR NOT EXISTS (SELECT 1 FROM public.izo_suduri w WHERE w.id = (x ->> 'sudura_id')::bigint AND w.proiect_id = s.proiect_id)) THEN
        RAISE EXCEPTION 'ctc: registrul PVLA cere dreptul în modulul CTC și accesul la proiectul cărții' USING ERRCODE = '42501';
      END IF;
    WHEN 'echivalare_lansare' THEN
      IF s.faza_cod <> 'MONTAJ_FIR' OR s.data_sfarsit IS NULL OR reg.montaj_echivalat_lansare IS DISTINCT FROM 'permis_pana_la' OR s.data_sfarsit > reg.montaj_echivalat_pana_la THEN
        RAISE EXCEPTION 'ctc: echivalarea montaj → lansare e permisă doar pe un PV de montaj pe culoar datat până la limita din regulile cărții' USING ERRCODE = '23514';
      END IF;
    WHEN 'varianta_aleasa' THEN
      IF public.fn_ctc_pvla_reg_text(p_valoare ->> 'motiv_alegere') IS NULL THEN RAISE EXCEPTION 'ctc: varianta aleasă cere motivul alegerii' USING ERRCODE = '22023'; END IF;
    ELSE RAISE EXCEPTION 'ctc: tip de interpretare necunoscut' USING ERRCODE = '22023';
  END CASE;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_reg_interpretare_valida(bigint, text, jsonb) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_reg_interpretare_valida(bigint, text, jsonb) IS 'CTC (intern S4b, §2.5): validarea semantică a unei interpretări față de conținutul PV-ului dat (sector în km-ii actului, subtraversarea / lanțul / obiectul nu contrazic actul, sudurile ale proiectului, echivalarea după regulile cărții) — aceeași la confirmare și la reconfirmarea pe o corectură. 20270205a.';

CREATE FUNCTION public.fn_ctc_pvla_reg_valideaza(p_pvla bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE p public.ctc_pvla%ROWTYPE; u public.ctc_carte_unitati%ROWTYPE; cfg public.ctc_carte_configuratii%ROWTYPE; reg public.ctc_pvla_reguli%ROWTYPE;
        fz public.ctc_pvla_faze%ROWTYPE; pas public.ctc_pvla_lanturi%ROWTYPE; t public.ctc_pvla_texte%ROWTYPE; s public.ctc_pvla_sabloane%ROWTYPE;
        x public.ctc_subtraversari%ROWTYPE; dv public.ctc_registru_documente%ROWTYPE; sursa public.ctc_pvla%ROWTYPE; zi public.ctc_pvla_interpretari%ROWTYPE;
        v_import boolean; v_azi date := public._hr_azi(); v_cu_p boolean := false; v_seg jsonb; v_a numeric; v_b numeric; v_prev numeric; v_k text; v_v jsonb;
        v_val jsonb; v_titlu text; v_concl text; v_se text; v_foto_x jsonb; v_foto jsonb := '{}'::jsonb; v_rol text; v_cand jsonb; v_ales jsonb; v_n integer; v_nume text;
        v_roluri text[]; v_tip_rte text; v_corp jsonb;
BEGIN
  SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = p_pvla;
  IF p.id IS NULL THEN RAISE EXCEPTION 'ctc: PV-ul nu există' USING ERRCODE = '23514'; END IF;
  IF p.stare NOT IN ('ciorna', 'verificata') THEN RAISE EXCEPTION 'ctc: se verifică / tipărește doar o ciornă (PV-ul e %)', p.stare USING ERRCODE = '23514'; END IF;
  v_import := p.profil_validare = 'corectura_import';
  SELECT q.* INTO u FROM public.ctc_carte_unitati q WHERE q.id = p.unitate_id AND q.carte_id = p.carte_id AND q.stare = 'activa' AND q.volum = p.volum;
  IF u.id IS NULL THEN RAISE EXCEPTION 'ctc: unitatea PV-ului nu e o unitate activă a cărții, în volumul PV-ului' USING ERRCODE = '23514'; END IF;
  SELECT q.* INTO cfg FROM public.ctc_carte_configuratii q WHERE q.carte_id = p.carte_id AND q.stare = 'activa';
  IF cfg.id IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu are configurație activă (Schelet carte)' USING ERRCODE = '23514'; END IF;
  IF cfg.profil_versiune_id <> p.profil_versiune_id THEN RAISE EXCEPTION 'ctc: configurația cărții s-a schimbat de la crearea ciornei; se face o ciornă nouă' USING ERRCODE = '40001'; END IF;
  SELECT q.* INTO reg FROM public.ctc_pvla_reguli q WHERE q.carte_id = p.carte_id AND q.stare = 'activa';
  IF reg.id IS NULL THEN RAISE EXCEPTION 'ctc: regulile PVLA ale cărții lipsesc (Catalog PVLA)' USING ERRCODE = '23514'; END IF;
  SELECT q.* INTO fz FROM public.ctc_pvla_faze q WHERE q.profil_versiune_id = p.profil_versiune_id AND q.cod = p.faza_cod AND q.volum = p.volum;
  IF fz.id IS NULL THEN RAISE EXCEPTION 'ctc: faza % nu e în catalogul volumului %', p.faza_cod, p.volum USING ERRCODE = '23514'; END IF;
  IF fz.istoric_doar AND NOT v_import THEN RAISE EXCEPTION 'ctc: faza % e doar istorică (nu se mai emite)', p.faza_cod USING ERRCODE = '23514'; END IF;
  IF p.lant IS NOT NULL THEN
    SELECT q.* INTO pas FROM public.ctc_pvla_lanturi q WHERE q.profil_versiune_id = p.profil_versiune_id AND q.lant = p.lant AND q.faza_cod = p.faza_cod AND q.obiect IS NOT DISTINCT FROM p.obiect;
    IF pas.id IS NULL THEN RAISE EXCEPTION 'ctc: faza % nu e în lanțul % pe obiectul %', p.faza_cod, p.lant, coalesce(p.obiect, '(lipsă)') USING ERRCODE = '23514'; END IF;
    v_cu_p := cardinality(pas.roluri_sondaj) > 0;
  ELSIF NOT v_import THEN
    RAISE EXCEPTION 'ctc: lanțul și obiectul PV-ului sunt obligatorii la emitere' USING ERRCODE = '23514';
  END IF;
  -- datele: obligatorii la emitere, niciodată în viitor (Europe/Bucharest)
  IF NOT v_import AND (p.data_inceput IS NULL OR p.data_sfarsit IS NULL) THEN RAISE EXCEPTION 'ctc: data (sau intervalul de zile) al verificării e obligatorie' USING ERRCODE = '23514'; END IF;
  IF p.data_inceput > v_azi OR p.data_sfarsit > v_azi THEN RAISE EXCEPTION 'ctc: data verificării nu poate fi în viitor' USING ERRCODE = '23514'; END IF;
  -- localizarea: sector(e) / punct în unitate; obiect; „ca în document” doar la import
  IF NOT v_import AND p.localizare IS NULL THEN RAISE EXCEPTION 'ctc: localizarea (sectorul / punctul / obiectul) e obligatorie' USING ERRCODE = '23514'; END IF;
  IF p.localizare ->> 'tip' IN ('interval', 'punct') AND (u.localizare <> 'interval_km' OR u.km_start_m IS NULL OR u.km_end_m IS NULL) THEN
    RAISE EXCEPTION 'ctc: sectorul pe km cere o unitate cu interval de km' USING ERRCODE = '23514';
  END IF;
  IF p.localizare ->> 'tip' = 'interval' THEN
    IF jsonb_typeof(p.localizare -> 'segmente') IS DISTINCT FROM 'array' OR jsonb_array_length(p.localizare -> 'segmente') = 0 THEN
      RAISE EXCEPTION 'ctc: sectorul cere cel puțin un segment de km' USING ERRCODE = '22023';
    END IF;
    v_prev := NULL;
    FOR v_seg IN SELECT e FROM jsonb_array_elements(p.localizare -> 'segmente') e LOOP
      -- L18: o cheie LIPSĂ dă jsonb_typeof NULL, deci comparația e IS DISTINCT FROM (un segment gol {} = refuz, nu omis din text)
      IF jsonb_typeof(v_seg) IS DISTINCT FROM 'object' OR jsonb_typeof(v_seg -> 'de_la_m') IS DISTINCT FROM 'number' OR jsonb_typeof(v_seg -> 'pana_la_m') IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION 'ctc: segmentul de km cere de_la_m și pana_la_m numerice' USING ERRCODE = '22023';
      END IF;
      v_a := (v_seg ->> 'de_la_m')::numeric; v_b := (v_seg ->> 'pana_la_m')::numeric;
      IF v_a >= v_b OR (v_prev IS NOT NULL AND v_a < v_prev) OR v_a < u.km_start_m OR v_b > u.km_end_m THEN
        RAISE EXCEPTION 'ctc: segmentele de km trebuie ordonate, fără suprapuneri, în interiorul unității (% – %)', u.km_start_m, u.km_end_m USING ERRCODE = '23514';
      END IF;
      v_prev := v_b;
    END LOOP;
  ELSIF p.localizare ->> 'tip' = 'punct' THEN
    IF jsonb_typeof(p.localizare -> 'km_m') IS DISTINCT FROM 'number' OR (p.localizare ->> 'km_m')::numeric < u.km_start_m OR (p.localizare ->> 'km_m')::numeric > u.km_end_m THEN
      RAISE EXCEPTION 'ctc: punctul de km trebuie în interiorul unității (% – %)', u.km_start_m, u.km_end_m USING ERRCODE = '23514';
    END IF;
  ELSIF p.localizare ->> 'tip' = 'ca_in_document' AND NOT v_import THEN
    RAISE EXCEPTION 'ctc: „ca în document” e doar pentru actele importate' USING ERRCODE = '23514';
  END IF;
  -- subtraversarea: a cărții, activă, cu lanțul derivat din tip + metodă (S6); obligatorie pe lanțurile de subtraversare la emitere
  IF p.subtraversare_id IS NOT NULL THEN
    SELECT q.* INTO x FROM public.ctc_subtraversari q WHERE q.id = p.subtraversare_id AND q.carte_id = p.carte_id AND q.stare = 'activa';
    IF x.id IS NULL THEN RAISE EXCEPTION 'ctc: subtraversarea nu există, e anulată sau e a altei cărți' USING ERRCODE = '23514'; END IF;
    IF p.lant IS NOT NULL AND public.fn_ctc_pvla_lant_subtraversare(x.tip, x.metoda) IS DISTINCT FROM p.lant THEN
      RAISE EXCEPTION 'ctc: lanțul PV-ului (%) nu e lanțul derivat al subtraversării (%)', p.lant, public.fn_ctc_pvla_lant_subtraversare(x.tip, x.metoda) USING ERRCODE = '23514';
    END IF;
    v_foto_x := jsonb_build_object('id', x.id, 'cod', x.cod, 'denumire', x.denumire, 'km_start_m', x.km_start_m, 'km_end_m', x.km_end_m, 'lungime_teava_m', x.lungime_teava_m,
                                   'lungime_tub_m', x.lungime_tub_m, 'tip', x.tip, 'metoda', x.metoda, 'plansa', x.plansa, 'executie', x.executie, 'versiune', x.versiune, 'stare', x.stare);
  ELSIF NOT v_import AND p.lant NOT IN ('fir_curent', 'alte') THEN
    RAISE EXCEPTION 'ctc: pe lanțul % PV-ul cere subtraversarea (registrul S6)', p.lant USING ERRCODE = '23514';
  END IF;
  -- participarea proiectantului: decisă pe fazele cu „P sondaj”; „nu se aplică” pe celelalte
  IF v_cu_p AND p.proiectant_participare NOT IN ('a_participat', 'absent_sondaj') THEN
    RAISE EXCEPTION 'ctc: faza cere proiectantul (sondaj): participarea trebuie decisă (a participat / nu a participat)' USING ERRCODE = '23514';
  ELSIF NOT v_cu_p AND NOT v_import AND p.proiectant_participare <> 'nu_se_aplica' THEN
    RAISE EXCEPTION 'ctc: faza nu cere proiectantul: participarea = „nu se aplică”' USING ERRCODE = '23514';
  END IF;
  -- cantitățile: chei exacte ale fazei, numere ≥ 0 cu cel mult 2 zecimale (refuz, nu rotunjire), întregii întregi; la emitere toate cele cerute
  FOR v_k, v_v IN SELECT * FROM jsonb_each(p.cantitati) LOOP
    IF NOT (v_k = ANY (fz.cantitati)) OR jsonb_typeof(v_v) <> 'number' THEN RAISE EXCEPTION 'ctc: cantitatea % nu e cerută de fază sau nu e număr', v_k USING ERRCODE = '22023'; END IF;
    IF (v_v #>> '{}')::numeric < 0 OR scale((v_v #>> '{}')::numeric) > 2
       OR (public.fn_ctc_pvla_optiuni() -> 'cantitati' -> v_k ->> 'tip' = 'intreg' AND trunc((v_v #>> '{}')::numeric) <> (v_v #>> '{}')::numeric) THEN
      RAISE EXCEPTION 'ctc: cantitatea % e negativă, are peste 2 zecimale sau nu e întreg', v_k USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF NOT v_import AND EXISTS (SELECT 1 FROM unnest(fz.cantitati) k WHERE NOT (p.cantitati ? k)) THEN
    RAISE EXCEPTION 'ctc: lipsesc cantități cerute de fază: %', (SELECT string_agg(k, ', ') FROM unnest(fz.cantitati) k WHERE NOT (p.cantitati ? k)) USING ERRCODE = '23514';
  END IF;
  IF p.teava IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(p.teava) k WHERE NOT (k = ANY (public.fn_ctc_pvla_registru_lista('teava_chei'))))
       OR (p.teava ? 'dn' AND (jsonb_typeof(p.teava -> 'dn') <> 'number' OR (p.teava ->> 'dn')::numeric <= 0 OR trunc((p.teava ->> 'dn')::numeric) <> (p.teava ->> 'dn')::numeric))
       OR (p.teava ? 'dn_tub' AND (jsonb_typeof(p.teava -> 'dn_tub') <> 'number' OR (p.teava ->> 'dn_tub')::numeric <= 0))
       OR (p.teava ? 'de_mm' AND (jsonb_typeof(p.teava -> 'de_mm') <> 'number' OR (p.teava ->> 'de_mm')::numeric <= 0))
       OR (p.teava ? 'grosimi_mm' AND (jsonb_typeof(p.teava -> 'grosimi_mm') <> 'array' OR jsonb_array_length(p.teava -> 'grosimi_mm') = 0
            OR EXISTS (SELECT 1 FROM jsonb_array_elements(p.teava -> 'grosimi_mm') g WHERE jsonb_typeof(g) <> 'number' OR (g #>> '{}')::numeric <= 0)))
       OR (p.teava ? 'marca' AND (jsonb_typeof(p.teava -> 'marca') <> 'string' OR (p.teava ->> 'marca') !~ '^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,29}$')) THEN
      RAISE EXCEPTION 'ctc: țeava: chei permise dn, de_mm, grosimi_mm, marca, dn_tub, cu valori pozitive' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF p.planse IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(p.planse) pl WHERE pl !~ '[^[:space:]]' OR pl ~ '[[:cntrl:]]' OR length(pl) > 120) THEN
    RAISE EXCEPTION 'ctc: planșele trebuie nevide, fără caractere de control, max. 120' USING ERRCODE = '22023';
  END IF;
  IF NOT v_import AND (p.planse IS NULL OR p.proiect_nr IS NULL) THEN RAISE EXCEPTION 'ctc: planșele (1–5) și numărul proiectului sunt obligatorii la emitere' USING ERRCODE = '23514'; END IF;
  IF p.dispozitie_santier IS NOT NULL AND (p.dispozitie_santier ->> 'nr' IS NULL OR p.dispozitie_santier ->> 'nr' !~ '[^[:space:]]' OR length(p.dispozitie_santier ->> 'nr') > 40
      OR (p.dispozitie_santier ? 'data' AND (p.dispozitie_santier ->> 'data') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')) THEN
    RAISE EXCEPTION 'ctc: dispoziția de șantier cere nr. (max. 40) și, opțional, data AAAA-LL-ZZ' USING ERRCODE = '22023';
  END IF;
  -- corectura: versiunea corectată e încă vie; interpretările reconfirmate sunt active pe ea; rectificarea de transcriere cere dovada (CHECK-ul o lasă liberă doar pe ciornă)
  IF p.corecteaza_document_id IS NOT NULL THEN
    SELECT q.* INTO dv FROM public.ctc_registru_documente q WHERE q.id = p.corecteaza_document_id;
    IF dv.stare NOT IN ('tiparit', 'semnat', 'in_carte') THEN RAISE EXCEPTION 'ctc: versiunea corectată nu mai e curentă (%); reverifică', dv.stare USING ERRCODE = '40001'; END IF;
    IF p.tip_corectie = 'rectificare_transcriere' AND p.dovada IS NULL THEN RAISE EXCEPTION 'ctc: rectificarea unei transcrieri cere dovada (jurnal / pachet / schemă) înainte de verificare' USING ERRCODE = '23514'; END IF;
    IF EXISTS (SELECT 1 FROM unnest(p.interpretari_reconfirmate) i WHERE NOT EXISTS (SELECT 1 FROM public.ctc_pvla_interpretari z WHERE z.id = i AND z.document_id = dv.id AND z.stare = 'activa')) THEN
      RAISE EXCEPTION 'ctc: o interpretare reconfirmată nu e activă pe versiunea corectată' USING ERRCODE = '23514';
    END IF;
    -- §2.5: fiecare interpretare reconfirmată rămâne VALIDĂ față de conținutul CORECTAT (sectorul rectificat, lanțul / subtraversarea completate) — aceeași
    -- validare ca la confirmare (fn_ctc_pvla_reg_interpretare_valida); o interpretare care contrazice actul nou NU trece pe versiunea nouă
    FOR zi IN SELECT q.* FROM public.ctc_pvla_interpretari q WHERE q.id = ANY (p.interpretari_reconfirmate) ORDER BY q.id LOOP
      PERFORM public.fn_ctc_pvla_reg_interpretare_valida(p.id, zi.tip, zi.valoare);
    END LOOP;
    -- §2.4.1: un câmp de identitate NULL în actul corectat (lanț / obiect / subtraversare) se COMPLETEAZĂ doar din interpretarea confirmată activă pe versiunea
    -- curentă, reconfirmată pe ciornă (în interpretari_reconfirmate) și cu ACEEAȘI valoare; altfel rămâne NULL și în versiunea nouă
    SELECT q.* INTO sursa FROM public.ctc_pvla q WHERE q.document_id = dv.id;
    IF sursa.id IS NOT NULL THEN
      IF ((sursa.lant IS NULL AND p.lant IS NOT NULL) OR (sursa.obiect IS NULL AND p.obiect IS NOT NULL))
         AND NOT EXISTS (SELECT 1 FROM public.ctc_pvla_interpretari z WHERE z.id = ANY (p.interpretari_reconfirmate) AND z.document_id = dv.id AND z.stare = 'activa'
                           AND z.tip = 'lant_obiect' AND z.valoare ->> 'lant' = p.lant AND z.valoare ->> 'obiect' = p.obiect) THEN
        RAISE EXCEPTION 'ctc: lanțul / obiectul necunoscut al actului se completează doar din interpretarea confirmată „lant_obiect”, reconfirmată pe ciornă (§2.4.1)' USING ERRCODE = '23514';
      END IF;
      IF sursa.subtraversare_id IS NULL AND p.subtraversare_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM public.ctc_pvla_interpretari z WHERE z.id = ANY (p.interpretari_reconfirmate) AND z.document_id = dv.id AND z.stare = 'activa'
                           AND z.tip = 'subtraversare' AND (z.valoare ->> 'subtraversare_id')::bigint = p.subtraversare_id) THEN
        RAISE EXCEPTION 'ctc: subtraversarea necunoscută a actului se completează doar din interpretarea confirmată „subtraversare”, reconfirmată pe ciornă (§2.4.1)' USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;
  -- textul aprobat al cărții (la emitere) și șablonul aprobat (varianta cu / fără proiectant); la corectura unui import textele sunt ale actului
  IF NOT v_import THEN
    SELECT q.* INTO t FROM public.ctc_pvla_texte q WHERE q.carte_id = p.carte_id AND q.lant = p.lant AND q.faza_cod = p.faza_cod AND q.obiect = p.obiect AND q.stare = 'aprobat';
    IF t.id IS NULL THEN RAISE EXCEPTION 'ctc: textul fix al pasului (%, %, %) nu e aprobat (Catalog PVLA, D12)', p.lant, p.faza_cod, p.obiect USING ERRCODE = '23514'; END IF;
  END IF;
  SELECT q.* INTO s FROM public.ctc_pvla_sabloane q WHERE q.carte_id = p.carte_id AND q.cu_proiectant = v_cu_p AND q.stare = 'aprobat';
  IF s.id IS NULL THEN RAISE EXCEPTION 'ctc: șablonul DOCX aprobat lipsește (varianta %)', CASE WHEN v_cu_p THEN 'cu proiectant' ELSE 'fără proiectant' END USING ERRCODE = '23514'; END IF;
  -- valorile câmpurilor {…}: cantitățile + țeava + tronsonul + subtraversarea
  v_val := p.cantitati || coalesce(p.teava - 'grosimi_mm', '{}'::jsonb)
           || jsonb_build_object('tronson', u.cod, 'subtraversare', CASE WHEN x.id IS NULL THEN NULL ELSE x.cod || ' ' || x.denumire END,
                                 'grosimi_mm', (SELECT string_agg(trim_scale((g #>> '{}')::numeric)::text, ' și ') FROM jsonb_array_elements(coalesce(p.teava -> 'grosimi_mm', '[]'::jsonb)) g));
  IF v_import THEN v_titlu := p.titlu; v_concl := p.concluzie; v_se := p.se_poate_trece_la;
  ELSE v_titlu := public.fn_ctc_pvla_reg_reda(t.titlu, v_val); v_concl := public.fn_ctc_pvla_reg_reda(t.concluzie, v_val); v_se := public.fn_ctc_pvla_reg_reda(t.se_poate_trece_la, v_val); END IF;
  -- semnatarii (§2.8): data de referință = data_sfarsit; exact un titular sigur = ales; mai mulți = alegerea explicită; niciunul = refuz
  v_roluri := public.fn_ctc_pvla_lista('roluri_baza') || CASE WHEN p.proiectant_participare = 'a_participat' THEN ARRAY['proiectant'] ELSE '{}'::text[] END;
  v_tip_rte := CASE WHEN p.volum = 'conducta' THEN 'RTE' ELSE 'RTE_MEC' END;
  FOREACH v_rol IN ARRAY v_roluri LOOP
    IF p.data_sfarsit IS NULL THEN
      -- doar corectura unui import fără dată: fotografia ține numele din actul original, fără identitate afirmată (criteriile §2.8 dau „necunoscut”)
      v_ales := jsonb_build_object('rol', v_rol, 'sursa', 'act_original', 'nume', p.texte_act -> v_rol ->> 'nume', 'prenume', p.texte_act -> v_rol ->> 'prenume', 'data_referinta', NULL);
    ELSE
      IF v_rol IN ('ctc', 'sef_santier', 'rte') THEN
        SELECT coalesce(jsonb_agg(jsonb_build_object('rol', v_rol, 'sursa', z.sursa, 'employee_id', z.employee_id, 'hr_decizie_id', z.hr_decizie_id, 'nume_complet', e.name) ORDER BY z.employee_id), '[]'::jsonb)
          INTO v_cand
          FROM (SELECT DISTINCT ON (q.employee_id) q.* FROM public.fn_ctc_titulari_interne(p.proiect_id, v_rol, p.data_sfarsit) q
                 WHERE q.perioada_sigura AND (v_rol <> 'rte' OR q.tip_cod = v_tip_rte) ORDER BY q.employee_id, q.hr_decizie_id) z
          JOIN public.employees e ON e.id = z.employee_id;
      ELSE
        SELECT coalesce(jsonb_agg(jsonb_build_object('rol', v_rol, 'sursa', 'semnatar_extern', 'semnatar_extern_id', e.id, 'nume_complet', e.nume) ORDER BY e.id), '[]'::jsonb) INTO v_cand
          FROM public.ctc_carte_semnatari_externi e
         WHERE e.carte_id = p.carte_id AND e.rol = v_rol AND e.volum = p.volum AND e.stare = 'activa' AND e.de_la <= p.data_sfarsit AND (e.pana_la IS NULL OR e.pana_la >= p.data_sfarsit);
      END IF;
      v_n := jsonb_array_length(v_cand);
      IF v_n = 1 THEN v_ales := v_cand -> 0;
      ELSIF v_n > 1 THEN
        SELECT c INTO v_ales FROM jsonb_array_elements(v_cand) c WHERE coalesce(c ->> 'employee_id', c ->> 'semnatar_extern_id') = p.semnatari_alesi ->> v_rol;
        IF v_ales IS NULL THEN RAISE EXCEPTION 'ctc: rolul % are % titulari la data PV-ului: alegerea explicită a CTC e necesară', v_rol, v_n USING ERRCODE = '23514'; END IF;
      ELSE
        RAISE EXCEPTION 'ctc: rolul % nu are un titular sigur la data PV-ului (%)', v_rol, p.data_sfarsit USING ERRCODE = '23514';
      END IF;
      v_nume := v_ales ->> 'nume_complet';
      v_ales := v_ales || jsonb_build_object('nume', split_part(v_nume, ' ', 1), 'prenume', nullif(btrim(substr(v_nume, length(split_part(v_nume, ' ', 1)) + 1)), ''), 'data_referinta', p.data_sfarsit);
      IF v_ales ->> 'prenume' IS NULL THEN RAISE EXCEPTION 'ctc: numele semnatarului % nu are prenume („NUME PRENUME”)', v_rol USING ERRCODE = '23514'; END IF;
    END IF;
    v_foto := v_foto || jsonb_build_object(v_rol, v_ales);
  END LOOP;
  -- amprenta canonică (tablouri ordonate, NULL păstrat): conținutul PV-ului fără coloanele derivate + sursele
  v_corp := jsonb_build_object(
    'pv', to_jsonb(p) - ARRAY['amprenta', 'verificat_de', 'verificat_la', 'manifest', 'stare', 'versiune', 'actualizat_de', 'actualizat_la', 'document_id', 'semnatari_fotografie',
                              'subtraversare_fotografie', 'text_id', 'reguli_id', 'sablon_id', 'sablon_sha256', 'titlu', 'concluzie', 'se_poate_trece_la', 'creat_la'],
    'suduri', (SELECT coalesce(jsonb_agg(jsonb_build_array(w.sudura_id, w.remediere, w.obiect, w.identificator) ORDER BY w.sudura_id, w.remediere), '[]'::jsonb) FROM public.ctc_pvla_suduri w WHERE w.pvla_id = p.id),
    'unitate', jsonb_build_object('id', u.id, 'cod', u.cod, 'stare', u.stare, 'localizare', u.localizare, 'km_start_m', u.km_start_m, 'km_end_m', u.km_end_m, 'tronson_id', u.tronson_id),
    'subtraversare', v_foto_x,
    'text', CASE WHEN t.id IS NULL THEN NULL ELSE jsonb_build_object('id', t.id, 'versiune', t.versiune, 'stare', t.stare) END,
    'reguli', jsonb_build_object('id', reg.id, 'versiune', reg.versiune),
    'sablon', jsonb_build_object('id', s.id, 'sha256', s.sha256, 'stare', s.stare),
    'semnatari', v_foto,
    'redat', jsonb_build_object('titlu', v_titlu, 'concluzie', v_concl, 'se_poate_trece_la', v_se),
    'corectat', CASE WHEN dv.id IS NULL THEN NULL ELSE jsonb_build_object('id', dv.id, 'document_uid', dv.document_uid, 'versiune', dv.versiune, 'stare', dv.stare) END,
    'interpretari', (SELECT coalesce(jsonb_agg(jsonb_build_array(z.id, z.tip, z.valoare, z.amprenta) ORDER BY z.id), '[]'::jsonb) FROM public.ctc_pvla_interpretari z WHERE z.id = ANY (p.interpretari_reconfirmate)));
  RETURN jsonb_build_object('amprenta', md5(v_corp::text), 'semnatari', v_foto, 'subtraversare', v_foto_x, 'text_id', t.id, 'reguli_id', reg.id, 'sablon_id', s.id,
                            'sablon_sha256', s.sha256, 'cu_proiectant', v_cu_p, 'titlu', v_titlu, 'concluzie', v_concl, 'se_poate_trece_la', v_se);
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_reg_valideaza(bigint) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_reg_valideaza(bigint) IS 'CTC (intern S4b): validările de emitere (§3.4) + alegerea semnatarilor (§2.8) + fotografia S6 + textele redate + amprenta canonică (§2.7). O singură definiție: verificarea CTC și tipărirea (recalculare sub lock) o cheamă identic. 20270205a.';

-- câmpurile manifestului (§2.6): fiecare rubrică a șablonului are EXACT o formă — valoare / text_act (actul original, doar la corectura unui import) /
-- necompletat_formular (doar rubricile admise de profil); o rubrică fără formă admisă = refuz (nimic alocat). Semnatarii = { rol: { nume, prenume } } +
-- proiectantul cu participarea (forma cerută de src/ctc/pvlaDocx.js).
CREATE FUNCTION public.fn_ctc_pvla_reg_campuri(p_pvla bigint, p_numar text, p_v jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE p public.ctc_pvla%ROWTYPE; u public.ctc_carte_unitati%ROWTYPE; v_import boolean; brut jsonb; rez jsonb := '{}'::jsonb; k text; val text; semn jsonb := '{}'::jsonb; f jsonb; r text;
BEGIN
  SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = p_pvla;
  SELECT q.* INTO u FROM public.ctc_carte_unitati q WHERE q.id = p.unitate_id;
  v_import := p.profil_validare = 'corectura_import';
  brut := jsonb_build_object(
    'nr', p_numar,
    'data', CASE WHEN p.data_inceput IS NULL THEN NULL WHEN p.data_sfarsit IS DISTINCT FROM p.data_inceput THEN to_char(p.data_inceput, 'DD.MM.YYYY') || ' – ' || to_char(p.data_sfarsit, 'DD.MM.YYYY') ELSE to_char(p.data_inceput, 'DD.MM.YYYY') END,
    'faza', p_v ->> 'titlu',
    'identificare', CASE p.localizare ->> 'tip'
                      WHEN 'interval' THEN 'între ' || (SELECT string_agg(public.fn_ctc_pvla_reg_km((e ->> 'de_la_m')::numeric) || ' – ' || public.fn_ctc_pvla_reg_km((e ->> 'pana_la_m')::numeric), '; ')
                                                       FROM jsonb_array_elements(p.localizare -> 'segmente') e)
                      WHEN 'punct' THEN 'la ' || public.fn_ctc_pvla_reg_km((p.localizare ->> 'km_m')::numeric)
                      WHEN 'obiect' THEN coalesce(p.localizare ->> 'descriere', u.denumire)
                      ELSE NULL END,
    'proiect_nr', p.proiect_nr,
    'planse', array_to_string(p.planse, ', '),
    'dispozitie_nr', CASE WHEN p.dispozitie_santier IS NULL THEN CASE WHEN v_import THEN NULL ELSE '-' END ELSE p.dispozitie_santier ->> 'nr' END,
    'dispozitie_data', CASE WHEN p.dispozitie_santier IS NULL THEN CASE WHEN v_import THEN NULL ELSE '-' END
                            WHEN p.dispozitie_santier ? 'data' THEN to_char((p.dispozitie_santier ->> 'data')::date, 'DD.MM.YYYY') ELSE '-' END,
    'concluzii', p_v ->> 'concluzie',
    'se_poate_trece_la', p_v ->> 'se_poate_trece_la');
  FOREACH k IN ARRAY public.fn_ctc_pvla_registru_lista('rubrici') LOOP
    val := brut ->> k;
    IF val ~ '[^[:space:]]' THEN rez := rez || jsonb_build_object(k, jsonb_build_object('forma', 'valoare', 'text', val));
    ELSIF v_import AND k = ANY (public.fn_ctc_pvla_registru_lista('rubrici_necompletat_import')) THEN
      val := p.texte_act ->> k;
      rez := rez || jsonb_build_object(k, CASE WHEN val ~ '[^[:space:]]' THEN jsonb_build_object('forma', 'text_act', 'text', val) ELSE jsonb_build_object('forma', 'necompletat_formular') END);
    ELSE
      RAISE EXCEPTION 'ctc: rubrica „%” nu are valoare în PV (nimic tipărit)', k USING ERRCODE = '23514';
    END IF;
  END LOOP;
  FOREACH r IN ARRAY public.fn_ctc_pvla_lista('roluri_baza') LOOP
    f := p_v -> 'semnatari' -> r;
    IF f ->> 'nume' ~ '[^[:space:]]' AND f ->> 'prenume' ~ '[^[:space:]]' THEN semn := semn || jsonb_build_object(r, jsonb_build_object('nume', f ->> 'nume', 'prenume', f ->> 'prenume'));
    ELSIF v_import THEN
      semn := semn || jsonb_build_object(r, jsonb_build_object('nume', CASE WHEN f ->> 'nume' ~ '[^[:space:]]' THEN to_jsonb(f ->> 'nume') ELSE jsonb_build_object('forma', 'necompletat_formular') END,
                                                              'prenume', CASE WHEN f ->> 'prenume' ~ '[^[:space:]]' THEN to_jsonb(f ->> 'prenume') ELSE jsonb_build_object('forma', 'necompletat_formular') END));
    ELSE
      RAISE EXCEPTION 'ctc: semnatarul % nu are nume și prenume', r USING ERRCODE = '23514';
    END IF;
  END LOOP;
  f := p_v -> 'semnatari' -> 'proiectant';
  semn := semn || jsonb_build_object('proiectant', jsonb_build_object('participare', p.proiectant_participare) || CASE WHEN f IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('nume', f ->> 'nume', 'prenume', f ->> 'prenume') END);
  RETURN jsonb_build_object('campuri', rez, 'semnatari', semn);
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_reg_campuri(bigint, text, jsonb) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_reg_campuri(bigint, text, jsonb) IS 'CTC (intern S4b): câmpurile manifestului (§2.6) — fiecare rubrică cu exact o formă (valoare / text_act / necompletat_formular după profil) + semnatarii pe rol; rubrică fără formă admisă = refuz. 20270205a.';

-- tipărirea unui PV (sub lock-urile RPC-ului apelant: carte KEY SHARE, configurația / regulile FOR SHARE, pachetul FOR UPDATE, PV-ul FOR UPDATE):
--   recalculează amprenta (40001 la orice diferență) → documentul S0b prin funcția INTERNĂ (cheia derivată determinist din cheia S4b + id; emitere cu
--   p_tipareste = true SAU versiunea nouă la corectură, cu rolurile recalculate) → manifestul (imuabil) → PV-ul tipărit → interpretările reconfirmate
--   copiate pe versiunea nouă. Ordinea lock-urilor (L06): PV FOR UPDATE (apelant) → documentul vechi FOR UPDATE → cheia S0b → carte KEY SHARE (reintrant)
--   → configurația FOR SHARE → documentul → advisory serie → seria FOR UPDATE.
CREATE FUNCTION public.fn_ctc_pvla_reg_tipareste_intern(p_cheie uuid, p_pvla bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE p public.ctc_pvla%ROWTYPE; v jsonb; d public.ctc_registru_documente%ROWTYPE; v_roluri text[]; v_poz text; v_numar text; v_m jsonb; v_k uuid; z record;
        reg public.ctc_pvla_reguli%ROWTYPE;
BEGIN
  SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = p_pvla;
  IF p.stare <> 'verificata' THEN RAISE EXCEPTION 'ctc: tipărirea cere un PV verificat de CTC (PV-ul % e %)', p.id, p.stare USING ERRCODE = '23514'; END IF;
  -- L01 / L03: la corectură, documentul vechi se blochează ÎNAINTEA validării finale (interpretările lui nu se mai pot înlocui între validare și copiere:
  -- fn_ctc_pvla_interpretare_confirma ține documentul FOR SHARE); versiunea corectată trebuie să fie încă cea curentă
  IF p.corecteaza_document_id IS NOT NULL THEN
    PERFORM 1 FROM public.ctc_registru_documente q WHERE q.id = p.corecteaza_document_id FOR UPDATE;
    IF NOT EXISTS (SELECT 1 FROM public.ctc_registru_documente q WHERE q.id = p.corecteaza_document_id AND q.stare IN ('tiparit', 'semnat', 'in_carte')) THEN
      RAISE EXCEPTION 'ctc: versiunea corectată nu mai e curentă; reverifică' USING ERRCODE = '40001';
    END IF;
  END IF;
  v := public.fn_ctc_pvla_reg_valideaza(p.id);
  IF v ->> 'amprenta' IS DISTINCT FROM p.amprenta THEN
    RAISE EXCEPTION 'ctc: conținutul sau sursele PV-ului % s-au schimbat după verificare (text, reguli, șablon, subtraversare, titulari); reverifică', p.id USING ERRCODE = '40001';
  END IF;
  v_roluri := CASE WHEN p.proiectant_participare = 'a_participat' THEN ARRAY['proiectant'] ELSE '{}'::text[] END;
  v_poz := coalesce(public.fn_ctc_pvla_registru_optiuni() -> 'pozitie_pe_volum' ->> p.volum, public.fn_ctc_pvla_registru_optiuni() ->> 'pozitie_implicita');
  v_k := md5(p_cheie::text || ':' || p.id::text)::uuid;
  IF p.corecteaza_document_id IS NOT NULL THEN
    d := public.fn_ctc_registru_versiune_noua_intern(v_k, p.corecteaza_document_id, p.motiv, v_roluri);
  ELSE
    SELECT q.* INTO reg FROM public.ctc_pvla_reguli q WHERE q.id = (v ->> 'reguli_id')::bigint;
    IF reg.serie_pvla = 'necunoscut' THEN RAISE EXCEPTION 'ctc: regula seriei PVLA e „necunoscut” (Catalog PVLA): se decide înaintea primei tipăriri' USING ERRCODE = '23514'; END IF;
    IF reg.serie_pvla = 'continua_serie_istorica' AND NOT EXISTS (SELECT 1 FROM public.ctc_registru_serii_continuare k WHERE k.carte_id = p.carte_id AND k.volum = p.volum) THEN
      RAISE EXCEPTION 'ctc: seria „A” continuă istoricul: CTC confirmă întâi ultimul număr de pe hârtie (pornirea seriei)' USING ERRCODE = '23514';
    END IF;
    d := public.fn_ctc_registru_emite_intern(v_k, p.carte_id, v_poz, p.unitate_id, NULL, CASE WHEN cardinality(v_roluri) = 0 THEN NULL ELSE v_roluri END, true);
  END IF;
  -- numărul tipărit: al emiterii („721A”) sau, la corectura unui act importat, identitatea istorică (numărul tipărit al actului; un act istoric FĂRĂ număr
  -- rămâne fără număr, §2.9 a → rubrica „nr” din textul actului / necompletată); un document EMIS fără număr = refuz
  v_numar := coalesce(public.fn_ctc_registru_numar_afisat(d.serie_id, d.numar), d.numar_tiparit);
  IF v_numar IS NULL AND d.origine <> 'import_istoric' THEN RAISE EXCEPTION 'ctc: documentul nu a primit număr (politica de numerotare a PVLA din configurația cărții)' USING ERRCODE = '23514'; END IF;
  v_m := jsonb_build_object('pvla_id', p.id, 'document_id', d.id, 'document_uid', d.document_uid, 'versiune', d.versiune, 'serie_id', d.serie_id, 'numar', d.numar, 'numar_afisat', v_numar,
                            'sablon_id', (v ->> 'sablon_id')::bigint, 'sablon_sha256', v ->> 'sablon_sha256', 'cu_proiectant', (v ->> 'cu_proiectant')::boolean, 'amprenta', v ->> 'amprenta',
                            'faza_cod', p.faza_cod, 'lant', p.lant, 'obiect', p.obiect, 'unitate_id', p.unitate_id)
         || public.fn_ctc_pvla_reg_campuri(p.id, v_numar, v);
  UPDATE public.ctc_pvla q SET stare = 'tiparita', document_id = d.id, manifest = v_m, versiune = q.versiune + 1 WHERE q.id = p.id;
  FOR z IN SELECT i.* FROM public.ctc_pvla_interpretari i WHERE i.id = ANY (p.interpretari_reconfirmate) AND i.document_id = p.corecteaza_document_id AND i.stare = 'activa' ORDER BY i.id LOOP
    INSERT INTO public.ctc_pvla_interpretari (carte_id, proiect_id, document_id, amprenta, tip, valoare, sursa, dovada, motiv, versiune, stare, creat_de)
    VALUES (p.carte_id, p.proiect_id, d.id, v ->> 'amprenta', z.tip, z.valoare, z.sursa, z.dovada, left('Reconfirmată la corectură: ' || p.motiv, 500), 1, 'activa', auth.uid());
  END LOOP;
  RETURN v_m;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_reg_tipareste_intern(uuid, bigint) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_pvla_reg_tipareste_intern(uuid, bigint) IS 'CTC (intern S4b): tipărirea unui PV verificat sub lock-urile apelantului — amprenta recalculată (40001 la diferență), documentul S0b prin funcția internă (emitere / versiune nouă la corectură), manifestul imuabil, interpretările reconfirmate. 20270205a.';

-- ─── 9. RPC-urile (SECURITY DEFINER, proprietar postgres; EXECUTE doar authenticated). FIECARE: dreptul de scriere pe carte + accesul la proiect
--     ÎNAINTEA oricărui răspuns diferențiat (fn_ctc_pvla_reg_acces: NULL / inexistent / nepermis = același 42501) → ÎNCADRARE (orice eroare de după trece
--     prin reverificarea dreptului + accesului în handler; altfel 42501 generic) → cheia de intenție (reîncercarea reverifică dreptul + accesul înaintea
--     rezultatului vechi) → lock-urile în ordinea §2.6 → scrierile → FINAL (reverificare) → rezultat. ───────────────────────────────────────────────
-- ciorna: creare (p_pvla NULL) / editare (CAS pe versiunea citită) a unui PV; p_date = DOAR cheile din campuri_ciorna (cheie prezentă = valoarea se scrie,
-- și NULL); sudurile (antet + linii într-UN RPC, L02) se verifică pe proiectul cărții (izo_suduri, fără FK); orice editare întoarce PV-ul în „ciorna”
-- (fotografiile și amprenta se șterg; o verificare nouă e necesară). Corectura: identitatea înghețată (garda), sectorul / datele doar ca rectificare cu dovadă
-- și suprapunere cu sectorul vechi (§2.4.1). Ordinea lock-urilor: cheie → carte KEY SHARE → configurația FOR SHARE → unitatea FOR SHARE → pachetul FOR UPDATE → PV FOR UPDATE.
CREATE FUNCTION public.fn_ctc_pvla_ciorna_salveaza(p_cheie uuid, p_carte bigint, p_pvla bigint, p_versiune_citita integer, p_date jsonb) RETURNS public.ctc_pvla
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; v_proiect bigint; cfg public.ctc_carte_configuratii%ROWTYPE; u public.ctc_carte_unitati%ROWTYPE; p public.ctc_pvla%ROWTYPE; p0 public.ctc_pvla%ROWTYPE;
        sursa public.ctc_pvla%ROWTYPE; v_s jsonb; v_n integer; v_unitate bigint; v_origine text; v_loc jsonb; v_di date; v_ds date; v_schimba boolean;
BEGIN
  IF p_pvla IS NULL THEN v_carte := p_carte;
  ELSE SELECT q.carte_id INTO v_carte FROM public.ctc_pvla q WHERE q.id = p_pvla AND q.carte_id = p_carte; END IF;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_ciorna_salveaza
  BEGIN
    IF jsonb_typeof(p_date) IS DISTINCT FROM 'object' OR length(p_date::text) > 200000
       OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_date) k WHERE NOT (k = ANY (public.fn_ctc_pvla_registru_lista('campuri_ciorna') || ARRAY['titlu', 'concluzie', 'se_poate_trece_la']))) THEN
      RAISE EXCEPTION 'ctc: ciorna PV cere un obiect cu cheile din lista campuri_ciorna' USING ERRCODE = '22023';
    END IF;
    IF (p_pvla IS NULL) <> (p_versiune_citita IS NULL) THEN RAISE EXCEPTION 'ctc: la editare se dă PV-ul și versiunea citită; la creare niciunul' USING ERRCODE = '22023'; END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'ciorna_salveaza', md5(jsonb_build_array(p_carte, p_pvla, p_versiune_citita, p_date)::text));
    IF v_rez IS NOT NULL THEN
      PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
      SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = (v_rez ->> 'id')::bigint; RETURN p;
    END IF;
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    SELECT k.* INTO cfg FROM public.ctc_carte_configuratii k WHERE k.carte_id = v_carte AND k.stare = 'activa' FOR SHARE;
    IF cfg.id IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu are configurație activă (Schelet carte)' USING ERRCODE = '23514'; END IF;
    IF p_pvla IS NOT NULL THEN SELECT q.* INTO p0 FROM public.ctc_pvla q WHERE q.id = p_pvla; END IF;
    v_unitate := CASE WHEN p_date ? 'unitate_id' THEN (p_date ->> 'unitate_id')::bigint ELSE p0.unitate_id END;
    SELECT q.* INTO u FROM public.ctc_carte_unitati q WHERE q.id = v_unitate AND q.carte_id = v_carte AND q.stare = 'activa' FOR SHARE;
    IF u.id IS NULL THEN RAISE EXCEPTION 'ctc: unitatea nu e o unitate activă a cărții' USING ERRCODE = '23514'; END IF;
    -- formele câmpurilor jsonb: JSON null = câmp șters (NULL SQL, normalizat la scriere); altfel obiect / listă după câmp (L18: nimic „scalar” nu trece ca obiect)
    IF EXISTS (SELECT 1 FROM unnest(ARRAY['localizare', 'cantitati', 'teava', 'dispozitie_santier', 'anunt', 'semnatari_alesi', 'texte_act']) k
                WHERE p_date ? k AND jsonb_typeof(p_date -> k) NOT IN ('object', 'null'))
       OR (p_date ? 'planse' AND jsonb_typeof(p_date -> 'planse') NOT IN ('array', 'null'))
       OR (p_date ? 'interpretari_reconfirmate' AND jsonb_typeof(p_date -> 'interpretari_reconfirmate') NOT IN ('array', 'null'))
       OR (p_date ? 'interpretari_reconfirmate' AND EXISTS (SELECT 1 FROM jsonb_array_elements(nullif(p_date -> 'interpretari_reconfirmate', 'null'::jsonb)) e WHERE jsonb_typeof(e) IS DISTINCT FROM 'number')) THEN
      RAISE EXCEPTION 'ctc: localizarea, cantitățile, țeava, dispoziția, anunțul, semnatarii aleși și textele actului sunt obiecte; planșele și interpretările reconfirmate liste (sau null)' USING ERRCODE = '22023';
    END IF;
    -- L09: subtraversarea (dacă e dată) e a cărții PV-ului; altă carte / inexistentă = același refuz generic (fără oracol de existență)
    IF p_date ? 'subtraversare_id' AND (p_date ->> 'subtraversare_id') IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.ctc_subtraversari x WHERE x.id = (p_date ->> 'subtraversare_id')::bigint AND x.carte_id = v_carte) THEN
      RAISE EXCEPTION 'ctc: registrul PVLA cere dreptul în modulul CTC și accesul la proiectul cărții' USING ERRCODE = '42501';
    END IF;
    IF p_date ? 'suduri' THEN
      IF jsonb_typeof(p_date -> 'suduri') IS DISTINCT FROM 'array' OR jsonb_array_length(p_date -> 'suduri') > (public.fn_ctc_pvla_registru_optiuni() -> 'maxime' ->> 'suduri')::int THEN
        RAISE EXCEPTION 'ctc: sudurile PV-ului = listă de { sudura_id, remediere, identificator } (max. %)', public.fn_ctc_pvla_registru_optiuni() -> 'maxime' ->> 'suduri' USING ERRCODE = '22023';
      END IF;
      -- L09: fiecare sudură e a proiectului cărții (refuz generic, fără oracol pe alte proiecte); o intrare fără sudura_id = același refuz
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_date -> 'suduri') e WHERE jsonb_typeof(e) IS DISTINCT FROM 'object' OR jsonb_typeof(e -> 'sudura_id') IS DISTINCT FROM 'number'
                   OR NOT EXISTS (SELECT 1 FROM public.izo_suduri w WHERE w.id = (e ->> 'sudura_id')::bigint AND w.proiect_id = v_proiect)) THEN
        RAISE EXCEPTION 'ctc: registrul PVLA cere dreptul în modulul CTC și accesul la proiectul cărții' USING ERRCODE = '42501';
      END IF;
    END IF;
    IF p_pvla IS NULL THEN
      v_origine := coalesce(p_date ->> 'origine', 'emis');
      IF v_origine NOT IN ('emis', 'restanta') THEN RAISE EXCEPTION 'ctc: o ciornă nouă are originea „emis” sau „restanta”' USING ERRCODE = '22023'; END IF;
      IF p_date ? 'titlu' OR p_date ? 'concluzie' OR p_date ? 'se_poate_trece_la' OR p_date ? 'texte_act' OR p_date ? 'interpretari_reconfirmate' OR p_date ? 'tip_corectie' OR p_date ? 'dovada' THEN
        RAISE EXCEPTION 'ctc: textele actului, interpretările și corectura sunt doar pentru ciornele de corecție' USING ERRCODE = '22023';
      END IF;
      INSERT INTO public.ctc_pvla (carte_id, proiect_id, profil_versiune_id, unitate_id, volum, origine, profil_validare, faza_cod, lant, obiect, subtraversare_id, data_planificata,
                                   data_inceput, data_sfarsit, localizare, cantitati, teava, planse, dispozitie_santier, proiectant_participare, anunt, proiect_nr, observatii,
                                   semnatari_alesi, motiv, stare, versiune, creat_de, actualizat_de)
      VALUES (v_carte, v_proiect, cfg.profil_versiune_id, u.id, u.volum, v_origine, 'emitere', p_date ->> 'faza_cod', p_date ->> 'lant', p_date ->> 'obiect', (p_date ->> 'subtraversare_id')::bigint,
              (p_date ->> 'data_planificata')::date, (p_date ->> 'data_inceput')::date, (p_date ->> 'data_sfarsit')::date, nullif(p_date -> 'localizare', 'null'::jsonb), coalesce(nullif(p_date -> 'cantitati', 'null'::jsonb), '{}'::jsonb),
              nullif(p_date -> 'teava', 'null'::jsonb), CASE WHEN p_date -> 'planse' IS NULL OR jsonb_typeof(p_date -> 'planse') = 'null' THEN NULL ELSE ARRAY(SELECT jsonb_array_elements_text(p_date -> 'planse')) END,
              nullif(p_date -> 'dispozitie_santier', 'null'::jsonb), coalesce(p_date ->> 'proiectant_participare', 'necunoscut'), nullif(p_date -> 'anunt', 'null'::jsonb), public.fn_ctc_pvla_reg_text(p_date ->> 'proiect_nr'),
              public.fn_ctc_pvla_reg_text(p_date ->> 'observatii'), coalesce(nullif(p_date -> 'semnatari_alesi', 'null'::jsonb), '{}'::jsonb), public.fn_ctc_pvla_reg_text(p_date ->> 'motiv'), 'ciorna', 1, auth.uid(), auth.uid())
      RETURNING * INTO p;
    ELSE
      IF p0.pachet_id IS NOT NULL THEN PERFORM 1 FROM public.ctc_pvla_pachete k WHERE k.id = p0.pachet_id FOR UPDATE; END IF;
      SELECT q.* INTO p0 FROM public.ctc_pvla q WHERE q.id = p_pvla FOR UPDATE;
      IF p0.stare NOT IN ('ciorna', 'verificata') THEN RAISE EXCEPTION 'ctc: se editează doar o ciornă (PV-ul e %)', p0.stare USING ERRCODE = '23514'; END IF;
      IF p0.versiune <> p_versiune_citita THEN RAISE EXCEPTION 'ctc: ciorna s-a schimbat între timp (acum v%); reîncarcă', p0.versiune USING ERRCODE = '40001'; END IF;
      IF p_date ? 'origine' AND p_date ->> 'origine' IS DISTINCT FROM p0.origine THEN RAISE EXCEPTION 'ctc: originea PV-ului e înghețată' USING ERRCODE = '23514'; END IF;
      IF p0.profil_validare <> 'corectura_import' AND (p_date ? 'titlu' OR p_date ? 'concluzie' OR p_date ? 'se_poate_trece_la' OR p_date ? 'texte_act') THEN
        RAISE EXCEPTION 'ctc: textele se redau din textul aprobat al catalogului; se editează doar la corectura unui act importat' USING ERRCODE = '22023';
      END IF;
      IF p0.corecteaza_document_id IS NULL AND (p_date ? 'tip_corectie' OR p_date ? 'dovada' OR p_date ? 'interpretari_reconfirmate') THEN
        RAISE EXCEPTION 'ctc: tipul corecturii, dovada și interpretările reconfirmate sunt doar pe ciornele de corecție' USING ERRCODE = '22023';
      END IF;
      v_loc := CASE WHEN p_date ? 'localizare' THEN nullif(p_date -> 'localizare', 'null'::jsonb) ELSE p0.localizare END;
      v_di := CASE WHEN p_date ? 'data_inceput' THEN (p_date ->> 'data_inceput')::date ELSE p0.data_inceput END;
      v_ds := CASE WHEN p_date ? 'data_sfarsit' THEN (p_date ->> 'data_sfarsit')::date ELSE p0.data_sfarsit END;
      IF p0.corecteaza_document_id IS NOT NULL THEN
        -- rectificarea unei transcrieri greșite (§2.4.1): sectorul / datele se schimbă doar cu tip_corectie = rectificare_transcriere + dovadă; sectorul nou se suprapune cu cel vechi
        SELECT q.* INTO sursa FROM public.ctc_pvla q WHERE q.document_id = p0.corecteaza_document_id;
        v_schimba := v_loc IS DISTINCT FROM sursa.localizare OR v_di IS DISTINCT FROM sursa.data_inceput OR v_ds IS DISTINCT FROM sursa.data_sfarsit;
        IF v_schimba AND (coalesce(p_date ->> 'tip_corectie', p0.tip_corectie) IS DISTINCT FROM 'rectificare_transcriere' OR public.fn_ctc_pvla_reg_text(coalesce(p_date ->> 'dovada', p0.dovada)) IS NULL) THEN
          RAISE EXCEPTION 'ctc: sectorul și datele unui act se corectează doar ca rectificare de transcriere, cu dovadă' USING ERRCODE = '23514';
        END IF;
        IF v_schimba AND sursa.localizare ->> 'tip' = 'interval' AND v_loc ->> 'tip' = 'interval'
           AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(sursa.localizare -> 'segmente') a, jsonb_array_elements(v_loc -> 'segmente') b
                            WHERE (a ->> 'de_la_m')::numeric < (b ->> 'pana_la_m')::numeric AND (b ->> 'de_la_m')::numeric < (a ->> 'pana_la_m')::numeric) THEN
          RAISE EXCEPTION 'ctc: sectorul rectificat nu se suprapune cu cel al actului: e altă lucrare, se face PV nou (D13)' USING ERRCODE = '23514';
        END IF;
      END IF;
      UPDATE public.ctc_pvla q SET
        unitate_id = u.id, volum = u.volum,
        faza_cod = CASE WHEN p_date ? 'faza_cod' THEN p_date ->> 'faza_cod' ELSE q.faza_cod END,
        lant = CASE WHEN p_date ? 'lant' THEN p_date ->> 'lant' ELSE q.lant END,
        obiect = CASE WHEN p_date ? 'obiect' THEN p_date ->> 'obiect' ELSE q.obiect END,
        subtraversare_id = CASE WHEN p_date ? 'subtraversare_id' THEN (p_date ->> 'subtraversare_id')::bigint ELSE q.subtraversare_id END,
        data_planificata = CASE WHEN p_date ? 'data_planificata' THEN (p_date ->> 'data_planificata')::date ELSE q.data_planificata END,
        data_inceput = v_di, data_sfarsit = v_ds, localizare = v_loc,
        cantitati = CASE WHEN p_date ? 'cantitati' THEN coalesce(nullif(p_date -> 'cantitati', 'null'::jsonb), '{}'::jsonb) ELSE q.cantitati END,
        teava = CASE WHEN p_date ? 'teava' THEN nullif(p_date -> 'teava', 'null'::jsonb) ELSE q.teava END,
        planse = CASE WHEN p_date ? 'planse' THEN (CASE WHEN jsonb_typeof(p_date -> 'planse') = 'null' THEN NULL ELSE ARRAY(SELECT jsonb_array_elements_text(p_date -> 'planse')) END) ELSE q.planse END,
        dispozitie_santier = CASE WHEN p_date ? 'dispozitie_santier' THEN nullif(p_date -> 'dispozitie_santier', 'null'::jsonb) ELSE q.dispozitie_santier END,
        proiectant_participare = CASE WHEN p_date ? 'proiectant_participare' THEN coalesce(p_date ->> 'proiectant_participare', 'necunoscut') ELSE q.proiectant_participare END,
        anunt = CASE WHEN p_date ? 'anunt' THEN nullif(p_date -> 'anunt', 'null'::jsonb) ELSE q.anunt END,
        proiect_nr = CASE WHEN p_date ? 'proiect_nr' THEN public.fn_ctc_pvla_reg_text(p_date ->> 'proiect_nr') ELSE q.proiect_nr END,
        observatii = CASE WHEN p_date ? 'observatii' THEN public.fn_ctc_pvla_reg_text(p_date ->> 'observatii') ELSE q.observatii END,
        semnatari_alesi = CASE WHEN p_date ? 'semnatari_alesi' THEN coalesce(nullif(p_date -> 'semnatari_alesi', 'null'::jsonb), '{}'::jsonb) ELSE q.semnatari_alesi END,
        texte_act = CASE WHEN p_date ? 'texte_act' THEN nullif(p_date -> 'texte_act', 'null'::jsonb) ELSE q.texte_act END,
        titlu = CASE WHEN p_date ? 'titlu' THEN public.fn_ctc_pvla_reg_text(p_date ->> 'titlu') ELSE q.titlu END,
        concluzie = CASE WHEN p_date ? 'concluzie' THEN public.fn_ctc_pvla_reg_text(p_date ->> 'concluzie') ELSE q.concluzie END,
        se_poate_trece_la = CASE WHEN p_date ? 'se_poate_trece_la' THEN public.fn_ctc_pvla_reg_text(p_date ->> 'se_poate_trece_la') ELSE q.se_poate_trece_la END,
        tip_corectie = CASE WHEN p_date ? 'tip_corectie' THEN p_date ->> 'tip_corectie' ELSE q.tip_corectie END,
        dovada = CASE WHEN p_date ? 'dovada' THEN public.fn_ctc_pvla_reg_text(p_date ->> 'dovada') ELSE q.dovada END,
        motiv = CASE WHEN p_date ? 'motiv' THEN public.fn_ctc_pvla_reg_text(p_date ->> 'motiv') ELSE q.motiv END,
        interpretari_reconfirmate = CASE WHEN p_date ? 'interpretari_reconfirmate' THEN coalesce(ARRAY(SELECT (e #>> '{}')::bigint FROM jsonb_array_elements(nullif(p_date -> 'interpretari_reconfirmate', 'null'::jsonb)) e), '{}'::bigint[]) ELSE q.interpretari_reconfirmate END,
        stare = 'ciorna', amprenta = NULL, verificat_de = NULL, verificat_la = NULL, semnatari_fotografie = NULL, subtraversare_fotografie = NULL,
        text_id = NULL, reguli_id = NULL, sablon_id = NULL, sablon_sha256 = NULL, versiune = q.versiune + 1
      WHERE q.id = p0.id RETURNING * INTO p;
    END IF;
    IF p_date ? 'suduri' THEN
      IF p.obiect IS NULL AND jsonb_array_length(p_date -> 'suduri') > 0 THEN RAISE EXCEPTION 'ctc: sudurile cer obiectul PV-ului (conductă / tub de protecție)' USING ERRCODE = '23514'; END IF;
      DELETE FROM public.ctc_pvla_suduri w WHERE w.pvla_id = p.id;
      INSERT INTO public.ctc_pvla_suduri (carte_id, proiect_id, pvla_id, sudura_id, remediere, obiect, identificator, creat_de)
      SELECT v_carte, v_proiect, p.id, (e ->> 'sudura_id')::bigint, coalesce((e ->> 'remediere')::integer, 0), p.obiect, e ->> 'identificator', auth.uid()
        FROM jsonb_array_elements(p_date -> 'suduri') e;
    END IF;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', p.id, 'versiune', p.versiune));
    -- FINAL fn_ctc_pvla_ciorna_salveaza
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN p;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_ciorna_salveaza
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_ciorna_salveaza(uuid, bigint, bigint, integer, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_ciorna_salveaza(uuid, bigint, bigint, integer, jsonb) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_ciorna_salveaza(uuid, bigint, bigint, integer, jsonb) IS 'CTC (S4b): creează / editează ciorna unui PV (antet + suduri într-un RPC, CAS pe versiune); orice editare întoarce PV-ul în „ciorna” (o verificare nouă e necesară); corectura: identitatea înghețată, sectorul / datele doar ca rectificare cu dovadă. Cheie de intenție; 42501 generic. 20270205a.';

-- abandonul unei ciorne (nu se șterge): motiv obligatoriu; iese din pachet
CREATE FUNCTION public.fn_ctc_pvla_ciorna_abandoneaza(p_cheie uuid, p_pvla bigint, p_versiune_citita integer, p_motiv text) RETURNS public.ctc_pvla
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; p public.ctc_pvla%ROWTYPE; v_motiv text := public.fn_ctc_pvla_reg_text(p_motiv);
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_pvla q WHERE q.id = p_pvla;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_ciorna_abandoneaza
  BEGIN
    IF v_motiv IS NULL OR length(v_motiv) > 450 OR v_motiv ~ '[[:cntrl:]]' OR p_versiune_citita IS NULL THEN RAISE EXCEPTION 'ctc: abandonul ciornei cere motivul (max. 450) și versiunea citită' USING ERRCODE = '22023'; END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'ciorna_abandoneaza', md5(jsonb_build_array(p_pvla, p_versiune_citita, v_motiv)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = p_pvla; RETURN p; END IF;
    PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = p_pvla;
    IF p.pachet_id IS NOT NULL THEN PERFORM 1 FROM public.ctc_pvla_pachete k WHERE k.id = p.pachet_id FOR UPDATE; END IF;
    SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = p_pvla FOR UPDATE;
    IF p.stare NOT IN ('ciorna', 'verificata') THEN RAISE EXCEPTION 'ctc: se abandonează doar o ciornă (PV-ul e %)', p.stare USING ERRCODE = '23514'; END IF;
    IF p.versiune IS DISTINCT FROM p_versiune_citita THEN RAISE EXCEPTION 'ctc: ciorna s-a schimbat între timp (acum v%); reîncarcă', p.versiune USING ERRCODE = '40001'; END IF;
    UPDATE public.ctc_pvla q SET stare = 'abandonata', motiv = v_motiv, pachet_id = NULL, amprenta = NULL, verificat_de = NULL, verificat_la = NULL, semnatari_fotografie = NULL,
                                 subtraversare_fotografie = NULL, text_id = NULL, reguli_id = NULL, sablon_id = NULL, sablon_sha256 = NULL, versiune = q.versiune + 1
     WHERE q.id = p.id RETURNING * INTO p;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', p.id, 'versiune', p.versiune));
    -- FINAL fn_ctc_pvla_ciorna_abandoneaza
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN p;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_ciorna_abandoneaza
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_ciorna_abandoneaza(uuid, bigint, integer, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_ciorna_abandoneaza(uuid, bigint, integer, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_ciorna_abandoneaza(uuid, bigint, integer, text) IS 'CTC (S4b): abandonează o ciornă PV cu motiv (nu se șterge), CAS pe versiune; iese din pachet. 20270205a.';

-- „verificat de CTC” (§2.7): responsabilul CTC titular rulează validările de emitere, alege semnatarii, fixează textul / regulile / șablonul și amprenta.
-- Ordinea lock-urilor: cheie → carte KEY SHARE → configurația FOR SHARE → regulile FOR SHARE → advisory partajat semnatari externi → textul / șablonul FOR SHARE →
-- unitatea / subtraversarea FOR SHARE → pachetul FOR UPDATE → PV FOR UPDATE.
CREATE FUNCTION public.fn_ctc_pvla_verifica(p_cheie uuid, p_pvla bigint, p_versiune_citita integer) RETURNS public.ctc_pvla
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; v_proiect bigint; p public.ctc_pvla%ROWTYPE; v jsonb;
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_pvla q WHERE q.id = p_pvla;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_verifica
  BEGIN
    IF p_versiune_citita IS NULL THEN RAISE EXCEPTION 'ctc: verificarea cere versiunea citită a ciornei' USING ERRCODE = '22023'; END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'verifica', md5(jsonb_build_array(p_pvla, p_versiune_citita)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = p_pvla; RETURN p; END IF;
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    IF NOT public.fn_ctc_pvla_titular(v_proiect, 'ctc') THEN RAISE EXCEPTION 'ctc: verificarea PV-ului e a responsabilului CTC titular (S2b)' USING ERRCODE = '42501'; END IF;
    PERFORM 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = v_carte AND k.stare = 'activa' FOR SHARE;
    PERFORM 1 FROM public.ctc_pvla_reguli r WHERE r.carte_id = v_carte AND r.stare = 'activa' FOR SHARE;
    PERFORM pg_advisory_xact_lock_shared(hashtextextended('ctc_pvla:semnatari_externi:' || v_carte::text, 0));
    SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = p_pvla;
    PERFORM 1 FROM public.ctc_pvla_texte t WHERE t.carte_id = v_carte AND t.lant = p.lant AND t.faza_cod = p.faza_cod AND t.obiect = p.obiect AND t.stare = 'aprobat' FOR SHARE;
    PERFORM 1 FROM public.ctc_pvla_sabloane s WHERE s.carte_id = v_carte AND s.stare = 'aprobat' ORDER BY s.id FOR SHARE;
    PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.id = p.unitate_id FOR SHARE;
    IF p.subtraversare_id IS NOT NULL THEN PERFORM 1 FROM public.ctc_subtraversari x WHERE x.id = p.subtraversare_id FOR SHARE; END IF;
    IF p.pachet_id IS NOT NULL THEN PERFORM 1 FROM public.ctc_pvla_pachete k WHERE k.id = p.pachet_id FOR UPDATE; END IF;
    SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = p_pvla FOR UPDATE;
    IF p.stare NOT IN ('ciorna', 'verificata') THEN RAISE EXCEPTION 'ctc: se verifică doar o ciornă (PV-ul e %)', p.stare USING ERRCODE = '23514'; END IF;
    IF p.versiune <> p_versiune_citita THEN RAISE EXCEPTION 'ctc: ciorna s-a schimbat între timp (acum v%); reîncarcă', p.versiune USING ERRCODE = '40001'; END IF;
    v := public.fn_ctc_pvla_reg_valideaza(p.id);
    -- redarea completă se probează acum (o rubrică fără valoare nu trebuie descoperită la tipărire, când numărul s-ar aloca)
    PERFORM public.fn_ctc_pvla_reg_campuri(p.id, 'PREVIZUALIZARE', v);
    UPDATE public.ctc_pvla q SET stare = 'verificata', amprenta = v ->> 'amprenta', semnatari_fotografie = v -> 'semnatari', subtraversare_fotografie = v -> 'subtraversare',
                                 text_id = (v ->> 'text_id')::bigint, reguli_id = (v ->> 'reguli_id')::bigint, sablon_id = (v ->> 'sablon_id')::bigint, sablon_sha256 = v ->> 'sablon_sha256',
                                 titlu = v ->> 'titlu', concluzie = v ->> 'concluzie', se_poate_trece_la = v ->> 'se_poate_trece_la', versiune = q.versiune + 1
     WHERE q.id = p.id RETURNING * INTO p;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', p.id, 'versiune', p.versiune, 'amprenta', p.amprenta));
    -- FINAL fn_ctc_pvla_verifica
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN p;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_verifica
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_verifica(uuid, bigint, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_verifica(uuid, bigint, integer) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_verifica(uuid, bigint, integer) IS 'CTC (S4b, §2.7): „verificat de CTC” — responsabilul CTC titular rulează validările de emitere, alege semnatarii la data PV-ului, fixează textul / regulile / șablonul și amprenta canonică; CAS pe versiune. 20270205a.';

-- tipărirea unui PV singur (același drum ca pachetul, manifest de un element); PV-ul dintr-un pachet se tipărește cu pachetul
CREATE FUNCTION public.fn_ctc_pvla_tipareste(p_cheie uuid, p_pvla bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; p public.ctc_pvla%ROWTYPE; v_m jsonb;
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_pvla q WHERE q.id = p_pvla;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_tipareste
  BEGIN
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'tipareste', md5(jsonb_build_array(p_pvla)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); RETURN v_rez; END IF;
    PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    PERFORM 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = v_carte AND k.stare = 'activa' FOR SHARE;
    PERFORM 1 FROM public.ctc_pvla_reguli r WHERE r.carte_id = v_carte AND r.stare = 'activa' FOR SHARE;
    PERFORM pg_advisory_xact_lock_shared(hashtextextended('ctc_pvla:semnatari_externi:' || v_carte::text, 0));
    SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = p_pvla;
    PERFORM 1 FROM public.ctc_pvla_texte t WHERE t.id = p.text_id FOR SHARE;
    PERFORM 1 FROM public.ctc_pvla_sabloane s WHERE s.id = p.sablon_id FOR SHARE;
    PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.id = p.unitate_id FOR SHARE;
    IF p.subtraversare_id IS NOT NULL THEN PERFORM 1 FROM public.ctc_subtraversari x WHERE x.id = p.subtraversare_id FOR SHARE; END IF;
    SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = p_pvla FOR UPDATE;
    IF p.pachet_id IS NOT NULL THEN RAISE EXCEPTION 'ctc: PV-ul e într-un pachet: se tipărește pachetul (numere consecutive)' USING ERRCODE = '23514'; END IF;
    v_m := public.fn_ctc_pvla_reg_tipareste_intern(p_cheie, p.id);
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, v_m);
    -- FINAL fn_ctc_pvla_tipareste
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN v_m;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_tipareste
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_tipareste(uuid, bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_tipareste(uuid, bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_tipareste(uuid, bigint) IS 'CTC (S4b): tipărește un PV verificat, singur (nu în pachet): amprenta recalculată sub lock, documentul S0b emis prin funcția internă (p2_pvla / c_pvla), manifestul imuabil întors. Reîncercarea întoarce manifestul comis. 20270205a.';

-- pachetul zilei (§2.6): creare
CREATE FUNCTION public.fn_ctc_pvla_pachet_creeaza(p_cheie uuid, p_carte bigint, p_unitate bigint, p_data date, p_localizare text) RETURNS public.ctc_pvla_pachete
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint := p_carte; v_rez jsonb; v_proiect bigint; u public.ctc_carte_unitati%ROWTYPE; k public.ctc_pvla_pachete%ROWTYPE; v_loc text := public.fn_ctc_pvla_reg_text(p_localizare);
BEGIN
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_pachet_creeaza
  BEGIN
    IF p_unitate IS NULL OR p_data IS NULL OR p_data > public._hr_azi() OR length(coalesce(v_loc, '')) > 200 OR coalesce(v_loc, '') ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'ctc: pachetul cere unitatea și data zilei (nu în viitor); localizarea opțională, max. 200' USING ERRCODE = '22023';
    END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'pachet_creeaza', md5(jsonb_build_array(p_carte, p_unitate, p_data, v_loc)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO k FROM public.ctc_pvla_pachete q WHERE q.id = (v_rez ->> 'id')::bigint; RETURN k; END IF;
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    PERFORM 1 FROM public.ctc_carte_configuratii q WHERE q.carte_id = v_carte AND q.stare = 'activa' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'ctc: cartea nu are configurație activă (Schelet carte)' USING ERRCODE = '23514'; END IF;
    SELECT q.* INTO u FROM public.ctc_carte_unitati q WHERE q.id = p_unitate AND q.carte_id = v_carte AND q.stare = 'activa' FOR SHARE;
    IF u.id IS NULL THEN RAISE EXCEPTION 'ctc: unitatea nu e o unitate activă a cărții' USING ERRCODE = '23514'; END IF;
    INSERT INTO public.ctc_pvla_pachete (carte_id, proiect_id, unitate_id, volum, data, localizare, stare, versiune, creat_de, actualizat_de)
    VALUES (v_carte, v_proiect, u.id, u.volum, p_data, v_loc, 'deschis', 1, auth.uid(), auth.uid()) RETURNING * INTO k;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', k.id, 'versiune', k.versiune));
    -- FINAL fn_ctc_pvla_pachet_creeaza
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN k;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_pachet_creeaza
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_pachet_creeaza(uuid, bigint, bigint, date, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_pachet_creeaza(uuid, bigint, bigint, date, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_pachet_creeaza(uuid, bigint, bigint, date, text) IS 'CTC (S4b, §2.6): creează pachetul zilei (unitate, dată, localizare) pentru PV-urile tipărite împreună. 20270205a.';

-- apartenența la pachet: adăugare (p_pachet) / scoatere (NULL), sub lock-ul pachetului; refuzată pe pachet tipărit; aceeași unitate, același volum (= aceeași serie)
CREATE FUNCTION public.fn_ctc_pvla_pachet_membru(p_cheie uuid, p_pvla bigint, p_versiune_citita integer, p_pachet bigint) RETURNS public.ctc_pvla
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; p public.ctc_pvla%ROWTYPE; k public.ctc_pvla_pachete%ROWTYPE;
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_pvla q WHERE q.id = p_pvla;
  IF p_pachet IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ctc_pvla_pachete q WHERE q.id = p_pachet AND q.carte_id = v_carte) THEN v_carte := NULL; END IF;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_pachet_membru
  BEGIN
    IF p_versiune_citita IS NULL THEN RAISE EXCEPTION 'ctc: apartenența la pachet cere versiunea citită a PV-ului' USING ERRCODE = '22023'; END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'pachet_membru', md5(jsonb_build_array(p_pvla, p_versiune_citita, p_pachet)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = p_pvla; RETURN p; END IF;
    PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = p_pvla;
    -- pachetele atinse (vechi + nou), ORDER BY id FOR UPDATE
    PERFORM 1 FROM public.ctc_pvla_pachete q WHERE q.id IN (p.pachet_id, p_pachet) ORDER BY q.id FOR UPDATE;
    SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = p_pvla FOR UPDATE;
    IF p.stare NOT IN ('ciorna', 'verificata') THEN RAISE EXCEPTION 'ctc: doar o ciornă intră / iese dintr-un pachet (PV-ul e %)', p.stare USING ERRCODE = '23514'; END IF;
    IF p.versiune <> p_versiune_citita THEN RAISE EXCEPTION 'ctc: ciorna s-a schimbat între timp (acum v%); reîncarcă', p.versiune USING ERRCODE = '40001'; END IF;
    IF p.pachet_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.ctc_pvla_pachete q WHERE q.id = p.pachet_id AND q.stare <> 'deschis') THEN
      RAISE EXCEPTION 'ctc: pachetul PV-ului nu mai e deschis' USING ERRCODE = '23514';
    END IF;
    IF p_pachet IS NOT NULL THEN
      IF p.corecteaza_document_id IS NOT NULL THEN RAISE EXCEPTION 'ctc: o ciornă de corecție nu intră în pachet (se tipărește singură)' USING ERRCODE = '23514'; END IF;
      SELECT q.* INTO k FROM public.ctc_pvla_pachete q WHERE q.id = p_pachet;
      IF k.stare <> 'deschis' THEN RAISE EXCEPTION 'ctc: pachetul e % (doar un pachet deschis primește PV-uri)', k.stare USING ERRCODE = '23514'; END IF;
      IF k.unitate_id <> p.unitate_id OR k.volum <> p.volum THEN RAISE EXCEPTION 'ctc: pachetul e pe altă unitate / alt volum decât PV-ul (aceeași serie)' USING ERRCODE = '23514'; END IF;
    END IF;
    UPDATE public.ctc_pvla q SET pachet_id = p_pachet, versiune = q.versiune + 1 WHERE q.id = p.id RETURNING * INTO p;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', p.id, 'versiune', p.versiune));
    -- FINAL fn_ctc_pvla_pachet_membru
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN p;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_pachet_membru
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_pachet_membru(uuid, bigint, integer, bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_pachet_membru(uuid, bigint, integer, bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_pachet_membru(uuid, bigint, integer, bigint) IS 'CTC (S4b, §2.6): adaugă (pachet) / scoate (NULL) o ciornă PV din pachetul zilei, sub lock-ul pachetului; pachet tipărit / altă unitate / alt volum / ciornă de corecție = refuz. 20270205a.';

-- tipărirea pachetului (§2.6): toate PV-urile verificate ale pachetului, în ordinea (ordinea fazei în lanț, id), cu chei S0b derivate (reîncercarea = aceleași
-- documente și numere); lock-ul advisory al seriei și rândul seriei (luate la primul PV) rămân ținute până la COMMIT → numere consecutive. Ordinea lock-urilor:
-- cheie → carte KEY SHARE → configurația / regulile FOR SHARE → advisory partajat semnatari → textele aprobate → șabloanele aprobate (ORDER BY id FOR SHARE) → unitatea
-- → subtraversările (ORDER BY id FOR SHARE) → pachetul FOR UPDATE → PV-urile ORDER BY id FOR UPDATE → apelurile S0b.
CREATE FUNCTION public.fn_ctc_pvla_pachet_tipareste(p_cheie uuid, p_pachet bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; k public.ctc_pvla_pachete%ROWTYPE; v_m jsonb := '[]'::jsonb; z record; v_n integer;
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_pvla_pachete q WHERE q.id = p_pachet;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_pachet_tipareste
  BEGIN
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'pachet_tipareste', md5(jsonb_build_array(p_pachet)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); RETURN v_rez; END IF;
    PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    PERFORM 1 FROM public.ctc_carte_configuratii q WHERE q.carte_id = v_carte AND q.stare = 'activa' FOR SHARE;
    PERFORM 1 FROM public.ctc_pvla_reguli r WHERE r.carte_id = v_carte AND r.stare = 'activa' FOR SHARE;
    PERFORM pg_advisory_xact_lock_shared(hashtextextended('ctc_pvla:semnatari_externi:' || v_carte::text, 0));
    PERFORM 1 FROM public.ctc_pvla_texte t WHERE t.carte_id = v_carte AND t.stare = 'aprobat' ORDER BY t.id FOR SHARE;
    PERFORM 1 FROM public.ctc_pvla_sabloane s WHERE s.carte_id = v_carte AND s.stare = 'aprobat' ORDER BY s.id FOR SHARE;
    SELECT q.* INTO k FROM public.ctc_pvla_pachete q WHERE q.id = p_pachet;
    PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.id = k.unitate_id FOR SHARE;
    PERFORM 1 FROM public.ctc_subtraversari x WHERE x.id IN (SELECT q.subtraversare_id FROM public.ctc_pvla q WHERE q.pachet_id = p_pachet AND q.subtraversare_id IS NOT NULL) ORDER BY x.id FOR SHARE;
    SELECT q.* INTO k FROM public.ctc_pvla_pachete q WHERE q.id = p_pachet FOR UPDATE;
    IF k.stare <> 'deschis' THEN RAISE EXCEPTION 'ctc: pachetul e % (se tipărește doar un pachet deschis)', k.stare USING ERRCODE = '23514'; END IF;
    PERFORM 1 FROM public.ctc_pvla q WHERE q.pachet_id = k.id ORDER BY q.id FOR UPDATE;
    SELECT count(*) INTO v_n FROM public.ctc_pvla q WHERE q.pachet_id = k.id;
    IF v_n = 0 THEN RAISE EXCEPTION 'ctc: pachetul nu are PV-uri' USING ERRCODE = '23514'; END IF;
    IF EXISTS (SELECT 1 FROM public.ctc_pvla q WHERE q.pachet_id = k.id AND q.stare <> 'verificata') THEN
      RAISE EXCEPTION 'ctc: toate PV-urile pachetului trebuie verificate de CTC înaintea tipăririi (neverificate: %)',
        (SELECT string_agg(q.id::text, ', ' ORDER BY q.id) FROM public.ctc_pvla q WHERE q.pachet_id = k.id AND q.stare <> 'verificata') USING ERRCODE = '23514';
    END IF;
    FOR z IN SELECT q.id FROM public.ctc_pvla q
               LEFT JOIN public.ctc_pvla_lanturi l ON l.profil_versiune_id = q.profil_versiune_id AND l.lant = q.lant AND l.faza_cod = q.faza_cod AND l.obiect = q.obiect
              WHERE q.pachet_id = k.id ORDER BY l.ordine NULLS LAST, q.id LOOP
      v_m := v_m || jsonb_build_array(public.fn_ctc_pvla_reg_tipareste_intern(p_cheie, z.id));
    END LOOP;
    UPDATE public.ctc_pvla_pachete q SET stare = 'tiparit', manifest = v_m, versiune = q.versiune + 1 WHERE q.id = k.id RETURNING * INTO k;
    v_rez := jsonb_build_object('pachet_id', k.id, 'versiune', k.versiune, 'pvuri', v_m);
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, v_rez);
    -- FINAL fn_ctc_pvla_pachet_tipareste
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN v_rez;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_pachet_tipareste
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_pachet_tipareste(uuid, bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_pachet_tipareste(uuid, bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_pachet_tipareste(uuid, bigint) IS 'CTC (S4b, §2.6): tipărește pachetul zilei într-o tranzacție — toate PV-urile verificate, în ordinea fazelor, cu numere consecutive (seria ținută până la COMMIT), chei S0b derivate determinist; manifestul imuabil. Reîncercarea întoarce manifestul comis. 20270205a.';

CREATE FUNCTION public.fn_ctc_pvla_pachet_abandoneaza(p_cheie uuid, p_pachet bigint, p_versiune_citita integer, p_motiv text) RETURNS public.ctc_pvla_pachete
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; k public.ctc_pvla_pachete%ROWTYPE; v_motiv text := public.fn_ctc_pvla_reg_text(p_motiv);
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_pvla_pachete q WHERE q.id = p_pachet;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_pachet_abandoneaza
  BEGIN
    IF v_motiv IS NULL OR length(v_motiv) > 500 OR v_motiv ~ '[[:cntrl:]]' OR p_versiune_citita IS NULL THEN RAISE EXCEPTION 'ctc: abandonul pachetului cere motivul (max. 500) și versiunea citită' USING ERRCODE = '22023'; END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'pachet_abandoneaza', md5(jsonb_build_array(p_pachet, p_versiune_citita, v_motiv)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO k FROM public.ctc_pvla_pachete q WHERE q.id = p_pachet; RETURN k; END IF;
    PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    SELECT q.* INTO k FROM public.ctc_pvla_pachete q WHERE q.id = p_pachet FOR UPDATE;
    IF k.stare <> 'deschis' THEN RAISE EXCEPTION 'ctc: pachetul e % (se abandonează doar un pachet deschis)', k.stare USING ERRCODE = '23514'; END IF;
    IF k.versiune <> p_versiune_citita THEN RAISE EXCEPTION 'ctc: pachetul s-a schimbat între timp (acum v%); reîncarcă', k.versiune USING ERRCODE = '40001'; END IF;
    PERFORM 1 FROM public.ctc_pvla q WHERE q.pachet_id = k.id ORDER BY q.id FOR UPDATE;
    UPDATE public.ctc_pvla q SET pachet_id = NULL, versiune = q.versiune + 1 WHERE q.pachet_id = k.id;
    UPDATE public.ctc_pvla_pachete q SET stare = 'abandonat', motiv = v_motiv, versiune = q.versiune + 1 WHERE q.id = k.id RETURNING * INTO k;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', k.id, 'versiune', k.versiune));
    -- FINAL fn_ctc_pvla_pachet_abandoneaza
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN k;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_pachet_abandoneaza
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_pachet_abandoneaza(uuid, bigint, integer, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_pachet_abandoneaza(uuid, bigint, integer, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_pachet_abandoneaza(uuid, bigint, integer, text) IS 'CTC (S4b): abandonează un pachet deschis cu motiv; PV-urile lui rămân ciorne, fără pachet. 20270205a.';

-- corectura unui PV tipărit (D13, §2.4.1): ciornă de corecție cu conținutul copiat; documentul vechi rămâne curent cât corecția e ciornă; o singură corecție vie pe document
CREATE FUNCTION public.fn_ctc_pvla_corectura_deschide(p_cheie uuid, p_document bigint, p_tip_corectie text, p_motiv text) RETURNS public.ctc_pvla
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; d public.ctc_registru_documente%ROWTYPE; s public.ctc_pvla%ROWTYPE; p public.ctc_pvla%ROWTYPE; v_motiv text := public.fn_ctc_pvla_reg_text(p_motiv);
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_registru_documente q WHERE q.id = p_document;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_corectura_deschide
  BEGIN
    IF v_motiv IS NULL OR length(v_motiv) > 450 OR v_motiv ~ '[[:cntrl:]]' OR p_tip_corectie IS NULL OR NOT (p_tip_corectie = ANY (public.fn_ctc_pvla_registru_lista('tipuri_corectie'))) THEN
      RAISE EXCEPTION 'ctc: corectura cere tipul (continut / rectificare_transcriere) și motivul (max. 450)' USING ERRCODE = '22023';
    END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'corectura_deschide', md5(jsonb_build_array(p_document, p_tip_corectie, v_motiv)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = (v_rez ->> 'id')::bigint; RETURN p; END IF;
    PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    PERFORM 1 FROM public.ctc_carte_configuratii q WHERE q.carte_id = v_carte AND q.stare = 'activa' FOR SHARE;
    SELECT q.* INTO d FROM public.ctc_registru_documente q WHERE q.id = p_document FOR SHARE;
    IF d.stare NOT IN ('tiparit', 'semnat', 'in_carte') THEN RAISE EXCEPTION 'ctc: se corectează doar versiunea curentă a unui document tipărit (documentul e %)', d.stare USING ERRCODE = '23514'; END IF;
    SELECT q.* INTO s FROM public.ctc_pvla q WHERE q.document_id = d.id;
    IF s.id IS NULL THEN RAISE EXCEPTION 'ctc: documentul nu are conținut PVLA (S4); corectura se face doar din fila PVLA' USING ERRCODE = '23514'; END IF;
    IF EXISTS (SELECT 1 FROM public.ctc_pvla q WHERE q.corecteaza_document_id = d.id AND q.stare IN ('ciorna', 'verificata')) THEN
      RAISE EXCEPTION 'ctc: documentul are deja o ciornă de corecție în lucru' USING ERRCODE = '23505';
    END IF;
    INSERT INTO public.ctc_pvla (carte_id, proiect_id, profil_versiune_id, unitate_id, volum, corecteaza_document_id, origine, profil_validare, faza_cod, lant, obiect, subtraversare_id,
                                 data_planificata, data_inceput, data_sfarsit, localizare, cantitati, teava, planse, dispozitie_santier, proiectant_participare, anunt, proiect_nr, observatii,
                                 semnatari_alesi, texte_act, titlu, concluzie, se_poate_trece_la, tip_corectie, motiv, stare, versiune, creat_de, actualizat_de)
    VALUES (s.carte_id, s.proiect_id, s.profil_versiune_id, s.unitate_id, s.volum, d.id, s.origine,
            CASE WHEN s.profil_validare IN ('import_istoric', 'corectura_import') THEN 'corectura_import' ELSE 'emitere' END, s.faza_cod, s.lant, s.obiect, s.subtraversare_id,
            NULL, s.data_inceput, s.data_sfarsit, s.localizare, s.cantitati, s.teava, s.planse, s.dispozitie_santier, s.proiectant_participare, s.anunt, s.proiect_nr, s.observatii,
            s.semnatari_alesi, s.texte_act, CASE WHEN s.profil_validare = 'emitere' THEN NULL ELSE s.titlu END, CASE WHEN s.profil_validare = 'emitere' THEN NULL ELSE s.concluzie END,
            CASE WHEN s.profil_validare = 'emitere' THEN NULL ELSE s.se_poate_trece_la END, p_tip_corectie, v_motiv, 'ciorna', 1, auth.uid(), auth.uid())
    RETURNING * INTO p;
    INSERT INTO public.ctc_pvla_suduri (carte_id, proiect_id, pvla_id, sudura_id, remediere, obiect, identificator, creat_de)
    SELECT w.carte_id, w.proiect_id, p.id, w.sudura_id, w.remediere, w.obiect, w.identificator, auth.uid() FROM public.ctc_pvla_suduri w WHERE w.pvla_id = s.id ORDER BY w.id;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', p.id, 'versiune', p.versiune));
    -- FINAL fn_ctc_pvla_corectura_deschide
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN p;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_corectura_deschide
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_corectura_deschide(uuid, bigint, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_corectura_deschide(uuid, bigint, text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_corectura_deschide(uuid, bigint, text, text) IS 'CTC (S4b, §2.4.1 D13): deschide ciorna de corecție a unui PV tipărit (conținutul și sudurile copiate; identitatea înghețată; documentul vechi rămâne curent până la tipărirea corecturii). 20270205a.';

-- interpretarea unui act (§2.5): ce se confirmă DESPRE actul tipărit / importat, fără să-l schimbe; o interpretare activă pe (versiune, tip), schimbarea = versiune nouă (CAS)
CREATE FUNCTION public.fn_ctc_pvla_interpretare_confirma(p_cheie uuid, p_document bigint, p_tip text, p_valoare jsonb, p_sursa text, p_dovada text, p_motiv text, p_versiune_citita integer)
RETURNS public.ctc_pvla_interpretari
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; v_proiect bigint; d public.ctc_registru_documente%ROWTYPE; s public.ctc_pvla%ROWTYPE; i public.ctc_pvla_interpretari%ROWTYPE; reg public.ctc_pvla_reguli%ROWTYPE;
        v_dovada text := public.fn_ctc_pvla_reg_text(p_dovada); v_motiv text := public.fn_ctc_pvla_reg_text(p_motiv); v_n integer; e jsonb;
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_registru_documente q WHERE q.id = p_document;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_interpretare_confirma
  BEGIN
    IF p_tip IS NULL OR NOT (p_tip = ANY (public.fn_ctc_pvla_registru_lista('interpretari_tipuri'))) OR p_sursa IS NULL OR NOT (p_sursa = ANY (public.fn_ctc_pvla_registru_lista('interpretari_surse')))
       OR jsonb_typeof(p_valoare) IS DISTINCT FROM 'object' OR length(p_valoare::text) > 20000 OR v_dovada IS NULL OR length(v_dovada) > 500 OR v_dovada ~ '[[:cntrl:]]'
       OR v_motiv IS NULL OR length(v_motiv) > 500 OR v_motiv ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'ctc: interpretarea cere tipul și sursa din liste, valoarea (obiect), dovada și motivul (max. 500)' USING ERRCODE = '22023';
    END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'interpretare_confirma', md5(jsonb_build_array(p_document, p_tip, p_valoare, p_sursa, v_dovada, v_motiv, p_versiune_citita)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO i FROM public.ctc_pvla_interpretari q WHERE q.id = (v_rez ->> 'id')::bigint; RETURN i; END IF;
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    IF NOT public.fn_ctc_pvla_titular(v_proiect, 'ctc') THEN RAISE EXCEPTION 'ctc: interpretările le confirmă responsabilul CTC titular (S2b)' USING ERRCODE = '42501'; END IF;
    PERFORM 1 FROM public.ctc_carte_configuratii q WHERE q.carte_id = v_carte AND q.stare = 'activa' FOR SHARE;
    SELECT q.* INTO reg FROM public.ctc_pvla_reguli q WHERE q.carte_id = v_carte AND q.stare = 'activa' FOR SHARE;
    SELECT q.* INTO d FROM public.ctc_registru_documente q WHERE q.id = p_document FOR SHARE;
    IF d.stare = 'anulat' THEN RAISE EXCEPTION 'ctc: documentul nu mai e versiunea curentă (anulat / înlocuit); interpretarea se dă pe versiunea vie' USING ERRCODE = '40001'; END IF;
    SELECT q.* INTO s FROM public.ctc_pvla q WHERE q.document_id = d.id;
    IF s.id IS NULL THEN RAISE EXCEPTION 'ctc: documentul nu are conținut PVLA (S4)' USING ERRCODE = '23514'; END IF;
    PERFORM 1 FROM public.ctc_pvla_interpretari q WHERE q.document_id = d.id AND q.tip = p_tip ORDER BY q.id FOR UPDATE;
    SELECT coalesce(max(q.versiune), 0) INTO v_n FROM public.ctc_pvla_interpretari q WHERE q.document_id = d.id AND q.tip = p_tip;
    IF v_n IS DISTINCT FROM coalesce(p_versiune_citita, 0) THEN RAISE EXCEPTION 'ctc: interpretarea „%” s-a schimbat între timp (acum v%); reîncarcă', p_tip, v_n USING ERRCODE = '40001'; END IF;
    -- valoarea pe tip: nu poate contrazice textul actului (contradicția cere corectura, D13); țintele verificate pe cartea / proiectul actului (L09) — O definiție
    -- (fn_ctc_pvla_reg_interpretare_valida), aceeași la RECONFIRMAREA pe o corectură (fn_ctc_pvla_reg_valideaza)
    PERFORM public.fn_ctc_pvla_reg_interpretare_valida(s.id, p_tip, p_valoare);
    UPDATE public.ctc_pvla_interpretari q SET stare = 'inlocuita' WHERE q.document_id = d.id AND q.tip = p_tip AND q.stare = 'activa';
    INSERT INTO public.ctc_pvla_interpretari (carte_id, proiect_id, document_id, amprenta, tip, valoare, sursa, dovada, motiv, versiune, stare, creat_de)
    VALUES (v_carte, v_proiect, d.id, s.amprenta, p_tip, p_valoare, p_sursa, v_dovada, v_motiv, v_n + 1, 'activa', auth.uid()) RETURNING * INTO i;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', i.id, 'versiune', i.versiune));
    -- FINAL fn_ctc_pvla_interpretare_confirma
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN i;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_interpretare_confirma
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_interpretare_confirma(uuid, bigint, text, jsonb, text, text, text, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_interpretare_confirma(uuid, bigint, text, jsonb, text, text, text, integer) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_interpretare_confirma(uuid, bigint, text, jsonb, text, text, text, integer) IS 'CTC (S4b, §2.5): confirmă o interpretare (sector / suduri / subtraversare / lanț-obiect / echivalare lansare / variantă aleasă) despre un act, cu sursă și dovadă, fără să-l schimbe; CTC titular; o interpretare activă pe (versiune, tip), CAS. 20270205a.';

-- anexele BM (§2.5): legătura PV ↔ document al cărții (upload / registru), și după tipărire; retragere cu motiv
CREATE FUNCTION public.fn_ctc_pvla_anexa_leaga(p_cheie uuid, p_pvla bigint, p_document_carte bigint, p_tip_bm text, p_motiv text) RETURNS public.ctc_pvla_anexe
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; p public.ctc_pvla%ROWTYPE; a public.ctc_pvla_anexe%ROWTYPE; v_motiv text := public.fn_ctc_pvla_reg_text(p_motiv); fz public.ctc_pvla_faze%ROWTYPE;
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_pvla q WHERE q.id = p_pvla;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_anexa_leaga
  BEGIN
    IF p_tip_bm IS NULL OR NOT (p_tip_bm = ANY (public.fn_ctc_pvla_lista('bm'))) OR v_motiv IS NULL OR length(v_motiv) > 500 OR v_motiv ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'ctc: anexa cere tipul BM-ului din listă și motivul (max. 500)' USING ERRCODE = '22023';
    END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'anexa_leaga', md5(jsonb_build_array(p_pvla, p_document_carte, p_tip_bm, v_motiv)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO a FROM public.ctc_pvla_anexe q WHERE q.id = (v_rez ->> 'id')::bigint; RETURN a; END IF;
    PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = p_pvla FOR SHARE;
    IF p.stare = 'abandonata' THEN RAISE EXCEPTION 'ctc: PV-ul e abandonat' USING ERRCODE = '23514'; END IF;
    SELECT q.* INTO fz FROM public.ctc_pvla_faze q WHERE q.profil_versiune_id = p.profil_versiune_id AND q.cod = p.faza_cod AND q.volum = p.volum;
    IF NOT (p_tip_bm = ANY (fz.bm_cerute)) THEN RAISE EXCEPTION 'ctc: faza % nu cere BM de tip %', p.faza_cod, p_tip_bm USING ERRCODE = '23514'; END IF;
    -- L09: documentul e al aceleiași cărți, cu fișier (sursele upload / registru); refuz generic altfel
    IF NOT EXISTS (SELECT 1 FROM public.ctc_documente_carte dc WHERE dc.id = p_document_carte AND dc.carte_id = v_carte AND dc.sursa IN ('upload', 'registru') AND dc.fisier_path IS NOT NULL) THEN
      RAISE EXCEPTION 'ctc: registrul PVLA cere dreptul în modulul CTC și accesul la proiectul cărții' USING ERRCODE = '42501';
    END IF;
    PERFORM 1 FROM public.ctc_pvla_anexe q WHERE q.pvla_id = p.id ORDER BY q.id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM public.ctc_pvla_anexe q WHERE q.pvla_id = p.id AND q.document_carte_id = p_document_carte AND q.tip_bm = p_tip_bm AND q.stare = 'activa') THEN
      RAISE EXCEPTION 'ctc: anexa există deja (același document, același tip)' USING ERRCODE = '23505';
    END IF;
    INSERT INTO public.ctc_pvla_anexe (carte_id, proiect_id, pvla_id, document_carte_id, tip_bm, stare, motiv, creat_de)
    VALUES (v_carte, p.proiect_id, p.id, p_document_carte, p_tip_bm, 'activa', v_motiv, auth.uid()) RETURNING * INTO a;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', a.id));
    -- FINAL fn_ctc_pvla_anexa_leaga
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN a;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_anexa_leaga
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_anexa_leaga(uuid, bigint, bigint, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_anexa_leaga(uuid, bigint, bigint, text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_anexa_leaga(uuid, bigint, bigint, text, text) IS 'CTC (S4b, §2.5): leagă un buletin de măsurare (document al cărții, upload / registru) de un PV, cu tipul BM cerut de fază; și după tipărire (nu intră în amprentă). 20270205a.';

CREATE FUNCTION public.fn_ctc_pvla_anexa_retrage(p_cheie uuid, p_anexa bigint, p_motiv text) RETURNS public.ctc_pvla_anexe
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; a public.ctc_pvla_anexe%ROWTYPE; v_motiv text := public.fn_ctc_pvla_reg_text(p_motiv);
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_pvla_anexe q WHERE q.id = p_anexa;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_anexa_retrage
  BEGIN
    IF v_motiv IS NULL OR length(v_motiv) > 500 OR v_motiv ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'ctc: retragerea anexei cere motivul (max. 500)' USING ERRCODE = '22023'; END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'anexa_retrage', md5(jsonb_build_array(p_anexa, v_motiv)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO a FROM public.ctc_pvla_anexe q WHERE q.id = p_anexa; RETURN a; END IF;
    PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    SELECT q.* INTO a FROM public.ctc_pvla_anexe q WHERE q.id = p_anexa FOR UPDATE;
    IF a.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: anexa e deja retrasă' USING ERRCODE = '23514'; END IF;
    UPDATE public.ctc_pvla_anexe q SET stare = 'retrasa', motiv_retragere = v_motiv WHERE q.id = a.id RETURNING * INTO a;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', a.id));
    -- FINAL fn_ctc_pvla_anexa_retrage
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN a;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_anexa_retrage
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_anexa_retrage(uuid, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_anexa_retrage(uuid, bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_anexa_retrage(uuid, bigint, text) IS 'CTC (S4b): retrage o anexă BM cu motiv (istoricul rămâne). 20270205a.';

-- semnatarii externi (§2.8): scrierea ia advisory-ul EXCLUSIV al cărții (verificarea / tipărirea îl iau partajat: alegerea semnatarilor nu se face peste o listă care se schimbă)
CREATE FUNCTION public.fn_ctc_pvla_semnatar_extern_adauga(p_cheie uuid, p_carte bigint, p_rol text, p_volum text, p_nume text, p_de_la date, p_pana_la date, p_motiv text)
RETURNS public.ctc_carte_semnatari_externi
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint := p_carte; v_rez jsonb; v_proiect bigint; cfg public.ctc_carte_configuratii%ROWTYPE; e public.ctc_carte_semnatari_externi%ROWTYPE;
        v_nume text := regexp_replace(public.fn_ctc_pvla_reg_text(p_nume), '[[:space:]]+', ' ', 'g'); v_motiv text := public.fn_ctc_pvla_reg_text(p_motiv);
BEGIN
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_semnatar_extern_adauga
  BEGIN
    IF p_rol IS NULL OR NOT (p_rol = ANY (public.fn_ctc_pvla_registru_lista('roluri_externe'))) OR p_volum IS NULL OR p_de_la IS NULL OR (p_pana_la IS NOT NULL AND p_pana_la < p_de_la)
       OR v_nume IS NULL OR length(v_nume) > 200 OR v_nume ~ '[[:cntrl:]]' OR v_nume !~ '^[^[:space:]]+ [^[:space:]]+' OR v_motiv IS NULL OR length(v_motiv) > 500 OR v_motiv ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'ctc: semnatarul extern cere rolul (diriginte / proiectant / isc), volumul, numele („NUME PRENUME”, max. 200), perioada (de la ≤ până la) și motivul (max. 500)' USING ERRCODE = '22023';
    END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'semnatar_extern_adauga', md5(jsonb_build_array(p_carte, p_rol, p_volum, v_nume, p_de_la, p_pana_la, v_motiv)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO e FROM public.ctc_carte_semnatari_externi q WHERE q.id = (v_rez ->> 'id')::bigint; RETURN e; END IF;
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    SELECT k.* INTO cfg FROM public.ctc_carte_configuratii k WHERE k.carte_id = v_carte AND k.stare = 'activa' FOR SHARE;
    IF cfg.id IS NULL OR NOT (p_volum = ANY (cfg.volume)) THEN RAISE EXCEPTION 'ctc: volumul semnatarului nu e în configurația activă a cărții' USING ERRCODE = '23514'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('ctc_pvla:semnatari_externi:' || v_carte::text, 0));
    INSERT INTO public.ctc_carte_semnatari_externi (carte_id, proiect_id, rol, volum, nume, de_la, pana_la, stare, motiv, creat_de)
    VALUES (v_carte, v_proiect, p_rol, p_volum, v_nume, p_de_la, p_pana_la, 'activa', v_motiv, auth.uid()) RETURNING * INTO e;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', e.id));
    -- FINAL fn_ctc_pvla_semnatar_extern_adauga
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN e;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_semnatar_extern_adauga
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_semnatar_extern_adauga(uuid, bigint, text, text, text, date, date, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_semnatar_extern_adauga(uuid, bigint, text, text, text, date, date, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_semnatar_extern_adauga(uuid, bigint, text, text, text, date, date, text) IS 'CTC (S4b, §2.8): adaugă un semnatar extern al cărții (diriginte / proiectant / ISC) pe volum și perioadă, sub advisory-ul exclusiv al semnatarilor (verificarea / tipărirea îl țin partajat). 20270205a.';

CREATE FUNCTION public.fn_ctc_pvla_semnatar_extern_retrage(p_cheie uuid, p_semnatar bigint, p_motiv text) RETURNS public.ctc_carte_semnatari_externi
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; e public.ctc_carte_semnatari_externi%ROWTYPE; v_motiv text := public.fn_ctc_pvla_reg_text(p_motiv);
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_carte_semnatari_externi q WHERE q.id = p_semnatar;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_semnatar_extern_retrage
  BEGIN
    IF v_motiv IS NULL OR length(v_motiv) > 500 OR v_motiv ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'ctc: retragerea semnatarului cere motivul (max. 500)' USING ERRCODE = '22023'; END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'semnatar_extern_retrage', md5(jsonb_build_array(p_semnatar, v_motiv)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO e FROM public.ctc_carte_semnatari_externi q WHERE q.id = p_semnatar; RETURN e; END IF;
    PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    PERFORM pg_advisory_xact_lock(hashtextextended('ctc_pvla:semnatari_externi:' || v_carte::text, 0));
    SELECT q.* INTO e FROM public.ctc_carte_semnatari_externi q WHERE q.id = p_semnatar FOR UPDATE;
    IF e.stare <> 'activa' THEN RAISE EXCEPTION 'ctc: semnatarul e deja retras' USING ERRCODE = '23514'; END IF;
    UPDATE public.ctc_carte_semnatari_externi q SET stare = 'retrasa', motiv_retragere = v_motiv WHERE q.id = e.id RETURNING * INTO e;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', e.id));
    -- FINAL fn_ctc_pvla_semnatar_extern_retrage
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN e;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_semnatar_extern_retrage
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_semnatar_extern_retrage(uuid, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_semnatar_extern_retrage(uuid, bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_semnatar_extern_retrage(uuid, bigint, text) IS 'CTC (S4b, §2.8): retrage un semnatar extern cu motiv (istoricul rămâne; fotografiile PV-urilor tipărite nu se schimbă). 20270205a.';

-- asocierea unei bife externe S0b cu semnatarul extern al cărții (§2.8): o confirmă CTC titular; numele din bifă e doar dovadă
CREATE FUNCTION public.fn_ctc_pvla_bifa_externa_asociaza(p_cheie uuid, p_semnatura bigint, p_semnatar_extern bigint, p_motiv text) RETURNS public.ctc_pvla_bife_externe
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; v_proiect bigint; b public.ctc_registru_semnaturi%ROWTYPE; d public.ctc_registru_documente%ROWTYPE; e public.ctc_carte_semnatari_externi%ROWTYPE;
        x public.ctc_pvla_bife_externe%ROWTYPE; v_motiv text := public.fn_ctc_pvla_reg_text(p_motiv);
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_registru_semnaturi q WHERE q.id = p_semnatura;
  IF p_semnatar_extern IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ctc_carte_semnatari_externi q WHERE q.id = p_semnatar_extern AND q.carte_id = v_carte) THEN v_carte := NULL; END IF;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_bifa_externa_asociaza
  BEGIN
    IF v_motiv IS NULL OR length(v_motiv) > 500 OR v_motiv ~ '[[:cntrl:]]' OR p_semnatar_extern IS NULL THEN RAISE EXCEPTION 'ctc: asocierea cere semnatarul extern și motivul (max. 500)' USING ERRCODE = '22023'; END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'bifa_externa_asociaza', md5(jsonb_build_array(p_semnatura, p_semnatar_extern, v_motiv)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO x FROM public.ctc_pvla_bife_externe q WHERE q.id = (v_rez ->> 'id')::bigint; RETURN x; END IF;
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    IF NOT public.fn_ctc_pvla_titular(v_proiect, 'ctc') THEN RAISE EXCEPTION 'ctc: asocierea bifei externe o confirmă responsabilul CTC titular (S2b)' USING ERRCODE = '42501'; END IF;
    SELECT q.* INTO b FROM public.ctc_registru_semnaturi q WHERE q.id = p_semnatura FOR SHARE;
    SELECT q.* INTO d FROM public.ctc_registru_documente q WHERE q.id = b.document_id;
    SELECT q.* INTO e FROM public.ctc_carte_semnatari_externi q WHERE q.id = p_semnatar_extern FOR SHARE;
    IF b.stare <> 'activa' OR b.extern_nume IS NULL THEN RAISE EXCEPTION 'ctc: se asociază doar o bifă externă activă' USING ERRCODE = '23514'; END IF;
    IF e.rol <> b.rol OR e.volum <> d.volum THEN RAISE EXCEPTION 'ctc: semnatarul extern nu e pe rolul bifei și pe volumul documentului' USING ERRCODE = '23514'; END IF;
    IF EXISTS (SELECT 1 FROM public.ctc_pvla_bife_externe q WHERE q.semnatura_id = b.id) THEN RAISE EXCEPTION 'ctc: bifa are deja o asociere confirmată' USING ERRCODE = '23505'; END IF;
    INSERT INTO public.ctc_pvla_bife_externe (carte_id, proiect_id, semnatura_id, semnatar_extern_id, motiv, creat_de)
    VALUES (v_carte, v_proiect, b.id, e.id, v_motiv, auth.uid()) RETURNING * INTO x;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', x.id));
    -- FINAL fn_ctc_pvla_bifa_externa_asociaza
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN x;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_bifa_externa_asociaza
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_bifa_externa_asociaza(uuid, bigint, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_bifa_externa_asociaza(uuid, bigint, bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_bifa_externa_asociaza(uuid, bigint, bigint, text) IS 'CTC (S4b, §2.8): asociază o bifă externă S0b (extern_nume = dovadă) cu semnatarul extern al cărții, pe același rol și volum; CTC titular; o asociere pe bifă. 20270205a.';

-- șabloanele DOCX (§3.1, D12): CTC propune (fișierul e deja în ctc-documente, sabloane/pvla/<carte>/…), RTE confirmă, MP / owner aprobă; o aprobare nouă înlocuiește varianta veche
CREATE FUNCTION public.fn_ctc_pvla_sablon_propune(p_cheie uuid, p_carte bigint, p_cale text, p_sha256 text, p_cu_proiectant boolean, p_motiv text) RETURNS public.ctc_pvla_sabloane
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint := p_carte; v_rez jsonb; v_proiect bigint; s public.ctc_pvla_sabloane%ROWTYPE; v_motiv text := public.fn_ctc_pvla_reg_text(p_motiv); v_n integer;
BEGIN
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_sablon_propune
  BEGIN
    IF p_cale IS NULL OR p_cale !~ ('^sabloane/pvla/' || p_carte::text || '/[A-Za-z0-9][A-Za-z0-9._-]{0,80}[.]docx$') OR p_sha256 !~ '^[0-9a-f]{64}$' OR p_cu_proiectant IS NULL
       OR v_motiv IS NULL OR length(v_motiv) > 500 OR v_motiv ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'ctc: șablonul cere calea sabloane/pvla/<carte>/<fișier>.docx, sha256, varianta (cu / fără proiectant) și motivul (max. 500)' USING ERRCODE = '22023';
    END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'sablon_propune', md5(jsonb_build_array(p_carte, p_cale, p_sha256, p_cu_proiectant, v_motiv)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO s FROM public.ctc_pvla_sabloane q WHERE q.id = (v_rez ->> 'id')::bigint; RETURN s; END IF;
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    IF NOT public.fn_ctc_pvla_titular(v_proiect, 'ctc') THEN RAISE EXCEPTION 'ctc: șablonul îl propune responsabilul CTC titular (D12)' USING ERRCODE = '42501'; END IF;
    PERFORM 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = v_carte AND k.stare = 'activa' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'ctc: cartea nu are configurație activă (Schelet carte)' USING ERRCODE = '23514'; END IF;
    PERFORM 1 FROM public.ctc_pvla_sabloane q WHERE q.carte_id = v_carte AND q.cu_proiectant = p_cu_proiectant ORDER BY q.id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM public.ctc_pvla_sabloane q WHERE q.carte_id = v_carte AND q.cu_proiectant = p_cu_proiectant AND q.stare IN ('propus', 'aprobat_ctc_rte')) THEN
      RAISE EXCEPTION 'ctc: există deja un șablon în lucru pentru această variantă' USING ERRCODE = '23505';
    END IF;
    SELECT coalesce(max(q.versiune), 0) + 1 INTO v_n FROM public.ctc_pvla_sabloane q WHERE q.carte_id = v_carte AND q.cu_proiectant = p_cu_proiectant;
    INSERT INTO public.ctc_pvla_sabloane (carte_id, proiect_id, cale, sha256, cu_proiectant, versiune, stare, motiv, creat_de)
    VALUES (v_carte, v_proiect, p_cale, p_sha256, p_cu_proiectant, v_n, 'propus', v_motiv, auth.uid()) RETURNING * INTO s;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', s.id, 'versiune', s.versiune));
    -- FINAL fn_ctc_pvla_sablon_propune
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN s;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_sablon_propune
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_sablon_propune(uuid, bigint, text, text, boolean, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_sablon_propune(uuid, bigint, text, text, boolean, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_sablon_propune(uuid, bigint, text, text, boolean, text) IS 'CTC (S4b, §3.1 / D12): propune un șablon DOCX (cale în ctc-documente, sha256, varianta cu / fără proiectant); CTC titular; o variantă în lucru odată. 20270205a.';

CREATE FUNCTION public.fn_ctc_pvla_sablon_decide(p_cheie uuid, p_sablon bigint, p_stare_citita text, p_pas text, p_motiv text) RETURNS public.ctc_pvla_sabloane
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; v_proiect bigint; s public.ctc_pvla_sabloane%ROWTYPE; v_motiv text := public.fn_ctc_pvla_reg_text(p_motiv); v_in text;
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_pvla_sabloane q WHERE q.id = p_sablon;
  -- decizia e pe citire + rolul D12 (RTE / MP pot fi fără scriere CTC), ca la texte
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, false);
  -- >>> ÎNCADRARE fn_ctc_pvla_sablon_decide
  BEGIN
    IF p_pas IS NULL OR NOT (p_pas = ANY (public.fn_ctc_pvla_registru_lista('sablon_pasi'))) OR p_stare_citita IS NULL OR (p_pas = 'respinge' AND v_motiv IS NULL)
       OR (v_motiv IS NOT NULL AND (length(v_motiv) > 500 OR v_motiv ~ '[[:cntrl:]]')) THEN
      RAISE EXCEPTION 'ctc: decizia pe șablon cere pasul (confirma_rte / aproba / respinge), starea citită și, la respingere, motivul (max. 500)' USING ERRCODE = '22023';
    END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'sablon_decide', md5(jsonb_build_array(p_sablon, p_stare_citita, p_pas, v_motiv)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, false); SELECT q.* INTO s FROM public.ctc_pvla_sabloane q WHERE q.id = p_sablon; RETURN s; END IF;
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    SELECT q.* INTO s FROM public.ctc_pvla_sabloane q WHERE q.id = p_sablon;
    PERFORM 1 FROM public.ctc_pvla_sabloane q WHERE q.carte_id = v_carte AND q.cu_proiectant = s.cu_proiectant ORDER BY q.id FOR UPDATE;
    SELECT q.* INTO s FROM public.ctc_pvla_sabloane q WHERE q.id = p_sablon;
    IF s.stare <> p_stare_citita THEN RAISE EXCEPTION 'ctc: șablonul s-a schimbat între timp (acum %); reîncarcă', s.stare USING ERRCODE = '40001'; END IF;
    v_in := CASE p_pas WHEN 'confirma_rte' THEN 'aprobat_ctc_rte' WHEN 'aproba' THEN 'aprobat' ELSE 'respins' END;
    IF NOT ((s.stare || '>' || v_in) = ANY (public.fn_ctc_pvla_registru_lista('sablon_tranzitii'))) THEN
      RAISE EXCEPTION 'ctc: pasul % nu se aplică unui șablon %', p_pas, s.stare USING ERRCODE = '23514';
    END IF;
    IF p_pas = 'confirma_rte' AND NOT public.fn_ctc_pvla_titular(v_proiect, 'rte') THEN RAISE EXCEPTION 'ctc: confirmarea șablonului e a RTE-ului titular (D12)' USING ERRCODE = '42501'; END IF;
    IF p_pas = 'aproba' AND NOT coalesce(public.fn_sud_drept(v_proiect, 'scriere'), false) THEN RAISE EXCEPTION 'ctc: aprobarea șablonului e a managerului de proiect / owner-ului (D12)' USING ERRCODE = '42501'; END IF;
    IF p_pas = 'respinge' AND NOT (public.fn_ctc_pvla_titular(v_proiect, 'rte') OR coalesce(public.fn_sud_drept(v_proiect, 'scriere'), false) OR (s.stare = 'propus' AND public.fn_ctc_pvla_titular(v_proiect, 'ctc'))) THEN
      RAISE EXCEPTION 'ctc: respingerea șablonului e a RTE-ului, a MP-ului sau (pe propus) a CTC-ului titular (D12)' USING ERRCODE = '42501';
    END IF;
    IF p_pas = 'aproba' THEN
      UPDATE public.ctc_pvla_sabloane q SET stare = 'inlocuit' WHERE q.carte_id = v_carte AND q.cu_proiectant = s.cu_proiectant AND q.stare = 'aprobat';
    END IF;
    UPDATE public.ctc_pvla_sabloane q SET stare = v_in, motiv_respingere = CASE WHEN v_in = 'respins' THEN v_motiv END WHERE q.id = s.id RETURNING * INTO s;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', s.id, 'stare', s.stare));
    -- FINAL fn_ctc_pvla_sablon_decide
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, false);
    RETURN s;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, false);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_sablon_decide
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_sablon_decide(uuid, bigint, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_sablon_decide(uuid, bigint, text, text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_sablon_decide(uuid, bigint, text, text, text) IS 'CTC (S4b, D12): decizia pe un șablon — RTE confirmă, MP / owner aprobă (varianta veche → înlocuit), respingere cu motiv; CAS pe starea citită; citire pe carte + rolul D12. 20270205a.';

-- artefactul DOCX (§3.1): înregistrat DUPĂ încărcarea fișierului, idempotent (același sha256 pe aceeași țintă = același rând); șablonul = cel din manifest
CREATE FUNCTION public.fn_ctc_pvla_artefact_inregistreaza(p_cheie uuid, p_pvla bigint, p_pachet bigint, p_cale text, p_sha256 text, p_generator_versiune text, p_sablon bigint, p_sablon_sha256 text, p_pagini jsonb)
RETURNS public.ctc_pvla_artefacte
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; v_proiect bigint; a public.ctc_pvla_artefacte%ROWTYPE; v_m jsonb; v_stare text;
BEGIN
  IF (p_pvla IS NULL) = (p_pachet IS NULL) THEN v_carte := NULL;
  ELSIF p_pvla IS NOT NULL THEN SELECT q.carte_id INTO v_carte FROM public.ctc_pvla q WHERE q.id = p_pvla;
  ELSE SELECT q.carte_id INTO v_carte FROM public.ctc_pvla_pachete q WHERE q.id = p_pachet; END IF;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_artefact_inregistreaza
  BEGIN
    IF p_cale IS NULL OR p_cale !~ ('^pvla/' || v_carte::text || '/[A-Za-z0-9][A-Za-z0-9._-]{0,150}[.]docx$') OR p_sha256 !~ '^[0-9a-f]{64}$' OR p_sablon_sha256 !~ '^[0-9a-f]{64}$'
       OR p_generator_versiune !~ '^[a-z0-9][a-z0-9.-]{0,59}$' OR p_sablon IS NULL OR jsonb_typeof(p_pagini) IS DISTINCT FROM 'array' OR jsonb_array_length(p_pagini) = 0 OR length(p_pagini::text) > 100000 THEN
      RAISE EXCEPTION 'ctc: artefactul cere calea pvla/<carte>/<fișier>.docx, sha256, versiunea generatorului, șablonul (id + sha256) și paginile' USING ERRCODE = '22023';
    END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'artefact_inregistreaza', md5(jsonb_build_array(p_pvla, p_pachet, p_cale, p_sha256, p_generator_versiune, p_sablon, p_sablon_sha256, p_pagini)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO a FROM public.ctc_pvla_artefacte q WHERE q.id = (v_rez ->> 'id')::bigint; RETURN a; END IF;
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    IF p_pvla IS NOT NULL THEN
      SELECT q.stare, jsonb_build_array(q.manifest) INTO v_stare, v_m FROM public.ctc_pvla q WHERE q.id = p_pvla FOR SHARE;
      IF v_stare <> 'tiparita' THEN RAISE EXCEPTION 'ctc: artefactul se înregistrează doar pe un PV tipărit' USING ERRCODE = '23514'; END IF;
    ELSE
      SELECT q.stare, q.manifest INTO v_stare, v_m FROM public.ctc_pvla_pachete q WHERE q.id = p_pachet FOR SHARE;
      IF v_stare <> 'tiparit' THEN RAISE EXCEPTION 'ctc: artefactul se înregistrează doar pe un pachet tipărit' USING ERRCODE = '23514'; END IF;
    END IF;
    -- șablonul artefactului (id + sha256) e al cel puțin unui PV din manifest; un pachet cu două variante (cu / fără proiectant, §3.1) = două fișiere, fiecare
    -- pe subsetul lui: paginile numesc DOAR PV-uri din manifest cu acest șablon și le acoperă pe TOATE (L12: niciun PV al variantei nu lipsește în tăcere)
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_m) e WHERE (e ->> 'sablon_id')::bigint = p_sablon AND e ->> 'sablon_sha256' = p_sablon_sha256) THEN
      RAISE EXCEPTION 'ctc: șablonul artefactului nu e cel din manifest (id + sha256)' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_pagini) pg WHERE jsonb_typeof(pg) IS DISTINCT FROM 'object' OR jsonb_typeof(pg -> 'pvla_id') IS DISTINCT FROM 'number' OR jsonb_typeof(pg -> 'pagina') IS DISTINCT FROM 'number'
                 OR NOT ((pg ->> 'pagina') ~ '^[1-9][0-9]{0,8}$') OR NOT ((pg ->> 'pvla_id') ~ '^[1-9][0-9]{0,17}$')
                 OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_m) e WHERE (e ->> 'pvla_id')::bigint = (pg ->> 'pvla_id')::bigint
                                  AND (e ->> 'sablon_id')::bigint = p_sablon AND e ->> 'sablon_sha256' = p_sablon_sha256))
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_m) e WHERE (e ->> 'sablon_id')::bigint = p_sablon AND e ->> 'sablon_sha256' = p_sablon_sha256
                    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_pagini) pg WHERE (pg ->> 'pvla_id')::bigint = (e ->> 'pvla_id')::bigint)) THEN
      RAISE EXCEPTION 'ctc: paginile artefactului trebuie { pvla_id, pagina } (pagina = întreg pozitiv) și să acopere exact PV-urile manifestului tipărite cu acest șablon' USING ERRCODE = '23514';
    END IF;
    IF (SELECT count(*) FROM jsonb_array_elements(p_pagini) pg) <> (SELECT count(DISTINCT (pg ->> 'pagina')::integer) FROM jsonb_array_elements(p_pagini) pg) THEN
      RAISE EXCEPTION 'ctc: paginile artefactului nu se repetă' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.ctc_pvla_artefacte (carte_id, proiect_id, pvla_id, pachet_id, sablon_id, sablon_sha256, sha256, cale, generator_versiune, pagini, creat_de)
    VALUES (v_carte, v_proiect, p_pvla, p_pachet, p_sablon, p_sablon_sha256, p_sha256, p_cale, p_generator_versiune, p_pagini, auth.uid())
    ON CONFLICT (pvla_id, pachet_id, sha256) DO NOTHING;
    SELECT q.* INTO a FROM public.ctc_pvla_artefacte q WHERE q.pvla_id IS NOT DISTINCT FROM p_pvla AND q.pachet_id IS NOT DISTINCT FROM p_pachet AND q.sha256 = p_sha256;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', a.id));
    -- FINAL fn_ctc_pvla_artefact_inregistreaza
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN a;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_artefact_inregistreaza
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_artefact_inregistreaza(uuid, bigint, bigint, text, text, text, bigint, text, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_artefact_inregistreaza(uuid, bigint, bigint, text, text, text, bigint, text, jsonb) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_artefact_inregistreaza(uuid, bigint, bigint, text, text, text, bigint, text, jsonb) IS 'CTC (S4b, §3.1): înregistrează fișierul DOCX generat din manifest (PV singur sau pachet tipărit), idempotent pe (țintă, sha256); șablonul trebuie să fie cel din manifest. 20270205a.';

-- (b) pornirea seriei „A” de la ultimul număr de pe hârtie (§2.9 b; decizia 1A): o singură dată, sub advisory-ul alocării, cât seria nouă e la 0 și fără
-- documente; ≥ max(componenta numerică a actelor istorice vii) și ≥ numărul dat de CTC; actele istorice fără formă cunoscută blochează pornirea.
-- Ordinea lock-urilor: cheie → carte KEY SHARE → configurația / regulile FOR SHARE → advisory serie → seria istorică FOR SHARE → seria nouă (creată la nevoie) FOR UPDATE.
CREATE FUNCTION public.fn_ctc_pvla_serie_pornire(p_cheie uuid, p_carte bigint, p_volum text, p_serie_istorica bigint, p_ultimul_numar integer, p_forma_canonica text, p_motiv text)
RETURNS public.ctc_registru_serii_continuare
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint := p_carte; v_rez jsonb; v_proiect bigint; cfg public.ctc_carte_configuratii%ROWTYPE; reg public.ctc_pvla_reguli%ROWTYPE; h public.ctc_registru_serii%ROWTYPE;
        s public.ctc_registru_serii%ROWTYPE; k public.ctc_registru_serii_continuare%ROWTYPE; v_motiv text := public.fn_ctc_pvla_reg_text(p_motiv); v_max integer; v_necunoscute text;
BEGIN
  IF p_serie_istorica IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ctc_registru_serii q WHERE q.id = p_serie_istorica AND q.carte_id = p_carte) THEN v_carte := NULL; END IF;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_serie_pornire
  BEGIN
    IF p_volum IS NULL OR p_serie_istorica IS NULL OR p_ultimul_numar IS NULL OR p_ultimul_numar <= 0 OR p_forma_canonica IS NULL
       OR NOT (p_forma_canonica = ANY (public.fn_ctc_pvla_registru_lista('forme_canonice'))) OR v_motiv IS NULL OR length(v_motiv) > 500 OR v_motiv ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'ctc: pornirea seriei cere volumul, seria istorică continuată, ultimul număr de pe hârtie (> 0), forma canonică din listă și motivul (max. 500)' USING ERRCODE = '22023';
    END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'serie_pornire', md5(jsonb_build_array(p_carte, p_volum, p_serie_istorica, p_ultimul_numar, p_forma_canonica, v_motiv)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO k FROM public.ctc_registru_serii_continuare q WHERE q.id = (v_rez ->> 'id')::bigint; RETURN k; END IF;
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    IF NOT public.fn_ctc_pvla_titular(v_proiect, 'ctc') THEN RAISE EXCEPTION 'ctc: ultimul număr de pe hârtie îl confirmă responsabilul CTC titular (S2b)' USING ERRCODE = '42501'; END IF;
    SELECT q.* INTO cfg FROM public.ctc_carte_configuratii q WHERE q.carte_id = v_carte AND q.stare = 'activa' FOR SHARE;
    IF cfg.id IS NULL OR NOT (p_volum = ANY (cfg.volume)) THEN RAISE EXCEPTION 'ctc: volumul nu e în configurația activă a cărții' USING ERRCODE = '23514'; END IF;
    IF cfg.numerotare ->> 'pvla' IS DISTINCT FROM 'serie_comuna_proiect_volum' THEN
      RAISE EXCEPTION 'ctc: continuarea seriei „A” cere politica „seria comună pe proiect și volum” pentru PVLA în configurația cărții (acum: %)', coalesce(cfg.numerotare ->> 'pvla', 'lipsă') USING ERRCODE = '23514';
    END IF;
    SELECT q.* INTO reg FROM public.ctc_pvla_reguli q WHERE q.carte_id = v_carte AND q.stare = 'activa' FOR SHARE;
    IF reg.serie_pvla IS DISTINCT FROM 'continua_serie_istorica' THEN
      RAISE EXCEPTION 'ctc: regula seriei PVLA a cărții nu e „continuă seria istorică” (acum: %)', coalesce(reg.serie_pvla, 'fără reguli') USING ERRCODE = '23514';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('ctc_registru:' || v_carte::text || ':' || p_volum || ':comuna', 0));
    SELECT q.* INTO h FROM public.ctc_registru_serii q WHERE q.id = p_serie_istorica FOR SHARE;
    IF h.istorica IS NOT TRUE OR h.volum IS DISTINCT FROM p_volum THEN RAISE EXCEPTION 'ctc: seria continuată trebuie să fie o serie istorică a cărții, pe același volum' USING ERRCODE = '23514'; END IF;
    IF EXISTS (SELECT 1 FROM public.ctc_registru_serii_continuare q WHERE q.continua_serie_id = h.id OR (q.carte_id = v_carte AND q.volum = p_volum)) THEN
      RAISE EXCEPTION 'ctc: seria a fost deja pornită pe această carte și volum' USING ERRCODE = '23505';
    END IF;
    SELECT string_agg(d.numar_canonic, ', ' ORDER BY d.id) INTO v_necunoscute FROM public.ctc_registru_documente d
     WHERE d.serie_id = h.id AND d.stare <> 'anulat' AND public.fn_ctc_registru_componenta(d.numar_canonic, p_forma_canonica) IS NULL;
    IF v_necunoscute IS NOT NULL THEN RAISE EXCEPTION 'ctc: acte istorice vii cu numere în afara formei confirmate (%): pornirea e blocată până le lămurește CTC', left(v_necunoscute, 300) USING ERRCODE = '23514'; END IF;
    SELECT coalesce(max(public.fn_ctc_registru_componenta(d.numar_canonic, p_forma_canonica)), 0) INTO v_max FROM public.ctc_registru_documente d WHERE d.serie_id = h.id AND d.stare <> 'anulat';
    IF p_ultimul_numar < v_max THEN RAISE EXCEPTION 'ctc: ultimul număr de pe hârtie (%) e sub ultimul act istoric înregistrat (%)', p_ultimul_numar, v_max USING ERRCODE = '23514'; END IF;
    INSERT INTO public.ctc_registru_serii (carte_id, volum, cheie, istorica, politica, tip_document, creat_de)
    VALUES (v_carte, p_volum, 'comuna', false, 'serie_comuna_proiect_volum', NULL, auth.uid()) ON CONFLICT (carte_id, volum, cheie) DO NOTHING;
    SELECT q.* INTO s FROM public.ctc_registru_serii q WHERE q.carte_id = v_carte AND q.volum = p_volum AND q.cheie = 'comuna' FOR UPDATE;
    IF s.istorica OR s.politica IS DISTINCT FROM 'serie_comuna_proiect_volum' THEN RAISE EXCEPTION 'ctc: seria „comuna” a cărții nu e seria politicii comune' USING ERRCODE = '23514'; END IF;
    IF s.ultimul_numar <> 0 OR EXISTS (SELECT 1 FROM public.ctc_registru_documente d WHERE d.serie_id = s.id) THEN
      RAISE EXCEPTION 'ctc: seria emiterilor noi a alocat deja numere (ultimul %); pornirea nu se mai poate schimba', s.ultimul_numar USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.ctc_registru_serii_continuare (carte_id, proiect_id, volum, serie_id, continua_serie_id, forma_canonica, sufix_tiparit, ultimul_pe_hartie, motiv, creat_de)
    VALUES (v_carte, v_proiect, p_volum, s.id, h.id, p_forma_canonica, public.fn_ctc_pvla_registru_optiuni() -> 'forme_canonice' ->> p_forma_canonica, p_ultimul_numar, v_motiv, auth.uid())
    RETURNING * INTO k;
    UPDATE public.ctc_registru_serii q SET ultimul_numar = p_ultimul_numar WHERE q.id = s.id;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', k.id));
    -- FINAL fn_ctc_pvla_serie_pornire
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN k;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_serie_pornire
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_serie_pornire(uuid, bigint, text, bigint, integer, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_serie_pornire(uuid, bigint, text, bigint, integer, text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_serie_pornire(uuid, bigint, text, bigint, integer, text, text) IS 'CTC (S4b, §2.9 b): pornește seria emiterilor noi de la ultimul număr de pe hârtie (continuă seria istorică „A”): CTC titular, o singură dată, sub advisory-ul alocării, cât seria e la 0 fără documente, ≥ max(componenta istorică). 20270205a.';

-- zona de import (§2.10, folosită de S4d): sursa = fișierul (sha256) cu numitorul declarat; același fișier încărcat a doua oară refolosește rândul (L16)
CREATE FUNCTION public.fn_ctc_pvla_import_sursa(p_cheie uuid, p_carte bigint, p_fisier text, p_sha256 text, p_tip text, p_numitor integer) RETURNS public.ctc_pvla_import_surse
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint := p_carte; v_rez jsonb; v_proiect bigint; s public.ctc_pvla_import_surse%ROWTYPE; v_fisier text := public.fn_ctc_pvla_reg_text(p_fisier);
BEGIN
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_import_sursa
  BEGIN
    IF v_fisier IS NULL OR length(v_fisier) > 500 OR v_fisier ~ '[[:cntrl:]]' OR p_sha256 !~ '^[0-9a-f]{64}$' OR p_tip IS NULL OR NOT (p_tip = ANY (public.fn_ctc_pvla_registru_lista('import_tipuri')))
       OR p_numitor IS NULL OR p_numitor <= 0 THEN
      RAISE EXCEPTION 'ctc: sursa de import cere numele fișierului (max. 500), sha256, tipul (la_sl / scan / compilat) și numitorul (> 0)' USING ERRCODE = '22023';
    END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'import_sursa', md5(jsonb_build_array(p_carte, v_fisier, p_sha256, p_tip, p_numitor)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO s FROM public.ctc_pvla_import_surse q WHERE q.id = (v_rez ->> 'id')::bigint; RETURN s; END IF;
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    PERFORM 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = v_carte AND k.stare = 'activa' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'ctc: cartea nu are configurație activă (Schelet carte)' USING ERRCODE = '23514'; END IF;
    INSERT INTO public.ctc_pvla_import_surse (carte_id, proiect_id, fisier, sha256, tip, numitor, creat_de)
    VALUES (v_carte, v_proiect, v_fisier, p_sha256, p_tip, p_numitor, auth.uid()) ON CONFLICT (carte_id, sha256) DO NOTHING;
    SELECT q.* INTO s FROM public.ctc_pvla_import_surse q WHERE q.carte_id = v_carte AND q.sha256 = p_sha256 FOR SHARE;
    IF s.tip <> p_tip OR s.numitor <> p_numitor THEN RAISE EXCEPTION 'ctc: același fișier (sha256) e deja înregistrat cu alt tip / numitor (% / %)', s.tip, s.numitor USING ERRCODE = '23514'; END IF;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', s.id));
    -- FINAL fn_ctc_pvla_import_sursa
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN s;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_import_sursa
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_import_sursa(uuid, bigint, text, text, text, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_import_sursa(uuid, bigint, text, text, text, integer) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_import_sursa(uuid, bigint, text, text, text, integer) IS 'CTC (S4b, §2.10): înregistrează o sursă de import (fișier + sha256 + tip + numitor); același fișier = același rând (L16); alt tip / numitor pe același fișier = refuz. 20270205a.';

-- o ancoră (PV din sursă): textele brute întregi, valorile citite nullable, incertitudinile; cheia semantică = md5 pe textele normalizate (spații, liniuțe, majuscule)
CREATE FUNCTION public.fn_ctc_pvla_import_rand(p_cheie uuid, p_sursa bigint, p_ancora text, p_texte_brute jsonb, p_valori jsonb, p_incertitudini jsonb) RETURNS public.ctc_pvla_import_randuri
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; s public.ctc_pvla_import_surse%ROWTYPE; r public.ctc_pvla_import_randuri%ROWTYPE; v_ancora text := public.fn_ctc_pvla_reg_text(p_ancora); v_cheie text;
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_pvla_import_surse q WHERE q.id = p_sursa;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_import_rand
  BEGIN
    IF v_ancora IS NULL OR length(v_ancora) > 150 OR v_ancora ~ '[[:cntrl:]]' OR jsonb_typeof(p_texte_brute) IS DISTINCT FROM 'object' OR jsonb_typeof(p_valori) IS DISTINCT FROM 'object'
       OR jsonb_typeof(p_incertitudini) IS DISTINCT FROM 'array' OR length(p_texte_brute::text) + length(p_valori::text) + length(p_incertitudini::text) > 200000 THEN
      RAISE EXCEPTION 'ctc: ancora cere identificatorul (max. 150), textele brute (obiect), valorile (obiect) și incertitudinile (listă)' USING ERRCODE = '22023';
    END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'import_rand', md5(jsonb_build_array(p_sursa, v_ancora, p_texte_brute, p_valori, p_incertitudini)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO r FROM public.ctc_pvla_import_randuri q WHERE q.id = (v_rez ->> 'id')::bigint; RETURN r; END IF;
    PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    SELECT q.* INTO s FROM public.ctc_pvla_import_surse q WHERE q.id = p_sursa FOR SHARE;
    IF s.stare <> 'incompleta' THEN RAISE EXCEPTION 'ctc: sursa e reconciliată: nu mai primește ancore' USING ERRCODE = '23514'; END IF;
    SELECT md5(coalesce(jsonb_object_agg(k, upper(regexp_replace(translate(v, '–—‒', '---'), '[[:space:]]+', ' ', 'g')) ORDER BY k)::text, '{}')) INTO v_cheie FROM jsonb_each_text(p_texte_brute) AS e(k, v);
    INSERT INTO public.ctc_pvla_import_randuri (carte_id, proiect_id, sursa_id, ancora, texte_brute, valori, incertitudini, cheie_semantica, stare, versiune, creat_de, actualizat_de)
    VALUES (v_carte, s.proiect_id, s.id, v_ancora, p_texte_brute, p_valori, p_incertitudini, v_cheie, 'citit', 1, auth.uid(), auth.uid()) ON CONFLICT (sursa_id, ancora) DO NOTHING;
    SELECT q.* INTO r FROM public.ctc_pvla_import_randuri q WHERE q.sursa_id = s.id AND q.ancora = v_ancora FOR SHARE;
    IF r.texte_brute IS DISTINCT FROM p_texte_brute OR r.valori IS DISTINCT FROM p_valori OR r.incertitudini IS DISTINCT FROM p_incertitudini THEN
      RAISE EXCEPTION 'ctc: ancora % există deja în sursă cu alt conținut (textele / valorile citite sunt înghețate)', v_ancora USING ERRCODE = '23505';
    END IF;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', r.id));
    -- FINAL fn_ctc_pvla_import_rand
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN r;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_import_rand
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_import_rand(uuid, bigint, text, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_import_rand(uuid, bigint, text, jsonb, jsonb, jsonb) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_import_rand(uuid, bigint, text, jsonb, jsonb, jsonb) IS 'CTC (S4b, §2.10): scrie o ancoră (PV din sursă) cu textele brute, valorile citite nullable și incertitudinile; aceeași ancoră cu același conținut = același rând; alt conținut = refuz. 20270205a.';

-- decizia CTC pe o ancoră: confirmat (de promovat) / dublura_identica (ancora promovată cu aceeași cheie semantică) / varianta (grupul) / respins (motiv)
CREATE FUNCTION public.fn_ctc_pvla_import_decide(p_cheie uuid, p_rand bigint, p_versiune_citita integer, p_stare text, p_motiv text, p_referinta bigint, p_grup uuid) RETURNS public.ctc_pvla_import_randuri
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; v_proiect bigint; r public.ctc_pvla_import_randuri%ROWTYPE; s public.ctc_pvla_import_surse%ROWTYPE; v_motiv text := public.fn_ctc_pvla_reg_text(p_motiv);
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_pvla_import_randuri q WHERE q.id = p_rand;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_import_decide
  BEGIN
    IF p_versiune_citita IS NULL OR p_stare IS NULL OR NOT (p_stare = ANY (public.fn_ctc_pvla_registru_lista('import_decizii'))) OR (v_motiv IS NOT NULL AND (length(v_motiv) > 500 OR v_motiv ~ '[[:cntrl:]]'))
       OR (p_stare = 'respins' AND v_motiv IS NULL) OR (p_stare = 'dublura_identica' AND p_referinta IS NULL) OR (p_stare = 'varianta' AND p_grup IS NULL) THEN
      RAISE EXCEPTION 'ctc: decizia cere versiunea citită, starea (confirmat / dublura_identica + referința / varianta + grupul / respins + motivul)' USING ERRCODE = '22023';
    END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'import_decide', md5(jsonb_build_array(p_rand, p_versiune_citita, p_stare, v_motiv, p_referinta, p_grup)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO r FROM public.ctc_pvla_import_randuri q WHERE q.id = p_rand; RETURN r; END IF;
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    IF NOT public.fn_ctc_pvla_titular(v_proiect, 'ctc') THEN RAISE EXCEPTION 'ctc: deciziile pe ancorele importate le dă responsabilul CTC titular (S2b)' USING ERRCODE = '42501'; END IF;
    -- ordinea lock-urilor ca la reconciliere (sursa → ancorele): sursa FOR SHARE întâi; o sursă RECONCILIATĂ e înghețată (nici „varianta → confirmat”,
    -- L12: completitudinea declarată nu se mai poate strica în tăcere; redeschiderea nu e prevăzută în S4b)
    SELECT q.* INTO s FROM public.ctc_pvla_import_surse q WHERE q.id = (SELECT x.sursa_id FROM public.ctc_pvla_import_randuri x WHERE x.id = p_rand) FOR SHARE;
    IF s.stare <> 'incompleta' THEN RAISE EXCEPTION 'ctc: sursa e reconciliată: deciziile pe ancorele ei sunt înghețate' USING ERRCODE = '23514'; END IF;
    SELECT q.* INTO r FROM public.ctc_pvla_import_randuri q WHERE q.id = p_rand FOR UPDATE;
    IF r.stare NOT IN ('citit', 'varianta') THEN RAISE EXCEPTION 'ctc: ancora are deja o stare finală (%)', r.stare USING ERRCODE = '23514'; END IF;
    IF r.versiune <> p_versiune_citita THEN RAISE EXCEPTION 'ctc: ancora s-a schimbat între timp (acum v%); reîncarcă', r.versiune USING ERRCODE = '40001'; END IF;
    -- dublura identică (§6.2): aceeași cheie semantică ȘI aceeași unitate (L16: textele egale pe tronsoane diferite sunt lucrări diferite; unitate necunoscută = nu se poate dovedi)
    IF p_stare = 'dublura_identica' AND NOT EXISTS (SELECT 1 FROM public.ctc_pvla_import_randuri a WHERE a.id = p_referinta AND a.carte_id = v_carte AND a.stare = 'promovat' AND a.cheie_semantica = r.cheie_semantica AND a.id <> r.id
                                                      AND (a.valori ->> 'unitate_id') IS NOT NULL AND (a.valori ->> 'unitate_id') = (r.valori ->> 'unitate_id')) THEN
      RAISE EXCEPTION 'ctc: dublura identică cere o ancoră PROMOVATĂ a cărții cu aceeași cheie semantică și aceeași unitate' USING ERRCODE = '23514';
    END IF;
    UPDATE public.ctc_pvla_import_randuri q SET stare = p_stare, motiv = v_motiv, referinta_id = CASE WHEN p_stare = 'dublura_identica' THEN p_referinta END,
                                                grup_varianta = CASE WHEN p_stare = 'varianta' THEN p_grup END, versiune = q.versiune + 1
     WHERE q.id = r.id RETURNING * INTO r;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', r.id, 'versiune', r.versiune));
    -- FINAL fn_ctc_pvla_import_decide
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN r;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_import_decide
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_import_decide(uuid, bigint, integer, text, text, bigint, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_import_decide(uuid, bigint, integer, text, text, bigint, uuid) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_import_decide(uuid, bigint, integer, text, text, bigint, uuid) IS 'CTC (S4b, §2.10): decizia CTC titular pe o ancoră importată — confirmat / dublură identică (referința promovată, aceeași cheie semantică) / variantă (grup) / respins (motiv); CAS. 20270205a.';

-- promovarea unei ancore confirmate (§2.10 / §6.2): documentul import_istoric în registru (prin funcția internă S0b, cu seria istorică + forma canonică confirmate
-- sau fără număr) + rândul ctc_pvla tipărit cu conținutul actului AȘA CUM E SCRIS (valori nullable, nimic inventat; textele brute păstrate). Nicio validare de
-- emitere: ce depinde de valori necunoscute dă „necunoscut” în raport.
CREATE FUNCTION public.fn_ctc_pvla_import_promoveaza(p_cheie uuid, p_rand bigint, p_versiune_citita integer, p_serie_istorica bigint, p_forma_canonica text) RETURNS public.ctc_pvla
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; v_proiect bigint; cfg public.ctc_carte_configuratii%ROWTYPE; r public.ctc_pvla_import_randuri%ROWTYPE; u public.ctc_carte_unitati%ROWTYPE;
        d public.ctc_registru_documente%ROWTYPE; p public.ctc_pvla%ROWTYPE; v jsonb; v_poz text; v_roluri text[]; v_k uuid; v_nt text; v_nc text;
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_pvla_import_randuri q WHERE q.id = p_rand;
  IF p_serie_istorica IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ctc_registru_serii q WHERE q.id = p_serie_istorica AND q.carte_id = v_carte) THEN v_carte := NULL; END IF;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_import_promoveaza
  BEGIN
    IF p_versiune_citita IS NULL OR (p_forma_canonica IS NOT NULL AND NOT (p_forma_canonica = ANY (public.fn_ctc_pvla_registru_lista('forme_canonice')))) THEN
      RAISE EXCEPTION 'ctc: promovarea cere versiunea citită a ancorei; forma canonică (dacă e dată) din listă' USING ERRCODE = '22023';
    END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'import_promoveaza', md5(jsonb_build_array(p_rand, p_versiune_citita, p_serie_istorica, p_forma_canonica)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO p FROM public.ctc_pvla q WHERE q.id = (v_rez ->> 'id')::bigint; RETURN p; END IF;
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    IF NOT public.fn_ctc_pvla_titular(v_proiect, 'ctc') THEN RAISE EXCEPTION 'ctc: promovarea actelor importate e a responsabilului CTC titular (S2b)' USING ERRCODE = '42501'; END IF;
    SELECT q.* INTO cfg FROM public.ctc_carte_configuratii q WHERE q.carte_id = v_carte AND q.stare = 'activa' FOR SHARE;
    IF cfg.id IS NULL THEN RAISE EXCEPTION 'ctc: cartea nu are configurație activă (Schelet carte)' USING ERRCODE = '23514'; END IF;
    SELECT q.* INTO r FROM public.ctc_pvla_import_randuri q WHERE q.id = p_rand FOR UPDATE;
    IF r.stare <> 'confirmat' THEN RAISE EXCEPTION 'ctc: se promovează doar o ancoră confirmată de CTC (ancora e %)', r.stare USING ERRCODE = '23514'; END IF;
    IF r.versiune <> p_versiune_citita THEN RAISE EXCEPTION 'ctc: ancora s-a schimbat între timp (acum v%); reîncarcă', r.versiune USING ERRCODE = '40001'; END IF;
    v := r.valori;
    SELECT q.* INTO u FROM public.ctc_carte_unitati q WHERE q.id = (v ->> 'unitate_id')::bigint AND q.carte_id = v_carte AND q.stare = 'activa' FOR SHARE;
    IF u.id IS NULL THEN RAISE EXCEPTION 'ctc: promovarea cere unitatea rezolvată (unitate activă a cărții) în valorile ancorei' USING ERRCODE = '23514'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.ctc_pvla_faze f WHERE f.profil_versiune_id = cfg.profil_versiune_id AND f.cod = v ->> 'faza_cod' AND f.volum = u.volum) THEN
      RAISE EXCEPTION 'ctc: promovarea cere tipul fazei rezolvat din catalog (volumul unității)' USING ERRCODE = '23514';
    END IF;
    IF v ->> 'lant' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ctc_pvla_lanturi l WHERE l.profil_versiune_id = cfg.profil_versiune_id AND l.lant = v ->> 'lant' AND l.faza_cod = v ->> 'faza_cod' AND l.obiect IS NOT DISTINCT FROM v ->> 'obiect') THEN
      RAISE EXCEPTION 'ctc: lanțul / obiectul din valorile ancorei nu sunt un pas al catalogului pentru faza %', v ->> 'faza_cod' USING ERRCODE = '23514';
    END IF;
    IF v ->> 'subtraversare_id' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ctc_subtraversari x WHERE x.id = (v ->> 'subtraversare_id')::bigint AND x.carte_id = v_carte) THEN
      RAISE EXCEPTION 'ctc: subtraversarea din valorile ancorei nu e a cărții' USING ERRCODE = '23514';
    END IF;
    IF v ->> 'proiectant_participare' IS NOT NULL AND NOT (v ->> 'proiectant_participare' = ANY (public.fn_ctc_pvla_registru_lista('participari'))) THEN
      RAISE EXCEPTION 'ctc: participarea proiectantului din valorile ancorei e în afara listei' USING ERRCODE = '22023';
    END IF;
    v_nt := public.fn_ctc_pvla_reg_text(v ->> 'numar_tiparit'); v_nc := public.fn_ctc_pvla_reg_text(v ->> 'numar_canonic');
    IF v_nt IS NOT NULL THEN
      -- cu număr: seria istorică + forma canonică CONFIRMATE de CTC; numărul trebuie să aibă forma (altfel rămâne în zonă, „necunoscut”)
      IF p_serie_istorica IS NULL OR p_forma_canonica IS NULL OR v_nc IS NULL OR public.fn_ctc_registru_componenta(v_nc, p_forma_canonica) IS NULL THEN
        RAISE EXCEPTION 'ctc: actul are număr: promovarea cere seria istorică și forma canonică confirmate, iar numărul canonic (%) trebuie să aibă forma', coalesce(v_nc, '-') USING ERRCODE = '23514';
      END IF;
    ELSE
      IF p_serie_istorica IS NOT NULL OR v_nc IS NOT NULL THEN RAISE EXCEPTION 'ctc: actul fără număr nu primește serie / număr canonic' USING ERRCODE = '23514'; END IF;
    END IF;
    v_poz := coalesce(public.fn_ctc_pvla_registru_optiuni() -> 'pozitie_pe_volum' ->> u.volum, public.fn_ctc_pvla_registru_optiuni() ->> 'pozitie_implicita');
    v_roluri := CASE WHEN v ->> 'proiectant_participare' = 'a_participat' THEN ARRAY['proiectant'] ELSE NULL END;
    v_k := md5(p_cheie::text || ':' || r.id::text)::uuid;
    d := public.fn_ctc_registru_import_istoric_intern(v_k, p_serie_istorica, v_poz, u.id, NULL, v_nt, v_nc, v_carte, v_roluri);
    INSERT INTO public.ctc_pvla (carte_id, proiect_id, profil_versiune_id, unitate_id, volum, document_id, import_rand_id, origine, profil_validare, faza_cod, lant, obiect, subtraversare_id,
                                 data_inceput, data_sfarsit, localizare, cantitati, teava, planse, dispozitie_santier, proiectant_participare, proiect_nr, texte_act, titlu, concluzie, se_poate_trece_la,
                                 semnatari_fotografie, amprenta, manifest, stare, versiune, creat_de, actualizat_de)
    VALUES (v_carte, v_proiect, cfg.profil_versiune_id, u.id, u.volum, d.id, r.id, 'import_istoric', 'import_istoric', v ->> 'faza_cod', v ->> 'lant', v ->> 'obiect', (v ->> 'subtraversare_id')::bigint,
            (v ->> 'data_inceput')::date, (v ->> 'data_sfarsit')::date, nullif(v -> 'localizare', 'null'::jsonb), coalesce(nullif(v -> 'cantitati', 'null'::jsonb), '{}'::jsonb), nullif(v -> 'teava', 'null'::jsonb),
            CASE WHEN jsonb_typeof(v -> 'planse') = 'array' AND jsonb_array_length(v -> 'planse') BETWEEN 1 AND 5 THEN ARRAY(SELECT jsonb_array_elements_text(v -> 'planse')) END,
            nullif(v -> 'dispozitie_santier', 'null'::jsonb), coalesce(v ->> 'proiectant_participare', 'necunoscut'), public.fn_ctc_pvla_reg_text(v ->> 'proiect_nr'), r.texte_brute,
            public.fn_ctc_pvla_reg_text(r.texte_brute ->> 'faza'), public.fn_ctc_pvla_reg_text(r.texte_brute ->> 'concluzii'), public.fn_ctc_pvla_reg_text(r.texte_brute ->> 'se_poate_trece_la'),
            '{}'::jsonb, md5(jsonb_build_array(r.cheie_semantica, r.texte_brute, r.valori)::text),
            jsonb_build_object('import', true, 'document_id', d.id, 'ancora', r.ancora, 'sursa_id', r.sursa_id, 'texte_act', r.texte_brute, 'valori', r.valori, 'incertitudini', r.incertitudini),
            'tiparita', 1, auth.uid(), auth.uid())
    RETURNING * INTO p;
    UPDATE public.ctc_pvla_import_randuri q SET stare = 'promovat', document_id = d.id, versiune = q.versiune + 1 WHERE q.id = r.id;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', p.id, 'document_id', d.id));
    -- FINAL fn_ctc_pvla_import_promoveaza
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN p;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_import_promoveaza
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_import_promoveaza(uuid, bigint, integer, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_import_promoveaza(uuid, bigint, integer, bigint, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_import_promoveaza(uuid, bigint, integer, bigint, text) IS 'CTC (S4b, §2.10 / §6.2): promovează o ancoră confirmată — documentul import_istoric (serie istorică + forma canonică confirmate sau fără număr, §2.9 a; proiectantul ca rol condiționat, §2.9 c) + rândul PVLA cu conținutul actului așa cum e scris. CTC titular. 20270205a.';

-- reconcilierea sursei (L12): „la SL” = numitorul (nr. crt.) acoperit exact de ancore, fiecare cu stare finală; scan = fiecare pagină clasificată exact o dată,
-- paginile de document legate de ancore promovate (document distinct); o ancoră nelămurită sau o pagină incertă = sursa rămâne incompletă (refuz)
CREATE FUNCTION public.fn_ctc_pvla_import_reconciliaza(p_cheie uuid, p_sursa bigint, p_pagini jsonb) RETURNS public.ctc_pvla_import_surse
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_rez jsonb; v_proiect bigint; s public.ctc_pvla_import_surse%ROWTYPE; v_n integer; v_min integer; v_max integer; v_dist integer;
BEGIN
  SELECT q.carte_id INTO v_carte FROM public.ctc_pvla_import_surse q WHERE q.id = p_sursa;
  PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
  -- >>> ÎNCADRARE fn_ctc_pvla_import_reconciliaza
  BEGIN
    IF p_pagini IS NOT NULL AND (jsonb_typeof(p_pagini) <> 'array' OR length(p_pagini::text) > 200000) THEN RAISE EXCEPTION 'ctc: paginile clasificate = listă' USING ERRCODE = '22023'; END IF;
    v_rez := public.fn_ctc_pvla_reg_intentie(p_cheie, 'import_reconciliaza', md5(jsonb_build_array(p_sursa, p_pagini)::text));
    IF v_rez IS NOT NULL THEN PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true); SELECT q.* INTO s FROM public.ctc_pvla_import_surse q WHERE q.id = p_sursa; RETURN s; END IF;
    SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;
    IF NOT public.fn_ctc_pvla_titular(v_proiect, 'ctc') THEN RAISE EXCEPTION 'ctc: reconcilierea sursei e a responsabilului CTC titular (S2b)' USING ERRCODE = '42501'; END IF;
    SELECT q.* INTO s FROM public.ctc_pvla_import_surse q WHERE q.id = p_sursa FOR UPDATE;
    IF s.stare <> 'incompleta' THEN RAISE EXCEPTION 'ctc: sursa e deja reconciliată' USING ERRCODE = '23514'; END IF;
    PERFORM 1 FROM public.ctc_pvla_import_randuri q WHERE q.sursa_id = s.id ORDER BY q.id FOR SHARE;
    IF EXISTS (SELECT 1 FROM public.ctc_pvla_import_randuri q WHERE q.sursa_id = s.id AND q.stare IN ('citit', 'confirmat')) THEN
      RAISE EXCEPTION 'ctc: sursa are ancore nelămurite (citite / confirmate nepromovate): %', (SELECT string_agg(q.ancora, ', ' ORDER BY q.id) FROM public.ctc_pvla_import_randuri q WHERE q.sursa_id = s.id AND q.stare IN ('citit', 'confirmat')) USING ERRCODE = '23514';
    END IF;
    -- numitorul (L12 / L16): numerele de ordine în forma CANONICĂ (întreg pozitiv, regex ancorat; „01” ≠ „1” ca text, dar același număr) → mulțimea
    -- întregilor distincte = exact 1..numitor (count = numitor, min 1, max numitor, distincte = numitor); un număr lipsă / neconform = NULL = refuz
    IF s.tip = 'la_sl' THEN
      SELECT count(*), min(x.n), max(x.n), count(DISTINCT x.n) INTO v_n, v_min, v_max, v_dist
        FROM public.ctc_pvla_import_randuri q
        CROSS JOIN LATERAL (SELECT CASE WHEN q.valori ->> 'nr_crt' ~ '^[1-9][0-9]{0,8}$' THEN (q.valori ->> 'nr_crt')::integer END AS n) x
       WHERE q.sursa_id = s.id;
      IF v_n <> s.numitor OR v_min IS DISTINCT FROM 1 OR v_max IS DISTINCT FROM s.numitor OR v_dist <> s.numitor THEN
        RAISE EXCEPTION 'ctc: ancorele (%) nu acoperă exact numitorul sursei (% numere de ordine distincte, 1..%)', v_n, coalesce(v_dist, 0), s.numitor USING ERRCODE = '23514';
      END IF;
      IF p_pagini IS NOT NULL THEN RAISE EXCEPTION 'ctc: sursa „la SL” nu se reconciliază pe pagini' USING ERRCODE = '22023'; END IF;
    ELSE
      IF p_pagini IS NULL THEN RAISE EXCEPTION 'ctc: scanul / compilația se reconciliază pe pagini (toate clasificate)' USING ERRCODE = '22023'; END IF;
      SELECT count(*), min(x.n), max(x.n), count(DISTINCT x.n) INTO v_n, v_min, v_max, v_dist
        FROM jsonb_array_elements(p_pagini) pg
        CROSS JOIN LATERAL (SELECT CASE WHEN jsonb_typeof(pg) = 'object' AND pg ->> 'pagina' ~ '^[1-9][0-9]{0,8}$' THEN (pg ->> 'pagina')::integer END AS n) x;
      IF v_n <> s.numitor OR v_min IS DISTINCT FROM 1 OR v_max IS DISTINCT FROM s.numitor OR v_dist <> s.numitor THEN
        RAISE EXCEPTION 'ctc: paginile clasificate (%) nu acoperă exact numitorul sursei (% pagini distincte, 1..%)', v_n, coalesce(v_dist, 0), s.numitor USING ERRCODE = '23514';
      END IF;
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_pagini) pg WHERE pg ->> 'clasificare' IS NULL OR pg ->> 'clasificare' NOT IN ('parte_din_document', 'dublura', 'pagina_fara_pv')
                   OR (pg ->> 'clasificare' IN ('parte_din_document', 'dublura') AND NOT EXISTS (SELECT 1 FROM public.ctc_pvla_import_randuri q WHERE q.sursa_id = s.id AND q.id = (pg ->> 'rand_id')::bigint
                                                                                                        AND q.stare = 'promovat' AND q.document_id = (pg ->> 'document_id')::bigint))) THEN
        RAISE EXCEPTION 'ctc: fiecare pagină = parte_din_document / dublura (cu ancora promovată și documentul ei distinct) sau pagina_fara_pv; o pagină incertă lasă sursa incompletă' USING ERRCODE = '23514';
      END IF;
      -- L12 (§2.10): FIECARE act promovat al sursei are cel puțin o pagină „parte_din_document” cu documentul lui; paginile unui document sunt CONTIGUE
      IF EXISTS (SELECT 1 FROM public.ctc_pvla_import_randuri q WHERE q.sursa_id = s.id AND q.stare = 'promovat'
                   AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_pagini) pg WHERE pg ->> 'clasificare' = 'parte_din_document' AND (pg ->> 'rand_id')::bigint = q.id AND (pg ->> 'document_id')::bigint = q.document_id)) THEN
        RAISE EXCEPTION 'ctc: un act promovat al sursei nu are nicio pagină „parte_din_document”: %', (SELECT string_agg(q.ancora, ', ' ORDER BY q.id) FROM public.ctc_pvla_import_randuri q WHERE q.sursa_id = s.id AND q.stare = 'promovat'
                   AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_pagini) pg WHERE pg ->> 'clasificare' = 'parte_din_document' AND (pg ->> 'rand_id')::bigint = q.id AND (pg ->> 'document_id')::bigint = q.document_id)) USING ERRCODE = '23514';
      END IF;
      IF EXISTS (SELECT 1 FROM (SELECT (pg ->> 'document_id')::bigint AS d, count(*) AS n, max((pg ->> 'pagina')::integer) - min((pg ->> 'pagina')::integer) + 1 AS intins
                                  FROM jsonb_array_elements(p_pagini) pg WHERE pg ->> 'clasificare' = 'parte_din_document' GROUP BY 1) z WHERE z.n <> z.intins) THEN
        RAISE EXCEPTION 'ctc: paginile unui act trebuie să fie contigue (fără pagini străine între ele)' USING ERRCODE = '23514';
      END IF;
    END IF;
    UPDATE public.ctc_pvla_import_surse q SET stare = 'reconciliata', pagini = coalesce(p_pagini, '[]'::jsonb) WHERE q.id = s.id RETURNING * INTO s;
    PERFORM public.fn_ctc_pvla_reg_rezultat(p_cheie, v_carte, jsonb_build_object('id', s.id));
    -- FINAL fn_ctc_pvla_import_reconciliaza
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RETURN s;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, true);
    RAISE;
  END;
  -- <<< ÎNCADRARE fn_ctc_pvla_import_reconciliaza
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_pvla_import_reconciliaza(uuid, bigint, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_import_reconciliaza(uuid, bigint, jsonb) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_pvla_import_reconciliaza(uuid, bigint, jsonb) IS 'CTC (S4b, §2.10 L12): reconciliază o sursă de import — toate ancorele cu stare finală, numitorul acoperit exact („la SL”: nr. crt.; scan: fiecare pagină clasificată o dată, paginile de document legate de ancore promovate). CTC titular. 20270205a.';

-- ─── 10. Postcondiții ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_n integer; v_alt text; v_rau text;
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
                                     'fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza',
                                     'fn_ctc_checklist_completeaza'];
  -- funcțiile NOI ale migrării (în afara celor 6 S0b înlocuite pe loc): 4 interne S0b + 2 ale seriei + S4b
  v_noi constant text[] := ARRAY['fn_ctc_registru_emite_intern', 'fn_ctc_registru_tipareste_intern', 'fn_ctc_registru_versiune_noua_intern', 'fn_ctc_registru_import_istoric_intern',
                                 'fn_ctc_registru_componenta', 'fn_ctc_registru_numar_afisat',
                                 'fn_ctc_pvla_registru_optiuni', 'fn_ctc_pvla_registru_lista', 'fn_ctc_pvla_reg_garda', 'fn_ctc_pvla_reg_intentie_garda', 'fn_ctc_pvla_reg_refuz_stergere',
                                 'fn_ctc_pvla_serie_continuare_garda', 'fn_ctc_pvla_reg_acces', 'fn_ctc_pvla_reg_intentie', 'fn_ctc_pvla_reg_rezultat', 'fn_ctc_pvla_reg_text',
                                 'fn_ctc_pvla_reg_km', 'fn_ctc_pvla_reg_reda', 'fn_ctc_pvla_reg_interpretare_valida', 'fn_ctc_pvla_reg_valideaza', 'fn_ctc_pvla_reg_campuri', 'fn_ctc_pvla_reg_tipareste_intern',
                                 'fn_ctc_pvla_ciorna_salveaza', 'fn_ctc_pvla_ciorna_abandoneaza', 'fn_ctc_pvla_verifica', 'fn_ctc_pvla_tipareste', 'fn_ctc_pvla_pachet_creeaza',
                                 'fn_ctc_pvla_pachet_membru', 'fn_ctc_pvla_pachet_tipareste', 'fn_ctc_pvla_pachet_abandoneaza', 'fn_ctc_pvla_corectura_deschide',
                                 'fn_ctc_pvla_interpretare_confirma', 'fn_ctc_pvla_anexa_leaga', 'fn_ctc_pvla_anexa_retrage', 'fn_ctc_pvla_semnatar_extern_adauga',
                                 'fn_ctc_pvla_semnatar_extern_retrage', 'fn_ctc_pvla_bifa_externa_asociaza', 'fn_ctc_pvla_sablon_propune', 'fn_ctc_pvla_sablon_decide',
                                 'fn_ctc_pvla_artefact_inregistreaza', 'fn_ctc_pvla_serie_pornire', 'fn_ctc_pvla_import_sursa', 'fn_ctc_pvla_import_rand',
                                 'fn_ctc_pvla_import_decide', 'fn_ctc_pvla_import_promoveaza', 'fn_ctc_pvla_import_reconciliaza'];
  v_inlocuite constant text[] := ARRAY['fn_ctc_registru_optiuni', 'fn_ctc_registru_serie_garda', 'fn_ctc_registru_emite', 'fn_ctc_registru_tipareste', 'fn_ctc_registru_versiune_noua', 'fn_ctc_registru_import_istoric'];
  -- ce pot chema funcțiile noi / înlocuite, în afara lor însele și a auth.uid()
  v_permise constant text[] := ARRAY['fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_carte_citire', 'fn_executie_proiect_permis', 'fn_sud_drept', '_hr_azi', 'fn_ctc_config_optiuni',
                                     'fn_ctc_registru_intentie', 'fn_ctc_registru_aloca', 'fn_ctc_registru_cheie_serie', 'fn_ctc_registru_tranzitie_permisa',
                                     'fn_ctc_pvla_optiuni', 'fn_ctc_pvla_lista', 'fn_ctc_pvla_titular', 'fn_ctc_pvla_lant_subtraversare', 'fn_ctc_titulari_interne',
                                     'fn_ctc_registru_optiuni', 'fn_ctc_registru_serie_garda', 'fn_ctc_registru_emite', 'fn_ctc_registru_tipareste', 'fn_ctc_registru_versiune_noua', 'fn_ctc_registru_import_istoric'];
  v_tabele constant text[] := ARRAY['ctc_pvla_registru_intentii', 'ctc_registru_serii_continuare', 'ctc_carte_semnatari_externi', 'ctc_pvla_sabloane', 'ctc_pvla_pachete', 'ctc_pvla_import_surse',
                                    'ctc_pvla_import_randuri', 'ctc_pvla', 'ctc_pvla_suduri', 'ctc_pvla_interpretari', 'ctc_pvla_anexe', 'ctc_pvla_bife_externe', 'ctc_pvla_artefacte'];
  -- trigger-ele S4b pe tabelele noi, EXACT (tabel | nume | funcție | tgtype; 23 = BEFORE INSERT OR UPDATE ROW, 11 = BEFORE DELETE ROW, 34 = BEFORE TRUNCATE STATEMENT), ordonate după nume (C)
  v_triggere constant text := 'ctc_pvla_anexe|trg_ctc_pvla_reg_anexe_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_anexe|trg_ctc_pvla_reg_anexe_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_anexe|trg_ctc_pvla_reg_anexe_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla_artefacte|trg_ctc_pvla_reg_artefacte_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_artefacte|trg_ctc_pvla_reg_artefacte_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_artefacte|trg_ctc_pvla_reg_artefacte_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla_bife_externe|trg_ctc_pvla_reg_bife_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_bife_externe|trg_ctc_pvla_reg_bife_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_bife_externe|trg_ctc_pvla_reg_bife_garda|fn_ctc_pvla_reg_garda|23,ctc_registru_serii_continuare|trg_ctc_pvla_reg_continuare_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_registru_serii_continuare|trg_ctc_pvla_reg_continuare_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_registru_serii_continuare|trg_ctc_pvla_reg_continuare_garda|fn_ctc_pvla_reg_garda|23,ctc_carte_semnatari_externi|trg_ctc_pvla_reg_externi_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_carte_semnatari_externi|trg_ctc_pvla_reg_externi_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_carte_semnatari_externi|trg_ctc_pvla_reg_externi_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla_import_randuri|trg_ctc_pvla_reg_import_randuri_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_import_randuri|trg_ctc_pvla_reg_import_randuri_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_import_randuri|trg_ctc_pvla_reg_import_randuri_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla_import_surse|trg_ctc_pvla_reg_import_surse_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_import_surse|trg_ctc_pvla_reg_import_surse_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_import_surse|trg_ctc_pvla_reg_import_surse_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla_registru_intentii|trg_ctc_pvla_reg_intentii_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_registru_intentii|trg_ctc_pvla_reg_intentii_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_registru_intentii|trg_ctc_pvla_reg_intentii_garda|fn_ctc_pvla_reg_intentie_garda|23,ctc_pvla_interpretari|trg_ctc_pvla_reg_interpretari_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_interpretari|trg_ctc_pvla_reg_interpretari_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_interpretari|trg_ctc_pvla_reg_interpretari_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla_pachete|trg_ctc_pvla_reg_pachete_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_pachete|trg_ctc_pvla_reg_pachete_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_pachete|trg_ctc_pvla_reg_pachete_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla|trg_ctc_pvla_reg_pvla_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla|trg_ctc_pvla_reg_pvla_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla|trg_ctc_pvla_reg_pvla_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla_sabloane|trg_ctc_pvla_reg_sabloane_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_sabloane|trg_ctc_pvla_reg_sabloane_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_sabloane|trg_ctc_pvla_reg_sabloane_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla_suduri|trg_ctc_pvla_reg_suduri_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_suduri|trg_ctc_pvla_reg_suduri_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_suduri|trg_ctc_pvla_reg_suduri_garda|fn_ctc_pvla_reg_garda|23';
BEGIN
  -- funcțiile noi + înlocuite: limbaj / definer / volatil / strict / leakproof / search_path / proprietar / drepturi EXACTE
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_ctc_registru_optiuni()', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_serie_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_registru_emite(uuid, bigint, text, bigint, bigint, text[], boolean)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_tipareste(uuid, bigint)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_versiune_noua(uuid, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_import_istoric(uuid, bigint, text, bigint, bigint, text, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_emite_intern(uuid, bigint, text, bigint, bigint, text[], boolean)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_registru_tipareste_intern(uuid, bigint)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_registru_versiune_noua_intern(uuid, bigint, text, text[])', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_registru_import_istoric_intern(uuid, bigint, text, bigint, bigint, text, text, bigint, text[])', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_registru_componenta(text, text)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_numar_afisat(bigint, integer)', 'sql', false, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_registru_optiuni()', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_registru_lista(text)', 'sql', false, 'i', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_reg_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_reg_intentie_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_reg_refuz_stergere()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_serie_continuare_garda()', 'plpgsql', false, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_reg_acces(bigint, boolean)', 'plpgsql', true, 's', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_reg_intentie(uuid, text, text)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_reg_rezultat(uuid, bigint, jsonb)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_reg_text(text)', 'sql', false, 'i', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_reg_km(numeric)', 'sql', false, 'i', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_reg_reda(text, jsonb)', 'plpgsql', false, 'i', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_reg_valideaza(bigint)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_reg_interpretare_valida(bigint, text, jsonb)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_reg_campuri(bigint, text, jsonb)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_reg_tipareste_intern(uuid, bigint)', 'plpgsql', true, 'v', 'postgres:EXECUTE'),
      ('public.fn_ctc_pvla_ciorna_salveaza(uuid, bigint, bigint, integer, jsonb)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_ciorna_abandoneaza(uuid, bigint, integer, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_verifica(uuid, bigint, integer)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_tipareste(uuid, bigint)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_pachet_creeaza(uuid, bigint, bigint, date, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_pachet_membru(uuid, bigint, integer, bigint)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_pachet_tipareste(uuid, bigint)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_pachet_abandoneaza(uuid, bigint, integer, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_corectura_deschide(uuid, bigint, text, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_interpretare_confirma(uuid, bigint, text, jsonb, text, text, text, integer)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_anexa_leaga(uuid, bigint, bigint, text, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_anexa_retrage(uuid, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_semnatar_extern_adauga(uuid, bigint, text, text, text, date, date, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_semnatar_extern_retrage(uuid, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_bifa_externa_asociaza(uuid, bigint, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_sablon_propune(uuid, bigint, text, text, boolean, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_sablon_decide(uuid, bigint, text, text, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_artefact_inregistreaza(uuid, bigint, bigint, text, text, text, bigint, text, jsonb)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_serie_pornire(uuid, bigint, text, bigint, integer, text, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_import_sursa(uuid, bigint, text, text, text, integer)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_import_rand(uuid, bigint, text, jsonb, jsonb, jsonb)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_import_decide(uuid, bigint, integer, text, text, bigint, uuid)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_import_promoveaza(uuid, bigint, integer, bigint, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_pvla_import_reconciliaza(uuid, bigint, jsonb)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE')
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
      RAISE EXCEPTION '20270205a: postconditie: functia % (limbaj / definer / volatil / strict / leakproof / search_path / owner / drepturi exacte)', r.fn;
    END IF;
  END LOOP;
  -- inventarul fn_ctc_%: cele 122 de dinainte (după 20270206a) + EXACT cele noi, câte una
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ctc\_%' AND p.proname <> ALL (v_straine);
  IF v_n <> cardinality(v_noi) OR EXISTS (SELECT 1 FROM unnest(v_noi || v_inlocuite) x WHERE (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = x) <> 1) THEN
    RAISE EXCEPTION '20270205a: postconditie: % functii fn_ctc_ noi (asteptat exact cele %, cate una)', v_n, cardinality(v_noi);
  END IF;
  -- (d) ambalajele cheamă funcțiile interne; funcțiile interne nu sunt executabile de clienți
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['emite', 'tipareste', 'versiune_noua', 'import_istoric']) x
              WHERE NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_ctc_registru_' || x
                                  AND p.prosrc LIKE '%public.fn_ctc_registru_' || x || '_intern(%' AND p.prosrc LIKE '%pozitii_ruta_s4%')) THEN
    RAISE EXCEPTION '20270205a: postconditie: ambalajele S0b nu cheama functiile interne / nu verifica ruta S4';
  END IF;
  IF public.fn_ctc_registru_optiuni() -> 'pozitii_ruta_s4' IS DISTINCT FROM jsonb_build_array('p2_pvla', 'c_pvla')
     OR (SELECT array_agg(k ORDER BY k COLLATE "C") FROM jsonb_object_keys(public.fn_ctc_registru_optiuni()) k)
        IS DISTINCT FROM ARRAY['operatii', 'origini', 'politici_cu_serie', 'politici_emitere', 'pozitii_ruta_s4', 'pozitii_tip', 'roluri', 'stari', 'surse_document', 'tipuri_dezactivate', 'tranzitii'] THEN
    RAISE EXCEPTION '20270205a: postconditie: fn_ctc_registru_optiuni = listele 20270123a + pozitii_ruta_s4 = {p2_pvla, c_pvla}';
  END IF;
  -- funcțiile noi / înlocuite cheamă (în afara pg_catalog) DOAR auth.uid(), funcțiile noi și cele permise (după nume); nimic dinamic; nimic fn_izo_ / sud_
  SELECT string_agg(DISTINCT p2.oid::regprocedure::text, ', ') INTO v_alt
    FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc, '([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[(]', 'g') w
    JOIN pg_proc p2 ON lower(p2.proname) = lower(w[1]) AND p2.oid <> p.oid
   WHERE p.pronamespace = 'public'::regnamespace AND (p.proname = ANY (v_noi) OR p.proname = ANY (v_inlocuite))
     AND p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
     AND p2.oid IS DISTINCT FROM to_regprocedure('auth.uid()')
     AND NOT (p2.pronamespace = 'public'::regnamespace AND (p2.proname = ANY (v_noi) OR p2.proname = ANY (v_permise)));
  IF v_alt IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname = ANY (v_noi) OR p.proname = ANY (v_inlocuite))
                  AND (regexp_replace(p.prosrc, '''execute''', '', 'gi') ~* '[[:<:]]execute[[:>:]]' OR p.prosrc ~* 'fn_izo_|[[:<:]]sud_')) THEN
    RAISE EXCEPTION '20270205a: postconditie: functiile noi cheama in afara auth.uid(), a functiilor noi si a celor permise: %', coalesce(v_alt, 'cod dinamic sau nume din Izometrie / NDT');
  END IF;
  -- tabelele noi: RLS activ, fără FORCE, proprietar postgres, drepturile EXACTE (authenticated doar SELECT), fără drepturi pe coloane, o politică exactă
  FOR r IN SELECT * FROM (VALUES
      ('ctc_pvla_registru_intentii', '((creat_de = auth.uid()) AND fn_ctc_drept(false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_registru_serii_continuare', 'fn_ctc_carte_citire(carte_id)'), ('ctc_carte_semnatari_externi', 'fn_ctc_carte_citire(carte_id)'),
      ('ctc_pvla_sabloane', 'fn_ctc_carte_citire(carte_id)'), ('ctc_pvla_pachete', 'fn_ctc_carte_citire(carte_id)'), ('ctc_pvla_import_surse', 'fn_ctc_carte_citire(carte_id)'),
      ('ctc_pvla_import_randuri', 'fn_ctc_carte_citire(carte_id)'), ('ctc_pvla', 'fn_ctc_carte_citire(carte_id)'), ('ctc_pvla_suduri', 'fn_ctc_carte_citire(carte_id)'),
      ('ctc_pvla_interpretari', 'fn_ctc_carte_citire(carte_id)'), ('ctc_pvla_anexe', 'fn_ctc_carte_citire(carte_id)'), ('ctc_pvla_bife_externe', 'fn_ctc_carte_citire(carte_id)'),
      ('ctc_pvla_artefacte', 'fn_ctc_carte_citire(carte_id)')) v(t, pol) LOOP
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
      RAISE EXCEPTION '20270205a: postconditie: tabelul % (RLS / proprietar / drepturi exacte / politica)', r.t;
    END IF;
  END LOOP;
  -- trigger-ele: 1 gardă pe cheia de intenție + 12 gărzi + 26 de refuz pe tabelele noi (39, active, EXACTE: funcția, tipul, fără WHEN / argumente);
  -- pe ctc_registru_documente EXACT unul nou (coliziunea seriei continuate). Aceeași regulă în revenire (L15).
  IF (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgenabled::text = 'O' AND tg.tgname LIKE 'trg\_ctc\_pvla\_reg\_%'
        AND tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))) <> 39
     OR (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))) <> 39
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))
                 AND NOT (tg.tgqual IS NULL AND tg.tgnargs = 0
                          AND ((tg.tgname LIKE '%\_garda' AND tg.tgtype = 23
                                AND tg.tgfoid = CASE WHEN tg.tgrelid = 'public.ctc_pvla_registru_intentii'::regclass THEN 'public.fn_ctc_pvla_reg_intentie_garda()'::regprocedure ELSE 'public.fn_ctc_pvla_reg_garda()'::regprocedure END)
                            OR (tg.tgname LIKE '%\_fara\_stergere' AND tg.tgtype = 11 AND tg.tgfoid = 'public.fn_ctc_pvla_reg_refuz_stergere()'::regprocedure)
                            OR (tg.tgname LIKE '%\_fara\_truncate' AND tg.tgtype = 34 AND tg.tgfoid = 'public.fn_ctc_pvla_reg_refuz_stergere()'::regprocedure))))
     OR (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid = 'public.ctc_registru_documente'::regclass) <> 4
     OR NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_registru_documente'::regclass AND tg.tgname = 'trg_ctc_pvla_serie_continuare_garda'
                      AND tg.tgfoid = 'public.fn_ctc_pvla_serie_continuare_garda()'::regprocedure AND tg.tgenabled::text = 'O' AND tg.tgtype = 23 AND tg.tgqual IS NULL AND tg.tgnargs = 0)
     OR (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid = 'public.ctc_registru_serii'::regclass) <> 3
     -- mulțimea EXACTĂ (tabel | nume | funcție | tip), nu doar numărul și forma după sufix (L15); aceeași constantă în revenire
     OR (SELECT string_agg(tg.tgrelid::regclass::text || '|' || tg.tgname::text || '|' || tg.tgfoid::regproc::text || '|' || tg.tgtype, ',' ORDER BY tg.tgname::text COLLATE "C")
           FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t)))
        IS DISTINCT FROM v_triggere THEN
    RAISE EXCEPTION '20270205a: postconditie: trigger-ele S4b (asteptat exact cele 39 pe tabelele noi, 1 nou pe ctc_registru_documente, niciunul nou pe ctc_registru_serii)';
  END IF;
  -- CHECK-ul formei (a): definiția nouă; datele S0b neatinse; tabelele S4b goale
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ctc_registru_documente'::regclass AND k.conname = 'ctc_registru_documente_forma_ck' AND k.contype = 'c'
                   AND pg_get_constraintdef(k.oid) LIKE '%(serie_id IS NULL) AND (numar_tiparit IS NULL) AND (numar_canonic IS NULL)%') THEN
    RAISE EXCEPTION '20270205a: postconditie: CHECK-ul formei nu accepta importul istoric fara numar';
  END IF;
  IF (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(d)::text, '|' ORDER BY d.id), '')) FROM public.ctc_registru_documente d)
     || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(s)::text, '|' ORDER BY s.id), '')) FROM public.ctc_registru_serii s)
     || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(z)::text, '|' ORDER BY z.id), '')) FROM public.ctc_registru_semnaturi z)
     IS DISTINCT FROM current_setting('gazpet.s4b_s0b') THEN
    RAISE EXCEPTION '20270205a: postconditie: documentele / seriile / bifele registrului s-au schimbat';
  END IF;
  IF (SELECT count(*) FROM public.ctc_pvla) + (SELECT count(*) FROM public.ctc_pvla_pachete) + (SELECT count(*) FROM public.ctc_pvla_registru_intentii) + (SELECT count(*) FROM public.ctc_registru_serii_continuare)
     + (SELECT count(*) FROM public.ctc_carte_semnatari_externi) + (SELECT count(*) FROM public.ctc_pvla_sabloane) + (SELECT count(*) FROM public.ctc_pvla_import_surse)
     + (SELECT count(*) FROM public.ctc_pvla_import_randuri) + (SELECT count(*) FROM public.ctc_pvla_suduri) + (SELECT count(*) FROM public.ctc_pvla_interpretari)
     + (SELECT count(*) FROM public.ctc_pvla_anexe) + (SELECT count(*) FROM public.ctc_pvla_bife_externe) + (SELECT count(*) FROM public.ctc_pvla_artefacte) <> 0 THEN
    RAISE EXCEPTION '20270205a: postconditie: tabelele S4b nu sunt goale';
  END IF;
  -- listele și uneltele pe cazuri (valorile din contract, scrise de mână)
  IF public.fn_ctc_registru_componenta('721A', 'cifre_A') IS DISTINCT FROM 721 OR public.fn_ctc_registru_componenta('0721A', 'cifre_A') IS NOT NULL
     OR public.fn_ctc_registru_componenta('721', 'cifre_A') IS NOT NULL OR public.fn_ctc_registru_componenta('721B', 'cifre_A') IS NOT NULL
     OR public.fn_ctc_registru_componenta('721A', 'altceva') IS NOT NULL OR public.fn_ctc_registru_componenta(NULL, 'cifre_A') IS NOT NULL
     OR public.fn_ctc_registru_componenta('99999999999A', 'cifre_A') IS NOT NULL
     OR public.fn_ctc_pvla_reg_km(31180) IS DISTINCT FROM 'km31+180' OR public.fn_ctc_pvla_reg_km(5) IS DISTINCT FROM 'km0+005' OR public.fn_ctc_pvla_reg_km(12000) IS DISTINCT FROM 'km12+000'
     OR public.fn_ctc_pvla_reg_km(1234.5) IS DISTINCT FROM 'km1+234.5'
     OR public.fn_ctc_pvla_reg_reda('L = {L_m} m – TRONSON {tronson}', '{"L_m": 812, "tronson": "T7"}') IS DISTINCT FROM 'L = 812 m – TRONSON T7'
     OR public.fn_ctc_pvla_reg_text('  a  ') IS DISTINCT FROM 'a' OR public.fn_ctc_pvla_reg_text('   ') IS NOT NULL
     OR public.fn_ctc_pvla_registru_lista('operatii') IS DISTINCT FROM ARRAY['ciorna_salveaza', 'ciorna_abandoneaza', 'verifica', 'tipareste', 'pachet_creeaza', 'pachet_membru', 'pachet_tipareste',
          'pachet_abandoneaza', 'corectura_deschide', 'interpretare_confirma', 'anexa_leaga', 'anexa_retrage', 'semnatar_extern_adauga', 'semnatar_extern_retrage', 'bifa_externa_asociaza',
          'sablon_propune', 'sablon_decide', 'artefact_inregistreaza', 'serie_pornire', 'import_sursa', 'import_rand', 'import_decide', 'import_promoveaza', 'import_reconciliaza']
     OR NOT (to_jsonb(public.fn_ctc_pvla_lista('roluri_baza') || ARRAY['proiectant']) <@ (public.fn_ctc_registru_optiuni() -> 'roluri')) THEN
    RAISE EXCEPTION '20270205a: postconditie: listele / uneltele S4b pe cazuri';
  END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (docs/izometrie/PORTI_REGULA.md; nimic izo_ nu s-a schimbat, deci ies identice)
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270205a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270205a_ctc_pvla_registru:' || txid_current() THEN
    RAISE EXCEPTION '20270205a: garda final invalida';
  END IF;
  RAISE NOTICE '20270205a: sfarsit la % ms de la BEGIN, % ms de la blocarea tintelor', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
