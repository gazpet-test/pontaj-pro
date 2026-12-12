-- DRY 20270223a_instruiri_zilnice_baza (varianta A: tabel de setari, scrieri doar prin RPC DEFINER): se ruleaza DUPA aplicarea migrarii, intr-o singura
-- tranzactie cu ROLLBACK la final (nimic ramane), pe clona PG17 (psql -v ON_ERROR_STOP=1 -f, ca superuser; identitatile se schimba cu SET LOCAL ROLE
-- authenticated + claims JWT). Fiecare bloc scrie NOTICE '<bloc> ok'; orice abatere = exceptie. Conturi SINTETICE (uuid f0000000-…): a = owner,
-- b = MP al proiectului P1 (editor DOAR pe P1), c = viewer DOAR pe P2.
BEGIN;
CREATE TEMP TABLE ir_fix (k text PRIMARY KEY, v bigint);
GRANT ALL ON ir_fix TO PUBLIC;
DO $fix$
DECLARE v bigint;
BEGIN
  INSERT INTO public.employees (id, name, department) VALUES (9201, 'IR MP', 'Executie'), (9202, 'IR OM 1', 'Executie'), (9203, 'IR OM 2', 'Executie'), (9204, 'IR OM 3', 'Executie');
  INSERT INTO auth.users (id) VALUES ('f0000000-0000-4000-8000-00000000000a'), ('f0000000-0000-4000-8000-00000000000b'), ('f0000000-0000-4000-8000-00000000000c') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id, is_owner, employee_id, role) VALUES
    ('f0000000-0000-4000-8000-00000000000a', true, NULL, 'teren'), ('f0000000-0000-4000-8000-00000000000b', false, 9201, 'teren'), ('f0000000-0000-4000-8000-00000000000c', false, NULL, 'teren')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role;
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('IR-P1', 'Instruiri P1', 9201) RETURNING id INTO v; INSERT INTO ir_fix VALUES ('p1', v);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('IR-P2', 'Instruiri P2') RETURNING id INTO v; INSERT INTO ir_fix VALUES ('p2', v);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('IR-P3', 'Instruiri P3 fara setari') RETURNING id INTO v; INSERT INTO ir_fix VALUES ('p3', v);
  -- accesul pe proiect: un cont FARA randuri in executie_acces_proiect = nerestrans (regula platformei); b = editor DOAR pe P1, c = viewer DOAR pe P2
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES
    ('f0000000-0000-4000-8000-00000000000b', (SELECT f.v FROM ir_fix f WHERE f.k = 'p1'), 'editor'), ('f0000000-0000-4000-8000-00000000000c', (SELECT f.v FROM ir_fix f WHERE f.k = 'p2'), 'viewer');
END $fix$;

-- ── t_owner: setari, contoare, proiect fara setari ──
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000a', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p1 bigint := (SELECT v FROM ir_fix WHERE k = 'p1'); p2 bigint := (SELECT v FROM ir_fix WHERE k = 'p2'); p3 bigint := (SELECT v FROM ir_fix WHERE k = 'p3'); z bigint;
BEGIN
  IF current_user <> 'authenticated' OR auth.uid() IS DISTINCT FROM 'f0000000-0000-4000-8000-00000000000a'::uuid THEN RAISE EXCEPTION 't_owner: identitate'; END IF;
  -- fara setari / functie oprita: nu se deschide dosar
  BEGIN PERFORM public.fn_instruiri_zi_deschide(p3, DATE '2026-12-14'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO public.instruiri_proiect_setari (proiect_id, instruiri_active, cod_transgaz) VALUES (p3, false, '29-30-TGN-HSE-DOC-00001');
  BEGIN PERFORM public.fn_instruiri_zi_deschide(p3, DATE '2026-12-14'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO public.instruiri_proiect_setari (proiect_id, instruiri_active) VALUES (p2, true);
  -- contoarele nu se scriu direct, nici de owner (drept pe coloane); doar prin RPC
  BEGIN UPDATE public.instruiri_proiect_setari SET nr_pv = 77 WHERE proiect_id = p2; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.instruiri_proiect_setari (proiect_id, nr_permis) VALUES (p1, 5); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.fn_instruiri_seteaza_contor(p2, 'pv_instruire', 50);
  IF (SELECT nr_pv FROM public.instruiri_proiect_setari WHERE proiect_id = p2) <> 50 THEN RAISE EXCEPTION 't_owner: contor'; END IF;
  BEGIN PERFORM public.fn_instruiri_seteaza_contor(p2, 'pv_instruire', 0); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_seteaza_contor(-5, 'pv_instruire', 3); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM public.fn_instruiri_seteaza_contor(p2, 'pv_instruire', 50);   -- reluat inainte de emitere: permis
  BEGIN PERFORM public.fn_instruiri_seteaza_contor(p2, 'utilaje', 5); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- constrangeri de format
  BEGIN UPDATE public.instruiri_proiect_setari SET cod_transgaz = '   ' WHERE proiect_id = p2; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  -- dosar pe P2 (alt proiect), cu un om pe 14.12 — pentru proba „omul e deja pe alt proiect”
  z := public.fn_instruiri_zi_deschide(p2, DATE '2026-12-14');
  INSERT INTO ir_fix VALUES ('z2', z);
  IF public.fn_instruiri_prezenta_seteaza(z, '[{"employee_id":9202,"tronson_cod":"T12","echipa":"A"}]'::jsonb, true) <> 1 THEN RAISE EXCEPTION 't_owner: prezenta P2'; END IF;
  RAISE NOTICE 't_owner ok';
END $t$;

-- ── t_mp: fluxul complet al MP-ului pe P1 ──
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000b', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p1 bigint := (SELECT v FROM ir_fix WHERE k = 'p1'); p2 bigint := (SELECT v FROM ir_fix WHERE k = 'p2'); z2 bigint := (SELECT v FROM ir_fix WHERE k = 'z2'); z bigint; rez jsonb; n int;
BEGIN
  IF auth.uid() IS DISTINCT FROM 'f0000000-0000-4000-8000-00000000000b'::uuid THEN RAISE EXCEPTION 't_mp: identitate'; END IF;
  -- setari: MP-ul scrie configurarea pe proiectul lui, nu pe al altuia, si nu contoarele
  INSERT INTO public.instruiri_proiect_setari (proiect_id, instruiri_active, cod_transgaz, isu_text) VALUES (p1, true, '29-30-TGN-HSE-DOC-00001', 'ISU DR.TR.SEVERIN');
  UPDATE public.instruiri_proiect_setari SET isu_text = 'ISU X' WHERE proiect_id = p1;
  BEGIN UPDATE public.instruiri_proiect_setari SET nr_permis = 100 WHERE proiect_id = p1; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.instruiri_proiect_setari (proiect_id, instruiri_active) VALUES (p2 + 1000, true); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege OR foreign_key_violation THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_seteaza_contor(p1, 'permis_foc', 9); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- dosarul zilei (idempotent); pe alt proiect = refuz
  z := public.fn_instruiri_zi_deschide(p1, DATE '2026-12-14');
  IF z IS NULL OR public.fn_instruiri_zi_deschide(p1, DATE '2026-12-14') <> z THEN RAISE EXCEPTION 't_mp: dosar'; END IF;
  INSERT INTO ir_fix VALUES ('z1', z);
  BEGIN PERFORM public.fn_instruiri_zi_deschide(p2, DATE '2026-12-15'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_prezenta_seteaza(z2, '[]'::jsonb); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;   -- dosarul altui proiect
  -- scriere directa: refuzata pe toate tabelele de lucru
  BEGIN INSERT INTO public.instruiri_zi (proiect_id, data) VALUES (p1, DATE '2026-12-20'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN UPDATE public.instruiri_zi SET status = 'confirmat' WHERE id = z; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN DELETE FROM public.instruiri_zi WHERE id = z; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.instruiri_zi_doc (zi_id, proiect_id, tip) VALUES (z, p1, 'utilaje'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.instruiri_prezenta (proiect_id, data, employee_id) VALUES (p1, DATE '2026-12-14', 9202); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- prezenta: un om, un singur proiect pe zi (9202 e deja pe P2 la 14.12)
  BEGIN PERFORM public.fn_instruiri_prezenta_seteaza(z, '[{"employee_id":9202,"tronson_cod":"T1","echipa":"A"}]'::jsonb); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_prezenta_seteaza(z, '[{"employee_id":9203,"echipa":"ab"}]'::jsonb); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_prezenta_seteaza(z, '{"employee_id":9203}'::jsonb); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  IF public.fn_instruiri_prezenta_seteaza(z, '[{"employee_id":9203,"tronson_cod":"T1","echipa":"A"},{"employee_id":9204,"tronson_cod":"T1","echipa":"A"}]'::jsonb) <> 2 THEN RAISE EXCEPTION 't_mp: prezenta'; END IF;
  -- documente: setul dorit (idempotent), scoaterea unui document fara numar
  IF public.fn_instruiri_doc_seteaza(z, '[{"tip":"permis_foc","tronson_cod":"T1"},{"tip":"pv_instruire","tronson_cod":"T1","echipa":"A"},{"tip":"utilaje"}]'::jsonb) <> 3 THEN RAISE EXCEPTION 't_mp: doc 1'; END IF;
  PERFORM public.fn_instruiri_doc_seteaza(z, '[{"tip":"permis_foc","tronson_cod":"T1"},{"tip":"pv_instruire","tronson_cod":"T1","echipa":"A"},{"tip":"utilaje"}]'::jsonb);
  PERFORM public.fn_instruiri_doc_seteaza(z, '[{"tip":"pv_instruire","tronson_cod":"T1","echipa":"A"},{"tip":"utilaje"}]'::jsonb);
  SELECT count(*) INTO n FROM public.instruiri_zi_doc WHERE zi_id = z; IF n <> 2 THEN RAISE EXCEPTION 't_mp: doc 2 (%)', n; END IF;
  PERFORM public.fn_instruiri_doc_seteaza(z, '[{"tip":"permis_foc","tronson_cod":"T1"},{"tip":"pv_instruire","tronson_cod":"T1","echipa":"A"},{"tip":"utilaje"}]'::jsonb);
  -- confirmarea cere numere si prezenta confirmata
  BEGIN PERFORM public.fn_instruiri_confirma_zi(z, 'instruiri/p1/2026-12-14.pdf'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  rez := public.fn_instruiri_rezerva_numere(z);
  IF jsonb_array_length(rez) <> 3 OR (SELECT numar_text FROM public.instruiri_zi_doc WHERE zi_id = z AND tip = 'pv_instruire') <> '1A'
     OR (SELECT numar_text FROM public.instruiri_zi_doc WHERE zi_id = z AND tip = 'permis_foc') <> '1'
     OR (SELECT numar FROM public.instruiri_zi_doc WHERE zi_id = z AND tip = 'utilaje') IS NOT NULL THEN RAISE EXCEPTION 't_mp: rezervare %', rez; END IF;
  IF (SELECT nr_permis FROM public.instruiri_proiect_setari WHERE proiect_id = p1) <> 2 OR (SELECT nr_pv FROM public.instruiri_proiect_setari WHERE proiect_id = p1) <> 2 THEN RAISE EXCEPTION 't_mp: contoare'; END IF;
  PERFORM public.fn_instruiri_rezerva_numere(z);   -- a doua oara: acelasi rezultat, contoarele neschimbate (fara goluri)
  IF (SELECT nr_permis FROM public.instruiri_proiect_setari WHERE proiect_id = p1) <> 2 OR (SELECT nr_pv FROM public.instruiri_proiect_setari WHERE proiect_id = p1) <> 2 THEN RAISE EXCEPTION 't_mp: idempotenta'; END IF;
  -- un document numerotat nu se scoate; un document nou primeste urmatorul numar
  BEGIN PERFORM public.fn_instruiri_doc_seteaza(z, '[{"tip":"pv_instruire","tronson_cod":"T1","echipa":"A"},{"tip":"utilaje"}]'::jsonb); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM public.fn_instruiri_doc_seteaza(z, '[{"tip":"permis_foc","tronson_cod":"T1"},{"tip":"pv_instruire","tronson_cod":"T1","echipa":"A"},{"tip":"pv_instruire","tronson_cod":"T2","echipa":"B"},{"tip":"utilaje"}]'::jsonb);
  PERFORM public.fn_instruiri_rezerva_numere(z);
  IF (SELECT numar_text FROM public.instruiri_zi_doc WHERE zi_id = z AND tronson_cod = 'T2') <> '2B' THEN RAISE EXCEPTION 't_mp: numar nou'; END IF;
  -- prezenta neconfirmata blocheaza confirmarea; apoi confirmare in masa si confirmarea dosarului
  BEGIN PERFORM public.fn_instruiri_confirma_zi(z, 'instruiri/p1/2026-12-14.pdf'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM public.fn_instruiri_prezenta_seteaza(z, '[{"employee_id":9203,"tronson_cod":"T1","echipa":"A"},{"employee_id":9204,"tronson_cod":"T1","echipa":"A","prezent":false}]'::jsonb, true);
  IF (SELECT count(*) FROM public.instruiri_prezenta WHERE data = DATE '2026-12-14' AND proiect_id = p1 AND confirmat_de = auth.uid() AND confirmat_la > now() - interval '1 minute') <> 2 THEN RAISE EXCEPTION 't_mp: confirmare prezenta'; END IF;
  BEGIN PERFORM public.fn_instruiri_confirma_zi(z, '   '); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM public.fn_instruiri_confirma_zi(z, 'instruiri/p1/2026-12-14.pdf');
  IF (SELECT status || confirmat_de::text FROM public.instruiri_zi WHERE id = z) <> 'confirmat' || 'f0000000-0000-4000-8000-00000000000b' THEN RAISE EXCEPTION 't_mp: confirmat'; END IF;
  -- dupa confirmare: totul ingheata; scanul semnat se poate adauga; anulare o singura data
  BEGIN PERFORM public.fn_instruiri_prezenta_seteaza(z, '[{"employee_id":9203,"tronson_cod":"T9"}]'::jsonb); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_doc_seteaza(z, '[]'::jsonb); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_rezerva_numere(z); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_confirma_zi(z, 'x.pdf'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO public.instruiri_scanuri (zi_id, proiect_id, fisier_path, fisier_nume, uploadat_de) VALUES (z, p1, 'instruiri/p1/scan.pdf', 'scan.pdf', auth.uid());
  BEGIN INSERT INTO public.instruiri_scanuri (zi_id, proiect_id, fisier_path, fisier_nume, uploadat_de) VALUES (z, p2, 'x', 'x', auth.uid()); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN foreign_key_violation OR insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.instruiri_scanuri (zi_id, proiect_id, fisier_path, fisier_nume, uploadat_de) VALUES (z, p1, 'x', 'x', 'f0000000-0000-4000-8000-00000000000a'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.instruiri_scanuri (zi_id, proiect_id, fisier_path, fisier_nume, uploadat_de, uploadat_la) VALUES (z, p1, 'y', 'y', auth.uid(), now() - interval '40 days'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM public.fn_instruiri_anuleaza_zi(z);
  BEGIN PERFORM public.fn_instruiri_anuleaza_zi(z); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  -- invitatii: MP-ul (manager_santier? rol „teren”) nu e in lista celor care trimit linkul
  BEGIN INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, creat_de, expira_la) VALUES (9202, repeat('b', 64), auth.uid(), now() + interval '1 day'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_mp ok';
END $t$;

-- ── t_owner2: invitatii (hash 64 hex) si numerotarea continua pe un dosar nou ──
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000a', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p1 bigint := (SELECT v FROM ir_fix WHERE k = 'p1'); z bigint;
BEGIN
  INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, creat_de, expira_la) VALUES (9202, repeat('a', 64), auth.uid(), now() + interval '2 days');
  BEGIN INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, creat_de, expira_la) VALUES (9202, 'tokenul-in-clar', auth.uid(), now() + interval '2 days'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.instruiri_semnatura_invitatii SET folosit_la = now(); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, creat_de, expira_la, creat_la) VALUES (9202, repeat('c', 64), auth.uid(), now() + interval '1 day', now() - interval '30 days'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, creat_de, expira_la, folosit_la) VALUES (9202, repeat('d', 64), auth.uid(), now() + interval '1 day', now()); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, creat_de, expira_la) VALUES (9202, repeat('e', 64), auth.uid(), now() + interval '60 days'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  -- ziua urmatoare: numerele continua (permis 2, PV 3), nu se reiau
  z := public.fn_instruiri_zi_deschide(p1, DATE '2026-12-15');
  PERFORM public.fn_instruiri_doc_seteaza(z, '[{"tip":"permis_foc","tronson_cod":"T1"},{"tip":"pv_instruire","tronson_cod":"T1","echipa":"A"}]'::jsonb);
  PERFORM public.fn_instruiri_rezerva_numere(z);
  IF (SELECT numar_text FROM public.instruiri_zi_doc WHERE zi_id = z AND tip = 'permis_foc') <> '2' OR (SELECT numar_text FROM public.instruiri_zi_doc WHERE zi_id = z AND tip = 'pv_instruire') <> '3A' THEN RAISE EXCEPTION 't_owner2: continuitate numere'; END IF;
  -- dupa emiterea numerelor contorul nu se mai poate schimba (nici crescut, nici dat inapoi); alt tip de document (neemis) inca da
  BEGIN PERFORM public.fn_instruiri_seteaza_contor(p1, 'permis_foc', 10); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_seteaza_contor(p1, 'permis_foc', 1); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_seteaza_contor(p1, 'pv_instruire', 1); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  -- argumente NULL: respinse, iar contoarele raman neschimbate (Jakarinos r7)
  BEGIN PERFORM public.fn_instruiri_seteaza_contor(p1, NULL, 1); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_seteaza_contor(p1, 'pv_instruire', NULL); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_seteaza_contor(NULL, 'pv_instruire', 5); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  IF (SELECT nr_permis FROM public.instruiri_proiect_setari WHERE proiect_id = p1) <> 3 OR (SELECT nr_pv FROM public.instruiri_proiect_setari WHERE proiect_id = p1) <> 4 THEN RAISE EXCEPTION 't_owner2: contoare schimbate de argumente NULL'; END IF;
  RAISE NOTICE 't_owner2 ok';
END $t$;

-- ── t_restrans: contul restrans la P2 (viewer) ──
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000c', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p1 bigint := (SELECT v FROM ir_fix WHERE k = 'p1'); p2 bigint := (SELECT v FROM ir_fix WHERE k = 'p2'); z1 bigint := (SELECT v FROM ir_fix WHERE k = 'z1'); z2 bigint := (SELECT v FROM ir_fix WHERE k = 'z2');
BEGIN
  IF (SELECT count(*) FROM public.instruiri_zi WHERE proiect_id = p1) + (SELECT count(*) FROM public.instruiri_prezenta WHERE proiect_id = p1) + (SELECT count(*) FROM public.instruiri_zi_doc WHERE proiect_id = p1)
     + (SELECT count(*) FROM public.instruiri_proiect_setari WHERE proiect_id = p1) + (SELECT count(*) FROM public.instruiri_semnatura_invitatii) + (SELECT count(*) FROM public.instruiri_scanuri WHERE proiect_id = p1) <> 0 THEN RAISE EXCEPTION 't_restrans: vede randuri'; END IF;
  IF (SELECT count(*) FROM public.instruiri_zi WHERE proiect_id = p2) <> 1 THEN RAISE EXCEPTION 't_restrans: nu-si vede proiectul'; END IF;
  BEGIN PERFORM public.fn_instruiri_rezerva_numere(z1); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_zi_deschide(p2, DATE '2026-12-16'); RAISE EXCEPTION 'viewer nu scrie'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_prezenta_seteaza(z2, '[]'::jsonb); RAISE EXCEPTION 'viewer nu scrie'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_doc_seteaza(z2, '[]'::jsonb); RAISE EXCEPTION 'viewer nu scrie'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_confirma_zi(z2, 'x.pdf'); RAISE EXCEPTION 'viewer nu scrie'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_anuleaza_zi(z2); RAISE EXCEPTION 'viewer nu scrie'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN UPDATE public.instruiri_proiect_setari SET cod_transgaz = 'X' WHERE proiect_id = p2; IF FOUND THEN RAISE EXCEPTION 'viewer nu scrie'; END IF; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_restrans ok';
END $t$;

-- ── t_identitate_lipsa: rol authenticated FARA subiect JWT ──
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
  IF auth.uid() IS NOT NULL THEN RAISE EXCEPTION 't_identitate_lipsa: identitate'; END IF;
  BEGIN PERFORM public.fn_instruiri_zi_deschide((SELECT v FROM ir_fix WHERE k = 'p1'), DATE '2026-12-21'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_rezerva_numere((SELECT v FROM ir_fix WHERE k = 'z1')); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_seteaza_contor((SELECT v FROM ir_fix WHERE k = 'p1'), 'permis_foc', 5); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_identitate_lipsa ok';
END $t$;

-- ── t_anon: rolul anon nu are niciun drept pe tabelele noi si nu poate chema functiile ──
RESET ROLE;
SET LOCAL ROLE anon;
DO $t$ BEGIN
  BEGIN PERFORM 1 FROM public.instruiri_zi; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM 1 FROM public.instruiri_semnatura_invitatii; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM 1 FROM public.instruiri_proiect_setari; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_rezerva_numere(1); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_anon ok';
END $t$;
RESET ROLE;
ROLLBACK;
