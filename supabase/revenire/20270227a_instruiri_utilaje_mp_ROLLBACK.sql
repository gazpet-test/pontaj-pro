-- Version 20270227120001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 (fara amprenta globala, ca revenirile 20270226a).
-- Revenirea 20270227a: sterge RPC-urile de alocare MP, functiile interne si jurnalul. REFUZ (nimic schimbat) daca jurnalul are randuri (istoricul actiunilor nu se pierde in tacere).
-- Alocarile create / inchise de MP raman in logistica_alocari (sunt date de Logistica, cu marcajul in observatii).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270227a_instruiri_utilaje_mp_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270227a ROLLBACK: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270227a ROLLBACK: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270227a ROLLBACK: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270227a ROLLBACK: PLAFON_TRANZACTIE lipsa: % (cerut 5000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
END $pre$;

LOCK TABLE public.logistica_alocari_jurnal IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  IF to_regclass('public.logistica_alocari_jurnal') IS NULL OR to_regprocedure('public.fn_instruiri_utilaj_aloca(bigint,integer,date,date,integer)') IS NULL THEN
    RAISE EXCEPTION '20270227a ROLLBACK: obiectele nu exista (neaplicata?)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.logistica_alocari_jurnal) THEN
    RAISE EXCEPTION '20270227a ROLLBACK: jurnalul are randuri; nimic schimbat';
  END IF;
END $stare$;

DROP FUNCTION public.fn_instruiri_utilaj_elibereaza(bigint, integer, date, integer), public.fn_instruiri_utilaj_aloca(bigint, integer, date, date, integer), public.fn_alocari_ziua_ro(), public.fn_alocari_nume_cont();
DROP TABLE public.logistica_alocari_jurnal;

DO $post$
BEGIN
  IF to_regclass('public.logistica_alocari_jurnal') IS NOT NULL OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_instruiri_utilaj_aloca', 'fn_instruiri_utilaj_elibereaza', 'fn_alocari_nume_cont', 'fn_alocari_ziua_ro')) THEN
    RAISE EXCEPTION '20270227a ROLLBACK: postconditie esuata';
  END IF;
END $post$;
