-- REVENIRE 20270318a_marketing_cron_clipuri. Versiunea 20270318100001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Pune la loc corpul de dinainte al public.marketing_cron_tick() (ceasul porneste doar pentru postarile aprobate cu ora programata
-- trecuta) si scoate trigger-ul trg_marketing_postari_clip_cunoscut + functia lui fn_marketing_postari_clip_cunoscut() (garda din baza
-- pentru codul clipului cunoscut: dupa revenire ramane doar cea din ecran, ca inainte). Refuza daca functia ceasului nu e EXACT cea
-- livrata de 20270318a (corp, DEFINER, proprietar, search_path, ACL) sau daca trigger-ul / functia lui nu sunt EXACT cele livrate (corp,
-- INVOKER, proprietar, search_path, ACL; BEFORE UPDATE pe rand, fara WHEN / argumente, activ): o functie schimbata intre timp nu se
-- rescrie / sterge orb. Oid-ul, proprietarul si drepturile ceasului raman (CREATE OR REPLACE), verificate dupa.
-- Datele NU se ating. Dupa revenire, un clip ramas 'in_procesare' se verifica iar doar cu "Verifica acum" sau cand exista o postare
-- programata scadenta (problema de dinainte). Revenirea nu depinde de versiunea functiei meta-publish.
-- Ordinea lock-urilor (L06): DROP TRIGGER ia ACCESS EXCLUSIVE pe marketing_postari (asteapta si citirile din tranzactii deschise; lock_timeout
--   2 s: ocupat = revenirea pica intreaga, nimic schimbat, se reia); ordinea: functia ceasului (pg_proc) -> tabela (trigger) -> functia
--   trigger (pg_proc).
-- inaintea garzii: fotografia functiilor (oid::regprocedure::text) depinde de search_path; aceeasi valoare inainte si dupa (clona 27.12)
SET LOCAL search_path = public, pg_temp;
DO $garda$
DECLARE
  -- C_REV inceput (md5 pe prosrc fara CR al corpurilor livrate de 20270318a: ceasul, apoi functia trigger)
  c_nou CONSTANT text := '3d77ead1a2eb20875cbf85090c26bd14';
  c_tg_nou CONSTANT text := 'c1810fb1d81d9a696ccbae99775699a8';
  -- C_REV sfarsit
  v_oid oid := to_regprocedure('public.marketing_cron_tick()');
  v_tg oid := to_regprocedure('public.fn_marketing_postari_clip_cunoscut()');
  v_tabel oid := to_regclass('public.marketing_postari');
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270318a_marketing_cron_clipuri_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270318a revenire: garda start invalida';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270318a revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  IF v_oid IS NULL THEN
    RAISE EXCEPTION '20270318a revenire: public.marketing_cron_tick() nu exista; nimic schimbat';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_oid
                   AND md5(replace(p.prosrc, chr(13), '')) = c_nou AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'void'::regtype
                   AND NOT p.proretset AND p.pronargs = 0 AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
                  || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_oid) q)
        IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false', 'service_role|postgres|EXECUTE|false']::text[] THEN
    RAISE EXCEPTION '20270318a revenire: marketing_cron_tick nu e cea livrata de 20270318a; nimic schimbat';
  END IF;
  -- trigger-ul si functia lui: exact cele livrate (altfel nu se sterg orb)
  IF v_tg IS NULL OR v_tabel IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_tg
                      AND md5(replace(p.prosrc, chr(13), '')) = c_tg_nou AND NOT p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                      AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'trigger'::regtype
                      AND p.pronargs = 0 AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
                  || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_tg) q)
        IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false']::text[]
     OR (SELECT count(*) FROM pg_trigger t WHERE t.tgfoid = v_tg) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_tabel AND t.tgname = 'trg_marketing_postari_clip_cunoscut' AND NOT t.tgisinternal
                      AND t.tgfoid = v_tg AND t.tgtype = 19 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0 AND NOT t.tgdeferrable) THEN
    RAISE EXCEPTION '20270318a revenire: trg_marketing_postari_clip_cunoscut / fn_marketing_postari_clip_cunoscut nu sunt cele livrate de 20270318a; nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.mk318r_oid', v_oid::text, true);
  PERFORM set_config('gazpet.mk318r_alte', (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind),
        ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_oid AND p.oid <> v_tg), true);
  PERFORM set_config('gazpet.mk318r_trg', (SELECT coalesce(string_agg(t.tgname || ':' || t.tgfoid::regprocedure::text || ':' || t.tgtype || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C"), '-')
        FROM pg_trigger t WHERE t.tgrelid = v_tabel AND NOT t.tgisinternal AND t.tgname <> 'trg_marketing_postari_clip_cunoscut'), true);
END $garda$;

-- corpul de dinainte de 20270318a, verbatim (exportul productiei; md5 fara CR = 0554897d02c068007c5a7783b5765004)
CREATE OR REPLACE FUNCTION public.marketing_cron_tick() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'aprobata' AND programat_la IS NOT NULL AND programat_la <= now()) THEN RETURN; END IF;
  SELECT decrypted_secret INTO s FROM vault.decrypted_secrets WHERE name = 'MARKETING_CRON_SECRET' LIMIT 1;
  PERFORM net.http_post(
    url := 'https://dxczwkbciseqniprspcu.supabase.co/functions/v1/meta-publish',
    headers := jsonb_build_object('Content-Type','application/json','x-marketing-secret', s),
    body := '{"actiune":"publica_programate"}'::jsonb,
    timeout_milliseconds := 120000);
END $$;

-- garda din baza pentru codul clipului cunoscut: scoasa (ramane doar cea din ecran, ca inainte de 20270318a)
DROP TRIGGER trg_marketing_postari_clip_cunoscut ON public.marketing_postari;
DROP FUNCTION public.fn_marketing_postari_clip_cunoscut();

DO $post$
DECLARE
  c_vechi CONSTANT text := '0554897d02c068007c5a7783b5765004';
  v_oid oid := to_regprocedure('public.marketing_cron_tick()');
  v_tabel oid := to_regclass('public.marketing_postari');
BEGIN
  IF v_oid IS NULL OR v_oid::text IS DISTINCT FROM current_setting('gazpet.mk318r_oid', true)
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_oid
                      AND md5(replace(p.prosrc, chr(13), '')) = c_vechi AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres'
                      AND p.proconfig = ARRAY['search_path=public, pg_temp'])
     OR (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
           SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
                  || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
             FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_oid) q)
        IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false', 'service_role|postgres|EXECUTE|false']::text[] THEN
    RAISE EXCEPTION '20270318a revenire: postconditia (corpul de dinainte, acelasi oid si aceleasi drepturi) nu e indeplinita';
  END IF;
  IF to_regprocedure('public.fn_marketing_postari_clip_cunoscut()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_tabel AND t.tgname = 'trg_marketing_postari_clip_cunoscut') THEN
    RAISE EXCEPTION '20270318a revenire: trigger-ul / functia lui exista inca';
  END IF;
  -- restul trigger-elor tabelului si celelalte functii din public: neschimbate
  IF (SELECT coalesce(string_agg(t.tgname || ':' || t.tgfoid::regprocedure::text || ':' || t.tgtype || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C"), '-')
        FROM pg_trigger t WHERE t.tgrelid = v_tabel AND NOT t.tgisinternal) IS DISTINCT FROM current_setting('gazpet.mk318r_trg', true) THEN
    RAISE EXCEPTION '20270318a revenire: trigger-ele marketing_postari s-au schimbat dincolo de cel scos';
  END IF;
  IF (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind),
        ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_oid)
     IS DISTINCT FROM current_setting('gazpet.mk318r_alte', true) THEN
    RAISE EXCEPTION '20270318a revenire: alte functii din public s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270318a_marketing_cron_clipuri_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270318a revenire: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.mk318r_oid', '', true);
  PERFORM set_config('gazpet.mk318r_alte', '', true);
  PERFORM set_config('gazpet.mk318r_trg', '', true);
END $post$;
