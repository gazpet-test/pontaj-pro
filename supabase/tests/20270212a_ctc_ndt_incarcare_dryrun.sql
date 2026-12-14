-- DRY 20270212a_ctc_ndt_incarcare: se ruleaza DUPA 20270212a, intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_ctc_ndt_incarcare_local.mjs). Nimic nu ramane scris.
-- Conturi si firma SINTETICE (fara date reale): u_adm = modulul ctc (admin, scrie), u_view = modulul ctc (viewer), u_of = doar ofertare.
--   Fiecare pas ruleaza ca rolul authenticated cu JWT-ul contului (ambele surse: request.jwt.claim.sub si request.jwt.claims), verificat la
--   fiecare pas: auth.uid(), current_user, rol fara BYPASSRLS. Obiectul din stocare (ce ar urca edge-ul) se scrie ca postgres.
--   t_drept      viewer / ofertare fara CTC = 42501 pe rezervare, firma noua, corectare; admin trece;
--   t_firma      firma noua (CUI valid sintetic 9999999994), reluarea cu aceeasi cheie = aceeasi firma, numele dublu = PT409, CUI invalid = 22023;
--   t_incarcare  rezervare → fara fisier = PT412 → obiect in stocare → fara confirmarea edge-ului = PT412 (r3), contul CTC nu o poate emite
--                (42501) → confirmarea (ca postgres, in locul edge-ului) → finalizare: document autorizatie_ndt pe calea rezervata, autorul;
--                Ofertarea (u_of) vede documentul; CTC (u_view) il vede in lista NDT;
--   t_inlocuire  fisierul inlocuit pe documentul nou (versiunea din detalii); calea veche in jurnal; versiune veche = PT409;
--   t_corectura  datele corectate (CAS), valorile vechi in jurnal, ISO = PT404;
--   t_jurnal     jurnalul nu se citeste direct (42501) de admin / ofertare.
-- FIXTURI: pe clona, daca profiles / user_module_access / ofertare_parteneri / storage.objects cer alte coloane NOT NULL, se completeaza doar aici.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $fix$
DECLARE u uuid; m text; n text;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'DRY 20270212a PRECONDITIE: se ruleaza ca postgres (acum %)', current_user; END IF;
  IF nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL OR nullif(current_setting('request.jwt.claims', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'DRY 20270212a PRECONDITIE: sesiune proaspata (fara JWT setat inainte)';
  END IF;
  IF to_regprocedure('public.fn_ndt_aut_rezerva(uuid, bigint, bigint, text, jsonb, text, bigint)') IS NULL THEN
    RAISE EXCEPTION 't_drept FAIL: migrarea 20270212a nu e aplicata (RPC-urile lipsesc)';
  END IF;
  FOR u, m, n IN SELECT * FROM (VALUES ('f0000000-0000-4000-8000-0000000212a1'::uuid, 'ctc', 'admin'), ('f0000000-0000-4000-8000-0000000212a2'::uuid, 'ctc', 'viewer'),
                                       ('f0000000-0000-4000-8000-0000000212a3'::uuid, 'ofertare', 'admin')) v LOOP
    IF to_regclass('auth.users') IS NOT NULL THEN
      EXECUTE 'INSERT INTO auth.users (id) VALUES ($1) ON CONFLICT (id) DO NOTHING' USING u;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.profiles'::regclass AND attname = 'role' AND NOT attisdropped) THEN
      EXECUTE 'INSERT INTO public.profiles (id, is_owner, name, role) VALUES ($1, false, $2, ''teren'') ON CONFLICT (id) DO NOTHING' USING u, 'DRY ' || m || ' ' || n;
    ELSE
      INSERT INTO public.profiles (id, is_owner, name) VALUES (u, false, 'DRY ' || m || ' ' || n) ON CONFLICT (id) DO NOTHING;
    END IF;
    INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES (u, m, n);
  END LOOP;
END $fix$;
CREATE FUNCTION pg_temp.rd_u(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE k WHEN 'adm' THEN 'f0000000-0000-4000-8000-0000000212a1' WHEN 'view' THEN 'f0000000-0000-4000-8000-0000000212a2'
                ELSE 'f0000000-0000-4000-8000-0000000212a3' END::uuid $f$;
-- devine contul k (rolul authenticated, ambele surse JWT), verificat; înapoi la postgres cu rd_postgres()
CREATE FUNCTION pg_temp.rd_ca(k text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pg_temp.rd_u(k)::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.rd_u(k)::text, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF current_user <> 'authenticated' OR auth.uid() IS DISTINCT FROM pg_temp.rd_u(k)
     OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'rd_ca: identitate gresita (rol %, uid %)', current_user, auth.uid();
  END IF;
END $f$;
CREATE FUNCTION pg_temp.rd_postgres() RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'rd_postgres: rol %', current_user; END IF;
END $f$;
-- obiectul din stocare, ca l-ar urca edge-ul (service_role); aici ca postgres, în tranzacția cu ROLLBACK
CREATE FUNCTION pg_temp.rd_obiect(cale text, marime bigint) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('ofertare', cale, jsonb_build_object('size', marime, 'mimetype', 'application/pdf'));
END $f$;
-- cheia unei intenții = UUID v7 proaspăt (BD acceptă o cheie NOUĂ doar 10 minute de la momentul din cheie; ecran r2)
CREATE FUNCTION pg_temp.rd_k() RETURNS uuid LANGUAGE sql VOLATILE AS $f$
  SELECT (lpad(to_hex((extract(epoch FROM clock_timestamp()) * 1000)::bigint), 12, '0') || '7' || substr(md5(random()::text), 1, 3)
          || '8' || substr(md5(random()::text), 1, 15))::uuid $f$;
GRANT EXECUTE ON FUNCTION pg_temp.rd_u(text), pg_temp.rd_ca(text), pg_temp.rd_postgres(), pg_temp.rd_k() TO authenticated;
CREATE TEMP TABLE rd_st (k text PRIMARY KEY, v text);
GRANT SELECT ON rd_st TO authenticated;
CREATE FUNCTION pg_temp.rd_date(nr text) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT jsonb_build_object('numar_document', nr, 'emitent', 'DRY EMITENT', 'metoda', 'RT', 'data_emitere', '2026-01-10',
                            'data_valabilitate', '2099-01-01', 'fara_expirare', false) $f$;

-- ── t_drept ──
DO $t$
DECLARE k text;
BEGIN
  FOREACH k IN ARRAY ARRAY['view', 'of'] LOOP
    BEGIN
      PERFORM pg_temp.rd_ca(k);
      PERFORM public.fn_ndt_aut_firma_noua(pg_temp.rd_k(), 'DRY NDT FIRMA DREPT', '9999999994');
      RAISE EXCEPTION 't_drept FAIL: % a creat o firma', k;
    EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.rd_postgres();
    END;
    BEGIN
      PERFORM pg_temp.rd_ca(k);
      PERFORM public.fn_ndt_aut_rezerva(pg_temp.rd_k(), 1, NULL, NULL, pg_temp.rd_date('DRY-D'), repeat('a', 64), 1000);
      RAISE EXCEPTION 't_drept FAIL: % a rezervat', k;
    EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.rd_postgres();
    END;
    BEGIN
      PERFORM pg_temp.rd_ca(k);
      PERFORM public.fn_ndt_aut_corecteaza(pg_temp.rd_k(), 1, repeat('f', 32), pg_temp.rd_date('DRY-D'));
      RAISE EXCEPTION 't_drept FAIL: % a corectat', k;
    EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.rd_postgres();
    END;
  END LOOP;
  PERFORM pg_temp.rd_ca('adm');
  IF public.fn_ndt_aut_intentie(pg_temp.rd_k()) IS DISTINCT FROM '{"stare": "necunoscuta", "expirata": false}'::jsonb THEN
    RAISE EXCEPTION 't_drept FAIL: cheie noua necunoscuta (asteptat necunoscuta, neexpirata)';
  END IF;
  -- ecran r2: o cheie veche de 11 minute (sau v4) nu mai poate fi acceptata ca cerere noua → expirata; rezervarea cu ea = 22023
  IF public.fn_ndt_aut_intentie(('00000000-0000-4000-8000-' || lpad('1', 12, '0'))::uuid) ->> 'expirata' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 't_drept FAIL: cheia v4 nu e expirata';
  END IF;
  BEGIN
    PERFORM public.fn_ndt_aut_rezerva(('00000000-0000-4000-8000-' || lpad('2', 12, '0'))::uuid, 1, NULL, NULL, pg_temp.rd_date('DRY-V4'), repeat('a', 64), 1000);
    RAISE EXCEPTION 't_drept FAIL: rezervare cu cheie v4 acceptata';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  PERFORM pg_temp.rd_postgres();
  RAISE NOTICE 'DRY 20270212a t_drept OK';
END $t$;

-- ── t_firma ──
DO $t$
DECLARE v_k uuid := pg_temp.rd_k(); v_r jsonb; v_r2 jsonb; v_p record;
BEGIN
  PERFORM pg_temp.rd_ca('adm');
  v_r := public.fn_ndt_aut_firma_noua(v_k, 'DRY NDT FIRMA NOUA ' || txid_current(), 'RO 9999999994');
  v_r2 := public.fn_ndt_aut_firma_noua(v_k, 'DRY NDT FIRMA NOUA ' || txid_current(), 'RO 9999999994');
  PERFORM pg_temp.rd_postgres();
  SELECT nume, cui, tip_relatie INTO v_p FROM public.ofertare_parteneri WHERE id = (v_r ->> 'partener_id')::bigint;
  IF v_r ->> 'stare' <> 'aplicat' OR v_r2 ->> 'partener_id' <> v_r ->> 'partener_id' OR (v_r2 ->> 'repetat')::boolean IS NOT TRUE
     OR v_p.cui <> 'RO9999999994' OR v_p.tip_relatie <> 'furnizor_servicii' THEN
    RAISE EXCEPTION 't_firma FAIL: %, %, %', v_r, v_r2, row_to_json(v_p);
  END IF;
  INSERT INTO rd_st VALUES ('p', v_r ->> 'partener_id');
  BEGIN
    PERFORM pg_temp.rd_ca('adm');
    PERFORM public.fn_ndt_aut_firma_noua(pg_temp.rd_k(), lower('DRY NDT FIRMA NOUA ' || txid_current()), '1590082');
    RAISE EXCEPTION 't_firma FAIL: nume dublu acceptat';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN PERFORM pg_temp.rd_postgres();
  END;
  BEGIN
    PERFORM pg_temp.rd_ca('adm');
    PERFORM public.fn_ndt_aut_firma_noua(pg_temp.rd_k(), 'DRY NDT FIRMA CUI GRESIT', '9999999995');
    RAISE EXCEPTION 't_firma FAIL: CUI invalid acceptat';
  EXCEPTION WHEN invalid_parameter_value THEN PERFORM pg_temp.rd_postgres();
  END;
  RAISE NOTICE 'DRY 20270212a t_firma OK';
END $t$;

-- ── t_incarcare ──
DO $t$
DECLARE v_k uuid := pg_temp.rd_k(); v_p bigint := (SELECT v FROM rd_st WHERE k = 'p')::bigint; v_r jsonb; v_d record; v_n integer;
BEGIN
  PERFORM pg_temp.rd_ca('adm');
  v_r := public.fn_ndt_aut_rezerva(v_k, v_p, NULL, NULL, pg_temp.rd_date('DRY-RT-1'), repeat('a', 64), 1234);
  IF v_r ->> 'stare' <> 'rezervat' OR v_r ->> 'cale' <> 'parteneri/' || v_p || '/ndt/' || v_k || '.pdf' THEN RAISE EXCEPTION 't_incarcare FAIL: rezervare %', v_r; END IF;
  BEGIN
    PERFORM public.fn_ndt_aut_finalizeaza(v_k);
    RAISE EXCEPTION 't_incarcare FAIL: finalizare fara fisier';
  EXCEPTION WHEN SQLSTATE 'PT412' THEN NULL;
  END;
  PERFORM pg_temp.rd_postgres();
  PERFORM pg_temp.rd_obiect(v_r ->> 'cale', 1234);
  -- r3: obiectul există, dar fără confirmarea edge-ului finalizarea refuză (apelul direct al autorului)
  PERFORM pg_temp.rd_ca('adm');
  BEGIN
    PERFORM public.fn_ndt_aut_finalizeaza(v_k);
    RAISE EXCEPTION 't_incarcare FAIL: finalizare fara confirmarea edge-ului';
  EXCEPTION WHEN SQLSTATE 'PT412' THEN NULL;
  END;
  BEGIN
    PERFORM public.fn_ndt_aut_confirma(v_k, repeat('a', 64));
    RAISE EXCEPTION 't_incarcare FAIL: contul CTC a emis singur confirmarea';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM pg_temp.rd_postgres();
  PERFORM public.fn_ndt_aut_confirma(v_k, repeat('a', 64));   -- în locul edge-ului (service_role)
  PERFORM pg_temp.rd_ca('adm');
  v_r := public.fn_ndt_aut_finalizeaza(v_k);
  PERFORM pg_temp.rd_postgres();
  SELECT * INTO v_d FROM public.ofertare_parteneri_documente WHERE id = (v_r ->> 'document_id')::bigint;
  IF v_r ->> 'stare' <> 'aplicat' OR v_d.categorie <> 'autorizatie_ndt' OR v_d.partener_id <> v_p OR v_d.fisier_path <> 'parteneri/' || v_p || '/ndt/' || v_k || '.pdf'
     OR v_d.creat_de <> pg_temp.rd_u('adm') OR v_d.numar_document <> 'DRY-RT-1' THEN
    RAISE EXCEPTION 't_incarcare FAIL: %, %', v_r, row_to_json(v_d);
  END IF;
  INSERT INTO rd_st VALUES ('d', v_d.id::text);
  PERFORM pg_temp.rd_ca('of');
  SELECT count(*) INTO v_n FROM public.ofertare_parteneri_documente WHERE id = v_d.id;
  PERFORM pg_temp.rd_postgres();
  IF v_n <> 1 THEN RAISE EXCEPTION 't_incarcare FAIL: Ofertarea nu vede documentul'; END IF;
  PERFORM pg_temp.rd_ca('view');
  SELECT count(*) INTO v_n FROM public.fn_ctc_autorizatii_ndt() WHERE id = v_d.id AND are_fisier;
  PERFORM pg_temp.rd_postgres();
  IF v_n <> 1 THEN RAISE EXCEPTION 't_incarcare FAIL: lista CTC nu arata documentul'; END IF;
  RAISE NOTICE 'DRY 20270212a t_incarcare OK';
END $t$;

-- ── t_inlocuire ──
DO $t$
DECLARE v_k uuid := pg_temp.rd_k(); v_doc bigint := (SELECT v FROM rd_st WHERE k = 'd')::bigint; v_det jsonb; v_r jsonb; v_vechi text; v_j record;
BEGIN
  SELECT fisier_path INTO v_vechi FROM public.ofertare_parteneri_documente WHERE id = v_doc;
  PERFORM pg_temp.rd_ca('adm');
  v_det := public.fn_ndt_aut_detalii(v_doc);
  v_r := public.fn_ndt_aut_rezerva(v_k, NULL, v_doc, v_det ->> 'versiune', NULL, repeat('b', 64), 999);
  PERFORM pg_temp.rd_postgres();
  PERFORM pg_temp.rd_obiect(v_r ->> 'cale', 999);
  PERFORM public.fn_ndt_aut_confirma(v_k, repeat('b', 64));   -- în locul edge-ului (service_role)
  PERFORM pg_temp.rd_ca('adm');
  v_r := public.fn_ndt_aut_finalizeaza(v_k);
  BEGIN
    PERFORM public.fn_ndt_aut_rezerva(pg_temp.rd_k(), NULL, v_doc, v_det ->> 'versiune', NULL, repeat('c', 64), 999);
    RAISE EXCEPTION 't_inlocuire FAIL: versiune veche acceptata';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
  END;
  PERFORM pg_temp.rd_postgres();
  SELECT j.cale_veche, d.fisier_path INTO v_j FROM public.ndt_aut_jurnal j JOIN public.ofertare_parteneri_documente d ON d.id = j.document_id WHERE j.cheie = v_k;
  IF v_r ->> 'stare' <> 'aplicat' OR v_j.cale_veche IS DISTINCT FROM v_vechi OR v_j.fisier_path <> 'parteneri/' || (SELECT v FROM rd_st WHERE k = 'p') || '/ndt/' || v_k || '.pdf'
     OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'ofertare' AND name = v_vechi) THEN
    RAISE EXCEPTION 't_inlocuire FAIL: %, %', v_r, row_to_json(v_j);
  END IF;
  RAISE NOTICE 'DRY 20270212a t_inlocuire OK';
END $t$;

-- ── t_corectura ──
DO $t$
DECLARE v_k uuid := pg_temp.rd_k(); v_doc bigint := (SELECT v FROM rd_st WHERE k = 'd')::bigint; v_det jsonb; v_r jsonb; v_d record; v_iso bigint;
BEGIN
  PERFORM pg_temp.rd_ca('adm');
  v_det := public.fn_ndt_aut_detalii(v_doc);
  v_r := public.fn_ndt_aut_corecteaza(v_k, v_doc, v_det ->> 'versiune',
           jsonb_build_object('numar_document', 'DRY-RT-1-C', 'emitent', NULL, 'metoda', 'UT', 'data_emitere', NULL, 'data_valabilitate', NULL, 'fara_expirare', true));
  PERFORM pg_temp.rd_postgres();
  SELECT * INTO v_d FROM public.ofertare_parteneri_documente WHERE id = v_doc;
  IF v_r ->> 'stare' <> 'aplicat' OR v_d.numar_document <> 'DRY-RT-1-C' OR v_d.domeniu <> 'UT' OR v_d.fara_expirare IS NOT TRUE OR v_d.data_valabilitate IS NOT NULL
     OR v_d.categorie <> 'autorizatie_ndt'
     OR (SELECT inainte ->> 'numar_document' FROM public.ndt_aut_jurnal WHERE cheie = v_k) <> 'DRY-RT-1' THEN
    RAISE EXCEPTION 't_corectura FAIL: %, %', v_r, row_to_json(v_d);
  END IF;
  PERFORM pg_temp.rd_ca('of');
  INSERT INTO public.ofertare_parteneri_documente (partener_id, categorie, denumire, numar_document)
    VALUES ((SELECT v FROM rd_st WHERE k = 'p')::bigint, 'iso', 'DRY ISO', 'DRY-ISO') RETURNING id INTO v_iso;
  PERFORM pg_temp.rd_postgres();
  BEGIN
    PERFORM pg_temp.rd_ca('adm');
    PERFORM public.fn_ndt_aut_corecteaza(pg_temp.rd_k(), v_iso, repeat('f', 32), pg_temp.rd_date('DRY-ISO-X'));
    RAISE EXCEPTION 't_corectura FAIL: ISO corectat din CTC';
  EXCEPTION WHEN SQLSTATE 'PT404' THEN PERFORM pg_temp.rd_postgres();
  END;
  RAISE NOTICE 'DRY 20270212a t_corectura OK';
END $t$;

-- ── t_jurnal ──
DO $t$
DECLARE k text; v_n integer;
BEGIN
  FOREACH k IN ARRAY ARRAY['adm', 'of'] LOOP
    BEGIN
      PERFORM pg_temp.rd_ca(k);
      SELECT count(*) INTO v_n FROM public.ndt_aut_jurnal;
      RAISE EXCEPTION 't_jurnal FAIL: % citeste jurnalul direct', k;
    EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.rd_postgres();
    END;
  END LOOP;
  RAISE NOTICE 'DRY 20270212a t_jurnal OK';
  RAISE NOTICE 'DRY 20270212a TOTUL OK';
END $t$;
ROLLBACK;
