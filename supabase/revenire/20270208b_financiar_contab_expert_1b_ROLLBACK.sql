-- Revenire 20270208b_financiar_contab_expert_1b. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Repune starea de după 20270208a (etapa 1a): coloana persoana_nume pe contab_expert_linii cu numele copiate ÎNAPOI 1:1 din _persoane (apoi copiile se scot),
--   indexul și cele două politici vechi ale liniilor VERBATIM, politica „citire autentificati” pe importuri și politica ALL „scriere autentificati mapare” pe
--   contab_santier_map VERBATIM, drepturile API de pe live (anon / authenticated arwdDxt, service_role tot; secvențele: authenticated + service_role), UNIQUE(luna)
--   la loc, CHECK-urile / NOT NULL / indexurile unice parțiale / trigger-ele etapei 1b scoase, iulie cu coloanele noi din nou NULL, rândul de audit al migrării
--   scos, poarta închisă (flux_nou_activ = false).
-- PRAGUL REAL (V05, L14), nimic schimbat: refuză dacă există VREUN import sursa = 'upload' (în orice stare: un 'invalid' și un 'propus' pe aceeași lună fac deja
--   imposibil UNIQUE(luna)), rânduri în sursă / derogări / obligații, sau _persoane cu rânduri care nu sunt ale importului legacy. După primul upload, revenirea =
--   OPRIRE (flux_nou_activ = false printr-o migrare separată), nu ștergere; corecția se face înainte, prin runner.
-- Starea EXACTĂ a etapei 1b e verificată sub lock (trigger-ele, politicile, constrângerile, coloana lipsă, poarta deschisă); altă stare = refuz.
-- IZO_PORTI: neatins — doar tabelele / politicile / trigger-ele contab_* și contab_config_flux; nimic izo_* / executie_* / storage / profiles / schema.
-- ORDINEA: întâi ecranul și edge-urile noi (PR2 / PR3) revenite sau oprite, apoi această revenire; 20270208a se poate reveni DOAR după.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270208b_financiar_contab_expert_1b_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270208130001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe cele 5 tabele atinse, ÎNAINTEA verificărilor de date; ocupat = 55P03 imediat, nimic schimbat.
-- Probe: scripts/pglite/test_contab_expert_local.mjs (aplicare 1a → 1b → revenire 1b = starea de după 1a EXACT → reaplicare 1b).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270208b_financiar_contab_expert_1b_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270208b revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270208b revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270208b revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270208b revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270208b revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.contab_config_flux') IS NULL OR to_regclass('public.contab_expert_linii_persoane') IS NULL OR to_regprocedure('public.contab_expert_importuri_garda()') IS NULL THEN
    RAISE EXCEPTION '20270208b revenire: etapa 1a lipseste; nimic schimbat';
  END IF;
  -- etapa 1c (20270208c, funcțiile de citire pentru mail) NU e aplicată (se revine întâi ea)
  IF to_regprocedure('public.contab_expert_intern_mail_context()') IS NOT NULL OR to_regprocedure('public.contab_expert_intern_mail_stari(text[])') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_expert\_intern\_mail%') THEN
    RAISE EXCEPTION '20270208b revenire: etapa 1c (20270208c) e aplicata: se revine intai ea; nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contab_expert_linii' AND column_name = 'persoana_nume')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgname = 'trg_contab_importuri_garda' AND tg.tgrelid = 'public.contab_expert_importuri'::regclass)
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.contab_expert_importuri'::regclass AND k.conname = 'contab_expert_importuri_luna_key')
     OR NOT EXISTS (SELECT 1 FROM public.contab_config_flux f WHERE f.id = 1 AND f.flux_nou_activ IS TRUE) THEN
    RAISE EXCEPTION '20270208b revenire: etapa 1b nu e aplicata (coloana / trigger-ele / UNIQUE(luna) / poarta); nimic schimbat';
  END IF;
END $pre$;

LOCK TABLE public.contab_expert_importuri, public.contab_expert_linii, public.contab_santier_map, public.contab_expert_linii_persoane, public.contab_config_flux IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE v_id bigint; v_n bigint; v_tg text;
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  -- pragul real V05
  SELECT count(*) INTO v_n FROM public.contab_expert_importuri i WHERE i.sursa IS DISTINCT FROM 'legacy';
  IF v_n > 0 OR (SELECT count(*) FROM public.contab_expert_linii_sursa) + (SELECT count(*) FROM public.contab_expert_derogari) + (SELECT count(*) FROM public.contab_expert_obligatii) > 0 THEN
    RAISE EXCEPTION '20270208b revenire: PRAG: exista % importuri din upload / date ale fluxului nou; revenirea = oprire (flux_nou_activ = false, migrare separata), nu stergere; nimic schimbat', v_n;
  END IF;
  SELECT i.id INTO v_id FROM public.contab_expert_importuri i WHERE i.luna = DATE '2026-07-01' AND i.sursa = 'legacy' AND i.stare = 'activ';
  IF v_id IS NULL OR (SELECT count(*) FROM public.contab_expert_importuri) <> 1 THEN RAISE EXCEPTION '20270208b revenire: inventarul importurilor nu e doar iulie legacy activa; nimic schimbat'; END IF;
  IF EXISTS (SELECT 1 FROM public.contab_expert_linii_persoane p JOIN public.contab_expert_linii l ON l.id = p.linie_id WHERE l.import_id <> v_id)
     OR EXISTS (SELECT 1 FROM public.contab_expert_linii l WHERE l.import_id <> v_id) THEN
    RAISE EXCEPTION '20270208b revenire: _persoane / linii cu randuri care nu sunt ale importului legacy; nimic schimbat';
  END IF;
  IF (SELECT count(*) FROM public.contab_expert_audit a WHERE a.identitate_tehnica = 'migrare:20270208b') <> 1 THEN
    RAISE EXCEPTION '20270208b revenire: randul de audit al migrarii lipseste sau e dublat; nimic schimbat';
  END IF;
  -- starea EXACTĂ a etapei 1b: trigger-ele (7), politicile, constrângerile (18 + 5), indexurile unice parțiale
  SELECT string_agg(c.relname || '.' || tg.tgname, ',' ORDER BY c.relname, tg.tgname COLLATE "C") INTO v_tg
    FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid WHERE NOT tg.tgisinternal AND c.relname IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map');
  IF v_tg IS DISTINCT FROM 'contab_expert_importuri.trg_contab_importuri_garda,contab_expert_importuri.trg_contab_importuri_truncate,contab_expert_linii.trg_contab_linii_garda,contab_expert_linii.trg_contab_linii_imuabil,contab_expert_linii.trg_contab_linii_truncate,contab_santier_map.trg_contab_santier_map_imuabil,contab_santier_map.trg_contab_santier_map_truncate'
     OR (SELECT string_agg(c.relname || '.' || p.polname, ',' ORDER BY c.relname, p.polname COLLATE "C") FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
          WHERE c.relname IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map'))
        IS DISTINCT FROM 'contab_expert_importuri.contab_expert_importuri_owner_all,contab_expert_importuri.contab_expert_importuri_select,contab_expert_linii.contab_expert_linii_owner_all,contab_expert_linii.contab_expert_linii_select,contab_santier_map.citire autentificati'
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.contab_expert_importuri'::regclass AND k.contype = 'c' AND k.conname LIKE 'contab\_expert\_importuri\_%\_ck') <> 18
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.contab_expert_linii'::regclass AND k.contype = 'c' AND k.conname LIKE 'contab\_expert\_linii\_%\_ck') <> 5
     OR (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'contab_expert_importuri')
        IS DISTINCT FROM 'contab_expert_importuri_activ_uq,contab_expert_importuri_artefact_uq,contab_expert_importuri_cerere_uq,contab_expert_importuri_luna_stare_idx,contab_expert_importuri_pkey,contab_expert_importuri_revizie_uq' THEN
    RAISE EXCEPTION '20270208b revenire: starea nu e cea lasata de 20270208b (trigger-e / politici / constrangeri / indexuri); nimic schimbat';
  END IF;
  -- etalonul (numele din _persoane, liniile, iulie) pentru verificarea de după
  PERFORM set_config('gazpet.contab_rev_etalon', (SELECT md5(coalesce(string_agg(p.linie_id || '=' || p.persoana_nume, '|' ORDER BY p.linie_id), '')) FROM public.contab_expert_linii_persoane p)
    || '#' || (SELECT count(*)::text FROM public.contab_expert_linii_persoane)
    || '#' || (SELECT i.id || ':' || i.nr_linii || ':' || i.total_venit::text || ':' || i.total_cheltuiala::text FROM public.contab_expert_importuri i)
    || '#' || (SELECT md5(coalesce(string_agg(jsonb_build_object('id', l.id, 'import_id', l.import_id, 'nr_crt', l.nr_crt, 'document_nr', l.document_nr, 'document_data', l.document_data,
          'partener', l.partener, 'articol', l.articol, 'gestiune', l.gestiune, 'santier_text', l.santier_text, 'proiect_id', l.proiect_id, 'venit', l.venit, 'cheltuiala', l.cheltuiala,
          'cont', l.cont, 'tronson', l.tronson)::text, '|' ORDER BY l.id), '')) FROM public.contab_expert_linii l), true);
  PERFORM set_config('gazpet.contab_rev_id', v_id::text, true);
END $stare$;

-- 1. trigger-ele etapei 1b (întâi: liniile trebuie să primească UPDATE-ul copierii înapoi)
DROP TRIGGER trg_contab_importuri_garda ON public.contab_expert_importuri;
DROP TRIGGER trg_contab_importuri_truncate ON public.contab_expert_importuri;
DROP TRIGGER trg_contab_linii_garda ON public.contab_expert_linii;
DROP TRIGGER trg_contab_linii_imuabil ON public.contab_expert_linii;
DROP TRIGGER trg_contab_linii_truncate ON public.contab_expert_linii;
DROP TRIGGER trg_contab_santier_map_imuabil ON public.contab_santier_map;
DROP TRIGGER trg_contab_santier_map_truncate ON public.contab_santier_map;
-- 2. coloana înapoi, numele copiate 1:1, copiile scoase (trigger-ul de imutabilitate al _persoane oprit DOAR pe durata ștergerii, apoi repornit)
ALTER TABLE public.contab_expert_linii ADD COLUMN persoana_nume text;
DO $nume$
DECLARE v_n bigint; v_c bigint;
BEGIN
  UPDATE public.contab_expert_linii l SET persoana_nume = p.persoana_nume FROM public.contab_expert_linii_persoane p WHERE p.linie_id = l.id;
  GET DIAGNOSTICS v_c = ROW_COUNT;
  SELECT count(*) INTO v_n FROM public.contab_expert_linii_persoane;
  IF v_c <> v_n OR (SELECT count(*) FROM public.contab_expert_linii l JOIN public.contab_expert_linii_persoane p ON p.linie_id = l.id AND p.persoana_nume = l.persoana_nume) <> v_n THEN
    RAISE EXCEPTION '20270208b revenire: copierea inapoi a numelor nu e 1:1 (% / %)', v_c, v_n;
  END IF;
  ALTER TABLE public.contab_expert_linii_persoane DISABLE TRIGGER trg_contab_linii_persoane_imuabil;
  DELETE FROM public.contab_expert_linii_persoane;
  ALTER TABLE public.contab_expert_linii_persoane ENABLE ALWAYS TRIGGER trg_contab_linii_persoane_imuabil;
  ALTER TABLE public.contab_expert_audit DISABLE TRIGGER trg_contab_audit_imuabil;
  DELETE FROM public.contab_expert_audit a WHERE a.identitate_tehnica = 'migrare:20270208b';
  ALTER TABLE public.contab_expert_audit ENABLE ALWAYS TRIGGER trg_contab_audit_imuabil;
  RAISE NOTICE '20270208b revenire: % nume copiate inapoi, copiile si randul de audit scoase', v_c;
END $nume$;
CREATE INDEX idx_contab_linii_persoana ON public.contab_expert_linii USING btree (persoana_nume);
-- 3. politicile vechi VERBATIM (dump-ul clonei 176), cele noi scoase
DROP POLICY contab_expert_importuri_select ON public.contab_expert_importuri;
DROP POLICY contab_expert_linii_select ON public.contab_expert_linii;
CREATE POLICY "citire autentificati" ON public.contab_expert_importuri FOR SELECT TO authenticated USING ((auth.uid() IS NOT NULL));
CREATE POLICY "citire linii nesensibile" ON public.contab_expert_linii FOR SELECT TO authenticated USING ((persoana_nume IS NULL));
CREATE POLICY "citire linii salariale doar salarii" ON public.contab_expert_linii FOR SELECT TO authenticated USING (((persoana_nume IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM public.profiles p
  WHERE ((p.id = auth.uid()) AND ((p.is_owner = true) OR (p.can_access_salarii = true)))))));
CREATE POLICY "scriere autentificati mapare" ON public.contab_santier_map TO authenticated USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
-- 4. drepturile API de pe live
GRANT SELECT, INSERT, REFERENCES, DELETE, TRIGGER, UPDATE ON TABLE public.contab_expert_importuri, public.contab_expert_linii, public.contab_santier_map TO anon, authenticated;
GRANT ALL ON TABLE public.contab_expert_importuri, public.contab_expert_linii, public.contab_santier_map TO service_role;
GRANT ALL ON SEQUENCE public.contab_expert_importuri_id_seq, public.contab_expert_linii_id_seq TO authenticated, service_role;
-- 5. constrângerile, indexurile, NOT NULL ale etapei 1b scoase; UNIQUE(luna) la loc
ALTER TABLE public.contab_expert_importuri
  DROP CONSTRAINT contab_expert_importuri_societate_ck, DROP CONSTRAINT contab_expert_importuri_moneda_ck, DROP CONSTRAINT contab_expert_importuri_varianta_ck,
  DROP CONSTRAINT contab_expert_importuri_stare_ck, DROP CONSTRAINT contab_expert_importuri_sursa_ck, DROP CONSTRAINT contab_expert_importuri_regim_ck,
  DROP CONSTRAINT contab_expert_importuri_upload_ck, DROP CONSTRAINT contab_expert_importuri_luna_ck, DROP CONSTRAINT contab_expert_importuri_perioada_de_ck,
  DROP CONSTRAINT contab_expert_importuri_perioada_pana_ck, DROP CONSTRAINT contab_expert_importuri_final_ck, DROP CONSTRAINT contab_expert_importuri_legacy_ck,
  DROP CONSTRAINT contab_expert_importuri_snapshot_ck, DROP CONSTRAINT contab_expert_importuri_dovada_ck, DROP CONSTRAINT contab_expert_importuri_respins_ck,
  DROP CONSTRAINT contab_expert_importuri_invalid_ck, DROP CONSTRAINT contab_expert_importuri_hash_ck, DROP CONSTRAINT contab_expert_importuri_revizie_ck,
  ALTER COLUMN societate DROP NOT NULL, ALTER COLUMN moneda DROP NOT NULL, ALTER COLUMN sursa DROP NOT NULL, ALTER COLUMN stare DROP NOT NULL,
  ALTER COLUMN varianta DROP NOT NULL, ALTER COLUMN regim_venit DROP NOT NULL;
DROP INDEX public.contab_expert_importuri_activ_uq;
DROP INDEX public.contab_expert_importuri_revizie_uq;
DROP INDEX public.contab_expert_importuri_artefact_uq;
ALTER TABLE public.contab_expert_linii
  DROP CONSTRAINT contab_expert_linii_snapshot_ck, DROP CONSTRAINT contab_expert_linii_destinatie_ck, DROP CONSTRAINT contab_expert_linii_destinatie_proiect_ck,
  DROP CONSTRAINT contab_expert_linii_clasa_ck, DROP CONSTRAINT contab_expert_linii_hash_ck;
-- 6. iulie: coloanele noi din nou NULL; UNIQUE(luna); poarta închisă
UPDATE public.contab_expert_importuri SET societate = NULL, moneda = NULL, sursa = NULL, varianta = NULL, regim_venit = NULL, stare = NULL, revizie = NULL,
       perioada_de = NULL, perioada_pana = NULL, parser_versiune = NULL, reguli_versiune = NULL WHERE luna = DATE '2026-07-01';
ALTER TABLE public.contab_expert_importuri ADD CONSTRAINT contab_expert_importuri_luna_key UNIQUE (luna);
UPDATE public.contab_config_flux SET flux_nou_activ = false, actualizat_la = now() WHERE id = 1;

DO $post$
BEGIN
  IF (SELECT md5(coalesce(string_agg(l.id || '=' || l.persoana_nume, '|' ORDER BY l.id), '')) FROM public.contab_expert_linii l WHERE l.persoana_nume IS NOT NULL)
     || '#' || (SELECT count(*)::text FROM public.contab_expert_linii l WHERE l.persoana_nume IS NOT NULL)
     || '#' || (SELECT i.id || ':' || i.nr_linii || ':' || i.total_venit::text || ':' || i.total_cheltuiala::text FROM public.contab_expert_importuri i)
     || '#' || (SELECT md5(coalesce(string_agg(jsonb_build_object('id', l.id, 'import_id', l.import_id, 'nr_crt', l.nr_crt, 'document_nr', l.document_nr, 'document_data', l.document_data,
          'partener', l.partener, 'articol', l.articol, 'gestiune', l.gestiune, 'santier_text', l.santier_text, 'proiect_id', l.proiect_id, 'venit', l.venit, 'cheltuiala', l.cheltuiala,
          'cont', l.cont, 'tronson', l.tronson)::text, '|' ORDER BY l.id), '')) FROM public.contab_expert_linii l)
     IS DISTINCT FROM current_setting('gazpet.contab_rev_etalon')
     OR (SELECT count(*) FROM public.contab_expert_linii_persoane) <> 0 OR (SELECT count(*) FROM public.contab_expert_audit a WHERE a.identitate_tehnica = 'migrare:20270208b') <> 0
     OR EXISTS (SELECT 1 FROM public.contab_expert_importuri i WHERE i.stare IS NOT NULL OR i.sursa IS NOT NULL OR i.varianta IS NOT NULL OR i.societate IS NOT NULL OR i.revizie IS NOT NULL) THEN
    RAISE EXCEPTION '20270208b revenire: postconditie: numele / etalonul / iulie';
  END IF;
  IF (SELECT string_agg(c.relname || '.' || p.polname, ',' ORDER BY c.relname, p.polname COLLATE "C") FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
        WHERE c.relname IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map'))
        IS DISTINCT FROM 'contab_expert_importuri.citire autentificati,contab_expert_importuri.contab_expert_importuri_owner_all,contab_expert_linii.citire linii nesensibile,contab_expert_linii.citire linii salariale doar salarii,contab_expert_linii.contab_expert_linii_owner_all,contab_santier_map.citire autentificati,contab_santier_map.scriere autentificati mapare'
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid IN ('public.contab_expert_importuri'::regclass, 'public.contab_expert_linii'::regclass, 'public.contab_santier_map'::regclass))
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid IN ('public.contab_expert_importuri'::regclass, 'public.contab_expert_linii'::regclass) AND k.contype = 'c' AND k.conname LIKE 'contab\_expert\_%\_ck')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.contab_expert_importuri'::regclass AND k.conname = 'contab_expert_importuri_luna_key' AND k.contype = 'u')
     OR (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'contab_expert_importuri')
        IS DISTINCT FROM 'contab_expert_importuri_cerere_uq,contab_expert_importuri_luna_key,contab_expert_importuri_luna_stare_idx,contab_expert_importuri_pkey'
     OR (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'contab_expert_linii')
        IS DISTINCT FROM 'contab_expert_linii_cont_idx,contab_expert_linii_import_id_idx,contab_expert_linii_pkey,contab_expert_linii_proiect_id_idx,contab_expert_linii_sursa_id_uq,idx_contab_linii_persoana'
     OR (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = 'public.contab_expert_importuri'::regclass AND a.attnotnull AND a.attname IN ('societate', 'moneda', 'sursa', 'stare', 'varianta', 'regim_venit')) <> 0
     OR NOT has_table_privilege('authenticated', 'public.contab_expert_importuri', 'INSERT') OR NOT has_table_privilege('service_role', 'public.contab_expert_linii', 'TRUNCATE')
     OR NOT has_table_privilege('anon', 'public.contab_santier_map', 'UPDATE') OR NOT has_sequence_privilege('authenticated', 'public.contab_expert_linii_id_seq', 'USAGE')
     OR NOT EXISTS (SELECT 1 FROM public.contab_config_flux f WHERE f.id = 1 AND f.flux_nou_activ IS FALSE)
     OR (SELECT tgenabled FROM pg_trigger WHERE tgname = 'trg_contab_linii_persoane_imuabil') IS DISTINCT FROM 'A'
     OR (SELECT tgenabled FROM pg_trigger WHERE tgname = 'trg_contab_audit_imuabil') IS DISTINCT FROM 'A' THEN
    RAISE EXCEPTION '20270208b revenire: postconditie: politicile / trigger-ele / constrangerile / drepturile / poarta nu sunt cele de dupa 1a';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270208b_financiar_contab_expert_1b_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270208b revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270208b revenire: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
