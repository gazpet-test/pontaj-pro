-- REVENIRE 20270309b_pontaj_co_autogen_fara_blocare. Versiunea 20270309200001. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard).
-- Repune corpul VECHI al public.trg_pontaj_co_autogen() (blocul interior pus de migrare, VERBATIM, verificat pe amprenta md5 scrisa in
--   antetul corpului invelit). Dupa revenire, un refuz de drept la generarea cererii de concediu face din nou sa cada salvarea pontajului
--   (comportamentul de dinainte de 20270309b).
-- Refuza (nimic schimbat) daca: lipseste marcajul runnerului; corpul nu e EXACT cel pus de migrare (antet, coada, amprenta); functia nu mai e
--   trigger-ul DEFINER al lui postgres; trigger-ele care o folosesc nu mai sunt exact trg_pontaj_co_autogen_ins / _upd de pe pontaj_records.
-- Pastreaza: OID, proprietar, DEFINER, configuratie, ACL, comentariu (definitia se reconstruieste din pg_get_functiondef, doar corpul se schimba).
-- Nu are date de pastrat (migrarea nu a creat tabele / randuri). Lock: SHARE UPDATE EXCLUSIVE NOWAIT pe pontaj_records (nu blocheaza salvarile).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270309b_pontaj_co_autogen_fara_blocare_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270309b revenire: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270309b revenire: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270309b revenire: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
SET LOCAL check_function_bodies = on;

DO $stare$ BEGIN
  IF to_regclass('public.pontaj_records') IS NULL OR to_regprocedure('public.trg_pontaj_co_autogen()') IS NULL THEN
    RAISE EXCEPTION '20270309b revenire: lipsesc pontaj_records / trg_pontaj_co_autogen() - nimic schimbat';
  END IF;
END $stare$;

LOCK TABLE public.pontaj_records IN SHARE UPDATE EXCLUSIVE MODE NOWAIT;

DO $pre$
DECLARE
  v_oid oid := to_regprocedure('public.trg_pontaj_co_autogen()');
  v_src text; v_m text; v_cap text; v_corp text; v_vechi text;
  c_p1 CONSTANT text := chr(10) || '-- 20270309b inceput: generarea automata a cererii de concediu din pontaj nu mai poate opri salvarea pontajului.' || chr(10)
    || '-- Un refuz de drept (SQLSTATE 42501, de ex. poarta HR a cererilor) anuleaza doar efectele corpului anterior; randul de pontaj se' || chr(10)
    || '-- salveaza neschimbat, iar cererea o genereaza HR din Concedii sau consolidarea zilnica. Corpul anterior urmeaza VERBATIM (md5 ';
  c_p2 CONSTANT text := ').' || chr(10) || 'DECLARE' || chr(10) || '  co403_rand_initial record;' || chr(10) || '  co403_mesaj text;' || chr(10)
    || 'BEGIN' || chr(10) || '  co403_rand_initial := NEW;' || chr(10) || '  -- 20270309b corpul anterior:' || chr(10);
  c_coada CONSTANT text := '  -- 20270309b sfarsitul corpului anterior' || chr(10)
    || 'EXCEPTION WHEN insufficient_privilege THEN' || chr(10)
    || '  GET STACKED DIAGNOSTICS co403_mesaj = MESSAGE_TEXT;' || chr(10)
    || '  RAISE NOTICE ''20270309b: cererea de concediu din pontaj nu s-a generat (%)'', co403_mesaj;' || chr(10)
    || '  IF TG_OP = ''DELETE'' THEN' || chr(10) || '    RETURN OLD;' || chr(10) || '  END IF;' || chr(10)
    || '  RETURN co403_rand_initial;' || chr(10) || 'END' || chr(10);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                  WHERE p.oid = v_oid AND p.prokind = 'f' AND p.pronargs = 0 AND p.prorettype = 'trigger'::regtype AND l.lanname = 'plpgsql'
                    AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND NOT p.proretset) THEN
    RAISE EXCEPTION '20270309b revenire: trg_pontaj_co_autogen() nu mai e trigger-ul plpgsql DEFINER al lui postgres - nimic schimbat';
  END IF;
  IF (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname, ',' ORDER BY t.tgname COLLATE "C") FROM pg_trigger t WHERE t.tgfoid = v_oid)
     IS DISTINCT FROM 'pontaj_records.trg_pontaj_co_autogen_ins,pontaj_records.trg_pontaj_co_autogen_upd' THEN
    RAISE EXCEPTION '20270309b revenire: trigger-ele care folosesc trg_pontaj_co_autogen() nu mai sunt cele de la migrare - nimic schimbat';
  END IF;
  SELECT p.prosrc INTO v_src FROM pg_proc p WHERE p.oid = v_oid;
  v_m := substr(v_src, length(c_p1) + 1, 32);
  v_cap := c_p1 || v_m || c_p2;
  IF v_m !~ '^[0-9a-f]{32}$' OR left(v_src, length(v_cap)) IS DISTINCT FROM v_cap THEN
    RAISE EXCEPTION '20270309b revenire: corpul nu are antetul pus de migrare (nu e aplicata sau a fost schimbat) - nimic schimbat';
  END IF;
  v_corp := substr(v_src, length(v_cap) + 1);
  IF right(v_corp, length(chr(10) || ';' || chr(10) || c_coada)) = chr(10) || ';' || chr(10) || c_coada
     AND md5(left(v_corp, length(v_corp) - length(chr(10) || ';' || chr(10) || c_coada))) = v_m THEN
    v_vechi := left(v_corp, length(v_corp) - length(chr(10) || ';' || chr(10) || c_coada));
  ELSIF right(v_corp, length(chr(10) || c_coada)) = chr(10) || c_coada
     AND md5(left(v_corp, length(v_corp) - length(chr(10) || c_coada))) = v_m THEN
    v_vechi := left(v_corp, length(v_corp) - length(chr(10) || c_coada));
  ELSE
    RAISE EXCEPTION '20270309b revenire: blocul interior nu mai e corpul vechi (amprenta / coada) - nimic schimbat';
  END IF;
  PERFORM set_config('gazpet.co403_vechi', v_vechi, true);
  PERFORM set_config('gazpet.co403_md5_vechi', v_m, true);
  PERFORM set_config('gazpet.co403_atribute', (SELECT concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
      p.provolatile, p.proleakproof, p.proisstrict, p.proparallel, p.procost, p.prorows, p.prolang, p.prorettype, p.pronargs, p.prokind,
      coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-')) FROM pg_proc p WHERE p.oid = v_oid), true);
  PERFORM set_config('gazpet.co403_alte', (SELECT md5(string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || p.prosecdef || ':'
      || coalesce(p.proconfig::text, '-') || ':' || coalesce(p.proacl::text, '-') || ':' || pg_get_userbyid(p.proowner), ',' ORDER BY p.oid::regprocedure::text COLLATE "C"))
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_oid), true);
  PERFORM set_config('gazpet.co403_trg', (SELECT md5(string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgtype || ':' || t.tgenabled::text
      || ':' || t.tgfoid::regprocedure::text || ':' || coalesce(pg_get_triggerdef(t.oid), '-'), ',' ORDER BY t.tgrelid::regclass::text COLLATE "C", t.tgname COLLATE "C"))
      FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal), true);
END $pre$;

-- --- Repunerea corpului vechi (definitia din pg_get_functiondef, doar corpul inlocuit) ----------------------------------------------
DO $repune$
DECLARE
  v_oid oid := to_regprocedure('public.trg_pontaj_co_autogen()');
  v_src text; v_def text; v_tag text; v_cap text; v_vechi text := current_setting('gazpet.co403_vechi', true); v_tag_v text; v_k integer;
BEGIN
  SELECT p.prosrc INTO v_src FROM pg_proc p WHERE p.oid = v_oid;
  v_def := pg_get_functiondef(v_oid);
  v_k := 0;
  WHILE strpos(v_src, '$function' || repeat('x', v_k)) > 0 LOOP v_k := v_k + 1; END LOOP;
  v_tag := '$function' || repeat('x', v_k) || '$';
  v_cap := left(v_def, length(v_def) - length(v_tag) - length(v_src) - length(v_tag) - 1);
  IF v_def IS DISTINCT FROM v_cap || v_tag || v_src || v_tag || chr(10) OR right(v_cap, 4) IS DISTINCT FROM chr(10) || 'AS '
     OR left(v_cap, length('CREATE OR REPLACE FUNCTION public.trg_pontaj_co_autogen()' || chr(10)))
        IS DISTINCT FROM 'CREATE OR REPLACE FUNCTION public.trg_pontaj_co_autogen()' || chr(10)
     OR strpos(v_cap, '$') > 0 OR v_vechi IS NULL OR v_vechi = '' THEN
    RAISE EXCEPTION '20270309b revenire: definitia din catalog nu are forma asteptata (antet / delimitator) - nimic schimbat';
  END IF;
  v_k := 0;
  WHILE strpos(v_vechi, '$function' || repeat('x', v_k)) > 0 LOOP v_k := v_k + 1; END LOOP;
  v_tag_v := '$function' || repeat('x', v_k) || '$';
  EXECUTE v_cap || v_tag_v || v_vechi || v_tag_v;
END $repune$;

DO $post$
DECLARE
  v_oid oid := to_regprocedure('public.trg_pontaj_co_autogen()');
BEGIN
  IF (SELECT p.prosrc FROM pg_proc p WHERE p.oid = v_oid) IS DISTINCT FROM current_setting('gazpet.co403_vechi', true) THEN
    RAISE EXCEPTION '20270309b revenire post: corpul repus nu e cel vechi';
  END IF;
  -- amprenta corpului repus = cea scrisa de migrare in antetul corpului invelit (corpul de dinainte de 20270309b, octet cu octet)
  IF (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = v_oid) IS DISTINCT FROM current_setting('gazpet.co403_md5_vechi', true) THEN
    RAISE EXCEPTION '20270309b revenire post: amprenta corpului repus difera de cea de dinainte de migrare';
  END IF;
  IF (SELECT concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
        p.provolatile, p.proleakproof, p.proisstrict, p.proparallel, p.procost, p.prorows, p.prolang, p.prorettype, p.pronargs, p.prokind,
        coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-')) FROM pg_proc p WHERE p.oid = v_oid)
     IS DISTINCT FROM current_setting('gazpet.co403_atribute', true) THEN
    RAISE EXCEPTION '20270309b revenire post: atributele trg_pontaj_co_autogen() s-au schimbat';
  END IF;
  IF (SELECT md5(string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || p.prosecdef || ':'
      || coalesce(p.proconfig::text, '-') || ':' || coalesce(p.proacl::text, '-') || ':' || pg_get_userbyid(p.proowner), ',' ORDER BY p.oid::regprocedure::text COLLATE "C"))
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_oid) IS DISTINCT FROM current_setting('gazpet.co403_alte', true)
     OR (SELECT md5(string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgtype || ':' || t.tgenabled::text
      || ':' || t.tgfoid::regprocedure::text || ':' || coalesce(pg_get_triggerdef(t.oid), '-'), ',' ORDER BY t.tgrelid::regclass::text COLLATE "C", t.tgname COLLATE "C"))
      FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal)
        IS DISTINCT FROM current_setting('gazpet.co403_trg', true) THEN
    RAISE EXCEPTION '20270309b revenire post: alte functii / trigger-e din public s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270309b_pontaj_co_autogen_fara_blocare_ROLLBACK:' || txid_current() THEN
    RAISE EXCEPTION '20270309b revenire: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.co403_vechi', '', true);
  PERFORM set_config('gazpet.co403_md5_vechi', '', true);
  PERFORM set_config('gazpet.co403_atribute', '', true);
  PERFORM set_config('gazpet.co403_alte', '', true);
  PERFORM set_config('gazpet.co403_trg', '', true);
END $post$;
