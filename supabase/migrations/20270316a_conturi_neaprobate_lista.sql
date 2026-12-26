-- Version 20270316100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270316a - Conturi ERP de aprobat: lista pentru ecranul owner-ului (Administrare -> Conturi de aprobat), DOAR CITIRE.
--   De ce: hook-ul de logare (fn_auth_token_hook) refuza orice cont fara clasificarea 'erp' in conturi_tip ('neaprobat' sau fara rand).
--   Aprobarea exista (fn_cont_aproba_erp, doar owner), dar conturi_tip / auth.users nu sunt citibile de client (nici de owner), deci ecranul
--   nu poate sti ce conturi asteapta. Functia de mai jos le listeaza.
-- Ce face (o tranzactie; o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   * fn_conturi_neaprobate() NOUA: STABLE, SECURITY DEFINER, search_path fix, fara parametri (L08: identitatea = auth.uid(); NULL sau
--     ne-owner = 42501 PORTAL_ACCESS_DENIED, nu lista goala - L18). Intoarce conturile pe care hook-ul le refuza azi (conturi_tip 'neaprobat'
--     sau fara rand), FARA conturile de teren (conturi_teren, app_metadata tip_cont = 'teren', rol 'teren', domeniul teren.gazpet.ro):
--     id, nume, mail, rolul de azi, creat la, ultima intrare, suspendat (ban activ) / inchis (inchidere nerestaurata), are profil, clasificat,
--     aprobabil = aceleasi conditii pe care fn_cont_aproba_erp le cere tintei (L19; paritatea e testata in scripts/pglite/test_conturi_neaprobate_local.mjs).
--   * EXECUTE: doar authenticated (PUBLIC / anon / service_role / teren fara).
-- NU face: nicio scriere, niciun drept pe tabele, nimic pe hook, pe fn_cont_aproba_erp sau pe portile portalului (functia nu e executabila
--   prin PUBLIC si nici de teren). Fara lock-uri pe tabele (doar citire; L06 n/a).
-- Fisa a-e: (a) citeste mailul / numele conturilor (date, afisate doar owner-ului); (b) nu scrie nimic; (c) DEFINER postgres, necesar ca sa
--   citeasca auth.users / conturi_tip (fara drept client); (d) doar owner-ul (is_owner in profiles, verificat in functie); (e) aprobarea
--   ramane fn_cont_aproba_erp, cu confirmarea owner-ului in ecran.
-- Revenire: supabase/revenire/20270316a_conturi_neaprobate_lista_ROLLBACK.sql (sterge functia, dupa ce verifica ca e exact cea livrata).
-- IZO_PORTI: nu atinge niciun obiect amprentat de portile Izometrie (fara izo / executie_*, fara SQL dinamic, fara storage).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270316a_conturi_neaprobate_lista:' || txid_current() THEN
    RAISE EXCEPTION '20270316a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270316a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270316a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $pre$ BEGIN
  IF to_regclass('public.conturi_tip') IS NULL OR to_regclass('public.conturi_teren') IS NULL
     OR to_regclass('public.conturi_inchideri_jurnal') IS NULL OR to_regclass('public.profiles') IS NULL
     OR to_regprocedure('public.fn_cont_aproba_erp(uuid, text)') IS NULL THEN
    RAISE EXCEPTION '20270316a: lipsesc obiectele portalului (conturi_tip / conturi_teren / fn_cont_aproba_erp) - nimic schimbat';
  END IF;
  IF to_regprocedure('public.fn_conturi_neaprobate()') IS NOT NULL THEN
    RAISE EXCEPTION '20270316a: fn_conturi_neaprobate exista deja (a doua aplicare?) - nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'teren') THEN
    RAISE EXCEPTION '20270316a: rolul teren lipseste - nimic schimbat';
  END IF;
END $pre$;

CREATE FUNCTION public.fn_conturi_neaprobate()
RETURNS TABLE(auth_user_id uuid, nume text, email text, rol text, creat_la timestamptz, ultima_intrare timestamptz,
  suspendat boolean, inchis boolean, are_profil boolean, clasificat boolean, aprobabil boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE v_uid uuid := auth.uid();
BEGIN
  -- aceeasi poarta ca fn_cont_aproba_erp (owner din profiles, identitatea = auth.uid())
  IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = v_uid AND pr.is_owner IS TRUE) THEN
    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT u.id, p.name::text, coalesce(u.email::text, p.email::text), p.role::text, u.created_at, u.last_sign_in_at,
         (u.banned_until IS NOT NULL AND u.banned_until > now()),
         EXISTS (SELECT 1 FROM public.conturi_inchideri_jurnal j WHERE j.profile_id = u.id AND j.restaurat_la IS NULL),
         p.id IS NOT NULL,
         t.auth_user_id IS NOT NULL,
         -- conditiile tintei din fn_cont_aproba_erp: profil existent, rol 'in_asteptare' SAU clasificare 'neaprobat' (niciodata NULL, L18)
         (p.id IS NOT NULL AND (p.role IS NOT DISTINCT FROM 'in_asteptare' OR t.tip IS NOT DISTINCT FROM 'neaprobat'))
    FROM auth.users u
    LEFT JOIN public.conturi_tip t ON t.auth_user_id = u.id
    LEFT JOIN public.profiles p ON p.id = u.id
   WHERE (t.auth_user_id IS NULL OR t.tip = 'neaprobat')
     AND NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = u.id)
     AND (u.raw_app_meta_data ->> 'tip_cont') IS DISTINCT FROM 'teren'
     AND p.role IS DISTINCT FROM 'teren'
     AND lower(split_part(coalesce(u.email::text, ''), '@', 2)) IS DISTINCT FROM 'teren.gazpet.ro'
   ORDER BY u.created_at, u.id;
END $fn$;
REVOKE ALL ON FUNCTION public.fn_conturi_neaprobate() FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT EXECUTE ON FUNCTION public.fn_conturi_neaprobate() TO authenticated;

DO $post$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_conturi_neaprobate()'::regprocedure
                   AND p.prosecdef AND p.provolatile = 's' AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     -- ACL EXACT: doar owner-ul postgres si authenticated, fara PUBLIC si fara optiune de transmitere (aceeasi forma ca in revenire)
     OR (SELECT array_agg(g.x ORDER BY g.x COLLATE "C") FROM (SELECT pg_get_userbyid(a.grantor) || '>'
             || CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END || ':' || a.privilege_type || ':' || a.is_grantable AS x
           FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = 'public.fn_conturi_neaprobate()'::regprocedure) g)
        IS DISTINCT FROM ARRAY['postgres>authenticated:EXECUTE:false', 'postgres>postgres:EXECUTE:false']
     OR NOT has_function_privilege('authenticated', 'public.fn_conturi_neaprobate()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_conturi_neaprobate()', 'EXECUTE')
     OR has_function_privilege('teren', 'public.fn_conturi_neaprobate()', 'EXECUTE') THEN
    RAISE EXCEPTION '20270316a: postconditia (DEFINER / STABLE / search_path / EXECUTE doar authenticated) nu e indeplinita';
  END IF;
END $post$;
