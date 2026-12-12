-- Version 20270223120001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 2000 (fara amprenta globala, ca revenirile 20270220a).
-- Revenirea 20270223a: șterge cele 5 tabele noi, funcția și cele 6 coloane de pe executie_proiecte.
-- REFUZ (nimic schimbat) dacă vreo tabelă nouă conține rânduri, sau dacă o coloană nouă de pe proiecte nu mai e pe implicit
-- (cod_transgaz / isu_text / supraveghetor / contoare / instruiri_active setate) — datele introduse de oameni nu se pierd în tăcere.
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
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270223a ROLLBACK: porti Izometrie invalide inainte de migrare: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- Lock-urile ÎNAINTEA verificării „tabele goale” (L06 / L14): după lock, nimeni nu mai poate scrie între verificare și DROP; statice, câte unul pe linie
LOCK TABLE public.executie_proiecte IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.instruiri_scanuri IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.instruiri_zi_doc IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.instruiri_prezenta IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.instruiri_semnatura_invitatii IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.instruiri_zi IN ACCESS EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  IF EXISTS (SELECT 1 FROM public.instruiri_prezenta) OR EXISTS (SELECT 1 FROM public.instruiri_zi) OR EXISTS (SELECT 1 FROM public.instruiri_zi_doc)
     OR EXISTS (SELECT 1 FROM public.instruiri_semnatura_invitatii) OR EXISTS (SELECT 1 FROM public.instruiri_scanuri) THEN
    RAISE EXCEPTION '20270223a ROLLBACK: tabelele noi contin randuri; nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.executie_proiecte WHERE instruiri_active OR supraveghetor_employee_id IS NOT NULL OR cod_transgaz IS NOT NULL
               OR isu_text IS NOT NULL OR instruiri_nr_permis <> 1 OR instruiri_nr_pv <> 1) THEN
    RAISE EXCEPTION '20270223a ROLLBACK: coloanele noi de pe proiecte au valori setate; nimic schimbat';
  END IF;
END $stare$;

DROP FUNCTION public.fn_instruiri_rezerva_numere(bigint);
-- politica DELETE a dosarului citeste documentele: scoasa inaintea tabelelor (altfel DROP TABLE refuza: dependenta)
DROP POLICY instruiri_zi_del ON public.instruiri_zi;
DROP TRIGGER trg_instruiri_contoare_garda ON public.executie_proiecte;
DROP FUNCTION public.fn_instruiri_contoare_garda();
-- tabelele de mai jos poarta triggerele de garda; functiile lor se scot dupa tabele
DROP TABLE public.instruiri_scanuri;
DROP TABLE public.instruiri_semnatura_invitatii;
DROP TABLE public.instruiri_zi_doc;
DROP TABLE public.instruiri_zi;
DROP TABLE public.instruiri_prezenta;
DROP FUNCTION public.fn_instruiri_zi_garda();
DROP FUNCTION public.fn_instruiri_prezenta_garda();
DROP FUNCTION public.fn_instruiri_doc_garda();
ALTER TABLE public.executie_proiecte
  DROP CONSTRAINT executie_proiecte_instruiri_nr_ck,
  DROP COLUMN instruiri_active,
  DROP COLUMN supraveghetor_employee_id,
  DROP COLUMN cod_transgaz,
  DROP COLUMN isu_text,
  DROP COLUMN instruiri_nr_permis,
  DROP COLUMN instruiri_nr_pv;

-- Ritualul porților Izometrie (executie_proiecte e amprentat): ștampilele calculate după schimbarea inversă, apoi POST verde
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
  IF to_regclass('public.instruiri_zi') IS NOT NULL OR to_regclass('public.instruiri_prezenta') IS NOT NULL
     OR to_regprocedure('public.fn_instruiri_rezerva_numere(bigint)') IS NOT NULL OR to_regprocedure('public.fn_instruiri_contoare_garda()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.executie_proiecte'::regclass AND NOT attisdropped
                  AND attname IN ('instruiri_active', 'supraveghetor_employee_id', 'cod_transgaz', 'isu_text', 'instruiri_nr_permis', 'instruiri_nr_pv')) THEN
    RAISE EXCEPTION '20270223a ROLLBACK: postconditie esuata';
  END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270223a ROLLBACK: porti Izometrie invalide dupa revenire: %', public.fn_izo_porti_lipsa();
  END IF;
END $post$;
