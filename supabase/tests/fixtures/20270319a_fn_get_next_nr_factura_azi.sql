-- Fixture 20270319a: definitia DE AZI (productie, citita 26.12.2026 23:27 de coordonatoare prin pg_get_functiondef) a functiei
-- public.fn_get_next_nr_factura(text), VERBATIM (fara CR, fara spatii la final de rand). Corpul (textul dintre $function$ ... $function$) are
-- md5(replace(prosrc, chr(13), '')) = a5bc9cce0f5b6658828ff4f82b82a373 = c_contor_azi din migrare / revenire; revenirea pune la loc exact acest corp.
-- Drepturi de azi: acl={postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}, owner=postgres, DEFINER, search_path=public, pg_temp.
-- NU se ruleaza pe productie; e sursa amprentei pentru teste (scripts/financiar/20270319a_corpuri.mjs) si pentru scheletul PGlite.
CREATE OR REPLACE FUNCTION public.fn_get_next_nr_factura(p_serie text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_nr INTEGER;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid()
    AND (is_owner = true OR role IN ('superadmin','admin_logistica','contabilitate'))) THEN
    RAISE EXCEPTION 'Acces interzis';
  END IF;
  UPDATE facturi_serii_counter SET last_nr = last_nr + 1
    WHERE serie = p_serie RETURNING last_nr INTO v_nr;
  RETURN v_nr;
END;
$function$
