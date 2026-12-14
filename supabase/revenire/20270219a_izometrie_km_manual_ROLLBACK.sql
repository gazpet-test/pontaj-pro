-- Version 20270219120001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 2000 (fara amprenta globala, regula clasei Izometrie)
-- Revenirea 20270219a (km scris de mana, TKT-2026-0407): refuza daca exista vreun km manual (date ale utilizatorilor), apoi repune corpurile
-- dinainte EXACT (md5 prosrc citite pe clona 176 = productie: 1f3babae... / 2556458c...), scoate coloana si CHECK-ul, recalculeaza stampilele portilor.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270219a_izometrie_km_manual_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270219a: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270219a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270219a: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270219a: PLAFON_TRANZACTIE lipsa: % (cerut 2000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270219a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.executie_tevi'::regclass AND attname = 'poz_km_manual_m' AND NOT attisdropped) THEN
    RAISE EXCEPTION '20270219a: coloana poz_km_manual_m lipseste (migrarea nu e aplicata)';
  END IF;
END $pre$;
-- L14: lock-ul inaintea verificarii "fara date"
LOCK TABLE public.executie_tevi IN ACCESS EXCLUSIVE MODE;
DO $date$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM public.executie_tevi WHERE poz_km_manual_m IS NOT NULL;
  IF n > 0 THEN
    RAISE EXCEPTION '20270219a: revenire refuzata: % randuri au km scris de mana (date ale utilizatorilor); se golesc intai cu acordul owner-ului', n;
  END IF;
END $date$;
CREATE OR REPLACE FUNCTION public.fn_executie_recalc_poz_km(p_pachet_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_km_start NUMERIC;
  v_cumulat NUMERIC;
  r RECORD;
  v_first BOOLEAN := TRUE;
  v_new_poz_km INTEGER;
BEGIN
  -- Citește km_start_m al pachetului
  SELECT km_start_m INTO v_km_start
  FROM public.executie_pachete_lansare WHERE id = p_pachet_id;
  
  -- Dacă km_start_m e NULL, setează toate poz_km_m la NULL (nu putem calcula)
  IF v_km_start IS NULL THEN
    UPDATE public.executie_tevi 
    SET poz_km_m = NULL 
    WHERE pachet_id = p_pachet_id AND poz_km_m IS NOT NULL;
    RETURN;
  END IF;
  
  v_cumulat := v_km_start;
  v_first := TRUE;
  
  FOR r IN 
    SELECT id, tip_rand, lungime_m, poz_km_m AS current_poz_km
    FROM public.executie_tevi
    WHERE pachet_id = p_pachet_id
    ORDER BY poz_in_pachet
  LOOP
    -- Pentru i>0, adunăm lungime la teava/curba ÎNAINTE de atribuire
    IF NOT v_first AND r.tip_rand IN ('teava', 'curba') AND r.lungime_m IS NOT NULL THEN
      v_cumulat := v_cumulat + r.lungime_m;
    END IF;
    
    -- Separator → NULL, restul → cumulat rotunjit
    IF r.tip_rand = 'separator' THEN
      v_new_poz_km := NULL;
    ELSE
      v_new_poz_km := ROUND(v_cumulat)::INTEGER;
    END IF;
    
    -- UPDATE doar dacă valoarea s-a schimbat (anti-trigger overhead)
    IF r.current_poz_km IS DISTINCT FROM v_new_poz_km THEN
      UPDATE public.executie_tevi 
      SET poz_km_m = v_new_poz_km 
      WHERE id = r.id;
    END IF;
    
    v_first := FALSE;
  END LOOP;
END;
$function$;
CREATE OR REPLACE FUNCTION public.fn_executie_tevi_trg_update_recalc()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r RECORD;
BEGIN
  IF pg_trigger_depth() > 1 THEN RETURN NULL; END IF;
  -- Recalc DOAR dacă lungime/tip_rand/poz_in_pachet/pachet_id s-au schimbat
  -- (poz_km_m self-update e exclus)
  FOR r IN 
    SELECT DISTINCT pid FROM (
      SELECT n.pachet_id AS pid 
      FROM new_table n 
      JOIN old_table o ON n.id = o.id
      WHERE n.lungime_m IS DISTINCT FROM o.lungime_m
         OR n.tip_rand IS DISTINCT FROM o.tip_rand
         OR n.poz_in_pachet IS DISTINCT FROM o.poz_in_pachet
      UNION
      -- Pachet schimbat → recalc ambele pachete
      SELECT o.pachet_id 
      FROM new_table n 
      JOIN old_table o ON n.id = o.id
      WHERE n.pachet_id IS DISTINCT FROM o.pachet_id
    ) sub
  LOOP
    PERFORM public.fn_executie_recalc_poz_km(r.pid);
  END LOOP;
  RETURN NULL;
END;
$function$;
ALTER TABLE public.executie_tevi DROP CONSTRAINT executie_tevi_poz_km_manual_m_check;
ALTER TABLE public.executie_tevi DROP COLUMN poz_km_manual_m;
DO $stampile$
BEGIN
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
END $stampile$;
DO $post$
BEGIN
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.fn_executie_recalc_poz_km(bigint)'::regprocedure) IS DISTINCT FROM '1f3babaea31bdbd705e193d5e39aade4'
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.fn_executie_tevi_trg_update_recalc()'::regprocedure) IS DISTINCT FROM '2556458ca12b6541b54601be4d5f442d' THEN
    RAISE EXCEPTION '20270219a: corpurile repuse difera de cele dinainte';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.executie_tevi'::regclass AND attname = 'poz_km_manual_m' AND NOT attisdropped) THEN
    RAISE EXCEPTION '20270219a: coloana inca exista';
  END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270219a: portile Izometrie nu sunt verzi dupa revenire: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270219a_izometrie_km_manual_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270219a: garda finala invalida';
  END IF;
END $post$;
