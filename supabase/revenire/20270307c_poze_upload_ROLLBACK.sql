-- Version 20270307300001. NEAPLICAT. Revenirea migrarii 20270307c (pozele prin functia edge poze-upload). Runner: scripts/livrare_migrare.sh.
-- Ce face (o tranzactie, deschisa de runner):
--   * PRE: obiectele migrarii exista si sunt EXACT cele livrate (deriva = refuz: amprentele functiilor si ale jurnalului, ACL-urile, politicile,
--     bucket-urile; aceleasi constante ca poarta); LOCK pe jurnal (NOWAIT) INAINTEA verificarii "fara date";
--   * refuza daca: jurnalul are intrari, bucket-urile poze-incarcare / portal-observatii au obiecte, o observatie are poza (poza_path);
--     revenirea NU sterge date (pozele / jurnalul raman la decizie separata);
--   * sterge: poarta, cele 3 functii, jurnalul, cele 2 politici restrictive, randurile celor 2 bucket-uri (goale, verificat);
--   * POST: obiectele lipsesc, drepturile EXECUTE ale clientilor = inainte minus EXACT functiile pozelor; stampilele Izometrie calculate + POST.
-- Edge-ul poze-upload trebuie oprit / retras INAINTE (comutatorul POZE_UPLOAD_ACTIV) - altfel cererile lui primesc erori (fara efecte).
-- IZO_PORTI: ritualul complet (PRE verde, schimbarea, cele 5 stampile calculate, POST verde).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270307c_poze_upload_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270307c revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270307c revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270307c revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $pre$
DECLARE v text; s text; v_acl text[]; v_lipsa text[];
  -- C_REVENIRE inceput
  c_poarta_poze CONSTANT text := 'd8a6e0d3c4b965268a87e934bb503d90';
  -- C_REVENIRE sfarsit
BEGIN
  IF to_regclass('public.poze_upload_jurnal') IS NULL OR to_regprocedure('public.fn_portal_porti_lipsa_poze()') IS NULL
     OR to_regprocedure('public.fn_poze_upload_cere(text, bigint, uuid, integer)') IS NULL OR to_regprocedure('public.fn_poze_upload_verifica(uuid)') IS NULL
     OR to_regprocedure('public.fn_poze_upload_incheie(uuid, text, text, text)') IS NULL THEN
    RAISE EXCEPTION '20270307c revenire: migrarea nu e aplicata (obiectele lipsesc)';
  END IF;
  -- L14: lock INAINTEA verificarii "fara date" (o cerere concurenta nu poate scrie intre verificare si DROP)
  LOCK TABLE public.poze_upload_jurnal IN ACCESS EXCLUSIVE MODE NOWAIT;
  -- deriva: poarta e cea livrata (corpul) si, cu constantele ei, nu raporteaza nimic din partea pozelor (functii, amprente, jurnal, storage)
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_poze()'))
       IS DISTINCT FROM c_poarta_poze THEN
    RAISE EXCEPTION '20270307c revenire: poarta pozelor nu e cea livrata - nimic schimbat';
  END IF;
  SELECT array_agg(x) INTO v_lipsa FROM unnest(public.fn_portal_porti_lipsa_poze()) x WHERE x LIKE 'poze %';
  IF v_lipsa IS NOT NULL THEN
    RAISE EXCEPTION '20270307c revenire: deriva fata de forma livrata (%) - nimic schimbat', array_to_string(v_lipsa, '; ');
  END IF;
  -- fara date: jurnalul gol, bucket-urile noi goale, nicio observatie cu poza
  IF EXISTS (SELECT 1 FROM public.poze_upload_jurnal) THEN
    RAISE EXCEPTION '20270307c revenire: jurnalul pozelor are intrari - revenirea nu sterge date (decizie separata)';
  END IF;
  IF EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id IN ('poze-incarcare', 'portal-observatii')) THEN
    RAISE EXCEPTION '20270307c revenire: bucket-urile poze-incarcare / portal-observatii au obiecte - revenirea nu sterge poze';
  END IF;
  IF EXISTS (SELECT 1 FROM public.portal_observatii o WHERE o.poza_path IS NOT NULL) THEN
    RAISE EXCEPTION '20270307c revenire: exista observatii cu poza - revenirea nu le poate lasa fara bucket';
  END IF;
  -- drepturile EXECUTE inainte (POST: dupa = inainte minus EXACT functiile pozelor)
  FOREACH v IN ARRAY ARRAY['anon', 'authenticated', 'teren', 'service_role'] LOOP
    PERFORM set_config('gazpet.poze_rev_exec_' || v, coalesce((SELECT string_agg(p.oid::regprocedure::text, chr(30) ORDER BY p.oid::regprocedure::text)
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege(v, p.oid, 'EXECUTE')), ''), true);
  END LOOP;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270307c revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

DROP FUNCTION public.fn_portal_porti_lipsa_poze();
DROP FUNCTION public.fn_poze_upload_cere(text, bigint, uuid, integer);
DROP FUNCTION public.fn_poze_upload_verifica(uuid);
DROP FUNCTION public.fn_poze_upload_incheie(uuid, text, text, text);
DROP TABLE public.poze_upload_jurnal;
DROP POLICY poze_upload_r_obiecte ON storage.objects;
DROP POLICY poze_upload_r_bucketuri ON storage.buckets;
-- randurile bucket-urilor (goale, verificat in PRE): garda Supabase protect_delete cere storage.allow_delete_query, LOCAL tranzactiei
DO $bucket$
DECLARE n integer;
BEGIN
  PERFORM set_config('storage.allow_delete_query', 'true', true);
  DELETE FROM storage.buckets b WHERE b.id IN ('poze-incarcare', 'portal-observatii')
    AND NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = b.id);
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('storage.allow_delete_query', 'false', true);
  IF n <> 2 THEN
    RAISE EXCEPTION '20270307c revenire: bucket-urile nu au putut fi sterse exact (%)', n;
  END IF;
END $bucket$;

DO $post$
DECLARE r text; v_retrase text[]; v_asteptat text[];
BEGIN
  IF to_regclass('public.poze_upload_jurnal') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND p.proname IN ('fn_poze_upload_cere', 'fn_poze_upload_verifica', 'fn_poze_upload_incheie', 'fn_portal_porti_lipsa_poze'))
     OR EXISTS (SELECT 1 FROM pg_policy po WHERE po.polname IN ('poze_upload_r_obiecte', 'poze_upload_r_bucketuri'))
     OR EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id IN ('poze-incarcare', 'portal-observatii')) THEN
    RAISE EXCEPTION '20270307c revenire: obiectele pozelor nu au fost sterse toate';
  END IF;
  -- drepturile EXECUTE: dupa = inainte minus EXACT functiile pozelor; nimic nou
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'teren', 'service_role'] LOOP
    v_asteptat := CASE r WHEN 'authenticated' THEN ARRAY['fn_poze_upload_cere(text,bigint,uuid,integer)', 'fn_poze_upload_verifica(uuid)']
                         WHEN 'teren' THEN ARRAY['fn_poze_upload_cere(text,bigint,uuid,integer)', 'fn_poze_upload_verifica(uuid)']
                         WHEN 'service_role' THEN ARRAY['fn_poze_upload_incheie(uuid,text,text,text)']
                         ELSE NULL END;
    SELECT array_agg(y ORDER BY y) INTO v_retrase FROM (SELECT y FROM unnest(string_to_array(current_setting('gazpet.poze_rev_exec_' || r, true), chr(30))) y
        EXCEPT SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
          AND has_function_privilege(r, p.oid, 'EXECUTE')) d;
    IF v_retrase IS DISTINCT FROM v_asteptat
       OR EXISTS (SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege(r, p.oid, 'EXECUTE')
                  EXCEPT SELECT y FROM unnest(string_to_array(current_setting('gazpet.poze_rev_exec_' || r, true), chr(30))) y) THEN
      RAISE EXCEPTION '20270307c revenire: drepturile EXECUTE ale lui % nu sunt cele asteptate (%)', r, v_retrase;
    END IF;
    PERFORM set_config('gazpet.poze_rev_exec_' || r, '', true);
  END LOOP;
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270307c revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
END $post$;
