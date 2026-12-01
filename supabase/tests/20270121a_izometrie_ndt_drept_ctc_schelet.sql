-- Schelet LOCAL (PGlite) pentru 20270121a (CTC S2b: dreptul responsabilului CTC pe buletinele NDT, rubrica „Responsabili CTC”). NU se rulează pe nicio bază reală.
-- Se încarcă DUPĂ supabase/tests/20270114a_…_schelet.sql, 20270115b_…_schelet.sql și 20270116a_…_schelet.sql, ÎNAINTEA aplicării migrărilor
-- 20270114a / 20270115b / 20270116a / 20270120a (proba le aplică ca runnerul), ca baza să fie „producția de după 20270120a”.
-- Adaugă DOAR ce citește în plus 20270121a din afara scheletelor de mai sus:
--   * _hr_azi(): ziua de business Europe/Bucharest (20261018a), copie VERBATIM (proba verifică textul și md5 b4ab0dd33f1f608407aa6d6f29d4ed04 pe
--     prosrc) — chemată de fn_sud_drept_buletine (rândul activ intrat în vigoare) și de RPC-urile rubricii (de_la implicit, pana_la la retragere).
-- Tabelul ctc_responsabili NU e aici: îl creează migrarea (proba verifică că nu există înainte). employees (id integer, name) și profiles
-- (id uuid, is_owner, employee_id bigint) sunt în scheletul 20270114a cu tipurile din producție; constrângerile suplimentare ale producției
-- (employees.department NOT NULL, profiles.role, o fișă = un cont, app_modules) le pune dry-run-ul din scripts/pglite/fixturi/.
-- Neaduse (limite declarate): registrul deciziilor HR (20261018a) — 20270121a r3 nu îl mai citește (varianta r1–r2 cu decizia CTC_QC e înlocuită de rubrică).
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
