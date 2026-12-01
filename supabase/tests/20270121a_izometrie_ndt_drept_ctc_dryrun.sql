-- DRY 20270121a_izometrie_ndt_drept_ctc: se ruleaza DUPA aplicarea migrarii (pe 20270114a + 20270115b + 20270116a + 20270120a), intr-o singura tranzactie
-- cu ROLLBACK la final (nimic ramane), pe clona PG17 (psql -X -v ON_ERROR_STOP=1 -f) sau pe PGlite (scripts/pglite/test_izometrie_ndt_drept_ctc_local.mjs).
-- Fiecare bloc scrie NOTICE 'DRY 20270121a <bloc> ok …'; orice abatere = exceptie. Valorile asteptate vin din decizia S0-4 / 4A (docs/ctc/S2B_DREPT_CTC.md),
-- scrise de mana aici, nu din codul testat (L25). Identitatea: ambele surse JWT + SET LOCAL ROLE authenticated, verificate la fiecare schimbare (auth.uid,
-- current_user, rol fara BYPASSRLS). Conturi SINTETICE (uuid-uri f3000000-…), fise sintetice 9331-9340, proiectele DRY-CTC-P1 / P2 cu tronsoanele TR12:
--   a = owner; b = MP-ul lui P1 (fisa 9331, modulul executie); c = responsabilul CTC al lui P1 (decizie CTC_QC SEMNATA, in vigoare; modulul ctc);
--   d = editor 'executie' fara decizie; e = responsabilul CTC al lui P2 (nu al lui P1); f = decizie CTC_QC pe P1 doar EMISA (nesemnata);
--   g = decizie semnata pe P1 EXPIRATA (data_efect_pana ieri); h = decizie semnata pe P1 cu efect VIITOR (maine); i = decizie semnata in vigoare pe P1,
--   dar FARA niciun modul (fara citire); j = decizie pe P1 REVOCATA; k = decizie de MP (alt tip) semnata pe P1, fara a fi MP in echipa.
-- Deciziile se scriu direct ca postgres (trigger-ul de imuabilitate al productiei lasa rolurile ne-API sa scrie; creat_de explicit, numar + an pentru
-- starile ne-draft, an 2099 ca sa nu ciocneasca registrul real). Fisierul din izo-ndt il scrie contul, ca Storage API.
-- FIXTURI: pe clona, daca employees / profiles / executie_tronsoane / hr_decizii cer alte coloane NOT NULL, se completeaza DOAR blocul FIXTURI.
-- Constrangerile productiei cunoscute (22.11.2026): employees.department NOT NULL, profiles.role explicit, o fisa = un cont, user_module_access.module → app_modules(key).
BEGIN;
SET LOCAL search_path = public, pg_temp;
CREATE TEMP TABLE dc_fix (k text PRIMARY KEY, id bigint) ON COMMIT DROP;
GRANT SELECT, INSERT ON dc_fix TO authenticated;

-- ── t_migrare: precondiția (migrarea aplicată: funcția noua, corpurile noi, politicile pe dreptul buletinelor, fn_sud_drept neatinsa) ──
DO $t$
BEGIN
  IF to_regprocedure('public.fn_sud_drept_buletine(bigint)') IS NULL
     OR (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\_sud\_%') <> 27
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_sud_drept(bigint, text)')) IS DISTINCT FROM 'b95f48de906c9d0047579ca69e961349'
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_sud_buletin_confirma(bigint, integer, jsonb)')) IS DISTINCT FROM 'b1909f4f3b28c60578f1e65e3c32b35a'
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_sud_buletin_incarca(bigint, text, text, date, text, text, text, text, jsonb, text)')) IS DISTINCT FROM '7bf3e77774e2bcea0b664f171fb40c68'
     OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname = 'sud_ndt_incarcare'
                      AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%fn_sud_drept_buletine%')
     OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname = 'sud_ndt_r_ins'
                      AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%fn_sud_drept_buletine%')
     OR NOT EXISTS (SELECT 1 FROM public.hr_decizii_tipuri WHERE cod = 'CTC_QC' AND nivel = 'proiect') THEN
    RAISE EXCEPTION 't_migrare FAIL: migrarea 20270121a nu e aplicata (sau tipul CTC_QC lipseste)';
  END IF;
  RAISE NOTICE 'DRY 20270121a t_migrare ok';
END $t$;

-- ── FIXTURI (identitati sintetice; id-urile proiectelor / tronsoanelor vin din RETURNING) ──
DO $fix$
DECLARE v1 bigint; v2 bigint; t1 bigint; t2 bigint; v_azi date := public._hr_azi();
BEGIN
  INSERT INTO public.employees (id, name, department) VALUES
    (9331, 'DRY CTC MP UNU', 'Executie'), (9332, 'DRY CTC RESP UNU', 'CTC'), (9333, 'DRY CTC EXEC', 'Executie'), (9334, 'DRY CTC RESP DOI', 'CTC'),
    (9335, 'DRY CTC EMIS', 'CTC'), (9336, 'DRY CTC EXPIRAT', 'CTC'), (9337, 'DRY CTC VIITOR', 'CTC'), (9338, 'DRY CTC FARA MODUL', 'CTC'),
    (9339, 'DRY CTC REVOCAT', 'CTC'), (9340, 'DRY CTC DECIZIE MP', 'Executie');
  -- conturile a..k → uuid-uri sintetice f3000000-…-0000000000<XY> (XY hexa, aceeasi harta ca pg_temp.dc_u)
  IF to_regclass('auth.users') IS NOT NULL THEN
    INSERT INTO auth.users (id) SELECT ('f3000000-0000-4000-8000-0000000000' || s)::uuid FROM unnest(ARRAY['a1','b1','c1','d1','e1','f1','71','81','91','61','51']) s
    ON CONFLICT (id) DO NOTHING;
  END IF;
  INSERT INTO public.profiles (id, is_owner, employee_id, role) VALUES
    ('f3000000-0000-4000-8000-0000000000a1', true, NULL, 'teren'), ('f3000000-0000-4000-8000-0000000000b1', false, 9331, 'teren'),
    ('f3000000-0000-4000-8000-0000000000c1', false, 9332, 'teren'), ('f3000000-0000-4000-8000-0000000000d1', false, 9333, 'teren'),
    ('f3000000-0000-4000-8000-0000000000e1', false, 9334, 'teren'), ('f3000000-0000-4000-8000-0000000000f1', false, 9335, 'teren'),
    ('f3000000-0000-4000-8000-000000000071', false, 9336, 'teren'), ('f3000000-0000-4000-8000-000000000081', false, 9337, 'teren'),
    ('f3000000-0000-4000-8000-000000000091', false, 9338, 'teren'), ('f3000000-0000-4000-8000-000000000061', false, 9339, 'teren'),
    ('f3000000-0000-4000-8000-000000000051', false, 9340, 'teren')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('executie', NULL, 'Executie', true, true), ('ctc', NULL, 'CTC', true, true)
    ON CONFLICT (key) DO NOTHING;
  INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES
    ('f3000000-0000-4000-8000-0000000000b1', 'executie', 'editor'),
    ('f3000000-0000-4000-8000-0000000000c1', 'ctc', 'editor'), ('f3000000-0000-4000-8000-0000000000d1', 'executie', 'editor'),
    ('f3000000-0000-4000-8000-0000000000e1', 'ctc', 'editor'), ('f3000000-0000-4000-8000-0000000000f1', 'ctc', 'editor'),
    ('f3000000-0000-4000-8000-000000000071', 'ctc', 'editor'), ('f3000000-0000-4000-8000-000000000081', 'ctc', 'editor'),
    ('f3000000-0000-4000-8000-000000000061', 'ctc', 'editor'), ('f3000000-0000-4000-8000-000000000051', 'ctc', 'editor');
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-CTC-P1', 'Dry drept CTC P1', 9331) RETURNING id INTO v1;
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('DRY-CTC-P2', 'Dry drept CTC P2', NULL) RETURNING id INTO v2;
  INSERT INTO dc_fix VALUES ('p1', v1), ('p2', v2);
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v1, 'TR12') RETURNING id INTO t1;
  INSERT INTO public.executie_tronsoane (proiect_id, cod) VALUES (v2, 'TR12') RETURNING id INTO t2;
  INSERT INTO dc_fix VALUES ('t1', t1), ('t2', t2);
  INSERT INTO public.executie_pachete_lansare (proiect_id, tronson_id, cod) VALUES (v1, t1, 'PL-DRY') RETURNING id INTO t2;
  INSERT INTO dc_fix VALUES ('k1', t2);
  -- deciziile HR (registrul 20261018a), scrise direct ca postgres: semnata / emisa / revocata, cu numar + an pentru starile ne-draft (CHECK)
  INSERT INTO public.hr_decizii (serie, an, numar, tip_cod, eticheta_functie, nivel, employee_id, persoana_nume, proiect_id, data_emitere, data_efect, data_efect_pana, stare, creat_de) VALUES
    ('HR', 2099, 990001, 'CTC_QC', 'Responsabil CTC', 'proiect', 9332, 'DRY CTC RESP UNU', v1, v_azi - 10, v_azi - 10, NULL, 'semnata', 'f3000000-0000-4000-8000-0000000000a1'),
    ('HR', 2099, 990002, 'CTC_QC', 'Responsabil CTC', 'proiect', 9334, 'DRY CTC RESP DOI', v2, v_azi - 10, v_azi - 10, NULL, 'semnata', 'f3000000-0000-4000-8000-0000000000a1'),
    ('HR', 2099, 990003, 'CTC_QC', 'Responsabil CTC', 'proiect', 9335, 'DRY CTC EMIS', v1, v_azi - 10, v_azi - 10, NULL, 'emisa', 'f3000000-0000-4000-8000-0000000000a1'),
    ('HR', 2099, 990004, 'CTC_QC', 'Responsabil CTC', 'proiect', 9336, 'DRY CTC EXPIRAT', v1, v_azi - 40, v_azi - 40, v_azi - 1, 'semnata', 'f3000000-0000-4000-8000-0000000000a1'),
    ('HR', 2099, 990005, 'CTC_QC', 'Responsabil CTC', 'proiect', 9337, 'DRY CTC VIITOR', v1, v_azi, v_azi + 1, NULL, 'semnata', 'f3000000-0000-4000-8000-0000000000a1'),
    ('HR', 2099, 990006, 'CTC_QC', 'Responsabil CTC', 'proiect', 9338, 'DRY CTC FARA MODUL', v1, v_azi - 10, v_azi - 10, NULL, 'semnata', 'f3000000-0000-4000-8000-0000000000a1'),
    ('HR', 2099, 990007, 'CTC_QC', 'Responsabil CTC', 'proiect', 9339, 'DRY CTC REVOCAT', v1, v_azi - 10, v_azi - 10, NULL, 'revocata', 'f3000000-0000-4000-8000-0000000000a1'),
    ('HR', 2099, 990008, 'MP', 'Manager Proiect', 'proiect', 9340, 'DRY CTC DECIZIE MP', v1, v_azi - 10, v_azi - 10, NULL, 'semnata', 'f3000000-0000-4000-8000-0000000000a1');
  RAISE NOTICE 'DRY 20270121a fixturi ok: P1 % P2 % azi %', v1, v2, v_azi;
END $fix$;
CREATE FUNCTION pg_temp.dc_id(p text) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT id FROM dc_fix WHERE k = p $f$;
CREATE FUNCTION pg_temp.dc_u(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('f3000000-0000-4000-8000-0000000000' || CASE p WHEN 'a' THEN 'a1' WHEN 'b' THEN 'b1' WHEN 'c' THEN 'c1' WHEN 'd' THEN 'd1' WHEN 'e' THEN 'e1' WHEN 'f' THEN 'f1'
                                                     WHEN 'g' THEN '71' WHEN 'h' THEN '81' WHEN 'i' THEN '91' WHEN 'j' THEN '61' WHEN 'k' THEN '51' END)::uuid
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

-- ── t_drept: matricea dreptului (buletine | citire | export | scriere) pe P1 si P2, scrisa de mana din decizia S0-4 / 4A ──
DO $t$
DECLARE r record; v_got text; v_p1 bigint := pg_temp.dc_id('p1'); v_p2 bigint := pg_temp.dc_id('p2');
BEGIN
  FOR r IN SELECT * FROM (VALUES
      -- cont, P1 (b|c|e|s), P2 (b|c|e|s)
      ('a', 't|t|t|t', 't|t|t|t'),   -- owner: tot, peste tot (neschimbat)
      ('b', 't|t|t|t', 'f|t|t|f'),   -- MP-ul lui P1 (cu modulul executie, ca un MP real): tot pe P1; pe P2 doar citire + export (ca azi), fara buletine
      ('c', 't|t|f|f', 'f|t|f|f'),   -- responsabilul CTC al lui P1: buletine DOAR pe P1; citire pe ambele (modulul ctc); export / scriere NICIUNDE
      ('d', 'f|t|t|f', 'f|t|t|f'),   -- editor executie fara decizie: citire + export (ca azi), fara buletine / scriere
      ('e', 'f|t|f|f', 't|t|f|f'),   -- responsabilul CTC al lui P2: buletine doar pe P2
      ('f', 'f|t|f|f', 'f|t|f|f'),   -- decizie doar EMISA (nesemnata): fara buletine
      ('g', 'f|t|f|f', 'f|t|f|f'),   -- decizie semnata EXPIRATA: fara buletine
      ('h', 'f|t|f|f', 'f|t|f|f'),   -- decizie semnata cu efect VIITOR: fara buletine (azi)
      ('i', 'f|f|f|f', 'f|f|f|f'),   -- decizie semnata in vigoare, dar fara niciun modul: fara citire → fara buletine
      ('j', 'f|t|f|f', 'f|t|f|f'),   -- decizie REVOCATA: fara buletine
      ('k', 'f|t|f|f', 'f|t|f|f')    -- decizie de alt tip (MP) semnata: nu e CTC_QC → fara buletine; nu e in echipa → fara scriere
    ) x(cont, p1, p2) LOOP
    PERFORM pg_temp.dc_ca(r.cont);
    v_got := pg_temp.dc_drepturi(v_p1);
    IF v_got IS DISTINCT FROM r.p1 THEN RAISE EXCEPTION 't_drept FAIL: contul % pe P1 = % (astepta %)', r.cont, v_got, r.p1; END IF;
    v_got := pg_temp.dc_drepturi(v_p2);
    IF v_got IS DISTINCT FROM r.p2 THEN RAISE EXCEPTION 't_drept FAIL: contul % pe P2 = % (astepta %)', r.cont, v_got, r.p2; END IF;
    -- niciodata NULL; proiect NULL = fals; proiect inexistent = fals pentru toti in afara owner-ului (fn_sud_drept da owner-ului adevarat pe orice id
    -- nenul — existenta proiectului o verifica functiile de scriere, sub lock; neschimbat)
    IF public.fn_sud_drept_buletine(NULL) IS DISTINCT FROM false OR public.fn_sud_drept_buletine(-1) IS DISTINCT FROM (r.cont = 'a') THEN
      RAISE EXCEPTION 't_drept FAIL: contul %: NULL / inexistent (% / %)', r.cont, public.fn_sud_drept_buletine(NULL), public.fn_sud_drept_buletine(-1);
    END IF;
  END LOOP;
  RAISE NOTICE 'DRY 20270121a t_drept ok (11 conturi x 2 proiecte; nivelele citire / export / scriere neschimbate)';
END $t$;

-- ── t_incarca: responsabilul CTC urca fisierul (politicile de incarcare) si inregistreaza buletinul; editorul executie si CTC-ul altui proiect nu pot ──
DO $t$
DECLARE v_p bigint := pg_temp.dc_id('p1'); v_t bigint := pg_temp.dc_id('t1'); v_id bigint; v_cale text;
BEGIN
  v_cale := v_p || '/' || v_t || '/ctc1.pdf';
  PERFORM pg_temp.dc_ca('d');
  PERFORM pg_temp.dc_astept('t_incarca', 'editor executie urca in izo-ndt', pg_temp.dc_cod(format('INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES (''izo-ndt'', %L, auth.uid(), auth.uid()::text)', v_p || '/' || v_t || '/d.pdf')), '42501');
  PERFORM pg_temp.dc_ca('e');
  PERFORM pg_temp.dc_astept('t_incarca', 'CTC-ul altui proiect urca in izo-ndt pe P1', pg_temp.dc_cod(format('INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES (''izo-ndt'', %L, auth.uid(), auth.uid()::text)', v_p || '/' || v_t || '/e.pdf')), '42501');
  PERFORM pg_temp.dc_ca('f');
  PERFORM pg_temp.dc_astept('t_incarca', 'decizia nesemnata urca in izo-ndt', pg_temp.dc_cod(format('INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES (''izo-ndt'', %L, auth.uid(), auth.uid()::text)', v_p || '/' || v_t || '/f.pdf')), '42501');
  PERFORM pg_temp.dc_ca('c');
  INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ('izo-ndt', v_cale, auth.uid(), auth.uid()::text);
  v_id := public.fn_sud_buletin_incarca(v_t, 'PA-UT', 'CTC-362', DATE '2026-10-06', 'LAB DRY', v_cale, 'ctc1.pdf', repeat('c1', 32), NULL, NULL);
  INSERT INTO dc_fix VALUES ('b1', v_id);
  -- fisierul propriu, dar fara drept: inregistrarea refuzata (42501), inaintea oricarei validari de continut
  PERFORM pg_temp.dc_ca('d');
  PERFORM pg_temp.dc_astept('t_incarca', 'editor executie inregistreaza', pg_temp.dc_cod(format('SELECT public.fn_sud_buletin_incarca(%s, ''PA-UT'', ''D-1'', DATE ''2026-10-06'', NULL, %L, ''d.pdf'', %L, NULL, NULL)', v_t, v_p || '/' || v_t || '/d.pdf', repeat('d1', 32))), '42501');
  PERFORM pg_temp.dc_ca('i');
  PERFORM pg_temp.dc_astept('t_incarca', 'CTC fara modul inregistreaza', pg_temp.dc_cod(format('SELECT public.fn_sud_buletin_incarca(%s, ''PA-UT'', ''I-1'', DATE ''2026-10-06'', NULL, %L, ''i.pdf'', %L, NULL, NULL)', v_t, v_p || '/' || v_t || '/i.pdf', repeat('11', 32))), '42501');
  PERFORM pg_temp.dc_ca('a');
  IF (SELECT row(stare, incarcat_de, proiect_id, tronson_id) FROM public.sud_buletine WHERE id = v_id) IS DISTINCT FROM row('ciorna'::text, pg_temp.dc_u('c'), v_p, v_t) THEN
    RAISE EXCEPTION 't_incarca FAIL: buletinul nu e ciorna incarcata de responsabilul CTC';
  END IF;
  -- MP-ul vede ciorna CTC-ului si o poate confirma / anula ca pana acum (nimic luat MP-ului): doar citirea aici, confirmarea in t_confirma
  PERFORM pg_temp.dc_ca('b');
  IF (SELECT count(*) FROM public.sud_buletine WHERE id = v_id) <> 1 THEN RAISE EXCEPTION 't_incarca FAIL: MP-ul nu vede ciorna CTC-ului'; END IF;
  RAISE NOTICE 'DRY 20270121a t_incarca ok (c urca + inregistreaza; d / e / f / i refuzati)';
END $t$;

-- ── t_confirma: responsabilul CTC confirma (corpul 20270120a: remedierea numerotata ramane); editorul nu; MP-ul confirma in continuare o alta ciorna ──
DO $t$
DECLARE v_id bigint := pg_temp.dc_id('b1'); v_p bigint := pg_temp.dc_id('p1'); v_t bigint := pg_temp.dc_id('t1'); n int; s text; v_id2 bigint;
  randuri text := '[{"cod_raw": "GAZPET TR12 S438", "rezultat": "respins", "data_inspectie": "2026-10-01"},
                   {"cod_raw": "GAZPET TR12 S438R2", "rezultat": "acceptat", "data_inspectie": "2026-10-05"},
                   {"cod_raw": "T12S50A", "rezultat": "acceptat"}]';
BEGIN
  PERFORM pg_temp.dc_ca('d');
  PERFORM pg_temp.dc_astept('t_confirma', 'editor executie confirma', pg_temp.dc_cod(format('SELECT public.fn_sud_buletin_confirma(%s, 1, %L::jsonb)', v_id, randuri)), '42501');
  PERFORM pg_temp.dc_ca('e');
  PERFORM pg_temp.dc_astept('t_confirma', 'CTC-ul altui proiect confirma', pg_temp.dc_cod(format('SELECT public.fn_sud_buletin_confirma(%s, 1, %L::jsonb)', v_id, randuri)), '42501');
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
  INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ('izo-ndt', v_p || '/' || v_t || '/ctc2.pdf', auth.uid(), auth.uid()::text);
  v_id := public.fn_sud_buletin_incarca(v_t, 'UT', 'CTC-363', DATE '2026-10-06', 'LAB DRY', v_p || '/' || v_t || '/ctc2.pdf', 'ctc2.pdf', repeat('c3', 32), NULL, NULL);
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

-- ── t_anon: fara EXECUTE pe dreptul buletinelor / SELECT pe buletine ──
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
DO $t$
BEGIN
  IF auth.uid() IS NOT NULL OR current_user <> 'anon' THEN RAISE EXCEPTION 't_anon: identitate gresita'; END IF;
  PERFORM pg_temp.dc_astept('t_anon', 'SELECT', pg_temp.dc_cod('SELECT count(*) FROM public.sud_buletine'), '42501');
  PERFORM pg_temp.dc_astept('t_anon', 'EXECUTE', pg_temp.dc_cod('SELECT public.fn_sud_drept_buletine(1)'), '42501');
  RAISE NOTICE 'DRY 20270121a t_anon ok';
END $t$;
RESET ROLE;
DO $t$ BEGIN RAISE NOTICE 'DRY 20270121a TOTUL OK'; END $t$;
ROLLBACK;
