-- PROBA PE CLONA 20270402a_executie_jurnal_santier (drepturile): se ruleaza DUPA aplicarea migrarii pe clona PG17, intr-o sesiune NOUA, cu
-- psql -X -v ON_ERROR_STOP=1 -f <fisier>. O singura tranzactie cu ROLLBACK la final: nimic nu ramane (nici fixturile, nici randurile scrise de RPC-uri).
-- Fiecare bloc scrie NOTICE '<bloc> ok …'; orice abatere = exceptie (psql se opreste, tranzactia se anuleaza). Local, aceeasi proba ruleaza pe PGlite
-- (supabase/tests/pglite/20270402a_executie_jurnal_santier_local.mjs, sectiunea t6, cu constrangerile productiei din
-- scripts/pglite/fixturi/executie_constrangeri_productie.sql puse doar in tranzactia ei).
-- Valorile asteptate vin din brief / spec (dreptul = EXACT cel al Rest de decontat: citire / confirmare), nu din codul testat (L25).
-- Identitatea: ambele surse JWT + SET LOCAL ROLE authenticated, verificate la fiecare bloc (auth.uid, current_user, rol fara BYPASSRLS).
-- Conturi SINTETICE (uuid-uri f1000000-…): a = owner, b = managerul proiectului P1, c = viewer pe sub-modulul executie_rest_decontat (citeste tot,
-- nu confirma), d = editor pe sub-modul, e = sef de santier pe P1 (executie viewer + santierul P1, FARA sub-modul), g = fara drepturi,
-- h = editor pe sub-modul RESTRANS (20261209a) la P2 ca viewer, i = editor pe sub-modul RESTRANS la P2 ca editor.
-- Proiecte: P1 (MP b), P2 (alt MP). Blocuri:
--   t_catalog          DEFINER + search_path pe cele 11 functii, EXECUTE doar authenticated pe cele 4 RPC-uri (fiecare drept verificat separat),
--                      RLS + doar SELECT pentru authenticated pe cele 5 tabele, nimic pentru anon / service_role, secventele inchise;
--   t_poarta_0e        interogarea portii 0e a runner-ului (copie IDENTICA a scripts/control_0e.sql, verificata de testul static) = 0 randuri;
--   t_declansatoare    multimea EXACTA a declansatoarelor de pe proiect_articole / proiect_articole_istoric / proiect_activitate_coduri (lista
--                      productiei) + amprentele functiilor lor; multimea EXACTA a cheilor in cascada spre ele (r4: doar legaturile graficului);
--   t_sesiune          marcajul de scriere al RPC-urilor lipseste la inceput (sesiune noua);
--   t_stare            sonda ecranului pentru fiecare cont (42501 „drept” acolo unde Rest de decontat nu da citire; poate_confirma = dreptul de confirmare);
--   t_oferta           b confirma oferta P1 (un obiect, un deviz), retrimiterea identica = „deja”; c, e, g, h (P1) refuzati; i confirma pe P2;
--   t_oferta_legaturi  (r4) un articol al ofertei P1 legat de o activitate din grafic: reconfirmarea = 22023 activitati_legate, nimic sters;
--   t_jurnal           b confirma jurnalul P1; a doua versiune cu versiunea activa gresita = PT409; c, e, g, i (P1) refuzati; i confirma pe P2;
--   t_citire           c citeste P1 si P2 (tabele + surse, devizul reconciliat, loturile, modificarile pe surse); h doar P2; e si g nimic (0 randuri, surse = 42501);
--   t_fara_identitate  fara auth.uid(): sonda / sursele = 42501 „drept”, confirmarile = 42501 „autentificare”;
--   t_anon_service     anon si service_role: EXECUTE si SELECT refuzate;
--   t_scriere_directa  owner-ul (authenticated) nu scrie direct nici cu marcajul pus de el; serverul fara marcaj: UPDATE = doar_rpc,
--                      DELETE / TRUNCATE = fara_stergere; marcajul vechi ('jurnal:' || txid) = doar_rpc; marcajul static al RPC-ului = doar retragerea.
-- FIXTURI: respecta constrangerile productiei (employees.department NOT NULL; profiles.role explicit; o fisa de angajat = un cont;
-- user_module_access.module -> app_modules(key); cheia 'executie_rest_decontat' se creeaza aici daca lipseste, anulata la ROLLBACK).
-- Daca pe clona profiles / employees cer alte coloane NOT NULL, se completeaza DOAR blocul FIXTURI.
BEGIN;
SET LOCAL search_path = public, pg_temp;
CREATE TEMP TABLE jr_fix (k text PRIMARY KEY, id bigint) ON COMMIT DROP;
GRANT SELECT, INSERT ON jr_fix TO anon, authenticated, service_role;

-- precondiitii: migrarea aplicata, tabelele noi goale (clona proaspata)
DO $pre$
BEGIN
  IF to_regprocedure('public.fn_executie_jurnal_confirma(bigint, uuid, bigint, jsonb)') IS NULL THEN
    RAISE EXCEPTION 'PRECONDITIE: 20270402a nu e aplicata pe aceasta baza';
  END IF;
  IF EXISTS (SELECT 1 FROM public.executie_jurnal_versiune) OR EXISTS (SELECT 1 FROM public.executie_oferta_lot) THEN
    RAISE EXCEPTION 'PRECONDITIE: tabelele jurnalului au deja randuri; proba se ruleaza pe clona proaspata';
  END IF;
END $pre$;

-- ── FIXTURI (identitati sintetice; id-urile proiectelor vin din RETURNING) ──────────────────────────────────────────────────────────────────────
DO $fix$
DECLARE v bigint; v_s bigint;
BEGIN
  INSERT INTO public.employees (id, name, department) VALUES (9201, 'JR MP UNU', 'Executie'), (9202, 'JR MP DOI', 'Executie'), (9204, 'JR SEF SANTIER', 'Executie');
  IF to_regclass('auth.users') IS NOT NULL THEN
    INSERT INTO auth.users (id) SELECT x::uuid FROM unnest(ARRAY['f1000000-0000-4000-8000-00000000000a', 'f1000000-0000-4000-8000-00000000000b',
      'f1000000-0000-4000-8000-00000000000c', 'f1000000-0000-4000-8000-00000000000d', 'f1000000-0000-4000-8000-00000000000e',
      'f1000000-0000-4000-8000-000000000010', 'f1000000-0000-4000-8000-000000000011', 'f1000000-0000-4000-8000-000000000012']) x
    ON CONFLICT (id) DO NOTHING;
  END IF;
  INSERT INTO public.profiles (id, is_owner, employee_id, role) VALUES
    ('f1000000-0000-4000-8000-00000000000a', true, NULL, 'teren'), ('f1000000-0000-4000-8000-00000000000b', false, 9201, 'teren'),
    ('f1000000-0000-4000-8000-00000000000c', false, NULL, 'teren'), ('f1000000-0000-4000-8000-00000000000d', false, NULL, 'teren'),
    ('f1000000-0000-4000-8000-00000000000e', false, 9204, 'teren'), ('f1000000-0000-4000-8000-000000000010', false, NULL, 'teren'),
    ('f1000000-0000-4000-8000-000000000011', false, NULL, 'teren'), ('f1000000-0000-4000-8000-000000000012', false, NULL, 'teren')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('executie', NULL, 'Executie', true, true) ON CONFLICT (key) DO NOTHING;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage)
    VALUES ('executie_rest_decontat', 'executie', 'Rest de decontat (proba)', false, false) ON CONFLICT (key) DO NOTHING;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES
    ('f1000000-0000-4000-8000-00000000000c', 'executie_rest_decontat', 'viewer'), ('f1000000-0000-4000-8000-00000000000d', 'executie_rest_decontat', 'editor'),
    ('f1000000-0000-4000-8000-00000000000e', 'executie', 'viewer'),
    ('f1000000-0000-4000-8000-000000000011', 'executie_rest_decontat', 'editor'), ('f1000000-0000-4000-8000-000000000012', 'executie_rest_decontat', 'editor');
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id, sef_santier_employee_id) VALUES ('JR-P1', 'Proba jurnal P1', 9201, 9204) RETURNING id INTO v;
  INSERT INTO jr_fix VALUES ('p1', v);
  INSERT INTO public.sites (name, proiect_id) VALUES ('Proba santier P1', v) RETURNING id INTO v_s;
  INSERT INTO public.profile_sites (profile_id, site_id) VALUES ('f1000000-0000-4000-8000-00000000000e', v_s);
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('JR-P2', 'Proba jurnal P2', 9202) RETURNING id INTO v;
  INSERT INTO jr_fix VALUES ('p2', v);
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES
    ('f1000000-0000-4000-8000-000000000011', v, 'viewer'), ('f1000000-0000-4000-8000-000000000012', v, 'editor');
  RAISE NOTICE 'fixturi ok: P1 %, P2 %', (SELECT id FROM jr_fix WHERE k = 'p1'), (SELECT id FROM jr_fix WHERE k = 'p2');
END $fix$;

CREATE FUNCTION pg_temp.jr_id(p text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT id FROM jr_fix WHERE k = p $f$;
-- identitatea din bloc: auth.uid() din ambele surse, rolul cerut, fara BYPASSRLS
CREATE FUNCTION pg_temp.jr_identitate(p uuid, p_rol text DEFAULT 'authenticated') RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF auth.uid() IS DISTINCT FROM p OR current_user <> p_rol OR (p_rol = 'authenticated' AND (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user)) THEN
    RAISE EXCEPTION 'identitate gresita: uid % user %', auth.uid(), current_user;
  END IF;
END $f$;
-- rezultatul unei instructiuni: 'ok' sau SQLSTATE:HINT (sub-tranzactie: un refuz nu lasa nimic scris)
CREATE FUNCTION pg_temp.jr_err(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE s text; h text;
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS s = RETURNED_SQLSTATE, h = PG_EXCEPTION_HINT;
  RETURN s || ':' || coalesce(nullif(h, ''), '-');
END $f$;
CREATE FUNCTION pg_temp.jr_asteapta(p_eticheta text, p_sql text, p_astept text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE r text := pg_temp.jr_err(p_sql);
BEGIN
  IF r IS DISTINCT FROM p_astept THEN RAISE EXCEPTION '% FAIL: astept %, primit %', p_eticheta, p_astept, r; END IF;
END $f$;
-- oferta sintetica: un obiect '0001', un deviz D01 cu doua articole (100 + 200), fisierul cu amprenta p_fa; amprenta lotului = sha256(p_fa)
CREATE FUNCTION pg_temp.jr_oferta_sql(p bigint, p_fa text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT format('SELECT public.fn_executie_jurnal_oferta_confirma(%s, %L, %L::jsonb, %L::jsonb, false, NULL)', p,
    encode(sha256(convert_to(p_fa, 'UTF8')), 'hex'),
    '[{"obiect_cod":"0001","obiect_nume":"TRONSON 0001","deviz_cod":"D01","deviz_nume":"Lucrari D01","nr":"001","cod":"TSA01A1","denumire":"Articol 1","um":"MC","cantitate":10,"pret_unitar":10,"valoare":100,"tip_rand":"articol"},'
    '{"obiect_cod":"0001","obiect_nume":"TRONSON 0001","deviz_cod":"D01","deviz_nume":"Lucrari D01","nr":"002","cod":"GC01","denumire":"Articol 2","um":"MC","cantitate":20,"pret_unitar":10,"valoare":200,"tip_rand":"articol"}]',
    jsonb_build_array(jsonb_build_object('obiect_cod', '0001', 'deviz_cod', 'D01', 'deviz_nume', 'Lucrari D01', 'fisier_nume', 'D01.xls', 'fisier_amprenta', p_fa,
      'articole', 2, 'valoare_articole', 300, 'total_directe', 310, 'alte_directe', 10, 'alte_randuri', 1, 'indirecte', 20, 'profit', 30, 'total_general', 360,
      'complet', true, 'probleme', 0))::text)
$f$;
-- jurnal sintetic: doua articole cu codurile ofertei (potrivire 100%), trei celule in 2026-10; p_fa = amprenta fisierului
CREATE FUNCTION pg_temp.jr_jurnal_sql(p bigint, p_cheie uuid, p_activa bigint, p_fa text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT format('SELECT public.fn_executie_jurnal_confirma(%s, %L::uuid, %s, %L::jsonb)', p, p_cheie, coalesce(p_activa::text, 'NULL'),
    jsonb_build_object('fisier_nume', 'jurnal_proba.xlsx', 'amprenta', p_fa, 'versiune_cititor', 'jurnal-santier-1', 'data_raport', '2026-10-31',
      'prima_zi', '2026-10-01', 'ultima_zi', '2026-10-03', 'complet', true, 'probleme', 0, 'acceptari', '{}'::jsonb,
      'articole', '[{"cheie_jurnal":"1|D01|TSA01A1|1","rand":1,"deviz_cod":"D01","cod":"TSA01A1","denumire":"Articol 1","um":"MC","zile":[["2026-10-01",10],["2026-10-02",5]]},
                    {"cheie_jurnal":"1|D01|GC01|1","rand":2,"deviz_cod":"D01","cod":"GC01","denumire":"Articol 2","um":"MC","zile":[["2026-10-03",100]]}]'::jsonb)::text)
$f$;
-- numarul randurilor vizibile apelantului in cele 5 tabele, pe proiect (cantitatile: prin versiune)
CREATE FUNCTION pg_temp.jr_vizibile(p bigint) RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT concat_ws('/', (SELECT count(*) FROM public.executie_oferta_lot WHERE proiect_id = p), (SELECT count(*) FROM public.executie_oferta_deviz WHERE proiect_id = p),
    (SELECT count(*) FROM public.executie_jurnal_versiune WHERE proiect_id = p), (SELECT count(*) FROM public.executie_jurnal_articol WHERE proiect_id = p),
    (SELECT count(*) FROM public.executie_jurnal_cantitate c WHERE c.versiune_id IN (SELECT x.id FROM public.executie_jurnal_versiune x WHERE x.proiect_id = p)))
$f$;
CREATE FUNCTION pg_temp.jr_vizibile_toate() RETURNS bigint LANGUAGE sql STABLE AS $f$
  SELECT (SELECT count(*) FROM public.executie_oferta_lot) + (SELECT count(*) FROM public.executie_oferta_deviz) + (SELECT count(*) FROM public.executie_jurnal_versiune)
       + (SELECT count(*) FROM public.executie_jurnal_articol) + (SELECT count(*) FROM public.executie_jurnal_cantitate)
$f$;

-- ── t_catalog (ca proprietar): functiile, tabelele, secventele ──────────────────────────────────────────────────────────────────────────────
DO $t$
DECLARE r record; v_rpc text[] := ARRAY['public.fn_executie_jurnal_stare(bigint)', 'public.fn_executie_jurnal_surse(bigint)',
    'public.fn_executie_jurnal_oferta_confirma(bigint, text, jsonb, jsonb, boolean, text)', 'public.fn_executie_jurnal_confirma(bigint, uuid, bigint, jsonb)'];
  v_int text[] := ARRAY['public.fn_executie_jurnal_refuz(text, text, text, jsonb)', 'public.fn_executie_jurnal_zi(text)', 'public.fn_executie_jurnal_numar(jsonb, numeric)',
    'public.fn_executie_jurnal_cod(text)', 'public.fn_executie_jurnal_deviz_reconciliat(jsonb, numeric)', 'public.fn_executie_jurnal_modificari(bigint)',
    'public.trg_executie_jurnal_garda()'];
  -- functiile interne fara DEFINER (calcul pur / citire chemata din RPC-ul DEFINER)
  v_invoker text[] := ARRAY['public.fn_executie_jurnal_deviz_reconciliat(jsonb, numeric)', 'public.fn_executie_jurnal_modificari(bigint)'];
  v_tab text[] := ARRAY['executie_oferta_lot', 'executie_oferta_deviz', 'executie_jurnal_versiune', 'executie_jurnal_articol', 'executie_jurnal_cantitate'];
  f text; t text; d text; rol text;
BEGIN
  IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND (proname LIKE 'fn\_executie\_jurnal\_%' OR proname = 'trg_executie_jurnal_garda')) <> 11 THEN
    RAISE EXCEPTION 't_catalog FAIL: astept 11 functii fn_executie_jurnal_* + garda';
  END IF;
  FOREACH f IN ARRAY v_rpc || v_int LOOP
    SELECT p.prosecdef, p.proconfig, p.proacl INTO r FROM pg_proc p WHERE p.oid = to_regprocedure(f);
    IF NOT FOUND THEN RAISE EXCEPTION 't_catalog FAIL: lipseste %', f; END IF;
    IF NOT (r.proconfig @> ARRAY['search_path=public, pg_temp']) THEN RAISE EXCEPTION 't_catalog FAIL: search_path % = %', f, r.proconfig; END IF;
    IF r.proacl IS NULL OR EXISTS (SELECT 1 FROM aclexplode(r.proacl) a WHERE a.grantee = 0) THEN RAISE EXCEPTION 't_catalog FAIL: EXECUTE pentru PUBLIC pe %', f; END IF;
    FOREACH rol IN ARRAY ARRAY['anon', 'service_role'] LOOP
      IF has_function_privilege(rol, f, 'EXECUTE') THEN RAISE EXCEPTION 't_catalog FAIL: % are EXECUTE pe %', rol, f; END IF;
    END LOOP;
    IF has_function_privilege('authenticated', f, 'EXECUTE') IS DISTINCT FROM (f = ANY (v_rpc)) THEN
      RAISE EXCEPTION 't_catalog FAIL: EXECUTE authenticated pe % (astept %)', f, f = ANY (v_rpc);
    END IF;
    IF f = ANY (v_rpc) AND NOT r.prosecdef THEN RAISE EXCEPTION 't_catalog FAIL: % nu e SECURITY DEFINER', f; END IF;
    IF f = ANY (v_invoker) AND r.prosecdef THEN RAISE EXCEPTION 't_catalog FAIL: % e SECURITY DEFINER (astept INVOKER)', f; END IF;
  END LOOP;
  FOREACH t IN ARRAY v_tab LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || t)::regclass) THEN RAISE EXCEPTION 't_catalog FAIL: RLS oprit pe %', t; END IF;
    IF NOT has_table_privilege('authenticated', 'public.' || t, 'SELECT') THEN RAISE EXCEPTION 't_catalog FAIL: authenticated nu citeste %', t; END IF;
    -- fiecare drept verificat SEPARAT (has_table_privilege cu lista = oricare)
    FOREACH d IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
      IF has_table_privilege('authenticated', 'public.' || t, d) THEN RAISE EXCEPTION 't_catalog FAIL: authenticated are % pe %', d, t; END IF;
    END LOOP;
    FOREACH rol IN ARRAY ARRAY['anon', 'service_role'] LOOP
      FOREACH d IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] LOOP
        IF has_table_privilege(rol, 'public.' || t, d) THEN RAISE EXCEPTION 't_catalog FAIL: % are % pe %', rol, d, t; END IF;
      END LOOP;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = ('public.' || t)::regclass AND (p.polcmd <> 'r' OR p.polroles <> ARRAY['authenticated'::regrole::oid])) THEN
      RAISE EXCEPTION 't_catalog FAIL: politica de alt tip decat SELECT pentru authenticated pe %', t;
    END IF;
    IF (SELECT count(*) FROM pg_policy p WHERE p.polrelid = ('public.' || t)::regclass) <> 1 THEN RAISE EXCEPTION 't_catalog FAIL: astept o politica pe %', t; END IF;
    FOREACH rol IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      FOREACH d IN ARRAY ARRAY['USAGE', 'SELECT', 'UPDATE'] LOOP
        IF has_sequence_privilege(rol, 'public.' || t || '_id_seq', d) THEN RAISE EXCEPTION 't_catalog FAIL: % are % pe secventa %_id_seq', rol, d, t; END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  RAISE NOTICE 't_catalog ok: 11 functii cu search_path fix, fara PUBLIC / anon / service_role; EXECUTE authenticated doar pe cele 4 RPC-uri (DEFINER); 5 tabele cu RLS, o politica SELECT, fara scrieri; secventele inchise';
END $t$;

-- ── t_poarta_0e: interogarea portii 0e a runner-ului, copiata IDENTIC din scripts/control_0e.sql (testul static compara textul) ─────────────
-- Dupa migrare trebuie sa intoarca 0 randuri pe TOATA baza (exact ce verifica runner-ul). Daca intoarce randuri din afara lantului
-- executie_jurnal, proba spune care (o baza care pica deja poarta inaintea migrarii nu se livreaza oricum).
DO $t$
DECLARE v text; v_jr text;
BEGIN
  SELECT string_agg(q.functie || ' [' || q.motive || ']', '; '), string_agg(q.functie, '; ') FILTER (WHERE q.functie LIKE '%executie\_jurnal%')
    INTO v, v_jr
    FROM (
-- POARTA_0E_INCEPUT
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
-- POARTA_0E_SFARSIT
    ) q;
  IF v_jr IS NOT NULL THEN RAISE EXCEPTION 't_poarta_0e FAIL: functiile jurnalului pica poarta 0e: %', v; END IF;
  IF v IS NOT NULL THEN RAISE EXCEPTION 't_poarta_0e FAIL: poarta 0e intoarce randuri (in afara jurnalului; baza pica poarta independent de 20270402a): %', v; END IF;
  RAISE NOTICE 't_poarta_0e ok: interogarea portii 0e intoarce 0 randuri';
END $t$;

-- ── t_declansatoare (r3 #1570): MULTIMEA EXACTA a declansatoarelor ne-interne de pe tabelele scrise de RPC-uri (prin fn_rest_decontat_confirma_baza:
-- proiect_articole, proiect_articole_istoric) = lista citita de pe productie (02.01.2027): nume, tabel, functie, activ, evenimente, argumente, fara
-- conditie; amprenta corpului fiecarei functii (fara CR) = cea de pe productie. In plus / lipsa / oprit / alta functie / alt corp = FAIL.
-- r4: si proiect_activitate_coduri (scris prin cheia in cascada spre proiect_articole): garda de acces 'copil' a lui 20261209a.
-- Cheile straine cu actiune care scrie alt tabel (CASCADE / SET NULL / SET DEFAULT) spre aceste tabele = EXACT cea de pe productie
-- (proiect_activitate_coduri.articol_id -> proiect_articole.id, ON DELETE CASCADE, ON UPDATE NO ACTION); in plus / lipsa / schimbata = FAIL.
-- Valorile asteptate vin din lista productiei (L25), nu din migrare; aceeasi verificare o face si garda LANT a migrarii inainte si dupa aplicare.
DO $t$
DECLARE v text;
BEGIN
  SELECT string_agg(coalesce(a.rel, r.rel) || '.' || coalesce(a.nume, r.nume), '; ' ORDER BY coalesce(a.rel, r.rel), coalesce(a.nume, r.nume)) INTO v
    FROM (VALUES ('proiect_activitate_coduri', 'trg_executie_acces_garda', 'public.fn_executie_acces_garda_copil()', '2b9d0d117b6692976d32ab2475f03ede', 'activitate\000activitate_id\000'),
                 ('proiect_articole', 'trg_executie_acces_garda', 'public.fn_executie_acces_garda()', '35998e83e164102f8eb7dcfde6cc432b', 'proiect_id\000'),
                 ('proiect_articole', 'trg_rest_decontat_articole_garda', 'public.fn_rest_decontat_articole_garda()', '727178374ca47159157274d7aafc339b', ''),
                 ('proiect_articole_istoric', 'trg_rest_decontat_istoric_garda', 'public.fn_rest_decontat_istoric_garda()', 'a83b31a1864cf1c9939be89d255af3f8', '')
         ) a(rel, nume, fn, amprenta, argumente)
    FULL JOIN (SELECT c.relname::text AS rel, g.tgname::text AS nume, g.* FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid
                WHERE g.tgrelid IN (to_regclass('public.proiect_activitate_coduri'), to_regclass('public.proiect_articole'),
                                    to_regclass('public.proiect_articole_istoric')) AND NOT g.tgisinternal) r
      ON r.rel = a.rel AND r.nume = a.nume
   WHERE a.nume IS NULL OR r.nume IS NULL
      OR r.tgfoid IS DISTINCT FROM to_regprocedure(a.fn) OR r.tgtype IS DISTINCT FROM 31::int2 OR r.tgenabled IS DISTINCT FROM 'O'
      OR encode(r.tgargs, 'escape') IS DISTINCT FROM a.argumente OR r.tgqual IS NOT NULL OR r.tgattr IS DISTINCT FROM ''::int2vector
      OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = r.tgfoid) IS DISTINCT FROM a.amprenta;
  IF v IS NOT NULL THEN RAISE EXCEPTION 't_declansatoare FAIL: declansatoarele tabelelor scrise nu sunt exact cele revizuite: %', v; END IF;
  SELECT string_agg(coalesce(a.rel, r.rel) || '.' || coalesce(a.nume, r.nume), '; ' ORDER BY coalesce(a.rel, r.rel), coalesce(a.nume, r.nume)) INTO v
    FROM (VALUES ('public.proiect_activitate_coduri', 'proiect_activitate_coduri_articol_id_fkey', 'public.proiect_articole', 'articol_id', 'id', 'c', 'a')
         ) a(rel, nume, tinta, coloana, coloana_tinta, la_stergere, la_modificare)
    FULL JOIN (SELECT format('%I.%I', n.nspname, c.relname) AS rel, k.conname::text AS nume, k.*,
                      (SELECT string_agg(x.attname::text, ',' ORDER BY u.i) FROM unnest(k.conkey) WITH ORDINALITY u(n, i)
                         JOIN pg_attribute x ON x.attrelid = k.conrelid AND x.attnum = u.n) AS coloane,
                      (SELECT string_agg(x.attname::text, ',' ORDER BY u.i) FROM unnest(k.confkey) WITH ORDINALITY u(n, i)
                         JOIN pg_attribute x ON x.attrelid = k.confrelid AND x.attnum = u.n) AS coloane_tinta
                 FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE k.contype = 'f' AND k.confrelid IN (to_regclass('public.proiect_activitate_coduri'), to_regclass('public.proiect_articole'),
                                                          to_regclass('public.proiect_articole_istoric'))) r
      ON r.rel = a.rel AND r.nume = a.nume
   WHERE (a.nume IS NULL AND (r.confdeltype NOT IN ('a', 'r') OR r.confupdtype NOT IN ('a', 'r')))
      OR (r.nume IS NULL AND a.nume IS NOT NULL)
      OR (a.nume IS NOT NULL AND (r.confrelid IS DISTINCT FROM to_regclass(a.tinta) OR r.coloane IS DISTINCT FROM a.coloana
          OR r.coloane_tinta IS DISTINCT FROM a.coloana_tinta OR r.confdeltype IS DISTINCT FROM a.la_stergere OR r.confupdtype IS DISTINCT FROM a.la_modificare));
  IF v IS NOT NULL THEN RAISE EXCEPTION 't_declansatoare FAIL: cheile in cascada spre tabelele scrise nu sunt exact cele revizuite: %', v; END IF;
  RAISE NOTICE 't_declansatoare ok: exact 4 declansatoare (acces proiect, acces copil pe legaturile graficului, cele doua porti Rest de decontat), active, cu functiile revizuite; exact cheia in cascada a legaturilor graficului';
END $t$;

-- ── t_sesiune: marcajul RPC lipseste la inceput (NULL sau '' dupa o tranzactie anterioara in aceeasi sesiune) ─────────────────────────────────
DO $t$
BEGIN
  IF coalesce(current_setting('gazpet.executie_jurnal_scriere', true), '') <> '' THEN
    RAISE EXCEPTION 't_sesiune PRECONDITIE: marcajul de scriere e deja pus in sesiune (%); proba se ruleaza intr-o sesiune noua', current_setting('gazpet.executie_jurnal_scriere', true);
  END IF;
  RAISE NOTICE 't_sesiune ok: marcajul de scriere lipseste';
END $t$;

-- ── t_stare: sonda ecranului pe fiecare cont. Dreptul de referinta = fn_rest_decontat_drept (verificat intai, ca preconditie a fixturilor) ─────
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-00000000000a', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-00000000000a');
  IF NOT (public.fn_executie_jurnal_stare(pg_temp.jr_id('p1'))->>'poate_confirma')::boolean OR NOT (public.fn_executie_jurnal_stare(pg_temp.jr_id('p2'))->>'poate_confirma')::boolean
     OR public.fn_executie_jurnal_stare(pg_temp.jr_id('p1'))->>'schema' IS DISTINCT FROM 'jurnal2' OR public.fn_executie_jurnal_stare(pg_temp.jr_id('p1'))->'jurnal_activ' <> 'null'::jsonb THEN
    RAISE EXCEPTION 't_stare FAIL: owner';
  END IF;
  RAISE NOTICE 't_stare (1/6) ok: owner confirma pe P1 si P2, schema jurnal2, niciun jurnal activ';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-00000000000b', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-00000000000b');
  IF NOT public.fn_rest_decontat_drept(pg_temp.jr_id('p1'), 'confirmare') OR public.fn_rest_decontat_drept(pg_temp.jr_id('p2'), 'citire') THEN
    RAISE EXCEPTION 't_stare PRECONDITIE: dreptul Rest de decontat al MP-ului P1 nu e cel asteptat (confirmare pe P1, nimic pe P2)';
  END IF;
  IF NOT (public.fn_executie_jurnal_stare(pg_temp.jr_id('p1'))->>'poate_confirma')::boolean THEN RAISE EXCEPTION 't_stare FAIL: MP-ul P1'; END IF;
  PERFORM pg_temp.jr_asteapta('t_stare MP pe P2', format('SELECT public.fn_executie_jurnal_stare(%s)', pg_temp.jr_id('p2')), '42501:drept');
  RAISE NOTICE 't_stare (2/6) ok: MP-ul confirma pe P1, P2 refuzat (42501 drept)';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-00000000000c', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-00000000000c');
  IF NOT public.fn_rest_decontat_drept(pg_temp.jr_id('p1'), 'citire') OR public.fn_rest_decontat_drept(pg_temp.jr_id('p1'), 'confirmare') THEN
    RAISE EXCEPTION 't_stare PRECONDITIE: viewer-ul pe sub-modul';
  END IF;
  IF (public.fn_executie_jurnal_stare(pg_temp.jr_id('p1'))->>'poate_confirma')::boolean OR (public.fn_executie_jurnal_stare(pg_temp.jr_id('p2'))->>'poate_confirma')::boolean THEN
    RAISE EXCEPTION 't_stare FAIL: viewer-ul vede „poate confirma”';
  END IF;
  RAISE NOTICE 't_stare (3/6) ok: viewer-ul pe sub-modul citeste P1 si P2, nu confirma';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-00000000000e', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-00000000000e","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-00000000000e');
  IF public.fn_rest_decontat_drept(pg_temp.jr_id('p1'), 'citire') THEN RAISE EXCEPTION 't_stare PRECONDITIE: seful de santier are citire Rest de decontat'; END IF;
  PERFORM pg_temp.jr_asteapta('t_stare sef santier', format('SELECT public.fn_executie_jurnal_stare(%s)', pg_temp.jr_id('p1')), '42501:drept');
  RAISE NOTICE 't_stare (4/6) ok: seful de santier (acces general Executie, fara sub-modul) refuzat';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-000000000010', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-000000000010","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-000000000010');
  PERFORM pg_temp.jr_asteapta('t_stare fara drepturi', format('SELECT public.fn_executie_jurnal_stare(%s)', pg_temp.jr_id('p1')), '42501:drept');
  PERFORM pg_temp.jr_asteapta('t_stare fara drepturi P2', format('SELECT public.fn_executie_jurnal_stare(%s)', pg_temp.jr_id('p2')), '42501:drept');
  RAISE NOTICE 't_stare (5/6) ok: contul fara drepturi refuzat pe P1 si P2';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-000000000011', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-000000000011","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-000000000011');
  IF NOT public.fn_rest_decontat_drept(pg_temp.jr_id('p2'), 'citire') OR public.fn_rest_decontat_drept(pg_temp.jr_id('p2'), 'confirmare') OR public.fn_rest_decontat_drept(pg_temp.jr_id('p1'), 'citire') THEN
    RAISE EXCEPTION 't_stare PRECONDITIE: contul restrans viewer pe P2';
  END IF;
  IF (public.fn_executie_jurnal_stare(pg_temp.jr_id('p2'))->>'poate_confirma')::boolean THEN RAISE EXCEPTION 't_stare FAIL: restrans viewer poate confirma'; END IF;
  PERFORM pg_temp.jr_asteapta('t_stare restrans P1', format('SELECT public.fn_executie_jurnal_stare(%s)', pg_temp.jr_id('p1')), '42501:drept');
  RAISE NOTICE 't_stare (6/6) ok: restrictia pe proiect (20261209a) se aplica: h citeste doar P2, nu confirma';
END $t$;
RESET ROLE;

-- ── t_oferta: confirmarea ofertei Doclib (un obiect, un deviz) ──────────────────────────────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-00000000000c', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-00000000000c');
  PERFORM pg_temp.jr_asteapta('t_oferta viewer', pg_temp.jr_oferta_sql(pg_temp.jr_id('p1'), repeat('b1', 32)), '42501:drept');
  RAISE NOTICE 't_oferta (1/4) ok: viewer-ul pe sub-modul nu confirma oferta';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-00000000000e', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-00000000000e","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-00000000000e');
  PERFORM pg_temp.jr_asteapta('t_oferta sef santier', pg_temp.jr_oferta_sql(pg_temp.jr_id('p1'), repeat('b1', 32)), '42501:drept');
  RAISE NOTICE 't_oferta (2/4) ok: seful de santier nu confirma oferta';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-00000000000b', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE v jsonb; w jsonb;
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-00000000000b');
  EXECUTE pg_temp.jr_oferta_sql(pg_temp.jr_id('p1'), repeat('b1', 32)) INTO v;
  IF (v->>'deja')::boolean OR (v->>'devize')::int <> 1 OR (v->>'linii')::int <> 2 OR (v->>'incomplet')::boolean THEN RAISE EXCEPTION 't_oferta FAIL: MP-ul pe P1 %', v; END IF;
  EXECUTE pg_temp.jr_oferta_sql(pg_temp.jr_id('p1'), repeat('b1', 32)) INTO w;
  IF NOT (w->>'deja')::boolean OR (w->>'lot_id') IS DISTINCT FROM (v->>'lot_id') THEN RAISE EXCEPTION 't_oferta FAIL: retrimiterea identica %', w; END IF;
  -- confirmat_de = apelantul (L08), factorul = total general / suma articolelor
  IF NOT EXISTS (SELECT 1 FROM public.executie_oferta_lot WHERE id = (v->>'lot_id')::bigint AND confirmat_de = 'f1000000-0000-4000-8000-00000000000b' AND activ)
     OR (SELECT factor FROM public.executie_oferta_deviz WHERE lot_id = (v->>'lot_id')::bigint) <> 1.2 THEN
    RAISE EXCEPTION 't_oferta FAIL: lotul / devizul scrise';
  END IF;
  PERFORM pg_temp.jr_asteapta('t_oferta MP pe P2', pg_temp.jr_oferta_sql(pg_temp.jr_id('p2'), repeat('b2', 32)), '42501:drept');
  RAISE NOTICE 't_oferta (3/4) ok: MP-ul confirma oferta P1 (retrimiterea identica = deja, confirmat_de = apelantul, factor 1,2); P2 refuzat';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-000000000012', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-000000000012","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE v jsonb;
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-000000000012');
  PERFORM pg_temp.jr_asteapta('t_oferta restrans P1', pg_temp.jr_oferta_sql(pg_temp.jr_id('p1'), repeat('c1', 32)), '42501:drept');
  EXECUTE pg_temp.jr_oferta_sql(pg_temp.jr_id('p2'), repeat('c2', 32)) INTO v;
  IF (v->>'deja')::boolean OR (v->>'devize')::int <> 1 THEN RAISE EXCEPTION 't_oferta FAIL: editorul restrans pe P2 %', v; END IF;
  RAISE NOTICE 't_oferta (4/4) ok: editorul restrans la P2 confirma doar pe P2';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-000000000011', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-000000000011","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-000000000011');
  PERFORM pg_temp.jr_asteapta('t_oferta restrans viewer P2', pg_temp.jr_oferta_sql(pg_temp.jr_id('p2'), repeat('c3', 32)), '42501:drept');
  RAISE NOTICE 't_oferta (restrans viewer) ok: h nu confirma pe P2';
END $t$;
RESET ROLE;

-- ── t_oferta_legaturi (r4 #1570): articolele obiectului legate de o activitate din grafic (proiect_activitate_coduri, cheie in cascada) ─────
-- Fixtura ca proprietar, fara identitate (calea server): o activitate pe P1 + legatura ei cu un articol al ofertei P1 (obiectul 0001, din
-- t_oferta 3/4). Apoi MP-ul P1 reconfirma obiectul cu „inlocuieste” = refuz 22023 'activitati_legate' (1 activitate, 1 legatura, 1 articol),
-- iar legatura, articolele, istoricul si loturile raman neschimbate (nicio stergere). La final fixtura se scoate (restul probei o ignora).
-- Coloana cod a legaturii se completeaza doar daca exista pe clona; daca tabelele cer alte coloane NOT NULL, se completeaza DOAR acest bloc.
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
DO $t$
DECLARE v_act bigint; v_art bigint;
BEGIN
  IF auth.uid() IS NOT NULL THEN RAISE EXCEPTION 't_oferta_legaturi PRECONDITIE: fixtura se scrie fara identitate'; END IF;
  SELECT a.id INTO v_art FROM public.proiect_articole a
   WHERE a.proiect_id = pg_temp.jr_id('p1') AND a.sursa = 'contract_initial' AND a.activ AND a.cod = 'TSA01A1';
  IF v_art IS NULL THEN RAISE EXCEPTION 't_oferta_legaturi PRECONDITIE: articolul TSA01A1 al ofertei P1 lipseste'; END IF;
  INSERT INTO public.proiect_activitati (proiect_id, nume) VALUES (pg_temp.jr_id('p1'), 'Proba jurnal activitate legata') RETURNING id INTO v_act;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'proiect_activitate_coduri' AND column_name = 'cod') THEN
    EXECUTE 'INSERT INTO public.proiect_activitate_coduri (activitate_id, articol_id, cod) VALUES ($1, $2, $3)' USING v_act, v_art, 'TSA01A1';
  ELSE
    EXECUTE 'INSERT INTO public.proiect_activitate_coduri (activitate_id, articol_id) VALUES ($1, $2)' USING v_act, v_art;
  END IF;
  INSERT INTO jr_fix VALUES ('activitate', v_act), ('articol_legat', v_art);
  RAISE NOTICE 't_oferta_legaturi fixtura: activitatea % legata de articolul %', v_act, v_art;
END $t$;
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-00000000000b', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE h text; d text;
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-00000000000b');
  <<reconfirmare>> BEGIN
    EXECUTE replace(pg_temp.jr_oferta_sql(pg_temp.jr_id('p1'), repeat('b4', 32)), ', false, NULL)', ', true, NULL)');
    RAISE EXCEPTION 't_oferta_legaturi FAIL: reconfirmarea obiectului cu articole legate a trecut';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    GET STACKED DIAGNOSTICS h = PG_EXCEPTION_HINT, d = PG_EXCEPTION_DETAIL;
  END reconfirmare;
  IF h IS DISTINCT FROM 'activitati_legate' OR d::jsonb IS DISTINCT FROM '{"activitati": 1, "legaturi": 1, "articole": 1}'::jsonb THEN
    RAISE EXCEPTION 't_oferta_legaturi FAIL: refuzul asteptat activitati_legate {1,1,1}, primit % %', h, d;
  END IF;
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
DO $t$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.proiect_activitate_coduri c WHERE c.activitate_id = pg_temp.jr_id('activitate') AND c.articol_id = pg_temp.jr_id('articol_legat'))
     OR (SELECT count(*) FROM public.proiect_articole a WHERE a.proiect_id = pg_temp.jr_id('p1') AND a.sursa = 'contract_initial' AND a.activ
           AND a.fisier_amprenta = encode(sha256(convert_to(repeat('b1', 32), 'UTF8')), 'hex')) <> 2
     OR EXISTS (SELECT 1 FROM public.proiect_articole_istoric h WHERE h.proiect_id = pg_temp.jr_id('p1'))
     OR (SELECT count(*) FROM public.executie_oferta_lot l WHERE l.proiect_id = pg_temp.jr_id('p1')) <> 1 THEN
    RAISE EXCEPTION 't_oferta_legaturi FAIL: refuzul a lasat urme (legatura / articole / istoric / loturi schimbate)';
  END IF;
  DELETE FROM public.proiect_activitate_coduri c WHERE c.activitate_id = pg_temp.jr_id('activitate');
  DELETE FROM public.proiect_activitati x WHERE x.id = pg_temp.jr_id('activitate');
  RAISE NOTICE 't_oferta_legaturi ok: articolele legate de o activitate din grafic = refuz activitati_legate (1/1/1), nimic sters sau scris';
END $t$;

-- ── t_jurnal: confirmarea unei versiuni ─────────────────────────────────────────────────────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-00000000000c', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-00000000000c');
  PERFORM pg_temp.jr_asteapta('t_jurnal viewer', pg_temp.jr_jurnal_sql(pg_temp.jr_id('p1'), 'e1000000-0000-4000-8000-000000000001', NULL, repeat('d1', 32)), '42501:drept');
  RAISE NOTICE 't_jurnal (1/4) ok: viewer-ul nu confirma jurnalul';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-00000000000b', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE v jsonb; w jsonb;
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-00000000000b');
  EXECUTE pg_temp.jr_jurnal_sql(pg_temp.jr_id('p1'), 'e1000000-0000-4000-8000-000000000002', NULL, repeat('d2', 32)) INTO v;
  IF (v->>'deja')::boolean OR (v->>'articole')::int <> 2 OR (v->>'celule')::int <> 3 OR (v->>'potrivire')::numeric <> 1 OR v->>'ultima_zi' <> '2026-10-03' THEN
    RAISE EXCEPTION 't_jurnal FAIL: MP-ul pe P1 %', v;
  END IF;
  EXECUTE pg_temp.jr_jurnal_sql(pg_temp.jr_id('p1'), 'e1000000-0000-4000-8000-000000000002', NULL, repeat('d2', 32)) INTO w;
  IF NOT (w->>'deja')::boolean OR (w->>'id') IS DISTINCT FROM (v->>'id') THEN RAISE EXCEPTION 't_jurnal FAIL: retrimiterea identica %', w; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.executie_jurnal_versiune WHERE id = (v->>'id')::bigint AND confirmat_de = 'f1000000-0000-4000-8000-00000000000b' AND activ) THEN
    RAISE EXCEPTION 't_jurnal FAIL: confirmat_de nu e apelantul';
  END IF;
  -- alt fisier cu versiunea activa vazuta gresit (NULL, dar exista una) = PT409, nimic scris
  PERFORM pg_temp.jr_asteapta('t_jurnal CAS', pg_temp.jr_jurnal_sql(pg_temp.jr_id('p1'), 'e1000000-0000-4000-8000-000000000003', NULL, repeat('d3', 32)), 'PT409:conflict');
  IF (SELECT count(*) FROM public.executie_jurnal_versiune WHERE proiect_id = pg_temp.jr_id('p1')) <> 1 THEN RAISE EXCEPTION 't_jurnal FAIL: conflictul a scris'; END IF;
  PERFORM pg_temp.jr_asteapta('t_jurnal MP pe P2', pg_temp.jr_jurnal_sql(pg_temp.jr_id('p2'), 'e1000000-0000-4000-8000-000000000004', NULL, repeat('d4', 32)), '42501:drept');
  RAISE NOTICE 't_jurnal (2/4) ok: MP-ul confirma pe P1 (2 articole, 3 celule, potrivire 1, retrimiterea = deja, confirmat_de = apelantul); CAS = PT409; P2 refuzat';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-00000000000e', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-00000000000e","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-00000000000e');
  PERFORM pg_temp.jr_asteapta('t_jurnal sef santier', pg_temp.jr_jurnal_sql(pg_temp.jr_id('p1'), 'e1000000-0000-4000-8000-000000000005', NULL, repeat('d5', 32)), '42501:drept');
  RAISE NOTICE 't_jurnal (3/4) ok: seful de santier nu confirma jurnalul';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-000000000012', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-000000000012","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE v jsonb;
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-000000000012');
  PERFORM pg_temp.jr_asteapta('t_jurnal restrans P1', pg_temp.jr_jurnal_sql(pg_temp.jr_id('p1'), 'e1000000-0000-4000-8000-000000000006', NULL, repeat('d6', 32)), '42501:drept');
  EXECUTE pg_temp.jr_jurnal_sql(pg_temp.jr_id('p2'), 'e1000000-0000-4000-8000-000000000007', NULL, repeat('d7', 32)) INTO v;
  IF (v->>'deja')::boolean OR (v->>'celule')::int <> 3 THEN RAISE EXCEPTION 't_jurnal FAIL: editorul restrans pe P2 %', v; END IF;
  RAISE NOTICE 't_jurnal (4/4) ok: editorul restrans la P2 confirma doar pe P2';
END $t$;
RESET ROLE;

-- ── t_citire: RLS pe cele 5 tabele + sursele ────────────────────────────────────────────────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-00000000000c', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE v jsonb;
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-00000000000c');
  IF pg_temp.jr_vizibile(pg_temp.jr_id('p1')) <> '1/1/1/2/3' OR pg_temp.jr_vizibile(pg_temp.jr_id('p2')) <> '1/1/1/2/3' THEN
    RAISE EXCEPTION 't_citire FAIL: viewer-ul vede P1 % / P2 % (astept 1/1/1/2/3)', pg_temp.jr_vizibile(pg_temp.jr_id('p1')), pg_temp.jr_vizibile(pg_temp.jr_id('p2'));
  END IF;
  v := public.fn_executie_jurnal_surse(pg_temp.jr_id('p1'));
  IF jsonb_array_length(v->'oferta') <> 2 OR jsonb_array_length(v->'devize') <> 1 OR jsonb_array_length(v->'jurnal'->'articole') <> 2
     OR jsonb_array_length(v->'versiuni') <> 1 OR (v->'devize'->0->>'factor')::numeric <> 1.2 THEN
    RAISE EXCEPTION 't_citire FAIL: sursele P1 pentru viewer %', left(v::text, 400);
  END IF;
  -- devizul reconciliat pe server (directe = articole + alte directe; general = directe + indirecte + profit), loturile pentru reconcilierea
  -- ecranului, modificarile pe surse (oferta confirmata = baza, nicio modificare), schema noua
  IF v->>'schema' IS DISTINCT FROM 'jurnal2' OR (v->'devize'->0->>'reconciliat')::boolean IS NOT TRUE OR (v->'devize'->0->>'alte_randuri')::int IS DISTINCT FROM 1
     OR jsonb_array_length(v->'loturi') <> 1 OR (v->'loturi'->0->>'activ')::boolean IS NOT TRUE OR v->'loturi'->0->>'amprenta' IS NULL
     OR v->'modificari' IS DISTINCT FROM '[]'::jsonb OR v ? 'baza' THEN
    RAISE EXCEPTION 't_citire FAIL: reconcilierea / loturile / modificarile P1 %', left(v::text, 600);
  END IF;
  RAISE NOTICE 't_citire (1/4) ok: viewer-ul pe sub-modul citeste P1 si P2 (tabele + surse, deviz reconciliat, lotul, zero modificari)';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-000000000011', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-000000000011","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-000000000011');
  IF pg_temp.jr_vizibile(pg_temp.jr_id('p1')) <> '0/0/0/0/0' OR pg_temp.jr_vizibile(pg_temp.jr_id('p2')) <> '1/1/1/2/3' THEN
    RAISE EXCEPTION 't_citire FAIL: contul restrans vede P1 % / P2 %', pg_temp.jr_vizibile(pg_temp.jr_id('p1')), pg_temp.jr_vizibile(pg_temp.jr_id('p2'));
  END IF;
  PERFORM pg_temp.jr_asteapta('t_citire restrans surse P1', format('SELECT public.fn_executie_jurnal_surse(%s)', pg_temp.jr_id('p1')), '42501:drept');
  IF jsonb_array_length(public.fn_executie_jurnal_surse(pg_temp.jr_id('p2'))->'jurnal'->'articole') <> 2 THEN RAISE EXCEPTION 't_citire FAIL: sursele P2 pentru h'; END IF;
  RAISE NOTICE 't_citire (2/4) ok: contul restrans citeste doar P2';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-00000000000e', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-00000000000e","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-00000000000e');
  IF pg_temp.jr_vizibile_toate() <> 0 THEN RAISE EXCEPTION 't_citire FAIL: seful de santier vede % randuri', pg_temp.jr_vizibile_toate(); END IF;
  PERFORM pg_temp.jr_asteapta('t_citire sef santier surse', format('SELECT public.fn_executie_jurnal_surse(%s)', pg_temp.jr_id('p1')), '42501:drept');
  RAISE NOTICE 't_citire (3/4) ok: seful de santier: 0 randuri, sursele refuzate';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-000000000010', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-000000000010","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-000000000010');
  IF pg_temp.jr_vizibile_toate() <> 0 THEN RAISE EXCEPTION 't_citire FAIL: contul fara drepturi vede % randuri', pg_temp.jr_vizibile_toate(); END IF;
  PERFORM pg_temp.jr_asteapta('t_citire fara drepturi surse', format('SELECT public.fn_executie_jurnal_surse(%s)', pg_temp.jr_id('p2')), '42501:drept');
  RAISE NOTICE 't_citire (4/4) ok: contul fara drepturi: 0 randuri, sursele refuzate';
END $t$;
RESET ROLE;

-- ── t_fara_identitate: authenticated fara sub in JWT ────────────────────────────────────────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '{"role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
BEGIN
  IF auth.uid() IS NOT NULL OR current_user <> 'authenticated' THEN RAISE EXCEPTION 't_fara_identitate PRECONDITIE: uid %', auth.uid(); END IF;
  PERFORM pg_temp.jr_asteapta('t_fara_identitate stare', format('SELECT public.fn_executie_jurnal_stare(%s)', pg_temp.jr_id('p1')), '42501:drept');
  PERFORM pg_temp.jr_asteapta('t_fara_identitate surse', format('SELECT public.fn_executie_jurnal_surse(%s)', pg_temp.jr_id('p1')), '42501:drept');
  PERFORM pg_temp.jr_asteapta('t_fara_identitate oferta', pg_temp.jr_oferta_sql(pg_temp.jr_id('p1'), repeat('f1', 32)), '42501:autentificare');
  PERFORM pg_temp.jr_asteapta('t_fara_identitate jurnal', pg_temp.jr_jurnal_sql(pg_temp.jr_id('p1'), 'e1000000-0000-4000-8000-000000000008', NULL, repeat('f2', 32)), '42501:autentificare');
  IF pg_temp.jr_vizibile_toate() <> 0 THEN RAISE EXCEPTION 't_fara_identitate FAIL: vede randuri fara identitate'; END IF;
  RAISE NOTICE 't_fara_identitate ok: fara auth.uid() nimic citit, confirmarile refuzate (autentificare)';
END $t$;
RESET ROLE;

-- ── t_anon_service: anon si service_role nu executa RPC-urile si nu citesc tabelele ─────────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-00000000000a', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-00000000000a","role":"anon"}', true);
SET LOCAL ROLE anon;
DO $t$
BEGIN
  PERFORM pg_temp.jr_asteapta('t_anon stare', format('SELECT public.fn_executie_jurnal_stare(%s)', pg_temp.jr_id('p1')), '42501:-');
  PERFORM pg_temp.jr_asteapta('t_anon surse', format('SELECT public.fn_executie_jurnal_surse(%s)', pg_temp.jr_id('p1')), '42501:-');
  PERFORM pg_temp.jr_asteapta('t_anon oferta', pg_temp.jr_oferta_sql(pg_temp.jr_id('p1'), repeat('f3', 32)), '42501:-');
  PERFORM pg_temp.jr_asteapta('t_anon jurnal', pg_temp.jr_jurnal_sql(pg_temp.jr_id('p1'), 'e1000000-0000-4000-8000-000000000009', NULL, repeat('f4', 32)), '42501:-');
  PERFORM pg_temp.jr_asteapta('t_anon select', 'SELECT 1 FROM public.executie_jurnal_versiune', '42501:-');
  PERFORM pg_temp.jr_asteapta('t_anon select cantitati', 'SELECT 1 FROM public.executie_jurnal_cantitate', '42501:-');
  RAISE NOTICE 't_anon_service (1/2) ok: anon (chiar cu sub-ul owner-ului in JWT) nu executa si nu citeste';
END $t$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $t$
BEGIN
  PERFORM pg_temp.jr_asteapta('t_service stare', format('SELECT public.fn_executie_jurnal_stare(%s)', pg_temp.jr_id('p1')), '42501:-');
  PERFORM pg_temp.jr_asteapta('t_service jurnal', pg_temp.jr_jurnal_sql(pg_temp.jr_id('p1'), 'e1000000-0000-4000-8000-00000000000a', NULL, repeat('f5', 32)), '42501:-');
  PERFORM pg_temp.jr_asteapta('t_service select lot', 'SELECT 1 FROM public.executie_oferta_lot', '42501:-');
  PERFORM pg_temp.jr_asteapta('t_service insert', format('INSERT INTO public.executie_jurnal_versiune (proiect_id) VALUES (%s)', pg_temp.jr_id('p1')), '42501:-');
  RAISE NOTICE 't_anon_service (2/2) ok: service_role nu executa, nu citeste, nu scrie';
END $t$;
RESET ROLE;

-- ── t_scriere_directa: nicio scriere in afara RPC-urilor ────────────────────────────────────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', 'f1000000-0000-4000-8000-00000000000a', true), set_config('request.jwt.claims', '{"sub":"f1000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p bigint := pg_temp.jr_id('p1');
BEGIN
  PERFORM pg_temp.jr_identitate('f1000000-0000-4000-8000-00000000000a');
  -- marcajul pus de apelant (chiar valoarea statica a RPC-ului) nu ajuta: authenticated nu are niciun drept de scriere pe tabele
  PERFORM set_config('gazpet.executie_jurnal_scriere', 'fn_executie_jurnal_confirma', true);
  PERFORM pg_temp.jr_asteapta('t_scriere insert', format('INSERT INTO public.executie_jurnal_versiune (proiect_id) VALUES (%s)', p), '42501:-');
  PERFORM pg_temp.jr_asteapta('t_scriere update', format('UPDATE public.executie_jurnal_versiune SET activ = false WHERE proiect_id = %s', p), '42501:-');
  PERFORM pg_temp.jr_asteapta('t_scriere update cantitate', 'UPDATE public.executie_jurnal_cantitate SET cantitate = 1', '42501:-');
  PERFORM pg_temp.jr_asteapta('t_scriere delete', format('DELETE FROM public.executie_oferta_deviz WHERE proiect_id = %s', p), '42501:-');
  PERFORM pg_temp.jr_asteapta('t_scriere truncate', 'TRUNCATE public.executie_jurnal_cantitate', '42501:-');
  PERFORM set_config('gazpet.executie_jurnal_scriere', '', true);
  RAISE NOTICE 't_scriere_directa (1/2) ok: owner-ul (authenticated) nu scrie direct nici cu marcajul pus de el';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
DO $t$
DECLARE p bigint := pg_temp.jr_id('p1');
BEGIN
  -- serverul (proprietarul tabelelor), fara marcaj: garda trigger-ului refuza; istoricul nu se sterge
  PERFORM pg_temp.jr_asteapta('t_scriere server update', format('UPDATE public.executie_jurnal_versiune SET activ = false WHERE proiect_id = %s', p), '42501:doar_rpc');
  PERFORM pg_temp.jr_asteapta('t_scriere server update lot', format('UPDATE public.executie_oferta_lot SET accept_motiv = %L WHERE proiect_id = %s', 'x', p), '42501:doar_rpc');
  PERFORM pg_temp.jr_asteapta('t_scriere server delete', format('DELETE FROM public.executie_jurnal_cantitate WHERE versiune_id IN (SELECT id FROM public.executie_jurnal_versiune WHERE proiect_id = %s)', p), '42501:fara_stergere');
  PERFORM pg_temp.jr_asteapta('t_scriere server truncate', 'TRUNCATE public.executie_jurnal_cantitate', '42501:fara_stergere');
  -- marcajul vechi (runda 1: 'jurnal:' || txid) nu mai e recunoscut = doar_rpc
  PERFORM set_config('gazpet.executie_jurnal_scriere', 'jurnal:' || txid_current(), true);
  PERFORM pg_temp.jr_asteapta('t_scriere server marcaj vechi', format('UPDATE public.executie_jurnal_articol SET cod = %L WHERE proiect_id = %s', 'ALT', p), '42501:doar_rpc');
  -- cu marcajul static al RPC-ului (SET LOCAL din corp): tot doar retragerea (activ -> inactiv), nicio alta coloana
  PERFORM set_config('gazpet.executie_jurnal_scriere', 'fn_executie_jurnal_confirma', true);
  PERFORM pg_temp.jr_asteapta('t_scriere server schimbare', format('UPDATE public.executie_jurnal_articol SET cod = %L WHERE proiect_id = %s', 'ALT', p), '42501:doar_retragere');
  PERFORM set_config('gazpet.executie_jurnal_scriere', 'fn_executie_jurnal_oferta_confirma', true);
  PERFORM pg_temp.jr_asteapta('t_scriere server schimbare lot', format('UPDATE public.executie_oferta_lot SET accept_motiv = %L WHERE proiect_id = %s', 'x', p), '42501:doar_retragere');
  PERFORM set_config('gazpet.executie_jurnal_scriere', '', true);
  IF pg_temp.jr_vizibile(p) <> '1/1/1/2/3' OR NOT EXISTS (SELECT 1 FROM public.executie_jurnal_versiune WHERE proiect_id = p AND activ) THEN
    RAISE EXCEPTION 't_scriere_directa FAIL: randurile P1 s-au schimbat (%)', pg_temp.jr_vizibile(p);
  END IF;
  RAISE NOTICE 't_scriere_directa (2/2) ok: serverul fara marcaj: UPDATE = doar_rpc, DELETE / TRUNCATE = fara_stergere; marcajul vechi = doar_rpc; cu marcajul static doar retragerea';
END $t$;

ROLLBACK;
