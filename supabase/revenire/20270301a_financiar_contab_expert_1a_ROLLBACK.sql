-- Revenire 20270301a_financiar_contab_expert_1a. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Scoate TOT ce a creat 20270301a: cele 12 tabele noi (cu seed-urile lor), cele 43 de funcții contab_* (inclusiv interna contab_op_marcaj), trigger-ele lor, politicile „owner_all” și drepturile
--   lui contab_owner pe tabelele vechi, coloanele noi de pe contab_expert_importuri / contab_expert_linii, cele 3 chei din app_modules, rolul contab_owner;
--   repune tipurile numeric(14,2) ale sumelor (valorile au cel mult 2 zecimale — verificat înainte). Nu atinge iulie (datele v12) și nici contab_santier_map.
-- Refuz pe date (L14), nimic schimbat: etapa 1b aplicată (coloana persoana_nume lipsă / poarta deschisă / trigger-e pe tabelele vechi — se revine întâi 1b),
--   orice import cu coloanele noi completate, orice rând în sursă / abateri / persoane / derogări / audit / obligații / confirmări, versiuni de configurare peste
--   seed (id > 1) sau dicționare schimbate față de seed (configurare nouă = istoric: se decide separat), vreo intrare în user_module_access pe cheile
--   financiar.contab_* (drepturi acordate de owner: se retrag întâi explicit), sume cu mai mult de 2 zecimale.
-- Starea EXACTĂ a etapei 1a e verificată sub lock (rolul, tabelele, funcțiile — inventar și amprente —, politicile, trigger-ele); altă stare = refuz.
-- IZO_PORTI: RITUALUL porților (ca migrarea: REVOKE pe schema public e o atingere „sigură”): garda PRE în $pre$, cele 5 ștampile calculate + garda POST în $post$.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270301a_financiar_contab_expert_1a_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270301120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe tabelele noi + contab_expert_importuri + contab_expert_linii, SHARE ROW EXCLUSIVE NOWAIT pe contab_santier_map,
--   executie_proiecte (FK scos), user_module_access și app_modules (DELETE-ul cheilor financiar.contab_* ar șterge prin CASCADE un drept acordat între verificare
--   și ștergere; cu lock-ul, acordarea concurentă așteaptă / pică, iar un drept deja comis = refuz — Jakarinos #1293 r3 P1), toate ÎNAINTEA verificărilor de
--   date și ținute până la COMMIT; ocupat = 55P03 imediat, nimic schimbat. Probe: scripts/pglite/test_contab_expert_local.mjs.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270301a_financiar_contab_expert_1a_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270301a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270301a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270301a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270301a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270301a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  -- IZO PRE (docs/izometrie/PORTI_REGULA.md): porțile verzi înaintea primei schimbări
  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN RAISE EXCEPTION '20270301a revenire: portile Izometrie (fn_izo_porti_lipsa) lipsesc'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270301a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'contab_owner') OR to_regclass('public.contab_config_flux') IS NULL OR to_regclass('public.contab_expert_linii_sursa') IS NULL
     OR to_regprocedure('public.contab_expert_garda_op()') IS NULL THEN
    RAISE EXCEPTION '20270301a revenire: migrarea 20270301a nu e aplicata (rolul / tabelele / functiile lipsesc); nimic schimbat';
  END IF;
  -- etapa 1b NU e aplicată (se revine întâi ea)
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contab_expert_linii' AND column_name = 'persoana_nume')
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid IN ('public.contab_expert_importuri'::regclass, 'public.contab_expert_linii'::regclass, 'public.contab_santier_map'::regclass))
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.contab_expert_importuri'::regclass AND k.conname = 'contab_expert_importuri_luna_key')
     OR EXISTS (SELECT 1 FROM public.contab_config_flux f WHERE f.id = 1 AND f.flux_nou_activ IS TRUE) THEN
    RAISE EXCEPTION '20270301a revenire: etapa 1b (20270301b) e aplicata: se revine intai ea; nimic schimbat';
  END IF;
END $pre$;

LOCK TABLE public.contab_expert_linii_abateri, public.contab_expert_linii_persoane, public.contab_expert_derogari, public.contab_expert_obligatii, public.contab_expert_audit, public.contab_expert_linii_sursa, public.contab_clasif_confirmari, public.contab_perimetru_confirmari, public.contab_config_versiuni, public.contab_contract_map, public.contab_cont_clasificare, public.contab_config_flux, public.contab_expert_importuri, public.contab_expert_linii IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.contab_santier_map, public.executie_proiecte, public.user_module_access, public.app_modules IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE v_n bigint; v_fn text;
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  -- refuz pe date: fluxul nou n-a scris nimic, configurarea e seed-ul, niciun drept acordat pe cheile noi, sumele au cel mult 2 zecimale
  IF EXISTS (SELECT 1 FROM public.contab_expert_importuri i WHERE i.stare IS NOT NULL OR i.sursa IS NOT NULL OR i.varianta IS NOT NULL OR i.cerere_id IS NOT NULL OR i.societate IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.contab_expert_linii l WHERE l.sursa_id IS NOT NULL OR l.hash_linie IS NOT NULL OR l.categorie_bruta IS NOT NULL)
     OR (SELECT count(*) FROM public.contab_expert_linii_sursa) + (SELECT count(*) FROM public.contab_expert_linii_abateri) + (SELECT count(*) FROM public.contab_expert_linii_persoane)
        + (SELECT count(*) FROM public.contab_expert_derogari) + (SELECT count(*) FROM public.contab_expert_audit) + (SELECT count(*) FROM public.contab_expert_obligatii)
        + (SELECT count(*) FROM public.contab_clasif_confirmari) + (SELECT count(*) FROM public.contab_perimetru_confirmari) <> 0 THEN
    RAISE EXCEPTION '20270301a revenire: exista date ale fluxului nou (importuri / sursa / snapshot / derogari / audit / confirmari); nimic schimbat';
  END IF;
  IF (SELECT count(*) FROM public.contab_config_versiuni) <> 1
     OR NOT EXISTS (SELECT 1 FROM public.contab_config_versiuni v WHERE v.id = 1 AND v.creat_de IS NULL AND v.map = public.contab_config_map_json() AND v.clasif = public.contab_config_clasif_json())
     OR EXISTS (SELECT 1 FROM public.contab_contract_map m WHERE m.actualizat_de IS NOT NULL) OR EXISTS (SELECT 1 FROM public.contab_cont_clasificare c WHERE c.actualizat_de IS NOT NULL)
     OR (SELECT count(*) FROM public.contab_cont_clasificare) <> 11 THEN
    RAISE EXCEPTION '20270301a revenire: configurarea nu e seed-ul livrat (versiuni / dictionare schimbate = istoric; se decide separat); nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.user_module_access u WHERE u.module LIKE 'financiar.contab\_%') THEN
    RAISE EXCEPTION '20270301a revenire: exista drepturi acordate pe cheile financiar.contab_* (se retrag intai explicit); nimic schimbat';
  END IF;
  -- bucket-ul fișierelor brute: fără obiecte (un fișier urcat = istoric al fluxului nou; nu se șterge de aici)
  IF EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'contabilitate') THEN
    RAISE EXCEPTION '20270301a revenire: bucket-ul contabilitate are obiecte (fisiere urcate de fluxul nou); nimic schimbat';
  END IF;
  -- configurarea fluxului = cea lăsată de 1a (poarta închisă, fără cont de automatizare): altfel e o configurare ulterioară, revenită întâi ea (Jakarinos #1293 r1 P2)
  IF NOT EXISTS (SELECT 1 FROM public.contab_config_flux f WHERE f.id = 1 AND f.flux_nou_activ IS FALSE AND f.automat_profile_id IS NULL AND f.etalon_1a IS NOT NULL) THEN
    RAISE EXCEPTION '20270301a revenire: contab_config_flux nu e in starea lasata de 1a (poarta deschisa sau cont de automatizare setat); nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.contab_expert_linii l WHERE l.venit <> round(l.venit, 2) OR l.cheltuiala <> round(l.cheltuiala, 2))
     OR EXISTS (SELECT 1 FROM public.contab_expert_importuri i WHERE i.total_venit <> round(i.total_venit, 2) OR i.total_cheltuiala <> round(i.total_cheltuiala, 2)) THEN
    RAISE EXCEPTION '20270301a revenire: sume cu mai mult de 2 zecimale (nu incap in numeric(14,2)); nimic schimbat';
  END IF;
  -- starea EXACTĂ a etapei 1a: inventarul funcțiilor (43), rolul, cele 3 chei, politicile owner_all pe tabelele vechi
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_%';
  SELECT string_agg(p.proname::text, ',' ORDER BY p.proname COLLATE "C") INTO v_fn FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_%';
  IF v_n <> 43 OR v_fn IS DISTINCT FROM 'contab_clasif_confirma,contab_clasif_seteaza,contab_config_clasif_json,contab_config_map_json,contab_config_versiune_noua,contab_expert_abateri_r1,'
       || 'contab_expert_activeaza,contab_expert_apelant,contab_expert_categorie_r1,contab_expert_citire,contab_expert_citire_persoane,contab_expert_clasa_efectiva_r1,contab_expert_clasa_r1,'
       || 'contab_expert_config_curenta,contab_expert_context,contab_expert_contract_norm,contab_expert_derogare,contab_expert_destinatie_r1,contab_expert_drept,contab_expert_e_automat,'
       || 'contab_expert_fisier_drept,contab_expert_flux_activ,contab_expert_garda_op,contab_expert_importuri_garda,contab_expert_intern_adauga_sursa,contab_expert_intern_creeaza,'
       || 'contab_expert_intern_invalideaza,contab_expert_intern_sigileaza,contab_expert_intern_tentativa,contab_expert_intern_timeout,contab_expert_linii_efective,contab_expert_norm,'
       || 'contab_expert_refuz,contab_expert_refuz_json,contab_expert_respinge,contab_expert_review_hash,contab_expert_rezumat,contab_expert_scadenta,contab_expert_sha256,contab_expert_suma_text,'
       || 'contab_mapare_seteaza,contab_op_marcaj,contab_perimetru_confirma'
     OR (SELECT count(*) FROM public.app_modules m WHERE m.key LIKE 'financiar.contab\_%') <> 3
     OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid IN ('public.contab_expert_importuri'::regclass, 'public.contab_expert_linii'::regclass) AND p.polname LIKE '%\_owner\_all') <> 2
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_%' AND pg_get_userbyid(p.proowner) NOT IN ('postgres', 'contab_owner'))
     OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'contab_owner'::regrole AND m.member <> 'postgres'::regrole) THEN
    RAISE EXCEPTION '20270301a revenire: starea nu e cea lasata de 20270301a (functii % / chei / politici / membri); nimic schimbat', v_n;
  END IF;
  -- nimic din afara 1a nu depinde de obiectele ei (FK-uri din alte tabele, vederi)
  IF EXISTS (SELECT 1 FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE k.contype = 'f' AND c.relname NOT LIKE 'contab\_%'
              AND k.confrelid IN (SELECT oid FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'contab\_%'))
     OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite rw ON rw.oid = d.objid JOIN pg_class v ON v.oid = rw.ev_class
                 WHERE d.classid = 'pg_rewrite'::regclass AND d.refclassid = 'pg_class'::regclass AND v.relname NOT LIKE 'contab\_%'
                   AND d.refobjid IN (SELECT oid FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'contab\_%')) THEN
    RAISE EXCEPTION '20270301a revenire: alte obiecte depind de tabelele contab_*; nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.contab_rev_date', (SELECT count(*) || ':' || md5(coalesce(string_agg(jsonb_build_object('id', i.id, 'luna', i.luna, 'fisier_nume', i.fisier_nume, 'storage_path', i.storage_path,
          'gmail_message_id', i.gmail_message_id, 'nr_linii', i.nr_linii, 'total_venit', i.total_venit::numeric(14,2)::text, 'total_cheltuiala', i.total_cheltuiala::numeric(14,2)::text,
          'importat_la', i.importat_la, 'importat_de', i.importat_de)::text, '|' ORDER BY i.id), '')) FROM public.contab_expert_importuri i)
    || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(jsonb_build_object('id', l.id, 'import_id', l.import_id, 'nr_crt', l.nr_crt, 'document_nr', l.document_nr, 'document_data', l.document_data,
          'partener', l.partener, 'articol', l.articol, 'gestiune', l.gestiune, 'santier_text', l.santier_text, 'proiect_id', l.proiect_id, 'venit', l.venit::numeric(14,2)::text,
          'cheltuiala', l.cheltuiala::numeric(14,2)::text, 'cont', l.cont, 'tronson', l.tronson, 'persoana_nume', l.persoana_nume)::text, '|' ORDER BY l.id), '')) FROM public.contab_expert_linii l), true);
END $stare$;

-- 1. politicile și drepturile lui contab_owner pe tabelele vechi; coloanele și indexurile noi; tipurile la loc
DROP POLICY contab_expert_importuri_owner_all ON public.contab_expert_importuri;
DROP POLICY contab_expert_linii_owner_all ON public.contab_expert_linii;
REVOKE ALL ON TABLE public.contab_expert_importuri, public.contab_expert_linii FROM contab_owner;
DROP INDEX public.contab_expert_linii_sursa_id_uq;
DROP INDEX public.contab_expert_importuri_cerere_uq;
DROP INDEX public.contab_expert_importuri_luna_stare_idx;
ALTER TABLE public.contab_expert_linii
  DROP COLUMN sursa_id, DROP COLUMN rand_fizic, DROP COLUMN contract_norm, DROP COLUMN destinatie_tip, DROP COLUMN destinatie_proiect_id, DROP COLUMN clasa, DROP COLUMN categorie_bruta, DROP COLUMN hash_linie,
  ALTER COLUMN venit TYPE numeric(14,2), ALTER COLUMN cheltuiala TYPE numeric(14,2);
ALTER TABLE public.contab_expert_importuri
  DROP COLUMN societate, DROP COLUMN moneda, DROP COLUMN varianta, DROP COLUMN perioada_de, DROP COLUMN perioada_pana, DROP COLUMN stare, DROP COLUMN sursa, DROP COLUMN cerere_id,
  DROP COLUMN cerere_payload_hash, DROP COLUMN precedent_id, DROP COLUMN sha256_fisier, DROP COLUMN parser_versiune, DROP COLUMN reguli_versiune, DROP COLUMN config_versiune_id,
  DROP COLUMN manifest, DROP COLUMN raport_validare, DROP COLUMN snapshot_hash, DROP COLUMN sigilat_la, DROP COLUMN propus_de, DROP COLUMN regim_venit, DROP COLUMN revizie,
  DROP COLUMN motiv_revizie, DROP COLUMN activat_de, DROP COLUMN activat_la, DROP COLUMN review_hash_activat, DROP COLUMN activ_comparat_id, DROP COLUMN activ_comparat_snapshot_hash,
  DROP COLUMN context_aprobare, DROP COLUMN respins_de, DROP COLUMN respins_la, DROP COLUMN respins_motiv, DROP COLUMN invalid_motiv, DROP COLUMN invalidat_de_tehnic,
  ALTER COLUMN total_venit TYPE numeric(14,2), ALTER COLUMN total_cheltuiala TYPE numeric(14,2);
-- 2. tabelele noi (copiii întâi), apoi funcțiile (trigger-ele cad cu tabelele), apoi cheile și rolul
DROP TABLE public.contab_expert_linii_abateri;
DROP TABLE public.contab_expert_linii_persoane;
DROP TABLE public.contab_expert_derogari;
DROP TABLE public.contab_expert_obligatii;
DROP TABLE public.contab_expert_audit;
DROP TABLE public.contab_expert_linii_sursa;
DROP TABLE public.contab_clasif_confirmari;
DROP TABLE public.contab_perimetru_confirmari;
DROP TABLE public.contab_config_versiuni;
DROP TABLE public.contab_contract_map;
DROP TABLE public.contab_cont_clasificare;
DROP TABLE public.contab_config_flux;
DROP FUNCTION public.contab_expert_activeaza(bigint, text, bigint, bigint, text);
DROP FUNCTION public.contab_expert_respinge(bigint, text);
DROP FUNCTION public.contab_expert_derogare(bigint, text, text, text, text);
DROP FUNCTION public.contab_expert_rezumat(bigint);
DROP FUNCTION public.contab_expert_fisier_drept(bigint);
DROP FUNCTION public.contab_expert_config_curenta();
DROP FUNCTION public.contab_mapare_seteaza(text, text, bigint, text);
DROP FUNCTION public.contab_clasif_seteaza(text, text, text, text);
DROP FUNCTION public.contab_clasif_confirma(text, text);
DROP FUNCTION public.contab_perimetru_confirma(text);
DROP FUNCTION public.contab_op_marcaj(text);
DROP FUNCTION public.contab_expert_intern_creeaza(uuid, uuid, date, text, date, text, text, text, text);
DROP FUNCTION public.contab_expert_intern_adauga_sursa(bigint, uuid, jsonb);
DROP FUNCTION public.contab_expert_intern_sigileaza(bigint, uuid, jsonb);
DROP FUNCTION public.contab_expert_intern_timeout();
DROP FUNCTION public.contab_expert_intern_invalideaza(bigint, text, jsonb, text, uuid);
DROP FUNCTION public.contab_expert_intern_tentativa(uuid, bigint, uuid);
DROP FUNCTION public.contab_expert_review_hash(bigint);
DROP FUNCTION public.contab_expert_context(bigint);
DROP FUNCTION public.contab_expert_linii_efective(bigint);
DROP FUNCTION public.contab_config_versiune_noua(uuid, text);
DROP FUNCTION public.contab_config_clasif_json();
DROP FUNCTION public.contab_config_map_json();
DROP FUNCTION public.contab_expert_categorie_r1(numeric, text, bigint, text);
DROP FUNCTION public.contab_expert_clasa_efectiva_r1(text, text[], jsonb);
DROP FUNCTION public.contab_expert_abateri_r1(numeric, text, text, text, text);
DROP FUNCTION public.contab_expert_destinatie_r1(text, jsonb);
DROP FUNCTION public.contab_expert_clasa_r1(text, text, jsonb);
DROP FUNCTION public.contab_expert_e_automat(uuid);
DROP FUNCTION public.contab_expert_flux_activ();
DROP FUNCTION public.contab_expert_scadenta(date, text);
DROP FUNCTION public.contab_expert_suma_text(numeric);
DROP FUNCTION public.contab_expert_sha256(text);
DROP FUNCTION public.contab_expert_contract_norm(text);
DROP FUNCTION public.contab_expert_norm(text);
DROP FUNCTION public.contab_expert_refuz_json(text, text);
DROP FUNCTION public.contab_expert_importuri_garda();
DROP FUNCTION public.contab_expert_garda_op();
DROP FUNCTION public.contab_expert_refuz();
DROP FUNCTION public.contab_expert_citire_persoane();
DROP FUNCTION public.contab_expert_citire();
DROP FUNCTION public.contab_expert_drept(uuid, text);
DROP FUNCTION public.contab_expert_apelant();
DELETE FROM public.app_modules WHERE key IN ('financiar.contab_propune', 'financiar.contab_activeaza', 'financiar.contab_mapare');
DELETE FROM storage.buckets WHERE id = 'contabilitate';
REVOKE ALL ON SCHEMA public FROM contab_owner;
REVOKE contab_owner FROM postgres;
DROP ROLE contab_owner;

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'contab_owner')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_%')
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'contab\_%'
                 AND c.relname NOT IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map', 'contab_expert_importuri_id_seq', 'contab_expert_linii_id_seq',
                   'contab_expert_importuri_pkey', 'contab_expert_importuri_luna_key', 'contab_expert_linii_pkey', 'contab_santier_map_pkey', 'contab_expert_linii_cont_idx',
                   'contab_expert_linii_import_id_idx', 'contab_expert_linii_proiect_id_idx'))
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgname LIKE 'trg\_contab\_%')
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polname LIKE 'contab\_%')
     OR EXISTS (SELECT 1 FROM public.app_modules m WHERE m.key LIKE 'financiar.contab\_%')
     OR EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = 'contabilitate')
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contab_expert_importuri') <> 10
     OR (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contab_expert_linii') <> 15
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.contab_expert_linii'::regclass AND a.attname = 'venit' AND format_type(a.atttypid, a.atttypmod) = 'numeric(14,2)')
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.contab_expert_importuri'::regclass AND a.attname = 'total_venit' AND format_type(a.atttypid, a.atttypmod) = 'numeric(14,2)')
     OR (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'contab_expert_importuri')
        IS DISTINCT FROM 'contab_expert_importuri_luna_key,contab_expert_importuri_pkey'
     OR (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'contab_expert_linii')
        IS DISTINCT FROM 'contab_expert_linii_cont_idx,contab_expert_linii_import_id_idx,contab_expert_linii_pkey,contab_expert_linii_proiect_id_idx,idx_contab_linii_persoana' THEN
    RAISE EXCEPTION '20270301a revenire: postconditie: au ramas obiecte contab_* noi sau forma veche nu e refacuta';
  END IF;
  IF (SELECT count(*) || ':' || md5(coalesce(string_agg(jsonb_build_object('id', i.id, 'luna', i.luna, 'fisier_nume', i.fisier_nume, 'storage_path', i.storage_path,
          'gmail_message_id', i.gmail_message_id, 'nr_linii', i.nr_linii, 'total_venit', i.total_venit::numeric(14,2)::text, 'total_cheltuiala', i.total_cheltuiala::numeric(14,2)::text,
          'importat_la', i.importat_la, 'importat_de', i.importat_de)::text, '|' ORDER BY i.id), '')) FROM public.contab_expert_importuri i)
     || '#' || (SELECT count(*) || ':' || md5(coalesce(string_agg(jsonb_build_object('id', l.id, 'import_id', l.import_id, 'nr_crt', l.nr_crt, 'document_nr', l.document_nr, 'document_data', l.document_data,
          'partener', l.partener, 'articol', l.articol, 'gestiune', l.gestiune, 'santier_text', l.santier_text, 'proiect_id', l.proiect_id, 'venit', l.venit::numeric(14,2)::text,
          'cheltuiala', l.cheltuiala::numeric(14,2)::text, 'cont', l.cont, 'tronson', l.tronson, 'persoana_nume', l.persoana_nume)::text, '|' ORDER BY l.id), '')) FROM public.contab_expert_linii l)
     IS DISTINCT FROM current_setting('gazpet.contab_rev_date') THEN
    RAISE EXCEPTION '20270301a revenire: postconditie: datele vechi s-au schimbat';
  END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (nimic izo_ nu s-a schimbat, deci ies identice)
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270301a revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270301a_financiar_contab_expert_1a_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270301a revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270301a revenire: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
