-- Proba 20270311a (E3c) — fixtura: date INVENTATE (proiectele 900300 / 900302, site-urile 900301 / 900303, depozitele 900301 / 900303, tronsonul
-- 900301, tipurile de material 900301–900310, conturile 90030000-…-01 / -02 / -03). Se încarcă DOAR în tranzacția probei, încheiată cu ROLLBACK.
-- Sesiunea probei e conectată ca superuserul CLONEI doar ca să comute identitatea (SET SESSION AUTHORIZATION): conturile (auth.users / profiles /
-- employees) în context de sistem, restul ca postgres (NOSUPERUSER, ca pe producție: atribuirile și nivelul registrului cer session_user postgres);
-- RPC-urile E3 se cheamă ca API: authenticator + rolul authenticated + JWT-ul gestionarului (ca PostgREST).
RESET ROLE; RESET SESSION AUTHORIZATION;
INSERT INTO auth.users (id, email) VALUES ('90030000-0000-4000-8000-000000000001', 'proba-e3c-gestionar@proba.invalid'),
  ('90030000-0000-4000-8000-000000000002', 'proba-e3c-aprobator@proba.invalid'), ('90030000-0000-4000-8000-000000000003', 'proba-e3c-teren@proba.invalid');
INSERT INTO public.employees (id, name, department) VALUES (900301, 'PROBA GESTIONAR', 'PROBA'), (900302, 'PROBA APROBATOR', 'PROBA'), (900303, 'PROBA TEREN', 'PROBA');
INSERT INTO public.profiles (id, role, tip_cont, employee_id, is_owner) VALUES ('90030000-0000-4000-8000-000000000001', 'gestionar', 'test', 900301, false),
  ('90030000-0000-4000-8000-000000000002', 'gestionar', 'test', 900302, false), ('90030000-0000-4000-8000-000000000003', 'gestionar', 'test', 900303, false);
RESET ROLE; RESET SESSION AUTHORIZATION; SET SESSION AUTHORIZATION postgres;
SET LOCAL search_path = public, pg_temp;
INSERT INTO public.sites (id, name) VALUES (900301, 'PROBA E3C A'), (900303, 'PROBA E3C B');
INSERT INTO public.executie_proiecte (id, nume, cod_intern, site_id) VALUES (900300, 'proba E3c A', 'P-E3C-A', 900301), (900302, 'proba E3c B', 'P-E3C-B', 900303);
INSERT INTO public.logistica_depozite (id, name, cod_3litere, site_id, activ) VALUES (900301, 'Proba E3c A', 'QEA', 900301, true), (900303, 'Proba E3c B', 'QEB', 900303, true);
INSERT INTO public.executie_tronsoane (id, proiect_id, cod) VALUES (900301, 900300, 'T1');
INSERT INTO public.magazie_tipuri_material (id, nume, categorie, cheie, um_implicit, activ) VALUES
  (900301, 'Teava proba', 'teava', 'teava', 'm', true), (900302, 'Curba proba', 'fiting', 'curba', 'buc', true),
  (900303, 'Robinet proba', 'armatura', 'robinet', 'buc', true), (900304, 'Imbinare electroizolanta proba', 'armatura', 'imbinare_electroizolanta', 'buc', true),
  (900305, 'Prezoane proba', 'fiting', 'prezoane', 'buc', true), (900306, 'Flansa proba', 'fiting', 'flansa', 'buc', true),
  (900307, 'Consumabil proba', 'altele', 'consumabil', 'buc', true), (900308, 'Produs productie proba', 'fiting', 'produs_productie', 'buc', true),
  (900309, 'Tub protectie proba', 'teava', 'tub_protectie', 'm', true), (900310, 'Teu proba (inactiv)', 'fiting', 'teu', 'buc', false);
-- r2 (C17 / C18, R4 pe traseele reale de montaj): 03 = utilizatorul de teren (inginer_izometrie), 02 = MP-ul care aprobă (manager_aprobator);
-- ambii cu executie.izometrie editor, ca pe producție (fn_izo_teren_autorizat / fn_izo_birou_autorizat)
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('90030000-0000-4000-8000-000000000001', 'magazie', 'editor'),
  ('90030000-0000-4000-8000-000000000002', 'executie.izometrie', 'editor'), ('90030000-0000-4000-8000-000000000003', 'executie.izometrie', 'editor');
INSERT INTO public.izo_atribuiri (proiect_id, profile_id, rol, depozit_id, acordat_de, motiv) VALUES
  (900300, '90030000-0000-4000-8000-000000000001', 'gestionar', 900301, 'proba', 'proba E3c pe clona'),
  (900302, '90030000-0000-4000-8000-000000000001', 'gestionar', 900303, 'proba', 'proba E3c pe clona'),
  (900300, '90030000-0000-4000-8000-000000000002', 'manager_aprobator', NULL, 'proba', 'proba E3c pe clona'),
  (900300, '90030000-0000-4000-8000-000000000003', 'inginer_izometrie', NULL, 'proba', 'proba E3c pe clona');
SELECT public.fn_izo_seteaza_nivel(900300, 'stoc', 'proba E3c pe clona') AS nivel_a, public.fn_izo_seteaza_nivel(900302, 'stoc', 'proba E3c pe clona') AS nivel_b;
SELECT set_config('izo.registru_tx', '', true) IS NOT NULL AS ctx;
INSERT INTO public.izo_tronson_config (tronson_id, proiect_id, flux_montaj) VALUES (900301, 900300, false);
SELECT public.fn_izo_seteaza_flux(900301, true, 'proba E3c pe clona') AS flux;
SELECT set_config('izo.montaj_ctx', '', true) IS NOT NULL AS ctx2;
DO $f$ BEGIN
  IF public.fn_izo_nivel(900300) IS DISTINCT FROM 'stoc' OR public.fn_izo_nivel(900302) IS DISTINCT FROM 'stoc'
     OR NOT EXISTS (SELECT 1 FROM public.izo_tronson_config WHERE tronson_id = 900301 AND flux_montaj) THEN
    RAISE EXCEPTION 'FIXTURA: nivel / flux';
  END IF;
END $f$;
