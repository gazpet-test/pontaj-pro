-- REVENIRE 20270304a_hr_cereri_concediu_securizare. Versiunea 20270304100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- ATENTIE la ordine: INTAI se repune ecranul vechi (TabConcedii.jsx dinainte, care scrie direct in tabel), ABIA APOI revenirea BD:
--   ecranul nou cheama RPC-urile pe care revenirea le scoate.
-- Pune inapoi EXACT starea citita pe productie 19.12.2026: politicile hr_cereri_sel (SELECT), hr_cereri_upd (UPDATE), hr_cereri_ins (INSERT),
--   toate TO authenticated cu auth.uid() IS NOT NULL (INSERT cu WITH CHECK), si drepturile authenticated INSERT, SELECT, UPDATE, DELETE,
--   REFERENCES, TRIGGER (fara TRUNCATE / MAINTAIN). Scoate politica noua, RPC-urile, validarea interna si predicatul HR.
-- Jurnalul: gol = se sterge (tabel + functia trigger-ului); cu randuri = se PASTREAZA, redenumit hr_cereri_concediu_jurnal_arhiva_20270304a
--   (index-ul, secventa si functia trigger-ului redenumite la fel, ca reaplicarea sa nu se ciocneasca de nume), fara politica (citire doar
--   proprietarul), append-only in continuare. O arhiva existenta deja (a doua revenire cu date) = refuz, nimic schimbat.
-- Datele cererilor NU se ating (ce au scris RPC-urile ramane).
-- L14: LOCK pe tabele INAINTEA verificarii starii; orice abatere de la starea pusa de migrare (politici / drepturi / functii schimbate
--   ulterior) = refuz, nimic schimbat. Ordinea lock-urilor (L06) = a RPC-urilor: hr_cereri_concediu -> hr_cereri_concediu_jurnal.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270304a_hr_cereri_concediu_securizare_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270304a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270304a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF to_regclass('public.hr_cereri_concediu') IS NULL OR to_regclass('public.hr_cereri_concediu_jurnal') IS NULL
     OR to_regprocedure('public.fn_concediu_este_hr(uuid)') IS NULL OR to_regprocedure('public.fn_concediu_jurnal_doar_adaugare()') IS NULL
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 15) = 'fn_concediu_hr_') <> 8 THEN
    RAISE EXCEPTION '20270304a revenire: starea nu e cea pusa de migrare; nimic schimbat';
  END IF;
END $garda$;

LOCK TABLE public.hr_cereri_concediu, public.hr_cereri_concediu_jurnal IN ACCESS EXCLUSIVE MODE;

DO $pre$
DECLARE v_f text;
BEGIN
  -- politica pusa de migrare, exact (si nimic altceva)
  IF (SELECT string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':'
                        || coalesce((SELECT string_agg(r::regrole::text, '+') FROM unnest(p.polroles) r), '-') || ':'
                        || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',')
        FROM pg_policy p WHERE p.polrelid = 'public.hr_cereri_concediu'::regclass)
     IS DISTINCT FROM 'hr_cereri_sel_hr:r:true:authenticated:( SELECT fn_concediu_este_hr() AS fn_concediu_este_hr):-' THEN
    RAISE EXCEPTION '20270304a revenire: politicile hr_cereri_concediu nu sunt cele puse de migrare; nimic schimbat';
  END IF;
  -- drepturile clientilor puse de migrare: authenticated doar SELECT; anon / PUBLIC nimic; fara drepturi pe coloane
  IF (SELECT string_agg(s.k, ',' ORDER BY s.k COLLATE "C") FROM (
        SELECT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE x.grantee::regrole::text END || '=' || x.privilege_type || ':' || x.is_grantable::text AS k
          FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x
         WHERE c.oid = 'public.hr_cereri_concediu'::regclass AND (x.grantee = 0 OR x.grantee IN ('anon'::regrole, 'authenticated'::regrole))) s)
     IS DISTINCT FROM 'authenticated=SELECT:false'
     OR EXISTS (SELECT 1 FROM pg_attribute a, aclexplode(a.attacl) x WHERE a.attrelid = 'public.hr_cereri_concediu'::regclass AND a.attacl IS NOT NULL
                  AND (x.grantee = 0 OR x.grantee IN ('anon'::regrole, 'authenticated'::regrole))) THEN
    RAISE EXCEPTION '20270304a revenire: drepturile pe hr_cereri_concediu nu sunt cele puse de migrare; nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.hr_cereri_concediu'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity) THEN
    RAISE EXCEPTION '20270304a revenire: RLS pe hr_cereri_concediu nu e cel pus de migrare; nimic schimbat';
  END IF;
  -- functiile puse de migrare: inca DEFINER ale lui postgres (o functie inlocuita ulterior = refuz, nu se sterge orbeste)
  FOREACH v_f IN ARRAY ARRAY['public.fn_concediu_este_hr(uuid)', 'public.fn_concediu_hr_creeaza(integer,date,date,integer,text,uuid,text)',
      'public.fn_concediu_hr_semneaza(bigint,text)', 'public.fn_concediu_hr_respinge(bigint,text)', 'public.fn_concediu_hr_actualizeaza_perioada(bigint,date,date,integer)',
      'public.fn_concediu_hr_seteaza_fisier(bigint,text,text)', 'public.fn_concediu_hr_sterge(bigint)', 'public.fn_concediu_hr_sterge_import_esuat(bigint)'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(v_f) AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres') THEN
      RAISE EXCEPTION '20270304a revenire: % lipseste sau nu mai e cea pusa de migrare; nimic schimbat', v_f;
    END IF;
  END LOOP;
  IF to_regprocedure('public.fn_concediu_hr_valideaza_perioada(date,date,integer)') IS NULL THEN
    RAISE EXCEPTION '20270304a revenire: fn_concediu_hr_valideaza_perioada lipseste; nimic schimbat';
  END IF;
  -- jurnalul (r1 Jakarinos): o arhiva pastrata trebuie sa ramana append-only si inchisa clientilor -> starea pusa de migrare, exact:
  -- RLS + politica unica, cele doua trigger-e active, functia lor neschimbata (corp, INVOKER, proprietar), drepturile clientilor
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.hr_cereri_concediu_jurnal'::regclass AND c.relkind = 'r' AND c.relrowsecurity
                   AND pg_get_userbyid(c.relowner) = 'postgres')
     OR (SELECT string_agg(p.polname || ':' || p.polcmd::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',')
           FROM pg_policy p WHERE p.polrelid = 'public.hr_cereri_concediu_jurnal'::regclass)
        IS DISTINCT FROM 'hr_cereri_jurnal_sel_hr:r:( SELECT fn_concediu_este_hr() AS fn_concediu_este_hr):-'
     OR (SELECT string_agg(s.k, ',' ORDER BY s.k COLLATE "C") FROM (
           SELECT t.tgname || ':' || t.tgtype || ':' || t.tgenabled::text || ':' || t.tgfoid::regproc::text AS k
             FROM pg_trigger t WHERE t.tgrelid = 'public.hr_cereri_concediu_jurnal'::regclass AND NOT t.tgisinternal) s)
        IS DISTINCT FROM 'hr_cereri_jurnal_doar_adaugare:27:O:fn_concediu_jurnal_doar_adaugare,hr_cereri_jurnal_fara_golire:34:O:fn_concediu_jurnal_doar_adaugare'
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_concediu_jurnal_doar_adaugare()') AND NOT p.prosecdef
                      AND pg_get_userbyid(p.proowner) = 'postgres' AND md5(replace(p.prosrc, chr(13), '')) = '8b2a94e69c73aaefede935fe4b344fd5')
     OR (SELECT string_agg(s.k, ',' ORDER BY s.k COLLATE "C") FROM (
           SELECT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE x.grantee::regrole::text END || '=' || x.privilege_type || ':' || x.is_grantable::text AS k
             FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x
            WHERE c.oid = 'public.hr_cereri_concediu_jurnal'::regclass
              AND (x.grantee = 0 OR x.grantee IN ('anon'::regrole, 'authenticated'::regrole, 'service_role'::regrole))) s)
        IS DISTINCT FROM 'authenticated=SELECT:false'
     OR EXISTS (SELECT 1 FROM pg_attribute a, aclexplode(a.attacl) x WHERE a.attrelid = 'public.hr_cereri_concediu_jurnal'::regclass AND a.attacl IS NOT NULL
                  AND (x.grantee = 0 OR x.grantee IN ('anon'::regrole, 'authenticated'::regrole, 'service_role'::regrole))) THEN
    RAISE EXCEPTION '20270304a revenire: jurnalul nu mai e cel pus de migrare (politica / trigger-e append-only / drepturi); nimic schimbat';
  END IF;
  -- predicatul HR nu e folosit de altceva decat de cele doua politici ale migrarii (altfel scoaterea lui ar rupe un obiect strain)
  IF EXISTS (SELECT 1 FROM pg_policy p WHERE p.polname NOT IN ('hr_cereri_sel_hr', 'hr_cereri_jurnal_sel_hr')
               AND (coalesce(pg_get_expr(p.polqual, p.polrelid), '') ~ 'fn_concediu_este_hr' OR coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') ~ 'fn_concediu_este_hr'))
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.prosrc ~ 'fn_concediu_este_hr' AND left(p.proname, 15) <> 'fn_concediu_hr_') THEN
    RAISE EXCEPTION '20270304a revenire: fn_concediu_este_hr e folosit de obiecte din afara migrarii; nimic schimbat';
  END IF;
  -- arhiva unei reveniri anterioare cu date: nu se suprascrie
  IF to_regclass('public.hr_cereri_concediu_jurnal_arhiva_20270304a') IS NOT NULL
     OR to_regprocedure('public.fn_concediu_jurnal_doar_adaugare_arhiva_20270304a()') IS NOT NULL THEN
    RAISE EXCEPTION '20270304a revenire: exista deja o arhiva a jurnalului (revenire anterioara cu date) - decizie separata; nimic schimbat';
  END IF;
END $pre$;

-- --- politicile si drepturile vechi, exact --------------------------------------------------------------------------------------
DROP POLICY hr_cereri_sel_hr ON public.hr_cereri_concediu;
CREATE POLICY hr_cereri_ins ON public.hr_cereri_concediu FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY hr_cereri_sel ON public.hr_cereri_concediu FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY hr_cereri_upd ON public.hr_cereri_concediu FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL);
GRANT INSERT, SELECT, UPDATE, DELETE, REFERENCES, TRIGGER ON public.hr_cereri_concediu TO authenticated;

-- --- RPC-urile si validarea interna ---------------------------------------------------------------------------------------------
DROP FUNCTION public.fn_concediu_hr_creeaza(integer, date, date, integer, text, uuid, text);
DROP FUNCTION public.fn_concediu_hr_semneaza(bigint, text);
DROP FUNCTION public.fn_concediu_hr_respinge(bigint, text);
DROP FUNCTION public.fn_concediu_hr_actualizeaza_perioada(bigint, date, date, integer);
DROP FUNCTION public.fn_concediu_hr_seteaza_fisier(bigint, text, text);
DROP FUNCTION public.fn_concediu_hr_sterge(bigint);
DROP FUNCTION public.fn_concediu_hr_sterge_import_esuat(bigint);
DROP FUNCTION public.fn_concediu_hr_valideaza_perioada(date, date, integer);

-- --- jurnalul: sters daca e gol, altfel pastrat ca arhiva (doar proprietarul il citeste) --------------------------------------------
DO $jurnal$
DECLARE v_seq text := pg_get_serial_sequence('public.hr_cereri_concediu_jurnal', 'id');
BEGIN
  DROP POLICY hr_cereri_jurnal_sel_hr ON public.hr_cereri_concediu_jurnal;
  IF NOT EXISTS (SELECT 1 FROM public.hr_cereri_concediu_jurnal) THEN
    DROP TABLE public.hr_cereri_concediu_jurnal;
    DROP FUNCTION public.fn_concediu_jurnal_doar_adaugare();
  ELSE
    REVOKE ALL ON TABLE public.hr_cereri_concediu_jurnal FROM PUBLIC, anon, authenticated, service_role;
    ALTER TABLE public.hr_cereri_concediu_jurnal RENAME TO hr_cereri_concediu_jurnal_arhiva_20270304a;
    ALTER INDEX public.hr_cereri_concediu_jurnal_pkey RENAME TO hr_cereri_concediu_jurnal_arhiva_20270304a_pkey;
    ALTER INDEX public.ix_hccj_cerere RENAME TO ix_hccj_arhiva_20270304a_cerere;
    IF v_seq IS DISTINCT FROM 'public.hr_cereri_concediu_jurnal_id_seq' THEN
      RAISE EXCEPTION '20270304a revenire: secventa jurnalului nu e cea creata de migrare (%)', v_seq;
    END IF;
    ALTER SEQUENCE public.hr_cereri_concediu_jurnal_id_seq RENAME TO hr_cereri_concediu_jurnal_arhiva_20270304a_id_seq;
    ALTER FUNCTION public.fn_concediu_jurnal_doar_adaugare() RENAME TO fn_concediu_jurnal_doar_adaugare_arhiva_20270304a;
    RAISE NOTICE '20270304a revenire: jurnalul are randuri - pastrat ca public.hr_cereri_concediu_jurnal_arhiva_20270304a';
  END IF;
END $jurnal$;

DROP FUNCTION public.fn_concediu_este_hr(uuid);

DO $post$ BEGIN
  IF (SELECT string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':'
                        || coalesce((SELECT string_agg(r::regrole::text, '+') FROM unnest(p.polroles) r), '-') || ':'
                        || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',' ORDER BY p.polname COLLATE "C")
        FROM pg_policy p WHERE p.polrelid = 'public.hr_cereri_concediu'::regclass)
     IS DISTINCT FROM 'hr_cereri_ins:a:true:authenticated:-:(auth.uid() IS NOT NULL),hr_cereri_sel:r:true:authenticated:(auth.uid() IS NOT NULL):-,hr_cereri_upd:w:true:authenticated:(auth.uid() IS NOT NULL):-' THEN
    RAISE EXCEPTION '20270304a revenire post: politicile vechi';
  END IF;
  IF (SELECT string_agg(s.k, ',' ORDER BY s.k COLLATE "C") FROM (
        SELECT CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE x.grantee::regrole::text END || '=' || x.privilege_type || ':' || x.is_grantable::text AS k
          FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) x
         WHERE c.oid = 'public.hr_cereri_concediu'::regclass AND (x.grantee = 0 OR x.grantee IN ('anon'::regrole, 'authenticated'::regrole))) s)
     IS DISTINCT FROM 'authenticated=DELETE:false,authenticated=INSERT:false,authenticated=REFERENCES:false,authenticated=SELECT:false,authenticated=TRIGGER:false,authenticated=UPDATE:false' THEN
    RAISE EXCEPTION '20270304a revenire post: drepturile vechi ale authenticated';
  END IF;
  IF to_regprocedure('public.fn_concediu_este_hr(uuid)') IS NOT NULL OR to_regclass('public.hr_cereri_concediu_jurnal') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 15) = 'fn_concediu_hr_')
     OR to_regprocedure('public.fn_concediu_jurnal_doar_adaugare()') IS NOT NULL THEN
    RAISE EXCEPTION '20270304a revenire post: obiectele migrarii inca exista';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.hr_cereri_concediu'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity) THEN
    RAISE EXCEPTION '20270304a revenire post: RLS';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270304a_hr_cereri_concediu_securizare_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270304a revenire: garda finala invalida';
  END IF;
END $post$;
