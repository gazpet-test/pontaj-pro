-- Proba migrarii 20270312a (Chat Web Gazpet, baza de date): ca rolurile reale (authenticated cu JWT - sub in request.jwt.claim.sub SI in claims -,
--   anon, service_role, postgres), pe o baza cu 20270312a APLICATA: clona (PostgreSQL 17) sau proba locala PGlite (supabase/tests/pglite/20270312a_chat_web_local.mjs).
-- DOAR PE CLONA / LOCAL. O singura tranzactie terminata cu ROLLBACK: niciun rand nu ramane (secventele avanseaza, ca la orice
--   tranzactie anulata; gaurile in id-uri sunt normale). Date SINTETICE: conturi noi (auth.users + profiles,
--   e-mailuri @example.invalid, id-uri c312a000-*), chat-uri noi (nume TEST-CHAT-312A-*), mesaje si fisiere in ele; filtrele citesc doar
--   id-urile sintetice (nicio citire de date reale).
-- Fara meta-comenzi psql (acelasi fisier ruleaza si in proba locala). Rulare pe clona, ca postgres:
--   psql -X -v ON_ERROR_STOP=1 -c "SET clona.da = 'da'" -f supabase/tests/20270312a_chat_web.test.sql
--   Rezultatul = linii NOTICE "OK  ..." / "NU  ..." si ultima "TEST 20270312a: verificari=<n> esec=<m>"; cu esec > 0 fisierul se opreste cu eroare.
-- Asteptarile sunt scrise de mana, din contract (docs/chat/CHAT_WEB.md), nu din cod (L25):
--   R  fn_chat_creeaza: anon / fara JWT / service_role / creator blocat = 42501; nume, descriere, emoji, lista invalide = PT400 si nimic creat;
--      membri blocati / stersi / fara profil / inexistenti = PT400; 200 cu tot cu creatorul trece, 201 nu; lista deduplicata, fara creator.
--   M  mesaje: client_id dublu = 23505 (alt expeditor cu aceeasi cheie trece); nemembru / alt expeditor = 42501; raspuns in alt chat = 23503;
--      id / created_at / deleted alese de client = 42501; editarea pune edited_at = acum; chat / autor / cheie / citat neschimbabile; mesajul
--      altcuiva = 0 randuri; vizibilitate membru / nemembru / owner / anon; stergerea citatului = reply_to_id NULL; owner-ul modereaza.
--   B  membri: fara autopromovare, fara last_read_at direct, fara mutare; muted doar propriul; adminul promoveaza / retrogradeaza, nu atinge
--      setarile altuia; fara auto-adaugare (si pe chat gol); adminul adauga doar conturi active; plafonul de 200; vizibilitate.
--   C  crearea directa a unui chat: doar owner-ul, cu created_by = el.
--   K  fn_chat_mark_read: nu merge inapoi; nemembru / anon / fara JWT = 42501.
--   V  v_chat_list: necititele = mesajele altora, nesterse, dupa last_read_at.
--   S  Storage chat-imagini: caile bune / rele la incarcare, citire pe roluri, stergere doar de autor, fara modificare / mutare, o politica
--      permisiva larga NU deschide bucket-ul, alt bucket neatins, limitele bucket-ului.
BEGIN ISOLATION LEVEL READ COMMITTED;
SELECT set_config('t.n', '0', true), set_config('t.esec', '0', true);
DO $garda$
BEGIN
  IF current_setting('clona.da', true) IS DISTINCT FROM 'da' THEN
    RAISE EXCEPTION 'TEST 20270312a: doar pe clona / local (SET clona.da = da inainte); nimic schimbat';
  END IF;
  IF current_user IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION 'TEST 20270312a: ruleaza ca postgres'; END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION 'TEST 20270312a: cere PostgreSQL 17 (ca productia)'; END IF;
  IF to_regprocedure('public.fn_chat_creeaza(text,text,text,uuid[])') IS NULL OR to_regprocedure('public.fn_chat_imagine_permis(text,text,text)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.chat_messages'::regclass AND attname = 'client_id' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'TEST 20270312a: 20270312a nu e aplicata';
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id::text LIKE 'c312a000-%') OR EXISTS (SELECT 1 FROM public.profiles WHERE id::text LIKE 'c312a000-%')
     OR EXISTS (SELECT 1 FROM public.internal_chats WHERE name LIKE 'TEST-CHAT-312A-%')
     OR EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'test-312a-alt')
     OR EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'storage.objects'::regclass AND polname LIKE 'test_312a%') THEN
    RAISE EXCEPTION 'TEST 20270312a: datele sintetice exista deja (alta rulare neterminata?)';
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
-- SQLSTATE-ul unei instructiuni ('00000' = a trecut; efectele unei instructiuni reusite raman)
CREATE FUNCTION pg_temp.st(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN EXECUTE p_sql; RETURN '00000'; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $f$;
-- valoarea (text) a unei interogari cu o coloana; eroarea = 'EROARE <sqlstate>'
CREATE FUNCTION pg_temp.v(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE r text; BEGIN EXECUTE p_sql INTO r; RETURN r; EXCEPTION WHEN OTHERS THEN RETURN 'EROARE ' || SQLSTATE; END $f$;
-- numarul de randuri atinse de o instructiune (eroarea = 'EROARE <sqlstate>')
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
-- valorile tinute intre pasi (id-uri de chat / mesaje)
CREATE FUNCTION pg_temp.g(p_k text) RETURNS text LANGUAGE sql AS $f$ SELECT current_setting('t.' || p_k) $f$;
CREATE FUNCTION pg_temp.tine(p_k text, p_v text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  IF p_v IS NULL OR p_v LIKE 'EROARE%' THEN RAISE EXCEPTION 'TEST 20270312a: pasul de pregatire % a esuat: %', p_k, coalesce(p_v, 'NULL'); END IF;
  PERFORM set_config('t.' || p_k, p_v, true); RETURN p_v;
END $f$;
-- lacatul consultativ al membrilor unui chat ('chat.membri:<id>'), tinut de sesiunea curenta: 1 = luat, 0 = nu
CREATE FUNCTION pg_temp.lacat(p_chat text) RETURNS text LANGUAGE sql AS $f$
  SELECT count(*)::text FROM pg_locks l WHERE l.locktype = 'advisory' AND l.pid = pg_backend_pid() AND l.granted AND l.objsubid = 1
     AND ((l.classid::bigint << 32) | l.objid::bigint) = hashtextextended('chat.membri:' || p_chat, 0)
$f$;
GRANT EXECUTE ON FUNCTION pg_temp.ca(uuid, text), pg_temp.st(text), pg_temp.v(text), pg_temp.nr(text), pg_temp.ok(boolean, text),
  pg_temp.egal(text, text, text), pg_temp.g(text), pg_temp.tine(text, text), pg_temp.lacat(text) TO authenticated, anon, service_role;

-- --- conturi sintetice ----------------------------------------------------------------------------------------------------------------------
-- OW owner, A admin, M membru, N nemembru, BAN blocat, DEL sters, NOP fara profil; 205 conturi active pentru plafon (8001-*)
INSERT INTO auth.users (id, email) VALUES
  ('c312a000-0000-4000-8000-000000000001', 'c312a-ow@example.invalid'), ('c312a000-0000-4000-8000-000000000002', 'c312a-a@example.invalid'),
  ('c312a000-0000-4000-8000-000000000003', 'c312a-m@example.invalid'), ('c312a000-0000-4000-8000-000000000004', 'c312a-n@example.invalid'),
  ('c312a000-0000-4000-8000-000000000005', 'c312a-ban@example.invalid'), ('c312a000-0000-4000-8000-000000000006', 'c312a-del@example.invalid'),
  ('c312a000-0000-4000-8000-000000000007', 'c312a-nop@example.invalid');
INSERT INTO auth.users (id, email)
  SELECT ('c312a000-0000-4000-8001-' || lpad(to_hex(i), 12, '0'))::uuid, 'c312a-x' || i || '@example.invalid' FROM generate_series(1, 205) i;
INSERT INTO public.profiles (id, email, name, role, is_owner)
  SELECT u.id, u.email, 'TEST 312A ' || right(u.id::text, 4), 'manager_santier', u.id = 'c312a000-0000-4000-8000-000000000001'
    FROM auth.users u WHERE u.id::text LIKE 'c312a000-%'
  ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name, role = EXCLUDED.role, is_owner = EXCLUDED.is_owner;
-- NOP: cont fara profil (un trigger al clonei l-ar fi putut crea)
DELETE FROM public.profiles WHERE id = 'c312a000-0000-4000-8000-000000000007';
UPDATE auth.users SET banned_until = '2999-12-31' WHERE id = 'c312a000-0000-4000-8000-000000000005';
UPDATE auth.users SET deleted_at = now() WHERE id = 'c312a000-0000-4000-8000-000000000006';
-- un cont blocat in trecut (banned_until < acum) e din nou activ
UPDATE auth.users SET banned_until = '2000-01-01' WHERE id = 'c312a000-0000-4000-8001-0000000000cd';
SELECT pg_temp.egal((SELECT count(*)::text FROM public.profiles WHERE id::text LIKE 'c312a000-%'), '211', 'pregatire: 211 profiluri sintetice (212 conturi, NOP fara profil)');

-- ================================================================ R: fn_chat_creeaza ============================================================
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_creeaza('TEST-CHAT-312A-anon', NULL, NULL, '{}')$$), '42501', 'R anon nu creeaza');
SELECT pg_temp.ca(NULL, 'authenticated');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_creeaza('TEST-CHAT-312A-farajwt', NULL, NULL, '{}')$$), '42501', 'R authenticated fara JWT');
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_creeaza('TEST-CHAT-312A-srv', NULL, NULL, '{}')$$), '42501', 'R service_role fara EXECUTE');
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000005', 'authenticated');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_creeaza('TEST-CHAT-312A-ban', NULL, NULL, '{}')$$), '42501', 'R creator blocat');
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000007', 'authenticated');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_creeaza('TEST-CHAT-312A-nop', NULL, NULL, '{}')$$), '42501', 'R creator fara profil');

SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_creeaza('   ', NULL, NULL, '{}')$$), 'PT400', 'R nume doar spatii');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_creeaza(NULL, NULL, NULL, '{}')$$), 'PT400', 'R nume NULL');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_creeaza(%L, NULL, NULL, %L)', 'TEST-CHAT-312A-' || repeat('n', 86), '{}')), 'PT400', 'R nume 101 caractere');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_creeaza(%L, %L, NULL, %L)', 'TEST-CHAT-312A-desc', repeat('d', 501), '{}')), 'PT400', 'R descriere 501');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_creeaza(%L, NULL, %L, %L)', 'TEST-CHAT-312A-emoji', repeat('e', 17), '{}')), 'PT400', 'R emoji 17 caractere');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_creeaza('TEST-CHAT-312A-l1', NULL, NULL, ARRAY['c312a000-0000-4000-8000-000000000003', NULL]::uuid[])$$), 'PT400', 'R NULL in lista');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_creeaza('TEST-CHAT-312A-l2', NULL, NULL, ARRAY['c312a000-0000-4000-8000-000000000005']::uuid[])$$), 'PT400', 'R membru blocat');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_creeaza('TEST-CHAT-312A-l3', NULL, NULL, ARRAY['c312a000-0000-4000-8000-000000000006']::uuid[])$$), 'PT400', 'R membru sters');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_creeaza('TEST-CHAT-312A-l4', NULL, NULL, ARRAY['c312a000-0000-4000-8000-000000000007']::uuid[])$$), 'PT400', 'R membru fara profil');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_creeaza('TEST-CHAT-312A-l5', NULL, NULL, ARRAY['c312a000-0000-4000-8000-00000000000f']::uuid[])$$), 'PT400', 'R membru inexistent');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_creeaza(%L, NULL, NULL, %L::uuid[])', 'TEST-CHAT-312A-l6',
  (SELECT array_agg('c312a000-0000-4000-8000-000000000003'::uuid) FROM generate_series(1, 1001)))), 'PT400', 'R lista de 1001 elemente');
-- 200 de membri cu tot cu creatorul (199 + A) trece; 201 nu
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_creeaza(%L, NULL, NULL, %L::uuid[])', 'TEST-CHAT-312A-201',
  (SELECT array_agg(('c312a000-0000-4000-8001-' || lpad(to_hex(i), 12, '0'))::uuid) FROM generate_series(1, 200) i))), 'PT400', 'R 201 de membri refuzat');
SELECT pg_temp.tine('c200', pg_temp.v(format('SELECT public.fn_chat_creeaza(%L, NULL, NULL, %L::uuid[])::text', 'TEST-CHAT-312A-200',
  (SELECT array_agg(('c312a000-0000-4000-8001-' || lpad(to_hex(i), 12, '0'))::uuid) FROM generate_series(1, 199) i))));
-- grupul de lucru: lista cu dubluri si cu creatorul, emoji gol, nume cu spatii la capete
SELECT pg_temp.tine('c1', pg_temp.v($$SELECT public.fn_chat_creeaza('  TEST-CHAT-312A-c1  ', '  descriere  ', '  ',
  ARRAY['c312a000-0000-4000-8000-000000000003', 'c312a000-0000-4000-8000-000000000003', 'c312a000-0000-4000-8000-000000000002']::uuid[])::text$$));
-- N isi face propriul grup (pentru raspunsul in alt chat si pentru fisiere)
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000004', 'authenticated');
SELECT pg_temp.tine('c2', pg_temp.v($$SELECT public.fn_chat_creeaza('TEST-CHAT-312A-c2', NULL, NULL, NULL)::text$$));
-- contul blocat in trecut e activ
SELECT pg_temp.ca('c312a000-0000-4000-8001-0000000000cd', 'authenticated');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_creeaza('TEST-CHAT-312A-exban', NULL, NULL, '{}')$$), '00000', 'R cont deblocat (banned_until trecut) creeaza');

SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.internal_chats WHERE name LIKE 'TEST-CHAT-312A-%' AND name NOT IN ('TEST-CHAT-312A-200', 'TEST-CHAT-312A-c1', 'TEST-CHAT-312A-c2', 'TEST-CHAT-312A-exban')),
  '0', 'R refuzurile nu au creat nimic');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_members WHERE chat_id = pg_temp.g('c200')::bigint), '200', 'R grupul de 200 are 200 de membri');
SELECT pg_temp.egal((SELECT name || '|' || coalesce(description, '-') || '|' || avatar_emoji || '|' || chat_type || '|' || is_general::text || '|' || created_by::text
                       FROM public.internal_chats WHERE id = pg_temp.g('c1')::bigint),
  'TEST-CHAT-312A-c1|descriere|💬|group|false|c312a000-0000-4000-8000-000000000002', 'R c1: nume / descriere taiate, emoji implicit, creatorul');
SELECT pg_temp.egal((SELECT string_agg(right(user_id::text, 2) || ':' || member_role, ',' ORDER BY user_id) FROM public.chat_members WHERE chat_id = pg_temp.g('c1')::bigint),
  '02:admin,03:member', 'R c1: creatorul admin, lista deduplicata, fara creatorul dublat');
SELECT pg_temp.egal((SELECT string_agg(right(user_id::text, 2) || ':' || member_role, ',') FROM public.chat_members WHERE chat_id = pg_temp.g('c2')::bigint),
  '04:admin', 'R c2: lista NULL = doar creatorul');

-- ================================================================ C: crearea directa a unui chat =================================================
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.st($$INSERT INTO public.internal_chats (name, created_by) VALUES ('TEST-CHAT-312A-direct', 'c312a000-0000-4000-8000-000000000002')$$), '42501', 'C neowner: insert direct refuzat');
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000001', 'authenticated');
SELECT pg_temp.egal(pg_temp.st($$INSERT INTO public.internal_chats (name, created_by) VALUES ('TEST-CHAT-312A-directx', 'c312a000-0000-4000-8000-000000000002')$$), '42501', 'C owner cu created_by altcuiva refuzat');
SELECT pg_temp.tine('c0', pg_temp.v($$INSERT INTO public.internal_chats (name, created_by) VALUES ('TEST-CHAT-312A-gol', 'c312a000-0000-4000-8000-000000000001') RETURNING id::text$$));
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_creeaza(%L, NULL, NULL, %L)', 'TEST-CHAT-312A-ow', '{}')), '00000', 'C owner creeaza si prin functie');
-- fluxul ecranului vechi (src/InternalChat.jsx): insert direct cu RETURNING, apoi creatorul ca admin - merge in continuare pentru owner
SELECT pg_temp.tine('cv', pg_temp.v($$INSERT INTO public.internal_chats (name, description, chat_type, is_general, avatar_emoji, created_by)
  VALUES ('TEST-CHAT-312A-vechi', NULL, 'group', false, '💬', 'c312a000-0000-4000-8000-000000000001') RETURNING id::text$$));
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_members (chat_id, user_id, member_role) VALUES (%s, %L, %L)', pg_temp.g('cv'), 'c312a000-0000-4000-8000-000000000001', 'admin')),
  '00000', 'C ecranul vechi: owner-ul se adauga admin in grupul creat direct');

-- ================================================================ B: membri =====================================================================
-- vizibilitate
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000004', 'authenticated');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.chat_members WHERE chat_id = %s', pg_temp.g('c1'))), '0', 'B nemembrul nu vede membrii c1');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.internal_chats WHERE id = %s', pg_temp.g('c1'))), '0', 'B nemembrul nu vede c1');
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000001', 'authenticated');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.chat_members WHERE chat_id = %s', pg_temp.g('c1'))), '2', 'B owner-ul vede membrii c1');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.chat_members WHERE chat_id = %s', pg_temp.g('c1'))), '0', 'B anon nu vede membrii');
-- auto-adaugare: in c1 si pe chat-ul gol
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000004', 'authenticated');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_members (chat_id, user_id) VALUES (%s, %L)', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000004')), '42501', 'B nemembrul nu se adauga singur');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_members (chat_id, user_id, member_role) VALUES (%s, %L, %L)', pg_temp.g('c0'), 'c312a000-0000-4000-8000-000000000004', 'admin')), '42501', 'B fara auto-adaugare pe chat gol');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_membru_nou_verifica(%s, %L)', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000004')), '42501', 'B verificarea chemata direct de nemembru');
-- membrul
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_members SET member_role = %L WHERE chat_id = %s AND user_id = %L', 'admin', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003')), 'EROARE 42501', 'B membrul nu se promoveaza');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_members SET last_read_at = %L WHERE chat_id = %s AND user_id = %L', '2999-01-01', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003')), 'EROARE 42501', 'B membrul nu scrie last_read_at');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_members SET chat_id = %s WHERE chat_id = %s AND user_id = %L', pg_temp.g('c2'), pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003')), 'EROARE 42501', 'B membrul nu se muta in alt chat');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_members SET joined_at = %L WHERE chat_id = %s AND user_id = %L', '2000-01-01', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003')), 'EROARE 42501', 'B membrul nu-si schimba data intrarii');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_members SET muted = true WHERE chat_id = %s AND user_id = %L', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003')), '1', 'B membrul isi pune sunetul pe mut');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_members (chat_id, user_id) VALUES (%s, %L)', pg_temp.g('c1'), 'c312a000-0000-4000-8001-000000000001')), '42501', 'B membrul simplu nu adauga');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_membru_nou_verifica(%s, %L)', pg_temp.g('c1'), 'c312a000-0000-4000-8001-000000000001')), '42501', 'B verificarea chemata direct de un membru simplu');
-- adminul
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.lacat(pg_temp.g('c1')), '0', 'B inainte de promovare: lacatul membrilor c1 nu e luat (refuzurile de mai sus nu-l iau)');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_members SET member_role = %L WHERE chat_id = %s AND user_id = %L', 'admin', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003')), '1', 'B adminul promoveaza');
SELECT pg_temp.egal(pg_temp.lacat(pg_temp.g('c1')), '1', 'B promovarea ia lacatul membrilor c1 (plafonul de 3 admini numara sub lacat)');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_members SET member_role = %L WHERE chat_id = %s AND user_id = %L', 'member', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003')), '1', 'B adminul retrogradeaza');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_members SET muted = false WHERE chat_id = %s AND user_id = %L', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003')), 'EROARE 42501', 'B adminul nu atinge setarile altuia');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_members SET user_id = %L WHERE chat_id = %s AND user_id = %L', 'c312a000-0000-4000-8001-000000000002', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003')),
  'EROARE 42501', 'B adminul nu inlocuieste contul unui membru (user_id neschimbabil)');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_members (chat_id, user_id) VALUES (%s, %L)', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000005')), 'PT400', 'B adminul nu adauga un cont blocat');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_members (chat_id, user_id) VALUES (%s, %L)', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000006')), 'PT400', 'B adminul nu adauga un cont sters');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_members (chat_id, user_id) VALUES (%s, %L)', pg_temp.g('c1'), 'c312a000-0000-4000-8000-00000000000f')), 'PT400', 'B adminul nu adauga un cont inexistent');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_members (chat_id, user_id, muted, last_read_at, joined_at) VALUES (%s, %L, true, %L, %L)',
  pg_temp.g('c1'), 'c312a000-0000-4000-8001-000000000001', '2999-01-01', '2000-01-01')), '00000', 'B adminul adauga un cont activ');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_members (chat_id, user_id) VALUES (%s, %L)', pg_temp.g('c2'), 'c312a000-0000-4000-8001-000000000002')), '42501', 'B adminul c1 nu adauga in c2');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_members (chat_id, user_id) VALUES (%s, %L)', pg_temp.g('c200'), 'c312a000-0000-4000-8001-0000000000c8')), 'PT400', 'B plafonul de 200 (adminul)');
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000001', 'authenticated');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_members (chat_id, user_id) VALUES (%s, %L)', pg_temp.g('c200'), 'c312a000-0000-4000-8001-0000000000c8')), 'PT400', 'B plafonul de 200 (owner-ul)');
SELECT pg_temp.egal(pg_temp.lacat(pg_temp.g('c0')), '0', 'B inainte de adaugare: lacatul membrilor c0 nu e luat');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_members (chat_id, user_id) VALUES (%s, %L)', pg_temp.g('c0'), 'c312a000-0000-4000-8000-000000000004')), '00000', 'B owner-ul adauga pe chat-ul gol');
SELECT pg_temp.egal(pg_temp.lacat(pg_temp.g('c0')), '1', 'B adaugarea ia lacatul membrilor c0 (plafonul de 200 numara sub lacat)');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_members SET muted = true WHERE chat_id = %s AND user_id = %L', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000002')), 'EROARE 42501', 'B owner-ul nu atinge setarile altuia');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT muted::text || '|' || (last_read_at = now())::text || '|' || (joined_at = now())::text || '|' || notifications_enabled::text
                       FROM public.chat_members WHERE chat_id = pg_temp.g('c1')::bigint AND user_id = 'c312a000-0000-4000-8001-000000000001'),
  'false|true|true|true', 'B membrul adaugat primeste implicitele (nu ce a trimis adminul)');
SELECT pg_temp.egal((SELECT muted::text || '|' || member_role FROM public.chat_members WHERE chat_id = pg_temp.g('c1')::bigint AND user_id = 'c312a000-0000-4000-8000-000000000003'),
  'true|member', 'B starea membrului dupa pasii de mai sus');
-- calea server (service_role) trece neatinsa
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_members SET last_read_at = last_read_at WHERE chat_id = %s', pg_temp.g('c1'))), '3', 'B service_role trece de garda');

-- ================================================================ M: mesaje =====================================================================
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.tine('m1', pg_temp.v(format('INSERT INTO public.chat_messages (chat_id, sender_id, content, client_id) VALUES (%s, %L, %L, %L) RETURNING id::text',
  pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003', 'salut', 'c312a000-0000-4000-9000-000000000001')));
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_messages (chat_id, sender_id, content, client_id) VALUES (%s, %L, %L, %L)',
  pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003', 'salut', 'c312a000-0000-4000-9000-000000000001')), '23505', 'M dubla trimitere cu aceeasi cheie = 23505');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (%s, %L, %L)', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000002', 'fals')),
  '42501', 'M membrul nu scrie in numele altuia');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_messages (id, chat_id, sender_id, content) VALUES (987654321, %s, %L, %L)', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003', 'id ales')),
  '42501', 'M id ales de client refuzat');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_messages (chat_id, sender_id, content, created_at) VALUES (%s, %L, %L, %L)', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003', 'data aleasa', '2000-01-01')),
  '42501', 'M created_at ales de client refuzat');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_messages (chat_id, sender_id, content, deleted) VALUES (%s, %L, %L, true)', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003', 'sters la nastere')),
  '42501', 'M deleted ales la inserare refuzat');
-- raspunsul: acelasi chat da, alt chat / inexistent nu
SELECT pg_temp.tine('m2', pg_temp.v(format('INSERT INTO public.chat_messages (chat_id, sender_id, content, reply_to_id) VALUES (%s, %L, %L, %s) RETURNING id::text',
  pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003', 'raspuns', pg_temp.g('m1'))));
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_messages (chat_id, sender_id, content, client_id) VALUES (%s, %L, %L, %L)',
  pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000002', 'aceeasi cheie, alt autor', 'c312a000-0000-4000-9000-000000000001')), '00000', 'M alt expeditor cu aceeasi cheie trece');
SELECT pg_temp.tine('ma', pg_temp.v(format('INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (%s, %L, %L) RETURNING id::text',
  pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000002', 'mesajul adminului')));
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000004', 'authenticated');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (%s, %L, %L)', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000004', 'intrus')),
  '42501', 'M nemembrul nu scrie');
SELECT pg_temp.tine('mn', pg_temp.v(format('INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (%s, %L, %L) RETURNING id::text',
  pg_temp.g('c2'), 'c312a000-0000-4000-8000-000000000004', 'in c2')));
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.chat_messages WHERE chat_id = %s', pg_temp.g('c1'))), '0', 'M nemembrul nu vede mesajele c1');
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_messages (chat_id, sender_id, content, reply_to_id) VALUES (%s, %L, %L, %s)',
  pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003', 'citat din alt chat', pg_temp.g('mn'))), '23503', 'M raspuns la un mesaj din alt chat refuzat');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_messages (chat_id, sender_id, content, reply_to_id) VALUES (%s, %L, %L, 999999999999)',
  pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003', 'citat inexistent')), '23503', 'M raspuns la un mesaj inexistent refuzat');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.chat_messages WHERE chat_id = %s', pg_temp.g('c1'))), '4', 'M membrul vede mesajele c1');
-- editarea: textul + edited_at = acum (nu ce trimite clientul); campurile neschimbabile
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_messages SET content = %L, edited_at = %L WHERE id = %s', 'salut editat', '2000-01-01', pg_temp.g('m1'))), '1', 'M editarea propriului mesaj');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_messages SET chat_id = %s WHERE id = %s', pg_temp.g('c2'), pg_temp.g('m1'))), 'EROARE 42501', 'M chat_id neschimbabil (client)');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_messages SET sender_id = %L WHERE id = %s', 'c312a000-0000-4000-8000-000000000002', pg_temp.g('m1'))), 'EROARE 42501', 'M sender_id neschimbabil (client)');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_messages SET created_at = %L WHERE id = %s', '2000-01-01', pg_temp.g('m1'))), 'EROARE 42501', 'M created_at neschimbabil (client)');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_messages SET client_id = NULL WHERE id = %s', pg_temp.g('m1'))), 'EROARE 42501', 'M client_id neschimbabil (client)');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_messages SET reply_to_id = NULL WHERE id = %s', pg_temp.g('m2'))), 'EROARE 42501', 'M reply_to_id neschimbabil (client)');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_messages SET content = %L WHERE id = %s', 'deturnat', pg_temp.g('ma'))), '0', 'M mesajul altcuiva = 0 randuri');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_messages SET deleted = true WHERE id = %s', pg_temp.g('m2'))), '1', 'M stergerea logica a propriului mesaj');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT content || '|' || (edited_at = now())::text || '|' || deleted::text FROM public.chat_messages WHERE id = pg_temp.g('m1')::bigint),
  'salut editat|true|false', 'M m1: textul nou, edited_at = momentul editarii');
SELECT pg_temp.egal((SELECT content || '|' || (edited_at IS NULL)::text || '|' || deleted::text FROM public.chat_messages WHERE id = pg_temp.g('m2')::bigint),
  'raspuns|true|true', 'M m2: stergerea logica nu pune edited_at');
SELECT pg_temp.egal((SELECT content FROM public.chat_messages WHERE id = pg_temp.g('ma')::bigint), 'mesajul adminului', 'M mesajul adminului neatins');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_messages WHERE sender_id = 'c312a000-0000-4000-8000-000000000003' AND client_id = 'c312a000-0000-4000-9000-000000000001'),
  '1', 'M dubla trimitere a lasat un singur rand');
-- vizibilitate owner / anon
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000001', 'authenticated');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.chat_messages WHERE chat_id IN (%s, %s)', pg_temp.g('c1'), pg_temp.g('c2'))), '5', 'M owner-ul vede tot');
-- owner-ul modereaza (sterge logic mesajul altcuiva), fara sa-i schimbe autorul
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_messages SET deleted = true WHERE id = %s', pg_temp.g('ma'))), '1', 'M owner-ul modereaza');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_messages SET sender_id = %L WHERE id = %s', 'c312a000-0000-4000-8000-000000000001', pg_temp.g('ma'))), 'EROARE 42501', 'M owner-ul nu schimba autorul');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.chat_messages WHERE chat_id = %s', pg_temp.g('c1'))), '0', 'M anon nu vede mesaje');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (%s, %L, %L)', pg_temp.g('c1'), 'c312a000-0000-4000-8000-000000000003', 'anon')),
  '42501', 'M anon nu scrie');
-- calea server: identitatea ramane neschimbabila si pentru postgres; citatul poate doar disparea
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_messages SET chat_id = %s WHERE id = %s', pg_temp.g('c2'), pg_temp.g('m1'))), 'EROARE 42501', 'M postgres nu muta un mesaj');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_messages SET reply_to_id = %s WHERE id = %s', pg_temp.g('ma'), pg_temp.g('m1'))), 'EROARE 42501', 'M postgres nu pune un citat nou');
-- stergerea definitiva a mesajului citat: raspunsul ramane, fara citat
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM public.chat_messages WHERE id = %s', pg_temp.g('m1'))), '1', 'M autorul sterge definitiv mesajul citat');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT coalesce(reply_to_id::text, 'NULL') || '|' || content FROM public.chat_messages WHERE id = pg_temp.g('m2')::bigint), 'NULL|raspuns', 'M raspunsul ramane, citatul dispare');
-- stergerea chat-ului (owner) ia si mesajele / membrii
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000001', 'authenticated');
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM public.internal_chats WHERE id = %s', pg_temp.g('c2'))), '1', 'M owner-ul sterge un chat');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_messages WHERE chat_id = pg_temp.g('c2')::bigint) || '|' || (SELECT count(*)::text FROM public.chat_members WHERE chat_id = pg_temp.g('c2')::bigint),
  '0|0', 'M stergerea chat-ului ia mesajele si membrii');

-- ================================================================ K: fn_chat_mark_read ==========================================================
UPDATE public.chat_members SET last_read_at = '2999-01-01' WHERE chat_id = pg_temp.g('c1')::bigint AND user_id = 'c312a000-0000-4000-8000-000000000003';
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_mark_read(%s)', pg_temp.g('c1'))), '00000', 'K membrul marcheaza citit');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT last_read_at::date::text FROM public.chat_members WHERE chat_id = pg_temp.g('c1')::bigint AND user_id = 'c312a000-0000-4000-8000-000000000003'),
  '2999-01-01', 'K nu merge inapoi in timp');
UPDATE public.chat_members SET last_read_at = '2000-01-01' WHERE chat_id = pg_temp.g('c1')::bigint AND user_id = 'c312a000-0000-4000-8000-000000000003';
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_mark_read(%s)', pg_temp.g('c1'))), '00000', 'K membrul marcheaza citit (din urma)');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT (last_read_at = now())::text FROM public.chat_members WHERE chat_id = pg_temp.g('c1')::bigint AND user_id = 'c312a000-0000-4000-8000-000000000003'),
  'true', 'K inainte = acum');
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000004', 'authenticated');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_mark_read(%s)', pg_temp.g('c1'))), '42501', 'K nemembrul = 42501');
SELECT pg_temp.ca(NULL, 'authenticated');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_mark_read(%s)', pg_temp.g('c1'))), '42501', 'K fara JWT = 42501');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_mark_read(%s)', pg_temp.g('c1'))), '42501', 'K anon = 42501');

-- ================================================================ V: v_chat_list ================================================================
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.tine('c5', pg_temp.v($$SELECT public.fn_chat_creeaza('TEST-CHAT-312A-v', NULL, NULL, ARRAY['c312a000-0000-4000-8000-000000000003']::uuid[])::text$$));
SELECT pg_temp.ca(NULL, 'postgres');
INSERT INTO public.chat_messages (chat_id, sender_id, content, deleted, created_at) VALUES
  (pg_temp.g('c5')::bigint, 'c312a000-0000-4000-8000-000000000002', 'v1', false, '2025-01-01'),
  (pg_temp.g('c5')::bigint, 'c312a000-0000-4000-8000-000000000002', 'v2', false, '2025-01-02'),
  (pg_temp.g('c5')::bigint, 'c312a000-0000-4000-8000-000000000002', 'v3 sters', true, '2025-01-03'),
  (pg_temp.g('c5')::bigint, 'c312a000-0000-4000-8000-000000000003', 'v4 propriu', false, '2025-01-04'),
  (pg_temp.g('c5')::bigint, 'c312a000-0000-4000-8000-000000000002', 'v0 vechi', false, '2023-06-01');
UPDATE public.chat_members SET last_read_at = '2024-01-01' WHERE chat_id = pg_temp.g('c5')::bigint;
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.v(format('SELECT unread_count::text || %L || total_members::text || %L || my_role FROM public.v_chat_list WHERE id = %s', '|', '|', pg_temp.g('c5'))),
  '2|2|member', 'V membrul: 2 necitite (fara cel sters, fara cel propriu, fara cel vechi)');
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000002', 'authenticated');
SELECT pg_temp.egal(pg_temp.v(format('SELECT unread_count::text FROM public.v_chat_list WHERE id = %s', pg_temp.g('c5'))), '1', 'V adminul: 1 necitit (al membrului)');
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_mark_read(%s)', pg_temp.g('c5'))), '00000', 'V membrul marcheaza citit');
SELECT pg_temp.egal(pg_temp.v(format('SELECT unread_count::text FROM public.v_chat_list WHERE id = %s', pg_temp.g('c5'))), '0', 'V dupa citire: 0');
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000004', 'authenticated');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.v_chat_list WHERE id = %s', pg_temp.g('c5'))), '0', 'V nemembrul nu vede chat-ul in lista');

-- ================================================================ S: Storage chat-imagini =======================================================
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT public::text || '|' || file_size_limit::text || '|' || array_to_string(allowed_mime_types, ',') FROM storage.buckets WHERE id = 'chat-imagini'),
  'false|8388608|image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,image/avif', 'S bucket-ul: privat, 8 MiB, doar poze');
-- bucket-ul altui modul, SINTETIC (creat aici, anulat la ROLLBACK), cu politica lui permisiva: straturile chat-ului nu trebuie sa-l atinga
INSERT INTO storage.buckets (id, name, public) VALUES ('test-312a-alt', 'test-312a-alt', false);
CREATE POLICY test_312a_alt ON storage.objects FOR ALL TO authenticated USING (bucket_id = 'test-312a-alt'::text) WITH CHECK (bucket_id = 'test-312a-alt'::text);
-- un fisier "de azi" (incarcat inainte de migrare, numele vechi) al adminului in c1; c2 a fost sters, deci un chat strain = c0 (owner + N)
INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('chat-imagini', pg_temp.g('c1') || '/1735000000000_ab12cd.jpg', 'c312a000-0000-4000-8000-000000000002');
INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('chat-imagini', pg_temp.g('c0') || '/strain.jpg', 'c312a000-0000-4000-8000-000000000004');
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES (%L, %L, %L)', 'chat-imagini', pg_temp.g('c1') || '/0b6f0c9e-1d2a-4c3b-9e8f-112233445566.jpg', 'c312a000-0000-4000-8000-000000000003')),
  '00000', 'S membrul incarca in dosarul chat-ului (uuid.ext)');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES (%L, %L, %L)', 'chat-imagini', pg_temp.g('c1') || '/1735000000001_zz99yy.png', 'c312a000-0000-4000-8000-000000000003')),
  '00000', 'S numele in forma clientului vechi trece');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES (%L, %L, %L)', 'chat-imagini', pg_temp.g('c0') || '/x.jpg', 'c312a000-0000-4000-8000-000000000003')),
  '42501', 'S nemembrul nu incarca in alt chat');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES (%L, %L, %L)', 'chat-imagini', x.p, 'c312a000-0000-4000-8000-000000000003')),
  '42501', 'S cale refuzata: ' || x.p)
  FROM (VALUES (pg_temp.g('c1') || '/../x.jpg'), (pg_temp.g('c1') || '/sub/x.jpg'), (pg_temp.g('c1') || '/x.JPG'), (pg_temp.g('c1') || '/x'),
               (pg_temp.g('c1') || '/.jpg'), (pg_temp.g('c1') || '/x y.jpg'), ('0' || pg_temp.g('c1') || '/x.jpg'), ('/' || pg_temp.g('c1') || '/x.jpg'),
               ('abc/x.jpg'), ('99999999999999999999/x.jpg'), (pg_temp.g('c1') || '/' || repeat('a', 101) || '.jpg'), (pg_temp.g('c1') || '/x.jpg/'),
               (pg_temp.g('c1') || '/x.abcdefghijk'), (pg_temp.g('c1'))) x(p);
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = %L AND name LIKE %L', 'chat-imagini', pg_temp.g('c1') || '/%')), '3', 'S membrul vede pozele c1');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = %L AND name LIKE %L', 'chat-imagini', pg_temp.g('c0') || '/%')), '0', 'S membrul nu vede pozele altui chat');
-- modificare / mutare: niciuna
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE storage.objects SET name = %L WHERE bucket_id = %L AND name = %L', pg_temp.g('c1') || '/mutat.jpg', 'chat-imagini', pg_temp.g('c1') || '/1735000000001_zz99yy.png')),
  '0', 'S fara modificare (nici pe fisierul propriu)');
-- stergerea: doar autorul
SELECT set_config('storage.allow_delete_query', 'true', true);
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM storage.objects WHERE bucket_id = %L AND name = %L', 'chat-imagini', pg_temp.g('c1') || '/1735000000000_ab12cd.jpg')),
  '0', 'S membrul nu sterge fisierul adminului');
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM storage.objects WHERE bucket_id = %L AND name = %L', 'chat-imagini', pg_temp.g('c1') || '/1735000000001_zz99yy.png')),
  '1', 'S autorul isi sterge fisierul');
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000004', 'authenticated');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = %L AND name LIKE %L', 'chat-imagini', pg_temp.g('c1') || '/%')), '0', 'S nemembrul nu vede pozele c1');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = %L AND name LIKE %L', 'chat-imagini', pg_temp.g('c0') || '/%')), '1', 'S N (membru c0) isi vede pozele');
SELECT pg_temp.egal(pg_temp.v(format('SELECT public.fn_chat_imagine_permis(%L, NULL, %L)::text', pg_temp.g('c1') || '/x.jpg', 'select')), 'false', 'S functia de decizie: nemembru = false');
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000001', 'authenticated');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = %L AND (name LIKE %L OR name LIKE %L)', 'chat-imagini', pg_temp.g('c1') || '/%', pg_temp.g('c0') || '/%')),
  '3', 'S owner-ul vede toate pozele');
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM storage.objects WHERE bucket_id = %L AND name = %L', 'chat-imagini', pg_temp.g('c0') || '/strain.jpg')), '0', 'S owner-ul nu sterge pozele altora');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES (%L, %L, %L)', 'chat-imagini', pg_temp.g('c1') || '/ow.jpg', 'c312a000-0000-4000-8000-000000000001')),
  '42501', 'S owner-ul nu incarca intr-un chat unde nu e membru');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.v($$SELECT count(*)::text FROM storage.objects WHERE bucket_id = 'chat-imagini'$$), '0', 'S anon nu vede nimic');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO storage.objects (bucket_id, name) VALUES (%L, %L)', 'chat-imagini', pg_temp.g('c1') || '/anon.jpg')), '42501', 'S anon nu incarca');
SELECT pg_temp.egal(pg_temp.v(format('SELECT public.fn_chat_imagine_permis(%L, NULL, %L)::text', pg_temp.g('c1') || '/x.jpg', 'select')), 'false', 'S functia de decizie: anon = false');
-- alt bucket: neatins de straturile chat-ului
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.st($$INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('test-312a-alt', 'oriunde/fisier.pdf', 'c312a000-0000-4000-8000-000000000003')$$), '00000', 'S alt bucket: politica lui merge');
SELECT pg_temp.egal(pg_temp.nr($$UPDATE storage.objects SET name = 'oriunde/redenumit.pdf' WHERE bucket_id = 'test-312a-alt' AND name = 'oriunde/fisier.pdf'$$), '1', 'S alt bucket: modificarea in el merge');
SELECT pg_temp.egal(pg_temp.nr($$UPDATE storage.objects SET bucket_id = 'chat-imagini' WHERE bucket_id = 'test-312a-alt' AND name = 'oriunde/redenumit.pdf'$$), 'EROARE 42501', 'S mutarea din alt bucket in chat refuzata');
-- o politica permisiva larga (alt modul, viitor) NU deschide bucket-ul chat-ului
SELECT pg_temp.ca(NULL, 'postgres');
CREATE POLICY test_312a_larga ON storage.objects FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000004', 'authenticated');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = %L AND name LIKE %L', 'chat-imagini', pg_temp.g('c1') || '/%')), '0', 'S larga: nemembrul tot nu vede');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES (%L, %L, %L)', 'chat-imagini', pg_temp.g('c1') || '/intrus.jpg', 'c312a000-0000-4000-8000-000000000004')),
  '42501', 'S larga: nemembrul tot nu incarca');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE storage.objects SET owner_id = %L WHERE bucket_id = %L', 'c312a000-0000-4000-8000-000000000004', 'chat-imagini')), '0', 'S larga: nicio modificare in bucket');
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM storage.objects WHERE bucket_id = %L AND name LIKE %L', 'chat-imagini', pg_temp.g('c1') || '/%')), '0', 'S larga: nemembrul nu sterge');
SELECT pg_temp.ca('c312a000-0000-4000-8000-000000000003', 'authenticated');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE storage.objects SET name = %L WHERE bucket_id = %L AND owner_id = %L', pg_temp.g('c0') || '/mutat.jpg', 'chat-imagini', 'c312a000-0000-4000-8000-000000000003')),
  '0', 'S larga: autorul nu-si muta fisierul in alt chat');
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM storage.objects WHERE bucket_id = %L AND name = %L', 'chat-imagini', pg_temp.g('c1') || '/1735000000000_ab12cd.jpg')),
  '0', 'S larga: membrul (vede fisierul) tot nu sterge fisierul altuia');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.v($$SELECT count(*)::text FROM storage.objects WHERE bucket_id = 'chat-imagini'$$), '0', 'S larga: anon tot nu vede');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO storage.objects (bucket_id, name) VALUES (%L, %L)', 'chat-imagini', pg_temp.g('c1') || '/anon.jpg')), '42501', 'S larga: anon tot nu incarca');
SELECT pg_temp.ca(NULL, 'postgres');
DROP POLICY test_312a_larga ON storage.objects;
SELECT pg_temp.egal((SELECT count(*)::text FROM storage.objects WHERE bucket_id = 'chat-imagini' AND name LIKE pg_temp.g('c1') || '/%'), '2', 'S c1 are la final 2 poze (fisierul de azi + cel nou)');

-- ================================================================ verdict =======================================================================
DO $verdict$
BEGIN
  RAISE NOTICE 'TEST 20270312a: verificari=% esec=%', current_setting('t.n'), current_setting('t.esec');
  IF current_setting('t.esec')::int <> 0 OR current_setting('t.n')::int < 100 THEN
    RAISE EXCEPTION 'TEST 20270312a: ESEC (% din % verificari)', current_setting('t.esec'), current_setting('t.n');
  END IF;
END $verdict$;
ROLLBACK;
