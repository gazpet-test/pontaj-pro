-- Starea comparata de proba pe clona pentru 20270315a (supabase/tests/20270315a_marketing_clona.sh): o singura linie,
--   "<amprenta obiectelor marketing> <alte politici Storage> <datele marketing> <fisierele marketing-media>". Doar citire (functii pg_temp).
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
SELECT pg_temp.mk_amprenta()
  || ' ' || (SELECT md5(coalesce(string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':'
               || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), ' | ' ORDER BY po.polrelid::regclass::text, po.polname), ''))
             FROM pg_policy po WHERE po.polrelid IN ('storage.objects'::regclass, 'storage.buckets'::regclass) AND left(po.polname, 15) <> 'marketing_media')
  || ' ' || (SELECT count(*)::text || ':' || md5(coalesce(string_agg(concat_ws('|', m.id, m.site_id, m.poze, m.text_postare, m.status, m.aprobat_de, m.programat_la,
               m.fb_post_id, m.publicat_la), chr(30) ORDER BY m.id), '')) FROM public.marketing_postari m)
  || ' ' || (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(s.*)::text, chr(30) ORDER BY s.site_id), '')) FROM public.marketing_santiere s)
  || ' ' || (SELECT count(*)::text FROM storage.objects o WHERE o.bucket_id = 'marketing-media');
