-- Version 20270309200000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270309b - Pontaj: salvarea pontajului cu CO nu mai cade cand generarea automata a cererii de concediu e refuzata (varianta A,
--   decizia owner-ului 21.12.2026).
-- Problema: trigger-ele trg_pontaj_co_autogen_ins / _upd de pe pontaj_records cheama public.trg_pontaj_co_autogen() (DEFINER), care genereaza /
--   consolideaza cererea de concediu (sursa 'reconciliere') cu JWT-ul celui care salveaza pontajul. Trigger-ul de stare al cererilor
--   (fn_hr_cereri_stare, F1a / 20270307a) cere HR pentru o cerere creata cu JWT -> CONCEDIU_CREARE_REFUZATA (42501) -> cade toata tranzactia,
--   deci si pontajul (managerii de santier fara drept HR: 403 la salvare).
-- Ce face (o tranzactie; tranzactia o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   * public.trg_pontaj_co_autogen() primeste un bloc exterior: corpul ACTUAL din productie ramane VERBATIM ca bloc interior (citit din
--     catalog la aplicare, nu copiat in acest fisier: definitia nu e in repo); amprenta lui md5 se scrie in antetul corpului nou.
--     Un refuz de drept (SQLSTATE 42501 = insufficient_privilege) aparut ORIUNDE in blocul interior anuleaza doar efectele lui (sub-tranzactia
--     blocului) si functia intoarce randul de pontaj exact cum a intrat in trigger (OLD la DELETE) -> pontajul se salveaza, cererea nu se
--     genereaza acum; o genereaza HR din Concedii ("Genereaza cereri lipsa") sau consolidarea zilnica (cron-ul, fara JWT).
--     Orice ALTA eroare (FK, CHECK, suprapunere, conflict) trece mai departe exact ca azi. HR / owner: generarea ca azi (nu exista refuz).
--   * Aceeasi semnatura, OID, proprietar, SECURITY DEFINER, search_path / configuratie, volatilitate, cost, ACL, comentariu: definitia se
--     reconstruieste din pg_get_functiondef (antetul exact al productiei), doar corpul se schimba; postconditiile compara toate atributele.
-- Ce NU face: nu atinge fn_hr_cereri_stare / fn_concediu_este_hr (poarta HR ramane), fn_concediu_consolidare / _autogen / _reconciliere,
--   trigger-ele (aceleasi doua, aceeasi functie), tabelele, datele, drepturile. Nu scrie jurnal (nu exista un loc pentru "cerere negenerata";
--   doar un NOTICE, fara date personale).
-- Ordinea lock-urilor (L06): SHARE UPDATE EXCLUSIVE pe pontaj_records (ingheata trigger-ele fata de alt DDL, NU blocheaza salvarile de pontaj),
--   apoi inlocuirea functiei. Functia noua nu ia lock-uri in plus fata de corpul vechi (sub-tranzactia nu blocheaza nimic).
-- Fisa de securitate a-e (schimbare de comportament la eroare, nu automatizare noua): (a) nu citeste continut extern; (b) scrie exact ce scria
--   corpul vechi, sau nimic (refuz); nu trimite mesaje, nu atinge bani / drepturi; (c) DEFINER postgres, neschimbat; identitatea ramane
--   auth.uid() verificata de poarta HR a cererilor; (d) aceleasi trigger-e; (e) generarea refuzata ramane la gestul HR din ecran.
-- Revenire: supabase/revenire/20270309b_pontaj_co_autogen_fara_blocare_ROLLBACK.sql (desface blocul exterior si repune corpul VERBATIM,
--   verificat pe amprenta md5 scrisa aici).
-- IZO_PORTI: nu atinge niciun obiect amprentat de portile Izometrie / portal (fara izo / executie_* / portal_*, fara SQL dinamic in corp).
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270309b_pontaj_co_autogen_fara_blocare:' || txid_current() THEN
    RAISE EXCEPTION '20270309b: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270309b: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270309b: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
-- corpul nou se valideaza sintactic la CREATE (alegerea terminatiei blocului interior depinde de asta)
SET LOCAL check_function_bodies = on;

DO $stare$ BEGIN
  IF to_regclass('public.pontaj_records') IS NULL OR to_regprocedure('public.trg_pontaj_co_autogen()') IS NULL THEN
    RAISE EXCEPTION '20270309b: lipsesc pontaj_records / trg_pontaj_co_autogen() - nimic schimbat';
  END IF;
  IF (SELECT strpos(p.prosrc, '20270309b') FROM pg_proc p WHERE p.oid = to_regprocedure('public.trg_pontaj_co_autogen()')) > 0 THEN
    RAISE EXCEPTION '20270309b: trg_pontaj_co_autogen() e deja invelita (aplicata?)';
  END IF;
END $stare$;

-- L14: lock-ul INAINTEA verificarii starii exacte (trigger-ele nu se mai pot schimba intre verificare si inlocuire)
LOCK TABLE public.pontaj_records IN SHARE UPDATE EXCLUSIVE MODE;

DO $pre$
DECLARE
  v_oid oid := to_regprocedure('public.trg_pontaj_co_autogen()');
BEGIN
  -- functia: trigger plpgsql fara argumente, DEFINER al lui postgres (forma citita pe productie, docs/SECURITATE_ADVISORS_2026-09-30.md P7)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                  WHERE p.oid = v_oid AND p.prokind = 'f' AND p.pronargs = 0 AND p.prorettype = 'trigger'::regtype AND l.lanname = 'plpgsql'
                    AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND NOT p.proretset) THEN
    RAISE EXCEPTION '20270309b: trg_pontaj_co_autogen() nu e trigger-ul plpgsql DEFINER al lui postgres - nimic schimbat';
  END IF;
  -- folosita EXACT de cele doua trigger-e de pe pontaj_records (pe orice tabel; numele citite pe productie)
  IF (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname, ',' ORDER BY t.tgname COLLATE "C") FROM pg_trigger t WHERE t.tgfoid = v_oid)
     IS DISTINCT FROM 'pontaj_records.trg_pontaj_co_autogen_ins,pontaj_records.trg_pontaj_co_autogen_upd' THEN
    RAISE EXCEPTION '20270309b: trg_pontaj_co_autogen() nu e folosita exact de trg_pontaj_co_autogen_ins / _upd pe pontaj_records - nimic schimbat';
  END IF;
  -- corpul vechi nu are optiuni de compilator (#...) la inceput: ar trebui sa ramana primele in corp, deci nu se poate imbrica
  IF ltrim((SELECT p.prosrc FROM pg_proc p WHERE p.oid = v_oid), ' ' || chr(9) || chr(10) || chr(13)) LIKE '#%' THEN
    RAISE EXCEPTION '20270309b: corpul are optiuni de compilator la inceput - nimic schimbat';
  END IF;
  -- fotografia INAINTE: atributele functiei (fara corp), restul functiilor din public, trigger-ele din public
  PERFORM set_config('gazpet.co403_atribute', (SELECT concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
      p.provolatile, p.proleakproof, p.proisstrict, p.proparallel, p.procost, p.prorows, p.prolang, p.prorettype, p.pronargs, p.prokind,
      coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-')) FROM pg_proc p WHERE p.oid = v_oid), true);
  PERFORM set_config('gazpet.co403_alte', (SELECT md5(string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || p.prosecdef || ':'
      || coalesce(p.proconfig::text, '-') || ':' || coalesce(p.proacl::text, '-') || ':' || pg_get_userbyid(p.proowner), ',' ORDER BY p.oid::regprocedure::text COLLATE "C"))
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_oid), true);
  PERFORM set_config('gazpet.co403_trg', (SELECT md5(string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgtype || ':' || t.tgenabled::text
      || ':' || t.tgfoid::regprocedure::text || ':' || coalesce(pg_get_triggerdef(t.oid), '-'), ',' ORDER BY t.tgrelid::regclass::text COLLATE "C", t.tgname COLLATE "C"))
      FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal), true);
  PERFORM set_config('gazpet.co403_md5_vechi', (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = v_oid), true);
END $pre$;

-- --- Invelirea: corpul vechi VERBATIM intr-un bloc interior; 42501 din el = pontaj salvat, cerere negenerata ----------------------------
-- Blocul interior se termina fie cu ";" (cand corpul vechi nu are ";" dupa END), fie fara (cand il are): plpgsql refuza un ";" in plus,
-- deci se incearca intai varianta cu ";" si, la eroare de SINTAXA, cea fara. Exact una compileaza; postconditia o verifica pe amprenta.
DO $invelire$
DECLARE
  v_oid oid := to_regprocedure('public.trg_pontaj_co_autogen()');
  v_src text; v_def text; v_tag text; v_cap text; v_nou text; v_tag_nou text; v_k integer;
  v_p1 text := chr(10) || '-- 20270309b inceput: generarea automata a cererii de concediu din pontaj nu mai poate opri salvarea pontajului.' || chr(10)
    || '-- Un refuz de drept (SQLSTATE 42501, de ex. poarta HR a cererilor) anuleaza doar efectele corpului anterior; randul de pontaj se' || chr(10)
    || '-- salveaza neschimbat, iar cererea o genereaza HR din Concedii sau consolidarea zilnica. Corpul anterior urmeaza VERBATIM (md5 ';
  v_p2 text := ').' || chr(10) || 'DECLARE' || chr(10) || '  co403_rand_initial record;' || chr(10) || '  co403_mesaj text;' || chr(10)
    || 'BEGIN' || chr(10) || '  co403_rand_initial := NEW;' || chr(10) || '  -- 20270309b corpul anterior:' || chr(10);
  v_coada text := '  -- 20270309b sfarsitul corpului anterior' || chr(10)
    || 'EXCEPTION WHEN insufficient_privilege THEN' || chr(10)
    || '  GET STACKED DIAGNOSTICS co403_mesaj = MESSAGE_TEXT;' || chr(10)
    || '  RAISE NOTICE ''20270309b: cererea de concediu din pontaj nu s-a generat (%)'', co403_mesaj;' || chr(10)
    || '  IF TG_OP = ''DELETE'' THEN' || chr(10) || '    RETURN OLD;' || chr(10) || '  END IF;' || chr(10)
    || '  RETURN co403_rand_initial;' || chr(10) || 'END' || chr(10);
  v_term text;
BEGIN
  SELECT p.prosrc INTO v_src FROM pg_proc p WHERE p.oid = v_oid;
  v_def := pg_get_functiondef(v_oid);
  -- delimitatorul ales de pg_get_functiondef: $function$ + "x"-uri pana nu mai apare in corp
  v_k := 0;
  WHILE strpos(v_src, '$function' || repeat('x', v_k)) > 0 LOOP v_k := v_k + 1; END LOOP;
  v_tag := '$function' || repeat('x', v_k) || '$';
  v_cap := left(v_def, length(v_def) - length(v_tag) - length(v_src) - length(v_tag) - 1);
  IF v_def IS DISTINCT FROM v_cap || v_tag || v_src || v_tag || chr(10) OR right(v_cap, 4) IS DISTINCT FROM chr(10) || 'AS '
     OR left(v_cap, length('CREATE OR REPLACE FUNCTION public.trg_pontaj_co_autogen()' || chr(10)))
        IS DISTINCT FROM 'CREATE OR REPLACE FUNCTION public.trg_pontaj_co_autogen()' || chr(10)
     OR strpos(v_cap, '$') > 0 THEN
    RAISE EXCEPTION '20270309b: definitia din catalog nu are forma asteptata (antet / delimitator) - nimic schimbat';
  END IF;
  FOREACH v_term IN ARRAY ARRAY[chr(10) || ';' || chr(10), chr(10)] LOOP
    v_nou := v_p1 || md5(v_src) || v_p2 || v_src || v_term || v_coada;
    v_k := 0;
    WHILE strpos(v_nou, '$function' || repeat('x', v_k)) > 0 LOOP v_k := v_k + 1; END LOOP;
    v_tag_nou := '$function' || repeat('x', v_k) || '$';
    BEGIN
      EXECUTE v_cap || v_tag_nou || v_nou || v_tag_nou;
      RAISE NOTICE '20270309b: trg_pontaj_co_autogen() invelita (terminatia blocului interior: %)', CASE WHEN v_term = chr(10) THEN 'fara ;' ELSE 'cu ;' END;
      RETURN;
    EXCEPTION WHEN syntax_error THEN
      NULL;  -- cealalta terminatie
    END;
  END LOOP;
  RAISE EXCEPTION '20270309b: corpul invelit nu compileaza cu nicio terminatie - nimic schimbat';
END $invelire$;

-- --- Postconditii ----------------------------------------------------------------------------------------------------------------
DO $post$
DECLARE
  v_oid oid := to_regprocedure('public.trg_pontaj_co_autogen()');
  v_src text; v_m text := current_setting('gazpet.co403_md5_vechi', true); v_cap text; v_corp text;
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
  SELECT p.prosrc INTO v_src FROM pg_proc p WHERE p.oid = v_oid;
  v_cap := c_p1 || v_m || c_p2;
  -- corpul nou = antet + corpul vechi (amprenta) + una din cele doua terminatii + coada, exact
  IF v_m IS NULL OR left(v_src, length(v_cap)) IS DISTINCT FROM v_cap THEN
    RAISE EXCEPTION '20270309b post: antetul corpului nou';
  END IF;
  v_corp := substr(v_src, length(v_cap) + 1);
  IF NOT ((right(v_corp, length(chr(10) || ';' || chr(10) || c_coada)) = chr(10) || ';' || chr(10) || c_coada
           AND md5(left(v_corp, length(v_corp) - length(chr(10) || ';' || chr(10) || c_coada))) = v_m)
          OR (right(v_corp, length(chr(10) || c_coada)) = chr(10) || c_coada
           AND md5(left(v_corp, length(v_corp) - length(chr(10) || c_coada))) = v_m)) THEN
    RAISE EXCEPTION '20270309b post: corpul vechi nu e VERBATIM in blocul interior';
  END IF;
  -- atributele functiei (OID, proprietar, DEFINER, configuratie, volatilitate, cost, ACL, comentariu): neschimbate
  IF (SELECT concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
        p.provolatile, p.proleakproof, p.proisstrict, p.proparallel, p.procost, p.prorows, p.prolang, p.prorettype, p.pronargs, p.prokind,
        coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-')) FROM pg_proc p WHERE p.oid = v_oid)
     IS DISTINCT FROM current_setting('gazpet.co403_atribute', true) THEN
    RAISE EXCEPTION '20270309b post: atributele trg_pontaj_co_autogen() s-au schimbat';
  END IF;
  -- nicio alta functie din public si niciun trigger din public schimbat
  IF (SELECT md5(string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || p.prosecdef || ':'
      || coalesce(p.proconfig::text, '-') || ':' || coalesce(p.proacl::text, '-') || ':' || pg_get_userbyid(p.proowner), ',' ORDER BY p.oid::regprocedure::text COLLATE "C"))
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_oid) IS DISTINCT FROM current_setting('gazpet.co403_alte', true)
     OR (SELECT md5(string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgtype || ':' || t.tgenabled::text
      || ':' || t.tgfoid::regprocedure::text || ':' || coalesce(pg_get_triggerdef(t.oid), '-'), ',' ORDER BY t.tgrelid::regclass::text COLLATE "C", t.tgname COLLATE "C"))
      FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal)
        IS DISTINCT FROM current_setting('gazpet.co403_trg', true) THEN
    RAISE EXCEPTION '20270309b post: alte functii / trigger-e din public s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270309b_pontaj_co_autogen_fara_blocare:' || txid_current() THEN
    RAISE EXCEPTION '20270309b: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.co403_atribute', '', true);
  PERFORM set_config('gazpet.co403_alte', '', true);
  PERFORM set_config('gazpet.co403_trg', '', true);
  PERFORM set_config('gazpet.co403_md5_vechi', '', true);
END $post$;
