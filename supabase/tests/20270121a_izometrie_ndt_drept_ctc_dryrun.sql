-- DRY 20270121a_izometrie_ndt_drept_ctc: se ruleaza DUPA aplicarea migrarii (pe 20270114a + 20270115b + 20270116a + 20270120a), intr-o singura tranzactie
-- cu ROLLBACK la final (nimic ramane), pe clona PG17 (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_izometrie_ndt_drept_ctc_local.mjs).
-- Fiecare bloc scrie NOTICE 'DRY 20270121a <bloc> ok …'; orice abatere = exceptie. Valorile asteptate vin din decizia S0-4 / 4A + rubrica ceruta de owner
-- pe 01.12.2026 (docs/ctc/S2B_DREPT_CTC.md), scrise de mana aici, nu din codul testat (L25). Identitatea: ambele surse JWT + SET LOCAL ROLE authenticated,
-- verificate la fiecare schimbare (auth.uid, current_user, rol fara BYPASSRLS). Conturi SINTETICE (uuid-uri f3000000-…), fise sintetice 9331-9339,
-- proiectele DRY-CTC-P1 / P2 cu tronsoanele TR12:
--   a = owner; b = MP-ul lui P1 (fisa 9331, modulul executie); c = responsabil CTC in rubrica (activ, de azi; modulul ctc) → buletine pe TOATE proiectele;
--   d = editor 'executie' fara rubrica; e = responsabil CTC RETRAS (adaugat, apoi retras de owner; modulul ctc); f = responsabil cu de_la MAINE (modulul ctc);
--   g = responsabil activ FARA niciun modul (fara citire); h = responsabil activ cu modulul ctc, dar cu acces RESTRANS la proiecte (20261209a: doar P1);
--   i = responsabil activ cu modulul executie (nu ctc): citirea vine si de acolo.
-- Rubrica se populeaza prin RPC-urile migrarii, ca owner (a), in blocul t_rubrica (testeaza si refuzurile RPC-urilor). Fisierul din izo-ndt il scrie contul,
-- ca Storage API.
-- FIXTURI: pe clona, daca employees / profiles / executie_tronsoane cer alte coloane NOT NULL, se completeaza DOAR blocul FIXTURI.
-- Constrangerile productiei cunoscute (22.11.2026): employees.department NOT NULL, profiles.role explicit, o fisa = un cont, user_module_access.module → app_modules(key).
-- Coloanele scrise aici sunt cele din schema PRODUCTIEI (dumpul schemei clonei), nu din scheletul PGlite: executie_pachete_lansare NU are „cod”
-- (proba clonei 01.12.2026 a picat pe ea); scheletul 20270121a aliniaza tabelul la productie, ca proba locala sa prinda aceeasi clasa.
BEGIN;
SET LOCAL search_path = public, pg_temp;
CREATE TEMP TABLE dc_fix (k text PRIMARY KEY, id bigint) ON COMMIT DROP;
GRANT SELECT, INSERT ON dc_fix TO authenticated;

-- ── t_migrare: precondiția (migrarea aplicată: functia noua, rubrica + RPC-urile ei, corpurile noi, politicile pe dreptul buletinelor, fn_sud_drept neatinsa) ──
DO $t$
BEGIN
  IF to_regprocedure('public.fn_sud_drept_buletine(bigint)') IS NULL OR to_regclass('public.ctc_responsabili') IS NULL
     OR to_regprocedure('public.fn_ctc_responsabil_adauga(integer, date, text)') IS NULL OR to_regprocedure('public.fn_ctc_responsabil_retrage(bigint, text)') IS NULL
     OR (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\_sud\_%') <> 27
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_sud_drept(bigint, text)')) IS DISTINCT FROM 'b95f48de906c9d0047579ca69e961349'
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_sud_buletin_confirma(bigint, integer, jsonb)')) IS DISTINCT FROM 'b1909f4f3b28c60578f1e65e3c32b35a'
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_sud_buletin_incarca(bigint, text, text, date, text, text, text, text, jsonb, text)')) IS DISTINCT FROM '7bf3e77774e2bcea0b664f171fb40c68'
     OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname = 'sud_ndt_incarcare'
                      AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%fn_sud_drept_buletine%')
     OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname = 'sud_ndt_r_ins'
                      AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%fn_sud_drept_buletine%') THEN
    RAISE EXCEPTION 't_migrare FAIL: migrarea 20270121a nu e aplicata (functia noua / rubrica / RPC-urile / corpurile / politicile)';
  END IF;
  RAISE NOTICE 'DRY 20270121a t_migrare ok';
END $t$;

-- ── FIXTURI (identitati sintetice; id-urile proiectelor / tronsoanelor vin din RETURNING) ──
DO $fix$
DECLARE v1 bigint; v2 bigint; t1 bigint; t2 bigint; k1 bigint;
BEGIN
  INSERT INTO public.employees (id, name, department) VALUES
    (9331, 'DRY CTC MP UNU', 'Executie'), (9332, 'DRY CTC RESP UNU', 'CTC'), (9333, 'DRY CTC EXEC', 'Executie'), (9334, 'DRY CTC RETRAS', 'CTC'),
    (9335, 'DRY CTC VIITOR', 'CTC'), (9336, 'DRY CTC FARA MODUL', 'CTC'), (9337, 'DRY CTC RESTRANS', 'CTC'), (9338, 'DRY CTC EXECUTIE', 'Executie'),
    (9339, 'DRY CTC FARA CONT', 'CTC');
  -- conturile a..i → uuid-uri sintetice f3000000-…-0000000000<XY> (XY hexa, aceeasi harta ca pg_temp.dc_u)
  IF to_regclass('auth.users') IS NOT NULL THEN
    INSERT INTO auth.users (id) SELECT ('f3000000-0000-4000-8000-0000000000' || s)::uuid FROM unnest(ARRAY['a1','b1','c1','d1','e1','f1','71','81','91']) s
    ON CONFLICT (id) DO NOTHING;
  END IF;
  INSERT INTO public.profiles (id, is_owner, employee_id, role) VALUES
    ('f3000000-0000-4000-8000-0000000000a1', true, NULL, 'teren'), ('f3000000-0000-4000-8000-0000000000b1', false, 9331, 'teren'),
    ('f3000000-0000-4000-8000-0000000000c1', false, 9332, 'teren'), ('f3000000-0000-4000-8000-0000000000d1', false, 9333, 'teren'),
    ('f3000000-0000-4000-8000-0000000000e1', false, 9334, 'teren'), ('f3000000-0000-4000-8000-0000000000f1', false, 9335, 'teren'),
    ('f3000000-0000-4000-8000-000000000071', false, 9336, 'teren'), ('f3000000-0000-4000-8000-000000000081', false, 9337, 'teren'),
    ('f3000000-0000-4000-8000-000000000091', false, 9338, 'teren')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('executie', NULL, 'Executie', true, true), ('ctc', NULL, 'CTC', true, true)
    ON CONFLICT (key) DO NOTHING;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES
    ('f3000000-0000-4000-8000-0000000000b1', 'executie', 'editor'),
    ('f3000000-0000-4000-8000-0000000000c1', 'ctc', 'editor'), ('f3000000-0000-4000-8000-0000000000d1', 'executie', 'editor'),
    ('f3000000-0000-4000-8000-0000000000e1', 'ctc', 'editor'), ('f3000000-0000-4000-8000-0000000000f1', 'ctc', 'editor'),
    ('f3000000-0000-4000-8000-000000000081', 'ctc', 'editor'), ('f3000000-0000-4000-8000-000000000091', 'executie', 'editor');
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-CTC-P1', 'Dry drept CTC P1', 9331) RETURNING id INTO v1;
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-CTC-P2', 'Dry drept CTC P2', NULL) RETURNING id INTO v2;
  INSERT INTO dc_fix VALUES ('p1', v1), ('p2', v2);
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v1, 'TR12') RETURNING id INTO t1;
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v2, 'TR12') RETURNING id INTO t2;
  INSERT INTO dc_fix VALUES ('t1', t1), ('t2', t2);
  -- pachetul: DOAR coloanele obligatorii ale productiei (proiect_id, tronson_id; tabelul NU are coloana „cod”: numar_document / cod_document_full le
  -- pune triggerul productiei), ca in fixtura 20270114a trecuta pe clona
  INSERT INTO public.executie_pachete_lansare (proiect_id, tronson_id) VALUES (v1, t1) RETURNING id INTO k1;
  INSERT INTO dc_fix VALUES ('k1', k1);
  -- h: acces restrans la proiecte (20261209a) — doar P1
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('f3000000-0000-4000-8000-000000000081', v1, 'viewer');
  RAISE NOTICE 'DRY 20270121a fixturi ok: P1 % P2 % azi %', v1, v2, public._hr_azi();
END $fix$;
CREATE FUNCTION pg_temp.dc_id(p text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT id FROM dc_fix WHERE k = p $f$;
CREATE FUNCTION pg_temp.dc_u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('f3000000-0000-4000-8000-0000000000' || CASE p WHEN 'a' THEN 'a1' WHEN 'b' THEN 'b1' WHEN 'c' THEN 'c1' WHEN 'd' THEN 'd1' WHEN 'e' THEN 'e1' WHEN 'f' THEN 'f1'
                                                     WHEN 'g' THEN '71' WHEN 'h' THEN '81' WHEN 'i' THEN '91' END)::uuid
$f$;
CREATE FUNCTION pg_temp.dc_ca(p text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE v uuid := pg_temp.dc_u(p);
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  IF auth.uid() IS DISTINCT FROM v OR current_user <> 'authenticated' OR (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'identitate gresita: uid % user %', auth.uid(), current_user;
  END IF;
END $f$;
-- rezultatul unei instructiuni intr-o sub-tranzactie: 'ok' sau SQLSTATE: mesaj (instructiunea e text scris in acest fisier, nu date externe)
CREATE FUNCTION pg_temp.dc_cod(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || ': ' || SQLERRM;
END $f$;
CREATE FUNCTION pg_temp.dc_astept(p_bloc text, p_ce text, p_rez text, p_cod text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_rez IS NULL OR (p_cod = 'ok' AND p_rez <> 'ok') OR (p_cod <> 'ok' AND left(p_rez, length(p_cod) + 1) <> p_cod || ':') THEN
    RAISE EXCEPTION '% FAIL: % = % (astepta %)', p_bloc, p_ce, coalesce(p_rez, 'NULL'), p_cod;
  END IF;
END $f$;
-- dreptul buletinelor + cele trei nivele vechi, intr-un singur text „b|c|e|s” (t = adevarat, f = fals), pentru contul curent si un proiect
CREATE FUNCTION pg_temp.dc_drepturi(p_proiect bigint) RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT concat_ws('|', CASE WHEN public.fn_sud_drept_buletine(p_proiect) THEN 't' ELSE 'f' END, CASE WHEN public.fn_sud_drept(p_proiect, 'citire') THEN 't' ELSE 'f' END,
                       CASE WHEN public.fn_sud_drept(p_proiect, 'export') THEN 't' ELSE 'f' END, CASE WHEN public.fn_sud_drept(p_proiect, 'scriere') THEN 't' ELSE 'f' END)
$f$;

SET LOCAL ROLE authenticated;

-- ── t_rubrica: rubrica se scrie DOAR de owner, DOAR prin RPC-uri; refuzurile (ne-owner, angajat inexistent, duplicat activ, retragere fara motiv / repetata,
--    scriere directa); istoricul ramane (randul retras); citirea e deschisa oricarui cont logat ──
DO $t$
DECLARE v_c bigint; v_e bigint; v_f bigint; v_g bigint; v_h bigint; v_i bigint; v_azi date := public._hr_azi(); s text;
BEGIN
  -- ne-owner (MP-ul, editorul, un viitor responsabil) nu poate adauga / retrage
  PERFORM pg_temp.dc_ca('b');
  PERFORM pg_temp.dc_astept('t_rubrica', 'MP adauga in rubrica', pg_temp.dc_cod('SELECT public.fn_ctc_responsabil_adauga(9332, NULL, ''proba'')'), '42501');
  PERFORM pg_temp.dc_ca('d');
  PERFORM pg_temp.dc_astept('t_rubrica', 'editor adauga in rubrica', pg_temp.dc_cod('SELECT public.fn_ctc_responsabil_adauga(9333, NULL, NULL)'), '42501');
  PERFORM pg_temp.dc_astept('t_rubrica', 'editor scrie direct in rubrica', pg_temp.dc_cod(format('INSERT INTO public.ctc_responsabili (employee_id, de_la, creat_de) VALUES (9333, %L, auth.uid())', v_azi)), '42501');
  IF (SELECT count(*) FROM public.ctc_responsabili WHERE employee_id BETWEEN 9331 AND 9339) <> 0 THEN RAISE EXCEPTION 't_rubrica FAIL: refuzurile au scris in rubrica'; END IF;
  -- owner-ul: adauga c (azi), e (apoi il retrage), f (de maine), g, h, i
  PERFORM pg_temp.dc_ca('a');
  v_c := public.fn_ctc_responsabil_adauga(9332, NULL, 'responsabil CTC al firmei (proba)');
  v_e := public.fn_ctc_responsabil_adauga(9334, v_azi - 30, 'adaugat, apoi retras (proba)');
  v_f := public.fn_ctc_responsabil_adauga(9335, v_azi + 1, 'intra in vigoare maine (proba)');
  v_g := public.fn_ctc_responsabil_adauga(9336, NULL, NULL);
  v_h := public.fn_ctc_responsabil_adauga(9337, NULL, '');
  v_i := public.fn_ctc_responsabil_adauga(9338, NULL, 'modulul executie (proba)');
  INSERT INTO dc_fix VALUES ('rc', v_c), ('re', v_e), ('rf', v_f), ('rg', v_g), ('rh', v_h), ('ri', v_i);
  -- refuzurile owner-ului: duplicat activ (23505, nimic scris), angajat inexistent / fara cont ok dar inexistent in employees, de_la prea departe, motiv lung
  PERFORM pg_temp.dc_astept('t_rubrica', 'owner adauga acelasi angajat a doua oara', pg_temp.dc_cod('SELECT public.fn_ctc_responsabil_adauga(9332, NULL, ''din nou'')'), '23505');
  PERFORM pg_temp.dc_astept('t_rubrica', 'owner adauga un angajat inexistent', pg_temp.dc_cod('SELECT public.fn_ctc_responsabil_adauga(-9, NULL, NULL)'), '22023');
  PERFORM pg_temp.dc_astept('t_rubrica', 'owner adauga cu de_la peste un an', pg_temp.dc_cod(format('SELECT public.fn_ctc_responsabil_adauga(9339, %L, NULL)', v_azi + 400)), '22023');
  PERFORM pg_temp.dc_astept('t_rubrica', 'owner adauga cu motiv peste 500', pg_temp.dc_cod(format('SELECT public.fn_ctc_responsabil_adauga(9339, NULL, %L)', repeat('m', 501))), '22023');
  -- retragerea: fara motiv = refuz; apoi retragerea lui e; a doua retragere = 55000; rand inexistent = 22023
  PERFORM pg_temp.dc_astept('t_rubrica', 'owner retrage fara motiv', pg_temp.dc_cod(format('SELECT public.fn_ctc_responsabil_retrage(%s, ''  '')', v_e)), '22023');
  IF public.fn_ctc_responsabil_retrage(v_e, 'nu mai e responsabil CTC (proba)') <> v_e THEN RAISE EXCEPTION 't_rubrica FAIL: retragerea nu intoarce id-ul'; END IF;
  PERFORM pg_temp.dc_astept('t_rubrica', 'owner retrage a doua oara', pg_temp.dc_cod(format('SELECT public.fn_ctc_responsabil_retrage(%s, ''din nou'')', v_e)), '55000');
  PERFORM pg_temp.dc_astept('t_rubrica', 'owner retrage un rand inexistent', pg_temp.dc_cod('SELECT public.fn_ctc_responsabil_retrage(-9, ''x'')'), '22023');
  -- nici owner-ul nu scrie direct (politica de SELECT e singura; scrierea doar prin RPC)
  PERFORM pg_temp.dc_astept('t_rubrica', 'owner scrie direct in rubrica', pg_temp.dc_cod(format('UPDATE public.ctc_responsabili SET activ = true WHERE id = %s', v_e)), '42501');
  PERFORM pg_temp.dc_astept('t_rubrica', 'owner sterge direct din rubrica', pg_temp.dc_cod(format('DELETE FROM public.ctc_responsabili WHERE id = %s', v_e)), '42501');
  -- istoricul: randul lui e ramane, retras (activ = f, pana_la = azi, retras_de = owner, motivul)
  SELECT concat_ws(':', activ, pana_la = v_azi, retras_de = pg_temp.dc_u('a'), retras_motiv, de_la = v_azi - 30) INTO s FROM public.ctc_responsabili WHERE id = v_e;
  IF s IS DISTINCT FROM 'f:t:t:nu mai e responsabil CTC (proba):t' THEN RAISE EXCEPTION 't_rubrica FAIL: randul retras = %', s; END IF;
  -- re-adaugarea lui e dupa retragere = rand NOU (istoricul ramane); apoi il retragem la loc, ca e sa ramana „retras” in t_drept
  IF public.fn_ctc_responsabil_adauga(9334, NULL, 'din nou (proba)') = v_e THEN RAISE EXCEPTION 't_rubrica FAIL: re-adaugarea refoloseste randul vechi'; END IF;
  IF (SELECT count(*) FROM public.ctc_responsabili WHERE employee_id = 9334) <> 2 THEN RAISE EXCEPTION 't_rubrica FAIL: istoricul lui e'; END IF;
  PERFORM public.fn_ctc_responsabil_retrage((SELECT id FROM public.ctc_responsabili WHERE employee_id = 9334 AND activ), 'retras din nou (proba)');
  -- citirea: un cont fara modul CTC vede rubrica (politica: orice cont logat); contorul activ / retras
  PERFORM pg_temp.dc_ca('d');
  SELECT count(*) FILTER (WHERE activ) || '|' || count(*) FILTER (WHERE NOT activ) INTO s FROM public.ctc_responsabili WHERE employee_id BETWEEN 9331 AND 9339;
  IF s IS DISTINCT FROM '5|2' THEN RAISE EXCEPTION 't_rubrica FAIL: editorul vede % (astepta 5|2)', s; END IF;
  RAISE NOTICE 'DRY 20270121a t_rubrica ok (owner adauga 6 / retrage 2, duplicat 23505, ne-owner si scrierea directa 42501, istoricul ramane)';
END $t$;

-- ── t_drept: matricea dreptului (buletine | citire | export | scriere) pe P1 si P2, scrisa de mana din decizia S0-4 / 4A + rubrica ──
DO $t$
DECLARE r record; v_got text; v_p1 bigint := pg_temp.dc_id('p1'); v_p2 bigint := pg_temp.dc_id('p2');
BEGIN
  FOR r IN SELECT * FROM (VALUES
      -- cont, P1 (b|c|e|s), P2 (b|c|e|s)
      ('a', 't|t|t|t', 't|t|t|t'),   -- owner: tot, peste tot (neschimbat)
      ('b', 't|t|t|t', 'f|t|t|f'),   -- MP-ul lui P1 (cu modulul executie, ca un MP real): tot pe P1; pe P2 doar citire + export (ca azi), fara buletine
      ('c', 't|t|f|f', 't|t|f|f'),   -- responsabilul CTC din rubrica (modulul ctc): buletine pe TOATE proiectele; export / scriere NICIUNDE
      ('d', 'f|t|t|f', 'f|t|t|f'),   -- editor executie fara rubrica: citire + export (ca azi), fara buletine / scriere
      ('e', 'f|t|f|f', 'f|t|f|f'),   -- RETRAS din rubrica: fara buletine (istoricul nu da drept)
      ('f', 'f|t|f|f', 'f|t|f|f'),   -- in rubrica de MAINE: fara buletine azi
      ('g', 'f|f|f|f', 'f|f|f|f'),   -- in rubrica, dar fara niciun modul: fara citire → fara buletine
      ('h', 't|t|f|f', 'f|f|f|f'),   -- in rubrica, modulul ctc, acces RESTRANS la P1 (20261209a): buletine doar pe P1 (P2 nu-l vede deloc)
      ('i', 't|t|t|f', 't|t|t|f')    -- in rubrica, modulul executie (nu ctc): citirea vine din executie → buletine peste tot; exportul il avea deja
    ) x(cont, p1, p2) LOOP
    PERFORM pg_temp.dc_ca(r.cont);
    v_got := pg_temp.dc_drepturi(v_p1);
    IF v_got IS DISTINCT FROM r.p1 THEN RAISE EXCEPTION 't_drept FAIL: contul % pe P1 = % (astepta %)', r.cont, v_got, r.p1; END IF;
    v_got := pg_temp.dc_drepturi(v_p2);
    IF v_got IS DISTINCT FROM r.p2 THEN RAISE EXCEPTION 't_drept FAIL: contul % pe P2 = % (astepta %)', r.cont, v_got, r.p2; END IF;
    -- niciodata NULL; proiect NULL = fals; proiect inexistent = adevarat DOAR pentru cei cu drept pe orice id: owner-ul (fn_sud_drept, neschimbat) si
    -- responsabilul CTC nerestrans la proiecte (citirea 20261209a e „toate proiectele”, rubrica e a firmei); existenta proiectului o verifica
    -- functiile de scriere, sub lock (tronsonul / buletinul trebuie sa existe)
    IF public.fn_sud_drept_buletine(NULL) IS DISTINCT FROM false OR public.fn_sud_drept_buletine(-1) IS DISTINCT FROM (r.cont IN ('a', 'c', 'i')) THEN
      RAISE EXCEPTION 't_drept FAIL: contul %: NULL / inexistent (% / %)', r.cont, public.fn_sud_drept_buletine(NULL), public.fn_sud_drept_buletine(-1);
    END IF;
  END LOOP;
  RAISE NOTICE 'DRY 20270121a t_drept ok (9 conturi x 2 proiecte; nivelele citire / export / scriere neschimbate; NULL = fals)';
END $t$;

-- ── t_incarca: responsabilul CTC urca fisierul (politicile de incarcare) si inregistreaza buletinul pe P1 SI pe P2; editorul, retrasul, viitorul, cel fara modul nu pot ──
DO $t$
DECLARE v_p bigint := pg_temp.dc_id('p1'); v_t bigint := pg_temp.dc_id('t1'); v_p2 bigint := pg_temp.dc_id('p2'); v_t2 bigint := pg_temp.dc_id('t2'); v_id bigint; v_id2 bigint; v_cale text;
BEGIN
  v_cale := v_p || '/' || v_t || '/ctc1.pdf';
  PERFORM pg_temp.dc_ca('d');
  PERFORM pg_temp.dc_astept('t_incarca', 'editor executie urca in izo-ndt', pg_temp.dc_cod(format('INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES (''izo-ndt'', %L, auth.uid(), auth.uid()::text)', v_p || '/' || v_t || '/d.pdf')), '42501');
  PERFORM pg_temp.dc_ca('e');
  PERFORM pg_temp.dc_astept('t_incarca', 'retrasul urca in izo-ndt', pg_temp.dc_cod(format('INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES (''izo-ndt'', %L, auth.uid(), auth.uid()::text)', v_p || '/' || v_t || '/e.pdf')), '42501');
  PERFORM pg_temp.dc_ca('f');
  PERFORM pg_temp.dc_astept('t_incarca', 'cel de maine urca in izo-ndt', pg_temp.dc_cod(format('INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES (''izo-ndt'', %L, auth.uid(), auth.uid()::text)', v_p || '/' || v_t || '/f.pdf')), '42501');
  PERFORM pg_temp.dc_ca('h');
  PERFORM pg_temp.dc_astept('t_incarca', 'restransul urca pe P2 (nepermis)', pg_temp.dc_cod(format('INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES (''izo-ndt'', %L, auth.uid(), auth.uid()::text)', v_p2 || '/' || v_t2 || '/h.pdf')), '42501');
  PERFORM pg_temp.dc_ca('c');
  INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ('izo-ndt', v_cale, auth.uid(), auth.uid()::text);
  v_id := public.fn_sud_buletin_incarca(v_t, 'PA-UT', 'CTC-362', DATE '2026-10-06', 'LAB DRY', v_cale, 'ctc1.pdf', repeat('c1', 32), NULL, NULL);
  INSERT INTO dc_fix VALUES ('b1', v_id);
  -- acelasi responsabil, pe P2 (proiect fara MP): rubrica e a firmei, nu a proiectului
  INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ('izo-ndt', v_p2 || '/' || v_t2 || '/ctc2.pdf', auth.uid(), auth.uid()::text);
  v_id2 := public.fn_sud_buletin_incarca(v_t2, 'PA-UT', 'CTC-900', DATE '2026-10-06', 'LAB DRY', v_p2 || '/' || v_t2 || '/ctc2.pdf', 'ctc2.pdf', repeat('c2', 32), NULL, NULL);
  INSERT INTO dc_fix VALUES ('b3', v_id2);
  -- fisierul propriu, dar fara drept: inregistrarea refuzata (42501), inaintea oricarei validari de continut
  PERFORM pg_temp.dc_ca('d');
  PERFORM pg_temp.dc_astept('t_incarca', 'editor executie inregistreaza', pg_temp.dc_cod(format('SELECT public.fn_sud_buletin_incarca(%s, ''PA-UT'', ''D-1'', DATE ''2026-10-06'', NULL, %L, ''d.pdf'', %L, NULL, NULL)', v_t, v_p || '/' || v_t || '/d.pdf', repeat('d1', 32))), '42501');
  PERFORM pg_temp.dc_ca('g');
  PERFORM pg_temp.dc_astept('t_incarca', 'CTC fara modul inregistreaza', pg_temp.dc_cod(format('SELECT public.fn_sud_buletin_incarca(%s, ''PA-UT'', ''G-1'', DATE ''2026-10-06'', NULL, %L, ''g.pdf'', %L, NULL, NULL)', v_t, v_p || '/' || v_t || '/g.pdf', repeat('11', 32))), '42501');
  PERFORM pg_temp.dc_ca('a');
  IF (SELECT row(stare, incarcat_de, proiect_id, tronson_id) FROM public.sud_buletine WHERE id = v_id) IS DISTINCT FROM row('ciorna'::text, pg_temp.dc_u('c'), v_p, v_t)
     OR (SELECT row(stare, incarcat_de, proiect_id) FROM public.sud_buletine WHERE id = v_id2) IS DISTINCT FROM row('ciorna'::text, pg_temp.dc_u('c'), v_p2) THEN
    RAISE EXCEPTION 't_incarca FAIL: buletinele nu sunt ciorne incarcate de responsabilul CTC';
  END IF;
  -- MP-ul vede ciorna CTC-ului si o poate confirma / anula ca pana acum (nimic luat MP-ului): doar citirea aici, confirmarea in t_confirma
  PERFORM pg_temp.dc_ca('b');
  IF (SELECT count(*) FROM public.sud_buletine WHERE id = v_id) <> 1 THEN RAISE EXCEPTION 't_incarca FAIL: MP-ul nu vede ciorna CTC-ului'; END IF;
  RAISE NOTICE 'DRY 20270121a t_incarca ok (c urca + inregistreaza pe P1 si P2; d / e / f / g / h-pe-P2 refuzati)';
END $t$;

-- ── t_confirma: responsabilul CTC confirma (corpul 20270120a: remedierea numerotata ramane); editorul si retrasul nu; MP-ul confirma in continuare o alta ciorna ──
DO $t$
DECLARE v_id bigint := pg_temp.dc_id('b1'); v_p bigint := pg_temp.dc_id('p1'); v_t bigint := pg_temp.dc_id('t1'); n int; s text; v_id2 bigint;
  randuri text := '[{"cod_raw": "GAZPET TR12 S438", "rezultat": "respins", "data_inspectie": "2026-10-01"},
                   {"cod_raw": "GAZPET TR12 S438R2", "rezultat": "acceptat", "data_inspectie": "2026-10-05"},
                   {"cod_raw": "T12S50A", "rezultat": "acceptat"}]';
BEGIN
  PERFORM pg_temp.dc_ca('d');
  PERFORM pg_temp.dc_astept('t_confirma', 'editor executie confirma', pg_temp.dc_cod(format('SELECT public.fn_sud_buletin_confirma(%s, 1, %L::jsonb)', v_id, randuri)), '42501');
  PERFORM pg_temp.dc_ca('e');
  PERFORM pg_temp.dc_astept('t_confirma', 'retrasul confirma', pg_temp.dc_cod(format('SELECT public.fn_sud_buletin_confirma(%s, 1, %L::jsonb)', v_id, randuri)), '42501');
  PERFORM pg_temp.dc_ca('c');
  n := public.fn_sud_buletin_confirma(v_id, 1, randuri::jsonb);
  PERFORM pg_temp.dc_ca('a');
  SELECT string_agg(concat_ws(':', stare_cod, coalesce(cheie, '-'), CASE WHEN refacuta THEN 'R' ELSE '-' END, remediere, rezultat), ',' ORDER BY ordine) INTO s
    FROM public.sud_buletin_randuri WHERE buletin_id = v_id;
  IF n <> 3 OR s IS DISTINCT FROM 'ok:T12S438:-:0:respins,ok:T12S438:R:2:acceptat,ok:T12S50A:-:0:acceptat' THEN
    RAISE EXCEPTION 't_confirma FAIL: randurile = % (%)', s, n;
  END IF;
  IF (SELECT row(stare, versiune, confirmat_de) FROM public.sud_buletine WHERE id = v_id) IS DISTINCT FROM row('confirmat'::text, 2, pg_temp.dc_u('c')) THEN
    RAISE EXCEPTION 't_confirma FAIL: buletinul nu e confirmat v2 de responsabilul CTC';
  END IF;
  -- MP-ul: urca + inregistreaza + confirma o a doua ciorna, ca pana acum (dreptul lui e neschimbat)
  PERFORM pg_temp.dc_ca('b');
  INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ('izo-ndt', v_p || '/' || v_t || '/mp1.pdf', auth.uid(), auth.uid()::text);
  v_id2 := public.fn_sud_buletin_incarca(v_t, 'PM', 'MP-1', DATE '2026-10-07', 'LAB DRY', v_p || '/' || v_t || '/mp1.pdf', 'mp1.pdf', repeat('b2', 32), NULL, NULL);
  INSERT INTO dc_fix VALUES ('b2', v_id2);
  n := public.fn_sud_buletin_confirma(v_id2, 1, '[{"cod_raw": "T12S7", "rezultat": "acceptat"}]'::jsonb);
  PERFORM pg_temp.dc_ca('a');
  IF n <> 1 OR (SELECT row(stare, confirmat_de) FROM public.sud_buletine WHERE id = v_id2) IS DISTINCT FROM row('confirmat'::text, pg_temp.dc_u('b')) THEN
    RAISE EXCEPTION 't_confirma FAIL: MP-ul nu mai poate incarca / confirma';
  END IF;
  RAISE NOTICE 'DRY 20270121a t_confirma ok (c confirma 3 randuri cu R2; d / e refuzati; MP-ul ca pana acum)';
END $t$;

-- ── t_restul_scriere: ce NU primeste responsabilul CTC (nivelul 'scriere' ramane owner / MP): anulare, metode obligatorii, suduri eliminate, deblocarea exportului ──
DO $t$
DECLARE v_p bigint := pg_temp.dc_id('p1'); v_t bigint := pg_temp.dc_id('t1'); v_b bigint := pg_temp.dc_id('b2'); v_k bigint := pg_temp.dc_id('k1');
BEGIN
  PERFORM pg_temp.dc_ca('c');
  PERFORM pg_temp.dc_astept('t_restul_scriere', 'CTC anuleaza buletinul', pg_temp.dc_cod(format('SELECT public.fn_sud_buletin_anuleaza(%s, ''motiv de proba'')', v_b)), '42501');
  PERFORM pg_temp.dc_astept('t_restul_scriere', 'CTC seteaza metodele', pg_temp.dc_cod(format('SELECT public.fn_sud_metode_seteaza(%s, ARRAY[''PM''])', v_p)), '42501');
  PERFORM pg_temp.dc_astept('t_restul_scriere', 'CTC elimina o sudura', pg_temp.dc_cod(format('SELECT public.fn_sud_sudura_elimina(%s, ''T12S9'', ''cupon'', NULL)', v_t)), '42501');
  PERFORM pg_temp.dc_astept('t_restul_scriere', 'CTC deblocheaza exportul', pg_temp.dc_cod(format('SELECT public.fn_sud_export_deblocheaza(%s, ''izo'', ''motiv lung'', ''["x"]''::jsonb)', v_k)), '42501');
  PERFORM pg_temp.dc_astept('t_restul_scriere', 'CTC scrie direct in sud_buletine', pg_temp.dc_cod(format('UPDATE public.sud_buletine SET stare = ''anulat'' WHERE id = %s', v_b)), '42501');
  -- MP-ul le poate (neschimbat): metodele
  PERFORM pg_temp.dc_ca('b');
  PERFORM pg_temp.dc_astept('t_restul_scriere', 'MP seteaza metodele', pg_temp.dc_cod(format('SELECT public.fn_sud_metode_seteaza(%s, ARRAY[''PM''])', v_p)), 'ok');
  RAISE NOTICE 'DRY 20270121a t_restul_scriere ok (anulare / metode / eliminare / deblocare raman la MP)';
END $t$;

-- ── t_citire_ai: responsabilul CTC porneste si inchide o cerere de citire AI pe ciorna lui; editorul nu ──
DO $t$
DECLARE v_p bigint := pg_temp.dc_id('p1'); v_t bigint := pg_temp.dc_id('t1'); v_id bigint; r jsonb; v_cheie uuid := 'f3000000-0000-4000-8000-00000000c0de';
BEGIN
  PERFORM pg_temp.dc_ca('c');
  INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ('izo-ndt', v_p || '/' || v_t || '/ctc3.pdf', auth.uid(), auth.uid()::text);
  v_id := public.fn_sud_buletin_incarca(v_t, 'UT', 'CTC-363', DATE '2026-10-06', 'LAB DRY', v_p || '/' || v_t || '/ctc3.pdf', 'ctc3.pdf', repeat('c3', 32), NULL, NULL);
  PERFORM pg_temp.dc_ca('d');
  PERFORM pg_temp.dc_astept('t_citire_ai', 'editor executie rezerva citirea', pg_temp.dc_cod(format('SELECT public.fn_sud_citire_rezerva(%s, ''principal'', ''claude-sonnet-5-5'', %L::uuid)', v_id, v_cheie)), '42501');
  PERFORM pg_temp.dc_ca('c');
  r := public.fn_sud_citire_rezerva(v_id, 'principal', 'claude-sonnet-5-5', v_cheie);
  IF r->>'rezultat' IS DISTINCT FROM 'nou' THEN RAISE EXCEPTION 't_citire_ai FAIL: rezervarea = %', r; END IF;
  IF public.fn_sud_citire_salveaza(v_cheie, NULL, 0, true, 'proba_dry') IS DISTINCT FROM (r->>'id')::bigint THEN RAISE EXCEPTION 't_citire_ai FAIL: inchiderea cererii'; END IF;
  PERFORM pg_temp.dc_ca('a');
  IF (SELECT row(stare, eroare_cod, creat_de) FROM public.sud_citiri WHERE cheie_idempotenta = v_cheie) IS DISTINCT FROM row('esuat'::text, 'proba_dry'::text, pg_temp.dc_u('c')) THEN
    RAISE EXCEPTION 't_citire_ai FAIL: cererea nu e esuat / a CTC-ului';
  END IF;
  RAISE NOTICE 'DRY 20270121a t_citire_ai ok (c rezerva + inchide; d refuzat)';
END $t$;

-- ── t_retragere_imediata: owner-ul il retrage pe c → dreptul dispare imediat (nu la sfarsitul zilei), ciorna lui ramane si o confirma MP-ul ──
DO $t$
DECLARE v_p bigint := pg_temp.dc_id('p1'); v_t bigint := pg_temp.dc_id('t1'); v_id bigint; v_rc bigint := pg_temp.dc_id('rc'); n int;
BEGIN
  PERFORM pg_temp.dc_ca('c');
  INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ('izo-ndt', v_p || '/' || v_t || '/ctc4.pdf', auth.uid(), auth.uid()::text);
  v_id := public.fn_sud_buletin_incarca(v_t, 'PT', 'CTC-364', DATE '2026-10-06', 'LAB DRY', v_p || '/' || v_t || '/ctc4.pdf', 'ctc4.pdf', repeat('c4', 32), NULL, NULL);
  PERFORM pg_temp.dc_ca('a');
  PERFORM public.fn_ctc_responsabil_retrage(v_rc, 'pleaca din firma (proba)');
  PERFORM pg_temp.dc_ca('c');
  IF pg_temp.dc_drepturi(v_p) IS DISTINCT FROM 'f|t|f|f' THEN RAISE EXCEPTION 't_retragere_imediata FAIL: dupa retragere c are %', pg_temp.dc_drepturi(v_p); END IF;
  PERFORM pg_temp.dc_astept('t_retragere_imediata', 'retrasul confirma ciorna lui', pg_temp.dc_cod(format('SELECT public.fn_sud_buletin_confirma(%s, 1, ''[{"cod_raw": "T12S8", "rezultat": "acceptat"}]''::jsonb)', v_id)), '42501');
  PERFORM pg_temp.dc_astept('t_retragere_imediata', 'retrasul urca in izo-ndt', pg_temp.dc_cod(format('INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES (''izo-ndt'', %L, auth.uid(), auth.uid()::text)', v_p || '/' || v_t || '/c5.pdf')), '42501');
  PERFORM pg_temp.dc_ca('b');
  n := public.fn_sud_buletin_confirma(v_id, 1, '[{"cod_raw": "T12S8", "rezultat": "acceptat"}]'::jsonb);
  IF n <> 1 THEN RAISE EXCEPTION 't_retragere_imediata FAIL: MP-ul nu confirma ciorna retrasului'; END IF;
  RAISE NOTICE 'DRY 20270121a t_retragere_imediata ok (retragerea taie dreptul imediat; ciorna ramane, o confirma MP-ul)';
END $t$;

-- ── t_anon: fara EXECUTE pe dreptul buletinelor / RPC-urile rubricii, fara SELECT pe buletine / rubrica ──
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
DO $t$
BEGIN
  IF auth.uid() IS NOT NULL OR current_user <> 'anon' THEN RAISE EXCEPTION 't_anon: identitate gresita'; END IF;
  PERFORM pg_temp.dc_astept('t_anon', 'SELECT buletine', pg_temp.dc_cod('SELECT count(*) FROM public.sud_buletine'), '42501');
  PERFORM pg_temp.dc_astept('t_anon', 'SELECT rubrica', pg_temp.dc_cod('SELECT count(*) FROM public.ctc_responsabili'), '42501');
  PERFORM pg_temp.dc_astept('t_anon', 'EXECUTE drept', pg_temp.dc_cod('SELECT public.fn_sud_drept_buletine(1)'), '42501');
  PERFORM pg_temp.dc_astept('t_anon', 'EXECUTE adauga', pg_temp.dc_cod('SELECT public.fn_ctc_responsabil_adauga(1, NULL, NULL)'), '42501');
  PERFORM pg_temp.dc_astept('t_anon', 'EXECUTE retrage', pg_temp.dc_cod('SELECT public.fn_ctc_responsabil_retrage(1, ''x'')'), '42501');
  RAISE NOTICE 'DRY 20270121a t_anon ok';
END $t$;
RESET ROLE;
DO $t$ BEGIN RAISE NOTICE 'DRY 20270121a TOTUL OK'; END $t$;
ROLLBACK;
