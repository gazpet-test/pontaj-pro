-- Proba pe CLONA pentru 20270328a (Executie / fila "Echipe": planul pe echipe, preluat din zi in zi). O ruleaza sesiunea coordonatoare,
-- DOAR pe clona, NU pe productie. Ordinea pe clona (fiecare pas prin runner-ul oficial, scripts/livrare_migrare.sh, cu plafonul standard):
--   1. aplicarea 20270328a; 2. aceasta proba; 3. proba de concurenta (20270328a_executie_plan_echipe_concurenta.sh);
--   4. revenirea (supabase/revenire/20270328a_executie_plan_echipe_ROLLBACK.sql; postconditiile ei cer: nimic ramas);
--   5. re-aplicarea; 6. aceasta proba din nou (acelasi rezultat).
--   psql -X -v ON_ERROR_STOP=1 -f supabase/tests/20270328a_executie_plan_echipe_clona.sql
-- Tot ce scrie e intr-O tranzactie ANULATA la final (ROLLBACK): clona ramane cum era (jurnalul e doar-adaugare; nimic din el nu se comite,
-- deci revenirea de la pasul 4 gaseste tabelele goale). ASCII, fara CR / BOM, fara \ir.
-- Apelurile se fac ca utilizator logat (SET LOCAL ROLE authenticated + claim-ul sub), exact ca ecranul; scrieri directe doar ca operator.
-- Cererea de salvare are forma ecranului: {proiect_id, luni, versiune, cheie, sursa, diferente}, cu `diferente` = iesirea lui diferente()
-- din src/echipePlan/echipePlanLogica.js (echipeNoi, echipeDizolvate, redenumite, sarcini, complete, mutari, gol); id-urile echipelor
-- = cele din citire (text), mutarile = {cheie o:/u:<id>, zi, de, la, deBaza, laBaza, exceptie}. Echivalenta cu JS: proba PGlite.
-- "Azi" = fn_executie_plan_azi() (ora Romaniei, reala); saptamanile probei sunt calculate din ea (viitoare, la 5-11 saptamani distanta).
-- Ce dovedeste (orice abatere = EXCEPTION -> ON_ERROR_STOP -> nimic comis):
--   S0 migrarea e cea livrata: cele 19 functii cu corpurile (md5 fara CR), DEFINER + EXECUTE authenticated doar cele 2 RPC-uri, RPC-ul
--      vechi de copiere absent, RLS pe cele 6 tabele, operatiile fara drept de citire; proiectele probei fara niciun plan.
--   S1 matricea de drepturi: anon / service_role = 42501; fara cont = PLAN_FARA_CONT; cont fara drept = PLAN_FARA_DREPT (citire si scriere);
--      viewer (daca exista pe clona) = citeste, nu scrie; DML direct = 42501; SELECT direct fara drept = 0 randuri.
--   S2 prima salvare (2 echipe noi, 42 de mutari din Nealocati); retrimitere = deja; aceeasi cheie cu alt continut / versiune veche /
--      aceeasi resursa de doua ori in zi / mutare care nu porneste din plan / exceptie contradictorie / nume dublu / dizolvare cu membri =
--      refuz, nimic scris; schimbul reciproc in aceeasi zi = 2 mutari; o exceptie "doar ziua" duminica + un om scos duminica.
--   S2b sarcina saptamanii + bifa "echipa completa" (cine / cand = serverul); bifa care nu porneste din plan = refuz; jurnalul pastreaza
--      de / la; RLS pe randuri EXISTENTE (5 tabele): owner-ul vede, un cont fara drept nu.
--   S3 trecutul: saptamana incheiata / prea departe = refuz; in saptamana curenta (daca azi nu e luni) ziua trecuta nu se muta / nu se
--      dizolva; azi se adauga; schimbarea sarcinii saptamanii fixeaza zilele trecute pe sarcina veche (decizia 8 = A); echipa noua incepe azi.
--   S4 preluarea: o saptamana fara plan propriu se citeste ca baza duminicii ultimei saptamani salvate (preluat_din, sursa), fara scrieri,
--      fara exceptii, fara bifa; dupa saptamani goale la fel; sursa gresita = PLAN_VERSIUNE; prima salvare o materializeaza atomic (echipe
--      noi cu id-uri noi, 7 zile de membri); a doua materializare (alta sesiune) = PLAN_VERSIUNE; schimbarea sursei dupa nu schimba
--      saptamana materializata; sursa schimbata intre citire si salvare = PLAN_VERSIUNE.
--   S5 date sensibile absente din raspuns (cu pana la 200 de oameni si 100 de utilaje candidati): doar cheile declarate.
--   S5b sursele cu text sensibil, pe randuri REALE: semnalul apare, textul nu (concediu cu observatii, autorizatie cu numar).
--   S5c listele pe datele REALE ale clonei: pontajul (prezenti / absenti pe zi, ziua de referinta, ultima zi cu prezenti) si alimentarile
--      (ultima aici, alt santier) recalculate independent din pontaj_records / logistica_alimentari; proiect fara santier = fara_santier.
--   S6 300 de mutari intr-un apel (cronometrate in baza, sub 2 s) + eroare la ULTIMA mutare (resursa inexistenta) = zero modificari +
--      eroare FORTATA la ultima scriere (CHECK temporar) = zero modificari (nici echipa noua, nici jurnalul).
--   S7 plafonul: 2.107 mutari = PLAN_PREA_MULTE_MUTARI; 2.100 acceptate (daca clona are >= 300 de oameni + utilaje; altfel NEACOPERIT).
--   S8 jurnalul si operatiile: doar adaugare (si pentru operator); un rand de jurnal pe operatie.
--   S9 alt proiect (daca exista): acelasi om, aceeasi zi pe proiectul 2 = PERMIS, semnalat alt_proiect; si din planul PRELUAT al proiectului 2.
--   "Nimic schimbat" = aceeasi fotografie completa a celor 6 tabele (toate coloanele si randurile, inclusiv operatiile si jurnalul).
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

-- citirea ca owner (raspunsul fara {"r"}); esecul = exceptie
CREATE FUNCTION pg_temp.p_cit(p_proiect bigint, p_luni date, p_cand jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql AS $h$
DECLARE v jsonb;
BEGIN
  v := pg_temp.p_rpc('authenticated', current_setting('proba.owner'), 'citeste', p_cand, p_proiect, p_luni);
  IF (v #>> '{r,ok}') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'PROBA: citirea %/% a esuat: %', p_proiect, p_luni, left(v::text, 300); END IF;
  RETURN v -> 'r';
END $h$;
-- salvarea ca owner: {"r": ...} sau {"err", "hint", "msg"}
CREATE FUNCTION pg_temp.p_sv(p_cer jsonb) RETURNS jsonb LANGUAGE sql AS $h$
  SELECT pg_temp.p_rpc('authenticated', current_setting('proba.owner'), 'salveaza', p_cer)
$h$;
-- diferentele, in forma lui diferente() (gol = nicio schimbare)
CREATE FUNCTION pg_temp.p_dif(p_noi jsonb DEFAULT '[]', p_diz jsonb DEFAULT '[]', p_ren jsonb DEFAULT '[]', p_sar jsonb DEFAULT '[]',
                              p_com jsonb DEFAULT '[]', p_mut jsonb DEFAULT '[]') RETURNS jsonb LANGUAGE sql AS $h$
  SELECT jsonb_build_object('echipeNoi', p_noi, 'echipeDizolvate', p_diz, 'redenumite', p_ren, 'sarcini', p_sar, 'complete', p_com,
                            'mutari', p_mut, 'gol', jsonb_array_length(p_noi) + jsonb_array_length(p_diz) + jsonb_array_length(p_ren)
                                                    + jsonb_array_length(p_sar) + jsonb_array_length(p_com) + jsonb_array_length(p_mut) = 0)
$h$;
-- cererea de salvare din starea CITITA (proiect, luni, versiune, sursa = exact ce a venit la citire), ca ecranul
CREATE FUNCTION pg_temp.p_cer(p_stare jsonb, p_dif jsonb, p_cheie text DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $h$
  SELECT jsonb_build_object('proiect_id', p_stare -> 'proiect_id', 'luni', p_stare -> 'luni', 'versiune', p_stare -> 'versiune',
                            'cheie', coalesce(p_cheie, gen_random_uuid()::text), 'sursa', coalesce(p_stare -> 'sursa', 'null'::jsonb),
                            'diferente', p_dif)
$h$;
-- o echipa noua a ecranului si o mutare (exceptie = echipa zilei diferita de cea de baza)
CREATE FUNCTION pg_temp.p_noua(p_id text, p_nume text, p_sarcina jsonb DEFAULT 'null') RETURNS jsonb LANGUAGE sql AS $h$
  SELECT jsonb_build_object('id', p_id, 'nume', p_nume, 'sarcina', p_sarcina)
$h$;
CREATE FUNCTION pg_temp.p_mut(p_cheie text, p_zi date, p_de text, p_la text, p_deb text, p_lab text) RETURNS jsonb LANGUAGE sql AS $h$
  SELECT jsonb_build_object('cheie', p_cheie, 'zi', p_zi, 'de', p_de, 'la', p_la, 'deBaza', p_deb, 'laBaza', p_lab,
                            'exceptie', p_la IS DISTINCT FROM p_lab)
$h$;
-- id-ul (text, ca in ecran) echipei cu numele dat, din starea citita
CREATE FUNCTION pg_temp.p_eid(p_stare jsonb, p_nume text) RETURNS text LANGUAGE sql AS $h$
  SELECT e.x ->> 'id' FROM jsonb_array_elements(p_stare -> 'echipe') e(x) WHERE e.x ->> 'nume' = p_nume
$h$;
-- echipa (text) a unei resurse intr-o zi din starea citita: [echipa zilei, echipa de baza] (null = fara rand / Nealocati)
CREATE FUNCTION pg_temp.p_unde(p_stare jsonb, p_cheie text, p_zi date) RETURNS text[] LANGUAGE sql AS $h$
  SELECT coalesce((SELECT ARRAY[a.x ->> 'echipa_id', a.x ->> 'echipa_baza_id'] FROM jsonb_array_elements(p_stare -> 'alocari') a(x)
                    WHERE (a.x ->> 'data')::date = p_zi
                      AND CASE WHEN p_cheie LIKE 'o:%' THEN a.x ->> 'employee_id' ELSE a.x ->> 'active_id' END = split_part(p_cheie, ':', 2)),
                  ARRAY[NULL, NULL]::text[])
$h$;
-- cheile unui obiect JSON, sortate
CREATE FUNCTION pg_temp.p_chei(p jsonb) RETURNS text[] LANGUAGE sql AS $h$
  SELECT ARRAY(SELECT k FROM jsonb_object_keys(p) k ORDER BY k COLLATE "C")
$h$;
-- resursele probei (umplute la S0): oamenii (activi intai) si utilajele, in ordinea id-ului
CREATE TEMP TABLE p_res (k serial, tip text, id integer) ON COMMIT DROP;
CREATE FUNCTION pg_temp.p_ch(p_k integer) RETURNS text LANGUAGE sql AS $h$
  SELECT CASE WHEN r.tip = 'om' THEN 'o:' ELSE 'u:' END || r.id FROM pg_temp.p_res r WHERE r.k = p_k
$h$;
-- mutarile primelor p_n perechi (resursa, zi) ale saptamanii din starea citita (resursele cu k > p_sari) spre echipa p_la (zi + baza);
-- de / deBaza = unde e resursa in starea citita (exact ca diferente())
CREATE FUNCTION pg_temp.p_spre(p_stare jsonb, p_n integer, p_la text, p_sari integer DEFAULT 0) RETURNS jsonb LANGUAGE sql AS $h$
  WITH h AS (SELECT coalesce(jsonb_object_agg(CASE WHEN a.x ? 'employee_id' THEN 'o:' || (a.x ->> 'employee_id') ELSE 'u:' || (a.x ->> 'active_id') END
                                              || '|' || (a.x ->> 'data'), jsonb_build_array(a.x ->> 'echipa_id', a.x ->> 'echipa_baza_id')), '{}'::jsonb) AS m
               FROM jsonb_array_elements(p_stare -> 'alocari') a(x)),
  q AS (SELECT r.k, CASE WHEN r.tip = 'om' THEN 'o:' ELSE 'u:' END || r.id AS ch, (p_stare ->> 'luni')::date + z.z AS d
          FROM pg_temp.p_res r CROSS JOIN generate_series(0, 6) z(z) WHERE r.k > p_sari ORDER BY r.k, z.z LIMIT p_n)
  SELECT coalesce(jsonb_agg(jsonb_build_object('cheie', q.ch, 'zi', q.d, 'de', h.m -> (q.ch || '|' || q.d) -> 0, 'la', p_la,
                                               'deBaza', h.m -> (q.ch || '|' || q.d) -> 1, 'laBaza', p_la, 'exceptie', false)
                            ORDER BY q.k, q.d), '[]'::jsonb)
    FROM q, h
$h$;
-- fotografia COMPLETA a celor 6 tabele (toate coloanele, toate randurile): "nimic schimbat" = aceeasi fotografie
CREATE FUNCTION pg_temp.p_foto() RETURNS text LANGUAGE sql AS $h$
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
-- un refuz asteptat (sqlstate + cod), cu fotografia neschimbata
CREATE FUNCTION pg_temp.p_refuz(p_s text, p_v jsonb, p_err text, p_hint text, p_foto text) RETURNS void LANGUAGE plpgsql AS $h$
BEGIN
  IF p_v ->> 'err' IS DISTINCT FROM p_err OR p_v ->> 'hint' IS DISTINCT FROM p_hint THEN
    RAISE EXCEPTION 'PROBA %: asteptat % / %, primit %', p_s, p_err, p_hint, left(p_v::text, 400);
  END IF;
  IF pg_temp.p_foto() <> p_foto THEN RAISE EXCEPTION 'PROBA %: refuzul a scris ceva', p_s; END IF;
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
      ('public.fn_executie_plan_chei(jsonb)', '80b72dcfa59729d1abcd9982a7ce24dd', false),
      ('public.fn_executie_plan_text_ok(text, integer)', '5d4aaf91c48c547d169e44a27244af7b', false),
      ('public.fn_executie_plan_id(jsonb, bigint)', 'b0964fb39e0ca869c0dc60179cd26c40', false),
      ('public.fn_executie_plan_canonic(text)', 'f2060659a4832c7dbe4722e0625bc03a', false),
      ('public.fn_executie_plan_sarcina_ok(jsonb)', '1ce129fa6d950c1bc6a3bd5ce5d4c47a', false),
      ('public.fn_executie_plan_valideaza(jsonb)', 'd4e051277d667fa2348e9e63e73885c1', false),
      ('public.fn_executie_plan_sursa(bigint, date)', '26c123572f802091fe38303164e18130', false),
      ('public.fn_executie_plan_membri(date, bigint, boolean, integer[], integer[])', '1c3847787cf7a6bb88671366a7064605', false),
      ('public.fn_executie_plan_stare(bigint, date)', 'f275026ce334bb2ab1bdeeef3c2807fb', false),
      ('public.fn_executie_plan_disponibilitate(bigint, date, integer[], integer[])', '7332c87f09fbffda788eb2b4dd336da4', false),
      ('public.fn_executie_plan_liste(bigint, date, integer[])', '2e9f6e3cdda6bacff722af337228ae4e', false),
      ('public.fn_executie_plan_raspuns(bigint, date, integer[], integer[])', '1e774f0eb1b14f4ea1507ee032506336', false),
      ('public.fn_executie_plan_aplica(jsonb, text)', '511b3c709545c8660c60d3bc5f3fb960', false),
      ('public.fn_executie_plan_citeste(bigint, date, jsonb)', '5fcd5e8b851a1149ee08eaf291bda505', true),
      ('public.fn_executie_plan_salveaza_lot(jsonb)', 'f21de22edbf6d36111df98790a6cffb9', true)) v(s, m, rpc) LOOP
    IF to_regprocedure(r.s) IS NULL
       OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure(r.s)) IS DISTINCT FROM r.m
       OR (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = to_regprocedure(r.s)) IS DISTINCT FROM r.rpc
       OR has_function_privilege('anon', r.s, 'EXECUTE') OR has_function_privilege('service_role', r.s, 'EXECUTE')
       OR has_function_privilege('authenticated', r.s, 'EXECUTE') IS DISTINCT FROM r.rpc THEN
      RAISE EXCEPTION 'PROBA S0: % nu e cea livrata (corp / DEFINER / EXECUTE)', r.s;
    END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
     AND (p.proname LIKE 'fn\_executie\_plan\_%' OR p.proname = 'trg_executie_plan_doar_adaugare');
  IF v_n <> 19 OR to_regprocedure('public.fn_executie_plan_copiaza_saptamana(jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'PROBA S0: % functii ale planului (asteptat 19, fara copierea saptamanii)', v_n;
  END IF;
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
  -- preluarea porneste din ULTIMA saptamana salvata a proiectului: proiectele probei trebuie sa nu aiba niciun plan
  IF EXISTS (SELECT 1 FROM public.executie_plan_saptamani s
              WHERE s.proiect_id IN (current_setting('proba.p1')::bigint, nullif(current_setting('proba.p2'), '')::bigint)) THEN
    RAISE EXCEPTION 'PROBA S0: proiectele probei au deja planuri pe clona (de rulat pe o clona fara planuri)';
  END IF;
  INSERT INTO pg_temp.p_res (tip, id) SELECT 'om', e.id FROM public.employees e ORDER BY e.active IS NOT TRUE, e.id LIMIT 400;
  INSERT INTO pg_temp.p_res (tip, id) SELECT 'utilaj', a.id FROM public.logistica_active a ORDER BY a.id LIMIT 300;
  IF (SELECT count(*) FROM pg_temp.p_res WHERE tip = 'om') < 10 OR (SELECT count(*) FROM pg_temp.p_res) < 60 THEN
    RAISE EXCEPTION 'PROBA S0: clona are sub 10 oameni / sub 60 de oameni + utilaje';
  END IF;
  RAISE NOTICE 'OK S0: migrarea livrata (19 functii, 2 RPC-uri, RLS, drepturi); azi = %, saptamana probei = %, resurse = %', v_azi, v_l1, (SELECT count(*) FROM pg_temp.p_res);
END $s0$;

-- -- S1 drepturile --------------------------------------------------------------------------------------------------------------------------
DO $s1$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; l1 date := current_setting('proba.l1')::date; ow text := current_setting('proba.owner');
  v jsonb; v_cer jsonb; v_strain text := gen_random_uuid()::text; v_viewer text; v_s text;
BEGIN
  v_cer := pg_temp.p_cer(jsonb_build_object('proiect_id', p1, 'luni', l1, 'versiune', 0, 'sursa', NULL),
                         pg_temp.p_dif(p_noi => jsonb_build_array(pg_temp.p_noua('n1', 'Proba S1'))));
  FOREACH v_s IN ARRAY ARRAY['anon', 'service_role'] LOOP
    IF (pg_temp.p_rpc(v_s, ow, 'citeste', NULL, p1, l1) ->> 'err') IS DISTINCT FROM '42501'
       OR (pg_temp.p_rpc(v_s, ow, 'salveaza', v_cer) ->> 'err') IS DISTINCT FROM '42501' THEN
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
  IF (v #>> '{r,ok}') IS DISTINCT FROM 'true' OR (v #>> '{r,poate_scrie}') IS DISTINCT FROM 'true' OR (v #>> '{r,stare,versiune}') IS DISTINCT FROM '0'
     OR (v #> '{r,stare,sursa}') IS DISTINCT FROM 'null'::jsonb OR jsonb_array_length(v #> '{r,stare,echipe}') <> 0 THEN
    RAISE EXCEPTION 'PROBA S1: owner-ul nu citeste saptamana goala (versiune 0, fara sursa, poate_scrie): %', left(v::text, 400);
  END IF;
  -- scriere / citire DIRECTA pe tabele (fara RPC)
  IF split_part(pg_temp.p_sql('authenticated', ow, format('INSERT INTO public.executie_plan_saptamani (proiect_id, luni, creat_de, modificat_de) VALUES (%s, %L, %L, %L)', p1, l1, ow, ow)), ':', 1) <> '42501'
     OR split_part(pg_temp.p_sql('authenticated', ow, 'UPDATE public.executie_plan_saptamani SET versiune = versiune'), ':', 1) <> '42501'
     OR split_part(pg_temp.p_sql('authenticated', ow, 'UPDATE public.executie_plan_echipe SET completa = completa'), ':', 1) <> '42501'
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
  IF EXISTS (SELECT 1 FROM public.executie_plan_saptamani s WHERE s.proiect_id = p1) THEN RAISE EXCEPTION 'PROBA S1: refuzurile / citirile au scris'; END IF;
  RAISE NOTICE 'OK S1: anon / service_role / fara cont / fara drept refuzati; owner citeste; DML direct refuzat; RLS';
END $s1$;

-- -- S2 salvare, retrimitere, versiune, refuzurile lui aplicaDiferente ----------------------------------------------------------------------
DO $s2$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; l1 date := current_setting('proba.l1')::date;
  st0 jsonb; st jsonb; v jsonb; v2 jsonb; v_cer jsonb; v_k text := gen_random_uuid()::text; v_f text; a text; b text;
BEGIN
  st0 := pg_temp.p_cit(p1, l1) -> 'stare';
  -- 2 echipe noi: resursele 1-3 in A, 4-6 in B, toate cele 7 zile (42 de mutari din Nealocati)
  v_cer := pg_temp.p_cer(st0, pg_temp.p_dif(p_noi => jsonb_build_array(pg_temp.p_noua('n1', 'Echipa A'), pg_temp.p_noua('n2', 'Echipa B')),
                                            p_mut => pg_temp.p_spre(st0, 21, 'n1') || pg_temp.p_spre(st0, 21, 'n2', 3)), v_k);
  v := pg_temp.p_sv(v_cer);
  IF (v #>> '{r,ok}') IS DISTINCT FROM 'true' OR (v #>> '{r,versiune}') IS DISTINCT FROM '1' OR (v #>> '{r,deja}') IS DISTINCT FROM 'false'
     OR (v #>> '{r,modificari,mutari}') IS DISTINCT FROM '42' OR (v #>> '{r,modificari,echipe_noi}') IS DISTINCT FROM '2'
     OR (v #>> '{r,modificari,materializata}') IS DISTINCT FROM 'true' OR (v #> '{r,preluat_din}') IS DISTINCT FROM 'null'::jsonb
     OR jsonb_array_length(v #> '{r,stare,echipe}') <> 2 OR jsonb_array_length(v #> '{r,stare,alocari}') <> 42
     OR (v #> '{r,echipe_noi}') ?& ARRAY['n1', 'n2'] IS NOT TRUE THEN
    RAISE EXCEPTION 'PROBA S2: prima salvare: %', left(v::text, 500);
  END IF;
  v_f := pg_temp.p_foto();
  v2 := pg_temp.p_sv(v_cer);
  IF (v2 #>> '{r,deja}') IS DISTINCT FROM 'true' OR (v2 #>> '{r,versiune}') IS DISTINCT FROM '1' OR (v2 #> '{r,echipe_noi}') IS DISTINCT FROM (v #> '{r,echipe_noi}')
     OR pg_temp.p_foto() <> v_f THEN
    RAISE EXCEPTION 'PROBA S2: retrimiterea cu aceeasi cheie: %', left(v2::text, 400);
  END IF;
  PERFORM pg_temp.p_refuz('S2 aceeasi cheie, alt continut', pg_temp.p_sv(jsonb_set(v_cer, '{diferente,echipeNoi,0,nume}', '"Alt nume"')),
                          'PT409', 'PLAN_CHEIE_ALT_CONTINUT', v_f);
  PERFORM pg_temp.p_refuz('S2 versiune veche', pg_temp.p_sv(pg_temp.p_cer(st0, v_cer -> 'diferente')), 'PT409', 'PLAN_VERSIUNE', v_f);
  st := v #> '{r,stare}';
  a := pg_temp.p_eid(st, 'Echipa A'); b := pg_temp.p_eid(st, 'Echipa B');
  PERFORM pg_temp.p_refuz('S2 aceeasi resursa de doua ori in zi', pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_mut => jsonb_build_array(
            pg_temp.p_mut(pg_temp.p_ch(1), l1, a, b, a, b), pg_temp.p_mut(pg_temp.p_ch(1), l1, a, NULL, a, NULL))))), 'PT400', 'PLAN_MUTARE_DUBLA', v_f);
  PERFORM pg_temp.p_refuz('S2 mutare care nu porneste din plan', pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_mut => jsonb_build_array(
            pg_temp.p_mut(pg_temp.p_ch(1), l1, NULL, b, NULL, b))))), 'PT409', 'PLAN_DIFERENTA_INVALIDA', v_f);
  PERFORM pg_temp.p_refuz('S2 exceptie contradictorie', pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_mut => jsonb_build_array(
            jsonb_set(pg_temp.p_mut(pg_temp.p_ch(1), l1, a, b, a, a), '{exceptie}', 'false'))))), 'PT400', 'PLAN_EXCEPTIE_CONTRADICTORIE', v_f);
  PERFORM pg_temp.p_refuz('S2 nume dublu (forma canonica)', pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_noi => jsonb_build_array(
            pg_temp.p_noua('n3', 'ECHIPA A'))))), 'PT422', 'PLAN_NUME_DUBLU', v_f);
  PERFORM pg_temp.p_refuz('S2 dizolvare cu membri (mutari lipsa)', pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_diz => jsonb_build_array(
            jsonb_build_object('id', b, 'nume', 'Echipa B'))))), 'PT422', 'PLAN_DIZOLVARE_INCOMPLETA', v_f);
  -- schimb reciproc: resursa 1 din A in B si resursa 4 din B in A, marti, intr-un apel (unicitatea pe zi nu se impiedica de ordine)
  v2 := pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_mut => jsonb_build_array(
          pg_temp.p_mut(pg_temp.p_ch(1), l1 + 1, a, b, a, b), pg_temp.p_mut(pg_temp.p_ch(4), l1 + 1, b, a, b, a)))));
  IF (v2 #>> '{r,modificari,mutari}') IS DISTINCT FROM '2' OR (v2 #>> '{r,versiune}') IS DISTINCT FROM '2'
     OR (v2 #>> '{r,modificari,materializata}') IS DISTINCT FROM 'false'
     OR pg_temp.p_unde(v2 #> '{r,stare}', pg_temp.p_ch(1), l1 + 1) IS DISTINCT FROM ARRAY[b, b]
     OR pg_temp.p_unde(v2 #> '{r,stare}', pg_temp.p_ch(4), l1 + 1) IS DISTINCT FROM ARRAY[a, a] THEN
    RAISE EXCEPTION 'PROBA S2: schimbul reciproc intre echipe: %', left(v2::text, 400);
  END IF;
  -- duminica: resursa 2 doar ziua in B (baza A) si resursa 3 scoasa (fara rand) - de verificat la preluare (S4)
  st := v2 #> '{r,stare}';
  v2 := pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_mut => jsonb_build_array(
          pg_temp.p_mut(pg_temp.p_ch(2), l1 + 6, a, b, a, a), pg_temp.p_mut(pg_temp.p_ch(3), l1 + 6, a, NULL, a, NULL)))));
  IF (v2 #>> '{r,versiune}') IS DISTINCT FROM '3' OR pg_temp.p_unde(v2 #> '{r,stare}', pg_temp.p_ch(2), l1 + 6) IS DISTINCT FROM ARRAY[b, a]
     OR pg_temp.p_unde(v2 #> '{r,stare}', pg_temp.p_ch(3), l1 + 6) IS DISTINCT FROM ARRAY[NULL, NULL]::text[] THEN
    RAISE EXCEPTION 'PROBA S2: exceptia de duminica / scoaterea: %', left(v2::text, 400);
  END IF;
  PERFORM set_config('proba.stare_l1', (v2 #> '{r,stare}')::text, true);
  RAISE NOTICE 'OK S2: prima salvare (versiune 1, 2 echipe, 42 de mutari); retrimitere = deja; alt continut / versiune veche / dublura / mutare din afara planului / exceptie contradictorie / nume dublu / dizolvare cu membri = refuz, nimic scris; schimb reciproc = 2 mutari; exceptie de duminica';
END $s2$;

-- -- S2b sarcina saptamanii + bifa "completa" + RLS pe randuri EXISTENTE ---------------------------------------------------------------------
DO $s2b$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; l1 date := current_setting('proba.l1')::date; ow text := current_setting('proba.owner');
  st jsonb; v jsonb; v_j record; v_t text; v_strain text := gen_random_uuid()::text; v_a text; v_b text; a text; b text; v_f text;
BEGIN
  st := current_setting('proba.stare_l1')::jsonb;
  a := pg_temp.p_eid(st, 'Echipa A'); b := pg_temp.p_eid(st, 'Echipa B');
  v := pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(
         p_sar => jsonb_build_array(jsonb_build_object('id', a, 'de', NULL, 'la', jsonb_build_object('tip', 'text', 'valoare', 'Sarcina saptamanii S2b'))),
         p_com => jsonb_build_array(jsonb_build_object('id', b, 'de', false, 'la', true)))));
  IF (v #>> '{r,versiune}') IS DISTINCT FROM '4' OR (v #>> '{r,modificari,sarcini}') IS DISTINCT FROM '1' OR (v #>> '{r,modificari,complete_puse}') IS DISTINCT FROM '1'
     OR (SELECT e.x ->> 'completa' FROM jsonb_array_elements(v #> '{r,stare,echipe}') e(x) WHERE e.x ->> 'id' = b) IS DISTINCT FROM 'true'
     OR (SELECT e.x ->> 'completa_de' FROM jsonb_array_elements(v #> '{r,stare,echipe}') e(x) WHERE e.x ->> 'id' = b) IS DISTINCT FROM ow
     OR (SELECT e.x ->> 'completa_la' FROM jsonb_array_elements(v #> '{r,stare,echipe}') e(x) WHERE e.x ->> 'id' = b) IS NULL
     OR (SELECT e.x ->> 'completa' FROM jsonb_array_elements(v #> '{r,stare,echipe}') e(x) WHERE e.x ->> 'id' = a) IS DISTINCT FROM 'false'
     OR (SELECT e.x #>> '{sarcina,valoare}' FROM jsonb_array_elements(v #> '{r,stare,echipe}') e(x) WHERE e.x ->> 'id' = a) IS DISTINCT FROM 'Sarcina saptamanii S2b' THEN
    RAISE EXCEPTION 'PROBA S2b: sarcina saptamanii + bifa completa: %', left(v::text, 500);
  END IF;
  SELECT j.echipe INTO v_j FROM public.executie_plan_jurnal j WHERE j.proiect_id = p1 AND j.luni = l1 ORDER BY j.id DESC LIMIT 1;
  IF (v_j.echipe -> 'sarcini' -> 0 -> 'de') IS DISTINCT FROM 'null'::jsonb OR (v_j.echipe #>> '{sarcini,0,la,valoare}') IS DISTINCT FROM 'Sarcina saptamanii S2b'
     OR (v_j.echipe #>> '{complete,0,id}') IS DISTINCT FROM b OR (v_j.echipe #>> '{complete,0,de}') IS DISTINCT FROM 'false'
     OR (v_j.echipe #>> '{complete,0,la}') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'PROBA S2b: jurnalul nu pastreaza de / la: %', v_j.echipe;
  END IF;
  -- bifa care nu porneste din plan (deja bifata) = refuz
  v_f := pg_temp.p_foto();
  PERFORM pg_temp.p_refuz('S2b bifa care nu porneste din plan', pg_temp.p_sv(pg_temp.p_cer(v #> '{r,stare}', pg_temp.p_dif(
            p_com => jsonb_build_array(jsonb_build_object('id', b, 'de', false, 'la', true))))), 'PT409', 'PLAN_DIFERENTA_INVALIDA', v_f);
  PERFORM set_config('proba.stare_l1', (v #> '{r,stare}')::text, true);
  -- RLS pe randuri existente: o sarcina pe zi pusa direct (operator) ca tabelul sa nu fie gol, scoasa dupa
  INSERT INTO public.executie_plan_echipe_zile (echipa_id, data, saptamana_id, proiect_id, luni, sarcina_tip, sarcina_valoare, creat_de)
  VALUES (a::bigint, l1 + 2, (v #>> '{r,saptamana_id}')::bigint, p1, l1, 'text', 'Proba RLS', ow::uuid);
  FOREACH v_t IN ARRAY ARRAY['executie_plan_saptamani', 'executie_plan_echipe', 'executie_plan_echipe_zile', 'executie_plan_alocari', 'executie_plan_jurnal'] LOOP
    v_a := pg_temp.p_sql('authenticated', ow, format('SELECT count(*) FROM public.%I WHERE proiect_id = %s', v_t, p1));
    v_b := pg_temp.p_sql('authenticated', v_strain, format('SELECT count(*) FROM public.%I', v_t));
    IF v_a !~ '^00000:[1-9]' OR v_b <> '00000:0' THEN
      RAISE EXCEPTION 'PROBA S2b: RLS pe %: owner % (asteptat > 0), cont fara drept % (asteptat 0)', v_t, v_a, v_b;
    END IF;
  END LOOP;
  DELETE FROM public.executie_plan_echipe_zile z WHERE z.echipa_id = a::bigint AND z.data = l1 + 2;
  RAISE NOTICE 'OK S2b: sarcina saptamanii + bifa completa (cine / cand = serverul), jurnal cu de / la; bifa din afara planului = refuz; RLS pe randuri existente (5 tabele)';
END $s2b$;

-- -- S3 trecutul ----------------------------------------------------------------------------------------------------------------------------
DO $s3$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; ow text := current_setting('proba.owner'); azi date := current_setting('proba.azi')::date;
  l0 date := azi - (EXTRACT(ISODOW FROM azi)::integer - 1); v jsonb; v_s bigint; v_e bigint; v_f text; st jsonb; e text; k1 text := pg_temp.p_ch(1);
BEGIN
  v_f := pg_temp.p_foto();
  PERFORM pg_temp.p_refuz('S3 saptamana incheiata', pg_temp.p_sv(pg_temp.p_cer(jsonb_build_object('proiect_id', p1, 'luni', l0 - 7, 'versiune', 0, 'sursa', NULL),
            pg_temp.p_dif(p_noi => jsonb_build_array(pg_temp.p_noua('t', 'T'))))), 'PT422', 'PLAN_SAPTAMANA_TRECUTA', v_f);
  PERFORM pg_temp.p_refuz('S3 prea departe', pg_temp.p_sv(pg_temp.p_cer(jsonb_build_object('proiect_id', p1, 'luni', l0 + 7 * 54, 'versiune', 0, 'sursa', NULL),
            pg_temp.p_dif(p_noi => jsonb_build_array(pg_temp.p_noua('t', 'T'))))), 'PT422', 'PLAN_PREA_DEPARTE', v_f);
  IF l0 = azi THEN
    PERFORM pg_temp.p_neacoperit('S3: azi e luni (nicio zi trecuta in saptamana curenta; regula: proba PGlite)');
    RETURN;
  END IF;
  -- planul saptamanii curente, scris direct ca operator (ca si cum ar fi fost salvat luni): echipa cu sarcina, resursa 1 luni
  INSERT INTO public.executie_plan_saptamani (proiect_id, luni, versiune, creat_de, modificat_de) VALUES (p1, l0, 1, ow::uuid, ow::uuid) RETURNING id INTO v_s;
  INSERT INTO public.executie_plan_echipe (saptamana_id, proiect_id, luni, denumire, ordine, sarcina_tip, sarcina_valoare, prima_zi, creat_de, modificat_de)
  VALUES (v_s, p1, l0, 'Echipa ieri', 0, 'text', 'Sarcina de luni', l0, ow::uuid, ow::uuid) RETURNING id INTO v_e;
  INSERT INTO public.executie_plan_alocari (proiect_id, saptamana_id, luni, data, employee_id, active_id, echipa_id, echipa_baza_id, ordine, creat_de)
  SELECT p1, v_s, l0, l0, CASE WHEN r.tip = 'om' THEN r.id END, CASE WHEN r.tip = 'utilaj' THEN r.id END, v_e, v_e, 0, ow::uuid FROM pg_temp.p_res r WHERE r.k = 1;
  v_f := pg_temp.p_foto();
  st := pg_temp.p_cit(p1, l0) -> 'stare';
  e := v_e::text;
  IF (st ->> 'versiune') IS DISTINCT FROM '1' OR (st -> 'sursa') IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'PROBA S3: citirea saptamanii curente: %', left(st::text, 300); END IF;
  PERFORM pg_temp.p_refuz('S3 mutarea zilei trecute', pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_mut => jsonb_build_array(
            pg_temp.p_mut(k1, l0, e, NULL, e, NULL))))), 'PT422', 'PLAN_ZI_TRECUTA', v_f);
  PERFORM pg_temp.p_refuz('S3 dizolvarea cu ziua trecuta mutata', pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(
            p_diz => jsonb_build_array(jsonb_build_object('id', e, 'nume', 'Echipa ieri')),
            p_mut => jsonb_build_array(pg_temp.p_mut(k1, l0, e, NULL, e, NULL))))), 'PT422', 'PLAN_ZI_TRECUTA', v_f);
  PERFORM pg_temp.p_refuz('S3 dizolvarea echipei cu trecut', pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(
            p_diz => jsonb_build_array(jsonb_build_object('id', e, 'nume', 'Echipa ieri'))))), 'PT422', 'PLAN_DIZOLVARE_INCOMPLETA', v_f);
  -- azi se adauga (resursa 2), trecutul ramane
  v := pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_mut => jsonb_build_array(pg_temp.p_mut(pg_temp.p_ch(2), azi, NULL, e, NULL, e)))));
  IF (v #>> '{r,ok}') IS DISTINCT FROM 'true' OR (v #>> '{r,modificari,mutari}') IS DISTINCT FROM '1' OR (v #>> '{r,versiune}') IS DISTINCT FROM '2'
     OR pg_temp.p_unde(v #> '{r,stare}', k1, l0) IS DISTINCT FROM ARRAY[e, e] THEN
    RAISE EXCEPTION 'PROBA S3: alocarea pe azi (cu trecutul pastrat): %', left(v::text, 400);
  END IF;
  -- sarcina saptamanii schimbata la mijlocul saptamanii: zilele trecute raman pe sarcina veche (fixate de server, decizia 8 = A)
  st := v #> '{r,stare}';
  v := pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_sar => jsonb_build_array(jsonb_build_object('id', e,
         'de', jsonb_build_object('tip', 'text', 'valoare', 'Sarcina de luni'), 'la', jsonb_build_object('tip', 'text', 'valoare', 'Alta sarcina'))))));
  IF (v #>> '{r,ok}') IS DISTINCT FROM 'true' OR (v #>> '{r,stare,echipe,0,sarcina,valoare}') IS DISTINCT FROM 'Alta sarcina'
     OR (v #>> '{r,modificari,sarcini_zi_fixate}') IS DISTINCT FROM (azi - l0)::text
     OR (SELECT count(*) FROM jsonb_array_elements(v #> '{r,stare,echipe,0,zile}') z(x)
          WHERE (z.x ->> 'data')::date < azi AND z.x #>> '{sarcina,valoare}' = 'Sarcina de luni') <> azi - l0 THEN
    RAISE EXCEPTION 'PROBA S3: fixarea zilelor trecute la schimbarea sarcinii saptamanii: %', left(v::text, 500);
  END IF;
  IF (SELECT jsonb_array_length(j.sarcini_zi -> 'fixate') FROM public.executie_plan_jurnal j WHERE j.proiect_id = p1 AND j.luni = l0 ORDER BY j.id DESC LIMIT 1) <> azi - l0 THEN
    RAISE EXCEPTION 'PROBA S3: jurnalul nu are sarcinile pe zi fixate';
  END IF;
  -- a doua schimbare: zilele trecute sunt deja fixate, nimic nou fixat
  st := v #> '{r,stare}';
  v := pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_sar => jsonb_build_array(jsonb_build_object('id', e,
         'de', jsonb_build_object('tip', 'text', 'valoare', 'Alta sarcina'), 'la', NULL)))));
  IF (v #>> '{r,modificari,sarcini_zi_fixate}') IS DISTINCT FROM '0' OR (v #> '{r,stare,echipe,0,sarcina}') IS DISTINCT FROM 'null'::jsonb THEN
    RAISE EXCEPTION 'PROBA S3: a doua schimbare a sarcinii: %', left(v::text, 400);
  END IF;
  -- bifa (decizia owner-ului 30.12.2026): echipa schimbata fara intrare in `complete` = serverul ii scoate bifa; rebifarea in acelasi lot =
  -- intrare explicita {true, true}; {true, true} pe o echipa neschimbata = refuz de forma
  v := pg_temp.p_sv(pg_temp.p_cer(v #> '{r,stare}', pg_temp.p_dif(p_com => jsonb_build_array(jsonb_build_object('id', e, 'de', false, 'la', true)))));
  IF (v #>> '{r,stare,echipe,0,completa}') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'PROBA S3: bifa pusa: %', left(v::text, 300); END IF;
  v_f := pg_temp.p_foto();
  PERFORM pg_temp.p_refuz('S3 {true, true} pe echipa neschimbata', pg_temp.p_sv(pg_temp.p_cer(v #> '{r,stare}', pg_temp.p_dif(
            p_com => jsonb_build_array(jsonb_build_object('id', e, 'de', true, 'la', true))))), 'PT400', 'PLAN_ECHIPA_INVALIDA', v_f);
  v := pg_temp.p_sv(pg_temp.p_cer(v #> '{r,stare}', pg_temp.p_dif(p_mut => jsonb_build_array(pg_temp.p_mut(pg_temp.p_ch(3), azi, NULL, e, NULL, e)))));
  IF (v #>> '{r,stare,echipe,0,completa}') IS DISTINCT FROM 'false' OR (v #>> '{r,modificari,complete_scoase}') IS DISTINCT FROM '1'
     OR (v #> '{r,stare,echipe,0,completa_de}') IS DISTINCT FROM 'null'::jsonb THEN
    RAISE EXCEPTION 'PROBA S3: echipa schimbata nu si-a pierdut bifa: %', left(v::text, 400);
  END IF;
  v := pg_temp.p_sv(pg_temp.p_cer(v #> '{r,stare}', pg_temp.p_dif(p_com => jsonb_build_array(jsonb_build_object('id', e, 'de', false, 'la', true)))));
  v := pg_temp.p_sv(pg_temp.p_cer(v #> '{r,stare}', pg_temp.p_dif(
         p_ren => jsonb_build_array(jsonb_build_object('id', e, 'de', 'Echipa ieri', 'la', 'Echipa de ieri')),
         p_com => jsonb_build_array(jsonb_build_object('id', e, 'de', true, 'la', true)))));
  IF (v #>> '{r,stare,echipe,0,completa}') IS DISTINCT FROM 'true' OR (v #>> '{r,stare,echipe,0,nume}') IS DISTINCT FROM 'Echipa de ieri' THEN
    RAISE EXCEPTION 'PROBA S3: redenumire + rebifare in acelasi lot: %', left(v::text, 400);
  END IF;
  -- o echipa noua azi: prima ei zi = azi
  v := pg_temp.p_sv(pg_temp.p_cer(v #> '{r,stare}', pg_temp.p_dif(p_noi => jsonb_build_array(
         pg_temp.p_noua('azi', 'Echipa de azi', jsonb_build_object('tip', 'activitate', 'valoare', 'Montaj'))))));
  IF (SELECT x.e ->> 'prima_zi' FROM jsonb_array_elements(v #> '{r,stare,echipe}') x(e) WHERE x.e ->> 'nume' = 'Echipa de azi') IS DISTINCT FROM azi::text THEN
    RAISE EXCEPTION 'PROBA S3: echipa noua din mijlocul saptamanii nu incepe azi: %', left(v::text, 400);
  END IF;
  -- un nume eliberat in aceeasi salvare (jak r8): echipa noua ia numele unei echipe redenumite, apoi al uneia dizolvate
  v := pg_temp.p_sv(pg_temp.p_cer(v #> '{r,stare}', pg_temp.p_dif(
         p_noi => jsonb_build_array(pg_temp.p_noua('lib1', 'Echipa de ieri')),
         p_ren => jsonb_build_array(jsonb_build_object('id', e, 'de', 'Echipa de ieri', 'la', 'Echipa veche')))));
  IF v ? 'err' OR pg_temp.p_eid(v #> '{r,stare}', 'Echipa veche') IS DISTINCT FROM e OR pg_temp.p_eid(v #> '{r,stare}', 'Echipa de ieri') IS NULL THEN
    RAISE EXCEPTION 'PROBA S3: echipa noua cu numele unei echipe redenumite in aceeasi salvare: %', left(v::text, 400);
  END IF;
  v := pg_temp.p_sv(pg_temp.p_cer(v #> '{r,stare}', pg_temp.p_dif(
         p_noi => jsonb_build_array(pg_temp.p_noua('lib2', 'Echipa de ieri')),
         p_diz => jsonb_build_array(jsonb_build_object('id', pg_temp.p_eid(v #> '{r,stare}', 'Echipa de ieri'), 'nume', 'Echipa de ieri')))));
  IF v ? 'err' OR (v #>> '{r,echipe_noi,lib2}') IS NULL OR pg_temp.p_eid(v #> '{r,stare}', 'Echipa de ieri') IS DISTINCT FROM (v #>> '{r,echipe_noi,lib2}') THEN
    RAISE EXCEPTION 'PROBA S3: echipa noua cu numele unei echipe dizolvate in aceeasi salvare: %', left(v::text, 400);
  END IF;
  RAISE NOTICE 'OK S3: saptamana incheiata / prea departe = refuz; ziua trecuta nu se muta / nu se dizolva; azi se adauga; sarcina noua fixeaza % zile trecute; bifa scoasa de server la schimbare, rebifarea explicita; echipa noua incepe azi; nume eliberat in aceeasi salvare (redenumire / dizolvare) = permis', azi - l0;
END $s3$;

-- -- S4 preluarea din zi in zi + materializarea ------------------------------------------------------------------------------------------------
DO $s4$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; l1 date := current_setting('proba.l1')::date;
  sl1 jsonb := current_setting('proba.stare_l1')::jsonb; a text; b text; na text; nb text;
  r jsonb; st jsonb; st3 jsonb; v jsonb; v2 jsonb; v_f text; v_cer jsonb; i integer;
BEGIN
  a := pg_temp.p_eid(sl1, 'Echipa A'); b := pg_temp.p_eid(sl1, 'Echipa B');
  v_f := pg_temp.p_foto();
  -- saptamana urmatoare, fara plan propriu: baza duminicii l1 (resursele 1, 2 in A, 4, 5, 6 in B; 3 scoasa duminica), 7 zile
  r := pg_temp.p_cit(p1, l1 + 7);
  st := r -> 'stare';
  IF (st ->> 'versiune') IS DISTINCT FROM '0' OR (st -> 'saptamana_id') IS DISTINCT FROM 'null'::jsonb
     OR (st ->> 'preluat_din') IS DISTINCT FROM (l1 + 6)::text
     OR (st -> 'sursa') IS DISTINCT FROM jsonb_build_object('zi', l1 + 6, 'versiune', (sl1 ->> 'versiune')::bigint)
     OR jsonb_array_length(st -> 'echipe') <> 2 OR pg_temp.p_eid(st, 'Echipa A') IS DISTINCT FROM a OR pg_temp.p_eid(st, 'Echipa B') IS DISTINCT FROM b
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(st -> 'echipe') e(x)
                 WHERE e.x ->> 'completa' <> 'false' OR e.x -> 'zile' <> '[]'::jsonb OR e.x ->> 'prima_zi' <> (l1 + 7)::text)
     OR jsonb_array_length(st -> 'alocari') <> 35 THEN
    RAISE EXCEPTION 'PROBA S4: citirea preluata: %', left(st::text, 600);
  END IF;
  FOR i IN 0 .. 6 LOOP
    IF pg_temp.p_unde(st, pg_temp.p_ch(1), l1 + 7 + i) IS DISTINCT FROM ARRAY[a, a]
       OR pg_temp.p_unde(st, pg_temp.p_ch(2), l1 + 7 + i) IS DISTINCT FROM ARRAY[a, a]
       OR pg_temp.p_unde(st, pg_temp.p_ch(3), l1 + 7 + i) IS DISTINCT FROM ARRAY[NULL, NULL]::text[]
       OR pg_temp.p_unde(st, pg_temp.p_ch(4), l1 + 7 + i) IS DISTINCT FROM ARRAY[b, b] THEN
      RAISE EXCEPTION 'PROBA S4: preluarea zilei % (baza duminicii, fara exceptii): %', l1 + 7 + i, left(st::text, 400);
    END IF;
  END LOOP;
  IF pg_temp.p_foto() <> v_f THEN RAISE EXCEPTION 'PROBA S4: citirea preluata a scris ceva'; END IF;
  -- dupa saptamani fara plan (ex. o luna): tot din duminica l1
  IF (pg_temp.p_cit(p1, l1 + 28) #> '{stare,sursa}') IS DISTINCT FROM (st -> 'sursa') THEN RAISE EXCEPTION 'PROBA S4: preluarea peste saptamani goale'; END IF;
  -- sursa gresita = PLAN_VERSIUNE / forma gresita = PLAN_CERERE_INVALIDA; nimic scris
  v_cer := pg_temp.p_cer(st, pg_temp.p_dif(p_mut => jsonb_build_array(pg_temp.p_mut(pg_temp.p_ch(1), l1 + 8, a, b, a, b))));
  PERFORM pg_temp.p_refuz('S4 fara sursa', pg_temp.p_sv(jsonb_set(v_cer, '{sursa}', 'null')), 'PT409', 'PLAN_VERSIUNE', v_f);
  PERFORM pg_temp.p_refuz('S4 sursa cu alta versiune', pg_temp.p_sv(jsonb_set(v_cer, '{sursa,versiune}', '1')), 'PT409', 'PLAN_VERSIUNE', v_f);
  PERFORM pg_temp.p_refuz('S4 sursa care nu e duminica', pg_temp.p_sv(jsonb_set(v_cer, '{sursa,zi}', to_jsonb(l1 + 5))), 'PT400', 'PLAN_CERERE_INVALIDA', v_f);
  -- materializarea: prima salvare (resursa 1 trece marti in B)
  v := pg_temp.p_sv(v_cer);
  IF (v #>> '{r,ok}') IS DISTINCT FROM 'true' OR (v #>> '{r,versiune}') IS DISTINCT FROM '1' OR (v #>> '{r,modificari,materializata}') IS DISTINCT FROM 'true'
     OR (v #>> '{r,modificari,alocari_preluate}') IS DISTINCT FROM '35' OR (v #>> '{r,modificari,mutari}') IS DISTINCT FROM '1'
     OR (v #>> '{r,preluat_din}') IS DISTINCT FROM (l1 + 6)::text OR (v #> '{r,echipe_preluate}') ?& ARRAY[a, b] IS NOT TRUE
     OR (v #>> '{r,stare,preluat_din}') IS DISTINCT FROM (l1 + 6)::text OR (v #> '{r,stare,sursa}') IS DISTINCT FROM 'null'::jsonb THEN
    RAISE EXCEPTION 'PROBA S4: materializarea: %', left(v::text, 600);
  END IF;
  st := v #> '{r,stare}';
  na := pg_temp.p_eid(st, 'Echipa A'); nb := pg_temp.p_eid(st, 'Echipa B');
  IF na IS NULL OR nb IS NULL OR na = a OR nb = b OR na <> (v #>> ARRAY['r', 'echipe_preluate', a]) OR nb <> (v #>> ARRAY['r', 'echipe_preluate', b])
     OR pg_temp.p_unde(st, pg_temp.p_ch(1), l1 + 8) IS DISTINCT FROM ARRAY[nb, nb]
     OR pg_temp.p_unde(st, pg_temp.p_ch(2), l1 + 13) IS DISTINCT FROM ARRAY[na, na]
     OR jsonb_array_length(st -> 'alocari') <> 35
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(st -> 'echipe') e(x) WHERE e.x ->> 'completa' <> 'false') THEN
    RAISE EXCEPTION 'PROBA S4: saptamana materializata (echipe noi, membri, fara bifa): %', left(st::text, 600);
  END IF;
  IF (SELECT j.preluare ->> 'din' FROM public.executie_plan_jurnal j WHERE j.proiect_id = p1 AND j.luni = l1 + 7 ORDER BY j.id DESC LIMIT 1) IS DISTINCT FROM (l1 + 6)::text THEN
    RAISE EXCEPTION 'PROBA S4: jurnalul nu are preluarea';
  END IF;
  -- a doua sesiune care materializeaza aceeasi saptamana (cu citirea ei, alta cheie) = PLAN_VERSIUNE
  v_f := pg_temp.p_foto();
  PERFORM pg_temp.p_refuz('S4 a doua materializare', pg_temp.p_sv(pg_temp.p_cer(r -> 'stare', v_cer -> 'diferente')), 'PT409', 'PLAN_VERSIUNE', v_f);
  -- schimbarea sursei (l1, duminica) dupa materializare nu schimba saptamana materializata
  v2 := pg_temp.p_sv(pg_temp.p_cer(sl1, pg_temp.p_dif(p_mut => jsonb_build_array(pg_temp.p_mut(pg_temp.p_ch(5), l1 + 6, b, NULL, b, NULL)))));
  IF (v2 #>> '{r,ok}') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'PROBA S4: schimbarea sursei: %', left(v2::text, 300); END IF;
  IF (pg_temp.p_cit(p1, l1 + 7) #> '{stare,alocari}') IS DISTINCT FROM (st -> 'alocari') THEN
    RAISE EXCEPTION 'PROBA S4: saptamana materializata s-a schimbat dupa sursa';
  END IF;
  -- saptamana de dupa: acum din duminica l1 + 7 (ultima salvata); sursa schimbata intre citire si salvare = PLAN_VERSIUNE
  st3 := pg_temp.p_cit(p1, l1 + 14) -> 'stare';
  IF (st3 -> 'sursa') IS DISTINCT FROM jsonb_build_object('zi', l1 + 13, 'versiune', 1) THEN RAISE EXCEPTION 'PROBA S4: sursa saptamanii l1+14: %', st3 -> 'sursa'; END IF;
  v2 := pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_mut => jsonb_build_array(pg_temp.p_mut(pg_temp.p_ch(6), l1 + 9, nb, NULL, nb, NULL)))));
  IF (v2 #>> '{r,versiune}') IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'PROBA S4: a doua salvare a saptamanii materializate: %', left(v2::text, 300); END IF;
  v_f := pg_temp.p_foto();
  PERFORM pg_temp.p_refuz('S4 sursa schimbata intre citire si salvare', pg_temp.p_sv(pg_temp.p_cer(st3, pg_temp.p_dif(p_noi => jsonb_build_array(
            pg_temp.p_noua('n9', 'Echipa C'))))), 'PT409', 'PLAN_VERSIUNE', v_f);
  st3 := pg_temp.p_cit(p1, l1 + 14) -> 'stare';
  v2 := pg_temp.p_sv(pg_temp.p_cer(st3, pg_temp.p_dif()));
  IF (v2 #>> '{r,versiune}') IS DISTINCT FROM '1' OR (v2 #>> '{r,modificari,materializata}') IS DISTINCT FROM 'true'
     OR (v2 #>> '{r,modificari,alocari_preluate}') IS DISTINCT FROM (jsonb_array_length(st3 -> 'alocari'))::text THEN
    RAISE EXCEPTION 'PROBA S4: materializarea fara alte schimbari (salvare goala): %', left(v2::text, 400);
  END IF;
  RAISE NOTICE 'OK S4: preluarea (baza duminicii, fara exceptii / bifa, fara scrieri, si peste saptamani goale); sursa gresita = refuz; materializarea atomica (35 de randuri, echipe noi); a doua materializare = PLAN_VERSIUNE; sursa schimbata dupa / intre citire si salvare';
END $s4$;

-- -- S5 date sensibile ----------------------------------------------------------------------------------------------------------------------
DO $s5$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; l1 date := current_setting('proba.l1')::date;
  v jsonb; v_t text; v_k text; v_emp integer[]; v_n integer;
BEGIN
  v_emp := ARRAY(SELECT r.id FROM pg_temp.p_res r WHERE r.tip = 'om' ORDER BY r.k LIMIT 200);
  v := pg_temp.p_cit(p1, l1, jsonb_build_object('employee_ids', to_jsonb(v_emp),
         'active_ids', to_jsonb(ARRAY(SELECT r.id FROM pg_temp.p_res r WHERE r.tip = 'utilaj' ORDER BY r.k LIMIT 100))));
  IF pg_temp.p_chei(v) IS DISTINCT FROM ARRAY['alimentari', 'azi', 'disponibilitate', 'ok', 'poate_scrie', 'pontaj', 'stare'] THEN
    RAISE EXCEPTION 'PROBA S5: cheile raspunsului: %', pg_temp.p_chei(v);
  END IF;
  v_t := lower(v::text);
  FOREACH v_k IN ARRAY ARRAY['"cnp"', '"salariu', '"observatii"', '"diagnostic', '"numar_autorizatie"', '"pdf_url"', '"fisier', '"motiv', '"tip_concediu',
                             '"name"', '"telefon', '"email', '"litri', '"pret', '"card', '"sofer', '"norma', '"ore"'] LOOP
    IF position(v_k IN v_t) > 0 THEN RAISE EXCEPTION 'PROBA S5: cheie sensibila % in raspuns', v_k; END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM jsonb_array_elements(v -> 'disponibilitate') x(s), jsonb_object_keys(x.s) k
   WHERE k NOT IN ('resursa', 'id', 'tip', 'nivel', 'de_la', 'pana_la', 'proiecte', 'si_altele');
  IF v_n > 0 THEN RAISE EXCEPTION 'PROBA S5: semnale cu chei nedeclarate'; END IF;
  SELECT count(*) INTO v_n FROM jsonb_array_elements(v -> 'disponibilitate') x(s)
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
  RAISE NOTICE 'OK S5: % semnale; doar cheile declarate; nicio cheie / valoare sensibila', jsonb_array_length(v -> 'disponibilitate');
END $s5$;

-- -- S5b sursele cu text sensibil, pe randuri REALE ale clonei: semnalul apare, textul nu --------------------------------------------------
-- (cererea de concediu cu observatii, autorizatia cu numar): se citeste saptamana in care randul da semnal, cu omul lui ca candidat
DO $s5b$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; v jsonb; v_l date; v_tip text;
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
    v := pg_temp.p_cit(p1, v_l, jsonb_build_object('employee_ids', jsonb_build_array(v_e)));
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v -> 'disponibilitate') x(s)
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
    v := pg_temp.p_cit(p1, v_l, jsonb_build_object('employee_ids', jsonb_build_array(v_e)));
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v -> 'disponibilitate') x(s)
                    WHERE x.s ->> 'resursa' = 'persoana' AND (x.s ->> 'id')::integer = v_e AND x.s ->> 'tip' = 'autorizatie') THEN
      RAISE EXCEPTION 'PROBA S5b: autorizatia care expira nu da semnal';
    END IF;
    IF position(v_sec IN v::text) > 0 THEN RAISE EXCEPTION 'PROBA S5b: numarul autorizatiei apare in raspuns'; END IF;
    RAISE NOTICE 'OK S5b: autorizatie care expira: semnal, fara numar';
  END IF;
END $s5b$;

-- -- S5c listele (pontaj, alimentari) pe datele REALE, recalculate independent -------------------------------------------------------------
-- regula pontajului: norma goala (NULL / spatii) = prezent, altfel absent; prezent + absent in aceeasi zi = prezent; ziua de referinta =
-- ultima zi ANTERIOARA cu prezenti (45 de zile); alimentari: ultima pe santier pana duminica, alt santier = mai recent in afara lui (60 de zile)
DO $s5c$
DECLARE v_p bigint; v_s bigint; v_d date; v_l date; v jsonb; v_t0 timestamptz; v_ms integer; v_zi date; v_ref date; v_n integer; r record;
BEGIN
  SELECT pr.id, pr.site_id, max(pz.date) INTO v_p, v_s, v_d
    FROM public.executie_proiecte pr JOIN public.pontaj_records pz ON pz.site_id = pr.site_id AND pz.employee_id IS NOT NULL
   GROUP BY pr.id, pr.site_id ORDER BY max(pz.date) DESC, pr.id LIMIT 1;
  IF v_p IS NULL THEN
    PERFORM pg_temp.p_neacoperit('S5c: niciun proiect cu santier si pontaj pe clona (listele: proba PGlite)');
  ELSE
    v_l := v_d - (EXTRACT(ISODOW FROM v_d)::integer - 1);
    v_t0 := clock_timestamp();
    v := pg_temp.p_cit(v_p, v_l);
    v_ms := (EXTRACT(EPOCH FROM clock_timestamp() - v_t0) * 1000)::integer;
    IF (v #>> '{pontaj,stare}') IS DISTINCT FROM 'ok' OR (v #>> '{alimentari,stare}') IS DISTINCT FROM 'ok' THEN
      RAISE EXCEPTION 'PROBA S5c: listele proiectului cu santier: %', left(v::text, 300);
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(v -> 'pontaj') k WHERE k NOT IN ('stare', 'fereastra_zile', 'referinte', 'ultima_zi_cu_prezenti', 'zile'))
       OR EXISTS (SELECT 1 FROM jsonb_each(v #> '{pontaj,zile}') z, jsonb_object_keys(z.value) k WHERE k NOT IN ('prezenti', 'absenti'))
       OR EXISTS (SELECT 1 FROM jsonb_object_keys(v -> 'alimentari') k WHERE k NOT IN ('stare', 'fereastra_alt_santier_zile', 'zile_cu_alimentari', 'active'))
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(v #> '{alimentari,active}') a(x), jsonb_object_keys(a.x) k WHERE k NOT IN ('active_id', 'ultima_aici', 'alt_santier')) THEN
      RAISE EXCEPTION 'PROBA S5c: listele au chei nedeclarate';
    END IF;
    -- prezenti / absenti pe ziua cu ultimul pontaj si pe ziua ei de referinta
    v_ref := (SELECT max(q.date) FROM public.pontaj_records q WHERE q.site_id = v_s AND q.employee_id IS NOT NULL AND q.date < v_d AND q.date >= v_d - 45
                AND (q.norma IS NULL OR btrim(q.norma) = ''));
    IF (v #>> ARRAY['pontaj', 'referinte', v_d::text]) IS DISTINCT FROM v_ref::text THEN
      RAISE EXCEPTION 'PROBA S5c: ziua de referinta a lui %: % (asteptat %)', v_d, v #>> ARRAY['pontaj', 'referinte', v_d::text], v_ref;
    END IF;
    FOREACH v_zi IN ARRAY ARRAY[v_d, v_ref] LOOP
      CONTINUE WHEN v_zi IS NULL;
      IF ARRAY(SELECT x::integer FROM jsonb_array_elements_text(coalesce(v #> ARRAY['pontaj', 'zile', v_zi::text, 'prezenti'], '[]')) x ORDER BY 1)
           IS DISTINCT FROM ARRAY(SELECT q.employee_id FROM public.pontaj_records q WHERE q.site_id = v_s AND q.date = v_zi AND q.employee_id IS NOT NULL
                                   GROUP BY q.employee_id HAVING bool_or(q.norma IS NULL OR btrim(q.norma) = '') ORDER BY 1)
         OR ARRAY(SELECT x::integer FROM jsonb_array_elements_text(coalesce(v #> ARRAY['pontaj', 'zile', v_zi::text, 'absenti'], '[]')) x ORDER BY 1)
           IS DISTINCT FROM ARRAY(SELECT q.employee_id FROM public.pontaj_records q WHERE q.site_id = v_s AND q.date = v_zi AND q.employee_id IS NOT NULL
                                   GROUP BY q.employee_id HAVING NOT bool_or(q.norma IS NULL OR btrim(q.norma) = '') ORDER BY 1) THEN
        RAISE EXCEPTION 'PROBA S5c: prezentii / absentii zilei % nu se potrivesc cu pontajul', v_zi;
      END IF;
    END LOOP;
    IF (v #>> '{pontaj,ultima_zi_cu_prezenti}') IS DISTINCT FROM
       (SELECT max(q.date)::text FROM public.pontaj_records q WHERE q.site_id = v_s AND q.employee_id IS NOT NULL
           AND q.date BETWEEN v_l - 45 AND v_l + 6 AND (q.norma IS NULL OR btrim(q.norma) = '')) THEN
      RAISE EXCEPTION 'PROBA S5c: ultima zi cu prezenti';
    END IF;
    -- alimentarile: fiecare utilaj alimentat pe santier pana duminica apare, cu ultima data si alt_santier recalculate
    v_n := 0;
    FOR r IN SELECT a.active_id, max(a.data_alimentare) AS u FROM public.logistica_alimentari a
              WHERE a.site_id = v_s AND a.data_alimentare <= v_l + 6 AND a.active_id IS NOT NULL GROUP BY a.active_id LOOP
      v_n := v_n + 1;
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v #> '{alimentari,active}') x(e)
                      WHERE (x.e ->> 'active_id')::integer = r.active_id AND x.e ->> 'ultima_aici' = r.u::text
                        AND (x.e ->> 'alt_santier')::boolean = EXISTS (SELECT 1 FROM public.logistica_alimentari o
                              WHERE o.active_id = r.active_id AND o.site_id IS DISTINCT FROM v_s AND o.data_alimentare > r.u
                                AND o.data_alimentare BETWEEN v_l + 6 - 60 AND v_l + 6)) THEN
        RAISE EXCEPTION 'PROBA S5c: utilajul % (ultima alimentare aici %) lipseste sau are alt_santier gresit', r.active_id, r.u;
      END IF;
    END LOOP;
    RAISE NOTICE 'OK S5c: pontajul (ziua %, referinta %) si alimentarile (% utilaje) recalculate = cele din raspuns; citirea completa = % ms', v_d, v_ref, v_n, v_ms;
  END IF;
  SELECT pr.id INTO v_p FROM public.executie_proiecte pr WHERE pr.site_id IS NULL ORDER BY pr.id LIMIT 1;
  IF v_p IS NULL THEN
    PERFORM pg_temp.p_neacoperit('S5c: niciun proiect fara santier pe clona');
  ELSE
    v := pg_temp.p_cit(v_p, current_setting('proba.l1')::date);
    IF (v -> 'pontaj') IS DISTINCT FROM '{"stare": "fara_santier"}'::jsonb OR (v -> 'alimentari') IS DISTINCT FROM '{"stare": "fara_santier"}'::jsonb THEN
      RAISE EXCEPTION 'PROBA S5c: proiectul fara santier: %', left(v::text, 300);
    END IF;
    RAISE NOTICE 'OK S5c: proiect fara santier = fara_santier';
  END IF;
END $s5c$;

-- -- S6 300 de mutari + eroarea la ultima ---------------------------------------------------------------------------------------------------
DO $s6$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; l3 date := current_setting('proba.l1')::date + 35;
  v jsonb; st jsonb; v_muta jsonb; v_rau jsonb; v_t0 timestamptz; v_ms integer; v_f text; v_ultim text; m1 text; m2 text;
BEGIN
  -- saptamana preluata (din ultima salvata): materializata la prima salvare, cu 2 echipe noi si 300 de perechi (resursa, zi) din Nealocati
  st := pg_temp.p_cit(p1, l3) -> 'stare';
  v := pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_noi => jsonb_build_array(pg_temp.p_noua('m1', 'M1'), pg_temp.p_noua('m2', 'M2')),
                                                      p_mut => pg_temp.p_spre(st, 300, 'm1', 10))));
  IF (v #>> '{r,modificari,mutari}') IS DISTINCT FROM '300' OR (v #>> '{r,modificari,materializata}') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'PROBA S6: cele 300 de alocari: %', left(v::text, 400);
  END IF;
  st := v #> '{r,stare}';
  m1 := pg_temp.p_eid(st, 'M1'); m2 := pg_temp.p_eid(st, 'M2');
  -- toate cele 300 trec din M1 in M2 (aceeasi resursa, aceeasi zi)
  v_t0 := clock_timestamp();
  v := pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_mut => pg_temp.p_spre(st, 300, m2, 10))));
  v_ms := (EXTRACT(EPOCH FROM clock_timestamp() - v_t0) * 1000)::integer;
  IF (v #>> '{r,modificari,mutari}') IS DISTINCT FROM '300' OR (v #>> '{r,versiune}') IS DISTINCT FROM '2' THEN
    RAISE EXCEPTION 'PROBA S6: 300 de mutari: %', left(v::text, 400);
  END IF;
  IF v_ms > 2000 THEN RAISE EXCEPTION 'PROBA S6: 300 de mutari au durat % ms in baza (criteriul: sub 2.000 cap-coada)', v_ms; END IF;
  RAISE NOTICE 'OK S6: 300 de mutari intr-un apel = % ms (in baza, cu raspunsul complet)', v_ms;
  -- inapoi in M1, dar ULTIMA mutare are o persoana inexistenta: refuz, nimic schimbat
  st := v #> '{r,stare}';
  v_f := pg_temp.p_foto();
  v_muta := pg_temp.p_spre(st, 300, m1, 10);
  v_rau := jsonb_set(v_muta, '{299,cheie}', to_jsonb('o:' || ((SELECT max(id) FROM public.employees) + 100000)));
  PERFORM pg_temp.p_refuz('S6 ultima mutare cu persoana inexistenta', pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_mut => v_rau))),
                          'PT422', 'PLAN_RESURSA_NECUNOSCUTA', v_f);
  -- eroare FORTATA la ultima scriere (inserarea randurilor, DUPA crearea unei echipe noi si stergerea lor): CHECK temporar pe ultima resursa
  v_ultim := v_muta #>> '{299,cheie}';
  IF v_ultim LIKE 'o:%' THEN
    EXECUTE format('ALTER TABLE public.executie_plan_alocari ADD CONSTRAINT proba_20270328a_ultima CHECK (employee_id IS DISTINCT FROM %s) NOT VALID', split_part(v_ultim, ':', 2));
  ELSE
    EXECUTE format('ALTER TABLE public.executie_plan_alocari ADD CONSTRAINT proba_20270328a_ultima CHECK (active_id IS DISTINCT FROM %s) NOT VALID', split_part(v_ultim, ':', 2));
  END IF;
  v := pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_noi => jsonb_build_array(pg_temp.p_noua('nou', 'Noua')), p_mut => v_muta)));
  ALTER TABLE public.executie_plan_alocari DROP CONSTRAINT proba_20270328a_ultima;
  IF v ->> 'err' IS DISTINCT FROM '23514' OR pg_temp.p_foto() <> v_f THEN RAISE EXCEPTION 'PROBA S6: eroarea fortata la ultima scriere: %', v; END IF;
  RAISE NOTICE 'OK S6: eroare la ultima mutare / la ultima scriere = zero modificari (echipe, alocari, versiune, jurnal)';
END $s6$;

-- -- S7 plafonul de 2.100 de mutari ----------------------------------------------------------------------------------------------------------
DO $s7$
DECLARE p1 bigint := current_setting('proba.p1')::bigint; l4 date := current_setting('proba.l1')::date + 42; v jsonb; st jsonb; v_f text;
BEGIN
  st := pg_temp.p_cit(p1, l4) -> 'stare';
  v_f := pg_temp.p_foto();
  PERFORM pg_temp.p_refuz('S7 2.107 mutari', pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_noi => jsonb_build_array(pg_temp.p_noua('x', 'X')),
            p_mut => (SELECT jsonb_agg(pg_temp.p_mut('o:' || g, l4 + z, NULL, 'x', NULL, 'x')) FROM generate_series(1, 301) g, generate_series(0, 6) z)))),
          'PT400', 'PLAN_PREA_MULTE_MUTARI', v_f);
  IF (SELECT count(*) FROM pg_temp.p_res) < 300 THEN
    PERFORM pg_temp.p_neacoperit('S7: clona are sub 300 de oameni + utilaje (2.100 acceptate: proba PGlite)');
  ELSE
    v := pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_noi => jsonb_build_array(pg_temp.p_noua('x', 'X')), p_mut => pg_temp.p_spre(st, 2100, 'x'))));
    IF (v #>> '{r,modificari,mutari}') IS DISTINCT FROM '2100' THEN RAISE EXCEPTION 'PROBA S7: 2.100 de mutari: %', left(v::text, 300); END IF;
  END IF;
  RAISE NOTICE 'OK S7: peste 2.100 de mutari = PLAN_PREA_MULTE_MUTARI';
END $s7$;

-- -- S8 jurnalul ----------------------------------------------------------------------------------------------------------------------------
DO $s8$
DECLARE v_h text; v_q text;
BEGIN
  FOREACH v_q IN ARRAY ARRAY['UPDATE public.executie_plan_jurnal SET luni = luni', 'DELETE FROM public.executie_plan_operatii',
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
DECLARE p1 bigint := current_setting('proba.p1')::bigint; l1 date := current_setting('proba.l1')::date;
  p2 bigint; v jsonb; st jsonb; v_s jsonb; k1 text := pg_temp.p_ch(1); v_id bigint := split_part(pg_temp.p_ch(1), ':', 2)::bigint; v_zi date;
BEGIN
  IF current_setting('proba.p2') = '' THEN PERFORM pg_temp.p_neacoperit('S9: clona are un singur proiect'); RETURN; END IF;
  p2 := current_setting('proba.p2')::bigint;
  -- proiectul 2: resursa 1 in Q luni si duminica (l1), deci preluata in toata saptamana l1 + 7
  st := pg_temp.p_cit(p2, l1) -> 'stare';
  v := pg_temp.p_sv(pg_temp.p_cer(st, pg_temp.p_dif(p_noi => jsonb_build_array(pg_temp.p_noua('q', 'Q')), p_mut => jsonb_build_array(
         pg_temp.p_mut(k1, l1, NULL, 'q', NULL, 'q'), pg_temp.p_mut(k1, l1 + 6, NULL, 'q', NULL, 'q')))));
  IF (v #>> '{r,ok}') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'PROBA S9: aceeasi resursa, aceeasi zi, alt proiect: %', v; END IF;
  FOREACH v_zi IN ARRAY ARRAY[l1, l1 + 7] LOOP
    v := pg_temp.p_cit(p1, v_zi - (EXTRACT(ISODOW FROM v_zi)::integer - 1));
    SELECT x.s INTO v_s FROM jsonb_array_elements(v -> 'disponibilitate') x(s)
     WHERE x.s ->> 'tip' = 'alt_proiect' AND (x.s ->> 'id')::bigint = v_id AND x.s ->> 'de_la' = v_zi::text;
    IF v_s IS NULL OR v_s ->> 'nivel' <> 'avertisment' OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_s -> 'proiecte') p(x) WHERE (p.x ->> 'id')::bigint = p2) THEN
      RAISE EXCEPTION 'PROBA S9: semnalul alt_proiect pe % lipseste / e gresit: %', v_zi, v_s;
    END IF;
  END LOOP;
  RAISE NOTICE 'OK S9: alt proiect = permis, semnalat ca avertisment (si din planul preluat al proiectului 2)';
END $s9$;

SELECT 'PROBA_20270328a_GATA neacoperite=' || current_setting('proba.neacoperit') AS rezultat;
ROLLBACK;
