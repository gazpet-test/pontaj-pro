-- Schelet de proba pentru 20270309b (pontaj: generarea cererii de CO nu mai blocheaza salvarea pontajului) - NU se aplica pe nicio baza reala.
-- Se aplica PESTE baza portalului cu calea ERP (scripts/pglite/portal_erp_baza.mjs: securizarea REALA 20270304a + F1a + F1c + 20270307a,
-- deci trigger-ul de stare fn_hr_cereri_stare REAL, cu poarta HR la crearea / anularea cererilor cu JWT).
-- ATENTIE: public.trg_pontaj_co_autogen() de aici NU e definitia reala (nu e in repo; a fost creata direct in BD, 03.09.2026). Fixture-ul
--   reproduce doar ce conteaza pentru 20270309b: trigger plpgsql DEFINER al lui postgres, folosit de trg_pontaj_co_autogen_ins / _upd pe
--   pontaj_records, care la CO cheama fn_concediu_consolidare (fixture-ul F1a: cerere sintetica 'reconciliere' pe ziua pontata) si la
--   scoaterea CO-ului anuleaza cererea 'reconciliere' depusa a zilei. Proba de pe clona de productie (corpul real) o face coordonatoarea.
-- Date sintetice, fara date personale.

-- managerii de santier scriu pontajul din ecran (ca pe productie: authenticated cu drept de scriere pe pontaj)
GRANT INSERT, UPDATE, DELETE ON public.pontaj_records TO authenticated;
GRANT USAGE ON SEQUENCE public.pontaj_records_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.pontaj_records_id_seq TO service_role;

CREATE FUNCTION public.trg_pontaj_co_autogen() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_n integer;
BEGIN
  -- proba NOTICE-ului: un refuz de drept cu text sensibil sintetic (NU trebuie sa ajunga in NOTICE)
  IF NEW.notes = 'sensibil-test' THEN
    RAISE EXCEPTION 'refuz cu date sensibile CNP 1960101123456 POPESCU' USING ERRCODE = '42501';
  END IF;
  IF NEW.norma = 'CO' AND (TG_OP = 'INSERT' OR OLD.norma IS DISTINCT FROM 'CO') THEN
    INSERT INTO teste_fix.co_pontat (employee_id, zi) VALUES (NEW.employee_id, NEW.date);
    v_n := public.fn_concediu_consolidare(NEW.employee_id, NEW.date);
  ELSIF TG_OP = 'UPDATE' AND OLD.norma = 'CO' AND NEW.norma IS DISTINCT FROM 'CO' THEN
    DELETE FROM teste_fix.co_pontat p WHERE p.employee_id = OLD.employee_id AND p.zi = OLD.date;
    UPDATE public.hr_cereri_concediu c SET status = 'anulata', observatii = 'Ziua nu mai e CO in pontaj (fixture).'
     WHERE c.employee_id = OLD.employee_id AND c.sursa = 'reconciliere' AND c.status = 'depusa' AND OLD.date BETWEEN c.data_start AND c.data_sfarsit;
  END IF;
  RETURN NEW;
END;
$fn$;
CREATE TRIGGER trg_pontaj_co_autogen_ins AFTER INSERT ON public.pontaj_records FOR EACH ROW EXECUTE FUNCTION public.trg_pontaj_co_autogen();
CREATE TRIGGER trg_pontaj_co_autogen_upd AFTER UPDATE ON public.pontaj_records FOR EACH ROW EXECUTE FUNCTION public.trg_pontaj_co_autogen();
COMMENT ON FUNCTION public.trg_pontaj_co_autogen() IS 'fixture 20270309b';
