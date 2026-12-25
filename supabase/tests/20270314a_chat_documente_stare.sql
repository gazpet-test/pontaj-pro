-- Starea comparata de proba pe clona 20270314a (supabase/tests/20270314a_chat_documente_clona.sh): UN singur SELECT, doar citire, un md5 pe
-- tot perimetrul declarat: (1) TOATE politicile pe storage.objects / storage.buckets si pe tabelele chat-ului (comanda, permisiva, rolurile,
-- USING, WITH CHECK); (2) functiile public fn_chatdoc_* si dependentele (fn_is_chat_member, fn_is_app_owner): definitia completa, proprietar, ACL;
-- (3) relatiile chat_documente + secventa (daca exista) si storage.objects / storage.buckets: proprietar, RLS, ACL; (4) randul COMPLET al
-- bucket-ului chat-documente (daca exista) si lista bucket-urilor; (5) comentariile portilor Izometrie si al fn_chat_creeaza (amprenta 20270312a);
-- (6) datele: randurile complete din cele 3 tabele ale chat-ului si obiectele din bucket-urile chat-imagini / chat-documente.
-- NU intra: valorile secventelor (avanseaza si la tranzactii anulate), alte scheme / tabele.
SELECT md5(concat_ws(chr(10),
  (SELECT string_agg(x, chr(30) ORDER BY x) FROM (
     SELECT po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
            || coalesce((SELECT string_agg(CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END, '+' ORDER BY 1) FROM unnest(po.polroles) r), '-') || ':'
            || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-') AS x
       FROM pg_policy po
      WHERE po.polrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass,
                            'storage.objects'::regclass, 'storage.buckets'::regclass) OR po.polrelid = to_regclass('public.chat_documente')) s),
  (SELECT string_agg(x, chr(30) ORDER BY x) FROM (
     SELECT p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce(p.proacl::text, '-') AS x
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (left(p.proname, 11) = 'fn_chatdoc_' OR p.proname IN ('fn_is_chat_member', 'fn_is_app_owner'))) s),
  (SELECT string_agg(x, chr(30) ORDER BY x) FROM (
     SELECT c.oid::regclass::text || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':'
            || c.relforcerowsecurity::text || ':' || coalesce(c.relacl::text, '-') AS x
       FROM pg_class c WHERE c.oid IN ('storage.objects'::regclass, 'storage.buckets'::regclass)
         OR c.oid = to_regclass('public.chat_documente') OR c.oid = to_regclass('public.chat_documente_id_seq')) s),
  (SELECT row(b.*)::text FROM storage.buckets b WHERE b.id = 'chat-documente'),
  (SELECT string_agg(b.id, ',' ORDER BY b.id) FROM storage.buckets b),
  (SELECT string_agg(p.proname || '=' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), chr(30) ORDER BY p.proname)
     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn_izo_porti%' OR p.proname = 'fn_chat_creeaza')),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(c.*)::text, chr(30) ORDER BY c.id), '')) FROM public.internal_chats c),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(m.*)::text, chr(30) ORDER BY m.id), '')) FROM public.chat_members m),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(m.*)::text, chr(30) ORDER BY m.id), '')) FROM public.chat_messages m),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(o.*)::text, chr(30) ORDER BY o.bucket_id, o.name), '')) FROM storage.objects o
    WHERE o.bucket_id IN ('chat-imagini', 'chat-documente'))
)) AS stare_314a;
