-- Version 20270223120001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 2000 (fara amprenta globala, ca revenirile 20270220a).
-- Revenirea 20270223a (varianta A, fara executie_proiecte): sterge cele 6 tabele noi si cele 7 functii fn_instruiri_*.
-- REFUZ (nimic schimbat) daca vreo tabela noua contine randuri — datele introduse de oameni nu se pierd in tacere. Lock-urile se iau INAINTEA verificarii
-- „tabele goale” (L06 / L14): dupa lock, nimeni nu mai poate scrie intre verificare si DROP.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270223a_instruiri_zilnice_baza_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270223a ROLLBACK: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270223a ROLLBACK: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270223a ROLLBACK: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270223a ROLLBACK: PLAFON_TRANZACTIE lipsa: % (cerut 2000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
END $pre$;

LOCK TABLE public.executie_proiecte IN SHARE ROW EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.instruiri_scanuri IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.instruiri_zi_doc IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.instruiri_prezenta IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.instruiri_semnatura_invitatii IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.instruiri_zi IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.instruiri_proiect_setari IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  IF EXISTS (SELECT 1 FROM public.instruiri_prezenta) OR EXISTS (SELECT 1 FROM public.instruiri_zi) OR EXISTS (SELECT 1 FROM public.instruiri_zi_doc)
     OR EXISTS (SELECT 1 FROM public.instruiri_semnatura_invitatii) OR EXISTS (SELECT 1 FROM public.instruiri_scanuri) OR EXISTS (SELECT 1 FROM public.instruiri_proiect_setari) THEN
    RAISE EXCEPTION '20270223a ROLLBACK: tabelele noi contin randuri; nimic schimbat';
  END IF;
END $stare$;

DROP FUNCTION public.fn_instruiri_zi_deschide(bigint, date);
DROP FUNCTION public.fn_instruiri_prezenta_seteaza(bigint, jsonb, boolean);
DROP FUNCTION public.fn_instruiri_doc_seteaza(bigint, jsonb);
DROP FUNCTION public.fn_instruiri_rezerva_numere(bigint);
DROP FUNCTION public.fn_instruiri_confirma_zi(bigint, text);
DROP FUNCTION public.fn_instruiri_anuleaza_zi(bigint);
DROP FUNCTION public.fn_instruiri_seteaza_contor(bigint, text, integer);
DROP TABLE public.instruiri_scanuri;
DROP TABLE public.instruiri_semnatura_invitatii;
DROP TABLE public.instruiri_zi_doc;
DROP TABLE public.instruiri_zi;
DROP TABLE public.instruiri_prezenta;
DROP TABLE public.instruiri_proiect_setari;

DO $post$
BEGIN
  IF to_regclass('public.instruiri_zi') IS NOT NULL OR to_regclass('public.instruiri_prezenta') IS NOT NULL OR to_regclass('public.instruiri_proiect_setari') IS NOT NULL
     OR to_regclass('public.instruiri_zi_doc') IS NOT NULL OR to_regclass('public.instruiri_scanuri') IS NOT NULL OR to_regclass('public.instruiri_semnatura_invitatii') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_instruiri\_%') THEN
    RAISE EXCEPTION '20270223a ROLLBACK: postconditie esuata';
  END IF;
END $post$;
