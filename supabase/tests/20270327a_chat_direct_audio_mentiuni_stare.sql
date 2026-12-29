-- Starea comparata de proba pe clona 20270327a (supabase/tests/20270327a_chat_direct_audio_mentiuni_clona.sh): UN singur SELECT, doar citire, un
-- md5 pe tot perimetrul atins de migrare: (1) TOATE politicile pe cele 3 tabele ale chat-ului, chat_documente, chat_directe (daca exista),
-- storage.objects / storage.buckets (comanda, permisiva, rolurile, USING, WITH CHECK); (2) functiile public fn_chat_* / fn_is_chat_* / trg_chat_* /
-- fn_chatdoc_* si fn_is_app_owner: definitia completa, proprietar, ACL (r3: prin prefix intra si functia interna fn_chat_direct_creeaza); (3) trigger-ele proprii de pe cele 3 tabele (definitie + stare);
-- (4) relatiile chat_documente, chat_directe (daca exista), storage.objects / storage.buckets: proprietar, RLS, ACL; coloanele si constrangerile
-- lui chat_documente; (5) randul COMPLET al bucket-ului chat-documente; (6) comentariile: portile Izometrie, fn_chat_creeaza (amprenta 20270312a),
-- chat_push_coada (20270313a), chat_documente (20270314a); (7) datele: randurile complete din cele 3 tabele ale chat-ului, documentele, obiectele
-- din bucket-urile chat-imagini / chat-documente.
-- NU intra: valorile secventelor (avanseaza si la tranzactii anulate), alte scheme / tabele.
SELECT md5(concat_ws(chr(10),
  (SELECT string_agg(x, chr(30) ORDER BY x) FROM (
     SELECT po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
            || coalesce((SELECT string_agg(CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END, '+' ORDER BY 1) FROM unnest(po.polroles) r), '-') || ':'
            || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-') AS x
       FROM pg_policy po
      WHERE po.polrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass, 'public.chat_documente'::regclass,
                            'storage.objects'::regclass, 'storage.buckets'::regclass) OR po.polrelid = to_regclass('public.chat_directe')) s),
  (SELECT string_agg(x, chr(30) ORDER BY x) FROM (
     SELECT p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce(p.proacl::text, '-') AS x
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
        AND (left(p.proname, 8) = 'fn_chat_' OR left(p.proname, 11) = 'fn_is_chat_' OR left(p.proname, 9) = 'trg_chat_' OR left(p.proname, 11) = 'fn_chatdoc_'
             OR p.proname = 'fn_is_app_owner')) s),
  (SELECT string_agg(x, chr(30) ORDER BY x) FROM (
     SELECT t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid) AS x
       FROM pg_trigger t WHERE NOT t.tgisinternal
        AND t.tgrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)) s),
  (SELECT string_agg(x, chr(30) ORDER BY x) FROM (
     SELECT c.oid::regclass::text || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':'
            || c.relforcerowsecurity::text || ':' || coalesce(c.relacl::text, '-') AS x
       FROM pg_class c WHERE c.oid IN ('storage.objects'::regclass, 'storage.buckets'::regclass, 'public.chat_documente'::regclass)
         OR c.oid = to_regclass('public.chat_directe')) s),
  (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attnum)
     FROM pg_attribute a WHERE a.attrelid = 'public.chat_documente'::regclass AND a.attnum > 0 AND NOT a.attisdropped),
  (SELECT string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname) FROM pg_constraint k WHERE k.conrelid = 'public.chat_documente'::regclass),
  (SELECT row(b.*)::text FROM storage.buckets b WHERE b.id = 'chat-documente'),
  (SELECT string_agg(b.id, ',' ORDER BY b.id) FROM storage.buckets b),
  (SELECT string_agg(p.proname || '=' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), chr(30) ORDER BY p.proname)
     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn_izo_porti%' OR p.proname = 'fn_chat_creeaza')),
  (SELECT string_agg(c.relname || '=' || coalesce(obj_description(c.oid, 'pg_class'), '-'), chr(30) ORDER BY c.relname)
     FROM pg_class c WHERE c.oid IN ('public.chat_push_coada'::regclass, 'public.chat_documente'::regclass)),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(c.*)::text, chr(30) ORDER BY c.id), '')) FROM public.internal_chats c),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(m.*)::text, chr(30) ORDER BY m.id), '')) FROM public.chat_members m),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(m.*)::text, chr(30) ORDER BY m.id), '')) FROM public.chat_messages m),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(d.id, d.chat_id, d.mesaj_id, d.cale, d.nume, d.extensie, d.mime, d.marime, d.cerere_md5, d.obiect_md5,
          d.created_at)::text, chr(30) ORDER BY d.id), '')) FROM public.chat_documente d),
  (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(o.*)::text, chr(30) ORDER BY o.bucket_id, o.name), '')) FROM storage.objects o
    WHERE o.bucket_id IN ('chat-imagini', 'chat-documente'))
)) AS stare_327a;
