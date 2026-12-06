-- Schelet LOCAL (PGlite / PG de unică folosință) pentru 20270208a (Financiar: importul WinMentor Expert, v5.1 etapa 1a) și 20270208b (etapa 1b).
-- NU se rulează pe producție. Reproduce DOAR ce citesc / scriu cele două migrări, cu formele din dump-ul schemei clonei 176 (13.11.2026):
--   * rolurile Supabase (anon / authenticated INHERIT, service_role BYPASSRLS, authenticator), schema auth (uid / jwt / role) cu USAGE DOAR pentru
--     rolurile API (ca pe live: un rol nou NU are USAGE pe auth — de aceea migrarea citește apelantul printr-o funcție deținută de postgres);
--   * privilegiile implicite ale lui postgres în public (tabele / secvențe / funcții pentru anon, authenticated, service_role) — migrarea le REVOCĂ explicit;
--   * profiles, user_module_access (FK module → app_modules.key ON DELETE CASCADE), app_modules (rândurile financiar + financiar.garantii), executie_proiecte,
--     notifications (CHECK-ul modulului), settings, storage.buckets / objects, supabase_migrations.schema_migrations;
--   * contab_expert_importuri / contab_expert_linii / contab_santier_map EXACT ca în dump (coloane, tipuri, UNIQUE(luna), FK-uri, indexuri, politicile de
--     citire, politica ALL „scriere autentificati mapare”, RLS, drepturile anon / authenticated / service_role).
-- Datele sintetice (conturi, proiecte, mapări, importul legacy „iulie”) le pune proba: scripts/pglite/test_contab_expert_local.mjs.
DO $r$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN INHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN INHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN INHERIT BYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN CREATE ROLE authenticator NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN CREATE ROLE supabase_auth_admin NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_storage_admin') THEN CREATE ROLE supabase_storage_admin NOLOGIN; END IF;
END $r$;
GRANT anon, authenticated, service_role TO authenticator;
CREATE SCHEMA auth;
CREATE SCHEMA storage;
CREATE SCHEMA supabase_migrations;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $function$
  select coalesce(nullif(current_setting('request.jwt.claim', true), ''), nullif(current_setting('request.jwt.claims', true), ''))::jsonb
$function$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $function$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'))::text
$function$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $function$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$function$;
ALTER FUNCTION auth.uid() OWNER TO supabase_auth_admin;
ALTER FUNCTION auth.jwt() OWNER TO supabase_auth_admin;
ALTER FUNCTION auth.role() OWNER TO supabase_auth_admin;
CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY, statements text[], name text);

-- ---------------------------------------------------------------- contextul (coloanele din dump folosite de migrări / probe)
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY, email text, name text, role text NOT NULL DEFAULT 'manager', department text, created_at timestamptz DEFAULT now(),
  can_access_salarii boolean NOT NULL DEFAULT false, is_owner boolean NOT NULL DEFAULT false, can_access_personal_data boolean NOT NULL DEFAULT false,
  can_access_financiar boolean NOT NULL DEFAULT false);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY profiles_select_all_authenticated ON public.profiles FOR SELECT TO authenticated USING (true);
CREATE TABLE public.app_modules (
  key text PRIMARY KEY, parent_key text, name text NOT NULL, icon text, color text, description text, is_active boolean NOT NULL DEFAULT false,
  display_order integer, created_at timestamptz DEFAULT now(), show_on_homepage boolean NOT NULL DEFAULT true);
ALTER TABLE public.app_modules ENABLE ROW LEVEL SECURITY;
CREATE POLICY app_modules_select_authenticated ON public.app_modules FOR SELECT TO authenticated USING (true);
INSERT INTO public.app_modules (key, parent_key, name, icon, color, description, is_active, display_order, show_on_homepage)
VALUES ('financiar', NULL, 'Financiar', '💰', '#F0883E', 'Facturi · Cash flow · Bugete', true, 2, true),
       ('financiar.garantii', 'financiar', 'Financiar — Garanții', '🛡', NULL, 'Doar tab-urile GBE + Registru garanții', true, NULL, false);
CREATE TABLE public.user_module_access (
  id integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, profile_id uuid NOT NULL REFERENCES public.profiles(id), module text NOT NULL,
  access_level text NOT NULL CONSTRAINT user_module_access_level_chk CHECK (access_level IN ('admin', 'editor', 'viewer')),
  granted_at timestamptz DEFAULT now(), granted_by uuid REFERENCES public.profiles(id),
  CONSTRAINT user_module_access_profile_id_module_key UNIQUE (profile_id, module),
  CONSTRAINT user_module_access_module_fk FOREIGN KEY (module) REFERENCES public.app_modules(key) ON DELETE CASCADE);
ALTER TABLE public.user_module_access ENABLE ROW LEVEL SECURITY;
CREATE POLICY uma_select_own ON public.user_module_access FOR SELECT TO authenticated USING (profile_id = auth.uid());
CREATE TABLE public.executie_proiecte (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, nume text NOT NULL, beneficiar text, cod_intern text NOT NULL UNIQUE,
  activ boolean NOT NULL DEFAULT true, observatii text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  site_id integer, contract_id bigint);
ALTER TABLE public.executie_proiecte ENABLE ROW LEVEL SECURITY;
CREATE POLICY executie_proiecte_select ON public.executie_proiecte FOR SELECT TO authenticated USING (true);
CREATE TABLE public.notifications (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, profile_id uuid NOT NULL, type text NOT NULL, modul text DEFAULT 'general',
  title text NOT NULL, message text, link_to text, read_at timestamptz, action_taken boolean DEFAULT false, created_at timestamptz DEFAULT now(),
  CONSTRAINT notifications_modul_check CHECK (modul IN ('general', 'Logistică', 'Pontaj', 'Execuție', 'Financiar', 'Comercial', 'Administrativ', 'HR', 'Tichete', 'Rapoarte', 'Ședințe', 'Ofertare', 'Clădire')));
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY notifications_select_own ON public.notifications FOR SELECT TO authenticated USING (profile_id = auth.uid());
CREATE TABLE public.settings (key text PRIMARY KEY, value text NOT NULL, updated_at timestamptz DEFAULT now());
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text NOT NULL, public boolean DEFAULT false, file_size_limit bigint, allowed_mime_types text[],
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text REFERENCES storage.buckets(id), name text, owner uuid, owner_id text,
  metadata jsonb, created_at timestamptz DEFAULT now());
ALTER TABLE storage.objects OWNER TO supabase_storage_admin;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
-- ca pe live: schema storage e a lui supabase_storage_admin (verificările FK de pe storage.objects rulează ca proprietarul tabelului și au nevoie de USAGE)
ALTER SCHEMA storage OWNER TO supabase_storage_admin;
ALTER TABLE storage.buckets OWNER TO supabase_storage_admin;

-- ---------------------------------------------------------------- contab_* EXACT ca în dump (v12, 21.08.2026)
CREATE TABLE public.contab_expert_importuri (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  luna date NOT NULL,
  fisier_nume text,
  storage_path text,
  gmail_message_id text,
  nr_linii integer,
  total_venit numeric(14,2),
  total_cheltuiala numeric(14,2),
  importat_la timestamptz DEFAULT now(),
  importat_de uuid,
  CONSTRAINT contab_expert_importuri_luna_key UNIQUE (luna),
  CONSTRAINT contab_expert_importuri_importat_de_fkey FOREIGN KEY (importat_de) REFERENCES public.profiles(id));
CREATE TABLE public.contab_expert_linii (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  import_id bigint NOT NULL,
  nr_crt integer,
  document_nr text,
  document_data date,
  partener text,
  articol text,
  gestiune text,
  santier_text text,
  proiect_id bigint,
  venit numeric(14,2) DEFAULT 0,
  cheltuiala numeric(14,2) DEFAULT 0,
  cont text,
  tronson text,
  persoana_nume text,
  CONSTRAINT contab_expert_linii_import_id_fkey FOREIGN KEY (import_id) REFERENCES public.contab_expert_importuri(id) ON DELETE CASCADE,
  CONSTRAINT contab_expert_linii_proiect_id_fkey FOREIGN KEY (proiect_id) REFERENCES public.executie_proiecte(id));
CREATE INDEX contab_expert_linii_cont_idx ON public.contab_expert_linii USING btree (cont);
CREATE INDEX contab_expert_linii_import_id_idx ON public.contab_expert_linii USING btree (import_id);
CREATE INDEX contab_expert_linii_proiect_id_idx ON public.contab_expert_linii USING btree (proiect_id);
CREATE INDEX idx_contab_linii_persoana ON public.contab_expert_linii USING btree (persoana_nume);
CREATE TABLE public.contab_santier_map (
  santier_text text PRIMARY KEY,
  proiect_id bigint,
  observatii text,
  CONSTRAINT contab_santier_map_proiect_id_fkey FOREIGN KEY (proiect_id) REFERENCES public.executie_proiecte(id));
ALTER TABLE public.contab_expert_importuri ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contab_expert_linii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contab_santier_map ENABLE ROW LEVEL SECURITY;
CREATE POLICY "citire autentificati" ON public.contab_expert_importuri FOR SELECT TO authenticated USING ((auth.uid() IS NOT NULL));
CREATE POLICY "citire autentificati" ON public.contab_santier_map FOR SELECT TO authenticated USING ((auth.uid() IS NOT NULL));
CREATE POLICY "citire linii nesensibile" ON public.contab_expert_linii FOR SELECT TO authenticated USING ((persoana_nume IS NULL));
CREATE POLICY "citire linii salariale doar salarii" ON public.contab_expert_linii FOR SELECT TO authenticated USING (((persoana_nume IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM public.profiles p
  WHERE ((p.id = auth.uid()) AND ((p.is_owner = true) OR (p.can_access_salarii = true)))))));
CREATE POLICY "scriere autentificati mapare" ON public.contab_santier_map TO authenticated USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
-- drepturile de pe live (ACL-urile din dump): anon / authenticated arwdDxt pe tabele, service_role tot; secvențele identity: authenticated + service_role
REVOKE ALL ON TABLE public.contab_expert_importuri, public.contab_expert_linii, public.contab_santier_map FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, REFERENCES, DELETE, TRIGGER, UPDATE ON TABLE public.contab_expert_importuri, public.contab_expert_linii, public.contab_santier_map TO anon, authenticated;
GRANT ALL ON TABLE public.contab_expert_importuri, public.contab_expert_linii, public.contab_santier_map TO service_role;
REVOKE ALL ON SEQUENCE public.contab_expert_importuri_id_seq, public.contab_expert_linii_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON SEQUENCE public.contab_expert_importuri_id_seq, public.contab_expert_linii_id_seq TO authenticated, service_role;
-- STUB-urile porților Izometrie = blocul din scheletul 20270114a (VERBATIM)
-- PARITATE_PORTI_INCEPUT
CREATE FUNCTION public.fn_izo_porti_definitii() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT md5(coalesce((SELECT string_agg(p.polname, ',' ORDER BY p.polname) FROM pg_policy p WHERE p.polname LIKE 'izo\_%'), ''))
$f$;
CREATE FUNCTION public.fn_izo_porti_e3_definitii() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT md5(coalesce((SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'izo\_documente%'), ''))
$f$;
CREATE FUNCTION public.fn_izo_porti_e3b_definitii() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT md5(coalesce((SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'izo\_corectii%'), ''))
$f$;
CREATE FUNCTION public.fn_izo_porti_e4_definitii() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT md5(coalesce((SELECT string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY i.indexrelid::regclass::text) FROM pg_index i WHERE i.indrelid = 'public.profiles'::regclass), ''))
$f$;
CREATE FUNCTION public.fn_izo_porti_e4b_definitii() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT md5(concat_ws('|',
   (SELECT string_agg(format('%s:%s:%s:%s:%s:%s', p.oid::regprocedure, p.proowner, p.prosecdef, p.proconfig, p.proacl, md5(p.prosrc)), ',' ORDER BY p.oid::regprocedure::text)
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_izo\_%'),
   (SELECT string_agg(format('%s:%s:%s:%s:%s', c.relname, c.relowner, c.relrowsecurity, c.relacl, c.reloptions), ',' ORDER BY c.relname)
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = ANY (ARRAY['executie_proiecte', 'executie_tronsoane', 'logistica_depozite']::text[])),
   (SELECT string_agg(format('%s:%s:%s:%s:%s:%s', c.relname, a.attname, a.atttypid, a.attnotnull, a.attacl, pg_get_expr(d.adbin, d.adrelid)), ',' ORDER BY c.relname, a.attnum)
      FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
     WHERE c.relnamespace = 'public'::regnamespace AND c.relname = ANY (ARRAY['executie_proiecte', 'executie_tronsoane', 'logistica_depozite']::text[]) AND a.attnum > 0 AND NOT a.attisdropped),
   (SELECT string_agg(format('%s:%s:%s:%s:%s:%s:%s', c.relname, p.polname, p.polcmd, p.polpermissive, p.polroles, pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)), ',' ORDER BY c.relname, p.polname)
      FROM pg_class c JOIN pg_policy p ON p.polrelid = c.oid WHERE c.relnamespace = 'public'::regnamespace AND c.relname = ANY (ARRAY['executie_proiecte', 'executie_tronsoane', 'logistica_depozite']::text[]))))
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
-- PARITATE_PORTI_SFARSIT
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
