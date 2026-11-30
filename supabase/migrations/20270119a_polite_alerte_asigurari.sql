-- Version 20270119120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270119a_polite_alerte_asigurari.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al runnerului
--   în aceeași tranzacție, migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă
--   (scripts/livrare_l15_manifest.sh --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai
--   runnerului): supabase/tests/20270119a_polite_alerte_asigurari.l15.obiecte.tsv. Dry-run pe clonă după aplicare (ROLLBACK):
--   supabase/tests/20270119a_polite_alerte_asigurari_dryrun.sql.
-- 20270119a_polite_alerte_asigurari — Alertele polițelor (20261205a): departamentul nou „asigurari” în lista de destinatari (cererea owner-ului
--   din 29.11.2026: responsabilul care urmărește TOATE asigurările primește alertele de expirare ale tuturor polițelor).
-- Ce face:
--   1. polite_alerte_destinatari: CHECK-ul polite_alerte_destinatari_departament_check (același nume) primește 'asigurari'; CHECK nou
--      polite_dest_asigurari_check: pe Asigurări adresa e OBLIGATORIE (departament <> 'asigurari' OR email IS NOT NULL). Felul rămâne
--      păzit de polite_dest_fel_check (neschimbat): pe Asigurări e permis doar fel = 'adresa'; adresa doar @gazpet.ro (polite_dest_email_check).
--   2. polite_alerte_jurnal: CHECK-ul polite_alerte_jurnal_departamente_check (același nume) primește 'asigurari' — rezervarea / proba scriu
--      în jurnal departamentele destinatarului; fără el, un destinatar Asigurări ar face să pice rezervarea zilnică.
--   Funcțiile alertei (fn_polite_alerte_calculeaza / _proba / _rezerva / _marcheaza / _reconciliaza / _opreste_vechi) NU filtrează pe o listă de
--   departamente și NU se schimbă: corpurile lor sunt verificate (md5) înainte și după. fn_polite_alerte_rezerva pune notificarea unui
--   destinatar doar-Asigurări pe ramura ELSE existentă (modul Administrativ, link /administrativ).
-- Ce NU face: nu mută niciun destinatar (rândul existent se mută pe Asigurări prin DML separat, cu acordul owner-ului), nu schimbă drepturi,
--   politici, triggere sau funcții, nu atinge date.
-- Lock-uri (L06): ACCESS EXCLUSIVE NOWAIT pe public.polite_alerte_destinatari + public.polite_alerte_jurnal, ÎNTR-O singură instrucțiune
--   (ocupat = ambele eliberate la reîncercare), luat ÎNAINTEA verificărilor de stare (L14), cu bugetul de 1 s de la prima încercare (blocul
--   $lock$); ocupat peste buget = 55P03, nimic schimbat. Migrarea nu așteaptă niciun lock: cronul / proba / ecranul (care iau lacătul consultativ
--   al jurnalului, apoi citesc lista și scriu jurnalul) fie termină înainte, fie așteaptă migrarea (< 5 s).
-- GĂRZILE DE TIMP: plafonul tranzacției = 5000 ms pus de runner înainte de BEGIN (verificat în $pre$), bugetul de lock 1 s, lock_timeout 100 ms
--   (lock-urile implicite), garda finală a runnerului (PLAFON_TIMP + LOCK_TINUT).
-- Ordinea livrării: (1) această migrare, (2) merge (ecranul + textele mailului), (3) deploy polite-alerte-mail (textele comune _shared/polite.mjs).
--   Ecranul nou înaintea BD-ului: adăugarea pe Asigurări e refuzată de CHECK (mesaj „încă neactiv”), restul listei merge ca azi.
-- Revenire: supabase/revenire/20270119a_polite_alerte_asigurari_ROLLBACK.sql (refuză cât există destinatari Asigurări sau rânduri de jurnal
--   cu Asigurări). Revenirea 20261205a refuză cât timp 20270119a e aplicată (amprenta ei acoperă CHECK-urile tabelelor): întâi se revine 20270119a.
-- Probe: scripts/pglite/test_polite_alerte_asigurari_local.mjs (pe 20261205a reală; pașii L15 v2 reali; refuzuri, revenire, mutanți).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270119a_polite_alerte_asigurari:' || txid_current() THEN
    RAISE EXCEPTION '20270119a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270119a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270119a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270119a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270119a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20261225a / 20270109a / 20270111a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270119a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.polite_alerte_destinatari') IS NULL OR to_regclass('public.polite_alerte_jurnal') IS NULL THEN
    RAISE EXCEPTION '20270119a: lipsesc polite_alerte_destinatari / polite_alerte_jurnal (20261205a neaplicata?)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'polite_dest_asigurari_check') THEN
    RAISE EXCEPTION '20270119a: polite_dest_asigurari_check exista deja (reaplicare)';
  END IF;
END $pre$;

-- ─── 0. Lock-ul, ÎNAINTEA verificărilor de stare (L14): o singură instrucțiune pe ambele tabele, NOWAIT, bugetul 1 s de la PRIMA încercare
--     (șablonul 20270111a); momentul în gazpet.lock_puternic_la pentru LOCK_TINUT. O încercare picată eliberează ce a luat (sub-tranzacția
--     blocului EXCEPTION), deci nu ținem niciodată un tabel așteptându-l pe celălalt. Lock-urile IMPLICITE de după = lock_timeout. ──
DO $lock$
DECLARE v_incercari integer := 0; v_t0 timestamptz := clock_timestamp(); v_buget constant interval := interval '1 second';
BEGIN
  LOOP
    IF clock_timestamp() >= v_t0 + v_buget THEN
      RAISE EXCEPTION '20270119a: BUGET_LOCK: polite_alerte_destinatari / polite_alerte_jurnal ocupate; % incercari, % ms de la prima incercare (bugetul e 1 s de la prima incercare; % ms de la BEGIN); nimic schimbat',
        v_incercari, round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), round(extract(epoch FROM clock_timestamp() - now()) * 1000) USING ERRCODE = '55P03';
    END IF;
    v_incercari := v_incercari + 1;
    BEGIN
      LOCK TABLE public.polite_alerte_destinatari, public.polite_alerte_jurnal IN ACCESS EXCLUSIVE MODE NOWAIT;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM pg_sleep(0.05);
    END;
  END LOOP;
  IF clock_timestamp() >= v_t0 + v_buget THEN
    RAISE EXCEPTION '20270119a: BUGET_LOCK: lock-urile obtinute abia la % ms de la prima incercare (% incercari; bugetul e 1 s de la prima incercare; % ms de la BEGIN); nimic schimbat',
      round(extract(epoch FROM clock_timestamp() - v_t0) * 1000), v_incercari, round(extract(epoch FROM clock_timestamp() - now()) * 1000) USING ERRCODE = '55P03';
  END IF;
  PERFORM set_config('gazpet.lock_puternic_la', round(extract(epoch FROM clock_timestamp()) * 1000000)::bigint::text, true);
  RAISE NOTICE '20270119a: lock la % ms de la BEGIN (% incercari, % ms de la prima incercare)',
    round(extract(epoch FROM clock_timestamp() - now()) * 1000), v_incercari, round(extract(epoch FROM clock_timestamp() - v_t0) * 1000);
END $lock$;

-- ─── 1. Starea EXACTĂ din 20261205a (sub lock): toate CHECK-urile ambelor tabele (nume + definiție deparsată), triggerele, funcțiile
--     care citesc / scriu tabelele (corp md5, fără CR). Orice altă stare = refuz cu ce diferă, nimic schimbat. ──
DO $stare$
DECLARE v_rau text; v_n integer;
BEGIN
  SELECT string_agg(coalesce(a.conname, '+' || c.conname), ', ' ORDER BY coalesce(a.conname, c.conname)) INTO v_rau
    FROM (VALUES
      -- >>> CHECK-URI 20261205a destinatari
       ('polite_alerte_destinatari_departament_check', 'CHECK ((departament = ANY (ARRAY[''financiar''::text, ''executie''::text, ''ofertare''::text, ''owner''::text])))')
      ,('polite_alerte_destinatari_fel_check', 'CHECK ((fel = ANY (ARRAY[''adresa''::text, ''sef_santier''::text, ''manager_proiect''::text, ''owneri''::text])))')
      ,('polite_alerte_destinatari_nume_check', 'CHECK (((nume IS NULL) OR ((length(btrim(nume)) >= 1) AND (length(btrim(nume)) <= 120))))')
      ,('polite_alerte_destinatari_observatii_check', 'CHECK (((observatii IS NULL) OR (length(observatii) <= 500)))')
      ,('polite_dest_email_check', 'CHECK (((email IS NULL) OR (email ~ ''^[a-z0-9._%+-]+@gazpet[.]ro$''::text)))')
      ,('polite_dest_fel_check', 'CHECK ((((fel = ''adresa''::text) AND (departament <> ''owner''::text)) OR ((departament = ''executie''::text) AND (fel = ANY (ARRAY[''sef_santier''::text, ''manager_proiect''::text])) AND (email IS NULL)) OR ((departament = ''owner''::text) AND (fel = ''owneri''::text) AND (email IS NULL))))')
      ,('polite_dest_tipuri_check', 'CHECK (((cardinality(tipuri) >= 1) AND (tipuri <@ ARRAY[''GBE''::text, ''CAR''::text, ''GPL''::text, ''avans''::text, ''altul''::text])))')
      -- <<< CHECK-URI 20261205a destinatari
    ) a(conname, def)
    FULL JOIN (SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
                WHERE conrelid = 'public.polite_alerte_destinatari'::regclass AND contype = 'c') c ON c.conname = a.conname
   WHERE a.conname IS NULL OR c.conname IS NULL OR a.def IS DISTINCT FROM c.def;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270119a: CHECK-urile polite_alerte_destinatari difera de 20261205a: %', v_rau; END IF;
  SELECT string_agg(coalesce(a.conname, '+' || c.conname), ', ' ORDER BY coalesce(a.conname, c.conname)) INTO v_rau
    FROM (VALUES
      -- >>> CHECK-URI 20261205a jurnal
       ('polite_alerte_jurnal_cheie_check', 'CHECK (((length(cheie) >= 1) AND (length(cheie) <= 400)))')
      ,('polite_alerte_jurnal_departamente_check', 'CHECK (((cardinality(departamente) >= 1) AND (departamente <@ ARRAY[''financiar''::text, ''executie''::text, ''ofertare''::text, ''owner''::text])))')
      ,('polite_alerte_jurnal_destinatar_email_check', 'CHECK (((destinatar_email IS NULL) OR (destinatar_email ~ ''^[a-z0-9._%+-]+@gazpet[.]ro$''::text)))')
      ,('polite_alerte_jurnal_eroare_check', 'CHECK (((eroare IS NULL) OR (eroare ~ ''^[a-z0-9_]{1,60}$''::text)))')
      ,('polite_alerte_jurnal_prag_check', 'CHECK ((prag ~ ''^(60|30|15|0|r[1-9][0-9]{0,3})$''::text))')
      ,('polite_alerte_jurnal_rand_check', 'CHECK ((jsonb_typeof(rand) = ''object''::text))')
      ,('polite_alerte_jurnal_resend_id_check', 'CHECK (((resend_id IS NULL) OR (resend_id ~ ''^[A-Za-z0-9_-]{1,100}$''::text)))')
      ,('polite_alerte_jurnal_stare_check', 'CHECK ((stare = ANY (ARRAY[''proba''::text, ''rezervat''::text, ''trimis''::text, ''necunoscut''::text, ''eroare''::text, ''fara_adresa''::text])))')
      ,('polite_alerte_jurnal_sursa_check', 'CHECK ((sursa = ANY (ARRAY[''contract''::text, ''registru''::text])))')
      ,('polite_jurnal_adresa_check', E'CHECK (\nCASE stare\n    WHEN \'fara_adresa\'::text THEN (destinatar_email IS NULL)\n    WHEN \'proba\'::text THEN true\n    ELSE (destinatar_email IS NOT NULL)\nEND)')
      -- <<< CHECK-URI 20261205a jurnal
    ) a(conname, def)
    FULL JOIN (SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
                WHERE conrelid = 'public.polite_alerte_jurnal'::regclass AND contype = 'c') c ON c.conname = a.conname
   WHERE a.conname IS NULL OR c.conname IS NULL OR a.def IS DISTINCT FROM c.def;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270119a: CHECK-urile polite_alerte_jurnal difera de 20261205a: %', v_rau; END IF;
  -- triggerele de azi: doar normalizarea pe listă (activă, BEFORE INSERT OR UPDATE pe rând = tgtype 23, funcția ei, fără WHEN / argumente);
  --   niciunul pe jurnal
  IF (SELECT string_agg(tgname::text || ':' || tgenabled::text || ':' || tgtype::text || ':' || tgfoid::regprocedure::text || ':' || (tgqual IS NULL)::text || ':' || tgnargs::text, ', ' ORDER BY tgname::text)
        FROM pg_trigger WHERE tgrelid = 'public.polite_alerte_destinatari'::regclass AND NOT tgisinternal)
       IS DISTINCT FROM 'trg_polite_dest_normalizeaza:O:23:fn_polite_dest_normalizeaza():true:0'
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.polite_alerte_jurnal'::regclass AND NOT tgisinternal) THEN
    RAISE EXCEPTION '20270119a: triggerele polite_alerte_destinatari / polite_alerte_jurnal difera de 20261205a';
  END IF;
  -- funcțiile care numesc tabelele (oricare schemă în afara catalogului): EXACT cele 6 din 20261205a, cu corpul livrat (fără CR). Una în plus
  --   (ex. cu o listă proprie de departamente) sau un corp schimbat = refuz: lista de departamente se revizuiește întâi acolo.
  SELECT string_agg(coalesce(a.fn, '+' || c.fn), ', ' ORDER BY coalesce(a.fn, c.fn)) INTO v_rau
    FROM (VALUES
      -- >>> FUNCTII 20261205a
       ('fn_polite_alerte_calculeaza(date)', '4a0953442fa0e7327abec562fa13e52a')
      ,('fn_polite_alerte_marcheaza(bigint[],text,text,text)', '5fbb17b8c296988eb033a6b942cb334d')
      ,('fn_polite_alerte_opreste_vechi()', '409cead2e3c6f4bd66b2801230a52598')
      ,('fn_polite_alerte_proba(date)', '2301feed75c3b6453f7c9364b6ecc3f5')
      ,('fn_polite_alerte_reconciliaza()', 'd45d0b3560ad74fdea55af443cab0c64')
      ,('fn_polite_alerte_rezerva(date)', '63141ac301aac7cdd56568b5a7cd5369')
      -- <<< FUNCTII 20261205a
    ) a(fn, corp_md5)
    FULL JOIN (SELECT p.oid::regprocedure::text AS fn, md5(replace(p.prosrc, chr(13), '')) AS corp_md5 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                  AND p.prosrc ~* '(polite_alerte_destinatari|polite_alerte_jurnal)') c ON c.fn = a.fn
   WHERE a.fn IS NULL OR c.fn IS NULL OR a.corp_md5 IS DISTINCT FROM c.corp_md5;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270119a: functiile care folosesc lista / jurnalul difera de 20261205a: %', v_rau; END IF;
  SELECT count(*) INTO v_n FROM public.polite_alerte_destinatari;
  RAISE NOTICE '20270119a: destinatari existenti (neatinsi): %', v_n;
END $stare$;

-- ─── 2. Departamentul nou: CHECK-urile cu același nume + adresa obligatorie pe Asigurări ─────────────────────────────────────────────
ALTER TABLE public.polite_alerte_destinatari DROP CONSTRAINT polite_alerte_destinatari_departament_check,
  ADD CONSTRAINT polite_alerte_destinatari_departament_check
  CHECK (departament = ANY (ARRAY['financiar'::text, 'executie'::text, 'ofertare'::text, 'owner'::text, 'asigurari'::text])),
  ADD CONSTRAINT polite_dest_asigurari_check CHECK (departament <> 'asigurari' OR email IS NOT NULL);
ALTER TABLE public.polite_alerte_jurnal DROP CONSTRAINT polite_alerte_jurnal_departamente_check,
  ADD CONSTRAINT polite_alerte_jurnal_departamente_check
  CHECK (cardinality(departamente) >= 1 AND departamente <@ ARRAY['financiar'::text, 'executie'::text, 'ofertare'::text, 'owner'::text, 'asigurari'::text]);

-- ─── 3. Postcondiții ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE v_rau text;
BEGIN
  SELECT string_agg(coalesce(a.conname, '+' || c.conname), ', ' ORDER BY coalesce(a.conname, c.conname)) INTO v_rau
    FROM (VALUES
      -- >>> CHECK-URI 20270119a destinatari
       ('polite_alerte_destinatari_departament_check', 'CHECK ((departament = ANY (ARRAY[''financiar''::text, ''executie''::text, ''ofertare''::text, ''owner''::text, ''asigurari''::text])))')
      ,('polite_alerte_destinatari_fel_check', 'CHECK ((fel = ANY (ARRAY[''adresa''::text, ''sef_santier''::text, ''manager_proiect''::text, ''owneri''::text])))')
      ,('polite_alerte_destinatari_nume_check', 'CHECK (((nume IS NULL) OR ((length(btrim(nume)) >= 1) AND (length(btrim(nume)) <= 120))))')
      ,('polite_alerte_destinatari_observatii_check', 'CHECK (((observatii IS NULL) OR (length(observatii) <= 500)))')
      ,('polite_dest_asigurari_check', 'CHECK (((departament <> ''asigurari''::text) OR (email IS NOT NULL)))')
      ,('polite_dest_email_check', 'CHECK (((email IS NULL) OR (email ~ ''^[a-z0-9._%+-]+@gazpet[.]ro$''::text)))')
      ,('polite_dest_fel_check', 'CHECK ((((fel = ''adresa''::text) AND (departament <> ''owner''::text)) OR ((departament = ''executie''::text) AND (fel = ANY (ARRAY[''sef_santier''::text, ''manager_proiect''::text])) AND (email IS NULL)) OR ((departament = ''owner''::text) AND (fel = ''owneri''::text) AND (email IS NULL))))')
      ,('polite_dest_tipuri_check', 'CHECK (((cardinality(tipuri) >= 1) AND (tipuri <@ ARRAY[''GBE''::text, ''CAR''::text, ''GPL''::text, ''avans''::text, ''altul''::text])))')
      -- <<< CHECK-URI 20270119a destinatari
    ) a(conname, def)
    FULL JOIN (SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
                WHERE conrelid = 'public.polite_alerte_destinatari'::regclass AND contype = 'c' AND convalidated) c ON c.conname = a.conname
   WHERE a.conname IS NULL OR c.conname IS NULL OR a.def IS DISTINCT FROM c.def;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270119a: postconditie: CHECK-urile polite_alerte_destinatari: %', v_rau; END IF;
  SELECT string_agg(coalesce(a.conname, '+' || c.conname), ', ' ORDER BY coalesce(a.conname, c.conname)) INTO v_rau
    FROM (VALUES
      -- >>> CHECK-URI 20270119a jurnal
       ('polite_alerte_jurnal_cheie_check', 'CHECK (((length(cheie) >= 1) AND (length(cheie) <= 400)))')
      ,('polite_alerte_jurnal_departamente_check', 'CHECK (((cardinality(departamente) >= 1) AND (departamente <@ ARRAY[''financiar''::text, ''executie''::text, ''ofertare''::text, ''owner''::text, ''asigurari''::text])))')
      ,('polite_alerte_jurnal_destinatar_email_check', 'CHECK (((destinatar_email IS NULL) OR (destinatar_email ~ ''^[a-z0-9._%+-]+@gazpet[.]ro$''::text)))')
      ,('polite_alerte_jurnal_eroare_check', 'CHECK (((eroare IS NULL) OR (eroare ~ ''^[a-z0-9_]{1,60}$''::text)))')
      ,('polite_alerte_jurnal_prag_check', 'CHECK ((prag ~ ''^(60|30|15|0|r[1-9][0-9]{0,3})$''::text))')
      ,('polite_alerte_jurnal_rand_check', 'CHECK ((jsonb_typeof(rand) = ''object''::text))')
      ,('polite_alerte_jurnal_resend_id_check', 'CHECK (((resend_id IS NULL) OR (resend_id ~ ''^[A-Za-z0-9_-]{1,100}$''::text)))')
      ,('polite_alerte_jurnal_stare_check', 'CHECK ((stare = ANY (ARRAY[''proba''::text, ''rezervat''::text, ''trimis''::text, ''necunoscut''::text, ''eroare''::text, ''fara_adresa''::text])))')
      ,('polite_alerte_jurnal_sursa_check', 'CHECK ((sursa = ANY (ARRAY[''contract''::text, ''registru''::text])))')
      ,('polite_jurnal_adresa_check', E'CHECK (\nCASE stare\n    WHEN \'fara_adresa\'::text THEN (destinatar_email IS NULL)\n    WHEN \'proba\'::text THEN true\n    ELSE (destinatar_email IS NOT NULL)\nEND)')
      -- <<< CHECK-URI 20270119a jurnal
    ) a(conname, def)
    FULL JOIN (SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
                WHERE conrelid = 'public.polite_alerte_jurnal'::regclass AND contype = 'c' AND convalidated) c ON c.conname = a.conname
   WHERE a.conname IS NULL OR c.conname IS NULL OR a.def IS DISTINCT FROM c.def;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270119a: postconditie: CHECK-urile polite_alerte_jurnal: %', v_rau; END IF;
  IF (SELECT string_agg(tgname::text || ':' || tgenabled::text || ':' || tgtype::text || ':' || tgfoid::regprocedure::text || ':' || (tgqual IS NULL)::text || ':' || tgnargs::text, ', ' ORDER BY tgname::text)
        FROM pg_trigger WHERE tgrelid = 'public.polite_alerte_destinatari'::regclass AND NOT tgisinternal)
       IS DISTINCT FROM 'trg_polite_dest_normalizeaza:O:23:fn_polite_dest_normalizeaza():true:0'
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.polite_alerte_jurnal'::regclass AND NOT tgisinternal) THEN
    RAISE EXCEPTION '20270119a: postconditie: triggerele polite_alerte_destinatari / polite_alerte_jurnal';
  END IF;
  -- funcțiile alertei, neschimbate (aceeași listă ca în $stare$)
  SELECT string_agg(coalesce(a.fn, '+' || c.fn), ', ' ORDER BY coalesce(a.fn, c.fn)) INTO v_rau
    FROM (VALUES
      -- >>> FUNCTII 20261205a
       ('fn_polite_alerte_calculeaza(date)', '4a0953442fa0e7327abec562fa13e52a')
      ,('fn_polite_alerte_marcheaza(bigint[],text,text,text)', '5fbb17b8c296988eb033a6b942cb334d')
      ,('fn_polite_alerte_opreste_vechi()', '409cead2e3c6f4bd66b2801230a52598')
      ,('fn_polite_alerte_proba(date)', '2301feed75c3b6453f7c9364b6ecc3f5')
      ,('fn_polite_alerte_reconciliaza()', 'd45d0b3560ad74fdea55af443cab0c64')
      ,('fn_polite_alerte_rezerva(date)', '63141ac301aac7cdd56568b5a7cd5369')
      -- <<< FUNCTII 20261205a
    ) a(fn, corp_md5)
    FULL JOIN (SELECT p.oid::regprocedure::text AS fn, md5(replace(p.prosrc, chr(13), '')) AS corp_md5 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast_)?temp_'
                  AND p.prosrc ~* '(polite_alerte_destinatari|polite_alerte_jurnal)') c ON c.fn = a.fn
   WHERE a.fn IS NULL OR c.fn IS NULL OR a.corp_md5 IS DISTINCT FROM c.corp_md5;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270119a: postconditie: functiile alertei: %', v_rau; END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270119a_polite_alerte_asigurari:' || txid_current() THEN
    RAISE EXCEPTION '20270119a: garda final invalida';
  END IF;
  RAISE NOTICE '20270119a: sfarsit la % ms de la BEGIN, lock-uri puternice tinute de % ms', round(extract(epoch FROM clock_timestamp() - now()) * 1000),
    round(extract(epoch FROM clock_timestamp()) * 1000 - current_setting('gazpet.lock_puternic_la')::numeric / 1000);
END $post$;
