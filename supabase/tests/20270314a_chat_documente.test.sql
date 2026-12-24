-- Proba migrarii 20270314a (Chat Web Gazpet, documente la agrafa): ca rolurile reale (authenticated cu JWT - sub in request.jwt.claim.sub SI in
--   claims -, anon, service_role, postgres), pe o baza cu 20270312a si 20270314a APLICATE: clona (PostgreSQL 17) sau proba locala PGlite
--   (supabase/tests/pglite/20270314a_chat_documente_local.mjs).
-- DOAR PE CLONA / LOCAL. O singura tranzactie terminata cu ROLLBACK: niciun rand nu ramane. Date SINTETICE: conturi noi (id-uri c314a000-*,
--   e-mailuri @example.invalid), chat-uri noi (TEST-CHAT-314A-*), fisiere si mesaje in ele; filtrele citesc doar id-urile sintetice.
-- Storage: randurile din storage.objects se scriu ca rolul clientului (asa cum le scrie serviciul Storage, cu politicile aplicate); stergerea
--   directa e permisa in tranzactie cu marcajul Storage (storage.allow_delete_query), ca sa se vada politicile, nu garda serviciului.
-- Fara meta-comenzi psql (acelasi fisier ruleaza si in proba locala). Rulare pe clona, ca postgres:
--   psql -X -v ON_ERROR_STOP=1 -c "SET clona.da = 'da'" -f supabase/tests/20270314a_chat_documente.test.sql
--   Rezultatul = linii NOTICE "OK  ..." / "NU  ..." si ultima "TEST 20270314a: verificari=<n> esec=<m>"; cu esec > 0 fisierul se opreste cu eroare.
-- Asteptarile sunt scrise de mana, din contract (docs/chat/CHAT_WEB.md, sectiunea Documente), nu din cod (L25):
--   L  lista pozitiva (14 tipuri; html, svg, js, exe, macro-uri, poze = nepermise), bucket-ul (privat, 25 MiB, exact tipurile listei);
--   I  incarcarea: membru actual, calea exacta "<chat>/<uuid>.<ext>"; nemembru / anon / alta forma / alt chat = 42501;
--   T  fn_chatdoc_trimite: anon / fara JWT / service_role / nemembru / fisierul altuia = 42501; cale / tip / nume / marime / tip din metadate
--      gresite = PT400; fisier lipsa = PT409; numele curatat (cai, bidi, spatii), diacritice pastrate; cheia refolosita = acelasi mesaj (acelasi
--      document) sau 23505 (alt document); fisierul altui mesaj = 23505; citat din alt chat = 23503; nimic scris la refuz;
--   V  citirea randurilor si a fisierelor: membrii actuali + owner-ul; nemembru / anon nu; fisier netrimis doar cel care l-a incarcat;
--   W  clientii nu scriu chat_documente; CHECK-urile tabelului si un singur document pe mesaj;
--   D  mesaj sters logic / definitiv / membru scos = fisierul nu se mai citeste; niciun client nu sterge fisiere (nici autorul, nici netrimise);
--   S  fara modificare / mutare; o politica permisiva larga NU deschide bucket-ul; alt bucket neatins; stergerea unui chat merge.
BEGIN ISOLATION LEVEL READ COMMITTED;
SELECT set_config('t.n', '0', true), set_config('t.esec', '0', true), set_config('storage.allow_delete_query', 'true', true);
DO $garda$
BEGIN
  IF current_setting('clona.da', true) IS DISTINCT FROM 'da' THEN
    RAISE EXCEPTION 'TEST 20270314a: doar pe clona / local (SET clona.da = da inainte); nimic schimbat';
  END IF;
  IF current_user IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION 'TEST 20270314a: ruleaza ca postgres'; END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION 'TEST 20270314a: cere PostgreSQL 17 (ca productia)'; END IF;
  IF to_regprocedure('public.fn_chatdoc_trimite(bigint,text,text,uuid,bigint)') IS NULL OR to_regclass('public.chat_documente') IS NULL THEN
    RAISE EXCEPTION 'TEST 20270314a: 20270314a nu e aplicata';
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id::text LIKE 'c314a000-%') OR EXISTS (SELECT 1 FROM public.profiles WHERE id::text LIKE 'c314a000-%')
     OR EXISTS (SELECT 1 FROM public.internal_chats WHERE name LIKE 'TEST-CHAT-314A-%') OR EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'test-314a-alt')
     OR EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'storage.objects'::regclass AND polname LIKE 'test_314a%') THEN
    RAISE EXCEPTION 'TEST 20270314a: datele sintetice exista deja (alta rulare neterminata?)';
  END IF;
END $garda$;

-- --- unelte (pg_temp; EXECUTE pentru rolurile probate) ------------------------------------------------------------------------------------
CREATE FUNCTION pg_temp.ca(p_uid uuid, p_rol text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_rol = 'postgres' THEN
    EXECUTE 'RESET ROLE'; PERFORM set_config('request.jwt.claims', '', true); PERFORM set_config('request.jwt.claim.sub', '', true); RETURN;
  END IF;
  PERFORM set_config('request.jwt.claims', (CASE WHEN p_uid IS NULL THEN jsonb_build_object('role', p_rol) ELSE jsonb_build_object('sub', p_uid, 'role', p_rol) END)::text, true);
  PERFORM set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
  EXECUTE format('SET LOCAL ROLE %I', p_rol);
END $f$;
CREATE FUNCTION pg_temp.st(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN EXECUTE p_sql; RETURN '00000'; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $f$;
CREATE FUNCTION pg_temp.v(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE r text; BEGIN EXECUTE p_sql INTO r; RETURN r; EXCEPTION WHEN OTHERS THEN RETURN 'EROARE ' || SQLSTATE; END $f$;
CREATE FUNCTION pg_temp.nr(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE n integer; BEGIN EXECUTE p_sql; GET DIAGNOSTICS n = ROW_COUNT; RETURN n::text; EXCEPTION WHEN OTHERS THEN RETURN 'EROARE ' || SQLSTATE; END $f$;
CREATE FUNCTION pg_temp.ok(p_cond boolean, p_msg text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('t.n', (current_setting('t.n')::int + 1)::text, true);
  IF p_cond IS TRUE THEN RAISE NOTICE 'OK  %', p_msg;
  ELSE PERFORM set_config('t.esec', (current_setting('t.esec')::int + 1)::text, true); RAISE NOTICE 'NU  %', p_msg; END IF;
END $f$;
CREATE FUNCTION pg_temp.egal(p_x text, p_y text, p_msg text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN PERFORM pg_temp.ok(p_x IS NOT DISTINCT FROM p_y, p_msg || ' -> ' || coalesce(p_x, 'NULL') || CASE WHEN p_x IS DISTINCT FROM p_y THEN ' (astepta ' || coalesce(p_y, 'NULL') || ')' ELSE '' END); END $f$;
CREATE FUNCTION pg_temp.g(p_k text) RETURNS text LANGUAGE sql AS $f$ SELECT current_setting('t.' || p_k) $f$;
CREATE FUNCTION pg_temp.tine(p_k text, p_v text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  IF p_v IS NULL OR p_v LIKE 'EROARE%' THEN RAISE EXCEPTION 'TEST 20270314a: pasul de pregatire % a esuat: %', p_k, coalesce(p_v, 'NULL'); END IF;
  PERFORM set_config('t.' || p_k, p_v, true); RETURN p_v;
END $f$;
-- calea unui fisier: "<chat>/e314a000-0000-4000-8000-<n>.<ext>"
CREATE FUNCTION pg_temp.ob(p_chat text, p_n integer, p_ext text) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.g(p_chat) || '/e314a000-0000-4000-8000-' || lpad(p_n::text, 12, '0') || '.' || p_ext
$f$;
-- incarcarea unui fisier ca rolul curent (forma randului scris de serviciul Storage)
CREATE FUNCTION pg_temp.urca(p_cale text, p_owner text, p_meta jsonb) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.st(format('INSERT INTO storage.objects (bucket_id, name, owner_id, metadata) VALUES (%L, %L, %L, %L)', 'chat-documente', p_cale, p_owner, p_meta))
$f$;
CREATE FUNCTION pg_temp.meta(p_size bigint, p_mime text) RETURNS jsonb LANGUAGE sql AS $f$ SELECT jsonb_build_object('size', p_size, 'mimetype', p_mime) $f$;
-- fn_chatdoc_trimite ca rolul curent: id-ul mesajului sau 'EROARE <sqlstate>'
CREATE FUNCTION pg_temp.trimite(p_chat text, p_cale text, p_nume text, p_cid text, p_reply text DEFAULT NULL) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.v(format('SELECT public.fn_chatdoc_trimite(%s, %L, %L, %L::uuid, %s)::text', pg_temp.g(p_chat), p_cale, p_nume, p_cid, coalesce(p_reply, 'NULL')))
$f$;
-- cate fisiere cu numele dat vede rolul curent in bucket
CREATE FUNCTION pg_temp.vede(p_cale text) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.v(format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = %L AND name = %L', 'chat-documente', p_cale))
$f$;
CREATE FUNCTION pg_temp.sterge(p_cale text) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.nr(format('DELETE FROM storage.objects WHERE bucket_id = %L AND name = %L', 'chat-documente', p_cale))
$f$;
GRANT EXECUTE ON FUNCTION pg_temp.ca(uuid, text), pg_temp.st(text), pg_temp.v(text), pg_temp.nr(text), pg_temp.ok(boolean, text),
  pg_temp.egal(text, text, text), pg_temp.g(text), pg_temp.tine(text, text), pg_temp.ob(text, integer, text), pg_temp.urca(text, text, jsonb),
  pg_temp.meta(bigint, text), pg_temp.trimite(text, text, text, text, text), pg_temp.vede(text), pg_temp.sterge(text) TO authenticated, anon, service_role;

-- --- conturi si chat-uri sintetice --------------------------------------------------------------------------------------------------------
-- OW owner ERP (nu e membru), A admin X (membru Y), B membru X, N nemembru X (admin Y, Z)
INSERT INTO auth.users (id, email) VALUES
  ('c314a000-0000-4000-8000-000000000001', 'c314a-ow@example.invalid'), ('c314a000-0000-4000-8000-000000000002', 'c314a-a@example.invalid'),
  ('c314a000-0000-4000-8000-000000000003', 'c314a-b@example.invalid'), ('c314a000-0000-4000-8000-000000000004', 'c314a-n@example.invalid');
INSERT INTO public.profiles (id, email, name, role, is_owner)
  SELECT u.id, u.email, 'TEST 314A ' || right(u.id::text, 1), 'manager_santier', u.id = 'c314a000-0000-4000-8000-000000000001'
    FROM auth.users u WHERE u.id::text LIKE 'c314a000-%'
  ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name, role = EXCLUDED.role, is_owner = EXCLUDED.is_owner;
INSERT INTO public.internal_chats (name, description, chat_type, is_general, created_by) VALUES
  ('TEST-CHAT-314A-X', 'proba 314a', 'group', false, 'c314a000-0000-4000-8000-000000000002'),
  ('TEST-CHAT-314A-Y', 'proba 314a', 'group', false, 'c314a000-0000-4000-8000-000000000004'),
  ('TEST-CHAT-314A-Z', 'proba 314a', 'group', false, 'c314a000-0000-4000-8000-000000000004');
SELECT pg_temp.tine('cx', (SELECT id::text FROM public.internal_chats WHERE name = 'TEST-CHAT-314A-X')),
       pg_temp.tine('cy', (SELECT id::text FROM public.internal_chats WHERE name = 'TEST-CHAT-314A-Y')),
       pg_temp.tine('cz', (SELECT id::text FROM public.internal_chats WHERE name = 'TEST-CHAT-314A-Z'));
INSERT INTO public.chat_members (chat_id, user_id, member_role) VALUES
  (pg_temp.g('cx')::bigint, 'c314a000-0000-4000-8000-000000000002', 'admin'), (pg_temp.g('cx')::bigint, 'c314a000-0000-4000-8000-000000000003', 'member'),
  (pg_temp.g('cy')::bigint, 'c314a000-0000-4000-8000-000000000004', 'admin'), (pg_temp.g('cy')::bigint, 'c314a000-0000-4000-8000-000000000002', 'member'),
  (pg_temp.g('cz')::bigint, 'c314a000-0000-4000-8000-000000000004', 'admin');
INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (pg_temp.g('cy')::bigint, 'c314a000-0000-4000-8000-000000000004', 'mesaj in Y');
SELECT pg_temp.tine('my', (SELECT max(id)::text FROM public.chat_messages WHERE chat_id = pg_temp.g('cy')::bigint));
SELECT pg_temp.tine('mime_pdf', 'application/pdf'), pg_temp.tine('mime_xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

-- ================================================================ L: lista pozitiva, bucket-ul ===================================================
SELECT pg_temp.egal((SELECT string_agg(e || '=' || public.fn_chatdoc_mime(e), ' ' ORDER BY e COLLATE "C") FROM unnest(ARRAY['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt',
  'pptx', 'odt', 'ods', 'csv', 'txt', 'dwg', 'dxf', 'zip']) e),
  'csv=text/csv doc=application/msword docx=application/vnd.openxmlformats-officedocument.wordprocessingml.document dwg=application/acad dxf=application/dxf ods=application/vnd.oasis.opendocument.spreadsheet odt=application/vnd.oasis.opendocument.text pdf=application/pdf ppt=application/vnd.ms-powerpoint pptx=application/vnd.openxmlformats-officedocument.presentationml.presentation txt=text/plain xls=application/vnd.ms-excel xlsx=application/vnd.openxmlformats-officedocument.spreadsheetml.sheet zip=application/zip',
  'L cele 14 tipuri permise');
SELECT pg_temp.egal((SELECT count(*)::text FROM unnest(ARRAY['html', 'htm', 'svg', 'js', 'mjs', 'exe', 'bat', 'docm', 'xlsm', 'pptm', 'jpg', 'png', 'PDF', '', 'pdf ', 'rar']) e
  WHERE public.fn_chatdoc_mime(e) IS NULL), '16', 'L html / svg / js / exe / macro-uri / poze / majuscule / gol = nepermise');
SELECT pg_temp.egal((SELECT b.public::text || ' ' || b.file_size_limit::text || ' ' || cardinality(b.allowed_mime_types)::text FROM storage.buckets b WHERE b.id = 'chat-documente'),
  'false 26214400 14', 'L bucket-ul: privat, 25 MiB, 14 tipuri');
SELECT pg_temp.egal((SELECT count(*)::text FROM storage.buckets b, unnest(b.allowed_mime_types) t WHERE b.id = 'chat-documente'
  AND (t LIKE '%html%' OR t LIKE '%svg%' OR t LIKE '%javascript%' OR t LIKE '%macroEnabled%' OR t LIKE 'image/%' OR t = 'application/octet-stream')), '0',
  'L bucket-ul nu accepta html / svg / js / macro-uri / poze / octet-stream');

-- ================================================================ I: incarcarea ==================================================================
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.ob('cx', 1, 'pdf'), 'c314a000-0000-4000-8000-000000000002', pg_temp.meta(1234, pg_temp.g('mime_pdf'))), '00000', 'I A (membru) incarca un pdf in X');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.ob('cx', 2, 'xlsx'), 'c314a000-0000-4000-8000-000000000002', pg_temp.meta(2048, pg_temp.g('mime_xlsx'))), '00000', 'I A incarca un xlsx in X');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.ob('cx', 3, 'pdf'), 'c314a000-0000-4000-8000-000000000002', pg_temp.meta(26214401, pg_temp.g('mime_pdf'))), '00000', 'I A incarca (randul) unui fisier de 25 MiB + 1');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.ob('cx', 4, 'pdf'), 'c314a000-0000-4000-8000-000000000002', pg_temp.meta(100, 'text/html')), '00000', 'I A incarca un .pdf cu tipul text/html');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.ob('cx', 5, 'pdf'), 'c314a000-0000-4000-8000-000000000002', pg_temp.meta(100, pg_temp.g('mime_pdf'))), '00000', 'I A incarca al doilea pdf');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.ob('cx', 6, 'dwg'), 'c314a000-0000-4000-8000-000000000002', pg_temp.meta(100, 'application/acad')), '00000', 'I A incarca un dwg');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.ob('cx', 7, 'zip'), 'c314a000-0000-4000-8000-000000000002', pg_temp.meta(100, 'application/zip')), '00000', 'I A incarca un zip');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.ob('cx', 10, 'pdf'), 'c314a000-0000-4000-8000-000000000002', '{"mimetype": "application/pdf"}'), '00000', 'I A incarca un pdf fara marime in metadate');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.g('cx') || '/raport.pdf', 'c314a000-0000-4000-8000-000000000002', pg_temp.meta(1, pg_temp.g('mime_pdf'))), '42501', 'I nume care nu e uuid = refuz');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.ob('cx', 8, 'html'), 'c314a000-0000-4000-8000-000000000002', pg_temp.meta(1, 'text/html')), '42501', 'I .html = refuz');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.ob('cx', 8, 'docm'), 'c314a000-0000-4000-8000-000000000002', pg_temp.meta(1, 'application/msword')), '42501', 'I .docm (macro) = refuz');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.ob('cx', 8, 'PDF'), 'c314a000-0000-4000-8000-000000000002', pg_temp.meta(1, pg_temp.g('mime_pdf'))), '42501', 'I extensia cu majuscule = refuz');
SELECT pg_temp.egal(pg_temp.urca(upper(pg_temp.ob('cx', 8, 'pdf')), 'c314a000-0000-4000-8000-000000000002', pg_temp.meta(1, pg_temp.g('mime_pdf'))), '42501', 'I uuid cu majuscule = refuz');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.g('cx') || '/sub/e314a000-0000-4000-8000-000000000008.pdf', 'c314a000-0000-4000-8000-000000000002', pg_temp.meta(1, pg_temp.g('mime_pdf'))), '42501', 'I subdosar = refuz');
SELECT pg_temp.egal(pg_temp.urca('0' || pg_temp.ob('cx', 8, 'pdf'), 'c314a000-0000-4000-8000-000000000002', pg_temp.meta(1, pg_temp.g('mime_pdf'))), '42501', 'I chat cu 0 in fata = refuz');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.ob('cz', 8, 'pdf'), 'c314a000-0000-4000-8000-000000000002', pg_temp.meta(1, pg_temp.g('mime_pdf'))), '42501', 'I in chat-ul altora (Z) = refuz');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.ob('cx', 11, 'pdf'), 'c314a000-0000-4000-8000-000000000003', pg_temp.meta(100, pg_temp.g('mime_pdf'))), '00000', 'I B (membru) incarca un pdf (ramane netrimis)');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000004', 'authenticated');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.ob('cx', 9, 'pdf'), 'c314a000-0000-4000-8000-000000000004', pg_temp.meta(1, pg_temp.g('mime_pdf'))), '42501', 'I nemembrul nu incarca in X');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.ob('cx', 9, 'pdf'), NULL, pg_temp.meta(1, pg_temp.g('mime_pdf'))), '42501', 'I anon nu incarca');
-- inainte de trimitere: fisierul il vede doar cel care l-a incarcat
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 1, 'pdf')), '1', 'V netrimis: A (cel care l-a incarcat) il vede');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 1, 'pdf')), '0', 'V netrimis: B (membru) nu il vede inca');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000001', 'authenticated');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 1, 'pdf')), '0', 'V netrimis: owner-ul nu il vede inca');

-- ================================================================ T: fn_chatdoc_trimite ==========================================================
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 1, 'pdf'), 'a.pdf', 'f314a000-0000-4000-8000-000000000001'), 'EROARE 42501', 'T anon');
SELECT pg_temp.ca(NULL, 'authenticated');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 1, 'pdf'), 'a.pdf', 'f314a000-0000-4000-8000-000000000001'), 'EROARE 42501', 'T authenticated fara JWT');
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 1, 'pdf'), 'a.pdf', 'f314a000-0000-4000-8000-000000000001'), 'EROARE 42501', 'T service_role fara EXECUTE');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000004', 'authenticated');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 1, 'pdf'), 'a.pdf', 'f314a000-0000-4000-8000-000000000001'), 'EROARE 42501', 'T nemembrul nu trimite in X');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 1, 'pdf'), 'a.pdf', 'f314a000-0000-4000-8000-000000000003'), 'EROARE 42501', 'T B nu trimite fisierul incarcat de A');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.trimite('cz', pg_temp.ob('cz', 1, 'pdf'), 'a.pdf', 'f314a000-0000-4000-8000-000000000002'), 'EROARE 42501', 'T A nu trimite in Z (nu e membru)');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cy', 1, 'pdf'), 'a.pdf', 'f314a000-0000-4000-8000-000000000002'), 'EROARE PT400', 'T calea altui chat = PT400');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.g('cx') || '/raport.pdf', 'a.pdf', 'f314a000-0000-4000-8000-000000000002'), 'EROARE PT400', 'T calea fara uuid = PT400');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 8, 'exe'), 'a.exe', 'f314a000-0000-4000-8000-000000000002'), 'EROARE PT400', 'T .exe = PT400');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 99, 'pdf'), 'a.pdf', 'f314a000-0000-4000-8000-000000000002'), 'EROARE PT409', 'T fisierul nu e incarcat = PT409');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 1, 'pdf'), 'poza.jpg', 'f314a000-0000-4000-8000-000000000002'), 'EROARE PT400', 'T numele cu alta extensie = PT400');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 1, 'pdf'), '   ', 'f314a000-0000-4000-8000-000000000002'), 'EROARE PT400', 'T numele gol = PT400');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 1, 'pdf'), NULL, 'f314a000-0000-4000-8000-000000000002'), 'EROARE PT400', 'T numele NULL = PT400');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 1, 'pdf'), repeat('a', 197) || '.pdf', 'f314a000-0000-4000-8000-000000000002'), 'EROARE PT400', 'T numele de 201 caractere = PT400');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 3, 'pdf'), 'mare.pdf', 'f314a000-0000-4000-8000-000000000002'), 'EROARE PT400', 'T 25 MiB + 1 (din metadate) = PT400');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 4, 'pdf'), 'html.pdf', 'f314a000-0000-4000-8000-000000000002'), 'EROARE PT400', 'T tipul din metadate (text/html) = PT400');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 10, 'pdf'), 'fara.pdf', 'f314a000-0000-4000-8000-000000000002'), 'EROARE PT400', 'T fara marime in metadate = PT400');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_messages WHERE client_id = 'f314a000-0000-4000-8000-000000000002'::uuid)
  || '/' || (SELECT count(*)::text FROM public.chat_documente WHERE chat_id = pg_temp.g('cx')::bigint), '0/0', 'T refuzurile n-au scris nimic');
-- trimiterea buna: numele cu cale Windows, spatii dublate, caracter bidi (RLO) inainte de extensie
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.tine('m1', pg_temp.trimite('cx', pg_temp.ob('cx', 1, 'pdf'), 'C:' || chr(92) || 'Users' || chr(92) || 'x' || chr(92) || 'Raport  final' || chr(8238) || '.pdf',
  'f314a000-0000-4000-8000-000000000011'));
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT m.chat_id::text || '|' || m.sender_id::text || '|' || m.content || '|' || m.client_id::text || '|' || coalesce(m.reply_to_id::text, '-') || '|' || m.deleted::text
  FROM public.chat_messages m WHERE m.id = pg_temp.g('m1')::bigint),
  pg_temp.g('cx') || '|c314a000-0000-4000-8000-000000000002|' || chr(128206) || ' Raport final.pdf|f314a000-0000-4000-8000-000000000011|-|false', 'T mesajul: chat, autor, text "<agrafa> nume", cheie');
SELECT pg_temp.egal((SELECT d.chat_id::text || '|' || d.cale || '|' || d.nume || '|' || d.extensie || '|' || d.mime || '|' || d.marime::text
  FROM public.chat_documente d WHERE d.mesaj_id = pg_temp.g('m1')::bigint),
  pg_temp.g('cx') || '|' || pg_temp.ob('cx', 1, 'pdf') || '|Raport final.pdf|pdf|application/pdf|1234', 'T documentul: nume curatat, tip si marime din Storage');
-- cheia refolosita (L04: aceeasi cheie + aceeasi cerere canonica = acelasi mesaj; orice camp semantic diferit = 23505)
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 1, 'pdf'), 'C:' || chr(92) || 'Users' || chr(92) || 'x' || chr(92) || 'Raport  final' || chr(8238) || '.pdf',
  'f314a000-0000-4000-8000-000000000011'), pg_temp.g('m1'), 'T reluarea identica = acelasi mesaj');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 1, 'pdf'), 'Raport final.pdf', 'f314a000-0000-4000-8000-000000000011'), pg_temp.g('m1'),
  'T reluarea cu acelasi nume dupa curatare = acelasi mesaj');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 1, 'pdf'), 'alt nume.pdf', 'f314a000-0000-4000-8000-000000000011'), 'EROARE 23505', 'T aceeasi cheie, alt nume = 23505');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 1, 'pdf'), 'Raport final.pdf', 'f314a000-0000-4000-8000-000000000011', pg_temp.g('my')), 'EROARE 23505',
  'T aceeasi cheie, alt citat = 23505');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 5, 'pdf'), 'b.pdf', 'f314a000-0000-4000-8000-000000000011'), 'EROARE 23505', 'T aceeasi cheie, alt document = 23505');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 1, 'pdf'), 'a.pdf', 'f314a000-0000-4000-8000-000000000012'), 'EROARE 23505', 'T alt mesaj cu fisierul deja trimis = 23505');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 5, 'pdf'), 'b.pdf', 'f314a000-0000-4000-8000-000000000013', pg_temp.g('my')), 'EROARE 23503', 'T citat din alt chat = 23503');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_messages WHERE sender_id = 'c314a000-0000-4000-8000-000000000002')
  || '/' || (SELECT count(*)::text FROM public.chat_documente WHERE chat_id = pg_temp.g('cx')::bigint), '1/1', 'T dupa refuzuri / repetare: un mesaj, un document');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.tine('m2', pg_temp.trimite('cx', pg_temp.ob('cx', 2, 'xlsx'), 'Situație lucrări – martie.xlsx', 'f314a000-0000-4000-8000-000000000021', pg_temp.g('m1')));
SELECT pg_temp.tine('m5', pg_temp.trimite('cx', pg_temp.ob('cx', 5, 'pdf'), repeat('a', 196) || '.pdf', 'f314a000-0000-4000-8000-000000000051'));
SELECT pg_temp.tine('m6', pg_temp.trimite('cx', pg_temp.ob('cx', 6, 'dwg'), 'Plan.DWG', 'f314a000-0000-4000-8000-000000000061'));
SELECT pg_temp.tine('m7', pg_temp.trimite('cx', pg_temp.ob('cx', 7, 'zip'), 'arhiva.zip', 'f314a000-0000-4000-8000-000000000071'));
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT d.nume || '|' || m.reply_to_id::text FROM public.chat_documente d JOIN public.chat_messages m ON m.id = d.mesaj_id WHERE d.mesaj_id = pg_temp.g('m2')::bigint),
  'Situație lucrări – martie.xlsx|' || pg_temp.g('m1'), 'T diacriticele raman; citatul din acelasi chat merge');
-- amprenta cererii, calculata independent: chat | cale | numele curatat | citatul cerut (pastrata pe document, nu citita din mesaj)
SELECT pg_temp.egal((SELECT d.cerere_md5 FROM public.chat_documente d WHERE d.mesaj_id = pg_temp.g('m2')::bigint),
  md5(pg_temp.g('cx') || '|' || pg_temp.ob('cx', 2, 'xlsx') || '|Situație lucrări – martie.xlsx|' || pg_temp.g('m1')), 'T amprenta cererii pe document');
SELECT pg_temp.egal((SELECT d.cerere_md5 FROM public.chat_documente d WHERE d.mesaj_id = pg_temp.g('m1')::bigint),
  md5(pg_temp.g('cx') || '|' || pg_temp.ob('cx', 1, 'pdf') || '|Raport final.pdf|'), 'T amprenta cererii fara citat');
-- amprenta obiectului = metadatele Storage de la incarcare (calculata independent, din ce a incarcat testul)
SELECT pg_temp.egal((SELECT d.obiect_md5 FROM public.chat_documente d WHERE d.mesaj_id = pg_temp.g('m1')::bigint),
  md5(pg_temp.meta(1234, 'application/pdf')::text), 'T amprenta obiectului pe document (metadatele de la incarcare)');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 2, 'xlsx'), 'Situație lucrări – martie.xlsx', 'f314a000-0000-4000-8000-000000000021', pg_temp.g('m1')), pg_temp.g('m2'),
  'T reluarea identica cu citat = acelasi mesaj');
SELECT pg_temp.egal(pg_temp.trimite('cx', pg_temp.ob('cx', 2, 'xlsx'), 'Situație lucrări – martie.xlsx', 'f314a000-0000-4000-8000-000000000021'), 'EROARE 23505',
  'T reluarea fara citatul cerut initial = 23505');
SELECT pg_temp.ca(NULL, 'postgres');
-- lacatul trimiterii (L01 / L06): luat pe calea exacta; tinut pana la
-- finalul tranzactiei testului. Concurenta reala (doua sesiuni) = scriptul de clona.
SELECT pg_temp.egal((SELECT count(*)::text FROM pg_locks l WHERE l.locktype = 'advisory' AND l.pid = pg_backend_pid() AND l.objsubid = 2
  AND l.classid::bigint = (hashtext('chat-documente')::bigint & 4294967295) AND l.objid::bigint = (hashtext(pg_temp.ob('cx', 2, 'xlsx'))::bigint & 4294967295)), '1',
  'T trimiterea ia lacatul caii');
SELECT pg_temp.egal((SELECT count(*)::text FROM pg_locks l WHERE l.locktype = 'advisory' AND l.pid = pg_backend_pid() AND l.objsubid = 2
  AND l.classid::bigint = (hashtext('chat-documente')::bigint & 4294967295) AND l.objid::bigint = (hashtext(pg_temp.ob('cx', 77, 'pdf'))::bigint & 4294967295)), '0',
  'T fara trimitere pe o cale = fara lacat (control)');
SELECT pg_temp.egal((SELECT string_agg(p.proname::text || ':' || p.provolatile::text, ',' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
  AND p.proname IN ('fn_chatdoc_permis', 'fn_chatdoc_trimite')), 'fn_chatdoc_permis:s,fn_chatdoc_trimite:v',
  'T trimiterea (cu lacat) e VOLATILE (instantaneu nou dupa asteptare); politica e STABLE, fara lacat');
SELECT pg_temp.egal((SELECT char_length(d.nume)::text || '|' || (SELECT d2.nume FROM public.chat_documente d2 WHERE d2.mesaj_id = pg_temp.g('m6')::bigint)
  FROM public.chat_documente d WHERE d.mesaj_id = pg_temp.g('m5')::bigint), '200|Plan.DWG', 'T 200 de caractere trec; extensia cu majuscule in nume e aceeasi');

-- ================================================================ V: citirea dupa trimitere ======================================================
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.chat_documente WHERE chat_id = %s', pg_temp.g('cx'))), '5', 'V B (membru) vede cele 5 documente');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 1, 'pdf')), '1', 'V B vede fisierul trimis');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000001', 'authenticated');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.chat_documente WHERE chat_id = %s', pg_temp.g('cx'))), '5', 'V owner-ul vede documentele (ca la poze)');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 1, 'pdf')), '1', 'V owner-ul vede fisierul');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000004', 'authenticated');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.chat_documente WHERE chat_id = %s', pg_temp.g('cx'))), '0', 'V nemembrul nu vede documentele');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 1, 'pdf')), '0', 'V nemembrul nu vede fisierul');
SELECT pg_temp.egal(pg_temp.v($$SELECT public.fn_chatdoc_permis('1/e314a000-0000-4000-8000-000000000001.pdf', NULL, 'select', NULL)::text$$), 'false', 'V nemembru: functia politicii = false');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.v($$SELECT count(*)::text FROM public.chat_documente$$), 'EROARE 42501', 'V anon nu citeste tabelul');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 1, 'pdf')), '0', 'V anon nu vede fisierul');
SELECT pg_temp.egal(pg_temp.v(format('SELECT public.fn_chatdoc_permis(%L, NULL, %L, NULL)::text', pg_temp.ob('cx', 1, 'pdf'), 'select')), 'false', 'V fara JWT: functia politicii = false');

-- obiectul inlocuit DUPA trimitere (ca o incarcare care scrie ca superuser, ex. un link semnat de incarcare cu suprascriere): alte metadate =
-- nimeni nu-l mai citeste (nici autorul, nici membrii, nici owner-ul); randul documentului ramane
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.nr(format($q$UPDATE storage.objects SET metadata = metadata || '{"lastModified": "2027-01-01T00:00:00.000Z"}'::jsonb WHERE bucket_id = %L AND name = %L$q$,
  'chat-documente', pg_temp.ob('cx', 5, 'pdf'))), '1', 'V (pregatire) obiectul documentului m5 e inlocuit pe server');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 5, 'pdf')), '0', 'V obiect inlocuit: B (membru) nu-l mai vede');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 2, 'xlsx')), '1', 'V obiect inlocuit: celelalte documente se vad (control)');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 5, 'pdf')), '0', 'V obiect inlocuit: nici autorul');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000001', 'authenticated');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 5, 'pdf')), '0', 'V obiect inlocuit: nici owner-ul');

-- ================================================================ W: fara scrieri ale clientilor; CHECK-urile ======================================
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5) VALUES (%s, NULL, %L, 'x.pdf', 'pdf', 'application/pdf', 1, md5('x'), md5('o'))$q$,
  pg_temp.g('cx'), pg_temp.ob('cx', 30, 'pdf'))), '42501', 'W clientul nu insereaza documente');
SELECT pg_temp.egal(pg_temp.nr(format($q$UPDATE public.chat_documente SET nume = 'schimbat.pdf' WHERE mesaj_id = %s$q$, pg_temp.g('m1'))), 'EROARE 42501', 'W clientul nu schimba documente');
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM public.chat_documente WHERE mesaj_id = %s', pg_temp.g('m1'))), 'EROARE 42501', 'W clientul nu sterge documente');
SELECT pg_temp.egal(pg_temp.v($$SELECT public.fn_chatdoc_mime('pdf')$$), 'EROARE 42501', 'W clientul nu cheama fn_chatdoc_mime');
SELECT pg_temp.egal(pg_temp.v($$SELECT public.fn_chatdoc_nume_curat('a.pdf')$$), 'EROARE 42501', 'W clientul nu cheama fn_chatdoc_nume_curat');
SELECT pg_temp.ca(NULL, 'postgres');
-- drepturile, fiecare verificat separat (o lista in has_table_privilege = oricare dintre ele)
SELECT pg_temp.egal((SELECT string_agg(r || ':' || p, ',' ORDER BY r, p) FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r,
  unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p WHERE has_table_privilege(r, 'public.chat_documente', p)),
  'authenticated:SELECT,service_role:SELECT', 'W drepturile pe chat_documente: doar citire (authenticated, service_role)');
SELECT pg_temp.egal((SELECT string_agg(r || ':' || p, ',' ORDER BY r, p) FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r,
  unnest(ARRAY['SELECT', 'UPDATE', 'USAGE']) p WHERE has_sequence_privilege(r, 'public.chat_documente_id_seq', p)), NULL, 'W secventa: niciun drept pentru clienti');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5) VALUES (%s, NULL, %L, ' x.pdf', 'pdf', 'application/pdf', 1, md5('x'), md5('o'))$q$,
  pg_temp.g('cx'), pg_temp.ob('cx', 31, 'pdf'))), '23514', 'W CHECK: numele necuratat');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5) VALUES (%s, NULL, %L, 'x.pdf', 'pdf', 'application/pdf', 0, md5('x'), md5('o'))$q$,
  pg_temp.g('cx'), pg_temp.ob('cx', 31, 'pdf'))), '23514', 'W CHECK: marimea 0');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5) VALUES (%s, NULL, %L, 'x.pdf', 'pdf', 'text/html', 1, md5('x'), md5('o'))$q$,
  pg_temp.g('cx'), pg_temp.ob('cx', 31, 'pdf'))), '23514', 'W CHECK: tipul altul decat al extensiei');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5) VALUES (%s, NULL, %L, 'x.exe', 'exe', 'application/zip', 1, md5('x'), md5('o'))$q$,
  pg_temp.g('cx'), pg_temp.ob('cx', 31, 'exe'))), '23514', 'W CHECK: extensie nepermisa');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5) VALUES (%s, NULL, %L, 'x.pdf', 'pdf', 'application/pdf', 1, md5('x'), md5('o'))$q$,
  pg_temp.g('cx'), pg_temp.ob('cy', 31, 'pdf'))), '23514', 'W CHECK: calea altui chat');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5) VALUES (%s, %s, %L, 'x.pdf', 'pdf', 'application/pdf', 1, md5('x'), md5('o'))$q$,
  pg_temp.g('cx'), pg_temp.g('my'), pg_temp.ob('cx', 31, 'pdf'))), '23503', 'W FK: documentul (X) si mesajul (Y) in chat-uri diferite');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5) VALUES (%s, %s, %L, 'x.pdf', 'pdf', 'application/pdf', 1, md5('x'), md5('o'))$q$,
  pg_temp.g('cx'), pg_temp.g('m1'), pg_temp.ob('cx', 31, 'pdf'))), '23505', 'W un singur document pe mesaj');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5) VALUES (%s, NULL, %L, 'x.pdf', 'pdf', 'application/pdf', 1, 'nu-e-md5', md5('o'))$q$,
  pg_temp.g('cx'), pg_temp.ob('cx', 31, 'pdf'))), '23514', 'W CHECK: amprenta cererii in forma md5');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5) VALUES (%s, NULL, %L, 'x.pdf', 'pdf', 'application/pdf', 1, md5('x'), 'nu-e-md5')$q$,
  pg_temp.g('cx'), pg_temp.ob('cx', 31, 'pdf'))), '23514', 'W CHECK: amprenta obiectului in forma md5');

-- ================================================================ D: stergeri ===================================================================
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.sterge(pg_temp.ob('cx', 1, 'pdf')), '0', 'D A nu sterge fisierul unui mesaj existent');
SELECT pg_temp.egal(pg_temp.sterge(pg_temp.ob('cx', 3, 'pdf')), '0', 'D A nu sterge nici propriul fisier netrimis (clientii nu sterg)');
SELECT pg_temp.egal(pg_temp.st(format('DELETE FROM storage.objects WHERE bucket_id = %L AND owner_id = %L', 'chat-documente', 'c314a000-0000-4000-8000-000000000002')), '00000',
  'D stergerea dupa autor ruleaza fara eroare (anulata la final)');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT count(*)::text FROM storage.objects WHERE bucket_id = 'chat-documente' AND owner_id = 'c314a000-0000-4000-8000-000000000002' AND name LIKE pg_temp.g('cx') || '/%'), '8',
  'D toate cele 8 fisiere ale lui A in X raman (trimise si netrimise)');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.sterge(pg_temp.ob('cx', 4, 'pdf')), '0', 'D B nu sterge fisierul netrimis al lui A');
SELECT pg_temp.egal(pg_temp.sterge(pg_temp.ob('cx', 1, 'pdf')), '0', 'D B nu sterge fisierul trimis de A');
-- sters logic: nimeni nu mai citeste fisierul / randul
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_messages SET deleted = true WHERE id = %s', pg_temp.g('m7'))), '1', 'D A sterge logic mesajul cu zip-ul');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 7, 'zip')), '0', 'D sters logic: A nu mai vede fisierul');
SELECT pg_temp.egal(pg_temp.sterge(pg_temp.ob('cx', 7, 'zip')), '0', 'D sters logic: fisierul ramane (nu se sterge de client)');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 7, 'zip')), '0', 'D sters logic: B nu mai vede fisierul');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.chat_documente WHERE chat_id = %s', pg_temp.g('cx'))), '4', 'D sters logic: randul nu se mai vede');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000001', 'authenticated');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 7, 'zip')), '0', 'D sters logic: nici owner-ul');
-- sters definitiv de autor: randul ramane cu mesaj_id NULL, fisierul nu se mai citeste si nu se mai sterge din client (ramane pe calea server)
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM public.chat_messages WHERE id = %s', pg_temp.g('m6'))), '1', 'D A sterge definitiv mesajul cu dwg-ul');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 6, 'dwg')), '0', 'D sters definitiv: A nu mai vede fisierul');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000001', 'authenticated');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 6, 'dwg')), '0', 'D sters definitiv: nici owner-ul');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_documente WHERE cale = pg_temp.ob('cx', 6, 'dwg') AND mesaj_id IS NULL), '1', 'D sters definitiv: randul ramane, fara mesaj');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.sterge(pg_temp.ob('cx', 6, 'dwg')), '0', 'D sters definitiv: B nu sterge fisierul lui A');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.sterge(pg_temp.ob('cx', 6, 'dwg')), '0', 'D sters definitiv: nici A nu mai atinge fisierul ramas');
-- membrul scos: nu mai vede nimic
SELECT pg_temp.ca(NULL, 'postgres');
DELETE FROM public.chat_members WHERE chat_id = pg_temp.g('cx')::bigint AND user_id = 'c314a000-0000-4000-8000-000000000003';
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 1, 'pdf')), '0', 'D membrul scos nu mai vede fisierul');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.chat_documente WHERE chat_id = %s', pg_temp.g('cx'))), '0', 'D membrul scos nu mai vede documentele');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 11, 'pdf')), '0', 'D membrul scos nu-si mai vede fisierul netrimis');
SELECT pg_temp.egal(pg_temp.sterge(pg_temp.ob('cx', 11, 'pdf')), '0', 'D membrul scos nu-si mai sterge fisierul netrimis');

-- ================================================================ S: modificare, politica larga, alt bucket ======================================
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE storage.objects SET name = %L WHERE bucket_id = %L AND name = %L', pg_temp.ob('cx', 40, 'pdf'), 'chat-documente', pg_temp.ob('cx', 4, 'pdf'))),
  '0', 'S autorul nu-si redenumeste fisierul');
SELECT pg_temp.ca(NULL, 'postgres');
INSERT INTO storage.buckets (id, name, public) VALUES ('test-314a-alt', 'test-314a-alt', false);
CREATE POLICY test_314a_larga ON storage.objects FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000004', 'authenticated');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 1, 'pdf')), '0', 'S larga: nemembrul tot nu vede');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.ob('cx', 41, 'pdf'), 'c314a000-0000-4000-8000-000000000004', pg_temp.meta(1, pg_temp.g('mime_pdf'))), '42501', 'S larga: nemembrul tot nu incarca');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE storage.objects SET owner_id = %L WHERE bucket_id = %L', 'c314a000-0000-4000-8000-000000000004', 'chat-documente')), '0', 'S larga: nicio modificare in bucket');
SELECT pg_temp.egal(pg_temp.sterge(pg_temp.ob('cx', 1, 'pdf')), '0', 'S larga: nemembrul nu sterge');
SELECT pg_temp.egal(pg_temp.st($$INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('test-314a-alt', 'x/y.pdf', 'c314a000-0000-4000-8000-000000000004')$$), '00000',
  'S larga: alt bucket neatins de straturile restrictive');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.ob('cx', 7, 'zip')), '0', 'S larga: mesajul sters logic ramane inaccesibil');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE storage.objects SET name = %L WHERE bucket_id = %L AND name = %L', pg_temp.ob('cy', 42, 'pdf'), 'chat-documente', pg_temp.ob('cx', 4, 'pdf'))),
  '0', 'S larga: autorul nu-si muta fisierul in alt chat');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.v($$SELECT count(*)::text FROM storage.objects WHERE bucket_id = 'chat-documente'$$), '0', 'S larga: anon tot nu vede');
-- o stergere FARA WHERE nu cere dreptul de citire (politica SELECT nu se aplica): o decide doar regula de stergere. Ruleaza in tranzactia
-- testului (anulata la final): fisierele chat-ului X trebuie sa ramana toate 9
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000004', 'authenticated');
SELECT pg_temp.ok(pg_temp.nr('DELETE FROM storage.objects') NOT LIKE 'EROARE%', 'S larga: stergerea fara WHERE a nemembrului ruleaza (anulata la final)');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT count(*)::text FROM storage.objects WHERE bucket_id = 'chat-documente' AND name LIKE pg_temp.g('cx') || '/%'), '9',
  'S larga: nemembrul n-a sters niciun fisier al chat-ului (nici netrimisele altuia)');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.ok(pg_temp.nr('DELETE FROM storage.objects') NOT LIKE 'EROARE%', 'S larga: stergerea fara WHERE a fostului membru ruleaza (anulata la final)');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT count(*)::text FROM storage.objects WHERE bucket_id = 'chat-documente' AND name = pg_temp.ob('cx', 11, 'pdf')), '1',
  'S larga: fostul membru nu-si sterge fisierul netrimis nici fara WHERE');
SELECT pg_temp.ca('c314a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.ok(pg_temp.nr('DELETE FROM storage.objects') NOT LIKE 'EROARE%', 'S larga: stergerea fara WHERE a autorului ruleaza (anulata la final)');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT string_agg(right(name, 8), ',' ORDER BY name) FROM storage.objects WHERE bucket_id = 'chat-documente' AND name LIKE pg_temp.g('cx') || '/%'),
  '0001.pdf,002.xlsx,0003.pdf,0004.pdf,0005.pdf,0006.dwg,0007.zip,0010.pdf,0011.pdf',
  'S larga: dupa stergerile fara WHERE raman TOATE fisierele (trimise, netrimise, ale mesajelor sterse)');
DROP POLICY test_314a_larga ON storage.objects;
-- stergerea unui chat (owner, cale de azi): documentele lui pleaca odata cu el
SELECT pg_temp.egal(pg_temp.st(format('DELETE FROM public.internal_chats WHERE id = %s', pg_temp.g('cx'))), '00000', 'S stergerea chat-ului merge');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_documente WHERE chat_id = pg_temp.g('cx')::bigint), '0', 'S stergerea chat-ului ia si documentele');

-- ================================================================ verdict =======================================================================
DO $verdict$
BEGIN
  RAISE NOTICE 'TEST 20270314a: verificari=% esec=%', current_setting('t.n'), current_setting('t.esec');
  IF current_setting('t.esec')::int <> 0 OR current_setting('t.n')::int < 80 THEN
    RAISE EXCEPTION 'TEST 20270314a: ESEC (% din % verificari)', current_setting('t.esec'), current_setting('t.n');
  END IF;
END $verdict$;
ROLLBACK;
