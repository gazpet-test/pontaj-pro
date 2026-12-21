-- Version 20270309300000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270309c - Pontaj: cererea de concediu se genereaza AUTOMAT si din pontajul managerului fara drept HR (varianta B LIMITATA, decizia
--   owner-ului 21.12.2026), peste 20270309b (varianta A: un refuz de drept la generare nu mai opreste salvarea pontajului).
-- DEPENDENTA: se aplica DOAR dupa 20270309b (trg_pontaj_co_autogen invelita) si 20270307c (poarta portalului fn_portal_porti_lipsa_poze).
--   Preflight-ul cere fn_hr_cereri_stare in forma 20270307a (amprenta portilor) si politicile de scriere de pe pontaj_records in forma de azi.
-- Lantul de azi: instructiunea clientului pe pontaj_records -> trg_pontaj_co_autogen (AFTER ... FOR EACH STATEMENT, DEFINER) ->
--   fn_concediu_consolidare (DEFINER) -> INSERT hr_cereri_concediu (sursa 'reconciliere', 'depusa') -> fn_hr_cereri_stare cere HR ->
--   CONCEDIU_CREARE_REFUZATA (42501) -> 20270309b il prinde: pontajul se salveaza, cererea NU se genereaza.
-- Ce schimba (o tranzactie; tranzactia o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   * fn_hr_cereri_stare (trigger-ul de stare al cererilor): corpul 20270307a VERBATIM, cu O SINGURA ramura noua, la CREAREA unei cereri de
--     catre un cont fara HR (acolo unde azi e refuzul). Crearea e permisa DOAR daca TOATE sunt adevarate (altfel refuzul de azi, 42501):
--       (1) sursa = 'reconciliere';
--       (2) starea 'depusa', fara nicio semnatura / decizie / fisier / legatura de portal (semnatura_angajat_path, semnat_mp_de / _la,
--           semnat_hr_de / _la, motiv_respingere, pdf_path, scan_path, motiv_rutare, motiv_pas_mp, portal_cheie, portal_hash: toate NULL);
--       (3) LANTUL PONTAJULUI, din stiva de apeluri a SERVERULUI (GET DIAGNOSTICS ... PG_CONTEXT), nu dintr-un marcaj sau parametru:
--           rolul SQL real 'authenticated', pg_trigger_depth() >= 2 si stiva EXACT, ancorata la AMBELE capete:
--             fn_hr_cereri_stare <- INSERT INTO public.hr_cereri_concediu ... executat de fn_concediu_consolidare(integer,date) <- PERFORM
--             executat de trg_pontaj_co_autogen() <- nimic (trigger-ul pornit direct de instructiunea clientului, sub RLS).
--           Textul instructiunilor apare in stiva, deci ar putea imita un cadru: de aceea ramura cere, la fiecare creare, ca fn_concediu_
--           consolidare si trg_pontaj_co_autogen sa nu contina ghilimele duble (atunci fiecare "SQL statement" se inchide exact la ghilimeaua
--           lui si capatul ancorat impune ca ultimul cadru sa fie chiar trigger-ul, iar cel dinaintea lui consolidarea). Clientul nu poate
--           scrie stiva: o instructiune PostgREST nu apare in ea, iar o functie noua cu aceste nume nu se poate crea (exista deja).
--           (O cerere scrisa direct din client, dintr-un RPC, dintr-un alt trigger sau dintr-o consolidare chemata altfel = alta stiva = refuz.)
--           Ultimul cadru = instructiunea clientului DOAR daca pontaj_records nu poate fi scris indirect de o instructiune care nu lasa cadru
--           PL in stiva: ramura (si preflight-ul, si poarta, cu aceeasi expresie) cere sa NU existe nicio actiune FK care actualizeaza
--           randuri de pontaj (ON DELETE SET NULL / SET DEFAULT, ON UPDATE CASCADE / SET NULL / SET DEFAULT), nicio regula care depinde
--           de pontaj_records (atasata lui SAU oricarui alt tabel / vederi, in afara regulilor de citire ale vederilor neactualizabile),
--           nicio mostenire / partitie si nicio vedere actualizabila peste pontaj_records (review r1 / r2 P1);
--       (4) autorul (auth.uid()) are dreptul de scriere pe pontaj: ACELASI predicat ca politicile pontaj_insert_authorized /
--           pontaj_update_authorized (owner SAU profiles.can_access_pontaj_brut; pe productie nu exista o restrangere pe santier / pe angajat
--           in BD si nici o functie a predicatului: e scris inline in politici). Preflight-ul fixeaza textul exact al celor doua politici;
--           poarta noua il reverifica;
--       (5) cererea nu e pe propria fisa a autorului (profilul ERP sau contul teren legat de fisa) - mai strict decat calea HR;
--     UPDATE / DELETE / aprobari / anulari: NESCHIMBATE (doar HR / MP / angajatul pe calea portalului, ca azi). Consecinta declarata: cand
--     consolidarea pornita de pontajul managerului trebuie si sa ANULEZE cereri zilnice (le cumuleaza intr-una), anularea e refuzata (doar
--     HR), tot pasul se anuleaza (20270309b) si cererea cumulata o face HR / consolidarea zilnica, ca azi.
--   * poarta NOUA fn_portal_porti_lipsa_co() = poarta pozelor (NEATINSA) + exceptiile exacte: amprenta noua a fn_hr_cereri_stare (scoate
--     'f1 / f1c / erp amprenta:' DOAR daca e cea de aici, altfel 'co amprenta:'); corpul portii pozelor; politicile de scriere de pe pontaj si
--     RLS-ul activ ('co politica:'); lantul (cele doua functii exista, sunt DEFINER ale lui postgres, fara ghilimele duble, trigger-ul poarta
--     invelisul 20270309b) ('co lant:'); poarta insasi INVOKER, EXECUTE doar postgres. Portile E1 / F1 / F1c / ERP / Probe / poze NU se
--     modifica. Postconditia: poarta co dupa = poarta pozelor dinainte.
-- NU face: nicio schimbare pe trg_pontaj_co_autogen / fn_concediu_consolidare / fn_concediu_este_hr, pe tabele, politici, drepturi,
--   user_module_access; niciun mail / mesaj. SECURITY DEFINER, proprietarul, search_path si ACL-ul fn_hr_cereri_stare raman exact.
-- Identitate (L08): auth.uid() + rolul SQL real; niciun employee_id / drept din parametri.
-- Ordinea lock-urilor (L06): SHARE UPDATE EXCLUSIVE pe pontaj_records, apoi pe hr_cereri_concediu (ordinea de la executie: pontaj -> cereri;
--   nu blocheaza scrierile), apoi inlocuirea functiei. Ramura noua nu ia lock-uri in plus: citeste catalogul si profilul DUPA asteptarile
--   pe care trigger-ul le face deja (lock-ul persoanei, FOR KEY SHARE pe fisa / profiluri).
-- Fisa de securitate a-e: (a) nu citeste continut extern; (b) permite DOAR inserarea unei cereri 'depusa' generate de consolidarea din pontaj
--   (fara semnaturi, fara aprobare), nicio anulare / aprobare; nu trimite mesaje, nu atinge bani / drepturi; notificarea interna catre HR o
--   face consolidarea, ca azi; (c) DEFINER postgres neschimbat, identitatea = auth.uid(); (d) doar conturile cu drept de scriere pe pontaj
--   (owner / can_access_pontaj_brut), doar prin salvarea pontajului; (e) aprobarea cererii ramane la MP / HR.
-- Revenire: supabase/revenire/20270309c_pontaj_co_autogen_b_ROLLBACK.sql (repune corpul 20270307a VERBATIM, sterge poarta co; cererile
--   generate intre timp raman, sunt cereri 'depusa' obisnuite).
-- IZO_PORTI: nu atinge niciun obiect amprentat de portile Izometrie (fara izo / executie_*, fara SQL dinamic, fara storage ACL).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270309c_pontaj_co_autogen_b:' || txid_current() THEN
    RAISE EXCEPTION '20270309c: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270309c: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270309c: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $stare$ BEGIN
  IF to_regprocedure('public.fn_portal_porti_lipsa_co()') IS NOT NULL THEN
    RAISE EXCEPTION '20270309c: poarta fn_portal_porti_lipsa_co exista deja (aplicata?)';
  END IF;
  IF to_regclass('public.pontaj_records') IS NULL OR to_regclass('public.hr_cereri_concediu') IS NULL OR to_regclass('public.profiles') IS NULL
     OR to_regclass('public.conturi_teren') IS NULL OR to_regprocedure('public.fn_hr_cereri_stare()') IS NULL
     OR to_regprocedure('public.fn_concediu_consolidare(integer,date)') IS NULL OR to_regprocedure('public.trg_pontaj_co_autogen()') IS NULL
     OR to_regprocedure('public.fn_concediu_este_hr(uuid)') IS NULL OR to_regprocedure('public.fn_portal_porti_lipsa_poze()') IS NULL THEN
    RAISE EXCEPTION '20270309c: lipsesc obiectele de baza (20270307c / 20270309b aplicate?) - nimic schimbat';
  END IF;
END $stare$;

-- L14: lock-urile INAINTEA verificarii starii exacte (politicile / trigger-ele nu se mai pot schimba intre verificare si inlocuire)
LOCK TABLE public.pontaj_records IN SHARE UPDATE EXCLUSIVE MODE;
LOCK TABLE public.hr_cereri_concediu IN SHARE UPDATE EXCLUSIVE MODE;

DO $pre$
DECLARE
  v_oid oid := to_regprocedure('public.fn_hr_cereri_stare()');
  v_t oid := to_regprocedure('public.trg_pontaj_co_autogen()');
  v_c oid := to_regprocedure('public.fn_concediu_consolidare(integer,date)');
  -- C_PRE inceput
  c_stare_07a CONSTANT text := '78e0a47a90fc60780e84134935ea610f';
  c_poarta_poze CONSTANT text := 'd8a6e0d3c4b965268a87e934bb503d90';
  c_pol_scriere CONSTANT text := 'pontaj_insert_authorized:a:t:{authenticated}:-:(EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND ((profiles.is_owner = true) OR (profiles.can_access_pontaj_brut = true))))),pontaj_update_authorized:w:t:{authenticated}:(EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND ((profiles.is_owner = true) OR (profiles.can_access_pontaj_brut = true))))):(EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND ((profiles.is_owner = true) OR (profiles.can_access_pontaj_brut = true)))))';
  -- C_PRE sfarsit
BEGIN
  -- fn_hr_cereri_stare in forma 20270307a (amprenta portilor: corp | DEFINER | proprietar | configuratie | volatilitate), EXECUTE doar postgres,
  -- folosita EXACT de trigger-ul de stare (BEFORE INSERT OR UPDATE, randul) de pe hr_cereri_concediu
  IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                 || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text) FROM pg_proc p WHERE p.oid = v_oid) IS DISTINCT FROM c_stare_07a THEN
    RAISE EXCEPTION '20270309c: fn_hr_cereri_stare nu e in forma 20270307a - nimic schimbat';
  END IF;
  IF (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_oid) q)
       IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false']::text[] THEN
    RAISE EXCEPTION '20270309c: ACL-ul fn_hr_cereri_stare nu e {postgres} - nimic schimbat';
  END IF;
  IF (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgtype || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C")
        FROM pg_trigger t WHERE t.tgfoid = v_oid) IS DISTINCT FROM 'hr_cereri_concediu.trg_hr_cereri_stare:23:O' THEN
    RAISE EXCEPTION '20270309c: fn_hr_cereri_stare nu e folosita exact de trg_hr_cereri_stare (BEFORE INSERT OR UPDATE, activ) - nimic schimbat';
  END IF;
  -- coloanele citite de ramura noua (forma de azi)
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.hr_cereri_concediu'::regclass AND NOT a.attisdropped AND a.attname IN ('employee_id', 'status', 'sursa',
         'semnatura_angajat_path', 'semnat_mp_de', 'semnat_mp_la', 'semnat_hr_de', 'semnat_hr_la', 'motiv_respingere', 'pdf_path', 'scan_path',
         'motiv_rutare', 'motiv_pas_mp', 'portal_cheie', 'portal_hash'))
     IS DISTINCT FROM 'employee_id:integer,motiv_pas_mp:text,motiv_respingere:text,motiv_rutare:text,pdf_path:text,portal_cheie:uuid,portal_hash:text,'
       || 'scan_path:text,semnat_hr_de:uuid,semnat_hr_la:timestamp with time zone,semnat_mp_de:uuid,semnat_mp_la:timestamp with time zone,'
       || 'semnatura_angajat_path:text,status:text,sursa:text'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.profiles'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'is_owner', 'can_access_pontaj_brut', 'employee_id'))
     IS DISTINCT FROM 'can_access_pontaj_brut:boolean,employee_id:bigint,id:uuid,is_owner:boolean' THEN
    RAISE EXCEPTION '20270309c: coloanele hr_cereri_concediu / profiles nu au forma asteptata - nimic schimbat';
  END IF;
  -- lantul: 20270309b aplicata (invelisul), trigger-ele de pe pontaj active, ambele functii DEFINER ale lui postgres, fara ghilimele duble
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_t AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND left(p.prosrc, 22) = chr(10) || '-- 20270309b inceput:' AND strpos(p.prosrc, 'EXCEPTION WHEN insufficient_privilege THEN') > 0)
     OR (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C") FROM pg_trigger t WHERE t.tgfoid = v_t)
        IS DISTINCT FROM 'pontaj_records.trg_pontaj_co_autogen_ins:O,pontaj_records.trg_pontaj_co_autogen_upd:O' THEN
    RAISE EXCEPTION '20270309c: trg_pontaj_co_autogen nu e invelita de 20270309b / trigger-ele ei nu sunt cele active - nimic schimbat';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.oid IN (v_t, v_c) AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND strpos(p.prosrc, '"') = 0) <> 2 THEN
    RAISE EXCEPTION '20270309c: fn_concediu_consolidare / trg_pontaj_co_autogen nu sunt DEFINER ale lui postgres sau contin ghilimele duble - nimic schimbat';
  END IF;
  -- nicio cale INDIRECTA de scriere in pontaj_records (actiune FK care actualizeaza pontajul, regula, mostenire, vedere actualizabila):
  -- aceeasi expresie ca in ramura noua si in poarta
  IF (EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = to_regclass('public.pontaj_records') AND k.contype = 'f'
              AND (k.confdeltype IN ('n', 'd') OR k.confupdtype IN ('c', 'n', 'd')))
           OR EXISTS (SELECT 1 FROM pg_rewrite w WHERE w.ev_class = to_regclass('public.pontaj_records') AND w.rulename <> '_RETURN')
           OR EXISTS (SELECT 1 FROM pg_inherits i WHERE to_regclass('public.pontaj_records') IN (i.inhrelid, i.inhparent))
           OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite w ON w.oid = d.objid JOIN pg_class v ON v.oid = w.ev_class
                       WHERE d.classid = 'pg_rewrite'::regclass AND d.refclassid = 'pg_class'::regclass
                         AND d.refobjid = to_regclass('public.pontaj_records')
                         AND (w.rulename <> '_RETURN' OR (v.relkind = 'v' AND (pg_relation_is_updatable(v.oid, false) & 12) <> 0)))) IS NOT FALSE THEN
    RAISE EXCEPTION '20270309c: pontaj_records poate fi scris indirect (FK cu actiune de actualizare / regula / mostenire / vedere actualizabila) - nimic schimbat';
  END IF;
  -- politicile de scriere de pe pontaj_records = predicatul copiat in ramura noua; RLS activ
  IF (SELECT string_agg(concat_ws(':', p.polname, p.polcmd, p.polpermissive, p.polroles::regrole[]::text,
             regexp_replace(coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), '\s+', ' ', 'g'),
             regexp_replace(coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), '\s+', ' ', 'g')), ',' ORDER BY p.polname COLLATE "C")
        FROM pg_policy p WHERE p.polrelid = 'public.pontaj_records'::regclass AND p.polname IN ('pontaj_insert_authorized', 'pontaj_update_authorized'))
       IS DISTINCT FROM c_pol_scriere
     OR NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.pontaj_records'::regclass) THEN
    RAISE EXCEPTION '20270309c: politicile de scriere de pe pontaj_records nu sunt cele de azi - nimic schimbat';
  END IF;
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_poze()')) IS DISTINCT FROM c_poarta_poze THEN
    RAISE EXCEPTION '20270309c: poarta pozelor nu e cea revizuita (20270307c) - nimic schimbat';
  END IF;
  -- fotografia INAINTE: poarta pozelor (postconditia: poarta co dupa = poarta pozelor dinainte), atributele fn_hr_cereri_stare fara corp,
  -- restul functiilor / trigger-elor / tabelelor / politicilor din public
  PERFORM set_config('gazpet.co_b_porti_inainte', coalesce(array_to_string(public.fn_portal_porti_lipsa_poze(), chr(30)), 'NULL'), true);
  PERFORM set_config('gazpet.co_b_atribute', (SELECT concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
      p.provolatile, p.procost, p.proleakproof, p.proisstrict, p.proparallel, coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-'))
      FROM pg_proc p WHERE p.oid = v_oid), true);
  PERFORM set_config('gazpet.co_b_alte', (SELECT md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef, coalesce(p.proconfig::text, '-'),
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

-- --- 1. Trigger-ul de stare: corpul 20270307a VERBATIM + ramura (varianta B limitata) la crearea fara HR -------------------------------
CREATE OR REPLACE FUNCTION public.fn_hr_cereri_stare() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_self boolean; v_hr boolean; v_mp boolean; v_lib text[]; v_lant text;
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
      -- 20270309c (varianta B limitata): fara HR, DOAR cererea generata din pontaj. Orice abatere = refuzul de azi (42501; 20270309b il
      -- prinde: pontajul se salveaza, cererea nu). (1) sursa 'reconciliere'; (2) starea initiala, fara semnaturi / decizii / fisiere / portal;
      -- (3) rolul SQL real 'authenticated', in interiorul unui trigger, iar stiva de apeluri a SERVERULUI e exact lantul pontajului
      IF (NEW.sursa = 'reconciliere' AND v_rol = 'authenticated' AND pg_trigger_depth() >= 2 AND NEW.status = 'depusa'
          AND NEW.semnatura_angajat_path IS NULL AND NEW.semnat_mp_de IS NULL AND NEW.semnat_mp_la IS NULL AND NEW.semnat_hr_de IS NULL
          AND NEW.semnat_hr_la IS NULL AND NEW.motiv_respingere IS NULL AND NEW.pdf_path IS NULL AND NEW.scan_path IS NULL
          AND NEW.motiv_rutare IS NULL AND NEW.motiv_pas_mp IS NULL AND NEW.portal_cheie IS NULL AND NEW.portal_hash IS NULL) IS NOT TRUE THEN
        RAISE EXCEPTION 'CONCEDIU_CREARE_REFUZATA' USING ERRCODE = '42501';
      END IF;
      -- (3) lantul: consolidarea si trigger-ul de pontaj fara ghilimele duble (textul instructiunilor lor din stiva se inchide exact la
      -- ghilimeaua lui, nu poate imita un cadru), apoi stiva EXACTA, ancorata la ambele capete: aceasta functie <- INSERT-ul consolidarii <-
      -- consolidarea <- PERFORM-ul trigger-ului <- trigger-ul de pontaj pornit direct de instructiunea clientului (ultimul cadru).
      -- Ultimul cadru dovedeste instructiunea clientului doar daca pontaj_records nu poate fi scris INDIRECT de o instructiune fara cadru
      -- PL in stiva: actiune FK care actualizeaza randuri de pontaj, regula (pe pontaj SAU pe orice alt tabel, care depinde de pontaj),
      -- mostenire / partitie, vedere actualizabila -> niciuna (review r1 / r2 P1).
      IF (SELECT count(*) FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.fn_concediu_consolidare(integer,date)'),
            to_regprocedure('public.trg_pontaj_co_autogen()')) AND strpos(p.prosrc, '"') = 0) <> 2
         OR (EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = to_regclass('public.pontaj_records') AND k.contype = 'f'
              AND (k.confdeltype IN ('n', 'd') OR k.confupdtype IN ('c', 'n', 'd')))
           OR EXISTS (SELECT 1 FROM pg_rewrite w WHERE w.ev_class = to_regclass('public.pontaj_records') AND w.rulename <> '_RETURN')
           OR EXISTS (SELECT 1 FROM pg_inherits i WHERE to_regclass('public.pontaj_records') IN (i.inhrelid, i.inhparent))
           OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite w ON w.oid = d.objid JOIN pg_class v ON v.oid = w.ev_class
                       WHERE d.classid = 'pg_rewrite'::regclass AND d.refclassid = 'pg_class'::regclass
                         AND d.refobjid = to_regclass('public.pontaj_records')
                         AND (w.rulename <> '_RETURN' OR (v.relkind = 'v' AND (pg_relation_is_updatable(v.oid, false) & 12) <> 0)))) IS NOT FALSE THEN
        RAISE EXCEPTION 'CONCEDIU_CREARE_REFUZATA' USING ERRCODE = '42501';
      END IF;
      GET DIAGNOSTICS v_lant = PG_CONTEXT;
      IF (v_lant ~ ('^PL/pgSQL function (public\.)?fn_hr_cereri_stare\(\) line [0-9]+ at GET DIAGNOSTICS\n'
                    || 'SQL statement "INSERT INTO public\.hr_cereri_concediu [^"]*"\n'
                    || 'PL/pgSQL function (public\.)?fn_concediu_consolidare\(integer,date\) line [0-9]+ at SQL statement\n'
                    || 'SQL statement "[^"]*"\n'
                    || 'PL/pgSQL function (public\.)?trg_pontaj_co_autogen\(\) line [0-9]+ at PERFORM$')) IS NOT TRUE THEN
        RAISE EXCEPTION 'CONCEDIU_CREARE_REFUZATA' USING ERRCODE = '42501';
      END IF;
      -- (4) dreptul de scriere pe pontaj: ACELASI predicat ca politicile pontaj_insert_authorized / pontaj_update_authorized (owner SAU
      -- can_access_pontaj_brut), citit dupa toate asteptarile de mai sus
      IF NOT EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND (pf.is_owner = true OR pf.can_access_pontaj_brut = true)) THEN
        RAISE EXCEPTION 'CONCEDIU_CREARE_REFUZATA' USING ERRCODE = '42501';
      END IF;
      -- (5) nu pe propria fisa (profilul ERP sau contul teren al autorului)
      IF EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND pf.employee_id = NEW.employee_id)
         OR EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.employee_id = NEW.employee_id) THEN
        RAISE EXCEPTION 'CONCEDIU_CREARE_REFUZATA' USING ERRCODE = '42501';
      END IF;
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

-- --- 2. Poarta co (INVOKER, o ruleaza doar postgres: migrarea, revenirea, coordonatoarea) ------------------------------------------------
CREATE FUNCTION public.fn_portal_porti_lipsa_co() RETURNS text[]
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $fn$
DECLARE
  v text[]; v_acl text[]; v_amp text; v_t oid := to_regprocedure('public.trg_pontaj_co_autogen()');
  v_c oid := to_regprocedure('public.fn_concediu_consolidare(integer,date)');
  -- C_AMPRENTE_CO inceput
  c_stare CONSTANT text := 'f719f6639fa86a127f1295f5c12f4c3d';
  c_poarta_poze CONSTANT text := 'd8a6e0d3c4b965268a87e934bb503d90';
  c_pol_scriere CONSTANT text := 'pontaj_insert_authorized:a:t:{authenticated}:-:(EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND ((profiles.is_owner = true) OR (profiles.can_access_pontaj_brut = true))))),pontaj_update_authorized:w:t:{authenticated}:(EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND ((profiles.is_owner = true) OR (profiles.can_access_pontaj_brut = true))))):(EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND ((profiles.is_owner = true) OR (profiles.can_access_pontaj_brut = true)))))';
  -- C_AMPRENTE_CO sfarsit
BEGIN
  v := public.fn_portal_porti_lipsa_poze();
  SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
             || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
    INTO v_amp FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_hr_cereri_stare()');
  IF v_amp IS NOT NULL AND v_amp = c_stare THEN
    v := array_remove(array_remove(array_remove(v, 'f1 amprenta:public.fn_hr_cereri_stare()'), 'f1c amprenta:public.fn_hr_cereri_stare()'),
                      'erp amprenta:public.fn_hr_cereri_stare()');
  ELSE
    v := array_append(v, 'co amprenta:public.fn_hr_cereri_stare()');
  END IF;
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_poze()'))
       IS DISTINCT FROM c_poarta_poze THEN
    v := array_append(v, 'co amprenta:public.fn_portal_porti_lipsa_poze()');
  END IF;
  IF (SELECT string_agg(concat_ws(':', p.polname, p.polcmd, p.polpermissive, p.polroles::regrole[]::text,
             regexp_replace(coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), '\s+', ' ', 'g'),
             regexp_replace(coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), '\s+', ' ', 'g')), ',' ORDER BY p.polname COLLATE "C")
        FROM pg_policy p WHERE p.polrelid = to_regclass('public.pontaj_records') AND p.polname IN ('pontaj_insert_authorized', 'pontaj_update_authorized'))
       IS DISTINCT FROM c_pol_scriere
     OR (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = to_regclass('public.pontaj_records')) IS NOT TRUE THEN
    v := array_append(v, 'co politica:public.pontaj_records');
  END IF;
  IF v_t IS NULL OR v_c IS NULL
     OR (SELECT count(*) FROM pg_proc p WHERE p.oid IN (v_t, v_c) AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND strpos(p.prosrc, '"') = 0) <> 2
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_t AND left(p.prosrc, 22) = chr(10) || '-- 20270309b inceput:') THEN
    v := array_append(v, 'co lant:public.trg_pontaj_co_autogen() / public.fn_concediu_consolidare(integer,date)');
  END IF;
  IF (EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = to_regclass('public.pontaj_records') AND k.contype = 'f'
              AND (k.confdeltype IN ('n', 'd') OR k.confupdtype IN ('c', 'n', 'd')))
           OR EXISTS (SELECT 1 FROM pg_rewrite w WHERE w.ev_class = to_regclass('public.pontaj_records') AND w.rulename <> '_RETURN')
           OR EXISTS (SELECT 1 FROM pg_inherits i WHERE to_regclass('public.pontaj_records') IN (i.inhrelid, i.inhparent))
           OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite w ON w.oid = d.objid JOIN pg_class v ON v.oid = w.ev_class
                       WHERE d.classid = 'pg_rewrite'::regclass AND d.refclassid = 'pg_class'::regclass
                         AND d.refobjid = to_regclass('public.pontaj_records')
                         AND (w.rulename <> '_RETURN' OR (v.relkind = 'v' AND (pg_relation_is_updatable(v.oid, false) & 12) <> 0)))) IS NOT FALSE THEN
    v := array_append(v, 'co cai indirecte:public.pontaj_records');
  END IF;
  SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
    SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
           || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
      FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_co()')) q;
  IF v_acl IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false']::text[]
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_co()') AND NOT p.prosecdef
                      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']) THEN
    v := array_append(v, 'co functie:public.fn_portal_porti_lipsa_co()');
  END IF;
  RETURN v;
END $fn$;

-- --- 3. Drepturile (Supabase da implicit EXECUTE la anon / authenticated / service_role: se retrag explicit) ------------------------
REVOKE ALL ON FUNCTION public.fn_portal_porti_lipsa_co() FROM PUBLIC, anon, authenticated, service_role, teren;

-- --- 4. Postconditii ----------------------------------------------------------------------------------------------------------
DO $post$
DECLARE v_oid oid := to_regprocedure('public.fn_hr_cereri_stare()'); v_dupa text[];
  c_stare CONSTANT text := 'f719f6639fa86a127f1295f5c12f4c3d';
BEGIN
  IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                 || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text) FROM pg_proc p WHERE p.oid = v_oid) IS DISTINCT FROM c_stare THEN
    RAISE EXCEPTION '20270309c post: fn_hr_cereri_stare nu are amprenta asteptata';
  END IF;
  -- acelasi OID, proprietar, DEFINER, configuratie, volatilitate, ACL, comentariu
  IF (SELECT concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
      p.provolatile, p.procost, p.proleakproof, p.proisstrict, p.proparallel, coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-'))
      FROM pg_proc p WHERE p.oid = v_oid) IS DISTINCT FROM current_setting('gazpet.co_b_atribute', true) THEN
    RAISE EXCEPTION '20270309c post: atributele fn_hr_cereri_stare s-au schimbat';
  END IF;
  v_dupa := public.fn_portal_porti_lipsa_co();
  IF coalesce(array_to_string(v_dupa, chr(30)), 'NULL') IS DISTINCT FROM current_setting('gazpet.co_b_porti_inainte', true) THEN
    RAISE EXCEPTION '20270309c post: poarta co difera de poarta pozelor dinainte: %', array_to_string(v_dupa, '; ');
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
        WHERE c.relnamespace = 'public'::regnamespace), '-') IS DISTINCT FROM current_setting('gazpet.co_b_alte', true) THEN
    RAISE EXCEPTION '20270309c post: alte functii / trigger-e / tabele / politici din public s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270309c_pontaj_co_autogen_b:' || txid_current() THEN
    RAISE EXCEPTION '20270309c: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.co_b_porti_inainte', '', true);
  PERFORM set_config('gazpet.co_b_atribute', '', true);
  PERFORM set_config('gazpet.co_b_alte', '', true);
END $post$;
