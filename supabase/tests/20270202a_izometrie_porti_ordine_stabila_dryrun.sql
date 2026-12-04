-- DRY 20270202a: dupa migrare, numai pe clona / PGlite. Nicio baza reala accesata de testul local.
-- O singura tranzactie cu ROLLBACK; obiecte sintetice in pg_temp, nicio data reala modificata.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $pre$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' OR
     (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.fn_izo_porti_definitii()'::regprocedure)
       IS DISTINCT FROM '4f206071f104bbd581c25fcbe4dbb5f4' THEN
    RAISE EXCEPTION 'DRY: necesita migrarea 20270202a si rolul postgres';
  END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION 'DRY: porti neverzi inainte'; END IF;
END $pre$;
CREATE TEMP TABLE ordine_a (id integer);
CREATE TEMP TABLE ordine_b (id integer);
CREATE FUNCTION pg_temp.ordine_trigger() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$;
CREATE TRIGGER a0_izo_ordine_proba BEFORE INSERT ON ordine_a FOR EACH ROW EXECUTE FUNCTION pg_temp.ordine_trigger();
CREATE TRIGGER a0_izo_ordine_proba BEFORE INSERT ON ordine_b FOR EACH ROW EXECUTE FUNCTION pg_temp.ordine_trigger();
CREATE POLICY izo_ordine_proba ON ordine_a USING (true);
CREATE POLICY izo_ordine_proba ON ordine_b USING (true);
DO $proba$
DECLARE v_inainte text; v_dupa text;
BEGIN
  v_inainte := public.fn_izo_porti_definitii();
  ALTER TABLE ordine_a DISABLE TRIGGER a0_izo_ordine_proba;
  -- Schimbarea REALA de stare trebuie sa ramana detectabila.
  IF public.fn_izo_porti_definitii() IS NOT DISTINCT FROM v_inainte THEN RAISE EXCEPTION 'DRY: trigger dezactivat nedetectat'; END IF;
  ALTER TABLE ordine_a ENABLE TRIGGER a0_izo_ordine_proba;
  v_dupa := public.fn_izo_porti_definitii();
  IF v_dupa IS DISTINCT FROM v_inainte THEN RAISE EXCEPTION 'DRY: ordine instabila triggere'; END IF;
  ALTER POLICY izo_ordine_proba ON ordine_a USING (false);
  IF public.fn_izo_porti_definitii() IS NOT DISTINCT FROM v_inainte THEN RAISE EXCEPTION 'DRY: politica modificata nedetectata'; END IF;
  ALTER POLICY izo_ordine_proba ON ordine_a USING (true);
  IF public.fn_izo_porti_definitii() IS DISTINCT FROM v_inainte THEN RAISE EXCEPTION 'DRY: ordine instabila politici'; END IF;
END $proba$;
ROLLBACK;
