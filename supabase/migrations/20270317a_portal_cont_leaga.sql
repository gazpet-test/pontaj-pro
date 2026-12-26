-- Version 20270317100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270317a - Portal angajat: contul teren se LEAGA dupa crearea Auth (fn_portal_cont_leaga), fiindca GoTrue pune app_metadata DUPA INSERT.
--   Fapt (productie, 26.12.2026): auth.admin.createUser insereaza INTAI randul in auth.users fara app_metadata si le scrie printr-un UPDATE
--   ulterior, in aceeasi cerere. Trigger-ul handle_new_user (AFTER INSERT) nu vede tip_cont = 'teren' si ia ramura ERP: conturi_tip
--   'neaprobat' (sursa cont_nou_e1_1b), profil 'in_asteptare', fara conturi_teren; rezervarea ramane 'rezervat' (edge-ul raspunde 503).
--   Testele vechi simulau un INSERT care avea deja metadatele.
-- De ce un RPC nou si nu handle_new_user schimbat: handle_new_user ruleaza la FIECARE cont nou (ERP si teren) si e ancorat de portile 1b;
--   o ramura AFTER UPDATE pe auth.users ar adauga un trigger nou pe tabela Auth (toate conturile, toate logarile). RPC-ul atinge doar contul
--   rezervarii, doar cand edge-ul il cheama, si poate relua un cont ramas in starea gresita (fisa 194, "Continua crearea").
-- Ce face (o tranzactie; o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   * fn_portal_cont_leaga(provisioning_id) NOUA: SECURITY DEFINER, EXECUTE DOAR service_role (edge-ul portal-cont-creeaza, dupa createUser
--     si la reluare). Converteste ATOMIC contul in teren DOAR daca TOATE sunt adevarate (altfel refuz, nimic scris):
--       - rezervarea exista si e 'rezervat' (fara cont legat); 'creat' / 'finalizat' = raspuns idempotent, nimic scris; 'anulat' = refuz;
--       - fisa e eligibila (fn_portal_angajat_eligibil) si nu are profil ERP / cont teren (aceleasi conditii ca ramura teren din handle_new_user);
--       - contul se gaseste DOAR prin emailul rezervarii (email_calculat; niciun cont = PT404, mai multe = refuz), are app_metadata EXACT
--         tip_cont 'teren' / employee_id / provisioning_id ale rezervarii (siruri JSON, ca in edge), nu e suspendat si nu s-a logat niciodata;
--       - clasificarea e exact cea scrisa de ramura ERP (conturi_tip 'neaprobat', sursa 'cont_nou_e1_1b', clasificat_de NULL);
--       - profilul e 'in_asteptare', fara fisa, fara owner, fara niciun drept can_* si fara marcaj tip_cont, cu emailul contului; fara
--         user_module_access (serializat cu acordarile: SHARE pe tabela), fara jurnal de inchidere, fara sesiuni / tokenuri de
--         reimprospatare, fara cont teren si fara alta rezervare legata de el.
--     Rezultatul = EXACT starea scrisa de ramura teren din handle_new_user (20261119a): conturi_tip 'teren' / 'provisioning_e1_1b' /
--     clasificat_de = cine a rezervat; conturi_teren 'in_creare' cu provisioning_id; profil 'teren' legat de fisa, cu numele din fisa;
--     rezervarea 'creat'. Apoi edge-ul cheama fn_portal_cont_finalizeaza (NESCHIMBATA). Jurnalele de audit pastreaza trecerea (UPDATE).
--   * poarta NOUA fn_portal_porti_lipsa_leaga() = poarta co (fn_portal_porti_lipsa_co, NEATINSA) + exceptiile exacte: amprenta functiei noi
--     ('leaga amprenta:'), ACL-ul ei exact {postgres, service_role} ('leaga functie:'), corpul portii co ('leaga amprenta:'), poarta insasi
--     INVOKER, EXECUTE doar postgres. Portile E1 / 1b / F1 / F1c / ERP / Probe / poze / co NU se modifica (functia noua nu e executabila de
--     teren / anon, deci nu intra in niciuna). Postconditia: poarta leaga dupa = poarta co dinainte, poarta co si poarta 1b neschimbate.
-- NU face: nicio schimbare pe handle_new_user, fn_portal_cont_finalizeaza, hook, tabele, politici, drepturi pe tabele, user_module_access
--   (pe care doar il blocheaza SHARE in timpul legarii);
--   nicio scriere de date la aplicare; niciun mail / mesaj.
-- Identitate (L08): exceptia de server, identica cu fn_portal_cont_finalizeaza: rolul SQL real service_role (nu claim / GUC / parametru).
-- Ordinea lock-urilor (L06), aceeasi cu ramura teren din handle_new_user si cu fn_portal_cont_finalizeaza, cu contul Auth intre rezervare si
--   clasificare (ca fn_cont_aproba_erp: auth.users inaintea conturi_tip / profiles): employees -> portal_provisioning -> auth.users ->
--   conturi_tip -> user_module_access (SHARE, tabela) -> profiles. GoTrue nu are trigger-e pe UPDATE auth.users; crearea unui cont nou
--   blocheaza doar randul nou (invizibil pana la COMMIT), deci nu exista ordine inversa. O acordare de modul ia ROW EXCLUSIVE pe
--   user_module_access, apoi (FK) KEY SHARE pe profil: aceeasi ordine (modulele inaintea profilului), fara ciclu.
--   SHARE pe user_module_access tine cateva milisecunde (cat legarea) si opreste doar scrierile de module; citirile nu.
-- Fisa de securitate a-e: (a) nu citeste continut extern (doar randurile rezervarii si ale contului Auth creat de edge); (b) scrie conturi_tip /
--   conturi_teren / profiles / portal_provisioning pentru UN cont, doar in forma de mai sus; nu trimite nimic, nu atinge bani / drepturi pe
--   module (contul teren nu primeste user_module_access); (c) DEFINER postgres, necesar (tabelele nu au drepturi client); (d) doar
--   service_role (edge-ul, dupa poarta de rol HR din cod); (e) crearea o porneste omul HR din ecran; activarea ramane separata (cod).
-- Revenire: supabase/revenire/20270317a_portal_cont_leaga_ROLLBACK.sql (sterge cele doua functii daca sunt exact cele livrate; conturile
--   legate intre timp raman conturi teren obisnuite).
-- DEPENDENTA: se aplica dupa 20261119a, 20270306b si 20270309c (poarta co). Ordinea la livrare: migrarea, APOI edge-ul portal-cont-creeaza.
-- IZO_PORTI: nu atinge niciun obiect amprentat de portile Izometrie (fara izo / executie_*, fara SQL dinamic, fara storage).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270317a_portal_cont_leaga:' || txid_current() THEN
    RAISE EXCEPTION '20270317a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270317a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270317a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $stare$ BEGIN
  IF to_regprocedure('public.fn_portal_cont_leaga(uuid)') IS NOT NULL OR to_regprocedure('public.fn_portal_porti_lipsa_leaga()') IS NOT NULL THEN
    RAISE EXCEPTION '20270317a: fn_portal_cont_leaga / poarta leaga exista deja (a doua aplicare?) - nimic schimbat';
  END IF;
  IF to_regclass('public.portal_provisioning') IS NULL OR to_regclass('public.conturi_tip') IS NULL OR to_regclass('public.conturi_teren') IS NULL
     OR to_regclass('public.profiles') IS NULL OR to_regclass('public.user_module_access') IS NULL OR to_regclass('public.employees') IS NULL
     OR to_regclass('public.conturi_inchideri_jurnal') IS NULL
     OR to_regclass('auth.sessions') IS NULL OR to_regclass('auth.refresh_tokens') IS NULL
     OR NOT has_table_privilege('postgres', 'auth.users', 'SELECT') OR NOT has_table_privilege('postgres', 'auth.users', 'UPDATE')
     OR NOT has_table_privilege('postgres', 'auth.sessions', 'SELECT') OR NOT has_table_privilege('postgres', 'auth.refresh_tokens', 'SELECT')
     OR to_regprocedure('public.handle_new_user()') IS NULL OR to_regprocedure('public.fn_portal_cont_finalizeaza(uuid)') IS NULL
     OR to_regprocedure('public.fn_portal_angajat_eligibil(integer)') IS NULL OR to_regprocedure('public.fn_portal_porti_lipsa_co()') IS NULL
     OR to_regprocedure('public.fn_portal_porti_lipsa_1b()') IS NULL OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'teren') THEN
    RAISE EXCEPTION '20270317a: lipsesc obiectele portalului (20261119a / 20270306b / 20270309c aplicate?) - nimic schimbat';
  END IF;
END $stare$;

DO $pre$
DECLARE
  -- C_PRE inceput (scripts/portal/leaga_amprente.mjs: md5 pe prosrc fara CR, din fisierele migrarilor)
  c_handle_19a CONSTANT text := '6d4787644eba78dcab1480c8689bb905';
  c_finalizeaza_19a CONSTANT text := '7b9a2b7c13d75b954a3f47ba3cbc9b4a';
  c_poarta_co CONSTANT text := '5db1ded15816e99b947a5bbb91eb67bf';
  -- C_PRE sfarsit
BEGIN
  -- functia noua reproduce starea ramurii teren a lui handle_new_user si pregateste starea ceruta de fn_portal_cont_finalizeaza:
  -- ambele trebuie sa fie exact cele din 20261119a (ramura ERP scrie 'neaprobat' / 'cont_nou_e1_1b' / 'in_asteptare' pe care le cere RPC-ul)
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.handle_new_user()')) IS DISTINCT FROM c_handle_19a
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_cont_finalizeaza(uuid)'))
        IS DISTINCT FROM c_finalizeaza_19a THEN
    RAISE EXCEPTION '20270317a: handle_new_user / fn_portal_cont_finalizeaza nu sunt in forma 20261119a - nimic schimbat';
  END IF;
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_co()')) IS DISTINCT FROM c_poarta_co THEN
    RAISE EXCEPTION '20270317a: poarta co nu e cea revizuita (20270309c) - nimic schimbat';
  END IF;
  -- fotografia INAINTE: poarta co si poarta 1b (postconditia: neschimbate; poarta leaga dupa = poarta co dinainte) + restul schemei public
  PERFORM set_config('gazpet.leaga_porti_co', coalesce(array_to_string(public.fn_portal_porti_lipsa_co(), chr(30)), 'NULL'), true);
  PERFORM set_config('gazpet.leaga_porti_1b', coalesce(array_to_string(public.fn_portal_porti_lipsa_1b(), chr(30)), 'NULL'), true);
  PERFORM set_config('gazpet.leaga_alte', (SELECT md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind),
        ',' ORDER BY p.oid::regprocedure::text COLLATE "C"))
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace)
    || (SELECT md5(string_agg(concat_ws(':', t.tgrelid::regclass::text || '.' || t.tgname, t.tgtype, t.tgenabled, t.tgfoid::regprocedure::text),
        ',' ORDER BY t.tgrelid::regclass::text COLLATE "C", t.tgname COLLATE "C"))
        FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace IN ('public'::regnamespace, 'auth'::regnamespace) AND NOT t.tgisinternal)
    || (SELECT md5(string_agg(concat_ws(':', c.relname, c.relkind, coalesce(c.relacl::text, '-'), c.relrowsecurity, pg_get_userbyid(c.relowner)),
        ',' ORDER BY c.relname COLLATE "C")) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace), true);
END $pre$;

-- --- 1. Legarea contului (service_role, dupa createUser si la reluare) ------------------------------------------------------------
CREATE FUNCTION public.fn_portal_cont_leaga(p_provisioning_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE r public.portal_provisioning%ROWTYPE; v_emp integer; v_nume text; v_ids uuid[]; u record; t public.conturi_tip%ROWTYPE; p record;
BEGIN
  -- Exceptie server L08, identica cu fn_portal_cont_finalizeaza: rolul SQL real service_role; nu auth.role(), claim sau GUC.
  IF session_user <> 'service_role' AND current_setting('role', true) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF p_provisioning_id IS NULL THEN RAISE EXCEPTION 'PORTAL_INVALID_REQUEST' USING ERRCODE = 'PT400'; END IF;
  -- Ordine (L06): employees -> portal_provisioning -> auth.users -> conturi_tip -> user_module_access (SHARE) -> profiles
  -- (ramura teren din handle_new_user / fn_portal_cont_finalizeaza; contul Auth inaintea clasificarii, ca fn_cont_aproba_erp).
  SELECT pp.employee_id INTO v_emp FROM public.portal_provisioning pp WHERE pp.provisioning_id = p_provisioning_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PORTAL_LINK_REFUSED: rezervare' USING ERRCODE = 'PT409'; END IF;
  SELECT e.name INTO v_nume FROM public.employees e WHERE e.id = v_emp FOR UPDATE;
  SELECT * INTO r FROM public.portal_provisioning pp WHERE pp.provisioning_id = p_provisioning_id FOR UPDATE;
  IF NOT FOUND OR r.employee_id IS DISTINCT FROM v_emp THEN RAISE EXCEPTION 'PORTAL_LINK_REFUSED: rezervare' USING ERRCODE = 'PT409'; END IF;
  -- deja legat (de acest RPC sau de trigger): raspuns idempotent, nimic scris; finalizarea o face fn_portal_cont_finalizeaza
  IF r.stare IN ('creat', 'finalizat') THEN
    RETURN jsonb_build_object('provisioning_id', r.provisioning_id, 'auth_user_id', r.auth_user_id, 'stare', r.stare);
  END IF;
  IF r.stare IS DISTINCT FROM 'rezervat' OR r.auth_user_id IS NOT NULL THEN
    RAISE EXCEPTION 'PORTAL_LINK_REFUSED: stare' USING ERRCODE = 'PT409';
  END IF;
  -- fisa: aceleasi conditii ca ramura teren din handle_new_user
  IF public.fn_portal_angajat_eligibil(v_emp) IS NOT TRUE
     OR EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.employee_id = v_emp)
     OR EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.employee_id = v_emp) THEN
    RAISE EXCEPTION 'PORTAL_LINK_REFUSED: fisa' USING ERRCODE = 'PT409';
  END IF;
  -- contul: DOAR prin emailul rezervarii (rezervat cand nu exista in Auth; GoTrue il pastreaza unic), fara lista de utilizatori
  SELECT array_agg(au.id ORDER BY au.id) INTO v_ids FROM auth.users au WHERE lower(au.email) = r.email_calculat;
  IF v_ids IS NULL THEN RAISE EXCEPTION 'PORTAL_LINK_NO_ACCOUNT' USING ERRCODE = 'PT404'; END IF;
  IF cardinality(v_ids) <> 1 THEN RAISE EXCEPTION 'PORTAL_LINK_REFUSED: cont' USING ERRCODE = 'PT409'; END IF;
  SELECT au.id, au.email, au.raw_app_meta_data, au.banned_until, au.last_sign_in_at INTO u FROM auth.users au WHERE au.id = v_ids[1] FOR UPDATE;
  IF NOT FOUND OR u.email IS DISTINCT FROM r.email_calculat
     OR u.raw_app_meta_data -> 'tip_cont' IS DISTINCT FROM to_jsonb('teren'::text)
     OR u.raw_app_meta_data -> 'employee_id' IS DISTINCT FROM to_jsonb(r.employee_id::text)
     OR u.raw_app_meta_data -> 'provisioning_id' IS DISTINCT FROM to_jsonb(r.provisioning_id::text)
     OR (u.banned_until IS NOT NULL AND u.banned_until > now()) OR u.last_sign_in_at IS NOT NULL THEN
    RAISE EXCEPTION 'PORTAL_LINK_REFUSED: cont' USING ERRCODE = 'PT409';
  END IF;
  -- clasificarea: exact cea scrisa de ramura ERP a lui handle_new_user (nimeni nu a aprobat / reclasificat contul)
  SELECT * INTO t FROM public.conturi_tip ct WHERE ct.auth_user_id = u.id FOR UPDATE;
  IF NOT FOUND OR t.tip IS DISTINCT FROM 'neaprobat' OR t.sursa IS DISTINCT FROM 'cont_nou_e1_1b' OR t.clasificat_de IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = u.id) THEN
    RAISE EXCEPTION 'PORTAL_LINK_REFUSED: clasificare' USING ERRCODE = 'PT409';
  END IF;
  -- r2 (L01): drepturile pe module se serializeaza cu legarea. SHARE pe user_module_access INAINTEA profilului (aceeasi ordine ca o
  -- acordare: INSERT in user_module_access, apoi verificarea FK pe profil): o acordare in curs = asteptam COMMIT-ul ei si verificarea
  -- de mai jos (instructiune noua, fotografie noua) o vede; o acordare pornita dupa = asteapta COMMIT-ul legarii. Un modul acordat DUPA
  -- legare lasa contul fara acces: fn_portal_cont_finalizeaza refuza (conturi_teren ramane 'in_creare') si hook-ul nu emite token.
  LOCK TABLE public.user_module_access IN SHARE MODE;
  SELECT pf.id, pf.email, pf.role, pf.employee_id, pf.is_owner, to_jsonb(pf) AS j INTO p FROM public.profiles pf WHERE pf.id = u.id FOR UPDATE;
  IF NOT FOUND OR p.role IS DISTINCT FROM 'in_asteptare' OR p.employee_id IS NOT NULL OR p.is_owner IS TRUE
     OR p.email IS DISTINCT FROM u.email::text
     -- r2: niciun drept special (can_*) si niciun marcaj de cont pe profil: ramura ERP le lasa implicite, ca si ramura teren
     OR EXISTS (SELECT 1 FROM jsonb_each(p.j) f WHERE f.key LIKE 'can\_%' AND f.value IS DISTINCT FROM 'false'::jsonb AND f.value IS DISTINCT FROM 'null'::jsonb)
     OR p.j ->> 'tip_cont' IS NOT NULL
     -- r2: nicio sesiune / token de reimprospatare (pe langa last_sign_in_at)
     OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = u.id)
     OR EXISTS (SELECT 1 FROM auth.refresh_tokens rt WHERE rt.user_id = u.id::text)
     OR EXISTS (SELECT 1 FROM public.user_module_access a WHERE a.profile_id = u.id)
     OR EXISTS (SELECT 1 FROM public.conturi_inchideri_jurnal j WHERE j.profile_id = u.id)
     OR EXISTS (SELECT 1 FROM public.portal_provisioning z WHERE z.auth_user_id = u.id) THEN
    RAISE EXCEPTION 'PORTAL_LINK_REFUSED: profil' USING ERRCODE = 'PT409';
  END IF;
  -- starea ramurii teren din handle_new_user (20261119a), in aceeasi ordine: conturi_tip -> conturi_teren -> profiles -> rezervarea
  UPDATE public.conturi_tip SET tip = 'teren', sursa = 'provisioning_e1_1b', clasificat_de = r.cerut_de, clasificat_la = now()
   WHERE auth_user_id = u.id AND tip = 'neaprobat' AND sursa = 'cont_nou_e1_1b' AND clasificat_de IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'PORTAL_LINK_CONFLICT' USING ERRCODE = 'PT409'; END IF;
  INSERT INTO public.conturi_teren (auth_user_id, employee_id, stare, provisioning_id) VALUES (u.id, v_emp, 'in_creare', r.provisioning_id);
  UPDATE public.profiles SET name = v_nume, role = 'teren', employee_id = v_emp
   WHERE id = u.id AND role = 'in_asteptare' AND employee_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'PORTAL_LINK_CONFLICT' USING ERRCODE = 'PT409'; END IF;
  UPDATE public.portal_provisioning SET stare = 'creat', auth_user_id = u.id
   WHERE provisioning_id = r.provisioning_id AND stare = 'rezervat' AND auth_user_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'PORTAL_LINK_CONFLICT' USING ERRCODE = 'PT409'; END IF;
  -- postconditia = preconditia lui fn_portal_cont_finalizeaza pentru 'creat'
  IF NOT EXISTS (SELECT 1 FROM public.portal_provisioning z
       JOIN public.conturi_tip ct ON ct.auth_user_id = z.auth_user_id AND ct.tip = 'teren'
       JOIN public.conturi_teren c ON c.auth_user_id = z.auth_user_id AND c.employee_id = z.employee_id
        AND c.provisioning_id = z.provisioning_id AND c.stare = 'in_creare'
       JOIN public.profiles pf ON pf.id = z.auth_user_id AND pf.role = 'teren' AND pf.employee_id = z.employee_id
      WHERE z.provisioning_id = r.provisioning_id AND z.auth_user_id = u.id AND z.stare = 'creat' AND pf.is_owner IS NOT TRUE)
     OR EXISTS (SELECT 1 FROM public.user_module_access a WHERE a.profile_id = u.id) THEN
    RAISE EXCEPTION 'PORTAL_LINK_POSTCONDITION';
  END IF;
  RETURN jsonb_build_object('provisioning_id', r.provisioning_id, 'auth_user_id', u.id, 'stare', 'creat');
END $fn$;

-- --- 2. Poarta leaga (INVOKER, o ruleaza doar postgres: migrarea, revenirea, coordonatoarea) ---------------------------------------
CREATE FUNCTION public.fn_portal_porti_lipsa_leaga() RETURNS text[]
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $fn$
DECLARE
  v text[]; v_acl text[];
  -- C_AMPRENTE_LEAGA inceput
  c_leaga CONSTANT text := 'fed36e024a2a3255fe3fc03368405ad4';
  c_poarta_co CONSTANT text := '5db1ded15816e99b947a5bbb91eb67bf';
  -- C_AMPRENTE_LEAGA sfarsit
BEGIN
  v := public.fn_portal_porti_lipsa_co();
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_co()'))
       IS DISTINCT FROM c_poarta_co THEN
    v := array_append(v, 'leaga amprenta:public.fn_portal_porti_lipsa_co()');
  END IF;
  -- functia noua: corp | DEFINER | proprietar | configuratie | volatilitate (formula portilor F1c / co)
  IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                 || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
        FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_cont_leaga(uuid)')) IS DISTINCT FROM c_leaga THEN
    v := array_append(v, 'leaga amprenta:public.fn_portal_cont_leaga(uuid)');
  END IF;
  -- EXECUTE exact {postgres, service_role}, acordat de postgres, fara optiune de transmitere (fara PUBLIC / anon / authenticated / teren)
  SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
    SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
           || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
      FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = to_regprocedure('public.fn_portal_cont_leaga(uuid)')) q;
  IF v_acl IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false', 'service_role|postgres|EXECUTE|false']::text[] THEN
    v := array_append(v, 'leaga functie:public.fn_portal_cont_leaga(uuid)');
  END IF;
  SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
    SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
           || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
      FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_leaga()')) q;
  IF v_acl IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false']::text[]
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_porti_lipsa_leaga()') AND NOT p.prosecdef
                      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']) THEN
    v := array_append(v, 'leaga functie:public.fn_portal_porti_lipsa_leaga()');
  END IF;
  RETURN v;
END $fn$;

-- --- 3. Drepturile (Supabase da implicit EXECUTE la anon / authenticated / service_role: se retrag explicit) ------------------------
REVOKE ALL ON FUNCTION public.fn_portal_cont_leaga(uuid) FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT EXECUTE ON FUNCTION public.fn_portal_cont_leaga(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.fn_portal_porti_lipsa_leaga() FROM PUBLIC, anon, authenticated, service_role, teren;

-- --- 4. Postconditii ----------------------------------------------------------------------------------------------------------
DO $post$
DECLARE v_dupa text[];
  c_leaga CONSTANT text := 'fed36e024a2a3255fe3fc03368405ad4';
BEGIN
  IF (SELECT md5(replace(p.prosrc, chr(13), '') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) || '|'
                 || coalesce(p.proconfig::text, '') || '|' || p.provolatile::text)
        FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_portal_cont_leaga(uuid)')) IS DISTINCT FROM c_leaga
     OR has_function_privilege('anon', 'public.fn_portal_cont_leaga(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_portal_cont_leaga(uuid)', 'EXECUTE')
     OR has_function_privilege('teren', 'public.fn_portal_cont_leaga(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.fn_portal_cont_leaga(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION '20270317a post: fn_portal_cont_leaga nu are amprenta / drepturile asteptate';
  END IF;
  -- poarta leaga dupa = poarta co dinainte (functia noua acceptata EXACT, nimic relaxat); poarta co si poarta 1b neschimbate
  v_dupa := public.fn_portal_porti_lipsa_leaga();
  IF coalesce(array_to_string(v_dupa, chr(30)), 'NULL') IS DISTINCT FROM current_setting('gazpet.leaga_porti_co', true) THEN
    RAISE EXCEPTION '20270317a post: poarta leaga difera de poarta co dinainte: %', array_to_string(v_dupa, '; ');
  END IF;
  IF coalesce(array_to_string(public.fn_portal_porti_lipsa_co(), chr(30)), 'NULL') IS DISTINCT FROM current_setting('gazpet.leaga_porti_co', true)
     OR coalesce(array_to_string(public.fn_portal_porti_lipsa_1b(), chr(30)), 'NULL') IS DISTINCT FROM current_setting('gazpet.leaga_porti_1b', true) THEN
    RAISE EXCEPTION '20270317a post: poarta co / poarta 1b s-au schimbat';
  END IF;
  -- restul schemei public (functii, trigger-e din public si auth, tabele) = exact cel dinainte, fara cele doua functii noi
  IF (SELECT md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind),
        ',' ORDER BY p.oid::regprocedure::text COLLATE "C"))
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
          AND p.oid IS DISTINCT FROM to_regprocedure('public.fn_portal_cont_leaga(uuid)')
          AND p.oid IS DISTINCT FROM to_regprocedure('public.fn_portal_porti_lipsa_leaga()'))
    || (SELECT md5(string_agg(concat_ws(':', t.tgrelid::regclass::text || '.' || t.tgname, t.tgtype, t.tgenabled, t.tgfoid::regprocedure::text),
        ',' ORDER BY t.tgrelid::regclass::text COLLATE "C", t.tgname COLLATE "C"))
        FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace IN ('public'::regnamespace, 'auth'::regnamespace) AND NOT t.tgisinternal)
    || (SELECT md5(string_agg(concat_ws(':', c.relname, c.relkind, coalesce(c.relacl::text, '-'), c.relrowsecurity, pg_get_userbyid(c.relowner)),
        ',' ORDER BY c.relname COLLATE "C")) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace)
     IS DISTINCT FROM current_setting('gazpet.leaga_alte', true) THEN
    RAISE EXCEPTION '20270317a post: alte functii / trigger-e / tabele s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270317a_portal_cont_leaga:' || txid_current() THEN
    RAISE EXCEPTION '20270317a: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.leaga_porti_co', '', true);
  PERFORM set_config('gazpet.leaga_porti_1b', '', true);
  PERFORM set_config('gazpet.leaga_alte', '', true);
END $post$;
