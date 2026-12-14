-- Schema FALSĂ, minimă, pentru proba locală a migrării 20270212a (scripts/pglite/test_ctc_ndt_incarcare_local.mjs). NU e pentru producție.
-- Se pune PESTE supabase/tests/20261222b_ctc_autorizatii_schelet.sql + supabase/tests/20270111a_ctc_autorizatii_ndt_schelet.sql, înaintea
-- migrărilor REALE 20260924, 20261222b și 20270111a (fn_ctc_drept din 20270122a o creează proba, VERBATIM din fișierul migrării).
-- 1. ofertare_parteneri aliniat la producție (dumpul clonei 176, claude-tasks/clona_wsl/refacere_176/schema.sql): created_at, CHECK-ul
--    tip_relatie (fără 'laborator'), indexul unic pe numele normalizat. Scheletul 20270111a a fost scris înainte, cu mai puține coloane.
-- 2. storage.objects (forma din bootstrap_176) — obiectele urcate de edge; drepturile ca în Supabase (postgres citește).
ALTER TABLE public.ofertare_parteneri ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
  ADD CONSTRAINT ofertare_parteneri_tip_relatie_check CHECK ((tip_relatie = ANY (ARRAY['subcontractant'::text, 'furnizor_servicii'::text, 'asociat'::text, 'tert_sustinator'::text])));
CREATE UNIQUE INDEX uq_ofertare_parteneri_nume ON public.ofertare_parteneri USING btree (lower(btrim(nume)));
CREATE SCHEMA storage;
CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, owner uuid, owner_id text, metadata jsonb,
  path_tokens text[], created_at timestamptz DEFAULT now(), updated_at timestamptz, last_accessed_at timestamptz, version text);
CREATE UNIQUE INDEX objects_bucket_name ON storage.objects (bucket_id, name);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
GRANT ALL ON storage.objects TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;
-- bucket-ul ofertare: doar Ofertarea (aceeași poartă ca tabelele Ofertării); CTC nu are nicio politică aici
CREATE POLICY ofertare_storage ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'ofertare' AND public.fn_are_acces_ofertare()) WITH CHECK (bucket_id = 'ofertare' AND public.fn_are_acces_ofertare());
