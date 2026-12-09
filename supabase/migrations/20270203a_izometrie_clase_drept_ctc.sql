-- Version 20270203120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
-- PLAFONUL EXTINS: aceeasi clasa Izometrie ca 20270121a / 20270133a; amprenta globala depaseste bugetul standard pe productie.
-- Manifest: supabase/migrations/20270203a_izometrie_clase_drept_ctc.l15.tsv (generat de coordonator pe clona, L15 v2).
-- Numar liber LOCAL; verificarea tuturor branch-urilor origin ramane coordonatorului (fara Git aici).
-- Decizia owner 28.11.2026: CTC activ cu citirea proiectului poate incarca / confirma / anula CLASE.
-- Doar dreptul + mesajul 42501 se schimba in corpurile 20270116a; coordonate / subcontractor / export neatinse.
-- Lock-uri RPC neschimbate: tronson FOR UPDATE -> sursa FOR UPDATE -> intervale.
-- Storage CTC: numai clase-<uuid minuscul>.txt; MP / owner pastreaza scrierea existenta.
-- Fara scrieri de date. Runnerul furnizeaza BEGIN / COMMIT si fingerprint global L15 v2.
-- Revenire: supabase/revenire/20270203a_izometrie_clase_drept_ctc_ROLLBACK.sql; 2000 ms, fara amprenta globala.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270203a_izometrie_clase_drept_ctc:' || txid_current() THEN
    RAISE EXCEPTION '20270203a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270203a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270203a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270203a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270203a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270203a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN RAISE EXCEPTION '20270203a: portile lipsesc'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270203a: portile Izometrie nu sunt verzi';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'fn_sud_drept_clase') THEN
    RAISE EXCEPTION '20270203a: fn_sud_drept_clase exista deja';
  END IF;
  IF EXISTS (SELECT 1 FROM (VALUES
    ('public.fn_sud_clase_incarca(bigint, text, text, text, jsonb)', '4c8235c026a2d2c1505fb0e0e4ac1061', 'plpgsql', 'v', true, true, 'bigint'),
    ('public.fn_sud_clase_confirma(bigint, integer, jsonb)', '84ea261efe677093c334d2af3dd70bd2', 'plpgsql', 'v', true, true, 'integer'),
    ('public.fn_sud_clase_anuleaza(bigint, integer, text)', 'd20656cf296ec8a76b6d73939c46fe1f', 'plpgsql', 'v', true, true, 'void'),
    ('public.fn_sud_drept_buletine(bigint)', '8c722a84c21eef3321683e8c42df2899', 'sql', 's', true, true, 'boolean'),
    ('public.fn_sud_doc_fisier_ok(bigint, bigint, text)', 'ae5a46b64a8d9a7e120a33c9e37c23b1', 'sql', 's', false, false, 'boolean')) a(sig, amprenta, limbaj, volatil, definer, cu_auth, rezultat)
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.sig)
    LEFT JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
       OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM a.definer
       OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
       OR l.lanname IS DISTINCT FROM a.limbaj OR p.provolatile::text IS DISTINCT FROM a.volatil
       OR p.proretset OR p.prorettype IS DISTINCT FROM to_regtype(a.rezultat)
       OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.cu_auth
       OR (SELECT string_agg(CASE WHEN e.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || '=' || e.privilege_type || ':' || e.is_grantable::text || ':' || pg_get_userbyid(e.grantor), ',' ORDER BY e.grantee::regrole::text, e.privilege_type)
             FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e)
          IS DISTINCT FROM CASE WHEN a.cu_auth THEN 'authenticated=EXECUTE:false:postgres,postgres=EXECUTE:false:postgres' ELSE 'postgres=EXECUTE:false:postgres' END) THEN
    RAISE EXCEPTION '20270203a pre: functii corp / owner / DEFINER / cale / ACL';
  END IF;
  IF EXISTS (SELECT 1 FROM (VALUES
    ('sud_doc_incarcare', true, '((bucket_id = ''izo-sud-doc''::text) AND (name ~ ''^[0-9]{1,18}/[0-9]{1,18}/[^/]+$''::text) AND (owner_id = (( SELECT auth.uid() AS uid))::text) AND (EXISTS ( SELECT 1 FROM executie_tronsoane t WHERE ((t.id = (split_part(objects.name, ''/''::text, 2))::bigint) AND (t.proiect_id = (split_part(objects.name, ''/''::text, 1))::bigint)))) AND ( SELECT fn_sud_drept((split_part(objects.name, ''/''::text, 1))::bigint, ''scriere''::text) AS fn_sud_drept))'),
    ('sud_doc_r_ins', false, '((bucket_id IS DISTINCT FROM ''izo-sud-doc''::text) OR ((auth.uid() IS NOT NULL) AND (name ~ ''^[0-9]{1,18}/[0-9]{1,18}/[^/]+$''::text) AND (owner_id = (auth.uid())::text) AND fn_sud_drept((split_part(name, ''/''::text, 1))::bigint, ''scriere''::text) AND (EXISTS ( SELECT 1 FROM executie_tronsoane t WHERE ((t.id = (split_part(objects.name, ''/''::text, 2))::bigint) AND (t.proiect_id = (split_part(objects.name, ''/''::text, 1))::bigint))))))')) a(n, permisiva, expresie)
    LEFT JOIN pg_policy p ON p.polrelid = 'storage.objects'::regclass AND p.polname = a.n
    WHERE p.polname IS NULL OR p.polcmd IS DISTINCT FROM 'a'::"char" OR p.polpermissive IS DISTINCT FROM a.permisiva
       OR p.polroles IS DISTINCT FROM ARRAY['authenticated'::regrole::oid] OR p.polqual IS NOT NULL
       OR regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\s+', ' ', 'g') IS DISTINCT FROM a.expresie) THEN
    RAISE EXCEPTION '20270203a pre: politici Storage text / rol / comanda';
  END IF;
END $pre$;

CREATE FUNCTION public.fn_sud_drept_clase(p_proiect bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT coalesce(public.fn_sud_drept_buletine(p_proiect), false)
$f$;
REVOKE ALL ON FUNCTION public.fn_sud_drept_clase(bigint) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.fn_sud_drept_clase(bigint) TO authenticated;

CREATE OR REPLACE FUNCTION public.fn_sud_clase_incarca(p_tronson bigint, p_fisier_path text, p_fisier_nume text, p_sha256 text, p_citire jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_proiect bigint; v_id bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT proiect_id INTO v_proiect FROM public.executie_tronsoane WHERE id = p_tronson FOR UPDATE;
  IF v_proiect IS NULL THEN RAISE EXCEPTION 'sud: tronson inexistent' USING ERRCODE = '22023'; END IF;
  IF public.fn_sud_drept_clase(v_proiect) IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect sau responsabilul CTC' USING ERRCODE = '42501'; END IF;
  IF public.fn_sud_doc_fisier_ok(v_proiect, p_tronson, p_fisier_path) IS NOT TRUE THEN
    RAISE EXCEPTION 'sud: fisierul nu e in arhiva tronsonului, nu e incarcat de tine sau e mai vechi de o ora (reincarca-l)' USING ERRCODE = '22023';
  END IF;
  IF p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$' OR length(p_fisier_nume) > 300 THEN
    RAISE EXCEPTION 'sud: amprenta / numele fisierului invalide' USING ERRCODE = '22023';
  END IF;
  IF p_citire IS NOT NULL AND (jsonb_typeof(p_citire) <> 'object' OR octet_length(p_citire::text) > 2000000) THEN
    RAISE EXCEPTION 'sud: citirea AI are alt format sau e prea mare' USING ERRCODE = '22023';
  END IF;
  SELECT id INTO v_id FROM public.sud_clase_surse WHERE tronson_id = p_tronson AND stare <> 'anulat' LIMIT 1;
  IF v_id IS NOT NULL THEN RAISE EXCEPTION 'sud: clase_deja_incarcate:%', v_id USING ERRCODE = '23505'; END IF;
  SELECT id INTO v_id FROM public.sud_clase_surse WHERE proiect_id = v_proiect AND fisier_sha256 = p_sha256 AND stare <> 'anulat' LIMIT 1;
  IF v_id IS NOT NULL THEN RAISE EXCEPTION 'sud: fisier_deja_incarcat:%', v_id USING ERRCODE = '23505'; END IF;
  INSERT INTO public.sud_clase_surse (proiect_id, tronson_id, fisier_path, fisier_nume, fisier_sha256, citire, incarcat_de)
  VALUES (v_proiect, p_tronson, p_fisier_path, p_fisier_nume, p_sha256, p_citire, auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_sud_clase_confirma(p_sursa bigint, p_versiune integer, p_intervale jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_tronson bigint; v_tp bigint; s public.sud_clase_surse%ROWTYPE; v_i bigint; v_j bigint; v_rau text; v_n integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT tronson_id INTO v_tronson FROM public.sud_clase_surse WHERE id = p_sursa;
  IF v_tronson IS NULL THEN RAISE EXCEPTION 'sud: sursa claselor inexistenta' USING ERRCODE = '22023'; END IF;
  SELECT proiect_id INTO v_tp FROM public.executie_tronsoane WHERE id = v_tronson FOR UPDATE;
  IF v_tp IS NULL THEN RAISE EXCEPTION 'sud: tronsonul sursei claselor nu mai exista; anuleaza sursa' USING ERRCODE = '22023'; END IF;
  SELECT * INTO s FROM public.sud_clase_surse WHERE id = p_sursa FOR UPDATE;
  IF public.fn_sud_drept_clase(v_tp) IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect sau responsabilul CTC' USING ERRCODE = '42501'; END IF;
  IF s.stare <> 'ciorna' THEN RAISE EXCEPTION 'sud: sursa claselor nu e ciorna (%)', s.stare USING ERRCODE = '55000'; END IF;
  IF p_versiune IS DISTINCT FROM s.versiune THEN RAISE EXCEPTION 'sud: sursa claselor s-a schimbat intre timp; reincarca' USING ERRCODE = '40001'; END IF;
  IF v_tp IS DISTINCT FROM s.proiect_id THEN
    RAISE EXCEPTION 'sud: tronsonul sursei claselor a fost mutat pe alt proiect dupa incarcare; anuleaza si reincarca' USING ERRCODE = '22023';
  END IF;
  IF p_intervale IS NULL OR jsonb_typeof(p_intervale) <> 'array' OR jsonb_array_length(p_intervale) = 0 OR jsonb_array_length(p_intervale) > 500 THEN
    RAISE EXCEPTION 'sud: intervalele lipsesc sau sunt peste 500' USING ERRCODE = '22023';
  END IF;
  SELECT e.i, public.fn_sud_clasa_interval_valid(e.r) INTO v_i, v_rau FROM jsonb_array_elements(p_intervale) WITH ORDINALITY e(r, i)
   WHERE public.fn_sud_clasa_interval_valid(e.r) IS NOT NULL ORDER BY e.i LIMIT 1;
  IF v_i IS NOT NULL THEN RAISE EXCEPTION 'sud: intervalul % are alta forma (%)', v_i, v_rau USING ERRCODE = '22023'; END IF;
  SELECT a.i, b.i INTO v_i, v_j FROM jsonb_array_elements(p_intervale) WITH ORDINALITY a(r, i), jsonb_array_elements(p_intervale) WITH ORDINALITY b(r, i)
   WHERE a.i < b.i AND numrange((a.r->>'km_de')::numeric, (a.r->>'km_pana')::numeric, '[)') && numrange((b.r->>'km_de')::numeric, (b.r->>'km_pana')::numeric, '[)')
   ORDER BY a.i, b.i LIMIT 1;
  IF v_i IS NOT NULL THEN RAISE EXCEPTION 'sud: intervalele % si % se suprapun', v_i, v_j USING ERRCODE = '22023'; END IF;
  INSERT INTO public.sud_clase_interval (sursa_id, proiect_id, tronson_id, ordine, km_de, km_pana, clasa)
  SELECT s.id, s.proiect_id, s.tronson_id, e.i, (e.r->>'km_de')::numeric, (e.r->>'km_pana')::numeric, upper(btrim(e.r->>'clasa'))
    FROM jsonb_array_elements(p_intervale) WITH ORDINALITY e(r, i) ORDER BY e.i;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  UPDATE public.sud_clase_surse SET stare = 'confirmat', confirmat_de = auth.uid(), confirmat_la = now(), versiune = versiune + 1 WHERE id = s.id;
  RETURN v_n;
END $f$;

CREATE OR REPLACE FUNCTION public.fn_sud_clase_anuleaza(p_sursa bigint, p_versiune integer, p_motiv text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_tronson bigint; v_tp bigint; s public.sud_clase_surse%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sud: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT tronson_id INTO v_tronson FROM public.sud_clase_surse WHERE id = p_sursa;
  IF v_tronson IS NULL THEN RAISE EXCEPTION 'sud: sursa claselor inexistenta' USING ERRCODE = '22023'; END IF;
  SELECT proiect_id INTO v_tp FROM public.executie_tronsoane WHERE id = v_tronson FOR UPDATE;
  SELECT * INTO s FROM public.sud_clase_surse WHERE id = p_sursa FOR UPDATE;
  IF public.fn_sud_drept_clase(coalesce(v_tp, s.proiect_id)) IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect sau responsabilul CTC' USING ERRCODE = '42501'; END IF;
  IF s.stare = 'anulat' THEN RAISE EXCEPTION 'sud: sursa claselor e deja anulata' USING ERRCODE = '55000'; END IF;
  IF p_versiune IS DISTINCT FROM s.versiune THEN RAISE EXCEPTION 'sud: sursa claselor s-a schimbat intre timp; reincarca' USING ERRCODE = '40001'; END IF;
  IF length(btrim(coalesce(p_motiv, ''))) < 3 THEN RAISE EXCEPTION 'sud: motivul anularii e obligatoriu' USING ERRCODE = '22023'; END IF;
  UPDATE public.sud_clase_interval SET anulat = true WHERE sursa_id = s.id AND NOT anulat;
  UPDATE public.sud_clase_surse SET stare = 'anulat', anulat_de = auth.uid(), anulat_la = now(), anulat_motiv = btrim(p_motiv), versiune = versiune + 1
   WHERE id = s.id;
END $f$;

ALTER POLICY sud_doc_incarcare ON storage.objects
  WITH CHECK (bucket_id = 'izo-sud-doc' AND name ~ '^[0-9]{1,18}/[0-9]{1,18}/[^/]+$' AND owner_id = (SELECT auth.uid())::text
              AND EXISTS (SELECT 1 FROM public.executie_tronsoane t WHERE t.id = split_part(name, '/', 2)::bigint
                            AND t.proiect_id = split_part(name, '/', 1)::bigint)
              AND (SELECT (public.fn_sud_drept(split_part(name, '/', 1)::bigint, 'scriere') OR (public.fn_sud_drept_clase(split_part(name, '/', 1)::bigint) AND split_part(name, '/', 3) ~ E'^clase-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.txt$'))));

ALTER POLICY sud_doc_r_ins ON storage.objects
  WITH CHECK (bucket_id IS DISTINCT FROM 'izo-sud-doc' OR (auth.uid() IS NOT NULL AND name ~ '^[0-9]{1,18}/[0-9]{1,18}/[^/]+$'
              AND owner_id = auth.uid()::text AND (public.fn_sud_drept(split_part(name, '/', 1)::bigint, 'scriere') OR (public.fn_sud_drept_clase(split_part(name, '/', 1)::bigint) AND split_part(name, '/', 3) ~ E'^clase-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.txt$'))
              AND EXISTS (SELECT 1 FROM public.executie_tronsoane t WHERE t.id = split_part(name, '/', 2)::bigint
                            AND t.proiect_id = split_part(name, '/', 1)::bigint)));

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM (VALUES
    ('public.fn_sud_clase_incarca(bigint, text, text, text, jsonb)', '426679206a551129ae2ac7c93ae14155', 'plpgsql', 'v', true, true, 'bigint'),
    ('public.fn_sud_clase_confirma(bigint, integer, jsonb)', '4e030b47c2a193dec0572cffa09962d4', 'plpgsql', 'v', true, true, 'integer'),
    ('public.fn_sud_clase_anuleaza(bigint, integer, text)', 'fae3524fe37148b75bbf39b9479af522', 'plpgsql', 'v', true, true, 'void'),
    ('public.fn_sud_drept_buletine(bigint)', '8c722a84c21eef3321683e8c42df2899', 'sql', 's', true, true, 'boolean'),
    ('public.fn_sud_doc_fisier_ok(bigint, bigint, text)', 'ae5a46b64a8d9a7e120a33c9e37c23b1', 'sql', 's', false, false, 'boolean'),
    ('public.fn_sud_drept_clase(bigint)', 'a91f017ef9a6d48be0c316e127dce7d0', 'sql', 's', true, true, 'boolean')) a(sig, amprenta, limbaj, volatil, definer, cu_auth, rezultat)
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.sig)
    LEFT JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
       OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres' OR p.prosecdef IS DISTINCT FROM a.definer
       OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
       OR l.lanname IS DISTINCT FROM a.limbaj OR p.provolatile::text IS DISTINCT FROM a.volatil
       OR p.proretset OR p.prorettype IS DISTINCT FROM to_regtype(a.rezultat)
       OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.cu_auth
       OR (SELECT string_agg(CASE WHEN e.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || '=' || e.privilege_type || ':' || e.is_grantable::text || ':' || pg_get_userbyid(e.grantor), ',' ORDER BY e.grantee::regrole::text, e.privilege_type)
             FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e)
          IS DISTINCT FROM CASE WHEN a.cu_auth THEN 'authenticated=EXECUTE:false:postgres,postgres=EXECUTE:false:postgres' ELSE 'postgres=EXECUTE:false:postgres' END) THEN
    RAISE EXCEPTION '20270203a post: functii corp / owner / DEFINER / cale / ACL';
  END IF;
  IF EXISTS (SELECT 1 FROM (VALUES
    ('sud_doc_incarcare', true, E'((bucket_id = ''izo-sud-doc''::text) AND (name ~ ''^[0-9]{1,18}/[0-9]{1,18}/[^/]+$''::text) AND (owner_id = (( SELECT auth.uid() AS uid))::text) AND (EXISTS ( SELECT 1 FROM executie_tronsoane t WHERE ((t.id = (split_part(objects.name, ''/''::text, 2))::bigint) AND (t.proiect_id = (split_part(objects.name, ''/''::text, 1))::bigint)))) AND ( SELECT (fn_sud_drept((split_part(objects.name, ''/''::text, 1))::bigint, ''scriere''::text) OR (fn_sud_drept_clase((split_part(objects.name, ''/''::text, 1))::bigint) AND (split_part(objects.name, ''/''::text, 3) ~ ''^clase-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.txt$''::text)))))'),
    ('sud_doc_r_ins', false, E'((bucket_id IS DISTINCT FROM ''izo-sud-doc''::text) OR ((auth.uid() IS NOT NULL) AND (name ~ ''^[0-9]{1,18}/[0-9]{1,18}/[^/]+$''::text) AND (owner_id = (auth.uid())::text) AND (fn_sud_drept((split_part(name, ''/''::text, 1))::bigint, ''scriere''::text) OR (fn_sud_drept_clase((split_part(name, ''/''::text, 1))::bigint) AND (split_part(name, ''/''::text, 3) ~ ''^clase-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.txt$''::text))) AND (EXISTS ( SELECT 1 FROM executie_tronsoane t WHERE ((t.id = (split_part(objects.name, ''/''::text, 2))::bigint) AND (t.proiect_id = (split_part(objects.name, ''/''::text, 1))::bigint))))))')) a(n, permisiva, expresie)
    LEFT JOIN pg_policy p ON p.polrelid = 'storage.objects'::regclass AND p.polname = a.n
    WHERE p.polname IS NULL OR p.polcmd IS DISTINCT FROM 'a'::"char" OR p.polpermissive IS DISTINCT FROM a.permisiva
       OR p.polroles IS DISTINCT FROM ARRAY['authenticated'::regrole::oid] OR p.polqual IS NOT NULL
       OR regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\s+', ' ', 'g') IS DISTINCT FROM a.expresie) THEN
    RAISE EXCEPTION '20270203a post: politici Storage text / rol / comanda';
  END IF;
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN RAISE EXCEPTION '20270203a: portile lipsesc'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270203a: portile Izometrie nu sunt verzi';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270203a_izometrie_clase_drept_ctc:' || txid_current() THEN
    RAISE EXCEPTION '20270203a: garda final invalida';
  END IF;
  RAISE NOTICE '20270203a: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
