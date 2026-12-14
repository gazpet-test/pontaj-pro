-- Version 20270219120000. Runner: --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala --diferente-globale
-- O singura tranzactie prin runner, fara backfill.
DO $pre$
DECLARE v_plafon text;
BEGIN
 IF current_user IS DISTINCT FROM 'postgres' OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270219a_izometrie_km_manual:' || txid_current() THEN RAISE EXCEPTION '20270219a: garda start invalida'; END IF;
 IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN RAISE EXCEPTION '20270219a: armare persistenta'; END IF;
 IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270219a: necesita PG17 si READ COMMITTED'; END IF;
 SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
 IF v_plafon IS DISTINCT FROM '15000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN RAISE EXCEPTION '20270219a: plafon invalid'; END IF;
 PERFORM set_config('lock_timeout','100ms',true);
 PERFORM set_config('search_path','public, pg_temp',true);
 IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace=pg_my_temp_schema() AND c.relkind='r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$' AND c.xmin::text=(txid_current()%4294967296)::text AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation=c.oid AND l.pid=pg_backend_pid() AND l.granted)) THEN RAISE EXCEPTION '20270219a: AMPRENTA_GLOBALA_LIPSA'; END IF;
 IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION '20270219a: porti invalide'; END IF;
END $pre$;
LOCK TABLE public.executie_tevi IN ACCESS EXCLUSIVE MODE;
CREATE TEMP TABLE km_manual_pre ON COMMIT DROP AS SELECT p.oid, p.proacl, p.prosecdef, p.proconfig, p.proowner FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.fn_executie_recalc_poz_km(bigint)'),to_regprocedure('public.fn_executie_tevi_trg_update_recalc()'));
CREATE TEMP TABLE km_manual_date_pre ON COMMIT DROP AS SELECT md5(string_agg(id::text || ':' || coalesce(poz_km_m::text,'n'), ',' ORDER BY id)) AS amprenta FROM public.executie_tevi;
DO $verifica$ BEGIN IF (SELECT count(*) FROM km_manual_pre) <> 2 THEN RAISE EXCEPTION '20270219a: functii lipsa'; END IF; END $verifica$;
ALTER TABLE public.executie_tevi ADD COLUMN poz_km_manual_m integer CONSTRAINT executie_tevi_poz_km_manual_m_check CHECK (poz_km_manual_m IS NULL OR poz_km_manual_m >= 0);
CREATE OR REPLACE FUNCTION public.fn_executie_recalc_poz_km(p_pachet_id bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_km_start NUMERIC;
  v_cumulat NUMERIC;
  r RECORD;
  v_first BOOLEAN := TRUE;
  v_new_poz_km INTEGER;
BEGIN
  SELECT km_start_m INTO v_km_start
  FROM public.executie_pachete_lansare WHERE id = p_pachet_id;
  IF v_km_start IS NULL THEN
    UPDATE public.executie_tevi 
    SET poz_km_m = NULL 
    WHERE pachet_id = p_pachet_id AND poz_km_m IS NOT NULL;
    RETURN;
  END IF;
  
  v_cumulat := v_km_start;
  v_first := TRUE;
  
  FOR r IN 
    SELECT id, tip_rand, lungime_m, poz_km_manual_m, poz_km_m AS current_poz_km
    FROM public.executie_tevi
    WHERE pachet_id = p_pachet_id
    ORDER BY poz_in_pachet
  LOOP
    IF r.tip_rand <> 'separator' AND r.poz_km_manual_m IS NOT NULL THEN
      v_cumulat := r.poz_km_manual_m;
    ELSIF NOT v_first AND r.tip_rand IN ('teava', 'curba') AND r.lungime_m IS NOT NULL THEN
      v_cumulat := v_cumulat + r.lungime_m;
    END IF;
    IF r.tip_rand = 'separator' THEN
      v_new_poz_km := NULL;
    ELSE
      v_new_poz_km := ROUND(v_cumulat)::INTEGER;
    END IF;
    IF r.current_poz_km IS DISTINCT FROM v_new_poz_km THEN
      UPDATE public.executie_tevi 
      SET poz_km_m = v_new_poz_km 
      WHERE id = r.id;
    END IF;
    
    v_first := FALSE;
  END LOOP;
END;
$$;
CREATE OR REPLACE FUNCTION public.fn_executie_tevi_trg_update_recalc() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE r RECORD;
BEGIN
  IF pg_trigger_depth() > 1 THEN RETURN NULL; END IF;
  FOR r IN 
    SELECT DISTINCT pid FROM (
      SELECT n.pachet_id AS pid 
      FROM new_table n 
      JOIN old_table o ON n.id = o.id
      WHERE n.poz_km_manual_m IS DISTINCT FROM o.poz_km_manual_m
         OR n.lungime_m IS DISTINCT FROM o.lungime_m
         OR n.tip_rand IS DISTINCT FROM o.tip_rand
         OR n.poz_in_pachet IS DISTINCT FROM o.poz_in_pachet
      UNION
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
$$;

COMMENT ON COLUMN public.executie_tevi.poz_km_manual_m IS 'Pozitie manuala in metri; NULL inseamna calcul automat.';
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
 IF EXISTS (SELECT 1 FROM km_manual_pre b JOIN pg_proc p ON p.oid=b.oid WHERE p.proacl IS DISTINCT FROM b.proacl OR p.prosecdef IS DISTINCT FROM b.prosecdef OR p.proconfig IS DISTINCT FROM b.proconfig OR p.proowner IS DISTINCT FROM b.proowner) THEN RAISE EXCEPTION '20270219a: metadate functii schimbate'; END IF;
 IF (SELECT amprenta FROM km_manual_date_pre) IS DISTINCT FROM (SELECT md5(string_agg(id::text || ':' || coalesce(poz_km_m::text,'n'), ',' ORDER BY id)) FROM public.executie_tevi) THEN RAISE EXCEPTION '20270219a: pozitii schimbate'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.executie_tevi'::regclass AND attname='poz_km_manual_m' AND NOT attisdropped AND atttypid='integer'::regtype) OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.executie_tevi'::regclass AND conname='executie_tevi_poz_km_manual_m_check' AND contype='c' AND convalidated) THEN RAISE EXCEPTION '20270219a: coloana sau CHECK lipsa'; END IF;
 IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION '20270219a: porti invalide dupa migrare: %', public.fn_izo_porti_lipsa(); END IF;
 IF current_setting('gazpet.livrare_migrare',true) IS DISTINCT FROM '20270219a_izometrie_km_manual:' || txid_current() THEN RAISE EXCEPTION '20270219a: garda finala invalida'; END IF;
END $post$;