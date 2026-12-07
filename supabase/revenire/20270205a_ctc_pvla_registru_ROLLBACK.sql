-- Revenire 20270205a_ctc_pvla_registru. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Scoate TOT ce a creat 20270205a (tabelele S4b, funcțiile fn_ctc_pvla_* S4b, funcțiile interne S0b, trigger-ul coliziunii seriei, uneltele seriei) și repune
--   EXACT starea de dinainte: corpurile 20270123a (fn_ctc_registru_optiuni, fn_ctc_registru_serie_garda) și 20270130b (fn_ctc_registru_emite / _tipareste /
--   _versiune_noua / _import_istoric) VERBATIM (CREATE OR REPLACE: aceeași semnătură, același proprietar, aceleași drepturi și comentarii) și CHECK-ul formei
--   documentelor din 20270123a. Nu atinge date S0a / S0b / S4a / S6.
-- Refuz pe date (L14), nimic schimbat: orice rând în tabelele S4b (PV-uri, pachete, semnatari externi, șabloane, interpretări, anexe, asocieri, artefacte, zona de
--   import, pornirea seriei, chei) — munca CTC; scoaterea lor e o decizie separată. Un document import_istoric FĂRĂ serie (forma permisă doar de S4b) = refuz
--   (CHECK-ul vechi l-ar respinge).
-- Starea EXACTĂ a migrării e verificată sub lock: detaliul funcțiilor livrate (blocul DETALII, generat de proba PGlite), tabelele noi (RLS, drepturi, politici,
--   trigger-e), că nimic din afara S4b nu depinde de ele; altă stare = refuz cu câmpul care diferă.
-- IZO_PORTI: RITUALUL porților (ca migrarea, ca S9a): revenirea scoate funcții DEFINER care citeau izo_suduri → garda PRE, cele 5 ștampile calculate + garda POST.
--   Nimic izo_* / executie_* schimbat.
-- ORDINEA: întâi UI-ul (PR-ul de ecran S4b revenit: fila „PVLA” scoasă), apoi această revenire; 20270206a / 20270204b / 20270201a / 20270131a se pot reveni
--   DOAR după (revenirile 20270206a / 20270204b cer lista lor exactă de funcții fn_ctc_, fără cele 46 ale S4b).
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270205a_ctc_pvla_registru_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270205120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe tabelele S4b + ctc_registru_documente + ctc_registru_serii, SHARE ROW EXCLUSIVE NOWAIT pe țintele FK-urilor, ÎNAINTEA
--   verificărilor de date; ocupat = 55P03 imediat, nimic schimbat. Probe: scripts/pglite/test_ctc_pvla_registru_local.mjs. Fișierul e GENERAT: scripts/pglite/genereaza_20270205a.cjs.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270205a_ctc_pvla_registru_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270205a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270205a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270205a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270205a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270205a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  -- IZO PRE (docs/izometrie/PORTI_REGULA.md): porțile verzi înaintea primei schimbări
  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN RAISE EXCEPTION '20270205a revenire: portile Izometrie (fn_izo_porti_lipsa) lipsesc'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270205a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
  IF to_regclass('public.ctc_pvla') IS NULL OR to_regclass('public.ctc_pvla_pachete') IS NULL OR to_regclass('public.ctc_registru_serii_continuare') IS NULL
     OR to_regprocedure('public.fn_ctc_registru_emite_intern(uuid, bigint, text, bigint, bigint, text[], boolean)') IS NULL THEN
    RAISE EXCEPTION '20270205a revenire: migrarea 20270205a nu e aplicata (lipsesc tabelele / functiile S4b); nimic schimbat';
  END IF;
END $pre$;

LOCK TABLE public.ctc_pvla_suduri, public.ctc_pvla_interpretari, public.ctc_pvla_anexe, public.ctc_pvla_bife_externe, public.ctc_pvla_artefacte, public.ctc_pvla, public.ctc_pvla_import_randuri, public.ctc_pvla_import_surse, public.ctc_pvla_pachete, public.ctc_pvla_sabloane, public.ctc_carte_semnatari_externi, public.ctc_registru_serii_continuare, public.ctc_pvla_registru_intentii, public.ctc_registru_documente, public.ctc_registru_serii IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.ctc_carti, public.ctc_carte_unitati, public.ctc_subtraversari, public.ctc_documente_carte, public.ctc_registru_semnaturi, public.ctc_pvla_faze, public.ctc_pvla_lanturi, public.ctc_pvla_texte, public.ctc_pvla_reguli, public.ctc_profil_versiuni IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE r record; v_are jsonb; v_rau text; v_n bigint;
  v_tabele constant text[] := ARRAY['ctc_pvla_registru_intentii', 'ctc_registru_serii_continuare', 'ctc_carte_semnatari_externi', 'ctc_pvla_sabloane', 'ctc_pvla_pachete', 'ctc_pvla_import_surse',
                                    'ctc_pvla_import_randuri', 'ctc_pvla', 'ctc_pvla_suduri', 'ctc_pvla_interpretari', 'ctc_pvla_anexe', 'ctc_pvla_bife_externe', 'ctc_pvla_artefacte'];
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
BEGIN
  -- date (L14): munca CTC din tabelele S4b nu se pierde în tăcere
  SELECT (SELECT count(*) FROM public.ctc_pvla) + (SELECT count(*) FROM public.ctc_pvla_pachete) + (SELECT count(*) FROM public.ctc_pvla_registru_intentii)
       + (SELECT count(*) FROM public.ctc_registru_serii_continuare) + (SELECT count(*) FROM public.ctc_carte_semnatari_externi) + (SELECT count(*) FROM public.ctc_pvla_sabloane)
       + (SELECT count(*) FROM public.ctc_pvla_import_surse) + (SELECT count(*) FROM public.ctc_pvla_import_randuri) + (SELECT count(*) FROM public.ctc_pvla_suduri)
       + (SELECT count(*) FROM public.ctc_pvla_interpretari) + (SELECT count(*) FROM public.ctc_pvla_anexe) + (SELECT count(*) FROM public.ctc_pvla_bife_externe)
       + (SELECT count(*) FROM public.ctc_pvla_artefacte) INTO v_n;
  IF v_n > 0 THEN
    RAISE EXCEPTION '20270205a revenire: tabelele S4b au % randuri (PV-uri / pachete / semnatari / sabloane / import / chei); scoaterea lor e o decizie separata; nimic schimbat', v_n;
  END IF;
  IF EXISTS (SELECT 1 FROM public.ctc_registru_documente d WHERE d.origine = 'import_istoric' AND d.serie_id IS NULL) THEN
    RAISE EXCEPTION '20270205a revenire: exista documente import_istoric fara serie (forma S4b); CHECK-ul 20270123a le-ar respinge; nimic schimbat';
  END IF;
  -- detaliul livrat al funcțiilor noi + al celor 6 înlocuite, câmp cu câmp; o singură supraîncărcare fiecare
  FOR r IN SELECT * FROM (VALUES
      -- >>> DETALII 20270205a (generate de scripts/pglite/test_ctc_pvla_registru_local.mjs --scrie-detalii; corp_md5 = textul migrării)
      ('fn_ctc_pvla_anexa_leaga(uuid,bigint,bigint,text,text)', 'fn_ctc_pvla_anexa_leaga', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_anexe', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '13c6c2f4100ec4b309db26b8b3de7dee')),
      ('fn_ctc_pvla_anexa_retrage(uuid,bigint,text)', 'fn_ctc_pvla_anexa_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_anexe', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '0da2f7f0f2ca202b0203377ff7706b44')),
      ('fn_ctc_pvla_artefact_inregistreaza(uuid,bigint,bigint,text,text,text,bigint,text,jsonb)', 'fn_ctc_pvla_artefact_inregistreaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_artefacte', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '809126847909d593deda90b8f2be07fb')),
      ('fn_ctc_pvla_bifa_externa_asociaza(uuid,bigint,bigint,text)', 'fn_ctc_pvla_bifa_externa_asociaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_bife_externe', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '3790eea5db5b17961e29a6cae1443b67')),
      ('fn_ctc_pvla_ciorna_abandoneaza(uuid,bigint,integer,text)', 'fn_ctc_pvla_ciorna_abandoneaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd44169fa9fbfa4527788be209ea4c67f')),
      ('fn_ctc_pvla_ciorna_salveaza(uuid,bigint,bigint,integer,jsonb)', 'fn_ctc_pvla_ciorna_salveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '5eec46c05eb00c84521cca9f0f8921cc')),
      ('fn_ctc_pvla_corectura_deschide(uuid,bigint,text,text)', 'fn_ctc_pvla_corectura_deschide', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd11088835454875fdfe10429fc05fb01')),
      ('fn_ctc_pvla_import_decide(uuid,bigint,integer,text,text,bigint,uuid)', 'fn_ctc_pvla_import_decide', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_import_randuri', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '86adefbf182af9f96e700e6e7cfdee2a')),
      ('fn_ctc_pvla_import_promoveaza(uuid,bigint,integer,bigint,text)', 'fn_ctc_pvla_import_promoveaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'c56b6664a3bb125e5b05380fc67ba656')),
      ('fn_ctc_pvla_import_rand(uuid,bigint,text,jsonb,jsonb,jsonb)', 'fn_ctc_pvla_import_rand', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_import_randuri', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '003ca9db5203c634db8279a2e5793e01')),
      ('fn_ctc_pvla_import_reconciliaza(uuid,bigint,jsonb)', 'fn_ctc_pvla_import_reconciliaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_import_surse', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '371953c46bb35f61c7f0f2fefc97d4b3')),
      ('fn_ctc_pvla_import_sursa(uuid,bigint,text,text,text,integer)', 'fn_ctc_pvla_import_sursa', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_import_surse', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '3e8a251b438fa5c650ff65ee0b5b515f')),
      ('fn_ctc_pvla_interpretare_confirma(uuid,bigint,text,jsonb,text,text,text,integer)', 'fn_ctc_pvla_interpretare_confirma', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_interpretari', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '5e968bef84d14ed3bbfac66ba58ba1dd')),
      ('fn_ctc_pvla_pachet_abandoneaza(uuid,bigint,integer,text)', 'fn_ctc_pvla_pachet_abandoneaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_pachete', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '50773ed0846871836bb5201ff489dc71')),
      ('fn_ctc_pvla_pachet_creeaza(uuid,bigint,bigint,date,text)', 'fn_ctc_pvla_pachet_creeaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_pachete', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'f507c15eb8104b8fcc9a50bbf4805210')),
      ('fn_ctc_pvla_pachet_membru(uuid,bigint,integer,bigint)', 'fn_ctc_pvla_pachet_membru', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '2f19aec6054573c9c2fde205ef1dffd2')),
      ('fn_ctc_pvla_pachet_tipareste(uuid,bigint)', 'fn_ctc_pvla_pachet_tipareste', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '4878e494d1c2532d683ccd338a03bbb3')),
      ('fn_ctc_pvla_reg_acces(bigint,boolean)', 'fn_ctc_pvla_reg_acces', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'void', 'acl', 'postgres:EXECUTE', 'corp_md5', '4583ec619ccb0f669db9e052717e3e82')),
      ('fn_ctc_pvla_reg_campuri(bigint,text,jsonb)', 'fn_ctc_pvla_reg_campuri', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'postgres:EXECUTE', 'corp_md5', 'ef69ab22c60be68d7eb4b624e2e5163d')),
      ('fn_ctc_pvla_reg_garda()', 'fn_ctc_pvla_reg_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'ab3522dde481effda61b119a8d663e84')),
      ('fn_ctc_pvla_reg_intentie(uuid,text,text)', 'fn_ctc_pvla_reg_intentie', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'postgres:EXECUTE', 'corp_md5', '737fcb0ebc3abd753d18cd7dc84a9b33')),
      ('fn_ctc_pvla_reg_intentie_garda()', 'fn_ctc_pvla_reg_intentie_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'b8936413992f05c29ff9ff62a3a57f16')),
      ('fn_ctc_pvla_reg_interpretare_valida(bigint,text,jsonb)', 'fn_ctc_pvla_reg_interpretare_valida', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'void', 'acl', 'postgres:EXECUTE', 'corp_md5', '8fe1e6404578dee05fc09e9206332f99')),
      ('fn_ctc_pvla_reg_km(numeric)', 'fn_ctc_pvla_reg_km', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text', 'acl', 'postgres:EXECUTE', 'corp_md5', 'de4a8e559464965050bd608d71a43136')),
      ('fn_ctc_pvla_reg_reda(text,jsonb)', 'fn_ctc_pvla_reg_reda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text', 'acl', 'postgres:EXECUTE', 'corp_md5', 'b546904642b350d2d8d87200c664e668')),
      ('fn_ctc_pvla_reg_refuz_stergere()', 'fn_ctc_pvla_reg_refuz_stergere', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '8ceecc786b369575dc8d604bfea9c5e6')),
      ('fn_ctc_pvla_reg_rezultat(uuid,bigint,jsonb)', 'fn_ctc_pvla_reg_rezultat', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'void', 'acl', 'postgres:EXECUTE', 'corp_md5', '45add67d85da39f50b5ef2be85436a36')),
      ('fn_ctc_pvla_reg_text(text)', 'fn_ctc_pvla_reg_text', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text', 'acl', 'postgres:EXECUTE', 'corp_md5', '4fcf7b28ea191b64b3eb68e603e61b57')),
      ('fn_ctc_pvla_reg_tipareste_intern(uuid,bigint)', 'fn_ctc_pvla_reg_tipareste_intern', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'postgres:EXECUTE', 'corp_md5', '472ad93d5cff28cd04e31989dc29c746')),
      ('fn_ctc_pvla_reg_valideaza(bigint)', 'fn_ctc_pvla_reg_valideaza', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'postgres:EXECUTE', 'corp_md5', 'd85633abec93f2cad512f1c416ed0e54')),
      ('fn_ctc_pvla_registru_lista(text)', 'fn_ctc_pvla_registru_lista', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text[]', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '88b4ff27cd8717f50fd3d98b3fa67fd5')),
      ('fn_ctc_pvla_registru_optiuni()', 'fn_ctc_pvla_registru_optiuni', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '47278b4fc85e1f0f7584f1c09cdc7000')),
      ('fn_ctc_pvla_sablon_decide(uuid,bigint,text,text,text)', 'fn_ctc_pvla_sablon_decide', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_sabloane', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'bc0b90c5fc53615eb764a7b61946145d')),
      ('fn_ctc_pvla_sablon_propune(uuid,bigint,text,text,boolean,text)', 'fn_ctc_pvla_sablon_propune', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla_sabloane', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '5968cf0fc835d49662acbee11af966f6')),
      ('fn_ctc_pvla_semnatar_extern_adauga(uuid,bigint,text,text,text,date,date,text)', 'fn_ctc_pvla_semnatar_extern_adauga', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_semnatari_externi', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'e015f9e8d3f999892728f2d8891bbc42')),
      ('fn_ctc_pvla_semnatar_extern_retrage(uuid,bigint,text)', 'fn_ctc_pvla_semnatar_extern_retrage', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_carte_semnatari_externi', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '2b26ceb0d48cbe9c159819173ab1acab')),
      ('fn_ctc_pvla_serie_continuare_garda()', 'fn_ctc_pvla_serie_continuare_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', '3359174e0fb1a82f9f99f217a3961ad1')),
      ('fn_ctc_pvla_serie_pornire(uuid,bigint,text,bigint,integer,text,text)', 'fn_ctc_pvla_serie_pornire', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_serii_continuare', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '4cfe0d216029f60e0a8d9ea639847855')),
      ('fn_ctc_pvla_tipareste(uuid,bigint)', 'fn_ctc_pvla_tipareste', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '2e7bfccd41219d194d85a6a97c48b39a')),
      ('fn_ctc_pvla_verifica(uuid,bigint,integer)', 'fn_ctc_pvla_verifica', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_pvla', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '408747074b0ce3ac1a31f06076ef3039')),
      ('fn_ctc_registru_componenta(text,text)', 'fn_ctc_registru_componenta', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'integer', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'dbfd88d73ebe7d4be9c032ef5d1a4143')),
      ('fn_ctc_registru_emite(uuid,bigint,text,bigint,bigint,text[],boolean)', 'fn_ctc_registru_emite', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'e3d615823db99e88a44e6e852e0d8caa')),
      ('fn_ctc_registru_emite_intern(uuid,bigint,text,bigint,bigint,text[],boolean)', 'fn_ctc_registru_emite_intern', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'postgres:EXECUTE', 'corp_md5', 'fb6255180d2a3c2154489b1e0d8d6de7')),
      ('fn_ctc_registru_import_istoric(uuid,bigint,text,bigint,bigint,text,text)', 'fn_ctc_registru_import_istoric', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'c015d3ea106129499d0b18e3d3e16d5c')),
      ('fn_ctc_registru_import_istoric_intern(uuid,bigint,text,bigint,bigint,text,text,bigint,text[])', 'fn_ctc_registru_import_istoric_intern', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'postgres:EXECUTE', 'corp_md5', '6f3862dc10ceab7996d28388e0e87970')),
      ('fn_ctc_registru_numar_afisat(bigint,integer)', 'fn_ctc_registru_numar_afisat', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 's', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'text', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '38ce5eb9026a4acd59c861c96ed6bb2c')),
      ('fn_ctc_registru_optiuni()', 'fn_ctc_registru_optiuni', jsonb_build_object('tip', 'f', 'limbaj', 'sql', 'definer', 'false', 'volatil', 'i', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'jsonb', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'a995054b5e2af615cf19c82ba7fc5933')),
      ('fn_ctc_registru_serie_garda()', 'fn_ctc_registru_serie_garda', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'false', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'trigger', 'acl', 'postgres:EXECUTE', 'corp_md5', 'd6193afae16b89e0af32b47932a16786')),
      ('fn_ctc_registru_tipareste(uuid,bigint)', 'fn_ctc_registru_tipareste', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', 'd9cd6262f9ba6570afafaca2ca0e9177')),
      ('fn_ctc_registru_tipareste_intern(uuid,bigint)', 'fn_ctc_registru_tipareste_intern', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'postgres:EXECUTE', 'corp_md5', '0178f234cea467352e374321f8aca0f3')),
      ('fn_ctc_registru_versiune_noua(uuid,bigint,text)', 'fn_ctc_registru_versiune_noua', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'authenticated:EXECUTE, postgres:EXECUTE', 'corp_md5', '677eb4a42530d33c0de0bbcb7781dc69')),
      ('fn_ctc_registru_versiune_noua_intern(uuid,bigint,text,text[])', 'fn_ctc_registru_versiune_noua_intern', jsonb_build_object('tip', 'f', 'limbaj', 'plpgsql', 'definer', 'true', 'volatil', 'v', 'strict', 'false', 'leakproof', 'false', 'proprietar', 'postgres', 'config', 'search_path=public, pg_temp', 'intoarce', 'ctc_registru_documente', 'acl', 'postgres:EXECUTE', 'corp_md5', '60dc5e983e073ac5a1550991968f6281'))
      -- <<< DETALII 20270205a
    ) v(fn, nume, livrat) LOOP
    IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = r.nume) <> 1
       OR to_regprocedure('public.' || r.fn) IS NULL THEN
      RAISE EXCEPTION '20270205a revenire: starea nu e cea din 20270205a (%: lipseste sau are supraincarcari)', r.nume;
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
      RAISE EXCEPTION '20270205a revenire: starea nu e cea din 20270205a (%): %', r.nume, v_rau;
    END IF;
  END LOOP;
  -- tabelele noi: RLS / drepturi / politica EXACTĂ (expresia deparsată, rolul, comanda; ca în $post$-ul migrării); trigger-ele S4b EXACTE (39 pe tabelele noi:
  -- funcția, tipul, active, fără WHEN / argumente; + 1 pe documente). O politică schimbată (ex. USING (true)) sau un trigger dezactivat = altă stare = refuz (L15).
  IF EXISTS (SELECT 1 FROM unnest(v_tabele) t JOIN pg_class c ON c.oid = to_regclass('public.' || t)
              WHERE NOT c.relrowsecurity OR c.relforcerowsecurity OR pg_get_userbyid(c.relowner) <> 'postgres'
                 OR has_table_privilege('authenticated', c.oid, 'INSERT') OR has_table_privilege('authenticated', c.oid, 'UPDATE')
                 OR has_table_privilege('authenticated', c.oid, 'DELETE') OR has_table_privilege('anon', c.oid, 'SELECT')
                 OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = c.oid) <> 1)
     OR (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))) <> 39
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))
                 AND NOT (tg.tgenabled::text = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0 AND tg.tgname LIKE 'trg\_ctc\_pvla\_reg\_%'
                          AND ((tg.tgname LIKE '%\_garda' AND tg.tgtype = 23
                                AND tg.tgfoid = CASE WHEN tg.tgrelid = 'public.ctc_pvla_registru_intentii'::regclass THEN 'public.fn_ctc_pvla_reg_intentie_garda()'::regprocedure ELSE 'public.fn_ctc_pvla_reg_garda()'::regprocedure END)
                            OR (tg.tgname LIKE '%\_fara\_stergere' AND tg.tgtype = 11 AND tg.tgfoid = 'public.fn_ctc_pvla_reg_refuz_stergere()'::regprocedure)
                            OR (tg.tgname LIKE '%\_fara\_truncate' AND tg.tgtype = 34 AND tg.tgfoid = 'public.fn_ctc_pvla_reg_refuz_stergere()'::regprocedure))))
     OR NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = 'public.ctc_registru_documente'::regclass AND tg.tgname = 'trg_ctc_pvla_serie_continuare_garda'
                      AND tg.tgfoid = 'public.fn_ctc_pvla_serie_continuare_garda()'::regprocedure AND tg.tgenabled::text = 'O' AND tg.tgtype = 23 AND tg.tgqual IS NULL AND tg.tgnargs = 0)
     -- mulțimea EXACTĂ (tabel | nume | funcție | tip) = constanta livrată (aceeași ca în $post$-ul migrării): un trigger schimbat / înlocuit cu alt nume admis = refuz
     OR (SELECT string_agg(tg.tgrelid::regclass::text || '|' || tg.tgname::text || '|' || tg.tgfoid::regproc::text || '|' || tg.tgtype, ',' ORDER BY tg.tgname::text COLLATE "C")
           FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t)))
        IS DISTINCT FROM 'ctc_pvla_anexe|trg_ctc_pvla_reg_anexe_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_anexe|trg_ctc_pvla_reg_anexe_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_anexe|trg_ctc_pvla_reg_anexe_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla_artefacte|trg_ctc_pvla_reg_artefacte_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_artefacte|trg_ctc_pvla_reg_artefacte_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_artefacte|trg_ctc_pvla_reg_artefacte_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla_bife_externe|trg_ctc_pvla_reg_bife_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_bife_externe|trg_ctc_pvla_reg_bife_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_bife_externe|trg_ctc_pvla_reg_bife_garda|fn_ctc_pvla_reg_garda|23,ctc_registru_serii_continuare|trg_ctc_pvla_reg_continuare_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_registru_serii_continuare|trg_ctc_pvla_reg_continuare_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_registru_serii_continuare|trg_ctc_pvla_reg_continuare_garda|fn_ctc_pvla_reg_garda|23,ctc_carte_semnatari_externi|trg_ctc_pvla_reg_externi_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_carte_semnatari_externi|trg_ctc_pvla_reg_externi_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_carte_semnatari_externi|trg_ctc_pvla_reg_externi_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla_import_randuri|trg_ctc_pvla_reg_import_randuri_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_import_randuri|trg_ctc_pvla_reg_import_randuri_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_import_randuri|trg_ctc_pvla_reg_import_randuri_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla_import_surse|trg_ctc_pvla_reg_import_surse_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_import_surse|trg_ctc_pvla_reg_import_surse_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_import_surse|trg_ctc_pvla_reg_import_surse_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla_registru_intentii|trg_ctc_pvla_reg_intentii_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_registru_intentii|trg_ctc_pvla_reg_intentii_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_registru_intentii|trg_ctc_pvla_reg_intentii_garda|fn_ctc_pvla_reg_intentie_garda|23,ctc_pvla_interpretari|trg_ctc_pvla_reg_interpretari_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_interpretari|trg_ctc_pvla_reg_interpretari_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_interpretari|trg_ctc_pvla_reg_interpretari_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla_pachete|trg_ctc_pvla_reg_pachete_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_pachete|trg_ctc_pvla_reg_pachete_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_pachete|trg_ctc_pvla_reg_pachete_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla|trg_ctc_pvla_reg_pvla_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla|trg_ctc_pvla_reg_pvla_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla|trg_ctc_pvla_reg_pvla_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla_sabloane|trg_ctc_pvla_reg_sabloane_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_sabloane|trg_ctc_pvla_reg_sabloane_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_sabloane|trg_ctc_pvla_reg_sabloane_garda|fn_ctc_pvla_reg_garda|23,ctc_pvla_suduri|trg_ctc_pvla_reg_suduri_fara_stergere|fn_ctc_pvla_reg_refuz_stergere|11,ctc_pvla_suduri|trg_ctc_pvla_reg_suduri_fara_truncate|fn_ctc_pvla_reg_refuz_stergere|34,ctc_pvla_suduri|trg_ctc_pvla_reg_suduri_garda|fn_ctc_pvla_reg_garda|23' THEN
    RAISE EXCEPTION '20270205a revenire: tabelele / trigger-ele S4b nu sunt in starea livrata (RLS / drepturi / lista exacta: functie / tip / activ / WHEN); nimic schimbat';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('ctc_pvla_registru_intentii', '((creat_de = auth.uid()) AND fn_ctc_drept(false) AND fn_executie_proiect_permis(proiect_id, false))'),
      ('ctc_registru_serii_continuare', 'fn_ctc_carte_citire(carte_id)'), ('ctc_carte_semnatari_externi', 'fn_ctc_carte_citire(carte_id)'),
      ('ctc_pvla_sabloane', 'fn_ctc_carte_citire(carte_id)'), ('ctc_pvla_pachete', 'fn_ctc_carte_citire(carte_id)'), ('ctc_pvla_import_surse', 'fn_ctc_carte_citire(carte_id)'),
      ('ctc_pvla_import_randuri', 'fn_ctc_carte_citire(carte_id)'), ('ctc_pvla', 'fn_ctc_carte_citire(carte_id)'), ('ctc_pvla_suduri', 'fn_ctc_carte_citire(carte_id)'),
      ('ctc_pvla_interpretari', 'fn_ctc_carte_citire(carte_id)'), ('ctc_pvla_anexe', 'fn_ctc_carte_citire(carte_id)'), ('ctc_pvla_bife_externe', 'fn_ctc_carte_citire(carte_id)'),
      ('ctc_pvla_artefacte', 'fn_ctc_carte_citire(carte_id)')) v(t, pol) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) AND p.polname = r.t || '_select' AND p.polcmd::text = 'r' AND p.polpermissive
                     AND p.polroles = ARRAY['authenticated'::regrole::oid] AND p.polwithcheck IS NULL AND pg_get_expr(p.polqual, p.polrelid) = r.pol) THEN
      RAISE EXCEPTION '20270205a revenire: politica tabelului % nu e cea livrata (%); nimic schimbat', r.t, coalesce((SELECT pg_get_expr(p.polqual, p.polrelid) FROM pg_policy p WHERE p.polrelid = to_regclass('public.' || r.t) LIMIT 1), 'lipsa');
    END IF;
  END LOOP;
  -- nimic din afara S4b nu depinde de tabelele noi (FK, vederi, trigger-e străine) sau de funcțiile noi (catalog + apeluri textuale)
  IF EXISTS (SELECT 1 FROM pg_constraint k WHERE k.contype = 'f' AND k.confrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))
               AND NOT (k.conrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))
     OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite rw ON rw.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
                 WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t)))
     OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                   AND NOT (n.nspname = 'public' AND (p.proname = ANY (v_noi) OR p.proname IN ('fn_ctc_registru_optiuni', 'fn_ctc_registru_serie_garda', 'fn_ctc_registru_emite',
                                                                                              'fn_ctc_registru_tipareste', 'fn_ctc_registru_versiune_noua', 'fn_ctc_registru_import_istoric')))
                   AND p.prosrc ~* '[[:<:]](ctc_pvla_registru_intentii|ctc_registru_serii_continuare|ctc_carte_semnatari_externi|ctc_pvla_sabloane|ctc_pvla_pachete|ctc_pvla_import_[a-z_]+|ctc_pvla|ctc_pvla_suduri|ctc_pvla_interpretari|ctc_pvla_anexe|ctc_pvla_bife_externe|ctc_pvla_artefacte|fn_ctc_pvla_reg_[a-z_]+|fn_ctc_registru_[a-z_]+_intern|fn_ctc_registru_componenta|fn_ctc_registru_numar_afisat)[[:>:]]') THEN
    RAISE EXCEPTION '20270205a revenire: alte obiecte depind de tabelele / functiile S4b; nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.s4b_rev_s0b', (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(d)::text, '|' ORDER BY d.id), '')) FROM public.ctc_registru_documente d)
                                           || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(s)::text, '|' ORDER BY s.id), '')) FROM public.ctc_registru_serii s), true);
END $stare$;

-- ordinea: trigger-ul de pe documente și CHECK-ul (nu mai depind de S4b), corpurile S0b vechi (ambalajele nu mai cheamă funcțiile interne), funcțiile interne,
-- RPC-urile care întorc rânduri ale tabelelor noi, tabelele (copiii întâi), apoi restul funcțiilor (CHECK-urile și trigger-ele tabelelor le foloseau)
DROP TRIGGER trg_ctc_pvla_serie_continuare_garda ON public.ctc_registru_documente;
ALTER TABLE public.ctc_registru_documente DROP CONSTRAINT ctc_registru_documente_forma_ck;
ALTER TABLE public.ctc_registru_documente ADD CONSTRAINT ctc_registru_documente_forma_ck CHECK (
    (origine = 'emis' AND stare IN ('ciorna', 'anulat') AND versiune = 1 AND politica IS NULL AND configuratie_id IS NULL AND serie_id IS NULL AND numar IS NULL
       AND numar_tiparit IS NULL AND numar_canonic IS NULL)
    OR (origine = 'emis' AND stare <> 'ciorna' AND politica IS NOT NULL AND configuratie_id IS NOT NULL AND numar_tiparit IS NULL AND numar_canonic IS NULL
       AND ((politica = 'fara_numar') = (serie_id IS NULL)) AND ((serie_id IS NULL) = (numar IS NULL)))
    OR (origine = 'import_istoric' AND stare <> 'ciorna' AND politica IS NULL AND configuratie_id IS NULL AND serie_id IS NOT NULL AND numar IS NULL
       AND numar_tiparit IS NOT NULL AND numar_canonic IS NOT NULL));
-- corpurile APLICATE repuse VERBATIM (20270123a: opțiunile, garda seriei; 20270130b: cele 4 RPC-uri), aceeași semnătură, aceleași drepturi
CREATE OR REPLACE FUNCTION public.fn_ctc_registru_optiuni() RETURNS jsonb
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
  IF to_jsonb(NEW) - 'ultimul_numar' IS DISTINCT FROM to_jsonb(OLD) - 'ultimul_numar' OR NEW.ultimul_numar IS DISTINCT FROM OLD.ultimul_numar + 1 THEN
    RAISE EXCEPTION 'ctc: o serie a registrului nu se modifică; numărul crește doar cu 1, la alocare' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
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
-- funcțiile interne (d) se scot după ce ambalajele nu le mai cheamă
DROP FUNCTION public.fn_ctc_registru_emite_intern(uuid, bigint, text, bigint, bigint, text[], boolean);
DROP FUNCTION public.fn_ctc_registru_tipareste_intern(uuid, bigint);
DROP FUNCTION public.fn_ctc_registru_versiune_noua_intern(uuid, bigint, text, text[]);
DROP FUNCTION public.fn_ctc_registru_import_istoric_intern(uuid, bigint, text, bigint, bigint, text, text, bigint, text[]);
DROP FUNCTION public.fn_ctc_pvla_serie_continuare_garda();
DROP FUNCTION public.fn_ctc_pvla_import_reconciliaza(uuid, bigint, jsonb);
DROP FUNCTION public.fn_ctc_pvla_import_promoveaza(uuid, bigint, integer, bigint, text);
DROP FUNCTION public.fn_ctc_pvla_import_decide(uuid, bigint, integer, text, text, bigint, uuid);
DROP FUNCTION public.fn_ctc_pvla_import_rand(uuid, bigint, text, jsonb, jsonb, jsonb);
DROP FUNCTION public.fn_ctc_pvla_import_sursa(uuid, bigint, text, text, text, integer);
DROP FUNCTION public.fn_ctc_pvla_serie_pornire(uuid, bigint, text, bigint, integer, text, text);
DROP FUNCTION public.fn_ctc_pvla_artefact_inregistreaza(uuid, bigint, bigint, text, text, text, bigint, text, jsonb);
DROP FUNCTION public.fn_ctc_pvla_sablon_decide(uuid, bigint, text, text, text);
DROP FUNCTION public.fn_ctc_pvla_sablon_propune(uuid, bigint, text, text, boolean, text);
DROP FUNCTION public.fn_ctc_pvla_bifa_externa_asociaza(uuid, bigint, bigint, text);
DROP FUNCTION public.fn_ctc_pvla_semnatar_extern_retrage(uuid, bigint, text);
DROP FUNCTION public.fn_ctc_pvla_semnatar_extern_adauga(uuid, bigint, text, text, text, date, date, text);
DROP FUNCTION public.fn_ctc_pvla_anexa_retrage(uuid, bigint, text);
DROP FUNCTION public.fn_ctc_pvla_anexa_leaga(uuid, bigint, bigint, text, text);
DROP FUNCTION public.fn_ctc_pvla_interpretare_confirma(uuid, bigint, text, jsonb, text, text, text, integer);
DROP FUNCTION public.fn_ctc_pvla_corectura_deschide(uuid, bigint, text, text);
DROP FUNCTION public.fn_ctc_pvla_pachet_abandoneaza(uuid, bigint, integer, text);
DROP FUNCTION public.fn_ctc_pvla_pachet_tipareste(uuid, bigint);
DROP FUNCTION public.fn_ctc_pvla_pachet_membru(uuid, bigint, integer, bigint);
DROP FUNCTION public.fn_ctc_pvla_pachet_creeaza(uuid, bigint, bigint, date, text);
DROP FUNCTION public.fn_ctc_pvla_tipareste(uuid, bigint);
DROP FUNCTION public.fn_ctc_pvla_verifica(uuid, bigint, integer);
DROP FUNCTION public.fn_ctc_pvla_ciorna_abandoneaza(uuid, bigint, integer, text);
DROP FUNCTION public.fn_ctc_pvla_ciorna_salveaza(uuid, bigint, bigint, integer, jsonb);
DROP FUNCTION public.fn_ctc_pvla_reg_tipareste_intern(uuid, bigint);
DROP FUNCTION public.fn_ctc_pvla_reg_campuri(bigint, text, jsonb);
DROP FUNCTION public.fn_ctc_pvla_reg_valideaza(bigint);
DROP FUNCTION public.fn_ctc_pvla_reg_interpretare_valida(bigint, text, jsonb);
DROP TABLE public.ctc_pvla_artefacte;
DROP TABLE public.ctc_pvla_bife_externe;
DROP TABLE public.ctc_pvla_anexe;
DROP TABLE public.ctc_pvla_interpretari;
DROP TABLE public.ctc_pvla_suduri;
DROP TABLE public.ctc_pvla;
DROP TABLE public.ctc_pvla_import_randuri;
DROP TABLE public.ctc_pvla_import_surse;
DROP TABLE public.ctc_pvla_pachete;
DROP TABLE public.ctc_pvla_sabloane;
DROP TABLE public.ctc_carte_semnatari_externi;
DROP TABLE public.ctc_registru_serii_continuare;
DROP TABLE public.ctc_pvla_registru_intentii;
DROP FUNCTION public.fn_ctc_pvla_reg_reda(text, jsonb);
DROP FUNCTION public.fn_ctc_pvla_reg_km(numeric);
DROP FUNCTION public.fn_ctc_pvla_reg_text(text);
DROP FUNCTION public.fn_ctc_pvla_reg_rezultat(uuid, bigint, jsonb);
DROP FUNCTION public.fn_ctc_pvla_reg_intentie(uuid, text, text);
DROP FUNCTION public.fn_ctc_pvla_reg_acces(bigint, boolean);
DROP FUNCTION public.fn_ctc_registru_numar_afisat(bigint, integer);
DROP FUNCTION public.fn_ctc_pvla_reg_refuz_stergere();
DROP FUNCTION public.fn_ctc_pvla_reg_intentie_garda();
DROP FUNCTION public.fn_ctc_pvla_reg_garda();
DROP FUNCTION public.fn_ctc_registru_componenta(text, text);
DROP FUNCTION public.fn_ctc_pvla_registru_lista(text);
DROP FUNCTION public.fn_ctc_pvla_registru_optiuni();

DO $post$
DECLARE r record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
              AND (c.relname IN ('ctc_pvla', 'ctc_carte_semnatari_externi', 'ctc_registru_serii_continuare') OR c.relname LIKE 'ctc\_pvla\_registru%' OR c.relname LIKE 'ctc\_pvla\_suduri%'
                   OR c.relname LIKE 'ctc\_pvla\_interpretari%' OR c.relname LIKE 'ctc\_pvla\_anexe%' OR c.relname LIKE 'ctc\_pvla\_pachete%' OR c.relname LIKE 'ctc\_pvla\_bife%'
                   OR c.relname LIKE 'ctc\_pvla\_artefacte%' OR c.relname LIKE 'ctc\_pvla\_sabloane%' OR c.relname LIKE 'ctc\_pvla\_import%' OR c.relname LIKE 'ctc\_pvla\_id%'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                 AND (p.proname LIKE 'fn\_ctc\_pvla\_reg\_%' OR p.proname LIKE 'fn\_ctc\_registru\_%\_intern' OR p.proname IN ('fn_ctc_registru_componenta', 'fn_ctc_registru_numar_afisat')
                      OR p.proname LIKE 'fn\_ctc\_pvla\_ciorna%' OR p.proname LIKE 'fn\_ctc\_pvla\_verifica%' OR p.proname LIKE 'fn\_ctc\_pvla\_tipareste%' OR p.proname LIKE 'fn\_ctc\_pvla\_pachet%'
                      OR p.proname LIKE 'fn\_ctc\_pvla\_corectie%' OR p.proname LIKE 'fn\_ctc\_pvla\_interpretare%' OR p.proname LIKE 'fn\_ctc\_pvla\_anexa%' OR p.proname LIKE 'fn\_ctc\_pvla\_semnatar%'
                      OR p.proname LIKE 'fn\_ctc\_pvla\_bifa%' OR p.proname LIKE 'fn\_ctc\_pvla\_sablon%' OR p.proname LIKE 'fn\_ctc\_pvla\_artefact%' OR p.proname LIKE 'fn\_ctc\_pvla\_serie%'
                      OR p.proname LIKE 'fn\_ctc\_pvla\_import%'))
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname LIKE 'trg\_ctc\_pvla\_reg\_%' OR tg.tgname LIKE 'trg\_ctc\_pvla\_serie%') THEN
    RAISE EXCEPTION '20270205a revenire: postconditie: au ramas obiecte S4b';
  END IF;
  -- corpurile S0b: cele de dinainte de S4b (md5 pe textul fără CR = AMPRENTE DEPENDINTE din migrare), proprietar postgres, calea fixă, drepturile neschimbate
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_ctc_registru_optiuni()', 'ca50d4fb33b08f0dfd44a60510bc45b7', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_serie_garda()', '77c87f2c158cbeddcaf4b23954bb7d3a', 'postgres:EXECUTE'),
      ('public.fn_ctc_registru_emite(uuid, bigint, text, bigint, bigint, text[], boolean)', 'fb6255180d2a3c2154489b1e0d8d6de7', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_tipareste(uuid, bigint)', '0178f234cea467352e374321f8aca0f3', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_versiune_noua(uuid, bigint, text)', 'b979763626558c58d5b8944dfd49c9e3', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ctc_registru_import_istoric(uuid, bigint, text, bigint, bigint, text, text)', '5b149b6d78c681d3905fd55347d104b3', 'authenticated:EXECUTE, postgres:EXECUTE')
    ) v(fn, amprenta, acl) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(r.fn) AND md5(replace(p.prosrc, chr(13), '')) = r.amprenta
                     AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp']
                     AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                            SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                   || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                              FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) = r.acl)
       OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = (SELECT proname FROM pg_proc WHERE oid = to_regprocedure(r.fn))) <> 1 THEN
      RAISE EXCEPTION '20270205a revenire: postconditie: % nu are corpul / drepturile de dinainte de S4b', r.fn;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ctc_registru_documente'::regclass AND k.conname = 'ctc_registru_documente_forma_ck'
                   AND pg_get_constraintdef(k.oid) LIKE '%(serie_id IS NOT NULL) AND (numar IS NULL) AND (numar_tiparit IS NOT NULL)%'
                   AND pg_get_constraintdef(k.oid) NOT LIKE '%(serie_id IS NULL) AND (numar_tiparit IS NULL) AND (numar_canonic IS NULL)%')
     OR (SELECT count(*) FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid = 'public.ctc_registru_documente'::regclass) <> 3 THEN
    RAISE EXCEPTION '20270205a revenire: postconditie: CHECK-ul formei / trigger-ele documentelor nu sunt cele 20270123a';
  END IF;
  IF (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(d)::text, '|' ORDER BY d.id), '')) FROM public.ctc_registru_documente d)
     || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(s)::text, '|' ORDER BY s.id), '')) FROM public.ctc_registru_serii s)
     IS DISTINCT FROM current_setting('gazpet.s4b_rev_s0b') THEN
    RAISE EXCEPTION '20270205a revenire: postconditie: documentele / seriile s-au schimbat';
  END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (nimic izo_ nu s-a schimbat, deci ies identice)
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270205a revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270205a_ctc_pvla_registru_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270205a revenire: garda final invalida';
  END IF;
END $post$;
