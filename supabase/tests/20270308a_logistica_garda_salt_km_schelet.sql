-- Schelet LOCAL (PGlite / PG de unică folosință) pentru 20270308a (Logistică: garda la saltul de km / ore la alimentare). NU se rulează pe
-- producție. Reproduce DOAR ce citește / atinge migrarea; se rulează ca postgres NOSUPERUSER (proprietarul obiectelor, ca pe Supabase), după
-- rolurile anon / authenticated / service_role și după schema auth (puse de harness).
-- Sursa formelor: dump-ul schemei clonei 177 (15.12.2026):
--   * logistica_active, logistica_alimentari: coloanele citite / scrise (tipuri ca în dump), CHECK-urile, FK-ul, politicile RLS, drepturile;
--   * fn_alimentari_auto_flag_anomalie și fn_sync_alimentari_to_active_km_ore: textul EXACT din dump (copiat octet cu octet), cu trigger-ele
--     lor (definițiile din dump) și drepturile (REVOKE PUBLIC, service_role).
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;

CREATE SEQUENCE public.logistica_active_id_seq AS integer;
CREATE TABLE public.logistica_active (
    id integer NOT NULL,
    cod_intern text,
    nr_inmatriculare text,
    marca text,
    model text,
    ore_functionare_actuale integer,
    km_actuali integer,
    vandut boolean DEFAULT false,
    deep_sleep boolean DEFAULT false NOT NULL,
    CONSTRAINT check_active_ore_km_sanity CHECK ((((ore_functionare_actuale IS NULL) OR ((ore_functionare_actuale >= 0) AND (ore_functionare_actuale < 100000))) AND ((km_actuali IS NULL) OR ((km_actuali >= 0) AND (km_actuali < 2000000)))))
);
ALTER TABLE ONLY public.logistica_active ALTER COLUMN id SET DEFAULT nextval('public.logistica_active_id_seq'::regclass);
ALTER SEQUENCE public.logistica_active_id_seq OWNED BY public.logistica_active.id;
ALTER TABLE ONLY public.logistica_active ADD CONSTRAINT logistica_active_pkey PRIMARY KEY (id);

CREATE SEQUENCE public.logistica_alimentari_id_seq AS integer;
CREATE TABLE public.logistica_alimentari (
    id integer NOT NULL,
    active_id integer NOT NULL,
    data_alimentare date NOT NULL,
    cantitate_litri numeric(10,2) NOT NULL,
    ore_la_alimentare integer,
    km_la_alimentare integer,
    statie_combustibil text,
    observatii text,
    created_at timestamp with time zone DEFAULT now(),
    created_by uuid,
    anomalie_confirmata boolean DEFAULT false NOT NULL,
    anomalie_motiv text,
    qr_sursa text,
    CONSTRAINT check_cantitate_valida CHECK (((cantitate_litri > (0)::numeric) AND (cantitate_litri < (10000)::numeric))),
    CONSTRAINT check_ore_km_sanity CHECK ((((ore_la_alimentare IS NULL) OR ((ore_la_alimentare >= 0) AND (ore_la_alimentare < 100000))) AND ((km_la_alimentare IS NULL) OR ((km_la_alimentare >= 0) AND (km_la_alimentare < 2000000))))),
    CONSTRAINT logistica_alimentari_qr_sursa_check CHECK (((qr_sursa IS NULL) OR (qr_sursa = ANY (ARRAY['oscar'::text, 'rompetrol'::text, 'benzinarie'::text]))))
);
ALTER TABLE ONLY public.logistica_alimentari ALTER COLUMN id SET DEFAULT nextval('public.logistica_alimentari_id_seq'::regclass);
ALTER SEQUENCE public.logistica_alimentari_id_seq OWNED BY public.logistica_alimentari.id;
ALTER TABLE ONLY public.logistica_alimentari ADD CONSTRAINT logistica_alimentari_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.logistica_alimentari ADD CONSTRAINT logistica_alimentari_active_id_fkey FOREIGN KEY (active_id) REFERENCES public.logistica_active(id) ON DELETE CASCADE;

-- ── funcțiile și trigger-ele existente: textul EXACT din dump ──────────────────────────────────────────────────────────
CREATE FUNCTION public.fn_alimentari_auto_flag_anomalie() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_km_curent numeric;
  v_ore_curent numeric;
  v_motive text[] := ARRAY[]::text[];
BEGIN
  -- Skip dacă userul a setat deja explicit anomalie_confirmata (respect manual override)
  IF NEW.anomalie_confirmata IS NOT NULL AND NEW.anomalie_confirmata = true THEN
    RETURN NEW;
  END IF;
  
  -- Skip cantitate absurdă (>10,000 L per alimentare = clear typo, dar nu blochez, las să intre cu flag)
  IF NEW.cantitate_litri > 10000 THEN
    NEW.anomalie_confirmata := true;
    NEW.anomalie_motiv := COALESCE(NEW.anomalie_motiv || ' | ', '') || 
      'Cantitate absurd de mare (' || NEW.cantitate_litri || ' L) - probabil typo';
    RETURN NEW;
  END IF;
  
  -- Fetch valori curente activ
  SELECT km_actuali, ore_functionare_actuale INTO v_km_curent, v_ore_curent
  FROM public.logistica_active WHERE id = NEW.active_id;
  
  -- Detect regress km hard (>50 km înapoi vs curent)
  IF NEW.km_la_alimentare IS NOT NULL AND v_km_curent IS NOT NULL 
     AND NEW.km_la_alimentare < v_km_curent AND (v_km_curent - NEW.km_la_alimentare) > 50 THEN
    v_motive := v_motive || ('KM regress: ' || NEW.km_la_alimentare || ' < ' || v_km_curent || ' (curent activ)');
  END IF;
  
  -- Detect regress ore hard (>1 h înapoi vs curent)
  IF NEW.ore_la_alimentare IS NOT NULL AND v_ore_curent IS NOT NULL 
     AND NEW.ore_la_alimentare < v_ore_curent AND (v_ore_curent - NEW.ore_la_alimentare) > 1 THEN
    v_motive := v_motive || ('Ore regress: ' || NEW.ore_la_alimentare || ' < ' || v_ore_curent || ' (curent activ)');
  END IF;
  
  -- Cantitate mare (>500L) - flag automatic moderat
  IF NEW.cantitate_litri > 500 THEN
    v_motive := v_motive || ('Cantitate mare (>500L): ' || NEW.cantitate_litri || ' L');
  END IF;
  
  -- Dacă găsim motive, setez automat anomalie_confirmata=true
  IF array_length(v_motive, 1) > 0 THEN
    NEW.anomalie_confirmata := true;
    NEW.anomalie_motiv := COALESCE(NULLIF(NEW.anomalie_motiv, '') || ' | ', '') || 
      'AUTO-FLAG: ' || array_to_string(v_motive, ' | ');
  END IF;
  
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_alimentari_auto_flag_anomalie() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_alimentari_auto_flag_anomalie() FROM anon, authenticated;
GRANT ALL ON FUNCTION public.fn_alimentari_auto_flag_anomalie() TO service_role;

CREATE FUNCTION public.fn_sync_alimentari_to_active_km_ore() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  -- KM la alimentare (vehicule rutiere)
  IF NEW.km_la_alimentare IS NOT NULL AND NEW.km_la_alimentare > 0 THEN
    UPDATE public.logistica_active
    SET km_actuali = NEW.km_la_alimentare
    WHERE id = NEW.active_id
      AND (km_actuali IS NULL OR km_actuali < NEW.km_la_alimentare);
  END IF;

  -- Ore la alimentare (utilaje)
  IF NEW.ore_la_alimentare IS NOT NULL AND NEW.ore_la_alimentare > 0 THEN
    UPDATE public.logistica_active
    SET ore_functionare_actuale = NEW.ore_la_alimentare
    WHERE id = NEW.active_id
      AND (ore_functionare_actuale IS NULL OR ore_functionare_actuale < NEW.ore_la_alimentare);
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.fn_sync_alimentari_to_active_km_ore() IS 'Sincronizează KM/Ore din logistica_alimentari → logistica_active. Anti-rollback (doar valori mai mari). Razvan 22.05.2026.';
REVOKE ALL ON FUNCTION public.fn_sync_alimentari_to_active_km_ore() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_sync_alimentari_to_active_km_ore() FROM anon, authenticated;
GRANT ALL ON FUNCTION public.fn_sync_alimentari_to_active_km_ore() TO service_role;

CREATE TRIGGER trg_alimentari_auto_flag BEFORE INSERT OR UPDATE OF cantitate_litri, ore_la_alimentare, km_la_alimentare ON public.logistica_alimentari FOR EACH ROW EXECUTE FUNCTION public.fn_alimentari_auto_flag_anomalie();
CREATE TRIGGER trg_alimentari_sync_active_km_ore AFTER INSERT OR UPDATE ON public.logistica_alimentari FOR EACH ROW EXECUTE FUNCTION public.fn_sync_alimentari_to_active_km_ore();

-- ── RLS, politici și drepturi: ca în dump ──────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.logistica_active ENABLE ROW LEVEL SECURITY;
CREATE POLICY logistica_active_select_authenticated ON public.logistica_active FOR SELECT TO authenticated USING (true);
CREATE POLICY logistica_active_update_authenticated ON public.logistica_active FOR UPDATE TO authenticated USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
ALTER TABLE public.logistica_alimentari ENABLE ROW LEVEL SECURITY;
CREATE POLICY logistica_alimentari_delete_authenticated ON public.logistica_alimentari FOR DELETE TO authenticated USING ((auth.uid() IS NOT NULL));
CREATE POLICY logistica_alimentari_insert_authenticated ON public.logistica_alimentari FOR INSERT TO authenticated WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY logistica_alimentari_select_authenticated ON public.logistica_alimentari FOR SELECT TO authenticated USING (true);
CREATE POLICY logistica_alimentari_update_authenticated ON public.logistica_alimentari FOR UPDATE TO authenticated USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
REVOKE ALL ON TABLE public.logistica_alimentari FROM anon, authenticated, service_role;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,UPDATE ON TABLE public.logistica_alimentari TO anon;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,UPDATE ON TABLE public.logistica_alimentari TO authenticated;
GRANT ALL ON TABLE public.logistica_alimentari TO service_role;
