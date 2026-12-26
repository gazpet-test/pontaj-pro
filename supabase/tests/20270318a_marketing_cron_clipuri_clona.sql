-- Proba pe CLONA pentru 20270318a (ceasul Marketing). O ruleaza sesiunea coordonatoare, DOAR pe clona, DUPA aplicarea migrarii prin
-- runner (apply -> revenire -> re-apply, ca de obicei). NU pe productie.
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270318a_marketing_cron_clipuri_clona.sql
-- NU cheama functia reala: corpul ei trimite o cerere HTTP la functia meta-publish de PRODUCTIE (adresa e scrisa in corp), deci pe clona
--   ar porni publicari / verificari reale. Proba ia corpul INSTALAT (pg_proc, verificat pe md5), il copiaza intr-o functie temporara
--   (pg_temp) cu trei inlocuiri NUMARATE: tabela -> o tabela temporara cu aceleasi coloane (5 aparitii: selectia + UPDATE-ul inchiderii
--   locale + 3 conditii),
--   citirea secretului -> o constanta de proba (1 aparitie; secretul real nu se citeste), net.http_post -> un inregistrator (1 aparitie).
--   Inchiderea locala si conditia de iesire ruleaza neschimbate pe PostgreSQL-ul clonei, pe un tabel de cazuri scris independent
--   (asteptarile NU vin din corp), plus un lot de 230 de incercari expirate deodata (toate inchise intr-un tick, niciun apel), un rand
--   refuzat de o regula de proba (restul lotului tot la om) si o coada pg_net simulata care pica (inchiderile raman; fara inchideri
--   eroarea merge mai departe ca azi).
-- Tot ce scrie e in obiecte temporare, intr-o tranzactie ANULATA la final (ROLLBACK): clona ramane cum era; datele reale nu se citesc.
-- Nu depinde de CRLF / BOM (doar ASCII, fara \ir; md5 pe prosrc fara CR).
-- Iesirea: randuri "OK ..." si, la final, "PROBA_20270318a_GATA"; orice abatere = EXCEPTION (ON_ERROR_STOP) si ROLLBACK.
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $proba$
DECLARE
  -- C_CLONA inceput (acelasi md5 ca postconditia migrarii; scripts/marketing/ceas_amprente.mjs)
  c_nou CONSTANT text := '538d0596a01f2b06d404d9bc9e8f0cd0';
  -- C_CLONA sfarsit
  c_tabel CONSTANT text := 'public.marketing_postari';
  c_secret CONSTANT text := 'SELECT decrypted_secret INTO s FROM vault.decrypted_secrets WHERE name = ''MARKETING_CRON_SECRET'' LIMIT 1;';
  c_http CONSTANT text := 'PERFORM net.http_post(';
  v_oid oid := to_regprocedure('public.marketing_cron_tick()');
  v_corp text;
  v_n integer;
  v_apel record;
  c record;
BEGIN
  -- 0. migrarea aplicata: corpul livrat, DEFINER, proprietar, search_path, drepturi
  IF v_oid IS NULL THEN RAISE EXCEPTION 'PROBA: marketing_cron_tick lipseste'; END IF;
  SELECT replace(p.prosrc, chr(13), '') INTO v_corp FROM pg_proc p WHERE p.oid = v_oid;
  IF md5(v_corp) IS DISTINCT FROM c_nou THEN
    RAISE EXCEPTION 'PROBA: 20270318a nu e aplicata pe clona (md5 corp %)', md5(v_corp);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_oid AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR has_function_privilege('anon', v_oid, 'EXECUTE') OR has_function_privilege('authenticated', v_oid, 'EXECUTE')
     OR NOT has_function_privilege('service_role', v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'PROBA: atributele / drepturile ceasului nu sunt cele livrate';
  END IF;
  RAISE NOTICE 'OK corpul instalat = cel livrat (md5 %), DEFINER postgres, EXECUTE doar service_role', c_nou;
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname)
        FROM pg_attribute a WHERE a.attrelid = 'public.marketing_postari'::regclass AND NOT a.attisdropped
         AND a.attname IN ('status', 'programat_la', 'publicare_inceput_la', 'eroare', 'updated_at'))
     IS DISTINCT FROM 'eroare:text,programat_la:timestamp with time zone,publicare_inceput_la:timestamp with time zone,status:text,updated_at:timestamp with time zone' THEN
    RAISE EXCEPTION 'PROBA: coloanele marketing_postari difera';
  END IF;

  -- 1. copia corpului, cu inlocuirile numarate
  v_n := (length(v_corp) - length(replace(v_corp, c_tabel, ''))) / length(c_tabel);
  IF v_n <> 5 THEN RAISE EXCEPTION 'PROBA: tabela apare de % ori in corp (asteptat 5)', v_n; END IF;
  IF (length(v_corp) - length(replace(v_corp, c_secret, ''))) / length(c_secret) <> 1
     OR (length(v_corp) - length(replace(v_corp, c_http, ''))) / length(c_http) <> 1 THEN
    RAISE EXCEPTION 'PROBA: citirea secretului / apelul HTTP nu apar exact o data in corp';
  END IF;
  CREATE TEMP TABLE mk318_postari (id integer, status text, programat_la timestamptz, publicare_inceput_la timestamptz, eroare text,
    updated_at timestamptz) ON COMMIT DROP;
  CREATE TEMP TABLE mk318_apeluri (url text, body jsonb, are_secret boolean, timeout_ms integer) ON COMMIT DROP;
  -- comutatoarele probei: coada care pica (eroare SQL la punerea cererii) / un rand refuzat de o regula (trigger de proba)
  CREATE TEMP TABLE mk318_cfg (apel_pica boolean NOT NULL, refuz_id integer) ON COMMIT DROP;
  INSERT INTO pg_temp.mk318_cfg VALUES (false, NULL);
  CREATE FUNCTION pg_temp.mk318_apel(url text, headers jsonb, body jsonb, timeout_milliseconds integer) RETURNS bigint LANGUAGE plpgsql AS $f$
  BEGIN
    IF (SELECT apel_pica FROM pg_temp.mk318_cfg) THEN RAISE EXCEPTION 'coada pica (proba)' USING ERRCODE = '53100'; END IF;
    INSERT INTO pg_temp.mk318_apeluri VALUES (url, body, coalesce(headers ->> 'x-marketing-secret', '') = 'secret-proba', timeout_milliseconds);
    RETURN 1;
  END $f$;
  CREATE FUNCTION pg_temp.mk318_refuz() RETURNS trigger LANGUAGE plpgsql AS $f$
  BEGIN
    IF NEW.id = (SELECT refuz_id FROM pg_temp.mk318_cfg) AND NEW.status = 'de_verificat' THEN RAISE EXCEPTION 'refuz de proba'; END IF;
    RETURN NEW;
  END $f$;
  CREATE TRIGGER mk318_refuz BEFORE UPDATE ON pg_temp.mk318_postari FOR EACH ROW EXECUTE FUNCTION pg_temp.mk318_refuz();
  v_corp := replace(replace(replace(v_corp, c_tabel, 'pg_temp.mk318_postari'), c_secret, 's := ''secret-proba'';'), c_http, 'PERFORM pg_temp.mk318_apel(');
  EXECUTE format('CREATE FUNCTION pg_temp.mk318_tick() RETURNS void LANGUAGE plpgsql AS %L', v_corp);
  RAISE NOTICE 'OK copia corpului instalat (5 + 1 + 1 inlocuiri numarate), fara secretul real si fara apel HTTP real';

  -- 2. cazurile (asteptarea scrisa aici, independent de corp): status, programat_la, publicare_inceput_la relative la now(), apeluri,
  --    starea de dupa tick (inchiderea locala: de_verificat + mesaj; altfel neschimbata)
  FOR c IN SELECT * FROM (VALUES
      ('nimic',                               NULL::text,      NULL::interval, NULL::interval, 0, NULL::text),
      ('aprobata scadenta',                   'aprobata',      interval '-1 minute', NULL, 1, 'aprobata'),
      ('aprobata viitoare',                   'aprobata',      interval '1 hour', NULL, 0, 'aprobata'),
      ('aprobata fara ora',                   'aprobata',      NULL, NULL, 0, 'aprobata'),
      ('in_procesare proaspat',               'in_procesare',  NULL, interval '-1 minute', 1, 'in_procesare'),
      ('in_procesare 24h30',                  'in_procesare',  NULL, interval '-24 hours -30 minutes', 1, 'in_procesare'),
      ('in_procesare 25h - 1s',               'in_procesare',  NULL, interval '-24 hours -59 minutes -59 seconds', 1, 'in_procesare'),
      ('in_procesare fix 25h (plafon)',       'in_procesare',  NULL, interval '-25 hours', 0, 'de_verificat'),
      ('in_procesare 26h',                    'in_procesare',  NULL, interval '-26 hours', 0, 'de_verificat'),
      ('in_procesare 30 de zile',             'in_procesare',  NULL, interval '-30 days', 0, 'de_verificat'),
      ('in_publicare 5 min',                  'in_publicare',  NULL, interval '-5 minutes', 0, 'in_publicare'),
      ('in_publicare fix 15 min (prag)',      'in_publicare',  NULL, interval '-15 minutes', 0, 'in_publicare'),
      ('in_publicare 16 min',                 'in_publicare',  NULL, interval '-16 minutes', 1, 'in_publicare'),
      ('in_publicare 24h',                    'in_publicare',  NULL, interval '-24 hours', 1, 'in_publicare'),
      ('in_publicare fix 25h (plafon)',       'in_publicare',  NULL, interval '-25 hours', 0, 'de_verificat'),
      ('in_publicare 26h',                    'in_publicare',  NULL, interval '-26 hours', 0, 'de_verificat'),
      ('de_verificat proaspat',               'de_verificat',  NULL, interval '-1 minute', 0, 'de_verificat'),
      ('de_verificat 26h (neatins)',          'de_verificat',  NULL, interval '-26 hours', 0, 'de_verificat'),
      ('publicata 26h (neatinsa)',            'publicata',     interval '-26 hours', interval '-26 hours', 0, 'publicata'),
      ('eroare 26h (neatinsa)',               'eroare',        interval '-26 hours', interval '-26 hours', 0, 'eroare')
    ) AS t(nume, status, programat, inceput, asteptat, stare_dupa)
  LOOP
    TRUNCATE pg_temp.mk318_postari, pg_temp.mk318_apeluri;
    IF c.status IS NOT NULL THEN
      INSERT INTO pg_temp.mk318_postari VALUES (1, c.status, now() + c.programat, now() + c.inceput, 'vechi', '2000-01-01');
    END IF;
    PERFORM pg_temp.mk318_tick();
    SELECT count(*) INTO v_n FROM pg_temp.mk318_apeluri;
    IF v_n <> c.asteptat THEN RAISE EXCEPTION 'PROBA: cazul "%" -> % apeluri (asteptat %)', c.nume, v_n, c.asteptat; END IF;
    IF c.status IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pg_temp.mk318_postari p WHERE p.status = c.stare_dupa
         AND CASE WHEN c.stare_dupa = 'de_verificat' AND c.status <> 'de_verificat'
                  THEN p.eroare LIKE '%NU se retrimite%' AND p.updated_at = now()
                  ELSE p.eroare = 'vechi' AND p.updated_at = '2000-01-01' END) THEN
      RAISE EXCEPTION 'PROBA: cazul "%": starea de dupa tick nu e "%" (sau mesajul / updated_at)', c.nume, c.stare_dupa;
    END IF;
    IF v_n = 1 THEN
      SELECT * INTO v_apel FROM pg_temp.mk318_apeluri;
      IF v_apel.url IS DISTINCT FROM 'https://dxczwkbciseqniprspcu.supabase.co/functions/v1/meta-publish'
         OR v_apel.body IS DISTINCT FROM '{"actiune":"publica_programate"}'::jsonb OR v_apel.are_secret IS NOT TRUE OR v_apel.timeout_ms <> 120000 THEN
        RAISE EXCEPTION 'PROBA: cazul "%": apelul nu are forma de azi', c.nume;
      END IF;
    END IF;
    RAISE NOTICE 'OK % -> % apel(uri), stare %', c.nume, v_n, c.stare_dupa;
  END LOOP;

  -- 3. lotul mare (r1 Jakarinos P1): 200 de clipuri + 30 de incercari intrerupte expirate deodata, plus un clip proaspat si o postare
  --    publicata veche: un singur tick le inchide pe toate cele expirate (fara apel pentru ele), proaspatul tine ceasul pornit (1 apel)
  TRUNCATE pg_temp.mk318_postari, pg_temp.mk318_apeluri;
  INSERT INTO pg_temp.mk318_postari SELECT g, 'in_procesare', NULL, now() - interval '25 hours' - g * interval '1 second', 'vechi', '2000-01-01'
    FROM generate_series(1, 200) g;
  INSERT INTO pg_temp.mk318_postari SELECT 1000 + g, 'in_publicare', NULL, now() - interval '26 hours', 'vechi', '2000-01-01' FROM generate_series(1, 30) g;
  INSERT INTO pg_temp.mk318_postari VALUES (2000, 'in_procesare', NULL, now() - interval '1 hour', 'vechi', '2000-01-01'),
                                           (2001, 'publicata', now() - interval '40 hours', now() - interval '40 hours', 'vechi', '2000-01-01');
  PERFORM pg_temp.mk318_tick();
  IF (SELECT count(*) FROM pg_temp.mk318_postari WHERE status = 'de_verificat' AND eroare LIKE '%NU se retrimite%' AND updated_at = now()) <> 230
     OR (SELECT count(*) FROM pg_temp.mk318_postari WHERE status IN ('in_procesare', 'in_publicare')) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_temp.mk318_postari WHERE id = 2000 AND status = 'in_procesare' AND eroare = 'vechi')
     OR NOT EXISTS (SELECT 1 FROM pg_temp.mk318_postari WHERE id = 2001 AND status = 'publicata' AND eroare = 'vechi')
     OR (SELECT count(*) FROM pg_temp.mk318_apeluri) <> 1 THEN
    RAISE EXCEPTION 'PROBA: lotul de 230 de incercari expirate nu s-a inchis intr-un tick (sau a atins alte randuri / apeluri)';
  END IF;
  -- fara clipul proaspat: tick-ul urmator nu mai cheama nimic
  DELETE FROM pg_temp.mk318_postari WHERE id = 2000;
  TRUNCATE pg_temp.mk318_apeluri;
  PERFORM pg_temp.mk318_tick();
  IF (SELECT count(*) FROM pg_temp.mk318_apeluri) <> 0 THEN RAISE EXCEPTION 'PROBA: dupa inchiderea lotului ceasul tot cheama functia'; END IF;
  RAISE NOTICE 'OK lotul de 230 de incercari expirate: inchise intr-un tick, apoi niciun apel';

  -- 4. (r2 Jakarinos P1) un rand refuzat de o regula nu anuleaza restul lotului: 50 expirate, id 7 refuzat, + o postare scadenta
  TRUNCATE pg_temp.mk318_postari, pg_temp.mk318_apeluri;
  UPDATE pg_temp.mk318_cfg SET refuz_id = 7;
  INSERT INTO pg_temp.mk318_postari SELECT g, 'in_procesare', NULL, now() - interval '26 hours', 'vechi', '2000-01-01' FROM generate_series(1, 50) g;
  INSERT INTO pg_temp.mk318_postari VALUES (3000, 'aprobata', now() - interval '1 minute', NULL, 'vechi', '2000-01-01');
  PERFORM pg_temp.mk318_tick();
  IF (SELECT count(*) FROM pg_temp.mk318_postari WHERE status = 'de_verificat' AND eroare LIKE '%NU se retrimite%') <> 49
     OR NOT EXISTS (SELECT 1 FROM pg_temp.mk318_postari WHERE id = 7 AND status = 'in_procesare' AND eroare = 'vechi')
     OR (SELECT count(*) FROM pg_temp.mk318_apeluri) <> 1 THEN
    RAISE EXCEPTION 'PROBA: un rand refuzat a blocat lotul (sau publicarea programata)';
  END IF;
  UPDATE pg_temp.mk318_cfg SET refuz_id = NULL;
  RAISE NOTICE 'OK un rand refuzat: celelalte 49 la om, publicarea programata pleaca';

  -- 5. (r2 Jakarinos P1) coada pg_net pica: (a) cu inchideri in acelasi tick -> raman, tick-ul nu pica; (b) fara inchideri -> eroarea
  --    merge mai departe ca azi
  TRUNCATE pg_temp.mk318_postari, pg_temp.mk318_apeluri;
  UPDATE pg_temp.mk318_cfg SET apel_pica = true;
  INSERT INTO pg_temp.mk318_postari SELECT g, 'in_procesare', NULL, now() - interval '26 hours', 'vechi', '2000-01-01' FROM generate_series(1, 10) g;
  INSERT INTO pg_temp.mk318_postari VALUES (3000, 'aprobata', now() - interval '1 minute', NULL, 'vechi', '2000-01-01');
  PERFORM pg_temp.mk318_tick();
  IF (SELECT count(*) FROM pg_temp.mk318_postari WHERE status = 'de_verificat' AND eroare LIKE '%NU se retrimite%') <> 10 THEN
    RAISE EXCEPTION 'PROBA: coada picata a anulat inchiderile locale';
  END IF;
  v_n := 0;
  BEGIN
    PERFORM pg_temp.mk318_tick();
  EXCEPTION WHEN SQLSTATE '53100' THEN v_n := 1;
  END;
  IF v_n <> 1 THEN RAISE EXCEPTION 'PROBA: fara inchideri, eroarea cozii nu a mers mai departe'; END IF;
  UPDATE pg_temp.mk318_cfg SET apel_pica = false;
  RAISE NOTICE 'OK coada picata: inchiderile raman; fara inchideri eroarea merge mai departe';
  RAISE NOTICE 'PROBA_20270318a_GATA';
END $proba$;
ROLLBACK;
