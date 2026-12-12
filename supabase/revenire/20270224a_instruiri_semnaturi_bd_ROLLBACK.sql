-- Version 20270224120001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 2000 (fara amprenta globala, ca revenirile 20270223a).
-- Revenirea 20270224a: sterge cele 9 functii noi, tabelele instruiri_semnatura_asteptare si instruiri_semnatura_incercari si coloana ajutor_permis_employee_id.
-- REFUZ (nimic schimbat) daca exista semnaturi venite prin link (orice stare: sunt istoric / dovada confirmarilor), randuri in jurnalul de incercari, sau „ajutat de” setat.
-- Randurile hr_semnaturi_electronice create prin confirmare raman (sunt date HR, cu observatiile lor). Invitatiile (tabel din 20270223a) nu se ating.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270224a_instruiri_semnaturi_bd_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270224a ROLLBACK: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270224a ROLLBACK: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270224a ROLLBACK: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '2000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '2000:' || txid_current() THEN
    RAISE EXCEPTION '20270224a ROLLBACK: PLAFON_TRANZACTIE lipsa: % (cerut 2000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
END $pre$;

LOCK TABLE public.instruiri_proiect_setari IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.instruiri_semnatura_incercari IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.instruiri_semnatura_asteptare IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  IF EXISTS (SELECT 1 FROM public.instruiri_semnatura_incercari) THEN
    RAISE EXCEPTION '20270224a ROLLBACK: jurnalul de incercari contine randuri; nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_semnatura_asteptare) THEN
    RAISE EXCEPTION '20270224a ROLLBACK: exista semnaturi venite prin link (istoric / dovada confirmarilor); nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_proiect_setari WHERE ajutor_permis_employee_id IS NOT NULL) THEN
    RAISE EXCEPTION '20270224a ROLLBACK: „ajutat de” e setat pe cel putin un proiect; nimic schimbat';
  END IF;
END $stare$;

DROP FUNCTION public.fn_instruiri_invitatie_creeaza(integer, text);
DROP FUNCTION public.fn_instruiri_semnatura_status(bigint);
DROP FUNCTION public.fn_instruiri_semnatura_confirma(bigint);
DROP FUNCTION public.fn_instruiri_semnatura_respinge(bigint);
DROP FUNCTION public.fn_instruiri_semnatura_admite(text, text);
DROP FUNCTION public.fn_instruiri_semnatura_rezultat(bigint, text);
DROP FUNCTION public.fn_instruiri_invitatie_valideaza(text);
DROP FUNCTION public.fn_instruiri_semnatura_depune(text, text, integer, integer, integer);
DROP FUNCTION public.fn_instruiri_poate_semnatura(integer);
DROP TABLE public.instruiri_semnatura_asteptare;
DROP TABLE public.instruiri_semnatura_incercari;
ALTER TABLE public.instruiri_proiect_setari DROP COLUMN ajutor_permis_employee_id;

DO $post$
BEGIN
  IF to_regclass('public.instruiri_semnatura_incercari') IS NOT NULL OR to_regclass('public.instruiri_semnatura_asteptare') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.instruiri_proiect_setari'::regclass AND attname = 'ajutor_permis_employee_id' AND NOT attisdropped)
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_instruiri\_%') <> 7 THEN
    RAISE EXCEPTION '20270224a ROLLBACK: postconditie esuata (asteptate cele 7 functii din 20270223a)';
  END IF;
END $post$;
