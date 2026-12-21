-- Schelet de proba pentru 20270307c (pozele prin functia edge poze-upload) - NU se aplica pe nicio baza reala.
-- Se pune peste baza Probe (scripts/pglite/probe_teren_opt_in_baza.mjs) DUPA 20270307b aplicata prin runner. Completeaza ce citeste / atinge
-- migrarea si nu exista in scheletele de dinainte:
--   * Storage in forma Supabase (forma din supabase/tests/20270114a_izometrie_buletine_ndt_schelet.sql): storage.buckets, coloanele lui
--     storage.objects (created_at, metadata ...), cheia (bucket_id, name), RLS activ pe ambele, clientii (anon / authenticated / service_role) cu
--     ALL + USAGE pe schema (politicile decid), garda protect_delete; teren NU primeste nimic pe storage (ca pe productie);
--   * o politica PERMISIVA larga pe storage.objects pentru authenticated (cazul cel mai rau: o politica a altui modul care ar deschide orice
--     bucket) - proba arata ca politicile restrictive ale migrarii inchid totusi bucket-urile noi; bucket-ul existent probe-citiri;
--   * portile Izometrie de PROBA (forma stub-urilor din supabase/tests/20270105a_executie_rest_decontat_schelet.sql: fn_izo_porti_lipsa + cele 5
--     definitii, cu stampilele verzi), pentru ritualul din docs/izometrie/PORTI_REGULA.md.
-- Limite declarate: proprietarul tabelelor storage aici e postgres (pe Supabase: supabase_storage_admin); serviciul Storage (URL-urile semnate,
-- metadata pusa la incarcare) nu exista aici: proba scrie obiectele direct, cu metadata in forma Storage ({size, mimetype}).
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text NOT NULL, owner uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
  public boolean DEFAULT false, avif_autodetection boolean DEFAULT false, file_size_limit bigint, allowed_mime_types text[], owner_id text);
CREATE UNIQUE INDEX bname ON storage.buckets (name);
INSERT INTO storage.buckets (id, name, public) VALUES ('probe-citiri', 'probe-citiri', false), ('alt-bucket', 'alt-bucket', false);
ALTER TABLE storage.objects ADD COLUMN owner uuid, ADD COLUMN created_at timestamptz DEFAULT now(), ADD COLUMN updated_at timestamptz DEFAULT now(),
  ADD COLUMN last_accessed_at timestamptz DEFAULT now(), ADD COLUMN metadata jsonb, ADD COLUMN version text, ADD COLUMN user_metadata jsonb;
ALTER TABLE storage.objects ADD CONSTRAINT "objects_bucketId_fkey" FOREIGN KEY (bucket_id) REFERENCES storage.buckets(id);
CREATE UNIQUE INDEX bucketid_objname ON storage.objects (bucket_id, name);
ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
GRANT ALL ON storage.buckets, storage.objects TO anon, authenticated, service_role;
CREATE POLICY proba_larg_obiecte ON storage.objects FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY proba_larg_bucketuri ON storage.buckets FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE FUNCTION storage.protect_delete() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
 IF COALESCE(current_setting('storage.allow_delete_query', true), 'false') != 'true' THEN
  RAISE EXCEPTION 'Direct deletion from storage tables is not allowed. Use the Storage API instead.' USING ERRCODE = '42501';
 END IF;
 RETURN OLD;
END $f$;
CREATE TRIGGER protect_buckets_delete BEFORE DELETE ON storage.buckets FOR EACH STATEMENT EXECUTE FUNCTION storage.protect_delete();
CREATE TRIGGER protect_objects_delete BEFORE DELETE ON storage.objects FOR EACH STATEMENT EXECUTE FUNCTION storage.protect_delete();

-- STUB-urile portilor Izometrie (forma celor din 20270105a; E3 citeste aici si politicile izo_doc_* de pe storage, ca poarta reala)
CREATE FUNCTION public.fn_izo_porti_definitii() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT md5(coalesce((SELECT string_agg(p.polname, ',' ORDER BY p.polname) FROM pg_policy p WHERE p.polname LIKE 'izo\_%'), ''))
$f$;
CREATE FUNCTION public.fn_izo_porti_e3_definitii() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT md5(concat_ws('|', (SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'izo\_documente%'),
    (SELECT string_agg(format('%s:%s:%s:%s', n.nspname, c.relname, c.relrowsecurity, coalesce(c.relacl::text, '')), ',' ORDER BY c.relname)
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE (n.nspname, c.relname) IN (('storage', 'objects'), ('storage', 'buckets')))))
$f$;
CREATE FUNCTION public.fn_izo_porti_e3b_definitii() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT md5(coalesce((SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'izo\_corectii%'), ''))
$f$;
CREATE FUNCTION public.fn_izo_porti_e4_definitii() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT md5(coalesce((SELECT string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY i.indexrelid::regclass::text) FROM pg_index i WHERE i.indrelid = 'public.profiles'::regclass), ''))
$f$;
CREATE FUNCTION public.fn_izo_porti_e4b_definitii() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT md5(coalesce((SELECT string_agg(format('%s:%s:%s:%s', c.relname, c.relowner, c.relrowsecurity, c.relacl), ',' ORDER BY c.relname)
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = ANY (ARRAY['executie_proiecte', 'executie_tronsoane']::text[])), ''))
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
  public.fn_izo_porti_e4b_definitii(), public.fn_izo_porti_lipsa() FROM PUBLIC, anon, authenticated, service_role, teren;
DO $stampile$
BEGIN
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
END $stampile$;
