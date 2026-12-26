-- Proba pe CLONA pentru 20270318a (ceasul Marketing). O ruleaza sesiunea coordonatoare, DOAR pe clona, DUPA aplicarea migrarii prin
-- runner (apply -> revenire -> re-apply, ca de obicei). NU pe productie.
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270318a_marketing_cron_clipuri_clona.sql
-- NU cheama functia reala: corpul ei trimite o cerere HTTP la functia meta-publish de PRODUCTIE (adresa e scrisa in corp), deci pe clona
--   ar porni publicari / verificari reale. Proba ia corpul INSTALAT (pg_proc, verificat pe md5), il copiaza intr-o functie temporara
--   (pg_temp) cu trei inlocuiri NUMARATE: tabela -> o tabela temporara cu aceleasi coloane (3 aparitii), citirea secretului -> o constanta
--   de proba (1 aparitie; secretul real nu se citeste), net.http_post -> un inregistrator (1 aparitie). Conditia de iesire ruleaza
--   neschimbata pe PostgreSQL-ul clonei, pe un tabel de cazuri scris independent (asteptarile NU vin din corp).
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
  c_nou CONSTANT text := '30e6cee8c2a9b4d6ca30fda2f524b0fe';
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
         AND a.attname IN ('status', 'programat_la', 'publicare_inceput_la'))
     IS DISTINCT FROM 'programat_la:timestamp with time zone,publicare_inceput_la:timestamp with time zone,status:text' THEN
    RAISE EXCEPTION 'PROBA: coloanele marketing_postari difera';
  END IF;

  -- 1. copia corpului, cu inlocuirile numarate
  v_n := (length(v_corp) - length(replace(v_corp, c_tabel, ''))) / length(c_tabel);
  IF v_n <> 3 THEN RAISE EXCEPTION 'PROBA: tabela apare de % ori in corp (asteptat 3)', v_n; END IF;
  IF (length(v_corp) - length(replace(v_corp, c_secret, ''))) / length(c_secret) <> 1
     OR (length(v_corp) - length(replace(v_corp, c_http, ''))) / length(c_http) <> 1 THEN
    RAISE EXCEPTION 'PROBA: citirea secretului / apelul HTTP nu apar exact o data in corp';
  END IF;
  CREATE TEMP TABLE mk318_postari (status text, programat_la timestamptz, publicare_inceput_la timestamptz) ON COMMIT DROP;
  CREATE TEMP TABLE mk318_apeluri (url text, body jsonb, are_secret boolean, timeout_ms integer) ON COMMIT DROP;
  CREATE FUNCTION pg_temp.mk318_apel(url text, headers jsonb, body jsonb, timeout_milliseconds integer) RETURNS bigint
    LANGUAGE sql AS $f$ INSERT INTO pg_temp.mk318_apeluri VALUES (url, body, coalesce(headers ->> 'x-marketing-secret', '') = 'secret-proba', timeout_milliseconds) RETURNING 1::bigint $f$;
  v_corp := replace(replace(replace(v_corp, c_tabel, 'pg_temp.mk318_postari'), c_secret, 's := ''secret-proba'';'), c_http, 'PERFORM pg_temp.mk318_apel(');
  EXECUTE format('CREATE FUNCTION pg_temp.mk318_tick() RETURNS void LANGUAGE plpgsql AS %L', v_corp);
  RAISE NOTICE 'OK copia corpului instalat (3 + 1 + 1 inlocuiri numarate), fara secretul real si fara apel HTTP real';

  -- 2. cazurile (asteptarea scrisa aici, independent de corp): status, programat_la, publicare_inceput_la relative la now(), apeluri
  FOR c IN SELECT * FROM (VALUES
      ('nimic',                               NULL::text,      NULL::interval, NULL::interval, 0),
      ('aprobata scadenta',                   'aprobata',      interval '-1 minute', NULL, 1),
      ('aprobata viitoare',                   'aprobata',      interval '1 hour', NULL, 0),
      ('aprobata fara ora',                   'aprobata',      NULL, NULL, 0),
      ('in_procesare proaspat',               'in_procesare',  NULL, interval '-1 minute', 1),
      ('in_procesare 24h30',                  'in_procesare',  NULL, interval '-24 hours -30 minutes', 1),
      ('in_procesare fix 25h (plafon)',       'in_procesare',  NULL, interval '-25 hours', 0),
      ('in_procesare 26h',                    'in_procesare',  NULL, interval '-26 hours', 0),
      ('in_publicare 5 min',                  'in_publicare',  NULL, interval '-5 minutes', 0),
      ('in_publicare fix 15 min (prag)',      'in_publicare',  NULL, interval '-15 minutes', 0),
      ('in_publicare 16 min',                 'in_publicare',  NULL, interval '-16 minutes', 1),
      ('in_publicare 24h',                    'in_publicare',  NULL, interval '-24 hours', 1),
      ('in_publicare 26h',                    'in_publicare',  NULL, interval '-26 hours', 0),
      ('de_verificat proaspat',               'de_verificat',  NULL, interval '-1 minute', 0),
      ('publicata',                           'publicata',     interval '-1 hour', interval '-1 hour', 0),
      ('eroare',                              'eroare',        interval '-1 hour', interval '-1 hour', 0)
    ) AS t(nume, status, programat, inceput, asteptat)
  LOOP
    TRUNCATE pg_temp.mk318_postari, pg_temp.mk318_apeluri;
    IF c.status IS NOT NULL THEN
      INSERT INTO pg_temp.mk318_postari VALUES (c.status, now() + c.programat, now() + c.inceput);
    END IF;
    PERFORM pg_temp.mk318_tick();
    SELECT count(*) INTO v_n FROM pg_temp.mk318_apeluri;
    IF v_n <> c.asteptat THEN RAISE EXCEPTION 'PROBA: cazul "%" -> % apeluri (asteptat %)', c.nume, v_n, c.asteptat; END IF;
    IF v_n = 1 THEN
      SELECT * INTO v_apel FROM pg_temp.mk318_apeluri;
      IF v_apel.url IS DISTINCT FROM 'https://dxczwkbciseqniprspcu.supabase.co/functions/v1/meta-publish'
         OR v_apel.body IS DISTINCT FROM '{"actiune":"publica_programate"}'::jsonb OR v_apel.are_secret IS NOT TRUE OR v_apel.timeout_ms <> 120000 THEN
        RAISE EXCEPTION 'PROBA: cazul "%": apelul nu are forma de azi', c.nume;
      END IF;
    END IF;
    RAISE NOTICE 'OK % -> % apel(uri)', c.nume, v_n;
  END LOOP;
  RAISE NOTICE 'PROBA_20270318a_GATA';
END $proba$;
ROLLBACK;
