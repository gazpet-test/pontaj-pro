-- Schelet de proba pentru 20270315a (Marketing: drepturi + postari libere + clip) - NU se aplica pe nicio baza reala.
-- Se pune peste baza PGlite din supabase/tests/pglite/20270312a_chat_web_baza.mjs (postgres NOSUPERUSER + BYPASSRLS, rolurile API, auth.uid()
-- din claim-ul sub, drepturile implicite Supabase). Reproduce forma REALA din exportul productiei (pg_dump al clonei, 13.11.2026):
--   * marketing_postari / marketing_santiere / marketing_aprobatori: coloane, implicite, CHECK etapa, chei, FK-uri, RLS, cele 8 politici
--     "auth.uid() IS NOT NULL" (pentru PUBLIC), drepturile (anon + authenticated: SELECT, INSERT, UPDATE, DELETE, REFERENCES, TRIGGER;
--     service_role ALL; secventa: ALL pentru toti);
--   * user_module_access (coloanele, CHECK nivel, UNIQUE (profile_id, module)), profiles.is_owner, sites (doar id + name);
--   * Storage in forma Supabase si stub-urile portilor Izometrie (aceeasi forma ca 20270312a_chat_web_schelet.sql).
-- Limite declarate: proprietarul tabelelor storage aici e postgres (pe Supabase: supabase_storage_admin); serviciul Storage (incarcarea prin
-- API, URL-urile semnate, limita globala de marime) nu exista aici: proba scrie obiectele direct, ca rolul clientului.

CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, created_at timestamptz DEFAULT now());
CREATE TABLE public.profiles (id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, email text, name text, role text DEFAULT 'manager' NOT NULL,
  is_owner boolean DEFAULT false);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY profiles_select_autentificat ON public.profiles FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE TABLE public.sites (id serial PRIMARY KEY, name text NOT NULL);
ALTER TABLE public.sites ENABLE ROW LEVEL SECURITY;
CREATE POLICY sites_citire ON public.sites FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE TABLE public.user_module_access (
  id serial NOT NULL PRIMARY KEY,
  profile_id uuid NOT NULL,
  module text NOT NULL,
  access_level text NOT NULL,
  granted_at timestamp with time zone DEFAULT now(),
  granted_by uuid,
  CONSTRAINT user_module_access_level_chk CHECK ((access_level = ANY (ARRAY['admin'::text, 'editor'::text, 'viewer'::text]))),
  CONSTRAINT user_module_access_profile_id_module_key UNIQUE (profile_id, module)
);
ALTER TABLE public.user_module_access ENABLE ROW LEVEL SECURITY;
CREATE POLICY uma_citire_proprie ON public.user_module_access FOR SELECT TO authenticated USING (profile_id = auth.uid());

-- --- Marketing (exportul) ---------------------------------------------------------------------------------------------------------------
CREATE TABLE public.marketing_aprobatori (
    profile_id uuid NOT NULL,
    adaugat_la timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.marketing_postari (
    id bigint NOT NULL,
    site_id integer,
    raport_ids bigint[] DEFAULT '{}'::bigint[] NOT NULL,
    poze text[] DEFAULT '{}'::text[] NOT NULL,
    text_postare text DEFAULT ''::text NOT NULL,
    canale text[] DEFAULT '{facebook}'::text[] NOT NULL,
    status text DEFAULT 'ciorna'::text NOT NULL,
    ai_generat boolean DEFAULT false NOT NULL,
    creat_de uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    aprobat_de uuid,
    aprobat_la timestamp with time zone,
    publicat_de uuid,
    publicat_la timestamp with time zone,
    fb_post_id text,
    fb_permalink text,
    fb_photo_ids text[],
    ig_media_id text,
    eroare text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    text_distribuire text,
    programat_la timestamp with time zone,
    programat_de uuid,
    fb_reach integer,
    fb_impresii integer,
    fb_reactii integer,
    fb_comentarii integer,
    fb_distribuiri integer,
    fb_stats_la timestamp with time zone,
    etapa text DEFAULT 'executie'::text NOT NULL,
    CONSTRAINT marketing_postari_etapa_check CHECK ((etapa = ANY (ARRAY['start'::text, 'executie'::text, 'probe'::text, 'final'::text, 'ofertare'::text])))
);
CREATE SEQUENCE public.marketing_postari_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;
ALTER SEQUENCE public.marketing_postari_id_seq OWNED BY public.marketing_postari.id;
CREATE TABLE public.marketing_santiere (
    site_id integer NOT NULL,
    postabil boolean DEFAULT false NOT NULL,
    descriere_publica text,
    hashtaguri text,
    restrictii text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    etape_lucrare text
);
ALTER TABLE ONLY public.marketing_postari ALTER COLUMN id SET DEFAULT nextval('public.marketing_postari_id_seq'::regclass);
ALTER TABLE ONLY public.marketing_aprobatori ADD CONSTRAINT marketing_aprobatori_pkey PRIMARY KEY (profile_id);
ALTER TABLE ONLY public.marketing_postari ADD CONSTRAINT marketing_postari_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.marketing_santiere ADD CONSTRAINT marketing_santiere_pkey PRIMARY KEY (site_id);
CREATE INDEX marketing_postari_status_idx ON public.marketing_postari USING btree (status, created_at DESC);
ALTER TABLE ONLY public.marketing_aprobatori ADD CONSTRAINT marketing_aprobatori_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.marketing_postari ADD CONSTRAINT marketing_postari_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
ALTER TABLE ONLY public.marketing_santiere ADD CONSTRAINT marketing_santiere_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id) ON DELETE CASCADE;
ALTER TABLE public.marketing_aprobatori ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_postari ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_santiere ENABLE ROW LEVEL SECURITY;
CREATE POLICY mk_apr_sel ON public.marketing_aprobatori FOR SELECT USING ((auth.uid() IS NOT NULL));
CREATE POLICY mk_post_del ON public.marketing_postari FOR DELETE USING ((auth.uid() IS NOT NULL));
CREATE POLICY mk_post_ins ON public.marketing_postari FOR INSERT WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY mk_post_sel ON public.marketing_postari FOR SELECT USING ((auth.uid() IS NOT NULL));
CREATE POLICY mk_post_upd ON public.marketing_postari FOR UPDATE USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY mk_sant_ins ON public.marketing_santiere FOR INSERT WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY mk_sant_sel ON public.marketing_santiere FOR SELECT USING ((auth.uid() IS NOT NULL));
CREATE POLICY mk_sant_upd ON public.marketing_santiere FOR UPDATE USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
REVOKE ALL ON TABLE public.marketing_aprobatori, public.marketing_postari, public.marketing_santiere FROM anon, authenticated, service_role;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,UPDATE ON TABLE public.marketing_aprobatori, public.marketing_postari, public.marketing_santiere TO anon, authenticated;
GRANT ALL ON TABLE public.marketing_aprobatori, public.marketing_postari, public.marketing_santiere TO service_role;
REVOKE ALL ON SEQUENCE public.marketing_postari_id_seq FROM anon, authenticated, service_role;
GRANT ALL ON SEQUENCE public.marketing_postari_id_seq TO anon, authenticated, service_role;
REVOKE ALL ON TABLE public.profiles, public.sites, public.user_module_access FROM anon;
-- functiile vechi ale modulului (exportul): nu sunt atinse de migrare; secretele aici sunt valori de proba
CREATE FUNCTION public.marketing_cron_secret() RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$ SELECT 'secret-proba'::text $$;
REVOKE ALL ON FUNCTION public.marketing_cron_secret() FROM PUBLIC, anon, authenticated;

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
INSERT INTO storage.buckets (id, name, public) VALUES ('rapoarte-zilnice', 'rapoarte-zilnice', false), ('alt-bucket', 'alt-bucket', false);
CREATE FUNCTION storage.protect_delete() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
 IF COALESCE(current_setting('storage.allow_delete_query', true), 'false') != 'true' THEN
  RAISE EXCEPTION 'Direct deletion from storage tables is not allowed. Use the Storage API instead.' USING ERRCODE = '42501';
 END IF;
 RETURN OLD;
END $f$;
CREATE TRIGGER protect_buckets_delete BEFORE DELETE ON storage.buckets FOR EACH STATEMENT EXECUTE FUNCTION storage.protect_delete();
CREATE TRIGGER protect_objects_delete BEFORE DELETE ON storage.objects FOR EACH STATEMENT EXECUTE FUNCTION storage.protect_delete();
-- politicile de azi ale altor module: una larga (orice autentificat, orice bucket) - stratul RESTRICTIVE al migrarii trebuie sa o anuleze pe
-- marketing-media - si una pe bucket-ul ei
CREATE POLICY rapoarte_citire ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'rapoarte-zilnice'::text AND auth.uid() IS NOT NULL);
CREATE POLICY larga_autentificat ON storage.objects FOR ALL TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY alt_modul_obiecte ON storage.objects FOR ALL TO authenticated
  USING ((bucket_id = 'alt-bucket'::text)) WITH CHECK ((bucket_id = 'alt-bucket'::text));
CREATE POLICY buckets_citire ON storage.buckets FOR SELECT TO authenticated USING (true);

-- --- STUB-urile portilor Izometrie (forma din 20270312a_chat_web_schelet.sql) ------------------------------------------------------------------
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
