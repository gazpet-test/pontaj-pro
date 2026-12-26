-- Proba pe CLONA pentru 20270317a (legarea contului teren dupa createUser). O ruleaza sesiunea coordonatoare, DOAR pe clona, DUPA
-- aplicarea migrarii prin runner (apply -> revenire -> re-apply, ca de obicei). NU pe productie.
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270317a_portal_cont_leaga_clona.sql
-- Tot ce scrie e intr-O tranzactie ANULATA la final (ROLLBACK): clona ramane cum era. Nu depinde de CRLF / BOM (doar ASCII, fara \ir).
-- Ce dovedeste: contul fisei de test 194 ("TEST MILOI PORTAL") in starea lasata de GoTrue (conturi_tip 'neaprobat', profil
--   'in_asteptare', rezervare 'rezervat') se leaga si se finalizeaza cu functiile livrate; abaterile (alt angajat in metadate / cont
--   logat / clasificare din alta sursa) sunt refuzate fara urme. Doua moduri, alese singur:
--   reluare  = clona luata DUPA repetitie: se reia exact contul ramas blocat;
--   sintetic = clona mai veche: rezervare prin fn_portal_cont_pregateste (JWT de owner) + cont creat in ordinea GoTrue reala
--              (INSERT fara metadate, apoi UPDATE), cu trigger-ul real al clonei.
--   Apelurile: SET LOCAL ROLE service_role, fara claims JWT (calea "conexiune directa" a trigger-elor de pe profiles; calea
--   PostgREST e acoperita de proba PGlite, care ruleaza si acest fisier in ambele moduri + 4 mutanti).
-- Iesirea: randuri "OK ..." si, la final, "PROBA_20270317a_GATA"; orice abatere = EXCEPTION (ON_ERROR_STOP) si ROLLBACK.
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = public, pg_temp;

-- 0. preconditii: migrarea aplicata, corpurile de care depinde (aceleasi md5 ca in preflight), rezervarea deschisa a fisei 194
DO $pre$
DECLARE v_pid uuid; v_n integer;
BEGIN
  IF to_regprocedure('public.fn_portal_cont_leaga(uuid)') IS NULL OR to_regprocedure('public.fn_portal_porti_lipsa_leaga()') IS NULL THEN
    RAISE EXCEPTION 'PROBA: 20270317a nu e aplicata pe clona';
  END IF;
  IF (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = 'public.handle_new_user()'::regprocedure) IS DISTINCT FROM '6d4787644eba78dcab1480c8689bb905'
     OR (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = 'public.fn_portal_cont_finalizeaza(uuid)'::regprocedure) IS DISTINCT FROM '7b9a2b7c13d75b954a3f47ba3cbc9b4a' THEN
    RAISE EXCEPTION 'PROBA: handle_new_user / fn_portal_cont_finalizeaza nu sunt in forma 20261119a';
  END IF;
  IF public.fn_portal_porti_lipsa_leaga() IS DISTINCT FROM public.fn_portal_porti_lipsa_co() THEN
    RAISE EXCEPTION 'PROBA: poarta leaga (%) <> poarta co (%)', public.fn_portal_porti_lipsa_leaga(), public.fn_portal_porti_lipsa_co();
  END IF;
  RAISE NOTICE 'OK poarta leaga = poarta co (% intrari)', coalesce(cardinality(public.fn_portal_porti_lipsa_co()), 0);
  SELECT count(*), min(provisioning_id::text)::uuid INTO v_n, v_pid FROM public.portal_provisioning WHERE employee_id = 194 AND stare = 'rezervat';
  IF v_n > 1 THEN RAISE EXCEPTION 'PROBA: fisa 194 are % rezervari deschise', v_n; END IF;
  IF v_n = 0 THEN
    -- clona luata INAINTEA repetitiei: refacem blocajul in ordinea GoTrue reala. Rezervarea = fn_portal_cont_pregateste REAL, cu JWT-ul
    -- unui owner; contul = INSERT in auth.users FARA app_metadata (doar provider-ul), apoi UPDATE cu metadatele, in aceeasi tranzactie,
    -- cu trigger-ul handle_new_user REAL al clonei.
    IF EXISTS (SELECT 1 FROM public.portal_provisioning WHERE employee_id = 194 AND stare IN ('creat', 'finalizat'))
       OR EXISTS (SELECT 1 FROM public.conturi_teren WHERE employee_id = 194) THEN
      RAISE EXCEPTION 'PROBA: fisa 194 are deja cont teren legat pe clona; proba nu are ce dovedi aici';
    END IF;
    PERFORM set_config('request.jwt.claim.sub', (SELECT p.id::text FROM public.profiles p WHERE p.is_owner IS TRUE ORDER BY p.id LIMIT 1), true);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', current_setting('request.jwt.claim.sub'))::text, true);
    SET LOCAL ROLE authenticated;
    v_pid := (public.fn_portal_cont_pregateste(194, gen_random_uuid()) ->> 'provisioning_id')::uuid;
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('request.jwt.claims', '', true);
    PERFORM set_config('proba.uid', gen_random_uuid()::text, true);
    INSERT INTO auth.users(id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, email_confirmed_at, created_at, updated_at)
    SELECT current_setting('proba.uid')::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', pp.email_calculat,
           '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(), now()
      FROM public.portal_provisioning pp WHERE pp.provisioning_id = v_pid;
    UPDATE auth.users SET raw_app_meta_data = raw_app_meta_data
           || jsonb_build_object('tip_cont', 'teren', 'employee_id', '194', 'provisioning_id', v_pid::text), updated_at = now()
     WHERE id = current_setting('proba.uid')::uuid;
    RAISE NOTICE 'OK clona fara blocajul real: rezervare reala + cont creat in ordinea GoTrue (INSERT fara metadate, apoi UPDATE)';
  ELSE
    RAISE NOTICE 'OK clona cu blocajul real al fisei 194 (repetitia din 26.12.2026): se reia exact contul ramas';
  END IF;
  PERFORM set_config('proba.pid', v_pid::text, true);
  -- starea lasata de GoTrue (fara date personale in iesire: doar starile)
  IF NOT EXISTS (SELECT 1 FROM public.portal_provisioning pp JOIN auth.users u ON lower(u.email) = pp.email_calculat
                   JOIN public.conturi_tip t ON t.auth_user_id = u.id AND t.tip = 'neaprobat' AND t.sursa = 'cont_nou_e1_1b'
                   JOIN public.profiles p ON p.id = u.id AND p.role = 'in_asteptare' AND p.employee_id IS NULL
                  WHERE pp.provisioning_id = v_pid AND u.raw_app_meta_data -> 'tip_cont' = to_jsonb('teren'::text)
                    AND u.raw_app_meta_data -> 'employee_id' = to_jsonb('194'::text)
                    AND u.raw_app_meta_data -> 'provisioning_id' = to_jsonb(v_pid::text) AND u.last_sign_in_at IS NULL
                    AND NOT EXISTS (SELECT 1 FROM public.conturi_teren c WHERE c.auth_user_id = u.id)) THEN
    RAISE EXCEPTION 'PROBA: contul fisei 194 nu e in starea gresita asteptata (deja reparat sau altul)';
  END IF;
  RAISE NOTICE 'OK starea de pe productie reprodusa: contul exista cu metadatele teren, clasificat neaprobat, profil in_asteptare, rezervare rezervat';
END $pre$;

-- fotografia tabelelor atinse (pentru "fara urme")
CREATE TEMP TABLE proba_poza ON COMMIT DROP AS
SELECT md5(coalesce((SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.id) FROM auth.users x), '')
  || coalesce((SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.id) FROM public.profiles x), '')
  || coalesce((SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.auth_user_id) FROM public.conturi_tip x), '')
  || coalesce((SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.auth_user_id) FROM public.conturi_teren x), '')
  || coalesce((SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.provisioning_id) FROM public.portal_provisioning x), '')
  || (SELECT count(*) FROM public.conturi_tip_jurnal)::text || '/' || (SELECT count(*) FROM public.portal_provisioning_jurnal)::text) AS m;
CREATE FUNCTION pg_temp.proba_poza() RETURNS text LANGUAGE sql AS $f$
SELECT md5(coalesce((SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.id) FROM auth.users x), '')
  || coalesce((SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.id) FROM public.profiles x), '')
  || coalesce((SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.auth_user_id) FROM public.conturi_tip x), '')
  || coalesce((SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.auth_user_id) FROM public.conturi_teren x), '')
  || coalesce((SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.provisioning_id) FROM public.portal_provisioning x), '')
  || (SELECT count(*) FROM public.conturi_tip_jurnal)::text || '/' || (SELECT count(*) FROM public.portal_provisioning_jurnal)::text) $f$;

-- 1. refuzuri pe contul real (fiecare intr-un savepoint anulat): abaterea pusa ca postgres, apelul ca service_role, refuz PT409 fara urme
CREATE FUNCTION pg_temp.proba_refuz(p_nume text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE v_cod text;
BEGIN
  BEGIN
    SET LOCAL ROLE service_role;
    PERFORM public.fn_portal_cont_leaga(current_setting('proba.pid')::uuid);
    RESET ROLE;
    RAISE EXCEPTION 'PROBA: % - legarea trebuia refuzata', p_nume USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN
    GET STACKED DIAGNOSTICS v_cod = RETURNED_SQLSTATE;
  END;
  RESET ROLE;
  RAISE NOTICE 'OK % = refuz %', p_nume, v_cod;
END $f$;
SAVEPOINT r1;
UPDATE auth.users SET raw_app_meta_data = raw_app_meta_data || '{"employee_id":"195"}'::jsonb
 WHERE lower(email) = (SELECT email_calculat FROM public.portal_provisioning WHERE provisioning_id = current_setting('proba.pid')::uuid);
CREATE TEMP TABLE proba_r1 ON COMMIT DROP AS SELECT pg_temp.proba_poza() AS m;
SELECT pg_temp.proba_refuz('alt angajat in metadate');
DO $c$ BEGIN IF pg_temp.proba_poza() IS DISTINCT FROM (SELECT m FROM proba_r1) THEN RAISE EXCEPTION 'PROBA: urme dupa refuz'; END IF; END $c$;
ROLLBACK TO SAVEPOINT r1;
SAVEPOINT r2;
UPDATE auth.users SET last_sign_in_at = now()
 WHERE lower(email) = (SELECT email_calculat FROM public.portal_provisioning WHERE provisioning_id = current_setting('proba.pid')::uuid);
SELECT pg_temp.proba_refuz('cont deja logat');
ROLLBACK TO SAVEPOINT r2;
SAVEPOINT r3;
UPDATE public.conturi_tip SET sursa = 'reconciliere_e1_1b'
 WHERE auth_user_id = (SELECT u.id FROM auth.users u JOIN public.portal_provisioning pp ON lower(u.email) = pp.email_calculat
                        WHERE pp.provisioning_id = current_setting('proba.pid')::uuid);
SELECT pg_temp.proba_refuz('clasificare din alta sursa');
ROLLBACK TO SAVEPOINT r3;
DO $c$ BEGIN IF pg_temp.proba_poza() IS DISTINCT FROM (SELECT m FROM proba_poza) THEN RAISE EXCEPTION 'PROBA: starea s-a schimbat dupa refuzuri'; END IF;
  RAISE NOTICE 'OK dupa refuzuri starea e identica (fara urme)'; END $c$;

-- 2. calea buna: legare + finalizare ca service_role, apoi verificarea starii ramurii teren si idempotenta
CREATE TEMP TABLE proba_rez (pas text, r jsonb) ON COMMIT DROP;
GRANT INSERT ON proba_rez TO service_role;
SET LOCAL ROLE service_role;
INSERT INTO proba_rez SELECT 'leaga', public.fn_portal_cont_leaga(current_setting('proba.pid')::uuid);
INSERT INTO proba_rez SELECT 'leaga2', public.fn_portal_cont_leaga(current_setting('proba.pid')::uuid);
INSERT INTO proba_rez SELECT 'finalizeaza', public.fn_portal_cont_finalizeaza(current_setting('proba.pid')::uuid);
INSERT INTO proba_rez SELECT 'leaga3', public.fn_portal_cont_leaga(current_setting('proba.pid')::uuid);
RESET ROLE;
DO $ok$
DECLARE v_pid uuid := current_setting('proba.pid')::uuid; v_uid uuid;
BEGIN
  IF (SELECT r ->> 'stare' FROM proba_rez WHERE pas = 'leaga') IS DISTINCT FROM 'creat'
     OR (SELECT r ->> 'stare' FROM proba_rez WHERE pas = 'leaga2') IS DISTINCT FROM 'creat'
     OR (SELECT r ->> 'stare' FROM proba_rez WHERE pas = 'finalizeaza') IS DISTINCT FROM 'finalizat'
     OR (SELECT r ->> 'stare' FROM proba_rez WHERE pas = 'leaga3') IS DISTINCT FROM 'finalizat' THEN
    RAISE EXCEPTION 'PROBA: rezultate neasteptate: %', (SELECT jsonb_object_agg(pas, r ->> 'stare') FROM proba_rez);
  END IF;
  SELECT auth_user_id INTO v_uid FROM public.portal_provisioning WHERE provisioning_id = v_pid AND stare = 'finalizat';
  IF v_uid IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.conturi_tip WHERE auth_user_id = v_uid AND tip = 'teren' AND sursa = 'provisioning_e1_1b'
                      AND clasificat_de = (SELECT cerut_de FROM public.portal_provisioning WHERE provisioning_id = v_pid))
     OR NOT EXISTS (SELECT 1 FROM public.conturi_teren WHERE auth_user_id = v_uid AND employee_id = 194 AND stare = 'activ' AND provisioning_id = v_pid)
     OR NOT EXISTS (SELECT 1 FROM public.profiles p JOIN public.employees e ON e.id = p.employee_id
                     WHERE p.id = v_uid AND p.role = 'teren' AND p.employee_id = 194 AND p.name = e.name AND p.is_owner IS NOT TRUE)
     OR EXISTS (SELECT 1 FROM public.user_module_access WHERE profile_id = v_uid)
     OR (SELECT count(*) FROM public.conturi_tip_jurnal WHERE auth_user_id = v_uid AND operatie = 'UPDATE'
           AND vechi ->> 'tip' = 'neaprobat' AND nou ->> 'tip' = 'teren') <> 1 THEN
    RAISE EXCEPTION 'PROBA: starea finala nu e starea ramurii teren';
  END IF;
  RAISE NOTICE 'OK legat (creat), a doua legare idempotenta, finalizat, legare dupa finalizare idempotenta; stare = ramura teren; jurnal neaprobat -> teren';
  IF public.fn_portal_porti_lipsa_leaga() IS DISTINCT FROM public.fn_portal_porti_lipsa_co() THEN
    RAISE EXCEPTION 'PROBA: poarta leaga s-a schimbat dupa legare';
  END IF;
  RAISE NOTICE 'OK poarta leaga neschimbata dupa legare';
END $ok$;

-- 3. drepturile: authenticated / anon nu executa functia noua
DO $dr$ BEGIN
  IF has_function_privilege('authenticated', 'public.fn_portal_cont_leaga(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_portal_cont_leaga(uuid)', 'EXECUTE')
     OR has_function_privilege('teren', 'public.fn_portal_cont_leaga(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.fn_portal_cont_leaga(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'PROBA: drepturile pe fn_portal_cont_leaga nu sunt {service_role}';
  END IF;
  RAISE NOTICE 'OK EXECUTE doar service_role';
  RAISE NOTICE 'PROBA_20270317a_GATA (urmeaza ROLLBACK: clona ramane neschimbata)';
END $dr$;
ROLLBACK;
