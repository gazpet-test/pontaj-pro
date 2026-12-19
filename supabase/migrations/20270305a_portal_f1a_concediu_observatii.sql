-- Version 20270305100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270305a - Portal angajat, FAZA 1a (BD): concediul prin portal (rutare la managerul de proiect, aprobare MP / HR cu versiune)
--   si observatiile (mesaj liber catre HR). Specificatia: docs/HR/PORTAL_ANGAJAT_SPEC.md v7 (PR #1448), sectiunile 2, 3.1, 3.3, 4.1, 4.2, 7.
-- DEPENDENTA: se aplica DOAR dupa securizarea hr_cereri_concediu (20270304a, PR separat): preflight-ul cere politicile restranse la
--   HR / owner, scrierile retrase de la authenticated, fn_concediu_este_hr(uuid) cu corpul revizuit si jurnalul hr_cereri_concediu_jurnal.
--   Constanta C_MD5_ESTE_HR de mai jos e a inlocuitorului de proba (supabase/tests/20270305a_portal_f1a_securizare_standin.sql):
--   la rebazarea peste 20270304a se inlocuieste cu md5-ul corpului real; pana atunci preflight-ul refuza pe productie (fail-closed).
-- Ce schimba / creeaza (o tranzactie; tranzactia o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   * hr_cereri_concediu: coloanele versiune (monotona, administrata DOAR de trigger), motiv_rutare, motiv_pas_mp (motivul HR cand semneaza
--     pasul MP pe o cerere din portal), portal_cheie + portal_hash (idempotenta depunerii); sursa noua 'portal'; trigger-ul de stare
--     trg_hr_cereri_stare (BEFORE INSERT OR UPDATE): versiunea, coloanele imuabile, tranzitiile permise fiecarui actor, nimeni nu-si
--     aproba propria cerere. trg_hr_cereri_touch ramane neschimbat (ruleaza dupa, ordinea alfabetica a numelor).
--   * rutarea (o singura definitie, L19): fn_portal_ruta(angajat, zi, 'mp' | 'sef') pe pontaj -> santier -> proiect -> profil,
--     regulile deterministe din spec 4.1 (14 zile, orele din check_in / check_out / lunch_break, egalitate cu o singura regula).
--   * portal_observatii + portal_observatii_jurnal (append-only) + portal_destinatari (cine primeste notificarea; configurare de owner).
--   * RPC-uri teren (EXECUTE doar teren): fn_portal_concediu_sold / _lista / _depune / _anuleaza, fn_portal_observatie_depune / _lista.
--   * RPC-uri ERP (EXECUTE authenticated, dreptul verificat in corp): fn_concediu_mp_lista / _este_aprobator / _decide,
--     fn_concediu_hr_decide / _reasigneaza (HR, cu versiune), fn_portal_obs_hr_preia / _raspunde (HR).
--   * poarta F1: fn_portal_porti_lipsa_f1() = poarta E1 (fn_portal_porti_lipsa, NEATINSA) + functiile teren ale F1 in forma revizuita.
-- Identitate (L08): auth.uid() -> conturi_teren (stare activ) + fn_teren_eligibil la FIECARE apel teren; MP = auth.uid() = aprobator_id
--   inghetat + fn_concediu_aprobator_valid; HR = fn_concediu_este_hr (securizarea). Niciun employee_id / user din parametri.
-- Fara user_module_access nou, fara cheie noua de modul, fara drepturi pe tabele pentru teren (poarta E1 / F1 o verifica).
-- Fisa de securitate a-e (RPC-uri + notificare interna, nu automatizare noua): (a) citesc textul / data / tipul observatiei scrise de
--   angajat (continut extern = DATE: se salveaza si se afiseaza ca text, nu autorizeaza nimic); (b) scriu cereri de concediu proprii,
--   observatii proprii, jurnale si notificari INTERNE in ERP (tabelul notifications; nicio trimitere in afara ERP: fara mail / SMS);
--   nu ating pontajul, bani sau drepturi; (c) DEFINER cu search_path fix, proprietar postgres, identitatea = auth.uid(), fara service_role;
--   (d) angajatul eligibil (teren), MP-ul inghetat pe cerere, HR / owner; (e) corectura pontajului ramane DOAR pe tichetul HR existent.
-- Ordinea lock-urilor (L06), aceeasi pe toate caile care scriu:
--   depunere / observatie: advisory 'portal.persoana:<angajat>' -> employees (solicitant) FOR SHARE -> [fn_portal_ruta:
--   sites FOR SHARE -> executie_proiecte FOR SHARE -> employees (MP / sef) FOR SHARE -> profiles FOR SHARE, fiecare ORDER BY id]
--   -> INSERT pe hr_cereri_concediu / portal_observatii (FK = KEY SHARE pe randuri deja tinute; triggerul reia advisory-ul, reintrant)
--   -> jurnal -> notificari. Niciun rand EXISTENT de cerere nu e blocat pe aceasta cale.
--   anulare, decizii MP / HR, reasignare, perioada, raspuns HR: randul cererii / observatiei FOR UPDATE -> UPDATE CAS (triggerul ia
--   advisory-ul persoanei DOAR la schimbarea perioadei / la INSERT) -> jurnal. Deci: rand existent -> persoana, niciodata invers.
-- Pontajul NU se blocheaza la rutare (spec 4.1, risc acceptat D13): un pontaj inserat / sters intre citire si INSERT poate muta rutarea pe
--   ziua anterioara; legaturile santier -> proiect -> MP -> profil sunt tinute FOR SHARE pana la COMMIT.
-- Refuzurile: RAISE cu SQLSTATE 42501 (acces), PT400 / PT404 / PT409 / PT429 (PostgREST: HTTP 400 / 404 / 409 / 429 = refuz cert, nimic
--   scris); mesajul = codul (PORTAL_* / CONCEDIU_*). O eroare tehnica la rutare NU ruteaza de rezerva: depunerea esueaza.
-- IZO_PORTI: nu atinge niciun obiect amprentat (fara izo / executie_* modificat, fara SQL dinamic in DEFINER, fara storage ACL).
-- Revenire: supabase/revenire/20270305a_portal_f1a_concediu_observatii_ROLLBACK.sql (refuza daca exista date / istoric F1).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270305a_portal_f1a_concediu_observatii:' || txid_current() THEN
    RAISE EXCEPTION '20270305a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270305a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270305a: necesita READ COMMITTED';
  END IF;
  -- ALTER TABLE pe hr_cereri_concediu ia ACCESS EXCLUSIVE: nu sta la coada in spatele unor tranzactii lungi
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $stare$
DECLARE v text;
BEGIN
  -- obiectele noi lipsesc
  IF to_regclass('public.portal_observatii') IS NOT NULL OR to_regclass('public.portal_observatii_jurnal') IS NOT NULL
     OR to_regclass('public.portal_destinatari') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.hr_cereri_concediu') AND NOT a.attisdropped
                  AND a.attname IN ('versiune', 'motiv_rutare', 'motiv_pas_mp', 'portal_cheie', 'portal_hash'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN (
          'fn_portal_concediu_sold', 'fn_portal_concediu_lista', 'fn_portal_concediu_depune', 'fn_portal_concediu_anuleaza',
          'fn_portal_observatie_depune', 'fn_portal_observatie_lista', 'fn_concediu_mp_lista', 'fn_concediu_mp_este_aprobator',
          'fn_concediu_mp_decide', 'fn_concediu_hr_decide', 'fn_concediu_hr_reasigneaza', 'fn_portal_obs_hr_preia', 'fn_portal_obs_hr_raspunde',
          'fn_portal_ruta', 'fn_portal_ore_pontaj', 'fn_portal_angajat_curent', 'fn_concediu_aprobator_valid', 'fn_hr_cereri_stare',
          'fn_portal_concediu_destinatar', 'fn_portal_concediu_sold_calc', 'fn_portal_observatii_garda', 'fn_portal_obs_jurnal_imuabil',
          'fn_portal_porti_lipsa_f1', 'fn_concediu_hr_perioada', 'fn_concediu_suprapunere')) THEN
    RAISE EXCEPTION '20270305a: obiectele F1 exista deja (aplicata?)';
  END IF;
  IF to_regclass('public.hr_cereri_concediu') IS NULL OR to_regclass('public.hr_cereri_concediu_jurnal') IS NULL
     OR to_regclass('public.employees') IS NULL OR to_regclass('public.profiles') IS NULL OR to_regclass('public.pontaj_records') IS NULL
     OR to_regclass('public.sites') IS NULL OR to_regclass('public.executie_proiecte') IS NULL OR to_regclass('public.conturi_teren') IS NULL
     OR to_regclass('public.notifications') IS NULL OR to_regclass('public.v_hr_sold_co') IS NULL OR to_regclass('storage.objects') IS NULL
     OR to_regprocedure('auth.uid()') IS NULL OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'teren')
     OR to_regprocedure('public.fn_portal_teren_rel_drept(oid)') IS NULL THEN
    RAISE EXCEPTION '20270305a: lipsesc obiectele de baza';
  END IF;
  -- coloanele citite / scrise: forma din dump-ul clonei 177
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull, ',' ORDER BY a.attnum) FROM pg_attribute a
       WHERE a.attrelid = 'public.hr_cereri_concediu'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
     IS DISTINCT FROM 'id:bigint:true,employee_id:integer:true,an:integer:true,data_start:date:true,data_sfarsit:date:true,nr_zile_lucratoare:integer:true,'
       || 'aprobator_id:uuid:false,status:text:true,semnatura_angajat_path:text:false,semnat_mp_de:uuid:false,semnat_mp_la:timestamp with time zone:false,'
       || 'semnat_hr_de:uuid:false,semnat_hr_la:timestamp with time zone:false,motiv_respingere:text:false,pdf_path:text:false,sursa:text:true,'
       || 'observatii:text:false,created_at:timestamp with time zone:true,updated_at:timestamp with time zone:true,scan_path:text:false' THEN
    RAISE EXCEPTION '20270305a: coloanele hr_cereri_concediu nu sunt cele revizuite';
  END IF;
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.pontaj_records'::regclass AND NOT a.attisdropped
         AND a.attname IN ('employee_id', 'date', 'check_in', 'check_out', 'lunch_break', 'site_id'))
     IS DISTINCT FROM 'check_in:timestamp with time zone,check_out:timestamp with time zone,date:date,employee_id:integer,lunch_break:boolean,site_id:integer'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.sites'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'proiect_id'))
     IS DISTINCT FROM 'id:integer,proiect_id:bigint'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.executie_proiecte'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'activ', 'mp_employee_id', 'sef_santier_employee_id'))
     IS DISTINCT FROM 'activ:boolean,id:bigint,mp_employee_id:integer,sef_santier_employee_id:integer'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.profiles'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'name', 'role', 'is_owner', 'employee_id'))
     IS DISTINCT FROM 'employee_id:bigint,id:uuid,is_owner:boolean,name:text,role:text'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.employees'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'name', 'active', 'termination_date', 'co_maxim_zile'))
     IS DISTINCT FROM 'active:boolean,co_maxim_zile:integer,id:integer,name:text,termination_date:date'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.conturi_teren'::regclass AND NOT a.attisdropped AND a.attname IN ('auth_user_id', 'employee_id', 'stare'))
     IS DISTINCT FROM 'auth_user_id:uuid,employee_id:integer,stare:text'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.notifications'::regclass AND NOT a.attisdropped AND a.attname IN ('profile_id', 'type', 'modul', 'title', 'message', 'link_to'))
     IS DISTINCT FROM 'link_to:text,message:text,modul:text,profile_id:uuid,title:text,type:text'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.v_hr_sold_co'::regclass AND NOT a.attisdropped AND a.attname IN ('employee_id', 'drept_zile', 'consumate_pontaj'))
     IS DISTINCT FROM 'consumate_pontaj:integer,drept_zile:integer,employee_id:integer'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.hr_cereri_concediu_jurnal'::regclass AND NOT a.attisdropped
         AND a.attname IN ('cerere_id', 'actiune', 'facut_de', 'date_vechi', 'date_noi', 'creat_la'))
     IS DISTINCT FROM 'actiune:text,cerere_id:bigint,creat_la:timestamp with time zone,date_noi:jsonb,date_vechi:jsonb,facut_de:uuid'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'storage.objects'::regclass AND NOT a.attisdropped AND a.attname IN ('bucket_id', 'name'))
     IS DISTINCT FROM 'bucket_id:text,name:text' THEN
    RAISE EXCEPTION '20270305a: coloanele tabelelor citite nu au forma asteptata';
  END IF;
  IF NOT has_table_privilege('storage.objects', 'SELECT') THEN
    RAISE EXCEPTION '20270305a: postgres nu poate citi storage.objects (verificarea pozei)';
  END IF;
  -- functiile existente pe care se sprijina F1: corpul revizuit (dump clona 177; fn_concediu_este_hr = securizarea), DEFINER, postgres
  FOR v IN SELECT f FROM (VALUES
      ('public.fn_teren_eligibil(uuid)=e839e261dd944980ed77ac742a9d91ec'),
      ('public.fn_portal_angajat_eligibil(integer)=dd5f9719dbaafaa3db6341a816ddd632'),
      ('public.fn_identitate_revocata(uuid)=fceebb212fcd0aa729b5466d6e0262b9'),
      ('public.fn_zile_lucratoare(date, date)=5e269540359f24b4452618d8e34e13ac'),
      -- C_MD5_ESTE_HR: corpul REAL din 20270304a, citit pe productie la 19.12.2026 (md5(prosrc) = a5353227...)
      ('public.fn_concediu_este_hr(uuid)=a5353227ea48174a643ef0ec9ab356fc')) x(f) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(split_part(v, '=', 1)) AND p.prosecdef
                     AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']
                     AND md5(replace(p.prosrc, chr(13), '')) = split_part(v, '=', 2)) THEN
      RAISE EXCEPTION '20270305a: % lipseste sau nu e cea revizuita (md5 %) - nimic schimbat', split_part(v, '=', 1),
        coalesce((SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure(split_part(v, '=', 1))), 'lipsa');
    END IF;
  END LOOP;
  -- poarta E1 (neatinsa de F1): amprenta din productie (aceeasi expresie ca portile Izometrie, 20261230a pasul 6)
  IF (SELECT md5(p.prosrc || '|' || coalesce(p.proconfig::text, '') || '|' || pg_get_userbyid(p.proowner)
                 || '|' || coalesce(p.proacl::text, '') || '|' || p.prosecdef::text)
        FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa()')) IS DISTINCT FROM '38488af5684b583108b6ca7fc00fcb36' THEN
    RAISE EXCEPTION '20270305a: poarta E1 fn_portal_porti_lipsa() nu e cea revizuita - nimic schimbat';
  END IF;
  IF md5(pg_get_viewdef('public.v_hr_sold_co'::regclass, true)) IS DISTINCT FROM '5730944cec182a025f2f0d26a67e162d' THEN
    RAISE EXCEPTION '20270305a: v_hr_sold_co nu e cea revizuita (md5 %)', md5(pg_get_viewdef('public.v_hr_sold_co'::regclass, true));
  END IF;
END $stare$;

-- L14: lock-ul INAINTEA verificarilor pe politici / drepturi / trigger-e / date ale tabelului modificat
LOCK TABLE public.hr_cereri_concediu, public.hr_cereri_concediu_jurnal IN ACCESS EXCLUSIVE MODE;

DO $pre$
DECLARE v_porti text[];
BEGIN
  -- securizarea (20270304a) e aplicata: o singura politica, SELECT pentru HR; nicio scriere directa pentru authenticated / anon
  IF (SELECT string_agg(po.polname || ':' || po.polcmd::text || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '') || ':'
                        || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), ''), ',' ORDER BY po.polname)
        FROM pg_policy po WHERE po.polrelid = 'public.hr_cereri_concediu'::regclass)
     IS DISTINCT FROM 'hr_cereri_sel_hr:r:( SELECT fn_concediu_este_hr() AS fn_concediu_este_hr):' THEN
    RAISE EXCEPTION '20270305a: politicile hr_cereri_concediu nu sunt cele ale securizarii (20270304a aplicata?) - nimic schimbat';
  END IF;
  IF has_table_privilege('authenticated', 'public.hr_cereri_concediu', 'INSERT') OR has_table_privilege('authenticated', 'public.hr_cereri_concediu', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.hr_cereri_concediu', 'DELETE') OR has_table_privilege('authenticated', 'public.hr_cereri_concediu', 'TRUNCATE')
     OR has_table_privilege('anon', 'public.hr_cereri_concediu', 'SELECT') OR has_table_privilege('anon', 'public.hr_cereri_concediu', 'INSERT')
     OR has_table_privilege('anon', 'public.hr_cereri_concediu', 'UPDATE') OR has_table_privilege('anon', 'public.hr_cereri_concediu', 'DELETE')
     OR has_table_privilege('teren', 'public.hr_cereri_concediu', 'SELECT') THEN
    RAISE EXCEPTION '20270305a: drepturi de scriere directa pe hr_cereri_concediu (securizarea lipseste) - nimic schimbat';
  END IF;
  IF (SELECT c.relrowsecurity AND NOT c.relforcerowsecurity FROM pg_class c WHERE c.oid = 'public.hr_cereri_concediu'::regclass) IS NOT TRUE THEN
    RAISE EXCEPTION '20270305a: hr_cereri_concediu trebuie sa aiba RLS activ fara FORCE';
  END IF;
  -- trigger-ele: exact cel revizuit (doar updated_at)
  IF (SELECT string_agg(t.tgname || ':' || t.tgtype || ':' || t.tgfoid::regproc::text, ',' ORDER BY t.tgname) FROM pg_trigger t
       WHERE t.tgrelid = 'public.hr_cereri_concediu'::regclass AND NOT t.tgisinternal)
     IS DISTINCT FROM 'trg_hr_cereri_touch:19:fn_hr_cereri_touch'
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = 'public.fn_hr_cereri_touch()'::regprocedure)
        IS DISTINCT FROM 'a27bb088c067b7b77a9f0707b0048e40' THEN
    RAISE EXCEPTION '20270305a: trigger-ele hr_cereri_concediu nu sunt cele revizuite - nimic schimbat';
  END IF;
  -- CHECK-urile: exact cele din dump (sursa e redefinita mai jos, cu 'portal')
  IF (SELECT string_agg(k.conname || '=' || pg_get_constraintdef(k.oid), ' | ' ORDER BY k.conname) FROM pg_constraint k
       WHERE k.conrelid = 'public.hr_cereri_concediu'::regclass AND k.contype IN ('c', 'u', 'x'))
     IS DISTINCT FROM 'hr_cereri_concediu_check=CHECK ((data_sfarsit >= data_start))'
       || ' | hr_cereri_concediu_status_check=CHECK ((status = ANY (ARRAY[''depusa''::text, ''aprobata_mp''::text, ''aprobata''::text, ''respinsa''::text, ''anulata''::text])))'
       || ' | hr_cereri_concediu_sursa_check=CHECK ((sursa = ANY (ARRAY[''mobil''::text, ''erp''::text, ''reconciliere''::text, ''import_scanat''::text])))' THEN
    RAISE EXCEPTION '20270305a: constrangerile hr_cereri_concediu nu sunt cele revizuite - nimic schimbat';
  END IF;
  -- starea portii E1 INAINTE: dupa migrare poarta F1 trebuie sa fie identica (nicio abatere noua adusa de F1)
  v_porti := public.fn_portal_porti_lipsa();
  PERFORM set_config('gazpet.f1a_porti_inainte', coalesce(array_to_string(v_porti, chr(30)), 'NULL'), true);
  -- jurnalul securizarii: constrangerea ck_hccj_actiune exact cea din 20270304a (citita pe productie 19.12.2026); F1 o extinde mai jos
  IF (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.hr_cereri_concediu_jurnal'::regclass AND c.conname = 'ck_hccj_actiune')
     IS DISTINCT FROM 'CHECK ((actiune = ANY (ARRAY[''creeaza''::text, ''semneaza_mp''::text, ''semneaza_hr''::text, ''respinge''::text, ''actualizeaza_perioada''::text, ''seteaza_pdf_path''::text, ''seteaza_scan_path''::text, ''sterge''::text, ''sterge_import_esuat''::text])))' THEN
    RAISE EXCEPTION '20270305a: constrangerea ck_hccj_actiune a jurnalului nu e cea a securizarii - nimic schimbat';
  END IF;
END $pre$;

-- --- 1. hr_cereri_concediu: versiune, rutare, provenienta portalului ------------------------------------------------------------
ALTER TABLE public.hr_cereri_concediu
  ADD COLUMN versiune integer NOT NULL DEFAULT 1,
  ADD COLUMN motiv_rutare text,
  ADD COLUMN motiv_pas_mp text,
  ADD COLUMN portal_cheie uuid,
  ADD COLUMN portal_hash text;
ALTER TABLE public.hr_cereri_concediu DROP CONSTRAINT hr_cereri_concediu_sursa_check;
ALTER TABLE public.hr_cereri_concediu
  ADD CONSTRAINT hr_cereri_concediu_sursa_check
    CHECK ((sursa = ANY (ARRAY['mobil'::text, 'erp'::text, 'reconciliere'::text, 'import_scanat'::text, 'portal'::text]))),
  ADD CONSTRAINT hr_cereri_concediu_versiune_ck CHECK (versiune >= 1),
  ADD CONSTRAINT hr_cereri_concediu_motiv_rutare_ck CHECK (motiv_rutare IS NULL OR motiv_rutare = ANY (ARRAY['mp_din_pontaj', 'mp_ultimul_pontaj',
    'hr_fara_mp', 'hr_fara_pontaj', 'hr_ambiguu', 'hr_mp_indisponibil', 'hr_reasignat'])),
  ADD CONSTRAINT hr_cereri_concediu_motiv_pas_mp_ck CHECK (motiv_pas_mp IS NULL
    OR (char_length(motiv_pas_mp) BETWEEN 1 AND 500 AND motiv_pas_mp ~ '[^[:space:]]')),
  -- provenienta: sursa 'portal' <=> cheie + hash; o cerere din portal are mereu motivul rutarii; in afara portalului motivul
  -- apare doar dupa o reasignare HR
  ADD CONSTRAINT hr_cereri_concediu_portal_ck CHECK (
    (sursa = 'portal') = (portal_cheie IS NOT NULL)
    AND (portal_cheie IS NULL) = (portal_hash IS NULL)
    AND (portal_hash IS NULL OR portal_hash ~ '^[0-9a-f]{64}$')
    AND (sursa <> 'portal' OR motiv_rutare IS NOT NULL)
    AND (sursa = 'portal' OR motiv_rutare IS NULL OR motiv_rutare = 'hr_reasignat')),
  ADD CONSTRAINT hr_cereri_concediu_portal_cheie_key UNIQUE (portal_cheie);
CREATE INDEX hr_cereri_concediu_aprobator_idx ON public.hr_cereri_concediu (aprobator_id) WHERE aprobator_id IS NOT NULL;
-- jurnalul cererilor (20270304a): RPC-urile F1 scriu actiuni cu prefixul f1_ (f1_portal_depune, f1_mp_<decizie>, f1_hr_<pas>, ...); cele 9 actiuni
-- ale securizarii raman neschimbate, iar orice alta valoare ramane refuzata (prefix f1_ + litere mici / liniuta joasa, cel mult 40)
ALTER TABLE public.hr_cereri_concediu_jurnal DROP CONSTRAINT ck_hccj_actiune;
ALTER TABLE public.hr_cereri_concediu_jurnal ADD CONSTRAINT ck_hccj_actiune CHECK (
  actiune = ANY (ARRAY['creeaza', 'semneaza_mp', 'semneaza_hr', 'respinge', 'actualizeaza_perioada', 'seteaza_pdf_path', 'seteaza_scan_path',
                       'sterge', 'sterge_import_esuat']) OR actiune ~ '^f1_[a-z_]{1,40}$');

-- --- 2. Predicatele comune (L19) --------------------------------------------------------------------------------------------------
-- Profilul ERP care poate fi aprobator (MP) / destinatar (sef de santier): legat de o fisa, UNIC pe fisa, nu e cont teren,
-- identitate nerevocata, fisa eligibila (activa, fara incetare), diferit de solicitant. p_solicitant NULL = fara comparatie.
CREATE FUNCTION public.fn_concediu_aprobator_valid(p_uid uuid, p_solicitant integer) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT p_uid IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE p.id = p_uid AND p.employee_id IS NOT NULL
       AND (p_solicitant IS NULL OR p.employee_id <> p_solicitant)
       AND p.role IS DISTINCT FROM 'teren'
       AND NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = p.id)
       AND (SELECT count(*) FROM public.profiles q WHERE q.employee_id = p.employee_id) = 1
       AND public.fn_identitate_revocata(p.id) IS NOT TRUE
       AND public.fn_portal_angajat_eligibil(p.employee_id::integer) IS TRUE);
$fn$;

-- Orele unui rand de pontaj (spec 4.1): check_out - check_in, minus 1 h daca lunch_break; NULL / invalid (iesire <= intrare,
-- peste 24 h) / negativ = 0. Fara citire de tabele.
CREATE FUNCTION public.fn_portal_ore_pontaj(p_in timestamptz, p_out timestamptz, p_pauza boolean) RETURNS numeric
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT CASE WHEN p_in IS NULL OR p_out IS NULL OR p_out <= p_in OR p_out - p_in > interval '24 hours' THEN 0::numeric
    ELSE greatest(0::numeric, extract(epoch FROM (p_out - p_in)) / 3600 - CASE WHEN p_pauza IS TRUE THEN 1 ELSE 0 END) END;
$fn$;

-- Rutarea (spec 4.1 + 4.2, o singura definitie pentru MP si pentru seful de santier):
--   fereastra = [p_zi - 13, p_zi] (14 zile calendaristice incluzand ziua), rand valid = site_id nenul; ziua cea mai recenta cu rand
--   valid; in zi, randurile cu cele mai multe ore (egalitate = toate). Fiecare rand egal primeste un rezultat: P:<profil> (MP / sef unic
--   si eligibil) | FARA (santier fara proiect, proiect inactiv sau fara rol) | INDISPONIBIL (profil lipsa / multiplu / teren / revocat /
--   fisa neeligibila / chiar solicitantul). Toate identice = acel rezultat; altfel 'ambiguu'.
--   motiv: din_pontaj (ziua aleasa = p_zi) | ultimul_pontaj | fara_rol | indisponibil | ambiguu | fara_pontaj.
-- Ordinea lock-urilor (L06): apelantul tine advisory persoana + employees solicitant; aici sites -> executie_proiecte ->
--   employees (rol) -> profiles, fiecare FOR SHARE ORDER BY id. Valorile citite dupa lock sunt cele tinute pana la COMMIT.
-- Fara EXCEPTION: o eroare tehnica se propaga (depunerea esueaza, fara rutare de rezerva).
CREATE FUNCTION public.fn_portal_ruta(p_employee_id integer, p_zi date, p_rol text)
RETURNS TABLE(profil uuid, rol_employee_id integer, motiv text, zi_aleasa date)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_zi date; v_sites integer[]; v_pr bigint[]; v_emps integer[]; r record;
  v_rez text[] := '{}'; v_n integer; v_p uuid; v_unic text; v_e integer;
BEGIN
  IF p_employee_id IS NULL OR p_zi IS NULL OR p_rol IS NULL OR p_rol NOT IN ('mp', 'sef') THEN
    RAISE EXCEPTION 'PORTAL_RUTA_ARGUMENTE' USING ERRCODE = 'PT400';
  END IF;
  SELECT max(pr.date) INTO v_zi FROM public.pontaj_records pr
   WHERE pr.employee_id = p_employee_id AND pr.site_id IS NOT NULL AND pr.date BETWEEN p_zi - 13 AND p_zi;
  IF v_zi IS NULL THEN
    RETURN QUERY SELECT NULL::uuid, NULL::integer, 'fara_pontaj'::text, NULL::date;
    RETURN;
  END IF;
  WITH o AS (SELECT pr.site_id, public.fn_portal_ore_pontaj(pr.check_in, pr.check_out, pr.lunch_break) AS ore
               FROM public.pontaj_records pr
              WHERE pr.employee_id = p_employee_id AND pr.date = v_zi AND pr.site_id IS NOT NULL)
  SELECT array_agg(DISTINCT o.site_id ORDER BY o.site_id) INTO v_sites FROM o WHERE o.ore = (SELECT max(o2.ore) FROM o o2);
  -- lock-urile, in ordinea comuna
  PERFORM 1 FROM public.sites s WHERE s.id = ANY (v_sites) ORDER BY s.id FOR SHARE;
  SELECT array_agg(DISTINCT s.proiect_id ORDER BY s.proiect_id) INTO v_pr
    FROM public.sites s WHERE s.id = ANY (v_sites) AND s.proiect_id IS NOT NULL;
  PERFORM 1 FROM public.executie_proiecte ep WHERE ep.id = ANY (coalesce(v_pr, '{}'::bigint[])) ORDER BY ep.id FOR SHARE;
  SELECT array_agg(DISTINCT x.e ORDER BY x.e) INTO v_emps
    FROM (SELECT CASE WHEN p_rol = 'mp' THEN ep.mp_employee_id ELSE ep.sef_santier_employee_id END AS e
            FROM public.executie_proiecte ep WHERE ep.id = ANY (coalesce(v_pr, '{}'::bigint[])) AND ep.activ IS TRUE) x
   WHERE x.e IS NOT NULL;
  PERFORM 1 FROM public.employees e WHERE e.id = ANY (coalesce(v_emps, '{}'::integer[])) ORDER BY e.id FOR SHARE;
  PERFORM 1 FROM public.profiles pf WHERE pf.employee_id = ANY (coalesce(v_emps, '{}'::integer[])::bigint[]) ORDER BY pf.id FOR SHARE;
  -- clasificarea fiecarui santier egal (randurile aceluiasi santier dau acelasi rezultat)
  FOR r IN SELECT u.sid, s.id AS site_gasit, s.proiect_id, ep.id AS proiect_gasit, ep.activ,
                  CASE WHEN p_rol = 'mp' THEN ep.mp_employee_id ELSE ep.sef_santier_employee_id END AS e
             FROM unnest(v_sites) AS u(sid)
             LEFT JOIN public.sites s ON s.id = u.sid
             LEFT JOIN public.executie_proiecte ep ON ep.id = s.proiect_id
            ORDER BY u.sid LOOP
    IF r.site_gasit IS NULL OR r.proiect_id IS NULL OR r.proiect_gasit IS NULL OR r.activ IS NOT TRUE OR r.e IS NULL THEN
      v_rez := array_append(v_rez, 'FARA');
    ELSE
      SELECT count(*), (array_agg(pf.id))[1] INTO v_n, v_p FROM public.profiles pf WHERE pf.employee_id = r.e;
      IF v_n = 1 AND public.fn_concediu_aprobator_valid(v_p, p_employee_id) IS TRUE THEN
        v_rez := array_append(v_rez, 'P:' || v_p::text);
      ELSE
        v_rez := array_append(v_rez, 'INDISPONIBIL');
      END IF;
    END IF;
  END LOOP;
  SELECT CASE WHEN count(DISTINCT x) = 1 THEN min(x) END INTO v_unic FROM unnest(v_rez) AS t(x);
  IF v_unic IS NULL THEN
    RETURN QUERY SELECT NULL::uuid, NULL::integer, 'ambiguu'::text, v_zi;
  ELSIF v_unic = 'FARA' THEN
    RETURN QUERY SELECT NULL::uuid, NULL::integer, 'fara_rol'::text, v_zi;
  ELSIF v_unic = 'INDISPONIBIL' THEN
    RETURN QUERY SELECT NULL::uuid, NULL::integer, 'indisponibil'::text, v_zi;
  ELSE
    v_p := substr(v_unic, 3)::uuid;
    SELECT pf.employee_id::integer INTO v_e FROM public.profiles pf WHERE pf.id = v_p;
    RETURN QUERY SELECT v_p, v_e, CASE WHEN v_zi = p_zi THEN 'din_pontaj' ELSE 'ultimul_pontaj' END, v_zi;
  END IF;
END $fn$;

-- Identitatea portalului (L08): auth.uid() -> contul teren activ si eligibil (fn_teren_eligibil, la FIECARE apel) -> fisa.
-- Punctul unic in care F1c adauga poarta de sesiune (spec 2.5). Refuz generic 42501.
CREATE FUNCTION public.fn_portal_angajat_curent() RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_emp integer;
BEGIN
  IF v_uid IS NULL OR public.fn_teren_eligibil(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  SELECT ct.employee_id INTO v_emp FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.stare = 'activ';
  IF v_emp IS NULL THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  RETURN v_emp;
END $fn$;

-- Soldul (o definitie, folosita de fn_portal_concediu_sold si de depunere): drept anual si zile CO luate DIN v_hr_sold_co
-- (agregatul permis, D12); in curs = cererile proprii depusa / aprobata_mp ale aceluiasi an; ramas = drept - luate - in curs.
-- Anul = anul folosit de v_hr_sold_co (CURRENT_DATE al serverului), ca cele doua cifre sa fie din acelasi an.
CREATE FUNCTION public.fn_portal_concediu_sold_calc(p_employee_id integer)
RETURNS TABLE(an integer, drept_zile integer, zile_luate integer, zile_in_curs integer, zile_ramase integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_an integer := extract(year FROM CURRENT_DATE)::integer; v_drept integer; v_luate integer; v_curs integer;
BEGIN
  SELECT s.drept_zile, s.consumate_pontaj INTO v_drept, v_luate FROM public.v_hr_sold_co s WHERE s.employee_id = p_employee_id;
  IF v_drept IS NULL OR v_luate IS NULL THEN
    RAISE EXCEPTION 'PORTAL_SOLD_INDISPONIBIL' USING ERRCODE = 'PT404';
  END IF;
  SELECT coalesce(sum(c.nr_zile_lucratoare), 0)::integer INTO v_curs FROM public.hr_cereri_concediu c
   WHERE c.employee_id = p_employee_id AND c.an = v_an AND c.status IN ('depusa', 'aprobata_mp');
  RETURN QUERY SELECT v_an, v_drept, v_luate, v_curs, v_drept - v_luate - v_curs;
END $fn$;

-- Cui ajunge cererea (o definitie pentru lista si pentru raspunsul depunerii): manager de proiect (cu numele) cat e depusa pe un MP;
-- HR cat e depusa fara MP sau aprobata de MP; nimic in starile finale.
CREATE FUNCTION public.fn_portal_concediu_destinatar(p_status text, p_sursa text, p_aprobator uuid)
RETURNS TABLE(rol text, nume text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT CASE WHEN p_status = 'depusa' AND p_aprobator IS NOT NULL AND p_sursa = 'portal' THEN 'manager_proiect'
              WHEN p_status IN ('depusa', 'aprobata_mp') THEN 'hr' END,
         CASE WHEN p_status = 'depusa' AND p_aprobator IS NOT NULL AND p_sursa = 'portal'
              THEN (SELECT pf.name FROM public.profiles pf WHERE pf.id = p_aprobator) END;
$fn$;

-- Suprapunerea (o definitie: triggerul de stare si depunerea din portal): alta cerere activa a aceluiasi angajat care se intersecteaza cu
-- [p_start, p_sfarsit]. Cererile generate de sistem (sursa 'reconciliere') nu blocheaza: consolidarea le anuleaza cand o cerere reala
-- acopera perioada. Apelantul tine lock-ul persoanei.
CREATE FUNCTION public.fn_concediu_suprapunere(p_employee_id integer, p_start date, p_sfarsit date, p_exclus bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.hr_cereri_concediu c
                  WHERE c.employee_id = p_employee_id AND c.id IS DISTINCT FROM p_exclus
                    AND c.status NOT IN ('respinsa', 'anulata') AND c.sursa <> 'reconciliere'
                    AND c.data_start <= p_sfarsit AND c.data_sfarsit >= p_start);
$fn$;

-- --- 3. Masina de stari pe hr_cereri_concediu (L07: in BD, pe toate caile) ---------------------------------------------------------
-- Cai de SISTEM = fara JWT (auth.uid() NULL) SI rolul sesiunii de sistem (fara SET ROLE: cron-urile / migrarile ca postgres; sau
--   service_role: edge-ul concediu-mobil). Pastreaza comportamentul de azi (doar versiunea si imuabilele). Fara JWT cu alt rol (anon /
--   authenticated / teren printr-o functie DEFINER veche) = refuz.
-- INSERT: versiunea porneste de la 1; motiv_pas_mp nu se pune la creare. Cu JWT: nimeni nu creeaza o cerere pentru sine in afara
--   portalului (sursa 'portal') si a consolidarii automate (sursa 'reconciliere'); suprapunerea verificata (mai jos).
-- UPDATE: versiune := OLD.versiune + 1 la ORICE UPDATE, indiferent de ce trimite clientul. Imuabile pentru toti: employee_id, sursa,
--   created_at, portal_cheie, portal_hash. Cu JWT, actorul se deduce din auth.uid():
--   * HR, consolidarea automata (fn_concediu_autogen din ecranul HR): o cerere 'reconciliere' depusa -> anulata, doar status + observatii;
--   * solicitantul (profilul sau contul teren al fisei cererii): doar depusa -> anulata, doar status;
--   * HR (fn_concediu_este_hr), nu pe propria cerere: depusa -> aprobata_mp (semnat_mp_de = el; pe o cerere din portal pe care nu e
--     aprobatorul: motiv_pas_mp obligatoriu) / respinsa; aprobata_mp -> aprobata (semnat_hr_de = el) / respinsa; fara schimbare de stare:
--     fisiere / observatii; perioada doar in depusa / aprobata_mp (paritate cu securizarea); aprobator_id doar ca reasignare
--     (depusa / aprobata_mp, motiv_rutare = 'hr_reasignat', aprobator nou NULL = HR sau valid). HR are prioritate fata de ramura MP
--     (un om HR care e si aprobatorul cererii foloseste calea HR, cu motivul ei);
--   * MP = auth.uid() = aprobator_id inghetat + fn_concediu_aprobator_valid: depusa -> aprobata_mp (semnat_mp_de = el) / respinsa (cu motiv);
--     modifica doar status, semnat_mp_de / _la, motiv_respingere;
--   * oricine altcineva / orice alta tranzitie = refuz.
-- Suprapunerea (spec 4.1, creare HR si portal): cu JWT, la INSERT sau la schimbarea perioadei unei cereri active (sursa <> 'reconciliere'):
--   lock-ul persoanei (advisory 'portal.persoana:<angajat>', acelasi ca al portalului; reintrant), apoi fn_concediu_suprapunere = refuz PT409.
CREATE FUNCTION public.fn_hr_cereri_stare() RETURNS trigger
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
    -- autorizarea crearii, DUPA toate asteptarile: portal = contul teren activ si eligibil al fisei; altfel (creare HR, consolidarea pornita
    -- din ecranul HR) = HR
    IF NEW.sursa = 'portal' THEN
      IF NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.employee_id = NEW.employee_id AND ct.stare = 'activ')
         OR public.fn_teren_eligibil(v_uid) IS NOT TRUE THEN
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
      -- anularea proprie = DOAR contul teren ACTIV si eligibil al fisei, verificat dupa toate asteptarile (v_self ramane detectarea
      -- identitatii proprii, folosita si la interdictia auto-aprobarii)
      IF NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.employee_id = OLD.employee_id AND ct.stare = 'activ')
         OR public.fn_teren_eligibil(v_uid) IS NOT TRUE THEN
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
CREATE TRIGGER trg_hr_cereri_stare BEFORE INSERT OR UPDATE ON public.hr_cereri_concediu
  FOR EACH ROW EXECUTE FUNCTION public.fn_hr_cereri_stare();

-- --- 4. Observatii ----------------------------------------------------------------------------------------------------------------
-- Cine primeste notificarea unei observatii (configurare de owner, DML separat cu "da"): 'preia' (HR) si 'copie'. Fara niciun
-- 'preia' -> notificarea merge la toti ownerii (nu se pierde). Seful de santier se adauga din rutare.
CREATE TABLE public.portal_destinatari (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id),
  rol text NOT NULL CHECK (rol IN ('preia', 'copie')),
  adaugat_la timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.portal_destinatari ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.portal_destinatari FROM PUBLIC, anon, authenticated, service_role, teren;

CREATE TABLE public.portal_observatii (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  employee_id integer NOT NULL REFERENCES public.employees(id),
  data date NOT NULL,
  tip text NOT NULL CHECK (tip IN ('pontaj_gresit', 'zi_nepontata', 'diurna_lipsa', 'santier_gresit', 'alta')),
  mesaj text NOT NULL CHECK (char_length(mesaj) BETWEEN 1 AND 500 AND mesaj ~ '[^[:space:]]'),
  poza_path text,
  stare text NOT NULL DEFAULT 'trimisa' CHECK (stare IN ('trimisa', 'preluata', 'rezolvata', 'respinsa')),
  raspuns_hr text CHECK (raspuns_hr IS NULL OR (char_length(raspuns_hr) BETWEEN 1 AND 1000 AND raspuns_hr ~ '[^[:space:]]')),
  preluat_de uuid REFERENCES public.profiles(id),
  preluat_la timestamptz,
  rezolvat_de uuid REFERENCES public.profiles(id),
  rezolvat_la timestamptz,
  sef_santier_employee_id integer,
  sef_santier_profile_id uuid REFERENCES public.profiles(id),
  motiv_copie text NOT NULL CHECK (motiv_copie IN ('copie_sef', 'copie_fara_sef')),
  ruta_detaliu text NOT NULL CHECK (ruta_detaliu IN ('din_pontaj', 'ultimul_pontaj', 'fara_rol', 'fara_pontaj', 'ambiguu', 'indisponibil')),
  cheie_client uuid NOT NULL,
  continut_sha256 text NOT NULL CHECK (continut_sha256 ~ '^[0-9a-f]{64}$'),
  zi_depunere date NOT NULL,
  versiune integer NOT NULL DEFAULT 1 CHECK (versiune >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT portal_observatii_cheie_key UNIQUE (cheie_client),
  -- calea pozei = dosarul angajatului observatiei (regex construit doar din cifrele employee_id)
  CONSTRAINT portal_observatii_poza_ck CHECK (poza_path IS NULL
    OR poza_path ~ ('^observatii/' || employee_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]jpg$')),
  CONSTRAINT portal_observatii_sef_ck CHECK ((motiv_copie = 'copie_sef') = (sef_santier_profile_id IS NOT NULL)
    AND (sef_santier_profile_id IS NULL) = (sef_santier_employee_id IS NULL)),
  CONSTRAINT portal_observatii_stare_ck CHECK (
    (stare = 'trimisa' AND preluat_de IS NULL AND rezolvat_de IS NULL AND raspuns_hr IS NULL)
    OR (stare = 'preluata' AND preluat_de IS NOT NULL AND preluat_la IS NOT NULL AND rezolvat_de IS NULL AND raspuns_hr IS NULL)
    OR (stare IN ('rezolvata', 'respinsa') AND rezolvat_de IS NOT NULL AND rezolvat_la IS NOT NULL AND raspuns_hr IS NOT NULL))
);
CREATE INDEX portal_observatii_angajat_zi_idx ON public.portal_observatii (employee_id, zi_depunere);
CREATE INDEX portal_observatii_stare_idx ON public.portal_observatii (stare, created_at);
ALTER TABLE public.portal_observatii ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.portal_observatii FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT SELECT ON public.portal_observatii TO authenticated;
CREATE POLICY portal_observatii_sel_hr ON public.portal_observatii FOR SELECT TO authenticated USING (public.fn_concediu_este_hr());

CREATE TABLE public.portal_observatii_jurnal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  observatie_id bigint NOT NULL,
  actiune text NOT NULL CHECK (actiune IN ('depune', 'preia', 'raspunde')),
  facut_de uuid,
  vechi jsonb,
  nou jsonb,
  creat_la timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.portal_observatii_jurnal ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.portal_observatii_jurnal FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT SELECT ON public.portal_observatii_jurnal TO authenticated;
CREATE POLICY portal_observatii_jurnal_sel_hr ON public.portal_observatii_jurnal FOR SELECT TO authenticated USING (public.fn_concediu_este_hr());
CREATE FUNCTION public.fn_portal_obs_jurnal_imuabil() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  RAISE EXCEPTION 'PORTAL_JURNAL_APPEND_ONLY' USING ERRCODE = '42501';
END $fn$;
CREATE TRIGGER portal_observatii_jurnal_imuabil BEFORE UPDATE OR DELETE ON public.portal_observatii_jurnal
  FOR EACH ROW EXECUTE FUNCTION public.fn_portal_obs_jurnal_imuabil();
CREATE TRIGGER portal_observatii_jurnal_imuabil_trunc BEFORE TRUNCATE ON public.portal_observatii_jurnal
  FOR EACH STATEMENT EXECUTE FUNCTION public.fn_portal_obs_jurnal_imuabil();

-- Garda observatiei (L07): INSERT = stare initiala; UPDATE = versiune + 1, continutul angajatului si rutarea imuabile,
-- tranzitiile: trimisa -> preluata; trimisa / preluata -> rezolvata / respinsa (stare finala, fara iesire). Autorizarea UPDATE-ului e
-- impusa AICI, la momentul scrierii (dupa orice asteptare): cu JWT doar HR (fn_concediu_este_hr), nu pe observatia propriei fise, iar
-- preluat_de / rezolvat_de = actorul; fara JWT doar rolurile de sistem (ca la cereri).
CREATE FUNCTION public.fn_portal_observatii_garda() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE c_lib CONSTANT text[] := ARRAY['stare', 'raspuns_hr', 'preluat_de', 'preluat_la', 'rezolvat_de', 'rezolvat_la', 'versiune'];
  v_uid uuid := auth.uid(); v_rol text := coalesce(nullif(current_setting('role', true), ''), 'none');
BEGIN
  IF v_uid IS NULL AND v_rol NOT IN ('none', 'service_role') THEN
    RAISE EXCEPTION 'PORTAL_OBS_CALE_NEAUTORIZATA' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.versiune := 1;
    IF NEW.stare IS DISTINCT FROM 'trimisa' THEN
      RAISE EXCEPTION 'PORTAL_OBS_STARE' USING ERRCODE = 'PT400';
    END IF;
    RETURN NEW;
  END IF;
  IF v_uid IS NOT NULL THEN
    -- L01: profilurile referite (preluat_de / rezolvat_de) luate FOR KEY SHARE INAINTEA autorizarii: verificarea FK de la finalul
    -- instructiunii nu mai poate astepta dupa ea
    PERFORM 1 FROM public.profiles pf WHERE pf.id IN (NEW.preluat_de, NEW.rezolvat_de) ORDER BY pf.id FOR KEY SHARE;
    IF public.fn_concediu_este_hr(v_uid) IS NOT TRUE
       OR EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND pf.employee_id = OLD.employee_id) THEN
      RAISE EXCEPTION 'PORTAL_OBS_ACCES_REFUZAT' USING ERRCODE = '42501';
    END IF;
    IF (NEW.preluat_de IS DISTINCT FROM OLD.preluat_de AND NEW.preluat_de IS DISTINCT FROM v_uid)
       OR (NEW.rezolvat_de IS DISTINCT FROM OLD.rezolvat_de AND NEW.rezolvat_de IS DISTINCT FROM v_uid) THEN
      RAISE EXCEPTION 'PORTAL_OBS_SEMNATURA' USING ERRCODE = 'PT400';
    END IF;
  END IF;
  NEW.versiune := OLD.versiune + 1;
  IF (to_jsonb(NEW) - c_lib) IS DISTINCT FROM (to_jsonb(OLD) - c_lib) THEN
    RAISE EXCEPTION 'PORTAL_OBS_IMUABIL' USING ERRCODE = 'PT409';
  END IF;
  IF NOT ((OLD.stare = 'trimisa' AND NEW.stare = 'preluata')
       OR (OLD.stare IN ('trimisa', 'preluata') AND NEW.stare IN ('rezolvata', 'respinsa'))) THEN
    RAISE EXCEPTION 'PORTAL_OBS_TRANZITIE' USING ERRCODE = 'PT409';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER trg_portal_observatii_garda BEFORE INSERT OR UPDATE ON public.portal_observatii
  FOR EACH ROW EXECUTE FUNCTION public.fn_portal_observatii_garda();

-- --- 5. RPC-uri teren (angajatul) ----------------------------------------------------------------------------------------------
CREATE FUNCTION public.fn_portal_concediu_sold()
RETURNS TABLE(an integer, drept_zile integer, zile_luate integer, zile_in_curs integer, zile_ramase integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_emp integer := public.fn_portal_angajat_curent();
BEGIN
  RETURN QUERY SELECT s.an, s.drept_zile, s.zile_luate, s.zile_in_curs, s.zile_ramase FROM public.fn_portal_concediu_sold_calc(v_emp) s;
END $fn$;

-- Listele (L23): pagini keyset pe id descrescator (p_dupa_id = ultimul id primit; NULL = prima pagina), 1..200 randuri pe pagina;
-- clientul cere pana la pagina incompleta. Limita in afara intervalului = refuz (nu se taie tacit).
CREATE FUNCTION public.fn_portal_concediu_lista(p_dupa_id bigint DEFAULT NULL, p_limita integer DEFAULT 100)
RETURNS TABLE(id bigint, an integer, data_start date, data_sfarsit date, nr_zile_lucratoare integer, stare text, versiune integer,
              depusa_la timestamptz, destinatar_rol text, destinatar_nume text, motiv_respingere text, se_poate_anula boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_emp integer := public.fn_portal_angajat_curent();
BEGIN
  IF p_limita IS NULL OR p_limita NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'PORTAL_LIMITA' USING ERRCODE = 'PT400';
  END IF;
  RETURN QUERY
    SELECT c.id, c.an, c.data_start, c.data_sfarsit, c.nr_zile_lucratoare, c.status, c.versiune, c.created_at,
           d.rol, d.nume, c.motiv_respingere, c.status = 'depusa'
      FROM public.hr_cereri_concediu c
      CROSS JOIN LATERAL public.fn_portal_concediu_destinatar(c.status, c.sursa, c.aprobator_id) d
     WHERE c.employee_id = v_emp AND (p_dupa_id IS NULL OR c.id < p_dupa_id)
     ORDER BY c.id DESC
     LIMIT p_limita;
END $fn$;

-- Depunerea. Idempotenta (L04): cheia de client (uuid per intentie) + hash-ul continutului; aceeasi cheie + acelasi continut = cererea
-- existenta (deja = true), alt continut / alt angajat = PT409. an = anul lui data_start; peste ani / suprapunere = refuz.
-- Ordinea lock-urilor: vezi antetul (advisory persoana -> employees -> rutare -> INSERT -> jurnal).
CREATE FUNCTION public.fn_portal_concediu_depune(p_cheie uuid, p_data_start date, p_data_sfarsit date) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_emp integer := public.fn_portal_angajat_curent(); v_uid uuid := auth.uid();
  v_hash text; v_c public.hr_cereri_concediu%ROWTYPE; v_zile integer; v_azi date; v_ruta record; v_motiv text;
  v_id bigint; v_sold record; v_deja boolean := false; v_dest record;
BEGIN
  IF p_cheie IS NULL OR p_data_start IS NULL OR p_data_sfarsit IS NULL THEN
    RAISE EXCEPTION 'PORTAL_CONCEDIU_DATE_LIPSA' USING ERRCODE = 'PT400';
  END IF;
  v_hash := encode(sha256(convert_to(concat_ws('|', 'concediu', v_emp::text, p_data_start::text, p_data_sfarsit::text), 'UTF8')), 'hex');
  PERFORM pg_advisory_xact_lock(hashtextextended('portal.persoana:' || v_emp::text, 0));
  PERFORM 1 FROM public.employees e WHERE e.id = v_emp FOR SHARE;
  -- L01: contul teren si fisa reverificate DUPA lock-uri (o revocare / incetare comisa in timpul asteptarii = refuz)
  IF public.fn_portal_angajat_eligibil(v_emp) IS NOT TRUE OR public.fn_portal_angajat_curent() IS DISTINCT FROM v_emp THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_c FROM public.hr_cereri_concediu c WHERE c.portal_cheie = p_cheie;
  IF FOUND THEN
    IF v_c.employee_id IS DISTINCT FROM v_emp OR v_c.portal_hash IS DISTINCT FROM v_hash THEN
      RAISE EXCEPTION 'PORTAL_CHEIE_FOLOSITA' USING ERRCODE = 'PT409';
    END IF;
    v_id := v_c.id; v_deja := true;
  ELSE
    IF p_data_sfarsit < p_data_start THEN
      RAISE EXCEPTION 'PORTAL_CONCEDIU_INTERVAL' USING ERRCODE = 'PT400';
    END IF;
    IF extract(year FROM p_data_start) <> extract(year FROM p_data_sfarsit) THEN
      RAISE EXCEPTION 'PORTAL_CONCEDIU_PESTE_ANI' USING ERRCODE = 'PT400';
    END IF;
    v_zile := public.fn_zile_lucratoare(p_data_start, p_data_sfarsit);
    IF v_zile IS NULL OR v_zile < 1 THEN
      RAISE EXCEPTION 'PORTAL_CONCEDIU_FARA_ZILE_LUCRATOARE' USING ERRCODE = 'PT400';
    END IF;
    IF public.fn_concediu_suprapunere(v_emp, p_data_start, p_data_sfarsit, NULL) THEN
      RAISE EXCEPTION 'PORTAL_CONCEDIU_SUPRAPUNERE' USING ERRCODE = 'PT409';
    END IF;
    v_azi := (now() AT TIME ZONE 'Europe/Bucharest')::date;
    SELECT * INTO v_ruta FROM public.fn_portal_ruta(v_emp, v_azi, 'mp');
    v_motiv := CASE v_ruta.motiv WHEN 'din_pontaj' THEN 'mp_din_pontaj' WHEN 'ultimul_pontaj' THEN 'mp_ultimul_pontaj'
                 WHEN 'fara_rol' THEN 'hr_fara_mp' WHEN 'fara_pontaj' THEN 'hr_fara_pontaj' WHEN 'ambiguu' THEN 'hr_ambiguu'
                 WHEN 'indisponibil' THEN 'hr_mp_indisponibil' END;
    IF v_motiv IS NULL OR (v_ruta.profil IS NULL) <> (v_motiv LIKE 'hr_%') THEN
      RAISE EXCEPTION 'PORTAL_RUTA_INVALIDA' USING ERRCODE = 'P0001';
    END IF;
    -- L01: identitatea si fisa reverificate DUPA ultima asteptare (lock-urile rutarii), imediat inaintea scrierii
    IF public.fn_portal_angajat_eligibil(v_emp) IS NOT TRUE OR public.fn_portal_angajat_curent() IS DISTINCT FROM v_emp THEN
      RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
    END IF;
    INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, aprobator_id, status, sursa,
                                           motiv_rutare, portal_cheie, portal_hash)
    VALUES (v_emp, extract(year FROM p_data_start)::integer, p_data_start, p_data_sfarsit, v_zile, v_ruta.profil, 'depusa', 'portal',
            v_motiv, p_cheie, v_hash)
    ON CONFLICT (portal_cheie) DO NOTHING
    RETURNING hr_cereri_concediu.id INTO v_id;
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'PORTAL_CHEIE_FOLOSITA' USING ERRCODE = 'PT409';
    END IF;
    INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_vechi, date_noi)
    VALUES (v_id, 'f1_portal_depune', v_uid, NULL,
            jsonb_build_object('data_start', p_data_start, 'data_sfarsit', p_data_sfarsit, 'nr_zile_lucratoare', v_zile,
                               'aprobator_id', v_ruta.profil, 'motiv_rutare', v_motiv, 'zi_rutare', v_azi, 'zi_pontaj', v_ruta.zi_aleasa));
  END IF;
  SELECT * INTO v_c FROM public.hr_cereri_concediu c WHERE c.id = v_id;
  SELECT * INTO v_dest FROM public.fn_portal_concediu_destinatar(v_c.status, v_c.sursa, v_c.aprobator_id);
  SELECT * INTO v_sold FROM public.fn_portal_concediu_sold_calc(v_emp);
  RETURN jsonb_build_object('id', v_c.id, 'stare', v_c.status, 'versiune', v_c.versiune, 'data_start', v_c.data_start,
    'data_sfarsit', v_c.data_sfarsit, 'nr_zile_lucratoare', v_c.nr_zile_lucratoare, 'destinatar_rol', v_dest.rol,
    'destinatar_nume', v_dest.nume, 'zile_ramase', v_sold.zile_ramase, 'depasire', v_sold.zile_ramase < 0, 'deja', v_deja);
END $fn$;

-- Anularea de catre angajat: doar propria cerere, doar 'depusa', CAS pe versiunea vazuta (0 randuri = conflict, ecranul se reincarca).
CREATE FUNCTION public.fn_portal_concediu_anuleaza(p_cerere bigint, p_versiune_asteptata integer) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_emp integer := public.fn_portal_angajat_curent(); v_uid uuid := auth.uid(); v_c public.hr_cereri_concediu%ROWTYPE; v_v integer;
BEGIN
  IF p_cerere IS NULL OR p_versiune_asteptata IS NULL THEN
    RAISE EXCEPTION 'PORTAL_CONCEDIU_DATE_LIPSA' USING ERRCODE = 'PT400';
  END IF;
  -- doar randul (fara lock-ul persoanei): aceeasi ordine ca deciziile / perioada (randul -> persoana, aceasta luata de trigger doar la
  -- schimbarea perioadei); anularea nu schimba perioada
  SELECT * INTO v_c FROM public.hr_cereri_concediu c WHERE c.id = p_cerere AND c.employee_id = v_emp FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PORTAL_CERERE_NEGASITA' USING ERRCODE = 'PT404';
  END IF;
  IF public.fn_portal_angajat_curent() IS DISTINCT FROM v_emp THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  UPDATE public.hr_cereri_concediu c SET status = 'anulata'
   WHERE c.id = p_cerere AND c.employee_id = v_emp AND c.status = 'depusa' AND c.versiune = p_versiune_asteptata
  RETURNING c.versiune INTO v_v;
  IF v_v IS NULL THEN
    RAISE EXCEPTION 'PORTAL_CERERE_CONFLICT' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_vechi, date_noi)
  VALUES (p_cerere, 'f1_portal_anuleaza', v_uid, jsonb_build_object('status', v_c.status, 'versiune', v_c.versiune),
          jsonb_build_object('status', 'anulata', 'versiune', v_v));
  RETURN jsonb_build_object('id', p_cerere, 'stare', 'anulata', 'versiune', v_v);
END $fn$;

-- Observatia (mesaj liber, spec 3.3 / 4.2): data din ultimele 62 de zile (fusul Europe/Bucharest), tip pe lista, text curatat
-- (CR/LF unificate, fara caractere de control in afara de LF / TAB, 1..500 caractere), poza optionala = obiect EXISTENT in bucket-ul
-- privat portal-observatii la calea observatii/<angajat>/<uuid>.jpg. Limita 10 / zi / angajat numarata sub lock-ul persoanei.
-- Notificarea e INTERNA (notifications): destinatarii configurati (sau ownerii) + seful de santier din rutare. Nu modifica pontajul.
CREATE FUNCTION public.fn_portal_observatie_depune(p_cheie uuid, p_data date, p_tip text, p_text text, p_poza uuid DEFAULT NULL) RETURNS jsonb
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
  INSERT INTO public.notifications (profile_id, type, modul, title, message, link_to)
  SELECT d.pid, 'info', 'HR', v_titlu, v_mesaj, '/hr?tab=observatii'
    FROM (SELECT pd.profile_id AS pid FROM public.portal_destinatari pd
          UNION SELECT pf.id FROM public.profiles pf
                 WHERE pf.is_owner IS TRUE AND NOT EXISTS (SELECT 1 FROM public.portal_destinatari pd2 WHERE pd2.rol = 'preia')
          UNION SELECT v_ruta.profil WHERE v_ruta.profil IS NOT NULL) d
   WHERE d.pid IS NOT NULL
   ORDER BY d.pid;
  RETURN jsonb_build_object('id', v_id, 'stare', 'trimisa', 'deja', false);
END $fn$;

CREATE FUNCTION public.fn_portal_observatie_lista(p_dupa_id bigint DEFAULT NULL, p_limita integer DEFAULT 100)
RETURNS TABLE(id bigint, data date, tip text, mesaj text, stare text, raspuns_hr text, depusa_la timestamptz, are_poza boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_emp integer := public.fn_portal_angajat_curent();
BEGIN
  IF p_limita IS NULL OR p_limita NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'PORTAL_LIMITA' USING ERRCODE = 'PT400';
  END IF;
  RETURN QUERY
    SELECT o.id, o.data, o.tip, o.mesaj, o.stare, o.raspuns_hr, o.created_at, o.poza_path IS NOT NULL
      FROM public.portal_observatii o
     WHERE o.employee_id = v_emp AND (p_dupa_id IS NULL OR o.id < p_dupa_id)
     ORDER BY o.id DESC
     LIMIT p_limita;
END $fn$;

-- --- 6. RPC-uri ERP: managerul de proiect ------------------------------------------------------------------------------------
-- Lista MP: DOAR cererile cu aprobator_id = auth.uid(), pentru care el e inca aprobator valid (profil unic, eligibil, nu solicitantul).
-- Toate starile (cele active nu dispar dupa vechime), pagini keyset pe id descrescator (ca listele portalului).
CREATE FUNCTION public.fn_concediu_mp_lista(p_dupa_id bigint DEFAULT NULL, p_limita integer DEFAULT 100)
RETURNS TABLE(id bigint, angajat_nume text, an integer, data_start date, data_sfarsit date, nr_zile_lucratoare integer, stare text,
              aprobator_id uuid, versiune integer, depusa_la timestamptz, motiv_rutare text, motiv_respingere text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'CONCEDIU_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF p_limita IS NULL OR p_limita NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'CONCEDIU_LIMITA' USING ERRCODE = 'PT400';
  END IF;
  RETURN QUERY
    SELECT c.id, e.name, c.an, c.data_start, c.data_sfarsit, c.nr_zile_lucratoare, c.status, c.aprobator_id, c.versiune,
           c.created_at, c.motiv_rutare, c.motiv_respingere
      FROM public.hr_cereri_concediu c JOIN public.employees e ON e.id = c.employee_id
     WHERE c.aprobator_id = v_uid AND (p_dupa_id IS NULL OR c.id < p_dupa_id)
       AND public.fn_concediu_aprobator_valid(v_uid, c.employee_id) IS TRUE
     ORDER BY c.id DESC
     LIMIT p_limita;
END $fn$;

-- Aprobator desemnat (vizibilitatea tabului): profil valid si (MP pe cel putin un proiect activ SAU are cereri depuse inghetate pe el pe care
-- le poate decide - un MP inlocuit pe proiect pastreaza cererile primite pana la reasignare, D13).
CREATE FUNCTION public.fn_concediu_mp_este_aprobator() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT auth.uid() IS NOT NULL AND public.fn_concediu_aprobator_valid(auth.uid(), NULL) IS TRUE
     AND (EXISTS (SELECT 1 FROM public.profiles pf JOIN public.executie_proiecte ep ON ep.mp_employee_id = pf.employee_id AND ep.activ IS TRUE
                   WHERE pf.id = auth.uid())
          OR EXISTS (SELECT 1 FROM public.hr_cereri_concediu c
                      WHERE c.aprobator_id = auth.uid() AND c.status = 'depusa'
                        AND public.fn_concediu_aprobator_valid(auth.uid(), c.employee_id) IS TRUE));
$fn$;

-- Decizia MP (spec 4.1): CAS atomic pe stare (depusa) + versiune + aprobator_id = el, in aceeasi instructiune; autoritatea curenta
-- (fn_concediu_aprobator_valid) verificata dupa lock-ul randului. Refuz generic 42501 (nu se afla daca cererea exista).
CREATE FUNCTION public.fn_concediu_mp_decide(p_cerere bigint, p_decizie text, p_motiv text, p_stare_asteptata text, p_versiune_asteptata integer)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_c public.hr_cereri_concediu%ROWTYPE; v_motiv text := btrim(p_motiv); v_v integer; v_stare text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'CONCEDIU_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF p_cerere IS NULL OR p_decizie IS NULL OR p_decizie NOT IN ('aproba', 'respinge') OR p_stare_asteptata IS DISTINCT FROM 'depusa'
     OR p_versiune_asteptata IS NULL THEN
    RAISE EXCEPTION 'CONCEDIU_ARGUMENTE' USING ERRCODE = 'PT400';
  END IF;
  -- un om HR decide DOAR pe calea HR (fn_concediu_hr_decide, cu motivul pasului MP), si cand e aprobatorul desemnat
  IF public.fn_concediu_este_hr(v_uid) IS TRUE THEN
    RAISE EXCEPTION 'CONCEDIU_CALEA_HR' USING ERRCODE = '42501';
  END IF;
  IF p_decizie = 'respinge' AND (v_motiv IS NULL OR char_length(v_motiv) NOT BETWEEN 1 AND 500) THEN
    RAISE EXCEPTION 'CONCEDIU_MOTIV' USING ERRCODE = 'PT400';
  END IF;
  SELECT * INTO v_c FROM public.hr_cereri_concediu c WHERE c.id = p_cerere FOR UPDATE;
  IF NOT FOUND OR v_c.aprobator_id IS DISTINCT FROM v_uid OR public.fn_concediu_aprobator_valid(v_uid, v_c.employee_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDIU_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  v_stare := CASE p_decizie WHEN 'aproba' THEN 'aprobata_mp' ELSE 'respinsa' END;
  UPDATE public.hr_cereri_concediu c
     SET status = v_stare,
         semnat_mp_de = CASE WHEN p_decizie = 'aproba' THEN v_uid ELSE c.semnat_mp_de END,
         semnat_mp_la = CASE WHEN p_decizie = 'aproba' THEN now() ELSE c.semnat_mp_la END,
         motiv_respingere = CASE WHEN p_decizie = 'respinge' THEN v_motiv ELSE c.motiv_respingere END
   WHERE c.id = p_cerere AND c.status = p_stare_asteptata AND c.versiune = p_versiune_asteptata AND c.aprobator_id = v_uid
  RETURNING c.versiune INTO v_v;
  IF v_v IS NULL THEN
    RAISE EXCEPTION 'CONCEDIU_CONFLICT' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_vechi, date_noi)
  VALUES (p_cerere, 'f1_mp_' || p_decizie, v_uid, jsonb_build_object('status', v_c.status, 'versiune', v_c.versiune),
          jsonb_build_object('status', v_stare, 'versiune', v_v, 'motiv', v_motiv));
  RETURN jsonb_build_object('id', p_cerere, 'stare', v_stare, 'versiune', v_v);
END $fn$;

-- --- 7. RPC-uri ERP: HR (fn_concediu_este_hr), cu versiune ------------------------------------------------------------------
-- p_pas: 'mp' (depusa -> aprobata_mp, motiv obligatoriu), 'hr' (aprobata_mp -> aprobata), 'respinge' (depusa / aprobata_mp -> respinsa,
-- motiv obligatoriu). CAS pe stare + versiune; nimeni nu-si decide propria cerere (si triggerul o refuza).
CREATE FUNCTION public.fn_concediu_hr_decide(p_cerere bigint, p_pas text, p_motiv text, p_stare_asteptata text, p_versiune_asteptata integer)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_c public.hr_cereri_concediu%ROWTYPE; v_motiv text := btrim(p_motiv); v_v integer; v_stare text;
BEGIN
  IF v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDIU_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  -- fail-closed: orice argument NULL = refuz inainte de combinatie (NOT (NULL) nu ar refuza)
  IF p_cerere IS NULL OR p_versiune_asteptata IS NULL OR p_pas IS NULL OR p_stare_asteptata IS NULL
     OR ((p_pas = 'mp' AND p_stare_asteptata = 'depusa') OR (p_pas = 'hr' AND p_stare_asteptata = 'aprobata_mp')
         OR (p_pas = 'respinge' AND p_stare_asteptata IN ('depusa', 'aprobata_mp'))) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDIU_ARGUMENTE' USING ERRCODE = 'PT400';
  END IF;
  IF p_pas IN ('mp', 'respinge') AND (v_motiv IS NULL OR char_length(v_motiv) NOT BETWEEN 1 AND 500) THEN
    RAISE EXCEPTION 'CONCEDIU_MOTIV' USING ERRCODE = 'PT400';
  END IF;
  SELECT * INTO v_c FROM public.hr_cereri_concediu c WHERE c.id = p_cerere FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CONCEDIU_NEGASITA' USING ERRCODE = 'PT404';
  END IF;
  -- L01: dreptul HR reverificat DUPA lock-ul randului (o revocare comisa in timpul asteptarii = refuz, nimic scris)
  IF public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDIU_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND pf.employee_id = v_c.employee_id) THEN
    RAISE EXCEPTION 'CONCEDIU_CERERE_PROPRIE' USING ERRCODE = '42501';
  END IF;
  v_stare := CASE p_pas WHEN 'mp' THEN 'aprobata_mp' WHEN 'hr' THEN 'aprobata' ELSE 'respinsa' END;
  UPDATE public.hr_cereri_concediu c
     SET status = v_stare,
         semnat_mp_de = CASE WHEN p_pas = 'mp' THEN v_uid ELSE c.semnat_mp_de END,
         semnat_mp_la = CASE WHEN p_pas = 'mp' THEN now() ELSE c.semnat_mp_la END,
         motiv_pas_mp = CASE WHEN p_pas = 'mp' THEN v_motiv ELSE c.motiv_pas_mp END,
         semnat_hr_de = CASE WHEN p_pas = 'hr' THEN v_uid ELSE c.semnat_hr_de END,
         semnat_hr_la = CASE WHEN p_pas = 'hr' THEN now() ELSE c.semnat_hr_la END,
         motiv_respingere = CASE WHEN p_pas = 'respinge' THEN v_motiv ELSE c.motiv_respingere END
   WHERE c.id = p_cerere AND c.status = p_stare_asteptata AND c.versiune = p_versiune_asteptata
  RETURNING c.versiune INTO v_v;
  IF v_v IS NULL THEN
    RAISE EXCEPTION 'CONCEDIU_CONFLICT' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_vechi, date_noi)
  VALUES (p_cerere, 'f1_hr_' || p_pas, v_uid, jsonb_build_object('status', v_c.status, 'versiune', v_c.versiune),
          jsonb_build_object('status', v_stare, 'versiune', v_v, 'motiv', v_motiv));
  RETURN jsonb_build_object('id', p_cerere, 'stare', v_stare, 'versiune', v_v);
END $fn$;

-- Perioada (HR, cu versiune): inlocuieste fn_concediu_hr_actualizeaza_perioada a securizarii (fara versiune; retrasa de 20270305b dupa ce
-- ecranul HR trece pe RPC-urile cu versiune). Doar in depusa / aprobata_mp, acelasi an, zilele lucratoare calculate de server, CAS pe
-- stare + versiune; suprapunerea o refuza triggerul (sub lock-ul persoanei). Ordinea: randul FOR UPDATE -> persoana (in trigger).
CREATE FUNCTION public.fn_concediu_hr_perioada(p_cerere bigint, p_data_start date, p_data_sfarsit date, p_stare_asteptata text,
  p_versiune_asteptata integer) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_c public.hr_cereri_concediu%ROWTYPE; v_zile integer; v_v integer;
BEGIN
  IF v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDIU_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF p_cerere IS NULL OR p_data_start IS NULL OR p_data_sfarsit IS NULL OR p_versiune_asteptata IS NULL OR p_stare_asteptata IS NULL
     OR p_stare_asteptata NOT IN ('depusa', 'aprobata_mp') THEN
    RAISE EXCEPTION 'CONCEDIU_ARGUMENTE' USING ERRCODE = 'PT400';
  END IF;
  IF p_data_sfarsit < p_data_start OR extract(year FROM p_data_start) <> extract(year FROM p_data_sfarsit) THEN
    RAISE EXCEPTION 'CONCEDIU_INTERVAL' USING ERRCODE = 'PT400';
  END IF;
  v_zile := public.fn_zile_lucratoare(p_data_start, p_data_sfarsit);
  IF v_zile IS NULL OR v_zile < 1 THEN
    RAISE EXCEPTION 'CONCEDIU_FARA_ZILE_LUCRATOARE' USING ERRCODE = 'PT400';
  END IF;
  SELECT * INTO v_c FROM public.hr_cereri_concediu c WHERE c.id = p_cerere FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CONCEDIU_NEGASITA' USING ERRCODE = 'PT404';
  END IF;
  -- L01: dreptul HR reverificat DUPA lock-ul randului (o revocare comisa in timpul asteptarii = refuz, nimic scris)
  IF public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDIU_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND pf.employee_id = v_c.employee_id) THEN
    RAISE EXCEPTION 'CONCEDIU_CERERE_PROPRIE' USING ERRCODE = '42501';
  END IF;
  UPDATE public.hr_cereri_concediu c SET data_start = p_data_start, data_sfarsit = p_data_sfarsit, nr_zile_lucratoare = v_zile,
         an = extract(year FROM p_data_start)::integer
   WHERE c.id = p_cerere AND c.status = p_stare_asteptata AND c.versiune = p_versiune_asteptata
  RETURNING c.versiune INTO v_v;
  IF v_v IS NULL THEN
    RAISE EXCEPTION 'CONCEDIU_CONFLICT' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_vechi, date_noi)
  VALUES (p_cerere, 'f1_hr_perioada', v_uid,
          jsonb_build_object('data_start', v_c.data_start, 'data_sfarsit', v_c.data_sfarsit, 'nr_zile_lucratoare', v_c.nr_zile_lucratoare, 'versiune', v_c.versiune),
          jsonb_build_object('data_start', p_data_start, 'data_sfarsit', p_data_sfarsit, 'nr_zile_lucratoare', v_zile, 'versiune', v_v));
  RETURN jsonb_build_object('id', p_cerere, 'stare', v_c.status, 'nr_zile_lucratoare', v_zile, 'versiune', v_v);
END $fn$;

-- Reasignarea (HR / owner): CAS pe stare + aprobatorul anterior asteptat + versiune; aprobator nou NULL = HR, altfel profil valid,
-- diferit de solicitant si de cel vechi; motiv obligatoriu; jurnal vechi -> nou. MP-ul vechi nu mai vede cererea in lista lui.
CREATE FUNCTION public.fn_concediu_hr_reasigneaza(p_cerere bigint, p_aprobator_nou uuid, p_motiv text, p_stare_asteptata text,
  p_aprobator_anterior_asteptat uuid, p_versiune_asteptata integer) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_c public.hr_cereri_concediu%ROWTYPE; v_motiv text := btrim(p_motiv); v_v integer;
BEGIN
  IF v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDIU_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF p_cerere IS NULL OR p_versiune_asteptata IS NULL OR p_stare_asteptata IS NULL OR p_stare_asteptata NOT IN ('depusa', 'aprobata_mp') THEN
    RAISE EXCEPTION 'CONCEDIU_ARGUMENTE' USING ERRCODE = 'PT400';
  END IF;
  IF v_motiv IS NULL OR char_length(v_motiv) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'CONCEDIU_MOTIV' USING ERRCODE = 'PT400';
  END IF;
  IF p_aprobator_nou IS NOT DISTINCT FROM p_aprobator_anterior_asteptat THEN
    RAISE EXCEPTION 'CONCEDIU_REASIGNARE_FARA_SCHIMBARE' USING ERRCODE = 'PT400';
  END IF;
  SELECT * INTO v_c FROM public.hr_cereri_concediu c WHERE c.id = p_cerere FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CONCEDIU_NEGASITA' USING ERRCODE = 'PT404';
  END IF;
  -- L01: dreptul HR reverificat DUPA lock-ul randului (o revocare comisa in timpul asteptarii = refuz, nimic scris)
  IF public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDIU_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND pf.employee_id = v_c.employee_id) THEN
    RAISE EXCEPTION 'CONCEDIU_CERERE_PROPRIE' USING ERRCODE = '42501';
  END IF;
  IF p_aprobator_nou IS NOT NULL AND public.fn_concediu_aprobator_valid(p_aprobator_nou, v_c.employee_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'CONCEDIU_APROBATOR_INVALID' USING ERRCODE = 'PT400';
  END IF;
  UPDATE public.hr_cereri_concediu c SET aprobator_id = p_aprobator_nou, motiv_rutare = 'hr_reasignat'
   WHERE c.id = p_cerere AND c.status = p_stare_asteptata AND c.aprobator_id IS NOT DISTINCT FROM p_aprobator_anterior_asteptat
     AND c.versiune = p_versiune_asteptata
  RETURNING c.versiune INTO v_v;
  IF v_v IS NULL THEN
    RAISE EXCEPTION 'CONCEDIU_CONFLICT' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.hr_cereri_concediu_jurnal (cerere_id, actiune, facut_de, date_vechi, date_noi)
  VALUES (p_cerere, 'f1_hr_reasigneaza', v_uid,
          jsonb_build_object('aprobator_id', v_c.aprobator_id, 'motiv_rutare', v_c.motiv_rutare, 'versiune', v_c.versiune),
          jsonb_build_object('aprobator_id', p_aprobator_nou, 'motiv_rutare', 'hr_reasignat', 'versiune', v_v, 'motiv', v_motiv));
  RETURN jsonb_build_object('id', p_cerere, 'stare', v_c.status, 'aprobator_id', p_aprobator_nou, 'versiune', v_v);
END $fn$;

-- Observatii, partea HR: preluare (trimisa -> preluata) si raspuns (-> rezolvata / respinsa, text 1..1000, fara HTML in afisare).
CREATE FUNCTION public.fn_portal_obs_hr_preia(p_id bigint, p_versiune_asteptata integer) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_o public.portal_observatii%ROWTYPE; v_v integer;
BEGIN
  IF v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'PORTAL_OBS_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL OR p_versiune_asteptata IS NULL THEN
    RAISE EXCEPTION 'PORTAL_OBS_ARGUMENTE' USING ERRCODE = 'PT400';
  END IF;
  SELECT * INTO v_o FROM public.portal_observatii o WHERE o.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PORTAL_OBS_NEGASITA' USING ERRCODE = 'PT404';
  END IF;
  -- L01: dreptul HR reverificat DUPA lock-ul randului (o revocare comisa in timpul asteptarii = refuz, nimic scris)
  IF public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'PORTAL_OBS_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND pf.employee_id = v_o.employee_id) THEN
    RAISE EXCEPTION 'PORTAL_OBS_PROPRIE' USING ERRCODE = '42501';
  END IF;
  UPDATE public.portal_observatii o SET stare = 'preluata', preluat_de = v_uid, preluat_la = now()
   WHERE o.id = p_id AND o.stare = 'trimisa' AND o.versiune = p_versiune_asteptata
  RETURNING o.versiune INTO v_v;
  IF v_v IS NULL THEN
    RAISE EXCEPTION 'PORTAL_OBS_CONFLICT' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.portal_observatii_jurnal (observatie_id, actiune, facut_de, vechi, nou)
  VALUES (p_id, 'preia', v_uid, jsonb_build_object('stare', v_o.stare, 'versiune', v_o.versiune),
          jsonb_build_object('stare', 'preluata', 'versiune', v_v));
  RETURN jsonb_build_object('id', p_id, 'stare', 'preluata', 'versiune', v_v);
END $fn$;

CREATE FUNCTION public.fn_portal_obs_hr_raspunde(p_id bigint, p_stare text, p_raspuns text, p_versiune_asteptata integer) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_o public.portal_observatii%ROWTYPE; v_v integer; v_r text;
BEGIN
  IF v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'PORTAL_OBS_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL OR p_versiune_asteptata IS NULL OR p_stare IS NULL OR p_stare NOT IN ('rezolvata', 'respinsa') OR p_raspuns IS NULL THEN
    RAISE EXCEPTION 'PORTAL_OBS_ARGUMENTE' USING ERRCODE = 'PT400';
  END IF;
  v_r := btrim(replace(replace(p_raspuns, chr(13) || chr(10), chr(10)), chr(13), chr(10)), ' ' || chr(9) || chr(10));
  IF char_length(v_r) NOT BETWEEN 1 AND 1000 OR v_r !~ '[^[:space:]]' OR translate(v_r, chr(10) || chr(9), '') ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'PORTAL_OBS_RASPUNS' USING ERRCODE = 'PT400';
  END IF;
  SELECT * INTO v_o FROM public.portal_observatii o WHERE o.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PORTAL_OBS_NEGASITA' USING ERRCODE = 'PT404';
  END IF;
  -- L01: dreptul HR reverificat DUPA lock-ul randului (o revocare comisa in timpul asteptarii = refuz, nimic scris)
  IF public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'PORTAL_OBS_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND pf.employee_id = v_o.employee_id) THEN
    RAISE EXCEPTION 'PORTAL_OBS_PROPRIE' USING ERRCODE = '42501';
  END IF;
  UPDATE public.portal_observatii o SET stare = p_stare, raspuns_hr = v_r, rezolvat_de = v_uid, rezolvat_la = now()
   WHERE o.id = p_id AND o.stare IN ('trimisa', 'preluata') AND o.versiune = p_versiune_asteptata
  RETURNING o.versiune INTO v_v;
  IF v_v IS NULL THEN
    RAISE EXCEPTION 'PORTAL_OBS_CONFLICT' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.portal_observatii_jurnal (observatie_id, actiune, facut_de, vechi, nou)
  VALUES (p_id, 'raspunde', v_uid, jsonb_build_object('stare', v_o.stare, 'versiune', v_o.versiune),
          jsonb_build_object('stare', p_stare, 'versiune', v_v));
  RETURN jsonb_build_object('id', p_id, 'stare', p_stare, 'versiune', v_v);
END $fn$;

-- --- 8. Poarta F1 (spec 7.4): poarta E1 neatinsa + functiile F1 in forma revizuita --------------------------------------------------
-- Scoate din lista E1 exact intrarile 'functie:<semnatura>' ale celor 6 RPC-uri teren DOAR daca fiecare e DEFINER, proprietar postgres,
-- search_path fix si EXECUTE exact {postgres, teren}; altfel adauga 'f1 functie:'. Functiile ERP / interne ale F1: fara EXECUTE pentru
-- teren / anon; interne: fara EXECUTE pentru authenticated / service_role. Tabelele noi: RLS activ, fara niciun drept pentru teren / anon.
-- L15: fiecare functie F1 (in afara portii insesi) = amprenta revizuita (C_AMPRENTE: md5 pe corp + DEFINER / INVOKER + proprietar +
-- search_path + volatilitate, generata de scripts/portal/f1a_amprente.mjs din acest fisier): o schimbare de corp sau de metadate face poarta
-- rosie 'f1 amprenta:'. Postconditia migrarii cere poarta F1 = poarta E1 dinainte, deci constantele sunt verificate la fiecare aplicare.
-- INVOKER (o ruleaza doar postgres: migrarea, revenirea, coordonatorul): rezolva semnaturi din text, deci nu e DEFINER (poarta E2 Izometrie).
CREATE FUNCTION public.fn_portal_porti_lipsa_f1() RETURNS text[]
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $fn$
DECLARE
  v text[]; s text; r record;
  c_teren CONSTANT text[] := ARRAY['public.fn_portal_concediu_sold()', 'public.fn_portal_concediu_lista(bigint, integer)',
    'public.fn_portal_concediu_depune(uuid, date, date)', 'public.fn_portal_concediu_anuleaza(bigint, integer)',
    'public.fn_portal_observatie_depune(uuid, date, text, text, uuid)', 'public.fn_portal_observatie_lista(bigint, integer)'];
  c_erp CONSTANT text[] := ARRAY['public.fn_concediu_mp_lista(bigint, integer)', 'public.fn_concediu_mp_este_aprobator()',
    'public.fn_concediu_mp_decide(bigint, text, text, text, integer)', 'public.fn_concediu_hr_decide(bigint, text, text, text, integer)',
    'public.fn_concediu_hr_perioada(bigint, date, date, text, integer)',
    'public.fn_concediu_hr_reasigneaza(bigint, uuid, text, text, uuid, integer)', 'public.fn_portal_obs_hr_preia(bigint, integer)',
    'public.fn_portal_obs_hr_raspunde(bigint, text, text, integer)'];
  c_interne CONSTANT text[] := ARRAY['public.fn_concediu_aprobator_valid(uuid, integer)',
    'public.fn_concediu_suprapunere(integer, date, date, bigint)',
    'public.fn_portal_ore_pontaj(timestamp with time zone, timestamp with time zone, boolean)', 'public.fn_portal_ruta(integer, date, text)',
    'public.fn_portal_angajat_curent()', 'public.fn_portal_concediu_sold_calc(integer)', 'public.fn_portal_concediu_destinatar(text, text, uuid)',
    'public.fn_hr_cereri_stare()', 'public.fn_portal_observatii_garda()', 'public.fn_portal_obs_jurnal_imuabil()',
    'public.fn_portal_porti_lipsa_f1()'];
  -- C_AMPRENTE inceput
  c_amprente CONSTANT jsonb := '{"public.fn_concediu_aprobator_valid(uuid, integer)":"bd29b119b2830620e1023d57c9fe27cc",
    "public.fn_concediu_hr_decide(bigint, text, text, text, integer)":"7fe6dc233f3ad526e9a29608a2b35af2",
    "public.fn_concediu_hr_perioada(bigint, date, date, text, integer)":"0267dded00ecdcb5ea113f4f945791a8",
    "public.fn_concediu_hr_reasigneaza(bigint, uuid, text, text, uuid, integer)":"6b1d99d07f4d3fa72c68e463b1f5c8f4",
    "public.fn_concediu_mp_decide(bigint, text, text, text, integer)":"8c7a42817fe9824d8056a81c4ef0ff6a",
    "public.fn_concediu_mp_este_aprobator()":"0c69b2cdf02c752d29e6aacf75039b69",
    "public.fn_concediu_mp_lista(bigint, integer)":"3b060126991c9847e22cd85938ff28ff",
    "public.fn_concediu_suprapunere(integer, date, date, bigint)":"8d220668a7c8afa12c6e18b6cf60f5a3",
    "public.fn_hr_cereri_stare()":"052936843e808e9fe0f2a35b573cf3eb",
    "public.fn_portal_angajat_curent()":"19d24e719305e94ee5b7fe2e1c65dcef",
    "public.fn_portal_concediu_anuleaza(bigint, integer)":"3b1f352a57dae9099c6ed3fbf1823bab",
    "public.fn_portal_concediu_depune(uuid, date, date)":"e6aad17cf9e4f7b0bb9e6f826c293b68",
    "public.fn_portal_concediu_destinatar(text, text, uuid)":"4606bb0324700ec5a3de1c39c0b560bd",
    "public.fn_portal_concediu_lista(bigint, integer)":"0a0f32584eb516b40cb83ef9a3033596",
    "public.fn_portal_concediu_sold()":"ef7d10436888e96c7b040a87a1b5faf5",
    "public.fn_portal_concediu_sold_calc(integer)":"c48ff18bcd3ca6f3d9a52af4a70f94f9",
    "public.fn_portal_obs_hr_preia(bigint, integer)":"994bb6ea071748340acff6d02751f7c4",
    "public.fn_portal_obs_hr_raspunde(bigint, text, text, integer)":"62ad8377c2e62c0723c599b9ceea42d8",
    "public.fn_portal_obs_jurnal_imuabil()":"9a88c8686aceaa9c665afb49b337fa12",
    "public.fn_portal_observatie_depune(uuid, date, text, text, uuid)":"0b084bd2e15e566f9ad3fde9a0d2b687",
    "public.fn_portal_observatie_lista(bigint, integer)":"d3ff04f3f3419aa7f93a17b68a187212",
    "public.fn_portal_observatii_garda()":"8e709fe2d52371433039ff9eb98a834b",
    "public.fn_portal_ore_pontaj(timestamp with time zone, timestamp with time zone, boolean)":"3c3cff55bc4c40ee62efde2389a15032",
    "public.fn_portal_ruta(integer, date, text)":"981c6fb527f86e363b60f05e7ea80d33"}'::jsonb;
  -- C_AMPRENTE sfarsit
BEGIN
  v := public.fn_portal_porti_lipsa();
  FOREACH s IN ARRAY c_teren LOOP
    IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(s) AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres'
                 AND p.proconfig = ARRAY['search_path=public, pg_temp']
                 AND (SELECT array_agg(CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END
                                       ORDER BY CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END)
                        FROM aclexplode(p.proacl) a WHERE a.privilege_type = 'EXECUTE') = ARRAY['postgres', 'teren']::text[]) THEN
      v := array_remove(v, 'functie:' || s);
    ELSE
      v := array_append(v, 'f1 functie:' || s);
    END IF;
  END LOOP;
  FOREACH s IN ARRAY c_erp || c_interne LOOP
    IF to_regprocedure(s) IS NULL OR has_function_privilege('teren', to_regprocedure(s), 'EXECUTE')
       OR has_function_privilege('anon', to_regprocedure(s), 'EXECUTE')
       OR (s = ANY (c_interne) AND (has_function_privilege('authenticated', to_regprocedure(s), 'EXECUTE')
                                    OR has_function_privilege('service_role', to_regprocedure(s), 'EXECUTE')))
       OR (s = ANY (c_erp) AND NOT has_function_privilege('authenticated', to_regprocedure(s), 'EXECUTE')) THEN
      v := array_append(v, 'f1 functie:' || s);
    END IF;
  END LOOP;
  -- amprenta = corpul + DEFINER / INVOKER + proprietarul + configuratia (search_path) + volatilitatea
  FOREACH s IN ARRAY c_teren || c_erp || c_interne LOOP
    CONTINUE WHEN s = 'public.fn_portal_porti_lipsa_f1()';
    IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                   || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
          FROM pg_proc p WHERE p.oid = to_regprocedure(s)) IS DISTINCT FROM (c_amprente ->> s) THEN
      v := array_append(v, 'f1 amprenta:' || s);
    END IF;
  END LOOP;
  -- poarta insasi: INVOKER, proprietar postgres, search_path fix (corpul ei e in SHA-ul fisierului revizuit)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_f1()') AND NOT p.prosecdef
                   AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']) THEN
    v := array_append(v, 'f1 amprenta:public.fn_portal_porti_lipsa_f1()');
  END IF;
  FOR r IN SELECT c.oid, c.relname::text AS n, c.relrowsecurity AS rls FROM pg_class c
            WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('portal_observatii', 'portal_observatii_jurnal', 'portal_destinatari') LOOP
    IF NOT r.rls OR public.fn_portal_teren_rel_drept(r.oid) IS NOT FALSE
       OR has_table_privilege('anon', r.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
      v := array_append(v, 'f1 tabel:' || r.n);
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
        AND c.relname IN ('portal_observatii', 'portal_observatii_jurnal', 'portal_destinatari')) <> 3 THEN
    v := array_append(v, 'f1 tabel:lipsa');
  END IF;
  RETURN v;
END $fn$;

-- --- 9. Drepturile (Supabase da implicit EXECUTE la anon / authenticated / service_role: se retrag explicit) ------------------------
REVOKE ALL ON FUNCTION public.fn_concediu_aprobator_valid(uuid, integer), public.fn_concediu_suprapunere(integer, date, date, bigint),
  public.fn_portal_ore_pontaj(timestamptz, timestamptz, boolean),
  public.fn_portal_ruta(integer, date, text), public.fn_portal_angajat_curent(), public.fn_portal_concediu_sold_calc(integer),
  public.fn_portal_concediu_destinatar(text, text, uuid), public.fn_hr_cereri_stare(), public.fn_portal_observatii_garda(),
  public.fn_portal_obs_jurnal_imuabil(), public.fn_portal_porti_lipsa_f1()
  FROM PUBLIC, anon, authenticated, service_role, teren;
REVOKE ALL ON FUNCTION public.fn_portal_concediu_sold(), public.fn_portal_concediu_lista(bigint, integer),
  public.fn_portal_concediu_depune(uuid, date, date), public.fn_portal_concediu_anuleaza(bigint, integer),
  public.fn_portal_observatie_depune(uuid, date, text, text, uuid), public.fn_portal_observatie_lista(bigint, integer)
  FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT EXECUTE ON FUNCTION public.fn_portal_concediu_sold(), public.fn_portal_concediu_lista(bigint, integer),
  public.fn_portal_concediu_depune(uuid, date, date), public.fn_portal_concediu_anuleaza(bigint, integer),
  public.fn_portal_observatie_depune(uuid, date, text, text, uuid), public.fn_portal_observatie_lista(bigint, integer)
  TO teren;
REVOKE ALL ON FUNCTION public.fn_concediu_mp_lista(bigint, integer), public.fn_concediu_mp_este_aprobator(),
  public.fn_concediu_mp_decide(bigint, text, text, text, integer), public.fn_concediu_hr_decide(bigint, text, text, text, integer),
  public.fn_concediu_hr_perioada(bigint, date, date, text, integer),
  public.fn_concediu_hr_reasigneaza(bigint, uuid, text, text, uuid, integer), public.fn_portal_obs_hr_preia(bigint, integer),
  public.fn_portal_obs_hr_raspunde(bigint, text, text, integer)
  FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT EXECUTE ON FUNCTION public.fn_concediu_mp_lista(bigint, integer), public.fn_concediu_mp_este_aprobator(),
  public.fn_concediu_mp_decide(bigint, text, text, text, integer), public.fn_concediu_hr_decide(bigint, text, text, text, integer),
  public.fn_concediu_hr_perioada(bigint, date, date, text, integer),
  public.fn_concediu_hr_reasigneaza(bigint, uuid, text, text, uuid, integer), public.fn_portal_obs_hr_preia(bigint, integer),
  public.fn_portal_obs_hr_raspunde(bigint, text, text, integer)
  TO authenticated;
REVOKE ALL ON SEQUENCE public.portal_observatii_id_seq, public.portal_observatii_jurnal_id_seq FROM PUBLIC, anon, authenticated, service_role, teren;

-- --- 10. Postconditii ----------------------------------------------------------------------------------------------------------
DO $post$
DECLARE v_inainte text := current_setting('gazpet.f1a_porti_inainte', true); v_dupa text[];
BEGIN
  v_dupa := public.fn_portal_porti_lipsa_f1();
  IF coalesce(array_to_string(v_dupa, chr(30)), 'NULL') IS DISTINCT FROM v_inainte THEN
    RAISE EXCEPTION '20270305a: poarta F1 difera de poarta E1 dinainte: %', array_to_string(v_dupa, '; ');
  END IF;
  IF (SELECT string_agg(t.tgname || ':' || t.tgtype || ':' || t.tgfoid::regproc::text, ',' ORDER BY t.tgname) FROM pg_trigger t
       WHERE t.tgrelid = 'public.hr_cereri_concediu'::regclass AND NOT t.tgisinternal)
     IS DISTINCT FROM 'trg_hr_cereri_stare:23:fn_hr_cereri_stare,trg_hr_cereri_touch:19:fn_hr_cereri_touch' THEN
    RAISE EXCEPTION '20270305a: trigger-ele hr_cereri_concediu dupa migrare nu sunt cele asteptate';
  END IF;
  IF EXISTS (SELECT 1 FROM public.hr_cereri_concediu WHERE versiune <> 1 OR motiv_rutare IS NOT NULL OR portal_cheie IS NOT NULL) THEN
    RAISE EXCEPTION '20270305a: cererile existente nu au starea initiala F1';
  END IF;
  PERFORM set_config('gazpet.f1a_porti_inainte', '', true);
END $post$;
