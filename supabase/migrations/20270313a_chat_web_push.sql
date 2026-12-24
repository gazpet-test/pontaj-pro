-- Version 20270313100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270313a - Chat Web Gazpet, pasul 3: notificari pe telefon / calculator cu aplicatia inchisa (Web Push). Doc: docs/chat/CHAT_PUSH.md.
--   Se aplica DUPA 20270312a (aplicata pe productie) si DOAR dupa ce exista in Vault secretul CHAT_PUSH_SECRET (64 hex; comanda in doc).
--   Functia edge chat-push (verify_jwt = false, poarta in cod) se publica DUPA aplicare, cu cheile VAPID in Edge Secrets.
-- Ce face (o tranzactie; o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   1. chat_push_abonamente: un rand pe dispozitiv (endpoint unic, doar serviciile de push cunoscute), al contului care l-a inregistrat ultimul.
--      RLS: fiecare vede / sterge DOAR randurile lui (iesirea din cont); inregistrarea doar prin fn_chat_push_aboneaza (cont activ, cel mult
--      20 de dispozitive: cel mai vechi iese). Abonamentele expirate (404 / 410) si ale conturilor inactive le sterge plasa.
--   2. chat_push_setari: optiunea pe utilizator "arata textul mesajului" (implicit NU); scrisa doar prin fn_chat_push_setari.
--   3. chat_push_coada: o sarcina pe (mesaj, abonament), UNICA; creata de trigger-ul tg_chat_push_mesaj_nou (AFTER INSERT pe chat_messages,
--      pe instructiune) IN ACEEASI TRANZACTIE cu mesajul; orice eroare a cozii e prinsa: mesajul se scrie oricum (fara notificare).
--      Nicio cale de client (fara drepturi, RLS fara politici); doar functiile de mai jos.
--   4. Trimiterea: trigger-ul (si plasa, la un minut) cheama edge-ul chat-push prin pg_net cu antetul x-chat-push-secret = Vault CHAT_PUSH_SECRET
--      (edge-ul il verifica in BD prin fn_verifica_secret, fail closed; verify_jwt nu ajunge). Edge-ul preia un lot (fn_chat_push_preia: lease cu
--      token, FOR UPDATE SKIP LOCKED, verifica DIN NOU destinatarul, mesajul nesters si cheia VAPID curenta), trimite si scrie rezultatul
--      (fn_chat_push_rezultate: CAS pe token; 404 / 410 = abonament expirat; 429 / 5xx / timeout = reluare limitata (5 incercari), apoi esuat).
--   5. Destinatarul (o singura definitie, L19: fn_chat_push_destinatar): membru ACTUAL al chat-ului, nu autorul, fara "fara sunet", cu
--      notificari pornite, chat nearhivat, cont activ (fn_chat_utilizator_activ din 20270312a). Owner-ul care nu e membru nu primeste.
--   6. Continutul (fn_chat_push_continut): titlu = numele chat-ului; text = "Mesaj nou de la <prenume>" (FARA textul mesajului) sau, cu
--      optiunea pornita, "<prenume>: <inceputul mesajului>"; numarul de necitite pentru iconita. Criptarea (aes128gcm) o face edge-ul.
--   7. pg_cron chat_push_plasa ('* * * * *'): curata coada (terminate > 3 zile, netrimise > 1 zi), sterge abonamentele expirate / ale
--      conturilor inactive (dezlegarea la dezactivare), si cheama edge-ul DOAR daca a ramas ceva de trimis.
-- Identitate (L08): clientii = auth.uid() (NULL = refuz); edge-ul = service_role pe RPC-urile lui + secretul de apel; trigger-ul = DEFINER pe
--   randurile inserate (care au trecut deja de politicile chat-ului).
-- Ordinea lock-urilor (L06): mesaj nou -> randuri noi in coada (KEY SHARE pe abonamente; lock_timeout 200 ms in trigger, ocupat = fara
--   notificare, mesajul ramane); preluarea: randurile cozii (SKIP LOCKED), abonamentele doar citite; rezultatul: randul cozii (CAS) -> abonamentul
--   (NOWAIT: ocupat = doar randul cozii se inchide); abonarea: lacatul consultativ al contului -> abonamentele lui (-> coada, prin CASCADE);
--   plasa: abonamentele (SKIP LOCKED) -> coada (CASCADE), cu lock_timeout 200 ms (renunta, nu asteapta). Nicio cale nu asteapta un abonament
--   tinand randuri din coada.
-- Revenire: supabase/revenire/20270313a_chat_web_push_ROLLBACK.sql (refuza daca exista abonamente sau setari = date scrise dupa aplicare, si
--   la orice deriva fata de forma livrata). Dupa aplicarea ei, chat-ul e exact in forma lasata de 20270312a (amprenta ei, verificata).
-- NU face: nimic pe tabelele / functiile / politicile chat-ului din 20270312a (doar trigger-ul nou pe chat_messages si FK-ul spre mesaje);
--   nicio scriere de date; nimic pe Realtime, Storage sau alte module.
-- IZO_PORTI: detectorul (scripts/izometrie/porti_regula.mjs) spune "nu atinge perimetrul"; ritualul complet se face oricum (PRE verde, cele
--   5 stampile calculate, POST verde), ca la 20270312a: e ieftin si prinde o poarta rosie inainte de scriere.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270313a_chat_web_push:' || txid_current() THEN
    RAISE EXCEPTION '20270313a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270313a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270313a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
-- L14 / L06: lock-ul pe mesaje INAINTEA verificarilor (trigger-ul si FK-ul nou il cer oricum), tinut pana la COMMIT
LOCK TABLE public.chat_messages IN SHARE ROW EXCLUSIVE MODE;

-- >>> PIESE_CHAT v1 (copie exacta din 20270312a; testul static o compara)
-- Forma obiectelor chat-ului, fara drepturi / proprietari (necunoscute din export): coloane, constrangeri, indecsi, trigger-e, politici
-- (3 tabele + storage chat_imagini*), corpurile functiilor chat-ului (md5 fara CR, limbaj, DEFINER, volatilitate, configuratie), vederea,
-- bucket-ul. Spatiile albe din expresii sunt comprimate.
CREATE OR REPLACE FUNCTION pg_temp.chat_web_piese() RETURNS jsonb LANGUAGE sql STABLE AS $piese$
  SELECT jsonb_build_object(
    'coloane', (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':'
                       || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY c.relname, a.attname)
                  FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                 WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)
                   AND a.attnum > 0 AND NOT a.attisdropped),
    'constrangeri', (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conrelid::regclass::text, k.conname)
                       FROM pg_constraint k WHERE k.conrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)),
    'indecsi', (SELECT string_agg(x.d, ',' ORDER BY x.d) FROM (SELECT pg_get_indexdef(i.indexrelid) AS d FROM pg_index i
                  WHERE i.indrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)) x),
    'triggere', (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgrelid::regclass::text, t.tgname)
                   FROM pg_trigger t WHERE t.tgrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)
                    AND NOT t.tgisinternal),
    'politici', (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
                   || (SELECT string_agg(q.n, '+' ORDER BY q.n) FROM (SELECT CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END AS n FROM unnest(po.polroles) r) q) || ':'
                   || regexp_replace(coalesce(pg_get_expr(po.polqual, po.polrelid), '-'), '[[:space:]]+', ' ', 'g') || ':'
                   || regexp_replace(coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), '[[:space:]]+', ' ', 'g'), ' | ' ORDER BY po.polrelid::regclass::text, po.polname)
                   FROM pg_policy po WHERE po.polrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)
                      OR (po.polrelid = 'storage.objects'::regclass AND left(po.polname, 12) = 'chat_imagini')),
    'functii', (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || l.lanname || ':' || p.prosecdef::text || ':'
                   || p.provolatile::text || ':' || coalesce(array_to_string(p.proconfig, ';'), '-'), ',' ORDER BY p.oid::regprocedure::text)
                  FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                 WHERE p.pronamespace = 'public'::regnamespace
                   AND (p.proname ~ '^(fn_chat_|fn_is_chat_|trg_chat_)' OR p.proname IN ('fn_is_app_owner', 'fn_enforce_max_3_admins'))),
    'vedere', (SELECT md5(regexp_replace(pg_get_viewdef(c.oid), '[[:space:]]+', ' ', 'g')) || ' # ' || coalesce(array_to_string(c.reloptions, ';'), '-')
                 FROM pg_class c WHERE c.oid = 'public.v_chat_list'::regclass),
    'bucket', (SELECT b.id || ':' || coalesce(b.public::text, '-') || ':' || coalesce(b.file_size_limit::text, '-') || ':' || coalesce(b.allowed_mime_types::text, '-')
                 FROM storage.buckets b WHERE b.id = 'chat-imagini'))
$piese$;
-- <<< PIESE_CHAT v1

-- >>> AMPRENTA_CHAT v2 (copie exacta din 20270312a; testul static o compara)
-- Piesele + drepturile si proprietarii (tabele, vedere, secvente, coloane, functii) + definitiile COMPLETE ale functiilor chat-ului (md5 al
-- pg_get_functiondef: antetul intreg - COST, STRICT, ROWS, PARALLEL etc. -, nu doar corpul din piese): md5-ul de dinainte si cel de dupa
-- raman in comentariul lui fn_chat_creeaza; revenirea cere starea "dupa" (fara deriva, nici de antet) si reface EXACT starea "inainte".
CREATE OR REPLACE FUNCTION pg_temp.chat_web_amprenta() RETURNS text LANGUAGE sql STABLE AS $amprenta$
  SELECT md5(concat_ws(chr(10), pg_temp.chat_web_piese()::text,
    (SELECT string_agg(c.oid::regclass::text || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':'
             || c.relforcerowsecurity::text || ':' || coalesce((SELECT string_agg(y.x, '+' ORDER BY y.x) FROM (
               SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '/' || pg_get_userbyid(a.grantor) || '/'
                      || a.privilege_type || '/' || a.is_grantable::text AS x
                 FROM aclexplode(coalesce(c.relacl, acldefault(CASE WHEN c.relkind = 'S' THEN 's'::"char" ELSE 'r'::"char" END, c.relowner))) a) y), '-'),
             ',' ORDER BY c.oid::regclass::text)
       FROM pg_class c WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass,
                                       'public.v_chat_list'::regclass, 'public.internal_chats_id_seq'::regclass, 'public.chat_members_id_seq'::regclass,
                                       'public.chat_messages_id_seq'::regclass)),
    (SELECT string_agg(c.relname || '.' || a.attname || ':' || coalesce(nullif(a.attacl::text, '{}'), '-'), ',' ORDER BY c.relname, a.attname)
       FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
      WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass, 'public.v_chat_list'::regclass)
        AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce((SELECT string_agg(y.x, '+' ORDER BY y.x) FROM (
               SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '/' || pg_get_userbyid(a.grantor) || '/'
                      || a.privilege_type || '/' || a.is_grantable::text AS x
                 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) y), '-'), ',' ORDER BY p.oid::regprocedure::text)
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        AND (p.proname ~ '^(fn_chat_|fn_is_chat_|trg_chat_)' OR p.proname IN ('fn_is_app_owner', 'fn_enforce_max_3_admins'))),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
        AND (p.proname ~ '^(fn_chat_|fn_is_chat_|trg_chat_)' OR p.proname IN ('fn_is_app_owner', 'fn_enforce_max_3_admins')))))
$amprenta$;
-- <<< AMPRENTA_CHAT v2

-- >>> AMPRENTA_PUSH v1 (identic in migrare si in revenire)
-- Obiectele acestei migrari: coloanele, constrangerile, indecsii, politicile, RLS-ul, proprietarii si drepturile celor 3 tabele si ale
-- secventelor lor, drepturile pe coloane, trigger-ul de pe chat_messages, definitiile COMPLETE (pg_get_functiondef) + proprietarul + ACL-ul
-- functiilor fn_chat_push_* / trg_chat_push_*, jobul cron. Salvata la aplicare in comentariul tabelului chat_push_coada; revenirea o cere.
CREATE OR REPLACE FUNCTION pg_temp.chat_push_amprenta() RETURNS text LANGUAGE plpgsql STABLE AS $amprenta_push$
DECLARE v_cron text;
BEGIN
  -- cron.job citit dinamic: fara pg_cron (proba locala fara extensie) nu pica la planificare
  IF to_regclass('cron.job') IS NOT NULL THEN
    EXECUTE $q$SELECT coalesce(string_agg(j.jobname || ':' || j.schedule || ':' || j.command || ':' || j.username || ':' || j.active::text, ',' ORDER BY j.jobname), '-')
                 FROM cron.job j WHERE j.jobname LIKE 'chat_push%'$q$ INTO v_cron;
  END IF;
  RETURN md5(concat_ws(chr(10),
    (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || a.attidentity::text || ':'
             || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ':' || coalesce(nullif(a.attacl::text, '{}'), '-'), ',' ORDER BY c.relname, a.attname)
       FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('chat_push_abonamente', 'chat_push_setari', 'chat_push_coada')
        AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conrelid::regclass::text, k.conname)
       FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('chat_push_abonamente', 'chat_push_setari', 'chat_push_coada')),
    (SELECT string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY pg_get_indexdef(i.indexrelid))
       FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('chat_push_abonamente', 'chat_push_setari', 'chat_push_coada')),
    (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
             || (SELECT string_agg(q.n, '+' ORDER BY q.n) FROM (SELECT CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END AS n FROM unnest(po.polroles) r) q) || ':'
             || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), ' | ' ORDER BY po.polrelid::regclass::text, po.polname)
       FROM pg_policy po JOIN pg_class c ON c.oid = po.polrelid
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('chat_push_abonamente', 'chat_push_setari', 'chat_push_coada')),
    (SELECT string_agg(c.relname || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':'
             || coalesce(array_to_string(c.reloptions, ';'), '-') || ':'
             || coalesce((SELECT string_agg(y.x, '+' ORDER BY y.x) FROM (
               SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '/' || pg_get_userbyid(a.grantor) || '/'
                      || a.privilege_type || '/' || a.is_grantable::text AS x
                 FROM aclexplode(coalesce(c.relacl, acldefault(CASE WHEN c.relkind = 'S' THEN 's'::"char" ELSE 'r'::"char" END, c.relowner))) a) y), '-'),
             ',' ORDER BY c.relname)
       FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname ~ '^chat_push_(abonamente|setari|coada)(_id_seq)?$'),
    (SELECT string_agg(t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname)
       FROM pg_trigger t WHERE t.tgrelid = 'public.chat_messages'::regclass AND t.tgname LIKE 'tg_chat_push%'),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || pg_get_userbyid(p.proowner) || ':'
             || coalesce((SELECT string_agg(y.x, '+' ORDER BY y.x) FROM (
               SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '/' || pg_get_userbyid(a.grantor) || '/'
                      || a.privilege_type || '/' || a.is_grantable::text AS x
                 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) y), '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^(fn_chat_push_|trg_chat_push_)'),
    coalesce(v_cron, 'fara_pg_cron')));
END $amprenta_push$;
-- <<< AMPRENTA_PUSH v1

DO $pre$
DECLARE v_coment text; v_dupa_312a text;
BEGIN
  IF to_regclass('public.internal_chats') IS NULL OR to_regclass('public.chat_members') IS NULL OR to_regclass('public.chat_messages') IS NULL
     OR to_regclass('public.profiles') IS NULL OR to_regclass('auth.users') IS NULL OR to_regprocedure('auth.uid()') IS NULL
     OR to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION '20270313a: lipsesc obiectele de baza';
  END IF;
  IF to_regclass('public.chat_push_abonamente') IS NOT NULL OR to_regclass('public.chat_push_setari') IS NOT NULL
     OR to_regclass('public.chat_push_coada') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^(fn_chat_push_|trg_chat_push_)')
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.chat_messages'::regclass AND t.tgname LIKE 'tg_chat_push%') THEN
    RAISE EXCEPTION '20270313a: obiectele push exista deja (aplicata?)';
  END IF;
  -- 20270312a aplicata si NESCHIMBATA de atunci: amprenta chat-ului = cea salvata de ea ("dupa"), in comentariul lui fn_chat_creeaza
  IF to_regprocedure('public.fn_chat_creeaza(text,text,text,uuid[])') IS NULL OR to_regprocedure('public.fn_chat_utilizator_activ(uuid)') IS NULL THEN
    RAISE EXCEPTION '20270313a: 20270312a nu e aplicata';
  END IF;
  v_coment := obj_description('public.fn_chat_creeaza(text,text,text,uuid[])'::regprocedure, 'pg_proc');
  v_dupa_312a := substring(v_coment FROM ' amprenta_dupa=([0-9a-f]{32})$');
  IF v_coment IS NULL OR v_coment !~ '^chat_web_20270312a amprenta_inainte=[0-9a-f]{32} amprenta_dupa=[0-9a-f]{32}$'
     OR pg_temp.chat_web_amprenta() IS DISTINCT FROM v_dupa_312a THEN
    RAISE EXCEPTION '20270313a: chat-ul nu e exact in forma lasata de 20270312a (amprenta) - nimic schimbat';
  END IF;
  -- RLS activ pe cele 3 tabele ale chat-ului (destinatarii se citesc din ele)
  IF (SELECT count(*) FROM pg_class c WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)
        AND c.relrowsecurity) <> 3 THEN
    RAISE EXCEPTION '20270313a: RLS-ul nu e activ pe tabelele chat-ului - nimic schimbat';
  END IF;
  -- coloanele citite de functiile noi (profiles.name = "NUME PRENUME")
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'public.profiles'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'name'))
     IS DISTINCT FROM 'id:uuid,name:text' THEN
    RAISE EXCEPTION '20270313a: profiles(id, name) nu are forma asteptata';
  END IF;
  -- pg_net, pg_cron, Vault + verificatorul de secret folosit de edge (exact cel de pe live, ca in 20261011a)
  IF to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') IS NULL OR to_regclass('vault.decrypted_secrets') IS NULL
     OR to_regclass('cron.job') IS NULL OR to_regprocedure('cron.schedule(text,text,text)') IS NULL THEN
    RAISE EXCEPTION '20270313a: lipsesc pg_net / pg_cron / vault';
  END IF;
  IF to_regprocedure('public.fn_verifica_secret(text,text)') IS NULL
     OR (SELECT count(*) FROM pg_proc WHERE proname = 'fn_verifica_secret') <> 1
     OR NOT (SELECT md5(p.prosrc) = 'dbd1439c7c2102841c7c457f4a7e95f9' AND l.lanname = 'sql' AND p.provolatile = 'v' AND p.prosecdef
                    AND NOT p.proisstrict AND NOT p.proleakproof AND p.proparallel = 'u' AND p.prorettype = 'boolean'::regtype
                    AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, vault, pg_temp']
                    AND p.proacl::text = '{postgres=X/postgres,service_role=X/postgres}'
             FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = 'public.fn_verifica_secret(text,text)'::regprocedure) THEN
    RAISE EXCEPTION '20270313a: public.fn_verifica_secret difera de cea live';
  END IF;
  -- secretul de apel: pus INAINTE de owner (comanda in docs/chat/CHAT_PUSH.md), exact unul, 64 hex; fara rest _VECHI (L10)
  IF (SELECT count(*) FROM vault.decrypted_secrets WHERE name = 'CHAT_PUSH_SECRET' AND decrypted_secret ~ '^[0-9a-f]{64}$') <> 1
     OR (SELECT count(*) FROM vault.decrypted_secrets WHERE name = 'CHAT_PUSH_SECRET') <> 1
     OR EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'CHAT_PUSH_SECRET_VECHI') THEN
    RAISE EXCEPTION '20270313a: Vault CHAT_PUSH_SECRET lipsa / dublat / nu are 64 hex (sau exista _VECHI) - nimic schimbat';
  END IF;
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM cron.job WHERE jobname LIKE ''chat_push%'')' INTO v_coment;
  IF v_coment::boolean THEN
    RAISE EXCEPTION '20270313a: un job cron chat_push* exista deja';
  END IF;
  -- antetul trece prin coada pg_net: niciun obiect accesibil anon / authenticated nu citeste coada (ca 20261011a, 0g)
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname NOT IN ('net', 'pg_catalog', 'information_schema') AND p.prosrc ~ '(http_request_queue|_http_response)'
               AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE')))
     OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE c.relkind IN ('v', 'm') AND n.nspname NOT IN ('net', 'pg_catalog', 'information_schema')
               AND pg_get_viewdef(c.oid) ~ '(http_request_queue|_http_response)'
               AND (has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'SELECT'))) THEN
    RAISE EXCEPTION '20270313a: un obiect accesibil anon/authenticated citeste coada pg_net';
  END IF;
  PERFORM set_config('gazpet.chat_push_312a', v_dupa_312a, true);
  -- portile Izometrie verzi INAINTE (ritualul docs/izometrie/PORTI_REGULA.md)
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270313a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- --- 1. Abonamentele (un rand pe dispozitiv) -------------------------------------------------------------------------------------------------
-- endpoint: DOAR serviciile de push ale browserelor (Chrome / Android / Edge / Firefox / Safari): edge-ul nu trimite cereri spre alte adrese.
-- Aceeasi regula si in edge (supabase/functions/_shared/chatPush.mjs, ENDPOINT_RE; testul static compara textul).
-- chei: p256dh = 65 de octeti (87 caractere base64url), auth = 16 octeti (22), cheie_vapid = cheia publica VAPID cu care s-a abonat (87).
CREATE TABLE public.chat_push_abonamente (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL,
  p256dh text NOT NULL,
  auth text NOT NULL,
  cheie_vapid text NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  actualizat_la timestamptz NOT NULL DEFAULT now(),
  proba_la timestamptz,
  expirat_la timestamptz,
  CONSTRAINT chat_push_abonamente_endpoint_key UNIQUE (endpoint),
  CONSTRAINT chat_push_abonamente_endpoint_check CHECK (char_length(endpoint) <= 1000
    AND endpoint ~ '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|[a-z0-9-]{1,63}[.]notify[.]windows[.]com|web[.]push[.]apple[.]com)/[!-~]+$'),
  CONSTRAINT chat_push_abonamente_chei_check CHECK (p256dh ~ '^[A-Za-z0-9_-]{87}$' AND auth ~ '^[A-Za-z0-9_-]{22}$'
    AND cheie_vapid ~ '^[A-Za-z0-9_-]{87}$')
);
CREATE INDEX idx_chat_push_abonamente_user ON public.chat_push_abonamente USING btree (user_id, actualizat_la);
ALTER TABLE public.chat_push_abonamente ENABLE ROW LEVEL SECURITY;
CREATE POLICY chat_push_abonamente_citire ON public.chat_push_abonamente FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY chat_push_abonamente_stergere ON public.chat_push_abonamente FOR DELETE TO authenticated USING (user_id = auth.uid());

-- --- 2. Setarea "arata textul" (pe utilizator) -----------------------------------------------------------------------------------------------
CREATE TABLE public.chat_push_setari (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  arata_text boolean NOT NULL DEFAULT false,
  actualizat_la timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.chat_push_setari ENABLE ROW LEVEL SECURITY;
CREATE POLICY chat_push_setari_citire ON public.chat_push_setari FOR SELECT TO authenticated USING (user_id = auth.uid());

-- --- 3. Coada (o sarcina pe mesaj si abonament) ----------------------------------------------------------------------------------------------
CREATE TABLE public.chat_push_coada (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mesaj_id bigint NOT NULL REFERENCES public.chat_messages(id) ON DELETE CASCADE,
  abonament_id bigint NOT NULL REFERENCES public.chat_push_abonamente(id) ON DELETE CASCADE,
  stare text NOT NULL DEFAULT 'de_trimis',
  incercari smallint NOT NULL DEFAULT 0,
  urmatoarea_la timestamptz NOT NULL DEFAULT now(),
  token uuid,
  preluat_la timestamptz,
  rezultat text,
  creat_la timestamptz NOT NULL DEFAULT now(),
  terminat_la timestamptz,
  CONSTRAINT chat_push_coada_mesaj_abonament_key UNIQUE (mesaj_id, abonament_id),
  CONSTRAINT chat_push_coada_stare_check CHECK (stare IN ('de_trimis', 'in_lucru', 'trimis', 'esuat', 'anulat')),
  CONSTRAINT chat_push_coada_incercari_check CHECK (incercari BETWEEN 0 AND 10),
  CONSTRAINT chat_push_coada_rezultat_check CHECK (rezultat IS NULL OR rezultat ~ '^[a-z0-9_]{1,40}$'),
  CONSTRAINT chat_push_coada_lucru_check CHECK ((stare = 'in_lucru') = (token IS NOT NULL AND preluat_la IS NOT NULL)),
  CONSTRAINT chat_push_coada_terminat_check CHECK ((stare IN ('trimis', 'esuat', 'anulat')) = (terminat_la IS NOT NULL))
);
CREATE INDEX idx_chat_push_coada_de_facut ON public.chat_push_coada USING btree (urmatoarea_la, id) WHERE (stare = ANY (ARRAY['de_trimis'::text, 'in_lucru'::text]));
CREATE INDEX idx_chat_push_coada_abonament ON public.chat_push_coada USING btree (abonament_id);
CREATE INDEX idx_chat_push_coada_terminat ON public.chat_push_coada USING btree (terminat_la) WHERE (terminat_la IS NOT NULL);
ALTER TABLE public.chat_push_coada ENABLE ROW LEVEL SECURITY;

-- drepturi: Supabase da implicit ALL la anon / authenticated / service_role pe tabelele si secventele noi -> se retrag; clientul autentificat
-- doar citeste / sterge randurile LUI (RLS) din abonamente si citeste setarea lui; coada nu e a nimanui (doar functiile DEFINER)
REVOKE ALL ON public.chat_push_abonamente, public.chat_push_setari, public.chat_push_coada FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.chat_push_abonamente_id_seq, public.chat_push_coada_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, DELETE ON public.chat_push_abonamente TO authenticated;
GRANT SELECT ON public.chat_push_setari TO authenticated;

-- --- 4. Functiile ------------------------------------------------------------------------------------------------------------------------------
-- Destinatarul unui mesaj (L19: o singura definitie, folosita la punerea in coada SI la preluare): membru ACTUAL al chat-ului, nu autorul, fara
-- "fara sunet", cu notificari pornite, chat nearhivat, cont activ. Owner-ul ERP care nu e membru NU primeste.
CREATE FUNCTION public.fn_chat_push_destinatar(p_chat_id bigint, p_user uuid, p_autor uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT p_chat_id IS NOT NULL AND p_user IS NOT NULL AND p_user IS DISTINCT FROM p_autor
     AND EXISTS (SELECT 1 FROM public.chat_members cm JOIN public.internal_chats c ON c.id = cm.chat_id
                  WHERE cm.chat_id = p_chat_id AND cm.user_id = p_user AND cm.muted IS FALSE AND cm.notifications_enabled IS TRUE
                    AND c.archived IS FALSE)
     AND public.fn_chat_utilizator_activ(p_user) IS TRUE
$fn$;

-- Prenumele din profiles.name ("NUME PRENUME..."): tot ce e dupa primul cuvant; un singur cuvant = el; gol = "un coleg".
CREATE FUNCTION public.fn_chat_push_prenume(p_nume text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$
  SELECT coalesce(nullif(left(CASE WHEN strpos(x.n, ' ') > 0 THEN substr(x.n, strpos(x.n, ' ') + 1) ELSE x.n END, 40), ''), 'un coleg')
    FROM (SELECT btrim(regexp_replace(coalesce(p_nume, ''), '[[:space:]]+', ' ', 'g')) AS n) x
$fn$;

-- Necititele unui utilizator pentru iconita (aceeasi regula ca fn_chat_total_unread, dar pentru destinatar; testul SQL compara cele doua).
CREATE FUNCTION public.fn_chat_push_necitite(p_user uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT COALESCE(SUM(
    (SELECT COUNT(*) FROM public.chat_messages m
     WHERE m.chat_id = cm.chat_id
       AND m.created_at > cm.last_read_at
       AND m.sender_id <> p_user
       AND m.deleted = false)
  ), 0)::INT
  FROM public.chat_members cm
  INNER JOIN public.internal_chats c ON c.id = cm.chat_id AND c.archived = false
  WHERE cm.user_id = p_user AND cm.muted = false;
$fn$;

-- Continutul notificarii pentru (mesaj, destinatar): minim. v = versiunea formei; c = chat; m = mesaj; t = titlul (numele chat-ului);
-- b = textul ("Mesaj nou de la <prenume>" sau, doar cu setarea pornita, "<prenume>: <inceputul mesajului>"); n = necitite (iconita);
-- u = calea RELATIVA a conversatiei (/chat/c/<id>), fara domeniu: sw.js o deschide pe originea lui (chat.gazpet.ro sau ERP-ul).
CREATE FUNCTION public.fn_chat_push_continut(p_mesaj_id bigint, p_user uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT jsonb_build_object('v', 1, 'c', m.chat_id, 'm', m.id, 'u', '/chat/c/' || m.chat_id::text,
    't', left(coalesce(nullif(btrim(c.name), ''), 'Chat Web Gazpet'), 80),
    'b', CASE WHEN coalesce(s.arata_text, false)
              THEN left(public.fn_chat_push_prenume(p.name) || ': '
                        || CASE WHEN btrim(m.content) <> '' THEN btrim(regexp_replace(m.content, '[[:space:]]+', ' ', 'g')) ELSE 'a trimis o poză' END, 160)
              ELSE 'Mesaj nou de la ' || public.fn_chat_push_prenume(p.name) END,
    'n', least(public.fn_chat_push_necitite(p_user), 999))
    FROM public.chat_messages m
    JOIN public.internal_chats c ON c.id = m.chat_id
    LEFT JOIN public.profiles p ON p.id = m.sender_id
    LEFT JOIN public.chat_push_setari s ON s.user_id = p_user
   WHERE m.id = p_mesaj_id
$fn$;

-- Apelul spre edge (trigger si plasa). Antetul = Vault CHAT_PUSH_SECRET (secret propriu, L10); fara secret valid = nimic trimis.
-- pg_net pune cererea in coada lui in aceeasi tranzactie: pleaca doar dupa COMMIT (un mesaj anulat nu cheama nimic).
CREATE FUNCTION public.fn_chat_push_cheama(p_mod text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_secret text;
BEGIN
  IF p_mod IS NULL OR p_mod NOT IN ('mesaj', 'plasa') THEN
    RETURN false;
  END IF;
  SELECT s.decrypted_secret INTO v_secret FROM vault.decrypted_secrets s WHERE s.name = 'CHAT_PUSH_SECRET';
  IF v_secret IS NULL OR v_secret !~ '^[0-9a-f]{64}$' THEN
    RAISE WARNING 'chat_push: CHAT_PUSH_SECRET lipsa';
    RETURN false;
  END IF;
  PERFORM net.http_post(
    url := 'https://dxczwkbciseqniprspcu.supabase.co/functions/v1/chat-push',
    body := jsonb_build_object('mod', p_mod),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-chat-push-secret', v_secret),
    timeout_milliseconds := 30000);
  RETURN true;
END $fn$;

-- Trigger-ul mesajelor noi (pe instructiune, cu tabelul randurilor inserate): sarcinile de notificare in ACEEASI tranzactie cu mesajul.
-- Trimiterea esuata nu blocheaza NICIODATA mesajul: orice eroare (inclusiv un abonament blocat mai mult de 200 ms) e prinsa intr-un
-- sub-bloc, mesajul ramane, doar notificarea lipseste (avertisment in jurnalul BD, doar codul erorii).
-- Apelul spre edge e in ALT sub-bloc: daca el pica (Vault / pg_net), sarcinile deja puse raman in coada si le trimite plasa (la un minut).
-- L06: randurile noi din coada (KEY SHARE pe abonamente si pe mesajul propriu); fara alte lock-uri.
CREATE FUNCTION public.trg_chat_push_mesaj_nou() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '200ms' AS $fn$
DECLARE v_n integer := 0;
BEGIN
  BEGIN
    INSERT INTO public.chat_push_coada (mesaj_id, abonament_id)
    SELECT m.id, a.id
      FROM noi m
      JOIN public.chat_members cm ON cm.chat_id = m.chat_id
      JOIN public.chat_push_abonamente a ON a.user_id = cm.user_id AND a.expirat_la IS NULL
     WHERE m.deleted IS FALSE
       AND public.fn_chat_push_destinatar(m.chat_id, cm.user_id, m.sender_id)
     ORDER BY m.id, a.id
    ON CONFLICT (mesaj_id, abonament_id) DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN
    v_n := 0;
    RAISE WARNING 'chat_push: notificarea nu s-a pus in coada (%)', SQLSTATE;
  END;
  IF v_n > 0 THEN
    BEGIN
      PERFORM public.fn_chat_push_cheama('mesaj');
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'chat_push: apelul spre edge ramane pe plasa (%)', SQLSTATE;
    END;
  END IF;
  RETURN NULL;
END $fn$;
CREATE TRIGGER tg_chat_push_mesaj_nou AFTER INSERT ON public.chat_messages REFERENCING NEW TABLE AS noi
  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_chat_push_mesaj_nou();

-- Abonarea dispozitivului (clientul, cu JWT-ul lui). Endpoint-ul e al dispozitivului: daca era al altui cont (acelasi browser, alt om logat),
-- randul vechi se sterge (cu sarcinile lui din coada: notificarile celuilalt NU ajung la noul om) si se scrie unul nou.
-- Cel mult 20 de dispozitive pe cont: la al 21-lea iese cel mai vechi. Intoarce id-ul abonamentului.
-- L01 / L06: lacatul consultativ al contului (asteptat: tranzactia nu tine nimic inainte) -> randul endpoint-ului -> randurile contului.
CREATE FUNCTION public.fn_chat_push_aboneaza(p_endpoint text, p_p256dh text, p_auth text, p_cheie text) RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '2s' AS $fn$
DECLARE v_uid uuid := auth.uid(); v_id bigint; v_user uuid;
BEGIN
  IF v_uid IS NULL OR public.fn_chat_utilizator_activ(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF p_endpoint IS NULL OR char_length(p_endpoint) > 1000
     OR p_endpoint !~ '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|[a-z0-9-]{1,63}[.]notify[.]windows[.]com|web[.]push[.]apple[.]com)/[!-~]+$' THEN
    RAISE EXCEPTION 'CHAT_PUSH_SERVICIU_NECUNOSCUT' USING ERRCODE = 'PT400';
  END IF;
  IF p_p256dh IS NULL OR p_p256dh !~ '^[A-Za-z0-9_-]{87}$' OR p_auth IS NULL OR p_auth !~ '^[A-Za-z0-9_-]{22}$'
     OR p_cheie IS NULL OR p_cheie !~ '^[A-Za-z0-9_-]{87}$' THEN
    RAISE EXCEPTION 'CHAT_PUSH_CHEI_INVALIDE' USING ERRCODE = 'PT400';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('chat.push:' || v_uid::text, 0));
  SELECT a.id, a.user_id INTO v_id, v_user FROM public.chat_push_abonamente a WHERE a.endpoint = p_endpoint FOR UPDATE;
  IF FOUND AND v_user IS DISTINCT FROM v_uid THEN
    DELETE FROM public.chat_push_abonamente a WHERE a.id = v_id;
    v_id := NULL;
  END IF;
  IF v_id IS NOT NULL THEN
    UPDATE public.chat_push_abonamente a SET p256dh = p_p256dh, auth = p_auth, cheie_vapid = p_cheie, actualizat_la = now(), expirat_la = NULL
     WHERE a.id = v_id;
  ELSE
    DELETE FROM public.chat_push_abonamente a
     WHERE a.id IN (SELECT x.id FROM public.chat_push_abonamente x WHERE x.user_id = v_uid
                     ORDER BY x.actualizat_la DESC, x.id DESC OFFSET 19);
    INSERT INTO public.chat_push_abonamente (user_id, endpoint, p256dh, auth, cheie_vapid)
    VALUES (v_uid, p_endpoint, p_p256dh, p_auth, p_cheie)
    RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END $fn$;

-- Setarea "arata textul" (doar a ta).
CREATE FUNCTION public.fn_chat_push_setari(p_arata_text boolean) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR public.fn_chat_utilizator_activ(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF p_arata_text IS NULL THEN
    RAISE EXCEPTION 'CHAT_PUSH_SETARE_INVALIDA' USING ERRCODE = 'PT400';
  END IF;
  INSERT INTO public.chat_push_setari (user_id, arata_text) VALUES (v_uid, p_arata_text)
  ON CONFLICT (user_id) DO UPDATE SET arata_text = EXCLUDED.arata_text, actualizat_la = now();
  RETURN p_arata_text;
END $fn$;

-- Notificarea de proba (edge-ul o cere cu JWT-ul omului): DOAR un abonament al lui, cel mult una la 30 de secunde pe dispozitiv (CAS pe
-- proba_la). Intoarce datele de trimitere ale abonamentului (sunt ale propriului browser) si versiunea lui (actualizat_la), pentru
-- fn_chat_push_proba_expirat.
CREATE FUNCTION public.fn_chat_push_proba(p_endpoint text)
RETURNS TABLE (ab_id bigint, ab_endpoint text, ab_p256dh text, ab_auth text, ab_cheie text, ab_versiune timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR public.fn_chat_utilizator_activ(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    UPDATE public.chat_push_abonamente a SET proba_la = now()
     WHERE a.user_id = v_uid AND a.endpoint = p_endpoint AND a.expirat_la IS NULL
       AND (a.proba_la IS NULL OR a.proba_la < now() - interval '30 seconds')
    RETURNING a.id, a.endpoint, a.p256dh, a.auth, a.cheie_vapid, a.actualizat_la;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.chat_push_abonamente a WHERE a.user_id = v_uid AND a.endpoint = p_endpoint AND a.expirat_la IS NULL) THEN
      RAISE EXCEPTION 'CHAT_PUSH_PROBA_PREA_DES' USING ERRCODE = 'PT429';
    END IF;
    RAISE EXCEPTION 'CHAT_PUSH_ABONAMENT_LIPSA' USING ERRCODE = 'PT404';
  END IF;
END $fn$;

-- Proba a primit 404 / 410 de la serviciul de push (edge-ul, cu JWT-ul omului): abonamentul testat se marcheaza expirat (plasa il sterge)
-- DOAR daca e tot al lui SI tot versiunea testata (actualizat_la intors de fn_chat_push_proba: o reabonare intre timp il pastreaza).
-- Intoarce true daca l-a marcat. L01: identitatea din auth.uid(); L06: doar randul abonamentului (lock_timeout 2 s).
CREATE FUNCTION public.fn_chat_push_proba_expirat(p_id bigint, p_versiune timestamptz) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '2s' AS $fn$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR public.fn_chat_utilizator_activ(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL OR p_versiune IS NULL THEN
    RAISE EXCEPTION 'CHAT_PUSH_PARAMETRI_INVALIZI' USING ERRCODE = 'PT400';
  END IF;
  UPDATE public.chat_push_abonamente a SET expirat_la = coalesce(a.expirat_la, now())
   WHERE a.id = p_id AND a.user_id = v_uid AND a.actualizat_la = p_versiune;
  RETURN FOUND;
END $fn$;

-- De ce o sarcina NU mai trebuie trimisa (NULL = trebuie): mesajul sters / disparut, abonamentul expirat / disparut, cheia VAPID schimbata,
-- destinatarul nu mai e destinatar. L19: o singura definitie, folosita la preluare SI chiar inainte de trimitere (fn_chat_push_verifica).
-- Plafonul de incercari NU e aici (la verificare, incercarea curenta e deja numarata): il aplica doar preluarea.
CREATE FUNCTION public.fn_chat_push_motiv(p_coada_id bigint, p_cheie text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT CASE
      WHEN m.id IS NULL OR m.deleted IS DISTINCT FROM false THEN 'mesaj_sters'
      WHEN a.id IS NULL OR a.expirat_la IS NOT NULL THEN 'abonament_expirat'
      WHEN a.cheie_vapid IS DISTINCT FROM p_cheie THEN 'cheie_veche'
      WHEN public.fn_chat_push_destinatar(m.chat_id, a.user_id, m.sender_id) IS NOT TRUE THEN 'nu_mai_e_destinatar'
    END
    FROM public.chat_push_coada q
    LEFT JOIN public.chat_push_abonamente a ON a.id = q.abonament_id
    LEFT JOIN public.chat_messages m ON m.id = q.mesaj_id
   WHERE q.id = p_coada_id
$fn$;

-- Preluarea unui lot de catre edge (service_role): lease cu tokenul edge-ului; un lease mai vechi de 2 minute (edge oprit la mijloc) se
-- preia din nou (L05: poate fi deja livrat -> notificarea a doua o inlocuieste pe prima pe dispozitiv, aceeasi eticheta pe chat).
-- 1. TOATE sarcinile scadente care nu mai trebuie trimise (motivul de mai sus sau 5 incercari) se inchid intai, nu doar primele p_limita:
--    astfel un lot mai scurt decat p_limita inseamna ca nu mai e nimic scadent de trimis (in afara randurilor tinute de alta preluare).
-- 2. Lotul: doar sarcini de trimis. Ce devine netrimisibil dupa preluare (mesaj sters, destinatar iesit...) opreste fn_chat_push_verifica,
--    chemata de edge chiar inainte de fiecare cerere.
-- L06: doar randurile cozii (FOR UPDATE OF ... SKIP LOCKED, in ordinea id-urilor la pasul 1); mesajele, abonamentele, membrii doar citite.
CREATE FUNCTION public.fn_chat_push_preia(p_token uuid, p_limita integer, p_cheie text)
RETURNS TABLE (coada_id bigint, ab_endpoint text, ab_p256dh text, ab_auth text, continut jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE r record;
BEGIN
  IF p_token IS NULL OR p_limita IS NULL OR p_limita NOT BETWEEN 1 AND 200 OR p_cheie IS NULL OR p_cheie !~ '^[A-Za-z0-9_-]{87}$' THEN
    RAISE EXCEPTION 'CHAT_PUSH_PARAMETRI_INVALIZI' USING ERRCODE = 'PT400';
  END IF;
  UPDATE public.chat_push_coada q
     SET stare = CASE WHEN x.motiv = 'prea_multe_incercari' THEN 'esuat' ELSE 'anulat' END, rezultat = x.motiv,
         token = NULL, preluat_la = NULL, terminat_la = now()
    FROM (SELECT y.id, CASE WHEN y.incercari >= 5 THEN 'prea_multe_incercari' ELSE public.fn_chat_push_motiv(y.id, p_cheie) END AS motiv
            FROM public.chat_push_coada y
           WHERE ((y.stare = 'de_trimis' AND y.urmatoarea_la <= now()) OR (y.stare = 'in_lucru' AND y.preluat_la < now() - interval '2 minutes'))
             AND (y.incercari >= 5 OR public.fn_chat_push_motiv(y.id, p_cheie) IS NOT NULL)
           ORDER BY y.id
             FOR UPDATE OF y SKIP LOCKED) x
   WHERE q.id = x.id;
  FOR r IN
    SELECT q.id AS qid, q.mesaj_id AS q_mesaj, a.user_id AS a_user, a.endpoint AS a_endpoint, a.p256dh AS a_p256dh, a.auth AS a_auth
      FROM public.chat_push_coada q
      JOIN public.chat_push_abonamente a ON a.id = q.abonament_id
     WHERE ((q.stare = 'de_trimis' AND q.urmatoarea_la <= now()) OR (q.stare = 'in_lucru' AND q.preluat_la < now() - interval '2 minutes'))
       AND q.incercari < 5
       AND public.fn_chat_push_motiv(q.id, p_cheie) IS NULL
     ORDER BY q.urmatoarea_la, q.id
     LIMIT p_limita
     FOR UPDATE OF q SKIP LOCKED
  LOOP
    UPDATE public.chat_push_coada q SET stare = 'in_lucru', token = p_token, preluat_la = now(), incercari = q.incercari + 1
     WHERE q.id = r.qid;
    coada_id := r.qid; ab_endpoint := r.a_endpoint; ab_p256dh := r.a_p256dh; ab_auth := r.a_auth;
    continut := public.fn_chat_push_continut(r.q_mesaj, r.a_user);
    RETURN NEXT;
  END LOOP;
END $fn$;

-- Chiar inainte de trimitere (edge-ul, cand are loc pentru urmatoarea cerere): sarcina e inca a acestei rulari (token) si inca de trimis?
-- Daca intre preluare si trimitere mesajul a fost sters, destinatarul a iesit, abonamentul a expirat / disparut sau cheia s-a schimbat,
-- sarcina se inchide aici (anulat + motivul) si raspunsul e false: edge-ul nu mai trimite. O cerere deja plecata nu se mai poate opri.
-- L03 / L06: doar randul cozii, CAS pe token (FOR UPDATE).
CREATE FUNCTION public.fn_chat_push_verifica(p_token uuid, p_id bigint, p_cheie text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_motiv text;
BEGIN
  IF p_token IS NULL OR p_id IS NULL OR p_cheie IS NULL OR p_cheie !~ '^[A-Za-z0-9_-]{87}$' THEN
    RAISE EXCEPTION 'CHAT_PUSH_PARAMETRI_INVALIZI' USING ERRCODE = 'PT400';
  END IF;
  PERFORM 1 FROM public.chat_push_coada q WHERE q.id = p_id AND q.stare = 'in_lucru' AND q.token = p_token FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  v_motiv := public.fn_chat_push_motiv(p_id, p_cheie);
  IF v_motiv IS NULL THEN
    RETURN true;
  END IF;
  UPDATE public.chat_push_coada q SET stare = 'anulat', rezultat = v_motiv, token = NULL, preluat_la = NULL, terminat_la = now()
   WHERE q.id = p_id;
  RETURN false;
END $fn$;

-- Rezultatele unui lot (service_role), CAS pe tokenul propriu (L03): un rand preluat intre timp de alta rulare nu se atinge.
--   trimis -> trimis; abonament_expirat (404 / 410) -> esuat cu rezultatul 'abonament_expirat' + abonamentul marcat expirat (plasa il
--   sterge); reia (429 / 5xx / timeout / retea) -> din nou de trimis, dupa 30 s / 2 / 10 / 30 / 60 min (sau Retry-After, cel mult 1 ora)
--   daca mai sunt incercari, altfel esuat; esuat (alte 4xx, criptare) -> esuat. Un element invalid e sarit, restul lotului merge (L21).
--   Intoarce cate randuri s-au inchis / reprogramat.
-- L06: randul cozii (CAS, FOR UPDATE) -> abonamentul (NOWAIT: ocupat = marcajul ramane de facut; sarcina 'esuat / abonament_expirat' e
--   dovada durabila, iar plasa sterge abonamentul daca nu a fost reinnoit dupa ea).
CREATE FUNCTION public.fn_chat_push_rezultate(p_token uuid, p_rezultate jsonb) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE e jsonb; v_id bigint; v_rez text; v_cod text; v_dupa integer; v_ab bigint; v_inc integer; v_n integer := 0;
BEGIN
  IF p_token IS NULL OR jsonb_typeof(p_rezultate) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rezultate) > 500 THEN
    RAISE EXCEPTION 'CHAT_PUSH_PARAMETRI_INVALIZI' USING ERRCODE = 'PT400';
  END IF;
  FOR e IN SELECT x.v FROM jsonb_array_elements(p_rezultate) AS x(v) LOOP
    CONTINUE WHEN jsonb_typeof(e) IS DISTINCT FROM 'object' OR coalesce(e ->> 'id', '') !~ '^[1-9][0-9]{0,17}$'
      OR coalesce(e ->> 'rezultat', '') NOT IN ('trimis', 'abonament_expirat', 'reia', 'esuat');
    v_id := (e ->> 'id')::bigint;
    v_rez := e ->> 'rezultat';
    v_cod := CASE WHEN coalesce(e ->> 'cod', '') ~ '^[a-z0-9_]{1,40}$' THEN e ->> 'cod' ELSE v_rez END;
    v_dupa := CASE WHEN coalesce(e ->> 'reia_dupa_s', '') ~ '^[0-9]{1,6}$' THEN least((e ->> 'reia_dupa_s')::integer, 3600) ELSE 0 END;
    SELECT q.abonament_id, q.incercari INTO v_ab, v_inc FROM public.chat_push_coada q
     WHERE q.id = v_id AND q.stare = 'in_lucru' AND q.token = p_token FOR UPDATE;
    CONTINUE WHEN NOT FOUND;
    IF v_rez = 'trimis' THEN
      UPDATE public.chat_push_coada q SET stare = 'trimis', rezultat = v_cod, token = NULL, preluat_la = NULL, terminat_la = now() WHERE q.id = v_id;
    ELSIF v_rez = 'reia' AND v_inc < 5 THEN
      UPDATE public.chat_push_coada q SET stare = 'de_trimis', rezultat = v_cod, token = NULL, preluat_la = NULL,
             urmatoarea_la = now() + make_interval(secs => greatest(v_dupa, (ARRAY[30, 120, 600, 1800, 3600])[greatest(1, least(v_inc, 5))]))
       WHERE q.id = v_id;
    ELSE
      UPDATE public.chat_push_coada q SET stare = 'esuat', rezultat = CASE WHEN v_rez = 'abonament_expirat' THEN 'abonament_expirat' ELSE v_cod END,
             token = NULL, preluat_la = NULL, terminat_la = now() WHERE q.id = v_id;
      IF v_rez = 'abonament_expirat' THEN
        BEGIN
          PERFORM 1 FROM public.chat_push_abonamente a WHERE a.id = v_ab FOR UPDATE NOWAIT;
          UPDATE public.chat_push_abonamente a SET expirat_la = coalesce(a.expirat_la, now()) WHERE a.id = v_ab;
        EXCEPTION WHEN lock_not_available THEN
          NULL;
        END;
      END IF;
    END IF;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END $fn$;

-- Plasa (pg_cron, la un minut, ca postgres): curata coada si abonamentele, apoi cheama edge-ul DOAR daca a ramas ceva de trimis.
-- Abonamentele sterse: expirate, ale conturilor inactive si cele cu un 404 / 410 inregistrat (sarcina 'esuat / abonament_expirat') DUPA
-- ultima reinnoire (aboneaza muta actualizat_la: un abonament reinnoit dupa 410 ramane). Abonamentele se sterg INAINTEA cozii vechi, iar
-- o dovada 404 / 410 inca valabila (abonamentul exista si nu a fost reinnoit dupa ea) NU se curata oricat de veche ar fi: un abonament
-- sarit (blocat) se sterge la o rulare urmatoare; dovada pleaca odata cu el (CASCADE) sau, dupa o reinnoire, cu curatenia obisnuita.
-- Curatenia nu asteapta pe nimeni (lock_timeout 200 ms, abonamentele SKIP LOCKED); daca pica, se reia peste un minut; chemarea merge oricum.
-- L06: abonamentele (SKIP LOCKED) -> coada (CASCADE); randurile cozii, separat.
CREATE FUNCTION public.fn_chat_push_plasa() RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '200ms' AS $fn$
DECLARE v_n integer;
BEGIN
  BEGIN
    DELETE FROM public.chat_push_abonamente a
     WHERE a.id IN (SELECT x.id FROM public.chat_push_abonamente x
                     WHERE x.expirat_la IS NOT NULL OR public.fn_chat_utilizator_activ(x.user_id) IS NOT TRUE
                        OR EXISTS (SELECT 1 FROM public.chat_push_coada e
                                    WHERE e.abonament_id = x.id AND e.stare = 'esuat' AND e.rezultat = 'abonament_expirat'
                                      AND e.terminat_la >= x.actualizat_la)
                     ORDER BY x.id FOR UPDATE SKIP LOCKED);
    DELETE FROM public.chat_push_coada q
     WHERE ((q.stare IN ('trimis', 'esuat', 'anulat') AND q.terminat_la < now() - interval '3 days')
            OR (q.stare IN ('de_trimis', 'in_lucru') AND q.creat_la < now() - interval '1 day'))
       AND NOT (q.stare = 'esuat' AND q.rezultat = 'abonament_expirat'
                AND EXISTS (SELECT 1 FROM public.chat_push_abonamente x WHERE x.id = q.abonament_id AND q.terminat_la >= x.actualizat_la));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'chat_push: curatenia amanata (%)', SQLSTATE;
  END;
  SELECT count(*)::integer INTO v_n FROM public.chat_push_coada q
   WHERE (q.stare = 'de_trimis' AND q.urmatoarea_la <= now()) OR (q.stare = 'in_lucru' AND q.preluat_la < now() - interval '2 minutes');
  IF v_n > 0 THEN
    PERFORM public.fn_chat_push_cheama('plasa');
  END IF;
  RETURN v_n;
END $fn$;

-- --- 5. Drepturile functiilor (Supabase da implicit EXECUTE la anon / authenticated / service_role: se retrag explicit) -----------------------
REVOKE ALL ON FUNCTION public.fn_chat_push_destinatar(bigint, uuid, uuid), public.fn_chat_push_prenume(text), public.fn_chat_push_necitite(uuid),
  public.fn_chat_push_continut(bigint, uuid), public.fn_chat_push_cheama(text), public.trg_chat_push_mesaj_nou(),
  public.fn_chat_push_aboneaza(text, text, text, text), public.fn_chat_push_setari(boolean), public.fn_chat_push_proba(text),
  public.fn_chat_push_preia(uuid, integer, text), public.fn_chat_push_rezultate(uuid, jsonb), public.fn_chat_push_plasa(),
  public.fn_chat_push_motiv(bigint, text), public.fn_chat_push_verifica(uuid, bigint, text), public.fn_chat_push_proba_expirat(bigint, timestamptz)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_chat_push_aboneaza(text, text, text, text), public.fn_chat_push_setari(boolean),
  public.fn_chat_push_proba(text), public.fn_chat_push_proba_expirat(bigint, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_chat_push_preia(uuid, integer, text), public.fn_chat_push_rezultate(uuid, jsonb),
  public.fn_chat_push_verifica(uuid, bigint, text) TO service_role;

-- --- 6. Plasa: pg_cron la un minut (ca postgres) -------------------------------------------------------------------------------------------------
SELECT cron.schedule('chat_push_plasa', '* * * * *', 'SELECT public.fn_chat_push_plasa()');

-- --- 7. Postconditii + amprenta pentru revenire + stampilele Izometrie --------------------------------------------------------------------------
DO $post$
DECLARE s text; v_acl text[]; v_n integer;
BEGIN
  -- functiile noi: proprietar postgres + EXECUTE exact
  FOR s IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^(fn_chat_push_|trg_chat_push_)' LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
        FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       WHERE p.oid = to_regprocedure(s)) q;
    IF (SELECT pg_get_userbyid(p.proowner) FROM pg_proc p WHERE p.oid = to_regprocedure(s)) IS DISTINCT FROM 'postgres'
       OR v_acl IS DISTINCT FROM (CASE
            WHEN s IN ('fn_chat_push_aboneaza(text,text,text,text)', 'fn_chat_push_setari(boolean)', 'fn_chat_push_proba(text)',
                       'fn_chat_push_proba_expirat(bigint,timestamp with time zone)')
              THEN ARRAY['authenticated|EXECUTE', 'postgres|EXECUTE']
            WHEN s IN ('fn_chat_push_preia(uuid,integer,text)', 'fn_chat_push_rezultate(uuid,jsonb)', 'fn_chat_push_verifica(uuid,bigint,text)')
              THEN ARRAY['postgres|EXECUTE', 'service_role|EXECUTE']
            ELSE ARRAY['postgres|EXECUTE'] END)::text[] THEN
      RAISE EXCEPTION '20270313a post: proprietarul / drepturile lui % nu sunt cele declarate (%)', s, v_acl;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^(fn_chat_push_|trg_chat_push_)') <> 15 THEN
    RAISE EXCEPTION '20270313a post: numarul functiilor push nu e 15';
  END IF;
  -- tabelele: RLS activ, drepturile exacte (clientul: SELECT + DELETE pe abonamente, SELECT pe setari; coada: nimeni)
  IF (SELECT count(*) FROM pg_class c WHERE c.oid IN ('public.chat_push_abonamente'::regclass, 'public.chat_push_setari'::regclass,
        'public.chat_push_coada'::regclass) AND c.relrowsecurity AND pg_get_userbyid(c.relowner) = 'postgres') <> 3 THEN
    RAISE EXCEPTION '20270313a post: RLS / proprietarul tabelelor push';
  END IF;
  SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
    SELECT c.relname || ':' || (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
      FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault(CASE WHEN c.relkind = 'S' THEN 's'::"char" ELSE 'r'::"char" END, c.relowner))) a
     WHERE c.relnamespace = 'public'::regnamespace AND c.relname ~ '^chat_push_' AND a.grantee <> c.relowner) q;
  IF v_acl IS DISTINCT FROM ARRAY['chat_push_abonamente:authenticated|DELETE', 'chat_push_abonamente:authenticated|SELECT',
                                  'chat_push_setari:authenticated|SELECT']::text[] THEN
    RAISE EXCEPTION '20270313a post: drepturile pe tabelele / secventele push nu sunt cele declarate (%)', v_acl;
  END IF;
  -- trigger-ul: unul, activ, pe instructiune, dupa INSERT
  IF (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid = 'public.chat_messages'::regclass AND t.tgname = 'tg_chat_push_mesaj_nou' AND t.tgenabled = 'O'
        AND t.tgfoid = 'public.trg_chat_push_mesaj_nou()'::regprocedure) <> 1 THEN
    RAISE EXCEPTION '20270313a post: trigger-ul tg_chat_push_mesaj_nou';
  END IF;
  -- jobul cron: exact unul, activ, ca postgres
  EXECUTE $q$SELECT count(*)::integer FROM cron.job WHERE jobname = 'chat_push_plasa' AND schedule = '* * * * *'
             AND command = 'SELECT public.fn_chat_push_plasa()' AND username = 'postgres' AND active$q$ INTO v_n;
  IF v_n <> 1 THEN
    RAISE EXCEPTION '20270313a post: jobul cron chat_push_plasa';
  END IF;
  -- chat-ul din 20270312a: piesele lui s-au schimbat DOAR prin trigger-ul nou si functiile push (nimic altceva atins); amprenta pentru
  -- revenire (inainte = forma 20270312a; dupa = forma livrata aici), in comentariul cozii
  EXECUTE format('COMMENT ON TABLE public.chat_push_coada IS %L',
    'chat_push_20270313a amprenta_312a=' || current_setting('gazpet.chat_push_312a', true) || ' amprenta_push=' || pg_temp.chat_push_amprenta());
  PERFORM set_config('gazpet.chat_push_312a', '', true);
  -- stampilele Izometrie CALCULATE (docs/izometrie/PORTI_REGULA.md), apoi POST
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270313a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
END $post$;
DROP FUNCTION pg_temp.chat_push_amprenta();
DROP FUNCTION pg_temp.chat_web_amprenta();
DROP FUNCTION pg_temp.chat_web_piese();
