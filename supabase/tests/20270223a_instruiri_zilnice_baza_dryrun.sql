-- DRY 20270223a_instruiri_zilnice_baza: se ruleaza DUPA aplicarea migrarii, intr-o singura tranzactie cu ROLLBACK la final (nimic ramane), pe clona PG17
-- (psql -v ON_ERROR_STOP=1 -f, ca superuser; identitatile se schimba cu SET LOCAL ROLE authenticated + claims JWT). Fiecare bloc scrie NOTICE '<bloc> ok';
-- orice abatere = exceptie. Conturi SINTETICE (uuid f0000000-…): a = owner, b = MP al proiectului P1 (fisa de angajat = mp_employee_id), c = viewer doar pe P2.
BEGIN;
CREATE TEMP TABLE ir_fix (k text PRIMARY KEY, v bigint);
GRANT ALL ON ir_fix TO PUBLIC;
DO $fix$
DECLARE v bigint;
BEGIN
  INSERT INTO public.employees (id, name, department) VALUES (9201, 'IR MP', 'Executie'), (9202, 'IR OM 1', 'Executie'), (9203, 'IR OM 2', 'Executie');
  INSERT INTO auth.users (id) VALUES ('f0000000-0000-4000-8000-00000000000a'), ('f0000000-0000-4000-8000-00000000000b'), ('f0000000-0000-4000-8000-00000000000c')
    ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id, is_owner, employee_id, role) VALUES
    ('f0000000-0000-4000-8000-00000000000a', true, NULL, 'teren'), ('f0000000-0000-4000-8000-00000000000b', false, 9201, 'teren'),
    ('f0000000-0000-4000-8000-00000000000c', false, NULL, 'teren')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role;
  INSERT INTO public.app_modules (key, parent_key, name, is_active, show_on_homepage) VALUES ('executie', NULL, 'Executie', true, true) ON CONFLICT (key) DO NOTHING;
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('IR-P1', 'Instruiri P1', 9201) RETURNING id INTO v;
  INSERT INTO ir_fix VALUES ('p1', v);
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('IR-P2', 'Instruiri P2 (alt MP)', NULL) RETURNING id INTO v;
  INSERT INTO ir_fix VALUES ('p2', v);
  -- accesul pe proiect (executie_acces_proiect): un cont FARA randuri aici = nerestrans (regula platformei); b = editor DOAR pe P1, c = viewer DOAR pe P2
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES
    ('f0000000-0000-4000-8000-00000000000b', (SELECT f.v FROM ir_fix f WHERE f.k = 'p1'), 'editor'), ('f0000000-0000-4000-8000-00000000000c', (SELECT f.v FROM ir_fix f WHERE f.k = 'p2'), 'viewer');
END $fix$;

-- ── t_implicite: coloanele noi sunt pe implicit pe proiectele existente ──
DO $t$ BEGIN
  IF EXISTS (SELECT 1 FROM public.executie_proiecte WHERE instruiri_active OR cod_transgaz IS NOT NULL OR isu_text IS NOT NULL OR supraveghetor_employee_id IS NOT NULL
             OR instruiri_nr_permis <> 1 OR instruiri_nr_pv <> 1) THEN RAISE EXCEPTION 't_implicite'; END IF;
  RAISE NOTICE 't_implicite ok';
END $t$;

-- ── t_owner: owner-ul scrie peste tot; constrangerile tin ──
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000a', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p1 bigint := (SELECT v FROM ir_fix WHERE k = 'p1'); z bigint; n int; e text; rez jsonb;
BEGIN
  IF current_user <> 'authenticated' OR auth.uid() IS DISTINCT FROM 'f0000000-0000-4000-8000-00000000000a'::uuid THEN RAISE EXCEPTION 't_owner: identitate'; END IF;
  INSERT INTO public.instruiri_zi (proiect_id, data) VALUES (p1, DATE '2026-12-14') RETURNING id INTO z;
  INSERT INTO ir_fix VALUES ('z1', z);
  INSERT INTO public.instruiri_zi (proiect_id, data) VALUES ((SELECT f.v FROM ir_fix f WHERE f.k = 'p2'), DATE '2026-12-14') RETURNING id INTO n;
  INSERT INTO ir_fix VALUES ('z2', n);
  INSERT INTO public.instruiri_prezenta (proiect_id, data, employee_id, tronson_cod, echipa) VALUES (p1, DATE '2026-12-14', 9202, 'T1', 'A');
  -- un om, un singur loc pe zi
  BEGIN INSERT INTO public.instruiri_prezenta (proiect_id, data, employee_id, tronson_cod) VALUES (p1, DATE '2026-12-14', 9202, 'T2'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN unique_violation THEN NULL; END;
  -- echipa = o litera mare
  BEGIN INSERT INTO public.instruiri_prezenta (proiect_id, data, employee_id, echipa) VALUES (p1, DATE '2026-12-14', 9203, 'ab'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  -- confirmare completa sau deloc
  INSERT INTO public.instruiri_prezenta (proiect_id, data, employee_id, confirmat_la) VALUES (p1, DATE '2026-12-14', 9203, now());   -- ora fara persoana = ignorata de BD
  IF (SELECT confirmat_la FROM public.instruiri_prezenta WHERE data = DATE '2026-12-14' AND employee_id = 9203) IS NOT NULL THEN RAISE EXCEPTION 't_owner: confirmat_la fara confirmat_de'; END IF;
  -- documente: numarul NU se scrie din client; utilajele nu au numar
  INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, tronson_cod, echipa) VALUES (z, p1, 'pv_instruire', 'T1', 'C');
  INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, tronson_cod) VALUES (z, p1, 'permis_foc', 'T1');
  INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip) VALUES (z, p1, 'utilaje');
  BEGIN INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, tronson_cod, echipa, numar) VALUES (z, p1, 'pv_instruire', 'T2', 'A', 85); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, numar) VALUES (z, p1, 'utilaje', 5); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  -- confirmarea fara numere = refuz; apoi rezervarea (un pas atomic, idempotent, fara goluri)
  BEGIN UPDATE public.instruiri_zi SET status = 'confirmat', confirmat_de = auth.uid(), pdf_path = 'x.pdf' WHERE id = z; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  rez := public.fn_instruiri_rezerva_numere(z);
  IF jsonb_array_length(rez) <> 3 OR (SELECT numar_text FROM public.instruiri_zi_doc WHERE zi_id = z AND tip = 'pv_instruire') <> '1C'
     OR (SELECT numar_text FROM public.instruiri_zi_doc WHERE zi_id = z AND tip = 'permis_foc') <> '1'
     OR (SELECT numar FROM public.instruiri_zi_doc WHERE zi_id = z AND tip = 'utilaje') IS NOT NULL THEN RAISE EXCEPTION 't_owner: rezervare %', rez; END IF;
  IF (SELECT instruiri_nr_permis FROM public.executie_proiecte WHERE id = p1) <> 2 OR (SELECT instruiri_nr_pv FROM public.executie_proiecte WHERE id = p1) <> 2 THEN RAISE EXCEPTION 't_owner: contoare'; END IF;
  PERFORM public.fn_instruiri_rezerva_numere(z);   -- a doua oara: aceleasi numere, contoarele neschimbate (fara goluri)
  IF (SELECT instruiri_nr_permis FROM public.executie_proiecte WHERE id = p1) <> 2 OR (SELECT instruiri_nr_pv FROM public.executie_proiecte WHERE id = p1) <> 2 THEN RAISE EXCEPTION 't_owner: idempotenta'; END IF;
  BEGIN UPDATE public.instruiri_zi_doc SET numar = 9 WHERE zi_id = z AND tip = 'permis_foc'; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.instruiri_zi_doc SET numar = NULL WHERE zi_id = z AND tip = 'permis_foc'; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.instruiri_zi_doc SET echipa = 'B' WHERE zi_id = z AND tip = 'pv_instruire'; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN DELETE FROM public.instruiri_zi_doc WHERE zi_id = z AND tip = 'permis_foc'; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  -- dosarul cu documente numerotate nu se sterge (0 randuri), doar se anuleaza
  DELETE FROM public.instruiri_zi WHERE id = z; GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 't_owner: dosar numerotat sters'; END IF;
  -- confirmat fara PDF = refuz; ciorna ok
  BEGIN UPDATE public.instruiri_zi SET status = 'confirmat', confirmat_la = now(), confirmat_de = auth.uid() WHERE id = z; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE public.instruiri_zi SET status = 'confirmat', confirmat_la = now(), confirmat_de = auth.uid(), pdf_path = 'instruiri/p1/2026-12-14.pdf' WHERE id = z;
  BEGIN UPDATE public.instruiri_zi SET status = 'trimis' WHERE id = z; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.instruiri_zi SET status = 'altceva' WHERE id = z; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  -- un dosar pe proiect si zi
  BEGIN INSERT INTO public.instruiri_zi (proiect_id, data) VALUES (p1, DATE '2026-12-14'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN unique_violation THEN NULL; END;
  -- stergerea dosarului confirmat e refuzata de politica (doar ciorna): 0 randuri
  DELETE FROM public.instruiri_zi WHERE id = z; GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 't_owner: dosar confirmat sters'; END IF;
  BEGIN PERFORM public.fn_instruiri_rezerva_numere(-1); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_rezerva_numere(z); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;   -- dosar confirmat
  -- invitatie: doar hash-ul tokenului, 64 hex
  INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, creat_de, expira_la) VALUES (9202, repeat('a', 64), auth.uid(), now() + interval '2 days');
  BEGIN INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, creat_de, expira_la) VALUES (9202, 'tokenul-in-clar', auth.uid(), now() + interval '2 days'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE NOTICE 't_owner ok';
END $t$;

-- ── t_garzi: legatura dosar-proiect, proveniența confirmarii, inghetarea dupa confirmare (Jakarinos r1 P1) ──
DO $t$
DECLARE p1 bigint := (SELECT v FROM ir_fix WHERE k = 'p1'); p2 bigint := (SELECT v FROM ir_fix WHERE k = 'p2'); z1 bigint := (SELECT v FROM ir_fix WHERE k = 'z1'); z bigint; n int; d bigint;
BEGIN
  -- copil cu proiect_id din alt proiect decat dosarul = refuz (FK compus)
  INSERT INTO public.instruiri_zi (proiect_id, data) VALUES (p1, DATE '2026-12-19') RETURNING id INTO z;
  BEGIN INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, tronson_cod) VALUES (z, p2, 'permis_foc', 'T9'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN INSERT INTO public.instruiri_scanuri (zi_id, proiect_id, fisier_path, fisier_nume) VALUES (z, p2, 'x/y.pdf', 'y.pdf'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  -- si prin reparentarea unui copil existent (UPDATE) — dosarul ramane al proiectului sau
  INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, tronson_cod) VALUES (z, p1, 'permis_foc', 'T9');
  BEGIN UPDATE public.instruiri_zi_doc SET proiect_id = p2 WHERE zi_id = z; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN foreign_key_violation OR check_violation THEN NULL; END;
  -- dosarul confirmat (z1) e inghetat pentru utilizator: ciorna inapoi, documente, prezenta
  BEGIN UPDATE public.instruiri_zi SET status = 'ciorna', confirmat_de = NULL, confirmat_la = NULL WHERE id = z1; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.instruiri_zi SET pdf_path = 'altul.pdf' WHERE id = z1; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.instruiri_zi SET trimis_la = now(), trimis_catre = ARRAY['x@y.ro'] WHERE id = z1; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN UPDATE public.instruiri_zi_doc SET tronson_cod = 'T5' WHERE zi_id = z1; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN DELETE FROM public.instruiri_zi_doc WHERE zi_id = z1; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, tronson_cod) VALUES (z1, p1, 'permis_foc', 'T7'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.instruiri_prezenta SET tronson_cod = 'T3' WHERE proiect_id = p1 AND data = DATE '2026-12-14'; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN DELETE FROM public.instruiri_prezenta WHERE proiect_id = p1 AND data = DATE '2026-12-14'; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN INSERT INTO public.instruiri_prezenta (proiect_id, data, employee_id) VALUES (p1, DATE '2026-12-14', 9203); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  -- scanul semnat de mana se poate adauga DUPA confirmare
  INSERT INTO public.instruiri_scanuri (zi_id, proiect_id, fisier_path, fisier_nume, uploadat_de) VALUES (z1, p1, 'instruiri/p1/scan.pdf', 'scan.pdf', auth.uid());
  -- confirmat -> anulat: da, cu campurile de confirmare neschimbate; apoi dosarul e inchis
  UPDATE public.instruiri_zi SET status = 'anulat' WHERE id = z1;
  BEGIN UPDATE public.instruiri_zi SET status = 'confirmat' WHERE id = z1; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  -- confirmarea nu se poate pune pe contul altcuiva; fara numar pe permis / PV nu se confirma; confirmat_la il pune serverul de BD
  INSERT INTO public.instruiri_zi (proiect_id, data) VALUES (p1, DATE '2026-12-17') RETURNING id INTO z;
  INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip, tronson_cod) VALUES (z, p1, 'permis_foc', 'T1') RETURNING id INTO d;
  BEGIN UPDATE public.instruiri_zi SET status = 'confirmat', confirmat_de = 'f0000000-0000-4000-8000-00000000000b', confirmat_la = now(), pdf_path = 'a.pdf' WHERE id = z; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.instruiri_zi SET status = 'confirmat', confirmat_de = auth.uid(), confirmat_la = now(), pdf_path = 'a.pdf' WHERE id = z; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM public.fn_instruiri_rezerva_numere(z);
  IF (SELECT numar_text FROM public.instruiri_zi_doc WHERE id = d) <> '2' THEN RAISE EXCEPTION 't_garzi: numar_text calculat de BD (asteptat 2)'; END IF;
  UPDATE public.instruiri_zi SET status = 'confirmat', confirmat_de = auth.uid(), confirmat_la = now() - interval '5 days', pdf_path = 'a.pdf' WHERE id = z;
  IF (SELECT confirmat_la FROM public.instruiri_zi WHERE id = z) < now() - interval '1 minute' THEN RAISE EXCEPTION 't_garzi: confirmat_la trebuia pus de BD'; END IF;
  -- confirmarea prezentei: pe contul propriu, cu ora pusa de BD
  BEGIN INSERT INTO public.instruiri_prezenta (proiect_id, data, employee_id, confirmat_de, confirmat_la) VALUES (p1, DATE '2026-12-18', 9203, 'f0000000-0000-4000-8000-00000000000b', now()); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO public.instruiri_prezenta (proiect_id, data, employee_id, confirmat_de, confirmat_la) VALUES (p1, DATE '2026-12-18', 9203, auth.uid(), now() - interval '3 days');
  IF (SELECT confirmat_la FROM public.instruiri_prezenta WHERE data = DATE '2026-12-18' AND employee_id = 9203) < now() - interval '1 minute' THEN RAISE EXCEPTION 't_garzi: prezenta confirmat_la'; END IF;
  -- contoarele: owner-ul le seteaza (numarul de pornire), apoi inapoi
  UPDATE public.executie_proiecte SET instruiri_nr_pv = 50 WHERE id = p1;
  IF (SELECT instruiri_nr_pv FROM public.executie_proiecte WHERE id = p1) <> 50 THEN RAISE EXCEPTION 't_garzi: owner nu seteaza contorul'; END IF;
  UPDATE public.executie_proiecte SET instruiri_nr_pv = 2 WHERE id = p1;
  -- ora confirmarii prezentei nu se editeaza separat
  UPDATE public.instruiri_prezenta SET confirmat_la = now() + interval '9 days' WHERE data = DATE '2026-12-18' AND employee_id = 9203;
  IF (SELECT confirmat_la FROM public.instruiri_prezenta WHERE data = DATE '2026-12-18' AND employee_id = 9203) > now() THEN RAISE EXCEPTION 't_garzi: confirmat_la editat'; END IF;
  RAISE NOTICE 't_garzi ok';
END $t$;

-- ── t_identitate_lipsa: rol authenticated FARA subiect JWT nu primeste calea de server ──
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
  IF auth.uid() IS NOT NULL THEN RAISE EXCEPTION 't_identitate_lipsa: identitate'; END IF;
  BEGIN INSERT INTO public.instruiri_zi (proiect_id, data) VALUES ((SELECT v FROM ir_fix WHERE k = 'p1'), DATE '2026-12-21'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_identitate_lipsa ok';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000b', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;

-- ── t_mp: MP-ul proiectului P1 lucreaza pe P1, nu vede / nu scrie pe P2 ──
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000b', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p1 bigint := (SELECT v FROM ir_fix WHERE k = 'p1'); p2 bigint := (SELECT v FROM ir_fix WHERE k = 'p2'); n int;
BEGIN
  IF auth.uid() IS DISTINCT FROM 'f0000000-0000-4000-8000-00000000000b'::uuid THEN RAISE EXCEPTION 't_mp: identitate'; END IF;
  SELECT count(*) INTO n FROM public.instruiri_zi WHERE proiect_id = p1; IF n <> 3 THEN RAISE EXCEPTION 't_mp: nu vede dosarele P1 (%)', n; END IF;
  INSERT INTO public.instruiri_prezenta (proiect_id, data, employee_id, tronson_cod) VALUES (p1, DATE '2026-12-15', 9202, 'T1');
  BEGIN INSERT INTO public.instruiri_prezenta (proiect_id, data, employee_id, tronson_cod) VALUES (p2, DATE '2026-12-15', 9203, 'T1'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- contoarele nu se scriu din client de catre un non-owner (refuz SAU 0 randuri), valoarea ramane
  BEGIN UPDATE public.executie_proiecte SET instruiri_nr_pv = 100 WHERE id = p1; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF (SELECT instruiri_nr_pv FROM public.executie_proiecte WHERE id = p1) = 100 THEN RAISE EXCEPTION 't_mp: contor scris de non-owner'; END IF;
  BEGIN PERFORM public.fn_instruiri_rezerva_numere((SELECT v FROM ir_fix WHERE k = 'z2')); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;   -- dosarul altui proiect e invizibil pentru MP
  RAISE NOTICE 't_mp ok';
END $t$;

-- ── t_restrans: contul restrans la P2 (viewer) nu vede nimic din P1 si nu scrie nimic ──
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000c', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p1 bigint := (SELECT v FROM ir_fix WHERE k = 'p1');
BEGIN
  IF (SELECT count(*) FROM public.instruiri_zi WHERE proiect_id = p1) + (SELECT count(*) FROM public.instruiri_prezenta WHERE proiect_id = p1) + (SELECT count(*) FROM public.instruiri_zi_doc WHERE proiect_id = p1)
     + (SELECT count(*) FROM public.instruiri_semnatura_invitatii) + (SELECT count(*) FROM public.instruiri_scanuri) <> 0 THEN RAISE EXCEPTION 't_restrans: vede randuri'; END IF;
  IF (SELECT count(*) FROM public.instruiri_zi WHERE proiect_id = (SELECT v FROM ir_fix WHERE k = 'p2')) <> 1 THEN RAISE EXCEPTION 't_restrans: nu-si vede proiectul'; END IF;
  BEGIN INSERT INTO public.instruiri_zi (proiect_id, data) VALUES (p1, DATE '2026-12-16'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.instruiri_zi (proiect_id, data) VALUES ((SELECT v FROM ir_fix WHERE k = 'p2'), DATE '2026-12-16'); RAISE EXCEPTION 'viewer nu scrie'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, creat_de, expira_la) VALUES (9202, repeat('b', 64), auth.uid(), now() + interval '1 day'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_rezerva_numere((SELECT v FROM ir_fix WHERE k = 'z1')); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_restrans ok';
END $t$;

-- ── t_anon: rolul anon nu are niciun drept pe tabelele noi si nu poate chema functia ──
RESET ROLE;
SET LOCAL ROLE anon;
DO $t$ BEGIN
  BEGIN PERFORM 1 FROM public.instruiri_zi; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM 1 FROM public.instruiri_semnatura_invitatii; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_rezerva_numere(1); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_anon ok';
END $t$;
RESET ROLE;
ROLLBACK;
