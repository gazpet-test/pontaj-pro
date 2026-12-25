-- Version 20270314100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh (plafonul standard; marcajul gazpet.livrare_migrare legat de txid).
-- 20270314a - Chat Web Gazpet: documente la agrafa (PDF, Word, Excel, PowerPoint, OpenDocument, CSV, TXT, DWG / DXF, ZIP). Doc: docs/chat/CHAT_WEB.md
--   (sectiunea "Documente"). Se aplica DUPA 20270312a (aplicata pe productie). INDEPENDENTA de 20270313a (notificari): nu atinge niciun obiect din
--   amprenta lui 20270312a (cele 3 tabele ale chat-ului, functiile fn_chat_* / fn_is_chat_* / trg_chat_*, politicile chat_imagini*, bucket-ul
--   chat-imagini) si nici din a lui 20270313a, deci cele doua se pot aplica in orice ordine. Revenirile: in ordinea inversa aplicarii.
-- De ce TABEL SEPARAT (nu coloane noi pe chat_messages): chat_messages e in amprenta 20270312a pe care 20270313a o cere identica (o coloana sau
--   un CHECK schimbat ar bloca aplicarea notificarilor si ambele reveniri); pozele de azi raman neatinse; un document = un rand cu provenienta
--   scrisa doar de server (L08), fara drepturi de scriere pentru clienti.
-- Ce face (o tranzactie; o deschide runner-ul, fisierul nu are BEGIN / COMMIT):
--   1. chat_documente: un rand pe document (cel mult unul pe mesaj in v1): chat_id, mesaj_id (FK compus (chat_id, mesaj_id) -> chat_messages:
--      documentul e in ACELASI chat cu mesajul; la stergerea definitiva a mesajului ramane randul cu mesaj_id NULL = fisier inaccesibil),
--      cale (unica, "<chat_id>/<uuid>.<ext>"), nume (curatat: fara cai, caractere de control / bidi / fara latime, cel mult 200), extensie, mime,
--      marime (1 B .. 25 MiB), cerere_md5 (cererea, pentru idempotenta), obiect_md5 (amprenta metadatelor Storage ale fisierului la
--      trimitere: fisierul se citeste doar cat e EXACT cel trimis; inlocuit dupa trimitere, pe orice cale = necitibil, nu alt continut sub
--      acelasi mesaj). Clientii: doar SELECT, doar membrii ACTUALI (si owner-ul ERP, ca la poze), doar pentru mesajele nesterse.
--   2. fn_chatdoc_trimite(p_chat_id, p_cale, p_nume, p_client_id, p_reply_to_id): ATOMIC (L02) mesajul + documentul. Verifica: JWT, membru
--      ACTUAL al chat-ului, calea in forma exacta a chat-ului, fisierul EXISTA in bucket si e incarcat de apelant (owner_id), marimea si tipul
--      din metadatele Storage (nu din client) = lista pozitiva, numele curatat cu aceeasi extensie. Mesajul are textul "<agrafa> <nume>" (lista
--      de conversatii, notificarile si ecranele vechi il arata asa). Idempotenta (L04): aceeasi cheie client_id + aceeasi cerere (amprenta
--      cerere_md5: chat, cale, numele curatat, citatul) = acelasi mesaj (id-ul lui); aceeasi cheie cu alta cerere = 23505. Doua trimiteri
--      ale aceleiasi cai se serializeaza pe lacatul consultativ al caii (unul singur pe tranzactie).
--   3. Storage chat-documente (bucket NOU, privat, 25 MiB, lista pozitiva de tipuri dupa EXTENSIE: fara html, svg, js, exe, docm / xlsm; continutul
--      fisierului NU se poate inspecta din baza de date - risc declarat in docs, decizie separata): citire = membrii actuali
--      (+ owner-ul) pentru documentele mesajelor nesterse; un fisier inca netrimis il vede doar cel care l-a incarcat (cat e membru); incarcare =
--      membrii, doar in dosarul chat-ului, calea exacta; FARA stergere, modificare sau mutare din client
--      (un fisier incarcat nu poate disparea de sub un mesaj; netrimisele raman, curatarea lor = calea server, decizie separata);
--      straturi RESTRICTIVE pentru anon / authenticated (o politica permisiva larga a altui modul nu deschide bucket-ul).
--   4. Functiile: fn_chatdoc_mime (lista pozitiva extensie -> tip, O singura definitie L19: CHECK, RPC, bucket, testul de paritate cu ecranul),
--      fn_chatdoc_nume_curat (curatarea numelui, aceeasi regula ca ecranul - test de paritate), fn_chatdoc_permis (politicile Storage),
--      fn_chatdoc_trimite (RPC). Numele NU incep cu fn_chat_ (ca sa ramana in afara amprentei 20270312a).
-- Identitate (L08): auth.uid(); NULL = refuz. Coloanele randului (cale, nume, tip, marime, chat, mesaj) le scrie DOAR serverul.
-- Ordinea lock-urilor (L06): migrarea / revenirea: chat_messages -> internal_chats (SHARE ROW EXCLUSIVE, pentru FK-uri) -> storage.objects
--   (ACCESS EXCLUSIVE, politicile) -> storage.buckets (doar randul nou; PK-ul prinde o creare concurenta). fn_chatdoc_trimite: lacatul
--   consultativ al caii -> randul mesajului (INSERT; KEY SHARE pe chat / cont / mesajul citat) -> randul documentului (INSERT; KEY SHARE pe
--   chat / mesaj); obiectul Storage doar citit. Un singur lacat consultativ pe tranzactie (o trimitere = o cale) -> fara ciclu intre lacate.
-- Revenire: supabase/revenire/20270314a_chat_documente_ROLLBACK.sql (refuza daca exista documente sau fisiere in bucket = date scrise dupa
--   aplicare, si la orice deriva fata de forma livrata).
-- IZO_PORTI: ritualul complet (PRE verde, schimbarea, cele 5 stampile calculate, POST verde): politicile noi pe storage.objects.
DO $garda$ BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270314a_chat_documente:' || txid_current() THEN
    RAISE EXCEPTION '20270314a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270314a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270314a: necesita READ COMMITTED';
  END IF;
  PERFORM set_config('lock_timeout', '2000ms', true);
END $garda$;
SET LOCAL search_path = public, pg_temp;
-- L14 / L06: lock-urile INAINTEA verificarilor, in ordinea fixa, tinute pana la COMMIT
LOCK TABLE public.chat_messages, public.internal_chats IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE storage.objects IN ACCESS EXCLUSIVE MODE;

-- >>> AMPRENTA_DOC v1 (identic in migrare si in revenire; test: supabase/tests/20270314a_chat_documente_migrare.test.js)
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

DO $pre$
BEGIN
  IF to_regclass('public.internal_chats') IS NULL OR to_regclass('public.chat_members') IS NULL OR to_regclass('public.chat_messages') IS NULL
     OR to_regclass('public.profiles') IS NULL OR to_regclass('auth.users') IS NULL OR to_regclass('storage.objects') IS NULL
     OR to_regclass('storage.buckets') IS NULL OR to_regprocedure('auth.uid()') IS NULL OR to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION '20270314a: lipsesc obiectele de baza';
  END IF;
  -- nimic de-al acestei migrari nu exista deja (a doua aplicare / alt lucru cu acelasi nume)
  IF to_regclass('public.chat_documente') IS NOT NULL OR to_regclass('public.chat_documente_id_seq') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 11) = 'fn_chatdoc_')
     OR EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = 'chat-documente' OR b.name = 'chat-documente')
     OR EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'chat-documente') THEN
    RAISE EXCEPTION '20270314a: obiectele documentelor exista deja (aplicata?)';
  END IF;
  -- nicio politica Storage nu numeste deja bucket-ul nou si niciuna nu are prefixul lui (o cale de acces necunoscuta)
  IF EXISTS (SELECT 1 FROM pg_policy po WHERE po.polrelid IN ('storage.objects'::regclass, 'storage.buckets'::regclass)
               AND (left(po.polname, 14) = 'chat_documente'
                    OR strpos(coalesce(pg_get_expr(po.polqual, po.polrelid), '') || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), ''), 'chat-documente') > 0)) THEN
    RAISE EXCEPTION '20270314a: o politica Storage numeste deja chat-documente - nimic schimbat';
  END IF;
  -- 20270312a aplicata: amprenta ei in comentariul fn_chat_creeaza + forma pe care se sprijina documentele (cheia (chat_id, id), client_id)
  IF coalesce(obj_description(to_regprocedure('public.fn_chat_creeaza(text,text,text,uuid[])'), 'pg_proc'), '')
       !~ '^chat_web_20270312a amprenta_inainte=[0-9a-f]{32} amprenta_dupa=[0-9a-f]{32}$' THEN
    RAISE EXCEPTION '20270314a: 20270312a nu e aplicata - nimic schimbat';
  END IF;
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attname)
        FROM pg_attribute a WHERE a.attrelid = 'public.chat_messages'::regclass AND a.attname IN ('id', 'chat_id', 'sender_id', 'client_id', 'deleted', 'content', 'reply_to_id')
         AND NOT a.attisdropped)
       IS DISTINCT FROM 'chat_id:bigint:true,client_id:uuid:false,content:text:true,deleted:boolean:true,id:bigint:true,reply_to_id:bigint:false,sender_id:uuid:true'
     OR (SELECT string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname) FROM pg_constraint k
          WHERE k.conrelid = 'public.chat_messages'::regclass AND k.conname IN ('chat_messages_chat_id_id_key', 'chat_messages_sender_client_key', 'chat_messages_content_check'))
       IS DISTINCT FROM 'chat_messages_chat_id_id_key:UNIQUE (chat_id, id),chat_messages_content_check:CHECK (((length(content) <= 4000) AND ((length(content) > 0) OR (imagine_path IS NOT NULL)))),chat_messages_sender_client_key:UNIQUE (sender_id, client_id)' THEN
    RAISE EXCEPTION '20270314a: chat_messages nu are forma lasata de 20270312a - nimic schimbat';
  END IF;
  -- functiile chemate: definitiile COMPLETE de azi (exportul productiei, neschimbate de 20270312a), DEFINER, proprietar postgres
  IF (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || pg_get_userbyid(p.proowner), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
        FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.fn_is_chat_member(bigint,uuid)'), to_regprocedure('public.fn_is_app_owner(uuid)')))
     IS DISTINCT FROM 'fn_is_app_owner(uuid):133537ab8080f3da5aa4c145dd5fd93c:postgres,fn_is_chat_member(bigint,uuid):3c977dce0f5af48b29bdb836e28e9616:postgres' THEN
    RAISE EXCEPTION '20270314a: fn_is_chat_member / fn_is_app_owner nu sunt cele de azi - nimic schimbat';
  END IF;
  -- RLS activ pe mesaje si pe storage.objects; coloanele Storage citite; postgres ocoleste RLS (functiile DEFINER citesc Storage si mesajele)
  IF (SELECT count(*) FROM pg_class c WHERE c.oid IN ('public.chat_messages'::regclass, 'public.chat_members'::regclass, 'public.internal_chats'::regclass,
        'storage.objects'::regclass) AND c.relrowsecurity) <> 4 THEN
    RAISE EXCEPTION '20270314a: RLS-ul nu e activ pe tabelele chat-ului / storage.objects - nimic schimbat';
  END IF;
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'storage.objects'::regclass AND NOT a.attisdropped AND a.attname IN ('bucket_id', 'name', 'owner_id', 'metadata'))
       IS DISTINCT FROM 'bucket_id:text,metadata:jsonb,name:text,owner_id:text'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attname) FROM pg_attribute a
       WHERE a.attrelid = 'storage.buckets'::regclass AND NOT a.attisdropped AND a.attname IN ('id', 'name', 'public', 'file_size_limit', 'allowed_mime_types'))
       IS DISTINCT FROM 'allowed_mime_types:text[],file_size_limit:bigint,id:text,name:text,public:boolean' THEN
    RAISE EXCEPTION '20270314a: coloanele storage.objects / storage.buckets nu au forma asteptata';
  END IF;
  IF NOT (SELECT r.rolbypassrls FROM pg_roles r WHERE r.rolname = 'postgres')
     OR NOT has_table_privilege('storage.buckets', 'INSERT') OR NOT has_table_privilege('storage.buckets', 'SELECT')
     OR NOT has_table_privilege('storage.objects', 'SELECT') THEN
    RAISE EXCEPTION '20270314a: postgres nu ocoleste RLS sau nu poate scrie storage.buckets / citi storage.objects';
  END IF;
  -- starea INAINTE (revenirea o reface) + portile Izometrie verzi INAINTE (ritualul docs/izometrie/PORTI_REGULA.md)
  PERFORM set_config('gazpet.chatdoc_inainte', pg_temp.chatdoc_amprenta(), true);
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270314a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
END $pre$;

-- --- 1. Lista pozitiva si numele (o singura definitie, L19) --------------------------------------------------------------------------------
-- extensie -> tipul (MIME) cu care se incarca fisierul; orice alta extensie = NULL (nepermis). Fara html, svg, js, exe, docm / xlsm / pptm.
CREATE FUNCTION public.fn_chatdoc_mime(p_ext text) RETURNS text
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
  END
$fn$;

-- Numele afisat: text simplu. Pasii (aceiasi in ecran, src/chat/chatDocumente.js; testul de paritate le compara pe acelasi tabel de cazuri):
--   1. scoate caracterele de control (1-31, 127-159), cratima moale, caracterele fara latime si de directie (bidi) - pe coduri, fara regex;
--   2. backslash -> slash, apoi doar ce e dupa ultimul slash (fara cai);
--   3. < > : " | ? * -> _ ; spatiile repetate -> unul; la inceput fara spatii si puncte, la sfarsit fara spatii.
-- Idempotenta: curat(curat(x)) = curat(x) (CHECK-ul tabelului o cere; testul de paritate o verifica pe toate cazurile).
CREATE FUNCTION public.fn_chatdoc_nume_curat(p_nume text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $fn$
  SELECT regexp_replace(regexp_replace(translate(
           regexp_replace(translate(translate(coalesce(p_nume, ''),
             (SELECT string_agg(chr(x.c), '' ORDER BY x.c) FROM (
                SELECT generate_series(1, 31) UNION ALL SELECT generate_series(127, 159) UNION ALL SELECT 173 UNION ALL SELECT 1564
                UNION ALL SELECT generate_series(8203, 8207) UNION ALL SELECT generate_series(8234, 8238) UNION ALL SELECT generate_series(8288, 8297)
                UNION ALL SELECT 65279) AS x(c)), ''),
             chr(92), '/'), '^.*/', ''),
           '<>:"|?*', '_______'), ' +', ' ', 'g'), '^[ .]+|[ ]+$', '', 'g')
$fn$;

-- --- 2. Tabelul documentelor -------------------------------------------------------------------------------------------------------------
CREATE TABLE public.chat_documente (
  id bigint GENERATED ALWAYS AS IDENTITY,
  chat_id bigint NOT NULL,
  mesaj_id bigint,
  cale text NOT NULL,
  nume text NOT NULL,
  extensie text NOT NULL,
  mime text NOT NULL,
  marime bigint NOT NULL,
  cerere_md5 text NOT NULL,
  obiect_md5 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_documente_pkey PRIMARY KEY (id),
  CONSTRAINT chat_documente_cale_key UNIQUE (cale),
  CONSTRAINT chat_documente_mesaj_key UNIQUE (mesaj_id),
  CONSTRAINT chat_documente_chat_fkey FOREIGN KEY (chat_id) REFERENCES public.internal_chats (id) ON DELETE CASCADE,
  CONSTRAINT chat_documente_mesaj_fkey FOREIGN KEY (chat_id, mesaj_id) REFERENCES public.chat_messages (chat_id, id) ON DELETE SET NULL (mesaj_id),
  CONSTRAINT chat_documente_cale_forma CHECK (cale ~ '^[1-9][0-9]{0,17}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.][a-z0-9]{1,10}$'
                                              AND split_part(cale, '/', 1) = chat_id::text AND split_part(cale, '.', 2) = extensie),
  CONSTRAINT chat_documente_tip CHECK (public.fn_chatdoc_mime(extensie) IS NOT NULL AND mime = public.fn_chatdoc_mime(extensie)),
  CONSTRAINT chat_documente_nume_forma CHECK (char_length(nume) BETWEEN 1 AND 200 AND nume = public.fn_chatdoc_nume_curat(nume)
                                              AND lower(substring(nume FROM '[.]([A-Za-z0-9]{1,10})$')) = extensie),
  CONSTRAINT chat_documente_marime_limite CHECK (marime BETWEEN 1 AND 26214400),
  CONSTRAINT chat_documente_cerere_forma CHECK (cerere_md5 ~ '^[0-9a-f]{32}$'),
  CONSTRAINT chat_documente_obiect_forma CHECK (obiect_md5 ~ '^[0-9a-f]{32}$')
);
CREATE INDEX idx_chat_documente_chat ON public.chat_documente USING btree (chat_id, mesaj_id);
ALTER TABLE public.chat_documente ENABLE ROW LEVEL SECURITY;
-- Supabase da implicit ALL clientilor pe obiectele noi din public: se retrag; clientii doar citesc (randurile le scrie doar fn_chatdoc_trimite)
REVOKE ALL ON TABLE public.chat_documente FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.chat_documente_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.chat_documente TO authenticated, service_role;
-- citire: membrii ACTUALI ai chat-ului (si owner-ul ERP, ca la poze / mesaje), doar documentele mesajelor existente si nesterse
CREATE POLICY chat_documente_citire ON public.chat_documente FOR SELECT TO authenticated
  USING ((mesaj_id IS NOT NULL) AND (public.fn_is_chat_member(chat_id, auth.uid()) OR public.fn_is_app_owner(auth.uid()))
         AND EXISTS (SELECT 1 FROM public.chat_messages m WHERE m.id = chat_documente.mesaj_id AND m.deleted = false));

-- --- 3. Dreptul pe un fisier din bucket (politicile Storage) --------------------------------------------------------------------------------
-- calea "<chat_id>/<uuid>.<ext>"; primul segment citit ca numar DOAR daca e numeric. Fara JWT = false. DEFINER (citeste membrii, documentele,
-- mesajele indiferent de RLS-ul apelantului); EXECUTE anon + authenticated (politicile ruleaza ca ei). Metadatele obiectului vin din politica
-- (randul verificat), nu dintr-o citire a lui storage.objects in functie.
--   insert: calea exacta, extensie permisa, membru ACTUAL al chat-ului;
--   select: document trimis -> mesajul exista si nu e sters, obiectul are exact metadatele de la trimitere (obiect_md5), iar apelantul e
--           membru ACTUAL (sau owner-ul); document sters definitiv (mesaj_id
--           NULL) -> nimeni; fisier inca netrimis -> doar cine l-a incarcat, cat e membru (incarcarea il citeste inapoi);
--   orice alta operatie (delete, update) = false. Clientii NU sterg fisiere din acest bucket (nicio politica permisiva de stergere + stratul
--           RESTRICTIVE): serviciul Storage verifica dreptul intr-o subtranzactie anulata si sterge apoi pe alta cale, deci un lacat sau o
--           verificare din politica NU ar acoperi stergerea efectiva; fara stergere din client, un fisier trimis nu poate disparea de sub mesaj.
--           Fisierele netrimise si cele ale mesajelor sterse raman in bucket, necitibile pentru altii (curatarea = calea server, decizie separata).
CREATE FUNCTION public.fn_chatdoc_permis(p_name text, p_owner_id text, p_op text, p_meta jsonb) RETURNS boolean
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
             AND (coalesce(public.fn_is_chat_member(v_chat, v_uid), false) OR coalesce(public.fn_is_app_owner(v_uid), false));
    END IF;
    RETURN p_owner_id IS NOT NULL AND p_owner_id = v_uid::text AND coalesce(public.fn_is_chat_member(v_chat, v_uid), false);
  END IF;
  RETURN false;
END $fn$;

CREATE POLICY chat_documente_obiecte_citire ON storage.objects FOR SELECT TO authenticated
  USING ((bucket_id = 'chat-documente'::text) AND public.fn_chatdoc_permis(name, owner_id, 'select', metadata));
CREATE POLICY chat_documente_obiecte_incarcare ON storage.objects FOR INSERT TO authenticated
  WITH CHECK ((bucket_id = 'chat-documente'::text) AND public.fn_chatdoc_permis(name, owner_id, 'insert', metadata));
-- RESTRICTIVE pentru clienti: peste ORICE politica permisiva (de azi sau viitoare), bucket-ul ramane pe regula de mai sus
CREATE POLICY chat_documente_r_citire ON storage.objects AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING ((bucket_id IS DISTINCT FROM 'chat-documente'::text) OR public.fn_chatdoc_permis(name, owner_id, 'select', metadata));
CREATE POLICY chat_documente_r_incarcare ON storage.objects AS RESTRICTIVE FOR INSERT TO anon, authenticated
  WITH CHECK ((bucket_id IS DISTINCT FROM 'chat-documente'::text) OR public.fn_chatdoc_permis(name, owner_id, 'insert', metadata));
CREATE POLICY chat_documente_r_modificare ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon, authenticated
  USING (bucket_id IS DISTINCT FROM 'chat-documente'::text) WITH CHECK (bucket_id IS DISTINCT FROM 'chat-documente'::text);
CREATE POLICY chat_documente_r_stergere ON storage.objects AS RESTRICTIVE FOR DELETE TO anon, authenticated
  USING (bucket_id IS DISTINCT FROM 'chat-documente'::text);

-- bucket-ul: privat, 25 MiB, tipurile = exact lista pozitiva (aceeasi functie, verificata in POST)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('chat-documente', 'chat-documente', false, 26214400,
        ARRAY['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-powerpoint',
              'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.oasis.opendocument.text',
              'application/vnd.oasis.opendocument.spreadsheet', 'text/csv', 'text/plain', 'application/acad', 'application/dxf', 'application/zip']::text[]);

-- --- 4. Trimiterea unui document: mesajul + documentul intr-o singura tranzactie ------------------------------------------------------------
-- Contract: fn_chatdoc_trimite(p_chat_id, p_cale, p_nume, p_client_id, p_reply_to_id) -> id-ul mesajului.
-- Erori: 42501 = fara JWT / nu esti membru ACTUAL / fisierul nu e al tau; PT400 = date invalide (cale, nume, tip, marime); PT409 = fisierul nu
--   e (inca) in bucket; 23505 = cheia client_id folosita pentru alt continut SAU fisierul e deja documentul altui mesaj; 23503 = citatul nu e
--   in acelasi chat. Nimic scris la orice eroare.
CREATE FUNCTION public.fn_chatdoc_trimite(p_chat_id bigint, p_cale text, p_nume text, p_client_id uuid, p_reply_to_id bigint DEFAULT NULL)
RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid(); v_ext text; v_nume text; v_owner text; v_meta jsonb; v_marime bigint; v_mesaj bigint; v_vechi record; v_cerere text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'CHAT_ACCES_REFUZAT' USING ERRCODE = '42501';
  END IF;
  IF p_chat_id IS NULL OR p_chat_id <= 0 OR p_client_id IS NULL OR p_cale IS NULL THEN
    RAISE EXCEPTION 'CHAT_DOC_INVALID' USING ERRCODE = 'PT400';
  END IF;
  -- calea: exact "<chat_id>/<uuid>.<ext>" (verificata inaintea lacatului: nimeni nu blocheaza cai in afara formei)
  IF p_cale !~ ('^' || p_chat_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.][a-z0-9]{1,10}$') THEN
    RAISE EXCEPTION 'CHAT_DOC_CALE_INVALIDA' USING ERRCODE = 'PT400';
  END IF;
  -- L01 / L06: lacatul pe cale INAINTEA oricarei citiri: doua trimiteri ale aceluiasi fisier se serializeaza (a doua vede mesajul primei:
  --   aceeasi cerere = acelasi id, alta = 23505); fiecare citire de dupa el are instantaneu nou (functie VOLATILE, READ COMMITTED)
  PERFORM pg_advisory_xact_lock(hashtext('chat-documente'), hashtext(p_cale));
  -- L04: amprenta cererii canonice (chat, cale, numele curatat, citatul cerut), pastrata pe randul documentului: aceeasi cheie (expeditor,
  --   client_id) + aceeasi cerere = acelasi mesaj (si dupa stergerea citatului); aceeasi cheie cu alta cerere = 23505 (nu alt mesaj)
  v_cerere := md5(p_chat_id::text || '|' || p_cale || '|' || public.fn_chatdoc_nume_curat(p_nume) || '|' || coalesce(p_reply_to_id::text, ''));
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
  IF public.fn_chatdoc_mime(v_ext) IS NULL THEN
    RAISE EXCEPTION 'CHAT_DOC_TIP_NEPERMIS' USING ERRCODE = 'PT400';
  END IF;
  -- numele: curatat de server (nu se ia din client asa cum e), 1..200 caractere, aceeasi extensie ca fisierul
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
  -- L02 / L06: mesajul, apoi documentul (aceeasi tranzactie; unicitatile prind doua trimiteri simultane: a doua = 23505, nimic scris)
  INSERT INTO public.chat_messages (chat_id, sender_id, content, client_id, reply_to_id)
  VALUES (p_chat_id, v_uid, chr(128206) || ' ' || v_nume, p_client_id, p_reply_to_id)
  RETURNING id INTO v_mesaj;
  -- amprenta obiectului (metadatele Storage citite sub lacat): citirea cere aceleasi metadate (vezi fn_chatdoc_permis)
  INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5)
  VALUES (p_chat_id, v_mesaj, p_cale, v_nume, v_ext, public.fn_chatdoc_mime(v_ext), v_marime, v_cerere, md5(v_meta::text));
  RETURN v_mesaj;
END $fn$;

-- --- 5. Drepturile functiilor (Supabase da implicit EXECUTE la anon / authenticated / service_role: se retrag explicit) -----------------------
REVOKE ALL ON FUNCTION public.fn_chatdoc_mime(text), public.fn_chatdoc_nume_curat(text), public.fn_chatdoc_permis(text, text, text, jsonb),
  public.fn_chatdoc_trimite(bigint, text, text, uuid, bigint)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_chatdoc_trimite(bigint, text, text, uuid, bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_chatdoc_permis(text, text, text, jsonb) TO anon, authenticated;

-- --- 6. Postconditii + amprenta pentru revenire + stampilele Izometrie --------------------------------------------------------------------
DO $post$
DECLARE s text; v_acl text[];
BEGIN
  -- tabelul: RLS activ, drepturi exacte (tabel, coloane, secventa), politica unica
  IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.chat_documente'::regclass)
     OR (SELECT string_agg(x.s, ',' ORDER BY x.s) FROM (SELECT pg_get_userbyid(a.grantee) || ':' || a.privilege_type AS s
           FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE c.oid = 'public.chat_documente'::regclass AND a.grantee <> c.relowner) x)
        IS DISTINCT FROM 'authenticated:SELECT,service_role:SELECT'
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.chat_documente'::regclass AND a.attacl IS NOT NULL)
     OR EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE c.oid = 'public.chat_documente_id_seq'::regclass AND a.grantee <> c.relowner)
     OR (SELECT string_agg(po.polname || ':' || po.polcmd::text, ',' ORDER BY po.polname) FROM pg_policy po WHERE po.polrelid = 'public.chat_documente'::regclass)
        IS DISTINCT FROM 'chat_documente_citire:r' THEN
    RAISE EXCEPTION '20270314a post: drepturile / politicile chat_documente nu sunt cele declarate';
  END IF;
  -- politicile Storage: exact cele 6 (nicio stergere permisiva), cu rolurile declarate
  IF (SELECT string_agg(po.polname || ':' || po.polcmd::text || ':' || po.polpermissive::text || ':'
             || (SELECT string_agg(pg_get_userbyid(r), '+' ORDER BY pg_get_userbyid(r)) FROM unnest(po.polroles) r), ',' ORDER BY po.polname)
        FROM pg_policy po WHERE po.polrelid = 'storage.objects'::regclass AND left(po.polname, 14) = 'chat_documente')
     IS DISTINCT FROM 'chat_documente_obiecte_citire:r:true:authenticated,chat_documente_obiecte_incarcare:a:true:authenticated,chat_documente_r_citire:r:false:anon+authenticated,chat_documente_r_incarcare:a:false:anon+authenticated,chat_documente_r_modificare:w:false:anon+authenticated,chat_documente_r_stergere:d:false:anon+authenticated' THEN
    RAISE EXCEPTION '20270314a post: politicile Storage chat_documente* nu sunt cele declarate';
  END IF;
  -- bucket-ul: privat, 25 MiB, tipurile = EXACT imaginea listei pozitive prin fn_chatdoc_mime (L19)
  IF (SELECT b.public IS FALSE AND b.file_size_limit = 26214400
             AND (SELECT array_agg(t ORDER BY t) FROM unnest(b.allowed_mime_types) t)
               = (SELECT array_agg(public.fn_chatdoc_mime(e) ORDER BY public.fn_chatdoc_mime(e))
                    FROM unnest(ARRAY['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'csv', 'txt', 'dwg', 'dxf', 'zip']) e)
             AND cardinality(b.allowed_mime_types) = 14
        FROM storage.buckets b WHERE b.id = 'chat-documente') IS NOT TRUE THEN
    RAISE EXCEPTION '20270314a post: bucket-ul chat-documente nu e cel declarat';
  END IF;
  -- functiile: proprietar postgres + EXECUTE exact
  FOR s IN SELECT unnest(ARRAY['public.fn_chatdoc_mime(text)', 'public.fn_chatdoc_nume_curat(text)', 'public.fn_chatdoc_permis(text, text, text, jsonb)',
                               'public.fn_chatdoc_trimite(bigint, text, text, uuid, bigint)']) LOOP
    SELECT array_agg(q.x ORDER BY q.x COLLATE "C") INTO v_acl FROM (
      SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
        FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       WHERE p.oid = to_regprocedure(s)) q;
    IF (SELECT pg_get_userbyid(p.proowner) FROM pg_proc p WHERE p.oid = to_regprocedure(s)) IS DISTINCT FROM 'postgres'
       OR v_acl IS DISTINCT FROM (CASE
            WHEN s = 'public.fn_chatdoc_trimite(bigint, text, text, uuid, bigint)' THEN ARRAY['authenticated|EXECUTE', 'postgres|EXECUTE']
            WHEN s = 'public.fn_chatdoc_permis(text, text, text, jsonb)' THEN ARRAY['anon|EXECUTE', 'authenticated|EXECUTE', 'postgres|EXECUTE']
            ELSE ARRAY['postgres|EXECUTE'] END)::text[] THEN
      RAISE EXCEPTION '20270314a post: proprietarul / drepturile lui % nu sunt cele declarate (%)', s, v_acl;
    END IF;
  END LOOP;
  -- nimic in afara perimetrului: functiile fn_chatdoc_* = exact cele 4; nimic nou cu prefixul fn_chat_ (amprenta 20270312a ramane a ei)
  IF (SELECT string_agg(p.oid::regprocedure::text, ',' ORDER BY p.oid::regprocedure::text COLLATE "C") FROM pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 11) = 'fn_chatdoc_')
     IS DISTINCT FROM 'fn_chatdoc_mime(text),fn_chatdoc_nume_curat(text),fn_chatdoc_permis(text,text,text,jsonb),fn_chatdoc_trimite(bigint,text,text,uuid,bigint)' THEN
    RAISE EXCEPTION '20270314a post: functiile fn_chatdoc_* nu sunt cele declarate';
  END IF;
  -- amprenta pentru revenire (inainte / dupa), in comentariul tabelului
  EXECUTE format('COMMENT ON TABLE public.chat_documente IS %L',
    'chat_documente_20270314a amprenta_inainte=' || current_setting('gazpet.chatdoc_inainte', true) || ' amprenta_dupa=' || pg_temp.chatdoc_amprenta());
  PERFORM set_config('gazpet.chatdoc_inainte', '', true);
  -- stampilele Izometrie CALCULATE (docs/izometrie/PORTI_REGULA.md), apoi POST
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270314a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
END $post$;
DROP FUNCTION pg_temp.chatdoc_amprenta();
