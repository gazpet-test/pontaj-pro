-- Proba pe CLONA pentru 20270401a (Executie / lucrare: tichetele de santier). O ruleaza sesiunea coordonatoare, DOAR pe clona, NU pe productie.
-- Ordinea pe clona (fiecare pas prin runner-ul oficial, scripts/livrare_migrare.sh, cu plafonul standard):
--   1. aplicarea 20270401a; 2. aceasta proba; 3. revenirea (supabase/revenire/20270401a_executie_tichete_proiect_ROLLBACK.sql; postconditiile
--   ei cer: nimic ramas); 4. re-aplicarea; 5. aceasta proba din nou (acelasi rezultat).
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270401a_executie_tichete_proiect_clona.sql
-- Tot ce scrie e intr-O tranzactie ANULATA la final (ROLLBACK): clona ramane cum era (tabelele tichetelor goale, niciun fisier in bucket),
-- deci revenirea de la pasul 3 trece. ASCII, fara CR / BOM, fara \ir.
-- Apelurile se fac ca utilizator logat (SET LOCAL ROLE authenticated + claim-ul sub), exact ca ecranul; scrieri directe doar ca operator.
-- Conturile sunt alese din datele clonei (nimic creat): owner-ul; un cont cu rol pe lucrare (MP / RTE / RTS / sef de santier, legat prin
-- profiles.employee_id) si cu drept de citire; un cont care vede lucrarea fara rol pe ea; un cont fara drept pe lucrare. Ce nu exista pe
-- clona = NEACOPERIT (nu eroare).
-- Ce dovedeste (orice abatere = EXCEPTION -> ON_ERROR_STOP -> nimic comis):
--   S0 migrarea e cea livrata: cele 26 de functii cu corpurile (md5 fara CR), DEFINER / EXECUTE exact, RLS pe cele 4 tabele, tabelele goale,
--      bucket-ul privat cu limita si tipurile lui.
--   S1 matricea de drepturi: anon / service_role fara EXECUTE; fara cont = TICHET_FARA_CONT; cont fara drept = refuz la citire, deschidere,
--      comentariu (TICHET_NEGASIT, acelasi raspuns ca tichetul inexistent), 0 randuri la SELECT direct si la fisiere; cont care vede = citeste,
--      comenteaza, ataseaza, NU deschide, NU schimba; cont cu rol pe lucrare = deschide si isi gestioneaza tichetul.
--   S2 fluxul ca owner: deschidere + retrimitere (duplicat) + aceeasi cheie cu alta cerere; refuzurile de forma; lista; modificare cu CAS,
--      starea in lucru, cererea fara schimbare; inchidere fara dovada = refuz, cu explicatie = inchis (cine / cand de la server); tichet inchis
--      nu se modifica; redeschidere cu motiv; comentariu idempotent; responsabilul poate gestiona.
--   S3 fisierele: incarcarea in dosarul tichetului (politica Storage), atasarea cu tipul / marimea din Storage, retrimitere, cale straina,
--      fisier lipsa; inchiderea doar cu poza de dovada; fara modificare / stergere din client.
--   S4 istoricul: fiecare schimbare are randul ei (deschis, modificat / stare, inchis, redeschis, atasament), autorul = contul.
--   S5 scrierile directe: INSERT / UPDATE / DELETE pe tabele refuzate pentru authenticated / anon / service_role; operatorul nu sterge istoricul.
-- Iesirea: NOTICE "OK S<n>: ..." / "NEACOPERIT S<n>: ..." si, la final, "PROBA_20270401a_GATA neacoperite=<n>".
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '300s';
SET LOCAL search_path = public, pg_temp;

-- rolul + JWT-ul unui cont (p_rol NULL = inapoi la operator; p_sub NULL = logat fara sub)
CREATE FUNCTION pg_temp.p_ca(p_rol text, p_sub text) RETURNS void LANGUAGE plpgsql AS $h$
BEGIN
  IF p_rol IS NULL THEN
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claims', '', true); PERFORM set_config('request.jwt.claim.sub', '', true);
    RETURN;
  END IF;
  PERFORM set_config('request.jwt.claim.sub', coalesce(p_sub, ''), true);
  PERFORM set_config('request.jwt.claims', CASE WHEN p_sub IS NULL THEN jsonb_build_object('role', p_rol)
                                                ELSE jsonb_build_object('sub', p_sub, 'role', p_rol) END::text, true);
  EXECUTE format('SET LOCAL ROLE %I', p_rol);
END $h$;
-- o expresie jsonb evaluata ca un cont: {"r": valoare} sau {"err": sqlstate, "hint": cod, "msg": mesaj}; refuzul anuleaza doar sub-tranzactia
CREATE FUNCTION pg_temp.p_rpc(p_rol text, p_sub text, p_expr text) RETURNS jsonb LANGUAGE plpgsql AS $h$
DECLARE v jsonb; v_st text; v_h text; v_m text;
BEGIN
  PERFORM pg_temp.p_ca(p_rol, p_sub);
  BEGIN
    EXECUTE 'SELECT to_jsonb(' || p_expr || ')' INTO v;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_st = RETURNED_SQLSTATE, v_h = PG_EXCEPTION_HINT, v_m = MESSAGE_TEXT;
    PERFORM pg_temp.p_ca(NULL, NULL);
    RETURN jsonb_build_object('err', v_st, 'hint', v_h, 'msg', v_m);
  END;
  PERFORM pg_temp.p_ca(NULL, NULL);
  RETURN jsonb_build_object('r', v);
END $h$;
-- o instructiune ca un cont: SQLSTATE-ul ei ('00000' = a trecut) si numarul de randuri (SELECT count -> valoarea; altfel ROW_COUNT)
CREATE FUNCTION pg_temp.p_sql(p_rol text, p_sub text, p_q text) RETURNS text LANGUAGE plpgsql AS $h$
DECLARE v_st text; v_n bigint;
BEGIN
  PERFORM pg_temp.p_ca(p_rol, p_sub);
  BEGIN
    IF p_q ~* '^select count' THEN EXECUTE p_q INTO v_n; ELSE EXECUTE p_q; GET DIAGNOSTICS v_n = ROW_COUNT; END IF;
    v_st := '00000';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_st = RETURNED_SQLSTATE;
    v_n := NULL;
  END;
  PERFORM pg_temp.p_ca(NULL, NULL);
  RETURN v_st || CASE WHEN v_n IS NOT NULL THEN ':' || v_n ELSE '' END;
END $h$;
-- asteptari: rezultat reusit / refuz cu codul dat (HINT)
CREATE FUNCTION pg_temp.p_ok(v jsonb, p_m text) RETURNS jsonb LANGUAGE plpgsql AS $h$
BEGIN
  IF v ? 'err' OR (v #>> '{r,ok}') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'PROBA %: asteptat reusit, primit %', p_m, left(v::text, 300); END IF;
  RETURN v -> 'r';
END $h$;
CREATE FUNCTION pg_temp.p_refuz(v jsonb, p_hint text, p_m text) RETURNS void LANGUAGE plpgsql AS $h$
BEGIN
  IF (v ->> 'hint') IS DISTINCT FROM p_hint THEN RAISE EXCEPTION 'PROBA %: asteptat refuz %, primit %', p_m, p_hint, left(v::text, 300); END IF;
END $h$;
-- dreptul de citire pe lucrare al unui cont (functia de drept a modulului, ca operator cu claim-ul contului)
CREATE FUNCTION pg_temp.p_vede(p_sub uuid, p_proiect bigint) RETURNS boolean LANGUAGE plpgsql AS $h$
DECLARE v boolean;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_sub::text, true);
  v := coalesce(public.fn_executie_nod_drept(p_proiect, false), false);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  RETURN v;
END $h$;
CREATE FUNCTION pg_temp.p_neacoperit(p_m text) RETURNS void LANGUAGE plpgsql AS $h$
BEGIN
  PERFORM set_config('proba.neacoperit', (current_setting('proba.neacoperit')::int + 1)::text, true);
  RAISE NOTICE 'NEACOPERIT %', p_m;
END $h$;
-- fotografia tabelelor tichetelor (pentru "nimic scris")
CREATE FUNCTION pg_temp.p_foto() RETURNS text LANGUAGE sql AS $h$
  SELECT md5(concat_ws('#',
    (SELECT string_agg(to_jsonb(t)::text, ';' ORDER BY t.id) FROM public.executie_tichete t),
    (SELECT string_agg(to_jsonb(c)::text, ';' ORDER BY c.id) FROM public.executie_tichete_comentarii c),
    (SELECT string_agg(to_jsonb(a)::text, ';' ORDER BY a.id) FROM public.executie_tichete_atasamente a),
    (SELECT string_agg(to_jsonb(h)::text, ';' ORDER BY h.id) FROM public.executie_tichete_istoric h)))
$h$;

DO $s0$
DECLARE r record; v_n integer; v_p1 bigint; v_ow uuid; v_rol uuid; v_vw uuid; v_fm uuid;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_executie_tichet_ataseaza(bigint, text, text, text)', 'df4fca98de761a5640bbe5fcfe4ca2e2', true, true),
      ('public.fn_executie_tichet_blocheaza(bigint, bigint)', 'a4705009b86835087d61bc6d9d5e6d6f', false, false),
      ('public.fn_executie_tichet_cale_ok(text)', '9f6925f828916f537d004f4fba06a671', false, false),
      ('public.fn_executie_tichet_comenteaza(bigint, uuid, text)', '488c2e49406d98a20133b046f6ed7bed', true, true),
      ('public.fn_executie_tichet_curata(text)', '3c6b82aa74f81b98236f8e4f68de7e1f', false, false),
      ('public.fn_executie_tichet_data(jsonb)', '605a6a5608fd034986c525ca527d1015', false, false),
      ('public.fn_executie_tichet_deschide(uuid, jsonb)', 'cb210e7cd10818d741c01f23158f53a1', true, true),
      ('public.fn_executie_tichet_detalii(bigint)', '79eaf212535123002c300f10cc8a8275', true, true),
      ('public.fn_executie_tichet_id(jsonb)', 'f164923c3610fc5ccd137a4dc4d76eae', false, false),
      ('public.fn_executie_tichet_inchide(bigint, bigint, text)', '354a29a9dd950d0b93c2a06a381e5b46', true, true),
      ('public.fn_executie_tichet_modifica(bigint, bigint, jsonb)', 'c000cf575d4e40fcb4e30025d1491600', true, true),
      ('public.fn_executie_tichet_negasit()', '194b2a32cb95e3ae63dad7cf97e37dc5', false, false),
      ('public.fn_executie_tichet_obiect_permis(text)', '619ec7814bad4042f747bad53e0cce43', true, true),
      ('public.fn_executie_tichet_poate_deschide(bigint)', '98cb878ce32e2d4b398a96cdd13c1da4', true, false),
      ('public.fn_executie_tichet_poate_gestiona(bigint)', 'ae23eec1718acbb9699ebb05650ef55b', true, false),
      ('public.fn_executie_tichet_redeschide(bigint, bigint, text)', '5226610b41632892b3d233ac1fabd750', true, true),
      ('public.fn_executie_tichet_refuz(text, text, text, jsonb)', '821af67ff6290ae0246bb1b401a9186a', false, false),
      ('public.fn_executie_tichet_text_lung_ok(text, integer)', 'bf6b576090fd08112211c31d914def53', false, false),
      ('public.fn_executie_tichet_text_ok(text, integer)', '5d4aaf91c48c547d169e44a27244af7b', false, false),
      ('public.fn_executie_tichet_valideaza(jsonb, boolean)', 'b7bd3beecfa1933bb7369e0deb21d06e', false, false),
      ('public.fn_executie_tichete_lista(bigint)', 'b3c530b3c800acf66b9aae6431115f37', true, true),
      ('public.trg_executie_tichet_atasament_istoric()', '5d058f3277d683a806b4c63b24920970', false, false),
      ('public.trg_executie_tichet_autor()', 'fa69ad1b42c3615690fa0444ce43878d', false, false),
      ('public.trg_executie_tichet_doar_adaugare()', 'deacfea2a1a2feac9be91e60e2ce3d6d', false, false),
      ('public.trg_executie_tichet_garda()', '37241cddab6ada8db92734e806d7b6d7', false, false),
      ('public.trg_executie_tichet_istoric()', 'b4e3e25e0bc813def585088b224664c8', false, false)
    ) v(s, m, definer, client) LOOP
    IF to_regprocedure(r.s) IS NULL
       OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure(r.s)) IS DISTINCT FROM r.m
       OR (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = to_regprocedure(r.s)) IS DISTINCT FROM r.definer
       OR has_function_privilege('anon', r.s, 'EXECUTE') OR has_function_privilege('service_role', r.s, 'EXECUTE')
       OR has_function_privilege('authenticated', r.s, 'EXECUTE') IS DISTINCT FROM r.client THEN
      RAISE EXCEPTION 'PROBA S0: % nu e cea livrata (corp / DEFINER / EXECUTE)', r.s;
    END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
     AND (p.proname LIKE 'fn\_executie\_tichet%' OR p.proname LIKE 'trg\_executie\_tichet%');
  IF v_n <> 26 THEN RAISE EXCEPTION 'PROBA S0: % functii ale tichetelor (asteptat 26)', v_n; END IF;
  SELECT count(*) INTO v_n FROM pg_class c WHERE c.oid IN ('public.executie_tichete'::regclass, 'public.executie_tichete_comentarii'::regclass,
      'public.executie_tichete_atasamente'::regclass, 'public.executie_tichete_istoric'::regclass) AND c.relrowsecurity;
  IF v_n <> 4 OR has_table_privilege('authenticated', 'public.executie_tichete', 'INSERT') OR has_table_privilege('authenticated', 'public.executie_tichete', 'UPDATE')
     OR has_table_privilege('anon', 'public.executie_tichete', 'SELECT') OR has_table_privilege('service_role', 'public.executie_tichete_istoric', 'SELECT') THEN
    RAISE EXCEPTION 'PROBA S0: RLS / drepturile tabelelor nu sunt cele livrate';
  END IF;
  IF EXISTS (SELECT 1 FROM public.executie_tichete) OR EXISTS (SELECT 1 FROM public.executie_tichete_istoric)
     OR EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'executie-tichete') THEN
    RAISE EXCEPTION 'PROBA S0: tabelele / bucket-ul tichetelor nu sunt goale pe clona (de rulat imediat dupa aplicare)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = 'executie-tichete' AND b.public IS FALSE AND b.file_size_limit = 10485760
                   AND b.allowed_mime_types = ARRAY['image/jpeg', 'application/pdf']) THEN
    RAISE EXCEPTION 'PROBA S0: bucket-ul executie-tichete nu are forma livrata';
  END IF;
  PERFORM set_config('proba.neacoperit', '0', true);
  SELECT p.id INTO v_ow FROM public.profiles p WHERE p.is_owner IS TRUE ORDER BY p.id LIMIT 1;
  IF v_ow IS NULL THEN RAISE EXCEPTION 'PROBA S0: niciun owner pe clona'; END IF;
  -- lucrarea probei: prima care are un cont cu rol pe ea (si drept de citire); altfel prima lucrare
  SELECT q.pid, q.uid INTO v_p1, v_rol FROM (
    SELECT e.id AS pid, p.id AS uid FROM public.executie_proiecte e
      JOIN public.profiles p ON p.employee_id IS NOT NULL AND p.is_owner IS NOT TRUE
       AND p.employee_id::bigint IN (e.mp_employee_id::bigint, e.rte_employee_id::bigint, e.rts_employee_id::bigint, e.sef_santier_employee_id::bigint)
     ORDER BY e.id, p.id LIMIT 200) q
   WHERE pg_temp.p_vede(q.uid, q.pid) LIMIT 1;
  IF v_p1 IS NULL THEN SELECT min(e.id) INTO v_p1 FROM public.executie_proiecte e; END IF;
  IF v_p1 IS NULL THEN RAISE EXCEPTION 'PROBA S0: nicio lucrare pe clona'; END IF;
  -- un cont care vede lucrarea fara rol pe ea (de preferat legat de un angajat activ: e si responsabilul probei) si unul care nu o vede
  SELECT q.id INTO v_vw FROM (
    SELECT p.id, p.employee_id FROM public.profiles p JOIN public.executie_proiecte e ON e.id = v_p1
     WHERE p.is_owner IS NOT TRUE AND EXISTS (SELECT 1 FROM public.user_module_access u WHERE u.profile_id = p.id AND u.module = 'executie')
       AND (p.employee_id IS NULL OR p.employee_id::bigint NOT IN (coalesce(e.mp_employee_id, 0)::bigint, coalesce(e.rte_employee_id, 0)::bigint,
                                                                  coalesce(e.rts_employee_id, 0)::bigint, coalesce(e.sef_santier_employee_id, 0)::bigint))
     ORDER BY (EXISTS (SELECT 1 FROM public.employees em WHERE em.id = p.employee_id AND em.active IS TRUE)) DESC, p.id LIMIT 200) q
   WHERE pg_temp.p_vede(q.id, v_p1) LIMIT 1;
  SELECT q.id INTO v_fm FROM (SELECT p.id FROM public.profiles p WHERE p.is_owner IS NOT TRUE ORDER BY p.id LIMIT 500) q
   WHERE NOT pg_temp.p_vede(q.id, v_p1) LIMIT 1;
  PERFORM set_config('proba.owner', v_ow::text, true);
  PERFORM set_config('proba.p1', v_p1::text, true);
  PERFORM set_config('proba.rol', coalesce(v_rol::text, ''), true);
  PERFORM set_config('proba.vw', coalesce(v_vw::text, ''), true);
  PERFORM set_config('proba.fm', coalesce(v_fm::text, ''), true);
  RAISE NOTICE 'OK S0: migrarea livrata (26 de functii, RLS, drepturi, bucket); lucrarea probei = %, cont cu rol: %, cont care vede: %, cont fara drept: %',
    v_p1, v_rol IS NOT NULL, v_vw IS NOT NULL, v_fm IS NOT NULL;
END $s0$;

-- S1 + S2 + S3 + S4 + S5: un singur bloc (aceleasi variabile)
DO $flux$
DECLARE ow text := current_setting('proba.owner'); p1 bigint := current_setting('proba.p1')::bigint;
        rol text := nullif(current_setting('proba.rol'), ''); vw text := nullif(current_setting('proba.vw'), ''); fm text := nullif(current_setting('proba.fm'), '');
        k1 uuid := gen_random_uuid(); d1 jsonb; v jsonb; t1 bigint; t2 bigint; ver bigint; f text; v_cale text;
        tr_alt bigint; emp_vw integer; emp_inactiv integer; st text; act text[];
BEGIN
  d1 := jsonb_build_object('proiect_id', p1, 'tip', 'drum_blocat', 'titlu', 'PROBA drum blocat', 'urgenta', 'urgenta',
                           'descriere', 'Proba pe clona, anulata la final.', 'termen', to_char(current_date + 3, 'YYYY-MM-DD'));
  -- -- S1a: fara EXECUTE / fara cont --
  f := pg_temp.p_foto();
  IF (pg_temp.p_rpc('anon', NULL, format('public.fn_executie_tichet_deschide(%L::uuid, %L::jsonb)', k1, d1)) ->> 'err') IS DISTINCT FROM '42501'
     OR (pg_temp.p_rpc('anon', NULL, format('public.fn_executie_tichete_lista(%s)', p1)) ->> 'err') IS DISTINCT FROM '42501'
     OR (pg_temp.p_rpc('service_role', NULL, format('public.fn_executie_tichete_lista(%s)', p1)) ->> 'err') IS DISTINCT FROM '42501' THEN
    RAISE EXCEPTION 'PROBA S1: anon / service_role au EXECUTE';
  END IF;
  PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', NULL, format('public.fn_executie_tichet_deschide(%L::uuid, %L::jsonb)', k1, d1)), 'TICHET_FARA_CONT', 'S1 fara cont');
  IF pg_temp.p_foto() IS DISTINCT FROM f THEN RAISE EXCEPTION 'PROBA S1: un refuz a scris ceva'; END IF;
  RAISE NOTICE 'OK S1a: anon / service_role fara EXECUTE, fara cont = TICHET_FARA_CONT, nimic scris';

  -- -- S2: fluxul ca owner --
  v := pg_temp.p_ok(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_deschide(%L::uuid, %L::jsonb)', k1, d1)), 'S2 deschidere');
  t1 := (v ->> 'id')::bigint;
  IF (v ->> 'duplicat')::boolean OR (v ->> 'versiune')::int <> 1 THEN RAISE EXCEPTION 'PROBA S2: deschiderea %', v; END IF;
  v := pg_temp.p_ok(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_deschide(%L::uuid, %L::jsonb)', k1, d1)), 'S2 retrimitere');
  IF (v ->> 'id')::bigint IS DISTINCT FROM t1 OR NOT (v ->> 'duplicat')::boolean THEN RAISE EXCEPTION 'PROBA S2: retrimiterea %', v; END IF;
  f := pg_temp.p_foto();
  PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_deschide(%L::uuid, %L::jsonb)', k1, d1 || '{"titlu": "Alt titlu"}')),
    'TICHET_CHEIE_FOLOSITA', 'S2 aceeasi cheie, alta cerere');
  PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_deschide(%L::uuid, %L::jsonb)', gen_random_uuid(), d1 || '{"titlu": "Doua  spatii"}')),
    'TICHET_CAMP_INVALID', 'S2 titlu cu doua spatii');
  PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_deschide(%L::uuid, %L::jsonb)', gen_random_uuid(), d1 || '{"x": 1}')),
    'TICHET_CERERE_INVALIDA', 'S2 camp necunoscut');
  PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_deschide(%L::uuid, %L::jsonb)', gen_random_uuid(), d1 || '{"tip": "incendiu"}')),
    'TICHET_CAMP_INVALID', 'S2 tip necunoscut');
  PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_deschide(%L::uuid, %L::jsonb)', gen_random_uuid(), d1 || '{"termen": "2027-02-30"}')),
    'TICHET_CAMP_INVALID', 'S2 termen inexistent');
  SELECT t.id INTO tr_alt FROM public.executie_tronsoane t WHERE t.proiect_id <> p1 ORDER BY t.id LIMIT 1;
  IF tr_alt IS NOT NULL THEN
    PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_deschide(%L::uuid, %L::jsonb)', gen_random_uuid(),
      d1 || jsonb_build_object('tronson_id', tr_alt))), 'TICHET_TRONSON', 'S2 tronsonul altei lucrari');
  ELSE PERFORM pg_temp.p_neacoperit('S2: nicio lucrare cu tronsoane in afara celei a probei (tronsonul strain)'); END IF;
  SELECT e.id INTO emp_inactiv FROM public.employees e WHERE e.active IS NOT TRUE ORDER BY e.id LIMIT 1;
  IF emp_inactiv IS NOT NULL THEN
    PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_deschide(%L::uuid, %L::jsonb)', gen_random_uuid(),
      d1 || jsonb_build_object('responsabil_employee_id', emp_inactiv))), 'TICHET_RESPONSABIL', 'S2 responsabil inactiv');
  ELSE PERFORM pg_temp.p_neacoperit('S2: niciun angajat inactiv pe clona'); END IF;
  IF pg_temp.p_foto() IS DISTINCT FROM f THEN RAISE EXCEPTION 'PROBA S2: refuzurile de forma au scris ceva'; END IF;
  v := pg_temp.p_ok(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichete_lista(%s)', p1)), 'S2 lista');
  IF NOT (v ->> 'poate_deschide')::boolean OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v -> 'tichete') x(t)
       WHERE (x.t ->> 'id')::bigint = t1 AND x.t ->> 'urgenta' = 'urgenta' AND x.t ->> 'stare' = 'deschis' AND (x.t ->> 'poate_gestiona')::boolean) THEN
    RAISE EXCEPTION 'PROBA S2: lista owner-ului nu arata tichetul %', left(v::text, 300);
  END IF;
  v := pg_temp.p_ok(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_modifica(%s, 1, %L::jsonb)', t1, '{"stare": "in_lucru", "titlu": "PROBA drum inundat"}')), 'S2 modificare');
  IF (v ->> 'versiune')::int <> 2 THEN RAISE EXCEPTION 'PROBA S2: versiunea dupa modificare %', v; END IF;
  f := pg_temp.p_foto();
  PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_modifica(%s, 1, %L::jsonb)', t1, '{"urgenta": "normala"}')), 'TICHET_VERSIUNE', 'S2 versiune veche');
  PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_modifica(%s, 2, %L::jsonb)', t1, '{"stare": "inchis"}')), 'TICHET_CAMP_INVALID', 'S2 inchidere prin modificare');
  v := pg_temp.p_ok(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_modifica(%s, 2, %L::jsonb)', t1, '{"stare": "in_lucru"}')), 'S2 fara schimbare');
  IF NOT (v ->> 'neschimbat')::boolean OR (v ->> 'versiune')::int <> 2 THEN RAISE EXCEPTION 'PROBA S2: cererea fara schimbare %', v; END IF;
  PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_inchide(%s, 2, NULL)', t1)), 'TICHET_INCHIDERE_FARA_DOVADA', 'S2 inchidere fara dovada');
  PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_inchide(%s, 2, %L)', t1, '   ')), 'TICHET_INCHIDERE_FARA_DOVADA', 'S2 inchidere cu spatii');
  IF pg_temp.p_foto() IS DISTINCT FROM f THEN RAISE EXCEPTION 'PROBA S2: refuzurile modificarii / inchiderii au scris ceva'; END IF;
  v := pg_temp.p_ok(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_inchide(%s, 2, %L)', t1, 'Drum eliberat de echipa.')), 'S2 inchidere');
  IF (v ->> 'versiune')::int <> 3 OR NOT EXISTS (SELECT 1 FROM public.executie_tichete t WHERE t.id = t1 AND t.stare = 'inchis' AND t.inchis_de = ow::uuid
       AND t.inchis_la IS NOT NULL AND t.inchidere_explicatie = 'Drum eliberat de echipa.' AND t.inchidere_dovezi = 0) THEN
    RAISE EXCEPTION 'PROBA S2: tichetul inchis nu are cine / cand / explicatia';
  END IF;
  PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_modifica(%s, 3, %L::jsonb)', t1, '{"urgenta": "normala"}')), 'TICHET_INCHIS', 'S2 modificarea unui tichet inchis');
  PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_redeschide(%s, 3, %L)', t1, '')), 'TICHET_REDESCHIDERE_FARA_MOTIV', 'S2 redeschidere fara motiv');
  v := pg_temp.p_ok(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_redeschide(%s, 3, %L)', t1, 'S-a inundat din nou.')), 'S2 redeschidere');
  IF NOT EXISTS (SELECT 1 FROM public.executie_tichete t WHERE t.id = t1 AND t.stare = 'deschis' AND t.nr_redeschideri = 1 AND t.inchis_de IS NULL
                   AND t.inchidere_explicatie IS NULL AND t.redeschidere_motiv = 'S-a inundat din nou.' AND t.versiune = 4) THEN
    RAISE EXCEPTION 'PROBA S2: redeschiderea nu a lasat starea asteptata';
  END IF;
  v := pg_temp.p_ok(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_comenteaza(%s, %L::uuid, %L)', t1, k1, 'Comentariu de proba')), 'S2 comentariu');
  v := pg_temp.p_ok(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_comenteaza(%s, %L::uuid, %L)', t1, k1, 'Comentariu de proba')), 'S2 comentariu retrimis');
  IF NOT (v ->> 'duplicat')::boolean THEN RAISE EXCEPTION 'PROBA S2: comentariul retrimis nu e duplicat'; END IF;
  PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_comenteaza(%s, %L::uuid, %L)', t1, k1, 'Alt text')), 'TICHET_CHEIE_FOLOSITA', 'S2 comentariu: aceeasi cheie, alt text');
  RAISE NOTICE 'OK S2: flux owner (deschidere idempotenta, refuzuri de forma, lista, CAS, inchidere cu explicatie, tichet inchis blocat, redeschidere, comentariu idempotent)';

  -- -- S1b: contul fara drept pe lucrare --
  IF fm IS NOT NULL THEN
    f := pg_temp.p_foto();
    PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', fm, format('public.fn_executie_tichete_lista(%s)', p1)), 'TICHET_FARA_DREPT', 'S1 fara drept: lista');
    PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', fm, format('public.fn_executie_tichet_detalii(%s)', t1)), 'TICHET_NEGASIT', 'S1 fara drept: detalii');
    PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', fm, format('public.fn_executie_tichet_detalii(%s)', t1 + 100000000)), 'TICHET_NEGASIT', 'S1 tichet inexistent');
    PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', fm, format('public.fn_executie_tichet_comenteaza(%s, %L::uuid, %L)', t1, gen_random_uuid(), 'x')), 'TICHET_NEGASIT', 'S1 fara drept: comentariu');
    PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', fm, format('public.fn_executie_tichet_deschide(%L::uuid, %L::jsonb)', gen_random_uuid(), d1)), 'TICHET_FARA_DREPT', 'S1 fara drept: deschidere');
    PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', fm, format('public.fn_executie_tichet_modifica(%s, 4, %L::jsonb)', t1, '{"urgenta": "normala"}')), 'TICHET_NEGASIT', 'S1 fara drept: modificare');
    IF pg_temp.p_sql('authenticated', fm, format('SELECT count(*) FROM public.executie_tichete WHERE id = %s', t1)) <> '00000:0'
       OR pg_temp.p_sql('authenticated', fm, format('SELECT count(*) FROM public.executie_tichete_istoric WHERE tichet_id = %s', t1)) <> '00000:0' THEN
      RAISE EXCEPTION 'PROBA S1: contul fara drept vede randuri prin SELECT direct';
    END IF;
    IF pg_temp.p_foto() IS DISTINCT FROM f THEN RAISE EXCEPTION 'PROBA S1: refuzurile contului fara drept au scris ceva'; END IF;
    RAISE NOTICE 'OK S1b: contul fara drept pe lucrare: lista / detalii / comentariu / deschidere / modificare refuzate, 0 randuri directe';
  ELSE PERFORM pg_temp.p_neacoperit('S1b: niciun cont fara drept pe lucrarea probei'); END IF;

  -- -- S1c: contul care vede lucrarea, fara rol pe ea --
  IF vw IS NOT NULL THEN
    v := pg_temp.p_ok(pg_temp.p_rpc('authenticated', vw, format('public.fn_executie_tichete_lista(%s)', p1)), 'S1 vede: lista');
    IF (v ->> 'poate_deschide')::boolean OR EXISTS (SELECT 1 FROM jsonb_array_elements(v -> 'tichete') x(t) WHERE (x.t ->> 'id')::bigint = t1 AND (x.t ->> 'poate_gestiona')::boolean) THEN
      RAISE EXCEPTION 'PROBA S1: contul care doar vede apare ca putand deschide / gestiona';
    END IF;
    f := pg_temp.p_foto();
    PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', vw, format('public.fn_executie_tichet_deschide(%L::uuid, %L::jsonb)', gen_random_uuid(), d1)), 'TICHET_FARA_DREPT', 'S1 vede: deschidere');
    PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', vw, format('public.fn_executie_tichet_modifica(%s, 4, %L::jsonb)', t1, '{"urgenta": "normala"}')), 'TICHET_FARA_DREPT', 'S1 vede: modificare');
    PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', vw, format('public.fn_executie_tichet_inchide(%s, 4, %L)', t1, 'x')), 'TICHET_FARA_DREPT', 'S1 vede: inchidere');
    IF pg_temp.p_foto() IS DISTINCT FROM f THEN RAISE EXCEPTION 'PROBA S1: refuzurile contului care vede au scris ceva'; END IF;
    PERFORM pg_temp.p_ok(pg_temp.p_rpc('authenticated', vw, format('public.fn_executie_tichet_comenteaza(%s, %L::uuid, %L)', t1, gen_random_uuid(), 'Confirm de pe teren')), 'S1 vede: comentariu');
    -- responsabilul: owner-ul il numeste pe contul care vede (daca e legat de un angajat activ); atunci il poate gestiona
    SELECT p.employee_id INTO emp_vw FROM public.profiles p JOIN public.employees e ON e.id = p.employee_id AND e.active IS TRUE WHERE p.id = vw::uuid;
    IF emp_vw IS NOT NULL THEN
      PERFORM pg_temp.p_ok(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_modifica(%s, 4, %L::jsonb)', t1, jsonb_build_object('responsabil_employee_id', emp_vw))), 'S1 responsabil numit');
      v := pg_temp.p_ok(pg_temp.p_rpc('authenticated', vw, format('public.fn_executie_tichet_modifica(%s, 5, %L::jsonb)', t1, '{"stare": "in_lucru"}')), 'S1 responsabilul schimba starea');
      IF (v ->> 'versiune')::int <> 6 THEN RAISE EXCEPTION 'PROBA S1: responsabilul %', v; END IF;
      RAISE NOTICE 'OK S1c: contul care vede: lista fara drepturi de gestiune, deschidere / modificare / inchidere refuzate, comentariu permis; ca responsabil poate schimba starea';
    ELSE
      RAISE NOTICE 'OK S1c: contul care vede: lista fara drepturi de gestiune, deschidere / modificare / inchidere refuzate, comentariu permis';
      PERFORM pg_temp.p_neacoperit('S1c: contul care vede nu e legat de un angajat activ (ramura responsabilului)');
    END IF;
  ELSE PERFORM pg_temp.p_neacoperit('S1c: niciun cont care vede lucrarea fara rol pe ea'); END IF;

  -- -- S1d: contul cu rol pe lucrare (MP / RTE / RTS / sef de santier) --
  IF rol IS NOT NULL THEN
    v := pg_temp.p_ok(pg_temp.p_rpc('authenticated', rol, format('public.fn_executie_tichet_deschide(%L::uuid, %L::jsonb)', gen_random_uuid(),
      d1 || '{"tip": "utilaj_defect", "titlu": "PROBA excavator defect", "urgenta": "normala"}')), 'S1 rol: deschidere');
    t2 := (v ->> 'id')::bigint;
    PERFORM pg_temp.p_ok(pg_temp.p_rpc('authenticated', rol, format('public.fn_executie_tichet_inchide(%s, 1, %L)', t2, 'Reparat pe loc.')), 'S1 rol: inchide ce a deschis');
    RAISE NOTICE 'OK S1d: contul cu rol pe lucrare deschide si isi inchide tichetul';
  ELSE PERFORM pg_temp.p_neacoperit('S1d: niciun cont legat de MP / RTE / RTS / seful de santier al unei lucrari, cu drept de citire'); END IF;

  -- -- S3: fisierele --
  SELECT t.versiune INTO ver FROM public.executie_tichete t WHERE t.id = t1;
  v_cale := p1 || '/' || t1 || '/' || gen_random_uuid() || '.jpg';
  st := pg_temp.p_sql('authenticated', ow, format('INSERT INTO storage.objects (bucket_id, name, owner_id, metadata) VALUES (%L, %L, %L, %L::jsonb)',
          'executie-tichete', v_cale, ow, '{"mimetype": "image/jpeg", "size": 1234}'));
  IF st <> '00000:1' THEN
    -- incarcarea ca utilizator nu merge prin SQL pe aceasta clona (trigger-e interne ale Storage): fisierul il pune operatorul, politica ramane neacoperita
    PERFORM pg_temp.p_neacoperit('S3: incarcarea ca utilizator prin SQL (' || st || '); fisierul pus de operator');
    INSERT INTO storage.objects (bucket_id, name, owner_id, metadata) VALUES ('executie-tichete', v_cale, ow, '{"mimetype": "image/jpeg", "size": 1234}');
  END IF;
  IF fm IS NOT NULL AND pg_temp.p_sql('authenticated', fm, format('INSERT INTO storage.objects (bucket_id, name, owner_id, metadata) VALUES (%L, %L, %L, %L::jsonb)',
          'executie-tichete', p1 || '/' || t1 || '/' || gen_random_uuid() || '.jpg', fm, '{"mimetype": "image/jpeg", "size": 1}')) NOT LIKE '42501%' THEN
    RAISE EXCEPTION 'PROBA S3: contul fara drept a putut incarca in dosarul tichetului';
  END IF;
  IF pg_temp.p_sql('anon', NULL, 'SELECT count(*) FROM storage.objects WHERE bucket_id = ''executie-tichete''') <> '00000:0'
     OR (fm IS NOT NULL AND pg_temp.p_sql('authenticated', fm, 'SELECT count(*) FROM storage.objects WHERE bucket_id = ''executie-tichete''') <> '00000:0')
     OR pg_temp.p_sql('authenticated', ow, format('SELECT count(*) FROM storage.objects WHERE bucket_id = ''executie-tichete'' AND name = %L', v_cale)) <> '00000:1' THEN
    RAISE EXCEPTION 'PROBA S3: citirea fisierelor nu urmeaza dreptul pe tichet';
  END IF;
  IF pg_temp.p_sql('authenticated', ow, format('UPDATE storage.objects SET name = name || ''x'' WHERE bucket_id = ''executie-tichete'' AND name = %L', v_cale)) <> '00000:0' THEN
    RAISE EXCEPTION 'PROBA S3: un fisier al tichetului a putut fi modificat din client';
  END IF;
  PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_ataseaza(%s, %L, %L, %L)', t1, p1 || '/' || t1 || '/' || gen_random_uuid() || '.jpg', 'x.jpg', 'poza')),
    'TICHET_FISIER_LIPSA', 'S3 fisier lipsa');
  PERFORM pg_temp.p_refuz(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_ataseaza(%s, %L, %L, %L)', t1, p1 || '/' || (t1 + 1) || '/' || gen_random_uuid() || '.jpg', 'x.jpg', 'poza')),
    'TICHET_CALE', 'S3 calea altui tichet');
  v := pg_temp.p_ok(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_ataseaza(%s, %L, %L, %L)', t1, v_cale, 'dovada drum.jpg', 'dovada')), 'S3 atasare');
  v := pg_temp.p_ok(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_ataseaza(%s, %L, %L, %L)', t1, v_cale, 'dovada drum.jpg', 'dovada')), 'S3 atasare retrimisa');
  IF NOT (v ->> 'duplicat')::boolean OR NOT EXISTS (SELECT 1 FROM public.executie_tichete_atasamente a WHERE a.cale = v_cale AND a.marime = 1234
       AND a.tip_mime = 'image/jpeg' AND a.incarcat_de = ow::uuid) THEN
    RAISE EXCEPTION 'PROBA S3: atasamentul nu are tipul / marimea din Storage sau retrimiterea nu e duplicat';
  END IF;
  v := pg_temp.p_ok(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_inchide(%s, %s, NULL)', t1, ver)), 'S3 inchidere doar cu dovada');
  IF NOT EXISTS (SELECT 1 FROM public.executie_tichete t WHERE t.id = t1 AND t.stare = 'inchis' AND t.inchidere_dovezi = 1 AND t.inchidere_explicatie IS NULL) THEN
    RAISE EXCEPTION 'PROBA S3: inchiderea cu dovada nu a numarat poza';
  END IF;
  RAISE NOTICE 'OK S3: fisierele (incarcare in dosarul tichetului, citire dupa drept, fara modificare, atasare cu tipul / marimea din Storage, inchidere cu dovada)';

  -- -- S4: istoricul --
  SELECT array_agg(h.actiune ORDER BY h.id) INTO act FROM public.executie_tichete_istoric h WHERE h.tichet_id = t1;
  IF act[1] IS DISTINCT FROM 'deschis' OR NOT ('stare' = ANY (act)) OR NOT ('inchis' = ANY (act)) OR NOT ('redeschis' = ANY (act))
     OR NOT ('atasament' = ANY (act)) OR act[array_length(act, 1)] IS DISTINCT FROM 'inchis'
     OR EXISTS (SELECT 1 FROM public.executie_tichete_istoric h WHERE h.tichet_id = t1 AND h.autor IS NULL) THEN
    RAISE EXCEPTION 'PROBA S4: istoricul %', act;
  END IF;
  v := pg_temp.p_ok(pg_temp.p_rpc('authenticated', ow, format('public.fn_executie_tichet_detalii(%s)', t1)), 'S4 detalii');
  IF (v ->> 'istoric_total')::int <> array_length(act, 1) OR (v ->> 'atasamente_total')::int <> 1 OR (v ->> 'comentarii_total')::int < 1 THEN
    RAISE EXCEPTION 'PROBA S4: detaliile nu numara istoricul / atasamentele / comentariile';
  END IF;
  RAISE NOTICE 'OK S4: istoricul (% randuri: %)', array_length(act, 1), array_to_string(act, ', ');

  -- -- S5: scrierile directe --
  FOREACH st IN ARRAY ARRAY['authenticated', 'anon', 'service_role'] LOOP
    IF pg_temp.p_sql(st, ow, format('UPDATE public.executie_tichete SET titlu = ''x'' WHERE id = %s', t1)) NOT LIKE '42501%'
       OR pg_temp.p_sql(st, ow, format('DELETE FROM public.executie_tichete_istoric WHERE tichet_id = %s', t1)) NOT LIKE '42501%'
       OR pg_temp.p_sql(st, ow, format('INSERT INTO public.executie_tichete_comentarii (tichet_id, proiect_id, text, autor, cheie) VALUES (%s, %s, ''x'', %L, gen_random_uuid())', t1, p1, ow)) NOT LIKE '42501%' THEN
      RAISE EXCEPTION 'PROBA S5: scriere directa permisa pentru %', st;
    END IF;
  END LOOP;
  IF pg_temp.p_sql(NULL, NULL, format('DELETE FROM public.executie_tichete_istoric WHERE tichet_id = %s', t1)) NOT LIKE '42501%'
     OR pg_temp.p_sql(NULL, NULL, format('UPDATE public.executie_tichete SET titlu = ''x'' WHERE id = %s', t1)) NOT LIKE '42501%' THEN
    RAISE EXCEPTION 'PROBA S5: operatorul a putut sterge istoricul / modifica un tichet fara cont';
  END IF;
  RAISE NOTICE 'OK S5: scrierile directe refuzate (authenticated / anon / service_role; operatorul nu sterge istoricul si nu scrie fara cont)';
END $flux$;

SELECT 'PROBA_20270401a_GATA neacoperite=' || current_setting('proba.neacoperit') AS rezultat;
ROLLBACK;
