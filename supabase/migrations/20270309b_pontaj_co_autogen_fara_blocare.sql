-- Version 20270309200000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270309b - Pontaj: salvarea pontajului cu CO nu mai cade cand generarea automata a cererii de concediu e refuzata (varianta A,
--   decizia owner-ului 21.12.2026).
-- Problema: trigger-ele trg_pontaj_co_autogen_ins / _upd de pe pontaj_records cheama public.trg_pontaj_co_autogen() (DEFINER), care genereaza /
--   consolideaza cererea de concediu (sursa 'reconciliere') cu JWT-ul celui care salveaza pontajul. Trigger-ul de stare al cererilor
--   (fn_hr_cereri_stare, F1a / 20270307a) cere HR pentru o cerere creata cu JWT -> CONCEDIU_CREARE_REFUZATA (42501) -> cade toata tranzactia,
--   deci si pontajul (managerii de santier fara drept HR: 403 la salvare).
-- Ce face (o tranzactie; tranzactia o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   * public.trg_pontaj_co_autogen() primeste un bloc exterior: corpul ACTUAL din productie ramane VERBATIM ca bloc interior (citit din
--     catalog la aplicare, nu copiat in acest fisier: definitia nu e in repo). Antetul corpului nou pastreaza trei amprente md5 de la
--     aplicare: corpul vechi, atributele functiei (proprietar, DEFINER, configuratie, volatilitate, cost, ACL, comentariu...) si cele doua
--     trigger-e (definitie + stare activ / dezactivat); revenirea le compara cu starea ei.
--     Un refuz de drept (SQLSTATE 42501 = insufficient_privilege) aparut ORIUNDE in blocul interior anuleaza doar efectele lui (sub-tranzactia
--     blocului) si functia intoarce randul de pontaj exact cum a intrat in trigger (OLD la DELETE) -> pontajul se salveaza, cererea nu se
--     genereaza acum; o genereaza HR din Concedii ("Genereaza cereri lipsa") sau consolidarea zilnica (cron-ul, fara JWT).
--     Orice ALTA eroare (FK, CHECK, suprapunere, conflict) trece mai departe exact ca azi. HR / owner: generarea ca azi (nu exista refuz).
--     NOTICE-ul refuzului poarta DOAR texte constante: codul de refuz cunoscut (lista alba din fn_hr_cereri_stare / identitatea portalului)
--     sau "alt refuz de drept" - niciodata mesajul brut al erorii.
--   * Variabilele blocului exterior au prefixul co403_; preflight-ul refuza un corp vechi care contine deja "co403" (oricum scris), ca sa nu
--     poata exista nicio coliziune / ambiguitate de nume cu ele (plpgsql.variable_conflict).
--   * Aceeasi semnatura, OID, proprietar, SECURITY DEFINER, search_path / configuratie, volatilitate, cost, ACL, comentariu: definitia se
--     reconstruieste din pg_get_functiondef (antetul exact al productiei), doar corpul se schimba; postconditiile compara toate atributele.
-- Ce NU face: nu atinge fn_hr_cereri_stare / fn_concediu_este_hr (poarta HR ramane), fn_concediu_consolidare / _autogen / _reconciliere,
--   trigger-ele (aceleasi doua, aceeasi functie), tabelele, politicile, datele, drepturile. Nu scrie jurnal (nu exista un loc pentru
--   "cerere negenerata"; doar NOTICE-ul constant).
-- Perimetru declarat: un 42501 din ORICE parte a corpului vechi e absorbit (si pentru HR / owner, unde azi nu apare); daca functia reala face
--   si alte lucruri decat generarea cererii, refuzurile lor ar fi si ele absorbite -> de verificat pe corpul real (proba pe clona).
-- Ordinea lock-urilor (L06): SHARE UPDATE EXCLUSIVE pe pontaj_records (ingheata trigger-ele fata de alt DDL, NU blocheaza salvarile de pontaj),
--   apoi inlocuirea functiei. Functia noua nu ia lock-uri in plus fata de corpul vechi (sub-tranzactia nu blocheaza nimic).
--   CREATE OR REPLACE concurent pe aceeasi functie nu e serializat de lock-ul pe tabel: livrarile trec prin runner (lock consultativ comun).
-- Fisa de securitate a-e (schimbare de comportament la eroare, nu automatizare noua): (a) nu citeste continut extern; (b) scrie exact ce scria
--   corpul vechi, sau nimic (refuz); nu trimite mesaje, nu atinge bani / drepturi; (c) DEFINER postgres, neschimbat; identitatea ramane
--   auth.uid() verificata de poarta HR a cererilor; (d) aceleasi trigger-e; (e) generarea refuzata ramane la gestul HR din ecran.
-- Revenire: supabase/revenire/20270309b_pontaj_co_autogen_fara_blocare_ROLLBACK.sql (desface blocul exterior si repune corpul VERBATIM;
--   refuza daca atributele / trigger-ele s-au schimbat fata de aplicare).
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
  v_src text;
BEGIN
  -- functia: trigger plpgsql fara argumente, DEFINER al lui postgres (forma citita pe productie, docs/SECURITATE_ADVISORS_2026-09-30.md P7)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                  WHERE p.oid = v_oid AND p.prokind = 'f' AND p.pronargs = 0 AND p.prorettype = 'trigger'::regtype AND l.lanname = 'plpgsql'
                    AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND NOT p.proretset) THEN
    RAISE EXCEPTION '20270309b: trg_pontaj_co_autogen() nu e trigger-ul plpgsql DEFINER al lui postgres - nimic schimbat';
  END IF;
  -- folosita EXACT de cele doua trigger-e de pe pontaj_records, ambele active (numele citite pe productie)
  IF (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C") FROM pg_trigger t WHERE t.tgfoid = v_oid)
     IS DISTINCT FROM 'pontaj_records.trg_pontaj_co_autogen_ins:O,pontaj_records.trg_pontaj_co_autogen_upd:O' THEN
    RAISE EXCEPTION '20270309b: trg_pontaj_co_autogen() nu e folosita exact de trg_pontaj_co_autogen_ins / _upd (active) pe pontaj_records - nimic schimbat';
  END IF;
  SELECT p.prosrc INTO v_src FROM pg_proc p WHERE p.oid = v_oid;
  -- corpul vechi nu are optiuni de compilator (#...) la inceput: ar trebui sa ramana primele in corp, deci nu se poate imbrica
  IF ltrim(v_src, ' ' || chr(9) || chr(10) || chr(13)) LIKE '#%' THEN
    RAISE EXCEPTION '20270309b: corpul are optiuni de compilator la inceput - nimic schimbat';
  END IF;
  -- nicio coliziune de nume cu variabilele blocului exterior (co403_*): corpul vechi nu contine deloc "co403", oricum scris / citat
  IF strpos(lower(v_src), 'co403') > 0 THEN
    RAISE EXCEPTION '20270309b: corpul vechi foloseste deja identificatori co403 (coliziune cu blocul exterior) - nimic schimbat';
  END IF;
  -- fotografia INAINTE: corpul, atributele functiei (fara corp), trigger-ele ei, restul functiilor / trigger-elor / tabelelor / politicilor din public
  PERFORM set_config('gazpet.co403_md5_vechi', md5(v_src), true);
  PERFORM set_config('gazpet.co403_oid', v_oid::text, true);
  PERFORM set_config('gazpet.co403_atribute', (SELECT md5(concat_ws('|', pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
      p.provolatile, p.procost, p.prorows, p.proleakproof, p.proisstrict, p.proparallel, p.prolang, p.prorettype, p.pronargs, p.prokind, p.proretset,
      coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-'))) FROM pg_proc p WHERE p.oid = v_oid), true);
  PERFORM set_config('gazpet.co403_triggere', (SELECT md5(string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid),
      ',' ORDER BY t.tgname COLLATE "C")) FROM pg_trigger t WHERE t.tgfoid = v_oid), true);
  PERFORM set_config('gazpet.co403_alte', (SELECT md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef, coalesce(p.proconfig::text, '-'),
        coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.procost, p.prorows, p.proleakproof, p.proisstrict, p.proparallel, p.prokind,
        coalesce(obj_description(p.oid, 'pg_proc'), '-')), ',' ORDER BY p.oid::regprocedure::text COLLATE "C"))
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_oid)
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

-- --- Invelirea: corpul vechi VERBATIM intr-un bloc interior; 42501 din el = pontaj salvat, cerere negenerata ----------------------------
-- Blocul interior se termina fie cu ";" (cand corpul vechi nu are ";" dupa END), fie fara (cand il are): plpgsql refuza un ";" in plus,
-- deci se incearca intai varianta cu ";" si, la eroare de SINTAXA, cea fara. Exact una compileaza; postconditia o verifica pe amprenta.
DO $invelire$
DECLARE
  v_oid oid := to_regprocedure('public.trg_pontaj_co_autogen()');
  v_src text; v_def text; v_tag text; v_cap text; v_nou text; v_tag_nou text; v_k integer; v_term text; v_antet text;
  v_p1 text := chr(10) || '-- 20270309b inceput: generarea automata a cererii de concediu din pontaj nu mai poate opri salvarea pontajului.' || chr(10)
    || '-- Un refuz de drept (SQLSTATE 42501, de ex. poarta HR a cererilor) anuleaza doar efectele corpului anterior; randul de pontaj se' || chr(10)
    || '-- salveaza neschimbat, iar cererea o genereaza HR din Concedii sau consolidarea zilnica. Corpul anterior urmeaza VERBATIM.' || chr(10)
    || '-- Amprente la aplicare: corp ';
  v_pa text := ' atribute ';
  v_pt text := ' trigger-e ';
  v_p2 text := chr(10) || 'DECLARE' || chr(10) || '  co403_rand_initial record;' || chr(10) || '  co403_mesaj text;' || chr(10)
    || 'BEGIN' || chr(10) || '  co403_rand_initial := NEW;' || chr(10) || '  -- 20270309b corpul anterior:' || chr(10);
  v_coada text := '  -- 20270309b sfarsitul corpului anterior' || chr(10)
    || 'EXCEPTION WHEN insufficient_privilege THEN' || chr(10)
    || '  GET STACKED DIAGNOSTICS co403_mesaj = MESSAGE_TEXT;' || chr(10)
    || '  -- doar texte constante (niciodata mesajul brut al erorii)' || chr(10)
    || '  RAISE NOTICE ''20270309b: cererea de concediu din pontaj nu s-a generat (%)'', CASE WHEN co403_mesaj IN (''CONCEDIU_CREARE_REFUZATA'','
    || ' ''CONCEDIU_TRANZITIE_REFUZATA'', ''CONCEDIU_ANULARE_REFUZATA'', ''CONCEDIU_COLOANE_REFUZATE'', ''CONCEDIU_CERERE_PROPRIE'','
    || ' ''CONCEDIU_CALE_NEAUTORIZATA'', ''PORTAL_ACCESS_DENIED'') THEN co403_mesaj ELSE ''alt refuz de drept'' END;' || chr(10)
    || '  IF TG_OP = ''DELETE'' THEN' || chr(10) || '    RETURN OLD;' || chr(10) || '  END IF;' || chr(10)
    || '  RETURN co403_rand_initial;' || chr(10) || 'END' || chr(10);
BEGIN
  SELECT p.prosrc INTO v_src FROM pg_proc p WHERE p.oid = v_oid;
  v_def := pg_get_functiondef(v_oid);
  -- delimitatorul ales de pg_get_functiondef: $function$ + "x"-uri pana nu mai apare in corp
  v_k := 0;
  WHILE strpos(v_src, '$function' || repeat('x', v_k)) > 0 LOOP v_k := v_k + 1; END LOOP;
  v_tag := '$function' || repeat('x', v_k) || '$';
  v_cap := left(v_def, length(v_def) - length(v_tag) - length(v_src) - length(v_tag) - 1);
  -- definitia = antet + delimitator + corp + delimitator + LF, cu antetul terminat in "AS " (antetul poate contine "$", de ex. "$user")
  IF v_def IS DISTINCT FROM v_cap || v_tag || v_src || v_tag || chr(10) OR right(v_cap, 4) IS DISTINCT FROM chr(10) || 'AS '
     OR left(v_cap, length('CREATE OR REPLACE FUNCTION public.trg_pontaj_co_autogen()' || chr(10)))
        IS DISTINCT FROM 'CREATE OR REPLACE FUNCTION public.trg_pontaj_co_autogen()' || chr(10) THEN
    RAISE EXCEPTION '20270309b: definitia din catalog nu are forma asteptata (antet / delimitator) - nimic schimbat';
  END IF;
  v_antet := v_p1 || md5(v_src) || v_pa || current_setting('gazpet.co403_atribute', true) || v_pt || current_setting('gazpet.co403_triggere', true) || v_p2;
  FOREACH v_term IN ARRAY ARRAY[chr(10) || ';' || chr(10), chr(10)] LOOP
    v_nou := v_antet || v_src || v_term || v_coada;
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
    || '-- salveaza neschimbat, iar cererea o genereaza HR din Concedii sau consolidarea zilnica. Corpul anterior urmeaza VERBATIM.' || chr(10)
    || '-- Amprente la aplicare: corp ';
  c_pa CONSTANT text := ' atribute ';
  c_pt CONSTANT text := ' trigger-e ';
  c_p2 CONSTANT text := chr(10) || 'DECLARE' || chr(10) || '  co403_rand_initial record;' || chr(10) || '  co403_mesaj text;' || chr(10)
    || 'BEGIN' || chr(10) || '  co403_rand_initial := NEW;' || chr(10) || '  -- 20270309b corpul anterior:' || chr(10);
  c_coada CONSTANT text := '  -- 20270309b sfarsitul corpului anterior' || chr(10)
    || 'EXCEPTION WHEN insufficient_privilege THEN' || chr(10)
    || '  GET STACKED DIAGNOSTICS co403_mesaj = MESSAGE_TEXT;' || chr(10)
    || '  -- doar texte constante (niciodata mesajul brut al erorii)' || chr(10)
    || '  RAISE NOTICE ''20270309b: cererea de concediu din pontaj nu s-a generat (%)'', CASE WHEN co403_mesaj IN (''CONCEDIU_CREARE_REFUZATA'','
    || ' ''CONCEDIU_TRANZITIE_REFUZATA'', ''CONCEDIU_ANULARE_REFUZATA'', ''CONCEDIU_COLOANE_REFUZATE'', ''CONCEDIU_CERERE_PROPRIE'','
    || ' ''CONCEDIU_CALE_NEAUTORIZATA'', ''PORTAL_ACCESS_DENIED'') THEN co403_mesaj ELSE ''alt refuz de drept'' END;' || chr(10)
    || '  IF TG_OP = ''DELETE'' THEN' || chr(10) || '    RETURN OLD;' || chr(10) || '  END IF;' || chr(10)
    || '  RETURN co403_rand_initial;' || chr(10) || 'END' || chr(10);
BEGIN
  SELECT p.prosrc INTO v_src FROM pg_proc p WHERE p.oid = v_oid;
  v_cap := c_p1 || v_m || c_pa || current_setting('gazpet.co403_atribute', true) || c_pt || current_setting('gazpet.co403_triggere', true) || c_p2;
  -- corpul nou = antet (cu amprentele de la aplicare) + corpul vechi + una din cele doua terminatii + coada, exact
  IF v_m IS NULL OR v_m !~ '^[0-9a-f]{32}$' OR left(v_src, length(v_cap)) IS DISTINCT FROM v_cap THEN
    RAISE EXCEPTION '20270309b post: antetul corpului nou';
  END IF;
  v_corp := substr(v_src, length(v_cap) + 1);
  IF NOT ((right(v_corp, length(chr(10) || ';' || chr(10) || c_coada)) = chr(10) || ';' || chr(10) || c_coada
           AND md5(left(v_corp, length(v_corp) - length(chr(10) || ';' || chr(10) || c_coada))) = v_m)
          OR (right(v_corp, length(chr(10) || c_coada)) = chr(10) || c_coada
           AND md5(left(v_corp, length(v_corp) - length(chr(10) || c_coada))) = v_m)) THEN
    RAISE EXCEPTION '20270309b post: corpul vechi nu e VERBATIM in blocul interior';
  END IF;
  -- atributele functiei (OID, proprietar, DEFINER, configuratie, volatilitate, cost, ACL, comentariu) si trigger-ele ei: neschimbate
  IF v_oid::text IS DISTINCT FROM current_setting('gazpet.co403_oid', true)
     OR (SELECT md5(concat_ws('|', pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'),
      p.provolatile, p.procost, p.prorows, p.proleakproof, p.proisstrict, p.proparallel, p.prolang, p.prorettype, p.pronargs, p.prokind, p.proretset,
      coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-'))) FROM pg_proc p WHERE p.oid = v_oid)
        IS DISTINCT FROM current_setting('gazpet.co403_atribute', true)
     OR (SELECT md5(string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid),
      ',' ORDER BY t.tgname COLLATE "C")) FROM pg_trigger t WHERE t.tgfoid = v_oid) IS DISTINCT FROM current_setting('gazpet.co403_triggere', true) THEN
    RAISE EXCEPTION '20270309b post: atributele / trigger-ele trg_pontaj_co_autogen() s-au schimbat';
  END IF;
  -- nimic altceva schimbat in public: functii (corp + atribute), trigger-e, tabele (ACL, RLS, proprietar), politici
  IF (SELECT md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef, coalesce(p.proconfig::text, '-'),
        coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.procost, p.prorows, p.proleakproof, p.proisstrict, p.proparallel, p.prokind,
        coalesce(obj_description(p.oid, 'pg_proc'), '-')), ',' ORDER BY p.oid::regprocedure::text COLLATE "C"))
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_oid)
    || (SELECT md5(string_agg(concat_ws(':', t.tgrelid::regclass::text || '.' || t.tgname, t.tgtype, t.tgenabled, t.tgfoid::regprocedure::text, pg_get_triggerdef(t.oid)),
        ',' ORDER BY t.tgrelid::regclass::text COLLATE "C", t.tgname COLLATE "C"))
        FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal)
    || (SELECT md5(string_agg(concat_ws(':', c.relname, c.relkind, coalesce(c.relacl::text, '-'), c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner)),
        ',' ORDER BY c.relname COLLATE "C")) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace)
    || coalesce((SELECT md5(string_agg(concat_ws(':', p.polrelid::regclass::text, p.polname, p.polcmd, p.polpermissive, p.polroles::text,
        coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-')),
        ',' ORDER BY p.polrelid::regclass::text COLLATE "C", p.polname COLLATE "C")) FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
        WHERE c.relnamespace = 'public'::regnamespace), '-')
     IS DISTINCT FROM current_setting('gazpet.co403_alte', true) THEN
    RAISE EXCEPTION '20270309b post: alte functii / trigger-e / tabele / politici din public s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270309b_pontaj_co_autogen_fara_blocare:' || txid_current() THEN
    RAISE EXCEPTION '20270309b: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.co403_md5_vechi', '', true);
  PERFORM set_config('gazpet.co403_oid', '', true);
  PERFORM set_config('gazpet.co403_atribute', '', true);
  PERFORM set_config('gazpet.co403_triggere', '', true);
  PERFORM set_config('gazpet.co403_alte', '', true);
END $post$;
