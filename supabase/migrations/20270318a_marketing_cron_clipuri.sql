-- Version 20270318100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270318a - Marketing: ceasul de 10 minute porneste si pentru clipurile in prelucrare / incercarile intrerupte.
--   Fapt (productie, 26.12.2026): postarea 10 (clip) a ramas 'in_procesare' 2 ore desi clipul era pe pagina; "Verifica acum" a rezolvat-o
--   imediat. Cauza: public.marketing_cron_tick() iesea daca nu exista nicio postare 'aprobata' cu programat_la trecut, deci meta-publish
--   {actiune: publica_programate} - care verifica si clipurile 'in_procesare' si incercarile 'in_publicare' blocate - nu era chemat.
-- Ce face (o tranzactie; o deschide runner-ul, fisierul nu are BEGIN / COMMIT): CREATE OR REPLACE public.marketing_cron_tick(). Liniile de
--   azi raman VERBATIM; corpul nou = corpul de azi cu (a) variabile noi dupa "DECLARE s text;", (b) linia conditiei de iesire ("IF NOT EXISTS
--   ... THEN RETURN; END IF;") inlocuita de inchiderea locala + conditia extinsa, (c) citirea secretului + apelul inchise intr-un bloc
--   (verificat de supabase/tests/20270318a_marketing_cron_clipuri.test.js: scoaterea exacta a adaugirilor da corpul de azi).
--   1. Inchiderea LOCALA (fara niciun apel extern, la fiecare tick): orice postare 'in_procesare' / 'in_publicare' cu publicare_inceput_la
--      mai vechi de 25 h trece in 'de_verificat' cu mesaj pentru om (fara retrimitere), oricate ar fi si chiar daca meta-publish e stricat
--      sau verifica doar 20 / apel. Conditia pe stare + varsta se reevalueaza pe rand: un rezultat scris intre timp de meta-publish
--      (publicata / eroare) ramane. Fiecare rand in blocul lui de exceptie: un rand refuzat nu anuleaza restul lotului; refuzurile raman in
--      jurnalul bazei (WARNING cu numarul si id-urile, la fiecare tick cat persista), iar plafonul de 25 h din pasul 2 le tine in afara
--      apelurilor; publicarile programate nu se opresc.
--   3. Apelul (secretul + coada pg_net) in blocul lui: o eroare SQL acolo nu anuleaza inchiderile facute in acelasi tick (WARNING); fara
--      nicio inchidere eroarea merge mai departe ca azi (tick-ul pica, vizibil in jurnalul cron-ului).
--   2. Ceasul porneste meta-publish daca:
--     * exista o postare 'aprobata' cu programat_la <= now() (ca azi, conditia neschimbata), SAU
--     * exista o postare 'in_procesare' cu publicare_inceput_la in ultimele 25 h, SAU
--     * exista o postare 'in_publicare' cu publicare_inceput_la mai vechi de 15 min (= INCERCARE_BLOCATA_MS din meta-publish/acces.ts,
--       acelasi prag ca filtrul .lt('publicare_inceput_la', limita) al functiei) si tot in ultimele 25 h.
--   Plafonul de 25 h = PROCESARE_PLAFON_MS (24 h, meta-publish/acces.ts) + CEAS_REZERVA_MS (1 h). Dupa 24 h meta-publish trece clipul
--   nepregatit (sau necitibil) in 'de_verificat' cu mesaj pentru om; ora de rezerva lasa ceasului 6 tick-uri sa prinda trecerea, iar ce
--   ramane (lot mare, functie stricata) il inchide pasul 1. Dupa 25 h nicio postare nu mai porneste apeluri (cel mult ~150 / incercare).
--   Testul de paritate leaga valorile.
-- Drepturi / identitate: neschimbate. CREATE OR REPLACE pastreaza proprietarul (postgres), oid-ul si ACL-ul (EXECUTE doar postgres +
--   service_role); antetul repeta exact SECURITY DEFINER + SET search_path TO 'public', 'pg_temp'. Verificate inainte si dupa.
-- Secretul: corpul il citeste din Vault la rulare, ca azi (nicio valoare in repo, in migrare sau in mesaje).
-- NU face: nicio schimbare pe cron.job (acelasi job, aceeasi comanda), tabele, politici, trigger-e, alte functii; nicio scriere de date
--   la aplicare (inchiderea locala ruleaza doar la tick-urile de dupa); niciun apel HTTP la aplicare.
-- Fisa de securitate a-e: (a) nu citeste continut extern (doar starile postarilor); (b) cheama meta-publish {publica_programate} -
--   publicarea programata o aprobase deja un om, verificarea clipurilor nu trimite nimic; acum si cand exista clipuri / incercari de
--   verificat (cel mult la 10 min, cel mult 25 h / incercare); NOU: scrie in marketing_postari doar trecerea incercarilor de peste 25 h in
--   'de_verificat' + mesajul (nu publica, nu retrimite, nu sterge; trigger-ul 20270315a o vede ca server); (c) DEFINER postgres, necesar
--   pentru Vault; (d) doar pg_cron (postgres) si service_role; (e) aprobarea, publicarea si "nu a aparut" raman clic de om.
-- Ordinea livrarii: independenta de functia meta-publish (fara ea, ceasul tot se opreste la 25 h; cu ea, clipul ajunge la om dupa 24 h).
-- Revenire: supabase/revenire/20270318a_marketing_cron_clipuri_ROLLBACK.sql (pune la loc corpul de azi daca functia e exact cea livrata).
-- IZO_PORTI: nu atinge niciun obiect amprentat de portile Izometrie (fara izo / executie_*, fara SQL dinamic, fara storage).
-- Ordinea lock-urilor (L06): la aplicare niciun lock pe tabele; CREATE OR REPLACE ia doar randul functiei din pg_proc (un tick care
--   ruleaza chiar atunci termina cu corpul vechi; urmatorul il foloseste pe cel nou). La rulare, inchiderea locala blocheaza doar randurile
--   expirate (ROW EXCLUSIVE pe tabel, ca orice UPDATE); meta-publish si ecranul scriu cate un rand pe cerere, deci fara ciclu.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270318a_marketing_cron_clipuri:' || txid_current() THEN
    RAISE EXCEPTION '20270318a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270318a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270318a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;

DO $pre$
DECLARE
  -- C_PRE inceput (md5 pe prosrc fara CR; corpul de azi = cel din supabase/revenire/20270318a_marketing_cron_clipuri_ROLLBACK.sql)
  c_vechi CONSTANT text := '0554897d02c068007c5a7783b5765004';
  -- C_PRE sfarsit
  v_oid oid := to_regprocedure('public.marketing_cron_tick()');
BEGIN
  IF v_oid IS NULL THEN
    RAISE EXCEPTION '20270318a: public.marketing_cron_tick() nu exista - nimic schimbat';
  END IF;
  -- corpul si atributele de azi, exact (o functie schimbata intre timp nu se rescrie orb)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_oid
                   AND md5(replace(p.prosrc, chr(13), '')) = c_vechi AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'void'::regtype
                   AND NOT p.proretset AND p.pronargs = 0 AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp']) THEN
    RAISE EXCEPTION '20270318a: marketing_cron_tick nu e in forma de azi (corp / DEFINER / proprietar / search_path) - nimic schimbat';
  END IF;
  -- ACL EXACT: beneficiar | cine a acordat | drept | transmisibil
  IF (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_oid) q)
     IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false', 'service_role|postgres|EXECUTE|false']::text[] THEN
    RAISE EXCEPTION '20270318a: drepturile pe marketing_cron_tick nu sunt cele de azi (postgres + service_role) - nimic schimbat';
  END IF;
  -- coloanele citite / scrise de corpul nou (20270315a aplicata): status / eroare text, programat_la / publicare_inceput_la / updated_at timestamptz
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname)
        FROM pg_attribute a WHERE a.attrelid = to_regclass('public.marketing_postari') AND NOT a.attisdropped
         AND a.attname IN ('status', 'programat_la', 'publicare_inceput_la', 'eroare', 'updated_at'))
     IS DISTINCT FROM 'eroare:text,programat_la:timestamp with time zone,publicare_inceput_la:timestamp with time zone,status:text,updated_at:timestamp with time zone' THEN
    RAISE EXCEPTION '20270318a: marketing_postari nu are coloanele din 20270315a - nimic schimbat';
  END IF;
  -- starea tinta a inchiderii locale e permisa de CHECK-ul din 20270315a
  IF NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = to_regclass('public.marketing_postari') AND c.contype = 'c'
                   AND c.conname = 'marketing_postari_status_lista' AND pg_get_constraintdef(c.oid) LIKE '%''de_verificat''%') THEN
    RAISE EXCEPTION '20270318a: marketing_postari nu permite starea de_verificat (20270315a) - nimic schimbat';
  END IF;
  -- inchiderea ruleaza ca proprietarul functiei (postgres, fara JWT): politicile "auth.uid() IS NOT NULL" nu trebuie sa-i ascunda randurile
  -- (altfel UPDATE-ul ar atinge 0 randuri fara eroare) -> postgres e proprietarul tabelului sau are BYPASSRLS, iar RLS nu e FORCE
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.marketing_postari') AND NOT c.relforcerowsecurity
                   AND (pg_get_userbyid(c.relowner) = 'postgres' OR EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname = 'postgres' AND r.rolbypassrls))) THEN
    RAISE EXCEPTION '20270318a: postgres nu ar vedea toate randurile marketing_postari (RLS) - nimic schimbat';
  END IF;
  -- fotografia INAINTE: oid-ul si restul functiilor din public (postconditia: neschimbate)
  PERFORM set_config('gazpet.mk318_oid', v_oid::text, true);
  PERFORM set_config('gazpet.mk318_alte', (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind),
        ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_oid), true);
END $pre$;

-- --- Ceasul: aceeasi functie, conditia de iesire extinsa (restul corpului verbatim) ---------------------------------------------------
CREATE OR REPLACE FUNCTION public.marketing_cron_tick() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE s text;
  -- 20270318a: inchiderea locala (cate s-au inchis / refuzat in acest tick, id-urile refuzate pentru jurnal)
  v_r record;
  v_inchise integer := 0;
  v_refuzate integer := 0;
  v_ids text := '';
BEGIN
  -- 20270318a: inchiderea LOCALA, fara niciun apel extern: o incercare ramasa 'in_procesare' / 'in_publicare' 25 h (PROCESARE_PLAFON_MS
  -- 24 h + CEAS_REZERVA_MS 1 h din meta-publish) trece la om ('de_verificat', mesaj pe postare), oricate ar fi si chiar daca meta-publish
  -- nu raspunde; NU se retrimite nimic. Conditia pe stare + varsta se reevalueaza pe rand: un rezultat scris intre timp de meta-publish
  -- (publicata / eroare) ramane. Fiecare rand in blocul lui: un rand refuzat (ex. o regula noua) nu anuleaza restul lotului; refuzurile
  -- raman in jurnalul bazei (WARNING cu id-urile, la fiecare tick cat persista), iar plafonul de 25 h din conditia de mai jos le tine in
  -- afara apelurilor. Lock-uri (L06): cate un rand din marketing_postari, in ordinea id; meta-publish si ecranul scriu cate un rand pe
  -- cerere (fara ciclu).
  FOR v_r IN SELECT id FROM public.marketing_postari
              WHERE status IN ('in_procesare', 'in_publicare') AND publicare_inceput_la <= now() - interval '25 hours' ORDER BY id LOOP
    BEGIN
      UPDATE public.marketing_postari
         SET status = 'de_verificat', updated_at = now(),
             eroare = CASE WHEN status = 'in_procesare'
               THEN 'Clipul a fost trimis la Facebook, dar in 24 de ore nu s-a putut confirma ca e gata. Verificarea automata s-a oprit si clipul NU se retrimite singur. Uita-te pe pagina de Facebook: daca a aparut, apasa "Verifica acum"; daca nu a aparut, apasa "Nu a aparut pe pagina" si o poti aproba din nou.'
               ELSE 'Publicarea s-a intrerupt fara raspuns si nu a putut fi verificata automat. Postarea NU se retrimite singura. Uita-te pe pagina de Facebook: daca a aparut, apasa "Verifica acum"; daca nu a aparut, apasa "Nu a aparut pe pagina" si o poti aproba din nou.' END
       WHERE id = v_r.id AND status IN ('in_procesare', 'in_publicare') AND publicare_inceput_la <= now() - interval '25 hours';
      IF FOUND THEN v_inchise := v_inchise + 1; END IF;
    EXCEPTION WHEN OTHERS THEN
      v_refuzate := v_refuzate + 1;
      IF v_refuzate <= 20 THEN v_ids := v_ids || ' ' || v_r.id; END IF;
    END;
  END LOOP;
  IF v_refuzate > 0 THEN
    RAISE WARNING '20270318a marketing_cron_tick: % incercari expirate NU au putut fi date omului (id:%), % inchise', v_refuzate, v_ids, v_inchise;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'aprobata' AND programat_la IS NOT NULL AND programat_la <= now())
     -- 20270318a: si clipurile la Facebook ('in_procesare') si incercarile intrerupte ('in_publicare' mai vechi de 15 min = INCERCARE_BLOCATA_MS
     -- din meta-publish), doar in primele 25 h de la inceputul incercarii (PROCESARE_PLAFON_MS 24 h + CEAS_REZERVA_MS 1 h): dupa plafon
     -- le inchide pasul de mai sus; limita ramane si aici, ca o incercare neinchisa (pasul a esuat) sa nu cheme functia la nesfarsit
     AND NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'in_procesare' AND publicare_inceput_la > now() - interval '25 hours')
     AND NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'in_publicare' AND publicare_inceput_la < now() - interval '15 minutes'
                       AND publicare_inceput_la > now() - interval '25 hours') THEN RETURN; END IF;
  -- 20270318a: apelul (secretul + coada pg_net, liniile de azi neschimbate) in blocul lui: o eroare SQL aici nu mai anuleaza inchiderile
  -- de mai sus; fara nicio inchidere in acest tick eroarea merge mai departe exact ca azi (tick-ul pica, vizibil in jurnalul cron-ului).
  BEGIN
  SELECT decrypted_secret INTO s FROM vault.decrypted_secrets WHERE name = 'MARKETING_CRON_SECRET' LIMIT 1;
  PERFORM net.http_post(
    url := 'https://dxczwkbciseqniprspcu.supabase.co/functions/v1/meta-publish',
    headers := jsonb_build_object('Content-Type','application/json','x-marketing-secret', s),
    body := '{"actiune":"publica_programate"}'::jsonb,
    timeout_milliseconds := 120000);
  EXCEPTION WHEN OTHERS THEN
    IF v_inchise = 0 THEN RAISE; END IF;
    RAISE WARNING '20270318a marketing_cron_tick: apelul nu a putut fi pus in coada (%); cele % inchideri locale raman', SQLSTATE, v_inchise;
  END;
END $$;

-- --- Postconditii --------------------------------------------------------------------------------------------------------------------
DO $post$
DECLARE
  -- C_POST inceput (md5 pe prosrc fara CR al corpului de mai sus)
  c_nou CONSTANT text := '538d0596a01f2b06d404d9bc9e8f0cd0';
  -- C_POST sfarsit
  v_oid oid := to_regprocedure('public.marketing_cron_tick()');
BEGIN
  IF v_oid IS NULL OR v_oid::text IS DISTINCT FROM current_setting('gazpet.mk318_oid', true) THEN
    RAISE EXCEPTION '20270318a post: marketing_cron_tick are alt oid (a fost recreata, nu inlocuita)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_oid
                   AND md5(replace(p.prosrc, chr(13), '')) = c_nou AND p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prorettype = 'void'::regtype AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proconfig = ARRAY['search_path=public, pg_temp']) THEN
    RAISE EXCEPTION '20270318a post: marketing_cron_tick nu are corpul / atributele livrate';
  END IF;
  IF (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_oid) q)
     IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false', 'service_role|postgres|EXECUTE|false']::text[]
     OR has_function_privilege('anon', v_oid, 'EXECUTE') OR has_function_privilege('authenticated', v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION '20270318a post: drepturile pe marketing_cron_tick s-au schimbat';
  END IF;
  IF (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind),
        ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_oid)
     IS DISTINCT FROM current_setting('gazpet.mk318_alte', true) THEN
    RAISE EXCEPTION '20270318a post: alte functii din public s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270318a_marketing_cron_clipuri:' || txid_current() THEN
    RAISE EXCEPTION '20270318a: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.mk318_oid', '', true);
  PERFORM set_config('gazpet.mk318_alte', '', true);
END $post$;
