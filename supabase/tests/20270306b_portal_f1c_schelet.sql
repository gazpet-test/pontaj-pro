-- Schelet SUPLIMENTAR de proba pentru 20270306b (portal angajat F1c) - NU se aplica pe nicio baza reala.
-- Se aplica dupa supabase/tests/20270305a_portal_f1a_schelet.sql (harness-ul: scripts/pglite/portal_f1c_baza.mjs).
-- Coloanele PII din employees citite de F1c (forma din 20261117a: data_nasterii date, cnp text) si portal_provisioning in forma din
-- 20261119a (coloane, CHECK-uri, unicitati, FK-uri, RLS, fara drepturi client). fn_portal_cont_pregateste se ia VERBATIM din 20261119a
-- de harness (nu e copiata aici).
ALTER TABLE public.employees ADD COLUMN data_nasterii date, ADD COLUMN cnp text;

CREATE TABLE public.portal_provisioning (
 provisioning_id uuid PRIMARY KEY,
 employee_id integer NOT NULL,
 email_calculat text NOT NULL UNIQUE CHECK (email_calculat ~ '^[a-z0-9]+([.][a-z0-9]+)*@teren[.]gazpet[.]ro$'),
 stare text NOT NULL CHECK (stare IN ('rezervat','creat','finalizat','anulat')),
 cerut_de uuid NOT NULL, cerut_la timestamptz NOT NULL DEFAULT clock_timestamp(),
 payload_sha256 bytea NOT NULL CHECK (octet_length(payload_sha256)=32),
 auth_user_id uuid UNIQUE,
 CHECK ((stare='rezervat' AND auth_user_id IS NULL) OR stare='anulat'
   OR (stare IN ('creat','finalizat') AND auth_user_id IS NOT NULL))
);
CREATE UNIQUE INDEX portal_provisioning_employee_deschis ON public.portal_provisioning(employee_id)
 WHERE stare IN ('rezervat','creat');
ALTER TABLE public.portal_provisioning
 ADD CONSTRAINT portal_provisioning_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id),
 ADD CONSTRAINT portal_provisioning_auth_user_id_fkey FOREIGN KEY (auth_user_id) REFERENCES auth.users(id);
ALTER TABLE public.portal_provisioning ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.portal_provisioning FROM PUBLIC, anon, authenticated, service_role, teren, supabase_auth_admin;
