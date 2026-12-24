-- Schelet de proba pentru 20270312a (Chat Web Gazpet, baza de date) - NU se aplica pe nicio baza reala.
-- Se pune peste baza PGlite din supabase/tests/pglite/20270312a_chat_web_local.mjs (postgres NOSUPERUSER + BYPASSRLS, rolurile API, auth.uid() din claim-ul
-- sub, drepturile implicite Supabase). Reproduce structura REALA a chat-ului din productie, asa cum a exportat-o coordonatoarea pe 24.12.2026
-- (coloane, constrangeri, indecsi, triggere, politici, drepturi pe tabele, v_chat_list, corpurile functiilor), fara date:
--   * auth.users (doar coloanele citite: id, email, deleted_at, banned_until) si public.profiles (id, email, name, role, is_owner);
--   * internal_chats / chat_members / chat_messages + secventele, triggerele tg_max_3_admins / tg_chat_touch_on_message, v_chat_list;
--   * functiile fn_is_app_owner / fn_is_chat_admin / fn_is_chat_member / fn_chat_mark_read / fn_chat_total_unread / fn_chat_touch_on_message /
--     fn_enforce_max_3_admins - corpurile VERBATIM din export (fara CR);
--   * politicile de azi pe cele 3 tabele si pe storage.objects (chat_imagini_read / chat_imagini_upload: doar autentificare);
--   * Storage in forma Supabase (forma din supabase/tests/20270307c_poze_upload_schelet.sql): storage.buckets, storage.objects (cu owner_id),
--     cheia (bucket_id, name), RLS activ pe ambele, clientii cu drepturi pe tabele (politicile decid), garda protect_delete; bucket-ul
--     chat-imagini privat, fara limite (ca azi) + un bucket al altui modul cu politica lui;
--   * portile Izometrie de PROBA (forma stub-urilor din 20270307c_poze_upload_schelet.sql), pentru ritualul din docs/izometrie/PORTI_REGULA.md.
-- Limite declarate: proprietarul tabelelor storage aici e postgres (pe Supabase: supabase_storage_admin); serviciul Storage (incarcarea prin
-- API, URL-urile semnate) nu exista aici: proba scrie obiectele direct, ca rolul authenticated (exact ce face API-ul cu JWT-ul clientului);
-- publicatia Realtime nu e reprodusa (migrarea nu o atinge).

-- --- auth + profiles ---------------------------------------------------------------------------------------------------------------------
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, deleted_at timestamptz, banned_until timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.profiles (id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, email text, name text, role text,
  is_owner boolean NOT NULL DEFAULT false);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY profiles_select_autentificat ON public.profiles FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);

-- --- functiile de azi (VERBATIM din export) ------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_is_app_owner(p_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id AND is_owner = true);
$function$;

-- --- tabelele chat-ului ------------------------------------------------------------------------------------------------------------------
CREATE SEQUENCE public.internal_chats_id_seq;
CREATE TABLE public.internal_chats (
  id bigint NOT NULL DEFAULT nextval('internal_chats_id_seq'::regclass),
  name text NOT NULL,
  description text,
  chat_type text NOT NULL DEFAULT 'group'::text,
  is_general boolean NOT NULL DEFAULT false,
  avatar_emoji text DEFAULT '💬'::text,
  created_by uuid,
  archived boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT internal_chats_pkey PRIMARY KEY (id),
  CONSTRAINT internal_chats_chat_type_check CHECK ((chat_type = ANY (ARRAY['group'::text, 'direct'::text]))),
  CONSTRAINT internal_chats_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL
);
ALTER SEQUENCE public.internal_chats_id_seq OWNED BY public.internal_chats.id;
CREATE INDEX idx_internal_chats_active ON public.internal_chats USING btree (archived, created_at DESC) WHERE (archived = false);

CREATE SEQUENCE public.chat_members_id_seq;
CREATE TABLE public.chat_members (
  id bigint NOT NULL DEFAULT nextval('chat_members_id_seq'::regclass),
  chat_id bigint NOT NULL,
  user_id uuid NOT NULL,
  member_role text NOT NULL DEFAULT 'member'::text,
  joined_at timestamp with time zone NOT NULL DEFAULT now(),
  last_read_at timestamp with time zone NOT NULL DEFAULT now(),
  muted boolean NOT NULL DEFAULT false,
  notifications_enabled boolean NOT NULL DEFAULT true,
  CONSTRAINT chat_members_pkey PRIMARY KEY (id),
  CONSTRAINT chat_members_chat_id_user_id_key UNIQUE (chat_id, user_id),
  CONSTRAINT chat_members_member_role_check CHECK ((member_role = ANY (ARRAY['admin'::text, 'member'::text]))),
  CONSTRAINT chat_members_chat_id_fkey FOREIGN KEY (chat_id) REFERENCES public.internal_chats(id) ON DELETE CASCADE,
  CONSTRAINT chat_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
ALTER SEQUENCE public.chat_members_id_seq OWNED BY public.chat_members.id;
CREATE INDEX idx_chat_members_user ON public.chat_members USING btree (user_id, chat_id);
CREATE INDEX idx_chat_members_chat_role ON public.chat_members USING btree (chat_id, member_role);

CREATE SEQUENCE public.chat_messages_id_seq;
CREATE TABLE public.chat_messages (
  id bigint NOT NULL DEFAULT nextval('chat_messages_id_seq'::regclass),
  chat_id bigint NOT NULL,
  sender_id uuid NOT NULL,
  content text NOT NULL,
  edited_at timestamp with time zone,
  deleted boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  imagine_path text,
  CONSTRAINT chat_messages_pkey PRIMARY KEY (id),
  CONSTRAINT chat_messages_content_check CHECK (((length(content) <= 4000) AND ((length(content) > 0) OR (imagine_path IS NOT NULL)))),
  CONSTRAINT chat_messages_chat_id_fkey FOREIGN KEY (chat_id) REFERENCES public.internal_chats(id) ON DELETE CASCADE,
  CONSTRAINT chat_messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
ALTER SEQUENCE public.chat_messages_id_seq OWNED BY public.chat_messages.id;
CREATE INDEX idx_chat_messages_chat_created ON public.chat_messages USING btree (chat_id, created_at DESC);
CREATE INDEX idx_chat_messages_sender ON public.chat_messages USING btree (sender_id);

CREATE OR REPLACE FUNCTION public.fn_chat_touch_on_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  UPDATE public.internal_chats SET updated_at = now() WHERE id = NEW.chat_id;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_enforce_max_3_admins()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_admin_count INT;
BEGIN
  IF NEW.member_role = 'admin' THEN
    SELECT COUNT(*) INTO v_admin_count
    FROM public.chat_members
    WHERE chat_id = NEW.chat_id
      AND member_role = 'admin'
      AND id <> COALESCE(NEW.id, -1);

    IF v_admin_count >= 3 THEN
      RAISE EXCEPTION 'Max 3 admini per chat. Chat % are deja 3 admini.', NEW.chat_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_chat_mark_read(p_chat_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  UPDATE public.chat_members 
  SET last_read_at = now()
  WHERE chat_id = p_chat_id AND user_id = auth.uid();
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_chat_total_unread()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE(SUM(
    (SELECT COUNT(*) FROM public.chat_messages m
     WHERE m.chat_id = cm.chat_id
       AND m.created_at > cm.last_read_at
       AND m.sender_id <> auth.uid()
       AND m.deleted = false)
  ), 0)::INT
  FROM public.chat_members cm
  INNER JOIN public.internal_chats c ON c.id = cm.chat_id AND c.archived = false
  WHERE cm.user_id = auth.uid() AND cm.muted = false;
$function$;

CREATE OR REPLACE FUNCTION public.fn_is_chat_admin(p_chat_id bigint, p_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.chat_members
    WHERE chat_id = p_chat_id AND user_id = p_user_id AND member_role = 'admin'
  );
$function$;

CREATE OR REPLACE FUNCTION public.fn_is_chat_member(p_chat_id bigint, p_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.chat_members
    WHERE chat_id = p_chat_id AND user_id = p_user_id
  );
$function$;

CREATE TRIGGER tg_max_3_admins BEFORE INSERT OR UPDATE ON public.chat_members FOR EACH ROW EXECUTE FUNCTION fn_enforce_max_3_admins();
CREATE TRIGGER tg_chat_touch_on_message AFTER INSERT ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION fn_chat_touch_on_message();

CREATE VIEW public.v_chat_list WITH (security_invoker = on) AS
 SELECT c.id,
    c.name,
    c.description,
    c.chat_type,
    c.is_general,
    c.avatar_emoji,
    c.created_at,
    c.updated_at,
    cm.member_role AS my_role,
    cm.last_read_at,
    cm.muted,
    cm.notifications_enabled,
    ( SELECT count(*) AS count
           FROM chat_messages m
          WHERE m.chat_id = c.id AND m.created_at > cm.last_read_at AND m.sender_id <> auth.uid() AND m.deleted = false) AS unread_count,
    ( SELECT "left"(m.content, 100) AS "left"
           FROM chat_messages m
          WHERE m.chat_id = c.id AND m.deleted = false
          ORDER BY m.created_at DESC
         LIMIT 1) AS last_message,
    ( SELECT m.created_at
           FROM chat_messages m
          WHERE m.chat_id = c.id AND m.deleted = false
          ORDER BY m.created_at DESC
         LIMIT 1) AS last_message_at,
    ( SELECT count(*) AS count
           FROM chat_members
          WHERE chat_members.chat_id = c.id) AS total_members
   FROM internal_chats c
     JOIN chat_members cm ON cm.chat_id = c.id AND cm.user_id = auth.uid()
  WHERE c.archived = false
  ORDER BY c.updated_at DESC;

-- drepturile de azi pe tabele / vedere (exportul: anon + authenticated fara TRUNCATE, service_role tot)
REVOKE ALL ON public.internal_chats, public.chat_members, public.chat_messages, public.v_chat_list FROM anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE, REFERENCES, TRIGGER ON public.internal_chats, public.chat_members, public.chat_messages, public.v_chat_list
  TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.internal_chats, public.chat_members, public.chat_messages,
  public.v_chat_list TO service_role;

ALTER TABLE public.internal_chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

-- politicile de azi (expresiile din export)
CREATE POLICY chat_members_delete_admin ON public.chat_members FOR DELETE TO authenticated
  USING (((user_id = auth.uid()) OR fn_is_chat_admin(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())));
CREATE POLICY chat_members_insert_admin ON public.chat_members FOR INSERT TO authenticated
  WITH CHECK ((fn_is_chat_admin(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid()) OR ((user_id = auth.uid()) AND (NOT (EXISTS ( SELECT 1
   FROM chat_members chat_members_1
  WHERE (chat_members_1.chat_id = chat_members_1.chat_id)))))));
CREATE POLICY chat_members_select_if_member ON public.chat_members FOR SELECT TO authenticated
  USING ((fn_is_chat_member(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())));
CREATE POLICY chat_members_update_own_or_admin ON public.chat_members FOR UPDATE TO authenticated
  USING (((user_id = auth.uid()) OR fn_is_chat_admin(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())));
CREATE POLICY chat_messages_delete_own_or_owner ON public.chat_messages FOR DELETE TO authenticated
  USING (((sender_id = auth.uid()) OR fn_is_app_owner(auth.uid())));
CREATE POLICY chat_messages_insert_member ON public.chat_messages FOR INSERT TO authenticated
  WITH CHECK (((sender_id = auth.uid()) AND fn_is_chat_member(chat_id, auth.uid())));
CREATE POLICY chat_messages_select_member ON public.chat_messages FOR SELECT TO authenticated
  USING ((fn_is_chat_member(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())));
CREATE POLICY chat_messages_update_own ON public.chat_messages FOR UPDATE TO authenticated
  USING (((sender_id = auth.uid()) OR fn_is_app_owner(auth.uid())));
CREATE POLICY chats_delete_owner ON public.internal_chats FOR DELETE TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.is_owner = true)))));
CREATE POLICY chats_insert_authenticated ON public.internal_chats FOR INSERT TO authenticated
  WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY chats_select_member ON public.internal_chats FOR SELECT TO authenticated
  USING ((fn_is_chat_member(id, auth.uid()) OR fn_is_app_owner(auth.uid())));
CREATE POLICY chats_update_admin_or_owner ON public.internal_chats FOR UPDATE TO authenticated
  USING ((fn_is_chat_admin(id, auth.uid()) OR fn_is_app_owner(auth.uid())));

-- --- Storage (forma Supabase) --------------------------------------------------------------------------------------------------------------
CREATE SCHEMA storage;
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text NOT NULL, owner uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
  public boolean DEFAULT false, avif_autodetection boolean DEFAULT false, file_size_limit bigint, allowed_mime_types text[], owner_id text);
CREATE UNIQUE INDEX bname ON storage.buckets (name);
CREATE TABLE storage.objects (id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY, bucket_id text, name text, owner uuid, owner_id text,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), last_accessed_at timestamptz DEFAULT now(), metadata jsonb,
  version text, user_metadata jsonb);
ALTER TABLE storage.objects ADD CONSTRAINT "objects_bucketId_fkey" FOREIGN KEY (bucket_id) REFERENCES storage.buckets(id);
CREATE UNIQUE INDEX bucketid_objname ON storage.objects (bucket_id, name);
ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
GRANT ALL ON storage.buckets, storage.objects TO anon, authenticated, service_role;
INSERT INTO storage.buckets (id, name, public) VALUES ('chat-imagini', 'chat-imagini', false), ('alt-bucket', 'alt-bucket', false);
CREATE FUNCTION storage.protect_delete() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
 IF COALESCE(current_setting('storage.allow_delete_query', true), 'false') != 'true' THEN
  RAISE EXCEPTION 'Direct deletion from storage tables is not allowed. Use the Storage API instead.' USING ERRCODE = '42501';
 END IF;
 RETURN OLD;
END $f$;
CREATE TRIGGER protect_buckets_delete BEFORE DELETE ON storage.buckets FOR EACH STATEMENT EXECUTE FUNCTION storage.protect_delete();
CREATE TRIGGER protect_objects_delete BEFORE DELETE ON storage.objects FOR EACH STATEMENT EXECUTE FUNCTION storage.protect_delete();
-- politicile de azi ale chat-ului (exportul) + politica unui alt modul, pe bucket-ul lui
CREATE POLICY chat_imagini_read ON storage.objects FOR SELECT TO authenticated
  USING (((bucket_id = 'chat-imagini'::text) AND (auth.uid() IS NOT NULL)));
CREATE POLICY chat_imagini_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (((bucket_id = 'chat-imagini'::text) AND (auth.uid() IS NOT NULL)));
CREATE POLICY alt_modul_obiecte ON storage.objects FOR ALL TO authenticated
  USING ((bucket_id = 'alt-bucket'::text)) WITH CHECK ((bucket_id = 'alt-bucket'::text));
CREATE POLICY buckets_citire ON storage.buckets FOR SELECT TO authenticated USING (true);

-- --- STUB-urile portilor Izometrie (forma celor din 20270307c_poze_upload_schelet.sql) -----------------------------------------------------
CREATE FUNCTION public.fn_izo_porti_definitii() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT md5(coalesce((SELECT string_agg(p.polname, ',' ORDER BY p.polname) FROM pg_policy p WHERE p.polname LIKE 'izo\_%'), ''))
$f$;
CREATE FUNCTION public.fn_izo_porti_e3_definitii() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT md5(concat_ws('|', (SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'izo\_documente%'),
    (SELECT string_agg(format('%s:%s:%s:%s', n.nspname, c.relname, c.relrowsecurity, coalesce(c.relacl::text, '')), ',' ORDER BY c.relname)
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE (n.nspname, c.relname) IN (('storage', 'objects'), ('storage', 'buckets'))),
    (SELECT string_agg(p.polname || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''), ',' ORDER BY p.polname)
       FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass)))
$f$;
CREATE FUNCTION public.fn_izo_porti_e3b_definitii() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT md5(coalesce((SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'izo\_corectii%'), ''))
$f$;
CREATE FUNCTION public.fn_izo_porti_e4_definitii() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT md5(coalesce((SELECT string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY i.indexrelid::regclass::text) FROM pg_index i WHERE i.indrelid = 'public.profiles'::regclass), ''))
$f$;
CREATE FUNCTION public.fn_izo_porti_e4b_definitii() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT md5(coalesce((SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'executie\_%'), ''))
$f$;
CREATE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v text[] := '{}'; r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('fn_izo_porti_definitii', 'porti'), ('fn_izo_porti_e3_definitii', 'porti_e3'), ('fn_izo_porti_e3b_definitii', 'porti_e3b'),
                                 ('fn_izo_porti_e4_definitii', 'porti_e4'), ('fn_izo_porti_e4b_definitii', 'porti_e4b')) x(f, p) LOOP
    IF obj_description(to_regprocedure('public.' || r.f || '()'), 'pg_proc') IS DISTINCT FROM r.p || '=' || (SELECT CASE r.f
         WHEN 'fn_izo_porti_definitii' THEN public.fn_izo_porti_definitii() WHEN 'fn_izo_porti_e3_definitii' THEN public.fn_izo_porti_e3_definitii()
         WHEN 'fn_izo_porti_e3b_definitii' THEN public.fn_izo_porti_e3b_definitii() WHEN 'fn_izo_porti_e4_definitii' THEN public.fn_izo_porti_e4_definitii()
         ELSE public.fn_izo_porti_e4b_definitii() END) THEN
      v := array_append(v, r.f || ' definitii diferite');
    END IF;
  END LOOP;
  RETURN v;
END $f$;
REVOKE ALL ON FUNCTION public.fn_izo_porti_definitii(), public.fn_izo_porti_e3_definitii(), public.fn_izo_porti_e3b_definitii(), public.fn_izo_porti_e4_definitii(),
  public.fn_izo_porti_e4b_definitii(), public.fn_izo_porti_lipsa() FROM PUBLIC, anon, authenticated, service_role;
DO $stampile$
BEGIN
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
END $stampile$;
