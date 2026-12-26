-- Version 20270318100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270318a - Marketing: ceasul de 10 minute porneste si pentru clipurile in prelucrare / incercarile intrerupte; codul clipului cunoscut
--   nu primeste "nu a aparut" din client (garda in baza).
--   Fapt (productie, 26.12.2026): postarea 10 (clip) a ramas 'in_procesare' 2 ore desi clipul era pe pagina; "Verifica acum" a rezolvat-o
--   imediat. Cauza: public.marketing_cron_tick() iesea daca nu exista nicio postare 'aprobata' cu programat_la trecut, deci meta-publish
--   {actiune: publica_programate} - care verifica si clipurile 'in_procesare' si incercarile 'in_publicare' blocate - nu era chemat.
-- Ce face (o tranzactie; o deschide runner-ul, fisierul nu are BEGIN / COMMIT): CREATE OR REPLACE public.marketing_cron_tick() + un trigger
--   nou pe marketing_postari. Liniile de azi ale ceasului raman VERBATIM; corpul nou = corpul de azi cu (a) variabile noi dupa "DECLARE s text;",
--   (b) linia conditiei de iesire ("IF NOT EXISTS ... THEN RETURN; END IF;") inlocuita de inchiderea locala + conditia extinsa, (c) citirea
--   secretului + apelul inchise intr-un bloc (verificat de supabase/tests/20270318a_marketing_cron_clipuri.test.js: scoaterea exacta a
--   adaugirilor da corpul de azi).
--   1. Inchiderea LOCALA (fara niciun apel extern, la fiecare tick): orice incercare 'in_publicare' (functia oprita la jumatate, rezultat
--      NECUNOSCUT) cu publicare_inceput_la mai vechi de 25 h trece in 'de_verificat' cu mesaj pentru om (fara retrimitere), oricate ar fi si
--      chiar daca meta-publish e stricat sau verifica doar 20 / apel. Clipurile 'in_procesare' NU se inchid (r2, Astra 6.3 P1-01): Facebook
--      a spus explicit ca le prelucreaza si avem codul lor; la om ar primi cale de republicare (dublura cand primul apare). Randurile
--      expirate se iau cu FOR UPDATE SKIP LOCKED (r2, P1-03): un rand tinut blocat de alta tranzactie e sarit (il prinde tick-ul urmator),
--      nu asteptat - publicarile programate nu intarzie. Conditia pe stare + varsta se reevalueaza pe rand: un rezultat scris intre timp de
--      meta-publish ramane. Fiecare rand in blocul lui de exceptie: un rand refuzat nu anuleaza restul lotului; refuzurile raman in jurnalul
--      bazei (WARNING cu numarul si id-urile, la fiecare tick cat persista), iar limita de 25 h din pasul 2 le tine in afara apelurilor.
--   2. Ceasul porneste meta-publish daca:
--     * exista o postare 'aprobata' cu programat_la <= now() (ca azi, conditia neschimbata), SAU
--     * exista un clip 'in_procesare' din ultimele 24 h (CLIP_VERIFICARE_DEASA_MS: in prima zi la fiecare tick) SAU unul mai vechi a carui
--       ultima verificare (updated_at, mutat de functie la fiecare verificare fara rezultat) e mai veche de 6 h (CLIP_VERIFICARE_RARA_MS:
--       apoi rar, cat timp Facebook spune "se prelucreaza"; nu exista plafon care sa-l duca la om), SAU
--     * exista o postare 'in_publicare' cu publicare_inceput_la mai vechi de 15 min (= INCERCARE_BLOCATA_MS din meta-publish/acces.ts,
--       acelasi prag ca filtrul .lt('publicare_inceput_la', limita) al functiei) si din ultimele 25 h (INCERCARE_INCHIDERE_MS; peste,
--       pasul 1 le-a inchis sau le va inchide).
--   Functia selecteaza EXACT aceleasi randuri (aceleasi praguri; testul de paritate leaga valorile), deci un rand pe care ceasul nu-l mai
--   urmareste nu ocupa locurile din apel. Cu functia stricata (nu muta updated_at), un clip vechi tine ceasul la fiecare tick, ca in prima
--   zi: vizibil in jurnalul pg_net; clipul ramane 'in_procesare' si se vede in ecran ("de peste o zi").
--   3. Apelul (secretul + coada pg_net) in blocul lui: o eroare SQL acolo nu anuleaza inchiderile facute in acelasi tick (WARNING); fara
--      nicio inchidere eroarea merge mai departe ca azi (tick-ul pica, vizibil in jurnalul cron-ului).
--   4. (r5 Jakarinos P1) Trigger NOU public.fn_marketing_postari_clip_cunoscut() (INVOKER, BEFORE UPDATE FOR EACH ROW pe marketing_postari,
--      numit ca sa ruleze INAINTEA lui trg_marketing_postari_reguli - ordinea alfabetica): din client (authenticated / anon), o postare
--      'de_verificat' care are deja codul clipului primit de la Facebook (fb_video_id) NU poate trece in 'eroare' ("nu a aparut pe pagina"):
--      reaprobarea ar retrimite clipul (dublura cand primul apare). Refuz PT409 'MARKETING_CLIP_CUNOSCUT'. Serverul (service_role =
--      meta-publish, cu raspunsul lui Facebook "eroare de prelucrare"; postgres) trece neatins; trigger-ul din 20270315a ramane neschimbat
--      si da restul regulilor. Pana acum interdictia era doar in ecran (butonul ascuns + garda din handler); un client vechi sau un PATCH
--      direct o puteau ocoli.
-- Drepturi / identitate: neschimbate pe ceas (CREATE OR REPLACE pastreaza proprietarul (postgres), oid-ul si ACL-ul: EXECUTE doar postgres +
--   service_role; antetul repeta exact SECURITY DEFINER + SET search_path TO 'public', 'pg_temp'). Functia trigger noua: INVOKER, proprietar
--   postgres, EXECUTE retras de la PUBLIC / anon / authenticated / service_role (trigger-ul ruleaza oricum, ca fn_marketing_postari_reguli).
--   Verificate inainte si dupa.
-- Secretul: corpul il citeste din Vault la rulare, ca azi (nicio valoare in repo, in migrare sau in mesaje).
-- NU face: nicio schimbare pe cron.job (acelasi job, aceeasi comanda), tabele, politici, alte functii (si nu modifica trigger-ul 20270315a);
--   nicio scriere de date la aplicare (inchiderea locala ruleaza doar la tick-urile de dupa); niciun apel HTTP la aplicare.
-- Fisa de securitate a-e: (a) nu citeste continut extern (doar starile postarilor); (b) cheama meta-publish {publica_programate} -
--   publicarea programata o aprobase deja un om, verificarea clipurilor nu trimite nimic; acum si cand exista clipuri / incercari de
--   verificat (cel mult la 10 min, cel mult 25 h / incercare); NOU: scrie in marketing_postari doar trecerea incercarilor de peste 25 h in
--   'de_verificat' + mesajul (doar 'in_publicare'; nu publica, nu retrimite, nu sterge; trigger-ul 20270315a o vede ca server); trigger-ul
--   nou doar REFUZA o scriere a clientului (nu scrie nimic); (c) ceasul DEFINER postgres, necesar pentru Vault; trigger-ul INVOKER (ca
--   apelantul); (d) ceasul: doar pg_cron (postgres) si service_role; (e) aprobarea, publicarea si "nu a aparut" raman clic de om.
-- Ordinea livrarii: impreuna cu functia meta-publish din acelasi PR (selectia ei are aceleasi praguri; functia de azi ar duce clipurile de
--   peste 24 h la om si ar lega un cod peste altul - exact ce repara r2).
-- Revenire: supabase/revenire/20270318a_marketing_cron_clipuri_ROLLBACK.sql (pune la loc corpul de azi daca functia e exact cea livrata;
--   scoate trigger-ul si functia lui daca sunt exact cele livrate).
-- IZO_PORTI: nu atinge niciun obiect amprentat de portile Izometrie (fara izo / executie_*, fara SQL dinamic, fara storage).
-- Ordinea lock-urilor (L06): CREATE OR REPLACE ia doar randul functiei din pg_proc (un tick care ruleaza chiar atunci termina cu corpul
--   vechi; urmatorul il foloseste pe cel nou); CREATE TRIGGER ia SHARE ROW EXCLUSIVE pe marketing_postari (asteapta scrierile in curs cel
--   mult lock_timeout = 2 s din garda; ocupat = 55P03, migrarea pica INTREAGA, nimic schimbat, se reia). Ordinea aici: functia ceasului
--   (pg_proc) -> functia trigger (pg_proc) -> tabela; nimeni altcineva nu ia pg_proc si apoi tabela. La rulare, inchiderea locala blocheaza
--   doar randurile expirate pe care le ia (FOR UPDATE SKIP LOCKED: niciodata nu asteapta un rand blocat de altcineva; ROW EXCLUSIVE pe
--   tabel, ca orice UPDATE); meta-publish si ecranul scriu cate un rand pe cerere, deci fara ciclu. Proba cu doua sesiuni pe clona:
--   supabase/tests/20270318a_marketing_cron_clipuri_concurenta.sh.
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
  v_tabel oid := to_regclass('public.marketing_postari');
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
  -- coloanele citite / scrise de corpul nou si de trigger (20270315a aplicata): status / eroare / fb_video_id text, programat_la /
  -- publicare_inceput_la / updated_at timestamptz
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname)
        FROM pg_attribute a WHERE a.attrelid = v_tabel AND NOT a.attisdropped
         AND a.attname IN ('status', 'programat_la', 'publicare_inceput_la', 'eroare', 'updated_at', 'fb_video_id'))
     IS DISTINCT FROM 'eroare:text,fb_video_id:text,programat_la:timestamp with time zone,publicare_inceput_la:timestamp with time zone,status:text,updated_at:timestamp with time zone' THEN
    RAISE EXCEPTION '20270318a: marketing_postari nu are coloanele din 20270315a - nimic schimbat';
  END IF;
  -- starea tinta a inchiderii locale e permisa de CHECK-ul din 20270315a
  IF NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = v_tabel AND c.contype = 'c'
                   AND c.conname = 'marketing_postari_status_lista' AND pg_get_constraintdef(c.oid) LIKE '%''de_verificat''%') THEN
    RAISE EXCEPTION '20270318a: marketing_postari nu permite starea de_verificat (20270315a) - nimic schimbat';
  END IF;
  -- inchiderea ruleaza ca proprietarul functiei (postgres, fara JWT): politicile "auth.uid() IS NOT NULL" nu trebuie sa-i ascunda randurile
  -- (altfel UPDATE-ul ar atinge 0 randuri fara eroare) -> postgres e proprietarul tabelului sau are BYPASSRLS, iar RLS nu e FORCE
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = v_tabel AND NOT c.relforcerowsecurity
                   AND (pg_get_userbyid(c.relowner) = 'postgres' OR EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname = 'postgres' AND r.rolbypassrls))) THEN
    RAISE EXCEPTION '20270318a: postgres nu ar vedea toate randurile marketing_postari (RLS) - nimic schimbat';
  END IF;
  -- trigger-ul nou completeaza regulile din 20270315a: trigger-ul lor trebuie sa fie exact cel de azi (BEFORE INSERT OR UPDATE, pe rand,
  -- fn_marketing_postari_reguli), iar numele / functia noua sa nu existe
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_tabel AND t.tgname = 'trg_marketing_postari_reguli' AND NOT t.tgisinternal
                   AND t.tgfoid = to_regprocedure('public.fn_marketing_postari_reguli()') AND t.tgtype = 23 AND t.tgenabled = 'O') THEN
    RAISE EXCEPTION '20270318a: trg_marketing_postari_reguli (20270315a) nu e in forma de azi - nimic schimbat';
  END IF;
  IF to_regprocedure('public.fn_marketing_postari_clip_cunoscut()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_tabel AND t.tgname = 'trg_marketing_postari_clip_cunoscut') THEN
    RAISE EXCEPTION '20270318a: fn_marketing_postari_clip_cunoscut / trg_marketing_postari_clip_cunoscut exista deja - nimic schimbat';
  END IF;
  -- fotografia INAINTE: oid-ul ceasului, restul functiilor din public (postconditia: neschimbate, in afara celor doua ale migrarii) si
  -- trigger-ele tabelului (postconditia: doar cel nou in plus)
  PERFORM set_config('gazpet.mk318_oid', v_oid::text, true);
  PERFORM set_config('gazpet.mk318_alte', (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind),
        ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_oid
         AND p.oid IS DISTINCT FROM to_regprocedure('public.fn_marketing_postari_clip_cunoscut()')), true);
  PERFORM set_config('gazpet.mk318_trg', (SELECT coalesce(string_agg(t.tgname || ':' || t.tgfoid::regprocedure::text || ':' || t.tgtype || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C"), '-')
        FROM pg_trigger t WHERE t.tgrelid = v_tabel AND NOT t.tgisinternal), true);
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
  -- 20270318a: inchiderea LOCALA, fara niciun apel extern: o incercare ramasa 'in_publicare' 25 h (INCERCARE_INCHIDERE_MS din meta-publish;
  -- functia oprita la jumatate, rezultat necunoscut) trece la om ('de_verificat', mesaj pe postare), oricate ar fi si chiar daca meta-publish
  -- nu raspunde; NU se retrimite nimic. Clipurile 'in_procesare' NU se inchid: Facebook a spus ca le prelucreaza si avem codul lor (la om ar
  -- primi cale de republicare). Randurile se iau cu FOR UPDATE SKIP LOCKED: unul blocat de alta tranzactie e sarit (tick-ul urmator), nu
  -- asteptat. Conditia pe stare + varsta se reevalueaza pe rand: un rezultat scris intre timp de meta-publish ramane. Fiecare rand in blocul
  -- lui: un rand refuzat (ex. o regula noua) nu anuleaza restul lotului; refuzurile raman in jurnalul bazei (WARNING cu id-urile, la fiecare
  -- tick cat persista), iar limita de 25 h din conditia de mai jos le tine in afara apelurilor. Lock-uri (L06): cate un rand din
  -- marketing_postari, in ordinea id, fara asteptare; meta-publish si ecranul scriu cate un rand pe cerere (fara ciclu).
  FOR v_r IN SELECT id FROM public.marketing_postari
              WHERE status = 'in_publicare' AND publicare_inceput_la <= now() - interval '25 hours' ORDER BY id FOR UPDATE SKIP LOCKED LOOP
    BEGIN
      UPDATE public.marketing_postari
         SET status = 'de_verificat', updated_at = now(),
             eroare = 'Publicarea s-a intrerupt fara raspuns si nu a putut fi verificata automat. Postarea NU se retrimite singura. Uita-te pe pagina de Facebook: daca a aparut, apasa "Verifica acum"; daca nu a aparut, apasa "Nu a aparut pe pagina" si o poti aproba din nou.'
       WHERE id = v_r.id AND status = 'in_publicare' AND publicare_inceput_la <= now() - interval '25 hours';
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
     -- 20270318a: si clipurile la Facebook ('in_procesare'): in prima zi la fiecare tick (CLIP_VERIFICARE_DEASA_MS din meta-publish), apoi
     -- rar, doar cand ultima verificare (updated_at, mutat de functie) e mai veche de 6 h (CLIP_VERIFICARE_RARA_MS) - cat timp Facebook spune
     -- "se prelucreaza", fara plafon care sa le duca la om; si incercarile intrerupte ('in_publicare' mai vechi de 15 min =
     -- INCERCARE_BLOCATA_MS) din primele 25 h (peste, le inchide pasul de mai sus; limita ramane si aici, ca o incercare neinchisa - pasul a
     -- esuat - sa nu cheme functia la nesfarsit). Functia selecteaza exact aceleasi randuri.
     AND NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'in_procesare'
                       AND (publicare_inceput_la > now() - interval '24 hours' OR updated_at < now() - interval '6 hours'))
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

-- --- Codul clipului cunoscut: "nu a aparut" refuzat din client (trigger INVOKER, inaintea regulilor 20270315a) ------------------------------
-- Erori: PT409 'MARKETING_CLIP_CUNOSCUT' (ecranul il traduce: src/marketing/marketingStari.js). Serverul trece neatins.
CREATE FUNCTION public.fn_marketing_postari_clip_cunoscut() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $tg$
BEGIN
  -- 20270318a (r5): din client, o postare 'de_verificat' cu codul clipului primit de la Facebook (fb_video_id) NU trece in 'eroare'
  -- ("nu a aparut pe pagina"): reaprobarea ar retrimite clipul (dublura). Doar serverul (meta-publish, cu raspunsul lui Facebook) o poate
  -- duce in 'eroare'. Conditia e pe OLD (un client care ar goli codul in aceeasi scriere e oprit de fn_marketing_postari_reguli).
  IF current_user IN ('authenticated', 'anon') AND OLD.status = 'de_verificat' AND NEW.status = 'eroare' AND OLD.fb_video_id IS NOT NULL THEN
    RAISE EXCEPTION 'MARKETING_CLIP_CUNOSCUT' USING ERRCODE = 'PT409';
  END IF;
  RETURN NEW;
END $tg$;
REVOKE ALL ON FUNCTION public.fn_marketing_postari_clip_cunoscut() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER trg_marketing_postari_clip_cunoscut BEFORE UPDATE ON public.marketing_postari
  FOR EACH ROW EXECUTE FUNCTION public.fn_marketing_postari_clip_cunoscut();

-- --- Postconditii --------------------------------------------------------------------------------------------------------------------
DO $post$
DECLARE
  -- C_POST inceput (md5 pe prosrc fara CR al corpurilor de mai sus: ceasul, apoi functia trigger)
  c_nou CONSTANT text := '3d77ead1a2eb20875cbf85090c26bd14';
  c_tg_nou CONSTANT text := 'c1810fb1d81d9a696ccbae99775699a8';
  -- C_POST sfarsit
  v_oid oid := to_regprocedure('public.marketing_cron_tick()');
  v_tg oid := to_regprocedure('public.fn_marketing_postari_clip_cunoscut()');
  v_tabel oid := to_regclass('public.marketing_postari');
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
  -- functia trigger: corpul livrat, INVOKER, proprietar postgres, search_path, EXECUTE doar proprietarul
  IF v_tg IS NULL OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_tg
                   AND md5(replace(p.prosrc, chr(13), '')) = c_tg_nou AND NOT p.prosecdef AND p.provolatile = 'v' AND p.prokind = 'f'
                   AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql') AND p.prorettype = 'trigger'::regtype
                   AND p.pronargs = 0 AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp']) THEN
    RAISE EXCEPTION '20270318a post: fn_marketing_postari_clip_cunoscut nu are corpul / atributele livrate';
  END IF;
  IF (SELECT array_agg(q.x ORDER BY q.x COLLATE "C") FROM (
        SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || pg_get_userbyid(a.grantor)
               || '|' || a.privilege_type || '|' || a.is_grantable::text AS x
          FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_tg) q)
     IS DISTINCT FROM ARRAY['postgres|postgres|EXECUTE|false']::text[]
     OR has_function_privilege('anon', v_tg, 'EXECUTE') OR has_function_privilege('authenticated', v_tg, 'EXECUTE')
     OR has_function_privilege('service_role', v_tg, 'EXECUTE') THEN
    RAISE EXCEPTION '20270318a post: drepturile pe fn_marketing_postari_clip_cunoscut nu sunt cele livrate (doar proprietarul)';
  END IF;
  -- trigger-ul: BEFORE UPDATE, pe rand (tgtype 19 = ROW 1 + BEFORE 2 + UPDATE 16), fara WHEN, fara argumente, activ, pe functia noua, si
  -- numit INAINTEA regulilor 20270315a (ordinea de rulare = alfabetica pe nume)
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = v_tabel AND t.tgname = 'trg_marketing_postari_clip_cunoscut' AND NOT t.tgisinternal
                   AND t.tgfoid = v_tg AND t.tgtype = 19 AND t.tgenabled = 'O' AND t.tgqual IS NULL AND t.tgnargs = 0 AND NOT t.tgdeferrable)
     OR 'trg_marketing_postari_clip_cunoscut' COLLATE "C" >= 'trg_marketing_postari_reguli' COLLATE "C" THEN
    RAISE EXCEPTION '20270318a post: trg_marketing_postari_clip_cunoscut nu are forma livrata';
  END IF;
  -- restul trigger-elor tabelului: exact cele dinainte + cel nou; celelalte functii din public: neschimbate
  IF (SELECT coalesce(string_agg(t.tgname || ':' || t.tgfoid::regprocedure::text || ':' || t.tgtype || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C"), '-')
        FROM pg_trigger t WHERE t.tgrelid = v_tabel AND NOT t.tgisinternal AND t.tgname <> 'trg_marketing_postari_clip_cunoscut')
     IS DISTINCT FROM current_setting('gazpet.mk318_trg', true) THEN
    RAISE EXCEPTION '20270318a post: trigger-ele marketing_postari s-au schimbat dincolo de cel nou';
  END IF;
  IF (SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
        coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind),
        ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-')
        FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> v_oid AND p.oid IS DISTINCT FROM v_tg)
     IS DISTINCT FROM current_setting('gazpet.mk318_alte', true) THEN
    RAISE EXCEPTION '20270318a post: alte functii din public s-au schimbat';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270318a_marketing_cron_clipuri:' || txid_current() THEN
    RAISE EXCEPTION '20270318a: garda finala invalida';
  END IF;
  PERFORM set_config('gazpet.mk318_oid', '', true);
  PERFORM set_config('gazpet.mk318_alte', '', true);
  PERFORM set_config('gazpet.mk318_trg', '', true);
END $post$;
