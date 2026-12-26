-- Proba pe CLONA pentru 20270318a (ceasul Marketing). O ruleaza sesiunea coordonatoare, DOAR pe clona, DUPA aplicarea migrarii prin
-- runner (apply -> revenire -> re-apply, ca de obicei). NU pe productie.
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270318a_marketing_cron_clipuri_clona.sql
-- NU cheama functia reala: corpul ei trimite o cerere HTTP la functia meta-publish de PRODUCTIE (adresa e scrisa in corp), deci pe clona
--   ar porni publicari / verificari reale. Proba ia corpul INSTALAT (pg_proc, verificat pe md5), il copiaza intr-o functie temporara
--   (pg_temp) cu trei inlocuiri NUMARATE: tabela -> o tabela temporara cu aceleasi coloane (5 aparitii: selectia + UPDATE-ul inchiderii
--   locale + 3 conditii),
--   citirea secretului -> o constanta de proba (1 aparitie; secretul real nu se citeste), net.http_post -> un inregistrator (1 aparitie).
--   Inchiderea locala si conditia de iesire ruleaza neschimbate pe PostgreSQL-ul clonei, pe un tabel de cazuri scris independent
--   (asteptarile NU vin din corp; r2: clipurile 'in_procesare' nu se inchid niciodata, verificarea lor devine rara dupa 24 h pe
--   updated_at), plus un lot de 230 de incercari 'in_publicare' expirate deodata (toate inchise intr-un tick, niciun apel pentru ele),
--   un rand refuzat de o regula de proba (restul lotului tot la om; postarea programata e luata de rezervarea functiei - aceeasi conditie
--   ca meta-publish, r2 P2-05) si o coada pg_net simulata care pica (inchiderile raman; fara inchideri eroarea merge mai departe ca azi).
--   Concurenta (FOR UPDATE SKIP LOCKED) cere doua sesiuni: supabase/tests/20270318a_marketing_cron_clipuri_concurenta.sh.
--   (r5 Jakarinos P1) Garda din baza pentru codul clipului cunoscut (trigger-ul trg_marketing_postari_clip_cunoscut, instalat de
--   migrare): cu un cont SINTETIC de aprobator (c318a000-*, @example.invalid) si doua postari sintetice 'de_verificat' (id 2000000318 /
--   2000000319), ca authenticated cu JWT: "nu a aparut" pe clipul cu cod = refuz PT409 MARKETING_CLIP_CUNOSCUT (nimic scris); fara cod =
--   trece (eroare, mesajul omului); ca service_role (meta-publish) trece si cu cod.
-- Tot ce scrie e in obiecte temporare sau in randurile sintetice de mai sus, intr-o tranzactie ANULATA la final (ROLLBACK): clona ramane
--   cum era; datele reale nu se citesc (filtrele sunt pe id-urile sintetice).
-- Nu depinde de CRLF / BOM (doar ASCII, fara \ir; md5 pe prosrc fara CR).
-- Iesirea: randuri "OK ..." si, la final, "PROBA_20270318a_GATA"; orice abatere = EXCEPTION (ON_ERROR_STOP) si ROLLBACK.
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $proba$
DECLARE
  -- C_CLONA inceput (acelasi md5 ca postconditia migrarii; scripts/marketing/ceas_amprente.mjs)
  c_nou CONSTANT text := '3d77ead1a2eb20875cbf85090c26bd14';
  c_tg_nou CONSTANT text := 'c1810fb1d81d9a696ccbae99775699a8';
  -- C_CLONA sfarsit
  c_tabel CONSTANT text := 'public.marketing_postari';
  c_secret CONSTANT text := 'SELECT decrypted_secret INTO s FROM vault.decrypted_secrets WHERE name = ''MARKETING_CRON_SECRET'' LIMIT 1;';
  c_http CONSTANT text := 'PERFORM net.http_post(';
  c_aprobator CONSTANT uuid := '00000000-0000-4000-8000-000000000318';
  -- contul si randurile sintetice ale probei trigger-ului (sectiunea 6): nu exista in realitate; totul anulat la ROLLBACK
  c_cont CONSTANT uuid := 'c318a000-0000-4000-8000-000000000001';
  c_rand CONSTANT bigint := 2000000318;
  v_oid oid := to_regprocedure('public.marketing_cron_tick()');
  v_tg oid := to_regprocedure('public.fn_marketing_postari_clip_cunoscut()');
  v_corp text;
  v_n integer;
  v_upd timestamptz;
  v_apel record;
  v_st text;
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
  -- trigger-ul gardei (r5): functia livrata (md5, INVOKER, postgres, search_path, EXECUTE doar proprietarul), BEFORE UPDATE pe rand, activ,
  -- fara WHEN / argumente, numit inaintea regulilor 20270315a
  IF v_tg IS NULL OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_tg AND md5(replace(p.prosrc, chr(13), '')) = c_tg_nou AND NOT p.prosecdef
                                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND p.prorettype = 'trigger'::regtype)
     OR has_function_privilege('anon', v_tg, 'EXECUTE') OR has_function_privilege('authenticated', v_tg, 'EXECUTE') OR has_function_privilege('service_role', v_tg, 'EXECUTE')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.marketing_postari'::regclass AND t.tgname = 'trg_marketing_postari_clip_cunoscut'
                      AND t.tgfoid = v_tg AND t.tgtype = 19 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.marketing_postari'::regclass AND t.tgname = 'trg_marketing_postari_reguli' AND t.tgenabled = 'O') THEN
    RAISE EXCEPTION 'PROBA: trigger-ul trg_marketing_postari_clip_cunoscut / functia lui nu sunt cele livrate de 20270318a';
  END IF;
  RAISE NOTICE 'OK garda din baza instalata: fn_marketing_postari_clip_cunoscut (md5 %) INVOKER, trigger BEFORE UPDATE pe rand, inaintea regulilor 20270315a', c_tg_nou;
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname)
        FROM pg_attribute a WHERE a.attrelid = 'public.marketing_postari'::regclass AND NOT a.attisdropped
         AND a.attname IN ('status', 'programat_la', 'publicare_inceput_la', 'eroare', 'updated_at', 'aprobat_de'))
     IS DISTINCT FROM 'aprobat_de:uuid,eroare:text,programat_la:timestamp with time zone,publicare_inceput_la:timestamp with time zone,status:text,updated_at:timestamp with time zone' THEN
    RAISE EXCEPTION 'PROBA: coloanele marketing_postari difera';
  END IF;

  -- 1. copia corpului, cu inlocuirile numarate
  v_n := (length(v_corp) - length(replace(v_corp, c_tabel, ''))) / length(c_tabel);
  IF v_n <> 5 THEN RAISE EXCEPTION 'PROBA: tabela apare de % ori in corp (asteptat 5)', v_n; END IF;
  IF (length(v_corp) - length(replace(v_corp, c_secret, ''))) / length(c_secret) <> 1
     OR (length(v_corp) - length(replace(v_corp, c_http, ''))) / length(c_http) <> 1 THEN
    RAISE EXCEPTION 'PROBA: citirea secretului / apelul HTTP nu apar exact o data in corp';
  END IF;
  IF position('ORDER BY id FOR UPDATE SKIP LOCKED LOOP' IN v_corp) = 0 THEN
    RAISE EXCEPTION 'PROBA: selectia inchiderii locale nu e FOR UPDATE SKIP LOCKED';
  END IF;
  CREATE TEMP TABLE mk318_postari (id integer, status text, programat_la timestamptz, publicare_inceput_la timestamptz, eroare text,
    updated_at timestamptz, aprobat_de uuid) ON COMMIT DROP;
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

  -- 2. cazurile (asteptarea scrisa aici, independent de corp): status, programat_la, publicare_inceput_la si updated_at (ultima verificare)
  --    relative la now() (updated_at NULL = '2000-01-01', "niciodata verificat"), apeluri, starea de dupa tick (inchiderea locala:
  --    de_verificat + mesaj; altfel neschimbata)
  FOR c IN SELECT * FROM (VALUES
      ('nimic',                               NULL::text,      NULL::interval, NULL::interval, NULL::interval, 0, NULL::text),
      ('aprobata scadenta',                   'aprobata',      interval '-1 minute', NULL, NULL, 1, 'aprobata'),
      ('aprobata viitoare',                   'aprobata',      interval '1 hour', NULL, NULL, 0, 'aprobata'),
      ('aprobata fara ora',                   'aprobata',      NULL, NULL, NULL, 0, 'aprobata'),
      ('in_procesare proaspat',               'in_procesare',  NULL, interval '-1 minute', interval '-1 minute', 1, 'in_procesare'),
      ('in_procesare 2 h, verificat acum 10 min', 'in_procesare', NULL, interval '-2 hours', interval '-10 minutes', 1, 'in_procesare'),
      ('in_procesare 24h - 1s, verificat acum', 'in_procesare', NULL, interval '-23 hours -59 minutes -59 seconds', interval '-1 minute', 1, 'in_procesare'),
      ('in_procesare fix 24h, verificat acum', 'in_procesare',  NULL, interval '-24 hours', interval '-1 minute', 0, 'in_procesare'),
      ('in_procesare 26h, verificat acum 1h', 'in_procesare',  NULL, interval '-26 hours', interval '-1 hour', 0, 'in_procesare'),
      ('in_procesare 26h, verificat fix 6h',  'in_procesare',  NULL, interval '-26 hours', interval '-6 hours', 0, 'in_procesare'),
      ('in_procesare 26h, verificat acum 6h1s', 'in_procesare', NULL, interval '-26 hours', interval '-6 hours -1 second', 1, 'in_procesare'),
      ('in_procesare 26h, niciodata verificat', 'in_procesare', NULL, interval '-26 hours', NULL, 1, 'in_procesare'),
      ('in_procesare 30 de zile, verificat acum 1h', 'in_procesare', NULL, interval '-30 days', interval '-1 hour', 0, 'in_procesare'),
      ('in_procesare 30 de zile, verificat acum 7h', 'in_procesare', NULL, interval '-30 days', interval '-7 hours', 1, 'in_procesare'),
      ('in_publicare 5 min',                  'in_publicare',  NULL, interval '-5 minutes', NULL, 0, 'in_publicare'),
      ('in_publicare fix 15 min (prag)',      'in_publicare',  NULL, interval '-15 minutes', NULL, 0, 'in_publicare'),
      ('in_publicare 16 min',                 'in_publicare',  NULL, interval '-16 minutes', NULL, 1, 'in_publicare'),
      ('in_publicare 24h',                    'in_publicare',  NULL, interval '-24 hours', NULL, 1, 'in_publicare'),
      ('in_publicare 25h - 1s',               'in_publicare',  NULL, interval '-24 hours -59 minutes -59 seconds', NULL, 1, 'in_publicare'),
      ('in_publicare fix 25h (inchidere)',    'in_publicare',  NULL, interval '-25 hours', NULL, 0, 'de_verificat'),
      ('in_publicare 26h',                    'in_publicare',  NULL, interval '-26 hours', NULL, 0, 'de_verificat'),
      ('de_verificat proaspat',               'de_verificat',  NULL, interval '-1 minute', NULL, 0, 'de_verificat'),
      ('de_verificat 26h (neatins)',          'de_verificat',  NULL, interval '-26 hours', NULL, 0, 'de_verificat'),
      ('publicata 26h (neatinsa)',            'publicata',     interval '-26 hours', interval '-26 hours', NULL, 0, 'publicata'),
      ('eroare 26h (neatinsa)',               'eroare',        interval '-26 hours', interval '-26 hours', NULL, 0, 'eroare')
    ) AS t(nume, status, programat, inceput, verificat, asteptat, stare_dupa)
  LOOP
    TRUNCATE pg_temp.mk318_postari, pg_temp.mk318_apeluri;
    v_upd := coalesce(now() + c.verificat, '2000-01-01'::timestamptz);
    IF c.status IS NOT NULL THEN
      INSERT INTO pg_temp.mk318_postari VALUES (1, c.status, now() + c.programat, now() + c.inceput, 'vechi', v_upd,
        CASE WHEN c.status = 'aprobata' THEN c_aprobator END);
    END IF;
    PERFORM pg_temp.mk318_tick();
    SELECT count(*) INTO v_n FROM pg_temp.mk318_apeluri;
    IF v_n <> c.asteptat THEN RAISE EXCEPTION 'PROBA: cazul "%" -> % apeluri (asteptat %)', c.nume, v_n, c.asteptat; END IF;
    IF c.status IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pg_temp.mk318_postari p WHERE p.status = c.stare_dupa
         AND CASE WHEN c.stare_dupa = 'de_verificat' AND c.status <> 'de_verificat'
                  THEN p.eroare LIKE '%NU se retrimite%' AND p.updated_at = now()
                  ELSE p.eroare = 'vechi' AND p.updated_at = v_upd END) THEN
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

  -- 3. lotul mare (r1 Jakarinos P1): 230 de incercari 'in_publicare' expirate deodata, plus 200 de clipuri 'in_procesare' vechi verificate
  --    de curand (NU se inchid, nu pornesc ceasul), un clip proaspat si o postare publicata veche: un singur tick inchide toate incercarile
  --    expirate (fara apel pentru ele), proaspatul tine ceasul pornit (1 apel)
  TRUNCATE pg_temp.mk318_postari, pg_temp.mk318_apeluri;
  INSERT INTO pg_temp.mk318_postari SELECT g, 'in_publicare', NULL, now() - interval '25 hours' - g * interval '1 second', 'vechi', '2000-01-01', NULL
    FROM generate_series(1, 230) g;
  INSERT INTO pg_temp.mk318_postari SELECT 1000 + g, 'in_procesare', NULL, now() - interval '26 hours', 'vechi', now() - interval '1 hour', NULL FROM generate_series(1, 200) g;
  INSERT INTO pg_temp.mk318_postari VALUES (2000, 'in_procesare', NULL, now() - interval '1 hour', 'vechi', now() - interval '10 minutes', NULL),
                                           (2001, 'publicata', now() - interval '40 hours', now() - interval '40 hours', 'vechi', '2000-01-01', NULL);
  PERFORM pg_temp.mk318_tick();
  IF (SELECT count(*) FROM pg_temp.mk318_postari WHERE status = 'de_verificat' AND eroare LIKE '%NU se retrimite%' AND updated_at = now()) <> 230
     OR (SELECT count(*) FROM pg_temp.mk318_postari WHERE status = 'in_publicare') <> 0
     OR (SELECT count(*) FROM pg_temp.mk318_postari WHERE status = 'in_procesare' AND eroare = 'vechi' AND updated_at <> now()) <> 201
     OR NOT EXISTS (SELECT 1 FROM pg_temp.mk318_postari WHERE id = 2001 AND status = 'publicata' AND eroare = 'vechi')
     OR (SELECT count(*) FROM pg_temp.mk318_apeluri) <> 1 THEN
    RAISE EXCEPTION 'PROBA: lotul de 230 de incercari expirate nu s-a inchis intr-un tick (sau a atins clipurile / alte randuri / apeluri)';
  END IF;
  -- fara clipul proaspat: tick-ul urmator nu mai cheama nimic (clipurile vechi au fost verificate acum 1 h)
  DELETE FROM pg_temp.mk318_postari WHERE id = 2000;
  TRUNCATE pg_temp.mk318_apeluri;
  PERFORM pg_temp.mk318_tick();
  IF (SELECT count(*) FROM pg_temp.mk318_apeluri) <> 0 THEN RAISE EXCEPTION 'PROBA: dupa inchiderea lotului ceasul tot cheama functia'; END IF;
  -- un clip vechi neverificat de 7 h -> un apel (verificarea rara)
  UPDATE pg_temp.mk318_postari SET updated_at = now() - interval '7 hours' WHERE id = 1001;
  PERFORM pg_temp.mk318_tick();
  IF (SELECT count(*) FROM pg_temp.mk318_apeluri) <> 1 THEN RAISE EXCEPTION 'PROBA: clipul vechi neverificat de 7 h nu porneste ceasul'; END IF;
  RAISE NOTICE 'OK lotul de 230 de incercari expirate: inchise intr-un tick, clipurile neatinse; apoi apel doar pentru clipul neverificat de 7 h';

  -- 4. (r2 Jakarinos P1) un rand refuzat de o regula nu anuleaza restul lotului: 50 expirate, id 7 refuzat, + o postare scadenta; apoi
  --    rezervarea functiei (aceeasi conditie ca meta-publish publicaPost: aprobata, aprobat_de nenul, programat_la trecut) o ia (r2 P2-05)
  TRUNCATE pg_temp.mk318_postari, pg_temp.mk318_apeluri;
  UPDATE pg_temp.mk318_cfg SET refuz_id = 7;
  INSERT INTO pg_temp.mk318_postari SELECT g, 'in_publicare', NULL, now() - interval '26 hours', 'vechi', '2000-01-01', NULL FROM generate_series(1, 50) g;
  INSERT INTO pg_temp.mk318_postari VALUES (3000, 'aprobata', now() - interval '1 minute', NULL, 'vechi', '2000-01-01', c_aprobator);
  PERFORM pg_temp.mk318_tick();
  IF (SELECT count(*) FROM pg_temp.mk318_postari WHERE status = 'de_verificat' AND eroare LIKE '%NU se retrimite%') <> 49
     OR NOT EXISTS (SELECT 1 FROM pg_temp.mk318_postari WHERE id = 7 AND status = 'in_publicare' AND eroare = 'vechi')
     OR (SELECT count(*) FROM pg_temp.mk318_apeluri) <> 1 THEN
    RAISE EXCEPTION 'PROBA: un rand refuzat a blocat lotul (sau publicarea programata)';
  END IF;
  UPDATE pg_temp.mk318_postari SET status = 'in_publicare', programat_la = NULL, publicare_inceput_la = now()
   WHERE id = 3000 AND status = 'aprobata' AND aprobat_de IS NOT NULL AND programat_la IS NOT NULL AND programat_la <= now();
  IF NOT FOUND THEN RAISE EXCEPTION 'PROBA: postarea programata nu trece de rezervarea functiei (aprobat_de / programat_la)'; END IF;
  UPDATE pg_temp.mk318_cfg SET refuz_id = NULL;
  RAISE NOTICE 'OK un rand refuzat: celelalte 49 la om, publicarea programata pleaca (rezervarea functiei o ia)';

  -- 5. (r2 Jakarinos P1) coada pg_net pica: (a) cu inchideri in acelasi tick -> raman, tick-ul nu pica; (b) fara inchideri -> eroarea
  --    merge mai departe ca azi
  TRUNCATE pg_temp.mk318_postari, pg_temp.mk318_apeluri;
  UPDATE pg_temp.mk318_cfg SET apel_pica = true;
  INSERT INTO pg_temp.mk318_postari SELECT g, 'in_publicare', NULL, now() - interval '26 hours', 'vechi', '2000-01-01', NULL FROM generate_series(1, 10) g;
  INSERT INTO pg_temp.mk318_postari VALUES (3000, 'aprobata', now() - interval '1 minute', NULL, 'vechi', '2000-01-01', c_aprobator);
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

  -- 6. (r5 Jakarinos P1) garda din baza pe tabela REALA, cu cont si randuri sintetice (anulate la ROLLBACK): un aprobator cu drept de
  --    editare (ca in ecran) NU poate marca "nu a aparut" (de_verificat -> eroare) clipul cu codul primit de la Facebook; fara cod trece;
  --    serverul (service_role, meta-publish cu raspunsul lui Facebook) trece si cu cod. Nicio alta scriere pe randuri reale.
  IF EXISTS (SELECT 1 FROM auth.users WHERE id = c_cont) OR EXISTS (SELECT 1 FROM public.profiles WHERE id = c_cont)
     OR EXISTS (SELECT 1 FROM public.marketing_postari WHERE id IN (c_rand, c_rand + 1)) THEN
    RAISE EXCEPTION 'PROBA: contul / randurile sintetice exista deja (alta rulare neterminata?)';
  END IF;
  INSERT INTO auth.users (id, email) VALUES (c_cont, 'c318a-1@example.invalid');
  INSERT INTO public.profiles (id, email, name, role, is_owner) VALUES (c_cont, 'c318a-1@example.invalid', 'TEST 318A', 'manager_santier', false)
    ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name, role = EXCLUDED.role, is_owner = EXCLUDED.is_owner;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES (c_cont, 'marketing', 'editor');
  INSERT INTO public.marketing_aprobatori (profile_id) VALUES (c_cont);
  IF public.fn_marketing_poate_aproba(c_cont) IS NOT TRUE THEN RAISE EXCEPTION 'PROBA: contul sintetic nu e aprobator cu drept de editare'; END IF;
  -- doua postari libere 'de_verificat' scrise ca server (postgres): una cu codul clipului, una fara
  INSERT INTO public.marketing_postari (id, tip, site_id, titlu, text_postare, poze, status, publicare_incercare, publicare_inceput_la, fb_video_id, eroare)
  VALUES (c_rand, 'libera', NULL, 'proba 318 clip', 'proba', '{}', 'de_verificat', gen_random_uuid(), now() - interval '1 hour', 'proba318clip', 'neclar'),
         (c_rand + 1, 'libera', NULL, 'proba 318 poze', 'proba', '{}', 'de_verificat', gen_random_uuid(), now() - interval '1 hour', NULL, 'neclar');
  -- ca aprobatorul sintetic (authenticated + JWT in ambele locuri, ca PostgREST)
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', c_cont, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', c_cont::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    UPDATE public.marketing_postari SET status = 'eroare', updated_at = now() WHERE id = c_rand AND status = 'de_verificat';
    v_st := CASE WHEN FOUND THEN '00000 scris' ELSE '00000 niciun rand' END;
  EXCEPTION WHEN OTHERS THEN v_st := SQLSTATE || ' ' || SQLERRM;
  END;
  IF v_st IS DISTINCT FROM 'PT409 MARKETING_CLIP_CUNOSCUT' THEN
    RAISE EXCEPTION 'PROBA: "nu a aparut" din client pe clipul cu cod cunoscut a dat "%" (asteptat PT409 MARKETING_CLIP_CUNOSCUT)', v_st;
  END IF;
  BEGIN
    UPDATE public.marketing_postari SET status = 'eroare', updated_at = now() WHERE id = c_rand + 1 AND status = 'de_verificat';
    v_st := CASE WHEN FOUND THEN '00000 scris' ELSE '00000 niciun rand' END;
  EXCEPTION WHEN OTHERS THEN v_st := SQLSTATE || ' ' || SQLERRM;
  END;
  IF v_st IS DISTINCT FROM '00000 scris' THEN
    RAISE EXCEPTION 'PROBA: "nu a aparut" din client pe postarea FARA cod a dat "%" (asteptat scris)', v_st;
  END IF;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  IF NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE id = c_rand AND status = 'de_verificat' AND fb_video_id = 'proba318clip' AND eroare = 'neclar')
     OR NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE id = c_rand + 1 AND status = 'eroare' AND eroare LIKE 'Verificat de om%') THEN
    RAISE EXCEPTION 'PROBA: starea randurilor sintetice dupa scrierile clientului nu e cea asteptata';
  END IF;
  -- serverul (meta-publish, service_role): Facebook a spus "eroare de prelucrare" -> eroare, chiar cu codul cunoscut
  EXECUTE 'SET LOCAL ROLE service_role';
  BEGIN
    UPDATE public.marketing_postari SET status = 'eroare', eroare = 'Facebook nu a putut prelucra clipul (proba)', updated_at = now()
     WHERE id = c_rand AND status = 'de_verificat' AND fb_video_id = 'proba318clip';
    v_st := CASE WHEN FOUND THEN '00000 scris' ELSE '00000 niciun rand' END;
  EXCEPTION WHEN OTHERS THEN v_st := SQLSTATE || ' ' || SQLERRM;
  END;
  EXECUTE 'RESET ROLE';
  IF v_st IS DISTINCT FROM '00000 scris' OR NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE id = c_rand AND status = 'eroare' AND eroare LIKE 'Facebook nu a putut%') THEN
    RAISE EXCEPTION 'PROBA: serverul nu a putut scrie eroarea de prelucrare pe clipul cu cod ("%")', v_st;
  END IF;
  RAISE NOTICE 'OK garda din baza: "nu a aparut" din client refuzat (PT409 MARKETING_CLIP_CUNOSCUT) pe clipul cu cod, permis fara cod; serverul trece';
  RAISE NOTICE 'PROBA_20270318a_GATA';
END $proba$;
ROLLBACK;
