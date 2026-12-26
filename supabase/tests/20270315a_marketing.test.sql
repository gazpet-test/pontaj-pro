-- Proba migrarii 20270315a (Marketing: drepturi in baza + postari libere + clip): ca rolurile reale (authenticated cu JWT - sub in
--   request.jwt.claim.sub SI in claims -, anon, service_role, postgres), pe o baza cu 20270315a APLICATA: clona (PostgreSQL 17) sau proba
--   locala PGlite (supabase/tests/pglite/20270315a_marketing_local.mjs).
-- DOAR PE CLONA / LOCAL. O singura tranzactie terminata cu ROLLBACK: niciun rand nu ramane. Date SINTETICE: conturi noi (id-uri c315a000-*,
--   e-mailuri @example.invalid), santiere noi (TEST-MK-315A-*), postari si fisiere ale lor; filtrele citesc doar id-urile sintetice.
-- Fara meta-comenzi psql (acelasi fisier ruleaza si in proba locala). Rulare pe clona, ca postgres:
--   psql -X -v ON_ERROR_STOP=1 -c "SET clona.da = 'da'" -f supabase/tests/20270315a_marketing.test.sql
--   Rezultatul = linii NOTICE "OK  ..." / "NU  ..." si ultima "TEST 20270315a: verificari=<n> esec=<m>"; cu esec > 0 fisierul se opreste cu eroare.
-- Asteptarile sunt scrise de mana, din contract (brief-ul 26.12.2026 + docs/marketing/MARKETING_CLIPURI.md), nu din cod (L25). Conturile:
--   OW owner (fara intrare pe modul), FM fara Marketing (admin pe alt modul), VW viewer, ED editor, AE aprobator + editor,
--   AV aprobator + viewer, AD admin pe Marketing (nu e aprobator), anon (fara JWT).
--   A  anon: nimic (citire / scriere = 42501); D drepturile pe tabele exact cele declarate;
--   C  citirea: FM nu vede nimic; VW / AV / OW / ED vad;
--   E  ecranul de azi (TOATE scrierile din src/Marketing.jsx, cu payload-ul lor): ciorna, text, aprobare, programare, anulare programare,
--      inapoi in ciorna, reaprobare din eroare, anulare ciorna, santiere (upsert) - merg pentru cine are drept, cad pentru cine nu are;
--   P  provenienta: creat_de / aprobat_de / programat_de = auth.uid() (nu ce trimite clientul); campurile serverului = 42501;
--   S  continut schimbat dupa aprobare = aprobarea si programarea cad (client SI service_role);
--   L  postarea libera + fisierele (bucket marketing-media): incarcare / citire / fara modificare-stergere / atasare / aprobare;
--   B  postarea blocata (in publicare / la Facebook / publicata) + "nu a aparut pe pagina" (de_verificat -> eroare, doar aprobatorul);
--   R  predicatele pentru meta-publish (reverificarea aprobatorului la cron).
BEGIN ISOLATION LEVEL READ COMMITTED;
SELECT set_config('t.n', '0', true), set_config('t.esec', '0', true), set_config('storage.allow_delete_query', 'true', true);
DO $garda$
BEGIN
  IF current_setting('clona.da', true) IS DISTINCT FROM 'da' THEN
    RAISE EXCEPTION 'TEST 20270315a: doar pe clona / local (SET clona.da = da inainte); nimic schimbat';
  END IF;
  IF current_user IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION 'TEST 20270315a: ruleaza ca postgres'; END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION 'TEST 20270315a: cere PostgreSQL 17 (ca productia)'; END IF;
  IF to_regprocedure('public.fn_marketing_postari_reguli()') IS NULL THEN RAISE EXCEPTION 'TEST 20270315a: 20270315a nu e aplicata'; END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id::text LIKE 'c315a000-%') OR EXISTS (SELECT 1 FROM public.sites WHERE name LIKE 'TEST-MK-315A-%') THEN
    RAISE EXCEPTION 'TEST 20270315a: datele sintetice exista deja (alta rulare neterminata?)';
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
  IF p_v IS NULL OR p_v LIKE 'EROARE%' THEN RAISE EXCEPTION 'TEST 20270315a: pasul de pregatire % a esuat: %', p_k, coalesce(p_v, 'NULL'); END IF;
  PERFORM set_config('t.' || p_k, p_v, true); RETURN p_v;
END $f$;
-- contul n: c315a000-0000-4000-8000-00000000000n
CREATE FUNCTION pg_temp.u(p_n integer) RETURNS uuid LANGUAGE sql AS $f$ SELECT ('c315a000-0000-4000-8000-' || lpad(p_n::text, 12, '0'))::uuid $f$;
CREATE FUNCTION pg_temp.cu(p_n integer) RETURNS void LANGUAGE sql AS $f$ SELECT pg_temp.ca(pg_temp.u(p_n), 'authenticated') $f$;
-- calea unui fisier al postarii p (cheia t.<p>): "<id>/e315a000-0000-4000-8000-<n>.<ext>"
CREATE FUNCTION pg_temp.cale(p_post text, p_n integer, p_ext text) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.g(p_post) || '/e315a000-0000-4000-8000-' || lpad(p_n::text, 12, '0') || '.' || p_ext
$f$;
-- incarcarea unui fisier ca rolul curent (forma randului scris de serviciul Storage)
CREATE FUNCTION pg_temp.urca(p_cale text, p_mime text, p_size bigint) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.st(format('INSERT INTO storage.objects (bucket_id, name, owner_id, metadata) VALUES (%L, %L, %L, %L)', 'marketing-media', p_cale,
    coalesce(auth.uid()::text, ''), jsonb_build_object('size', p_size, 'mimetype', p_mime)))
$f$;
CREATE FUNCTION pg_temp.vede(p_cale text) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.v(format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = %L AND name = %L', 'marketing-media', p_cale))
$f$;
-- o scriere pe postarea p ca rolul curent: numarul de randuri sau 'EROARE <sqlstate>'
CREATE FUNCTION pg_temp.upd(p_post text, p_set text) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.nr(format('UPDATE public.marketing_postari SET %s WHERE id = %s', p_set, pg_temp.g(p_post)))
$f$;
-- o coloana a postarii p, citita ca postgres (adevarul din baza)
CREATE FUNCTION pg_temp.col(p_post text, p_col text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $f$
DECLARE r text; BEGIN EXECUTE format('SELECT %I::text FROM public.marketing_postari WHERE id = %s', p_col, pg_temp.g(p_post)) INTO r; RETURN r; END $f$;
GRANT EXECUTE ON FUNCTION pg_temp.ca(uuid, text), pg_temp.st(text), pg_temp.v(text), pg_temp.nr(text), pg_temp.ok(boolean, text),
  pg_temp.egal(text, text, text), pg_temp.g(text), pg_temp.tine(text, text), pg_temp.u(integer), pg_temp.cu(integer), pg_temp.cale(text, integer, text),
  pg_temp.urca(text, text, bigint), pg_temp.vede(text), pg_temp.upd(text, text), pg_temp.col(text, text) TO authenticated, anon, service_role;

-- --- conturi, santiere, aprobatori sintetici ------------------------------------------------------------------------------------------------
INSERT INTO auth.users (id, email) SELECT pg_temp.u(i), 'c315a-' || i || '@example.invalid' FROM generate_series(1, 7) i;
INSERT INTO public.profiles (id, email, name, role, is_owner)  -- rolul explicit: implicitul coloanei nu trece de profiles_role_chk pe baza reala
  SELECT pg_temp.u(i), 'c315a-' || i || '@example.invalid', 'TEST 315A ' || i, 'manager_santier', i = 1 FROM generate_series(1, 7) i
  ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name, is_owner = EXCLUDED.is_owner;
DELETE FROM public.user_module_access WHERE profile_id IN (SELECT pg_temp.u(i) FROM generate_series(1, 7) i);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES
  (pg_temp.u(2), 'logistica', 'admin'), (pg_temp.u(3), 'marketing', 'viewer'), (pg_temp.u(4), 'marketing', 'editor'),
  (pg_temp.u(5), 'marketing', 'editor'), (pg_temp.u(6), 'marketing', 'viewer'), (pg_temp.u(7), 'marketing', 'admin');
INSERT INTO public.marketing_aprobatori (profile_id) VALUES (pg_temp.u(5)), (pg_temp.u(6));
INSERT INTO public.sites (name) VALUES ('TEST-MK-315A-POSTABIL'), ('TEST-MK-315A-NEPOSTABIL'), ('TEST-MK-315A-FARA-RAND');
SELECT pg_temp.tine('sp', (SELECT id::text FROM public.sites WHERE name = 'TEST-MK-315A-POSTABIL')),
       pg_temp.tine('sn', (SELECT id::text FROM public.sites WHERE name = 'TEST-MK-315A-NEPOSTABIL')),
       pg_temp.tine('sf', (SELECT id::text FROM public.sites WHERE name = 'TEST-MK-315A-FARA-RAND'));
INSERT INTO public.marketing_santiere (site_id, postabil, descriere_publica) VALUES (pg_temp.g('sp')::int, true, 'retea test'), (pg_temp.g('sn')::int, false, NULL);

-- ================================================================ R: predicatele (meta-publish le cheama la cron) ==============================
SELECT pg_temp.egal((SELECT string_agg(i || '=' || coalesce(public.fn_marketing_nivel(pg_temp.u(i)), '-') || '/' || public.fn_marketing_poate_vedea(pg_temp.u(i))::text
  || '/' || public.fn_marketing_poate_edita(pg_temp.u(i))::text || '/' || public.fn_marketing_poate_aproba(pg_temp.u(i))::text, ' ' ORDER BY i) FROM generate_series(1, 7) i),
  '1=owner/true/true/true 2=-/false/false/false 3=viewer/true/false/false 4=editor/true/true/false 5=editor/true/true/true 6=viewer/true/false/false 7=admin/true/true/false',
  'R nivel / vede / editeaza / aproba pentru OW FM VW ED AE AV AD');
SELECT pg_temp.egal(public.fn_marketing_poate_aproba(NULL)::text || '/' || public.fn_marketing_poate_vedea(NULL)::text || '/' || public.fn_marketing_poate_edita(NULL)::text,
  'false/false/false', 'R fara cont = niciun drept');

-- ================================================================ D: drepturile pe tabele =========================================================
SELECT pg_temp.egal((SELECT string_agg(t || ':' || r || '=' || has_table_privilege(r, t, p)::text, ' ' ORDER BY t, r, p) FROM
  unnest(ARRAY['public.marketing_postari', 'public.marketing_santiere', 'public.marketing_aprobatori']) t, unnest(ARRAY['anon', 'authenticated']) r,
  unnest(ARRAY['DELETE', 'TRUNCATE']) p WHERE has_table_privilege(r, t, p)), NULL, 'D nimeni din anon / authenticated nu are DELETE / TRUNCATE');
SELECT pg_temp.egal((SELECT string_agg(p, ',' ORDER BY p) FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'REFERENCES', 'TRIGGER']) p
  WHERE has_table_privilege('anon', 'public.marketing_postari', p) OR has_table_privilege('anon', 'public.marketing_santiere', p)
     OR has_table_privilege('anon', 'public.marketing_aprobatori', p) OR has_sequence_privilege('anon', 'public.marketing_postari_id_seq', 'USAGE')), NULL, 'D anon: niciun drept');
SELECT pg_temp.egal(has_table_privilege('authenticated', 'public.marketing_aprobatori', 'INSERT')::text || has_table_privilege('authenticated', 'public.marketing_aprobatori', 'UPDATE')::text,
  'falsefalse', 'D aprobatorii: clientii doar citesc');

-- ================================================================ A: anon =========================================================================
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.st('SELECT 1 FROM public.marketing_postari LIMIT 1'), '42501', 'A anon nu citeste postarile');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.marketing_postari (site_id, status) VALUES (%s, %L)', pg_temp.g('sp'), 'aprobata')), '42501',
  'A anon nu scrie o postare aprobata');
SELECT pg_temp.egal(pg_temp.st('SELECT 1 FROM public.marketing_santiere LIMIT 1'), '42501', 'A anon nu citeste santierele');
SELECT pg_temp.ca(NULL, 'postgres');

-- ================================================================ E/P: fluxul ecranului de azi (santier) =========================================
-- (E1) creare ciorna: payload-ul din Marketing.jsx (site_id, raport_ids, poze, text_postare, creat_de, etapa) + incercari de "camp al serverului"
SELECT pg_temp.cu(2);
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.marketing_postari (site_id, raport_ids, poze, text_postare, creat_de, etapa) VALUES (%s, %L, %L, %L, %L, %L)',
  pg_temp.g('sp'), '{}', '{a/b.jpg}', '', pg_temp.u(2), 'executie')), '42501', 'E1 FM (fara Marketing) nu creeaza ciorne');
SELECT pg_temp.cu(3);
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.marketing_postari (site_id, raport_ids, poze, text_postare, creat_de, etapa) VALUES (%s, %L, %L, %L, %L, %L)',
  pg_temp.g('sp'), '{}', '{a/b.jpg}', '', pg_temp.u(3), 'executie')), '42501', 'E1 VW (viewer) nu creeaza ciorne');
SELECT pg_temp.cu(4);
SELECT pg_temp.tine('p1', pg_temp.v(format('INSERT INTO public.marketing_postari (site_id, raport_ids, poze, text_postare, creat_de, etapa) VALUES (%s, %L, %L, %L, %L, %L) RETURNING id::text',
  pg_temp.g('sp'), '{1,2}', '{2026/x1.jpg,2026/x2.jpg}', '', pg_temp.u(1), 'executie')));
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.marketing_postari (site_id, poze, text_postare, status) VALUES (%s, %L, %L, %L)',
  pg_temp.g('sp'), '{2026/x1.jpg}', 'text', 'aprobata')), '42501', 'P ED nu creeaza direct o postare aprobata');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.marketing_postari (site_id, poze) VALUES (%s, %L)', pg_temp.g('sn'), '{2026/x1.jpg}')), 'PT400',
  'E1 santier nepostabil = refuz');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.marketing_postari (site_id, poze) VALUES (%s, %L)', pg_temp.g('sf'), '{2026/x1.jpg}')), 'PT400',
  'E1 santier fara rand in marketing_santiere = refuz');
SELECT pg_temp.tine('p2', pg_temp.v(format('INSERT INTO public.marketing_postari (site_id, poze, text_postare, aprobat_de, programat_la, fb_post_id, publicat_la, ai_generat) '
  || 'VALUES (%s, %L, %L, %L, now(), %L, now(), true) RETURNING id::text', pg_temp.g('sp'), '{2026/x3.jpg}', 'alt text', pg_temp.u(5), 'fb_fals')));
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.col('p1', 'creat_de'), pg_temp.u(4)::text, 'P creat_de = cine a creat (nu ce a trimis clientul)');
SELECT pg_temp.egal(pg_temp.col('p1', 'status') || '/' || pg_temp.col('p1', 'tip'), 'ciorna/santier', 'E1 ciorna de santier, ca azi');
SELECT pg_temp.egal(concat_ws('/', pg_temp.col('p2', 'aprobat_de'), pg_temp.col('p2', 'programat_la'), pg_temp.col('p2', 'fb_post_id'), pg_temp.col('p2', 'publicat_la'),
  pg_temp.col('p2', 'ai_generat')), 'false', 'P la creare campurile serverului sunt golite (aprobare, programare, Facebook, AI)');

-- (C) citirea
SELECT pg_temp.cu(2);
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.marketing_postari WHERE id IN (%s, %s)', pg_temp.g('p1'), pg_temp.g('p2'))), '0', 'C FM nu vede postarile');
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.marketing_santiere WHERE site_id = %s', pg_temp.g('sp'))), '0', 'C FM nu vede santierele');
SELECT pg_temp.egal(pg_temp.v('SELECT count(*)::text FROM public.marketing_aprobatori'), '0', 'C FM nu vede aprobatorii');
SELECT pg_temp.egal(pg_temp.upd('p1', 'text_postare = ''fm'''), '0', 'C FM nu modifica (0 randuri)');
SELECT pg_temp.cu(3);
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.marketing_postari WHERE id IN (%s, %s)', pg_temp.g('p1'), pg_temp.g('p2'))), '2', 'C VW vede postarile');
SELECT pg_temp.egal(pg_temp.upd('p1', 'text_postare = ''vw'''), '0', 'C VW nu modifica (0 randuri)');
SELECT pg_temp.cu(6);
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.marketing_postari WHERE id = %s', pg_temp.g('p1'))), '1', 'C AV vede');
SELECT pg_temp.cu(1);
SELECT pg_temp.egal(pg_temp.v(format('SELECT count(*)::text FROM public.marketing_postari WHERE id = %s', pg_temp.g('p1'))), '1', 'C OW vede (fara intrare pe modul)');
SELECT pg_temp.egal(pg_temp.v('SELECT count(*)::text FROM public.marketing_aprobatori WHERE profile_id::text LIKE ''c315a000-%'''), '2', 'C OW vede aprobatorii');

-- (E2) salvare text (payload: text_postare + updated_at)
SELECT pg_temp.cu(4);
SELECT pg_temp.egal(pg_temp.upd('p1', 'text_postare = ''Text de santier'', updated_at = now()'), '1', 'E2 ED salveaza textul');
SELECT pg_temp.egal(pg_temp.upd('p1', 'creat_de = ' || quote_literal(pg_temp.u(5))), 'EROARE 42501', 'P ED nu schimba autorul');
SELECT pg_temp.egal(pg_temp.upd('p1', 'fb_post_id = ''x'''), 'EROARE 42501', 'P ED nu scrie fb_post_id');
SELECT pg_temp.egal(pg_temp.upd('p1', 'publicat_la = now()'), 'EROARE 42501', 'P ED nu scrie publicat_la');
SELECT pg_temp.egal(pg_temp.upd('p1', 'fb_reach = 5'), 'EROARE 42501', 'P ED nu scrie statisticile');
SELECT pg_temp.egal(pg_temp.upd('p1', 'eroare = ''x'''), 'EROARE 42501', 'P ED nu scrie un mesaj de eroare');
SELECT pg_temp.egal(pg_temp.upd('p1', 'tip = ''libera'', site_id = NULL, titlu = ''t'''), 'EROARE 42501', 'P ED nu schimba tipul');
SELECT pg_temp.egal(pg_temp.upd('p1', 'publicare_incercare = gen_random_uuid()'), 'EROARE 42501', 'P ED nu scrie incercarea de publicare');
SELECT pg_temp.egal(pg_temp.upd('p1', 'status = ''publicata'''), 'EROARE 42501', 'P ED nu marcheaza publicata');
SELECT pg_temp.egal(pg_temp.upd('p1', 'status = ''in_publicare'', publicare_incercare = gen_random_uuid(), publicare_inceput_la = now()'), 'EROARE 42501', 'P ED nu porneste publicarea');
SELECT pg_temp.egal(pg_temp.upd('p1', 'site_id = ' || pg_temp.g('sn')), 'EROARE PT400', 'P ED nu muta postarea pe un santier nepostabil');
SELECT pg_temp.egal(pg_temp.st(format('DELETE FROM public.marketing_postari WHERE id = %s', pg_temp.g('p1'))), '42501', 'P ED nu sterge postari (nici azi nu e in ecran)');

-- (E3) aprobare (payload: status aprobata, aprobat_de, aprobat_la)
SELECT pg_temp.egal(pg_temp.upd('p1', format('status = %L, aprobat_de = %L, aprobat_la = now(), updated_at = now()', 'aprobata', pg_temp.u(4))), 'EROARE 42501',
  'E3 ED (nu e aprobator) nu aproba');
SELECT pg_temp.cu(6);
SELECT pg_temp.egal(pg_temp.upd('p1', format('status = %L, aprobat_de = %L, aprobat_la = now()', 'aprobata', pg_temp.u(6))), '0', 'E3 AV (aprobator viewer) nu aproba (0 randuri)');
SELECT pg_temp.cu(7);
SELECT pg_temp.egal(pg_temp.upd('p1', format('status = %L, aprobat_de = %L, aprobat_la = now()', 'aprobata', pg_temp.u(7))), 'EROARE 42501', 'E3 AD (admin, nu aprobator) nu aproba');
SELECT pg_temp.cu(5);
SELECT pg_temp.egal(pg_temp.upd('p2', format('status = %L, aprobat_de = %L, aprobat_la = %L', 'aprobata', pg_temp.u(1), '2020-01-01')), '1', 'E3 AE aproba');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.col('p2', 'aprobat_de'), pg_temp.u(5)::text, 'P aprobat_de = cine a aprobat (nu ce a trimis clientul)');
SELECT pg_temp.ok(pg_temp.col('p2', 'aprobat_la')::timestamptz > now() - interval '1 minute', 'P aprobat_la = acum (nu ce a trimis clientul)');
SELECT pg_temp.cu(5);
SELECT pg_temp.egal(pg_temp.upd('p2', format('aprobat_de = %L', pg_temp.u(1))), 'EROARE 42501', 'P aprobatorul nu se rescrie pe o postare aprobata');
-- text gol nu se aproba
SELECT pg_temp.egal(pg_temp.upd('p1', 'text_postare = ''   '''), '1', 'E2 ED/AE goleste textul');
SELECT pg_temp.egal(pg_temp.upd('p1', 'status = ''aprobata'''), 'EROARE PT400', 'E3 text gol = nu se aproba');
SELECT pg_temp.egal(pg_temp.upd('p1', 'text_postare = ''Text de santier'''), '1', 'E2 textul pus la loc');

-- (E4) programare (payload: programat_la, programat_de)
SELECT pg_temp.cu(4);
SELECT pg_temp.egal(pg_temp.upd('p2', format('programat_la = now() + interval %L, programat_de = %L', '1 day', pg_temp.u(4))), 'EROARE 42501', 'E4 ED nu programeaza');
SELECT pg_temp.cu(5);
SELECT pg_temp.egal(pg_temp.upd('p2', format('programat_la = now() + interval %L, programat_de = %L, updated_at = now()', '1 day', pg_temp.u(1))), '1', 'E4 AE programeaza');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.col('p2', 'programat_de'), pg_temp.u(5)::text, 'P programat_de = cine a programat');
-- (E5) anularea programarii (payload: programat_la null) - orice editor, ca in ecran
SELECT pg_temp.cu(4);
SELECT pg_temp.egal(pg_temp.upd('p2', 'programat_la = NULL'), '1', 'E5 ED anuleaza programarea');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(coalesce(pg_temp.col('p2', 'programat_la'), '-') || '/' || coalesce(pg_temp.col('p2', 'programat_de'), '-') || '/' || pg_temp.col('p2', 'status'),
  '-/-/aprobata', 'E5 programarea scoasa, aprobarea ramane');
-- (S) continut schimbat dupa aprobare: aprobarea si programarea cad
SELECT pg_temp.cu(5);
SELECT pg_temp.egal(pg_temp.upd('p2', format('programat_la = now() + interval %L', '2 days')), '1', 'S programata din nou');
SELECT pg_temp.cu(4);
SELECT pg_temp.egal(pg_temp.upd('p2', 'text_postare = ''text schimbat dupa aprobare'''), '1', 'S ED schimba textul unei postari aprobate');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(concat_ws('/', pg_temp.col('p2', 'status'), coalesce(pg_temp.col('p2', 'aprobat_de'), '-'), coalesce(pg_temp.col('p2', 'programat_la'), '-')),
  'ciorna/-/-', 'S textul schimbat = inapoi in ciorna, fara aprobare si fara programare');
SELECT pg_temp.cu(5);
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''aprobata'''), '1', 'S reaprobata');
SELECT pg_temp.egal(pg_temp.upd('p2', format('programat_la = now() + interval %L', '2 days')), '1', 'S reprogramata');
SELECT pg_temp.egal(pg_temp.upd('p2', 'poze = ''{2026/x9.jpg}'''), '1', 'S AE schimba pozele unei postari aprobate');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.col('p2', 'status') || '/' || coalesce(pg_temp.col('p2', 'programat_la'), '-'), 'ciorna/-', 'S pozele schimbate = aprobarea si programarea cad');
SELECT pg_temp.cu(5);
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''aprobata'''), '1', 'S reaprobata (2)');
SELECT pg_temp.egal(pg_temp.upd('p2', 'text_postare = ''alt text si aprobata'', status = ''aprobata'''), '1', 'S continut + aprobare in aceeasi scriere');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.col('p2', 'status'), 'ciorna', 'S continut + aprobare in aceeasi scriere = ciorna (aprobarea se da separat)');
SELECT pg_temp.cu(5);
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''aprobata'''), '1', 'S reaprobata (3)');
SELECT pg_temp.egal(pg_temp.upd('p2', format('programat_la = now() + interval %L', '2 days')), '1', 'S reprogramata (3)');
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.upd('p2', 'text_postare = ''scris de server'''), '1', 'S service_role schimba textul unei postari aprobate');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.col('p2', 'status') || '/' || coalesce(pg_temp.col('p2', 'aprobat_de'), '-') || '/' || coalesce(pg_temp.col('p2', 'programat_la'), '-'),
  'ciorna/-/-', 'S si pe calea serverului aprobarea si programarea cad');
-- r1 Jakarinos P1-3: serverul nu schimba continutul si nu porneste publicarea in aceeasi scriere (aprobarea veche nu acopera textul nou)
SELECT pg_temp.cu(5);
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''aprobata'''), '1', 'S reaprobata (4)');
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.upd('p2', 'text_postare = ''alt text'', status = ''in_publicare'', publicare_incercare = ''e315a000-0000-4000-8000-0000000000ab'', publicare_inceput_la = now()'),
  'EROARE PT409', 'S serverul: continut + pornirea publicarii in aceeasi scriere = refuz');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.col('p2', 'status') || '/' || pg_temp.col('p2', 'text_postare'), 'aprobata/scris de server', 'S refuzul n-a schimbat nimic');
SELECT pg_temp.cu(4);
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''ciorna'''), '1', 'S inapoi in ciorna (4)');
-- (E6) inapoi in ciorna (payload: status ciorna, programat_la null)
SELECT pg_temp.cu(5);
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''aprobata'''), '1', 'E6 reaprobata');
SELECT pg_temp.egal(pg_temp.upd('p2', format('programat_la = now() + interval %L', '2 days')), '1', 'E6 programata');
SELECT pg_temp.cu(4);
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''ciorna'', programat_la = NULL'), '1', 'E6 ED o trimite inapoi in ciorna');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.col('p2', 'status') || '/' || coalesce(pg_temp.col('p2', 'aprobat_de'), '-'), 'ciorna/-', 'E6 ciorna fara aprobare');
-- (E7) reaprobare din eroare (payload: status aprobata, eroare null) + (E8) anulare ciorna
UPDATE public.marketing_postari SET status = 'eroare', eroare = 'Graph 400', aprobat_de = pg_temp.u(6) WHERE id = pg_temp.g('p2')::bigint;
SELECT pg_temp.cu(4);
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''aprobata'', eroare = NULL'), 'EROARE 42501', 'E7 ED nu reaproba din eroare');
SELECT pg_temp.cu(5);
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''aprobata'', eroare = NULL'), '1', 'E7 AE reaproba din eroare');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.col('p2', 'aprobat_de') || '/' || coalesce(pg_temp.col('p2', 'eroare'), '-'), pg_temp.u(5)::text || '/-', 'E7 aprobatorul = cine a reaprobat (nu cel vechi)');
SELECT pg_temp.cu(4);
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''anulata'''), 'EROARE 42501', 'E8 o postare aprobata nu se anuleaza direct (intai ciorna)');
SELECT pg_temp.egal(pg_temp.upd('p1', 'status = ''anulata'''), '1', 'E8 ED anuleaza o ciorna');
SELECT pg_temp.egal(pg_temp.upd('p1', 'text_postare = ''dupa anulare'''), 'EROARE PT409', 'E8 ciorna anulata nu se mai modifica');
SELECT pg_temp.egal(pg_temp.upd('p1', 'status = ''ciorna'''), 'EROARE PT409', 'E8 ciorna anulata nu se reactiveaza');

-- ================================================================ B: postarea blocata (publicare) ================================================
-- serverul (meta-publish) porneste publicarea: in_publicare cu id de incercare
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''in_publicare'''), 'EROARE 23514', 'B in_publicare fara id de incercare = refuz (CHECK)');
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''in_publicare'', publicare_incercare = ''e315a000-0000-4000-8000-0000000000aa'', publicare_inceput_la = now()'), '1',
  'B serverul porneste publicarea');
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''inventata'''), 'EROARE 23514', 'B stare in afara listei = refuz');
SELECT pg_temp.egal(pg_temp.upd('p2', 'text_postare = ''server in publicare'''), 'EROARE PT409', 'B in publicare: nici serverul nu schimba textul');
SELECT pg_temp.cu(5);
SELECT pg_temp.egal(pg_temp.upd('p2', 'text_postare = ''in timpul publicarii'''), 'EROARE PT409', 'B in publicare: textul nu se schimba');
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''ciorna'''), 'EROARE PT409', 'B in publicare: nu se intoarce in ciorna');
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''eroare'''), 'EROARE PT409', 'B in publicare: nu se trece in eroare din client');
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''de_verificat'', eroare = ''raspuns necunoscut'''), '1', 'B serverul: raspuns necunoscut = de verificat');
SELECT pg_temp.cu(4);
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''eroare'''), 'EROARE 42501', 'B ED nu confirma "nu a aparut"');
SELECT pg_temp.cu(5);
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''eroare'', text_postare = ''x'''), 'EROARE PT409', 'B confirmarea nu schimba si altceva');
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''aprobata'''), 'EROARE PT409', 'B de verificat: nu se reaproba direct');
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''eroare'''), '1', 'B AE confirma: nu a aparut pe pagina');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.col('p2', 'status') || '/' || pg_temp.col('p2', 'eroare'), 'eroare/Verificat de om: postarea nu a aparut pe pagina.', 'B mesajul pus de server');
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.upd('p2', 'status = ''publicata'', fb_post_id = ''315000_1'', publicat_la = now()'), '1', 'B serverul marcheaza publicata');
-- r1 Jakarinos P1-2 / L16: aceeasi postare / acelasi clip Facebook nu se leaga de doua randuri
SELECT pg_temp.egal(pg_temp.upd('p1', 'fb_post_id = ''315000_1'''), 'EROARE 23505', 'B acelasi id Facebook pe alt rand = refuz (unic)');
SELECT pg_temp.egal(pg_temp.upd('p2', 'fb_video_id = ''v_unic'''), '1', 'B id de clip pe un rand');
SELECT pg_temp.egal(pg_temp.upd('p1', 'fb_video_id = ''v_unic'''), 'EROARE 23505', 'B acelasi clip pe alt rand = refuz (unic)');
SELECT pg_temp.cu(1);
SELECT pg_temp.egal(pg_temp.upd('p2', 'text_postare = ''dupa publicare'''), 'EROARE PT409', 'B publicata: nici owner-ul nu schimba textul');
SELECT pg_temp.egal(pg_temp.upd('p2', 'fb_post_id = NULL'), 'EROARE PT409', 'B publicata: legatura cu Facebook nu se sterge din client');

-- ================================================================ L: postarea libera + fisierele ===================================================
SELECT pg_temp.cu(4);
SELECT pg_temp.egal(pg_temp.st('INSERT INTO public.marketing_postari (tip, text_postare) VALUES (''libera'', ''fara titlu'')'), '23514', 'L libera fara titlu = refuz');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.marketing_postari (tip, titlu, site_id) VALUES (%L, %L, %s)', 'libera', 'Craciun', pg_temp.g('sp'))), '23514',
  'L libera cu santier = refuz');
SELECT pg_temp.egal(pg_temp.st('INSERT INTO public.marketing_postari (tip, titlu, raport_ids) VALUES (''libera'', ''Craciun'', ''{1}'')'), '23514', 'L libera cu rapoarte = refuz');
SELECT pg_temp.egal(pg_temp.st('INSERT INTO public.marketing_postari (titlu) VALUES (''fara santier, tip implicit'')'), 'PT400', 'L tip santier fara santier = refuz');
SELECT pg_temp.tine('l1', pg_temp.v('INSERT INTO public.marketing_postari (tip, titlu, text_postare) VALUES (''libera'', ''Felicitare Craciun'', ''Sarbatori fericite!'') RETURNING id::text'));
SELECT pg_temp.tine('l2', pg_temp.v('INSERT INTO public.marketing_postari (tip, titlu, text_postare) VALUES (''libera'', ''Clip echipa'', ''Echipa noastra'') RETURNING id::text'));
SELECT pg_temp.cu(3);
SELECT pg_temp.egal(pg_temp.st('INSERT INTO public.marketing_postari (tip, titlu) VALUES (''libera'', ''viewer'')'), '42501', 'L VW nu creeaza postari libere');
-- incarcarea
SELECT pg_temp.egal(pg_temp.urca(pg_temp.cale('l1', 1, 'jpg'), 'image/jpeg', 1000), '42501', 'L VW nu incarca fisiere');
SELECT pg_temp.cu(2);
SELECT pg_temp.egal(pg_temp.urca(pg_temp.cale('l1', 1, 'jpg'), 'image/jpeg', 1000), '42501', 'L FM nu incarca fisiere (nici prin politica larga a altui modul)');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.cale('l1', 1, 'jpg'), 'image/jpeg', 1000), '42501', 'L anon nu incarca fisiere');
SELECT pg_temp.cu(4);
SELECT pg_temp.egal(pg_temp.urca(pg_temp.cale('l1', 1, 'jpg'), 'image/jpeg', 2000000), '00000', 'L ED incarca o poza jpg');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.cale('l1', 2, 'png'), 'image/png', 3000000), '00000', 'L ED incarca o poza png');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.cale('l2', 3, 'mp4'), 'video/mp4', 150000000), '00000', 'L ED incarca un clip mp4');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.cale('l1', 4, 'mov'), 'video/quicktime', 1000), '42501', 'L .mov = refuz');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.cale('l1', 5, 'gif'), 'image/gif', 1000), '42501', 'L .gif = refuz');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.g('l1') || '/poza.jpg', 'image/jpeg', 1000), '42501', 'L calea fara uuid = refuz');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.cale('p2', 6, 'jpg'), 'image/jpeg', 1000), '42501', 'L in dosarul unei postari de santier = refuz');
SELECT pg_temp.egal(pg_temp.urca('999999999/e315a000-0000-4000-8000-000000000007.jpg', 'image/jpeg', 1000), '42501', 'L in dosarul unei postari inexistente = refuz');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.cale('l1', 8, 'jpg'), 'image/png', 1000), '00000', 'L poza .jpg declarata png (se urca; atasarea o refuza)');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.cale('l1', 9, 'jpg'), 'image/jpeg', 20000000), '00000', 'L poza de 20 MB (se urca; atasarea o refuza)');
-- citirea fisierelor
SELECT pg_temp.cu(3);
SELECT pg_temp.egal(pg_temp.vede(pg_temp.cale('l1', 1, 'jpg')), '1', 'L VW vede poza');
SELECT pg_temp.cu(2);
SELECT pg_temp.egal(pg_temp.vede(pg_temp.cale('l1', 1, 'jpg')), '0', 'L FM nu vede poza (nici prin politica larga)');
SELECT pg_temp.ca(NULL, 'anon');
SELECT pg_temp.egal(pg_temp.vede(pg_temp.cale('l1', 1, 'jpg')), '0', 'L anon nu vede poza');
-- fara modificare / mutare / stergere din client (nici autorul)
SELECT pg_temp.cu(4);
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE storage.objects SET metadata = %L WHERE bucket_id = %L AND name = %L', '{"size":1,"mimetype":"image/jpeg"}', 'marketing-media', pg_temp.cale('l1', 1, 'jpg'))),
  '0', 'L ED nu modifica fisierul (0 randuri)');
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE storage.objects SET name = %L WHERE bucket_id = %L AND name = %L', pg_temp.cale('l1', 20, 'jpg'), 'marketing-media', pg_temp.cale('l1', 1, 'jpg'))),
  '0', 'L ED nu muta fisierul (0 randuri)');
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM storage.objects WHERE bucket_id = %L', 'marketing-media')), '0', 'L ED nu sterge fisiere (0 randuri)');
SELECT pg_temp.cu(1);
SELECT pg_temp.egal(pg_temp.nr(format('DELETE FROM storage.objects WHERE bucket_id = %L', 'marketing-media')), '0', 'L nici owner-ul nu sterge din client');
-- atasarea
SELECT pg_temp.cu(4);
SELECT pg_temp.egal(pg_temp.upd('l1', format('poze = ARRAY[%L]', pg_temp.cale('l1', 30, 'jpg'))), 'EROARE PT400', 'L fisier inexistent = nu se ataseaza');
SELECT pg_temp.egal(pg_temp.upd('l1', format('poze = ARRAY[%L]', pg_temp.cale('l1', 8, 'jpg'))), 'EROARE PT400', 'L tip din metadate diferit de extensie = refuz');
SELECT pg_temp.egal(pg_temp.upd('l1', format('poze = ARRAY[%L]', pg_temp.cale('l1', 9, 'jpg'))), 'EROARE PT400', 'L poza peste 15 MB = refuz');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.cale('l1', 10, 'mp4'), 'video/mp4', 5000000), '00000', 'L ED incarca si un clip in dosarul postarii cu poze');
SELECT pg_temp.egal(pg_temp.upd('l1', format('poze = ARRAY[%L], clip = %L', pg_temp.cale('l1', 1, 'jpg'), pg_temp.cale('l1', 10, 'mp4'))), 'EROARE PT400', 'L clip SI poze pe aceeasi postare = refuz');
SELECT pg_temp.egal(pg_temp.upd('l1', format('poze = ARRAY[%L], clip = %L', pg_temp.cale('l1', 1, 'jpg'), pg_temp.cale('l2', 3, 'mp4'))), 'EROARE PT400', 'L clipul altei postari = refuz');
SELECT pg_temp.egal(pg_temp.upd('l1', format('poze = ARRAY[%L, %L]', pg_temp.cale('l1', 1, 'jpg'), pg_temp.cale('l1', 1, 'jpg'))), 'EROARE PT400', 'L aceeasi poza de doua ori = refuz');
SELECT pg_temp.egal(pg_temp.upd('l1', format('poze = ARRAY[%L]', pg_temp.cale('l2', 3, 'mp4'))), 'EROARE PT400', 'L fisierul altei postari = refuz');
SELECT pg_temp.egal(pg_temp.upd('l1', 'poze = ''{2026/x1.jpg}'''), 'EROARE PT400', 'L poza din rapoartele zilnice pe postarea libera = refuz');
SELECT pg_temp.egal(pg_temp.upd('l1', format('poze = ARRAY[%L, %L]', pg_temp.cale('l1', 1, 'jpg'), pg_temp.cale('l1', 2, 'png'))), '1', 'L ED ataseaza 2 poze');
SELECT pg_temp.egal(pg_temp.upd('l2', format('clip = %L', pg_temp.cale('l2', 3, 'mp4'))), '1', 'L ED ataseaza clipul');
SELECT pg_temp.egal(pg_temp.upd('l2', 'clip_durata_sec = 0'), 'EROARE 23514', 'L durata 0 = refuz');
SELECT pg_temp.egal(pg_temp.upd('l2', 'clip_durata_sec = 45'), '1', 'L durata clipului');
SELECT pg_temp.cu(5);
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.marketing_postari (tip, titlu, text_postare) VALUES (%L, %L, %L)', 'libera', 'goala', 'text')), '00000', 'L AE creeaza o libera');
SELECT pg_temp.tine('l3', pg_temp.v('SELECT max(id)::text FROM public.marketing_postari WHERE titlu = ''goala'''));
SELECT pg_temp.egal(pg_temp.upd('l3', 'status = ''aprobata'''), 'EROARE PT400', 'L libera fara poze si fara clip nu se aproba');
SELECT pg_temp.egal(pg_temp.upd('l1', 'status = ''aprobata'''), '1', 'L AE aproba postarea libera cu poze (fara santier postabil)');
SELECT pg_temp.egal(pg_temp.upd('l2', 'status = ''aprobata'''), '1', 'L AE aproba postarea cu clip');
-- dupa aprobare: nici incarcare noua in dosar, nici inlocuire
SELECT pg_temp.cu(4);
SELECT pg_temp.egal(pg_temp.urca(pg_temp.cale('l2', 40, 'mp4'), 'video/mp4', 1000), '42501', 'L dupa aprobare nu se mai incarca in dosarul postarii');
SELECT pg_temp.egal(pg_temp.urca(pg_temp.cale('l2', 3, 'mp4'), 'video/mp4', 1000), '42501', 'L fisierul aprobat nu se suprascrie');
SELECT pg_temp.egal(pg_temp.upd('l2', format('clip = %L', pg_temp.cale('l1', 2, 'png'))), 'EROARE PT400', 'L clipul nu se inlocuieste cu alt fisier');
SELECT pg_temp.egal(pg_temp.upd('l1', format('poze = ARRAY[%L]', pg_temp.cale('l1', 1, 'jpg'))), '1', 'L ED scoate o poza dupa aprobare');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal(pg_temp.col('l1', 'status') || '/' || coalesce(pg_temp.col('l1', 'aprobat_de'), '-'), 'ciorna/-', 'L lista de fisiere schimbata = aprobarea cade');
SELECT pg_temp.egal(pg_temp.col('l2', 'status') || '/' || pg_temp.col('l2', 'aprobat_de'), 'aprobata/' || pg_temp.u(5)::text, 'L postarea cu clip ramane aprobata');
-- serverul nu poate atasa un fisier lipsa nici el
SELECT pg_temp.ca(NULL, 'service_role');
SELECT pg_temp.egal(pg_temp.upd('l1', format('poze = ARRAY[%L]', pg_temp.cale('l1', 31, 'jpg'))), 'EROARE PT400', 'L nici serverul nu ataseaza un fisier lipsa');
SELECT pg_temp.egal(pg_temp.v(format('SELECT public.fn_marketing_media_lipsa(%s, %L, NULL)', pg_temp.g('l1'), ARRAY[pg_temp.cale('l1', 1, 'jpg')]::text)), NULL,
  'R fn_marketing_media_lipsa: fisierul atasat e in regula (meta-publish o cheama inainte de publicare)');
SELECT pg_temp.ca(NULL, 'postgres');

-- ================================================================ E9: santierele (upsert-ul ecranului) =============================================
SELECT pg_temp.cu(4);
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.marketing_santiere (site_id, postabil, descriere_publica, updated_at, updated_by) VALUES (%s, true, %L, now(), %L) '
  || 'ON CONFLICT (site_id) DO UPDATE SET postabil = EXCLUDED.postabil, descriere_publica = EXCLUDED.descriere_publica, updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by',
  pg_temp.g('sp'), 'descriere noua', pg_temp.u(1))), '00000', 'E9 ED salveaza descrierea unui santier postabil (upsert, postabil neschimbat)');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.marketing_santiere (site_id, postabil) VALUES (%s, false) ON CONFLICT (site_id) DO UPDATE SET postabil = EXCLUDED.postabil',
  pg_temp.g('sp'))), '42501', 'E9 ED nu scoate bifa postabil');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.marketing_santiere (site_id, postabil) VALUES (%s, true)', pg_temp.g('sf'))), '42501', 'E9 ED nu bifeaza un santier nou ca postabil');
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.marketing_santiere (site_id, postabil, descriere_publica) VALUES (%s, false, %L)', pg_temp.g('sf'), 'nebifat')), '00000',
  'E9 ED adauga descrierea unui santier nebifat');
SELECT pg_temp.egal(pg_temp.st(format('DELETE FROM public.marketing_santiere WHERE site_id = %s', pg_temp.g('sf'))), '42501', 'E9 ED nu sterge santiere');
SELECT pg_temp.cu(3);
SELECT pg_temp.egal(pg_temp.nr(format('UPDATE public.marketing_santiere SET descriere_publica = %L WHERE site_id = %s', 'vw', pg_temp.g('sp'))), '0', 'E9 VW nu modifica santiere');
SELECT pg_temp.cu(2);
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.marketing_santiere (site_id, postabil) VALUES (%s, true) ON CONFLICT (site_id) DO UPDATE SET postabil = true',
  pg_temp.g('sn'))), '42501', 'E9 FM nu bifeaza santiere');
SELECT pg_temp.cu(1);
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.marketing_santiere (site_id, postabil) VALUES (%s, true) ON CONFLICT (site_id) DO UPDATE SET postabil = EXCLUDED.postabil',
  pg_temp.g('sn'))), '00000', 'E9 OW bifeaza santierul postabil');
SELECT pg_temp.ca(NULL, 'postgres');
SELECT pg_temp.egal((SELECT postabil::text || '/' || updated_by::text FROM public.marketing_santiere WHERE site_id = pg_temp.g('sn')::int), 'true/' || pg_temp.u(1)::text,
  'E9 bifa salvata, updated_by = cine a salvat');
SELECT pg_temp.egal((SELECT updated_by::text FROM public.marketing_santiere WHERE site_id = pg_temp.g('sp')::int), pg_temp.u(4)::text, 'P updated_by = editorul (nu ce a trimis clientul)');
-- aprobatorii: clientii nu ii scriu
SELECT pg_temp.cu(1);
SELECT pg_temp.egal(pg_temp.st(format('INSERT INTO public.marketing_aprobatori (profile_id) VALUES (%L)', pg_temp.u(4))), '42501', 'D nici owner-ul nu scrie aprobatori din client');
SELECT pg_temp.ca(NULL, 'postgres');

-- ================================================================ verdict =======================================================================
DO $verdict$
BEGIN
  RAISE NOTICE 'TEST 20270315a: verificari=% esec=%', current_setting('t.n'), current_setting('t.esec');
  IF current_setting('t.esec')::int <> 0 OR current_setting('t.n')::int < 120 THEN
    RAISE EXCEPTION 'TEST 20270315a: ESEC (% din % verificari)', current_setting('t.esec'), current_setting('t.n');
  END IF;
END $verdict$;
ROLLBACK;
