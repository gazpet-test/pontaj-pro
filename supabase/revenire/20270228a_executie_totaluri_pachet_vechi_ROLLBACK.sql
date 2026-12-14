-- Revenire pentru 20270228a_executie_totaluri_pachet_vechi: repune corpul VECHI al fn_executie_update_pachet_totaluri() (identic, octet cu octet, cu cel
-- citit live pe 14.12.2026: md5(pg_get_functiondef) = b49f7c1c41f8850904457663b0ad9376). Refuză dacă funcția nu e cea pusă de 20270228a.
-- Rulare: prin runnerul oficial (scripts/livrare_migrare.sh), ca migrarea. Nu atinge datele (totalurile rămân cum le-a lăsat ultimul calcul).
DO $pre$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION '20270228a ROLLBACK: doar postgres'; END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
END $pre$;

LOCK TABLE public.executie_tevi IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  IF to_regprocedure('public.fn_executie_update_pachet_totaluri()') IS NULL
     OR position('unnest(ARRAY[' IN pg_get_functiondef('public.fn_executie_update_pachet_totaluri()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION '20270228a ROLLBACK: functia nu e cea pusa de 20270228a (nimic de revenit)';
  END IF;
END $stare$;

CREATE OR REPLACE FUNCTION public.fn_executie_update_pachet_totaluri()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_pachet_id BIGINT;
BEGIN
  v_pachet_id := COALESCE(NEW.pachet_id, OLD.pachet_id);
  
  UPDATE public.executie_pachete_lansare p
  SET nr_tevi = (SELECT COUNT(*) FROM public.executie_tevi WHERE pachet_id = v_pachet_id AND tip_rand != 'separator'),
      total_lungime_m = (SELECT COALESCE(SUM(lungime_m), 0) FROM public.executie_tevi WHERE pachet_id = v_pachet_id),
      nr_pending_sant = (SELECT COUNT(*) FROM public.executie_tevi WHERE pachet_id = v_pachet_id AND sudura_sant_pending = true)
  WHERE p.id = v_pachet_id;
  
  RETURN COALESCE(NEW, OLD);
END;
$function$;

DO $post$
BEGIN
  IF md5(pg_get_functiondef('public.fn_executie_update_pachet_totaluri()'::regprocedure)) IS DISTINCT FROM 'b49f7c1c41f8850904457663b0ad9376' THEN
    RAISE EXCEPTION '20270228a ROLLBACK: corpul repus nu e identic cu cel vechi';
  END IF;
END $post$;
