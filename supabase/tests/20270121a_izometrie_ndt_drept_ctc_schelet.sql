-- Schelet LOCAL (PGlite) pentru 20270121a (CTC S2b: dreptul responsabilului CTC pe buletinele NDT, rubrica „Responsabili CTC”). NU se rulează pe nicio bază reală.
-- Se încarcă DUPĂ supabase/tests/20270114a_…_schelet.sql, 20270115b_…_schelet.sql și 20270116a_…_schelet.sql, ÎNAINTEA aplicării migrărilor
-- 20270114a / 20270115b / 20270116a / 20270120a (proba le aplică ca runnerul), ca baza să fie „producția de după 20270120a”.
-- Adaugă DOAR ce citește în plus 20270121a din afara scheletelor de mai sus:
--   * _hr_azi(): ziua de business Europe/Bucharest (20261018a), copie VERBATIM (proba verifică textul și md5 b4ab0dd33f1f608407aa6d6f29d4ed04 pe
--     prosrc) — chemată de fn_sud_drept_buletine (rândul activ intrat în vigoare) și de RPC-urile rubricii (de_la implicit, pana_la la retragere).
-- Tabelul ctc_responsabili NU e aici: îl creează migrarea (proba verifică că nu există înainte). employees (id integer, name) și profiles
-- (id uuid, is_owner, employee_id bigint) sunt în scheletul 20270114a cu tipurile din producție; constrângerile suplimentare ale producției
-- (employees.department NOT NULL, profiles.role, o fișă = un cont, app_modules) le pune dry-run-ul din scripts/pglite/fixturi/.
--   * executie_pachete_lansare aliniat la PRODUCȚIE (dumpul schemei clonei; proba clonei din 01.12.2026 a picat pe fixtura dry-run-ului, care scria
--     coloana „cod” a scheletului 20270114a, inexistentă pe producție): fără „cod”, proiect_id / tronson_id NOT NULL, km_start_m integer, revizie
--     NOT NULL DEFAULT 0, updated_at NOT NULL, coloanele lipsă cu tipurile / valorile implicite / CHECK-urile / FK-urile producției, indexul unic
--     (proiect_id, numar_document, revizie). Proba verifică lista coloanelor față de lista scrisă de mână din dump.
-- Neaduse (limite declarate): registrul deciziilor HR (20261018a) — 20270121a r3 nu îl mai citește (varianta r1–r2 cu decizia CTC_QC e înlocuită de rubrică);
-- triggerele producției pe executie_pachete_lansare (numerotarea documentului, gărzile Izometrie, garda accesului) — dry-run-ul nu citește coloanele derivate.
DO $s$
BEGIN
  IF to_regclass('public.sud_buletine') IS NOT NULL OR to_regclass('public.ctc_responsabili') IS NOT NULL OR to_regprocedure('public._hr_azi()') IS NOT NULL
     OR to_regclass('public.executie_proiecte') IS NULL OR to_regclass('public.employees') IS NULL OR to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'schelet 20270121a: se incarca dupa scheletele 20270114a / 20270115b / 20270116a si INAINTEA migrarilor (sud_ / ctc_responsabili nu trebuie sa existe)';
  END IF;
END $s$;

-- PARITATE_20261018A_INCEPUT
CREATE FUNCTION public._hr_azi() RETURNS date
LANGUAGE sql STABLE SET search_path = public, pg_temp
AS $f$ SELECT (now() AT TIME ZONE 'Europe/Bucharest')::date $f$;
-- PARITATE_20261018A_SFARSIT
REVOKE ALL ON FUNCTION public._hr_azi() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public._hr_azi() TO authenticated;

-- PARITATE_PACHETE_INCEPUT (executie_pachete_lansare ca pe producție; scheletul 20270114a + 20270115b îl lasă cu „cod” și km_start_m numeric)
ALTER TABLE public.executie_pachete_lansare DROP COLUMN cod;
ALTER TABLE public.executie_pachete_lansare ALTER COLUMN proiect_id SET NOT NULL, ALTER COLUMN tronson_id SET NOT NULL,
  ALTER COLUMN km_start_m TYPE integer, ALTER COLUMN revizie SET DEFAULT 0, ALTER COLUMN revizie SET NOT NULL, ALTER COLUMN updated_at SET NOT NULL,
  ADD COLUMN numar_document integer, ADD COLUMN parent_pachet_id bigint REFERENCES public.executie_pachete_lansare(id),
  ADD COLUMN legare_de_pachet_id bigint REFERENCES public.executie_pachete_lansare(id), ADD COLUMN data_lansare date,
  ADD COLUMN respins_la timestamptz, ADD COLUMN respins_motiv text, ADD COLUMN nr_tevi integer NOT NULL DEFAULT 0,
  ADD COLUMN total_lungime_m numeric(10,2) NOT NULL DEFAULT 0, ADD COLUMN nr_pending_sant integer NOT NULL DEFAULT 0, ADD COLUMN observatii text,
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(), ADD COLUMN tip_pachet text NOT NULL DEFAULT 'lansare_conducta',
  ADD COLUMN status text NOT NULL DEFAULT 'draft', ADD COLUMN trimis_aprobare_la timestamptz, ADD COLUMN aprobat_la timestamptz,
  ADD COLUMN aprobat_de text, ADD COLUMN pdf_aprobare_path text, ADD COLUMN pdf_aprobare_nume text,
  ADD CONSTRAINT executie_pachete_lansare_status_check CHECK (status = ANY (ARRAY['draft', 'trimis_aprobare', 'aprobat', 'respins', 'lansat', 'finalizat'])),
  ADD CONSTRAINT executie_pachete_lansare_tip_pachet_check CHECK (tip_pachet = ANY (ARRAY['lansare_conducta', 'lansare_sant', 'final_tronson']));
CREATE UNIQUE INDEX uq_pachete_lansare_doc ON public.executie_pachete_lansare (proiect_id, numar_document, revizie);
-- PARITATE_PACHETE_SFARSIT
