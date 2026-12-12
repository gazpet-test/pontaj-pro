-- DRY 20270225a_instruiri_extern_amprenta: se ruleaza DUPA aplicarea migrarii (peste 20270224a), intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -v ON_ERROR_STOP=1 -f, ca superuser; identitati: SET LOCAL ROLE authenticated + claims JWT). Conturi SINTETICE: a = owner, b = MP al P1 (editor DOAR pe P1).
BEGIN;
CREATE TEMP TABLE ir_fix (k text PRIMARY KEY, v text);
GRANT ALL ON ir_fix TO PUBLIC;
DO $fix$
DECLARE v bigint;
BEGIN
  INSERT INTO public.employees (id, name, department, active) VALUES (9301, 'EX MP', 'Executie', true), (9302, 'EX OM 1', 'Executie', true), (9303, 'EX OM 2', 'Executie', true), (9304, 'EX SUPR', 'Executie', true);
  INSERT INTO auth.users (id) VALUES ('f0000000-0000-4000-8000-0000000000e1'), ('f0000000-0000-4000-8000-0000000000e2') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id, is_owner, employee_id, role) VALUES ('f0000000-0000-4000-8000-0000000000e1', true, NULL, 'teren'), ('f0000000-0000-4000-8000-0000000000e2', false, 9301, 'teren')
    ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role;
  INSERT INTO public.hr_personal_extern (id, nume, functie, firma) VALUES (990001, 'EXTERN SSM UNU', 'responsabil SSM - serviciu extern', 'FIRMA SSM TEST'), (990002, 'EXTERN SSM DOI', 'responsabil SSM - serviciu extern', 'FIRMA SSM TEST');
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('EX-P1', 'Extern P1', 9301) RETURNING id INTO v; INSERT INTO ir_fix VALUES ('p1', v::text);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('EX-P2', 'Extern P2') RETURNING id INTO v; INSERT INTO ir_fix VALUES ('p2', v::text);
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('f0000000-0000-4000-8000-0000000000e2', (SELECT f.v::bigint FROM ir_fix f WHERE f.k = 'p1'), 'editor');
  INSERT INTO public.instruiri_proiect_setari (proiect_id, instruiri_active) VALUES ((SELECT f.v::bigint FROM ir_fix f WHERE f.k = 'p1'), true), ((SELECT f.v::bigint FROM ir_fix f WHERE f.k = 'p2'), true);
END $fix$;

-- ── amprenta: formula SQL = formula clientului (valoare fixa verificata si in vitest) ──
DO $t$
BEGIN
  IF encode(sha256(convert_to('9302:2:T1:1:A' || E'\n' || '9303:2:T2:0:', 'UTF8')), 'hex') <> '8f67dd249ac648c9646d8f489a0a7f1989285326e4dddbaf9d45d9a029bcc65f' THEN
    RAISE EXCEPTION 'amprenta: valoarea fixa difera';
  END IF;
  RAISE NOTICE 'amprenta formula ok';
END $t$;

DO $t$
DECLARE un text; doua text; f text := $f$encode(sha256(convert_to(coalesce(string_agg(v.employee_id::text || ':' || octet_length(coalesce(v.tronson_cod, ''))::text || ':' || coalesce(v.tronson_cod, '') || ':' || octet_length(coalesce(v.echipa, ''))::text || ':' || coalesce(v.echipa, ''), E'\n' ORDER BY v.employee_id), ''), 'UTF8')), 'hex')$f$;
BEGIN
  -- fara coliziuni: un rand cu separatori in tronson <> doua randuri
  EXECUTE 'SELECT ' || f || E' FROM (VALUES (1, ''T|A' || chr(10) || '2|T'', ''A'')) v(employee_id, tronson_cod, echipa)' INTO un;
  EXECUTE 'SELECT ' || f || E' FROM (VALUES (1, ''T'', ''A''), (2, ''T'', ''A'')) v(employee_id, tronson_cod, echipa)' INTO doua;
  IF un = doua THEN RAISE EXCEPTION 'amprenta: coliziune intre un rand cu separatori si doua randuri'; END IF;
  RAISE NOTICE 'amprenta fara coliziuni ok';
END $t$;

-- ── t_owner: persoana externa pe setari ──
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000e1', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-0000000000e1","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p1'); p2 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p2');
BEGIN
  UPDATE public.instruiri_proiect_setari SET supraveghetor_extern_id = 990001, ajutor_permis_extern_id = 990002 WHERE proiect_id = p1;
  UPDATE public.instruiri_proiect_setari SET supraveghetor_extern_id = 990001, ajutor_permis_extern_id = 990002 WHERE proiect_id = p2;   -- ACEEASI persoane pe alt proiect: permis
  IF (SELECT count(*) FROM public.instruiri_proiect_setari WHERE supraveghetor_extern_id = 990001) <> 2 THEN RAISE EXCEPTION 't_owner: aceeasi persoana pe 2 proiecte'; END IF;
  BEGIN UPDATE public.instruiri_proiect_setari SET supraveghetor_employee_id = 9304 WHERE proiect_id = p1; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;     -- angajat SI extern la supraveghetor
  BEGIN UPDATE public.instruiri_proiect_setari SET ajutor_permis_employee_id = 9304 WHERE proiect_id = p1; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;       -- angajat SI extern la ajutor
  UPDATE public.instruiri_proiect_setari SET supraveghetor_extern_id = NULL, supraveghetor_employee_id = 9304 WHERE proiect_id = p1;   -- schimbare extern -> angajat, intr-o instructiune
  BEGIN UPDATE public.instruiri_proiect_setari SET ajutor_permis_extern_id = 123456789 WHERE proiect_id = p1; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  BEGIN UPDATE public.instruiri_proiect_setari SET nr_pv = 5 WHERE proiect_id = p1; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;   -- contoarele raman fara drept pe coloana
  RAISE NOTICE 't_owner ok';
END $t$;
RESET ROLE;
DO $t$
BEGIN
  BEGIN DELETE FROM public.hr_personal_extern WHERE id = 990002; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;   -- RESTRICT: persoana folosita nu se sterge
  RAISE NOTICE 'restrict ok';
END $t$;

-- ── t_mp: MP-ul (editor doar pe P1): confirmarea cu amprenta ──
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000e2', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-0000000000e2","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p1'); z bigint; h text; h2 text; r jsonb;
BEGIN
  z := public.fn_instruiri_zi_deschide(p1, current_date); INSERT INTO ir_fix VALUES ('z', z::text);
  PERFORM public.fn_instruiri_prezenta_seteaza(z, '[{"employee_id":9302,"tronson_cod":"T1","echipa":"A"},{"employee_id":9303,"tronson_cod":"T2"}]'::jsonb, true);
  PERFORM public.fn_instruiri_doc_seteaza(z, '[{"tip":"permis_foc","tronson_cod":"T1"},{"tip":"pv_instruire","tronson_cod":"T1","echipa":"A"},{"tip":"pv_instruire","tronson_cod":"T2"},{"tip":"utilaje"}]'::jsonb);
  PERFORM public.fn_instruiri_rezerva_numere(z);
  h := encode(sha256(convert_to('9302:2:T1:1:A' || E'\n' || '9303:2:T2:0:', 'UTF8')), 'hex');
  BEGIN PERFORM public.fn_instruiri_confirma_zi(z, 'x/y.pdf', NULL); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;               -- amprenta obligatorie
  BEGIN PERFORM public.fn_instruiri_confirma_zi(z, 'x/y.pdf', 'nu-e-hex'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_confirma_zi(z, 'x/y.pdf', repeat('0', 64)); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;             -- amprenta gresita
  IF (SELECT status FROM public.instruiri_zi WHERE id = z) <> 'ciorna' THEN RAISE EXCEPTION 'refuzul a lasat dosarul schimbat'; END IF;
  -- prezenta schimbata dupa calcularea amprentei -> refuz
  PERFORM public.fn_instruiri_prezenta_seteaza(z, '[{"employee_id":9302,"tronson_cod":"T1","echipa":"A"},{"employee_id":9303,"tronson_cod":"T2","echipa":"B"}]'::jsonb, true);
  BEGIN PERFORM public.fn_instruiri_confirma_zi(z, 'x/y.pdf', h); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  -- o persoana in plus / una absenta
  PERFORM public.fn_instruiri_prezenta_seteaza(z, '[{"employee_id":9302,"tronson_cod":"T1","echipa":"A"},{"employee_id":9303,"tronson_cod":"T2","prezent":false}]'::jsonb, true);
  BEGIN PERFORM public.fn_instruiri_confirma_zi(z, 'x/y.pdf', h); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  -- revenit la starea din amprenta -> trece
  PERFORM public.fn_instruiri_prezenta_seteaza(z, '[{"employee_id":9302,"tronson_cod":"T1","echipa":"A"},{"employee_id":9303,"tronson_cod":"T2"}]'::jsonb, true);
  PERFORM public.fn_instruiri_confirma_zi(z, 'x/y.pdf', h);
  IF (SELECT status FROM public.instruiri_zi WHERE id = z) <> 'confirmat' THEN RAISE EXCEPTION 'confirmarea cu amprenta corecta nu a trecut'; END IF;
  -- varianta veche (2 argumente) nu mai exista
  BEGIN EXECUTE format('SELECT public.fn_instruiri_confirma_zi(%s, %L)', z, 'x/y.pdf'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN undefined_function THEN NULL; END;
  RAISE NOTICE 't_mp ok';
END $t$;

-- ── t_fara_drept: un cont fara drept pe proiect nu poate confirma (nici cu amprenta buna) ──
RESET ROLE;
INSERT INTO auth.users (id) VALUES ('f0000000-0000-4000-8000-0000000000e3') ON CONFLICT (id) DO NOTHING;
INSERT INTO public.profiles (id, is_owner, role) VALUES ('f0000000-0000-4000-8000-0000000000e3', false, 'teren') ON CONFLICT (id) DO NOTHING;
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('f0000000-0000-4000-8000-0000000000e3', (SELECT v::bigint FROM ir_fix WHERE k = 'p2'), 'viewer');
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-0000000000e3', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-0000000000e3","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE z bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'z');
BEGIN
  BEGIN PERFORM public.fn_instruiri_confirma_zi(z, 'x/y.pdf', repeat('a', 64)); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_fara_drept ok';
END $t$;
RESET ROLE;
DO $t$ BEGIN IF has_function_privilege('anon', 'public.fn_instruiri_confirma_zi(bigint,text,text)', 'EXECUTE') THEN RAISE EXCEPTION 'anon poate executa'; END IF; RAISE NOTICE 'dryrun 20270225a ok'; END $t$;
ROLLBACK;
