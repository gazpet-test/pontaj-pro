-- Schelet de proba pentru 20270309c (pontaj: cererea de CO generata din pontajul managerului, varianta B limitata) - NU se aplica pe nicio
-- baza reala. Se aplica PESTE baza pozelor (scripts/pglite/poze_upload_baza.mjs + 20270307c aplicata: securizarea REALA 20270304a, F1a, F1c,
-- calea ERP 20270307a, Probe 20270307b, poze 20270307c -> trigger-ul de stare fn_hr_cereri_stare REAL si poarta portalului la zi), INAINTEA
-- migrarii 20270309b (varianta A) si a migrarii 20270309c.
-- Ce aduce, in forma productiei (dump-ul clonei, 13.11.2026), ca sa nu probam pe un fixture inventat:
--   * profiles.can_access_pontaj_brut (boolean NOT NULL DEFAULT false) si politicile RLS ale pontaj_records, cu textul productiei
--     (scrierea = owner SAU can_access_pontaj_brut; citirea = orice cont autentificat; stergerea = owner);
--   * public.trg_pontaj_co_autogen(): corpul productiei, trigger la nivel de INSTRUCTIUNE cu tabela de tranzitie new_rows, folosit de
--     trg_pontaj_co_autogen_ins / _upd (AFTER INSERT / AFTER UPDATE ... REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT);
--   * public.fn_concediu_consolidare(integer, date): corpul productiei, cu DOUA abateri de date (nu de logica): profilul HR fix e un UUID
--     sintetic (HR-ul probei) si textul observatiei e scurtat, ASCII.
-- Date sintetice, fara date personale.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_access_pontaj_brut boolean DEFAULT false NOT NULL;
-- unicitatea zilei de pontaj (productie: pontaj_records_employee_id_date_key)
DO $u$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.pontaj_records'::regclass AND contype = 'u') THEN
    ALTER TABLE public.pontaj_records ADD CONSTRAINT pontaj_records_employee_id_date_key UNIQUE (employee_id, date);
  END IF;
END $u$;

-- managerii scriu pontajul direct din ecran (upsert PostgREST), sub RLS
GRANT INSERT, UPDATE, DELETE ON public.pontaj_records TO authenticated;
GRANT USAGE ON SEQUENCE public.pontaj_records_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.pontaj_records_id_seq TO service_role;
ALTER TABLE public.pontaj_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY pontaj_delete_owner ON public.pontaj_records FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.is_owner = true)))));
CREATE POLICY pontaj_insert_authorized ON public.pontaj_records FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND ((profiles.is_owner = true) OR (profiles.can_access_pontaj_brut = true))))));
CREATE POLICY pontaj_select_all_authenticated ON public.pontaj_records FOR SELECT TO authenticated USING (true);
CREATE POLICY pontaj_update_authorized ON public.pontaj_records FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND ((profiles.is_owner = true) OR (profiles.can_access_pontaj_brut = true)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.profiles
  WHERE ((profiles.id = auth.uid()) AND ((profiles.is_owner = true) OR (profiles.can_access_pontaj_brut = true))))));

-- consolidarea (corpul productiei; UUID-ul HR sintetic, observatia scurtata; al doilea parametru se numeste p_data ca in scheletul de baza,
-- pe productie p_de_la cu valori implicite NULL: CREATE OR REPLACE nu poate redenumi parametrii)
CREATE OR REPLACE FUNCTION public.fn_concediu_consolidare(p_employee_id integer, p_data date) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_natalia uuid := '00000000-0000-4000-8000-000000000506';
  v_min date := coalesce(p_data, date_trunc('year', current_date)::date);
  r record; s record; v_zile int; v_id bigint; v_msg text; v_count int := 0; v_singles int := 0;
  c_msg constant text := ' nu a depus cerere de concediu (text de proba).';
BEGIN
  FOR r IN
    WITH co AS (SELECT DISTINCT pr.employee_id, pr.date AS d FROM public.pontaj_records pr
                WHERE pr.norma = 'CO' AND pr.date >= v_min AND (p_employee_id IS NULL OR pr.employee_id = p_employee_id)),
    grp AS (SELECT employee_id, d, d - (row_number() OVER (PARTITION BY employee_id ORDER BY d))::int AS g FROM co),
    runs AS (SELECT employee_id, min(d) AS ds, max(d) AS de FROM grp GROUP BY employee_id, g)
    SELECT rn.employee_id, rn.ds, rn.de, e.name FROM runs rn JOIN public.employees e ON e.id = rn.employee_id
    WHERE rn.de > rn.ds
      AND ( rn.de + 1 < current_date OR extract(isodow FROM rn.de + 1) >= 6
            OR EXISTS (SELECT 1 FROM public.calendar_days cd WHERE cd.date = rn.de + 1)
            OR EXISTS (SELECT 1 FROM public.pontaj_records p2 WHERE p2.employee_id = rn.employee_id AND p2.date = rn.de + 1 AND coalesce(p2.norma,'') <> 'CO') )
    ORDER BY rn.employee_id, rn.ds
  LOOP
    FOR s IN
      WITH z AS (SELECT g::date AS d FROM generate_series(r.ds, r.de, interval '1 day') g
                 WHERE NOT EXISTS (SELECT 1 FROM public.hr_cereri_concediu cc WHERE cc.employee_id = r.employee_id AND cc.status NOT IN ('respinsa','anulata')
                                   AND g::date BETWEEN cc.data_start AND cc.data_sfarsit
                                   AND (cc.sursa <> 'reconciliere' OR cc.semnat_mp_la IS NOT NULL OR cc.semnat_hr_la IS NOT NULL))),
      gz AS (SELECT d, d - (row_number() OVER (ORDER BY d))::int AS g FROM z)
      SELECT min(d) AS ds, max(d) AS de FROM gz GROUP BY g ORDER BY 1
    LOOP
      v_zile := public.fn_zile_lucratoare(s.ds, s.de);
      IF v_zile = 0 THEN CONTINUE; END IF;
      IF EXISTS (SELECT 1 FROM public.hr_cereri_concediu cc WHERE cc.employee_id = r.employee_id AND cc.status NOT IN ('respinsa','anulata') AND cc.data_start = s.ds AND cc.data_sfarsit = s.de) THEN CONTINUE; END IF;
      v_msg := 'Angajatul ' || r.name || c_msg;
      INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, aprobator_id, status, sursa, observatii)
      VALUES (r.employee_id, extract(year from s.ds)::int, s.ds, s.de, v_zile, v_natalia, 'depusa', 'reconciliere', v_msg) RETURNING id INTO v_id;
      v_count := v_count + 1;
      UPDATE public.hr_cereri_concediu cc
      SET status = 'anulata', observatii = coalesce(cc.observatii,'') || E'\n[auto] Consolidata in cererea cumulata #' || v_id || ' (' || to_char(s.ds,'DD.MM.YYYY') || '-' || to_char(s.de,'DD.MM.YYYY') || ').', updated_at = now()
      WHERE cc.employee_id = r.employee_id AND cc.id <> v_id AND cc.sursa = 'reconciliere' AND cc.status = 'depusa'
        AND cc.semnat_mp_la IS NULL AND cc.semnat_hr_la IS NULL AND cc.data_start <= s.de AND cc.data_sfarsit >= s.ds;
    END LOOP;
  END LOOP;
  UPDATE public.hr_cereri_concediu x
  SET status = 'anulata', observatii = coalesce(x.observatii,'') || E'\n[auto] Anulata: perioada e acoperita de cererea #' || y.id || '.', updated_at = now()
  FROM public.hr_cereri_concediu y
  WHERE x.sursa = 'reconciliere' AND x.status = 'depusa' AND x.semnat_mp_la IS NULL AND x.semnat_hr_la IS NULL
    AND (p_employee_id IS NULL OR x.employee_id = p_employee_id)
    AND y.employee_id = x.employee_id AND y.id <> x.id AND y.status NOT IN ('respinsa','anulata')
    AND x.data_start <= y.data_sfarsit AND y.data_start <= x.data_sfarsit
    AND (y.sursa <> 'reconciliere' OR y.semnat_mp_la IS NOT NULL OR y.semnat_hr_la IS NOT NULL OR y.created_at > x.created_at);
  FOR r IN
    SELECT DISTINCT pr.employee_id, pr.date AS d, e.name FROM public.pontaj_records pr JOIN public.employees e ON e.id = pr.employee_id
    WHERE pr.norma = 'CO' AND pr.date >= v_min AND (p_employee_id IS NULL OR pr.employee_id = p_employee_id)
      AND extract(isodow FROM pr.date) < 6 AND NOT EXISTS (SELECT 1 FROM public.calendar_days cd WHERE cd.date = pr.date)
      AND NOT EXISTS (SELECT 1 FROM public.hr_cereri_concediu cc WHERE cc.employee_id = pr.employee_id AND cc.status NOT IN ('respinsa','anulata') AND pr.date BETWEEN cc.data_start AND cc.data_sfarsit)
    ORDER BY pr.employee_id, pr.date
  LOOP
    v_msg := 'Angajatul ' || r.name || c_msg;
    INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, aprobator_id, status, sursa, observatii)
    VALUES (r.employee_id, extract(year from r.d)::int, r.d, r.d, 1, v_natalia, 'depusa', 'reconciliere', v_msg);
    v_singles := v_singles + 1;
  END LOOP;
  IF v_count > 0 THEN
    INSERT INTO public.notifications (profile_id, type, modul, title, message, link_to)
    VALUES (v_natalia, 'warning', 'HR', 'Cereri CO cumulate generate',
            v_count || ' cerere(i) cumulate de concediu generate automat (proba).', '/hr?tab=concedii');
  END IF;
  RETURN v_count + v_singles;
END $$;

-- trigger-ul de pe pontaj (corpul productiei: la nivel de instructiune, tabela de tranzitie new_rows)
CREATE FUNCTION public.trg_pontaj_co_autogen() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE r record;
BEGIN
  FOR r IN SELECT DISTINCT employee_id FROM new_rows LOOP
    PERFORM public.fn_concediu_consolidare(r.employee_id, NULL);
  END LOOP;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_pontaj_co_autogen_ins AFTER INSERT ON public.pontaj_records REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.trg_pontaj_co_autogen();
CREATE TRIGGER trg_pontaj_co_autogen_upd AFTER UPDATE ON public.pontaj_records REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.trg_pontaj_co_autogen();
