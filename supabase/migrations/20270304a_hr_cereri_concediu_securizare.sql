-- Version 20270304100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270304a - HR: securizarea public.hr_cereri_concediu (PR separat, INAINTEA portalului; planul: docs/HR/SECURIZARE_CONCEDII_PLAN.md, PR #1449).
--   Restrange citirea cererilor de concediu la HR / owner si muta toate scrierile din ecran pe RPC-uri cu dreptul verificat in BD.
-- Ce face (o tranzactie; tranzactia o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   * public.fn_concediu_este_hr(p_uid DEFAULT auth.uid()): predicatul UNIC "HR" (L19) = profiles.is_owner SAU user_module_access cu
--     module = 'hr' si access_level IN ('editor', 'admin') (NU hr.*, NU viewer; decizia owner-ului). Raspunde DOAR pentru apelantul insusi
--     (p_uid = auth.uid()), ca un cont logat sa nu poata sonda alte conturi (L08).
--   * politici: hr_cereri_sel / _upd / _ins scoase; hr_cereri_sel_hr (SELECT, authenticated, doar HR / owner). Nicio politica de scriere.
--     authenticated pierde INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN (ramane SELECT). service_role / postgres: neatinse.
--     RLS ramane activ FARA FORCE: functiile DEFINER ale cron-ului (fn_concediu_consolidare / _reconciliere / _autogen, proprietar postgres =
--     proprietarul tabelului) scriu si citesc ca inainte; edge-ul concediu-mobil (service_role) neafectat.
--   * public.hr_cereri_concediu_jurnal: jurnal append-only (RLS + citire doar HR / owner; fara drept de scriere pentru clienti; trigger care
--     refuza UPDATE / DELETE / TRUNCATE pe orice cale, inclusiv proprietarul). Il scriu DOAR RPC-urile de mai jos.
--   * RPC-uri DEFINER (identitatea = auth.uid(), niciodata un parametru; dreptul verificat primul; lock pe cerere; jurnal):
--     fn_concediu_hr_creeaza, fn_concediu_hr_semneaza, fn_concediu_hr_respinge, fn_concediu_hr_actualizeaza_perioada,
--     fn_concediu_hr_seteaza_fisier, fn_concediu_hr_sterge, fn_concediu_hr_sterge_import_esuat (compensarea importului scanat: sterge doar
--     cererea neatinsa a apelantului) (+ fn_concediu_hr_valideaza_perioada, interna, o singura definitie a validarii).
-- Ce NU face: nimic din portal (versiune, rutarea la manager, observatii), nu schimba datele existente, nu atinge edge-ul / tokenurile,
--   nu schimba fn_concediu_consolidare / _reconciliere / _autogen (doar le verifica existenta, DEFINER, proprietarul).
-- Ordinea lock-urilor (L06), aceeasi in toate RPC-urile care scriu: (1) randul cererii FOR UPDATE (sau randul nou la creare) ->
--   (2) INSERT in jurnal. Implicit: FK-urile iau KEY SHARE pe employees / profiles. Migrarea: ACCESS EXCLUSIVE pe hr_cereri_concediu.
-- Refuzuri: 42501 = fara drept (HTTP 403); PT400 / PT404 / PT409 = date invalide / cerere inexistenta / conflict de stare (HTTP 400 / 404 / 409,
--   refuz cert, nimic scris); mesajul = codul, HINT = textul pentru om.
-- Fisa de securitate a-e (RPC-uri, nu automatizari): (a) nu citesc continut extern; (b) scriu doar hr_cereri_concediu + jurnalul; nu trimit
--   mesaje, nu ating bani / drepturi; (c) DEFINER cu cale fixa, identitatea = auth.uid(); (d) doar authenticated, cu dreptul HR verificat in
--   corp; (e) fiecare scriere = gestul explicit al unui om HR in ecran.
-- Preflight (sub lock): starea EXACTA citita pe productie 19.12.2026 (coordonatoarea): RLS activ fara FORCE, proprietar postgres, cele 3
--   politici vechi exact, drepturile exacte ale authenticated / anon / PUBLIC, singurul trigger trg_hr_cereri_touch, coloanele folosite,
--   niciun view peste tabel, functiile care il numesc = doar cele ale cron-ului (DEFINER, postgres). Orice abatere = refuz, nimic schimbat.
-- Revenire: supabase/revenire/20270304a_hr_cereri_concediu_securizare_ROLLBACK.sql (politicile si drepturile vechi exact; jurnalul se
--   pastreaza redenumit daca are randuri). Atentie la ordine: intai ecranul vechi, apoi revenirea BD (ecranul nou cheama RPC-urile).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270304a_hr_cereri_concediu_securizare:' || txid_current() THEN
    RAISE EXCEPTION '20270304a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270304a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270304a: necesita READ COMMITTED';
  END IF;
  -- ACCESS EXCLUSIVE pe hr_cereri_concediu (politici, drepturi): nu sta la coada in spatele unor tranzactii lungi
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;

DO $stare$ BEGIN
  IF to_regclass('public.hr_cereri_concediu_jurnal') IS NOT NULL
     OR to_regprocedure('public.fn_concediu_este_hr(uuid)') IS NOT NULL
     OR to_regprocedure('public.fn_concediu_jurnal_doar_adaugare()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 15) = 'fn_concediu_hr_')
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polname IN ('hr_cereri_sel_hr', 'hr_cereri_jurnal_sel_hr')) THEN
    RAISE EXCEPTION '20270304a: obiectele exista deja (aplicata?)';
  END IF;
  IF to_regclass('public.hr_cereri_concediu') IS NULL OR to_regclass('public.profiles') IS NULL OR to_regclass('public.user_module_access') IS NULL
     OR to_regclass('public.employees') IS NULL OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION '20270304a: lipsesc obiectele de baza';
  END IF;
END $stare$;

-- L14: lock-ul INAINTEA verificarii starii exacte (politicile / drepturile nu se mai pot schimba intre verificare si inlocuire)
LOCK TABLE public.hr_cereri_concediu IN ACCESS EXCLUSIVE MODE;

DO $pre$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.hr_cereri_concediu'::regclass AND c.relkind = 'r'
                   AND c.relrowsecurity AND NOT c.relforcerowsecurity AND pg_get_userbyid(c.relowner) = 'postgres') THEN
    RAISE EXCEPTION '20270304a: hr_cereri_concediu nu e tabelul lui postgres cu RLS activ fara FORCE - nimic schimbat';
  END IF;
  -- coloanele citite / scrise de RPC-uri (forma din productie, 19.12.2026)
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname COLLATE "C") FROM pg_attribute a
       WHERE a.attrelid = 'public.hr_cereri_concediu'::regclass AND NOT a.attisdropped
         AND a.attname IN ('id', 'employee_id', 'an', 'data_start', 'data_sfarsit', 'nr_zile_lucratoare', 'aprobator_id', 'status', 'semnat_mp_de',
                           'semnat_hr_de', 'motiv_respingere', 'pdf_path', 'scan_path', 'sursa', 'observatii'))
     IS DISTINCT FROM 'an:integer,aprobator_id:uuid,data_sfarsit:date,data_start:date,employee_id:integer,id:bigint,motiv_respingere:text,nr_zile_lucratoare:integer,observatii:text,pdf_path:text,scan_path:text,semnat_hr_de:uuid,semnat_mp_de:uuid,status:text,sursa:text'
     OR (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = 'public.hr_cereri_concediu'::regclass AND NOT a.attisdropped
           AND a.attname IN ('semnat_mp_la', 'semnat_hr_la') AND format_type(a.atttypid, a.atttypmod) IN ('timestamp with time zone', 'timestamp without time zone')) <> 2 THEN
    RAISE EXCEPTION '20270304a: coloanele hr_cereri_concediu nu au forma asteptata - nimic schimbat';
  END IF;
  -- cele 3 politici vechi, exact (nume, comanda, permisiva, roluri, USING, WITH CHECK)
  IF (SELECT string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':'
                        || coalesce((SELECT string_agg(r::regrole::text, '+' ORDER BY r::regrole::text COLLATE "C") FROM unnest(p.polroles) r), '-') || ':'
                        || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ','
                        ORDER BY p.polname COLLATE "C")
        FROM pg_policy p WHERE p.polrelid = 'public.hr_cereri_concediu'::regclass)
     IS DISTINCT FROM 'hr_cereri_ins:a:true:authenticated:-:(auth.uid() IS NOT NULL),hr_cereri_sel:r:true:authenticated:(auth.uid() IS NOT NULL):-,hr_cereri_upd:w:true:authenticated:(auth.uid() IS NOT NULL):-' THEN
    RAISE EXCEPTION '20270304a: politicile hr_cereri_concediu nu sunt cele citite pe productie - nimic schimbat';
  END IF;
  -- drepturile clientilor pe tabel (authenticated / anon / PUBLIC), exact; fara drepturi pe coloane pentru ei
  IF (SELECT string_agg(s.k, ',' ORDER BY s.k COLLATE "C") FROM (
        SELECT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE x.grantee::regrole::text END || '=' || x.privilege_type || ':' || x.is_grantable::text AS k
          FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x
         WHERE c.oid = 'public.hr_cereri_concediu'::regclass AND (x.grantee = 0 OR x.grantee IN ('anon'::regrole, 'authenticated'::regrole))) s)
     IS DISTINCT FROM 'authenticated=DELETE:false,authenticated=INSERT:false,authenticated=REFERENCES:false,authenticated=SELECT:false,authenticated=TRIGGER:false,authenticated=UPDATE:false'
     OR EXISTS (SELECT 1 FROM pg_attribute a, aclexplode(a.attacl) x WHERE a.attrelid = 'public.hr_cereri_concediu'::regclass AND a.attacl IS NOT NULL
                  AND (x.grantee = 0 OR x.grantee IN ('anon'::regrole, 'authenticated'::regrole))) THEN
    RAISE EXCEPTION '20270304a: drepturile authenticated / anon / PUBLIC pe hr_cereri_concediu nu sunt cele citite pe productie - nimic schimbat';
  END IF;
  -- trigger-ele: doar atingerea updated_at (BEFORE UPDATE, pe rand, activ)
  IF (SELECT string_agg(t.tgname || ':' || t.tgtype || ':' || t.tgenabled::text || ':' || t.tgfoid::regproc::text, ',' ORDER BY t.tgname COLLATE "C") FROM pg_trigger t
       WHERE t.tgrelid = 'public.hr_cereri_concediu'::regclass AND NOT t.tgisinternal) IS DISTINCT FROM 'trg_hr_cereri_touch:19:O:fn_hr_cereri_touch' THEN
    RAISE EXCEPTION '20270304a: hr_cereri_concediu are alte trigger-e decat trg_hr_cereri_touch - nimic schimbat';
  END IF;
  -- niciun view / regula peste tabel (un view ar ocoli sau ar pierde citirea)
  IF EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
              WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.hr_cereri_concediu'::regclass AND r.ev_class <> 'public.hr_cereri_concediu'::regclass) THEN
    RAISE EXCEPTION '20270304a: exista view-uri / reguli peste hr_cereri_concediu - nimic schimbat';
  END IF;
  -- functiile cron-ului: exista, DEFINER, proprietar postgres (= proprietarul tabelului -> scapa de RLS fara FORCE)
  IF (SELECT count(*) FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.fn_concediu_consolidare(integer,date)'), to_regprocedure('public.fn_concediu_reconciliere()'),
                                                    to_regprocedure('public.fn_concediu_autogen(integer)'))
         AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres') <> 3 THEN
    RAISE EXCEPTION '20270304a: fn_concediu_consolidare / _reconciliere / _autogen lipsesc sau nu sunt DEFINER ale lui postgres - nimic schimbat';
  END IF;
  -- orice functie (in afara schemelor de sistem) care numeste tabelul: doar cele revizuite, toate DEFINER ale lui postgres
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND p.prosrc ~ 'hr_cereri_concediu'
                AND (n.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')') NOT IN
                    ('public.fn_concediu_consolidare(integer, date)', 'public.fn_concediu_reconciliere()', 'public.fn_concediu_autogen(integer)', 'public.fn_hr_cereri_touch()')) THEN
    RAISE EXCEPTION '20270304a: alte functii numesc hr_cereri_concediu (consumatori nerevizuiti) - nimic schimbat';
  END IF;
END $pre$;

-- --- 1. Predicatul HR (o singura definitie: politici, RPC-uri) -------------------------------------------------------------
CREATE FUNCTION public.fn_concediu_este_hr(p_uid uuid DEFAULT auth.uid()) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT p_uid IS NOT NULL AND p_uid IS NOT DISTINCT FROM auth.uid() AND (
    EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = p_uid AND pr.is_owner IS TRUE)
    OR EXISTS (SELECT 1 FROM public.user_module_access u WHERE u.profile_id = p_uid AND u.module = 'hr' AND u.access_level IN ('editor', 'admin')))
$fn$;
REVOKE ALL ON FUNCTION public.fn_concediu_este_hr(uuid) FROM PUBLIC, anon, authenticated, service_role;
-- politica o evalueaza cu rolul cititorului: authenticated are nevoie de drept
GRANT EXECUTE ON FUNCTION public.fn_concediu_este_hr(uuid) TO authenticated;

-- --- 2. Politicile si drepturile tabelului --------------------------------------------------------------------------------
DROP POLICY hr_cereri_sel ON public.hr_cereri_concediu;
DROP POLICY hr_cereri_upd ON public.hr_cereri_concediu;
DROP POLICY hr_cereri_ins ON public.hr_cereri_concediu;
-- (SELECT ...) = evaluat o data pe interogare (initplan), nu pe fiecare rand
CREATE POLICY hr_cereri_sel_hr ON public.hr_cereri_concediu FOR SELECT TO authenticated USING ((SELECT public.fn_concediu_este_hr()));
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON public.hr_cereri_concediu FROM authenticated;
REVOKE ALL ON public.hr_cereri_concediu FROM PUBLIC, anon;

-- --- 3. Jurnalul (append-only) -----------------------------------------------------------------------------------------------
CREATE TABLE public.hr_cereri_concediu_jurnal (
  id bigint GENERATED ALWAYS AS IDENTITY,
  cerere_id bigint NOT NULL,                  -- fara FK: randul ramane si dupa stergerea cererii
  actiune text NOT NULL,
  facut_de uuid NOT NULL,                     -- auth.uid() al apelantului
  date_vechi jsonb,                           -- randul cererii inainte (NULL la creare)
  date_noi jsonb,                             -- randul cererii dupa (NULL la stergere)
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hr_cereri_concediu_jurnal_pkey PRIMARY KEY (id),
  CONSTRAINT ck_hccj_actiune CHECK (actiune IN ('creeaza', 'semneaza_mp', 'semneaza_hr', 'respinge', 'actualizeaza_perioada', 'seteaza_pdf_path', 'seteaza_scan_path', 'sterge',
                                              'sterge_import_esuat')),
  CONSTRAINT ck_hccj_date CHECK (date_vechi IS NOT NULL OR date_noi IS NOT NULL)
);
CREATE INDEX ix_hccj_cerere ON public.hr_cereri_concediu_jurnal (cerere_id, id);
ALTER TABLE public.hr_cereri_concediu_jurnal ENABLE ROW LEVEL SECURITY;
CREATE POLICY hr_cereri_jurnal_sel_hr ON public.hr_cereri_concediu_jurnal FOR SELECT TO authenticated USING ((SELECT public.fn_concediu_este_hr()));
REVOKE ALL ON TABLE public.hr_cereri_concediu_jurnal FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.hr_cereri_concediu_jurnal_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.hr_cereri_concediu_jurnal TO authenticated;

-- append-only pe TOATE caile (inclusiv proprietarul / functiile DEFINER): UPDATE, DELETE si TRUNCATE refuzate
CREATE FUNCTION public.fn_concediu_jurnal_doar_adaugare() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  RAISE EXCEPTION 'JURNAL_DOAR_ADAUGARE' USING ERRCODE = 'PT409', HINT = 'Jurnalul cererilor de concediu nu se modifica si nu se sterge.';
END $fn$;
REVOKE ALL ON FUNCTION public.fn_concediu_jurnal_doar_adaugare() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER hr_cereri_jurnal_doar_adaugare BEFORE UPDATE OR DELETE ON public.hr_cereri_concediu_jurnal
  FOR EACH ROW EXECUTE FUNCTION public.fn_concediu_jurnal_doar_adaugare();
CREATE TRIGGER hr_cereri_jurnal_fara_golire BEFORE TRUNCATE ON public.hr_cereri_concediu_jurnal
  FOR EACH STATEMENT EXECUTE FUNCTION public.fn_concediu_jurnal_doar_adaugare();

-- --- 4. Validarea perioadei (o singura definitie: creare si editare) -------------------------------------------------------
CREATE FUNCTION public.fn_concediu_hr_valideaza_perioada(p_data_start date, p_data_sfarsit date, p_nr_zile integer) RETURNS void
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $fn$
BEGIN
  IF p_data_start IS NULL OR p_data_sfarsit IS NULL OR p_data_sfarsit < p_data_start THEN
    RAISE EXCEPTION 'PERIOADA_INVALIDA' USING ERRCODE = 'PT400', HINT = 'Perioada trebuie sa aiba inceput si sfarsit, cu sfarsitul dupa inceput.';
  END IF;
  IF extract(year FROM p_data_start) NOT BETWEEN 2000 AND 2100 OR p_data_sfarsit - p_data_start > 366 THEN
    RAISE EXCEPTION 'PERIOADA_INVALIDA' USING ERRCODE = 'PT400', HINT = 'Perioada trebuie sa fie intr-un an real si de cel mult un an.';
  END IF;
  -- zilele lucratoare nu pot depasi zilele calendaristice ale perioadei
  IF p_nr_zile IS NULL OR p_nr_zile < 1 OR p_nr_zile > (p_data_sfarsit - p_data_start + 1) THEN
    RAISE EXCEPTION 'NR_ZILE_INVALID' USING ERRCODE = 'PT400', HINT = 'Numarul de zile lucratoare: cel putin 1 si cel mult zilele perioadei.';
  END IF;
END $fn$;
REVOKE ALL ON FUNCTION public.fn_concediu_hr_valideaza_perioada(date, date, integer) FROM PUBLIC, anon, authenticated, service_role;

-- --- 5. RPC-urile (toate: dreptul HR verificat primul, identitatea = auth.uid(); L06: cererea FOR UPDATE -> jurnalul) -----------
-- Creare (sursa 'erp' din formular sau 'import_scanat' din importul hartiei). Fara verificari noi de suprapunere (paritate cu azi).
CREATE FUNCTION public.fn_concediu_hr_creeaza(p_employee_id integer, p_data_start date, p_data_sfarsit date, p_nr_zile integer, p_sursa text,
  p_aprobator uuid, p_observatii text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_obs text := nullif(btrim(coalesce(p_observatii, '')), '');
  v_nou public.hr_cereri_concediu%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDII_FARA_DREPT' USING ERRCODE = '42501', HINT = 'Doar HR (modulul hr, editor / admin) sau owner-ul.';
  END IF;
  IF p_sursa IS NULL OR p_sursa NOT IN ('erp', 'import_scanat') THEN
    RAISE EXCEPTION 'SURSA_INVALIDA' USING ERRCODE = 'PT400', HINT = 'Sursa poate fi doar erp sau import_scanat.';
  END IF;
  IF p_employee_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_employee_id) THEN
    RAISE EXCEPTION 'ANGAJAT_INEXISTENT' USING ERRCODE = 'PT400', HINT = 'Angajatul nu exista.';
  END IF;
  PERFORM public.fn_concediu_hr_valideaza_perioada(p_data_start, p_data_sfarsit, p_nr_zile);
  IF p_aprobator IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = p_aprobator) THEN
    RAISE EXCEPTION 'APROBATOR_INVALID' USING ERRCODE = 'PT400', HINT = 'Aprobatorul nu exista.';
  END IF;
  IF length(v_obs) > 2000 THEN
    RAISE EXCEPTION 'OBSERVATII_PREA_LUNGI' USING ERRCODE = 'PT400', HINT = 'Observatiile: cel mult 2000 de caractere.';
  END IF;
  INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, aprobator_id, status, sursa, observatii)
  VALUES (p_employee_id, extract(year FROM p_data_start)::integer, p_data_start, p_data_sfarsit, p_nr_zile, p_aprobator, 'depusa', p_sursa, v_obs)
  RETURNING * INTO v_nou;
  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_vechi, date_noi) VALUES (v_nou.id, 'creeaza', v_uid, NULL, to_jsonb(v_nou));
  RETURN v_nou.id;
END $fn$;

-- Semnare: 'mp' doar din depusa -> aprobata_mp; 'hr' doar din aprobata_mp -> aprobata. UPDATE cu CAS pe stare (0 randuri = conflict).
CREATE FUNCTION public.fn_concediu_hr_semneaza(p_id bigint, p_rol text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_vechi public.hr_cereri_concediu%ROWTYPE;
  v_nou public.hr_cereri_concediu%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDII_FARA_DREPT' USING ERRCODE = '42501', HINT = 'Doar HR (modulul hr, editor / admin) sau owner-ul.';
  END IF;
  IF p_rol IS NULL OR p_rol NOT IN ('mp', 'hr') THEN
    RAISE EXCEPTION 'ROL_INVALID' USING ERRCODE = 'PT400', HINT = 'Semnatura poate fi doar mp sau hr.';
  END IF;
  SELECT * INTO v_vechi FROM public.hr_cereri_concediu c WHERE c.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CERERE_INEXISTENTA' USING ERRCODE = 'PT404', HINT = 'Cererea nu mai exista.';
  END IF;
  IF p_rol = 'mp' THEN
    UPDATE public.hr_cereri_concediu c SET status = 'aprobata_mp', semnat_mp_de = v_uid, semnat_mp_la = now()
     WHERE c.id = p_id AND c.status = 'depusa' RETURNING * INTO v_nou;
  ELSE
    UPDATE public.hr_cereri_concediu c SET status = 'aprobata', semnat_hr_de = v_uid, semnat_hr_la = now()
     WHERE c.id = p_id AND c.status = 'aprobata_mp' RETURNING * INTO v_nou;
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CONFLICT_STARE' USING ERRCODE = 'PT409',
      HINT = 'Cererea nu mai e in starea care permite aceasta semnatura (starea curenta: ' || coalesce(v_vechi.status, '-') || ').';
  END IF;
  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_vechi, date_noi)
  VALUES (p_id, 'semneaza_' || p_rol, v_uid, to_jsonb(v_vechi), to_jsonb(v_nou));
  RETURN to_jsonb(v_nou);
END $fn$;

-- Respingere: din depusa sau aprobata_mp -> respinsa, cu motivul (gol = fara motiv)
CREATE FUNCTION public.fn_concediu_hr_respinge(p_id bigint, p_motiv text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_motiv text := nullif(btrim(coalesce(p_motiv, '')), '');
  v_vechi public.hr_cereri_concediu%ROWTYPE;
  v_nou public.hr_cereri_concediu%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDII_FARA_DREPT' USING ERRCODE = '42501', HINT = 'Doar HR (modulul hr, editor / admin) sau owner-ul.';
  END IF;
  IF length(v_motiv) > 1000 THEN
    RAISE EXCEPTION 'MOTIV_PREA_LUNG' USING ERRCODE = 'PT400', HINT = 'Motivul: cel mult 1000 de caractere.';
  END IF;
  SELECT * INTO v_vechi FROM public.hr_cereri_concediu c WHERE c.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CERERE_INEXISTENTA' USING ERRCODE = 'PT404', HINT = 'Cererea nu mai exista.';
  END IF;
  UPDATE public.hr_cereri_concediu c SET status = 'respinsa', motiv_respingere = v_motiv
   WHERE c.id = p_id AND c.status IN ('depusa', 'aprobata_mp') AND c.status = v_vechi.status RETURNING * INTO v_nou;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CONFLICT_STARE' USING ERRCODE = 'PT409',
      HINT = 'Doar o cerere depusa sau semnata 1/2 se poate respinge (starea curenta: ' || coalesce(v_vechi.status, '-') || ').';
  END IF;
  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_vechi, date_noi) VALUES (p_id, 'respinge', v_uid, to_jsonb(v_vechi), to_jsonb(v_nou));
  RETURN to_jsonb(v_nou);
END $fn$;

-- Editarea perioadei: doar in depusa / aprobata_mp (ca butonul din ecran); an = anul inceputului
CREATE FUNCTION public.fn_concediu_hr_actualizeaza_perioada(p_id bigint, p_data_start date, p_data_sfarsit date, p_nr_zile integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_vechi public.hr_cereri_concediu%ROWTYPE;
  v_nou public.hr_cereri_concediu%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDII_FARA_DREPT' USING ERRCODE = '42501', HINT = 'Doar HR (modulul hr, editor / admin) sau owner-ul.';
  END IF;
  PERFORM public.fn_concediu_hr_valideaza_perioada(p_data_start, p_data_sfarsit, p_nr_zile);
  SELECT * INTO v_vechi FROM public.hr_cereri_concediu c WHERE c.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CERERE_INEXISTENTA' USING ERRCODE = 'PT404', HINT = 'Cererea nu mai exista.';
  END IF;
  UPDATE public.hr_cereri_concediu c
     SET data_start = p_data_start, data_sfarsit = p_data_sfarsit, nr_zile_lucratoare = p_nr_zile, an = extract(year FROM p_data_start)::integer
   WHERE c.id = p_id AND c.status IN ('depusa', 'aprobata_mp') AND c.status = v_vechi.status RETURNING * INTO v_nou;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CONFLICT_STARE' USING ERRCODE = 'PT409',
      HINT = 'Perioada se poate schimba doar la o cerere depusa sau semnata 1/2 (starea curenta: ' || coalesce(v_vechi.status, '-') || ').';
  END IF;
  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_vechi, date_noi)
  VALUES (p_id, 'actualizeaza_perioada', v_uid, to_jsonb(v_vechi), to_jsonb(v_nou));
  RETURN to_jsonb(v_nou);
END $fn$;

-- Calea fisierului din Storage (bucket documente-personal): DOAR fisierul acestei cereri (L09: calea apartine entitatii tinta).
--   pdf_path  = concedii/<employee_id>/<an>_cerere_<id>.pdf (PDF-ul generat; orice stare)
--   scan_path = concedii/<employee_id>/scan_<id>.pdf (doar cererile importate scanat; reincercarea foloseste aceeasi cale)
CREATE FUNCTION public.fn_concediu_hr_seteaza_fisier(p_id bigint, p_camp text, p_cale text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_vechi public.hr_cereri_concediu%ROWTYPE;
  v_nou public.hr_cereri_concediu%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDII_FARA_DREPT' USING ERRCODE = '42501', HINT = 'Doar HR (modulul hr, editor / admin) sau owner-ul.';
  END IF;
  IF p_camp IS NULL OR p_camp NOT IN ('pdf_path', 'scan_path') THEN
    RAISE EXCEPTION 'CAMP_INVALID' USING ERRCODE = 'PT400', HINT = 'Campul poate fi doar pdf_path sau scan_path.';
  END IF;
  SELECT * INTO v_vechi FROM public.hr_cereri_concediu c WHERE c.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CERERE_INEXISTENTA' USING ERRCODE = 'PT404', HINT = 'Cererea nu mai exista.';
  END IF;
  IF p_cale IS NULL OR length(p_cale) > 300 OR strpos(p_cale, '..') > 0
     OR left(p_cale, length('concedii/' || v_vechi.employee_id || '/')) IS DISTINCT FROM 'concedii/' || v_vechi.employee_id || '/'
     OR (p_camp = 'pdf_path' AND p_cale !~ ('^concedii/' || v_vechi.employee_id || '/[0-9]{4}_cerere_' || v_vechi.id || '[.]pdf$'))
     OR (p_camp = 'scan_path' AND p_cale IS DISTINCT FROM 'concedii/' || v_vechi.employee_id || '/scan_' || v_vechi.id || '.pdf') THEN
    RAISE EXCEPTION 'CALE_INVALIDA' USING ERRCODE = 'PT400', HINT = 'Calea fisierului nu e cea a acestei cereri.';
  END IF;
  IF p_camp = 'scan_path' AND v_vechi.sursa IS DISTINCT FROM 'import_scanat' THEN
    RAISE EXCEPTION 'CALE_INVALIDA' USING ERRCODE = 'PT400', HINT = 'Scanarea se ataseaza doar la cererile importate de pe hartie.';
  END IF;
  IF p_camp = 'pdf_path' THEN
    UPDATE public.hr_cereri_concediu c SET pdf_path = p_cale WHERE c.id = p_id RETURNING * INTO v_nou;
  ELSE
    UPDATE public.hr_cereri_concediu c SET scan_path = p_cale WHERE c.id = p_id RETURNING * INTO v_nou;
  END IF;
  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_vechi, date_noi)
  VALUES (p_id, 'seteaza_' || p_camp, v_uid, to_jsonb(v_vechi), to_jsonb(v_nou));
  RETURN to_jsonb(v_nou);
END $fn$;

-- Stergere (ireversibila; jurnalul pastreaza randul). Intoarce randul sters: ecranul sterge fisierele DUPA stergerea confirmata (L02).
CREATE FUNCTION public.fn_concediu_hr_sterge(p_id bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_vechi public.hr_cereri_concediu%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDII_FARA_DREPT' USING ERRCODE = '42501', HINT = 'Doar HR (modulul hr, editor / admin) sau owner-ul.';
  END IF;
  SELECT * INTO v_vechi FROM public.hr_cereri_concediu c WHERE c.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CERERE_INEXISTENTA' USING ERRCODE = 'PT404', HINT = 'Cererea nu mai exista.';
  END IF;
  DELETE FROM public.hr_cereri_concediu c WHERE c.id = p_id;
  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_vechi, date_noi) VALUES (p_id, 'sterge', v_uid, to_jsonb(v_vechi), NULL);
  RETURN to_jsonb(v_vechi);
END $fn$;

-- Compensarea unui import scanat al carui PDF a fost refuzat clar de Storage (L05; r1 Jakarinos P1): sterge cererea DOAR daca e inca exact
-- cea creata de apelant si nimeni nu a atins-o: depusa, import_scanat, fara scan / PDF, in jurnal un singur rand ('creeaza', al apelantului)
-- si randul identic cu cel creat (in afara de updated_at; prinde si scrierile service_role / cron, care nu trec prin jurnal).
-- Verificarea si stergerea sub acelasi lock pe rand (orice RPC care o modifica ia intai acelasi lock). Altfel refuz, nimic sters.
CREATE FUNCTION public.fn_concediu_hr_sterge_import_esuat(p_id bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_vechi public.hr_cereri_concediu%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDII_FARA_DREPT' USING ERRCODE = '42501', HINT = 'Doar HR (modulul hr, editor / admin) sau owner-ul.';
  END IF;
  SELECT * INTO v_vechi FROM public.hr_cereri_concediu c WHERE c.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CERERE_INEXISTENTA' USING ERRCODE = 'PT404', HINT = 'Cererea nu mai exista.';
  END IF;
  IF v_vechi.status IS DISTINCT FROM 'depusa' OR v_vechi.sursa IS DISTINCT FROM 'import_scanat'
     OR v_vechi.scan_path IS NOT NULL OR v_vechi.pdf_path IS NOT NULL
     OR (SELECT count(*) FROM public.hr_cereri_concediu_jurnal j WHERE j.cerere_id = p_id) <> 1
     OR NOT EXISTS (SELECT 1 FROM public.hr_cereri_concediu_jurnal j WHERE j.cerere_id = p_id AND j.actiune = 'creeaza' AND j.facut_de = v_uid
                      AND (j.date_noi - 'updated_at') = (to_jsonb(v_vechi) - 'updated_at')) THEN
    RAISE EXCEPTION 'IMPORT_MODIFICAT' USING ERRCODE = 'PT409',
      HINT = 'Cererea importata a fost modificata intre timp (sau nu e a ta); nu se mai sterge automat.';
  END IF;
  DELETE FROM public.hr_cereri_concediu c WHERE c.id = p_id;
  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_vechi, date_noi)
  VALUES (p_id, 'sterge_import_esuat', v_uid, to_jsonb(v_vechi), NULL);
  RETURN to_jsonb(v_vechi);
END $fn$;

REVOKE ALL ON FUNCTION public.fn_concediu_hr_creeaza(integer, date, date, integer, text, uuid, text), public.fn_concediu_hr_semneaza(bigint, text),
  public.fn_concediu_hr_respinge(bigint, text), public.fn_concediu_hr_actualizeaza_perioada(bigint, date, date, integer),
  public.fn_concediu_hr_seteaza_fisier(bigint, text, text), public.fn_concediu_hr_sterge(bigint), public.fn_concediu_hr_sterge_import_esuat(bigint)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_concediu_hr_creeaza(integer, date, date, integer, text, uuid, text), public.fn_concediu_hr_semneaza(bigint, text),
  public.fn_concediu_hr_respinge(bigint, text), public.fn_concediu_hr_actualizeaza_perioada(bigint, date, date, integer),
  public.fn_concediu_hr_seteaza_fisier(bigint, text, text), public.fn_concediu_hr_sterge(bigint), public.fn_concediu_hr_sterge_import_esuat(bigint) TO authenticated;

-- --- 6. Postconditii ----------------------------------------------------------------------------------------------------------
DO $post$
DECLARE
  v_t regclass := 'public.hr_cereri_concediu'::regclass;
  v_j regclass := 'public.hr_cereri_concediu_jurnal'::regclass;
  v_rpc text[] := ARRAY['public.fn_concediu_hr_creeaza(integer,date,date,integer,text,uuid,text)', 'public.fn_concediu_hr_semneaza(bigint,text)',
    'public.fn_concediu_hr_respinge(bigint,text)', 'public.fn_concediu_hr_actualizeaza_perioada(bigint,date,date,integer)',
    'public.fn_concediu_hr_seteaza_fisier(bigint,text,text)', 'public.fn_concediu_hr_sterge(bigint)', 'public.fn_concediu_hr_sterge_import_esuat(bigint)'];
  v_f text;
  v_p text;
BEGIN
  -- tabelul: RLS activ, FARA FORCE (cron-ul DEFINER scrie ca proprietar), o singura politica (SELECT pentru HR)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = v_t AND c.relrowsecurity AND NOT c.relforcerowsecurity AND pg_get_userbyid(c.relowner) = 'postgres')
     OR (SELECT string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':'
                           || coalesce((SELECT string_agg(r::regrole::text, '+') FROM unnest(p.polroles) r), '-') || ':'
                           || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',')
           FROM pg_policy p WHERE p.polrelid = v_t)
        IS DISTINCT FROM 'hr_cereri_sel_hr:r:true:authenticated:( SELECT fn_concediu_este_hr() AS fn_concediu_este_hr):-' THEN
    RAISE EXCEPTION '20270304a post: RLS / politicile hr_cereri_concediu';
  END IF;
  -- drepturile efective (pe rand: has_table_privilege cu lista = ORICARE): authenticated doar SELECT; anon nimic
  FOREACH v_p IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'] LOOP
    IF has_table_privilege('authenticated', v_t, v_p) OR has_table_privilege('anon', v_t, v_p) OR has_table_privilege('authenticated', v_j, v_p) OR has_table_privilege('anon', v_j, v_p) THEN
      RAISE EXCEPTION '20270304a post: authenticated / anon au inca % pe tabel / jurnal', v_p;
    END IF;
  END LOOP;
  IF NOT has_table_privilege('authenticated', v_t, 'SELECT') OR has_table_privilege('anon', v_t, 'SELECT')
     OR NOT has_table_privilege('authenticated', v_j, 'SELECT') OR has_table_privilege('anon', v_j, 'SELECT')
     OR has_table_privilege('service_role', v_j, 'INSERT') OR has_table_privilege('service_role', v_j, 'UPDATE') OR has_table_privilege('service_role', v_j, 'DELETE')
     OR has_any_column_privilege('anon', v_t, 'SELECT') OR has_any_column_privilege('authenticated', v_t, 'UPDATE') OR has_any_column_privilege('authenticated', v_t, 'INSERT') THEN
    RAISE EXCEPTION '20270304a post: drepturile de citire / scriere pe tabel / jurnal';
  END IF;
  -- service_role ramane cu drepturile de scriere pe cereri (edge-ul concediu-mobil)
  IF NOT has_table_privilege('service_role', v_t, 'SELECT') OR NOT has_table_privilege('service_role', v_t, 'INSERT') OR NOT has_table_privilege('service_role', v_t, 'UPDATE') THEN
    RAISE EXCEPTION '20270304a post: service_role si-a pierdut drepturile pe hr_cereri_concediu';
  END IF;
  -- jurnalul: RLS, politica unica, trigger-ele append-only
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = v_j AND c.relrowsecurity AND pg_get_userbyid(c.relowner) = 'postgres')
     OR (SELECT string_agg(p.polname || ':' || p.polcmd::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), ',') FROM pg_policy p WHERE p.polrelid = v_j)
        IS DISTINCT FROM 'hr_cereri_jurnal_sel_hr:r:( SELECT fn_concediu_este_hr() AS fn_concediu_este_hr)'
     OR (SELECT string_agg(t.tgname || ':' || t.tgtype || ':' || t.tgfoid::regproc::text, ',' ORDER BY t.tgname COLLATE "C") FROM pg_trigger t WHERE t.tgrelid = v_j AND NOT t.tgisinternal)
        IS DISTINCT FROM 'hr_cereri_jurnal_doar_adaugare:27:fn_concediu_jurnal_doar_adaugare,hr_cereri_jurnal_fara_golire:34:fn_concediu_jurnal_doar_adaugare'
     OR has_sequence_privilege('authenticated', pg_get_serial_sequence('public.hr_cereri_concediu_jurnal', 'id'), 'USAGE') THEN
    RAISE EXCEPTION '20270304a post: jurnalul (RLS / politica / trigger-e / secventa)';
  END IF;
  -- trigger-ele cererilor: neschimbate
  IF (SELECT string_agg(t.tgname || ':' || t.tgtype || ':' || t.tgenabled::text || ':' || t.tgfoid::regproc::text, ',') FROM pg_trigger t WHERE t.tgrelid = v_t AND NOT t.tgisinternal)
     IS DISTINCT FROM 'trg_hr_cereri_touch:19:O:fn_hr_cereri_touch' THEN
    RAISE EXCEPTION '20270304a post: trigger-ele hr_cereri_concediu';
  END IF;
  -- RPC-urile: DEFINER, calea fixa, proprietar postgres, EXECUTE doar authenticated
  FOREACH v_f IN ARRAY v_rpc || ARRAY['public.fn_concediu_este_hr(uuid)'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(v_f) AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres'
                     AND p.proconfig = ARRAY['search_path=public, pg_temp'])
       OR NOT has_function_privilege('authenticated', v_f, 'EXECUTE') OR has_function_privilege('anon', v_f, 'EXECUTE')
       OR has_function_privilege('service_role', v_f, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) x WHERE p.oid = to_regprocedure(v_f) AND x.grantee = 0) THEN
      RAISE EXCEPTION '20270304a post: functia % (DEFINER / cale / proprietar / drepturi)', v_f;
    END IF;
  END LOOP;
  -- functiile interne: fara drept de apel pentru clienti
  FOREACH v_f IN ARRAY ARRAY['public.fn_concediu_hr_valideaza_perioada(date,date,integer)', 'public.fn_concediu_jurnal_doar_adaugare()'] LOOP
    IF to_regprocedure(v_f) IS NULL OR has_function_privilege('authenticated', v_f, 'EXECUTE') OR has_function_privilege('anon', v_f, 'EXECUTE')
       OR has_function_privilege('service_role', v_f, 'EXECUTE') THEN
      RAISE EXCEPTION '20270304a post: functia interna % (drepturi)', v_f;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 15) = 'fn_concediu_hr_') <> 8 THEN
    RAISE EXCEPTION '20270304a post: exact 8 functii fn_concediu_hr_*';
  END IF;
  -- functiile cron-ului: neatinse (DEFINER, postgres)
  IF (SELECT count(*) FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.fn_concediu_consolidare(integer,date)'), to_regprocedure('public.fn_concediu_reconciliere()'),
                                                    to_regprocedure('public.fn_concediu_autogen(integer)'))
         AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres') <> 3 THEN
    RAISE EXCEPTION '20270304a post: functiile cron-ului';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270304a_hr_cereri_concediu_securizare:' || txid_current() THEN
    RAISE EXCEPTION '20270304a: garda finala invalida';
  END IF;
END $post$;
