-- Version 20270306200000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270306b - Portal angajat, FAZA 1c (BD): login B (nume + telefon -> cod SMS -> PIN + cheie de dispozitiv), rezerva C (cod / QR fata in fata,
--   emis de HR), sesiunea de 15 minute si propunerile de conturi. Specificatia: docs/HR/PORTAL_ANGAJAT_SPEC.md v7, sectiunile 2.5, 5, 6, 7, 7b.
-- DEPENDENTA: se aplica DOAR dupa 20270305a (F1a): preflight-ul cere fn_portal_angajat_curent si poarta F1 in forma revizuita.
-- SCHELET, INERT pana la decizii separate (nimic de aici nu trimite mesaje si nu deschide accesul):
--   * hook-ul de token (fn_auth_token_hook) ramane NEACTIVAT: fara el, conturile teren nu primesc rolul teren, deci RPC-urile teren nu se pot apela;
--   * comutatorul SMS (portal_setari.sms_activare) e OPRIT la instalare si nu are RPC de pornire (DML separat, cu "da");
--   * jobul de reconciliere (pg_cron) se creeaza DEZACTIVAT; sursele edge (supabase/functions/portal-acces, portal-cont-creeaza) NU se deployeaza.
-- Ce creeaza (o tranzactie; tranzactia o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   * portal_setari (comutatorul SMS + momentul instalarii), portal_telefon_confirmat (numarul confirmat fata in fata, pe fisa; invalid automat
--     la orice schimbare a numarului din fisa), portal_conturi_login (PIN bcrypt, limitele contului, versiunea de sesiune),
--     portal_dispozitive (DOAR sha256 al cheii generate in browser; max 2 active / cont), portal_coduri_activare (DOAR sha256; SMS 10 min,
--     QR 10 min, hartie 7 zile; consum atomic; un cod activ pe canal), portal_sms_trimiteri (de_trimis -> trimis / esuat / necunoscut),
--     portal_sesiuni (tichet unic 2 min -> sesiunea GoTrue legata prin session_id din JWT; TTL ABSOLUT 15 min de la verificarea PIN-ului),
--     portal_acces_jurnal (append-only: fiecare incercare, limitele se numara din el), portal_cont_coada (propuneri de cont) +
--     portal_cont_intentii (starea activ / inactiv a fiecarei fise: fotografia de la instalare + fiecare schimbare, scrisa de trigger;
--     reconcilierea o compara cu fisele, deci vede si activarile ale caror scrieri s-au pierdut; fara backfill).
--   * fn_portal_angajat_curent (F1a, punctul unic de identitate) primeste poarta de sesiune: auth.uid() + session_id din JWT + sesiune
--     nerevocata, pornita, neexpirata, pe versiunea curenta a contului, dispozitiv activ. Restul corpului NESCHIMBAT.
--   * RPC-uri: server (EXECUTE doar service_role, rolul verificat si in corp - exceptia L08 pentru edge): fn_portal_login,
--     fn_portal_activare_confirma, fn_portal_sms_cere, fn_portal_sms_rezultat; teren: fn_portal_sesiune_porneste / _inchide / _stare;
--     HR (authenticated, fn_concediu_este_hr in corp, niciodata pe propria fisa): fn_portal_conturi_lista, fn_portal_activare_emite,
--     fn_portal_telefon_confirma, fn_portal_dispozitiv_revoca, fn_portal_acces_reseteaza, fn_portal_propunere_inchide;
--     fn_portal_cont_creare_drept (citirea rezervarii pentru edge-ul de creare, cu JWT-ul celui care a rezervat, acelasi predicat ca
--     fn_portal_cont_pregateste din 20261119a - neschimbat).
--   * trigger-ul trg_portal_cont_propune pe employees (AFTER INSERT activ / UPDATE activ fals -> adevarat): DOAR inscrie o propunere,
--     cu EXCEPTION (si lock_timeout 1 s pe functie): o eroare nu blocheaza scrierea HR, ci alerteaza owner-ii.
--   * fn_portal_cont_reconciliere (doar citeste si alerteaza owner-ii, cel mult o alerta identica / 24 h) + jobul pg_cron DEZACTIVAT.
--   * poarta F1c: fn_portal_porti_lipsa_f1c() = poarta F1 (neatinsa) + exceptiile declarate exact ale F1c.
-- Identitate (L08): teren = auth.uid() + session_id din JWT (auth.jwt(), corpul revizuit = ancora de productie din 20261119a); HR =
--   auth.uid() + fn_concediu_este_hr; server = rolul SQL service_role (session_user / role), niciodata un claim. Niciun employee_id ca
--   identitate: HR alege fisa tinta, verificata (cont, eligibilitate, nu propria fisa).
-- Raspunsuri uniforme (spec 5): fn_portal_login / fn_portal_activare_confirma intorc EXACT {"ok": false} la orice refuz (necunoscut,
--   blocat, cod / PIN / cheie / nume gresite, revocat, neeligibil), dupa un calcul bcrypt si in acelasi timp; fn_portal_sms_cere intoarce
--   mereu ok = true (trimite / nu trimite il vede doar edge-ul). Motivul real sta doar in jurnal (citit de HR / owner, nu de angajat).
-- Limite persistente si atomice (sub lock-uri, scrise prin RETURN, nu prin RAISE, ca sa nu fie anulate): sursa (HMAC pe IP, calculat de edge
--   cu secretul PORTAL_IP_HMAC_CHEIE - doar numele aici) 30 / ora; PIN: 5 gresite consecutive -> blocare 30 min, 10 gresite / 24 h pe
--   dispozitiv -> dispozitiv revocat (reactivare prin HR); coduri: 5 gresite -> codul blocat + contul blocat la activare 24 h (HR emite
--   din nou); SMS: 3 / 24 h / cont, doar numar confirmat si unic intre fisele active (altfel calea C).
-- Ordinea lock-urilor (L06), aceeasi pe toate caile care scriu:
--   advisory 'portal.sursa:<hmac>' -> employees FOR SHARE (fisele candidatilor ORDER BY id; la confirmarea telefonului fisa) -> conturi_teren (KEY SHARE, prin FK la
--   crearea randului de login) -> portal_conturi_login FOR UPDATE (conturile in ordinea auth_user_id) -> portal_dispozitive FOR UPDATE
--   (ORDER BY id) -> portal_coduri_activare FOR UPDATE (ORDER BY id) -> portal_sesiuni (UPDATE) -> portal_sms_trimiteri -> portal_acces_jurnal
--   (INSERT). Trigger-ele pe employees: randul scris de HR -> portal_cont_intentii / portal_cont_coada / portal_telefon_confirmat. Nicio cale nu
--   ia un lock in ordine inversa (nimic nu blocheaza un rand de cont si apoi o fisa).
-- Fisa de securitate a-e (automatizari noi: trigger-ul de propunere, jobul de reconciliere; edge-urile au fisa lor in
--   docs/portal_angajat/F1C_RAPORT.md): (a) citesc numele / telefonul / codul / PIN-ul tastate de angajat (continut extern = DATE),
--   fisa din BD; (b) scriu doar tabelele portalului, jurnalul, notificari INTERNE catre owner (fara mail / SMS din BD; SMS-ul il trimite
--   edge-ul doar cu comutatorul pornit, prin furnizorul NO-OP); nu ating pontajul, bani, drepturi de modul; (c) DEFINER proprietar
--   postgres, search_path fix; jobul ruleaza ca postgres, doar citire + notificari; (d) angajatul (prin edge, limitat), HR / owner (RPC cu
--   drept in corp), trigger-ul (doar propune), jobul (dezactivat); (e) crearea contului = clic HR; SMS-urile reale si hook-ul = "da" separat.
-- Refuzurile: 42501 (acces), PT400 / PT404 / PT409 (PostgREST HTTP 400 / 404 / 409, nimic scris); mesajul = codul PORTAL_*.
-- IZO_PORTI: nu atinge niciun obiect amprentat de portile Izometrie (fara izo / executie_*, fara SQL dinamic in DEFINER, fara storage ACL).
-- Revenire: supabase/revenire/20270306b_portal_f1c_login_conturi_ROLLBACK.sql (refuza daca exista date / istoric F1c; se revine INAINTEA 20270305a).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270306b_portal_f1c_login_conturi:' || txid_current() THEN
    RAISE EXCEPTION '20270306b: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270306b: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270306b: necesita READ COMMITTED';
  END IF;
  -- CREATE TRIGGER pe employees / FK-urile spre employees si conturi_teren: nu stau la coada in spatele unor tranzactii lungi
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $stare$
DECLARE v text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('portal_setari', 'portal_telefon_confirmat',
          'portal_conturi_login', 'portal_dispozitive', 'portal_coduri_activare', 'portal_sms_trimiteri', 'portal_sesiuni', 'portal_acces_jurnal',
          'portal_cont_coada', 'portal_cont_intentii'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_portal_nume_cheie', 'fn_portal_telefon_e164',
          'fn_portal_pin_slab', 'fn_portal_cont_eligibil_server', 'fn_portal_rol_server', 'fn_portal_sursa_admite', 'fn_portal_cont_login_blocheaza',
          'fn_portal_cod_nou', 'fn_portal_bcrypt_fals', 'fn_portal_jurnal', 'fn_portal_jwt_sesiune', 'fn_portal_sesiune_valida', 'fn_portal_hr_poate', 'fn_portal_telefon_valabil', 'fn_portal_candidati', 'fn_portal_telefon_schimbat',
          'fn_portal_login', 'fn_portal_activare_confirma', 'fn_portal_sms_cere', 'fn_portal_sms_rezultat', 'fn_portal_sesiune_porneste',
          'fn_portal_sesiune_inchide', 'fn_portal_sesiune_stare', 'fn_portal_conturi_lista', 'fn_portal_activare_emite', 'fn_portal_telefon_confirma',
          'fn_portal_dispozitiv_revoca', 'fn_portal_acces_reseteaza', 'fn_portal_propunere_inchide', 'fn_portal_cont_creare_drept',
          'fn_portal_cont_propune', 'fn_portal_cont_reconciliere', 'fn_portal_porti_lipsa_f1c'))
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.employees')
                  AND t.tgname IN ('trg_portal_cont_propune', 'trg_portal_telefon_schimbat')) THEN
    RAISE EXCEPTION '20270306b: obiectele F1c exista deja (aplicata?)';
  END IF;
  IF to_regclass('public.employees') IS NULL OR to_regclass('public.profiles') IS NULL OR to_regclass('public.conturi_teren') IS NULL
     OR to_regclass('public.conturi_tip') IS NULL OR to_regclass('public.portal_provisioning') IS NULL OR to_regclass('public.user_module_access') IS NULL
     OR to_regclass('public.notifications') IS NULL OR to_regclass('auth.users') IS NULL OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'teren')
     OR to_regprocedure('auth.uid()') IS NULL OR to_regprocedure('auth.jwt()') IS NULL
     OR to_regprocedure('extensions.crypt(text, text)') IS NULL OR to_regprocedure('extensions.gen_salt(text, integer)') IS NULL
     OR to_regprocedure('extensions.gen_random_bytes(integer)') IS NULL
     OR to_regclass('cron.job') IS NULL OR to_regprocedure('cron.schedule(text, text, text)') IS NULL
     OR to_regprocedure('cron.alter_job(bigint, text, text, text, text, boolean)') IS NULL OR to_regprocedure('cron.unschedule(text)') IS NULL THEN
    RAISE EXCEPTION '20270306b: lipsesc obiectele de baza (conturi teren / provisioning / pgcrypto in extensions / pg_cron / auth.jwt)';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job j WHERE j.jobname = 'portal_cont_reconciliere') THEN
    RAISE EXCEPTION '20270306b: jobul portal_cont_reconciliere exista deja';
  END IF;
  -- coloanele citite / scrise (forma revizuita)
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.employees'::regclass AND NOT a.attisdropped
         AND a.attname IN ('id', 'name', 'active', 'termination_date', 'telefon', 'data_nasterii', 'cnp'))
     IS DISTINCT FROM 'active:boolean,cnp:text,data_nasterii:date,id:integer,name:text,telefon:text,termination_date:date'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.conturi_teren'::regclass AND NOT a.attisdropped
         AND a.attname IN ('auth_user_id', 'employee_id', 'stare', 'creat_la'))
     IS DISTINCT FROM 'auth_user_id:uuid,creat_la:timestamp with time zone,employee_id:integer,stare:text'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.portal_provisioning'::regclass AND NOT a.attisdropped
         AND a.attname IN ('provisioning_id', 'employee_id', 'email_calculat', 'stare', 'cerut_de', 'cerut_la', 'auth_user_id'))
     IS DISTINCT FROM 'auth_user_id:uuid,cerut_de:uuid,cerut_la:timestamp with time zone,email_calculat:text,employee_id:integer,provisioning_id:uuid,stare:text'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.profiles'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'role', 'is_owner', 'employee_id'))
     IS DISTINCT FROM 'employee_id:bigint,id:uuid,is_owner:boolean,role:text'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.notifications'::regclass AND NOT a.attisdropped
         AND a.attname IN ('profile_id', 'type', 'modul', 'title', 'message', 'link_to', 'created_at'))
     IS DISTINCT FROM 'created_at:timestamp with time zone,link_to:text,message:text,modul:text,profile_id:uuid,title:text,type:text'
     -- auth.users: email e character varying(255) pe Supabase (text in fixture); se citeste ca text
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, NULL), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'auth.users'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'banned_until'))
     IS DISTINCT FROM 'banned_until:timestamp with time zone,id:uuid'
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'auth.users'::regclass AND NOT a.attisdropped AND a.attname = 'email'
                      AND a.atttypid IN ('text'::regtype, 'character varying'::regtype)) THEN
    RAISE EXCEPTION '20270306b: coloanele tabelelor citite nu au forma asteptata';
  END IF;
  -- functiile pe care se sprijina F1c: corpul revizuit, DEFINER, proprietar postgres, search_path fix (aceeasi forma ca preflight-ul F1a)
  FOR v IN SELECT f FROM (VALUES
      ('public.fn_teren_eligibil(uuid)=e839e261dd944980ed77ac742a9d91ec'),
      ('public.fn_portal_angajat_eligibil(integer)=dd5f9719dbaafaa3db6341a816ddd632'),
      ('public.fn_concediu_este_hr(uuid)=a5353227ea48174a643ef0ec9ab356fc')) x(f) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(split_part(v, '=', 1)) AND p.prosecdef
                     AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                     AND md5(replace(p.prosrc, chr(13), '')) = split_part(v, '=', 2)) THEN
      RAISE EXCEPTION '20270306b: % lipseste sau nu e cea revizuita - nimic schimbat', split_part(v, '=', 1);
    END IF;
  END LOOP;
  -- F1a aplicata, in forma revizuita: punctul de identitate (amprenta F1a = cea din C_AMPRENTE a portii F1) si poarta F1 (corpul)
  IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                 || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
        FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_angajat_curent()')) IS DISTINCT FROM '19d24e719305e94ee5b7fe2e1c65dcef'
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_f1()'))
        IS DISTINCT FROM '1fee08b51fc0743ab19e8e9ac1678ea7' THEN
    RAISE EXCEPTION '20270306b: F1a (20270305a) nu e aplicata in forma revizuita - nimic schimbat';
  END IF;
  -- auth.jwt(): corpul de productie (ancora revizuita din 20261119a, md5 pe pg_get_functiondef), INVOKER
  IF (SELECT md5(pg_get_functiondef(p.oid)) FROM pg_proc p WHERE p.oid = to_regprocedure('auth.jwt()')) IS DISTINCT FROM '20054548ba2003f61a6bcb472175700b'
     OR (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = to_regprocedure('auth.jwt()')) IS NOT FALSE THEN
    RAISE EXCEPTION '20270306b: auth.jwt() nu e cea revizuita - nimic schimbat';
  END IF;
  -- pgcrypto: functiile din schema extensions, INVOKER (bcrypt + octeti aleatori)
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid IN (to_regprocedure('extensions.crypt(text, text)'), to_regprocedure('extensions.gen_salt(text, integer)'),
               to_regprocedure('extensions.gen_random_bytes(integer)')) AND p.prosecdef)
     OR NOT has_function_privilege('extensions.crypt(text, text)', 'EXECUTE') OR NOT has_function_privilege('extensions.gen_salt(text, integer)', 'EXECUTE')
     OR NOT has_function_privilege('extensions.gen_random_bytes(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION '20270306b: pgcrypto (extensions) nu e in forma asteptata';
  END IF;
  -- starea portii F1 INAINTE: dupa migrare poarta F1c trebuie sa fie identica (nicio abatere noua adusa de F1c)
  PERFORM set_config('gazpet.f1c_porti_inainte', coalesce(array_to_string(public.fn_portal_porti_lipsa_f1(), chr(30)), 'NULL'), true);
END $stare$;

-- --- 1. Tabele (RLS activ, fara politici, fara drepturi pentru PUBLIC / anon / authenticated / service_role / teren) -----------------
CREATE TABLE public.portal_setari (
  id boolean PRIMARY KEY DEFAULT true CONSTRAINT portal_setari_unic_ck CHECK (id),
  sms_activare boolean NOT NULL DEFAULT false,
  instalat_la timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.portal_setari (id) VALUES (true);
-- starea fiselor vazuta de portal (spec 6.1, sursa durabila a reconcilierii): la instalare FOTOGRAFIA tuturor fiselor (activ = starea de atunci,
-- la = momentul instalarii: fara backfill), apoi trigger-ul o actualizeaza la FIECARE schimbare a lui active (si la fisele noi), separat de propunere.
-- O activare ale carei scrieri s-au pierdut ramane vizibila: fisa noua fara rand, sau fisa activa al carei rand spune inca "inactiv".
CREATE TABLE public.portal_cont_intentii (
  employee_id integer PRIMARY KEY REFERENCES public.employees(id) ON DELETE CASCADE,
  activ boolean NOT NULL,
  la timestamptz NOT NULL
);
INSERT INTO public.portal_cont_intentii (employee_id, activ, la) SELECT e.id, e.active IS TRUE, now() FROM public.employees e;
-- ON DELETE CASCADE (si la coada): date derivate din fisa; stergerea unei fise (ex. creata gresit) nu trebuie blocata de portal.
-- Ordinea: randul fisei (DELETE) -> randurile derivate, aceeasi ca la confirmare (employees FOR SHARE -> confirmarea).
CREATE TABLE public.portal_telefon_confirmat (
  employee_id integer PRIMARY KEY REFERENCES public.employees(id) ON DELETE CASCADE,
  telefon_e164 text NOT NULL CONSTRAINT portal_telefon_confirmat_e164_ck CHECK (telefon_e164 ~ '^[+]407[0-9]{8}$'),
  confirmat_de uuid NOT NULL,
  confirmat_la timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.portal_conturi_login (
  auth_user_id uuid PRIMARY KEY REFERENCES public.conturi_teren(auth_user_id),
  employee_id integer NOT NULL UNIQUE REFERENCES public.employees(id),
  pin_hash text CONSTRAINT portal_conturi_login_pin_ck CHECK (pin_hash IS NULL OR pin_hash ~ '^[$]2[abxy][$][0-9]{2}[$][./A-Za-z0-9]{53}$'),
  pin_setat_la timestamptz,
  pin_esecuri integer NOT NULL DEFAULT 0 CONSTRAINT portal_conturi_login_pin_esecuri_ck CHECK (pin_esecuri BETWEEN 0 AND 4),
  pin_blocat_pana_la timestamptz,
  cod_esecuri integer NOT NULL DEFAULT 0 CONSTRAINT portal_conturi_login_cod_esecuri_ck CHECK (cod_esecuri BETWEEN 0 AND 4),
  cod_blocat_pana_la timestamptz,
  sesiune_versiune bigint NOT NULL DEFAULT 0 CONSTRAINT portal_conturi_login_versiune_ck CHECK (sesiune_versiune >= 0),
  creat_la timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT portal_conturi_login_pin_la_ck CHECK ((pin_hash IS NULL) = (pin_setat_la IS NULL))
);
CREATE TABLE public.portal_dispozitive (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid NOT NULL REFERENCES public.portal_conturi_login(auth_user_id),
  cheie_sha256 bytea NOT NULL CONSTRAINT portal_dispozitive_cheie_key UNIQUE CONSTRAINT portal_dispozitive_cheie_ck CHECK (octet_length(cheie_sha256) = 32),
  stare text NOT NULL DEFAULT 'activ' CONSTRAINT portal_dispozitive_stare_ck CHECK (stare IN ('activ', 'revocat')),
  creat_prin text NOT NULL CONSTRAINT portal_dispozitive_creat_prin_ck CHECK (creat_prin IN ('sms', 'qr', 'hartie')),
  creat_la timestamptz NOT NULL DEFAULT clock_timestamp(),
  ultima_logare_la timestamptz,
  revocat_la timestamptz,
  revocat_motiv text,
  revocat_de uuid,
  CONSTRAINT portal_dispozitive_revocat_ck CHECK ((stare = 'activ') = (revocat_la IS NULL)
    AND (stare = 'activ') = (revocat_motiv IS NULL) AND (revocat_motiv IS NULL OR revocat_motiv ~ '^[a-z_0-9]{2,40}$'))
);
CREATE INDEX portal_dispozitive_cont_idx ON public.portal_dispozitive (auth_user_id) WHERE stare = 'activ';
CREATE TABLE public.portal_coduri_activare (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  auth_user_id uuid NOT NULL REFERENCES public.portal_conturi_login(auth_user_id),
  tip text NOT NULL CONSTRAINT portal_coduri_activare_tip_ck CHECK (tip IN ('sms', 'qr', 'hartie')),
  cod_sha256 bytea NOT NULL CONSTRAINT portal_coduri_activare_cod_key UNIQUE CONSTRAINT portal_coduri_activare_cod_ck CHECK (octet_length(cod_sha256) = 32),
  emis_de uuid,
  emis_la timestamptz NOT NULL DEFAULT clock_timestamp(),
  expira_la timestamptz NOT NULL,
  stare text NOT NULL DEFAULT 'activ' CONSTRAINT portal_coduri_activare_stare_ck CHECK (stare IN ('activ', 'consumat', 'inlocuit', 'blocat', 'revocat')),
  incercari_gresite integer NOT NULL DEFAULT 0 CONSTRAINT portal_coduri_activare_incercari_ck CHECK (incercari_gresite BETWEEN 0 AND 5),
  consumat_la timestamptz,
  dispozitiv_id uuid REFERENCES public.portal_dispozitive(id),
  -- codul SMS e legat de numarul catre care a plecat: la consum numarul tastat = acesta = numarul (confirmat, unic) de ACUM al fisei
  telefon_e164 text CONSTRAINT portal_coduri_activare_e164_ck CHECK (telefon_e164 IS NULL OR telefon_e164 ~ '^[+]407[0-9]{8}$'),
  CONSTRAINT portal_coduri_activare_emis_ck CHECK ((tip = 'sms') = (emis_de IS NULL) AND (tip = 'sms') = (telefon_e164 IS NOT NULL)),
  CONSTRAINT portal_coduri_activare_consum_ck CHECK ((stare = 'consumat') = (consumat_la IS NOT NULL) AND (consumat_la IS NULL) = (dispozitiv_id IS NULL)),
  CONSTRAINT portal_coduri_activare_expira_ck CHECK (expira_la > emis_la AND expira_la <= emis_la + interval '7 days')
);
-- un singur cod activ pe cont si pe canal (SMS / fata in fata): o cerere SMS nu anuleaza codul pe hartie dat de HR si invers
CREATE UNIQUE INDEX portal_coduri_activare_activ_unic ON public.portal_coduri_activare (auth_user_id, (tip = 'sms')) WHERE stare = 'activ';
CREATE TABLE public.portal_sms_trimiteri (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cod_id bigint NOT NULL CONSTRAINT portal_sms_trimiteri_cod_key UNIQUE REFERENCES public.portal_coduri_activare(id),
  telefon_e164 text NOT NULL CONSTRAINT portal_sms_trimiteri_e164_ck CHECK (telefon_e164 ~ '^[+]407[0-9]{8}$'),
  stare text NOT NULL DEFAULT 'de_trimis' CONSTRAINT portal_sms_trimiteri_stare_ck CHECK (stare IN ('de_trimis', 'trimis', 'esuat', 'necunoscut')),
  creat_la timestamptz NOT NULL DEFAULT clock_timestamp(),
  rezultat_la timestamptz,
  CONSTRAINT portal_sms_trimiteri_rezultat_ck CHECK ((stare = 'de_trimis') = (rezultat_la IS NULL))
);
CREATE TABLE public.portal_sesiuni (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  auth_user_id uuid NOT NULL REFERENCES public.portal_conturi_login(auth_user_id),
  dispozitiv_id uuid NOT NULL REFERENCES public.portal_dispozitive(id),
  versiune bigint NOT NULL,
  tichet_sha256 bytea NOT NULL CONSTRAINT portal_sesiuni_tichet_key UNIQUE CONSTRAINT portal_sesiuni_tichet_ck CHECK (octet_length(tichet_sha256) = 32),
  creata_la timestamptz NOT NULL,
  tichet_expira_la timestamptz NOT NULL,
  expira_la timestamptz NOT NULL,
  session_id uuid CONSTRAINT portal_sesiuni_session_key UNIQUE,
  pornita_la timestamptz,
  revocata_la timestamptz,
  revocata_motiv text,
  CONSTRAINT portal_sesiuni_pornita_ck CHECK ((session_id IS NULL) = (pornita_la IS NULL)),
  CONSTRAINT portal_sesiuni_revocata_ck CHECK ((revocata_la IS NULL) = (revocata_motiv IS NULL)
    AND (revocata_motiv IS NULL OR revocata_motiv ~ '^[a-z_0-9]{2,40}$')),
  -- TTL ABSOLUT (spec 2.5): sesiunea nu se poate prelungi; tichetul expira inaintea sesiunii
  CONSTRAINT portal_sesiuni_ttl_ck CHECK (tichet_expira_la > creata_la AND tichet_expira_la <= expira_la
    AND expira_la > creata_la AND expira_la <= creata_la + interval '15 minutes')
);
CREATE INDEX portal_sesiuni_cont_idx ON public.portal_sesiuni (auth_user_id) WHERE revocata_la IS NULL;
CREATE INDEX portal_sesiuni_dispozitiv_idx ON public.portal_sesiuni (dispozitiv_id) WHERE revocata_la IS NULL;
CREATE TABLE public.portal_acces_jurnal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  la timestamptz NOT NULL DEFAULT clock_timestamp(),
  actiune text NOT NULL CONSTRAINT portal_acces_jurnal_actiune_ck CHECK (actiune ~ '^[a-z_]{3,40}$'),
  rezultat text NOT NULL CONSTRAINT portal_acces_jurnal_rezultat_ck CHECK (rezultat ~ '^[a-z_0-9]{2,40}$'),
  auth_user_id uuid,
  employee_id integer,
  dispozitiv_id uuid,
  cod_id bigint,
  sursa_hmac text CONSTRAINT portal_acces_jurnal_sursa_ck CHECK (sursa_hmac IS NULL OR sursa_hmac ~ '^[0-9a-f]{64}$'),
  actor uuid,
  motiv text CONSTRAINT portal_acces_jurnal_motiv_ck CHECK (motiv IS NULL OR (char_length(motiv) BETWEEN 1 AND 300 AND motiv ~ '[^[:space:]]'))
);
CREATE INDEX portal_acces_jurnal_sursa_idx ON public.portal_acces_jurnal (sursa_hmac, la) WHERE sursa_hmac IS NOT NULL;
CREATE INDEX portal_acces_jurnal_cont_idx ON public.portal_acces_jurnal (auth_user_id, actiune, la) WHERE auth_user_id IS NOT NULL;
CREATE INDEX portal_acces_jurnal_dispozitiv_idx ON public.portal_acces_jurnal (dispozitiv_id, la) WHERE dispozitiv_id IS NOT NULL;
CREATE TRIGGER portal_acces_jurnal_imuabil BEFORE UPDATE OR DELETE OR TRUNCATE ON public.portal_acces_jurnal
  FOR EACH STATEMENT EXECUTE FUNCTION public.fn_conturi_jurnal_imuabil();
CREATE TABLE public.portal_cont_coada (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  employee_id integer NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  sursa text NOT NULL CONSTRAINT portal_cont_coada_sursa_ck CHECK (sursa IN ('angajat_nou', 'reactivare')),
  stare text NOT NULL DEFAULT 'propus' CONSTRAINT portal_cont_coada_stare_ck CHECK (stare IN ('propus', 'rezolvat', 'respins')),
  versiune integer NOT NULL DEFAULT 1 CONSTRAINT portal_cont_coada_versiune_ck CHECK (versiune >= 1),
  creat_la timestamptz NOT NULL DEFAULT clock_timestamp(),
  inchis_la timestamptz,
  inchis_de uuid,
  motiv text CONSTRAINT portal_cont_coada_motiv_ck CHECK (motiv IS NULL OR (char_length(motiv) BETWEEN 1 AND 300 AND motiv ~ '[^[:space:]]')),
  CONSTRAINT portal_cont_coada_inchis_ck CHECK ((stare = 'propus') = (inchis_la IS NULL) AND (inchis_la IS NULL) = (inchis_de IS NULL)
    AND (stare <> 'respins' OR motiv IS NOT NULL))
);
-- o singura propunere deschisa pe fisa (L16: cheia canonica a intentiei = fisa cat timp propunerea e deschisa)
CREATE UNIQUE INDEX portal_cont_coada_propus_unic ON public.portal_cont_coada (employee_id) WHERE stare = 'propus';

ALTER TABLE public.portal_setari ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_cont_intentii ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_telefon_confirmat ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_conturi_login ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_dispozitive ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_coduri_activare ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_sms_trimiteri ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_sesiuni ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_acces_jurnal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_cont_coada ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.portal_setari, public.portal_cont_intentii, public.portal_telefon_confirmat, public.portal_conturi_login,
  public.portal_dispozitive, public.portal_coduri_activare, public.portal_sms_trimiteri, public.portal_sesiuni, public.portal_acces_jurnal,
  public.portal_cont_coada FROM PUBLIC, anon, authenticated, service_role, teren;
REVOKE ALL ON SEQUENCE public.portal_coduri_activare_id_seq, public.portal_sms_trimiteri_id_seq, public.portal_sesiuni_id_seq,
  public.portal_acces_jurnal_id_seq, public.portal_cont_coada_id_seq FROM PUBLIC, anon, authenticated, service_role, teren;

-- --- 2. Predicate si utilitare interne (fara EXECUTE pentru clienti) ------------------------------------------------------------
-- Numele ca nume de utilizator: litere fara diacritice, mici, cuvintele sortate (ordinea "Nume Prenume" / "Prenume Nume" nu conteaza);
-- cel putin doua cuvinte. Aceeasi cheie pe fisa si pe ce tasteaza angajatul (L19). Diacriticele romanesti prin chr() (fisier ASCII).
CREATE FUNCTION public.fn_portal_nume_cheie(p_nume text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $fn$
DECLARE v text[];
BEGIN
  IF p_nume IS NULL OR char_length(p_nume) > 200 THEN RETURN NULL; END IF;
  SELECT array_agg(x.t ORDER BY x.t COLLATE "C") INTO v
    FROM regexp_split_to_table(lower(translate(p_nume,
           chr(258) || chr(194) || chr(206) || chr(536) || chr(350) || chr(538) || chr(354)
           || chr(259) || chr(226) || chr(238) || chr(537) || chr(351) || chr(539) || chr(355), 'AAISSTTaaisstt')), '[^a-z0-9]+') AS x(t)
   WHERE x.t <> '';
  IF v IS NULL OR cardinality(v) < 2 THEN RETURN NULL; END IF;
  RETURN array_to_string(v, ' ');
END $fn$;

-- Telefonul normalizat +40 (doar mobil RO: SMS-ul cere mobil); orice alta forma = NULL (calea C).
CREATE FUNCTION public.fn_portal_telefon_e164(p_telefon text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $fn$
DECLARE v text;
BEGIN
  IF p_telefon IS NULL OR char_length(p_telefon) > 40 THEN RETURN NULL; END IF;
  v := regexp_replace(p_telefon, '[[:space:]().-]', '', 'g');
  IF v ~ '^00407[0-9]{8}$' THEN v := '+' || substr(v, 3);
  ELSIF v ~ '^07[0-9]{8}$' THEN v := '+4' || v;
  ELSIF v ~ '^407[0-9]{8}$' THEN v := '+' || v;
  END IF;
  IF v ~ '^[+]407[0-9]{8}$' THEN RETURN v; END IF;
  RETURN NULL;
END $fn$;

-- PIN slab (spec 5): 6 cifre; aceeasi cifra, secventa (+1 / -1, cu trecere 9 -> 0), ababab, abcabc, aabbcc; cu fisa: data nasterii
-- (ZZLLAA / AALLZZ / LLZZAA din data_nasterii sau din CNP) si ultimele 6 cifre ale telefonului din fisa.
CREATE FUNCTION public.fn_portal_pin_slab(p_pin text, p_employee_id integer) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_d integer; v_cresc boolean := true; v_desc boolean := true; i integer; v_dn date; v_cnp text; v_tel text; v_s text; v_set text[] := '{}';
BEGIN
  IF p_pin IS NULL OR p_pin !~ '^[0-9]{6}$' THEN RETURN true; END IF;
  FOR i IN 2..6 LOOP
    v_d := (substr(p_pin, i, 1)::integer - substr(p_pin, i - 1, 1)::integer + 10) % 10;
    IF v_d <> 1 THEN v_cresc := false; END IF;
    IF v_d <> 9 THEN v_desc := false; END IF;
  END LOOP;
  IF v_cresc OR v_desc OR replace(p_pin, substr(p_pin, 1, 1), '') = ''
     OR (substr(p_pin, 1, 2) = substr(p_pin, 3, 2) AND substr(p_pin, 3, 2) = substr(p_pin, 5, 2))
     OR substr(p_pin, 1, 3) = substr(p_pin, 4, 3)
     OR (substr(p_pin, 1, 1) = substr(p_pin, 2, 1) AND substr(p_pin, 3, 1) = substr(p_pin, 4, 1) AND substr(p_pin, 5, 1) = substr(p_pin, 6, 1)) THEN
    RETURN true;
  END IF;
  IF p_employee_id IS NULL THEN RETURN false; END IF;
  SELECT e.data_nasterii, e.cnp, e.telefon INTO v_dn, v_cnp, v_tel FROM public.employees e WHERE e.id = p_employee_id;
  IF v_dn IS NOT NULL THEN
    v_set := v_set || ARRAY[to_char(v_dn, 'DDMMYY'), to_char(v_dn, 'YYMMDD'), to_char(v_dn, 'MMDDYY')];
  END IF;
  v_s := substr(regexp_replace(coalesce(v_cnp, ''), '[^0-9]', '', 'g'), 2, 6);
  IF char_length(v_s) = 6 THEN
    v_set := v_set || ARRAY[v_s, substr(v_s, 5, 2) || substr(v_s, 3, 2) || substr(v_s, 1, 2), substr(v_s, 3, 2) || substr(v_s, 5, 2) || substr(v_s, 1, 2)];
  END IF;
  v_s := regexp_replace(coalesce(v_tel, ''), '[^0-9]', '', 'g');
  IF char_length(v_s) >= 6 THEN v_set := v_set || right(v_s, 6); END IF;
  RETURN p_pin = ANY (v_set);
END $fn$;

-- Eligibilitatea contului pe calea SERVER (edge, fara JWT de angajat): ACELASI predicat ca fn_teren_eligibil (20261119a), fara garda de
-- identitate a acestuia (care cere auth.uid() = contul). Dublare inevitabila (L19) => test de paritate pe acelasi tabel de cazuri.
CREATE FUNCTION public.fn_portal_cont_eligibil_server(p_uid uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF p_uid IS NULL THEN RETURN false; END IF;
  RETURN EXISTS (SELECT 1 FROM public.conturi_teren c
    JOIN public.conturi_tip t ON t.auth_user_id = c.auth_user_id AND t.tip = 'teren'
    JOIN public.employees e ON e.id = c.employee_id
    JOIN auth.users u ON u.id = c.auth_user_id
    WHERE c.auth_user_id = p_uid AND c.stare = 'activ' AND public.fn_portal_angajat_eligibil(e.id) IS TRUE
      AND (u.banned_until IS NULL OR u.banned_until <= now()));
END $fn$;

-- Calea server (L08, exceptie declarata): rolul SQL real service_role (PostgREST: SET ROLE din JWT-ul de serviciu), nu un claim / GUC custom.
CREATE FUNCTION public.fn_portal_rol_server() RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $fn$
BEGIN
  RETURN session_user = 'service_role' OR current_setting('role', true) = 'service_role';
END $fn$;

-- Plafonul pe sursa (HMAC pe IP, calculat de edge): 30 de incercari / ora, numarate din jurnal sub lock-ul consultativ al sursei (L01).
-- Refuzurile pe sursa NU se jurnalizeaza (altfel jurnalul ar creste nelimitat); deci jurnalul are cel mult 30 de randuri / ora / sursa.
CREATE FUNCTION public.fn_portal_sursa_admite(p_sursa text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF p_sursa IS NULL OR p_sursa !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('portal.sursa:' || p_sursa, 0));
  RETURN (SELECT count(*) FROM public.portal_acces_jurnal j WHERE j.sursa_hmac = p_sursa AND j.la > clock_timestamp() - interval '1 hour') < 30;
END $fn$;

-- Randul de login al contului (creat la prima nevoie) blocat FOR UPDATE: punctul de serializare al tuturor scrierilor pe cont.
CREATE FUNCTION public.fn_portal_cont_login_blocheaza(p_uid uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  INSERT INTO public.portal_conturi_login (auth_user_id, employee_id)
  SELECT ct.auth_user_id, ct.employee_id FROM public.conturi_teren ct WHERE ct.auth_user_id = p_uid AND ct.employee_id IS NOT NULL
  ON CONFLICT (auth_user_id) DO NOTHING;
  PERFORM 1 FROM public.portal_conturi_login c WHERE c.auth_user_id = p_uid FOR UPDATE;
  RETURN FOUND;
END $fn$;

-- Coduri aleatoare (pgcrypto): SMS = 6 cifre; hartie = 10, QR = 24 de caractere din alfabetul fara confuzii (2-9, A-Z fara I L O),
-- prin respingere (fara bias de modulo).
CREATE FUNCTION public.fn_portal_cod_nou(p_tip text) RETURNS text
LANGUAGE plpgsql VOLATILE SET search_path = public, pg_temp AS $fn$
DECLARE c_alfabet CONSTANT text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; v text := ''; b bytea; i integer; x integer; n integer;
BEGIN
  IF p_tip = 'sms' THEN
    b := extensions.gen_random_bytes(4);
    RETURN lpad(((get_byte(b, 0)::bigint * 16777216 + get_byte(b, 1) * 65536 + get_byte(b, 2) * 256 + get_byte(b, 3)) % 1000000)::text, 6, '0');
  END IF;
  n := CASE p_tip WHEN 'hartie' THEN 10 WHEN 'qr' THEN 24 END;
  IF n IS NULL THEN RAISE EXCEPTION 'PORTAL_TIP_COD' USING ERRCODE = 'PT400'; END IF;
  WHILE char_length(v) < n LOOP
    b := extensions.gen_random_bytes(32);
    FOR i IN 0..31 LOOP
      x := get_byte(b, i);
      IF x < 248 AND char_length(v) < n THEN v := v || substr(c_alfabet, (x % 31) + 1, 1); END IF;
    END LOOP;
  END LOOP;
  RETURN v;
END $fn$;

-- Un calcul bcrypt pe calea de refuz: refuzurile dureaza cat o verificare reala (spec 5: timp de raspuns uniform).
CREATE FUNCTION public.fn_portal_bcrypt_fals(p_pin text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SET search_path = public, pg_temp AS $fn$
BEGIN
  RETURN extensions.crypt(coalesce(p_pin, '000000'), extensions.gen_salt('bf', 10)) IS NOT NULL;
END $fn$;

-- Jurnalul de acces (append-only): o singura forma de scriere.
CREATE FUNCTION public.fn_portal_jurnal(p_actiune text, p_rezultat text, p_uid uuid, p_emp integer, p_disp uuid, p_cod bigint, p_sursa text,
  p_actor uuid, p_motiv text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  INSERT INTO public.portal_acces_jurnal (actiune, rezultat, auth_user_id, employee_id, dispozitiv_id, cod_id, sursa_hmac, actor, motiv)
  VALUES (p_actiune, p_rezultat, p_uid, coalesce(p_emp, (SELECT ct.employee_id FROM public.conturi_teren ct WHERE ct.auth_user_id = p_uid)),
          p_disp, p_cod, p_sursa, p_actor, p_motiv);
END $fn$;

-- session_id din JWT-ul verificat de PostgREST (auth.jwt(), corpul revizuit in preflight); forma invalida = NULL (refuz).
CREATE FUNCTION public.fn_portal_jwt_sesiune() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v text;
BEGIN
  v := auth.jwt() ->> 'session_id';
  IF v IS NULL OR v !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
  RETURN v::uuid;
END $fn$;

-- Poarta de 15 minute (spec 2.5): sesiunea GoTrue din JWT e legata de o sesiune de portal pornita, nerevocata, neexpirata (TTL absolut,
-- ceasul real), pe versiunea curenta a contului (un login nou o incrementeaza => cele vechi cad atomic), de pe un dispozitiv activ al contului.
CREATE FUNCTION public.fn_portal_sesiune_valida(p_uid uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_sid uuid := public.fn_portal_jwt_sesiune();
BEGIN
  IF p_uid IS NULL OR v_sid IS NULL THEN RETURN false; END IF;
  RETURN EXISTS (SELECT 1 FROM public.portal_sesiuni s
    JOIN public.portal_conturi_login c ON c.auth_user_id = s.auth_user_id AND c.sesiune_versiune = s.versiune
    JOIN public.portal_dispozitive d ON d.id = s.dispozitiv_id AND d.auth_user_id = s.auth_user_id AND d.stare = 'activ'
    WHERE s.session_id = v_sid AND s.auth_user_id = p_uid AND s.pornita_la IS NOT NULL AND s.revocata_la IS NULL
      AND s.expira_la > clock_timestamp());
END $fn$;

-- Dreptul HR pe o fisa (L19: fn_concediu_este_hr, ca in F1a) si niciodata pe propria fisa.
CREATE FUNCTION public.fn_portal_hr_poate(p_uid uuid, p_employee_id integer) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF p_uid IS NULL OR p_employee_id IS NULL OR public.fn_concediu_este_hr(p_uid) IS NOT TRUE THEN RETURN false; END IF;
  RETURN NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_uid AND p.employee_id = p_employee_id);
END $fn$;

-- --- 3. Punctul unic de identitate al portalului (F1a), cu poarta de sesiune ----------------------------------------------------
-- Identitatea portalului (L08): auth.uid() -> contul teren activ si eligibil (fn_teren_eligibil, la FIECARE apel) + sesiunea de portal
-- valida (F1c, spec 2.5) -> fisa. Refuz generic 42501.
CREATE OR REPLACE FUNCTION public.fn_portal_angajat_curent() RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_emp integer;
BEGIN
  IF v_uid IS NULL OR public.fn_teren_eligibil(v_uid) IS NOT TRUE OR public.fn_portal_sesiune_valida(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  SELECT ct.employee_id INTO v_emp FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.stare = 'activ';
  IF v_emp IS NULL THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  RETURN v_emp;
END $fn$;

-- --- 4. Calea server (edge-ul portal-acces, service_role; raspunsuri uniforme) -----------------------------------------------------
-- Login (spec 5): cheia dispozitivului + numele + PIN-ul, la fiecare deschidere. Succes = tichet unic (2 min) pentru sesiunea de 15 min;
-- versiunea de sesiune a contului creste (CAS sub lock), sesiunile vechi se revoca. Refuz = EXACT {"ok": false}.
CREATE FUNCTION public.fn_portal_login(p_dispozitiv uuid, p_cheie text, p_nume text, p_pin text, p_sursa text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  c_refuz CONSTANT jsonb := '{"ok": false}';
  v_uid uuid; v_c public.portal_conturi_login%ROWTYPE; v_d public.portal_dispozitive%ROWTYPE; v_nume text; v_motiv text;
  v_ok boolean; v_now timestamptz; v_tichet text; v_ver bigint; v_email text; v_n integer; v_blocat timestamptz;
BEGIN
  IF public.fn_portal_rol_server() IS NOT TRUE THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  IF p_sursa IS NULL OR p_sursa !~ '^[0-9a-f]{64}$' OR p_dispozitiv IS NULL OR p_cheie IS NULL OR p_cheie !~ '^[0-9a-f]{64}$'
     OR public.fn_portal_nume_cheie(p_nume) IS NULL OR p_pin IS NULL OR p_pin !~ '^[0-9]{6}$' THEN
    PERFORM public.fn_portal_bcrypt_fals(p_pin);
    RETURN c_refuz;
  END IF;
  -- ordinea (L06): sursa -> contul -> dispozitivul
  IF public.fn_portal_sursa_admite(p_sursa) IS NOT TRUE THEN
    PERFORM public.fn_portal_bcrypt_fals(p_pin);
    RETURN c_refuz;
  END IF;
  SELECT d.auth_user_id INTO v_uid FROM public.portal_dispozitive d WHERE d.id = p_dispozitiv;
  IF v_uid IS NOT NULL THEN
    SELECT * INTO v_c FROM public.portal_conturi_login c WHERE c.auth_user_id = v_uid FOR UPDATE;
    SELECT * INTO v_d FROM public.portal_dispozitive d WHERE d.id = p_dispozitiv FOR UPDATE;
  END IF;
  v_now := clock_timestamp();
  -- refuzuri care NU consuma incercari (dispozitiv necunoscut / revocat, cont neeligibil, blocare in curs, fara PIN)
  IF v_uid IS NULL OR v_c.auth_user_id IS NULL THEN v_motiv := 'dispozitiv_necunoscut';
  ELSIF v_d.stare IS DISTINCT FROM 'activ' OR v_d.auth_user_id IS DISTINCT FROM v_uid THEN v_motiv := 'dispozitiv_revocat';
  ELSIF public.fn_portal_cont_eligibil_server(v_uid) IS NOT TRUE THEN v_motiv := 'cont_neeligibil';
  ELSIF v_c.pin_blocat_pana_la > v_now THEN v_motiv := 'blocat';
  ELSIF v_c.pin_hash IS NULL THEN v_motiv := 'fara_pin';
  END IF;
  IF v_motiv IS NOT NULL THEN
    PERFORM public.fn_portal_bcrypt_fals(p_pin);
    PERFORM public.fn_portal_jurnal('login', v_motiv, v_uid, NULL, CASE WHEN v_uid IS NOT NULL THEN p_dispozitiv END, NULL, p_sursa, NULL, NULL);
    RETURN c_refuz;
  END IF;
  -- credentialele (cheia dispozitivului + numele + PIN-ul): bcrypt calculat mereu, o greseala la oricare = o incercare consumata
  SELECT e.name INTO v_nume FROM public.conturi_teren ct JOIN public.employees e ON e.id = ct.employee_id WHERE ct.auth_user_id = v_uid;
  v_ok := (extensions.crypt(p_pin, v_c.pin_hash) = v_c.pin_hash);
  v_ok := v_ok AND v_d.cheie_sha256 = sha256(convert_to(p_cheie, 'UTF8'))
          AND public.fn_portal_nume_cheie(p_nume) IS NOT DISTINCT FROM public.fn_portal_nume_cheie(v_nume);
  IF v_ok IS NOT TRUE THEN
    UPDATE public.portal_conturi_login c
       SET pin_esecuri = CASE WHEN c.pin_esecuri + 1 >= 5 THEN 0 ELSE c.pin_esecuri + 1 END,
           pin_blocat_pana_la = CASE WHEN c.pin_esecuri + 1 >= 5 THEN v_now + interval '30 minutes' ELSE c.pin_blocat_pana_la END
     WHERE c.auth_user_id = v_uid
    RETURNING c.pin_blocat_pana_la INTO v_blocat;
    PERFORM public.fn_portal_jurnal('login', CASE WHEN v_blocat > v_now THEN 'gresit_blocat_30m' ELSE 'gresit' END, v_uid, NULL, p_dispozitiv,
      NULL, p_sursa, NULL, NULL);
    SELECT count(*) INTO v_n FROM public.portal_acces_jurnal j
     WHERE j.dispozitiv_id = p_dispozitiv AND j.actiune = 'login' AND j.rezultat IN ('gresit', 'gresit_blocat_30m') AND j.la > v_now - interval '24 hours';
    IF v_n >= 10 THEN
      UPDATE public.portal_dispozitive SET stare = 'revocat', revocat_la = v_now, revocat_motiv = 'pin_gresit_24h'
       WHERE id = p_dispozitiv AND stare = 'activ';
      UPDATE public.portal_sesiuni SET revocata_la = v_now, revocata_motiv = 'dispozitiv_revocat'
       WHERE dispozitiv_id = p_dispozitiv AND revocata_la IS NULL;
      -- fara sursa: plafonul pe sursa numara exact O intrare pe cerere
      PERFORM public.fn_portal_jurnal('login', 'dispozitiv_revocat_10_24h', v_uid, NULL, p_dispozitiv, NULL, NULL, NULL, NULL);
    END IF;
    RETURN c_refuz;
  END IF;
  UPDATE public.portal_conturi_login c SET pin_esecuri = 0, pin_blocat_pana_la = NULL, sesiune_versiune = c.sesiune_versiune + 1
   WHERE c.auth_user_id = v_uid AND c.sesiune_versiune = v_c.sesiune_versiune
  RETURNING c.sesiune_versiune INTO v_ver;
  IF v_ver IS NULL THEN RAISE EXCEPTION 'PORTAL_CONFLICT' USING ERRCODE = 'PT409'; END IF;
  UPDATE public.portal_sesiuni SET revocata_la = v_now, revocata_motiv = 'login_nou' WHERE auth_user_id = v_uid AND revocata_la IS NULL;
  v_tichet := encode(extensions.gen_random_bytes(32), 'hex');
  INSERT INTO public.portal_sesiuni (auth_user_id, dispozitiv_id, versiune, tichet_sha256, creata_la, tichet_expira_la, expira_la)
  VALUES (v_uid, p_dispozitiv, v_ver, sha256(convert_to(v_tichet, 'UTF8')), v_now, v_now + interval '2 minutes', v_now + interval '15 minutes');
  UPDATE public.portal_dispozitive SET ultima_logare_la = v_now WHERE id = p_dispozitiv;
  SELECT u.email::text INTO v_email FROM auth.users u WHERE u.id = v_uid;
  PERFORM public.fn_portal_jurnal('login', 'ok', v_uid, NULL, p_dispozitiv, NULL, p_sursa, NULL, NULL);
  RETURN jsonb_build_object('ok', true, 'auth_user_id', v_uid, 'email', v_email, 'tichet', v_tichet, 'expira_la', v_now + interval '15 minutes');
END $fn$;

-- Valabilitatea numarului pentru calea B (o singura definitie, L19; la emiterea SMS si la consumul codului SMS): numarul e confirmat fata
-- in fata pe fisa (confirmarea dispare la orice schimbare a numarului din fisa: trg_portal_telefon_schimbat) si e unic intre fisele active.
-- Faptul ca numarul tastat e numarul de ACUM al fisei il impune selectia candidatilor (refacuta dupa lock-uri).
CREATE FUNCTION public.fn_portal_telefon_valabil(p_employee_id integer, p_tel text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF p_employee_id IS NULL OR p_tel IS NULL THEN RETURN false; END IF;
  RETURN EXISTS (SELECT 1 FROM public.portal_telefon_confirmat t WHERE t.employee_id = p_employee_id AND t.telefon_e164 = p_tel)
     AND NOT EXISTS (SELECT 1 FROM public.employees e2 WHERE e2.id <> p_employee_id AND e2.active IS TRUE
                       AND public.fn_portal_telefon_e164(e2.telefon) = p_tel);
END $fn$;

-- Candidatii unei cereri anonime (activare / SMS): conturile teren active si eligibile ale fiselor cu acelasi nume (si acelasi numar de ACUM,
-- daca e dat). p_dintre: restrange la un set deja ales (recitirea dupa lock-uri). Rezultat ordonat dupa auth_user_id (ordinea lock-urilor).
CREATE FUNCTION public.fn_portal_candidati(p_nume text, p_tel text, p_dintre uuid[]) RETURNS TABLE(auth_user_id uuid, employee_id integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  RETURN QUERY
  SELECT ct.auth_user_id, ct.employee_id FROM public.conturi_teren ct JOIN public.employees e ON e.id = ct.employee_id
   WHERE ct.stare = 'activ' AND public.fn_portal_nume_cheie(e.name) = p_nume
     AND (p_tel IS NULL OR public.fn_portal_telefon_e164(e.telefon) = p_tel)
     AND (p_dintre IS NULL OR ct.auth_user_id = ANY (p_dintre))
     AND public.fn_portal_cont_eligibil_server(ct.auth_user_id) IS TRUE
   ORDER BY ct.auth_user_id;
END $fn$;

-- Activarea unui dispozitiv (B: nume + telefon + cod SMS; C: nume + cod de pe hartie / QR) + alegerea PIN-ului.
-- Candidatii = fn_portal_candidati; codul se cauta DOAR printre codurile lor active (hash pe cont + cod). Lock-uri: fisele candidatilor
-- (FOR SHARE, ORDER BY id) -> conturile (ORDER BY auth_user_id) -> codurile (ORDER BY id); DUPA lock-uri: ceasul, candidatii recititi, expirarea,
-- la codul SMS legatura cu numarul (codul a plecat catre numarul tastat, care e acum confirmat si unic). Exact o potrivire => consum atomic
-- (CAS pe stare + expirare) + dispozitiv nou (max 2) + PIN bcrypt + sesiunile vechi revocate. Altfel = o incercare gresita pe fiecare
-- candidat (5 => codul blocat, activarea contului blocata 24 h) si {"ok": false}. Raspunsurile distincte (pin_slab, dispozitive_maxim) apar
-- DOAR dupa un cod valid; codul nu se consuma. Fiecare refuz trece printr-un calcul bcrypt. Plafonul pe sursa: O intrare pe cerere.
CREATE FUNCTION public.fn_portal_activare_confirma(p_nume text, p_telefon text, p_cod text, p_cheie text, p_pin text, p_sursa text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  c_refuz CONSTANT jsonb := '{"ok": false}';
  v_cod text := upper(regexp_replace(coalesce(p_cod, ''), '[^0-9A-Za-z]', '', 'g'));
  v_nume text := public.fn_portal_nume_cheie(p_nume); v_tel text; v_now timestamptz; v_cand uuid[]; v_emps integer[]; v_uid uuid; r record;
  v_match public.portal_coduri_activare%ROWTYPE; v_nmatch integer := 0; v_emp integer; v_n integer; v_dev uuid;
BEGIN
  IF public.fn_portal_rol_server() IS NOT TRUE THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  IF p_telefon IS NOT NULL THEN v_tel := public.fn_portal_telefon_e164(p_telefon); END IF;
  IF p_sursa IS NULL OR p_sursa !~ '^[0-9a-f]{64}$' OR p_cheie IS NULL OR p_cheie !~ '^[0-9a-f]{64}$' OR v_nume IS NULL
     OR p_pin IS NULL OR p_pin !~ '^[0-9]{6}$' OR v_cod !~ '^([0-9]{6}|[2-9A-HJKMNP-Z]{10}|[2-9A-HJKMNP-Z]{24})$'
     OR (p_telefon IS NOT NULL AND v_tel IS NULL) THEN
    PERFORM public.fn_portal_bcrypt_fals(p_pin);
    RETURN c_refuz;
  END IF;
  IF public.fn_portal_sursa_admite(p_sursa) IS NOT TRUE THEN
    PERFORM public.fn_portal_bcrypt_fals(p_pin);
    RETURN c_refuz;
  END IF;
  SELECT array_agg(c.auth_user_id ORDER BY c.auth_user_id), array_agg(c.employee_id ORDER BY c.employee_id) INTO v_cand, v_emps
    FROM public.fn_portal_candidati(v_nume, v_tel, NULL) c;
  IF v_cand IS NOT NULL THEN
    PERFORM 1 FROM public.employees e WHERE e.id = ANY (v_emps) ORDER BY e.id FOR SHARE;
    FOREACH v_uid IN ARRAY v_cand LOOP PERFORM public.fn_portal_cont_login_blocheaza(v_uid); END LOOP;
    -- recitirea dupa lock-uri (numele / numarul / eligibilitatea pot fi schimbate in asteptare)
    SELECT array_agg(c.auth_user_id ORDER BY c.auth_user_id) INTO v_cand FROM public.fn_portal_candidati(v_nume, v_tel, v_cand) c;
  END IF;
  v_now := clock_timestamp();
  IF v_cand IS NULL THEN
    PERFORM public.fn_portal_bcrypt_fals(p_pin);
    PERFORM public.fn_portal_jurnal('activare', 'necunoscut', NULL, NULL, NULL, NULL, p_sursa, NULL, NULL);
    RETURN c_refuz;
  END IF;
  FOR r IN SELECT k.* FROM public.portal_coduri_activare k WHERE k.auth_user_id = ANY (v_cand) AND k.stare = 'activ' ORDER BY k.id FOR UPDATE LOOP
    IF r.expira_la > clock_timestamp()
       AND r.cod_sha256 = sha256(convert_to(r.auth_user_id::text || ':' || v_cod, 'UTF8'))
       AND NOT EXISTS (SELECT 1 FROM public.portal_conturi_login c WHERE c.auth_user_id = r.auth_user_id AND c.cod_blocat_pana_la > v_now)
       AND (r.tip <> 'sms' OR (r.telefon_e164 = v_tel
            AND public.fn_portal_telefon_valabil((SELECT ct.employee_id FROM public.conturi_teren ct WHERE ct.auth_user_id = r.auth_user_id), v_tel)))
    THEN
      v_nmatch := v_nmatch + 1;
      v_match := r;
    END IF;
  END LOOP;
  IF v_nmatch <> 1 THEN
    UPDATE public.portal_conturi_login c
       SET cod_esecuri = CASE WHEN c.cod_esecuri + 1 >= 5 THEN 0 ELSE c.cod_esecuri + 1 END,
           cod_blocat_pana_la = CASE WHEN c.cod_esecuri + 1 >= 5 THEN v_now + interval '24 hours' ELSE c.cod_blocat_pana_la END
     WHERE c.auth_user_id = ANY (v_cand);
    UPDATE public.portal_coduri_activare k
       SET incercari_gresite = k.incercari_gresite + 1,
           stare = CASE WHEN k.incercari_gresite + 1 >= 5 THEN 'blocat' ELSE k.stare END
     WHERE k.auth_user_id = ANY (v_cand) AND k.stare = 'activ';
    UPDATE public.portal_coduri_activare k SET stare = 'blocat'
     WHERE k.auth_user_id = ANY (v_cand) AND k.stare = 'activ'
       AND EXISTS (SELECT 1 FROM public.portal_conturi_login c WHERE c.auth_user_id = k.auth_user_id AND c.cod_blocat_pana_la > v_now);
    -- auditul pe fiecare cont FARA sursa; cererea = o singura intrare CU sursa
    FOREACH v_uid IN ARRAY v_cand LOOP
      PERFORM public.fn_portal_jurnal('activare', 'gresit_cont', v_uid, NULL, NULL, NULL, NULL, NULL, NULL);
    END LOOP;
    PERFORM public.fn_portal_jurnal('activare', 'gresit', NULL, NULL, NULL, NULL, p_sursa, NULL, NULL);
    PERFORM public.fn_portal_bcrypt_fals(p_pin);
    RETURN c_refuz;
  END IF;
  v_uid := v_match.auth_user_id;
  SELECT ct.employee_id INTO v_emp FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid;
  IF public.fn_portal_pin_slab(p_pin, v_emp) THEN
    PERFORM public.fn_portal_bcrypt_fals(p_pin);
    PERFORM public.fn_portal_jurnal('activare', 'pin_slab', v_uid, v_emp, NULL, v_match.id, p_sursa, NULL, NULL);
    RETURN '{"ok": false, "pin_slab": true}'::jsonb;
  END IF;
  PERFORM 1 FROM public.portal_dispozitive d WHERE d.auth_user_id = v_uid ORDER BY d.id FOR UPDATE;
  SELECT count(*) INTO v_n FROM public.portal_dispozitive d WHERE d.auth_user_id = v_uid AND d.stare = 'activ';
  IF v_n >= 2 THEN
    PERFORM public.fn_portal_bcrypt_fals(p_pin);
    PERFORM public.fn_portal_jurnal('activare', 'dispozitive_maxim', v_uid, v_emp, NULL, v_match.id, p_sursa, NULL, NULL);
    RETURN '{"ok": false, "dispozitive_maxim": true}'::jsonb;
  END IF;
  IF EXISTS (SELECT 1 FROM public.portal_dispozitive d WHERE d.cheie_sha256 = sha256(convert_to(p_cheie, 'UTF8'))) THEN
    PERFORM public.fn_portal_bcrypt_fals(p_pin);
    PERFORM public.fn_portal_jurnal('activare', 'cheie_folosita', v_uid, v_emp, NULL, v_match.id, p_sursa, NULL, NULL);
    RETURN c_refuz;
  END IF;
  INSERT INTO public.portal_dispozitive (auth_user_id, cheie_sha256, creat_prin)
  VALUES (v_uid, sha256(convert_to(p_cheie, 'UTF8')), v_match.tip) RETURNING id INTO v_dev;
  -- consumul atomic: CAS pe stare SI pe expirare (ceasul real); 0 randuri = anulare integrala (dispozitivul nu ramane)
  UPDATE public.portal_coduri_activare SET stare = 'consumat', consumat_la = clock_timestamp(), dispozitiv_id = v_dev
   WHERE id = v_match.id AND stare = 'activ' AND expira_la > clock_timestamp();
  IF NOT FOUND THEN RAISE EXCEPTION 'PORTAL_CONFLICT' USING ERRCODE = 'PT409'; END IF;
  UPDATE public.portal_conturi_login c
     SET pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 10)), pin_setat_la = v_now, pin_esecuri = 0, pin_blocat_pana_la = NULL,
         cod_esecuri = 0, cod_blocat_pana_la = NULL, sesiune_versiune = c.sesiune_versiune + 1
   WHERE c.auth_user_id = v_uid;
  UPDATE public.portal_sesiuni SET revocata_la = v_now, revocata_motiv = 'activare_noua' WHERE auth_user_id = v_uid AND revocata_la IS NULL;
  PERFORM public.fn_portal_jurnal('activare', 'ok', v_uid, v_emp, v_dev, v_match.id, p_sursa, NULL, NULL);
  RETURN jsonb_build_object('ok', true, 'dispozitiv_id', v_dev);
END $fn$;

-- Cererea unui cod SMS (calea B). Raspunsul catre angajat e MEREU acelasi (edge-ul nu transmite campul trimite); codul pleaca doar daca:
-- comutatorul e pornit, numele + telefonul identifica exact o fisa cu cont eligibil (recitit DUPA lock-uri: fisa FOR SHARE -> contul),
-- numarul e valabil pentru B (fn_portal_telefon_valabil), contul nu e blocat la activare si nu a primit deja 3 coduri SMS in 24 h. Codul e
-- legat de numar (telefon_e164). "Pending inainte" (L04): randul de trimitere se scrie inainte ca edge-ul sa predea mesajul furnizorului.
CREATE FUNCTION public.fn_portal_sms_cere(p_nume text, p_telefon text, p_sursa text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  c_gol CONSTANT jsonb := '{"ok": true, "trimite": false}';
  v_tel text := public.fn_portal_telefon_e164(p_telefon); v_nume text := public.fn_portal_nume_cheie(p_nume);
  v_cand uuid[]; v_emps integer[]; v_uid uuid; v_emp integer; v_now timestamptz; v_n integer; v_cod text; v_cod_id bigint; v_trim bigint;
BEGIN
  IF public.fn_portal_rol_server() IS NOT TRUE THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  IF p_sursa IS NULL OR p_sursa !~ '^[0-9a-f]{64}$' OR v_tel IS NULL OR v_nume IS NULL THEN RETURN c_gol; END IF;
  IF public.fn_portal_sursa_admite(p_sursa) IS NOT TRUE THEN RETURN c_gol; END IF;
  IF (SELECT s.sms_activare FROM public.portal_setari s WHERE s.id) IS NOT TRUE THEN
    PERFORM public.fn_portal_jurnal('sms_cerere', 'comutator_oprit', NULL, NULL, NULL, NULL, p_sursa, NULL, NULL);
    RETURN c_gol;
  END IF;
  SELECT array_agg(c.auth_user_id ORDER BY c.auth_user_id), array_agg(c.employee_id ORDER BY c.employee_id) INTO v_cand, v_emps
    FROM public.fn_portal_candidati(v_nume, v_tel, NULL) c;
  IF v_cand IS NULL OR cardinality(v_cand) <> 1 THEN
    PERFORM public.fn_portal_jurnal('sms_cerere', CASE WHEN v_cand IS NULL THEN 'necunoscut' ELSE 'ambiguu' END, NULL, NULL, NULL, NULL, p_sursa, NULL, NULL);
    RETURN c_gol;
  END IF;
  v_uid := v_cand[1];
  v_emp := v_emps[1];
  PERFORM 1 FROM public.employees e WHERE e.id = v_emp FOR SHARE;
  PERFORM public.fn_portal_cont_login_blocheaza(v_uid);
  v_now := clock_timestamp();
  -- recitirea dupa lock-uri: aceeasi fisa, acelasi nume, acelasi numar de acum, cont eligibil
  IF NOT EXISTS (SELECT 1 FROM public.fn_portal_candidati(v_nume, v_tel, ARRAY[v_uid]) c) THEN
    PERFORM public.fn_portal_jurnal('sms_cerere', 'necunoscut', v_uid, v_emp, NULL, NULL, p_sursa, NULL, NULL);
    RETURN c_gol;
  END IF;
  IF public.fn_portal_telefon_valabil(v_emp, v_tel) IS NOT TRUE THEN
    PERFORM public.fn_portal_jurnal('sms_cerere', 'telefon_neconfirmat', v_uid, v_emp, NULL, NULL, p_sursa, NULL, NULL);
    RETURN c_gol;
  END IF;
  IF EXISTS (SELECT 1 FROM public.portal_conturi_login c WHERE c.auth_user_id = v_uid AND c.cod_blocat_pana_la > v_now) THEN
    PERFORM public.fn_portal_jurnal('sms_cerere', 'blocat', v_uid, v_emp, NULL, NULL, p_sursa, NULL, NULL);
    RETURN c_gol;
  END IF;
  SELECT count(*) INTO v_n FROM public.portal_acces_jurnal j
   WHERE j.auth_user_id = v_uid AND j.actiune = 'sms_cerere' AND j.rezultat = 'emis' AND j.la > v_now - interval '24 hours';
  IF v_n >= 3 THEN
    PERFORM public.fn_portal_jurnal('sms_cerere', 'limita_24h', v_uid, v_emp, NULL, NULL, p_sursa, NULL, NULL);
    RETURN c_gol;
  END IF;
  v_cod := public.fn_portal_cod_nou('sms');
  UPDATE public.portal_coduri_activare SET stare = 'inlocuit' WHERE auth_user_id = v_uid AND stare = 'activ' AND tip = 'sms';
  INSERT INTO public.portal_coduri_activare (auth_user_id, tip, cod_sha256, emis_de, emis_la, expira_la, telefon_e164)
  VALUES (v_uid, 'sms', sha256(convert_to(v_uid::text || ':' || v_cod, 'UTF8')), NULL, v_now, v_now + interval '10 minutes', v_tel)
  RETURNING id INTO v_cod_id;
  INSERT INTO public.portal_sms_trimiteri (cod_id, telefon_e164) VALUES (v_cod_id, v_tel) RETURNING id INTO v_trim;
  PERFORM public.fn_portal_jurnal('sms_cerere', 'emis', v_uid, v_emp, NULL, v_cod_id, p_sursa, NULL, NULL);
  RETURN jsonb_build_object('ok', true, 'trimite', true, 'trimitere_id', v_trim, 'telefon', v_tel, 'cod', v_cod);
END $fn$;

-- Rezultatul trimiterii (edge, dupa furnizor): de_trimis -> trimis / esuat / necunoscut, o singura data (CAS); repetarea aceluiasi
-- rezultat = idempotenta; alt rezultat dupa unul final = refuz (nu se rescrie).
CREATE FUNCTION public.fn_portal_sms_rezultat(p_trimitere bigint, p_stare text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_stare text;
BEGIN
  IF public.fn_portal_rol_server() IS NOT TRUE THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  IF p_trimitere IS NULL OR p_stare IS NULL OR p_stare NOT IN ('trimis', 'esuat', 'necunoscut') THEN
    RAISE EXCEPTION 'PORTAL_CERERE_INVALIDA' USING ERRCODE = 'PT400';
  END IF;
  UPDATE public.portal_sms_trimiteri SET stare = p_stare, rezultat_la = clock_timestamp()
   WHERE id = p_trimitere AND stare = 'de_trimis' RETURNING stare INTO v_stare;
  IF v_stare IS NOT NULL THEN RETURN jsonb_build_object('ok', true, 'stare', v_stare); END IF;
  SELECT t.stare INTO v_stare FROM public.portal_sms_trimiteri t WHERE t.id = p_trimitere;
  IF v_stare IS NULL THEN RAISE EXCEPTION 'PORTAL_INEXISTENT' USING ERRCODE = 'PT404'; END IF;
  IF v_stare IS DISTINCT FROM p_stare THEN RAISE EXCEPTION 'PORTAL_CONFLICT' USING ERRCODE = 'PT409'; END IF;
  RETURN jsonb_build_object('ok', true, 'stare', v_stare, 'deja', true);
END $fn$;

-- --- 5. Sesiunea (teren; dupa ce edge-ul a obtinut sesiunea GoTrue a contului) -------------------------------------------------------
-- Leaga session_id din JWT de tichetul emis la login: o singura data, in 2 minute, doar pe versiunea curenta a contului, dispozitiv activ.
CREATE FUNCTION public.fn_portal_sesiune_porneste(p_tichet text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_sid uuid := public.fn_portal_jwt_sesiune(); v_exp timestamptz; v_now timestamptz;
BEGIN
  IF v_uid IS NULL OR v_sid IS NULL OR p_tichet IS NULL OR p_tichet !~ '^[0-9a-f]{64}$' OR public.fn_teren_eligibil(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.portal_conturi_login c WHERE c.auth_user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  v_now := clock_timestamp();
  UPDATE public.portal_sesiuni s SET session_id = v_sid, pornita_la = v_now
   WHERE s.tichet_sha256 = sha256(convert_to(p_tichet, 'UTF8')) AND s.auth_user_id = v_uid AND s.session_id IS NULL
     AND s.revocata_la IS NULL AND s.tichet_expira_la > v_now
     AND s.versiune = (SELECT c.sesiune_versiune FROM public.portal_conturi_login c WHERE c.auth_user_id = v_uid)
     AND EXISTS (SELECT 1 FROM public.portal_dispozitive d WHERE d.id = s.dispozitiv_id AND d.auth_user_id = v_uid AND d.stare = 'activ')
     AND NOT EXISTS (SELECT 1 FROM public.portal_sesiuni x WHERE x.session_id = v_sid)
  RETURNING s.expira_la INTO v_exp;
  -- autorizarea reevaluata dupa lock (contul putea fi revocat in asteptare): refuzul anuleaza si legarea
  IF v_exp IS NULL OR public.fn_teren_eligibil(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('ok', true, 'expira_la', v_exp);
END $fn$;

-- Iesirea: revoca sesiunea curenta (idempotent; nu cere sesiune valida - inchiderea propriei sesiuni e mereu sigura).
CREATE FUNCTION public.fn_portal_sesiune_inchide() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_sid uuid := public.fn_portal_jwt_sesiune();
BEGIN
  IF v_uid IS NULL OR v_sid IS NULL THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.portal_conturi_login c WHERE c.auth_user_id = v_uid FOR UPDATE;
  UPDATE public.portal_sesiuni SET revocata_la = clock_timestamp(), revocata_motiv = 'iesire'
   WHERE auth_user_id = v_uid AND session_id = v_sid AND revocata_la IS NULL;
  RETURN jsonb_build_object('ok', true);
END $fn$;

-- Cat mai ramane din sesiunea curenta (pentru ecran); refuz daca sesiunea nu e valida.
CREATE FUNCTION public.fn_portal_sesiune_stare() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_emp integer := public.fn_portal_angajat_curent(); v_exp timestamptz;
BEGIN
  SELECT s.expira_la INTO v_exp FROM public.portal_sesiuni s
   WHERE s.auth_user_id = auth.uid() AND s.session_id = public.fn_portal_jwt_sesiune() AND s.revocata_la IS NULL;
  IF v_exp IS NULL THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object('ok', true, 'expira_la', v_exp);
END $fn$;

-- --- 6. HR / owner (authenticated; dreptul in corp, inainte si DUPA lock-uri; niciodata pe propria fisa) --------------------------
-- Lista pentru ecranul "Conturi portal": fisele active, cele cu cont teren sau cu propunere deschisa; paginare keyset pe employee_id
-- (1..200). Telefonul NU se intoarce: doar starea lui si ultimele 3 cifre.
CREATE FUNCTION public.fn_portal_conturi_lista(p_dupa_id integer DEFAULT NULL, p_limita integer DEFAULT 100)
RETURNS TABLE(employee_id integer, nume text, activ boolean, eligibil boolean, cont_erp boolean, cont_stare text, provisioning_stare text,
  propunere_id bigint, propunere_sursa text, propunere_versiune integer, propunere_la timestamptz, telefon_stare text, telefon_final text,
  pin_setat boolean, pin_blocat_pana_la timestamptz, cod_blocat_pana_la timestamptz, cod_activ_tip text, cod_activ_expira_la timestamptz,
  dispozitive jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
#variable_conflict use_column
BEGIN
  IF public.fn_concediu_este_hr(auth.uid()) IS NOT TRUE THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  IF p_limita IS NULL OR p_limita NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'PORTAL_LIMITA' USING ERRCODE = 'PT400'; END IF;
  RETURN QUERY
  WITH tel AS (SELECT public.fn_portal_telefon_e164(e2.telefon) AS t FROM public.employees e2 WHERE e2.active IS TRUE),
       dup AS (SELECT tel.t FROM tel WHERE tel.t IS NOT NULL GROUP BY tel.t HAVING count(*) > 1)
  SELECT e.id, e.name, e.active IS TRUE, public.fn_portal_angajat_eligibil(e.id) IS TRUE,
         EXISTS (SELECT 1 FROM public.profiles p WHERE p.employee_id = e.id AND p.role IS DISTINCT FROM 'teren'),
         ct.stare, pp.stare, q.id, q.sursa, q.versiune, q.creat_la,
         CASE WHEN e.telefon IS NULL OR e.telefon !~ '[0-9]' THEN 'lipsa'
              WHEN public.fn_portal_telefon_e164(e.telefon) IS NULL THEN 'invalid'
              WHEN EXISTS (SELECT 1 FROM dup WHERE dup.t = public.fn_portal_telefon_e164(e.telefon)) THEN 'duplicat'
              WHEN tc.telefon_e164 IS NOT DISTINCT FROM public.fn_portal_telefon_e164(e.telefon) THEN 'confirmat'
              ELSE 'neconfirmat' END,
         right(public.fn_portal_telefon_e164(e.telefon), 3),
         c.pin_hash IS NOT NULL, c.pin_blocat_pana_la, c.cod_blocat_pana_la, k.tip, k.expira_la,
         coalesce((SELECT jsonb_agg(jsonb_build_object('id', d.id, 'creat_prin', d.creat_prin, 'creat_la', d.creat_la,
                                                       'ultima_logare_la', d.ultima_logare_la) ORDER BY d.creat_la, d.id)
                     FROM public.portal_dispozitive d WHERE d.auth_user_id = ct.auth_user_id AND d.stare = 'activ'), '[]'::jsonb)
    FROM public.employees e
    LEFT JOIN public.conturi_teren ct ON ct.employee_id = e.id
    LEFT JOIN public.portal_provisioning pp ON pp.employee_id = e.id AND pp.stare IN ('rezervat', 'creat')
    LEFT JOIN public.portal_cont_coada q ON q.employee_id = e.id AND q.stare = 'propus'
    LEFT JOIN public.portal_conturi_login c ON c.auth_user_id = ct.auth_user_id
    LEFT JOIN public.portal_telefon_confirmat tc ON tc.employee_id = e.id
    LEFT JOIN public.portal_coduri_activare k ON k.auth_user_id = ct.auth_user_id AND k.stare = 'activ' AND k.tip <> 'sms'
   WHERE (e.active IS TRUE OR ct.auth_user_id IS NOT NULL OR q.id IS NOT NULL) AND (p_dupa_id IS NULL OR e.id > p_dupa_id)
   ORDER BY e.id
   LIMIT p_limita;
END $fn$;

-- Cod de activare fata in fata (C): afisat O SINGURA DATA operatorului HR, legat de contul fisei alese; inlocuieste codul C activ al
-- contului; deblocheaza activarea (HR a vazut omul).
CREATE FUNCTION public.fn_portal_activare_emite(p_employee_id integer, p_tip text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_cont uuid; v_cod text; v_now timestamptz; v_id bigint; v_exp timestamptz;
BEGIN
  IF public.fn_portal_hr_poate(v_uid, p_employee_id) IS NOT TRUE THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  IF p_tip IS NULL OR p_tip NOT IN ('qr', 'hartie') THEN RAISE EXCEPTION 'PORTAL_TIP_COD' USING ERRCODE = 'PT400'; END IF;
  SELECT ct.auth_user_id INTO v_cont FROM public.conturi_teren ct WHERE ct.employee_id = p_employee_id AND ct.stare = 'activ';
  IF v_cont IS NULL OR public.fn_portal_cont_eligibil_server(v_cont) IS NOT TRUE THEN
    RAISE EXCEPTION 'PORTAL_CONT_INDISPONIBIL' USING ERRCODE = 'PT404';
  END IF;
  PERFORM public.fn_portal_cont_login_blocheaza(v_cont);
  IF public.fn_portal_hr_poate(v_uid, p_employee_id) IS NOT TRUE THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  IF public.fn_portal_cont_eligibil_server(v_cont) IS NOT TRUE THEN RAISE EXCEPTION 'PORTAL_CONT_INDISPONIBIL' USING ERRCODE = 'PT404'; END IF;
  v_now := clock_timestamp();
  v_cod := public.fn_portal_cod_nou(p_tip);
  UPDATE public.portal_coduri_activare SET stare = 'inlocuit' WHERE auth_user_id = v_cont AND stare = 'activ' AND tip <> 'sms';
  INSERT INTO public.portal_coduri_activare (auth_user_id, tip, cod_sha256, emis_de, emis_la, expira_la)
  VALUES (v_cont, p_tip, sha256(convert_to(v_cont::text || ':' || v_cod, 'UTF8')), v_uid, v_now,
          v_now + CASE p_tip WHEN 'qr' THEN interval '10 minutes' ELSE interval '7 days' END)
  RETURNING id, expira_la INTO v_id, v_exp;
  UPDATE public.portal_conturi_login SET cod_esecuri = 0, cod_blocat_pana_la = NULL WHERE auth_user_id = v_cont;
  PERFORM public.fn_portal_jurnal('hr_emite_cod', p_tip, v_cont, p_employee_id, NULL, v_id, NULL, v_uid, NULL);
  RETURN jsonb_build_object('ok', true, 'tip', p_tip, 'expira_la', v_exp,
    'cod', CASE WHEN p_tip = 'hartie' THEN substr(v_cod, 1, 5) || '-' || substr(v_cod, 6, 5) ELSE v_cod END);
END $fn$;

-- Confirmarea numarului fata in fata (spec 5): HR tasteaza numarul vazut; se confirma DOAR daca e numarul din fisa (normalizat). p_telefon
-- NULL = anularea confirmarii. Orice schimbare ulterioara a numarului din fisa invalideaza confirmarea (comparatia se face la folosire).
CREATE FUNCTION public.fn_portal_telefon_confirma(p_employee_id integer, p_telefon text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_fisa text; v_tel text;
BEGIN
  IF public.fn_portal_hr_poate(v_uid, p_employee_id) IS NOT TRUE THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  SELECT e.telefon INTO v_fisa FROM public.employees e WHERE e.id = p_employee_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PORTAL_INEXISTENT' USING ERRCODE = 'PT404'; END IF;
  IF public.fn_portal_hr_poate(v_uid, p_employee_id) IS NOT TRUE THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  IF p_telefon IS NULL THEN
    DELETE FROM public.portal_telefon_confirmat WHERE employee_id = p_employee_id;
    PERFORM public.fn_portal_jurnal('hr_telefon', 'anulat', NULL, p_employee_id, NULL, NULL, NULL, v_uid, NULL);
    RETURN jsonb_build_object('ok', true, 'confirmat', false);
  END IF;
  v_tel := public.fn_portal_telefon_e164(p_telefon);
  IF v_tel IS NULL OR v_tel IS DISTINCT FROM public.fn_portal_telefon_e164(v_fisa) THEN
    RAISE EXCEPTION 'PORTAL_TELEFON_DIFERIT' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.portal_telefon_confirmat (employee_id, telefon_e164, confirmat_de, confirmat_la)
  VALUES (p_employee_id, v_tel, v_uid, clock_timestamp())
  ON CONFLICT (employee_id) DO UPDATE SET telefon_e164 = EXCLUDED.telefon_e164, confirmat_de = EXCLUDED.confirmat_de, confirmat_la = EXCLUDED.confirmat_la;
  PERFORM public.fn_portal_jurnal('hr_telefon', 'confirmat', NULL, p_employee_id, NULL, NULL, NULL, v_uid, NULL);
  RETURN jsonb_build_object('ok', true, 'confirmat', true);
END $fn$;

-- Revocarea unui dispozitiv (telefon pierdut / schimbat): dispozitivul si sesiunile lui; reactivarea = cod nou (C).
CREATE FUNCTION public.fn_portal_dispozitiv_revoca(p_dispozitiv uuid, p_motiv text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_cont uuid; v_emp integer; v_now timestamptz;
BEGIN
  SELECT d.auth_user_id, c.employee_id INTO v_cont, v_emp FROM public.portal_dispozitive d
    JOIN public.portal_conturi_login c ON c.auth_user_id = d.auth_user_id WHERE d.id = p_dispozitiv;
  IF public.fn_portal_hr_poate(v_uid, v_emp) IS NOT TRUE THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  IF p_motiv IS NULL OR char_length(p_motiv) NOT BETWEEN 1 AND 300 OR p_motiv !~ '[^[:space:]]' THEN
    RAISE EXCEPTION 'PORTAL_MOTIV' USING ERRCODE = 'PT400';
  END IF;
  PERFORM 1 FROM public.portal_conturi_login c WHERE c.auth_user_id = v_cont FOR UPDATE;
  PERFORM 1 FROM public.portal_dispozitive d WHERE d.id = p_dispozitiv FOR UPDATE;
  IF public.fn_portal_hr_poate(v_uid, v_emp) IS NOT TRUE THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  v_now := clock_timestamp();
  UPDATE public.portal_dispozitive SET stare = 'revocat', revocat_la = v_now, revocat_motiv = 'hr', revocat_de = v_uid
   WHERE id = p_dispozitiv AND stare = 'activ';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', true, 'deja', true); END IF;
  UPDATE public.portal_sesiuni SET revocata_la = v_now, revocata_motiv = 'dispozitiv_revocat' WHERE dispozitiv_id = p_dispozitiv AND revocata_la IS NULL;
  PERFORM public.fn_portal_jurnal('hr_revoca_dispozitiv', 'ok', v_cont, v_emp, p_dispozitiv, NULL, NULL, v_uid, btrim(p_motiv));
  RETURN jsonb_build_object('ok', true);
END $fn$;

-- Resetarea accesului (PIN uitat / telefon schimbat / suspiciune): PIN sters, dispozitive / coduri / sesiuni revocate, limitele la zero;
-- reactivarea = cod nou (C) sau SMS (B).
CREATE FUNCTION public.fn_portal_acces_reseteaza(p_employee_id integer, p_motiv text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_cont uuid; v_now timestamptz;
BEGIN
  IF public.fn_portal_hr_poate(v_uid, p_employee_id) IS NOT TRUE THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  IF p_motiv IS NULL OR char_length(p_motiv) NOT BETWEEN 1 AND 300 OR p_motiv !~ '[^[:space:]]' THEN
    RAISE EXCEPTION 'PORTAL_MOTIV' USING ERRCODE = 'PT400';
  END IF;
  SELECT c.auth_user_id INTO v_cont FROM public.portal_conturi_login c WHERE c.employee_id = p_employee_id;
  IF v_cont IS NULL THEN RETURN jsonb_build_object('ok', true, 'nimic', true); END IF;
  PERFORM 1 FROM public.portal_conturi_login c WHERE c.auth_user_id = v_cont FOR UPDATE;
  PERFORM 1 FROM public.portal_dispozitive d WHERE d.auth_user_id = v_cont ORDER BY d.id FOR UPDATE;
  PERFORM 1 FROM public.portal_coduri_activare k WHERE k.auth_user_id = v_cont AND k.stare = 'activ' ORDER BY k.id FOR UPDATE;
  IF public.fn_portal_hr_poate(v_uid, p_employee_id) IS NOT TRUE THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  v_now := clock_timestamp();
  UPDATE public.portal_conturi_login c SET pin_hash = NULL, pin_setat_la = NULL, pin_esecuri = 0, pin_blocat_pana_la = NULL, cod_esecuri = 0,
         cod_blocat_pana_la = NULL, sesiune_versiune = c.sesiune_versiune + 1
   WHERE c.auth_user_id = v_cont;
  UPDATE public.portal_dispozitive SET stare = 'revocat', revocat_la = v_now, revocat_motiv = 'reset_hr', revocat_de = v_uid
   WHERE auth_user_id = v_cont AND stare = 'activ';
  UPDATE public.portal_coduri_activare SET stare = 'revocat' WHERE auth_user_id = v_cont AND stare = 'activ';
  UPDATE public.portal_sesiuni SET revocata_la = v_now, revocata_motiv = 'reset_hr' WHERE auth_user_id = v_cont AND revocata_la IS NULL;
  PERFORM public.fn_portal_jurnal('hr_reseteaza', 'ok', v_cont, p_employee_id, NULL, NULL, NULL, v_uid, btrim(p_motiv));
  RETURN jsonb_build_object('ok', true);
END $fn$;

-- Inchiderea unei propuneri: rezolvat (DOAR daca fisa are cont teren) sau respins (cu motiv); CAS pe stare + versiune.
CREATE FUNCTION public.fn_portal_propunere_inchide(p_id bigint, p_stare text, p_motiv text, p_versiune_asteptata integer) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_emp integer; v_q public.portal_cont_coada%ROWTYPE;
BEGIN
  SELECT q.employee_id INTO v_emp FROM public.portal_cont_coada q WHERE q.id = p_id;
  IF public.fn_portal_hr_poate(v_uid, v_emp) IS NOT TRUE THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  IF p_stare IS NULL OR p_stare NOT IN ('rezolvat', 'respins') OR p_versiune_asteptata IS NULL
     OR (p_motiv IS NOT NULL AND (char_length(p_motiv) NOT BETWEEN 1 AND 300 OR p_motiv !~ '[^[:space:]]'))
     OR (p_stare = 'respins' AND p_motiv IS NULL) THEN
    RAISE EXCEPTION 'PORTAL_CERERE_INVALIDA' USING ERRCODE = 'PT400';
  END IF;
  SELECT * INTO v_q FROM public.portal_cont_coada q WHERE q.id = p_id FOR UPDATE;
  IF public.fn_portal_hr_poate(v_uid, v_emp) IS NOT TRUE THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  IF v_q.stare IS DISTINCT FROM 'propus' OR v_q.versiune IS DISTINCT FROM p_versiune_asteptata THEN
    RAISE EXCEPTION 'PORTAL_CONFLICT' USING ERRCODE = 'PT409';
  END IF;
  IF p_stare = 'rezolvat' AND NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.employee_id = v_emp) THEN
    RAISE EXCEPTION 'PORTAL_PROPUNERE_FARA_CONT' USING ERRCODE = 'PT409';
  END IF;
  UPDATE public.portal_cont_coada SET stare = p_stare, versiune = versiune + 1, inchis_la = clock_timestamp(), inchis_de = v_uid,
         motiv = CASE WHEN p_motiv IS NULL THEN NULL ELSE btrim(p_motiv) END
   WHERE id = p_id AND stare = 'propus' AND versiune = p_versiune_asteptata;
  IF NOT FOUND THEN RAISE EXCEPTION 'PORTAL_CONFLICT' USING ERRCODE = 'PT409'; END IF;
  PERFORM public.fn_portal_jurnal('hr_propunere', p_stare, NULL, v_emp, NULL, NULL, NULL, v_uid, p_motiv);
  RETURN jsonb_build_object('ok', true, 'stare', p_stare, 'versiune', p_versiune_asteptata + 1);
END $fn$;

-- Pentru edge-ul de creare (cu JWT-ul HR): rezervarea facuta de ACELASI utilizator prin fn_portal_cont_pregateste (20261119a, neschimbat),
-- cu ACELASI predicat de drept ca acesta (owner sau orice rand user_module_access pe 'hr'; paritate testata). Alt utilizator = 42501.
CREATE FUNCTION public.fn_portal_cont_creare_drept(p_provisioning_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); r public.portal_provisioning%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_uid AND
       (p.is_owner IS TRUE OR EXISTS (SELECT 1 FROM public.user_module_access a WHERE a.profile_id = v_uid AND a.module = 'hr'))) THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.portal_provisioning pp WHERE pp.provisioning_id = p_provisioning_id;
  IF NOT FOUND OR r.cerut_de IS DISTINCT FROM v_uid THEN RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object('provisioning_id', r.provisioning_id, 'employee_id', r.employee_id, 'email', r.email_calculat, 'stare', r.stare,
    'auth_user_id', r.auth_user_id);
END $fn$;

-- --- 7. Propunerile de cont (trigger pe employees) si reconcilierea --------------------------------------------------------------
-- DOAR inscrie (spec 6.1 A, 7.7): la fiecare activare (fisa activa noua sau reactivata) (1) intentia (ultima activare, folosita de
-- reconciliere) si (2) propunerea, daca fisa nu are profil ERP si nici cont teren (orice stare: reactivarea nu reda automat accesul).
-- Doua sub-blocuri separate: o propunere esuata lasa totusi intentia (reconcilierea o vede). Orice eroare (si un lock mai lung de 1 s) e
-- prinsa: scrierea HR continua, owner-ii primesc o notificare.
CREATE FUNCTION public.fn_portal_cont_propune() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '1s' AS $fn$
DECLARE v_err text;
BEGIN
  -- (1) starea fisei, la orice fisa noua si la orice schimbare a lui active (si dezactivarea: o reactivare pierduta ramane vizibila)
  IF TG_OP = 'INSERT' OR OLD.active IS DISTINCT FROM NEW.active THEN
    BEGIN
      INSERT INTO public.portal_cont_intentii (employee_id, activ, la) VALUES (NEW.id, NEW.active IS TRUE, clock_timestamp())
      ON CONFLICT (employee_id) DO UPDATE SET activ = EXCLUDED.activ, la = EXCLUDED.la;
    EXCEPTION WHEN OTHERS THEN
      v_err := SQLSTATE;
    END;
  END IF;
  -- (2) propunerea, doar la activare
  IF NEW.active IS TRUE AND (TG_OP = 'INSERT' OR OLD.active IS NOT TRUE) THEN
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.employee_id = NEW.id AND p.role IS DISTINCT FROM 'teren')
         AND NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.employee_id = NEW.id) THEN
        INSERT INTO public.portal_cont_coada (employee_id, sursa)
        VALUES (NEW.id, CASE WHEN TG_OP = 'INSERT' THEN 'angajat_nou' ELSE 'reactivare' END)
        ON CONFLICT (employee_id) WHERE stare = 'propus' DO NOTHING;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_err := coalesce(v_err, SQLSTATE);
    END;
  END IF;
  IF v_err IS NOT NULL THEN
      BEGIN
        INSERT INTO public.notifications (profile_id, type, modul, title, message, link_to)
        SELECT p.id, 'portal_cont_propunere_esuata', 'HR', 'Portal angajat: propunere de cont neinregistrata',
               'Fisa #' || NEW.id || ': propunerea de cont portal nu s-a putut inregistra (' || v_err || '). Reconcilierea o va semnala.',
               '/hr?tab=conturi_portal'
          FROM public.profiles p WHERE p.is_owner IS TRUE;
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'portal_cont_propune: fisa % [%]', NEW.id, SQLSTATE;
      END;
  END IF;
  RETURN NULL;
END $fn$;
CREATE TRIGGER trg_portal_cont_propune AFTER INSERT OR UPDATE OF active ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.fn_portal_cont_propune();

-- Confirmarea numarului se invalideaza la ORICE schimbare a numarului din fisa (spec 5; A -> B -> A ramane neconfirmat). Fail-closed, voit:
-- o eroare aici anuleaza scrierea HR (o confirmare veche nu are voie sa supravietuiasca). O schimbare doar de forma (acelasi +40...) nu
-- invalideaza. Ordinea: randul fisei (UPDATE, deja blocat) -> confirmarea (aceeasi ca fn_portal_telefon_confirma: employees FOR SHARE -> confirmare).
CREATE FUNCTION public.fn_portal_telefon_schimbat() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF public.fn_portal_telefon_e164(OLD.telefon) IS DISTINCT FROM public.fn_portal_telefon_e164(NEW.telefon) THEN
    DELETE FROM public.portal_telefon_confirmat WHERE employee_id = NEW.id;
    IF FOUND THEN
      PERFORM public.fn_portal_jurnal('telefon_schimbat', 'confirmare_anulata', NULL, NEW.id, NULL, NULL, NULL, auth.uid(), NULL);
    END IF;
  END IF;
  RETURN NULL;
END $fn$;
CREATE TRIGGER trg_portal_telefon_schimbat AFTER UPDATE OF telefon ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.fn_portal_telefon_schimbat();

-- Reconcilierea (spec 6.1): DOAR citeste si alerteaza owner-ii (notificare interna, cel mult una identica / 24 h). Nu creeaza conturi,
-- nu re-inscrie propuneri. Ruleaza ca postgres (pg_cron), fara EXECUTE pentru clienti. "Propunere lipsa" = fisa eligibila fara profil, cont teren
-- sau rezervare deschisa, a carei activare dupa instalare nu are propunere: (a) fisa fara rand de stare (fisa noua cu scrierile trigger-ului
-- pierdute), (b) randul spune "inactiv" desi fisa e activa (reactivare cu scrierile pierdute), (c) activare inregistrata dupa instalare fara
-- propunere deschisa sau creata dupa ea; pe toate ramurile, o propunere deschisa sau creata dupa ultima stare inregistrata (dupa instalare,
-- daca randul lipseste) acopera activarea. Fisele active la instalare, neschimbate de atunci, nu sunt raportate (fara backfill). Starile
-- inconsistente (scrierea starii pierduta) se numara separat, fara alerta.
CREATE FUNCTION public.fn_portal_cont_reconciliere() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SET search_path = public, pg_temp AS $fn$
DECLARE v jsonb; v_text text; v_n integer := 0;
BEGIN
  SELECT jsonb_build_object(
    'propuneri_lipsa', (SELECT count(*) FROM public.employees e LEFT JOIN public.portal_cont_intentii i ON i.employee_id = e.id
       WHERE public.fn_portal_angajat_eligibil(e.id) IS TRUE
         AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.employee_id = e.id)
         AND NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.employee_id = e.id)
         AND NOT EXISTS (SELECT 1 FROM public.portal_provisioning pp WHERE pp.employee_id = e.id AND pp.stare IN ('rezervat', 'creat'))
         -- o activare dupa instalare (fara rand de stare / rand "inactiv" / activare inregistrata dupa instalare) ...
         AND (i.employee_id IS NULL OR i.activ IS NOT TRUE OR i.la > (SELECT s.instalat_la FROM public.portal_setari s WHERE s.id))
         -- ... NEacoperita de o propunere (deschisa, sau creata dupa ultima stare inregistrata / dupa instalare), pe TOATE ramurile
         AND NOT EXISTS (SELECT 1 FROM public.portal_cont_coada q WHERE q.employee_id = e.id
                           AND (q.stare = 'propus' OR q.creat_la >= coalesce(i.la, (SELECT s.instalat_la FROM public.portal_setari s WHERE s.id))))),
    -- starea fiselor nescrisa de trigger (fara rand / rand "inactiv" pe fisa activa), separat: diagnostic, fara alerta (nu se repara singura)
    'stari_inconsistente', (SELECT count(*) FROM public.employees e LEFT JOIN public.portal_cont_intentii i ON i.employee_id = e.id
       WHERE e.active IS TRUE AND (i.employee_id IS NULL OR i.activ IS NOT TRUE)),
    'conturi_active_neeligibile', (SELECT count(*) FROM public.conturi_teren ct
       WHERE ct.stare = 'activ' AND public.fn_portal_angajat_eligibil(ct.employee_id) IS NOT TRUE),
    'rezervari_blocate', (SELECT count(*) FROM public.portal_provisioning pp
       WHERE pp.stare IN ('rezervat', 'creat') AND pp.cerut_la < clock_timestamp() - interval '1 hour'),
    'conturi_in_creare_vechi', (SELECT count(*) FROM public.conturi_teren ct
       WHERE ct.stare = 'in_creare' AND (ct.creat_la IS NULL OR ct.creat_la < clock_timestamp() - interval '1 hour')),
    'propuneri_deschise', (SELECT count(*) FROM public.portal_cont_coada q WHERE q.stare = 'propus')) INTO v;
  IF (v ->> 'propuneri_lipsa')::integer + (v ->> 'conturi_active_neeligibile')::integer + (v ->> 'rezervari_blocate')::integer
     + (v ->> 'conturi_in_creare_vechi')::integer > 0 THEN
    v_text := format('Portal angajat - reconciliere conturi: %s propuneri lipsa, %s conturi active pe fise neeligibile, %s rezervari blocate de peste o ora, %s conturi in creare de peste o ora.',
      v ->> 'propuneri_lipsa', v ->> 'conturi_active_neeligibile', v ->> 'rezervari_blocate', v ->> 'conturi_in_creare_vechi');
    INSERT INTO public.notifications (profile_id, type, modul, title, message, link_to)
    SELECT p.id, 'portal_cont_reconciliere', 'HR', 'Portal angajat: diferente la conturi', v_text, '/hr?tab=conturi_portal'
      FROM public.profiles p
     WHERE p.is_owner IS TRUE
       AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.profile_id = p.id AND n.type = 'portal_cont_reconciliere'
                         AND n.message = v_text AND n.created_at > clock_timestamp() - interval '24 hours');
    GET DIAGNOSTICS v_n = ROW_COUNT;
  END IF;
  RETURN v || jsonb_build_object('alerte', v_n);
END $fn$;

-- --- 8. Poarta F1c (INVOKER, o ruleaza doar postgres: migrarea, revenirea, coordonatorul) ------------------------------------------
-- = poarta F1 (fn_portal_porti_lipsa_f1, NEATINSA) cu exceptiile F1c declarate exact:
--   * functiile teren F1c: E1 le raporteaza 'functie:<sig>'; scoase DOAR daca sunt DEFINER, proprietar postgres, search_path fix si EXECUTE
--     exact {postgres, teren}; altfel 'f1c functie:';
--   * fn_portal_angajat_curent: F1 raporteaza 'f1 amprenta:' (corpul F1a s-a schimbat); scos DOAR daca amprenta = cea F1c revizuita;
--   * server: EXECUTE exact {postgres, service_role}; HR: authenticated da, teren / anon nu; interne: niciun rol client;
--   * amprenta fiecarei functii F1c (C_AMPRENTE_F1C, generata de scripts/portal/f1c_amprente.mjs); tabelele: RLS, zero drepturi client;
--   * trigger-ele: trg_portal_cont_propune pe employees si jurnalul append-only, exact.
CREATE FUNCTION public.fn_portal_porti_lipsa_f1c() RETURNS text[]
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $fn$
DECLARE
  v text[]; s text; r record; v_acl text[];
  c_teren CONSTANT text[] := ARRAY['public.fn_portal_sesiune_porneste(text)', 'public.fn_portal_sesiune_inchide()', 'public.fn_portal_sesiune_stare()'];
  c_server CONSTANT text[] := ARRAY['public.fn_portal_login(uuid, text, text, text, text)',
    'public.fn_portal_activare_confirma(text, text, text, text, text, text)', 'public.fn_portal_sms_cere(text, text, text)',
    'public.fn_portal_sms_rezultat(bigint, text)'];
  c_erp CONSTANT text[] := ARRAY['public.fn_portal_conturi_lista(integer, integer)', 'public.fn_portal_activare_emite(integer, text)',
    'public.fn_portal_telefon_confirma(integer, text)', 'public.fn_portal_dispozitiv_revoca(uuid, text)',
    'public.fn_portal_acces_reseteaza(integer, text)', 'public.fn_portal_propunere_inchide(bigint, text, text, integer)',
    'public.fn_portal_cont_creare_drept(uuid)'];
  c_interne CONSTANT text[] := ARRAY['public.fn_portal_nume_cheie(text)', 'public.fn_portal_telefon_e164(text)',
    'public.fn_portal_pin_slab(text, integer)', 'public.fn_portal_cont_eligibil_server(uuid)', 'public.fn_portal_rol_server()',
    'public.fn_portal_sursa_admite(text)', 'public.fn_portal_cont_login_blocheaza(uuid)', 'public.fn_portal_cod_nou(text)',
    'public.fn_portal_bcrypt_fals(text)', 'public.fn_portal_jurnal(text, text, uuid, integer, uuid, bigint, text, uuid, text)',
    'public.fn_portal_jwt_sesiune()', 'public.fn_portal_sesiune_valida(uuid)', 'public.fn_portal_hr_poate(uuid, integer)',
    'public.fn_portal_telefon_valabil(integer, text)', 'public.fn_portal_candidati(text, text, uuid[])', 'public.fn_portal_telefon_schimbat()',
    'public.fn_portal_cont_propune()', 'public.fn_portal_cont_reconciliere()', 'public.fn_portal_porti_lipsa_f1c()'];
  c_tabele CONSTANT text[] := ARRAY['portal_setari', 'portal_cont_intentii', 'portal_telefon_confirmat', 'portal_conturi_login',
    'portal_dispozitive', 'portal_coduri_activare', 'portal_sms_trimiteri', 'portal_sesiuni', 'portal_acces_jurnal', 'portal_cont_coada'];
  c_triggere CONSTANT text := 'CREATE TRIGGER portal_acces_jurnal_imuabil BEFORE DELETE OR UPDATE OR TRUNCATE ON public.portal_acces_jurnal '
    || 'FOR EACH STATEMENT EXECUTE FUNCTION fn_conturi_jurnal_imuabil() [O] | CREATE TRIGGER trg_portal_cont_propune AFTER INSERT OR UPDATE OF active '
    || 'ON public.employees FOR EACH ROW EXECUTE FUNCTION fn_portal_cont_propune() [O] | CREATE TRIGGER trg_portal_telefon_schimbat AFTER UPDATE OF '
    || 'telefon ON public.employees FOR EACH ROW EXECUTE FUNCTION fn_portal_telefon_schimbat() [O]';
  -- C_STRUCTURA_F1C (generata de scripts/portal/f1c_amprente.mjs)
  c_structura CONSTANT text := 'c77e1d8f1a0f70b6256b4a4b252f82c5';
  -- C_AMPRENTE_F1C inceput
  c_amprente CONSTANT jsonb := '{"public.fn_portal_acces_reseteaza(integer, text)":"af9860f9e0ba51e4e0870de76d52de86",
    "public.fn_portal_activare_confirma(text, text, text, text, text, text)":"180d9ff42963265603b1f69f6de2b280",
    "public.fn_portal_activare_emite(integer, text)":"d3c2579fb28154ddad57e38008ea0ff3",
    "public.fn_portal_angajat_curent()":"0a0a1deaed02e32ef6d513ca8fb834d1",
    "public.fn_portal_bcrypt_fals(text)":"c45b2236f7f931fa89d1ddc2f9f38eba",
    "public.fn_portal_candidati(text, text, uuid[])":"56a909e31048b64aca21356359689d0f",
    "public.fn_portal_cod_nou(text)":"c3632690f4c1b05e9137a508da8a8f64",
    "public.fn_portal_cont_creare_drept(uuid)":"eb86b71630968fa48ed208adff9b9ea8",
    "public.fn_portal_cont_eligibil_server(uuid)":"4bae235513c1e9ac0092a6edaa79c076",
    "public.fn_portal_cont_login_blocheaza(uuid)":"7130cc22e928607c450b91b865d388ca",
    "public.fn_portal_cont_propune()":"e264f96a890b11814aff651d5ab19f0f",
    "public.fn_portal_cont_reconciliere()":"367e876a8cc2d15c9d929ec7c4ac53ec",
    "public.fn_portal_conturi_lista(integer, integer)":"ae8b4df6b711488100c5e9436f8c32ff",
    "public.fn_portal_dispozitiv_revoca(uuid, text)":"c3a94db51d9415387b5b50ff58341387",
    "public.fn_portal_hr_poate(uuid, integer)":"a0ddca85c50a53bb520dcd4c35ae4c71",
    "public.fn_portal_jurnal(text, text, uuid, integer, uuid, bigint, text, uuid, text)":"ed46a7c714395d325f74049f48c018da",
    "public.fn_portal_jwt_sesiune()":"39ee5e857ee5f64c4305fb0ca0c30d8a",
    "public.fn_portal_login(uuid, text, text, text, text)":"7a5244a39583cab362040cafe790ce21",
    "public.fn_portal_nume_cheie(text)":"04847c5aa5923691e75288cf19b29071",
    "public.fn_portal_pin_slab(text, integer)":"d99b590021fe6e9125a7787638cbbca6",
    "public.fn_portal_propunere_inchide(bigint, text, text, integer)":"9134d0596e8e16e7ee3ee4fd184742f1",
    "public.fn_portal_rol_server()":"21077bf872743854fca450e7502a8aed",
    "public.fn_portal_sesiune_inchide()":"1bd7a29c1be12a75a9492d2d7eddf3f9",
    "public.fn_portal_sesiune_porneste(text)":"bad694d35d74315aaa1712d8823022f7",
    "public.fn_portal_sesiune_stare()":"dfed27c797a5c6fe24a1b73d6daf63c4",
    "public.fn_portal_sesiune_valida(uuid)":"2bb09ecb0669272a631d16e2ad339103",
    "public.fn_portal_sms_cere(text, text, text)":"5e4982f7e2d1777b5798d197fe49b4ea",
    "public.fn_portal_sms_rezultat(bigint, text)":"f55b4fc5a8f2f17bfd1a0d65c24ccbe2",
    "public.fn_portal_sursa_admite(text)":"71724d87c552bd5f0a8a876dd24656b7",
    "public.fn_portal_telefon_confirma(integer, text)":"6a3ca5e49065d497bf1ec3807a1d89c9",
    "public.fn_portal_telefon_e164(text)":"17caf1d392c1aa005ff5f650e924a516",
    "public.fn_portal_telefon_schimbat()":"219323dc40de872923bad7a8cca287ff",
    "public.fn_portal_telefon_valabil(integer, text)":"436d5d82e08e3098a301325ad463e4b4"}'::jsonb;
  -- C_AMPRENTE_F1C sfarsit
BEGIN
  v := public.fn_portal_porti_lipsa_f1();
  -- punctul de identitate: corpul F1a inlocuit de F1c (amprenta revizuita) => exceptia F1 se scoate, altfel ramane si se adauga 'f1c'
  IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                 || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
        FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_angajat_curent()'))
     IS NOT DISTINCT FROM (c_amprente ->> 'public.fn_portal_angajat_curent()') THEN
    v := array_remove(v, 'f1 amprenta:public.fn_portal_angajat_curent()');
  ELSE
    v := array_append(v, 'f1c amprenta:public.fn_portal_angajat_curent()');
  END IF;
  FOREACH s IN ARRAY c_teren || c_server || c_erp || c_interne LOOP
    SELECT array_agg(CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END
                     ORDER BY CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END)
      INTO v_acl FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = to_regprocedure(s) AND a.privilege_type = 'EXECUTE';
    IF to_regprocedure(s) IS NULL
       OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(s) AND pg_get_userbyid(p.proowner) = 'postgres'
                        AND p.proconfig[1] = 'search_path=public, pg_temp')
       OR (s = ANY (c_teren) AND (v_acl IS DISTINCT FROM ARRAY['postgres', 'teren']::text[]
             OR NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = to_regprocedure(s))))
       OR (s = ANY (c_server) AND (v_acl IS DISTINCT FROM ARRAY['postgres', 'service_role']::text[]
             OR NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = to_regprocedure(s))))
       OR (s = ANY (c_erp) AND (NOT has_function_privilege('authenticated', to_regprocedure(s), 'EXECUTE')
             OR has_function_privilege('teren', to_regprocedure(s), 'EXECUTE') OR has_function_privilege('anon', to_regprocedure(s), 'EXECUTE')
             OR has_function_privilege('service_role', to_regprocedure(s), 'EXECUTE')
             OR NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = to_regprocedure(s))))
       OR (s = ANY (c_interne) AND v_acl IS DISTINCT FROM ARRAY['postgres']::text[]) THEN
      v := array_append(v, 'f1c functie:' || s);
    ELSIF s = ANY (c_teren) THEN
      v := array_remove(v, 'functie:' || s);
    END IF;
    CONTINUE WHEN s = 'public.fn_portal_porti_lipsa_f1c()';
    IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                   || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
          FROM pg_proc p WHERE p.oid = to_regprocedure(s)) IS DISTINCT FROM (c_amprente ->> s) THEN
      v := array_append(v, 'f1c amprenta:' || s);
    END IF;
  END LOOP;
  -- poarta insasi: INVOKER (rezolva semnaturi din text; poarta E2 Izometrie)
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_f1c()') AND p.prosecdef) THEN
    v := array_append(v, 'f1c functie:public.fn_portal_porti_lipsa_f1c()');
  END IF;
  FOREACH s IN ARRAY c_tabele LOOP
    SELECT c.oid, c.relrowsecurity AS rls INTO r FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = s AND c.relkind = 'r';
    IF r.oid IS NULL OR NOT r.rls OR public.fn_portal_teren_rel_drept(r.oid) IS NOT FALSE
       OR has_table_privilege('anon', r.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       OR has_table_privilege('authenticated', r.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       OR has_table_privilege('service_role', r.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       OR has_any_column_privilege('authenticated', r.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
       OR has_any_column_privilege('service_role', r.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
       OR EXISTS (SELECT 1 FROM pg_policy po WHERE po.polrelid = r.oid) THEN
      v := array_append(v, 'f1c tabel:' || s);
    END IF;
  END LOOP;
  -- structura tabelelor F1c: coloanele (tip, NOT NULL, DEFAULT, IDENTITY), constrangerile (CHECK / FK cu ON DELETE / UNIQUE / PK) si indecsii
  -- (inclusiv cei unici partiali), amprenta revizuita
  IF (SELECT md5(coalesce(string_agg(x.d, '|' ORDER BY x.d COLLATE "C"), ''))
        FROM (SELECT 'c:' || co.conrelid::regclass::text || '.' || co.conname || '=' || pg_get_constraintdef(co.oid) AS d FROM pg_constraint co
               WHERE co.conrelid IN (SELECT c.oid FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = ANY (c_tabele))
              UNION ALL
              SELECT 'i:' || pg_get_indexdef(ix.indexrelid) FROM pg_index ix
               WHERE ix.indrelid IN (SELECT c.oid FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = ANY (c_tabele))
              UNION ALL
              SELECT 'a:' || a.attrelid::regclass::text || '.' || lpad(a.attnum::text, 3, '0') || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod)
                     || ':' || a.attnotnull::text || ':' || a.attidentity::text || ':' || a.attgenerated::text || ':'
                     || coalesce((SELECT pg_get_expr(ad.adbin, ad.adrelid) FROM pg_attrdef ad WHERE ad.adrelid = a.attrelid AND ad.adnum = a.attnum), '')
                FROM pg_attribute a
               WHERE a.attrelid IN (SELECT c.oid FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = ANY (c_tabele))
                 AND a.attnum > 0 AND NOT a.attisdropped) x)
     IS DISTINCT FROM c_structura THEN
    v := array_append(v, 'f1c structura');
  END IF;
  -- trigger-ele F1c: definitia COMPLETA (evenimente, coloane UPDATE OF, WHEN, argumente, functia) + starea, si niciun alt trigger pe tabelele F1c
  IF (SELECT string_agg(pg_get_triggerdef(t.oid) || ' [' || t.tgenabled::text || ']', ' | ' ORDER BY t.tgname) FROM pg_trigger t
       WHERE NOT t.tgisinternal
         AND ((t.tgrelid = 'public.employees'::regclass AND t.tgname IN ('trg_portal_cont_propune', 'trg_portal_telefon_schimbat'))
           OR t.tgrelid IN (SELECT c.oid FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = ANY (c_tabele))))
     IS DISTINCT FROM c_triggere THEN
    v := array_append(v, 'f1c trigger');
  END IF;
  RETURN v;
END $fn$;

-- --- 9. Drepturile (Supabase da implicit EXECUTE la anon / authenticated / service_role: se retrag explicit) ------------------------
REVOKE ALL ON FUNCTION public.fn_portal_nume_cheie(text), public.fn_portal_telefon_e164(text), public.fn_portal_pin_slab(text, integer),
  public.fn_portal_cont_eligibil_server(uuid), public.fn_portal_rol_server(), public.fn_portal_sursa_admite(text),
  public.fn_portal_cont_login_blocheaza(uuid), public.fn_portal_cod_nou(text), public.fn_portal_bcrypt_fals(text),
  public.fn_portal_jurnal(text, text, uuid, integer, uuid, bigint, text, uuid, text), public.fn_portal_jwt_sesiune(),
  public.fn_portal_sesiune_valida(uuid), public.fn_portal_hr_poate(uuid, integer), public.fn_portal_cont_propune(),
  public.fn_portal_telefon_valabil(integer, text), public.fn_portal_candidati(text, text, uuid[]), public.fn_portal_telefon_schimbat(),
  public.fn_portal_cont_reconciliere(), public.fn_portal_porti_lipsa_f1c()
  FROM PUBLIC, anon, authenticated, service_role, teren;
REVOKE ALL ON FUNCTION public.fn_portal_login(uuid, text, text, text, text), public.fn_portal_activare_confirma(text, text, text, text, text, text),
  public.fn_portal_sms_cere(text, text, text), public.fn_portal_sms_rezultat(bigint, text)
  FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT EXECUTE ON FUNCTION public.fn_portal_login(uuid, text, text, text, text), public.fn_portal_activare_confirma(text, text, text, text, text, text),
  public.fn_portal_sms_cere(text, text, text), public.fn_portal_sms_rezultat(bigint, text)
  TO service_role;
REVOKE ALL ON FUNCTION public.fn_portal_sesiune_porneste(text), public.fn_portal_sesiune_inchide(), public.fn_portal_sesiune_stare()
  FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT EXECUTE ON FUNCTION public.fn_portal_sesiune_porneste(text), public.fn_portal_sesiune_inchide(), public.fn_portal_sesiune_stare() TO teren;
REVOKE ALL ON FUNCTION public.fn_portal_conturi_lista(integer, integer), public.fn_portal_activare_emite(integer, text),
  public.fn_portal_telefon_confirma(integer, text), public.fn_portal_dispozitiv_revoca(uuid, text), public.fn_portal_acces_reseteaza(integer, text),
  public.fn_portal_propunere_inchide(bigint, text, text, integer), public.fn_portal_cont_creare_drept(uuid)
  FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT EXECUTE ON FUNCTION public.fn_portal_conturi_lista(integer, integer), public.fn_portal_activare_emite(integer, text),
  public.fn_portal_telefon_confirma(integer, text), public.fn_portal_dispozitiv_revoca(uuid, text), public.fn_portal_acces_reseteaza(integer, text),
  public.fn_portal_propunere_inchide(bigint, text, text, integer), public.fn_portal_cont_creare_drept(uuid)
  TO authenticated;

-- --- 10. Jobul de reconciliere: creat DEZACTIVAT (pornirea = "da" separat: cron.alter_job(..., active := true)) --------------------
DO $cron$
DECLARE v_job bigint;
BEGIN
  v_job := cron.schedule('portal_cont_reconciliere', '*/15 * * * *', 'SELECT public.fn_portal_cont_reconciliere()');
  PERFORM cron.alter_job(v_job, active := false);
END $cron$;

-- --- 11. Postconditii ----------------------------------------------------------------------------------------------------------
DO $post$
DECLARE v_inainte text := current_setting('gazpet.f1c_porti_inainte', true); v_dupa text[];
BEGIN
  v_dupa := public.fn_portal_porti_lipsa_f1c();
  IF coalesce(array_to_string(v_dupa, chr(30)), 'NULL') IS DISTINCT FROM v_inainte THEN
    RAISE EXCEPTION '20270306b: poarta F1c difera de poarta F1 dinainte: %', array_to_string(v_dupa, '; ');
  END IF;
  IF (SELECT count(*) FROM cron.job j WHERE j.jobname = 'portal_cont_reconciliere' AND j.active IS FALSE AND j.schedule = '*/15 * * * *'
        AND j.command = 'SELECT public.fn_portal_cont_reconciliere()') <> 1 THEN
    RAISE EXCEPTION '20270306b: jobul de reconciliere nu e creat dezactivat';
  END IF;
  IF (SELECT count(*) FROM public.portal_setari s WHERE s.id AND s.sms_activare IS FALSE) <> 1
     OR EXISTS (SELECT 1 FROM public.portal_cont_coada) OR EXISTS (SELECT 1 FROM public.portal_conturi_login)
     OR (SELECT count(*) FROM public.portal_cont_intentii) <> (SELECT count(*) FROM public.employees)
     OR EXISTS (SELECT 1 FROM public.portal_cont_intentii i WHERE i.la IS DISTINCT FROM (SELECT s.instalat_la FROM public.portal_setari s WHERE s.id)) THEN
    RAISE EXCEPTION '20270306b: starea initiala a tabelelor F1c nu e cea asteptata';
  END IF;
  PERFORM set_config('gazpet.f1c_porti_inainte', '', true);
END $post$;
