BEGIN;
CREATE TABLE public.porti_registru (functie text PRIMARY KEY, modul text NOT NULL, activ boolean NOT NULL DEFAULT true, descriere text, adaugat_la timestamptz NOT NULL DEFAULT now());
INSERT INTO public.porti_registru (functie, modul) VALUES
 ('fn_izo_porti_lipsa','izometrie'), ('fn_izo_porti_e3_lipsa','izometrie'), ('fn_izo_porti_e3b_lipsa','izometrie'), ('fn_izo_porti_e4_lipsa','izometrie'), ('fn_izo_porti_e4b_lipsa','izometrie'), ('fn_portal_porti_lipsa','portal'), ('fn_portal_porti_lipsa_1b','portal');
CREATE TABLE public.porti_stare (functie text PRIMARY KEY REFERENCES public.porti_registru(functie), rosii text[] NOT NULL DEFAULT '{}', stare text NOT NULL CHECK (stare IN ('verde','rosu','eroare')), eroare text, verificat_la timestamptz NOT NULL, rosu_din timestamptz);
CREATE TABLE public.porti_jurnal (id bigserial PRIMARY KEY, functie text NOT NULL, stare_veche text, stare_noua text NOT NULL, rosii text[] NOT NULL, la timestamptz NOT NULL DEFAULT now(), semnalat boolean NOT NULL DEFAULT false);
DO $do$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['porti_registru','porti_stare','porti_jurnal'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY owner_citire ON public.%I FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_owner IS TRUE))', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $do$;
GRANT USAGE, SELECT ON SEQUENCE public.porti_jurnal_id_seq TO service_role;
CREATE FUNCTION public.fn_porti_verifica() RETURNS TABLE(functie text, stare text, rosii text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE r record; v_rosii text[]; v_stare text; v_eroare text; v_veche text; v_din timestamptz;
BEGIN
  -- Ordine lock: advisory global, registru, stare, jurnal.
  PERFORM pg_advisory_xact_lock(hashtext('porti_verifica'));
  FOR r IN SELECT p.functie FROM public.porti_registru p WHERE p.activ ORDER BY p.functie LOOP
    v_eroare := NULL; v_rosii := '{}';
    BEGIN
      IF to_regprocedure(format('public.%I()', r.functie)) IS NULL THEN RAISE EXCEPTION 'Functie inexistenta: %', r.functie; END IF;
      EXECUTE format('SELECT public.%I()', r.functie) INTO v_rosii;
      v_rosii := coalesce(v_rosii, '{}');
      v_stare := CASE WHEN cardinality(v_rosii) > 0 THEN 'rosu' ELSE 'verde' END;
    EXCEPTION WHEN OTHERS THEN v_stare := 'eroare'; v_rosii := '{}'; v_eroare := left(SQLERRM, 300);
    END;
    SELECT s.stare, s.rosu_din INTO v_veche, v_din FROM public.porti_stare s WHERE s.functie = r.functie FOR UPDATE;
    IF v_stare = 'verde' THEN v_din := NULL; ELSIF v_stare = 'rosu' AND v_din IS NULL THEN v_din := now(); END IF;
    INSERT INTO public.porti_stare AS s (functie, stare, rosii, eroare, verificat_la, rosu_din)
    VALUES (r.functie, v_stare, v_rosii, v_eroare, now(), v_din)
    ON CONFLICT ON CONSTRAINT porti_stare_pkey DO UPDATE SET stare = EXCLUDED.stare, rosii = EXCLUDED.rosii, eroare = EXCLUDED.eroare, verificat_la = EXCLUDED.verificat_la, rosu_din = EXCLUDED.rosu_din;
    IF v_veche IS DISTINCT FROM v_stare AND (v_veche IS NOT NULL OR v_stare <> 'verde') THEN
      INSERT INTO public.porti_jurnal(functie, stare_veche, stare_noua, rosii) VALUES (r.functie, v_veche, v_stare, v_rosii);
    END IF;
    functie := r.functie; stare := v_stare; rosii := v_rosii; RETURN NEXT;
  END LOOP;
END $fn$;
CREATE FUNCTION public.fn_porti_rosii_toate() RETURNS TABLE(functie text, rosii text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE r record; v_rosii text[];
BEGIN
  FOR r IN SELECT p.functie FROM public.porti_registru p WHERE p.activ ORDER BY p.functie LOOP
    IF to_regprocedure(format('public.%I()', r.functie)) IS NULL THEN RAISE EXCEPTION 'Functie inexistenta: %', r.functie; END IF;
    EXECUTE format('SELECT public.%I()', r.functie) INTO v_rosii;
    IF cardinality(v_rosii) > 0 THEN functie := r.functie; rosii := v_rosii; RETURN NEXT; END IF;
  END LOOP;
END $fn$;
REVOKE ALL ON FUNCTION public.fn_porti_verifica(), public.fn_porti_rosii_toate() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_porti_verifica(), public.fn_porti_rosii_toate() TO service_role;
CREATE VIEW public.v_porti_alerte WITH (security_invoker = on) AS SELECT s.functie, s.stare, s.rosii, s.rosu_din, s.verificat_la, r.modul FROM public.porti_stare s JOIN public.porti_registru r ON r.functie = s.functie WHERE s.stare IN ('rosu','eroare');
REVOKE ALL ON public.v_porti_alerte FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_porti_alerte TO authenticated;
DO $post$ BEGIN
 IF (SELECT count(*) FROM public.porti_registru) <> 7 OR EXISTS (SELECT 1 FROM public.porti_stare) OR EXISTS (SELECT 1 FROM public.porti_jurnal) THEN RAISE EXCEPTION 'Postconditii porti invalide'; END IF;
END $post$;
COMMIT;
-- Dupa aplicare, separat: SELECT cron.schedule('porti_verifica_15min', '*/15 * * * *', $$SELECT public.fn_porti_verifica()$$);
-- Oprire: SELECT cron.unschedule('porti_verifica_15min');