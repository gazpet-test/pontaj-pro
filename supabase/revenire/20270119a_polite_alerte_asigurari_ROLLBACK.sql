-- Revenire 20270119a_polite_alerte_asigurari. NEAPLICAT. Fără GO de execuție: doar la cererea explicită a owner-ului (supabase/revenire/README.md).
-- Readuce polite_alerte_destinatari și polite_alerte_jurnal la starea din 20261205a: CHECK-urile de departament fără 'asigurari' (aceleași nume)
--   și fără polite_dest_asigurari_check. După revenire amprenta 20261205a (COMMENT pe polite_alerte_config) e din nou cea livrată, deci
--   revenirea 20261205a poate rula după aceasta.
-- ORDINEA: întâi ecranul (fără opțiunea Asigurări), apoi această revenire. Edge-ul polite-alerte-mail nu trebuie schimbat (textele pentru
--   Asigurări nu se mai folosesc dacă nu există destinatari Asigurări).
-- Refuz pe date (L14): orice destinatar pe Asigurări, orice rând de jurnal (real sau de probă) cu Asigurări = refuz cu numărătoarea, nimic
--   schimbat. Destinatarii se mută / se scot întâi din Administrator → Alerte polițe (un om), proba se rulează din nou; rândurile REALE de jurnal
--   cu Asigurări sunt istoric: cât există, revenirea nu se face (nu se pierd în tăcere).
-- Starea EXACTĂ a migrării e verificată sub lock: CHECK-urile ambelor tabele (nume + definiție), triggerele, funcțiile alertei (corp md5);
--   altă stare = refuz cu ce diferă.
-- LIVRAREA = prin runner, DOAR cu plafon (revenirile se livrează fără amprenta globală, docs/LIVRARE_L15_V2.md §9):
--   bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270119a_polite_alerte_asigurari_ROLLBACK.sql --sha256 <sha256 al fișierului>
--        --versiune 20270119120001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres
--        --plafon-tranzactie-ms 2000
-- Lock-uri: ACCESS EXCLUSIVE NOWAIT pe ambele tabele într-o instrucțiune (ocupat = 55P03 imediat, nimic schimbat), ÎNAINTEA verificărilor
--   (L14); lock_timeout 100 ms pentru cele implicite. Probe: scripts/pglite/test_polite_alerte_asigurari_local.mjs.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270119a_polite_alerte_asigurari_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270119a revenire: garda invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270119a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270119a revenire: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270119a revenire: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270119a revenire: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 2000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 2000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.polite_alerte_destinatari') IS NULL OR to_regclass('public.polite_alerte_jurnal') IS NULL THEN
    RAISE EXCEPTION '20270119a revenire: lipsesc polite_alerte_destinatari / polite_alerte_jurnal';
  END IF;
END $pre$;

LOCK TABLE public.polite_alerte_destinatari, public.polite_alerte_jurnal IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
DECLARE v_rau text; v_dest integer; v_real integer; v_proba integer;
BEGIN
  -- date noi (L14): destinatarii Asigurări și jurnalul cu Asigurări — revenirea nu le pierde în tăcere
  SELECT count(*) INTO v_dest FROM public.polite_alerte_destinatari WHERE departament = 'asigurari';
  SELECT count(*) FILTER (WHERE stare <> 'proba'), count(*) FILTER (WHERE stare = 'proba') INTO v_real, v_proba
    FROM public.polite_alerte_jurnal WHERE 'asigurari' = ANY (departamente);
  IF v_dest > 0 OR v_real > 0 OR v_proba > 0 THEN
    RAISE EXCEPTION '20270119a revenire: exista date Asigurari (% destinatari, % randuri reale de jurnal, % randuri de proba); destinatarii se muta / scot intai din Administrator, proba se reruleaza; nimic schimbat',
      v_dest, v_real, v_proba;
  END IF;
  -- CHECK-urile, exact starea migrării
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
                WHERE conrelid = 'public.polite_alerte_destinatari'::regclass AND contype = 'c') c ON c.conname = a.conname
   WHERE a.conname IS NULL OR c.conname IS NULL OR a.def IS DISTINCT FROM c.def;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270119a revenire: CHECK-urile polite_alerte_destinatari difera de 20270119a: %', v_rau; END IF;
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
                WHERE conrelid = 'public.polite_alerte_jurnal'::regclass AND contype = 'c') c ON c.conname = a.conname
   WHERE a.conname IS NULL OR c.conname IS NULL OR a.def IS DISTINCT FROM c.def;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270119a revenire: CHECK-urile polite_alerte_jurnal difera de 20270119a: %', v_rau; END IF;
  IF (SELECT string_agg(tgname::text || ':' || tgenabled::text || ':' || tgtype::text || ':' || tgfoid::regprocedure::text || ':' || (tgqual IS NULL)::text || ':' || tgnargs::text, ', ' ORDER BY tgname::text)
        FROM pg_trigger WHERE tgrelid = 'public.polite_alerte_destinatari'::regclass AND NOT tgisinternal)
       IS DISTINCT FROM 'trg_polite_dest_normalizeaza:O:23:fn_polite_dest_normalizeaza():true:0'
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.polite_alerte_jurnal'::regclass AND NOT tgisinternal) THEN
    RAISE EXCEPTION '20270119a revenire: triggerele polite_alerte_destinatari / polite_alerte_jurnal difera de 20270119a';
  END IF;
  -- funcțiile alertei: exact cele din 20261205a (o funcție nouă care ar folosi 'asigurari' din listă / jurnal = refuz)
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
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270119a revenire: functiile care folosesc lista / jurnalul difera de 20261205a: %', v_rau; END IF;
END $stare$;

ALTER TABLE public.polite_alerte_destinatari DROP CONSTRAINT polite_dest_asigurari_check,
  DROP CONSTRAINT polite_alerte_destinatari_departament_check,
  ADD CONSTRAINT polite_alerte_destinatari_departament_check
  CHECK (departament = ANY (ARRAY['financiar'::text, 'executie'::text, 'ofertare'::text, 'owner'::text]));
ALTER TABLE public.polite_alerte_jurnal DROP CONSTRAINT polite_alerte_jurnal_departamente_check,
  ADD CONSTRAINT polite_alerte_jurnal_departamente_check
  CHECK (cardinality(departamente) >= 1 AND departamente <@ ARRAY['financiar'::text, 'executie'::text, 'ofertare'::text, 'owner'::text]);

DO $post$
DECLARE v_rau text;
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
                WHERE conrelid = 'public.polite_alerte_destinatari'::regclass AND contype = 'c' AND convalidated) c ON c.conname = a.conname
   WHERE a.conname IS NULL OR c.conname IS NULL OR a.def IS DISTINCT FROM c.def;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270119a revenire post: CHECK-urile polite_alerte_destinatari: %', v_rau; END IF;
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
                WHERE conrelid = 'public.polite_alerte_jurnal'::regclass AND contype = 'c' AND convalidated) c ON c.conname = a.conname
   WHERE a.conname IS NULL OR c.conname IS NULL OR a.def IS DISTINCT FROM c.def;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270119a revenire post: CHECK-urile polite_alerte_jurnal: %', v_rau; END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'polite_dest_asigurari_check') THEN
    RAISE EXCEPTION '20270119a revenire post: polite_dest_asigurari_check a ramas';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270119a_polite_alerte_asigurari_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270119a revenire: garda final invalida';
  END IF;
  RAISE NOTICE '20270119a revenire: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
