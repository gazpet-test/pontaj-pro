-- Version 20270208130000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270208b_financiar_contab_expert_1b.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2; fără pasul „înainte” al runnerului în aceeași
--   tranzacție migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Lista OBIECTELOR revizuită: supabase/tests/20270208b_financiar_contab_expert_1b.l15.obiecte.tsv.
--   Preview (doar citire): supabase/tests/20270208b_financiar_contab_expert_1b_preview.sql. Dry-run pe clonă după aplicare (ROLLBACK):
--   supabase/tests/20270208b_financiar_contab_expert_1b_dryrun.sql. Proba locală: scripts/pglite/test_contab_expert_local.mjs.
-- LOCK-urile sunt scrise STATIC, la nivelul de sus, câte unul pe linie, în forma acceptată de runner; nimic dinamic.
-- 20270208b_financiar_contab_expert_1b — Financiar: importul WinMentor Expert v5.1, ETAPA 1b (RESTRICTIVĂ, §12) — se aplică DOAR în fereastra cu deploy-ul
--   edge-urilor noi + ecranul nou (PR2 / PR3); edge-ul vechi contab-expert-import (v12) rămâne fără drepturi de scriere după ea (stub 410 în aceeași fereastră).
--   CERE 20270208a aplicată EXACT (funcțiile ei, după amprente).
-- Precondiția ANTI-DRIFT (fail-closed, Copilot r5): inventarul contab_expert_importuri = EXACT etalonul (un singur rând, iulie 2026, fără coloanele noi
--   completate). Orice rând creat de v12 după etalon → refuz, cu review explicit, nu completare implicită.
-- Ce face:
--   1. Backfill iulie (legacy): societate GAZPET, moneda RON, sursa / varianta 'legacy', regim_venit 'expert_legacy', stare 'activ', revizie 1, perioada = luna
--      întreagă, parser 'legacy_v12', reguli 'legacy'. Totalurile și liniile ei rămân cum sunt (etalonul recomparat în $post$).
--   2. Excepția de migrare V04, în ordinea: iulie marcată legacy → copierea 1:1 a numelor din contab_expert_linii.persoana_nume în contab_expert_linii_persoane
--      (sub marcajul 'migrare_legacy', acceptat de trigger DOAR pentru un import legacy; precondiția „niciun rând în _persoane pentru acest import” verificată O
--      dată, înainte) → verificarea numărului (N = N) → DROP COLUMN persoana_nume (cu indexul și cele două politici vechi care o citeau). Copierea e un bloc al
--      migrării (nu o funcție): nu există NIMIC de șters, nimic nu rămâne apelabil la runtime.
--   3. NOT NULL + CHECK-urile §4.1 (scrise sigur la NULL), indexurile unice parțiale (un singur activ pe lună; revizia; artefactul ne-terminal), UNIQUE(luna) scos.
--   4. Trigger-ele §4.9 pe tabelele vechi: importuri (DELETE refuzat; INSERT doar din creeaza / tentativa; după 'procesare' doar câmpurile de tranziție, tranzițiile
--      din tabelul §3, fiecare doar sub marcajul operației ei), linii (INSERT doar la sigilare, pe un import în procesare; UPDATE / DELETE / TRUNCATE refuzate).
--   5. RLS restrânsă pe tabelele vechi (citirea = owner + financiar, prin contab_expert_citire()), politica ALL veche pe contab_santier_map eliminată, scrierea
--      prin API (anon / authenticated / service_role) REVOCATĂ pe cele trei tabele vechi și pe secvențele lor.
--   6. Poarta: contab_config_flux.flux_nou_activ = true → RPC-urile noi răspund.
-- Lock-uri (L14), statice, înaintea verificărilor de stare: ACCESS EXCLUSIVE pe contab_expert_importuri, contab_expert_linii, contab_santier_map,
--   contab_expert_linii_persoane, contab_config_flux; ocupat = 55P03, nimic schimbat.
-- Date: scrie DOAR rândul iulie (coloanele noi), copiile numelor în _persoane, poarta; șterge coloana persoana_nume (după copie verificată).
-- IZO_PORTI: neatins — doar tabelele / politicile / trigger-ele contab_* și contab_config_flux; nimic izo_* / executie_* / storage / profiles / schema.
-- Revenire: supabase/revenire/20270208b_financiar_contab_expert_1b_ROLLBACK.sql (pragul real V05: refuză dacă există vreun import sursa = 'upload';
--   după primul upload revenirea = oprire, flux_nou_activ = false, prin forward-fix).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270208b_financiar_contab_expert_1b:' || txid_current() THEN
    RAISE EXCEPTION '20270208b: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270208b: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270208b: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270208b: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270208b: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270208b: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  -- 20270208a aplicată: rolul, tabelele noi, funcțiile (lista exactă, 42) cu amprentele LIVRATE (md5 pe prosrc fără CR), poarta încă închisă
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'contab_owner') OR to_regclass('public.contab_config_flux') IS NULL OR to_regclass('public.contab_expert_linii_sursa') IS NULL
     OR to_regclass('public.contab_expert_linii_persoane') IS NULL OR to_regclass('public.contab_config_versiuni') IS NULL
     OR to_regprocedure('public.contab_expert_garda_op()') IS NULL OR to_regprocedure('public.contab_expert_refuz()') IS NULL OR to_regprocedure('public.contab_expert_citire()') IS NULL THEN
    RAISE EXCEPTION '20270208b: etapa 1a (20270208a) nu e aplicata; nimic schimbat';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\_%') <> 42 THEN
    RAISE EXCEPTION '20270208b: inventarul functiilor contab_ nu e cel al etapei 1a (42); nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM (VALUES
          -- >>> AMPRENTE 1A (verificate de scripts/pglite/test_contab_expert_local.mjs pe textul 20270208a)
          ('public.contab_expert_garda_op()', '7104b1ceef4f55f927f8d60ed7233944'),
          ('public.contab_expert_refuz()', '7a7d7f4218bd0546abefad95accfcd5a'),
          ('public.contab_expert_citire()', 'a16e722509fe8a78432d97d50e3139a5'),
          ('public.contab_expert_citire_persoane()', '3992a8415f0bd8fdee176574c1821fcc'),
          ('public.contab_expert_flux_activ()', 'ba0d1306e5763d0a0c6229aff8a56f5d'),
          ('public.contab_expert_importuri_garda()', '7879efdf75ce93ceaf7754f2dd4d388a')
          -- <<< AMPRENTE 1A
        ) a(semnatura, amprenta) LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']) THEN
    RAISE EXCEPTION '20270208b: functiile etapei 1a nu au amprentele livrate; nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.contab_config_flux f WHERE f.id = 1 AND f.flux_nou_activ IS FALSE) THEN RAISE EXCEPTION '20270208b: poarta e deja deschisa (reaplicare?); nimic schimbat'; END IF;
  -- forma de după 1a a tabelelor vechi: coloana persoana_nume încă există, UNIQUE(luna) și politicile vechi încă există, niciun trigger pe ele
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contab_expert_linii' AND column_name = 'persoana_nume')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.contab_expert_importuri'::regclass AND k.conname = 'contab_expert_importuri_luna_key')
     OR (SELECT string_agg(p.polname, ',' ORDER BY p.polname COLLATE "C") FROM pg_policy p WHERE p.polrelid = 'public.contab_expert_importuri'::regclass)
        IS DISTINCT FROM 'citire autentificati,contab_expert_importuri_owner_all'
     OR (SELECT string_agg(p.polname, ',' ORDER BY p.polname COLLATE "C") FROM pg_policy p WHERE p.polrelid = 'public.contab_expert_linii'::regclass)
        IS DISTINCT FROM 'citire linii nesensibile,citire linii salariale doar salarii,contab_expert_linii_owner_all'
     OR (SELECT string_agg(p.polname, ',' ORDER BY p.polname COLLATE "C") FROM pg_policy p WHERE p.polrelid = 'public.contab_santier_map'::regclass)
        IS DISTINCT FROM 'citire autentificati,scriere autentificati mapare'
     OR EXISTS (SELECT 1 FROM pg_trigger tg WHERE NOT tg.tgisinternal AND tg.tgrelid IN ('public.contab_expert_importuri'::regclass, 'public.contab_expert_linii'::regclass))
     OR EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.contab_expert_importuri'::regclass AND k.conname LIKE 'contab\_expert\_importuri\_%\_ck') THEN
    RAISE EXCEPTION '20270208b: tabelele vechi nu sunt in forma de dupa 1a (persoana_nume / UNIQUE(luna) / politicile vechi / fara trigger-e / fara CHECK-uri); nimic schimbat';
  END IF;
END $pre$;

-- ─── 0. Lock-urile, ÎNAINTEA verificărilor de date (L14); statice, câte unul pe linie ───────────────────────────────────────────────────────
LOCK TABLE public.contab_expert_importuri, public.contab_expert_linii, public.contab_santier_map, public.contab_expert_linii_persoane, public.contab_config_flux IN ACCESS EXCLUSIVE MODE NOWAIT;

-- ─── 1. Starea de dinainte, sub lock: etalonul iulie și precondiția anti-drift ─────────────────────────────────────────────────────────────
DO $stare$
DECLARE v_n bigint; v_np bigint;
BEGIN
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270208b: tabelele tinta obtinute la % ms de la BEGIN (NOWAIT)', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
  -- ANTI-DRIFT: exact un import, iulie 2026, fără coloanele noi completate, ȘI inventarul (identitatea importului + amprenta datelor lui) = ETALONUL înghețat de 1a
  -- în contab_config_flux.etalon_1a (nimic creat / recreat de v12 după etalon, nimic de la fluxul nou; Jakarinos #1293 r1 P1.6)
  SELECT count(*) INTO v_n FROM public.contab_expert_importuri;
  IF v_n <> 1 OR NOT EXISTS (SELECT 1 FROM public.contab_expert_importuri i WHERE i.luna = DATE '2026-07-01' AND i.stare IS NULL AND i.sursa IS NULL AND i.varianta IS NULL AND i.cerere_id IS NULL AND i.nr_linii > 0)
     OR EXISTS (SELECT 1 FROM public.contab_expert_linii l WHERE l.sursa_id IS NOT NULL OR l.hash_linie IS NOT NULL)
     OR (SELECT count(*) FROM public.contab_expert_linii_sursa) + (SELECT count(*) FROM public.contab_expert_linii_persoane) + (SELECT count(*) FROM public.contab_expert_derogari) <> 0 THEN
    RAISE EXCEPTION '20270208b: ANTI_DRIFT: inventarul contab_expert_importuri nu e etalonul (exact iulie 2026, neatinsa) sau exista date ale fluxului nou (% importuri); review explicit, nimic schimbat', v_n;
  END IF;
  -- amprenta = TOATE coloanele v12 ale importurilor și liniilor, JSON canonic, NULL explicit, sume exacte (aceeași expresie ca în 1a; Jakarinos r2 P1)
  IF (SELECT f.etalon_1a FROM public.contab_config_flux f WHERE f.id = 1) IS DISTINCT FROM coalesce((SELECT string_agg(i.id::text, ',' ORDER BY i.id) FROM public.contab_expert_importuri i), '') || ':' || md5(
    (SELECT coalesce(jsonb_agg(jsonb_build_array(i.id, i.luna, i.fisier_nume, i.storage_path, i.gmail_message_id, i.nr_linii, i.total_venit, i.total_cheltuiala,
                                                 (extract(epoch FROM i.importat_la) * 1000000)::bigint, i.importat_de) ORDER BY i.id), '[]'::jsonb)::text
       FROM public.contab_expert_importuri i)
    || '#' || (SELECT coalesce(jsonb_agg(jsonb_build_array(l.id, l.import_id, l.nr_crt, l.document_nr, l.document_data, l.partener, l.articol, l.gestiune, l.santier_text, l.proiect_id, l.venit, l.cheltuiala, l.cont, l.tronson, l.persoana_nume) ORDER BY l.id), '[]'::jsonb)::text
       FROM public.contab_expert_linii l)) THEN
    RAISE EXCEPTION '20270208b: ANTI_DRIFT: importul legacy sau liniile lui nu mai sunt cele inghetate de 1a (etalon_1a: identitate / continut diferit); review explicit, nimic schimbat';
  END IF;
  -- etalonul iulie: numărul de linii, sumele, numele (recomparat în $post$: identic, cu numele mutate 1:1)
  SELECT count(*) INTO v_np FROM public.contab_expert_linii l WHERE l.persoana_nume IS NOT NULL;
  PERFORM set_config('gazpet.contab_etalon', (SELECT i.id || ':' || i.nr_linii || ':' || i.total_venit::text || ':' || i.total_cheltuiala::text FROM public.contab_expert_importuri i)
    || '#' || (SELECT count(*) || ':' || coalesce(sum(l.venit), 0)::text || ':' || coalesce(sum(l.cheltuiala), 0)::text || ':' || v_np FROM public.contab_expert_linii l)
    || '#' || (SELECT md5(coalesce(string_agg(l.id || '=' || l.persoana_nume, '|' ORDER BY l.id), '')) FROM public.contab_expert_linii l WHERE l.persoana_nume IS NOT NULL)
    || '#' || (SELECT md5(coalesce(string_agg(jsonb_build_object('id', l.id, 'import_id', l.import_id, 'nr_crt', l.nr_crt, 'document_nr', l.document_nr, 'document_data', l.document_data,
          'partener', l.partener, 'articol', l.articol, 'gestiune', l.gestiune, 'santier_text', l.santier_text, 'proiect_id', l.proiect_id, 'venit', l.venit, 'cheltuiala', l.cheltuiala,
          'cont', l.cont, 'tronson', l.tronson)::text, '|' ORDER BY l.id), '')) FROM public.contab_expert_linii l), true);
  PERFORM set_config('gazpet.contab_np', v_np::text, true);
END $stare$;

-- ─── 2. Backfill iulie (legacy) + excepția de migrare V04 (copierea numelor, în ordinea cerută) ─────────────────────────────────────────────
DO $legacy$
DECLARE v_id bigint; v_np bigint; v_copiate bigint;
BEGIN
  SELECT i.id INTO v_id FROM public.contab_expert_importuri i WHERE i.luna = DATE '2026-07-01';
  -- (1) iulie marcată legacy (postgres e proprietarul tabelului: fără trigger încă, scrierea e a migrării)
  UPDATE public.contab_expert_importuri SET societate = 'GAZPET', moneda = 'RON', sursa = 'legacy', varianta = 'legacy', regim_venit = 'expert_legacy', stare = 'activ', revizie = 1,
         perioada_de = luna, perioada_pana = (luna + interval '1 month - 1 day')::date, parser_versiune = 'legacy_v12', reguli_versiune = 'legacy'
   WHERE id = v_id;
  -- (2) precondiția copierii, O dată, înainte: niciun rând în _persoane pentru acest import
  IF EXISTS (SELECT 1 FROM public.contab_expert_linii_persoane p JOIN public.contab_expert_linii l ON l.id = p.linie_id WHERE l.import_id = v_id) THEN
    RAISE EXCEPTION '20270208b: _persoane are deja randuri pentru importul legacy; nimic schimbat';
  END IF;
  v_np := current_setting('gazpet.contab_np')::bigint;
  PERFORM set_config('contab.op', 'migrare_legacy', true);
  INSERT INTO public.contab_expert_linii_persoane (linie_id, persoana_nume)
  SELECT l.id, l.persoana_nume FROM public.contab_expert_linii l WHERE l.import_id = v_id AND l.persoana_nume IS NOT NULL ORDER BY l.id;
  GET DIAGNOSTICS v_copiate = ROW_COUNT;
  PERFORM set_config('contab.op', '', true);
  -- (3) N = N și 1:1 pe conținut
  IF v_copiate <> v_np OR (SELECT count(*) FROM public.contab_expert_linii_persoane p JOIN public.contab_expert_linii l ON l.id = p.linie_id WHERE l.import_id = v_id AND l.persoana_nume = p.persoana_nume) <> v_np THEN
    RAISE EXCEPTION '20270208b: copierea numelor legacy nu e 1:1 (% copiate, % asteptate)', v_copiate, v_np;
  END IF;
  INSERT INTO public.contab_expert_audit (import_id, actiune, actor, identitate_tehnica, detalii)
  VALUES (v_id, 'migrare_legacy', NULL, 'migrare:20270208b', jsonb_build_object('nume_mutate', v_copiate, 'stare', 'activ', 'varianta', 'legacy'));
  RAISE NOTICE '20270208b: iulie (id %) marcata legacy, % nume mutate in _persoane', v_id, v_copiate;
END $legacy$;
-- (4) coloana se elimină, cu indexul ei și cele două politici vechi care o citeau (RLS-ul nou urmează mai jos)
DROP POLICY "citire linii nesensibile" ON public.contab_expert_linii;
DROP POLICY "citire linii salariale doar salarii" ON public.contab_expert_linii;
ALTER TABLE public.contab_expert_linii DROP COLUMN persoana_nume;

-- ─── 3. NOT NULL + CHECK-urile §4.1 (sigure la NULL), unicitățile noi, UNIQUE(luna) scos ───────────────────────────────────────────────────
ALTER TABLE public.contab_expert_importuri
  ALTER COLUMN societate SET NOT NULL, ALTER COLUMN moneda SET NOT NULL, ALTER COLUMN sursa SET NOT NULL, ALTER COLUMN stare SET NOT NULL,
  ALTER COLUMN varianta SET NOT NULL, ALTER COLUMN regim_venit SET NOT NULL,
  ADD CONSTRAINT contab_expert_importuri_societate_ck CHECK (societate = 'GAZPET'),
  ADD CONSTRAINT contab_expert_importuri_moneda_ck CHECK (moneda = 'RON'),
  ADD CONSTRAINT contab_expert_importuri_varianta_ck CHECK (varianta IN ('intermediar', 'final', 'legacy')),
  ADD CONSTRAINT contab_expert_importuri_stare_ck CHECK (stare IN ('procesare', 'invalid', 'propus', 'activ', 'respins', 'depasit', 'inlocuit')),
  ADD CONSTRAINT contab_expert_importuri_sursa_ck CHECK (sursa IN ('upload', 'legacy')),
  ADD CONSTRAINT contab_expert_importuri_regim_ck CHECK (regim_venit IN ('erp', 'expert_legacy')),
  ADD CONSTRAINT contab_expert_importuri_upload_ck CHECK (sursa <> 'upload' OR (perioada_de IS NOT NULL AND perioada_pana IS NOT NULL AND cerere_id IS NOT NULL AND cerere_payload_hash IS NOT NULL
      AND sha256_fisier IS NOT NULL AND parser_versiune IS NOT NULL AND reguli_versiune IS NOT NULL AND propus_de IS NOT NULL AND storage_path IS NOT NULL)),
  ADD CONSTRAINT contab_expert_importuri_luna_ck CHECK (luna = date_trunc('month', luna)::date),
  ADD CONSTRAINT contab_expert_importuri_perioada_de_ck CHECK (perioada_de IS NULL OR perioada_de = luna),
  ADD CONSTRAINT contab_expert_importuri_perioada_pana_ck CHECK (perioada_pana IS NULL OR (perioada_pana >= luna AND perioada_pana <= (luna + interval '1 month - 1 day')::date)),
  ADD CONSTRAINT contab_expert_importuri_final_ck CHECK (varianta NOT IN ('final', 'legacy') OR perioada_pana = (luna + interval '1 month - 1 day')::date),
  ADD CONSTRAINT contab_expert_importuri_legacy_ck CHECK ((varianta = 'legacy') = (sursa = 'legacy') AND (sursa = 'legacy') = (regim_venit = 'expert_legacy')),
  ADD CONSTRAINT contab_expert_importuri_snapshot_ck CHECK (stare NOT IN ('propus', 'activ', 'inlocuit') OR sursa = 'legacy' OR (snapshot_hash IS NOT NULL AND config_versiune_id IS NOT NULL AND sigilat_la IS NOT NULL)),
  ADD CONSTRAINT contab_expert_importuri_dovada_ck CHECK (stare NOT IN ('activ', 'inlocuit') OR sursa = 'legacy' OR (review_hash_activat IS NOT NULL AND context_aprobare IS NOT NULL AND activat_de IS NOT NULL AND activat_la IS NOT NULL AND revizie IS NOT NULL)),
  ADD CONSTRAINT contab_expert_importuri_respins_ck CHECK (stare <> 'respins' OR (respins_de IS NOT NULL AND respins_la IS NOT NULL AND respins_motiv IS NOT NULL)),
  ADD CONSTRAINT contab_expert_importuri_invalid_ck CHECK (stare <> 'invalid' OR (invalid_motiv IS NOT NULL AND invalidat_de_tehnic IS NOT NULL)),
  ADD CONSTRAINT contab_expert_importuri_hash_ck CHECK ((sha256_fisier IS NULL OR sha256_fisier ~ '^[0-9a-f]{64}$') AND (snapshot_hash IS NULL OR snapshot_hash ~ '^[0-9a-f]{64}$') AND (review_hash_activat IS NULL OR review_hash_activat ~ '^[0-9a-f]{64}$')),
  ADD CONSTRAINT contab_expert_importuri_revizie_ck CHECK (revizie IS NULL OR revizie >= 1),
  DROP CONSTRAINT contab_expert_importuri_luna_key;
CREATE UNIQUE INDEX contab_expert_importuri_activ_uq ON public.contab_expert_importuri (societate, luna) WHERE stare = 'activ';
CREATE UNIQUE INDEX contab_expert_importuri_revizie_uq ON public.contab_expert_importuri (societate, luna, varianta, revizie) WHERE revizie IS NOT NULL;
CREATE UNIQUE INDEX contab_expert_importuri_artefact_uq ON public.contab_expert_importuri (societate, luna, varianta, sha256_fisier) WHERE stare IN ('procesare', 'propus');
ALTER TABLE public.contab_expert_linii
  ADD CONSTRAINT contab_expert_linii_snapshot_ck CHECK ((sursa_id IS NULL) = (rand_fizic IS NULL) AND (sursa_id IS NULL) = (hash_linie IS NULL) AND (sursa_id IS NULL) = (categorie_bruta IS NULL) AND (sursa_id IS NULL) = (clasa IS NULL)),
  ADD CONSTRAINT contab_expert_linii_destinatie_ck CHECK (destinatie_tip IS NULL OR destinatie_tip IN ('proiect', 'parc_auto', 'investitii', 'centru_intern', 'exclus')),
  ADD CONSTRAINT contab_expert_linii_destinatie_proiect_ck CHECK ((destinatie_tip IS NOT DISTINCT FROM 'proiect') = (destinatie_proiect_id IS NOT NULL)),  -- sigur la NULL (Jakarinos r3 P2)
  ADD CONSTRAINT contab_expert_linii_clasa_ck CHECK (clasa IS NULL OR clasa IN ('cost', 'stoc_consumat', 'investitie', 'finantare', 'avans', 'exclus', 'de_clarificat')),
  ADD CONSTRAINT contab_expert_linii_hash_ck CHECK (hash_linie IS NULL OR hash_linie ~ '^[0-9a-f]{64}$');

-- ─── 4. Trigger-ele §4.9 pe tabelele vechi ──────────────────────────────────────────────────────────────────────────────────────────────────
-- importuri: funcția contab_expert_importuri_garda e livrată de 1a (deținută de contab_owner, ca celelalte trigger-e); aici se leagă
CREATE TRIGGER trg_contab_importuri_garda BEFORE INSERT OR UPDATE OR DELETE ON public.contab_expert_importuri FOR EACH ROW EXECUTE FUNCTION public.contab_expert_importuri_garda();
CREATE TRIGGER trg_contab_importuri_truncate BEFORE TRUNCATE ON public.contab_expert_importuri FOR EACH STATEMENT EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_linii_garda BEFORE INSERT ON public.contab_expert_linii FOR EACH ROW EXECUTE FUNCTION public.contab_expert_garda_op('sigileaza', 'procesare', 'import_id');
CREATE TRIGGER trg_contab_linii_imuabil BEFORE UPDATE OR DELETE ON public.contab_expert_linii FOR EACH ROW EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_linii_truncate BEFORE TRUNCATE ON public.contab_expert_linii FOR EACH STATEMENT EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_santier_map_imuabil BEFORE INSERT OR UPDATE OR DELETE ON public.contab_santier_map FOR EACH ROW EXECUTE FUNCTION public.contab_expert_refuz();
CREATE TRIGGER trg_contab_santier_map_truncate BEFORE TRUNCATE ON public.contab_santier_map FOR EACH STATEMENT EXECUTE FUNCTION public.contab_expert_refuz();

-- ─── 5. RLS restrânsă + scrierea prin API revocată pe tabelele vechi; poarta deschisă ────────────────────────────────────────────────────────
DROP POLICY "citire autentificati" ON public.contab_expert_importuri;
DROP POLICY "scriere autentificati mapare" ON public.contab_santier_map;
CREATE POLICY contab_expert_importuri_select ON public.contab_expert_importuri FOR SELECT TO authenticated USING (public.contab_expert_citire());
CREATE POLICY contab_expert_linii_select ON public.contab_expert_linii FOR SELECT TO authenticated USING (public.contab_expert_citire());
REVOKE ALL ON TABLE public.contab_expert_importuri, public.contab_expert_linii, public.contab_santier_map FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.contab_expert_importuri, public.contab_expert_linii, public.contab_santier_map TO authenticated;
REVOKE ALL ON SEQUENCE public.contab_expert_importuri_id_seq, public.contab_expert_linii_id_seq FROM PUBLIC, anon, authenticated, service_role;
-- trigger-ele trag și sub session_replication_role = replica (ca 20261102a)
ALTER TABLE public.contab_expert_importuri ENABLE ALWAYS TRIGGER trg_contab_importuri_garda;
ALTER TABLE public.contab_expert_importuri ENABLE ALWAYS TRIGGER trg_contab_importuri_truncate;
ALTER TABLE public.contab_expert_linii ENABLE ALWAYS TRIGGER trg_contab_linii_garda;
ALTER TABLE public.contab_expert_linii ENABLE ALWAYS TRIGGER trg_contab_linii_imuabil;
ALTER TABLE public.contab_expert_linii ENABLE ALWAYS TRIGGER trg_contab_linii_truncate;
ALTER TABLE public.contab_santier_map ENABLE ALWAYS TRIGGER trg_contab_santier_map_imuabil;
ALTER TABLE public.contab_santier_map ENABLE ALWAYS TRIGGER trg_contab_santier_map_truncate;
UPDATE public.contab_config_flux SET flux_nou_activ = true, actualizat_la = now() WHERE id = 1;

-- ─── 6. Postcondițiile ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE v_id bigint; v_np bigint; v_tg text;
BEGIN
  -- iulie legacy, activă, cu câmpurile cerute; etalonul (linii, sume, numele mutate 1:1) identic
  SELECT i.id INTO v_id FROM public.contab_expert_importuri i WHERE i.luna = DATE '2026-07-01';
  v_np := current_setting('gazpet.contab_np')::bigint;
  IF (SELECT count(*) FROM public.contab_expert_importuri) <> 1
     OR NOT EXISTS (SELECT 1 FROM public.contab_expert_importuri i WHERE i.id = v_id AND i.societate = 'GAZPET' AND i.moneda = 'RON' AND i.sursa = 'legacy' AND i.varianta = 'legacy'
                      AND i.regim_venit = 'expert_legacy' AND i.stare = 'activ' AND i.revizie = 1 AND i.perioada_de = i.luna AND i.perioada_pana = DATE '2026-07-31'
                      AND i.parser_versiune = 'legacy_v12' AND i.reguli_versiune = 'legacy' AND i.cerere_id IS NULL AND i.snapshot_hash IS NULL AND i.review_hash_activat IS NULL)
     OR (SELECT i.id || ':' || i.nr_linii || ':' || i.total_venit::text || ':' || i.total_cheltuiala::text FROM public.contab_expert_importuri i)
        || '#' || (SELECT count(*) || ':' || coalesce(sum(l.venit), 0)::text || ':' || coalesce(sum(l.cheltuiala), 0)::text || ':' || v_np FROM public.contab_expert_linii l)
        || '#' || (SELECT md5(coalesce(string_agg(p.linie_id || '=' || p.persoana_nume, '|' ORDER BY p.linie_id), '')) FROM public.contab_expert_linii_persoane p)
        || '#' || (SELECT md5(coalesce(string_agg(jsonb_build_object('id', l.id, 'import_id', l.import_id, 'nr_crt', l.nr_crt, 'document_nr', l.document_nr, 'document_data', l.document_data,
              'partener', l.partener, 'articol', l.articol, 'gestiune', l.gestiune, 'santier_text', l.santier_text, 'proiect_id', l.proiect_id, 'venit', l.venit, 'cheltuiala', l.cheltuiala,
              'cont', l.cont, 'tronson', l.tronson)::text, '|' ORDER BY l.id), '')) FROM public.contab_expert_linii l)
        IS DISTINCT FROM current_setting('gazpet.contab_etalon')
     OR (SELECT count(*) FROM public.contab_expert_linii_persoane) <> v_np
     OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contab_expert_linii' AND column_name = 'persoana_nume') THEN
    RAISE EXCEPTION '20270208b: postconditie: iulie legacy / etalonul / numele mutate 1:1 / coloana persoana_nume';
  END IF;
  -- constrângerile și indexurile noi; UNIQUE(luna) scos; NOT NULL
  IF EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.contab_expert_importuri'::regclass AND k.conname = 'contab_expert_importuri_luna_key')
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.contab_expert_importuri'::regclass AND k.contype = 'c' AND k.conname LIKE 'contab\_expert\_importuri\_%\_ck') <> 18
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.contab_expert_linii'::regclass AND k.contype = 'c' AND k.conname LIKE 'contab\_expert\_linii\_%\_ck') <> 5
     OR (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'contab_expert_importuri')
        IS DISTINCT FROM 'contab_expert_importuri_activ_uq,contab_expert_importuri_artefact_uq,contab_expert_importuri_cerere_uq,contab_expert_importuri_luna_stare_idx,contab_expert_importuri_pkey,contab_expert_importuri_revizie_uq'
     OR (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = 'contab_expert_linii')
        IS DISTINCT FROM 'contab_expert_linii_cont_idx,contab_expert_linii_import_id_idx,contab_expert_linii_pkey,contab_expert_linii_proiect_id_idx,contab_expert_linii_sursa_id_uq'
     OR (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = 'public.contab_expert_importuri'::regclass AND a.attnotnull AND a.attname IN ('societate', 'moneda', 'sursa', 'stare', 'varianta', 'regim_venit')) <> 6 THEN
    RAISE EXCEPTION '20270208b: postconditie: constrangerile / indexurile / NOT NULL pe tabelele vechi';
  END IF;
  -- trigger-ele EXACTE pe tabelele vechi (toate ENABLE ALWAYS)
  SELECT string_agg(c.relname || '.' || tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text || ':' || tg.tgnargs, ',' ORDER BY c.relname, tg.tgname COLLATE "C") INTO v_tg
    FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid WHERE NOT tg.tgisinternal AND c.relname IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map');
  IF v_tg IS DISTINCT FROM 'contab_expert_importuri.trg_contab_importuri_garda:contab_expert_importuri_garda():31:A:0,contab_expert_importuri.trg_contab_importuri_truncate:contab_expert_refuz():34:A:0,'
     || 'contab_expert_linii.trg_contab_linii_garda:contab_expert_garda_op():7:A:3,contab_expert_linii.trg_contab_linii_imuabil:contab_expert_refuz():27:A:0,contab_expert_linii.trg_contab_linii_truncate:contab_expert_refuz():34:A:0,'
     || 'contab_santier_map.trg_contab_santier_map_imuabil:contab_expert_refuz():31:A:0,contab_santier_map.trg_contab_santier_map_truncate:contab_expert_refuz():34:A:0' THEN
    RAISE EXCEPTION '20270208b: postconditie: trigger-ele tabelelor vechi nu sunt cele 7 livrate: %', coalesce(v_tg, '-');
  END IF;
  -- RLS și drepturile tabelelor vechi: citirea prin contab_expert_citire(), nicio scriere pentru API; politicile owner_all rămân
  IF (SELECT string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polroles::regrole[]::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), ',' ORDER BY c.relname, p.polname COLLATE "C")
        FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relname IN ('contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map'))
     IS DISTINCT FROM 'contab_expert_importuri.contab_expert_importuri_owner_all:*:{contab_owner}:true,contab_expert_importuri.contab_expert_importuri_select:r:{authenticated}:contab_expert_citire(),'
       || 'contab_expert_linii.contab_expert_linii_owner_all:*:{contab_owner}:true,contab_expert_linii.contab_expert_linii_select:r:{authenticated}:contab_expert_citire(),'
       || 'contab_santier_map.citire autentificati:r:{authenticated}:(auth.uid() IS NOT NULL)'
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map']) t(n), unnest(ARRAY['anon', 'authenticated', 'service_role']) r(n)
                 WHERE has_table_privilege(r.n, 'public.' || t.n, 'INSERT') OR has_table_privilege(r.n, 'public.' || t.n, 'UPDATE') OR has_table_privilege(r.n, 'public.' || t.n, 'DELETE')
                    OR has_table_privilege(r.n, 'public.' || t.n, 'TRUNCATE') OR has_table_privilege(r.n, 'public.' || t.n, 'REFERENCES') OR has_table_privilege(r.n, 'public.' || t.n, 'TRIGGER')
                    OR (r.n = 'anon' AND has_table_privilege(r.n, 'public.' || t.n, 'SELECT')))
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['contab_expert_importuri', 'contab_expert_linii', 'contab_santier_map']) t(n) WHERE NOT has_table_privilege('authenticated', 'public.' || t.n, 'SELECT'))
     OR EXISTS (SELECT 1 FROM pg_class s WHERE s.relnamespace = 'public'::regnamespace AND s.relkind = 'S' AND s.relname IN ('contab_expert_importuri_id_seq', 'contab_expert_linii_id_seq')
                 AND (has_sequence_privilege('authenticated', s.oid, 'USAGE') OR has_sequence_privilege('service_role', s.oid, 'USAGE') OR has_sequence_privilege('anon', s.oid, 'USAGE')))
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.contab_expert_importuri'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity)
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.contab_expert_linii'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity) THEN
    RAISE EXCEPTION '20270208b: postconditie: RLS / drepturile tabelelor vechi';
  END IF;
  -- poarta deschisă, nimic altceva scris în tabelele noi (în afara copiilor numelor și a rândului de audit)
  IF NOT EXISTS (SELECT 1 FROM public.contab_config_flux f WHERE f.id = 1 AND f.flux_nou_activ IS TRUE AND f.automat_profile_id IS NULL)
     OR (SELECT count(*) FROM public.contab_expert_audit) <> 1 OR (SELECT count(*) FROM public.contab_expert_linii_sursa) + (SELECT count(*) FROM public.contab_expert_derogari) <> 0
     OR NOT public.contab_expert_flux_activ() THEN
    RAISE EXCEPTION '20270208b: postconditie: poarta / audit / tabelele noi';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270208b_financiar_contab_expert_1b:' || txid_current() THEN
    RAISE EXCEPTION '20270208b: garda final invalida';
  END IF;
  RAISE NOTICE '20270208b: sfarsit la % ms de la BEGIN, % ms de la obtinerea tabelelor tinta', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
