-- Version 20270309300001. NEAPLICAT. Revenirea migrarii 20270309c_pontaj_co_autogen_b (runner: scripts/livrare_migrare.sh, marcajul legat de txid).
-- Ce face (o tranzactie): repune fn_hr_cereri_stare EXACT in forma 20270307a (corpul VERBATIM; acelasi OID, proprietar, DEFINER, search_path,
--   ACL) si sterge poarta fn_portal_porti_lipsa_co(). Dupa revenire ramane varianta A (20270309b): managerul fara HR salveaza pontajul cu CO,
--   cererea nu se genereaza.
-- Refuza (nimic schimbat) daca: migrarea nu e aplicata; fn_hr_cereri_stare nu mai are amprenta pusa de 20270309c; atributele / trigger-ul ei
--   s-au schimbat; poarta co nu e cea pusa de migrare (corpul exact, INVOKER, EXECUTE doar postgres).
-- NU sterge cererile generate intre timp din pontajul managerilor: sunt cereri 'depusa' obisnuite, le trateaza HR.
-- Ordinea lock-urilor: ca migrarea (pontaj_records, apoi hr_cereri_concediu, SHARE UPDATE EXCLUSIVE).
-- IZO_PORTI: nu atinge niciun obiect amprentat de portile Izometrie.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270309c_pontaj_co_autogen_b_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270309c revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270309c revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270309c revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $stare$ BEGIN
  IF to_regprocedure('public.fn_portal_porti_lipsa_co()') IS NULL OR to_regprocedure('public.fn_hr_cereri_stare()') IS NULL
     OR to_regclass('public.pontaj_records') IS NULL OR to_regclass('public.hr_cereri_concediu') IS NULL THEN
    RAISE EXCEPTION '20270309c revenire: migrarea nu e aplicata (lipseste poarta co) - nimic schimbat';
  END IF;
END $stare$;

LOCK TABLE public.pontaj_records IN SHARE UPDATE EXCLUSIVE MODE;
LOCK TABLE public.hr_cereri_concediu IN SHARE UPDATE EXCLUSIVE MODE;

DO $pre$
DECLARE
  v_oid oid := to_regprocedure('public.fn_hr_cereri_stare()');
  c_stare CONSTANT text := 'f719f6639fa86a127f1295f5c12f4c3d';
BEGIN
  IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                 || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text) FROM pg_proc p WHERE p.oid = v_oid) IS DISTINCT FROM c_stare THEN
    RAISE EXCEPTION '20270309c revenire: fn_hr_cereri_stare nu mai are amprenta pusa de 20270309c (schimbata dupa aplicare) - nimic schimbat';
  END IF;
  IF (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_oid) q)
       IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false']::text[]
     OR (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgtype || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")
           FROM pg_trigger t WHERE t.tgfoid = v_oid) IS DISTINCT FROM 'hr_cereri_concediu.trg_hr_cereri_stare:23:O' THEN
    RAISE EXCEPTION '20270309c revenire: ACL-ul / trigger-ul fn_hr_cereri_stare s-au schimbat dupa aplicare - nimic schimbat';
  END IF;
  IF (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
         WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_co()')) q) IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false']::text[]
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_co()') AND NOT p.prosecdef
                      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                      AND md5(replace(p.prosrc, chr(13), '')) = '5db1ded15816e99b947a5bbb91eb67bf') THEN
    RAISE EXCEPTION '20270309c revenire: poarta co nu e cea pusa de migrare - nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.co_b_rev_porti', coalesce(array_to_string(public.fn_portal_porti_lipsa_co(), chr(30)), 'NULL'), true);
  PERFORM set_config('gazpet.co_b_rev_atribute', (SELECT concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
      p.provolatile, p.procost, p.proleakproof, p.proisstrict, p.proparallel, coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-'))
      FROM pg_proc p WHERE p.oid = v_oid), true);
  PERFORM set_config('gazpet.co_b_rev_alte', (SELECT md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef, coalesce(p.proconfig::text, '-'),
        coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.procost, p.prorows, p.proleakproof, p.proisstrict, p.proparallel, p.prokind,
        coalesce(obj_description(p.oid, 'pg_proc'), '-')), ',' ORDER BY p.oid::regprocedure::text COLLATE "C"))
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid IS DISTINCT FROM to_regprocedure('public.fn_hr_cereri_stare()')
          AND p.oid IS DISTINCT FROM to_regprocedure('public.fn_portal_porti_lipsa_co()'))
    || (SELECT md5(string_agg(concat_ws(':', t.tgrelid::regclass::text || '.' || t.tgname, t.tgtype, t.tgenabled, t.tgfoid::regprocedure::text, pg_get_triggerdef(t.oid)),
        ',' ORDER BY t.tgrelid::regclass::text COLLATE "C", t.tgname COLLATE "C"))
        FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal)
    || (SELECT md5(string_agg(concat_ws(':', c.relname, c.relkind, coalesce(c.relacl::text, '-'), c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner)),
        ',' ORDER BY c.relname COLLATE "C")) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace)
    || coalesce((SELECT md5(string_agg(concat_ws(':', p.polrelid::regclass::text, p.polname, p.polcmd, p.polpermissive, p.polroles::text,
        coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-')),
        ',' ORDER BY p.polrelid::regclass::text COLLATE "C", p.polname COLLATE "C")) FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
        WHERE c.relnamespace = 'public'::regnamespace), '-'), true);
END $pre$;

-- --- 1. fn_hr_cereri_stare: corpul 20270307a VERBATIM ----------------------------------------------------------------------------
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

-- --- 2. poarta co ----------------------------------------------------------------------------------------------------------------
DROP FUNCTION public.fn_portal_porti_lipsa_co();

-- --- 3. Postconditii ---------------------------------------------------------------------------------------------------------------
DO $post$
DECLARE v_oid oid := to_regprocedure('public.fn_hr_cereri_stare()');
  c_stare_07a CONSTANT text := '78e0a47a90fc60780e84134935ea610f';
BEGIN
  IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                 || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text) FROM pg_proc p WHERE p.oid = v_oid) IS DISTINCT FROM c_stare_07a THEN
    RAISE EXCEPTION '20270309c revenire post: fn_hr_cereri_stare nu e forma 20270307a';
  END IF;
  IF (SELECT concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
      p.provolatile, p.procost, p.proleakproof, p.proisstrict, p.proparallel, coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-'))
      FROM pg_proc p WHERE p.oid = v_oid) IS DISTINCT FROM current_setting('gazpet.co_b_rev_atribute', true) THEN
    RAISE EXCEPTION '20270309c revenire post: atributele fn_hr_cereri_stare s-au schimbat';
  END IF;
  IF to_regprocedure('public.fn_portal_porti_lipsa_co()') IS NOT NULL THEN
    RAISE EXCEPTION '20270309c revenire post: poarta co inca exista';
  END IF;
  -- poarta pozelor dupa revenire = poarta co dinainte de revenire (nicio abatere noua, nicio abatere ascunsa)
  IF coalesce(array_to_string(public.fn_portal_porti_lipsa_poze(), chr(30)), 'NULL') IS DISTINCT FROM current_setting('gazpet.co_b_rev_porti', true) THEN
    RAISE EXCEPTION '20270309c revenire post: poarta pozelor difera de poarta co dinainte';
  END IF;
  IF (SELECT md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef, coalesce(p.proconfig::text, '-'),
        coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.procost, p.prorows, p.proleakproof, p.proisstrict, p.proparallel, p.prokind,
        coalesce(obj_description(p.oid, 'pg_proc'), '-')), ',' ORDER BY p.oid::regprocedure::text COLLATE "C"))
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid IS DISTINCT FROM to_regprocedure('public.fn_hr_cereri_stare()')
          AND p.oid IS DISTINCT FROM to_regprocedure('public.fn_portal_porti_lipsa_co()'))
    || (SELECT md5(string_agg(concat_ws(':', t.tgrelid::regclass::text || '.' || t.tgname, t.tgtype, t.tgenabled, t.tgfoid::regprocedure::text, pg_get_triggerdef(t.oid)),
        ',' ORDER BY t.tgrelid::regclass::text COLLATE "C", t.tgname COLLATE "C"))
        FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal)
    || (SELECT md5(string_agg(concat_ws(':', c.relname, c.relkind, coalesce(c.relacl::text, '-'), c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner)),
        ',' ORDER BY c.relname COLLATE "C")) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace)
    || coalesce((SELECT md5(string_agg(concat_ws(':', p.polrelid::regclass::text, p.polname, p.polcmd, p.polpermissive, p.polroles::text,
        coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-')),
        ',' ORDER BY p.polrelid::regclass::text COLLATE "C", p.polname COLLATE "C")) FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
        WHERE c.relnamespace = 'public'::regnamespace), '-') IS DISTINCT FROM current_setting('gazpet.co_b_rev_alte', true) THEN
    RAISE EXCEPTION '20270309c revenire post: alte functii / trigger-e / tabele / politici din public s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270309c_pontaj_co_autogen_b_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270309c revenire: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.co_b_rev_porti', '', true);
  PERFORM set_config('gazpet.co_b_rev_atribute', '', true);
  PERFORM set_config('gazpet.co_b_rev_alte', '', true);
END $post$;
