-- Version 20270327100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 (fara amprenta globala; marcajul legat de txid).
-- PLAFONUL (r2): toata tranzactia (de la BEGIN pana la intrarea in COMMIT, inclusiv lock-urile ACCESS EXCLUSIVE pe chat) = cel mult 15000 ms; peste
--   = nimic aplicat (ceasul tranzactiei armat de runner + garda lui finala). De ce 15000: ritualul portilor Izometrie (PRE + POST, ~2,6 s / apel pe
--   productie, ca la 20270308a / 20270311a) + pasul "dupa" al garzii portilor din runner + cele 5 stampile nu incap in 5000 ms. Lacatul exclusiv
--   e luat DUPA verificarea "inainte" a portilor (nu cere lacatul chat-ului; POST-ul, sub lacat, ramane poarta reala), deci chat-ul sta blocat
--   doar pe amprente + schimbari + POST (estimat ~5-8 s pe productie, de masurat pe clona: NOTICE LOCK_CHAT_MS la final). (r3) LOCK_CHAT_MS
--   masoara de la CEREREA lacatului (inainte de LOCK TABLE, cu asteptarea lui) pana la sfarsitul POST: e o parte, NU durata completa (lipsesc
--   garda portilor din runner si inregistrarea); durata completa a tranzactiei = NOTICE LIVRARE_TIMP al runner-ului.
-- 20270327a - Chat Web Gazpet, etapa 3: conversatii in doi (direct), mesaje audio / vocale, notificarea la mentiune. Doc: docs/chat/CHAT_WEB.md
--   (sectiunea "Etapa 3") si docs/chat/CHAT_PUSH.md. Se aplica DUPA 20270312a, 20270313a si 20270314a (toate trei); PRE le cere exact in forma
--   lasata de ele (amprentele salvate de 13a / 14a + forma completa a chat-ului).
-- Ce face (o tranzactie; o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   A. Conversatii in doi (chat_type 'direct', permis deja de CHECK-ul de azi, 0 randuri):
--      1. chat_directe: perechea (user_mic < user_mare) UNICA -> un singur chat pe pereche, oricine il deschide si oricate cereri simultane.
--         Fara drepturi pentru clienti (RLS fara politici); doar functiile.
--      2. fn_chat_direct_deschide(p_user) -> id-ul chat-ului (idempotent: acelasi id pentru aceeasi pereche); fn_chat_directe_mele() -> lista mea
--         (chat, celalalt, numele lui, poate_scrie). Doi membri, amandoi 'member'. (r3) Scrierea (chat, membri, perechea) e in functia INTERNA
--         fn_chat_direct_creeaza (fara EXECUTE pentru clienti / service_role), cu asteptarea de 200 ms ca CLAUZA a functiei (SET lock_timeout,
--         ca fn_chat_creeaza): functia publica nu mai contine set_config (controlul 0e, scripts/control_0e.sql). Interna nu are incredere in
--         apelant: reverifica identitatea, perechea ordonata, conturile active si lacatul perechii.
--      3. Garzi (trigger-e): niciun client nu creeaza un chat in doi direct, nu il redenumeste / arhiveaza / sterge, nu adauga / scoate membri,
--         nu schimba roluri; chat_type nu se mai schimba pentru NIMENI (grup <-> direct). Fiecare isi schimba doar randul lui (citit, sunet,
--         notificari), ca azi. Mesaj nou intr-un chat in doi = doar cat AMBELE conturi sunt active (altfel PT409 CHAT_DIRECT_CONT_INACTIV;
--         conversatia ramane citibila pentru celalalt).
--      4. CONFIDENTIALITATE: exceptia owner-ului ERP (fn_is_app_owner) nu mai acopera chat-urile in doi. Regula intr-UN singur loc (L19):
--         fn_chat_owner_peste(chat, user) = owner SI chat-ul nu e in doi. Toate caile care aveau exceptia o folosesc: politicile celor 3 tabele
--         + chat_documente_citire, fn_chat_imagine_permis (pozele) si fn_chatdoc_permis (documentele) - doar ramura owner-ului se schimba.
--         Grupurile raman exact ca azi.
--      5. (r2) fn_is_chat_member / fn_is_chat_admin (RPC-uri executabile de clienti) nu mai spun cine e intr-un chat in doi: un client care
--         nu e membru (inclusiv owner-ul) primeste false, ca la un chat inexistent; regula intr-UN loc, fn_chat_membri_vizibili. Grupurile,
--         politicile, trigger-ele si caile server raman neschimbate (toate intreaba despre apelantul insusi). La fel trigger-ul mesajelor:
--         un nemembru primeste refuzul politicii, nu "cont inactiv".
--   B. Audio: lista pozitiva a documentelor (fn_chatdoc_mime, L19) primeste m4a, mp3, aac, ogg, opus, wav, webm, amr (un tip canonic pe
--      extensie; bucket-ul chat-documente = imaginea listei). chat_documente: coloanele vocal + durata_s (1..300 s, doar la vocal, doar audio).
--      fn_chatdoc_trimite (semnatura si comportamentul de azi) si fn_chatdoc_trimite_vocal (nou) scriu prin aceeasi functie interna
--      fn_chatdoc_scrie. Durata declarata de client e informativa (serverul verifica doar forma).
--   C. Mentiunea "@nume" (decizia owner-ului: ca la WhatsApp, trece peste "fara sunet"): fn_chat_mentionati_lista = ACELASI contract ca
--      src/chat/chatMentiuni.js (vectorii comuni: supabase/tests/fixtures/20270327a_chat_mentiuni_vectori.json); destinatarul push
--      (fn_chat_push_destinatar, o singura definitie) primeste "mentionat": daca da, "fara sunet" nu mai blocheaza; notificari oprite, chat
--      arhivat, cont inactiv, nemembru, autor = tot blocate. Recalculat la preluare / verificare (mesaj editat / sters). Textul: "<prenume> te-a
--      mentionat" (cu "arata textul": "<prenume> te-a mentionat: <inceput>"); audio: "<prenume> a trimis un mesaj vocal / un fisier audio";
--      titlul la chat-ul in doi = numele celui care scrie. Campul nou 'me' (doar cand esti mentionat) e ignorat de sw.js de azi; edge-ul
--      chat-push trece continutul neschimbat (v = 1), deci NU se republica.
-- Identitate (L08): auth.uid() (NULL = refuz); p_user din fn_chat_direct_deschide e CELALALT, nu identitatea apelantului.
-- Ordinea lock-urilor (L06): migrarea: chat_messages -> chat_members -> internal_chats -> chat_documente (ACCESS EXCLUSIVE) -> randul bucket-ului
--   chat-documente (UPDATE cu CAS). Revenirea: aceleasi, NOWAIT, + storage.objects (SHARE) + chat_directe. fn_chat_direct_deschide: lacatul
--   consultativ al perechii (asteptat, lock_timeout 2 s; tranzactia nu tine nimic inainte) -> fn_chat_direct_creeaza: internal_chats (rand nou)
--   -> chat_members (randuri noi, user_id crescator) -> chat_directe (rand nou); lacatele de cheie pe conturi: cel mult 200 ms (clauza functiei
--   interne, ca fn_chat_creeaza).
-- Revenire: supabase/revenire/20270327a_chat_direct_audio_mentiuni_ROLLBACK.sql (refuza la orice conversatie in doi, document / fisier audio =
--   date scrise dupa aplicare, si la orice deriva). Reface EXACT definitiile de dinainte (salvate la aplicare, pg_get_functiondef) si politicile;
--   dupa ea, amprentele 12a / 13a / 14a sunt iar cele salvate de ele. Ordinea revenirilor: 20270327a -> 20270314a -> 20270313a -> 20270312a
--   (13a si 14a intre ele in orice ordine).
-- IZO_PORTI: ritualul complet (PRE verde, cele 5 stampile calculate, POST verde): functiile chemate de politicile Storage se schimba.
DO $garda$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270327a_chat_direct_audio_mentiuni:' || txid_current() THEN
    RAISE EXCEPTION '20270327a: garda start invalida';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270327a: PLAFON_TRANZACTIE lipsa: % (cerut 15000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270327a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270327a: necesita READ COMMITTED';
  END IF;
  -- existenta tabelelor blocate mai jos (mesaj clar in loc de "relation does not exist"; forma lor o verifica PRE, sub lock)
  IF to_regclass('public.chat_documente') IS NULL OR to_regclass('public.chat_push_coada') IS NULL THEN
    RAISE EXCEPTION '20270327a: 20270313a / 20270314a nu sunt aplicate (chat_push_coada / chat_documente lipsesc) - nimic schimbat';
  END IF;
  -- portile Izometrie verzi INAINTE (ritualul docs/izometrie/PORTI_REGULA.md). Inaintea lacatului chat-ului (r2: chat-ul nu sta blocat pe
  --   calculul lor): verificarea nu priveste tabelele chat-ului; poarta reala ramane POST-ul, calculat sub lacat, la final.
  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN
    RAISE EXCEPTION '20270327a: lipseste fn_izo_porti_lipsa() - nimic schimbat';
  END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270327a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
  -- (r3) inceputul masurarii LOCK_CHAT_MS: imediat INAINTEA cererii lacatului (asteptarea lui intra in masurare); NOTICE la sfarsitul POST
  PERFORM set_config('gazpet.et3_lock_la', extract(epoch FROM clock_timestamp())::text, true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
-- L14 / L06: lock-urile INAINTEA verificarilor de chat, in ordinea fixa, tinute pana la COMMIT
LOCK TABLE public.chat_messages, public.chat_members, public.internal_chats IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.chat_documente IN ACCESS EXCLUSIVE MODE;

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

-- >>> FORMA_ET3 v1 (r2: comparatia cu C_INAINTE / C_DUPA, independenta de colatia bazei)
-- EXACT piesele de mai sus (testul static: acelasi text dupa scoaterea lui COLLATE "C"), dar fiecare cheie de ordonare cu COLLATE "C": ordinea
-- listelor nu mai depinde de colatia implicita a bazei (productia si clona au ICU en-US, unde "_" vine inaintea lui "(": fn_chat_push_proba_expirat
-- inaintea lui fn_chat_push_proba). chat_web_piese ramane neschimbata: intra in amprenta 20270312a, salvata pe productie in comentarii.
CREATE OR REPLACE FUNCTION pg_temp.chat_et3_forma() RETURNS jsonb LANGUAGE sql STABLE AS $piese$
  SELECT jsonb_build_object(
    'coloane', (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':'
                       || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY c.relname COLLATE "C", a.attname COLLATE "C")
                  FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                 WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)
                   AND a.attnum > 0 AND NOT a.attisdropped),
    'constrangeri', (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conrelid::regclass::text COLLATE "C", k.conname COLLATE "C")
                       FROM pg_constraint k WHERE k.conrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)),
    'indecsi', (SELECT string_agg(x.d, ',' ORDER BY x.d COLLATE "C") FROM (SELECT pg_get_indexdef(i.indexrelid) AS d FROM pg_index i
                  WHERE i.indrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)) x),
    'triggere', (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgrelid::regclass::text COLLATE "C", t.tgname COLLATE "C")
                   FROM pg_trigger t WHERE t.tgrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)
                    AND NOT t.tgisinternal),
    'politici', (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
                   || (SELECT string_agg(q.n, '+' ORDER BY q.n COLLATE "C") FROM (SELECT CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END AS n FROM unnest(po.polroles) r) q) || ':'
                   || regexp_replace(coalesce(pg_get_expr(po.polqual, po.polrelid), '-'), '[[:space:]]+', ' ', 'g') || ':'
                   || regexp_replace(coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), '[[:space:]]+', ' ', 'g'), ' | ' ORDER BY po.polrelid::regclass::text COLLATE "C", po.polname COLLATE "C")
                   FROM pg_policy po WHERE po.polrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass)
                      OR (po.polrelid = 'storage.objects'::regclass AND left(po.polname, 12) = 'chat_imagini')),
    'functii', (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || l.lanname || ':' || p.prosecdef::text || ':'
                   || p.provolatile::text || ':' || coalesce(array_to_string(p.proconfig, ';'), '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
                  FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                 WHERE p.pronamespace = 'public'::regnamespace
                   AND (p.proname ~ '^(fn_chat_|fn_is_chat_|trg_chat_)' OR p.proname IN ('fn_is_app_owner', 'fn_enforce_max_3_admins'))),
    'vedere', (SELECT md5(regexp_replace(pg_get_viewdef(c.oid), '[[:space:]]+', ' ', 'g')) || ' # ' || coalesce(array_to_string(c.reloptions, ';'), '-')
                 FROM pg_class c WHERE c.oid = 'public.v_chat_list'::regclass),
    'bucket', (SELECT b.id || ':' || coalesce(b.public::text, '-') || ':' || coalesce(b.file_size_limit::text, '-') || ':' || coalesce(b.allowed_mime_types::text, '-')
                 FROM storage.buckets b WHERE b.id = 'chat-imagini'))
$piese$;
-- <<< FORMA_ET3 v1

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

-- >>> AMPRENTA_PUSH v1 (copie exacta din 20270313a; testul static o compara)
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

-- >>> AMPRENTA_DOC v1 (copie exacta din 20270314a; testul static o compara)
-- Forma completa a obiectelor acestei migrari + dependentele lor: tabelul (coloane, identitate, implicite, ACL pe coloane, constrangeri,
-- indecsi, trigger-e, RLS, proprietar, ACL), secventa, politicile (pe tabel si chat_documente* pe storage.objects), functiile fn_chatdoc_*
-- (definitia completa, proprietar, ACL), bucket-ul chat-documente, definitiile complete ale functiilor chemate (fn_is_chat_member,
-- fn_is_app_owner) si forma coloanelor chat_messages pe care se sprijina FK-ul. Obiectele lipsa = NULL (amprenta "inainte").
CREATE OR REPLACE FUNCTION pg_temp.chatdoc_amprenta() RETURNS text LANGUAGE sql STABLE AS $amprenta$
  SELECT md5(concat_ws(chr(10),
    (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || a.attidentity::text || ':'
                       || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY a.attnum)
       FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = to_regclass('public.chat_documente') AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname)
       FROM pg_constraint k WHERE k.conrelid = to_regclass('public.chat_documente')),
    (SELECT string_agg(x.d, ',' ORDER BY x.d) FROM (SELECT pg_get_indexdef(i.indexrelid) AS d FROM pg_index i
       WHERE i.indrelid = to_regclass('public.chat_documente')) x),
    (SELECT string_agg(t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname)
       FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.chat_documente')),
    (SELECT string_agg(c.relname || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':'
                       || c.relforcerowsecurity::text || ':' || coalesce(c.relacl::text, '-') || ':' || coalesce(array_to_string(c.reloptions, ';'), '-'), ',' ORDER BY c.relname)
       FROM pg_class c WHERE c.oid IN (to_regclass('public.chat_documente'), to_regclass('public.chat_documente_id_seq'))),
    (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
                   || (SELECT string_agg(q.n, '+' ORDER BY q.n) FROM (SELECT CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r)::text END AS n FROM unnest(po.polroles) r) q) || ':'
                   || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), ' | '
                   ORDER BY po.polrelid::regclass::text, po.polname)
       FROM pg_policy po WHERE po.polrelid = to_regclass('public.chat_documente')
          OR (po.polrelid = 'storage.objects'::regclass AND left(po.polname, 14) = 'chat_documente')),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || pg_get_userbyid(p.proowner) || ':'
                       || coalesce(p.proacl::text, '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 11) = 'fn_chatdoc_'),
    (SELECT b.id || ':' || b.name || ':' || coalesce(b.public::text, '-') || ':' || coalesce(b.file_size_limit::text, '-') || ':'
            || coalesce(b.allowed_mime_types::text, '-') FROM storage.buckets b WHERE b.id = 'chat-documente'),
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || pg_get_userbyid(p.proowner), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.fn_is_chat_member(bigint,uuid)'), to_regprocedure('public.fn_is_app_owner(uuid)'))),
    (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attname)
       FROM pg_attribute a WHERE a.attrelid = 'public.chat_messages'::regclass AND a.attname IN ('id', 'chat_id', 'sender_id', 'client_id', 'deleted')
        AND NOT a.attisdropped)))
$amprenta$;
-- <<< AMPRENTA_DOC v1

-- >>> AMPRENTA_ET3 v1 (identic in migrare si in revenire)
-- Obiectul nou care nu intra in amprentele 12a / 13a / 14a: tabelul chat_directe (coloane, implicite, ACL pe coloane, constrangeri, indecsi,
-- trigger-e proprii - nu cele interne ale cheilor externe, cu nume dupa OID -,
-- politici, RLS, proprietar, ACL). Functiile noi intra in amprentele de mai sus (fn_chat_* / trg_chat_* -> 12a; fn_chat_push_* -> 13a;
-- fn_chatdoc_* -> 14a), la fel trigger-ele noi de pe cele 3 tabele si coloanele noi din chat_documente.
CREATE OR REPLACE FUNCTION pg_temp.chat_et3_amprenta() RETURNS text LANGUAGE sql STABLE AS $amprenta_et3$
  SELECT md5(concat_ws(chr(10),
    (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || a.attidentity::text || ':'
                       || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY a.attnum)
       FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = to_regclass('public.chat_directe') AND a.attnum > 0 AND NOT a.attisdropped),
    (SELECT string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname COLLATE "C")
       FROM pg_constraint k WHERE k.conrelid = to_regclass('public.chat_directe')),
    (SELECT string_agg(x.d, ',' ORDER BY x.d COLLATE "C") FROM (SELECT pg_get_indexdef(i.indexrelid) AS d FROM pg_index i
       WHERE i.indrelid = to_regclass('public.chat_directe')) x),
    (SELECT string_agg(t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname COLLATE "C")
       FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.chat_directe') AND NOT t.tgisinternal),
    (SELECT string_agg(po.polname || ':' || po.polcmd::text || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-'), ',' ORDER BY po.polname COLLATE "C")
       FROM pg_policy po WHERE po.polrelid = to_regclass('public.chat_directe')),
    (SELECT c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':'
            || coalesce(c.relacl::text, '-') FROM pg_class c WHERE c.oid = to_regclass('public.chat_directe'))))
$amprenta_et3$;
-- <<< AMPRENTA_ET3 v1

-- >>> DATE_ET3 v1 (identic in migrare si in revenire)
-- Continutul randurilor chat-ului (coloanele de azi) + documentele + obiectele din cele doua bucket-uri: migrarea / revenirea nu scriu date.
CREATE OR REPLACE FUNCTION pg_temp.chat_et3_date() RETURNS text LANGUAGE sql STABLE AS $date_et3$
  SELECT concat_ws(' | ',
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(ROW(c.*)::text, chr(30) ORDER BY c.id), '')) FROM public.internal_chats c),
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(ROW(m.*)::text, chr(30) ORDER BY m.id), '')) FROM public.chat_members m),
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(ROW(m.*)::text, chr(30) ORDER BY m.id), '')) FROM public.chat_messages m),
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(ROW(d.id, d.chat_id, d.mesaj_id, d.cale, d.nume, d.extensie, d.mime, d.marime, d.cerere_md5,
              d.obiect_md5, d.created_at)::text, chr(30) ORDER BY d.id), '')) FROM public.chat_documente d),
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(ROW(o.bucket_id, o.name, o.owner_id, o.metadata)::text, chr(30) ORDER BY o.bucket_id COLLATE "C", o.name COLLATE "C"), ''))
       FROM storage.objects o WHERE o.bucket_id IN ('chat-imagini', 'chat-documente')))
$date_et3$;
-- <<< DATE_ET3 v1

-- >>> DEF_ET3 v1 (identic in migrare si in revenire)
-- Functiile de azi pe care migrarea le RESCRIE (CREATE OR REPLACE: acelasi proprietar, aceleasi drepturi): definitia completa
-- (pg_get_functiondef, base64) + md5 + ACL, salvate la aplicare in comentariul lui chat_directe; revenirea le reface octet cu octet.
CREATE OR REPLACE FUNCTION pg_temp.chat_et3_rescrise() RETURNS text[] LANGUAGE sql IMMUTABLE AS $rescrise$
  SELECT ARRAY['fn_chat_imagine_permis(text,text,text)', 'fn_chat_push_continut(bigint,uuid)', 'fn_chat_push_destinatar(bigint,uuid,uuid)',
    'fn_chat_push_motiv(bigint,text)', 'fn_chatdoc_mime(text)', 'fn_chatdoc_permis(text,text,text,jsonb)',
    'fn_chatdoc_trimite(bigint,text,text,uuid,bigint)', 'trg_chat_push_mesaj_nou()', 'fn_is_chat_admin(bigint,uuid)', 'fn_is_chat_member(bigint,uuid)']::text[]
$rescrise$;
CREATE OR REPLACE FUNCTION pg_temp.chat_et3_defs() RETURNS jsonb LANGUAGE sql STABLE AS $defs$
  SELECT jsonb_object_agg(x.s, jsonb_build_object('b64', encode(convert_to(pg_get_functiondef(p.oid), 'UTF8'), 'base64'),
           'md5', md5(pg_get_functiondef(p.oid)), 'owner', pg_get_userbyid(p.proowner), 'acl', coalesce(p.proacl::text, '-')))
    FROM unnest(pg_temp.chat_et3_rescrise()) AS x(s) JOIN pg_proc p ON p.oid = to_regprocedure('public.' || x.s)
$defs$;
-- <<< DEF_ET3 v1

DO $pre$
DECLARE
  v jsonb; s text; v_c text; v_doc text; v_push text;
  -- C_INAINTE inceput (forma chat-ului dupa 20270312a + 20270313a + 20270314a; generata pe schelet)
  c_inainte CONSTANT jsonb := '{"bucket": "chat-imagini:false:8388608:{image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,image/avif}",
    "coloane": "chat_members.chat_id:bigint:true:-,chat_members.id:bigint:true:nextval(''chat_members_id_seq''::regclass),chat_members.joined_at:timestamp with time zone:true:now(),chat_members.last_read_at:timestamp with time zone:true:now(),chat_members.member_role:text:true:''member''::text,chat_members.muted:boolean:true:false,chat_members.notifications_enabled:boolean:true:true,chat_members.user_id:uuid:true:-,chat_messages.chat_id:bigint:true:-,chat_messages.client_id:uuid:false:-,chat_messages.content:text:true:-,chat_messages.created_at:timestamp with time zone:true:now(),chat_messages.deleted:boolean:true:false,chat_messages.edited_at:timestamp with time zone:false:-,chat_messages.id:bigint:true:nextval(''chat_messages_id_seq''::regclass),chat_messages.imagine_path:text:false:-,chat_messages.reply_to_id:bigint:false:-,chat_messages.sender_id:uuid:true:-,internal_chats.archived:boolean:true:false,internal_chats.avatar_emoji:text:false:''💬''::text,internal_chats.chat_type:text:true:''group''::text,internal_chats.created_at:timestamp with time zone:true:now(),internal_chats.created_by:uuid:false:-,internal_chats.description:text:false:-,internal_chats.id:bigint:true:nextval(''internal_chats_id_seq''::regclass),internal_chats.is_general:boolean:true:false,internal_chats.name:text:true:-,internal_chats.updated_at:timestamp with time zone:true:now()",
    "constrangeri": "chat_members.chat_members_chat_id_fkey:FOREIGN KEY (chat_id) REFERENCES internal_chats(id) ON DELETE CASCADE,chat_members.chat_members_chat_id_user_id_key:UNIQUE (chat_id, user_id),chat_members.chat_members_member_role_check:CHECK ((member_role = ANY (ARRAY[''admin''::text, ''member''::text]))),chat_members.chat_members_pkey:PRIMARY KEY (id),chat_members.chat_members_user_id_fkey:FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,chat_messages.chat_messages_chat_id_fkey:FOREIGN KEY (chat_id) REFERENCES internal_chats(id) ON DELETE CASCADE,chat_messages.chat_messages_chat_id_id_key:UNIQUE (chat_id, id),chat_messages.chat_messages_content_check:CHECK (((length(content) <= 4000) AND ((length(content) > 0) OR (imagine_path IS NOT NULL)))),chat_messages.chat_messages_pkey:PRIMARY KEY (id),chat_messages.chat_messages_reply_to_fkey:FOREIGN KEY (chat_id, reply_to_id) REFERENCES chat_messages(chat_id, id) ON DELETE SET NULL (reply_to_id),chat_messages.chat_messages_sender_client_key:UNIQUE (sender_id, client_id),chat_messages.chat_messages_sender_id_fkey:FOREIGN KEY (sender_id) REFERENCES auth.users(id) ON DELETE CASCADE,internal_chats.internal_chats_chat_type_check:CHECK ((chat_type = ANY (ARRAY[''group''::text, ''direct''::text]))),internal_chats.internal_chats_created_by_fkey:FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL,internal_chats.internal_chats_pkey:PRIMARY KEY (id)",
    "functii": "fn_chat_creeaza(text,text,text,uuid[]):eff9b4dc8b13c3f7845f14b29710e3bf:plpgsql:true:v:search_path=public, pg_temp;lock_timeout=200ms,fn_chat_imagine_permis(text,text,text):5b834ebe8dd664535d2bde0aa6f98841:plpgsql:true:s:search_path=public, pg_temp,fn_chat_mark_read(bigint):8f542ab1fd92867c074f95f7b429502a:plpgsql:true:v:search_path=public, pg_temp,fn_chat_membru_nou_verifica(bigint,uuid):a30d30f620aded77e6c93d02202a0764:plpgsql:true:v:search_path=public, pg_temp,fn_chat_push_aboneaza(text,text,text,text):9dbcce78fcfcfe2d6fed333b5e61c03e:plpgsql:true:v:search_path=public, pg_temp;lock_timeout=2s,fn_chat_push_cheama(text):100126dae0cef9fb69ba603b7301f9c5:plpgsql:true:v:search_path=public, pg_temp,fn_chat_push_continut(bigint,uuid):0b1be745ec57d7aea410e33edf211196:sql:true:s:search_path=public, pg_temp,fn_chat_push_destinatar(bigint,uuid,uuid):1dd290cff6dc5abcef3217d2ee4bebbe:sql:true:s:search_path=public, pg_temp,fn_chat_push_motiv(bigint,text):091e15640fe3ee8cbdb94e3e43c46da4:sql:true:s:search_path=public, pg_temp,fn_chat_push_necitite(uuid):026554325fad70eb7744bfecc107385a:sql:true:s:search_path=public, pg_temp,fn_chat_push_plasa():a1f6ad0d1faabdd2d4139de5867e3f08:plpgsql:true:v:search_path=public, pg_temp;lock_timeout=200ms,fn_chat_push_preia(uuid,integer,text):b3c20ebe35f8f88c24b6fd1eec511f3f:plpgsql:true:v:search_path=public, pg_temp,fn_chat_push_prenume(text):b14434d0038a2fe3bbd07a9be3f20f07:sql:false:i:search_path=public, pg_temp,fn_chat_push_proba(text):bb8002e8a9e9a369fe163fc26c11af0e:plpgsql:true:v:search_path=public, pg_temp,fn_chat_push_proba_expirat(bigint,timestamp with time zone):a2e2eb7f4c4176eea2fc29093a75d7dd:plpgsql:true:v:search_path=public, pg_temp;lock_timeout=2s,fn_chat_push_rezultate(uuid,jsonb):2eb9a30bcdb69ba5fcd854b80afd1483:plpgsql:true:v:search_path=public, pg_temp,fn_chat_push_setari(boolean):6cbf43b565c4f3b6e65bb5f730cb01cf:plpgsql:true:v:search_path=public, pg_temp,fn_chat_push_verifica(uuid,bigint,text):166bc5cdc13672090c598f3eb54519a2:plpgsql:true:v:search_path=public, pg_temp,fn_chat_total_unread():fff032de23e6d23816101a0de32ef9cc:sql:true:s:search_path=public, pg_temp,fn_chat_touch_on_message():1c55aad6c55f759be8f02abff36ad327:plpgsql:true:v:search_path=public, pg_temp,fn_chat_utilizator_activ(uuid):392c96a801182fd996fc2f6d29ed2b16:sql:true:s:search_path=public, pg_temp,fn_enforce_max_3_admins():defb661b0127e22e498e3a08ca167aae:plpgsql:true:v:search_path=public, pg_temp,fn_is_app_owner(uuid):8d335ed3fe345d3bf95ef0f1b2f8850a:sql:true:s:search_path=public, pg_temp,fn_is_chat_admin(bigint,uuid):f8137593e1289b683edf83d17ea8ae24:sql:true:s:search_path=public, pg_temp,fn_is_chat_member(bigint,uuid):07ad8f2d9ba90478c933ada7f1f24710:sql:true:s:search_path=public, pg_temp,trg_chat_members_garda():10fad038b1798240c57d26e82bb9b9fa:plpgsql:false:v:search_path=public, pg_temp,trg_chat_messages_garda():0dd33495d07e1807039404b5d975caaa:plpgsql:false:v:search_path=public, pg_temp,trg_chat_push_mesaj_nou():4586287d688d1dc15f7cfe9849066ede:plpgsql:true:v:search_path=public, pg_temp;lock_timeout=200ms",
    "indecsi": "CREATE INDEX idx_chat_members_chat_role ON public.chat_members USING btree (chat_id, member_role),CREATE INDEX idx_chat_members_user ON public.chat_members USING btree (user_id, chat_id),CREATE INDEX idx_chat_messages_chat_created_id ON public.chat_messages USING btree (chat_id, created_at DESC, id DESC),CREATE INDEX idx_chat_messages_reply_to ON public.chat_messages USING btree (chat_id, reply_to_id) WHERE (reply_to_id IS NOT NULL),CREATE INDEX idx_chat_messages_sender ON public.chat_messages USING btree (sender_id),CREATE INDEX idx_internal_chats_active ON public.internal_chats USING btree (archived, created_at DESC) WHERE (archived = false),CREATE UNIQUE INDEX chat_members_chat_id_user_id_key ON public.chat_members USING btree (chat_id, user_id),CREATE UNIQUE INDEX chat_members_pkey ON public.chat_members USING btree (id),CREATE UNIQUE INDEX chat_messages_chat_id_id_key ON public.chat_messages USING btree (chat_id, id),CREATE UNIQUE INDEX chat_messages_pkey ON public.chat_messages USING btree (id),CREATE UNIQUE INDEX chat_messages_sender_client_key ON public.chat_messages USING btree (sender_id, client_id),CREATE UNIQUE INDEX internal_chats_pkey ON public.internal_chats USING btree (id)",
    "politici": "chat_members.chat_members_delete_admin:d:true:authenticated:((user_id = auth.uid()) OR fn_is_chat_admin(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | chat_members.chat_members_insert_admin:a:true:authenticated:-:(fn_is_chat_admin(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())) | chat_members.chat_members_select_if_member:r:true:authenticated:(fn_is_chat_member(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | chat_members.chat_members_update_own_or_admin:w:true:authenticated:((user_id = auth.uid()) OR fn_is_chat_admin(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | chat_messages.chat_messages_delete_own_or_owner:d:true:authenticated:((sender_id = auth.uid()) OR fn_is_app_owner(auth.uid())):- | chat_messages.chat_messages_insert_member:a:true:authenticated:-:((sender_id = auth.uid()) AND fn_is_chat_member(chat_id, auth.uid())) | chat_messages.chat_messages_select_member:r:true:authenticated:(fn_is_chat_member(chat_id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | chat_messages.chat_messages_update_own:w:true:authenticated:((sender_id = auth.uid()) OR fn_is_app_owner(auth.uid())):((sender_id = auth.uid()) OR fn_is_app_owner(auth.uid())) | internal_chats.chats_delete_owner:d:true:authenticated:(EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND (profiles.is_owner = true)))):- | internal_chats.chats_insert_owner:a:true:authenticated:-:(fn_is_app_owner(auth.uid()) AND (created_by = auth.uid())) | internal_chats.chats_select_member:r:true:authenticated:(fn_is_chat_member(id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | internal_chats.chats_update_admin_or_owner:w:true:authenticated:(fn_is_chat_admin(id, auth.uid()) OR fn_is_app_owner(auth.uid())):- | storage.objects.chat_imagini_citire:r:true:authenticated:((bucket_id = ''chat-imagini''::text) AND fn_chat_imagine_permis(name, owner_id, ''select''::text)):- | storage.objects.chat_imagini_incarcare:a:true:authenticated:-:((bucket_id = ''chat-imagini''::text) AND fn_chat_imagine_permis(name, owner_id, ''insert''::text)) | storage.objects.chat_imagini_r_citire:r:false:anon+authenticated:((bucket_id IS DISTINCT FROM ''chat-imagini''::text) OR fn_chat_imagine_permis(name, owner_id, ''select''::text)):- | storage.objects.chat_imagini_r_incarcare:a:false:anon+authenticated:-:((bucket_id IS DISTINCT FROM ''chat-imagini''::text) OR fn_chat_imagine_permis(name, owner_id, ''insert''::text)) | storage.objects.chat_imagini_r_modificare:w:false:anon+authenticated:(bucket_id IS DISTINCT FROM ''chat-imagini''::text):(bucket_id IS DISTINCT FROM ''chat-imagini''::text) | storage.objects.chat_imagini_r_stergere:d:false:anon+authenticated:((bucket_id IS DISTINCT FROM ''chat-imagini''::text) OR fn_chat_imagine_permis(name, owner_id, ''delete''::text)):- | storage.objects.chat_imagini_stergere:d:true:authenticated:((bucket_id = ''chat-imagini''::text) AND fn_chat_imagine_permis(name, owner_id, ''delete''::text)):-",
    "triggere": "chat_members.tg_chat_members_garda:O:CREATE TRIGGER tg_chat_members_garda BEFORE INSERT OR UPDATE ON public.chat_members FOR EACH ROW EXECUTE FUNCTION trg_chat_members_garda(),chat_members.tg_max_3_admins:O:CREATE TRIGGER tg_max_3_admins BEFORE INSERT OR UPDATE ON public.chat_members FOR EACH ROW EXECUTE FUNCTION fn_enforce_max_3_admins(),chat_messages.tg_chat_messages_garda:O:CREATE TRIGGER tg_chat_messages_garda BEFORE UPDATE ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION trg_chat_messages_garda(),chat_messages.tg_chat_push_mesaj_nou:O:CREATE TRIGGER tg_chat_push_mesaj_nou AFTER INSERT ON public.chat_messages REFERENCING NEW TABLE AS noi FOR EACH STATEMENT EXECUTE FUNCTION trg_chat_push_mesaj_nou(),chat_messages.tg_chat_touch_on_message:O:CREATE TRIGGER tg_chat_touch_on_message AFTER INSERT ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION fn_chat_touch_on_message()",
    "vedere": "51733810e94c6c6625404cd9fea687a3 # security_invoker=on"}';
  -- C_INAINTE sfarsit
BEGIN
  IF to_regclass('public.internal_chats') IS NULL OR to_regclass('public.chat_members') IS NULL OR to_regclass('public.chat_messages') IS NULL
     OR to_regclass('public.v_chat_list') IS NULL OR to_regclass('public.profiles') IS NULL OR to_regclass('auth.users') IS NULL
     OR to_regclass('storage.objects') IS NULL OR to_regclass('storage.buckets') IS NULL OR to_regprocedure('auth.uid()') IS NULL
     OR to_regclass('public.chat_documente') IS NULL OR to_regclass('public.chat_push_coada') IS NULL
     OR to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION '20270327a: lipsesc obiectele de baza (20270313a / 20270314a aplicate?)';
  END IF;
  -- PostgreSQL 17 + colatia builtin pg_c_utf8 (literele mari / mici ale mentiunilor: aceeasi regula pe orice server, fara locale-ul sistemului)
  IF current_setting('server_version_num')::int < 170000
     OR NOT EXISTS (SELECT 1 FROM pg_collation WHERE collname = 'pg_c_utf8' AND collprovider = 'b')
     OR (SELECT pg_encoding_to_char(encoding) FROM pg_database WHERE datname = current_database()) IS DISTINCT FROM 'UTF8'
     OR lower(chr(258) || chr(206) || chr(536) || chr(538) || chr(194) || 'ION' COLLATE "pg_c_utf8")
          IS DISTINCT FROM chr(259) || chr(238) || chr(537) || chr(539) || chr(226) || 'ion' THEN
    RAISE EXCEPTION '20270327a: cere PostgreSQL 17, UTF8 si colatia pg_c_utf8 - nimic schimbat';
  END IF;
  -- nimic de-al acestei migrari nu exista deja
  IF to_regclass('public.chat_directe') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
                  AND (p.proname IN ('fn_chat_e_direct', 'fn_chat_owner_peste', 'fn_chat_direct_deschide', 'fn_chat_directe_mele', 'fn_chat_direct_poate_scrie',
                                     'trg_chat_direct_chats', 'trg_chat_direct_membri', 'trg_chat_direct_mesaj', 'fn_chat_nume_mentiune', 'fn_chat_mentiune_cuvant',
                                     'fn_chat_mentionati_lista', 'fn_chat_mentionati', 'fn_chatdoc_audio', 'fn_chatdoc_scrie', 'fn_chatdoc_trimite_vocal',
                                     'fn_chat_membri_vizibili', 'fn_chat_direct_creeaza')
                       OR p.oid = to_regprocedure('public.fn_chat_push_destinatar(bigint,uuid,uuid,boolean)')))
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.chat_documente'::regclass AND a.attname IN ('vocal', 'durata_s') AND NOT a.attisdropped) THEN
    RAISE EXCEPTION '20270327a: obiectele etapei 3 exista deja (aplicata?)';
  END IF;
  -- 20270312a aplicata (comentariul ei)
  IF coalesce(obj_description(to_regprocedure('public.fn_chat_creeaza(text,text,text,uuid[])'), 'pg_proc'), '')
       !~ '^chat_web_20270312a amprenta_inainte=[0-9a-f]{32} amprenta_dupa=[0-9a-f]{32}$' THEN
    RAISE EXCEPTION '20270327a: 20270312a nu e aplicata - nimic schimbat';
  END IF;
  -- 20270313a aplicata si NESCHIMBATA de atunci (amprenta ei, salvata in comentariul cozii)
  v_c := obj_description('public.chat_push_coada'::regclass, 'pg_class');
  v_push := substring(v_c FROM ' amprenta_push=([0-9a-f]{32})$');
  IF v_c IS NULL OR v_c !~ '^chat_push_20270313a amprenta_312a=[0-9a-f]{32} amprenta_push=[0-9a-f]{32}$'
     OR pg_temp.chat_push_amprenta() IS DISTINCT FROM v_push THEN
    RAISE EXCEPTION '20270327a: notificarile nu sunt exact in forma lasata de 20270313a (amprenta) - nimic schimbat';
  END IF;
  -- 20270314a aplicata si NESCHIMBATA de atunci (amprenta ei, salvata in comentariul tabelului)
  v_c := obj_description('public.chat_documente'::regclass, 'pg_class');
  v_doc := substring(v_c FROM ' amprenta_dupa=([0-9a-f]{32})$');
  IF v_c IS NULL OR v_c !~ '^chat_documente_20270314a amprenta_inainte=[0-9a-f]{32} amprenta_dupa=[0-9a-f]{32}$'
     OR pg_temp.chatdoc_amprenta() IS DISTINCT FROM v_doc THEN
    RAISE EXCEPTION '20270327a: documentele nu sunt exact in forma lasata de 20270314a (amprenta) - nimic schimbat';
  END IF;
  -- forma chat-ului (coloane, constrangeri, indecsi, trigger-e, politici, corpurile functiilor, vederea, bucket-ul pozelor), exact; listele in
  --   ordinea colatiei C, oricare ar fi colatia bazei (FORMA_ET3)
  v := pg_temp.chat_et3_forma();
  FOR s IN SELECT jsonb_object_keys(c_inainte) ORDER BY 1 LOOP
    IF (v ->> s) IS DISTINCT FROM (c_inainte ->> s) THEN
      RAISE EXCEPTION '20270327a: % nu are forma asteptata (12a + 13a + 14a) - nimic schimbat. Gasit: %', s, coalesce(v ->> s, 'NULL');
    END IF;
  END LOOP;
  -- functiile rescrise: toate exista, proprietar postgres (revenirea le reface din definitia salvata)
  IF (SELECT count(*) FROM unnest(pg_temp.chat_et3_rescrise()) AS x(s) JOIN pg_proc p ON p.oid = to_regprocedure('public.' || x.s)
       WHERE pg_get_userbyid(p.proowner) = 'postgres') <> 10 THEN
    RAISE EXCEPTION '20270327a: functiile rescrise lipsesc sau nu sunt ale lui postgres - nimic schimbat';
  END IF;
  -- RLS activ pe tabelele chat-ului, ale documentelor si pe storage.objects; coloanele citite
  IF (SELECT count(*) FROM pg_class c WHERE c.oid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass,
        'public.chat_documente'::regclass, 'storage.objects'::regclass) AND c.relrowsecurity) <> 5 THEN
    RAISE EXCEPTION '20270327a: RLS-ul nu e activ pe toate tabelele chat-ului / storage.objects - nimic schimbat';
  END IF;
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname COLLATE "C") FROM pg_attribute a
       WHERE a.attrelid = 'public.profiles'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'name', 'is_owner'))
     IS DISTINCT FROM 'id:uuid,is_owner:boolean,name:text' THEN
    RAISE EXCEPTION '20270327a: profiles(id, name, is_owner) nu are forma asteptata';
  END IF;
  IF NOT (SELECT r.rolbypassrls FROM pg_roles r WHERE r.rolname = 'postgres')
     OR NOT has_table_privilege('storage.buckets', 'UPDATE') OR NOT has_table_privilege('storage.buckets', 'SELECT') THEN
    RAISE EXCEPTION '20270327a: postgres nu ocoleste RLS sau nu poate scrie storage.buckets';
  END IF;
  -- datele: nicio conversatie in doi azi (CHECK-ul o permite, dar nu exista niciuna; una veche n-ar avea perechea in chat_directe)
  IF EXISTS (SELECT 1 FROM public.internal_chats c WHERE c.chat_type IS DISTINCT FROM 'group') THEN
    RAISE EXCEPTION '20270327a: exista deja chat-uri care nu sunt grupuri - nimic schimbat (decizie separata)';
  END IF;
  -- starea INAINTE (postconditia datelor + revenirea)
  PERFORM set_config('gazpet.et3_date', pg_temp.chat_et3_date(), true);
  PERFORM set_config('gazpet.et3_a312', pg_temp.chat_web_amprenta(), true);
  PERFORM set_config('gazpet.et3_push', pg_temp.chat_push_amprenta(), true);
  PERFORM set_config('gazpet.et3_doc', pg_temp.chatdoc_amprenta(), true);
  PERFORM set_config('gazpet.et3_defs', pg_temp.chat_et3_defs()::text, true);
END $pre$;

-- --- 1. Regula owner-ului: O singura definitie (L19) ---------------------------------------------------------------------------------------
-- Chat in doi = chat_type 'direct'. Chat inexistent / NULL = nu e in doi (owner-ul ramane ca azi pe grupuri si pe caile fara chat).
CREATE FUNCTION public.fn_chat_e_direct(p_chat_id bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.internal_chats c WHERE c.id = p_chat_id AND c.chat_type = 'direct')
$fn$;
-- Exceptia owner-ului ERP pe un chat: owner SI chat-ul NU e in doi. Schimbarea regulii = aceasta linie.
CREATE FUNCTION public.fn_chat_owner_peste(p_chat_id bigint, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT coalesce(public.fn_is_app_owner(p_user), false) AND NOT public.fn_chat_e_direct(p_chat_id)
$fn$;

-- r2 (L19, o singura definitie): cine poate AFLA membrii / adminii unui chat prin fn_is_chat_member / fn_is_chat_admin (executabile de clienti).
-- Grup = oricine, ca azi. Chat in doi = intrebarea despre tine insuti, un membru al lui, sau o cale server (rolul instructiunii nu e anon /
-- authenticated: postgres, cron, service_role; nu se poate alege dintr-un client). Altfel = false, acelasi raspuns ca la un chat inexistent
-- (inclusiv pentru owner-ul ERP care nu e in conversatie). Prima ramura (despre tine insuti) e doar scurtatura pentru politici (care intreaba
-- mereu despre auth.uid()): fara ea rezultatul lui fn_is_chat_member / fn_is_chat_admin e acelasi (membru = ramura EXISTS, nemembru = false oricum).
CREATE FUNCTION public.fn_chat_membri_vizibili(p_chat_id bigint, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT coalesce(p_user = auth.uid()
      OR NOT public.fn_chat_e_direct(p_chat_id)
      OR coalesce(current_setting('role', true), 'none') NOT IN ('anon', 'authenticated')
      OR EXISTS (SELECT 1 FROM public.chat_members cm WHERE cm.chat_id = p_chat_id AND cm.user_id = auth.uid()), false)
$fn$;
-- fn_is_chat_member / fn_is_chat_admin (de dinainte de 20270312a): acelasi rezultat ca azi, plus regula de mai sus. Toate apelurile din politici,
-- trigger-e si RPC-uri le cer pentru apelantul insusi (auth.uid()), deci raman neschimbate; schimbarea atinge doar intrebarea despre ALTCINEVA.
CREATE OR REPLACE FUNCTION public.fn_is_chat_member(p_chat_id bigint, p_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.chat_members WHERE chat_id = p_chat_id AND user_id = p_user_id)
     AND public.fn_chat_membri_vizibili(p_chat_id, p_user_id)
$fn$;
CREATE OR REPLACE FUNCTION public.fn_is_chat_admin(p_chat_id bigint, p_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.chat_members WHERE chat_id = p_chat_id AND user_id = p_user_id AND member_role = 'admin')
     AND public.fn_chat_membri_vizibili(p_chat_id, p_user_id)
$fn$;

-- politicile: fn_is_app_owner(auth.uid()) -> fn_chat_owner_peste(<chat>, auth.uid()); restul expresiei neschimbat
ALTER POLICY chat_members_delete_admin ON public.chat_members
  USING ((user_id = auth.uid()) OR public.fn_is_chat_admin(chat_id, auth.uid()) OR public.fn_chat_owner_peste(chat_id, auth.uid()));
ALTER POLICY chat_members_insert_admin ON public.chat_members
  WITH CHECK (public.fn_is_chat_admin(chat_id, auth.uid()) OR public.fn_chat_owner_peste(chat_id, auth.uid()));
ALTER POLICY chat_members_select_if_member ON public.chat_members
  USING (public.fn_is_chat_member(chat_id, auth.uid()) OR public.fn_chat_owner_peste(chat_id, auth.uid()));
ALTER POLICY chat_members_update_own_or_admin ON public.chat_members
  USING ((user_id = auth.uid()) OR public.fn_is_chat_admin(chat_id, auth.uid()) OR public.fn_chat_owner_peste(chat_id, auth.uid()));
ALTER POLICY chat_messages_delete_own_or_owner ON public.chat_messages
  USING ((sender_id = auth.uid()) OR public.fn_chat_owner_peste(chat_id, auth.uid()));
ALTER POLICY chat_messages_select_member ON public.chat_messages
  USING (public.fn_is_chat_member(chat_id, auth.uid()) OR public.fn_chat_owner_peste(chat_id, auth.uid()));
ALTER POLICY chat_messages_update_own ON public.chat_messages
  USING ((sender_id = auth.uid()) OR public.fn_chat_owner_peste(chat_id, auth.uid()))
  WITH CHECK ((sender_id = auth.uid()) OR public.fn_chat_owner_peste(chat_id, auth.uid()));
ALTER POLICY chats_delete_owner ON public.internal_chats
  USING (public.fn_chat_owner_peste(id, auth.uid()));
ALTER POLICY chats_select_member ON public.internal_chats
  USING (public.fn_is_chat_member(id, auth.uid()) OR public.fn_chat_owner_peste(id, auth.uid()));
ALTER POLICY chats_update_admin_or_owner ON public.internal_chats
  USING (public.fn_is_chat_admin(id, auth.uid()) OR public.fn_chat_owner_peste(id, auth.uid()));
ALTER POLICY chat_documente_citire ON public.chat_documente
  USING ((mesaj_id IS NOT NULL) AND (public.fn_is_chat_member(chat_id, auth.uid()) OR public.fn_chat_owner_peste(chat_id, auth.uid()))
         AND EXISTS (SELECT 1 FROM public.chat_messages m WHERE m.id = chat_documente.mesaj_id AND m.deleted = false));

-- pozele (20270312a): doar ramura owner-ului din 'select' se schimba
CREATE OR REPLACE FUNCTION public.fn_chat_imagine_permis(p_name text, p_owner_id text, p_op text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_seg text; v_chat bigint;
BEGIN
  IF v_uid IS NULL OR p_name IS NULL OR p_op IS NULL THEN
    RETURN false;
  END IF;
  v_seg := split_part(p_name, '/', 1);
  v_chat := CASE WHEN v_seg ~ '^[1-9][0-9]{0,17}$' THEN v_seg::bigint END;
  IF p_op = 'select' THEN
    RETURN coalesce(public.fn_chat_owner_peste(v_chat, v_uid), false) OR (v_chat IS NOT NULL AND coalesce(public.fn_is_chat_member(v_chat, v_uid), false));
  ELSIF p_op = 'insert' THEN
    RETURN v_chat IS NOT NULL AND p_name ~ '^[1-9][0-9]{0,17}/[A-Za-z0-9_-]{1,100}[.][a-z0-9]{1,10}$'
           AND coalesce(public.fn_is_chat_member(v_chat, v_uid), false);
  ELSIF p_op = 'delete' THEN
    RETURN p_owner_id IS NOT NULL AND p_owner_id = v_uid::text;
  END IF;
  RETURN false;
END $fn$;

-- documentele (20270314a): doar ramura owner-ului din 'select' (document trimis) se schimba
CREATE OR REPLACE FUNCTION public.fn_chatdoc_permis(p_name text, p_owner_id text, p_op text, p_meta jsonb) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid(); v_seg text; v_chat bigint; v_doc record;
BEGIN
  IF v_uid IS NULL OR p_name IS NULL OR p_op IS NULL THEN
    RETURN false;
  END IF;
  v_seg := split_part(p_name, '/', 1);
  v_chat := CASE WHEN v_seg ~ '^[1-9][0-9]{0,17}$' THEN v_seg::bigint END;
  IF v_chat IS NULL OR p_name !~ '^[1-9][0-9]{0,17}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.][a-z0-9]{1,10}$'
     OR public.fn_chatdoc_mime(split_part(p_name, '.', 2)) IS NULL THEN
    RETURN false;
  END IF;
  IF p_op = 'insert' THEN
    RETURN coalesce(public.fn_is_chat_member(v_chat, v_uid), false);
  END IF;
  IF p_op = 'select' THEN
    SELECT d.chat_id, d.mesaj_id, d.obiect_md5 INTO v_doc FROM public.chat_documente d WHERE d.cale = p_name;
    IF FOUND THEN
      -- obiectul e EXACT cel verificat la trimitere (aceleasi metadate Storage): o inlocuire ulterioara, pe orice cale (inclusiv cele care
      --   scriu ca superuser), il face necitibil, nu il pune in locul documentului trimis
      RETURN v_doc.mesaj_id IS NOT NULL AND v_doc.chat_id = v_chat AND p_meta IS NOT NULL AND md5(p_meta::text) = v_doc.obiect_md5
             AND EXISTS (SELECT 1 FROM public.chat_messages m WHERE m.id = v_doc.mesaj_id AND m.deleted = false)
             AND (coalesce(public.fn_is_chat_member(v_chat, v_uid), false) OR coalesce(public.fn_chat_owner_peste(v_chat, v_uid), false));
    END IF;
    RETURN p_owner_id IS NOT NULL AND p_owner_id = v_uid::text AND coalesce(public.fn_is_chat_member(v_chat, v_uid), false);
  END IF;
  RETURN false;
END $fn$;

-- --- 2. Conversatiile in doi --------------------------------------------------------------------------------------------------------------
-- O pereche = un rand; user_mic < user_mare (ordinea uuid) -> aceeasi pereche nu poate avea doua chat-uri, oricine il deschide.
CREATE TABLE public.chat_directe (
  user_mic uuid NOT NULL,
  user_mare uuid NOT NULL,
  chat_id bigint NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_directe_pkey PRIMARY KEY (user_mic, user_mare),
  CONSTRAINT chat_directe_chat_key UNIQUE (chat_id),
  CONSTRAINT chat_directe_ordine CHECK (user_mic < user_mare),
  CONSTRAINT chat_directe_user_mic_fkey FOREIGN KEY (user_mic) REFERENCES auth.users (id) ON DELETE CASCADE,
  CONSTRAINT chat_directe_user_mare_fkey FOREIGN KEY (user_mare) REFERENCES auth.users (id) ON DELETE CASCADE,
  CONSTRAINT chat_directe_chat_fkey FOREIGN KEY (chat_id) REFERENCES public.internal_chats (id) ON DELETE CASCADE
);
CREATE INDEX idx_chat_directe_mare ON public.chat_directe USING btree (user_mare);
ALTER TABLE public.chat_directe ENABLE ROW LEVEL SECURITY;
-- Supabase da implicit ALL clientilor pe tabelele noi din public: se retrag; nicio cale de client (doar functiile DEFINER)
REVOKE ALL ON TABLE public.chat_directe FROM PUBLIC, anon, authenticated, service_role;

-- Mesaj nou intr-un chat in doi: doar cat AMBII membri au cont activ (fn_chat_utilizator_activ din 20270312a). Alt chat = da.
CREATE FUNCTION public.fn_chat_direct_poate_scrie(p_chat_id bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT NOT public.fn_chat_e_direct(p_chat_id)
      OR (SELECT count(*) FROM public.chat_members cm WHERE cm.chat_id = p_chat_id AND public.fn_chat_utilizator_activ(cm.user_id) IS TRUE) = 2
$fn$;

-- (r3) Scrierea unei conversatii in doi NOI - INTERNA: fara EXECUTE pentru PUBLIC / anon / authenticated / service_role; o cheama doar
--   fn_chat_direct_deschide (ca proprietar). Separata ca asteptarea de 200 ms pe lacatele de cheie sa fie CLAUZA functiei (SET lock_timeout,
--   ca fn_chat_creeaza; la iesire revine valoarea apelantului), nu set_config intr-o functie executabila de clienti (controlul 0e).
-- Nu are incredere in apelant (nici in numele ei): identitatea din auth.uid() (L08), apelantul e unul dintre cei doi, perechea e ordonata
--   (p_mic < p_mare, deci conturi diferite), ambele conturi active, lacatul perechii TINUT deja de tranzactie (cautarea apelantului s-a facut
--   sub el), perechea nu exista. Erori: 42501 CHAT_ACCES_REFUZAT; PT400 CHAT_DIRECT_INVALID; PT409 CHAT_DIRECT_CONT_INACTIV; 55000
--   CHAT_DIRECT_FARA_LACAT; 23505 CHAT_DIRECT_EXISTA. Ordinea (L06): chat-ul nou -> membrii (user_id crescator) -> perechea.
CREATE FUNCTION public.fn_chat_direct_creeaza(p_mic uuid, p_mare uuid) RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '200ms' AS $fn$
DECLARE v_uid uuid := auth.uid(); v_k bigint; v_chat bigint;
BEGIN
  IF v_uid IS NULL OR public.fn_chat_utilizator_activ(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF p_mic IS NULL OR p_mare IS NULL OR p_mic >= p_mare OR v_uid NOT IN (p_mic, p_mare) THEN
    RAISE EXCEPTION 'CHAT_DIRECT_INVALID' USING ERRCODE = 'PT400';
  END IF;
  IF public.fn_chat_utilizator_activ(p_mic) IS NOT TRUE OR public.fn_chat_utilizator_activ(p_mare) IS NOT TRUE THEN
    RAISE EXCEPTION 'CHAT_DIRECT_CONT_INACTIV' USING ERRCODE = 'PT409';
  END IF;
  v_k := hashtextextended('chat.direct:' || p_mic::text || ':' || p_mare::text, 0);
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_locks l WHERE l.locktype = 'advisory' AND l.pid = pg_backend_pid() AND l.granted AND l.objsubid = 1
                   AND l.classid::bigint = ((v_k >> 32) & 4294967295) AND l.objid::bigint = (v_k & 4294967295)) THEN
    RAISE EXCEPTION 'CHAT_DIRECT_FARA_LACAT' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.chat_directe d WHERE d.user_mic = p_mic AND d.user_mare = p_mare) THEN
    RAISE EXCEPTION 'CHAT_DIRECT_EXISTA' USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.internal_chats (name, chat_type, is_general, created_by)
  VALUES ('Conversație în doi', 'direct', false, v_uid)
  RETURNING id INTO v_chat;
  INSERT INTO public.chat_members (chat_id, user_id, member_role) VALUES (v_chat, p_mic, 'member'), (v_chat, p_mare, 'member');
  INSERT INTO public.chat_directe (user_mic, user_mare, chat_id) VALUES (p_mic, p_mare, v_chat);
  RETURN v_chat;
END $fn$;

-- Deschiderea (sau gasirea) conversatiei cu p_user. Contract: fn_chat_direct_deschide(p_user uuid) -> id-ul chat-ului.
-- Erori: 42501 CHAT_ACCES_REFUZAT (fara JWT / contul tau inactiv); PT400 CHAT_DIRECT_INVALID (p_user lipsa sau tu insuti); PT409
--   CHAT_DIRECT_CONT_INACTIV (celalalt cont nu e activ si conversatia nu exista inca); 55P03 (ocupat: lacatul perechii > 2 s sau un lacat de
--   cheie > 200 ms in functia interna; nimic scris).
-- L01 / L04: lacatul consultativ al PERECHII, apoi cautarea (instantaneu nou dupa lacat, READ COMMITTED), apoi crearea (fn_chat_direct_creeaza,
--   sub acelasi lacat); cheia primara a perechii prinde orice alta cale. Doua deschideri simultane (oricare dintre cei doi) = acelasi id.
CREATE FUNCTION public.fn_chat_direct_deschide(p_user uuid) RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '2s' AS $fn$
DECLARE v_uid uuid := auth.uid(); v_mic uuid; v_mare uuid; v_chat bigint;
BEGIN
  IF v_uid IS NULL OR public.fn_chat_utilizator_activ(v_uid) IS NOT TRUE THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF p_user IS NULL OR p_user = v_uid THEN
    RAISE EXCEPTION 'CHAT_DIRECT_INVALID' USING ERRCODE = 'PT400';
  END IF;
  v_mic := least(v_uid, p_user);
  v_mare := greatest(v_uid, p_user);
  PERFORM pg_advisory_xact_lock(hashtextextended('chat.direct:' || v_mic::text || ':' || v_mare::text, 0));
  SELECT d.chat_id INTO v_chat FROM public.chat_directe d WHERE d.user_mic = v_mic AND d.user_mare = v_mare;
  IF FOUND THEN
    RETURN v_chat;
  END IF;
  IF public.fn_chat_utilizator_activ(p_user) IS NOT TRUE THEN
    RAISE EXCEPTION 'CHAT_DIRECT_CONT_INACTIV' USING ERRCODE = 'PT409';
  END IF;
  RETURN public.fn_chat_direct_creeaza(v_mic, v_mare);
END $fn$;

-- Conversatiile mele in doi (ecranul arata numele celuilalt, nu numele chat-ului): chat, celalalt, numele lui (forma profilului, spatii
-- comprimate), poate_scrie (ambele conturi active). Fara JWT = 42501.
CREATE FUNCTION public.fn_chat_directe_mele() RETURNS TABLE (chat_id bigint, celalalt uuid, nume text, poate_scrie boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT d.chat_id, x.u, coalesce(nullif(btrim(regexp_replace(coalesce(p.name, ''), '[[:space:]]+', ' ', 'g')), ''), 'Coleg'),
           public.fn_chat_direct_poate_scrie(d.chat_id)
      FROM public.chat_directe d
      CROSS JOIN LATERAL (SELECT CASE WHEN d.user_mic = v_uid THEN d.user_mare ELSE d.user_mic END AS u) x
      LEFT JOIN public.profiles p ON p.id = x.u
     WHERE (d.user_mic = v_uid OR d.user_mare = v_uid)
       AND EXISTS (SELECT 1 FROM public.chat_members cm WHERE cm.chat_id = d.chat_id AND cm.user_id = v_uid)
     ORDER BY d.chat_id;
END $fn$;

-- Garda chat-urilor (BEFORE INSERT / UPDATE / DELETE pe internal_chats, INVOKER): chat_type neschimbat pentru ORICE rol; clientii (anon /
-- authenticated; in RPC-urile DEFINER current_user = postgres) nu creeaza alt tip decat grup si nu modifica / sterg un chat in doi.
CREATE FUNCTION public.trg_chat_direct_chats() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.chat_type IS DISTINCT FROM OLD.chat_type THEN
    RAISE EXCEPTION 'CHAT_TIP_IMUABIL' USING ERRCODE = '42501';
  END IF;
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.chat_type IS DISTINCT FROM 'group' THEN
      RAISE EXCEPTION 'CHAT_DIRECT_DOAR_PRIN_FN_CHAT_DIRECT_DESCHIDE' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.chat_type = 'direct' THEN
    RAISE EXCEPTION 'CHAT_DIRECT_NEMODIFICABIL' USING ERRCODE = '42501';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $fn$;
CREATE TRIGGER tg_chat_direct_chats BEFORE INSERT OR UPDATE OR DELETE ON public.internal_chats
  FOR EACH ROW EXECUTE FUNCTION public.trg_chat_direct_chats();

-- Garda membrilor unui chat in doi (BEFORE INSERT / UPDATE / DELETE pe chat_members, INVOKER, doar clientii; ruleaza inaintea garzii din
-- 20270312a - ordinea numelor): nimeni nu intra / iese, rolul si randul nu se schimba; raman doar citit (prin fn_chat_mark_read), sunet si
-- notificari, ale fiecaruia (garda 20270312a). Caile server (CASCADE la stergerea unui cont, RPC-urile DEFINER) trec.
CREATE FUNCTION public.trg_chat_direct_membri() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF (TG_OP IN ('UPDATE', 'DELETE') AND public.fn_chat_e_direct(OLD.chat_id))
     OR (TG_OP IN ('INSERT', 'UPDATE') AND public.fn_chat_e_direct(NEW.chat_id)) THEN
    IF TG_OP <> 'UPDATE' OR NEW.chat_id IS DISTINCT FROM OLD.chat_id OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.member_role IS DISTINCT FROM OLD.member_role OR NEW.joined_at IS DISTINCT FROM OLD.joined_at OR NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'CHAT_DIRECT_MEMBRI_FICSI' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $fn$;
CREATE TRIGGER tg_chat_direct_membri BEFORE INSERT OR UPDATE OR DELETE ON public.chat_members
  FOR EACH ROW EXECUTE FUNCTION public.trg_chat_direct_membri();

-- Mesaj nou (BEFORE INSERT pe chat_messages, ORICE rol, inclusiv fn_chatdoc_trimite): intr-un chat in doi doar cat ambele conturi sunt active.
CREATE FUNCTION public.trg_chat_direct_mesaj() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  -- r2: un client care nu e membru primeste refuzul obisnuit al politicii (ca la un chat inexistent), nu starea conturilor din conversatie
  IF public.fn_chat_direct_poate_scrie(NEW.chat_id) IS NOT TRUE AND public.fn_chat_membri_vizibili(NEW.chat_id, NULL) THEN
    RAISE EXCEPTION 'CHAT_DIRECT_CONT_INACTIV' USING ERRCODE = 'PT409';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER tg_chat_direct_mesaj BEFORE INSERT ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.trg_chat_direct_mesaj();

-- --- 3. Mentiunile: ACELASI contract ca src/chat/chatMentiuni.js (gasesteMentiuni / mentioneaza) --------------------------------------------
-- Forma numelui (normalizeazaNume): spatiile JS (s din regex: tab, rand nou, NBSP, spatiile Unicode, separatorii de rand, BOM) -> un spatiu,
-- fara spatii la capete. Codurile, nu regex: aceleasi pe orice server.
CREATE FUNCTION public.fn_chat_nume_mentiune(p_nume text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $fn$
  SELECT btrim(regexp_replace(translate(coalesce(p_nume, ''),
           (SELECT string_agg(chr(x.c), '' ORDER BY x.c) FROM unnest(ARRAY[9, 10, 11, 12, 13, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199,
              8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279]) AS x(c)),
           repeat(' ', 24)), ' {2,}', ' ', 'g'), ' ')
$fn$;
-- "Caracter de cuvant" (RE_CUVANT = litera / cifra / semn combinat, Unicode, testat de JS pe O unitate UTF-16): multimea punctelor de cod din
-- planul de baza (U+0000..U+FFFF, fara surogati) pentru care JS da adevarat; in afara planului de baza (emoji, litere matematice) = NU, ca in
-- JS (unde caracterul vecin e jumatatea unei perechi de surogati). Lista generata cu Node (versiunea Unicode: in testul static).
CREATE FUNCTION public.fn_chat_mentiune_cuvant(p_c text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $fn$
  SELECT coalesce(p_c, '') <> '' AND ascii(p_c) <@ '{[48,58),[65,91),[97,123),[170,171),[178,180),[181,182),[185,187),[188,191),[192,215),[216,247),[248,706),[710,722),[736,741),[748,749),[750,751),[768,885),[886,888),[890,894),[895,896),[902,903),[904,907),[908,909),[910,930),[931,1014),[1015,1154),[1155,1328),[1329,1367),[1369,1370),[1376,1417),[1425,1470),[1471,1472),[1473,1475),[1476,1478),[1479,1480),[1488,1515),[1519,1523),[1552,1563),[1568,1642),[1646,1748),[1749,1757),[1759,1769),[1770,1789),[1791,1792),[1808,1867),[1869,1970),[1984,2038),[2042,2043),[2045,2046),[2048,2094),[2112,2140),[2144,2155),[2160,2184),[2185,2192),[2199,2274),[2275,2404),[2406,2416),[2417,2436),[2437,2445),[2447,2449),[2451,2473),[2474,2481),[2482,2483),[2486,2490),[2492,2501),[2503,2505),[2507,2511),[2519,2520),[2524,2526),[2527,2532),[2534,2546),[2548,2554),[2556,2557),[2558,2559),[2561,2564),[2565,2571),[2575,2577),[2579,2601),[2602,2609),[2610,2612),[2613,2615),[2616,2618),[2620,2621),[2622,2627),[2631,2633),[2635,2638),[2641,2642),[2649,2653),[2654,2655),[2662,2678),[2689,2692),[2693,2702),[2703,2706),[2707,2729),[2730,2737),[2738,2740),[2741,2746),[2748,2758),[2759,2762),[2763,2766),[2768,2769),[2784,2788),[2790,2800),[2809,2816),[2817,2820),[2821,2829),[2831,2833),[2835,2857),[2858,2865),[2866,2868),[2869,2874),[2876,2885),[2887,2889),[2891,2894),[2901,2904),[2908,2910),[2911,2916),[2918,2928),[2929,2936),[2946,2948),[2949,2955),[2958,2961),[2962,2966),[2969,2971),[2972,2973),[2974,2976),[2979,2981),[2984,2987),[2990,3002),[3006,3011),[3014,3017),[3018,3022),[3024,3025),[3031,3032),[3046,3059),[3072,3085),[3086,3089),[3090,3113),[3114,3130),[3132,3141),[3142,3145),[3146,3150),[3157,3159),[3160,3163),[3164,3166),[3168,3172),[3174,3184),[3192,3199),[3200,3204),[3205,3213),[3214,3217),[3218,3241),[3242,3252),[3253,3258),[3260,3269),[3270,3273),[3274,3278),[3285,3287),[3292,3295),[3296,3300),[3302,3312),[3313,3316),[3328,3341),[3342,3345),[3346,3397),[3398,3401),[3402,3407),[3412,3428),[3430,3449),[3450,3456),[3457,3460),[3461,3479),[3482,3506),[3507,3516),[3517,3518),[3520,3527),[3530,3531),[3535,3541),[3542,3543),[3544,3552),[3558,3568),[3570,3572),[3585,3643),[3648,3663),[3664,3674),[3713,3715),[3716,3717),[3718,3723),[3724,3748),[3749,3750),[3751,3774),[3776,3781),[3782,3783),[3784,3791),[3792,3802),[3804,3808),[3840,3841),[3864,3866),[3872,3892),[3893,3894),[3895,3896),[3897,3898),[3902,3912),[3913,3949),[3953,3973),[3974,3992),[3993,4029),[4038,4039),[4096,4170),[4176,4254),[4256,4294),[4295,4296),[4301,4302),[4304,4347),[4348,4681),[4682,4686),[4688,4695),[4696,4697),[4698,4702),[4704,4745),[4746,4750),[4752,4785),[4786,4790),[4792,4799),[4800,4801),[4802,4806),[4808,4823),[4824,4881),[4882,4886),[4888,4955),[4957,4960),[4969,4989),[4992,5008),[5024,5110),[5112,5118),[5121,5741),[5743,5760),[5761,5787),[5792,5867),[5870,5881),[5888,5910),[5919,5941),[5952,5972),[5984,5997),[5998,6001),[6002,6004),[6016,6100),[6103,6104),[6108,6110),[6112,6122),[6128,6138),[6155,6158),[6159,6170),[6176,6265),[6272,6315),[6320,6390),[6400,6431),[6432,6444),[6448,6460),[6470,6510),[6512,6517),[6528,6572),[6576,6602),[6608,6619),[6656,6684),[6688,6751),[6752,6781),[6783,6794),[6800,6810),[6823,6824),[6832,6878),[6880,6892),[6912,6989),[6992,7002),[7019,7028),[7040,7156),[7168,7224),[7232,7242),[7245,7294),[7296,7307),[7312,7355),[7357,7360),[7376,7379),[7380,7419),[7424,7958),[7960,7966),[7968,8006),[8008,8014),[8016,8024),[8025,8026),[8027,8028),[8029,8030),[8031,8062),[8064,8117),[8118,8125),[8126,8127),[8130,8133),[8134,8141),[8144,8148),[8150,8156),[8160,8173),[8178,8181),[8182,8189),[8304,8306),[8308,8314),[8319,8330),[8336,8349),[8400,8433),[8450,8451),[8455,8456),[8458,8468),[8469,8470),[8473,8478),[8484,8485),[8486,8487),[8488,8489),[8490,8494),[8495,8506),[8508,8512),[8517,8522),[8526,8527),[8528,8586),[9312,9372),[9450,9472),[10102,10132),[11264,11493),[11499,11508),[11517,11518),[11520,11558),[11559,11560),[11565,11566),[11568,11624),[11631,11632),[11647,11671),[11680,11687),[11688,11695),[11696,11703),[11704,11711),[11712,11719),[11720,11727),[11728,11735),[11736,11743),[11744,11776),[11823,11824),[12293,12296),[12321,12336),[12337,12342),[12344,12349),[12353,12439),[12441,12443),[12445,12448),[12449,12539),[12540,12544),[12549,12592),[12593,12687),[12690,12694),[12704,12736),[12784,12800),[12832,12842),[12872,12880),[12881,12896),[12928,12938),[12977,12992),[13312,19904),[19968,42125),[42192,42238),[42240,42509),[42512,42540),[42560,42611),[42612,42622),[42623,42738),[42775,42784),[42786,42889),[42891,42973),[42993,43048),[43052,43053),[43056,43062),[43072,43124),[43136,43206),[43216,43226),[43232,43256),[43259,43260),[43261,43310),[43312,43348),[43360,43389),[43392,43457),[43471,43482),[43488,43519),[43520,43575),[43584,43598),[43600,43610),[43616,43639),[43642,43715),[43739,43742),[43744,43760),[43762,43767),[43777,43783),[43785,43791),[43793,43799),[43808,43815),[43816,43823),[43824,43867),[43868,43882),[43888,44011),[44012,44014),[44016,44026),[44032,55204),[55216,55239),[55243,55292),[63744,64110),[64112,64218),[64256,64263),[64275,64280),[64285,64297),[64298,64311),[64312,64317),[64318,64319),[64320,64322),[64323,64325),[64326,64434),[64467,64830),[64848,64912),[64914,64968),[65008,65020),[65024,65040),[65056,65072),[65136,65141),[65142,65277),[65296,65306),[65313,65339),[65345,65371),[65382,65471),[65474,65480),[65482,65488),[65490,65496),[65498,65501)}'::int4multirange
$fn$;
-- Mentionatii dintr-un text, dupa lista de membri (useri, nume): exact algoritmul din JS. Literele mari / mici: lower() cu colatia builtin
-- pg_c_utf8 (corespondenta simpla Unicode); JS foloseste toLowerCase (corespondenta completa) -> difera DOAR la I cu punct (U+0130) si la
-- sigma finala (vectori marcati "divergent" in fisierul comun). Doi membri cu acelasi nume sunt mentionati amandoi.
CREATE FUNCTION public.fn_chat_mentionati_lista(p_text text, p_useri uuid[], p_nume text[]) RETURNS uuid[]
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $fn$
DECLARE
  v_mic text[]; v_len integer[]; v_gasite text[] := '{}'::text[]; v_l integer; v_i integer := 1; v_k integer; v_j integer; v_s text;
BEGIN
  IF p_text IS NULL OR strpos(p_text, '@') = 0 OR p_useri IS NULL OR p_nume IS NULL THEN
    RETURN '{}'::uuid[];
  END IF;
  -- candidatii: numele distincte (forma contractului, fara majuscule), nevide, cele mai lungi intai (castiga la suprapunere)
  SELECT coalesce(array_agg(x.mic ORDER BY char_length(x.mic) DESC, x.mic COLLATE "C"), '{}'::text[]),
         coalesce(array_agg(char_length(x.mic) ORDER BY char_length(x.mic) DESC, x.mic COLLATE "C"), '{}'::integer[])
    INTO v_mic, v_len
    FROM (SELECT DISTINCT lower(public.fn_chat_nume_mentiune(y.n) COLLATE "pg_c_utf8") AS mic
            FROM unnest(p_useri, p_nume) AS y(u, n)
           WHERE y.u IS NOT NULL AND public.fn_chat_nume_mentiune(y.n) <> '') x;
  v_l := char_length(p_text);
  LOOP
    v_k := strpos(substr(p_text, v_i), '@');
    EXIT WHEN v_k = 0;
    v_i := v_i + v_k - 1;
    -- inaintea lui "@": inceputul textului sau un caracter care nu e de cuvant (ana@firma.ro nu e mentiune)
    IF v_i = 1 OR NOT public.fn_chat_mentiune_cuvant(substr(p_text, v_i - 1, 1)) THEN
      FOR v_j IN 1 .. cardinality(v_mic) LOOP
        IF v_i + v_len[v_j] <= v_l THEN
          v_s := lower(substr(p_text, v_i + 1, v_len[v_j]) COLLATE "pg_c_utf8");
          -- dupa nume: nu urmeaza un caracter de cuvant
          IF v_s = v_mic[v_j] AND NOT public.fn_chat_mentiune_cuvant(substr(p_text, v_i + v_len[v_j] + 1, 1)) THEN
            v_gasite := v_gasite || v_mic[v_j];
            v_i := v_i + v_len[v_j];
            EXIT;
          END IF;
        END IF;
      END LOOP;
    END IF;
    v_i := v_i + 1;
    EXIT WHEN v_i > v_l;
  END LOOP;
  RETURN coalesce((SELECT array_agg(DISTINCT y.u ORDER BY y.u) FROM unnest(p_useri, p_nume) AS y(u, n)
                    WHERE y.u IS NOT NULL AND public.fn_chat_nume_mentiune(y.n) <> ''
                      AND lower(public.fn_chat_nume_mentiune(y.n) COLLATE "pg_c_utf8") = ANY (v_gasite)), '{}'::uuid[]);
END $fn$;
-- Mentionatii unui mesaj = membrii ACTUALI ai chat-ului lui (numele din profiles). Fara "@" = iesire imediata (trigger-ul ramane ieftin).
CREATE FUNCTION public.fn_chat_mentionati(p_chat_id bigint, p_text text) RETURNS uuid[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_u uuid[]; v_n text[];
BEGIN
  IF p_chat_id IS NULL OR p_text IS NULL OR strpos(p_text, '@') = 0 THEN
    RETURN '{}'::uuid[];
  END IF;
  SELECT array_agg(cm.user_id ORDER BY cm.user_id), array_agg(p.name ORDER BY cm.user_id) INTO v_u, v_n
    FROM public.chat_members cm JOIN public.profiles p ON p.id = cm.user_id
   WHERE cm.chat_id = p_chat_id;
  RETURN public.fn_chat_mentionati_lista(p_text, v_u, v_n);
END $fn$;

-- --- 4. Audio la documente (20270314a) ---------------------------------------------------------------------------------------------------------
-- Lista pozitiva (L19, aceeasi functie pentru CHECK, RPC, Storage, bucket): + 8 extensii audio, un tip canonic pe extensie (ecranul incarca
-- fisierul cu EXACT acest Content-Type, fara parametri "codecs=").
CREATE OR REPLACE FUNCTION public.fn_chatdoc_mime(p_ext text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $fn$
  SELECT CASE p_ext
    WHEN 'pdf' THEN 'application/pdf'
    WHEN 'doc' THEN 'application/msword'
    WHEN 'docx' THEN 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    WHEN 'xls' THEN 'application/vnd.ms-excel'
    WHEN 'xlsx' THEN 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    WHEN 'ppt' THEN 'application/vnd.ms-powerpoint'
    WHEN 'pptx' THEN 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    WHEN 'odt' THEN 'application/vnd.oasis.opendocument.text'
    WHEN 'ods' THEN 'application/vnd.oasis.opendocument.spreadsheet'
    WHEN 'csv' THEN 'text/csv'
    WHEN 'txt' THEN 'text/plain'
    WHEN 'dwg' THEN 'application/acad'
    WHEN 'dxf' THEN 'application/dxf'
    WHEN 'zip' THEN 'application/zip'
    WHEN 'm4a' THEN 'audio/mp4'
    WHEN 'mp3' THEN 'audio/mpeg'
    WHEN 'aac' THEN 'audio/aac'
    WHEN 'ogg' THEN 'audio/ogg'
    WHEN 'opus' THEN 'audio/ogg'
    WHEN 'wav' THEN 'audio/wav'
    WHEN 'webm' THEN 'audio/webm'
    WHEN 'amr' THEN 'audio/amr'
  END
$fn$;
CREATE FUNCTION public.fn_chatdoc_audio(p_ext text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $fn$
  SELECT coalesce(left(public.fn_chatdoc_mime(p_ext), 6) = 'audio/', false)
$fn$;

-- Mesajul vocal: marcaj + durata in secunde (1..300), doar la fisiere audio; durata o declara clientul (informativa: serverul nu citeste fisierul).
ALTER TABLE public.chat_documente ADD COLUMN vocal boolean NOT NULL DEFAULT false, ADD COLUMN durata_s smallint;
ALTER TABLE public.chat_documente ADD CONSTRAINT chat_documente_vocal
  CHECK ((vocal = (durata_s IS NOT NULL)) AND (durata_s IS NULL OR durata_s BETWEEN 1 AND 300) AND (NOT vocal OR public.fn_chatdoc_audio(extensie)));

-- Scrierea unui document (interna; o cheama doar fn_chatdoc_trimite si fn_chatdoc_trimite_vocal): logica din 20270314a, neschimbata pentru
-- documentele obisnuite (p_durata_s NULL: aceeasi amprenta a cererii, acelasi text, aceleasi erori). Cu p_durata_s = mesaj vocal: durata 1..300
-- (altfel PT400 CHAT_DOC_DURATA_INVALIDA), doar fisier audio (altfel PT400 CHAT_DOC_TIP_NEPERMIS), textul "<microfon> Mesaj vocal (m:ss)",
-- durata intra in amprenta cererii (aceeasi cheie cu alta durata = 23505).
CREATE FUNCTION public.fn_chatdoc_scrie(p_chat_id bigint, p_cale text, p_nume text, p_client_id uuid, p_reply_to_id bigint, p_durata_s integer)
RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_ext text; v_nume text; v_owner text; v_meta jsonb; v_marime bigint; v_mesaj bigint; v_vechi record; v_cerere text;
  v_vocal boolean := p_durata_s IS NOT NULL;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF p_chat_id IS NULL OR p_chat_id <= 0 OR p_client_id IS NULL OR p_cale IS NULL THEN
    RAISE EXCEPTION 'CHAT_DOC_INVALID' USING ERRCODE = 'PT400';
  END IF;
  IF v_vocal AND p_durata_s NOT BETWEEN 1 AND 300 THEN
    RAISE EXCEPTION 'CHAT_DOC_DURATA_INVALIDA' USING ERRCODE = 'PT400';
  END IF;
  -- calea: exact "<chat_id>/<uuid>.<ext>" (verificata inaintea lacatului: nimeni nu blocheaza cai in afara formei)
  IF p_cale !~ ('^' || p_chat_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.][a-z0-9]{1,10}$') THEN
    RAISE EXCEPTION 'CHAT_DOC_CALE_INVALIDA' USING ERRCODE = 'PT400';
  END IF;
  -- L01 / L06: lacatul pe cale INAINTEA oricarei citiri (ca in 20270314a)
  PERFORM pg_advisory_xact_lock(hashtext('chat-documente'), hashtext(p_cale));
  -- L04: amprenta cererii canonice; documentele obisnuite: EXACT formula din 20270314a; vocal: + durata
  v_cerere := md5(p_chat_id::text || '|' || p_cale || '|' || public.fn_chatdoc_nume_curat(p_nume) || '|' || coalesce(p_reply_to_id::text, '')
                  || CASE WHEN v_vocal THEN '|v' || p_durata_s::text ELSE '' END);
  SELECT m.id, d.cerere_md5 INTO v_vechi
    FROM public.chat_messages m LEFT JOIN public.chat_documente d ON d.mesaj_id = m.id
   WHERE m.sender_id = v_uid AND m.client_id = p_client_id;
  IF FOUND THEN
    IF v_vechi.cerere_md5 IS NOT DISTINCT FROM v_cerere THEN
      RETURN v_vechi.id;
    END IF;
    RAISE EXCEPTION 'CHAT_CHEIE_REFOLOSITA' USING ERRCODE = '23505';
  END IF;
  IF NOT coalesce(public.fn_is_chat_member(p_chat_id, v_uid), false) THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  v_ext := split_part(p_cale, '.', 2);
  IF public.fn_chatdoc_mime(v_ext) IS NULL OR (v_vocal AND NOT public.fn_chatdoc_audio(v_ext)) THEN
    RAISE EXCEPTION 'CHAT_DOC_TIP_NEPERMIS' USING ERRCODE = 'PT400';
  END IF;
  v_nume := public.fn_chatdoc_nume_curat(p_nume);
  IF char_length(v_nume) NOT BETWEEN 1 AND 200 OR lower(substring(v_nume FROM '[.]([A-Za-z0-9]{1,10})$')) IS DISTINCT FROM v_ext THEN
    RAISE EXCEPTION 'CHAT_DOC_NUME_INVALID' USING ERRCODE = 'PT400';
  END IF;
  -- fisierul: exista in bucket, l-a incarcat apelantul; marimea si tipul din metadatele Storage (nu din client)
  SELECT o.owner_id, o.metadata INTO v_owner, v_meta FROM storage.objects o WHERE o.bucket_id = 'chat-documente' AND o.name = p_cale;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CHAT_DOC_NEINCARCAT' USING ERRCODE = 'PT409';
  END IF;
  IF v_owner IS DISTINCT FROM v_uid::text THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(v_meta -> 'size') IS DISTINCT FROM 'number' OR (v_meta ->> 'size') !~ '^[0-9]{1,12}$' THEN
    RAISE EXCEPTION 'CHAT_DOC_MARIME_NECUNOSCUTA' USING ERRCODE = 'PT400';
  END IF;
  v_marime := (v_meta ->> 'size')::bigint;
  IF v_marime NOT BETWEEN 1 AND 26214400 THEN
    RAISE EXCEPTION 'CHAT_DOC_PREA_MARE' USING ERRCODE = 'PT400';
  END IF;
  IF (v_meta ->> 'mimetype') IS DISTINCT FROM public.fn_chatdoc_mime(v_ext) THEN
    RAISE EXCEPTION 'CHAT_DOC_TIP_NEPERMIS' USING ERRCODE = 'PT400';
  END IF;
  IF EXISTS (SELECT 1 FROM public.chat_documente d WHERE d.cale = p_cale) THEN
    RAISE EXCEPTION 'CHAT_DOC_DEJA_TRIMIS' USING ERRCODE = '23505';
  END IF;
  -- L02 / L06: mesajul, apoi documentul (aceeasi tranzactie)
  INSERT INTO public.chat_messages (chat_id, sender_id, content, client_id, reply_to_id)
  VALUES (p_chat_id, v_uid,
          CASE WHEN v_vocal THEN chr(127908) || ' Mesaj vocal (' || (p_durata_s / 60)::text || ':' || lpad((p_durata_s % 60)::text, 2, '0') || ')'
               ELSE chr(128206) || ' ' || v_nume END,
          p_client_id, p_reply_to_id)
  RETURNING id INTO v_mesaj;
  INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5, vocal, durata_s)
  VALUES (p_chat_id, v_mesaj, p_cale, v_nume, v_ext, public.fn_chatdoc_mime(v_ext), v_marime, v_cerere, md5(v_meta::text), v_vocal, p_durata_s::smallint);
  RETURN v_mesaj;
END $fn$;

-- Contractul de azi (aceeasi semnatura, aceleasi argumente, acelasi rezultat): document obisnuit, inclusiv un fisier audio trimis ca fisier.
CREATE OR REPLACE FUNCTION public.fn_chatdoc_trimite(p_chat_id bigint, p_cale text, p_nume text, p_client_id uuid, p_reply_to_id bigint DEFAULT NULL)
RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  RETURN public.fn_chatdoc_scrie(p_chat_id, p_cale, p_nume, p_client_id, p_reply_to_id, NULL);
END $fn$;

-- Mesajul vocal. Contract: fn_chatdoc_trimite_vocal(p_chat_id, p_cale, p_durata_s, p_client_id, p_reply_to_id) -> id-ul mesajului.
-- Numele documentului il pune serverul ("Mesaj vocal.<ext>"); durata lipsa = invalida. Erorile: ca la fn_chatdoc_trimite + CHAT_DOC_DURATA_INVALIDA.
CREATE FUNCTION public.fn_chatdoc_trimite_vocal(p_chat_id bigint, p_cale text, p_durata_s integer, p_client_id uuid, p_reply_to_id bigint DEFAULT NULL)
RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  RETURN public.fn_chatdoc_scrie(p_chat_id, p_cale, 'Mesaj vocal.' || split_part(coalesce(p_cale, ''), '.', 2), p_client_id, p_reply_to_id,
                                 coalesce(p_durata_s, 0));
END $fn$;

-- bucket-ul: tipurile = imaginea listei pozitive (CAS pe starea lasata de 20270314a)
DO $bucket$
DECLARE n integer;
BEGIN
  UPDATE storage.buckets b
     SET allowed_mime_types = b.allowed_mime_types || ARRAY['audio/mp4', 'audio/mpeg', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/webm', 'audio/amr']::text[]
   WHERE b.id = 'chat-documente' AND b.public IS FALSE AND b.file_size_limit = 26214400
     AND b.allowed_mime_types = ARRAY['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-powerpoint',
              'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.oasis.opendocument.text',
              'application/vnd.oasis.opendocument.spreadsheet', 'text/csv', 'text/plain', 'application/acad', 'application/dxf', 'application/zip']::text[];
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN
    RAISE EXCEPTION '20270327a: bucket-ul chat-documente nu e in starea lasata de 20270314a';
  END IF;
END $bucket$;

-- --- 5. Notificarile (20270313a): destinatarul cu mentiune, continutul -------------------------------------------------------------------------
-- Destinatarul (L19: O singura definitie, la punerea in coada SI la preluare / verificare): membru ACTUAL, nu autorul, notificari pornite, chat
-- nearhivat, cont activ; "fara sunet" (muted) blocheaza DOAR daca nu e mentionat.
CREATE FUNCTION public.fn_chat_push_destinatar(p_chat_id bigint, p_user uuid, p_autor uuid, p_mentionat boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT p_chat_id IS NOT NULL AND p_user IS NOT NULL AND p_user IS DISTINCT FROM p_autor
     AND EXISTS (SELECT 1 FROM public.chat_members cm JOIN public.internal_chats c ON c.id = cm.chat_id
                  WHERE cm.chat_id = p_chat_id AND cm.user_id = p_user AND (cm.muted IS FALSE OR p_mentionat IS TRUE)
                    AND cm.notifications_enabled IS TRUE AND c.archived IS FALSE)
     AND public.fn_chat_utilizator_activ(p_user) IS TRUE
$fn$;
-- forma veche (3 argumente) = fara mentiune; aceeasi regula, nu o copie
CREATE OR REPLACE FUNCTION public.fn_chat_push_destinatar(p_chat_id bigint, p_user uuid, p_autor uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT public.fn_chat_push_destinatar(p_chat_id, p_user, p_autor, false)
$fn$;

-- Continutul: ca in 20270313a (v, c, m, u, t, b, n), plus: titlul unui chat in doi = numele celui care scrie; b pentru mesaj vocal / fisier audio /
-- mentiune; 'me' = true DOAR cand destinatarul e mentionat (cheie noua, ignorata de sw.js de azi; v ramane 1).
CREATE OR REPLACE FUNCTION public.fn_chat_push_continut(p_mesaj_id bigint, p_user uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT jsonb_build_object('v', 1, 'c', x.chat_id, 'm', x.id, 'u', '/chat/c/' || x.chat_id::text,
    't', left(CASE WHEN x.chat_type = 'direct' THEN coalesce(nullif(x.nume_autor, ''), 'Chat Web Gazpet')
                   ELSE coalesce(nullif(btrim(x.nume_chat), ''), 'Chat Web Gazpet') END, 80),
    'b', CASE WHEN x.vocal THEN x.prenume || ' a trimis un mesaj vocal'
              WHEN x.audio THEN x.prenume || ' a trimis un fișier audio'
              WHEN x.mentionat AND x.arata_text THEN left(x.prenume || ' te-a menționat: ' || x.text_scurt, 160)
              WHEN x.mentionat THEN x.prenume || ' te-a menționat'
              WHEN x.arata_text THEN left(x.prenume || ': ' || x.text_scurt, 160)
              ELSE 'Mesaj nou de la ' || x.prenume END,
    'n', least(public.fn_chat_push_necitite(p_user), 999))
    || CASE WHEN x.mentionat THEN jsonb_build_object('me', true) ELSE '{}'::jsonb END
    FROM (SELECT m.id, m.chat_id, c.chat_type, c.name AS nume_chat, public.fn_chat_push_prenume(p.name) AS prenume,
                 btrim(regexp_replace(coalesce(p.name, ''), '[[:space:]]+', ' ', 'g')) AS nume_autor,
                 coalesce(s.arata_text, false) AS arata_text,
                 CASE WHEN btrim(m.content) <> '' THEN btrim(regexp_replace(m.content, '[[:space:]]+', ' ', 'g')) ELSE 'a trimis o poză' END AS text_scurt,
                 coalesce(d.vocal, false) AS vocal, coalesce(public.fn_chatdoc_audio(d.extensie), false) AS audio,
                 coalesce(p_user = ANY (public.fn_chat_mentionati(m.chat_id, m.content)), false) AS mentionat
            FROM public.chat_messages m
            JOIN public.internal_chats c ON c.id = m.chat_id
            LEFT JOIN public.profiles p ON p.id = m.sender_id
            LEFT JOIN public.chat_push_setari s ON s.user_id = p_user
            LEFT JOIN public.chat_documente d ON d.mesaj_id = m.id
           WHERE m.id = p_mesaj_id) x
$fn$;

-- De ce o sarcina NU mai trebuie trimisa: ca in 20270313a; destinatarul se reverifica cu mentiunea din textul de ACUM (mesaj editat).
CREATE OR REPLACE FUNCTION public.fn_chat_push_motiv(p_coada_id bigint, p_cheie text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT CASE
      WHEN m.id IS NULL OR m.deleted IS DISTINCT FROM false THEN 'mesaj_sters'
      WHEN a.id IS NULL OR a.expirat_la IS NOT NULL THEN 'abonament_expirat'
      WHEN a.cheie_vapid IS DISTINCT FROM p_cheie THEN 'cheie_veche'
      WHEN public.fn_chat_push_destinatar(m.chat_id, a.user_id, m.sender_id,
             a.user_id = ANY (public.fn_chat_mentionati(m.chat_id, m.content))) IS NOT TRUE THEN 'nu_mai_e_destinatar'
    END
    FROM public.chat_push_coada q
    LEFT JOIN public.chat_push_abonamente a ON a.id = q.abonament_id
    LEFT JOIN public.chat_messages m ON m.id = q.mesaj_id
   WHERE q.id = p_coada_id
$fn$;

-- Trigger-ul mesajelor noi: ca in 20270313a; mentionatii se calculeaza O data pe mesaj (CTE materializat), nu pe destinatar. Orice eroare
-- (inclusiv a calculului) e prinsa: mesajul ramane, doar notificarea lipseste.
CREATE OR REPLACE FUNCTION public.trg_chat_push_mesaj_nou() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '200ms' AS $fn$
DECLARE v_n integer := 0;
BEGIN
  BEGIN
    WITH m AS MATERIALIZED (
      SELECT n.id, n.chat_id, n.sender_id, public.fn_chat_mentionati(n.chat_id, n.content) AS men
        FROM noi n WHERE n.deleted IS FALSE)
    INSERT INTO public.chat_push_coada (mesaj_id, abonament_id)
    SELECT m.id, a.id
      FROM m
      JOIN public.chat_members cm ON cm.chat_id = m.chat_id
      JOIN public.chat_push_abonamente a ON a.user_id = cm.user_id AND a.expirat_la IS NULL
     WHERE public.fn_chat_push_destinatar(m.chat_id, cm.user_id, m.sender_id, cm.user_id = ANY (m.men))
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

-- --- 6. Drepturile functiilor (Supabase da implicit EXECUTE la anon / authenticated / service_role: se retrag explicit) -----------------------
REVOKE ALL ON FUNCTION public.fn_chat_e_direct(bigint), public.fn_chat_owner_peste(bigint, uuid), public.fn_chat_direct_poate_scrie(bigint),
  public.fn_chat_direct_deschide(uuid), public.fn_chat_directe_mele(), public.trg_chat_direct_chats(), public.trg_chat_direct_membri(),
  public.trg_chat_direct_mesaj(), public.fn_chat_nume_mentiune(text), public.fn_chat_mentiune_cuvant(text),
  public.fn_chat_mentionati_lista(text, uuid[], text[]), public.fn_chat_mentionati(bigint, text),
  public.fn_chat_push_destinatar(bigint, uuid, uuid, boolean), public.fn_chatdoc_audio(text),
  public.fn_chatdoc_scrie(bigint, text, text, uuid, bigint, integer), public.fn_chatdoc_trimite_vocal(bigint, text, integer, uuid, bigint),
  public.fn_chat_membri_vizibili(bigint, uuid), public.fn_chat_direct_creeaza(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_chat_direct_deschide(uuid), public.fn_chat_directe_mele(),
  public.fn_chatdoc_trimite_vocal(bigint, text, integer, uuid, bigint) TO authenticated;
-- chemate de politici / trigger-e INVOKER (ruleaza ca clientul)
GRANT EXECUTE ON FUNCTION public.fn_chat_owner_peste(bigint, uuid), public.fn_chat_e_direct(bigint) TO authenticated;

-- --- 7. Postconditii + amprentele pentru revenire + stampilele Izometrie --------------------------------------------------------------------
DO $post$
DECLARE
  v jsonb; s text; v_acl text[]; v_defs jsonb := current_setting('gazpet.et3_defs', true)::jsonb;
  -- C_DUPA inceput (forma lasata de migrare; generata pe schelet)
  c_dupa CONSTANT jsonb := '{"bucket": "chat-imagini:false:8388608:{image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,image/avif}",
    "coloane": "chat_members.chat_id:bigint:true:-,chat_members.id:bigint:true:nextval(''chat_members_id_seq''::regclass),chat_members.joined_at:timestamp with time zone:true:now(),chat_members.last_read_at:timestamp with time zone:true:now(),chat_members.member_role:text:true:''member''::text,chat_members.muted:boolean:true:false,chat_members.notifications_enabled:boolean:true:true,chat_members.user_id:uuid:true:-,chat_messages.chat_id:bigint:true:-,chat_messages.client_id:uuid:false:-,chat_messages.content:text:true:-,chat_messages.created_at:timestamp with time zone:true:now(),chat_messages.deleted:boolean:true:false,chat_messages.edited_at:timestamp with time zone:false:-,chat_messages.id:bigint:true:nextval(''chat_messages_id_seq''::regclass),chat_messages.imagine_path:text:false:-,chat_messages.reply_to_id:bigint:false:-,chat_messages.sender_id:uuid:true:-,internal_chats.archived:boolean:true:false,internal_chats.avatar_emoji:text:false:''💬''::text,internal_chats.chat_type:text:true:''group''::text,internal_chats.created_at:timestamp with time zone:true:now(),internal_chats.created_by:uuid:false:-,internal_chats.description:text:false:-,internal_chats.id:bigint:true:nextval(''internal_chats_id_seq''::regclass),internal_chats.is_general:boolean:true:false,internal_chats.name:text:true:-,internal_chats.updated_at:timestamp with time zone:true:now()",
    "constrangeri": "chat_members.chat_members_chat_id_fkey:FOREIGN KEY (chat_id) REFERENCES internal_chats(id) ON DELETE CASCADE,chat_members.chat_members_chat_id_user_id_key:UNIQUE (chat_id, user_id),chat_members.chat_members_member_role_check:CHECK ((member_role = ANY (ARRAY[''admin''::text, ''member''::text]))),chat_members.chat_members_pkey:PRIMARY KEY (id),chat_members.chat_members_user_id_fkey:FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,chat_messages.chat_messages_chat_id_fkey:FOREIGN KEY (chat_id) REFERENCES internal_chats(id) ON DELETE CASCADE,chat_messages.chat_messages_chat_id_id_key:UNIQUE (chat_id, id),chat_messages.chat_messages_content_check:CHECK (((length(content) <= 4000) AND ((length(content) > 0) OR (imagine_path IS NOT NULL)))),chat_messages.chat_messages_pkey:PRIMARY KEY (id),chat_messages.chat_messages_reply_to_fkey:FOREIGN KEY (chat_id, reply_to_id) REFERENCES chat_messages(chat_id, id) ON DELETE SET NULL (reply_to_id),chat_messages.chat_messages_sender_client_key:UNIQUE (sender_id, client_id),chat_messages.chat_messages_sender_id_fkey:FOREIGN KEY (sender_id) REFERENCES auth.users(id) ON DELETE CASCADE,internal_chats.internal_chats_chat_type_check:CHECK ((chat_type = ANY (ARRAY[''group''::text, ''direct''::text]))),internal_chats.internal_chats_created_by_fkey:FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL,internal_chats.internal_chats_pkey:PRIMARY KEY (id)",
    "functii": "fn_chat_creeaza(text,text,text,uuid[]):eff9b4dc8b13c3f7845f14b29710e3bf:plpgsql:true:v:search_path=public, pg_temp;lock_timeout=200ms,fn_chat_direct_creeaza(uuid,uuid):229898ac38242cb419a18d131fe2a94f:plpgsql:true:v:search_path=public, pg_temp;lock_timeout=200ms,fn_chat_direct_deschide(uuid):3e85325bbd6b644b8bcfea3b9eb5c816:plpgsql:true:v:search_path=public, pg_temp;lock_timeout=2s,fn_chat_direct_poate_scrie(bigint):83f98a59aa44a319e83c459e1ee6cd09:sql:true:s:search_path=public, pg_temp,fn_chat_directe_mele():016a15f9c363f4da9cbcf5c02bb9022a:plpgsql:true:s:search_path=public, pg_temp,fn_chat_e_direct(bigint):04734e787fa51a9f298d0c71474d1740:sql:true:s:search_path=public, pg_temp,fn_chat_imagine_permis(text,text,text):64660c0fefa8765d5c5e3e8bec9f4b10:plpgsql:true:s:search_path=public, pg_temp,fn_chat_mark_read(bigint):8f542ab1fd92867c074f95f7b429502a:plpgsql:true:v:search_path=public, pg_temp,fn_chat_membri_vizibili(bigint,uuid):ee2c8052e05acaa3b732d9c249e3ae70:sql:true:s:search_path=public, pg_temp,fn_chat_membru_nou_verifica(bigint,uuid):a30d30f620aded77e6c93d02202a0764:plpgsql:true:v:search_path=public, pg_temp,fn_chat_mentionati(bigint,text):6350ede2a084103a1678c5c72cecdcf1:plpgsql:true:s:search_path=public, pg_temp,fn_chat_mentionati_lista(text,uuid[],text[]):fdbca4a03157f7951584eb555145f7a8:plpgsql:false:i:search_path=public, pg_temp,fn_chat_mentiune_cuvant(text):dcac252c3eb3def60b9867341e156e5e:sql:false:i:search_path=public, pg_temp,fn_chat_nume_mentiune(text):e9611f64770a2a42fb0aab4da40db1a5:sql:false:i:search_path=public, pg_temp,fn_chat_owner_peste(bigint,uuid):12704054676c8b9db8dab638c5114677:sql:true:s:search_path=public, pg_temp,fn_chat_push_aboneaza(text,text,text,text):9dbcce78fcfcfe2d6fed333b5e61c03e:plpgsql:true:v:search_path=public, pg_temp;lock_timeout=2s,fn_chat_push_cheama(text):100126dae0cef9fb69ba603b7301f9c5:plpgsql:true:v:search_path=public, pg_temp,fn_chat_push_continut(bigint,uuid):533858109b2f56df2b35dc63d764a941:sql:true:s:search_path=public, pg_temp,fn_chat_push_destinatar(bigint,uuid,uuid):18e931494f07cf4080fe9c0592d5c550:sql:true:s:search_path=public, pg_temp,fn_chat_push_destinatar(bigint,uuid,uuid,boolean):6e8fe829cef08b185f1c2beddc7ecbae:sql:true:s:search_path=public, pg_temp,fn_chat_push_motiv(bigint,text):3876de366543fb9bf458b18902ee1459:sql:true:s:search_path=public, pg_temp,fn_chat_push_necitite(uuid):026554325fad70eb7744bfecc107385a:sql:true:s:search_path=public, pg_temp,fn_chat_push_plasa():a1f6ad0d1faabdd2d4139de5867e3f08:plpgsql:true:v:search_path=public, pg_temp;lock_timeout=200ms,fn_chat_push_preia(uuid,integer,text):b3c20ebe35f8f88c24b6fd1eec511f3f:plpgsql:true:v:search_path=public, pg_temp,fn_chat_push_prenume(text):b14434d0038a2fe3bbd07a9be3f20f07:sql:false:i:search_path=public, pg_temp,fn_chat_push_proba(text):bb8002e8a9e9a369fe163fc26c11af0e:plpgsql:true:v:search_path=public, pg_temp,fn_chat_push_proba_expirat(bigint,timestamp with time zone):a2e2eb7f4c4176eea2fc29093a75d7dd:plpgsql:true:v:search_path=public, pg_temp;lock_timeout=2s,fn_chat_push_rezultate(uuid,jsonb):2eb9a30bcdb69ba5fcd854b80afd1483:plpgsql:true:v:search_path=public, pg_temp,fn_chat_push_setari(boolean):6cbf43b565c4f3b6e65bb5f730cb01cf:plpgsql:true:v:search_path=public, pg_temp,fn_chat_push_verifica(uuid,bigint,text):166bc5cdc13672090c598f3eb54519a2:plpgsql:true:v:search_path=public, pg_temp,fn_chat_total_unread():fff032de23e6d23816101a0de32ef9cc:sql:true:s:search_path=public, pg_temp,fn_chat_touch_on_message():1c55aad6c55f759be8f02abff36ad327:plpgsql:true:v:search_path=public, pg_temp,fn_chat_utilizator_activ(uuid):392c96a801182fd996fc2f6d29ed2b16:sql:true:s:search_path=public, pg_temp,fn_enforce_max_3_admins():defb661b0127e22e498e3a08ca167aae:plpgsql:true:v:search_path=public, pg_temp,fn_is_app_owner(uuid):8d335ed3fe345d3bf95ef0f1b2f8850a:sql:true:s:search_path=public, pg_temp,fn_is_chat_admin(bigint,uuid):416f5584cba9f2712d31cd9505eb082d:sql:true:s:search_path=public, pg_temp,fn_is_chat_member(bigint,uuid):d205a08d6ece1f2266fb904cc72dec9a:sql:true:s:search_path=public, pg_temp,trg_chat_direct_chats():574bef7ae8ce57fed028dffabbdffcfe:plpgsql:false:v:search_path=public, pg_temp,trg_chat_direct_membri():852a15a130a8ac3f4a9740aefc3a67ba:plpgsql:false:v:search_path=public, pg_temp,trg_chat_direct_mesaj():e7e7d8fbe8ece6e24418558e2a02961c:plpgsql:true:v:search_path=public, pg_temp,trg_chat_members_garda():10fad038b1798240c57d26e82bb9b9fa:plpgsql:false:v:search_path=public, pg_temp,trg_chat_messages_garda():0dd33495d07e1807039404b5d975caaa:plpgsql:false:v:search_path=public, pg_temp,trg_chat_push_mesaj_nou():b9a1e4c1eee5b4afd4988cad2d0d126a:plpgsql:true:v:search_path=public, pg_temp;lock_timeout=200ms",
    "indecsi": "CREATE INDEX idx_chat_members_chat_role ON public.chat_members USING btree (chat_id, member_role),CREATE INDEX idx_chat_members_user ON public.chat_members USING btree (user_id, chat_id),CREATE INDEX idx_chat_messages_chat_created_id ON public.chat_messages USING btree (chat_id, created_at DESC, id DESC),CREATE INDEX idx_chat_messages_reply_to ON public.chat_messages USING btree (chat_id, reply_to_id) WHERE (reply_to_id IS NOT NULL),CREATE INDEX idx_chat_messages_sender ON public.chat_messages USING btree (sender_id),CREATE INDEX idx_internal_chats_active ON public.internal_chats USING btree (archived, created_at DESC) WHERE (archived = false),CREATE UNIQUE INDEX chat_members_chat_id_user_id_key ON public.chat_members USING btree (chat_id, user_id),CREATE UNIQUE INDEX chat_members_pkey ON public.chat_members USING btree (id),CREATE UNIQUE INDEX chat_messages_chat_id_id_key ON public.chat_messages USING btree (chat_id, id),CREATE UNIQUE INDEX chat_messages_pkey ON public.chat_messages USING btree (id),CREATE UNIQUE INDEX chat_messages_sender_client_key ON public.chat_messages USING btree (sender_id, client_id),CREATE UNIQUE INDEX internal_chats_pkey ON public.internal_chats USING btree (id)",
    "politici": "chat_members.chat_members_delete_admin:d:true:authenticated:((user_id = auth.uid()) OR fn_is_chat_admin(chat_id, auth.uid()) OR fn_chat_owner_peste(chat_id, auth.uid())):- | chat_members.chat_members_insert_admin:a:true:authenticated:-:(fn_is_chat_admin(chat_id, auth.uid()) OR fn_chat_owner_peste(chat_id, auth.uid())) | chat_members.chat_members_select_if_member:r:true:authenticated:(fn_is_chat_member(chat_id, auth.uid()) OR fn_chat_owner_peste(chat_id, auth.uid())):- | chat_members.chat_members_update_own_or_admin:w:true:authenticated:((user_id = auth.uid()) OR fn_is_chat_admin(chat_id, auth.uid()) OR fn_chat_owner_peste(chat_id, auth.uid())):- | chat_messages.chat_messages_delete_own_or_owner:d:true:authenticated:((sender_id = auth.uid()) OR fn_chat_owner_peste(chat_id, auth.uid())):- | chat_messages.chat_messages_insert_member:a:true:authenticated:-:((sender_id = auth.uid()) AND fn_is_chat_member(chat_id, auth.uid())) | chat_messages.chat_messages_select_member:r:true:authenticated:(fn_is_chat_member(chat_id, auth.uid()) OR fn_chat_owner_peste(chat_id, auth.uid())):- | chat_messages.chat_messages_update_own:w:true:authenticated:((sender_id = auth.uid()) OR fn_chat_owner_peste(chat_id, auth.uid())):((sender_id = auth.uid()) OR fn_chat_owner_peste(chat_id, auth.uid())) | internal_chats.chats_delete_owner:d:true:authenticated:fn_chat_owner_peste(id, auth.uid()):- | internal_chats.chats_insert_owner:a:true:authenticated:-:(fn_is_app_owner(auth.uid()) AND (created_by = auth.uid())) | internal_chats.chats_select_member:r:true:authenticated:(fn_is_chat_member(id, auth.uid()) OR fn_chat_owner_peste(id, auth.uid())):- | internal_chats.chats_update_admin_or_owner:w:true:authenticated:(fn_is_chat_admin(id, auth.uid()) OR fn_chat_owner_peste(id, auth.uid())):- | storage.objects.chat_imagini_citire:r:true:authenticated:((bucket_id = ''chat-imagini''::text) AND fn_chat_imagine_permis(name, owner_id, ''select''::text)):- | storage.objects.chat_imagini_incarcare:a:true:authenticated:-:((bucket_id = ''chat-imagini''::text) AND fn_chat_imagine_permis(name, owner_id, ''insert''::text)) | storage.objects.chat_imagini_r_citire:r:false:anon+authenticated:((bucket_id IS DISTINCT FROM ''chat-imagini''::text) OR fn_chat_imagine_permis(name, owner_id, ''select''::text)):- | storage.objects.chat_imagini_r_incarcare:a:false:anon+authenticated:-:((bucket_id IS DISTINCT FROM ''chat-imagini''::text) OR fn_chat_imagine_permis(name, owner_id, ''insert''::text)) | storage.objects.chat_imagini_r_modificare:w:false:anon+authenticated:(bucket_id IS DISTINCT FROM ''chat-imagini''::text):(bucket_id IS DISTINCT FROM ''chat-imagini''::text) | storage.objects.chat_imagini_r_stergere:d:false:anon+authenticated:((bucket_id IS DISTINCT FROM ''chat-imagini''::text) OR fn_chat_imagine_permis(name, owner_id, ''delete''::text)):- | storage.objects.chat_imagini_stergere:d:true:authenticated:((bucket_id = ''chat-imagini''::text) AND fn_chat_imagine_permis(name, owner_id, ''delete''::text)):-",
    "triggere": "chat_members.tg_chat_direct_membri:O:CREATE TRIGGER tg_chat_direct_membri BEFORE INSERT OR DELETE OR UPDATE ON public.chat_members FOR EACH ROW EXECUTE FUNCTION trg_chat_direct_membri(),chat_members.tg_chat_members_garda:O:CREATE TRIGGER tg_chat_members_garda BEFORE INSERT OR UPDATE ON public.chat_members FOR EACH ROW EXECUTE FUNCTION trg_chat_members_garda(),chat_members.tg_max_3_admins:O:CREATE TRIGGER tg_max_3_admins BEFORE INSERT OR UPDATE ON public.chat_members FOR EACH ROW EXECUTE FUNCTION fn_enforce_max_3_admins(),chat_messages.tg_chat_direct_mesaj:O:CREATE TRIGGER tg_chat_direct_mesaj BEFORE INSERT ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION trg_chat_direct_mesaj(),chat_messages.tg_chat_messages_garda:O:CREATE TRIGGER tg_chat_messages_garda BEFORE UPDATE ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION trg_chat_messages_garda(),chat_messages.tg_chat_push_mesaj_nou:O:CREATE TRIGGER tg_chat_push_mesaj_nou AFTER INSERT ON public.chat_messages REFERENCING NEW TABLE AS noi FOR EACH STATEMENT EXECUTE FUNCTION trg_chat_push_mesaj_nou(),chat_messages.tg_chat_touch_on_message:O:CREATE TRIGGER tg_chat_touch_on_message AFTER INSERT ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION fn_chat_touch_on_message(),internal_chats.tg_chat_direct_chats:O:CREATE TRIGGER tg_chat_direct_chats BEFORE INSERT OR DELETE OR UPDATE ON public.internal_chats FOR EACH ROW EXECUTE FUNCTION trg_chat_direct_chats()",
    "vedere": "51733810e94c6c6625404cd9fea687a3 # security_invoker=on"}';
  -- C_DUPA sfarsit
BEGIN
  v := pg_temp.chat_et3_forma();
  FOR s IN SELECT jsonb_object_keys(c_dupa) ORDER BY 1 LOOP
    IF (v ->> s) IS DISTINCT FROM (c_dupa ->> s) THEN
      RAISE EXCEPTION '20270327a post: % nu are forma declarata. Gasit: %', s, coalesce(v ->> s, 'NULL');
    END IF;
  END LOOP;
  -- datele: identice (nimic scris)
  IF pg_temp.chat_et3_date() IS DISTINCT FROM current_setting('gazpet.et3_date', true) THEN
    RAISE EXCEPTION '20270327a post: datele chat-ului s-au schimbat';
  END IF;
  -- functiile rescrise: acelasi proprietar si ACELEASI drepturi ca inainte (CREATE OR REPLACE)
  FOR s IN SELECT unnest(pg_temp.chat_et3_rescrise()) LOOP
    IF (SELECT pg_get_userbyid(p.proowner) || '|' || coalesce(p.proacl::text, '-') FROM pg_proc p WHERE p.oid = to_regprocedure('public.' || s))
       IS DISTINCT FROM (v_defs -> s ->> 'owner') || '|' || (v_defs -> s ->> 'acl') THEN
      RAISE EXCEPTION '20270327a post: proprietarul / drepturile functiei rescrise % s-au schimbat', s;
    END IF;
  END LOOP;
  -- functiile noi: proprietar postgres + EXECUTE exact
  FOR s IN SELECT unnest(ARRAY['public.fn_chat_e_direct(bigint)', 'public.fn_chat_owner_peste(bigint, uuid)', 'public.fn_chat_direct_poate_scrie(bigint)',
                               'public.fn_chat_direct_deschide(uuid)', 'public.fn_chat_directe_mele()', 'public.trg_chat_direct_chats()',
                               'public.trg_chat_direct_membri()', 'public.trg_chat_direct_mesaj()', 'public.fn_chat_nume_mentiune(text)',
                               'public.fn_chat_mentiune_cuvant(text)', 'public.fn_chat_mentionati_lista(text, uuid[], text[])',
                               'public.fn_chat_mentionati(bigint, text)', 'public.fn_chat_push_destinatar(bigint, uuid, uuid, boolean)',
                               'public.fn_chatdoc_audio(text)', 'public.fn_chatdoc_scrie(bigint, text, text, uuid, bigint, integer)',
                               'public.fn_chatdoc_trimite_vocal(bigint, text, integer, uuid, bigint)', 'public.fn_chat_membri_vizibili(bigint, uuid)',
                               'public.fn_chat_direct_creeaza(uuid, uuid)']) LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
        FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       WHERE p.oid = to_regprocedure(s)) q;
    IF (SELECT pg_get_userbyid(p.proowner) FROM pg_proc p WHERE p.oid = to_regprocedure(s)) IS DISTINCT FROM 'postgres'
       OR v_acl IS DISTINCT FROM (CASE
            WHEN s IN ('public.fn_chat_direct_deschide(uuid)', 'public.fn_chat_directe_mele()', 'public.fn_chatdoc_trimite_vocal(bigint, text, integer, uuid, bigint)',
                       'public.fn_chat_owner_peste(bigint, uuid)', 'public.fn_chat_e_direct(bigint)')
              THEN ARRAY['authenticated|EXECUTE', 'postgres|EXECUTE']
            ELSE ARRAY['postgres|EXECUTE'] END)::text[] THEN
      RAISE EXCEPTION '20270327a post: proprietarul / drepturile lui % nu sunt cele declarate (%)', s, v_acl;
    END IF;
  END LOOP;
  -- chat_directe: RLS activ, fara politici, fara drepturi pentru nimeni in afara proprietarului
  IF NOT (SELECT c.relrowsecurity AND pg_get_userbyid(c.relowner) = 'postgres' FROM pg_class c WHERE c.oid = 'public.chat_directe'::regclass)
     OR EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE c.oid = 'public.chat_directe'::regclass AND a.grantee <> c.relowner)
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.chat_directe'::regclass AND a.attacl IS NOT NULL)
     OR EXISTS (SELECT 1 FROM pg_policy po WHERE po.polrelid = 'public.chat_directe'::regclass) THEN
    RAISE EXCEPTION '20270327a post: drepturile / RLS pe chat_directe nu sunt cele declarate';
  END IF;
  -- nicio politica a celor 4 tabele nu mai cheama direct fn_is_app_owner (doar prin fn_chat_owner_peste); chats_insert_owner ramane (doar grupuri)
  IF (SELECT string_agg(po.polname, ',' ORDER BY po.polname COLLATE "C") FROM pg_policy po
       WHERE po.polrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass, 'public.chat_messages'::regclass, 'public.chat_documente'::regclass)
         AND (strpos(coalesce(pg_get_expr(po.polqual, po.polrelid), '') || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), ''), 'fn_is_app_owner') > 0
              OR strpos(coalesce(pg_get_expr(po.polqual, po.polrelid), ''), 'is_owner') > 0))
     IS DISTINCT FROM 'chats_insert_owner' THEN
    RAISE EXCEPTION '20270327a post: o politica foloseste inca direct regula owner-ului';
  END IF;
  -- bucket-ul documentelor: privat, 25 MiB, tipurile = EXACT imaginea listei pozitive (L19), 21 de tipuri
  IF (SELECT b.public IS FALSE AND b.file_size_limit = 26214400
             AND (SELECT array_agg(t ORDER BY t) FROM unnest(b.allowed_mime_types) t)
               = (SELECT array_agg(DISTINCT public.fn_chatdoc_mime(e) ORDER BY public.fn_chatdoc_mime(e))
                    FROM unnest(ARRAY['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'csv', 'txt', 'dwg', 'dxf', 'zip',
                                      'm4a', 'mp3', 'aac', 'ogg', 'opus', 'wav', 'webm', 'amr']) e)
             AND cardinality(b.allowed_mime_types) = 21
        FROM storage.buckets b WHERE b.id = 'chat-documente') IS NOT TRUE THEN
    RAISE EXCEPTION '20270327a post: bucket-ul chat-documente nu e cel declarat';
  END IF;
  -- amprentele pentru revenire: "inainte" (12a / 13a / 14a, salvate in PRE) + "dupa" + definitiile rescrise, in comentariul lui chat_directe
  EXECUTE format('COMMENT ON TABLE public.chat_directe IS %L', 'chat_et3_20270327a ' || jsonb_build_object(
    'a312_inainte', current_setting('gazpet.et3_a312', true), 'a312_dupa', pg_temp.chat_web_amprenta(),
    'push_inainte', current_setting('gazpet.et3_push', true), 'push_dupa', pg_temp.chat_push_amprenta(),
    'doc_inainte', current_setting('gazpet.et3_doc', true), 'doc_dupa', pg_temp.chatdoc_amprenta(),
    'et3_dupa', pg_temp.chat_et3_amprenta(), 'defs', v_defs, 'defs_md5', md5(v_defs::text))::text);
  PERFORM set_config('gazpet.et3_date', '', true);
  PERFORM set_config('gazpet.et3_a312', '', true);
  PERFORM set_config('gazpet.et3_push', '', true);
  PERFORM set_config('gazpet.et3_doc', '', true);
  PERFORM set_config('gazpet.et3_defs', '', true);
  -- stampilele Izometrie CALCULATE (docs/izometrie/PORTI_REGULA.md), apoi POST
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270327a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  RAISE NOTICE 'LOCK_CHAT_MS % (partial: de la cererea lacatului chat-ului, cu asteptarea, pana la sfarsitul POST; NU e durata completa - lipsesc garda portilor din runner si inregistrarea; durata completa = LIVRARE_TIMP)',
    round((extract(epoch FROM clock_timestamp()) - current_setting('gazpet.et3_lock_la', true)::numeric) * 1000);
  PERFORM set_config('gazpet.et3_lock_la', '', true);
END $post$;
DROP FUNCTION pg_temp.chat_et3_forma();
DROP FUNCTION pg_temp.chat_et3_defs();
DROP FUNCTION pg_temp.chat_et3_rescrise();
DROP FUNCTION pg_temp.chat_et3_date();
DROP FUNCTION pg_temp.chat_et3_amprenta();
DROP FUNCTION pg_temp.chatdoc_amprenta();
DROP FUNCTION pg_temp.chat_push_amprenta();
DROP FUNCTION pg_temp.chat_web_amprenta();
DROP FUNCTION pg_temp.chat_web_piese();
