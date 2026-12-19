-- INLOCUITOR de proba al securizarii hr_cereri_concediu (20270304a, PR separat, NEIMPLEMENTAT la 19.12.2026).
-- Reproduce EXACT contractul din brief-ul securizarii (paw-data brief rocky_concedii_securizare.md, punctele A1-A4):
--   fn_concediu_este_hr(p_uid uuid DEFAULT auth.uid()), politica hr_cereri_sel_hr, scrierile retrase de la authenticated,
--   jurnalul hr_cereri_concediu_jurnal (append-only) si RPC-urile HR folosite la proba interactiunii cu triggerul de stare.
-- Se SCOATE din proba cand migrarea reala 20270304a exista in repo: harness-ul o aplica pe ea in locul acestui fisier,
-- iar constanta md5 a fn_concediu_este_hr din 20270305a se actualizeaza la corpul real (altfel preflight-ul refuza).
CREATE FUNCTION public.fn_concediu_este_hr(p_uid uuid DEFAULT auth.uid()) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT p_uid IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_uid AND p.is_owner IS TRUE)
    OR EXISTS (SELECT 1 FROM public.user_module_access a WHERE a.profile_id = p_uid AND a.module = 'hr'
                 AND a.access_level IN ('editor', 'admin')));
$fn$;
REVOKE ALL ON FUNCTION public.fn_concediu_este_hr(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_concediu_este_hr(uuid) TO authenticated;

DROP POLICY hr_cereri_sel ON public.hr_cereri_concediu;
DROP POLICY hr_cereri_upd ON public.hr_cereri_concediu;
DROP POLICY hr_cereri_ins ON public.hr_cereri_concediu;
CREATE POLICY hr_cereri_sel_hr ON public.hr_cereri_concediu FOR SELECT TO authenticated USING (public.fn_concediu_este_hr());
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.hr_cereri_concediu FROM authenticated;

CREATE TABLE public.hr_cereri_concediu_jurnal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cerere_id bigint,
  actiune text,
  facut_de uuid,
  date_vechi jsonb,
  date_noi jsonb,
  creat_la timestamptz DEFAULT now()
);
ALTER TABLE public.hr_cereri_concediu_jurnal ENABLE ROW LEVEL SECURITY;
CREATE POLICY hr_cereri_jurnal_sel_hr ON public.hr_cereri_concediu_jurnal FOR SELECT TO authenticated USING (public.fn_concediu_este_hr());
REVOKE ALL ON public.hr_cereri_concediu_jurnal FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.hr_cereri_concediu_jurnal TO authenticated;
CREATE FUNCTION public.fn_hr_cereri_jurnal_imuabil() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN RAISE EXCEPTION 'HR_CERERI_JURNAL_APPEND_ONLY'; END $fn$;
CREATE TRIGGER hr_cereri_jurnal_imuabil BEFORE UPDATE OR DELETE ON public.hr_cereri_concediu_jurnal
  FOR EACH ROW EXECUTE FUNCTION public.fn_hr_cereri_jurnal_imuabil();
REVOKE ALL ON FUNCTION public.fn_hr_cereri_jurnal_imuabil() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.hr_cereri_concediu_jurnal_id_seq FROM anon, authenticated, service_role;

-- RPC-urile HR ale securizarii (forma din brief; corpurile reale vin din 20270304a)
CREATE FUNCTION public.fn_concediu_hr_semneaza(p_id bigint, p_rol text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE r public.hr_cereri_concediu%ROWTYPE;
BEGIN
  IF NOT public.fn_concediu_este_hr(auth.uid()) THEN RAISE EXCEPTION 'acces refuzat' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.hr_cereri_concediu WHERE id = p_id FOR UPDATE;
  IF p_rol = 'mp' THEN
    UPDATE public.hr_cereri_concediu SET status = 'aprobata_mp', semnat_mp_de = auth.uid(), semnat_mp_la = now()
     WHERE id = p_id AND status = 'depusa' RETURNING * INTO r;
  ELSIF p_rol = 'hr' THEN
    UPDATE public.hr_cereri_concediu SET status = 'aprobata', semnat_hr_de = auth.uid(), semnat_hr_la = now()
     WHERE id = p_id AND status = 'aprobata_mp' RETURNING * INTO r;
  ELSE RAISE EXCEPTION 'rol invalid'; END IF;
  IF r.id IS NULL THEN RAISE EXCEPTION 'conflict de stare' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_noi) VALUES (p_id, 'semneaza_' || p_rol, auth.uid(), to_jsonb(r));
  RETURN to_jsonb(r);
END $fn$;
CREATE FUNCTION public.fn_concediu_hr_respinge(p_id bigint, p_motiv text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF NOT public.fn_concediu_este_hr(auth.uid()) THEN RAISE EXCEPTION 'acces refuzat' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.hr_cereri_concediu WHERE id = p_id FOR UPDATE;
  UPDATE public.hr_cereri_concediu SET status = 'respinsa', motiv_respingere = p_motiv
   WHERE id = p_id AND status IN ('depusa', 'aprobata_mp');
  IF NOT FOUND THEN RAISE EXCEPTION 'conflict de stare'; END IF;
  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de) VALUES (p_id, 'respinge', auth.uid());
END $fn$;
CREATE FUNCTION public.fn_concediu_hr_actualizeaza_perioada(p_id bigint, p_data_start date, p_data_sfarsit date, p_nr_zile integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF NOT public.fn_concediu_este_hr(auth.uid()) THEN RAISE EXCEPTION 'acces refuzat' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.hr_cereri_concediu WHERE id = p_id FOR UPDATE;
  UPDATE public.hr_cereri_concediu SET data_start = p_data_start, data_sfarsit = p_data_sfarsit, nr_zile_lucratoare = p_nr_zile,
         an = extract(year FROM p_data_start)::int
   WHERE id = p_id AND status IN ('depusa', 'aprobata_mp');
  IF NOT FOUND THEN RAISE EXCEPTION 'conflict de stare'; END IF;
  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de) VALUES (p_id, 'perioada', auth.uid());
END $fn$;
CREATE FUNCTION public.fn_concediu_hr_creeaza(p_employee_id integer, p_data_start date, p_data_sfarsit date, p_nr_zile integer,
  p_sursa text, p_aprobator uuid, p_observatii text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v bigint;
BEGIN
  IF NOT public.fn_concediu_este_hr(auth.uid()) THEN RAISE EXCEPTION 'acces refuzat' USING ERRCODE = '42501'; END IF;
  IF p_sursa NOT IN ('erp', 'import_scanat') THEN RAISE EXCEPTION 'sursa invalida'; END IF;
  INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, aprobator_id, status, sursa, observatii)
  VALUES (p_employee_id, extract(year FROM p_data_start)::int, p_data_start, p_data_sfarsit, p_nr_zile, p_aprobator, 'depusa', p_sursa, p_observatii)
  RETURNING id INTO v;
  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de) VALUES (v, 'creeaza', auth.uid());
  RETURN v;
END $fn$;
REVOKE ALL ON FUNCTION public.fn_concediu_hr_semneaza(bigint, text), public.fn_concediu_hr_respinge(bigint, text),
  public.fn_concediu_hr_actualizeaza_perioada(bigint, date, date, integer),
  public.fn_concediu_hr_creeaza(integer, date, date, integer, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_concediu_hr_semneaza(bigint, text), public.fn_concediu_hr_respinge(bigint, text),
  public.fn_concediu_hr_actualizeaza_perioada(bigint, date, date, integer),
  public.fn_concediu_hr_creeaza(integer, date, date, integer, text, uuid, text) TO authenticated;
