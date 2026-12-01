-- Schelet LOCAL (PGlite) pentru 20270121a (CTC S2b: dreptul responsabilului CTC pe buletinele NDT). NU se rulează pe nicio bază reală.
-- Se încarcă DUPĂ supabase/tests/20270114a_…_schelet.sql, 20270115b_…_schelet.sql și 20270116a_…_schelet.sql, ÎNAINTEA aplicării migrărilor
-- 20270114a / 20270115b / 20270116a / 20270120a (proba le aplică ca runnerul), ca baza să fie „producția de după 20270120a”.
-- Adaugă DOAR ce citește în plus 20270121a din registrul deciziilor HR (20261018a):
--   * hr_decizii_tipuri: coloanele citite (cod, nivel) + cele cerute de CHECK-urile și NOT NULL-urile care contează pentru rândul CTC_QC; seed-ul
--     tipului CTC_QC EXACT ca pe producție (nivel 'proiect', rol_cod 'responsabil_cq', fără camp_efect) + MP (pentru contrast);
--   * hr_decizii: coloanele citite de fn_sud_drept_buletine (tip_cod, nivel, employee_id integer, proiect_id bigint, stare, data_efect,
--     data_efect_pana) cu TIPURILE din 20261018a + coloanele / CHECK-urile pe care fixturile dry-run-ului le lovesc pe clonă (serie, an, numar,
--     numar_sufix, origine, eticheta_functie, versiune, snapshot, avertismente, creat_de NOT NULL DEFAULT auth.uid(), UNIQUE (serie, an, numar,
--     numar_sufix), (stare = 'draft') = (numar IS NULL), (nivel = 'proiect') = (proiect_id IS NOT NULL)); RLS activ, citire pentru authenticated
--     (pe producție politicile 20261018a sunt mai fine — funcția DEFINER le ocolește oricum, limită declarată);
--   * _hr_azi(): copie VERBATIM din 20261018a (proba verifică textul și md5 b4ab0dd33f1f608407aa6d6f29d4ed04 pe prosrc).
-- Neaduse (limite declarate): triggerele hr_decizii (imuabilitate / revocare / versiune / jurnal — pe producție cel de imuabilitate lasă postgres să
-- scrie direct, deci fixturile dry-run-ului trec acolo la fel), hr_decizii_evenimente, hr_decizii_semnatari / autorizații, RPC-urile registrului.
DO $s$
BEGIN
  IF to_regclass('public.sud_buletine') IS NOT NULL OR to_regclass('public.hr_decizii') IS NOT NULL OR to_regprocedure('public._hr_azi()') IS NOT NULL
     OR to_regclass('public.executie_proiecte') IS NULL OR to_regclass('public.employees') IS NULL OR to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'schelet 20270121a: se incarca dupa scheletele 20270114a / 20270115b / 20270116a si INAINTEA migrarilor (sud_ / hr_decizii nu trebuie sa existe)';
  END IF;
END $s$;

CREATE TABLE public.hr_decizii_tipuri (
  cod text PRIMARY KEY,
  denumire text NOT NULL,
  eticheta_functie text NOT NULL,
  nivel text NOT NULL CHECK (nivel IN ('proiect','firma','ambele')),
  camp_efect text CHECK (camp_efect IN ('rte_employee_id','rts_employee_id','mp_employee_id','sef_santier_employee_id')),
  rol_cod text,
  unic_activ boolean NOT NULL DEFAULT true,
  activ boolean NOT NULL DEFAULT true
);
CREATE TABLE public.hr_decizii (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  serie text NOT NULL DEFAULT 'HR' CHECK (serie IN ('HR','carte_tehnica')),
  an int, numar int, numar_sufix text NOT NULL DEFAULT '',
  origine text NOT NULL DEFAULT 'platforma' CHECK (origine IN ('platforma','import','rezervare')),
  tip_cod text NOT NULL REFERENCES public.hr_decizii_tipuri(cod),
  eticheta_functie text NOT NULL,
  nivel text NOT NULL CHECK (nivel IN ('proiect','firma')),
  employee_id int REFERENCES public.employees(id),
  persoana_nume text,
  proiect_id bigint REFERENCES public.executie_proiecte(id),
  data_emitere date, data_efect date, data_efect_pana date,
  versiune int NOT NULL DEFAULT 1,
  snapshot jsonb NOT NULL DEFAULT '{}',
  avertismente jsonb NOT NULL DEFAULT '[]',
  stare text NOT NULL DEFAULT 'draft' CHECK (stare IN ('draft','emisa','semnata','anulata','revocata','inlocuita')),
  creat_de uuid NOT NULL DEFAULT auth.uid(), creat_la timestamptz NOT NULL DEFAULT now(),
  UNIQUE (serie, an, numar, numar_sufix),
  CHECK ((stare = 'draft') = (numar IS NULL)),
  CHECK ((numar IS NULL) = (an IS NULL)),
  CHECK (numar_sufix = '' OR origine = 'import'),
  CHECK ((nivel = 'proiect') = (proiect_id IS NOT NULL))
);
ALTER TABLE public.hr_decizii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_decizii_tipuri ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hr_decizii, public.hr_decizii_tipuri FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.hr_decizii_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.hr_decizii, public.hr_decizii_tipuri TO authenticated, service_role;
CREATE POLICY hr_decizii_citire_schelet ON public.hr_decizii FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY hr_decizii_tipuri_citire_schelet ON public.hr_decizii_tipuri FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);

-- PARITATE_20261018A_INCEPUT
CREATE FUNCTION public._hr_azi() RETURNS date
LANGUAGE sql STABLE SET search_path = public, pg_temp
AS $f$ SELECT (now() AT TIME ZONE 'Europe/Bucharest')::date $f$;
-- PARITATE_20261018A_SFARSIT
REVOKE ALL ON FUNCTION public._hr_azi() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public._hr_azi() TO authenticated;

-- nomenclatorul: CTC_QC (seed-ul 20261018a: 'Responsabil CTC / CQ / AQ', nivel proiect, rol_cod responsabil_cq, FĂRĂ camp_efect) + MP (are camp_efect)
INSERT INTO public.hr_decizii_tipuri (cod, denumire, eticheta_functie, nivel, camp_efect, rol_cod, unic_activ) VALUES
  ('CTC_QC', 'Responsabil CTC / CQ / AQ', 'Responsabil CTC', 'proiect', NULL, 'responsabil_cq', true),
  ('MP', 'Manager de proiect', 'Manager Proiect', 'proiect', 'mp_employee_id', 'manager_proiect', true),
  ('REVOCARE', 'Revocare', 'Revocare', 'proiect', NULL, NULL, false);
