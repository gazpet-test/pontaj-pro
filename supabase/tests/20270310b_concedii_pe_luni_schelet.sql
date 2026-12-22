-- Schelet de proba pentru 20270310b (concedii: cereri automate pe luni + refacere la corectura + sold) - NU se aplica pe nicio baza reala.
-- Se aplica PESTE baza probei 20270309c (scripts/pglite/test_pontaj_co_autogen_b_local.mjs: baza pozelor + scheletul 20270309c +
-- 20270309b + 20270309c prin runner), INAINTEA migrarii 20270310b.
-- Ce aduce: fn_concediu_consolidare in forma EXACTA a productiei (argumentele p_employee_id / p_de_la cu valorile implicite NULL si corpul
-- VERBATIM din dump-ul clonei 10.11 / 13.11.2026 = constanta c_corp_vechi din migrare; scheletul 20270309c il scurtase), ca preflight-ul
-- 20270310b sa vada starea productiei; trigger-ul de diurna de pe pontaj_records in forma productiei (nume, functie, tgtype 29), cu un corp-sonda
-- pentru ordinea trigger-elor la DELETE. Profilul HR fix din corp (UUID-ul productiei, deja public in src/TabConcedii.jsx) = profil sintetic.
-- Date sintetice, fara date personale.
INSERT INTO public.profiles (id, name) VALUES ('38d7120e-76be-40f5-9159-47f89b907bcc', 'HR_FIX_T') ON CONFLICT (id) DO NOTHING;
-- CREATE OR REPLACE nu poate redenumi parametrii (scheletul 20270309c ii numea p_data): functia se recreeaza (corpurile SQL care o cheama nu
-- au dependente inregistrate)
DROP FUNCTION public.fn_concediu_consolidare(integer, date);
CREATE FUNCTION public.fn_concediu_consolidare(p_employee_id integer DEFAULT NULL::integer, p_de_la date DEFAULT NULL::date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_natalia uuid := '38d7120e-76be-40f5-9159-47f89b907bcc';
  v_min date := coalesce(p_de_la, date_trunc('year', current_date)::date);
  r record; s record; v_zile int; v_id bigint; v_msg text; v_count int := 0; v_singles int := 0;
  c_msg constant text := ' nu a depus cerere de concediu oficială, aceasta este generată automat de sistemul ERP-GAZPET pentru a nu rămâne neacoperită conform cerințelor legale. Orice mustrare, sub orice formă, venită din partea organelor de control este suportată de angajatul care nu și-a depus cererea de concediu, de MP-ul care a confirmat cererea verbal și de responsabilul HR care nu a urmărit depunerea ei.';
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
      v_msg := 'Angajatul «' || r.name || '»' || c_msg;
      INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, aprobator_id, status, sursa, observatii)
      VALUES (r.employee_id, extract(year from s.ds)::int, s.ds, s.de, v_zile, v_natalia, 'depusa', 'reconciliere', v_msg) RETURNING id INTO v_id;
      v_count := v_count + 1;
      UPDATE public.hr_cereri_concediu cc
      SET status = 'anulata', observatii = coalesce(cc.observatii,'') || E'\n[auto] Consolidată în cererea cumulată #' || v_id || ' (' || to_char(s.ds,'DD.MM.YYYY') || '–' || to_char(s.de,'DD.MM.YYYY') || ').', updated_at = now()
      WHERE cc.employee_id = r.employee_id AND cc.id <> v_id AND cc.sursa = 'reconciliere' AND cc.status = 'depusa'
        AND cc.semnat_mp_la IS NULL AND cc.semnat_hr_la IS NULL AND cc.data_start <= s.de AND cc.data_sfarsit >= s.ds;
    END LOOP;
  END LOOP;
  UPDATE public.hr_cereri_concediu x
  SET status = 'anulata', observatii = coalesce(x.observatii,'') || E'\n[auto] Anulată: perioada e acoperită de cererea #' || y.id || '.', updated_at = now()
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
    v_msg := 'Angajatul «' || r.name || '»' || c_msg;
    INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, aprobator_id, status, sursa, observatii)
    VALUES (r.employee_id, extract(year from r.d)::int, r.d, r.d, 1, v_natalia, 'depusa', 'reconciliere', v_msg);
    v_singles := v_singles + 1;
  END LOOP;
  IF v_count > 0 THEN
    INSERT INTO public.notifications (profile_id, type, modul, title, message, link_to)
    VALUES (v_natalia, 'warning', 'HR', '🌴 Cereri CO cumulate generate',
            v_count || ' cerere(i) cumulate de concediu generate automat la închiderea perioadelor de CO (cererile zilnice au fost arhivate). Verifică și aprobă.', '/hr?tab=concedii');
  END IF;
  RETURN v_count + v_singles;
END $function$;
REVOKE ALL ON FUNCTION public.fn_concediu_consolidare(integer, date) FROM PUBLIC, anon, authenticated, service_role, teren;

-- Trigger-ul de diurna din productie, ca FORMA (nume, functie, tgtype 29 = AFTER ROW la INSERT / UPDATE / DELETE; preflight-ul 20270310b cere
-- lista exacta). Corpul de productie nu e in repo: aici e o SONDA - la DELETE adauga in gazpet.t_diurna randul sters si cererile ACTIVE ale
-- angajatului din acel moment (dovada ordinii: daca refacerea ar rula inaintea diurnei, sonda ar vedea cererile deja refacute) si intoarce
-- OLD, ca un trigger care „lasa randul sa treaca” (la AFTER valoarea e ignorata). DEFINER doar ca sonda sa vada cererile sub orice rol.
CREATE FUNCTION public.fn_pontaj_warn_diurna_retroactiv() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM set_config('gazpet.t_diurna', coalesce(nullif(current_setting('gazpet.t_diurna', true), ''), '') || '[' || OLD.employee_id || ' ' || OLD.date || ' '
      || coalesce((SELECT string_agg(c.data_start || '..' || c.data_sfarsit, ',' ORDER BY c.data_start, c.id) FROM public.hr_cereri_concediu c
                    WHERE c.employee_id = OLD.employee_id AND c.status NOT IN ('respinsa', 'anulata')), '-') || ']', true);
    RETURN OLD;
  END IF;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.fn_pontaj_warn_diurna_retroactiv() FROM PUBLIC, anon, authenticated, service_role, teren;
CREATE TRIGGER tg_pontaj_warn_diurna_retroactiv AFTER INSERT OR UPDATE OR DELETE ON public.pontaj_records
  FOR EACH ROW EXECUTE FUNCTION public.fn_pontaj_warn_diurna_retroactiv();
