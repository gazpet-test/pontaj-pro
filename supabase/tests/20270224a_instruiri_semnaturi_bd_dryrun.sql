-- DRY 20270224a_instruiri_semnaturi_bd: se ruleaza DUPA aplicarea migrarii (peste 20270223a), intr-o singura tranzactie cu ROLLBACK la final, pe clona PG17
-- (psql -v ON_ERROR_STOP=1 -f, ca superuser; identitatile: SET LOCAL ROLE authenticated + claims JWT). Conturi SINTETICE: a = owner, b = MP al P1 (editor DOAR pe P1),
-- c = viewer DOAR pe P2. Angajati: 9201 (MP), 9202 (prezent pe P1 azi), 9203 (neprezent nicaieri), 9204 (inactiv).
BEGIN;
CREATE TEMP TABLE ir_fix (k text PRIMARY KEY, v text);
GRANT ALL ON ir_fix TO PUBLIC;
DO $fix$
DECLARE v bigint;
BEGIN
  INSERT INTO public.employees (id, name, department, active) VALUES (9201, 'IS MP', 'Executie', true), (9202, 'IS OM 1', 'Executie', true), (9203, 'IS OM 2', 'Executie', true), (9204, 'IS INACTIV', 'Executie', false);
  INSERT INTO auth.users (id) VALUES ('f0000000-0000-4000-8000-00000000000a'), ('f0000000-0000-4000-8000-00000000000b'), ('f0000000-0000-4000-8000-00000000000c') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id, is_owner, employee_id, role) VALUES
    ('f0000000-0000-4000-8000-00000000000a', true, NULL, 'teren'), ('f0000000-0000-4000-8000-00000000000b', false, 9201, 'teren'), ('f0000000-0000-4000-8000-00000000000c', false, NULL, 'teren')
  ON CONFLICT (id) DO UPDATE SET is_owner = EXCLUDED.is_owner, employee_id = EXCLUDED.employee_id, role = EXCLUDED.role;
  INSERT INTO public.executie_proiecte (cod_intern, nume, mp_employee_id) VALUES ('IS-P1', 'Semnaturi P1', 9201) RETURNING id INTO v; INSERT INTO ir_fix VALUES ('p1', v::text);
  INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('IS-P2', 'Semnaturi P2') RETURNING id INTO v; INSERT INTO ir_fix VALUES ('p2', v::text);
  INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES
    ('f0000000-0000-4000-8000-00000000000b', (SELECT f.v::bigint FROM ir_fix f WHERE f.k = 'p1'), 'editor'), ('f0000000-0000-4000-8000-00000000000c', (SELECT f.v::bigint FROM ir_fix f WHERE f.k = 'p2'), 'viewer');
  INSERT INTO public.instruiri_proiect_setari (proiect_id, instruiri_active) VALUES ((SELECT f.v::bigint FROM ir_fix f WHERE f.k = 'p1'), true), ((SELECT f.v::bigint FROM ir_fix f WHERE f.k = 'p2'), true);
END $fix$;

-- ── t_owner: dosar cu 9202 prezent azi pe P1; invitatii; coloana „ajutat de” ──
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000a', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p1'); p2 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p2'); z bigint; r jsonb; n int;
BEGIN
  z := public.fn_instruiri_zi_deschide(p1, current_date); INSERT INTO ir_fix VALUES ('z1', z::text);
  PERFORM public.fn_instruiri_prezenta_seteaza(z, '[{"employee_id":9202,"tronson_cod":"T1"}]'::jsonb, true);
  r := public.fn_instruiri_invitatie_creeaza(9202, 'telefon');
  IF r ->> 'token' !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 't_owner: token'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.instruiri_semnatura_invitatii WHERE employee_id = 9202 AND token_hash = encode(sha256(convert_to(r ->> 'token', 'UTF8')), 'hex') AND folosit_la IS NULL AND canal = 'telefon') THEN RAISE EXCEPTION 't_owner: hash'; END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_semnatura_invitatii WHERE token_hash = r ->> 'token') THEN RAISE EXCEPTION 't_owner: tokenul in clar in BD'; END IF;
  IF (SELECT expira_la FROM public.instruiri_semnatura_invitatii WHERE employee_id = 9202) NOT BETWEEN now() + interval '47 hours' AND now() + interval '49 hours' THEN RAISE EXCEPTION 't_owner: expirare'; END IF;
  INSERT INTO ir_fix VALUES ('token1', r ->> 'token');
  BEGIN PERFORM public.fn_instruiri_invitatie_creeaza(9202, 'altceva'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_invitatie_creeaza(9202, NULL); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_invitatie_creeaza(NULL, 'telefon'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_invitatie_creeaza(9999, 'telefon'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_invitatie_creeaza(9204, 'telefon'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;   -- inactiv
  FOR n IN 2..5 LOOP PERFORM public.fn_instruiri_invitatie_creeaza(9202, 'tableta'); END LOOP;
  BEGIN PERFORM public.fn_instruiri_invitatie_creeaza(9202, 'telefon'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;   -- a 6-a activa
  -- „ajutat de”
  UPDATE public.instruiri_proiect_setari SET ajutor_permis_employee_id = 9203 WHERE proiect_id = p1;
  BEGIN UPDATE public.instruiri_proiect_setari SET ajutor_permis_employee_id = -5 WHERE proiect_id = p1; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  RAISE NOTICE 't_owner ok';
END $t$;

-- ── t_mp: dreptul MP-ului = doar angajati prezenti pe proiectul lui (30 de zile) ──
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000b', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE p1 bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'p1'); z bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'z1'); r jsonb; s record; n int;
BEGIN
  BEGIN PERFORM public.fn_instruiri_invitatie_creeaza(9203, 'telefon'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;   -- neprezent nicaieri
  UPDATE public.instruiri_proiect_setari SET ajutor_permis_employee_id = 9202 WHERE proiect_id = p1;                                                         -- MP-ul scrie „ajutat de”
  BEGIN UPDATE public.instruiri_proiect_setari SET nr_pv = 77 WHERE proiect_id = p1; RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- status: 9202 prezent, fara semnatura
  SELECT * INTO s FROM public.fn_instruiri_semnatura_status(z) WHERE employee_id = 9202;
  IF NOT FOUND OR s.are_activa OR s.in_asteptare THEN RAISE EXCEPTION 't_mp: status initial'; END IF;
  BEGIN PERFORM public.fn_instruiri_semnatura_status((SELECT f.v::bigint FROM ir_fix f WHERE f.k = 'z2')); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege OR no_data_found THEN NULL; END;
  RAISE NOTICE 't_mp ok';
END $t$;

-- ── t_srv: ce face functia publică (service_role = aici rolul postgres, EXECUTE explicit) ──
RESET ROLE;
DO $t$
DECLARE tok text := (SELECT v FROM ir_fix WHERE k = 'token1'); h text; id1 bigint; id2 bigint; n int; i int;
BEGIN
  h := encode(sha256(convert_to(tok, 'UTF8')), 'hex');
  -- consum o singură dată, atomic
  IF public.fn_instruiri_invitatie_consuma(h) IS DISTINCT FROM 9202 THEN RAISE EXCEPTION 't_srv: consum'; END IF;
  IF public.fn_instruiri_invitatie_consuma(h) IS NOT NULL THEN RAISE EXCEPTION 't_srv: a doua folosire'; END IF;
  IF public.fn_instruiri_invitatie_consuma('xyz') IS NOT NULL OR public.fn_instruiri_invitatie_consuma(NULL) IS NOT NULL OR public.fn_instruiri_invitatie_consuma(repeat('0', 64)) IS NOT NULL THEN RAISE EXCEPTION 't_srv: token necunoscut'; END IF;
  -- eliberare: doar imediat dupa consum
  IF NOT public.fn_instruiri_invitatie_elibereaza(h) THEN RAISE EXCEPTION 't_srv: eliberare'; END IF;
  IF public.fn_instruiri_invitatie_consuma(h) IS DISTINCT FROM 9202 THEN RAISE EXCEPTION 't_srv: reconsum'; END IF;
  UPDATE public.instruiri_semnatura_invitatii SET folosit_la = now() - interval '5 minutes' WHERE token_hash = h;
  IF public.fn_instruiri_invitatie_elibereaza(h) THEN RAISE EXCEPTION 't_srv: eliberare tarzie'; END IF;
  -- expirat
  UPDATE public.instruiri_semnatura_invitatii SET creat_la = now() - interval '3 days', expira_la = now() - interval '1 day' WHERE id = (SELECT min(id) FROM public.instruiri_semnatura_invitatii WHERE folosit_la IS NULL);
  IF public.fn_instruiri_invitatie_consuma((SELECT token_hash FROM public.instruiri_semnatura_invitatii WHERE expira_la < now())) IS NOT NULL THEN RAISE EXCEPTION 't_srv: expirat'; END IF;
  -- inregistrare: cale validata strict, dimensiuni, inlocuirea celor in asteptare
  id1 := public.fn_instruiri_semnatura_inregistreaza(9202, '9202/2026-12-14_abcdef12.png', 5000, 600, 200);
  IF NOT EXISTS (SELECT 1 FROM public.hr_semnaturi_electronice WHERE id = id1 AND NOT activ AND observatii LIKE 'instruiri-link: în așteptare%' AND fisier_nume = '2026-12-14_abcdef12.png' AND uploadat_de IS NULL) THEN RAISE EXCEPTION 't_srv: rand in asteptare'; END IF;
  FOR i IN 1..8 LOOP
    BEGIN PERFORM public.fn_instruiri_semnatura_inregistreaza(9202, (ARRAY['9203/2026-12-14_abcdef12.png', '9202/../x/2026-12-14_abcdef12.png', '9202/2026-12-14_ABCDEF12.png', '9202/2026-12-14_abcdef12.jpg', '9202/2026-12-14_abc.png', '/9202/2026-12-14_abcdef12.png', '9202/2026-12-14_abcdef12.png/x', NULL])[i], 5000, 600, 200); RAISE EXCEPTION 'cale % trebuia refuzata', i; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  END LOOP;
  FOR i IN 1..8 LOOP
    BEGIN PERFORM public.fn_instruiri_semnatura_inregistreaza(9202, '9202/2026-12-14_abcdef12.png', (ARRAY[50, 400000, NULL, 5000, 5000, 5000, 5000, 5000])[i], (ARRAY[600, 600, 600, 100, 3000, 600, 600, NULL])[i], (ARRAY[200, 200, 200, 200, 200, 30, 900, 200])[i]); RAISE EXCEPTION 'dimensiune % trebuia refuzata', i; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  END LOOP;
  BEGIN PERFORM public.fn_instruiri_semnatura_inregistreaza(9999, '9999/2026-12-14_abcdef12.png', 5000, 600, 200); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  id2 := public.fn_instruiri_semnatura_inregistreaza(9202, '9202/2026-12-15_abcdef34.png', 6000, 700, 220);
  IF (SELECT deleted_at FROM public.hr_semnaturi_electronice WHERE id = id1) IS NULL THEN RAISE EXCEPTION 't_srv: cea veche in asteptare trebuia inlocuita'; END IF;
  INSERT INTO ir_fix VALUES ('pend', id2::text);
  -- limita de rata: 5 / token, 10 / IP, in 10 minute
  h := repeat('a', 64);
  IF NOT public.fn_instruiri_semnatura_incercare_permisa(repeat('b', 64), h) THEN RAISE EXCEPTION 't_srv: permis initial'; END IF;
  FOR i IN 1..5 LOOP PERFORM public.fn_instruiri_semnatura_incercare_noteaza(NULL, h, 'token'); END LOOP;
  IF public.fn_instruiri_semnatura_incercare_permisa(NULL, h) THEN RAISE EXCEPTION 't_srv: limita pe token'; END IF;
  IF NOT public.fn_instruiri_semnatura_incercare_permisa(NULL, repeat('c', 64)) THEN RAISE EXCEPTION 't_srv: alt token'; END IF;
  FOR i IN 1..10 LOOP PERFORM public.fn_instruiri_semnatura_incercare_noteaza(repeat('d', 64), NULL, 'imagine'); END LOOP;
  IF public.fn_instruiri_semnatura_incercare_permisa(repeat('d', 64), NULL) THEN RAISE EXCEPTION 't_srv: limita pe IP'; END IF;
  IF public.fn_instruiri_semnatura_incercare_permisa('zz', NULL) THEN RAISE EXCEPTION 't_srv: hash invalid'; END IF;
  UPDATE public.instruiri_semnatura_incercari SET la = now() - interval '11 minutes';
  IF NOT public.fn_instruiri_semnatura_incercare_permisa(repeat('d', 64), h) THEN RAISE EXCEPTION 't_srv: fereastra de 10 minute'; END IF;
  BEGIN PERFORM public.fn_instruiri_semnatura_incercare_noteaza(NULL, NULL, 'altceva'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_semnatura_incercare_noteaza('nu-e-hash', NULL, 'alta'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;
  -- curatarea > 30 de zile
  UPDATE public.instruiri_semnatura_incercari SET la = now() - interval '40 days' WHERE id = (SELECT min(id) FROM public.instruiri_semnatura_incercari);
  PERFORM public.fn_instruiri_semnatura_incercare_noteaza(NULL, NULL, 'alta');
  IF EXISTS (SELECT 1 FROM public.instruiri_semnatura_incercari WHERE la < now() - interval '30 days') THEN RAISE EXCEPTION 't_srv: curatare'; END IF;
  RAISE NOTICE 't_srv ok';
END $t$;

-- ── t_confirma: confirmarea umana (MP) — cea veche se dezactiveaza, cea noua devine activa; respingere; drepturi ──
INSERT INTO public.hr_semnaturi_electronice (employee_id, fisier_path, fisier_nume, activ, observatii) VALUES (9202, '9202/veche.png', 'veche.png', true, 'incarcata de HR');
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000c', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
  BEGIN PERFORM public.fn_instruiri_semnatura_confirma(9202); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;   -- viewer pe alt proiect
  BEGIN PERFORM public.fn_instruiri_semnatura_respinge(9202); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_invitatie_creeaza(9202, 'telefon'); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_confirma (neautorizat) ok';
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000b', true), set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE z bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'z1'); pend bigint := (SELECT v::bigint FROM ir_fix WHERE k = 'pend'); s record;
BEGIN
  SELECT * INTO s FROM public.fn_instruiri_semnatura_status(z) WHERE employee_id = 9202;
  IF NOT (s.are_activa AND s.in_asteptare) THEN RAISE EXCEPTION 't_confirma: status cu activa + in asteptare (% %)', s.are_activa, s.in_asteptare; END IF;
  PERFORM public.fn_instruiri_semnatura_confirma(9202);
  RESET ROLE;
  IF (SELECT activ FROM public.hr_semnaturi_electronice WHERE id = pend) IS NOT TRUE OR (SELECT activ FROM public.hr_semnaturi_electronice WHERE fisier_path = '9202/veche.png') IS NOT FALSE
     OR (SELECT count(*) FROM public.hr_semnaturi_electronice WHERE employee_id = 9202 AND activ AND deleted_at IS NULL) <> 1 THEN RAISE EXCEPTION 't_confirma: activare / dezactivare'; END IF;
  IF (SELECT observatii FROM public.hr_semnaturi_electronice WHERE id = pend) NOT LIKE 'instruiri-link: confirmata de f0000000-0000-4000-8000-00000000000b%' THEN RAISE EXCEPTION 't_confirma: observatii'; END IF;
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM public.fn_instruiri_semnatura_confirma(9202); RAISE EXCEPTION 'nu trebuia'; EXCEPTION WHEN check_violation THEN NULL; END;   -- nimic in asteptare
  RESET ROLE;
  PERFORM public.fn_instruiri_semnatura_inregistreaza(9202, '9202/2026-12-16_abcdef56.png', 6000, 700, 220);
  SET LOCAL ROLE authenticated;
  IF public.fn_instruiri_semnatura_respinge(9202) <> 1 THEN RAISE EXCEPTION 't_confirma: respingere'; END IF;
  SELECT * INTO s FROM public.fn_instruiri_semnatura_status(z) WHERE employee_id = 9202;
  IF NOT (s.are_activa AND NOT s.in_asteptare) THEN RAISE EXCEPTION 't_confirma: status dupa respingere'; END IF;
  RAISE NOTICE 't_confirma ok';
END $t$;

-- ── t_privilegii: functiile pentru service_role / interne nu pot fi chemate de clienti; jurnalul nu se atinge; anon nimic ──
DO $t$ BEGIN
  BEGIN PERFORM public.fn_instruiri_invitatie_consuma(repeat('0', 64)); RAISE EXCEPTION 'consuma'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_invitatie_elibereaza(repeat('0', 64)); RAISE EXCEPTION 'elibereaza'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_semnatura_inregistreaza(9202, '9202/2026-12-14_abcdef12.png', 5000, 600, 200); RAISE EXCEPTION 'inregistreaza'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_semnatura_incercare_permisa(NULL, NULL); RAISE EXCEPTION 'permisa'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_semnatura_incercare_noteaza(NULL, NULL, 'alta'); RAISE EXCEPTION 'noteaza'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_poate_semnatura(9202); RAISE EXCEPTION 'poate'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM 1 FROM public.instruiri_semnatura_incercari; RAISE EXCEPTION 'jurnal'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.hr_semnaturi_electronice (employee_id, fisier_path, fisier_nume, activ) VALUES (9202, 'x', 'x', true); RAISE EXCEPTION 'hr direct'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_privilegii ok';
END $t$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $t$ BEGIN
  BEGIN PERFORM public.fn_instruiri_invitatie_creeaza(9202, 'telefon'); RAISE EXCEPTION 'anon creeaza'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_invitatie_consuma(repeat('0', 64)); RAISE EXCEPTION 'anon consuma'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.fn_instruiri_semnatura_status(1); RAISE EXCEPTION 'anon status'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 't_anon ok';
END $t$;
RESET ROLE;
ROLLBACK;
