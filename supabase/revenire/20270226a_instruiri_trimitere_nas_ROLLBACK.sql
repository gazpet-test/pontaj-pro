-- Version 20270226120001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 (fara amprenta globala, ca revenirile 20270225a).
-- Revenirea 20270226a: sterge functiile de trimitere / alerte / NAS, tabela instruiri_alerte si coloanele noi. REFUZ (nimic schimbat) daca exista alerte, dosare cu trimitere inceputa
-- (stare <> 'netrimis') sau proiecte cu folder_nas setat — datele create de automatizare nu se pierd in tacere. Cronul (20270226b) se scoate INAINTEA acestei reveniri.
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270226a_instruiri_trimitere_nas_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270226a ROLLBACK: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270226a ROLLBACK: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270226a ROLLBACK: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270226a ROLLBACK: PLAFON_TRANZACTIE lipsa: % (cerut 5000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
END $pre$;

LOCK TABLE public.instruiri_alerte IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.instruiri_zi IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.instruiri_proiect_setari IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  IF to_regclass('public.instruiri_alerte') IS NULL OR to_regprocedure('public.fn_instruiri_trimitere_de_facut(timestamptz)') IS NULL THEN
    RAISE EXCEPTION '20270226a ROLLBACK: obiectele nu exista (neaplicata?)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_alerte) OR EXISTS (SELECT 1 FROM public.instruiri_zi WHERE trimitere_stare <> 'netrimis' OR nas_incercari > 0)
     OR EXISTS (SELECT 1 FROM public.instruiri_proiect_setari WHERE folder_nas IS NOT NULL) THEN
    RAISE EXCEPTION '20270226a ROLLBACK: exista alerte / trimiteri incepute / folder_nas setat; nimic schimbat';
  END IF;
END $stare$;

DROP FUNCTION public.fn_instruiri_trimite_manual_revendica(bigint, boolean), public.fn_instruiri_nas_esec(bigint, text), public.fn_instruiri_nas_marcheaza(bigint, text, text), public.fn_instruiri_nas_de_facut(integer),
  public.fn_instruiri_alerta_rezultat(bigint, text, text[], text), public.fn_instruiri_alerta_revendica(bigint, date, text, timestamptz), public.fn_instruiri_alerte_de_facut(timestamptz),
  public.fn_instruiri_trimitere_expira(timestamptz), public.fn_instruiri_trimitere_rezultat(bigint, text, text[], text, text), public.fn_instruiri_trimitere_revendica(bigint, timestamptz),
  public.fn_instruiri_trimitere_de_facut(timestamptz), public.fn_instruiri_destinatari_lipsa(bigint, boolean), public.fn_instruiri_destinatari(bigint, boolean), public.fn_instruiri_cale_pdf_ok(bigint, date, text);
DROP TABLE public.instruiri_alerte;
DROP INDEX public.instruiri_zi_trimitere_ix;
ALTER TABLE public.instruiri_zi DROP CONSTRAINT instruiri_zi_trimitere_curs_ck, DROP CONSTRAINT instruiri_zi_trimitere_coerent_ck, DROP CONSTRAINT instruiri_zi_trimitere_stare_ck,
  DROP COLUMN trimitere_id_extern, DROP COLUMN trimitere_eroare, DROP COLUMN trimitere_pornita_la, DROP COLUMN trimitere_stare, DROP COLUMN nas_eroare, DROP COLUMN nas_ultima_incercare, DROP COLUMN nas_incercari;
ALTER TABLE public.instruiri_proiect_setari DROP CONSTRAINT instruiri_setari_folder_nas_ck, DROP COLUMN folder_nas;

DO $post$
BEGIN
  IF to_regclass('public.instruiri_alerte') IS NOT NULL OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.instruiri_zi'::regclass AND (attname LIKE 'trimitere\_%' OR attname IN ('nas_incercari', 'nas_ultima_incercare', 'nas_eroare')) AND NOT attisdropped)
     OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.instruiri_proiect_setari'::regclass AND attname = 'folder_nas' AND NOT attisdropped)
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_instruiri\_%') <> 16 THEN
    RAISE EXCEPTION '20270226a ROLLBACK: postconditie esuata';
  END IF;
END $post$;
