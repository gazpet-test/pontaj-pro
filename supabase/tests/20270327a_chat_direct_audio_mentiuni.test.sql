-- Proba migrarii 20270327a (Chat Web Gazpet, etapa 3: conversatii in doi, audio, notificare la mentiune): ca rolurile reale (authenticated cu
--   JWT - sub in request.jwt.claim.sub SI in claims -, anon, service_role, postgres), pe o baza cu 20270312a, 20270313a, 20270314a si 20270327a
--   APLICATE: clona (PostgreSQL 17) sau proba locala PGlite (supabase/tests/pglite/20270327a_chat_direct_audio_mentiuni_local.mjs).
-- DOAR PE CLONA / LOCAL. O singura tranzactie terminata cu ROLLBACK: niciun rand nu ramane. Date SINTETICE: conturi noi (id-uri c327a000-*,
--   e-mailuri @example.invalid, nume "PROBA ..."), un grup nou (TEST-CHAT-327A-G), conversatii in doi intre conturile sintetice.
-- Vectorii mentiunilor (fisierul comun cu ecranul, supabase/tests/fixtures/20270327a_chat_mentiuni_vectori.json) vin in setarea
--   clona.vectori_mentiuni (proba locala: set_config; clona: scriptul _clona.sh); lipsa lor = esec (nu trece in tacere).
-- Fara meta-comenzi psql (acelasi fisier ruleaza si in proba locala). Rulare pe clona, ca postgres: vezi 20270327a_chat_direct_audio_mentiuni_clona.sh.
--   Rezultatul = linii NOTICE "OK  ..." / "NU  ..." si ultima "TEST 20270327a: verificari=<n> esec=<m>"; cu esec > 0 fisierul se opreste cu eroare.
-- Asteptarile sunt scrise de mana, din contract (docs/chat/CHAT_WEB.md, sectiunea Etapa 3), nu din cod (L25):
--   R  fn_chat_direct_deschide: anon / fara JWT / service_role / cont inactiv = 42501; NULL / tu insuti = PT400; celalalt inactiv sau inexistent =
--      PT409; idempotenta (oricare dintre cei doi = acelasi id), forma chat-ului (direct, nume neutru, 2 membri 'member'), lacatul perechii;
--      fn_chat_directe_mele (numele celuilalt, poate_scrie); cont dezactivat: conversatia ramane citibila, scrierea = PT409;
--   I  (r3) functia interna fn_chat_direct_creeaza: fara EXECUTE pentru clienti / service_role; chemata direct reverifica identitatea
--      (auth.uid()), perechea ordonata, apelantul in pereche, conturile active, lacatul perechii, perechea noua; 200 ms = clauza ei;
--   Z  (r3) controlul 0e (interogarea exacta din scripts/control_0e.sql) pe functiile chat-ului: nimic; nicio functie fn_chat_* cu set_config;
--   F  structura fixa: nici membrii, nici owner-ul nu redenumesc / arhiveaza / sterg / adauga / scot membri / schimba roluri sau tipul;
--      fiecare isi schimba doar sunetul / notificarile / citirea; tipul chat-ului e imuabil pentru ORICE rol;
--   C  confidentialitate: owner-ul nemembru NU vede si NU atinge conversatiile in doi (chat, membri, mesaje, lista, poze, documente, fisiere);
--      grupurile raman ca azi (owner-ul le vede); nemembrul / anon nu vad nimic;
--   A  audio: lista pozitiva (8 extensii, tip canonic), bucket-ul (21 de tipuri), mesajul vocal (durata 1..300, doar audio, text, amprenta,
--      idempotenta), fisierul audio ca document obisnuit, tipul cu "codecs=" refuzat, documentele vechi neschimbate, CHECK-ul;
--   P  notificari: mentiunea trece peste "fara sunet", nu peste notificari oprite / arhivat / cont inactiv / nemembru / autor; textele (mentiune,
--      vocal, audio), titlul in doi = numele autorului, cheia 'me' doar la mentionat; reverificarea la preluare (mesaj editat / sters); o eroare a
--      cozii nu opreste mesajul;
--   M  mentiunile: vectorii comuni (aceleasi asteptari ca ecranul), membrii actuali ai chat-ului, drepturile;
--   G  drepturile exacte pe functiile si tabelul noi;
--   V  (r2) fn_is_chat_member / fn_is_chat_admin: pe o conversatie in doi, clientul nemembru (inclusiv owner-ul, anon, fara JWT) primeste
--      acelasi raspuns ca pe un chat inexistent; grupurile, membrul, intrebarea despre sine si caile server raspund adevarul; owner-ul MEMBRU
--      al propriei conversatii in doi o foloseste normal, ceilalti nu o vad; nemembrul care scrie intr-o conversatie in doi primeste 42501.
BEGIN ISOLATION LEVEL READ COMMITTED;
SELECT set_config('t.n', '0', true), set_config('t.esec', '0', true), set_config('storage.allow_delete_query', 'true', true);
DO $garda$
BEGIN
  IF current_setting('clona.da', true) IS DISTINCT FROM 'da' THEN
    RAISE EXCEPTION 'TEST 20270327a: doar pe clona / local (SET clona.da = da inainte); nimic schimbat';
  END IF;
  IF current_user IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION 'TEST 20270327a: ruleaza ca postgres'; END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION 'TEST 20270327a: cere PostgreSQL 17 (ca productia)'; END IF;
  IF to_regclass('public.chat_directe') IS NULL OR to_regprocedure('public.fn_chatdoc_trimite_vocal(bigint,text,integer,uuid,bigint)') IS NULL THEN
    RAISE EXCEPTION 'TEST 20270327a: 20270327a nu e aplicata';
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id::text LIKE 'c327a000-%') OR EXISTS (SELECT 1 FROM public.profiles WHERE id::text LIKE 'c327a000-%')
     OR EXISTS (SELECT 1 FROM public.internal_chats WHERE name LIKE 'TEST-CHAT-327A-%')
     OR EXISTS (SELECT 1 FROM public.chat_push_abonamente WHERE endpoint LIKE '%test327a-%') THEN
    RAISE EXCEPTION 'TEST 20270327a: datele sintetice exista deja (alta rulare neterminata?)';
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
CREATE FUNCTION pg_temp.em(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE r text; BEGIN EXECUTE p_sql INTO r; RETURN r; EXCEPTION WHEN OTHERS THEN RETURN 'EROARE ' || SQLSTATE || ' ' || SQLERRM; END $f$;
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
  IF p_v IS NULL OR p_v LIKE 'EROARE%' THEN RAISE EXCEPTION 'TEST 20270327a: pasul de pregatire % a esuat: %', p_k, coalesce(p_v, 'NULL'); END IF;
  PERFORM set_config('t.' || p_k, p_v, true); RETURN p_v;
END $f$;
-- un cont sintetic dupa litera
CREATE FUNCTION pg_temp.u(p_k text) RETURNS uuid LANGUAGE sql AS $f$ SELECT pg_temp.g('u_' || p_k)::uuid $f$;
-- ca un cont sintetic (authenticated)
CREATE FUNCTION pg_temp.cu(p_k text) RETURNS void LANGUAGE sql AS $f$ SELECT pg_temp.ca(pg_temp.u(p_k), 'authenticated') $f$;
-- mesaj nou ca rolul curent: id-ul sau 'EROARE <sqlstate>'
CREATE FUNCTION pg_temp.scrie(p_chat text, p_text text) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.v(format('INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (%s, auth.uid(), %L) RETURNING id::text', pg_temp.g(p_chat), p_text))
$f$;
-- cate randuri vede rolul curent
CREATE FUNCTION pg_temp.cate(p_sql text) RETURNS text LANGUAGE sql AS $f$ SELECT pg_temp.v('SELECT count(*)::text FROM ' || p_sql) $f$;
-- calea unui document: "<chat>/e327a000-0000-4000-8000-<n>.<ext>"
CREATE FUNCTION pg_temp.ob(p_chat text, p_n integer, p_ext text) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.g(p_chat) || '/e327a000-0000-4000-8000-' || lpad(p_n::text, 12, '0') || '.' || p_ext
$f$;
CREATE FUNCTION pg_temp.urca(p_bucket text, p_cale text, p_owner text, p_meta jsonb) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.st(format('INSERT INTO storage.objects (bucket_id, name, owner_id, metadata) VALUES (%L, %L, %L, %L)', p_bucket, p_cale, p_owner, p_meta))
$f$;
CREATE FUNCTION pg_temp.meta(p_size bigint, p_mime text) RETURNS jsonb LANGUAGE sql AS $f$ SELECT jsonb_build_object('size', p_size, 'mimetype', p_mime) $f$;
CREATE FUNCTION pg_temp.vede(p_bucket text, p_cale text) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.v(format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = %L AND name = %L', p_bucket, p_cale))
$f$;
CREATE FUNCTION pg_temp.trimite(p_chat text, p_cale text, p_nume text, p_cid text) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.v(format('SELECT public.fn_chatdoc_trimite(%s, %L, %L, %L::uuid)::text', pg_temp.g(p_chat), p_cale, p_nume, p_cid))
$f$;
CREATE FUNCTION pg_temp.vocal(p_chat text, p_cale text, p_durata integer, p_cid text) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.v(format('SELECT public.fn_chatdoc_trimite_vocal(%s, %L, %s, %L::uuid)::text', pg_temp.g(p_chat), p_cale, coalesce(p_durata::text, 'NULL'), p_cid))
$f$;
-- destinatarii din coada pentru un mesaj (al doilea cuvant din nume, alfabetic); gol = ''
CREATE FUNCTION pg_temp.coada(p_mesaj text) RETURNS text LANGUAGE sql AS $f$
  SELECT coalesce(string_agg(split_part(p.name, ' ', 2), ',' ORDER BY p.name COLLATE "C"), '') FROM public.chat_push_coada q
    JOIN public.chat_push_abonamente a ON a.id = q.abonament_id JOIN public.profiles p ON p.id = a.user_id
   WHERE q.mesaj_id = p_mesaj::bigint
$f$;
CREATE FUNCTION pg_temp.cont(p_mesaj text, p_k text) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT public.fn_chat_push_continut(p_mesaj::bigint, pg_temp.u(p_k))
$f$;
CREATE FUNCTION pg_temp.chei(p_j jsonb) RETURNS text LANGUAGE sql AS $f$ SELECT string_agg(k, ',' ORDER BY k COLLATE "C") FROM jsonb_object_keys(p_j) k $f$;
CREATE FUNCTION pg_temp.motiv(p_mesaj text, p_k text) RETURNS text LANGUAGE sql AS $f$
  SELECT coalesce(public.fn_chat_push_motiv(q.id, repeat('K', 87)), '-') FROM public.chat_push_coada q JOIN public.chat_push_abonamente a ON a.id = q.abonament_id
   WHERE q.mesaj_id = p_mesaj::bigint AND a.user_id = pg_temp.u(p_k)
$f$;
GRANT EXECUTE ON FUNCTION pg_temp.ca(uuid, text), pg_temp.st(text), pg_temp.v(text), pg_temp.em(text), pg_temp.nr(text), pg_temp.ok(boolean, text),
  pg_temp.egal(text, text, text), pg_temp.g(text), pg_temp.tine(text, text), pg_temp.u(text), pg_temp.cu(text), pg_temp.scrie(text, text),
  pg_temp.cate(text), pg_temp.ob(text, integer, text), pg_temp.urca(text, text, text, jsonb), pg_temp.meta(bigint, text), pg_temp.vede(text, text),
  pg_temp.trimite(text, text, text, text), pg_temp.vocal(text, text, integer, text) TO authenticated, anon, service_role;

-- --- conturi si grupul sintetic ------------------------------------------------------------------------------------------------------------
-- OW owner ERP (nu e membru nicaieri), A / B / C membrii grupului G (A admin), N nemembru, I cont care se dezactiveaza, X = id fara cont
SELECT pg_temp.tine('u_OW', 'c327a000-0000-4000-8000-000000000001'), pg_temp.tine('u_A', 'c327a000-0000-4000-8000-000000000002'),
       pg_temp.tine('u_B', 'c327a000-0000-4000-8000-000000000003'), pg_temp.tine('u_C', 'c327a000-0000-4000-8000-000000000004'),
       pg_temp.tine('u_N', 'c327a000-0000-4000-8000-000000000005'), pg_temp.tine('u_I', 'c327a000-0000-4000-8000-000000000006'),
       pg_temp.tine('u_X', 'c327a000-0000-4000-8000-000000000099');
INSERT INTO auth.users (id, email) SELECT pg_temp.u(k), 'c327a-' || lower(k) || '@example.invalid' FROM unnest(ARRAY['OW', 'A', 'B', 'C', 'N', 'I']) k;
INSERT INTO public.profiles (id, email, name, role, is_owner)
  SELECT u.id, u.email, x.n, 'manager_santier', x.k = 'OW'
    FROM (VALUES ('OW', 'PROBA OWNER'), ('A', 'PROBA ALFA'), ('B', 'PROBA BETA'), ('C', 'PROBA GAMA'), ('N', 'PROBA NEMEMBRU'), ('I', 'PROBA INACTIV')) x(k, n)
    JOIN auth.users u ON u.id = pg_temp.u(x.k)
  ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name, role = EXCLUDED.role, is_owner = EXCLUDED.is_owner;
SELECT pg_temp.cu('A');
SELECT pg_temp.tine('G', pg_temp.v(format('SELECT public.fn_chat_creeaza(%L, %L, NULL, ARRAY[%L, %L]::uuid[])::text', 'TEST-CHAT-327A-G', 'proba 327a',
  pg_temp.u('B'), pg_temp.u('C'))));
SELECT pg_temp.tine('g0', pg_temp.scrie('G', 'primul mesaj din grup'));

-- ================================================================ R: deschiderea conversatiei in doi ==============================================
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_direct_deschide(%L)', pg_temp.u('B'))), '42501', 'R anon nu deschide');
SELECT pg_temp.ca(NULL, 'authenticated');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_direct_deschide(%L)', pg_temp.u('B'))), '42501', 'R authenticated fara JWT');
SELECT pg_temp.ca(pg_temp.u('A'), 'service_role');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_direct_deschide(%L)', pg_temp.u('B'))), '42501', 'R service_role fara EXECUTE');
SELECT pg_temp.cu('A');
SELECT pg_temp.egal(pg_temp.v('SELECT public.fn_chat_direct_deschide(NULL)::text'), 'EROARE PT400', 'R p_user NULL = PT400');
SELECT pg_temp.egal(pg_temp.v(format('SELECT public.fn_chat_direct_deschide(%L)::text', pg_temp.u('A'))), 'EROARE PT400', 'R cu tine insuti = PT400');
SELECT pg_temp.egal(pg_temp.v(format('SELECT public.fn_chat_direct_deschide(%L)::text', pg_temp.u('X'))), 'EROARE PT409', 'R cont inexistent = PT409');
SELECT pg_temp.egal(pg_temp.em(format('SELECT public.fn_chat_direct_deschide(%L)::text', pg_temp.u('X'))), 'EROARE PT409 CHAT_DIRECT_CONT_INACTIV', 'R mesajul erorii e clar');
SELECT pg_temp.tine('dx', pg_temp.v(format('SELECT public.fn_chat_direct_deschide(%L)::text', pg_temp.u('B'))));
SELECT pg_temp.egal(pg_temp.v(format('SELECT public.fn_chat_direct_deschide(%L)::text', pg_temp.u('B'))), pg_temp.g('dx'), 'R a doua deschidere (A) = acelasi chat');
SELECT pg_temp.cu('B');
SELECT pg_temp.egal(pg_temp.v(format('SELECT public.fn_chat_direct_deschide(%L)::text', pg_temp.u('A'))), pg_temp.g('dx'), 'R deschiderea de catre celalalt (B) = acelasi chat');
-- lacatul perechii (L01): luat pe cheia perechii ordonate, tinut pana la finalul tranzactiei (concurenta reala = scriptul de clona)
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT count(*)::text FROM pg_locks l, (SELECT hashtextextended('chat.direct:' || least(pg_temp.u('A'), pg_temp.u('B'))::text || ':'
    || greatest(pg_temp.u('A'), pg_temp.u('B'))::text, 0) AS k) x
  WHERE l.locktype = 'advisory' AND l.pid = pg_backend_pid() AND l.objsubid = 1
    AND l.classid::bigint = ((x.k >> 32) & 4294967295) AND l.objid::bigint = (x.k & 4294967295)), '1', 'R deschiderea ia lacatul perechii (ordonate)');
SELECT pg_temp.egal((SELECT c.chat_type || '|' || c.name || '|' || c.is_general::text || '|' || c.archived::text || '|' || c.created_by::text
  FROM public.internal_chats c WHERE c.id = pg_temp.g('dx')::bigint), 'direct|Conversație în doi|false|false|' || pg_temp.u('A')::text, 'R forma chat-ului: in doi, nume neutru');
SELECT pg_temp.egal((SELECT string_agg(split_part(p.name, ' ', 2) || ':' || m.member_role, ',' ORDER BY p.name COLLATE "C") FROM public.chat_members m JOIN public.profiles p ON p.id = m.user_id
  WHERE m.chat_id = pg_temp.g('dx')::bigint), 'ALFA:member,BETA:member', 'R exact doi membri, amandoi member');
SELECT pg_temp.egal((SELECT count(*)::text || '|' || bool_and(d.user_mic < d.user_mare)::text FROM public.chat_directe d
  WHERE d.chat_id = pg_temp.g('dx')::bigint OR (d.user_mic, d.user_mare) = (least(pg_temp.u('A'), pg_temp.u('B')), greatest(pg_temp.u('A'), pg_temp.u('B')))),
  '1|true', 'R o pereche = un rand (ordonat)');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_directe (user_mic, user_mare, chat_id) VALUES (%L, %L, %s)', greatest(pg_temp.u('A'), pg_temp.u('B')),
  least(pg_temp.u('A'), pg_temp.u('B')), pg_temp.g('G'))), '23514', 'R perechea in ordine inversa = refuzata (CHECK)');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_directe (user_mic, user_mare, chat_id) VALUES (%L, %L, %s)', least(pg_temp.u('A'), pg_temp.u('B')),
  greatest(pg_temp.u('A'), pg_temp.u('B')), pg_temp.g('G'))), '23505', 'R a doua conversatie pentru aceeasi pereche = refuzata (cheia perechii)');
SELECT pg_temp.cu('A');
SELECT pg_temp.tine('dn', pg_temp.v(format('SELECT public.fn_chat_direct_deschide(%L)::text', pg_temp.u('N'))));
SELECT pg_temp.tine('di', pg_temp.v(format('SELECT public.fn_chat_direct_deschide(%L)::text', pg_temp.u('I'))));
SELECT pg_temp.ok(pg_temp.g('dx') <> pg_temp.g('dn') AND pg_temp.g('dn') <> pg_temp.g('di'), 'R perechi diferite = conversatii diferite');
SELECT pg_temp.tine('x1', pg_temp.scrie('dx', 'salut in doi'));
SELECT pg_temp.tine('i1', pg_temp.scrie('di', 'mesaj inainte de dezactivare'));
SELECT pg_temp.egal(pg_temp.v($$SELECT string_agg(split_part(nume, ' ', 2) || ':' || poate_scrie::text, ',' ORDER BY nume COLLATE "C") FROM public.fn_chat_directe_mele()$$),
  'BETA:true,INACTIV:true,NEMEMBRU:true', 'R fn_chat_directe_mele (A): numele celuilalt, poate scrie');
SELECT pg_temp.cu('B');
SELECT pg_temp.egal(pg_temp.v($$SELECT string_agg(nume || ':' || chat_id::text, ',') FROM public.fn_chat_directe_mele()$$), 'PROBA ALFA:' || pg_temp.g('dx'),
  'R fn_chat_directe_mele (B): doar conversatia lui');
SELECT pg_temp.ca(NULL, 'authenticated');
SELECT pg_temp.egal(pg_temp.v('SELECT count(*)::text FROM public.fn_chat_directe_mele()'), 'EROARE 42501', 'R fn_chat_directe_mele fara JWT = 42501');
-- contul dezactivat (blocat): conversatia ramane citibila, nimeni nu mai scrie in ea; una noua cu el nu se deschide
SELECT pg_temp.ca(NULL, 'postgres');
UPDATE auth.users SET banned_until = '2999-12-31' WHERE id = pg_temp.u('I');
SELECT pg_temp.cu('A');
SELECT pg_temp.egal(pg_temp.scrie('di', 'mesaj dupa dezactivare'), 'EROARE PT409', 'R celalalt dezactivat: A nu mai scrie (PT409)');
SELECT pg_temp.egal(pg_temp.em(format('INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (%s, auth.uid(), %L) RETURNING id::text', pg_temp.g('di'), 'x')),
  'EROARE PT409 CHAT_DIRECT_CONT_INACTIV', 'R mesajul erorii la scriere e clar');
SELECT pg_temp.egal(pg_temp.cate(format('public.chat_messages WHERE chat_id = %s', pg_temp.g('di'))), '1', 'R celalalt dezactivat: A citeste in continuare conversatia');
SELECT pg_temp.egal(pg_temp.v(format('SELECT public.fn_chat_direct_deschide(%L)::text', pg_temp.u('I'))), pg_temp.g('di'), 'R conversatia existenta se redeschide (citire)');
SELECT pg_temp.egal(pg_temp.v(format('SELECT poate_scrie::text FROM public.fn_chat_directe_mele() WHERE chat_id = %s', pg_temp.g('di'))), 'false', 'R fn_chat_directe_mele: poate_scrie = false');
SELECT pg_temp.ok(pg_temp.scrie('dx', 'alt mesaj') ~ '^[0-9]+$', 'R in alta conversatie A scrie normal');
SELECT pg_temp.cu('B');
SELECT pg_temp.egal(pg_temp.v(format('SELECT public.fn_chat_direct_deschide(%L)::text', pg_temp.u('I'))), 'EROARE PT409', 'R conversatie noua cu un cont dezactivat = PT409');
SELECT pg_temp.cu('I');
SELECT pg_temp.egal(pg_temp.v(format('SELECT public.fn_chat_direct_deschide(%L)::text', pg_temp.u('A'))), 'EROARE 42501', 'R contul dezactivat nu deschide');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.chat_messages (chat_id, sender_id, content) VALUES (%s, %L, %L)', pg_temp.g('di'), pg_temp.u('A'), 'server')), 'PT409',
  'R regula de scriere se aplica si pe caile server');

-- ================================================================ I: functia interna fn_chat_direct_creeaza (r3) ===================================
-- Fara EXECUTE pentru clienti / service_role; chemata direct (ca postgres, singurul cu EXECUTE), nu are incredere in argumente: identitatea din
--   auth.uid(), perechea ordonata (conturi diferite), apelantul in pereche, conturile active, lacatul perechii tinut, perechea noua.
--   Fiecare apel ruleaza intr-un sub-bloc anulat (pg_temp.v / st prind eroarea; o creare reusita ar ramane -> verificata prin numarare).
CREATE FUNCTION pg_temp.cr(p_k text, p_mic text, p_mare text, p_lacat boolean) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE r text; v_mic uuid := pg_temp.u(p_mic); v_mare uuid := pg_temp.u(p_mare);
BEGIN
  PERFORM set_config('request.jwt.claim.sub', coalesce(pg_temp.u(p_k)::text, ''), true);
  PERFORM set_config('request.jwt.claims', CASE WHEN p_k IS NULL THEN '' ELSE jsonb_build_object('sub', pg_temp.u(p_k), 'role', 'authenticated')::text END, true);
  BEGIN
    IF p_lacat THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('chat.direct:' || least(v_mic, v_mare)::text || ':' || greatest(v_mic, v_mare)::text, 0));
    END IF;
    r := public.fn_chat_direct_creeaza(v_mic, v_mare)::text;
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'CREAT ' || r;
  EXCEPTION WHEN OTHERS THEN
    r := CASE WHEN SQLERRM LIKE 'CREAT %' THEN 'CREAT' ELSE 'EROARE ' || SQLSTATE END;
  END;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN r;
END $f$;
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.tine('u_mic_AC', least(pg_temp.u('A'), pg_temp.u('C'))::text), pg_temp.tine('u_mare_AC', greatest(pg_temp.u('A'), pg_temp.u('C'))::text);
SELECT pg_temp.tine('u_mic_BC', least(pg_temp.u('B'), pg_temp.u('C'))::text), pg_temp.tine('u_mare_BC', greatest(pg_temp.u('B'), pg_temp.u('C'))::text);
SELECT pg_temp.tine('u_mic_BI', least(pg_temp.u('B'), pg_temp.u('I'))::text), pg_temp.tine('u_mare_BI', greatest(pg_temp.u('B'), pg_temp.u('I'))::text);
SELECT pg_temp.tine('u_mic_AB', least(pg_temp.u('A'), pg_temp.u('B'))::text), pg_temp.tine('u_mare_AB', greatest(pg_temp.u('A'), pg_temp.u('B'))::text);
SELECT pg_temp.tine('nr_directe', (SELECT count(*)::text FROM public.chat_directe));
SELECT pg_temp.egal(pg_temp.cr('A', 'mic_AC', 'mare_AC', true), 'CREAT', 'I control: cererea corecta (A, pereche A-C ordonata, lacatul tinut) creeaza');
SELECT pg_temp.egal(pg_temp.cr(NULL, 'mic_AC', 'mare_AC', true), 'EROARE 42501', 'I fara JWT = 42501 (identitatea din auth.uid(), nu din argumente)');
SELECT pg_temp.egal(pg_temp.cr('I', 'mic_BI', 'mare_BI', true), 'EROARE 42501', 'I apelantul dezactivat = 42501');
SELECT pg_temp.egal(pg_temp.cr('A', 'mare_AC', 'mic_AC', true), 'EROARE PT400', 'I perechea in ordine inversa = PT400');
SELECT pg_temp.egal(pg_temp.cr('A', 'A', 'A', true), 'EROARE PT400', 'I acelasi cont de doua ori = PT400');
SELECT pg_temp.egal(pg_temp.cr('A', 'mic_AC', NULL, true), 'EROARE PT400', 'I pereche incompleta = PT400');
SELECT pg_temp.egal(pg_temp.cr('A', 'mic_BC', 'mare_BC', true), 'EROARE PT400', 'I apelantul nu e in pereche (A pentru B-C) = PT400');
SELECT pg_temp.egal(pg_temp.cr('B', 'mic_BI', 'mare_BI', true), 'EROARE PT409', 'I celalalt cont dezactivat = PT409');
SELECT pg_temp.egal(pg_temp.cr('A', 'mic_AC', 'mare_AC', false), 'EROARE 55000', 'I fara lacatul perechii = 55000 (nu scrie in afara cautarii sub lacat)');
SELECT pg_temp.egal(pg_temp.cr('A', 'mic_AB', 'mare_AB', true), 'EROARE 23505', 'I perechea exista deja = 23505');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_directe), pg_temp.g('nr_directe'), 'I nicio pereche ramasa din apelurile directe');
SELECT pg_temp.egal((SELECT array_to_string(p.proconfig, ';') || '|' || p.prosecdef::text || '|' || pg_get_userbyid(p.proowner) FROM pg_proc p
  WHERE p.oid = 'public.fn_chat_direct_creeaza(uuid,uuid)'::regprocedure), 'search_path=public, pg_temp;lock_timeout=200ms|true|postgres',
  'I asteptarea de 200 ms = clauza functiei interne (DEFINER, search_path fix, postgres)');
SELECT pg_temp.egal((SELECT array_to_string(p.proconfig, ';') FROM pg_proc p WHERE p.oid = 'public.fn_chat_direct_deschide(uuid)'::regprocedure),
  'search_path=public, pg_temp;lock_timeout=2s', 'I functia publica: lacatul perechii 2 s (clauza)');
SELECT pg_temp.ca(pg_temp.u('A'), 'service_role');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_direct_creeaza(%L, %L)', pg_temp.g('u_mic_AC'), pg_temp.g('u_mare_AC'))), '42501', 'I service_role nu cheama functia interna');
SELECT pg_temp.cu('A');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_direct_creeaza(%L, %L)', pg_temp.g('u_mic_AC'), pg_temp.g('u_mare_AC'))), '42501', 'I authenticated nu cheama functia interna');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_direct_creeaza(%L, %L)', pg_temp.g('u_mic_AC'), pg_temp.g('u_mare_AC'))), '42501', 'I anon nu cheama functia interna');
SELECT pg_temp.ca(NULL, 'postgres');

-- ================================================================ F: structura fixa ==============================================================
SELECT pg_temp.cu('A');
SELECT pg_temp.egal(pg_temp.nr(format($q$UPDATE public.internal_chats SET name = 'redenumit' WHERE id = %s$q$, pg_temp.g('dx'))), '0', 'F membrul nu redenumeste (nu e admin; niciun admin in doi)');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.internal_chats SET archived = true WHERE id = %s', pg_temp.g('dx'))), '0', 'F membrul nu arhiveaza');
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM public.internal_chats WHERE id = %s', pg_temp.g('dx'))), '0', 'F membrul nu sterge conversatia');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.chat_members (chat_id, user_id, member_role) VALUES (%s, %L, 'member')$q$, pg_temp.g('dx'), pg_temp.u('C'))), '42501',
  'F membrul nu adauga pe altcineva');
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM public.chat_members WHERE chat_id = %s AND user_id = auth.uid()', pg_temp.g('dx'))), 'EROARE 42501', 'F membrul nu iese');
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM public.chat_members WHERE chat_id = %s AND user_id = %L', pg_temp.g('dx'), pg_temp.u('B'))), '0', 'F membrul nu-l scoate pe celalalt');
SELECT pg_temp.egal(pg_temp.nr(format($q$UPDATE public.chat_members SET member_role = 'admin' WHERE chat_id = %s AND user_id = auth.uid()$q$, pg_temp.g('dx'))), 'EROARE 42501',
  'F membrul nu-si schimba rolul');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_members SET muted = true, notifications_enabled = false WHERE chat_id = %s AND user_id = auth.uid()', pg_temp.g('dx'))), '1',
  'F membrul isi schimba sunetul si notificarile');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_members SET muted = false, notifications_enabled = true WHERE chat_id = %s AND user_id = auth.uid()', pg_temp.g('dx'))), '1',
  'F ... si le repune');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_members SET muted = true WHERE chat_id = %s AND user_id = %L', pg_temp.g('dx'), pg_temp.u('B'))), '0',
  'F membrul nu schimba setarile celuilalt');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chat_mark_read(%s)', pg_temp.g('dx'))), '00000', 'F citirea (fn_chat_mark_read) merge');
SELECT pg_temp.egal(pg_temp.nr(format($q$UPDATE public.internal_chats SET chat_type = 'direct' WHERE id = %s$q$, pg_temp.g('G'))), 'EROARE 42501', 'F adminul nu transforma grupul in conversatie in doi');
SELECT pg_temp.egal(pg_temp.nr(format($q$UPDATE public.internal_chats SET description = 'descriere noua' WHERE id = %s$q$, pg_temp.g('G'))), '1', 'F grupul se modifica in continuare (control)');
SELECT pg_temp.cu('OW');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.internal_chats (name, chat_type, created_by) VALUES ('TEST-CHAT-327A-D', 'direct', %L)$q$, pg_temp.u('OW'))), '42501',
  'F nici owner-ul nu creeaza direct o conversatie in doi (doar prin functie)');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.internal_chats (name, chat_type, created_by) VALUES ('TEST-CHAT-327A-O', 'group', %L)$q$, pg_temp.u('OW'))), '00000',
  'F owner-ul creeaza un grup ca azi (control)');
SELECT pg_temp.egal(pg_temp.nr(format($q$UPDATE public.internal_chats SET name = 'redenumit' WHERE id = %s$q$, pg_temp.g('dx'))), '0', 'F owner-ul nu redenumeste conversatia in doi');
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM public.internal_chats WHERE id = %s', pg_temp.g('dx'))), '0', 'F owner-ul nu sterge conversatia in doi');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.chat_members (chat_id, user_id, member_role) VALUES (%s, %L, 'member')$q$, pg_temp.g('dx'), pg_temp.u('OW'))), '42501',
  'F owner-ul nu se adauga in conversatia in doi');
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM public.chat_members WHERE chat_id = %s', pg_temp.g('dx'))), '0', 'F owner-ul nu scoate membri');
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.nr(format($q$UPDATE public.internal_chats SET chat_type = 'group' WHERE id = %s$q$, pg_temp.g('dx'))), 'EROARE 42501', 'F tipul e imuabil si pentru service_role');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.nr(format($q$UPDATE public.internal_chats SET chat_type = 'group' WHERE id = %s$q$, pg_temp.g('dx'))), 'EROARE 42501', 'F tipul e imuabil si pentru postgres');
SELECT pg_temp.egal((SELECT c.name || '|' || c.archived::text || '|' || (SELECT count(*) FROM public.chat_members m WHERE m.chat_id = c.id)::text
  FROM public.internal_chats c WHERE c.id = pg_temp.g('dx')::bigint), 'Conversație în doi|false|2', 'F dupa toate incercarile: acelasi nume, nearhivat, 2 membri');

-- ================================================================ C: confidentialitate ===========================================================
-- poze si documente in conversatia in doi si in grup
SELECT pg_temp.cu('A');
SELECT pg_temp.egal(pg_temp.urca('chat-imagini', pg_temp.g('dx') || '/p327a.jpg', pg_temp.u('A')::text, NULL), '00000', 'C A incarca o poza in conversatia in doi');
SELECT pg_temp.egal(pg_temp.urca('chat-imagini', pg_temp.g('G') || '/p327a.jpg', pg_temp.u('A')::text, NULL), '00000', 'C A incarca o poza in grup');
SELECT pg_temp.egal(pg_temp.urca('chat-documente', pg_temp.ob('dx', 1, 'pdf'), pg_temp.u('A')::text, pg_temp.meta(100, 'application/pdf')), '00000', 'C A incarca un pdf in doi');
SELECT pg_temp.tine('xd', pg_temp.trimite('dx', pg_temp.ob('dx', 1, 'pdf'), 'contract.pdf', 'f327a000-0000-4000-8000-000000000001'));
SELECT pg_temp.egal(pg_temp.urca('chat-documente', pg_temp.ob('G', 2, 'pdf'), pg_temp.u('A')::text, pg_temp.meta(100, 'application/pdf')), '00000', 'C A incarca un pdf in grup');
SELECT pg_temp.tine('gd', pg_temp.trimite('G', pg_temp.ob('G', 2, 'pdf'), 'grup.pdf', 'f327a000-0000-4000-8000-000000000002'));
SELECT pg_temp.egal(pg_temp.urca('chat-documente', pg_temp.ob('di', 3, 'pdf'), pg_temp.u('A')::text, pg_temp.meta(100, 'application/pdf')), '00000', 'C A incarca un pdf in conversatia cu contul dezactivat');
SELECT pg_temp.egal(pg_temp.trimite('di', pg_temp.ob('di', 3, 'pdf'), 'x.pdf', 'f327a000-0000-4000-8000-000000000003'), 'EROARE PT409', 'C documentul nu pleaca spre un cont dezactivat (PT409)');
-- B (celalalt membru) vede tot
SELECT pg_temp.cu('B');
SELECT pg_temp.egal(pg_temp.cate(format('public.internal_chats WHERE id = %s', pg_temp.g('dx'))) || '/' || pg_temp.cate(format('public.chat_members WHERE chat_id = %s', pg_temp.g('dx')))
  || '/' || pg_temp.cate(format('public.chat_messages WHERE chat_id = %s', pg_temp.g('dx'))) || '/' || pg_temp.cate(format('public.v_chat_list WHERE id = %s', pg_temp.g('dx')))
  || '/' || pg_temp.cate(format('public.chat_documente WHERE chat_id = %s', pg_temp.g('dx'))), '1/2/3/1/1', 'C B (membru): chat / membri / mesaje / lista / documente');
SELECT pg_temp.egal(pg_temp.vede('chat-imagini', pg_temp.g('dx') || '/p327a.jpg') || '/' || pg_temp.vede('chat-documente', pg_temp.ob('dx', 1, 'pdf')), '1/1', 'C B vede poza si fisierul');
-- owner-ul ERP, nemembru: nimic din conversatia in doi; grupul ca azi
SELECT pg_temp.cu('OW');
SELECT pg_temp.egal(pg_temp.cate(format('public.internal_chats WHERE id IN (%s, %s, %s)', pg_temp.g('dx'), pg_temp.g('dn'), pg_temp.g('di'))), '0', 'C owner: nu vede conversatiile in doi');
SELECT pg_temp.egal(pg_temp.cate(format('public.chat_members WHERE chat_id = %s', pg_temp.g('dx'))), '0', 'C owner: nu vede membrii');
SELECT pg_temp.egal(pg_temp.cate(format('public.chat_messages WHERE chat_id = %s', pg_temp.g('dx'))), '0', 'C owner: nu vede mesajele');
SELECT pg_temp.egal(pg_temp.cate(format('public.v_chat_list WHERE id = %s', pg_temp.g('dx'))), '0', 'C owner: lista nu arata conversatiile altora');
SELECT pg_temp.egal(pg_temp.cate('public.fn_chat_directe_mele()'), '0', 'C owner: fn_chat_directe_mele goala');
SELECT pg_temp.egal(pg_temp.cate(format('public.chat_documente WHERE chat_id = %s', pg_temp.g('dx'))), '0', 'C owner: nu vede documentele');
SELECT pg_temp.egal(pg_temp.vede('chat-imagini', pg_temp.g('dx') || '/p327a.jpg'), '0', 'C owner: nu vede poza');
SELECT pg_temp.egal(pg_temp.vede('chat-documente', pg_temp.ob('dx', 1, 'pdf')), '0', 'C owner: nu vede fisierul');
SELECT pg_temp.egal(pg_temp.v(format($q$SELECT public.fn_chat_imagine_permis(%L, NULL, 'select')::text$q$, pg_temp.g('dx') || '/p327a.jpg')), 'false', 'C owner: functia pozelor = false');
SELECT pg_temp.egal(pg_temp.nr(format($q$UPDATE public.chat_messages SET content = 'x' WHERE chat_id = %s$q$, pg_temp.g('dx'))), '0', 'C owner: nu modifica mesaje');
SELECT pg_temp.egal(pg_temp.nr(format($q$UPDATE public.chat_messages SET deleted = true WHERE chat_id = %s$q$, pg_temp.g('dx'))), '0', 'C owner: nu sterge logic mesaje');
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM public.chat_messages WHERE chat_id = %s', pg_temp.g('dx'))), '0', 'C owner: nu sterge mesaje');
SELECT pg_temp.egal(pg_temp.scrie('dx', 'intru si eu'), 'EROARE 42501', 'C owner: nu scrie');
SELECT pg_temp.egal(pg_temp.cate(format('public.internal_chats WHERE id = %s', pg_temp.g('G'))) || '/' || pg_temp.cate(format('public.chat_members WHERE chat_id = %s', pg_temp.g('G')))
  || '/' || pg_temp.cate(format('public.chat_documente WHERE chat_id = %s', pg_temp.g('G'))), '1/3/1', 'C owner: grupul il vede ca azi (chat / membri / documente)');
SELECT pg_temp.egal(pg_temp.vede('chat-imagini', pg_temp.g('G') || '/p327a.jpg') || '/' || pg_temp.vede('chat-documente', pg_temp.ob('G', 2, 'pdf')), '1/1', 'C owner: poza si fisierul din grup, ca azi');
SELECT pg_temp.egal(pg_temp.nr(format($q$UPDATE public.chat_messages SET deleted = true WHERE id = %s$q$, pg_temp.g('g0'))), '1', 'C owner: in grup sterge logic, ca azi');
-- nemembrul si anon: nimic
SELECT pg_temp.cu('N');
SELECT pg_temp.egal(pg_temp.cate(format('public.internal_chats WHERE id = %s', pg_temp.g('dx'))) || '/' || pg_temp.cate(format('public.chat_messages WHERE chat_id = %s', pg_temp.g('dx')))
  || '/' || pg_temp.vede('chat-documente', pg_temp.ob('dx', 1, 'pdf')) || '/' || pg_temp.vede('chat-imagini', pg_temp.g('dx') || '/p327a.jpg'), '0/0/0/0', 'C nemembrul: nimic');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.cate(format('public.internal_chats WHERE id = %s', pg_temp.g('dx'))) || '/' || pg_temp.cate(format('public.chat_messages WHERE chat_id = %s', pg_temp.g('dx'))),
  '0/0', 'C anon: nimic');
-- necititele: conversatia in doi intra la membri (regula de azi), nu la owner (now() e constant in tranzactie: citirea lui B se muta inapoi)
SELECT pg_temp.ca(NULL, 'postgres');
UPDATE public.chat_members SET last_read_at = now() - interval '1 hour' WHERE chat_id = pg_temp.g('dx')::bigint AND user_id = pg_temp.u('B');
SELECT pg_temp.cu('B');
SELECT pg_temp.tine('nb', pg_temp.v('SELECT public.fn_chat_total_unread()::text'));
SELECT pg_temp.cu('A');
SELECT pg_temp.tine('x2', pg_temp.scrie('dx', 'inca unul'));
SELECT pg_temp.cu('B');
SELECT pg_temp.egal(pg_temp.v('SELECT public.fn_chat_total_unread()::text'), (pg_temp.g('nb')::int + 1)::text, 'C necititele lui B cresc cu mesajul din doi');
SELECT pg_temp.cu('OW');
SELECT pg_temp.egal(pg_temp.v('SELECT public.fn_chat_total_unread()::text'), '0', 'C necititele owner-ului nemembru: 0');
-- O singura definitie (L19): politicile tabelelor chat-ului numesc owner-ul DOAR prin fn_chat_owner_peste (exceptie: crearea unui grup)
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT string_agg(po.polname, ',' ORDER BY po.polname COLLATE "C") FROM pg_policy po WHERE po.polrelid IN ('public.internal_chats'::regclass,
  'public.chat_members'::regclass, 'public.chat_messages'::regclass, 'public.chat_documente'::regclass)
  AND (coalesce(pg_get_expr(po.polqual, po.polrelid), '') || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '')) ~ 'fn_is_app_owner|is_owner'), 'chats_insert_owner',
  'C politicile: owner-ul direct doar la crearea unui grup');
SELECT pg_temp.egal((SELECT count(*)::text FROM pg_policy po WHERE po.polrelid IN ('public.internal_chats'::regclass, 'public.chat_members'::regclass,
  'public.chat_messages'::regclass, 'public.chat_documente'::regclass)
  AND (coalesce(pg_get_expr(po.polqual, po.polrelid), '') || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '')) ~ 'fn_chat_owner_peste'), '11',
  'C politicile: 11 trec prin fn_chat_owner_peste');

-- ================================================================ A: audio =======================================================================
SELECT pg_temp.egal((SELECT string_agg(e || '=' || public.fn_chatdoc_mime(e), ' ' ORDER BY e COLLATE "C") FROM unnest(ARRAY['m4a', 'mp3', 'aac', 'ogg', 'opus', 'wav', 'webm', 'amr']) e),
  'aac=audio/aac amr=audio/amr m4a=audio/mp4 mp3=audio/mpeg ogg=audio/ogg opus=audio/ogg wav=audio/wav webm=audio/webm', 'A cele 8 extensii audio, tipul canonic');
SELECT pg_temp.egal((SELECT count(*)::text FROM unnest(ARRAY['M4A', 'mp4', 'flac', 'mid', '3gp', 'aiff', 'weba', 'wma', 'm4a ']) e WHERE public.fn_chatdoc_mime(e) IS NULL), '9',
  'A alte formate / majuscule / spatii = nepermise');
SELECT pg_temp.egal((SELECT count(*)::text FROM unnest(ARRAY['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'csv', 'txt', 'dwg', 'dxf', 'zip']) e
  WHERE public.fn_chatdoc_mime(e) IS NOT NULL AND NOT public.fn_chatdoc_audio(e)), '14', 'A cele 14 tipuri de documente raman (si nu sunt audio)');
SELECT pg_temp.egal((SELECT b.public::text || ' ' || b.file_size_limit::text || ' ' || cardinality(b.allowed_mime_types)::text FROM storage.buckets b WHERE b.id = 'chat-documente'),
  'false 26214400 21', 'A bucket-ul: privat, 25 MiB, 21 de tipuri');
SELECT pg_temp.ok((SELECT array_agg(DISTINCT t ORDER BY t) FROM storage.buckets b, unnest(b.allowed_mime_types) t WHERE b.id = 'chat-documente')
  = (SELECT array_agg(DISTINCT public.fn_chatdoc_mime(e) ORDER BY public.fn_chatdoc_mime(e)) FROM unnest(ARRAY['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods',
      'csv', 'txt', 'dwg', 'dxf', 'zip', 'm4a', 'mp3', 'aac', 'ogg', 'opus', 'wav', 'webm', 'amr']) e), 'A tipurile bucket-ului = imaginea listei pozitive');
SELECT pg_temp.cu('A');
SELECT pg_temp.egal(pg_temp.urca('chat-documente', pg_temp.ob('G', 10, 'm4a'), pg_temp.u('A')::text, pg_temp.meta(5000, 'audio/mp4')), '00000', 'A A incarca un m4a (inregistrare iPhone)');
SELECT pg_temp.egal(pg_temp.urca('chat-documente', pg_temp.ob('G', 11, 'ogg'), pg_temp.u('A')::text, pg_temp.meta(3000, 'audio/ogg')), '00000', 'A A incarca un ogg');
SELECT pg_temp.egal(pg_temp.urca('chat-documente', pg_temp.ob('G', 12, 'mp3'), pg_temp.u('A')::text, pg_temp.meta(7000, 'audio/mpeg')), '00000', 'A A incarca un mp3');
SELECT pg_temp.egal(pg_temp.urca('chat-documente', pg_temp.ob('G', 13, 'webm'), pg_temp.u('A')::text, pg_temp.meta(100, 'audio/webm;codecs=opus')), '00000',
  'A A incarca un webm cu tipul "audio/webm;codecs=opus"');
SELECT pg_temp.egal(pg_temp.urca('chat-documente', pg_temp.ob('G', 14, 'pdf'), pg_temp.u('A')::text, pg_temp.meta(100, 'application/pdf')), '00000', 'A A incarca un pdf');
SELECT pg_temp.egal(pg_temp.vocal('G', pg_temp.ob('G', 10, 'm4a'), 0, 'f327a000-0000-4000-8000-000000000010'), 'EROARE PT400', 'A vocal: durata 0 = PT400');
SELECT pg_temp.egal(pg_temp.vocal('G', pg_temp.ob('G', 10, 'm4a'), 301, 'f327a000-0000-4000-8000-000000000010'), 'EROARE PT400', 'A vocal: durata 301 = PT400');
SELECT pg_temp.egal(pg_temp.vocal('G', pg_temp.ob('G', 10, 'm4a'), -5, 'f327a000-0000-4000-8000-000000000010'), 'EROARE PT400', 'A vocal: durata negativa = PT400');
SELECT pg_temp.egal(pg_temp.vocal('G', pg_temp.ob('G', 10, 'm4a'), NULL, 'f327a000-0000-4000-8000-000000000010'), 'EROARE PT400', 'A vocal: fara durata = PT400');
SELECT pg_temp.egal(pg_temp.em(format('SELECT public.fn_chatdoc_trimite_vocal(%s, %L, 0, %L::uuid)::text', pg_temp.g('G'), pg_temp.ob('G', 10, 'm4a'), 'f327a000-0000-4000-8000-000000000010')),
  'EROARE PT400 CHAT_DOC_DURATA_INVALIDA', 'A vocal: mesajul erorii de durata');
SELECT pg_temp.egal(pg_temp.vocal('G', pg_temp.ob('G', 14, 'pdf'), 10, 'f327a000-0000-4000-8000-000000000014'), 'EROARE PT400', 'A vocal: un pdf nu e mesaj vocal');
SELECT pg_temp.egal(pg_temp.vocal('G', pg_temp.ob('G', 13, 'webm'), 10, 'f327a000-0000-4000-8000-000000000013'), 'EROARE PT400', 'A vocal: tipul cu "codecs=" e refuzat (ecranul il scoate)');
SELECT pg_temp.tine('mv', pg_temp.vocal('G', pg_temp.ob('G', 10, 'm4a'), 42, 'f327a000-0000-4000-8000-000000000010'));
SELECT pg_temp.egal(pg_temp.vocal('G', pg_temp.ob('G', 10, 'm4a'), 42, 'f327a000-0000-4000-8000-000000000010'), pg_temp.g('mv'), 'A vocal: reluarea identica = acelasi mesaj');
SELECT pg_temp.egal(pg_temp.vocal('G', pg_temp.ob('G', 10, 'm4a'), 43, 'f327a000-0000-4000-8000-000000000010'), 'EROARE 23505', 'A vocal: aceeasi cheie, alta durata = 23505');
SELECT pg_temp.egal(pg_temp.trimite('G', pg_temp.ob('G', 10, 'm4a'), 'Mesaj vocal.m4a', 'f327a000-0000-4000-8000-000000000010'), 'EROARE 23505',
  'A vocal: aceeasi cheie trimisa ca document obisnuit = 23505');
SELECT pg_temp.tine('mv2', pg_temp.vocal('G', pg_temp.ob('G', 11, 'ogg'), 125, 'f327a000-0000-4000-8000-000000000011'));
SELECT pg_temp.tine('ma', pg_temp.trimite('G', pg_temp.ob('G', 12, 'mp3'), 'inregistrare sedinta.mp3', 'f327a000-0000-4000-8000-000000000012'));
SELECT pg_temp.cu('N');
SELECT pg_temp.egal(pg_temp.vocal('G', pg_temp.ob('G', 10, 'm4a'), 42, 'f327a000-0000-4000-8000-000000000020'), 'EROARE 42501', 'A vocal: nemembrul nu trimite');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.vocal('G', pg_temp.ob('G', 10, 'm4a'), 42, 'f327a000-0000-4000-8000-000000000021'), 'EROARE 42501', 'A vocal: anon');
SELECT pg_temp.ca(pg_temp.u('A'), 'service_role');
SELECT pg_temp.egal(pg_temp.vocal('G', pg_temp.ob('G', 10, 'm4a'), 42, 'f327a000-0000-4000-8000-000000000022'), 'EROARE 42501', 'A vocal: service_role fara EXECUTE');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT m.content FROM public.chat_messages m WHERE m.id = pg_temp.g('mv')::bigint), chr(127908) || ' Mesaj vocal (0:42)', 'A vocal: textul mesajului');
SELECT pg_temp.egal((SELECT m.content FROM public.chat_messages m WHERE m.id = pg_temp.g('mv2')::bigint), chr(127908) || ' Mesaj vocal (2:05)', 'A vocal: minute si secunde');
SELECT pg_temp.egal((SELECT d.nume || '|' || d.extensie || '|' || d.mime || '|' || d.vocal::text || '|' || d.durata_s::text || '|' || d.marime::text
  FROM public.chat_documente d WHERE d.mesaj_id = pg_temp.g('mv')::bigint), 'Mesaj vocal.m4a|m4a|audio/mp4|true|42|5000', 'A vocal: documentul (nume pus de server, durata, marimea din Storage)');
SELECT pg_temp.egal((SELECT d.cerere_md5 FROM public.chat_documente d WHERE d.mesaj_id = pg_temp.g('mv')::bigint),
  md5(pg_temp.g('G') || '|' || pg_temp.ob('G', 10, 'm4a') || '|Mesaj vocal.m4a||v42'), 'A vocal: amprenta cererii cuprinde durata');
SELECT pg_temp.egal((SELECT m.content || '|' || d.vocal::text || '|' || coalesce(d.durata_s::text, '-') || '|' || d.mime FROM public.chat_documente d
  JOIN public.chat_messages m ON m.id = d.mesaj_id WHERE d.mesaj_id = pg_temp.g('ma')::bigint),
  chr(128206) || ' inregistrare sedinta.mp3|false|-|audio/mpeg', 'A fisier audio ca document obisnuit (agrafa, fara durata)');
SELECT pg_temp.egal((SELECT d.cerere_md5 || '|' || d.vocal::text FROM public.chat_documente d WHERE d.mesaj_id = pg_temp.g('gd')::bigint),
  md5(pg_temp.g('G') || '|' || pg_temp.ob('G', 2, 'pdf') || '|grup.pdf|') || '|false', 'A documentele obisnuite: aceeasi amprenta ca in 20270314a');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5, vocal, durata_s)
  VALUES (%s, NULL, %L, 'x.pdf', 'pdf', 'application/pdf', 1, md5('x'), md5('o'), true, 5)$q$, pg_temp.g('G'), pg_temp.ob('G', 30, 'pdf'))), '23514', 'A CHECK: vocal doar audio');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5, vocal, durata_s)
  VALUES (%s, NULL, %L, 'x.m4a', 'm4a', 'audio/mp4', 1, md5('x'), md5('o'), true, NULL)$q$, pg_temp.g('G'), pg_temp.ob('G', 31, 'm4a'))), '23514', 'A CHECK: vocal fara durata');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5, vocal, durata_s)
  VALUES (%s, NULL, %L, 'x.m4a', 'm4a', 'audio/mp4', 1, md5('x'), md5('o'), false, 5)$q$, pg_temp.g('G'), pg_temp.ob('G', 32, 'm4a'))), '23514', 'A CHECK: durata fara vocal');
SELECT pg_temp.egal(pg_temp.st(format($q$INSERT INTO public.chat_documente (chat_id, mesaj_id, cale, nume, extensie, mime, marime, cerere_md5, obiect_md5, vocal, durata_s)
  VALUES (%s, NULL, %L, 'x.m4a', 'm4a', 'audio/mp4', 1, md5('x'), md5('o'), true, 301)$q$, pg_temp.g('G'), pg_temp.ob('G', 33, 'm4a'))), '23514', 'A CHECK: durata peste 300');
SELECT pg_temp.cu('A');
SELECT pg_temp.egal(pg_temp.st(format('SELECT public.fn_chatdoc_scrie(%s, %L, %L, %L::uuid, NULL, NULL)', pg_temp.g('G'), pg_temp.ob('G', 14, 'pdf'), 'a.pdf',
  'f327a000-0000-4000-8000-000000000030')), '42501', 'A clientul nu cheama fn_chatdoc_scrie (interna)');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chatdoc_audio('m4a')$$), '42501', 'A clientul nu cheama fn_chatdoc_audio');
SELECT pg_temp.egal(pg_temp.cate(format('public.chat_documente WHERE chat_id = %s AND vocal', pg_temp.g('G'))), '2', 'A membrul vede mesajele vocale (citire ca la documente)');

-- ================================================================ P: notificarile ================================================================
SELECT pg_temp.ca(NULL, 'postgres');
INSERT INTO public.chat_push_abonamente (user_id, endpoint, p256dh, auth, cheie_vapid)
  SELECT pg_temp.u(k), 'https://fcm.googleapis.com/fcm/send/test327a-' || k, repeat('A', 87), repeat('a', 22), repeat('K', 87) FROM unnest(ARRAY['A', 'B', 'C', 'N', 'OW']) k;
INSERT INTO public.chat_push_setari (user_id, arata_text) VALUES (pg_temp.u('C'), true);
UPDATE public.chat_members SET muted = true WHERE chat_id = pg_temp.g('G')::bigint AND user_id = pg_temp.u('B');
SELECT pg_temp.egal(public.fn_chat_push_destinatar(pg_temp.g('G')::bigint, pg_temp.u('B'), pg_temp.u('A'))::text || '/'
  || public.fn_chat_push_destinatar(pg_temp.g('G')::bigint, pg_temp.u('B'), pg_temp.u('A'), false)::text || '/'
  || public.fn_chat_push_destinatar(pg_temp.g('G')::bigint, pg_temp.u('B'), pg_temp.u('A'), true)::text, 'false/false/true',
  'P regula: fara sunet blocheaza, mentiunea trece (forma veche = fara mentiune)');
SELECT pg_temp.cu('A');
SELECT pg_temp.tine('p1', pg_temp.scrie('G', 'salut tuturor'));
SELECT pg_temp.tine('p2', pg_temp.scrie('G', '@proba beta vino la birou'));
SELECT pg_temp.tine('p3', pg_temp.scrie('G', '@proba alfa ma mentionez singur'));
SELECT pg_temp.tine('p4', pg_temp.scrie('G', '@PROBA NEMEMBRU nu e in grup'));
SELECT pg_temp.tine('p5', pg_temp.scrie('G', 'mail: a@proba beta.ro'));
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.coada(pg_temp.g('p1')), 'GAMA', 'P fara mentiune: B (fara sunet) nu primeste, autorul nu primeste');
SELECT pg_temp.egal(pg_temp.coada(pg_temp.g('p2')), 'BETA,GAMA', 'P mentiune: B primeste desi e fara sunet');
SELECT pg_temp.egal(pg_temp.coada(pg_temp.g('p3')), 'GAMA', 'P autorul care se mentioneaza nu primeste');
SELECT pg_temp.egal(pg_temp.coada(pg_temp.g('p4')), 'GAMA', 'P nemembrul mentionat nu primeste');
SELECT pg_temp.egal(pg_temp.coada(pg_temp.g('p5')), 'GAMA', 'P "a@proba beta" (mail) nu e mentiune');
SELECT pg_temp.egal(pg_temp.chei(pg_temp.cont(pg_temp.g('p2'), 'B')), 'b,c,m,me,n,t,u,v', 'P continut la mentionat: cheia me in plus');
SELECT pg_temp.egal(pg_temp.cont(pg_temp.g('p2'), 'B') ->> 'me', 'true', 'P me = true');
SELECT pg_temp.egal(pg_temp.chei(pg_temp.cont(pg_temp.g('p2'), 'C')), 'b,c,m,n,t,u,v', 'P continut la nementionat: cheile de azi (sw.js de azi neschimbat)');
SELECT pg_temp.egal(pg_temp.cont(pg_temp.g('p2'), 'B') ->> 'b', 'ALFA te-a menționat', 'P text: "<prenume> te-a menționat" (fara text)');
SELECT pg_temp.egal(pg_temp.cont(pg_temp.g('p2'), 'C') ->> 'b', 'ALFA: @proba beta vino la birou', 'P text cu textul pornit, nementionat (ca azi)');
SELECT pg_temp.egal((pg_temp.cont(pg_temp.g('p2'), 'B') ->> 'v') || '|' || (pg_temp.cont(pg_temp.g('p2'), 'B') ->> 't'), '1|TEST-CHAT-327A-G', 'P v ramane 1; titlul grupului ca azi');
INSERT INTO public.chat_push_setari (user_id, arata_text) VALUES (pg_temp.u('B'), true);
SELECT pg_temp.egal(pg_temp.cont(pg_temp.g('p2'), 'B') ->> 'b', 'ALFA te-a menționat: @proba beta vino la birou', 'P text: "<prenume> te-a menționat: <inceput>" (text pornit)');
SELECT pg_temp.egal(pg_temp.cont(pg_temp.g('mv'), 'B') ->> 'b', 'ALFA a trimis un mesaj vocal', 'P text: mesaj vocal');
SELECT pg_temp.egal(pg_temp.cont(pg_temp.g('ma'), 'B') ->> 'b', 'ALFA a trimis un fișier audio', 'P text: fisier audio');
SELECT pg_temp.egal(pg_temp.cont(pg_temp.g('gd'), 'B') ->> 'b', 'ALFA: ' || chr(128206) || ' grup.pdf', 'P text: documentul obisnuit ca azi');
-- notificari oprite / arhivat / cont inactiv: blocheaza si mentiunea
UPDATE public.chat_members SET notifications_enabled = false WHERE chat_id = pg_temp.g('G')::bigint AND user_id = pg_temp.u('B');
SELECT pg_temp.cu('A');
SELECT pg_temp.tine('p6', pg_temp.scrie('G', '@proba beta cu notificarile oprite'));
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.coada(pg_temp.g('p6')), 'GAMA', 'P notificari oprite: mentiunea NU trece');
UPDATE public.chat_members SET notifications_enabled = true WHERE chat_id = pg_temp.g('G')::bigint AND user_id = pg_temp.u('B');
UPDATE auth.users SET banned_until = '2999-12-31' WHERE id = pg_temp.u('C');
SELECT pg_temp.cu('A');
SELECT pg_temp.tine('p7', pg_temp.scrie('G', '@proba gama si @proba beta'));
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.coada(pg_temp.g('p7')), 'BETA', 'P cont inactiv mentionat: nu primeste');
UPDATE auth.users SET banned_until = NULL WHERE id = pg_temp.u('C');
UPDATE public.internal_chats SET archived = true WHERE id = pg_temp.g('G')::bigint;
SELECT pg_temp.cu('A');
SELECT pg_temp.tine('p8', pg_temp.scrie('G', '@proba beta in arhiva'));
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.coada(pg_temp.g('p8')), '', 'P chat arhivat: nimeni, nici mentionatul');
UPDATE public.internal_chats SET archived = false WHERE id = pg_temp.g('G')::bigint;
-- reverificarea la preluare: mesajul editat fara mentiune / sters
SELECT pg_temp.egal(pg_temp.motiv(pg_temp.g('p2'), 'B') || '/' || pg_temp.motiv(pg_temp.g('p2'), 'C'), '-/-', 'P motiv: mentionatul si celalalt inca destinatari');
SELECT pg_temp.cu('A');
SELECT pg_temp.egal(pg_temp.nr(format($q$UPDATE public.chat_messages SET content = 'vino la birou' WHERE id = %s$q$, pg_temp.g('p2'))), '1', 'P A scoate mentiunea (editare)');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.motiv(pg_temp.g('p2'), 'B') || '/' || pg_temp.motiv(pg_temp.g('p2'), 'C'), 'nu_mai_e_destinatar/-', 'P editat fara mentiune: B (fara sunet) nu mai primeste');
SELECT pg_temp.egal(pg_temp.chei(pg_temp.cont(pg_temp.g('p2'), 'B')), 'b,c,m,n,t,u,v', 'P editat fara mentiune: fara cheia me');
SELECT pg_temp.cu('A');
SELECT pg_temp.egal(pg_temp.nr(format($q$UPDATE public.chat_messages SET content = 'vino @Proba Beta' WHERE id = %s$q$, pg_temp.g('p1'))), '1', 'P A adauga o mentiune la un mesaj vechi');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.chat_messages SET deleted = true WHERE id = %s', pg_temp.g('p6'))), '1', 'P A sterge logic un mesaj');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.coada(pg_temp.g('p1')), 'GAMA', 'P editarea nu pune notificari noi (doar mesajele noi intra in coada)');
SELECT pg_temp.egal(pg_temp.motiv(pg_temp.g('p6'), 'C'), 'mesaj_sters', 'P sters: mesaj_sters');
-- conversatia in doi: titlul = numele autorului
SELECT pg_temp.cu('A');
SELECT pg_temp.tine('p9', pg_temp.scrie('dx', 'salut, ne vedem la 3'));
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.coada(pg_temp.g('p9')), 'BETA', 'P in doi: doar celalalt membru (nu owner-ul)');
SELECT pg_temp.egal((pg_temp.cont(pg_temp.g('p9'), 'B') ->> 't') || '|' || (pg_temp.cont(pg_temp.g('p9'), 'B') ->> 'b'), 'PROBA ALFA|ALFA: salut, ne vedem la 3',
  'P in doi: titlul = numele celui care scrie');
UPDATE public.profiles SET name = '  PROBA   ALFA  ' WHERE id = pg_temp.u('A');
SELECT pg_temp.egal(pg_temp.cont(pg_temp.g('p9'), 'B') ->> 't', 'PROBA ALFA', 'P in doi: titlul cu spatiile comprimate');
UPDATE public.profiles SET name = 'PROBA ALFA' WHERE id = pg_temp.u('A');
-- o eroare a cozii nu opreste mesajul
ALTER TABLE public.chat_push_coada ADD CONSTRAINT t327a_blocheaza CHECK (mesaj_id < 0) NOT VALID;
SELECT pg_temp.cu('A');
SELECT pg_temp.tine('p10', pg_temp.scrie('G', '@proba beta mesaj cu coada stricata'));
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_messages WHERE id = pg_temp.g('p10')::bigint) || '/' || pg_temp.coada(pg_temp.g('p10')), '1/',
  'P coada stricata: mesajul ramane, doar notificarea lipseste');
ALTER TABLE public.chat_push_coada DROP CONSTRAINT t327a_blocheaza;

-- ================================================================ M: mentiunile ==================================================================
DO $vectori$
DECLARE v jsonb := nullif(current_setting('clona.vectori_mentiuni', true), '')::jsonb; c jsonb; mb jsonb; r text; e text;
BEGIN
  PERFORM pg_temp.ok(v IS NOT NULL AND jsonb_array_length(v -> 'cazuri') >= 40, 'M vectorii comuni sunt incarcati (' || coalesce(jsonb_array_length(v -> 'cazuri'), 0) || ' cazuri)');
  IF v IS NULL THEN RETURN; END IF;
  FOR c IN SELECT x FROM jsonb_array_elements(v -> 'cazuri') x LOOP
    mb := coalesce(c -> 'membri', v -> 'membri');
    r := (SELECT coalesce(string_agg(u::text, ',' ORDER BY u::text COLLATE "C"), '') FROM unnest(public.fn_chat_mentionati_lista(c ->> 'text',
           ARRAY(SELECT (m ->> 'user_id')::uuid FROM jsonb_array_elements(mb) WITH ORDINALITY AS y(m, i) ORDER BY i),
           ARRAY(SELECT m ->> 'nume' FROM jsonb_array_elements(mb) WITH ORDINALITY AS y(m, i) ORDER BY i))) u);
    e := (SELECT coalesce(string_agg(x, ',' ORDER BY x COLLATE "C"), '') FROM jsonb_array_elements_text(coalesce(c -> 'sql', c -> 'mentionati')) x);
    PERFORM pg_temp.egal(r, e, 'M vector: ' || (c ->> 'nume') || CASE WHEN c ? 'divergent' THEN ' (divergent fata de JS, declarat)' ELSE '' END);
  END LOOP;
END $vectori$;
SELECT pg_temp.egal((SELECT string_agg(split_part(p.name, ' ', 2), ',' ORDER BY p.name COLLATE "C") FROM unnest(public.fn_chat_mentionati(pg_temp.g('G')::bigint,
  '@PROBA BETA si @proba gama, nu @proba nemembru')) u JOIN public.profiles p ON p.id = u), 'BETA,GAMA', 'M fn_chat_mentionati: doar membrii chat-ului');
SELECT pg_temp.egal(public.fn_chat_mentionati(pg_temp.g('G')::bigint, 'fara arond')::text || '/' || public.fn_chat_mentionati(pg_temp.g('G')::bigint, NULL)::text
  || '/' || public.fn_chat_mentionati(NULL, '@proba beta')::text, '{}/{}/{}', 'M fara "@" / NULL = lista goala');
SELECT pg_temp.cu('A');
SELECT pg_temp.egal(pg_temp.st(format($q$SELECT public.fn_chat_mentionati(%s, '@proba beta')$q$, pg_temp.g('G'))), '42501', 'M clientul nu cheama fn_chat_mentionati');
SELECT pg_temp.egal(pg_temp.st($$SELECT public.fn_chat_mentionati_lista('@a', ARRAY[auth.uid()], ARRAY['a'])$$), '42501', 'M clientul nu cheama fn_chat_mentionati_lista');

-- ================================================================ G: drepturile ==================================================================
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT string_agg(r || ':' || p.proname, ',' ORDER BY r COLLATE "C", p.proname COLLATE "C") FROM pg_proc p, unnest(ARRAY['anon', 'authenticated', 'service_role']) r
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_chat_e_direct', 'fn_chat_owner_peste', 'fn_chat_direct_poate_scrie', 'fn_chat_direct_deschide',
    'fn_chat_directe_mele', 'trg_chat_direct_chats', 'trg_chat_direct_membri', 'trg_chat_direct_mesaj', 'fn_chat_nume_mentiune', 'fn_chat_mentiune_cuvant',
    'fn_chat_mentionati_lista', 'fn_chat_mentionati', 'fn_chatdoc_audio', 'fn_chatdoc_scrie', 'fn_chatdoc_trimite_vocal', 'fn_chat_membri_vizibili',
    'fn_chat_direct_creeaza')
    AND has_function_privilege(r, p.oid, 'EXECUTE')),
  'authenticated:fn_chat_direct_deschide,authenticated:fn_chat_directe_mele,authenticated:fn_chat_e_direct,authenticated:fn_chat_owner_peste,authenticated:fn_chatdoc_trimite_vocal',
  'G EXECUTE pe functiile noi: exact cele 5 pentru authenticated, nimic pentru anon / service_role');
SELECT pg_temp.egal((SELECT string_agg(r || ':' || p, ',' ORDER BY r COLLATE "C", p COLLATE "C") FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r,
  unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p WHERE has_table_privilege(r, 'public.chat_directe', p)), NULL,
  'G chat_directe: niciun drept pentru clienti (fiecare drept separat)');
SELECT pg_temp.egal((SELECT c.relrowsecurity::text || '/' || (SELECT count(*) FROM pg_policy po WHERE po.polrelid = c.oid)::text FROM pg_class c WHERE c.oid = 'public.chat_directe'::regclass),
  'true/0', 'G chat_directe: RLS activ, nicio politica');
SELECT pg_temp.cu('A');
SELECT pg_temp.egal(pg_temp.cate('public.chat_directe'), 'EROARE 42501', 'G clientul nu citeste chat_directe');

-- ================================================================ V: cine afla membrii (r2) ======================================================
-- fn_is_chat_member / fn_is_chat_admin: pentru o conversatie in doi, un client care nu e membru (nemembru, owner, anon, fara JWT) primeste
--   acelasi raspuns ca pentru un chat inexistent; grupurile raman ca azi; membrul si intrebarea despre sine raspund adevarul; caile server la fel.
SELECT pg_temp.ca(NULL, 'postgres');
CREATE FUNCTION pg_temp.vz(p_chat text, p_k text) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.v(format('SELECT public.fn_is_chat_member(%s, %L)::text', p_chat, pg_temp.u(p_k))) || ':'
      || pg_temp.v(format('SELECT public.fn_is_chat_admin(%s, %L)::text', p_chat, pg_temp.u(p_k)))
$f$;
GRANT EXECUTE ON FUNCTION pg_temp.vz(text, text) TO authenticated, anon, service_role;
SELECT pg_temp.tine('nx', '999999999');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.internal_chats WHERE id = pg_temp.g('nx')::bigint), '0', 'V id-ul de control nu exista');
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('dx'), 'A') || '/' || pg_temp.vz(pg_temp.g('dx'), 'B') || '/' || pg_temp.vz(pg_temp.g('G'), 'A'),
  'true:false/true:false/true:true', 'V postgres (cale server): adevarul, in doi si in grup');
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('dx'), 'A') || '/' || pg_temp.vz(pg_temp.g('dx'), 'B'), 'true:false/true:false', 'V service_role (cale server): adevarul');
-- nemembrul N: in doi = ca la id inexistent; grupul ca azi
SELECT pg_temp.cu('N');
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('dx'), 'A') || '/' || pg_temp.vz(pg_temp.g('dx'), 'B'),
  pg_temp.vz(pg_temp.g('nx'), 'A') || '/' || pg_temp.vz(pg_temp.g('nx'), 'B'), 'V nemembrul: conversatia altora = ca un chat inexistent');
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('dx'), 'A'), 'false:false', 'V nemembrul: false pe membrii altora');
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('G'), 'B') || '/' || pg_temp.vz(pg_temp.g('G'), 'A'), 'true:false/true:true', 'V nemembrul: grupul raspunde ca azi');
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('dn'), 'N') || '/' || pg_temp.vz(pg_temp.g('dn'), 'A') || '/' || pg_temp.vz(pg_temp.g('dx'), 'N'),
  'true:false/true:false/false:false', 'V despre sine si in propria conversatie: adevarul');
SELECT pg_temp.egal(pg_temp.scrie('di', 'intru'), 'EROARE 42501', 'V nemembrul care scrie intr-o conversatie in doi blocata: 42501, ca oriunde (nu PT409)');
SELECT pg_temp.egal(pg_temp.scrie('dx', 'intru'), 'EROARE 42501', 'V nemembrul care scrie intr-o conversatie in doi activa: 42501');
-- owner-ul nemembru: la fel ca nemembrul
SELECT pg_temp.cu('OW');
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('dx'), 'A') || '/' || pg_temp.vz(pg_temp.g('dx'), 'B') || '/' || pg_temp.vz(pg_temp.g('di'), 'I'),
  pg_temp.vz(pg_temp.g('nx'), 'A') || '/' || pg_temp.vz(pg_temp.g('nx'), 'B') || '/' || pg_temp.vz(pg_temp.g('nx'), 'I'), 'V owner nemembru: conversatiile altora = ca un chat inexistent');
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('dx'), 'A'), 'false:false', 'V owner nemembru: false');
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('G'), 'B') || '/' || pg_temp.vz(pg_temp.g('G'), 'A'), 'true:false/true:true', 'V owner: grupul ca azi');
SELECT pg_temp.egal(pg_temp.scrie('di', 'intru'), 'EROARE 42501', 'V owner nemembru care scrie in conversatia blocata: 42501 (nu PT409)');
-- anon si authenticated fara JWT: in doi = ca la id inexistent
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('dx'), 'A') || '/' || pg_temp.vz(pg_temp.g('dx'), 'B'),
  pg_temp.vz(pg_temp.g('nx'), 'A') || '/' || pg_temp.vz(pg_temp.g('nx'), 'B'), 'V anon: conversatia in doi = ca un chat inexistent');
SELECT pg_temp.ok(pg_temp.vz(pg_temp.g('dx'), 'A') NOT LIKE 'true%', 'V anon: niciodata true pe o conversatie in doi');
SELECT pg_temp.ca(NULL, 'authenticated');
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('dx'), 'A') || '/' || pg_temp.vz(pg_temp.g('dx'), 'B'),
  pg_temp.vz(pg_temp.g('nx'), 'A') || '/' || pg_temp.vz(pg_temp.g('nx'), 'B'), 'V fara JWT: conversatia in doi = ca un chat inexistent');
SELECT pg_temp.ok(pg_temp.vz(pg_temp.g('dx'), 'A') NOT LIKE 'true%', 'V fara JWT: niciodata true pe o conversatie in doi');
-- membrul A: adevarul in conversatia lui
SELECT pg_temp.cu('A');
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('dx'), 'A') || '/' || pg_temp.vz(pg_temp.g('dx'), 'B') || '/' || pg_temp.vz(pg_temp.g('dx'), 'N'),
  'true:false/true:false/false:false', 'V membrul: adevarul in conversatia lui (niciun admin in doi)');
-- plasa: un chat in doi nu are admin pe nicio cale normala; daca ar avea (fortat aici, in tranzactia anulata), fn_is_chat_admin tot nu-l arata
--   unui client nemembru
SELECT pg_temp.ca(NULL, 'postgres');
ALTER TABLE public.chat_members DISABLE TRIGGER tg_chat_direct_membri;
UPDATE public.chat_members SET member_role = 'admin' WHERE chat_id = pg_temp.g('dx')::bigint AND user_id = pg_temp.u('A');
ALTER TABLE public.chat_members ENABLE TRIGGER tg_chat_direct_membri;
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('dx'), 'A') || '/' || pg_temp.vz(pg_temp.g('nx'), 'A'), 'true:true/false:false', 'V plasa (admin fortat in doi): calea server il vede');
SELECT pg_temp.cu('N');
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('dx'), 'A'), pg_temp.vz(pg_temp.g('nx'), 'A'), 'V plasa (admin fortat in doi): nemembrul nu afla nici adminul');
SELECT pg_temp.cu('OW');
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('dx'), 'A'), pg_temp.vz(pg_temp.g('nx'), 'A'), 'V plasa (admin fortat in doi): nici owner-ul nemembru');
SELECT pg_temp.cu('B');
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('dx'), 'A'), 'true:true', 'V plasa (admin fortat in doi): membrul afla adevarul');
SELECT pg_temp.ca(NULL, 'postgres');
ALTER TABLE public.chat_members DISABLE TRIGGER tg_chat_direct_membri;
UPDATE public.chat_members SET member_role = 'member' WHERE chat_id = pg_temp.g('dx')::bigint AND user_id = pg_temp.u('A');
ALTER TABLE public.chat_members ENABLE TRIGGER tg_chat_direct_membri;
SELECT pg_temp.egal((SELECT string_agg(m.member_role, ',') FROM public.chat_members m WHERE m.chat_id = pg_temp.g('dx')::bigint), 'member,member', 'V plasa: rolurile refacute');
-- owner-ul ca MEMBRU al propriei conversatii in doi (cu C): deschide, citeste, scrie, afla membrii; ceilalti nu
SELECT pg_temp.cu('OW');
SELECT pg_temp.tine('do', pg_temp.v(format('SELECT public.fn_chat_direct_deschide(%L)::text', pg_temp.u('C'))));
SELECT pg_temp.tine('o1', pg_temp.scrie('do', 'mesaj de la owner in conversatia lui'));
SELECT pg_temp.egal(pg_temp.cate(format('public.internal_chats WHERE id = %s', pg_temp.g('do'))) || '/' || pg_temp.cate(format('public.chat_members WHERE chat_id = %s', pg_temp.g('do')))
  || '/' || pg_temp.cate(format('public.chat_messages WHERE chat_id = %s', pg_temp.g('do'))), '1/2/1', 'V owner membru: isi vede conversatia (chat / membri / mesaje)');
SELECT pg_temp.egal(pg_temp.vz(pg_temp.g('do'), 'OW') || '/' || pg_temp.vz(pg_temp.g('do'), 'C'), 'true:false/true:false', 'V owner membru: afla membrii propriei conversatii');
SELECT pg_temp.egal(pg_temp.v(format('SELECT nume FROM public.fn_chat_directe_mele() WHERE chat_id = %s', pg_temp.g('do'))), 'PROBA GAMA', 'V owner membru: conversatia apare in lista lui');
SELECT pg_temp.cu('C');
SELECT pg_temp.egal(pg_temp.cate(format('public.chat_messages WHERE chat_id = %s', pg_temp.g('do'))) || '/' || pg_temp.vz(pg_temp.g('do'), 'OW'), '1/true:false',
  'V celalalt membru (C) vede mesajul owner-ului si membrii');
SELECT pg_temp.cu('A');
SELECT pg_temp.egal(pg_temp.cate(format('public.internal_chats WHERE id = %s', pg_temp.g('do'))) || '/' || pg_temp.cate(format('public.chat_messages WHERE chat_id = %s', pg_temp.g('do')))
  || '/' || pg_temp.vz(pg_temp.g('do'), 'OW') || '/' || pg_temp.vz(pg_temp.g('do'), 'C'), '0/0/false:false/false:false', 'V un nemembru nu vede si nu afla conversatia owner-ului');

-- ================================================================ S: contul sters (CASCADE) ======================================================
SELECT pg_temp.ca(NULL, 'postgres');
DELETE FROM auth.users WHERE id = pg_temp.u('N');
SELECT pg_temp.egal((SELECT count(*)::text FROM public.chat_directe WHERE chat_id = pg_temp.g('dn')::bigint) || '/'
  || (SELECT count(*)::text FROM public.chat_members WHERE chat_id = pg_temp.g('dn')::bigint), '0/1', 'S cont sters: perechea dispare, ramane un membru');
SELECT pg_temp.cu('A');
SELECT pg_temp.egal(pg_temp.cate(format('public.internal_chats WHERE id = %s', pg_temp.g('dn'))), '1', 'S cont sters: A vede in continuare conversatia');
SELECT pg_temp.egal(pg_temp.scrie('dn', 'mai e cineva?'), 'EROARE PT409', 'S cont sters: A nu mai scrie (PT409)');

-- ================================================================ Z: controlul 0e (r3) ===========================================================
-- Interogarea EXACTA din scripts/control_0e.sql (poarta runner-ului dupa livrare; testul static o compara octet cu octet): nicio functie a
--   chat-ului executabila de clienti nu scrie GUC-uri (set_config), nu are proconfig de identitate, nu interpreteaza SQL. Defectul din r2
--   (set_config in fn_chat_direct_deschide) ar aparea aici.
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT string_agg(z.functie || ':' || z.motive, ' | ' ORDER BY z.functie COLLATE "C") FROM (
-- >>> CONTROL_0E
WITH f AS (
  SELECT p.oid, p.oid::regprocedure::text AS functie, p.prosecdef, md5(p.prosrc) AS md5_src,
         EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c ~* '^(role|session_authorization|request\.jwt[^=]*)=') AS cfg,
         CASE WHEN p.prosqlbody IS NULL THEN p.prosrc ELSE pg_get_function_sqlbody(p.oid) END
           || E'\n ; ' || pg_get_function_arguments(p.oid) AS def
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname IN ('public', 'graphql_public') AND p.prokind IN ('f', 'p', 'w')
     AND (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE'))
), t AS (
  SELECT f.*,
         lower(replace(regexp_replace(regexp_replace(regexp_replace(f.def, '/\*.*?\*/', ' ', 'g'), '/\*.*?\*/', ' ', 'g'), '--[^\n]*', ' ', 'g'), '"', ''))
           || ' ; ' || lower(replace(f.def, '"', '')) AS txt
    FROM f
), m AS (
  SELECT t.functie, t.prosecdef, array_remove(ARRAY[
           CASE WHEN t.def IS NULL THEN 'corp necitibil' END,
           CASE WHEN t.cfg THEN 'proconfig' END,
           CASE WHEN t.txt ~ 'set_config' THEN 'set_config' END,
           CASE WHEN t.txt ~ 'request(\s|/\*([^*]|\*+[^*/])*\*+/|--[^\n]*\n)*\.(\s|/\*([^*]|\*+[^*/])*\*+/|--[^\n]*\n)*jwt' THEN 'request.jwt' END,
           CASE WHEN t.txt ~ 'session(_|\s|/\*([^*]|\*+[^*/])*\*+/|--[^\n]*\n)+authorization' THEN 'session_authorization' END,
           CASE WHEN t.txt ~ '(^|;|>>|\m(begin|then|else|loop|atomic)\M)(\s|/\*([^*]|\*+[^*/])*\*+/|--[^\n]*\n)*(set|reset)\M(\s|/\*([^*]|\*+[^*/])*\*+/|--[^\n]*\n)*((session|local)\M(\s|/\*([^*]|\*+[^*/])*\*+/|--[^\n]*\n)*)?role\M' THEN 'set/reset role' END,
           CASE WHEN t.txt ~ '\mu&' THEN 'u&' END,
           CASE WHEN t.txt ~ '/\*([^*]|\*+[^*/])*/\*' THEN 'comentariu imbricat' END,
           CASE WHEN t.txt ~ '\m(query_to_xml|query_to_xmlschema|query_to_xml_and_xmlschema|cursor_to_xml|cursor_to_xmlschema|table_to_xml|table_to_xmlschema|table_to_xml_and_xmlschema|schema_to_xml|schema_to_xmlschema|schema_to_xml_and_xmlschema|database_to_xml|database_to_xmlschema|database_to_xml_and_xmlschema|ts_stat|ts_rewrite|crosstab|crosstab2|crosstab3|crosstab4|connectby|dblink|dblink_exec|dblink_open|dblink_send_query|xpath_table)\M' THEN 'interpretor SQL' END,
           CASE WHEN t.txt ~ '\mexecute\M' AND NOT EXISTS (
                  SELECT 1 FROM (VALUES ('public.fn_completare_aplica(bigint,boolean)', '47a7542895c0ce71cb0e44d2c26d0609')) AS w(semnatura, md5_prosrc)
                   WHERE t.prosecdef AND t.oid = to_regprocedure(w.semnatura) AND t.md5_src = w.md5_prosrc) THEN 'execute' END
         ], NULL) AS motive
    FROM t
)
SELECT m.functie, m.prosecdef, array_to_string(m.motive, ',') AS motive
  FROM m
 WHERE cardinality(m.motive) > 0
 ORDER BY 1
-- <<< CONTROL_0E
) z WHERE split_part(regexp_replace(z.functie, '^public[.]', ''), '(', 1) ~ '^(fn_chat_|fn_is_chat_|trg_chat_|fn_chatdoc_|fn_is_app_owner$)'), NULL,
  'Z controlul 0e: nicio functie a chat-ului executabila de clienti cu set_config / proconfig de identitate / SQL interpretat');
SELECT pg_temp.egal((SELECT string_agg(p.proname, ',' ORDER BY p.proname COLLATE "C") FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND left(p.proname, 8) = 'fn_chat_' AND strpos(p.prosrc, 'set_config') > 0), NULL,
  'Z nicio functie fn_chat_* (executabila sau nu) nu scrie GUC-uri: asteptarile sunt clauze ale functiei');

-- ================================================================ verdict =======================================================================
DO $verdict$
BEGIN
  RAISE NOTICE 'TEST 20270327a: verificari=% esec=%', current_setting('t.n'), current_setting('t.esec');
  IF current_setting('t.esec')::int <> 0 OR current_setting('t.n')::int < 150 THEN
    RAISE EXCEPTION 'TEST 20270327a: ESEC (% din % verificari)', current_setting('t.esec'), current_setting('t.n');
  END IF;
END $verdict$;
ROLLBACK;
