-- Schelet suplimentar de proba pentru 20270307a (portal angajat, calea ERP) - NU se aplica pe nicio baza reala.
-- Se pune peste scheletele F1a / F1c (supabase/tests/20270305a_portal_f1a_schelet.sql, 20270306b_portal_f1c_schelet.sql), inaintea datelor:
--   * indicele unic real de pe profiles (o fisa = cel mult un profil), textul din dump-ul de schema (supabase/tests/conturi_schelet_supabase.sql);
--   * CHECK-ul real pe profiles.tip_cont (20260929c);
--   * doua functii DEFINER de PROBA in schema teste_fix (nu exista in productie): o "alta cale" care scrie direct in hr_cereri_concediu cu
--     JWT-ul apelantului, ca sa se vada ca trigger-ul de stare (nu doar RPC-ul) cere identitatea portalului a fisei.
CREATE UNIQUE INDEX uniq_profiles_employee_id ON public.profiles USING btree (employee_id) WHERE (employee_id IS NOT NULL);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_tip_cont_chk CHECK (tip_cont IN ('angajat', 'extern', 'test', 'sistem'));

CREATE FUNCTION teste_fix.ins_portal(p_employee_id integer, p_start date) RETURNS bigint
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, motiv_rutare,
                                         portal_cheie, portal_hash)
  VALUES (p_employee_id, extract(year FROM p_start)::integer, p_start, p_start, 1, 'depusa', 'portal', 'hr_fara_pontaj', gen_random_uuid(),
          repeat('a', 64))
  RETURNING id;
$fn$;
CREATE FUNCTION teste_fix.anuleaza(p_cerere bigint) RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  UPDATE public.hr_cereri_concediu SET status = 'anulata' WHERE id = p_cerere AND status = 'depusa' RETURNING versiune;
$fn$;
REVOKE ALL ON FUNCTION teste_fix.ins_portal(integer, date), teste_fix.anuleaza(bigint) FROM PUBLIC;
GRANT USAGE ON SCHEMA teste_fix TO authenticated;
GRANT EXECUTE ON FUNCTION teste_fix.ins_portal(integer, date), teste_fix.anuleaza(bigint) TO authenticated;
