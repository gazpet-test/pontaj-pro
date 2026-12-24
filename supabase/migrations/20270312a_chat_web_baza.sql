-- Version 20270312100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270312a - Chat Web Gazpet, lucrarea A: baza de date (contractul comun cu ecranele, lucrarea B: docs/chat/CHAT_WEB.md).
--   Pornire: structura REALA din productie (exportul coordonatoarei 24.12.2026), reprodusa in
--   supabase/tests/20270312a_chat_web_schelet.sql. Datele (3 chat-uri, 20 de membri, ~23 de mesaje, pozele) NU se ating: postconditia compara
--   continutul complet al randurilor inainte / dupa. Functiile de azi: definitiile EXACTE (pg_get_functiondef din productie, octet cu octet,
--   cu spatiile de la final de rand) din supabase/tests/fixtures/20270312a_chat_functii_exact.txt; PRE le cere identice (DEF_CHAT).
-- Ce schimba (o tranzactie; tranzactia o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   1. chat_messages: coloanele noi client_id uuid NULL (unic pe (sender_id, client_id): retrimiterea cu aceeasi cheie = 23505, nu dublura) si
--      reply_to_id bigint NULL (FK compus (chat_id, reply_to_id) -> (chat_id, id): raspunsul arata DOAR spre un mesaj din ACELASI chat; la
--      stergerea definitiva a mesajului citat, reply_to_id devine NULL); indexul de paginare (chat_id, created_at DESC, id DESC) il inlocuieste
--      pe cel vechi (chat_id, created_at DESC), pe care il acopera.
--   2. Drepturi pe coloane pentru authenticated pe chat_messages: INSERT doar (chat_id, sender_id, content, imagine_path, client_id,
--      reply_to_id), UPDATE doar (content, edited_at, deleted). Id-ul, data, autorul, chat-ul si cheia nu se mai aleg / schimba din client.
--      Trigger-ul tg_chat_messages_garda (BEFORE UPDATE, INVOKER): id / chat_id / sender_id / created_at / client_id neschimbate pentru ORICE
--      rol, reply_to_id doar spre NULL (stergerea citatului); pentru clienti edited_at = momentul schimbarii textului.
--   3. chat_members: trigger-ul tg_chat_members_garda (BEFORE INSERT OR UPDATE, INVOKER, doar pentru clienti = current_user anon /
--      authenticated; caile server - RPC-urile DEFINER ale lui postgres, service_role - trec neatinse):
--      * INSERT: doar adminul chat-ului sau owner-ul, doar un cont existent si activ, cel mult 200 de membri pe chat (numarati sub lacatul
--        consultativ al chat-ului, L01; luat fara asteptare, ocupat = 55P03); joined_at / last_read_at / muted / notifications_enabled = implicitele (nu le alege cine adauga);
--      * UPDATE: chat_id / user_id / joined_at / id neschimbate; member_role doar de adminul chat-ului sau de owner (membrul nu se promoveaza
--        singur); promovarile la admin se serializeaza pe acelasi lacat al chat-ului, fara asteptare (ocupat = 55P03; plafonul de 3 admini de azi numara sub lacat);
--        last_read_at doar prin fn_chat_mark_read; muted / notifications_enabled doar de membrul insusi.
--   4. Politici: chat_members_insert_admin - scoasa ramura cu subinterogarea comparata cu ea insasi (creare = fn_chat_creeaza); chat_messages_
--      update_own primeste WITH CHECK; chats_insert_authenticated -> chats_insert_owner (crearea directa doar owner, cu created_by = el;
--      ceilalti prin fn_chat_creeaza, atomic). Storage chat-imagini: citire = membrii chat-ului din primul segment al caii (numeric, citit
--      sigur) + owner-ul; incarcare = doar membrii, doar in dosarul chat-ului lor ("<chat_id>/<nume>.<ext>"); stergere = autorul fisierului
--      (owner_id); fara modificare / mutare; plus straturi RESTRICTIVE pentru anon / authenticated (o politica permisiva larga a altui modul nu
--      deschide bucket-ul). Bucket-ul: 8 MiB, doar poze (jpeg, png, webp, gif, heic, heif, avif; fara svg).
--   5. Functii noi: fn_chat_creeaza (DEFINER, EXECUTE doar authenticated), fn_chat_membru_nou_verifica (DEFINER, authenticated - chemata de
--      trigger-ul INVOKER), fn_chat_utilizator_activ (DEFINER, interna), fn_chat_imagine_permis (DEFINER, anon + authenticated - chemata de
--      politicile Storage, intoarce false fara JWT), trg_chat_members_garda / trg_chat_messages_garda (INVOKER, fara EXECUTE pentru roluri).
--   6. fn_chat_mark_read (aceeasi semnatura, proprietar si drepturi): last_read_at = greatest(cel vechi, now()) - nu merge inapoi in timp; fara
--      JWT sau fara rand de membru = 42501 (azi: tacere).
-- VERIFICATE si NESCHIMBATE: v_chat_list (security_invoker = on; necititele numara doar mesajele altora, nesterse) - definitia comparata in
--   pre si in post; owner-ul vede in continuare tot (politicile SELECT de azi raman).
-- NU face: nicio scriere de date, nimic pe drepturile anon pe tabele (le acopera seria 20261218), nimic pe Realtime, nimic pe alte bucket-uri.
-- Identitate (L08): auth.uid(); NULL = refuz. Clientul vs serverul in trigger-e: current_user intr-un trigger INVOKER (in RPC-urile DEFINER
--   current_user = postgres).
-- Ordinea lock-urilor (L06): migrarea / revenirea: chat_messages -> chat_members -> internal_chats (ACCESS EXCLUSIVE) -> storage.objects
--   (ACCESS EXCLUSIVE). fn_chat_creeaza: internal_chats (rand nou) -> chat_members (randuri noi, user_id crescator). Adaugarea unui membru:
--   lacatul consultativ 'chat.membri:<chat>' -> randul nou; promovarea la admin: randul (blocat de UPDATE) -> acelasi lacat. Pe AMBELE
--   cai lacatul se ia FARA asteptare (ocupat = 55P03 CHAT_MEMBRI_OCUPAT; nimic scris): nimeni nu asteapta lacatul tinand randuri, deci
--   lacatul nu poate intra intr-un ciclu. fn_chat_creeaza: lock_timeout 200 ms (lacatele de cheie pe conturi; vezi functia).
-- Revenire: supabase/revenire/20270312a_chat_web_baza_ROLLBACK.sql (refuza daca un mesaj are client_id sau reply_to_id - date scrise dupa
--   aplicare; refuza la orice deriva fata de forma livrata).
-- IZO_PORTI: ritualul complet (PRE verde, schimbarea, cele 5 stampile calculate, POST verde): politicile pe storage.objects si randul
--   bucket-ului chat-imagini. Nu atinge obiectele amprentate (fara izo_*, fara executie_*, fara SQL dinamic in DEFINER).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270312a_chat_web_baza:' || txid_current() THEN
    RAISE EXCEPTION '20270312a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270312a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270312a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
-- L14 / L06: lock-urile INAINTEA verificarilor, in ordinea fixa, tinute pana la COMMIT
LOCK TABLE public.chat_messages, public.chat_members, public.internal_chats IN ACCESS EXCLUSIVE MODE;
LOCK TABLE storage.objects IN ACCESS EXCLUSIVE MODE;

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
  c_mark_read_vechi CONSTANT text := '19081ee69be75e3949a3c6b1cfd23cb1';
BEGIN
  IF to_regclass('public.internal_chats') IS NULL OR to_regclass('public.chat_members') IS NULL OR to_regclass('public.chat_messages') IS NULL
     OR to_regclass('public.v_chat_list') IS NULL OR to_regclass('public.profiles') IS NULL OR to_regclass('auth.users') IS NULL
     OR to_regclass('storage.objects') IS NULL OR to_regclass('storage.buckets') IS NULL OR to_regprocedure('auth.uid()') IS NULL
     OR to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION '20270312a: lipsesc obiectele de baza';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
               AND p.proname IN ('fn_chat_creeaza', 'fn_chat_membru_nou_verifica', 'fn_chat_utilizator_activ', 'fn_chat_imagine_permis',
                                 'trg_chat_members_garda', 'trg_chat_messages_garda')) THEN
    RAISE EXCEPTION '20270312a: functiile chat-ului exista deja (aplicata?)';
  END IF;
  -- forma de azi, exact (coloane, constrangeri, indecsi, trigger-e, politici, corpuri, vedere, bucket)
  v := pg_temp.chat_web_piese();
  FOR s IN SELECT jsonb_object_keys(c_inainte) ORDER BY 1 LOOP
    IF (v ->> s) IS DISTINCT FROM (c_inainte ->> s) THEN
      RAISE EXCEPTION '20270312a: % nu are forma de azi asteptata - nimic schimbat. Gasit: %', s, coalesce(v ->> s, 'NULL');
    END IF;
  END LOOP;
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_chat_mark_read(bigint)'))
       IS DISTINCT FROM c_mark_read_vechi THEN
    RAISE EXCEPTION '20270312a: corpul fn_chat_mark_read nu e cel de azi - nimic schimbat';
  END IF;
  -- definitiile complete de azi, octet cu octet (revenirea reface exact aceasta forma)
  IF pg_temp.chat_web_def() IS DISTINCT FROM pg_temp.chat_web_def_azi() THEN
    RAISE EXCEPTION '20270312a: definitiile complete ale functiilor de azi nu sunt cele din productie - nimic schimbat. Gasit: %', pg_temp.chat_web_def();
  END IF;
  -- nicio alta politica Storage nu numeste bucket-ul chat-ului (o cale de acces necunoscuta)
  IF EXISTS (SELECT 1 FROM pg_policy po WHERE po.polrelid IN ('storage.objects'::regclass, 'storage.buckets'::regclass) AND left(po.polname, 12) <> 'chat_imagini'
               AND strpos(coalesce(pg_get_expr(po.polqual, po.polrelid), '') || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), ''), 'chat-imagini') > 0) THEN
    RAISE EXCEPTION '20270312a: alta politica Storage numeste chat-imagini - nimic schimbat';
  END IF;
  -- RLS activ pe cele 3 tabele ale chat-ului si pe storage.objects (politicile nu protejeaza un tabel cu RLS oprit); coloanele Storage / auth
  -- citite de politici si de functii
  IF (SELECT count(*) FROM pg_class c WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass,
        'storage.objects'::regclass) AND c.relrowsecurity) <> 4 THEN
    RAISE EXCEPTION '20270312a: RLS-ul nu e activ pe toate tabelele chat-ului / storage.objects - nimic schimbat';
  END IF;
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'storage.objects'::regclass AND NOT a.attisdropped AND a.attname IN ('bucket_id', 'name', 'owner_id', 'metadata', 'id'))
     IS DISTINCT FROM 'bucket_id:text,id:uuid,metadata:jsonb,name:text,owner_id:text'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'auth.users'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'deleted_at', 'banned_until'))
     IS DISTINCT FROM 'banned_until:timestamp with time zone,deleted_at:timestamp with time zone,id:uuid'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.profiles'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'is_owner'))
     IS DISTINCT FROM 'id:uuid,is_owner:boolean' THEN
    RAISE EXCEPTION '20270312a: coloanele storage.objects / auth.users / profiles nu au forma asteptata';
  END IF;
  -- drepturile folosite: postgres scrie bucket-ul; authenticated are azi INSERT + UPDATE pe tot tabelul chat_messages, date de postgres
  -- (revenirea le reface identic), fara drepturi pe coloane; authenticated poate chema functiile citite de trigger-ele INVOKER
  IF NOT has_table_privilege('storage.buckets', 'UPDATE') OR NOT has_table_privilege('storage.buckets', 'SELECT') THEN
    RAISE EXCEPTION '20270312a: postgres nu poate scrie storage.buckets';
  END IF;
  IF (SELECT count(*) FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
       WHERE c.oid = 'public.chat_messages'::regclass AND a.grantee = 'authenticated'::regrole AND a.grantor = 'postgres'::regrole
         AND a.privilege_type IN ('INSERT', 'UPDATE')) <> 2
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.chat_messages'::regclass AND a.attacl IS NOT NULL) THEN
    RAISE EXCEPTION '20270312a: drepturile authenticated pe chat_messages nu sunt cele de azi (INSERT + UPDATE pe tabel, date de postgres)';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.fn_is_chat_admin(bigint, uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.fn_is_app_owner(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.fn_is_chat_member(bigint, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION '20270312a: authenticated nu poate chema fn_is_chat_admin / fn_is_app_owner / fn_is_chat_member';
  END IF;
  -- starea INAINTE (postconditia datelor + revenirea)
  PERFORM set_config('gazpet.chat_web_date', pg_temp.chat_web_date(), true);
  PERFORM set_config('gazpet.chat_web_inainte', pg_temp.chat_web_amprenta(), true);
  -- portile Izometrie verzi INAINTE (ritualul docs/izometrie/PORTI_REGULA.md)
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270312a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- --- 1. chat_messages: cheia clientului, raspunsul in acelasi chat, paginarea -------------------------------------------------------------
ALTER TABLE public.chat_messages ADD COLUMN client_id uuid, ADD COLUMN reply_to_id bigint;
ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_sender_client_key UNIQUE (sender_id, client_id);
ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_chat_id_id_key UNIQUE (chat_id, id);
ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_reply_to_fkey FOREIGN KEY (chat_id, reply_to_id)
  REFERENCES public.chat_messages (chat_id, id) ON DELETE SET NULL (reply_to_id);
CREATE INDEX idx_chat_messages_chat_created_id ON public.chat_messages USING btree (chat_id, created_at DESC, id DESC);
DROP INDEX public.idx_chat_messages_chat_created;
CREATE INDEX idx_chat_messages_reply_to ON public.chat_messages USING btree (chat_id, reply_to_id) WHERE (reply_to_id IS NOT NULL);

-- --- 2. Drepturile pe coloane ale clientilor + garda mesajelor ------------------------------------------------------------------------------
REVOKE INSERT, UPDATE ON public.chat_messages FROM authenticated;
GRANT INSERT (chat_id, sender_id, content, imagine_path, client_id, reply_to_id) ON public.chat_messages TO authenticated;
GRANT UPDATE (content, edited_at, deleted) ON public.chat_messages TO authenticated;

CREATE FUNCTION public.trg_chat_messages_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $fn$
BEGIN
  -- pentru ORICE rol (si postgres / service_role): identitatea mesajului nu se schimba; citatul doar dispare (ON DELETE SET NULL)
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.chat_id IS DISTINCT FROM OLD.chat_id OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.client_id IS DISTINCT FROM OLD.client_id
     OR (NEW.reply_to_id IS DISTINCT FROM OLD.reply_to_id AND NEW.reply_to_id IS NOT NULL) THEN
    RAISE EXCEPTION 'CHAT_MESAJ_CAMP_IMUABIL' USING ERRCODE = '42501';
  END IF;
  -- clientul (rolul real al instructiunii; intr-un RPC DEFINER current_user = proprietarul): edited_at = momentul schimbarii textului
  IF current_user IN ('anon', 'authenticated') THEN
    NEW.edited_at := CASE WHEN NEW.content IS DISTINCT FROM OLD.content THEN now() ELSE OLD.edited_at END;
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER tg_chat_messages_garda BEFORE UPDATE ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION public.trg_chat_messages_garda();

-- --- 3. Membrii: cont activ, cine adauga, ce se schimba ---------------------------------------------------------------------------------------
-- Un cont activ = are profil, nu e sters (deleted_at) si nu e blocat acum (banned_until > now(), ca la inchiderea conturilor).
CREATE FUNCTION public.fn_chat_utilizator_activ(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT p_user IS NOT NULL AND EXISTS (
    SELECT 1 FROM auth.users u JOIN public.profiles p ON p.id = u.id
     WHERE u.id = p_user AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until <= now()))
$fn$;

-- Adaugarea unui membru de catre un client (chemata de trigger-ul INVOKER, ca apelantul): adminul chat-ului sau owner-ul, cont activ, cel mult
-- 200 de membri. L01: dreptul, apoi lacatul consultativ al chat-ului, apoi dreptul din nou + numaratoarea (o revocare / o adaugare concurenta
-- comisa intre timp e vazuta). L06: lacatul se ia FARA asteptare (ocupat = 55P03, nimic scris): tranzactia clientului poate tine deja
-- randuri (upsert care asteapta un rand, UPDATE-uri anterioare), deci asteptarea lacatului ar putea inchide un ciclu rand <-> lacat.
CREATE FUNCTION public.fn_chat_membru_nou_verifica(p_chat_id bigint, p_user uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR p_chat_id IS NULL OR NOT (public.fn_is_chat_admin(p_chat_id, v_uid) OR public.fn_is_app_owner(v_uid)) THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF NOT pg_try_advisory_xact_lock(hashtextextended('chat.membri:' || p_chat_id::text, 0)) THEN
    RAISE EXCEPTION 'CHAT_MEMBRI_OCUPAT' USING ERRCODE = '55P03';
  END IF;
  IF NOT (public.fn_is_chat_admin(p_chat_id, v_uid) OR public.fn_is_app_owner(v_uid)) THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF public.fn_chat_utilizator_activ(p_user) IS NOT TRUE THEN
    RAISE EXCEPTION 'CHAT_MEMBRU_INVALID' USING ERRCODE = 'PT400';
  END IF;
  IF (SELECT count(*) FROM public.chat_members m WHERE m.chat_id = p_chat_id) >= 200 THEN
    RAISE EXCEPTION 'CHAT_PREA_MULTI_MEMBRI' USING ERRCODE = 'PT400';
  END IF;
END $fn$;

CREATE FUNCTION public.trg_chat_members_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid;
BEGIN
  -- caile server (RPC-urile DEFINER ale lui postgres: fn_chat_creeaza, fn_chat_mark_read; service_role; postgres) trec neatinse
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM public.fn_chat_membru_nou_verifica(NEW.chat_id, NEW.user_id);
    NEW.joined_at := now();
    NEW.last_read_at := now();
    NEW.muted := false;
    NEW.notifications_enabled := true;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.chat_id IS DISTINCT FROM OLD.chat_id OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.joined_at IS DISTINCT FROM OLD.joined_at THEN
    RAISE EXCEPTION 'CHAT_MEMBRU_CAMP_IMUABIL' USING ERRCODE = '42501';
  END IF;
  IF NEW.member_role IS DISTINCT FROM OLD.member_role
     AND NOT (public.fn_is_chat_admin(OLD.chat_id, v_uid) OR public.fn_is_app_owner(v_uid)) THEN
    RAISE EXCEPTION 'CHAT_ROL_REFUZAT' USING ERRCODE = '42501';
  END IF;
  -- L01: promovarile in acelasi chat se serializeaza pe lacatul membrilor, ca plafonul de 3 admini (tg_max_3_admins, care ruleaza dupa
  -- aceasta garda) sa numere sub lacat. L06: randul promovat e deja blocat de UPDATE, deci lacatul vine AL DOILEA si NU se asteapta
  -- (ocupat = 55P03, nimic scris, clientul reincearca): un UPDATE pe mai multe randuri nu poate forma un ciclu rand <-> lacat.
  IF NEW.member_role = 'admin' AND OLD.member_role IS DISTINCT FROM 'admin'
     AND NOT pg_try_advisory_xact_lock(hashtextextended('chat.membri:' || OLD.chat_id::text, 0)) THEN
    RAISE EXCEPTION 'CHAT_MEMBRI_OCUPAT' USING ERRCODE = '55P03';
  END IF;
  IF NEW.last_read_at IS DISTINCT FROM OLD.last_read_at THEN
    RAISE EXCEPTION 'CHAT_CITIT_DOAR_PRIN_FN_CHAT_MARK_READ' USING ERRCODE = '42501';
  END IF;
  IF (NEW.muted IS DISTINCT FROM OLD.muted OR NEW.notifications_enabled IS DISTINCT FROM OLD.notifications_enabled)
     AND OLD.user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'CHAT_SETARI_DOAR_ALE_TALE' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER tg_chat_members_garda BEFORE INSERT OR UPDATE ON public.chat_members FOR EACH ROW EXECUTE FUNCTION public.trg_chat_members_garda();

-- --- 4. Crearea atomica a unui grup -------------------------------------------------------------------------------------------------------
-- Contract: fn_chat_creeaza(p_nume, p_descriere, p_emoji, p_membri) -> id-ul chat-ului; creatorul = admin. Limitele: nume 1..100 caractere
-- (fara spatiile de la capete), descriere <= 500, emoji <= 16 caractere (gol = 💬), cel mult 200 de membri cu tot cu creatorul (lista vine
-- deduplicata, fara NULL, cel mult 1000 de elemente), toti existenti si activi (altfel nimic creat).
-- L06: scrierile iau implicit lacate de cheie (FK) pe conturile referite (creatorul, apoi membrii in ordine crescatoare); o stergere de conturi
-- concurenta, in alta ordine, ar putea inchide un ciclu. De aceea functia NU asteapta niciun lacat mai mult de 200 ms (lock_timeout in
-- configuratia functiei, sub deadlock_timeout de 1 s): ocupat = 55P03, nimic creat, ecranul reincearca; cealalta tranzactie continua.
CREATE FUNCTION public.fn_chat_creeaza(p_nume text, p_descriere text, p_emoji text, p_membri uuid[]) RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '200ms' AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_nume text; v_desc text; v_emoji text; v_membri uuid[]; v_chat bigint;
BEGIN
  IF v_uid IS NULL OR public.fn_chat_utilizator_activ(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  v_nume := regexp_replace(coalesce(p_nume, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  IF char_length(v_nume) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'CHAT_NUME_INVALID' USING ERRCODE = 'PT400';
  END IF;
  v_desc := nullif(regexp_replace(coalesce(p_descriere, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  IF char_length(v_desc) > 500 THEN
    RAISE EXCEPTION 'CHAT_DESCRIERE_PREA_LUNGA' USING ERRCODE = 'PT400';
  END IF;
  v_emoji := coalesce(nullif(regexp_replace(coalesce(p_emoji, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'), ''), '💬');
  IF char_length(v_emoji) > 16 THEN
    RAISE EXCEPTION 'CHAT_EMOJI_INVALID' USING ERRCODE = 'PT400';
  END IF;
  IF cardinality(coalesce(p_membri, '{}'::uuid[])) > 1000 OR array_position(coalesce(p_membri, '{}'::uuid[]), NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'CHAT_MEMBRI_INVALIZI' USING ERRCODE = 'PT400';
  END IF;
  SELECT coalesce(array_agg(DISTINCT x.m ORDER BY x.m), '{}'::uuid[]) INTO v_membri
    FROM unnest(coalesce(p_membri, '{}'::uuid[])) AS x(m) WHERE x.m IS DISTINCT FROM v_uid;
  IF cardinality(v_membri) + 1 > 200 THEN
    RAISE EXCEPTION 'CHAT_PREA_MULTI_MEMBRI' USING ERRCODE = 'PT400';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(v_membri) AS x(m) WHERE public.fn_chat_utilizator_activ(x.m) IS NOT TRUE) THEN
    RAISE EXCEPTION 'CHAT_MEMBRI_INVALIZI' USING ERRCODE = 'PT400';
  END IF;
  -- L06: chat-ul nou -> randurile de membri (user_id crescator); lacatele de cheie pe conturi: fara asteptare peste 200 ms (vezi antetul)
  INSERT INTO public.internal_chats (name, description, chat_type, is_general, avatar_emoji, created_by)
  VALUES (v_nume, v_desc, 'group', false, v_emoji, v_uid)
  RETURNING id INTO v_chat;
  INSERT INTO public.chat_members (chat_id, user_id, member_role) VALUES (v_chat, v_uid, 'admin');
  INSERT INTO public.chat_members (chat_id, user_id, member_role)
  SELECT v_chat, x.m, 'member' FROM unnest(v_membri) AS x(m) ORDER BY x.m;
  RETURN v_chat;
END $fn$;

-- --- 5. Citit: nu inapoi in timp, doar membrul ----------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_chat_mark_read(p_chat_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_uid uuid := auth.uid(); v_n integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  -- 20270312a: greatest = un apel intarziat (alt tab, retea lenta) nu muta citirea inapoi
  UPDATE public.chat_members cm SET last_read_at = greatest(cm.last_read_at, now())
   WHERE cm.chat_id = p_chat_id AND cm.user_id = v_uid;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN
    RAISE EXCEPTION 'CHAT_NU_ESTI_MEMBRU' USING ERRCODE = '42501';
  END IF;
END;
$function$;

-- --- 6. Politicile tabelelor -----------------------------------------------------------------------------------------------------------------
DROP POLICY chat_members_insert_admin ON public.chat_members;
CREATE POLICY chat_members_insert_admin ON public.chat_members FOR INSERT TO authenticated
  WITH CHECK (public.fn_is_chat_admin(chat_id, auth.uid()) OR public.fn_is_app_owner(auth.uid()));
DROP POLICY chat_messages_update_own ON public.chat_messages;
CREATE POLICY chat_messages_update_own ON public.chat_messages FOR UPDATE TO authenticated
  USING ((sender_id = auth.uid()) OR public.fn_is_app_owner(auth.uid()))
  WITH CHECK ((sender_id = auth.uid()) OR public.fn_is_app_owner(auth.uid()));
DROP POLICY chats_insert_authenticated ON public.internal_chats;
CREATE POLICY chats_insert_owner ON public.internal_chats FOR INSERT TO authenticated
  WITH CHECK (public.fn_is_app_owner(auth.uid()) AND (created_by = auth.uid()));

-- --- 7. Storage chat-imagini --------------------------------------------------------------------------------------------------------------
-- Decizia pe un obiect (calea "<chat_id>/<nume>.<ext>"): primul segment citit ca numar DOAR daca e numeric (CASE, fara cast pe text oarecare).
--   select: owner-ul sau membrul chat-ului; insert: calea in forma exacta + membrul chat-ului; delete: autorul (owner_id = uid); altfel false.
-- Fara JWT = false. DEFINER (citeste membrii / owner-ul indiferent de RLS-ul apelantului); EXECUTE anon + authenticated (politicile rula ca ei).
CREATE FUNCTION public.fn_chat_imagine_permis(p_name text, p_owner_id text, p_op text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_seg text; v_chat bigint;
BEGIN
  IF v_uid IS NULL OR p_name IS NULL OR p_op IS NULL THEN
    RETURN false;
  END IF;
  v_seg := split_part(p_name, '/', 1);
  v_chat := CASE WHEN v_seg ~ '^[1-9][0-9]{0,17}$' THEN v_seg::bigint END;
  IF p_op = 'select' THEN
    RETURN coalesce(public.fn_is_app_owner(v_uid), false) OR (v_chat IS NOT NULL AND coalesce(public.fn_is_chat_member(v_chat, v_uid), false));
  ELSIF p_op = 'insert' THEN
    RETURN v_chat IS NOT NULL AND p_name ~ '^[1-9][0-9]{0,17}/[A-Za-z0-9_-]{1,100}[.][a-z0-9]{1,10}$'
           AND coalesce(public.fn_is_chat_member(v_chat, v_uid), false);
  ELSIF p_op = 'delete' THEN
    RETURN p_owner_id IS NOT NULL AND p_owner_id = v_uid::text;
  END IF;
  RETURN false;
END $fn$;

DROP POLICY chat_imagini_read ON storage.objects;
DROP POLICY chat_imagini_upload ON storage.objects;
CREATE POLICY chat_imagini_citire ON storage.objects FOR SELECT TO authenticated
  USING ((bucket_id = 'chat-imagini'::text) AND public.fn_chat_imagine_permis(name, owner_id, 'select'));
CREATE POLICY chat_imagini_incarcare ON storage.objects FOR INSERT TO authenticated
  WITH CHECK ((bucket_id = 'chat-imagini'::text) AND public.fn_chat_imagine_permis(name, owner_id, 'insert'));
CREATE POLICY chat_imagini_stergere ON storage.objects FOR DELETE TO authenticated
  USING ((bucket_id = 'chat-imagini'::text) AND public.fn_chat_imagine_permis(name, owner_id, 'delete'));
-- RESTRICTIVE pentru clienti: peste ORICE politica permisiva (de azi sau viitoare), bucket-ul chat-ului ramane pe regula de mai sus
CREATE POLICY chat_imagini_r_citire ON storage.objects AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING ((bucket_id IS DISTINCT FROM 'chat-imagini'::text) OR public.fn_chat_imagine_permis(name, owner_id, 'select'));
CREATE POLICY chat_imagini_r_incarcare ON storage.objects AS RESTRICTIVE FOR INSERT TO anon, authenticated
  WITH CHECK ((bucket_id IS DISTINCT FROM 'chat-imagini'::text) OR public.fn_chat_imagine_permis(name, owner_id, 'insert'));
CREATE POLICY chat_imagini_r_modificare ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon, authenticated
  USING (bucket_id IS DISTINCT FROM 'chat-imagini'::text) WITH CHECK (bucket_id IS DISTINCT FROM 'chat-imagini'::text);
CREATE POLICY chat_imagini_r_stergere ON storage.objects AS RESTRICTIVE FOR DELETE TO anon, authenticated
  USING ((bucket_id IS DISTINCT FROM 'chat-imagini'::text) OR public.fn_chat_imagine_permis(name, owner_id, 'delete'));

-- bucket-ul: limita si tipurile (CAS pe starea de azi: privat, fara limite)
DO $bucket$
DECLARE n integer;
BEGIN
  UPDATE storage.buckets b SET file_size_limit = 8388608,
         allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/avif']::text[]
   WHERE b.id = 'chat-imagini' AND b.public IS FALSE AND b.file_size_limit IS NULL AND b.allowed_mime_types IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN
    RAISE EXCEPTION '20270312a: bucket-ul chat-imagini nu e in starea de azi (privat, fara limite)';
  END IF;
END $bucket$;

-- --- 8. Drepturile functiilor (Supabase da implicit EXECUTE la anon / authenticated / service_role: se retrag explicit) -----------------------
REVOKE ALL ON FUNCTION public.fn_chat_creeaza(text, text, text, uuid[]), public.fn_chat_membru_nou_verifica(bigint, uuid),
  public.fn_chat_utilizator_activ(uuid), public.fn_chat_imagine_permis(text, text, text), public.trg_chat_members_garda(),
  public.trg_chat_messages_garda()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_chat_creeaza(text, text, text, uuid[]), public.fn_chat_membru_nou_verifica(bigint, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_chat_imagine_permis(text, text, text) TO anon, authenticated;

-- --- 9. Postconditii + amprenta pentru revenire + stampilele Izometrie --------------------------------------------------------------------
DO $post$
DECLARE
  v jsonb; s text; v_acl text[]; v_dupa text;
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
  v := pg_temp.chat_web_piese();
  FOR s IN SELECT jsonb_object_keys(c_dupa) ORDER BY 1 LOOP
    IF (v ->> s) IS DISTINCT FROM (c_dupa ->> s) THEN
      RAISE EXCEPTION '20270312a post: % nu are forma declarata. Gasit: %', s, coalesce(v ->> s, 'NULL');
    END IF;
  END LOOP;
  -- functiile de azi neatinse (toate in afara de fn_chat_mark_read): aceeasi definitie completa, octet cu octet
  IF ARRAY(SELECT x.s FROM unnest(pg_temp.chat_web_def()) AS x(s) WHERE x.s NOT LIKE 'fn_chat_mark_read(%')
     IS DISTINCT FROM ARRAY(SELECT x.s FROM unnest(pg_temp.chat_web_def_azi()) AS x(s) WHERE x.s NOT LIKE 'fn_chat_mark_read(%') THEN
    RAISE EXCEPTION '20270312a post: o functie de azi neatinsa are alta definitie: %', pg_temp.chat_web_def();
  END IF;
  -- datele: identice (nimic scris)
  IF pg_temp.chat_web_date() IS DISTINCT FROM current_setting('gazpet.chat_web_date', true) THEN
    RAISE EXCEPTION '20270312a post: datele chat-ului s-au schimbat';
  END IF;
  -- RLS activ pe cele 3 tabele + storage.objects
  IF (SELECT count(*) FROM pg_class c WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass,
        'storage.objects'::regclass) AND c.relrowsecurity) <> 4 THEN
    RAISE EXCEPTION '20270312a post: RLS-ul nu e activ pe toate tabelele chat-ului / storage.objects';
  END IF;
  -- drepturile functiilor noi: proprietar postgres + EXECUTE exact
  FOR s IN SELECT unnest(ARRAY['public.fn_chat_creeaza(text, text, text, uuid[])', 'public.fn_chat_membru_nou_verifica(bigint, uuid)',
                               'public.fn_chat_utilizator_activ(uuid)', 'public.fn_chat_imagine_permis(text, text, text)',
                               'public.trg_chat_members_garda()', 'public.trg_chat_messages_garda()']) LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
        FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       WHERE p.oid = to_regprocedure(s)) q;
    IF (SELECT pg_get_userbyid(p.proowner) FROM pg_proc p WHERE p.oid = to_regprocedure(s)) IS DISTINCT FROM 'postgres'
       OR v_acl IS DISTINCT FROM (CASE
            WHEN s IN ('public.fn_chat_creeaza(text, text, text, uuid[])', 'public.fn_chat_membru_nou_verifica(bigint, uuid)')
              THEN ARRAY['authenticated|EXECUTE', 'postgres|EXECUTE']
            WHEN s = 'public.fn_chat_imagine_permis(text, text, text)' THEN ARRAY['anon|EXECUTE', 'authenticated|EXECUTE', 'postgres|EXECUTE']
            ELSE ARRAY['postgres|EXECUTE'] END)::text[] THEN
      RAISE EXCEPTION '20270312a post: proprietarul / drepturile lui % nu sunt cele declarate (%)', s, v_acl;
    END IF;
  END LOOP;
  -- authenticated pe chat_messages: fara INSERT / UPDATE pe tabel; pe coloane exact cele declarate
  IF has_table_privilege('authenticated', 'public.chat_messages', 'INSERT') OR has_table_privilege('authenticated', 'public.chat_messages', 'UPDATE')
     OR (SELECT string_agg(a.attname || ':' || x.privilege_type, ',' ORDER BY a.attname, x.privilege_type) FROM pg_attribute a
           CROSS JOIN LATERAL aclexplode(a.attacl) x
          WHERE a.attrelid = 'public.chat_messages'::regclass AND a.attacl IS NOT NULL AND x.grantee = 'authenticated'::regrole)
        IS DISTINCT FROM 'chat_id:INSERT,client_id:INSERT,content:INSERT,content:UPDATE,deleted:UPDATE,edited_at:UPDATE,imagine_path:INSERT,reply_to_id:INSERT,sender_id:INSERT'
     OR EXISTS (SELECT 1 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) x
                 WHERE a.attrelid = 'public.chat_messages'::regclass AND a.attacl IS NOT NULL AND x.grantee <> 'authenticated'::regrole) THEN
    RAISE EXCEPTION '20270312a post: drepturile pe coloane ale chat_messages nu sunt cele declarate';
  END IF;
  -- amprenta pentru revenire (inainte / dupa), in comentariul functiei de creare
  v_dupa := pg_temp.chat_web_amprenta();
  EXECUTE format('COMMENT ON FUNCTION public.fn_chat_creeaza(text, text, text, uuid[]) IS %L',
    'chat_web_20270312a amprenta_inainte=' || current_setting('gazpet.chat_web_inainte', true) || ' amprenta_dupa=' || v_dupa);
  PERFORM set_config('gazpet.chat_web_date', '', true);
  PERFORM set_config('gazpet.chat_web_inainte', '', true);
  -- stampilele Izometrie CALCULATE (docs/izometrie/PORTI_REGULA.md), apoi POST
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270312a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
END $post$;
DROP FUNCTION pg_temp.chat_web_amprenta();
DROP FUNCTION pg_temp.chat_web_piese();
DROP FUNCTION pg_temp.chat_web_date();
DROP FUNCTION pg_temp.chat_web_def();
DROP FUNCTION pg_temp.chat_web_def_azi();
