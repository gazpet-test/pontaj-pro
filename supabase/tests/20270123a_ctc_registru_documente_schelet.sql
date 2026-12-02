-- Schelet LOCAL (PGlite) pentru 20270123a (CTC S0b: registrul comun + sursele extinse). NU se rulează pe nicio bază reală.
-- Se încarcă DUPĂ scheletul S0a (supabase/tests/20270122a_ctc_carte_schelet_schelet.sql: rolurile Supabase, auth.uid(), profiles / user_module_access /
-- app_modules cu constrângerile producției, employees, executie_proiecte / executie_tronsoane, tabelele CTC 20260930h VERBATIM, 20261222b, S2b) și
-- ÎNAINTEA migrării S0a 20270122a (aplicată de probă prin pașii reali ai runnerului, ca pe producție). Adaugă DOAR ce citește S0b:
--   * sud_buletine (20270114a, CREATE TABLE + indexurile VERBATIM — fără trigger-e, ca pe producție) — sursa buletin_ndt;
--   * executie_probe_presiune (20260914, CREATE TABLE VERBATIM) — sursa probe; executie_probe_tronsoane (coloanele citite: id, proiect_id, cod; fără
--     trigger-ele de proveniență, nu sunt citite) — proba legată de un document;
--   * accesul pe proiect al Execuției (20261209a): tabelul executie_acces_proiect (coloanele citite) + funcțiile de la fn_executie_acces_e_owner până la
--     fn_executie_proiect_permis VERBATIM (S0b cere amprenta corpului fn_executie_proiect_permis în $pre$);
--   * fn_sud_drept (20270114a) cu corpul VERBATIM (scheletul S0a îl ține „fals”): owner / MP-ul proiectului au dreptul pe buletine; înlocuitor DOAR
--     pentru fn_executie_pachete_acces (fals); fn_sud_drept_buletine rămâne verbatim (S2b), deci regula reală „scriere SAU (citire ȘI rubrica)” e cea probată;
--   * storage.objects (bucket_id, name, owner_id, created_at) — citit de RPC-ul scanului.
-- Limite declarate: PGlite = o conexiune, superuser; politicile storage reale nu sunt modelate (S0b nu le atinge și nu le citește).
CREATE SCHEMA storage;
CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text NOT NULL, name text NOT NULL, owner_id text,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (bucket_id, name));

-- ── 20270114a VERBATIM: tabelul buletinelor NDT (fără RLS / politici: S0b le citește doar din funcții DEFINER) ──
-- PARITATE_20270114A_INCEPUT
CREATE TABLE public.sud_buletine (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proiect_id bigint NOT NULL,
  tronson_id bigint NOT NULL,
  metoda text NOT NULL CHECK (metoda IN ('PM', 'PA-UT', 'UT', 'PT', 'RT', 'VT', 'ALTA')),
  numar text NOT NULL CHECK (btrim(numar) <> '' AND length(numar) <= 60),
  numar_cheie text NOT NULL,
  data_buletin date NOT NULL,
  firma_citita text CHECK (length(firma_citita) <= 200),
  fisier_path text NOT NULL CHECK (length(fisier_path) <= 500),
  fisier_nume text CHECK (length(fisier_nume) <= 300),
  fisier_sha256 text NOT NULL CHECK (fisier_sha256 ~ '^[0-9a-f]{64}$'),
  citiri jsonb,
  stare text NOT NULL DEFAULT 'ciorna' CHECK (stare IN ('ciorna', 'confirmat', 'anulat')),
  fortat_motiv text CHECK (fortat_motiv IS NULL OR length(btrim(fortat_motiv)) >= 3),
  versiune integer NOT NULL DEFAULT 1,
  incarcat_de uuid NOT NULL,
  incarcat_la timestamptz NOT NULL DEFAULT now(),
  confirmat_de uuid,
  confirmat_la timestamptz,
  anulat_de uuid,
  anulat_la timestamptz,
  anulat_motiv text,
  CONSTRAINT sud_buletine_stare_ck CHECK (
    (stare = 'ciorna' AND confirmat_la IS NULL AND anulat_la IS NULL)
    OR (stare = 'confirmat' AND confirmat_la IS NOT NULL AND confirmat_de IS NOT NULL AND anulat_la IS NULL)
    OR (stare = 'anulat' AND anulat_la IS NOT NULL AND anulat_de IS NOT NULL AND length(btrim(anulat_motiv)) >= 3))
);
CREATE UNIQUE INDEX sud_buletine_cheie_uq ON public.sud_buletine (tronson_id, metoda, numar_cheie, data_buletin)
  WHERE stare <> 'anulat' AND fortat_motiv IS NULL;
CREATE UNIQUE INDEX sud_buletine_fisier_uq ON public.sud_buletine (proiect_id, fisier_sha256) WHERE stare <> 'anulat';
CREATE INDEX sud_buletine_tronson_ix ON public.sud_buletine (tronson_id, stare);
-- PARITATE_20270114A_SFARSIT
ALTER TABLE public.sud_buletine ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sud_buletine FROM PUBLIC, anon, authenticated, service_role;

-- ── 20260914 VERBATIM: arhiva fișierelor probelor de presiune ──
-- PARITATE_20260914_INCEPUT
CREATE TABLE IF NOT EXISTS public.executie_probe_presiune (
  id            bigserial PRIMARY KEY,
  proiect_id    bigint NOT NULL REFERENCES public.executie_proiecte(id) ON DELETE CASCADE,
  denumire      text NOT NULL,
  data_efectuare date,
  fisier_path   text,
  fisier_nume   text,
  observatii    text,
  created_by    uuid REFERENCES public.profiles(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
-- PARITATE_20260914_SFARSIT
ALTER TABLE public.executie_probe_presiune ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.executie_probe_tronsoane (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  cod text NOT NULL CHECK (cod ~ '^P[0-9]{1,3}[A-Z]?$'), km_de_la_m integer NOT NULL, km_pana_la_m integer NOT NULL, stare text NOT NULL DEFAULT 'activ');
ALTER TABLE public.executie_probe_tronsoane ENABLE ROW LEVEL SECURITY;

-- ── 20261209a: accesul pe proiect al Execuției (tabelul cu coloanele citite + funcțiile VERBATIM) ──
CREATE TABLE public.executie_acces_proiect (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, profile_id uuid NOT NULL REFERENCES public.profiles(id),
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id), nivel text NOT NULL CHECK (nivel IN ('viewer', 'editor')), UNIQUE (profile_id, proiect_id));
ALTER TABLE public.executie_acces_proiect ENABLE ROW LEVEL SECURITY;
-- PARITATE_20261209A_INCEPUT
CREATE FUNCTION public.fn_executie_acces_e_owner() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_owner IS TRUE)
$f$;
-- r6: regula pe un CONT DAT (o singură definiție, L19). Variantele pe apelant de mai jos (auth.uid()) o cheamă cu auth.uid(); clasificatorul
-- Inboxului AI (edge, service_role, fără JWT) o folosește prin fn_executie_acces_candidati(cont) pentru contul care a urcat documentul.
-- Fără SECURITY DEFINER și fără EXECUTE pentru clienți: se cheamă doar din funcțiile DEFINER ale migrării (rulează ca proprietarul lor).
-- adevărat = contul NU e restrâns pe proiect (owner sau cont fără niciun rând). Cont NULL = fals (L08).
-- Varianta B (bifă explicită „restrâns”) se schimbă DOAR aici: „cont fără bifă” în loc de „cont fără rânduri”.
CREATE FUNCTION public.fn_executie_acces_nerestrans_cont(p_profile uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$
  SELECT p_profile IS NOT NULL
    AND (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_profile AND p.is_owner IS TRUE)
         OR NOT EXISTS (SELECT 1 FROM public.executie_acces_proiect a WHERE a.profile_id = p_profile))
$f$;
-- proiectele listate pentru cont (scriere = doar cele 'editor'); gol = niciunul (NU „toate”: „toate” e doar nerestrans)
CREATE FUNCTION public.fn_executie_acces_lista_cont(p_profile uuid, p_scriere boolean) RETURNS bigint[]
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$
  SELECT coalesce(array_agg(a.proiect_id ORDER BY a.proiect_id), '{}'::bigint[])
    FROM public.executie_acces_proiect a
   WHERE p_profile IS NOT NULL AND p_scriere IS NOT NULL AND a.profile_id = p_profile
     AND (p_scriere IS FALSE OR a.nivel = 'editor')
$f$;
-- adevărat = apelantul NU e restrâns pe proiect. Fără auth.uid() = fals (L08).
CREATE FUNCTION public.fn_executie_acces_nerestrans() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT coalesce(public.fn_executie_acces_nerestrans_cont(auth.uid()), false)
$f$;
-- proiectele listate pentru apelant; fără auth.uid() = gol. r8: INTERNĂ (întoarce id-uri; fără EXECUTE pentru clienți — politicile și
-- UI-ul folosesc predicatele boolean; contul își vede lista în executie_acces_proiect, pe rândurile proprii)
CREATE FUNCTION public.fn_executie_acces_lista(p_scriere boolean) RETURNS bigint[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT public.fn_executie_acces_lista_cont(auth.uid(), p_scriere)
$f$;
-- regula pe un proiect: pentru RPC-uri, trigger-e, funcțiile de drept și UI
CREATE FUNCTION public.fn_executie_proiect_permis(p_proiect bigint, p_scriere boolean DEFAULT false) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT p_scriere IS NOT NULL
    AND (public.fn_executie_acces_nerestrans()
         OR (p_proiect IS NOT NULL AND p_proiect = ANY (public.fn_executie_acces_lista(p_scriere))))
$f$;
-- PARITATE_20261209A_SFARSIT
REVOKE ALL ON FUNCTION public.fn_executie_acces_e_owner(), public.fn_executie_acces_nerestrans_cont(uuid), public.fn_executie_acces_lista_cont(uuid, boolean),
  public.fn_executie_acces_nerestrans(), public.fn_executie_acces_lista(boolean), public.fn_executie_proiect_permis(bigint, boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_executie_proiect_permis(bigint, boolean) TO authenticated;

-- ── fn_sud_drept: corpul 20270114a VERBATIM (scheletul S0a îl ținea „fals”): owner / MP-ul proiectului (scriere) — calea pe care o folosește dry-run-ul,
--    identică pe clonă; fn_executie_pachete_acces = corpul 20261029a VERBATIM (citirea pe buletine: owner / modulul executie / modulul ctc EXACT) ──
-- PARITATE_20261029A_INCEPUT
CREATE OR REPLACE FUNCTION public.fn_executie_pachete_acces(p_scriere boolean)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_owner = true)
    OR EXISTS (SELECT 1 FROM public.user_module_access u
               WHERE u.profile_id = auth.uid()
                 AND u.module = ANY (CASE WHEN p_scriere THEN ARRAY['executie'] ELSE ARRAY['executie', 'ctc'] END))
  )
$$;
-- PARITATE_20261029A_SFARSIT
-- PARITATE_20270114A_DREPT_INCEPUT
CREATE OR REPLACE FUNCTION public.fn_sud_drept(p_proiect bigint, p_nivel text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT coalesce(auth.uid() IS NOT NULL AND p_proiect IS NOT NULL AND p_nivel IN ('citire', 'export', 'scriere') AND (
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_owner IS TRUE)
    OR (p_nivel IN ('scriere', 'export')
        AND EXISTS (SELECT 1 FROM public.profiles p JOIN public.executie_proiecte e ON e.id = p_proiect
                     WHERE p.id = auth.uid() AND p.employee_id IS NOT NULL AND e.mp_employee_id IS NOT NULL
                       AND p.employee_id::bigint = e.mp_employee_id::bigint)
        AND public.fn_executie_proiect_permis(p_proiect, true))
    OR (p_nivel = 'export' AND public.fn_executie_pachete_acces(true) AND public.fn_executie_proiect_permis(p_proiect, true))
    OR (p_nivel = 'citire' AND public.fn_executie_pachete_acces(false) AND public.fn_executie_proiect_permis(p_proiect, false))
  ), false)
$f$;
-- PARITATE_20270114A_DREPT_SFARSIT
REVOKE ALL ON FUNCTION public.fn_sud_drept(bigint, text) FROM PUBLIC, anon, service_role;
