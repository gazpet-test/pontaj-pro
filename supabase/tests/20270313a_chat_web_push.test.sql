-- Proba migrarii 20270313a (Chat Web Gazpet, notificari Web Push): ca rolurile reale (authenticated cu JWT - sub in request.jwt.claim.sub SI in
--   claims -, anon, service_role, postgres), pe o baza cu 20270312a + 20270313a APLICATE: clona (PostgreSQL 17) sau proba locala PGlite
--   (supabase/tests/pglite/20270313a_chat_web_push_local.mjs).
-- DOAR PE CLONA / LOCAL. O singura tranzactie terminata cu ROLLBACK: niciun rand nu ramane si nicio cerere pg_net nu pleaca (coada pg_net e
--   tranzactionala). Date SINTETICE: conturi c313a000-*, e-mailuri @example.invalid, chat-uri TEST-CHAT-313A-*, endpoint-uri .../test313a-*.
-- Fara meta-comenzi psql. Rulare pe clona, ca postgres:
--   psql -X -v ON_ERROR_STOP=1 -c "SET clona.da = 'da'" -f supabase/tests/20270313a_chat_web_push.test.sql
--   Rezultatul = NOTICE "OK  ..." / "NU  ..." si ultima "TEST 20270313a: verificari=<n> esec=<m>"; cu esec > 0 fisierul se opreste cu eroare.
-- Asteptarile sunt scrise de mana, din contract (docs/chat/CHAT_PUSH.md), nu din cod (L25):
--   D  drepturi: coada / setari / abonamente fara scriere directa; fiecare vede si sterge DOAR abonamentele lui; RPC-urile pe rolurile declarate.
--   A  abonarea: cont activ; doar serviciile de push cunoscute (https, gazde fixe); chei in forma; acelasi endpoint = acelasi rand; endpoint-ul
--      altui cont = randul vechi sters cu coada lui; cel mult 20 de dispozitive (cel mai vechi iese).
--   T  trigger-ul: destinatarii = membrii actuali, fara autor, fara "fara sunet", fara notificari oprite, fara cont blocat / sters, chat
--      nearhivat, abonament neexpirat; owner-ul nemembru NU; o sarcina pe (mesaj, abonament); un apel edge pe instructiune, cu secretul;
--      o eroare a cozii NU strica mesajul; fara secret = coada se scrie, apelul nu pleaca.
--   P  preluarea: lease cu token; a doua preluare nu ia acelasi rand; lease expirat = reluat; mesaj sters / destinatar iesit / cheie veche /
--      abonament expirat = anulat; 5 incercari = esuat; continutul fara text (implicit) sau cu text (setarea); numarul de necitite.
--   R  rezultatele: CAS pe token; trimis / reia (cu pauza) / esuat / abonament expirat; element invalid sarit; a doua oara = 0.
--   L  plasa: curata coada veche si abonamentele expirate / ale conturilor inactive; cheama edge-ul doar daca e ceva de trimis.
--   X  proba: doar abonamentul propriu, cel mult una la 30 s. S  setarea "arata textul". N  necititele = fn_chat_total_unread.
BEGIN ISOLATION LEVEL READ COMMITTED;
SELECT set_config('t.n', '0', true), set_config('t.esec', '0', true);
DO $garda$
BEGIN
  IF current_setting('clona.da', true) IS DISTINCT FROM 'da' THEN
    RAISE EXCEPTION 'TEST 20270313a: doar pe clona / local (SET clona.da = da inainte); nimic schimbat';
  END IF;
  IF current_user IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION 'TEST 20270313a: ruleaza ca postgres'; END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION 'TEST 20270313a: cere PostgreSQL 17 (ca productia)'; END IF;
  IF to_regprocedure('public.fn_chat_push_preia(uuid,integer,text)') IS NULL OR to_regclass('public.chat_push_coada') IS NULL THEN
    RAISE EXCEPTION 'TEST 20270313a: 20270313a nu e aplicata';
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id::text LIKE 'c313a000-%') OR EXISTS (SELECT 1 FROM public.internal_chats WHERE name LIKE 'TEST-CHAT-313A-%')
     OR EXISTS (SELECT 1 FROM public.chat_push_abonamente WHERE endpoint LIKE '%/test313a-%') THEN
    RAISE EXCEPTION 'TEST 20270313a: datele sintetice exista deja (alta rulare neterminata?)';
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
  IF p_v IS NULL OR p_v LIKE 'EROARE%' THEN RAISE EXCEPTION 'TEST 20270313a: pasul de pregatire % a esuat: %', p_k, coalesce(p_v, 'NULL'); END IF;
  PERFORM set_config('t.' || p_k, p_v, true); RETURN p_v;
END $f$;
GRANT EXECUTE ON FUNCTION pg_temp.ca(uuid, text), pg_temp.st(text), pg_temp.v(text), pg_temp.nr(text), pg_temp.ok(boolean, text),
  pg_temp.egal(text, text, text), pg_temp.g(text), pg_temp.tine(text, text) TO authenticated, anon, service_role;
-- doar ca postgres: cererile spre edge puse in coada pg_net de la reperul dat (pg_net real sau falsul probei locale: aceleasi coloane url / headers / body)
CREATE FUNCTION pg_temp.apeluri(p_reper bigint) RETURNS text LANGUAGE sql AS $f$
  SELECT count(*)::text || ':' || coalesce(string_agg(DISTINCT CASE WHEN q.headers ->> 'x-chat-push-secret' = (SELECT s.decrypted_secret FROM vault.decrypted_secrets s WHERE s.name = 'CHAT_PUSH_SECRET')
                THEN 'secret_ok' ELSE 'secret_RAU' END, ','), '-') || ':' || coalesce(string_agg(DISTINCT convert_from(q.body, 'UTF8')::jsonb ->> 'mod', ','), '-')
    FROM net.http_request_queue q WHERE q.id > p_reper AND q.url = 'https://dxczwkbciseqniprspcu.supabase.co/functions/v1/chat-push'
$f$;
CREATE FUNCTION pg_temp.reper() RETURNS bigint LANGUAGE sql AS $f$ SELECT coalesce(max(q.id), 0) FROM net.http_request_queue q $f$;

-- --- conturi, chat-uri, membri sintetici ----------------------------------------------------------------------------------------------------
-- 1 OW owner nemembru, 2 A autorul, 3 B destinatar, 4 C "fara sunet", 5 D notificari oprite, 6 E blocat, 7 F in alt chat, 8 G destinatar cu text,
-- 9 H sters, 10 I 21 de dispozitive
INSERT INTO auth.users (id, email) SELECT ('c313a000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'c313a-' || i || '@example.invalid' FROM generate_series(1, 10) i;
INSERT INTO public.profiles (id, email, name, role, is_owner)
  SELECT u.id, u.email, CASE right(u.id::text, 2) WHEN '02' THEN 'POPESCU  ION MIHAI' WHEN '03' THEN 'IONESCU MARIA' ELSE 'TEST313A U' || right(u.id::text, 2) END,
         'manager_santier', right(u.id::text, 2) = '01'
    FROM auth.users u WHERE u.id::text LIKE 'c313a000-%'
  ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name, role = EXCLUDED.role, is_owner = EXCLUDED.is_owner;
WITH x AS (INSERT INTO public.internal_chats (name, chat_type, created_by) VALUES ('TEST-CHAT-313A-santier', 'group', 'c313a000-0000-4000-8000-000000000002') RETURNING id) SELECT pg_temp.tine('k1', (SELECT id::text FROM x));
WITH x AS (INSERT INTO public.internal_chats (name, chat_type, created_by, archived) VALUES ('TEST-CHAT-313A-arhivat', 'group', 'c313a000-0000-4000-8000-000000000002', true) RETURNING id) SELECT pg_temp.tine('k2', (SELECT id::text FROM x));
WITH x AS (INSERT INTO public.internal_chats (name, chat_type, created_by) VALUES ('TEST-CHAT-313A-altul', 'group', 'c313a000-0000-4000-8000-000000000002') RETURNING id) SELECT pg_temp.tine('k3', (SELECT id::text FROM x));
INSERT INTO public.chat_members (chat_id, user_id, member_role) SELECT pg_temp.g('k1')::bigint, ('c313a000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  CASE WHEN i = 2 THEN 'admin' ELSE 'member' END FROM unnest(ARRAY[2, 3, 4, 5, 6, 8, 9]) i;
INSERT INTO public.chat_members (chat_id, user_id, member_role) SELECT pg_temp.g('k2')::bigint, ('c313a000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'member' FROM unnest(ARRAY[2, 3]) i;
INSERT INTO public.chat_members (chat_id, user_id, member_role) SELECT pg_temp.g('k3')::bigint, ('c313a000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'member' FROM unnest(ARRAY[2, 7]) i;
-- necititele numara mesajele de dupa last_read_at (altfel, in aceeasi tranzactie, created_at = last_read_at = now())
UPDATE public.chat_members SET last_read_at = '2000-01-01' WHERE chat_id IN (pg_temp.g('k1')::bigint, pg_temp.g('k2')::bigint, pg_temp.g('k3')::bigint);
UPDATE public.chat_members SET muted = true WHERE chat_id = pg_temp.g('k1')::bigint AND user_id = 'c313a000-0000-4000-8000-000000000004';
UPDATE public.chat_members SET notifications_enabled = false WHERE chat_id = pg_temp.g('k1')::bigint AND user_id = 'c313a000-0000-4000-8000-000000000005';
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_members WHERE chat_id IN (pg_temp.g('k1')::bigint, pg_temp.g('k2')::bigint, pg_temp.g('k3')::bigint)), '11', 'pregatire: 11 membri sintetici');

-- ================================================================ D: drepturi ============================================================
SELECT pg_temp.ok(NOT has_table_privilege('anon', 'public.chat_push_abonamente', 'SELECT') AND NOT has_table_privilege('anon', 'public.chat_push_coada', 'SELECT')
  AND NOT has_table_privilege('anon', 'public.chat_push_setari', 'SELECT'), 'D anon: niciun drept pe tabelele push');
SELECT pg_temp.ok(has_table_privilege('authenticated', 'public.chat_push_abonamente', 'SELECT') AND has_table_privilege('authenticated', 'public.chat_push_abonamente', 'DELETE')
  AND NOT has_table_privilege('authenticated', 'public.chat_push_abonamente', 'INSERT') AND NOT has_table_privilege('authenticated', 'public.chat_push_abonamente', 'UPDATE'),
  'D authenticated pe abonamente: SELECT + DELETE, fara INSERT / UPDATE');
SELECT pg_temp.ok(has_table_privilege('authenticated', 'public.chat_push_setari', 'SELECT') AND NOT has_table_privilege('authenticated', 'public.chat_push_setari', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.chat_push_setari', 'UPDATE'), 'D authenticated pe setari: doar SELECT');
SELECT pg_temp.ok(NOT has_table_privilege('authenticated', 'public.chat_push_coada', 'SELECT') AND NOT has_table_privilege('authenticated', 'public.chat_push_coada', 'INSERT')
  AND NOT has_table_privilege('service_role', 'public.chat_push_coada', 'SELECT') AND NOT has_table_privilege('service_role', 'public.chat_push_coada', 'UPDATE'),
  'D coada: nici authenticated, nici service_role (doar functiile)');
SELECT pg_temp.ok(NOT has_sequence_privilege('authenticated', 'public.chat_push_abonamente_id_seq', 'USAGE') AND NOT has_sequence_privilege('anon', 'public.chat_push_coada_id_seq', 'USAGE'),
  'D secventele: fara drepturi pentru clienti');
SELECT pg_temp.ok(has_function_privilege('authenticated', 'public.fn_chat_push_aboneaza(text,text,text,text)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.fn_chat_push_setari(boolean)', 'EXECUTE') AND has_function_privilege('authenticated', 'public.fn_chat_push_proba(text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.fn_chat_push_aboneaza(text,text,text,text)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.fn_chat_push_preia(uuid,integer,text)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.fn_chat_push_rezultate(uuid,jsonb)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.fn_chat_push_preia(uuid,integer,text)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.fn_chat_push_rezultate(uuid,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'public.fn_chat_push_aboneaza(text,text,text,text)', 'EXECUTE'), 'D RPC-urile: clientul aboneaza / setari / proba; edge-ul preia / rezultate');
SELECT pg_temp.ok(NOT has_function_privilege('authenticated', 'public.fn_chat_push_cheama(text)', 'EXECUTE') AND NOT has_function_privilege('service_role', 'public.fn_chat_push_cheama(text)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.fn_chat_push_plasa()', 'EXECUTE') AND NOT has_function_privilege('service_role', 'public.fn_chat_push_plasa()', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.fn_chat_push_continut(bigint,uuid)', 'EXECUTE') AND NOT has_function_privilege('authenticated', 'public.fn_chat_push_destinatar(bigint,uuid,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.fn_chat_push_necitite(uuid)', 'EXECUTE'), 'D functiile interne: nimeni din API');
SELECT pg_temp.ok(has_function_privilege('service_role', 'public.fn_chat_push_verifica(uuid,bigint,text)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.fn_chat_push_verifica(uuid,bigint,text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.fn_chat_push_verifica(uuid,bigint,text)', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'public.fn_chat_push_motiv(bigint,text)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.fn_chat_push_motiv(bigint,text)', 'EXECUTE'), 'D verifica: doar edge-ul (service_role); motiv: nimeni din API');
SELECT pg_temp.ok(has_function_privilege('authenticated', 'public.fn_chat_push_proba_expirat(bigint,timestamptz)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.fn_chat_push_proba_expirat(bigint,timestamptz)', 'EXECUTE')
  AND NOT has_function_privilege('service_role', 'public.fn_chat_push_proba_expirat(bigint,timestamptz)', 'EXECUTE'), 'D proba_expirat: doar cu JWT-ul omului (authenticated)');
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.st($$INSERT INTO public.chat_push_abonamente (user_id, endpoint, p256dh, auth, cheie_vapid) VALUES (auth.uid(), 'https://fcm.googleapis.com/fcm/send/test313a-direct', repeat('A', 87), repeat('a', 22), repeat('K', 87))$$), '42501', 'D clientul nu scrie direct un abonament');
SELECT pg_temp.egal(pg_temp.st($$INSERT INTO public.chat_push_setari (user_id, arata_text) VALUES (auth.uid(), true)$$), '42501', 'D clientul nu scrie direct setarea');
SELECT pg_temp.egal(pg_temp.st($$SELECT count(*) FROM public.chat_push_coada$$), '42501', 'D clientul nu citeste coada');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_preia(gen_random_uuid(), 10, repeat('K', 87))$$), '42501', 'D clientul nu preia din coada');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-anon', repeat('A', 87), repeat('a', 22), repeat('K', 87))$$), '42501', 'D anon nu se aboneaza');

-- ================================================================ A: abonarea ============================================================
SELECT pg_temp.ca(NULL, 'authenticated');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-farajwt', repeat('A', 87), repeat('a', 22), repeat('K', 87))$$), '42501', 'A authenticated fara JWT');
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000006', 'postgres');
UPDATE auth.users SET banned_until = '2999-12-31' WHERE id = 'c313a000-0000-4000-8000-000000000006';
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000006', 'authenticated');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-E', repeat('A', 87), repeat('a', 22), repeat('K', 87))$$), '42501', 'A cont blocat nu se aboneaza');
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_aboneaza('https://evil.example/fcm/send/test313a-x', repeat('A', 87), repeat('a', 22), repeat('K', 87))$$), 'PT400', 'A gazda necunoscuta refuzata');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_aboneaza('http://fcm.googleapis.com/fcm/send/test313a-x', repeat('A', 87), repeat('a', 22), repeat('K', 87))$$), 'PT400', 'A http (fara TLS) refuzat');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com.evil.example/x/test313a-x', repeat('A', 87), repeat('a', 22), repeat('K', 87))$$), 'PT400', 'A gazda care doar incepe ca una buna refuzata');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_aboneaza('https://x.notify.windows.com.evil.example/test313a-x', repeat('A', 87), repeat('a', 22), repeat('K', 87))$$), 'PT400', 'A gazda windows falsa refuzata');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a- x', repeat('A', 87), repeat('a', 22), repeat('K', 87))$$), 'PT400', 'A spatiu in endpoint refuzat');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-x', repeat('A', 86), repeat('a', 22), repeat('K', 87))$$), 'PT400', 'A p256dh scurt refuzat');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-x', repeat('A', 87), repeat('a', 22) || '=', repeat('K', 87))$$), 'PT400', 'A auth cu umplutura refuzat');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-x', repeat('A', 87), repeat('a', 22), NULL)$$), 'PT400', 'A fara cheia VAPID refuzat');
SELECT pg_temp.tine('b1', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-B1', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$));
SELECT pg_temp.tine('b2', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://web.push.apple.com/test313a-B2', repeat('B', 87), repeat('b', 22), repeat('K', 87))::text$$));
SELECT pg_temp.egal(pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-B1', repeat('C', 87), repeat('c', 22), repeat('K', 87))::text$$), pg_temp.g('b1'), 'A acelasi endpoint, acelasi cont = acelasi rand (cheile actualizate)');
SELECT pg_temp.egal(pg_temp.v($$SELECT p256dh FROM public.chat_push_abonamente WHERE id = $$ || pg_temp.g('b1')), repeat('C', 87), 'A cheile noi salvate');
SELECT pg_temp.egal(pg_temp.v($$SELECT count(*)::text FROM public.chat_push_abonamente$$), '2', 'A B isi vede doar cele 2 abonamente');
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000004', 'authenticated');
SELECT pg_temp.tine('c1', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://updates.push.services.mozilla.com/wpush/v2/test313a-C1', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$));
SELECT pg_temp.egal(pg_temp.v($$SELECT count(*)::text FROM public.chat_push_abonamente$$), '1', 'A C nu vede abonamentele lui B');
SELECT pg_temp.egal(pg_temp.nr($$DELETE FROM public.chat_push_abonamente WHERE endpoint LIKE '%test313a-B%'$$), '0', 'A C nu sterge abonamentele lui B');
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000005', 'authenticated');
SELECT pg_temp.tine('d1', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://wns2-db5p.notify.windows.com/w/?token=test313a-D1', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$));
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000007', 'authenticated');
SELECT pg_temp.tine('f1', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-F1', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$));
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000008', 'authenticated');
SELECT pg_temp.tine('g1', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-G1', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$));
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000001', 'authenticated');
SELECT pg_temp.tine('o1', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-O1', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$));
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.tine('a1', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-A1', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$));
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000009', 'authenticated');
SELECT pg_temp.tine('h1', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-H1', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$));
-- E (blocat) are un abonament facut cand era activ (scris direct, ca postgres); H se sterge dupa abonare
SELECT pg_temp.ca(NULL, 'postgres');
WITH x AS (INSERT INTO public.chat_push_abonamente (user_id, endpoint, p256dh, auth, cheie_vapid)
  VALUES ('c313a000-0000-4000-8000-000000000006', 'https://fcm.googleapis.com/fcm/send/test313a-E1', repeat('A', 87), repeat('a', 22), repeat('K', 87)) RETURNING id) SELECT pg_temp.tine('e1', (SELECT id::text FROM x));
UPDATE auth.users SET deleted_at = now() WHERE id = 'c313a000-0000-4000-8000-000000000009';
SELECT pg_temp.ok((SELECT count(*) FROM public.chat_push_abonamente WHERE endpoint LIKE '%test313a-%') = 10, 'A pregatire: 10 abonamente sintetice');
-- 20 de dispozitive pe cont: al 21-lea il scoate pe cel mai vechi
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000010', 'authenticated');
SELECT pg_temp.tine('i_primul', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-I00', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$));
SELECT pg_temp.ca(NULL, 'postgres');
UPDATE public.chat_push_abonamente SET actualizat_la = now() - interval '1 day' WHERE id = pg_temp.g('i_primul')::bigint;
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000010', 'authenticated');
SELECT pg_temp.egal(pg_temp.v($$SELECT count(*)::text FROM (SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-I' || lpad(i::text, 2, '0'), repeat('A', 87), repeat('a', 22), repeat('K', 87)) FROM generate_series(1, 19) i) x$$), '19', 'A I: inca 19 dispozitive');
SELECT pg_temp.egal(pg_temp.v($$SELECT count(*)::text FROM public.chat_push_abonamente$$), '20', 'A I: 20 de dispozitive');
SELECT pg_temp.tine('i20', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-I20', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$));
SELECT pg_temp.egal(pg_temp.v($$SELECT count(*)::text FROM public.chat_push_abonamente$$), '20', 'A I: al 21-lea -> tot 20');
SELECT pg_temp.egal(pg_temp.v($$SELECT count(*)::text FROM public.chat_push_abonamente WHERE id = $$ || pg_temp.g('i_primul')), '0', 'A I: cel mai vechi a iesit');

-- ================================================================ T: trigger-ul ============================================================
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.tine('r0', pg_temp.reper()::text);
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.tine('m1', pg_temp.v(format($$WITH x AS (INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (%s, auth.uid(), 'Betonul vine la 10.') RETURNING id) SELECT id::text FROM x$$, pg_temp.g('k1'))));
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT string_agg(a.endpoint, ',' ORDER BY a.endpoint) FROM public.chat_push_coada q JOIN public.chat_push_abonamente a ON a.id = q.abonament_id
                      WHERE q.mesaj_id = pg_temp.g('m1')::bigint),
  'https://fcm.googleapis.com/fcm/send/test313a-B1,https://fcm.googleapis.com/fcm/send/test313a-G1,https://web.push.apple.com/test313a-B2',
  'T m1: DOAR B (2 dispozitive) si G; fara autor, fara "fara sunet", fara notificari oprite, fara blocat, fara sters, fara owner nemembru, fara alt chat');
SELECT pg_temp.egal((SELECT string_agg(DISTINCT q.stare || '/' || q.incercari || '/' || (q.urmatoarea_la <= now())::text, ',') FROM public.chat_push_coada q WHERE q.mesaj_id = pg_temp.g('m1')::bigint),
  'de_trimis/0/true', 'T m1: sarcinile sunt de trimis, imediat');
SELECT pg_temp.egal(pg_temp.apeluri(pg_temp.g('r0')::bigint), '1:secret_ok:mesaj', 'T m1: un apel spre edge, cu secretul din Vault, mod "mesaj"');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_push_coada (mesaj_id, abonament_id) VALUES (%s, %s)', pg_temp.g('m1'), pg_temp.g('b1'))), '23505', 'T unicitate (mesaj, abonament)');
-- mai multe mesaje intr-o instructiune = un singur apel
SELECT pg_temp.tine('r1', pg_temp.reper()::text);
INSERT INTO public.chat_messages (chat_id, sender_id, content) SELECT pg_temp.g('k1')::bigint, 'c313a000-0000-4000-8000-000000000003', 'lot ' || i FROM generate_series(1, 3) i;
SELECT pg_temp.egal(pg_temp.apeluri(pg_temp.g('r1')::bigint), '1:secret_ok:mesaj', 'T 3 mesaje intr-o instructiune: un singur apel');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_coada q JOIN public.chat_messages m ON m.id = q.mesaj_id WHERE m.content LIKE 'lot %'), '6', 'T 3 mesaje de la B -> A si G, cate 1 dispozitiv (B e autorul)');
-- chat arhivat / niciun destinatar = fara sarcini, fara apel
SELECT pg_temp.tine('r2', pg_temp.reper()::text);
INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (pg_temp.g('k2')::bigint, 'c313a000-0000-4000-8000-000000000002', 'in arhivat');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_coada q JOIN public.chat_messages m ON m.id = q.mesaj_id WHERE m.content = 'in arhivat'), '0', 'T chat arhivat: nicio sarcina');
SELECT pg_temp.egal(pg_temp.apeluri(pg_temp.g('r2')::bigint), '0:-:-', 'T fara sarcini: niciun apel');
-- mesaj inserat deja sters (logic) = nicio sarcina
INSERT INTO public.chat_messages (chat_id, sender_id, content, deleted) VALUES (pg_temp.g('k1')::bigint, 'c313a000-0000-4000-8000-000000000002', 'nascut sters', true);
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_coada q JOIN public.chat_messages m ON m.id = q.mesaj_id WHERE m.content = 'nascut sters'), '0', 'T mesaj sters la inserare: nicio sarcina');
-- abonament expirat = nicio sarcina pentru el
UPDATE public.chat_push_abonamente SET expirat_la = now() WHERE id = pg_temp.g('b2')::bigint;
INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (pg_temp.g('k1')::bigint, 'c313a000-0000-4000-8000-000000000002', 'dupa expirare');
SELECT pg_temp.egal((SELECT string_agg(q.abonament_id::text, ',' ORDER BY q.abonament_id) FROM public.chat_push_coada q JOIN public.chat_messages m ON m.id = q.mesaj_id WHERE m.content = 'dupa expirare'),
  (SELECT string_agg(x, ',' ORDER BY x::bigint) FROM unnest(ARRAY[pg_temp.g('b1'), pg_temp.g('g1')]) x), 'T abonamentul expirat nu mai primeste');
UPDATE public.chat_push_abonamente SET expirat_la = NULL WHERE id = pg_temp.g('b2')::bigint;
-- fara secret in Vault: coada se scrie, apelul NU pleaca, mesajul ramane (secretul se reface la loc, in aceeasi tranzactie)
SELECT pg_temp.tine('r3', pg_temp.reper()::text);
SELECT pg_temp.tine('sec_nume', (SELECT id::text FROM vault.decrypted_secrets WHERE name = 'CHAT_PUSH_SECRET'));
SELECT vault.update_secret(pg_temp.g('sec_nume')::uuid, new_name => 'CHAT_PUSH_SECRET_TEST313A');
INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (pg_temp.g('k1')::bigint, 'c313a000-0000-4000-8000-000000000002', 'fara secret');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_messages WHERE content = 'fara secret'), '1', 'T fara secret: mesajul s-a scris');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_coada q JOIN public.chat_messages m ON m.id = q.mesaj_id WHERE m.content = 'fara secret'), '3', 'T fara secret: sarcinile exista (plasa le ia)');
SELECT pg_temp.egal(pg_temp.apeluri(pg_temp.g('r3')::bigint), '0:-:-', 'T fara secret: niciun apel');
SELECT vault.update_secret(pg_temp.g('sec_nume')::uuid, new_name => 'CHAT_PUSH_SECRET');
SELECT pg_temp.egal((SELECT count(*)::text FROM vault.decrypted_secrets WHERE name = 'CHAT_PUSH_SECRET' AND decrypted_secret ~ '^[0-9a-f]{64}$'), '1', 'T secretul refacut');
-- apelul spre edge ARUNCA o eroare (Vault / pg_net): sarcinile raman in coada (le ia plasa), mesajul ramane. Functia de apel se inlocuieste doar in
-- aceasta tranzactie si se reface apoi EXACT (definitia salvata).
SELECT pg_temp.tine('cheama_def', pg_get_functiondef('public.fn_chat_push_cheama(text)'::regprocedure));
CREATE OR REPLACE FUNCTION public.fn_chat_push_cheama(p_mod text) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN RAISE EXCEPTION 'test313a: apelul spre edge indisponibil' USING ERRCODE = 'XX000'; END $f$;
SELECT pg_temp.tine('r3b', pg_temp.reper()::text);
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.st(format($$INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (%s, auth.uid(), 'apel picat')$$, pg_temp.g('k1'))), '00000', 'T apelul spre edge pica: mesajul clientului trece');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_coada q JOIN public.chat_messages m ON m.id = q.mesaj_id WHERE m.content = 'apel picat'), '3', 'T apelul spre edge pica: sarcinile raman in coada (plasa le ia)');
SELECT pg_temp.egal(pg_temp.apeluri(pg_temp.g('r3b')::bigint), '0:-:-', 'T apelul spre edge pica: nicio cerere');
DO $refa$ BEGIN EXECUTE pg_temp.g('cheama_def'); END $refa$;
SELECT pg_temp.egal(md5(pg_get_functiondef('public.fn_chat_push_cheama(text)'::regprocedure)), md5(pg_temp.g('cheama_def')), 'T functia de apel refacuta exact');
-- o eroare a cozii NU strica mesajul (o constrangere temporara, doar in aceasta tranzactie, face ca orice rand nou in coada sa pice)
ALTER TABLE public.chat_push_coada ADD CONSTRAINT test313a_blocheaza CHECK (mesaj_id < 0) NOT VALID;
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.st(format($$INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (%s, auth.uid(), 'coada stricata')$$, pg_temp.g('k1'))), '00000', 'T coada stricata: mesajul clientului trece');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_messages WHERE content = 'coada stricata'), '1', 'T coada stricata: mesajul e in baza');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_coada q JOIN public.chat_messages m ON m.id = q.mesaj_id WHERE m.content = 'coada stricata'), '0', 'T coada stricata: fara sarcini');
ALTER TABLE public.chat_push_coada DROP CONSTRAINT test313a_blocheaza;
-- mesajul sters definitiv -> sarcinile lui dispar (CASCADE)
SELECT pg_temp.egal(pg_temp.nr($$DELETE FROM public.chat_messages WHERE content = 'fara secret'$$), '1', 'T stergerea definitiva a unui mesaj');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_coada q WHERE NOT EXISTS (SELECT 1 FROM public.chat_messages m WHERE m.id = q.mesaj_id)), '0', 'T sarcinile mesajului sters definitiv au disparut');

-- ================================================================ P: preluarea ============================================================
-- doar sarcinile sintetice: celelalte (daca exista pe clona) se pun deoparte pentru durata probei, in aceeasi tranzactie
UPDATE public.chat_push_coada q SET urmatoarea_la = now() + interval '1 year' WHERE q.stare = 'de_trimis'
   AND NOT EXISTS (SELECT 1 FROM public.chat_push_abonamente a WHERE a.id = q.abonament_id AND a.endpoint LIKE '%/test313a-%');
-- B: setarea "arata textul" pornita; G: implicit (fara text)
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.v($$SELECT public.fn_chat_push_setari(true)::text$$), 'true', 'S B porneste "arata textul"');
SELECT pg_temp.egal(pg_temp.v($$SELECT arata_text::text FROM public.chat_push_setari$$), 'true', 'S B isi citeste setarea');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_setari(NULL)$$), 'PT400', 'S NULL refuzat');
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000008', 'authenticated');
SELECT pg_temp.egal(pg_temp.v($$SELECT count(*)::text FROM public.chat_push_setari$$), '0', 'S G nu vede setarea lui B');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_setari(true)$$), '42501', 'S anon refuzat');
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.tine('tok1', gen_random_uuid()::text);
SELECT pg_temp.egal(pg_temp.st(format($$SELECT public.fn_chat_push_preia(%L, 0, repeat('K', 87))$$, pg_temp.g('tok1'))), 'PT400', 'P limita 0 refuzata');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_preia(NULL, 10, repeat('K', 87))$$), 'PT400', 'P fara token refuzat');
SELECT pg_temp.egal(pg_temp.st(format($$SELECT public.fn_chat_push_preia(%L, 10, 'scurta')$$, pg_temp.g('tok1'))), 'PT400', 'P cheie invalida refuzata');
-- G iese din chat inainte de trimitere; mesajul "lot 3" e sters logic inainte de trimitere
SELECT pg_temp.ca(NULL, 'postgres');
DELETE FROM public.chat_members WHERE chat_id = pg_temp.g('k1')::bigint AND user_id = 'c313a000-0000-4000-8000-000000000008';
UPDATE public.chat_messages SET deleted = true WHERE content = 'lot 3';
SELECT pg_temp.ca(NULL, 'service_role');
CREATE TEMP TABLE t_lot1 ON COMMIT DROP AS SELECT * FROM public.fn_chat_push_preia(pg_temp.g('tok1')::uuid, 200, repeat('K', 87));
GRANT SELECT ON t_lot1 TO postgres;
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT string_agg(right(x.ab_endpoint, 4) || ':' || (x.continut ->> 'm' = pg_temp.g('m1'))::text, ',' ORDER BY x.ab_endpoint) FROM t_lot1 x WHERE (x.continut ->> 'm')::bigint = pg_temp.g('m1')::bigint),
  'a-B1:true,a-B2:true', 'P m1: doar B (2 dispozitive); G a iesit din chat');
SELECT pg_temp.egal((SELECT x.continut ->> 't' FROM t_lot1 x WHERE right(x.ab_endpoint, 4) = 'a-B1' AND (x.continut ->> 'm')::bigint = pg_temp.g('m1')::bigint), 'TEST-CHAT-313A-santier', 'P titlul = numele chat-ului');
SELECT pg_temp.egal((SELECT x.continut ->> 'b' FROM t_lot1 x WHERE right(x.ab_endpoint, 4) = 'a-B1' AND (x.continut ->> 'm')::bigint = pg_temp.g('m1')::bigint), 'ION MIHAI: Betonul vine la 10.', 'P B cu "arata textul": prenumele + textul');
SELECT pg_temp.egal((SELECT x.continut ->> 'c' FROM t_lot1 x WHERE right(x.ab_endpoint, 4) = 'a-B1' AND (x.continut ->> 'm')::bigint = pg_temp.g('m1')::bigint), pg_temp.g('k1'), 'P c = id-ul chat-ului');
SELECT pg_temp.egal((SELECT string_agg(DISTINCT x.continut ->> 'b', ',') FROM t_lot1 x JOIN public.chat_messages m ON m.id = (x.continut ->> 'm')::bigint WHERE m.content LIKE 'lot %'),
  'Mesaj nou de la MARIA', 'P A (implicit): "Mesaj nou de la <prenume>", FARA textul');
SELECT pg_temp.egal((SELECT string_agg(DISTINCT (jsonb_typeof(x.continut -> 'n') = 'number' AND (x.continut ->> 'n')::int >= 1)::text, ',') FROM t_lot1 x), 'true', 'P n = numarul de necitite (numar >= 1)');
SELECT pg_temp.egal((SELECT string_agg(k, ',' ORDER BY k) FROM t_lot1 x, jsonb_object_keys(x.continut) k WHERE (x.continut ->> 'm')::bigint = pg_temp.g('m1')::bigint AND right(x.ab_endpoint, 4) = 'a-B1'),
  'b,c,m,n,t,u,v', 'P continutul minim: v, c, m, u, t, b, n');
SELECT pg_temp.egal((SELECT string_agg(DISTINCT (x.continut ->> 'u' = '/chat/c/' || (x.continut ->> 'c'))::text, ',') FROM t_lot1 x), 'true',
  'P u = calea relativa /chat/c/<chat> (fara domeniu), pe fiecare notificare');
SELECT pg_temp.egal((SELECT q.stare || '/' || q.rezultat FROM public.chat_push_coada q WHERE q.mesaj_id = pg_temp.g('m1')::bigint AND q.abonament_id = pg_temp.g('g1')::bigint),
  'anulat/nu_mai_e_destinatar', 'P G iesit din chat: sarcina anulata');
SELECT pg_temp.egal((SELECT string_agg(DISTINCT q.stare || '/' || q.rezultat, ',') FROM public.chat_push_coada q JOIN public.chat_messages m ON m.id = q.mesaj_id WHERE m.content = 'lot 3'),
  'anulat/mesaj_sters', 'P mesaj sters inainte de trimitere: anulat');
SELECT pg_temp.egal((SELECT string_agg(DISTINCT q.stare || '/' || q.incercari || '/' || (q.token::text = pg_temp.g('tok1'))::text, ',') FROM public.chat_push_coada q WHERE q.id IN (SELECT coada_id FROM t_lot1)),
  'in_lucru/1/true', 'P preluate: in lucru, incercarea 1, tokenul propriu');
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.fn_chat_push_preia(gen_random_uuid(), 200, repeat('K', 87))), '0', 'P a doua preluare (alt token) nu ia nimic din ce e in lucru');
-- lease expirat (edge oprit la mijloc): preluat din nou, incercarea 2
SELECT pg_temp.ca(NULL, 'postgres');
UPDATE public.chat_push_coada SET preluat_la = now() - interval '3 minutes' WHERE id = (SELECT min(coada_id) FROM t_lot1);
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.tine('tok2', gen_random_uuid()::text);
SELECT pg_temp.egal((SELECT string_agg(x.coada_id::text, ',') FROM public.fn_chat_push_preia(pg_temp.g('tok2')::uuid, 200, repeat('K', 87)) x), (SELECT min(coada_id)::text FROM t_lot1), 'P lease expirat: preluat din nou');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT q.incercari || '/' || (q.token::text = pg_temp.g('tok2'))::text FROM public.chat_push_coada q WHERE q.id = (SELECT min(coada_id) FROM t_lot1)), '2/true', 'P lease expirat: incercarea 2, tokenul nou');
-- cheie VAPID schimbata: abonamentele vechi = anulat (clientul se reaboneaza la pornire)
INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (pg_temp.g('k1')::bigint, 'c313a000-0000-4000-8000-000000000002', 'cheie noua');
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.fn_chat_push_preia(gen_random_uuid(), 200, repeat('Q', 87))), '0', 'P cheie VAPID noua: nimic de trimis cu cheia veche');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT string_agg(DISTINCT q.stare || '/' || q.rezultat, ',') FROM public.chat_push_coada q JOIN public.chat_messages m ON m.id = q.mesaj_id WHERE m.content = 'cheie noua'),
  'anulat/cheie_veche', 'P cheie veche: anulat');
-- 5 incercari = esuat
INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (pg_temp.g('k1')::bigint, 'c313a000-0000-4000-8000-000000000002', 'obosit');
UPDATE public.chat_push_coada q SET incercari = 5 FROM public.chat_messages m WHERE m.id = q.mesaj_id AND m.content = 'obosit';
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.fn_chat_push_preia(gen_random_uuid(), 200, repeat('K', 87))), '0', 'P 5 incercari: nu se mai trimite');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT string_agg(DISTINCT q.stare || '/' || q.rezultat, ',') FROM public.chat_push_coada q JOIN public.chat_messages m ON m.id = q.mesaj_id WHERE m.content = 'obosit'),
  'esuat/prea_multe_incercari', 'P 5 incercari: esuat');
-- abonament expirat dupa punerea in coada = anulat la preluare
INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (pg_temp.g('k1')::bigint, 'c313a000-0000-4000-8000-000000000002', 'expira intre timp');
UPDATE public.chat_push_abonamente SET expirat_la = now() WHERE id = pg_temp.g('b1')::bigint;
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.tine('tok3', gen_random_uuid()::text);
SELECT pg_temp.egal((SELECT string_agg(right(x.ab_endpoint, 4), ',') FROM public.fn_chat_push_preia(pg_temp.g('tok3')::uuid, 200, repeat('K', 87)) x), 'a-B2', 'P abonament expirat intre timp: doar celalalt dispozitiv');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT q.stare || '/' || q.rezultat FROM public.chat_push_coada q JOIN public.chat_messages m ON m.id = q.mesaj_id WHERE m.content = 'expira intre timp' AND q.abonament_id = pg_temp.g('b1')::bigint),
  'anulat/abonament_expirat', 'P abonament expirat intre timp: anulat');
UPDATE public.chat_push_abonamente SET expirat_la = NULL WHERE id = pg_temp.g('b1')::bigint;

-- ================================================================ R: rezultatele ============================================================
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.tine('qa', (SELECT min(coada_id)::text FROM t_lot1 WHERE coada_id <> (SELECT min(coada_id) FROM t_lot1)));
SELECT pg_temp.tine('qb', (SELECT min(coada_id)::text FROM t_lot1 WHERE coada_id > pg_temp.g('qa')::bigint));
SELECT pg_temp.tine('qc', (SELECT min(coada_id)::text FROM t_lot1 WHERE coada_id > pg_temp.g('qb')::bigint));
SELECT pg_temp.tine('qd', (SELECT min(coada_id)::text FROM t_lot1 WHERE coada_id > pg_temp.g('qc')::bigint));
SELECT pg_temp.egal(pg_temp.v(format($$SELECT public.fn_chat_push_rezultate(gen_random_uuid(), '[{"id": %s, "rezultat": "trimis"}]')::text$$, pg_temp.g('qa'))), '0', 'R alt token: nimic atins (CAS)');
SELECT pg_temp.egal(pg_temp.v(format($$SELECT public.fn_chat_push_rezultate(%L, '[{"id": %s, "rezultat": "trimis", "cod": "http_201"}, {"id": %s, "rezultat": "reia", "cod": "http_503"},
  {"id": %s, "rezultat": "reia", "cod": "http_429", "reia_dupa_s": 900}, {"id": %s, "rezultat": "esuat", "cod": "http_400"}, {"id": "x"}, 5, {"id": 1, "rezultat": "sters"}]')::text$$,
  pg_temp.g('tok1'), pg_temp.g('qa'), pg_temp.g('qb'), pg_temp.g('qc'), pg_temp.g('qd'))), '4', 'R lotul: 4 aplicate, elementele invalide sarite');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT q.stare || '/' || q.rezultat || '/' || (q.terminat_la IS NOT NULL)::text || '/' || (q.token IS NULL)::text FROM public.chat_push_coada q WHERE q.id = pg_temp.g('qa')::bigint), 'trimis/http_201/true/true', 'R trimis');
SELECT pg_temp.egal((SELECT q.stare || '/' || q.rezultat || '/' || (q.urmatoarea_la BETWEEN now() + interval '29 seconds' AND now() + interval '31 seconds')::text FROM public.chat_push_coada q WHERE q.id = pg_temp.g('qb')::bigint),
  'de_trimis/http_503/true', 'R 5xx: din nou de trimis, peste 30 s (incercarea 1)');
SELECT pg_temp.egal((SELECT q.stare || '/' || (q.urmatoarea_la BETWEEN now() + interval '899 seconds' AND now() + interval '901 seconds')::text FROM public.chat_push_coada q WHERE q.id = pg_temp.g('qc')::bigint),
  'de_trimis/true', 'R 429 cu Retry-After 900: peste 900 s');
SELECT pg_temp.egal((SELECT q.stare || '/' || q.rezultat FROM public.chat_push_coada q WHERE q.id = pg_temp.g('qd')::bigint), 'esuat/http_400', 'R alt 4xx: esuat');
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.v(format($$SELECT public.fn_chat_push_rezultate(%L, '[{"id": %s, "rezultat": "trimis"}]')::text$$, pg_temp.g('tok1'), pg_temp.g('qa'))), '0', 'R al doilea rezultat pe acelasi rand: 0 (idempotent)');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_rezultate(gen_random_uuid(), '{"id": 1}')$$), 'PT400', 'R obiect in loc de lista: refuzat');
-- reluarea la a 5-a incercare = esuat
SELECT pg_temp.ca(NULL, 'postgres');
UPDATE public.chat_push_coada SET incercari = 5 WHERE id = (SELECT min(coada_id) FROM t_lot1);
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.v(format($$SELECT public.fn_chat_push_rezultate(%L, '[{"id": %s, "rezultat": "reia", "cod": "timeout"}]')::text$$, pg_temp.g('tok2'), (SELECT min(coada_id) FROM t_lot1))), '1', 'R reluare la incercarea 5: aplicata');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT q.stare || '/' || q.rezultat FROM public.chat_push_coada q WHERE q.id = (SELECT min(coada_id) FROM t_lot1)), 'esuat/timeout', 'R reluare la incercarea 5: esuat');
-- 410: abonamentul marcat expirat, sarcina esuata
SELECT pg_temp.tine('qe', (SELECT q.id::text FROM public.chat_push_coada q JOIN public.chat_messages m ON m.id = q.mesaj_id WHERE m.content = 'expira intre timp' AND q.abonament_id = pg_temp.g('b2')::bigint));
SELECT pg_temp.tine('ab_e', pg_temp.g('b2'));
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.v(format($$SELECT public.fn_chat_push_rezultate(%L, '[{"id": %s, "rezultat": "abonament_expirat", "cod": "http_410"}]')::text$$, pg_temp.g('tok3'), pg_temp.g('qe'))), '1', 'R 410 aplicat');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT q.stare || '/' || q.rezultat || '/' || (a.expirat_la IS NOT NULL)::text FROM public.chat_push_coada q JOIN public.chat_push_abonamente a ON a.id = q.abonament_id WHERE q.id = pg_temp.g('qe')::bigint),
  'esuat/abonament_expirat/true', 'R 410: sarcina esuata (abonament_expirat), abonamentul marcat expirat');

-- ================================================================ L: plasa ============================================================
SELECT pg_temp.tine('r4', pg_temp.reper()::text);
SELECT pg_temp.egal(public.fn_chat_push_plasa()::text, '0', 'L nimic de trimis acum (reluarile sunt in viitor)');
SELECT pg_temp.egal(pg_temp.apeluri(pg_temp.g('r4')::bigint), '0:-:-', 'L fara nimic de trimis: niciun apel');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_abonamente WHERE id = pg_temp.g('ab_e')::bigint), '0', 'L abonamentul expirat sters');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_abonamente WHERE id IN (pg_temp.g('e1')::bigint, pg_temp.g('h1')::bigint)), '0', 'L abonamentele contului blocat si ale celui sters: sterse (dezlegare)');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_abonamente WHERE id IN (pg_temp.g('b1')::bigint, pg_temp.g('f1')::bigint, pg_temp.g('o1')::bigint)), '3', 'L abonamentele active raman');
UPDATE public.chat_push_coada SET urmatoarea_la = now() WHERE id = pg_temp.g('qb')::bigint;
UPDATE public.chat_push_coada SET terminat_la = now() - interval '4 days' WHERE id = pg_temp.g('qd')::bigint;
UPDATE public.chat_push_coada SET creat_la = now() - interval '2 days' WHERE id = pg_temp.g('qc')::bigint;
SELECT pg_temp.tine('r5', pg_temp.reper()::text);
SELECT pg_temp.egal(public.fn_chat_push_plasa()::text, '1', 'L o sarcina de trimis');
SELECT pg_temp.egal(pg_temp.apeluri(pg_temp.g('r5')::bigint), '1:secret_ok:plasa', 'L un apel spre edge, mod "plasa"');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_coada WHERE id IN (pg_temp.g('qd')::bigint, pg_temp.g('qc')::bigint)), '0', 'L curatenie: terminate > 3 zile si netrimise > 1 zi sterse');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_coada WHERE id = (SELECT min(coada_id) FROM t_lot1)), '1', 'L curatenie: cele terminate recent raman (abonament activ)');
-- 404 / 410 cand abonamentul era ocupat (marcajul n-a putut fi pus): sarcina 'esuat / abonament_expirat' ajunge ca dovada; un abonament
-- reinnoit dupa ea ramane; alt esec (400) nu sterge; un abonament doar marcat expirat (fara sarcini) se sterge
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.tine('l2a', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-L2a', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$));
SELECT pg_temp.tine('l2b', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-L2b', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$));
SELECT pg_temp.tine('l2c', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-L2c', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$));
SELECT pg_temp.tine('l2d', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-L2d', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$));
SELECT pg_temp.ca(NULL, 'postgres');
INSERT INTO public.chat_push_coada (mesaj_id, abonament_id, stare, rezultat, terminat_la) VALUES
  (pg_temp.g('m1')::bigint, pg_temp.g('l2a')::bigint, 'esuat', 'abonament_expirat', now() - interval '1 minute'),
  (pg_temp.g('m1')::bigint, pg_temp.g('l2b')::bigint, 'esuat', 'http_400', now() - interval '1 minute'),
  (pg_temp.g('m1')::bigint, pg_temp.g('l2c')::bigint, 'esuat', 'abonament_expirat', now() - interval '1 minute');
UPDATE public.chat_push_abonamente SET actualizat_la = now() - interval '10 minutes' WHERE id IN (pg_temp.g('l2a')::bigint, pg_temp.g('l2b')::bigint);
UPDATE public.chat_push_abonamente SET expirat_la = now() WHERE id = pg_temp.g('l2d')::bigint;
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_abonamente WHERE id IN (pg_temp.g('l2a')::bigint, pg_temp.g('l2b')::bigint, pg_temp.g('l2c')::bigint) AND expirat_la IS NULL), '3',
  'L2 pregatire: trei abonamente nemarcate');
SELECT public.fn_chat_push_plasa();
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_abonamente WHERE id = pg_temp.g('l2a')::bigint), '0', 'L2 410 inregistrat, abonament nereinnoit dupa el: sters de plasa');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_abonamente WHERE id = pg_temp.g('l2b')::bigint), '1', 'L2 alt esec (400): abonamentul ramane');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_abonamente WHERE id = pg_temp.g('l2c')::bigint), '1', 'L2 abonament reinnoit dupa 410: ramane');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_abonamente WHERE id = pg_temp.g('l2d')::bigint), '0', 'L2 abonament marcat expirat (fara sarcini): sters de plasa');
-- L3 (constatarea r2): abonament SARIT de plasa (pe clona: blocat de alta sesiune, SKIP LOCKED; aici, intr-o singura sesiune, un trigger de
-- proba BEFORE DELETE care refuza in tacere stergerea lui) cu o dovada 404 / 410 mai veche de 3 zile: dovada ramane; dupa ce abonamentul nu
-- mai e sarit, plasa il sterge pe baza ei. Trigger-ul e doar in tranzactia testului (ROLLBACK la final).
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.tine('l3', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-L3', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$));
SELECT pg_temp.ca(NULL, 'postgres');
CREATE FUNCTION pg_temp.t313a_sare() RETURNS trigger LANGUAGE plpgsql AS $t$
BEGIN
  IF OLD.id::text = current_setting('c313a.sare', true) THEN RETURN NULL; END IF;
  RETURN OLD;
END $t$;
CREATE TRIGGER t313a_sare BEFORE DELETE ON public.chat_push_abonamente FOR EACH ROW EXECUTE FUNCTION pg_temp.t313a_sare();
SELECT set_config('c313a.sare', pg_temp.g('l3'), true);
UPDATE public.chat_push_abonamente SET actualizat_la = now() - interval '5 days' WHERE id = pg_temp.g('l3')::bigint;
INSERT INTO public.chat_push_coada (mesaj_id, abonament_id, stare, rezultat, terminat_la) VALUES
  (pg_temp.g('m1')::bigint, pg_temp.g('l3')::bigint, 'esuat', 'abonament_expirat', now() - interval '4 days');
SELECT public.fn_chat_push_plasa();
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_abonamente WHERE id = pg_temp.g('l3')::bigint)
  || '/' || (SELECT count(*)::text FROM public.chat_push_coada WHERE abonament_id = pg_temp.g('l3')::bigint AND stare = 'esuat' AND rezultat = 'abonament_expirat'),
  '1/1', 'L3 abonament sarit de plasa: dovada 404 / 410 de 4 zile ramane in coada');
SELECT set_config('c313a.sare', '', true);
SELECT public.fn_chat_push_plasa();
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_abonamente WHERE id = pg_temp.g('l3')::bigint)
  || '/' || (SELECT count(*)::text FROM public.chat_push_coada WHERE abonament_id = pg_temp.g('l3')::bigint),
  '0/0', 'L3 la rularea urmatoare: abonamentul sters pe baza dovezii (dovada pleaca odata cu el)');
DROP TRIGGER t313a_sare ON public.chat_push_abonamente;

-- ================================================================ X: proba ============================================================
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000003', 'authenticated');
-- versiunea de dinaintea probei, mai veche (testul e o singura tranzactie: now() nu avanseaza, iar reabonarea de mai jos trebuie sa dea alta)
SELECT pg_temp.ca(NULL, 'postgres');
UPDATE public.chat_push_abonamente SET actualizat_la = now() - interval '1 minute' WHERE id = pg_temp.g('b1')::bigint;
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.tine('px', pg_temp.v($$SELECT ab_id::text || '/' || ab_cheie || '|' || ab_versiune::text FROM public.fn_chat_push_proba('https://fcm.googleapis.com/fcm/send/test313a-B1')$$));
SELECT pg_temp.egal(split_part(pg_temp.g('px'), '|', 1), pg_temp.g('b1') || '/' || repeat('K', 87), 'X B: proba pe abonamentul lui');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_proba('https://fcm.googleapis.com/fcm/send/test313a-B1')$$), 'PT429', 'X B: a doua proba in 30 s refuzata');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_proba('https://fcm.googleapis.com/fcm/send/test313a-F1')$$), 'PT404', 'X B: abonamentul altcuiva = inexistent');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_proba('https://fcm.googleapis.com/fcm/send/test313a-B1')$$), '42501', 'X anon refuzat');
-- proba a primit 404 / 410: fn_chat_push_proba_expirat marcheaza DOAR abonamentul omului si DOAR versiunea testata
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT actualizat_la::text FROM public.chat_push_abonamente WHERE id = pg_temp.g('b1')::bigint), split_part(pg_temp.g('px'), '|', 2),
  'X proba intoarce versiunea abonamentului (actualizat_la)');
SELECT pg_temp.tine('f1v', (SELECT actualizat_la::text FROM public.chat_push_abonamente WHERE id = pg_temp.g('f1')::bigint));
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.v(format($$SELECT public.fn_chat_push_proba_expirat(%s, %L)::text$$, pg_temp.g('f1'), pg_temp.g('f1v'))), 'false', 'X proba_expirat pe abonamentul altuia: nimic');
SELECT pg_temp.egal(pg_temp.v(format($$SELECT public.fn_chat_push_proba_expirat(%s, '2001-01-01 00:00:00+00')::text$$, pg_temp.g('b1'))), 'false', 'X proba_expirat cu alta versiune: nimic');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_proba_expirat(NULL, now())$$), 'PT400', 'X proba_expirat fara id: refuzata');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.st(format($$SELECT public.fn_chat_push_proba_expirat(%s, %L)$$, pg_temp.g('b1'), split_part(pg_temp.g('px'), '|', 2))), '42501', 'X proba_expirat: anon refuzat');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_abonamente WHERE id IN (pg_temp.g('b1')::bigint, pg_temp.g('f1')::bigint) AND expirat_la IS NULL), '2',
  'X dupa incercarile refuzate: niciun abonament marcat');
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.v(format($$SELECT public.fn_chat_push_proba_expirat(%s, %L)::text$$, pg_temp.g('b1'), split_part(pg_temp.g('px'), '|', 2))), 'true', 'X proba_expirat pe abonamentul lui, versiunea testata: marcat');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT (expirat_la IS NOT NULL)::text FROM public.chat_push_abonamente WHERE id = pg_temp.g('b1')::bigint), 'true', 'X B1 marcat expirat (plasa il sterge)');
-- reabonarea (versiune noua) il readuce; versiunea veche nu-l mai poate marca
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-B1', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$), pg_temp.g('b1'), 'X B1 reabonat (acelasi rand)');
SELECT pg_temp.egal(pg_temp.v(format($$SELECT public.fn_chat_push_proba_expirat(%s, %L)::text$$, pg_temp.g('b1'), split_part(pg_temp.g('px'), '|', 2))), 'false', 'X proba_expirat cu versiunea de dinaintea reabonarii: nimic');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT (expirat_la IS NULL)::text FROM public.chat_push_abonamente WHERE id = pg_temp.g('b1')::bigint), 'true', 'X B1 reabonat ramane activ');
-- dezlegarea la iesirea din cont: clientul sterge abonamentul lui; o stergere fara filtru (fara WHERE: doar politica de stergere decide) atinge
-- DOAR randurile lui
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.tine('altii', (SELECT count(*)::text FROM public.chat_push_abonamente WHERE user_id <> 'c313a000-0000-4000-8000-000000000004'));
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000004', 'authenticated');
SELECT pg_temp.egal(pg_temp.nr($$DELETE FROM public.chat_push_abonamente$$), '1', 'X C sterge fara filtru: doar abonamentul lui');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_abonamente WHERE user_id <> 'c313a000-0000-4000-8000-000000000004'), pg_temp.g('altii'), 'X abonamentele celorlalti neatinse');

-- ================================================================ A2: endpoint mutat la alt cont ============================================================
SELECT pg_temp.ca(NULL, 'postgres');
INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (pg_temp.g('k1')::bigint, 'c313a000-0000-4000-8000-000000000002', 'pentru B, inainte de schimbarea contului');
SELECT pg_temp.ok((SELECT count(*) FROM public.chat_push_coada WHERE abonament_id = pg_temp.g('b1')::bigint AND stare = 'de_trimis') >= 1, 'A2 B1 are sarcini de trimis');
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000007', 'authenticated');
SELECT pg_temp.tine('f_pe_b1', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-B1', repeat('D', 87), repeat('d', 22), repeat('K', 87))::text$$));
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.ok(pg_temp.g('f_pe_b1') <> pg_temp.g('b1'), 'A2 acelasi browser, alt cont: rand nou');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_coada WHERE abonament_id = pg_temp.g('b1')::bigint), '0', 'A2 sarcinile vechi (ale lui B) au disparut cu randul vechi');
SELECT pg_temp.egal((SELECT user_id::text FROM public.chat_push_abonamente WHERE endpoint = 'https://fcm.googleapis.com/fcm/send/test313a-B1'), 'c313a000-0000-4000-8000-000000000007', 'A2 endpoint-ul e acum al lui F');

-- ================================================================ P2: lot scurt = nimic de trimis; verificarea chiar inainte de trimitere =====
-- un chat nou cu A (autor) si B (un singur dispozitiv); celelalte sarcini scadente se pun deoparte (in aceeasi tranzactie)
SELECT pg_temp.ca(NULL, 'postgres');
DELETE FROM public.chat_push_abonamente WHERE user_id = 'c313a000-0000-4000-8000-000000000003';
UPDATE public.chat_push_coada q SET urmatoarea_la = now() + interval '1 year' WHERE q.stare = 'de_trimis';
WITH x AS (INSERT INTO public.internal_chats (name, chat_type, created_by) VALUES ('TEST-CHAT-313A-lot', 'group', 'c313a000-0000-4000-8000-000000000002') RETURNING id) SELECT pg_temp.tine('k4', (SELECT id::text FROM x));
INSERT INTO public.chat_members (chat_id, user_id, member_role) SELECT pg_temp.g('k4')::bigint, u::uuid, 'member'
  FROM unnest(ARRAY['c313a000-0000-4000-8000-000000000002', 'c313a000-0000-4000-8000-000000000003']) u;
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.tine('p2', pg_temp.v($$SELECT public.fn_chat_push_aboneaza('https://fcm.googleapis.com/fcm/send/test313a-P2', repeat('A', 87), repeat('a', 22), repeat('K', 87))::text$$));
SELECT pg_temp.ca(NULL, 'postgres');
-- 55 de mesaje (primele in ordinea cozii) sterse inainte de trimitere, apoi unul bun
INSERT INTO public.chat_messages (chat_id, sender_id, content) SELECT pg_temp.g('k4')::bigint, 'c313a000-0000-4000-8000-000000000002', 'p2 ' || lpad(i::text, 2, '0') FROM generate_series(1, 55) i;
INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (pg_temp.g('k4')::bigint, 'c313a000-0000-4000-8000-000000000002', 'p2 bun');
UPDATE public.chat_messages SET deleted = true WHERE chat_id = pg_temp.g('k4')::bigint AND content <> 'p2 bun';
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_coada WHERE abonament_id = pg_temp.g('p2')::bigint AND stare = 'de_trimis'), '56', 'P2 pregatire: 56 de sarcini de trimis');
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.tine('tok5', gen_random_uuid()::text);
CREATE TEMP TABLE t_lot5 ON COMMIT DROP AS SELECT * FROM public.fn_chat_push_preia(pg_temp.g('tok5')::uuid, 50, repeat('K', 87));
GRANT SELECT ON t_lot5 TO postgres;
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT string_agg(m.content, ',') FROM t_lot5 x JOIN public.chat_messages m ON m.id = (x.continut ->> 'm')::bigint), 'p2 bun',
  'P2 primele 55 de sarcini (mesaje sterse) nu ascund sarcina buna: e in lotul de 50');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_push_coada WHERE abonament_id = pg_temp.g('p2')::bigint AND stare = 'anulat' AND rezultat = 'mesaj_sters'), '55',
  'P2 toate cele 55 inchise la preluare (nu doar primele 50): un lot scurt = nimic scadent ramas');
SELECT pg_temp.tine('q5', (SELECT coada_id::text FROM t_lot5));
-- verificarea dinaintea trimiterii (edge-ul, cand are loc pentru cerere)
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_push_verifica(NULL, 1, repeat('K', 87))$$), 'PT400', 'P2 verifica fara token refuzata');
SELECT pg_temp.egal(pg_temp.v(format($$SELECT public.fn_chat_push_verifica(gen_random_uuid(), %s, repeat('K', 87))::text$$, pg_temp.g('q5'))), 'false', 'P2 verifica cu alt token: false (nu e a acestei rulari)');
SELECT pg_temp.egal(pg_temp.v(format($$SELECT public.fn_chat_push_verifica(%L, %s, repeat('K', 87))::text$$, pg_temp.g('tok5'), pg_temp.g('q5'))), 'true', 'P2 verifica: inca de trimis');
SELECT pg_temp.egal(pg_temp.v(format($$SELECT public.fn_chat_push_verifica(%L, %s, repeat('Q', 87))::text$$, pg_temp.g('tok5'), pg_temp.g('q5'))), 'false', 'P2 verifica cu cheia VAPID schimbata: false');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT q.stare || '/' || q.rezultat FROM public.chat_push_coada q WHERE q.id = pg_temp.g('q5')::bigint), 'anulat/cheie_veche', 'P2 cheia schimbata intre preluare si trimitere: anulat');
-- mesaj sters intre preluare si trimitere
INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (pg_temp.g('k4')::bigint, 'c313a000-0000-4000-8000-000000000002', 'p2 sters dupa preluare');
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.tine('tok6', gen_random_uuid()::text);
SELECT pg_temp.tine('q6', (SELECT string_agg(x.coada_id::text, ',') FROM public.fn_chat_push_preia(pg_temp.g('tok6')::uuid, 50, repeat('K', 87)) x));
SELECT pg_temp.ca(NULL, 'postgres');
UPDATE public.chat_messages SET deleted = true WHERE content = 'p2 sters dupa preluare';
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.v(format($$SELECT public.fn_chat_push_verifica(%L, %s, repeat('K', 87))::text$$, pg_temp.g('tok6'), pg_temp.g('q6'))), 'false', 'P2 mesaj sters dupa preluare: verifica = false (nu se mai trimite)');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT q.stare || '/' || q.rezultat || '/' || (q.token IS NULL)::text FROM public.chat_push_coada q WHERE q.id = pg_temp.g('q6')::bigint), 'anulat/mesaj_sters/true', 'P2 mesaj sters dupa preluare: anulat');
-- destinatarul iese intre preluare si trimitere
INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (pg_temp.g('k4')::bigint, 'c313a000-0000-4000-8000-000000000002', 'p2 iese');
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.tine('tok7', gen_random_uuid()::text);
SELECT pg_temp.tine('q7', (SELECT string_agg(x.coada_id::text, ',') FROM public.fn_chat_push_preia(pg_temp.g('tok7')::uuid, 50, repeat('K', 87)) x));
SELECT pg_temp.ca(NULL, 'postgres');
DELETE FROM public.chat_members WHERE chat_id = pg_temp.g('k4')::bigint AND user_id = 'c313a000-0000-4000-8000-000000000003';
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.v(format($$SELECT public.fn_chat_push_verifica(%L, %s, repeat('K', 87))::text$$, pg_temp.g('tok7'), pg_temp.g('q7'))), 'false', 'P2 destinatarul a iesit dupa preluare: verifica = false');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT q.stare || '/' || q.rezultat FROM public.chat_push_coada q WHERE q.id = pg_temp.g('q7')::bigint), 'anulat/nu_mai_e_destinatar', 'P2 destinatarul a iesit: anulat');

-- ================================================================ N: necitite + prenume ============================================================
SELECT pg_temp.ca('c313a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.tine('n_total', pg_temp.v($$SELECT public.fn_chat_total_unread()::text$$));
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(public.fn_chat_push_necitite('c313a000-0000-4000-8000-000000000003')::text, pg_temp.g('n_total'), 'N necititele lui B = fn_chat_total_unread vazut de B');
UPDATE public.chat_members SET muted = true WHERE chat_id = pg_temp.g('k1')::bigint AND user_id = 'c313a000-0000-4000-8000-000000000003';
SELECT pg_temp.egal(public.fn_chat_push_necitite('c313a000-0000-4000-8000-000000000003')::text, '0', 'N chat "fara sunet" nu intra');
SELECT pg_temp.egal(public.fn_chat_push_prenume('POPESCU  ION MIHAI'), 'ION MIHAI', 'N prenume: dupa primul cuvant, spatii comprimate');
SELECT pg_temp.egal(public.fn_chat_push_prenume('MARIA'), 'MARIA', 'N prenume: un singur cuvant');
SELECT pg_temp.egal(public.fn_chat_push_prenume('   '), 'un coleg', 'N prenume: gol');
SELECT pg_temp.egal(public.fn_chat_push_prenume(NULL), 'un coleg', 'N prenume: NULL');

-- ================================================================ verdict =======================================================================
DO $verdict$
BEGIN
  RAISE NOTICE 'TEST 20270313a: verificari=% esec=%', current_setting('t.n'), current_setting('t.esec');
  IF current_setting('t.esec')::int <> 0 OR current_setting('t.n')::int < 80 THEN
    RAISE EXCEPTION 'TEST 20270313a: ESEC (% din % verificari)', current_setting('t.esec'), current_setting('t.n');
  END IF;
END $verdict$;
ROLLBACK;
