-- Schelet LOCAL (PGlite / PG de unică folosință) pentru 20270322a (Magazie / Producție: finalizarea lotului într-o tranzacție). NU pe producție.
-- Reproduce SCHEMA REALĂ a tabelelor pe care migrarea le citește / atinge, după dump-ul auditului de noapte 26.12.2026 (pg_dump --schema-only pe
--   magazie_bucati, magazie_tipuri_material, productie_*; ținut în afara repo-ului): coloane (nume, tip, NOT NULL, implicite, coloane generate,
--   identity / secvențe), CHECK-urile, cheile primare, UNIQUE-urile (inclusiv productie_serii_serie_key UNIQUE (serie) — indexul unic pe serie
--   EXISTĂ deja pe producție și pe clonă; r5: migrarea îl păstrează), indexurile, FK-urile între tabelele prezente aici, RLS-ul și politicile
--   rolurilor de client (productie_*_all / productie_serii_auth permisive pe auth.uid() IS NOT NULL; magbuc_sel / magbuc_ins / magbuc_upd /
--   magbuc_del permisive + magbuc_izo_client_* RESTRICTIVE din 20261102a), garda de trigger de pe magazie_bucati (formă redusă).
-- Ce NU e aici (nu afectează migrarea): FK-urile spre tabele absente (comenzi_furnizor, executie_proiecte, executie_tevi, logistica_depozite,
--   izo_documente_intrare, executie_tronsoane), politicile / drepturile rolurilor izo_* (nu există în PGlite), triggerul de TRUNCATE al
--   registrului (fn_izo_garda_truncate_bucati). Se rulează ca postgres NOSUPERUSER (proprietarul obiectelor, ca pe Supabase), după rolurile
--   anon / authenticated / service_role și după schema auth (puse de harness).
-- Stub-urile porților Izometrie: forma din 20270315a_marketing_schelet.sql (fn_izo_porti_lipsa compară ștampilele cu definițiile).
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;

CREATE TABLE public.profiles (id uuid PRIMARY KEY, name text, is_owner boolean DEFAULT false, role text);
CREATE TABLE public.sites (id bigint PRIMARY KEY, name text, active boolean DEFAULT true);

-- ─── magazie_tipuri_material (dump) ─────────────────────────────────────────────────────────────────────────────────────────────────
CREATE SEQUENCE public.magazie_tipuri_material_id_seq AS integer;
CREATE TABLE public.magazie_tipuri_material (
    id integer NOT NULL DEFAULT nextval('public.magazie_tipuri_material_id_seq'),
    nume text NOT NULL,
    categorie text DEFAULT 'altele' NOT NULL,
    um_implicit text DEFAULT 'buc' NOT NULL,
    are_serie boolean DEFAULT true NOT NULL,
    are_lungime boolean DEFAULT false NOT NULL,
    are_unghi boolean DEFAULT false NOT NULL,
    atribute_schema jsonb DEFAULT '[]'::jsonb NOT NULL,
    ordine integer DEFAULT 100 NOT NULL,
    activ boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    cheie text,
    CONSTRAINT magazie_tipuri_material_pkey PRIMARY KEY (id)
);
ALTER SEQUENCE public.magazie_tipuri_material_id_seq OWNED BY public.magazie_tipuri_material.id;
CREATE INDEX idx_mtm_cheie ON public.magazie_tipuri_material USING btree (cheie);
INSERT INTO public.magazie_tipuri_material (id, nume, categorie, cheie) VALUES (1, 'Țeavă', 'teava', 'teava'), (16, 'Produs finit producție', 'altele', NULL);
SELECT setval('public.magazie_tipuri_material_id_seq', 100);
ALTER TABLE public.magazie_tipuri_material ENABLE ROW LEVEL SECURITY;
CREATE POLICY mtm_del ON public.magazie_tipuri_material FOR DELETE TO authenticated USING ((auth.uid() IS NOT NULL));
CREATE POLICY mtm_ins ON public.magazie_tipuri_material FOR INSERT TO authenticated WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY mtm_sel ON public.magazie_tipuri_material FOR SELECT TO authenticated USING (true);
CREATE POLICY mtm_upd ON public.magazie_tipuri_material FOR UPDATE TO authenticated USING ((auth.uid() IS NOT NULL));

-- stub-uri Izometrie (nivelul registrului pe proiect = off peste tot în probă; citirea = da)
CREATE FUNCTION public.fn_izo_nivel(p_proiect bigint) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT 'off'::text $f$;
CREATE FUNCTION public.fn_izo_citire(p_proiect bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$;

-- ─── magazie_bucati (dump: toate coloanele, CHECK-urile, indexurile; FK-urile spre tabele absente lipsesc) ───────────────────────────
CREATE SEQUENCE public.magazie_bucati_id_seq;
CREATE TABLE public.magazie_bucati (
    id bigint NOT NULL DEFAULT nextval('public.magazie_bucati_id_seq'),
    proiect_id bigint,
    comanda_furnizor_id bigint,
    tip_material_id integer NOT NULL,
    serie text,
    sarja text,
    dimensiune text,
    grad_otel text,
    standard text,
    lungime_m numeric,
    lungime_originala_m numeric,
    greutate_kg numeric,
    unghi_curba numeric,
    cantitate numeric DEFAULT 1 NOT NULL,
    um text DEFAULT 'buc'::text NOT NULL,
    provenienta text DEFAULT 'gazpet'::text NOT NULL,
    izolatie text DEFAULT 'neizolata'::text,
    furnizor text,
    producator text,
    sursa_receptie text DEFAULT 'packing_list'::text NOT NULL,
    fara_packing_list boolean DEFAULT false NOT NULL,
    nr_document text,
    data_receptie date,
    mtc_path text,
    stare text DEFAULT 'sosit'::text NOT NULL,
    locatie_tip text DEFAULT 'sediu'::text,
    locatie_site_id integer,
    executie_teava_id bigint,
    atribute jsonb,
    observatii text,
    receptionat_de uuid,
    receptionat_la timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    tip_cod text,
    uid uuid,
    parinte_id bigint,
    radacina_id bigint,
    cod_bucata text,
    capat_stanga text,
    capat_dreapta text,
    serie_canon text GENERATED ALWAYS AS (
CASE
    WHEN (serie IS NULL) THEN NULL::text
    ELSE upper(regexp_replace(serie, '[[:space:]._/-]'::text, ''::text, 'g'::text))
END) STORED,
    dezambiguare text,
    lungime_aviz_mm integer,
    lungime_masurata_mm integer,
    lungime_mm integer,
    lungime_calculata boolean DEFAULT false NOT NULL,
    lungime_cm integer GENERATED ALWAYS AS (
CASE
    WHEN (lungime_mm IS NULL) THEN NULL::integer
    ELSE (round(((lungime_mm)::numeric / 10.0)))::integer
END) STORED,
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
    CONSTRAINT magazie_bucati_pkey PRIMARY KEY (id),
    CONSTRAINT magazie_bucati_izo_doar_registru_check CHECK (((tip_cod IS NOT NULL) OR ((uid IS NULL) AND (parinte_id IS NULL) AND (radacina_id IS NULL) AND (cod_bucata IS NULL) AND (capat_stanga IS NULL) AND (capat_dreapta IS NULL) AND (dezambiguare IS NULL) AND (lungime_aviz_mm IS NULL) AND (lungime_masurata_mm IS NULL) AND (lungime_mm IS NULL) AND (lungime_calculata = false) AND (perete_mm IS NULL) AND (diametru_mm IS NULL) AND (lot IS NULL) AND (aviz_intrare_id IS NULL) AND (nr_crt_aviz IS NULL) AND (bend_no IS NULL) AND (capat_marcaj IS NULL) AND (depozit_id IS NULL) AND (tronson_id IS NULL) AND (server_ver IS NULL)))),
    CONSTRAINT magazie_bucati_izo_loc_check CHECK ((((locatie_tip IS DISTINCT FROM 'depozit'::text) OR ((depozit_id IS NOT NULL) AND (tronson_id IS NULL))) AND ((locatie_tip IS DISTINCT FROM 'tronson'::text) OR ((tronson_id IS NOT NULL) AND (depozit_id IS NULL))))),
    CONSTRAINT magazie_bucati_izo_radacina_check CHECK (((radacina_id IS NULL) OR ((parinte_id IS NULL) = (radacina_id = id)))),
    CONSTRAINT magazie_bucati_izo_registru_check CHECK (((tip_cod IS NULL) OR ((provenienta = 'beneficiar'::text) AND (proiect_id IS NOT NULL) AND (radacina_id IS NOT NULL) AND (uid IS NOT NULL) AND (server_ver IS NOT NULL) AND (cod_bucata IS NOT NULL) AND ((tip_cod = 'alt'::text) OR (perete_mm IS NOT NULL)) AND ((tip_cod <> 'teava'::text) OR (lungime_mm IS NOT NULL))))),
    CONSTRAINT magazie_bucati_izo_tip_cod_check CHECK (((tip_cod IS NULL) OR (tip_cod = ANY (ARRAY['teava'::text, 'curba'::text, 'alt'::text])))),
    CONSTRAINT magazie_bucati_izo_valori_check CHECK ((((lungime_mm IS NULL) OR ((lungime_mm >= 1) AND (lungime_mm <= 30000))) AND ((lungime_aviz_mm IS NULL) OR ((lungime_aviz_mm >= 1) AND (lungime_aviz_mm <= 30000))) AND ((lungime_masurata_mm IS NULL) OR ((lungime_masurata_mm >= 1) AND (lungime_masurata_mm <= 30000))) AND ((perete_mm IS NULL) OR ((perete_mm >= (3)::numeric) AND (perete_mm <= (40)::numeric))) AND ((diametru_mm IS NULL) OR ((diametru_mm >= 10) AND (diametru_mm <= 2000))) AND ((capat_marcaj IS NULL) OR (capat_marcaj = ANY (ARRAY['A'::text, 'B'::text]))) AND ((cod_bucata IS NULL) OR (cod_bucata ~ '^[A-Z][0-9]?[A-Z][0-9]?$'::text)) AND ((dezambiguare IS NULL) OR ((char_length(dezambiguare) >= 1) AND (char_length(dezambiguare) <= 20))) AND ((bend_no IS NULL) OR ((char_length(bend_no) >= 1) AND (char_length(bend_no) <= 40))))),
    CONSTRAINT magazie_bucati_izolatie_check CHECK ((izolatie = ANY (ARRAY['neizolata'::text, 'PEHD'::text, 'GRP'::text]))),
    CONSTRAINT magazie_bucati_locatie_tip_check CHECK (((locatie_tip = ANY (ARRAY['sediu'::text, 'proiect'::text])) OR ((provenienta = 'beneficiar'::text) AND (locatie_tip = ANY (ARRAY['depozit'::text, 'tronson'::text]))))),
    CONSTRAINT magazie_bucati_provenienta_check CHECK ((provenienta = ANY (ARRAY['beneficiar'::text, 'gazpet'::text]))),
    CONSTRAINT magazie_bucati_stare_check CHECK (((stare = ANY (ARRAY['sosit'::text, 'receptionat'::text, 'rezervata'::text, 'montata'::text, 'consumata'::text, 'retur'::text])) OR ((provenienta = 'beneficiar'::text) AND (stare = ANY (ARRAY['in_tranzit'::text, 'pe_tronson'::text, 'rest_nereutilizabil'::text, 'taiata'::text, 'deseu'::text, 'pierduta'::text, 'anulata'::text, 'carantina'::text]))))),
    CONSTRAINT magazie_bucati_sursa_receptie_check CHECK ((sursa_receptie = ANY (ARRAY['packing_list'::text, 'aviz'::text, 'mtc'::text, 'manual'::text]))),
    CONSTRAINT magazie_bucati_parinte_id_fkey FOREIGN KEY (parinte_id) REFERENCES public.magazie_bucati(id) ON DELETE RESTRICT,
    CONSTRAINT magazie_bucati_radacina_id_fkey FOREIGN KEY (radacina_id) REFERENCES public.magazie_bucati(id) ON DELETE RESTRICT,
    CONSTRAINT magazie_bucati_tip_material_id_fkey FOREIGN KEY (tip_material_id) REFERENCES public.magazie_tipuri_material(id)
);
ALTER SEQUENCE public.magazie_bucati_id_seq OWNED BY public.magazie_bucati.id;
CREATE INDEX idx_magbuc_comanda ON public.magazie_bucati USING btree (comanda_furnizor_id);
CREATE INDEX idx_magbuc_proiect ON public.magazie_bucati USING btree (proiect_id);
CREATE INDEX idx_magbuc_serie ON public.magazie_bucati USING btree (serie);
CREATE INDEX idx_magbuc_stare ON public.magazie_bucati USING btree (stare);
CREATE INDEX idx_magbuc_teava ON public.magazie_bucati USING btree (executie_teava_id);
CREATE INDEX idx_magbuc_tip ON public.magazie_bucati USING btree (tip_material_id);
CREATE INDEX ix_magbuc_izo_depozit ON public.magazie_bucati USING btree (depozit_id) WHERE (depozit_id IS NOT NULL);
CREATE INDEX ix_magbuc_izo_radacina ON public.magazie_bucati USING btree (radacina_id) WHERE (radacina_id IS NOT NULL);
CREATE INDEX ix_magbuc_izo_tronson ON public.magazie_bucati USING btree (tronson_id) WHERE (tronson_id IS NOT NULL);
CREATE UNIQUE INDEX ux_magbuc_izo_aviz_rand ON public.magazie_bucati USING btree (aviz_intrare_id, nr_crt_aviz) WHERE ((aviz_intrare_id IS NOT NULL) AND (stare <> 'anulata'::text));
CREATE UNIQUE INDEX ux_magbuc_izo_cod ON public.magazie_bucati USING btree (radacina_id, cod_bucata) WHERE ((provenienta = 'beneficiar'::text) AND (tip_cod IS NOT NULL) AND (stare <> 'anulata'::text));
CREATE UNIQUE INDEX ux_magbuc_izo_curba ON public.magazie_bucati USING btree (serie_canon, sarja, unghi_curba, cod_bucata) NULLS NOT DISTINCT WHERE ((provenienta = 'beneficiar'::text) AND (tip_cod = 'curba'::text) AND (stare <> 'anulata'::text));
CREATE UNIQUE INDEX ux_magbuc_izo_frunza ON public.magazie_bucati USING btree (serie_canon, dezambiguare, sarja, lungime_cm) NULLS NOT DISTINCT WHERE ((provenienta = 'beneficiar'::text) AND (tip_cod = 'teava'::text) AND (stare <> ALL (ARRAY['taiata'::text, 'anulata'::text])));
CREATE UNIQUE INDEX ux_magbuc_izo_radacina ON public.magazie_bucati USING btree (serie_canon, dezambiguare) NULLS NOT DISTINCT WHERE ((provenienta = 'beneficiar'::text) AND (tip_cod = 'teava'::text) AND (parinte_id IS NULL) AND (stare <> 'anulata'::text));
CREATE UNIQUE INDEX ux_magbuc_izo_teava ON public.magazie_bucati USING btree (executie_teava_id) WHERE ((executie_teava_id IS NOT NULL) AND (tip_cod IS NOT NULL) AND (stare <> 'anulata'::text));
CREATE UNIQUE INDEX ux_magbuc_izo_uid ON public.magazie_bucati USING btree (uid) WHERE (uid IS NOT NULL);
CREATE UNIQUE INDEX ux_magbuc_izo_alt ON public.magazie_bucati USING btree (serie_canon, tip_material_id) WHERE ((provenienta = 'beneficiar'::text) AND (tip_cod = 'alt'::text) AND (serie_canon IS NOT NULL) AND (stare <> 'anulata'::text));
ALTER TABLE public.magazie_bucati ENABLE ROW LEVEL SECURITY;
CREATE POLICY magbuc_sel ON public.magazie_bucati FOR SELECT TO authenticated USING (true);
CREATE POLICY magbuc_ins ON public.magazie_bucati FOR INSERT TO authenticated WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY magbuc_upd ON public.magazie_bucati FOR UPDATE TO authenticated USING ((auth.uid() IS NOT NULL));
CREATE POLICY magbuc_del ON public.magazie_bucati FOR DELETE TO authenticated USING ((auth.uid() IS NOT NULL));
CREATE POLICY magbuc_izo_client_del ON public.magazie_bucati AS RESTRICTIVE FOR DELETE TO anon, authenticated USING ((NOT ((provenienta = 'beneficiar'::text) AND (public.fn_izo_nivel(proiect_id) <> 'off'::text))));
CREATE POLICY magbuc_izo_client_ins ON public.magazie_bucati AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK ((NOT ((provenienta = 'beneficiar'::text) AND (public.fn_izo_nivel(proiect_id) <> 'off'::text))));
CREATE POLICY magbuc_izo_client_sel ON public.magazie_bucati AS RESTRICTIVE FOR SELECT TO authenticated USING (((tip_cod IS NULL) OR public.fn_izo_citire(proiect_id)));
CREATE POLICY magbuc_izo_client_upd ON public.magazie_bucati AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING ((NOT ((provenienta = 'beneficiar'::text) AND (public.fn_izo_nivel(proiect_id) <> 'off'::text)))) WITH CHECK ((NOT ((provenienta = 'beneficiar'::text) AND (public.fn_izo_nivel(proiect_id) <> 'off'::text))));
-- garda registrului (20261102a), redusă: rândurile registrului (tip_cod setat) sau beneficiar pe proiect cu nivel ≠ off nu se scriu de client
CREATE FUNCTION public.fn_izo_garda_bucati() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF TG_OP <> 'DELETE' AND (NEW.tip_cod IS NOT NULL OR (NEW.provenienta = 'beneficiar' AND public.fn_izo_nivel(NEW.proiect_id) <> 'off')) THEN
    RAISE EXCEPTION 'izo: bucățile registrului se scriu doar prin funcțiile registrului' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $f$;
CREATE TRIGGER trg_magbuc_izo_garda BEFORE INSERT OR DELETE OR UPDATE ON public.magazie_bucati FOR EACH ROW EXECUTE FUNCTION public.fn_izo_garda_bucati();
ALTER TABLE public.magazie_bucati ENABLE ALWAYS TRIGGER trg_magbuc_izo_garda;

-- ─── Producție (dump: identity ALWAYS pe produse / loturi / componente / mișcări / facturi / materiale, secvență pe serii / documente) ──
CREATE TABLE public.productie_produse (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tip text NOT NULL,
    denumire text NOT NULL,
    dimensiune text,
    clasa text,
    agrement_nr text,
    partener text DEFAULT 'Adrom Evolution (Dragoș Burdea)'::text,
    partener_cota_pct numeric DEFAULT 50,
    observatii text,
    activ boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    cod_serie text,
    CONSTRAINT productie_produse_tip_check CHECK ((tip = ANY (ARRAY['flansa_multifunctionala'::text, 'fiting_refulare'::text, 'altul'::text])))
);
CREATE TABLE public.productie_loturi (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    produs_id bigint NOT NULL,
    cod_lot text,
    cantitate numeric NOT NULL,
    status text DEFAULT 'in_lucru'::text NOT NULL,
    data_start date DEFAULT CURRENT_DATE,
    data_finalizare date,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT productie_loturi_cantitate_check CHECK ((cantitate > (0)::numeric)),
    CONSTRAINT productie_loturi_status_check CHECK ((status = ANY (ARRAY['in_lucru'::text, 'finalizat'::text, 'anulat'::text]))),
    CONSTRAINT productie_loturi_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id),
    CONSTRAINT productie_loturi_produs_id_fkey FOREIGN KEY (produs_id) REFERENCES public.productie_produse(id)
);
CREATE TABLE public.productie_lot_componente (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    lot_id bigint NOT NULL,
    tip text NOT NULL,
    descriere text NOT NULL,
    furnizor text,
    factura_nr text,
    factura_data date,
    cantitate numeric,
    um text,
    valoare_lei numeric,
    pdf_path text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT productie_lot_componente_tip_check CHECK ((tip = ANY (ARRAY['materie_prima'::text, 'prelucrare'::text, 'componenta'::text, 'transport'::text, 'altele'::text]))),
    CONSTRAINT productie_lot_componente_lot_id_fkey FOREIGN KEY (lot_id) REFERENCES public.productie_loturi(id) ON DELETE CASCADE
);
CREATE TABLE public.productie_facturi (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    furnizor text,
    numar text,
    data date,
    total_fara_tva numeric,
    pdf_path text,
    ai_jsonb jsonb,
    confirmata boolean DEFAULT false NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT productie_facturi_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id)
);
CREATE TABLE public.productie_materiale (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    denumire text NOT NULL,
    um text DEFAULT 'buc'::text,
    cantitate numeric DEFAULT 0 NOT NULL,
    cost_mediu numeric,
    observatii text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.productie_materiale_miscari (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    material_id bigint NOT NULL,
    tip text NOT NULL,
    cantitate numeric NOT NULL,
    pret_unitar numeric,
    factura_id bigint,
    lot_id bigint,
    data date DEFAULT CURRENT_DATE NOT NULL,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT productie_materiale_miscari_tip_check CHECK ((tip = ANY (ARRAY['intrare_factura'::text, 'iesire_lot'::text, 'ajustare'::text]))),
    CONSTRAINT productie_materiale_miscari_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id),
    CONSTRAINT productie_materiale_miscari_factura_id_fkey FOREIGN KEY (factura_id) REFERENCES public.productie_facturi(id),
    CONSTRAINT productie_materiale_miscari_lot_id_fkey FOREIGN KEY (lot_id) REFERENCES public.productie_loturi(id),
    CONSTRAINT productie_materiale_miscari_material_id_fkey FOREIGN KEY (material_id) REFERENCES public.productie_materiale(id)
);
CREATE SEQUENCE public.productie_documente_id_seq;
CREATE TABLE public.productie_documente (
    id bigint NOT NULL DEFAULT nextval('public.productie_documente_id_seq'),
    tip text NOT NULL,
    denumire text NOT NULL,
    file_path text,
    produs_id bigint,
    material_id bigint,
    lot_id bigint,
    factura_id bigint,
    valabil_pana date,
    note text,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT productie_documente_pkey PRIMARY KEY (id),
    CONSTRAINT productie_documente_tip_check CHECK ((tip = ANY (ARRAY['agrement'::text, 'certificat_calitate'::text, 'declaratie_conformitate'::text, 'certificat_conformitate'::text, 'altul'::text]))),
    CONSTRAINT productie_documente_factura_id_fkey FOREIGN KEY (factura_id) REFERENCES public.productie_facturi(id),
    CONSTRAINT productie_documente_lot_id_fkey FOREIGN KEY (lot_id) REFERENCES public.productie_loturi(id),
    CONSTRAINT productie_documente_material_id_fkey FOREIGN KEY (material_id) REFERENCES public.productie_materiale(id),
    CONSTRAINT productie_documente_produs_id_fkey FOREIGN KEY (produs_id) REFERENCES public.productie_produse(id)
);
ALTER SEQUENCE public.productie_documente_id_seq OWNED BY public.productie_documente.id;
CREATE SEQUENCE public.productie_serii_id_seq;
CREATE TABLE public.productie_serii (
    id bigint NOT NULL DEFAULT nextval('public.productie_serii_id_seq'),
    produs_id bigint NOT NULL,
    lot_id bigint,
    serie text NOT NULL,
    status text DEFAULT 'in_stoc'::text NOT NULL,
    magazie_bucata_id bigint,
    valoare_inventar numeric,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT productie_serii_pkey PRIMARY KEY (id),
    CONSTRAINT productie_serii_status_check CHECK ((status = ANY (ARRAY['in_stoc'::text, 'vandut'::text, 'anulat'::text]))),
    CONSTRAINT productie_serii_lot_id_fkey FOREIGN KEY (lot_id) REFERENCES public.productie_loturi(id),
    CONSTRAINT productie_serii_produs_id_fkey FOREIGN KEY (produs_id) REFERENCES public.productie_produse(id)
);
ALTER SEQUENCE public.productie_serii_id_seq OWNED BY public.productie_serii.id;
-- indexul unic pe serie EXISTĂ pe producție și pe clonă (constrângere UNIQUE, indexul productie_serii_serie_key): migrarea îl păstrează (r5)
ALTER TABLE ONLY public.productie_serii ADD CONSTRAINT productie_serii_serie_key UNIQUE (serie);
CREATE TABLE public.productie_stoc_miscari (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    produs_id bigint NOT NULL,
    lot_id bigint,
    tip text NOT NULL,
    cantitate numeric NOT NULL,
    site_id bigint,
    beneficiar text,
    valoare_lei numeric,
    data date DEFAULT CURRENT_DATE NOT NULL,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT productie_stoc_miscari_tip_check CHECK ((tip = ANY (ARRAY['intrare_productie'::text, 'iesire_proiect'::text, 'iesire_vanzare'::text, 'iesire_custodie'::text, 'retur'::text, 'ajustare'::text]))),
    CONSTRAINT productie_stoc_miscari_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id),
    CONSTRAINT productie_stoc_miscari_lot_id_fkey FOREIGN KEY (lot_id) REFERENCES public.productie_loturi(id),
    CONSTRAINT productie_stoc_miscari_produs_id_fkey FOREIGN KEY (produs_id) REFERENCES public.productie_produse(id),
    CONSTRAINT productie_stoc_miscari_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id)
);
ALTER TABLE public.productie_produse ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productie_loturi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productie_lot_componente ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productie_facturi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productie_materiale ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productie_materiale_miscari ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productie_documente ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productie_serii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productie_stoc_miscari ENABLE ROW LEVEL SECURITY;
CREATE POLICY productie_produse_all ON public.productie_produse TO authenticated USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY productie_loturi_all ON public.productie_loturi TO authenticated USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY productie_lot_componente_all ON public.productie_lot_componente TO authenticated USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY productie_facturi_all ON public.productie_facturi TO authenticated USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY productie_materiale_all ON public.productie_materiale TO authenticated USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY productie_materiale_miscari_all ON public.productie_materiale_miscari TO authenticated USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY productie_documente_auth ON public.productie_documente TO authenticated USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY productie_serii_auth ON public.productie_serii TO authenticated USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY productie_stoc_miscari_all ON public.productie_stoc_miscari TO authenticated USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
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
