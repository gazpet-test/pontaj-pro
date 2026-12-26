-- Version 20270315100001. NEAPLICAT. Revenirea migrarii 20270315a (Marketing: drepturi in baza + postari libere + clip). Runner: scripts/livrare_migrare.sh.
-- Ce face (o tranzactie, deschisa de runner):
--   * lock-urile in ordinea migrarii (marketing_aprobatori -> marketing_santiere -> marketing_postari -> storage.objects), NOWAIT: o scriere
--     in curs = refuz curat, se reia;
--   * PRE: migrarea e aplicata si EXACT in forma livrata: amprenta completa = cea scrisa de migrare in comentariul tabelului marketing_postari
--     (orice deriva = refuz, nimic schimbat);
--   * L14 (dupa lock): refuza daca exista postari libere, postari in starile noi (in_publicare / in_procesare / de_verificat), clipuri,
--     id-uri video, incercari de publicare sau fisiere in bucket-ul marketing-media - date scrise dupa aplicare, pe care revenirea le-ar pierde;
--   * scoate: politicile marketing_media* de pe storage.objects, bucket-ul (gol), trigger-ele, politicile noi, CHECK-urile si coloanele noi,
--     functiile fn_marketing_*; reface EXACT politicile si drepturile de dinainte (din exportul productiei) - adica regulile de acces
--     revin in ecran si in meta-publish (revenirea = starea veche);
--   * POST: amprenta = cea de dinaintea migrarii (din comentariu), celelalte politici Storage neatinse; stampilele Izometrie calculate.
-- Ordinea: functia meta-publish si ecranul se intorc INAINTEA revenirii (codul nou citeste coloanele noi).
-- IZO_PORTI: ritualul complet (PRE verde, schimbarea, cele 5 stampile calculate, POST verde).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270315a_marketing_drepturi_media_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270315a revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270315a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270315a revenire: necesita READ COMMITTED';
  END IF;
  IF to_regprocedure('public.fn_marketing_postari_reguli()') IS NULL THEN
    RAISE EXCEPTION '20270315a revenire: migrarea nu e aplicata - nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
LOCK TABLE public.marketing_aprobatori, public.marketing_santiere, public.marketing_postari IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE storage.objects IN ACCESS EXCLUSIVE MODE NOWAIT;

-- >>> AMPRENTA_MK v1 (identic in migrare si in revenire; test: supabase/tests/20270315a_marketing_migrare.test.js)
-- Forma completa a obiectelor atinse: coloanele (tip, NOT NULL, implicit, ACL pe coloana), constrangerile, indecsii, trigger-ele
-- ne-interne, proprietarul / RLS / drepturile (sortate) ale celor 3 tabele si ale secventei, politicile pe cele 3 tabele si politicile
-- marketing_media* pe storage.objects, functiile fn_marketing_* (definitia completa, proprietar, drepturi sortate), bucket-ul
-- marketing-media si forma coloanelor citite din profiles / user_module_access. Obiectele lipsa = NULL.
CREATE OR REPLACE FUNCTION pg_temp.mk_acl(p_acl aclitem[], p_tip "char", p_owner oid) RETURNS text LANGUAGE sql STABLE AS $acl$
  SELECT string_agg(q.x, ',' ORDER BY q.x COLLATE "C") FROM (
    SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '=' || a.privilege_type
           || CASE WHEN a.is_grantable THEN '*' ELSE '' END AS x
      FROM aclexplode(coalesce(p_acl, acldefault(p_tip, p_owner))) a) q
$acl$;
CREATE OR REPLACE FUNCTION pg_temp.mk_amprenta() RETURNS text LANGUAGE sql STABLE AS $amprenta$
  SELECT md5(concat_ws(chr(10),
    (SELECT string_agg(a.attrelid::regclass::text || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':'
                       || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY a.attrelid::regclass::text, a.attnum)
       FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass)
        AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conrelid::regclass::text, k.conname)
       FROM pg_constraint k WHERE k.conrelid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass)),
    (SELECT string_agg(x.d, ',' ORDER BY x.d) FROM (SELECT pg_get_indexdef(i.indexrelid) AS d FROM pg_index i
       WHERE i.indrelid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass)) x),
    (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgrelid::regclass::text, t.tgname)
       FROM pg_trigger t WHERE NOT t.tgisinternal
        AND t.tgrelid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass)),
    (SELECT string_agg(c.relname || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':'
                       || c.relforcerowsecurity::text || ':' || coalesce(pg_temp.mk_acl(c.relacl, CASE WHEN c.relkind = 'S' THEN 's'::"char" ELSE 'r'::"char" END, c.relowner), '-'),
                       ',' ORDER BY c.relname)
       FROM pg_class c WHERE c.oid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass,
                                       'public.marketing_postari_id_seq'::regclass)),
    (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
                   || (SELECT string_agg(q.n, '+' ORDER BY q.n) FROM (SELECT CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END AS n FROM unnest(po.polroles) r) q) || ':'
                   || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), ' | '
                   ORDER BY po.polrelid::regclass::text, po.polname)
       FROM pg_policy po WHERE po.polrelid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass, 'public.marketing_aprobatori'::regclass)
          OR (po.polrelid = 'storage.objects'::regclass AND left(po.polname, 15) = 'marketing_media')),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || pg_get_userbyid(p.proowner) || ':'
                       || coalesce(pg_temp.mk_acl(p.proacl, 'f'::"char", p.proowner), '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 13) = 'fn_marketing_'),
    (SELECT b.id || ':' || b.name || ':' || coalesce(b.public::text, '-') || ':' || coalesce(b.file_size_limit::text, '-') || ':'
            || coalesce(b.allowed_mime_types::text, '-') FROM storage.buckets b WHERE b.id = 'marketing-media'),
    (SELECT string_agg(a.attrelid::regclass::text || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attrelid::regclass::text, a.attname)
       FROM pg_attribute a WHERE NOT a.attisdropped
        AND ((a.attrelid = 'public.profiles'::regclass AND a.attname IN ('id', 'is_owner'))
          OR (a.attrelid = 'public.user_module_access'::regclass AND a.attname IN ('profile_id', 'module', 'access_level'))))))
$amprenta$;
-- <<< AMPRENTA_MK v1

-- celelalte politici Storage (nu ale acestei migrari): aceleasi inainte si dupa revenire
CREATE OR REPLACE FUNCTION pg_temp.mk_alte_politici() RETURNS text LANGUAGE sql STABLE AS $alte$
  SELECT md5(coalesce(string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
           || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), ' | '
           ORDER BY po.polrelid::regclass::text, po.polname), ''))
    FROM pg_policy po WHERE po.polrelid IN ('storage.objects'::regclass, 'storage.buckets'::regclass) AND left(po.polname, 15) <> 'marketing_media'
$alte$;

DO $pre$
DECLARE v_coment text; v_inainte text; v_dupa text;
BEGIN
  v_coment := obj_description('public.marketing_postari'::regclass, 'pg_class');
  IF v_coment IS NULL OR v_coment !~ '^marketing_20270315a amprenta_inainte=[0-9a-f]{32} amprenta_dupa=[0-9a-f]{32}$' THEN
    RAISE EXCEPTION '20270315a revenire: comentariul cu amprenta lipseste sau e altul - nimic schimbat';
  END IF;
  v_inainte := substring(v_coment FROM ' amprenta_inainte=([0-9a-f]{32}) ');
  v_dupa := substring(v_coment FROM ' amprenta_dupa=([0-9a-f]{32})$');
  IF pg_temp.mk_amprenta() IS DISTINCT FROM v_dupa THEN
    RAISE EXCEPTION '20270315a revenire: forma Marketing s-a schimbat dupa aplicare (deriva) - nimic schimbat';
  END IF;
  -- L14 (dupa lock): date scrise dupa aplicare = refuz; TOATE coloanele noi (orice valoare in afara implicitului = data noua)
  IF EXISTS (SELECT 1 FROM public.marketing_postari p WHERE p.tip IS DISTINCT FROM 'santier' OR p.status NOT IN ('ciorna', 'aprobata', 'publicata', 'eroare', 'anulata')
               OR p.titlu IS NOT NULL OR p.clip IS NOT NULL OR p.clip_durata_sec IS NOT NULL OR p.fb_video_id IS NOT NULL
               OR p.publicare_incercare IS NOT NULL OR p.publicare_inceput_la IS NOT NULL) THEN
    RAISE EXCEPTION '20270315a revenire: exista postari libere / clipuri / incercari de publicare (date noi) - nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'marketing-media') THEN
    RAISE EXCEPTION '20270315a revenire: exista fisiere in bucket-ul marketing-media - nimic schimbat';
  END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270315a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
  PERFORM set_config('gazpet.mk_inainte', v_inainte, true);
  PERFORM set_config('gazpet.mk_alte', pg_temp.mk_alte_politici(), true);
END $pre$;

DROP POLICY marketing_media_citire ON storage.objects;
DROP POLICY marketing_media_incarcare ON storage.objects;
DROP POLICY marketing_media_r_citire ON storage.objects;
DROP POLICY marketing_media_r_incarcare ON storage.objects;
DROP POLICY marketing_media_r_modificare ON storage.objects;
DROP POLICY marketing_media_r_stergere ON storage.objects;
DO $bucket$
DECLARE n integer;
BEGIN
  PERFORM set_config('storage.allow_delete_query', 'true', true);
  DELETE FROM storage.buckets b WHERE b.id = 'marketing-media';
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('storage.allow_delete_query', 'false', true);
  IF n <> 1 THEN
    RAISE EXCEPTION '20270315a revenire: bucket-ul marketing-media nu s-a putut scoate (% randuri)', n;
  END IF;
END $bucket$;
DROP TRIGGER trg_marketing_postari_reguli ON public.marketing_postari;
DROP TRIGGER trg_marketing_santiere_reguli ON public.marketing_santiere;
DROP POLICY marketing_postari_citire ON public.marketing_postari;
DROP POLICY marketing_postari_creare ON public.marketing_postari;
DROP POLICY marketing_postari_modificare ON public.marketing_postari;
DROP POLICY marketing_santiere_citire ON public.marketing_santiere;
DROP POLICY marketing_santiere_creare ON public.marketing_santiere;
DROP POLICY marketing_santiere_modificare ON public.marketing_santiere;
DROP POLICY marketing_aprobatori_citire ON public.marketing_aprobatori;
DROP INDEX public.marketing_postari_fb_post_id_unic;
DROP INDEX public.marketing_postari_fb_video_id_unic;
ALTER TABLE public.marketing_postari
  DROP CONSTRAINT marketing_postari_tip_lista,
  DROP CONSTRAINT marketing_postari_status_lista,
  DROP CONSTRAINT marketing_postari_tip_forma,
  DROP CONSTRAINT marketing_postari_clip_durata,
  DROP CONSTRAINT marketing_postari_incercare_forma,
  DROP CONSTRAINT marketing_postari_procesare_video,
  DROP COLUMN tip,
  DROP COLUMN titlu,
  DROP COLUMN clip,
  DROP COLUMN clip_durata_sec,
  DROP COLUMN fb_video_id,
  DROP COLUMN publicare_incercare,
  DROP COLUMN publicare_inceput_la;
COMMENT ON TABLE public.marketing_postari IS NULL;
DROP FUNCTION public.fn_marketing_postari_reguli();
DROP FUNCTION public.fn_marketing_santiere_reguli();
DROP FUNCTION public.fn_marketing_media_permis(text, text);
DROP FUNCTION public.fn_marketing_media_lipsa(bigint, text[], text);
DROP FUNCTION public.fn_marketing_media_forma(bigint, text[], text);
DROP FUNCTION public.fn_marketing_santier_postabil(integer);
DROP FUNCTION public.fn_marketing_poate_aproba(uuid);
DROP FUNCTION public.fn_marketing_poate_edita(uuid);
DROP FUNCTION public.fn_marketing_poate_vedea(uuid);
DROP FUNCTION public.fn_marketing_nivel(uuid);
-- politicile si drepturile de dinainte (exportul productiei, 13.11.2026), exact
CREATE POLICY mk_post_del ON public.marketing_postari FOR DELETE USING ((auth.uid() IS NOT NULL));
CREATE POLICY mk_post_ins ON public.marketing_postari FOR INSERT WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY mk_post_sel ON public.marketing_postari FOR SELECT USING ((auth.uid() IS NOT NULL));
CREATE POLICY mk_post_upd ON public.marketing_postari FOR UPDATE USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY mk_sant_ins ON public.marketing_santiere FOR INSERT WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY mk_sant_sel ON public.marketing_santiere FOR SELECT USING ((auth.uid() IS NOT NULL));
CREATE POLICY mk_sant_upd ON public.marketing_santiere FOR UPDATE USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY mk_apr_sel ON public.marketing_aprobatori FOR SELECT USING ((auth.uid() IS NOT NULL));
REVOKE ALL ON TABLE public.marketing_postari, public.marketing_santiere, public.marketing_aprobatori FROM anon, authenticated;
GRANT SELECT, INSERT, REFERENCES, DELETE, TRIGGER, UPDATE ON TABLE public.marketing_postari, public.marketing_santiere, public.marketing_aprobatori TO anon, authenticated;
REVOKE ALL ON SEQUENCE public.marketing_postari_id_seq FROM anon, authenticated;
GRANT ALL ON SEQUENCE public.marketing_postari_id_seq TO anon, authenticated;

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 13) = 'fn_marketing_')
     OR EXISTS (SELECT 1 FROM pg_policy po WHERE po.polrelid = 'storage.objects'::regclass AND left(po.polname, 15) = 'marketing_media')
     OR EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = 'marketing-media') THEN
    RAISE EXCEPTION '20270315a revenire post: au ramas obiecte ale migrarii';
  END IF;
  IF pg_temp.mk_amprenta() IS DISTINCT FROM current_setting('gazpet.mk_inainte', true) THEN
    RAISE EXCEPTION '20270315a revenire post: amprenta nu e cea de dinaintea migrarii';
  END IF;
  IF pg_temp.mk_alte_politici() IS DISTINCT FROM current_setting('gazpet.mk_alte', true) THEN
    RAISE EXCEPTION '20270315a revenire post: alte politici Storage s-au schimbat';
  END IF;
  PERFORM set_config('gazpet.mk_inainte', '', true);
  PERFORM set_config('gazpet.mk_alte', '', true);
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270315a revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
END $post$;
DROP FUNCTION pg_temp.mk_amprenta();
DROP FUNCTION pg_temp.mk_acl(aclitem[], "char", oid);
DROP FUNCTION pg_temp.mk_alte_politici();
