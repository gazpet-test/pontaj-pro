-- Schelet PGlite pentru proba locală a 20270308c (scripts/pglite/test_hr_semnaturi_invitatii_local.mjs). NU se rulează pe nicio bază reală.
-- Supabase fals: rolurile anon / authenticated / service_role (BYPASSRLS), auth.uid() din request.jwt.claim.sub (ca Supabase), drepturile implicite
--   ALL pentru cele trei roluri pe obiectele noi din public (ca ALTER DEFAULT PRIVILEGES din Supabase: migrarea trebuie să le retragă singură).
-- Tabelele: copiate din migrările care le-au creat (20261130a / b / 20261220a pentru sms_*, 20270223a / 20270224a pentru instruiri_*), cu coloanele
--   folosite. Funcțiile reale (fn_sms_* / fn_instruiri_*) le extrage harness-ul din migrări, VERBATIM. Simplificări declarate:
--   * triggerul sms_loturi (fn_sms_loturi_reguli) e redus la ce scrie la INSERT (creat_de / creat_nivel / versiune din auth.uid()); restul regulilor
--     de stare ale modulului SMS nu sunt aici (le verifică dry-run-ul pe clonă, cu triggerele reale);
--   * rezervarea (fn_sms_rezerva) se simulează ca postgres: lot in_trimitere, mesaj necunoscut + furnizor + rezervat_la.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid
$$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;

CREATE TABLE public.employees (id integer PRIMARY KEY, name text NOT NULL, department text, active boolean DEFAULT true, telefon text);
CREATE TABLE public.profiles (id uuid PRIMARY KEY REFERENCES auth.users(id), is_owner boolean DEFAULT false, can_access_personal_data boolean DEFAULT false,
  role text, employee_id integer REFERENCES public.employees(id));
CREATE TABLE public.user_module_access (profile_id uuid NOT NULL REFERENCES public.profiles(id), module text NOT NULL,
  access_level text NOT NULL CHECK (access_level IN ('admin', 'editor', 'viewer')), PRIMARY KEY (profile_id, module));
CREATE TABLE public.hr_semnaturi_electronice (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, employee_id integer NOT NULL REFERENCES public.employees(id),
  fisier_path text NOT NULL, fisier_nume text, fisier_size_bytes integer, fisier_mime text, width_px integer, height_px integer, activ boolean NOT NULL DEFAULT true,
  observatii text, uploadat_de uuid, modificat_la timestamptz, deleted_at timestamptz);
-- dreptul pe proiect din Execuție (folosit de fn_instruiri_poate_semnatura): conturile probei sunt owner / HR, deci ramura pe proiect nu dă nimic
CREATE TABLE public.instruiri_prezenta (employee_id integer, data date, proiect_id bigint, prezent boolean);
CREATE FUNCTION public.fn_executie_acces_nerestrans() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.fn_executie_acces_proprii_scriere() RETURNS bigint[] LANGUAGE sql STABLE AS $$ SELECT '{}'::bigint[] $$;

-- SMS (20261130a + coloanele de nivel din 20261130b + destinatar 'serviciu' din 20261220a)
CREATE TABLE public.red_proiecte (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE public.red_uat (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), proiect_id uuid);
CREATE TABLE public.sms_setari (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  kill_switch boolean NOT NULL DEFAULT true,
  plafon_zi integer NOT NULL DEFAULT 200,
  plafon_luna integer NOT NULL DEFAULT 1500,
  redari_autorizat boolean NOT NULL DEFAULT false,
  versiune integer NOT NULL DEFAULT 1
);
INSERT INTO public.sms_setari (id) VALUES (true);
CREATE TABLE public.sms_loturi (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  categorie text NOT NULL CHECK (categorie IN ('intern', 'redari')),
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 160),
  stare text NOT NULL DEFAULT 'draft' CHECK (stare IN ('draft', 'aprobat', 'in_trimitere', 'coada_golita', 'anulat')),
  proiect_id uuid REFERENCES public.red_proiecte(id),
  uat_id uuid REFERENCES public.red_uat(id),
  filtru jsonb NOT NULL DEFAULT '{}'::jsonb,
  nr_destinatari integer NOT NULL CHECK (nr_destinatari BETWEEN 1 AND 5000),
  segmente integer NOT NULL DEFAULT 1 CHECK (segmente = 1),
  cost_estimat_eur numeric(10,3) NOT NULL CHECK (cost_estimat_eur >= 0),
  excluse_optout integer NOT NULL DEFAULT 0 CHECK (excluse_optout >= 0),
  excluse_fara_mobil integer NOT NULL DEFAULT 0 CHECK (excluse_fara_mobil >= 0),
  creat_de uuid,
  creat_la timestamptz NOT NULL DEFAULT now(),
  aprobat_de uuid,
  aprobat_la timestamptz,
  coada_golita_la timestamptz,
  versiune integer NOT NULL DEFAULT 1,
  creat_nivel text CHECK (creat_nivel IN ('owner', 'utilizator', 'test')),
  aprobat_nivel text CHECK (aprobat_nivel IN ('owner', 'utilizator', 'test')),
  CONSTRAINT sms_loturi_proiect CHECK ((categorie = 'redari') = (proiect_id IS NOT NULL) AND (uat_id IS NULL OR categorie = 'redari'))
);
CREATE TABLE public.sms_mesaje (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lot_id uuid NOT NULL REFERENCES public.sms_loturi(id),
  telefon text NOT NULL CHECK (telefon ~ '^[+]407[0-9]{8}$'),
  destinatar_tip text NOT NULL CONSTRAINT sms_mesaje_destinatar_tip_check CHECK (destinatar_tip IN ('angajat', 'detinator', 'serviciu')),
  destinatar_id text NOT NULL CHECK (length(destinatar_id) BETWEEN 1 AND 64),
  stare text NOT NULL DEFAULT 'in_coada' CHECK (stare IN ('in_coada', 'trimis', 'livrat', 'esuat', 'necunoscut', 'anulat')),
  segmente integer NOT NULL DEFAULT 1 CHECK (segmente BETWEEN 1 AND 4),
  furnizor text CHECK (furnizor IS NULL OR furnizor IN ('smslink', 'simulator')),
  furnizor_id text CHECK (furnizor_id IS NULL OR furnizor_id ~ '^[A-Za-z0-9._:-]{1,64}$'),
  cod_eroare text CHECK (cod_eroare IS NULL OR cod_eroare ~ '^[a-z0-9_]{1,40}$'),
  rezervat_la timestamptz,
  trimis_la timestamptz,
  livrat_la timestamptz,
  creat_la timestamptz NOT NULL DEFAULT now(),
  actualizat_la timestamptz NOT NULL DEFAULT now(),
  versiune integer NOT NULL DEFAULT 1,
  CONSTRAINT sms_mesaje_lot_telefon UNIQUE (lot_id, telefon)
);
CREATE TABLE public.sms_optout (telefon text PRIMARY KEY CHECK (telefon ~ '^[+]407[0-9]{8}$'), activ boolean NOT NULL DEFAULT true, motiv text);
CREATE TABLE public.sms_numere_serviciu (id integer PRIMARY KEY, denumire text NOT NULL, telefon text NOT NULL, activ boolean NOT NULL DEFAULT true);
ALTER TABLE public.sms_setari ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_loturi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_mesaje ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_optout ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sms_setari, public.sms_loturi, public.sms_mesaje, public.sms_optout, public.sms_numere_serviciu FROM PUBLIC, anon, authenticated, service_role;

-- instruiri: invitațiile EXACT ca în 20270223a (tabel, RLS, politici, drepturi)
CREATE TABLE public.instruiri_semnatura_invitatii (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  employee_id integer NOT NULL REFERENCES public.employees(id),
  token_hash text NOT NULL,
  canal text NOT NULL DEFAULT 'telefon',
  creat_de uuid,
  creat_la timestamptz NOT NULL DEFAULT now(),
  expira_la timestamptz NOT NULL,
  folosit_la timestamptz,
  CONSTRAINT instruiri_sem_inv_token_uk UNIQUE (token_hash),
  CONSTRAINT instruiri_sem_inv_canal_ck CHECK (canal IN ('telefon', 'tableta')),
  CONSTRAINT instruiri_sem_inv_hash_ck CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT instruiri_sem_inv_expirare_ck CHECK (expira_la > creat_la AND expira_la <= creat_la + interval '7 days')
);
CREATE INDEX instruiri_sem_inv_om_ix ON public.instruiri_semnatura_invitatii (employee_id);
ALTER TABLE public.instruiri_semnatura_invitatii ENABLE ROW LEVEL SECURITY;
CREATE POLICY instruiri_sem_inv_sel ON public.instruiri_semnatura_invitatii FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND (p.is_owner OR p.can_access_personal_data OR p.role = ANY (ARRAY['superadmin', 'manager_santier']))));
CREATE POLICY instruiri_sem_inv_ins ON public.instruiri_semnatura_invitatii FOR INSERT TO authenticated
  WITH CHECK (creat_de = auth.uid() AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND (p.is_owner OR p.can_access_personal_data OR p.role = ANY (ARRAY['superadmin', 'manager_santier']))));
REVOKE ALL ON public.instruiri_semnatura_invitatii FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT (employee_id, token_hash, canal, creat_de, expira_la) ON public.instruiri_semnatura_invitatii TO authenticated;
GRANT ALL ON public.instruiri_semnatura_invitatii TO service_role;
GRANT SELECT ON public.profiles TO authenticated;

-- semnăturile venite prin link: EXACT ca în 20270224a
CREATE TABLE public.instruiri_semnatura_asteptare (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  employee_id integer NOT NULL REFERENCES public.employees(id),
  invitatie_id bigint NOT NULL UNIQUE REFERENCES public.instruiri_semnatura_invitatii(id),
  fisier_path text NOT NULL,
  fisier_size_bytes integer NOT NULL,
  width_px integer NOT NULL,
  height_px integer NOT NULL,
  stare text NOT NULL DEFAULT 'asteptare',
  creat_la timestamptz NOT NULL DEFAULT now(),
  decis_de uuid,
  decis_la timestamptz,
  CONSTRAINT instruiri_sem_ast_stare_ck CHECK (stare IN ('asteptare', 'confirmata', 'respinsa', 'inlocuita')),
  CONSTRAINT instruiri_sem_ast_cale_ck CHECK (fisier_path ~ ('^' || employee_id::text || '/[0-9]{4}-[0-9]{2}-[0-9]{2}_[a-f0-9]{8,32}[.]png$')),
  CONSTRAINT instruiri_sem_ast_dim_ck CHECK (fisier_size_bytes BETWEEN 100 AND 307200 AND width_px BETWEEN 200 AND 2000 AND height_px BETWEEN 60 AND 800),
  CONSTRAINT instruiri_sem_ast_decizie_ck CHECK ((stare = 'asteptare') = (decis_la IS NULL))
);
CREATE UNIQUE INDEX instruiri_sem_ast_una_uk ON public.instruiri_semnatura_asteptare (employee_id) WHERE stare = 'asteptare';
ALTER TABLE public.instruiri_semnatura_asteptare ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.instruiri_semnatura_asteptare FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.instruiri_semnatura_asteptare TO service_role;
