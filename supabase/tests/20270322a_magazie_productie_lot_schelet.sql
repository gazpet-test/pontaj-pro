-- Schelet LOCAL (PGlite / PG de unică folosință) pentru 20270322a (Magazie / Producție: finalizarea lotului într-o tranzacție). NU pe producție.
-- Reproduce DOAR ce citește / atinge migrarea; se rulează ca postgres NOSUPERUSER (proprietarul obiectelor, ca pe Supabase), după rolurile
-- anon / authenticated / service_role și după schema auth (puse de harness).
-- Sursa formelor: auditul de noapte 26.12.2026 (coloanele reale: productie_produse / productie_loturi / productie_lot_componente / productie_serii /
--   productie_stoc_miscari / magazie_tipuri_material / magazie_bucati — nume, tipuri, NOT NULL, implicite; politicile reale: productie_*_all /
--   productie_serii_auth permisive pe auth.uid() IS NOT NULL, magbuc_sel / magbuc_ins / magbuc_upd / magbuc_del permisive + magbuc_izo_client_*
--   RESTRICTIVE din 20261102a) + 20261102a pentru CHECK-urile / coloanele generate / garda de trigger de pe magazie_bucati (forma redusă la
--   rândurile din afara registrului: tip_cod NULL, provenienta gazpet).
-- Stub-urile porților Izometrie: forma din 20270315a_marketing_schelet.sql (fn_izo_porti_lipsa compară ștampilele cu definițiile).
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;

CREATE TABLE public.profiles (id uuid PRIMARY KEY, name text, is_owner boolean DEFAULT false, role text);
CREATE TABLE public.sites (id bigint PRIMARY KEY, name text, active boolean DEFAULT true);

CREATE TABLE public.magazie_tipuri_material (
    id integer PRIMARY KEY,
    nume text NOT NULL,
    categorie text NOT NULL DEFAULT 'altele',
    um_implicit text NOT NULL DEFAULT 'buc',
    are_serie boolean NOT NULL DEFAULT true,
    cheie text
);
INSERT INTO public.magazie_tipuri_material (id, nume, categorie, cheie) VALUES (1, 'Țeavă', 'teava', 'teava'), (16, 'Produs finit producție', 'altele', NULL);

-- stub-uri Izometrie (nivelul registrului pe proiect = off peste tot în probă; citirea = da)
CREATE FUNCTION public.fn_izo_nivel(p_proiect bigint) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT 'off'::text $f$;
CREATE FUNCTION public.fn_izo_citire(p_proiect bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$;

CREATE SEQUENCE public.magazie_bucati_id_seq;
CREATE TABLE public.magazie_bucati (
    id bigint PRIMARY KEY DEFAULT nextval('public.magazie_bucati_id_seq'),
    proiect_id bigint,
    tip_material_id integer NOT NULL REFERENCES public.magazie_tipuri_material(id),
    serie text,
    sarja text,
    dimensiune text,
    lungime_m numeric,
    unghi_curba numeric,
    cantitate numeric NOT NULL DEFAULT 1,
    um text NOT NULL DEFAULT 'buc',
    provenienta text NOT NULL DEFAULT 'gazpet',
    furnizor text,
    producator text,
    sursa_receptie text NOT NULL DEFAULT 'packing_list',
    fara_packing_list boolean NOT NULL DEFAULT false,
    data_receptie date,
    stare text NOT NULL DEFAULT 'sosit',
    locatie_tip text DEFAULT 'sediu',
    locatie_site_id integer,
    atribute jsonb,
    observatii text,
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    tip_cod text,
    uid uuid,
    parinte_id bigint,
    radacina_id bigint,
    cod_bucata text,
    capat_stanga text,
    capat_dreapta text,
    serie_canon text GENERATED ALWAYS AS (CASE WHEN serie IS NULL THEN NULL ELSE upper(regexp_replace(serie, '[[:space:]._/-]', '', 'g')) END) STORED,
    dezambiguare text,
    lungime_aviz_mm integer,
    lungime_masurata_mm integer,
    lungime_mm integer,
    lungime_calculata boolean NOT NULL DEFAULT false,
    lungime_cm integer GENERATED ALWAYS AS (CASE WHEN lungime_mm IS NULL THEN NULL ELSE round(lungime_mm / 10.0)::integer END) STORED,
    perete_mm numeric(4,1),
    diametru_mm integer,
    lot text,
    aviz_intrare_id bigint,
    nr_crt_aviz integer,
    bend_no text,
    capat_marcaj text,
    depozit_id integer,
    tronson_id bigint,
    server_ver bigint,
    CONSTRAINT magazie_bucati_provenienta_check CHECK (provenienta = ANY (ARRAY['gazpet', 'beneficiar'])),
    CONSTRAINT magazie_bucati_stare_check CHECK (
      stare = ANY (ARRAY['sosit','receptionat','rezervata','montata','consumata','retur'])
      OR (provenienta = 'beneficiar' AND stare = ANY (ARRAY['in_tranzit','pe_tronson','rest_nereutilizabil','taiata','deseu','pierduta','anulata','carantina']))),
    CONSTRAINT magazie_bucati_locatie_tip_check CHECK (
      locatie_tip = ANY (ARRAY['sediu','proiect']) OR (provenienta = 'beneficiar' AND locatie_tip = ANY (ARRAY['depozit','tronson']))),
    CONSTRAINT magazie_bucati_izo_tip_cod_check CHECK (tip_cod IS NULL OR tip_cod IN ('teava','curba','alt')),
    CONSTRAINT magazie_bucati_izo_doar_registru_check CHECK (
      tip_cod IS NOT NULL OR (uid IS NULL AND parinte_id IS NULL AND radacina_id IS NULL AND cod_bucata IS NULL
        AND capat_stanga IS NULL AND capat_dreapta IS NULL AND dezambiguare IS NULL AND lungime_aviz_mm IS NULL
        AND lungime_masurata_mm IS NULL AND lungime_mm IS NULL AND lungime_calculata = false AND perete_mm IS NULL
        AND diametru_mm IS NULL AND lot IS NULL AND aviz_intrare_id IS NULL AND nr_crt_aviz IS NULL AND bend_no IS NULL
        AND capat_marcaj IS NULL AND depozit_id IS NULL AND tronson_id IS NULL AND server_ver IS NULL))
);
ALTER SEQUENCE public.magazie_bucati_id_seq OWNED BY public.magazie_bucati.id;
ALTER TABLE public.magazie_bucati ENABLE ROW LEVEL SECURITY;
CREATE POLICY magbuc_sel ON public.magazie_bucati FOR SELECT TO authenticated USING (true);
CREATE POLICY magbuc_ins ON public.magazie_bucati FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY magbuc_upd ON public.magazie_bucati FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY magbuc_del ON public.magazie_bucati FOR DELETE TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY magbuc_izo_client_ins ON public.magazie_bucati AS RESTRICTIVE FOR INSERT TO anon, authenticated
  WITH CHECK (NOT (provenienta = 'beneficiar' AND public.fn_izo_nivel(proiect_id) <> 'off'));
CREATE POLICY magbuc_izo_client_upd ON public.magazie_bucati AS RESTRICTIVE FOR UPDATE TO anon, authenticated
  USING (NOT (provenienta = 'beneficiar' AND public.fn_izo_nivel(proiect_id) <> 'off'))
  WITH CHECK (NOT (provenienta = 'beneficiar' AND public.fn_izo_nivel(proiect_id) <> 'off'));
CREATE POLICY magbuc_izo_client_del ON public.magazie_bucati AS RESTRICTIVE FOR DELETE TO anon, authenticated
  USING (NOT (provenienta = 'beneficiar' AND public.fn_izo_nivel(proiect_id) <> 'off'));
CREATE POLICY magbuc_izo_client_sel ON public.magazie_bucati AS RESTRICTIVE FOR SELECT TO authenticated
  USING (tip_cod IS NULL OR public.fn_izo_citire(proiect_id));
-- garda registrului (20261102a), redusă: rândurile registrului (tip_cod setat) sau beneficiar pe proiect cu nivel ≠ off nu se scriu de client
CREATE FUNCTION public.fn_izo_garda_bucati() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF TG_OP <> 'DELETE' AND (NEW.tip_cod IS NOT NULL OR (NEW.provenienta = 'beneficiar' AND public.fn_izo_nivel(NEW.proiect_id) <> 'off')) THEN
    RAISE EXCEPTION 'izo: bucățile registrului se scriu doar prin funcțiile registrului' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $f$;
CREATE TRIGGER trg_magbuc_izo_garda BEFORE INSERT OR UPDATE OR DELETE ON public.magazie_bucati FOR EACH ROW EXECUTE FUNCTION public.fn_izo_garda_bucati();
ALTER TABLE public.magazie_bucati ENABLE ALWAYS TRIGGER trg_magbuc_izo_garda;

-- Producție (formele reale din audit; id-urile loturilor / produselor / componentelor / mișcărilor sunt identity, seriile au secvență)
CREATE TABLE public.productie_produse (
    id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    tip text NOT NULL,
    denumire text NOT NULL,
    dimensiune text,
    clasa text,
    agrement_nr text,
    partener text DEFAULT 'Adrom Evolution (Dragoș Burdea)',
    partener_cota_pct numeric DEFAULT 50,
    observatii text,
    activ boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    cod_serie text
);
CREATE TABLE public.productie_loturi (
    id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    produs_id bigint NOT NULL REFERENCES public.productie_produse(id),
    cod_lot text,
    cantitate numeric NOT NULL,
    status text NOT NULL DEFAULT 'in_lucru',
    data_start date DEFAULT CURRENT_DATE,
    data_finalizare date,
    note text,
    created_by uuid REFERENCES public.profiles(id),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.productie_lot_componente (
    id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    lot_id bigint NOT NULL REFERENCES public.productie_loturi(id) ON DELETE CASCADE,
    tip text NOT NULL,
    descriere text NOT NULL,
    furnizor text,
    factura_nr text,
    factura_data date,
    cantitate numeric,
    um text,
    valoare_lei numeric,
    pdf_path text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE SEQUENCE public.productie_serii_id_seq;
CREATE TABLE public.productie_serii (
    id bigint PRIMARY KEY DEFAULT nextval('public.productie_serii_id_seq'),
    produs_id bigint NOT NULL REFERENCES public.productie_produse(id),
    lot_id bigint REFERENCES public.productie_loturi(id),
    serie text NOT NULL,
    status text NOT NULL DEFAULT 'in_stoc',
    magazie_bucata_id bigint,
    valoare_inventar numeric,
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER SEQUENCE public.productie_serii_id_seq OWNED BY public.productie_serii.id;
CREATE TABLE public.productie_stoc_miscari (
    id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    produs_id bigint NOT NULL REFERENCES public.productie_produse(id),
    lot_id bigint REFERENCES public.productie_loturi(id),
    tip text NOT NULL,
    cantitate numeric NOT NULL,
    site_id bigint REFERENCES public.sites(id),
    beneficiar text,
    valoare_lei numeric,
    data date NOT NULL DEFAULT CURRENT_DATE,
    note text,
    created_by uuid REFERENCES public.profiles(id),
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.productie_produse ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productie_loturi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productie_lot_componente ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productie_serii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productie_stoc_miscari ENABLE ROW LEVEL SECURITY;
CREATE POLICY productie_produse_all ON public.productie_produse FOR ALL TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY productie_loturi_all ON public.productie_loturi FOR ALL TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY productie_lot_componente_all ON public.productie_lot_componente FOR ALL TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY productie_serii_auth ON public.productie_serii FOR ALL TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY productie_stoc_miscari_all ON public.productie_stoc_miscari FOR ALL TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
-- ca pe productie dupa 20260930i: rolurile de client nu au TRUNCATE (ocoleste triggerele de rand si RLS-ul)
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE TRUNCATE ON TABLES FROM anon, authenticated;

-- --- STUB-urile portilor Izometrie (forma din 20270315a_marketing_schelet.sql) ------------------------------------------------------------------
CREATE FUNCTION public.fn_izo_porti_definitii() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT md5(coalesce((SELECT string_agg(p.polname || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''), ',' ORDER BY p.polname)
                         FROM pg_policy p WHERE p.polname LIKE 'izo\_%' OR p.polname LIKE 'magbuc\_izo\_%'), '')
             || '|' || coalesce((SELECT string_agg(format('%s:%s:%s', c.relname, c.relrowsecurity, coalesce(c.relacl::text, '')), ',' ORDER BY c.relname)
                         FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'magazie_bucati'), '')
             || '|' || coalesce((SELECT string_agg(format('%s:%s', c.conname, pg_get_constraintdef(c.oid)), ',' ORDER BY c.conname)
                         FROM pg_constraint c WHERE c.conrelid = 'public.magazie_bucati'::regclass AND c.conname LIKE 'magazie\_bucati\_%check'), ''))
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
  SELECT md5(coalesce((SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'executie\_%'), ''))
$f$;
-- poarta (stub): ștampilele = definițiile; în plus, ca pe live (20261102a r12), închiderea citirilor magazie_bucati nu are voie să conțină o
-- funcție SECURITY DEFINER din afara fn_izo_* și nicio funcție cu SQL dinamic / schimbare de cale (forma redusă: funcțiile al căror corp numește
-- magazie_bucati)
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
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname NOT LIKE 'fn\_izo\_%' AND p.prolang NOT IN (12, 13)
              AND p.prosrc ~* '\mmagazie_bucati\M'
              AND (p.prosecdef OR p.prosrc ~* '\mexecute\M' OR p.prosrc ~* '(set_config|search_path)')) THEN
    v := array_append(v, 'o functie DEFINER / cu SQL dinamic / mutator de cale poate citi magazie_bucati (citire nerevizuita)');
  END IF;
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
