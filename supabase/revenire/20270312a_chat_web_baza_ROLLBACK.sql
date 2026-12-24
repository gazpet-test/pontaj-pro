-- Version 20270312100001. NEAPLICAT. Revenirea migrarii 20270312a (Chat Web Gazpet, baza de date). Runner: scripts/livrare_migrare.sh.
-- Ce face (o tranzactie, deschisa de runner):
--   * lock-urile in ordinea migrarii (chat_messages -> chat_members -> internal_chats -> storage.objects), NOWAIT: o scriere in curs = refuz
--     curat, se reia;
--   * PRE: migrarea e aplicata si EXACT in forma livrata: piesele = C_DUPA si amprenta completa (cu drepturi si proprietari) = cea scrisa de
--     migrare in comentariul lui fn_chat_creeaza (orice deriva = refuz, nimic schimbat);
--   * L14 (dupa lock): refuza daca un mesaj are client_id sau reply_to_id - date scrise dupa aplicare, pe care revenirea le-ar pierde (decizie
--     separata). Chat-urile create prin fn_chat_creeaza, membrii si pozele raman (sunt date obisnuite, cu coloanele de azi);
--   * reface: politicile de azi (inclusiv chat_imagini_read / chat_imagini_upload si ramura veche din chat_members_insert_admin, EXACT ca in
--     productie la 24.12.2026), definitia de azi a fn_chat_mark_read (EXACTA, din exportul pg_get_functiondef, base64), drepturile pe tabel
--     ale authenticated, indexul vechi; scoate trigger-ele, functiile, constrangerile, indecsii si coloanele noi; bucket-ul fara limite;
--   * POST: piesele = C_INAINTE, definitiile complete ale celor 7 functii de azi = exportul, octet cu octet (DEF_CHAT), amprenta completa =
--     cea de dinaintea migrarii (din comentariu), datele neatinse; stampilele Izometrie calculate.
-- Dupa revenire ecranul nou (lucrarea B) cade singur pe comportamentul de azi (coloanele / functia lipsesc).
-- IZO_PORTI: ritualul complet (PRE verde, schimbarea, cele 5 stampile calculate, POST verde).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270312a_chat_web_baza_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270312a revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270312a revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270312a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
LOCK TABLE public.chat_messages, public.chat_members, public.internal_chats IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE storage.objects IN ACCESS EXCLUSIVE MODE NOWAIT;

-- >>> PIESE_CHAT v1 (identic in migrare si in revenire; test: supabase/tests/20270312a_chat_web_migrare.test.js)
-- Forma obiectelor chat-ului, fara drepturi / proprietari (necunoscute din export): coloane, constrangeri, indecsi, trigger-e, politici
-- (3 tabele + storage chat_imagini*), corpurile functiilor chat-ului (md5 fara CR, limbaj, DEFINER, volatilitate, configuratie), vederea,
-- bucket-ul. Spatiile albe din expresii sunt comprimate.
CREATE OR REPLACE FUNCTION pg_temp.chat_web_piese() RETURNS jsonb LANGUAGE sql STABLE AS $piese$
  SELECT jsonb_build_object(
    'coloane', (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':'
                       || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY c.relname, a.attname)
                  FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                 WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)
                   AND a.attnum > 0 AND NOT a.attisdropped),
    'constrangeri', (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conrelid::regclass::text, k.conname)
                       FROM pg_constraint k WHERE k.conrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)),
    'indecsi', (SELECT string_agg(x.d, ',' ORDER BY x.d) FROM (SELECT pg_get_indexdef(i.indexrelid) AS d FROM pg_index i
                  WHERE i.indrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)) x),
    'triggere', (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgrelid::regclass::text, t.tgname)
                   FROM pg_trigger t WHERE t.tgrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)
                    AND NOT t.tgisinternal),
    'politici', (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
                   || (SELECT string_agg(q.n, '+' ORDER BY q.n) FROM (SELECT CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END AS n FROM unnest(po.polroles) r) q) || ':'
                   || regexp_replace(coalesce(pg_get_expr(po.polqual, po.polrelid), '-'), '[[:space:]]+', ' ', 'g') || ':'
                   || regexp_replace(coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), '[[:space:]]+', ' ', 'g'), ' | ' ORDER BY po.polrelid::regclass::text, po.polname)
                   FROM pg_policy po WHERE po.polrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)
                      OR (po.polrelid = 'storage.objects'::regclass AND left(po.polname, 12) = 'chat_imagini')),
    'functii', (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || l.lanname || ':' || p.prosecdef::text || ':'
                   || p.provolatile::text || ':' || coalesce(array_to_string(p.proconfig, ';'), '-'), ',' ORDER BY p.oid::regprocedure::text)
                  FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                 WHERE p.pronamespace = 'public'::regnamespace
                   AND (p.proname ~ '^(fn_chat_|fn_is_chat_|trg_chat_)' OR p.proname IN ('fn_is_app_owner', 'fn_enforce_max_3_admins'))),
    'vedere', (SELECT md5(regexp_replace(pg_get_viewdef(c.oid), '[[:space:]]+', ' ', 'g')) || ' # ' || coalesce(array_to_string(c.reloptions, ';'), '-')
                 FROM pg_class c WHERE c.oid = 'public.v_chat_list'::regclass),
    'bucket', (SELECT b.id || ':' || coalesce(b.public::text, '-') || ':' || coalesce(b.file_size_limit::text, '-') || ':' || coalesce(b.allowed_mime_types::text, '-')
                 FROM storage.buckets b WHERE b.id = 'chat-imagini'))
$piese$;
-- <<< PIESE_CHAT v1

-- >>> AMPRENTA_CHAT v2 (identic in migrare si in revenire)
-- Piesele + drepturile si proprietarii (tabele, vedere, secvente, coloane, functii) + definitiile COMPLETE ale functiilor chat-ului (md5 al
-- pg_get_functiondef: antetul intreg - COST, STRICT, ROWS, PARALLEL etc. -, nu doar corpul din piese): md5-ul de dinainte si cel de dupa
-- raman in comentariul lui fn_chat_creeaza; revenirea cere starea "dupa" (fara deriva, nici de antet) si reface EXACT starea "inainte".
CREATE OR REPLACE FUNCTION pg_temp.chat_web_amprenta() RETURNS text LANGUAGE sql STABLE AS $amprenta$
  SELECT md5(concat_ws(chr(10), pg_temp.chat_web_piese()::text,
    (SELECT string_agg(c.oid::regclass::text || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':'
             || c.relforcerowsecurity::text || ':' || coalesce((SELECT string_agg(y.x, '+' ORDER BY y.x) FROM (
               SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '/' || pg_get_userbyid(a.grantor) || '/'
                      || a.privilege_type || '/' || a.is_grantable::text AS x
                 FROM aclexplode(coalesce(c.relacl, acldefault(CASE WHEN c.relkind = 'S' THEN 's'::"char" ELSE 'r'::"char" END, c.relowner))) a) y), '-'),
             ',' ORDER BY c.oid::regclass::text)
       FROM pg_class c WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass,
                                       'public.v_chat_list'::regclass, 'public.internal_chats_id_seq'::regclass, 'public.chat_members_id_seq'::regclass,
                                       'public.chat_messages_id_seq'::regclass)),
    (SELECT string_agg(c.relname || '.' || a.attname || ':' || coalesce(nullif(a.attacl::text, '{}'), '-'), ',' ORDER BY c.relname, a.attname)
       FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
      WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass, 'public.v_chat_list'::regclass)
        AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce((SELECT string_agg(y.x, '+' ORDER BY y.x) FROM (
               SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '/' || pg_get_userbyid(a.grantor) || '/'
                      || a.privilege_type || '/' || a.is_grantable::text AS x
                 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) y), '-'), ',' ORDER BY p.oid::regprocedure::text)
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        AND (p.proname ~ '^(fn_chat_|fn_is_chat_|trg_chat_)' OR p.proname IN ('fn_is_app_owner', 'fn_enforce_max_3_admins'))),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
        AND (p.proname ~ '^(fn_chat_|fn_is_chat_|trg_chat_)' OR p.proname IN ('fn_is_app_owner', 'fn_enforce_max_3_admins')))))
$amprenta$;
-- <<< AMPRENTA_CHAT v2

-- >>> DATE_CHAT v1 (identic in migrare si in revenire)
-- Continutul complet al randurilor de azi (coloanele de dinaintea migrarii) + obiectele din bucket-ul chat-imagini: nimic nu se scrie.
CREATE OR REPLACE FUNCTION pg_temp.chat_web_date() RETURNS text LANGUAGE sql STABLE AS $date$
  SELECT concat_ws(' | ',
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(ROW(c.id, c.name, c.description, c.chat_type, c.is_general, c.avatar_emoji, c.created_by, c.archived,
              c.created_at, c.updated_at)::text, chr(30) ORDER BY c.id), '')) FROM public.internal_chats c),
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(ROW(m.id, m.chat_id, m.user_id, m.member_role, m.joined_at, m.last_read_at, m.muted,
              m.notifications_enabled)::text, chr(30) ORDER BY m.id), '')) FROM public.chat_members m),
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(ROW(m.id, m.chat_id, m.sender_id, m.content, m.edited_at, m.deleted, m.created_at,
              m.imagine_path)::text, chr(30) ORDER BY m.id), '')) FROM public.chat_messages m),
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(ROW(o.id, o.name, o.owner_id, o.metadata)::text, chr(30) ORDER BY o.name), ''))
       FROM storage.objects o WHERE o.bucket_id = 'chat-imagini'))
$date$;
-- <<< DATE_CHAT v1

-- >>> DEF_CHAT v1 (identic in migrare si in revenire)
-- Definitiile COMPLETE ale celor 7 functii de azi, octet cu octet (md5 al pg_get_functiondef, cu spatiile de la final de rand). Constanta =
-- exportul exact din productie (supabase/tests/fixtures/20270312a_chat_functii_exact.txt; testul 20270312a_chat_web_migrare.test.js le compara).
CREATE OR REPLACE FUNCTION pg_temp.chat_web_def_azi() RETURNS text[] LANGUAGE sql IMMUTABLE AS $defazi$
  SELECT ARRAY['fn_chat_mark_read(bigint):dff04657e7ad97d28d698a96d2e312d2', 'fn_chat_total_unread():16460fbc294953acbeb632225941d397',
    'fn_chat_touch_on_message():f7fedc9e325a1530d2ca8621ef326227', 'fn_enforce_max_3_admins():93e763ccc1e7965806ad1e8fe5965874',
    'fn_is_app_owner(uuid):133537ab8080f3da5aa4c145dd5fd93c', 'fn_is_chat_admin(bigint,uuid):7c2faf4fce2acc24506e1ce398ecbaf5',
    'fn_is_chat_member(bigint,uuid):3c977dce0f5af48b29bdb836e28e9616']::text[]
$defazi$;
CREATE OR REPLACE FUNCTION pg_temp.chat_web_def() RETURNS text[] LANGUAGE sql STABLE AS $def$
  SELECT coalesce(array_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) ORDER BY p.oid::regprocedure::text COLLATE "C"), '{}'::text[])
    FROM pg_proc p
   WHERE p.oid IN (SELECT to_regprocedure('public.' || split_part(x.s, ':', 1)) FROM unnest(pg_temp.chat_web_def_azi()) AS x(s))
$def$;
-- <<< DEF_CHAT v1

DO $pre$
DECLARE
  v jsonb; s text; v_com text; v_inainte text; v_dupa text;
  -- C_DUPA inceput (forma lasata de migrare; generata pe schelet)
  c_dupa CONSTANT jsonb := '{"bucket": "chat-imagini:false:8388608:{image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,image/avif}",
    "coloane": "chat_members.chat_id:bigint:true:-,chat_members.id:bigint:true:nextval(''chat_members_id_seq''::regclass),chat_members.joined_at:timestamp with time zone:true:now(),chat_members.last_read_at:timestamp with time zone:true:now(),chat_members.member_role:text:true:''member''::text,chat_members.muted:boolean:true:false,chat_members.notifications_enabled:boolean:true:true,chat_members.user_id:uuid:true:-,chat_messages.chat_id:bigint:true:-,chat_messages.client_id:uuid:false:-,chat_messages.content:text:true:-,chat_messages.created_at:timestamp with time zone:true:now(),chat_messages.deleted:boolean:true:false,chat_messages.edited_at:timestamp with time zone:false:-,chat_messages.id:bigint:true:nextval(''chat_messages_id_seq''::regclass),chat_messages.imagine_path:text:false:-,chat_messages.reply_to_id:bigint:false:-,chat_messages.sender_id:uuid:true:-,internal_chats.archived:boolean:true:false,internal_chats.avatar_emoji:text:false:''💬''::text,internal_chats.chat_type:text:true:''group''::text,internal_chats.created_at:timestamp with time zone:true:now(),internal_chats.created_by:uuid:false:-,internal_chats.description:text:false:-,internal_chats.id:bigint:true:nextval(''internal_chats_id_seq''::regclass),internal_chats.is_general:boolean:true:false,internal_chats.name:text:true:-,internal_chats.updated_at:timestamp with time zone:true:now()",
    "constrangeri": "chat_members.chat_members_chat_id_fkey:FOREIGN KEY (chat_id) REFERENCES internal_chats(id) ON DELETE CASCADE,chat_members.chat_members_chat_id_user_id_key:UNIQUE (chat_id, user_id),chat_members.chat_members_member_role_check:CHECK ((member_role = ANY (ARRAY[''admin''::text, ''member''::text]))),chat_members.chat_members_pkey:PRIMARY KEY (id),chat_members.chat_members_user_id_fkey:FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,chat_messages.chat_messages_chat_id_fkey:FOREIGN KEY (chat_id) REFERENCES internal_chats(id) ON DELETE CASCADE,chat_messages.chat_messages_chat_id_id_key:UNIQUE (chat_id, id),chat_messages.chat_messages_content_check:CHECK (((length(content) <= 4000) AND ((length(content) > 0) OR (imagine_path IS NOT NULL)))),chat_messages.chat_messages_pkey:PRIMARY KEY (id),chat_messages.chat_messages_reply_to_fkey:FOREIGN KEY (chat_id, reply_to_id) REFERENCES chat_messages(chat_id, id) ON DELETE SET NULL (reply_to_id),chat_messages.chat_messages_sender_client_key:UNIQUE (sender_id, client_id),chat_messages.chat_messages_sender_id_fkey:FOREIGN KEY (sender_id) REFERENCES auth.users(id) ON DELETE CASCADE,internal_chats.internal_chats_chat_type_check:CHECK ((chat_type = ANY (ARRAY[''group''::text, ''direct''::text]))),internal_chats.internal_chats_created_by_fkey:FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL,internal_chats.internal_chats_pkey:PRIMARY KEY (id)",
    "functii": "fn_chat_creeaza(text,text,text,uuid[]):eff9b4dc8b13c3f7845f14b29710e3bf:plpgsql:true:v:search_path=public, pg_temp;lock_timeout=200ms,fn_chat_imagine_permis(text,text,text):5b834ebe8dd664535d2bde0aa6f98841:plpgsql:true:s:search_path=public, pg_temp,fn_chat_mark_read(bigint):8f542ab1fd92867c074f95f7b429502a:plpgsql:true:v:search_path=public, pg_temp,fn_chat_membru_nou_verifica(bigint,uuid):a30d30f620aded77e6c93d02202a0764:plpgsql:true:v:search_path=public, pg_temp,fn_chat_total_unread():fff032de23e6d23816101a0de32ef9cc:sql:true:s:search_path=public, pg_temp,fn_chat_touch_on_message():1c55aad6c55f759be8f02abff36ad327:plpgsql:true:v:search_path=public, pg_temp,fn_chat_utilizator_activ(uuid):392c96a801182fd996fc2f6d29ed2b16:sql:true:s:search_path=public, pg_temp,fn_enforce_max_3_admins():defb661b0127e22e498e3a08ca167aae:plpgsql:true:v:search_path=public, pg_temp,fn_is_app_owner(uuid):8d335ed3fe345d3bf95ef0f1b2f8850a:sql:true:s:search_path=public, pg_temp,fn_is_chat_admin(bigint,uuid):f8137593e1289b683edf83d17ea8ae24:sql:true:s:search_path=public, pg_temp,fn_is_chat_member(bigint,uuid):07ad8f2d9ba90478c933ada7f1f24710:sql:true:s:search_path=public, pg_temp,trg_chat_members_garda():10fad038b1798240c57d26e82bb9b9fa:plpgsql:false:v:search_path=public, pg_temp,trg_chat_messages_garda():0dd33495d07e1807039404b5d975caaa:plpgsql:false:v:search_path=public, pg_temp",
    "indecsi": "CREATE INDEX idx_chat_members_chat_role ON public.chat_members USING btree (chat_id, member_role),CREATE INDEX idx_chat_members_user ON public.chat_members USING btree (user_id, chat_id),CREATE INDEX idx_chat_messages_chat_created_id ON public.chat_messages USING btree (chat_id, created_at DESC, id DESC),CREATE INDEX idx_chat_messages_reply_to ON public.chat_messages USING btree (chat_id, reply_to_id) WHERE (reply_to_id IS NOT NULL),CREATE INDEX idx_chat_messages_sender ON public.chat_messages USING btree (sender_id),CREATE INDEX idx_internal_chats_active ON public.internal_chats USING btree (archived, created_at DESC) WHERE (archived = false),CREATE UNIQUE INDEX chat_members_chat_id_user_id_key ON public.chat_members USING btree (chat_id, user_id),CREATE UNIQUE INDEX chat_members_pkey ON public.chat_members USING btree (id),CREATE UNIQUE INDEX chat_messages_chat_id_id_key ON public.chat_messages USING btree (chat_id, id),CREATE UNIQUE INDEX chat_messages_pkey ON public.chat_messages USING btree (id),CREATE UNIQUE INDEX chat_messages_sender_client_key ON public.chat_messages USING btree (sender_id, client_id),CREATE UNIQUE INDEX internal_chats_pkey ON public.internal_chats USING btree (id)",
    "politici": "chat_members.chat_members_delete_admin:d:true:authenticated:((user_id = auth.uid()) OR fn_is_chat_admin(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | chat_members.chat_members_insert_admin:a:true:authenticated:-:(fn_is_chat_admin(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())) | chat_members.chat_members_select_if_member:r:true:authenticated:(fn_is_chat_member(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | chat_members.chat_members_update_own_or_admin:w:true:authenticated:((user_id = auth.uid()) OR fn_is_chat_admin(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | chat_messages.chat_messages_delete_own_or_owner:d:true:authenticated:((sender_id = auth.uid()) OR fn_is_app_owner(auth.uid())):- | chat_messages.chat_messages_insert_member:a:true:authenticated:-:((sender_id = auth.uid()) AND fn_is_chat_member(chat_id, auth.uid())) | chat_messages.chat_messages_select_member:r:true:authenticated:(fn_is_chat_member(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | chat_messages.chat_messages_update_own:w:true:authenticated:((sender_id = auth.uid()) OR fn_is_app_owner(auth.uid())):((sender_id = auth.uid()) OR fn_is_app_owner(auth.uid())) | internal_chats.chats_delete_owner:d:true:authenticated:(EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND (profiles.is_owner = true)))):- | internal_chats.chats_insert_owner:a:true:authenticated:-:(fn_is_app_owner(auth.uid()) AND (created_by = auth.uid())) | internal_chats.chats_select_member:r:true:authenticated:(fn_is_chat_member(id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | internal_chats.chats_update_admin_or_owner:w:true:authenticated:(fn_is_chat_admin(id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | storage.objects.chat_imagini_citire:r:true:authenticated:((bucket_id = ''chat-imagini''::text) AND fn_chat_imagine_permis(name, owner_id, ''select''::text)):- | storage.objects.chat_imagini_incarcare:a:true:authenticated:-:((bucket_id = ''chat-imagini''::text) AND fn_chat_imagine_permis(name, owner_id, ''insert''::text)) | storage.objects.chat_imagini_r_citire:r:false:anon+authenticated:((bucket_id IS DISTINCT FROM ''chat-imagini''::text) OR fn_chat_imagine_permis(name, owner_id, ''select''::text)):- | storage.objects.chat_imagini_r_incarcare:a:false:anon+authenticated:-:((bucket_id IS DISTINCT FROM ''chat-imagini''::text) OR fn_chat_imagine_permis(name, owner_id, ''insert''::text)) | storage.objects.chat_imagini_r_modificare:w:false:anon+authenticated:(bucket_id IS DISTINCT FROM ''chat-imagini''::text):(bucket_id IS DISTINCT FROM ''chat-imagini''::text) | storage.objects.chat_imagini_r_stergere:d:false:anon+authenticated:((bucket_id IS DISTINCT FROM ''chat-imagini''::text) OR fn_chat_imagine_permis(name, owner_id, ''delete''::text)):- | storage.objects.chat_imagini_stergere:d:true:authenticated:((bucket_id = ''chat-imagini''::text) AND fn_chat_imagine_permis(name, owner_id, ''delete''::text)):-",
    "triggere": "chat_members.tg_chat_members_garda:O:CREATE TRIGGER tg_chat_members_garda BEFORE INSERT OR UPDATE ON public.chat_members FOR EACH ROW EXECUTE FUNCTION trg_chat_members_garda(),chat_members.tg_max_3_admins:O:CREATE TRIGGER tg_max_3_admins BEFORE INSERT OR UPDATE ON public.chat_members FOR EACH ROW EXECUTE FUNCTION fn_enforce_max_3_admins(),chat_messages.tg_chat_messages_garda:O:CREATE TRIGGER tg_chat_messages_garda BEFORE UPDATE ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION trg_chat_messages_garda(),chat_messages.tg_chat_touch_on_message:O:CREATE TRIGGER tg_chat_touch_on_message AFTER INSERT ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION fn_chat_touch_on_message()",
    "vedere": "51733810e94c6c6625404cd9fea687a3 # security_invoker=on"}';
  -- C_DUPA sfarsit
BEGIN
  IF to_regprocedure('public.fn_chat_creeaza(text, text, text, uuid[])') IS NULL
     OR to_regprocedure('public.fn_chat_imagine_permis(text, text, text)') IS NULL
     OR to_regprocedure('public.trg_chat_members_garda()') IS NULL OR to_regprocedure('public.trg_chat_messages_garda()') IS NULL THEN
    RAISE EXCEPTION '20270312a revenire: migrarea nu e aplicata (obiectele lipsesc)';
  END IF;
  -- deriva: piesele si amprenta completa = exact forma livrata
  v := pg_temp.chat_web_piese();
  FOR s IN SELECT jsonb_object_keys(c_dupa) ORDER BY 1 LOOP
    IF (v ->> s) IS DISTINCT FROM (c_dupa ->> s) THEN
      RAISE EXCEPTION '20270312a revenire: % nu e in forma lasata de migrare - nimic schimbat. Gasit: %', s, coalesce(v ->> s, 'NULL');
    END IF;
  END LOOP;
  v_com := obj_description(to_regprocedure('public.fn_chat_creeaza(text, text, text, uuid[])'), 'pg_proc');
  v_inainte := substring(v_com FROM '^chat_web_20270312a amprenta_inainte=([0-9a-f]{32}) amprenta_dupa=[0-9a-f]{32}$');
  v_dupa := substring(v_com FROM '^chat_web_20270312a amprenta_inainte=[0-9a-f]{32} amprenta_dupa=([0-9a-f]{32})$');
  IF v_inainte IS NULL OR v_dupa IS NULL THEN
    RAISE EXCEPTION '20270312a revenire: comentariul cu amprentele migrarii lipseste sau e schimbat - nimic schimbat';
  END IF;
  IF pg_temp.chat_web_amprenta() IS DISTINCT FROM v_dupa THEN
    RAISE EXCEPTION '20270312a revenire: drepturile / proprietarii / definitiile functiilor chat-ului s-au schimbat dupa aplicare - nimic schimbat';
  END IF;
  -- L14 (dupa lock): datele scrise dupa aplicare in coloanele noi s-ar pierde
  IF EXISTS (SELECT 1 FROM public.chat_messages m WHERE m.client_id IS NOT NULL OR m.reply_to_id IS NOT NULL) THEN
    RAISE EXCEPTION '20270312a revenire: exista mesaje cu client_id / reply_to_id (scrise dupa aplicare) - revenirea nu le sterge (decizie separata)';
  END IF;
  IF (SELECT count(*) FROM pg_class c WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass,
        'storage.objects'::regclass) AND c.relrowsecurity) <> 4 THEN
    RAISE EXCEPTION '20270312a revenire: RLS-ul nu e activ pe toate tabelele chat-ului / storage.objects - nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.chat_web_rev_inainte', v_inainte, true);
  PERFORM set_config('gazpet.chat_web_rev_date', pg_temp.chat_web_date(), true);
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270312a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- --- Storage: politicile de azi, bucket-ul fara limite -------------------------------------------------------------------------------------
DROP POLICY chat_imagini_r_citire ON storage.objects;
DROP POLICY chat_imagini_r_incarcare ON storage.objects;
DROP POLICY chat_imagini_r_modificare ON storage.objects;
DROP POLICY chat_imagini_r_stergere ON storage.objects;
DROP POLICY chat_imagini_citire ON storage.objects;
DROP POLICY chat_imagini_incarcare ON storage.objects;
DROP POLICY chat_imagini_stergere ON storage.objects;
CREATE POLICY chat_imagini_read ON storage.objects FOR SELECT TO authenticated
  USING (((bucket_id = 'chat-imagini'::text) AND (auth.uid() IS NOT NULL)));
CREATE POLICY chat_imagini_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (((bucket_id = 'chat-imagini'::text) AND (auth.uid() IS NOT NULL)));
DO $bucket$
DECLARE n integer;
BEGIN
  UPDATE storage.buckets b SET file_size_limit = NULL, allowed_mime_types = NULL
   WHERE b.id = 'chat-imagini' AND b.file_size_limit = 8388608
     AND b.allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/avif']::text[];
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN
    RAISE EXCEPTION '20270312a revenire: bucket-ul chat-imagini nu are limitele puse de migrare';
  END IF;
END $bucket$;

-- --- Politicile tabelelor: forma de azi (EXACT, inclusiv ramura veche a chat_members_insert_admin) -----------------------------------------
DROP POLICY chats_insert_owner ON public.internal_chats;
CREATE POLICY chats_insert_authenticated ON public.internal_chats FOR INSERT TO authenticated
  WITH CHECK ((auth.uid() IS NOT NULL));
DROP POLICY chat_messages_update_own ON public.chat_messages;
CREATE POLICY chat_messages_update_own ON public.chat_messages FOR UPDATE TO authenticated
  USING (((sender_id = auth.uid()) OR fn_is_app_owner(auth.uid())));
DROP POLICY chat_members_insert_admin ON public.chat_members;
CREATE POLICY chat_members_insert_admin ON public.chat_members FOR INSERT TO authenticated
  WITH CHECK ((fn_is_chat_admin(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid()) OR ((user_id = auth.uid()) AND (NOT (EXISTS ( SELECT 1
   FROM chat_members chat_members_1
  WHERE (chat_members_1.chat_id = chat_members_1.chat_id)))))));

-- --- Trigger-ele si functiile noi ------------------------------------------------------------------------------------------------------------
DROP TRIGGER tg_chat_members_garda ON public.chat_members;
DROP TRIGGER tg_chat_messages_garda ON public.chat_messages;
DROP FUNCTION public.fn_chat_imagine_permis(text, text, text);
DROP FUNCTION public.fn_chat_creeaza(text, text, text, uuid[]);
DROP FUNCTION public.trg_chat_members_garda();
DROP FUNCTION public.fn_chat_membru_nou_verifica(bigint, uuid);
DROP FUNCTION public.fn_chat_utilizator_activ(uuid);
DROP FUNCTION public.trg_chat_messages_garda();

-- --- fn_chat_mark_read: definitia de azi EXACTA (pg_get_functiondef din productie, base64 din supabase/tests/fixtures/20270312a_chat_functii_exact.txt;
-- corpul are un spatiu la finalul randului UPDATE, pastrat de base64). CREATE OR REPLACE pastreaza proprietarul si drepturile; POST-ul compara
-- definitia completa a celor 7 functii de azi, octet cu octet (DEF_CHAT).
DO $corp$
DECLARE
  v_def text := convert_from(decode('Q1JFQVRFIE9SIFJFUExBQ0UgRlVOQ1RJT04gcHVibGljLmZuX2NoYXRfbWFya19yZWFkKHBfY2hhdF9pZCBiaWdpbnQpCiBSRVRVUk5TIHZvaWQKIExBTkdVQUdFIHBscGdzcWwKIFNFQ1VSSVRZIERFRklORVIKIFNFVCBzZWFyY2hfcGF0aCBUTyAncHVibGljJywgJ3BnX3RlbXAnCkFTICRmdW5jdGlvbiQKQkVHSU4KICBVUERBVEUgcHVibGljLmNoYXRfbWVtYmVycyAKICBTRVQgbGFzdF9yZWFkX2F0ID0gbm93KCkKICBXSEVSRSBjaGF0X2lkID0gcF9jaGF0X2lkIEFORCB1c2VyX2lkID0gYXV0aC51aWQoKTsKRU5EOwokZnVuY3Rpb24kCg==', 'base64'), 'UTF8');
BEGIN
  IF md5(v_def) <> 'dff04657e7ad97d28d698a96d2e312d2' THEN
    RAISE EXCEPTION '20270312a_ROLLBACK: definitia refacuta a fn_chat_mark_read nu e cea de azi - nimic schimbat';
  END IF;
  EXECUTE v_def;
END
$corp$;

-- --- chat_messages: drepturile pe tabel, indexul vechi, fara coloanele noi ------------------------------------------------------------------
REVOKE INSERT (chat_id, sender_id, content, imagine_path, client_id, reply_to_id), UPDATE (content, edited_at, deleted) ON public.chat_messages
  FROM authenticated;
GRANT INSERT, UPDATE ON public.chat_messages TO authenticated;
ALTER TABLE public.chat_messages DROP CONSTRAINT chat_messages_reply_to_fkey;
ALTER TABLE public.chat_messages DROP CONSTRAINT chat_messages_chat_id_id_key;
ALTER TABLE public.chat_messages DROP CONSTRAINT chat_messages_sender_client_key;
DROP INDEX public.idx_chat_messages_reply_to;
DROP INDEX public.idx_chat_messages_chat_created_id;
CREATE INDEX idx_chat_messages_chat_created ON public.chat_messages USING btree (chat_id, created_at DESC);
ALTER TABLE public.chat_messages DROP COLUMN reply_to_id, DROP COLUMN client_id;

DO $post$
DECLARE
  v jsonb; s text;
  -- C_INAINTE inceput (forma de azi din exportul productiei 24.12.2026; generata pe schelet, verificata cu exportul)
  c_inainte CONSTANT jsonb := '{"bucket": "chat-imagini:false:-:-",
    "coloane": "chat_members.chat_id:bigint:true:-,chat_members.id:bigint:true:nextval(''chat_members_id_seq''::regclass),chat_members.joined_at:timestamp with time zone:true:now(),chat_members.last_read_at:timestamp with time zone:true:now(),chat_members.member_role:text:true:''member''::text,chat_members.muted:boolean:true:false,chat_members.notifications_enabled:boolean:true:true,chat_members.user_id:uuid:true:-,chat_messages.chat_id:bigint:true:-,chat_messages.content:text:true:-,chat_messages.created_at:timestamp with time zone:true:now(),chat_messages.deleted:boolean:true:false,chat_messages.edited_at:timestamp with time zone:false:-,chat_messages.id:bigint:true:nextval(''chat_messages_id_seq''::regclass),chat_messages.imagine_path:text:false:-,chat_messages.sender_id:uuid:true:-,internal_chats.archived:boolean:true:false,internal_chats.avatar_emoji:text:false:''💬''::text,internal_chats.chat_type:text:true:''group''::text,internal_chats.created_at:timestamp with time zone:true:now(),internal_chats.created_by:uuid:false:-,internal_chats.description:text:false:-,internal_chats.id:bigint:true:nextval(''internal_chats_id_seq''::regclass),internal_chats.is_general:boolean:true:false,internal_chats.name:text:true:-,internal_chats.updated_at:timestamp with time zone:true:now()",
    "constrangeri": "chat_members.chat_members_chat_id_fkey:FOREIGN KEY (chat_id) REFERENCES internal_chats(id) ON DELETE CASCADE,chat_members.chat_members_chat_id_user_id_key:UNIQUE (chat_id, user_id),chat_members.chat_members_member_role_check:CHECK ((member_role = ANY (ARRAY[''admin''::text, ''member''::text]))),chat_members.chat_members_pkey:PRIMARY KEY (id),chat_members.chat_members_user_id_fkey:FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,chat_messages.chat_messages_chat_id_fkey:FOREIGN KEY (chat_id) REFERENCES internal_chats(id) ON DELETE CASCADE,chat_messages.chat_messages_content_check:CHECK (((length(content) <= 4000) AND ((length(content) > 0) OR (imagine_path IS NOT NULL)))),chat_messages.chat_messages_pkey:PRIMARY KEY (id),chat_messages.chat_messages_sender_id_fkey:FOREIGN KEY (sender_id) REFERENCES auth.users(id) ON DELETE CASCADE,internal_chats.internal_chats_chat_type_check:CHECK ((chat_type = ANY (ARRAY[''group''::text, ''direct''::text]))),internal_chats.internal_chats_created_by_fkey:FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL,internal_chats.internal_chats_pkey:PRIMARY KEY (id)",
    "functii": "fn_chat_mark_read(bigint):19081ee69be75e3949a3c6b1cfd23cb1:plpgsql:true:v:search_path=public, pg_temp,fn_chat_total_unread():fff032de23e6d23816101a0de32ef9cc:sql:true:s:search_path=public, pg_temp,fn_chat_touch_on_message():1c55aad6c55f759be8f02abff36ad327:plpgsql:true:v:search_path=public, pg_temp,fn_enforce_max_3_admins():defb661b0127e22e498e3a08ca167aae:plpgsql:true:v:search_path=public, pg_temp,fn_is_app_owner(uuid):8d335ed3fe345d3bf95ef0f1b2f8850a:sql:true:s:search_path=public, pg_temp,fn_is_chat_admin(bigint,uuid):f8137593e1289b683edf83d17ea8ae24:sql:true:s:search_path=public, pg_temp,fn_is_chat_member(bigint,uuid):07ad8f2d9ba90478c933ada7f1f24710:sql:true:s:search_path=public, pg_temp",
    "indecsi": "CREATE INDEX idx_chat_members_chat_role ON public.chat_members USING btree (chat_id, member_role),CREATE INDEX idx_chat_members_user ON public.chat_members USING btree (user_id, chat_id),CREATE INDEX idx_chat_messages_chat_created ON public.chat_messages USING btree (chat_id, created_at DESC),CREATE INDEX idx_chat_messages_sender ON public.chat_messages USING btree (sender_id),CREATE INDEX idx_internal_chats_active ON public.internal_chats USING btree (archived, created_at DESC) WHERE (archived = false),CREATE UNIQUE INDEX chat_members_chat_id_user_id_key ON public.chat_members USING btree (chat_id, user_id),CREATE UNIQUE INDEX chat_members_pkey ON public.chat_members USING btree (id),CREATE UNIQUE INDEX chat_messages_pkey ON public.chat_messages USING btree (id),CREATE UNIQUE INDEX internal_chats_pkey ON public.internal_chats USING btree (id)",
    "politici": "chat_members.chat_members_delete_admin:d:true:authenticated:((user_id = auth.uid()) OR fn_is_chat_admin(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | chat_members.chat_members_insert_admin:a:true:authenticated:-:(fn_is_chat_admin(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid()) OR ((user_id = auth.uid()) AND (NOT (EXISTS ( SELECT 1 FROM chat_members chat_members_1 WHERE (chat_members_1.chat_id = chat_members_1.chat_id)))))) | chat_members.chat_members_select_if_member:r:true:authenticated:(fn_is_chat_member(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | chat_members.chat_members_update_own_or_admin:w:true:authenticated:((user_id = auth.uid()) OR fn_is_chat_admin(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | chat_messages.chat_messages_delete_own_or_owner:d:true:authenticated:((sender_id = auth.uid()) OR fn_is_app_owner(auth.uid())):- | chat_messages.chat_messages_insert_member:a:true:authenticated:-:((sender_id = auth.uid()) AND fn_is_chat_member(chat_id, auth.uid())) | chat_messages.chat_messages_select_member:r:true:authenticated:(fn_is_chat_member(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | chat_messages.chat_messages_update_own:w:true:authenticated:((sender_id = auth.uid()) OR fn_is_app_owner(auth.uid())):- | internal_chats.chats_delete_owner:d:true:authenticated:(EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND (profiles.is_owner = true)))):- | internal_chats.chats_insert_authenticated:a:true:authenticated:-:(auth.uid() IS NOT NULL) | internal_chats.chats_select_member:r:true:authenticated:(fn_is_chat_member(id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | internal_chats.chats_update_admin_or_owner:w:true:authenticated:(fn_is_chat_admin(id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | storage.objects.chat_imagini_read:r:true:authenticated:((bucket_id = ''chat-imagini''::text) AND (auth.uid() IS NOT NULL)):- | storage.objects.chat_imagini_upload:a:true:authenticated:-:((bucket_id = ''chat-imagini''::text) AND (auth.uid() IS NOT NULL))",
    "triggere": "chat_members.tg_max_3_admins:O:CREATE TRIGGER tg_max_3_admins BEFORE INSERT OR UPDATE ON public.chat_members FOR EACH ROW EXECUTE FUNCTION fn_enforce_max_3_admins(),chat_messages.tg_chat_touch_on_message:O:CREATE TRIGGER tg_chat_touch_on_message AFTER INSERT ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION fn_chat_touch_on_message()",
    "vedere": "51733810e94c6c6625404cd9fea687a3 # security_invoker=on"}';
  -- C_INAINTE sfarsit
BEGIN
  v := pg_temp.chat_web_piese();
  FOR s IN SELECT jsonb_object_keys(c_inainte) ORDER BY 1 LOOP
    IF (v ->> s) IS DISTINCT FROM (c_inainte ->> s) THEN
      RAISE EXCEPTION '20270312a revenire post: % nu e forma de dinaintea migrarii. Gasit: %', s, coalesce(v ->> s, 'NULL');
    END IF;
  END LOOP;
  -- functiile de azi: definitia completa, octet cu octet (fn_chat_mark_read refacuta, celelalte neatinse)
  IF pg_temp.chat_web_def() IS DISTINCT FROM pg_temp.chat_web_def_azi() THEN
    RAISE EXCEPTION '20270312a revenire post: definitiile functiilor de azi nu sunt cele din productie: %', pg_temp.chat_web_def();
  END IF;
  IF pg_temp.chat_web_amprenta() IS DISTINCT FROM current_setting('gazpet.chat_web_rev_inainte', true) THEN
    RAISE EXCEPTION '20270312a revenire post: drepturile / proprietarii / definitiile functiilor nu sunt cele de dinaintea migrarii';
  END IF;
  IF pg_temp.chat_web_date() IS DISTINCT FROM current_setting('gazpet.chat_web_rev_date', true) THEN
    RAISE EXCEPTION '20270312a revenire post: datele chat-ului s-au schimbat';
  END IF;
  IF (SELECT count(*) FROM pg_class c WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass,
        'storage.objects'::regclass) AND c.relrowsecurity) <> 4 THEN
    RAISE EXCEPTION '20270312a revenire post: RLS-ul nu e activ pe toate tabelele chat-ului / storage.objects';
  END IF;
  PERFORM set_config('gazpet.chat_web_rev_inainte', '', true);
  PERFORM set_config('gazpet.chat_web_rev_date', '', true);
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270312a revenire post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
END $post$;
DROP FUNCTION pg_temp.chat_web_amprenta();
DROP FUNCTION pg_temp.chat_web_piese();
DROP FUNCTION pg_temp.chat_web_date();
DROP FUNCTION pg_temp.chat_web_def();
DROP FUNCTION pg_temp.chat_web_def_azi();
