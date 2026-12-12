-- Version 20270225120001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 (fara amprenta globala, ca revenirile 20270224a).
-- Revenirea 20270225a: sterge coloanele pentru persoana externa (REFUZ daca vreun rol extern e setat) si readuce fn_instruiri_confirma_zi(bigint, text) la corpul din 20270223a.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270225a_instruiri_extern_amprenta_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270225a ROLLBACK: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270225a ROLLBACK: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270225a ROLLBACK: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270225a ROLLBACK: PLAFON_TRANZACTIE lipsa: % (cerut 5000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
END $pre$;

LOCK TABLE public.instruiri_proiect_setari IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.hr_personal_extern IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  IF to_regprocedure('public.fn_instruiri_confirma_zi(bigint,text,text)') IS NULL OR to_regprocedure('public.fn_instruiri_confirma_zi(bigint,text)') IS NOT NULL THEN
    RAISE EXCEPTION '20270225a ROLLBACK: functia nu e in forma 20270225a (aplicata?)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_proiect_setari WHERE supraveghetor_extern_id IS NOT NULL OR ajutor_permis_extern_id IS NOT NULL) THEN
    RAISE EXCEPTION '20270225a ROLLBACK: exista roluri externe setate; nimic schimbat';
  END IF;
END $stare$;

DROP FUNCTION public.fn_instruiri_confirma_zi(bigint, text, text);
CREATE FUNCTION public.fn_instruiri_confirma_zi(p_zi bigint, p_pdf_path text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_proiect bigint; v_data date; v_status text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT z.proiect_id, z.data INTO v_proiect, v_data FROM public.instruiri_zi z WHERE z.id = p_zi;
  IF v_proiect IS NULL OR NOT (public.fn_executie_acces_nerestrans() OR v_proiect = ANY (public.fn_executie_acces_proprii_scriere()::bigint[])) THEN
    RAISE EXCEPTION 'dosar inexistent sau fara drept' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_pdf_path IS NULL OR btrim(p_pdf_path) = '' THEN
    RAISE EXCEPTION 'calea PDF-ului e obligatorie' USING ERRCODE = 'check_violation';
  END IF;
  SELECT z.status INTO v_status FROM public.instruiri_zi z WHERE z.id = p_zi FOR UPDATE;
  IF v_status <> 'ciorna' THEN
    RAISE EXCEPTION 'doar ciorna se confirma' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM 1 FROM public.instruiri_zi_doc x WHERE x.zi_id = p_zi ORDER BY x.id FOR UPDATE;
  PERFORM 1 FROM public.instruiri_prezenta p WHERE p.proiect_id = v_proiect AND p.data = v_data ORDER BY p.employee_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.instruiri_zi_doc x WHERE x.zi_id = p_zi) THEN
    RAISE EXCEPTION 'dosarul nu are niciun document' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_zi_doc x WHERE x.zi_id = p_zi AND x.tip <> 'utilaje' AND x.numar IS NULL) THEN
    RAISE EXCEPTION 'permisul / PV-ul fara numar nu se pot confirma (rezervati numerele)' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_prezenta p WHERE p.proiect_id = v_proiect AND p.data = v_data AND p.prezent AND p.confirmat_la IS NULL) THEN
    RAISE EXCEPTION 'exista persoane prezente neconfirmate' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.instruiri_zi SET status = 'confirmat', pdf_path = p_pdf_path, confirmat_de = auth.uid(), confirmat_la = now(), updated_at = now() WHERE id = p_zi;
END $fn$;
REVOKE ALL ON FUNCTION public.fn_instruiri_confirma_zi(bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_instruiri_confirma_zi(bigint, text) TO authenticated, service_role;

ALTER TABLE public.instruiri_proiect_setari
  DROP CONSTRAINT instruiri_setari_supr_unul_ck, DROP CONSTRAINT instruiri_setari_ajutor_unul_ck,
  DROP COLUMN supraveghetor_extern_id, DROP COLUMN ajutor_permis_extern_id;

DO $post$
BEGIN
  IF to_regprocedure('public.fn_instruiri_confirma_zi(bigint,text)') IS NULL OR to_regprocedure('public.fn_instruiri_confirma_zi(bigint,text,text)') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.instruiri_proiect_setari'::regclass AND attname IN ('supraveghetor_extern_id', 'ajutor_permis_extern_id') AND NOT attisdropped)
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_instruiri\_%') <> 16 THEN
    RAISE EXCEPTION '20270225a ROLLBACK: postconditie esuata';
  END IF;
END $post$;
