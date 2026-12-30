-- Proba pe CLONA pentru 20270328a (Executie / fila "Echipe": planul saptamanal). O ruleaza sesiunea coordonatoare, DOAR pe clona, NU pe productie.
-- Ordinea pe clona (fiecare pas prin runner-ul oficial, scripts/livrare_migrare.sh, cu plafonul standard):
--   1. aplicarea 20270328a; 2. aceasta proba; 3. proba de concurenta (20270328a_executie_plan_echipe_concurenta.sh);
--   4. revenirea (supabase/revenire/20270328a_executie_plan_echipe_ROLLBACK.sql; postconditiile ei cer: nimic ramas);
--   5. re-aplicarea; 6. aceasta proba din nou (acelasi rezultat).
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270328a_executie_plan_echipe_clona.sql
-- Tot ce scrie e intr-O tranzactie ANULATA la final (ROLLBACK): clona ramane cum era (jurnalul planului e doar-adaugare; nimic din el nu se
-- comite, deci revenirea de la pasul 4 gaseste tabelele goale). ASCII, fara CR / BOM, fara \ir.
-- Apelurile se fac ca utilizator logat (SET LOCAL ROLE authenticated + claim-ul sub), exact ca ecranul; seminte directe doar ca operator.
-- "Azi" = fn_executie_plan_azi() (ora Romaniei, reala); saptamanile probei sunt calculate din ea (viitoare, la 5-8 saptamani distanta).
-- Ce dovedeste (orice abatere = EXCEPTION -> ON_ERROR_STOP -> nimic comis):
--   S0 migrarea e cea livrata: cele 14 functii cu corpurile (md5 fara CR) din migrare, DEFINER doar cele 3 RPC-uri, EXECUTE doar authenticated
--      pe ele, RLS pe cele 6 tabele, operatiile fara drept de citire; saptamanile probei goale.
--   S1 matricea de drepturi: anon / service_role = 42501 pe toate 3 RPC-urile; authenticated fara cont (claim gol) = PLAN_FARA_CONT;
--      cont fara drept pe proiect (uuid fara profil) = PLAN_FARA_DREPT (citire si scriere); viewer (daca exista pe clona) = citeste, nu scrie;
--      INSERT / UPDATE / DELETE direct ca authenticated = 42501; SELECT direct fara drept = 0 randuri (RLS).
--   S2 salvare + retrimitere: aceeasi cheie si acelasi continut = deja:true, aceeasi versiune, nimic in plus; aceeasi cheie cu alt continut =
--      PLAN_CHEIE_ALT_CONTINUT; versiune veche cu alta cheie = PLAN_VERSIUNE; o resursa de doua ori in aceeasi zi = PLAN_RESURSA_DE_DOUA_ORI;
--      schimbul reciproc a doi oameni intre doua echipe, in aceeasi zi, intr-un apel = 2 mutari (versiunea 2).
--   S2b jurnalul pastreaza inainte / dupa (sarcina saptamanii, sarcina pe zi); RLS pe randuri EXISTENTE: pe cele 5 tabele citibile owner-ul
--      vede randurile proiectului, un cont fara drept vede 0.
--   S3 trecutul: saptamana incheiata = PLAN_SAPTAMANA_TRECUTA; in saptamana curenta (daca azi nu e luni) planul de luni, scris direct ca
--      operator, nu se poate scoate (PLAN_ZI_TRECUTA), iar o alocare pe azi se adauga pastrandu-l; sarcina saptamanii schimbata / stearsa fara
--      fixarea zilelor trecute = PLAN_ZI_TRECUTA, cu ele fixate = acceptata; o echipa noua incepe azi.
--   S4 copierea intr-o saptamana goala (echipele + alocarile mutate cu 7 zile); a doua copiere in aceeasi tinta = PLAN_TINTA_NEGOALA;
--      retrimiterea unei copieri comise dupa golirea sursei = deja (acelasi rezultat), cu cheie noua = PLAN_SURSA_GOALA.
--   "Nimic schimbat" = aceeasi fotografie completa a celor 6 tabele (toate coloanele si randurile, inclusiv operatiile si jurnalul).
--   S5 date sensibile absente: raspunsul citirii (cu pana la 200 de oameni si 100 de utilaje candidati) nu are chei de CNP / salariu /
--      observatii / diagnostic / documente / motiv; semnalele au DOAR cheile declarate; CNP-urile candidatilor nu apar in text.
--   S6 300 de mutari intr-un apel (cronometrate in baza; refuz peste 2 s - criteriul analizei e "sub 2 s cap-coada", deci timpul din baza
--      trebuie sa fie mult sub; masuratoarea cap-coada, prin retea, se face dupa deploy, din ecran) + eroare la ULTIMA mutare (resursa inexistenta) = zero
--      modificari + eroare FORTATA la ultima scriere (CHECK temporar pe ultima resursa) = zero modificari (nici echipa noua, nici jurnalul).
--   S7 plafonul: 2.101 alocari = PLAN_PREA_MULTE_ALOCARI; 2.100 acceptate (daca clona are >= 300 de oameni + utilaje; altfel NEACOPERIT).
--   S8 jurnalul si operatiile: doar adaugare (UPDATE / DELETE / TRUNCATE refuzate si pentru operator); un rand de jurnal pe operatie.
--   S9 alt proiect (daca clona are al doilea proiect): acelasi om, aceeasi zi pe proiectul 2 = PERMIS; citirea proiectului 1 il semnaleaza
--      alt_proiect (avertisment), cu numele proiectului 2 (owner-ul il poate citi). Ascunderea numelui fata de un cont restrans: proba PGlite.
-- Iesirea: NOTICE "OK S<n>: ..." / "NEACOPERIT S<n>: ..." si, la final, "PROBA_20270328a_GATA neacoperite=<n>".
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

-- un apel RPC ca un cont: {"r": raspuns} sau {"err": sqlstate, "hint": cod, "msg": mesaj}; refuzul anuleaza doar sub-tranzactia apelului
CREATE FUNCTION pg_temp.p_rpc(p_rol text, p_sub text, p_fn text, p_a jsonb, p_proiect bigint DEFAULT NULL, p_luni date DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql AS $h$
DECLARE v jsonb; v_st text; v_h text; v_m text;
BEGIN
  PERFORM pg_temp.p_ca(p_rol, p_sub);
  BEGIN
    IF p_fn = 'citeste' THEN v := public.fn_executie_plan_citeste(p_proiect, p_luni, p_a);
    ELSIF p_fn = 'salveaza' THEN v := public.fn_executie_plan_salveaza_lot(p_a);
    ELSIF p_fn = 'copiaza' THEN v := public.fn_executie_plan_copiaza_saptamana(p_a);
    ELSE RAISE EXCEPTION 'PROBA: functie necunoscuta %', p_fn; END IF;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_st = RETURNED_SQLSTATE, v_h = PG_EXCEPTION_HINT, v_m = MESSAGE_TEXT;
    PERFORM pg_temp.p_ca(NULL, NULL);
    RETURN jsonb_build_object('err', v_st, 'hint', v_h, 'msg', v_m);
  END;
  PERFORM pg_temp.p_ca(NULL, NULL);
  RETURN jsonb_build_object('r', v);
END $h$;

-- o instructiune ca un cont: SQLSTATE-ul ei ('00000' = a trecut) si, la SELECT count, numarul
CREATE FUNCTION pg_temp.p_sql(p_rol text, p_sub text, p_q text) RETURNS text LANGUAGE plpgsql AS $h$
DECLARE v_st text; v_n bigint;
BEGIN
  PERFORM pg_temp.p_ca(p_rol, p_sub);
  BEGIN
    IF p_q ~* '^select count' THEN EXECUTE p_q INTO v_n; ELSE EXECUTE p_q; END IF;
    v_st := '00000';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_st = RETURNED_SQLSTATE;
  END;
  PERFORM pg_temp.p_ca(NULL, NULL);
  RETURN v_st || CASE WHEN v_n IS NOT NULL THEN ':' || v_n ELSE '' END;
END $h$;

-- cererea de salvare (forma ecranului) si o echipa
CREATE FUNCTION pg_temp.p_cer(p_proiect bigint, p_luni date, p_versiune bigint, p_echipe jsonb, p_cheie text DEFAULT NULL) RETURNS jsonb
LANGUAGE sql AS $h$
  SELECT jsonb_build_object('proiect_id', p_proiect, 'luni', p_luni, 'versiune', p_versiune,
                            'cheie', coalesce(p_cheie, gen_random_uuid()::text), 'echipe', p_echipe)
$h$;
CREATE FUNCTION pg_temp.p_ech(p_ref text, p_den text, p_alocari jsonb, p_id bigint DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $h$
  SELECT jsonb_build_object('id', p_id, 'ref', CASE WHEN p_id IS NULL THEN p_ref END, 'denumire', p_den, 'ordine', 0, 'sarcina', NULL,
                            'zile', '[]'::jsonb, 'alocari', coalesce(p_alocari, '[]'::jsonb))
$h$;
-- echipele din starea intoarsa, in forma cererii (echipe existente: id, ref null)
CREATE FUNCTION pg_temp.p_din_stare(p_stare jsonb) RETURNS jsonb LANGUAGE sql AS $h$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', e.x -> 'id', 'ref', NULL, 'denumire', e.x -> 'denumire', 'ordine', e.x -> 'ordine',
                                               'sarcina', e.x -> 'sarcina', 'zile', e.x -> 'zile', 'alocari', e.x -> 'alocari') ORDER BY e.n), '[]'::jsonb)
    FROM jsonb_array_elements(p_stare -> 'echipe') WITH ORDINALITY e(x, n)
$h$;
-- resursele probei (umplute la S0): oamenii (activi intai) si utilajele, in ordinea id-ului; inainte de functiile SQL care le citesc
CREATE TEMP TABLE p_res (k serial, tip text, id integer) ON COMMIT DROP;
-- primele p_n alocari (resursa x zi) din resursele probei, in saptamana p_luni, zilele p_z0..6, sarind primele p_sari resurse
CREATE FUNCTION pg_temp.p_aloc(p_luni date, p_n integer, p_z0 integer DEFAULT 0, p_sari integer DEFAULT 0) RETURNS jsonb LANGUAGE sql AS $h$
  SELECT coalesce(jsonb_agg(CASE WHEN q.tip = 'om' THEN jsonb_build_object('data', q.d, 'employee_id', q.id)
                                 ELSE jsonb_build_object('data', q.d, 'active_id', q.id) END ORDER BY q.k, q.d), '[]'::jsonb)
    FROM (SELECT r.k, r.tip, r.id, p_luni + z AS d FROM pg_temp.p_res r, generate_series(p_z0, 6) z
           WHERE r.k > p_sari ORDER BY r.k, z LIMIT p_n) q
$h$;
-- fotografia COMPLETA a celor 6 tabele (toate coloanele, toate randurile, inclusiv sarcinile pe zi, campurile echipelor si continutul
-- operatiilor / jurnalului): "nimic schimbat" = aceeasi fotografie (p_proiect pastrat doar pentru apelanti; fotografia e pe toate proiectele)
CREATE FUNCTION pg_temp.p_foto(p_proiect bigint) RETURNS text LANGUAGE sql AS $h$
  SELECT md5(concat_ws('#',
    (SELECT string_agg(to_jsonb(s)::text, ';' ORDER BY s.id) FROM public.executie_plan_saptamani s),
    (SELECT string_agg(to_jsonb(e)::text, ';' ORDER BY e.id) FROM public.executie_plan_echipe e),
    (SELECT string_agg(to_jsonb(z)::text, ';' ORDER BY z.echipa_id, z.data) FROM public.executie_plan_echipe_zile z),
    (SELECT string_agg(to_jsonb(a)::text, ';' ORDER BY a.id) FROM public.executie_plan_alocari a),
    (SELECT string_agg(to_jsonb(o)::text, ';' ORDER BY o.id) FROM public.executie_plan_operatii o),
    (SELECT string_agg(to_jsonb(j)::text, ';' ORDER BY j.id) FROM public.executie_plan_jurnal j)))
$h$;
CREATE FUNCTION pg_temp.p_neacoperit(p_s text) RETURNS void LANGUAGE plpgsql AS $h$
BEGIN
  RAISE NOTICE 'NEACOPERIT %', p_s;
  PERFORM set_config('proba.neacoperit', (current_setting('proba.neacoperit')::integer + 1)::text, true);
END $h$;

-- -- S0 ---------------------------------------------------------------------------------------------------------------------------------
DO $s0$
DECLARE r record; v_azi date; v_l1 date; v_n integer;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.trg_executie_plan_doar_adaugare()', '9bbaa7c33ee3a43a3efba44137c47c21', false),
      ('public.fn_executie_plan_refuz(text, text, text, jsonb)', '821af67ff6290ae0246bb1b401a9186a', false),
      ('public.fn_executie_plan_azi()', 'f452f33a437fa60716da573f3d6014b8', false),
      ('public.fn_executie_plan_data(jsonb)', '605a6a5608fd034986c525ca527d1015', false),
      ('public.fn_executie_plan_text_ok(text, integer, boolean)', '1baef7ffd68f99ca37394d4f43dedcb4', false),
      ('public.fn_executie_plan_id(jsonb, bigint)', 'b0964fb39e0ca869c0dc60179cd26c40', false),
      ('public.fn_executie_plan_valideaza(jsonb)', '0aaaa93d4e815b6b9be9e59a239dd2a9', false),
      ('public.fn_executie_plan_stare(bigint, date)', 'e4203f2955e540ef8a6cc0515b3bd70e', false),
      ('public.fn_executie_plan_disponibilitate(bigint, date, integer[], integer[])', '095f1eebffbea9a539528a5f0264b269', false),
      ('public.fn_executie_plan_raspuns(bigint, date, integer[], integer[])', 'c0706d6f3260c864f8e2aa55b1c7fa3c', false),
      ('public.fn_executie_plan_aplica(jsonb, text, text, date, jsonb)', '122d6bc721d6c52909f4f0ba44528e0d', false),
      ('public.fn_executie_plan_citeste(bigint, date, jsonb)', '05b5c6376b3e10d1c578182a37434598', true),
      ('public.fn_executie_plan_salveaza_lot(jsonb)', 'b55e9d803018b6fcaac2949d81b8df88', true),
      ('public.fn_executie_plan_copiaza_saptamana(jsonb)', '8c3329dba4f57263cf91a34ddacdc111', true)) v(s, m, rpc) LOOP
    IF to_regprocedure(r.s) IS NULL
       OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure(r.s)) IS DISTINCT FROM r.m
       OR (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = to_regprocedure(r.s)) IS DISTINCT FROM r.rpc
       OR has_function_privilege('anon', r.s, 'EXECUTE') OR has_function_privilege('service_role', r.s, 'EXECUTE')
       OR has_function_privilege('authenticated', r.s, 'EXECUTE') IS DISTINCT FROM r.rpc THEN
      RAISE EXCEPTION 'PROBA S0: % nu e cea livrata (corp / DEFINER / EXECUTE)', r.s;
    END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_class c WHERE c.oid IN ('public.executie_plan_saptamani'::regclass, 'public.executie_plan_echipe'::regclass,
      'public.executie_plan_echipe_zile'::regclass, 'public.executie_plan_alocari'::regclass, 'public.executie_plan_operatii'::regclass,
      'public.executie_plan_jurnal'::regclass) AND c.relrowsecurity;
  IF v_n <> 6 OR has_table_privilege('authenticated', 'public.executie_plan_operatii', 'SELECT')
     OR has_table_privilege('authenticated', 'public.executie_plan_alocari', 'INSERT') OR has_table_privilege('anon', 'public.executie_plan_alocari', 'SELECT') THEN
    RAISE EXCEPTION 'PROBA S0: RLS / drepturile tabelelor nu sunt cele livrate';
  END IF;
  PERFORM set_config('proba.neacoperit', '0', true);
  PERFORM set_config('proba.owner', (SELECT p.id::text FROM public.profiles p WHERE p.is_owner IS TRUE ORDER BY p.id LIMIT 1), true);
  IF coalesce(current_setting('proba.owner', true), '') = '' THEN RAISE EXCEPTION 'PROBA S0: niciun owner pe clona'; END IF;
  PERFORM set_config('proba.p1', (SELECT min(id)::text FROM public.executie_proiecte), true);
  PERFORM set_config('proba.p2', coalesce((SELECT min(id)::text FROM public.executie_proiecte WHERE id > current_setting('proba.p1')::bigint), ''), true);
  IF coalesce(current_setting('proba.p1', true), '') = '' THEN RAISE EXCEPTION 'PROBA S0: niciun proiect pe clona'; END IF;
  v_azi := public.fn_executie_plan_azi();
  v_l1 := v_azi + (8 - EXTRACT(ISODOW FROM v_azi))::integer + 35;   -- o luni la 5-6 saptamani de azi
  PERFORM set_config('proba.azi', v_azi::text, true);
  PERFORM set_config('proba.l1', v_l1::text, true);
  IF EXISTS (SELECT 1 FROM public.executie_plan_saptamani s WHERE s.luni BETWEEN v_l1 - 7 AND v_l1 + 28
                                                               OR s.luni = v_azi - (EXTRACT(ISODOW FROM v_azi)::integer - 1)) THEN
    RAISE EXCEPTION 'PROBA S0: saptamanile probei au deja planuri pe clona (de rulat pe o clona fara planuri)';
  END IF;
  INSERT INTO pg_temp.p_res (tip, id) SELECT 'om', e.id FROM public.employees e ORDER BY e.active IS NOT TRUE, e.id LIMIT 400;
  INSERT INTO pg_temp.p_res (tip, id) SELECT 'utilaj', a.id FROM public.logistica_active a ORDER BY a.id LIMIT 300;
  IF (SELECT count(*) FROM pg_temp.p_res) < 50 THEN RAISE EXCEPTION 'PROBA S0: clona are sub 50 de oameni + utilaje'; END IF;
  RAISE NOTICE 'OK S0: migrarea livrata (14 functii, RLS, drepturi); azi = %, saptamana probei = %, resurse = %', v_azi, v_l1, (SELECT count(*) FROM pg_temp.p_res);
END $s0$;

-- -- S1 drepturile --------------------------------------------------------------------------------------------------------------------------
DO $s1$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; l1 date := current_setting('proba.l1')::date; ow text := current_setting('proba.owner');
  v jsonb; v_cer jsonb; v_strain text := gen_random_uuid()::text; v_viewer text; v_s text;
BEGIN
  v_cer := pg_temp.p_cer(p1, l1, 0, jsonb_build_array(pg_temp.p_ech('a', 'Proba S1', pg_temp.p_aloc(l1, 2))));
  FOREACH v_s IN ARRAY ARRAY['anon', 'service_role'] LOOP
    IF (pg_temp.p_rpc(v_s, ow, 'citeste', NULL, p1, l1) ->> 'err') IS DISTINCT FROM '42501'
       OR (pg_temp.p_rpc(v_s, ow, 'salveaza', v_cer) ->> 'err') IS DISTINCT FROM '42501'
       OR (pg_temp.p_rpc(v_s, ow, 'copiaza', jsonb_build_object('x', 1)) ->> 'err') IS DISTINCT FROM '42501' THEN
      RAISE EXCEPTION 'PROBA S1: rolul % poate chema RPC-urile planului', v_s;
    END IF;
  END LOOP;
  v := pg_temp.p_rpc('authenticated', NULL, 'citeste', NULL, p1, l1);
  IF v ->> 'err' IS DISTINCT FROM '42501' OR v ->> 'hint' IS DISTINCT FROM 'PLAN_FARA_CONT' THEN RAISE EXCEPTION 'PROBA S1: fara cont: %', v; END IF;
  v := pg_temp.p_rpc('authenticated', v_strain, 'citeste', NULL, p1, l1);
  IF v ->> 'hint' IS DISTINCT FROM 'PLAN_FARA_DREPT' THEN RAISE EXCEPTION 'PROBA S1: cont fara drept (citire): %', v; END IF;
  v := pg_temp.p_rpc('authenticated', v_strain, 'salveaza', v_cer);
  IF v ->> 'hint' IS DISTINCT FROM 'PLAN_FARA_DREPT' THEN RAISE EXCEPTION 'PROBA S1: cont fara drept (scriere): %', v; END IF;
  v := pg_temp.p_rpc('authenticated', ow, 'citeste', NULL, p1, l1);
  IF (v #>> '{r,ok}') IS DISTINCT FROM 'true' OR (v #>> '{r,poate_scrie}') IS DISTINCT FROM 'true' OR (v #>> '{r,stare,versiune}') IS DISTINCT FROM '0' THEN
    RAISE EXCEPTION 'PROBA S1: owner-ul nu citeste saptamana goala (versiune 0, poate_scrie): %', v;
  END IF;
  -- scriere / citire DIRECTA pe tabele (fara RPC)
  IF split_part(pg_temp.p_sql('authenticated', ow, format('INSERT INTO public.executie_plan_saptamani (proiect_id, luni, creat_de, modificat_de) VALUES (%s, %L, %L, %L)', p1, l1, ow, ow)), ':', 1) <> '42501'
     OR split_part(pg_temp.p_sql('authenticated', ow, 'UPDATE public.executie_plan_saptamani SET versiune = versiune'), ':', 1) <> '42501'
     OR split_part(pg_temp.p_sql('authenticated', ow, 'DELETE FROM public.executie_plan_alocari'), ':', 1) <> '42501'
     OR split_part(pg_temp.p_sql('authenticated', ow, 'SELECT count(*) FROM public.executie_plan_operatii'), ':', 1) <> '42501' THEN
    RAISE EXCEPTION 'PROBA S1: DML direct / citirea operatiilor permise pentru authenticated';
  END IF;
  -- viewer (modulul Executie doar citire), daca exista pe clona
  SELECT u.profile_id::text INTO v_viewer FROM public.user_module_access u JOIN public.profiles p ON p.id = u.profile_id
   WHERE u.module = 'executie' AND u.access_level = 'viewer' AND p.is_owner IS NOT TRUE ORDER BY u.profile_id LIMIT 1;
  IF v_viewer IS NULL THEN
    PERFORM pg_temp.p_neacoperit('S1: niciun cont viewer pe Executie pe clona (matricea completa: proba PGlite)');
  ELSE
    v := pg_temp.p_rpc('authenticated', v_viewer, 'citeste', NULL, p1, l1);
    IF (v #>> '{r,ok}') = 'true' THEN
      IF (v #>> '{r,poate_scrie}') IS DISTINCT FROM 'false' OR (pg_temp.p_rpc('authenticated', v_viewer, 'salveaza', v_cer) ->> 'err') IS DISTINCT FROM '42501' THEN
        RAISE EXCEPTION 'PROBA S1: viewer-ul poate scrie planul';
      END IF;
    ELSIF v ->> 'hint' = 'PLAN_FARA_DREPT' THEN
      PERFORM pg_temp.p_neacoperit('S1: viewer-ul de pe clona e restrans pe alte proiecte');
    ELSE RAISE EXCEPTION 'PROBA S1: viewer: %', v; END IF;
  END IF;
  IF pg_temp.p_sql('authenticated', v_strain, 'SELECT count(*) FROM public.executie_plan_alocari') <> '00000:0' THEN
    RAISE EXCEPTION 'PROBA S1: un cont fara drept vede alocari prin SELECT direct';
  END IF;
  IF EXISTS (SELECT 1 FROM public.executie_plan_saptamani s WHERE s.proiect_id = p1 AND s.luni = l1) THEN RAISE EXCEPTION 'PROBA S1: refuzurile au scris'; END IF;
  RAISE NOTICE 'OK S1: anon / service_role / fara cont / fara drept refuzati; owner citeste; DML direct refuzat; RLS';
END $s1$;

-- -- S2 salvare, retrimitere, versiune, dubluri --------------------------------------------------------------------------------------------
DO $s2$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; l1 date := current_setting('proba.l1')::date; ow text := current_setting('proba.owner');
  v jsonb; v2 jsonb; v_cer jsonb; v_k text := gen_random_uuid()::text; v_f text; v_dub jsonb;
BEGIN
  v_cer := pg_temp.p_cer(p1, l1, 0, jsonb_build_array(pg_temp.p_ech('a', 'Echipa A', pg_temp.p_aloc(l1, 6)),
                                                      pg_temp.p_ech('b', 'Echipa B', pg_temp.p_aloc(l1, 6, 0, 3))), v_k);
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', v_cer);
  IF (v #>> '{r,ok}') IS DISTINCT FROM 'true' OR (v #>> '{r,versiune}') IS DISTINCT FROM '1' OR (v #>> '{r,deja}') IS DISTINCT FROM 'false'
     OR (v #>> '{r,modificari,alocari_adaugate}') IS DISTINCT FROM '12' OR jsonb_array_length(v #> '{r,stare,echipe}') <> 2
     OR (v #> '{r,echipe_noi}') ?& ARRAY['a', 'b'] IS NOT TRUE THEN
    RAISE EXCEPTION 'PROBA S2: prima salvare: %', left(v::text, 400);
  END IF;
  v_f := pg_temp.p_foto(p1);
  v2 := pg_temp.p_rpc('authenticated', ow, 'salveaza', v_cer);
  IF (v2 #>> '{r,deja}') IS DISTINCT FROM 'true' OR (v2 #>> '{r,versiune}') IS DISTINCT FROM '1' OR (v2 #> '{r,echipe_noi}') IS DISTINCT FROM (v #> '{r,echipe_noi}')
     OR pg_temp.p_foto(p1) <> v_f THEN
    RAISE EXCEPTION 'PROBA S2: retrimiterea cu aceeasi cheie: %', left(v2::text, 400);
  END IF;
  v2 := pg_temp.p_rpc('authenticated', ow, 'salveaza', jsonb_set(v_cer, '{echipe,0,denumire}', '"Alt nume"'));
  IF v2 ->> 'hint' IS DISTINCT FROM 'PLAN_CHEIE_ALT_CONTINUT' OR pg_temp.p_foto(p1) <> v_f THEN RAISE EXCEPTION 'PROBA S2: aceeasi cheie, alt continut: %', v2; END IF;
  v2 := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l1, 0, pg_temp.p_din_stare(v #> '{r,stare}')));
  IF v2 ->> 'hint' IS DISTINCT FROM 'PLAN_VERSIUNE' OR v2 ->> 'err' IS DISTINCT FROM 'PT409' OR pg_temp.p_foto(p1) <> v_f THEN
    RAISE EXCEPTION 'PROBA S2: versiune veche: %', v2;
  END IF;
  v_dub := pg_temp.p_din_stare(v #> '{r,stare}');
  v_dub := jsonb_set(v_dub, '{1,alocari}', (v_dub #> '{1,alocari}') || jsonb_build_array(v_dub #> '{0,alocari,0}'));
  v2 := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l1, 1, v_dub));
  IF v2 ->> 'hint' IS DISTINCT FROM 'PLAN_RESURSA_DE_DOUA_ORI' OR pg_temp.p_foto(p1) <> v_f THEN RAISE EXCEPTION 'PROBA S2: resursa de doua ori: %', v2; END IF;
  -- schimb reciproc: primul om din A trece in B si primul din B in A, in aceeasi zi, intr-un apel (unicitatea pe zi nu se impiedica de ordine)
  v_dub := pg_temp.p_din_stare(v #> '{r,stare}');
  v_dub := jsonb_set(jsonb_set(v_dub, '{0,alocari,0}', v_dub #> '{1,alocari,0}'), '{1,alocari,0}', v_dub #> '{0,alocari,0}');
  v2 := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l1, 1, v_dub));
  IF (v2 #>> '{r,modificari,alocari_mutate}') IS DISTINCT FROM '2' OR (v2 #>> '{r,modificari,alocari_adaugate}') IS DISTINCT FROM '0'
     OR (v2 #>> '{r,modificari,alocari_scoase}') IS DISTINCT FROM '0' OR (v2 #>> '{r,versiune}') IS DISTINCT FROM '2' THEN
    RAISE EXCEPTION 'PROBA S2: schimbul reciproc intre echipe: %', left(v2::text, 400);
  END IF;
  PERFORM set_config('proba.stare_l1', (v2 #> '{r,stare}')::text, true);
  RAISE NOTICE 'OK S2: salvare (versiune 1, 12 alocari, 2 echipe noi); retrimitere = deja; alta incarcatura / versiune veche / dublura = refuz, nimic scris; schimb reciproc = 2 mutari';
END $s2$;

-- -- S2b RLS pe randuri EXISTENTE (dupa populare) + jurnalul inainte / dupa ----------------------------------------------------------------
-- o sarcina pe zi + o sarcina a saptamanii schimbata; apoi SELECT direct pe cele 5 tabele citibile: owner-ul vede randurile proiectului,
-- un cont fara drept vede 0 (o politica USING(true) ar da > 0 aici)
DO $s2b$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; l1 date := current_setting('proba.l1')::date; ow text := current_setting('proba.owner');
  v jsonb; v_st jsonb; v_j record; v_t text; v_strain text := gen_random_uuid()::text; v_a text; v_b text;
BEGIN
  v_st := pg_temp.p_din_stare(current_setting('proba.stare_l1')::jsonb);
  v_st := jsonb_set(jsonb_set(v_st, '{0,sarcina}', '"Sarcina saptamanii S2b"'), '{0,zile}', jsonb_build_array(jsonb_build_object('data', l1 + 2, 'sarcina', 'Sarcina pe zi S2b')));
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l1, 2, v_st));
  IF (v #>> '{r,versiune}') IS DISTINCT FROM '3' OR (v #>> '{r,modificari,echipe_modificate}') IS DISTINCT FROM '1' OR (v #>> '{r,modificari,sarcini_pe_zi}') IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'PROBA S2b: sarcina saptamanii + sarcina pe zi: %', left(v::text, 400);
  END IF;
  SELECT j.echipe, j.sarcini_zi INTO v_j FROM public.executie_plan_jurnal j WHERE j.proiect_id = p1 AND j.luni = l1 ORDER BY j.id DESC LIMIT 1;
  IF (v_j.echipe #>> '{modificate,0,inainte,sarcina}') IS NOT NULL OR (v_j.echipe #>> '{modificate,0,dupa,sarcina}') IS DISTINCT FROM 'Sarcina saptamanii S2b'
     OR (v_j.sarcini_zi #>> '{scrise,0,dupa}') IS DISTINCT FROM 'Sarcina pe zi S2b' OR (v_j.sarcini_zi -> 'scrise' -> 0 -> 'inainte') IS DISTINCT FROM 'null'::jsonb THEN
    RAISE EXCEPTION 'PROBA S2b: jurnalul nu pastreaza inainte / dupa: % / %', v_j.echipe, v_j.sarcini_zi;
  END IF;
  PERFORM set_config('proba.stare_l1', (v #> '{r,stare}')::text, true);
  FOREACH v_t IN ARRAY ARRAY['executie_plan_saptamani', 'executie_plan_echipe', 'executie_plan_echipe_zile', 'executie_plan_alocari', 'executie_plan_jurnal'] LOOP
    v_a := pg_temp.p_sql('authenticated', ow, format('SELECT count(*) FROM public.%I WHERE proiect_id = %s', v_t, p1));
    v_b := pg_temp.p_sql('authenticated', v_strain, format('SELECT count(*) FROM public.%I', v_t));
    IF v_a !~ '^00000:[1-9]' OR v_b <> '00000:0' THEN
      RAISE EXCEPTION 'PROBA S2b: RLS pe %: owner % (asteptat > 0), cont fara drept % (asteptat 0)', v_t, v_a, v_b;
    END IF;
  END LOOP;
  RAISE NOTICE 'OK S2b: jurnalul cu inainte / dupa; RLS pe randuri existente: owner-ul vede, contul fara drept nu (5 tabele)';
END $s2b$;

-- -- S3 trecutul ----------------------------------------------------------------------------------------------------------------------------
DO $s3$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; ow text := current_setting('proba.owner'); azi date := current_setting('proba.azi')::date;
  l0 date := azi - (EXTRACT(ISODOW FROM azi)::integer - 1); v jsonb; v_s bigint; v_e bigint; v_f text; v_st jsonb;
BEGIN
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l0 - 7, 0, jsonb_build_array(pg_temp.p_ech('t', 'T', pg_temp.p_aloc(l0 - 7, 1, 6)))));
  IF v ->> 'hint' IS DISTINCT FROM 'PLAN_SAPTAMANA_TRECUTA' THEN RAISE EXCEPTION 'PROBA S3: saptamana incheiata: %', v; END IF;
  IF l0 = azi THEN
    PERFORM pg_temp.p_neacoperit('S3: azi e luni (nicio zi trecuta in saptamana curenta; regula: proba PGlite)');
    RETURN;
  END IF;
  -- planul de luni (trecut), scris direct ca operator (ca si cum ar fi fost salvat atunci)
  INSERT INTO public.executie_plan_saptamani (proiect_id, luni, creat_de, modificat_de) VALUES (p1, l0, ow::uuid, ow::uuid) RETURNING id INTO v_s;
  INSERT INTO public.executie_plan_echipe (saptamana_id, proiect_id, luni, denumire, sarcina, prima_zi, creat_de, modificat_de)
  VALUES (v_s, p1, l0, 'Echipa ieri', 'Sarcina de luni', l0, ow::uuid, ow::uuid) RETURNING id INTO v_e;
  INSERT INTO public.executie_plan_alocari (proiect_id, saptamana_id, luni, echipa_id, data, employee_id, active_id, creat_de)
  SELECT p1, v_s, l0, v_e, l0, CASE WHEN r.tip = 'om' THEN r.id END, CASE WHEN r.tip = 'utilaj' THEN r.id END, ow::uuid FROM pg_temp.p_res r WHERE r.k = 1;
  v_f := pg_temp.p_foto(p1);
  v := pg_temp.p_rpc('authenticated', ow, 'citeste', NULL, p1, l0);
  v_st := pg_temp.p_din_stare(v #> '{r,stare}');
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l0, 0, jsonb_set(v_st, '{0,alocari}', '[]'::jsonb)));
  IF v ->> 'hint' IS DISTINCT FROM 'PLAN_ZI_TRECUTA' OR pg_temp.p_foto(p1) <> v_f THEN RAISE EXCEPTION 'PROBA S3: scoaterea planului de luni: %', v; END IF;
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l0, 0, '[]'::jsonb));
  IF v ->> 'hint' IS DISTINCT FROM 'PLAN_ZI_TRECUTA' THEN RAISE EXCEPTION 'PROBA S3: stergerea echipei cu trecut: %', v; END IF;
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l0, 0,
         jsonb_set(v_st, '{0,alocari}', (v_st #> '{0,alocari}') || (SELECT jsonb_build_array(CASE WHEN r.tip = 'om' THEN jsonb_build_object('data', azi, 'employee_id', r.id)
                                                                                                     ELSE jsonb_build_object('data', azi, 'active_id', r.id) END)
                                                                       FROM pg_temp.p_res r WHERE r.k = 2))));
  IF (v #>> '{r,ok}') IS DISTINCT FROM 'true' OR (v #>> '{r,modificari,alocari_adaugate}') IS DISTINCT FROM '1' OR (v #>> '{r,modificari,alocari_scoase}') IS DISTINCT FROM '0' THEN
    RAISE EXCEPTION 'PROBA S3: alocarea pe azi (cu trecutul pastrat): %', left(v::text, 400);
  END IF;
  -- sarcina EFECTIVA a zilelor trecute: sarcina saptamanii (echipa exista de luni) nu se schimba / sterge fara fixarea zilelor trecute
  v_st := pg_temp.p_din_stare(v #> '{r,stare}');
  v_f := pg_temp.p_foto(p1);
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l0, 1, jsonb_set(v_st, '{0,sarcina}', '"Alta sarcina"')));
  IF v ->> 'hint' IS DISTINCT FROM 'PLAN_ZI_TRECUTA' OR pg_temp.p_foto(p1) <> v_f THEN RAISE EXCEPTION 'PROBA S3: sarcina saptamanii schimbata retroactiv: %', v; END IF;
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l0, 1, jsonb_set(v_st, '{0,sarcina}', 'null'::jsonb)));
  IF v ->> 'hint' IS DISTINCT FROM 'PLAN_ZI_TRECUTA' OR pg_temp.p_foto(p1) <> v_f THEN RAISE EXCEPTION 'PROBA S3: sarcina saptamanii stearsa retroactiv: %', v; END IF;
  -- cu zilele trecute fixate pe sarcina veche: acceptat, iar jurnalul pastreaza sarcinile pe zi scrise
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l0, 1, jsonb_set(jsonb_set(v_st, '{0,sarcina}', '"Alta sarcina"'), '{0,zile}',
         (SELECT jsonb_agg(jsonb_build_object('data', l0 + g, 'sarcina', 'Sarcina de luni') ORDER BY g) FROM generate_series(0, azi - l0 - 1) g))));
  IF (v #>> '{r,ok}') IS DISTINCT FROM 'true' OR (v #>> '{r,stare,echipe,0,sarcina}') IS DISTINCT FROM 'Alta sarcina'
     OR (SELECT count(*) FROM jsonb_array_elements(v #> '{r,stare,echipe,0,zile}') z(x) WHERE (z.x ->> 'data')::date < azi AND z.x ->> 'sarcina' = 'Sarcina de luni') <> azi - l0 THEN
    RAISE EXCEPTION 'PROBA S3: fixarea zilelor trecute la schimbarea sarcinii saptamanii: %', left(v::text, 400);
  END IF;
  IF (SELECT jsonb_array_length(j.sarcini_zi -> 'scrise') FROM public.executie_plan_jurnal j WHERE j.proiect_id = p1 AND j.luni = l0 ORDER BY j.id DESC LIMIT 1) <> azi - l0 THEN
    RAISE EXCEPTION 'PROBA S3: jurnalul nu are sarcinile pe zi fixate';
  END IF;
  -- o echipa noua azi, cu sarcina saptamanii: prima ei zi = azi (sarcina nu acopera trecutul)
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l0, 2, pg_temp.p_din_stare(v #> '{r,stare}')
         || jsonb_build_array(jsonb_set(pg_temp.p_ech('azi', 'Echipa de azi', '[]'::jsonb), '{sarcina}', '"Montaj"'))));
  IF (SELECT x.e ->> 'prima_zi' FROM jsonb_array_elements(v #> '{r,stare,echipe}') x(e) WHERE x.e ->> 'denumire' = 'Echipa de azi') IS DISTINCT FROM azi::text THEN
    RAISE EXCEPTION 'PROBA S3: echipa noua din mijlocul saptamanii nu incepe azi: %', left(v::text, 400);
  END IF;
  RAISE NOTICE 'OK S3: saptamana incheiata si planul zilelor trecute nu se schimba (alocari si sarcina efectiva); azi se adauga; echipa noua incepe azi';
END $s3$;

-- -- S4 copierea ----------------------------------------------------------------------------------------------------------------------------
DO $s4$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; l1 date := current_setting('proba.l1')::date; ow text := current_setting('proba.owner');
  v jsonb; v1 jsonb; v_c jsonb; v_f text;
BEGIN
  v := pg_temp.p_rpc('authenticated', ow, 'copiaza', jsonb_build_object('proiect_id', p1, 'luni_sursa', l1, 'luni_tinta', l1 + 7, 'versiune', 0, 'cheie', gen_random_uuid()::text));
  IF (v #>> '{r,ok}') IS DISTINCT FROM 'true' OR (v #>> '{r,tip}') IS DISTINCT FROM 'copiaza' OR jsonb_array_length(v #> '{r,stare,echipe}') <> 2
     OR (v #>> '{r,modificari,alocari_adaugate}') IS DISTINCT FROM '12' OR (v #>> '{r,alocari_sarite_trecut}') IS DISTINCT FROM '0'
     OR (v #>> '{r,stare,echipe,0,alocari,0,data}') IS DISTINCT FROM (l1 + 7)::text THEN
    RAISE EXCEPTION 'PROBA S4: copierea: %', left(v::text, 400);
  END IF;
  v := pg_temp.p_rpc('authenticated', ow, 'copiaza', jsonb_build_object('proiect_id', p1, 'luni_sursa', l1, 'luni_tinta', l1 + 7, 'versiune', 1, 'cheie', gen_random_uuid()::text));
  IF v ->> 'hint' IS DISTINCT FROM 'PLAN_TINTA_NEGOALA' THEN RAISE EXCEPTION 'PROBA S4: copierea peste o saptamana cu echipe: %', v; END IF;
  -- retrimiterea unei copieri deja comise, DUPA ce sursa a fost golita (raspuns pierdut): rezultatul pastrat, nu PLAN_SURSA_GOALA
  v_c := jsonb_build_object('proiect_id', p1, 'luni_sursa', l1 + 7, 'luni_tinta', l1 + 28, 'versiune', 0, 'cheie', gen_random_uuid()::text);
  v1 := pg_temp.p_rpc('authenticated', ow, 'copiaza', v_c);
  IF (v1 #>> '{r,ok}') IS DISTINCT FROM 'true' OR (v1 #>> '{r,alocari_sarite_trecut}') IS DISTINCT FROM '0' THEN RAISE EXCEPTION 'PROBA S4: a doua copiere: %', left(v1::text, 300); END IF;
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l1 + 7, 1, '[]'::jsonb));
  IF (v #>> '{r,ok}') IS DISTINCT FROM 'true' OR jsonb_array_length(v #> '{r,stare,echipe}') <> 0 THEN RAISE EXCEPTION 'PROBA S4: golirea sursei: %', left(v::text, 300); END IF;
  v_f := pg_temp.p_foto(p1);
  v := pg_temp.p_rpc('authenticated', ow, 'copiaza', v_c);
  IF (v #>> '{r,deja}') IS DISTINCT FROM 'true' OR (v #>> '{r,versiune}') IS DISTINCT FROM (v1 #>> '{r,versiune}')
     OR (v #>> '{r,saptamana_id}') IS DISTINCT FROM (v1 #>> '{r,saptamana_id}') OR (v #>> '{r,alocari_sarite_trecut}') IS DISTINCT FROM '0'
     OR pg_temp.p_foto(p1) <> v_f THEN
    RAISE EXCEPTION 'PROBA S4: retrimiterea copierii dupa golirea sursei: %', left(v::text, 300);
  END IF;
  v := pg_temp.p_rpc('authenticated', ow, 'copiaza', jsonb_set(v_c, '{cheie}', to_jsonb(gen_random_uuid()::text)));
  IF v ->> 'hint' IS DISTINCT FROM 'PLAN_SURSA_GOALA' THEN RAISE EXCEPTION 'PROBA S4: copierea unei surse goale cu cheie noua: %', v; END IF;
  RAISE NOTICE 'OK S4: copierea intr-o saptamana goala (2 echipe, 12 alocari, +7 zile); peste una cu echipe = PLAN_TINTA_NEGOALA; retrimiterea dupa golirea sursei = deja';
END $s4$;

-- -- S5 date sensibile ----------------------------------------------------------------------------------------------------------------------
DO $s5$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; l1 date := current_setting('proba.l1')::date; ow text := current_setting('proba.owner');
  v jsonb; v_t text; v_k text; v_emp integer[]; v_n integer;
BEGIN
  v_emp := ARRAY(SELECT r.id FROM pg_temp.p_res r WHERE r.tip = 'om' ORDER BY r.k LIMIT 200);
  v := pg_temp.p_rpc('authenticated', ow, 'citeste', jsonb_build_object('employee_ids', to_jsonb(v_emp),
         'active_ids', to_jsonb(ARRAY(SELECT r.id FROM pg_temp.p_res r WHERE r.tip = 'utilaj' ORDER BY r.k LIMIT 100))), p1, l1);
  IF (v #>> '{r,ok}') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'PROBA S5: citirea cu candidati: %', v; END IF;
  v_t := lower(v::text);
  FOREACH v_k IN ARRAY ARRAY['"cnp"', '"salariu', '"observatii"', '"diagnostic', '"numar_autorizatie"', '"pdf_url"', '"fisier', '"motiv', '"tip_concediu', '"name"', '"telefon', '"email'] LOOP
    IF position(v_k IN v_t) > 0 THEN RAISE EXCEPTION 'PROBA S5: cheie sensibila % in raspuns', v_k; END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM jsonb_array_elements(v #> '{r,disponibilitate}') x(s), jsonb_object_keys(x.s) k
   WHERE k NOT IN ('resursa', 'id', 'tip', 'nivel', 'de_la', 'pana_la', 'proiecte', 'si_altele');
  IF v_n > 0 THEN RAISE EXCEPTION 'PROBA S5: semnale cu chei nedeclarate'; END IF;
  SELECT count(*) INTO v_n FROM jsonb_array_elements(v #> '{r,disponibilitate}') x(s)
   WHERE x.s ->> 'tip' NOT IN ('alt_proiect', 'concediu', 'concediu_cerut', 'angajare', 'autorizatie', 'utilaj_stare', 'comodat', 'service', 'itp')
      OR x.s ->> 'nivel' NOT IN ('avertisment', 'necunoscut');
  IF v_n > 0 THEN RAISE EXCEPTION 'PROBA S5: semnale cu tip / nivel nedeclarat'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'employees' AND c.column_name = 'cnp') THEN
    EXECUTE 'SELECT count(*) FROM public.employees e WHERE e.id = ANY ($1) AND length(btrim(e.cnp::text)) >= 6 AND position(btrim(e.cnp::text) IN $2) > 0'
      INTO v_n USING v_emp, v::text;
    IF v_n > 0 THEN RAISE EXCEPTION 'PROBA S5: CNP-ul unui candidat apare in raspuns'; END IF;
  ELSE
    PERFORM pg_temp.p_neacoperit('S5: employees.cnp nu exista pe clona (verificarea valorilor sarita; cheile raman verificate)');
  END IF;
  RAISE NOTICE 'OK S5: % semnale; doar cheile declarate; nicio cheie / valoare sensibila', jsonb_array_length(v #> '{r,disponibilitate}');
END $s5$;

-- -- S5b sursele cu text sensibil, pe randuri REALE ale clonei: semnalul apare, textul nu --------------------------------------------------
-- (cererea de concediu cu observatii, autorizatia cu numar): se citeste saptamana in care randul da semnal, cu omul lui ca candidat
DO $s5b$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; ow text := current_setting('proba.owner'); v jsonb; v_l date; v_tip text;
  -- variabile scalare initializate (NULL): o coloana optionala lipsa = ramura NEACOPERIT, nu eroare pe un record neinitializat
  v_e integer := NULL; v_d0 date := NULL; v_d1 date := NULL; v_st text := NULL; v_sec text := NULL;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'hr_cereri_concediu' AND c.column_name = 'observatii') THEN
    EXECUTE 'SELECT c.employee_id::integer AS e, c.data_start AS d0, c.data_sfarsit AS d1, c.status::text AS st, btrim(c.observatii::text) AS secret
               FROM public.hr_cereri_concediu c
              WHERE c.status IN (''aprobata'', ''aprobata_mp'', ''depusa'') AND c.data_start IS NOT NULL AND c.data_sfarsit >= c.data_start
                AND length(btrim(coalesce(c.observatii::text, ''''))) >= 8 AND position(chr(34) IN c.observatii::text) = 0 AND position(chr(92) IN c.observatii::text) = 0
              ORDER BY c.data_start DESC, c.id DESC LIMIT 1' INTO v_e, v_d0, v_d1, v_st, v_sec;
  END IF;
  IF v_e IS NULL THEN
    PERFORM pg_temp.p_neacoperit('S5b: nicio cerere de concediu cu observatii pe clona (proba PGlite o acopera)');
  ELSE
    v_l := v_d0 - (EXTRACT(ISODOW FROM v_d0)::integer - 1);
    v_tip := CASE WHEN v_st = 'aprobata' THEN 'concediu' ELSE 'concediu_cerut' END;
    v := pg_temp.p_rpc('authenticated', ow, 'citeste', jsonb_build_object('employee_ids', jsonb_build_array(v_e)), p1, v_l);
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v #> '{r,disponibilitate}') x(s)
                    WHERE x.s ->> 'resursa' = 'persoana' AND (x.s ->> 'id')::integer = v_e AND x.s ->> 'tip' = v_tip
                      AND x.s ->> 'de_la' = v_d0::text AND x.s ->> 'pana_la' = v_d1::text) THEN
      RAISE EXCEPTION 'PROBA S5b: cererea de concediu nu da semnalul % cu perioada exacta', v_tip;
    END IF;
    IF position(v_sec IN v::text) > 0 OR position('"motiv' IN lower(v::text)) > 0 OR position('"observatii"' IN lower(v::text)) > 0 THEN
      RAISE EXCEPTION 'PROBA S5b: observatiile cererii de concediu apar in raspuns';
    END IF;
    RAISE NOTICE 'OK S5b: concediu (%): semnal cu perioada exacta, fara observatii', v_tip;
  END IF;
  v_e := NULL; v_d0 := NULL; v_d1 := NULL; v_st := NULL; v_sec := NULL;
  IF EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'hr_autorizatii' AND c.column_name = 'numar_autorizatie') THEN
    EXECUTE 'SELECT h.employee_id::integer AS e, h.data_expirare AS d0, btrim(h.numar_autorizatie::text) AS secret FROM public.hr_autorizatii h
              WHERE h.deleted_at IS NULL AND h.inlocuita_de_id IS NULL AND h.fara_expirare IS NOT TRUE AND h.data_expirare IS NOT NULL
                AND length(btrim(coalesce(h.numar_autorizatie::text, ''''))) >= 5 AND btrim(h.numar_autorizatie::text) !~ ''^[0-9 .-]+$''
                AND position(chr(34) IN h.numar_autorizatie::text) = 0 AND position(chr(92) IN h.numar_autorizatie::text) = 0
              ORDER BY h.data_expirare DESC, h.id DESC LIMIT 1' INTO v_e, v_d0, v_sec;
  END IF;
  IF v_e IS NULL THEN
    PERFORM pg_temp.p_neacoperit('S5b: nicio autorizatie cu numar pe clona (proba PGlite o acopera)');
  ELSE
    v_l := (v_d0 + 1) - (EXTRACT(ISODOW FROM v_d0 + 1)::integer - 1);
    v := pg_temp.p_rpc('authenticated', ow, 'citeste', jsonb_build_object('employee_ids', jsonb_build_array(v_e)), p1, v_l);
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v #> '{r,disponibilitate}') x(s)
                    WHERE x.s ->> 'resursa' = 'persoana' AND (x.s ->> 'id')::integer = v_e AND x.s ->> 'tip' = 'autorizatie') THEN
      RAISE EXCEPTION 'PROBA S5b: autorizatia care expira nu da semnal';
    END IF;
    IF position(v_sec IN v::text) > 0 THEN RAISE EXCEPTION 'PROBA S5b: numarul autorizatiei apare in raspuns'; END IF;
    RAISE NOTICE 'OK S5b: autorizatie care expira: semnal, fara numar';
  END IF;
END $s5b$;

-- -- S6 300 de mutari + eroarea la ultima ---------------------------------------------------------------------------------------------------
DO $s6$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; l3 date := current_setting('proba.l1')::date + 14; ow text := current_setting('proba.owner');
  v jsonb; v_st jsonb; v_muta jsonb; v_rau jsonb; v_t0 timestamptz; v_ms integer; v_f text; v_ultim jsonb;
BEGIN
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l3, 0, jsonb_build_array(pg_temp.p_ech('m1', 'M1', pg_temp.p_aloc(l3, 300)), pg_temp.p_ech('m2', 'M2', '[]'::jsonb))));
  IF (v #>> '{r,modificari,alocari_adaugate}') IS DISTINCT FROM '300' THEN RAISE EXCEPTION 'PROBA S6: cele 300 de alocari: %', left(v::text, 400); END IF;
  v_st := pg_temp.p_din_stare(v #> '{r,stare}');
  -- toate cele 300 trec din M1 in M2 (aceeasi resursa, aceeasi zi)
  v_muta := jsonb_set(jsonb_set(v_st, '{1,alocari}', v_st #> '{0,alocari}'), '{0,alocari}', '[]'::jsonb);
  v_t0 := clock_timestamp();
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l3, 1, v_muta));
  v_ms := (EXTRACT(EPOCH FROM clock_timestamp() - v_t0) * 1000)::integer;
  IF (v #>> '{r,modificari,alocari_mutate}') IS DISTINCT FROM '300' OR (v #>> '{r,modificari,alocari_adaugate}') IS DISTINCT FROM '0'
     OR (v #>> '{r,modificari,alocari_scoase}') IS DISTINCT FROM '0' THEN
    RAISE EXCEPTION 'PROBA S6: 300 de mutari: %', left(v::text, 400);
  END IF;
  IF v_ms > 2000 THEN RAISE EXCEPTION 'PROBA S6: 300 de mutari au durat % ms in baza (criteriul: sub 2.000 cap-coada)', v_ms; END IF;
  RAISE NOTICE 'OK S6: 300 de mutari intr-un apel = % ms (in baza, cu raspunsul complet)', v_ms;
  -- inapoi (toate in M1, M2 goala = v_st), dar ULTIMA mutare are o persoana inexistenta: refuz, nimic schimbat
  v_f := pg_temp.p_foto(p1);
  v_ultim := v_st #> ARRAY['0', 'alocari', (jsonb_array_length(v_st #> '{0,alocari}') - 1)::text];
  v_rau := jsonb_set(v_st, ARRAY['0', 'alocari', (jsonb_array_length(v_st #> '{0,alocari}') - 1)::text],
                     jsonb_build_object('data', v_ultim ->> 'data', 'employee_id', (SELECT max(id) + 100000 FROM public.employees)));
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l3, 2, v_rau));
  IF v ->> 'hint' IS DISTINCT FROM 'PLAN_RESURSA_NECUNOSCUTA' OR pg_temp.p_foto(p1) <> v_f THEN RAISE EXCEPTION 'PROBA S6: ultima mutare cu persoana inexistenta: %', v; END IF;
  -- eroare FORTATA la ultima scriere (inserarea alocarilor, DUPA stergerea lor din M2 si crearea unei echipe noi): CHECK temporar pe ultima resursa
  IF v_ultim ? 'employee_id' THEN
    EXECUTE format('ALTER TABLE public.executie_plan_alocari ADD CONSTRAINT proba_20270328a_ultima CHECK (employee_id IS DISTINCT FROM %s) NOT VALID', v_ultim ->> 'employee_id');
  ELSE
    EXECUTE format('ALTER TABLE public.executie_plan_alocari ADD CONSTRAINT proba_20270328a_ultima CHECK (active_id IS DISTINCT FROM %s) NOT VALID', v_ultim ->> 'active_id');
  END IF;
  v_rau := v_st || jsonb_build_array(pg_temp.p_ech('nou', 'Noua', '[]'::jsonb));
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l3, 2, v_rau));
  ALTER TABLE public.executie_plan_alocari DROP CONSTRAINT proba_20270328a_ultima;
  IF v ->> 'err' IS DISTINCT FROM '23514' OR pg_temp.p_foto(p1) <> v_f THEN RAISE EXCEPTION 'PROBA S6: eroarea fortata la ultima scriere: %', v; END IF;
  RAISE NOTICE 'OK S6: eroare la ultima mutare / la ultima scriere = zero modificari (echipe, alocari, versiune, jurnal)';
END $s6$;

-- -- S7 plafonul de 2.100 -------------------------------------------------------------------------------------------------------------------
DO $s7$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; l4 date := current_setting('proba.l1')::date + 21; ow text := current_setting('proba.owner'); v jsonb;
BEGIN
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l4, 0, jsonb_build_array(pg_temp.p_ech('x', 'X',
         (SELECT jsonb_agg(jsonb_build_object('data', l4 + z, 'employee_id', g)) FROM generate_series(1, 301) g, generate_series(0, 6) z)))));
  IF v ->> 'hint' IS DISTINCT FROM 'PLAN_PREA_MULTE_ALOCARI' THEN RAISE EXCEPTION 'PROBA S7: 2.107 alocari: %', v; END IF;
  IF (SELECT count(*) FROM pg_temp.p_res) < 300 THEN
    PERFORM pg_temp.p_neacoperit('S7: clona are sub 300 de oameni + utilaje (2.100 acceptate: proba PGlite)');
  ELSE
    v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p1, l4, 0, jsonb_build_array(pg_temp.p_ech('x', 'X', pg_temp.p_aloc(l4, 2100)))));
    IF (v #>> '{r,modificari,alocari_adaugate}') IS DISTINCT FROM '2100' THEN RAISE EXCEPTION 'PROBA S7: 2.100 alocari: %', left(v::text, 300); END IF;
  END IF;
  RAISE NOTICE 'OK S7: peste 2.100 = PLAN_PREA_MULTE_ALOCARI';
END $s7$;

-- -- S8 jurnalul ----------------------------------------------------------------------------------------------------------------------------
DO $s8$
DECLARE v_h text; v_q text;
BEGIN
  FOREACH v_q IN ARRAY ARRAY['UPDATE public.executie_plan_jurnal SET tip = tip', 'DELETE FROM public.executie_plan_operatii',
                             'UPDATE public.executie_plan_operatii SET rezultat = rezultat', 'TRUNCATE public.executie_plan_jurnal'] LOOP
    v_h := NULL;
    BEGIN
      EXECUTE v_q;
    EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS v_h = PG_EXCEPTION_HINT;
    END;
    IF v_h IS DISTINCT FROM 'PLAN_JURNAL_IMUABIL' THEN RAISE EXCEPTION 'PROBA S8: % nu e refuzat (operator)', v_q; END IF;
  END LOOP;
  IF (SELECT count(*) FROM public.executie_plan_jurnal) <> (SELECT count(*) FROM public.executie_plan_operatii)
     OR EXISTS (SELECT 1 FROM public.executie_plan_operatii o WHERE NOT EXISTS (SELECT 1 FROM public.executie_plan_jurnal j WHERE j.operatie_id = o.id)) THEN
    RAISE EXCEPTION 'PROBA S8: jurnalul nu are exact un rand pe operatie';
  END IF;
  RAISE NOTICE 'OK S8: jurnal + operatii doar-adaugare (si pentru operator); un rand de jurnal pe operatie (%)', (SELECT count(*) FROM public.executie_plan_operatii);
END $s8$;

-- -- S9 alt proiect -------------------------------------------------------------------------------------------------------------------------
DO $s9$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; l1 date := current_setting('proba.l1')::date; ow text := current_setting('proba.owner');
  p2 bigint; v jsonb; v_om jsonb; v_s jsonb;
BEGIN
  IF current_setting('proba.p2') = '' THEN PERFORM pg_temp.p_neacoperit('S9: clona are un singur proiect'); RETURN; END IF;
  p2 := current_setting('proba.p2')::bigint;
  v_om := (current_setting('proba.stare_l1')::jsonb) #> '{echipe,0,alocari,0}';
  v := pg_temp.p_rpc('authenticated', ow, 'salveaza', pg_temp.p_cer(p2, l1, 0, jsonb_build_array(pg_temp.p_ech('q', 'Q', jsonb_build_array(v_om)))));
  IF (v #>> '{r,ok}') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'PROBA S9: aceeasi resursa, aceeasi zi, alt proiect: %', v; END IF;
  v := pg_temp.p_rpc('authenticated', ow, 'citeste', NULL, p1, l1);
  SELECT x.s INTO v_s FROM jsonb_array_elements(v #> '{r,disponibilitate}') x(s)
   WHERE x.s ->> 'tip' = 'alt_proiect' AND (x.s ->> 'id')::bigint = coalesce((v_om ->> 'employee_id')::bigint, (v_om ->> 'active_id')::bigint)
     AND x.s ->> 'de_la' = v_om ->> 'data';
  IF v_s IS NULL OR v_s ->> 'nivel' <> 'avertisment' OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_s -> 'proiecte') p(x) WHERE (p.x ->> 'id')::bigint = p2) THEN
    RAISE EXCEPTION 'PROBA S9: semnalul alt_proiect lipseste / e gresit: %', v_s;
  END IF;
  RAISE NOTICE 'OK S9: alt proiect = permis, semnalat ca avertisment (cu numele, pentru owner)';
END $s9$;

SELECT 'PROBA_20270328a_GATA neacoperite=' || current_setting('proba.neacoperit') AS rezultat;
ROLLBACK;
