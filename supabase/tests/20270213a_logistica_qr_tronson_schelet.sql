-- Schelet LOCAL (PGlite / PG de unică folosință) pentru 20270213a (Logistică / QR: tronsonul la alimentare) — SUPLIMENT peste scheletul lui
-- 20270210a (supabase/tests/20270210a_logistica_rezervor_santier_schelet.sql, care se încarcă întâi). NU se rulează pe producție.
-- Adaugă ce citește 20270213a, cu forma din dump-ul de schemă al clonei 176 (13.11.2026):
--   * executie_proiecte: DOAR coloanele cerute de cheile străine (id + NOT NULL-urile fără valoare implicită);
--   * executie_tronsoane: forma EXACTĂ (coloane, CHECK, PK, UNIQUE (proiect_id, cod), FK spre proiect ON DELETE CASCADE, drepturi, RLS);
--     politicile: cea permisivă de citire (USING true) + cea RESTRICTIVĂ executie_acces_citire a contului restrâns (20261209a), cu funcțiile
--     ei înlocuite de un tabel de test (t_cont_restrans: contul → proiectele permise); trigger-ele lui executie_tronsoane NU sunt aici
--     (pornesc la UPDATE / DELETE pe tronson, pe care migrarea nu le face; lock-urile FOR KEY SHARE nu pornesc trigger-e);
--   * sites.proiect_id → executie_proiecte (FK ON DELETE SET NULL, ca în dump).
CREATE TABLE public.executie_proiecte (
    id bigint NOT NULL,
    nume text NOT NULL,
    cod_intern text NOT NULL,
    site_id integer
);
ALTER TABLE ONLY public.executie_proiecte ADD CONSTRAINT executie_proiecte_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.executie_proiecte ADD CONSTRAINT executie_proiecte_site_id_fkey FOREIGN KEY (site_id) REFERENCES public.sites(id);
ALTER TABLE ONLY public.sites ADD CONSTRAINT sites_proiect_id_fkey FOREIGN KEY (proiect_id) REFERENCES public.executie_proiecte(id) ON DELETE SET NULL;

CREATE SEQUENCE public.executie_tronsoane_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;
CREATE TABLE public.executie_tronsoane (
    id bigint NOT NULL,
    proiect_id bigint NOT NULL,
    cod text NOT NULL,
    km_start_m integer,
    km_end_m integer,
    lungime_planificata_km numeric(8,3),
    observatii text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    denumire text,
    uat text,
    judet text,
    nr_suduri_plan integer DEFAULT 0,
    nr_suduri_exec integer DEFAULT 0,
    status text DEFAULT 'neinceput'::text NOT NULL,
    data_start_real date,
    data_final_real date,
    ordine integer DEFAULT 0,
    tip_teren text DEFAULT 'camp'::text,
    are_foraj boolean DEFAULT false,
    note text,
    CONSTRAINT executie_tronsoane_status_check CHECK ((status = ANY (ARRAY['neinceput'::text, 'in_lucru'::text, 'finalizat'::text, 'suspendat'::text, 'blocat'::text])))
);
ALTER SEQUENCE public.executie_tronsoane_id_seq OWNED BY public.executie_tronsoane.id;
ALTER TABLE ONLY public.executie_tronsoane ALTER COLUMN id SET DEFAULT nextval('public.executie_tronsoane_id_seq'::regclass);
ALTER TABLE ONLY public.executie_tronsoane ADD CONSTRAINT executie_tronsoane_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.executie_tronsoane ADD CONSTRAINT executie_tronsoane_proiect_id_cod_key UNIQUE (proiect_id, cod);
CREATE INDEX idx_executie_tronsoane_proiect ON public.executie_tronsoane USING btree (proiect_id);
ALTER TABLE ONLY public.executie_tronsoane
    ADD CONSTRAINT executie_tronsoane_proiect_id_fkey FOREIGN KEY (proiect_id) REFERENCES public.executie_proiecte(id) ON DELETE CASCADE;

-- contul restrâns (20261209a): aici un tabel de test în locul funcțiilor fn_executie_acces_nerestrans / _proprii_citire
CREATE TABLE public.t_cont_restrans (profile_id uuid NOT NULL, proiect_id bigint NOT NULL);
REVOKE ALL ON public.t_cont_restrans FROM anon, authenticated;
CREATE FUNCTION public.fn_executie_acces_nerestrans() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
  AS $$ SELECT NOT EXISTS (SELECT 1 FROM public.t_cont_restrans r WHERE r.profile_id = auth.uid()) $$;
CREATE FUNCTION public.fn_executie_acces_proprii_citire() RETURNS bigint[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
  AS $$ SELECT coalesce(array_agg(r.proiect_id), '{}'::bigint[]) FROM public.t_cont_restrans r WHERE r.profile_id = auth.uid() $$;

ALTER TABLE public.executie_tronsoane ENABLE ROW LEVEL SECURITY;
CREATE POLICY executie_acces_citire ON public.executie_tronsoane AS RESTRICTIVE FOR SELECT TO authenticated USING ((( SELECT public.fn_executie_acces_nerestrans() AS fn_executie_acces_nerestrans) OR (proiect_id = ANY (( SELECT public.fn_executie_acces_proprii_citire() AS fn_executie_acces_proprii_citire)::bigint[]))));
CREATE POLICY executie_tronsoane_modify ON public.executie_tronsoane TO authenticated USING ((auth.uid() IS NOT NULL)) WITH CHECK ((auth.uid() IS NOT NULL));
CREATE POLICY executie_tronsoane_select ON public.executie_tronsoane FOR SELECT TO authenticated USING (true);
REVOKE ALL ON TABLE public.executie_tronsoane FROM anon, authenticated, service_role;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,UPDATE ON TABLE public.executie_tronsoane TO anon;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,UPDATE ON TABLE public.executie_tronsoane TO authenticated;
GRANT ALL ON TABLE public.executie_tronsoane TO service_role;
GRANT ALL ON SEQUENCE public.executie_tronsoane_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.executie_tronsoane_id_seq TO service_role;
