-- Schelet de proba pentru 20270305a (portal angajat F1a) - NU se aplica pe nicio baza reala.
-- Obiectele citite / scrise de migrare, cu textul EXACT din dump-ul de schema al clonei 177 (15.12.2026) acolo unde
-- comportamentul conteaza (hr_cereri_concediu cu constrangeri / politici / drepturi, v_hr_sold_co, fn_zile_lucratoare,
-- fn_identitate_revocata, fn_portal_angajat_eligibil, fn_teren_eligibil, fn_hr_cereri_touch, trigger-ul de pe notifications).
-- Tabelele mari (employees, profiles, executie_proiecte, sites) au doar coloanele folosite + cele NOT NULL fara DEFAULT.
-- Rolurile Supabase si auth.uid() le pune harness-ul (scripts/pglite/test_portal_f1a_local.mjs, BOOT) inaintea acestui fisier.

CREATE ROLE supabase_auth_admin NOLOGIN NOINHERIT;
-- rolul teren ca in 20261118a (fara drepturi pe tabele, doar USAGE pe public), membru al lui authenticator
CREATE ROLE teren NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT teren TO authenticator;
GRANT USAGE ON SCHEMA public TO teren;
-- doar pentru harness: postgres trece in rolul teren (SET LOCAL ROLE teren) ca sa joace clientul portalului
GRANT teren TO postgres;

CREATE TABLE auth.users (
  id uuid PRIMARY KEY,
  email text,
  banned_until timestamptz,
  raw_app_meta_data jsonb DEFAULT '{}'::jsonb
);
GRANT SELECT ON auth.users TO postgres;

CREATE TABLE public.employees (
  id integer PRIMARY KEY,
  name text NOT NULL,
  department text NOT NULL DEFAULT 'test',
  active boolean DEFAULT true,
  termination_date date,
  functie text,
  telefon text,
  co_maxim_zile integer DEFAULT 21
);
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY,
  email text,
  name text,
  role text DEFAULT 'manager'::text NOT NULL,
  is_owner boolean DEFAULT false NOT NULL,
  employee_id bigint,
  tip_cont text
);
CREATE TABLE public.user_module_access (
  id serial PRIMARY KEY,
  profile_id uuid NOT NULL,
  module text NOT NULL,
  access_level text NOT NULL,
  CONSTRAINT user_module_access_level_chk CHECK ((access_level = ANY (ARRAY['admin'::text, 'editor'::text, 'viewer'::text])))
);
CREATE TABLE public.sites (
  id integer PRIMARY KEY,
  name text NOT NULL,
  active boolean DEFAULT true,
  proiect_id bigint
);
CREATE TABLE public.executie_proiecte (
  id bigint PRIMARY KEY,
  nume text NOT NULL,
  cod_intern text NOT NULL,
  activ boolean DEFAULT true NOT NULL,
  mp_employee_id integer,
  sef_santier_employee_id integer
);
CREATE TABLE public.pontaj_records (
  id serial PRIMARY KEY,
  employee_id integer,
  date date NOT NULL,
  check_in timestamp with time zone,
  check_out timestamp with time zone,
  lunch_break boolean DEFAULT true,
  notes text,
  diurna boolean DEFAULT false,
  norma text,
  site_id integer
);
CREATE TABLE public.calendar_days (
  id serial PRIMARY KEY,
  date date NOT NULL,
  type text NOT NULL,
  CONSTRAINT calendar_days_type_check CHECK ((type = ANY (ARRAY['work'::text, 'holiday'::text, 'weekend'::text, 'legal'::text])))
);
CREATE TABLE public.conturi_inchideri_jurnal (id serial PRIMARY KEY, profile_id uuid, restaurat_la timestamptz);
CREATE TABLE public.conturi_tip (
  auth_user_id uuid PRIMARY KEY,
  tip text NOT NULL,
  sursa text NOT NULL DEFAULT 'proba',
  CONSTRAINT conturi_tip_tip_check CHECK ((tip = ANY (ARRAY['erp'::text, 'teren'::text, 'neaprobat'::text])))
);
CREATE TABLE public.conturi_teren (
  auth_user_id uuid PRIMARY KEY,
  employee_id integer,
  stare text NOT NULL,
  provisioning_id uuid,
  creat_la timestamp with time zone DEFAULT now(),
  revocat_la timestamp with time zone,
  revocat_motiv text,
  CONSTRAINT conturi_teren_stare_check CHECK ((stare = ANY (ARRAY['in_creare'::text, 'activ'::text, 'revocat'::text])))
);
ALTER TABLE public.conturi_teren ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conturi_tip ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.conturi_teren, public.conturi_tip FROM PUBLIC, anon, authenticated, service_role, teren;

CREATE TABLE public.notifications (
  id bigserial PRIMARY KEY,
  profile_id uuid NOT NULL,
  type text NOT NULL,
  modul text DEFAULT 'general'::text,
  title text NOT NULL,
  message text,
  link_to text,
  read_at timestamp with time zone,
  action_taken boolean DEFAULT false,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT notifications_modul_check CHECK ((modul = ANY (ARRAY['general'::text, 'HR'::text, 'Ofertare'::text, 'Tichete'::text])))
);
CREATE FUNCTION public.fn_notificari_ruteaza_ofertare() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF coalesce(NEW.link_to,'') LIKE '/ofertare%' AND NEW.modul <> 'Ofertare' THEN
    NEW.modul := 'Ofertare';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_notificari_ruteaza_ofertare BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.fn_notificari_ruteaza_ofertare();
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;
CREATE POLICY notifications_select_own ON public.notifications FOR SELECT TO authenticated USING (profile_id = auth.uid());

-- storage (doar ce citeste RPC-ul observatiilor: existenta obiectului pozei)
CREATE SCHEMA storage;
CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, owner_id text);
GRANT USAGE ON SCHEMA storage TO postgres;
GRANT SELECT ON storage.objects TO postgres;

-- hr_cereri_concediu: exact ca in dump (coloane, secventa, PK, CHECK-uri, FK-uri, indecsi, RLS, politici, drepturi, trigger)
CREATE TABLE public.hr_cereri_concediu (
    id bigint NOT NULL,
    employee_id integer NOT NULL,
    an integer NOT NULL,
    data_start date NOT NULL,
    data_sfarsit date NOT NULL,
    nr_zile_lucratoare integer NOT NULL,
    aprobator_id uuid,
    status text DEFAULT 'depusa'::text NOT NULL,
    semnatura_angajat_path text,
    semnat_mp_de uuid,
    semnat_mp_la timestamp with time zone,
    semnat_hr_de uuid,
    semnat_hr_la timestamp with time zone,
    motiv_respingere text,
    pdf_path text,
    sursa text DEFAULT 'erp'::text NOT NULL,
    observatii text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    scan_path text,
    CONSTRAINT hr_cereri_concediu_check CHECK ((data_sfarsit >= data_start)),
    CONSTRAINT hr_cereri_concediu_status_check CHECK ((status = ANY (ARRAY['depusa'::text, 'aprobata_mp'::text, 'aprobata'::text, 'respinsa'::text, 'anulata'::text]))),
    CONSTRAINT hr_cereri_concediu_sursa_check CHECK ((sursa = ANY (ARRAY['mobil'::text, 'erp'::text, 'reconciliere'::text, 'import_scanat'::text])))
);
CREATE SEQUENCE public.hr_cereri_concediu_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;
ALTER SEQUENCE public.hr_cereri_concediu_id_seq OWNED BY public.hr_cereri_concediu.id;
ALTER TABLE ONLY public.hr_cereri_concediu ALTER COLUMN id SET DEFAULT nextval('public.hr_cereri_concediu_id_seq'::regclass);
ALTER TABLE ONLY public.hr_cereri_concediu ADD CONSTRAINT hr_cereri_concediu_pkey PRIMARY KEY (id);
CREATE INDEX idx_hr_cereri_concediu_emp ON public.hr_cereri_concediu USING btree (employee_id, an);
CREATE INDEX idx_hr_cereri_concediu_status ON public.hr_cereri_concediu USING btree (status) WHERE (status = ANY (ARRAY['depusa'::text, 'aprobata_mp'::text]));
ALTER TABLE ONLY public.hr_cereri_concediu ADD CONSTRAINT hr_cereri_concediu_aprobator_id_fkey FOREIGN KEY (aprobator_id) REFERENCES public.profiles(id);
ALTER TABLE ONLY public.hr_cereri_concediu ADD CONSTRAINT hr_cereri_concediu_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id);
ALTER TABLE ONLY public.hr_cereri_concediu ADD CONSTRAINT hr_cereri_concediu_semnat_hr_de_fkey FOREIGN KEY (semnat_hr_de) REFERENCES public.profiles(id);
ALTER TABLE ONLY public.hr_cereri_concediu ADD CONSTRAINT hr_cereri_concediu_semnat_mp_de_fkey FOREIGN KEY (semnat_mp_de) REFERENCES public.profiles(id);
CREATE FUNCTION public.fn_hr_cereri_touch() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;
CREATE TRIGGER trg_hr_cereri_touch BEFORE UPDATE ON public.hr_cereri_concediu FOR EACH ROW EXECUTE FUNCTION public.fn_hr_cereri_touch();
ALTER TABLE public.hr_cereri_concediu ENABLE ROW LEVEL SECURITY;
CREATE POLICY hr_cereri_ins ON public.hr_cereri_concediu FOR INSERT TO authenticated WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY hr_cereri_sel ON public.hr_cereri_concediu FOR SELECT TO authenticated USING ((auth.uid() IS NOT NULL));
CREATE POLICY hr_cereri_upd ON public.hr_cereri_concediu FOR UPDATE TO authenticated USING ((auth.uid() IS NOT NULL));
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,UPDATE ON TABLE public.hr_cereri_concediu TO authenticated;
GRANT ALL ON TABLE public.hr_cereri_concediu TO service_role;
GRANT ALL ON SEQUENCE public.hr_cereri_concediu_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.hr_cereri_concediu_id_seq TO service_role;

-- FIXTURE-urile cron-ului (NU definitiile reale; nu sunt in repo): DEFINER, proprietar postgres. Cerute de preflight-ul securizarii REALE
-- (20270304a) aplicate de fixture inaintea migrarii F1a; definitiile reale se compara pe clona de productie (coordonatoarea).
CREATE SCHEMA teste_fix;
CREATE TABLE teste_fix.co_pontat (employee_id integer NOT NULL, zi date NOT NULL);
CREATE FUNCTION public.fn_concediu_consolidare(p_employee_id integer, p_data date) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_n integer;
BEGIN
  INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, aprobator_id, status, sursa, observatii)
  SELECT p.employee_id, extract(year FROM p.zi)::integer, p.zi, p.zi, 1,
         (SELECT pr.id FROM public.profiles pr WHERE pr.is_owner ORDER BY pr.id LIMIT 1), 'depusa', 'reconciliere', 'Cerere generata automat din pontaj (fixture).'
    FROM teste_fix.co_pontat p
   WHERE (p_employee_id IS NULL OR p.employee_id = p_employee_id) AND (p_data IS NULL OR p.zi = p_data)
     AND NOT EXISTS (SELECT 1 FROM public.hr_cereri_concediu c WHERE c.employee_id = p.employee_id AND p.zi BETWEEN c.data_start AND c.data_sfarsit
                       AND c.status NOT IN ('respinsa', 'anulata'));
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $fn$;
CREATE FUNCTION public.fn_concediu_reconciliere() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_n integer;
BEGIN
  SELECT count(*) INTO v_n FROM public.hr_cereri_concediu c WHERE c.status IN ('depusa', 'aprobata_mp');
  RETURN v_n;
END $fn$;
CREATE FUNCTION public.fn_concediu_autogen(p_employee_id integer) RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$ SELECT public.fn_concediu_consolidare(p_employee_id, NULL) $fn$;
REVOKE ALL ON FUNCTION public.fn_concediu_consolidare(integer, date), public.fn_concediu_reconciliere() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_concediu_autogen(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_concediu_autogen(integer) TO authenticated;

-- functiile existente, textul din dump
CREATE FUNCTION public.fn_zile_lucratoare(p_start date, p_end date) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  SELECT count(*)::int
  FROM generate_series(p_start, p_end, interval '1 day') AS g(d)
  WHERE extract(isodow FROM g.d) < 6
    AND NOT EXISTS (SELECT 1 FROM public.calendar_days cd WHERE cd.date = g.d::date);
$$;
CREATE FUNCTION public.fn_identitate_revocata(p_uid uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  IF p_uid IS NULL THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_uid AND u.banned_until > now()) THEN
    RETURN true;
  END IF;
  IF to_regclass('public.conturi_inchideri_jurnal') IS NOT NULL THEN
    RETURN EXISTS (SELECT 1 FROM public.conturi_inchideri_jurnal j WHERE j.profile_id = p_uid AND j.restaurat_la IS NULL);
  END IF;
  RETURN false;
END $$;
CREATE FUNCTION public.fn_portal_angajat_eligibil(p_employee_id integer) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
 RETURN EXISTS (SELECT FROM public.employees e WHERE e.id=p_employee_id AND e.active IS TRUE
  AND (e.termination_date IS NULL OR e.termination_date > (now() AT TIME ZONE 'Europe/Bucharest')::date));
END $$;
REVOKE ALL ON FUNCTION public.fn_portal_angajat_eligibil(integer) FROM PUBLIC, anon, authenticated, service_role, teren;
CREATE FUNCTION public.fn_teren_eligibil(p_uid uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  -- Hook: rol real supabase_auth_admin; client teren: numai identitatea proprie.
  -- SET ROLE necesita membership real, nu un GUC de aplicatie controlat de client.
  IF p_uid IS NULL OR (session_user <> 'supabase_auth_admin'
    AND current_setting('role',true) IS DISTINCT FROM 'supabase_auth_admin'
    AND auth.uid() IS DISTINCT FROM p_uid) THEN RETURN false; END IF;
  RETURN EXISTS (SELECT FROM public.conturi_teren c
    JOIN public.conturi_tip t ON t.auth_user_id=c.auth_user_id AND t.tip='teren'
    JOIN public.employees e ON e.id=c.employee_id
    JOIN auth.users u ON u.id=c.auth_user_id
    WHERE c.auth_user_id=p_uid AND c.stare='activ' AND public.fn_portal_angajat_eligibil(e.id) IS TRUE
      AND (u.banned_until IS NULL OR u.banned_until <= now()));
EXCEPTION WHEN OTHERS THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.fn_teren_eligibil(uuid) FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT EXECUTE ON FUNCTION public.fn_teren_eligibil(uuid) TO supabase_auth_admin, teren;
CREATE FUNCTION public.fn_portal_uid() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $fn$
  SELECT auth.uid();
$fn$;
REVOKE ALL ON FUNCTION public.fn_portal_uid() FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT EXECUTE ON FUNCTION public.fn_portal_uid() TO teren;

CREATE VIEW public.v_hr_sold_co WITH (security_invoker='on') AS
 SELECT e.id AS employee_id,
    e.name,
    e.functie,
    COALESCE(e.co_maxim_zile, 21) AS drept_zile,
    (count(pr.id) FILTER (WHERE ((pr.norma = 'CO'::text) AND (EXTRACT(year FROM pr.date) = EXTRACT(year FROM CURRENT_DATE)))))::integer AS consumate_pontaj,
    (COALESCE(e.co_maxim_zile, 21) - (count(pr.id) FILTER (WHERE ((pr.norma = 'CO'::text) AND (EXTRACT(year FROM pr.date) = EXTRACT(year FROM CURRENT_DATE)))))::integer) AS sold
   FROM (public.employees e
     LEFT JOIN public.pontaj_records pr ON ((pr.employee_id = e.id)))
  WHERE (e.active = true)
  GROUP BY e.id, e.name, e.functie, e.co_maxim_zile;

-- dupa 20261118a (r23 d) nicio functie din public nu mai e executabila prin PUBLIC (teren executa doar cele doua ale portalului)
REVOKE ALL ON FUNCTION public.fn_zile_lucratoare(date, date), public.fn_identitate_revocata(uuid), public.fn_hr_cereri_touch(),
  public.fn_notificari_ruteaza_ofertare() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_zile_lucratoare(date, date), public.fn_identitate_revocata(uuid) TO authenticated, service_role;

-- drepturile largi de azi pentru authenticated pe tabelele citite (ca pe productie: SELECT pentru authenticated)
GRANT SELECT ON public.employees, public.profiles, public.user_module_access, public.sites, public.executie_proiecte,
  public.pontaj_records, public.calendar_days, public.v_hr_sold_co TO authenticated;
GRANT ALL ON public.employees, public.profiles, public.sites, public.executie_proiecte, public.pontaj_records TO service_role;
