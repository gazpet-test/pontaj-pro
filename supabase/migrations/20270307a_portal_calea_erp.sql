-- Version 20270307100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270307a - Portal angajat, CALEA ERP: Concediu + Observatii din /m si pentru angajatii care au deja cont ERP (decizia lui Razvan, 20.12.2026;
--   spec docs/HR/PORTAL_ANGAJAT_SPEC.md v7 sectiunea 2 pct. 7 / D6). Fara cont nou si fara a transforma contul ERP in "teren".
-- DEPENDENTA: se aplica DOAR dupa 20270306b (F1c): preflight-ul cere punctul de identitate F1c, trigger-ul de stare si observatia F1a,
--   portile E1 / F1 / F1c in forma revizuita si ACL-ul celor 6 RPC-uri ale angajatului = {postgres, teren}.
-- Ce schimba (o tranzactie; tranzactia o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   * fn_portal_angajat_curent() (punctul UNIC de identitate al celor 6 RPC-uri) REDEFINITA, aceeasi semnatura / DEFINER / STABLE / search_path /
--     ACL (doar postgres):
--       - CALEA TEREN: orice rand conturi_teren al lui auth.uid() (ORICE stare) sau un cont care nu e clasificat 'erp' in conturi_tip =>
--         EXCLUSIV calea teren, corpul F1c neschimbat (fn_teren_eligibil + sesiunea de 15 minute + stare 'activ') plus rolul SQL REAL 'teren'
--         (pana acum il garanta ACL-ul: doar teren avea EXECUTE; dupa GRANT-ul catre authenticated il verifica functia). Un cont teren
--         revocat / in_creare NU ajunge niciodata pe calea ERP.
--       - CALEA ERP: rolul SQL real 'authenticated' (current_setting('role'): SET ROLE cere apartenenta reala, nu un claim) + conturi_tip = 'erp'
--         + cont nerevocat (fn_identitate_revocata: ban / inchidere nerestaurata) + profiles.id = auth.uid() cu employee_id NOT NULL, tip_cont
--         NULL sau 'angajat', rol diferit de 'teren', UNIC pe fisa (indicele uniq_profiles_employee_id, verificat si aici) + fisa eligibila
--         (fn_portal_angajat_eligibil: activa, fara incetare) + fara alt cont teren VIU (activ / in_creare) pe aceeasi fisa (legatura neambigua,
--         spec 2.7). Fara poarta de 15 minute: sesiunea ERP (JWT-ul GoTrue al contului ERP) e propria ei garantie. Niciun employee_id din
--         parametri. Orice altceva = 42501 PORTAL_ACCESS_DENIED.
--   * GRANT EXECUTE pe cele 6 RPC-uri ale angajatului catre authenticated (teren pastrat; PUBLIC / anon / service_role tot fara).
--   * fn_portal_acces_disponibil() (NOUA): true doar daca fn_portal_angajat_curent() ar reusi acum, altfel false; refuzurile / erorile identitatii devin false (anularea cererii / timeout-ul raman erori, intentionat) (folosita de /m ca
--     sa decida daca arata butonul "Portalul meu"). EXECUTE authenticated + teren.
--   * fn_hr_cereri_stare (trigger-ul de stare F1a): depunerea din portal (sursa 'portal') si anularea proprie cereau un rand conturi_teren activ;
--     acum cer identitatea portalului a fisei (fn_portal_angajat_curent = fisa cererii), ca sa mearga si pe calea ERP. Restul corpului VERBATIM
--     (nimeni nu-si aproba cererea, tranzitiile pe actor, versiunea).
--   * fn_portal_observatie_depune (F1a): autorul nu se mai notifica pe sine (profilul lui / al fisei lui iese din destinatari; un 'preia' care e
--     chiar autorul nu conteaza, notificarea merge atunci la ceilalti owneri). Restul corpului VERBATIM (seful de santier ca in F1a).
--   * poarta NOUA fn_portal_porti_lipsa_erp() = poarta F1c (NEATINSA) + exceptiile declarate exact (ACL-urile celor 6 RPC-uri si ale functiei
--     de disponibilitate, amprentele functiilor redefinite si ale dependentelor caii ERP, indicele unic pe profiles). Portile E1 / F1 / F1c
--     NU se modifica. Postconditia: poarta ERP dupa = poarta F1c dinainte.
-- Fara drepturi noi pe tabele (nici pentru authenticated, nici pentru teren), fara user_module_access, fara roluri noi, fara secrete.
-- Identitate (L08): auth.uid() + rolul SQL real al sesiunii; HR / MP raman cum erau (fn_concediu_este_hr / aprobator_id inghetat).
-- Ordinea lock-urilor (L06): neschimbata fata de F1a (advisory persoana -> employees -> rutare -> INSERT -> jurnal -> notificari; anulare:
--   randul cererii FOR UPDATE -> trigger). Identitatea ERP citeste profiles / conturi_tip / conturi_teren / auth.users / employees FARA lock:
--   RPC-urile o reevalueaza dupa ultima asteptare (instantaneu nou, READ COMMITTED), deci un ban / o incetare comise intre timp = refuz.
-- Fisa de securitate a-e (schimbare de identitate, nu automatizare noua): (a) citeste textul observatiei scris de angajat (DATE, ca in F1a);
--   (b) scrie DOAR cereri de concediu proprii, observatii proprii, jurnale si notificari INTERNE (fara mail / SMS), ca in F1a; (c) DEFINER
--   postgres, search_path fix, identitatea = auth.uid() + rolul real; DOUA surse de identitate acum: conturi_teren (teren) SAU profilul ERP
--   legat de fisa (authenticated); (d) orice cont autentificat ELIGIBIL, doar pe datele PROPRII (fisa lui); (e) aprobarea ramane la MP / HR
--   (nimeni pe propria cerere, trigger-ul de stare), corectura pontajului doar prin tichetul HR.
-- Revenire: supabase/revenire/20270307a_portal_calea_erp_ROLLBACK.sql (repune EXACT corpurile F1c / F1a si ACL-urile; NU sterge cererile /
--   observatiile create pe calea ERP: raman in HR, angajatul nu le mai vede din portal).
-- IZO_PORTI: nu atinge niciun obiect amprentat de portile Izometrie (fara izo / executie_*, fara SQL dinamic in DEFINER, fara storage ACL).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270307a_portal_calea_erp:' || txid_current() THEN
    RAISE EXCEPTION '20270307a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270307a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270307a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $stare$
DECLARE v text; s text; v_acl text[];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
               AND p.proname IN ('fn_portal_acces_disponibil', 'fn_portal_porti_lipsa_erp')) THEN
    RAISE EXCEPTION '20270307a: obiectele caii ERP exista deja (aplicata?)';
  END IF;
  IF to_regclass('public.profiles') IS NULL OR to_regclass('public.conturi_tip') IS NULL OR to_regclass('public.conturi_teren') IS NULL
     OR to_regclass('public.employees') IS NULL OR to_regclass('auth.users') IS NULL OR to_regclass('public.notifications') IS NULL
     OR to_regclass('public.portal_destinatari') IS NULL OR to_regclass('public.portal_observatii') IS NULL
     OR to_regclass('public.hr_cereri_concediu') IS NULL OR to_regprocedure('auth.uid()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'teren') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     OR to_regprocedure('public.fn_portal_porti_lipsa_f1c()') IS NULL THEN
    RAISE EXCEPTION '20270307a: lipsesc obiectele de baza (F1c aplicata?)';
  END IF;
  -- coloanele citite de calea ERP (forma revizuita)
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.profiles'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'role', 'is_owner', 'employee_id', 'tip_cont'))
     IS DISTINCT FROM 'employee_id:bigint,id:uuid,is_owner:boolean,role:text,tip_cont:text'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.conturi_tip'::regclass AND NOT a.attisdropped AND a.attname IN ('auth_user_id', 'tip'))
     IS DISTINCT FROM 'auth_user_id:uuid,tip:text'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.conturi_teren'::regclass AND NOT a.attisdropped AND a.attname IN ('auth_user_id', 'employee_id', 'stare'))
     IS DISTINCT FROM 'auth_user_id:uuid,employee_id:integer,stare:text' THEN
    RAISE EXCEPTION '20270307a: coloanele tabelelor citite nu au forma asteptata';
  END IF;
  -- cel mult un profil pe fisa (fapt din productie, reverificat): indicele unic partial uniq_profiles_employee_id, pe componente de catalog
  -- (unic, valid, btree, exact o coloana = employee_id, fara expresii, predicatul exact)
  IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_am am ON am.oid = c.relam
                  WHERE i.indrelid = 'public.profiles'::regclass AND c.relname = 'uniq_profiles_employee_id' AND i.indisunique AND i.indisvalid
                    AND am.amname = 'btree' AND i.indnatts = 1 AND i.indexprs IS NULL
                    AND i.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = 'public.profiles'::regclass AND a.attname = 'employee_id')
                    AND pg_get_expr(i.indpred, i.indrelid) = '(employee_id IS NOT NULL)') THEN
    RAISE EXCEPTION '20270307a: indicele unic uniq_profiles_employee_id lipseste sau nu are forma revizuita - nimic schimbat';
  END IF;
  -- dependentele caii ERP: corpul revizuit, DEFINER, proprietar postgres, search_path fix (aceeasi forma ca preflight-urile F1a / F1c)
  FOR v IN SELECT f FROM (VALUES
      ('public.fn_teren_eligibil(uuid)=e839e261dd944980ed77ac742a9d91ec'),
      ('public.fn_portal_angajat_eligibil(integer)=dd5f9719dbaafaa3db6341a816ddd632'),
      ('public.fn_identitate_revocata(uuid)=fceebb212fcd0aa729b5466d6e0262b9'),
      ('public.fn_concediu_este_hr(uuid)=a5353227ea48174a643ef0ec9ab356fc')) x(f) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(split_part(v, '=', 1)) AND p.prosecdef
                     AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                     AND md5(replace(p.prosrc, chr(13), '')) = split_part(v, '=', 2)) THEN
      RAISE EXCEPTION '20270307a: % lipseste sau nu e cea revizuita - nimic schimbat', split_part(v, '=', 1);
    END IF;
  END LOOP;
  -- F1a + F1c aplicate in forma revizuita: amprenta (corp | DEFINER | proprietar | configuratie | volatilitate, formula portilor F1 / F1c)
  -- a celor trei functii redefinite aici + a sesiunii de 15 minute; corpurile portilor F1 si F1c
  FOR v IN SELECT f FROM (VALUES
      ('public.fn_portal_angajat_curent()=0a0a1deaed02e32ef6d513ca8fb834d1'),
      ('public.fn_hr_cereri_stare()=052936843e808e9fe0f2a35b573cf3eb'),
      ('public.fn_portal_observatie_depune(uuid, date, text, text, uuid)=0b084bd2e15e566f9ad3fde9a0d2b687'),
      ('public.fn_portal_sesiune_valida(uuid)=2bb09ecb0669272a631d16e2ad339103')) x(f) LOOP
    IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                   || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
          FROM pg_proc p WHERE p.oid = to_regprocedure(split_part(v, '=', 1))) IS DISTINCT FROM split_part(v, '=', 2) THEN
      RAISE EXCEPTION '20270307a: % nu e in forma F1a / F1c revizuita - nimic schimbat', split_part(v, '=', 1);
    END IF;
  END LOOP;
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_f1()'))
       IS DISTINCT FROM '1fee08b51fc0743ab19e8e9ac1678ea7'
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_f1c()'))
       IS DISTINCT FROM '0435518d4085b89c35284a22dfacb137'
     OR (SELECT md5(p.prosrc || '|' || coalesce(p.proconfig::text, '') || '|' || pg_get_userbyid(p.proowner)
                    || '|' || coalesce(p.proacl::text, '') || '|' || p.prosecdef::text)
           FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa()')) IS DISTINCT FROM '38488af5684b583108b6ca7fc00fcb36' THEN
    RAISE EXCEPTION '20270307a: portile E1 / F1 / F1c nu sunt cele revizuite - nimic schimbat';
  END IF;
  -- ACL-ul celor 6 RPC-uri ale angajatului: exact {postgres, teren} (forma F1a), comparat pe intrari COMPLETE (beneficiar | grantor | drept |
  -- optiune de delegare): un WITH GRANT OPTION sau alt grantor = alta forma
  FOREACH s IN ARRAY ARRAY['public.fn_portal_concediu_sold()', 'public.fn_portal_concediu_lista(bigint, integer)',
      'public.fn_portal_concediu_depune(uuid, date, date)', 'public.fn_portal_concediu_anuleaza(bigint, integer)',
      'public.fn_portal_observatie_depune(uuid, date, text, text, uuid)', 'public.fn_portal_observatie_lista(bigint, integer)'] LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
             || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
        FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = to_regprocedure(s)) q;
    IF v_acl IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false', 'teren|postgres|EXECUTE|false']::text[] THEN
      RAISE EXCEPTION '20270307a: ACL-ul % nu e cel F1a (%) - nimic schimbat', s, v_acl;
    END IF;
  END LOOP;
  -- starea portii F1c INAINTE: dupa migrare poarta ERP trebuie sa fie identica (nicio abatere noua adusa de calea ERP)
  PERFORM set_config('gazpet.erp_porti_inainte', coalesce(array_to_string(public.fn_portal_porti_lipsa_f1c(), chr(30)), 'NULL'), true);
  -- drepturile EXECUTE in public ale lui authenticated / teren INAINTE (postconditia: dupa = inainte + exact functiile caii ERP)
  PERFORM set_config('gazpet.erp_auth_inainte', coalesce((SELECT string_agg(p.oid::regprocedure::text, chr(30) ORDER BY p.oid::regprocedure::text)
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege('authenticated', p.oid, 'EXECUTE')), ''), true);
  PERFORM set_config('gazpet.erp_teren_inainte', coalesce((SELECT string_agg(p.oid::regprocedure::text, chr(30) ORDER BY p.oid::regprocedure::text)
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege('teren', p.oid, 'EXECUTE')), ''), true);
END $stare$;

-- --- 1. Punctul unic de identitate: calea teren (F1c, neschimbata) SAU calea ERP --------------------------------------------------------
-- Calea se alege din date, nu din cerere: orice rand conturi_teren (orice stare) sau un cont neclasificat 'erp' = calea teren, exclusiv.
CREATE OR REPLACE FUNCTION public.fn_portal_angajat_curent() RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_emp integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  -- CALEA TEREN (F1c): EXCLUSIVA pentru orice cont cu rand conturi_teren (si revocat / in_creare) sau neclasificat 'erp'; rolul SQL real
  -- 'teren' (inainte il garanta ACL-ul), contul teren activ si eligibil, sesiunea de 15 minute
  IF EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid)
     OR NOT EXISTS (SELECT 1 FROM public.conturi_tip t WHERE t.auth_user_id = v_uid AND t.tip = 'erp') THEN
    IF current_setting('role', true) IS DISTINCT FROM 'teren'
       OR public.fn_teren_eligibil(v_uid) IS NOT TRUE OR public.fn_portal_sesiune_valida(v_uid) IS NOT TRUE THEN
      RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
    END IF;
    SELECT ct.employee_id INTO v_emp FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.stare = 'activ';
    IF v_emp IS NULL THEN
      RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
    END IF;
    RETURN v_emp;
  END IF;
  -- CALEA ERP: rolul SQL real 'authenticated', cont nerevocat, profil legat de o fisa (tip_cont angajat, unic pe fisa), fisa eligibila,
  -- fara alt cont teren viu pe aceeasi fisa; fara poarta de 15 minute (sesiunea ERP e propria ei garantie)
  IF current_setting('role', true) IS DISTINCT FROM 'authenticated' OR public.fn_identitate_revocata(v_uid) IS NOT FALSE THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  SELECT p.employee_id::integer INTO v_emp FROM public.profiles p
   WHERE p.id = v_uid AND p.employee_id IS NOT NULL AND coalesce(p.tip_cont, 'angajat') = 'angajat' AND p.role IS DISTINCT FROM 'teren';
  IF v_emp IS NULL
     OR (SELECT count(*) FROM public.profiles q WHERE q.employee_id = v_emp) <> 1
     OR public.fn_portal_angajat_eligibil(v_emp) IS NOT TRUE
     OR EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.employee_id = v_emp AND ct.stare <> 'revocat') THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  RETURN v_emp;
END $fn$;

-- --- 2. Disponibilitatea (pentru ecran): fn_portal_angajat_curent ar reusi acum? Refuz / eroare = false (EXCEPTION WHEN OTHERS: anularea
-- cererii si assert-urile NU sunt prinse, intentionat); nu intoarce nimic despre fisa. -----------------------------------------------------
CREATE FUNCTION public.fn_portal_acces_disponibil() RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  RETURN public.fn_portal_angajat_curent() IS NOT NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN false;
END $fn$;

-- --- 3. Trigger-ul de stare (F1a): depunerea / anularea din portal cer identitatea portalului a fisei (teren SAU ERP) ------------------
CREATE OR REPLACE FUNCTION public.fn_hr_cereri_stare() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_self boolean; v_hr boolean; v_mp boolean; v_lib text[];
  v_rol text := coalesce(nullif(current_setting('role', true), ''), 'none');
  c_mp CONSTANT text[] := ARRAY['status', 'semnat_mp_de', 'semnat_mp_la', 'motiv_respingere', 'versiune', 'updated_at'];
  c_ang CONSTANT text[] := ARRAY['status', 'versiune', 'updated_at'];
  c_consolidare CONSTANT text[] := ARRAY['status', 'observatii', 'versiune', 'updated_at'];
BEGIN
  IF v_uid IS NULL AND v_rol NOT IN ('none', 'service_role') THEN
    RAISE EXCEPTION 'CONCEDIU_CALE_NEAUTORIZATA' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.versiune := 1;
    IF NEW.motiv_pas_mp IS NOT NULL THEN
      RAISE EXCEPTION 'CONCEDIU_PROVENIENTA' USING ERRCODE = 'PT400';
    END IF;
    IF v_uid IS NULL THEN
      RETURN NEW;
    END IF;
    -- L01: lock-ul persoanei inaintea verificarilor (suprapunerea si legatura actorului se citesc dupa asteptare)
    IF NEW.sursa <> 'reconciliere' AND NEW.status NOT IN ('respinsa', 'anulata') THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('portal.persoana:' || NEW.employee_id::text, 0));
    END IF;
    -- L01: randurile referite de cheile straine ale cererii (fisa; profilurile aprobatorului / semnatarilor) luate FOR KEY SHARE ACUM, in
    -- ordinea employees -> profiles (ORDER BY id): verificarile FK de la finalul instructiunii nu mai pot astepta dupa autorizare
    PERFORM 1 FROM public.employees e WHERE e.id = NEW.employee_id FOR KEY SHARE;
    PERFORM 1 FROM public.profiles pf WHERE pf.id IN (NEW.aprobator_id, NEW.semnat_mp_de, NEW.semnat_hr_de) ORDER BY pf.id FOR KEY SHARE;
    -- autorizarea crearii, DUPA toate asteptarile: portal = identitatea portalului a fisei (fn_portal_angajat_curent: contul teren activ
    -- cu sesiune sau, din 20270307a, profilul ERP eligibil); altfel (creare HR, consolidarea pornita din ecranul HR) = HR
    IF NEW.sursa = 'portal' THEN
      IF public.fn_portal_angajat_curent() IS DISTINCT FROM NEW.employee_id THEN
        RAISE EXCEPTION 'CONCEDIU_CREARE_REFUZATA' USING ERRCODE = '42501';
      END IF;
    ELSIF public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
      RAISE EXCEPTION 'CONCEDIU_CREARE_REFUZATA' USING ERRCODE = '42501';
    END IF;
    -- cu JWT, o cerere noua porneste din 'depusa', fara semnaturi (deciziile trec doar prin tranzitiile de mai jos)
    IF NEW.status IS DISTINCT FROM 'depusa' OR NEW.semnat_mp_de IS NOT NULL OR NEW.semnat_mp_la IS NOT NULL
       OR NEW.semnat_hr_de IS NOT NULL OR NEW.semnat_hr_la IS NOT NULL THEN
      RAISE EXCEPTION 'CONCEDIU_STARE_INITIALA' USING ERRCODE = 'PT400';
    END IF;
    IF NEW.sursa NOT IN ('portal', 'reconciliere')
       AND (EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND pf.employee_id = NEW.employee_id)
            OR EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.employee_id = NEW.employee_id)) THEN
      RAISE EXCEPTION 'CONCEDIU_CERERE_PROPRIE' USING ERRCODE = '42501';
    END IF;
    IF NEW.sursa <> 'reconciliere' AND NEW.status NOT IN ('respinsa', 'anulata') THEN
      IF public.fn_concediu_suprapunere(NEW.employee_id, NEW.data_start, NEW.data_sfarsit, NEW.id) THEN
        RAISE EXCEPTION 'CONCEDIU_SUPRAPUNERE' USING ERRCODE = 'PT409';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  NEW.versiune := OLD.versiune + 1;
  IF NEW.employee_id IS DISTINCT FROM OLD.employee_id OR NEW.sursa IS DISTINCT FROM OLD.sursa OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.portal_cheie IS DISTINCT FROM OLD.portal_cheie OR NEW.portal_hash IS DISTINCT FROM OLD.portal_hash THEN
    RAISE EXCEPTION 'CONCEDIU_IMUABIL' USING ERRCODE = 'PT409';
  END IF;
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  -- L01: lock-ul persoanei (cerut de schimbarea perioadei unei cereri active) se ia INAINTEA oricarei evaluari a autorizarii: actorul,
  -- dreptul HR / MP si suprapunerea se citesc DUPA ultima asteptare (o revocare comisa intre timp = refuz). Ordinea ramane cerere -> persoana.
  IF (NEW.data_start IS DISTINCT FROM OLD.data_start OR NEW.data_sfarsit IS DISTINCT FROM OLD.data_sfarsit)
     AND NEW.sursa <> 'reconciliere' AND NEW.status NOT IN ('respinsa', 'anulata') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('portal.persoana:' || NEW.employee_id::text, 0));
  END IF;
  -- L01: randurile referite de cheile straine ale cererii (fisa; profilurile aprobatorului / semnatarilor) luate FOR KEY SHARE ACUM, in
  -- ordinea employees -> profiles (ORDER BY id): verificarile FK de la finalul instructiunii nu mai pot astepta dupa autorizare
  PERFORM 1 FROM public.profiles pf WHERE pf.id IN (NEW.aprobator_id, NEW.semnat_mp_de, NEW.semnat_hr_de) ORDER BY pf.id FOR KEY SHARE;
  v_self := EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND pf.employee_id = OLD.employee_id)
         OR EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.employee_id = OLD.employee_id);
  v_hr := public.fn_concediu_este_hr(v_uid) IS TRUE;
  v_mp := v_uid = OLD.aprobator_id AND public.fn_concediu_aprobator_valid(v_uid, OLD.employee_id) IS TRUE;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    -- consolidarea automata pornita de HR din ecran (TabConcedii -> fn_concediu_autogen -> fn_concediu_consolidare, cu JWT-ul omului):
    -- anuleaza cererile generate de sistem (sursa 'reconciliere'), schimband doar starea si observatiile; si pe cererea proprie a omului HR
    -- (nu e o aprobare).
    IF v_hr AND OLD.sursa = 'reconciliere' AND OLD.status = 'depusa' AND NEW.status = 'anulata' THEN
      v_lib := c_consolidare;
    ELSIF v_self THEN
      IF NOT (OLD.status = 'depusa' AND NEW.status = 'anulata') THEN
        RAISE EXCEPTION 'CONCEDIU_CERERE_PROPRIE' USING ERRCODE = '42501';
      END IF;
      -- anularea proprie = DOAR identitatea portalului a fisei (fn_portal_angajat_curent: contul teren activ cu sesiune sau, din 20270307a,
      -- profilul ERP eligibil), verificata dupa toate asteptarile (v_self ramane detectarea identitatii proprii, folosita si la interdictia
      -- auto-aprobarii)
      IF public.fn_portal_angajat_curent() IS DISTINCT FROM OLD.employee_id THEN
        RAISE EXCEPTION 'CONCEDIU_ANULARE_REFUZATA' USING ERRCODE = '42501';
      END IF;
      v_lib := c_ang;
    ELSIF v_hr AND ((OLD.status = 'depusa' AND NEW.status IN ('aprobata_mp', 'respinsa'))
                 OR (OLD.status = 'aprobata_mp' AND NEW.status IN ('aprobata', 'respinsa'))) THEN
      v_lib := NULL;
      -- pe o cerere din portal, pasul MP facut de HR cere MEREU motiv (si cand HR e aprobatorul desemnat; spec 4.1 calea HR)
      IF NEW.status = 'aprobata_mp' AND OLD.sursa = 'portal' AND NEW.motiv_pas_mp IS NULL THEN
        RAISE EXCEPTION 'CONCEDIU_MOTIV_PAS_MP' USING ERRCODE = 'PT400';
      END IF;
    ELSIF v_mp AND OLD.status = 'depusa' AND NEW.status IN ('aprobata_mp', 'respinsa') THEN
      v_lib := c_mp;
    ELSE
      RAISE EXCEPTION 'CONCEDIU_TRANZITIE_REFUZATA' USING ERRCODE = '42501';
    END IF;
    IF NEW.status = 'aprobata_mp' AND (NEW.semnat_mp_de IS DISTINCT FROM v_uid OR NEW.semnat_mp_la IS NULL) THEN
      RAISE EXCEPTION 'CONCEDIU_SEMNATURA' USING ERRCODE = 'PT400';
    END IF;
    IF NEW.status = 'aprobata' AND (NEW.semnat_hr_de IS DISTINCT FROM v_uid OR NEW.semnat_hr_la IS NULL) THEN
      RAISE EXCEPTION 'CONCEDIU_SEMNATURA' USING ERRCODE = 'PT400';
    END IF;
    IF NEW.status = 'respinsa' AND v_lib IS NOT DISTINCT FROM c_mp AND coalesce(NEW.motiv_respingere, '') !~ '[^[:space:]]' THEN
      RAISE EXCEPTION 'CONCEDIU_MOTIV' USING ERRCODE = 'PT400';
    END IF;
  ELSE
    -- fara schimbare de stare: doar HR, niciodata pe propria cerere
    IF v_self OR NOT v_hr THEN
      RAISE EXCEPTION 'CONCEDIU_TRANZITIE_REFUZATA' USING ERRCODE = '42501';
    END IF;
    v_lib := NULL;
  END IF;
  IF v_lib IS NOT NULL THEN
    IF (to_jsonb(NEW) - v_lib) IS DISTINCT FROM (to_jsonb(OLD) - v_lib) THEN
      RAISE EXCEPTION 'CONCEDIU_COLOANE_REFUZATE' USING ERRCODE = '42501';
    END IF;
  ELSE
    -- HR: semnaturile doar in tranzitia lor; motiv_pas_mp doar la pasul MP
    IF (NEW.semnat_mp_de IS DISTINCT FROM OLD.semnat_mp_de OR NEW.semnat_mp_la IS DISTINCT FROM OLD.semnat_mp_la OR NEW.motiv_pas_mp IS DISTINCT FROM OLD.motiv_pas_mp)
       AND NOT (OLD.status = 'depusa' AND NEW.status = 'aprobata_mp') THEN
      RAISE EXCEPTION 'CONCEDIU_SEMNATURA' USING ERRCODE = 'PT400';
    END IF;
    IF (NEW.semnat_hr_de IS DISTINCT FROM OLD.semnat_hr_de OR NEW.semnat_hr_la IS DISTINCT FROM OLD.semnat_hr_la)
       AND NOT (OLD.status = 'aprobata_mp' AND NEW.status = 'aprobata') THEN
      RAISE EXCEPTION 'CONCEDIU_SEMNATURA' USING ERRCODE = 'PT400';
    END IF;
    IF (NEW.an IS DISTINCT FROM OLD.an OR NEW.data_start IS DISTINCT FROM OLD.data_start OR NEW.data_sfarsit IS DISTINCT FROM OLD.data_sfarsit
        OR NEW.nr_zile_lucratoare IS DISTINCT FROM OLD.nr_zile_lucratoare)
       AND NOT (NEW.status = OLD.status AND OLD.status IN ('depusa', 'aprobata_mp')) THEN
      RAISE EXCEPTION 'CONCEDIU_PERIOADA_INGHETATA' USING ERRCODE = 'PT409';
    END IF;
    IF (NEW.data_start IS DISTINCT FROM OLD.data_start OR NEW.data_sfarsit IS DISTINCT FROM OLD.data_sfarsit)
       AND NEW.sursa <> 'reconciliere' AND NEW.status NOT IN ('respinsa', 'anulata') THEN
      -- lock-ul persoanei e deja tinut (luat mai sus, inaintea autorizarii)
      IF public.fn_concediu_suprapunere(NEW.employee_id, NEW.data_start, NEW.data_sfarsit, NEW.id) THEN
        RAISE EXCEPTION 'CONCEDIU_SUPRAPUNERE' USING ERRCODE = 'PT409';
      END IF;
    END IF;
    IF NEW.aprobator_id IS DISTINCT FROM OLD.aprobator_id OR NEW.motiv_rutare IS DISTINCT FROM OLD.motiv_rutare THEN
      IF NOT (NEW.status = OLD.status AND OLD.status IN ('depusa', 'aprobata_mp') AND NEW.motiv_rutare = 'hr_reasignat'
              AND NEW.aprobator_id IS DISTINCT FROM OLD.aprobator_id
              AND (NEW.aprobator_id IS NULL OR public.fn_concediu_aprobator_valid(NEW.aprobator_id, OLD.employee_id) IS TRUE)) THEN
        RAISE EXCEPTION 'CONCEDIU_REASIGNARE_REFUZATA' USING ERRCODE = 'PT400';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $fn$;

-- --- 4. Observatia (F1a): autorul nu se notifica pe sine ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_portal_observatie_depune(p_cheie uuid, p_data date, p_tip text, p_text text, p_poza uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_emp integer := public.fn_portal_angajat_curent(); v_uid uuid := auth.uid();
  v_azi date := (now() AT TIME ZONE 'Europe/Bucharest')::date; v_text text; v_path text; v_hash text; v_o public.portal_observatii%ROWTYPE;
  v_ruta record; v_id bigint; v_nume text; v_titlu text; v_mesaj text;
BEGIN
  IF p_cheie IS NULL OR p_data IS NULL OR p_tip IS NULL OR p_text IS NULL THEN
    RAISE EXCEPTION 'PORTAL_OBS_DATE_LIPSA' USING ERRCODE = 'PT400';
  END IF;
  IF p_tip NOT IN ('pontaj_gresit', 'zi_nepontata', 'diurna_lipsa', 'santier_gresit', 'alta') THEN
    RAISE EXCEPTION 'PORTAL_OBS_TIP' USING ERRCODE = 'PT400';
  END IF;
  v_text := btrim(replace(replace(p_text, chr(13) || chr(10), chr(10)), chr(13), chr(10)), ' ' || chr(9) || chr(10));
  IF char_length(v_text) NOT BETWEEN 1 AND 500 OR v_text !~ '[^[:space:]]' THEN
    RAISE EXCEPTION 'PORTAL_OBS_TEXT' USING ERRCODE = 'PT400';
  END IF;
  IF translate(v_text, chr(10) || chr(9), '') ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'PORTAL_OBS_TEXT' USING ERRCODE = 'PT400';
  END IF;
  v_path := CASE WHEN p_poza IS NOT NULL THEN 'observatii/' || v_emp::text || '/' || p_poza::text || '.jpg' END;
  v_hash := encode(sha256(convert_to(concat_ws('|', 'observatie', v_emp::text, p_data::text, p_tip, v_text, coalesce(v_path, '')), 'UTF8')), 'hex');
  PERFORM pg_advisory_xact_lock(hashtextextended('portal.persoana:' || v_emp::text, 0));
  PERFORM 1 FROM public.employees e WHERE e.id = v_emp FOR SHARE;
  -- L01: contul teren si fisa reverificate DUPA lock-uri (o revocare / incetare comisa in timpul asteptarii = refuz)
  IF public.fn_portal_angajat_eligibil(v_emp) IS NOT TRUE OR public.fn_portal_angajat_curent() IS DISTINCT FROM v_emp THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_o FROM public.portal_observatii o WHERE o.cheie_client = p_cheie;
  IF FOUND THEN
    IF v_o.employee_id IS DISTINCT FROM v_emp OR v_o.continut_sha256 IS DISTINCT FROM v_hash THEN
      RAISE EXCEPTION 'PORTAL_CHEIE_FOLOSITA' USING ERRCODE = 'PT409';
    END IF;
    RETURN jsonb_build_object('id', v_o.id, 'stare', v_o.stare, 'deja', true);
  END IF;
  -- verificarile care depind de ziua de azi vin DUPA cautarea cheii: un retry al unei observatii deja salvate (raspuns pierdut, reluat
  -- dupa miezul noptii) primeste observatia existenta, nu o eroare (L04 / L05)
  IF p_data > v_azi OR p_data < v_azi - 61 THEN
    RAISE EXCEPTION 'PORTAL_OBS_DATA' USING ERRCODE = 'PT400';
  END IF;
  IF (SELECT count(*) FROM public.portal_observatii o WHERE o.employee_id = v_emp AND o.zi_depunere = v_azi) >= 10 THEN
    RAISE EXCEPTION 'PORTAL_OBS_LIMITA_ZI' USING ERRCODE = 'PT429';
  END IF;
  IF v_path IS NOT NULL AND NOT EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'portal-observatii' AND so.name = v_path) THEN
    RAISE EXCEPTION 'PORTAL_OBS_POZA_LIPSA' USING ERRCODE = 'PT400';
  END IF;
  SELECT * INTO v_ruta FROM public.fn_portal_ruta(v_emp, p_data, 'sef');
  -- L01: identitatea si fisa reverificate DUPA ultima asteptare (lock-urile rutarii), imediat inaintea scrierii
  IF public.fn_portal_angajat_eligibil(v_emp) IS NOT TRUE OR public.fn_portal_angajat_curent() IS DISTINCT FROM v_emp THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.portal_observatii (employee_id, data, tip, mesaj, poza_path, sef_santier_employee_id, sef_santier_profile_id,
                                        motiv_copie, ruta_detaliu, cheie_client, continut_sha256, zi_depunere)
  VALUES (v_emp, p_data, p_tip, v_text, v_path, v_ruta.rol_employee_id, v_ruta.profil,
          CASE WHEN v_ruta.profil IS NOT NULL THEN 'copie_sef' ELSE 'copie_fara_sef' END, v_ruta.motiv, p_cheie, v_hash, v_azi)
  ON CONFLICT (cheie_client) DO NOTHING
  RETURNING portal_observatii.id INTO v_id;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'PORTAL_CHEIE_FOLOSITA' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.portal_observatii_jurnal (observatie_id, actiune, facut_de, vechi, nou)
  VALUES (v_id, 'depune', v_uid, NULL, jsonb_build_object('stare', 'trimisa', 'motiv_copie',
          CASE WHEN v_ruta.profil IS NOT NULL THEN 'copie_sef' ELSE 'copie_fara_sef' END, 'ruta_detaliu', v_ruta.motiv,
          'sef_santier_profile_id', v_ruta.profil, 'zi_pontaj', v_ruta.zi_aleasa));
  SELECT e.name INTO v_nume FROM public.employees e WHERE e.id = v_emp;
  v_titlu := 'Observatie din portal: ' || CASE p_tip WHEN 'pontaj_gresit' THEN 'pontaj gresit' WHEN 'zi_nepontata' THEN 'zi nepontata'
               WHEN 'diurna_lipsa' THEN 'diurna lipsa' WHEN 'santier_gresit' THEN 'santier gresit' ELSE 'alta' END;
  v_mesaj := coalesce(v_nume, 'Angajat') || ', ziua ' || to_char(p_data, 'DD.MM.YYYY') || ': ' || v_text;
  -- 20270307a: autorul nu se notifica pe sine (pe calea ERP poate depune un owner / un om HR): contul curent si orice profil al fisei
  -- autorului ies din destinatari; un 'preia' care e chiar autorul nu conteaza ca preluare (notificarea merge atunci la ceilalti owneri)
  INSERT INTO public.notifications (profile_id, type, modul, title, message, link_to)
  SELECT d.pid, 'info', 'HR', v_titlu, v_mesaj, '/hr?tab=observatii'
    FROM (SELECT pd.profile_id AS pid FROM public.portal_destinatari pd
          UNION SELECT pf.id FROM public.profiles pf
                 WHERE pf.is_owner IS TRUE AND NOT EXISTS (SELECT 1 FROM public.portal_destinatari pd2 WHERE pd2.rol = 'preia'
                   AND pd2.profile_id IS DISTINCT FROM v_uid
                   AND NOT EXISTS (SELECT 1 FROM public.profiles q WHERE q.id = pd2.profile_id AND q.employee_id = v_emp))
          UNION SELECT v_ruta.profil WHERE v_ruta.profil IS NOT NULL) d
   WHERE d.pid IS NOT NULL AND d.pid IS DISTINCT FROM v_uid
     AND NOT EXISTS (SELECT 1 FROM public.profiles s WHERE s.id = d.pid AND s.employee_id = v_emp)
   ORDER BY d.pid;
  RETURN jsonb_build_object('id', v_id, 'stare', 'trimisa', 'deja', false);
END $fn$;

-- --- 5. Poarta caii ERP (INVOKER, o ruleaza doar postgres: migrarea, revenirea, coordonatorul) -------------------------------------------
-- = poarta F1c (fn_portal_porti_lipsa_f1c, NEATINSA) cu exceptiile caii ERP declarate exact:
--   * cele 6 RPC-uri ale angajatului + fn_portal_acces_disponibil: E1 le raporteaza 'functie:<sig>' (teren are EXECUTE), F1 pe cele 6
--     'f1 functie:<sig>' (ACL-ul nu mai e {postgres, teren}); scoase DOAR daca sunt DEFINER, proprietar postgres, search_path fix si EXECUTE
--     exact {authenticated, postgres, teren} (intrari complete: grantor postgres, fara optiune de delegare); altfel 'erp functie:';
--   * functiile redefinite (identitatea, trigger-ul de stare, observatia): F1 / F1c raporteaza 'f1 amprenta:' / 'f1c amprenta:'; scoase DOAR
--     daca amprenta = cea revizuita aici; altfel 'erp amprenta:';
--   * amprenta dependentelor caii ERP (eligibilitatea fisei, revocarea contului, eligibilitatea teren) si a functiei de disponibilitate;
--   * indicele unic pe profiles (un profil pe fisa); poarta insasi INVOKER, fara EXECUTE pentru clienti.
CREATE FUNCTION public.fn_portal_porti_lipsa_erp() RETURNS text[]
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $fn$
DECLARE
  v text[]; s text; v_acl text[]; v_amp text;
  c_rpc CONSTANT text[] := ARRAY['public.fn_portal_concediu_sold()', 'public.fn_portal_concediu_lista(bigint, integer)',
    'public.fn_portal_concediu_depune(uuid, date, date)', 'public.fn_portal_concediu_anuleaza(bigint, integer)',
    'public.fn_portal_observatie_depune(uuid, date, text, text, uuid)', 'public.fn_portal_observatie_lista(bigint, integer)',
    'public.fn_portal_acces_disponibil()'];
  c_redef CONSTANT text[] := ARRAY['public.fn_portal_angajat_curent()', 'public.fn_hr_cereri_stare()',
    'public.fn_portal_observatie_depune(uuid, date, text, text, uuid)'];
  c_dep CONSTANT text[] := ARRAY['public.fn_portal_acces_disponibil()', 'public.fn_portal_angajat_eligibil(integer)',
    'public.fn_identitate_revocata(uuid)', 'public.fn_teren_eligibil(uuid)'];
  -- C_AMPRENTE_ERP inceput
  c_amprente CONSTANT jsonb := '{"public.fn_hr_cereri_stare()":"78e0a47a90fc60780e84134935ea610f",
    "public.fn_identitate_revocata(uuid)":"252d3430352bfe30b4d9cf6f396d76c9",
    "public.fn_portal_acces_disponibil()":"8a96dd070cb50c08a16f57017820c436",
    "public.fn_portal_angajat_curent()":"8dd1280ae3654b523c1c542b358a2a51",
    "public.fn_portal_angajat_eligibil(integer)":"e6e1bd423ed48a56ebf13eed7af2c15e",
    "public.fn_portal_observatie_depune(uuid, date, text, text, uuid)":"de195774408e54e2ecbdf38ab7d7cea8",
    "public.fn_teren_eligibil(uuid)":"c3ee4b8ec669fc62beb19b12e5364875"}'::jsonb;
  -- C_AMPRENTE_ERP sfarsit
BEGIN
  v := public.fn_portal_porti_lipsa_f1c();
  FOREACH s IN ARRAY c_rpc LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
             || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
        FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = to_regprocedure(s)) q;
    IF to_regprocedure(s) IS NOT NULL AND v_acl IS NOT DISTINCT FROM ARRAY['authenticated|postgres|EXECUTE|false', 'postgres|postgres|EXECUTE|false', 'teren|postgres|EXECUTE|false']::text[]
       AND EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(s) AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres'
                     AND p.proconfig = ARRAY['search_path=public, pg_temp']) THEN
      v := array_remove(array_remove(v, 'functie:' || s), 'f1 functie:' || s);
    ELSE
      v := array_append(v, 'erp functie:' || s);
    END IF;
  END LOOP;
  FOREACH s IN ARRAY c_redef || c_dep LOOP
    SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
               || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
      INTO v_amp FROM pg_proc p WHERE p.oid = to_regprocedure(s);
    IF v_amp IS NOT DISTINCT FROM (c_amprente ->> s) AND v_amp IS NOT NULL THEN
      IF s = ANY (c_redef) THEN
        v := array_remove(array_remove(v, 'f1 amprenta:' || s), 'f1c amprenta:' || s);
      END IF;
    ELSE
      v := array_append(v, 'erp amprenta:' || s);
    END IF;
  END LOOP;
  -- indicele unic al profilurilor pe fisa: aceeasi verificare pe componente ca preflight-ul
  IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_am am ON am.oid = c.relam
                  WHERE i.indrelid = 'public.profiles'::regclass AND c.relname = 'uniq_profiles_employee_id' AND i.indisunique AND i.indisvalid
                    AND am.amname = 'btree' AND i.indnatts = 1 AND i.indexprs IS NULL
                    AND i.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = 'public.profiles'::regclass AND a.attname = 'employee_id')
                    AND pg_get_expr(i.indpred, i.indrelid) = '(employee_id IS NOT NULL)') THEN
    v := array_append(v, 'erp index:uniq_profiles_employee_id');
  END IF;
  -- poarta insasi: INVOKER, proprietar postgres, search_path fix, EXECUTE doar postgres
  SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
    SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
           || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
      FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_erp()')) q;
  IF v_acl IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false']::text[]
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_erp()') AND NOT p.prosecdef
                      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']) THEN
    v := array_append(v, 'erp functie:public.fn_portal_porti_lipsa_erp()');
  END IF;
  RETURN v;
END $fn$;

-- --- 6. Drepturile (Supabase da implicit EXECUTE la anon / authenticated / service_role: se retrag explicit) ------------------------
REVOKE ALL ON FUNCTION public.fn_portal_acces_disponibil(), public.fn_portal_porti_lipsa_erp()
  FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT EXECUTE ON FUNCTION public.fn_portal_acces_disponibil() TO authenticated, teren;
GRANT EXECUTE ON FUNCTION public.fn_portal_concediu_sold(), public.fn_portal_concediu_lista(bigint, integer),
  public.fn_portal_concediu_depune(uuid, date, date), public.fn_portal_concediu_anuleaza(bigint, integer),
  public.fn_portal_observatie_depune(uuid, date, text, text, uuid), public.fn_portal_observatie_lista(bigint, integer)
  TO authenticated;

-- --- 7. Postconditii ----------------------------------------------------------------------------------------------------------
DO $post$
DECLARE v_inainte text := current_setting('gazpet.erp_porti_inainte', true); v_dupa text[]; v_n integer;
BEGIN
  v_dupa := public.fn_portal_porti_lipsa_erp();
  IF coalesce(array_to_string(v_dupa, chr(30)), 'NULL') IS DISTINCT FROM v_inainte THEN
    RAISE EXCEPTION '20270307a: poarta ERP difera de poarta F1c dinainte: %', array_to_string(v_dupa, '; ');
  END IF;
  -- drepturile EXECUTE ale lui authenticated / teren in public: dupa = inainte + EXACT cele 7 (authenticated) / + functia de disponibilitate
  -- (teren); nimic retras, nimic altceva adaugat
  IF (SELECT array_agg(x ORDER BY x) FROM (SELECT p.oid::regprocedure::text AS x FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
            AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
          EXCEPT SELECT y FROM unnest(string_to_array(current_setting('gazpet.erp_auth_inainte', true), chr(30))) y) d)
       IS DISTINCT FROM ARRAY['fn_portal_acces_disponibil()', 'fn_portal_concediu_anuleaza(bigint,integer)', 'fn_portal_concediu_depune(uuid,date,date)',
         'fn_portal_concediu_lista(bigint,integer)', 'fn_portal_concediu_sold()', 'fn_portal_observatie_depune(uuid,date,text,text,uuid)',
         'fn_portal_observatie_lista(bigint,integer)']::text[]
     OR EXISTS (SELECT y FROM unnest(string_to_array(current_setting('gazpet.erp_auth_inainte', true), chr(30))) y
                EXCEPT SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND has_function_privilege('authenticated', p.oid, 'EXECUTE'))
     OR (SELECT array_agg(x ORDER BY x) FROM (SELECT p.oid::regprocedure::text AS x FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
            AND has_function_privilege('teren', p.oid, 'EXECUTE')
          EXCEPT SELECT y FROM unnest(string_to_array(current_setting('gazpet.erp_teren_inainte', true), chr(30))) y) d)
       IS DISTINCT FROM ARRAY['fn_portal_acces_disponibil()']::text[]
     OR EXISTS (SELECT y FROM unnest(string_to_array(current_setting('gazpet.erp_teren_inainte', true), chr(30))) y
                EXCEPT SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND has_function_privilege('teren', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION '20270307a: drepturile EXECUTE ale lui authenticated / teren nu sunt cele declarate (doar cele 7 functii ale caii ERP)';
  END IF;
  -- doar informativ (agregat, fara date personale): cate profiluri ERP au azi forma ceruta de calea ERP (fara verificarile de sesiune)
  SELECT count(*) INTO v_n FROM public.profiles p
   WHERE p.employee_id IS NOT NULL AND coalesce(p.tip_cont, 'angajat') = 'angajat' AND p.role IS DISTINCT FROM 'teren'
     AND EXISTS (SELECT 1 FROM public.conturi_tip t WHERE t.auth_user_id = p.id AND t.tip = 'erp')
     AND NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = p.id)
     AND public.fn_portal_angajat_eligibil(p.employee_id::integer) IS TRUE;
  RAISE NOTICE '20270307a: profiluri ERP legate de o fisa eligibila (candidati pentru calea ERP): %', v_n;
  PERFORM set_config('gazpet.erp_porti_inainte', '', true);
  PERFORM set_config('gazpet.erp_auth_inainte', '', true);
  PERFORM set_config('gazpet.erp_teren_inainte', '', true);
END $post$;
