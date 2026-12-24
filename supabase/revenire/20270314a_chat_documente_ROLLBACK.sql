-- Version 20270314100001. NEAPLICAT. Revenirea migrarii 20270314a (Chat Web Gazpet, documente la agrafa). Runner: scripts/livrare_migrare.sh.
-- Ce face (o tranzactie, deschisa de runner):
--   * lock-urile in ordinea migrarii (chat_messages -> internal_chats -> storage.objects; apoi chat_documente), NOWAIT: o scriere in curs =
--     refuz curat, se reia;
--   * PRE: migrarea e aplicata si EXACT in forma livrata: amprenta completa (tabel, drepturi, politici, functii, bucket, dependente) = cea scrisa
--     de migrare in comentariul tabelului chat_documente (orice deriva = refuz, nimic schimbat);
--   * L14 (dupa lock): refuza daca exista documente (randuri in chat_documente) sau fisiere in bucket-ul chat-documente - date scrise dupa
--     aplicare, pe care revenirea le-ar pierde (decizie separata);
--   * scoate: cele 7 politici Storage chat_documente*, tabelul (cu politica, FK-urile, indexul, secventa), cele 4 functii fn_chatdoc_*,
--     bucket-ul (gol);
--   * POST: amprenta = cea de dinaintea migrarii (din comentariu), niciun obiect ramas, celelalte politici Storage neatinse; stampilele
--     Izometrie calculate.
-- Ordinea revenirilor: inversa aplicarii (20270314a se revine INAINTEA lui 20270312a; fata de 20270313a e independenta).
-- Dupa revenire ecranul (lucrarea B) arata optiunea "Document" ca indisponibila (functia lipseste); mesajele deja trimise raman ca text.
-- IZO_PORTI: ritualul complet (PRE verde, schimbarea, cele 5 stampile calculate, POST verde).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270314a_chat_documente_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270314a revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270314a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270314a revenire: necesita READ COMMITTED';
  END IF;
  IF to_regclass('public.chat_documente') IS NULL THEN
    RAISE EXCEPTION '20270314a revenire: migrarea nu e aplicata (chat_documente lipseste) - nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
LOCK TABLE public.chat_messages, public.internal_chats IN SHARE ROW EXCLUSIVE MODE NOWAIT;
LOCK TABLE storage.objects IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.chat_documente IN ACCESS EXCLUSIVE MODE NOWAIT;

-- >>> AMPRENTA_DOC v1 (identic in migrare si in revenire; test: supabase/tests/20270314a_chat_documente_migrare.test.js)
-- Forma completa a obiectelor acestei migrari + dependentele lor: tabelul (coloane, identitate, implicite, ACL pe coloane, constrangeri,
-- indecsi, trigger-e, RLS, proprietar, ACL), secventa, politicile (pe tabel si chat_documente* pe storage.objects), functiile fn_chatdoc_*
-- (definitia completa, proprietar, ACL), bucket-ul chat-documente, definitiile complete ale functiilor chemate (fn_is_chat_member,
-- fn_is_app_owner) si forma coloanelor chat_messages pe care se sprijina FK-ul. Obiectele lipsa = NULL (amprenta "inainte").
CREATE OR REPLACE FUNCTION pg_temp.chatdoc_amprenta() RETURNS text LANGUAGE sql STABLE AS $amprenta$
  SELECT md5(concat_ws(chr(10),
    (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || a.attidentity::text || ':'
                       || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY a.attnum)
       FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = to_regclass('public.chat_documente') AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname)
       FROM pg_constraint k WHERE k.conrelid = to_regclass('public.chat_documente')),
    (SELECT string_agg(x.d, ',' ORDER BY x.d) FROM (SELECT pg_get_indexdef(i.indexrelid) AS d FROM pg_index i
       WHERE i.indrelid = to_regclass('public.chat_documente')) x),
    (SELECT string_agg(t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname)
       FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.chat_documente')),
    (SELECT string_agg(c.relname || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':'
                       || c.relforcerowsecurity::text || ':' || coalesce(c.relacl::text, '-') || ':' || coalesce(array_to_string(c.reloptions, ';'), '-'), ',' ORDER BY c.relname)
       FROM pg_class c WHERE c.oid IN (to_regclass('public.chat_documente'), to_regclass('public.chat_documente_id_seq'))),
    (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
                   || (SELECT string_agg(q.n, '+' ORDER BY q.n) FROM (SELECT CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END AS n FROM unnest(po.polroles) r) q) || ':'
                   || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), ' | '
                   ORDER BY po.polrelid::regclass::text, po.polname)
       FROM pg_policy po WHERE po.polrelid = to_regclass('public.chat_documente')
          OR (po.polrelid = 'storage.objects'::regclass AND left(po.polname, 14) = 'chat_documente')),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || pg_get_userbyid(p.proowner) || ':'
                       || coalesce(p.proacl::text, '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 11) = 'fn_chatdoc_'),
    (SELECT b.id || ':' || b.name || ':' || coalesce(b.public::text, '-') || ':' || coalesce(b.file_size_limit::text, '-') || ':'
            || coalesce(b.allowed_mime_types::text, '-') FROM storage.buckets b WHERE b.id = 'chat-documente'),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || pg_get_userbyid(p.proowner), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.fn_is_chat_member(bigint,uuid)'), to_regprocedure('public.fn_is_app_owner(uuid)'))),
    (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attname)
       FROM pg_attribute a WHERE a.attrelid = 'public.chat_messages'::regclass AND a.attname IN ('id', 'chat_id', 'sender_id', 'client_id', 'deleted')
        AND NOT a.attisdropped)))
$amprenta$;
-- <<< AMPRENTA_DOC v1

-- celelalte politici Storage (nu ale acestei migrari): aceleasi inainte si dupa revenire
CREATE OR REPLACE FUNCTION pg_temp.chatdoc_alte_politici() RETURNS text LANGUAGE sql STABLE AS $alte$
  SELECT md5(coalesce(string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
           || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), ' | '
           ORDER BY po.polrelid::regclass::text, po.polname), ''))
    FROM pg_policy po WHERE po.polrelid IN ('storage.objects'::regclass, 'storage.buckets'::regclass) AND left(po.polname, 14) <> 'chat_documente'
$alte$;

DO $pre$
DECLARE v_coment text; v_inainte text; v_dupa text;
BEGIN
  v_coment := obj_description('public.chat_documente'::regclass, 'pg_class');
  IF v_coment IS NULL OR v_coment !~ '^chat_documente_20270314a amprenta_inainte=[0-9a-f]{32} amprenta_dupa=[0-9a-f]{32}$' THEN
    RAISE EXCEPTION '20270314a revenire: comentariul cu amprenta lipseste sau e altul - nimic schimbat';
  END IF;
  v_inainte := substring(v_coment FROM ' amprenta_inainte=([0-9a-f]{32}) ');
  v_dupa := substring(v_coment FROM ' amprenta_dupa=([0-9a-f]{32})$');
  IF pg_temp.chatdoc_amprenta() IS DISTINCT FROM v_dupa THEN
    RAISE EXCEPTION '20270314a revenire: forma documentelor s-a schimbat dupa aplicare (deriva) - nimic schimbat';
  END IF;
  -- L14 (dupa lock): date scrise dupa aplicare = refuz
  IF EXISTS (SELECT 1 FROM public.chat_documente) THEN
    RAISE EXCEPTION '20270314a revenire: exista documente trimise (chat_documente) - nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'chat-documente') THEN
    RAISE EXCEPTION '20270314a revenire: exista fisiere in bucket-ul chat-documente - nimic schimbat';
  END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270314a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
  PERFORM set_config('gazpet.chatdoc_inainte', v_inainte, true);
  PERFORM set_config('gazpet.chatdoc_alte', pg_temp.chatdoc_alte_politici(), true);
END $pre$;

DROP POLICY chat_documente_obiecte_citire ON storage.objects;
DROP POLICY chat_documente_obiecte_incarcare ON storage.objects;
DROP POLICY chat_documente_obiecte_stergere ON storage.objects;
DROP POLICY chat_documente_r_citire ON storage.objects;
DROP POLICY chat_documente_r_incarcare ON storage.objects;
DROP POLICY chat_documente_r_modificare ON storage.objects;
DROP POLICY chat_documente_r_stergere ON storage.objects;
DROP TABLE public.chat_documente;
DROP FUNCTION public.fn_chatdoc_trimite(bigint, text, text, uuid, bigint);
DROP FUNCTION public.fn_chatdoc_permis(text, text, text);
DROP FUNCTION public.fn_chatdoc_nume_curat(text);
DROP FUNCTION public.fn_chatdoc_mime(text);
-- bucket-ul (gol, verificat sub lock): stergerea directa e permisa doar cu marcajul Storage, in aceasta tranzactie
DO $bucket$
DECLARE n integer;
BEGIN
  PERFORM set_config('storage.allow_delete_query', 'true', true);
  DELETE FROM storage.buckets b WHERE b.id = 'chat-documente';
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('storage.allow_delete_query', 'false', true);
  IF n <> 1 THEN
    RAISE EXCEPTION '20270314a revenire: bucket-ul chat-documente nu s-a putut scoate (% randuri)', n;
  END IF;
END $bucket$;

DO $post$
BEGIN
  IF to_regclass('public.chat_documente') IS NOT NULL OR to_regclass('public.chat_documente_id_seq') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 11) = 'fn_chatdoc_')
     OR EXISTS (SELECT 1 FROM pg_policy po WHERE po.polrelid = 'storage.objects'::regclass AND left(po.polname, 14) = 'chat_documente')
     OR EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = 'chat-documente') THEN
    RAISE EXCEPTION '20270314a revenire post: au ramas obiecte ale migrarii';
  END IF;
  IF pg_temp.chatdoc_amprenta() IS DISTINCT FROM current_setting('gazpet.chatdoc_inainte', true) THEN
    RAISE EXCEPTION '20270314a revenire post: amprenta nu e cea de dinaintea migrarii';
  END IF;
  IF pg_temp.chatdoc_alte_politici() IS DISTINCT FROM current_setting('gazpet.chatdoc_alte', true) THEN
    RAISE EXCEPTION '20270314a revenire post: alte politici Storage s-au schimbat';
  END IF;
  PERFORM set_config('gazpet.chatdoc_inainte', '', true);
  PERFORM set_config('gazpet.chatdoc_alte', '', true);
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270314a revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
END $post$;
DROP FUNCTION pg_temp.chatdoc_amprenta();
DROP FUNCTION pg_temp.chatdoc_alte_politici();
