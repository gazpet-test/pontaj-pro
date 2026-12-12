-- Version 20270223120001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 (ca migrarea).
-- Revenirea 20270223a: șterge cele 5 tabele noi, funcția și cele 6 coloane de pe executie_proiecte.
-- REFUZ (nimic schimbat) dacă vreo tabelă nouă conține rânduri, sau dacă o coloană nouă de pe proiecte nu mai e pe implicit
-- (cod_transgaz / isu_text / supraveghetor / contoare / instruiri_active setate) — datele introduse de oameni nu se pierd în tăcere.
DO $pre$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270223a_instruiri_zilnice_baza_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270223a ROLLBACK: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270223a ROLLBACK: armare persistenta refuzata';
  END IF;
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.instruiri_prezenta') IS NULL OR to_regclass('public.instruiri_zi') IS NULL OR to_regclass('public.instruiri_zi_doc') IS NULL
     OR to_regclass('public.instruiri_semnatura_invitatii') IS NULL OR to_regclass('public.instruiri_scanuri') IS NULL THEN
    RAISE EXCEPTION '20270223a ROLLBACK: migrarea nu e aplicata (tabele lipsa)';
  END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_prezenta) OR EXISTS (SELECT 1 FROM public.instruiri_zi) OR EXISTS (SELECT 1 FROM public.instruiri_zi_doc)
     OR EXISTS (SELECT 1 FROM public.instruiri_semnatura_invitatii) OR EXISTS (SELECT 1 FROM public.instruiri_scanuri) THEN
    RAISE EXCEPTION '20270223a ROLLBACK: tabelele noi contin randuri; nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.executie_proiecte WHERE instruiri_active OR supraveghetor_employee_id IS NOT NULL OR cod_transgaz IS NOT NULL
               OR isu_text IS NOT NULL OR instruiri_nr_permis <> 1 OR instruiri_nr_pv <> 1) THEN
    RAISE EXCEPTION '20270223a ROLLBACK: coloanele noi de pe proiecte au valori setate; nimic schimbat';
  END IF;
END $pre$;

DROP FUNCTION public.fn_instruiri_aloca_numar(bigint, text);
DROP TABLE public.instruiri_scanuri;
DROP TABLE public.instruiri_semnatura_invitatii;
DROP TABLE public.instruiri_zi_doc;
DROP TABLE public.instruiri_zi;
DROP TABLE public.instruiri_prezenta;
ALTER TABLE public.executie_proiecte
  DROP CONSTRAINT executie_proiecte_instruiri_nr_ck,
  DROP COLUMN instruiri_active,
  DROP COLUMN supraveghetor_employee_id,
  DROP COLUMN cod_transgaz,
  DROP COLUMN isu_text,
  DROP COLUMN instruiri_nr_permis,
  DROP COLUMN instruiri_nr_pv;

DO $post$
BEGIN
  IF to_regclass('public.instruiri_zi') IS NOT NULL OR to_regclass('public.instruiri_prezenta') IS NOT NULL
     OR to_regprocedure('public.fn_instruiri_aloca_numar(bigint,text)') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.executie_proiecte'::regclass AND NOT attisdropped
                  AND attname IN ('instruiri_active', 'supraveghetor_employee_id', 'cod_transgaz', 'isu_text', 'instruiri_nr_permis', 'instruiri_nr_pv')) THEN
    RAISE EXCEPTION '20270223a ROLLBACK: postconditie esuata';
  END IF;
END $post$;
