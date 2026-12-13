-- Version 20270227130001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 (fara amprenta globala, ca revenirile 20270227a).
-- Revenirea 20270227b: sterge cele 5 functii fn_logistica_alocari_*. Nu atinge date (alocarile / jurnalul raman).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270227b_logistica_alocari_rpc_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270227b ROLLBACK: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270227b ROLLBACK: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270227b ROLLBACK: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270227b ROLLBACK: PLAFON_TRANZACTIE lipsa: % (cerut 5000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
END $pre$;

DO $stare$
BEGIN
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_logistica\_alocari\_%') <> 5 THEN
    RAISE EXCEPTION '20270227b ROLLBACK: asteptate cele 5 functii fn_logistica_alocari_* (neaplicata?)';
  END IF;
END $stare$;

DROP FUNCTION public.fn_logistica_alocari_anuleaza(integer, text), public.fn_logistica_alocari_inchide(integer, date), public.fn_logistica_alocari_aloca(integer, integer, date, date, integer),
  public.fn_logistica_alocari_prelungeste(integer[], date), public.fn_logistica_alocari_poate_scrie();

DO $post$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_logistica\_alocari\_%') THEN RAISE EXCEPTION '20270227b ROLLBACK: postconditie esuata'; END IF;
END $post$;
