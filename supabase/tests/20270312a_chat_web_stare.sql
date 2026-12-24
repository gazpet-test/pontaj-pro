-- Starea comparata de proba pe clona 20270312a (supabase/tests/20270312a_chat_web_clona.sh): UN singur SELECT, doar citire, un md5 pe
-- tot perimetrul declarat. Fiecare categorie are un mutant in proba locala (supabase/tests/pglite/20270312a_chat_web_local.mjs, t4).
-- Perimetrul: (1) politicile pe internal_chats / chat_members / chat_messages / storage.objects / storage.buckets (comanda, permisiva,
-- rolurile, USING, WITH CHECK); (2) functiile chat-ului din public (semnatura, md5 corp, limbaj, DEFINER, volatilitate, configuratie,
-- proprietar, ACL); (3) coloanele celor 3 tabele si ale vederii v_chat_list (tip, NOT NULL, implicit, ACL pe coloana); (4) constrangeri;
-- (5) indecsi; (6) trigger-e (definitie + activare); (7) relatiile (3 tabele, vederea, secventele lor, storage.objects, storage.buckets):
-- proprietar, RLS, FORCE RLS, ACL, optiuni; (8) definitia vederii; (9) randul COMPLET al bucket-ului chat-imagini (toate coloanele, inclusiv
-- datele de creare / modificare: migrarea si revenirea scriu doar limita si tipurile; un trigger care ar atinge updated_at ar iesi rosu,
-- nu verde); (10) datele: randurile complete din
-- cele 3 tabele si obiectele din bucket-ul chat-imagini (inclusiv metadata). NU intra: valorile secventelor (avanseaza si la tranzactii
-- anulate), alte scheme / tabele.
SELECT md5(concat_ws(chr(10),
  (SELECT string_agg(x, chr(30) ORDER BY x) FROM (
     SELECT po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
            || coalesce((SELECT string_agg(CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END, '+' ORDER BY 1) FROM unnest(po.polroles) r), '-') || ':'
            || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-') AS x
       FROM pg_policy po
      WHERE po.polrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass,
                            'storage.objects'::regclass, 'storage.buckets'::regclass)) s),
  (SELECT string_agg(x, chr(30) ORDER BY x) FROM (
     SELECT p.oid::regprocedure::text || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || l.lanname || ':' || p.prosecdef::text || ':'
            || p.provolatile::text || ':' || coalesce(array_to_string(p.proconfig, ';'), '-') || ':' || pg_get_userbyid(p.proowner) || ':'
            || coalesce(p.proacl::text, '-') AS x
       FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
      WHERE p.pronamespace = 'public'::regnamespace
        AND (p.proname ~ '^(fn_chat_|fn_is_chat_|trg_chat_)' OR p.proname IN ('fn_is_app_owner', 'fn_enforce_max_3_admins'))) s),
  (SELECT string_agg(x, chr(30) ORDER BY x) FROM (
     SELECT a.attrelid::regclass::text || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':'
            || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ':' || coalesce(a.attacl::text, '-') AS x
       FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass, 'public.v_chat_list'::regclass)
        AND a.attnum > 0 AND NOT a.attisdropped) s),
  (SELECT string_agg(x, chr(30) ORDER BY x) FROM (
     SELECT k.conrelid::regclass::text || '.' || k.conname || ':' || pg_get_constraintdef(k.oid) AS x FROM pg_constraint k
      WHERE k.conrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)) s),
  (SELECT string_agg(x, chr(30) ORDER BY x) FROM (
     SELECT pg_get_indexdef(i.indexrelid) AS x FROM pg_index i
      WHERE i.indrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)) s),
  (SELECT string_agg(x, chr(30) ORDER BY x) FROM (
     SELECT t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid) AS x FROM pg_trigger t
      WHERE t.tgrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass) AND NOT t.tgisinternal) s),
  (SELECT string_agg(x, chr(30) ORDER BY x) FROM (
     SELECT c.oid::regclass::text || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':'
            || c.relforcerowsecurity::text || ':' || coalesce(c.relacl::text, '-') || ':' || coalesce(array_to_string(c.reloptions, ';'), '-') AS x
       FROM pg_class c
      WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass, 'public.v_chat_list'::regclass,
                      'public.internal_chats_id_seq'::regclass, 'public.chat_members_id_seq'::regclass, 'public.chat_messages_id_seq'::regclass,
                      'storage.objects'::regclass, 'storage.buckets'::regclass)) s),
  (SELECT md5(pg_get_viewdef('public.v_chat_list'::regclass))),
  (SELECT row(b.*)::text FROM storage.buckets b WHERE b.id = 'chat-imagini'),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(c.*)::text, chr(30) ORDER BY c.id), '')) FROM public.internal_chats c),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(m.*)::text, chr(30) ORDER BY m.id), '')) FROM public.chat_members m),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(m.*)::text, chr(30) ORDER BY m.id), '')) FROM public.chat_messages m),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(o.*)::text, chr(30) ORDER BY o.name), '')) FROM storage.objects o WHERE o.bucket_id = 'chat-imagini')
)) AS stare_312a;
